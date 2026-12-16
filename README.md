# Buffer Chest

**Factorio servers that run in a browser tab.** You make a server in the page; your friends join it from Factorio
with *Multiplayer → Connect to address*, as with any other server. No server to rent, no ports to open on your router.

[日本語の README](README.ja.md) · Being tested: things may be slow or break.

Not affiliated with Wube Software. Factorio is theirs: Buffer Chest does not include it, and each server downloads the
official headless server from factorio.com (see [Third-party software](#third-party-software)).

## How it works

```
 Your browser tab                                  The edge (a small relay with a public address)
 ┌──────────────────────────────────┐   WebSocket   ┌───────────────────────┐   UDP    ┌──────────────────┐
 │ a Linux machine (Tidemark)       │◄─────────────►│ one UDP port a server │◄────────►│ your friends'    │
 │  └ Factorio's headless server    │               │ (<name>.<domain>:port)│          │ Factorio clients │
 └──────────────────────────────────┘               └───────────────────────┘          └──────────────────┘
```

- The server is Wube's own headless server, run in a [Tidemark](https://github.com/tidemarksh/tidemark) light machine:
  x86-64 Linux running in WebAssembly inside the page. Its map and files stay in your browser.
- Players cannot reach a browser tab, so they come through **the edge**: it gives each server a UDP port and carries
  its players' packets to the tab over one WebSocket. The edge only relays; it keeps nothing but the servers' names.
- The site itself (the page and the disk image) is static: it can be served by GitHub Pages.

## Using it

1. Open the site in Chrome or Edge (about 5 GB of free memory for each server running).
2. **Servers → New server**: pick the version, Space Age, and the map. The first start downloads Factorio (about
   70 MB) and makes the map: about a minute or two. Later starts take about 30 seconds.
3. When it says **Running**, copy the **Address** and send it to your friends.
4. In Factorio: **Multiplayer → Connect to address**, paste, connect.

Keep the tab open while you play: closing it stops the server (its map is saved). The page's own *Guide* says more.

### The edge

The page needs an edge to reach players. The site may name one (`BUFFERCHEST_EDGE` when it is built); if not, it uses
one on your own computer (`ws://127.0.0.1:8787`). Either can be changed for your browser in **Settings → Edge**.

To run an edge on your computer you need Linux. On Windows, use **WSL** (Windows Subsystem for Linux: Linux run inside
Windows, a part of Windows; `wsl --install` in PowerShell sets it up), and in it:

```sh
(cd edge && cargo build --release)
edge/target/release/bufferchest-edge --http 0.0.0.0:8787 --ports 34200-34209 --allow-origin https://<the site's origin>
```

The addresses it gives (`<name>.bufferchest.localhost:<port>`) cannot be looked up by Factorio. In **Settings → Edge**,
set **Host players type** to the edge's address on the network (on WSL, the IP address `hostname -I` prints in WSL; it may change when the computer restarts), and players type
`<that address>:<port>`. Players outside your network need that UDP port range forwarded to the edge.

A public edge runs on a machine with a public IP address and a domain: `--https` takes a certificate from Let's
Encrypt for `edge.<domain>`, and the DNS needs `edge.<domain>` and `*.<domain>` pointing at it. `bufferchest-edge --help`
lists its options.

## Publishing your own copy on GitHub Pages

`.github/workflows/pages.yml` builds the disk image and the page on every push to `master`, and publishes them.

1. In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**.
2. Optionally, in **Settings → Secrets and variables → Actions → Variables**, set `BUFFERCHEST_EDGE` (the edge,
   `wss://…`) and `BUFFERCHEST_ISSUES` (where problems are reported: a link appears in the page).
3. Push to `master`, or run the workflow by hand. The site is at `https://<user>.github.io/<repository>/`.

What the workflow takes care of, as GitHub Pages sends no headers of a site's own and compresses what it serves:

| Need | How |
|---|---|
| A cross-origin isolated page (the machine's threads share memory) | a service worker, `web/public/coi-sw.js`, adds the headers; the page loads once more through it |
| The disk image read in pieces (HTTP ranges) | Pages compresses ranges, which cannot be read: the image is also published in 1 MiB parts (`web/scripts/image-parts.mjs`), and the service worker answers ranges from them |
| The same image after publishing again | servers keep disks over the image: the workflow builds it again only when `image/` changes, and otherwise keeps the published one |
| The site under `/<repository>/` | the build takes the path from Pages (`BUFFERCHEST_BASE`), and `404.html` is the page itself |

Limits to know: a Pages site may be at most 1 GB (this one is about 170 MB) with a soft limit of 100 GB of traffic a
month (a new server reads some tens of MB of the image), and Pages is not for commercial services.

## Development

| Directory | What |
|---|---|
| `image/` | the servers' disk image: Debian 13 and the scripts that install and run Factorio's headless server |
| `edge/` | the relay (Rust): the tabs' tunnels ([docs/tunnel.md](docs/tunnel.md)), the servers' way out (Wisp, an allow list), players' UDP by port |
| `web/` | the page (Vite, Solid, Tidemark's SDK) |
| `e2e/` | measurements and tests (Node.js; the page in Chrome through Playwright) |

```sh
sh image/build.sh                                        # image/out/bufferchest-x86_64.qcow2 (needs Docker)
(cd edge && cargo build --release)                       # the edge (Linux or WSL)
(cd web && npm install && npm run dev)                   # the page; its edge at ws://127.0.0.1:8787 (VITE_BUFFERCHEST_EDGE)
(cd web && npm run check && npm run build)               # type check; the site in web/dist (BUFFERCHEST_BASE: its path)
```

Tests (`(cd e2e && npm install)` first; the browser tests use the edge built in WSL and the Chrome installed):

```sh
node e2e/browser.mjs                                     # the page in Chrome: make, run, join, benchmark, stop, delete
SITE=pages node e2e/browser.mjs                          # the same on the built site, served as GitHub Pages serves it
HOLD=1 node e2e/browser.mjs                              # keep the server running, to join it from Factorio
node --experimental-wasm-jspi e2e/edge.mjs               # the edge end to end, a server in Node.js behind it
node --experimental-wasm-jspi e2e/phase0.mjs             # the image in Node.js: install, make a map, benchmark
sh e2e/native-bench.sh 2.1.25                            # the same benchmark on this computer (Linux or WSL)
sh e2e/stress/make-save.sh && node --experimental-wasm-jspi e2e/stress-bench.mjs   # a big factory
```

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
<https://github.com/tidemarksh/tidemark>. Buffer Chest is based on [Shulker](https://github.com/MuNeNiCK/shulker)
(Minecraft servers in a browser tab; MIT or Apache-2.0, Copyright 2026 The Tidemark Authors).

## License

MIT or Apache-2.0, at your option.
