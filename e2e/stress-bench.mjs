// Factorio's benchmark of the stress save (e2e/out/saves/stress.zip, from e2e/stress/make-save.sh: 3600 assembling
// machines, 7200 fast inserters) in a light machine, ROUNDS (3) times: the first includes translating Factorio's code.
//
//   node --experimental-wasm-jspi e2e/stress-bench.mjs      (CPUS, MEM; TICKS: 6000)
import { readFileSync, readdirSync } from "node:fs";
import { at, makeMachine, root, say, secs } from "./lib.mjs";

const ticks = Number(process.env.TICKS ?? 6000);
const rounds = Number(process.env.ROUNDS ?? 3);
const cpus = Number(process.env.CPUS ?? 4);
const m = await makeMachine({ label: `stress-${cpus}cpu` });
const result = { cpus, ticks, rounds: [] };
try {
  await m.boot();
  await m.vm.writeFile("/etc/bufferchest/server.env", "BUFFERCHEST_VERSION=2.1.25\n");
  let r = await m.sh("mkdir -p /srv/bufferchest && chown factorio:factorio /srv/bufferchest && setpriv --reuid=factorio --regid=factorio --init-groups -- env HOME=/srv/bufferchest /opt/bufferchest/bin/bufferchest-install");
  if (r.code !== 0) throw new Error(r.out);
  const game = "/srv/bufferchest/factorio";
  const mod = `${root}e2e/stress/bc-stress_0.1.0`;
  await m.sh(`mkdir -p ${game}/saves ${game}/mods/bc-stress_0.1.0`);
  for (const f of readdirSync(mod)) await m.vm.writeFile(`${game}/mods/bc-stress_0.1.0/${f}`, readFileSync(`${mod}/${f}`));
  const mods = [["base", true], ["elevated-rails", false], ["recycler", false], ["quality", false], ["space-age", false], ["bc-stress", true]];
  await m.vm.writeFile(`${game}/mods/mod-list.json`, JSON.stringify({ mods: mods.map(([name, enabled]) => ({ name, enabled })) }));
  await m.vm.writeFile(`${game}/saves/stress.zip`, readFileSync(`${root}e2e/out/saves/stress.zip`));
  await m.sh(`chown -R factorio:factorio ${game}`);
  for (let i = 0; i < rounds; i++) {
    const t = at();
    r = await m.game(`bin/x64/factorio --benchmark saves/stress.zip --benchmark-ticks ${ticks}`);
    const avg = r.out.match(/avg:\s*([\d.]+)\s*ms, min:\s*([\d.]+)\s*ms, max:\s*([\d.]+)\s*ms/);
    if (!avg) throw new Error(r.out.slice(-2000));
    const round = { avgMs: +avg[1], minMs: +avg[2], maxMs: +avg[3], ups: +(1000 / +avg[1]).toFixed(1), seconds: secs(t) };
    result.rounds.push(round);
    say(`round ${i + 1}: ${JSON.stringify(round)}`);
  }
} catch (e) {
  result.error = String(e?.stack ?? e);
}
m.dispose();
process.stdout.write(`RESULT ${JSON.stringify(result)}\n`);
process.exit(result.error ? 1 : 0);
