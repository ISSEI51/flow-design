# Strategic Dashboard

経営の判断のために、事業の現在の状況、推移、増減の要因を、考える順に示す画面。

- 状態は **Pages v0.1 確定**。初期実装は 2026-11-29。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- Registry：[`registry/pages/dashboard/strategic-dashboard.tsx`](../../../registry/pages/dashboard/strategic-dashboard.tsx)（`StrategicDashboard`）。共通の部品は [`dashboard-parts.tsx`](../../../registry/pages/dashboard/dashboard-parts.tsx)
- 個別のプレビュー：`#/pages-strategic-dashboard`（[`preview/src/reference/pages/dashboard/strategic-preview.tsx`](../../../preview/src/reference/pages/dashboard/strategic-preview.tsx)）
- route の ID：`dashboard.strategic`
- グループの資料：[dashboard.md](dashboard.md)

## 目的と利用者

| 項目 | 内容 |
| --- | --- |
| 目的 | 選んだ期間の事業の状況（MRR、契約企業数、解約率、粗利率、売上）を確かめ、過去と目標に対する位置、増減の要因、確認が必要な事項を判断する |
| 利用者 | 経営者、事業の責任者、営業の管理者（`analytics.view` の権限を持つ人） |
| 目的を達成するまでの流れ | 期間と比較を選ぶ → 主要な指標で現在の状況を確かめる → 推移で変化を確かめる → MRR の増減とプラン別・地域別の内訳で要因を確かめる → 確認が必要な事項があれば明細へ進む → Analytics（分析、比較）か Data Management（顧客の一覧）へ移る |

## 構成

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-dashboard-flow-dark.svg">
  <img alt="Strategic Dashboard と Operational Dashboard の、領域の順。Strategic Dashboard は、主要な指標（現在の状況）、選んだ指標の推移、MRR の増減とプラン別・地域別の内訳、確認が必要な事項（対象がある場合だけ）、次の操作の順。Operational Dashboard は、対応が必要な事項、今日の状況（状況と進捗）、処理を待っている申込、システムの処理の状況（ジョブ）の順。どちらも最大幅は 1440px で、狭い画面では 1 列にし、並びの順は変えない。" src="../../diagrams/pages-dashboard-flow-light.svg">
</picture>

