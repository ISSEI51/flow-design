# 図版・掲載画像の来歴確認（2026-12-04）

対象は `bd22f2f24dc36697e650668e8517335c1fb0d822` を比較基点とする固定候補 `6dcd2de1015b91ecec9aa8a1012a07d755032566` の図版・掲載画像。制作元の追加資料は受け取っていない。Git の著者欄と生成器から確認できる制作経路、画面に表示する第三者素材を区別して記録する。Git の著者欄だけで著作権の帰属や第三者素材の不使用を法的に確定したとは扱わない。

| 対象パス | 制作経路と照合結果 | 判断・対応 |
| --- | --- | --- |
| `docs/diagrams/*.drawio` 134 件と対応する `*-light.svg` / `*-dark.svg` 268 件 | `scripts/diagrams/build.sh` が列挙する `gen*.py` 18 本を隔離ディレクトリで実行し、134 件すべての `.drawio` が現行ファイルとバイト一致した。初期の `journey.drawio` は `edd2f03` で収録され、後続の図も各実装・資料のコミットと同時に収録されている。SVG 268 件を XML として解析した結果、外部画像、埋込画像、スクリプト、Web フォントの参照は 0 件。表示要素はテキストと SVG の基本図形。 | 図の直接の制作元はリポジトリ内の生成器と確認できた。第三者の画像・フォント素材による差し替え対象は検出されなかった。図の内容や生成器の権利について追加の制作資料はなく、Git とコード検査を超える権利保証はしない。 |
| `site/public/diagrams/journey-{light,dark}.svg` | 2 件とも `docs/diagrams/` の同名 SVG とバイト一致。公開コピーの導入は `45cd64f`。 | 上段の図と同一。Home の `<img>` の代替テキストと日英表示は維持。 |
| `docs/web/registry-gallery/information-architecture.drawio` と `information-architecture-{light,dark}.svg` | `.drawio` は `da3e20c` で描画スクリプトと同時収録され、現行正本は当該コミットと SHA-256 が一致する。隔離ディレクトリで `scripts/diagrams/render-registry-gallery.mjs` を実行し、両 SVG が現行ファイルとバイト一致した。正本は外部画像・埋込画像を含まない。各 SVG の 6 個の埋込 PNG は draw.io が正本のテキストを表示するために生成したフォールバック画像で、外部から取り込んだ画像ではない。SVG の draw.io ヘルプへのリンクは素材の取得先ではない。 | 正本と出力の制作経路を確認。これらは Pages の配布画像ではない。別作者の素材を示す参照は検出されなかった。 |
| `site/public/gallery-images/*.jpg` 41 件 | 日本語 21 件・英語 20 件。39 件は固定 `71dee1f` のローカル managed Preview / fixture の撮影を `180787f` で採用したバイトのまま。`pages-record-detail{,-en}.jpg` の 2 件だけは固定 `039f34e` の各 locale 1 件の限定再撮影に置換し、下記に原証拠と SHA-256 を記録する。旧撮影は 2 回計 492 要求、外部通信・旧 Avatar 要求 0 件。英語 Reference App カードは JPEG ではなく Home 英語デスクトップ PNG を参照する。初収録の旧日本語 21 件 (`02f0d73`) の stdout・通信記録・撮影時 HEAD は残っていない。 | 現行 41 件のうち 39 件は旧採用版とバイト一致し、2 件は新しい限定撮影とバイト一致。新撮影は対象 2 画面の表示と通信だけを裏づけ、旧 39 件や旧取得・権利の未確認を解消しない。第三者の表示要素は下段の Lucide アイコンとブラウザのフォント表示の範囲で確認した。 |
| `site/public/images/flow-business-dashboard{,-mobile}.png` 日本語 2 件 | 固定 `ae363e5` の standalone Preview からの隔離再撮影と現行 2 件がバイト一致。デスクトップ 1440×900、モバイル 390×1200。 | 現行画像を維持。 |
| `site/public/images/flow-business-dashboard-en{,-mobile}.png` 英語 2 件 | 固定 `ae363e5dfbc6e2f5a1dc1f5da037a2d54a3a5b6e` からの隔離再撮影を採用。デスクトップ 1440×901、SHA-256 `760954b5c82859905f7aa30092070bcfb5e137c88edd026680cf14438b31e165`。モバイル 390×1201、SHA-256 `e4cd5d7b1c774267917a103ac8367c0e9543522623d9b0cfcfa096fbe998ac35`。撮影の manifest と network log のハッシュ・件数および4画像のハッシュを再照合した結果は次節に記録。旧英語 2 件は `8c5833d` で初収録され、[Website 制作記録](website-verification.md#source-images-and-visual-review)は統合 HEAD `63016ba` の英語 Gallery managed preview でのログイン、画面、幅、キャプチャ方法を具体的に記す。ただし旧版の通信ログと撮影 manifest は残っていない。 | 旧英語 PNG は再撮影バイトに差し替えた。Home と Gallery の参照パスは維持し、Home の英語デスクトップの画像高さ属性を実寸の 901 に合わせた。旧版の直接取得については制作記録と Git 収録を根拠とし、全通信の証跡があるとは主張しない。 |
| `preview/public/avatars/{landscape,portrait}.png` | 現行2件は、外部画像・フォントを読まない `preview/scripts/generate-demo-avatars.mjs` で作った幾何学的 fixture。詳細は `preview/AVATAR_ASSETS.md`。旧 `c58b4af` の2件は背景色と楕円2個の描画でバイト単位まで再現した。 | 再現は旧 PNG の画素構成を説明するが、当時の実際の制作・取得操作や権利者の許諾を証明しない。旧素材は候補から置換済みで、公開 Git 祖先の旧バイトは残る。Home と Gallery の再撮影では旧 Avatar を要求していない。 |

## 再撮影の原証拠と現行ファイル

2026-12-04 に保存済みの先行3実行の `manifest.json`、`network.jsonl`、各 manifest が SHA-256 を指定する `stdout.log`・`network.jsonl`・`vite.log`・`build.log`・`build-files.json` の5件、撮影画像45件を読み直した。5件のログは各実行で manifest の SHA-256 と全件一致した。撮影画像45件は当時の採用パスと一致したが、現在の2件の顧客詳細 JPEG は後述する別 run のバイトに置換済みである。生ログ、資格情報、旧画像はこのリポジトリに収録しない。次のハッシュと件数は、保存済み原証拠が利用できなくなった場合にも、この文書から固定・検査範囲・判定を区別するための要約であり、原証拠の代替ではない。

| 用途・run ID | 固定 HEAD | manifest SHA-256 | network.jsonl SHA-256 | 画像・通信の判定 |
| --- | --- | --- | --- | --- |
| Home `2026-12-03T14-47-18-898Z-6bdc0257` | `ae363e5dfbc6e2f5a1dc1f5da037a2d54a3a5b6e` | `48be436c5d9c9785ea3ba2ebb6129f523af909149ecae6f4d6b6e241e0ddeaed` | `4fae9163e299c3dbd6a72d146c265b79f21774db13353b7b87189f7cc497ad57` | 日英4 PNG。要求12・応答12、すべて loopback の HTTP 200。失敗・外部通信・旧 Avatar 要求は各0。build digest `187cd67424cc5454e893e4a297cd6f7d123afc9475db9cee8bf177dcece59d48`（5ファイル）。 |
| Gallery 日本語 `2026-12-03T12-27-31-198Z-ja-74b48341` | `71dee1f9584ddd6162b05063823040bef2a69bf4` | `0b986f58b92b82c8e0b923b3eb857910e8a656598586647fae1aac1db7b3b3ad` | `2e3247c7098873b601aebc82c2e06e5962455d84cbb91b561e438834063f2406` | 日本語21 JPEG。要求252・応答252、HTTP 200 が252。失敗・遮断・WebSocket・ページエラー各0。 |
| Gallery 英語 `2026-12-03T12-28-09-150Z-en-a49856f7` | 同上 | `d648bb8457230744167976b13bd21b3be3f6f5844d2dd7aee8e2c5c9297275ed` | `dbb255bf9aca0b5b347bdec5837bacd95e6134eb319b56a0266e88c9e995c09c` | 英語20 JPEG。要求240・応答240、HTTP 200 が240。失敗・遮断・WebSocket・ページエラー各0。 |

Gallery 2実行は同じ build digest `08cffb9efeaffdbceb3f72bed7b9abaaf1ae3e163c031f364d1a4db7425e881e`（573ファイル）で、要求計492件・応答計492件。`validation.json` の SHA-256 は `deec467073d6e772dce660af56a142d0dc4200e5b0b68458b32c4564fc09a7d6` で、固定 HEAD、採用41 JPEG、英語の掲載枠21件、画像ハッシュの重複0件を記録する。先行41 JPEG は採用コミット `180787fa5975eb2a7a93724fc29a7f31eada508b` の blob と当時全件一致した。パス昇順の `パス<TAB>SHA-256<LF>` を連結した当時の41件 SHA-256 は `12194ac38191431efdc2ed8b50580ece0e8fcda1276e61817da265e313f5971c`。現行 tree は後述の2件置換により別 digest となり、残り39件が当該コミットとバイト一致する。Gallery の英語 Flow Business 枠は、撮影時の旧 Home 英語デスクトップ PNG を参照したため、この41 JPEGには含まれない。現行掲載枠は置換後の Home 英語 PNG を参照する。

Home の4 PNGは、上表の run の撮影画像と現行パスでそれぞれバイト一致した。日本語デスクトップは 1440×900、SHA-256 `8e4c3d80a606e4c02725d3314bf44a38fe44a02903ffb73e4c932b93355fc96c`、日本語モバイルは 390×1200、SHA-256 `426eba5b7334718b43df4be177e8485d4736fdfaf7793258984a04322be1e654`。英語2件の寸法と SHA-256 は上表の対象行に記載した。manifest の画面記録は日英とも Strategic Dashboard、固定 fixture の MRR `97430000`、サインイン済みの閲覧権限、先頭スクロール位置を示す。manifest の権利レビューは `separate human review required` のままであり、技術的な撮影成功は公開許諾を意味しない。

## 顧客詳細 2 JPEG の限定再撮影と現行 tree

現行 `pages-record-detail.jpg` と `pages-record-detail-en.jpg` は、固定 `039f34e631576070be811a3664d14d0820a79f91` の clean tree から Node 26.14.0 で撮影した原 JPEG のバイトを、それぞれ同じ掲載パスに置換した。採用元 `05ec50aabfa984a15d8454565c08bc8f739ef440` と撮影 HEAD の差は `preview/tests/system-account-notifications.spec.ts` の通知センター検品 8 行だけで、fixture・Gallery・撮影器・掲載画像に差はない。両撮影の build HEAD は撮影 HEAD と一致し、ビルドと配信の digest は `66b9695ea639ad7967105ad8ce093ac18ef7632d20f9eee9233d47b0fe9f2421`（593 ファイル）で一致した。

| 現行掲載パス | locale / 原 run ID | manifest SHA-256 / network SHA-256 | 現行画像 SHA-256 / 寸法 | 置換前 SHA-256 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-record-detail.jpg` | ja / `2026-12-04T17-02-20-646Z-ja-90119a7a` | `beec6caa714e52dc33f91d80bf5071e75e76ba7eef332ad76eb0ba2e737b1eda` / `9a657af8bc2757aee525cd665f88fcfcdd1fd6c5720670cbd04d575710ac5233` | `6736f948dfc5550e78f4873912c38db4b5fc379fe3569ba59834073b29b0be4a` / 1440×761 | `ccd535448afd97164db6e16ee4f8a290b9f8bb5e18afca8d8c337425e230871c` |
| `site/public/gallery-images/pages-record-detail-en.jpg` | en / `2026-12-04T17-02-33-840Z-en-00da728d` | `b02d0d1d825d16578d56e9be956f28fa4691612a8397272cb53f07106f56be52` / `78654d47f863c7d794a6adea0769487b0a4a3acff8701bf4bbf6f6960ac874b5` | `605d9e1afd3ebae9485eac42802f00cb51ee15f1373d7eccbee9fcb2ed02f149` / 1440×761 | `529e2f8e3b515bd26c14ae977ceb5072bd98ab58714623db6d7256a1b464547e` |

両 manifest は success、選択 target `pages-record-detail` 各 1 件、build exit 0。各 run の stdout・network・vite・buildLog・buildFiles の 5 証拠ファイルと manifest 記載 SHA-256 は一致した。各 network は 12 GET と対応する HTTP 200 応答 12 件で、外部 origin、HTTP 失敗、遮断、旧 Avatar 要求は各 0 件。**外側の Gallery 詳細ページは撮影時に置換前のローカル掲載 JPEG を 1 件読み込んでいる**。保存した新 JPEG の撮影対象は managed preview の iframe であり、目視した画面に旧 JPEG は含まれない。「旧 JPEG の要求が 0 件」とは記録しない。限定 DOM 検品は両 locale の fixture 顧客 `cus_0002`（富士見印刷株式会社）の電話が空文字で、日本語画面の「未登録」、英語画面の「Not registered」、旧番号 `03-5550-1074` が本文にないことを確認した。これは全 Gallery や正式全件の検品結果ではない。

現行 tree の 41 JPEG は、パス昇順の `パス<TAB>SHA-256<LF>` を連結した SHA-256 が `c3bdc7ce781b5b4c47e38f5c20022f518af6c56e9bf336b97393b54a1618aaff`。他 39 JPEG は `05ec50a` の各 blob とバイト一致し、同形式の 39 件 digest は `6ef0b9958b92ee7d395c371c43f489cd4d7f1118fd6d4ce15cd2d9e26372bf87`。先行 run は許可外のローカル port 5397 で Preview 接続が拒否され、画像を生成していない。許可 port 5200 の上記 2 run のみを採用した。初回 DOM 検査器は読み込み途中の見出しを比較して失敗し、完成を待つ外部検査器に修正して再実行した。失敗ログ、旧 2 JPEG、原 manifest・network は私用証拠に保持し、リポジトリには収録しない。旧撮影の制作記録と Git 祖先に残る旧バイトは本置換後も別の来歴である。

## 画面に表示する第三者素材

- アイコン: サイト・Preview・Registry の画像関連実装の icon import は `lucide-react`。`package-lock.json` の固定版 1.80.0 は ISC と宣言する。[同版の公式 LICENSE](https://github.com/lucide-icons/lucide/blob/1.80.0/LICENSE)は Lucide Icons and Contributors の ISC に加え、列挙された Feather 由来アイコン向けの MIT と `Copyright (c) 2013-present Cole Bemis` を含む。公式 LICENSE と `node_modules/lucide-react/LICENSE` はバイト一致し、SHA-256 は `b495047bd93a9b06913511076f504daba17d5bbeb3e0650f3bb53a4220329c57`。`site/dist/THIRD_PARTY_NOTICES.txt` の `lucide-react@1.80.0 (ISC)` 節はインストール済み LICENSE の全文を改変せず含み、両著作権表記と ISC・MIT の許諾文を保持する。`site/scripts/verify-runtime-notices.mjs` も通過した。アイコンは npm 依存から描画され、プロジェクト固有の SVG ファイルとしてコピーされていない。
- フォント: `site/src/style.css` の `Inter, ui-sans-serif, system-ui, ...` と画面側 CSS は閲覧環境のフォントを選択する。`site/public/` と `preview/public/` にフォントファイルはなく、CSS に外部フォント URL もない。スクリーンショットには撮影環境が描画した文字のピクセルが含まれるが、フォントプログラムは配布しない。どのローカルフォントが各文字に使われたかまでは撮影記録から確定できない。
- 画像: 現行 Home / Gallery の撮影は Preview と固定 fixture のローカル配信に限定され、旧 Avatar と外部画像の要求を遮断した。サイト公開用のラスター画像は上表の 45 件だけ。第三者の画像ファイルを画面へ読み込んだ記録はない。

## 資料に掲載する CLI インストール検品画像

サイトの `site/public/` とは別に、`docs/web/registry-gallery/evidence/` の次の4 PNGが Git に追跡されている。`candidate-*-25fc2dd.png` の2件は以前の固定候補の証跡を保持し、`{vite,next}-install.png` の2件は旧画像の参照パスを維持して固定 `65ac9aa` から再撮影した画像に置換した。4件の現在の表示内容と寸法を目視確認し、後者2件は下記の隔離実行の撮影元とバイト一致した。旧画像の取得元は [Registry 配布記録](distribution.md#verification-evidence-and-limits)の当時の観測に限り、旧画像の通信証跡が新たに得られたとは扱わない。

| 対象 | 導入・確認できる撮影元 | 寸法・SHA-256 |
| --- | --- | --- |
| [candidate-vite-25fc2dd.png](evidence/candidate-vite-25fc2dd.png) | `67e103d` で収録。固定 `25fc2dd71a1e5475fc5ec684fb4a12765f7d80bb` と Registry `91e3491e948b00212776e270e9fbb113a78093c7` を用いたローカル Vite インストール検品。保存済み `run-verdict.json` の exit 0 と撮影元 `vite-browser.png` とのバイト一致を確認。表示は Button の操作後。 | 1280×720、`94237528d683335432dc28c355efa6048eb3cb54bd8a85b7252080d5aefdb661` |
| [candidate-next-25fc2dd.png](evidence/candidate-next-25fc2dd.png) | 同じ `67e103d` と固定環境の Next.js インストール検品。保存済み `next-browser.png` とバイト一致。表示は Button、Chart、Sign In Page の入力エラーを含む代表的な操作後。 | 1280×1092、`f9c782f14a233aba465b65cbcb61a98be930c4a0f9bdc34717fe680d985fca49` |
| [vite-install.png](evidence/vite-install.png) | 固定 `65ac9aabf4b3f866305a3381680e70d639395ce6` の `quality:install-candidate` が隔離した新規 Vite ホストを撮影。Button クリック後で、ページエラー0。元画像 `vite-browser.png` とバイト一致。 | 1280×720、`c1d61bc2f9f76353f43718c2b05b2c63efadb731e5c52ecb42b9cb2cf308fc9c` |
| [next-install.png](evidence/next-install.png) | 同じ固定 HEAD の新規 Next.js ホストを撮影。SSR の JavaScript 無効状態、hydration、Button、Dialog、Chart SVG、Sign In のエラー操作を通過した後で、ページエラー0。元画像 `next-browser.png` とバイト一致。 | 1280×1092、`2acdd75a9fd88f3a610bc64edc44665f71d4f46e959bf1bbc9fbffd2d4cc357e` |

置換前の `vite-install.png` と `next-install.png` は `32d8c04` で初収録され、SHA-256 は順に `909519da0cecf3a916ff48469fcab4186af7ac40f199be3025d3148d825c0ac1`（1280×720）、`94a86ce8ad23673934e9e3681fb4eaa37434be5a3af6cb92f6b467a15b01ccf2`（1280×1272）だった。旧画像の当時のブラウザ通信ログと撮影 manifest は確認できない。[配布記録](distribution.md#verification-evidence-and-limits)に残る旧 Vite のクリックと旧 Next のブランド変数 `--primary: #173a68` の観測は、今回のデフォルト変数 `#262626` の撮影結果と区別する。旧バイトは Git 履歴に残り、この置換は履歴を変更しない。

`candidate-*-25fc2dd.png` の旧候補2件に対応する `run-verdict.json` は SHA-256 `e3c40ee3947858bd65b2d22b1d690cd3844b3231466d152f6a96317f3c651890`、exit 0。実行記録は Node 26.14.0、86公開アイテムのインストールと両ホストのビルド成功、ブラウザ検品の成功を記録する。画像に見える UI とグラフはローカルにインストールした Registry コードと npm 依存で描画され、外部写真は確認されなかった。Flow Design が権利を持つコードにはルート MIT、shadcn/ui 由来部分には [Registry の MIT 通知](../../../registry/THIRD_PARTY_NOTICES.md)、Lucide のアイコンには前節の ISC と対象アイコンの MIT、Recharts にはその MIT が適用される。これらの通知と制作記録は、表示されたすべての画素の独立した権利承認を意味しない。`32d8c04` 導入の旧2件は Git と配布記録で取得元をたどれる範囲に限り、`25fc2dd` の実行ログをその原証拠として扱わない。

固定 `65ac9aa` の新しい2画像は、AC 接続中に共通 `flock` を即時取得し、Node 26.14.0、npm 11.6.0、実際の shadcn CLI 4.23.1、`create-vite` 9.4.0 / Vite 8.4.1、`create-next-app` / Next.js 16.5.0 で `quality:install-candidate` を実行した結果である。`versions.json` の SHA-256 は `7b039f785e6f608d7ed6b6c30a6fbd62460e5f03b671872fc51a18059cf69b65`。ローカル HTTP の Button JSON 200 と欠損項目 404、86公開アイテムの両ホストへのインストール、各ホストで111 item が宣言する全ファイル target（重複除外で141件）、両ビルド、両ブラウザ操作、Next.js の JavaScript 無効状態の Server DOM を検査した。受信した `src/flow-design/THIRD_PARTY_NOTICES.md` は両ホストで正本とバイト一致し、SHA-256 は `5381fb566772ddc48c9c49afc7fdcbcb6ed798011d76205f1c23915ca7e3ef7b`。隔離出力にはホストのコマンド・サーバーログ12件、ロック記録2行、`versions.json` 1件、撮影 PNG 2件があり、ロックは exit 0 で解放された。元ログと受信先プロジェクトはリポジトリに収録せず、この要約と画像 SHA を維持する。この既存検品スクリプトはブラウザの通信明細を保存しないため、画像の全要求についてネットワーク監査を完了したとは主張しない。

新しい画像にはローカル fixture の Button、Recharts の棒グラフ、Sign In フォームと意図的なエラーだけが見え、外部写真・実在人物の画像・実在の個人情報は目視で確認されなかった。表示メールアドレス `candidate@example.test` はスクリプトが入力した予約済み `.test` ドメインのダミー値で、パスワードはマスク表示される。UI のコピー元に対する [shadcn/ui の MIT 通知](../../../registry/THIRD_PARTY_NOTICES.md)、Next ホストの `node_modules` にある Lucide 1.80.0 の ISC と Feather 由来アイコンの MIT、Recharts の MIT を確認した。Next の生成テンプレートは `next/font/google` で Geist と Geist Mono を読み込む。[Geist の公式ライセンス](https://github.com/vercel/geist-font/blob/main/LICENSE.txt)は SIL Open Font License 1.1 であり、PNGにはフォントプログラム自体を収録しない。各文字に使われたフォントまでは画像から特定しない。これらは新画像の確認可能な制作経路と表示要素の許諾条件であり、旧版2件の取得記録・旧 Next ホストでのブランド上書きの観測・公開権限を遡って変更しない。

## 旧版を参照できる Git tree の範囲

2026-12-04 に `git ls-remote --heads origin` で確認した 51 個の公開ブランチ HEAD を GitHub の Git tree API で読み、`site/public/gallery-images/` と英語 Home PNG 2 パスを照合した。公開 `main` は `c9915f18ae89644680a7ee6ab52da97056af3923`、ローカル `main` は `670f01a5f6ee3f5bac66c4ec2095935904dda826`。両 tree と公開 `main` の祖先には旧 Gallery 21 JPEG・英語 Home 2 PNG はない。公開サイトの配布物を調べた結果ではなく、Git tree と祖先関係の結果である。

| 公開ブランチ HEAD | 旧 Gallery 21 JPEG（`02f0d73` と全 blob 一致） | 旧英語 Home PNG |
| --- | --- | --- |
| `feat/gallery-i18n-analytics-settings` (`19bf539e8f`) | 21 件 | デスクトップ版のみ |
| `feat/gallery-i18n-auth-admin` (`d531e6d5cf`) | 21 件 | 現行 tree にはなし |
| `feat/gallery-i18n-data-workflows` (`a299ba8429`) | 21 件 | 現行 tree にはなし |
| `feat/gallery-pages` (`7c526bf2b1`) | 21 件 | デスクトップ版のみ |
| `feat/gallery-website` (`8c5833dea9`) | 現行 tree にはなし | デスクトップ・モバイル両版 |
| `main` (`c9915f18ae`) | なし | なし |

他の 45 公開ブランチ HEAD の現行 tree に対象パスはない。旧デスクトップ PNG の Git blob は `b8dfd45505656d8bf8b32a81e92da124dbe536bf`、旧モバイル PNG は `aab42d7dfe708d46ecd45c9e4e40d9ca8c484291`。旧版を含むコミットが公開ブランチの祖先として残る場合、現行 tree から消えていても履歴上の blob は参照可能である。今回の置換とローカルコミットは公開ブランチや履歴を変更しない。

## 既存の 18 件の検品と今回の作業 tree

`bd22f2f24dc36697e650668e8517335c1fb0d822` を HEAD とする未コミット作業 tree で、`site/tests/website.spec.ts` と `site/tests/gallery.spec.ts` の Playwright 18 件が成功した（exit 0）。検品時の画像と Home コードは、固定 `6dcd2de1015b91ecec9aa8a1012a07d755032566` の tree に含まれる次の Git blob と一致する。

| 対象 | Git blob |
| --- | --- |
| `site/public/images/flow-business-dashboard-en.png` | `995fc334d06ae9cbfba92728445a2ab76a53f5cf` |
| `site/public/images/flow-business-dashboard-en-mobile.png` | `037cd39c4416a07be4489a47b3d639507cc17e5f` |
| `site/src/website-content.tsx` | `24e168f0be214a43ac85e7ec5ba9df2e53186d38` |

18 件の実行後に変更したのは監査文書の記述のみ。したがって 18 件の結果は Home / Gallery のコードと画像の同一 blob に対応するが、固定 `6dcd2de` の tree 全体をそのまま実行した結果とは表現しない。先行する媒体コミット `54c0ac0` の tree では Node 26.14.0 で `site:typecheck` と `quality:site` が成功し、`site:verify` は 232 件の言語別 HTML、45 件の runtime notice、127 件の JS/CSS を検査した。この文書修正の静的検証は別途記録する。

この照合は候補ツリー内の素材の制作経路を示す。第三者のコードに対する通知は `registry/THIRD_PARTY_NOTICES.md` とサイトの runtime notice に従う。過去の公開 Git 祖先に残る旧画像の権利や、Git 著者欄だけでは証明できない制作権限については、現行ファイルの置換だけで解消したと主張しない。
