import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  useTable,
  type ColumnFiltersState,
  type ColumnOrderState,
  type ColumnPinningState,
  type ColumnSizingState,
  type ColumnVisibilityState,
  type PaginationState,
  type RowSelectionState,
  type SortingState,
} from "@tanstack/react-table"
import { ChevronDown, Columns3, Mail, SlidersHorizontal, Trash2 } from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DataTable,
  DataTableAppliedFilters,
  DataTableColumnOptions,
  DataTableMessage,
  DataTablePagination,
  DataTableRefreshing,
  DataTableSearch,
  DataTableSelectionBar,
  dataTableDefaults,
  dataTableFeatures,
  getSelectionSummary,
  type AppliedFilter,
  type DataTableStatus,
} from "@/components/ui/data-table"
import { Field, FieldItem, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { useToast } from "@/components/ui/toast"

import {
  customers as allCustomers,
  deleteCustomers,
  fetchCustomers,
  mockServer,
  queryCustomers,
  owners,
  regions,
  type ContractStatus,
  type Customer,
  type CustomerPage,
  type CustomerQuery,
} from "../../data/data-display/customers"
import { CustomerDetail, FilterSelect, RowActionContext, customerColumns, localizedRegionLabel, localizedStatusOptions } from "./customer-parts"
import { usePreviewLocale } from "../../preview-locale"
import { englishAppliedFilterLabels, englishColumnOptionLabels, englishPaginationLabels, englishTableAnnouncements, englishSelectionLabels } from "./table-control-labels"

// 顧客管理の画面。検索、絞り込み、並べ替え、行の選択と一括操作、列の設定、ページ送り、詳細の表示を組み合わせる。
// mode="client" … 全件をブラウザに持ち、TanStack Table が絞り込み、並べ替え、ページ送りを行う
// mode="server" … 1 ページ分だけを模擬のサーバーから受け取る。表は manual* で処理を行わない

const ownerOptions = owners.map((o) => ({ value: o, label: o }))
const narrowHidden: ColumnVisibilityState = { seats: false, phone: false, renewalDate: false }
// 最初に固定する列は、ページの URL でも指定できる（#/data-table?pin-end=actions、pin-start=select,status）。列の設定は
// 左端への固定だけを切り替えるため、右端に固定した列の動作（キーボードでフォーカスした要素が隠れないこと）を確かめるときに使う。
const hashParams = () => new URLSearchParams(window.location.hash.split("?")[1] ?? "")
function initialPinning(): ColumnPinningState {
  const params = hashParams()
  const list = (name: string, fallback: string[]) => params.get(name)?.split(",").filter(Boolean) ?? fallback
  return { start: list("pin-start", ["select", "company"]), end: list("pin-end", []) }
}
// 列の幅の上限は、ページの URL で外せる（#/data-table?max-size=none）。製品が dataTableDefaults.defaultColumn を含めずに
// 自分の defaultColumn を渡したとき（列に maxSize がないとき）の区切りの動作を確かめるときに使う。
function initialDefaultColumn() {
  return hashParams().get("max-size") === "none" ? { minSize: 80 } : dataTableDefaults.defaultColumn
}
// 表を右から左に書く（#/data-table?dir=rtl。表の外側の要素に dir="rtl"）。列幅の区切りの ← → キーとドラッグ、列の設定の
// 固定と移動のボタンの名前が、表の向きに従うことを確かめるときに使う。resize-direction（ltr か rtl）は、useTable に
// columnResizeDirection を渡す（DataTable は表の向きから決めず、キーとドラッグがその値に従う）。resize-direction=undefined は、
// 値が undefined の columnResizeDirection を渡す（渡した場合は、値が undefined でも DataTable は決めない）。
function initialDir() {
  return hashParams().get("dir") === "rtl" ? "rtl" : undefined
}
function initialResizeDirection(): { columnResizeDirection?: "ltr" | "rtl" } {
  const value = hashParams().get("resize-direction")
  if (value === "undefined") return { columnResizeDirection: undefined }
  return value === "ltr" || value === "rtl" ? { columnResizeDirection: value } : {}
}

type Filters = { search: string; status: ContractStatus | null; owner: string | null; regions: string[] }
const noFilters: Filters = { search: "", status: null, owner: null, regions: [] }

function useIsNarrow() {
  const [narrow] = useState(() => window.matchMedia("(max-width: 39.99rem)").matches)
  return narrow
}

// 一覧の上の設定（その他の条件、列の表示）。Popover で開く。
function SettingsPopover({
  label,
  icon,
  count,
  title,
  testId,
  children,
}: {
  label: string
  icon: ReactNode
  count?: number
  title: string
  testId: string
  children: ReactNode
}) {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" className="text-ui" data-testid={testId} />}>
        {icon}
        {label}
        {count ? <span className="tabular-nums">（{count}）</span> : null}
        <ChevronDown className="motion-safe:transition-transform motion-safe:duration-(--duration-normal) [[data-popup-open]_&]:rotate-180" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22.5rem,calc(100vw-2rem))]">
        <PopoverHeader>
          <PopoverTitle>{title}</PopoverTitle>
        </PopoverHeader>
        {children}
      </PopoverContent>
    </Popover>
  )
}

