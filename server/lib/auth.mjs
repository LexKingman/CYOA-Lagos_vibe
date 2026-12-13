import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Reader identity without accounts. The server mints a signed token; the client
 * keeps it and sends it as a bearer token. The secret never leaves the server.
 */
export function createAuth(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const secretFile = join(dataDir, "secret.key");
  if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(32).toString("hex"), { mode: 0o600 });
  const secret = process.env.BACHS_SIGNING_SECRET || readFileSync(secretFile, "utf8").trim();

  const sign = (payload) => createHmac("sha256", secret).update(payload).digest("base64url");

  function mint(readerId = "r_" + randomUUID().replace(/-/g, "").slice(0, 20)) {
    const payload = Buffer.from(JSON.stringify({ sub: readerId, v: 1 })).toString("base64url");
    return { readerId, token: `${payload}.${sign(payload)}` };
  }

  function read(token) {
    if (!token || !token.includes(".")) return null;
    const [payload, sig] = token.split(".");
    if (!payload || !sig) return null;
    const expected = sign(payload);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      return typeof data.sub === "string" ? { readerId: data.sub } : null;
    } catch {
      return null;
    }
  }

  return { mint, read };
}
