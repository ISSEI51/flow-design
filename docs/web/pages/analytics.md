# Analytics（Pages）

原因と根拠を分析する 3 種類の Reference Pages。Dashboard が「状況の把握」を担うのに対し、Analytics は「なぜ変化したか」「どこに問題があるか」を確かめ、具体的な対象（明細）と業務の操作へ進むことを担う。

- 状態は **Pages v0.1 確定**。初期実装は 2026-11-29。担当 03。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- ブランチ：`feat/pages-analytics`（基点 `82545a4`）
- 前提：[共通の契約](reference-contract.md)（特に 8 章の 03、9 章、11 章、19 章）、[Data Analysis](../patterns/data-analysis.md)（Metric Overview、Dashboard Layout、Analysis Filters、Period Comparison、Drill-down）

| Page | route の ID | 資料 | Registry のファイル（`registry/pages/analytics/`） | 個別のプレビュー |
| --- | --- | --- | --- | --- |
| Analysis Overview | `analytics.overview` | [analysis-overview.md](analysis-overview.md) | `analysis-overview.tsx` | `#/pages-analysis-overview` |
| Comparison Report | `analytics.comparison` | [comparison-report.md](comparison-report.md) | `comparison-report.tsx` | `#/pages-comparison-report` |
| Drill-down Detail | `analytics.drill-down` | [drill-down-detail.md](drill-down-detail.md) | `drill-down-detail.tsx` | `#/pages-drill-down-detail` |
| 共有の部品 | — | この資料 | `analytics-parts.tsx`（`"use client"`） | — |
| 共有の型と表示の関数 | — | この資料 | `analytics-format.ts`（React の部品を含まない。サーバーの側でも使える） | — |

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

### 共有の部品（`analytics-parts.tsx`）と、型と表示の関数（`analytics-format.ts`）

| 名前 | 内容 |
| --- | --- |
| `AnalyticsConditions` | ページ全体の条件：期間（`AnalysisPeriodFilter`）、比較（`ComparisonSelect`）、よく使う絞り込み（Popover）、その他の条件（Popover と解除できる Chip）、条件を外した知らせ（`notice`。`role="status"`） |
| `FilterPopover` | 絞り込みの Popover。開くたびに適用中の条件から始め、「適用する」でまとめて反映する（`useFilterDraft`）。選べない項目は、フォーカスできる無効のボタンと理由（`aria-describedby`） |
| `AppliedConditionsText` | 実際に集計した期間、条件、集計済みの時刻（期間を別に示す画面は `showRange={false}`）。絞り込みは制限がある場合だけ示し、「絞り込みなし」と書かない（条件の操作に「すべて」と見えている）。集計済みの時刻は `shownFreshness` で、表示中の結果の期間が集計の時刻の日付（組織のタイムゾーン）まで続く場合だけ示す。再取得の間や失敗で前の結果を示す表示（`staleLabel`）は変えない |
| `TrendChart` | 推移の折れ線（現在、集計の途中の区間、比較期間、目標を、線の種類、点、凡例、ラベルで区別。期間の一部だけを含む区間は線の上で区別しないため、ある場合だけグラフの上に「期間の境界で切られた区間は、期間の一部だけの値です。」を示し、Tooltip と表で区間を示す）と、同じ値の表（比べられない区間の理由、区間ごとの明細へのリンク）。縦軸は、率と件数は 0 から、時点の値（`zeroBased={false}`）は値の範囲。目盛りは切りのよい値で、文字の幅に合わせて軸の幅を決める |
| `BreakdownBars` | 内訳の横棒。すべての行の棒の全長をそろえる（明細へのリンクは棒の下）。行の選択（Cross-filtering。`aria-pressed`、補足は `aria-describedby`）と、明細へのリンク（Drill-down）を別の要素にする |
| `DetailTable` | 明細の表。Registry の Data Table（`DataTable`、`DataTableColumnHeader`、`DataTableRowTrigger`、`DataTablePagination`）を、並べ替えとページ送りを製品が行う方式（manual）で使う |
| `ValueText` | 値。欠損は `TableNoValue`（「—」と、読み上げの「データなし」） |
| `useLeaveLink`、`usePageRestore` | 明細へ進む直前の位置の記録（`captureAnalysisPosition`）と、戻ったときの復元（`useAnalysisPositionRestore`） |
| `AccessUnverified` | 最新の権限の再確認に失敗した間の知らせ（理由と「権限を再確認」）。3 つの画面が、`accessUnverified` を受け取った場合に、すべての領域の代わりに 1 つだけ置く |
| `withheld` | `accessUnverified` を受け取った場合に、領域の状態を、値のない状態に置き換える。領域の外（簡易の詳細、見出しの文、リンク）でも値を使わない |
| `Incomparable` | 比較できない場合の表示（「比較できません」と、参考の比較期間の値）。理由は繰り返さない |
| `RegionSelect` | 領域の操作の Select（指標、内訳の区分）。見出しの右に置く |
| `comparisonFor`、`unfairNote`、`includesToday` | 指標の種類に合わせた比較期間（時点の指標は「同じ時点」）。公平でない比較の理由は、表示中のデータの期間（今日を含むか）と比較期間の種類から作り、比較の条件の近くに 1 回だけ示す |
| `pairFormat`、`niceTicks`、`axisText`、`rangeText`、`filterText`、`conditionsLabel`、`regionError` | 表示の関数（並べる値の表記をそろえる、軸の目盛り、期間と条件の文、領域の失敗） |
| `RegionState`、`DrillRequest`、`AppliedConditions`、`SeriesPoint`、`BreakdownGroup`、`DetailColumn`、`AnalyticsMetricSpec`、`AnalyticsFilterField` | Page の間で共有する型 |

