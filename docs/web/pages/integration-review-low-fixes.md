# d621fb6 再レビュー後の修正・限定検品

2026-12-01。独立レビュー `review-d621fb6.md` は Critical / High / Medium 0、Low 2。この報告はその2件の修正候補であり、正式全件検品・独立確認・最終承認の完了を意味しない。

## 対象と変更

作業ブランチは `fix/pages-integration-review-fixes`、検品対象は `d621fb6c272441641a0950e726c2a7b7b278eaa3` に本報告と同じコミットの差分を加えた内容。開始・終了時に fetch した `origin/main` はともに `57cf779ec63dcfb493e605d61c379002e2bf0ddd`。元の4コミットと `548686852d1d929eac598830876365fdcffd556c` を保持し、旧作業環境には変更していない。最終の完全SHAはコミット後の引継ぎ報告を参照。

- L1: `preview/src/reference/pages/dashboard/operational-preview.tsx:313`。送信前で保留した申込を画面往復後に照会すると、一時的な未検出が再操作可能という案内になっていた。元の操作が `sending` なら結果不明を維持する。照会・追跡の操作ID、所有者とワークスペースの分離、二重送信防止は変更しない。`preview/tests/pages-app-flows.spec.ts:296` で before-execute 保留→顧客→業務の状況→元IDで照会→再送案内と承認/却下操作がない→解除→承認済み・要求1件を検査。既存の他所有者/他ワークスペースを往復する検品も実行した。
- L2: `preview/tests/pages-app-screenshots.spec.ts:43` と `preview/tests/pages-data-management-screenshots.spec.ts`。通常の作成・編集フォームは担当者欄が有効かつ「読み込み中」でなくなってから撮る。固定待機時間は追加していない。App の4ブラウザで320pxの取得保留中/取得済みを別ファイルに保存する回帰検品を追加した。
- 画像確認で見つけた撮影条件の不足も修正。App の認証画面は MinimalShell 内の末尾まで撮れるよう高さを計算し、内部スクロールが残らないことを検査する (`pages-app-screenshots.spec.ts:18`)。ロールの契約制限画像は所有者行が表示され読み込みが終わるまで待つ (`pages-administration-screenshots.spec.ts` の `roles-entitlement`)。狭い画面で未選択の詳細パネルを待つことはしない。

## 実行環境と結果

macOS 26.6.2 / Playwright 1.65.1 / Chromium 159.0.8154.6 / WebKit 27.2。Node は `/tmp/pages-fixes-node/node-v26.13.1-darwin-arm64/bin/node` の v26.13.1 LTS。公式tarballの SHA-256 `af6202f5370a3a5209e85dc543758dfd9f44c8726626a236730cd603a67a8559` を SHASUMS256.txt と照合。限定検品は専用ポート5620〜5627、通常3 workers、修正前再現1 worker、caffeinate -i。電源は Battery Power、開始66%・終了確認57%。正式全件検品は実行していない。

ログと成果物はこのMacの `/tmp/pages-low-*`。下表の別実行には同じテストが含まれるため、合算をユニーク件数としない。

| 実行・ログ | 成功 / 失敗 / skip | 判定と失敗履歴 |
|---|---|---|
| `before.log` | 0 / 1 / 0 | 回帰テスト草稿の不備。held() にない executed を参照。requests() 参照と照会完了待ちへ訂正 |
| `before2.log` (5621) | 0 / 1 / 0 | 訂正したテストで修正前L1を再現。未検出照会後に結果不明表示が消える |
| `target.log` (5622) | 12 / 0 / 0 | L1、既存スコープ分離、L2取得中/完了。4 projects |
| `visual.log` (5623) | 35 / 0 / 0、3 interrupted、28未実行 | Fullscreen に存在しないブランド選択UIを使った草稿を発見し自分の実行を中止 (exit130)。既存の紫の公開トークン設定へ訂正。全成功とは扱わない |
| `visual2.log` (5624) | 78 / 0 / 0 | App・各グループ画像、認証レイアウト、Dashboard画像（4 projects）。取得後の目視で撮影範囲不足を発見し下記再撮影 |
| `final.log` (5625) | 136 / 0 / 22 | page-errors、app-flows、app-shell、app-review-gaps、overlay-opening-order。skipは既存のモバイルで対象外の分類/記録試験。新しいskipなし |
| `visual3.log` (5626) | 30 / 2 / 0 | App画像16件は全成功。Administration のロール詳細待ちがモバイル2件で失敗。狭い画面では一覧のみなので待機対象を訂正 |
| `role-final.log` (5627) | 4 / 0 / 0 | 訂正後のロール画像を4 projectsで再取得 |
| `typecheck-last.log` / `build.log` | 成功 / 成功 | 最終テストコードを含む型検査・preview build。buildには500kB超chunkの警告あり |

