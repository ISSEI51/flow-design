# Analytics（Pages）

原因と根拠を分析する 3 種類の Reference Pages。Dashboard が「状況の把握」を担うのに対し、Analytics は「なぜ変化したか」「どこに問題があるか」を確かめ、具体的な対象（明細）と業務の操作へ進むことを担う。

- 状態：実装済み（2026-11-29。担当 03。Integration Review（08）の前。v0.1 確定ではない）
- ブランチ：`feat/pages-analytics`（基点 `82545a4`）
- 前提：[共通の契約](reference-contract.md)（特に 8 章の 03、9 章、11 章、19 章）、[Data Analysis](../patterns/data-analysis.md)（Metric Overview、Dashboard Layout、Analysis Filters、Period Comparison、Drill-down）

| Page | route の ID | 資料 | Registry のファイル（`registry/pages/analytics/`） | 個別のプレビュー |
| --- | --- | --- | --- | --- |
| Analysis Overview | `analytics.overview` | [analysis-overview.md](analysis-overview.md) | `analysis-overview.tsx` | `#/pages-analysis-overview` |
| Comparison Report | `analytics.comparison` | [comparison-report.md](comparison-report.md) | `comparison-report.tsx` | `#/pages-comparison-report` |
| Drill-down Detail | `analytics.drill-down` | [drill-down-detail.md](drill-down-detail.md) | `drill-down-detail.tsx` | `#/pages-drill-down-detail` |
| 共有の部品と型 | — | この資料 | `analytics-parts.tsx` | — |

## 分析の流れ

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-analytics-flow-dark.svg">
  <img alt="Analysis Overview（主要な指標、推移、内訳、明細の上位と次の操作）、Comparison Report（現在の期間と比較期間、主要な差、時系列、分類別の差と増減の内訳、詳細表）、Drill-down Detail（元の指標と条件、件数と母集団の違い、検索・並べ替え・ページ、簡易の詳細）の 3 つの画面。Overview と Comparison は同じ条件で行き来する。両方から、実際に集計した期間、条件、選んだ区分を引き継いで明細へ進む。明細から戻ると、条件、内訳の選択、スクロール、押したリンクへのフォーカスを復元する。明細の Sheet から、Data Management の顧客の詳細と編集へ進む。" src="../../diagrams/pages-analytics-flow-light.svg">
</picture>

1. Analysis Overview で、現在の状況（主要な指標）、変化（推移）、原因（内訳）を確かめる。
2. 必要なら Comparison Report で、2 つの期間の差を、指標の種類に合った方式で確かめる。
3. Drill-down Detail で、集計の対象になった具体的な顧客と契約を確かめ、顧客の詳細と編集（Data Management）へ進む。
4. 戻ると、元の分析の条件と位置に戻る。

## Registry と、製品（プレビュー）の責務

| 層 | 持つもの | 持たないもの |
| --- | --- | --- |
| Registry の Page（`registry/pages/analytics/`） | 画面の構成、領域ごとの状態（読み込み、再取得、失敗、権限）、比較の表示（`compareValues`、`ComparisonValue`）、明細へ進むリンクと戻ったときの位置の復元、欠損と 0 の区別 | 取得、URL、ルーター、権限の判断、指標の定義と計算、「その他」の再集計、模擬のデータ、特定の製品の名前 |
| 製品（ここではプレビュー：`preview/src/reference/pages/analytics/`） | Registry の hook（`useAccess`、`useAnalysisQuery`、`useBrowseData`、`useCrossFilter`）での接続、模擬のバックエンドへの要求、URL の同期（`router.replaceParams`）、移動先（`router.linkProps`、`router.back`）、記録（`router.records`） | Registry の Page の複製 |

Page は、hook の結果を props で受け取る。`analysis`（`useAnalysisQuery` の戻り値）、`crossFilter`（`useCrossFilter` の戻り値）、領域の状態（`RegionState`：`useBrowseData` の `status`、`data`、`reload` と、製品が分類した失敗 `failure`、表示中の結果の条件 `staleLabel`）。指標の定義（`AnalyticsMetricSpec`）、絞り込みの項目（`AnalyticsFilterField`）、明細の列（`DetailColumn`）は、製品のデータとして渡す。

### 共有の部品（`analytics-parts.tsx`）

