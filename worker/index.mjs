import { handleVatarApi } from "./vatar.mjs";
import { publicCatalog, CURRENCY, POLICY_VERSION, findSku } from "../server/lib/catalog.mjs";

const SESSION_DAYS = 30;
const PASSWORD_ITERATIONS = 100000;
const MAX_DEVICES = 3;
const MAX_PROGRESS_BYTES = 250_000;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}
function randomToken(bytes = 32) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}
function validEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
async function passwordHash(password, salt = randomToken(16)) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: PASSWORD_ITERATIONS },
    material, 256
  );
  const hash = [...new Uint8Array(bits)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `pbkdf2$${PASSWORD_ITERATIONS}$${salt}$${hash}`;
}
async function verifyPassword(password, stored) {
  if (typeof stored !== "string") return false;
  const [scheme, rounds, salt, expected] = stored.split("$");
  if (scheme !== "pbkdf2" || Number(rounds) !== PASSWORD_ITERATIONS || !salt || !expected) return false;
  const actual = await passwordHash(password, salt);
  return actual.split("$")[3] === expected;
}
async function currentReader(request, env) {
  const header = request.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+([A-Za-z0-9_-]{32,})$/i);
  if (!match || !env.DB) return null;
  const tokenHash = await sha256(match[1]);
  const session = await env.DB.prepare(
    `SELECT s.id AS session_id, s.reader_id, s.device_id
       FROM sessions s LEFT JOIN devices d ON d.id = s.device_id
      WHERE s.token_hash = ? AND s.revoked_at IS NULL
        AND s.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (s.device_id IS NULL OR d.revoked_at IS NULL) LIMIT 1`
  ).bind(tokenHash).first();
  if (!session) return null;
  if (session.device_id) await env.DB.prepare(
    "UPDATE devices SET last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND revoked_at IS NULL"
  ).bind(session.device_id).run();
  return { readerId: session.reader_id, deviceId: session.device_id, sessionId: session.session_id };
}

