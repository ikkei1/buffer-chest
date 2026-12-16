// What the tests share: a machine on Buffer Chest's image (image/out) in a light machine of this program (Tidemark's
// SDK, Node.js; its internet straight through this computer's sockets), its console read; a clock.
// Derived from Shulker's e2e/lib.mjs (github.com/MuNeNiCK/shulker, MIT OR Apache-2.0).
import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createMachine, file } from "@tidemarksh/sdk";

export const root = fileURLToPath(new URL("..", import.meta.url));
const t0 = Date.now();
export const at = () => (Date.now() - t0) / 1000;
export const say = (s) => process.stderr.write(`[${at().toFixed(1).padStart(6)} s] ${s}\n`);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const secs = (t) => +(at() - t).toFixed(1);

/** A machine on Buffer Chest's image, its files in e2e/out/`label`. */
export async function makeMachine({ label, net }) {
  const out = `${root}e2e/out/${label}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const vm = await createMachine({
    kind: "x86_64-light",
    cpus: Number(process.env.CPUS ?? 4),
    memoryMib: Number(process.env.MEM ?? 4096),
    disks: [{ image: process.env.IMAGE ?? `${root}image/out/bufferchest-x86_64.qcow2`, at: file(`${out}/disk.qcow2`) }],
    ...(net !== undefined ? { net } : {}),
  });
  const m = { vm, out, text: "" };
  const waiters = [];
  vm.on("console", (bytes) => {
    const chunk = new TextDecoder().decode(bytes);
    appendFileSync(`${out}/console.log`, chunk);
    m.text += chunk.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").replace(/\r/g, "");
    for (const w of [...waiters]) {
      if (w.re.test(m.text.slice(w.from))) {
        waiters.splice(waiters.indexOf(w), 1);
        w.done();
      }
    }
  });
  /** Wait until the console says what `re` matches, after `from` (what it said so far). */
  m.until = (re, ms, from = m.text.length) =>
    new Promise((done, fail) => {
      if (re.test(m.text.slice(from))) return done();
      waiters.push({ re, from, done });
      setTimeout(() => fail(new Error(`not seen in ${ms / 1000} s: ${re}`)), ms);
    });
  m.sh = async (cmd) => {
    const r = await vm.exec("/bin/sh", ["-c", `${cmd} 2>&1`]);
    return { code: r.code, out: new TextDecoder().decode(r.stdout).trim() };
  };
  /** A command as the server's user, in the game's directory. */
  m.game = (cmd) =>
    m.sh(`cd /srv/bufferchest/factorio && setpriv --reuid=factorio --regid=factorio --init-groups -- env HOME=/srv/bufferchest sh -c '${cmd}'`);
  /** Boot, until the guest agent answers: when it did. */
  m.boot = async () => {
    await vm.start();
    for (;;) {
      try {
        await Promise.race([m.sh("true"), sleep(3000).then(() => Promise.reject(new Error("slow")))]);
        return at();
      } catch {
        if (at() > 600) throw new Error("the guest agent did not answer in 10 minutes");
        await sleep(1000);
      }
    }
  };
  m.dispose = () => {
    vm.stop();
    vm.dispose();
  };
  return m;
}