export function CustomerTable({ mode, testId }: { mode: "client" | "server"; testId: string }) {
  const __previewLocale = usePreviewLocale()
  const narrow = useIsNarrow()
  const [filters, setFilters] = useState<Filters>(noFilters)
  const [sorting, setSorting] = useState<SortingState>([])
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 50 })
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>(narrow ? narrowHidden : {})
  const [columnOrder, setColumnOrder] = useState<ColumnOrderState>([])
  // 狭い画面では、固定する会社名の列を細くし、横にスクロールする範囲を残す。
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>(narrow ? { company: 168 } : {})
  const [columnPinning, setColumnPinning] = useState<ColumnPinningState>(initialPinning)
  const [defaultColumn] = useState(initialDefaultColumn)
  const [dir] = useState(initialDir)
  const [resizeDirection] = useState(initialResizeDirection)
  const [openId, setOpenId] = useState<string | null>(null)
  const [allMatching, setAllMatching] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  // 削除の後にフォーカスを移す先。削除した先頭の行の位置（ページの中の何行目か）を覚えておく。
  const [focusAfterDelete, setFocusAfterDelete] = useState<number | null>(null)
  const [dialogClosed, setDialogClosed] = useState(true)
  const [data, setData] = useState<Customer[]>(allCustomers)
  const container = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const { toast } = useToast()

  // ---------------------------------------------------------------- server
  const [page, setPage] = useState<CustomerPage>({ rows: [], total: 0 })
  const [status, setStatus] = useState<DataTableStatus>(mode === "server" ? "loading" : "ready")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const requestId = useRef(0)
  const [reloadKey, setReloadKey] = useState(0)

  // 検索語は入力が止まってから 300ms 後に送る（IME の変換中は DataTableSearch が値を渡さない）。
  useEffect(() => {
    if (mode !== "server") return
    const t = setTimeout(() => setDebouncedSearch(filters.search), 300)
    return () => clearTimeout(t)
  }, [mode, filters.search])

  const latestQuery = useRef("")
  const query: CustomerQuery = useMemo(
    () => ({
      search: debouncedSearch,
      status: filters.status,
      owner: filters.owner,
      regions: filters.regions,
      sort: sorting[0] ? { id: sorting[0].id as NonNullable<CustomerQuery["sort"]>["id"], desc: sorting[0].desc } : null,
      pageIndex: pagination.pageIndex,
      pageSize: pagination.pageSize,
    }),
    [debouncedSearch, filters.status, filters.owner, filters.regions, sorting, pagination]
  )

  latestQuery.current = JSON.stringify(query)

  useEffect(() => {
    if (mode !== "server") return
    // 要求ごとに番号を付け、最新の要求の応答だけを表示する。古い応答で上書きしない。
    const id = ++requestId.current
    const requested = JSON.stringify(query)
    const controller = new AbortController()
    setStatus((s) => (s === "loading" ? "loading" : "refreshing"))
    fetchCustomers(query, controller.signal).then(
      (result) => {
        // 最新の要求の応答で、かつ現在の検索・絞り込み・並べ替え・ページと同じ条件のときだけ表示し、操作を有効に戻す。
        if (id !== requestId.current || requested !== latestQuery.current) return
        setPage(result)
        setStatus("ready")
      },
      (error: unknown) => {
        if (id !== requestId.current || (error instanceof DOMException && error.name === "AbortError")) return
        setStatus("error")
      }
    )
    return () => controller.abort()
  }, [mode, query, reloadKey])

  // ---------------------------------------------------------------- client
  const columnFilters: ColumnFiltersState = useMemo(() => {
    if (mode === "server") return []
    const list: ColumnFiltersState = []
    if (filters.search) list.push({ id: "company", value: filters.search })
    if (filters.status) list.push({ id: "status", value: filters.status })
    if (filters.owner) list.push({ id: "owner", value: filters.owner })
    if (filters.regions.length) list.push({ id: "region", value: filters.regions })
    return list
  }, [mode, filters])

  const columns = useMemo(() => customerColumns(__previewLocale), [__previewLocale])

  const table = useTable({
    ...dataTableDefaults,
    ...resizeDirection,
    defaultColumn,
    features: dataTableFeatures,
    columns,
    data: mode === "server" ? page.rows : data,
    getRowId: (row) => row.id,
    state: { sorting, pagination, rowSelection, columnVisibility, columnOrder, columnSizing, columnPinning, columnFilters },
    onSortingChange: (u) => {
      setSorting(u)
      setPagination((p) => ({ ...p, pageIndex: 0 }))
    },
    onPaginationChange: setPagination,
    onRowSelectionChange: (u) => {
      setAllMatching(false)
      setRowSelection(u)
    },
    onColumnVisibilityChange: setColumnVisibility,
    onColumnOrderChange: setColumnOrder,
    onColumnSizingChange: setColumnSizing,
    onColumnPinningChange: setColumnPinning,
    onColumnFiltersChange: () => {},
    autoResetPageIndex: false,
    ...(mode === "server" && { manualFiltering: true, manualSorting: true, manualPagination: true, rowCount: page.total }),
  })

  const updateFilters = useCallback((patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }))
    // 条件が変わったら最初のページに戻す。「全データを選択中」は条件に結びつくため解除する。
    setPagination((p) => ({ ...p, pageIndex: 0 }))
    setAllMatching(false)
  }, [])

  const clearAll = () => updateFilters(noFilters)
  // 「すべて解除」と「条件をすべて解除」のボタンは、解除すると表示が消える（適用中の条件、0 件の表示）。
  // フォーカスが <body> に落ちないよう、条件を入力し直す起点の検索欄へ移す。
  const clearAllAndFocusSearch = () => {
    clearAll()
    searchRef.current?.focus()
  }
  const anyFilter = Boolean(filters.search || filters.status || filters.owner || filters.regions.length)

  // Popover の中の条件だけを、解除できる形で一覧の上に示す。
  const applied: AppliedFilter[] = filters.regions.map((r) => ({
    id: `region-${r}`,
    label: __previewLocale === "en" ? "Region" : "地域",
    value: localizedRegionLabel(r, __previewLocale),
    onRemove: () => updateFilters({ regions: filters.regions.filter((x) => x !== r) }),
  }))

  const summary = getSelectionSummary(table)
  const matchingCount = mode === "server" ? page.total : table.getFilteredRowModel().rows.length
  const totalShown = mode === "server" ? page.total : table.getFilteredRowModel().rows.length
  const effectiveSelected = allMatching ? matchingCount : summary.selectedCount

  const openCustomer = (mode === "server" ? page.rows : data).find((c) => c.id === openId) ?? null

  const clearSelection = () => {
    setRowSelection({})
    setAllMatching(false)
    setConfirmDelete(false)
  }

  // 一括削除。削除の要求が終わるまで Alert Dialog を開いたままにし、実行のボタンを処理中にする。
  // 成功：Dialog を閉じ、削除した先頭の行の位置にある行（なければ次に操作する要素）へフォーカスを移す。
  // 失敗：Dialog を閉じ、選択を残す。フォーカスは削除のボタンに戻る（Alert Dialog の既定）。
  const deleteSelected = async () => {
    const count = effectiveSelected
    const ids =
      mode === "client"
        ? allMatching
          ? table.getFilteredRowModel().rows.map((r) => r.id)
          : summary.selectedIds
        : allMatching
          ? queryCustomers({ ...query, pageIndex: 0, pageSize: Number.MAX_SAFE_INTEGER }, allCustomers.filter((c) => !mockServer.deleted.has(c.id))).rows.map((c) => c.id)
          : summary.selectedIds
    const pageRows = table.getRowModel().rows
    const firstIndex = Math.max(0, pageRows.findIndex((r) => ids.includes(r.id)))
    setDeleting(true)
    try {
      await deleteCustomers(ids)
    } catch {
      setDeleting(false)
      setConfirmDelete(false)
      toast({ variant: "destructive", title: __previewLocale === "en" ? "Could not delete customers" : "顧客を削除できませんでした", description: __previewLocale === "en" ? "Your selection is preserved. Please try again later." : "選択はそのまま残しています。時間をおいて、もう一度お試しください。" })
      return
    }
    const removed = new Set(ids)
    if (mode === "client") setData((d) => d.filter((c) => !removed.has(c.id)))
    else setReloadKey((k) => k + 1)
    if (openId && removed.has(openId)) setOpenId(null)
    setFocusAfterDelete(firstIndex)
    setDeleting(false)
    setRowSelection({})
    setAllMatching(false)
    setConfirmDelete(false)
    toast({ variant: "success", title: __previewLocale === "en" ? `Deleted ${count.toLocaleString("en-US")} customers` : `${count.toLocaleString("ja-JP")}件の顧客を削除しました` })
  }

  // 削除の後のフォーカス。Dialog が閉じ終わり、表が最新の状態になってから移す。
  // 1. 削除した先頭の行と同じ位置の行（なければページの最後の行）の会社名のボタン
  // 2. 行がない場合は、空の状態の主要な操作（顧客を登録する、条件をすべて解除）
  // 3. それもない場合は検索欄
  const status_ = mode === "server" ? status : "ready"
  useEffect(() => {
    if (focusAfterDelete === null || !dialogClosed || status_ !== "ready") return
    const frame = requestAnimationFrame(() => {
      const root = container.current
      if (!root) return
      const triggers = root.querySelectorAll<HTMLElement>("[data-slot=data-table-row-trigger]")
      const target =
        triggers[Math.min(focusAfterDelete, triggers.length - 1)] ??
        root.querySelector<HTMLElement>("[data-slot=empty-content] button") ??
        searchRef.current
      target?.focus()
      setFocusAfterDelete(null)
    })
    return () => cancelAnimationFrame(frame)
  })

  // 閉じた後は、最後に開いた行の会社名のボタンにフォーカスを戻す。
  // 閉じる時点では openId が null になっているため、開いた行の ID を別に覚えておく。
  const lastOpenId = useRef<string | null>(null)
  if (openId) lastOpenId.current = openId
  const rowTrigger = () =>
    lastOpenId.current
      ? (container.current?.querySelector<HTMLElement>(`[data-row-id="${lastOpenId.current}"] [data-slot=data-table-row-trigger]`) ?? null)
      : null

  const isEmptyData = mode === "client" ? data.length === 0 : false

  return (
    <RowActionContext.Provider
      value={(action, c) =>
        toast(
          action === "compose"
            ? { title: __previewLocale === "en" ? `Compose email to ${c.company}` : `${c.company}宛てのメールを作成します`, description: __previewLocale === "en" ? "The preview does not send email." : "プレビューでは送信しません。" }
            : { variant: "success", title: __previewLocale === "en" ? `Copied customer ID ${c.id}` : `顧客ID ${c.id} をコピーしました` }
        )
      }
    >
      <div data-testid={testId} className="flex flex-col gap-4">
        <div role="search" aria-label={__previewLocale === "en" ? "Searching for and filtering customers" : "顧客の検索と絞り込み"} className="flex flex-wrap items-center gap-3">
          <DataTableSearch
            ref={searchRef}
            data-testid={`${testId}-search`}
            className="sm:max-w-72"
            placeholder={__previewLocale === "en" ? "Search by company name" : "会社名で検索"}
            value={filters.search}
            onValueChange={(search) => updateFilters({ search })}
          />
          <FilterSelect
            label={__previewLocale === "en" ? "Contract status" : "契約状況"}
            testId={`${testId}-status`}
            value={filters.status}
            options={localizedStatusOptions(__previewLocale)}
            onChange={(v) => updateFilters({ status: v as ContractStatus | null })}
          />
          <FilterSelect label={__previewLocale === "en" ? "Owner" : "担当者"} testId={`${testId}-owner`} value={filters.owner} options={ownerOptions} onChange={(v) => updateFilters({ owner: v })} />
          <SettingsPopover
            label={__previewLocale === "en" ? "Other criteria" : "その他の条件"}
            title={__previewLocale === "en" ? "Other criteria" : "その他の条件"}
            icon={<SlidersHorizontal />}
            count={filters.regions.length}
            testId={`${testId}-more`}
          >
            <Field>
            <FieldSet>
              <FieldLegend variant="label">{__previewLocale === "en" ? "Region" : "地域"}</FieldLegend>
              <div className="grid grid-cols-2 gap-x-4">
                {regions.map((r) => (
                  <FieldItem key={r}>
                    <Checkbox
                      checked={filters.regions.includes(r)}
                      onCheckedChange={(checked) =>
                        updateFilters({ regions: checked ? [...filters.regions, r] : filters.regions.filter((x) => x !== r) })
                      }
                    />
                    <FieldLabel>{localizedRegionLabel(r, __previewLocale)}</FieldLabel>
                  </FieldItem>
                ))}
              </div>
            </FieldSet>
            </Field>
          </SettingsPopover>
          <SettingsPopover label={__previewLocale === "en" ? "Show columns" : "列の表示"} title={__previewLocale === "en" ? "Show columns" : "列の表示"} icon={<Columns3 />} testId={`${testId}-columns`}>
            <DataTableColumnOptions table={table} labels={__previewLocale === "en" ? englishColumnOptionLabels : undefined} />
          </SettingsPopover>
        </div>

        {(applied.length > 0 || anyFilter) && (
          <DataTableAppliedFilters filters={applied} onClearAll={anyFilter ? clearAllAndFocusSearch : undefined} labels={__previewLocale === "en" ? englishAppliedFilterLabels : undefined} />
        )}

        {/* 件数と一括操作は同じ行に置き、選択しても表の位置を動かさない。 */}
        <div className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2" data-testid={`${testId}-status-row`}>
          {effectiveSelected > 0 ? (
              <DataTableSelectionBar
                className="flex-1"
                // 再取得中と取得失敗の間は、表示中の行が最新の条件の結果と確定していないため、一括操作を受け付けない。
                disabled={status_ !== "ready"}
                selectedCount={summary.selectedCount}
                hiddenCount={summary.hiddenCount}
                labels={__previewLocale === "en" ? englishSelectionLabels : undefined}
                disabledReason={__previewLocale === "en" ? "Unavailable until the refresh finishes" : undefined}
                onClearSelection={clearSelection}
                selectAll={{
                  matchingCount,
                  pageAllSelected: summary.pageAllSelected,
                  allSelected: allMatching,
                  // クライアント側：絞り込み後の全行を ID で選ぶ。
                  // サーバー側：読み込んでいない行は ID で選べないため、「条件に一致する全データ」を選んだ状態として持つ。
                  onSelectAll: () => (mode === "client" ? table.toggleAllRowsSelected(true) : setAllMatching(true)),
                }}
              >
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => toast({ title: __previewLocale === "en" ? `Send notification email to ${effectiveSelected.toLocaleString("en-US")} customers` : `${effectiveSelected.toLocaleString("ja-JP")}件にお知らせメールを送ります`, description: __previewLocale === "en" ? "The preview does not send email." : "プレビューでは送信しません。" })}
                >
                  <Mail />
                  <span className="max-sm:sr-only">{__previewLocale === "en" ? "Send email" : "メールを送信"}</span>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setConfirmDelete(true)} className="text-destructive">
                  <Trash2 />
                  {/* 危険な操作は、狭い画面でも文字を残す。 */}{__previewLocale === "en" ? "Delete" : "削除"}</Button>
              </DataTableSelectionBar>
          ) : (
            <p className="text-ui tabular-nums" aria-live="polite" data-testid={`${testId}-count`}>
              {status_ === "loading" ? (__previewLocale === "en" ? "Loading" : "読み込み中") : status_ === "error" ? (__previewLocale === "en" ? "Could not load the count" : "件数を取得できませんでした") : __previewLocale === "en" ? `${totalShown.toLocaleString("en-US")} items` : `${totalShown.toLocaleString("ja-JP")}件`}
            </p>
          )}
          {status_ === "refreshing" && <DataTableRefreshing className="ms-auto" />}
        </div>
        {/* 危険な一括操作は Alert Dialog で確かめる。 */}
        <AlertDialog
          open={confirmDelete}
          onOpenChange={(open) => !deleting && setConfirmDelete(open)}
          onOpenChangeComplete={(open) => setDialogClosed(!open)}
        >
          <AlertDialogContent
            data-testid={`${testId}-confirm`}
            // 削除に成功したときは、消えた削除のボタンではなく、上の効果で次の操作の対象へ移す。
            finalFocus={() => (focusAfterDelete === null ? true : false)}
          >
            <AlertDialogHeader>
            <AlertDialogTitle>{__previewLocale === "en" ? `Delete ${effectiveSelected.toLocaleString("en-US")} customers?` : `${effectiveSelected.toLocaleString("ja-JP")}件の顧客を削除しますか？`}</AlertDialogTitle>
              <AlertDialogDescription>{__previewLocale === "en" ? "Once deleted, this action cannot be undone. You will also no longer be able to view the contract and billing history." : "削除すると元に戻せません。契約と請求の履歴も表示できなくなります。"}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>{__previewLocale === "en" ? "Cancel" : "キャンセル"}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" loading={deleting} onClick={deleteSelected}>
                {__previewLocale === "en" ? `Delete ${effectiveSelected.toLocaleString("en-US")} customers` : `${effectiveSelected.toLocaleString("ja-JP")}件を削除する`}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <div ref={container} dir={dir}>
          <DataTable
            announcementLabels={__previewLocale === "en" ? englishTableAnnouncements : undefined}
            table={table}
            layout="fixed"
            variant="striped"
            status={status_}
            filtered={anyFilter}
            caption={mode === "client" ? (__previewLocale === "en" ? "Customer list" : "顧客の一覧") : (__previewLocale === "en" ? "Customer list with server processing" : "顧客の一覧（サーバー側の処理）")}
            onRowOpen={(row) => setOpenId(row.id)}
            activeRowId={openId}
            // 読み込み中の行数を表示予定の行数に合わせ、読み込みの後に下の内容を動かさない。
            // 総件数がわかっている場合（2 回目以降）は、そのページに表示する行数。初回は表示件数（ページサイズ）。
            loadingRowCount={
              page.total > 0
                ? Math.max(1, Math.min(pagination.pageSize, page.total - pagination.pageIndex * pagination.pageSize))
                : pagination.pageSize
            }
            empty={
              isEmptyData ? (
                <DataTableMessage
                  title={__previewLocale === "en" ? "The customer has not been registered yet" : "顧客はまだ登録されていません"}
                  description={__previewLocale === "en" ? "When you register your first customer, a list will appear here." : "最初の顧客を登録すると、ここに一覧が表示されます。"}
                  action={<Button size="sm" onClick={() => setData(allCustomers)}>{__previewLocale === "en" ? "Register a customer" : "顧客を登録する"}</Button>}
                />
              ) : undefined
            }
            noResults={
              <DataTableMessage
                title={__previewLocale === "en" ? "No customers match the criteria" : "条件に一致する顧客はいません"}
                description={__previewLocale === "en" ? "Please change the search term or filter criteria." : "検索語や絞り込みの条件を変えてください。"}
                action={
                  <Button variant="outline" size="sm" onClick={clearAllAndFocusSearch}>{__previewLocale === "en" ? "Clear all filters" : "条件をすべて解除"}</Button>
                }
              />
            }
            error={
              <DataTableMessage
                status="error"
                title={__previewLocale === "en" ? "Unable to retrieve the list of customers" : "顧客の一覧を取得できませんでした"}
                description={__previewLocale === "en" ? "Unable to connect to the server. Please wait a while and try again." : "サーバーに接続できませんでした。時間をおいて、もう一度お試しください。"}
                action={
                  <Button variant="outline" size="sm" onClick={() => setReloadKey((k) => k + 1)}>{__previewLocale === "en" ? "Retry" : "再試行"}</Button>
                }
              />
            }
          />
          <CustomerDetail customer={openCustomer} onClose={() => setOpenId(null)} returnFocus={rowTrigger} />
        </div>

        <DataTablePagination table={table} disabled={status_ === "loading"} className="mt-2" unit={__previewLocale === "en" ? " items" : undefined} labels={__previewLocale === "en" ? englishPaginationLabels : undefined} aria-label={__previewLocale === "en" ? "Customer table pagination" : undefined} />

        {mode === "server" && (
          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
            <p className="text-caption text-muted-foreground">{__previewLocale === "en" ? "Simulated server operation" : "模擬のサーバーの操作"}</p>
            <Button
              variant="outline"
              size="xs"
              data-testid={`${testId}-fail`}
              onClick={() => {
                mockServer.failNext = true
                setReloadKey((k) => k + 1)
              }}
            >{__previewLocale === "en" ? "Cause acquisition to fail" : "取得に失敗させる"}</Button>
            <Button variant="outline" size="xs" data-testid={`${testId}-reload`} onClick={() => setReloadKey((k) => k + 1)}>{__previewLocale === "en" ? "Update to the latest information" : "最新の情報に更新"}</Button>
          </div>
        )}
      </div>
    </RowActionContext.Provider>
  )
}

