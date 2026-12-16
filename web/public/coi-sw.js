// Buffer Chest's service worker. The machines' threads share memory, which needs a cross-origin isolated page, and
// that needs two headers on the page (and on its workers' scripts) that a static host such as GitHub Pages does not
// send. This worker adds them to this site's own pages and worker scripts; every other request (the disk image's
// ranges, the kernels from the CDN) goes on as the browser would send it.
const ISOLATED = new Set(["document", "iframe", "worker", "sharedworker"]);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (new URL(r.url).origin !== self.location.origin) return;
  if (r.mode !== "navigate" && !ISOLATED.has(r.destination)) return;
  e.respondWith(
    fetch(r).then((res) => {
      if (res.status === 0 || res.type === "opaqueredirect") return res;
      const headers = new Headers(res.headers);
      headers.set("Cross-Origin-Opener-Policy", "same-origin");
      headers.set("Cross-Origin-Embedder-Policy", "require-corp");
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    }),
  );
});
