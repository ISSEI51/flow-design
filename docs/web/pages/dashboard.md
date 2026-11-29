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
| 期間と比較の変更、指標の切り替え | `useAnalysisQuery`、URL の条件。推移と内訳の指標を選べる | strategic「changing the period」「switching the metric」 |
| 過去との比較と、目標の達成を別に示す。時点の指標の目標を日数の経過と比べない | `ComparisonValue` と `MetricTarget` を別の行。MRR の目標に `elapsed` を渡さない | strategic「targets」 |
| 目標 0 と欠損を区別する | 0 は目標 0、欠損は「目標が設定されていません」、使わない指標は表示しない | strategic「targets」 |
| 公平でない比較の増減率を示さない。確定した暦月どうしの calendar 方式は維持 | `comparisonRange` の `fair` のまま。先月と前月は比較を示す | strategic「changing the period」 |
| MRR の純増の内訳：期首 + 増減 = 期末。プランの内訳も一致 | 全体とプランごとの `analytics.bridge`。Page が照合し、一致しない場合は示す | strategic「MRR bridge」 |
| 解約した企業と、解約した契約を区別する | 解約率（企業）の明細は `churned-customers` | strategic「drill-down」 |
| Drill-down は実際に集計した期間と条件を渡す | 応答の `meta` から移動先を作る。戻ると位置とフォーカスを復元する | strategic「drill-down」 |
| 全体の KPI を保つ Cross-filtering を標準にし、連動させる領域は明示する | 主要な指標には適用しない。適用した領域に注記と解除 | strategic「cross-filtering」 |
| 注意事項は実際の判断の対象だけ。なければ省略 | 解約率の上限の超過、MRR の減少だけ。対象がなければ領域を置かない | strategic「switching the metric … attention appears only for real decisions」 |
| 集計の時点と、古いデータの区別 | 「10:00 時点の集計」。データの変更で同じ条件のまま取得し直す。再取得の間は表示中の結果の条件を示す。再取得の失敗は前の結果と warning | strategic「a failed refresh」「while refetching」「aggregation time」、operational「a daily target of 0 … a failed refresh」 |
| 異常 → 状況 → 進捗 → 処理対象 → 詳細。重大な障害と結果不明を優先 | 対応が必要な事項を先頭に、重大を先に並べる | operational「puts issues first」 |
| 実績件数と、処理中・待機中・要確認のジョブの件数を区別する | 「システムの処理」として別に示す | operational「puts issues first」 |
| 目標、実際の進捗、業務時間の経過を分ける。比例を仮定する場合は明記 | 3 つを別の文。目安に「仮定であり、目標ではありません」 | operational「puts issues first」 |
| 部分的な障害で、関係のない業務を維持 | 障害の機能の領域だけに示す | operational「a partial outage」 |
| 未確認の接続を正常としない | 確認するまで「分かりません」。確認するまで変更の操作を止める。切断は重大な事項。システムの処理の状況を取得できない間も「ありません」と示さない | operational「an unconfirmed connection」「while the connection is not confirmed」「when the job list cannot be fetched」 |
| キャンセルの要求 ≠ 停止、結果不明 ≠ 失敗 | `cancel-requested`、結果不明は照会だけ | operational「an unknown job」「new jobs are held」 |
| 新着を保留し、閲覧の位置、フォーカス、操作の対象を保つ | 「新着 N 件を表示」。押したときに加える。行の値はその場で更新。保留中の処理も対応が必要な事項に含める | operational「new applications are held」「a held new job」 |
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
| 比較できない理由の示し方 | すべての指標が同じ理由で比較できない場合は、主要な指標の領域に 1 回だけ示し、指標には比較の値だけを示す | 同じ文を 5 回並べない（独立レビュー B の M1）。判定（`fair`）は Registry のまま |
| 目標を使わない指標 | 直近 12 か月に設定が 1 件もない指標は、目標の表示を置かない | 九州支店のように、MRR の目標を使わない組織に「目標が設定されていません」を常に示さない |
| 業務データの変更での更新 | 条件のキーを変えずに `reload` する（両方の Page）。Strategic Dashboard の集計の文脈は、日付が変わったときだけ取得し直す | 条件の変更として扱うと、再取得の失敗で前の結果を消してしまう。集計済みの時刻を条件のキーに入れ直すと、Cross-filtering の選択も外れる（独立レビュー A の M1、M2） |
| 確認が必要な事項の位置 | 内訳の後（先頭に移さない） | この例の事項（解約率の上限の超過、MRR の減少）は、主要な指標と内訳を読んだ後に判断する事項で、即時の対応を求める重大な事項ではない |
| 接続を確認できない間の操作 | 承認、却下、状態の確認、キャンセルを止め、理由を 1 回だけ示す | 確認していない接続で送ると、結果が不明になりやすい（system-states.md。独立レビュー B の H1） |
| フォーカスの保持 | 押したボタンが消えたら、同じ項目の結果の文へ移す（`useFocusKeeper`）。処理中は `loading` | 申込を 1 件ずつ処理するたびに、位置を失わない（独立レビュー B の H4） |
| Operational Dashboard の文言 | 領域の題名と処理の対象の名前を `labels` で替えられる（既定は申込の例） | Page の本体を書き換えずに、ほかの業務に使えるようにする（独立レビュー C の M2）。汎用のエンジンにはしない |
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
| `pages-dashboard-strategic.spec.ts` | 15 | 共通のデータ・サービスの値との一致（MRR、契約企業数、解約率、粗利率、売上）、時間別がないこと、期間の変更と URL、目標（時点、0、欠損、使わない）、MRR の増減の照合（プランごとの期末をデータから計算）、Drill-down の条件と戻ったときのフォーカス、Cross-filtering（説明、名前、往復の後の復元、Chip の解除とフォーカス）、比較の変更（前年同期の増減をデータから計算、比較しない）と集計の単位（ほかの領域を取得し直さず選択を保つ）、解約率を企業の単位でデータから計算、推移の値をデータと照合、指標の切り替えと確認が必要な事項、再取得の失敗、再取得の間の条件の表示と Drill-down、A → B → A（途中の状態を含む）と集計の時刻、権限がない場合、320px、スクリーンショット |
| `pages-dashboard-operational.spec.ts` | 17 | 対応が必要な事項の順、業務とジョブの件数の区別、目標と経過と仮定、接続の未確認と切断、確認できない間の操作の停止、システムの処理の状況を取得できない場合、部分的な障害、結果が不明のジョブの状態の確認（自動の更新を止めて確かめる）、保留中の新着の処理が結果不明になった場合、新しい処理の保留とキャンセルの要求、新しい申込の保留とフォーカスとスクロール、承認と結果へのフォーカス、結果不明の照会、却下の確認と結果へのフォーカス、届かなかった却下の確認と再度の却下、最後の事項の解消の後のフォーカス、目標 0 と未設定と再取得の失敗、閲覧者、A → B → A（途中の状態を含む）と jobId、新着の処理で表示中の項目の位置が動かないこと、320px、スクリーンショット |
| `pages-dashboard-ssr.spec.ts` | 2 | サーバーでの描画（window なし、決定的）、Hydration の不一致なし（Strategic の読み込み中と取得済み、Operational の読み込み中と取得済み） |

