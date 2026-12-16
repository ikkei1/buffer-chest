// The page: a header (sections: servers, guide, settings; the edge's state; the language), and in Servers a list of
// this browser's servers beside the one chosen: its state, the address players type, its players, and its console,
// map and files.

import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { For, Show, createMemo, createSignal, onSettled } from "solid-js";

import { BASE, EDGE, EDGE_DEFAULT, EDGE_SET, IMAGE, ISSUES, PLAYER_HOST_SET, edgeUrl, hostOk, setEdge } from "./config.ts";
import { Edge } from "./edge.ts";
import { Guide } from "./Guide.tsx";
import { type Key, LANGS, lang, setLang, t } from "./i18n.ts";
import { type Phase, Runner, type ServerFile } from "./runner.ts";
import {
  DEFAULT_MAP,
  DEFAULT_SETTINGS,
  type MapOptions,
  type ServerConfig,
  type ServerSettings,
  deleteServer,
  exportKey,
  importKey,
  listServers,
  removeServerFiles,
  saveServer,
} from "./store.ts";

// The route: <base>/<section> (the History API; the site serves the page at every path: on GitHub Pages, as its
// 404.html).
const route = () =>
  (location.pathname.startsWith(BASE) ? location.pathname.slice(BASE.length) : location.pathname.replace(/^\/+/, "")).split("/");
/** A section's link. */
const to = (section: string) => `${BASE}${section}`;
const [path, setPath] = createSignal(route());
window.addEventListener("popstate", () => setPath(route()));
const go = (section: string) => {
  history.pushState(null, "", `${to(section)}${location.search}`);
  setPath(route());
};
// (the page's own links move within it, without loading it again)
document.addEventListener("click", (e) => {
  const a = (e.target as Element | null)?.closest?.("a");
  if (!a || a.target || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith(BASE) || url.pathname.startsWith(`${BASE}image/`)) return;
  e.preventDefault();
  go(url.pathname.slice(BASE.length));
});

const PRESETS: MapOptions["preset"][] = [
  "default",
  "rich-resources",
  "marathon",
  "death-world",
  "death-world-marathon",
  "rail-world",
  "ribbon-world",
  "island",
  "lakes",
];

const download = (blob: Blob, name: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
};

const pick = (accept: string, multiple = false): Promise<File[]> =>
  new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.click();
  });

const VERSIONS = new Set(["stable", "experimental"]);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const phaseText = (p: Phase) => t(`phase.${p}` as Key);
const idle = (p: Phase) => p === "stopped" || p === "failed";
const busy = (p: Phase) => p === "booting" || p === "installing" || p === "starting" || p === "stopping";
const fileName = (label: string) => label.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "map";

/** The page's mark: a chest with its lid's band and latch (its own drawing). */
const MARK = `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="3" y="7" width="26" height="21" rx="3" fill="var(--accent)"/><rect x="3" y="14" width="26" height="3" fill="var(--bg)"/><rect x="13" y="12" width="6" height="7" rx="1.5" fill="var(--bg)"/><rect x="15" y="14" width="2" height="3" fill="var(--accent)"/><rect x="7" y="20" width="2" height="5" rx="1" fill="var(--bg)" opacity=".35"/><rect x="23" y="20" width="2" height="5" rx="1" fill="var(--bg)" opacity=".35"/></svg>`;

function Console(props: { runner: Runner }) {
  let host: HTMLDivElement | undefined;
  onSettled(() => {
    if (!host) return;
    const terminal = new Terminal({
      fontSize: 13,
      scrollback: 5000,
      convertEol: true,
      theme: { background: "#0e1013", foreground: "#d8dadf" },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    // (Ctrl+C with text selected copies it, as Ctrl+Shift+C does; without, it goes to the machine's console)
    terminal.attachCustomKeyEventHandler((e) => {
      const copy = e.type === "keydown" && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c";
      if (!copy || !terminal.hasSelection()) return !(copy && e.shiftKey);
      void navigator.clipboard.writeText(terminal.getSelection()).catch(() => {});
      return false;
    });
    terminal.open(host);
    fit.fit();
    const hide = props.runner.show(terminal);
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(host);
    return () => {
      observer.disconnect();
      hide();
      terminal.dispose();
    };
  });
  const [copied, setCopied] = createSignal(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.runner.consoleText());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      alert(message(e));
    }
  };
  return (
    <div class="console-box">
      <div class="console" ref={host} />
      <div class="console-tools">
        <button class="btn small" data-testid="console-copy" title={t("console.copyHelp")} onClick={() => void copy()}>
          {copied() ? t("console.copied") : t("console.copy")}
        </button>
        <button
          class="btn small"
          onClick={() =>
            download(
              new Blob([props.runner.consoleText()], { type: "text/plain" }),
              `${props.runner.config.label || "server"}-console.txt`,
            )
          }
        >
          {t("console.save")}
        </button>
      </div>
    </div>
  );
}

