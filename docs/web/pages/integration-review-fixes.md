# Phase 4 独立レビュー指摘の修正・限定検品

2026-12-01、Codex。これは修正候補の限定検品報告であり、Phase 4 全体の完了判定ではない。

## 履歴と対象

作業ブランチは `fix/pages-integration-review-fixes`。基点は `548686852d1d929eac598830876365fdcffd556c` で、既存の `157e8fe` → `46552ec` → `28a61d7` → `5486868` の4コミットを保持した。引き継いだ未コミット差分を保持して継続し、旧実装 worktree と `fix/pages-integration` は変更していない。作業開始時・終了前の origin/main の実測（`git ls-remote origin refs/heads/main`）はともに `57cf779ec63dcfb493e605d61c379002e2bf0ddd`。

照合した指示は orchestration-brief.md、spec-08-integration.md、item9-handoffs.txt、review-5486868.md（Orca プロジェクト資料）、および `/Users/isseikunimasa/work/flow-desigin-indication/08-integration-review.md`。以下のパス・行番号は今回の候補のもの。元の独立レビューの再現結果は基点 SHA の証拠であり、今回の候補での実測とは区別する。

## 4件の修正と回帰条件

| 指摘・再現と影響 | 修正箇所 | 検品・関連仕様 |
| --- | --- | --- |
| H1: 通知作成後に顧客閲覧権限を失うと既存の本文・対象名が残る | `preview/src/reference/core.ts:649` の取得/配信時再認可、`services/workspace.ts`、`pages/app/app-notifications.tsx:51` の現在権限と確認世代の照合。契約内容には contracts.view も要求。削除顧客は名前を持たない権限判定用 tombstone を保持 | app-shell の再確認中・失効・復権・restricted化/解除・削除・restricted後削除を API と UI で検査。title、対象、groupKey、表示本文、title属性、アクセシブル名を隠す。job/member/role/application/settings、別workspaceも追加。reference-contract の通知対象認可と担当仕様の権限横断条件 |
| M1: 結果不明の申込から別画面に移動して戻ると、新しいIDで承認できる | `preview/src/reference/pages/dashboard/decision-tracker.ts`、`operational-preview.tsx:212`。backend/user/workspace ごとのメモリに元操作ID・決定・版・結果を保持。戻った画面では先に元IDで照会し、not-found 後も同じ操作を同じIDで再送 | app-flows の画面往復、workspace A→B→A、別ユーザー、同ID照会/再送。review-gaps:12 の別backend/owner/workspace、古いsettle、reset。dashboard の結果不明・重複実行防止仕様。文書再読み込みを越える永続化は今回の画面往復要件外 |
| M2: stack がないだけの非null ErrorEvent.error を RO と分類 | `preview/tests/page-errors.ts:57,156,265`。実イベントの error===null を独立記録し明示trueを要求 | 実 ErrorEvent に null、stackなしobject、string、Error を渡す回帰。page-errors.spec。verification-stability の既承認条件 |
| M3: 同じ window error が複数pageerrorに対応し、Chromiumも許容 | `preview/tests/page-errors.ts:110,174`。50ms以内の対を消費する厳密な1対1対応、RO pageerror は WebKit だけ | 重複・時間窓・Chromium/Firefox負例。非有限座標の既存1対1条件も同じ厳密対応に統一。文言、stack、filename/行列、Overlay、50ms、記録/注記/集計を維持し、許容範囲は拡大していない |

削除後も閲覧権限がある対象の通知は、既存仕様どおり「削除済み」導線を保つ。一律に削除通知を消す変更ではない。削除前restricted、現在の顧客/契約権限を引き続き照合する。

元の独立レビューでの修正前再現は `/tmp/pages-review-notification-final.log`、`/tmp/pages-review-unknown.log`、`/tmp/pages-review-probes.log`。今回の担当は引き継いだ差分を破棄して旧SHAを再実行していない。旧probeは `pages-review-probes.spec.ts` に回帰条件へ更新して保持し、今回の成功結果は下記 final2 に含む。

## 横断検品の追加と追加修正

- `pages-app-flows.spec.ts` の各群を WebKit 対象にし、一覧復元・分析導線の mobile skip を除去した。Chromium desktop/Pixel 7、WebKit desktop/iPhone 15 の4 projectで実行した。実機Safariと同義ではない。
- `pages-app-review-gaps.spec.ts:105,130` で最初のAの遅延更新と再認証継続を A→B→A 後に解放。古い結果の通知を出さず、古い再認証から新しい更新を開始しないことを確認した。
- 同ファイル:62 で Administration の実行済み一括更新の応答だけを欠落させ、unknown保持・照会・フォーカス・再送なしを確認。:88 の再認証復帰は修正前に全4 projectで失敗し、bodyへフォーカスが落ちる追加不具合を検出した。`registry/pages/administration/member-management.tsx:503,1163` と `administration-parts.tsx` で権限再確認/更新完了後にシートの操作へ戻し、ユーザーが別の場所へ移したフォーカスを奪わない。最終修正後は4/4成功。
- `pages-workflows-import.spec.ts:22,37` で verified restriction の status通知・結果の可読性・retry非表示と、実際のretry応答消失後に権限が変わり元操作のjobを照会できないlost・見出しfocusを検査。前者は Reference adapter が生成しない組合せのため `pages-import-restriction-client.tsx` で公開Registry境界を検査。後者は本物のserviceと権限変更を使用した。
- Administration/Workflows の対象SSR/hydrationと既存通知service、Dashboard unknownの既存経路も補足実行した。担当仕様の未検品経路を単に対象外とはしていない。

## 実行環境と再現手順