すべての検品は `@webkit` を付け、Chromium（desktop、mobile）と WebKit（webkit、webkit-mobile）で実行する。独立レビューの 2 回目の対処の後の実行の結果（このグループだけ、4 project）：136 件成功、失敗 0、skip 0。Select の選択肢は、キーボードで選ぶ（WebKit の座標が NaN のポインターのイベントで選択肢の一覧が閉じ、検品が不安定になったため。独立レビュー C の 2 回目の M5）。WebKit では、既知の環境の事象（座標が NaN のポインターのイベント。page-errors.ts の environment）が記録されることがある（検品の失敗にしない区分）。

### スクリーンショット

検品の `screenshots` が `preview/screenshots/<project>/pages-dashboard-*.png` に保存する（Git の管理外）。Desktop 1440 と 1280（Chromium、WebKit）、Mobile（Pixel 7、iPhone 15）、320px（Chromium）、絞り込んだ状態、部分的な障害の状態、切断の状態。撮る前に動きを減らす設定にし、すべての領域の表示が終わるのを待つ（グラフの描画の途中を撮らない。独立レビュー B の H5）。目視で確かめ、次を直した：指標ごとに同じ長い比較の理由を繰り返していた、比較の選択の説明が条件の並びを崩していた、比較の値の表記が指標と異なっていた（「7820.4万円」）、結果が不明のジョブに「成功 212件」と示していた、更新のたびに棒が伸び直していた、機能の状態を取得できないときに対応が必要な事項の全体を隠していた。

