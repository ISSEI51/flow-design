# Data Table

多くのデータから必要な行を見つけ、判断し、次の操作へ移るための一覧。TanStack Table と、[Table](table.md)、Checkbox、Input、Select、[Pagination](pagination.md) を組み合わせる。

| | |
| --- | --- |
| 実装 | [`registry/components/ui/data-table.tsx`](../../../registry/components/ui/data-table.tsx) |
| 元にした実装 | shadcn/ui の Data Table の手順（TanStack Table を使う） |
| 状態 | v0.1 確定 |

Data Display に共通する判断基準は [data-display.md](data-display.md) にまとめている。

## 1. Purpose

ユーザーが、検索、絞り込み、並べ替えで必要な行を見つけ、詳細を確認し、選んだ行にまとめて操作できるようにする。表示すること自体ではなく、発見、判断、次の操作までの負荷を減らすことを目的にする。

## 2. Usage

- 1 つの万能なコンポーネントにはしない。製品は TanStack Table の `useTable` で表の状態を持ち、画面に必要な部品だけを並べる。
- 機能を登録することと、操作を画面に表示することを分ける。`dataTableFeatures` はすべての機能を登録するが、使わない操作の部品は置かない。

| 機能 | 方針 | 部品 |
| --- | --- | --- |
| 検索 | 標準 | `DataTableSearch` |
| 絞り込み | 標準 | Select（単一選択）、Checkbox（複数選択）、`DataTableAppliedFilters` |
| 並べ替え | 標準 | `DataTableColumnHeader` |
| ページ送り | 標準 | `DataTablePagination` |
| 行の選択、一括操作 | 必要なとき | `DataTablePageCheckbox`、`DataTableRowCheckbox`、`DataTableSelectionBar` |
| 列の表示・非表示、並び替え、固定 | 必要なとき | `DataTableColumnOptions` |
| 列の幅の変更 | 必要なとき | `DataTableResizeHandle`（`DataTable` が見出しに置く） |
| 行の詳細 | 標準 | `DataTable` の `onRowOpen`、`DataTableRowTrigger` |
| CSV の出力、権限、API 通信、検索の処理 | 製品の責務 | なし |
| セルの中での編集 | 特殊用途（対象外） | なし |

- 頻繁に使う条件は Select などで一覧の上に個別に表示する。それ以外の条件は Popover か Sheet にまとめる。
- 詳細が複雑な場合や、URL で直接開く必要がある場合は、詳細を専用のページにする。

### TanStack Table v9

TanStack Table は v9（`@tanstack/react-table` 9.3）を使う。v9 は 2026 年 8 月から安定版であり、v8 の `useReactTable` ではなく `useTable` で表を作る。v9 では、使う機能（`rowSortingFeature` など）と処理（`createSortedRowModel()` など）を `tableFeatures()` で登録する。

部品は `dataTableFeatures` で作った表（`DataTableInstance<TData>`）を受け取る。v9 の表の型は、登録した機能の組み合わせについて不変（`in out`）であり、機能の組み合わせが異なる表を同じ部品に渡せない。そのため、Flow Design の機能の組み合わせを `dataTableFeatures` として 1 つに決め、部品の型をこれに合わせている。

製品固有の機能（行の展開 `rowExpandingFeature` など）を使う場合は、コピーした `data-table.tsx` の `dataTableFeatures` に追加する。部品はすべて `DataTableFeatures`（`typeof dataTableFeatures`）を参照するため、追加した機能はそのまま型に反映される（`rowExpandingFeature` と `createExpandedRowModel()` を追加して、部品とプレビューの型の検査が通ることを確かめた）。一方、`dataTableFeatures` とは別に作った機能の組み合わせの表は、部品に渡せない。部品の型を機能の組み合わせについて汎用にすることは、型が複雑になるため行わない。

```tsx
const table = useTable({
  ...dataTableDefaults,
  features: dataTableFeatures,
  columns,          // モジュールの最上位か useMemo で作り、描画のたびに作り直さない
  data,
  getRowId: (row) => row.id,
  state: { sorting, pagination, rowSelection },
  onSortingChange: setSorting,
  onPaginationChange: setPagination,
  onRowSelectionChange: setRowSelection,
})
```

`dataTableDefaults` は次の設定である。

| 設定 | 値 | 理由 |
| --- | --- | --- |
| `enableMultiSort` | `false` | 並べ替えは 1 列だけにする。Shift を押しながら見出しを押しても複数の列にならない |
| `enableSortingRemoval` | `true` | 昇順 → 降順 → 解除 の順に切り替える |
| `enableRowRangeSelection` | `false` | Checkbox の `onCheckedChange` が修飾キーを渡さないため、Shift による範囲の選択を使わない |
| `columnResizeMode` | `"onChange"` | 列の幅を、ドラッグの間に変える |
| `defaultColumn` | `{ minSize: 80, maxSize: 640 }` | 列の幅の範囲（v0.1.2 から）。列の定義に `minSize` と `maxSize` がないと、TanStack Table は 20px と上限なしにする。幅（`size`）が 80px より狭い列（選択の 48px、行の操作の 64px など）は、列の定義に `minSize` も書く。書かないと 80px で描く。640px より広い列と、`minSize` が 640px を超える列は、列の定義に `maxSize` も書く。書かないと 640px で描く。状態の `columnSizing`（保存した幅、初期値）にこの範囲の外の幅があるときも、近い方の端の幅で描く（TanStack Table の `getSize` が範囲に収める）。製品が `defaultColumn` を指定するときは、`...dataTableDefaults.defaultColumn` を含める。含めずに列の定義にも `maxSize` を書かないと、列の幅に上限がなくなり、区切りの End は幅を変えない |

