"use client"

import * as React from "react"
import {
  FlexRender,
  columnFilteringFeature,
  columnOrderingFeature,
  columnPinningFeature,
  columnResizingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFn_arrIncludesSome,
  filterFn_equalsString,
  filterFn_includesString,
  globalFilteringFeature,
  metaHelper,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  type CellData,
  type Column,
  type Header,
  type Row,
  type RowData,
  type Table as TanstackTable,
} from "@tanstack/react-table"
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronsUpDown, CircleAlert, Inbox, LoaderCircle, Pin, PinOff, Search, SearchX, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, type EmptyStatus } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Field, FieldLabel } from "@/components/ui/field"
import { PaginationControls, type PaginationLabels } from "@/components/ui/pagination"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type CellAlign,
  type TableDensity,
  type TableVariant,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"

// Flow Design Data Table
// 1 つの万能なコンポーネントではなく、TanStack Table（v9）と Table、Checkbox、Input、Pagination を
// 組み合わせるための部品の集まり。製品は useTable で表の状態を持ち、必要な部品だけを並べる。
// - dataTableFeatures：検索、絞り込み、並べ替え、ページ送り、行の選択、列の表示・並び替え・幅・固定
// - DataTable：表の描画。並べ替えの aria-sort、行を押したときの詳細表示、固定した列、データの状態
// - DataTableColumnHeader：並べ替えのボタン
// - DataTablePageCheckbox、DataTableRowCheckbox：ページ内の全選択と行の選択
// - DataTableSelectionBar：選択件数と一括操作
// - DataTableSearch：IME の変換中に検索しない検索欄
// - DataTableAppliedFilters：個別に表示していない条件と「すべて解除」
// - DataTableColumnOptions：列の表示・非表示、並び替え、固定（Popover などの中に置く）
// - DataTablePagination：Pagination を表の状態につなぐ
// - DataTableMessage：データ未登録、検索結果なし、取得失敗（Advanced の Empty）。読み込み中は Feedback の Skeleton
// - useDataTableStatus：表の状態（再取得中などで locked）を、行の中の操作から読む
// 検索の処理、API 通信、権限、CSV 出力は持たない。製品の責務とする。
// 定義は docs/web/components/data-table.md を参照。

type DataTableColumnMeta = {
  /** 列の名前。列の表示切り替え、並べ替えの読み上げ、列幅の名前に使う */
  label?: string
  /** セルの文字の配置。金額と数量は right */
  align?: CellAlign
  headerClassName?: string
  cellClassName?: string
}

// Flow Design の Data Table が使う機能。機能を登録することと、操作を画面に表示することは別である。
// 画面に必要な操作だけを部品として並べる。
const dataTableFeatures = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  filterFns: {
    includesString: filterFn_includesString,
    equalsString: filterFn_equalsString,
    arrIncludesSome: filterFn_arrIncludesSome,
  },
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text, datetime: sortFn_datetime, basic: sortFn_basic },
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
  rowSelectionFeature,
  columnVisibilityFeature,
  columnOrderingFeature,
  columnSizingFeature,
  columnResizingFeature,
  columnPinningFeature,
  columnMeta: metaHelper<DataTableColumnMeta>(),
})

type DataTableFeatures = typeof dataTableFeatures
type DataTableInstance<TData extends RowData> = TanstackTable<DataTableFeatures, TData>
type DataTableRow<TData extends RowData> = Row<DataTableFeatures, TData>

// useTable に渡す既定の設定。並べ替えは 1 列だけ（Shift を押しても複数の列にしない）。
// 範囲の選択は、Checkbox の onCheckedChange が修飾キーを渡さないため使わない。
// 列の幅は 80px から 640px（defaultColumn）。TanStack Table は、列の定義に minSize と maxSize がないと 20px と上限なしを入れる。
// 幅（size）が 80px より狭い列（選択、行の操作）は、列の定義に minSize も書く。書かないと 80px で描く。
const dataTableDefaults = {
  enableMultiSort: false,
  enableSortingRemoval: true,
  enableRowRangeSelection: false,
  columnResizeMode: "onChange",
  defaultColumn: { minSize: 80, maxSize: 640 },
} as const

// 行の型は表ごとに異なるため、Context では unknown として持ち、DataTableRowTrigger で受け渡すだけにする。
// locked：表示中の行が最新の条件の結果と確定していない（読み込み中、再取得中、取得失敗）。
// この間は、表示中の行に依存する操作（行の選択、ページ内の全選択、一括操作）を受け付けない。閲覧は残す。
// autoResizeDirection：列幅の区切りが、表の文字の向き（direction）から TanStack Table の columnResizeDirection を決めるか
// （DataTableResizeHandle）。DataTable の外に置いた区切りは決めず、columnResizeDirection の値に従う。
const DataTableContext = React.createContext<{
  openRow?: (row: unknown) => void
  activeRowId?: string | null
  status: DataTableStatus
  locked: boolean
  autoResizeDirection?: boolean
}>({ status: "ready", locked: false })

// 表の文字の向き。表の要素（table）の計算済みの direction を読む（祖先の dir 属性を受け継ぐ）。列幅の区切り
// （DataTableResizeHandle）と列の設定（DataTableColumnOptions）が、この値で画面の向きを決める。
function tableDirection(element: Element): "ltr" | "rtl" {
  return getComputedStyle(element.closest("table") ?? element).direction === "rtl" ? "rtl" : "ltr"
}

// DataTable が描いた表の要素。TanStack Table の表（列が持つ table。useTable が描画のたびに返す table とは別の、
// 変わらないオブジェクト）から引く。Popover の中（body の直下）に置く DataTableColumnOptions は、自身の位置から表の向きを
// 読めないため、ここから表の要素を引く。
const tableElements = new WeakMap<object, HTMLTableElement>()
function tableKey<TData extends RowData>(table: DataTableInstance<TData>): object | undefined {
  return table.getAllLeafColumns()[0]?.table
}

// 文書の中の dir 属性の変更を知らせる（DataTableColumnOptions が、表示している間に変わった向きに従う）
function subscribeDirAttributes(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["dir"], subtree: true })
  return () => observer.disconnect()
}

// 表の状態を、行の中の操作（Dropdown Menu など）から読む。locked の間は、表示中の行を対象にする操作を無効にする。
function useDataTableStatus() {
  const { status, locked } = React.useContext(DataTableContext)
  return { status, locked }
}

// DataTableMessage の既定の状態（Empty の status）を、DataTable が置いた行の種類から決める。
const MessageKindContext = React.createContext<EmptyStatus>("empty")

// 行の中で、それ自体が操作になる要素。これらを押したときは、行の詳細を開かない。
const INNER_CONTROL =
  "a[href],button,input,select,textarea,label,summary,[role=button],[role=checkbox],[role=switch],[role=link],[role=menuitem],[role=combobox],[role=separator],[contenteditable=true],[data-row-click-ignore]"

function columnLabel<TData extends RowData, TValue extends CellData>(column: Column<DataTableFeatures, TData, TValue>) {
  return column.columnDef.meta?.label ?? column.id
}

type DataTableAnnouncementLabels = Partial<{
  loading: string
  refreshing: string
  sortCleared: string
  sorted: (column: string, direction: "asc" | "desc") => string
  resize: (column: string) => string
}>

function sortAnnouncement<TData extends RowData>(column: Column<DataTableFeatures, TData, unknown> | undefined, dir: false | "asc" | "desc", labels?: DataTableAnnouncementLabels) {
  if (!column) return labels?.sortCleared ?? "並べ替えを解除しました"
  return labels?.sorted?.(columnLabel(column), dir === "desc" ? "desc" : "asc") ?? `${columnLabel(column)}で${dir === "desc" ? "降順" : "昇順"}に並べ替えました`
}

type DataTableStatus = "ready" | "loading" | "refreshing" | "error"

