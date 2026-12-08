import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";

/**
 * Append-only, hash-chained ledger on disk. Entitlements and rewind balances are
 * always derived by replaying it; nothing is ever updated in place.
 *
 * Entry kinds:
 *   session   reader first seen
 *   grant     free rewind allowance
 *   purchase  verified payment (webhook only)
 *   refund    reversed payment (webhook only)
 *   rewind    one rewind spent
 */
export function createLedger(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, "ledger.jsonl");
  if (!existsSync(file)) writeFileSync(file, "");

  const entries = readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  let lastHash = entries.length ? entries[entries.length - 1].hash : "0".repeat(64);
  let seq = entries.length ? entries[entries.length - 1].seq : 0;

  function append(entry) {
    seq += 1;
    const body = { ...entry, seq, ts: new Date().toISOString(), prev: lastHash };
    const hash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
    const record = { ...body, hash };
    appendFileSync(file, JSON.stringify(record) + "\n");
    entries.push(record);
    lastHash = hash;
    return record;
  }

  /** Verify the chain; a broken link means the file was edited by something else. */
  function verify() {
    let prev = "0".repeat(64);
    for (const e of entries) {
      const { hash, ...body } = e;
      const expect = createHash("sha256").update(JSON.stringify({ ...body, prev })).digest("hex");
      if (e.prev !== prev || hash !== expect) return false;
      prev = hash;
    }
    return true;
  }

  function forReader(readerId) {
    return entries.filter((e) => e.readerId === readerId);
  }

  return {
    file,
    append,
    verify,
    all: () => entries,
    forReader,
    has: (readerId, type, key) =>
      entries.some((e) => e.readerId === readerId && e.type === type && (!key || e.key === key)),
    /** Look up a checkout reference, used by both the stub and the webhook. */
    byReference: (reference) => entries.find((e) => e.reference === reference),
    newReference: () => "bachs_" + randomUUID().replace(/-/g, "").slice(0, 18),
    /** Short, typable code a reader can keep to restore a purchase on another device. */
    newRestoreCode: () => {
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let out = "";
      const bytes = randomUUID().replace(/-/g, "");
      for (let i = 0; i < 10; i++) out += alphabet[parseInt(bytes.slice(i * 2, i * 2 + 2), 16) % 32];
      return out.slice(0, 5) + "-" + out.slice(5);
    }
  };
}
