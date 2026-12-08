// Server-owned product catalog. Prices and SKUs never ship to the client bundle;
// the client reads them from GET /api/catalog at runtime.
export const CURRENCY = "USD";
export const POLICY_VERSION = "2026-12-01";

export const CATALOG = [
  {
    id: "patron",
    kind: "patron",
    name: "Full privileges",
    blurb:
      "Unlimited rewinds, the hint bulb, the chapter bar, and theme control. Every chapter is free either way.",
    amount: 700,
    currency: CURRENCY
  },
  {
    id: "tip-3",
    kind: "tip",
    name: "Leave a tip",
    blurb: "Three dollars to the writer. Nothing unlocks; it just helps.",
    amount: 300,
    currency: CURRENCY
  },
  {
    id: "tip-5",
    kind: "tip",
    name: "A larger tip",
    blurb: "Five dollars to the writer. Same as above, more of it.",
    amount: 500,
    currency: CURRENCY
  },
  {
    id: "tip-10",
    kind: "tip",
    name: "A generous tip",
    blurb: "Ten dollars. You have read the whole thing and it is going somewhere good.",
    amount: 1000,
    currency: CURRENCY
  }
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
