// Server-owned product catalog. Prices and SKUs never ship to the client bundle;
// the client reads them from GET /api/catalog at runtime.
export const CURRENCY = "NGN";
export const POLICY_VERSION = "2026-12-01";

export const CATALOG = [
  {
    id: "patron",
    kind: "patron",
    name: "Full privileges",
    blurb:
      "Unlimited rewinds, the hint bulb, the chapter bar, and theme control. Every chapter is free either way.",
    amount: "3000.00",
    currency: CURRENCY
  },
  {
    id: "tip",
    kind: "tip",
    name: "Leave a tip",
    blurb: "Choose any amount you would like to contribute. Tips do not unlock features.",
    amount: null,
    currency: CURRENCY
  },
];

export function findSku(id) {
  return CATALOG.find((s) => s.id === id);
}

/** Public view: only what a storefront needs. */
export function publicCatalog() {
  return CATALOG.map(({ id, kind, name, blurb, amount, currency }) => ({
    id,
    kind,
    name,
    blurb,
    amount,
    currency
  }));
}

/** What a verified purchase grants. Tips grant nothing. */
export function grantsFor(skuId) {
  return findSku(skuId)?.kind === "patron" ? { privileges: true } : { privileges: false };
}
