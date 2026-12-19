const API = "https://lagoslife.app/api/games/v1";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
function hex(bytes) { return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
function constantEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function hmac(secret, raw) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, raw));
}
async function api(path, secret, body) {
  const response = await fetch(API + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json", accept: "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
}
async function verifySession(token, env) {
  if (!env.VATAR_SECRET || typeof token !== "string" || token.length > 8192) return null;
  const result = await api("/session/verify", env.VATAR_SECRET, { session: token });
  if (!result.ok || result.data.mode !== "test" && result.data.mode !== "live") return null;
  const expectedMode = env.VATAR_MODE || "test";
  if (result.data.mode !== expectedMode) return null;
  return result.data;
}
async function authenticatedPlayer(request, env) {
  const body = await request.json().catch(() => ({}));
  const player = await verifySession(body.session, env);
  return player ? { body, player } : null;
}
async function recordPlayer(db, player) {
  await db.prepare(`INSERT INTO vatar_players (player_id, display_name, avatar_url, last_seen_at)
    VALUES (?, ?, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(player_id) DO UPDATE SET display_name=excluded.display_name, last_seen_at=excluded.last_seen_at`)
    .bind(player.playerId, String(player.name || "").slice(0, 80)).run();
}
async function claimPurchase(purchaseId, playerId, env) {
  if (!env.VATAR_SECRET || !env.DB) return json({ error: "Vatar purchase verification is not configured." }, 503);
  const purchase = await api(`/purchases/${encodeURIComponent(purchaseId)}`, env.VATAR_SECRET);
  if (!purchase.ok) return json({ error: "Vatar could not confirm this purchase." }, purchase.status === 404 ? 404 : 502);
  const p = purchase.data;
  if (p.playerId !== playerId || p.mode !== (env.VATAR_MODE || "test")) return json({ error: "Purchase does not belong to this player or mode." }, 403);
  if (p.status === "refunded") return json({ error: "This purchase was refunded." }, 409);
  if (p.status !== "paid" && p.status !== "delivered") return json({ error: "Purchase is not paid." }, 409);
  const productId = String(p.productId || "");
  const now = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO vatar_purchase_deliveries (purchase_id, player_id, product_id, mode, delivered_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(purchase_id) DO NOTHING`).bind(p.id, playerId, productId, p.mode, now).run();
  if (productId === (env.VATAR_FULL_ACCESS_PRODUCT_ID || "full_privileges")) {
    await env.DB.prepare(`INSERT OR IGNORE INTO vatar_entitlements (player_id, entitlement, purchase_id)
      VALUES (?, 'full_privileges', ?)`).bind(playerId, p.id).run();
  }
  if (p.status === "paid") {
    const delivered = await api(`/purchases/${encodeURIComponent(p.id)}/deliver`, env.VATAR_SECRET, {});
    if (!delivered.ok) return json({ error: "Purchase verified, but delivery acknowledgement failed. Retry safely." }, 502);
  }
  return json({ ok: true, productId, privileges: productId === (env.VATAR_FULL_ACCESS_PRODUCT_ID || "full_privileges") });
}
export async function handleVatarApi(request, env, url) {
  const path = url.pathname;
  if (path === "/api/vatar/webhook" && request.method === "POST") {
    if (!env.VATAR_WEBHOOK_SECRET || !env.DB) return json({ error: "Webhook is not configured." }, 503);
    const raw = new Uint8Array(await request.arrayBuffer());
    const supplied = request.headers.get("x-vatar-signature") || "";
    const expected = "sha256=" + await hmac(env.VATAR_WEBHOOK_SECRET, raw);
    if (!constantEqual(supplied, expected)) return json({ error: "Invalid webhook signature." }, 401);
    let event;
    try { event = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({ error: "Invalid JSON." }, 400); }
    if (event?.type !== "purchase.paid" || typeof event.id !== "string" || typeof event.data?.purchaseId !== "string" || typeof event.data?.playerId !== "string") return json({ received: true, ignored: true });
    await recordPlayer(env.DB, { playerId: event.data.playerId, name: "" });
    const result = await claimPurchase(event.data.purchaseId, event.data.playerId, env);
    if (!result.ok) return result;
    await env.DB.prepare("INSERT OR IGNORE INTO vatar_webhook_events (event_id, event_type, mode) VALUES (?, ?, ?)")
      .bind(event.id, event.type, event.mode || "unknown").run();
    return json({ received: true });
  }
  if (path === "/api/vatar/claim" && request.method === "POST") {
    const auth = await authenticatedPlayer(request, env);
    if (!auth) return json({ error: "A valid Vatar session is required." }, 401);
    await recordPlayer(env.DB, auth.player);
    const purchaseId = auth.body.purchaseId;
    if (typeof purchaseId !== "string" || !/^[a-zA-Z0-9-]{8,100}$/.test(purchaseId)) return json({ error: "Invalid purchase ID." }, 400);
    return claimPurchase(purchaseId, auth.player.playerId, env);
  }
  if (path === "/api/vatar/achievements" && request.method === "POST") {
    const auth = await authenticatedPlayer(request, env);
    if (!auth) return json({ error: "A valid Vatar session is required." }, 401);
    await recordPlayer(env.DB, auth.player);
    const achievementId = typeof auth.body.achievementId === "string" ? auth.body.achievementId : "";
    const nodeId = typeof auth.body.nodeId === "string" ? auth.body.nodeId : "";
    if (achievementId || nodeId) {
      const definition = await env.DB.prepare("SELECT id FROM achievements WHERE id=? AND node_id=?").bind(achievementId, nodeId).first();
      if (!definition) return json({ error: "Achievement does not match this story page." }, 400);
      await env.DB.prepare("INSERT OR IGNORE INTO achievement_unlocks (id, vatar_player_id, achievement_id) VALUES (?, ?, ?)")
        .bind(crypto.randomUUID(), auth.player.playerId, achievementId).run();
    }
    const rows = await env.DB.prepare("SELECT achievement_id AS id, unlocked_at AS unlockedAt FROM achievement_unlocks WHERE vatar_player_id=? ORDER BY unlocked_at")
      .bind(auth.player.playerId).all();
    const total = await env.DB.prepare("SELECT COUNT(*) AS total FROM achievements").first();
    return json({ unlocked: rows.results || [], count: (rows.results || []).length, total: Number(total?.total || 0) });
  }
  if (path === "/api/vatar/hint" && request.method === "POST") {
    const auth = await authenticatedPlayer(request, env);
    if (!auth) return json({ error: "A valid Vatar session is required." }, 401);
    const access = await env.DB.prepare("SELECT 1 AS active FROM vatar_entitlements WHERE player_id=? AND entitlement='full_privileges' LIMIT 1")
      .bind(auth.player.playerId).first();
    if (!access) return json({ error: "Full privileges are required." }, 402);
    const nodeId = typeof auth.body.nodeId === "string" ? auth.body.nodeId : "";
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(nodeId)) return json({ error: "Invalid page id." }, 400);
    const storyResponse = await env.ASSETS.fetch(new Request(new URL("/story/Lagos_thriller.json", url.origin)));
    if (!storyResponse.ok) return json({ error: "Story data is unavailable." }, 503);
    const story = await storyResponse.json();
    const node = story.nodes?.find((item) => item.id === nodeId);
    if (!node?.hint) return json({ error: "No hint is available for this page." }, 404);
    return json({ hint: node.hint });
  }
  if (path === "/api/vatar/entitlements" && request.method === "POST") {
    const auth = await authenticatedPlayer(request, env);
    if (!auth) return json({ error: "A valid Vatar session is required." }, 401);
    await recordPlayer(env.DB, auth.player);
    const owned = await env.DB.prepare("SELECT e.purchase_id AS purchaseId FROM vatar_entitlements e WHERE e.player_id=? AND e.entitlement='full_privileges'")
      .bind(auth.player.playerId).all();
    let active = false;
    for (const item of owned.results || []) {
      const checked = await api(`/purchases/${encodeURIComponent(item.purchaseId)}`, env.VATAR_SECRET);
      if (checked.ok && checked.data.status !== "refunded" && checked.data.mode === (env.VATAR_MODE || "test")) active = true;
      else if (checked.ok && checked.data.status === "refunded") {
        await env.DB.prepare("DELETE FROM vatar_entitlements WHERE player_id=? AND purchase_id=?").bind(auth.player.playerId, item.purchaseId).run();
      }
    }
    return json({ privileges: active, playerId: auth.player.playerId, name: auth.player.name || "" });
  }
  return null;
}
