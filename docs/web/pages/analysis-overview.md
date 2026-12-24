# Analysis Overview

原因と根拠を確かめる分析の画面。主要な指標 → 推移 → 内訳 → 明細と次の操作の順に、考える順で並べる。

- 状態は **Pages v0.1 確定**。初期実装は 2026-11-29。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- Registry：`registry/pages/analytics/analysis-overview.tsx`（`AnalysisOverview`）
- route：`analytics.overview`（条件：`AnalysisParams` と `metric`）
- 個別のプレビュー：`#/pages-analysis-overview`（`preview/src/reference/pages/analytics/overview-screen.tsx`）
- グループの資料：[analytics.md](analytics.md)

## 目的と利用者

| | 内容 |
| --- | --- |
| 目的 | 指標が変化した理由を、内訳と明細で確かめ、対象の顧客の業務へ進む |
| 利用者 | 事業の責任者、営業と顧客の成功の担当、分析の担当（`analytics.view`。明細は `customers.view` も必要） |
| Dashboard との違い | Dashboard は状況の把握。この画面は、期間、比較、絞り込みを変えて、原因を確かめる |

## 構成

| 順 | 領域 | 内容 | 領域の操作 |
| --- | --- | --- | --- |
| 1 | 見出し | 画面の名前。実際に集計した期間は期間の選択の下に示し、見出しでは繰り返さない。絞り込みは制限がある場合だけ、集計済みの時刻は期間が集計の時刻の日付まで続く場合だけ示す | — |
| 2 | ページ全体の条件 | 期間（プリセットはすぐに適用、期間の指定は「この期間で集計」）、比較、プラン、地域、その他の条件（契約期間、担当者） | — |
| 3 | 主要な指標 | 3〜5 個（製品が `metrics` で渡す）。比較の差（率は pt）、比較期間の値（現在の値と同じ表記）、定義、明細へのリンク。公平でない比較の理由は、比較の選択の下に 1 回だけ（表示中の値の理由が選択と異なる間は、表示中の値の理由を示す。再取得の間は、領域の注記に行を足さず、更新中の表示に「増減は示しません（今日は集計の途中）」のように添える。再取得の失敗の後は、領域の注記に同じ短い形で示す）。同じ条件の期間の比較へのリンク | — |
| 4 | 推移 | 選んだ指標の区間ごとの値。集計の途中の区間は点線。表の表示では、区間ごとの明細へのリンク | 指標、集計単位、表示（グラフ・表） |
| 5 | 内訳 | 選んだ指標の区分ごとの値（上位と「その他」）、比較期間の値、率の分母。行の選択で推移と明細を絞り込む。棒の下のリンクで明細へ | 区分 |
| 6 | 明細 | 上位の明細（製品が並び順を決め、`detailOrder` で名前を示す）、件数、閲覧の権限がない件数。すべての明細へのリンク | — |

期間、集計単位、比較、内訳の区分、指標、表示の方式は、別の操作であり、別の URL の条件である。

## 依存する Components と Patterns

Components：Chart（Recharts）、Table、Select、Popover、Checkbox、Data Table の `DataTableAppliedFilters`。
Patterns：Page Layout（`wide`、最大 1440px）、Page Header、Section Layout、Analysis Region、Analysis Filters（`useAnalysisQuery`、`useCrossFilter`、`AnalysisPeriodFilter`、`ComparisonSelect`、`GranularitySelect`、`useFilterDraft`）、Metric Overview（`MetricGroup`、`Metric`、`ComparisonValue`、`MetricDefinition`）、Period Comparison（`compareValues`、`comparisonRange`）、Drill-down（`DrillDownLink`、`captureAnalysisPosition`、`useAnalysisPositionRestore`、`groupOther` は製品の側）、View Switching（`ViewSwitcher`）、Data States（`DataRegionError`）。

## Props の要点

| props | 内容 |
| --- | --- |
| `analysis`、`context` | `useAnalysisQuery` の戻り値と、その `context`（今日、タイムゾーン、週の始まり、会計年度、集計済みの時刻） |
| `metrics`、`metric`、`onMetricChange` | 主要な指標の定義（`AnalyticsMetricSpec`）と、推移・内訳・明細に示す指標 |
| `dimensions`、`dimension`、`view` | 内訳の区分と、推移の表示の方式 |
| `crossFilter` | `useCrossFilter` の戻り値。推移（`"trend"`）と明細（`"details"`）に適用する |
| `summary`、`trend`、`breakdown`、`details` | 領域の状態（`RegionState`）。`data.applied` は、実際に集計した期間と条件 |
| `notice` | 製品が URL から条件を読み取ったときに、外した値の知らせ |
| `detailColumns`、`detailRowKey`、`detailOrder` | 明細の列（`DetailColumn`）、行のキー、上位の明細の並び順の名前 |
| `drillLink` | 明細へ進むリンク（`DrillRequest` から、製品が移動先にする）。権限がない場合は `null` を返す（リンクを置かない） |
| `restore`、`onLeave`、`scrollElement` | 戻ったときの位置と、離れる直前の位置の記録 |

