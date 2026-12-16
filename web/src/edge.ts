// The page's one tunnel to the edge: the names of the servers running in this tab (each with the edge's UDP port its
// players come to), and their players carried to them. Connected again (and the names claimed again) when it closes.

import { createSignal } from "solid-js";

import { carry } from "./carry.ts";
import { EDGE, PLAYER_HOST } from "./config.ts";
import type { GuestLink } from "./datagrams.ts";
import { hostKey } from "./store.ts";
import { NAME_OK, type NameStatus, type PlayerStream, Tunnel } from "./tunnel.ts";

const RETRY_MS = [1000, 2000, 5000, 10000, 30000];

export class Edge {
  private tunnel: Tunnel | undefined;
  private connecting: Promise<Tunnel> | undefined;
  /** name → how to reach that server's port for a player, and what to tell when the edge gives its port again */
  private readonly routes = new Map<
    string,
    { connect: (stream: PlayerStream) => Promise<GuestLink> | GuestLink; port: (port: number) => void }
  >();
  private failures = 0;
  readonly connected = createSignal(false);
  /** the domain the names are under, once the edge said it */
  readonly domain = createSignal("");

  private open(): Promise<Tunnel> {
    if (this.tunnel) return Promise.resolve(this.tunnel);
    this.connecting ??= (async () => {
      try {
        const t = await Tunnel.connect(`${EDGE}/v1/host`, await hostKey());
        this.failures = 0;
        t.onStream = (stream) => {
          const route = this.routes.get(stream.name);
          if (route) void carry(stream, route.connect);
          else stream.close();
        };
        t.onLost = (name) => this.routes.delete(name);
        t.onClose = () => {
          this.tunnel = undefined;
          this.connected[1](false);
          if (this.routes.size > 0) this.retry();
        };
        this.tunnel = t;
        this.connected[1](true);
        this.domain[1](t.domain);
        if (this.routes.size > 0) {
          const names = [...this.routes.keys()];
          const answers = await t.claim(names);
          answers.forEach((a, i) => this.answered(names[i], a));
        }
        return t;
      } finally {
        this.connecting = undefined;
      }
    })();
    return this.connecting;
  }

  private answered(name: string, a: NameStatus | undefined): void {
    const route = this.routes.get(name);
    if (!route) return;
    if (a?.status === NAME_OK) route.port(a.port);
    else this.routes.delete(name);
  }

  private retry(): void {
    const wait = RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)];
    setTimeout(() => void this.open().catch(() => this.retry()), wait);
  }

  /** Connect, if not yet (to learn the domain). */
  async connect(): Promise<void> {
    await this.open();
  }

  /** A new name for a server, and its port. */
  async newName(): Promise<{ name: string; port: number }> {
    const t = await this.open();
    const [given] = await t.claim([], 1);
    if (!given || given.status !== NAME_OK) throw new Error("the edge gave no name");
    // (held until its server runs)
    t.release([given.name]);
    return { name: given.name, port: given.port };
  }

  /** Take `name`'s players to the server `connect` reaches: the port the edge holds for it. */
  async hold(
    name: string,
    connect: (stream: PlayerStream) => Promise<GuestLink> | GuestLink,
    port: (port: number) => void,
  ): Promise<number> {
    let given = 0;
    this.routes.set(name, { connect, port: (p) => ((given = p), port(p)) });
    const t = await this.open();
    const [answer] = await t.claim([name]);
    this.answered(name, answer);
    if (!this.routes.has(name)) throw new Error(`the edge did not give ${name} to this tab`);
    return given;
  }

  /** `name`'s server stopped: the edge drops its players' datagrams. */
  release(name: string): void {
    this.routes.delete(name);
    this.tunnel?.release([name]);
  }

  /** The address players type for `name` at `port`. */
  /** Whether the addresses are names players cannot look up: an edge on a computer (its domain under .localhost)
   *  with no players' host set. */
  localNames(): boolean {
    const d = this.domain[0]();
    return !PLAYER_HOST && (d === "localhost" || d.endsWith(".localhost"));
  }

  address(name: string, port: number | undefined): string {
    const p = port ? `:${port}` : "";
    return PLAYER_HOST ? `${PLAYER_HOST}${p}` : `${name}.${this.domain[0]() || "…"}${p}`;
  }
}