列の名前や配置は、列の定義の `meta`（`DataTableColumnMeta`）に書く。

| `meta` | 用途 |
| --- | --- |
| `label` | 列の表示切り替え、並べ替えの読み上げ、列幅の名前。`label` のない列（選択、行の操作）は列の設定の対象にしない |
| `align` | セルの配置（`left`、`center`、`right`）。金額と数量は `right` |
| `headerClassName`、`cellClassName` | 見出しとセルに追加するクラス |

## 3. Anatomy

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/data-table-anatomy-dark.svg">
  <img alt="Data Table の構造。上から 1 検索と絞り込み（検索欄、よく使う条件の Select、その他の条件、列の表示）、2 適用中の条件（個別に表示していない条件を解除できる形で示し、すべて解除を置く）、3 件数と一括操作（行を選ぶと同じ行が一括操作に変わり、表の位置は動かない）、4 表（選択の列と主要な列を固定し、見出しで並べ替え、行を押して詳細を開く）、5 Pagination（表示範囲、総件数、表示件数、ページ番号と前後の移動）。表の横に 6 詳細（非モーダルの Sheet）を開き、一覧を操作しながら別の行の詳細に切り替える。" src="../../diagrams/data-table-anatomy-light.svg">
</picture>

| 部分 | 部品 | 値 |
| --- | --- | --- |
| 検索欄 | `DataTableSearch` | Input（高さ 48px）、左に 20px の検索のアイコン、`type="search"` |
| 個別の条件 | Select | 欄の中に「契約状況：契約中」のように名前と値を表示する |
| 適用中の条件 | `DataTableAppliedFilters` | 高さ 32px（指の操作では 40px）、角丸 8px、`secondary` の面。「すべて解除」は Button の `ghost`、`xs` |
| 件数と一括操作の行 | `DataTableSelectionBar` | 最小の高さ 48px（`min-h-12`）。件数の文字は 14px、太さ 500 |
| 表 | `DataTable` | [Table](table.md) と同じ。見出し 40px、行 48px |
| 並べ替えのボタン | `DataTableColumnHeader` | 高さ 32px、角丸 8px、文字 12px・太さ 500、16px のアイコン |
| 列幅の区切り | `DataTableResizeHandle` | 幅 16px、見出しの高さ。2px × 20px の `border-strong` の線。見出しのホバー、フォーカス、指の操作の端末で表示する。← → キーで 16px ずつ（Shift で 64px）、Home と End で最小と最大の幅（`minSize`、既定 80px と `maxSize`、既定 640px）にする（`maxSize` のない列では、End は幅を変えない）。右から左に書く表では、区切りは列の左端にあり、← で広げ、→ で狭める（区切りはキーとポインターの向きに動く）。列幅は `layout="fixed"` のときだけ描画に反映されるため、`auto` の表には区切りを表示しない |
| 固定した列の端 | `DataTable` | 1px の `border` の線。固定した列の見出しは、横にスクロールして固定した列の下に入った列の区切りより上に描く（区切りが固定した列の押下を受け取らない）。キーボードでフォーカスした区切りと、フォーカスしたまま ← →、Home、End、Enter で幅を変えた区切りは、固定した列の外までスクロールする。ウィンドウの幅が変わったときも同じ（5. Behavior の「列の設定」） |
| ページ送り | `DataTablePagination` | [Pagination](pagination.md) の `PaginationControls` |

## 4. Variants

### クライアント側とサーバー側の処理

| | クライアント側 | サーバー側 |
| --- | --- | --- |
| `data` | 全件 | 現在のページの行だけ |
| 絞り込み、並べ替え、ページ送り | TanStack Table が行う | `manualFiltering`、`manualSorting`、`manualPagination` を `true` にし、製品がサーバーに要求する |
| 総件数 | 絞り込み後の行の数（`table.getRowCount()`） | `rowCount` に渡す。わからない場合は渡さない |
| 絞り込み中かどうか | 表の状態（`globalFilter`、`columnFilters`）から判断する | `DataTable` の `filtered` で渡す |

- `manual*` は、表がその処理を行わないという指定であり、サーバーへの要求は行わない。要求は製品が行う。
- サーバー側で総件数を取得しない場合は `rowCount` を渡さない。`DataTablePagination` は総件数とページ数を表示せず、`hasNextPage` で次のページの有無を受け取る。
- 検索の遅延（debounce）と、古い要求の応答による上書きの防止は、製品が行う。プレビューの例（[`customer-table.tsx`](../../../preview/src/pages/data-display/customer-table.tsx)）は、入力が止まってから 300ms 後に要求し、要求ごとの番号が最新でない応答を捨て、`AbortController` で前の要求を中止する。

### データの状態