## 状態

| 状態 | 表示 |
| --- | --- |
| 最初の読み込み | 領域ごとに Skeleton（200ms の後）。見出しは先に示す。上の領域が読み込み中の間は、下の領域の操作と内容を Skeleton にする（`revealOrder`）。見出しの条件の文は、要求した条件で大きさを決めた Skeleton で場所を確保する。集計の時刻は結果と一緒に届くため、要求した期間が今日を含む場合は、時刻の文も含めて大きさを決める（`pendingFreshness`）。最初の取得に失敗した場合は、Skeleton を残さず、要求した条件を、結果の条件と読まれない文で示す（「要求した条件：ライト ほか 3 件」「集計の時刻：未取得」）。文は同じ大きさの場所に収める（下の条件の操作と、失敗の文と再試行を動かさない）。上の領域が読み込み中の領域も、取得の失敗の文はすぐに示し、再試行は領域の位置が決まるまで押せる無効（押すと理由を示す）にする。読み込みが終わっても、押せる操作は動かない。ただし、応答で決まる部分を持つ上の領域の取得が終わったときは、下の領域のエラーと再試行が 1 回動く（v0.1.2） |
| 再取得 | 前の結果を薄くせずに残し、200ms 後から「更新中」を示す。表示中の結果の条件は、「更新中」を押して開く Popover で示す。見出しの条件の文（絞り込みと集計の時刻）は、「更新中」と同じ 200ms の後から見せず（読み上げない）、要求した条件で大きさを決めた場所を残す（短い再取得では、文を消して戻さない）。条件を変えて文の形（絞り込みの文、時刻の行の有無）が変わる場合は、すぐに要求した条件の大きさにする。結果が届くと、新しい結果の文（新しい集計の時刻）が同じ場所に戻る（下の操作を動かさない。v0.1.2） |
| 領域の失敗 | その領域だけに失敗と理由。再試行できる失敗（応答がない、サービスの障害）にだけ「再試行」 |
| 欠損 | 「—」（データなし）。0 と区別する。期間に集計できる範囲の外の日を含む場合は、注意を示す |
| 公平でない比較 | 増減の代わりに理由（今日を含む、日数が異なる） |
| 内訳の選択と全体の条件が重ならない | 推移と明細を取得せず、対象がないことと、選択の解除を示す |
| 明細の権限がない | 明細の領域に「明細を表示する権限がありません」。明細へのリンクを置かない。集計の値は示す |
| 画面の権限がない | Access State（権限がない） |
| 認可の再確認 | 画面を作り直さず、各領域の値を表示しない。確認の間（`accessChecking`。v0.1.3 の次の版から）も、確認の前に指標の明細へのリンク（`drillLink`）を渡していた場合は渡し続ける（リンクは Skeleton の下で見えず押せない。場所だけを確保し、主要な指標の高さを変えない）。リンクの権限がない利用者には渡さない。再確認に失敗した場合は、領域の代わりに理由と「権限を再確認」を示す（`accessUnverified`。[analytics.md](analytics.md)） |

## レスポンシブとアクセシビリティ

- 条件は折り返す。主要な指標は、幅に合わせて列の数が変わる（`MetricGroup`）。表は横にスクロールする領域（`TableScrollArea`）。ページ全体の横スクロールはない（幅 320px で確かめている）。
- 推移のグラフの代わりに、同じ値の表を選べる。内訳の棒は HTML で、値を文字で示す。
- 内訳の行は `aria-pressed` のボタン（キーボードとタッチで選べる）。明細へのリンクは別の要素。
- 比較の増減は、色だけでなく、矢印、符号、「改善・悪化」の文字（読み上げを含む）で示す。
- 戻ったときは、押したリンクへフォーカスを戻す（ない場合は、領域の見出し、それもない場合は h1）。

## アンチパターン

- 指標、グラフ、明細の数値を、別々の固定の値で持つ。
- 内訳の選択を、主要な指標にも黙って適用する。選択と明細への移動を 1 回のクリックで行う。
- 「その他」の率を、区分の率の合計や平均で示す。「その他」から、表示の文字（「その他」）で明細を絞り込む。
- 期間、比較、集計単位を 1 つの Select にまとめる。
- 使えなくなった比較を、黙って別の比較に変える。

## 製品の責務

指標の定義と計算、集計の単位の提供、期間と比較期間の解決に使う今日と会計年度、「その他」の再集計、明細の権限と件数の公開の方針、URL と記録の保存、ルーター。

## 検品の例

`pages-analytics-overview.spec.ts`、`pages-analytics-logic.spec.ts`、`pages-analytics-screenshots.spec.ts`（[analytics.md の「検品」](analytics.md#検品)）。