| 順 | 領域 | 内容 | 使う部品 |
| --- | --- | --- | --- |
| — | Page Header とページ全体の条件 | 題名、集計の時点（「2026/11/25 10:00 時点の集計」）。期間、比較、製品の絞り込み（プラン、地域）を `role="group"`（「ページ全体の条件」）にまとめる。置くかが取得の後に決まる絞り込み（地域）は最後に置く（v0.1.2） | `PageLayout width="wide"`、`PageHeader`、`AnalysisPeriodFilter`、`ComparisonSelect` |
| 1 | 主要な指標 | 中心の指標（MRR、`hero` 48px）と、同じ重要度の 3〜4 個の指標（`secondary` 28px）。過去との比較（`ComparisonValue`）と目標（`MetricTarget`）を別の行に示す。すべての指標が同じ理由で比較できない場合は、指標に増減率のない比較の値を示し、理由は比較の選択の下に 1 回だけ示す（領域には注記を置かない）。表示中の結果の理由が比較の選択の下にない場合だけ、「増減は示しません（理由）」を示す（Comparison Report、Analysis Overview と同じ短い形。理由は `incomparableReason` の短い語句）。再取得の間は、領域に行を足さず（下の内容の位置を変えない）、更新中の表示（「表示中：…の結果（前の条件）・増減は示しません（今日は集計の途中）」）に添える。再取得に失敗して前の結果を示している間（同じ条件の失敗）だけ、領域の注記に示す。新しい条件の取得に失敗し、領域が失敗の表示だけで値を示さない間は、注記を置かない（値のない注記は読み手を迷わせる）。明細へのリンク | `AnalysisRegion`、`MetricGroup`、`Metric`、`MetricDefinition`、`DrillDownLink` |
| 2 | 推移 | 選んだ指標の推移（全幅、320px）。今回の期間の系列と、比較の期間の同じ順番の区間の系列。指標と集計の単位は、領域の見出しの右で選ぶ。数値の表を添える | `DashboardTrendChart`（Chart）、`GranularitySelect`、Select |
| 3 | MRR の増減 | 期首、新規、増額、減額、解約（プランで絞った場合は移入と移出）、期末。プランごとの増減の表（行の合計が全体と一致。すべての列を正確な値で示し、利用者が合計を確かめられる） | Table、`TableScrollArea` |
| 3 | 内訳 | 選んだ指標のプラン別と地域別（2 列。狭い幅では 1 列）。行を選べることは、行のボタンの表示（ポインターを重ねた背景、選んだ行の背景）で示し、常時の説明の文は置かない。選ぶと何が起きるか（「行を選ぶと、推移ともう一方の内訳を絞り込みます」）は、行のボタンの説明（`aria-describedby`）として支援技術にだけ伝える。選んだ条件は、適用した内訳の Chip（「選択中のプラン：スタンダード」）で示し、Chip で解除する（推移には注記だけ）。加算できる指標は、区分の合計と全体を照合してから「一致します」と示す（データのない区分か全体の値がない場合は「照合していません」）。行ごとに明細へのリンク（「ライトの明細を見る」） | `PageColumns layout="equal"`、`DashboardBreakdownList`、`DataTableAppliedFilters`、`useCrossFilter` |
| 4 | 確認が必要な事項 | 製品が判断の対象と決めた事項だけ（この例：解約率が月の上限を超えた、MRR が期首より減った）。対象がなければ領域を置かない | `AnalysisRegion`、`DrillDownLink` |
| 5 | 次の操作 | Analytics（同じ条件で分析、期間を比べる）と Data Management（契約中の顧客の一覧）への移動 | `DrillDownLink` |

## Registry の API

```tsx
<StrategicDashboard
  title="事業の状況"            // 省略可
  description="…"               // 省略可
  asOfLabel="2026/11/25 10:00 時点の集計"
  conditions={{ period, resolved, presets, onPeriodChange, comparison, comparisonRange, comparisonOptions, onComparisonChange, customRange, onCustomRangeChange, context, min, filters, filtersPending, notice }}
  overview={{ status, data: { primary, metrics }, refreshFailed, staleLabel, onRetry }}
  trend={{ status, data: { metricLabel, format, points, description, currentLabel, baselineLabel }, … }}
  trendControls={{ metric, metricOptions, onMetricChange, granularity, granularities, onGranularityChange }}
  bridge={{ status, data: { format, startLabel, endLabel, total, rows, rowLabel, showTransfers }, … }}
  breakdowns={[{ id: "plan", title, dimensionLabel, region: { status, data: { items, format, total, additive }, … } }, …]}
  crossFilter={{ selected, targets, targetsLabel, onToggle, onClear }}
  attention={[{ id, label, description, link }]}
  actions={[{ id, label, description, link }]}
  scopeNote="関東の契約だけを集計しています。…"
/>
```

