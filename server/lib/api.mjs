import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { publicCatalog, findSku, POLICY_VERSION } from "./catalog.mjs";
import { summarize } from "./account.mjs";

const ROOT = new URL("../..", import.meta.url).pathname;
const storyDir = join(ROOT, "public", "story");

/**
 * Event types that mean money has actually settled.
 * Single place to edit when the Bachs docs name them precisely.
 */
const PURCHASE_SUCCESS_EVENTS = new Set([
  "payment.succeeded",
  "payment.successful",
  "charge.succeeded",
  "checkout.completed"
]);

const REFUND_EVENTS = new Set(["charge.refunded", "payment.refunded", "refund.succeeded"]);

function readStoryFile(name) {
  // Only known file names are readable; never build a path from raw input.
  if (!/^(act-[0-9]+|hints|story)\.json$/.test(name)) return null;
  try {
    return readFileSync(join(storyDir, name), "utf8");
  } catch {
    return null;
  }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...headers
  });
  res.end(JSON.stringify(body));
}

async function readBody(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("payload too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Bachs integration point. Stubbed for now: this creates the checkout server-side
 * and returns a URL. When Bachs is live, replace the body with their API call and
 * keep the same return shape.
 */
async function createCheckout({ sku, reference, origin }) {
  const provider = process.env.BACHS_SECRET_KEY ? "bachs" : "stub";
  if (provider === "stub") {
    return {
      provider,
      reference,
      url: `${origin}/?checkout=stub&ref=${encodeURIComponent(reference)}`,
      amount: sku.amount,
      currency: sku.currency
    };
  }
  throw new Error("Bachs is configured but the live checkout call is not implemented yet");
}

/** Attach the restore code to a verified purchase, once per reader. */
function recordPurchase(ledger, readerId, { reference, checkoutReference, skuId, amount, provider }) {
  const existing = ledger.forReader(readerId).find((e) => e.type === "purchase" && e.restoreCode);
  const restoreCode = existing?.restoreCode ?? ledger.newRestoreCode();
  ledger.append({
    type: "purchase",
    readerId,
    reference,
    checkoutReference,
    skuId,
    amount,
    provider,
    restoreCode
  });
  return restoreCode;
}

export function createApi({ auth, ledger }) {
  return async function handle(req, res, url) {
    const origin = `${req.headers["x-forwarded-proto"] || "http"}://${req.headers.host}`;
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const session = auth.read(token);
    const readerId = session?.readerId ?? null;

    // POST /api/session -> mint a reader token
    if (url.pathname === "/api/session" && req.method === "POST") {
      const minted = auth.mint();
      return send(res, 200, {
        readerId: minted.readerId,
        token: minted.token,
        ...summarize(ledger, minted.readerId)
      });
    }

    // GET /api/catalog -> server-owned SKUs and prices
    if (url.pathname === "/api/catalog" && req.method === "GET") {
      return send(res, 200, { currency: "USD", policyVersion: POLICY_VERSION, skus: publicCatalog() });
    }

    // GET /api/entitlements
    if (url.pathname === "/api/entitlements" && req.method === "GET") {
      if (!readerId) return send(res, 401, { error: "No reader session" });
      return send(res, 200, summarize(ledger, readerId));
    }

    // GET /api/hint?node=... -> only for readers with privileges
    if (url.pathname === "/api/hint" && req.method === "GET") {
      if (!readerId) return send(res, 401, { error: "No reader session" });
      if (!summarize(ledger, readerId).privileges) {
        return send(res, 402, { error: "Hints need full privileges" });
      }
      const raw = readStoryFile("hints.json");
      if (!raw) return send(res, 404, { error: "No hints" });
      const hint = JSON.parse(raw)[url.searchParams.get("node") ?? ""];
      if (typeof hint !== "string") return send(res, 404, { error: "No hint here" });
      return send(res, 200, { hint });
    }

    // POST /api/checkout { skuId, email?, consent } -> server-created checkout
    if (url.pathname === "/api/checkout" && req.method === "POST") {
      if (!readerId) return send(res, 401, { error: "No reader session" });
      let body;
      try {
        body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      } catch {
        return send(res, 400, { error: "Bad JSON" });
      }
      const sku = findSku(String(body.skuId ?? ""));
      if (!sku) return send(res, 400, { error: "Unknown SKU" });

      const email = typeof body.email === "string" ? body.email.trim() : "";
      if (email) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { error: "Check the email address" });
        if (body.consent !== true) return send(res, 400, { error: "Consent is required to store an email" });
      }

      const reference = ledger.newReference();
      ledger.append({
        type: "checkout",
        readerId,
        reference,
        skuId: sku.id,
        amount: sku.amount,
        // Consent is recorded with the checkout so there is a timestamped record.
        email: email || null,
        consentAt: email ? new Date().toISOString() : null,
        policyVersion: email ? POLICY_VERSION : null
      });
      try {
        return send(res, 200, await createCheckout({ sku, reference, origin }));
      } catch (err) {
        return send(res, 501, { error: String(err.message || err) });
      }
    }

    // POST /api/checkout/stub-complete  (development only, disabled once Bachs is configured)
    if (url.pathname === "/api/checkout/stub-complete" && req.method === "POST") {
      const stubAllowed = process.env.ALLOW_STUB === "1" || process.env.NODE_ENV !== "production";
      if (!stubAllowed || process.env.BACHS_SECRET_KEY || process.env.BACHS_WEBHOOK_SECRET) {
        return send(res, 404, { error: "Not found" });
      }
      if (!readerId) return send(res, 401, { error: "No reader session" });
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const pending = ledger.byReference(String(body.reference ?? ""));
      if (!pending || pending.type !== "checkout" || pending.readerId !== readerId) {
        return send(res, 400, { error: "Unknown checkout" });
      }
      if (!ledger.byReference(pending.reference + ":paid")) {
        recordPurchase(ledger, readerId, {
          reference: pending.reference + ":paid",
          checkoutReference: pending.reference,
          skuId: pending.skuId,
          amount: pending.amount,
          provider: "stub"
        });
      }
      return send(res, 200, summarize(ledger, readerId));
    }

    // POST /api/restore { code } -> move a purchase onto this device's reader id
    if (url.pathname === "/api/restore" && req.method === "POST") {
      if (!readerId) return send(res, 401, { error: "No reader session" });
      let body;
      try {
        body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      } catch {
        return send(res, 400, { error: "Bad JSON" });
      }
      const code = String(body.code ?? "").trim().toUpperCase();
      if (!/^[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(code)) return send(res, 400, { error: "That code does not look right" });
      const source = ledger.all().find((e) => e.type === "purchase" && e.restoreCode === code);
      if (!source) return send(res, 404, { error: "No purchase found for that code" });
      const already = ledger.forReader(readerId).some((e) => e.type === "restore" && e.code === code);
      if (!already) {
        ledger.append({ type: "restore", readerId, code });
      }
      return send(res, 200, summarize(ledger, readerId));
    }

    // POST /api/rewinds/spend -> stepping back out of a dead end is a privilege.
    // Going back before a dead end is free and handled entirely in the client.
    if (url.pathname === "/api/rewinds/spend" && req.method === "POST") {
      if (!readerId) return send(res, 401, { error: "No reader session" });
      const summary = summarize(ledger, readerId);
      if (!summary.privileges) return send(res, 402, { error: "Rewinding needs full privileges" });
      ledger.append({ type: "rewind", readerId, reference: "rewind:" + ledger.newReference() });
      return send(res, 200, summarize(ledger, readerId));
    }

    // POST /api/webhooks/bachs -> raw-body HMAC, then append a purchase
    if (url.pathname === "/api/webhooks/bachs" && req.method === "POST") {
      const secret = process.env.BACHS_WEBHOOK_SECRET;
      if (!secret) return send(res, 503, { error: "Webhook not configured" });
      const raw = await readBody(req);
      const header = req.headers["x-bachs-signature"] || req.headers["x-signature"] || "";
      const expected = createHmac("sha256", secret).update(raw).digest("hex");
      const got = Buffer.from(String(header).replace(/^sha256=/, ""), "utf8");
      const want = Buffer.from(expected, "utf8");
      if (got.length !== want.length || !timingSafeEqual(got, want)) {
        return send(res, 401, { error: "Bad signature" });
      }
      let event;
      try {
        event = JSON.parse(raw.toString("utf8"));
      } catch {
        return send(res, 400, { error: "Bad JSON" });
      }
      const data = event?.data ?? event?.payload ?? {};
      const reference = String(data.reference ?? data.id ?? "");
      const pending = ledger.byReference(reference);
      if (!pending || pending.type !== "checkout") return send(res, 202, { ok: true, ignored: true });

      if (REFUND_EVENTS.has(event.type)) {
        ledger.append({
          type: "refund",
          readerId: pending.readerId,
          reference: pending.reference + ":paid",
          provider: "bachs"
        });
        return send(res, 200, { ok: true });
      }
      // Only an explicit success type may grant. Anything else is acknowledged and ignored.
      if (!PURCHASE_SUCCESS_EVENTS.has(event.type)) {
        return send(res, 202, { ok: true, ignored: event.type ?? null });
      }
      const paidKey = pending.reference + ":paid";
      if (ledger.byReference(paidKey)) return send(res, 200, { ok: true, duplicate: true });
      // Never trust the event's word for the amount.
      if (typeof data.amount === "number" && data.amount !== pending.amount) {
        return send(res, 400, { error: "Amount mismatch" });
      }
      recordPurchase(ledger, pending.readerId, {
        reference: paidKey,
        checkoutReference: pending.reference,
        skuId: pending.skuId,
        amount: pending.amount,
        provider: "bachs"
      });
      return send(res, 200, { ok: true });
    }

    return send(res, 404, { error: "Not found" });
  };
}
