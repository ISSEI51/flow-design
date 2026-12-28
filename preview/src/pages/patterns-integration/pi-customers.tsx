import { useEffect, useMemo, useRef, useState } from "react"
import { createColumnHelper, useTable } from "@tanstack/react-table"

import { Button } from "@/components/ui/button"
import {
  DataTable,
  DataTableColumnHeader,
  DataTableMessage,
  DataTablePageCheckbox,
  DataTablePagination,
  DataTableRowCheckbox,
  DataTableRowTrigger,
  DataTableSearch,
  DataTableSelectionBar,
  dataTableDefaults,
  dataTableFeatures,
  type DataTableFeatures,
} from "@/components/ui/data-table"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useToast } from "@/components/ui/toast"
import { useAppShell } from "@/patterns/app-shell"
import { useBrowseData } from "@/patterns/browse-data"
import { useBrowseQuery, type BrowseQuery } from "@/patterns/browse-query"
import { BlockedReason, useBlockedPress } from "@/patterns/blocked-press"
import { BulkResultAlert, BulkRunStatus } from "@/patterns/bulk-actions"
import { isBulkFullySucceeded, useBulkAction, useBulkSelection, type BulkTarget } from "@/patterns/bulk-selection"
import { ConfirmActionDialog } from "@/patterns/confirm-action"
import { DataRegionError } from "@/patterns/data-states"
import { captureListPosition, useListPositionRestore, type ListPosition } from "@/patterns/list-detail"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { TableScrollArea } from "@/patterns/table-scroll-area"

import { defaultListFilters, planLabel, regions, statusLabel, yen, type ListFilters, type PiCustomer } from "../../data/patterns-integration/model"
import { exportCustomers, fetchCustomers, lookupPaused, matchingIds, pauseCustomers, peekCustomer, type ListPage } from "../../data/patterns-integration/server"
import { ExportDialog, type ExportColumn } from "../forms-workflows/export-dialog"
import { ActionReasons, ProtectedContent, reasonOf, uniqueReasons, usePi, type PiReason } from "./pi-context"
import { customerSelectionLabel, displayCustomerName, Facts } from "./pi-parts"
import { historyMarks, piHref } from "./pi-router"
import { useInteractionText } from "../interaction-i18n"
import { usePreviewLocale } from "../../preview-locale"

// 顧客の一覧（Data Browsing と Forms & Workflows の Registry の組み合わせ。製品側のコードの例）。
// - 検索・絞り込み・並び替え・ページ：useBrowseQuery。取得：useBrowseData（scopeKey は利用者・ワークスペース・認可の世代）。
// - 行の名前を押すと、閲覧の Sheet で詳細を確かめる。Sheet から専用の詳細ページへ移る。
// - 一括操作（停止にする）：useBulkSelection、useBulkAction、ConfirmActionDialog（progress="external"、targetKey）。
//   結果が不明な行は、現在の認可で状態を照会する（再実行しない）。確定した失敗だけを再試行する。
// - エクスポート：Forms & Workflows の ExportDialog を、変更せずに使う（対象の範囲は始めた場所で決め、選択がなくなっても広げない）。
// - 一覧から移る前に、条件・データ・位置を記録し、戻ったとき（restore=1 か、記録した履歴の項目への戻る）に復元する。

type Query = BrowseQuery<ListFilters>
type Snapshot = {
  scope: string
  token: string
  openedIdx: number
  query: Query
  position: ListPosition
  page: { data: ListPage; key: string; fetchedAt: number | null; scope: string } | null
}
let snapshot: Snapshot | null = null
let snapshotSeq = 0
/** 一覧の記録を使ってよいか（記録と同じスコープで、記録した履歴の項目に戻ったか、記録したときに開いた画面から restore=1 で戻った） */
export function hasListSnapshot(scope: string, params: URLSearchParams) {
  if (!snapshot || snapshot.scope !== scope) return false
  const marks = historyMarks()
  if (marks.fdPiList === snapshot.token) return true
  return params.get("restore") === "1" && marks.fdPiFrom !== undefined && marks.fdPiFrom === snapshot.openedIdx
}
/** スコープ（利用者、ワークスペース、認可）が変わったときに、前の記録を捨てる */
export const dropListSnapshot = () => void (snapshot = null)

const helper = createColumnHelper<DataTableFeatures, PiCustomer>()
const exportColumns: ExportColumn[] = [
  { id: "name", label: "顧客", visible: true },
  { id: "region", label: "地域", visible: true },
  { id: "plan", label: "プラン", visible: true },
  { id: "status", label: "状態", visible: true },
  { id: "mrr", label: "月額", visible: true },
  { id: "email", label: "メールアドレス", visible: false, sensitive: true },
]
const rowFor = (c: PiCustomer) => ({ name: c.name, region: c.region, plan: planLabel(c.plan), status: statusLabel[c.status], mrr: c.mrr, email: c.email })
const fmt = (n: number) => n.toLocaleString("ja-JP")
const sortOptions = [
  // 並べ替えを指定しない場合は、サーバーの登録の順（模擬のサーバーでは ID の順）
  { value: "none", label: "登録順" },
  { value: "name", label: "顧客の名前順" },
  { value: "mrr-desc", label: "月額の高い順" },
  { value: "mrr-asc", label: "月額の低い順" },
]
const sortValue = (q: Query) => {
  const s = q.sorting[0]
  if (!s) return "none"
  return s.id === "mrr" ? (s.desc ? "mrr-desc" : "mrr-asc") : "name"
}