| 型 | 内容 |
| --- | --- |
| `conditions` の `filters`、`filtersPending` | 製品の絞り込み（ページ全体の条件のグループの中に置く）。置くかが取得の後に決まる絞り込みは、`filters` の最後に置く。`filtersPending` は、その選択肢を取得中で、置く絞り込みの数が決まっていない間 `true`。条件の行の高さが変わる場合があるため、主要な指標から下の領域を `deferred` にする（v0.1.2） |
| `DashboardRegionData<T>` | 領域の取得の状態。`status`（`useBrowseData` の status）、`data`、`refreshFailed`（同じ条件の再取得の失敗。前の結果を表示し、警告を示す）、`staleLabel`（再取得の間に表示している結果の条件）、`onRetry` |
| `StrategicMetric` | `value`（欠損は `null`）、`format`、`kind`（`point`、`cumulative`、`ratio`）、`direction`、`status`（時点、途中経過）、`definition`、`emptyLabel`、`comparison`（`label`、`baseline`、`baselineLabel`、`incomparableReason`、`unavailable`）、`target`（`value` が `null` は欠損。`elapsed` は累積の指標と期間の率だけ）、`link` |
| `StrategicBridge` | `total` と `rows`（`MrrBridgeValues`：`start`、`added`、`expansion`、`contraction`、`churn`、`transferIn`、`transferOut`、`end`）。Page は、期首 + 増減 = 期末と、行の合計 = 全体を照合し、一致しない場合は示す（`strategic-bridge-gap`、`strategic-bridge-rows-mismatch`） |
| `StrategicCrossFilter` | `selected`（選択元の領域、区分、名前）、`targets`（適用する領域の ID。`"trend"` と内訳の ID）、`targetsLabel`（適用する領域の説明）。主要な指標には適用しない |
| `StrategicTrendControls` | 指標と集計の単位の選択。`shownGranularities` は、製品が提供する単位（一覧に示す単位。提供しない時間別は示さない） |
| `bridge`、`bridgeTitle`、`bridgeDescription` | 増減の内訳。製品が持たない場合は省略する。題名の既定は「MRR の増減」。求め方の説明は既定では置かない（行の名前から分からない集計の規則がある場合だけ渡す）。移入と移出の名前は `rowLabel` から作る |
| `DashboardLink` | `href` と `onClick`。製品のルーターが作る。Page は特定のルーターに依存しない |

Page は、模擬のデータ、固定の業務の数値、API、ルーター、プレビュー専用の状態を含まない（`pages-foundation-registry.spec.ts` が確かめる）。

## 使用条件

- 期間を選び、事業の状態を判断する画面に使う。リアルタイムの監視と、処理の対応は [Operational Dashboard](operational-dashboard.md) を使う。
- 指標、目標、判断の対象は製品が決める。根拠となるデータのない指標を置かない。
- Dashboard Builder（領域の追加、削除、並び替え）、個人のダッシュボード、任意の式の指標は対象外。
- 主要な指標をカルーセルにしない。同じ大きさの Card を並べない。

## 状態