`final.log` の記録は ResizeObserver 101、unexplained / consoleProduct / environment / consoleEnvironment 各0、Vite異常0。visual2は ResizeObserver 0、製品/環境例外0、pointer retry 2件とも配送確認済み・未確認0。許容文言・スタック・filename/行列・Overlay・50ms・記録/注記/集計は今回変更していない。最後の変更は撮影条件と資料のみで、該当するApp・ロール画像と型検査を再実行した。差分の空白検査も実施。

## スクリーンショットと目視の実測

保存先は現worktreeの `preview/screenshots/<project>/pages-*.png` (gitignore対象)。今回の取得画像は673枚、内訳は下表。ファイル名・PNG寸法・SHA-256一覧は `/tmp/pages-low-image-inventory.json`。縮小一覧と画像名の対応は `/tmp/pages-low-contact/manifest.json`、原寸相当の320px縦分割は `/tmp/pages-low-crops/manifest.json`。旧SHAの画像を今回の成功証拠にしていない。

| project | App通常20画面の幅 (CSS px) | App通常 / 追加状態 | standalone画像 |
|---|---|---|---|
| desktop (Chromium) | 1280 / 1440 / 320 | 60 / 7 | 155 |
| webkit | 1280 / 1440 / 320 | 60 / 7 | 150 |
| mobile (Pixel 7エミュレーション) | 412 | 20 / 8 | 89 |
| webkit-mobile (iPhone 15エミュレーション) | 393 | 20 / 8 | 89 |

通常20画面は Sign In、Sign Up、Account Recovery、Initial Setup、Strategic Dashboard、Operational Dashboard、Data List、Record Detail、Record Create、Record Edit、Analytics Overview、Comparison、Drill Down、Contract Registration、Import Wizard、Profile Settings、Organization Settings、Notification Settings、Member Management、Role Management。App画像は各幅で全20画面を取得し、全画面構成を縮小一覧で目視した。確認領域はShellとページ見出し、説明と主要操作、フォーム・一覧・グラフの区切り、画面末尾。修正後の認証画面末尾も4 projectsで再確認した。

追加状態は通知センター、オフラインバナー、権限なし、対象なし、モバイルSidebar、320px担当者取得中/完了、既存の紫ブランド。全4 projectsの取得中/完了では担当者欄と主要操作を区別して確認し、通常画像の担当者「佐藤 花子」を確認した。紫はロゴ・主要ボタンなどの色と中立色のフォーム構成を確認（全パレットのコントラスト保証ではない）。L1の照会中画像は `/tmp/pages-low-final-results/pages-app-flows-unknown-re-3caa4-trip-and-a-not-found-status-*/approval-still-sending.png` に保存し、状態の可否・元ID・要求数はテストのassertionで確認した。

Standalone は各グループの既存撮影specで定義する幅・状態を取得した。認証の入力エラー/MFA/招待期限/メール確認、Dataの入力エラー/結果不明/権限、Settingsの権限/継承/未保存、Administrationの招待/結果不明/編集/影響確認/契約制限、Analyticsの絞り込み/空/表/詳細、Workflowsの各段階/入力エラー/結果不明/完了を含む。desktop と webkit-mobile の数字幅サフィックスを持たない状態画像を全体構成の縮小一覧で目視した。ロール契約制限は修正後4 projectsで、一覧の所有者行と制限理由、無効な作成ボタンを確認した。

320pxの細部は Chromium の長い通常画像（analysis-overview / comparison / data-list / drill-down / home / members / notification-settings / operational / organization / profile / record-detail / record-edit / sign-up）を900pxごとの分割で確認。ラベルと説明の折返し、表の左端と横スクロールの影、グラフの軸、フッターの操作まで読めた。Record Create は別途通常・取得中・完了の320px画像で確認。確認した領域に新しい製品の重なりや欠落は見つからず、製品スタイルの変更はしていない。

### 3944959 の追加目視（2026-12-01）

