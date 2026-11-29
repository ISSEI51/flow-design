# Dashboard（Pages）

Pages の Dashboard のグループ（担当 01）の資料。Strategic Dashboard と Operational Dashboard の 2 種類の Reference Pages を持つ。

- 状態：実装済み（2026-11-29）。Integration Review（08）の前。Reference Application への接続は 08 が行う
- ブランチ：`feat/pages-dashboard`。基点は `main` の `82545a4`（共通の基盤の統合。PR #6）
- 共通の契約：[reference-contract.md](reference-contract.md)、全体：[overview.md](overview.md)

| Page | 資料 | Registry | 個別のプレビュー | route の ID |
| --- | --- | --- | --- | --- |
| Strategic Dashboard | [strategic-dashboard.md](strategic-dashboard.md) | `registry/pages/dashboard/strategic-dashboard.tsx` | `#/pages-strategic-dashboard` | `dashboard.strategic` |
| Operational Dashboard | [operational-dashboard.md](operational-dashboard.md) | `registry/pages/dashboard/operational-dashboard.tsx` | `#/pages-operational-dashboard` | `dashboard.operational` |

## ファイル

| 種類 | ファイル |
| --- | --- |
| Registry の Page | `registry/pages/dashboard/strategic-dashboard.tsx`、`operational-dashboard.tsx`、`dashboard-parts.tsx`（2 つの Page が共有する部品：領域のデータの型、移動先の型、推移の折れ線、日ごとの件数の棒、内訳の横棒） |
| 個別のプレビュー | `preview/src/reference/pages/dashboard/strategic-preview.tsx`、`operational-preview.tsx`、`dashboard-preview-shared.ts`（表示の変換）、`catalog.ts` |
| 検品 | `preview/tests/pages-dashboard-strategic.spec.ts`、`pages-dashboard-operational.spec.ts`、`pages-dashboard-ssr.spec.ts` |
| SSR の検品の画面 | `preview/src/ssr/pages-dashboard-fixture.tsx`、`pages-dashboard-client.tsx` |
| 図 | `scripts/diagrams/gen_pages_dashboard.py` → `docs/diagrams/pages-dashboard-flow`、`pages-dashboard-connections`（`.drawio`、ライト、ダークの SVG） |

## 画面の間の移動

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-dashboard-connections-dark.svg">
  <img alt="Dashboard の 2 つの Page と、ほかの画面の間の移動。ログインの後の既定の画面（Sidebar）から Strategic Dashboard へ、ジョブの通知から Operational Dashboard（jobId）へ移る。Strategic Dashboard からは、Analysis Overview、Comparison Report、Drill-down Detail（指標、期間、条件、区分、source）、Data List（契約中、地域、プラン）へ移る。移動の前に位置と選択を記録する。Operational Dashboard からは、Import（jobId：取り込みの結果）と Record Detail（customerId：申込の顧客）へ移る。2 つの Page の間は、Integration Review が Sidebar で接続する。ほかの担当の Page は、個別のプレビューでは検証用の表示になる。" src="../../diagrams/pages-dashboard-connections-light.svg">
</picture>

- ほかの担当の Page は import しない。個別のプレビューでは、移動先は `UnconnectedDestination`（検証用の表示）になる。Reference Application（08）が接続する。
- 2 つの Page の間の移動は、Sidebar（08 の App Shell）で行う。Page の中に、もう一方の Page へのリンクは置いていない（経営の判断と業務の対応は、利用者と目的が異なるため）。
- Getting Started の Checklist は、この担当では配置しない（Orchestrator の決定 2026-11-29。06 が部品を作り、08 が Reference Application の最初の画面の上部に配置する）。

## 共通の部品の扱い

Data Analysis の検証画面（`preview/src/pages/data-analysis/`）には、事業の状況（`business-dashboard.tsx`）と処理の監視（`operations-dashboard.tsx`）の例がある。Registry の Page は `preview/` を import できないため、次のように扱った。

| 部品 | 扱い |
| --- | --- |
| 指標、比較、目標、領域、期間と比較の選択、Drill-down のリンク、位置の復元、ジョブの状態、サービスの状態、確認の Dialog | Registry の Patterns をそのまま使う（同じ機能を Page に作らない） |
| 推移の折れ線、内訳の横棒、数値の表を開く要素（検証画面の `analysis-parts.tsx` の `MrrTrendChart`、`BreakdownBars`、`ChartDetails`） | 同じ規則（途中の区間は点線、欠損を 0 にしない、選択とリンクを別の要素にする）で、製品のデータの型に依存しない形にして `dashboard-parts.tsx` に置いた。検証画面の部品は、予測の系列と固定の基準日に結び付いており、Registry に移せない |
| 検証画面のコード | 変更していない（Patterns の学習用の画面として維持する） |

Analytics（03）も、推移と内訳のグラフを持つ可能性がある。グループの間で同じ部品を共有するかは、Integration Review（08）で判断する（並行の開発の間は、ほかのグループのファイルを import しない規則のため）。

