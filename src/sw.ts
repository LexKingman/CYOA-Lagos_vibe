/// <reference lib="webworker" />

import { clientsClaim } from "workbox-core";
import {
  cleanupOutdatedCaches,
  matchPrecache,
  precacheAndRoute
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { NetworkFirst } from "workbox-strategies";

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

// Register the story route before the precache route. This ensures online
// readers revalidate story JSON against Cloudflare instead of being served the
// precached copy indefinitely. NetworkFirst also refreshes its runtime cache.
registerRoute(
  ({ request, url }) =>
    request.method === "GET" &&
    url.origin === self.location.origin &&
    /^\/story\/.*\.json$/.test(url.pathname),
  new NetworkFirst({
    cacheName: "story-network-v1",
    networkTimeoutSeconds: 5,
    plugins: [
      {
        async handlerDidError({ request }) {
          const precached = await matchPrecache(request);
          if (precached) return precached;
          throw new Error("Story is unavailable online and has no offline copy.");
        }
      }
    ]
  }),
  "GET"
);

// Keep the full installation-time precache so first-time offline reading works.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
clientsClaim();

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") void self.skipWaiting();
});

// The app shell is available offline. API requests are never navigations.
registerRoute(
  new NavigationRoute(
    async () => {
      const { createHandlerBoundToURL } = await import("workbox-precaching");
      return createHandlerBoundToURL("/index.html")({ request: new Request("/index.html"), url: new URL("/index.html", self.location.origin), event: undefined as never, params: undefined as never });
    },
    { denylist: [/^\/api\//] }
  )
);
