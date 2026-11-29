# Comparison Report

2 つの期間を比べる画面。実際の現在の期間と比較期間を最初に示し、主要な差 → 時系列 → 分類別の差 → 詳細表の順に並べる。

- 状態：実装済み（2026-11-29。Integration Review の前）
- Registry：`registry/pages/analytics/comparison-report.tsx`（`ComparisonReport`）
- route：`analytics.comparison`（条件：`AnalysisParams` と `metric`。`target` は目標との比較、`basis` は比較の方式）
- 個別のプレビュー：`#/pages-comparison-report`（`preview/src/reference/pages/analytics/comparison-screen.tsx`）
- グループの資料：[analytics.md](analytics.md)

## 目的と利用者

| | 内容 |
| --- | --- |
| 目的 | 期間の間で何が変わったかを、公平な方式で確かめ、変化の大きい区分と、その期間の明細へ進む |
| 利用者 | 月次・四半期の報告をまとめる人、事業の責任者（`analytics.view`） |

## 比較の意味

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-analytics-comparison-dark.svg">
  <img alt="指標の種類ごとの比較の方式。時点の値（MRR、契約企業数）は同じ時点（期間の最終日と、比較期間の最終日）。期間の合計（売上、解約した企業）と率（解約率）は、分析の条件の方式（暦の期間、または同じ経過日数。率の差は pt で、分母も示す）。増減を示さず理由を示す場合：公平でない比較（今日を含む、日数が異なる暦の期間）、比べられない値（欠損、有限でない値）、使えなくなった比較（期間が重なる。黙って別の比較にしない）。比較の対象と表記：前月、前四半期、前年同期、直前の同じ長さの期間、期間の指定、比較しない。目標は別の条件で、1 か月の全体の期間だけ。基準値が 0 か負の場合は実数差。目標 0 は未設定とは別。線の種類で現在、比較期間、目標、集計の途中の区間を区別する。" src="../../diagrams/pages-analytics-comparison-light.svg">
</picture>

| 事項 | 扱い |
| --- | --- |
| 比較の対象 | 前月、前四半期、前年同期、直前の同じ長さの期間、期間の指定、比較しない（製品が `comparisonOptions` で選ぶ） |
| 比較の方式 | 時点の指標は「同じ時点」。累積の指標と率は分析の条件の方式（Registry の `defaultBasis`、または route の `basis`） |
| 時点・累積・率 | 詳細表の指標の名前の下に「時点の値」「期間の合計」「率」を示す |
| 差の表記 | 実数差と増減率（`describeComparison` の `auto`）。率は pt。基準値が 0 か負、符号の転換は増減率を示さない |
| 公平でない比較 | 増減の代わりに理由を示す（集計の途中の今日を含む、日数が異なる暦の期間） |
| 使えなくなった比較 | 比較の選択を保ち、理由と変更の方法を示す（`ComparisonSelect`） |
| 時系列の対応付け | Registry の `alignBuckets`（経過で対応付ける）。時点の指標だけ、長さの異なる区間を比べる。比べられない区間の数と理由を示す |
| 目標 | 比較の対象とは別のスイッチ。1 か月の全体の期間（終わった月）だけ。目標のない指標と、設定のない月（欠損）と、目標 0 を区別する |
| 線の種類 | 現在は実線、比較期間は灰色の破線、目標は橙の破線（線のラベル）、集計の途中の区間は点線。凡例と表の列の名前でも区別する |
| 予測 | この Page は予測を作らない（模擬のバックエンドに予測はない） |
| 増減の内訳 | MRR を選んだ場合、期首 → 新規、増額、減額、解約（プランで絞った場合は移入と移出）→ 期末を表で示す。Waterfall のグラフは作らない |

## 構成

| 順 | 領域 | 内容 |
| --- | --- | --- |
| 1 | 見出し | 現在の期間と比較期間（比較期間の名前）、比較の方式、比較期間の注記、時点の指標の比較の日、集計の条件と時刻 |
| 2 | ページ全体の条件 | 期間、比較、目標、プラン、地域、その他の条件 |
| 3 | 主要な差 | 指標ごとの現在の値と差、比較期間の値 |
| 4 | 時系列 | 選んだ指標の、現在と比較期間の推移（グラフか表）。表では、現在と比較期間の区間の明細へのリンク |
| 5 | 分類別の差 | 区分ごとの現在、差、比較期間、明細へのリンク |
| 6 | 増減の内訳 | MRR の場合だけ |
| 7 | 詳細表 | 指標ごとの現在、比較期間（期間）、差、目標、目標との差、現在と比較期間の明細へのリンク。同じ条件の分析の概要へのリンク |

## 依存する Components と Patterns

Components：Chart、Table、Select、Popover、Checkbox、Switch。Patterns：Page Layout、Page Header、Analysis Region、Analysis Filters、Metric Overview（`Metric`、`ComparisonValue`）、Period Comparison（`compareValues`、`comparisonRange`、`alignBuckets`、`comparisonBasisLabels`）、Drill-down（`DrillDownLink`、位置の記録と復元）、View Switching。

## 状態

Analysis Overview と同じ（[analysis-overview.md の「状態」](analysis-overview.md#状態)）。加えて：比較しない場合は差の列を置かない。目標を選べない場合は、スイッチを無効にして理由を示す。

## レスポンシブとアクセシビリティ

- 表は横にスクロールする領域。主要な差は幅に合わせて折り返す。
- 増減は、色だけでなく、矢印、符号、「改善・悪化」の文字で示す（目標との差は、評価を常に文字で示す）。
- 比較期間の明細へ進んで戻ると、押したリンクへフォーカスを戻す。

## アンチパターン

- 時点の指標を、期間の合計と同じ方式（期間の全体）で比べる。
- 集計の途中の今月と、終わった前月の合計を、増減率で示す。
- 比較期間が重なる比較を、黙って別の比較に変える。
- 目標の未設定を 0 として示す。月の目標を、四半期や週の値と比べる。
- 予測と実績を同じ線の種類で描く。

## 製品の責務

比較の対象の選択肢、指標ごとの方式の選択、目標の設定と期間、予測のモデル、増減の内訳の定義（MRR の新規、増額、減額、解約）。

## 検品の例

`pages-analytics-comparison.spec.ts`（[analytics.md の「検品」](analytics.md#検品)）。