`DataTable` の `status` と、行の数で表示を変える（[data-display.md](data-display.md#6-データの状態)）。

| 状態 | 指定 | 表示 |
| --- | --- | --- |
| 初回の読み込み | `status="loading"` | `loadingRowCount` 行の Skeleton（Feedback）。表に `aria-busy="true"`、読み上げの領域に「読み込み中」。選択の操作は受け付けない |
| 再取得中 | `status="refreshing"` | 表示中の行を残す。表に `aria-busy="true"`。件数の行に `DataTableRefreshing` を置く。表示中の行に依存する操作は受け付けない（「再取得中の操作」） |
| データ未登録 | `status="ready"`、0 行、絞り込みなし | `empty`。Empty（`status="empty"`） |
| 検索結果なし | `status="ready"`、0 行、絞り込みあり | `noResults`。Empty（`status="no-results"`） |
| 取得失敗 | `status="error"` | `error`。Empty（`status="error"`、`role="alert"`）で原因と再試行を示す。行を 0 件として表示しない |

`empty`、`noResults`、`error` には `DataTableMessage` を使う。Advanced Components の Empty で描き、`status` を省略すると、`DataTable` が置いた行の種類（未登録、検索結果なし、取得失敗）から決まる。`title`、`description`、`action`（Button）、`icon`（省略すると状態に応じたアイコン）を渡す。取得失敗は操作の結果として後から表示されるため、`role="alert"` を付ける（[empty.md](empty.md#5-behavior)）。以前の API の `tone="error"` は、`status="error"` と同じ意味で残している。

表示は表の本文の 1 行で、`DataTable` の外側の要素をコンテナー（`@container`）にし、表示中の幅（`100cqw`）の中央に置く。表を横にスクロールしても表示中の範囲に残る（`sticky`）。

### 表の幅

| `layout` | 列の幅 | 使う場面 |
| --- | --- | --- |
| `auto`（既定） | 内容に合わせる | 列の幅の変更と列の固定を使わない |
| `fixed` | TanStack Table の `size`（px）。最後の列が残りの幅を受け持つ | 列の幅の変更、列の固定 |

列の固定は、固定した列の位置（`getStart`）を `size` から計算するため、`fixed` で使う。

## 5. Behavior

### 検索と絞り込み

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/data-table-flow-dark.svg">
  <img alt="検索、絞り込み、並べ替え、一括操作の関係。データ（全件、または 1 ページ分）から、絞り込み（検索、フィルター）、並べ替え（1 列、昇順・降順・解除）、ページ送り（50 件ずつ）を経て、表示する行を表に描画する。サーバー側の処理では、絞り込みからページ送りまでの 3 つをサーバーが行う。条件を変えたら 1 ページ目に戻す。選択は行の ID で保持し、並べ替え、絞り込み、ページ移動の後も同じ行が選ばれたままにする。表示していない行の選択は件数で示す。一括操作は 1 件以上選んだときだけ表示し、危険な操作は確認してから行う。" src="../../diagrams/data-table-flow-light.svg">
</picture>

- 検索欄は一覧の上に置き、プレースホルダーに検索の対象を書く（「会社名で検索」）。名前は `label`（既定はプレースホルダー）で `aria-label` に入る。
- `DataTableSearch` は、IME で変換中の入力では `onValueChange` を呼ばず、変換を確定したとき（`compositionend`）に呼ぶ。同じ値では呼ばない。「すべて解除」などで `value` が外から変わると、欄の表示を合わせる。
- 条件を変えたら、最初のページに戻す。プレビューでは `autoResetPageIndex: false` にし、条件を変える処理の中でページを 0 にしている。
- `DataTableAppliedFilters` には、Popover や Sheet にまとめた条件だけを渡す。個別に表示している Select の値は、欄の中に見えているため重複して並べない。
- 条件のボタンを押すと、その条件を解除し、同じ位置のボタン（なければ前のボタン、最後は「すべて解除」）にフォーカスを移す。
- `onClearAll` を渡すと「すべて解除」を表示する。検索と個別の条件も含めて解除する。
- 条件のボタンの文字は「名前：値」（全角のコロン）。英語の画面では `labels.separator` に `": "` を渡し、「Plan: Standard」にする（v0.1.2 から）。
- 「すべて解除」を押すと、製品は適用中の条件の一覧そのものを消すことが多い。この部品の中ではフォーカスを移せないため、`onClearAll` の中で、製品が検索欄などの残る要素へフォーカスを移す。0 件の表示（`noResults`）の「条件をすべて解除」も、押すと表示ごと消えるため同じようにする。移さないと、フォーカスが `<body>` に落ちる（プレビューの `customer-table.tsx` の `clearAllAndFocusSearch`、検品は `preview/tests/integration.spec.ts`）。

### 並べ替え

- `DataTableColumnHeader` は、並べ替えできる列では `button`、できない列では文字だけを表示する。
- 最初の読み込み（`status` が `loading`）の間は、並べ替えのボタンを置かず、同じ大きさの文字とアイコンで示す（v0.1.2）。列の幅は行の内容で決まる（自動の列幅）ため、行が届くと見出しの位置が変わる。位置が決まる前に押せる操作を置かない。再取得（`refreshing`）の間は、行が残るためボタンのままにする。
- 押すたびに 昇順 → 降順 → 解除 と切り替わる。初めの向きは列の `sortDescFirst` で決める（金額や件数など、大きい順に見ることが多い列は `true`）。
- `sortDescFirst` を指定しない場合、TanStack Table は最初の行の値が文字列の列を昇順から、それ以外（数値、日付）を降順から始める。更新日のように近い順に見る日付の列には `sortDescFirst: false` を明示する。
- 現在の向きは、`th` の `aria-sort`（`ascending` / `descending`）とアイコン（ArrowUp / ArrowDown）で示す。`aria-sort` は並べ替え中の列にだけ付ける。並べ替えできるが並べ替えていない列は、ChevronsUpDown のアイコンで示す。
- 並べ替えを変えると、読み上げの領域（`role="status"`）に「月額で降順に並べ替えました」と入る。`aria-sort` の変化は、支援技術によっては読み上げられないため。
  - 開発のサーバー（StrictMode）では、一覧を開いただけで「並べ替えを解除しました」などが入る。StrictMode が開発時に effect を 2 回実行し、最初の実行だけを飛ばす判定の 2 回目で文を設定するためである。本番のビルドでは入らないことを、Chromium と WebKit で確かめた（Patterns Integration Review の B-15）。
- 金額と日付は、数値（`sortFn: "basic"`）と日付（`sortFn: "datetime"`）で並べ替える。文字列として並べ替えない。値がない行は `sortUndefined: "last"` で最後に置く。

### 行の詳細

- `onRowOpen` を渡すと、行を押したときに詳細を開く。行は `interactive` になり、ホバーの面とポインターの形が付く。
- 次の場合は、行を押しても詳細を開かない。
  - 行の中の操作要素（`a[href]`、`button`、`input`、`label`、`[role=checkbox]`、`[role=separator]` など）と、`data-row-click-ignore` を付けた要素を押した場合
  - 文字を選択した場合（選択の範囲が行の中にある）
  - Portal（Select のメニューなど）の中を押した場合。React のツリーを通って行に届くため、DOM の位置で除く
  - 左ボタン以外で押した場合
- キーボードでは、行の主要な列（会社名など）に置いた `DataTableRowTrigger` で詳細を開く。`aria-haspopup="dialog"` と、詳細を表示中かどうかの `aria-expanded` が付く。
- 詳細がない行は `canOpenRow` で `false` を返す。その行は押せる見た目にならない。
- 詳細を表示中の行は `activeRowId` で渡す。行に `aria-current="true"` と先頭のセルの 2px の線が付く。
- 一覧から詳細を確認する場合は、非モーダルの Sheet（Overlay の `Sheet mode="view"`）を使う。一覧を操作しながら、別の行の詳細に切り替えられる。

### 行の選択と一括操作

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/selection-scope-dark.svg">
  <img alt="ページ内の全選択と、検索条件に一致する全データの選択の違い。ページ内の全選択は、表示中の 50 件（1 ページ目）だけを見出しの Checkbox で選び、行の ID で選ぶ。検索条件に一致する全データは 580 件（1〜12 ページ）で、件数の行の「すべて選択」で選ぶ。サーバー側では「全データを選択中」という状態で持ち、読み込んでいない行は ID で選ばない。ページ内をすべて選ぶと「検索条件に一致する 580 件をすべて選択」を示し、検索や絞り込みの条件を変えたら全データの選択は解除する。" src="../../diagrams/selection-scope-light.svg">
</picture>

- 選択は行の ID（`getRowId`）で管理する。配列の位置で管理しないため、並べ替えやページ移動で別の行が選ばれない。
- `DataTablePageCheckbox` は、表示中のページの行だけを選ぶ。一部を選んでいるときは Indeterminate（`aria-checked="mixed"`）になる。v9 の `getIsSomePageRowsSelected()` は「1 件以上」を表すため、`getIsAllPageRowsSelected()` と組み合わせて判定している。
- 選択はページ移動と絞り込みの後も残る。`getSelectionSummary(table)` で、すべての選択の件数（`selectedCount`）と、いま表示していない件数（`hiddenCount`）を求め、`DataTableSelectionBar` に「3件を選択中（表示していない 2件を含む）」と示す。
- ページ内をすべて選んだとき、`selectAll` を渡すと「検索条件に一致する 580件をすべて選択」を示す。
  - クライアント側：`table.toggleAllRowsSelected(true)` で、絞り込み後のすべての行を ID で選ぶ。
  - サーバー側：読み込んでいない行は ID で選べないため、「条件に一致する全データを選択中」という状態を製品が持つ（`allSelected`）。条件を変えたら解除する。一括操作は、ID の一覧ではなく条件でサーバーに要求する。
- `DataTableSelectionBar` は 1 件以上選んだときだけ表示する。件数を示す行と同じ位置に置き、選択の有無で表の位置が動かないようにする。
- 狭い画面では、件数、選択の解除、一括操作を 1 行に収める。2 行に折り返すと、押した行が指の下で動く。検品では、1 件目を選んだときの表の位置が変わらないことを確認している。
  - 「選択を解除」は X のアイコンにする（名前「選択を解除」は支援技術に残す）。選択の操作の中で広く使われる形である。
  - 一括操作は、意味が伝わるアイコンがある操作（メールの送信）だけをアイコンにしてよい。削除などの危険な操作は文字を残す。意味が伝わりにくい操作は、メニュー（Dropdown Menu）にまとめる。
- 選んだ行の面は、交互の背景色より優先する（[table.md](table.md#行の状態)）。

### 再取得中の操作

表示中の行が、現在の検索・絞り込み・並べ替え・ページの結果と確定していない間（`status` が `loading`、`refreshing`、`error`）、`DataTable` は表を locked にする。古い行を対象にした誤操作を防ぐため、次を受け付けない。

`locked` を渡すと、`status` によらず locked を指定できる（既定は `status !== "ready"`）。同じ条件の再取得に失敗して前の行を表示している場合（`status` は `ready` のまま）など、表示は残して操作だけを止める場合に使う。Data Browsing の `useBrowseData` では `locked={!data.canOperate}` を渡す（[data-browsing.md](../patterns/data-browsing.md#データの表示と操作の可否)）。

| 操作 | 部品 | locked の間 |
| --- | --- | --- |
| ページ内の全選択、行の選択・解除 | `DataTablePageCheckbox`、`DataTableRowCheckbox` | 無効（自動） |
| 検索条件に一致する全データの選択、一括操作 | `DataTableSelectionBar` の `disabled` | 無効。既定は「更新が終わるまで操作できません」と示す。理由が異なる場合は `disabledReason` で文を変える（同じ条件の再取得の失敗では「再取得するまで操作できません」） |
| 行の中の操作（削除、編集など） | `useDataTableStatus().locked` を読み、製品が無効にする | 無効（プレビューの行のメニュー） |
| 選択の解除 | `DataTableSelectionBar` | 押せる（表示中の行に依存しない） |
| 行の詳細の閲覧、ページの移動、条件の変更 | | 押せる |

- 選択済みの ID は、再取得の間も残す。条件を変えたときに解除するのは、条件に結びつく「全データを選択中」の状態だけである。
- 操作を戻すのは、最新の要求の応答で、かつ応答の条件が現在の検索・絞り込み・並べ替え・ページと一致したときである。プレビューは、要求ごとの番号と、要求した条件の一致の両方を確かめてから `status` を `ready` にする。応答の順序が逆転しても、古い応答では操作を戻さない。
- 取得、権限の確認、サーバー側での対象の検証は製品の責務である。サーバーは、一括操作の要求を受けたときに、対象が条件と権限に合っているかを確かめる。

### 一括削除の流れ

確認の Dialog の扱いは、処理の長さで 2 つの方式から選ぶ（Data Browsing の確定した仕様、[bulk-actions.md](../patterns/bulk-actions.md#一括削除の確認)）。

| 方式 | 使う場面 | Dialog |
| --- | --- | --- |
| 実行の開始時に閉じる（標準） | 進捗を示す一括操作、件数が多い操作、検索結果の全件の操作 | 実行のボタンで閉じ、一覧の一括操作の領域で処理中と進捗を示す。結果は、すべて完了なら Toast、それ以外は一覧の上に残す |
| Dialog の中で処理中にする | 短時間で終わる単一のレコードの操作 | 下の手順。処理中は Dialog を開いたまま実行のボタンを Loading にし、成功の後に閉じる |

このページのプレビューの一括削除（複数の行）は、Data Table の部品（Alert Dialog の `loading`、`finalFocus`、削除の後のフォーカスの移動）の組み合わせを示す Components 単体の例であり、一括操作の Pattern の標準ではない。製品の一括操作は、1 つ目の方式（Data Browsing の Bulk Actions）に従い、部分的な失敗を Toast だけで伝えない。どちらの方式でも、確認した時点の対象を固定し、二重実行を防ぎ、Dialog を閉じることを処理の中止として扱わない。

1. 削除のボタンで Alert Dialog を開く。見出しに件数を書き、初めのフォーカスはキャンセルに置く（Alert Dialog の既定）。
2. 実行のボタン（「2件を削除する」）を押すと、要求が終わるまで処理中（`loading`、`aria-busy`）にし、キャンセルを無効にする。Dialog は閉じない。
3. 成功：Dialog を閉じ、Toast で結果を知らせる。フォーカスは次の順で移す。Alert Dialog の `finalFocus` を `false` にし、消えた削除のボタンに戻さない。
   1. 削除した先頭の行と同じ位置にある行（なければページの最後の行）の会社名のボタン
   2. 行がなくなった場合（最後のページの行をすべて削除した場合は、存在するページに移った後の行）
   3. データが 0 件になった場合は、空の状態の主要な操作（「顧客を登録する」「条件をすべて解除」）
   4. それもない場合は検索欄
4. 失敗：Dialog を閉じ、Toast（`destructive`）で知らせる。選択は残し、フォーカスは削除のボタンに戻る。
5. キャンセル：フォーカスは削除のボタンに戻る。

フォーカスは、Dialog が閉じ終わり（`onOpenChangeComplete`）、表が最新の状態（サーバー側では再取得の完了）になってから移す。

### 列の設定

- `DataTableColumnOptions` は、列の表示・非表示（Checkbox）、先頭の端への固定（`aria-pressed` のボタン。左から右に書く表では左端、右から左に書く表では右端）、左右への移動（ボタン）を並べる。Popover などの中に置く。
  - 固定と移動のボタンの名前と矢印は、列が画面で動く向きを示す。右から左に書く表では、固定した列（`pin("start")`）は右端に並び、列の順の前への移動は画面の右への移動になる。名前は「〈列〉を右端に固定」、前への移動は「〈列〉を右へ移動」（→）、後への移動は「〈列〉を左へ移動」（←）になる（v0.1.2 から）。左から右に書く表の名前と矢印は変わらない。
  - 向きは、列幅の区切りと同じく、`DataTable` が描いた表の要素（`table`）の計算済みの `direction` から読む。`DataTableColumnOptions` は Popover の中（`body` の直下）に置くため、自身の位置ではなく表の要素から読む。描くたびと、文書の中の `dir` 属性が変わったとき（`MutationObserver`）に読み、開いている間に向きが変わっても名前と矢印が変わる。`DataTable` で描いていない表（表の要素がない）では、左から右に書く表として扱う。
  - `labels` の `moveLeft` と `moveRight` は、画面の左と右への移動の名前として使う（右から左に書く表では、前への移動に `moveRight` を使う）。`pin` は 2 つ目の引数に、固定した列が並ぶ画面の端（`"left"` か `"right"`）を受け取る。
  - v0.1.1 までは、右から左に書く表でも左から右と同じ名前と矢印だった。「左端に固定」は列を右端に固定し、「右へ移動」（→）は列を左へ、「左へ移動」（←）は右へ動かした（v0.1.0 から）。
- 並び替えはドラッグに頼らず、ボタンで行う。移動した後も、押したボタンにフォーカスを残す。固定した列は移動できない。
- 識別に必要な列（会社名など）は、列の定義で `enableHiding: false` にする。Checkbox は選択済みのまま無効になり、「（常に表示）」と示す。
- 列の幅は、`DataTableResizeHandle` をドラッグするか、フォーカスして ← → キーで 16px ずつ（Shift を押すと 64px ずつ）変える。Home で最小、End で最大の幅にする（WAI-ARIA APG の Window Splitter）。Enter とダブルクリックで元の幅に戻す。`role="separator"` で、`aria-valuenow` に現在の幅、`aria-valuemin` と `aria-valuemax` に範囲が入る。
  - 幅は、ドラッグでもキーでも、列の定義の `minSize` から `maxSize` の範囲になる。`dataTableDefaults` の `defaultColumn` が、列の定義にない値を 80px と 640px にする（v0.1.2 から。v0.1.1 までは TanStack Table の既定の 20px と上限なしだった）。状態の `columnSizing`（保存した幅、初期値）に範囲の外の幅があるときも、近い方の端の幅で描く。
  - 列の定義にも `defaultColumn` にも `maxSize` がない列は、幅に上限がない（`aria-valuemax` は TanStack Table の上限なしの値 `Number.MAX_SAFE_INTEGER`）。この列では、End は幅を変えない（最大の幅にすると、表がブラウザーの扱える最大の幅になる）。区切りは End の既定の動作だけを止める。
  - 区切りは ← →、Home、End、Enter の既定の動作を止める。区切りでこれらのキーを押しても、ブラウザーは表もページもスクロールしない（止めないと、WebKit は Home と End で表を左端までスクロールし、Chromium はページを縦にスクロールする）。
  - マウスとペンで区切りを押すと、区切りは押下の既定の動作（文字の選択の開始、選択した文字のドラッグの開始）を止め、フォーカスだけを区切りに移す。表もページもスクロールせず、フォーカスの枠も出さない（`focus({ preventScroll: true, focusVisible: false })`）。区切りのドラッグは見出しの文字を選択せず、見出しの文字を選択した状態から区切りを押しても、選択した文字ではなく列の幅を動かす。区切りの外の見出しの文字は、これまでどおり選択できる。
    - 押した後にキー（修飾キーだけの押下を除く）を押すと、フォーカスの枠を出し、区切りを表示する（`data-keyboard`。`:focus-visible` と同じ枠と表示）。フォーカスが離れるまで表示し、その後にマウスで押しても消さない（Tab で区切りに移したフォーカスを押したときと同じ）。Chromium は、`focusVisible: false` で移したフォーカスでは、その後にキーを押しても `:focus-visible` に一致させない（フォーカスが離れるまで）ため、`:focus-visible` だけでは枠が出ない。WebKit は、キーの押下で `:focus-visible` に一致させる。
    - `focusVisible` を扱わないブラウザー（Chrome と Edge の 144 まで、Safari の 18.3 まで。PR #126 の independent review が 2026-12-19 に caniuse で確認）では、区切りを押すたびにフォーカスの枠が出る（v0.1.1 では押しただけでは出なかった）。
    - iPadOS の Safari の Apple Pencil は、タッチのイベントを送ると考えられる（推測。確かめていない）。その場合、ペンの押下は指と同じ経路（`onTouchStart`）になり、フォーカスを区切りに移さない（指で押したときと同じ）。
    - v0.1.1 までは押下の既定の動作を止めていなかった（TanStack Table も `mousedown` と `mousemove` の既定の動作を止めない）。WebKit は `user-select: none` の区切りの押下からも文字の選択を始め、ドラッグの間に見出しの文字を選択した（文字のない選択を含む）。Linux の WebKit では、その選択の中で区切りを押した次のドラッグで、選択した文字のドラッグが始まり、ページにポインターの移動と `mouseup` が届かなかった。幅は最初の移動で止まり、列は幅を変えている状態（`data-resizing`）のまま残り、次の押下も同じになった。
    - タッチの押下（`onTouchStart`）は、既定の動作を止めず、フォーカスも移さない（右から左に書く表のための向きだけを読む。下の項目）。区切りは `touch-action: none` で、TanStack Table が `touchmove` と `touchend` の既定の動作を止める。
  - 右から左に書く表（表の要素の計算済みの `direction` が `rtl`。`dir="rtl"` の要素の中に置いた表など）では、区切りは列の左端（inline-end）にあり、列を広げると左に動く。← → キーとドラッグは、区切りをキーとポインターの向きに動かす。← キーと左へのドラッグで列を広げ、→ キーと右へのドラッグで狭める（v0.1.2 から）。幅の単位（16px、Shift で 64px）は同じで、Home と End は向きによらず最小と最大の幅にする。
    - `DataTable` は、区切りを押したとき（`mousedown`、`touchstart`、`keydown`）に、表の要素（`table`）の計算済みの `direction` を読む（祖先の `dir` 属性を受け継ぐ）。ドラッグには、TanStack Table の `columnResizeDirection` を同じ値にする（`"rtl"` では、TanStack Table がポインターの移動量の符号を反転する）。← → キーも同じ値で入れ替えるため、キーとドラッグの向きは常に一致する。
    - 押すたびに読むため、表を描き直さずに向き（`dir` 属性）が変わっても、次の押下から新しい向きに従う。`columnResizeDirection` を変えるのは向きが変わったときだけで、`table.setOptions` で表の options に書く。`useTable` は描画のたびに製品が渡した options を表の options に重ねるが、製品が渡していない `columnResizeDirection` は書いた値のまま残る。
    - 製品が `useTable` に `columnResizeDirection` を渡した場合は、`DataTable` は向きを決めず、ドラッグもキーもその値に従う。たとえば右から左に書く表に `"ltr"` を渡すと、v0.1.1 までと同じく、→ キーと右へのドラッグで列が広がる（区切りは左に動く）。渡した値が `undefined` の場合も決めない（決めた値を `useTable` が描画のたびに `undefined` に戻すため、決めるとドラッグの途中で向きが変わる）。`undefined` は TanStack Table の既定の `"ltr"` として扱う。
    - `DataTable` の外に置いた `DataTableResizeHandle` は向きを決めず、ドラッグもキーも `columnResizeDirection` の値に従う。
    - 固定した列の位置（`inset-inline-start`、`inset-inline-end`）、表の外側の要素の `scroll-padding-inline-start` と `scroll-padding-inline-end`、固定した列のセルの中の要素の `scroll-margin` は、論理的な方向で指定している。右から左に書く表では、先頭に固定する列（`pin("start")`）は右端に並び、キーボードで操作した要素は同じ規則で固定した列の外までスクロールする。
    - v0.1.1 までは ← → キーを入れ替えず、`columnResizeDirection` も設定していなかった。右から左に書く表では、→ キーと右へのドラッグで列が広がり、区切りは左に動いた（キーとポインターの向きと逆。v0.1.0 から）。
- 列を固定した表では、キーボードでフォーカスした要素（列幅の区切り、並べ替えのボタン、セルの中のリンクなど）が固定した列の下に隠れないように、表を横にスクロールする（WCAG 2.2 の 2.4.11 Focus Not Obscured (Minimum)）。
  - `DataTable` は、表の外側の要素（`data-slot="table-container"`）の `scroll-padding-inline-start` と `scroll-padding-inline-end` に、先頭と末尾に固定した列（左から右に書く表では左端と右端、右から左に書く表では右端と左端）の幅の合計を設定する。値は列幅の変更、列の固定と表示の切り替えに従う。全体が固定した列の下にある要素は、ブラウザーが固定した列の外までスクロールする。
  - 一部だけが固定した列の外に出ている要素は、Chromium がスクロールしない（中心が固定した列の下に残る）。フォーカスしたまま要素が動いたとき（← → キーで列幅を変えた区切り、Enter で元の幅に戻した区切り）は、どのブラウザーもスクロールしない。`DataTable` は、キーボードで操作している、固定しない列のセルの中の要素の全体が固定した列の間に入るまで、表を横にスクロールする。
    - 対象は、Tab と Shift+Tab でフォーカスした要素と、フォーカスしたままキーを押した要素。フォーカスしたときに動かし、その後は表を描くたびに（列幅の変更、元の幅に戻す操作、並べ替え、列の固定と表示の切り替え）、要素の表の中の位置と幅、固定した列の幅、表の幅を前回と比べ、変わっていれば新しい幅で描いた後、表示する前に動かす。ユーザーが表を横にスクロールしただけでは動かさない。キーの既定の動作でブラウザーが表をスクロールしたとき（ボタンと Checkbox の ← →、WebKit のボタンの Home と End）も同じで、フォーカスした要素が固定した列の下や表の外に出ることがある。
    - 対象を記録している間は、表の外側の要素の大きさも監視し（`ResizeObserver`）、表を描かずに表の幅だけが変わったとき（ウィンドウの幅の変更）も同じように比べて動かす。スクロールでは通知されないため、ユーザーが表をスクロールしただけでは動かさない。その後に表の外側の要素の幅が変わったときは、ユーザーのスクロールで固定した列の下に入った要素も、固定した列の外まで動かす。表を描かずに表の中だけが変わったとき（セルの中の部品が自身の状態で幅を変えたとき）は比べない。
    - 変えるのは表の外側の要素の横のスクロールだけで、ページは動かさない。CSS の `scroll-behavior: smooth` を指定した表でも、すぐに動かす。
    - 見えている範囲（固定した列の間）より広い要素は、両端を越えたまま動かさない。
    - ポインターで押した要素は、押した位置から動かさない。スクリプトでフォーカスした要素（`focus()`）も動かさない。`focus({ preventScroll: true })` は表をスクロールしないため、表の横の位置を戻してからフォーカスを戻す処理（[List & Detail](../patterns/list-and-detail.md) の `registry/patterns/list-detail.ts` など）では、戻した位置のままになる。スクリプトでフォーカスした要素を固定した列の外に出す必要があるときは、製品が表をスクロールする。その後にユーザーがその要素でキーを押すと、`DataTable` は押した時点の位置を記録し、それ以降に位置か幅が変わったときに動かす。
- 固定した列のセルの中の要素には、スクロールする側（先頭に固定した列では `scroll-margin-inline-end`、末尾に固定した列では `scroll-margin-inline-start`）に `scroll-margin` を付ける。固定した列はスクロールの位置によらず見えているが、`scroll-padding` の範囲にあるため、余白がないと、行を Tab で進むたびにブラウザーが表を左右にスクロールする。
  - 余白の幅は、表の幅（`100cqw`）と、固定した列の幅と位置から、列ごとに求める。セルの中央にある要素で、余白を含む範囲の中央が、表の見えている範囲（`scroll-padding` の内側）の中央に来る。幅はセルで求め、中の要素は `inherit` で受け取るため、セルの中にコンテナー（`container-type`）を置いても変わらない。
  - Chromium は、余白を含む範囲が見えている範囲の全体を覆うため、表をスクロールしない。
  - WebKit（Safari）は、余白を含む範囲を見えている範囲の中央に置く。セルの中央にある要素（行の選択の Checkbox）では表は動かない。セルの中央からずれた要素（左寄せの会社名のボタン、列幅の区切り）では、ずれの分だけ表が動く。
- ユーザーごとの列の設定の保存は、製品が行う。

### 狭い画面

- 表の中だけを横にスクロールする。列を無理に縮めず、ページ全体を横にスクロールさせない。
- 優先度の低い列は、`columnVisibility` で初めから隠してよい。隠した情報は行の詳細で確認できるようにする。
- 固定する列の幅は、狭い画面では小さくし、横にスクロールする範囲を残す。
- 指で操作する端末では、操作できる行と、列の設定と行の操作のボタンを 48px 以上にする。

## 6. Anti-patterns

| 避ける | 理由 | 代わりに |
| --- | --- | --- |
| すべての機能を 1 つのコンポーネントの props で切り替える | 使わない操作まで画面に出やすく、変更も難しい | 部品を組み合わせる |
| すべての操作を常に表示する | 画面に必要のない操作が判断の負荷になる | 画面に必要な部品だけを置く |
| 選択を配列の位置で管理する | 並べ替えやページ移動で別の行が選ばれる | `getRowId` で ID を使う |
| ページ内の全選択で、検索条件に一致する全データを選んだように扱う | 意図しない行に一括操作が行われる | 「検索条件に一致する全件を選択」を分けて示す |
| サーバー側で、読み込んでいない行を ID で選んだことにする | 選ばれる範囲が実際のデータと一致しない | 「全データを選択中」の状態を持つ |
| 一括操作のバーを表の上に新しく差し込む | 選ぶたびに表の位置が動く | 件数の行と同じ位置に置く |
| 取得に失敗したときに 0 件と表示する | データがないと誤解される | `status="error"` と再試行 |
| 検索結果なしとデータ未登録を同じ表示にする | 次にすべき操作が異なる | `noResults` と `empty` を分ける |
| IME の変換中に検索する | 変換前の文字で検索され、結果が何度も入れ替わる | `DataTableSearch` |
| 行の中のボタンを押したときに詳細も開く | 意図しない操作が起きる | `DataTable` の行のクリックの判定に任せる |
| 列の並び替えと幅の変更をドラッグだけにする | キーボードとタッチで操作できない | ボタンと矢印キー |
| 業務の一覧で無限スクロールを標準にする | 現在の位置と全体の量がわからない | Pagination |

## 他のコンポーネントとの接続

Overlay と Feedback のコンポーネントが main に統合された後に接続した。Data Table の部品は、これらを独自に実装していない。

| 用途 | 使うコンポーネント | 接続した場所 |
| --- | --- | --- |
| 行の詳細 | Sheet（`mode="view"`、非モーダル） | プレビューの `CustomerDetail`。閉じた後は `finalFocus` で、開いた行の会社名のボタンにフォーカスを戻す |
| その他の条件、列の表示 | Popover | プレビューの一覧の上の設定。閉じた後はボタンにフォーカスが戻る |
| 危険な一括操作の確認 | Alert Dialog | プレビューの一括削除。件数を見出しに含め、実行のボタンに件数を書く |
| 行の操作 | Dropdown Menu | プレビューの行の「…」。メニューの項目は Portal に描かれ、行の詳細を開かない |
| 操作の結果 | Toast | プレビューの一括削除、メールの作成、ID のコピー |
| 読み込み中 | Skeleton | `DataTable` の `status="loading"` |
| データ未登録、検索結果なし、取得失敗 | Empty（Advanced） | `DataTableMessage` |

- 閲覧の Sheet は一覧の右側を覆う。行の詳細を開いたまま別の行を押す操作は、Sheet に覆われていない左側の列（会社名など）で行う。主要な列を左に置き、固定する。
- 狭い画面では Sheet が画面の幅になるため、別の行を見るときは詳細を閉じてから選ぶ。