## 確定した仕様への対応

| 仕様（指示書と確定した仕様） | 対応 | 確かめる検品 |
| --- | --- | --- |
| KPI、グラフ、比較値、明細を同じ業務データから求める。固定の数値を置かない | すべて `analytics.*` の応答から表示。検品は `control.data()` から計算し直して照合する | strategic「shows KPIs computed from the shared data」 |
| 主要な指標は 3〜5 個。中心の指標を 48px、ほかを 28px | MRR を `hero`、4 個を `secondary` | 同上 |
| 期間と比較の変更、指標の切り替え | `useAnalysisQuery`、URL の条件。推移と内訳の指標を選べる | strategic「changing the period」 |
| 過去との比較と、目標の達成を別に示す。時点の指標の目標を日数の経過と比べない | `ComparisonValue` と `MetricTarget` を別の行。MRR の目標に `elapsed` を渡さない | strategic「targets」 |
| 目標 0 と欠損を区別する | 0 は目標 0、欠損は「目標が設定されていません」、使わない指標は表示しない | strategic「targets」 |
| 公平でない比較の増減率を示さない。確定した暦月どうしの calendar 方式は維持 | `comparisonRange` の `fair` のまま。先月と前月は比較を示す | strategic「changing the period」 |
| MRR の純増の内訳：期首 + 増減 = 期末。プランの内訳も一致 | 全体とプランごとの `analytics.bridge`。Page が照合し、一致しない場合は示す | strategic「MRR bridge」 |
| 解約した企業と、解約した契約を区別する | 解約率（企業）の明細は `churned-customers` | strategic「drill-down」 |
| Drill-down は実際に集計した期間と条件を渡す | 応答の `meta` から移動先を作る。戻ると位置とフォーカスを復元する | strategic「drill-down」 |
| 全体の KPI を保つ Cross-filtering を標準にし、連動させる領域は明示する | 主要な指標には適用しない。適用した領域に注記と解除 | strategic「cross-filtering」 |
| 注意事項は実際の判断の対象だけ。なければ省略 | 解約率の上限の超過、MRR の減少だけ。対象がなければ領域を置かない | 個別のプレビューで確かめた（下の「スクリーンショット」） |
| 集計の時点と、古いデータの区別 | 「10:00 時点の集計」。データの変更と時間で更新。再取得の失敗は前の結果と warning | strategic「a failed refresh」「aggregation time」 |
| 異常 → 状況 → 進捗 → 処理対象 → 詳細。重大な障害と結果不明を優先 | 対応が必要な事項を先頭に、重大を先に並べる | operational「puts issues first」 |
| 実績件数と、処理中・待機中・要確認のジョブの件数を区別する | 「システムの処理」として別に示す | operational「puts issues first」 |
| 目標、実際の進捗、業務時間の経過を分ける。比例を仮定する場合は明記 | 3 つを別の文。目安に「仮定であり、目標ではありません」 | operational「puts issues first」 |
| 部分的な障害で、関係のない業務を維持 | 障害の機能の領域だけに示す | operational「a partial outage」 |
| 未確認の接続を正常としない | 確認するまで「分かりません」。切断は重大な事項 | operational「an unconfirmed connection」 |
| キャンセルの要求 ≠ 停止、結果不明 ≠ 失敗 | `cancel-requested`、結果不明は照会だけ | operational「an unknown job」「new jobs are held」 |
| 新着を保留し、閲覧の位置、フォーカス、操作の対象を保つ | 件数のボタン。押したときに加える。行の値はその場で更新 | operational「new applications are held」 |
| 保存の結果が不明：照会するまで再実行しない | `operationId` を保持し、`operations.status` で照会 | operational「new applications are held」 |
| スコープの変更（A → B → A）で古い応答を表示しない | 取得したデータのスコープに認可の版。保留と解放で検品 | strategic「A → B → A」、operational「A → B → A」 |
| 権限がない場合に保護された値を表示しない。操作は実行の直前に確かめる | `resolveContentAccess`、`decideAccess(access.latest())`、`RestrictedAction` | strategic「without the analytics permission」、operational「a viewer cannot process」 |
| モバイルでは対応事項と進捗を最優先。横のスクロールなし | DOM の順。320px で検品 | 両方の「fits the width」 |
| SSR と Hydration | 固定の props で描画。接続の未確認を正常としない | ssr |
| 時間別の集計を提供しない | `allowedGranularities: referenceGranularities` | strategic の集計の単位の選択（時間別がない） |