function FilterSelect({ label, value, options, onChange, testId }: { label: string; value: string | null; options: { value: string; label: string }[]; onChange: (v: string | null) => void; testId: string }) {
  const i18nText = useInteractionText()
  const separator = i18nText("すべて") === "すべて" ? "：" : ": "
  const items = [{ value: "all", label: `${label}${separator}${i18nText("すべて")}` }, ...options.map((o) => ({ value: o.value, label: `${label}${separator}${i18nText(o.label)}` }))]
  return (
    <Select items={items} value={value ?? "all"} onValueChange={(v) => onChange(v === "all" ? null : String(v))}>
      <SelectTrigger aria-label={i18nText(label)} className="w-full sm:w-auto sm:min-w-40" data-testid={testId}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((i) => (
          <SelectItem key={i.value} value={i.value}>
            {i18nText(i.label)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function CustomersScreen({ restore }: { restore: boolean }) {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  const { ws, scope, dataScope, nav, permit, outageSeq, viewAccess, access } = usePi()
  const canImport = access.grants?.permissions.includes("edit") ?? false
  const { toast } = useToast()
  const { mainRef } = useAppShell()
  const root = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const pageTitleRef = useRef<HTMLHeadingElement>(null)
  // 描画の中では記録を読むだけにする（commit されなかった描画で記録を消さない）。使い終えたことは commit の後に記録する
  const [initial] = useState(() => (restore && snapshot && snapshot.scope === scope ? snapshot : null))
  useEffect(() => {
    if (initial && snapshot === initial) snapshot = null
  }, [initial])
  const browse = useBrowseQuery<ListFilters>({
    defaultFilters: defaultListFilters,
    initialQuery: initial?.query ?? { pagination: { pageIndex: 0, pageSize: 10 } },
    debounceMs: 300,
    defaultPageSize: 10,
  })
  const q = browse.query
  const [restoreKey] = useState(() => (initial ? JSON.stringify(initial.query) : null))
  const data = useBrowseData({
    query: q,
    scopeKey: dataScope,
    initialData: initial?.page ?? undefined,
    // 要求の宛先は、取得を始めた時点のワークスペース
    fetcher: (query, { signal }) => fetchCustomers(ws, query, signal),
  })
  // 接続が回復したら、安全な取得（一覧）を再開する。結果が不明な更新は再実行しない
  const { reload } = data
  const seenOutage = useRef(outageSeq)
  useEffect(() => {
    if (outageSeq === seenOutage.current) return
    seenOutage.current = outageSeq
    reload()
  }, [outageSeq, reload])
  const page = data.data
  const rows = useMemo(() => page?.rows ?? [], [page])
  const total = data.isCurrent ? (page?.total ?? null) : null
  const edit = permit("edit")
  const exporting = permit("export")
  const locked = !data.canOperate
  const names = useRef(new Map<string, PiCustomer>())
  for (const r of rows) names.current.set(r.id, r)
  const nameOf = (id: string) => {
    const customer = names.current.get(id) ?? peekCustomer(ws, id)
    return customer ? displayCustomerName(customer, i18nText) : id
  }

  const selection = useBulkSelection({ queryKey: JSON.stringify([q.search, q.filters]), query: q, scopeKey: scope, visibleIds: rows.map((r) => r.id), total })
  useEffect(() => {
    // 検品用：一括操作のバーの選択を、ほかの処理が解除したことを再現する（エクスポートの範囲が広がらないことの検品）
    const w = window.__fdPi as Record<string, unknown> | undefined
    if (!w) return
    w.clearSelection = () => selection.clear()
    // 検品用：確認の表示中に、選んだ行がほかの処理で変わったことを再現する
    w.setSelected = (id: string, on: boolean) => selection.setSelected(id, on)
    return () => {
      delete w.clearSelection
      delete w.setSelected
    }
  })

  // ---------------------------------------------------------------- 一括操作
  // 照会の結果の知らせ（照会で結果が不明な行がなくなると、BulkResultAlert を閉じることがあるため、画面に残す）
  const [lookupNotice, setLookupNotice] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const resultRef = useRef<HTMLDivElement>(null)
  const submissionRef = useRef<"idle" | "pressed" | "accepted" | "restoring">("idle")
  const acceptedBulkRef = useRef<{ scope: string; succeeded: boolean } | null>(null)
  const focusStopRef = useRef<(() => void) | null>(null)
  const restoreAfterAccessRef = useRef<string | null>(null)
  useEffect(() => () => focusStopRef.current?.(), [])
  useEffect(() => {
    // 前のスコープや閲覧権限に属するフォーカス先を監視し続けない。
    focusStopRef.current?.()
    if (acceptedBulkRef.current?.scope !== scope) acceptedBulkRef.current = null
    // 実行中の状態や結果が権限の再確認で消えた場合は、同じスコープで閲覧が戻った後に復帰する。
    if (viewAccess === "pending" && submissionRef.current === "accepted" && acceptedBulkRef.current?.scope === scope) {
      restoreAfterAccessRef.current = scope
    }
    if (restoreAfterAccessRef.current === null) return
    if (restoreAfterAccessRef.current !== scope) {
      restoreAfterAccessRef.current = null
      return
    }
    if (viewAccess === "pending") return
    restoreAfterAccessRef.current = null
    keepFocus(() => {
      if (viewAccess === "denied") return pageTitleRef.current
      if (submissionRef.current === "accepted") {
        const status = root.current?.querySelector<HTMLElement>("[data-slot=bulk-run-status]")
        if (status) return status
        if (acceptedBulkRef.current?.succeeded) {
          return root.current?.querySelector<HTMLElement>("[data-slot=data-table-row-trigger]") ?? searchRef.current
        }
        return resultRef.current ?? searchRef.current
      }
      return searchRef.current
    })
  }, [scope, viewAccess])
  // 押したボタンや進行状況の表示が消えたときに、フォーカスを <body> に落とさない（Data Browsing の検証画面と同じ方法）
  const keepFocus = (target: () => HTMLElement | null) => {
    focusStopRef.current?.()
    let frames = 0
    let frame: number | null = null
    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      if (frame !== null) cancelAnimationFrame(frame)
      observer.disconnect()
      document.removeEventListener("focusin", check, true)
      if (focusStopRef.current === stop) focusStopRef.current = null
    }
    const schedule = () => {
      if (frame !== null || frames >= 20) return
      frame = requestAnimationFrame(() => {
        frame = null
        frames++
        check()
      })
    }
    const check = () => {
      if (stopped) return
      if (!root.current?.isConnected && !target()?.isConnected) {
        stop()
        return
      }
      const active = document.activeElement
      if (!active || active === document.body || !document.contains(active)) {
        const next = target()
        if (next?.isConnected) {
          stop()
          next.focus()
          if (submissionRef.current === "restoring") submissionRef.current = "idle"
          return
        }
      } else if (submissionRef.current === "restoring" && active === pageTitleRef.current && target() !== active) {
        // 権限確認中に見出しへ一時復帰しても、閲覧が戻ったら検索欄へ移す。
        const next = target()
        if (next?.isConnected) {
          stop()
          next.focus()
          submissionRef.current = "idle"
          return
        }
      } else if (!(active instanceof Element && active.closest('[data-slot="confirm-action-dialog"], [data-slot="bulk-run-status"], [data-slot="bulk-result"]'))) {
        // 閉じる途中の Dialog、実行中の表示、結果の中にある間は、なくなるまで待つ。
        // 利用者が別の有効な要素を選んだ場合は、後からフォーカスを奪わない。
        stop()
        return
      }
      schedule()
    }
    // Dialog の終了アニメーションが20 frameを超えても、要素の除去を観測して移す。
    const observer = new MutationObserver(check)
    focusStopRef.current = stop
    observer.observe(document.body, { childList: true, subtree: true })
    document.addEventListener("focusin", check, true)
    schedule()
  }
  const action = useBulkAction<Query, { kind: "pause" }>({
    scopeKey: scope,
    run: async (target) => {
      const ids = target.kind === "ids" ? target.ids : matchingIds(ws, target.query.search, target.query.filters).filter((id) => !target.excludedIds.includes(id))
      const items = await pauseCustomers(ws, ids)
      return target.kind === "ids" ? items : { items, confirmedCount: ids.length }
    },
    onSettled: (summary) => {
      const succeeded = isBulkFullySucceeded(summary)
      if (acceptedBulkRef.current?.scope === scope) acceptedBulkRef.current.succeeded = succeeded
      selection.settle(summary)
      setLookupNotice(null)
      data.reload()
      if (succeeded) {
        toast({ variant: "success", title: locale === "en" ? `Paused ${fmt(summary.succeeded.length)} ${summary.succeeded.length === 1 ? "customer" : "customers"}` : `${fmt(summary.succeeded.length)}件の顧客を停止にしました` })
        keepFocus(() => root.current?.querySelector<HTMLElement>("[data-slot=data-table-row-trigger]") ?? searchRef.current)
      } else keepFocus(() => resultRef.current)
    },
  })
  const running = action.running !== null
  const [confirmOpen, setConfirmOpen] = useState(false)
  const bulkTarget: BulkTarget<Query> | null = confirmOpen ? selection.snapshot() : null
  const bulkCount = bulkTarget ? (bulkTarget.kind === "ids" ? bulkTarget.ids.length : bulkTarget.expectedCount) : null
  const keyOfTarget = (t: BulkTarget<Query>) =>
    JSON.stringify(t.kind === "ids" ? ["ids", t.scope, [...t.ids].sort(), t.ids.slice(0, 3).sort().map(nameOf)] : ["query", t.scope, t.queryKey, [...t.excludedIds].sort(), t.expectedCount])
  // 結果が不明な行の照会。現在のスコープの認可で照会し、照会の結果を useBulkAction.resolveUnknown で反映する
  // （停止になっていた行は完了、変更されていなかった行は確定した失敗になり、「失敗した N件を再試行」の対象になる）。照会の前に再実行しない
  const summary = action.summary
  const checkUnknown = async () => {
    if (!summary || checking) return
    const ids = summary.unknown.map((i) => i.id)
    const from = action.capture()
    setChecking(true)
    try {
      const state = await lookupPaused(ws, ids)
      // 利用者が結果の外に移っていたら、フォーカスを動かさない（フォーカスした行まで画面が scroll するため）
      const focusInResult = resultRef.current?.contains(document.activeElement) ?? false
      const resolved = action.resolveUnknown(
        ids.map((id) => (state[id] ? { id, outcome: "succeeded" as const } : { id, outcome: "failed" as const, message: i18nText("変更されていませんでした") })),
        { from }
      )
      if (resolved > 0) {
        const applied = ids.filter((id) => state[id])
        const notApplied = ids.filter((id) => !state[id])
        setLookupNotice(
          locale === "en"
            ? `Status checked: ${fmt(applied.length)} customers were paused${notApplied.length ? `; ${notApplied.map(nameOf).join(", ")} were unchanged` : ""}.`
            : `状態を確認しました：${fmt(applied.length)}件は停止になっていました${notApplied.length ? `。${notApplied.map(nameOf).join("、")}は変更されていませんでした` : ""}`
        )
        data.reload()
        // すべて完了した：結果の表示と、押したボタンがなくなる
        if (focusInResult && notApplied.length === 0 && resolved === ids.length && isBulkFullySucceeded({ ...summary, unknown: [] })) keepFocus(() => root.current?.querySelector<HTMLElement>("[data-slot=data-table-row-trigger]") ?? searchRef.current)
      }
    } catch {
      toast({ variant: "destructive", title: i18nText("状態を確認できませんでした"), description: i18nText("時間をおいて、もう一度確認してください。") })
    } finally {
      setChecking(false)
    }
  }

  // ---------------------------------------------------------------- 一覧の位置
  const saveSnapshot = (rowId: string | null) => {
    const token = `pi-list-${++snapshotSeq}`
    window.history.replaceState({ ...(window.history.state ?? {}), fdPiList: token }, "")
    snapshot = {
      scope,
      token,
      openedIdx: (historyMarks().fdPiIdx ?? 0) + 1,
      query: q,
      position: captureListPosition({ scrollElement: mainRef.current, root: root.current, rowId }),
      page: data.isCurrent && page && data.dataKey ? { data: page, key: data.dataKey, fetchedAt: data.fetchedAt, scope: dataScope } : null,
    }
  }
  useListPositionRestore({
    position: initial?.position ?? null,
    ready: data.isCurrent,
    scrollReady: data.data !== undefined && data.dataKey === restoreKey,
    targetKey: restoreKey,
    dataKey: data.dataKey,
    root,
    scrollElement: mainRef,
    fallbackFocus: () => searchRef.current,
  })

  // ---------------------------------------------------------------- 詳細の Sheet
  const [open, setOpen] = useState<{ scope: string; id: string } | null>(null)
  // 権限の確認中と閲覧の権限がない間は、詳細の Sheet を表示しない（保護された内容を描画しない）
  const viewing = viewAccess === "allowed"
  const openId = open && open.scope === scope && viewing ? open.id : null
  useEffect(() => {
    if (!viewing) setOpen(null)
  }, [viewing])
  const openRow = rows.find((r) => r.id === openId) ?? null
  const lastOpen = useRef<string | null>(null)
  if (openId) lastOpen.current = openId
  const openPage = (id: string) => {
    saveSnapshot(id)
    nav.navigate(piHref("customer", { ws: ws === "hq" ? null : ws, id, from: "list" }))
  }
  const openEdit = (id: string) => {
    saveSnapshot(id)
    nav.navigate(piHref("customer-edit", { ws: ws === "hq" ? null : ws, id, from: "list" }))
  }

  // ---------------------------------------------------------------- エクスポート
  const [exportOrigin, setExportOrigin] = useState<"table" | "selection-bar" | null>(null)
  const selectedIds = selection.mode === "ids" ? selection.selectedIds : []
  // 取得中だけの理由は一時的な理由（pending）。取得中でも、権限か接続でエクスポートできない場合は、その理由を示す（取得し終えても使えないため）
  const loadFailed = data.refreshFailed || data.status === "error"
  const exportPending = locked && exporting.allowed && !loadFailed
  const exportReason: PiReason | null = exportPending ? { text: i18nText("一覧を取得し終えるまで操作できません"), kind: "pending" } : reasonOf(exporting)
  // 取得の失敗は、利用者が再試行するまで続く。理由を見える行に示し（表の上の、失敗の知らせの下）、接続などの一時的な理由が重なっても外さない
  const exportFailed = loadFailed && exportReason?.kind !== "authorization"
  const exportBlocked = exportReason !== null || exportFailed
  // 操作できない理由は 1 か所に 1 回だけ置き、操作の部品から aria-describedby で参照する（同じ文を重ねない）
  const reasons = uniqueReasons(exportReason, reasonOf(edit))
  const reasonId = (r: string | null) => (r === null ? undefined : `pi-list-reason-${reasons.findIndex((x) => x.text === r)}`)
  const exportReasonId = exportReason ? reasonId(exportReason.text) : exportFailed ? "pi-export-load-failed" : undefined
  const { pressProps, pressReason } = useBlockedPress()
  const allSelectedExport = i18nText("検索結果全件の選択では、選んだ行のエクスポートはできません。表の上のエクスポートを使ってください")
  // 権限を失ったら、開いているエクスポートと確認を閉じる（古い権限で実行させない）
  useEffect(() => {
    if (!exporting.allowed) setExportOrigin(null)
    if (!edit.allowed && confirmOpen) {
      focusStopRef.current?.()
      submissionRef.current = "restoring"
      setConfirmOpen(false)
      restoreAfterAccessRef.current = viewAccess === "pending" ? scope : null
      keepFocus(() => viewAccess === "denied" ? pageTitleRef.current : searchRef.current)
    }
  }, [exporting.allowed, edit.allowed, confirmOpen])

  const columns = useMemo(
    () =>
      helper.columns([
        helper.display({
          id: "select",
          header: ({ table }) => <DataTablePageCheckbox table={table} label={locale === "en" ? "Select all rows on this page" : undefined} />,
          cell: ({ row }) => <DataTableRowCheckbox row={row} label={customerSelectionLabel(row.original, locale, i18nText)} />,
          size: 48,
          minSize: 48,
          enableSorting: false,
          enableHiding: false,
        }),
        helper.accessor("name", {
          header: ({ column }) => <DataTableColumnHeader column={column} title={i18nText("顧客")} />,
          meta: { label: i18nText("顧客") },
          cell: ({ row }) => <DataTableRowTrigger row={row}>{displayCustomerName(row.original, i18nText)}</DataTableRowTrigger>,
        }),
        helper.accessor((r) => i18nText(r.region), { id: "region", header: i18nText("地域"), meta: { label: i18nText("地域") }, enableSorting: false }),
        helper.accessor((r) => i18nText(planLabel(r.plan)), { id: "plan", header: i18nText("プラン"), meta: { label: i18nText("プラン") }, enableSorting: false }),
        helper.accessor((r) => i18nText(statusLabel[r.status]), { id: "status", header: i18nText("状態"), meta: { label: i18nText("状態") }, enableSorting: false }),
        helper.accessor("mrr", {
          header: ({ column }) => <DataTableColumnHeader column={column} title={i18nText("月額")} />,
          meta: { label: i18nText("月額"), align: "right", cellClassName: "tabular-nums whitespace-nowrap" },
          cell: ({ getValue }) => i18nText(yen(getValue())),
        }),
      ]),
    [i18nText, locale]
  )
  const table = useTable({
    ...dataTableDefaults,
    features: dataTableFeatures,
    columns,
    data: rows,
    getRowId: (r) => r.id,
    state: { sorting: q.sorting, pagination: q.pagination, rowSelection: selection.rowSelection },
    onSortingChange: browse.onSortingChange,
    onPaginationChange: browse.onPaginationChange,
    onRowSelectionChange: selection.onRowSelectionChange,
    manualFiltering: true,
    manualSorting: true,
    manualPagination: true,
    rowCount: total ?? undefined,
    autoResetPageIndex: false,
  })

  const sortItems = sortOptions
  return (
    <PageLayout width="full" data-testid="pi-customers">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle ref={pageTitleRef} tabIndex={-1}>{i18nText("顧客")}</PageHeaderTitle>
        </PageHeaderContent>
        {/* 取り込みは編集の権限が必要。権限がなければ入口を置かない（取り込みの画面も開けない） */}
        {canImport && (
          <PageHeaderActions>
            <a
              {...nav.linkProps(piHref("import", { ws: ws === "hq" ? null : ws }))}
              className="inline-flex min-h-control items-center rounded-xs text-ui font-medium underline underline-offset-4 outline-none focus-visible:focus-ring"
            >
              {i18nText("CSV から取り込む")}
            </a>
          </PageHeaderActions>
        )}
      </PageHeader>
      <ProtectedContent label={i18nText("顧客の一覧")}>
        <div ref={root} className="flex min-w-0 flex-col gap-4" {...pressProps}>
          <div className="flex flex-wrap items-center gap-3">
            <DataTableSearch
              ref={searchRef}
              className="sm:max-w-72"
              placeholder={i18nText("顧客の名前、メールアドレスで検索")}
              value={browse.searchInput}
              onValueChange={browse.setSearchInput}
              data-testid="customers-search"
            />
            {/* 狭い画面では、絞り込みと並び順を 2 列に並べる（縦に長くしない） */}
            <div className="grid w-full grid-cols-1 gap-3 min-[22.5rem]:grid-cols-2 sm:contents">
              <FilterSelect label={i18nText("状態")} value={q.filters.status} options={[{ value: "active", label: i18nText("契約中") }, { value: "paused", label: i18nText("停止中") }]} onChange={(v) => browse.setFilters({ status: v as ListFilters["status"] })} testId="filter-status" />
              <FilterSelect label={i18nText("地域")} value={q.filters.region} options={regions.map((r) => ({ value: r, label: i18nText(r) }))} onChange={(v) => browse.setFilters({ region: v })} testId="filter-region" />
              <Select
                // 閉じた状態の表示は、ほかの絞り込み（「状態：すべて」）と同じく、項目の名前を前に付ける（「並び順：登録順」）
                items={sortItems.map((i) => ({ value: i.value, label: locale === "en" ? `Sort: ${i18nText(i.label)}` : `並び順：${i.label}` }))}
                value={sortValue(q)}
                onValueChange={(v) => browse.onSortingChange(v === "none" ? [] : v === "name" ? [{ id: "name", desc: false }] : [{ id: "mrr", desc: v === "mrr-desc" }])}
              >
                <SelectTrigger aria-label={i18nText("並び順")} className="w-full sm:w-auto sm:min-w-40" data-testid="sort-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sortItems.map((i) => (
                    <SelectItem key={i.value} value={i.value}>
                      {i18nText(i.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            <Button
              variant="secondary"
              className="w-full sm:ml-auto sm:w-auto"
              disabled={exportBlocked}
              loading={exportPending}
              focusableWhenDisabled
              aria-describedby={exportReasonId}
              onClick={() => setExportOrigin("table")}
              data-testid="customers-export"
            >
              {i18nText("エクスポート")}
            </Button>
            </div>
          </div>
          <ActionReasons reasons={reasons} idOf={reasonId} testId="list-restrictions" />
          {pressReason}

          {summary && !isBulkFullySucceeded(summary) && (
            <div ref={resultRef} tabIndex={-1} className="outline-none" data-testid="bulk-result">
              <BulkResultAlert
                {...{ locale, formatMessage: i18nText }}
                summary={summary}
                getItemLabel={nameOf}
                retrying={running || checking}
                onRetryFailed={edit.allowed ? () => void action.retryFailed() : undefined}
                // 結果が不明な行があれば照会して反映する。なければ一覧を取得し直す（結果の矛盾の確認）
                onCheckLatest={summary.unknown.length > 0 ? () => void checkUnknown() : data.reload}
                onDismiss={() => {
                  action.dismiss()
                  setLookupNotice(null)
                  searchRef.current?.focus()
                }}
              />
            </div>
          )}
          <p role="status" className="text-ui empty:hidden" data-testid="bulk-checked">
            {i18nText(lookupNotice)}
          </p>

          <div className="flex min-h-12 items-center" data-testid="customers-bar">
            {selection.hasSelection ? (
              <DataTableSelectionBar
                {...{ labels: locale === "en" ? {
                  region: "Selected rows actions",
                  selectedCount: (count: number) => `${fmt(count)} customers selected`,
                  hiddenCount: (count: number) => ` (including ${fmt(count)} not shown)`,
                  allSelected: (matching: number | undefined, excluded: number) => matching === undefined
                    ? `All matching customers selected${excluded ? ` (${fmt(excluded)} excluded)` : ""}`
                    : `${fmt(Math.max(0, matching - excluded))} of ${fmt(matching)} matching customers selected`,
                  selectAll: (matching?: number) => matching === undefined ? "Select all matching customers" : `Select all ${fmt(matching)} matching customers`,
                  clearSelection: "Clear selection",
                } : undefined }}
                disabled={locked}
                disabledReason={i18nText("更新が終わるまで操作できません")}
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
                  <BulkRunStatus {...{ locale }} action={i18nText("停止")} count={bulkCount ?? (action.running?.target.kind === "ids" ? action.running.target.ids.length : null)} progress={action.progress} />
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={locked || selection.mode !== "ids" || exportBlocked}
                      focusableWhenDisabled
                      aria-describedby={exportBlocked ? exportReasonId : selection.mode !== "ids" ? "pi-all-selected-export" : undefined}
                      onClick={() => setExportOrigin("selection-bar")}
                      data-testid="customers-export-selected"
                    >
                      {i18nText("エクスポート")}
                    </Button>
                    {selection.mode !== "ids" && !exportBlocked && (
                      <span id="pi-all-selected-export" className="sr-only">
                        {i18nText(allSelectedExport)}
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={locked || !edit.allowed}
                      focusableWhenDisabled
                      aria-describedby={reasonId(edit.reason)}
                      onClick={() => {
                        focusStopRef.current?.()
                        restoreAfterAccessRef.current = null
                        acceptedBulkRef.current = null
                        submissionRef.current = "idle"
                        setConfirmOpen(true)
                      }}
                      data-testid="customers-pause-selected"
                    >
                      {i18nText("停止にする")}
                    </Button>
                  </>
                )}
              </DataTableSelectionBar>
            ) : (
              <p className="text-ui text-muted-foreground" aria-live="polite" data-testid="customers-count">
                {total === null ? "" : locale === "en" ? `${fmt(total)} ${total === 1 ? "customer" : "customers"}` : `${fmt(total)}件`}
              </p>
            )}
          </div>

          {data.refreshFailed && (
            <DataRegionError variant="warning" title={i18nText("最新の一覧を取得できませんでした")} description={i18nText("前回取得した時点の一覧を表示しています。再試行するまで、変更の操作はできません。")} onRetry={data.reload} retryLabel={i18nText("再試行")} />
          )}
          {exportFailed && (
            <BlockedReason id="pi-export-load-failed" kind={null} data-testid="export-load-failed">
              {i18nText("一覧を取得し直すまで、エクスポートできません")}
            </BlockedReason>
          )}
          <TableScrollArea>
            <DataTable
              {...{ announcementLabels: locale === "en" ? {
                loading: "Loading customers",
                refreshing: "Refreshing customers",
                sortCleared: "Sorting cleared",
                sorted: (column: string, direction: "asc" | "desc") => `Sorted by ${column}, ${direction === "asc" ? "ascending" : "descending"}`,
                resize: (column: string) => `${column} column width`,
              } : undefined }}
              table={table}
              status={data.status === "idle" ? "loading" : data.status}
              locked={locked}
              filtered={browse.isFiltered}
              caption={i18nText("顧客の一覧")}
              loadingRowCount={q.pagination.pageSize}
              onRowOpen={(row) => setOpen({ scope, id: row.id })}
              activeRowId={openId}
              noResults={<DataTableMessage title={i18nText("条件に一致する顧客はありません")} action={<Button variant="outline" size="sm" onClick={browse.clearAll}>{i18nText("条件をリセット")}</Button>} />}
              error={
                <DataTableMessage
                  status="error"
                  title={i18nText("顧客の一覧を取得できませんでした")}
                  description={i18nText("時間をおいて、もう一度お試しください。")}
                  action={
                    <Button variant="outline" size="sm" onClick={data.reload}>
                      {i18nText("再試行")}
                    </Button>
                  }
                />
              }
            />
          </TableScrollArea>
          <DataTablePagination
            table={table}
            pageSizeOptions={[10, 20]}
            disabled={locked}
            {...{ unit: locale === "en" ? " customers" : undefined, labels: locale === "en" ? {
              pageSize: "Rows per page",
              previous: "Previous page",
              next: "Next page",
              first: "First page",
              last: "Last page",
              page: (page: number) => `Page ${page}`,
              compactPage: (page: number, count: number) => `Page ${page} of ${count}`,
              range: (from: number, to: number, total?: number) => ({ text: `${from}–${to}${total === undefined ? "" : ` of ${fmt(total)}`} customers`, label: `${from} to ${to}${total === undefined ? "" : ` of ${fmt(total)}`} customers` }),
              shownCount: (count: number) => `${fmt(count)} customers shown`,
            } : undefined }}
          />
        </div>
      </ProtectedContent>

      <Sheet mode="view" open={openRow !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent
          data-testid="customer-sheet"
          closeLabel={i18nText("詳細を閉じる")}
          finalFocus={() => root.current?.querySelector<HTMLElement>(`[data-row-id="${lastOpen.current}"] [data-slot=data-table-row-trigger]`) ?? true}
        >
          <SheetHeader>
            <SheetTitle>{openRow ? displayCustomerName(openRow, i18nText) : ""}</SheetTitle>
            <SheetDescription>{openRow ? `${i18nText(openRow.region)} · ${i18nText(planLabel(openRow.plan))}` : ""}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            {openRow && (
              <Facts
                testId="sheet-facts"
                items={[
                  { label: i18nText("状態"), value: i18nText(statusLabel[openRow.status]) },
                  { label: i18nText("月額"), value: i18nText(yen(openRow.mrr)), testId: "sheet-mrr" },
                  { label: i18nText("メールアドレス"), value: openRow.email },
                  { label: i18nText("電話番号"), value: openRow.phone || i18nText("未登録") },
                ]}
              />
            )}
          </SheetBody>
          <SheetFooter>
            {openRow && (
              <>
                <Button variant="secondary" onClick={() => openPage(openRow.id)} data-testid="sheet-open-page">
                  {i18nText("詳細ページを開く")}
                </Button>
                {edit.allowed && (
                  <Button onClick={() => openEdit(openRow.id)} data-testid="sheet-edit">
                    {i18nText("編集")}
                  </Button>
                )}
              </>
            )}
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        onClickCapture={(event) => {
          if (!(event.target instanceof Element)) return
          if (event.target.closest('[data-slot="alert-dialog-cancel"]')) submissionRef.current = "idle"
          else if (event.target.closest('[data-slot="alert-dialog-action"]')) submissionRef.current = "pressed"
        }}
        onKeyDownCapture={(event) => {
          if (event.key === "Escape") submissionRef.current = "idle"
        }}
        cancelLabel={i18nText("キャンセル")}
        changedNotice={i18nText("表示している間に、対象か内容が変わりました。変更後の内容を確かめてください。")}
        {...{ unknownFallbackMessage: locale === "en" ? "The result could not be confirmed. Check the latest status before trying again." : undefined, changedAcknowledgeLabel: locale === "en" ? "I reviewed the updated details" : undefined, closeLabel: locale === "en" ? "Close" : undefined }}
        progress="external"
        title={bulkCount === null ? i18nText("検索条件に一致する顧客をすべて停止にしますか？") : locale === "en" ? `Pause ${fmt(bulkCount)} ${bulkCount === 1 ? "customer" : "customers"}?` : `${fmt(bulkCount)}件の顧客を停止にしますか？`}
        description={i18nText("停止にした顧客は、月額の売上に含めません。実行の時点で、サーバーが対象と権限を確かめます。")}
        confirmLabel={bulkCount === null ? i18nText("すべて停止にする") : locale === "en" ? `Pause ${fmt(bulkCount)} ${bulkCount === 1 ? "customer" : "customers"}` : `${fmt(bulkCount)}件を停止にする`}
        targetKey={bulkTarget ? keyOfTarget(bulkTarget) : undefined}
        operationKey={bulkTarget ? JSON.stringify(["pause", bulkTarget.kind === "ids" ? ["ids", bulkTarget.scope, [...bulkTarget.ids].sort()] : ["query", bulkTarget.scope, bulkTarget.queryKey, [...bulkTarget.excludedIds].sort()]]) : undefined}
        data-testid="pause-confirm"
        finalFocus={() => {
          if (submissionRef.current === "idle") return searchRef.current ?? pageTitleRef.current ?? true
          // 押下時点では共通ダイアログと製品の guard の両方がまだ実行を拒否し得る。
          if (submissionRef.current === "pressed" || submissionRef.current === "restoring") return false
          const status = root.current?.querySelector<HTMLElement>("[data-slot=bulk-run-status]")
          if (status) return status
          if (resultRef.current) {
            keepFocus(() => resultRef.current)
            return false
          }
          if (summary && isBulkFullySucceeded(summary)) {
            keepFocus(() => root.current?.querySelector<HTMLElement>("[data-slot=data-table-row-trigger]") ?? searchRef.current)
          }
          return false
        }}
        onConfirm={({ targetKey }) => {
          // 確かめた対象と、実行の時点の対象が一致し、操作を受け付けられる場合だけ実行する
          const target = selection.snapshot()
          if (keyOfTarget(target) !== targetKey || locked || running || !selection.hasSelection || !edit.allowed) {
            submissionRef.current = "restoring"
            restoreAfterAccessRef.current = viewAccess === "pending" ? scope : null
            keepFocus(() => viewAccess === "denied" ? pageTitleRef.current : searchRef.current)
            toast({ title: i18nText("停止にしていません"), description: i18nText("一覧の状態が変わりました。選択と一覧を確かめてから、もう一度実行してください。") })
            return
          }
          submissionRef.current = "accepted"
          acceptedBulkRef.current = { scope, succeeded: false }
          focusStopRef.current?.()
          restoreAfterAccessRef.current = null
          setLookupNotice(null)
          void action.start(i18nText("停止"), target, { kind: "pause" })
        }}
      >
        {/* 対象の名前は、閲覧の権限を確かめている間だけ示す（確認中は確認の Dialog 自体も閉じる） */}
        {viewing && bulkTarget?.kind === "ids" && (
          <ul className="flex flex-col gap-1 text-ui" data-testid="pause-targets">
            {bulkTarget.ids.slice(0, 3).map((id) => (
              <li key={id}>{nameOf(id)}</li>
            ))}
            {bulkTarget.ids.length > 3 && <li className="text-muted-foreground">{i18nText("ほか")} {fmt(bulkTarget.ids.length - 3)}{i18nText("件")}</li>}
          </ul>
        )}
      </ConfirmActionDialog>

      {exportOrigin && (
        <ExportDialog
          {...{ locale }}
          open
          onOpenChange={(o) => {
            if (o) return
            setExportOrigin(null)
          }}
          origin={exportOrigin}
          kind={i18nText("顧客")}
          columns={exportColumns.map((column) => ({ ...column, label: i18nText(column.label) }))}
          counts={{ selected: selectedIds.length, page: rows.length, results: total, all: matchingIds(ws, "", defaultListFilters).length }}
          targetOf={(s) => (s === "selected" ? JSON.stringify([...selectedIds].sort()) : s === "page" ? JSON.stringify(rows.map((r) => r.id)) : s === "results" ? JSON.stringify([q.search, q.filters]) : `all:${ws}`)}
          getRows={async (s) => {
            // 実行の時点の範囲で、サーバーに出力を求める（サーバーがエクスポートの権限を確かめる）。選択がなくなった場合に、検索結果へ広げない
            if (!exporting.allowed) throw new Error("forbidden")
            const target =
              s === "selected"
                ? { ids: selection.mode === "ids" ? selection.selectedIds : [] }
                : s === "page"
                  ? { ids: rows.map((r) => r.id) }
                  : s === "results"
                    ? { search: q.search, filters: q.filters }
                    : { search: "", filters: defaultListFilters }
            return (await exportCustomers(ws, target)).map(rowFor)
          }}
        />
      )}
    </PageLayout>
  )
}
