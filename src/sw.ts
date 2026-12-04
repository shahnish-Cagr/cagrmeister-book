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

sw.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  const url = new URL(event.request.url);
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
