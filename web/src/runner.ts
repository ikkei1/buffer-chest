// A server running in this tab: its machine (a Tidemark light machine on Buffer Chest's image, its disk in OPFS over
// the image read from its URL, its way out the edge's Wisp), its settings written through the guest agent, its
// console, and its name held at the edge while it runs.

import { type Machine, type TerminalLike, createMachine, opfs } from "@tidemarksh/sdk";
import { createSignal } from "solid-js";

import { CPUS, EDGE, IMAGE, MEMORY_MIB } from "./config.ts";
import { datagramLink } from "./datagrams.ts";
import type { Edge } from "./edge.ts";
import { t } from "./i18n.ts";
import { type ServerConfig, saveServer } from "./store.ts";

/** "open": the machine runs without the server (its files may be seen and changed) */
export type Phase = "stopped" | "booting" | "open" | "installing" | "starting" | "running" | "stopping" | "failed";

/** A file or folder in the server's folder. */
export interface ServerFile {
  name: string;
  folder: boolean;
  size: number;
  /** when it was last changed (ms since the epoch) */
  modified: number;
}

/** The game's folder in the guest. */
const GAME_DIR = "/srv/bufferchest/factorio";
/** Its map. */
const SAVE = `${GAME_DIR}/saves/world.zip`;
/** The server's UDP port in the guest (the only one a player's stream may reach). */
const GAME_PORT = 34197;

/** What the console keeps for a terminal attached later. */
const HISTORY_BYTES = 512 * 1024;
/** How often the page asks whether the server still runs (while it starts or runs). */
const WATCH_MS = 5000;

const VERSION = /^(stable|experimental|\d+\.\d+\.\d+)$/;
const PRESET = /^[a-z-]+$/;

/** Factorio's server-settings.json, from the page's settings. */
function serverSettings(c: ServerConfig): string {
  const s = c.settings;
  return JSON.stringify(
    {
      name: c.label,
      description: "",
      tags: [],
      max_players: s.maxPlayers,
      // (not listed: the listing would say the guest's port, not the edge's)
      visibility: { public: false, lan: false },
      username: "",
      password: "",
      token: "",
      game_password: s.password,
      require_user_verification: s.verifyUsers,
      max_upload_in_kilobytes_per_second: 0,
      max_upload_slots: 5,
      minimum_latency_in_ticks: 0,
      max_heartbeats_per_second: 60,
      ignore_player_limit_for_returning_players: false,
      allow_commands: "admins-only",
      autosave_interval: s.autosaveMinutes,
      autosave_slots: 5,
      afk_autokick_interval: 0,
      auto_pause: s.pauseWhenEmpty,
      auto_pause_when_players_connect: false,
      only_admins_can_pause_the_game: true,
      autosave_only_on_server: true,
      non_blocking_saving: false,
    },
    null,
    2,
  );
}

/** The guest's server.env (read by bash: each value checked). */
function serverEnv(c: ServerConfig): string {
  if (!VERSION.test(c.version)) throw new Error(`a bad version: ${c.version}`);
  const lines = [`BUFFERCHEST_VERSION=${c.version}`, `BUFFERCHEST_SPACE_AGE=${c.spaceAge}`];
  if (PRESET.test(c.map.preset)) lines.push(`BUFFERCHEST_PRESET=${c.map.preset}`);
  if (/^\d{1,10}$/.test(c.map.seed)) lines.push(`BUFFERCHEST_SEED=${Number(c.map.seed) % 4294967296}`);
  return lines.join("\n") + "\n";
}

/** `p`, or an error saying `why` after `ms`. */
function within<T>(ms: number, why: string, p: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(why)), ms);
    p.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e)),
    );
  });
}

const bytes = (text: string) => new TextEncoder().encode(text);