| 名前 | 内容 |
| --- | --- |
| `AnalyticsConditions` | ページ全体の条件：期間（`AnalysisPeriodFilter`）、比較（`ComparisonSelect`）、よく使う絞り込み（Popover）、その他の条件（Popover と解除できる Chip） |
| `FilterPopover` | 絞り込みの Popover。開くたびに適用中の条件から始め、「適用」でまとめて反映する（`useFilterDraft`） |
| `AppliedConditionsText` | 実際に集計した期間、条件、集計済みの時刻 |
| `TrendChart` | 推移の折れ線（現在、集計の途中の区間、比較期間、目標を線の種類で区別）と、同じ値の表（区間ごとの明細へのリンク） |
| `BreakdownBars` | 内訳の横棒。行の選択（Cross-filtering）と、明細へのリンク（Drill-down）を別の要素にする |
| `DetailTable` | 明細の表。並べ替えの見出し（`aria-sort`）、簡易の詳細を開くボタン |
| `comparisonFor` | 指標の種類に合わせた比較期間（時点の指標は「同じ時点」） |
| `useLeaveLink`、`usePageRestore` | 明細へ進む直前の位置の記録（`captureAnalysisPosition`）と、戻ったときの復元（`useAnalysisPositionRestore`） |
| `RegionState`、`DrillRequest`、`AppliedConditions`、`SeriesPoint`、`BreakdownGroup` | Page の間で共有する型 |

## データの契約

| 事項 | 契約 |
| --- | --- |
| 値の出所 | すべての値は、模擬のバックエンドの `analytics.values`、`series`、`breakdown`、`bridge`、`details`、`targets` の応答。画面に固定の数値を持たない |
| 期間と条件 | 表示する期間と条件は、応答の `meta`（実際に集計に使った値）。要求した値ではない |
| 集計の単位 | 日、週、月、四半期、年。`useAnalysisQuery` に `allowedGranularities: referenceGranularities` を渡す（時間別は提供していない） |
| 比較の方式 | 時点の指標（MRR、契約企業数）は「同じ時点」（比較期間の最終日）。累積の指標と率は、分析の条件の方式（途中の期間は同じ経過日数、それ以外は暦の期間。`defaultBasis`）。route の `basis` を受け取った場合は、その方式（暦の期間、同じ経過日数、同じ曜日、同じ経過時間） |
| 欠損 | `null` は「—」（データなし）。0 と区別する。期間がデータの範囲の外を含む場合は、注意を示す |
| 「その他」 | 上位 3 件と「その他」（Registry の `groupOther`）。「その他」の値と率の分母は、含まれる区分の集合の条件でサーバーが集計し直す（率と、重なりのある数を足し合わせない）。値が欠損した区分は、「その他」がある場合はその集合に含め、ない場合は区分のまま示す |
| 明細 | `analytics.details` に、集計に使った指標、期間、条件、選んだ区分（`member`）を渡す。区分が条件と重ならない場合は `conflict`（全件にしない）。閲覧の権限がない行はサーバーが除き、`hiddenCount` で件数を示す（方針が `hide` の場合は `null`） |
| 権限 | 画面は `analytics.view`。明細と、明細へのリンクは `analytics.view` と `customers.view`。編集のリンクは `customers.edit`。認可の再確認の間は、各領域の値を表示しない |
| スコープ | 取得したデータのスコープは `referenceDataScopeKey`（認可の版を含む）。集計の文脈（今日、タイムゾーン、選択肢）は `referenceScopeKey`（権限の変更で画面を作り直さない） |

## 画面の接続（route と統合の接続点）

| 移動 | 方法 |
| --- | --- |
| Overview ⇔ Comparison | `router.linkProps`。相対期間は、`period` と、実際に集計した `from`、`to` の両方を渡す（受け取った画面は `period` を優先する） |
| Overview・Comparison → Drill-down | `drillDestination`：`metric`、`from`、`to`（実際の期間）、絞り込み、`dimension`、`members`（区分の集合）、`source` |
| Drill-down → 元の分析 | `router.back(fallback)`。アプリの中から開いた場合は履歴を戻る。直接開いた場合は、同じ期間（固定の日付）と条件の `source` の画面 |
| Drill-down → 顧客の詳細と編集 | `data.detail`、`data.edit`（Data Management の route。個別のプレビューでは、接続していない移動先の検証用の表示） |
| 統合の接続点 | `preview/src/reference/pages/analytics/analytics-preview.tsx` の `analyticsRoutes`（3 つの route の描画）。Reference Application（08）が、自分の枠の `routes` に加える |
| Strategic Dashboard からの移動 | `analytics.overview`、`analytics.comparison` は `AnalysisParams` と `metric` を受け取る。Drill-down の `source` に `dashboard.strategic` を受け付け、戻り先の名前は「事業の状況」 |

URL に入れるもの：期間、比較、比較期間、集計単位（手動で選んだ場合）、絞り込み、内訳の区分、指標、表示の方式、目標との比較、明細の並び順とページと開いている明細。URL に入れないもの：明細の検索語（`router.records`）、内訳の選択（Cross-filtering。`router.records`）、スクロールとフォーカス。

## 検品