## 未解決の事項

| 事項 | 状況 |
| --- | --- |
| Reference Application での接続（Sidebar、通知からの移動、ほかの担当の画面） | Integration Review（08） |
| Analytics（03）とのグラフの部品の共有 | 08 で判断する（上の「共通の部品の扱い」） |
| 実機、スクリーンリーダー、実際の IME | 未検証（公開前） |
| 申込の処理の取り消し | 模擬のサービスにない。製品の責務として記録した |
| 申込の一覧の取得の上限（500 件） | 状態で絞らずに取得し、表示中の行の処理済みをその場で示すため。500 件を超える組織では、新しい申込が欠ける。先頭の 500 件がすべて処理済みの場合は、処理を待っている申込があっても「ありません」と示す。製品は、処理を待っている申込と、表示中の申込の状態を分けて取得する（独立レビュー A の L2。未対処。模擬のデータは 100 件未満） |
| 画面を離れて戻ったときの、結果が不明の処理 | 画面のメモリにだけ持つため、離れると照会の手段が消える。サーバーの版の照合で二重の処理は防がれる。ただし、自分の処理が先に適用されていた場合も、2 回目の送信は「ほかの利用者が先に変更しました」と示す。製品は、要求の ID をサーバーかブラウザの記録に持つ（独立レビュー A の L7。未対処） |
| 共通の Pattern の比較の理由の文 | `comparisonRange` の理由「（集計済みの時刻を渡すと、同じ経過時間で比べられます）」は、製品の開発者向けの表現で、比較の選択の下にそのまま表示される（Registry の `analysis-period.ts`。担当の外のため変更していない。Orchestrator へ報告する。独立レビュー B の 2 回目の M7） |
| 時点の指標の、今日を含む期間の比較 | 今月の MRR と契約企業数も、今日は集計の途中のため比較しない（Registry の判定のまま）。時刻で比べる方式（`elapsed-time`）は、日の単位の模擬の集計では求められない（独立レビュー B の 2 回目の M7。判断の事項として記録） |
| 内訳の行ごとの明細のリンク | 行の数だけリンクが並ぶ（8 個）。区分ごとの明細へ直接移れるため残した（独立レビュー B の 2 回目の L3） |
| 接続を確認できない間のキャンセル | Registry の `JobStatusItem` のキャンセルは無効にできないため、置かない（状態の確認は無効にして残す）。理由はページに 1 回示す（独立レビュー B の 2 回目の L9） |
| フォーカスの保持が利用者のフォーカスを取り戻す可能性 | 利用者が何もない場所を押してから、記録を捨てるまで（次の描画のフレーム）の間に再描画が起きた場合だけ。通常のクリックでは起きない（独立レビュー A の 2 回目の L6。未対処） |
| 「確認が必要」の件数と一覧の状態 | 件数はサーバーの状態、一覧は `displayJobState`（進捗と件数が矛盾する成功を「結果を確認できません」にする）で、まれに一致しない（独立レビュー A の L3 の一部。未対処） |

