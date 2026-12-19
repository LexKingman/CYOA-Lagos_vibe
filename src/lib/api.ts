import { isVatarBuild, vatarSession } from "./vatar";
export interface Sku {
  id: string;
  kind: "patron" | "tip";
  name: string;
  blurb: string;
  amount: string | null;
  currency: string;
}
export interface Catalog { currency: string; policyVersion: string; skus: Sku[]; }
export interface Entitlements { privileges: boolean; lifetimeCents: number; restoreCodes: string[]; }
export interface CheckoutInput { skuId: string; amount?: string; email?: string; consent?: boolean; }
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
  register: async (email: string, password: string) => {
    await ensureSession();
    return call<AccountResult & { verificationSent: boolean }>("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password }) });
  },
  login: async (email: string, password: string) => {
    await ensureSession();
    return call<AccountResult>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
  },
  resendVerification: () =>
    call<{ sent: boolean; alreadyVerified?: boolean }>("/api/auth/resend-verification", { method: "POST" }),
  logout: async () => {
    await call<{ok:boolean}>("/api/auth/logout", { method: "POST" });
    clearSessionToken();
  },
  revokeDevice: (id: string) =>
    call<ReaderAccount>(`/api/devices/${encodeURIComponent(id)}/revoke`, { method: "POST" }),
  progress: () => call<{progress: {storyVersion:string; state: import("../engine/types").GameState; updatedAt:string} | null}>("/api/progress"),
  saveProgress: (storyVersion: string, state: import("../engine/types").GameState) =>
    call<{ok:boolean}>("/api/progress", { method: "PUT", body: JSON.stringify({ storyVersion, state }) }),
  checkout: async (input: CheckoutInput) => {
    await ensureSession();
    return call<{ url: string; reference: string; provider: string }>("/api/checkout", { method: "POST", body: JSON.stringify(input) });
  },
  stubComplete: (reference: string) =>
    call<Entitlements>("/api/checkout/stub-complete", { method: "POST", body: JSON.stringify({ reference }) }),
  restore: (code: string) => call<Entitlements>("/api/restore", { method: "POST", body: JSON.stringify({ code }) }),
  issueRestoreCode: () => call<{ code: string }>("/api/restore-code", { method: "POST" }),
  achievementStats: async () => {
    if (isVatarBuild) {
      const session = await vatarSession();
      const response = await fetch("/api/vatar/achievements", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session }) });
      if (!response.ok) throw new Error("Vatar achievements are unavailable.");
      return response.json() as Promise<{ unlocked: { id: string; unlockedAt: string }[]; count: number; total: number }>;
    }
    await ensureSession(); return call<{ unlocked: { id: string; unlockedAt: string }[]; count: number; total: number }>("/api/achievements");
  },
  unlockAchievement: async (achievementId: string, nodeId: string) => {
    if (isVatarBuild) {
      const session = await vatarSession();
      const response = await fetch("/api/vatar/achievements", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session, achievementId, nodeId }) });
      if (!response.ok) throw new Error("Achievement could not be saved.");
      return response.json() as Promise<{ unlocked: { id: string; unlockedAt: string }[]; count: number; total: number }>;
    }
    await ensureSession(); return call<{ unlocked: { id: string; unlockedAt: string }[]; count: number; total: number }>("/api/achievements/unlock", { method: "POST", body: JSON.stringify({ achievementId, nodeId }) });
  },
  hint: async (nodeId: string) => {
    if (isVatarBuild) {
      const session = await vatarSession();
      const response = await fetch("/api/vatar/hint", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session, nodeId }) });
      if (!response.ok) throw Object.assign(new Error("Hint unavailable."), { status: response.status });
      return response.json() as Promise<{ hint: string }>;
    }
    return call<{ hint: string }>(`/api/hint?node=${encodeURIComponent(nodeId)}`);
  },
  spendRewind: () => call<Entitlements>("/api/rewinds/spend", { method: "POST" })
};
