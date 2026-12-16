# The tunnel between a tab and the edge

A host's tab holds its servers' names, and takes their players, over one WebSocket to the edge: `wss://<edge>/v1/host`.
(Derived from Shulker's tunnel: NAMES carries each name's port, and a stream is a Factorio player's UDP.)
Each WebSocket message is one binary frame: a type byte, then its fields. Integers are little-endian. A *short string*
is a length byte and that many bytes of UTF-8.

| Type   | Byte | From | Fields |
| ------ | ---- | ---- | ------ |
| HELLO  | 0x01 | edge | nonce (32 bytes), the domain the names are under (UTF-8, the rest) |
| CLAIM  | 0x02 | tab  | key (32), signature (64), count (1), count × short string (names), new (1) |
| NAMES  | 0x03 | edge | count (1), count × (status (1), short string, port (2)) |
| RELEASE | 0x04 | tab | count (1), count × short string (names) |
| OPEN   | 0x10 | edge | stream (4), kind (1: a Factorio player's UDP), short string (name), short string (the player's address) |
| DATA   | 0x11 | both | stream (4), bytes (the rest) |
| CREDIT | 0x12 | both | stream (4), bytes (4) |
| CLOSE  | 0x13 | both | stream (4), reason (1) |
| ERROR  | 0x7f | edge | text (UTF-8, the rest); the edge closes the tunnel after it |

## Names

- The edge sends HELLO when the tunnel opens. The tab answers with CLAIM within 10 seconds.
- The key is an Ed25519 public key (raw, 32 bytes), kept by the host's browser. The signature is the key's signature of
  `bufferchest-claim:` followed by the nonce. A tunnel has one key: later CLAIMs on it are for the same key.
- CLAIM names the names the tab holds (this key's), and asks for `new` new ones (at most 8 a claim, 32 a key).
- NAMES answers each claimed name in order, then each new one. Status 0: held; 1: another key holds it; 2: not a name
  the edge gave (or no new name could be given, with an empty name). The port is the edge's UDP port the name's players
  connect to (0 with any other status, or when the edge's range has none free): the address is
  `<name>.<domain>:<port>`. A Factorio client sends nothing that names the server, so the port is what routes it. A
  name keeps its port for as long as it is kept.
- A name is held by the last tunnel that claimed it. When another tunnel of the same key claims it, the edge sends the
  first one a NAMES with that name and status 1, unasked.
- RELEASE lets go of names the tab holds (their servers stopped): the edge drops their players' datagrams until a
  tunnel claims them again. The names, and their ports, stay the key's.
- The edge gives a name back after 90 days in which no tunnel claimed it.

## Streams

- The edge sends OPEN for each player (a client address) that sends to one of the tab's names' ports, then DATA with
  what the player sends: the guest's UDP port (2 bytes, big-endian: 34197), then each datagram its length (4 bytes)
  then its bytes, from the client's first datagram. The tab sends the guest's datagrams back the same way (lengths and
  bytes, no port). The edge ends the stream after 30 seconds with no datagram either way.
- Either side sends at most 256 KiB of a stream ahead of the other's CREDIT: each CREDIT lets the sender send that many
  bytes more. The edge gives credit once it has written the bytes to the player; the tab once it has passed them on.
- DATA carries at most 16 KiB.
- CLOSE ends a stream on both sides. Reason 0: the end.
