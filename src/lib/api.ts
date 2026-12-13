export interface Sku {
  id: string;
  kind: "patron" | "tip";
  name: string;
  blurb: string;
  amount: number;
  currency: string;
}
export interface Catalog { currency: string; policyVersion: string; skus: Sku[]; }
export interface Entitlements { privileges: boolean; lifetimeCents: number; restoreCodes: string[]; }
export interface CheckoutInput { skuId: string; email?: string; consent?: boolean; }
export interface ReaderDevice { id: string; label: string; createdAt: string; lastSeenAt: string; active: number; }
export interface ReaderAccount { email: string | null; emailVerified: boolean; devices: ReaderDevice[]; maxDevices: number; }
export interface AccountResult extends Entitlements { account: ReaderAccount; }

const TOKEN_KEY = "lantern.token";
function token(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
function setToken(value: string) {
  try { localStorage.setItem(TOKEN_KEY, value); } catch { /* private mode */ }
}
export function clearSessionToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  const t = token();
  if (t) headers.authorization = `Bearer ${t}`;
  if (init.body) headers["content-type"] = "application/json";
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let detail: unknown = null;
    try { detail = await res.json(); } catch { /* no body */ }
    const message = detail && typeof detail === "object" && "error" in detail ? String((detail as {error:unknown}).error) : `API ${res.status}`;
    throw Object.assign(new Error(message), { status: res.status, detail });
  }
  return (await res.json()) as T;
}
export async function ensureSession(): Promise<Entitlements | null> {
  if (token()) {
    try { return await call<Entitlements>("/api/entitlements"); }
    catch { clearSessionToken(); }
  }
  const session = await call<{ token: string } & Entitlements>("/api/session", { method: "POST" });
  setToken(session.token);
  return { privileges: session.privileges, lifetimeCents: session.lifetimeCents, restoreCodes: session.restoreCodes };
}
export const api = {
  catalog: () => call<Catalog>("/api/catalog"),
  entitlements: () => call<Entitlements>("/api/entitlements"),
  account: () => call<AccountResult>("/api/account"),
  register: (email: string, password: string, inviteCode?: string) =>
    call<AccountResult>("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password, inviteCode }) }),
  login: (email: string, password: string) =>
    call<AccountResult>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: async () => {
    await call<{ok:boolean}>("/api/auth/logout", { method: "POST" });
    clearSessionToken();
  },
  revokeDevice: (id: string) =>
    call<ReaderAccount>(`/api/devices/${encodeURIComponent(id)}/revoke`, { method: "POST" }),
  progress: () => call<{progress: {storyVersion:string; state: import("../engine/types").GameState; updatedAt:string} | null}>("/api/progress"),
  saveProgress: (storyVersion: string, state: import("../engine/types").GameState) =>
    call<{ok:boolean}>("/api/progress", { method: "PUT", body: JSON.stringify({ storyVersion, state }) }),
  checkout: (input: CheckoutInput) =>
    call<{ url: string; reference: string; provider: string }>("/api/checkout", { method: "POST", body: JSON.stringify(input) }),
  stubComplete: (reference: string) =>
    call<Entitlements>("/api/checkout/stub-complete", { method: "POST", body: JSON.stringify({ reference }) }),
  restore: (code: string) => call<Entitlements>("/api/restore", { method: "POST", body: JSON.stringify({ code }) }),
  hint: (nodeId: string) => call<{ hint: string }>(`/api/hint?node=${encodeURIComponent(nodeId)}`),
  spendRewind: () => call<Entitlements>("/api/rewinds/spend", { method: "POST" })
};