type DataTableProps<TData extends RowData> = {
  table: DataTableInstance<TData>
  /**
   * データの状態。
   * loading … 初めての読み込み。行の代わりに読み込み中の表示
   * refreshing … 再取得中。表示中のデータを残す
   * error … 取得に失敗。0 件として表示しない
   */
  status?: DataTableStatus
  /** 読み込み、並べ替え、列幅変更の読み上げ名。省略時は日本語。 */
  announcementLabels?: DataTableAnnouncementLabels
  /** 行を押したときに詳細を表示する。指定しない場合、行は押せる見た目にならない */
  onRowOpen?: (row: DataTableRow<TData>) => void
  /** 詳細を表示できる行か。false の行は押せる見た目にしない */
  canOpenRow?: (row: DataTableRow<TData>) => boolean
  /** 詳細を表示中の行の ID */
  activeRowId?: string | null
  /** データが 1 件も登録されていないときの表示。最初の登録を促す */
  empty?: React.ReactNode
  /** 検索や絞り込みの結果が 0 件のときの表示。条件の変更と解除を促す */
  noResults?: React.ReactNode
  /** 取得に失敗したときの表示。原因と再試行の手段を示す */
  error?: React.ReactNode
  /** 検索や絞り込みが適用中か。既定は表の状態（globalFilter、columnFilters）から判断する */
  filtered?: boolean
  /**
   * 表示中の行に依存する操作（行の選択、ページ内の全選択、行の中の操作）を受け付けない。既定は status !== "ready"。
   * 同じ条件の再取得に失敗して前の行を表示している場合など、status が ready でも操作を止める場合に true を渡す。
   */
  locked?: boolean
  loadingRowCount?: number
  /**
   * fixed … 列の幅を TanStack Table の size で固定する。列幅の変更と列の固定で使う。
   * auto … 内容に合わせる（既定）
   */
  layout?: "auto" | "fixed"
  variant?: TableVariant
  density?: TableDensity
  bordered?: boolean
  /** 表の名前。visible にしない場合は支援技術だけに伝える */
  caption?: React.ReactNode
  captionVisible?: boolean
  className?: string
  containerClassName?: string
}

