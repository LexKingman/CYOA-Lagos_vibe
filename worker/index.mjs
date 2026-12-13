import { publicCatalog, CURRENCY, POLICY_VERSION } from "../server/lib/catalog.mjs";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/catalog" && request.method === "GET") {
      return json({
        currency: CURRENCY,
        policyVersion: POLICY_VERSION,
        skus: publicCatalog()
      });
    }

    if (url.pathname.startsWith("/api/")) {
      return json({ error: "This API route is not yet connected to the Cloudflare D1 backend." }, 503);
    }

    return env.ASSETS.fetch(request);
  }
};