## 独立レビューの記録

実装に関与していないレビュー担当（サブエージェント）に、差分と指示書・仕様の場所だけを渡し、3 つの観点で確かめた。

### 1 回目（対象：`82545a4..5a20551`）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A：安全性と状態管理 | 0 | 1 | 5 | 7 |
| B：UI/UX とアクセシビリティ | 0 | 5 | 9 | 5 |
| C：Registry と品質 | 0 | 3 | 7 | 6 |

High（重複を含む 9 件。すべて対処した）：

| ID | 指摘 | 対処 |
| --- | --- | --- |
| A-H1、B-H2、C-H1、C-H2 | システムの処理の状況を取得できない場合と、保留中の新着の処理が失敗・結果不明になった場合に「対応が必要な事項はありません」と示す | 取得の失敗と再取得の失敗の間は「分かりません」と warning。保留中の処理（`jobs.data.held`）も事項の判定に含め、「一覧に加えて確かめる」を置く。検品を追加 |
| B-H1 | 接続を確認していない間（unknown、connecting）も、承認、却下、キャンセルを送れる | 接続を確認できるまで、変更の操作を止め、理由を 1 回示す。プレビューの側も、送る直前に確かめる。検品を追加 |
| B-H3 | 内訳の選択のボタンの `aria-label` が、値を読み上げから消している | 見えている名前と値をボタンの名前にし、操作の説明は見える文を `aria-describedby` で関連付ける |
| B-H4 | 押したボタンが無効になるか消えると、フォーカスを失う | 処理中は `loading`（Focusable Disabled）。結果の文へフォーカスを移す（`useFocusKeeper`）。Chip の解除の後は選択元の行へ戻す。検品を追加 |
| B-H5 | スクリーンショットに、グラフの描画の途中が写っている | 撮る前に動きを減らす設定と、領域の表示の完了を待つ。推移の行のデータを memo にする。撮り直して目視で確かめた |
| C-H3 | 結果が不明のジョブの検品が、自動の更新と競合する（WebKit で失敗） | 自動の更新を止めてからサーバーの状態を変え、状態の確認で分かることを確かめる |

Medium と Low の対処：