function DataTable<TData extends RowData>({
  table,
  status = "ready",
  announcementLabels,
  onRowOpen,
  canOpenRow,
  activeRowId,
  empty,
  noResults,
  error,
  filtered,
  locked: lockedProp,
  loadingRowCount = 5,
  layout = "auto",
  variant,
  density,
  bordered,
  caption,
  captionVisible = false,
  className,
  containerClassName,
}: DataTableProps<TData>) {
  const fixed = layout === "fixed"
  const leafColumns = table.getVisibleLeafColumns()
  const lastLeafId = leafColumns[leafColumns.length - 1]?.id
  const rows = table.getRowModel().rows
  const sorting = table.atoms.sorting.get()
  const isFiltered =
    filtered ?? (Boolean(table.atoms.globalFilter.get()) || table.atoms.columnFilters.get().length > 0)

  // 並べ替えの結果を読み上げる。aria-sort の変化は、支援技術によっては読み上げられない。
  // Store the sort event, not its translated text. A locale change can replace
  // announcementLabels while this table remains mounted and sorting is unchanged.
  const [announcedSorting, setAnnouncedSorting] = React.useState<{ columnId: string | null; direction: false | "asc" | "desc" } | null>(null)
  const sortKey = JSON.stringify(sorting)
  // 前回に読み上げの判断をした並べ替え。最初の表示と、同じ並べ替えのままの effect の再実行（StrictMode の開発の描画は
  // effect を 2 回実行する）では読み上げない。「最初の 1 回だけ飛ばす」印にすると、2 回目の実行で「並べ替えを解除しました」が入る
  const announcedSort = React.useRef(sortKey)
  React.useEffect(() => {
    if (announcedSort.current === sortKey) return
    announcedSort.current = sortKey
    const s = sorting[0]
    setAnnouncedSorting({ columnId: s?.id ?? null, direction: s ? (s.desc ? "desc" : "asc") : false })
  }, [sortKey])

  const openRow = React.useCallback((row: unknown) => onRowOpen?.(row as DataTableRow<TData>), [onRowOpen])
  const locked = lockedProp ?? status !== "ready"
  // 製品が useTable に columnResizeDirection を渡していなければ、列幅の区切りが表の文字の向きから決める（DataTableResizeHandle）。
  // useTable（@tanstack/react-table）が返す table の options は、製品が渡した options そのもの（TanStack Table の既定の値を
  // 含まない）。渡した場合は、値が undefined でも決めない。useTable は描画のたびに渡した options を表の options に上書きするため、
  // 決めた値がドラッグの途中の描画で undefined に戻る。
  const autoResizeDirection = !("columnResizeDirection" in table.options)
  const context = React.useMemo(
    () => ({ openRow: onRowOpen ? openRow : undefined, activeRowId, status, locked, autoResizeDirection }),
    [onRowOpen, openRow, activeRowId, status, locked, autoResizeDirection]
  )

  // 固定した列の幅を、横にスクロールする領域の scroll-padding にする。Tab などでフォーカスした要素が、固定した列の下に
  // 隠れないように、ブラウザーが固定した列の外までスクロールする（WCAG 2.2 の 2.4.11）。固定した列の見出しは列幅の区切り
  // より上に描くため（pinStyle）、余白がないと、固定した列の下でフォーカスした区切りが見えない。
  // 一部が固定した列の外に出ている要素と、フォーカスしたまま動いた要素は、keepRevealed で動かす。
  // 値は描画ごとに表の状態（列幅、固定、表示）から求めるため、列幅の変更と固定の切り替えに従う。
  const pinnedStart = table.getStartTotalSize()
  const pinnedEnd = table.getEndTotalSize()
  const pinnedScrollPadding: React.CSSProperties | undefined =
    pinnedStart > 0 || pinnedEnd > 0
      ? { scrollPaddingInlineStart: pinnedStart || undefined, scrollPaddingInlineEnd: pinnedEnd || undefined }
      : undefined

  const pinStyle = (column: Column<DataTableFeatures, TData, any>, isHeader: boolean): React.CSSProperties | undefined => {
    const pinned = column.getIsPinned()
    const style: React.CSSProperties = {}
    if (fixed && isHeader && column.id !== lastLeafId) style.width = column.getSize()
    if (pinned === "start") style.insetInlineStart = column.getStart("start")
    if (pinned === "end") style.insetInlineEnd = column.getAfter("end")
    if (pinned) {
      style.position = "sticky"
      // 固定した列の見出しは、固定しない列の列幅の区切り（DataTableResizeHandle の z-[2]）より上に描く。
      // 固定しない列の見出しは重なりの単位（stacking context）を作らないため、区切りの z-index は表の中で比べられる。
      // 見出しが z-index 1 だと、横にスクロールして固定した列の下に入った列の区切りが固定した列の上に出て、
      // 全選択や並べ替えの押下を区切りが受け取る。TableScrollArea の影（z-[3]）は表より後ろの要素のため、同じ値でも見出しの上に描く。
      style.zIndex = isHeader ? 3 : 1
      // セルとその中の要素の scroll-margin（pinClass）。幅は、セルの中央にある要素で、余白を含む範囲の中央が、
      // 表の見えている範囲（scroll-padding の内側）の中央に来る値。表の幅（100cqw）は、表の外側の要素を @container にして求める。
      const offset =
        pinned === "start" ? pinnedStart - pinnedEnd - 2 * column.getStart("start") : pinnedEnd - pinnedStart - 2 * column.getAfter("end")
      const margin = `max(0px, calc(100cqw + ${offset - column.getSize()}px))`
      if (pinned === "start") style.scrollMarginInlineEnd = margin
      else style.scrollMarginInlineStart = margin
    }
    return Object.keys(style).length ? style : undefined
  }

  // 固定した列の端に線を引き、スクロールした内容との境目を示す。
  const pinEdge = (column: Column<DataTableFeatures, TData, any>) => {
    const pinned = column.getIsPinned()
    if (pinned === "start") {
      const start = table.getStartVisibleLeafColumns()
      return start[start.length - 1]?.id === column.id ? "border-e border-e-border" : undefined
    }
    if (pinned === "end") return table.getEndVisibleLeafColumns()[0]?.id === column.id ? "border-s border-s-border" : undefined
    return undefined
  }

  // 固定した列のセルの中の要素には、スクロールする側（左端に固定した列では inline-end）に scroll-margin を付ける（幅は pinStyle）。
  // 固定した列はスクロールの位置によらず見えているが、表の scroll-padding（pinnedScrollPadding）の範囲にある。余白がないと、
  // その中の要素をキーボードでフォーカスするたびに、ブラウザーが表を横にスクロールする（行を Tab で進むたびに表が左右に動く）。
  // - Chromium は、余白を含む範囲が表の見えている範囲の全体を覆うため、スクロールしない。
  // - WebKit は、要素が scroll-padding の範囲にあると、余白を含む範囲を見えている範囲の中央に置く。セルの中央にある要素
  //   （行の選択の Checkbox）ではスクロールしない。セルの中央からずれた要素（左寄せのリンク、列幅の区切り）では、ずれの分だけ表が動く。
  // 幅はセルで px に求め、中の要素は inherit で受け取る。中の要素が 100cqw を求めると、セルの中にコンテナー（container-type）を
  // 置いたときに、その中の要素ではそのコンテナーの幅になる。
  const pinClass = (column: Column<DataTableFeatures, TData, any>) => {
    const pinned = column.getIsPinned()
    return cn(
      pinEdge(column),
      pinned === "start" && "[&_*]:[scroll-margin-inline-end:inherit]",
      pinned === "end" && "[&_*]:[scroll-margin-inline-start:inherit]"
    )
  }

  // キーボードで操作している、固定しない列のセルの中の要素を、全体が固定した列の間（scroll-padding の内側）に入れたままにする。
  // ブラウザーは、全体が固定した列の下にある要素をフォーカスしたときだけスクロールする。Chromium は一部が見えている要素を
  // フォーカスしてもスクロールせず（中心が固定した列の下に残る）、どのブラウザーも、フォーカスしたまま要素が動いたとき
  // （← → キーで列幅を変えた区切り、Enter で元の幅に戻した区切り）はスクロールしない。
  // - 対象：Tab と Shift+Tab でフォーカスした要素（フォーカスのとき）と、フォーカスしたままキーを押した要素（押した時点の位置を記録）。
  //   ポインターで押した要素と、スクリプトでフォーカスした要素（focus({ preventScroll: true }) で位置を戻す製品の処理など）は動かさない。
  // - 表の描画のたびに（useLayoutEffect）、対象の要素の表の中の位置と幅、固定した列の幅、表の幅を前回と比べ、変わっていれば動かす。
  //   キーごとの処理ではなく描画の後に比べるため、列幅の変更、元の幅に戻す操作、並べ替え、列の固定と表示の切り替えのどれで
  //   動いても、新しい幅で描いた後、表示する前に動かす。ユーザーが表をスクロールしただけでは位置は変わらないため、動かさない。
  // - 対象を記録している間は、表の外側の要素の大きさも監視し（ResizeObserver）、表を描かずに表の幅が変わったとき（ウィンドウの
  //   幅の変更）も同じように比べる。スクロールでは通知されないため、ユーザーがスクロールしただけでは動かさない。その後に
  //   表の外側の要素の幅が変わったときは、ユーザーのスクロールで固定した列の下に入った要素も動かす。
  // - 表の外側の要素の横のスクロールだけを変える（scrollIntoView は外側の要素も縦に動かす）。CSS の scroll-behavior: smooth を
  //   指定しても、すぐに動かす（動いている途中のスクロールと、WebKit のフォーカスによるスクロールが打ち消し合わないようにする）。
  // - 見えている範囲より広い要素は、両端を越えたまま動かさない。
  const tableRef = React.useRef<HTMLTableElement>(null)
  // 表の要素を tableElements に記録する（DataTableColumnOptions が表の文字の向きを読む）。外すときは、同じ表を別の
  // DataTable が記録し直していれば残す。
  const elementKey = tableKey(table)
  const setTableElement = React.useCallback(
    (element: HTMLTableElement | null) => {
      if (elementKey) {
        if (element) tableElements.set(elementKey, element)
        else if (tableElements.get(elementKey) === tableRef.current) tableElements.delete(elementKey)
      }
      tableRef.current = element
    },
    [elementKey]
  )
  const keyboardTarget = React.useRef<{ element: HTMLElement; box: string } | null>(null)
  const containerObserver = React.useRef<ResizeObserver | null>(null)
  // ResizeObserver の通知で、最新の描画の値（固定した列の幅など）で比べるために、描画ごとに置き換える。
  const checkTarget = React.useRef(() => {})
  const tabbing = React.useRef(false)
  const hasPinned = pinnedStart > 0 || pinnedEnd > 0
  React.useEffect(() => {
    if (!hasPinned) return
    // Tab のフォーカスの移動は、keydown の既定の動作として、同じタスクの中で起こる。次のタスクで印を消す。
    let timer: ReturnType<typeof setTimeout> | undefined
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return
      tabbing.current = true
      clearTimeout(timer)
      timer = setTimeout(() => (tabbing.current = false))
    }
    document.addEventListener("keydown", onKeyDown, true)
    return () => {
      document.removeEventListener("keydown", onKeyDown, true)
      clearTimeout(timer)
      tabbing.current = false
    }
  }, [hasPinned])

  // 固定しない列の、この表のセルの中の要素だけを対象にする。固定した列の要素は、スクロールの位置によらず見えている。
  const inScrollingCell = (target: EventTarget | null): target is HTMLElement => {
    if (!hasPinned || !(target instanceof HTMLElement)) return false
    const cell = target.closest<HTMLElement>("th, td")
    return Boolean(cell && cell.closest("table") === tableRef.current && cell.style.position !== "sticky")
  }

  // 要素の位置（表の中の位置。スクロールでは変わらない）と、全体を固定した列の間に入れるのに必要な横のスクロールの量。
  const measure = (element: HTMLElement) => {
    const container = tableRef.current?.parentElement
    if (!container) return null
    const rtl = getComputedStyle(container).direction === "rtl"
    const origin = container.getBoundingClientRect().left + container.clientLeft
    const left = rtl ? pinnedEnd : pinnedStart
    const right = container.clientWidth - (rtl ? pinnedStart : pinnedEnd)
    const rect = element.getBoundingClientRect()
    const start = rect.left - origin
    const end = rect.right - origin
    const box = [start + container.scrollLeft, rect.width, left, right].map(Math.round).join(" ")
    // 全体が見えている要素と、見えている範囲より広く両端を越える要素は動かさない。
    const inside = (start >= left && end <= right) || (start < left && end > right)
    const toStart = Math.floor(start - left)
    const delta = inside ? 0 : start < left ? toStart : Math.min(Math.ceil(end - right), toStart)
    return { container, box, delta }
  }

  // 対象を記録し、記録している間だけ表の外側の要素の大きさを監視する。
  const record = (target: { element: HTMLElement; box: string } | null) => {
    keyboardTarget.current = target
    if (!target) {
      containerObserver.current?.disconnect()
      containerObserver.current = null
      return
    }
    const container = tableRef.current?.parentElement
    if (containerObserver.current || !container) return
    containerObserver.current = new ResizeObserver(() => checkTarget.current())
    containerObserver.current.observe(container)
  }

  const keepRevealed = (element: HTMLElement, onlyIfMoved: boolean) => {
    const m = measure(element)
    if (!m) return
    const previous = keyboardTarget.current
    record({ element, box: m.box })
    if (onlyIfMoved && previous?.element === element && previous.box === m.box) return
    if (m.delta) m.container.scrollBy({ left: m.delta, behavior: "instant" })
  }

  // 記録した要素を前回の記録と比べる。フォーカスが離れたか、固定しない列のセルの外になったときは記録を消す。
  const check = () => {
    const target = keyboardTarget.current
    if (!target) return
    if (target.element !== document.activeElement || !inScrollingCell(target.element)) record(null)
    else keepRevealed(target.element, true)
  }
  React.useLayoutEffect(() => {
    checkTarget.current = check
    check()
  })
  React.useEffect(
    () => () => {
      containerObserver.current?.disconnect()
      containerObserver.current = null
      keyboardTarget.current = null
    },
    []
  )

  const tableFocusHandlers = {
    onFocus: (event: React.FocusEvent<HTMLTableElement>) => {
      if (tabbing.current && inScrollingCell(event.target)) keepRevealed(event.target, false)
      else record(null)
    },
    onBlur: (event: React.FocusEvent<HTMLTableElement>) => {
      if (event.target === keyboardTarget.current?.element) record(null)
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLTableElement>) => {
      // Tab はフォーカスが移るため、移った先のフォーカスで判断する。
      if (event.key === "Tab" || event.target !== document.activeElement || !inScrollingCell(event.target)) return
      const m = measure(event.target)
      if (m) record({ element: event.target, box: m.box })
    },
    onPointerDown: () => record(null),
  }

  const handleRowClick = (event: React.MouseEvent<HTMLTableRowElement>, row: DataTableRow<TData>) => {
    if (event.defaultPrevented || event.button !== 0) return
    const target = event.target as Element
    // Portal（Select のメニューなど）からのクリックは、React のツリーを通って行に届くため除く。
    if (!event.currentTarget.contains(target)) return
    const control = target.closest(INNER_CONTROL)
    if (control && event.currentTarget.contains(control)) return
    // 文字を選択したときは、詳細を開かない。
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.anchorNode && event.currentTarget.contains(selection.anchorNode)) return
    onRowOpen?.(row)
  }

  const colSpan = Math.max(leafColumns.length, 1)
  const messageRow = (node: React.ReactNode, kind: EmptyStatus) => (
    <TableRow data-slot="data-table-message" data-kind={kind}>
      <TableCell colSpan={colSpan} className="h-auto p-0">
        {/* 横にスクロールしても、表示中の範囲に表示が残るようにする。 */}
        <div className="sticky start-0 w-[100cqw]">
          <MessageKindContext.Provider value={kind}>{node}</MessageKindContext.Provider>
        </div>
      </TableCell>
    </TableRow>
  )

  let body: React.ReactNode
  if (status === "loading") {
    body = Array.from({ length: loadingRowCount }, (_, i) => (
      <TableRow key={`loading-${i}`} aria-hidden="true" data-slot="data-table-loading-row">
        {leafColumns.map((column) => (
          <TableCell key={column.id} style={pinStyle(column, false)} className={pinClass(column)}>
            {/* 読み込み後の文字の行と同じ高さの Skeleton。行全体は aria-hidden にし、読み込み中は aria-busy と状態の文で伝える。 */}
            <Skeleton className="h-4 w-3/4 max-w-40 rounded-sm" />
          </TableCell>
        ))}
      </TableRow>
    ))
  } else if (status === "error") {
    body = messageRow(error ?? <DataTableMessage title="データを取得できませんでした" />, "error")
  } else if (rows.length === 0) {
    body = isFiltered
      ? messageRow(noResults ?? <DataTableMessage title="条件に一致するデータがありません" />, "no-results")
      : messageRow(empty ?? <DataTableMessage title="データがありません" />, "empty")
  } else {
    body = rows.map((row) => {
      const openable = Boolean(onRowOpen) && (canOpenRow?.(row) ?? true)
      const active = activeRowId != null && activeRowId === row.id
      return (
        <TableRow
          key={row.id}
          data-row-id={row.id}
          interactive={openable}
          data-state={row.getIsSelected() ? "selected" : undefined}
          data-active={active || undefined}
          aria-current={active ? "true" : undefined}
          onClick={openable ? (e) => handleRowClick(e, row) : undefined}
        >
          {row.getVisibleCells().map((cell) => {
            const meta = cell.column.columnDef.meta
            return (
              <TableCell
                key={cell.id}
                align={meta?.align}
                style={pinStyle(cell.column, false)}
                className={cn(pinClass(cell.column), meta?.cellClassName)}
              >
                <FlexRender cell={cell} />
              </TableCell>
            )
          })}
        </TableRow>
      )
    })
  }

  return (
    <DataTableContext.Provider value={context}>
      <p role="status" className="sr-only" data-slot="data-table-announcement">
        {status === "loading" ? announcementLabels?.loading ?? "読み込み中" : status === "refreshing" ? announcementLabels?.refreshing ?? "更新中" : announcedSorting ? sortAnnouncement(announcedSorting.columnId ? table.getColumn(announcedSorting.columnId) : undefined, announcedSorting.direction, announcementLabels) : ""}
      </p>
      <Table
        data-slot="data-table"
        variant={variant}
        density={density}
        bordered={bordered}
        aria-busy={status === "loading" || status === "refreshing" || undefined}
        // 表示中の幅（cqw）を、本文の中の状態表示の幅に使う。
        containerClassName={cn("@container", containerClassName)}
        containerStyle={pinnedScrollPadding}
        ref={setTableElement}
        {...tableFocusHandlers}
        // 幅を固定した列では、文節（auto-phrase）がセルの幅を超えるときだけ、文節の途中でも折り返す。
        className={cn(fixed && "table-fixed [&_td]:[overflow-wrap:anywhere]", className)}
        style={fixed ? { width: `max(100%, ${table.getTotalSize()}px)` } : undefined}
      >
        {caption && <TableCaption className={cn(!captionVisible && "sr-only")}>{caption}</TableCaption>}
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => {
                const column = header.column
                const meta = column.columnDef.meta
                const sorted = column.getIsSorted()
                // 列幅は layout="fixed" のときだけ描画に反映される。auto の表には区切りを表示しない。
                const resizable = fixed && column.getCanResize()
                return (
                  <TableHead
                    key={header.id}
                    colSpan={header.colSpan}
                    align={meta?.align}
                    aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                    data-pinned={column.getIsPinned() || undefined}
                    style={pinStyle(column, true)}
                    className={cn("group/head", resizable && "relative", pinClass(column), meta?.headerClassName)}
                  >
                    {header.isPlaceholder ? null : <FlexRender header={header} />}
                    {resizable && !header.isPlaceholder && <DataTableResizeHandle header={header} label={announcementLabels?.resize?.(columnLabel(column))} />}
                  </TableHead>
                )
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>{body}</TableBody>
      </Table>
    </DataTableContext.Provider>
  )
}

