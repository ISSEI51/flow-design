# 図版・掲載画像の来歴確認（2026-12-27 更新）

対象は `bd22f2f24dc36697e650668e8517335c1fb0d822` を比較基点とする固定候補 `6dcd2de1015b91ecec9aa8a1012a07d755032566` から継続する図版・掲載画像。2026-12-07 の公開表示名更新は固定親 `cf2ebdde68d128ab299c7816ee5583d1435f6e38` からの隔離作業に限る。制作元の追加資料は受け取っていない。Git の著者欄と生成器から確認できる制作経路、画面に表示する第三者素材を区別して記録する。Git の著者欄だけで著作権の帰属や第三者素材の不使用を法的に確定したとは扱わない。

| 対象パス | 制作経路と照合結果 | 判断・対応 |
| --- | --- | --- |
| `docs/diagrams/*.drawio` 134 件と対応する `*-light.svg` / `*-dark.svg` 268 件 | `scripts/diagrams/build.sh` が列挙する `gen*.py` 18 本を隔離ディレクトリで実行し、当時の134 件の `.drawio` が当時のファイルとバイト一致した。初期の `journey.drawio` は `edd2f03` で収録され、後続の図も各実装・資料のコミットと同時に収録されている。当時の SVG 268 件を XML として解析した結果、外部画像、埋込画像、スクリプト、Web フォントの参照は 0 件。表示要素はテキストと SVG の基本図形。 | 当時の図の直接の制作元はリポジトリ内の生成器と確認できた。公開名を含む現行 `pages-integration-app` の `.drawio` と SVG は名称更新時に同じ生成経路で更新した。第三者の画像・フォント素材による差し替え対象は検出されなかった。図の内容や生成器の権利について追加の制作資料はなく、Git とコード検査を超える権利保証はしない。 |
| `site/public/diagrams/journey-{light,dark}.svg` | 2 件とも `docs/diagrams/` の同名 SVG とバイト一致。公開コピーの導入は `45cd64f`。 | 上段の図と同一。Home の `<img>` の代替テキストと日英表示は維持。 |
| `docs/web/registry-gallery/information-architecture.drawio` と `information-architecture-{light,dark}.svg` | `.drawio` は `da3e20c` で描画スクリプトと同時収録され、当時の `.drawio` は当該コミットと SHA-256 が一致した。隔離ディレクトリで `scripts/diagrams/render-registry-gallery.mjs` を実行し、当時の両 SVG が `.drawio` のレンダリングとバイト一致した。`.drawio` は外部画像・埋込画像を含まない。各 SVG の 6 個の埋込 PNG は draw.io が `.drawio` のテキストを表示するために生成したフォールバック画像で、外部から取り込んだ画像ではない。SVG の draw.io ヘルプへのリンクは素材の取得先ではない。 | `.drawio` と SVG の制作経路を確認。現行の `.drawio` と両 SVG は公開名更新時に同じレンダリング経路で更新した。これらは Pages の配布画像ではない。別作者の素材を示す参照は検出されなかった。 |
| `site/public/gallery-images/*.jpg` 41 件 | 日本語21件・英語20件。41件とも1440×900。現行の41件のうち、設定の3画面の日英6件は、固定 `5a36ce3a` の撮影（2026-12-29、[設定の3画面の再撮影](#設定の3画面の再撮影2026-12-29)）。`reference-app.jpg` は、固定 `b8f1296c` の撮影（2026-12-29、[Reference Application の再撮影](#reference-application-の再撮影2026-12-29)）。他の34件は、固定 `fef438f7` の日英の全件撮影（2026-12-27、[ガラスの面での全件の再撮影](#ガラスの面での全件の再撮影2026-12-27)）。置換前の41件のうち9件（Contract Registration、Record Create、Record Edit、Strategic Dashboard の日英と `reference-app.jpg`）は、main の取り込みの後の固定 `1bf37f2` の日英の撮影（2026-12-22）から、hash を確かめて限定採用（日本語の全件撮影は Initial Setup で失敗したため、日本語の Initial Setup、Member Management、Role Management は単独の run の画像で比べた）。Import の日英2件は固定 `9016a05` の撮影（2026-12-18）。12件はこの PR の固定 `eb804f7` の撮影（2026-12-17）。他の18件は固定 `d20602f` の撮影とバイト一致する（`3895461` と `eb804f7` の撮影でも同じバイトだった）。英語20件のうち18件は、`1bf37f2` の英語の run が同じバイトを作った。その前は固定 `f47e3cf`、`3895461`、`549da6a`、`d20602f`、`0356598`、`26b8a1d`、`b2151ed`、`9052a9d` の撮影、さらに前は固定 `5bd955f`・`039f34e`・`71dee1f` に由来する41件だった。取得範囲と SHA は後節。 | 常時表示の文の削減と Gallery 枠の変更を41件に反映し、下端で切れていた内容を隠し、カードの空きの多い枠を高くし、検証用の操作の枠を除き、カードで右側が切れないように41件を16:10にした。main の取り込みの後、この PR の文言の変更と main の画面の変更（絞り込みの並び、電話番号の欄の幅、開始日の欄の印の位置）の両方を9件に反映した。新撮影は画面・通信の技術的来歴であり、旧取得や権利の未確認を遡って解消しない。 |
| `site/public/images/reference-application-dashboard{,-mobile,-dark,-dark-mobile}.png` 日本語4件 | 現行は固定 `d050cdd5` の撮影（2026-12-27、[ガラスの面での全件の再撮影](#ガラスの面での全件の再撮影2026-12-27)）。置換前は main の取り込みの後の固定 `1bf37f2` の Gallery の managed preview から `site/scripts/capture-home.mjs` で8件を撮影（2026-12-22）。ライト・ダークとも、デスクトップ 1440×900、モバイル 390×1200。取り込みの直前の4件は main の固定 `3895461` の撮影（2026-12-15。この PR の側では固定 `eb804f7` と `549da6a` の撮影）。その前は固定 `d6082ec` の撮影（4件ともヘッダーの「利用開始の準備」ボタンを無効の表示で写していた）。さらに前のライト2件は固定 `232ed2f` の standalone Preview の撮影。ダーク2件は `b06473c`（2026-12-09）で初収録され、その撮影の run、manifest、通信ログはない。取得範囲と SHA は後節。 | Pages から削除済みの文を写していた8件を `d6082ec` で置換し、`3895461` でボタンを有効の表示にし、`1bf37f2` で比較の理由の1行の文、目標の下の状態の文の削除、絞り込みの並び（PR #88）を写した。ダークはサイトの Dark パレット（`site/src/preview-theme.css`）で描画した画面。 |
| `site/public/images/reference-application-dashboard-en{,-mobile,-dark,-dark-mobile}.png` 英語4件 | 現行は固定 `d050cdd5` の撮影（2026-12-27、[ガラスの面での全件の再撮影](#ガラスの面での全件の再撮影2026-12-27)）。置換前は固定 `1bf37f2` の撮影（4件とも画素が変わった）。4件とも、デスクトップ 1440×900、モバイル 390×1200。取り込みの直前は、ダークのデスクトップ1件がこの PR の固定 `eb804f7` の撮影、他の3件が main の固定 `3895461` の撮影。その前は固定 `549da6a`、`d6082ec` の撮影（`d6082ec` の置換前のライトは 1440×901、390×1201）、ライト2件のさらに前は固定 `232ed2f` の撮影。ダーク2件は `b06473c` で初収録され、撮影の記録はない。旧英語2件は `8c5833d` で初収録され、当時の制作記録は [Website 制作記録](website-verification.md#source-images-and-visual-review)にあるが、初回の通信ログと manifest はない。 | 削除済みの文を写していた4件を `d6082ec` の撮影で置換し、`3895461` でボタンを有効の表示にし、`1bf37f2` で比較の理由の英語の語（"No change shown"）、目標の下の状態の文と目標の名前の末尾の " compared with" の削除、絞り込みの並び（PR #88）を写した。英語 Gallery の Reference Application の掲載画像（`site/content/pages.json` の `imageEn`）も16:10になった。旧版の取得・権利の未確認を維持。 |
| `preview/public/avatars/{landscape,portrait}.png` | 現行2件は、外部画像・フォントを読まない `preview/scripts/generate-demo-avatars.mjs` で作った幾何学的 fixture。詳細は `preview/AVATAR_ASSETS.md`。旧 `c58b4af` の2件は背景色と楕円2個の描画でバイト単位まで再現した。 | 再現は旧 PNG の画素構成を説明するが、当時の実際の制作・取得操作や権利者の許諾を証明しない。公開 `main` と現行候補は独自生成の2 PNGを保持し、公開 Git 祖先の旧バイトは残る。Home と Gallery の再撮影では旧 Avatar を要求していない。確認済み資料には第三者著作物の無断転載または具体的な権利者申立てを示す証拠はない。 |

旧2 PNGの当時の制作・取得操作と公開許諾は未確認。制作記録の欠落だけを理由に v0.1.0 の公開を保留しないというオーナー判断の下で、正式 GitHub Release の自動生成 source zip/tar と添付ファイル（存在する場合）、Pages 配布物から旧2 PNG の内容指紋を除外する。現行ファイルの置換は過去のコミット・PR参照からの取得や clone/cache に残るバイトを消さない。具体的な侵害の懸念が判明した場合に公開履歴の扱いを再評価し、履歴書換えは別承認とする。隔離予行では公開688コミット中677件と103参照のSHAが変わり、34コミットの署名が除去された。これは予行の影響であり、公開履歴には適用していない。

## 再撮影の原証拠と現行ファイル

この節の「現行」は2026-12-04時点の候補を指す。2026-12-07の公開名更新後の画像と、2026-12-14の全件再撮影後の現行画像は、後節に区別して記録する。

2026-12-04 に保存済みの先行3実行の `manifest.json`、`network.jsonl`、各 manifest が SHA-256 を指定する `stdout.log`・`network.jsonl`・`vite.log`・`build.log`・`build-files.json` の5件、撮影画像45件を読み直した。5件のログは各実行で manifest の SHA-256 と全件一致した。撮影画像45件は当時の採用パスと一致したが、現在の2件の顧客詳細 JPEG は後述する別 run のバイトに置換済みである。生ログ、資格情報、旧画像はこのリポジトリに収録しない。次のハッシュと件数は、保存済み原証拠が利用できなくなった場合にも、この文書から固定・検査範囲・判定を区別するための要約であり、原証拠の代替ではない。

| 用途・run ID | 固定 HEAD | manifest SHA-256 | network.jsonl SHA-256 | 画像・通信の判定 |
| --- | --- | --- | --- | --- |
| Home `2026-12-03T14-47-18-898Z-6bdc0257` | `ae363e5dfbc6e2f5a1dc1f5da037a2d54a3a5b6e` | `48be436c5d9c9785ea3ba2ebb6129f523af909149ecae6f4d6b6e241e0ddeaed` | `4fae9163e299c3dbd6a72d146c265b79f21774db13353b7b87189f7cc497ad57` | 日英4 PNG。要求12・応答12、すべて loopback の HTTP 200。失敗・外部通信・旧 Avatar 要求は各0。build digest `187cd67424cc5454e893e4a297cd6f7d123afc9475db9cee8bf177dcece59d48`（5ファイル）。 |
| Gallery 日本語 `2026-12-03T12-27-31-198Z-ja-74b48341` | `71dee1f9584ddd6162b05063823040bef2a69bf4` | `0b986f58b92b82c8e0b923b3eb857910e8a656598586647fae1aac1db7b3b3ad` | `2e3247c7098873b601aebc82c2e06e5962455d84cbb91b561e438834063f2406` | 日本語21 JPEG。要求252・応答252、HTTP 200 が252。失敗・遮断・WebSocket・ページエラー各0。 |
| Gallery 英語 `2026-12-03T12-28-09-150Z-en-a49856f7` | 同上 | `d648bb8457230744167976b13bd21b3be3f6f5844d2dd7aee8e2c5c9297275ed` | `dbb255bf9aca0b5b347bdec5837bacd95e6134eb319b56a0266e88c9e995c09c` | 英語20 JPEG。要求240・応答240、HTTP 200 が240。失敗・遮断・WebSocket・ページエラー各0。 |

Gallery 2実行は同じ build digest `08cffb9efeaffdbceb3f72bed7b9abaaf1ae3e163c031f364d1a4db7425e881e`（573ファイル）で、要求計492件・応答計492件。`validation.json` の SHA-256 は `deec467073d6e772dce660af56a142d0dc4200e5b0b68458b32c4564fc09a7d6` で、固定 HEAD、採用41 JPEG、英語の掲載枠21件、画像ハッシュの重複0件を記録する。先行41 JPEG は採用コミット `180787fa5975eb2a7a93724fc29a7f31eada508b` の blob と当時全件一致した。パス昇順の `パス<TAB>SHA-256<LF>` を連結した当時の41件 SHA-256 は `12194ac38191431efdc2ed8b50580ece0e8fcda1276e61817da265e313f5971c`。2026-12-04 の tree は後述の2件置換により別 digest となり、当時の残り39件が当該コミットとバイト一致した。Gallery の英語 Flow Business 枠は、撮影時の旧 Home 英語デスクトップ PNG を参照したため、この41 JPEGには含まれない。現行掲載枠はさらに名称更新後の Home 英語 PNG を参照する。

Home の4 PNGは、上表の run の撮影画像と当時のパスでそれぞれバイト一致した。日本語デスクトップは 1440×900、SHA-256 `8e4c3d80a606e4c02725d3314bf44a38fe44a02903ffb73e4c932b93355fc96c`、日本語モバイルは 390×1200、SHA-256 `426eba5b7334718b43df4be177e8485d4736fdfaf7793258984a04322be1e654`。英語2件の寸法と SHA-256 は上表の対象行に記載した。manifest の画面記録は日英とも Strategic Dashboard、固定 fixture の MRR `97430000`、サインイン済みの閲覧権限、先頭スクロール位置を示す。manifest の権利レビューは `separate human review required` のままであり、技術的な撮影成功は公開許諾を意味しない。

## 顧客詳細 2 JPEG の限定再撮影と現行 tree

この節の「現行」は2026-12-07時点までの tree を指す。2026-12-14 の全件再撮影で、この2件も置換した（[後節](#常時表示の文の削減に伴う全件の再撮影2026-12-14)）。

現行 `pages-record-detail.jpg` と `pages-record-detail-en.jpg` は、固定 `039f34e631576070be811a3664d14d0820a79f91` の clean tree から Node 26.14.0 で撮影した原 JPEG のバイトを、それぞれ同じ掲載パスに置換した。採用元 `05ec50aabfa984a15d8454565c08bc8f739ef440` と撮影 HEAD の差は `preview/tests/system-account-notifications.spec.ts` の通知センター検品 8 行だけで、fixture・Gallery・撮影器・掲載画像に差はない。両撮影の build HEAD は撮影 HEAD と一致し、ビルドと配信の digest は `66b9695ea639ad7967105ad8ce093ac18ef7632d20f9eee9233d47b0fe9f2421`（593 ファイル）で一致した。

| 現行掲載パス | locale / 原 run ID | manifest SHA-256 / network SHA-256 | 現行画像 SHA-256 / 寸法 | 置換前 SHA-256 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-record-detail.jpg` | ja / `2026-12-04T17-02-20-646Z-ja-90119a7a` | `beec6caa714e52dc33f91d80bf5071e75e76ba7eef332ad76eb0ba2e737b1eda` / `9a657af8bc2757aee525cd665f88fcfcdd1fd6c5720670cbd04d575710ac5233` | `6736f948dfc5550e78f4873912c38db4b5fc379fe3569ba59834073b29b0be4a` / 1440×761 | `ccd535448afd97164db6e16ee4f8a290b9f8bb5e18afca8d8c337425e230871c` |
| `site/public/gallery-images/pages-record-detail-en.jpg` | en / `2026-12-04T17-02-33-840Z-en-00da728d` | `b02d0d1d825d16578d56e9be956f28fa4691612a8397272cb53f07106f56be52` / `78654d47f863c7d794a6adea0769487b0a4a3acff8701bf4bbf6f6960ac874b5` | `605d9e1afd3ebae9485eac42802f00cb51ee15f1373d7eccbee9fcb2ed02f149` / 1440×761 | `529e2f8e3b515bd26c14ae977ceb5072bd98ab58714623db6d7256a1b464547e` |

両 manifest は success、選択 target `pages-record-detail` 各 1 件、build exit 0。各 run の stdout・network・vite・buildLog・buildFiles の 5 証拠ファイルと manifest 記載 SHA-256 は一致した。各 network は 12 GET と対応する HTTP 200 応答 12 件で、外部 origin、HTTP 失敗、遮断、旧 Avatar 要求は各 0 件。**外側の Gallery 詳細ページは撮影時に置換前のローカル掲載 JPEG を 1 件読み込んでいる**。保存した新 JPEG の撮影対象は managed preview の iframe であり、目視した画面に旧 JPEG は含まれない。「旧 JPEG の要求が 0 件」とは記録しない。限定 DOM 検品は両 locale の fixture 顧客 `cus_0002`（富士見印刷株式会社）の電話が空文字で、日本語画面の「未登録」、英語画面の「Not registered」、旧番号 `03-5550-1074` が本文にないことを確認した。これは全 Gallery や正式全件の検品結果ではない。

2026-12-04 の電話置換後の tree の 41 JPEG は、パス昇順の `パス<TAB>SHA-256<LF>` を連結した SHA-256 が `c3bdc7ce781b5b4c47e38f5c20022f518af6c56e9bf336b97393b54a1618aaff`。当時の他39 JPEG は `05ec50a` の各 blob とバイト一致し、同形式の 39 件 digest は `6ef0b9958b92ee7d395c371c43f489cd4d7f1118fd6d4ce15cd2d9e26372bf87`。先行 run は許可外のローカル port 5397 で Preview 接続が拒否され、画像を生成していない。許可 port 5200 の上記 2 run のみを採用した。初回 DOM 検査器は読み込み途中の見出しを比較して失敗し、完成を待つ外部検査器に修正して再実行した。失敗ログ、旧 2 JPEG、原 manifest・network は私用証拠に保持し、リポジトリには収録しない。旧撮影の制作記録と Git 祖先に残る旧バイトは本置換後も別の来歴である。

## 現行公開名への変更と限定採用（2026-12-07）

この節の「現行」は2026-12-07時点を指す。Gallery JPEG 41件は2026-12-14の全件再撮影で置換した（[後節](#常時表示の文の削減に伴う全件の再撮影2026-12-14)）。Home PNG は2026-12-15の再撮影で8件とも置換した（[後節](#カードの右側の切れの解消と-home-の再撮影2026-12-15)）。

固定親 `cf2ebdde68d128ab299c7816ee5583d1435f6e38`（最新 main `29af1d6` を含む）の別 clean worktree で、サイト・Preview の公開表示名を **Reference Application** に変更した。先行コミット `232ed2f476bf29bb8c1a743a1f2b4a504a5f7e83` は公開 Gallery slug を `/flow-design/{ja|en}/gallery/reference-application/`、Home 4 PNG のファイル名、本文・alt・検索元・図の `.drawio` と SVG に反映する。Preview catalog ID `reference-app` と `#/reference-app` は内部識別子として保持し、Registry の API、公開済み release manifest、Git 祖先は変更しない。release manifest から生成される旧 Changelog の過去リリース文には旧名が残る。

Home は `232ed2f` を固定して standalone Preview を撮影し、4 PNG のうち表示名が写る日英デスクトップ2件だけの画素を置換した（採用コミット `5bd955f35a34905b5e61870b54fcb200bc8ba3d8`）。モバイル2件は撮影画像と改名前の画像がバイト一致し、パスだけを変更した。run ID `2026-12-07T02-36-34-718Z-ba8efca1`、manifest SHA-256 `c6b47238c5cbf26bc1dfd62721c779354e1f9703b44a2df66b906312bc256fbd`、network SHA-256 `9ee3be947d5482059b846c3215d6a2aacd79fe8573bedcdf3f3e718a5f6004d2`。5証拠ファイルは manifest 記載値と一致し、build / 配信 digest はともに `53cae07929789af3c172ed6f73ce155e7b3881c9711b42eeead0ba32c8ddba60`（5ファイル）。4画面計12 GET / 12 HTTP 200、外部・遮断・旧 Avatar・ページ・console エラー各0。`usr_sato` の固定 fixture、Strategic Dashboard、MRR `97430000` を確認した。

| 現行 Home PNG | SHA-256 | 寸法 | 画素の扱い |
| --- | --- | --- | --- |
| `site/public/images/reference-application-dashboard.png` | `c14a29d0d27e215b4f06c55bc06fdd2287de0b2282f65d82cb075a5f0b22531b` | 1440×900 | 再撮影画像へ置換 |
| `site/public/images/reference-application-dashboard-mobile.png` | `426eba5b7334718b43df4be177e8485d4736fdfaf7793258984a04322be1e654` | 390×1200 | 撮影画像と旧画素が一致 |
| `site/public/images/reference-application-dashboard-en.png` | `febaf5dfa68ea10ae1250da41cb4def305c4ebeb3059d63ccef84b0fddb7cfb5` | 1440×901 | 再撮影画像へ置換 |
| `site/public/images/reference-application-dashboard-en-mobile.png` | `e4cd5d7b1c774267917a103ac8367c0e9543522623d9b0cfcfa096fbe998ac35` | 390×1201 | 撮影画像と旧画素が一致 |

Gallery は固定 `5bd955f` の clean tree から既存 `capture-gallery.mjs` を locale ごとに全件実行し、表示名が実際に写っていた15 JPEG のみを採用した。日本語 run `2026-12-07T02-37-58-119Z-ja-8988ef2b` は21 JPEG、manifest SHA-256 `ce8f83a315ca5edcf51e906d5d47051e1698b2920a109cf9c643a9a139ab6c9e`、network SHA-256 `4a87573bc3f6e0436b82aa6718a8abf8a193b6dcbf25084c0b87f5bc78b52fef`、252 GET / 252 HTTP 200。英語 run `2026-12-07T02-38-38-980Z-en-d89a8987` は20 JPEG、manifest SHA-256 `af97a2cd83ddddc0ec8d0f09c11cc12fab35face82e64190e97013f04599ba31`、network SHA-256 `8217f5f16a6225096ce7a621ab359c7d8f632a20d3f04ed6db1b6f1eae64a091`、240 GET / 240 HTTP 200。両 run の固定 HEAD、build / 配信 digest `79908301de70287d05be0a56e5e4c25eb884f25d795681f45f54e8d60f08dc62`（818ファイル）、manifest と5証拠の各 SHA、画像 SHA・寸法が一致。外部通信・遮断・旧 Avatar・HTTP / page エラー各0。英語 feature 枠は Home 英語デスクトップ PNG を参照し、41 JPEG には含まれない。外側 Gallery と iframe の範囲は前節と同じで、通信記録には外側の当時のローカル掲載 JPEG 要求も含む。

| 採用した Gallery JPEG（各1440×761） | 現行 SHA-256 | 置換前 SHA-256 |
| --- | --- | --- |
| `site/public/gallery-images/pages-account-recovery-en.jpg` | `fee1c309da8555fd2009b00f046848264c97d03b5eb3679c8e0c91320ba3e6ed` | `30a7ea4e1e595d526afc101b3950700ae86335563a86b8b77529a8bd917843ac` |
| `site/public/gallery-images/pages-account-recovery.jpg` | `dc2196d1b383b416f000ad58e37f348fad8f060f9fbe30a430cad746e226cc3e` | `0c52f414b9c6b7d596562e2194b0a404b88c52855aec65ef48ca613ec2553fb1` |
| `site/public/gallery-images/pages-initial-setup-en.jpg` | `348f3f11901bc288e092695e61d3b7d6d478fa525b137d529251c438ae49e1af` | `ac12cf56e1c434bb9f46186782f07b110b95bf7e40ca854c2b7a12715bd7c408` |
| `site/public/gallery-images/pages-initial-setup.jpg` | `fdd0398e9fcc1ab4b729e1f6afe2142191ee4f5b6da5a6d84a2ecbb6f118d767` | `5f405dcea6b0408b181390aee4e5c1c7d0f7ca213d406503d5ff57fc19b2467b` |
| `site/public/gallery-images/pages-notification-settings-en.jpg` | `4eb95ce6dac10f63a4cde2ecba77a364eada91bd7e2dbfa09892f982ef52fca8` | `634c4953d48222c726d560e27cabb24c6b4a86fa1fda973ba9980ad9abd83b02` |
| `site/public/gallery-images/pages-notification-settings.jpg` | `3dea86e7f7fbf6874c9a7bc6f8cbe4f15c92d0f4b9da2446a79ec97bf6f45609` | `a7b8b2541d3fc5a18df9e7598f36467d5515106a3fad18969343ab1c1302786b` |
| `site/public/gallery-images/pages-organization-settings-en.jpg` | `228f4b628e34fd32b5c75e7e42b6d173c18cff77ac1c642e001bb7d6adfcc715` | `edd1d01b19fc0c1ce53f282cb202454699b97c3c94bef9d97cdb74c31ce0c01f` |
| `site/public/gallery-images/pages-organization-settings.jpg` | `f69d595700a8720d8fb8988c0761298d991f384582dcc16ec97323f9533b6f82` | `db70c3fb533a64a1fb936d3ab3cf20ef824abf972debb32e7435869610250856` |
| `site/public/gallery-images/pages-profile-settings-en.jpg` | `20b905e7af3c7bf4322f61fcaa7308f467c8e0f7228c9fc26451cf31650a667c` | `28952f7c436df7b7a24e67bf349365eecc2b54e9c1c52ee24d884328b676d671` |
| `site/public/gallery-images/pages-profile-settings.jpg` | `720464e987dc0f129da8f889bad552379e64068897da6b20c56301a2e426c6fb` | `96486da93fa05cecc3c4db22059ee9bcc9b1b53997b26201ce8877c5a6b495d8` |
| `site/public/gallery-images/pages-sign-in-en.jpg` | `4c1d0ac0574d5da56fdd460e78184027f1eb97fee110a606515700dea546c4bc` | `851ec4cea356164b2260795240aaed8cc1097736fc673b9da59ea655ad2f3af9` |
| `site/public/gallery-images/pages-sign-in.jpg` | `0c5bb58f3bf4390c57a7d4c4dfc349008d1a0d91ed16f120fd0b295ae7c178bf` | `bdad152eb11c50d1f39d8f3a5532a6d8231b63554a9bb9908040228e97a264aa` |
| `site/public/gallery-images/pages-sign-up-en.jpg` | `b3d0bfed61461c890e389956543eaf7e8c17507d5ac18f6b8ec63ff2b2b3f4ce` | `8cd7bb9816b3d9133a72067928286f0d57a78108d0830338195fe938324d5a73` |
| `site/public/gallery-images/pages-sign-up.jpg` | `78f6972ee9bbe85d2d095021b5e34c21487102c634ff9bbadad6529d3ad6add4` | `75b89aa2a15fb83cbd4fdc9fba61fca6ef7911ccbf4785baf21a6da5ba3aa884` |
| `site/public/gallery-images/reference-app.jpg` | `7b48f1747111e6c801ae04f333004cdc4f344b4a08e0aed76868f12e5ae45c39` | `f8bd9a22ddb896ed68fc84967d2c6086c5a261081eb9c7e1378e7e007bd15815` |

採用しなかった26 JPEG は固定 `5bd955f` の各 blob とバイト一致し、同形式の26件 digest は `6bb70d3d3a0cabe99c9b9d03ecd954662c00c3b2976951662808e9a1e01dec5e`。現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `7463d6184c4a75898c40a82b487eb130ea0d53441477967cad3907dd70ea42c0`。15件の旧画素と旧 Home デスクトップ2件は現行掲載パスから除き、原バイトと生ログはリポジトリ外の管理証拠に保管した。新画像を目視し、45枚を OCR で確認した範囲では旧名の表示は0件。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

撮影前後に Battery 96→95%（Home）、95→95%（Gallery）、蓋 open、専用 port 5199 の空きと終了後の listener 0 を確認した。共有 lock は待機0で取得し、`caffeinate -i` 下で実行後 exit 0 で解放した。正式全件の AC 要件をこの限定撮影の条件に置き換えない。

## 常時表示の文の削減に伴う全件の再撮影（2026-12-14）

この節の「現行」は、同日の下端の調整の前を指す。41件は[後節](#掲載画像の下端の調整2026-12-14)の撮影で置換した（15件はバイト一致）。

Issue #50（常時表示の文の見直し）のブランチ `ISSEI51/gallery-text-review` で、Gallery 枠を変更した PR #51 と main `2b81731` を取り込んだ固定 HEAD `9052a9d31010af54542a6480d20556205feb3b05` の clean tree から、既存 `capture-gallery.mjs` を locale ごとに全件実行した。撮影の前に、静的検査が残した無視対象の生成物 `registry/dist/` を削除した（未追跡ファイルがあると撮影は開始前に停止する）。

日本語 run `2026-12-14T07-49-57-315Z-ja-66b77e9c` は21 JPEG、manifest SHA-256 `b2ed6b687aa1beae6cb0af5a1260300b5434e3def490de6be4bfe0cabc4050a1`、network SHA-256 `009c47b782b399fa9f3bc01665edf0a66418385add9e32ebf9beb4df91ce2bdf`、294 GET / 294 HTTP 200。英語 run `2026-12-14T07-50-36-751Z-en-4b06abed` は20 JPEG、manifest SHA-256 `c9edced914a9cfbb7894d089d5b01a763b4567e638bb1d2819a48528a91a5b98`、network SHA-256 `2ae258615db19c5609b17f4834e70744a9873e2b60c48dcf6dfe3e20109859af`、280 GET / 280 HTTP 200。両 run の固定 HEAD と build / 配信 digest `eb121c3db7d35aa52563c90bb4004b3a3018ae203d852f6c66c327d0b779d25a`（1474ファイル）が一致し、Node は v26.14.0。失敗・遮断・HTTP エラーは各0。英語 feature 枠は従来どおり Home 英語デスクトップ PNG `site/public/images/reference-application-dashboard-en.png` を参照し、41 JPEG には含まれない。

両 run を確認したあと `node site/scripts/apply-gallery-capture.mjs <日本語 run> <英語 run>` を実行した。出力は `Applied 41 Gallery JPEGs from fixed head 9052a9d31010af54542a6480d20556205feb3b05`、適用記録は無視対象の `site/screenshots/gallery-apply/f19d87fb-824a-461f-8730-49b820edb054/apply.json`（status `applied`、completedAt `2026-12-14T07:52:38.094Z`）。

| Gallery JPEG（各1440×755） | 現行 SHA-256 | 置換前 SHA-256 | 新旧を並べて目視した差 |
| --- | --- | --- | --- |
| `site/public/gallery-images/pages-account-recovery-en.jpg` | `61636ff1f2b5109dcf1a784706f71aa5d2e15987f471876e2d9661db011fc898` | `fee1c309da8555fd2009b00f046848264c97d03b5eb3679c8e0c91320ba3e6ed` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-account-recovery.jpg` | `a4ee63ba4598df0d6d601538af6d25b25325fb5e593ba7115d4d5ddbb938dd99` | `dc2196d1b383b416f000ad58e37f348fad8f060f9fbe30a430cad746e226cc3e` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-analysis-overview-en.jpg` | `ea99790f7f84f330c6483ee1e32d53af5b23f051423345af5ac9d849348572e3` | `c8da704f1da74109737ae268047f94c78436e6579c33ebfa74cbe38d577c8b13` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-analysis-overview.jpg` | `b3a3e6bb9220c16b02907c15f7e05ecd8fd54aacafe4ef5901682bd06b8a665f` | `ccf7613d9956953fb249baabba61da4dbc64290bbebca1c1f6d1f19215c08b5b` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-comparison-report-en.jpg` | `66753d6761c3065ace4806ae438c9f58c2239e74982b53460c41a29499114824` | `3dd596646a503884e627313511c58f6bed51c94dc85f2a2c6777eca5d0b842d8` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-comparison-report.jpg` | `61a236015be006d4b8297ddb36c52e37fe55b17f54db4e35b3fdcf647b144e23` | `7f79b140a773a055a852a6eb865150085eeecbe9756f995372c1cfe618b4c6b2` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-contract-registration-en.jpg` | `82c44efd6e76d964a0167b0297518575c9de7f4ace4e772e8788966b98716174` | `6c0c38a067fdb26ff4b6e6e6d4abd1b21df79a51049dcbe3cb1a537e2ef336ed` | 枠と表示範囲、main 由来の英語文言 |
| `site/public/gallery-images/pages-contract-registration.jpg` | `d415a7b129f7cc57a118cfb0481393addd3e0a0b407ed3b64c8c3dbc4b72fad6` | `50e8370ce54a24c86fbffff92587f20cd19d4cc1803797e848f92713da5a22b3` | 枠と表示範囲 |
| `site/public/gallery-images/pages-data-list-en.jpg` | `c5650f08752dc2c1fef8df8bc65e532da16f14e3629fa65509e6ddff8762a110` | `ab466515085e75a8faff25fc5f8012eda9d9a63024d670860682d5c63bfbcc9c` | 枠と表示範囲 |
| `site/public/gallery-images/pages-data-list.jpg` | `f2b480a3d33b66f328ffd59202357ff8f58842b402c5e15af0a66e0e3ec0be98` | `3510e68c9d39754d223698db57b4a7745333a099060d49b02083be45441cc0e4` | 枠と表示範囲 |
| `site/public/gallery-images/pages-drill-down-detail-en.jpg` | `610798c04dd7c5250b381ad7132b79502c5ded388e69eeafb04626100f52f50a` | `1350b9a91d245218801ed399589030ccf42fbf4061ebe9d4ba449727c4c4c74a` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-drill-down-detail.jpg` | `fb0dd7fb4b037ed60f2c290f16129a66e91f3449f3bfe6b2eb2a8e124db2cdb8` | `7373e36bfd61cea318dbbef43e2da232f20caef6ce782edf5bd93c2642350a45` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-import-en.jpg` | `f0bceb0eeaaebd624971d693eec6e6346d04998e00a6c7dc677f7466ebadc000` | `dde08f310472e11dc60168dae3b828b3c2798ec35be4409cf6a591cf1551fa5b` | 枠と表示範囲 |
| `site/public/gallery-images/pages-import.jpg` | `563450848016c50893de8aff38ddb0c537f788089896c43ca0fd247089194b02` | `1859b509efd8538f94f63e4d20e544d77512f9eea75a73fb62ba96897b476e84` | 枠と表示範囲 |
| `site/public/gallery-images/pages-initial-setup-en.jpg` | `b959c2bf44a9a381ae4078dd5195b555e9d5bcebbf59634cd2e61f016a905cf1` | `348f3f11901bc288e092695e61d3b7d6d478fa525b137d529251c438ae49e1af` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-initial-setup.jpg` | `87c9df4ab54f27677bbd8a6a6566d4cfac3a166468b6681dd4e87f0d8d0740af` | `fdd0398e9fcc1ab4b729e1f6afe2142191ee4f5b6da5a6d84a2ecbb6f118d767` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-member-management-en.jpg` | `4027f3c5be79f97e749ce66718e5efe763dffaad475578d0b40d5f5205d171b6` | `67c36af347e6843915cd64b1b922c83db1575ce118afdf80864f005d4f2fb2d9` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-member-management.jpg` | `c83ffe69a246315c6850d4541de06b977f7c2e45d0747a2b872053c4d3a08808` | `e6dc43162dbf44cda3ed30d53a60010a8e4c21e79b76f560d9200101b86e50bf` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-notification-settings-en.jpg` | `f81acd9e586c74e912095ed181bce2ae1344b5ac7cbe3844bcac6bf61f6084df` | `4eb95ce6dac10f63a4cde2ecba77a364eada91bd7e2dbfa09892f982ef52fca8` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-notification-settings.jpg` | `c1d6bfdddb0e62925ab7f4994f2f603c13621694caa485b914080d10e4d6d9b2` | `3dea86e7f7fbf6874c9a7bc6f8cbe4f15c92d0f4b9da2446a79ec97bf6f45609` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-operational-dashboard-en.jpg` | `928c07b7c78d7472faec0fced979c104385e51d0fba396a1eacbe6cf9f01fa7d` | `d74d880992c8c6c5e9a41f5f66823eddd5c37eaa0a7bd0a1f0ff9679f0cf8469` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-operational-dashboard.jpg` | `6c60879e89ab4b8e96a6a0dbb47cf6e03dd3fc5e5ba40b7a1763f90fdaeef47c` | `5044df457e426d78c0b5986ffaa262b32099f50fab95577662072df36c2db999` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-organization-settings-en.jpg` | `f8edd0af93d9b721a9c8596028e19bdbc4087ffea1ab8f89df04079952128e51` | `228f4b628e34fd32b5c75e7e42b6d173c18cff77ac1c642e001bb7d6adfcc715` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-organization-settings.jpg` | `0dfe433e42f24e1f19c77b202a582e4d8fcc5fc30324f6728dbbabc96a638609` | `f69d595700a8720d8fb8988c0761298d991f384582dcc16ec97323f9533b6f82` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-profile-settings-en.jpg` | `9d388f2e4f2209b259d9dba327cfa991e8089309016a76edc5bf1b39fddd344f` | `20b905e7af3c7bf4322f61fcaa7308f467c8e0f7228c9fc26451cf31650a667c` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-profile-settings.jpg` | `a42615c427e44b54a276db8f1fdb3cb2ef0bfd50e58a36c686ed9f901f3dd30d` | `720464e987dc0f129da8f889bad552379e64068897da6b20c56301a2e426c6fb` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-record-create-en.jpg` | `d0afea363a2c948489d00b63a17712f0524bf3eff8c0e5f415d14778dd2399d7` | `efacad3fb913310125d4daa0fd1c1697e0b455b97e956e34964a11a26121ded1` | 枠と表示範囲、main 由来の英語文言 |
| `site/public/gallery-images/pages-record-create.jpg` | `fd38cdfb3b135cabc2388dbb08cd7d4aa9664d9083ed0bdd7e88796617fd901b` | `9d85c12121ad0b531526aa51f10f34afd9067ec3d8f6509b2e68d76e7d043bc5` | 枠と表示範囲 |
| `site/public/gallery-images/pages-record-detail-en.jpg` | `1e14bdfa0ed558b8145c4b239ba74f1c967b21319dbb0a31db0fc8eee87b0799` | `605d9e1afd3ebae9485eac42802f00cb51ee15f1373d7eccbee9fcb2ed02f149` | 枠と表示範囲 |
| `site/public/gallery-images/pages-record-detail.jpg` | `2ed49cfd02f9a073aad6a270c2047ddac24fe10bb943843395fc913578f2ca3f` | `6736f948dfc5550e78f4873912c38db4b5fc379fe3569ba59834073b29b0be4a` | 枠と表示範囲 |
| `site/public/gallery-images/pages-record-edit-en.jpg` | `0afec0713b182d994eeadef43b2b876f25cfc6eeb6b37309241e0bc7a24390c2` | `8f7761dbf44faafdb9e17fbf842e47664ef199cdfd64fdca36a451c016499a01` | 枠と表示範囲 |
| `site/public/gallery-images/pages-record-edit.jpg` | `709fc1d3fc009940885fbd2f82d741a9819df478fdbffab7105ddadd37a655fa` | `b18803a6ab2bb9b85a7ead6356c056f3434b952c4715b8cc5c123d989e35ab26` | 枠と表示範囲 |
| `site/public/gallery-images/pages-role-management-en.jpg` | `67ffd52b57e576fa2434263d4ac4d30d13f2293cc5ace1b27c86ca79fa333c48` | `3e290442adf26c9cec4cf276d343a8b868600a6cc8ba1ae9f5b308cd76e29071` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-role-management.jpg` | `b1e6b39eb0fe16f00fbf30a5d69e887a62a358ade95930e87e0b662937904722` | `852ce395176c8fcb5fca8d7a67e5d37357ce3f14c58e3afb1606e5307992f824` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-sign-in-en.jpg` | `5538ba1c1edb1ab8b04d322fc296a1d912e145dad7412c7a94b5172edd9d525e` | `4c1d0ac0574d5da56fdd460e78184027f1eb97fee110a606515700dea546c4bc` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-sign-in.jpg` | `1df690d22b3394f80982ad0e211202aa05fd40a3eaad6aa7120096a1d62ce2c0` | `0c5bb58f3bf4390c57a7d4c4dfc349008d1a0d91ed16f120fd0b295ae7c178bf` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-sign-up-en.jpg` | `55716084955ca37038d6c343bebd8281d57820e822c343dc1b4cf7052dd1a9c1` | `b3d0bfed61461c890e389956543eaf7e8c17507d5ac18f6b8ec63ff2b2b3f4ce` | 枠と表示範囲 |
| `site/public/gallery-images/pages-sign-up.jpg` | `184bbee4c1ea7b7b7185d2b340c74c7d3dfd9a0eb67d7138a206e8936e5fdebf` | `78f6972ee9bbe85d2d095021b5e34c21487102c634ff9bbadad6529d3ad6add4` | 枠と表示範囲 |
| `site/public/gallery-images/pages-strategic-dashboard-en.jpg` | `597429991e2e13bfc8c16615a9808e5803dfaafbd7e6fe928a1316eea706e5c0` | `6c3ad77067e4fba1830c4928ad319c634703fdefcbcdbfde5d33a6e4c53ae8d5` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/pages-strategic-dashboard.jpg` | `630da975f4ae34533e4654178a1e1aa9d298ae260132a4119f52c953bbf9c9f6` | `609aa2c4ced7a4dd0c8884da08b737f52a9eb14437f0bab9cec722bfd438b353` | 枠と表示範囲、常時表示の文の削除 |
| `site/public/gallery-images/reference-app.jpg` | `a402094181362f11d423b2b889603e58086a19a6a2788a3cd333dd8e44aecdec` | `7b48f1747111e6c801ae04f333004cdc4f344b4a08e0aed76868f12e5ae45c39` | 枠と表示範囲、常時表示の文の削除 |

現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `c84e2599f083ab22f804f417ae7dba3583c98349c4538553fd1fe439847026bb`（置換前は `7463d6184c4a75898c40a82b487eb130ea0d53441477967cad3907dd70ea42c0`）。

新旧41組を並べて目視した。41件すべてで、PR #51 の Gallery 枠の変更により画像は1440×761から1440×755になり、旧画像の下端にあった約25pxの白い帯がなくなって表示範囲が変わった。27件では、このブランチで削除した常時表示の文が新画像に写っていない（一部の英語画像には main に先に入っていた英語文言の変更も写る）。Contract Registration 英語と Record Create 英語の2件の文の差は、main に先に入っていた英語文言の変更だけによる。残る12件の差は枠と表示範囲だけ。置換前41件の原バイト、両 run の証拠一式と適用記録は、リポジトリ外の管理証拠に保管した。

撮影は共有 lock を70秒待って取得し、終了後 exit 0 で解放した。専用 port 5199 の listener は終了後0件。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## 掲載画像の下端の調整（2026-12-14）

この節の「現行」は、2026-12-15 の撮影の前を指す。41件は[後節](#gallery-のカードの空きと保存の途中の状態の解消2026-12-15)の撮影で置換した（1件はバイト一致）。

前節の41件は Gallery 枠の下端で終わり、表の行、入力の項目、指標の行、グラフの途中で切れる画像があった（公開サイトの確認での指摘）。`capture-gallery.mjs` に、各画像を区切り（節の間、または完全な行の後）で終える処理を加えた（コミット `b2151ed`。規則は `site/scripts/gallery-capture-evidence.mjs` の `galleryFrameCut`、説明は [Gallery](gallery.md#published-images)）。画像の寸法は1440×755のままで、区切りより下の内容を撮影の前に `visibility: hidden` にする。固定 HEAD `b2151ed1052497800b5f413983aee462e27b80f7` の clean tree から、locale ごとに全件を撮影した。撮影の前に、無視対象の生成物 `scripts/diagrams/__pycache__/` を削除した。

日本語 run `2026-12-14T12-13-56-872Z-ja-6164f185` は21 JPEG、manifest SHA-256 `934a758485299dfac0a2724e08ef4e1e7e79cb7da622e4882d12bcf125b4352d`、network SHA-256 `fc36e4fc37e435f7c77781d92b94d8f0f77ef070171c2efe95da813e2251b07d`、294 GET / 294 HTTP 200。英語 run `2026-12-14T12-14-46-548Z-en-11e2a397` は20 JPEG、manifest SHA-256 `43b1c30fbb205f6c30b7650a6772a0a112c85abf4b9286517171b34197269064`、network SHA-256 `038e8d0f56baf89314375c768162c2e05644a9fcd2421c5c1b952aacbc1368f7`、280 GET / 280 HTTP 200。両 run の固定 HEAD と build / 配信 digest `d2bca4578d5453fcadf0c63a5712a25f547620abbe21c345b2877796b0ee24ee`（1474ファイル）は一致し、失敗・遮断・HTTP エラー・ページのエラーは各0。各 manifest の `framing` に、項目ごとの区切りの位置、区切りを動かした理由、隠した要素の数を記録した。Notification Settings の日英2件は、区切りが領域の35%より上になるため枠の下端のままにした（下端は「セキュリティ」の行の後で、行は完全に写っている）。

両 run を確認したあと `node site/scripts/apply-gallery-capture.mjs <日本語 run> <英語 run>` を実行した。出力は `Applied 41 Gallery JPEGs from fixed head b2151ed1052497800b5f413983aee462e27b80f7`、適用記録は無視対象の `site/screenshots/gallery-apply/a0f8ec60-b2b3-46ad-bed5-b54f15cdab34/apply.json`（status `applied`、completedAt `2026-12-14T12:17:37.460Z`）。

| Gallery JPEG（各1440×755） | 現行 SHA-256 | 置換前 SHA-256 | 新旧を並べて目視した差 |
| --- | --- | --- | --- |
| `site/public/gallery-images/pages-account-recovery-en.jpg` | `61636ff1f2b5109dcf1a784706f71aa5d2e15987f471876e2d9661db011fc898` | `61636ff1f2b5109dcf1a784706f71aa5d2e15987f471876e2d9661db011fc898` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-account-recovery.jpg` | `a4ee63ba4598df0d6d601538af6d25b25325fb5e593ba7115d4d5ddbb938dd99` | `a4ee63ba4598df0d6d601538af6d25b25325fb5e593ba7115d4d5ddbb938dd99` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-analysis-overview-en.jpg` | `7eae17a942df599b0a6187f54865b4e08c729f578a4baccce6061d2501a25099` | `ea99790f7f84f330c6483ee1e32d53af5b23f051423345af5ac9d849348572e3` | 下端で切れていた推移の節（見出し、操作、グラフ）を隠した |
| `site/public/gallery-images/pages-analysis-overview.jpg` | `37c3b55729313ab865fd99c6d4faf88b5e165aede5d6a8d7ec4249318b1a9a2f` | `b3a3e6bb9220c16b02907c15f7e05ecd8fd54aacafe4ef5901682bd06b8a665f` | 下端で切れていた推移の節（見出し、操作、グラフ）を隠した |
| `site/public/gallery-images/pages-comparison-report-en.jpg` | `725c4a9900a987d2b3075918a9a50eadce371125b724caf0ae4825f27f2ac8b9` | `66753d6761c3065ace4806ae438c9f58c2239e74982b53460c41a29499114824` | 下端で切れていた推移の節（見出し、操作、グラフ）を隠した |
| `site/public/gallery-images/pages-comparison-report.jpg` | `2a398e2ecd9783284eec7e55aaec4d2a07876aaaa2d41bd899c7000433288bb8` | `61a236015be006d4b8297ddb36c52e37fe55b17f54db4e35b3fdcf647b144e23` | 下端で切れていた推移の節（見出し、操作、グラフ）を隠した |
| `site/public/gallery-images/pages-contract-registration-en.jpg` | `82c44efd6e76d964a0167b0297518575c9de7f4ace4e772e8788966b98716174` | `82c44efd6e76d964a0167b0297518575c9de7f4ace4e772e8788966b98716174` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-contract-registration.jpg` | `d415a7b129f7cc57a118cfb0481393addd3e0a0b407ed3b64c8c3dbc4b72fad6` | `d415a7b129f7cc57a118cfb0481393addd3e0a0b407ed3b64c8c3dbc4b72fad6` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-data-list-en.jpg` | `08b477bc2ba0dbcf69bf2656e67a59c0aa2d4f26fb9f43135f92dd5ff9b79b6c` | `c5650f08752dc2c1fef8df8bc65e532da16f14e3629fa65509e6ddff8762a110` | 下端で切れていた表の行を隠した |
| `site/public/gallery-images/pages-data-list.jpg` | `20710c1c496df8997e4ab79814843422840a9e39c90855c232a5300279260e0a` | `f2b480a3d33b66f328ffd59202357ff8f58842b402c5e15af0a66e0e3ec0be98` | 下端で切れていた表の行を隠した |
| `site/public/gallery-images/pages-drill-down-detail-en.jpg` | `e3d90b3b79b750e76adb5c8ea52091841a3009019af726e49088a1a641f74c9f` | `610798c04dd7c5250b381ad7132b79502c5ded388e69eeafb04626100f52f50a` | 下端で切れていた表の行を隠した |
| `site/public/gallery-images/pages-drill-down-detail.jpg` | `f84986d1ea07d09b1c7e26e30d8a1f82d965441199bf9aed82e6c29868d9b7df` | `fb0dd7fb4b037ed60f2c290f16129a66e91f3449f3bfe6b2eb2a8e124db2cdb8` | 下端で切れていた表の行を隠した |
| `site/public/gallery-images/pages-import-en.jpg` | `0e26402ac025bc4226f2ea71cc2a421e69ece221d66f401b3df0a3683e32b0ed` | `f0bceb0eeaaebd624971d693eec6e6346d04998e00a6c7dc677f7466ebadc000` | 下端で切れていた検証用の操作の枠を隠した |
| `site/public/gallery-images/pages-import.jpg` | `989315b625a154195fe9ef78f705a3f64f4adfc6513710fe92d5647b78238b9f` | `563450848016c50893de8aff38ddb0c537f788089896c43ca0fd247089194b02` | 下端で切れていた検証用の操作の枠を隠した |
| `site/public/gallery-images/pages-initial-setup-en.jpg` | `b959c2bf44a9a381ae4078dd5195b555e9d5bcebbf59634cd2e61f016a905cf1` | `b959c2bf44a9a381ae4078dd5195b555e9d5bcebbf59634cd2e61f016a905cf1` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-initial-setup.jpg` | `87c9df4ab54f27677bbd8a6a6566d4cfac3a166468b6681dd4e87f0d8d0740af` | `87c9df4ab54f27677bbd8a6a6566d4cfac3a166468b6681dd4e87f0d8d0740af` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-member-management-en.jpg` | `3bfbe1943e48af77ed2c8fd97a05f560937a4b2405d674a5cd1cbdaebc5f31f8` | `4027f3c5be79f97e749ce66718e5efe763dffaad475578d0b40d5f5205d171b6` | 下端で切れていた表の行を隠した |
| `site/public/gallery-images/pages-member-management.jpg` | `09a367432747ba923f81730f5944a806908a1ee09116d4b6d2476002fef84a77` | `c83ffe69a246315c6850d4541de06b977f7c2e45d0747a2b872053c4d3a08808` | 下端で切れていた表の行を隠した |
| `site/public/gallery-images/pages-notification-settings-en.jpg` | `f81acd9e586c74e912095ed181bce2ae1344b5ac7cbe3844bcac6bf61f6084df` | `f81acd9e586c74e912095ed181bce2ae1344b5ac7cbe3844bcac6bf61f6084df` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-notification-settings.jpg` | `c1d6bfdddb0e62925ab7f4994f2f603c13621694caa485b914080d10e4d6d9b2` | `c1d6bfdddb0e62925ab7f4994f2f603c13621694caa485b914080d10e4d6d9b2` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-operational-dashboard-en.jpg` | `928c07b7c78d7472faec0fced979c104385e51d0fba396a1eacbe6cf9f01fa7d` | `928c07b7c78d7472faec0fced979c104385e51d0fba396a1eacbe6cf9f01fa7d` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-operational-dashboard.jpg` | `6c60879e89ab4b8e96a6a0dbb47cf6e03dd3fc5e5ba40b7a1763f90fdaeef47c` | `6c60879e89ab4b8e96a6a0dbb47cf6e03dd3fc5e5ba40b7a1763f90fdaeef47c` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-organization-settings-en.jpg` | `c4ee745f7419f18983818c932e969bf8bec5310a819ac3fbb1d115309265d2db` | `f8edd0af93d9b721a9c8596028e19bdbc4087ffea1ab8f89df04079952128e51` | 下端で切れていた業務時間の項目を隠した |
| `site/public/gallery-images/pages-organization-settings.jpg` | `9a3808dc1bea8f01a291ed4a3a67cb8e870237a7e898ae9bb539ecf9e43dd87b` | `0dfe433e42f24e1f19c77b202a582e4d8fcc5fc30324f6728dbbabc96a638609` | 下端で切れていた業務時間の項目を隠した |
| `site/public/gallery-images/pages-profile-settings-en.jpg` | `18cd284e22bdf3ed82a535220eb0779d6fda2ba2c5706befc2faea43bdc1be2f` | `9d388f2e4f2209b259d9dba327cfa991e8089309016a76edc5bf1b39fddd344f` | 下端で切れていた一覧の表示の密度の項目を隠した |
| `site/public/gallery-images/pages-profile-settings.jpg` | `8d01b806641ac25827f785974e179a9b8eb8d1a0321edfcc5c6766e03dad8f35` | `a42615c427e44b54a276db8f1fdb3cb2ef0bfd50e58a36c686ed9f901f3dd30d` | 下端で切れていた一覧の表示の密度の項目を隠した |
| `site/public/gallery-images/pages-record-create-en.jpg` | `2032fbfd8e1229f8a1de9d9a6e491f765fa683d1deb4dbdb8cf084813a2505a2` | `d0afea363a2c948489d00b63a17712f0524bf3eff8c0e5f415d14778dd2399d7` | 下端に上辺だけ写っていた検証用の操作の枠を隠した |
| `site/public/gallery-images/pages-record-create.jpg` | `5ea8479f119eab24038575111bb3c2eda5a8b734485fcb025d154664bce92016` | `fd38cdfb3b135cabc2388dbb08cd7d4aa9664d9083ed0bdd7e88796617fd901b` | 下端に上辺だけ写っていた検証用の操作の枠を隠した |
| `site/public/gallery-images/pages-record-detail-en.jpg` | `42a6520f6b1986655c609054845241556da9056145a7f39e8099cc98038826d8` | `1e14bdfa0ed558b8145c4b239ba74f1c967b21319dbb0a31db0fc8eee87b0799` | 内容が写らない「契約」の見出しの行を隠した |
| `site/public/gallery-images/pages-record-detail.jpg` | `90d9bcb543d9e14445eafdc0ef7a233146301117e7db0bc7b3b7ec2d47eaa850` | `2ed49cfd02f9a073aad6a270c2047ddac24fe10bb943843395fc913578f2ca3f` | 内容が写らない「契約」の見出しの行を隠した |
| `site/public/gallery-images/pages-record-edit-en.jpg` | `0afec0713b182d994eeadef43b2b876f25cfc6eeb6b37309241e0bc7a24390c2` | `0afec0713b182d994eeadef43b2b876f25cfc6eeb6b37309241e0bc7a24390c2` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-record-edit.jpg` | `709fc1d3fc009940885fbd2f82d741a9819df478fdbffab7105ddadd37a655fa` | `709fc1d3fc009940885fbd2f82d741a9819df478fdbffab7105ddadd37a655fa` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-role-management-en.jpg` | `a5e2213d7d5d0a8f4717af8bebd0187e4e422248ca4b0608e77ecf7a26a5d178` | `67ffd52b57e576fa2434263d4ac4d30d13f2293cc5ace1b27c86ca79fa333c48` | 下端で切れていた「Members」の行を隠した |
| `site/public/gallery-images/pages-role-management.jpg` | `06fd908874bbc3d526a2b1b49b9f79c31a29385d856e400cf639d046bfb1c4c9` | `b1e6b39eb0fe16f00fbf30a5d69e887a62a358ade95930e87e0b662937904722` | 下端の 8×3px だけ（次の行の上端。画素値の差は最大 3/255） |
| `site/public/gallery-images/pages-sign-in-en.jpg` | `5538ba1c1edb1ab8b04d322fc296a1d912e145dad7412c7a94b5172edd9d525e` | `5538ba1c1edb1ab8b04d322fc296a1d912e145dad7412c7a94b5172edd9d525e` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-sign-in.jpg` | `1df690d22b3394f80982ad0e211202aa05fd40a3eaad6aa7120096a1d62ce2c0` | `1df690d22b3394f80982ad0e211202aa05fd40a3eaad6aa7120096a1d62ce2c0` | バイト一致（下端は区切りで終わっていた） |
| `site/public/gallery-images/pages-sign-up-en.jpg` | `85f875143b48ad35ce857d691530f97b1fbe23aaf4e7598ad192487823062947` | `55716084955ca37038d6c343bebd8281d57820e822c343dc1b4cf7052dd1a9c1` | 下端で切れていた検証用の環境の枠を隠した |
| `site/public/gallery-images/pages-sign-up.jpg` | `988f7854fd60c3e74888aef4a716f4906038719352955dd2e02e7554aebb2fc7` | `184bbee4c1ea7b7b7185d2b340c74c7d3dfd9a0eb67d7138a206e8936e5fdebf` | 下端で切れていた検証用の環境の枠を隠した |
| `site/public/gallery-images/pages-strategic-dashboard-en.jpg` | `6c82079bfa04f74adfbd27bcc9f1ac6435118cf50b885056c01966ca2a8651b2` | `597429991e2e13bfc8c16615a9808e5803dfaafbd7e6fe928a1316eea706e5c0` | 下端で切れていた指標の行を隠した |
| `site/public/gallery-images/pages-strategic-dashboard.jpg` | `549f32bb3e0d637b2c5d5c66853f826edbc1c146cb516696203d496608ebbe4d` | `630da975f4ae34533e4654178a1e1aa9d298ae260132a4119f52c953bbf9c9f6` | 下端で切れていた指標の行を隠した |
| `site/public/gallery-images/reference-app.jpg` | `a402094181362f11d423b2b889603e58086a19a6a2788a3cd333dd8e44aecdec` | `a402094181362f11d423b2b889603e58086a19a6a2788a3cd333dd8e44aecdec` | バイト一致（下端は区切りで終わっていた） |

現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `d1e4573e1f2f43eed05ff5c23c773ae95123102f2c3d3d0f6c92a1fb4089b935`（置換前は `c84e2599f083ab22f804f417ae7dba3583c98349c4538553fd1fe439847026bb`）。

新旧41組を並べて目視した。26件は画素が変わり、どれも下端で切れていた内容が隠れ、区切りの後の余白で終わる。15件は前節の撮影とバイト一致した。置換前41件の原バイト、両 run の証拠一式と適用記録は、リポジトリ外の管理証拠に保管した。

撮影は共有 lock を624秒待って取得し、終了後 exit 0 で解放した。その前の1回目の撮影は `GALLERY_CAPTURE_PORT=5297` で行い、preview の枠がこの origin を受け付けず（`Invalid preview host or sandbox`）、画像を作らずに失敗した（適用していない）。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## Gallery のカードの空きと保存の途中の状態の解消（2026-12-15）

この節の「現行」は、2026-12-15 の2回目の撮影の前を指す。41件は[後節](#検証用の操作の除外と期間の経過の行2026-12-15)の撮影で置換した（34件はバイト一致）。

前節の41件は各1440×755で、Gallery のカード（16:10、左上から表示）では、区切りより下の空きが画像の高さの48%（Comparison Report）、34%（Analysis Overview）、23%（Strategic Dashboard）を占めていた（PR #72 の差分レビューの指摘）。Record Edit の2件は会社名の確認の途中（保存のボタンが無効）を写し、英語の保存のボタンは「save」だった。`capture-gallery.mjs` を次のように変えた（コミット `0012f07`、`4076dcd`、`26b8a1d`。説明は [Gallery](gallery.md#published-images)）：区切りより下の空きが20%を超える場合に枠を10pxずつ高くする（1020pxまで）。900pxを超える枠は1440×900に縮小する。下端の sticky / fixed の操作の行の上端で区切る。保存を止める注記の確認の途中が1.5秒出ない状態を待つ。main `e4f6edc`（PR #81 の Record Edit の会社名の確認を含む）を取り込んだ固定 HEAD `26b8a1d001382fda564c31ba02eb23617a5b7456` の clean tree から、locale ごとに全件を撮影した。

日本語 run `2026-12-14T20-39-17-663Z-ja-f4a87fd5` は21 JPEG、manifest SHA-256 `5c61d12d81052f57ca141344484ff9538c8ecb8f1b0d3f1a90e3dc482c22a195`、network SHA-256 `d504451f31bb55ef46c8bb037b4454bc4b97cdea1669a7c09d0ede3cc11961b9`、294 GET / 294 HTTP 200。英語 run `2026-12-14T20-40-36-464Z-en-bdcff242` は20 JPEG、manifest SHA-256 `20e13a6051b7d55a72496ae0c380b14692fac93585d55c8d77d49c6e67ae648f`、network SHA-256 `0336c2aef09c659210e2435a6e93c277d5a2034abf19aad2aab988f735d60efa`、280 GET / 280 HTTP 200。両 run の固定 HEAD と build / 配信 digest `1562c631526f27c3af8e9a600b2c1f066fd760b4b50a1e4bd48f980b7dd5b193`（1474ファイル）は一致し、失敗・遮断・HTTP エラー・ページのエラーは各0。各 manifest の `listingFrame` に高さの規則、各項目の `framing` に試した高さと空きの割合、`card` に縮小の倍率、内容の幅、右の余白、背景色、縮小前の PNG の寸法と SHA-256 を記録した。

両 run を確認したあと `node site/scripts/apply-gallery-capture.mjs <日本語 run> <英語 run>` を実行した。出力は `Applied 41 Gallery JPEGs from fixed head 26b8a1d001382fda564c31ba02eb23617a5b7456`、適用記録は無視対象の `site/screenshots/gallery-apply/ccc759a6-be3f-4018-92cd-d71925e5fd5c/apply.json`（status `applied`、completedAt `2026-12-14T20:43:37.636Z`）。

| Gallery JPEG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧を並べて目視した差 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-account-recovery-en.jpg` | 1440×755 | `bc3888e1a5b3ff9b055fa0ea8eee69df1e7a545f43c70751ffd169250ea2e930` | `61636ff1f2b5109dcf1a784706f71aa5d2e15987f471876e2d9661db011fc898` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-account-recovery.jpg` | 1440×755 | `36f936d6c060f1b68c78861686b41c3441f3894ca8d509002229b70e9b02a5cd` | `a4ee63ba4598df0d6d601538af6d25b25325fb5e593ba7115d4d5ddbb938dd99` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-analysis-overview-en.jpg` | 1440×900（置換前 1440×755） | `ff56b7ef2871fca98e26397082de6612a4e185c8811910a15f8f62304a7ae4e4` | `7eae17a942df599b0a6187f54865b4e08c729f578a4baccce6061d2501a25099` | 推移の節（見出し、操作、グラフ）まで写した。975pxの枠を1440×900に縮小し、右の111pxを背景色で埋めた |
| `site/public/gallery-images/pages-analysis-overview.jpg` | 1440×900（置換前 1440×755） | `bab8cbd5d4f54122f35d80fbae1ea5b0e9c1c43adc272666e579d5cfd6b2c9b8` | `37c3b55729313ab865fd99c6d4faf88b5e165aede5d6a8d7ec4249318b1a9a2f` | 推移の節（見出し、操作、グラフ）まで写した。955pxの枠を1440×900に縮小し、右の83pxを背景色で埋めた |
| `site/public/gallery-images/pages-comparison-report-en.jpg` | 1440×855（置換前 1440×755） | `a96218a12f499605b0c6bc5e48d3fe642f04828c230444df95f9abbf893bbcbb` | `725c4a9900a987d2b3075918a9a50eadce371125b724caf0ae4825f27f2ac8b9` | 推移の節（見出し、操作、グラフ、凡例）まで写した（枠の高さ855px） |
| `site/public/gallery-images/pages-comparison-report.jpg` | 1440×815（置換前 1440×755） | `d0b2411ba14afe1a36aaf78879a92e5330f47412fbebc5d59f73dcc59d18a30a` | `2a398e2ecd9783284eec7e55aaec4d2a07876aaaa2d41bd899c7000433288bb8` | 推移の節（見出し、操作、グラフ、凡例）まで写した（枠の高さ815px） |
| `site/public/gallery-images/pages-contract-registration-en.jpg` | 1440×755 | `a31cc2c8a7096dcc6434910f5d6f56be7293efa1e38ccff608717295e51661ac` | `82c44efd6e76d964a0167b0297518575c9de7f4ace4e772e8788966b98716174` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-contract-registration.jpg` | 1440×755 | `736dc4458848a20bf8248d45f09e38deb3037c8a0c0a73a0ec50f72603dfb9ae` | `d415a7b129f7cc57a118cfb0481393addd3e0a0b407ed3b64c8c3dbc4b72fad6` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-data-list-en.jpg` | 1440×755 | `7a054f83bf1934256723a7da7206e22bd688e4160c312107fdd61a2d7b8df3da` | `08b477bc2ba0dbcf69bf2656e67a59c0aa2d4f26fb9f43135f92dd5ff9b79b6c` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-data-list.jpg` | 1440×755 | `28e5db5208cbfa3abef829d43a2bb252f32e0e289010477331877ed098395b45` | `20710c1c496df8997e4ab79814843422840a9e39c90855c232a5300279260e0a` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-drill-down-detail-en.jpg` | 1440×755 | `4adc2ca5cfb31638e2fa01b65c9ea9b2f3938c6c932f2d84cbc1936cb9315038` | `e3d90b3b79b750e76adb5c8ea52091841a3009019af726e49088a1a641f74c9f` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-drill-down-detail.jpg` | 1440×755 | `2c8247ea0d38cfbd7a241060238777f86e6c4db87e4d28c40c096982c50b19fe` | `f84986d1ea07d09b1c7e26e30d8a1f82d965441199bf9aed82e6c29868d9b7df` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-import-en.jpg` | 1440×755 | `d56598e587667cbe23d645216c89e82460f436070e0bd18239b0f850684b80cf` | `0e26402ac025bc4226f2ea71cc2a421e69ece221d66f401b3df0a3683e32b0ed` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-import.jpg` | 1440×755 | `5176e07c4e79d3e65497e20b01b85f090530d5b4ff7e7d15c3b3a7422c145bea` | `989315b625a154195fe9ef78f705a3f64f4adfc6513710fe92d5647b78238b9f` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-initial-setup-en.jpg` | 1440×755 | `a399536521fdb1df1a85133059a070523d83196b84f0be72e96e46efed6ba4de` | `b959c2bf44a9a381ae4078dd5195b555e9d5bcebbf59634cd2e61f016a905cf1` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-initial-setup.jpg` | 1440×755 | `190e614bb0c761b611fcc08519ae1aa097c7df9b595851d520d58d7644844d32` | `87c9df4ab54f27677bbd8a6a6566d4cfac3a166468b6681dd4e87f0d8d0740af` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-member-management-en.jpg` | 1440×755 | `31d252e54f250c0706e4bf9d9afb945d6443ed5ea3ebed3bd353bfcbf9ccf2a0` | `3bfbe1943e48af77ed2c8fd97a05f560937a4b2405d674a5cd1cbdaebc5f31f8` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-member-management.jpg` | 1440×755 | `93cb5a6de1b43f0ad4ae8a9934730d1b798af8da77abfcd21a4fe1f18fd1fb38` | `09a367432747ba923f81730f5944a806908a1ee09116d4b6d2476002fef84a77` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-notification-settings-en.jpg` | 1440×755 | `c347f7085795e3e5a7d4c7f2804241c634da3c6580bc45807434ed94b7b0ac7d` | `f81acd9e586c74e912095ed181bce2ae1344b5ac7cbe3844bcac6bf61f6084df` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-notification-settings.jpg` | 1440×755 | `054729e112a101279f0377af6a7cbd2b508334c954298dc08a1e3d370e885c43` | `c1d6bfdddb0e62925ab7f4994f2f603c13621694caa485b914080d10e4d6d9b2` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-operational-dashboard-en.jpg` | 1440×755 | `0a9ac311a4bb0b7672d3447f1db7d71d604426a5f400b3d8ecc20235c6dccfd7` | `928c07b7c78d7472faec0fced979c104385e51d0fba396a1eacbe6cf9f01fa7d` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-operational-dashboard.jpg` | 1440×755 | `1782e3bbcc65b720ced81d4fe25dc6911e4d642314cb598cd91de77886255c1c` | `6c60879e89ab4b8e96a6a0dbb47cf6e03dd3fc5e5ba40b7a1763f90fdaeef47c` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-organization-settings-en.jpg` | 1440×755 | `4360e6701a2a26259e18af9cae942e2437d21402f818d0a0f4f20e728b731b34` | `c4ee745f7419f18983818c932e969bf8bec5310a819ac3fbb1d115309265d2db` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-organization-settings.jpg` | 1440×755 | `ae759b71f24068d53d3fa5291b1fd7e39492747f74bb24c4e04d8cee2437edb5` | `9a3808dc1bea8f01a291ed4a3a67cb8e870237a7e898ae9bb539ecf9e43dd87b` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-profile-settings-en.jpg` | 1440×755 | `c35ba6c00756a5f1ad815bcebc4b40d9fdbe606f508b7b5169b957370f1c3bc2` | `18cd284e22bdf3ed82a535220eb0779d6fda2ba2c5706befc2faea43bdc1be2f` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-profile-settings.jpg` | 1440×755 | `cf92b167b8553ea39e3531a9f1ff518b5b43eae7c004f45f828db4a1ba675990` | `8d01b806641ac25827f785974e179a9b8eb8d1a0321edfcc5c6766e03dad8f35` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-record-create-en.jpg` | 1440×825（置換前 1440×755） | `9496f5b5a04448bf5c90b4f8d3a311c0a14bfa9810484a12b067043b8651a935` | `2032fbfd8e1229f8a1de9d9a6e491f765fa683d1deb4dbdb8cf084813a2505a2` | 検証用の操作の枠（閉じた状態）の下端まで写した（枠の高さ825px） |
| `site/public/gallery-images/pages-record-create.jpg` | 1440×825（置換前 1440×755） | `f37b71bdabc2137122e86b635a1239cde374470f4bb473469660aa999e7ad0f2` | `5ea8479f119eab24038575111bb3c2eda5a8b734485fcb025d154664bce92016` | 検証用の操作の枠（閉じた状態）の下端まで写した（枠の高さ825px） |
| `site/public/gallery-images/pages-record-detail-en.jpg` | 1440×755 | `e9b4a420518968c78b8c611601c3deac90390efc50508e896fb3c06c62261f96` | `42a6520f6b1986655c609054845241556da9056145a7f39e8099cc98038826d8` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-record-detail.jpg` | 1440×755 | `7930f1b42bdc80cf607da33d7db3e1b2a3885cae26bd206adf6e91e64bba8c94` | `90d9bcb543d9e14445eafdc0ef7a233146301117e7db0bc7b3b7ec2d47eaa850` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-record-edit-en.jpg` | 1440×755 | `540e57c829a494240b7cf670d81e5cd1765a7d7cbd1d93922c063ec68de1fe67` | `0afec0713b182d994eeadef43b2b876f25cfc6eeb6b37309241e0bc7a24390c2` | 会社名の確認が終わった状態（「Checking Company name」がない）。保存のボタンは「Save」。下端の保存の行に隠れていたメールアドレスの項目を隠した |
| `site/public/gallery-images/pages-record-edit.jpg` | 1440×755 | `7f15111fb287dd8e3a536389e58e185857f28953cf9a1c2f4eab6858f648ec93` | `709fc1d3fc009940885fbd2f82d741a9819df478fdbffab7105ddadd37a655fa` | 会社名の確認が終わった状態（「会社名を確認しています」がない）。下端の保存の行に隠れていたメールアドレスの項目を隠した |
| `site/public/gallery-images/pages-role-management-en.jpg` | 1440×755 | `636d7ae9204a87461a6024fc0e406f2bb37441b9bd03d1a060f97a7379116a9f` | `a5e2213d7d5d0a8f4717af8bebd0187e4e422248ca4b0608e77ecf7a26a5d178` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-role-management.jpg` | 1440×755 | `6296322bfc7058608945a30366780c68ad965d71365d3e1bc8f1f824587b1aad` | `06fd908874bbc3d526a2b1b49b9f79c31a29385d856e400cf639d046bfb1c4c9` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-sign-in-en.jpg` | 1440×755 | `5316f43885a0612d452f848163527aaf82007990be7a807600624842dfb2551a` | `5538ba1c1edb1ab8b04d322fc296a1d912e145dad7412c7a94b5172edd9d525e` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-sign-in.jpg` | 1440×755 | `2d35852442141e6d79006ab8fe7c4c39a1482787470b3c91815d19fa02cd1e30` | `1df690d22b3394f80982ad0e211202aa05fd40a3eaad6aa7120096a1d62ce2c0` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-sign-up-en.jpg` | 1440×755 | `0cb7ce0d98693dc388db1e2f2bc9ba926287fdba39f7e635be5e2b58e58f90ae` | `85f875143b48ad35ce857d691530f97b1fbe23aaf4e7598ad192487823062947` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-sign-up.jpg` | 1440×755 | `948bc66718ae9cf1aedd7bc2d9c9d429f6d5a64c78e56b300a0b781598d5a9dc` | `988f7854fd60c3e74888aef4a716f4906038719352955dd2e02e7554aebb2fc7` | 内容は同じ。枠の上端の位置が変わり、内容が1px上に移った（1px ずらして比べると、差が80/255を超える画素は0） |
| `site/public/gallery-images/pages-strategic-dashboard-en.jpg` | 1440×865（置換前 1440×755） | `8905aa59155a24f537205d3f615114ab276289a08b1306a7923f36dabdaad402` | `6c82079bfa04f74adfbd27bcc9f1ac6435118cf50b885056c01966ca2a8651b2` | 主要な指標の2行目まで写した（枠の高さ865px） |
| `site/public/gallery-images/pages-strategic-dashboard.jpg` | 1440×835（置換前 1440×755） | `91792dfb6e4cab607583b35bb1da64c742b0fadb78d80638c4aaccecd0cb2047` | `549f32bb3e0d637b2c5d5c66853f826edbc1c146cb516696203d496608ebbe4d` | 主要な指標の2行目まで写した（枠の高さ835px） |
| `site/public/gallery-images/reference-app.jpg` | 1440×755 | `a402094181362f11d423b2b889603e58086a19a6a2788a3cd333dd8e44aecdec` | `a402094181362f11d423b2b889603e58086a19a6a2788a3cd333dd8e44aecdec` | バイト一致 |

現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `3ebfb280abf15b4fb017b5a2bca0f372b7a794682b0f8ba24ae1ac8e7c82f6f0`（置換前は `d1e4573e1f2f43eed05ff5c23c773ae95123102f2c3d3d0f6c92a1fb4089b935`）。

新旧41組を並べて目視し、画素の差を測った。10件（Comparison Report、Analysis Overview、Strategic Dashboard、Record Create、Record Edit の日英）は表の説明のとおり内容が変わった。30件は内容が同じで、main の変更（PR #79、`site/src/gallery.tsx`。Gallery の詳細ページの見出しの下の本文を Reference Application 以外で示さない）により枠の上端の位置が変わり（今回の撮影では435.44px）、内容が1px上に移った。Reference Application の1件は前節の撮影とバイト一致した（詳細ページの本文を残している）。置換前41件の原バイト、両 run の証拠一式と適用記録は、リポジトリ外の管理証拠に保管した。

撮影は共有 lock を1310秒待って取得し、終了後 exit 0 で解放した。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## 検証用の操作の除外と期間の経過の行（2026-12-15）

この節の「現行」は、2026-12-15 の3回目の撮影の前を指す。main では41件を[後節](#カードの右側の切れの解消と-home-の再撮影2026-12-15)の撮影で置換した（バイト一致は0件）。item 47 のブランチの[後節](#英語の文言と比較の理由と凡例の印2026-12-15)の撮影（26件はバイト一致）は main に取り込まず、両方の変更を含む[後節](#英語の文言と比較の理由と凡例の印の全件撮影2026-12-15)の撮影で置き換えた。

前節の41件のうち、Record Create の2件（1440×825）は、空きを減らすために高くした枠の下端に、Preview の検証用の操作の枠（「検証用の操作（模擬のデータ。製品の画面ではありません）」、閉じた状態）を写していた。Contract Registration の2件も同じ枠を写していた（PR #72 の3回目の差分レビューの L3）。`capture-gallery.mjs` を、この枠（`[data-testid="reference-verify"]`）を含む領域をその上端で終えるように変えた（コミット `60845df`。説明は [Gallery](gallery.md#published-images)）。枠より下は、下端の固定の操作の行の下と同じく、撮影の前に `visibility: hidden` にする。空きの割合は隠した部分を含めて数えるため、枠を写すために高い枠を選ばない。あわせて、Registry の Metric の期間の経過の行から「・今日は途中」/ " · Today in progress" を削除した（コミット `0e52ac7`、同レビューの R2。Strategic Dashboard の日本語の画像では、解約率と売上の下のこの行が「途 / 中」で折り返していた）。main `92bc0e3`（PR #74）を取り込んだ固定 HEAD `03565989a23a34dfdce56ffafdd5bf523b44688c` の clean tree から、locale ごとに全件を撮影した。

日本語 run `2026-12-15T01-20-24-444Z-ja-1cabba55` は21 JPEG、manifest SHA-256 `e811bd4a6d3bb4f6033ac8172593dc6dd644350b4df38d5f5248dfd409b05f37`、network SHA-256 `9cf198118712118dca76e4e7b06a8548cbaefa20bf3c037ed75454ed67dbe01a`、294 GET / 294 HTTP 200。英語 run `2026-12-15T01-21-49-275Z-en-c4ce37e7` は20 JPEG、manifest SHA-256 `999804f73dd658bd1abf0c07f143485a558364dd179ff28e3fda758bdaa70d5b`、network SHA-256 `8a893c7e5584ee0ccf38c362cfa0bff737d612c613f23c3acc2c32ff7fa42c26`、280 GET / 280 HTTP 200。両 run の固定 HEAD と build / 配信 digest `055b0b7cb2cb622033eaa50172218230ae08dc9fcf42316444ee071b3bd8cae9`（1474ファイル）は一致し、失敗・遮断・HTTP エラー・ページのエラーは各0。各項目の `framing` の領域に、検証用の操作の上端で終えたこと（`endsAbove`）と、元の領域の下端（`blankBottom`）を記録した。

両 run を確認したあと `node site/scripts/apply-gallery-capture.mjs <日本語 run> <英語 run>` を実行した。出力は `Applied 41 Gallery JPEGs from fixed head 03565989a23a34dfdce56ffafdd5bf523b44688c`、適用記録は無視対象の `site/screenshots/gallery-apply/e0c01117-4645-40a8-af8e-82693247e6cf/apply.json`（status `applied`、completedAt `2026-12-15T01:25:19.961Z`）。

| Gallery JPEG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧を並べて目視した差 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-account-recovery-en.jpg` | 1440×755 | `bc3888e1a5b3ff9b055fa0ea8eee69df1e7a545f43c70751ffd169250ea2e930` | `bc3888e1a5b3ff9b055fa0ea8eee69df1e7a545f43c70751ffd169250ea2e930` | バイト一致 |
| `site/public/gallery-images/pages-account-recovery.jpg` | 1440×755 | `36f936d6c060f1b68c78861686b41c3441f3894ca8d509002229b70e9b02a5cd` | `36f936d6c060f1b68c78861686b41c3441f3894ca8d509002229b70e9b02a5cd` | バイト一致 |
| `site/public/gallery-images/pages-analysis-overview-en.jpg` | 1440×900 | `ff56b7ef2871fca98e26397082de6612a4e185c8811910a15f8f62304a7ae4e4` | `ff56b7ef2871fca98e26397082de6612a4e185c8811910a15f8f62304a7ae4e4` | バイト一致 |
| `site/public/gallery-images/pages-analysis-overview.jpg` | 1440×900 | `bab8cbd5d4f54122f35d80fbae1ea5b0e9c1c43adc272666e579d5cfd6b2c9b8` | `bab8cbd5d4f54122f35d80fbae1ea5b0e9c1c43adc272666e579d5cfd6b2c9b8` | バイト一致 |
| `site/public/gallery-images/pages-comparison-report-en.jpg` | 1440×855 | `a96218a12f499605b0c6bc5e48d3fe642f04828c230444df95f9abbf893bbcbb` | `a96218a12f499605b0c6bc5e48d3fe642f04828c230444df95f9abbf893bbcbb` | バイト一致 |
| `site/public/gallery-images/pages-comparison-report.jpg` | 1440×815 | `d0b2411ba14afe1a36aaf78879a92e5330f47412fbebc5d59f73dcc59d18a30a` | `d0b2411ba14afe1a36aaf78879a92e5330f47412fbebc5d59f73dcc59d18a30a` | バイト一致 |
| `site/public/gallery-images/pages-contract-registration-en.jpg` | 1440×755 | `56083182796bfc91404ea6c19e6e18109500daf803af0d181bef6ba55a2ce33b` | `a31cc2c8a7096dcc6434910f5d6f56be7293efa1e38ccff608717295e51661ac` | 検証用の操作の枠を隠した（画素が変わったのは、枠のあった y 648〜728 の範囲だけ）。フォームの下は Page の背景（空きの割合0.45。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-contract-registration.jpg` | 1440×755 | `5fb0ea33e55e643fb9bd888d535a5435bfbaee92fa177a8b699978a7c02607b1` | `736dc4458848a20bf8248d45f09e38deb3037c8a0c0a73a0ec50f72603dfb9ae` | 検証用の操作の枠を隠した（画素が変わったのは、枠のあった y 648〜728 の範囲だけ）。フォームの下は Page の背景（空きの割合0.45。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-data-list-en.jpg` | 1440×755 | `7a054f83bf1934256723a7da7206e22bd688e4160c312107fdd61a2d7b8df3da` | `7a054f83bf1934256723a7da7206e22bd688e4160c312107fdd61a2d7b8df3da` | バイト一致 |
| `site/public/gallery-images/pages-data-list.jpg` | 1440×755 | `28e5db5208cbfa3abef829d43a2bb252f32e0e289010477331877ed098395b45` | `28e5db5208cbfa3abef829d43a2bb252f32e0e289010477331877ed098395b45` | バイト一致 |
| `site/public/gallery-images/pages-drill-down-detail-en.jpg` | 1440×755 | `4adc2ca5cfb31638e2fa01b65c9ea9b2f3938c6c932f2d84cbc1936cb9315038` | `4adc2ca5cfb31638e2fa01b65c9ea9b2f3938c6c932f2d84cbc1936cb9315038` | バイト一致 |
| `site/public/gallery-images/pages-drill-down-detail.jpg` | 1440×755 | `2c8247ea0d38cfbd7a241060238777f86e6c4db87e4d28c40c096982c50b19fe` | `2c8247ea0d38cfbd7a241060238777f86e6c4db87e4d28c40c096982c50b19fe` | バイト一致 |
| `site/public/gallery-images/pages-import-en.jpg` | 1440×755 | `d56598e587667cbe23d645216c89e82460f436070e0bd18239b0f850684b80cf` | `d56598e587667cbe23d645216c89e82460f436070e0bd18239b0f850684b80cf` | バイト一致 |
| `site/public/gallery-images/pages-import.jpg` | 1440×755 | `5176e07c4e79d3e65497e20b01b85f090530d5b4ff7e7d15c3b3a7422c145bea` | `5176e07c4e79d3e65497e20b01b85f090530d5b4ff7e7d15c3b3a7422c145bea` | バイト一致 |
| `site/public/gallery-images/pages-initial-setup-en.jpg` | 1440×755 | `a399536521fdb1df1a85133059a070523d83196b84f0be72e96e46efed6ba4de` | `a399536521fdb1df1a85133059a070523d83196b84f0be72e96e46efed6ba4de` | バイト一致 |
| `site/public/gallery-images/pages-initial-setup.jpg` | 1440×755 | `190e614bb0c761b611fcc08519ae1aa097c7df9b595851d520d58d7644844d32` | `190e614bb0c761b611fcc08519ae1aa097c7df9b595851d520d58d7644844d32` | バイト一致 |
| `site/public/gallery-images/pages-member-management-en.jpg` | 1440×755 | `31d252e54f250c0706e4bf9d9afb945d6443ed5ea3ebed3bd353bfcbf9ccf2a0` | `31d252e54f250c0706e4bf9d9afb945d6443ed5ea3ebed3bd353bfcbf9ccf2a0` | バイト一致 |
| `site/public/gallery-images/pages-member-management.jpg` | 1440×755 | `93cb5a6de1b43f0ad4ae8a9934730d1b798af8da77abfcd21a4fe1f18fd1fb38` | `93cb5a6de1b43f0ad4ae8a9934730d1b798af8da77abfcd21a4fe1f18fd1fb38` | バイト一致 |
| `site/public/gallery-images/pages-notification-settings-en.jpg` | 1440×755 | `c347f7085795e3e5a7d4c7f2804241c634da3c6580bc45807434ed94b7b0ac7d` | `c347f7085795e3e5a7d4c7f2804241c634da3c6580bc45807434ed94b7b0ac7d` | バイト一致 |
| `site/public/gallery-images/pages-notification-settings.jpg` | 1440×755 | `054729e112a101279f0377af6a7cbd2b508334c954298dc08a1e3d370e885c43` | `054729e112a101279f0377af6a7cbd2b508334c954298dc08a1e3d370e885c43` | バイト一致 |
| `site/public/gallery-images/pages-operational-dashboard-en.jpg` | 1440×755 | `0a9ac311a4bb0b7672d3447f1db7d71d604426a5f400b3d8ecc20235c6dccfd7` | `0a9ac311a4bb0b7672d3447f1db7d71d604426a5f400b3d8ecc20235c6dccfd7` | バイト一致 |
| `site/public/gallery-images/pages-operational-dashboard.jpg` | 1440×755 | `1782e3bbcc65b720ced81d4fe25dc6911e4d642314cb598cd91de77886255c1c` | `1782e3bbcc65b720ced81d4fe25dc6911e4d642314cb598cd91de77886255c1c` | バイト一致 |
| `site/public/gallery-images/pages-organization-settings-en.jpg` | 1440×755 | `4360e6701a2a26259e18af9cae942e2437d21402f818d0a0f4f20e728b731b34` | `4360e6701a2a26259e18af9cae942e2437d21402f818d0a0f4f20e728b731b34` | バイト一致 |
| `site/public/gallery-images/pages-organization-settings.jpg` | 1440×755 | `ae759b71f24068d53d3fa5291b1fd7e39492747f74bb24c4e04d8cee2437edb5` | `ae759b71f24068d53d3fa5291b1fd7e39492747f74bb24c4e04d8cee2437edb5` | バイト一致 |
| `site/public/gallery-images/pages-profile-settings-en.jpg` | 1440×755 | `c35ba6c00756a5f1ad815bcebc4b40d9fdbe606f508b7b5169b957370f1c3bc2` | `c35ba6c00756a5f1ad815bcebc4b40d9fdbe606f508b7b5169b957370f1c3bc2` | バイト一致 |
| `site/public/gallery-images/pages-profile-settings.jpg` | 1440×755 | `cf92b167b8553ea39e3531a9f1ff518b5b43eae7c004f45f828db4a1ba675990` | `cf92b167b8553ea39e3531a9f1ff518b5b43eae7c004f45f828db4a1ba675990` | バイト一致 |
| `site/public/gallery-images/pages-record-create-en.jpg` | 1440×755（置換前 1440×825） | `d789fab1f352997c1ef415c7e6d2e44d87383df8092ee5aeb880e4479360634d` | `9496f5b5a04448bf5c90b4f8d3a311c0a14bfa9810484a12b067043b8651a935` | 枠を755pxに戻し、検証用の操作の枠を写さない（空きの割合0.31。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-record-create.jpg` | 1440×755（置換前 1440×825） | `d2c8228d54cf023cfb659c0528fca00cad18caf7d08c897d6250700a08d88436` | `f37b71bdabc2137122e86b635a1239cde374470f4bb473469660aa999e7ad0f2` | 枠を755pxに戻し、検証用の操作の枠を写さない（空きの割合0.31。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-record-detail-en.jpg` | 1440×755 | `e9b4a420518968c78b8c611601c3deac90390efc50508e896fb3c06c62261f96` | `e9b4a420518968c78b8c611601c3deac90390efc50508e896fb3c06c62261f96` | バイト一致 |
| `site/public/gallery-images/pages-record-detail.jpg` | 1440×755 | `7930f1b42bdc80cf607da33d7db3e1b2a3885cae26bd206adf6e91e64bba8c94` | `7930f1b42bdc80cf607da33d7db3e1b2a3885cae26bd206adf6e91e64bba8c94` | バイト一致 |
| `site/public/gallery-images/pages-record-edit-en.jpg` | 1440×755 | `540e57c829a494240b7cf670d81e5cd1765a7d7cbd1d93922c063ec68de1fe67` | `540e57c829a494240b7cf670d81e5cd1765a7d7cbd1d93922c063ec68de1fe67` | バイト一致 |
| `site/public/gallery-images/pages-record-edit.jpg` | 1440×755 | `7f15111fb287dd8e3a536389e58e185857f28953cf9a1c2f4eab6858f648ec93` | `7f15111fb287dd8e3a536389e58e185857f28953cf9a1c2f4eab6858f648ec93` | バイト一致 |
| `site/public/gallery-images/pages-role-management-en.jpg` | 1440×755 | `636d7ae9204a87461a6024fc0e406f2bb37441b9bd03d1a060f97a7379116a9f` | `636d7ae9204a87461a6024fc0e406f2bb37441b9bd03d1a060f97a7379116a9f` | バイト一致 |
| `site/public/gallery-images/pages-role-management.jpg` | 1440×755 | `6296322bfc7058608945a30366780c68ad965d71365d3e1bc8f1f824587b1aad` | `6296322bfc7058608945a30366780c68ad965d71365d3e1bc8f1f824587b1aad` | バイト一致 |
| `site/public/gallery-images/pages-sign-in-en.jpg` | 1440×755 | `5316f43885a0612d452f848163527aaf82007990be7a807600624842dfb2551a` | `5316f43885a0612d452f848163527aaf82007990be7a807600624842dfb2551a` | バイト一致 |
| `site/public/gallery-images/pages-sign-in.jpg` | 1440×755 | `2d35852442141e6d79006ab8fe7c4c39a1482787470b3c91815d19fa02cd1e30` | `2d35852442141e6d79006ab8fe7c4c39a1482787470b3c91815d19fa02cd1e30` | バイト一致 |
| `site/public/gallery-images/pages-sign-up-en.jpg` | 1440×755 | `0cb7ce0d98693dc388db1e2f2bc9ba926287fdba39f7e635be5e2b58e58f90ae` | `0cb7ce0d98693dc388db1e2f2bc9ba926287fdba39f7e635be5e2b58e58f90ae` | バイト一致 |
| `site/public/gallery-images/pages-sign-up.jpg` | 1440×755 | `948bc66718ae9cf1aedd7bc2d9c9d429f6d5a64c78e56b300a0b781598d5a9dc` | `948bc66718ae9cf1aedd7bc2d9c9d429f6d5a64c78e56b300a0b781598d5a9dc` | バイト一致 |
| `site/public/gallery-images/pages-strategic-dashboard-en.jpg` | 1440×845（置換前 1440×865） | `6a845f55572679d1fa818ad70a2a1e1bfd7d75a73288d9a049a8234c21ff7a90` | `8905aa59155a24f537205d3f615114ab276289a08b1306a7923f36dabdaad402` | 解約率と売上の期間の経過の行が1行になり、「· Today in progress」がない（枠の高さ845px） |
| `site/public/gallery-images/pages-strategic-dashboard.jpg` | 1440×825（置換前 1440×835） | `7fc82b280a917f1ddf8020f60dbb8e06ecffce3fa1d2745352cdeb3e99bb8183` | `91792dfb6e4cab607583b35bb1da64c742b0fadb78d80638c4aaccecd0cb2047` | 解約率と売上の期間の経過の行が1行になり、「・今日は途中」がない（枠の高さ825px） |
| `site/public/gallery-images/reference-app.jpg` | 1440×755 | `f0ca39c3f7910cfac764b1f89ef6221b6d73cd5f7ad3ab9e999b1f148483c170` | `a402094181362f11d423b2b889603e58086a19a6a2788a3cd333dd8e44aecdec` | 内容は同じ。画素の差は x 264〜288、y 88〜320 の範囲で最大5/255 |

現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `24ea7dd1e1c03daaf297727da34eb7751a3385c967a1fa6f45abb12e8f86b9cb`（置換前は `3ebfb280abf15b4fb017b5a2bca0f372b7a794682b0f8ba24ae1ac8e7c82f6f0`）。

新旧41組を並べて目視し、画素の差を測った。6件（Strategic Dashboard、Record Create、Contract Registration の日英）は表の説明のとおり内容が変わった。Reference Application の1件は内容が同じで、画素がわずかに異なる（最大5/255）。34件は前節の撮影とバイト一致した。41件のどれも、検証用の操作の枠を写していない。置換前41件の原バイト、両 run の証拠一式と適用記録は、リポジトリ外の管理証拠に保管した。

撮影は共有 lock を1360秒待って取得し、終了後 exit 0 で解放した。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## カードの右側の切れの解消と Home の再撮影（2026-12-15）

この節の「現行」は、item 47 の全件撮影の前を指す。41件のうち15件と Home の8件は[後節](#英語の文言と比較の理由と凡例の印の全件撮影2026-12-15)の撮影で置換した（Gallery の26件はバイト一致）。

Gallery のカードは16:10の箱を画像で覆い、画像の左上を基準に表示する（`object-fit: cover`）。前節の41件のうち39件は高さが900px未満で、カードは画像の右側を切っていた（1440×755 では右232px。「自動で更新」、CSV の操作、「−1.0pt」などが写らない。PR #72 の差分レビューの P1）。`capture-gallery.mjs` を、枠をステージの既定の高さ（撮影ページ900pxで755px）ではなく、カードと同じ高さの900pxから始めるように変えた（コミット `d20602f`。説明は [Gallery](gallery.md#published-images)）。空きの割合が20%を超える場合に高い枠を試す処理と、900pxを超える枠を900pxに縮小する処理は変えていない。41件はすべて1440×900になった。あわせて、カードの16:10の形を枠から画像に移し、ダークモードの枠の余白が画像の下端を切らないようにした（`site/src/gallery.css`）。

日本語 run `2026-12-15T03-48-02-534Z-ja-4adf7731` は21 JPEG、manifest SHA-256 `5ce85496b41d3aee7fc769c6c83ed5b56e2660f30c3d5c825c3b40c1241bbd49`、network SHA-256 `1068d4b2312609bd03d9d10aefcc355d30d2c6dcd264634b012ac6af98fc0be9`、294 GET / 294 HTTP 200。英語 run `2026-12-15T03-49-26-447Z-en-cb40b33d` は20 JPEG、manifest SHA-256 `8d42aed42f86c2d9f8e6e70a77d8beda0555cb2827924aadfe3a455c6f77b8f1`、network SHA-256 `3cabbfa874577c092fbe57617fbcc7aa036bf16ac7e46e7b1400749866f0b8d7`、280 GET / 280 HTTP 200。両 run の固定 HEAD は `d20602fd9ec229bc3cb7f907477fcc0d5cc067f5`、build と配信の digest はともに `6c69959ec1568c59a27383fae04b2f579793b0c6406323551801d87a7b1ca1e2`（1474ファイル）。各 run の5証拠ファイルは manifest 記載の SHA-256 と一致し、遮断した要求、通信の失敗、ページのエラーは各0件。

両 run を確認したあと `node site/scripts/apply-gallery-capture.mjs <日本語 run> <英語 run>` を実行した。出力は `Applied 41 Gallery JPEGs from fixed head d20602fd9ec229bc3cb7f907477fcc0d5cc067f5`、適用記録は無視対象の `site/screenshots/gallery-apply/8496f404-d2c5-4946-ab72-7abcc9d0ff7a/apply.json`（status `applied`、completedAt `2026-12-15T03:50:47.220Z`）。採用コミットは `d6082ec`。

| Gallery JPEG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧を並べて目視した差 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-account-recovery-en.jpg` | 1440×900（置換前 1440×755） | `61a4a8bf95144a05764a61d0e42a73ed178b58ab177a7e925cae46e384b9f793` | `bc3888e1a5b3ff9b055fa0ea8eee69df1e7a545f43c70751ffd169250ea2e930` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた）。内容の下は Page の背景（空きの割合0.22。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-account-recovery.jpg` | 1440×900（置換前 1440×755） | `ee058b59a76cff7b678302dd3a59bcfb83b49553a8b5132cece7697caa246d8e` | `36f936d6c060f1b68c78861686b41c3441f3894ca8d509002229b70e9b02a5cd` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた）。内容の下は Page の背景（空きの割合0.22。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-analysis-overview-en.jpg` | 1440×900 | `97a8e87ed11ac529e501b4fe9dbd43bb960651bf4fa1f059ef475181d6186fb0` | `ff56b7ef2871fca98e26397082de6612a4e185c8811910a15f8f62304a7ae4e4` | 枠の高さが975pxから970pxになり（候補を900pxから10px刻みで試すため）、900pxへの縮小率が変わった。内容は同じ |
| `site/public/gallery-images/pages-analysis-overview.jpg` | 1440×900 | `eba407b84c701b8732cce420b2781ad5d551094d3ea306de04ef65edb110b313` | `bab8cbd5d4f54122f35d80fbae1ea5b0e9c1c43adc272666e579d5cfd6b2c9b8` | 枠の高さが955pxから950pxになり（候補を900pxから10px刻みで試すため）、900pxへの縮小率が変わった。内容は同じ |
| `site/public/gallery-images/pages-comparison-report-en.jpg` | 1440×900（置換前 1440×855） | `b441846e4f6d7ad5d0995d53b5f849a58c94e81a16ef0079e08a88beac3b04d5` | `a96218a12f499605b0c6bc5e48d3fe642f04828c230444df95f9abbf893bbcbb` | 下に45px多く写り、カードで右端まで表示される（置換前はカードが右72pxを切っていた） |
| `site/public/gallery-images/pages-comparison-report.jpg` | 1440×900（置換前 1440×815） | `f3489ef4c233749b194a36b4be28cc5aafd80f5d10bbf0bd04631531895b6fe5` | `d0b2411ba14afe1a36aaf78879a92e5330f47412fbebc5d59f73dcc59d18a30a` | 下に85px多く写り、カードで右端まで表示される（置換前はカードが右136pxを切っていた） |
| `site/public/gallery-images/pages-contract-registration-en.jpg` | 1440×900（置換前 1440×755） | `f7c08475e6b4ede2dca9eab01dc2fe94fde62d32592f5c380223add7fa63387f` | `56083182796bfc91404ea6c19e6e18109500daf803af0d181bef6ba55a2ce33b` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた）。内容の下は Page の背景（空きの割合0.54。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-contract-registration.jpg` | 1440×900（置換前 1440×755） | `559399ba7cc7ef74f8b082caa1127680df0bc9d8c9b5401ec553e2c0238ce530` | `5fb0ea33e55e643fb9bd888d535a5435bfbaee92fa177a8b699978a7c02607b1` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた）。内容の下は Page の背景（空きの割合0.54。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-data-list-en.jpg` | 1440×900（置換前 1440×755） | `88292e3ec297c4dea2f17deb27889cf78bb7c037b6967642095cc56176931d4e` | `7a054f83bf1934256723a7da7206e22bd688e4160c312107fdd61a2d7b8df3da` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-data-list.jpg` | 1440×900（置換前 1440×755） | `ce32ad9ef9cfe00bab00f2bdeb7560999f07ad9d9a921e698fa5602312c7f3bd` | `28e5db5208cbfa3abef829d43a2bb252f32e0e289010477331877ed098395b45` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-drill-down-detail-en.jpg` | 1440×900（置換前 1440×755） | `6d8a807996e9c4478858eea6119a555ef7e31048f00f85084f872d619920a812` | `4adc2ca5cfb31638e2fa01b65c9ea9b2f3938c6c932f2d84cbc1936cb9315038` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-drill-down-detail.jpg` | 1440×900（置換前 1440×755） | `7ee84c361d0f59aa638e4bd7fc08940e8c9702265af9223b674cac0bcd6874e3` | `2c8247ea0d38cfbd7a241060238777f86e6c4db87e4d28c40c096982c50b19fe` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-import-en.jpg` | 1440×900（置換前 1440×755） | `b3a5db3f92924c34468520e3e4afce38a5f69a82f3003e48981c65920a5cdf22` | `d56598e587667cbe23d645216c89e82460f436070e0bd18239b0f850684b80cf` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた）。内容の下は Page の背景（空きの割合0.32。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-import.jpg` | 1440×900（置換前 1440×755） | `8a3d15368e4677b6f6849d86efdb74d3c404bdb50561ec71f5130d037177b024` | `5176e07c4e79d3e65497e20b01b85f090530d5b4ff7e7d15c3b3a7422c145bea` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた）。内容の下は Page の背景（空きの割合0.32。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-initial-setup-en.jpg` | 1440×900（置換前 1440×755） | `e94106434fa64cdab1310da0fe6d2357913a0f46eb6908a7f57542276826c503` | `a399536521fdb1df1a85133059a070523d83196b84f0be72e96e46efed6ba4de` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた）。内容の下は Page の背景（空きの割合0.24。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-initial-setup.jpg` | 1440×900（置換前 1440×755） | `502c5ad0c13cdfa4dbe996edc2f26bce859f0f13988b74ae2d7f17a4073aa117` | `190e614bb0c761b611fcc08519ae1aa097c7df9b595851d520d58d7644844d32` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた）。内容の下は Page の背景（空きの割合0.24。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-member-management-en.jpg` | 1440×900（置換前 1440×755） | `240e761a7153e7692d121c9670538d110b044a641b7fbf95e93388722f405778` | `31d252e54f250c0706e4bf9d9afb945d6443ed5ea3ebed3bd353bfcbf9ccf2a0` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-member-management.jpg` | 1440×900（置換前 1440×755） | `0ee63591abf0ab7e7d8a01be44eba51614fc97b12ce7c7bb6f200a1c0c889877` | `93cb5a6de1b43f0ad4ae8a9934730d1b798af8da77abfcd21a4fe1f18fd1fb38` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-notification-settings-en.jpg` | 1440×900（置換前 1440×755） | `838bc3515b4085f1d3078db0096c6b3573fc0f125a12efa05755152d20246b3a` | `c347f7085795e3e5a7d4c7f2804241c634da3c6580bc45807434ed94b7b0ac7d` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-notification-settings.jpg` | 1440×900（置換前 1440×755） | `46f5c5e88a48261524d4a6ad1e9dc562fb3aa13fc21466f93c5b44946a945541` | `054729e112a101279f0377af6a7cbd2b508334c954298dc08a1e3d370e885c43` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-operational-dashboard-en.jpg` | 1440×900（置換前 1440×755） | `c4532713de6a7b7c1c221f6bdc137328e55ec8d8363272e64f6b8fa1199a043b` | `0a9ac311a4bb0b7672d3447f1db7d71d604426a5f400b3d8ecc20235c6dccfd7` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-operational-dashboard.jpg` | 1440×900（置換前 1440×755） | `1caa132094beb61f34830737894194bb45c994d4d176f7875e0b7fc64df5bb76` | `1782e3bbcc65b720ced81d4fe25dc6911e4d642314cb598cd91de77886255c1c` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-organization-settings-en.jpg` | 1440×900（置換前 1440×755） | `9e8135452f8a2f83bf4a86255a677cbc46d8a873160154830624dbbf7c1d312d` | `4360e6701a2a26259e18af9cae942e2437d21402f818d0a0f4f20e728b731b34` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-organization-settings.jpg` | 1440×900（置換前 1440×755） | `105ed587765ace5fec34b4761cb479807f29aa44f440f622648b3f4e8538fae6` | `ae759b71f24068d53d3fa5291b1fd7e39492747f74bb24c4e04d8cee2437edb5` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-profile-settings-en.jpg` | 1440×900（置換前 1440×755） | `7a292a348012cc1cfbd44893c169fae834fc2ee3e6c5cbc47f0194492a50a64d` | `c35ba6c00756a5f1ad815bcebc4b40d9fdbe606f508b7b5169b957370f1c3bc2` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-profile-settings.jpg` | 1440×900（置換前 1440×755） | `df6d6a111854897000eff02549c44d043fdd30d19cf3899b5c0ed525fa0ee2ba` | `cf92b167b8553ea39e3531a9f1ff518b5b43eae7c004f45f828db4a1ba675990` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-record-create-en.jpg` | 1440×900（置換前 1440×755） | `c075bf24633363917b0743d27a123d2fadc8d9e1343e1722eaf354e741998e33` | `d789fab1f352997c1ef415c7e6d2e44d87383df8092ee5aeb880e4479360634d` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた）。内容の下は Page の背景（空きの割合0.42。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-record-create.jpg` | 1440×900（置換前 1440×755） | `410dd5e21386d7322f6dd480dd69c3d42d75847de39131ca7223c80323b1425e` | `d2c8228d54cf023cfb659c0528fca00cad18caf7d08c897d6250700a08d88436` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた）。内容の下は Page の背景（空きの割合0.42。高い枠でも空きは減らない） |
| `site/public/gallery-images/pages-record-detail-en.jpg` | 1440×900（置換前 1440×755） | `ebc1322808756009ecc8d1edbf1185b158d3b085e7e69d494068d50702205f34` | `e9b4a420518968c78b8c611601c3deac90390efc50508e896fb3c06c62261f96` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-record-detail.jpg` | 1440×900（置換前 1440×755） | `5f5656a95828195c77cae12650e5c73da88647736dbdd2e03c629648640ab69f` | `7930f1b42bdc80cf607da33d7db3e1b2a3885cae26bd206adf6e91e64bba8c94` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-record-edit-en.jpg` | 1440×900（置換前 1440×755） | `cf2660e7ea0b2b8b213f953bc7bed085c4aee623d9dc96078e58a39b733257cc` | `540e57c829a494240b7cf670d81e5cd1765a7d7cbd1d93922c063ec68de1fe67` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-record-edit.jpg` | 1440×900（置換前 1440×755） | `67a592f0a757390dac4c1afc51bd592775b6c98533dae5dd73c483e829de8ca6` | `7f15111fb287dd8e3a536389e58e185857f28953cf9a1c2f4eab6858f648ec93` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-role-management-en.jpg` | 1440×900（置換前 1440×755） | `6f4d89d9bb42636ddefba4d0364e72e3e9927a9ceffecfa09cfbd9350c4676ec` | `636d7ae9204a87461a6024fc0e406f2bb37441b9bd03d1a060f97a7379116a9f` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-role-management.jpg` | 1440×900（置換前 1440×755） | `9a893fe2fbec1c3296fdce1359abd0371541e123c64dcc5270f3c14077feb42c` | `6296322bfc7058608945a30366780c68ad965d71365d3e1bc8f1f824587b1aad` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-sign-in-en.jpg` | 1440×900（置換前 1440×755） | `f6c69c1334684717c41fea5a6351faba804419f1d0218f58867e59a9ba77b927` | `5316f43885a0612d452f848163527aaf82007990be7a807600624842dfb2551a` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-sign-in.jpg` | 1440×900（置換前 1440×755） | `a8223c5600f917ab3480dd640e601a23d659ad3024230a2c27bca164fbc16d0e` | `2d35852442141e6d79006ab8fe7c4c39a1482787470b3c91815d19fa02cd1e30` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-sign-up-en.jpg` | 1440×900（置換前 1440×755） | `d76d6c3a28e33af5eb998fcb33d18bbe31f31d524e6744a8d8922257deb98147` | `0cb7ce0d98693dc388db1e2f2bc9ba926287fdba39f7e635be5e2b58e58f90ae` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-sign-up.jpg` | 1440×900（置換前 1440×755） | `79ec37f9645a985e6542f5e486e9e6c58a92561e40d62d5b97d1dd002b6be113` | `948bc66718ae9cf1aedd7bc2d9c9d429f6d5a64c78e56b300a0b781598d5a9dc` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |
| `site/public/gallery-images/pages-strategic-dashboard-en.jpg` | 1440×900（置換前 1440×845） | `77c2e23f9f42d21f230c2ed296ebb94f13f2133be5915ca026422846db73f6bc` | `6a845f55572679d1fa818ad70a2a1e1bfd7d75a73288d9a049a8234c21ff7a90` | 下に55px多く写り、カードで右端まで表示される（置換前はカードが右88pxを切っていた） |
| `site/public/gallery-images/pages-strategic-dashboard.jpg` | 1440×900（置換前 1440×825） | `a1bfac312019472882c30be028c0e454f9d1548e1d7a3f582fd13a10c7358615` | `7fc82b280a917f1ddf8020f60dbb8e06ecffce3fa1d2745352cdeb3e99bb8183` | 下に75px多く写り、カードで右端まで表示される（置換前はカードが右120pxを切っていた） |
| `site/public/gallery-images/reference-app.jpg` | 1440×900（置換前 1440×755） | `cbc49a3e510d150d008d4b09e33cf406c47487377989dfb3022fc8e176b62b90` | `f0ca39c3f7910cfac764b1f89ef6221b6d73cd5f7ad3ab9e999b1f148483c170` | 下に145px多く写り、カードで右端まで表示される（置換前はカードが右232pxを切っていた） |

現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `bc09534cbfc9bd411ac6008b23cc71577c93a3e4891bb17c3b2be90361e8e8b0`（置換前は `24ea7dd1e1c03daaf297727da34eb7751a3385c967a1fa6f45abb12e8f86b9cb`）。

新旧41組を並べて目視した。高さ755pxだった35件は下に145px多く写り、Comparison Report（815、855px）と Strategic Dashboard（825、845px）は下に85、45、75、55px多く写る。この39件は、カードで右端まで表示される。Analysis Overview の2件は内容が同じで、枠の高さと縮小率だけが変わった。Record Create、Contract Registration、Import、Initial Setup、Account Recovery の日英10件は、内容の下の Page の背景が増えた（空きの割合0.22〜0.54）。高い枠でも空きが減らないため、900pxの枠のままとした。41件のどれも、検証用の操作の枠を写していない。

Home の8 PNG は、固定 `d6082ecc86c9ccbbb4f76ee24636d55167d6121c` の clean tree から、リポジトリ外の管理証拠のスクリプト `capture-home.mjs`（SHA-256 `e57d8ab294575af30c29bb0e87298e1a144a0991cf6d44cf8bb8da1ab147cb48`）で撮影した。サイトを build して loopback のポート5199で配信し、Gallery の Reference Application のページで、managed preview をデスクトップ（1440×900）またはモバイル（390×1200）にし、ページのテーマをライトまたはダークにした。画面に表示されるデモのアカウントで通常の手順でサインインし、利用開始の完了の通知を閉じ、「事業の状況」/ "Business overview" と MRR の値 `97430000` を確認してから、iframe だけを PNG で撮影した。iframe が小数の位置にあると PNG が1行多くなる（置換前の英語の 1440×901、390×1201 と同じ）ため、撮影の前に iframe を整数の位置に合わせ、撮影した PNG の寸法が目標と一致することを確認した。run `2026-12-15T04-28-19-663Z-home-f6f8f9b8`、manifest SHA-256 `12f40bb35be6db9f5bf229a41960ec247ebeaeb47a1253158081943fb5317f20`、network SHA-256 `1572934e4380d6d60cafbb23c7f5fcb6d19b4dd6176558527d2517460a50579c`、112 GET / 112 HTTP 200。build と配信の digest は `b634fb7c6672bcd1749cdf5734d2d5928a87616d459a952d401059a45bdc0761`（1474ファイル）。5証拠ファイルは manifest 記載の SHA-256 と一致し、遮断した要求、通信の失敗、ページのエラーは各0件。先行する2回の run（`2026-12-15T03-47-44-836Z-home-9bbf90ca` は PNG が 1440×901、`2026-12-15T04-09-16-234Z-home-b7ea2ea0` は iframe が小数の位置）は失敗として終了し、画像を採用していない。

| Home PNG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧を並べて目視した差 |
| --- | --- | --- | --- | --- |
| `site/public/images/reference-application-dashboard.png` | 1440×900 | `9c7a7738000a66ffb0726496cdb016789efcfb734176501e884348963c137f1c` | `c14a29d0d27e215b4f06c55bc06fdd2287de0b2282f65d82cb075a5f0b22531b` | 「模擬のデータです。」と、主要な指標の下の「前月比の増減は示していません（今日は集計の途中のため）。比較の値だけを示しています。」がない（Pages から削除済みの文） |
| `site/public/images/reference-application-dashboard-mobile.png` | 390×1200 | `eec421bac9f324b3f97fbcaef06a78d2a0cc40430b9fd66e44d1b5b95984a424` | `426eba5b7334718b43df4be177e8485d4736fdfaf7793258984a04322be1e654` | 同上 |
| `site/public/images/reference-application-dashboard-dark.png` | 1440×900 | `7e6fde47a0f2badef2aeabedbe777821f7bf1b3f05e2ea6ae46fc5b32684d114` | `88cf921ce5d7c95382fc660c6147d042b20fa3af3c9564560e4f9c21ee8e5acb` | 主要な指標の下の「前月比の増減は示していません。」がない |
| `site/public/images/reference-application-dashboard-dark-mobile.png` | 390×1200 | `212d5b86d17ad5d0ca7f3bfc6118fb434d99aa86bdedfef9b09e742fb9ea524d` | `360018a1bf40525b6d8bade963272702ce3d4dd98d044342dca060943ecab789` | 同上 |
| `site/public/images/reference-application-dashboard-en.png` | 1440×900（置換前 1440×901） | `aa18d5d934d8d1e86a408c87be127e1597407f83e74cc0897389cb9a46a8dda8` | `febaf5dfa68ea10ae1250da41cb4def305c4ebeb3059d63ccef84b0fddb7cfb5` | "Demo data." と、Key metrics の下の "vs. previous month: change is not shown (today's data is still being aggregated). The comparison value remains visible." がない |
| `site/public/images/reference-application-dashboard-en-mobile.png` | 390×1200（置換前 390×1201） | `eb2ee144c4f40fb424c1b5c4d617757206b0585b9cfc7a2d854c85df274ffe7a` | `e4cd5d7b1c774267917a103ac8367c0e9543522623d9b0cfcfa096fbe998ac35` | 同上 |
| `site/public/images/reference-application-dashboard-en-dark.png` | 1440×900（置換前 1440×901） | `d120c5606940fedb0ddc6e11cee165964df176667ff599761c1cb82e7782c7bb` | `8f533042a432dadc8086e8b9b049b4240d87b57e46899d986d7dd8dce74c13d4` | Key metrics の下の "Change vs. previous month is not shown." がない |
| `site/public/images/reference-application-dashboard-en-dark-mobile.png` | 390×1200（置換前 390×1201） | `f3b3792190f49ad9f6a0561d7448d0dc0e2afc9c75f2f299dac0133e237601c4` | `d285584a49e6e7e4f4ef848e82b458473a887677a5275fc45fdd47f688e71d33` | 同上 |

ダークの4件は、サイトの Dark パレット（`site/src/preview-theme.css`）で描画した画面で、背景は `#151515`。Registry v0.1 の Foundation はライトの値だけを定義する（[トークン](../tokens.md#ダークモード)）。置換前41件と置換前8件の原バイト、3 run の証拠一式と適用記録は、リポジトリ外の管理証拠に保管した。

撮影は共有 lock を、Gallery の2 run で243秒、Home の run で1082秒待って取得し、終了後 exit 0 で解放した。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## 英語の文言と比較の理由と凡例の印（2026-12-15）

この節の撮影は item 47 のブランチで行い、main の[前節](#カードの右側の切れの解消と-home-の再撮影2026-12-15)の撮影と並行していた。main には取り込んでいない。この節の「現行」は、そのブランチの当時の画像（前節の撮影の方法の変更を含まない）を指す。41件は[後節](#英語の文言と比較の理由と凡例の印の全件撮影2026-12-15)の撮影で置き換えた。

PR #72 の後の Gallery の修正（item 47）で、次の表示を変えた。Pages と Reference Application の英語の文言（小文字の見出しと名前、日本語のまま残った「ファイルを選択」と「富士見印刷株式会社edit」、日付と時刻の範囲の "〜"、"1 members"、目標の名前の " compared with"、"Hanako Sato(myself)"）。比較の理由の文（2行の「今日のデータは集計の途中のため、比較期間の確定した値と公平に比べられません」を1行の「増減は示しません（今日は集計の途中）」に）。目標の下の状態の文（「目標を超えています」を画面に置かず、読み上げの値にだけ含める）。破線の系列の凡例の印（実線の棒から、線と同じ破線に）。英語の指標の選択の幅（"Customer churn rate" が1行に収まる）。通知の設定の検証用の注記と、行ごとの「あなたが選んだ設定です」の注記（削除）。撮影の方法（`capture-gallery.mjs`）は変えていない。変わった画面を写すため、固定 HEAD `8afd4412b00f68709d2e6aefc28f8f2181bbcc73` の clean tree から、locale ごとに全件を撮影した。

日本語 run `2026-12-15T05-16-01-589Z-ja-5a4ff01b` は21 JPEG、manifest SHA-256 `ea22e70ed47e4b98228fd74e0a63c8f3d1f9b1ffff99065b980228bd9fab92cf`、network SHA-256 `56f07904eaa60277f425886df784834796b036502f619abd5c4bf4e011aab4fe`、294 GET / 294 HTTP 200。英語 run `2026-12-15T05-17-24-986Z-en-346009d5` は20 JPEG、manifest SHA-256 `1c324f4d5ac4d4252ffab1e8aacdc4f9ebccddf3d6cec7b443b229e3b9de5bdb`、network SHA-256 `c07a3722f32af3d521b1adafc22f0c0c56bc00c3e73c9c4f7c8d231317c582a6`、280 GET / 280 HTTP 200。両 run の固定 HEAD と build / 配信 digest `19915c5a251414fee867f49d64118abc3e951dc211e1e3ee4749c6f9509aa581`（1474ファイル）は一致し、失敗・遮断・HTTP エラー・ページのエラーは各0。

両 run を確認したあと `node site/scripts/apply-gallery-capture.mjs <日本語 run> <英語 run>` を実行した。出力は `Applied 41 Gallery JPEGs from fixed head 8afd4412b00f68709d2e6aefc28f8f2181bbcc73`、適用記録は無視対象の `site/screenshots/gallery-apply/1c2d4d83-6b16-43c8-9d0c-9fed1c2d636c/apply.json`（status `applied`、completedAt `2026-12-15T05:34:16.312Z`）。

| Gallery JPEG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧を並べて目視した差 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-account-recovery-en.jpg` | 1440×755 | `bc3888e1a5b3ff9b055fa0ea8eee69df1e7a545f43c70751ffd169250ea2e930` | `bc3888e1a5b3ff9b055fa0ea8eee69df1e7a545f43c70751ffd169250ea2e930` | バイト一致 |
| `site/public/gallery-images/pages-account-recovery.jpg` | 1440×755 | `36f936d6c060f1b68c78861686b41c3441f3894ca8d509002229b70e9b02a5cd` | `36f936d6c060f1b68c78861686b41c3441f3894ca8d509002229b70e9b02a5cd` | バイト一致 |
| `site/public/gallery-images/pages-analysis-overview-en.jpg` | 1440×900 | `8ea35f8bb63e7ad5592e991052cbb34e2437af78e7eb7b5b21eeb064dc8ce3ca` | `ff56b7ef2871fca98e26397082de6612a4e185c8811910a15f8f62304a7ae4e4` | 推移の指標の選択（"Customer churn rate"）が1行に収まった（置換前は2行）。枠が975pxから955pxになり（空きの割合0）、1440×900への縮小率が変わったため、画像の全体で画素が変わった。右の83pxを背景色で埋めた |
| `site/public/gallery-images/pages-analysis-overview.jpg` | 1440×900 | `bab8cbd5d4f54122f35d80fbae1ea5b0e9c1c43adc272666e579d5cfd6b2c9b8` | `bab8cbd5d4f54122f35d80fbae1ea5b0e9c1c43adc272666e579d5cfd6b2c9b8` | バイト一致 |
| `site/public/gallery-images/pages-comparison-report-en.jpg` | 1440×835（置換前 1440×855） | `3ce8e7a74479c2393b5bdaa0c931168d06239e8c81e547b37f7477c6d7d218ad` | `a96218a12f499605b0c6bc5e48d3fe642f04828c230444df95f9abbf893bbcbb` | 指標の選択（"Customer churn rate"）が1行に収まり、枠が855pxから835pxになった（空きの割合0）。凡例の "Previous month" の印が実線から破線になった |
| `site/public/gallery-images/pages-comparison-report.jpg` | 1440×815 | `f64e8c44abd8430a22ddce807daed66250c8fd3f53549bc3a37ad140e47e63b8` | `d0b2411ba14afe1a36aaf78879a92e5330f47412fbebc5d59f73dcc59d18a30a` | 凡例の「前月」の印が実線から破線になった（画素が変わったのは凡例の x 643〜792、y 792〜808 の範囲だけ） |
| `site/public/gallery-images/pages-contract-registration-en.jpg` | 1440×755 | `56083182796bfc91404ea6c19e6e18109500daf803af0d181bef6ba55a2ce33b` | `56083182796bfc91404ea6c19e6e18109500daf803af0d181bef6ba55a2ce33b` | バイト一致 |
| `site/public/gallery-images/pages-contract-registration.jpg` | 1440×755 | `5fb0ea33e55e643fb9bd888d535a5435bfbaee92fa177a8b699978a7c02607b1` | `5fb0ea33e55e643fb9bd888d535a5435bfbaee92fa177a8b699978a7c02607b1` | バイト一致 |
| `site/public/gallery-images/pages-data-list-en.jpg` | 1440×755 | `7a054f83bf1934256723a7da7206e22bd688e4160c312107fdd61a2d7b8df3da` | `7a054f83bf1934256723a7da7206e22bd688e4160c312107fdd61a2d7b8df3da` | バイト一致 |
| `site/public/gallery-images/pages-data-list.jpg` | 1440×755 | `28e5db5208cbfa3abef829d43a2bb252f32e0e289010477331877ed098395b45` | `28e5db5208cbfa3abef829d43a2bb252f32e0e289010477331877ed098395b45` | バイト一致 |
| `site/public/gallery-images/pages-drill-down-detail-en.jpg` | 1440×755 | `4f52501c8cd434928756876edabfc398262b6fdd7cc317107d1a4e757af6f60c` | `4adc2ca5cfb31638e2fa01b65c9ea9b2f3938c6c932f2d84cbc1936cb9315038` | 一覧の見出しが "customer list" から "Customer list" になった（画素が変わったのは見出しの範囲だけ） |
| `site/public/gallery-images/pages-drill-down-detail.jpg` | 1440×755 | `2c8247ea0d38cfbd7a241060238777f86e6c4db87e4d28c40c096982c50b19fe` | `2c8247ea0d38cfbd7a241060238777f86e6c4db87e4d28c40c096982c50b19fe` | バイト一致 |
| `site/public/gallery-images/pages-import-en.jpg` | 1440×755 | `a92e1acc6d843490f849df2e86a9ce7af86cb995917879b02acc6945e6cb4ae9` | `d56598e587667cbe23d645216c89e82460f436070e0bd18239b0f850684b80cf` | ファイルの選択のボタンが「ファイルを選択」から "Choose file" になった（画素が変わったのはボタンの範囲だけ） |
| `site/public/gallery-images/pages-import.jpg` | 1440×755 | `5176e07c4e79d3e65497e20b01b85f090530d5b4ff7e7d15c3b3a7422c145bea` | `5176e07c4e79d3e65497e20b01b85f090530d5b4ff7e7d15c3b3a7422c145bea` | バイト一致 |
| `site/public/gallery-images/pages-initial-setup-en.jpg` | 1440×755 | `a399536521fdb1df1a85133059a070523d83196b84f0be72e96e46efed6ba4de` | `a399536521fdb1df1a85133059a070523d83196b84f0be72e96e46efed6ba4de` | バイト一致 |
| `site/public/gallery-images/pages-initial-setup.jpg` | 1440×755 | `190e614bb0c761b611fcc08519ae1aa097c7df9b595851d520d58d7644844d32` | `190e614bb0c761b611fcc08519ae1aa097c7df9b595851d520d58d7644844d32` | バイト一致 |
| `site/public/gallery-images/pages-member-management-en.jpg` | 1440×755 | `6a494d8877d4cdd77ce1a348d59535c0bbeef485658d87142df587301922ad91` | `31d252e54f250c0706e4bf9d9afb945d6443ed5ea3ebed3bd353bfcbf9ccf2a0` | "invite members"、"all roles"、"all states"、"name"、"owner"、"administrator"、"viewer"、"valid"、"Suspension of use"、"deadline" が "Invite members"、"All roles"、"All statuses"、"Name"、"Owner"、"Administrator"、"Viewer"、"Active"、"Deactivated"、"Expires" になった。自分の行は "Hanako Sato(myself)" から "Hanako Sato (you)"（空白で区切る）になった |
| `site/public/gallery-images/pages-member-management.jpg` | 1440×755 | `93cb5a6de1b43f0ad4ae8a9934730d1b798af8da77abfcd21a4fe1f18fd1fb38` | `93cb5a6de1b43f0ad4ae8a9934730d1b798af8da77abfcd21a4fe1f18fd1fb38` | バイト一致 |
| `site/public/gallery-images/pages-notification-settings-en.jpg` | 1440×755 | `bae04e1eb2d2814f5a54cacf5a1ef8237fcf1f36e3a75cf8c24f3934966514d1` | `c347f7085795e3e5a7d4c7f2804241c634da3c6580bc45807434ed94b7b0ac7d` | 受け取り方の節の "Demo: settings here use simulated processing. Email and push notifications are not sent." と、業務の行の "Push is your choice (default: do not receive)." がなくなり、その分、行が上に詰まり、システムの行が写った（画素が変わったのは表の x 536〜1224、y 336 以下の範囲） |
| `site/public/gallery-images/pages-notification-settings.jpg` | 1440×755 | `80226383482942d0216ada14d54a758f658b9c59a8db8ca493dc81ea10083b75` | `054729e112a101279f0377af6a7cbd2b508334c954298dc08a1e3d370e885c43` | 「検証用の表示：この画面の設定は模擬の処理です。メールとプッシュ通知は送信しません。」と、業務の行の「プッシュ通知は、あなたが選んだ設定です（標準：受け取らない）。」がなくなり、その分、行が上に詰まり、システムの行が写った（画素が変わったのは表の x 536〜1224、y 336 以下の範囲） |
| `site/public/gallery-images/pages-operational-dashboard-en.jpg` | 1440×755 | `d49813900a6fea2baf5a074c82c8b18387c899867478c30d05b066e0758d699b` | `0a9ac311a4bb0b7672d3447f1db7d71d604426a5f400b3d8ecc20235c6dccfd7` | 業務時間の "09:00〜18:00" が "09:00–18:00" になった。今日の処理件数の目標の名前が "Daily target 12 compared with" から "Daily target 12" になった（画素が変わったのは x 104〜320、y 488〜584 の範囲だけ） |
| `site/public/gallery-images/pages-operational-dashboard.jpg` | 1440×755 | `1782e3bbcc65b720ced81d4fe25dc6911e4d642314cb598cd91de77886255c1c` | `1782e3bbcc65b720ced81d4fe25dc6911e4d642314cb598cd91de77886255c1c` | バイト一致 |
| `site/public/gallery-images/pages-organization-settings-en.jpg` | 1440×755 | `4360e6701a2a26259e18af9cae942e2437d21402f818d0a0f4f20e728b731b34` | `4360e6701a2a26259e18af9cae942e2437d21402f818d0a0f4f20e728b731b34` | バイト一致 |
| `site/public/gallery-images/pages-organization-settings.jpg` | 1440×755 | `ae759b71f24068d53d3fa5291b1fd7e39492747f74bb24c4e04d8cee2437edb5` | `ae759b71f24068d53d3fa5291b1fd7e39492747f74bb24c4e04d8cee2437edb5` | バイト一致 |
| `site/public/gallery-images/pages-profile-settings-en.jpg` | 1440×755 | `c35ba6c00756a5f1ad815bcebc4b40d9fdbe606f508b7b5169b957370f1c3bc2` | `c35ba6c00756a5f1ad815bcebc4b40d9fdbe606f508b7b5169b957370f1c3bc2` | バイト一致 |
| `site/public/gallery-images/pages-profile-settings.jpg` | 1440×755 | `cf92b167b8553ea39e3531a9f1ff518b5b43eae7c004f45f828db4a1ba675990` | `cf92b167b8553ea39e3531a9f1ff518b5b43eae7c004f45f828db4a1ba675990` | バイト一致 |
| `site/public/gallery-images/pages-record-create-en.jpg` | 1440×755 | `d789fab1f352997c1ef415c7e6d2e44d87383df8092ee5aeb880e4479360634d` | `d789fab1f352997c1ef415c7e6d2e44d87383df8092ee5aeb880e4479360634d` | バイト一致 |
| `site/public/gallery-images/pages-record-create.jpg` | 1440×755 | `d2c8228d54cf023cfb659c0528fca00cad18caf7d08c897d6250700a08d88436` | `d2c8228d54cf023cfb659c0528fca00cad18caf7d08c897d6250700a08d88436` | バイト一致 |
| `site/public/gallery-images/pages-record-detail-en.jpg` | 1440×755 | `c3229d5df50a055bffebc4e3b73045f6621bc4d23afb2b85f51715b5e538a896` | `e9b4a420518968c78b8c611601c3deac90390efc50508e896fb3c06c62261f96` | 節の見出しが "situation" から "Status" になった（画素が変わったのは見出しの範囲だけ） |
| `site/public/gallery-images/pages-record-detail.jpg` | 1440×755 | `7930f1b42bdc80cf607da33d7db3e1b2a3885cae26bd206adf6e91e64bba8c94` | `7930f1b42bdc80cf607da33d7db3e1b2a3885cae26bd206adf6e91e64bba8c94` | バイト一致 |
| `site/public/gallery-images/pages-record-edit-en.jpg` | 1440×755 | `e52a52b64ed434af708c67bee89c0d1c1703abc11ec44491296f10027bc33e25` | `540e57c829a494240b7cf670d81e5cd1765a7d7cbd1d93922c063ec68de1fe67` | 見出しが「富士見印刷株式会社edit」から「Edit 富士見印刷株式会社」に、節の見出しが "contacts and notes" から "Contacts and notes" になった |
| `site/public/gallery-images/pages-record-edit.jpg` | 1440×755 | `7f15111fb287dd8e3a536389e58e185857f28953cf9a1c2f4eab6858f648ec93` | `7f15111fb287dd8e3a536389e58e185857f28953cf9a1c2f4eab6858f648ec93` | バイト一致 |
| `site/public/gallery-images/pages-role-management-en.jpg` | 1440×755 | `dfcdc820d6c7e8d8cdb12e868c687d5015de1af8dc18954ac232383d15121fa9` | `636d7ae9204a87461a6024fc0e406f2bb37441b9bd03d1a060f97a7379116a9f` | "create role"、小文字のロールの名前、"1 members"、"1 invitations" が "Create role"、"Owner"・"Administrator"・"Viewer"、"1 member"、"1 invitation" になった |
| `site/public/gallery-images/pages-role-management.jpg` | 1440×755 | `6296322bfc7058608945a30366780c68ad965d71365d3e1bc8f1f824587b1aad` | `6296322bfc7058608945a30366780c68ad965d71365d3e1bc8f1f824587b1aad` | バイト一致 |
| `site/public/gallery-images/pages-sign-in-en.jpg` | 1440×755 | `5316f43885a0612d452f848163527aaf82007990be7a807600624842dfb2551a` | `5316f43885a0612d452f848163527aaf82007990be7a807600624842dfb2551a` | バイト一致 |
| `site/public/gallery-images/pages-sign-in.jpg` | 1440×755 | `2d35852442141e6d79006ab8fe7c4c39a1482787470b3c91815d19fa02cd1e30` | `2d35852442141e6d79006ab8fe7c4c39a1482787470b3c91815d19fa02cd1e30` | バイト一致 |
| `site/public/gallery-images/pages-sign-up-en.jpg` | 1440×755 | `0cb7ce0d98693dc388db1e2f2bc9ba926287fdba39f7e635be5e2b58e58f90ae` | `0cb7ce0d98693dc388db1e2f2bc9ba926287fdba39f7e635be5e2b58e58f90ae` | バイト一致 |
| `site/public/gallery-images/pages-sign-up.jpg` | 1440×755 | `948bc66718ae9cf1aedd7bc2d9c9d429f6d5a64c78e56b300a0b781598d5a9dc` | `948bc66718ae9cf1aedd7bc2d9c9d429f6d5a64c78e56b300a0b781598d5a9dc` | バイト一致 |
| `site/public/gallery-images/pages-strategic-dashboard-en.jpg` | 1440×775（置換前 1440×845） | `f62c40ae190030dc79870cb18ceb8e97f56194f1cfa66d5acb7ef3ff5d3945db` | `6a845f55572679d1fa818ad70a2a1e1bfd7d75a73288d9a049a8234c21ff7a90` | 比較の理由が2行の文から1行の "Not compared (today in progress)" になり、MRR の下の "Target exceeded" がなくなった。目標と上限の名前から " compared with" がなくなり、解約率と売上の値（"1.0pt remaining"、"76.9%"）が名前と同じ行に収まった（置換前は値が次の行）。枠が845pxから775pxになった（空きの割合0）。下端の "View churned customers" と期間の経過の行は欠けずに写る |
| `site/public/gallery-images/pages-strategic-dashboard.jpg` | 1440×775（置換前 1440×825） | `80afe616544ab149643721d7467f72503be306ea55d6685d4c9304ae065e15c6` | `7fc82b280a917f1ddf8020f60dbb8e06ecffce3fa1d2745352cdeb3e99bb8183` | 比較の理由が2行の「今日のデータは集計の途中のため、比較期間の確定した値と公平に比べられません」から1行の「増減は示しません（今日は集計の途中）」になり、MRR の下の「目標を超えています」がなくなった。枠が825pxから775pxになった（空きの割合0）。下端の「解約した企業を見る」と期間の経過の行は欠けずに写る |
| `site/public/gallery-images/reference-app.jpg` | 1440×755 | `86e2fafb403effa48c2e2a9d5a8b8ff602a6f6ff6b2d53e5e2f00440496fb52b` | `f0ca39c3f7910cfac764b1f89ef6221b6d73cd5f7ad3ab9e999b1f148483c170` | Strategic Dashboard と同じく、比較の理由が1行の「増減は示しません（今日は集計の途中）」になり、MRR の下の「目標を超えています」がなくなった。下の内容が上に詰まり、領域の下端は y 698 で終わる（空きの割合0.07） |

現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `95ee95668d6cde79484736b3b7cc1454059fb8a3c48eff6e84ecbda7cf7bb77b`（置換前は `24ea7dd1e1c03daaf297727da34eb7751a3385c967a1fa6f45abb12e8f86b9cb`）。

新旧41組を並べて目視し、画素の差を測った。15件は表の説明のとおり内容が変わった。26件は前節の撮影とバイト一致した。変わった15件に、欠けた文字、最後の1〜2文字だけを次の行に送る折り返し、内容のない大きな領域はない。空きの割合（manifest の `framing.blank`）は、Strategic Dashboard の日英、Comparison Report の日英、Analysis Overview の英語、通知の設定の日英が0、Reference Application、Members の英語、Operational Dashboard の英語、Drill-down Detail の英語、Roles の英語が0.03〜0.07。Reference Application は、比較の理由と状態の文が短くなった分、内容が上に詰まり、下端の空きが置換前より増えた（主領域の線は y 698、空きの割合0.07。空きが20%以下のため、`capture-gallery.mjs` は高い枠を試さない）。Import の英語（0.18）、Record Detail の英語（0.14）、Record Edit の英語（0.11）は、画素が変わった範囲がボタンや見出しだけで、下端の空きは置換前の画像と同じ。通知の設定の日本語の画像で「メール：組織のポリシーで、セキュリティの通知はメールで必ず / 届きます」と折り返す行は、置換前の画像でも同じ位置で折り返している（この修正では変えていない）。41件のどれも、検証用の操作の枠を写していない。置換前41件の原バイト、両 run の証拠一式と適用記録は、リポジトリ外の管理証拠に保管した。

撮影は共有 lock を556秒待って取得し、同じ保持の中で検証を続けた。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## 英語の文言と比較の理由と凡例の印の全件撮影（2026-12-15）

[カードの右側の切れの解消と Home の再撮影](#カードの右側の切れの解消と-home-の再撮影2026-12-15)の撮影（固定 `d20602f`、main）と、[英語の文言と比較の理由と凡例の印](#英語の文言と比較の理由と凡例の印2026-12-15)の撮影（固定 `8afd441`、item 47 のブランチ）は並行して行い、それぞれ他方の変更を含まない。前者は撮影の方法の変更（枠をカードと同じ高さの900pxから始める）を含み、後者は item 47 の画面の変更を含む。main `7513836`（PR #94）をブランチに取り込んだマージ `549da6a` では、両方で変わった15件の JPEG が競合し、main の撮影のバイトを採った。この15件は item 47 の画面の変更を写していない。そのため、両方の変更を含む固定 HEAD `549da6aa671b1c3a5543de76cb0f4da07e35a2df` の clean tree から、main の `capture-gallery.mjs` で locale ごとに全件を撮影した。Home の8 PNG も、同じ理由で同じ固定 HEAD から撮影した。`8afd441` の撮影の41件は main に取り込まれず、この撮影で置き換えた。

日本語 run `2026-12-15T08-52-00-010Z-ja-d9829728` は21 JPEG、manifest SHA-256 `e0bbb24243860b997ab9283a7685f58c619397f3afa36372e572e8fb0b6d0014`、network SHA-256 `200de030b78ad24bd747d4cd84b75305912e8328234fbdf800742c4718d89971`、294 GET / 294 HTTP 200。英語 run `2026-12-15T08-54-02-829Z-en-080ad83e` は20 JPEG、manifest SHA-256 `12be83d71d4ffe93e600dfe92e579e421ce530efd8f93702b004f1b3c92e1f65`、network SHA-256 `b61895c645958cee1104682ce27ced5bf684998df235bd178025bc7a1c6d301c`、280 GET / 280 HTTP 200。両 run の固定 HEAD と build / 配信 digest `fade7aca2a6f4424a4419e73b1bc02c172e6c31431fe4c6c1f32da2c2e21ce92`（1474ファイル）は一致した。各 run の5証拠ファイルは manifest 記載の SHA-256 と一致し、遮断した要求、通信の失敗、ページのエラーは各0件。

両 run を確認したあと `node site/scripts/apply-gallery-capture.mjs <日本語 run> <英語 run>` を実行した。出力は `Applied 41 Gallery JPEGs from fixed head 549da6aa671b1c3a5543de76cb0f4da07e35a2df`、適用記録は無視対象の `site/screenshots/gallery-apply/0df6a54a-099e-4d22-a444-90f938146034/apply.json`（status `applied`、completedAt `2026-12-15T08:56:56.688Z`）。


| Gallery JPEG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧を並べて目視した差 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-account-recovery-en.jpg` | 1440×900 | `61a4a8bf95144a05764a61d0e42a73ed178b58ab177a7e925cae46e384b9f793` | `61a4a8bf95144a05764a61d0e42a73ed178b58ab177a7e925cae46e384b9f793` | バイト一致 |
| `site/public/gallery-images/pages-account-recovery.jpg` | 1440×900 | `ee058b59a76cff7b678302dd3a59bcfb83b49553a8b5132cece7697caa246d8e` | `ee058b59a76cff7b678302dd3a59bcfb83b49553a8b5132cece7697caa246d8e` | バイト一致 |
| `site/public/gallery-images/pages-analysis-overview-en.jpg` | 1440×900 | `f13576006f5736dbd7dee1bff2911d464a8cdaca627cd7d2630da1d8ea9e2182` | `97a8e87ed11ac529e501b4fe9dbd43bb960651bf4fa1f059ef475181d6186fb0` | 推移の指標の選択（"Customer churn rate"）が1行に収まった（置換前は2行）。枠が970pxから950pxになり（空きの割合0）、1440×900への縮小率が変わったため、画像の全体で画素が変わった |
| `site/public/gallery-images/pages-analysis-overview.jpg` | 1440×900 | `eba407b84c701b8732cce420b2781ad5d551094d3ea306de04ef65edb110b313` | `eba407b84c701b8732cce420b2781ad5d551094d3ea306de04ef65edb110b313` | バイト一致 |
| `site/public/gallery-images/pages-comparison-report-en.jpg` | 1440×900 | `c39fea4bc6b5cfa5ad6130e7c64cd52de87edd48f16097fc522cd9e3221876f9` | `b441846e4f6d7ad5d0995d53b5f849a58c94e81a16ef0079e08a88beac3b04d5` | 指標の選択（"Customer churn rate"）が1行に収まり、その下の推移のグラフが上に詰まった。凡例の "Previous month" の印が実線から破線になった（画素が変わったのは y 488〜852 の範囲） |
| `site/public/gallery-images/pages-comparison-report.jpg` | 1440×900 | `4176c0ff46e850d0d58f66b86ecc580a1b8de9ce1a52cfc0b0e3700e19330c10` | `f3489ef4c233749b194a36b4be28cc5aafd80f5d10bbf0bd04631531895b6fe5` | 凡例の「前月」の印が実線から破線になった（画素が変わったのは凡例の x 639〜791、y 792〜816 の範囲だけ） |
| `site/public/gallery-images/pages-contract-registration-en.jpg` | 1440×900 | `f7c08475e6b4ede2dca9eab01dc2fe94fde62d32592f5c380223add7fa63387f` | `f7c08475e6b4ede2dca9eab01dc2fe94fde62d32592f5c380223add7fa63387f` | バイト一致 |
| `site/public/gallery-images/pages-contract-registration.jpg` | 1440×900 | `559399ba7cc7ef74f8b082caa1127680df0bc9d8c9b5401ec553e2c0238ce530` | `559399ba7cc7ef74f8b082caa1127680df0bc9d8c9b5401ec553e2c0238ce530` | バイト一致 |
| `site/public/gallery-images/pages-data-list-en.jpg` | 1440×900 | `88292e3ec297c4dea2f17deb27889cf78bb7c037b6967642095cc56176931d4e` | `88292e3ec297c4dea2f17deb27889cf78bb7c037b6967642095cc56176931d4e` | バイト一致 |
| `site/public/gallery-images/pages-data-list.jpg` | 1440×900 | `ce32ad9ef9cfe00bab00f2bdeb7560999f07ad9d9a921e698fa5602312c7f3bd` | `ce32ad9ef9cfe00bab00f2bdeb7560999f07ad9d9a921e698fa5602312c7f3bd` | バイト一致 |
| `site/public/gallery-images/pages-drill-down-detail-en.jpg` | 1440×900 | `f4e458666cbcc3691e0a36ca8d2cc3be6f10ec50c2574c3938ad606f8816da25` | `6d8a807996e9c4478858eea6119a555ef7e31048f00f85084f872d619920a812` | 一覧の見出しが "customer list" から "Customer list" になった（画素が変わったのは見出しの範囲だけ） |
| `site/public/gallery-images/pages-drill-down-detail.jpg` | 1440×900 | `7ee84c361d0f59aa638e4bd7fc08940e8c9702265af9223b674cac0bcd6874e3` | `7ee84c361d0f59aa638e4bd7fc08940e8c9702265af9223b674cac0bcd6874e3` | バイト一致 |
| `site/public/gallery-images/pages-import-en.jpg` | 1440×900 | `4ecefb4318c3f9b27be99a7debf89539f3455d417f13ed92c765abdb8563573e` | `b3a5db3f92924c34468520e3e4afce38a5f69a82f3003e48981c65920a5cdf22` | ファイルの選択のボタンが「ファイルを選択」から "Choose file" になった（画素が変わったのはボタンの範囲だけ） |
| `site/public/gallery-images/pages-import.jpg` | 1440×900 | `8a3d15368e4677b6f6849d86efdb74d3c404bdb50561ec71f5130d037177b024` | `8a3d15368e4677b6f6849d86efdb74d3c404bdb50561ec71f5130d037177b024` | バイト一致 |
| `site/public/gallery-images/pages-initial-setup-en.jpg` | 1440×900 | `e94106434fa64cdab1310da0fe6d2357913a0f46eb6908a7f57542276826c503` | `e94106434fa64cdab1310da0fe6d2357913a0f46eb6908a7f57542276826c503` | バイト一致 |
| `site/public/gallery-images/pages-initial-setup.jpg` | 1440×900 | `502c5ad0c13cdfa4dbe996edc2f26bce859f0f13988b74ae2d7f17a4073aa117` | `502c5ad0c13cdfa4dbe996edc2f26bce859f0f13988b74ae2d7f17a4073aa117` | バイト一致 |
| `site/public/gallery-images/pages-member-management-en.jpg` | 1440×900 | `993dc149cb9468036f2a87789e82003c4e1484820be54b87c22bf08ad197d882` | `240e761a7153e7692d121c9670538d110b044a641b7fbf95e93388722f405778` | "invite members"、"all roles"、"all states"、"name"、"owner"、"administrator"、"viewer"、"valid"、"Suspension of use"、"deadline" が "Invite members"、"All roles"、"All statuses"、"Name"、"Owner"、"Administrator"、"Viewer"、"Active"、"Deactivated"、"Expires" になった。自分の行は "Hanako Sato(myself)" から "Hanako Sato (you)"（空白で区切る）になった |
| `site/public/gallery-images/pages-member-management.jpg` | 1440×900 | `0ee63591abf0ab7e7d8a01be44eba51614fc97b12ce7c7bb6f200a1c0c889877` | `0ee63591abf0ab7e7d8a01be44eba51614fc97b12ce7c7bb6f200a1c0c889877` | バイト一致 |
| `site/public/gallery-images/pages-notification-settings-en.jpg` | 1440×900 | `3edbac17b22624fb897f17d0c0c720662d6831fafde3f12875eb1b9aba267cef` | `838bc3515b4085f1d3078db0096c6b3573fc0f125a12efa05755152d20246b3a` | 受け取り方の節の "Demo: settings here use simulated processing. Email and push notifications are not sent." と、業務の行の "Push is your choice (default: do not receive)." がなくなり、その分、行が上に詰まり、下に製品のお知らせの行と端末の通知の許可の文が写った（画素が変わったのは表の x 536〜1224、y 336 以下の範囲） |
| `site/public/gallery-images/pages-notification-settings.jpg` | 1440×900 | `b4799811ee7cac43b8343ee44572ddf01c0be26fb79fe31a15cd422acb77dc9b` | `46f5c5e88a48261524d4a6ad1e9dc562fb3aa13fc21466f93c5b44946a945541` | 「検証用の表示：この画面の設定は模擬の処理です。メールとプッシュ通知は送信しません。」と、業務の行の「プッシュ通知は、あなたが選んだ設定です（標準：受け取らない）。」がなくなり、その分、行が上に詰まり、下に製品のお知らせの行と端末の通知の許可の文が写った（画素が変わったのは表の x 536〜1224、y 336 以下の範囲） |
| `site/public/gallery-images/pages-operational-dashboard-en.jpg` | 1440×900 | `be9f7b9eb4fab7878738f9e4f9a91aeb0c4a687248902dfb443812f68eeb9717` | `c4532713de6a7b7c1c221f6bdc137328e55ec8d8363272e64f6b8fa1199a043b` | 業務時間の "09:00〜18:00" が "09:00–18:00" になった。今日の処理件数の目標の名前が "Daily target 12 compared with" から "Daily target 12" になった（画素が変わったのは x 104〜319、y 488〜583 の範囲だけ） |
| `site/public/gallery-images/pages-operational-dashboard.jpg` | 1440×900 | `1caa132094beb61f34830737894194bb45c994d4d176f7875e0b7fc64df5bb76` | `1caa132094beb61f34830737894194bb45c994d4d176f7875e0b7fc64df5bb76` | バイト一致 |
| `site/public/gallery-images/pages-organization-settings-en.jpg` | 1440×900 | `9e8135452f8a2f83bf4a86255a677cbc46d8a873160154830624dbbf7c1d312d` | `9e8135452f8a2f83bf4a86255a677cbc46d8a873160154830624dbbf7c1d312d` | バイト一致 |
| `site/public/gallery-images/pages-organization-settings.jpg` | 1440×900 | `105ed587765ace5fec34b4761cb479807f29aa44f440f622648b3f4e8538fae6` | `105ed587765ace5fec34b4761cb479807f29aa44f440f622648b3f4e8538fae6` | バイト一致 |
| `site/public/gallery-images/pages-profile-settings-en.jpg` | 1440×900 | `7a292a348012cc1cfbd44893c169fae834fc2ee3e6c5cbc47f0194492a50a64d` | `7a292a348012cc1cfbd44893c169fae834fc2ee3e6c5cbc47f0194492a50a64d` | バイト一致 |
| `site/public/gallery-images/pages-profile-settings.jpg` | 1440×900 | `df6d6a111854897000eff02549c44d043fdd30d19cf3899b5c0ed525fa0ee2ba` | `df6d6a111854897000eff02549c44d043fdd30d19cf3899b5c0ed525fa0ee2ba` | バイト一致 |
| `site/public/gallery-images/pages-record-create-en.jpg` | 1440×900 | `c075bf24633363917b0743d27a123d2fadc8d9e1343e1722eaf354e741998e33` | `c075bf24633363917b0743d27a123d2fadc8d9e1343e1722eaf354e741998e33` | バイト一致 |
| `site/public/gallery-images/pages-record-create.jpg` | 1440×900 | `410dd5e21386d7322f6dd480dd69c3d42d75847de39131ca7223c80323b1425e` | `410dd5e21386d7322f6dd480dd69c3d42d75847de39131ca7223c80323b1425e` | バイト一致 |
| `site/public/gallery-images/pages-record-detail-en.jpg` | 1440×900 | `11f276383a16db19e63e03c3f8930e6aa502278d612dbf39cc7e5c346a4e472a` | `ebc1322808756009ecc8d1edbf1185b158d3b085e7e69d494068d50702205f34` | 節の見出しと契約の表の列の見出しが "situation" から "Status" になった。列の見出しが短くなった分、契約の表の列の位置が変わった（画素が変わったのは x 24〜927、y 168〜839 の範囲） |
| `site/public/gallery-images/pages-record-detail.jpg` | 1440×900 | `5f5656a95828195c77cae12650e5c73da88647736dbdd2e03c629648640ab69f` | `5f5656a95828195c77cae12650e5c73da88647736dbdd2e03c629648640ab69f` | バイト一致 |
| `site/public/gallery-images/pages-record-edit-en.jpg` | 1440×900 | `cdddb99067b92ee028979b5f5ffa9728ba8e170f7286c164fd6111027dcda217` | `cf2660e7ea0b2b8b213f953bc7bed085c4aee623d9dc96078e58a39b733257cc` | 見出しが「富士見印刷株式会社edit」から「Edit 富士見印刷株式会社」に、節の見出しが "contacts and notes" から "Contacts and notes" になった |
| `site/public/gallery-images/pages-record-edit.jpg` | 1440×900 | `67a592f0a757390dac4c1afc51bd592775b6c98533dae5dd73c483e829de8ca6` | `67a592f0a757390dac4c1afc51bd592775b6c98533dae5dd73c483e829de8ca6` | バイト一致 |
| `site/public/gallery-images/pages-role-management-en.jpg` | 1440×900 | `cf60dd96b1fb05275b63532e457a186413f6a00aa4eeaa85944f46ef179a33b7` | `6f4d89d9bb42636ddefba4d0364e72e3e9927a9ceffecfa09cfbd9350c4676ec` | "create role"、小文字のロールの名前、"1 members"、"1 invitations" が "Create role"、"Owner"・"Administrator"・"Viewer"、"1 member"、"1 invitation" になった |
| `site/public/gallery-images/pages-role-management.jpg` | 1440×900 | `9a893fe2fbec1c3296fdce1359abd0371541e123c64dcc5270f3c14077feb42c` | `9a893fe2fbec1c3296fdce1359abd0371541e123c64dcc5270f3c14077feb42c` | バイト一致 |
| `site/public/gallery-images/pages-sign-in-en.jpg` | 1440×900 | `f6c69c1334684717c41fea5a6351faba804419f1d0218f58867e59a9ba77b927` | `f6c69c1334684717c41fea5a6351faba804419f1d0218f58867e59a9ba77b927` | バイト一致 |
| `site/public/gallery-images/pages-sign-in.jpg` | 1440×900 | `a8223c5600f917ab3480dd640e601a23d659ad3024230a2c27bca164fbc16d0e` | `a8223c5600f917ab3480dd640e601a23d659ad3024230a2c27bca164fbc16d0e` | バイト一致 |
| `site/public/gallery-images/pages-sign-up-en.jpg` | 1440×900 | `d76d6c3a28e33af5eb998fcb33d18bbe31f31d524e6744a8d8922257deb98147` | `d76d6c3a28e33af5eb998fcb33d18bbe31f31d524e6744a8d8922257deb98147` | バイト一致 |
| `site/public/gallery-images/pages-sign-up.jpg` | 1440×900 | `79ec37f9645a985e6542f5e486e9e6c58a92561e40d62d5b97d1dd002b6be113` | `79ec37f9645a985e6542f5e486e9e6c58a92561e40d62d5b97d1dd002b6be113` | バイト一致 |
| `site/public/gallery-images/pages-strategic-dashboard-en.jpg` | 1440×900 | `132a18d93c7e73cb23719a5f024e90b4038023979e00354f59e0a9a38cbebf48` | `77c2e23f9f42d21f230c2ed296ebb94f13f2133be5915ca026422846db73f6bc` | 比較の理由が2行の文から1行の "Not compared (today in progress)" になり、MRR の下の "Target exceeded" がなくなった。目標と上限の名前から " compared with" がなくなり、解約率と売上の値（"1.0pt remaining"、"76.9%"）が名前と同じ行に収まった（置換前は値が次の行）。内容が上に詰まり、下端の "View churned customers" の下は Page の背景（空きの割合0.13） |
| `site/public/gallery-images/pages-strategic-dashboard.jpg` | 1440×900 | `fa400796bd89af7b29c6ac6fcd3aa31f215125dc51cf3362251ceb5c574dc36a` | `a1bfac312019472882c30be028c0e454f9d1548e1d7a3f582fd13a10c7358615` | 比較の理由が2行の「今日のデータは集計の途中のため、比較期間の確定した値と公平に比べられません」から1行の「増減は示しません（今日は集計の途中）」になり、MRR の下の「目標を超えています」がなくなった。内容が上に詰まり、下端の「解約した企業を見る」の下は Page の背景（空きの割合0.13） |
| `site/public/gallery-images/reference-app.jpg` | 1440×900 | `9fb245ee2faf648f489ca0c0e552719852daf0501d81ad3a422da1d2951bc904` | `cbc49a3e510d150d008d4b09e33cf406c47487377989dfb3022fc8e176b62b90` | Strategic Dashboard と同じく、比較の理由が1行の「増減は示しません（今日は集計の途中）」になり、MRR の下の「目標を超えています」がなくなった。内容が上に詰まり、900pxの枠では空きの割合が0.22になったため、940pxの枠（空きの割合0）を900pxに縮小した。主要な指標の2行目（契約企業数、解約率、粗利率、売上）が写る |

現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `94638e01f1ae91263b7a020c3899a64e22dfae7e34b9ab81d5d553ac9f84069d`（置換前は `bc09534cbfc9bd411ac6008b23cc71577c93a3e4891bb17c3b2be90361e8e8b0`）。

新旧41組を並べて目視し、画素の差を測った。15件は表の説明のとおり内容が変わった（`8afd441` の撮影と同じ表示の変更）。26件は前節の main の撮影とバイト一致した。変わった15件に、欠けた文字、最後の1〜2文字だけを次の行に送る折り返し、内容のない大きな領域はない。空きの割合（manifest の `framing.blank`）は、Reference Application、Analysis Overview の英語、通知の設定の英語、Operational Dashboard の英語が0、通知の設定の日本語が0.02、Drill-down Detail の英語と Roles の英語が0.03、Record Detail の英語と Record Edit の英語が0.05、Comparison Report の英語が0.07、Members の英語が0.08、Comparison Report の日本語が0.09、Strategic Dashboard の日英が0.13、Import の英語が0.32。Reference Application は、比較の理由と状態の文が短くなった分、内容が上に詰まり、900pxの枠の空きの割合が0.22になったため、`capture-gallery.mjs` が高い枠を試し、940pxの枠（空きの割合0）を900pxに縮小した。Strategic Dashboard の日英は空きの割合が20%以下のため、高い枠を試さない。Import の英語（0.32）は、高い枠でも空きが減らないため900pxの枠のままで、空きの割合は前節の画像と同じ。Operational Dashboard の英語の画像は下端が棒グラフの途中で終わる。画素が変わったのは x 104〜319、y 488〜583 の範囲だけで、下端を含むその外の画素は前節の画像と同じ。41件のどれも、検証用の操作の枠を写していない。置換前41件の原バイト、両 run の証拠一式と適用記録は、リポジトリ外の管理証拠に保管した。

Home の8 PNG は、前節の `capture-home.mjs` に、撮影の前に「利用開始の準備」/ "Getting started" のボタンが操作できる状態（`data-disabled` のない状態）になるまで待つ処理を加えたスクリプト（リポジトリ外の管理証拠、SHA-256 `b321cde10946ae437c6b65bb9e4f519fc89f757fe2fb12aed89b77901fd4eeeb`）で撮影した。前節の8件のうち7件は、このボタンを操作できない状態（薄い文字）で写していた（英語のダークのデスクトップの1件だけが操作できる状態）。そのほかの手順は前節と同じ。run `2026-12-15T08-55-52-634Z-home-ce2989eb`、manifest SHA-256 `8d37540e9a5a369340df9ad1ebc196551df4a4b57836e886be76f75bf7457b39`、network SHA-256 `1486a563cb6d113db5de03e9dcfcb9e6f45061dc0433ebad3509b2139baa3e32`、112 GET / 112 HTTP 200。build と配信の digest は `fade7aca2a6f4424a4419e73b1bc02c172e6c31431fe4c6c1f32da2c2e21ce92`（1474ファイル）。5証拠ファイルは manifest 記載の SHA-256 と一致し、遮断した要求、通信の失敗、ページのエラーは各0件。

| Home PNG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧を並べて目視した差 |
| --- | --- | --- | --- | --- |
| `site/public/images/reference-application-dashboard.png` | 1440×900 | `e48a8cbb03e4e87b8f5477de2094cd42643c43b63c1f8823b739ddbb8613b5e6` | `9c7a7738000a66ffb0726496cdb016789efcfb734176501e884348963c137f1c` | 比較の理由が2行の「今日のデータは集計の途中のため、比較期間の確定した値と公平に比べられません」から1行の「増減は示しません（今日は集計の途中）」になり、MRR の下の「目標を超えています」がなくなった。その分、内容が上に詰まった。「利用開始の準備 4/4」のボタンが操作できる状態で写る |
| `site/public/images/reference-application-dashboard-mobile.png` | 390×1200 | `7e0e2bc189017c20028dd24752bffdd4afdea0eb31237ffe0a8c449a82a6bf3d` | `eec421bac9f324b3f97fbcaef06a78d2a0cc40430b9fd66e44d1b5b95984a424` | 同上 |
| `site/public/images/reference-application-dashboard-dark.png` | 1440×900 | `4f013b29223731465b791cb8086551d7428c8f0ff711712472145b26c915bcd3` | `7e6fde47a0f2badef2aeabedbe777821f7bf1b3f05e2ea6ae46fc5b32684d114` | 同上 |
| `site/public/images/reference-application-dashboard-dark-mobile.png` | 390×1200 | `d9850aaf9a83e6b629f8a8147bf1308a4feed68a4fc3672635149ba9ccf85dca` | `212d5b86d17ad5d0ca7f3bfc6118fb434d99aa86bdedfef9b09e742fb9ea524d` | 同上 |
| `site/public/images/reference-application-dashboard-en.png` | 1440×900 | `7c77181caaf4da3e4157a780f6639a5f32bdb4c3fc978cd99e407e01f97083c0` | `aa18d5d934d8d1e86a408c87be127e1597407f83e74cc0897389cb9a46a8dda8` | 比較の理由が2行の "Today's data is still being aggregated, so it cannot be fairly compared with the completed comparison period." から1行の "Not compared (today in progress)" になり、MRR の下の "Target exceeded" と、目標の名前の " compared with" がなくなった。その分、内容が上に詰まった。"Getting started 4/4" のボタンが操作できる状態で写る |
| `site/public/images/reference-application-dashboard-en-mobile.png` | 390×1200 | `9f7bf96781fd6ad13e6e9862c92cdab39413be8e7d9d912c366466fc4e3afc11` | `eb2ee144c4f40fb424c1b5c4d617757206b0585b9cfc7a2d854c85df274ffe7a` | 同上 |
| `site/public/images/reference-application-dashboard-en-dark.png` | 1440×900 | `607a79c35d73fb1f74b454ab58d915b7fe03595f65d9fbd21bf697e9fb1380e6` | `d120c5606940fedb0ddc6e11cee165964df176667ff599761c1cb82e7782c7bb` | 比較の理由、"Target exceeded"、" compared with" の差は同上。"Getting started 4/4" のボタンは置換前も操作できる状態 |
| `site/public/images/reference-application-dashboard-en-dark-mobile.png` | 390×1200 | `da9b2d28a4162cbbbd7afdc1a453e649cf5c0d5eaa7508ad33f7c3e1fc0a409c` | `f3b3792190f49ad9f6a0561d7448d0dc0e2afc9c75f2f299dac0133e237601c4` | 英語のライトのデスクトップと同じ |

置換前41件と置換前8件の原バイト、3 run の証拠一式と適用記録は、リポジトリ外の管理証拠に保管した。撮影は共有 lock を4120秒待って取得し、同じ保持の中でサイトの検証（`site/playwright.config.ts` の124件、`site/playwright.dev.config.ts` の9件、すべて成功）を続け、終了後 exit 0 で解放した。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## 独立したレビューの英語の文言の修正後の全件撮影（2026-12-17）

[英語の文言と比較の理由と凡例の印の全件撮影](#英語の文言と比較の理由と凡例の印の全件撮影2026-12-15)の後、item 47 のブランチ（PR #96）は、独立したレビュー（`ae8b6d6` に対するもの）の指摘を `9b2918e` と `eb804f7` で直した。画面の変更は、英語の文言（Record Detail の "Contracts"、"Start date"、"Monthly fee"、ログインの "Password"、初期設定の "Log out"、Operational Dashboard の区切りの "·"、通知の設定の控える時間の文、エラーと「見つからない」の見出しの先頭の大文字）、英語の比較の理由（"No change shown (…)"）、実線の凡例の印の幅（12pxから、破線の印と同じ16px）、業務の履歴の日付の形、ダッシュボードの取得の失敗の説明の文の削除、Operational Dashboard の申込の日時の語（「受付」から「申込」、"Received" から "Submitted"）である。41件の JPEG と Home の8 PNG を、固定 `eb804f7391bbaafffd9fba615a28f42c78a95194`（追跡対象の変更なし、未追跡のビルドの入力なし）で1回だけ撮影し、`capture-gallery.mjs` と `apply-gallery-capture.mjs` で適用した。撮影の方法は前節と同じ。

日本語 run `2026-12-17T11-22-18-128Z-ja-d3dc456d` は21 JPEG、manifest SHA-256 `dfd62c77c1ec2a9dedbb56bdf1bf468bceff6b2aa681fd3804cd64ab5ac08c3a`、network SHA-256 `5e959c2dd05777a9316341829083d150b715791650d01ffbb8877a1d1ac57162`、294 GET / 294 HTTP 200。英語 run `2026-12-17T11-23-43-793Z-en-5d29dd2d` は20 JPEG、manifest SHA-256 `f050b3872f2523655f3940ce76c9069c1e7358aac21a7cccf9f79527ede8ae80`、network SHA-256 `5007c41ada484e137fc0689949f4d45ad9a17cdf2d5c6b1deba7a2d301f5b992`、280 GET / 280 HTTP 200。両 run の build digest と served digest は `1cf414cd6e6765f8330233ac9d5838c32501d23da39e712fd57a89aa50b855ab`（1474ファイル）で、遮断した要求、通信の失敗、ページのエラーは各0件。

両 run を確認したあと `node site/scripts/apply-gallery-capture.mjs <日本語 run> <英語 run>` を実行した。出力は `Applied 41 Gallery JPEGs from fixed head eb804f7391bbaafffd9fba615a28f42c78a95194`、適用記録は無視対象の `site/screenshots/gallery-apply/07c3e20a-a59e-453a-a27f-8c32a9ad3c9c/apply.json`（status `applied`、completedAt `2026-12-17T11:25:40.355Z`）。

| Gallery JPEG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧を並べて目視した差 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-account-recovery-en.jpg` | 1440×900 | `61a4a8bf95144a05764a61d0e42a73ed178b58ab177a7e925cae46e384b9f793` | `61a4a8bf95144a05764a61d0e42a73ed178b58ab177a7e925cae46e384b9f793` | バイト一致 |
| `site/public/gallery-images/pages-account-recovery.jpg` | 1440×900 | `ee058b59a76cff7b678302dd3a59bcfb83b49553a8b5132cece7697caa246d8e` | `ee058b59a76cff7b678302dd3a59bcfb83b49553a8b5132cece7697caa246d8e` | バイト一致 |
| `site/public/gallery-images/pages-analysis-overview-en.jpg` | 1440×900 | `f13576006f5736dbd7dee1bff2911d464a8cdaca627cd7d2630da1d8ea9e2182` | `f13576006f5736dbd7dee1bff2911d464a8cdaca627cd7d2630da1d8ea9e2182` | バイト一致 |
| `site/public/gallery-images/pages-analysis-overview.jpg` | 1440×900 | `eba407b84c701b8732cce420b2781ad5d551094d3ea306de04ef65edb110b313` | `eba407b84c701b8732cce420b2781ad5d551094d3ea306de04ef65edb110b313` | バイト一致 |
| `site/public/gallery-images/pages-comparison-report-en.jpg` | 1440×900 | `96d951a95c4c630386357b20e5592f7ea0a5b187158e29e38759e78056979fd7` | `c39fea4bc6b5cfa5ad6130e7c64cd52de87edd48f16097fc522cd9e3221876f9` | 凡例の "Current period" の実線の印が、"Previous month" の破線の印と同じ幅になり、凡例の文字がその分右に移った（画素が変わったのは凡例の x 591〜839、y 815〜832 の範囲だけ） |
| `site/public/gallery-images/pages-comparison-report.jpg` | 1440×900 | `d53f442ac804fe9ec8a99c928fd04d12d027ce283ebbfdb6afa7ff869599a9b5` | `4176c0ff46e850d0d58f66b86ecc580a1b8de9ce1a52cfc0b0e3700e19330c10` | 凡例の「現在の期間」の実線の印が、「前月」の破線の印と同じ幅になり、凡例の文字がその分右に移った（画素が変わったのは凡例の x 639〜791、y 792〜816 の範囲だけ） |
| `site/public/gallery-images/pages-contract-registration-en.jpg` | 1440×900 | `f7c08475e6b4ede2dca9eab01dc2fe94fde62d32592f5c380223add7fa63387f` | `f7c08475e6b4ede2dca9eab01dc2fe94fde62d32592f5c380223add7fa63387f` | バイト一致 |
| `site/public/gallery-images/pages-contract-registration.jpg` | 1440×900 | `559399ba7cc7ef74f8b082caa1127680df0bc9d8c9b5401ec553e2c0238ce530` | `559399ba7cc7ef74f8b082caa1127680df0bc9d8c9b5401ec553e2c0238ce530` | バイト一致 |
| `site/public/gallery-images/pages-data-list-en.jpg` | 1440×900 | `88292e3ec297c4dea2f17deb27889cf78bb7c037b6967642095cc56176931d4e` | `88292e3ec297c4dea2f17deb27889cf78bb7c037b6967642095cc56176931d4e` | バイト一致 |
| `site/public/gallery-images/pages-data-list.jpg` | 1440×900 | `ce32ad9ef9cfe00bab00f2bdeb7560999f07ad9d9a921e698fa5602312c7f3bd` | `ce32ad9ef9cfe00bab00f2bdeb7560999f07ad9d9a921e698fa5602312c7f3bd` | バイト一致 |
| `site/public/gallery-images/pages-drill-down-detail-en.jpg` | 1440×900 | `f4e458666cbcc3691e0a36ca8d2cc3be6f10ec50c2574c3938ad606f8816da25` | `f4e458666cbcc3691e0a36ca8d2cc3be6f10ec50c2574c3938ad606f8816da25` | バイト一致 |
| `site/public/gallery-images/pages-drill-down-detail.jpg` | 1440×900 | `7ee84c361d0f59aa638e4bd7fc08940e8c9702265af9223b674cac0bcd6874e3` | `7ee84c361d0f59aa638e4bd7fc08940e8c9702265af9223b674cac0bcd6874e3` | バイト一致 |
| `site/public/gallery-images/pages-import-en.jpg` | 1440×900 | `4ecefb4318c3f9b27be99a7debf89539f3455d417f13ed92c765abdb8563573e` | `4ecefb4318c3f9b27be99a7debf89539f3455d417f13ed92c765abdb8563573e` | バイト一致 |
| `site/public/gallery-images/pages-import.jpg` | 1440×900 | `8a3d15368e4677b6f6849d86efdb74d3c404bdb50561ec71f5130d037177b024` | `8a3d15368e4677b6f6849d86efdb74d3c404bdb50561ec71f5130d037177b024` | バイト一致 |
| `site/public/gallery-images/pages-initial-setup-en.jpg` | 1440×900 | `70529c20bb91a75bf537fb4f00c799abe37a42edf290f0dd07039593b991439e` | `e94106434fa64cdab1310da0fe6d2357913a0f46eb6908a7f57542276826c503` | ログアウトの操作の名前が "Logout" から "Log out" になった（画素が変わったのは x 712〜743、y 648〜663 の範囲だけ） |
| `site/public/gallery-images/pages-initial-setup.jpg` | 1440×900 | `502c5ad0c13cdfa4dbe996edc2f26bce859f0f13988b74ae2d7f17a4073aa117` | `502c5ad0c13cdfa4dbe996edc2f26bce859f0f13988b74ae2d7f17a4073aa117` | バイト一致 |
| `site/public/gallery-images/pages-member-management-en.jpg` | 1440×900 | `993dc149cb9468036f2a87789e82003c4e1484820be54b87c22bf08ad197d882` | `993dc149cb9468036f2a87789e82003c4e1484820be54b87c22bf08ad197d882` | バイト一致 |
| `site/public/gallery-images/pages-member-management.jpg` | 1440×900 | `0ee63591abf0ab7e7d8a01be44eba51614fc97b12ce7c7bb6f200a1c0c889877` | `0ee63591abf0ab7e7d8a01be44eba51614fc97b12ce7c7bb6f200a1c0c889877` | バイト一致 |
| `site/public/gallery-images/pages-notification-settings-en.jpg` | 1440×900 | `3edbac17b22624fb897f17d0c0c720662d6831fafde3f12875eb1b9aba267cef` | `3edbac17b22624fb897f17d0c0c720662d6831fafde3f12875eb1b9aba267cef` | バイト一致 |
| `site/public/gallery-images/pages-notification-settings.jpg` | 1440×900 | `b4799811ee7cac43b8343ee44572ddf01c0be26fb79fe31a15cd422acb77dc9b` | `b4799811ee7cac43b8343ee44572ddf01c0be26fb79fe31a15cd422acb77dc9b` | バイト一致 |
| `site/public/gallery-images/pages-operational-dashboard-en.jpg` | 1440×900 | `25560ed29a14606530cf2edeea82ec8d64db75cc0d18c29fa3f39612e676cd2a` | `be9f7b9eb4fab7878738f9e4f9a91aeb0c4a687248902dfb443812f68eeb9717` | 対応が必要な事項の、重大度と題名の間の区切りが「・」から "·" になった（画素が変わったのは x 112〜567、y 152〜239 の範囲だけ）。処理を待っている申込の行は枠の外 |
| `site/public/gallery-images/pages-operational-dashboard.jpg` | 1440×900 | `1caa132094beb61f34830737894194bb45c994d4d176f7875e0b7fc64df5bb76` | `1caa132094beb61f34830737894194bb45c994d4d176f7875e0b7fc64df5bb76` | バイト一致 |
| `site/public/gallery-images/pages-organization-settings-en.jpg` | 1440×900 | `9e8135452f8a2f83bf4a86255a677cbc46d8a873160154830624dbbf7c1d312d` | `9e8135452f8a2f83bf4a86255a677cbc46d8a873160154830624dbbf7c1d312d` | バイト一致 |
| `site/public/gallery-images/pages-organization-settings.jpg` | 1440×900 | `105ed587765ace5fec34b4761cb479807f29aa44f440f622648b3f4e8538fae6` | `105ed587765ace5fec34b4761cb479807f29aa44f440f622648b3f4e8538fae6` | バイト一致 |
| `site/public/gallery-images/pages-profile-settings-en.jpg` | 1440×900 | `7a292a348012cc1cfbd44893c169fae834fc2ee3e6c5cbc47f0194492a50a64d` | `7a292a348012cc1cfbd44893c169fae834fc2ee3e6c5cbc47f0194492a50a64d` | バイト一致 |
| `site/public/gallery-images/pages-profile-settings.jpg` | 1440×900 | `df6d6a111854897000eff02549c44d043fdd30d19cf3899b5c0ed525fa0ee2ba` | `df6d6a111854897000eff02549c44d043fdd30d19cf3899b5c0ed525fa0ee2ba` | バイト一致 |
| `site/public/gallery-images/pages-record-create-en.jpg` | 1440×900 | `c075bf24633363917b0743d27a123d2fadc8d9e1343e1722eaf354e741998e33` | `c075bf24633363917b0743d27a123d2fadc8d9e1343e1722eaf354e741998e33` | バイト一致 |
| `site/public/gallery-images/pages-record-create.jpg` | 1440×900 | `410dd5e21386d7322f6dd480dd69c3d42d75847de39131ca7223c80323b1425e` | `410dd5e21386d7322f6dd480dd69c3d42d75847de39131ca7223c80323b1425e` | バイト一致 |
| `site/public/gallery-images/pages-record-detail-en.jpg` | 1440×900 | `63f826c0ba874d78a1c1825d7041656bd19ff721347a9c36db43d42ce62b867c` | `11f276383a16db19e63e03c3f8930e6aa502278d612dbf39cc7e5c346a4e472a` | 節の見出しが "contract" から "Contracts" に、契約の表の列の見出しが "Monthly amount of contract" から "Monthly fee" に、"start date" から "Start date" になった。列の見出しが短くなった分、表の列の位置が変わった（画素が変わったのは x 24〜927、y 696〜839 の範囲）。業務の履歴は枠の外 |
| `site/public/gallery-images/pages-record-detail.jpg` | 1440×900 | `5f5656a95828195c77cae12650e5c73da88647736dbdd2e03c629648640ab69f` | `5f5656a95828195c77cae12650e5c73da88647736dbdd2e03c629648640ab69f` | バイト一致 |
| `site/public/gallery-images/pages-record-edit-en.jpg` | 1440×900 | `cdddb99067b92ee028979b5f5ffa9728ba8e170f7286c164fd6111027dcda217` | `cdddb99067b92ee028979b5f5ffa9728ba8e170f7286c164fd6111027dcda217` | バイト一致 |
| `site/public/gallery-images/pages-record-edit.jpg` | 1440×900 | `67a592f0a757390dac4c1afc51bd592775b6c98533dae5dd73c483e829de8ca6` | `67a592f0a757390dac4c1afc51bd592775b6c98533dae5dd73c483e829de8ca6` | バイト一致 |
| `site/public/gallery-images/pages-role-management-en.jpg` | 1440×900 | `cf60dd96b1fb05275b63532e457a186413f6a00aa4eeaa85944f46ef179a33b7` | `cf60dd96b1fb05275b63532e457a186413f6a00aa4eeaa85944f46ef179a33b7` | バイト一致 |
| `site/public/gallery-images/pages-role-management.jpg` | 1440×900 | `9a893fe2fbec1c3296fdce1359abd0371541e123c64dcc5270f3c14077feb42c` | `9a893fe2fbec1c3296fdce1359abd0371541e123c64dcc5270f3c14077feb42c` | バイト一致 |
| `site/public/gallery-images/pages-sign-in-en.jpg` | 1440×900 | `c9aa085f4e04acc4bcc7c6780828b40d736db8224d53cbd368c15f52b270835e` | `f6c69c1334684717c41fea5a6351faba804419f1d0218f58867e59a9ba77b927` | パスワードの項目の名前が "password" から "Password" になった（画素が変わったのは x 520〜551、y 336〜351 の範囲だけ） |
| `site/public/gallery-images/pages-sign-in.jpg` | 1440×900 | `a8223c5600f917ab3480dd640e601a23d659ad3024230a2c27bca164fbc16d0e` | `a8223c5600f917ab3480dd640e601a23d659ad3024230a2c27bca164fbc16d0e` | バイト一致 |
| `site/public/gallery-images/pages-sign-up-en.jpg` | 1440×900 | `d76d6c3a28e33af5eb998fcb33d18bbe31f31d524e6744a8d8922257deb98147` | `d76d6c3a28e33af5eb998fcb33d18bbe31f31d524e6744a8d8922257deb98147` | バイト一致 |
| `site/public/gallery-images/pages-sign-up.jpg` | 1440×900 | `79ec37f9645a985e6542f5e486e9e6c58a92561e40d62d5b97d1dd002b6be113` | `79ec37f9645a985e6542f5e486e9e6c58a92561e40d62d5b97d1dd002b6be113` | バイト一致 |
| `site/public/gallery-images/pages-strategic-dashboard-en.jpg` | 1440×900 | `a5c27c0a067806c4296dff097d75efdffbac51544e25a2c3f7816c71b5ae6e36` | `132a18d93c7e73cb23719a5f024e90b4038023979e00354f59e0a9a38cbebf48` | 比較の理由が "Not compared (today in progress)" から "No change shown (today in progress)" になった（画素が変わったのは x 304〜503、y 208〜223 の範囲だけ） |
| `site/public/gallery-images/pages-strategic-dashboard.jpg` | 1440×900 | `fa400796bd89af7b29c6ac6fcd3aa31f215125dc51cf3362251ceb5c574dc36a` | `fa400796bd89af7b29c6ac6fcd3aa31f215125dc51cf3362251ceb5c574dc36a` | バイト一致 |
| `site/public/gallery-images/reference-app.jpg` | 1440×900 | `9fb245ee2faf648f489ca0c0e552719852daf0501d81ad3a422da1d2951bc904` | `9fb245ee2faf648f489ca0c0e552719852daf0501d81ad3a422da1d2951bc904` | バイト一致 |

現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `dd0727bb7fec3f10965f9eb6bddaabbefee9578e7d09c74603f390411f30e319`（置換前は `94638e01f1ae91263b7a020c3899a64e22dfae7e34b9ab81d5d553ac9f84069d`）。

新旧41組の画素の差を測り、変わった7件は新旧を並べて目視した。7件は表の説明のとおり内容が変わり、34件は前節の `549da6a` の撮影とバイト一致した。変わった7件に、欠けた文字、最後の1〜2文字だけを次の行に送る折り返し、内容のない大きな領域はない。41件の空きの割合（manifest の `framing.blank`）と枠の高さは、前節の撮影と同じ。画面が変わったが画像が変わらなかったものは、変わった部分が枠の外にある（Operational Dashboard の日本語は申込の行、Record Detail の日本語と英語は業務の履歴が枠の外。Analysis Overview の枠は推移のグラフの凡例の上で終わり、Strategic Dashboard の枠には推移のグラフがない）。実線の凡例の印の画素が変わったのは、Comparison Report の2件だけである。

Home の8 PNG は、前節と同じ `capture-home.mjs`（リポジトリ外の管理証拠、SHA-256 `b321cde10946ae437c6b65bb9e4f519fc89f757fe2fb12aed89b77901fd4eeeb`）で、同じ固定 `eb804f7` から撮影した。run `2026-12-17T11-25-05-104Z-home-fe0da016`、manifest SHA-256 `94d1cb0eeb119636760352528625bd8a4c9fc0b8a2caec87045071d8975103ae`、network SHA-256 `1177dd9db5d8a54e77f8c59caad0f756275ecfc6a1b2b2a221216069cf59f2dc`、112 GET / 112 HTTP 200、遮断した要求、通信の失敗、ページのエラーは各0件、build digest は Gallery の2 run と同じ。8件を `site/public/images/` に複写した。

| Home PNG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧を並べて目視した差 |
| --- | --- | --- | --- | --- |
| `site/public/images/reference-application-dashboard.png` | 1440×900 | `e48a8cbb03e4e87b8f5477de2094cd42643c43b63c1f8823b739ddbb8613b5e6` | `e48a8cbb03e4e87b8f5477de2094cd42643c43b63c1f8823b739ddbb8613b5e6` | バイト一致 |
| `site/public/images/reference-application-dashboard-mobile.png` | 390×1200 | `7e0e2bc189017c20028dd24752bffdd4afdea0eb31237ffe0a8c449a82a6bf3d` | `7e0e2bc189017c20028dd24752bffdd4afdea0eb31237ffe0a8c449a82a6bf3d` | バイト一致 |
| `site/public/images/reference-application-dashboard-dark.png` | 1440×900 | `4f013b29223731465b791cb8086551d7428c8f0ff711712472145b26c915bcd3` | `4f013b29223731465b791cb8086551d7428c8f0ff711712472145b26c915bcd3` | バイト一致 |
| `site/public/images/reference-application-dashboard-dark-mobile.png` | 390×1200 | `d9850aaf9a83e6b629f8a8147bf1308a4feed68a4fc3672635149ba9ccf85dca` | `d9850aaf9a83e6b629f8a8147bf1308a4feed68a4fc3672635149ba9ccf85dca` | バイト一致 |
| `site/public/images/reference-application-dashboard-en.png` | 1440×900 | `5d4d37d8145f6b7eba76ef38442fbd5b041037e6f5cc76dfddf907a0c5434f91` | `7c77181caaf4da3e4157a780f6639a5f32bdb4c3fc978cd99e407e01f97083c0` | 比較の理由が "Not compared (today in progress)" から "No change shown (today in progress)" になった（画素が変わったのは x 544〜738、y 272〜284 の範囲だけ） |
| `site/public/images/reference-application-dashboard-en-mobile.png` | 390×1200 | `4f0b342e298219b583eec72e24cde9f8ca3aada34a6d7f27b608268084549a6c` | `9f7bf96781fd6ad13e6e9862c92cdab39413be8e7d9d912c366466fc4e3afc11` | 同上（画素が変わったのは x 32〜226、y 368〜380 の範囲。そのほかに、2つの選択の左の枠の x 16 の6画素が、値で1/255だけ異なる） |
| `site/public/images/reference-application-dashboard-en-dark.png` | 1440×900 | `53c256a0c606c571d8c88158bc935006eecde075e2b6439b60caf023bb79027d` | `607a79c35d73fb1f74b454ab58d915b7fe03595f65d9fbd21bf697e9fb1380e6` | 同上（画素が変わったのは x 544〜738、y 272〜284 の範囲だけ） |
| `site/public/images/reference-application-dashboard-en-dark-mobile.png` | 390×1200 | `fc6c0ca253810ccd1e405b34c285b570047819f037bf8b9a8a8dd79addd9c1a6` | `da9b2d28a4162cbbbd7afdc1a453e649cf5c0d5eaa7508ad33f7c3e1fc0a409c` | 同上（画素が変わったのは x 32〜226、y 368〜380 の範囲だけ） |

置換前41件と置換前8件の原バイト、3 run の証拠一式と適用記録は、リポジトリ外の管理証拠に保管した。撮影は共有 lock を2470秒待って取得し、同じ保持の中でサイトの検証（`site/playwright.config.ts` の124件、`site/playwright.dev.config.ts` の9件、すべて成功）を続け、終了後 exit 0 で解放した。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## 「利用開始の準備」ボタンと契約の登録の再撮影（2026-12-15）

PR #94 の独立レビューの L1 と L4 への対応。

- L1: 前節の Home の8 PNG のうち7件は、ヘッダーの「利用開始の準備」/ "Getting started" ボタンを無効の表示（`data-disabled`、不透明度0.5）で写していた。利用開始の完了の通知を閉じると Page はチェックリストの表示状態を保存し、保存が終わるまで（レビューの計測で220〜270ms）このボタンを無効にする。撮影はその保存の終了を待たずに撮影していた。撮影スクリプトをリポジトリ外の管理証拠（`capture-home.mjs`、SHA-256 `e57d8ab294575af30c29bb0e87298e1a144a0991cf6d44cf8bb8da1ab147cb48`）から `site/scripts/capture-home.mjs` に移した。Gallery の撮影と共通の managed preview 内の手順は `site/scripts/capture-frame-steps.mjs` にまとめ、撮影の前にボタンが有効（`data-disabled` がなく、不透明度1）になるまで待つ手順を加えた。スクリプトは各 PNG の撮影時のボタンの状態を manifest に記録し、無効の場合は run を失敗にする。
- L4: Contract Registration の掲載画像は、Page を単独で開いた最初の画面（顧客の検索の欄だけ）で、空きの割合が0.54だった。顧客の詳細から開いた状態（`registry/pages/workflows/multi-step-registration.tsx` の `customerId`。frame の hash `#/pages-contract-registration?route=workflow.contract-registration&customerId=cus_0002`）で撮影するようにした。この状態の Page は顧客の段階を完了済みとし、契約の内容の段階（プラン、追加の席数、契約期間、開始日の4項目）から始まる。空きの割合は日英とも0.03になった。

Home run `2026-12-15T08-59-50-619Z-home-a20e98ad` は8 PNG、manifest SHA-256 `d54328649f474d1072f3a6d5aa3a9b07062c88a20715bc8f004a26e3d425ee33`、network SHA-256 `34b6d2f6344b5b87e0dba7aade9a888c88866f91a6b3de21640ef72cb71a1005`、112 GET / 112 HTTP 200。撮影スクリプトの SHA-256 は `05dfae67bb97f21fb3000ee09f1edcd6a3c3e7f0e96afa054d2f0fa9b2baca29`、共通の手順は `e4ba74ba5017c6df9fd6e9bcdcc153cb5eff69d9d8f5d77dc544b1c8615bf33d`。8件とも、撮影時のボタンは `{ disabled: false, opacity: "1" }` と記録された。日本語 run `2026-12-15T09-00-26-817Z-ja-5813d4c9` は21 JPEG、manifest SHA-256 `5c27743a5808f3c472f2aa71b63614eb34bfe6a28153b636280876ffb209236f`、network SHA-256 `8a5e1ba03817623f3fa1fd31182c13cd18566da5f29a063055dbe141a1155d82`、294 GET / 294 HTTP 200。英語 run `2026-12-15T09-01-52-524Z-en-7a735711` は20 JPEG、manifest SHA-256 `7932b29a53dca33a686c77bfe333f5476a6bfa47d8527b9959d6caabd161bae2`、network SHA-256 `78ac609eecf9b227dea8301e109150d2224c7946a2e0081d5779eee8cc4f0de5`、280 GET / 280 HTTP 200。3 run の固定 HEAD は `38954611e7d620fb0761af28e4020b8b74d97cd3`、build と配信の digest はいずれも `360099793308de420513df3b62c08febd171ce0b6cbc951e22a8503c29f14329`（1474ファイル）。各 run の5証拠ファイルは manifest 記載の SHA-256 と一致し、遮断した要求、通信の失敗、ページのエラーは各0件。各 manifest の `rightsReview` は `separate human review required`。

両 Gallery run を確認したあと `node site/scripts/apply-gallery-capture.mjs <日本語 run> <英語 run>` を実行した。出力は `Applied 41 Gallery JPEGs from fixed head 38954611e7d620fb0761af28e4020b8b74d97cd3`、適用記録は無視対象の `site/screenshots/gallery-apply/3051407a-bf2c-4aae-b9e4-a7c4011e4d9d/apply.json`（status `applied`、completedAt `2026-12-15T09:03:12.421Z`）。Home の8 PNG は run の `images/` から `site/public/images/` に複写した。採用コミットは `78a906e`。採用した41 JPEG と8 PNG は、それぞれの run の manifest 記載の SHA-256 と一致する。

| 画像 | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧の差 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-contract-registration.jpg` | 1440×900 | `4ff1fec3fa6347b5605f5f651c0059e91426908b1d1120ade2c27b4fbee3751a` | `559399ba7cc7ef74f8b082caa1127680df0bc9d8c9b5401ec553e2c0238ce530` | 顧客の検索の欄だけの画面から、契約の内容の段階（見出し「契約の内容」、顧客 富士見印刷株式会社、4項目、操作の行）に変わった。空きの割合 0.54 → 0.03 |
| `site/public/gallery-images/pages-contract-registration-en.jpg` | 1440×900 | `72a983a841d8a4969ac792d85802f49e93a9ba685ab2e7846f0992bd855c04bd` | `f7c08475e6b4ede2dca9eab01dc2fe94fde62d32592f5c380223add7fa63387f` | 同上（見出し "Contract details"）。空きの割合 0.54 → 0.03 |
| `site/public/gallery-images/reference-app.jpg` | 1440×900 | `c1286401c065aff108ed388c90d6ae01ed4e75c12e9fbf29e9d333724334ac57` | `cbc49a3e510d150d008d4b09e33cf406c47487377989dfb3022fc8e176b62b90` | 127画素が最大5/255異なる（x 264〜288、y 88〜320 の範囲の3つの8×8ブロック。完了の通知のカードと「期間」の選択欄の縁の画素）。並べて目視しても差は見えない。PR #101 の独立レビューが同じ撮影を5回実行し（固定 `3895461` で3回、`d20602f` で2回）、同じコードと手順から両方のバイト列（`c1286401…` 4回、`cbc49a3e…` 1回）が出た。撮影ごとの描画の揺れで、内容やコードの変化ではない。どの描画の段階が揺れるかは特定していない。内容の変化がないため、2026-12-17 に置換前の `cbc49a3e…` に戻した（[後節](#顧客の登録と取り込みの状態開始日の表示の再撮影2026-12-17)） |
| `site/public/images/reference-application-dashboard.png` | 1440×900 | `b413e690bb06fb567b7747f0c82682930a694590ce296b6fd896ab4c74a0d04f` | `9c7a7738000a66ffb0726496cdb016789efcfb734176501e884348963c137f1c` | 「利用開始の準備」ボタンが無効の表示から有効の表示になった。差はボタンの範囲（x 1219〜1347、y 25〜41）の1034画素だけ |
| `site/public/images/reference-application-dashboard-mobile.png` | 390×1200 | `3a1890d397a8f6dfa6ee5279a23c0927c02144ca4594b5e185215243af5e543a` | `eec421bac9f324b3f97fbcaef06a78d2a0cc40430b9fd66e44d1b5b95984a424` | 同上（x 177〜305、y 25〜41 の1034画素） |
| `site/public/images/reference-application-dashboard-dark.png` | 1440×900 | `d5e43c42b4ab30c8f7f8805a4642eb592681930aa0eda0812a080075799343b1` | `7e6fde47a0f2badef2aeabedbe777821f7bf1b3f05e2ea6ae46fc5b32684d114` | 同上（x 1219〜1347、y 25〜41 の1035画素） |
| `site/public/images/reference-application-dashboard-dark-mobile.png` | 390×1200 | `185ac4519d5f5d0407b85c2f577f3153a60427c37699708e967e170d2b062537` | `212d5b86d17ad5d0ca7f3bfc6118fb434d99aa86bdedfef9b09e742fb9ea524d` | 同上（x 177〜305、y 25〜41 の1035画素） |
| `site/public/images/reference-application-dashboard-en.png` | 1440×900 | `23baeb69ee7dc00f652cb38a209291a87d129e2169a0bddd97740067b9ed7c6d` | `aa18d5d934d8d1e86a408c87be127e1597407f83e74cc0897389cb9a46a8dda8` | "Getting started" ボタンが無効の表示から有効の表示になった。差はボタンの範囲（x 1217〜1347、y 27〜41）の821画素だけ |
| `site/public/images/reference-application-dashboard-en-mobile.png` | 390×1200 | `a6f7e871b34156be6a9a4f748f466a3b1f25225eca4f1ae3f0e6771940b0d29c` | `eb2ee144c4f40fb424c1b5c4d617757206b0585b9cfc7a2d854c85df274ffe7a` | 同上（x 175〜305、y 27〜41 の821画素） |
| `site/public/images/reference-application-dashboard-en-dark.png` | 1440×900 | `d120c5606940fedb0ddc6e11cee165964df176667ff599761c1cb82e7782c7bb` | 同じ | バイト一致（前の撮影でもボタンは有効の表示だった） |
| `site/public/images/reference-application-dashboard-en-dark-mobile.png` | 390×1200 | `e8fdd0fd9fa4138523d6c8d31f0494d424f55d29743d7af44890213443ef0fdb` | `f3b3792190f49ad9f6a0561d7448d0dc0e2afc9c75f2f299dac0133e237601c4` | 同上（x 175〜305、y 27〜41 の822画素） |

他の38 JPEG は前節の撮影とバイト一致した。この採用の後の41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `2af5b45fc4c05a4808489672c48dd7effaef6f8add2a1716e8ef9fd18b953eb5`（置換前は `bc09534cbfc9bd411ac6008b23cc71577c93a3e4891bb17c3b2be90361e8e8b0`）。現行の41件は後節。

空きのある他の4件（Record Create 0.42、Import 0.32、Initial Setup 0.24、Account Recovery 0.22。日英とも同じ割合）も見直した。4件ともバイト一致で、1020pxまでの高い枠でも空きは減らない。Record Create と Import は、入力欄と操作の行（「キャンセル」と「登録する」/「次へ」）までを写し、その下は Page の背景。Initial Setup と Account Recovery は、Page が中央に置くカードを写し、上下の余白は Page の配置による。4件とも最初の画面の内容を最後まで写しているため、撮影する状態は変えていない（判断。別の状態の撮影は試していない）。日本語の契約の登録の画像は、開始日の欄を `11/25/2026` と表示する。これは撮影するブラウザの既定のロケール（en-US）による日付入力欄の表示で、この PR の前からの撮影の挙動であり、変えていない。2026-12-17 に、Record Create と Import の撮影する状態と、日本語の撮影のブラウザを変えた（[後節](#顧客の登録と取り込みの状態開始日の表示の再撮影2026-12-17)）。

撮影は共有 lock を4533秒待って取得し、main の build と表示の記録、撮影3 run、適用、テストを含めて378秒保持し、exit 0 で解放した。置換前の原バイトと3 run の証拠一式、適用記録は、リポジトリ外の管理証拠に保管した。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## 顧客の登録と取り込みの状態、開始日の表示の再撮影（2026-12-17）

PR #101 の独立レビュー（head `fb91204b`）の M1、L-2、L-3 への対応。

- M1: `reference-app.jpg` を main と同じ `cbc49a3e…` に戻した。前節の撮影での127画素の差は撮影ごとの描画の揺れで、内容の変化はない（前節の表の注記）。
- L-3: Record Create と Import の掲載画像は、最初の画面の下に Page の背景が残っていた（撮影の空きの割合 0.42 と 0.32）。`site/scripts/capture-frame-steps.mjs` の `prepareGalleryItem` に2つの状態を加えた。
  - Record Create: 「連絡先とメモを入力」/ "Enter contacts and notes" を押し、その欄が表示されるまで待ち、開いたときに最初の欄に移るフォーカスを外す（フォーカスの枠を写さない）。900px の枠には、連絡先の氏名、メールアドレス、電話番号の欄と、操作の行が入る。メモの欄は画像に入らない。欄は空のまま。空きの割合は日英とも 0.02。
  - Import: 見本のファイル（模擬のデータ）を選び、「次へ」/ "Next" が有効になってから押し、段階2「項目の対応付け」/ "Map columns" の対応表が表示されるまで待つ。空きの割合は日英とも 0。対応表の行は枠線のある箱（`divide-y`）が隣り合い、行の間に16pxの空きがないため、文書の範囲は35%の規則で元のまま残り、画像は8行のうち6行目の途中で終わる（M-A。2026-12-18 の節で、5行目の下の線で終えるように直した）。
  - Initial Setup と Account Recovery の撮影する状態は変えていない。
- L-2: 日本語の Contract Registration の画像は、開始日の欄を `11/25/2026` と表示していた。日付入力欄はブラウザが表示言語の書式で描き、Page は書式を決めない。撮影の headless shell は、レビューが試したすべてのロケールの設定で en-US の書式を描いた。日本語の run は full Chromium を `--lang=ja-JP` で起動し、英語の run は headless shell のままにした（`captureBrowserOptions`）。macOS の full Chromium は `--lang` を使わない（計測: システムの言語が日本語の Mac 1台で、`--lang=en-US` を指定しても `2026/11/25`、`navigator.language` は `ja`。Playwright は `-AppleLanguages (en-US)` を「Arguments can not specify page to be opened」で拒否する）。書式を決める macOS の設定は特定していない（2026-12-18 の節の L-C）。撮影は、ブラウザが描いた開始日を DevTools protocol で読み（`shownDate`）、日本語の run が `2026/11/25`、英語の run が `11/25/2026` でなければ run を失敗にする（`assertDateFieldFormat`）。manifest は起動の設定、ブラウザの版、描いた開始日を記録する。

日本語 run `2026-12-17T12-45-22-171Z-ja-1fc407ab` は21 JPEG、manifest SHA-256 `71adb6e1eaed70ad6a39e19500a04d200fe94bcfae27334a290beefdbf40a07d`、network SHA-256 `1c0479d7123178a0097b1ee407324b3b9cf344674bed0fb2f1a4d76ec74a7452`、294 GET / 294 HTTP 200。ブラウザは full Chromium 159.0.8154.6（`{ channel: "chromium", args: ["--lang=ja-JP"] }`）。英語 run `2026-12-17T12-46-45-619Z-en-689446e4` は20 JPEG、manifest SHA-256 `b9d7c762009bc0e80b073361ea313bc01f944d205ac1df3c360f9a2da894cbbe`、network SHA-256 `bacadb458de591faa9e7a9afab9fe3fddb1f47c54e57a0accf4199ee5972388c`、280 GET / 280 HTTP 200。ブラウザは headless shell 159.0.8154.6（起動の設定 `{}`）。2 run の固定 HEAD は `f47e3cfcb2aa4cb6923d39da81130c3e6434f127`、Node v26.14.0、build と配信の digest はいずれも `854f211a0c2337f3a3cbe2c71c3fa913f3c8815e7a9d9b88489a1e9b8b258474`（1474ファイル）。各 run の5証拠ファイルは manifest 記載の SHA-256 と一致し、遮断した要求、通信の失敗、ページのエラーは各0件。manifest が記録した開始日は、日本語 `{ value: "2026-11-25", shown: "2026/11/25" }`、英語 `{ value: "2026-11-25", shown: "11/25/2026" }`。

`apply-gallery-capture.mjs` は41件をまとめて適用するため、内容が変わった5件だけを、リポジトリ外の管理証拠の採用スクリプト（`adopt.mjs`）で採用した（2026-12-07 の限定採用と同じ扱い）。採用スクリプトは、両 run の status、対象の件数、固定 HEAD と build の digest、両 run の digest の一致、5証拠ファイルの SHA-256 を確かめ、41件の SHA-256 と寸法を manifest と照合し、指定した5件だけを `site/public/gallery-images/` に複写して、複写後の SHA-256 を確かめた。出力は `Adopted 5 JPEGs from fixed head f47e3cfcb2aa4cb6923d39da81130c3e6434f127 ...; identical to current: 18/41`。採用コミットは `908cc57`。

| 画像 | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧の差 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-record-create.jpg` | 1440×900 | `817a84f6e6976854251c45a1a0693827c768d9784331212b24ab6221d9fb0a84` | `410dd5e21386d7322f6dd480dd69c3d42d75847de39131ca7223c80323b1425e` | 「連絡先とメモ」の欄（見出し、連絡先の氏名、メールアドレス、電話番号）が開き、操作の行が枠の下端に移った。64/255 を超える差は y 470 から下（その上は4画素だけ）。空きの割合 0.42 → 0.02 |
| `site/public/gallery-images/pages-record-create-en.jpg` | 1440×900 | `ea84bf22615fb322cef7150fb45ebaa0eab52922ed05a55d375a921b19d11a88` | `c075bf24633363917b0743d27a123d2fadc8d9e1343e1722eaf354e741998e33` | 同上（見出し "contacts and notes"）。差は y 464 から下だけ。空きの割合 0.42 → 0.02 |
| `site/public/gallery-images/pages-import.jpg` | 1440×900 | `40c96a0840a5d3eb096c6f2db5dad61ce6860358bcca1fd70a2967de5fb9c6e3` | `8a3d15368e4677b6f6849d86efdb74d3c404bdb50561ec71f5130d037177b024` | 段階1「ファイルの選択」の画面から、段階2「項目の対応付け」の対応表（見本のファイルの8列のうち6行目の途中まで）に変わった。空きの割合 0.32 → 0 |
| `site/public/gallery-images/pages-import-en.jpg` | 1440×900 | `26d3f2304ce56617f44c1cc36b0b8861d29dc805809788ab15064d757ba28a12` | `b3a5db3f92924c34468520e3e4afce38a5f69a82f3003e48981c65920a5cdf22` | 同上（見出し "Map columns"）。空きの割合 0.32 → 0 |
| `site/public/gallery-images/pages-contract-registration.jpg` | 1440×900 | `5b1fa554679252916ad9bc8e70b6985b58b6ddb14f298c711cbd70d6a77d583c` | `4ff1fec3fa6347b5605f5f651c0059e91426908b1d1120ade2c27b4fbee3751a` | 開始日の欄が `11/25/2026` から `2026/11/25` になった。64/255 を超える差は、開始日の文字の範囲（x 43〜241、y 713〜728）の451画素と、他の2画素だけ。他の差は描くブラウザの違いによる縁の画素の差 |
| `site/public/gallery-images/reference-app.jpg` | 1440×900 | `cbc49a3e510d150d008d4b09e33cf406c47487377989dfb3022fc8e176b62b90` | `c1286401c065aff108ed388c90d6ae01ed4e75c12e9fbf29e9d333724334ac57` | 前節の撮影の前（固定 `d20602f` の撮影）のバイトに戻した。この撮影の画像は採用していない |

採用しなかった36件の撮影結果: 英語の18件は現行とバイト一致した（同じ headless shell）。日本語の18件（`reference-app.jpg` を含む）は、描くブラウザを full Chromium に変えたため、すべて現行と異なる。1件あたり 9,966〜134,625画素が異なり、1画素の差は最大 51〜111/255、64/255 を超える画素は0〜19。8×8画素の平均の差は最大 10/255 で、その2件（Data List、Member Management）は表の見出しの境界線が約1px下に描かれた。並べて目視した範囲で文字や部品の違いはない。内容の変化がないため採用していない。採用した5件のうち日本語の3件も、内容の変化のほかに同じ種類の差を含む。

現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `0ab19f650237df1c1a34bf6d6e88ac8f1a4a15f814885a568b8f5e7b7c1918c4`（M1 の後で採用の前は `d66bdfad720fb76ef1100a0ce5a0effe2b0d448db03234ec1e85e298bfbc26b0`、前節の採用の後は `2af5b45f…`）。

撮影の後のコミットは、`capture-frame-steps.mjs` の注釈だけを変えた（`9376f41`。SHA-256 は撮影時 `be0973877dfd2d2c8e4625401595e2187e534a3282293de4d7d758b50c36f338`、変更後 `39e8468cfd90f3b10034eff7f5ab004120a1dcc0278775bad759f93e5fa51dd1`）。manifest が記録した他の5ファイルは、変更後も同じ SHA-256。

撮影は共有 lock を待たずに取得し、変更前のコードでの検査、テスト、撮影2 run、採用、build を含めて462秒保持し、exit 0 で解放した。置換前の原バイトと2 run の証拠一式、採用記録（`adopt.json`）は、リポジトリ外の管理証拠に保管した。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## 取り込みの対応表の下端と撮影の枠の位置の修正（2026-12-18）

PR #101 の差分レビュー（head `1b96dc71`）の M-A、N-A、N-B、N-C、L-C への対応。

- M-A: Import の画像（日英）は対応表の6行目の途中で終わり、下端が6行目の選択欄とその文字（「担当者（メールアドレス）」/ "Owner (email)"）を横に切っていた。撮影の枠の規則は、表の行（`tr` と `role="row"`）だけを行として扱い、対応表の行（`registry/patterns/import-review.tsx` の `[data-slot="column-mapping"]` の `li`。行の間に線がある）を枠線のある箱として扱っていた。行の間の位置には16pxの空きがないため、線は5行分上がり、文書の範囲の35%に届かず、範囲を元のまま残していた（記録された手順: `crosses-box` 899、`small-gap` 855.58、745.58、635.58、525.58、415.58）。
  - `site/scripts/capture-gallery.mjs` は対応表の `li` を行として扱う。線は y 855.58（5行目の下の線）で止まり、6行目から下の98要素を隠す。空きの割合は 0.05（(899 − 855.58) / 900 = 0.048）。
  - 範囲を元のまま残す場合に、範囲の下端が行または操作部品（`input`、`select`、`textarea`、`button`、`role="combobox"` など）を横に切るときは、撮影を失敗にする（`galleryCutThrough`）。文字の行は確認の対象にしない。文字の行の箱は、字形のない上端の部分だけが下端より上に出ることがある（Notification Settings: y 897.58 から始まる文字の行の箱が y 899 の下端を横切るが、公開の画像の 896〜899 行は x 300 以上ですべて白）。最初の版（固定 `6f728fc`）はこの文字の行も数え、日英の run が Notification Settings で失敗した。その run の画像は採用していない。
  - 変更前の確認: 固定 `9016a05` から対応表の `li` の扱いだけを戻した `a03f298` で日本語の Import だけを撮影し、run は `The listing image of pages-import (ja, 900px) ends inside content: document at y 899 cuts control "button[data-slot=select-trigger]" (871.58-919.58)` で失敗した。
- N-A: 前回の4件（Record Create と Import の日英）は、最下行（y 899）が全幅で灰色（226/255）だった。撮影の手順のクリックが撮影ページをスクロールし、枠の上端が y 435.44 から Record Create で −41.56、Import で −56.56 に移っていた。撮影は手順の後に撮影ページを先頭に戻し、枠の上端が手順の前と同じでなければ run を失敗にする。manifest は `frameTop`（手順の前、手順の後、撮影時）を記録する。今回の run で手順の後に枠が動いていたのは、Record Create（−41.56）、Import（−56.56）、日本語の Reference Application（462.63 → 432.63）、日本語の Initial Setup（435.44 → 433.44）、英語の Initial Setup（435.44 → 146.44）で、撮影時はすべて手順の前と同じ位置。
  - 変更前の確認: 先頭に戻す1行だけを除いた `42f06d4` で日本語の Import を撮影し、run は `The preview frame of pages-import is at y -56.5625, not at y 435.4375 as before the capture steps` で失敗した。
- N-B: `site/src/docs.css` の `.docs-code-word` から `max-width:100%` を除いた。レビューの計測では、除いても 320px の test の値は変わらなかった。
- N-C: `gallery.md` の枠の説明を、範囲を元のまま残す場合と、行と操作部品の確認に合わせた。
- L-C: `gallery.md` と前節の、日本語の日付の書式についての記述を、計測した範囲に直した。計測したのは、システムの言語が日本語の Mac 1台だけ。`-AppleLanguages (en-US)` を付けたレビューの計測では、`navigator.language` は `en-US` になり、日付は `2026/11/25` のままだった。書式を決める macOS の設定は特定していない。他のシステムと Linux では撮影していない。ブラウザが別の書式を描けば、撮影は日付の確認で失敗する。

日本語 run `2026-12-17T16-33-16-674Z-ja-0d25b04f` は21 JPEG、manifest SHA-256 `5371c3c7654b287baac0dbb4ff5342a333dd13fc0dc0edbcabe5d7e70e0402f9`、network SHA-256 `3837eb483cc7c0f1807d5bbd043251ad777111c6cbb4fd46d1471d2399e9af67`、294 GET / 294 HTTP 200。ブラウザは full Chromium 159.0.8154.6（`{ channel: "chromium", args: ["--lang=ja-JP"] }`）。英語 run `2026-12-17T16-34-42-925Z-en-eec8867f` は20 JPEG、manifest SHA-256 `5a875d0cd9876219647c89bf34a709e7020faa95bf225597e7e8696ae59d5847`、network SHA-256 `8d28d7bcdeb63eed08f46bffabcb33692f527c9249db29c9a6f3c09eac75bf13`、280 GET / 280 HTTP 200。ブラウザは headless shell 159.0.8154.6（起動の設定 `{}`）。2 run の固定 HEAD は `9016a054b4bcbdf5419838d1fe31f9f385b85c72`、Node v26.14.0、build と配信の digest はいずれも `1b842ad2be39a0f03f341c609d60075f4c7d6e7fa25cff7570d9d6b3cc505e0f`（1474ファイル）。各 run の5証拠ファイルは manifest 記載の SHA-256 と一致し、遮断した要求、通信の失敗、ページのエラーは各0件。

前節と同じ採用スクリプト（`adopt.mjs`）で4件を採用した。出力は `Adopted 4 JPEGs from fixed head 9016a054b4bcbdf5419838d1fe31f9f385b85c72 ...; identical to current: 19/41`。採用コミットは `13e9fd7`。

| 画像 | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧の差 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-import.jpg` | 1440×900 | `975c4966d454d7169a55327925a7ce99ca70ecdb7f32cc7cab3e2d4cf8f541e0` | `40c96a0840a5d3eb096c6f2db5dad61ce6860358bcca1fd70a2967de5fb9c6e3` | 6行目（「担当」の行）と選択欄を隠し、5行目の下の線で終わる。差は y 872〜899 だけ。最下行は灰色から白 |
| `site/public/gallery-images/pages-import-en.jpg` | 1440×900 | `395462323d17c670d6e25b21fdb9417713ee5106a15f6283cf2af36f407aa81f` | `26d3f2304ce56617f44c1cc36b0b8861d29dc805809788ab15064d757ba28a12` | 同上（"owner" の行）。差は y 872〜899 だけ |
| `site/public/gallery-images/pages-record-create.jpg` | 1440×900 | `5b531f183cb07aac03e13a9fbfbb1f5ac553c308bfeddfea8eb133a23019457f` | `817a84f6e6976854251c45a1a0693827c768d9784331212b24ab6221d9fb0a84` | 最下行が灰色（226）から白（255）。差は y 897 と 899 の2行だけで、最大 29/255 |
| `site/public/gallery-images/pages-record-create-en.jpg` | 1440×900 | `36728126be62cd06b855a20b46c099acb06a8644b8568844303e2058e7e4db82` | `ea84bf22615fb322cef7150fb45ebaa0eab52922ed05a55d375a921b19d11a88` | 同上 |

採用しなかった37件の撮影結果: 英語の18件は現行とバイト一致した（英語の Initial Setup も、撮影時の枠の位置が 146.44 から 435.44 に変わったが同じバイト）。日本語の Contract Registration は前節の採用とバイト一致した。日本語の他の18件（`reference-app.jpg` を含む）は、前節の比較と同じく描くブラウザの違いによる差だけで（1件あたり 64/255 を超える画素は0〜19）、採用していない。

現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `22f7bdbda572058d672a1a42028536ce84786da64f03539ad34b62b8956c18fd`（採用の前は `0ab19f650237df1c1a34bf6d6e88ac8f1a4a15f814885a568b8f5e7b7c1918c4`）。撮影の後のコミットは、画像の採用と文書だけを変えた。

撮影は共有 lock を1822秒待って取得し、変更前のコードでの撮影2件、撮影2 run、採用を含めて273秒保持し、exit 0 で解放した（このときの `site:test` と WebKit の test は、ポート 5200 を前の lock の保持で残ったサーバーが使っていたため開始できなかった。後の保持で実行した）。置換前の原バイトと2 run の証拠一式、採用記録（`adopt.json`）は、リポジトリ外の管理証拠に保管した。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## 本流の取り込みの後の再撮影（2026-12-22）

この節の「現行」は2026-12-22時点を指す。49 件すべてを2026-12-27の全件の再撮影で置換した（[後節](#ガラスの面での全件の再撮影2026-12-27)）。

PR #96（item 47 のブランチ）は `903f455` で main の `638d1b8`（PR #88、PR #101、PR #112、PR #132 ほか）を取り込んだ。取り込みの時点の画像は、両側の撮影が混ざっていた。main だけで変わった5件（Contract Registration の日英、Import の日本語、Record Create の日英）と、両側で変わった英語の Import と Home の7 PNG は main の画像（固定 `3895461`、`f47e3cf`、`9016a05` の撮影）で、この PR だけで変わった16件の JPEG と英語のダークのデスクトップ PNG は、この PR の固定 `eb804f7` の撮影だった。そのため、main の画像はこの PR の文言の変更（英語の Contract Registration の「任意」、英語の Record Create の "contacts and notes"、Home の比較の理由の2行の文と「目標を超えています」 / "Target exceeded"）を写したままで、この PR の画像は main の画面の変更（PR #88 の絞り込みの並び。プランが地域の前。PR #112 の `289c3f32` の電話番号の欄の幅と日付の欄の印の位置）を写していなかった。

固定 `1bf37f2214ea0445630329676b4a624e119681e7`（取り込みの後の `8920111` と `1bf37f2` はコメントと test だけを変えた。追跡対象の変更なし、未追跡のビルドの入力なし）で、日英の全件撮影と Home の8 PNG の撮影を行った。撮影の方法は前節と同じで、日本語は full Chromium 159.0.8154.6（`{ channel: "chromium", args: ["--lang=ja-JP"] }`）、英語は headless shell 159.0.8154.6（起動の設定 `{}`）、Node v26.14.0。7 run の build digest は `63a6e0abaf232132744d25f114e3213232af1d41d363fd24fb85566666bf0d6a`（1474ファイル）で、配信の digest も同じ（日本語の全件撮影は途中で失敗したため、配信の digest を記録していない）。遮断した要求、通信の失敗、ページのエラーは各 run とも0件。

| run | 対象 | 結果 | manifest SHA-256 | network SHA-256 | 要求 |
| --- | --- | --- | --- | --- | --- |
| `2026-12-21T16-18-10-652Z-ja-576ffcd1` | 日本語の全件 | 失敗（Initial Setup。その前の18件は撮影済み） | `224dc76015f50c55419c8c2331c1e31d6adae699e2e77a154df57615e993b28c` | `4861183f9cf6421668af4c970e68b04d9246641864d7c97d70cd27d11d02abbd` | 266 GET / 266 HTTP 200 |
| `2026-12-21T16-19-35-771Z-en-f2a383be` | 英語の全件 | 成功（20件） | `2294a0bc2398b77689a6bc4522ae9a2a985ae5a23f262c8778311cb23b538bc7` | `d840a617f73c16a8370f118a6ffd92a2b6a8416fccb58498cc000f2fa75e51d6` | 280 GET / 280 HTTP 200 |
| `2026-12-21T16-20-54-062Z-home-418e3077` | Home の8 PNG（`site/scripts/capture-home.mjs`、SHA-256 `05dfae67bb97f21fb3000ee09f1edcd6a3c3e7f0e96afa054d2f0fa9b2baca29`） | 成功（8件） | `e2be22ce743d2526387f0a29578f3d1cb00d064a0bd4ffc0fbdb45b2e9721383` | `d6aa349525b4cd3c2dfab68126fb2bc116303f57f0e79c0d237d2c5a07592f1b` | 112 GET / 112 HTTP 200 |
| `2026-12-21T16-23-20-521Z-ja-5de83ba6` | 日本語の Initial Setup だけ（`capture-gallery.mjs ja pages-initial-setup`） | 成功 | `fcdcc95ad946a565899694dbff2cd3b5070a5aed1f63b44dbe2bb4dfcc7b8975` | `ac4fcbf105e4886c4bbe4d67240296d9a8fb35384dc63f13e565e8bbe20ddda9` | 14 GET / 14 HTTP 200 |
| `2026-12-21T16-23-41-116Z-ja-5eaa6435` | 同上 | 成功 | `b78fa8477caf27a686a62286c2673cc905cce95156b5cdef3a0af3f316b8d34f` | `e64c7436332c68f4a12e91508aa45708fddc3a298123e8ce8b47d6d259cd0c89` | 14 GET / 14 HTTP 200 |
| `2026-12-21T16-30-08-800Z-ja-73437a15` | 日本語の Member Management だけ | 成功 | `bde83b54c6d24981b9ae0ccd3113230aff5ce50f980b58bac371e06777ed83b1` | `bf6cdd64f0291785bbb11b9e53c9228eca1214a6ced8683c449b11721cae8703` | 14 GET / 14 HTTP 200 |
| `2026-12-21T16-30-27-936Z-ja-8eb3bfe0` | 日本語の Role Management だけ | 成功 | `435463382f02d1ed4f023d56951f04af99ce8295c6189eb361c7619769dac027` | `17bf5ec690e0cf5e20be18851ffecb4e4d1c325a177643c5b0c214bb77ec0f43` | 14 GET / 14 HTTP 200 |

日本語の全件撮影は、Initial Setup の手順で `locator.waitFor: Timeout 10000ms exceeded`（`waiting for getByTestId('initial-setup') to be visible`）で止まった。同じ固定 `1bf37f2` の2回目の run（`2026-12-21T16-24-03-599Z-ja-2361a106`）と、main の固定 `638d1b8ee8bcf7c754e7a715128839357ad64241` の run（`2026-12-21T16-26-40-520Z-ja-cd4cd198`）も、同じ手順で同じ失敗になった（3 run とも、その前の18件は撮影した）。失敗の時点の枠の画面と文字を保存するように変えた検証用のコミット（`c97d5ba6`。push していない）の run（`2026-12-21T16-28-03-651Z-ja-18ff9f6c`）では、枠（`#/pages-initial-setup?route=auth.initial-setup`）は Initial Setup ではなく Reference Application のログインの画面を表示していた。Initial Setup だけを撮る run は2回とも成功し、英語の全件撮影も Initial Setup を含めて成功した。前節の固定 `9016a05` の日本語の全件撮影は21件を撮影している。原因は特定していない。全件撮影は Initial Setup で止まり、その後の Member Management と Role Management に届かないため、日本語のこの3件は単独の run の画像で比べた。

内容の変わった9件の JPEG と8件の PNG を採用した。`apply-gallery-capture.mjs` は日英の完全な run を必要とするため使わず、リポジトリ外の採用スクリプト（`adopt-p.py`）で、各画像の SHA-256、パス、寸法が run の manifest の記録と一致することを確かめて複写した。差の範囲は、新旧で値の差が 8/255 を超える画素を囲む範囲。

| Gallery JPEG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧の差 |
| --- | --- | --- | --- | --- |
| `site/public/gallery-images/pages-contract-registration.jpg` | 1440×900 | `ba3384713bd15b02bd7577e7dca41ac75ca462c5439aa85521158badba016c63` | `5b1fa554679252916ad9bc8e70b6985b58b6ddb14f298c711cbd70d6a77d583c` | 開始日の欄のカレンダーの印が左に移った（PR #112 の `FieldControl`）。差は x 200〜248、y 616〜728 の範囲だけ |
| `site/public/gallery-images/pages-contract-registration-en.jpg` | 1440×900 | `69fad2de1149320f2107658c610c2135f74e742c0e41b575c50a94b33f738753` | `72a983a841d8a4969ac792d85802f49e93a9ba685ab2e7846f0992bd855c04bd` | 追加の席数のラベルの印が「任意」から "Optional" になり（この PR の `487fa62`）、開始日の欄のカレンダーの印が左に移った（PR #112）。差は x 136〜248、y 488〜728 の範囲だけ |
| `site/public/gallery-images/pages-record-create.jpg` | 1440×900 | `2f53a40f8c08dc4160599053a2d3df8dd2fc220610eeff90158c63fa78667d5a` | `5b531f183cb07aac03e13a9fbfbb1f5ac553c308bfeddfea8eb133a23019457f` | 電話番号の欄の幅が 240px から 256px になった（PR #112 の `sm:max-w-64`）。差は x 251〜664、y 717〜888 の範囲だけ |
| `site/public/gallery-images/pages-record-create-en.jpg` | 1440×900 | `20e450d8d4d6215100e6c5ea2d45bc2429b22e5670da4a60d3562f8940418a1f` | `36728126be62cd06b855a20b46c099acb06a8644b8568844303e2058e7e4db82` | 節の見出しが "contacts and notes" から "Contacts and notes" になり（この PR）、電話番号の欄の幅が同上。差は x 24〜664、y 472〜887 の範囲だけ |
| `site/public/gallery-images/pages-record-edit.jpg` | 1440×900 | `def902ba5129a2ff1ab553b2646a821029a831b18c25caa5f0e992eda9c28ad5` | `67a592f0a757390dac4c1afc51bd592775b6c98533dae5dd73c483e829de8ca6` | 電話番号の欄の幅が同上。置換前は headless shell の撮影で、文字の縁の画素も変わった（差は x 24〜664、y 32〜878、最大 130/255） |
| `site/public/gallery-images/pages-record-edit-en.jpg` | 1440×900 | `e21d5ea6b36b2d27915f62f10a4bad9b4a288786d613c944fa9a1736ece50239` | `cdddb99067b92ee028979b5f5ffa9728ba8e170f7286c164fd6111027dcda217` | 電話番号の欄の幅が同上。差は x 248〜280、y 719〜767 の範囲だけ |
| `site/public/gallery-images/pages-strategic-dashboard.jpg` | 1440×900 | `d00da52dd3762b40f74f630e19bf8f950192636b8e55a575f2c235d1515f5b48` | `fa400796bd89af7b29c6ac6fcd3aa31f215125dc51cf3362251ceb5c574dc36a` | 絞り込みの並びが「地域」「プラン」から「プラン」「地域」になった（PR #88）。置換前は headless shell の撮影で、文字の縁の画素も変わった（差は x 24〜1120、y 28〜775） |
| `site/public/gallery-images/pages-strategic-dashboard-en.jpg` | 1440×900 | `a437b8697ea521c3f414fc8513931d129b267ccff23a7e5106d7c2b2946f958b` | `a5c27c0a067806c4296dff097d75efdffbac51544e25a2c3f7816c71b5ae6e36` | 絞り込みの並びが "Region"、"Plan" から "Plan"、"Region" になった（PR #88）。差は x 579〜872、y 120〜176 の範囲だけ |
| `site/public/gallery-images/reference-app.jpg` | 1440×900 | `4793b3342f932c28a9d958b2764851d2a423ad85b4ee48cbf8c3f5e55185a162` | `9fb245ee2faf648f489ca0c0e552719852daf0501d81ad3a422da1d2951bc904` | ホームの絞り込みの並びが「プラン」「地域」になった（PR #88）。置換前は headless shell の撮影で、文字の縁の画素も変わった（差は x 17〜1356、y 13〜896） |

| Home PNG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 | 新旧の差 |
| --- | --- | --- | --- | --- |
| `site/public/images/reference-application-dashboard.png` | 1440×900 | `324913e9b347953f428b1a9742123a6758725a36ef4eb4ffd0c9eb908b03427a` | `b413e690bb06fb567b7747f0c82682930a694590ce296b6fd896ab4c74a0d04f` | 置換前は main の固定 `3895461` の撮影。比較の理由が2行の「今日のデータは集計の途中のため、比較期間の確定した値と公平に比べられません」から1行の「増減は示しません（今日は集計の途中）」になり、MRR の目標の下の「目標を超えています」がなくなり（この PR）、絞り込みの並びが「プラン」「地域」になった（PR #88）。主要な指標から下が上に移った。差は x 264〜1416、y 187〜891 |
| `site/public/images/reference-application-dashboard-mobile.png` | 390×1200 | `3abce822d0c95e6ab94de5786bcac1d0f235059367a01d183103d1554c4968b2` | `3a1890d397a8f6dfa6ee5279a23c0927c02144ca4594b5e185215243af5e543a` | 同上。差は x 16〜338、y 366〜1199 |
| `site/public/images/reference-application-dashboard-dark.png` | 1440×900 | `46d6e73f2744c031955563e160cb44a9e257be283499a0216e85bc22b13b603f` | `d5e43c42b4ab30c8f7f8805a4642eb592681930aa0eda0812a080075799343b1` | 同上。差は x 264〜1416、y 187〜891 |
| `site/public/images/reference-application-dashboard-dark-mobile.png` | 390×1200 | `b19f46081882b0ca468c74ea88d78d63cf4348acecd6ae9afef2571f319a9078` | `185ac4519d5f5d0407b85c2f577f3153a60427c37699708e967e170d2b062537` | 同上。差は x 16〜338、y 366〜1199 |
| `site/public/images/reference-application-dashboard-en.png` | 1440×900 | `66a75e6d6e60ad5a0038c1d34ebd3e7d65570fab512f36d543ac35b1216d6ac1` | `23baeb69ee7dc00f652cb38a209291a87d129e2169a0bddd97740067b9ed7c6d` | 置換前は main の固定 `3895461` の撮影。比較の理由が2行の "Today's data is still being aggregated, so it cannot be fairly compared with the completed comparison period." から "No change shown (today in progress)" になり、"Target exceeded" と、目標の名前の末尾の " compared with" がなくなり（この PR）、絞り込みの並びが "Plan"、"Region" になった（PR #88）。主要な指標から下が上に移った。差は x 264〜1416、y 188〜900 |
| `site/public/images/reference-application-dashboard-en-mobile.png` | 390×1200 | `fdb073443a9459e547ed6fffb711b89867ef99f5a61d38d64a1dd5a800c9a577` | `a6f7e871b34156be6a9a4f748f466a3b1f25225eca4f1ae3f0e6771940b0d29c` | 同上。差は x 16〜349、y 368〜1188 |
| `site/public/images/reference-application-dashboard-en-dark.png` | 1440×900 | `7494c514780043d0208ec1b0e90a3b8f4a0c8b63a5f4bf9cbc9ec9e33a86e1e2` | `53c256a0c606c571d8c88158bc935006eecde075e2b6439b60caf023bb79027d` | 置換前はこの PR の固定 `eb804f7` の撮影。絞り込みの並びだけが "Plan"、"Region" になった（PR #88）。差は x 823〜1106、y 188〜236 の範囲だけ |
| `site/public/images/reference-application-dashboard-en-dark-mobile.png` | 390×1200 | `bee47509d50f1485f61d1a92f9551d53cd9a7197f133f7d8acb42a8652d59bcf` | `e8fdd0fd9fa4138523d6c8d31f0494d424f55d29743d7af44890213443ef0fdb` | 置換前は main の固定 `3895461` の撮影。英語のライトのデスクトップと同じ変更。差は x 16〜349、y 368〜1188 |

採用しなかった画像: 英語の14件は現行とバイト一致した。英語の Account Recovery と Data List は、現行との値の差が最大 2/255 で、64/255 を超える画素は0。日本語の Import は現行（前節の撮影）とバイト一致した。日本語の他の15件（全件撮影の12件と単独の run の3件）は、現行と画素の値が異なるが、新旧を並べて内容の変化はない。現行のこの15件は、日本語を full Chromium で撮る前の headless shell の撮影で、文字の縁の画素が異なる。1件あたりの最大の差と、64/255 を超える画素の数は、Account Recovery 55・0、Analysis Overview 55・0、Comparison Report 69・4、Data List 106・7、Drill-down Detail 51・0、Notification Settings 81・15、Operational Dashboard 83・7、Organization Settings 81・12、Profile Settings 81・10、Record Detail 75・1、Sign In 111・10、Sign Up 102・13、Initial Setup 60・0（2 run とも）、Member Management 95・14、Role Management 69・2。128/255 を超える画素は各0。

現行41件の由来: 9件はこの節の撮影。Import の日英2件は前節の固定 `9016a05` の撮影（この節の日英の run も同じバイトを作った）。12件はこの PR の固定 `eb804f7` の撮影（英語の Analysis Overview、Comparison Report、Drill-down Detail、Initial Setup、Member Management、Notification Settings、Operational Dashboard、Record Detail、Role Management、Sign In の10件と、日本語の Comparison Report、Notification Settings の2件。英語の10件は、この節の英語の run も同じバイトを作った）。他の18件は固定 `d20602f` の撮影とバイト一致する（`3895461` と `eb804f7` の撮影も同じバイトを作った。英語の Organization Settings、Profile Settings、Sign Up は、この節の英語の run も同じバイトを作った）。

現行41件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `c5645fd0b6df3fda25dc50415eb4c486145c75b04099a9a2dda2f9756cc1e318`（採用の前の `1bf37f2` の tree では `e369b430655d15ebd078a1e0c7aa6bc919e6cc01c1ceda1f447d9d9c1d7fb018`）。撮影の後のコミットは、画像の採用と文書だけを変えた。

撮影は共有 lock の4回の保持の中で行った（いずれも待ち0秒。全件撮影、採用前の比較、PR #132 の行の test を含む保持が260秒、Initial Setup の単独の run と2回目の全件撮影が127秒、main と検証用のコミットの全件撮影が168秒、Member Management と Role Management の単独の run が38秒。すべて exit 0 で解放）。置換前の原バイト、上の7 run と、同じ所で失敗した他の3 run の証拠一式、採用記録（`adopted.json`）、画素の差の計測（`aa-measure.jsonl`）は、リポジトリ外の管理証拠に保管した。図版と画面の技術的制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。

## ガラスの面での全件の再撮影（2026-12-27）

Gallery が最初からガラスの面で表示するようになったため、掲載画像 49 件（JPEG 41 件、PNG 8 件）をすべて撮影し直した。画面の内容と寸法は同じで、面の見た目だけが変わった。Reference Application の画像では、浮かぶ Sidebar とヘッダーの背後に、サイトと同じ背景（`GlassBackground`）が見える。撮影の道具は前節までと同じ `capture-gallery.mjs`、`apply-gallery-capture.mjs`、`capture-home.mjs`。`capture-gallery.mjs` は、画像を撮る前にポインターを枠の隅へ移すようにした（Import の画像で、ポインターの下の選択の欄がホバーの色で写ったため）。日本語の全件撮影は、前節で止まった Initial Setup を含めて 21 件とも成功した。

| run | 対象 | 固定 HEAD | build digest | manifest SHA-256 | network SHA-256 | 要求 |
| --- | --- | --- | --- | --- | --- | --- |
| `2026-12-26T18-41-22-382Z-ja-4a2bc1eb` | 日本語の全件（21件） | `fef438f73755f72fdab379ee2760f2bdc04b6ed1` | `c8ebaed794df1aaaab2810167bae8c8b305abb122b124eded74dbd05d1693ebc`（1983ファイル） | `da37a318cedb2690d5da55b2c83f00f2ee1de717f54d8bad5f85bf0662c4fd57` | `7b2064f44528b28cd73db103e630351a8ef59c35f30921c9bcb7d807de6afd5a` | 315 GET / 315 HTTP 200 |
| `2026-12-26T18-41-22-382Z-en-d0107d0f` | 英語の全件（20件） | `fef438f73755f72fdab379ee2760f2bdc04b6ed1` | `c8ebaed794df1aaaab2810167bae8c8b305abb122b124eded74dbd05d1693ebc`（1983ファイル） | `568045ae3b5036948d9c0a0b827599747736b8658ddfce1fc65d589dfd940484` | `ca92e7fed877db007796b7377c2df83425f8e12f7fe250ed2e21bb145c690fbd` | 300 GET / 300 HTTP 200 |
| `2026-12-26T18-21-37-313Z-home-d12e83fe` | Home の8 PNG | `d050cdd5c5d90a3caedc5cc1f57236639b5ea33e` | `ec55f3305b667f5b0f9c8bda40d8eb0c5d375351f9de21fb72d981001c5340ac`（1983ファイル） | `50aa7bba6310d37238219fc591bc5ab81faf815a6731083a4a11fdd19388e962` | `5f45c3e43b88811c70ec17e2d265bfeaf020568a35dc689785d39624e06bf8c5` | 120 GET / 120 HTTP 200 |

撮影の後、公開の前に、このブランチを新しい土台へ rebase した。撮影のコミット `d050cdd5` は `d7a7432c` に、`fef438f7` は `f7d17296` に対応する。撮影のコミットとの差は、土台で変わった `preview/src/ssr/glass-parts.tsx` と `preview/tests/glass.spec.ts` だけで、どちらもサイトのビルドに入らない。撮影のコミットは、管理証拠の `captures.bundle` に保管した。

遮断した要求、通信の失敗、ページのエラーは、どの run も 0 件。ファイルの大きさの合計は、JPEG 41 件が 2,219,768 バイトから 2,249,493 バイト、PNG 8 件が 730,073 バイトから 1,241,747 バイトになった。PNG が大きくなった理由は、背景のなめらかな濃淡。すべての画像を目視し、文字の切れ、アイコンの欠け、内容に重なるボタンが新しく生じていないことを確かめた。

| Gallery JPEG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 |
| --- | --- | --- | --- |
| `site/public/gallery-images/pages-account-recovery-en.jpg` | 1440×900 | `35b44e2ce61e0c9bfe9a1f03192ed4dc504e08b32418340b7ca5709d9f3718ee` | `61a4a8bf95144a05764a61d0e42a73ed178b58ab177a7e925cae46e384b9f793` |
| `site/public/gallery-images/pages-account-recovery.jpg` | 1440×900 | `138df3b90c0e4538587280352244e9f309f2b9c4a30a513fb810d5b8c26ae716` | `ee058b59a76cff7b678302dd3a59bcfb83b49553a8b5132cece7697caa246d8e` |
| `site/public/gallery-images/pages-analysis-overview-en.jpg` | 1440×900 | `ae041cba514f5d79e184f7e83dbc415000b31e2afe05f136615198d7cdd04b66` | `f13576006f5736dbd7dee1bff2911d464a8cdaca627cd7d2630da1d8ea9e2182` |
| `site/public/gallery-images/pages-analysis-overview.jpg` | 1440×900 | `c91587039291a94750212fee6ed50ce383884507339a9b22098b19da5dfc2be3` | `eba407b84c701b8732cce420b2781ad5d551094d3ea306de04ef65edb110b313` |
| `site/public/gallery-images/pages-comparison-report-en.jpg` | 1440×900 | `4c7fb9b288bac2c2b298dd4b1bec5ddf272e00586f1e202a0d4c3ebf67ae1ee9` | `96d951a95c4c630386357b20e5592f7ea0a5b187158e29e38759e78056979fd7` |
| `site/public/gallery-images/pages-comparison-report.jpg` | 1440×900 | `f113000d0b85e70d78b4948e37d36a8ce8bc3f6cfe6c9393afa8f9ef02ef0fe8` | `d53f442ac804fe9ec8a99c928fd04d12d027ce283ebbfdb6afa7ff869599a9b5` |
| `site/public/gallery-images/pages-contract-registration-en.jpg` | 1440×900 | `28828674c0e3370bae34d092aae36d7ddaeac466049e44d6d683fd12afac1733` | `69fad2de1149320f2107658c610c2135f74e742c0e41b575c50a94b33f738753` |
| `site/public/gallery-images/pages-contract-registration.jpg` | 1440×900 | `11ff1750fca42419aa3b60edd2d08a1c0c837cfb747d4c7d4a818df667d6581c` | `ba3384713bd15b02bd7577e7dca41ac75ca462c5439aa85521158badba016c63` |
| `site/public/gallery-images/pages-data-list-en.jpg` | 1440×900 | `a94529047ca09760265fe90c0107a5133078748c1df4caa78d50431f4888f27f` | `88292e3ec297c4dea2f17deb27889cf78bb7c037b6967642095cc56176931d4e` |
| `site/public/gallery-images/pages-data-list.jpg` | 1440×900 | `f8b2cae40cd145727d6c8c72d68f7cefad7bd4756ed9df3533313fc338b00522` | `ce32ad9ef9cfe00bab00f2bdeb7560999f07ad9d9a921e698fa5602312c7f3bd` |
| `site/public/gallery-images/pages-drill-down-detail-en.jpg` | 1440×900 | `ec39d638c869bb569f4769330a96264e7a26bbfdd03f0b72421a55cb69d3c5f6` | `f4e458666cbcc3691e0a36ca8d2cc3be6f10ec50c2574c3938ad606f8816da25` |
| `site/public/gallery-images/pages-drill-down-detail.jpg` | 1440×900 | `3c2914af86ccba0f293ff7aeb0179bce55cddaf10849d2c49f9d1df6a92d701e` | `7ee84c361d0f59aa638e4bd7fc08940e8c9702265af9223b674cac0bcd6874e3` |
| `site/public/gallery-images/pages-import-en.jpg` | 1440×900 | `ac7efd9cbc1e585d296a6d4744ee88f06a07d328e4ef4b60638494d71e8ea0e8` | `395462323d17c670d6e25b21fdb9417713ee5106a15f6283cf2af36f407aa81f` |
| `site/public/gallery-images/pages-import.jpg` | 1440×900 | `72680f46c7eb9e0f47f9274b2d826cca809d63de42680762c055fa16d85061d3` | `975c4966d454d7169a55327925a7ce99ca70ecdb7f32cc7cab3e2d4cf8f541e0` |
| `site/public/gallery-images/pages-initial-setup-en.jpg` | 1440×900 | `c56b6747227072a1ba99a6aece9f1e326021c72f3501b06d8b2cf2d3215d0c63` | `70529c20bb91a75bf537fb4f00c799abe37a42edf290f0dd07039593b991439e` |
| `site/public/gallery-images/pages-initial-setup.jpg` | 1440×900 | `c2da7c4b9884210edd5a95b6d9a8b27f8df854b0df80c59e8283a125c34abd1f` | `502c5ad0c13cdfa4dbe996edc2f26bce859f0f13988b74ae2d7f17a4073aa117` |
| `site/public/gallery-images/pages-member-management-en.jpg` | 1440×900 | `2587fe1a2bce0563ff9df57fa545239010aa10f5f0d6301a6cad2c307cd6873f` | `993dc149cb9468036f2a87789e82003c4e1484820be54b87c22bf08ad197d882` |
| `site/public/gallery-images/pages-member-management.jpg` | 1440×900 | `3c2cb61d936eb61ed24edce6f00f33dbfb86758404c8545f6272b3e9de0dce7f` | `0ee63591abf0ab7e7d8a01be44eba51614fc97b12ce7c7bb6f200a1c0c889877` |
| `site/public/gallery-images/pages-notification-settings-en.jpg` | 1440×900 | `3955fb42fc815b9e67912e8881dc33d0ab7884157d2d4b4b41b540cc3bbc4704` | `3edbac17b22624fb897f17d0c0c720662d6831fafde3f12875eb1b9aba267cef` |
| `site/public/gallery-images/pages-notification-settings.jpg` | 1440×900 | `ad4878d6a5f030220aa5e796e9e0bc3612b135f629f04f070a59510787097aaf` | `b4799811ee7cac43b8343ee44572ddf01c0be26fb79fe31a15cd422acb77dc9b` |
| `site/public/gallery-images/pages-operational-dashboard-en.jpg` | 1440×900 | `1a6636cc5d594f44ca108fac525e9d10ba7903baa5ac4d627b5e58b0bd68886c` | `25560ed29a14606530cf2edeea82ec8d64db75cc0d18c29fa3f39612e676cd2a` |
| `site/public/gallery-images/pages-operational-dashboard.jpg` | 1440×900 | `edbc3e3e4e7bca9c895ffa65593f52e4f158fb99bcc1f99cedd184b96b3ee35d` | `1caa132094beb61f34830737894194bb45c994d4d176f7875e0b7fc64df5bb76` |
| `site/public/gallery-images/pages-organization-settings-en.jpg` | 1440×900 | `57dad028504f21b5a1386b08cfb0eba5d2d53fd53662a64e152102e834758c19` | `9e8135452f8a2f83bf4a86255a677cbc46d8a873160154830624dbbf7c1d312d` |
| `site/public/gallery-images/pages-organization-settings.jpg` | 1440×900 | `9b5661c64e0a51a2bdd1c6afdcc41a6fd7d31c889c189b3b32f58ae3d04fda81` | `105ed587765ace5fec34b4761cb479807f29aa44f440f622648b3f4e8538fae6` |
| `site/public/gallery-images/pages-profile-settings-en.jpg` | 1440×900 | `51364d751906b957fa2d08a239ccdc33b23dca1c97174e9716ff6108ebc4510a` | `7a292a348012cc1cfbd44893c169fae834fc2ee3e6c5cbc47f0194492a50a64d` |
| `site/public/gallery-images/pages-profile-settings.jpg` | 1440×900 | `65e378d1284b6ac41bcd8049a37fe720b648155b4ba674a27671573f4d793b64` | `df6d6a111854897000eff02549c44d043fdd30d19cf3899b5c0ed525fa0ee2ba` |
| `site/public/gallery-images/pages-record-create-en.jpg` | 1440×900 | `c34b80eb3ae11599606d7eec84d6a4a7aa360c78422d870b1a90dd5baa118d81` | `20e450d8d4d6215100e6c5ea2d45bc2429b22e5670da4a60d3562f8940418a1f` |
| `site/public/gallery-images/pages-record-create.jpg` | 1440×900 | `709fc1c4ca7cacd040e60d0ca3c710607c1ecc1ce58d3f6893f3ad7528adfd6e` | `2f53a40f8c08dc4160599053a2d3df8dd2fc220610eeff90158c63fa78667d5a` |
| `site/public/gallery-images/pages-record-detail-en.jpg` | 1440×900 | `868f934bcd3fee65cf2cc3c60c2dbe6ff0641ea01cf5a59d9cae325f9843d5f8` | `63f826c0ba874d78a1c1825d7041656bd19ff721347a9c36db43d42ce62b867c` |
| `site/public/gallery-images/pages-record-detail.jpg` | 1440×900 | `d134554b77ac37a4a56a4b3a6bc4848613c14fea6fe58069be982cc0cf984994` | `5f5656a95828195c77cae12650e5c73da88647736dbdd2e03c629648640ab69f` |
| `site/public/gallery-images/pages-record-edit-en.jpg` | 1440×900 | `01661d4f1e63c8f3afeb6d617c2369fbddc08ec813076befc14b2af10360aab6` | `e21d5ea6b36b2d27915f62f10a4bad9b4a288786d613c944fa9a1736ece50239` |
| `site/public/gallery-images/pages-record-edit.jpg` | 1440×900 | `004bffec31370d475387459b3365c4eb532bba47a7d0f7321ae1156474092787` | `def902ba5129a2ff1ab553b2646a821029a831b18c25caa5f0e992eda9c28ad5` |
| `site/public/gallery-images/pages-role-management-en.jpg` | 1440×900 | `28c38508de167c17c451c84fe6e31cb87a311255aaae3b23486cf3c750ce26ff` | `cf60dd96b1fb05275b63532e457a186413f6a00aa4eeaa85944f46ef179a33b7` |
| `site/public/gallery-images/pages-role-management.jpg` | 1440×900 | `328af27aee36e816043ac8c68fc6c58b07cac201b8a4dfb9eb35b01316ecb096` | `9a893fe2fbec1c3296fdce1359abd0371541e123c64dcc5270f3c14077feb42c` |
| `site/public/gallery-images/pages-sign-in-en.jpg` | 1440×900 | `b85feef4d48c8c4320c36c38430f9e8639058d3bdc05d0a44203b302846a2f8f` | `c9aa085f4e04acc4bcc7c6780828b40d736db8224d53cbd368c15f52b270835e` |
| `site/public/gallery-images/pages-sign-in.jpg` | 1440×900 | `6c4113a3655553b6ea59f1055215a5b02be5cd9682cef73ba494a2979212809c` | `a8223c5600f917ab3480dd640e601a23d659ad3024230a2c27bca164fbc16d0e` |
| `site/public/gallery-images/pages-sign-up-en.jpg` | 1440×900 | `aef5b9c51268669567929a3bff8decdc12db067fffe39d24c2b46988c4fa71d2` | `d76d6c3a28e33af5eb998fcb33d18bbe31f31d524e6744a8d8922257deb98147` |
| `site/public/gallery-images/pages-sign-up.jpg` | 1440×900 | `9c4e535a3810ae3e69eb3547ae2df1d7348ea8b8ffb9592a44b8a1d4eca6cc43` | `79ec37f9645a985e6542f5e486e9e6c58a92561e40d62d5b97d1dd002b6be113` |
| `site/public/gallery-images/pages-strategic-dashboard-en.jpg` | 1440×900 | `1583de897127bfe2a3917a2be26ae8f038ced257bb0bd2780fd9dbe5fb1fb802` | `a437b8697ea521c3f414fc8513931d129b267ccff23a7e5106d7c2b2946f958b` |
| `site/public/gallery-images/pages-strategic-dashboard.jpg` | 1440×900 | `0a0fcc883b796cc5a4af1f204df4191b1019539cd83d80bd9160ed4201def181` | `d00da52dd3762b40f74f630e19bf8f950192636b8e55a575f2c235d1515f5b48` |
| `site/public/gallery-images/reference-app.jpg` | 1440×900 | `85e41103aaa7308323e13cc9273e5858d03aa9a1d5237252cea411f1f7ba672d` | `4793b3342f932c28a9d958b2764851d2a423ad85b4ee48cbf8c3f5e55185a162` |

| Home PNG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 |
| --- | --- | --- | --- |
| `site/public/images/reference-application-dashboard-dark-mobile.png` | 390×1200 | `ad6e47146eb371d0e81e2c82412f41d01cd5556a5c1c58dbe034efbafefb6828` | `b19f46081882b0ca468c74ea88d78d63cf4348acecd6ae9afef2571f319a9078` |
| `site/public/images/reference-application-dashboard-dark.png` | 1440×900 | `0d183f160658b3d090e5b9f300acb6090c80d0c223a4d3b60ce715e76fc59f61` | `46d6e73f2744c031955563e160cb44a9e257be283499a0216e85bc22b13b603f` |
| `site/public/images/reference-application-dashboard-en-dark-mobile.png` | 390×1200 | `0e2d40fc06a3b290ce54414bededeacc2ca64993f751b05092e9f4ca9ed8a1b5` | `bee47509d50f1485f61d1a92f9551d53cd9a7197f133f7d8acb42a8652d59bcf` |
| `site/public/images/reference-application-dashboard-en-dark.png` | 1440×900 | `f1f4861037c3f25cb4efb0582bcafc8514f5cfde267ac22080f737d489e12c38` | `7494c514780043d0208ec1b0e90a3b8f4a0c8b63a5f4bf9cbc9ec9e33a86e1e2` |
| `site/public/images/reference-application-dashboard-en-mobile.png` | 390×1200 | `4e7034714317bc13bf75c4d8d06cbf83ff68330f6c8612139e0c7cf97a214c73` | `fdb073443a9459e547ed6fffb711b89867ef99f5a61d38d64a1dd5a800c9a577` |
| `site/public/images/reference-application-dashboard-en.png` | 1440×900 | `269cbe50a19d37342fe44d9f3e8df378069b8c05ce4337b460198b211b143430` | `66a75e6d6e60ad5a0038c1d34ebd3e7d65570fab512f36d543ac35b1216d6ac1` |
| `site/public/images/reference-application-dashboard-mobile.png` | 390×1200 | `f798627c2273c6aef6a3d681191e4e97efd6803eb3dc78faaf53cf3c40d4ba8e` | `3abce822d0c95e6ab94de5786bcac1d0f235059367a01d183103d1554c4968b2` |
| `site/public/images/reference-application-dashboard.png` | 1440×900 | `37f47e145bad7b26e3ef99ad41142e90ebbee18c54c3569231bb82547da8cdcf` | `324913e9b347953f428b1a9742123a6758725a36ef4eb4ffd0c9eb908b03427a` |

現行 41 件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `c0afaed46abbc7d49fdd4509cec61c0918c5e4cd548c6b705ce3ac2ff3289b81`。3 run の証拠一式は、リポジトリ外の管理証拠に保管した。画面の制作経路の確認は、旧版の許諾や全画素の権利保証を意味しない。


## 設定の3画面の再撮影（2026-12-29）

Profile、Organization、Notification Settings の画面は、自分の App Shell を持ち、ガラスの面でも Sidebar とヘッダーだけが標準の面のままだった。Reference Application と同じ、浮かぶ Sidebar、ガラスのヘッダー、背景に変えたため、日英の6件だけを撮影し直した。道具は前節と同じ `capture-gallery.mjs`。固定 HEAD は `5a36ce3a8e7d65a96410e2ebbf4456a3799072b1`、build digest は `d2e5b0a113b0d4ea328ac6c7c22149331f70a0f77663157e6ca0ca42e23a2ddd`（2350ファイル）で、6 run とも同じ。

| run | 対象 | manifest SHA-256 | network SHA-256 | 要求 |
| --- | --- | --- | --- | --- |
| `2026-12-29T08-45-11-643Z-en-43af3327` | `pages-profile-settings`（英語） | `5099d8725cb51c4dccf94f577baec54a9e32a57cd913f949be31ead4cac8e0a5` | `197f61f13c30cfa50f185269adf5d8460cc40714c07f37bba504578a8417e70f` | 15 GET / 15 HTTP 200 |
| `2026-12-29T08-45-38-427Z-en-3d4ef9b9` | `pages-organization-settings`（英語） | `e0a0d8424e474eb0cec82a4b10e30524129f2ff3cbbc54362dc1c6bbda89ad03` | `317ccda9e28fe3caa32e6aaaa72be805bd8936ca23daac8417e2fc015a527018` | 15 GET / 15 HTTP 200 |
| `2026-12-29T08-46-04-093Z-en-1135a9f2` | `pages-notification-settings`（英語） | `5d765b6e131e3ab2a1022cfe63391a5678f2d4dd0a9dcdf3d8f0af085e457979` | `866b9a401b94e1ee8c9be9510cbdd8dd02f7952de63d9d1bc1e19a7d9a3997db` | 15 GET / 15 HTTP 200 |
| `2026-12-29T08-46-45-014Z-ja-056c10b7` | `pages-profile-settings`（日本語） | `b07fa041f311cdbc70e2b09bd8f284b74912fb17557dbc23aff89baf3fe2f9e2` | `73271318b8b0dacac0d1bf94320d3bded2c3436d3b9be7c42b389751a46e28df` | 15 GET / 15 HTTP 200 |
| `2026-12-29T08-47-14-698Z-ja-25804b5e` | `pages-organization-settings`（日本語） | `e31196a687178c43b73489d77408065113d9a677e8e1bca312aac8f0c16ee587` | `0a0da065ba479e5bceb054358c6fa72c5893c8f712418426a3089bb7be003093` | 15 GET / 15 HTTP 200 |
| `2026-12-29T08-47-40-559Z-ja-5ed1c7e1` | `pages-notification-settings`（日本語） | `56b289c4961f60ce18fa3a8864a6adf1f81633846ae27ca2d12b69f033906972` | `1e99f6dcdbaa93a9d323c61d743c91ee99a66e62df85af54b2bada564d9c6fca` | 15 GET / 15 HTTP 200 |

遮断した要求、通信の失敗、ページのエラーは、どの run も 0 件。6件とも目視した。撮影の後には、画像の採用と文書のほかに、次の3つのコミットがある。`ee1751a6` は、サイトのテスト（`preview-theme.spec.ts`）だけを変えた。`b8f1296c` と `f1e3a80f` は、`glass-shell.ts` と `gallery.spec.ts` を変えた。`glass-shell.ts` の変更は、「利用開始の準備」の枠と、別の利用者がログインしたときなどの知らせを、不透明の面に置く。どちらもこの6画面の画像には写らないため、6件は現在の画面と同じ内容を示す。証拠一式は、リポジトリ外の管理証拠に保管した。

| Gallery JPEG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 |
| --- | --- | --- | --- |
| `site/public/gallery-images/pages-notification-settings-en.jpg` | 1440×900 | `690038f6026d12b40019351a2a1088afe5684bfcc21fa22e24322e3e88d52b8e` | `3955fb42fc815b9e67912e8881dc33d0ab7884157d2d4b4b41b540cc3bbc4704` |
| `site/public/gallery-images/pages-notification-settings.jpg` | 1440×900 | `93688f2ff65a0c3592138c17e80f76022fe3a039294a7aa26233a96d2b60dde8` | `ad4878d6a5f030220aa5e796e9e0bc3612b135f629f04f070a59510787097aaf` |
| `site/public/gallery-images/pages-organization-settings-en.jpg` | 1440×900 | `f4ecec87d00948d15ecc3b9bd499162518af7555d359cc44739adc71e982679d` | `57dad028504f21b5a1386b08cfb0eba5d2d53fd53662a64e152102e834758c19` |
| `site/public/gallery-images/pages-organization-settings.jpg` | 1440×900 | `1695b42405f763bbcb25980f762abc9c379ba1e386993d36aea841abe4d33775` | `9b5661c64e0a51a2bdd1c6afdcc41a6fd7d31c889c189b3b32f58ae3d04fda81` |
| `site/public/gallery-images/pages-profile-settings-en.jpg` | 1440×900 | `a93d3c39286ccfb5a4c969bf7004755cc0698be6100202069b92965ef3f017a0` | `51364d751906b957fa2d08a239ccdc33b23dca1c97174e9716ff6108ebc4510a` |
| `site/public/gallery-images/pages-profile-settings.jpg` | 1440×900 | `5755bc9b39024119f768ee9afef812fece5d12032299f2456f35105de95a26db` | `65e378d1284b6ac41bcd8049a37fe720b648155b4ba674a27671573f4d793b64` |

## Reference Application の再撮影（2026-12-29）

ガラスの面では、「利用開始の準備」の枠が背景（`GlassBackground`）の上に透けていた。枠を不透明の面に変えた（固定 `b8f1296c`）ため、Reference Application の9件（JPEG 1件、Home の PNG 8件）を、前節までと同じ `capture-gallery.mjs` と `capture-home.mjs` で撮影し、現行の画像と比べた。固定 HEAD は `b8f1296ce37e9151b1f947e43eb5b6e6ebad2f5a`、build digest は `4b4dd6a0fb0567e634ee8ea02dc7ca8e48181b40155cb83f50bc84f2315f5976`（2350ファイル）で、2 run とも同じ。

| run | 対象 | manifest SHA-256 | network SHA-256 | 要求 |
| --- | --- | --- | --- | --- |
| `2026-12-29T09-52-26-899Z-ja-91f958dc` | `reference-app`（日本語） | `a7b6345d80436f7da782c555419b8cdfdb6fde7950c53e89b5c426b1adf789d7` | `8ee03d20ed810e311f87904ffad0023ce21b3102b93874e877d1838c291f68cd` | 15 GET / 15 HTTP 200 |
| `2026-12-29T09-52-26-919Z-home-47586c19` | Home の8 PNG | `6dbc690851c7fb1a9de6e9e506873a1edfde2f9269ec61729446c271e77acb33` | `8aeeb92f086b3f30b153967258d5c5737720565a0f5002ffa8725fd7fb0041e8` | 120 GET / 120 HTTP 200 |

- `reference-app.jpg` を置き換えた。8/255 を超えて異なる画素は「利用開始の準備が完了しました」の枠の中（x 253〜865、y 85〜155）だけにある。ファイルの大きさは 72,772 バイトから 72,716 バイト。
- Home の8 PNG は置き換えていない。撮影の手順がこの知らせを閉じるため、枠は写らない。8件とも、新しい撮影が現行の画像とバイト一致した。

遮断した要求、通信の失敗、ページのエラーは、どちらの run も 0 件。証拠一式は、リポジトリ外の管理証拠に保管した。

| Gallery JPEG | 寸法 | 現行 SHA-256 | 置換前 SHA-256 |
| --- | --- | --- | --- |
| `site/public/gallery-images/reference-app.jpg` | 1440×900 | `c859144d1debc006a102c727f97424647621d52c9ec4339e62fd413889ac4709` | `85e41103aaa7308323e13cc9273e5858d03aa9a1d5237252cea411f1f7ba672d` |

現行 41 件のパス昇順 `パス<TAB>SHA-256<LF>` の集計 SHA-256 は `0e39809cec07aaafd54c8a9bf3b893daeede5086726a4860bb9af265ec255f94`。

## 画面に表示する第三者素材

- アイコン: サイト・Preview・Registry の画像関連実装の icon import は `lucide-react`。`package-lock.json` の固定版 1.80.0 は ISC と宣言する。[同版の公式 LICENSE](https://github.com/lucide-icons/lucide/blob/1.80.0/LICENSE)は Lucide Icons and Contributors の ISC に加え、列挙された Feather 由来アイコン向けの MIT と `Copyright (c) 2013-present Cole Bemis` を含む。公式 LICENSE と `node_modules/lucide-react/LICENSE` はバイト一致し、SHA-256 は `b495047bd93a9b06913511076f504daba17d5bbeb3e0650f3bb53a4220329c57`。`site/dist/THIRD_PARTY_NOTICES.txt` の `lucide-react@1.80.0 (ISC)` 節はインストール済み LICENSE の全文を改変せず含み、両著作権表記と ISC・MIT の許諾文を保持する。`site/scripts/verify-runtime-notices.mjs` も通過した。アイコンは npm 依存から描画され、プロジェクト固有の SVG ファイルとしてコピーされていない。
- フォント: `site/src/style.css` の `Inter, ui-sans-serif, system-ui, ...` と画面側 CSS は閲覧環境のフォントを選択する。`site/public/` と `preview/public/` にフォントファイルはなく、CSS に外部フォント URL もない。スクリーンショットには撮影環境が描画した文字のピクセルが含まれるが、フォントプログラムは配布しない。どのローカルフォントが各文字に使われたかまでは撮影記録から確定できない。
- 画像: 現行 Home / Gallery の撮影は Preview と固定 fixture のローカル配信に限定され、旧 Avatar と外部画像の要求を遮断した。サイト公開用のラスター画像は上表の 49 件だけ。第三者の画像ファイルを画面へ読み込んだ記録はない。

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

固定 `65ac9aa` の新しい2画像は、AC 接続中に共通 `flock` を即時取得し、Node 26.14.0、npm 11.6.0、実際の shadcn CLI 4.23.1、`create-vite` 9.4.0 / Vite 8.4.1、`create-next-app` / Next.js 16.5.0 で `quality:install-candidate` を実行した結果である。`versions.json` の SHA-256 は `7b039f785e6f608d7ed6b6c30a6fbd62460e5f03b671872fc51a18059cf69b65`。ローカル HTTP の Button JSON 200 と欠損項目 404、86公開アイテムの両ホストへのインストール、各ホストで111 item が宣言する全ファイル target（重複除外で141件）、両ビルド、両ブラウザ操作、Next.js の JavaScript 無効状態の Server DOM を検査した。受信した `src/flow-design/THIRD_PARTY_NOTICES.md` は両ホストでリポジトリの `registry/THIRD_PARTY_NOTICES.md` とバイト一致し、SHA-256 は `5381fb566772ddc48c9c49afc7fdcbcb6ed798011d76205f1c23915ca7e3ef7b`。隔離出力にはホストのコマンド・サーバーログ12件、ロック記録2行、`versions.json` 1件、撮影 PNG 2件があり、ロックは exit 0 で解放された。元ログと受信先プロジェクトはリポジトリに収録せず、この要約と画像 SHA を維持する。この既存検品スクリプトはブラウザの通信明細を保存しないため、画像の全要求についてネットワーク監査を完了したとは主張しない。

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
| 旧 `site/public/images/flow-business-dashboard-en.png` | `995fc334d06ae9cbfba92728445a2ab76a53f5cf` |
| 旧 `site/public/images/flow-business-dashboard-en-mobile.png` | `037cd39c4416a07be4489a47b3d639507cc17e5f` |
| `site/src/website-content.tsx` | `24e168f0be214a43ac85e7ec5ba9df2e53186d38` |

18 件の実行後に変更したのは監査文書の記述のみ。したがって 18 件の結果は Home / Gallery のコードと画像の同一 blob に対応するが、固定 `6dcd2de` の tree 全体をそのまま実行した結果とは表現しない。先行する媒体コミット `54c0ac0` の tree では Node 26.14.0 で `site:typecheck` と `quality:site` が成功し、`site:verify` は 232 件の言語別 HTML、45 件の runtime notice、127 件の JS/CSS を検査した。この文書修正の静的検証は別途記録する。

この照合は候補ツリー内の素材の制作経路を示す。第三者のコードに対する通知は `registry/THIRD_PARTY_NOTICES.md` とサイトの runtime notice に従う。過去の公開 Git 祖先に残る旧画像の権利や、Git 著者欄だけでは証明できない制作権限については、現行ファイルの置換だけで解消したと主張しない。