| ID | 対処 |
| --- | --- |
| A-M1、A-M2 | 知らせと集計済みの時刻を条件のキーに入れず、同じ条件のまま `reload` する（Operational、Strategic）。Strategic の集計の文脈は日付の変化だけで取得し直す |
| A-M3 | 認可の取得に失敗した場合に、理由と「もう一度確認」を示す（両方） |
| A-M4 | 競合と処理済みの場合に、一覧を取得し直し、「ほかの利用者が先に変更しました」と示す |
| A-M5 | この画面で送った処理の結果不明を、対応が必要な事項（重大）にも示す。検品を追加 |
| A-L1 | `operationId` を、申込、決定、版の組ごとにする |
| A-L3 | キャンセルの確定した失敗と結果不明を分ける。要求している間はキャンセルを置かない。要求を受け付けたら `cancel-requested` として示す。件数との不一致は未対処（上の表） |
| A-L4 | 一覧の上位にない指定の処理を `jobs.get` で確かめ、保留中なら一覧に加える |
| A-L5 | B-H1 と同じ |
| A-L6 | 共有の関数に注意を書いた（Dashboard では担当者の条件を使わない） |
| A-L2、A-L7 | 未対処（上の「未解決の事項」） |
| B-M1 | 比較できない理由を領域に 1 回だけ示す |
| B-M2 | プランごとの増減の表を、すべて正確な値で示す |
| B-M3 | 選ぶ前の説明と、Chip（「選択中のプラン：スタンダードの条件を解除」） |
| B-M4 | リンクの名前に対象を含める（「ライトの明細を見る」「解約した企業を確かめる」。取り込みの結果のリンクは `aria-label` で処理の名前を含める） |
| B-M5 | 結果が不明の操作を「状態を確認」にそろえた（button.md） |
| B-M6、C-L1 | 事項の一覧の操作も、接続で止める |
| B-M7 | 「新着 N 件を表示」、行の高さの確保、件数の読み上げ（Notifications と同じ） |
| B-M8 | 更新の時刻を読み上げの領域から外し、結果をページの 1 つの読み上げの領域に集めた。結果不明と失敗の `role="alert"` は、共通の基盤の判断（reference-contract.md 16 章）と同じ |
| B-M9 | 領域の題名を「今日の状況」「システムの処理の状況」にした |
| B-L1 | 部分的な障害と切断のスクリーンショットを分けた |
| B-L2、C-L5 | 組織の設定を閲覧できる場合は、業務時間の範囲を示す |
| B-L3 | 英字と仮名の間の空白をそろえた（「MRR の推移」「プラン別の MRR」） |
| B-L4 | 対応が必要な事項と一覧の両方に「状態を確認」を置くのは意図した近道（先頭で対応できるようにする）。両方とも同じ照会で、接続の状態で同じく止まる |
| B-L5 | 新着の項目へのフォーカスは、項目の最初の操作、なければ項目に移す |
| C-M1 | リンクを押した時点の Cross-filtering の選択を ref で読む。往復の検品を追加 |
| C-M2 | Operational に `labels`、Strategic の増減の内訳を省略可能にし、題名を `bridgeTitle`、移入と移出の名前を `rowLabel` から作る |
| C-M3、C-M4 | 指標の切り替え、時間別がないこと、確認が必要な事項、KPI の値（解約率、粗利率、売上）、プランごとの期末、目標 0 と未設定（Operational）、再取得の間の条件の表示と Drill-down、スクロールの位置の検品を追加。資料の対応表を実態に合わせた |
| C-M5 | Strategic の A → B → A で、古い応答を解放した後に値を表示しないことを確かめる。Operational は 2 回目で対処した |
| C-M6 | ジョブへの要求の文を、示したときの状態と組で持ち、状態が変わったら示さない |
| C-M7 | SSR の検品に、Operational の取得済みの状態を加えた |
| C-L2 | 指定の処理を、Page の中で探す |
| C-L3 | 検品で `JOB_STEP_MS` を共通の基盤から読む |
| C-L4 | Registry のコメントから模擬の人名を除いた |
| C-L6 | 次の操作の移動先に、表示している結果の比較と指標を渡す |

### 2 回目（対象：`82545a4..051250e`。1 回目の対処の確認を含む）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A：安全性と状態管理 | 0 | 1 | 4 | 6 |
| B：UI/UX とアクセシビリティ | 0 | 1 | 9 | 11 |
| C：Registry と品質 | 0 | 0 | 5 | 10 |

1 回目の対処による新たな回帰の指摘はなかった。High（2 件）はすべて対処した：

| ID | 指摘 | 対処 |
| --- | --- | --- |
| A-H1 | 却下の結果が不明になった後、照会で「届いていない」と分かっても、同じ申込を二度と却下できない（`ConfirmActionDialog` が同じ `targetKey` の不明の状態を保つ） | 却下の確認を開くたびに `targetKey` を変える（結果が不明の間は、行に却下のボタンを置かない）。検品を追加 |
| B-H1、A-M3 | 却下を確定した後、フォーカスが body に落ちる | `finalFocus` で、同じ行の結果の文へ移す。検品を追加 |

Medium と Low の対処：