function decimalToMinor(value) {
  if (typeof value !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
}
function minorToDecimal(value) {
  return (Number(value) / 100).toFixed(2);
}
function validTipAmount(value) {
  const minor = decimalToMinor(value);
  return minor !== null && minor >= 100;
}
function safeEqualHex(a, b) {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function verifyBachsWebhook(request, rawBody, secret) {
  const header = request.headers.get("x-bachs-signature-v2") ?? "";
  const parts = header.split(",");
  const timestampPart = parts.find((part) => part.trim().startsWith("t="));
  const timestamp = timestampPart?.trim().slice(2) ?? "";
  if (!/^\d{1,12}$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const signatures = parts.map((part) => part.trim()).filter((part) => part.startsWith("v1=")).map((part) => part.slice(3));
  if (!signatures.length) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const message = new TextEncoder().encode(timestamp + "." + rawBody);
  const digest = await crypto.subtle.sign("HMAC", key, message);
  const expected = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return signatures.some((signature) => safeEqualHex(expected, signature));
}
async function bachsWebhook(request, env) {
  if (!env.BACHS_WEBHOOK_SECRET) return json({ error: "Webhook signing secret is not configured." }, 503);
  const rawBody = await request.text();
  if (!(await verifyBachsWebhook(request, rawBody, env.BACHS_WEBHOOK_SECRET))) return json({ error: "Invalid webhook signature." }, 400);
  let event;
  try { event = JSON.parse(rawBody); } catch { return json({ error: "Invalid webhook payload." }, 400); }
  if (!event || typeof event.id !== "string" || typeof event.type !== "string") return json({ error: "Invalid webhook event." }, 400);

  const existing = await env.DB.prepare(
    "SELECT processed_at FROM webhook_events WHERE provider='bachs' AND provider_event_id=?"
  ).bind(event.id).first();
  if (existing?.processed_at) return json({ received: true, duplicate: true });
  await env.DB.prepare(
    "INSERT OR IGNORE INTO webhook_events (provider, provider_event_id, event_type, outcome) VALUES ('bachs', ?, ?, 'received')"
  ).bind(event.id, event.type).run();

  if (event.type === "collection.succeeded") {
    const data = event.data ?? {};
    const checkout = await env.DB.prepare(
      "SELECT * FROM checkouts WHERE provider='bachs' AND (provider_checkout_id=? OR provider_reference=?) LIMIT 1"
    ).bind(data.checkout_id ?? "", data.reference ?? "").first();
    if (!checkout) {
      await env.DB.prepare("UPDATE webhook_events SET outcome='unmatched' WHERE provider='bachs' AND provider_event_id=?").bind(event.id).run();
      return json({ error: "Checkout reference not found; retry delivery." }, 500);
    }
    const receivedMinor = decimalToMinor(data.amount);
    if (data.status !== "SUCCEEDED" || receivedMinor === null || receivedMinor !== Number(checkout.amount_minor) || data.currency !== checkout.currency) {
      await env.DB.prepare("UPDATE webhook_events SET outcome='amount_or_status_mismatch' WHERE provider='bachs' AND provider_event_id=?").bind(event.id).run();
      return json({ received: true, matched: true, fulfilled: false });
    }
    await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO purchase_events (id, checkout_id, reader_id, provider, provider_event_id, event_type, amount_minor, currency, occurred_at, raw_payload_json) VALUES (?, ?, ?, 'bachs', ?, 'payment_succeeded', ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), checkout.id, checkout.reader_id, event.id, receivedMinor, data.currency, event.created_at ?? new Date().toISOString(), rawBody),
      env.DB.prepare("UPDATE checkouts SET status='paid', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='pending'").bind(checkout.id),
      env.DB.prepare("UPDATE webhook_events SET processed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), outcome='fulfilled' WHERE provider='bachs' AND provider_event_id=?").bind(event.id)
    ]);
    return json({ received: true, fulfilled: true });
  }

  if (event.type === "collection.failed") {
    const data = event.data ?? {};
    await env.DB.prepare(
      "UPDATE checkouts SET status='failed', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE provider='bachs' AND provider_checkout_id=? AND status='pending'"
    ).bind(data.checkout_id ?? "").run();
  }
  await env.DB.prepare(
    "UPDATE webhook_events SET processed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), outcome='ignored' WHERE provider='bachs' AND provider_event_id=?"
  ).bind(event.id).run();
  return json({ received: true });
}
async function createBachsCheckout(request, env, reader, url) {
  if (!env.BACHS_API_KEY) return json({ error: "Bachs API key is not configured." }, 503);
  const body = await request.json().catch(() => ({}));
  const sku = findSku(body.skuId);
  if (!sku) return json({ error: "Choose a valid item." }, 400);
  let amount;
  if (sku.id === "patron") amount = sku.amount;
  else if (sku.id === "tip" && validTipAmount(body.amount)) amount = body.amount.includes(".") ? body.amount : body.amount + ".00";
  else return json({ error: "Enter a tip amount of at least ₦1.00." }, 400);

  const amountMinor = decimalToMinor(amount);
  const reference = "okg_" + crypto.randomUUID().replace(/-/g, "");
  const account = await env.DB.prepare("SELECT email FROM readers WHERE id=?").bind(reader.readerId).first();
  const origin = url.origin;
  const successUrl = new URL("/", origin); successUrl.searchParams.set("payment", "success");
  const cancelUrl = new URL("/", origin); cancelUrl.searchParams.set("payment", "cancelled");
  const checkoutRowId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO checkouts (id, reader_id, device_id, provider, provider_reference, sku_id, amount_minor, currency, status, email_snapshot) VALUES (?, ?, ?, 'bachs', ?, ?, ?, ?, 'pending', ?)"
  ).bind(checkoutRowId, reader.readerId, reader.deviceId, reference, sku.id, amountMinor, CURRENCY, account?.email ?? null).run();

  const baseUrl = env.BACHS_ENV === "production" ? "https://api.bachs.io" : "https://sandbox-api.bachs.io";
  const payload = {
    pricing: { currency: CURRENCY, amount },
    reference,
    metadata: { checkout_reference: reference, reader_checkout_id: checkoutRowId, sku_id: sku.id },
    success_url: successUrl.toString(),
    cancel_url: cancelUrl.toString()
  };
  if (account?.email) payload.customer = { email: account.email };
  let response;
  try {
    response = await fetch(baseUrl + "/v1/checkout-sessions", {
      method: "POST",
      headers: { authorization: "Bearer " + env.BACHS_API_KEY, "content-type": "application/json", accept: "application/json", "idempotency-key": reference },
      body: JSON.stringify(payload)
    });
  } catch {
    await env.DB.prepare("UPDATE checkouts SET status='failed' WHERE id=?").bind(checkoutRowId).run();
    return json({ error: "Could not connect to Bachs. Please try again." }, 502);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.checkout_url !== "string" || typeof result.checkout_id !== "string") {
    await env.DB.prepare("UPDATE checkouts SET status='failed' WHERE id=?").bind(checkoutRowId).run();
    console.error("Bachs checkout creation failed", response.status, result.error_code ?? result.error ?? "unknown");
    return json({ error: "Bachs could not create the checkout. Please try again." }, 502);
  }
  let checkoutHost;
  try { checkoutHost = new URL(result.checkout_url); } catch { checkoutHost = null; }
  if (!checkoutHost || checkoutHost.protocol !== "https:" || !["checkout.bachs.io", "sandbox-checkout.bachs.io"].includes(checkoutHost.hostname)) {
    await env.DB.prepare("UPDATE checkouts SET status='failed' WHERE id=?").bind(checkoutRowId).run();
    return json({ error: "Bachs returned an invalid checkout address." }, 502);
  }
  await env.DB.prepare("UPDATE checkouts SET provider_checkout_id=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?")
    .bind(result.checkout_id, checkoutRowId).run();
  return json({ url: result.checkout_url, reference, provider: "bachs" });
}

