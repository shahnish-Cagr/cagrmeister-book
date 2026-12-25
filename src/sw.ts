/// <reference lib="webworker" />

import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";

const sw = self as unknown as ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<string | { url: string; revision: string | null }>;
};

const NAV_TIMEOUT_MS = 3000;

sw.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();

let shell: ((options: { request: Request; event: FetchEvent; url: URL }) => Promise<Response>) | null = null;

const SPARK_CACHE = "cagr-sparks";
const LOGO_CACHE = "cagr-logos";

sw.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === "GET" && url.origin === sw.location.origin && url.pathname === "/api/market/spark") {
    event.respondWith(networkFirstCache(event.request, SPARK_CACHE));
    return;
  }
  if (event.request.method === "GET" && url.hostname === "api.dharun.dev" && url.pathname.startsWith("/v1/logos/")) {
    event.respondWith(cacheFirst(event.request, LOGO_CACHE));
    return;
  }
  if (event.request.mode !== "navigate") return;
  if (url.origin !== sw.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  event.respondWith(networkFirstDocument(event));
});

const manifest = self.__WB_MANIFEST as Array<string | { url: string; revision: string | null }>;
precacheAndRoute(manifest);

const shellUrl = manifest
  .map((entry) => (typeof entry === "string" ? entry : entry.url))
  .find((url) => url === "index.html" || url.endsWith("/index.html"));

if (shellUrl) shell = createHandlerBoundToURL(shellUrl);

async function networkFirstCache(request: Request, cacheName: string): Promise<Response> {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(request);
    return cached ?? Response.error();
  }
}

async function cacheFirst(request: Request, cacheName: string): Promise<Response> {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    return cached ?? Response.error();
  }
}

async function networkFirstDocument(event: FetchEvent): Promise<Response> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), NAV_TIMEOUT_MS);
  try {
    const response = await fetch(event.request, { signal: timeout.signal });
    if (response.ok) return response;
  } catch {
    // Offline, or the server did not answer in time.
  } finally {
    clearTimeout(timer);
  }
  if (!shell) return Response.error();
  return shell({ request: event.request, event, url: new URL(event.request.url) });
}