| ID | 対処 |
| --- | --- |
| A-M1 | 前の権限の再確認に失敗した状態（stale）も、「権限を確認できませんでした」と「もう一度確認」を示す（両方） |
| A-M2 | 対応が必要な処理を状態で絞って別に取得し、一覧の件数の上限の外も事項に含める |
| A-M4、B-M1 | フォーカスの保持の範囲を、事項がなくなっても残る要素にした。検品を追加 |
| A-L1 | 却下の確認を開いた時点の版で送る（確認の間の変更は競合として拒否される） |
| A-L2 | キャンセルの結果が不明の間は、状態が変わるまでキャンセルを置かない |
| A-L3 | 指定された処理を確かめられなかった場合は、次に一覧を取得したときに確かめ直す |
| A-L4 | 同じ条件の再取得は「更新前」、条件を変えた再取得は「前の条件」と示す |
| A-L5 | 状態の確認の 403 を、接続の失敗と区別して示す |
| A-L6 | 未対処（上の「未解決の事項」） |
| B-M2 | 状態の確認の結果が「届いていない」場合に、知らせを示し、読み上げる |
| B-M3 | 新着を加えた後のフォーカスを、項目の名前にした |
| B-M4 | 読み上げの分担を決め、コメントと資料をそろえた（ops-live、JobStatusList、行の alert。Dialog が開いている間は行で読み上げない。状態が変わった確認の文は示さない） |
| B-M5 | 事項の中の「状態を確認」に、対象を含む名前と、止めた理由の参照を付けた |
| B-M6、C-L6 | 機能の状態の再取得の失敗の文を分け、両方の失敗を 1 つの文で示す |
| B-M7 | 未対処（Pattern の文。Orchestrator へ報告する。上の「未解決の事項」） |
| B-M8 | 処理を待っている一覧の幅の上限を、事項の一覧とそろえた（`max-w-4xl`） |
| B-M9 | 指定された処理に、見える文（「指定された処理」）と `aria-current` を付けた |
| B-L1 | 解除の Chip は、適用した内訳にだけ置く（推移には注記だけ） |
| B-L2 | 選ぶと何が起きるかの説明を、内訳の領域に 1 回だけ置き、両方の内訳のボタンから参照する |
| B-L3、B-L9 | 未対処（上の「未解決の事項」） |
| B-L4 | 確定した期間では、推移の「集計の途中」を凡例と説明から除く |
| B-L5 | 同じ移動先のリンクの名前をそろえた（「解約した企業を見る」） |
| B-L6 | 次の操作の説明から、内部の分類名を除いた |
| B-L7 | 条件の知らせを常に置いた読み上げの領域にした。内訳の不一致の文は読み上げの領域にしない |
| B-L8 | 新着の件数を、一覧ごとに読み上げる |
| B-L10 | 接続の理由をページに 1 回だけ示す |
| B-L11、C-L2、C-L9 | 重複したコメント、固定の id（`useId` にした）、資料の API の例を直した |
| C-M1 | 主要な指標、増減、内訳の取得の条件と Cross-filtering の解除の条件から、集計の単位を除いた。検品を追加 |
| C-M2 | 処理の操作を示さない利用者（hidden）にも一覧を示し、操作だけを除く |
| C-M3 | 比較の変更（前年同期、比較しない）、集計の単位、解約率（企業の単位）、推移の値の検品を追加 |
| C-M4 | Operational の A → B → A で、古い応答の解放の後に一覧を表示しないことを確かめる |
| C-M5 | Select の選択肢をキーボードで選ぶ（ポインターの位置に依存しない）。2 回連続で 4 project の検品が成功することを確かめた |
| C-L1 | 内訳の合計を照合してから「一致します」と示す |
| C-L3 | 増減の求め方の説明を `bridgeDescription`、日ごとの件数のグラフの名前を日数から作る。今日を含む日がない場合は「集計の途中」を示さない |
| C-L4 | 事項の中の「状態を確認」にも、処理の権限を反映した |
| C-L5 | Registry のコメントを、読み上げの分担に合わせた |
| C-L7 | 推移の点を、区間のキーで対応させる |
| C-L8 | 集計の情報の取得の失敗を `DataRegionError` で示し、`aria-busy` を外す |
| C-L10 | 新しい処理（一覧の先頭に入る）が届いたときに、表示中の項目の位置が動かないことを確かめる。狭い画面で新着のボタンが現れたときに見出しの行が折り返さないよう、幅も確保した |