export class Runner {
  readonly phase = createSignal<Phase>("stopped");
  /** why it failed, or what it does now */
  readonly detail = createSignal("");
  /** the players in the game, as its console says them */
  readonly players = createSignal<string[]>([]);
  /** the version it runs, once it said */
  readonly version = createSignal("");
  /** what the host calls it */
  readonly label: ReturnType<typeof createSignal<string>>;
  /** its name at the edge, and the port its players come to */
  readonly name: ReturnType<typeof createSignal<string | undefined>>;
  readonly port: ReturnType<typeof createSignal<number | undefined>>;
  config: ServerConfig;
  private readonly edge: Edge;
  private vm: Machine | undefined;
  private history: Uint8Array[] = [];
  private historyBytes = 0;
  private screen: TerminalLike | undefined;
  private input: ((data: string) => void) | undefined;
  /** the console's last line, not ended yet */
  private line = "";
  private watching: ReturnType<typeof setInterval> | undefined;
  /** the last error the image's scripts said */
  private lastError = "";
  /** waiting for "Saving finished" */
  private saved: (() => void) | undefined;
  /** lets go of the lock that keeps this server to one tab */
  private unlock: (() => void) | undefined;

  constructor(config: ServerConfig, edge: Edge) {
    this.config = config;
    this.edge = edge;
    this.label = createSignal(config.label);
    this.name = createSignal(config.name);
    this.port = createSignal(config.port);
  }

  private set(phase: Phase, detail = ""): void {
    this.phase[1](phase);
    this.detail[1](detail);
  }

  /** The console's output, to the terminal shown now and to the history; its lines read. */
  private output(data: Uint8Array): void {
    this.history.push(data);
    this.historyBytes += data.length;
    while (this.historyBytes > HISTORY_BYTES && this.history.length > 1) this.historyBytes -= this.history.shift()!.length;
    this.screen?.write(data);
    const lines = (this.line + new TextDecoder().decode(data)).split(/\r?\n/);
    this.line = lines.pop() ?? "";
    for (const l of lines) this.read(l);
  }

