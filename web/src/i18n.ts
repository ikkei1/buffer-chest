// The page's words in English and Japanese. The language is the one chosen in the page (kept in this browser), else
// the browser's own; `?lang=en` or `?lang=ja` chooses it for one visit.

import { createSignal } from "solid-js";

export type Lang = "en" | "ja";

const en = {
  "nav.servers": "Servers",
  "nav.guide": "Guide",
  "nav.settings": "Settings",
  "notice.testing":
    "Buffer Chest is being tested: servers may run slowly, and things may not work as expected. If something goes wrong, please tell us.",
  "notice.report": "Report an issue",
  "notice.notIsolated":
    "This page is not cross-origin isolated, so servers cannot start. Load the page again; if this stays, the browser may block service workers (a private window, or a setting).",
  "edge.on": "Edge connected",
  "edge.off": "Edge not connected",

  "phase.stopped": "Stopped",
  "phase.booting": "Starting the machine",
  "phase.open": "Machine on (server off)",
  "phase.installing": "Preparing Factorio",
  "phase.starting": "Starting the server",
  "phase.running": "Running",
  "phase.stopping": "Stopping…",
  "phase.failed": "Failed",
  "version.stable": "stable",
  "version.experimental": "experimental",

  "welcome.title": "Factorio servers in a browser tab",
  "welcome.text":
    "Make a server here, keep this tab open, and your friends join it from Factorio with the address it shows. No server to rent, no ports to open.",
  "welcome.guide": "How it works",
  "welcome.needs": "Chrome or Edge on a computer, with about 5 GB of free memory for each server running.",
  "servers.create": "New server",
  "servers.playing": "{n} playing",
  "servers.confirmDelete": "Delete “{name}”? Its map and files are removed from this browser. Export the map first to keep it.",

  "server.start": "Start",
  "server.startServer": "Start the server",
  "server.stop": "Stop",
  "server.stopMachine": "Stop the machine",
  "server.settings": "Settings",
  "server.delete": "Delete",
  "server.firstStart":
    "The first start downloads Factorio (about 70 MB) and makes the map: a minute or two. Later starts take about 30 seconds.",
  "server.address": "Address",
  "server.addressHint": "In Factorio: Multiplayer → Connect to address",
  "server.addressLater": "The address is given at the first start.",
  "server.addressOffline": "Players can join once the server is running.",
  "server.addressLocal":
    "This edge runs on a computer, so Factorio cannot look this name up. Set the host players type (the edge's address on the network, such as 192.168.1.10) in Settings → Edge:",
  "server.copy": "Copy",
  "server.copied": "Copied",
  "server.players": "Players",
  "server.noPlayers": "No one is playing.",
  "tab.console": "Console",
  "tab.map": "Map",
  "tab.files": "Files",
  "console.placeholder": "A command (/help, /promote NAME) or a chat message",
  "console.send": "Send",
  "console.copy": "Copy log",
  "console.copied": "Copied",
  "console.copyHelp": "Copy everything the console said. To copy a part, select it and press Ctrl+C.",
  "console.save": "Save log",

  "detail.map": "Making the map…",
  "detail.importing": "Putting the map in place…",

  "map.export": "Export the map",
  "map.exportHint": "A Factorio save (.zip): load it in Factorio, or put it in another server. A running server saves first.",
  "map.exportButton": "Export",
  "map.exporting": "Saving and exporting…",
  "map.import": "Use a save",
  "map.importHint":
    "Replace this server's map with a Factorio save (.zip), such as one of your own from single player. The server restarts with it.",
  "map.importButton": "Choose a save…",
  "map.importing": "Uploading…",
  "map.confirmImport": "Replace this server's map with “{name}”? Its current map is lost unless you exported it.",
  "map.needMachine": "Start the server (or its machine, in Files) to export or replace its map.",

  "files.noMachine": "The machine is not running.",
  "files.offHint": "To see and change the server's files (mods, saves, settings), start its machine. The server itself does not start.",
  "files.openMachine": "Start the machine",
  "files.reload": "Reload",
  "files.add": "Add files",
  "files.uploading": "Adding {name} ({i}/{n})…",
  "files.empty": "This folder is empty.",
  "files.waiting": "Reading…",
  "files.name": "Name",
  "files.size": "Size",
  "files.modified": "Modified",
  "files.download": "Download",
  "files.delete": "Delete",
  "files.confirmDelete": "Delete “{name}”?",
  "files.modsHint":
    "Mods: put their .zip files in mods/ and list them in mods/mod-list.json. Players need the same mods. Changes take effect the next time the server starts.",

  "create.title": "New server",
  "create.name": "Name",
  "create.defaultName": "My factory",
  "create.version": "Factorio version",
  "create.stable": "Latest stable",
  "create.experimental": "Latest experimental",
  "create.pinned": "A specific version",
  "create.pinnedVersion": "Version",
  "create.spaceAge": "Space Age",
  "create.spaceAgeHint": "The expansion's mods (Space Age, Quality, Elevated rails, Recycling). Players must have Space Age to join.",
  "create.map": "Map",
  "create.preset": "Preset",
  "create.seed": "Seed",
  "create.seedRandom": "Random",
  "create.importLater": "To play a map you already have, make the server, then use your save in its Map tab.",
  "create.server": "Server",
  "create.resources": "Each running server takes about 4 GB of this computer's memory and 4 processor threads, while this tab is open.",
  "create.submit": "Create and start",

  "preset.default": "Default",
  "preset.rich-resources": "Rich resources",
  "preset.marathon": "Marathon",
  "preset.death-world": "Death world",
  "preset.death-world-marathon": "Death world marathon",
  "preset.rail-world": "Rail world",
  "preset.ribbon-world": "Ribbon world",
  "preset.island": "Island",
  "preset.lakes": "Lakes",

  "settings.title": "Server settings",
  "settings.password": "Password",
  "settings.passwordNone": "None",
  "settings.maxPlayers": "Players at most (0: no limit)",
  "settings.autosave": "Autosave every (minutes)",
  "settings.admins": "Admins",
  "settings.adminsHint": "Factorio names, separated by commas",
  "settings.verifyUsers": "Only players signed in to factorio.com",
  "settings.verifyUsersHint": "Players who bought the game. Turn off only for copies without an account.",
  "settings.pause": "Pause when no one is playing",
  "settings.nextStart": "Changes take effect the next time the server starts.",
  "settings.fixed": "Version {version} and Space Age ({spaceAge}) are chosen when a server is made.",

  "prefs.title": "Settings",
  "prefs.language": "Language",
  "prefs.key": "This browser's key",
  "prefs.keyHelp":
    "Your servers' addresses belong to a key kept in this browser. Export it to keep them if you clear this browser's data, or to use them from another browser.",
  "prefs.exportKey": "Export key",
  "prefs.importKey": "Import key",
  "prefs.confirmImportKey": "Use this key from now on? Addresses given to the current key will no longer be held by this browser.",
  "prefs.edge": "Edge",
  "prefs.edgeHelp":
    "The relay players come through. This browser uses {edge}. To use your own edge, give its address (wss://, or ws:// for one on this computer).",
  "prefs.edgeUrl": "Edge address (empty: this site's)",
  "prefs.playerHost": "Host players type (empty: the edge's names)",
  "prefs.playerHostNone": "e.g. 192.168.1.10",
  "prefs.edgeReload": "Saving loads the page again: servers running in this tab stop.",
  "prefs.edgeSave": "Save and reload",
  "prefs.edgeReset": "Use this site's",
  "prefs.about": "About",
  "prefs.aboutText":
    "Buffer Chest runs Factorio's own headless server in a small Linux machine in this tab (Tidemark). Factorio is downloaded from factorio.com at the first start. Players reach it through the edge, which only relays.",
  "prefs.trademark": "Factorio is a trademark of Wube Software. Buffer Chest is not affiliated with Wube Software.",

  "common.cancel": "Cancel",
  "common.save": "Save",
  "common.on": "on",
  "common.off": "off",

  "error.otherTab": "This server is open in another tab.",
  "error.machine": "The machine did not start.",
  "error.machineStopped": "The machine stopped with an error.",
  "error.noAgent": "The machine did not come up in 10 minutes.",
  "error.notStarted": "The server did not start.",
  "error.ended": "The server ended. Its console says why.",
  "error.saveSlow": "The save did not finish in 5 minutes.",
  "error.import": "The save could not be put in place.",

  "guide.title": "Guide",
  "guide.intro":
    "Buffer Chest runs a Factorio server in this browser tab. Your friends join it from Factorio, as with any server. This page shows how.",
  "guide.needsTitle": "What you need",
  "guide.needs1": "A computer with Chrome or Edge, and about 5 GB of free memory for each server running.",
  "guide.needs2": "This tab kept open while you play: closing it stops the server (its map is saved).",
  "guide.needs3": "Players: Factorio of the same version as the server (and Space Age, if the server has it).",
  "guide.step1Title": "1. Make a server",
  "guide.step1":
    "In Servers, choose New server. Pick the version (the latest stable one is usually right), whether Space Age is on, and the map. The server starts at once.",
  "guide.step2Title": "2. Wait for it to run",
  "guide.step2":
    "The first start downloads Factorio and makes the map: a minute or two (later starts, about 30 seconds). When the state says Running, the server is ready.",
  "guide.step3Title": "3. Share the address",
  "guide.step3": "Copy the address shown under Address (it ends in a port number, such as :34200) and send it to your friends.",
  "guide.step4Title": "4. Join from Factorio",
  "guide.step4":
    "In Factorio, open Multiplayer → Connect to address, paste the address, and connect. You can join your own server the same way.",
  "guide.saveTitle": "Your map",
  "guide.save":
    "The map is saved in this browser. Export it from the server's Map tab to keep a copy or to play it in single player. To play a map you already have, use the save there too.",
  "guide.edgeTitle": "The edge (the relay players come through)",
  "guide.edge1":
    "Players cannot reach a browser tab directly, so they come through a relay called the edge. The header says whether this page is connected to one.",
  "guide.edge2":
    "If this site has no edge, the page looks for one on your own computer. To run one there, see the README. Then, in Settings → Edge, set Host players type to that computer's address on the network (such as 192.168.1.10).",
  "guide.troubleTitle": "If someone cannot join",
  "guide.trouble1": "Check that the server says Running, and that the address includes the port.",
  "guide.trouble2": "Their Factorio must be the server's version (shown under the server's name), with the same mods.",
  "guide.trouble3": "Mismatched mods: Factorio offers to sync them when joining. Accept, then join again.",
  "guide.trouble4":
    "Factorio says the address is not valid: the address ends in .localhost, which Factorio cannot look up. Set Host players type in Settings → Edge (see The edge).",
};

