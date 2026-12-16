// A static server that serves a built site as GitHub Pages does, for the tests: under a path (/<base>/, the path
// without its slash sent there), no headers of the site's own (no cross-origin isolation: the page's service worker
// adds it), byte ranges, and 404.html (with status 404) at every path that is not a file.
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};

/** Serve `dir` at `base` ("/name/"), and `extra` ({ "image/": dir }) under it: the server, listening on `port`. */
export function servePages({ dir, base, extra = {}, port }) {
  const file = (path) => {
    for (const [prefix, from] of Object.entries(extra)) if (path.startsWith(prefix)) return join(from, path.slice(prefix.length));
    return join(dir, path);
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
            found = { p, size: s.size };
            break;
          }
        } catch {}
      }
    }
    if (!found) {
      const p = join(dir, "404.html");
      res.writeHead(404, { "Content-Type": TYPES[".html"], "Content-Length": statSync(p).size });
      createReadStream(p).pipe(res);
      return;
    }
    const type = TYPES[extname(found.p)] ?? "application/octet-stream";
    const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
    if (req.headers.range && !range) {
      res.writeHead(416, { "Content-Range": `bytes */${found.size}` }).end();
      return;
    }
    if (range) {
      let start = range[1] === "" ? found.size - Number(range[2]) : Number(range[1]);
      let end = range[1] === "" || range[2] === "" ? found.size - 1 : Math.min(Number(range[2]), found.size - 1);
      start = Math.max(0, start);
      if (start > end || start >= found.size) {
        res.writeHead(416, { "Content-Range": `bytes */${found.size}` }).end();
        return;
      }
      res.writeHead(206, {
        "Content-Type": type,
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes ${start}-${end}/${found.size}`,
        "Content-Length": end - start + 1,
      });
      if (req.method === "HEAD") res.end();
      else createReadStream(found.p, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": found.size });
    if (req.method === "HEAD") res.end();
    else createReadStream(found.p).pipe(res);
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok(server)));
}
