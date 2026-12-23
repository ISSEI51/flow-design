# Drill-down Detail

分析で選んだ指標、期間、条件、区分の明細を確かめ、顧客の詳細と編集へ進む画面。

- 状態は **Pages v0.1 確定**。初期実装は 2026-11-29。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- Registry：`registry/pages/analytics/drill-down-detail.tsx`（`DrillDownDetail`）
- route：`analytics.drill-down`（必須：`metric`、`from`、`to`。条件、`dimension`、`members`、`source`、`sort`、`desc`、`page`、`size`、`open`）
- 個別のプレビュー：`#/pages-drill-down-detail`（`preview/src/reference/pages/analytics/drill-down-screen.tsx`）
- グループの資料：[analytics.md](analytics.md)

## 目的と利用者

| | 内容 |
| --- | --- |
| 目的 | 集計の値を構成する具体的な顧客と契約を確かめ、業務の対応（顧客の詳細、編集）へ進み、元の分析に戻る |
| 利用者 | Analysis Overview、Comparison Report（統合の後は Strategic Dashboard）から進む人（`analytics.view` と `customers.view`） |

## 条件の引き継ぎ

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-analytics-drill-dark.svg">
  <img alt="明細の条件は、集計に実際に使った値の積集合にする。実際の期間（応答の meta の期間。相対期間も固定の日付）、ページ全体の条件（プラン、地域、契約期間、担当者）、内訳の選択（推移と明細にだけ適用）、選んだ区分（区分の集合。「その他」は含まれる区分）を合わせて、analytics.details にそのまま渡す。重なる場合は明細を示し、件数と指標の値・母集団の違いを示し、閲覧の権限がない明細は除いて方針に従い件数を示す。重ならない場合は対象なし（conflict）で、全件の明細にしない。" src="../../diagrams/pages-analytics-drill-light.svg">
</picture>

- 元の画面が実際に集計した期間（固定の日付）、条件、選んだ区分を、そのまま模擬のサーバーに渡す。画面は条件を書き換えない。
- 「その他」から進んだ場合は、含まれる区分の集合（`members`）で絞り込み、見出しに区分をすべて示す。
- 引き継いだ条件と区分が重ならない場合は、全件の明細にせず、対象がないことを示す。
- 不正な条件（この組織にない担当者など）は、サーバーが 422 で拒否する。再試行を置かず、元の分析へ戻る操作を残す。
- 区分の名前（`dimension`）と区分の値（`members`）の片方だけがある URL は、不正な条件として示す（区分なしの全件にしない）。

## 構成

| 順 | 部分 | 内容 |
| --- | --- | --- |
| 1 | Breadcrumb | 元の分析の画面 › 指標の明細（分析の階層だけ。条件は繰り返さない） |
| 2 | 見出し | 元の指標の名前と定義、実際の期間、分析の画面の絞り込み（「絞り込み（…）」。制限がある場合だけ）と内訳で選んだ区分（「選んだ区分：」）を分けて、集計の時刻（期間が集計の時刻の日付まで続く場合だけ）。1 行が表す単位（契約、顧客）は、一覧の見出し（「顧客の一覧」）で示し、見出しでは繰り返さない |
| 3 | 件数と母集団 | 明細の件数。率の指標は分母と、明細が分子であること。時点の指標は最終日の値であること。期間の合計の指標の値は、件数と異なる場合（検索で絞った場合を含む）と、件数の指標でない場合（金額など）だけ示す。閲覧の権限がない件数（方針で示さない場合は「権限がある明細だけ」） |
| 4 | 検索 | 明細の領域の外に置く（取得の失敗、認可の再確認の間も入力とフォーカスを失わない）。Registry の `DataTableSearch`（IME の変換中は適用しない）。名前と対象は製品が渡す（`search.label`）。入力が 300ms 止まったら適用する（製品）。検索語は URL に入れない |
| 5 | 表 | Registry の Data Table。並べ替えの見出し（`DataTableColumnHeader`。`aria-sort` と読み上げ）、会社名のボタン（`DataTableRowTrigger`）と行で簡易の詳細、ページ送りと表示件数（`DataTablePagination`。件数の選択肢は製品が渡す）。件数は `aria-live` で読み上げる |
| 6 | 簡易の詳細 | 非モーダルの Sheet（狭い画面では画面の幅）。項目、前後の明細、顧客の詳細と編集へのリンク。取得の間（認可の再確認を含む）も開いたままにし、内容が外れたら見出しへフォーカスを移す |

