// Dev server: Vite in middleware mode, with the production API mounted at /api.
import { createServer as createHttpServer } from "node:http";
import { join } from "node:path";
import { createAuth } from "./lib/auth.mjs";
import { createLedger } from "./lib/ledger.mjs";
import { createApi } from "./lib/api.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const DATA_DIR = process.env.DATA_DIR || join(ROOT, "data");
const PORT = Number(process.env.PORT || 5173);

const { createServer: createViteServer } = await import("vite");
const vite = await createViteServer({
  root: ROOT,
  server: { middlewareMode: true, hmr: { port: 24679 } },
  appType: "spa"
});

const auth = createAuth(DATA_DIR);
const ledger = createLedger(DATA_DIR);
const api = createApi({ auth, ledger, dataDir: DATA_DIR });

const server = createHttpServer(async (req, res) => {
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
  vite.middlewares(req, res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`lantern dev on http://0.0.0.0:${PORT}`);
});