type Key = keyof typeof en;
export type { Key };

const ja: Record<Key, string> = {
  "nav.servers": "サーバー",
  "nav.guide": "使い方",
  "nav.settings": "設定",
  "notice.testing":
    "Buffer Chest は試験中です。サーバーが遅かったり、思いどおりに動かなかったりすることがあります。困ったことがあれば知らせてください。",
  "notice.report": "問題を知らせる",
  "notice.notIsolated":
    "このページはクロスオリジン分離されていないため、サーバーを起動できません。ページを再読み込みしてください。直らない場合は、ブラウザが service worker を止めている可能性があります（プライベートウィンドウや設定）。",
  "edge.on": "エッジに接続中",
  "edge.off": "エッジに未接続",

  "phase.stopped": "停止中",
  "phase.booting": "マシンを起動中",
  "phase.open": "マシンのみ起動中",
  "phase.installing": "Factorio を準備中",
  "phase.starting": "サーバーを起動中",
  "phase.running": "稼働中",
  "phase.stopping": "停止中…",
  "phase.failed": "失敗",
  "version.stable": "安定版",
  "version.experimental": "実験版",

  "welcome.title": "ブラウザのタブで Factorio のサーバーを",
  "welcome.text":
    "ここでサーバーを作り、このタブを開いたままにしておくと、友だちは表示されたアドレスで Factorio から参加できます。サーバーを借りる必要も、ポートを開ける必要もありません。",
  "welcome.guide": "使い方を見る",
  "welcome.needs": "パソコンの Chrome か Edge が必要です。動かすサーバー 1 つにつき、空きメモリが 5 GB ほど要ります。",
  "servers.create": "新しいサーバー",
  "servers.playing": "{n} 人がプレイ中",
  "servers.confirmDelete":
    "「{name}」を削除しますか？ マップとファイルはこのブラウザから消えます。残したいときは先にマップを書き出してください。",

  "server.start": "起動",
  "server.startServer": "サーバーを起動",
  "server.stop": "停止",
  "server.stopMachine": "マシンを停止",
  "server.settings": "設定",
  "server.delete": "削除",
  "server.firstStart":
    "初回は Factorio のダウンロード（約 70 MB）とマップの作成で 1〜2 分かかります。2 回目からは 30 秒ほどです。",
  "server.address": "アドレス",
  "server.addressHint": "Factorio で：マルチプレイ → アドレスに接続",
  "server.addressLater": "アドレスは初回の起動で決まります。",
  "server.addressOffline": "サーバーが稼働中になると参加できます。",
  "server.addressLocal":
    "このエッジはコンピューター上で動いているため、Factorio はこの名前を引けません。設定 → エッジで、プレイヤーが入力するホスト（ネットワーク上のエッジのアドレス。例：192.168.1.10）を入れてください：",
  "server.copy": "コピー",
  "server.copied": "コピーしました",
  "server.players": "プレイヤー",
  "server.noPlayers": "誰もいません。",
  "tab.console": "コンソール",
  "tab.map": "マップ",
  "tab.files": "ファイル",
  "console.placeholder": "コマンド（/help、/promote 名前）かチャット",
  "console.send": "送信",
  "console.copy": "ログをコピー",
  "console.copied": "コピーしました",
  "console.copyHelp": "コンソールの出力をすべてコピーします。一部だけなら、選択して Ctrl+C を押してください。",
  "console.save": "ログを保存",

  "detail.map": "マップを作成中…",
  "detail.importing": "マップを入れ替え中…",

  "map.export": "マップを書き出す",
  "map.exportHint":
    "Factorio のセーブ（.zip）として書き出します。Factorio で読み込んだり、別のサーバーに入れたりできます。稼働中なら先に保存します。",
  "map.exportButton": "書き出す",
  "map.exporting": "保存して書き出し中…",
  "map.import": "セーブを使う",
  "map.importHint":
    "このサーバーのマップを、Factorio のセーブ（.zip）で置き換えます。シングルプレイの自分のセーブも使えます。サーバーはそのセーブで起動し直します。",
  "map.importButton": "セーブを選ぶ…",
  "map.importing": "アップロード中…",
  "map.confirmImport": "このサーバーのマップを「{name}」で置き換えますか？ 書き出していなければ、今のマップは失われます。",
  "map.needMachine": "マップの書き出しや置き換えには、サーバー（または「ファイル」でマシン）を起動してください。",

  "files.noMachine": "マシンが動いていません。",
  "files.offHint": "サーバーのファイル（Mod、セーブ、設定）を見たり変えたりするには、マシンを起動します。サーバー自体は起動しません。",
  "files.openMachine": "マシンを起動",
  "files.reload": "再読み込み",
  "files.add": "ファイルを追加",
  "files.uploading": "{name} を追加中（{i}/{n}）…",
  "files.empty": "このフォルダーは空です。",
  "files.waiting": "読み込み中…",
  "files.name": "名前",
  "files.size": "サイズ",
  "files.modified": "更新日時",
  "files.download": "ダウンロード",
  "files.delete": "削除",
  "files.confirmDelete": "「{name}」を削除しますか？",
  "files.modsHint":
    "Mod：.zip を mods/ に入れ、mods/mod-list.json に書き足します。プレイヤーにも同じ Mod が必要です。変更は次にサーバーを起動したときに反映されます。",

  "create.title": "新しいサーバー",
  "create.name": "名前",
  "create.defaultName": "わたしの工場",
  "create.version": "Factorio のバージョン",
  "create.stable": "最新の安定版",
  "create.experimental": "最新の実験版",
  "create.pinned": "バージョンを指定",
  "create.pinnedVersion": "バージョン",
  "create.spaceAge": "Space Age",
  "create.spaceAgeHint":
    "拡張の Mod（Space Age、品質、高架鉄道、リサイクル）を入れます。参加するプレイヤーも Space Age が必要です。",
  "create.map": "マップ",
  "create.preset": "プリセット",
  "create.seed": "シード",
  "create.seedRandom": "ランダム",
  "create.importLater": "手持ちのマップで遊ぶときは、サーバーを作ってから「マップ」タブでセーブを使ってください。",
  "create.server": "サーバー",
  "create.resources": "サーバー 1 つが動いている間、このパソコンのメモリを約 4 GB、CPU を 4 スレッド使います（このタブを開いている間）。",
  "create.submit": "作成して起動",

  "preset.default": "標準",
  "preset.rich-resources": "豊富な資源",
  "preset.marathon": "マラソン",
  "preset.death-world": "デスワールド",
  "preset.death-world-marathon": "デスワールド・マラソン",
  "preset.rail-world": "鉄道ワールド",
  "preset.ribbon-world": "リボンワールド",
  "preset.island": "島",
  "preset.lakes": "湖",

  "settings.title": "サーバーの設定",
  "settings.password": "パスワード",
  "settings.passwordNone": "なし",
  "settings.maxPlayers": "最大人数（0 で無制限）",
  "settings.autosave": "自動保存の間隔（分）",
  "settings.admins": "管理者",
  "settings.adminsHint": "Factorio の名前をカンマ区切りで",
  "settings.verifyUsers": "factorio.com にログインしたプレイヤーのみ",
  "settings.verifyUsersHint": "ゲームを購入したプレイヤーです。アカウントの無いコピーで遊ぶときだけ切ってください。",
  "settings.pause": "誰もいない間は一時停止",
  "settings.nextStart": "変更は次にサーバーを起動したときに反映されます。",
  "settings.fixed": "バージョン（{version}）と Space Age（{spaceAge}）は、サーバーを作るときに決まります。",

  "prefs.title": "設定",
  "prefs.language": "言語",
  "prefs.key": "このブラウザの鍵",
  "prefs.keyHelp":
    "サーバーのアドレスは、このブラウザにある鍵のものです。ブラウザのデータを消しても残したいときや、別のブラウザで使いたいときは、鍵を書き出してください。",
  "prefs.exportKey": "鍵を書き出す",
  "prefs.importKey": "鍵を読み込む",
  "prefs.confirmImportKey": "これからこの鍵を使いますか？ 今の鍵のアドレスは、このブラウザでは使えなくなります。",
  "prefs.edge": "エッジ",
  "prefs.edgeHelp":
    "プレイヤーが通る中継です。このブラウザは {edge} を使っています。自分のエッジを使うときはそのアドレスを入れてください（wss://。このコンピューター上のものなら ws:// も可）。",
  "prefs.edgeUrl": "エッジのアドレス（空欄：このサイトのもの）",
  "prefs.playerHost": "プレイヤーが入力するホスト（空欄：エッジの名前）",
  "prefs.playerHostNone": "例：192.168.1.10",
  "prefs.edgeReload": "保存するとページを読み込み直します。このタブで動いているサーバーは止まります。",
  "prefs.edgeSave": "保存して再読み込み",
  "prefs.edgeReset": "このサイトのものに戻す",
  "prefs.about": "このサイトについて",
  "prefs.aboutText":
    "Buffer Chest は、このタブの中の小さな Linux マシン（Tidemark）で Factorio 公式のヘッドレスサーバーを動かします。Factorio は初回の起動で factorio.com から取得します。プレイヤーはエッジを通って接続し、エッジは中継するだけです。",
  "prefs.trademark": "Factorio は Wube Software の商標です。Buffer Chest は Wube Software とは関係ありません。",

  "common.cancel": "キャンセル",
  "common.save": "保存",
  "common.on": "あり",
  "common.off": "なし",

  "error.otherTab": "このサーバーは別のタブで開かれています。",
  "error.machine": "マシンが起動しませんでした。",
  "error.machineStopped": "マシンがエラーで止まりました。",
  "error.noAgent": "マシンが 10 分たっても起動しませんでした。",
  "error.notStarted": "サーバーが起動しませんでした。",
  "error.ended": "サーバーが終了しました。理由はコンソールに出ています。",
  "error.saveSlow": "保存が 5 分たっても終わりませんでした。",
  "error.import": "セーブを入れられませんでした。",

  "guide.title": "使い方",
  "guide.intro":
    "Buffer Chest は、このブラウザのタブで Factorio のサーバーを動かします。友だちは普通のサーバーと同じように Factorio から参加します。ここではその手順を説明します。",
  "guide.needsTitle": "必要なもの",
  "guide.needs1": "Chrome か Edge が入ったパソコン。動かすサーバー 1 つにつき、空きメモリが 5 GB ほど要ります。",
  "guide.needs2": "遊んでいる間、このタブを開いたままにすること。閉じるとサーバーは止まります（マップは保存されます）。",
  "guide.needs3": "プレイヤーは、サーバーと同じバージョンの Factorio（サーバーが Space Age ありなら Space Age も）。",
  "guide.step1Title": "1. サーバーを作る",
  "guide.step1":
    "「サーバー」で「新しいサーバー」を選びます。バージョン（ふつうは最新の安定版）、Space Age の有無、マップを決めると、すぐに起動します。",
  "guide.step2Title": "2. 稼働するまで待つ",
  "guide.step2":
    "初回は Factorio のダウンロードとマップの作成で 1〜2 分かかります（2 回目からは 30 秒ほど）。状態が「稼働中」になれば準備完了です。",
  "guide.step3Title": "3. アドレスを伝える",
  "guide.step3": "「アドレス」に表示されたアドレス（:34200 のようにポート番号で終わります）をコピーして、友だちに送ります。",
  "guide.step4Title": "4. Factorio から参加する",
  "guide.step4":
    "Factorio で「マルチプレイ」→「アドレスに接続」を開き、アドレスを貼り付けて接続します。自分のサーバーにも同じ方法で入れます。",
  "guide.saveTitle": "マップについて",
  "guide.save":
    "マップはこのブラウザに保存されます。サーバーの「マップ」タブから書き出すと、控えにしたりシングルプレイで遊んだりできます。手持ちのマップで遊ぶときも、同じタブでセーブを使ってください。",
  "guide.edgeTitle": "エッジ（プレイヤーが通る中継）",
  "guide.edge1":
    "プレイヤーはブラウザのタブに直接つなげないので、エッジという中継を通ります。画面の右上に、エッジにつながっているかが出ます。",
  "guide.edge2":
    "このサイトにエッジがない場合、ページは自分のパソコン上のエッジを探します。動かし方は README を見てください。そのあと「設定 → エッジ」の「プレイヤーが入力するホスト」に、そのパソコンのネットワーク上のアドレス（例：192.168.1.10）を入れます。",
  "guide.troubleTitle": "参加できないとき",
  "guide.trouble1": "サーバーが「稼働中」か、アドレスにポート番号まで入っているかを確かめてください。",
  "guide.trouble2": "プレイヤーの Factorio は、サーバーと同じバージョン（サーバー名の下に表示）で、同じ Mod が必要です。",
  "guide.trouble3": "Mod が合わないときは、参加時に Factorio が同期を勧めます。受け入れてから、もう一度参加してください。",
  "guide.trouble4":
    "「有効なアドレスではない」と言われるとき：アドレスが .localhost で終わっていて、Factorio が引けません。「設定 → エッジ」で「プレイヤーが入力するホスト」を入れてください（「エッジ」の項）。",
};

const dictionaries: Record<Lang, Record<Key, string>> = { en, ja };
const KEPT = "bufferchest-lang";

function initial(): Lang {
  const asked = new URLSearchParams(location.search).get("lang");
  if (asked === "en" || asked === "ja") return asked;
  const kept = localStorage.getItem(KEPT);
  if (kept === "en" || kept === "ja") return kept;
  return navigator.language.toLowerCase().startsWith("ja") ? "ja" : "en";
}

const [lang, setLangSignal] = createSignal<Lang>(initial());
document.documentElement.lang = lang();

export { lang };

export function setLang(l: Lang): void {
  localStorage.setItem(KEPT, l);
  document.documentElement.lang = l;
  setLangSignal(l);
}

/** The words for `key` in the page's language, with `{name}` replaced by `vars`' values. */
export function t(key: Key, vars: Record<string, string | number> = {}): string {
  const text = dictionaries[lang()][key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}

export const LANGS: { lang: Lang; label: string }[] = [
  { lang: "en", label: "English" },
  { lang: "ja", label: "日本語" },
];