対象は `3944959b4f4bc2f5eada831aa5a8c4ddb462726b`。別工程の `/tmp/pages-visual-3944959/report.md` を反映した。既存673枚のSHA-256は一覧と全件一致し、旧SHAの画像は採用していない。App通常20画面160枚と追加状態30枚の構成確認は上記の結果を引き継ぎ、この追加工程で全面再確認したとは扱わない。

| 追加で目視した対象 | 幅・ブラウザ・確認領域 |
|---|---|
| Standaloneの数字幅サフィックスなし状態 | mobile 412pxの82枚、WebKit 1280pxの79枚（契約制限各1枚は前工程）。見出し、状態理由、主要操作、一覧・フォーム・グラフの全体構成 |
| 撮影済みStandalone 320px | desktop32 / WebKit30 / mobile8 / WebKit-mobile8枚。CSS原寸相当の縦分割で本文、エラー、フォーカス輪郭、下部操作、表左端と影 |
| 長いStandaloneモバイル | Chromium 412px、33枚。Administration、Analytics、Dashboard、Data、Settings、Workflowsの上端から最下部まで原寸相当で確認 |
| Standalone広幅 | 認証以外の1440pxをChromium/WebKit各29枚、Dashboard1280pxを各2枚。全高の縮小画像で主要操作・余白・グラフ・表・末尾を確認（全細字の原寸読取りではない） |
| 認証の補助撮影104枚 | desktop/WebKit各36枚（1280/1440/320）、mobile412/WebKit-mobile393各16枚。入力エラー、MFA、招待/期限、メール確認、回復・初期設定の結果不明を含め、フォーム・状態理由・確認/再送/戻る・ログアウト・補足の末尾 |
| その他の補助撮影から14枚 | ロール編集8枚（desktop/WebKit 1280/1440、mobile/WebKit-mobile通常幅/320）、Record Edit権限喪失4枚、一覧条件Popover2枚。状態確定後のチェック表示・不足権限・無効保存、担当者値、Popover背景と適用操作 |

状態群は、上記認証のほか、Dataの入力エラー・結果不明・競合・権限なし・閲覧専用、Settingsの失敗・結果不明・権限なし・継承、Administrationの招待・結果不明・変更影響・依存権限・契約制限、Analyticsの条件・空・表・失敗/読み込み・詳細権限、Workflowsの各段階・部分失敗・結果不明を含む。確認領域に重大な新規表示不具合は見つからず、製品変更は行っていない。全状態と全幅の直積を確認した意味ではない。

認証Standaloneは内部スクロールのため旧画像で末尾が欠けていた。外部コピーの撮影手順でMinimalShellの実際の高さに合わせ、内部スクロールが残らないことを待って撮影した。ロール編集の解除直後のチェック印と保存ボタン、Popoverの透過は、実状態と有限アニメーション完了後には整合した。Record Edit権限喪失は担当者取得完了を待ったが、会社名検証中の表示は別状態として残る。全非同期検証完了の通常画像とはしない。固定待ちの追加やリポジトリ内の試験変更はしていない。

追加工程は指定Node v26.13.1 LTS、macOS26.6.2、Playwright1.65.1、専用5661/5662、2 workers、caffeinate -i、Battery Power（55%→51%）。ログ・画像・manifestは `/tmp/pages-visual-3944959/`。`tiles/manifest.json` は320pxと長画面77シート、`auth-sheets/manifest.json` は認証26シート、`wide-sheets/manifest.json` は広幅・補助45シート、`wide-sheets/dashboard1280-manifest.json` は2シートで、すべて目視した。補助画像は `auth/` と `supplement/`、ハッシュは `additional-image-inventory.json`。

| 補助撮影の実行 | 成功 / 失敗 / skip・訂正 |
|---|---|
| `auth-capture.log` | 外部configのCJS/import.metaエラーで試験開始前に停止。外部package.jsonのtypeを訂正 |
| `auth-capture2.log` | 4 / 0 / 0、104枚。pointer guardの未配送13記録は各再試行で配送確認 |
| `supplement.log` | 10 / 2 / 0。存在しないrole=menuを待った外部撮影条件の誤り |
| `supplement-retry.log` | 2 / 0 / 0。実際のPopover要素と有限アニメーション完了待ちに訂正し対象2件だけ再実行 |

認証4ケースと補助12ケースが最終成功。途中失敗は保持し、連続全成功とはしない。補助80枚のうち14枚だけがこの工程の追加目視済みで、残り66枚は撮影のみ。前工程の検品件数と合算しない。

### 目視の限界・未検証（追加工程後）