// 並べ替えのボタン。押すたびに、昇順 → 降順 → 解除（初めの向きは列の sortDescFirst）。
// 現在の向きは th の aria-sort とアイコンで示す。
// 最初の読み込み（status が loading。行がまだない）の間は、ボタンにしない（同じ大きさの文字で示す）。
// 列の幅は行の内容で決まるため、行が届くと見出しの位置が変わる。位置が決まる前に、押せる操作を置かない。
function DataTableColumnHeader<TData extends RowData, TValue extends CellData>({
  column,
  title,
  className,
}: {
  column: Column<DataTableFeatures, TData, TValue>
  title?: React.ReactNode
  className?: string
}) {
  const { status } = useDataTableStatus()
  const label = title ?? columnLabel(column)
  if (!column.getCanSort()) return <span className={className}>{label}</span>
  const sorted = column.getIsSorted()
  const Icon = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ChevronsUpDown
  const right = column.columnDef.meta?.align === "right"
  if (status === "loading") {
    return (
      <span
        data-slot="data-table-column-header"
        data-pending=""
        data-sorted={sorted || undefined}
        className={cn(
          "-mx-2 inline-flex min-h-8 items-center gap-1 rounded-sm px-2 text-caption font-medium whitespace-nowrap text-muted-foreground data-sorted:text-foreground",
          right && "flex-row-reverse",
          className
        )}
      >
        {label}
        <Icon aria-hidden="true" className={cn("size-4", !sorted && "text-muted-foreground")} />
      </span>
    )
  }
  return (
    <button
      type="button"
      // Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす
      tabIndex={0}
      data-slot="data-table-column-header"
      data-sorted={sorted || undefined}
      onClick={column.getToggleSortingHandler()}
      className={cn(
        "-mx-2 inline-flex min-h-8 items-center gap-1 rounded-sm px-2 text-caption font-medium whitespace-nowrap text-muted-foreground",
        "transition-[color,background-color] duration-(--duration-fast) ease-standard",
        "outline-none hover:bg-accent hover:text-accent-foreground focus-visible:focus-ring data-sorted:text-foreground",
        right && "flex-row-reverse",
        className
      )}
    >
      {label}
      <Icon aria-hidden="true" className={cn("size-4", !sorted && "text-muted-foreground")} />
    </button>
  )
}

