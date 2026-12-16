// The edge end to end, on this computer: the edge (edge/, built in WSL: CARGO_TARGET_DIR=~/bufferchest-target cargo
// build --release) in WSL on its own ports; a server on Buffer Chest's image whose machine goes out through the edge's
// Wisp only (so its download of Factorio, and its padlock from auth.factorio.com, pass the edge's allow list); the
// tab's side of the tunnel (web/src/tunnel.ts, here in Node.js) holding a new name and carrying its players to the
// guest's UDP 34197; a Factorio connection request sent to the name's port on the edge, which the server answers. Then
// the name let go (no answer) and claimed again (the same port, an answer). Prints `RESULT {...}`.
//
//   node --experimental-wasm-jspi e2e/edge.mjs      (HOLD=1: keep the server until Ctrl+C, to join it with a real
//                                                    client at the address printed; SPACE_AGE=false: no expansion)
import { execFileSync, spawn } from "node:child_process";
import dgram from "node:dgram";
import { randomBytes } from "node:crypto";
import { at, makeMachine, say, secs, sleep } from "./lib.mjs";
import { Tunnel, makeKey, NAME_OK } from "../web/src/tunnel.ts";
import { carry } from "../web/src/carry.ts";
import { datagramLink } from "../web/src/datagrams.ts";

const DISTRO = process.env.WSL_DISTRO ?? "Ubuntu-24.04";
const HTTP = 18787;
const PORTS = "34200-34209";
const VERSION = "2.1.25";
const spaceAge = process.env.SPACE_AGE !== "false";
const result = { version: VERSION, spaceAge };

const wsl = (cmd) => execFileSync("wsl", ["-d", DISTRO, "--", "bash", "-lc", cmd], { encoding: "utf8" }).trim();
const edgeIp = wsl("hostname -I").split(/\s+/)[0];
wsl("pkill -f 'release/bufferchest-[e]dge' || true; rm -f /tmp/bufferchest-e2e-names.json");
const edge = spawn("wsl", ["-d", DISTRO, "--", "bash", "-lc",
  `exec $HOME/bufferchest-target/release/bufferchest-edge --http 0.0.0.0:${HTTP} --ports ${PORTS} --names /tmp/bufferchest-e2e-names.json`],
  { stdio: ["ignore", "inherit", "pipe"] });
const edgeLog = [];
edge.stderr.on("data", (d) => {
  edgeLog.push(String(d));
  if (process.env.EDGE_LOG === "1") process.stderr.write(`  [edge] ${d}`);
});
await sleep(1500);
say(`the edge at ${edgeIp} (WSL): tunnels and Wisp on ${HTTP}, players on UDP ${PORTS}`);

/** A Factorio 2.1.25 (build 88022) connection request, as the client's first datagram; its answer, or null. */
function knock(port, ms = 10_000) {
  return new Promise((done) => {
    const socket = dgram.createSocket("udp4");
    const request = Buffer.concat([Buffer.from("020000020119d6570100", "hex"), randomBytes(4)]);
    const timer = setTimeout(() => (socket.close(), done(null)), ms);
    socket.on("message", (msg) => {
      clearTimeout(timer);
      socket.close();
      done(msg);
    });
    socket.send(request, port, edgeIp);
  });
}

const m = await makeMachine({ label: "edge", net: { relay: `ws://${edgeIp}:${HTTP}/v1/wisp/` } });
let tunnel;
const finish = async () => {
  try {
    await m.sh("systemctl stop bufferchest");
  } catch {}
  tunnel?.close();
  m.dispose();
  wsl("pkill -f 'release/bufferchest-[e]dge' || true");
  edge.kill();
  result.edgeLog = edgeLog.join("").split("\n").filter((l) => l && !/^\[edge\] (wisp|dns)/.test(l)).slice(-30);
  process.stdout.write(`RESULT ${JSON.stringify(result)}\n`);
  process.exit(result.error ? 1 : 0);
};

