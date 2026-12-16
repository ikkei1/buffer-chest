// A player's stream from the edge, carried to the guest's server: a link to the server's port through the machine's
// own network (for Factorio, UDP datagrams: datagramLink), both ways until either side ends.

import type { GuestLink } from "./datagrams.ts";
import type { PlayerStream } from "./tunnel.ts";

/** Carry `stream` to a link `connect` opens for it; the stream is closed if it cannot be opened. */
export async function carry(stream: PlayerStream, connect: (stream: PlayerStream) => Promise<GuestLink> | GuestLink): Promise<void> {
  let link: GuestLink;
  try {
    link = await connect(stream);
  } catch {
    stream.close();
    return;
  }
  let open = true;
  const end = () => {
    if (!open) return;
    open = false;
    link.close();
    stream.close();
  };
  link.onData((bytes) => (bytes === null ? end() : stream.send(bytes)));
  stream.onData((bytes) => (bytes === null ? end() : link.send(bytes)));
}