/** A line typed to the server's console (Factorio's commands: /help, /promote NAME, a chat message...). */
function CommandLine(props: { runner: Runner }) {
  const [line, setLine] = createSignal("");
  const send = () => {
    const l = line().trim();
    if (!l) return;
    void props.runner.command(l).catch((e) => alert(message(e)));
    setLine("");
  };
  return (
    <form
      class="command"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <input
        name="command"
        placeholder={t("console.placeholder")}
        value={line()}
        disabled={props.runner.phase[0]() !== "running"}
        onInput={(e) => setLine(e.currentTarget.value)}
      />
      <button class="btn" disabled={props.runner.phase[0]() !== "running"}>
        {t("console.send")}
      </button>
    </form>
  );
}

/** A dialog shown as soon as it is made. */
function Dialog(props: { title: string; onClose: () => void; children: unknown }) {
  let dialog: HTMLDialogElement | undefined;
  onSettled(() => {
    dialog?.showModal();
  });
  return (
    <dialog class="dialog" ref={dialog} onClose={() => props.onClose()}>
      <h2>{props.title}</h2>
      {props.children as never}
    </dialog>
  );
}

function Toggle(props: { name: string; checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label class="toggle">
      <input type="checkbox" name={props.name} checked={props.checked} onChange={(e) => props.onChange(e.currentTarget.checked)} />
      <span class="switch" />
      <span>
        {props.label}
        <Show when={props.hint}>
          <small>{props.hint}</small>
        </Show>
      </span>
    </label>
  );
}

/** The server's settings (Factorio's server-settings.json and its admins). */
function SettingsFields(props: { value: ServerSettings; onChange: (next: ServerSettings) => void }) {
  const set = <K extends keyof ServerSettings>(key: K, v: ServerSettings[K]) => props.onChange({ ...props.value, [key]: v });
  return (
    <div class="fields">
      <div class="row2">
        <label class="field">
          <span>{t("settings.password")}</span>
          <input
            name="password"
            type="text"
            autocomplete="off"
            placeholder={t("settings.passwordNone")}
            value={props.value.password}
            onInput={(e) => set("password", e.currentTarget.value)}
          />
        </label>
        <label class="field">
          <span>{t("settings.maxPlayers")}</span>
          <input
            name="maxPlayers"
            type="number"
            min="0"
            value={props.value.maxPlayers}
            onChange={(e) => set("maxPlayers", Math.max(0, Number(e.currentTarget.value) || 0))}
          />
        </label>
      </div>
      <div class="row2">
        <label class="field">
          <span>{t("settings.autosave")}</span>
          <input
            name="autosave"
            type="number"
            min="1"
            value={props.value.autosaveMinutes}
            onChange={(e) => set("autosaveMinutes", Math.max(1, Number(e.currentTarget.value) || 10))}
          />
        </label>
        <label class="field">
          <span>{t("settings.admins")}</span>
          <input
            name="admins"
            placeholder={t("settings.adminsHint")}
            value={props.value.admins.join(", ")}
            onChange={(e) =>
              set(
                "admins",
                e.currentTarget.value
                  .split(/[,\s]+/)
                  .map((s) => s.trim())
                  .filter(Boolean),
              )
            }
          />
        </label>
      </div>
      <Toggle
        name="verifyUsers"
        checked={props.value.verifyUsers}
        onChange={(v) => set("verifyUsers", v)}
        label={t("settings.verifyUsers")}
        hint={t("settings.verifyUsersHint")}
      />
      <Toggle
        name="pauseWhenEmpty"
        checked={props.value.pauseWhenEmpty}
        onChange={(v) => set("pauseWhenEmpty", v)}
        label={t("settings.pause")}
      />
    </div>
  );
}

