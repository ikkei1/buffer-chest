# Buffer Chest

Factorio servers in a browser tab (being tested). A server runs in a [Tidemark](https://github.com/tidemarksh/tidemark)
light machine (x86-64 Linux, in the page), and players join it with their usual Factorio client through one relay
(the edge). Not affiliated with Wube Software; Factorio is theirs, and the server is downloaded from factorio.com.

Based on [Shulker](https://github.com/MuNeNiCK/shulker) (Minecraft servers in a browser tab, MIT OR Apache-2.0).

The plan and each phase's results are in [docs/plan-ja.md](docs/plan-ja.md) (Japanese).

## Layout

| Directory | What |
| --------- | ---- |
| `image/`  | the servers' one disk image: Debian 13 and the scripts that install and run Factorio's headless server |
| `edge/`   | the relay (Rust): the tabs' tunnels, the servers' way out (Wisp, an allow list), players' UDP by port |
| `web/`    | the page (Vite, Solid): servers made, run and joined from this browser |
| `e2e/`    | measurements and tests (Node.js with Tidemark's SDK; the page in Chrome through Playwright) |

## Building

```sh
sh image/build.sh                                        # image/out/bufferchest-x86_64.qcow2 (needs Docker)
(cd e2e && npm install)
node --experimental-wasm-jspi e2e/phase0.mjs             # install, make a map, benchmark, start, stop
HOLD=1 node --experimental-wasm-jspi e2e/phase0.mjs      # ... and keep it: join at localhost:34300
sh e2e/native-bench.sh 2.1.25                            # the same benchmark on this computer (Linux or WSL)
sh e2e/stress/make-save.sh && node --experimental-wasm-jspi e2e/stress-bench.mjs   # a big factory
(cd edge && cargo build --release)                       # the edge (Linux or WSL)
(cd web && npm install && npm run dev)                   # the page, its edge at ws://127.0.0.1:8787 (VITE_BUFFERCHEST_EDGE)
node --experimental-wasm-jspi e2e/edge.mjs               # the edge end to end (WSL), a server in Node.js behind it
node e2e/browser.mjs                                     # the page end to end in Chrome: make, run, join, benchmark, stop
SITE=pages node e2e/browser.mjs                          # ... the built site served as GitHub Pages serves it
```

## Publishing on GitHub Pages

`.github/workflows/pages.yml` builds the disk image and the page on every push to `master` and publishes them
together (the image at `<site>/image/bufferchest-x86_64.qcow2`).

1. In the repository's Settings → Pages, set the source to **GitHub Actions**.
2. Optionally, in Settings → Secrets and variables → Actions → Variables, set `BUFFERCHEST_EDGE` (the edge, `wss://…`)
   and `BUFFERCHEST_ISSUES` (where problems are reported). Without an edge, the page uses one on the visitor's own
   computer (`ws://127.0.0.1:8787`); a visitor can also give another in the page's Settings.
3. Push to `master`, or run the workflow by hand.

GitHub Pages sends no headers of a site's own, so the page installs a service worker (`web/public/coi-sw.js`) that
adds the cross-origin isolation headers its machines need, and loads once more through it. A project site is served
under `/<repository>/`; the build takes that path from Pages (`BUFFERCHEST_BASE`), and `404.html` is the page itself,
for its own paths. The edge cannot run on GitHub Pages: it needs a host of its own, with TLS for `wss://`.

GitHub Pages also compresses what it serves, byte ranges too, which a disk read as it is read cannot use: the workflow
publishes the image in parts as well (`web/scripts/image-parts.mjs`), and the service worker answers the image's
ranges from them.

## Third-party software

Buffer Chest does not include Factorio. Each server downloads Wube Software's own headless server from factorio.com
when it first starts, checked against factorio.com's SHA-256 list, under [Factorio's terms](https://factorio.com/terms-of-service),
which allow the free headless server to be run for other players. Factorio is a trademark of Wube Software; Buffer
Chest is not affiliated with Wube Software.

The disk image the site publishes (`image/`, built by `image/Dockerfile`) is made of Debian 13 ("trixie") packages,
each under its own license (many under the GNU GPL): the packages and their versions are those `image/Dockerfile`
installs from Debian at the image's build. Their source code is in Debian's archive: <https://sources.debian.org/>,
and every version Debian has published at <https://snapshot.debian.org/>. If you cannot find a package's source there,
open an issue and it will be provided.

The machine's Linux kernel is Tidemark's (`@tidemarksh/linux-x86_64`, GPL-2.0, loaded from the npm package by the
page), and the page uses Tidemark's SDK (`@tidemarksh/sdk`, MIT or Apache-2.0); their sources are at
<https://github.com/tidemarksh/tidemark>. The image's scripts and the edge are derived from
[Shulker](https://github.com/MuNeNiCK/shulker) (MIT or Apache-2.0, Copyright 2026 The Tidemark Authors).

## License

MIT or Apache-2.0, at your option.