最大幅は 1440px（`wide`）。表が中心の画面だが、分析の画面と同じ幅にし、移動の前後で表の幅を変えない。

## 依存する Components と Patterns

Components：Breadcrumb、Data Table（`DataTable`、`DataTableSearch`、`DataTableColumnHeader`、`DataTableRowTrigger`、`DataTablePagination`）、Button、Sheet。Patterns：Page Layout、Page Header、Analysis Region、Metric Overview（`MetricDefinition`）、Drill-down（`DrillDownLink`、位置の記録と復元）、List & Detail（`getRecordNeighbors`）、Data States。

## 状態

| 状態 | 表示 |
| --- | --- |
| 最初の読み込みと再取得 | Analysis Region の状態。ページ送りは再取得の間、操作を受け付けない。製品が `context`（今日の日付と集計のタイムゾーン）を渡すと、期間が今日を含む場合に、見出しの集計の時刻の文の場所を、最初の結果が届く前から Skeleton で確保する（検索欄を動かさない）。最初の取得に失敗した場合は、Skeleton を残さず、時刻の場所に「集計の時刻：未取得」/ "Data time: not loaded" を示す（結果の時刻と読まれない文。同じ大きさの場所に収める）。再取得の間（検索、ページ送り、データの変更）は、「更新中」と同じ 200ms の後から時刻を見せず（読み上げない）に同じ大きさの場所を残し、結果が届くと新しい時刻が同じ場所に戻る（v0.1.2） |
| 区分の衝突 | 「選んだ区分は、分析の絞り込みと重なりません」（全件にしない。検索欄を置かない） |
| 検索の結果 0 件 | 「「〇〇」に一致する明細はありません」（未登録と区別する） |
| 取得の失敗 | 再試行。元の分析へ戻る Breadcrumb と、検索欄（領域の外）は残る。開いている明細の Sheet は「明細を表示できません」 |
| 開いている明細が結果にない | Sheet に「この明細は、表示中の結果にありません」。閉じると、表の見出しへフォーカスを戻す |
| 認可の再確認の失敗 | 明細の領域の代わりに理由と「権限を再確認」を示す（`accessUnverified`。[analytics.md](analytics.md)）。Breadcrumb、見出し、検索欄は動かさない。開いている明細の Sheet は「権限を確認できるまで、表示しません」。閉じると、ページの見出しへフォーカスを移す |
| 期間に集計できる範囲の外の日 | 注意を示す。累積の値と率は「—」 |
| 権限がない | 画面に Access State。編集の権限がない場合は、編集のリンクを置かない |

## 戻る操作と復元

- 元の分析へ：アプリの中から開いた場合は履歴を戻る（元の画面が条件と位置を復元する）。直接開いた場合は、同じ期間（固定の日付）と条件の元の画面へ移る。
- 顧客の詳細と編集へ：開いている明細を閉じ、位置と検索語を記録してから移る。戻ると、検索語、並び順、ページ、スクロールを復元し、開いていた行のボタンへフォーカスを戻す。

## アンチパターン

- 区分の衝突を、条件を外した全件の明細にする。「その他」を表示の文字で絞り込む。
- 明細の件数と指標の値が異なる理由を示さない（率の分母、閲覧の権限、顧客と契約の単位）。
- 閲覧の権限がない行を、クライアントで隠す。
- 検索語（氏名、メールアドレスに一致しうる）を URL に入れる。
- 狭い画面で、分割表示（Split View）を強制する。

## 製品の責務

明細の定義（指標ごとの行と金額、日付の意味）、閲覧の権限と件数の公開の方針、検索の対象、業務の画面への移動先。

## 検品の例

`pages-analytics-drill-down.spec.ts`（[analytics.md の「検品」](analytics.md#検品)）。