function CreateDialog(props: { onCreate: (c: ServerConfig) => void; onClose: () => void }) {
  const [label, setLabel] = createSignal(t("create.defaultName"));
  const [channel, setChannel] = createSignal<"stable" | "experimental" | "pinned">("stable");
  const [pinned, setPinned] = createSignal("");
  const [spaceAge, setSpaceAge] = createSignal(true);
  const [map, setMap] = createSignal<MapOptions>({ ...DEFAULT_MAP });
  const [settings, setSettings] = createSignal<ServerSettings>({ ...DEFAULT_SETTINGS });
  const version = () => (channel() === "pinned" ? pinned().trim() : channel());
  const valid = () => label().trim() !== "" && /^(stable|experimental|\d+\.\d+\.\d+)$/.test(version());
  return (
    <Dialog title={t("create.title")} onClose={props.onClose}>
      <div class="create">
        <label class="field">
          <span>{t("create.name")}</span>
          <input name="label" value={label()} onInput={(e) => setLabel(e.currentTarget.value)} />
        </label>
        <div class="row2">
          <label class="field">
            <span>{t("create.version")}</span>
            <select
              name="channel"
              data-testid="create-version"
              value={channel()}
              onChange={(e) => setChannel(e.currentTarget.value as "stable" | "experimental" | "pinned")}
            >
              <option value="stable">{t("create.stable")}</option>
              <option value="experimental">{t("create.experimental")}</option>
              <option value="pinned">{t("create.pinned")}</option>
            </select>
          </label>
          <Show when={channel() === "pinned"}>
            <label class="field">
              <span>{t("create.pinnedVersion")}</span>
              <input name="version" placeholder="2.1.25" value={pinned()} onInput={(e) => setPinned(e.currentTarget.value)} />
            </label>
          </Show>
        </div>
        <Toggle
          name="spaceAge"
          checked={spaceAge()}
          onChange={setSpaceAge}
          label={t("create.spaceAge")}
          hint={t("create.spaceAgeHint")}
        />
        <h3>{t("create.map")}</h3>
        <div class="row2">
          <label class="field">
            <span>{t("create.preset")}</span>
            <select
              name="preset"
              value={map().preset}
              onChange={(e) => setMap({ ...map(), preset: e.currentTarget.value as MapOptions["preset"] })}
            >
              <For each={PRESETS}>{(p) => <option value={p}>{t(`preset.${p}` as Key)}</option>}</For>
            </select>
          </label>
          <label class="field">
            <span>{t("create.seed")}</span>
            <input
              name="seed"
              inputmode="numeric"
              placeholder={t("create.seedRandom")}
              value={map().seed}
              onInput={(e) => setMap({ ...map(), seed: e.currentTarget.value.replace(/\D/g, "").slice(0, 10) })}
            />
          </label>
        </div>
        <p class="note">{t("create.importLater")}</p>
        <h3>{t("create.server")}</h3>
        <SettingsFields value={settings()} onChange={setSettings} />
        <p class="note" data-testid="create-resources">
          {t("create.resources")}
        </p>
      </div>
      <footer>
        <button class="btn" onClick={() => props.onClose()}>
          {t("common.cancel")}
        </button>
        <button
          class="btn primary"
          data-testid="create-submit"
          disabled={!valid()}
          onClick={() =>
            props.onCreate({
              id: crypto.randomUUID(),
              label: label().trim(),
              version: version(),
              spaceAge: spaceAge(),
              settings: settings(),
              map: map(),
              image: IMAGE,
              created: Date.now(),
            })
          }
        >
          {t("create.submit")}
        </button>
      </footer>
    </Dialog>
  );
}