// 区切りをマウスとペンで押したときのフォーカス。既定の動作を止めた押下と同じく、ページも表もスクロールせず（preventScroll）、
// フォーカスの枠も出さない（focusVisible: false。スクリプトでフォーカスを移すと、ポインターでまだ押していないページやキーボードの
// 操作の後では、Chromium と WebKit が :focus-visible に一致させ、区切りと枠を表示したままにする）。focusVisible を扱わない
// ブラウザー（Chrome と Edge の 144 まで、Safari の 18.3 まで）では、押すたびに枠が出る。focusVisible は古い TypeScript の
// FocusOptions にないため、オブジェクトの literal を直接渡さない。
// Chromium は、focusVisible: false で移したフォーカスでは、その後にキーを押しても :focus-visible に一致させない（フォーカスが
// 離れるまで）。WebKit はキーの押下で一致させる。そのため、押した後にキーを押したことは data-keyboard で示し、:focus-visible と
// 同じ枠と表示にする。フォーカスが離れたときに外す。その後にマウスで押しても外さない（Tab で区切りに移したフォーカスを押したときと
// 同じく、どのブラウザーでも枠を残す。WebKit は、:focus-visible に一致した区切りの押下では一致を保つ）。
const POINTER_FOCUS = { preventScroll: true, focusVisible: false }
// 修飾キーだけの押下は、キーボードの操作として扱わない（ブラウザーの :focus-visible と同じ）
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock", "Fn", "FnLock", "NumLock", "ScrollLock", "Hyper", "Super", "Symbol", "SymbolLock", "OS"])

// 列の幅を変える区切り。ドラッグ、タッチに加え、フォーカスして ← → キーで 16px ずつ（Shift で 64px）変え、Home で最小、
// End で最大の幅にする（APG の Window Splitter）。ダブルクリックと Enter で元の幅に戻す。
// 上限のない列（maxSize がない列）では、End は幅を変えない。Number.MAX_SAFE_INTEGER px にすると、表がブラウザーの扱える最大の幅
// （Chromium と WebKit で 33,554,432px）になる。
// Home と End は既定の動作を止める。止めないと、WebKit が表を左端までスクロールし、区切りが右端に固定した列の下や表の外に出る。
// 右から左に書く表（direction: rtl）では、区切りは列の左端（inline-end）にあり、列を広げると左に動く。← → キーとドラッグは、
// 区切りをキーとポインターの向きに動かす（← とポインターの左への移動で広げる）。
function DataTableResizeHandle<TData extends RowData>({ header, label }: { header: Header<DataTableFeatures, TData, any>; label?: string }) {
  const column = header.column
  const handler = header.getResizeHandler()
  const { autoResizeDirection } = React.useContext(DataTableContext)
  // ドラッグとキーが使う向き（TanStack Table の columnResizeDirection）。押したとき（mousedown、touchstart、keydown）に、
  // 表の要素の計算済みの direction（祖先の dir 属性を受け継ぐ）から決める。押すたびに読むため、表を描き直さずに向きが変わっても
  // 次の押下から従う。TanStack Table は、ドラッグの移動のたびに columnResizeDirection を読み、rtl ではポインターの移動量の
  // 符号を反転する（既定は ltr。右への移動で広げる）。値を変えるのは向きが変わったときだけで、useTable は描画のたびに製品の
  // options を表の options に重ねるため、製品が渡していない columnResizeDirection の値は残る。
  // 製品が columnResizeDirection を渡したとき（autoResizeDirection が false）と DataTable の外では変えず、キーもその値に従う。
  // キーとドラッグは常に同じ値を使うため、向きが一致する。
  const resizeDirection = (element: HTMLElement) => {
    const table = header.getContext().table
    if (autoResizeDirection) {
      const direction = tableDirection(element)
      if ((table.options.columnResizeDirection ?? "ltr") !== direction) table.setOptions((old) => ({ ...old, columnResizeDirection: direction }))
    }
    return table.options.columnResizeDirection === "rtl" ? "rtl" : "ltr"
  }
  // 列の定義の minSize と maxSize（dataTableDefaults の defaultColumn で 80px と 640px）。TanStack Table は列の定義にない値を
  // 20px と上限なしにする。列の定義で undefined にしたときも、TanStack Table の getSize と同じ値で幅を制限する。
  const min = column.columnDef.minSize ?? 20
  const max = column.columnDef.maxSize ?? Number.MAX_SAFE_INTEGER
  const size = column.getSize()
  const resize = (next: number) =>
    header.getContext().table.setColumnSizing((old) => ({ ...old, [column.id]: Math.min(Math.max(next, min), max) }))
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label ?? `${columnLabel(column)}の列幅`}
      aria-valuenow={size}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={`${size}px`}
      tabIndex={0}
      data-slot="data-table-resize-handle"
      data-resizing={column.getIsResizing() || undefined}
      // マウスとペンの押下は、既定の動作（文字の選択の開始、選択した文字のドラッグの開始、フォーカスの移動）を止め、フォーカスだけを
      // 区切りに移す（POINTER_FOCUS）。止めないと、WebKit は user-select: none の区切りの押下からも文字の選択を始め、ドラッグの間に
      // 見出しの文字を選択する（TanStack Table は mousedown と mousemove の既定の動作を止めない）。Linux の WebKit は、選択した
      // 範囲の中で区切りを押して動かすと、選択した文字のドラッグを始める。ページにポインターの移動と mouseup が届かず、列は幅を
      // 変えている状態（data-resizing）のまま残り、次の押下も同じになった（v0.1.0 から v0.1.1 まで）。
      // タッチの押下（onTouchStart）は、既定の動作を止めず、フォーカスも移さない（向きを決める resizeDirection だけを呼ぶ）。
      // 区切りは touch-none で、TanStack Table が touchmove と touchend の既定の動作を止める。
      onMouseDown={(e) => {
        e.preventDefault()
        e.currentTarget.focus(POINTER_FOCUS)
        resizeDirection(e.currentTarget)
        handler(e)
      }}
      onTouchStart={(e) => {
        resizeDirection(e.currentTarget)
        handler(e)
      }}
      onDoubleClick={() => column.resetSize()}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => e.currentTarget.removeAttribute("data-keyboard")}
      onKeyDown={(e) => {
        // マウスで押した後に、キーを押したら枠と区切りを表示する（POINTER_FOCUS のコメント）
        if (!MODIFIER_KEYS.has(e.key)) e.currentTarget.setAttribute("data-keyboard", "")
        const step = e.shiftKey ? 64 : 16
        // 右から左に書く表では、← で広げ、→ で狭める（区切りはキーの向きに動く）
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          const widen = (e.key === "ArrowRight") === (resizeDirection(e.currentTarget) === "ltr")
          resize(widen ? size + step : size - step)
        } else if (e.key === "Home") resize(min)
        else if (e.key === "End") {
          if (max < Number.MAX_SAFE_INTEGER) resize(max)
        } else if (e.key === "Enter") column.resetSize()
        else return
        e.preventDefault()
      }}
      className={cn(
        "absolute inset-y-0 end-0 z-[2] flex w-4 cursor-col-resize touch-none items-center justify-center select-none",
        "rounded-xs outline-none focus-visible:focus-ring data-keyboard:focus:focus-ring",
        "after:h-5 after:w-0.5 after:rounded-full after:bg-border-strong",
        "opacity-0 transition-opacity duration-(--duration-fast) group-hover/head:opacity-100 focus-visible:opacity-100 data-keyboard:focus:opacity-100 data-resizing:opacity-100 pointer-coarse:opacity-100",
        "data-resizing:after:bg-primary"
      )}
    />
  )
}