| 状態 | 表示 |
| --- | --- |
| 最初の読み込み | 領域ごとに、同じ高さの Skeleton（200ms 後に表示）。上の領域が読み込み中の間は、下の領域（推移、増減、内訳、確認が必要な事項、次の操作）の操作と内容を Skeleton にする（`revealOrder`）。地域の絞り込みは、地域が 2 つ以上ある組織だけに置き、置くかは選択肢の取得の後に決まる。そのため「プラン」の後（条件の行の最後）に置き、選択肢の取得中は同じ大きさの Skeleton にする。選択肢の取得中は、条件の行の高さが決まらないため、主要な指標から下の領域を出さない（`conditions.filtersPending`）。地域が 1 つの組織と、選択肢の取得の失敗では、地域の絞り込みを置かない。上の領域が読み込み中の領域も、取得の失敗の文はすぐに示し、再試行は領域の位置が決まるまで押せる無効（押すと理由を示す）にする。読み込みが終わっても、押せる操作は動かない。ただし、応答で決まる部分を持つ上の領域の取得が終わったときは、下の領域のエラーと再試行が 1 回動く（v0.1.2） |
| 再取得 | 前の結果を薄くせずに残し、200ms 後から「更新中」を示す。表示中の結果の条件は、「更新中」を押して開く Popover で示す（v0.1.2。`staleLabel`。条件を変えた再取得は「前の条件」、業務データの変更による同じ条件の再取得は「更新前」） |
| 確定した期間 | 推移の凡例と説明に「集計の途中」を示さない（途中の区間がある場合だけ点線と説明を示す） |
| 取得の失敗 | その領域だけに「〜を取得できませんでした」と再試行。ほかの領域は表示する。説明の文（「ほかの領域は表示しています。…」）は置かない（見出しと再試行のボタンと、ほかの領域の表示で分かる。v0.1.2 から） |
| 同じ条件の再取得の失敗 | 前の結果を残し、見出しの右に「更新失敗」を示す。押すと「〜を更新できませんでした。前に取得した結果を表示しています。」と再試行を示す（warning。内容と下の領域を動かさない。v0.1.3 から） |
| 値がない、算出できない | 「データなし」「算出できません」（0 にしない） |
| 比較できない | 増減率を示さない。比較の理由は選択欄の下に示す。すべての指標が同じ理由の場合、理由は選択欄の下だけに示し、主要な指標の領域には注記を置かない（増減率のない比較の値で分かる）。表示中の結果に対応する理由を選択欄の下で確認できない場合だけ、「増減は示しません（今日は集計の途中）」/ "No change shown (today in progress)" のように短い形で示す（再取得の間は更新中の表示に添え、再取得に失敗して前の結果を示している間は領域の注記に示す。値を示していない失敗の表示では示さない。3 つの Analytics の Pages と同じ語）。指標ごとに理由が異なる場合は「比較できません（今日は集計の途中）」 |
| 目標が 0、目標の欠損、目標を使わない | 0 は「目標 0円」と達成の状態。欠損は「目標が設定されていません」。目標を使わない指標（組織が設定していない）には目標の表示を置かない |
| 絞り込みと、組織の全体の目標 | 地域、プランで絞っている間は、組織の全体の目標と比べない（`scopeNote` で示す） |
| 確認が必要な事項がない | 領域を置かない |
| 権限がない | 保護された値を表示せず、`AccessState`（forbidden）を示す（プレビューの画面） |
| 権限を確認できない（通信の失敗、前の権限の再確認の失敗） | 「権限を確認できませんでした」と「もう一度確認」。集計の値は表示しない（プレビューの画面） |
| 集計の情報（文脈）を取得できない | 「集計の情報を取得できませんでした」と「再試行」（プレビューの画面） |
| 認可の再確認中 | 取得したデータのスコープに認可の版を含めるため、前の認可で取得した値を表示しない（読み込みの状態）。確認の間に外れた操作のフォーカスは h1 に置き、成功したら、元の操作と、読んでいた場所へ戻す（`accessChecking`。[list-and-detail.md](../patterns/list-and-detail.md) の `RecheckReturn`。v0.1.3 の次の版から）。製品が画面の全体を失敗の表示に置き換える場合は、`RecheckReturn` も一緒に外れるため、製品が、新しい表示の h1 へフォーカスを移す |

## レスポンシブ

- 最大幅 1440px（`PageLayout width="wide"`）。ページの余白は Page Layout に従う（デスクトップ 24px、モバイル 16px）。
- 主要な指標は、中心の指標を 1 行に置き、ほかの指標を `minmax(14rem, 1fr)` の格子に並べる（狭い幅では 1 列）。
- 内訳の 2 列は、内容の幅（Container Query）で 1 列にする。
- 表（MRR の増減のプランごとの表）は、表の領域の中だけで横にスクロールする。ページの横のスクロールはない（320px で検品）。

## アクセシビリティ

- 領域は見出し（h2、内訳の中は h3）を持つ `section`。読み込み中と再取得中は `aria-busy`。
- グラフは目的の名前と説明を `aria-labelledby`、`aria-describedby` で関連付け、「数値を表で見る」で表を示す。
- 内訳の行の選択は `aria-pressed` のボタン。名前は見えている区分の名前と値（値を読み上げから消さない）。選ぶと何が起きるかは、見える説明の文を `aria-describedby` で関連付ける。明細へのリンクは別の要素で、名前に区分を含める。
- Cross-filtering を Chip で解除した後は、選択元の行へフォーカスを戻す（選択元の内訳が表示された後）。
- 増減は矢印と符号と色で示し、悪化の評価（減ることが良い指標）は文字でも示す（`ComparisonValue`）。
- 戻る・進むで戻ったとき、押したリンクへフォーカスを戻す（`useAnalysisPositionRestore`）。

## 接続の契約（プレビュー）