縮小一覧は配置の確認であり、全画像の全ピクセル・文字の原寸読取りではない。WebKit-mobile393pxの長画面すべての原寸分割確認、広幅の全細字・全セル、表の横スクロール先の全列、Dialog/Sheetの内部スクロール外、sticky操作部下の領域は未確認。既存specにない320pxのData失敗/競合・Settings失敗・Analytics空等を含む全状態×全幅の直積は取得していない。追加認証画像は末尾を補ったが、高さを拡張したため320×480でのスクロール操作性は今回再検証していない。画像にない通知の認可再確認/復権/削除等の全遷移は前工程の機能検品を引き継ぎ、追加目視合格とはしない。全ブランド色のコントラスト、実機、VoiceOver / NVDA、実IME、パスワードマネージャー、実表計算ソフト、Next.js App Routerも未検証。Record Editの初期画像は会社名確認の保存抑止案内を含み、あらゆる非同期検証が完了した状態とは区別する。

## 3944959 の独立確認

管理原本 `review-3944959.md`（2026-12-01）の結果を反映。対象SHAは上記と同じ、開始・終了のremote mainは `57cf779ec63dcfb493e605d61c379002e2bf0ddd`。実装担当とは別のworktreeでL1/L2と変更箇所を確認し、新規製品指摘は Critical / High / Medium / Low すべて0。L1は独立probeで実行前保留→画面往復→2回照会でも元IDを維持し、再送案内と承認/却下がなく、解除後に承認成功・要求1件・フォーカスを確認。L2はChromium/WebKitの通常・取得中・完了320pxを区別して目視した。

指定Node、専用5651、1 worker、バッテリーでの限定検品であり正式全件ではない。型検査成功。最初の42件はChromium21成功、WebKit20成功/1失敗（計41/1/0、exit1）。WebKit分析リンクの失敗は876699msのポインター未配送とtimeoutで、pmsetのClamshell Sleep879秒・lid wakeと時刻が対応する。追加回帰は16/0/0、分析フロー別実行は1/0/0（両exit0）。既存Playwright延べ59件は58成功/1失敗/skip0で、別実行を合成して連続成功とはしない。独立probeは期待文の誤記による初回失敗を訂正し、最終2ブラウザ成功を別計上した。

最初のバッチと追加回帰の例外分類（unexplained、consoleProduct、environment、ResizeObserver、consoleEnvironment）・Vite異常・V8等は0。最初のバッチはポインター未配送1記録、分析別実行は初回未配送後4回目336msで配送確認。ログは `/tmp/pages-low-rereview-{typecheck,tests,regression,analysis,power}.log`、独立probeは `/tmp/pages-low-independent{,-final}.log`。独立確認は「本担当の範囲では正式全件へ進める」と判定したが、正式2回成功・最終承認の代替ではない。

## 次工程と正式full-pairの前提

3944959の変更箇所の独立確認と上記範囲の追加目視を完了した。資料だけを反映した最終候補で、開始前の条件確認と正式full-pairの内部2回、結果の記録、最終PR、オーナー承認が残る。本資料の更新時点では正式full-pairは未起動。目視の未確認範囲は上記のまま残す。push / PR作成 / main統合は行っていない。既存の引継ぎ項目の分類は [Integration Review](integration-review.md) と [前回修正報告](integration-review-fixes.md) を継続し、Registry & Gallery・公開前・個別製品の責務・将来課題を今回完了扱いにしない。

正式手順は `scripts/verify/full-pair.sh`。共有ロックは共通git dirの `/Users/isseikunimasa/dev/flow-design/.git/flow-design-verify.lock`（ファイルの存在だけで占有とは判定しない）。同じMacで他worktreeのPlaywrightを並行させず、最新mainと候補SHA、cleanな作業ツリー、新しい空の出力先、5488の未使用、Node PATH、AC電源を開始時に再確認する。Low修正工程の終了時は5488にlistenerなし、共有ロックファイルを開くプロセスなし、Playwright実行なし、電源はバッテリーでAC条件未達。`DEVELOPER_DIR=/Library/Developer/CommandLineTools` と指定Node PATHを設定し、正式検品を実施する工程で条件を再確認した後 `nohup caffeinate -i -s scripts/verify/full-pair.sh <新しい空の出力先> 5488` を実行する。env.jsonのNode、同一候補で内部2回の終了コード・verdict・件数・例外分類を確認するまで正式合格とはしない。
