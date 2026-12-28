"use client"

import * as React from "react"
import { usePageLocale, usePageText } from "./locale"
import { createColumnHelper, useTable, type ColumnPinningState, type ColumnVisibilityState } from "@tanstack/react-table"
import { ChevronDown, Columns3, Ellipsis, SlidersHorizontal } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DataTable,
  DataTableAppliedFilters,
  DataTableColumnHeader,
  DataTableColumnOptions,
  DataTableMessage,
  DataTablePageCheckbox,
  DataTablePagination,
  DataTableRowCheckbox,
  DataTableRowTrigger,
  DataTableSearch,
  DataTableSelectionBar,
  dataTableDefaults,
  dataTableFeatures,
  useDataTableStatus,
  type AppliedFilter,
  type DataTableFeatures,
} from "@/components/ui/data-table"
import { Drawer, DrawerBody, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldDescription, FieldItem, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import type { TableDensity } from "@/components/ui/table"
import { useToast } from "@/components/ui/toast"
import { useIsMobile } from "@/hooks/use-mobile"
import { AccessState } from "@/patterns/access-state"
import { useBrowseData } from "@/patterns/browse-data"
import { countActiveFilters, useBrowseQuery, useFilterDraft, type BrowseQuery } from "@/patterns/browse-query"
import { BulkResultAlert, BulkRunStatus } from "@/patterns/bulk-actions"
import { BulkRequestError, isBulkFullySucceeded, useBulkAction, useBulkSelection, type BulkItemResult, type BulkTarget } from "@/patterns/bulk-selection"
import { ConfirmActionDialog, useShownContent, useUndoableAction } from "@/patterns/confirm-action"
import { DataRegionError } from "@/patterns/data-states"
import { escapeCsvCell, exportFileName, exportScopeLabel, type ExportScope } from "@/patterns/export"
import { decideAccess } from "@/patterns/access-decision"
import { BlockedReason, MenuBlockedReason, useBlockedPress } from "@/patterns/blocked-press"
import { useScopeGuard } from "@/patterns/scope-guard"
import { captureListPosition, RecheckReturn, useListPositionRestore, type ListPosition } from "@/patterns/list-detail"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { TableScrollArea } from "@/patterns/table-scroll-area"

import {
  defaultCustomerFilters,
  defaultDiscardOnError,
  formatCount,
  formatDateTime,
  formatYen,
  labelOf,
  permitLatest,
  localizePermit,
  permitOf,
  standingLabels,
  statusLabels,
  menuReasonOf,
  restrictionKindOf,
  temporaryReason,
  uniqueReasons,
  UNASSIGNED,
  UNAVAILABLE,
  viewAccessOf,
  type AccessInput,
  type CustomerFilters,
  type CustomerListPage,
  type CustomerRecord,
  type CustomerStanding,
  type Option,
  type OwnerOption,
} from "./customer-data"
import { AccessPending, accessFailed, Facts } from "./record-parts"
import { PageLocaleProvider } from "./locale"

// Flow Design Pages / Data Management：Data List（顧客の一覧）。資料は docs/web/pages/data-list.md。
// 対象を理解する → 検索と絞り込み → 対象を特定する → 確かめる（簡易の詳細）・操作する、の順に並べる。
//
// - 条件（検索語、絞り込み、並び順、ページ）は製品が制御する（query と onQueryChange）。URL への同期、検索語の扱い
//   （URL に入れない）は製品の責務。検索、絞り込み、並び順の変更で 1 ページ目に戻し、ページの件数の変更では、
//   表示していた先頭の行を含むページへ移る（useBrowseQuery の keep-position）。同じ条件の取得し直しでは、ページを保つ。
// - 取得は useBrowseData（dataScopeKey に認可の範囲を含める）。行に依存する操作は canOperate のときだけ受け付ける。
// - 一括操作は useBulkSelection、useBulkAction、ConfirmActionDialog（progress="external"、targetKey）。
//   ページの選択と、検索結果の全件の選択を区別する。表示していない選択の件数を示す。
//   結果が不明な行は、現在の認可で状態を照会する（再実行しない）。確定した失敗だけを再試行する。
// - 書き出しは、範囲（選んだ行、表示中のページ、検索結果）を始めた場所で決め、選択の書き出しを全件へ広げない。
//   個人情報の列を含む場合だけ、ダウンロードの前に確かめる。
// - 簡易の詳細は、非モーダルの Sheet（mode="view"）。別の行を選ぶと、閉じずに切り替わる。専用の詳細へ移る入口を置く。
// - 一覧から離れる直前に、位置、選択、表示の設定、取得したデータを onRemember で渡す。戻ったときは restore で受け取り、
//   1 回だけ復元する（list-and-detail.md の「一覧への復帰」）。

export type DataListQuery = BrowseQuery<CustomerFilters>
export type CustomerBulkAction = { type: "archive" } | { type: "restore" } | { type: "assign-owner"; ownerId: string | null }
export type DataListView = { columnVisibility: ColumnVisibilityState; columnPinning: ColumnPinningState; density: TableDensity }
export type DataListSnapshot = {
  position: ListPosition
  /** ID で選んだ行（検索結果の全件の選択は記録しない。戻ったときに対象が広がるため） */
  selectedIds: string[]
  view: DataListView
  /** 離れる時点の、現在の条件の取得の結果。scope は取得したときの dataScopeKey */
  data: { data: CustomerListPage; key: string; fetchedAt: number | null; scope: string } | null
}
/** 書き出しの対象。選んだ行と表示中のページは ID、検索結果は条件で渡す（選択の書き出しを、暗黙に全件へ広げない） */
export type ExportTarget = { kind: "ids"; ids: string[] } | { kind: "query"; search: string; filters: CustomerFilters; sorting: DataListQuery["sorting"] }

export type DataListProps = AccessInput & {
  /** 画面のスコープ（利用者と組織）。選択、一括操作、取り消しの境界 */
  scopeKey: string
  /** 取得したデータのスコープ（利用者、組織、認可の版） */
  dataScopeKey: string
  query: DataListQuery
  onQueryChange: (query: DataListQuery) => void
  fetchPage: (query: DataListQuery, context: { signal: AbortSignal }) => Promise<CustomerListPage>
  /** 検索結果の全件の選択の対象を、実行の時点で固定する */
  fetchMatchingIds: (query: Pick<DataListQuery, "search" | "filters">, context: { signal: AbortSignal }) => Promise<string[]>
  /** 一括操作。ID ごとの結果を返す。要求の全体が拒否された場合は BulkRequestError（failed）、結果が不明な場合はそれ以外の例外 */
  runBulk: (ids: string[], action: CustomerBulkAction, context: { signal: AbortSignal }) => Promise<BulkItemResult[]>
  /** 結果が不明な一括操作の照会。閲覧できない、存在しない ID は null */
  fetchStates: (ids: string[]) => Promise<Record<string, { status: CustomerRecord["status"]; ownerId: string | null } | null>>
  /** 1 件のアーカイブと解除（取り消せる操作）。確定した失敗は FormSaveError（failed）、それ以外の例外は結果が不明 */
  archive: (record: Pick<CustomerRecord, "id" | "version">) => Promise<Pick<CustomerRecord, "id" | "version">>
  restoreArchived: (record: Pick<CustomerRecord, "id" | "version">) => Promise<Pick<CustomerRecord, "id" | "version">>
  fetchExportRows: (target: ExportTarget) => Promise<CustomerRecord[]>
  regionOptions: readonly Option[]
  planOptions: readonly Option[]
  /** 担当者の選択肢（絞り込みと担当者の変更）。null は取得中か、取得できなかった */
  ownerOptions: readonly OwnerOption[] | null
  /** 担当者の選択肢を取得できなかった（取得中と区別する） */
  ownerOptionsFailed?: boolean
  /** 簡易の詳細（Sheet）を開いている顧客 */
  openId: string | null
  onOpenChange: (id: string | null) => void
  onOpenRecord: (id: string) => void
  onEditRecord: (id: string) => void
  onCreate: () => void
  /** 取り込みの入口。省略すると置かない */
  onImport?: () => void
  /** 一覧から離れる直前に呼ぶ（製品が履歴の項目ごとに保存する） */
  onRemember?: (snapshot: DataListSnapshot) => void
  /** 戻ったときの記録（同じスコープ、同じ条件の場合だけ製品が渡す） */
  restore?: DataListSnapshot | null
  /** 縦のスクロールの領域。省略すると文書の全体 */
  scrollElement?: React.RefObject<HTMLElement | null>
  /** 業務データの変更の知らせ。変わると、同じ条件で取得し直す */
  refreshKey?: number
  /** 取得の失敗の理由の文（確定した失敗の場合）。null は既定の文 */
  errorMessage?: (error: unknown) => string | null
  /**
   * 取得し直しの失敗のうち、前の行を表示し続けてはいけないもの（権限の喪失、認証の失効）。true を返すと前の行を捨て、
   * 閲覧できないことを示す。省略すると `defaultDiscardOnError`（例外の status が 401、403、404）
   */
  discardOnError?: (error: unknown) => boolean
  /** 現在の時刻（書き出しのファイル名）。既定は Date.now */
  now?: () => number
  /** 日時の表示のタイムゾーン（組織のタイムゾーン） */
  timeZone?: string
}

const helper = createColumnHelper<DataTableFeatures, CustomerRecord>()
const fmt = formatCount
const pageSizes = [25, 50, 100] as const
const standingOrder: CustomerStanding[] = ["active", "ended", "none"]
const densityItems: { value: TableDensity; label: string }[] = [
  { value: "default", label: "標準" },
  { value: "compact", label: "狭い" },
  { value: "comfortable", label: "広い" },
]

/** 書き出しの列。表示している列を初期値にし、個人情報の列（sensitive）を含む場合はダウンロードの前に確かめる */
type ExportColumn = { id: string; label: string; value: (r: CustomerRecord) => string | number | null; sensitive?: boolean }

/** 利用者と組織ごとに作り直す（前の組織の選択、開いている確認、取り消しの通知、表示の設定を持ち越さない） */
export function DataList(props: DataListProps) {
  return <PageLocaleProvider locale={props.locale}><DataListBody key={props.scopeKey} {...props} /></PageLocaleProvider>
}

function DataListBody(props: DataListProps) {
  const t = usePageText()
  const locale = usePageLocale()
  const {
    scopeKey,
    dataScopeKey,
    query,
    onQueryChange,
    fetchPage,
    fetchMatchingIds,
    runBulk,
    fetchStates,
    archive,
    restoreArchived,
    fetchExportRows,
    regionOptions,
    planOptions,
    ownerOptions,
    ownerOptionsFailed = false,
    openId,
    onOpenChange,
    onOpenRecord,
    onEditRecord,
    onCreate,
    onImport,
    onRemember,
    restore,
    scrollElement,
    refreshKey = 0,
    errorMessage,
    discardOnError = defaultDiscardOnError,
    now = Date.now,
    timeZone,
  } = props
  const { toast } = useToast()
  const mobile = useIsMobile()
  const pageRef = React.useRef<HTMLDivElement>(null)
  const root = React.useRef<HTMLDivElement>(null)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const docScroll = React.useRef<HTMLElement | null>(null)
  React.useLayoutEffect(() => {
    docScroll.current = document.scrollingElement as HTMLElement | null
  }, [])
  const scroller = scrollElement ?? docScroll

  // ---------------------------------------------------------------- 権限
  const { pressProps, pressReason } = useBlockedPress()
  const sheetPress = useBlockedPress()
  const viewAccess = viewAccessOf(props.access, props.permissions)
  const viewing = viewAccess === "allowed"
  const contractsVisible = decideAccess(props.access, { permissions: [props.permissions.viewContracts] }).allowed
  const create = localizePermit(permitOf(props, "create"), t)
  const edit = localizePermit(permitOf(props, "edit"), t)
  const archiving = localizePermit(permitOf(props, "archive"), t)
  const exporting = localizePermit(permitOf(props, "export"), t)

  // ---------------------------------------------------------------- 条件と取得
  const browse = useBrowseQuery<CustomerFilters>({ defaultFilters: defaultCustomerFilters, query, onQueryChange, debounceMs: 300, defaultPageSize: 25 })
  const q = browse.query
  // 戻ったときの記録（描画の中では読むだけにする）
  const [initial] = React.useState(() => restore ?? null)
  const [restoreKey] = React.useState(() => (initial?.data ? initial.data.key : null))
  const data = useBrowseData<DataListQuery, CustomerListPage>({
    query: q,
    scopeKey: dataScopeKey,
    enabled: viewing,
    initialData: initial?.data ?? undefined,
    fetcher: (query, { signal }) => fetchPage(query, { signal }),
    // 権限の喪失などの失敗では、前の行を捨てる（通信の一時的な失敗では、前の行と取得した時刻を示す）
    discardOnError: (error) => discardOnError(error),
  })
  const { reload } = data
  const seenRefresh = React.useRef(refreshKey)
  React.useEffect(() => {
    if (seenRefresh.current === refreshKey) return
    seenRefresh.current = refreshKey
    reload()
  }, [refreshKey, reload])
  const page = data.data
  const rows = React.useMemo(() => page?.rows ?? [], [page])
  const total = data.isCurrent ? (page?.total ?? null) : null
  const locked = !data.canOperate
  // 表示中のデータの条件と、現在の条件が、ページ（pagination）だけ異なる
  const pageOnlyRefresh = React.useMemo(() => {
    if (data.status !== "refreshing" || !data.dataKey) return false
    try {
      const shown = JSON.parse(data.dataKey) as DataListQuery
      return JSON.stringify([shown.search, shown.filters, shown.sorting]) === JSON.stringify([q.search, q.filters, q.sorting])
    } catch {
      return false
    }
  }, [data.status, data.dataKey, q.search, q.filters, q.sorting])
  // 利用者がページを移った：取得が終わった時点でフォーカスが <body> にある場合は、現在のページのボタンへ移す
  // （一覧への復帰と、最初の表示では働かない。位置とフォーカスの復元は useListPositionRestore が行う）
  const pageMoved = React.useRef(false)
  const pagingByUser = React.useRef(false)
  const shownPage = data.isCurrent && data.status === "ready" ? q.pagination.pageIndex : null
  React.useEffect(() => {
    if (shownPage === null || !pageMoved.current) return
    pageMoved.current = false
    const active = document.activeElement
    if (!active || active === document.body || !active.isConnected) root.current?.querySelector<HTMLElement>('[data-slot=pagination] [aria-current="page"]')?.focus()
  }, [shownPage])
  // 最後のページの行がなくなった（削除、アーカイブ、条件の外への変更）：サーバーが返した最後のページへ移る
  React.useEffect(() => {
    if (!data.isCurrent || !page || data.status !== "ready") return
    if (page.pageIndex !== q.pagination.pageIndex) browse.onPaginationChange((p) => ({ ...p, pageIndex: page.pageIndex }))
  }, [data.isCurrent, data.status, page, q.pagination.pageIndex, browse])

  // 名前の対応（結果の表示で、表示していない行の名前も示す）
  // 取得したデータのスコープ（認可の版を含む）ごとに持ち、commit の後に更新する（描画の中で書き換えない。
  // 認可が変わったら、前の認可で取得した名前を確認の Dialog と結果の表示に出さない）
  const names = React.useRef<{ scope: string; map: Map<string, string> }>({ scope: dataScopeKey, map: new Map() })
  React.useLayoutEffect(() => {
    if (names.current.scope !== dataScopeKey) names.current = { scope: dataScopeKey, map: new Map() }
    if (data.isCurrent) for (const r of rows) names.current.map.set(r.id, r.name)
  }, [rows, dataScopeKey, data.isCurrent])
  // 表示中の行の名前は、行から読む（覚えた名前は描画の後に更新するため、変わった名前が次の描画まで現れない）
  const nameOf = (id: string) => (data.isCurrent ? rows.find((r) => r.id === id)?.name : undefined) ?? (names.current.scope === dataScopeKey ? names.current.map.get(id) : undefined) ?? t("表示していない顧客")

  // ---------------------------------------------------------------- 表示の設定（列、行の高さ）
  // 既定で隠す列：連絡先と更新日時。モバイルでは地域も隠し、判断に必要な列（契約の状態、月額）を最初の表示に入れる
  const [columnVisibility, setColumnVisibility] = React.useState<ColumnVisibilityState>(() => initial?.view.columnVisibility ?? {})
  const defaultVisibility: ColumnVisibilityState = mobile ? { contactName: false, email: false, updatedAt: false, region: false } : { contactName: false, email: false, updatedAt: false }
  const [columnPinning, setColumnPinning] = React.useState<ColumnPinningState>(() => initial?.view.columnPinning ?? { start: [], end: [] })
  const [density, setDensity] = React.useState<TableDensity>(() => initial?.view.density ?? "default")
  // 契約を閲覧する権限がない場合は、契約から求めた列を置かない（「確認できません」の列を並べない。簡易の詳細で理由を示す）
  // 一括操作（書き出し、編集、アーカイブ）が権限でどれもできない利用者には、行の選択を置かない（bulk-actions.md）
  const byAuthorizationOnly = (p: ReturnType<typeof permitOf>) => !p.allowed && p.presentation.reason?.kind === "authorization"
  const canSelect = ![exporting, edit, archiving].every((p) => p.presentation.mode === "hidden" || byAuthorizationOnly(p))
  const effectiveVisibility: ColumnVisibilityState = { ...defaultVisibility, ...columnVisibility, ...(contractsVisible ? {} : { standing: false, mrr: false }), ...(canSelect ? {} : { select: false }) }

  // ---------------------------------------------------------------- 選択と一括操作
  const selection = useBulkSelection({ queryKey: JSON.stringify([q.search, q.filters]), query: q, scopeKey, visibleIds: rows.map((r) => r.id), total })
  // 戻ったとき：ID で選んでいた行を戻す（同じスコープ、同じ条件の記録だけを製品が渡す）
  const restoredSelection = React.useRef(false)
  React.useLayoutEffect(() => {
    if (restoredSelection.current || !initial) return
    restoredSelection.current = true
    for (const id of initial.selectedIds) selection.setSelected(id, true)
  })
  const [lookupNotice, setLookupNotice] = React.useState<string | null>(null)
  const [checking, setChecking] = React.useState(false)
  const resultRef = React.useRef<HTMLDivElement>(null)
  // 画面の下に固定した一括操作のバーの間は、Toast をバーの上に表示する（--toast-offset-bottom。toast.md）
  const mobileBarRef = React.useRef<HTMLDivElement>(null)
  const mobileBar = mobile && selection.hasSelection
  React.useLayoutEffect(() => {
    const el = mobileBarRef.current
    if (!mobileBar || !el) return
    const root = document.documentElement
    const previous = root.style.getPropertyValue("--toast-offset-bottom")
    const apply = () => root.style.setProperty("--toast-offset-bottom", `${Math.ceil(el.getBoundingClientRect().height)}px`)
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(el)
    return () => {
      observer.disconnect()
      if (previous) root.style.setProperty("--toast-offset-bottom", previous)
      else root.style.removeProperty("--toast-offset-bottom")
    }
  }, [mobileBar])
  // 押したボタンや進行状況の表示が消えたときに、フォーカスを <body> に落とさない。フレームの数ではなく時間（1 秒）で区切る
  // （画面の更新の頻度が高い環境でも、閉じる動きの後まで確かめる）
  const keepFocus = (target: () => HTMLElement | null) => {
    const until = performance.now() + 1000
    const check = () => {
      const active = document.activeElement
      if (!active || active === document.body || !document.contains(active)) target()?.focus()
      else if (performance.now() < until) requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  }
  const actionName = (a: CustomerBulkAction) => (a.type === "archive" ? t("アーカイブ") : a.type === "restore" ? t("アーカイブの解除") : t("担当者の変更"))
  const action = useBulkAction<DataListQuery, CustomerBulkAction>({
    scopeKey,
    run: async (target, { signal, payload }) => {
      // 要求の全体の結果がわからない（応答が届かない）：対象の行ごとに結果不明として返し、「状態を確認」で行ごとに照会できるようにする
      const runOrUnknown = async (ids: string[]) => {
        try {
          return await runBulk(ids, payload, { signal })
        } catch (e) {
          if (e instanceof BulkRequestError && e.outcome === "failed") throw e
          return ids.map((id) => ({ id, outcome: "unknown" as const, message: t("結果を受け取れませんでした") }))
        }
      }
      if (target.kind === "ids") return runOrUnknown(target.ids)
      // 検索結果の全件：実行の時点の対象を固定し、外した行を除く。確定した件数を返す（件数の差は Registry が示す）。
      // 対象の固定に失敗した場合は、何も実行していない（確定した失敗）
      let ids: string[]
      try {
        ids = (await fetchMatchingIds({ search: target.query.search, filters: target.query.filters }, { signal })).filter((id) => !target.excludedIds.includes(id))
      } catch {
        throw new BulkRequestError(t("対象を確定できなかったため、実行していません。"), "failed")
      }
      return { items: await runOrUnknown(ids), confirmedCount: ids.length }
    },
    onSettled: (summary) => {
      selection.settle(summary)
      setLookupNotice(null)
      reload()
      if (isBulkFullySucceeded(summary)) {
        toast({ variant: "success", title: locale === "en" ? `${summary.payload.type === "archive" ? "Archived" : summary.payload.type === "restore" ? "Restored" : "Changed the owner for"} ${fmt(summary.succeeded.length)} ${summary.succeeded.length === 1 ? "customer" : "customers"}.` : t(`${fmt(summary.succeeded.length)}件の顧客の${actionName(summary.payload)}が完了しました`) })
        keepFocus(() => root.current?.querySelector<HTMLElement>("[data-slot=data-table-row-trigger]") ?? searchRef.current)
      } else keepFocus(() => resultRef.current)
    },
  })
  const running = action.running !== null
  const summary = action.summary
  const checkUnknown = async () => {
    if (!summary || checking) return
    const ids = summary.unknown.map((i) => i.id)
    const from = action.capture()
    const payload = summary.payload
    setChecking(true)
    try {
      const states = await fetchStates(ids)
      const applied = (id: string) => {
        const s = states[id]
        if (!s) return false
        return payload.type === "archive" ? s.status === "archived" : payload.type === "restore" ? s.status === "active" : s.ownerId === payload.ownerId
      }
      // 利用者が結果の外に移っていたら、フォーカスを動かさない（フォーカスした行まで画面が scroll するため）
      const focusInResult = resultRef.current?.contains(document.activeElement) ?? false
      const resolved = action.resolveUnknown(
        ids.map((id) => (applied(id) ? { id, outcome: "succeeded" as const } : { id, outcome: "failed" as const, message: states[id] ? t("変更されていませんでした") : t("顧客が見つかりません") })),
        { from }
      )
      if (resolved > 0) {
        const done = ids.filter(applied)
        const notDone = ids.filter((id) => !applied(id))
        setLookupNotice(locale === "en"
          ? `Status checked: ${fmt(done.length)} ${done.length === 1 ? "customer was" : "customers were"} changed${notDone.length ? `; ${fmt(notDone.length)} ${notDone.length === 1 ? "customer was" : "customers were"} unchanged` : ""}.`
          : t(`状態を確かめました：${fmt(done.length)}件は変更されていました${notDone.length ? `。${fmt(notDone.length)}件は変更されていませんでした` : ""}`))
        reload()
        // すべて完了した：結果の表示と、押したボタンがなくなる
        if (focusInResult && notDone.length === 0 && resolved === ids.length && isBulkFullySucceeded({ ...summary, unknown: [] })) keepFocus(() => root.current?.querySelector<HTMLElement>("[data-slot=data-table-row-trigger]") ?? searchRef.current)
      }
    } catch {
      toast({ variant: "destructive", title: t("状態を確かめられませんでした"), description: t("時間をおいて、もう一度確かめてください。") })
    } finally {
      setChecking(false)
    }
  }

  const [confirm, setConfirm] = React.useState<CustomerBulkAction["type"] | null>(null)
  // 新しい担当者。undefined は未選択（選ぶまで実行しない。既定で「未設定にする」にしない）
  const [ownerChoice, setOwnerChoice] = React.useState<string | null | undefined>(undefined)
  const bulkTarget: BulkTarget<DataListQuery> | null = confirm ? selection.snapshot() : null
  const bulkCount = bulkTarget ? (bulkTarget.kind === "ids" ? bulkTarget.ids.length : bulkTarget.expectedCount) : null
  // 示している名前（先頭の 3 件）も含める。件数と ID が同じでも、名前が変わったら確かめ直す
  const keyOfTarget = (t: BulkTarget<DataListQuery>, extra: unknown) =>
    JSON.stringify(t.kind === "ids" ? ["ids", t.scope, [...t.ids].sort(), t.ids.slice(0, 3).sort().map(nameOf), extra] : ["query", t.scope, t.queryKey, [...t.excludedIds].sort(), t.expectedCount, extra])
  /** 操作と対象だけのキー（名前と件数を含めない。ConfirmActionDialog の operationKey） */
  const operationOf = (t: BulkTarget<DataListQuery>) => JSON.stringify([confirm, confirm === "assign-owner" && ownerChoice !== undefined ? [ownerChoice] : null, t.kind === "ids" ? ["ids", t.scope, [...t.ids].sort()] : ["query", t.scope, t.queryKey, [...t.excludedIds].sort()]])
  const bulkPermit = confirm === "assign-owner" ? edit : archiving
  // 権限を失った、閲覧を確かめられなくなった：開いている確認を閉じる（古い権限で実行させない）
  React.useEffect(() => {
    if (!viewing || !bulkPermit.allowed) setConfirm(null)
  }, [viewing, bulkPermit.allowed])

  // ---------------------------------------------------------------- 1 件のアーカイブ（取り消せる操作）
  // 通知は顧客の名前を含む。閲覧を確かめていない間はスコープを変え、前の通知を閉じる（古い通知から取り消さない）
  const undo = useUndoableAction({ scopeKey: `${scopeKey}:${viewing ? "view" : "checking"}` })
  const archiveOne = async (record: CustomerRecord, next: "archived" | "active") => {
    const name = record.name
    const forward = next === "archived" ? archive : restoreArchived
    const backward = next === "archived" ? restoreArchived : archive
    // 実行の直前に、最新の認可と接続で確かめる
    const latest = localizePermit(permitLatest(props, "archive"), t)
    if (!latest.allowed) {
      toast({ variant: "destructive", title: next === "archived" ? t("アーカイブしていません") : t("アーカイブを解除していません"), description: latest.reason ?? undefined })
      return
    }
    await undo.run({
      perform: () => forward({ id: record.id, version: record.version }),
      undo: async (result) => {
        await backward(result)
        reload()
      },
      title: next === "archived" ? t(`${name}をアーカイブしました`) : t(`${name}のアーカイブを解除しました`),
      undoneTitle: next === "archived" ? t(`${name}のアーカイブを解除しました`) : t(`${name}をアーカイブしました`),
      failedTitle: next === "archived" ? t("アーカイブできませんでした") : t("アーカイブを解除できませんでした"),
      unknownTitle: next === "archived" ? t("アーカイブされたかを確かめられていません") : t("アーカイブが解除されたかを確かめられていません"),
    })
    reload()
  }

  // ---------------------------------------------------------------- 一覧の位置
  const view: DataListView = { columnVisibility, columnPinning, density }
  const remember = (rowId: string | null) => {
    onRemember?.({
      position: captureListPosition({ scrollElement: scroller.current, root: root.current, rowId }),
      selectedIds: selection.mode === "ids" ? [...selection.selectedIds] : [],
      view,
      data: data.isCurrent && page && data.dataKey ? { data: page, key: data.dataKey, fetchedAt: data.fetchedAt, scope: dataScopeKey } : null,
    })
  }
  useListPositionRestore({
    position: initial?.position ?? null,
    ready: data.isCurrent,
    scrollReady: data.data !== undefined && data.dataKey === restoreKey,
    targetKey: restoreKey,
    dataKey: data.dataKey,
    root,
    scrollElement: scroller,
    fallbackFocus: () => searchRef.current,
  })
  const go = (rowId: string | null, navigate: () => void) => {
    remember(rowId)
    navigate()
  }

  // ---------------------------------------------------------------- 簡易の詳細（Sheet）
  const openRow = viewing ? (rows.find((r) => r.id === openId) ?? null) : null
  const lastOpen = React.useRef<string | null>(null)
  const sheetTitleRef = React.useRef<HTMLHeadingElement>(null)
  React.useLayoutEffect(() => {
    if (openRow) lastOpen.current = openRow.id
  }, [openRow])
  // 開いている顧客が、現在の条件の結果にない（条件の外へ変わった、削除された）：Sheet を閉じる
  React.useEffect(() => {
    if (openId && data.isCurrent && data.status === "ready" && !rows.some((r) => r.id === openId)) onOpenChange(null)
  }, [openId, data.isCurrent, data.status, rows, onOpenChange])

  // ---------------------------------------------------------------- 書き出し
  const exportColumnsAll: ExportColumn[] = [
    { id: "name", label: t("会社名"), value: (r) => r.name },
    ...(contractsVisible
      ? [
          { id: "standing", label: t("契約の状態"), value: (r: CustomerRecord) => (r.standing ? t(standingLabels[r.standing]) : null) },
          { id: "mrr", label: t("月額（円）"), value: (r: CustomerRecord) => r.mrr },
        ]
      : []),
    { id: "owner", label: t("担当者"), value: (r) => r.ownerName ?? t("未設定") },
    { id: "region", label: t("地域"), value: (r) => labelOf(regionOptions, r.region) },
    { id: "contactName", label: t("連絡先の氏名"), value: (r) => r.contactName, sensitive: true },
    { id: "email", label: t("メールアドレス"), value: (r) => r.email, sensitive: true },
    { id: "updatedAt", label: t("更新日時"), value: (r) => formatDateTime(r.updatedAt, timeZone, true, locale) },
  ]
  const visibleExportColumns = exportColumnsAll.filter((c) => effectiveVisibility[c.id] !== false)
  const sensitiveColumns = visibleExportColumns.filter((c) => c.sensitive)
  const [exportRequest, setExportRequest] = React.useState<{ target: ExportTarget; scope: ExportScope; count: number | null; columns: ExportColumn[] } | null>(null)
  // 検索結果のすべては、確定した時点の結果を書き出す。確認を開いている間に件数が変わったら、示す件数も変える（targetKey に含め、確かめ直す）
  if (exportRequest?.target.kind === "query" && total !== null && total !== exportRequest.count && JSON.stringify([exportRequest.target.search, exportRequest.target.filters]) === JSON.stringify([q.search, q.filters]))
    setExportRequest({ ...exportRequest, count: total })
  const [exportBusy, setExportBusy] = React.useState(false)
  const [exportStatus, setExportStatus] = React.useState("")
  // 取得中でも、権限か接続でエクスポートできない場合は、その理由を示す（取得し終えても使えないため、取得中の理由にしない）
  const exportBlocked = locked
    ? exporting.allowed
      ? t("一覧を取得し終えるまで、エクスポートできません")
      : exporting.reason
    : total === 0
      ? t("エクスポートする顧客がありません")
      : exporting.reason
  const exportGuard = useScopeGuard(scopeKey)
  const download = async (request: NonNullable<typeof exportRequest>) => {
    const latest = localizePermit(permitLatest(props, "export"), t)
    if (!latest.allowed) {
      toast({ variant: "destructive", title: t("書き出していません"), description: latest.reason ?? undefined })
      return
    }
    const ticket = exportGuard.begin("export")
    setExportBusy(true)
    setExportStatus("")
    try {
      const records = await fetchExportRows(request.target)
      // 始めた後にスコープが変わった、アンマウントされた：前のスコープの内容をダウンロードしない
      if (!exportGuard.isLatest(ticket)) return
      const lines = [request.columns.map((c) => escapeCsvCell(c.label)), ...records.map((r) => request.columns.map((c) => escapeCsvCell(c.value(r))))]
      const name = exportFileName({ kind: t("顧客"), scope: t(fileScopeNames[request.scope]), date: new Date(now()), extension: "csv" })
      // Excel で開く形式（BOM 付きの UTF-8。式として解釈されうる値の先頭に ' を付ける）
      const blob = new Blob(["﻿", lines.map((l) => l.join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = name
      a.hidden = true
      document.body.append(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setExportStatus(t(`${fmt(records.length)}件をエクスポートしました（${name}）`))
    } catch {
      if (exportGuard.isLatest(ticket)) toast({ variant: "destructive", title: t("エクスポートできませんでした"), description: t("時間をおいて、もう一度お試しください。") })
    } finally {
      if (exportGuard.isLatest(ticket)) setExportBusy(false)
    }
  }
  const startExport = (target: ExportTarget, scope: ExportScope, count: number | null) => {
    const request = { target, scope, count, columns: visibleExportColumns }
    // 個人情報の列を含む場合だけ、確かめてからダウンロードする
    if (sensitiveColumns.length > 0) setExportRequest(request)
    else void download(request)
  }

  // ---------------------------------------------------------------- 列
  const columns = React.useMemo(
    () =>
      helper.columns([
        helper.display({
          id: "select",
          header: ({ table }) => <DataTablePageCheckbox table={table} label={t("このページの行をすべて選択")} />,
          cell: ({ row }) => <DataTableRowCheckbox row={row} label={t(`${row.original.name}を選択`)} />,
          size: 48,
          minSize: 48,
          enableSorting: false,
          enableHiding: false,
        }),
        helper.accessor("name", {
          header: ({ column }) => <DataTableColumnHeader column={column} title={t("会社名")} />,
          meta: { label: t("会社名") },
          enableHiding: false,
          cell: ({ row }) => (
            <span className="flex min-w-36 flex-col items-start sm:min-w-48">
              <DataTableRowTrigger row={row}>{row.original.name}</DataTableRowTrigger>
              {row.original.status === "archived" && <span className="text-caption text-muted-foreground">{t("アーカイブ済み")}</span>}
            </span>
          ),
        }),
        helper.accessor("standing", {
          header: ({ column }) => <DataTableColumnHeader column={column} title={t("契約の状態")} />,
          meta: { label: t("契約の状態"), cellClassName: "whitespace-nowrap" },
          cell: ({ getValue }) => {
            const v = getValue()
            return v ? t(standingLabels[v]) : <span className="text-muted-foreground">{t(UNAVAILABLE)}</span>
          },
        }),
        helper.accessor("mrr", {
          header: ({ column }) => <DataTableColumnHeader column={column} title={t("月額")} />,
          meta: { label: t("月額"), align: "right", cellClassName: "tabular-nums whitespace-nowrap", headerClassName: "whitespace-nowrap" },
          sortDescFirst: true,
          cell: ({ getValue }) => {
            const v = getValue()
            return v === null ? <span className="text-muted-foreground">{t(UNAVAILABLE)}</span> : formatYen(v, locale)
          },
        }),
        helper.accessor("ownerName", {
          id: "owner",
          header: ({ column }) => <DataTableColumnHeader column={column} title={t("担当者")} />,
          meta: { label: t("担当者"), cellClassName: "whitespace-nowrap" },
          cell: ({ getValue }) => getValue() ?? <span className="text-muted-foreground">{t("未設定")}</span>,
        }),
        helper.accessor("region", {
          header: ({ column }) => <DataTableColumnHeader column={column} title={t("地域")} />,
          meta: { label: t("地域"), cellClassName: "whitespace-nowrap" },
          cell: ({ getValue }) => labelOf(regionOptions, getValue()),
        }),
        helper.accessor("contactName", { header: t("連絡先の氏名"), meta: { label: t("連絡先の氏名"), cellClassName: "whitespace-nowrap" }, enableSorting: false }),
        helper.accessor("email", { header: t("メールアドレス"), meta: { label: t("メールアドレス") }, enableSorting: false }),
        helper.accessor("updatedAt", {
          header: ({ column }) => <DataTableColumnHeader column={column} title={t("更新日時")} />,
          meta: { label: t("更新日時"), cellClassName: "tabular-nums whitespace-nowrap" },
          sortDescFirst: true,
          cell: ({ getValue }) => formatDateTime(getValue(), timeZone, true, locale),
        }),
        helper.display({
          id: "actions",
          header: () => <span className="sr-only">{t("操作")}</span>,
          cell: ({ row }) => <RowMenu record={row.original} />,
          size: 56,
          minSize: 56,
          enableSorting: false,
          enableHiding: false,
        }),
      ]),
    // RowMenu は最新の描画の関数を Context で受け取る（列の定義を描画ごとに作り直さない）
    [regionOptions, timeZone, t, locale]
  )
  const table = useTable({
    ...dataTableDefaults,
    features: dataTableFeatures,
    columns,
    data: rows,
    getRowId: (r) => r.id,
    state: { sorting: q.sorting, pagination: q.pagination, rowSelection: selection.rowSelection, columnVisibility: effectiveVisibility, columnPinning },
    onSortingChange: browse.onSortingChange,
    // ページの並びの操作（押下、キー、表示件数の選択）による変更だけを、利用者の移動として扱う（範囲の外のページの補正は含めない）
    onPaginationChange: (updater) => {
      // 同じページと件数を選び直した場合（ページを変えない操作）は、移動として扱わない
      const next = typeof updater === "function" ? updater(q.pagination) : updater
      if (pagingByUser.current && (next.pageIndex !== q.pagination.pageIndex || next.pageSize !== q.pagination.pageSize)) pageMoved.current = true
      pagingByUser.current = false
      browse.onPaginationChange(updater)
    },
    onRowSelectionChange: selection.onRowSelectionChange,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnPinningChange: setColumnPinning,
    manualFiltering: true,
    manualSorting: true,
    manualPagination: true,
    // ページだけを変えた取得し直しの間は、前に取得した総件数でページ番号の並びを保つ（押したボタンを消して、フォーカスを
    // <body> に落とさない。並びは locked で無効になる）。検索、絞り込み、並べ替えを変えた後は、総件数を推測して示さない
    rowCount: total ?? (pageOnlyRefresh && page ? page.total : undefined),
    autoResetPageIndex: false,
  })

  // ---------------------------------------------------------------- 絞り込み
  const ownerFilterOptions: Option[] = [{ value: UNASSIGNED, label: t("未設定") }, ...(ownerOptions ?? []).map((o) => ({ value: o.value, label: o.label }))]
  const ownerChoiceItems: Option[] = [{ value: UNASSIGNED, label: t("未設定にする") }, ...(ownerOptions ?? []).map((o) => ({ value: o.value, label: o.label }))]
  // 担当者の候補を取得している間は選ばせない（「未設定にする」だけが見えて、理由がわからない状態にしない）。
  // 取得できなかった場合は、担当者を外すこと（未設定にする）だけを選べる
  const ownerChoiceLoading = ownerOptions === null && !ownerOptionsFailed
  // 取得中と、選んだ値が現在の候補にない場合（候補の取得し直し、取得の失敗）は、未選択として扱う（選択肢にない ID で実行しない。
  // 取得中は「未設定にする」も選べない状態として、理由を示す）
  const chosenOwner = ownerChoiceLoading ? undefined : ownerChoice === null || (ownerChoice !== undefined && (ownerOptions ?? []).some((o) => o.value === ownerChoice)) ? ownerChoice : undefined
  // 選んだ担当者の名前は、確定のボタンに示す。選び直していないのに名前が変わったら、確かめ直す（targetKey）
  const ownerShown = useShownContent(confirm === "assign-owner" ? String(ownerChoice) : "", confirm === "assign-owner" && typeof chosenOwner === "string" ? labelOf(ownerFilterOptions, chosenOwner) : null)
  // 取得中の理由は、確認の Alert（blockedReason）だけに示す（同じ文を 2 回並べない）
  const ownerChoiceNote = !ownerChoiceLoading && ownerOptionsFailed ? t("担当者の候補を取得できませんでした。選べるのは「未設定にする」だけです") : null
  // 常に表示する条件（Select の中に値が見える）は Chip に重ねない。モバイルでは、すべての条件を Drawer にまとめるため、すべてを Chip で示す
  // 契約を閲覧できない利用者は、契約の状態の Select を表示しないため、URL などで受け取った条件を Chip で示す（原因の条件を隠さない）
  const hiddenKeys: (keyof CustomerFilters)[] = mobile || !contractsVisible ? ["standing", "ownerIds", "regions", "planIds", "status"].filter((k) => mobile || k !== "ownerIds") as (keyof CustomerFilters)[] : ["regions", "planIds", "status"]
  const moreKeys: (keyof CustomerFilters)[] = ["regions", "planIds", "status"]
  const applied: AppliedFilter[] = []
  if (hiddenKeys.includes("standing")) for (const s of q.filters.standing) applied.push({ id: `standing:${s}`, label: t("契約の状態"), value: t(standingLabels[s]), onRemove: () => browse.setFilters({ standing: q.filters.standing.filter((x) => x !== s) }) })
  for (const r of q.filters.regions) applied.push({ id: `region:${r}`, label: t("地域"), value: labelOf(regionOptions, r), onRemove: () => browse.setFilters({ regions: q.filters.regions.filter((x) => x !== r) }) })
  for (const p of q.filters.planIds) applied.push({ id: `plan:${p}`, label: t("プラン"), value: labelOf(planOptions, p), onRemove: () => browse.setFilters({ planIds: q.filters.planIds.filter((x) => x !== p) }) })
  if (q.filters.status !== "active") applied.push({ id: "status", label: t("表示する顧客"), value: q.filters.status === "all" ? t("アーカイブ済みを含む") : statusLabels.archived, onRemove: () => browse.setFilters({ status: "active" }) })
  // Drawer と同じ順に並べる
  if (hiddenKeys.includes("ownerIds")) for (const o of q.filters.ownerIds) applied.push({ id: `owner:${o}`, label: t("担当者"), value: optionLabel(ownerFilterOptions, o) ?? (ownerOptionsFailed ? t("取得できませんでした") : ownerOptions === null ? t("取得中") : t("選べないメンバー")), onRemove: () => browse.setFilters({ ownerIds: q.filters.ownerIds.filter((x) => x !== o) }) })
  const moreCount = countActiveFilters(q.filters, defaultCustomerFilters, moreKeys)
  const draft = useFilterDraft<CustomerFilters>({ value: q.filters, onApply: (f) => browse.setFilters(f), defaultValue: defaultCustomerFilters })
  const allCount = countActiveFilters(q.filters, defaultCustomerFilters)

  // ---------------------------------------------------------------- 操作できない理由（1 か所に 1 回だけ示す）
  // 一覧の取得中だけの理由（「一覧を取得し終えるまで、エクスポートできません」）は、見える行に置かない（取得が終わると消え、下の表と操作を動かすため）。
  // エクスポートの aria-describedby から読めるよう、配置に加わらない読み上げ用の文として置き、エクスポートのボタンに読み込みの表示（loading、aria-busy）を置く。
  // 取得と再取得の失敗では、理由を見える行に示す（確定した状態）。
  // 権限の確認中の理由は、ここにはない（確認中は一覧と操作を表示しない。viewAccessOf）
  const exportPending = locked && exporting.allowed && !data.refreshFailed && data.status !== "error"
  const pendingReason = exportPending ? exportBlocked : null
  const reasons = uniqueReasons(exportBlocked, edit.reason, archiving.reason)
  // 接続など、利用者が何もしなくても現れて消える理由も、見える行に置かない（下の表と操作を動かさない）。止めた操作の説明にし、
  // 押したときに、その操作の近くで示す（useBlockedPress）。製品の全体に関わる状態は、ヘッダーの System Banner が示す
  const temporaryReasons = new Set([create, exporting, edit, archiving].filter(temporaryReason).map((p) => p.reason))
  const shownReasons = reasons.filter((r) => r !== pendingReason && !temporaryReasons.has(r))
  // 権限による制限は、操作ごとの文（支援技術が各操作から読む）を重ねて見せずに、1 行にまとめて見せる
  const byAuthorization = (p: ReturnType<typeof permitOf>) => !p.allowed && p.presentation.mode !== "hidden" && p.presentation.reason?.kind === "authorization"
  const deniedLabels = ([[t("登録"), create], [t("エクスポート"), exporting], [t("編集"), edit], [t("アーカイブと削除"), archiving]] as const).filter(([, p]) => byAuthorization(p)).map(([label]) => label)
  const authorizationReasons = new Set([create, exporting, edit, archiving].filter(byAuthorization).map((p) => p.reason))
  const reasonId = (r: string | null | undefined) => (r ? `data-list-reason-${reasons.indexOf(r)}` : undefined)
  // 権限の判定によらない理由（一覧の取得の失敗など）には、種類がない（見える文で示す）
  const reasonKind = (r: string) => { const permit = [create, exporting, edit, archiving].find((p) => p.reason === r); return permit ? restrictionKindOf(permit) : null }
  const showArchive = q.filters.status !== "archived"
  const showRestore = q.filters.status !== "active"

  // 行の操作（列の定義から、最新の描画の関数を使う）
  const rowMenuContext: RowMenuContextValue = {
    viewing,
    edit,
    archiving,
    reasonId,
    open: (r) => go(r.id, () => onOpenRecord(r.id)),
    editRecord: (r) => go(r.id, () => onEditRecord(r.id)),
    archive: (r) => void archiveOne(r, r.status === "archived" ? "active" : "archived"),
  }

  // サーバーが閲覧を拒否した（クライアントの認可の確認より先に拒否した場合を含む）：前の行を捨て、閲覧できないことを示す。
  // 全面の表示にするのは、既定の条件（検索語、絞り込み、並べ替えがない）の拒否だけ。条件による拒否（契約の権限のない絞り込みや
  // 並べ替え）は、条件を変えて回復できるよう、表の中の失敗として示す。次に取得に成功するまで、全面の表示を保つ
  // 権限の喪失などで前の行を捨てた失敗（全面の表示にするかどうかとは別に、開いている確認と簡易の詳細を閉じる）
  const discardedNow = data.status === "error" && data.data === undefined && data.error !== undefined && discardOnError(data.error)
  const refusedNow = discardedNow && !browse.isFiltered && q.sorting.length === 0
  const [serverRefused, setServerRefused] = React.useState(false)
  React.useEffect(() => {
    if (refusedNow) setServerRefused(true)
    else if (serverRefused && data.status === "ready") setServerRefused(false)
  }, [refusedNow, serverRefused, data.status])
  const refusedByServer = refusedNow || serverRefused
  // 拒否されたら、開いていた確認、書き出しの確認、簡易の詳細を閉じ、前の認可で取得した名前を捨てる
  // （回復したときに、利用者の操作なしに開き直さない。表の中の失敗として示す場合も同じ）
  // 画面の側で閲覧の権限を失った：開いている簡易の詳細を閉じる（URL の open も外す）
  React.useEffect(() => {
    // 認可の確認中（最初の表示、ほかのメンバーの認可の変更）は閉じない。閲覧の権限がないと確かめた場合だけ閉じる
    if (viewAccess === "denied" && openId) onOpenChange(null)
  }, [viewAccess])
  React.useEffect(() => {
    if (!discardedNow && !refusedByServer) return
    setConfirm(null)
    setExportRequest(null)
    names.current = { scope: dataScopeKey, map: new Map() }
    if (openId) onOpenChange(null)
    // 閉じた Overlay にあったフォーカスを <body> に落とさない
    if (!refusedByServer) keepFocus(() => searchRef.current)
  }, [discardedNow, refusedByServer])
  // 全面の拒否から回復した：拒否の見出しにあったフォーカスが <body> に落ちた場合は、検索欄へ戻す
  const wasRefused = React.useRef(false)
  React.useEffect(() => {
    if (refusedByServer) {
      wasRefused.current = true
      return
    }
    if (!wasRefused.current) return
    wasRefused.current = false
    keepFocus(() => searchRef.current)
  }, [refusedByServer])
  // 拒否の知らせの見出しへフォーカスを移す（フォーカスが <body> に落ちた場合だけ）
  const refusedRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!refusedByServer) return
    keepFocus(() => {
      const heading = refusedRef.current?.querySelector<HTMLElement>('[role="heading"], h2') ?? null
      if (heading) heading.tabIndex = -1
      return heading
    })
  }, [refusedByServer])

  // 選択の件数と一括操作。モバイルでは、選択中だけ画面の下に固定する（選択で表の位置を動かさない。bulk-actions.md）
  const selectionBar = (
                <DataTableSelectionBar
                  {...(locale === "en" ? { labels: {
                    region: "Selected row actions",
                    selectedCount: (count: number) => `${fmt(count)} rows selected`,
                    hiddenCount: (count: number) => ` (including ${fmt(count)} outside this page)`,
                    allSelected: (matching: number | undefined, excluded: number) => matching === undefined ? `All matching rows selected${excluded ? `, excluding ${fmt(excluded)}` : ""}` : `${fmt(Math.max(0, matching - excluded))} of ${fmt(matching)} matching rows selected`,
                    selectAll: (matching?: number) => matching === undefined ? "Select all matching rows" : `Select all ${fmt(matching)} matching rows`,
                    clearSelection: "Clear selection",
                  } } : {})}
                  disabled={locked}
                  disabledReason={data.refreshFailed ? t("再取得するまで操作できません") : undefined}
                  selectedCount={selection.mode === "ids" ? (selection.count ?? 0) : 0}
                  hiddenCount={selection.hiddenCount ?? 0}
                  onClearSelection={selection.clear}
                  selectAll={{
                    matchingCount: total ?? undefined,
                    pageAllSelected: selection.pageAllSelected,
                    allSelected: selection.allMatching,
                    excludedCount: selection.excludedIds.length,
                    onSelectAll: selection.selectAllMatching,
                  }}
                >
                  {running ? (
                    <BulkRunStatus action={action.running!.action} count={action.running?.target.kind === "ids" ? action.running.target.ids.length : (action.running?.target.expectedCount ?? null)} progress={action.progress} locale={locale} />
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={locked || selection.mode !== "ids" || exportBlocked !== null || exportBusy}
                        focusableWhenDisabled
                        aria-describedby={exportBlocked ? reasonId(exportBlocked) : selection.mode !== "ids" ? "data-list-all-export" : undefined}
                        onClick={() => startExport({ kind: "ids", ids: [...selection.selectedIds] }, "selected", selection.selectedIds.length)}
                        data-testid="data-list-export-selected"
                      >
                        {t("CSV をダウンロード")}
                      </Button>
                      {selection.mode !== "ids" && !exportBlocked && (
                        <span id="data-list-all-export" className="sr-only">
                          {t("検索結果の全件の選択では、選んだ行の書き出しはできません。表の上の「エクスポート」を使ってください")}
                        </span>
                      )}
                      {edit.presentation.mode !== "hidden" && (
                        <Button size="sm" variant="secondary" disabled={locked || !edit.allowed} focusableWhenDisabled aria-describedby={reasonId(edit.reason)} onClick={() => { setOwnerChoice(undefined); setConfirm("assign-owner") }} data-testid="data-list-bulk-owner">
                          {t("担当者を変更")}
                        </Button>
                      )}
                      {archiving.presentation.mode !== "hidden" && showArchive && (
                        <Button size="sm" variant="secondary" disabled={locked || !archiving.allowed} focusableWhenDisabled aria-describedby={reasonId(archiving.reason)} onClick={() => setConfirm("archive")} data-testid="data-list-bulk-archive">
                          {t("アーカイブ")}
                        </Button>
                      )}
                      {archiving.presentation.mode !== "hidden" && showRestore && (
                        <Button size="sm" variant="secondary" disabled={locked || !archiving.allowed} focusableWhenDisabled aria-describedby={reasonId(archiving.reason)} onClick={() => setConfirm("restore")} data-testid="data-list-bulk-restore">
                          {t("アーカイブを解除")}
                        </Button>
                      )}
                    </>
                  )}
                </DataTableSelectionBar>
  )

  const header = (
    <PageHeader>
      <PageHeaderContent>
        <PageHeaderTitle>{t("顧客")}</PageHeaderTitle>
      </PageHeaderContent>
      {viewing && (create.presentation.mode !== "hidden" || onImport) && (
        <PageHeaderActions className="w-fit flex-row flex-wrap">
          {onImport && (
            <Button variant="secondary" onClick={() => go(null, onImport)} data-testid="data-list-import">
              {t("CSV から取り込む")}
            </Button>
          )}
          {create.presentation.mode !== "hidden" && (
            <Button disabled={!create.allowed} focusableWhenDisabled aria-describedby={create.reason ? "data-list-create-reason" : undefined} onClick={() => go(null, onCreate)} data-testid="data-list-create">
              {t("顧客を登録")}
            </Button>
          )}
        </PageHeaderActions>
      )}
      {viewing && create.reason && (
        // 権限による制限は、ほかの操作の制限とまとめて、下の 1 行に見せる
        <BlockedReason id="data-list-create-reason" kind={restrictionKindOf(create)} className={authorizationReasons.has(create.reason) ? "sr-only" : "basis-full"}>
          {create.reason}
        </BlockedReason>
      )}
    </PageHeader>
  )

  const recheckReturn = (
    <RecheckReturn
      checking={viewAccess === "pending" && !accessFailed(props.access.status)}
      unverified={viewAccess === "pending" && accessFailed(props.access.status)}
      hidden={viewAccess === "pending" || data.status === "loading" || data.status === "idle"}
      conditions={JSON.stringify(q)}
      root={pageRef}
      scrollElement={() => scroller.current}
    />
  )

  // サーバーが閲覧を拒否した（クライアントの認可の確認より先に拒否した場合を含む）：前の行を捨て、閲覧できないことを示す。
  // 絞り込みの条件による拒否（契約の権限のない条件など）は、条件をリセットできるよう、表の中の失敗として示す
  if (viewAccess !== "allowed" || refusedByServer) {
    return (
      <PageLayout ref={pageRef} width="full" data-testid="data-list" {...pressProps}>
        {recheckReturn}
        {header}
        {pressReason}
        {viewAccess === "pending" ? (
          <AccessPending access={props.access} subject="list" testId="data-list" />
        ) : (
          <div ref={refusedRef} className="[&_[role=heading]]:outline-none">
            <AccessState kind="forbidden" headingLevel={2} title={locale === "en" ? "Customer access denied" : undefined} description={t("顧客の一覧を閲覧する権限がありません。必要な場合は、組織の管理者に依頼してください。")} data-testid="data-list-forbidden" />
          </div>
        )}
      </PageLayout>
    )
  }

  return (
    <PageLayout ref={pageRef} width="full" data-testid="data-list" {...pressProps}>
      {recheckReturn}
      {header}
      {pressReason}
      <RowMenuContext.Provider value={rowMenuContext}>
        <div ref={root} className="@container/list flex min-w-0 flex-col gap-4" data-fetch-status={data.status} data-refresh-failed={data.refreshFailed || undefined}>
          {/* 検索と絞り込み。モバイルでは、検索欄と「条件」だけを置き、条件を Drawer にまとめる */}
          <div role="search" aria-label={t("顧客の検索と絞り込み")} className="flex flex-wrap items-center gap-3">
            <DataTableSearch
              ref={searchRef}
              className="w-full sm:max-w-80"
              placeholder={t("会社名、連絡先で検索")}
              label={t("顧客を検索")}
              value={browse.searchInput}
              onValueChange={browse.setSearchInput}
              data-testid="data-list-search"
            />
            {mobile ? (
              <Button variant="outline" onClick={() => draft.onOpenChange(true)} data-testid="data-list-filters-open">
                <SlidersHorizontal />
                {t("条件")}{allCount > 0 && <span className="tabular-nums">（{allCount}）</span>}
              </Button>
            ) : (
              <>
                {contractsVisible && (
                  <FilterSelect
                    label={t("契約の状態")}
                    value={q.filters.standing}
                    options={standingOrder.map((s) => ({ value: s, label: t(standingLabels[s]) }))}
                    onChange={(v) => browse.setFilters({ standing: v as CustomerStanding[] })}
                    testId="data-list-filter-standing"
                  />
                )}
                <FilterSelect label={t("担当者")} value={q.filters.ownerIds} options={ownerFilterOptions} loading={ownerOptions === null && !ownerOptionsFailed} failed={ownerOptionsFailed} onChange={(v) => browse.setFilters({ ownerIds: v })} testId="data-list-filter-owner" />
                <Popover open={draft.open} onOpenChange={draft.onOpenChange}>
                  <PopoverTrigger render={<Button variant="outline" data-testid="data-list-more" />}>
                    <SlidersHorizontal />
                    {t("その他の条件")}{moreCount > 0 && <span className="tabular-nums">（{moreCount}）</span>}
                    <ChevronDown className="motion-safe:transition-transform motion-safe:duration-(--duration-normal) [[data-popup-open]_&]:rotate-180" />
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-[min(24rem,calc(100vw-2rem))]">
                    <PopoverHeader>
                      <PopoverTitle>{t("その他の条件")}</PopoverTitle>
                    </PopoverHeader>
                    <MoreFilterFields draft={draft.draft} set={draft.set} regionOptions={regionOptions} planOptions={contractsVisible ? planOptions : []} />
                    <div className="mt-4 flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => draft.set({ regions: [], planIds: [], status: "active" })}>
                        {t("条件をクリア")}
                      </Button>
                      <Button size="sm" onClick={draft.apply} data-testid="data-list-more-apply">
                        {t("適用")}
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>
              </>
            )}
          </div>
          {applied.length > 0 && <DataTableAppliedFilters filters={applied} onClearAll={browse.isFiltered ? () => { browse.clearAll(); searchRef.current?.focus() } : undefined} {...(locale === "en" ? { labels: { group: "Applied filters", separator: ": ", remove: (label: string, value: string) => `Remove ${label}: ${value} filter`, clearAll: "Clear all" } } : {})} />}
          {selection.notice && (
            <p role="status" className="text-ui text-muted-foreground" data-testid="data-list-selection-notice">
              {selection.notice}
            </p>
          )}

          {summary && !isBulkFullySucceeded(summary) && (
            <div ref={resultRef} tabIndex={-1} className="outline-none" data-testid="data-list-bulk-result">
              <BulkResultAlert
                locale={locale}
                formatMessage={t}
                summary={summary}
                getItemLabel={nameOf}
                retrying={running || checking}
                // 再試行は、操作の種類の権限があるときだけ置き、実行の直前に最新の認可で確かめる
                onRetryFailed={(summary.payload.type === "assign-owner" ? edit : archiving).allowed ? () => {
                  const latest = localizePermit(permitLatest(props, summary.payload.type === "assign-owner" ? "edit" : "archive"), t)
                  if (!latest.allowed) return toast({ variant: "destructive", title: t("再試行していません"), description: latest.reason ?? undefined })
                  void action.retryFailed()
                } : undefined}
                onCheckLatest={summary.unknown.length > 0 ? () => void checkUnknown() : reload}
                onDismiss={() => {
                  action.dismiss()
                  setLookupNotice(null)
                  searchRef.current?.focus()
                }}
              />
            </div>
          )}
          <p role="status" className="text-ui empty:hidden" data-testid="data-list-bulk-checked">
            {lookupNotice}
          </p>

          {/* 件数と一括操作、書き出しと表示の設定。狭い領域では、選択の前から 2 行にする（選択で表が動かない） */}
          <div className="flex flex-col gap-2 @[60rem]/list:flex-row @[60rem]/list:items-center @[60rem]/list:justify-between" data-testid="data-list-toolbar">
            <div className="flex min-h-12 min-w-0 items-center">
              {selection.hasSelection && !mobile ? (
                selectionBar
              ) : (
                <p className={data.status === "refreshing" ? "text-ui text-muted-foreground tabular-nums" : "text-ui tabular-nums"} aria-live="polite" data-testid="data-list-count">
                  {total === null ? (page && data.status === "refreshing" ? t(`${fmt(page.total)}件`) : "") : t(`${fmt(total)}件`)}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {exporting.presentation.mode !== "hidden" && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={<Button variant="outline" disabled={exportBlocked !== null || exportBusy} focusableWhenDisabled aria-describedby={reasonId(exportBlocked)} loading={exportBusy || exportPending} data-testid="data-list-export" />}
                  >
                    {t("エクスポート")}
                    <ChevronDown />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuGroup>
                      <DropdownMenuItem onClick={() => startExport({ kind: "query", search: q.search, filters: q.filters, sorting: q.sorting }, "results", total)} data-testid="data-list-export-results">
                        {locale === "en" ? `Download ${exportScopeText("results", total, locale)} as CSV` : <>{exportScopeLabel("results", total)}{t("を CSV でダウンロード")}</>}
                      </DropdownMenuItem>
                      {/* 検索結果がすべて 1 ページに収まる場合は、同じ範囲になるため置かない */}
                      {(total === null || total > rows.length) && (
                        <DropdownMenuItem onClick={() => startExport({ kind: "ids", ids: rows.map((r) => r.id) }, "page", rows.length)} data-testid="data-list-export-page">
                          {locale === "en" ? `Download ${exportScopeText("page", rows.length, locale)} as CSV` : <>{exportScopeLabel("page", rows.length)}{t("を CSV でダウンロード")}</>}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <Popover>
                <PopoverTrigger render={<Button variant="outline" data-testid="data-list-view-options" />}>
                  <Columns3 />
                  {t("表示")}
                  <ChevronDown className="motion-safe:transition-transform motion-safe:duration-(--duration-normal) [[data-popup-open]_&]:rotate-180" />
                </PopoverTrigger>
                <PopoverContent align="end" className="w-[min(22.5rem,calc(100vw-2rem))]">
                  <PopoverHeader>
                    <PopoverTitle>{t("表示")}</PopoverTitle>
                  </PopoverHeader>
                  <div className="flex flex-col gap-6">
                    <DataTableColumnOptions table={table} reorder={false} {...(locale === "en" ? { labels: { group: "Column options", alwaysVisible: " (always visible)", pin: (column: string, side: "left" | "right") => `Pin ${column} to the ${side}`, moveLeft: (column: string) => `Move ${column} left`, moveRight: (column: string) => `Move ${column} right` } } : {})} />
                    <Field>
                      <FieldLabel>{t("行の高さ")}</FieldLabel>
                      <Select items={densityItems.map((item) => ({ ...item, label: t(item.label) }))} value={density} onValueChange={(v) => setDensity((v ?? "default") as TableDensity)}>
                        <SelectTrigger className="w-full" data-testid="data-list-density">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {densityItems.map((d) => (
                            <SelectItem key={d.value} value={d.value}>
                              {t(d.label)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>
          {(shownReasons.length > 0 || deniedLabels.length > 0) && (
            <div className="flex flex-col gap-1 text-ui text-muted-foreground" data-testid="data-list-restrictions">
              {deniedLabels.length > 0 && <p aria-hidden="true">{locale === "en" ? `Your permissions in this organization do not allow these customer actions: ${deniedLabels.join(", ")}.` : <>{t("この組織でのあなたの権限では、顧客の")}{deniedLabels.join("、")}{t("はできません。")}</>}</p>}
              {shownReasons.map((r) => (
                <BlockedReason key={r} id={reasonId(r)} kind={reasonKind(r)} className={authorizationReasons.has(r) ? "sr-only" : undefined}>
                  {r}
                </BlockedReason>
              ))}
            </div>
          )}
          {reasons.filter((r) => temporaryReasons.has(r)).map((r) => (
            <BlockedReason key={r} id={reasonId(r)} kind={reasonKind(r)}>
              {r}
            </BlockedReason>
          ))}
          {pendingReason && (
            <p id={reasonId(pendingReason)} className="sr-only" data-testid="data-list-pending-reason">
              {pendingReason}
            </p>
          )}
          <p role="status" className="sr-only" data-testid="data-list-export-status">
            {exportStatus}
          </p>

          {data.refreshFailed && (
            <DataRegionError retryLabel={t("再試行")}
              variant="warning"
              title={<span id="data-list-load-error">{t("最新の一覧を取得できませんでした")}</span>}
              description={locale === "en" ? `${data.fetchedAt ? `Showing the list retrieved at ${formatDateTime(data.fetchedAt, timeZone, true, locale)}.` : "Showing the previously retrieved list."} Changes are unavailable until you retry.` : `${data.fetchedAt ? `${formatDateTime(data.fetchedAt, timeZone, true)}の時点の一覧を表示しています。` : "前回取得した一覧を表示しています。"}再試行するまで、変更の操作はできません。`}
              onRetry={reload}
              data-testid="data-list-refresh-failed"
            />
          )}
          <TableScrollArea>
            <DataTable
              {...(locale === "en" ? { announcementLabels: { loading: "Loading", refreshing: "Refreshing", sortCleared: "Sorting cleared", sorted: (column: string, direction: "asc" | "desc") => `Sorted by ${column} ${direction === "asc" ? "ascending" : "descending"}`, resize: (column: string) => `Resize ${column}` } } : {})}
              table={table}
              status={data.status === "idle" ? "loading" : data.status}
              locked={locked}
              filtered={browse.isFiltered}
              density={density}
              layout={columnPinning.start?.length ? "fixed" : "auto"}
              caption={t("顧客の一覧")}
              loadingRowCount={page && data.status !== "error" ? Math.max(1, Math.min(q.pagination.pageSize, page.total - q.pagination.pageIndex * q.pagination.pageSize)) : q.pagination.pageSize}
              onRowOpen={(row) => onOpenChange(row.id)}
              activeRowId={openRow?.id ?? null}
              empty={
                <DataTableMessage
                  title={t("顧客はまだ登録されていません")}
                  action={
                    create.allowed ? (
                      <Button size="sm" onClick={() => go(null, onCreate)}>
                        {t("顧客を登録")}
                      </Button>
                    ) : undefined
                  }
                />
              }
              noResults={
                <DataTableMessage
                  title={t("条件に一致する顧客はありません")}
                  action={
                    <Button variant="outline" size="sm" onClick={() => { browse.clearAll(); searchRef.current?.focus() }}>
                      {t("条件をリセット")}
                    </Button>
                  }
                />
              }
              error={
                <DataTableMessage
                  status="error"
                  title={<span id="data-list-load-error">{t("顧客の一覧を取得できませんでした")}</span>}
                  description={(data.error !== undefined && errorMessage?.(data.error)) || t("時間をおいて、もう一度お試しください。")}
                  action={
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button variant="outline" size="sm" onClick={() => { reload(); keepFocus(() => searchRef.current) }}>
                        {t("再試行")}
                      </Button>
                      {(browse.isFiltered || q.sorting.length > 0) && (
                        // 条件（検索語、絞り込み、並べ替え）による拒否から戻れるよう、並べ替えも既定に戻す
                        <Button variant="ghost" size="sm" onClick={() => { browse.clearAll(); browse.onSortingChange([]); searchRef.current?.focus() }}>
                          {t("条件をリセット")}
                        </Button>
                      )}
                    </div>
                  }
                />
              }
            />
          </TableScrollArea>
          <div
            // ページの並びの押下（キーの Enter と Space もクリックになる）と、表示件数の選択の間だけ印を立てる。同じ処理の後に下ろす
            // （ページを変えない操作の後に印を残さず、後の範囲の外の補正を利用者の移動として扱わない）
            onClickCapture={() => {
              pagingByUser.current = true
              window.setTimeout(() => void (pagingByUser.current = false), 0)
            }}
            data-testid="data-list-pagination"
          >
            <DataTablePagination table={table} pageSizeOptions={pageSizes} disabled={locked} disabledReasonId={data.status === "error" || data.refreshFailed ? "data-list-load-error" : undefined} {...(locale === "en" ? { "aria-label": "Customer pages", unit: " items", labels: { pageSize: "Rows per page", previous: "Previous page", next: "Next page", first: "First page", last: "Last page", page: (page: number) => `Page ${page}`, compactPage: (page: number, count: number) => `Page ${page} of ${count}`, range: (from: number, to: number, total?: number) => ({ text: total === undefined ? `${fmt(from)}–${fmt(to)}` : `${fmt(from)}–${fmt(to)} of ${fmt(total)}`, label: total === undefined ? `Rows ${fmt(from)} through ${fmt(to)}` : `Rows ${fmt(from)} through ${fmt(to)} of ${fmt(total)}` }), shownCount: (count: number) => `${fmt(count)} rows shown` } } : {})} />
          </div>
          {mobile && selection.hasSelection && (
            <div ref={mobileBarRef} className="sticky bottom-0 z-10 -mx-4 border-t border-border bg-background px-4 py-3" data-testid="data-list-mobile-bar">
              {selectionBar}
            </div>
          )}
        </div>
      </RowMenuContext.Provider>

      {/* 簡易の詳細：非モーダル。別の行を選ぶと、閉じずに切り替わる */}
      <Sheet mode="view" open={openRow !== null} onOpenChange={(o) => !o && onOpenChange(null)}>
        <SheetContent
          // 開いたときは内容の先頭（見出し）へ。変更の入口（編集）に最初のフォーカスを置かない
          initialFocus={() => sheetTitleRef.current}
          data-testid="data-list-sheet"
          closeLabel={t("詳細を閉じる")}
          // 閉じたときは開いた行のボタンへ戻す。ただし、利用者が Sheet の外（検索欄など）へフォーカスを移していた場合は動かさない
          finalFocus={() => {
            const active = document.activeElement
            if (active && active !== document.body && active.isConnected && !active.closest("[data-testid=data-list-sheet]")) return false
            return root.current?.querySelector<HTMLElement>(`[data-row-id="${lastOpen.current}"] [data-slot=data-table-row-trigger]`) ?? true
          }}
        >
          {openRow && (
            <>
              <SheetHeader>
                <SheetTitle ref={sheetTitleRef} tabIndex={-1} className="outline-none">
                  {openRow.name}
                </SheetTitle>
                <SheetDescription>{[labelOf(regionOptions, openRow.region), openRow.status === "archived" ? statusLabels.archived : null].filter(Boolean).join(t("・"))}</SheetDescription>
              </SheetHeader>
              <SheetBody>
                <Facts
                  testId="data-list-sheet-facts"
                  items={[
                    { label: t("契約の状態"), value: openRow.standing ? t(standingLabels[openRow.standing]) : t(UNAVAILABLE), muted: openRow.standing === null },
                    { label: t("月額"), value: openRow.mrr === null ? t(UNAVAILABLE) : formatYen(openRow.mrr, locale), muted: openRow.mrr === null, numeric: true },
                    { label: t("担当者"), value: openRow.ownerName ?? t("未設定"), muted: openRow.ownerName === null },
                    { label: t("連絡先の氏名"), value: openRow.contactName || t("未登録"), muted: !openRow.contactName },
                    { label: t("メールアドレス"), value: openRow.email || t("未登録"), muted: !openRow.email },
                    { label: t("電話番号"), value: openRow.phone || t("未登録"), muted: !openRow.phone },
                    { label: t("更新日時"), value: formatDateTime(openRow.updatedAt, timeZone, true, locale), numeric: true },
                  ]}
                />
                {!contractsVisible && <p className="mt-4 text-ui text-muted-foreground">{t("契約を閲覧する権限がないため、契約の状態と月額は表示しません。")}</p>}
              </SheetBody>
              <SheetFooter {...sheetPress.pressProps}>
                {edit.presentation.mode !== "hidden" && (
                  <Button variant="secondary" disabled={!edit.allowed} focusableWhenDisabled aria-describedby={edit.reason ? "data-list-sheet-edit-reason" : undefined} onClick={() => go(openRow.id, () => onEditRecord(openRow.id))} data-testid="data-list-sheet-edit">
                    {t("編集")}
                  </Button>
                )}
                <Button onClick={() => go(openRow.id, () => onOpenRecord(openRow.id))} data-testid="data-list-sheet-open">
                  {t("詳細を開く")}
                </Button>
                {edit.reason && (
                  <BlockedReason id="data-list-sheet-edit-reason" kind={restrictionKindOf(edit)} className="basis-full!">
                    {edit.reason}
                  </BlockedReason>
                )}
              </SheetFooter>
              {sheetPress.pressReason}
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* モバイル：条件を Drawer にまとめる（編集中の条件は「適用」で反映し、閉じたら破棄する） */}
      {mobile && (
        <Drawer open={draft.open} onOpenChange={draft.onOpenChange}>
          <DrawerContent data-testid="data-list-filters">
            <DrawerHeader>
              <DrawerTitle>{t("条件")}</DrawerTitle>
            </DrawerHeader>
            <DrawerBody>
              <div className="flex flex-col gap-6">
                {contractsVisible && (
                  <CheckboxGroup legend={t("契約の状態")} options={standingOrder.map((s) => ({ value: s, label: t(standingLabels[s]) }))} value={draft.draft.standing} onChange={(v) => draft.set({ standing: v as CustomerStanding[] })} />
                )}
                <MoreFilterFields draft={draft.draft} set={draft.set} regionOptions={regionOptions} planOptions={contractsVisible ? planOptions : []} />
                {/* 担当者の候補は、Drawer を開いた後に届くことがある。後から増えても、ほかの条件が動かないよう、最後に置く */}
                <CheckboxGroup legend={t("担当者")} options={ownerFilterOptions} value={draft.draft.ownerIds} onChange={(v) => draft.set({ ownerIds: v })} />
              </div>
            </DrawerBody>
            <DrawerFooter>
              <Button variant="secondary" onClick={draft.clear}>
                {t("条件をクリア")}
              </Button>
              <Button onClick={draft.apply} data-testid="data-list-filters-apply">
                {t("適用")}
              </Button>
            </DrawerFooter>
          </DrawerContent>
        </Drawer>
      )}

      <ConfirmActionDialog
        open={confirm !== null}
        cancelLabel={t("キャンセル")}
        changedAcknowledgeLabel={locale === "en" ? "I reviewed the updated details" : undefined}
        closeLabel={locale === "en" ? "Close" : undefined}
        unknownFallbackMessage={locale === "en" ? "The result could not be confirmed. Check the latest status before trying again, and only repeat the operation if needed." : undefined}
        formatResultMessage={t}
        changedNotice={locale === "en" ? "The target or details changed while this dialog was open. Review the updated details." : undefined}
        onOpenChange={(o) => !o && setConfirm(null)}
        progress="external"
        title={confirmTitle(confirm, bulkCount, locale)}
        description={confirmDescription(confirm, locale)}
        confirmLabel={confirmLabel(confirm, bulkCount, chosenOwner === undefined ? undefined : chosenOwner === null ? null : labelOf(ownerFilterOptions, chosenOwner), locale)}
        targetKey={bulkTarget ? keyOfTarget(bulkTarget, [confirm, ownerShown.changes]) : undefined}
        operationKey={bulkTarget ? operationOf(bulkTarget) : undefined}
        blockedReasonKind={restrictionKindOf(bulkPermit)}
        blockedReason={bulkPermit.reason ?? (confirm === "assign-owner" && chosenOwner === undefined ? (ownerChoiceLoading ? t("担当者の候補を取得しています。取得が終わるまで選べません") : t("新しい担当者を選んでください")) : undefined)}
        data-testid="data-list-bulk-confirm"
        finalFocus={() => root.current?.querySelector<HTMLElement>("[data-slot=bulk-run-status], [data-slot=bulk-result]") ?? searchRef.current ?? true}
        onConfirm={({ targetKey }) => {
          const kind = confirm
          if (!kind) return
          const target = selection.snapshot()
          if (kind === "assign-owner" && chosenOwner === undefined) return
          const payload: CustomerBulkAction = kind === "assign-owner" ? { type: "assign-owner", ownerId: chosenOwner ?? null } : { type: kind }
          const latest = localizePermit(permitLatest(props, kind === "assign-owner" ? "edit" : "archive"), t)
          // 確かめた対象と、実行の時点の対象が一致し、操作を受け付けられる場合だけ実行する
          if (keyOfTarget(target, [kind, ownerShown.changes]) !== targetKey || locked || running || !selection.hasSelection || !latest.allowed) {
            toast({ title: t("実行していません"), description: latest.allowed ? t("一覧の状態が変わりました。選択と一覧を確かめてから、もう一度実行してください。") : (latest.reason ?? undefined) })
            return
          }
          setLookupNotice(null)
          void action.start(t(actionName(payload)), target, payload)
        }}
      >
        {confirm === "assign-owner" && (
          // 単一選択は Select にそろえる（components/forms.md「単一選択は Select を優先する」）
          <Field>
            <FieldLabel>{t("新しい担当者")}</FieldLabel>
            <Select
              items={ownerChoiceItems}
              value={chosenOwner === undefined ? null : (chosenOwner ?? UNASSIGNED)}
              disabled={ownerChoiceLoading}
              onValueChange={(v) => setOwnerChoice(v == null ? undefined : v === UNASSIGNED ? null : String(v))}
            >
              <SelectTrigger className="w-full" data-testid="data-list-bulk-owner-choice">
                <SelectValue placeholder={t("担当者を選ぶ")} />
              </SelectTrigger>
              <SelectContent>
                {ownerChoiceItems.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {ownerChoiceNote && <FieldDescription data-testid="data-list-bulk-owner-note">{ownerChoiceNote}</FieldDescription>}
          </Field>
        )}
        {bulkTarget?.kind === "ids" && (
          <ul aria-label={t("対象の顧客")} className="flex flex-col gap-1 text-ui" data-testid="data-list-bulk-targets">
            {bulkTarget.ids.slice(0, 3).map((id) => (
              <li key={id}>{nameOf(id)}</li>
            ))}
            {bulkTarget.ids.length > 3 && <li className="text-muted-foreground">{t("ほか")} {fmt(bulkTarget.ids.length - 3)}{t("件")}</li>}
          </ul>
        )}
      </ConfirmActionDialog>

      <ConfirmActionDialog
        open={exportRequest !== null}
        cancelLabel={t("キャンセル")}
        changedAcknowledgeLabel={locale === "en" ? "I reviewed the updated details" : undefined}
        closeLabel={locale === "en" ? "Close" : undefined}
        changedNotice={locale === "en" ? "The export target or columns changed. Review the updated details." : undefined}
        onOpenChange={(o) => !o && setExportRequest(null)}
        title={exportRequest ? locale === "en" ? `Download ${exportScopeText(exportRequest.scope, exportRequest.count, locale)} containing personal information?` : `個人情報を含む${exportScopeLabel(exportRequest.scope, exportRequest.count)}をダウンロードしますか？` : ""}
        description={exportRequest ? locale === "en" ? `Includes ${exportRequest.columns.filter((c) => c.sensitive).map((c) => c.label).join(", ")}. Handle the downloaded file according to your organization's policy.` : `「${exportRequest.columns.filter((c) => c.sensitive).map((c) => c.label).join("」「")}」を含みます。ダウンロードしたファイルは、社内の規程に従って管理してください。` : undefined}
        confirmLabel={t("ダウンロード")}
        targetKey={exportRequest ? JSON.stringify([exportRequest.target, exportRequest.count, exportRequest.columns.map((c) => c.id)]) : undefined}
        operationKey={exportRequest ? JSON.stringify(["export", exportRequest.target, exportRequest.columns.map((c) => c.id)]) : undefined}
        blockedReasonKind={restrictionKindOf(exporting)}
        blockedReason={exporting.reason ?? undefined}
        data-testid="data-list-export-confirm"
        onConfirm={async () => {
          const request = exportRequest
          if (!request) return
          await download(request)
        }}
      />
    </PageLayout>
  )
}

/** ファイル名に入れる範囲の名前（例：顧客_検索結果_20261125-1000.csv） */
const fileScopeNames: Record<ExportScope, string> = { selected: "選んだ行", page: "表示中のページ", results: "検索結果", all: "すべて" }
const exportScopeText = (scope: ExportScope, count: number | null | undefined, locale: "ja" | "en") => {
  if (locale === "ja") return exportScopeLabel(scope, count)
  const name = { selected: "selected rows", page: "current page", results: "search results", all: "all customers" }[scope]
  return typeof count === "number" ? `${name} (${fmt(count)} customers)` : name
}

const confirmTitle = (kind: CustomerBulkAction["type"] | null, count: number | null, locale: "ja" | "en" = "ja") => {
  if (locale === "en") {
    const target = count === null ? "all matching customers" : `${fmt(count)} customers`
    if (kind === "archive") return `Archive ${target}?`
    if (kind === "restore") return `Restore ${target}?`
    if (kind === "assign-owner") return `Change the owner of ${target}?`
    return ""
  }
  const target = count === null ? "検索条件に一致する顧客をすべて" : `${fmt(count)}件の顧客を`
  if (kind === "archive") return `${target}アーカイブしますか？`
  if (kind === "restore") return `${count === null ? "検索条件に一致する顧客すべて" : `${fmt(count)}件の顧客`}のアーカイブを解除しますか？`
  if (kind === "assign-owner") return `${count === null ? "検索条件に一致する顧客すべて" : `${fmt(count)}件の顧客`}の担当者を変更しますか？`
  return ""
}
const confirmDescription = (kind: CustomerBulkAction["type"] | null, locale: "ja" | "en" = "ja") => locale === "en"
  ? kind === "archive" ? "Archived customers are excluded from the default list. Contracts and MRR are unchanged. You can restore them later."
    : kind === "restore" ? "Restored customers return to the default list."
      : kind === "assign-owner" ? "Restricted customers can only be assigned to members who can view them." : undefined
  :
  kind === "archive"
    ? "アーカイブした顧客は、一覧の既定の表示に含めません。契約と月額の集計は変わりません。後から解除できます。"
    : kind === "restore"
      ? "解除した顧客は、一覧の既定の表示に戻ります。"
      : kind === "assign-owner"
        ? "閲覧を限った顧客は、その顧客を閲覧できないメンバーを担当者にできません。"
        : undefined
/** 確定のボタンの名前。担当者の変更は、変更先を名前に入れる（owner：undefined は未選択、null は未設定にする） */
const confirmLabel = (kind: CustomerBulkAction["type"] | null, count: number | null, owner?: string | null, locale: "ja" | "en" = "ja") => {
  if (locale === "en") {
    const target = count === null ? "all" : fmt(count)
    if (kind === "archive") return `Archive ${target}`
    if (kind === "restore") return `Restore ${target}`
    return owner === undefined ? `Change owner for ${target}` : owner === null ? `Unassign owner for ${target}` : `Assign ${target} to ${owner}`
  }
  const n = count === null ? "すべて" : `${fmt(count)}件`
  if (kind === "archive") return `${n}をアーカイブ`
  if (kind === "restore") return `${n}のアーカイブを解除`
  return owner === undefined ? `${n}の担当者を変更` : owner === null ? `${n}の担当者を未設定にする` : `${n}の担当者を${owner}に変更`
}

// ---------------------------------------------------------------- 行の操作
type RowMenuContextValue = {
  viewing: boolean
  edit: ReturnType<typeof permitOf>
  archiving: ReturnType<typeof permitOf>
  /** 止めた項目の理由の文の id（表の上に 1 つだけ置いた文を参照する） */
  reasonId: (reason: string | null) => string | undefined
  open: (record: CustomerRecord) => void
  editRecord: (record: CustomerRecord) => void
  archive: (record: CustomerRecord) => void
}
const RowMenuContext = React.createContext<RowMenuContextValue | null>(null)

/** 行の操作（Dropdown Menu）。詳細の表示（行のクリック）とは独立させる。一覧を取得し直している間は、変更の操作を受け付けない */
function RowMenu({ record }: { record: CustomerRecord }) {
  const t = usePageText()
  const locale = usePageLocale()
  const context = React.useContext(RowMenuContext)
  const { locked } = useDataTableStatus()
  const menuReasonId = `data-list-menu-reason-${record.id}`
  if (!context) return null
  const { edit, archiving } = context
  const archived = record.status === "archived"
  // 一覧の取得が終わるまでの理由は、画面の文にはない（表が読み込みの状態を示す）。メニューの中の文を参照する
  const reloading = locked && archiving.allowed && archiving.presentation.mode !== "hidden" ? t("一覧を取得し直すまで操作できません") : null
  const archiveLabel = archived ? t("アーカイブを解除") : t("アーカイブ")
  // 「詳細を開く」は止まらないため、理由の前に、止まっている操作の名前を示す
  const stopped = [temporaryReason(edit) && edit.presentation.mode !== "hidden" && t("編集"), (reloading || (temporaryReason(archiving) && archiving.presentation.mode !== "hidden")) && archiveLabel].filter((name) => typeof name === "string")
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t(`${record.name}の操作`)} className="pointer-coarse:size-12" data-testid="data-list-row-menu" />}>
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {/* 項目の説明（aria-describedby）は、画面の BlockedReason を参照している。見える文だけを、メニューの中に 1 つ置く */}
        <MenuBlockedReason id={menuReasonId} locale={locale} prefix={stopped.length > 0 ? `${stopped.join(locale === "en" ? ", " : "、")}${locale === "en" ? ": " : "："}` : undefined}>{menuReasonOf(edit, archiving) ?? reloading}</MenuBlockedReason>
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => context.open(record)}>{t("詳細を開く")}</DropdownMenuItem>
          {edit.presentation.mode !== "hidden" && (
            <DropdownMenuItem disabled={!edit.allowed} aria-describedby={context.reasonId(edit.reason)} onClick={() => context.editRecord(record)}>
              {t("編集")}
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        {archiving.presentation.mode !== "hidden" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={!archiving.allowed || locked} aria-describedby={reloading ? menuReasonId : context.reasonId(archiving.reason)} onClick={() => context.archive(record)} data-testid="data-list-row-archive">
                {archiveLabel}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ---------------------------------------------------------------- 絞り込みの部品
/** 選択肢の名前。選択肢にない値は null（ID をそのまま示さない） */
const optionLabel = (options: readonly Option[], value: string) => options.find((o) => o.value === value)?.label ?? null

/** 常に表示する絞り込み（1 つを選ぶ。URL などで複数の値を受け取った場合は「複数」と示し、黙って 1 つにしない） */
function FilterSelect({ label, value, options, onChange, testId, loading = false, failed = false }: { label: string; value: string[]; options: Option[]; onChange: (v: string[]) => void; testId: string; loading?: boolean; failed?: boolean }) {
  const t = usePageText()
  const locale = usePageLocale()
  const separator = locale === "en" ? ", " : "、"
  const labelSeparator = locale === "en" ? ": " : "："
  // 選択肢を取得している間と、取得できなかった場合は、値を「選べない値」と示さない
  const unknownLabel = loading ? t("取得中") : failed ? t("取得できませんでした") : t("選べない値")
  const ALL = "__all__"
  const MANY = "__many__"
  const current = value.length === 0 ? ALL : value.length === 1 ? value[0] : MANY
  const items = [
    { value: ALL, label: `${label}${labelSeparator}${t("すべて")}` },
    ...(current === MANY ? [{ value: MANY, label: `${label}${labelSeparator}${value.map((v) => optionLabel(options, v) ?? unknownLabel).join(separator)}` }] : []),
    // URL などで受け取った、選択肢にない値（取得中、削除されたメンバー）：ID をそのまま示さない
    ...(current !== ALL && current !== MANY && !options.some((o) => o.value === current) ? [{ value: current, label: `${label}${labelSeparator}${unknownLabel}` }] : []),
    ...options.map((o) => ({ value: o.value, label: `${label}${labelSeparator}${o.label}` })),
  ]
  // 閉じた状態の表示には項目の名前を付け（「担当者：すべて」）、一覧の中は値だけにする（同じ接頭辞を並べない）
  const name = (v: string) => optionLabel(options, v) ?? unknownLabel
  const plain = (v: string) => (v === ALL ? t("すべて") : v === MANY ? value.map(name).join(separator) : name(v))
  return (
    <Select items={items} value={current} onValueChange={(v) => (v === MANY ? undefined : onChange(v === ALL || v == null ? [] : [String(v)]))}>
      <SelectTrigger aria-label={label} className="w-auto max-w-[min(18rem,100%)] min-w-[min(10rem,100%)]" data-testid={testId}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((i) => (
          <SelectItem key={i.value} value={i.value}>
            {plain(i.value)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function CheckboxGroup({ legend, options, value, onChange }: { legend: string; options: readonly Option[]; value: string[]; onChange: (v: string[]) => void }) {
  if (options.length === 0) return null
  return (
    <Field>
      <FieldSet>
        <FieldLegend variant="label">{legend}</FieldLegend>
        <div className="grid grid-cols-2 gap-x-4">
          {options.map((o) => (
            <FieldItem key={o.value}>
              <Checkbox checked={value.includes(o.value)} onCheckedChange={(checked) => onChange(checked ? [...value, o.value] : value.filter((x) => x !== o.value))} />
              <FieldLabel className="font-normal">{o.label}</FieldLabel>
            </FieldItem>
          ))}
        </div>
      </FieldSet>
    </Field>
  )
}

const statusItems: { value: CustomerFilters["status"]; label: string }[] = [
  { value: "active", label: "有効な顧客" },
  { value: "archived", label: "アーカイブ済みの顧客" },
  { value: "all", label: "すべて" },
]

/** 使う頻度の低い条件（地域、プラン、アーカイブ済みの記録） */
function MoreFilterFields({ draft, set, regionOptions, planOptions }: { draft: CustomerFilters; set: (patch: Partial<CustomerFilters>) => void; regionOptions: readonly Option[]; planOptions: readonly Option[] }) {
  const t = usePageText()
  return (
    <div className="flex flex-col gap-6" data-testid="data-list-more-fields">
      <CheckboxGroup legend={t("地域")} options={regionOptions} value={draft.regions} onChange={(regions) => set({ regions })} />
      <CheckboxGroup legend={t("プラン")} options={planOptions} value={draft.planIds} onChange={(planIds) => set({ planIds })} />
      {/* 単一選択は Select にそろえる（components/forms.md「単一選択は Select を優先する」） */}
      <Field>
        <FieldLabel>{t("表示する顧客")}</FieldLabel>
        <Select
          items={statusItems.map((item) => ({ ...item, label: t(item.label) }))}
          value={draft.status}
          onValueChange={(v) => set({ status: (v ?? "active") as CustomerFilters["status"] })}
        >
          <SelectTrigger className="w-full" data-testid="data-list-filter-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {statusItems.map((i) => (
              <SelectItem key={i.value} value={i.value}>
                {t(i.label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  )
}