| 事項 | 方式 |
| --- | --- |
| 認可 | `useAccess`（`useAccessSignal` で取得し直す）。閲覧は `resolveContentAccess(access, { view: ["analytics.view"], feature: "analytics" })` |
| 集計の文脈 | `analytics.context` を `toPeriodContext` にする。組織の日付が変わったときに取得し直す（業務データの変更では取得し直さない。集計済みの時刻が変わると条件のキーが変わり、Cross-filtering の選択が外れ、再取得の失敗で前の結果が消えるため）。文脈は認可の版を含めないスコープで持つ（権限の変更だけで、選んでいる期間を失わない） |
| 条件 | `useAnalysisQuery`（`allowedGranularities: referenceGranularities`）。主要な指標、増減、内訳の取得の条件と Cross-filtering の解除の条件には、集計の単位を含めない（推移だけの条件のため）。変更は `router.replaceParams` で URL（`period`、`from`、`to`、`comparison`、`compareFrom`、`compareTo`、`granularity`、`regions`、`plans`、`metric`）に反映する。この画面で使わない条件（`terms`、`ownerIds`）は外し、知らせる |
| 取得 | 領域ごとの `useBrowseData`。`scopeKey` は `referenceDataScopeKey`（認可の版を含む）。主要な指標は 1 回の `analytics.values`（時点の指標は `point-in-time` の比較期間、累積の指標と率は期間の比較期間）。業務データの知らせ（`useDataSignal`）で、同じ条件のまま `reload` する。集計の時点（「10:00 時点の集計」）は、応答の `meta.asOf` で示す |
| MRR の増減 | `analytics.bridge` を、全体と、プランごと（プランの条件ごと）に取得する |
| 目標 | `analytics.targets`。期間が暦の月の場合だけ、その月の値を使う。直近 12 か月に設定が 1 件もない指標は、目標を使わない指標として扱う |
| Drill-down | 応答の `meta`（実際に集計に使った期間と条件）から `analytics.drill-down` の移動先を作る（`source: "dashboard.strategic"`）。内訳の行は `dimension` と `members` を加える |
| 位置の復元 | リンクを押したときに、`captureAnalysisPosition` と、その時点の Cross-filtering の選択（ref で読む）を `router.records` に記録する。`arrival` が `pop` のときだけ読み、すべての領域の表示が終わった後に復元する |
| 次の操作の条件 | 表示している結果の期間、条件、比較、指標を渡す（再取得の間に、要求中の条件と混ぜない） |

## アンチパターン

| 避ける | 理由 | この Page の方式 |
| --- | --- | --- |
| 月末の MRR の目標を、日数の経過に比例させて比べる | 時点の指標は、経過に比例して増えない | 時点の指標の目標には `elapsed` を渡さない |
| 欠損した目標を 0 として示す | 「0 を目標にする」設定と区別できない | `null` は「目標が設定されていません」 |
| 今日の途中の値と、比較期間の確定した値の増減率を示す | 公平な比較ではない | `comparisonRange` の `fair: false` の場合は増減率を示さない |
| 解約した契約の件数を、解約した企業として示す | 複数の契約を持つ顧客を重ねて数える | 解約率（企業）の明細は `churned-customers` |
| 絞り込んだ値を、組織の全体の目標と比べる | 目標の対象と値の対象が異なる | 絞り込んでいる間は目標を示さない |
| Cross-filtering で主要な指標も黙って変える | 全体の値と誤認する | 主要な指標は全体のまま。絞り込んだ領域のうち最初の 1 つ（推移。推移を絞り込まない場合は内訳）に「主要な指標は全体の値です」と 1 回だけ示す |
| 確認が必要な事項を常に置く（「問題はありません」） | 判断に必要のない情報が増える | 判断の対象がある場合だけ |

## 製品の責務

指標と目標の選択、目標の設定、判断の対象（閾値）、集計の API と集計の時点の管理、権限、URL との同期、移動先の画面。

## 検品

`preview/tests/pages-dashboard-strategic.spec.ts`（Chromium と WebKit、Desktop と Mobile）、`pages-dashboard-ssr.spec.ts`、`pages-foundation-registry.spec.ts`（Registry の規則）。内容は [dashboard.md の「検品」](dashboard.md#検品)。
