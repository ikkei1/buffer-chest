// The web app end to end, in Chrome (headless, through Playwright): the edge (edge/, built in WSL) and the dev server
// (web/) on this computer. The page creates a server, which boots, installs Factorio and starts in the tab, holding a
// name (and its port) at the edge; a Factorio connection request sent to the address the page shows is answered,
// through the edge and the tab. Factorio's own benchmark runs in the tab's machine (the new map, and the stress save:
// e2e/out/saves/stress.zip with its mod). The map is exported from the page; the server stops (no answer at its
// address), starts again (the same address, answered), and is deleted. Prints `RESULT {...}`.
//
// SITE=pages: the built site as GitHub Pages serves it (e2e/pages-server.mjs: under /bufferchest/, no isolation
// headers, 404.html at other paths, ranges of the gzip) in place of the dev server. The page is opened at a path of its own (the 404 page),
// isolated by its service worker, and given the edge in its Settings (the build names none); no benchmarks.
//
//   node e2e/browser.mjs      (HOLD=1: keep the server running until Ctrl+C, to join it with a real client; HEADED=1:
//                              show the browser; STRESS=false: no stress benchmark; TICKS: the benchmarks' ticks, 3000;
//                              CHROME: the browser, Chrome's usual place)
import { execFileSync, spawn } from "node:child_process";
import dgram from "node:dgram";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { at, root, say, secs, sleep } from "./lib.mjs";
import { servePages } from "./pages-server.mjs";

const DISTRO = process.env.WSL_DISTRO ?? "Ubuntu-24.04";
const HTTP = 8787;
const PORTS = "34200-34209";
const DEV = 5199;
const PAGES = process.env.SITE === "pages";
const BASE = "/bufferchest/";
const TICKS = Number(process.env.TICKS ?? 3000);
const out = `${root}e2e/out/browser`;
const result = {};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const children = [];
const wsl = (cmd) => execFileSync("wsl", ["-d", DISTRO, "--", "bash", "-lc", cmd], { encoding: "utf8" }).trim();
const edgeIp = wsl("hostname -I").split(/\s+/)[0];
wsl("pkill -f 'release/bufferchest-[e]dge' || true; rm -f /tmp/bufferchest-browser-names.json");
const edge = spawn(
  "wsl",
  ["-d", DISTRO, "--", "bash", "-lc",
    `exec $HOME/bufferchest-target/release/bufferchest-edge --http 0.0.0.0:${HTTP} --ports ${PORTS} --names /tmp/bufferchest-browser-names.json`],
  { stdio: ["ignore", "ignore", "pipe"] },
);
children.push(edge);
const edgeLog = [];
edge.stderr.on("data", (d) => edgeLog.push(String(d)));

let vite;
let site;
if (PAGES) {
  // the site as the workflow builds it (a development build: the page's test hooks), under a path, with no edge named
  const dist = `${root}e2e/out/site`;
  execFileSync("npx", ["vite", "build", "--mode", "development", "--outDir", dist, "--emptyOutDir"], {
    cwd: `${root}web`,
    shell: true,
    stdio: "ignore",
    env: { ...process.env, BUFFERCHEST_BASE: BASE, VITE_BUFFERCHEST_EDGE: "", VITE_BUFFERCHEST_PLAYER_HOST: "" },
  });
  // (the image and its parts, as the workflow publishes them)
  execFileSync(process.execPath, [`${root}web/scripts/image-parts.mjs`, `${root}image/out/bufferchest-x86_64.qcow2`, `${dist}/image`], {
    stdio: "ignore",
  });
  site = await servePages({ dir: dist, base: BASE, port: DEV });
} else {
  vite = spawn("npx", ["vite", "--port", String(DEV), "--strictPort"], {
    cwd: `${root}web`,
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      VITE_BUFFERCHEST_EDGE: `ws://${edgeIp}:${HTTP}`,
      VITE_BUFFERCHEST_PLAYER_HOST: edgeIp,
    },
  });
  children.push(vite);
  await new Promise((ok, no) => {
    const timer = setTimeout(() => no(new Error(`the dev server did not start: ${said.slice(-500)}`)), 60_000);
    // (its words coloured: the colours taken out first)
    let said = "";
    vite.stdout.on("data", (d) => {
      said += String(d).replace(/\x1b\[[0-9;]*m/g, "");
      if (/Local:/.test(said)) (clearTimeout(timer), ok());
    });
    vite.stderr.on("data", (d) => (said += String(d)));
  });
}
const SITE = PAGES ? `http://127.0.0.1:${DEV}${BASE}` : `http://localhost:${DEV}/`;
say(`the edge at ${edgeIp} (WSL), the ${PAGES ? "Pages-like site" : "dev server"} at ${SITE}`);

/** A Factorio 2.1.25 (build 88022) connection request to `address` (host:port): its answer's length, or null. */
function knock(address, ms = 10_000) {
  const [host, port] = address.split(":");
  return new Promise((done) => {
    const socket = dgram.createSocket("udp4");
    const request = Buffer.concat([Buffer.from("020000020119d6570100", "hex"), randomBytes(4)]);
    const timer = setTimeout(() => (socket.close(), done(null)), ms);
    socket.on("message", (msg) => {
      clearTimeout(timer);
      socket.close();
      done(msg.length);
    });
    socket.send(request, Number(port), host);
  });
}

