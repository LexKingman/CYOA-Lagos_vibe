import { publicCatalog, CURRENCY, POLICY_VERSION } from "../server/lib/catalog.mjs";

const SESSION_DAYS = 30;
const PASSWORD_ITERATIONS = 310000;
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
async function entitlements(readerId, env) {
  const totals = await env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN pe.event_type='payment_succeeded' THEN pe.amount_minor WHEN pe.event_type='payment_refunded' THEN -pe.amount_minor ELSE 0 END),0) AS lifetime_cents,
       COALESCE(SUM(CASE WHEN c.sku_id='patron' AND pe.event_type='payment_succeeded' THEN pe.amount_minor WHEN c.sku_id='patron' AND pe.event_type='payment_refunded' THEN -pe.amount_minor ELSE 0 END),0) AS patron_net
     FROM purchase_events pe JOIN checkouts c ON c.id=pe.checkout_id WHERE pe.reader_id=?`
  ).bind(readerId).first();
  return { privileges: Number(totals?.patron_net ?? 0) > 0, lifetimeCents: Math.max(0, Number(totals?.lifetime_cents ?? 0)), restoreCodes: [] };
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
  return json({ token, ...(await entitlements(readerId, env)) });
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
async function register(request, env, reader) {
  const body = await request.json().catch(() => ({}));
  const email = normalizeEmail(body.email), password = body.password;
  if (!validEmail(email) || typeof password !== "string" || password.length < 10 || password.length > 128) {
    return json({ error: "Enter a valid email address and a password of at least 10 characters." }, 400);
  }
  if (await authRateLimited(request, env, email)) return json({ error: "Too many attempts. Please wait 15 minutes and try again." }, 429);
  const existing = await env.DB.prepare("SELECT id FROM readers WHERE email_normalized = ?").bind(email).first();
  if (existing) return json({ error: "An account already exists for that email. Sign in instead." }, 409);
  const inviteCodes = (env.BETA_INVITE_CODES ?? "").split(",").map((v) => v.trim()).filter(Boolean);
  if (inviteCodes.length && !inviteCodes.includes(String(body.inviteCode ?? "").trim())) {
    return json({ error: "A valid beta invite code is required." }, 403);
  }
  const hash = await passwordHash(password);
  await env.DB.prepare(
    "UPDATE readers SET email = ?, email_normalized = ?, password_hash = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND email_normalized IS NULL"
  ).bind(email, email, hash, reader.readerId).run();
  const account = await accountInfo(reader.readerId, env);
  return json({ account, ...(await entitlements(reader.readerId, env)) }, 201);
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

  const active = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM devices WHERE reader_id = ? AND revoked_at IS NULL AND id <> ?"
  ).bind(target.id, reader.deviceId ?? "").first();
  if (Number(active?.total ?? 0) >= MAX_DEVICES) {
    return json({ error: "This account already has three active devices. Sign out or revoke a device before adding another.", code: "DEVICE_LIMIT", ...(await accountInfo(target.id, env)) }, 409);
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE devices SET reader_id = ?, label = ? WHERE id = ? AND revoked_at IS NULL").bind(target.id, deviceLabel(request.headers.get("user-agent") ?? ""), reader.deviceId),
    env.DB.prepare("UPDATE sessions SET reader_id = ? WHERE id = ? AND revoked_at IS NULL").bind(target.id, reader.sessionId)
  ]);
  return json({ account: await accountInfo(target.id, env), ...(await entitlements(target.id, env)) });
}
async function handleApi(request, env, url) {
  if (url.pathname === "/api/catalog" && request.method === "GET") return json({ currency: CURRENCY, policyVersion: POLICY_VERSION, skus: publicCatalog() });
  if (url.pathname === "/api/session" && request.method === "POST") return createSession(request, env);

  if (!env.DB) return json({ error: "Database unavailable." }, 503);
  const reader = await currentReader(request, env);
  if (url.pathname.startsWith("/api/auth/") && !reader) return json({ error: "A valid reader session is required." }, 401);

  if (url.pathname === "/api/auth/register" && request.method === "POST") return register(request, env, reader);
  if (url.pathname === "/api/auth/login" && request.method === "POST") return login(request, env, reader);
  if (url.pathname === "/api/auth/logout" && request.method === "POST") {
    await env.DB.batch([
      env.DB.prepare("UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(reader.sessionId),
      env.DB.prepare("UPDATE devices SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND revoked_at IS NULL").bind(reader.deviceId)
    ]);
    return json({ ok: true });
  }
  if (url.pathname === "/api/account" && request.method === "GET") {
    return json({ account: await accountInfo(reader.readerId, env), ...(await entitlements(reader.readerId, env)) });
  }
  if (url.pathname === "/api/devices" && request.method === "GET") return json(await accountInfo(reader.readerId, env));
  const revokeMatch = url.pathname.match(/^\/api\/devices\/([0-9a-f-]{36})\/revoke$/i);
  if (revokeMatch && request.method === "POST") {
    if (revokeMatch[1] === reader.deviceId) return json({ error: "Use sign out to end this device's session." }, 400);
    const result = await env.DB.prepare(
      "UPDATE devices SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND reader_id = ? AND revoked_at IS NULL"
    ).bind(revokeMatch[1], reader.readerId).run();
    if (!result.meta.changes) return json({ error: "Device not found." }, 404);
    await env.DB.prepare("UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE device_id = ?").bind(revokeMatch[1]).run();
    return json(await accountInfo(reader.readerId, env));
  }
  if (url.pathname === "/api/progress" && request.method === "GET") {
    const account = await env.DB.prepare("SELECT email_normalized FROM readers WHERE id = ?").bind(reader.readerId).first();
    if (!account?.email_normalized) return json({ error: "Create an account to sync reading progress." }, 403);
    const row = await env.DB.prepare("SELECT story_version AS storyVersion, state_json AS stateJson, updated_at AS updatedAt FROM reader_progress WHERE reader_id = ? AND slot_name = 'Main'").bind(reader.readerId).first();
    return json({ progress: row ? { storyVersion: row.storyVersion, state: JSON.parse(row.stateJson), updatedAt: row.updatedAt } : null });
  }
  if (url.pathname === "/api/progress" && request.method === "PUT") {
    const account = await env.DB.prepare("SELECT email_normalized FROM readers WHERE id = ?").bind(reader.readerId).first();
    if (!account?.email_normalized) return json({ error: "Create an account to sync reading progress." }, 403);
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
  if (url.pathname === "/api/entitlements" && request.method === "GET") return json(await entitlements(reader.readerId, env));
  if (url.pathname === "/api/hint" && request.method === "GET") {
    const access = await entitlements(reader.readerId, env);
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
    const access = await entitlements(reader.readerId, env);
    if (!access.privileges) return json({ error: "Full privileges are required for rewinds." }, 402);
    return json(access);
  }
  if (url.pathname.startsWith("/api/")) return json({ error: "This API route is not yet connected. Payment and email flows remain disabled until configured." }, 501);
  return env.ASSETS.fetch(request);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try { return await handleApi(request, env, url); }
    catch (error) { console.error("API request failed", error); return json({ error: "The service could not complete this request." }, 500); }
  }
};