## データの契約

| 事項 | 契約 |
| --- | --- |
| 値の出所 | すべての値は、模擬のバックエンドの `analytics.values`、`series`、`breakdown`、`bridge`、`details`、`targets` の応答。画面に固定の数値を持たない |
| 期間と条件 | 表示する期間と条件は、応答の `meta`（実際に集計に使った値）。要求した値ではない |
| 集計の単位 | 日、週、月、四半期、年。`useAnalysisQuery` に `allowedGranularities: referenceGranularities` を渡す（時間別は提供していない） |
| 比較の方式 | 時点の指標（MRR、契約企業数）は「同じ時点」（比較期間の最終日）。累積の指標と率は、分析の条件の方式（途中の期間は同じ経過日数、それ以外は暦の期間。`defaultBasis`）。route の `basis` は、暦の期間、同じ経過日数、同じ曜日だけを受け付け、最初の値を保って URL に書き続ける（同じ経過時間は、日付の単位のデータでは成り立たないため受け付けない） |
| 公平でない比較 | 今日を含む期間は、集計の途中の値と比較期間の確定した値を比べることになる。増減を示さず、理由を 1 回だけ示す |
| 欠損 | `null` は「—」（データなし）。0 と区別する。期間がデータの範囲の外を含む場合は、注意を示す |
| 「その他」 | 上位 3 件と「その他」（Registry の `groupOther`。1 件だけを「その他」にしない）。「その他」の値と率の分母は、含まれる区分の集合の条件でサーバーが集計し直す（率と、重なりのある数を足し合わせない）。値が欠損した区分は、「その他」がある場合はその集合に含め、ない場合は区分のまま「データなし」と示す（欠損した区分だけで「その他」を作らないため、`includeSkippedInOther` は使わない） |
| URL から読み取った条件 | この組織のデータにない地域と担当者は外し、外したことを知らせる（黙って広い条件にしない）。明細の `dimension` と `members` の片方だけがある URL は、不正な条件として示す |
| 明細 | `analytics.details` に、集計に使った指標、期間、条件、選んだ区分（`member`）を渡す。区分が条件と重ならない場合は `conflict`（全件にしない）。閲覧の権限がない行はサーバーが除き、`hiddenCount` で件数を示す（方針が `hide` の場合は `null`） |
| 権限 | 画面は `analytics.view`。明細と、明細へのリンクは `analytics.view` と `customers.view`。編集のリンクは `customers.edit`。認可の再確認の間は、各領域の値を表示しない（「権限がない」とは示さない）。再確認に失敗した場合は「最新の権限を確認できませんでした」と「権限を再確認」を、隠した領域の場所に 1 つだけ示す（`accessUnverified`）。見出し、条件、検索欄は動かさない。`accessUnverified` を渡している間、画面は受け取った値を使わない。それでも、製品は、確認できていない値と、絞り込みの選択肢に含まれる氏名を渡さない。値が戻ったときの位置とフォーカスは、[独自に判断した事項](#独自に判断した事項)に示す |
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

URL に入れるもの：期間、比較、比較期間、比較の方式（受け取った場合）、集計単位（手動で選んだ場合）、絞り込み、内訳の区分、指標、表示の方式、目標との比較、明細の並び順とページと件数と開いている明細。URL に入れないもの：明細の検索語（`router.records`）、内訳の選択（Cross-filtering。`router.records`）、スクロールとフォーカス。

内訳の選択は、利用者が決めた条件（解決した期間、比較、絞り込み）、組織、内訳の区分が変わったら解除する。集計済みの時刻とデータの版は含めない（時計が進んだだけで解除しない）。

## 検品

| ファイル | 内容 |
| --- | --- |
| `preview/tests/pages-analytics-logic.spec.ts` | route の条件と分析の条件の変換、明細の移動先の往復、時点の指標の比較期間、「その他」の再集計、明細と集計の整合、区分の衝突、週の始まりと会計年度の区間、期間の境界で切られた区間の合計、時間別の区間の拒否（Node.js。desktop だけ） |
| `preview/tests/pages-access-recheck-return.spec.ts` | 知らせを示さずに成功した権限の確認の後の位置（3 つの画面と 2 つのダッシュボード。範囲の 35 %、70 %、700px）、確認の間の利用者の操作の後は動かさないこと、確認の間と後のフォーカス（同じ操作、グラフ、Skeleton が覆った操作、利用者が選んだ操作、失敗した確認）、確認の間の主要な指標の高さ（明細へのリンクの場所）、h1 のない Sheet の中の `RecheckReturn`、同じ名前の操作がある行のフォーカス、横にスクロールする表の横の位置（検品用の画面と、390px の 5 つの画面）、再取得の間に止めた操作のフォーカス（内訳のボタン、明細の次のページと表示件数）、知らせを示している間に押した要素（自分で外れた操作、`root` を含まない Dialog の中の再確認） |
| `preview/tests/pages-analytics-overview.spec.ts` | 主要な指標と明細の件数を模擬のバックエンドと照合、条件の分離と URL、Cross-filtering の適用範囲、Drill-down と戻ったときの復元（フォーカスとスクロール）、「その他」の明細、A → B → A（データを変え、古い応答を後から解放）、独立した領域の失敗と再試行、再試行の後のフォーカス（最初の取得の失敗、1 つの領域の失敗、権限の再確認の失敗。利用者が移したフォーカスは動かさない）、権限（閲覧できない明細の件数、件数を示さない方針、明細の権限の喪失、画面の権限の喪失、再確認の間と再確認の失敗）、再確認に失敗した後の位置とフォーカス、`accessUnverified` の間に製品が値を渡した場合に示さないこと（`?registry-only`。プレビューだけの補助を使わない）、URL の条件を外した知らせと比較の方式の維持、公平でない比較の理由、範囲の外の期間、キーボードでの内訳の選択と解除 |
| `preview/tests/pages-analytics-comparison.spec.ts` | 実際の期間と比較の方式、値の照合、公平でない比較（理由は 1 回）、使えなくなった比較を変えないこと、目標（1 か月だけ、0、未設定、絞り込みの間は選べない）、MRR の増減の内訳、比較期間の明細と戻ったときのフォーカス |
| `preview/tests/pages-analytics-drill-down.spec.ts` | 見出しの条件と件数、率の明細と母集団、衝突と不正な区分、区分の指定が不完全な URL、URL の条件と検索語（入力が止まってから適用）、Sheet から顧客の詳細へ進み戻ったときの復元、見つからない明細と削除された明細とフォーカス、取得の失敗と再試行 |
| `preview/tests/pages-analytics-ssr.spec.ts` | 3 つの Page の SSR と Hydration（固定の props）、個別のプレビューの枠の最初の描画（保護された領域を描画しない） |
| `preview/tests/pages-analytics-screenshots.spec.ts` | スクリーンショット（Desktop 1280・1440・320、Pixel 7、WebKit デスクトップ・iPhone 15）。横スクロールがないことも確かめる |

```sh
PREVIEW_TEST_PORT=5483 npx playwright test -c preview/playwright.config.ts tests/pages-analytics --workers=3
```

- `pages-analytics-overview.spec.ts` の検証用の操作（枠の `VerificationPanel` の details）は、推移、内訳、明細の取得が終わってから開き、開いたことを確かめる（`openVerify`。主要な指標は、応答を保留する検品があるため待たない）。取得中の表示と取得した内容は高さが違い、押下の途中（mousedown の後、mouseup の前）で明細の取得が終わると、details が下へ動き、click は summary に届かない。macOS で明細の応答を保留して測ると、details は 107〜391px 動き（画面の大きさと実行で異なる）、8 回のうち 7 回は開かなかった（動かなかった 1 回だけ開いた）。Profile Settings（課題 40、[settings.md](settings.md)）と同じ仕組み。

## 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| hook を Page の中に置かない | `useAnalysisQuery`、`useBrowseData`、`useCrossFilter`、`useAccess` は製品が持ち、結果を props で渡す | 共通の契約（reference-contract.md 12 章）の「Page には backend、router、scope を渡さない」。取得の条件（分析の条件）と取得を同じ側に置く |
| Analysis Overview の題材 | 解約と顧客の維持（解約率、解約した企業、解約した月額、MRR） | 担当の指示書。MRR は、解約の影響を全体の規模と比べるために含める |
| Overview の推移に比較期間の線を重ねない | 推移は現在の期間だけ。比較期間の線は Comparison Report が持つ | 画面の役割を分ける（Overview は原因の分析、比較は Comparison Report） |
| 内訳の選択の適用先 | 推移と明細。主要な指標には適用しない（その旨を示す） | 主要な指標の連動は製品の選択（Data Analysis の確定した仕様）。全体の値と、選んだ区分の値を取り違えないため |
| 内訳の「その他」 | 上位 3 件と「その他」。「その他」は Cross-filtering の選択にしない | 担当者と地域で、実際の区分の集合を明細へ渡す例を示す。「その他」は複数の区分の集合のため、1 つの値の選択（`CrossFilterSelection`）で表せない |
| 時系列の比較期間 | 時点の指標も、分析の条件の比較期間の区間（区間の最終日の値）と対応付ける。主要な差と詳細表は「同じ時点」 | 時系列は区間ごとの推移を比べ、主要な差は 1 つの時点を比べるため |
| 目標 | 1 か月の全体の期間だけ（終わった月）、絞り込みのない場合だけ。比較の対象とは別のスイッチ | 模擬のデータの目標は、組織の全体の月ごとの値（売上、月末の MRR、解約率の上限）。四半期の解約率と月の上限を比べない。絞り込んだ値と組織の全体の目標を比べない |
| Comparison Report の指標 | MRR、契約企業数、売上、解約した企業、解約率の 5 個 | 主要な差を 1 行に収め、3〜5 個の目安に合わせる |
| 明細の検索 | Registry の `DataTableSearch`（IME の変換中は適用しない）。入力が 300ms 止まったら適用する | search-and-filter.md の確定した仕様 |
| 明細の表の列の順 | 会社名、金額、日付、プラン、契約期間、地域、担当者 | 狭い画面でも、指標に関わる金額と日付が先に見える |
| 目標の線 | 時系列では MRR（月末の目標）だけに引く。色は `chart-4`（紫）の破線とラベル | 日別の売上や週の解約率と、月の目標を同じ軸で比べると誤認させる。Pattern では予測に `chart-3` の破線を使うため、予測と区別する |
| 認可の再確認に失敗した間の領域 | すべての領域の代わりに、「最新の権限を確認できませんでした」と「権限を再確認」を 1 つだけ、最初の領域の場所に示す（3 つの画面に `accessUnverified` を渡す）。前の失敗（領域の取得の失敗など）は、確認できるまで示さない | 画面の上部に加えると、見出しと条件が下へ動く（390px で 169px、1440px で 148px）。値を隠した場所に示せば、残る内容は動かない。ダッシュボード、顧客、メンバー、ロールの画面と同じ規則になり、同じ理由を領域ごとに繰り返さない（以前は最大 5 個の `role="alert"`）。見出しの横の短い表示と Popover は、値を残す再取得の失敗（Dashboard Layout の「更新失敗」）だけに使う |
| 認可の再確認の間と後の、位置とフォーカス | 再確認の間（`accessChecking`。v0.1.3 の次の版から）に、フォーカスのあった要素が外れたら h1 へ移し、知らせを示さずに成功したら元の操作へ戻す。利用者が操作せずに値が戻った場合は、隠す前と同じ領域の同じ場所を見せる（[list-and-detail.md](../patterns/list-and-detail.md) の `RecheckReturn`）。スクロール、フォーカスの移動、条件の変更、「権限を再確認」の後は動かさない。知らせとの置き換えでフォーカスのあった要素が外れたら、h1 へ移す | 知らせは内容より短いため、ブラウザは位置を保てない。隠した領域の高さを残せば保てるが、知らせの下に 1,000px を超える空白ができる。スクロールの量ではなく領域の見出しからの距離で戻すのは、値が変わって上の領域の高さが変わることがあるため |
| URL の条件の正規化 | 最初の表示で、解釈した条件を URL に書き直す。外した値と、使えない比較の方式は知らせる。知らせは、利用者が条件を変えたら消す | 解釈するときに捨てる値を URL に残さない（共通の契約 11 章）。組織の切り替えや共有で、外した値をもう一度適用しない |
| 増減の内訳 | MRR を選んだ場合だけ、表で示す（Waterfall のグラフにしない） | 担当の指示書（Waterfall は資料の選択肢だけ） |
| 地域と担当者の選択肢 | `analytics.breakdown` の区分（この組織のデータに含まれる値）から作る | 分析の権限だけの利用者も選べる。メンバーの一覧（`members.view`）と顧客の担当者（`customers.view`）の権限に依存しない |
| 明細から業務の画面へ進むとき | 開いている明細（`open`）を閉じてから移る | 戻ったときに、Sheet ではなく表の行のボタンへフォーカスを戻す（Sheet が開く処理と、位置の復元が重ならない） |
| 縦軸 | 時点の指標（MRR、契約企業数）は値の範囲。期間の合計（金額を含む）と率は 0 から | 時点の値を 0 からにすると、変化が見えない。期間の合計は 0 からの量として読む。値の範囲は軸の目盛りで示す |
| 組織の切り替えと条件 | 切り替えた先の組織のデータにない条件は外し、知らせる。元の組織に戻っても、外した条件は戻さない | 最初の表示で URL を書き直すため（捨てた値を URL に残さない）。組織ごとに条件を記録して戻す方式は、Reference Application（08）で判断する |

## 独立レビューの記録

実装に関与していないレビュー担当（3 つの観点。サブエージェント）が、差分と仕様の場所だけを受け取って確かめた。

### 1 回目（対象：`82545a4..5ea716a`）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A：安全性、状態、データの整合 | 0 | 0 | 5 | 4 |
| B：UI/UX、アクセシビリティ | 0 | 3 | 12 | 11 |
| C：Registry との責務の分離、再利用、検品 | 0 | 2 | 7 | 9 |

High（5 件。すべて修正した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| B-H1 | Comparison の MRR の推移の縦軸が 0 から始まり、線が重なり、軸の文字が欠ける | 時点の指標は値の範囲の軸。切りのよい目盛り。軸の幅を文字から決める。目標の線を説明の文に加えた |
| B-H2 | 内訳の棒の全長が、右のリンクの文字の長さで行ごとに違う | リンクを棒の下に置き、全長をそろえた |
| B-H3 | 「比較できません」の長い理由（開発者向けの文）が、表と指標のすべてに出る | 理由は比較の条件の近くに 1 回だけ（自分の文）。表と指標には短い文。Registry の文は報告 |
| C-R01 | URL の不正な条件を外したことを、画面に知らせていない | `notice` を `AnalyticsConditions` の `role="status"` に示す。検品を追加 |
| C-R02 | 明細の表、並べ替え、検索、ページ送りを、Data Table を使わずに作り直している | `DataTable`、`DataTableColumnHeader`、`DataTableRowTrigger`、`DataTablePagination`、`DataTableSearch` に置き換えた。検索は入力が 300ms 止まったら適用 |

Medium（24 件）：A-F1（再確認の間に「権限がない」と示す）、A-F2（再確認の失敗で読み込み中のまま）、A-F3（比較の方式が URL から消える）、A-F4（C-R01 と同じ）、A-F5（絞り込んだ値と組織の目標を比べる）、B-M2〜M12（条件の文、見出しの重複、比較へのリンクの位置、部分の区間、再取得の間の集計単位、解除の後のフォーカス、件数の読み上げ、行のボタンの補足、同じ名前のリンク、表の列の順、検索の文言）、C-R03〜R09（固定の文言と値、軸の表記、比べられない区間、同じ経過時間、A → B → A の検品の強さ、SSR の照合、欠けている検品）を修正した。B-M1（`AnalysisRegion` の狭い画面の余白）は Registry の Pattern の挙動のため、Orchestrator に報告し、未対応の事項に記録した。

Low（24 件）：A-F6〜F9、B-L1〜L11、C-R10〜R18 のうち、表記の揺れ、目盛り、並び順の名前、Comparison の指標の数、スイッチの名前、「適用する」、無効の理由の関連付け、衝突の文、繰り返しの文、`TableNoValue` の再利用、`"use client"` のない関数のファイル、`groupOther` の戻り値を書き換えない、分母の取得の失敗、リンクの名前、取得した時刻（型から外した）、固定の件数の照合、`leave` の 2 回の呼び出しを修正した。C-R17（狭い画面の絞り込みの Popover）は未対応の事項に記録した。B-L11 のうち、狭い画面の操作の大きさ（`size="sm"`）は、Registry の Analysis Filters の部品（`AnalysisPeriodFilter`、`GranularitySelect`）と同じ大きさにそろえるため、変えていない。

### 2 回目（対象：`82545a4..6ae8e94`。1 回目の修正の確認。新しいレビュー担当）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A：安全性、状態、データの整合 | 0 | 0 | 2 | 7 |
| B：UI/UX、アクセシビリティ | 0 | 1 | 5 | 10 |
| C：Registry との責務の分離、再利用、検品 | 0 | 0 | 4 | 11 |

High（1 件。修正した）：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| B2-01 | 1 回目の修正で入った文「期間の合計と率は、増減を示しません」と「時点の指標は〜を比べます」が、時点の指標も比べられない場合に矛盾する | 公平でない比較期間の種類（期間の合計と率、時点）から文を作る。時点の指標も比べられない場合は「時点の指標は〜」の行を出さない。判断は表示中のデータの期間で行う（A2-L1 も同時に解消）。検品で文を固定した |

Medium（11 件。修正した）：A2-M1（認可の再確認の間に、明細の検索欄と Sheet が外れ、フォーカスを失う。検索欄を取得の状態にかかわらず置き、Sheet を開いたままにする）、A2-M2（外した条件が URL に残り、組織を切り替えると再び適用され、解除できない。最初の表示で URL を書き直す。データが 1 つの地域だけの組織では、その地域の条件を「制限なし」として扱う）、B2-02（表と指標に短い理由を 13 回繰り返す。「比較できません」だけにした）、B2-03（白抜きの点を 2 つの意味で使う。集計の途中の区間だけに付け、期間の一部の区間は Tooltip と表で示す）、B2-04（権限の不足と区分の衝突を赤で示す。`failure.kind` の `restricted` を warning にした）、B2-05（状況に合わない線の説明。該当する線がある場合だけ、グラフの表示でだけ示す）、R2-01（明細の並べ替えが、すべての列で降順から始まる。`sortDescFirst` を列ごとに渡し、検品で固定した）、R2-02（指標を変えた直後の再取得の間、前の指標の値を新しい指標の書式で描く。表示中のデータの指標の書式で描き、条件の文に指標の名前を含めた）、R2-03（検索の検品が偽陽性。一部の名前だけに一致する語で、件数を照合し、IME の変換中に検索しないことを確かめる検品を加えた。表示する検索語を、取得に使った語にした）、R2-04（グラフの値と増減の内訳の合計を照合していない。推移の表の値と系列の応答、内訳の和と期末を照合した）。B2-06（`AnalysisRegion` の狭い画面の余白）は、1 回目の B-M1 と同じ Registry の事項で、未対応の事項に記録した。

Low（28 件）：A2-L1〜L7、B2-07、B2-08、B2-10、B2-12〜B2-16、R2-05〜R2-15 を修正した（理由の文を表示中のデータで判断、認可を確認できていない間に担当者の氏名を示さない、外した比較の方式を知らせる、再確認の失敗を読み込み中と示さない、明細の画面の権限がない場合の文、適用した検索語、目標の列を表示中のデータで決める、推移の表のリンクの名前、内訳の最大の幅、`dl` の子要素、無効のボタンの幅、時点の値の表記、文言、知らせの句点と消去、目標の線の色、A → B → A の途中の照合、明細の再取得の間の条件の文、`data-testid` を動作に使わない、`"use client"` のファイルから関数を export しない、列の定義の再作成、資料、Data Table の 0 件の表示、表示中の結果のページの件数、会計年度の検品、空の行）。B2-09（幅 320px で「差」の列が横スクロールの外）と B2-11（無効の目標のスイッチのフォーカス）は、未対応の事項に記録した。

### 3 回目（対象：`6ae8e94..629e939` を中心に、`82545a4..629e939`。新しいレビュー担当）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A：安全性、状態、データの整合 | 0 | 0 | 6 | 4 |
| B：UI/UX、アクセシビリティ | 0 | 0 | 4 | 8 |
| C：Registry との責務の分離、再利用、検品 | 0 | 0 | 5 | 8 |

Critical と High はなかった。Medium（重なりを除いて 9 件）はすべて修正した：

| 指摘 | 対応 |
| --- | --- |
| 権限の不足、区分の衝突、不完全な区分の指定が、まだ赤で示される（B3-01、R3-01、AR3-04） | 製品が渡す制限の失敗に `kind: "restricted"` を付け、`staticRegion` では必須にした。検品で `data-variant` を固定した |
| 開いている明細の Sheet が、取得の失敗と権限の確認の失敗でも「読み込み中」のまま（B3-02、R3-02、AR3-02） | 失敗の間は「明細を表示できません」と理由。読み込み中は 200ms 遅らせた Skeleton（Registry の `Skeleton`、`LoadingReveal`） |
| Sheet の内容が外れると、その中のフォーカスを失う（B3-03） | 内容が外れたら、Sheet の見出しへフォーカスを移す（body に残さない）。確認の後はフォーカスを動かさない |
| 権限の確認に失敗した間、同じ理由が繰り返され、「ほかの領域は表示しています」「取得できません」と事実と異なる文が出る（B3-04、AR3-03） | 製品が失敗の内容を渡した場合は、決まった文で補わない。主要な指標は並べない。各領域は短い 1 行 |
| 取得の失敗で、明細の検索欄が外れ、フォーカスを失う（R3-03、AR3-01） | 検索欄を明細の領域の外に置いた |
| 検品が、名前どおりの内容を確かめていない（R3-04、AR3-08） | Sheet を開いたままの再確認、失敗の間の検索欄、IME の変換中の文字が要求に含まれないこと（別の文字で確かめる）を検品にした |
| 資料と図が実装と異なる（R3-05） | 資料と図を直し、図を生成し直した |
| 指標を変えた直後の再取得の間、内訳と明細の「表示中」の文に指標の名前がない（AR3-05） | すべての指標ごとの領域の条件の文に、表示中の結果の指標の名前を加えた |
| 認可の確認中に、選んだ区分（担当者の氏名）と、担当者の ID が表示される（AR3-06、B3-05、R3-09） | 確認中は、選んだ区分の名前と担当者の選択肢を「（権限を確認しています）」に置き換える（確認に失敗した間は「権限を確認できていません」） |

Low のうち、目標の線の説明と値（B3-07）、比較できない場合の比較期間の値（B3-08）、外した条件の理由ごとの文（B3-09）、「差」の列の右寄せ（B3-10）、検索結果 0 件の「検索をクリア」（B3-11）、Registry の `Skeleton`（B3-12）、検索の待ち時間の依存（R3-06）、新しいタブで開く操作で位置を記録しない（R3-08）、字下げ（R3-11）、Comparison の期間の行で現在の条件を混ぜない（AR3-09）を修正した。次は未対応の事項に記録した：区間が 1 つだけの推移の点（R3-07）、Registry の Page の固定の文の一部（R3-10）、Switch の `focusableWhenDisabled`（R3-12。Base UI の Switch にこの指定はない）、組織を切り替えて戻ったときの条件（AR3-07。独自判断に記録）、Data Table の並べ替えの知らせ（AR3-10。Registry の部品。開発の環境の StrictMode によると推測）。

### 4 回目（対象：`629e939..38820a5`。3 回目の修正の確認。3 つの観点をまとめて、新しいレビュー担当）

Critical 0 件、High 0 件、Medium 2 件、Low 6 件。3 回目の Medium 9 件のうち 8 件は直っていることを確かめた。

| ID | 重要度 | 指摘 | 対応 |
| --- | --- | --- | --- |
| D4-01 | Medium | 3 回目の修正で入った回帰：検索の待ち時間（300ms）の間に並べ替えや明細を開くと、検索の適用のときに、入力した時点の条件で上書きされる | 待ち時間の後に使う条件を、その時点の最新の値にした。Playwright の時計で待ち時間を進める検品を加え、修正前の実装で失敗することを確かめた |
| T4-01 | Medium | IME の検品が、待ち時間より短い間に確定するため、IME の処理が壊れても成功する | 変換中の文字のまま、時計で待ち時間を超えて進め、要求に含まれないことを確かめる。IME の処理を外した実装で失敗することを確かめた |
| D4-02、D4-03 | Low | 確認に失敗した間の文の不一致。確認中の担当者の名前が同じ文で並ぶ | 文を分けた。担当者は「担当者 1（権限を確認しています）」のように区別する |
| T4-02 | Low | 失敗の検品の手順で、再試行の前に検索語が変わる | 再試行してから検索語を消す |
| D4-04 | Low | 目標の線の説明に、テーマで変わる色の名前を書いている | 色の名前を書かず、線の種類とラベルで示す |
| D4-05 | Low | Comparison の期間の行で、比較期間の状態から指標の種類を判断している | 指標の定義の種類（時点、期間の合計と率）で分ける |
| D4-06 | Low | 集計の文脈の取得の失敗（権限の不足、不正な条件）を赤で示す | 制限は warning にした |

### 5 回目（対象：`38820a5..d7a075f`。4 回目の修正の確認。3 つの観点をまとめて、新しいレビュー担当）

Critical 0 件、High 0 件、Medium 0 件、Low 5 件。4 回目の Medium 2 件（D4-01、T4-01）が直っていることを、レビュー担当が修正前の実装に戻して確かめた（どちらの検品も失敗した）。Playwright の時計（`page.clock`）の使い方は、既存の規則（固定の待機をしない、page-errors.ts の監視）と矛盾せず、業務の時刻（模擬の時計）にも影響しないことを確かめた。

Low 5 件はすべて修正した：検索の待ち時間の検品で時計を止める（R5-01。時計を止めないと、操作が遅い環境で回帰を検出しない。修正前の実装で失敗することを確かめた）、待ち時間の間に明細を開く場合と、検索の適用で 1 ページ目に戻ることの検品（R5-02）、画面の入口の失敗の文（R5-03。ほかの領域を表示していないため、領域の失敗の既定の文を使わない）、入口の制限を注意で示すことと、確認に失敗した間の選んだ区分の名前の検品（R5-04）、時点の指標だけを渡す製品での Comparison の期間の行（R5-05）。

## 未対応の事項

| 事項 | 状況 |
| --- | --- |
| Reference Application への接続 | `analyticsRoutes` を用意した。App Shell、Sidebar、Strategic Dashboard からの移動、顧客の詳細と編集との接続は、Integration Review（08）が行う |
| 予測の値 | 模擬のバックエンドが予測を提供しないため、示さない（Page は予測を作らない） |
| 時間別の集計 | 提供していない（共通の契約 16 章） |
| 実機、スクリーンリーダー、実際のルーター | 未検証（公開前、Registry & Gallery で確かめる） |
| 狭い画面の絞り込み | Popover のまま（search-and-filter.md は、モバイルでは Sheet か Drawer を求める）。Popover を開いた状態の幅 320px の表示は、確かめていない。Sheet への切り替えは、Integration Review（08）で横断して判断する |
| Registry の文言（解消済み） | `comparisonRange` の理由の文にあった開発者向けの案内「（集計済みの時刻を渡すと、同じ経過時間で比べられます）」は、Dashboard（PR #10）の共通の変更で削除され、main（649a529）に入った。取り込みの後、自グループの検品をやり直した。Analytics の画面は、引き続き自分の文で理由を示す |
| Registry の余白（報告） | `AnalysisRegion` は、更新中の表示の場所を見出しの右に常に確保するため、狭い画面で、領域の操作の位置がずれ、操作のない領域の見出しの下に 1 行の空白ができる（Orchestrator に報告） |
| 夏時間 | 模擬の組織は日本時間で、夏時間がない。夏時間の区間は Registry（Data Analysis）の検品で確かめている |
| 幅 320px の比較の表 | 分類別の差と詳細表の「差」の列は、幅 320px では横スクロールの外に出る（390px では見える）。列を 1 つにまとめる表示は、Integration Review（08）で横断して判断する |
| 無効の「目標と比べる」スイッチ | 理由を `aria-describedby` で関連付けているが、無効のスイッチはフォーカスできない。Base UI の Switch には `focusableWhenDisabled` がないことを確かめた。理由の文は見えるように置いている。Registry の Switch の対応は、Orchestrator に報告する |
| 区間が 1 つだけの推移 | 折れ線は点を描かないため、区間が 1 つだけの推移（1 日の期間）と、前後が欠損の区間は、グラフに線が出ない。値は表の表示と Tooltip で確かめられる |
| Registry の Page の固定の文 | 範囲の外の期間の文（「0 として数えません」）と、閲覧できない明細の文（「集計の値には含まれます」）は、共通の契約（9 章）の規則を前提にした文で、Page に固定している。製品の方針が異なる場合に props で変えられるようにするかは、Registry & Gallery で判断する |
| WebKit（iPhone 15）の期間の選択 | 2 回目のレビュー担当の実行で、`pages-analytics-overview.spec.ts` の条件の分離の検品が、1 回だけ時間切れになった（期間の Select の一覧が開かなかった）。同じ検品の 3 回の再実行と、実装担当の全 project の実行では成功した。原因は確かめていない |
