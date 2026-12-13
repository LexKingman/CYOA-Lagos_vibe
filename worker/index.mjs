import { publicCatalog, CURRENCY, POLICY_VERSION } from "../server/lib/catalog.mjs";

const SESSION_DAYS = 30;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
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

async function currentReader(request, env) {
  const header = request.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+([A-Za-z0-9_-]{32,})$/i);
  if (!match || !env.DB) return null;

  const tokenHash = await sha256(match[1]);
  const session = await env.DB.prepare(
    `SELECT s.id AS session_id, s.reader_id, s.device_id
       FROM sessions s
      WHERE s.token_hash = ?
        AND s.revoked_at IS NULL
        AND s.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
      LIMIT 1`
  ).bind(tokenHash).first();

  if (!session) return null;

  await env.DB.prepare(
    "UPDATE sessions SET created_at = created_at WHERE id = ?"
  ).bind(session.session_id).run();

  if (session.device_id) {
    await env.DB.prepare(
      "UPDATE devices SET last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND revoked_at IS NULL"
    ).bind(session.device_id).run();
  }

  return { readerId: session.reader_id, deviceId: session.device_id };
}

async function entitlements(readerId, env) {
  const totals = await env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE
         WHEN pe.event_type = 'payment_succeeded' THEN pe.amount_minor
         WHEN pe.event_type = 'payment_refunded' THEN -pe.amount_minor
         ELSE 0 END), 0) AS lifetime_cents,
       COALESCE(SUM(CASE
         WHEN c.sku_id = 'patron' AND pe.event_type = 'payment_succeeded' THEN pe.amount_minor
         WHEN c.sku_id = 'patron' AND pe.event_type = 'payment_refunded' THEN -pe.amount_minor
         ELSE 0 END), 0) AS patron_net
     FROM purchase_events pe
     JOIN checkouts c ON c.id = pe.checkout_id
     WHERE pe.reader_id = ?`
  ).bind(readerId).first();

  const codes = await env.DB.prepare(
    `SELECT code_hint FROM restore_codes
      WHERE reader_id = ? AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      ORDER BY created_at DESC LIMIT 5`
  ).bind(readerId).all();

  return {
    privileges: Number(totals?.patron_net ?? 0) > 0,
    lifetimeCents: Math.max(0, Number(totals?.lifetime_cents ?? 0)),
    restoreCodes: (codes.results ?? []).map((row) => row.code_hint).filter(Boolean)
  };
}

async function createSession(env) {
  if (!env.DB) return json({ error: "D1 database binding DB is not configured." }, 503);

  const readerId = crypto.randomUUID();
  const deviceId = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  const token = randomToken();
  const deviceSecretHash = await sha256(randomToken());
  const tokenHash = await sha256(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();

  await env.DB.batch([
    env.DB.prepare("INSERT INTO readers (id) VALUES (?)").bind(readerId),
    env.DB.prepare(
      "INSERT INTO devices (id, reader_id, label, device_secret_hash) VALUES (?, ?, 'Unknown device', ?)"
    ).bind(deviceId, readerId, deviceSecretHash),
    env.DB.prepare(
      "INSERT INTO sessions (id, reader_id, device_id, token_hash, expires_at) VALUES (?, ?, ?, ?, ?)"
    ).bind(sessionId, readerId, deviceId, tokenHash, expiresAt)
  ]);

  return json({
    token,
    ...(await entitlements(readerId, env))
  });
}

async function handleApi(request, env, url) {
  if (url.pathname === "/api/catalog" && request.method === "GET") {
    return json({ currency: CURRENCY, policyVersion: POLICY_VERSION, skus: publicCatalog() });
  }

  if (url.pathname === "/api/session" && request.method === "POST") {
    return createSession(env);
  }

  if (url.pathname === "/api/entitlements" && request.method === "GET") {
    const reader = await currentReader(request, env);
    if (!reader) return json({ error: "A valid reader session is required." }, 401);
    return json(await entitlements(reader.readerId, env));
  }

  if (url.pathname === "/api/hint" && request.method === "GET") {
    const reader = await currentReader(request, env);
    if (!reader) return json({ error: "A valid reader session is required." }, 401);
    const access = await entitlements(reader.readerId, env);
    if (!access.privileges) return json({ error: "Full privileges are required to reveal hints." }, 402);

    const nodeId = url.searchParams.get("node") ?? "";
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(nodeId)) return json({ error: "A valid page id is required." }, 400);

    const storyResponse = await env.ASSETS.fetch(new Request(new URL("/story/Lagos_thriller.json", url.origin)));
    if (!storyResponse.ok) return json({ error: "Story data is unavailable." }, 503);
    const story = await storyResponse.json();
    const node = story.nodes?.find((item) => item.id === nodeId);
    if (!node) return json({ error: "Page not found." }, 404);
    if (!node.hint) return json({ error: "No hint is available for this page." }, 404);
    return json({ hint: node.hint });
  }

  if (url.pathname === "/api/rewinds/spend" && request.method === "POST") {
    const reader = await currentReader(request, env);
    if (!reader) return json({ error: "A valid reader session is required." }, 401);
    const access = await entitlements(reader.readerId, env);
    if (!access.privileges) return json({ error: "Full privileges are required for rewinds." }, 402);
    return json(access);
  }

  if (url.pathname.startsWith("/api/")) {
    return json({ error: "This API route is not yet connected. Payment and email flows remain disabled until configured." }, 501);
  }

  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await handleApi(request, env, url);
    } catch (error) {
      console.error("API request failed", error);
      return json({ error: "The service could not complete this request." }, 500);
    }
  }
};