// ページ内の全選択。一部を選んでいるときは Indeterminate。
// 選ぶのは表示中のページの行だけで、検索条件に一致する全データではない（DataTableSelectionBar を参照）。
function DataTablePageCheckbox<TData extends RowData>({
  table,
  label = "このページの行をすべて選択",
}: {
  table: DataTableInstance<TData>
  label?: string
}) {
  const { locked } = React.useContext(DataTableContext)
  const all = table.getIsAllPageRowsSelected()
  const some = table.getIsSomePageRowsSelected()
  return (
    <Checkbox
      aria-label={label}
      checked={all}
      indeterminate={some && !all}
      disabled={locked || table.getRowModel().rows.length === 0}
      onCheckedChange={(checked) => table.toggleAllPageRowsSelected(checked)}
    />
  )
}

// 行の選択。選択は行の ID（getRowId）で管理する。並べ替えやページ移動で、別の行が選ばれない。
// 再取得中などで表が locked の間は押せない。選択済みの ID は残す。
function DataTableRowCheckbox<TData extends RowData>({ row, label }: { row: DataTableRow<TData>; label: string }) {
  const { locked } = React.useContext(DataTableContext)
  return (
    <Checkbox
      aria-label={label}
      checked={row.getIsSelected()}
      disabled={locked || !row.getCanSelect()}
      onCheckedChange={(checked) => row.toggleSelected(checked)}
    />
  )
}