function SettingsDialog(props: { runner: Runner; onClose: () => void }) {
  const [label, setLabel] = createSignal(props.runner.config.label);
  const [settings, setSettings] = createSignal<ServerSettings>({ ...props.runner.config.settings });
  return (
    <Dialog title={t("settings.title")} onClose={props.onClose}>
      <div class="create">
        <label class="field">
          <span>{t("create.name")}</span>
          <input name="label" value={label()} onInput={(e) => setLabel(e.currentTarget.value)} />
        </label>
        <SettingsFields value={settings()} onChange={setSettings} />
        <p class="note">{t("settings.nextStart")}</p>
        <p class="note">
          {t("settings.fixed", {
            version: props.runner.config.version,
            spaceAge: props.runner.config.spaceAge ? t("common.on") : t("common.off"),
          })}
        </p>
      </div>
      <footer>
        <button class="btn" onClick={() => props.onClose()}>
          {t("common.cancel")}
        </button>
        <button
          class="btn primary"
          disabled={label().trim() === ""}
          onClick={() =>
            void props.runner.configure({ label: label().trim(), settings: settings() }).then(() => props.onClose())
          }
        >
          {t("common.save")}
        </button>
      </footer>
    </Dialog>
  );
}

/** The address players type, and a button that copies it. */
function Address(props: { runner: Runner; edge: Edge }) {
  const [copied, setCopied] = createSignal(false);
  const address = () => {
    const name = props.runner.name[0]();
    return name ? props.edge.address(name, props.runner.port[0]()) : "";
  };
  return (
    <section class="card address">
      <div class="card-head">
        <h3>{t("server.address")}</h3>
        <span class="hint">{t("server.addressHint")}</span>
      </div>
      <Show when={address()} fallback={<p class="muted">{t("server.addressLater")}</p>}>
        <div class="address-row">
          <code data-testid="address" class={{ off: props.runner.phase[0]() !== "running" }}>
            {address()}
          </code>
          <button
            class="btn"
            onClick={() => {
              void navigator.clipboard.writeText(address());
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied() ? t("server.copied") : t("server.copy")}
          </button>
        </div>
        <Show when={props.runner.phase[0]() !== "running"}>
          <p class="muted">{t("server.addressOffline")}</p>
        </Show>
        <Show when={props.edge.localNames()}>
          <p class="warn" data-testid="address-local">
            {t("server.addressLocal")} <a href={to("settings")}>{t("nav.settings")}</a>
          </p>
        </Show>
      </Show>
    </section>
  );
}

const size = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`;

/** The game's folder in the guest: its saves, mods and settings. */
function Files(props: { runner: Runner }) {
  const [at, setAt] = createSignal<string[]>([]);
  const [list, setList] = createSignal<ServerFile[] | undefined>();
  const [error, setError] = createSignal("");
  const [working, setWorking] = createSignal("");
  const up = () => !idle(props.runner.phase[0]()) && !busy(props.runner.phase[0]());
  const load = async (where = at()) => {
    setError("");
    try {
      setList(await props.runner.listFiles(where));
      setAt(where);
    } catch (e) {
      setError(message(e));
    }
  };
  onSettled(() => {
    if (up()) void load([]);
  });
  const add = async () => {
    const files = await pick("", true);
    for (const [i, f] of files.entries()) {
      setWorking(t("files.uploading", { name: f.name, i: i + 1, n: files.length }));
      try {
        await props.runner.writeServerFile([...at(), f.name], new Uint8Array(await f.arrayBuffer()));
      } catch (e) {
        setError(message(e));
        break;
      }
    }
    setWorking("");
    await load();
  };
  return (
    <div class="files">
      <Show
        when={up()}
        fallback={
          <div class="empty">
            <p>{t("files.offHint")}</p>
            <button class="btn" disabled={!idle(props.runner.phase[0]())} onClick={() => void props.runner.open()}>
              {t("files.openMachine")}
            </button>
          </div>
        }
      >
        <div class="files-bar">
          <nav class="crumbs">
            <button class="link" onClick={() => void load([])}>
              factorio
            </button>
            <For each={at()}>
              {(part, i) => (
                <>
                  <span>/</span>
                  <button class="link" onClick={() => void load(at().slice(0, i() + 1))}>
                    {part}
                  </button>
                </>
              )}
            </For>
          </nav>
          <span class="spacer" />
          <button class="btn small" onClick={() => void load()}>
            {t("files.reload")}
          </button>
          <button class="btn small" onClick={() => void add()}>
            {t("files.add")}
          </button>
        </div>
        <Show when={working()}>
          <p class="muted">{working()}</p>
        </Show>
        <Show when={error()}>
          <p class="error">{error()}</p>
        </Show>
        <Show when={list()} fallback={<p class="muted">{t("files.waiting")}</p>}>
          {(files) => (
            <Show when={files().length > 0} fallback={<p class="muted">{t("files.empty")}</p>}>
              <table class="file-table">
                <thead>
                  <tr>
                    <th>{t("files.name")}</th>
                    <th>{t("files.size")}</th>
                    <th>{t("files.modified")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  <For each={files()}>
                    {(f) => (
                      <tr>
                        <td>
                          <Show when={f.folder} fallback={<span>{f.name}</span>}>
                            <button class="link" onClick={() => void load([...at(), f.name])}>
                              {f.name}/
                            </button>
                          </Show>
                        </td>
                        <td>{f.folder ? "" : size(f.size)}</td>
                        <td>{new Date(f.modified).toLocaleString(lang())}</td>
                        <td class="actions">
                          <Show when={!f.folder}>
                            <button
                              class="btn small"
                              onClick={() =>
                                void props.runner
                                  .readServerFile([...at(), f.name])
                                  .then((b) => download(new Blob([b as Uint8Array<ArrayBuffer>]), f.name), (e) => setError(message(e)))
                              }
                            >
                              {t("files.download")}
                            </button>
                          </Show>
                          <button
                            class="btn small danger"
                            onClick={() => {
                              if (!confirm(t("files.confirmDelete", { name: f.name }))) return;
                              void props.runner.removeServerFile([...at(), f.name]).then(() => load(), (e) => setError(message(e)));
                            }}
                          >
                            {t("files.delete")}
                          </button>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </Show>
          )}
        </Show>
        <p class="note">{t("files.modsHint")}</p>
      </Show>
    </div>
  );
}

/** The server's map: written out (a Factorio save), or one put in its place. */
function MapPanel(props: { runner: Runner }) {
  const [working, setWorking] = createSignal("");
  const [error, setError] = createSignal("");
  const p = () => props.runner.phase[0]();
  const can = () => p() === "running" || p() === "open";
  return (
    <div class="map-panel">
      <section class="card">
        <h3>{t("map.export")}</h3>
        <p class="muted">{t("map.exportHint")}</p>
        <button
          class="btn"
          data-testid="export-save"
          disabled={!can() || !!working()}
          onClick={async () => {
            setError("");
            setWorking(t("map.exporting"));
            try {
              download(await props.runner.exportSave(), `${fileName(props.runner.config.label)}.zip`);
            } catch (e) {
              setError(message(e));
            }
            setWorking("");
          }}
        >
          {t("map.exportButton")}
        </button>
      </section>
      <section class="card">
        <h3>{t("map.import")}</h3>
        <p class="muted">{t("map.importHint")}</p>
        <button
          class="btn"
          disabled={!can() || !!working()}
          onClick={async () => {
            const [f] = await pick(".zip,application/zip");
            if (!f || !confirm(t("map.confirmImport", { name: f.name }))) return;
            setError("");
            setWorking(t("map.importing"));
            try {
              await props.runner.importSave(f);
            } catch (e) {
              setError(message(e));
            }
            setWorking("");
          }}
        >
          {t("map.importButton")}
        </button>
      </section>
      <Show when={!can()}>
        <p class="muted">{t("map.needMachine")}</p>
      </Show>
      <Show when={working()}>
        <p class="muted">{working()}</p>
      </Show>
      <Show when={error()}>
        <p class="error">{error()}</p>
      </Show>
    </div>
  );
}

function ServerView(props: { runner: Runner; edge: Edge; onSettings: () => void; onRemove: () => void }) {
  const [tab, setTab] = createSignal<"console" | "map" | "files">("console");
  const r = () => props.runner;
  const p = () => r().phase[0]();
  return (
    <div class="server">
      <header class="server-head">
        <div>
          <h1>{r().label[0]()}</h1>
          <p class="sub">
            Factorio {r().version[0]() || (VERSIONS.has(r().config.version) ? t(`version.${r().config.version}` as Key) : r().config.version)}
            {r().config.spaceAge ? " · Space Age" : ""}
          </p>
        </div>
        <span class="spacer" />
        <span class={`badge ${p()}`} data-testid="phase">
          {phaseText(p())}
        </span>
        <Show
          when={p() === "running" || p() === "open" || busy(p())}
          fallback={
            <button class="btn primary" data-testid="start" onClick={() => void r().start()}>
              {t("server.start")}
            </button>
          }
        >
          <Show when={p() === "open"}>
            <button class="btn primary" data-testid="start" onClick={() => void r().start()}>
              {t("server.startServer")}
            </button>
          </Show>
          <button class="btn" data-testid="stop" disabled={busy(p())} onClick={() => void r().stop()}>
            {p() === "open" ? t("server.stopMachine") : t("server.stop")}
          </button>
        </Show>
        <button class="btn" onClick={() => props.onSettings()}>
          {t("server.settings")}
        </button>
        <button class="btn danger" disabled={!idle(p())} onClick={() => props.onRemove()}>
          {t("server.delete")}
        </button>
      </header>
      <Show when={r().detail[0]()}>
        <p class={p() === "failed" ? "error" : "muted"} data-testid="detail">
          {r().detail[0]()}
        </p>
      </Show>
      <Show when={p() === "booting" || p() === "installing" || p() === "starting"}>
        <p class="muted">{t("server.firstStart")}</p>
      </Show>
      <div class="cards">
        <Address runner={r()} edge={props.edge} />
        <section class="card players">
          <div class="card-head">
            <h3>{t("server.players")}</h3>
            <span class="count" data-testid="players">
              {r().players[0]().length}
              {r().config.settings.maxPlayers ? ` / ${r().config.settings.maxPlayers}` : ""}
            </span>
          </div>
          <Show when={r().players[0]().length > 0} fallback={<p class="muted">{t("server.noPlayers")}</p>}>
            <ul>
              <For each={r().players[0]()}>{(name) => <li>{name}</li>}</For>
            </ul>
          </Show>
        </section>
      </div>
      <nav class="tabs">
        <button class={{ on: tab() === "console" }} onClick={() => setTab("console")}>
          {t("tab.console")}
        </button>
        <button class={{ on: tab() === "map" }} data-testid="tab-map" onClick={() => setTab("map")}>
          {t("tab.map")}
        </button>
        <button class={{ on: tab() === "files" }} data-testid="tab-files" onClick={() => setTab("files")}>
          {t("tab.files")}
        </button>
      </nav>
      <Show when={tab() === "console"}>
        <Console runner={r()} />
        <CommandLine runner={r()} />
      </Show>
      <Show when={tab() === "map"}>
        <MapPanel runner={r()} />
      </Show>
      <Show when={tab() === "files"}>
        <Files runner={r()} />
      </Show>
    </div>
  );
}

function ServersPage(props: {
  runners: Runner[];
  current: Runner | undefined;
  edge: Edge;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onSettings: (r: Runner) => void;
  onRemove: (r: Runner) => void;
}) {
  return (
    <Show
      when={props.runners.length > 0}
      fallback={
        <div class="welcome">
          <div class="mark big" innerHTML={MARK} />
          <h1>{t("welcome.title")}</h1>
          <p>{t("welcome.text")}</p>
          <div class="row">
            <button class="btn primary" data-testid="create" onClick={() => props.onCreate()}>
              {t("servers.create")}
            </button>
            <a class="btn" href={to("guide")}>
              {t("welcome.guide")}
            </a>
          </div>
          <p class="muted">{t("welcome.needs")}</p>
        </div>
      }
    >
      <div class="servers">
        <aside class="server-list">
          <For each={props.runners}>
            {(r) => (
              <button
                class={["server-item", { on: props.current === r }]}
                data-testid="server-item"
                onClick={() => props.onSelect(r.config.id)}
              >
                <span class={`dot ${r.phase[0]()}`} />
                <span class="grow">
                  <strong>{r.label[0]()}</strong>
                  <small>
                    {phaseText(r.phase[0]())}
                    {r.players[0]().length ? ` · ${t("servers.playing", { n: r.players[0]().length })}` : ""}
                  </small>
                </span>
              </button>
            )}
          </For>
          <button class="btn new" data-testid="create" onClick={() => props.onCreate()}>
            + {t("servers.create")}
          </button>
        </aside>
        <Show when={props.current} keyed>
          {(r) => (
            <ServerView runner={r} edge={props.edge} onSettings={() => props.onSettings(r)} onRemove={() => props.onRemove(r)} />
          )}
        </Show>
      </div>
    </Show>
  );
}

/** The edge this browser uses, and the host its players type (empty: the site's own). */
function EdgeSettings() {
  const [edgeText, setEdgeText] = createSignal(EDGE_SET ?? "");
  const [hostText, setHostText] = createSignal(PLAYER_HOST_SET ?? "");
  const edgeValid = () => !edgeText().trim() || edgeUrl(edgeText()) !== undefined;
  const hostValid = () => !hostText().trim() || hostOk(hostText());
  const changed = () => edgeText().trim() !== (EDGE_SET ?? "") || hostText().trim() !== (PLAYER_HOST_SET ?? "");
  return (
    <section class="card">
      <h3>{t("prefs.edge")}</h3>
      <p class="muted">{t("prefs.edgeHelp", { edge: EDGE })}</p>
      <div class="fields">
        <label class="field">
          <span>{t("prefs.edgeUrl")}</span>
          <input
            name="edge"
            data-testid="edge-url"
            autocomplete="off"
            spellcheck={false}
            placeholder={EDGE_DEFAULT}
            value={edgeText()}
            aria-invalid={edgeValid() ? "false" : "true"}
            onInput={(e) => setEdgeText(e.currentTarget.value)}
          />
        </label>
        <label class="field">
          <span>{t("prefs.playerHost")}</span>
          <input
            name="playerHost"
            data-testid="player-host"
            autocomplete="off"
            spellcheck={false}
            placeholder={t("prefs.playerHostNone")}
            value={hostText()}
            aria-invalid={hostValid() ? "false" : "true"}
            onInput={(e) => setHostText(e.currentTarget.value)}
          />
        </label>
      </div>
      <p class="muted">{t("prefs.edgeReload")}</p>
      <div class="row">
        <button
          class="btn primary"
          data-testid="edge-save"
          disabled={!edgeValid() || !hostValid() || !changed()}
          onClick={() => {
            setEdge(edgeUrl(edgeText()), hostText().trim() || undefined);
            location.reload();
          }}
        >
          {t("prefs.edgeSave")}
        </button>
        <button
          class="btn"
          disabled={!EDGE_SET && !PLAYER_HOST_SET}
          onClick={() => {
            setEdge(undefined, undefined);
            location.reload();
          }}
        >
          {t("prefs.edgeReset")}
        </button>
      </div>
    </section>
  );
}

function SettingsPage() {
  return (
    <div class="prefs">
      <h1>{t("prefs.title")}</h1>
      <section class="card">
        <h3>{t("prefs.language")}</h3>
        <div class="row">
          <For each={LANGS}>
            {(l) => (
              <button class={["btn", { primary: lang() === l.lang }]} onClick={() => setLang(l.lang)}>
                {l.label}
              </button>
            )}
          </For>
        </div>
      </section>
      <EdgeSettings />
      <section class="card">
        <h3>{t("prefs.key")}</h3>
        <p class="muted">{t("prefs.keyHelp")}</p>
        <div class="row">
          <button class="btn" onClick={() => void exportKey().then((b) => download(b, "bufferchest-key.json"))}>
            {t("prefs.exportKey")}
          </button>
          <button
            class="btn"
            onClick={() =>
              void pick("application/json,.json").then(async ([f]) => {
                if (!f || !confirm(t("prefs.confirmImportKey"))) return;
                try {
                  await importKey(f);
                  location.reload();
                } catch (e) {
                  alert(message(e));
                }
              })
            }
          >
            {t("prefs.importKey")}
          </button>
        </div>
      </section>
      <section class="card">
        <h3>{t("prefs.about")}</h3>
        <p class="muted">{t("prefs.aboutText")}</p>
        <p class="muted">{t("prefs.trademark")}</p>
      </section>
    </div>
  );
}

export function App(props: { edge: Edge; initial: ServerConfig[] }) {
  const edge = props.edge;
  const [runners, setRunners] = createSignal(props.initial.map((c) => new Runner(c, edge)));
  const [selected, setSelected] = createSignal<string | undefined>(props.initial[0]?.id);
  const [creating, setCreating] = createSignal(false);
  const [editing, setEditing] = createSignal<Runner | undefined>();
  const current = createMemo(() => runners().find((r) => r.config.id === selected()) ?? runners()[0]);
  // (the tests read the servers in a development build)
  if (import.meta.env.MODE === "development") Object.assign(window, { bufferchest: { runners } });
  const section = () => path()[0] || "servers";

  const create = async (made: ServerConfig) => {
    // (the image's URL is the server's own: the page keeps an image's fetched parts in one file for each URL, which
    // one machine at a time may open, and servers run at once)
    const c = { ...made, image: `${IMAGE}${IMAGE.includes("?") ? "&" : "?"}server=${made.id}` };
    await saveServer(c);
    const r = new Runner(c, edge);
    setRunners([...runners(), r]);
    setSelected(c.id);
    setCreating(false);
    go("servers");
    void r.start();
  };
  const remove = async (r: Runner) => {
    if (!confirm(t("servers.confirmDelete", { name: r.config.label }))) return;
    await deleteServer(r.config.id);
    await removeServerFiles(r.config.id);
    setRunners(runners().filter((x) => x !== r));
    if (selected() === r.config.id) setSelected(runners()[0]?.config.id);
  };
  window.addEventListener("beforeunload", (e) => {
    if (runners().some((r) => !idle(r.phase[0]()))) e.preventDefault();
  });
  // (the edge's domain, for the addresses shown before a server runs)
  void edge.connect().catch(() => {});

  return (
    <div class="app">
      <header class="top">
        <a class="brand" href={to("servers")}>
          <span class="mark" innerHTML={MARK} />
          <span>Buffer Chest</span>
        </a>
        <nav class="sections">
          <a class={{ on: section() === "servers" }} href={to("servers")}>
            {t("nav.servers")}
          </a>
          <a class={{ on: section() === "guide" }} href={to("guide")}>
            {t("nav.guide")}
          </a>
          <a class={{ on: section() === "settings" }} href={to("settings")}>
            {t("nav.settings")}
          </a>
        </nav>
        <span class="spacer" />
        <span class={["edge-pill", { on: edge.connected[0]() }]} data-testid="edge">
          {edge.connected[0]() ? t("edge.on") : t("edge.off")}
        </span>
        <div class="lang-switch">
          <For each={LANGS}>
            {(l) => (
              <button class={{ on: lang() === l.lang }} onClick={() => setLang(l.lang)}>
                {l.lang.toUpperCase()}
              </button>
            )}
          </For>
        </div>
      </header>
      <Show when={!crossOriginIsolated}>
        <div class="notice bad" role="alert">
          <span>{t("notice.notIsolated")}</span>
        </div>
      </Show>
      <div class="notice" role="note">
        <span>{t("notice.testing")}</span>
        <Show when={ISSUES}>
          <a href={ISSUES} target="_blank" rel="noreferrer">
            {t("notice.report")}
          </a>
        </Show>
      </div>
      <main class="main">
        <Show when={section() === "servers"}>
          <ServersPage
            runners={runners()}
            current={current()}
            edge={edge}
            onSelect={setSelected}
            onCreate={() => setCreating(true)}
            onSettings={(r) => setEditing(r)}
            onRemove={(r) => void remove(r)}
          />
        </Show>
        <Show when={section() === "guide"}>
          <Guide />
        </Show>
        <Show when={section() === "settings"}>
          <SettingsPage />
        </Show>
      </main>
      <Show when={creating()}>
        <CreateDialog onCreate={(c) => void create(c)} onClose={() => setCreating(false)} />
      </Show>
      <Show when={editing()} keyed>
        {(r) => <SettingsDialog runner={r} onClose={() => setEditing(undefined)} />}
      </Show>
    </div>
  );
}

export async function boot(root: HTMLElement, render: (app: () => unknown, root: HTMLElement) => void) {
  const servers = await listServers();
  render(() => <App edge={new Edge()} initial={servers} />, root);
}
