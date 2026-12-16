// Where the page's parts are. A build for the public site names them (VITE_BUFFERCHEST_*); in development, the edge
// runs on this computer and the dev server serves the disk image (public-dev/image, a link to image/out).

/** The edge's WebSockets: the tunnel at /v1/host, the servers' way out at /v1/wisp/. */
export const EDGE: string = import.meta.env.VITE_BUFFERCHEST_EDGE ?? "ws://127.0.0.1:8787";

/** The servers' disk image (read from its URL as the guest reads it: HTTP ranges, CORS). */
export const IMAGE: string =
  import.meta.env.VITE_BUFFERCHEST_IMAGE ?? new URL("/image/bufferchest-x86_64.qcow2", location.href).href;

/** The host players type, in place of <name>.<domain> (development: the edge's own address, as a name under its
 *  domain does not reach this computer). */
export const PLAYER_HOST: string | undefined = import.meta.env.VITE_BUFFERCHEST_PLAYER_HOST || undefined;

/** A server's machine: processors and memory. */
export const CPUS = 4;
export const MEMORY_MIB = 4096;

/** Where problems are reported (none: no link). */
export const ISSUES: string = import.meta.env.VITE_BUFFERCHEST_ISSUES ?? "";
