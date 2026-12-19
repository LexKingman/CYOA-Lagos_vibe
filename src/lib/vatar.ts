declare global {
  interface Window {
    Vatar?: {
      init(): Promise<{ player: { id: string; name: string; avatar: string | null }; session: string; mode: "test" | "live"; theme: "dark" | "light" }>;
      session(): Promise<{ session: string; exp: number }>;
      purchase(productId: string): Promise<{ purchaseId: string; productId: string }>;
      purchases(): Promise<{ purchaseId: string; productId: string }[]>;
      onPurchase(fn: (purchase: { purchaseId: string; productId: string }) => void): () => void;
      onPause(fn: () => void): () => void;
      onResume(fn: () => void): () => void;
      onTheme(fn: (theme: "dark" | "light") => void): () => void;
    };
  }
}
export const isVatarBuild = import.meta.env.VITE_VATAR_MODE === "true";
let initPromise: Promise<Awaited<ReturnType<NonNullable<Window["Vatar"]>["init"]>>> | null = null;
export async function loadVatarSdk() {
  if (window.Vatar) return window.Vatar;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-vatar-sdk="true"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Vatar SDK could not load.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://lagoslife.app/sdk/vatar-games-v1.js";
    script.async = true;
    script.dataset.vatarSdk = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Vatar SDK could not load."));
    document.head.appendChild(script);
  });
  if (!window.Vatar) throw new Error("Vatar SDK did not initialise.");
  return window.Vatar;
}
export async function initVatar() {
  if (!initPromise) initPromise = loadVatarSdk().then((sdk) => sdk.init());
  return initPromise;
}
export async function vatarSession() {
  const sdk = await loadVatarSdk();
  return (await sdk.session()).session;
}
export async function claimVatarPurchase(purchaseId: string) {
  const session = await vatarSession();
  const response = await fetch("/api/vatar/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session, purchaseId }) });
  if (!response.ok) throw new Error("Vatar could not confirm and deliver this purchase.");
  return response.json() as Promise<{ ok: boolean; productId: string; privileges: boolean }>;
}
export async function vatarEntitlements() {
  const session = await vatarSession();
  const response = await fetch("/api/vatar/entitlements", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session }) });
  if (!response.ok) throw new Error("Vatar access could not be checked.");
  return response.json() as Promise<{ privileges: boolean; playerId: string; name: string }>;
}
