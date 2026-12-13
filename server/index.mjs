import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { createAuth } from "./lib/auth.mjs";
import { createLedger } from "./lib/ledger.mjs";
import { createApi } from "./lib/api.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const DATA_DIR = process.env.DATA_DIR || join(ROOT, "data");
const DIST = join(ROOT, "dist");
const PUBLIC = join(ROOT, "public");
const PORT = Number(process.env.PORT || 3000);

const auth = createAuth(DATA_DIR);
const ledger = createLedger(DATA_DIR);
const api = createApi({ auth, ledger, dataDir: DATA_DIR });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8"
};

function serveStatic(req, res, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Malformed percent-encoding (bot scans, truncated links). Never let it throw.
    res.writeHead(400, { "content-type": "text/plain" }).end("Bad request");
    return;
  }
  if (decoded.includes("\0") || decoded.split(/[/\\]/).includes("..")) {
    res.writeHead(400, { "content-type": "text/plain" }).end("Bad request");
    return;
  }
  const rel = normalize(decoded).replace(/^(\.\.[/\\])+/, "");
  // Story JSON is authored in public/story and needed in dev as well as after a build.
  const inPublicStory = rel.startsWith("story/");
  let file = join(inPublicStory ? PUBLIC : DIST, rel);
  const root = inPublicStory ? PUBLIC : DIST;
  if (!file.startsWith(root)) {
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
    return;
  }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) {
    // SPA fallback, but never for API or asset paths.
    if (extname(pathname)) {
      res.writeHead(404).end("Not found");
      return;
    }
    file = join(DIST, "index.html");
    if (!existsSync(file)) {
      res.writeHead(503, { "content-type": "text/plain" }).end("Run the build first: npm run build");
      return;
    }
  }
  const ext = extname(file);
  const immutable = /\/assets\//.test(file);
  res.writeHead(200, {
    "content-type": MIME[ext] || "application/octet-stream",
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache"
  });
  createReadStream(file).pipe(res);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (url.pathname.startsWith("/api/")) {
    try {
      await api(req, res, url);
    } catch (err) {
      console.error("api error", err);
      if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" }).end('{"error":"Server error"}');
    }
    return;
  }
  serveStatic(req, res, url.pathname);
});

// Last line of defence: one bad request must never take the process down.
process.on("uncaughtException", (err) => {
  console.error("uncaught exception", err);
});
process.on("unhandledRejection", (err) => {
  console.error("unhandled rejection", err);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`lantern listening on http://0.0.0.0:${PORT}`);
  if (!ledger.verify()) console.warn("ledger hash chain does not verify; inspect", ledger.file);
});
