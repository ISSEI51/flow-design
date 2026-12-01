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

### 目視の限界・未検証

縮小一覧は配置の確認であり、全画像の全ピクセル・文字の原寸読取りではない。mobile と webkit のStandalone全状態、およびStandaloneの数字幅サフィックス別の全状態の詳細目視は未完了。表の横スクロール先の全列、全状態×全幅の直積、全ブランド色のコントラスト、実機、VoiceOver / NVDA、実IME、パスワードマネージャー、実表計算ソフト、Next.js App Routerも未検証。認証Standaloneの状態画像はviewportの撮影で、全ページの末尾まで確認したとはしない。Record Editの初期画像は会社名確認の保存抑止案内を含み、あらゆる非同期検証が完了した状態とは区別する。

## 次工程と正式full-pairの前提

今回の工程は修正・限定検品・資料・コミットまで。現候補の独立確認、残る詳細目視、正式full-pair、最終PR、オーナー承認が残る。push / PR作成 / main統合は行っていない。既存の引継ぎ項目の分類は [Integration Review](integration-review.md) と [前回修正報告](integration-review-fixes.md) を継続し、Registry & Gallery・公開前・個別製品の責務・将来課題を今回完了扱いにしない。

正式手順は `scripts/verify/full-pair.sh`。共有ロックは共通git dirの `/Users/isseikunimasa/dev/flow-design/.git/flow-design-verify.lock`（ファイルの存在だけで占有とは判定しない）。同じMacで他worktreeのPlaywrightを並行させず、最新mainと候補SHA、cleanな作業ツリー、新しい空の出力先、5488の未使用、Node PATH、AC電源を開始時に再確認する。今回の終了時は5488にlistenerなし、共有ロックファイルを開くプロセスなし、Playwright実行なし、電源はバッテリーでAC条件未達。`DEVELOPER_DIR=/Library/Developer/CommandLineTools` と指定Node PATHを設定し、次工程で許可された後 `nohup caffeinate -i -s scripts/verify/full-pair.sh <新しい空の出力先> 5488` を実行する。env.jsonのNode、同一候補で内部2回の終了コード・verdict・件数・例外分類を確認するまで正式合格とはしない。
