// What the page keeps in this browser (IndexedDB): the servers it made, and the key its servers' names are held by.
// The servers' disks are in the origin's private file system (OPFS), at bufferchest/servers/<id>/.

/** The server's settings the page offers (Factorio's server-settings.json). */
export interface ServerSettings {
  /** empty: none */
  password: string;
  /** 0: no limit */
  maxPlayers: number;
  /** minutes between autosaves */
  autosaveMinutes: number;
  /** players must be signed in to factorio.com */
  verifyUsers: boolean;
  /** the game pauses while no one is in it */
  pauseWhenEmpty: boolean;
  /** players who may use the server's commands (by their Factorio names) */
  admins: string[];
}

/** How its map is made (at its first start only). */
export interface MapOptions {
  /** empty: random */
  seed: string;
  /** Factorio's map presets */
  preset: "default" | "rich-resources" | "marathon" | "death-world" | "death-world-marathon" | "rail-world" | "ribbon-world" | "island" | "lakes";
}

export interface ServerConfig {
  id: string;
  /** what the host calls it */
  label: string;
  /** "stable", "experimental", or a version (2.1.25) */
  version: string;
  /** the expansion's mods (space-age, quality, recycler, elevated-rails) */
  spaceAge: boolean;
  settings: ServerSettings;
  map: MapOptions;
  /** its name at the edge, and the edge's UDP port its players come to: none until the edge gave them */
  name?: string;
  port?: number;
  /** the disk image it was made on (its disk is over it, and names it: a server keeps its image) */
  image?: string;
  created: number;
}

export const DEFAULT_SETTINGS: ServerSettings = {
  password: "",
  maxPlayers: 0,
  autosaveMinutes: 10,
  verifyUsers: true,
  pauseWhenEmpty: true,
  admins: [],
};

export const DEFAULT_MAP: MapOptions = { seed: "", preset: "default" };

const DB = "bufferchest";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("servers", { keyPath: "id" });
      r.result.createObjectStore("keys");
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function request<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const r = run(db.transaction(store, mode).objectStore(store));
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      }),
  );
}

export const listServers = () =>
  request<ServerConfig[]>("servers", "readonly", (s) => s.getAll()).then((l) =>
    l
      .map((c) => ({ ...c, settings: { ...DEFAULT_SETTINGS, ...c.settings }, map: { ...DEFAULT_MAP, ...c.map } }))
      .sort((a, b) => a.created - b.created),
  );
export const saveServer = (c: ServerConfig) => request("servers", "readwrite", (s) => s.put(c));
export const deleteServer = (id: string) => request("servers", "readwrite", (s) => s.delete(id));

/** The key this browser's names are held by, made the first time. */
export async function hostKey(): Promise<CryptoKeyPair> {
  const kept = await request<CryptoKeyPair | undefined>("keys", "readonly", (s) => s.get("host"));
  if (kept) return kept;
  const made = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  await request("keys", "readwrite", (s) => s.put(made, "host"));
  return made;
}

/** The key, as a file the host keeps (to hold the names from another browser). */
export async function exportKey(): Promise<Blob> {
  const key = await hostKey();
  const jwk = await crypto.subtle.exportKey("jwk", key.privateKey);
  return new Blob([JSON.stringify({ bufferchest: 1, key: jwk })], { type: "application/json" });
}

/** The key from a file `exportKey` made: this browser holds its names from now on. */
export async function importKey(file: Blob): Promise<void> {
  const saved = JSON.parse(await file.text()) as { bufferchest: number; key: JsonWebKey };
  if (saved.bufferchest !== 1 || saved.key?.crv !== "Ed25519" || !saved.key.d) throw new Error("not a Buffer Chest key");
  const privateKey = await crypto.subtle.importKey("jwk", saved.key, { name: "Ed25519" }, true, ["sign"]);
  const { d: _, ...pub } = saved.key;
  const publicKey = await crypto.subtle.importKey("jwk", { ...pub, key_ops: ["verify"] }, { name: "Ed25519" }, true, [
    "verify",
  ]);
  await request("keys", "readwrite", (s) => s.put({ privateKey, publicKey }, "host"));
}

/** The server's files: its disk. */
export async function removeServerFiles(id: string): Promise<void> {
  const root = await navigator.storage.getDirectory();
  try {
    const dir = await root.getDirectoryHandle("bufferchest");
    const servers = await dir.getDirectoryHandle("servers");
    await servers.removeEntry(id, { recursive: true });
  } catch {
    // none
  }
}
