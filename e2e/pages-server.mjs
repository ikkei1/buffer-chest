// A static server that serves a built site as GitHub Pages does, for the tests: under a path (/<base>/, the path
// without its slash sent there), no headers of the site's own (no cross-origin isolation: the page's service worker
// adds it), 404.html (with status 404) at every path that is not a file, and byte ranges, which, as GitHub Pages does,
// are ranges of the gzip-compressed file when the browser takes gzip (and it always does) for a type the host
// compresses (application/octet-stream among them): such a range cannot be read, and the size is the compressed one.
import { readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { gzipSync } from "node:zlib";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};
/** The types served compressed. */
const COMPRESSED = new Set(Object.values(TYPES).concat("application/octet-stream"));

/** Serve `dir` at `base` ("/name/"), and `extra` ({ "image/": dir }) under it: the server, listening on `port`. */
export function servePages({ dir, base, extra = {}, port }) {
  const file = (path) => {
    for (const [prefix, from] of Object.entries(extra)) if (path.startsWith(prefix)) return join(from, path.slice(prefix.length));
    return join(dir, path);
  };
  // (a file's gzip, made once)
  const gzipped = new Map();
  const gzipOf = (p, mtime) => {
    const key = `${p}:${mtime}`;
    if (!gzipped.has(key)) gzipped.set(key, gzipSync(readFileSync(p)));
    return gzipped.get(key);
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const path = decodeURIComponent(url.pathname);
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (path === base.slice(0, -1)) {
      res.writeHead(301, { Location: base + url.search }).end();
      return;
    }
    let found;
    if (path.startsWith(base) && !normalize(path).includes("..")) {
      for (const p of [file(path.slice(base.length)), join(file(path.slice(base.length)), "index.html")]) {
        try {
          const s = statSync(p);
          if (s.isFile()) {
            found = { p, mtime: s.mtimeMs };
            break;
          }
        } catch {}
      }
    }
    const status = found ? 200 : 404;
    if (!found) found = { p: join(dir, "404.html"), mtime: statSync(join(dir, "404.html")).mtimeMs };
    const type = TYPES[extname(found.p)] ?? "application/octet-stream";
    const gzip = COMPRESSED.has(type) && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
    const body = gzip ? gzipOf(found.p, found.mtime) : readFileSync(found.p);
    const headers = {
      "Content-Type": type,
      "Accept-Ranges": "bytes",
      "Last-Modified": new Date(found.mtime).toUTCString(),
      ETag: `${gzip ? "W/" : ""}"${Math.floor(found.mtime / 1000).toString(16)}-${statSync(found.p).size.toString(16)}"`,
      Vary: "Accept-Encoding",
      ...(gzip ? { "Content-Encoding": "gzip" } : {}),
    };
    const range = status === 200 && req.headers.range ? req.headers.range.match(/^bytes=(\d*)-(\d*)$/) : undefined;
    if (range === null) {
      res.writeHead(416, { "Content-Range": `bytes */${body.length}` }).end();
      return;
    }
    let part = body;
    let code = status;
    if (range) {
      const start = Math.max(0, range[1] === "" ? body.length - Number(range[2]) : Number(range[1]));
      const end = range[1] === "" || range[2] === "" ? body.length - 1 : Math.min(Number(range[2]), body.length - 1);
      if (start > end || start >= body.length) {
        res.writeHead(416, { "Content-Range": `bytes */${body.length}` }).end();
        return;
      }
      part = body.subarray(start, end + 1);
      code = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${body.length}`;
    }
    res.writeHead(code, { ...headers, "Content-Length": part.length });
    res.end(req.method === "HEAD" ? undefined : part);
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok(server)));
}
