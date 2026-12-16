# Buffer Chest

**ブラウザのタブで動く Factorio サーバー。** ページでサーバーを作ると、友だちは Factorio の
「マルチプレイ → アドレスに接続」から、普通のサーバーと同じように参加できます。サーバーを借りる必要も、
ルーターのポートを開ける必要もありません。

[English README](README.md) ・ 試験中です。遅かったり、うまく動かなかったりすることがあります。

Wube Software とは関係ありません。Factorio は Wube Software のもので、Buffer Chest には含まれていません。
サーバーはそれぞれ、公式の headless サーバーを factorio.com から取得します（[第三者のソフトウェア](#第三者のソフトウェア)）。

## しくみ

```
友だちの Factorio  ⇄ UDP ⇄  エッジ（公開アドレスを持つ中継）  ⇄ WebSocket ⇄  あなたのブラウザのタブ
                              サーバーごとに UDP ポート 1 つ                  Linux マシン（Tidemark）
                                                                            └ Factorio の headless サーバー
```

- サーバーは Wube 公式の headless サーバーです。[Tidemark](https://github.com/tidemarksh/tidemark) の light machine
  （ページの中で WebAssembly として動く x86-64 Linux）の中で動きます。マップやファイルはブラウザの中に保存されます。
- プレイヤーはブラウザのタブに直接つなげないので、**エッジ**を通ります。エッジはサーバーごとに UDP ポートを割り当て、
  プレイヤーのパケットを 1 本の WebSocket でタブまで運びます。エッジは中継するだけで、残すのはサーバーの名前だけです。
- サイト自体（ページとディスクイメージ）は静的なファイルなので、GitHub Pages で公開できます。

## 使い方

1. Chrome か Edge でサイトを開きます（動かすサーバー 1 つにつき、空きメモリが 5 GB ほど要ります）。
2. **サーバー → 新しいサーバー** で、バージョン、Space Age の有無、マップを選びます。初回は Factorio のダウンロード
   （約 70 MB）とマップの作成で 1〜2 分ほどかかります。2 回目からは 30 秒ほどです。
3. 状態が **稼働中** になったら、**アドレス** をコピーして友だちに送ります。
4. Factorio で **マルチプレイ → アドレスに接続** を開き、貼り付けて接続します。

遊んでいる間はタブを開いたままにしてください。閉じるとサーバーは止まります（マップは保存されます）。
くわしくはページの「使い方」にあります。

### エッジ

ページがプレイヤーとつながるには、エッジが必要です。サイトがエッジを指定していればそれを使い（ビルド時の
`BUFFERCHEST_EDGE`）、なければ自分のパソコン上のエッジ（`ws://127.0.0.1:8787`）を使います。どちらも、
**設定 → エッジ** で、そのブラウザだけ変えられます。

自分のパソコンでエッジを動かすには、Linux が要ります。Windows なら **WSL**（Windows Subsystem for Linux：Windows の中で
Linux を動かす、Windows 標準の機能。PowerShell で `wsl --install` を実行すると入ります）を使います。WSL の中で：

```sh
(cd edge && cargo build --release)
edge/target/release/bufferchest-edge --http 0.0.0.0:8787 --ports 34200-34209 --allow-origin https://<サイトのオリジン>
```

このエッジが出すアドレス（`<名前>.bufferchest.localhost:<ポート>`）は、Factorio からは引けません。
**設定 → エッジ** の **プレイヤーが入力するホスト** に、ネットワーク上でのエッジのアドレス（WSL なら、WSL の中で
`hostname -I` を実行すると出る IP アドレス。パソコンを再起動すると変わることがあります）を入れてください。プレイヤーは `<そのアドレス>:<ポート>` に接続します。家の外のプレイヤーが入るには、
そのポート範囲（UDP）をルーターでエッジに転送する必要があります。

公開用のエッジは、公開 IP アドレスを持つマシンとドメインで動かします。`--https` を付けると `edge.<ドメイン>` の証明書を
Let's Encrypt から取得します。DNS には `edge.<ドメイン>` と `*.<ドメイン>` を、そのマシンに向けて登録します。
オプションの一覧は `bufferchest-edge --help` で見られます。

## GitHub Pages で自分のサイトとして公開する

`.github/workflows/pages.yml` が、`master` に push するたびにディスクイメージとページを作って公開します。

1. リポジトリの **Settings → Pages** で、**Source** を **GitHub Actions** にします。
2. 必要なら、**Settings → Secrets and variables → Actions → Variables** に `BUFFERCHEST_EDGE`（エッジ、`wss://…`）と
   `BUFFERCHEST_ISSUES`（問題の報告先。ページにリンクが出ます）を設定します。
3. `master` に push するか、ワークフローを手で動かします。サイトは `https://<ユーザー>.github.io/<リポジトリ>/` です。

GitHub Pages は独自のヘッダーを送れず、配信するものを圧縮します。そのためにワークフローとページが行っていること：

| 必要なこと | やり方 |
|---|---|
| クロスオリジン分離されたページ（マシンのスレッドがメモリを共有するため） | service worker（`web/public/coi-sw.js`）がヘッダーを付け、ページはそれを通して一度読み込み直す |
| ディスクイメージの部分読み込み（HTTP の Range） | Pages は Range も圧縮してしまい読めないので、イメージを 1 MiB ずつに分けても公開し（`web/scripts/image-parts.mjs`）、service worker が分けたファイルから答える |
| 公開し直しても同じイメージ | サーバーのディスクはイメージの上に作られるので、`image/` が変わったときだけ作り直し、それ以外は公開中のものを使う |
| `/<リポジトリ>/` の下での公開 | パスは Pages から受け取り（`BUFFERCHEST_BASE`）、`404.html` はページそのもの |

知っておくべき制限：Pages のサイトは 1 GB まで（このサイトは約 170 MB）、転送量の目安は月 100 GB（新しいサーバーは
イメージを数十 MB 読みます）。また、Pages は商用サービスには使えません。

## 開発

| ディレクトリ | 中身 |
|---|---|
| `image/` | サーバーのディスクイメージ：Debian 13 と、Factorio の headless サーバーを入れて動かすスクリプト |
| `edge/` | 中継（Rust）：タブとのトンネル（[docs/tunnel.md](docs/tunnel.md)）、サーバーの外への通信（Wisp、許可リスト）、ポートごとのプレイヤーの UDP |
| `web/` | ページ（Vite、Solid、Tidemark の SDK） |
| `e2e/` | 計測とテスト（Node.js、Playwright で動かす Chrome） |

```sh
sh image/build.sh                                        # image/out/bufferchest-x86_64.qcow2（Docker が必要）
(cd edge && cargo build --release)                       # エッジ（Linux か WSL）
(cd web && npm install && npm run dev)                   # ページ。エッジは ws://127.0.0.1:8787（VITE_BUFFERCHEST_EDGE）
(cd web && npm run check && npm run build)               # 型チェックと、web/dist へのビルド（BUFFERCHEST_BASE：公開パス）
```

テスト（先に `(cd e2e && npm install)`。ブラウザのテストは、WSL でビルドしたエッジと、インストール済みの Chrome を使います）：

```sh
node e2e/browser.mjs                                     # Chrome でページを動かす：作成、起動、参加、計測、停止、削除
SITE=pages node e2e/browser.mjs                          # 同じことを、GitHub Pages と同じように配信したビルド済みサイトで
HOLD=1 node e2e/browser.mjs                              # サーバーを動かしたままにする（Factorio から参加して確かめる）
node --experimental-wasm-jspi e2e/edge.mjs               # エッジの通しテスト（後ろは Node.js のサーバー）
node --experimental-wasm-jspi e2e/phase0.mjs             # Node.js でイメージを動かす：導入、マップ作成、計測
sh e2e/native-bench.sh 2.1.25                            # 同じ計測をこのパソコンで（Linux か WSL）
sh e2e/stress/make-save.sh && node --experimental-wasm-jspi e2e/stress-bench.mjs   # 大きな工場での計測
```

## 第三者のソフトウェア

Buffer Chest は Factorio を含みません。サーバーはそれぞれ、初回の起動時に Wube Software の公式 headless サーバーを
factorio.com から取得し、factorio.com の SHA-256 の一覧で確かめます。これは無料の headless サーバーを他のプレイヤーの
ために動かすことを認める [Factorio の利用規約](https://factorio.com/terms-of-service) に沿ったものです。
Factorio は Wube Software の商標です。Buffer Chest は Wube Software とは関係ありません。

サイトが公開しているディスクイメージ（`image/`、`image/Dockerfile` で作成）は、Debian 13（trixie）のパッケージで
できています。それぞれのパッケージには独自のライセンスがあり、多くは GNU GPL です。パッケージとバージョンは、
イメージを作った時点で `image/Dockerfile` が Debian から入れたものです。ソースコードは Debian のアーカイブ
（<https://sources.debian.org/>）にあり、Debian が公開したすべての版は <https://snapshot.debian.org/> にあります。
見つからないパッケージがあれば issue でお知らせください。提供します。

マシンの Linux カーネルは Tidemark のもの（`@tidemarksh/linux-x86_64`、GPL-2.0。ページが npm のパッケージから読み込みます）、
ページは Tidemark の SDK（`@tidemarksh/sdk`、MIT または Apache-2.0）を使っています。ソースは
<https://github.com/tidemarksh/tidemark> にあります。Buffer Chest は [Shulker](https://github.com/MuNeNiCK/shulker)
（ブラウザのタブで動く Minecraft サーバー。MIT または Apache-2.0、Copyright 2026 The Tidemark Authors）をもとにしています。

## ライセンス

MIT または Apache-2.0 のどちらか、好きなほうを選べます。
