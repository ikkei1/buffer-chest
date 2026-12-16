// Phase 0: can a Factorio headless server run in a Tidemark light machine, and how fast.
//
//   node --experimental-wasm-jspi e2e/phase0.mjs     (Node.js 24: JSPI, which the light machine needs, is behind a flag)
//
// Boots Buffer Chest's image, installs Factorio (BUFFERCHEST_VERSION, stable by default), makes a map, runs Factorio's
// own benchmark on it (and on each save named in SAVES, paths on this computer, comma-separated), then starts the
// server and carries UDP from this computer's 127.0.0.1:BRIDGE (34300) to the guest's 34197, one exchange per client
// address, as the page will. The first datagrams of each client are written to e2e/out/phase0/packets.log.
// HOLD=1 keeps the server until Ctrl+C (to join it with a real client); otherwise it is stopped at once.
// CPUS, MEM: the machine's processors and MiB. TICKS: the benchmark's ticks (600). SPACE_AGE=true: the expansion on.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import dgram from "node:dgram";
import { at, makeMachine, say, secs } from "./lib.mjs";

const version = process.env.BUFFERCHEST_VERSION ?? "stable";
const spaceAge = process.env.SPACE_AGE === "true";
const ticks = Number(process.env.TICKS ?? 600);
const bridgePort = Number(process.env.BRIDGE ?? 34300);
const result = { cpus: Number(process.env.CPUS ?? 4), mem: Number(process.env.MEM ?? 4096), version, spaceAge, ticks };
const m = await makeMachine({ label: `phase0-${result.cpus}cpu${spaceAge ? "-sa" : ""}` });

const bench = async (save) => {
  const t = at();
  const r = await m.game(`bin/x64/factorio --benchmark "saves/${save}" --benchmark-ticks ${ticks}`);
  const avg = r.out.match(/avg:\s*([\d.]+)\s*ms/);
  const min = r.out.match(/min:\s*([\d.]+)\s*ms/);
  const max = r.out.match(/max:\s*([\d.]+)\s*ms/);
  if (!avg) return { error: r.out.slice(-1500), seconds: secs(t) };
  return { avgMs: +avg[1], minMs: min ? +min[1] : null, maxMs: max ? +max[1] : null, ups: +(1000 / +avg[1]).toFixed(1), seconds: secs(t) };
};

let bridge;
let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  try {
    const t = at();
    const r = await m.sh("systemctl stop bufferchest; ls -la /srv/bufferchest/factorio/saves");
    result.stop = { seconds: secs(t), saves: r.out.split("\n").slice(1) };
  } catch (e) {
    result.stopError = String(e);
  }
  bridge?.close();
  m.dispose();
  writeFileSync(`${m.out}/result.json`, JSON.stringify(result, null, 2));
  process.stdout.write(`RESULT ${JSON.stringify(result)}\n`);
  process.exit(result.error ? 1 : 0);
};