async function entitlements(reader, env) {
  const totals = await env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN pe.event_type='payment_succeeded' THEN pe.amount_minor WHEN pe.event_type='payment_refunded' THEN -pe.amount_minor ELSE 0 END),0) AS lifetime_cents,
       COALESCE(SUM(CASE
         WHEN c.sku_id='patron' AND pe.event_type='payment_succeeded'
           AND (NOT EXISTS (SELECT 1 FROM restore_codes rc WHERE rc.checkout_id=c.id AND rc.revoked_at IS NULL)
             OR EXISTS (SELECT 1 FROM restore_codes rc WHERE rc.checkout_id=c.id AND rc.revoked_at IS NULL
               AND rc.reader_id=? AND rc.current_device_id=?))
         THEN pe.amount_minor
         WHEN c.sku_id='patron' AND pe.event_type='payment_refunded' THEN -pe.amount_minor
         ELSE 0 END),0) AS patron_net
     FROM purchase_events pe JOIN checkouts c ON c.id=pe.checkout_id
     WHERE (c.reader_id=? OR c.device_id=? OR EXISTS (
       SELECT 1 FROM restore_codes owned WHERE owned.checkout_id=c.id AND owned.reader_id=? AND owned.current_device_id=? AND owned.revoked_at IS NULL
     ))`
  ).bind(reader.readerId, reader.deviceId, reader.readerId, reader.deviceId, reader.readerId, reader.deviceId).first();
  return {
    privileges: Number(totals?.patron_net ?? 0) > 0,
    lifetimeCents: Math.max(0, Number(totals?.lifetime_cents ?? 0)),
    restoreCodes: []
  };
}
async function issueRestoreCode(reader, env) {
  const purchase = await env.DB.prepare(
    `SELECT c.id FROM checkouts c JOIN purchase_events pe ON pe.checkout_id=c.id
      LEFT JOIN restore_codes rc ON rc.checkout_id=c.id AND rc.revoked_at IS NULL
      WHERE (c.device_id=? OR c.reader_id=? OR (rc.reader_id=? AND rc.current_device_id=?))
        AND c.sku_id='patron' AND c.status='paid' AND pe.event_type='payment_succeeded'
        AND NOT EXISTS (SELECT 1 FROM purchase_events refund WHERE refund.checkout_id=c.id AND refund.event_type='payment_refunded')
        AND (rc.id IS NULL OR (rc.reader_id=? AND (rc.current_device_id=? OR rc.current_device_id IS NULL)))
      ORDER BY pe.occurred_at DESC LIMIT 1`
  ).bind(reader.deviceId, reader.readerId, reader.readerId, reader.deviceId, reader.readerId, reader.deviceId).first();
  if (!purchase) return json({ error: "No confirmed Full Privileges purchase was found." }, 404);
  const code = [...crypto.getRandomValues(new Uint8Array(8))].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  const codeHash = await sha256(code);
  const existing = await env.DB.prepare("SELECT id FROM restore_codes WHERE checkout_id=?").bind(purchase.id).first();
  if (existing) {
    await env.DB.prepare(
      "UPDATE restore_codes SET reader_id=?, code_hash=?, current_device_id=?, revoked_at=NULL, expires_at=NULL, last_used_at=NULL WHERE id=?"
    ).bind(reader.readerId, codeHash, reader.deviceId, existing.id).run();
  } else {
    await env.DB.prepare(
      "INSERT INTO restore_codes (id, reader_id, checkout_id, code_hash, current_device_id) VALUES (?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), reader.readerId, purchase.id, codeHash, reader.deviceId).run();
  }
  return json({ code: code.match(/.{1,8}/g).join("-") });
}
async function restorePurchase(request, env, reader) {
  const body = await request.json().catch(() => ({}));
  const code = typeof body.code === "string" ? body.code.replace(/[^a-z0-9]/gi, "").toUpperCase() : "";
  if (!/^[A-Z0-9]{16}$/.test(code)) return json({ error: "No purchase matches that code." }, 400);
  const ipHash = await sha256(request.headers.get("cf-connecting-ip") ?? "unknown");
  const attemptCount = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM auth_attempts WHERE ip_hash=? AND email_hash=? AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes')"
  ).bind(ipHash, await sha256("restore-code-attempts")).first();
  if (Number(attemptCount?.total ?? 0) >= 10) return json({ error: "Too many attempts. Please wait 15 minutes and try again." }, 429);
  await env.DB.prepare("INSERT INTO auth_attempts (id, ip_hash, email_hash) VALUES (?, ?, ?)").bind(crypto.randomUUID(), ipHash, await sha256("restore-code-attempts")).run();
  const codeHash = await sha256(code);
  const match = await env.DB.prepare(
    `SELECT rc.id FROM restore_codes rc JOIN checkouts c ON c.id=rc.checkout_id
      JOIN purchase_events pe ON pe.checkout_id=c.id AND pe.event_type='payment_succeeded'
      WHERE rc.code_hash=? AND rc.revoked_at IS NULL AND c.status='paid' AND c.sku_id='patron'
        AND NOT EXISTS (SELECT 1 FROM purchase_events refund WHERE refund.checkout_id=c.id AND refund.event_type='payment_refunded')
      LIMIT 1`
  ).bind(codeHash).first();
  if (!match) return json({ error: "No purchase matches that code." }, 404);
  const updated = await env.DB.prepare(
    "UPDATE restore_codes SET reader_id=?, current_device_id=?, last_used_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND code_hash=? AND revoked_at IS NULL"
  ).bind(reader.readerId, reader.deviceId, match.id, codeHash).run();
  if (!updated.meta.changes) return json({ error: "That code has already moved. Try again." }, 409);
  return json(await entitlements(reader, env));
}
async function accountInfo(readerId, env) {
  const reader = await env.DB.prepare(
    "SELECT email, email_verified_at FROM readers WHERE id = ?"
  ).bind(readerId).first();
  const devices = await env.DB.prepare(
    `SELECT id, label, created_at AS createdAt, last_seen_at AS lastSeenAt, CASE WHEN revoked_at IS NULL THEN 1 ELSE 0 END AS active
       FROM devices WHERE reader_id = ? ORDER BY revoked_at IS NULL DESC, last_seen_at DESC`
  ).bind(readerId).all();
  return { email: reader?.email ?? null, emailVerified: Boolean(reader?.email_verified_at), devices: devices.results ?? [], maxDevices: MAX_DEVICES };
}
async function createSession(request, env) {
  if (!env.DB) return json({ error: "D1 database binding DB is not configured." }, 503);
  const readerId = crypto.randomUUID(), deviceId = crypto.randomUUID(), sessionId = crypto.randomUUID();
  const token = randomToken(), deviceSecretHash = await sha256(randomToken()), tokenHash = await sha256(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO readers (id) VALUES (?)").bind(readerId),
    env.DB.prepare("INSERT INTO devices (id, reader_id, label, device_secret_hash) VALUES (?, ?, ?, ?)").bind(deviceId, readerId, deviceLabel(request.headers.get("user-agent") ?? ""), deviceSecretHash),
    env.DB.prepare("INSERT INTO sessions (id, reader_id, device_id, token_hash, expires_at) VALUES (?, ?, ?, ?, ?)").bind(sessionId, readerId, deviceId, tokenHash, expiresAt)
  ]);
  return json({ token, ...(await entitlements({ readerId, deviceId }, env)) });
}
function deviceLabel(userAgent) {
  const ua = userAgent.slice(0, 240);
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Android/i.test(ua)) return "Android device";
  if (/Macintosh|Mac OS/i.test(ua)) return "Mac";
  if (/Windows/i.test(ua)) return "Windows PC";
  if (/Linux/i.test(ua)) return "Linux device";
  return "Web browser";
}
async function authRateLimited(request, env, email) {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const ipHash = await sha256(ip);
  const emailHash = await sha256(email);
  await env.DB.prepare("INSERT INTO auth_attempts (id, ip_hash, email_hash) VALUES (?, ?, ?)").bind(crypto.randomUUID(), ipHash, emailHash).run();
  await env.DB.prepare("DELETE FROM auth_attempts WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')").run();
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM auth_attempts WHERE ip_hash = ? AND email_hash = ? AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes')"
  ).bind(ipHash, emailHash).first();
  return Number(count?.total ?? 0) > 10;
}
const SENDLIBERTY_FROM = '"Of Kin and Gold" <of.kin.and.gold.lagos@gmail.com>';
async function sendVerificationEmail(env, email, token, origin) {
  if (!env.SENDLIBERTY_API_KEY) return false;
  const link = new URL("/api/auth/verify", origin);
  link.searchParams.set("token", token);
  const subject = "Verify your email for Of Kin and Gold";
  const text = `Welcome to Of Kin and Gold. Verify your email address by opening this link: ${link.toString()}\n\nThis link expires in 30 minutes. If you did not create this account, you can ignore this email.`;
  const html = `<p>Welcome to <strong>Of Kin and Gold</strong>.</p><p>Confirm your email address by opening the link below:</p><p><a href="${link.toString()}">Verify my email</a></p><p>This link expires in 30 minutes. If you did not create this account, you can ignore this email.</p>`;
  try {
    const response = await fetch("https://sendliberty.com/api/send", {
      method: "POST",
      headers: { authorization: "Bearer " + env.SENDLIBERTY_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({ from: SENDLIBERTY_FROM, to: email, subject, html, text })
    });
    if (!response.ok) {
      console.error("Sendliberty verification email failed", response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error("Sendliberty verification email request failed", error instanceof Error ? error.name : typeof error);
    return false;
  }
}
async function createEmailVerification(readerId, email, env, origin) {
  const token = randomToken(32);
  const tokenHash = await sha256(token);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "UPDATE email_tokens SET consumed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE reader_id = ? AND purpose = 'verify_email' AND consumed_at IS NULL"
  ).bind(readerId).run();
  await env.DB.prepare(
    "INSERT INTO email_tokens (id, reader_id, email_normalized, token_hash, purpose, expires_at) VALUES (?, ?, ?, ?, 'verify_email', ?)"
  ).bind(crypto.randomUUID(), readerId, email, tokenHash, expiresAt).run();
  return sendVerificationEmail(env, email, token, origin);
}
async function verifyEmailToken(request, env, url) {
  const token = url.searchParams.get("token") ?? "";
  if (!/^[A-Za-z0-9_-]{40,}$/.test(token)) return Response.redirect(new URL("/?email_verified=invalid", url.origin), 303);
  const tokenHash = await sha256(token);
  const record = await env.DB.prepare(
    "SELECT id, reader_id, email_normalized FROM email_tokens WHERE token_hash = ? AND purpose = 'verify_email' AND consumed_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now') LIMIT 1"
  ).bind(tokenHash).first();
  if (!record) return Response.redirect(new URL("/?email_verified=expired", url.origin), 303);
  const consumed = await env.DB.prepare(
    "UPDATE email_tokens SET consumed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND consumed_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')"
  ).bind(record.id).run();
  if (!consumed.meta.changes) return Response.redirect(new URL("/?email_verified=expired", url.origin), 303);
  await env.DB.prepare(
    "UPDATE readers SET email_verified_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND email_normalized = ?"
  ).bind(record.reader_id, record.email_normalized).run();
  return Response.redirect(new URL("/?email_verified=success", url.origin), 303);
}
async function resendVerification(request, env, reader, url) {
  const account = await env.DB.prepare("SELECT email, email_normalized, email_verified_at FROM readers WHERE id = ?").bind(reader.readerId).first();
  if (!account?.email_normalized) return json({ error: "Create an account before requesting email verification." }, 400);
  if (account.email_verified_at) return json({ sent: false, alreadyVerified: true });
  if (await authRateLimited(request, env, account.email_normalized)) return json({ error: "Too many attempts. Please wait 15 minutes and try again." }, 429);
  const sent = await createEmailVerification(reader.readerId, account.email_normalized, env, url.origin);
  return json({ sent }, sent ? 200 : 503);
}

async function register(request, env, reader) {
  const body = await request.json().catch(() => ({}));
  const email = normalizeEmail(body.email), password = body.password;
  if (!validEmail(email) || typeof password !== "string" || password.length < 10 || password.length > 128) {
    return json({ error: "Enter a valid email address and a password of at least 10 characters." }, 400);
  }
  if (await authRateLimited(request, env, email)) return json({ error: "Too many attempts. Please wait 15 minutes and try again." }, 429);
  const existing = await env.DB.prepare("SELECT id FROM readers WHERE email_normalized = ?").bind(email).first();
  if (existing) return json({ error: "An account already exists for that email. Sign in instead." }, 409);
  const hash = await passwordHash(password);
  await env.DB.prepare(
    "UPDATE readers SET email = ?, email_normalized = ?, password_hash = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND email_normalized IS NULL"
  ).bind(email, email, hash, reader.readerId).run();
  // The account now replaces this browser's anonymous recovery code and supports up to three devices.
  await env.DB.prepare("UPDATE restore_codes SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE reader_id = ? AND revoked_at IS NULL").bind(reader.readerId).run();
  const verificationSent = await createEmailVerification(reader.readerId, email, env, new URL(request.url).origin);
  const account = await accountInfo(reader.readerId, env);
  return json({ account, verificationSent, ...(await entitlements(reader, env)) }, 201);
}
async function login(request, env, reader) {
  const body = await request.json().catch(() => ({}));
  const email = normalizeEmail(body.email), password = body.password;
  if (!validEmail(email) || typeof password !== "string") return json({ error: "Email or password is incorrect." }, 401);
  if (await authRateLimited(request, env, email)) return json({ error: "Too many attempts. Please wait 15 minutes and try again." }, 429);
  const target = await env.DB.prepare(
    "SELECT id, password_hash FROM readers WHERE email_normalized = ?"
  ).bind(email).first();
  if (!target || !(await verifyPassword(password, target.password_hash))) return json({ error: "Email or password is incorrect." }, 401);

  // Claim this browser/device slot atomically. The capacity check is part of the
  // UPDATE itself so two simultaneous logins cannot both take the final slot.
  const claimed = await env.DB.prepare(
    `UPDATE devices SET reader_id = ?, label = ?
      WHERE id = ? AND revoked_at IS NULL
        AND (reader_id = ? OR (
          SELECT COUNT(*) FROM devices
           WHERE reader_id = ? AND revoked_at IS NULL AND id <> ?
        ) < ?)`
  ).bind(
    target.id,
    deviceLabel(request.headers.get("user-agent") ?? ""),
    reader.deviceId,
    target.id,
    target.id,
    reader.deviceId ?? "",
    MAX_DEVICES
  ).run();
  if (!claimed.meta.changes) {
    return json({ error: "This account already has three active devices. Sign out or revoke a device before adding another.", code: "DEVICE_LIMIT", ...(await accountInfo(target.id, env)) }, 409);
  }
  await env.DB.batch([
    // Move this browser's guest achievement history into the signed-in reader identity.
    env.DB.prepare(
      "INSERT OR IGNORE INTO achievement_unlocks (id, reader_id, achievement_id, unlocked_at) SELECT lower(hex(randomblob(16))), ?, achievement_id, unlocked_at FROM achievement_unlocks WHERE reader_id = ? AND vatar_player_id IS NULL"
    ).bind(target.id, reader.readerId),
    env.DB.prepare("DELETE FROM achievement_unlocks WHERE reader_id = ? AND vatar_player_id IS NULL").bind(reader.readerId),
    // Attach purchases made in this anonymous browser session to the account being signed into.
    env.DB.prepare("UPDATE checkouts SET reader_id = ? WHERE reader_id = ? AND email_snapshot IS NULL").bind(target.id, reader.readerId),
    env.DB.prepare("UPDATE purchase_events SET reader_id = ? WHERE reader_id = ?").bind(target.id, reader.readerId),
    // An account supersedes recovery codes owned by the anonymous reader being linked.
    env.DB.prepare("UPDATE restore_codes SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE reader_id = ? AND revoked_at IS NULL").bind(reader.readerId),
    env.DB.prepare("UPDATE sessions SET reader_id = ? WHERE id = ? AND revoked_at IS NULL").bind(target.id, reader.sessionId)
  ]);
  return json({ account: await accountInfo(target.id, env), ...(await entitlements({ readerId: target.id, deviceId: reader.deviceId }, env)) });
}
async function achievementStats(reader, env) {
  const rows = await env.DB.prepare(
    "SELECT achievement_id AS id, unlocked_at AS unlockedAt FROM achievement_unlocks WHERE reader_id = ? ORDER BY unlocked_at"
  ).bind(reader.readerId).all();
  const unlocked = rows.results ?? [];
  const total = await env.DB.prepare("SELECT COUNT(*) AS total FROM achievements").first();
  return { unlocked, count: unlocked.length, total: Number(total?.total ?? 0) };
}
async function unlockAchievement(request, env, reader) {
  const body = await request.json().catch(() => ({}));
  const achievementId = typeof body.achievementId === "string" ? body.achievementId : "";
  const nodeId = typeof body.nodeId === "string" ? body.nodeId : "";
  if (!/^[a-z0-9-]{1,80}$/.test(achievementId) || !/^page-\\d{1,4}$/.test(nodeId)) {
    return json({ error: "A valid achievement and story page are required." }, 400);
  }
  const definition = await env.DB.prepare("SELECT id FROM achievements WHERE id = ? AND node_id = ?").bind(achievementId, nodeId).first();
  if (!definition) return json({ error: "That achievement is not assigned to this page." }, 400);
  await env.DB.prepare(
    "INSERT OR IGNORE INTO achievement_unlocks (id, reader_id, achievement_id) VALUES (?, ?, ?)"
  ).bind(crypto.randomUUID(), reader.readerId, achievementId).run();
  return json(await achievementStats(reader, env));
}
async function handleApi(request, env, url) {
  if (url.pathname.startsWith("/api/vatar/")) {
    const vatarResponse = await handleVatarApi(request, env, url);
    if (vatarResponse) return vatarResponse;
  }
  if (env.PLATFORM_EDITION === "vatar" && url.pathname.startsWith("/api/")) {
    return json({ error: "This endpoint is not available in the Vatar edition." }, 404);
  }
  if (url.pathname === "/api/catalog" && request.method === "GET") return json({ currency: CURRENCY, policyVersion: POLICY_VERSION, skus: publicCatalog() });
  if (url.pathname === "/api/webhook/bachs" && request.method === "POST") return bachsWebhook(request, env);
  if (url.pathname === "/api/session" && request.method === "POST") return createSession(request, env);

  if (!env.DB) return json({ error: "Database unavailable." }, 503);
  if (url.pathname === "/api/auth/verify" && request.method === "GET") return verifyEmailToken(request, env, url);
  const reader = await currentReader(request, env);
  if (url.pathname.startsWith("/api/auth/") && !reader) return json({ error: "A valid reader session is required." }, 401);

  if (url.pathname === "/api/checkout" && request.method === "POST") {
    if (!reader) return json({ error: "A valid reader session is required." }, 401);
    return createBachsCheckout(request, env, reader, url);
  }
  if (url.pathname === "/api/auth/register" && request.method === "POST") return register(request, env, reader);
  if (url.pathname === "/api/auth/login" && request.method === "POST") return login(request, env, reader);
  if (url.pathname === "/api/auth/resend-verification" && request.method === "POST") return resendVerification(request, env, reader, url);
  if (url.pathname === "/api/auth/logout" && request.method === "POST") {
    await env.DB.batch([
      env.DB.prepare("UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(reader.sessionId),
      env.DB.prepare("UPDATE devices SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND revoked_at IS NULL").bind(reader.deviceId)
    ]);
    return json({ ok: true });
  }
  if (url.pathname === "/api/achievements" && request.method === "GET") return json(await achievementStats(reader, env));
  if (url.pathname === "/api/achievements/unlock" && request.method === "POST") return unlockAchievement(request, env, reader);
  if (url.pathname === "/api/account" && request.method === "GET") {
    return json({ account: await accountInfo(reader.readerId, env), ...(await entitlements(reader, env)) });
  }
  if (url.pathname === "/api/devices" && request.method === "GET") return json(await accountInfo(reader.readerId, env));
  const revokeMatch = url.pathname.match(/^\/api\/devices\/([0-9a-f-]{36})\/revoke$/i);
  if (revokeMatch && request.method === "POST") {
    if (revokeMatch[1] === reader.deviceId) return json({ error: "Use sign out to end this device's session." }, 400);
    const result = await env.DB.prepare(
      "UPDATE devices SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND reader_id = ? AND revoked_at IS NULL"
    ).bind(revokeMatch[1], reader.readerId).run();
    if (!result.meta.changes) {
      const existing = await env.DB.prepare(
        "SELECT id FROM devices WHERE id = ? AND reader_id = ?"
      ).bind(revokeMatch[1], reader.readerId).first();
      if (!existing) return json({ error: "Device not found." }, 404);
      // Revocation is idempotent: a device that already signed out is already revoked.
      return json(await accountInfo(reader.readerId, env));
    }
    await env.DB.prepare("UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE device_id = ?").bind(revokeMatch[1]).run();
    return json(await accountInfo(reader.readerId, env));
  }
  if (url.pathname === "/api/progress" && request.method === "GET") {
    const account = await env.DB.prepare("SELECT email_normalized, email_verified_at FROM readers WHERE id = ?").bind(reader.readerId).first();
    if (!account?.email_normalized) return json({ error: "Create an account to sync reading progress." }, 403);
    if (!account.email_verified_at) return json({ error: "Verify your email address to sync reading progress." }, 403);
    const row = await env.DB.prepare("SELECT story_version AS storyVersion, state_json AS stateJson, updated_at AS updatedAt FROM reader_progress WHERE reader_id = ? AND slot_name = 'Main'").bind(reader.readerId).first();
    return json({ progress: row ? { storyVersion: row.storyVersion, state: JSON.parse(row.stateJson), updatedAt: row.updatedAt } : null });
  }
  if (url.pathname === "/api/progress" && request.method === "PUT") {
    const account = await env.DB.prepare("SELECT email_normalized, email_verified_at FROM readers WHERE id = ?").bind(reader.readerId).first();
    if (!account?.email_normalized) return json({ error: "Create an account to sync reading progress." }, 403);
    if (!account.email_verified_at) return json({ error: "Verify your email address to sync reading progress." }, 403);
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > MAX_PROGRESS_BYTES) return json({ error: "Save is too large." }, 413);
    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: "Invalid save data." }, 400); }
    if (!body || typeof body.storyVersion !== "string" || !body.state || typeof body.state.nodeId !== "string" || !Array.isArray(body.state.history) || typeof body.state.flags !== "object") {
      return json({ error: "Invalid save data." }, 400);
    }
    await env.DB.prepare(
      `INSERT INTO reader_progress (id, reader_id, slot_name, story_version, state_json, updated_at)
       VALUES (?, ?, 'Main', ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT(reader_id, slot_name) DO UPDATE SET story_version=excluded.story_version, state_json=excluded.state_json, updated_at=excluded.updated_at`
    ).bind(crypto.randomUUID(), reader.readerId, body.storyVersion.slice(0, 80), JSON.stringify(body.state)).run();
    return json({ ok: true });
  }
  if (url.pathname === "/api/restore" && request.method === "POST") return reader ? restorePurchase(request, env, reader) : json({ error: "A valid reader session is required." }, 401);
  if (url.pathname === "/api/restore-code" && request.method === "POST") return reader ? issueRestoreCode(reader, env) : json({ error: "A valid reader session is required." }, 401);
  if (url.pathname === "/api/entitlements" && request.method === "GET") return json(await entitlements(reader, env));
  if (url.pathname === "/api/hint" && request.method === "GET") {
    const access = await entitlements(reader, env);
    if (!access.privileges) return json({ error: "Full privileges are required to reveal hints." }, 402);
    const nodeId = url.searchParams.get("node") ?? "";
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(nodeId)) return json({ error: "A valid page id is required." }, 400);
    const storyResponse = await env.ASSETS.fetch(new Request(new URL("/story/Lagos_thriller.json", url.origin)));
    if (!storyResponse.ok) return json({ error: "Story data is unavailable." }, 503);
    const story = await storyResponse.json(), node = story.nodes?.find((item) => item.id === nodeId);
    if (!node?.hint) return json({ error: "No hint is available for this page." }, 404);
    return json({ hint: node.hint });
  }
  if (url.pathname === "/api/rewinds/spend" && request.method === "POST") {
    const access = await entitlements(reader, env);
    if (!access.privileges) return json({ error: "Full privileges are required for rewinds." }, 402);
    return json(access);
  }
  if (url.pathname.startsWith("/api/")) return json({ error: "This API route is not yet connected. Payment and email flows remain disabled until configured." }, 501);
  return env.ASSETS.fetch(request);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      const response = await env.ASSETS.fetch(request);
      const headers = new Headers(response.headers);
      headers.set("Content-Security-Policy", "frame-ancestors https://vatarverse.com https://www.vatarverse.com https://lagoslife.app https://www.lagoslife.app https://naijalife.app https://www.naijalife.app https://lagoslife.eliysites.com");
      headers.delete("X-Frame-Options");
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    try { return await handleApi(request, env, url); }
    catch (error) { console.error("API request failed", { name: error instanceof Error ? error.name : typeof error, message: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack : undefined }); return json({ error: "The service could not complete this request." }, 500); }
  }
};