## 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| Page に渡すもの | 領域ごとの取得の状態と、表示の形のデータ（文、形式）と、コールバック。取得の hook はプレビュー（製品）が持つ | reference-contract.md 12 章。製品の API の形は製品ごとに異なる |
| 主要な指標の比較の理由の文 | 全文は比較の選択の下に 1 回だけ示し、指標ごとには短い理由（「今日は集計の途中のため」） | 同じ長い文を 5 回繰り返すと、数値が読みにくい。判定（`fair`）は Registry のまま変えていない |
| 「今月」の比較 | 既定の期間は「今月」、比較は「前月」。今日は集計の途中のため、増減率を示さない | 模擬の集計は日付の単位で、今日の途中までの値を比較期間の同じ時刻と比べられない（`elapsed-time` の比較期間を求められない） |
| 目標を示す期間 | 期間が暦の月の場合だけ。地域とプランで絞っている間は示さない | 目標の記録は月ごとで、組織の全体の目標である |
| 目標を使わない指標 | 直近 12 か月に設定が 1 件もない指標は、目標の表示を置かない | 九州支店のように、MRR の目標を使わない組織に「目標が設定されていません」を常に示さない |
| 業務データの変更での更新 | 条件のキーを変えずに `reload` する | 条件の変更として扱うと、再取得の失敗で前の結果を消してしまう（同じ条件の再取得の失敗は、前の結果を残す） |
| 確認が必要な事項の位置 | 内訳の後（先頭に移さない） | この例の事項（解約率の上限の超過、MRR の減少）は、主要な指標と内訳を読んだ後に判断する事項で、即時の対応を求める重大な事項ではない |
| 申込の処理を Operational Dashboard に置く | 承認と却下を、処理の対象の一覧に置く | 申込の画面は 20 種類にない（reference-contract.md 18 章）。一覧だけでは、処理の対象に取りかかれない |
| 却下だけを確認する | 却下は Alert Dialog で確かめ、承認は確かめない | 却下は取り消せない業務の判断。承認の誤りは、契約の登録の前に業務で修正できる（模擬のサービスでも取り消せないため、製品は取り消しの手段を持つことを推奨する） |
| 接続の確認の再試行 | 1 回の失敗で切断として示す（`maxAttempts: 1`） | 監視の画面で、切断を数十秒遅れて示さない。接続の変化の知らせと「再接続を試す」で確かめ直す |
| 日ごとの件数の棒の動き | 動きを付けない | 更新のたびに棒が伸び直すと、値の変化と区別できない |
| 2 つの Page の間のリンク | 置かない | 08 の Sidebar で移る。Page の中に置くと、目的の異なる画面への寄り道を増やす |

## 検品

```sh
npx playwright test -c preview/playwright.config.ts tests/pages-dashboard   # このグループだけ（PREVIEW_TEST_PORT=5481、3 ワーカー）
```

| ファイル | 件数（project ごと） | 内容 |
| --- | --- | --- |
| `pages-dashboard-strategic.spec.ts` | 11 | 共通のデータとの一致、期間の変更と URL、目標（時点、0、欠損、使わない）、MRR の増減の照合、Drill-down の条件と戻ったときのフォーカス、Cross-filtering、再取得の失敗、A → B → A と集計の時刻、権限がない場合、320px、スクリーンショット |
| `pages-dashboard-operational.spec.ts` | 10 | 対応が必要な事項の順、業務とジョブの件数の区別、目標と経過と仮定、接続の未確認と切断、部分的な障害、結果が不明のジョブの照会、新しい処理の保留とキャンセルの要求、新しい申込の保留とフォーカス、承認と結果不明の照会と却下の確認、閲覧者、A → B → A と jobId、320px、スクリーンショット |
| `pages-dashboard-ssr.spec.ts` | 2 | サーバーでの描画（window なし、決定的）、Hydration の不一致なし |

すべての検品は `@webkit` を付け、Chromium（desktop、mobile）と WebKit（webkit、webkit-mobile）で実行する。2026-11-29 の実行の結果（このグループだけ、4 project）：92 件成功、失敗 0、skip 0。

### スクリーンショット

検品の `screenshots` が `preview/screenshots/<project>/pages-dashboard-*.png` に保存する（Git の管理外）。Desktop 1440 と 1280（Chromium、WebKit）、Mobile（Pixel 7、iPhone 15）、320px（Chromium）、絞り込んだ状態、切断と機能の障害の状態。目視で確かめ、次を直した：指標ごとに同じ長い比較の理由を繰り返していた、比較の選択の説明が条件の並びを崩していた、比較の値の表記が指標と異なっていた（「7820.4万円」）、結果が不明のジョブに「成功 212件」と示していた、更新のたびに棒が伸び直していた、機能の状態を取得できないときに対応が必要な事項の全体を隠していた。

## 未解決の事項

| 事項 | 状況 |
| --- | --- |
| Reference Application での接続（Sidebar、通知からの移動、ほかの担当の画面） | Integration Review（08） |
| Analytics（03）とのグラフの部品の共有 | 08 で判断する（上の「共通の部品の扱い」） |
| 実機、スクリーンリーダー、実際の IME | 未検証（公開前） |
| 申込の処理の取り消し | 模擬のサービスにない。製品の責務として記録した |

## 独立レビューの記録

（この節は、独立レビューの後に記録する）