try {
  result.agent = await m.boot();
  say(`the guest agent answers (${result.agent} s)`);
  result.cpu = (await m.sh("grep -m1 'model name' /proc/cpuinfo; grep -m1 flags /proc/cpuinfo | tr ' ' '\\n' | grep -cE '^(sse4_1|sse4_2|avx|avx2)$'; nproc; free -m | sed -n 2p")).out;
  await m.vm.writeFile(
    "/etc/bufferchest/server.env",
    `BUFFERCHEST_VERSION=${version}\nBUFFERCHEST_SPACE_AGE=${spaceAge}\n`,
  );
  await m.vm.writeFile(
    "/etc/bufferchest/server-settings.json",
    JSON.stringify({ name: "Buffer Chest phase 0", description: "", visibility: { public: false, lan: false }, require_user_verification: true, max_players: 0, autosave_interval: 10, autosave_slots: 5, auto_pause: true, only_admins_can_pause_the_game: true }),
  );

  let t = at();
  let r = await m.sh("mkdir -p /srv/bufferchest && chown factorio:factorio /srv/bufferchest && setpriv --reuid=factorio --regid=factorio --init-groups -- env HOME=/srv/bufferchest /opt/bufferchest/bin/bufferchest-install");
  if (r.code !== 0) throw new Error(`install: ${r.out}`);
  result.install = secs(t);
  say(`installed (${result.install} s)`);
  r = await m.game("bin/x64/factorio --version");
  result.factorioVersion = r.out.split("\n")[0];
  if (r.code !== 0) throw new Error(`factorio --version: ${r.out}`);
  say(result.factorioVersion);

  // the expansion's mods as the run script sets them
  await m.game("mkdir -p mods");
  const mods = ["elevated-rails", "recycler", "quality", "space-age"].map((name) => ({ name, enabled: spaceAge }));
  await m.vm.writeFile("/srv/bufferchest/factorio/mods/mod-list.json", JSON.stringify({ mods: [{ name: "base", enabled: true }, ...mods] }));
  await m.sh("chown factorio:factorio /srv/bufferchest/factorio/mods/mod-list.json");

  t = at();
  r = await m.game("mkdir -p saves && bin/x64/factorio --create saves/world.zip");
  if (r.code !== 0) throw new Error(`--create: ${r.out.slice(-2000)}`);
  result.create = secs(t);
  say(`map made (${result.create} s)`);

  result.bench = { world: await bench("world.zip") };
  say(`benchmark, new map: ${JSON.stringify(result.bench.world)}`);
  for (const path of (process.env.SAVES ?? "").split(",").filter(Boolean)) {
    const name = `bench-${basename(path).replace(/[^A-Za-z0-9._-]/g, "_")}`;
    await m.vm.writeFile(`/srv/bufferchest/factorio/saves/${name}`, readFileSync(path));
    await m.sh(`chown factorio:factorio /srv/bufferchest/factorio/saves/${name}`);
    result.bench[basename(path)] = await bench(name);
    say(`benchmark, ${basename(path)}: ${JSON.stringify(result.bench[basename(path)])}`);
    await m.sh(`rm -f /srv/bufferchest/factorio/saves/${name}`);
  }

  // the server, as the page starts it
  t = at();
  const from = m.text.length;
  r = await m.sh("systemctl start bufferchest");
  if (r.code !== 0) throw new Error(`systemctl start bufferchest: ${r.out}`);
  await m.until(/changing state from\(CreatingGame\) to\(InGame\)/, 900_000, from);
  result.start = secs(t);
  say(`the server is in game (${result.start} s)`);

  // the bridge: one exchange with the guest's 34197 per client address
  const flows = new Map();
  let maxIn = 0;
  let maxOut = 0;
  bridge = dgram.createSocket("udp4");
  bridge.on("message", async (msg, rinfo) => {
    const key = `${rinfo.address}:${rinfo.port}`;
    let f = flows.get(key);
    if (!f) {
      f = { seen: 0, queue: [], udp: null };
      flows.set(key, f);
      say(`client ${key}: a new exchange`);
      m.vm.port(34197).udp().then((udp) => {
        f.udp = udp;
        udp.onData((d) => {
          if (d === null) return flows.delete(key);
          maxOut = Math.max(maxOut, d.length);
          bridge.send(d, rinfo.port, rinfo.address);
        });
        for (const q of f.queue.splice(0)) udp.send(q);
      });
    }
    maxIn = Math.max(maxIn, msg.length);
    if (f.seen++ < 4) {
      appendFileSync(`${m.out}/packets.log`, `${key} #${f.seen} ${msg.length} bytes\n${msg.toString("hex")}\n${msg.toString("latin1").replace(/[^\x20-\x7e]/g, ".")}\n\n`);
    }
    const d = new Uint8Array(msg);
    f.udp ? f.udp.send(d) : f.queue.push(d);
    result.datagrams = { maxIn, maxOut, clients: flows.size };
  });
  await new Promise((ok) => bridge.bind(bridgePort, "127.0.0.1", ok));
  say(`the bridge: 127.0.0.1:${bridgePort} -> the guest's UDP 34197`);
  writeFileSync(`${m.out}/result.json`, JSON.stringify(result, null, 2));
  if (process.env.HOLD === "1") {
    say("HOLD=1: join at localhost:" + bridgePort + "; Ctrl+C stops the server");
    process.on("SIGINT", stop);
  } else {
    await stop();
  }
} catch (e) {
  result.error = String(e?.stack ?? e);
  result.consoleTail = m.text.slice(-3000);
  await stop();
}
