// Derives a reader's entitlements from the ledger alone. Nothing is stored twice.
import { grantsFor } from "./catalog.mjs";

export function summarize(ledger, readerId) {
  const entries = ledger.forReader(readerId);
  const refunded = new Set();
  for (const e of entries) if (e.type === "refund") refunded.add(e.reference);

  // Every purchase that carries a restore code, so one code can restore everything.
  const purchasesByCode = new Map();
  for (const e of ledger.all()) {
    if (e.type !== "purchase" || !e.restoreCode) continue;
    if (!purchasesByCode.has(e.restoreCode)) purchasesByCode.set(e.restoreCode, []);
    purchasesByCode.get(e.restoreCode).push(e);
  }

  let privileges = false;
  let lifetimeCents = 0;
  const restoreCodes = [];

  for (const e of entries) {
    if (e.type === "purchase" && !refunded.has(e.reference)) {
      if (grantsFor(e.skuId).privileges) privileges = true;
      lifetimeCents += e.amount ?? 0;
      if (e.restoreCode && !restoreCodes.includes(e.restoreCode)) restoreCodes.push(e.restoreCode);
    }
    // A restored code counts every purchase under it, each only while it still stands.
    if (e.type === "restore") {
      for (const source of purchasesByCode.get(e.code) ?? []) {
        if (!refunded.has(source.reference) && grantsFor(source.skuId).privileges) privileges = true;
      }
    }
  }

  return { privileges, lifetimeCents, restoreCodes };
}

export function entitlementsFor(ledger, readerId) {
  return summarize(ledger, readerId);
}