  private read(raw: string): void {
    // (the image's scripts' errors are red)
    if (raw.includes("\x1b[31m[bufferchest]")) this.lastError = raw.replace(/\x1b\[[0-9;]*m/g, "").replace("[bufferchest] ", "");
    const line = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
    const phase = this.phase[0]();
    let m: RegExpExecArray | null;
    if ((m = /\[bufferchest\] starting Factorio (\S+)/.exec(line))) {
      this.version[1](m[1]);
      if (phase === "installing") this.set("starting");
    } else if (/\[bufferchest\] making the map/.test(line) && phase === "installing") {
      this.detail[1](t("detail.map"));
    } else if (/changing state from\(CreatingGame\) to\(InGame\)/.test(line) && (phase === "starting" || phase === "installing")) {
      void this.ready();
    } else if ((m = /\[JOIN\] (.+) joined the game/.exec(line))) {
      const who = m[1];
      this.players[1]((p) => (p.includes(who) ? p : [...p, who]));
    } else if ((m = /\[LEAVE\] (.+) left the game/.exec(line))) {
      const who = m[1];
      this.players[1]((p) => p.filter((x) => x !== who));
    } else if (/Saving finished/.test(line)) {
      this.saved?.();
    } else if (/^\s*[\d.]+ Error /.test(line)) {
      this.lastError = line.replace(/^\s*[\d.]+ Error \S+: /, "");
    }
  }

  /** What the console said (as much as is kept), as plain text: its colours and other escapes taken out. */
  consoleText(): string {
    const all = new Uint8Array(this.historyBytes);
    let at = 0;
    for (const piece of this.history) (all.set(piece, at), (at += piece.length));
    return new TextDecoder()
      .decode(all)
      .replace(/\x1b\[[0-?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[@-Z\\-_]/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
  }

  /** Show the console in `terminal` (what it said so far first); returns a function that hides it. */
  show(terminal: TerminalLike): () => void {
    for (const piece of this.history) terminal.write(piece);
    this.screen = terminal;
    const typing = terminal.onData((data) => this.input?.(data));
    return () => {
      typing.dispose();
      if (this.screen === terminal) this.screen = undefined;
    };
  }

  /** Hold this server's lock (its disk is used by one tab at a time): false if another tab holds it. */
  private lock(): Promise<boolean> {
    return new Promise((resolve) => {
      void navigator.locks.request(`bufferchest-server-${this.config.id}`, { ifAvailable: true }, (held) => {
        if (!held) {
          resolve(false);
          return;
        }
        resolve(true);
        return new Promise<void>((release) => (this.unlock = release));
      });
    });
  }

  /** Start the server: the machine first, unless it runs already (without the server). */
  async start(): Promise<void> {
    const phase = this.phase[0]();
    if (phase === "open") return this.launch();
    if (phase !== "stopped" && phase !== "failed") return;
    if (await this.boot()) await this.launch();
  }

  /** Start the machine alone, to see and change the server's files. */
  async open(): Promise<void> {
    const phase = this.phase[0]();
    if (phase !== "stopped" && phase !== "failed") return;
    if (await this.boot()) this.set("open");
  }

  /** The machine started and its guest agent answering: true; false, the failure shown. */
  private async boot(): Promise<boolean> {
    if (!(await this.lock())) {
      this.set("failed", t("error.otherTab"));
      return false;
    }
    this.set("booting");
    this.lastError = "";
    try {
      if (!this.config.name) {
        const given = await this.edge.newName();
        this.config = { ...this.config, name: given.name, port: given.port };
        await saveServer(this.config);
        this.name[1](given.name);
        this.port[1](given.port);
      }
      const vm = await within(
        120_000,
        t("error.machine"),
        createMachine({
          kind: "x86_64-light",
          cpus: CPUS,
          memoryMib: MEMORY_MIB,
          disks: [
            {
              image: this.config.image ?? IMAGE,
              lazy: true,
              at: opfs(`bufferchest/servers/${this.config.id}/disk.qcow2`),
            },
          ],
          net: { relay: `${EDGE}/v1/wisp/` },
        }),
      );
      this.vm = vm;
      // (the console through a terminal of the runner's own: kept for a terminal shown later)
      vm.attachTerminal({
        write: (data) => this.output(typeof data === "string" ? bytes(data) : data),
        onData: (listener) => {
          this.input = listener;
          return { dispose: () => (this.input = undefined) };
        },
      });
      vm.on("state", (s) => {
        if (s === "stopped" || s === "error") void this.gone(s === "error" ? t("error.machineStopped") : "");
      });
      await within(120_000, t("error.machine"), vm.start());
      await this.agent(vm);
      return true;
    } catch (e) {
      this.fail(e);
      return false;
    }
  }

  /** Start the server on the machine (up, its agent answering): its settings written first. */
  private async launch(): Promise<void> {
    const vm = this.vm;
    if (!vm) return;
    this.line = "";
    this.lastError = "";
    this.players[1]([]);
    try {
      const c = this.config;
      await vm.writeFile("/etc/bufferchest/server.env", serverEnv(c));
      await vm.writeFile("/etc/bufferchest/server-settings.json", serverSettings(c));
      await vm.writeFile("/etc/bufferchest/server-adminlist.json", JSON.stringify(c.settings.admins));
      this.set("installing");
      const r = await vm.exec("/bin/systemctl", ["start", "bufferchest"]);
      if (r.code !== 0) throw new Error(new TextDecoder().decode(r.stderr) || t("error.notStarted"));
      this.watch(vm);
    } catch (e) {
      this.fail(e);
    }
  }

  /** While the server starts or runs: if its service ends without the page stopping it, it failed. */
  private watch(vm: Machine): void {
    clearInterval(this.watching);
    this.watching = setInterval(async () => {
      const phase = this.phase[0]();
      if (phase !== "installing" && phase !== "starting" && phase !== "running") return clearInterval(this.watching);
      const r = await vm.exec("/bin/systemctl", ["is-active", "bufferchest"]).catch(() => undefined);
      const state = r ? new TextDecoder().decode(r.stdout).trim() : "";
      if (state !== "failed" && state !== "inactive") return;
      clearInterval(this.watching);
      if (this.config.name) this.edge.release(this.config.name);
      this.players[1]([]);
      this.set("failed", this.lastError || t("error.ended"));
      // (the machine stays: its files may be seen, and the server started again)
    }, WATCH_MS);
  }

  private fail(e: unknown): void {
    this.set("failed", e instanceof Error ? e.message : String(e));
    if (this.vm) this.vm.stop();
    else this.release();
  }

  private release(): void {
    this.unlock?.();
    this.unlock = undefined;
  }

  /** Wait until the guest agent answers. */
  private async agent(vm: Machine): Promise<void> {
    for (const until = Date.now() + 600_000; ; ) {
      try {
        await Promise.race([vm.exec("/bin/true"), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 3000))]);
        return;
      } catch {
        if (Date.now() > until) throw new Error(t("error.noAgent"));
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }

  private async ready(): Promise<void> {
    const vm = this.vm;
    const name = this.config.name;
    if (!vm || !name) return;
    this.set("running");
    try {
      const port = await this.edge.hold(
        name,
        () => datagramLink((p) => (p === GAME_PORT ? vm.port(p).udp() : Promise.reject(new Error("not the game's port")))),
        (p) => void this.newPort(p),
      );
      await this.newPort(port);
    } catch (e) {
      this.detail[1](e instanceof Error ? e.message : String(e));
    }
  }

  /** The edge gave the name `port` (the same one, unless it had let go of it). */
  private async newPort(port: number): Promise<void> {
    if (!port || port === this.config.port) return;
    this.config = { ...this.config, port };
    this.port[1](port);
    await saveServer(this.config);
  }

  /** Stop the server (its map saved: /quit), then the machine; or the machine alone. */
  async stop(): Promise<void> {
    const vm = this.vm;
    const phase = this.phase[0]();
    if (!vm || phase === "stopping" || phase === "booting") return;
    this.set("stopping");
    clearInterval(this.watching);
    if (this.config.name) this.edge.release(this.config.name);
    // (the power button: the guest stops the server, which saves its map, then powers off)
    await vm.shutdown();
  }

  /** Stop the server alone: the machine stays on (its files may be changed). */
  async stopServer(): Promise<void> {
    const vm = this.vm;
    if (!vm || this.phase[0]() !== "running") return;
    this.set("stopping");
    clearInterval(this.watching);
    if (this.config.name) this.edge.release(this.config.name);
    await vm.exec("/bin/systemctl", ["stop", "bufferchest"]);
    this.players[1]([]);
    this.set("open");
  }

  /** (a development build: the tests' way to the machine) */
  get machineForTests(): Machine | undefined {
    return import.meta.env.MODE === "development" ? this.vm : undefined;
  }

  /** Its settings changed: kept, and used from its next start. */
  async configure(next: Pick<ServerConfig, "label" | "settings">): Promise<void> {
    this.config = { ...this.config, ...next };
    this.label[1](next.label);
    await saveServer(this.config);
  }

  /** A line to its console, as if typed there. */
  async command(line: string): Promise<void> {
    await this.vm?.exec("/opt/bufferchest/bin/bufferchest-cmd", [line]);
  }

  /** Its map (a .zip, as Factorio's own saves): saved first if it runs. */
  async exportSave(): Promise<Blob> {
    const vm = this.machine();
    if (this.phase[0]() === "running") {
      const done = new Promise<void>((resolve) => (this.saved = resolve));
      await this.command("/server-save");
      await within(300_000, t("error.saveSlow"), done);
      this.saved = undefined;
    }
    const zip = await vm.readFile(SAVE);
    return new Blob([zip as Uint8Array<ArrayBuffer>], { type: "application/zip" });
  }

  /** Put the map in `file` (a Factorio save, .zip) in place of the server's: the server is stopped while it is, and
   *  started again if it ran. */
  async importSave(file: Blob): Promise<void> {
    const vm = this.machine();
    const running = this.phase[0]() === "running";
    await vm.writeFile("/tmp/import.zip", new Uint8Array(await file.arrayBuffer()));
    if (running) {
      this.set("stopping", t("detail.importing"));
      clearInterval(this.watching);
      if (this.config.name) this.edge.release(this.config.name);
      this.players[1]([]);
    }
    const r = await vm.exec("/bin/sh", [
      "-c",
      `systemctl stop bufferchest; mkdir -p ${GAME_DIR}/saves && mv -f /tmp/import.zip ${SAVE} && chown -R factorio:factorio ${GAME_DIR}/saves`,
    ]);
    if (r.code !== 0) {
      this.set("failed", new TextDecoder().decode(r.stderr) || t("error.import"));
      return;
    }
    if (running) await this.launch();
    else this.set("open");
  }

  /** The guest path of `path` (names under the game's folder; none may be "", "." or "..", or hold a "/"). */
  private where(path: string[]): string {
    for (const n of path) if (!n || n === "." || n === ".." || n.includes("/") || n.includes("\0")) throw new Error(`a bad name: ${n}`);
    return [GAME_DIR, ...path].join("/");
  }

  private machine(): Machine {
    const p = this.phase[0]();
    if (!this.vm || p === "booting" || p === "stopping") throw new Error(t("files.noMachine"));
    return this.vm;
  }

  private async run(args: string[]): Promise<string> {
    const r = await this.machine().exec(args[0], args.slice(1));
    if (r.code !== 0) throw new Error(new TextDecoder().decode(r.stderr).trim() || `${args[0]} failed`);
    return new TextDecoder().decode(r.stdout);
  }

  /** The files and folders in the folder `path` of the game's folder (folders first, then by name). */
  async listFiles(path: string[]): Promise<ServerFile[]> {
    const out = await this.run(["/usr/bin/find", this.where(path), "-mindepth", "1", "-maxdepth", "1", "-printf", "%y\t%s\t%T@\t%f\\0"]);
    return out
      .split("\0")
      .filter(Boolean)
      .map((line) => {
        const [type, size, modified, ...name] = line.split("\t");
        return { name: name.join("\t"), folder: type === "d", size: Number(size), modified: Number(modified) * 1000 };
      })
      .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name));
  }

  /** The file `path`'s bytes. */
  async readServerFile(path: string[]): Promise<Uint8Array> {
    return this.machine().readFile(this.where(path));
  }

  /** Write `data` to the file `path` (its folders made), the server's own. */
  async writeServerFile(path: string[], data: Uint8Array): Promise<void> {
    const at = this.where(path);
    await this.run(["/usr/bin/install", "-d", "-o", "factorio", "-g", "factorio", this.where(path.slice(0, -1))]);
    await this.machine().writeFile(at, data);
    await this.run(["/usr/bin/chown", "factorio:factorio", at]);
  }

  /** Remove the file or folder `path` (a folder with all in it). */
  async removeServerFile(path: string[]): Promise<void> {
    if (path.length === 0) throw new Error("not the game's folder itself");
    await this.run(["/bin/rm", "-rf", "--", this.where(path)]);
  }

  private async gone(why: string): Promise<void> {
    this.release();
    clearInterval(this.watching);
    this.players[1]([]);
    if (this.config.name) this.edge.release(this.config.name);
    this.vm?.dispose();
    this.vm = undefined;
    this.input = undefined;
    // (a machine stopped after a failure: the failure and its reason stay shown)
    if (!why && this.phase[0]() === "failed") return;
    this.set(why ? "failed" : "stopped", why);
  }
}