try {
  result.agent = await m.boot();
  say("the guest agent answers");
  // the edge's Wisp lets the guest reach factorio.com, and nothing it does not know
  result.allowed = (await m.sh("curl -sS -o /dev/null -w '%{http_code}' https://factorio.com/api/latest-releases")).out;
  result.refused = (await m.sh("curl -sS -o /dev/null -w '%{http_code}' --max-time 15 https://example.com/ || true")).out;
  say(`through the edge: factorio.com ${result.allowed}; example.com: ${result.refused}`);

  await m.vm.writeFile("/etc/bufferchest/server.env", `BUFFERCHEST_VERSION=${VERSION}\nBUFFERCHEST_SPACE_AGE=${spaceAge}\n`);
  await m.vm.writeFile("/etc/bufferchest/server-settings.json", JSON.stringify({
    name: "Buffer Chest edge test", description: "", visibility: { public: false, lan: false },
    require_user_verification: true, max_players: 0, autosave_interval: 10, autosave_slots: 5,
    auto_pause: true, only_admins_can_pause_the_game: true,
  }));
  let t = at();
  const from = m.text.length;
  const r = await m.sh("systemctl start bufferchest");
  if (r.code !== 0) throw new Error(`systemctl start bufferchest: ${r.out}`);
  await m.until(/changing state from\(CreatingGame\) to\(InGame\)/, 1_200_000, from);
  result.start = secs(t);
  result.padlock = /generate-server-padlock/.test(m.text.slice(from)) && !/padlock[^\n]*(fail|error)/i.test(m.text.slice(from));
  say(`the server is in game (${result.start} s, installed and started through the edge)`);

  const key = await makeKey();
  tunnel = await Tunnel.connect(`ws://${edgeIp}:${HTTP}/v1/host`, key);
  const [given] = await tunnel.claim([], 1);
  if (given.status !== NAME_OK || !given.port) throw new Error(`no name: ${JSON.stringify(given)}`);
  result.address = tunnel.address(given.name, given.port);
  let streams = 0;
  tunnel.onStream = (stream) => {
    streams++;
    say(`a player from ${stream.peer} to ${stream.name}`);
    void carry(stream, () => datagramLink((port) => m.vm.port(port).udp()));
  };
  say(`the tab holds ${result.address}`);

  t = at();
  let answer = await knock(given.port);
  if (!answer) throw new Error("no answer to the connection request through the edge");
  result.online = { seconds: secs(t), answer: answer.subarray(0, 16).toString("hex"), length: answer.length };
  say(`the server answered through the edge: ${JSON.stringify(result.online)}`);

  tunnel.release([given.name]);
  await sleep(500);
  answer = await knock(given.port, 3000);
  result.released = answer === null ? "no answer" : `answered ${answer.length} bytes`;
  say(`let go: ${result.released}`);
  const [again] = await tunnel.claim([given.name]);
  result.claimedAgain = { status: again.status, samePort: again.port === given.port };
  answer = await knock(given.port);
  result.again = answer ? `answered ${answer.length} bytes` : "no answer";
  say(`claimed again: ${JSON.stringify(result.claimedAgain)}, ${result.again}`);
  // (an unknown port: the edge's range, not a name's)
  const other = [...Array(10).keys()].map((i) => 34200 + i).find((p) => p !== given.port);
  result.unknownPort = (await knock(other, 3000)) === null ? "no answer" : "answered";
  result.streams = streams;

  if (process.env.HOLD === "1") {
    say(`HOLD=1: join at ${edgeIp}:${given.port} (the address players would type: ${result.address}); Ctrl+C ends`);
    process.on("SIGINT", finish);
  } else {
    await finish();
  }
} catch (e) {
  result.error = String(e?.stack ?? e);
  result.consoleTail = m.text.slice(-2000);
  await finish();
}
