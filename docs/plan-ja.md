# Buffer Chest 計画書（案）

Factorio のサーバーをブラウザのタブで動かすサービス。名前は Buffer Chest（2026-12-16 決定）。

状態：案（2026-12-16）。Phase 0 済み（2026-12-16、9 章）。参考：[MuNeNiCK/shulker](https://github.com/MuNeNiCK/shulker)（MIT / Apache-2.0）

## 1. 何を作るか

ブラウザのタブの中で Factorio の headless サーバーを動かし、普通の Factorio クライアントから
「マルチプレイ → アドレスに接続」でそのまま遊べるようにする Web アプリ。
ホストはブラウザだけ（ポート開放なし）、プレイヤーも何も入れない。

shulker と同じく、サーバーは Tidemark の light machine（x86-64 Linux を WebAssembly に変換して実行）の中で動き、
プレイヤーは公開 IP を持つ中継（edge）を通ってタブに届く。

## 2. shulker から何を引き継ぎ、何を変えるか

| 部品 | shulker | Factorio 版 |
|---|---|---|
| タブ ↔ edge のトンネル（WSS 1 本、OPEN/DATA/CREDIT/CLOSE、`docs/tunnel.md`） | あり | **そのまま使う** |
| 名前の台帳（Ed25519 の鍵で名前を持つ、90 日で回収） | あり | そのまま。名前に **UDP ポート** を 1 つ結び付ける |
| UDP をトンネルで運ぶ仕組み（kind 4：ゲストのポート＋長さ付きデータグラム、`web/src/datagrams.ts`） | NetherNet 用 | **そのまま使う**（Factorio の本線） |
| Wisp（ゲストから外への通信、DNS 許可リスト） | Mojang など | 許可リストを Factorio 用に差し替え |
| 上限（`limits.rs`）、Origin 制限、Web Locks | あり | そのまま |
| Java の振り分け（`java.rs`）、RakNet（`bedrock.rs`）、NetherNet（`nethernet.rs`）、DNS-01（`acme_dns.rs`）、ゲスト内の relay | あり | **捨てる** |
| ディスクイメージ | Debian 13 ＋ JRE 4 つ | Debian 13 最小 ＋ xz-utils。JRE なし（軽くなる） |
| 導入・起動スクリプト | `shulker-install/run/cmd` | `factorio-install/run/cmd` に書き直し |
| Web アプリ（Solid、xterm、ファイル、書き出し・取り込み、英日） | あり | 骨格を流用し、画面の中身を Factorio 用に |

おすすめ：**shulker を fork して不要部分を削る**（ライセンス上問題なし。LICENSE と著作権表示は残す）。
トンネル・台帳・Wisp・UDP の運搬という一番難しい部分が完成済みで、Factorio は UDP 1 本だけなので、
Minecraft 版より構成は単純になる。

## 3. 一番の違い：名前で振り分けられない

- Minecraft Java はハンドシェイクにホスト名が入り、Bedrock は ICE のユーザー名で見分けられた。
- Factorio の接続要求（UDP 34197）には、プレイヤーが入力したホスト名は入っていない（**確認済み**、2026-12-16：
  本物のクライアントで `localhost:34300` に接続し、最初の 4 つのデータグラムを取った。ConnectionRequest は 14 バイトで
  型・版・ビルド・要求 ID だけ。続く ConnectionRequestReplyConfirm はユーザー名、認証のトークン、Mod の一覧で、
  ホスト名もポートも無い）。DNS で全部の名前が edge に向く以上、ホスト名では振り分けられない。
- **方針：名前ごとに edge の UDP ポートを 1 つ割り当てる。** アドレスは `k3x9q2.<ドメイン>:34512` の形。
  - edge は割り当て範囲（例：34200〜35199）の UDP を待ち受け、着信ポート → 名前 → タブ、と引く。
  - クライアントの住所（IP:ポート）ごとにトンネルのストリーム（kind 4、ゲストの 34197 宛）を 1 本開く。
    Factorio は毎 tick 通信するので、30 秒無通信で解放（shulker の `IDLE` と同じ）で足りる。
  - ポートは名前と一緒に台帳に保存し、同じサーバーならずっと同じアドレス。
  - 名前の部分は飾り（振り分けには使わない）だが、ホストが見分けやすいので残す。
- タブが閉じているとき：Minecraft のように「オフライン」の文言は返せない（Factorio のプロトコルを edge が話す必要が
  あるため）。初版は落とすだけ（クライアントは接続失敗になる）。Web 側に「サーバーの状態」ページを用意して補う。

## 4. 全体の構成

```
プレイヤー（Factorio クライアント、UDP）
   │ DNS: *.<ドメイン> → edge
   ▼
edge（公開 IP）
   ├─ :80/tcp        Let's Encrypt HTTP-01（edge 自身の証明書）
   ├─ :443/tcp       /v1/host（タブとのトンネル）、/v1/wisp（ゲストの外への通信）
   └─ :34200-35199/udp  名前ごとのポート → kind 4 のストリームでタブへ
   ▲ WSS
ホストのタブ（Web アプリ）
   └─ サーバーごとに light machine。プレイヤーのデータグラムは port(34197).udp() へ
```

DNS は 2 件（Web アプリ、`*.<ドメイン>` → edge）。Bedrock の HTTPS が無いので DNS-01 と NS 委任は不要。

## 5. ゲストの中

- 導入（`bufferchest-install`）：`https://factorio.com/get-download/<版>/headless/linux64` から tar.xz を取り、
  公式の sha256 と照合して `/var/cache` に置く。イメージには入れない（再配布しない）。
- 初回：`--create` でセーブを作る（map-gen-settings / map-settings はページから）。
- 起動（`bufferchest-run`）：`--start-server <save> --server-settings <json> --port 34197`。標準入力を FIFO にして
  ページのコンソールとつなぐ（shulker と同じ方式）。出力は hvc0 へ。
- 停止（`bufferchest-cmd --stop`）：`/quit` を送り、終わるまで待つ。`/quit` は自分でマップを保存してから終わる
  （確認済み。止まるまで 1.4〜2.8 秒）。
- Space Age：headless に同梱（`data/space-age` ほか）。2.1 の拡張の Mod は `elevated-rails` `recycler` `quality`
  `space-age` の 4 つで、作成時の選択で `mods/mod-list.json` の 4 つをまとめて入・切する。クライアントと揃っていないと
  参加できない（クライアントが同期を求める）。
- Wisp の許可リスト（初版）：`factorio.com`、`dl.factorio.com`（本体）、`auth.factorio.com`（サーバーが起動時に
  `generate-server-padlock-2` を取り、参加者のユーザー検証にも使う。Node.js の直の通信でも、edge の Wisp 経由でも
  検証が通った（10 章）、`mods.factorio.com`（Mod を入れる段で）。
- プレイヤーの IP：PROXY protocol は無い。全員がゲートウェイから来たように見える。Factorio の BAN は名前単位なので
  実害は小さい。`port(n).udp()` の 1 本ごとにゲートウェイの別のポートから届く（確認済み：2 本の流れが
  10.0.2.1:49152 と :49153 になった）ので、Factorio は 1 人ずつ見分けられる。

## 6. 最大のリスク：速度

- Tidemark は x86-64-v2（SSE4.2 まで、AVX なし）を WebAssembly に変換して動かす。公式の測定では、
  ネイティブ（KVM）の 3〜10 倍遅い。
- Minecraft は「遅いが遊べる」だったが、Factorio は全員が同じシミュレーションを同時に進める（lockstep）ので、
  **サーバーが 60 UPS を保てないと全員のゲームが遅くなる**。
- 測り方：`factorio --benchmark <save> --benchmark-ticks N` で 1 tick の平均 ms（クライアント不要）。
  16.7 ms 未満なら 60 UPS。
- **結果（9 章）：組立機 3600 台・インサーター 7200 本の工場で 10〜11 ms、ネイティブの約 7 倍。** 60 UPS は保てるが、
  余裕は 1.5 倍ほど。これより大きな工場は 60 UPS を割る見込み。CPU を 4 から 8 に増やしても速くならない。
  ときどき 75〜300 ms の引っかかり（初めて通るコードの変換）がある。

## 7. 作る順番

### Phase 0：実現性の検証（ここで続けるか決める）

1. Debian 最小イメージに Factorio headless を入れ、Node.js の Tidemark SDK の light machine で起動できるか
   （CPU 命令、glibc、メモリ）。
2. 計測：導入時間、マップ生成時間、起動時間、メモリ、`--benchmark` の ms/tick（新しいマップ、
   中規模のセーブの 2 種類、CPU 2/4/8 個）。
3. 通信：`port(34197).udp()` に接続要求を送って返事が来るか。複数の流れが別の送信元ポートになるか。
4. 本物のクライアントの接続要求をキャプチャして、ホスト名が入っていないかを確認（3 章の前提）。
5. auth.factorio.com を Wisp で通せばユーザー検証（`require_user_verification`）が通るか。

続ける条件の例：新しいマップで 1 tick 平均 10 ms 以下（4 CPU）。満たさなければ、「小さな協力プレイ向け」と
割り切るか、方式を見直す。

### Phase 1：イメージと起動（Node.js）

- `image/`：Phase 0 で作った（`image/Dockerfile`、`bufferchest-install/run/cmd`、`bufferchest.service`）。
- `e2e/server.mjs`：Node.js でサーバーを建て、取った ConnectionRequest（9.3）を送って返事が来るまで。
  版とビルドが入るので、版ごとに作り直す。

### Phase 2：edge

（済。結果は 10 章）

- fork から `java.rs` `bedrock.rs` `nethernet.rs` `acme_dns.rs` を外す。
- `players.rs`（新規）：ポート範囲の UDP 待ち受け、着信ポート → 名前、クライアントの住所ごとに kind 1 の
  ストリーム。台帳に名前ごとのポートを追加（NAMES の返事にポートを載せる。`docs/tunnel.md`）。
- Wisp の許可リストを差し替え。
- 手元に edge を立て、e2e で「edge → タブ → ゲスト」を通す。その後、本物のクライアントで参加。

### Phase 3：Web アプリ

（済。結果は 11 章）

- 作成：版（stable / experimental / 指定）、Space Age の有無、マップ設定（シード、プリセット）、サーバー設定
  （名前、パスワード、人数、自動保存の間隔）。
- サーバーの画面：起動・停止、アドレス（ポート込み）のコピー、コンソール、プレイヤー、設定、
  セーブの書き出し・取り込み（.zip）、ファイル、削除。
- チュートリアル（「マルチプレイ → アドレスに接続」に貼る）、英語と日本語。

### Phase 4：公開

- edge を公開 IP のマシンへ（UDP のポート範囲を開ける）、DNS 2 件、Web アプリとイメージの置き場。

### Phase 5：あとで

- Mod：zip の取り込み（ファイル画面）を先に。Mod ポータルからの取得はユーザーのトークンが要るので後で。
- Factorio の公開ゲーム一覧（マッチメイキング）への掲載：NAT の確認が edge のポートと合わないため、別途調査。
- タブが閉じているときの応答（Factorio の拒否パケットを edge が返す）。

## 8. 決めてほしいこと

| 項目 | 選択肢 | おすすめ |
|---|---|---|
| 名前 | — | **Buffer Chest に決定（2026-12-16）**。ドメインは未定。「Factorio」は名前やドメインに使わない（Wube の商標）。説明に「for Factorio」はよい |
| edge の置き場所 | 自宅サーバー / VPS | UDP のポート範囲を開けられる公開 IP が必要 |
| リポジトリ | shulker を fork / 新規 | fork して削る |
| 初版の範囲 | Space Age、Mod | Space Age の有無は作成時の選択に入れる（headless に同梱、確認済み）。Mod は Phase 5 |
| 利用規約 | — | Wube の headless サーバーの扱い（第三者がホストするサービス）を公開前に確認 |

## 9. Phase 0 の結果（2026-12-16）

条件：この PC（Intel Core i9-12900、24 スレッド、64 GiB、Windows 11）、Node.js 24.18（`--experimental-wasm-jspi`）、
Tidemark SDK 0.1.1 の `x86_64-light`、CPU 4 個、4 GiB。Factorio 2.1.25（build 88022）headless。
比較のネイティブは同じ PC の WSL2（Ubuntu 24.04）。スクリプト：`e2e/phase0.mjs`、`e2e/stress-bench.mjs`、
`e2e/native-bench.sh`、`e2e/stress/`。

### 9.1 動くか、どれだけかかるか

| 項目 | 秒 |
|---|---|
| ゲストのエージェントが答えるまで | 8.4 |
| Factorio の導入（factorio.com から 2.1.25 を取得、sha256 照合、展開） | 16 |
| マップ生成（`--create`、Space Age なし / あり） | 13〜15 / 23 |
| サーバーの起動（InGame まで） | 6.5〜13 |
| 停止（`/quit`、保存込み） | 1.4〜2.8 |
| イメージの大きさ | 85 MB（qcow2、zstd） |

- Tidemark の CPU（x86-64-v2）で Factorio はそのまま動く。AVX は要らない。
- Node.js 24 では JSPI がフラグの後ろにあり、`--experimental-wasm-jspi` が無いと light machine が起動しない
  （`jspi.Suspending is not a constructor`）。ブラウザ（Chrome 137 以降）は不要。
- ゲストの時計はホストと一致（10 秒で差 0.02 秒以下）。`--benchmark` の数字はホストから測った時間と合う。

### 9.2 速度（`--benchmark`、1 tick の平均 ms。16.7 ms 未満なら 60 UPS）

| セーブ | Tidemark（4 CPU） | ネイティブ（WSL2） | 比 |
|---|---|---|---|
| 新しいマップ（600 tick） | 0.90〜1.06 | 0.77〜0.79 | ほぼ同じ |
| 利用者のセーブ 2.5 MB（2021 年、600 tick） | 1.15 | 0.79〜0.81 | 1.4 倍 |
| 利用者のセーブ 4.8 MB（2021 年、600 tick / 6000 tick 2 回目以降） | 1.93 / 0.67〜0.81 | 0.83〜0.93 | ほぼ同じ |
| **合成工場（組立機 3600、高速インサーター 7200、電柱 3600、6000 tick）** | **10.2〜11.1**（最大 75〜300） | **1.49〜1.54**（最大 15） | **約 7 倍** |
| 同じ、Tidemark 8 CPU | 10.8〜11.4 | — | 増やしても速くならない |

- 小さな工場は、Factorio が 1 tick ごとに払う一定の手間（約 0.5〜0.8 ms）が大半で、差が出ない。
- 工場が大きくなると約 7 倍。60 UPS の上限まで余裕は約 1.5 倍で、合成工場の 1.5 倍ほどの規模で 60 UPS を割る見込み。
- 最大値の山（初回 300 ms、3 回目でも 75 ms）は、初めて通るコードを WebAssembly に変換する時間と思われる。
  遊んでいると一瞬止まって見える可能性がある。
- **未測定：ブラウザでの速度。** Shulker ではブラウザの方が遅かった。Phase 3 で同じセーブを測る。

### 9.3 通信（本物のクライアントで参加できた）

- 利用者の Factorio 2.1.25（Steam、Space Age）から `localhost:34300` → Node.js の橋渡し → `port(34197).udp()` →
  ゲストのサーバーで参加、移動、退出できた（ユーザー検証あり。サーバーは Node.js の直の通信で auth.factorio.com へ）。
- クライアントは 2 つの流れを使った。1 本目は検証なしで試して `UserVerificationMissing` で断られ、2 本目で参加。
  edge でもクライアントの住所ごとに別のストリームにすれば同じように動く。
- データグラムの最大：クライアント → サーバー 188 バイト、サーバー → クライアント 508 バイト（マップの送信を含む）。
  Tidemark の上限 1472 バイトに収まる。
- 接続要求にホスト名は無い（3 章）。ConnectionRequest（14 バイト）：
  `02 00 00 02 01 19 d6 57 01 00` ＋要求 ID 4 バイト（型 2、版 2.1.25、ビルド 88022）。

### 9.4 判断

続けてよいと考える。序盤〜中盤の協力プレイ（数人、組立機が数千台まで）なら 60 UPS を保てる。大きな工場は
向かないことを、サービスの説明とサーバーの画面（UPS の表示）で伝える。ブラウザでの速度は Phase 3 で確かめる。

## 10. Phase 2 の結果（2026-12-16）

edge（`edge/`、Rust）を作り、手元の WSL で動かして `e2e/edge.mjs` で確かめた。タブの代わりは Node.js
（`web/src/tunnel.ts` `datagrams.ts` `carry.ts` をそのまま使う）、ゲストは Tidemark の light machine。

### 10.1 自動の確認（`e2e/edge.mjs`）

- `cargo test` 14 件が通り、clippy の警告なし。
- ゲストの外への通信は edge の Wisp だけ（`net.relay`）。`factorio.com` は 200、`example.com` は拒否。
- Factorio の取得・展開・起動が Wisp 経由で 60 秒。起動時に auth.factorio.com から padlock を取れた。
- トンネルで新しい名前を 1 つ取ると、ポートが割り当てられる（例：`7ncve5` → 34200）。
- そのポートに ConnectionRequest を送ると、edge → トンネル → `port(34197).udp()` を通ってサーバーが答えた（26 バイト）。
- 名前を手放すと答えが無くなり、取り直すと同じポートのまま答えが戻った。
- 名前の無いポートには答えない。

### 10.2 本物のクライアント

- 利用者の Factorio 2.1.25（Space Age）から `<WSL の IP>:34200`（WSL の edge）で参加できた。
  本番なら `7ncve5.<ドメイン>:34200` と打つ。
- 前回と同じく 2 つの流れを使った。1 本目は `UserVerificationMissing` で断られ、2 本目で参加
  （コンソールに `[JOIN] <名前> joined the game`）。ユーザー検証は Wisp 経由の auth.factorio.com で通った。
- edge はクライアントの住所ごとに別のストリームにし、ゲスト側ではゲートウェイの別のポート（10.0.2.1:49154 など）
  から届くので、Factorio は 1 人ずつ見分けられる。

### 10.3 残った小さな問題

- `HOLD=1` のテストを Ctrl+C で止めようとしたが、終わらなかった（後片付けの `systemctl stop` で止まったか、
  Ctrl+C が node に届いていない）。タブを閉じて終えた。Phase 3 で止め方を見直す。
- 同じ人が続けて入る、複数人で入る、30 秒の無通信で流れが切れたあと入り直す、は未確認。Phase 3 の e2e に入れる。

## 11. Phase 3 の結果（2026-12-16）

Web アプリ（`web/`、Vite + Solid 2、Shulker と同じ版の依存）を作り、`e2e/browser.mjs`（Playwright で手元の Chrome
157 を動かす。edge は WSL、dev サーバーは Windows）で確かめた。

### 11.1 作ったもの

- 作成：版（最新の安定版／実験版／番号で指定）、Space Age の有無、マップのプリセット（9 種）とシード、
  サーバー設定（パスワード、最大人数、自動保存の間隔、管理者、ユーザー検証、誰もいないときの一時停止）。
- サーバーの画面：起動・停止、アドレスとコピー、参加中のプレイヤー（コンソールの `[JOIN]` `[LEAVE]` から）、
  コンソールとコマンド入力、マップの書き出し（`/server-save` のあと `saves/world.zip`）と手持ちのセーブへの置き換え、
  ファイル（Mod などの追加・ダウンロード・削除）、設定、削除。
- 使い方のページと設定のページ（言語、鍵の書き出し・読み込み）。英語と日本語。
- 見た目は独自のもの（Minecraft 風の絵柄は引き継がない。Factorio の絵柄も使わない）。
- イメージ：`BUFFERCHEST_PRESET` と `BUFFERCHEST_SEED`（マップを作るときの `--preset` と `--map-gen-seed`）、
  `server-adminlist.json` を受け取るようにした。
- 公開サーバー一覧への掲載は外した。一覧にはゲストのポート（34197）が載り、名前ごとの edge のポートにならないため。
- factorio.com の版の一覧はページから読めない（CORS なし）ので、版は「最新の安定版／実験版／番号」から選ぶ。
- 開発時は、プレイヤーが打つホストを `VITE_BUFFERCHEST_PLAYER_HOST`（WSL の IP）で差し替える。

### 11.2 ブラウザでの結果（Chrome、4 CPU、4 GiB）

| 項目 | 結果 |
|---|---|
| 最初の起動（マシン、Factorio の取得、マップの作成、起動） | 60.6 秒（2 回目の試行では 64.7 秒） |
| サーバーだけ起動し直す（マシンは動いたまま） | 12.1 秒 |
| マシンが止まった状態から起動 | 23.2 秒 |
| 停止（マップを保存してマシンの電源を切る） | 3 秒。停止中はアドレスに応答なし |
| 起動し直したあとのアドレス | 同じアドレス（同じポート）で応答あり |
| `--benchmark` 新しいマップ（3000 tick） | 平均 0.35 ms |
| `--benchmark` ストレス用セーブ（組立機 3600 台、3000 tick） | 平均 11.0 ms（約 90 UPS）、最大 89〜341 ms |
| マップの書き出し | ボタンから .zip をダウンロードできた |

- ストレス用セーブは Node.js（10.2〜11.1 ms）とほぼ同じ。ブラウザだから遅くなることはなかった。
- 新しいマップは Node.js（0.9 ms 前後）より速く出たが、tick 数が違う（今回 3000、前回 600）ので単純には比べられない。

### 11.3 本物のクライアント

- 利用者の Factorio 2.1.25（Space Age）から、Web アプリが表示したアドレス（`<WSL の IP>:34200`）で参加できた。
  タブ → edge のトンネル → `port(34197).udp()` の経路で、ユーザー検証もあり。

### 11.4 残っていること

- Phase 2 の 10.3 で挙げた、同じ人が続けて入る、複数人で入る、30 秒の無通信で流れが切れたあと入り直す、は未確認。
- `HOLD=1` のテストは Ctrl+C で終わらない（Phase 2 と同じ）。タブを閉じれば、edge、dev サーバー、Chrome まで
  残らず終わることは確かめた。
- 公開（Phase 4）までに：本番の edge とイメージの置き場、OG 画像や検索向けの head、問題の報告先（`VITE_BUFFERCHEST_ISSUES`。
  未設定ならリンクを出さない）。