macOS 26.6.2 (25G83)、指定Node LTS v26.13.1（`/tmp/pages-fixes-node/node-v26.13.1-darwin-arm64/bin`、取得/SHA-256照合済みの引継ぎ環境）、Playwright 1.65.1、Chromium 159.0.8154.6、WebKit 27.2、workers=3。専用ポート5608〜5617、既存server再利用なし。電源は Battery Power、開始73%、終了69%。限定検品として実施し `caffeinate -i` を使用した。正式 `scripts/verify/full-pair.sh` の AC接続・排他ロック・2回全件・clean/same HEAD条件を確認したが、この工程では実行していない。

最終の主要限定検品（port5616）:

```sh
export PATH=/tmp/pages-fixes-node/node-v26.13.1-darwin-arm64/bin:$PATH
PREVIEW_TEST_PORT=5616 caffeinate -i npx playwright test -c preview/playwright.config.ts \
  page-errors.spec.ts pages-app-shell.spec.ts pages-app-flows.spec.ts \
  pages-app-review-gaps.spec.ts pages-review-probes.spec.ts overlay-opening-order.spec.ts \
  --workers=3 --output=/tmp/pages-fixes-final2-results
```

補足（port5617）:

```sh
PREVIEW_TEST_PORT=5617 caffeinate -i npx playwright test -c preview/playwright.config.ts \
  pages-dashboard-operational.spec.ts pages-administration-members.spec.ts \
  pages-workflows-import.spec.ts pages-administration-ssr.spec.ts \
  pages-workflows-ssr.spec.ts pages-foundation-service.spec.ts \
  --grep 'new applications|rejection whose|requires re-authentication|verified restriction|applied retry|SSR|notifications' \
  --workers=3 --output=/tmp/pages-fixes-supplement-results
```

## 実測（失敗・skipを含む）

ログはすべて `/tmp/pages-fixes-<名前>.log`。成功した試行だけへ書き換えていない。

| 名前 | passed / failed / skipped | 判定・観測 |
| --- | --- | --- |
| limited-1 | 90 / 0 / 24 | 引継ぎ直後の限定範囲。RO93、未説明/consoleProduct0 |
| gaps-1 | 32 / 6 / 0 | 再認証focus4件とmobileのA→B→A試験操作2件。後者はBのシートがsidebarを遮るため、外部workspace変更用の検品controlへ修正 |
| focus-probe | 0 / 1 / 0 | bodyへ落ちる追加不具合を確認 |
| gaps-2 | 21 / 3 / 0 | focusの最初の修正が不十分。consoleEnvironment8 |
| focus-2 / focus-trace | 0 / 4 / 0、0 / 1 / 0 | 2回目の修正も不十分。権限再確認中に検索欄へ移ってしまうことを特定 |
| focus-3 | 4 / 0 / 0 | 最終修正後4 project成功、エラー集計0 |
| final | 116 / 22 / 22 | **失敗**。非有限座標pairingの一時的な実装不整合1件を修正。残りは長時間sleepを跨ぐtimeout/context破棄等。1.1時間経過、consoleProduct39、RO80、pointer再試行11/到達2。pmset証拠 `/tmp/pages-fixes-sleep-evidence.log`。この試行を合格扱いにしない |
| final2 | **142 / 0 / 22** | 最終主要範囲、2.1分。RO98、consoleProduct/未説明/environment/consoleEnvironmentすべて0。pointer再試行0 |
| supplement | **39 / 0 / 7** | 補足範囲、24秒。RO/consoleProduct/未説明/environment0。consoleEnvironment24（ChromiumのSSRページ3種類×desktop/mobileで既存分類のVite WebSocket local-network-block/sendエラー各4件）。隠蔽せず記録し、製品例外は0 |

最終2試行ともHMR更新/再読み込み/依存再最適化、V8/SIGABRT/接続拒否/port競合は0。自動retryは追加していない。final2の22skipはpage-errors群の既存desktop限定方針（分類単体とブラウザrecorder検査）のmobile対象外、supplementの7skipは既存foundation serviceのmobile対象外。WebKitは既定どおり@webkit対象のみで、未選択テストを成功数に含めない。型検査は途中に未使用引数・union未絞込み・fixture必須progress不足を検出して修正、最終 `typecheck-final2.log` は成功。`git diff --check` 成功。

目視証拠は final2-results 内の `notifications-revoked.png` と `approval-unknown-return.png`（各4 project）。通知内容を伏せた表示と、戻った申込の状態確認導線を確認した。撮影範囲の文字・配置に異常は見られないが、全20 Pages・全スクロール範囲の再目視ではない。旧SHAの60枚＋AppShell4枚の既存証拠を現候補の目視完了とは扱わない。

## 次工程に残ること

1. このコミットに対する独立再レビューと、そこで必要となる修正。
2. 最新mainを再確認した最終候補で、AC接続・指定LTS・排他条件の正式full-pair（7段階×2回）。今回の限定181成功で全件完了としない。
3. 最終候補の20 Pages横断目視、1280/1440/モバイル（320幅を含む）、状態・ブランド・フォーカス/読み上げ等のPhase 4最終確認。現在の部分的な4project画像と過去SHAの結果を分離する。
4. 上記証拠・引継ぎ資料の最終更新、最終PR作成。push/PR/main統合は今回未実施。マージにはオーナー承認が必要。

実機VoiceOver/NVDA、IME/パスワードマネージャー、実表計算ソフト、実機iOS Safari、Next App Router、Windows/Linuxフォントは既存担当資料で別環境・導入時確認としている範囲であり、今回のPlaywright検品で代替済みとはしない。500件上限や日時/CSV等、既存integration-reviewの継続課題は解消したと主張しない。
