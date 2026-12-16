// Where the page's parts are. A build for the public site names them (VITE_BUFFERCHEST_*); in development, the edge
// runs on this computer and the dev server serves the disk image (public-dev/image, a link to image/out). The edge and
// the players' host can also be set on the page (Settings), for this browser.

/** The path the site is served under, with its last slash ("/", or "/<repo>/" on GitHub Pages). */
export const BASE: string = import.meta.env.BASE_URL;

const EDGE_KEY = "bufferchest-edge";
const PLAYER_HOST_KEY = "bufferchest-player-host";

const stored = (key: string): string | undefined => {
  try {
    return localStorage.getItem(key) || undefined;
  } catch {
    return undefined;
  }
};

/** The edge the build names (none: one on this computer, on the edge's own port). */
export const EDGE_DEFAULT: string = import.meta.env.VITE_BUFFERCHEST_EDGE || "ws://127.0.0.1:8787";

/** The edge's WebSockets: the tunnel at /v1/host, the servers' way out at /v1/wisp/. */
export const EDGE: string = stored(EDGE_KEY) ?? EDGE_DEFAULT;

/** An edge's address as given in Settings: ws:// or wss://, a host, maybe a port and a path (no last slash). */
export function edgeUrl(text: string): string | undefined {
  try {
    const u = new URL(text.trim());
    if ((u.protocol !== "ws:" && u.protocol !== "wss:") || !u.host || u.search || u.hash) return undefined;
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return undefined;
  }
}

/** A host players type, as given in Settings: a name or an IPv4 address (no port). */
export const hostOk = (text: string): boolean => /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(text.trim());

/** This browser's edge and players' host from now on (none: the build's); the page loads again to use them. */
export function setEdge(edge: string | undefined, playerHost: string | undefined): void {
  if (edge) localStorage.setItem(EDGE_KEY, edge);
  else localStorage.removeItem(EDGE_KEY);
  if (playerHost) localStorage.setItem(PLAYER_HOST_KEY, playerHost.trim());
  else localStorage.removeItem(PLAYER_HOST_KEY);
}

/** The servers' disk image (read from its URL as the guest reads it: HTTP ranges, CORS). */
export const IMAGE: string =
  import.meta.env.VITE_BUFFERCHEST_IMAGE || new URL(`${BASE}image/bufferchest-x86_64.qcow2`, location.href).href;

/** The host players type, in place of <name>.<domain> (an edge on this computer: its address on the network, as a
 *  name under its domain does not reach it). */
export const PLAYER_HOST: string | undefined =
  stored(PLAYER_HOST_KEY) ?? (import.meta.env.VITE_BUFFERCHEST_PLAYER_HOST || undefined);
/** The players' host set in Settings, if any. */
export const PLAYER_HOST_SET: string | undefined = stored(PLAYER_HOST_KEY);
/** The edge set in Settings, if any. */
export const EDGE_SET: string | undefined = stored(EDGE_KEY);

/** A server's machine: processors and memory. */
export const CPUS = 4;
export const MEMORY_MIB = 4096;

/** Where problems are reported (none: no link). */
export const ISSUES: string = import.meta.env.VITE_BUFFERCHEST_ISSUES || "";
