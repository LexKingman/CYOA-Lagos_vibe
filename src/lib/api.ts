export interface Sku {
  id: string;
  kind: "patron" | "tip";
  name: string;
  blurb: string;
  amount: number;
  currency: string;
}

export interface Catalog {
  currency: string;
  policyVersion: string;
  skus: Sku[];
}

/** What the server says this reader may do. The client never decides this itself. */
export interface Entitlements {
  privileges: boolean;
  lifetimeCents: number;
  restoreCodes: string[];
}

export interface CheckoutInput {
  skuId: string;
  email?: string;
  consent?: boolean;
}

const TOKEN_KEY = "lantern.token";

function token(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function setToken(value: string) {
  try {
    localStorage.setItem(TOKEN_KEY, value);
  } catch {
    /* private mode */
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  const t = token();
  if (t) headers.authorization = `Bearer ${t}`;
  if (init.body) headers["content-type"] = "application/json";
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let detail: unknown = null;
    try {
      detail = await res.json();
    } catch {
      /* no body */
    }
    throw Object.assign(new Error(`API ${res.status}`), { status: res.status, detail });
  }
  return (await res.json()) as T;
}

export async function ensureSession(): Promise<Entitlements | null> {
  if (token()) {
    try {
      return await call<Entitlements>("/api/entitlements");
    } catch {
      /* stale token: mint a new one */
    }
  }
  const session = await call<{ token: string } & Entitlements>("/api/session", { method: "POST" });
  setToken(session.token);
  return { privileges: session.privileges, lifetimeCents: session.lifetimeCents, restoreCodes: session.restoreCodes };
}

export const api = {
  catalog: () => call<Catalog>("/api/catalog"),
  entitlements: () => call<Entitlements>("/api/entitlements"),
  checkout: (input: CheckoutInput) =>
    call<{ url: string; reference: string; provider: string }>("/api/checkout", {
      method: "POST",
      body: JSON.stringify(input)
    }),
  stubComplete: (reference: string) =>
    call<Entitlements>("/api/checkout/stub-complete", {
      method: "POST",
      body: JSON.stringify({ reference })
    }),
  restore: (code: string) =>
    call<Entitlements>("/api/restore", { method: "POST", body: JSON.stringify({ code }) }),
  hint: (nodeId: string) =>
    call<{ hint: string }>(`/api/hint?node=${encodeURIComponent(nodeId)}`),
  spendRewind: () => call<Entitlements>("/api/rewinds/spend", { method: "POST" })
};