const browser = await chromium.launch({
  headless: process.env.HEADED !== "1",
  executablePath: process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const context = await browser.newContext({ acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
const page = await context.newPage();
const pageLog = [];
page.on("console", (m) => pageLog.push(`${m.type()}: ${m.text()}`.slice(0, 300)));
page.on("pageerror", (e) => pageLog.push(`error: ${e.message}`.slice(0, 300)));

const phase = () => page.getByTestId("phase").textContent();
/** Wait until the server's state is `want` (its English word): seconds taken. */
async function until(want, ms) {
  const t = at();
  for (;;) {
    const p = await phase().catch(() => "");
    if (p === want) return secs(t);
    if (p === "Failed") throw new Error(`failed: ${await page.getByTestId("detail").textContent().catch(() => "")}`);
    if (at() - t > ms / 1000) throw new Error(`not "${want}" in ${ms / 1000} s (it says "${p}")`);
    await sleep(1000);
  }
}
/** A command in the tab's machine (development build: the runner's machine), as the server's user in its folder. */
const game = (cmd) =>
  page.evaluate(async (cmd) => {
    const vm = window.bufferchest.runners()[0].machineForTests;
    const r = await vm.exec("/bin/sh", [
      "-c",
      `cd /srv/bufferchest/factorio && setpriv --reuid=factorio --regid=factorio --init-groups -- env HOME=/srv/bufferchest sh -c '${cmd}' 2>&1`,
    ]);
    return { code: r.code, out: new TextDecoder().decode(r.stdout) };
  }, cmd);
const writeGuest = (path, bytes) =>
  page.evaluate(
    async ([path, b64]) => {
      const vm = window.bufferchest.runners()[0].machineForTests;
      await vm.writeFile(path, Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    },
    [path, Buffer.from(bytes).toString("base64")],
  );
const bench = async (args) => {
  const t = at();
  const r = await game(`bin/x64/factorio --benchmark ${args} --benchmark-ticks ${TICKS}`);
  const m = r.out.match(/avg:\s*([\d.]+)\s*ms, min:\s*([\d.]+)\s*ms, max:\s*([\d.]+)\s*ms/);
  if (!m) return { error: r.out.slice(-1500), seconds: secs(t) };
  return { avgMs: +m[1], minMs: +m[2], maxMs: +m[3], ups: +(1000 / +m[1]).toFixed(1), seconds: secs(t) };
};

let finished = false;
const finish = async () => {
  if (finished) return;
  finished = true;
  result.pageLog = pageLog.slice(-20);
  result.edgeLog = edgeLog.join("").split("\n").filter((l) => l && !/\b(wisp|dns)\b/.test(l)).slice(-15);
  result.seconds = at();
  await browser.close().catch(() => {});
  wsl("pkill -f 'release/bufferchest-[e]dge' || true");
  // (the dev server's tree first: npx and vite under the shell, which kill() alone would leave)
  site?.close();
  if (process.platform === "win32" && vite?.pid) {
    try {
      execFileSync("taskkill", ["/pid", String(vite.pid), "/t", "/f"], { stdio: "ignore" });
    } catch {}
  }
  for (const c of children) c.kill();
  process.stdout.write(`RESULT ${JSON.stringify(result)}\n`);
  process.exit(result.error ? 1 : 0);
};
process.on("SIGINT", () => void finish());

try {
  if (PAGES) {
    // a path of the page's own (the host: its 404 page), loaded again through the service worker
    await page.goto(`${SITE}guide?lang=en`);
    for (const t = at(); ; await sleep(500)) {
      // (the page loads again meanwhile)
      const ok = await page.evaluate(() => crossOriginIsolated && !!navigator.serviceWorker.controller).catch(() => false);
      if (ok) break;
      if (at() - t > 30) throw new Error("the page was not isolated by its service worker in 30 s");
    }
    await page.locator(".sections a.on").waitFor({ timeout: 30_000 });
    result.isolated = await page.evaluate(() => crossOriginIsolated);
    result.deepLink = await page.locator(".sections a.on").textContent();
    // the edge, given in Settings (the page loads again)
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByTestId("edge-url").fill(`ws://${edgeIp}:${HTTP}`);
    await page.getByTestId("player-host").fill(edgeIp);
    await Promise.all([page.waitForEvent("load"), page.getByTestId("edge-save").click()]);
    result.settingsPath = new URL(page.url()).pathname;
    await page.getByRole("link", { name: "Servers" }).click();
    say(`isolated: ${result.isolated}; opened at the guide (${result.deepLink}); the edge set in Settings`);
  } else {
    await page.goto(`${SITE}servers?lang=en`);
    result.isolated = await page.evaluate(() => crossOriginIsolated);
  }
  await page.getByTestId("edge").filter({ hasText: "Edge connected" }).waitFor({ timeout: 30_000 });
  // a new server: the latest stable version, Space Age on (the defaults)
  await page.getByTestId("create").first().click();
  await page.getByTestId("create-submit").click();
  // (each state as first seen: seconds from the click)
  const t = at();
  result.firstStart = {};
  for (;;) {
    const p = await phase().catch(() => "");
    if (p && !(p in result.firstStart)) {
      result.firstStart[p] = secs(t);
      say(`first start: ${p}`);
    }
    if (p === "Running") break;
    if (p === "Failed") throw new Error(`failed: ${await page.getByTestId("detail").textContent().catch(() => "")}`);
    if (at() - t > 1200) throw new Error(`not running in 20 minutes (it says "${p}")`);
    await sleep(500);
  }
  result.firstStart.total = secs(t);
  const address = (await page.getByTestId("address").textContent()).trim();
  result.address = address;
  result.version = (await page.locator(".server-head .sub").textContent()).trim();
  say(`running at ${address} (${result.version}) after ${result.firstStart.total} s: ${JSON.stringify(result.firstStart)}`);
  result.answer = await knock(address);
  say(`a connection request to ${address}: ${result.answer} bytes back`);

  // the console's log, copied
  await page.getByTestId("console-copy").click();
  const log = await page.evaluate(() => navigator.clipboard.readText());
  result.consoleCopy = { chars: log.length, inGame: /to\(InGame\)/.test(log), escapes: /\x1b/.test(log) };
  say(`the console's log copied: ${JSON.stringify(result.consoleCopy)}`);

  // the map exported from the page (the server saves it first)
  await page.getByTestId("tab-map").click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 300_000 }), page.getByTestId("export-save").click()]);
  await download.saveAs(`${out}/exported.zip`);
  result.exported = statSync(`${out}/exported.zip`).size;
  say(`exported the map: ${result.exported} bytes`);

  if (process.env.HOLD === "1") {
    say(`HOLD=1: join at ${address}; Ctrl+C ends`);
    await new Promise(() => {});
  }

  // Factorio's benchmark in the tab's machine: the server stopped (the machine stays), then its map
  await page.evaluate(() => window.bufferchest.runners()[0].stopServer());
  if (!PAGES) {
    result.bench = { world: await bench("saves/world.zip") };
    say(`benchmark, the new map: ${JSON.stringify(result.bench.world)}`);
    if (process.env.STRESS !== "false") {
      const mods = "/tmp/stress-mods";
      const mod = `${root}e2e/stress/bc-stress_0.1.0`;
      await game(`mkdir -p ${mods}/bc-stress_0.1.0`);
      for (const f of readdirSync(mod)) await writeGuest(`${mods}/bc-stress_0.1.0/${f}`, readFileSync(`${mod}/${f}`));
      const list = [["base", true], ["elevated-rails", false], ["recycler", false], ["quality", false], ["space-age", false], ["bc-stress", true]];
      await writeGuest(`${mods}/mod-list.json`, JSON.stringify({ mods: list.map(([name, enabled]) => ({ name, enabled })) }));
      await writeGuest("/tmp/stress.zip", readFileSync(`${root}e2e/out/saves/stress.zip`));
      await page.evaluate(() => window.bufferchest.runners()[0].machineForTests.exec("/bin/chmod", ["-R", "a+rwX", "/tmp/stress-mods", "/tmp/stress.zip"]));
      result.bench.stress = [];
      for (let i = 0; i < 2; i++) {
        const b = await bench(`/tmp/stress.zip --mod-directory ${mods}`);
        result.bench.stress.push(b);
        say(`benchmark, the stress save (round ${i + 1}): ${JSON.stringify(b)}`);
      }
    }
  }

  // the server again (its machine on): the same address, answered
  const again = at();
  await page.getByTestId("start").click();
  await until("Running", 600_000);
  result.restart = secs(again);
  result.sameAddress = (await page.getByTestId("address").textContent()).trim() === address;
  result.answerAgain = await knock(address);
  say(`started again in ${result.restart} s; same address: ${result.sameAddress}; answered ${result.answerAgain} bytes`);

  // stopped: no answer; the next start from the machine off
  const stopping = at();
  await page.getByTestId("stop").click();
  await until("Stopped", 300_000);
  result.stop = secs(stopping);
  result.answerStopped = await knock(address, 5000);
  say(`stopped in ${result.stop} s; answer: ${result.answerStopped}`);
  const cold = at();
  await page.getByTestId("start").click();
  await until("Running", 600_000);
  result.coldStart = secs(cold);
  result.answerCold = await knock(address);
  say(`started from off in ${result.coldStart} s; answered ${result.answerCold} bytes`);
  await page.getByTestId("stop").click();
  await until("Stopped", 300_000);

  // deleted
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByText("Factorio servers in a browser tab").waitFor({ timeout: 30_000 });
  result.deleted = true;
} catch (e) {
  result.error = String(e?.stack ?? e);
  await page.screenshot({ path: `${out}/failed.png` }).catch(() => {});
}
writeFileSync(`${out}/page.html`, await page.content().catch(() => ""));
await finish();