| ファイル | 内容 |
| --- | --- |
| `preview/tests/pages-analytics-logic.spec.ts` | route の条件と分析の条件の変換、明細の移動先の往復、時点の指標の比較期間、「その他」の再集計、明細と集計の整合、区分の衝突（Node.js。desktop だけ） |
| `preview/tests/pages-analytics-overview.spec.ts` | 主要な指標と明細の件数を模擬のバックエンドと照合、条件の分離と URL、Cross-filtering の適用範囲、Drill-down と戻ったときの復元、「その他」の明細、A → B → A、独立した領域の失敗と再試行、権限（閲覧できない明細の件数、件数を示さない方針、明細の権限の喪失、画面の権限の喪失） |
| `preview/tests/pages-analytics-comparison.spec.ts` | 実際の期間と比較の方式、値の照合、公平でない比較、使えなくなった比較を変えないこと、目標（1 か月だけ、0、未設定）、MRR の増減の内訳、比較期間の明細と戻ったときのフォーカス |
| `preview/tests/pages-analytics-drill-down.spec.ts` | 見出しの条件と件数、率の明細と母集団、衝突と不正な区分、URL の条件と検索語、Sheet から顧客の詳細へ進み戻ったときの復元、見つからない明細とフォーカス、取得の失敗と再試行 |
| `preview/tests/pages-analytics-ssr.spec.ts` | 3 つの Page の SSR と Hydration（固定の props）、個別のプレビューの枠の最初の描画 |
| `preview/tests/pages-analytics-screenshots.spec.ts` | スクリーンショット（Desktop 1280・1440・320、Pixel 7、WebKit デスクトップ・iPhone 15）。横スクロールがないことも確かめる |

```sh
PREVIEW_TEST_PORT=5483 npx playwright test -c preview/playwright.config.ts tests/pages-analytics --workers=3
```

## 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| hook を Page の中に置かない | `useAnalysisQuery`、`useBrowseData`、`useCrossFilter`、`useAccess` は製品が持ち、結果を props で渡す | 共通の契約（reference-contract.md 12 章）の「Page には backend、router、scope を渡さない」。取得の条件（分析の条件）と取得を同じ側に置く |
| Analysis Overview の題材 | 解約と顧客の維持（解約率、解約した企業、解約した月額、MRR） | 担当の指示書。MRR は、解約の影響を全体の規模と比べるために含める |
| Overview の推移に比較期間の線を重ねない | 推移は現在の期間だけ。比較期間の線は Comparison Report が持つ | 画面の役割を分ける（Overview は原因の分析、比較は Comparison Report） |
| 内訳の選択の適用先 | 推移と明細。主要な指標には適用しない（その旨を示す） | 主要な指標の連動は製品の選択（Data Analysis の確定した仕様）。全体の値と、選んだ区分の値を取り違えないため |
| 内訳の「その他」 | 上位 3 件と「その他」。「その他」は Cross-filtering の選択にしない | 担当者と地域で、実際の区分の集合を明細へ渡す例を示す。「その他」は複数の区分の集合のため、1 つの値の選択（`CrossFilterSelection`）で表せない |
| 時系列の比較期間 | 時点の指標も、分析の条件の比較期間の区間（区間の最終日の値）と対応付ける。主要な差と詳細表は「同じ時点」 | 時系列は区間ごとの推移を比べ、主要な差は 1 つの時点を比べるため |
| 目標 | 1 か月の全体の期間だけ（終わった月）。比較の対象とは別のスイッチ | 模擬のデータの目標は月ごと（売上、月末の MRR、解約率の上限）。四半期の解約率と月の上限を比べない |
| 目標の線 | 時系列では MRR（月末の目標）だけに引く | 日別の売上や週の解約率と、月の目標を同じ軸で比べると誤認させる |
| 増減の内訳 | MRR を選んだ場合だけ、表で示す（Waterfall のグラフにしない） | 担当の指示書（Waterfall は資料の選択肢だけ） |
| 地域と担当者の選択肢 | `analytics.breakdown` の区分（この組織のデータに含まれる値）から作る | 分析の権限だけの利用者も選べる。メンバーの一覧（`members.view`）と顧客の担当者（`customers.view`）の権限に依存しない |
| 明細から業務の画面へ進むとき | 開いている明細（`open`）を閉じてから移る | 戻ったときに、Sheet ではなく表の行のボタンへフォーカスを戻す（Sheet が開く処理と、位置の復元が重ならない） |
| 縦軸 | 率と件数は 0 から。金額（MRR など）は値の範囲 | 0 からにすると MRR の変化が見えない。値の範囲は軸の目盛りで示す |

## 未対応の事項

| 事項 | 状況 |
| --- | --- |
| Reference Application への接続 | `analyticsRoutes` を用意した。App Shell、Sidebar、Strategic Dashboard からの移動、顧客の詳細と編集との接続は、Integration Review（08）が行う |
| 予測の値 | 模擬のバックエンドが予測を提供しないため、示さない（Page は予測を作らない） |
| 時間別の集計 | 提供していない（共通の契約 16 章） |
| 実機、スクリーンリーダー、実際のルーター | 未検証（公開前、Registry & Gallery で確かめる） |
