// Buffer Chest's service worker, for a static host such as GitHub Pages.
//
// The machines' threads share memory, which needs a cross-origin isolated page, and that needs two headers on the page
// (and on its workers' scripts) that such a host does not send: this worker adds them to this site's own pages and
// worker scripts.
//
// And the host compresses what it serves, ranges too: a range of a disk image comes as a range of its gzip, which
// cannot be read. Where the site has an image's parts (<image>.parts/<i>, made by scripts/image-parts.mjs, with
// <image>.json), this worker answers the image's HEAD and its ranges from them, each part fetched whole.
//
// Every other request (the kernels from the CDN, …) goes on as the browser would send it.
const ISOLATED = new Set(["document", "iframe", "worker", "sharedworker"]);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const r = e.request;
  const url = new URL(r.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith(".qcow2") && (r.method === "HEAD" || r.headers.has("Range"))) {
    e.respondWith(image(r, url.pathname));
    return;
  }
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

// --- disk images in parts

/** path → its manifest ({ size, part, parts, sha256 }), or null where the site has none */
const manifests = new Map();
function manifest(path) {
  let m = manifests.get(path);
  if (!m) {
    m = fetch(`${path}.json`, { cache: "no-cache" })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => (manifests.delete(path), null));
    manifests.set(path, m);
    // (a site published again may have another image: asked again after a while)
    setTimeout(() => manifests.get(path) === m && manifests.delete(path), 60_000);
  }
  return m;
}

/** the parts fetched last (a read in order asks for one part a few times: 256 KiB at a time) */
const kept = new Map();
const KEEP = 24;
function part(path, m, i) {
  const key = `${m.sha256}/${i}`;
  let p = kept.get(key);
  if (p) kept.delete(key);
  else {
    p = fetch(`${path}.parts/${i}?v=${m.sha256.slice(0, 16)}`).then(async (res) => {
      const bytes = new Uint8Array(await res.arrayBuffer());
      const want = Math.min(m.part, m.size - i * m.part);
      if (!res.ok || bytes.length !== want) throw new Error(`${path}: part ${i} came as ${res.status} with ${bytes.length} bytes`);
      return bytes;
    });
    p.catch(() => kept.get(key) === p && kept.delete(key));
  }
  kept.set(key, p);
  while (kept.size > KEEP) kept.delete(kept.keys().next().value);
  return p;
}

async function image(r, path) {
  const m = await manifest(path);
  if (!m) return fetch(r);
  const headers = {
    "Content-Type": "application/octet-stream",
    "Accept-Ranges": "bytes",
    ETag: `"${m.sha256.slice(0, 32)}"`,
  };
  if (r.method === "HEAD") return new Response(null, { headers: { ...headers, "Content-Length": String(m.size) } });
  const range = r.headers.get("Range").match(/^bytes=(\d+)-(\d*)$/);
  const from = range ? Number(range[1]) : m.size;
  const to = range && range[2] !== "" ? Math.min(Number(range[2]), m.size - 1) : m.size - 1;
  if (r.method !== "GET" || !range || from > to) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${m.size}` } });
  }
  const first = Math.floor(from / m.part);
  const last = Math.floor(to / m.part);
  const parts = await Promise.all(Array.from({ length: last - first + 1 }, (_, k) => part(path, m, first + k)));
  const body = new Uint8Array(to - from + 1);
  parts.forEach((bytes, k) => {
    const at = (first + k) * m.part;
    const a = Math.max(from, at);
    const b = Math.min(to + 1, at + bytes.length);
    body.set(bytes.subarray(a - at, b - at), a - from);
  });
  return new Response(body, {
    status: 206,
    headers: { ...headers, "Content-Range": `bytes ${from}-${to}/${m.size}`, "Content-Length": String(body.length) },
  });
}