// 行の詳細を開くボタン。キーボードで詳細を開く手段として、行の主要な列（会社名など）に置く。
function DataTableRowTrigger<TData extends RowData>({
  row,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"button">, "onClick"> & { row: DataTableRow<TData> }) {
  const { openRow, activeRowId } = React.useContext(DataTableContext)
  if (!openRow) return <>{children}</>
  return (
    <button
      type="button"
      // Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす
      tabIndex={0}
      data-slot="data-table-row-trigger"
      aria-haspopup="dialog"
      aria-expanded={activeRowId === row.id}
      onClick={() => openRow(row)}
      className={cn(
        "rounded-xs text-left font-medium text-foreground underline-offset-4 [word-break:auto-phrase]",
        "outline-none hover:underline focus-visible:focus-ring",
        className
      )}
      {...props}
    >
      {children}
    </button>
  )
}

type DataTableSelectionBarProps = {
  /** 選択中の件数。表示していないページの行も含む */
  selectedCount: number
  /** 選択中のうち、いま表示していない件数（別のページ、絞り込みで隠れた行） */
  hiddenCount?: number
  onClearSelection: () => void
  /**
   * ページ内をすべて選んだとき、検索条件に一致する全データの選択を提案する。
   * サーバー側のページ送りでは、読み込んでいない行を ID で選べないため、「全データを選択中」の状態を製品が持つ。
   */
  selectAll?: {
    /** 検索条件に一致する全データの件数。正確な件数がわからない場合は省略する（件数を表示しない） */
    matchingCount?: number
    /** ページ内のすべての行を選んでいる */
    pageAllSelected: boolean
    /** 検索条件に一致する全データを選択中 */
    allSelected: boolean
    onSelectAll: () => void
    /** 全データの選択から外した件数（全データを選択した後に、個別に選択を外した行） */
    excludedCount?: number
    /** matchingCount を省略した場合に、表示中のページの外にもデータがあるか。既定は true */
    hasMore?: boolean
  }
  /** 一括操作のボタン */
  children?: React.ReactNode
  /**
   * 表示中の行が最新の条件の結果と確定していない（再取得中、取得失敗）。全データの選択と一括操作を無効にする。
   * 選択の解除は、表示中の行に依存しないため残す。
   */
  disabled?: boolean
  /** disabled の理由の文。既定は「更新が終わるまで操作できません」 */
  disabledReason?: React.ReactNode
  /** 選択数と一括操作の文言。省略時は日本語。 */
  labels?: Partial<{
    region: string
    selectedCount: (count: number) => string
    hiddenCount: (count: number) => string
    allSelected: (matchingCount: number | undefined, excludedCount: number) => string
    selectAll: (matchingCount?: number) => string
    clearSelection: string
  }>
  className?: string
}

const countFormat = new Intl.NumberFormat("ja-JP")

// 選択件数と一括操作。1 件以上選んだときだけ表示する。
// 表示件数の行と同じ位置に置き、表の位置がずれないようにする（docs/web/components/data-table.md）。
// 狭い画面では、選択の解除を X のアイコンにして 1 行に収める（名前は支援技術に残す）。
// 一括操作のボタンも、意味が伝わるアイコンがある操作に限ってアイコンだけにしてよい。削除など危険な操作は文字を残す。
function DataTableSelectionBar({
  selectedCount,
  hiddenCount = 0,
  onClearSelection,
  selectAll,
  children,
  disabled = false,
  disabledReason = "更新が終わるまで操作できません",
  labels,
  className,
}: DataTableSelectionBarProps) {
  if (selectedCount === 0 && !selectAll?.allSelected) return null
  const all = selectAll?.allSelected
  const matching = selectAll?.matchingCount
  const excluded = selectAll?.excludedCount ?? 0
  // 全データの選択の文。件数がわからない場合は、架空の件数を示さない。
  let allText = ""
  if (all) {
    if (matching === undefined) {
      allText = excluded > 0 ? `検索条件に一致するすべてのデータを選択中（${countFormat.format(excluded)}件を除く）` : "検索条件に一致するすべてのデータを選択中"
    } else {
      allText =
        excluded > 0
          ? `検索条件に一致する ${countFormat.format(matching)}件のうち ${countFormat.format(Math.max(0, matching - excluded))}件を選択中`
          : `検索条件に一致する ${countFormat.format(matching)}件をすべて選択中`
    }
    allText = labels?.allSelected?.(matching, excluded) ?? allText
  }
  const offerAll =
    selectAll !== undefined &&
    selectAll.pageAllSelected &&
    !all &&
    (matching === undefined ? (selectAll.hasMore ?? true) : matching > selectedCount)
  return (
    <div
      role="region"
      aria-label={labels?.region ?? "選択した行の操作"}
      data-slot="data-table-selection-bar"
      className={cn("flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 sm:gap-x-4", className)}
    >
      <p aria-live="polite" className="text-ui font-medium tabular-nums">
        {all ? allText : labels?.selectedCount?.(selectedCount) ?? `${countFormat.format(selectedCount)}件を選択中`}
        {!all && hiddenCount > 0 && (
          <span className="font-normal text-muted-foreground">{labels?.hiddenCount?.(hiddenCount) ?? `（表示していない ${countFormat.format(hiddenCount)}件を含む）`}</span>
        )}
      </p>
      {offerAll && (
        <Button variant="link" size="sm" disabled={disabled} onClick={selectAll.onSelectAll}>
          {labels?.selectAll?.(matching) ?? (matching === undefined ? "検索条件に一致するすべてのデータを選択" : `検索条件に一致する ${countFormat.format(matching)}件をすべて選択`)}
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={onClearSelection} className="max-sm:px-2">
        <X aria-hidden="true" className="sm:hidden" />
        <span className="max-sm:sr-only">{labels?.clearSelection ?? "選択を解除"}</span>
      </Button>
      {disabled && (
        <span data-slot="data-table-selection-disabled" className="text-ui text-muted-foreground">
          {disabledReason}
        </span>
      )}
      {children && (
        // disabled の fieldset は、中のボタンをまとめて押せなくする（Button の見た目も無効にそろえる）。
        <fieldset
          disabled={disabled}
          className="contents [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-50"
        >
          <div className="flex flex-wrap items-center gap-2 sm:ms-auto">{children}</div>
        </fieldset>
      )}
    </div>
  )
}

// 検索欄。一覧の上に置く。プレースホルダーには検索の対象を書く（「会社名で検索」）。
// IME で変換中は onValueChange を呼ばず、確定した値で呼ぶ。サーバー側の検索の遅延（debounce）は製品が行う。
function DataTableSearch({
  value,
  onValueChange,
  placeholder,
  label,
  className,
  inputClassName,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "onChange" | "type"> & {
  value: string
  onValueChange: (value: string) => void
  placeholder: string
  /** 支援技術に伝える名前。既定はプレースホルダー */
  label?: string
  inputClassName?: string
}) {
  const [draft, setDraft] = React.useState(value)
  const composing = React.useRef(false)
  const emitted = React.useRef(value)

  // 「すべて解除」などで外から値が変わったときに、表示を合わせる。
  React.useEffect(() => {
    if (!composing.current && value !== emitted.current) {
      emitted.current = value
      setDraft(value)
    }
  }, [value])

  const emit = (next: string) => {
    if (next === emitted.current) return
    emitted.current = next
    onValueChange(next)
  }

  return (
    <div data-slot="data-table-search" className={cn("relative w-full min-w-0", className)}>
      <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        aria-label={label ?? placeholder}
        placeholder={placeholder}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          if (!composing.current && !(e.nativeEvent as InputEvent).isComposing) emit(e.target.value)
        }}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={(e) => {
          composing.current = false
          emit(e.currentTarget.value)
        }}
        className={cn("pl-12 [&::-webkit-search-cancel-button]:cursor-pointer", inputClassName)}
        {...props}
      />
    </div>
  )
}

type AppliedFilter = {
  id: string
  /** 条件の名前（「地域」） */
  label: string
  /** 条件の値（「関東」） */
  value: string
  onRemove: () => void
}

// 適用中の条件。個別に表示しているフィルター（Select など）の値は重複して並べない。
// Popover や Sheet の中にまとめた条件だけを、解除できる形で示す。
function DataTableAppliedFilters({
  filters,
  onClearAll,
  labels,
  className,
}: {
  filters: AppliedFilter[]
  /** 指定すると「すべて解除」を表示する。検索と個別のフィルターも含めて解除する */
  onClearAll?: () => void
  /** 条件のグループ、条件の名前と値の区切り、解除ボタンの文言。省略時は日本語（区切りは全角のコロン「：」）。英語では separator に ": " を渡す。 */
  labels?: Partial<{ group: string; separator: string; remove: (label: string, value: string) => string; clearAll: string }>
  className?: string
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const pendingFocus = React.useRef<number | null>(null)

  // 解除したボタンが消えた後、同じ位置のボタン（なければ前、最後は「すべて解除」）にフォーカスを移す。
  React.useEffect(() => {
    if (pendingFocus.current === null || !ref.current) return
    const buttons = ref.current.querySelectorAll<HTMLButtonElement>("button")
    const target = buttons[Math.min(pendingFocus.current, buttons.length - 1)]
    pendingFocus.current = null
    ;(target ?? ref.current).focus()
  })

  if (filters.length === 0 && !onClearAll) return null
  return (
    <div
      ref={ref}
      role="group"
      aria-label={labels?.group ?? "適用中の条件"}
      tabIndex={-1}
      data-slot="data-table-applied-filters"
      className={cn("flex flex-wrap items-center gap-2 outline-none", className)}
    >
      {filters.map((filter, index) => (
        <button
          key={filter.id}
          type="button"
          // Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす
          tabIndex={0}
          aria-label={labels?.remove?.(filter.label, filter.value) ?? `${filter.label}：${filter.value}の条件を解除`}
          onClick={() => {
            pendingFocus.current = index
            filter.onRemove()
          }}
          className={cn(
            "inline-flex min-h-8 items-center gap-1 rounded-sm bg-secondary py-1 ps-3 pe-2 text-ui text-secondary-foreground",
            "transition-[background-color] duration-(--duration-fast) ease-standard",
            "outline-none hover:bg-[color-mix(in_srgb,var(--secondary)_94%,var(--foreground))] focus-visible:focus-ring pointer-coarse:min-h-10"
          )}
        >
          <span className="[word-break:auto-phrase]">
            {filter.label}
            {labels?.separator ?? "："}
            {filter.value}
          </span>
          <X aria-hidden="true" className="size-4" />
        </button>
      ))}
      {onClearAll && (
        <Button variant="ghost" size="xs" onClick={onClearAll} className="pointer-coarse:min-h-10">
          {labels?.clearAll ?? "すべて解除"}
        </Button>
      )}
    </div>
  )
}

// 列の表示・非表示、並び替え、固定。Popover などの中に置く。
// 並び替えはドラッグではなくボタンで行う。enableHiding: false の列（識別に必要な列）は隠せない。
// meta.label のない列（選択、行の操作）は対象にしない。
// 固定（pin("start")）と移動（列の順の前と後）の名前と矢印は、列が画面で動く向きにする。右から左に書く表では、固定した列は
// 右端に並び、列の順の前への移動は画面の右への移動になる。向きは列幅の区切りと同じく、DataTable が描いた表の要素の
// 計算済みの direction（tableDirection）から、描画のたびと、文書の中の dir 属性が変わったときに読む。DataTable が描いて
// いない表（表の要素がない）では、左から右に書く表として扱う。
function DataTableColumnOptions<TData extends RowData>({
  table,
  reorder = true,
  pin = true,
  labels,
  className,
}: {
  table: DataTableInstance<TData>
  reorder?: boolean
  pin?: boolean
  /**
   * 列設定と移動ボタンの文言。省略時は日本語。pin の side は、固定した列が並ぶ画面の端（右から左に書く表では right）。
   * moveLeft と moveRight は画面の左と右への移動で、右から左に書く表では、列の順の前への移動に moveRight を使う。
   */
  labels?: Partial<{
    group: string
    alwaysVisible: string
    pin: (column: string, side: "left" | "right") => string
    moveLeft: (column: string) => string
    moveRight: (column: string) => string
  }>
  className?: string
}) {
  const ref = React.useRef<HTMLUListElement>(null)
  const columns = table.getAllLeafColumns().filter((c) => c.columnDef.meta?.label)
  const focusAfter = React.useRef<string | null>(null)
  // 表の文字の向き（tableDirection。列幅の区切りと同じ値）。表の要素がまだない最初の描画の後にも、React が読み直す。
  const key = tableKey(table)
  const direction = React.useSyncExternalStore(
    subscribeDirAttributes,
    () => {
      const element = key && tableElements.get(key)
      return element ? tableDirection(element) : "ltr"
    },
    () => "ltr"
  )
  // 列の順の前（start）と後（end）が、画面のどちら側か
  const startSide = direction === "rtl" ? "right" : "left"
  const moveLabel = (column: string, side: "left" | "right") =>
    side === "left" ? (labels?.moveLeft?.(column) ?? `${column}を左へ移動`) : (labels?.moveRight?.(column) ?? `${column}を右へ移動`)

  React.useEffect(() => {
    if (!focusAfter.current || !ref.current) return
    const el = ref.current.querySelector<HTMLElement>(`[data-focus-key="${focusAfter.current}"]`)
    focusAfter.current = null
    el?.focus()
  })

  const move = (id: string, dir: -1 | 1) => {
    const order = table.getAllLeafColumns().map((c) => c.id)
    const movable = columns.filter((c) => !c.getIsPinned()).map((c) => c.id)
    const neighbor = movable[movable.indexOf(id) + dir]
    if (!neighbor) return
    const a = order.indexOf(id)
    const b = order.indexOf(neighbor)
    ;[order[a], order[b]] = [order[b], order[a]]
    focusAfter.current = `${id}:${dir}`
    table.setColumnOrder(order)
  }

  const unpinned = columns.filter((c) => !c.getIsPinned())
  return (
    <ul ref={ref} data-slot="data-table-column-options" aria-label={labels?.group ?? "列の設定"} className={cn("flex flex-col", className)}>
      {columns.map((column) => {
        const label = columnLabel(column)
        const pinned = column.getIsPinned()
        const index = unpinned.indexOf(column)
        return (
          <li key={column.id} className="flex min-h-control items-center gap-1">
            <Field orientation="horizontal" className="flex-1">
              <Checkbox
                checked={column.getIsVisible()}
                disabled={!column.getCanHide()}
                onCheckedChange={(checked) => column.toggleVisibility(checked)}
              />
              <FieldLabel className="text-ui font-normal [word-break:auto-phrase]">
                {label}
                {!column.getCanHide() && <span className="text-muted-foreground">{labels?.alwaysVisible ?? "（常に表示）"}</span>}
              </FieldLabel>
            </Field>
            {pin && column.getCanPin() && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={labels?.pin?.(label, startSide) ?? `${label}を${startSide === "left" ? "左端" : "右端"}に固定`}
                aria-pressed={pinned === "start"}
                data-focus-key={`${column.id}:pin`}
                onClick={() => {
                  focusAfter.current = `${column.id}:pin`
                  column.pin(pinned ? false : "start")
                }}
                className="pointer-coarse:size-12"
              >
                {pinned ? <PinOff /> : <Pin />}
              </Button>
            )}
            {reorder && (
              <>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={moveLabel(label, startSide)}
                  data-focus-key={`${column.id}:-1`}
                  disabled={Boolean(pinned) || index <= 0}
                  onClick={() => move(column.id, -1)}
                  className="pointer-coarse:size-12"
                >
                  {startSide === "left" ? <ArrowLeft /> : <ArrowRight />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={moveLabel(label, startSide === "left" ? "right" : "left")}
                  data-focus-key={`${column.id}:1`}
                  disabled={Boolean(pinned) || index < 0 || index >= unpinned.length - 1}
                  onClick={() => move(column.id, 1)}
                  className="pointer-coarse:size-12"
                >
                  {startSide === "left" ? <ArrowRight /> : <ArrowLeft />}
                </Button>
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// Pagination を表の状態につなぐ。クライアント側では絞り込み後の件数、サーバー側では rowCount を総件数にする。
// サーバー側で rowCount を渡さない（総件数がわからない）場合は、総件数とページ数を表示しない。
function DataTablePagination<TData extends RowData>({
  table,
  pageSizeOptions,
  hasNextPage,
  disabled,
  disabledReasonId,
  labels,
  unit,
  "aria-label": ariaLabel,
  className,
}: {
  table: DataTableInstance<TData>
  pageSizeOptions?: readonly number[]
  /** 総件数がわからないときに、次のページがあるか */
  hasNextPage?: boolean
  disabled?: boolean
  /** disabled の理由の文の id（PaginationControls と同じ） */
  disabledReasonId?: string
  labels?: PaginationLabels
  /** 件数の単位。省略時は PaginationControls の「件」。 */
  unit?: string
  "aria-label"?: string
  className?: string
}) {
  const { pageIndex, pageSize } = table.atoms.pagination.get()
  const known = !table.options.manualPagination || table.options.rowCount !== undefined
  const onPageChange = React.useCallback((page: number) => table.setPageIndex(page - 1), [table])
  return (
    <PaginationControls
      className={className}
      page={pageIndex + 1}
      pageSize={pageSize}
      totalCount={known ? table.getRowCount() : undefined}
      hasNextPage={hasNextPage}
      disabled={disabled}
      disabledReasonId={disabledReasonId}
      labels={labels}
      unit={unit}
      aria-label={ariaLabel}
      pageSizeOptions={pageSizeOptions}
      onPageChange={onPageChange}
      onPageSizeChange={(size, page) => table.setPagination({ pageIndex: page - 1, pageSize: size })}
    />
  )
}

// データ未登録、検索結果なし、取得失敗の表示。表の本文の中に、Advanced Components の Empty で描く。
// status を省略すると、DataTable が置いた行の種類（empty、no-results、error）から決まる。
// 取得失敗は、操作の結果として後から表示されるため role="alert" で知らせる（docs/web/components/empty.md）。
// tone="error" は、以前の API との互換のために残している（status="error" と同じ）。
function DataTableMessage({
  title,
  description,
  action,
  icon,
  status,
  tone,
  className,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  /** Lucide のアイコン。省略すると状態に応じたアイコン。false で表示しない */
  icon?: React.ReactNode | false
  status?: EmptyStatus
  /** @deprecated status="error" を使う */
  tone?: "default" | "error"
  className?: string
}) {
  const kind = React.useContext(MessageKindContext)
  const resolved: EmptyStatus = status ?? (tone === "error" ? "error" : kind)
  const Icon = resolved === "error" ? CircleAlert : resolved === "no-results" ? SearchX : Inbox
  return (
    <Empty
      status={resolved}
      role={resolved === "error" ? "alert" : undefined}
      data-message="data-table"
      className={cn("py-10", className)}
    >
      <EmptyHeader>
        {icon !== false && <EmptyMedia variant="icon">{icon ?? <Icon />}</EmptyMedia>}
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  )
}

// 再取得中の表示。表示中のデータを残したまま、更新していることを示す。
function DataTableRefreshing({ className, children = "更新中" }: { className?: string; children?: React.ReactNode }) {
  return (
    <span data-slot="data-table-refreshing" className={cn("inline-flex items-center gap-2 text-ui text-muted-foreground", className)}>
      <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
      {children}
    </span>
  )
}

// 選択の件数をまとめる。selectedCount はすべてのページ、hiddenCount は現在の表示に含まれない件数。
function getSelectionSummary<TData extends RowData>(table: DataTableInstance<TData>) {
  const selectedIds = table.getSelectedRowIds()
  const visible = table.getRowModel().rows.filter((r) => r.getIsSelected()).length
  return {
    selectedIds,
    selectedCount: selectedIds.length,
    visibleSelectedCount: visible,
    hiddenCount: selectedIds.length - visible,
    pageAllSelected: table.getRowModel().rows.length > 0 && table.getIsAllPageRowsSelected(),
  }
}

export {
  DataTable,
  DataTableAppliedFilters,
  DataTableColumnHeader,
  DataTableColumnOptions,
  DataTableMessage,
  DataTablePageCheckbox,
  DataTablePagination,
  DataTableRefreshing,
  DataTableResizeHandle,
  DataTableRowCheckbox,
  DataTableRowTrigger,
  DataTableSearch,
  DataTableSelectionBar,
  dataTableDefaults,
  dataTableFeatures,
  getSelectionSummary,
  useDataTableStatus,
}
export type { AppliedFilter, DataTableAnnouncementLabels, DataTableColumnMeta, DataTableFeatures, DataTableInstance, DataTableRow, DataTableSelectionBarProps, DataTableStatus }
