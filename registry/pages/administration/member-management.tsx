"use client"

import { PageLocaleBoundary, translatePageText, usePageLocale, usePageText } from "../authentication/page-locale"

import * as React from "react"
import { createColumnHelper, useTable } from "@tanstack/react-table"
import { ChevronDown, Ellipsis, UserRoundCog } from "lucide-react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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
  useDataTableStatus,
  type DataTableFeatures,
} from "@/components/ui/data-table"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldControl, FieldError, FieldItem, FieldLabel, FieldLabelRow, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { useIsMobile } from "@/hooks/use-mobile"
import { PressOrigin } from "@/lib/press-origin"
import { cn } from "@/lib/utils"
import { decideAccess, diffPermissions, presentAction, resolveContentAccess, type AccessResult, type RestrictionKind } from "@/patterns/access"
import { AccessState } from "@/patterns/access-state"
import { checkEmailFormat, type EmailCheck } from "@/patterns/auth-flow"
import { useBrowseData, useDelayedFlag } from "@/patterns/browse-data"
import { useBrowseQuery } from "@/patterns/browse-query"
import { BulkResultAlert, BulkRunStatus } from "@/patterns/bulk-actions"
import { BulkRequestError, isBulkFullySucceeded, useBulkAction, useBulkSelection, type BulkItemResult } from "@/patterns/bulk-selection"
import { ChangedNotice, ConfirmActionDialog, KeepFooter, useShownContent } from "@/patterns/confirm-action"
import { DataRefreshIndicator, DataRegionError, LoadingReveal } from "@/patterns/data-states"
import { useScopeGuard, type ScopeSnapshot } from "@/patterns/scope-guard"
import { FormSaveError, submitOnEnter, useFormState, type FormFields } from "@/patterns/form-state"
import { SaveBlockerNotice, focusFormControl } from "@/patterns/form-layout"
import { captureListPosition, RecheckReturn, useListPositionRestore, type ListPosition } from "@/patterns/list-detail"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { BlockedReason, MenuBlockedReason, useBlockedPress } from "@/patterns/blocked-press"
import { RestrictedAction } from "@/patterns/restricted-action"
import { TableScrollArea } from "@/patterns/table-scroll-area"
import { DiscardChangesAlert, useUnsavedChanges } from "@/patterns/unsaved-changes"

import {
  administrationRestrictionText,
  OperationStatus,
  PermissionChanges,
  ReauthenticateDialog,
  permissionLabelOf,
  useAdminOperations,
  type AdminCheckResult,
  type AdminOperations,
  type AdminResult,
  type PermissionCatalog,
  type ReauthenticateHandler,
} from "./administration-parts"

// Flow Design Pages / Administration：Member Management（組織のメンバーと招待の管理）。
// 定義と判断基準：docs/web/pages/member-management.md
//
// - 管理対象の組織を見出しの下に示す。組織を切り替えると、一覧、選択、確認、結果、Toast を前の組織から持ち越さない（scopeKey）。
// - 閲覧（メンバーの一覧を見る）と管理（招待、ロールの変更、利用の停止、組織からの除外）の権限を分ける。
//   最新の権限を確認している間は、一覧を表示しない（保護された情報）。操作は、実行の直前に最新の権限で判断する。
// - 組織からの除外は、アカウントの削除ではない。招待の取り消しと、参加済みのメンバーの除外は別の操作である。
// - 自分の権限の昇格、自分のロールの変更、最後の所有者の喪失、ほかの組織のメンバーへの操作は、製品のバックエンドが拒否する。
//   この Page の表示の制限は、その代わりにならない。
// - 招待のメールの送信、冪等性（要求の ID）、結果の照会、監査の記録、通知は、製品の責務である。

// ---------------------------------------------------------------- 型（製品が渡すデータ）

export type MemberStatus = "active" | "deactivated" | "invited" | "expired"
export type MemberSortKey = "name" | "role" | "status" | "joinedAt"

/** 一覧の 1 行。roleKind はロール一覧を取得できない場合の表示用分類で、省略時は名前を原文で示す。 */
export type MemberItem<R extends string = string> =
  | { kind: "member"; id: string; name: string; email: string; roleId: R; roleName: string; roleKind?: "system" | "custom"; status: "active" | "deactivated"; joinedAt: number; isSelf: boolean; version: number }
  | { kind: "invitation"; id: string; email: string; roleId: R; roleName: string; roleKind?: "system" | "custom"; status: "invited" | "expired"; invitedAt: number; expiresAt: number; invitedByName: string; version: number }

/** 一覧の取得の条件。検索語は、氏名とメールアドレスに一致しうる（製品は URL に入れない） */
export type MemberQuery<R extends string = string> = {
  search: string
  roleIds: R[]
  statuses: MemberStatus[]
  sort: { key: MemberSortKey; desc: boolean } | null
  page: { index: number; size: number }
}
export type MemberPage<R extends string = string> = { rows: MemberItem<R>[]; total: number; pageIndex: number }

/** 選べるロール（製品のデータ）。kind は表示用分類、permissions は変更の影響の表示に使う。 */
export type MemberRoleOption<P extends string = string, R extends string = string> = { id: R; name: string; description: string; kind?: "system" | "custom"; isOwner: boolean; permissions: readonly P[] }

/**
 * メンバーの変更の影響。isLastOwner：組織の最後の所有者か（ロールの変更、利用の停止、除外を止める）。
 * ownership：このメンバーが担当している記録（製品のデータ。例：担当の顧客）。label は記録の名前、count は操作する人が閲覧できる件数
 * （確認できない場合は null）、onRemove は組織から除外したときの扱い（製品の業務ルールの文）。担当の概念がない製品は null
 */
export type MemberImpact = { isLastOwner: boolean; ownership: { label: string; count: number | null; onRemove: string } | null }

/** ロールを付与できるか（製品の規則：所有者のロール、自分にない権限を含むロールなど）。最終の判断はバックエンドが行う */
export type RoleAssignability = { allowed: true } | { allowed: false; reason: string }

export type MemberActions<R extends string = string> = {
  invite: (input: { email: string; roleId: R }) => Promise<AdminResult<unknown>>
  changeRole: (input: { memberId: string; roleId: R; expectedVersion: number }) => Promise<AdminResult<unknown>>
  /** 一括のロールの変更。対象ごとの結果を返す。要求の全体が失敗した場合は BulkRequestError を投げる（Bulk Actions の契約） */
  bulkChangeRole?: (input: { memberIds: string[]; roleId: R }, context: { signal: AbortSignal }) => Promise<BulkItemResult[]>
  /**
   * 結果が不明の一括の変更を、製品が照会する（要求の ID で）。確かめられた人の結果だけを返す（返さない人は不明のまま）。
   * 省略すると、「状態を確認」は一覧を取得し直すだけになる
   */
  checkBulkChangeRole?: (input: { memberIds: string[]; roleId: R }) => Promise<{ id: string; outcome: "succeeded" | "failed"; message?: string; retryable?: boolean }[]>
  deactivate: (input: { memberId: string; expectedVersion: number }) => Promise<AdminResult<unknown>>
  reactivate: (input: { memberId: string; expectedVersion: number }) => Promise<AdminResult<unknown>>
  /** 組織からの除外（アカウントは削除しない） */
  remove: (input: { memberId: string; expectedVersion: number }) => Promise<AdminResult<unknown>>
  revokeInvitation: (input: { invitationId: string; expectedVersion: number }) => Promise<AdminResult<unknown>>
  resendInvitation: (input: { invitationId: string; expectedVersion: number }) => Promise<AdminResult<unknown>>
}

export type MemberManagementProps<P extends string = string, F extends string = string, R extends string = string> = {
  locale?: "ja" | "en"
  /** 管理対象の組織の名前（見出しの下に示す） */
  organizationName: string
  /** useAccess の結果（利用者と組織のスコープの権限） */
  access: AccessResult<P, F>
  /** 閲覧と管理に必要な権限（製品の権限の ID） */
  permissions: { view: P; manage: P }
  /** 画面のスコープ（利用者と組織）。認可の版を含めない */
  scopeKey: string
  /** 取得したデータのスコープ（利用者、組織、認可の版） */
  dataScopeKey: string
  /** 日付の表示に使うタイムゾーン（組織のタイムゾーン） */
  timeZone: string
  catalog: PermissionCatalog<P>
  /**
   * 組織のロール（付与できないロールを含めて、すべて渡す。付与できるかは canAssign で示す）。所有者のロール（isOwner）は、
   * 一括の操作の対象から所有者を除く判断にも使う。ready でない間は、ロールの絞り込みと変更を示さない
   */
  roles: { status: "loading" | "ready" | "unavailable" | "error"; items: readonly MemberRoleOption<P, R>[] }
  fetchMembers: (query: MemberQuery<R>, context: { signal: AbortSignal }) => Promise<MemberPage<R>>
  fetchImpact: (memberId: string, context: { signal: AbortSignal }) => Promise<MemberImpact>
  actions: MemberActions<R>
  /** ロールを付与できるか（製品の規則）。省略すると、すべて付与できるものとして示す（バックエンドが判断する） */
  canAssign?: (role: MemberRoleOption<P, R>) => RoleAssignability
  onReauthenticate: ReauthenticateHandler
  reauthenticateHint?: React.ReactNode
  /** 招待の Dialog に示す補足（招待のリンクの期限、模擬の招待であることなど。製品の値は Page に固定しない） */
  invitationNotice?: React.ReactNode
  /** 変わったら、同じ条件で取得し直す（ほかの人の変更の知らせ） */
  refreshToken?: string | number
  /** 最初の条件（URL と、戻ったときの記録から） */
  initialQuery?: Partial<MemberQuery<R>>
  /** 条件が変わった（製品が URL と記録に反映する） */
  onQueryChange?: (query: MemberQuery<R>) => void
  /** 簡易の詳細を開いている行（製品が URL の条件と同期する） */
  openId: string | null
  onOpenChange: (id: string | null) => void
  /** ロールの詳細を開く（Role Management）。離れる前の一覧の位置を渡す */
  onOpenRole?: (roleId: R, position: ListPosition) => void
  /** 戻ったときに復元する一覧の位置（戻る・進むで来た場合だけ） */
  initialPosition?: ListPosition | null
  /** 変更の操作を止める状態（接続、障害）。権限の判断と同じ順序で理由を示す */
  availability?: { connectivity?: "online" | "offline" | "unconfirmed"; service?: "available" | "unavailable" }
  /** 縦のスクロールの領域（App Shell の main）。省略すると document */
  scrollElement?: React.RefObject<HTMLElement | null>
  pageSizeOptions?: readonly number[]
  idPrefix?: string
}

const statusLabels: Record<MemberStatus, string> = { active: "有効", deactivated: "利用停止", invited: "招待中", expired: "期限切れ" }
const statusVariant: Record<MemberStatus, "success" | "neutral" | "info" | "warning"> = { active: "success", deactivated: "neutral", invited: "info", expired: "warning" }
const memberStatuses = Object.keys(statusLabels) as MemberStatus[]
const englishCount = new Intl.NumberFormat("en-US")
const englishTableAnnouncements = {
  loading: "Loading members",
  refreshing: "Refreshing members",
  sortCleared: "Sorting cleared",
  sorted: (column: string, direction: "asc" | "desc") => `Sorted ${column} ${direction === "asc" ? "ascending" : "descending"}`,
  resize: (column: string) => `Resize ${column} column`,
}
const englishSelectionLabels = {
  region: "Selected member actions",
  selectedCount: (count: number) => `${englishCount.format(count)} selected`,
  hiddenCount: (count: number) => ` (including ${englishCount.format(count)} not shown)`,
  allSelected: (matchingCount: number | undefined, excludedCount: number) =>
    matchingCount === undefined
      ? `All matching members selected${excludedCount > 0 ? ` except ${englishCount.format(excludedCount)}` : ""}`
      : `${englishCount.format(matchingCount - excludedCount)} of ${englishCount.format(matchingCount)} matching members selected`,
  selectAll: (matchingCount?: number) => matchingCount === undefined ? "Select all matching members" : `Select all ${englishCount.format(matchingCount)} matching members`,
  clearSelection: "Clear selection",
}
const englishPaginationLabels = {
  pageSize: "Members per page",
  previous: "Previous",
  next: "Next",
  first: "First page",
  last: "Last page",
  page: (page: number) => `Page ${englishCount.format(page)}`,
  compactPage: (page: number, pageCount: number) => `Page ${englishCount.format(page)} of ${englishCount.format(pageCount)}`,
  range: (from: number, to: number, totalCount?: number) => {
    const text = totalCount === undefined ? `${englishCount.format(from)}–${englishCount.format(to)} members` : `${englishCount.format(from)}–${englishCount.format(to)} of ${englishCount.format(totalCount)} members`
    return { text, label: totalCount === 0 ? "No members" : totalCount === undefined ? `Members ${englishCount.format(from)} to ${englishCount.format(to)}` : `Members ${englishCount.format(from)} to ${englishCount.format(to)} of ${englishCount.format(totalCount)}` }
  },
  shownCount: (count: number) => `${englishCount.format(count)} members shown`,
}
const nameOf = (m: MemberItem) => (m.kind === "member" ? m.name : m.email)

type Filters<R extends string> = { roleIds: R[]; statuses: MemberStatus[] }
type Confirm = { kind: "deactivate" | "reactivate" | "remove" | "revoke"; item: MemberItem }

/** 影響が届くのを待っている確認。source は、押した場所（行のメニューか、簡易の詳細） */
type WaitingDialog = { kind: "role" | "remove"; id: string; source: "menu" | "sheet" }

/** 開いている Dialog、Sheet、Popover（製品のものを含む） */
const openDialogs = () => [...document.querySelectorAll<HTMLElement>("[role=dialog][data-open],[role=alertdialog][data-open]")]

type RowHandlers = {
  open: (id: string) => void
  /** 行のメニューを開いた（影響を先に取得する）、閉じた */
  menu: (item: MemberItem, open: boolean) => void
  changeRole: (item: Extract<MemberItem, { kind: "member" }>, source: WaitingDialog["source"]) => void
  remove: (item: Extract<MemberItem, { kind: "member" }>, source: WaitingDialog["source"]) => void
  confirm: (confirm: Confirm) => void
  resend: (item: Extract<MemberItem, { kind: "invitation" }>) => void
}
const RowContext = React.createContext<{ handlers: RowHandlers; canEdit: boolean; blocked: string | null; waitingId: string | null; idPrefix: string } | null>(null)

const helper = createColumnHelper<DataTableFeatures, MemberItem>()

export function MemberManagement<P extends string, F extends string, R extends string>(props: MemberManagementProps<P, F, R>) {
  return <PageLocaleBoundary locale={props.locale}><MemberManagementContent {...props} /></PageLocaleBoundary>
}

function MemberManagementContent<P extends string, F extends string, R extends string>(props: MemberManagementProps<P, F, R>) {
  const t = usePageText()
  const locale = usePageLocale()
  const { organizationName, access, permissions, idPrefix = "members" } = props
  const view = resolveContentAccess(access, { view: [props.permissions.view], edit: [props.permissions.manage] })
  // 画面の構造（操作の列、選択の列）は、確認中も前の権限で決める（表示を揺らさない。操作は decideAccess が止める）
  const structure = resolveContentAccess(access, { view: [props.permissions.view], edit: [props.permissions.manage], sensitivity: "public-structure" })
  const operations = useAdminOperations(props.scopeKey)
  const inviteDecision = decideAccess(access, {
    permissions: [permissions.manage],
    connectivity: props.availability?.connectivity,
    service: props.availability?.service,
    pending: operations.blockedReason !== null,
  })
  const invitePresentation = presentAction(inviteDecision, { relevance: "admin" })
  const inviteReason = inviteDecision.allowed ? undefined : inviteDecision.reason.kind === "pending" && operations.blockedReason
    ? t(operations.blockedReason)
    : administrationRestrictionText(inviteDecision.reason, locale, { permission: permissionLabelOf(props.catalog) })
  // Dialog と確認の状態は、開いたときのスコープと世代（capture）と組で持つ。A → B → A で、最初の A の状態を戻さない
  const [inviteState, setInviteState] = React.useState<ScopeSnapshot | null>(null)
  const inviteOpen = inviteState !== null && operations.isCurrent(inviteState)
  const pageRef = React.useRef<HTMLDivElement>(null)
  const setInviteOpen = (open: boolean) => setInviteState(open ? operations.capture() : null)

  return (
    <PageLayout ref={pageRef} width="wide" data-testid={idPrefix} data-scope={props.scopeKey}>
      {/* 最初の確認の失敗。確認した後の再確認は、一覧の読み込みも見て MemberList が扱う */}
      <RecheckReturn unverified={view.mode === "pending" && view.status === "error"} hidden={view.mode === "pending"} conditions="" root={pageRef} />
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{t(props.locale === "en" ? "Members" : "メンバー")}</PageHeaderTitle>
          {/* 見出し（メンバー）に、対象の組織の名前だけを添える（一覧の内容は、見出しと表で分かる） */}
          <PageHeaderDescription data-testid={`${idPrefix}-organization`}>{t(organizationName)}</PageHeaderDescription>
        </PageHeaderContent>
        {t(invitePresentation.mode !== "hidden" && view.mode !== "hidden" && (
          <PageHeaderActions>
            <RestrictedAction
              className="items-end"
              presentation={invitePresentation}
              reason={t(invitePresentation.mode === "disabled" ? inviteReason : undefined)}
            >
              {t((control) => (
                // 最初のロールの一覧が届くまでは処理中とする（開いた後に一覧が届いて、Dialog の中の操作が動くことを防ぐ）。
                // 取得に失敗した場合と、ロールを表示できない場合は待たずに開き、Dialog の中で示す
                <Button {...control} loading={invitePresentation.mode === "enabled" && props.roles.status === "loading" && props.roles.items.length === 0} onClick={() => setInviteOpen(true)} data-testid={`${idPrefix}-invite`}>{t("メンバーを招待")}</Button>
              ))}
            </RestrictedAction>
          </PageHeaderActions>
        ))}
      </PageHeader>
      {t(view.mode === "hidden" ? (
        <AccessState kind="forbidden" headingLevel={2} title={t("このページを表示する権限がありません")} description={t("メンバーの一覧を表示する権限がありません。必要な場合は、組織の管理者に依頼してください。")} data-testid={`${idPrefix}-forbidden`} />
      ) : view.mode === "pending" && (view.status === "loading" || view.status === "error") ? (
        view.status === "error" ? (
          <DataRegionError title={t("権限を確認できませんでした")} description={t("確認できるまで、メンバーの一覧を表示しません。")} onRetry={access.reload} retryLabel={t("権限を再確認")} data-testid={`${idPrefix}-access-error`} />
        ) : (
          <p className="text-ui text-muted-foreground" aria-busy="true" data-testid={`${idPrefix}-access-pending`}>{t("権限を確認しています")}</p>
        )
      ) : (
        <>
          {/* 最新の権限を確認している間は、保護された情報（一覧、詳細）を表示しない。画面の状態（入力中の招待、選択、確認）は保つ */}
          {t(view.mode === "pending" &&
            (view.status === "stale" ? (
              <DataRegionError title={t("最新の権限を確認できませんでした")} description={t("確認できるまで、メンバーの一覧を表示しません。")} onRetry={access.reload} retryLabel={t("権限を再確認")} data-testid={`${idPrefix}-access-error`} />
            ) : (
              <p className="text-ui text-muted-foreground" aria-busy="true" data-testid={`${idPrefix}-access-pending`}>{t("最新の権限を確認しています")}</p>
            )))}
          <MemberList {...props} pageRef={pageRef} operations={operations} canEdit={structure.mode === "edit"} concealed={view.mode === "pending"} inviteOpen={inviteOpen} onInviteOpenChange={setInviteOpen} idPrefix={idPrefix} />
        </>
      ))}
    </PageLayout>
  )
}

function MemberList<P extends string, F extends string, R extends string>({
  access,
  permissions,
  scopeKey,
  dataScopeKey,
  timeZone,
  locale = "ja",
  catalog,
  roles,
  fetchMembers,
  fetchImpact,
  actions,
  canAssign,
  onReauthenticate,
  reauthenticateHint,
  invitationNotice,
  refreshToken,
  initialQuery,
  onQueryChange,
  openId,
  onOpenChange,
  onOpenRole,
  initialPosition = null,
  availability,
  scrollElement,
  pageSizeOptions = [25, 50, 100],
  operations,
  canEdit,
  concealed,
  inviteOpen,
  onInviteOpenChange,
  idPrefix,
  pageRef,
}: MemberManagementProps<P, F, R> & {
  pageRef: React.RefObject<HTMLDivElement | null>
  operations: AdminOperations
  canEdit: boolean
  concealed: boolean
  inviteOpen: boolean
  onInviteOpenChange: (open: boolean) => void
  idPrefix: string
}) {
  const t = usePageText()
  const mobile = useIsMobile()
  const root = React.useRef<HTMLDivElement>(null)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const resultRef = React.useRef<HTMLDivElement>(null)
  const docScroll = React.useRef<HTMLElement | null>(typeof document === "undefined" ? null : (document.scrollingElement as HTMLElement | null))
  const scroller = scrollElement ?? docScroll
  const dates = React.useMemo(() => new Intl.DateTimeFormat(locale === "en" ? "en-US" : "ja-JP", { timeZone, year: "numeric", month: "numeric", day: "numeric" }), [timeZone, locale])
  const formatDay = (ms: number) => dates.format(new Date(ms))

  // ---------------------------------------------------------------- 条件
  const defaultSize = initialQuery?.page?.size ?? pageSizeOptions[0]
  const browse = useBrowseQuery<Filters<R>>({
    defaultFilters: { roleIds: [], statuses: [] },
    initialQuery: {
      search: initialQuery?.search ?? "",
      filters: { roleIds: initialQuery?.roleIds ?? [], statuses: initialQuery?.statuses ?? [] },
      sorting: initialQuery?.sort ? [{ id: initialQuery.sort.key, desc: initialQuery.sort.desc }] : [],
      pagination: { pageIndex: initialQuery?.page?.index ?? 0, pageSize: defaultSize },
    },
    debounceMs: 300,
    defaultPageSize: defaultSize,
  })
  const q = browse.query
  const memberQuery = React.useMemo<MemberQuery<R>>(
    () => ({
      search: q.search,
      roleIds: q.filters.roleIds,
      statuses: q.filters.statuses,
      sort: q.sorting[0] ? { key: q.sorting[0].id as MemberSortKey, desc: q.sorting[0].desc } : null,
      page: { index: q.pagination.pageIndex, size: q.pagination.pageSize },
    }),
    [q]
  )
  const queryCallback = React.useRef(onQueryChange)
  React.useLayoutEffect(() => {
    queryCallback.current = onQueryChange
  })
  React.useEffect(() => queryCallback.current?.(memberQuery), [memberQuery])

  // ---------------------------------------------------------------- 取得
  const members = useBrowseData<MemberQuery<R>, MemberPage<R>>({
    query: memberQuery,
    queryKey: JSON.stringify([memberQuery, refreshToken ?? 0]),
    scopeKey: dataScopeKey,
    fetcher: (query, { signal }) => fetchMembers(query, { signal }),
    // 権限を失った（403）場合などに、前の一覧を表示し続けない
    discardOnError: () => true,
  })
  const page = members.data
  const rows = React.useMemo(() => page?.rows ?? [], [page])
  const total = members.isCurrent ? (page?.total ?? null) : null
  // 表示中の一覧と現在の条件が、ページのほかは同じ場合の件数。取得の間もページの番号と「次へ」を残す（押したボタンのフォーカスを失わない）
  const pageOnlyTotal = React.useMemo(() => {
    if (members.status !== "refreshing" || !members.dataKey || !page) return undefined
    const [shown] = JSON.parse(members.dataKey) as [MemberQuery<R>, unknown]
    return JSON.stringify({ ...shown, page: null }) === JSON.stringify({ ...memberQuery, page: null }) ? page.total : undefined
  }, [members.status, members.dataKey, page, memberQuery])
  const locked = !members.canOperate
  const showLoading = useDelayedFlag(members.status === "loading" || members.status === "refreshing")
  // 要求したページが最後のページより後だった場合、サーバーは最後のページを返す。表示中のページ番号を合わせる
  React.useEffect(() => {
    if (members.isCurrent && page && page.pageIndex !== q.pagination.pageIndex) browse.onPaginationChange((p) => ({ ...p, pageIndex: page.pageIndex }))
  }, [members.isCurrent, page]) // eslint-disable-line react-hooks/exhaustive-deps

  // 行の名前（結果の表示）。表示した行から覚えておく
  const names = React.useRef(new Map<string, string>())
  React.useLayoutEffect(() => {
    for (const r of rows) names.current.set(r.id, nameOf(r))
  }, [rows])
  // 表示中の行の名前は、行から読む（覚えた名前は描画の後に更新するため、変わった名前が次の描画まで現れない）
  const labelOf = (id: string) => {
    const shown = rows.find((r) => r.id === id)
    return shown ? nameOf(shown) : (names.current.get(id) ?? id)
  }

  // ---------------------------------------------------------------- 権限と、変更の操作の可否
  const requirement = { permissions: [permissions.manage], connectivity: availability?.connectivity, service: availability?.service }
  const manage = decideAccess(access, { ...requirement, pending: operations.blockedReason !== null })
  const manageReason = !manage.allowed ? (operations.blockedReason && manage.reason.kind === "pending"
    ? t(operations.blockedReason)
    : administrationRestrictionText(manage.reason, locale, { permission: permissionLabelOf(catalog) })) : null
  // 止めた理由と、その種類。一時的な理由（接続、機能の停止、結果の確認の前、権限の確認中）は見える行にせず、続く理由（確認の間に
  // 権限がなくなった場合など）は見える文にする。どちらにするかは、種類から blocked-press.tsx の BlockedReason と ConfirmActionDialog が決める
  const manageKind = manage.allowed ? null : manage.reason.kind
  // 権限の確認の間に、隠した内容の場所に示す文。確認に失敗した場合は、失敗を示す（確認中のまま残さない）
  const concealNotice = t(access.status === "stale" ? "最新の権限を確認できませんでした" : "最新の権限を確認しています")
  const { pressProps, pressReason } = useBlockedPress()
  const bulkReasonId = `${idPrefix}-bulk-reason`
  /** 実行の直前に、最新の認可で判断し直す。許可されない場合は、理由を示して送らない */
  const allowedNow = (target: string | null = null) => {
    const d = decideAccess(access.latest(), requirement)
    if (!d.allowed) operations.announce("alert", `${administrationRestrictionText(d.reason, locale, { permission: permissionLabelOf(catalog) })}${locale === "en" ? "." : "。"}`, target)
    return d.allowed && operations.blockedReason === null
  }
  const assignable = (role: MemberRoleOption<P, R>): RoleAssignability => canAssign?.(role) ?? { allowed: true }
  const rolesReady = roles.status === "ready"
  // The role list can require a separate permission. A member row's classification
  // remains usable when that list is loading, failed, or unavailable.
  const roleOptions = React.useMemo(() => roles.items.map((role) => role.kind === "system"
    ? { ...role, name: translatePageText(locale, role.name), description: translatePageText(locale, role.description) }
    : role), [roles.items, locale])
  const roleNameOf = React.useCallback((item: MemberItem) => {
    const option = rolesReady ? roleOptions.find((role) => role.id === item.roleId) : undefined
    const name = option?.name ?? item.roleName
    return (option?.kind ?? item.roleKind) === "system" ? translatePageText(locale, name) : name
  }, [rolesReady, roleOptions, locale])

  // ---------------------------------------------------------------- 一括の選択と操作（ロールの変更だけ）
  const bulkEnabled = canEdit && !!actions.bulkChangeRole && rolesReady
  // 一括の選択の列（bulkEnabled）は、ロールの一覧が届いてから置く。最初の取得でロールの一覧がまだない間は、メンバーの一覧が届いていても
  // 表を読み込み中として示す（列が後から加わり、行と列の見出しと、表の下のページ送りが動くことを避ける）。
  // ロールの一覧の取得に失敗した場合と、権限で取得しない場合（unavailable）は待たない
  const waitingForRoles = canEdit && !!actions.bulkChangeRole && roles.status === "loading" && roles.items.length === 0 && members.status !== "error"
  const tableStatus = members.status === "idle" || waitingForRoles ? "loading" : members.status
  // 一括の操作の対象：自分と、所有者のロールのメンバーを除く。所有者のロールの付与と解除は重要な操作で、再認証が必要な場合がある
  // （一括の操作には再認証の経路を置かない）。所有者が関わる変更は、1 人ずつのロールの変更（再認証の Dialog がある）で行う
  const ownerRoleIds = new Set(roles.items.filter((r) => r.isOwner).map((r) => r.id as string))
  const bulkSelectable = (r: MemberItem) => r.kind === "member" && !r.isSelf && !ownerRoleIds.has(r.roleId)
  const selectableIds = rows.filter(bulkSelectable).map((r) => r.id)
  const selectionKey = JSON.stringify([q.search, q.filters])
  const selection = useBulkSelection({ queryKey: selectionKey, query: memberQuery, scopeKey, visibleIds: bulkEnabled ? selectableIds : [], total })
  // 選んだ後に所有者になった人（一覧の取得し直しで分かった人）は、選択から外す
  const ownerIds = rows.filter((r) => r.kind === "member" && ownerRoleIds.has(r.roleId)).map((r) => r.id)
  const selectedOwners = ownerIds.filter((id) => selection.selectedIds.includes(id))
  React.useEffect(() => {
    if (selectedOwners.length === 0) return
    const drop = new Set(selectedOwners)
    selection.onRowSelectionChange((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !drop.has(id))))
  }, [selectedOwners.join(",")]) // eslint-disable-line react-hooks/exhaustive-deps
  // 一覧で所有者と分かった人（commit の時点で更新する。一括の実行と再試行の直前に読む）。一覧の取得に失敗して行がなくなっても
  // 忘れない（表示した行で、所有者でないと分かった人だけを外す）。スコープが変わると、この画面は作り直される
  const knownOwners = React.useRef(new Set<string>())
  React.useLayoutEffect(() => {
    // ロールの一覧を取得し直している間（所有者のロールが分からない間）は、記録を変えない
    if (!rolesReady) return
    for (const r of rows) {
      if (r.kind !== "member") continue
      if (ownerRoleIds.has(r.roleId)) knownOwners.current.add(r.id)
      else knownOwners.current.delete(r.id)
    }
  })
  // 一括の実行で実際に送った人（対象の ID の並びごと）。結果が不明の照会は、送った人で行う
  const sentIds = React.useRef(new Map<string, string[]>())
  const action = useBulkAction<MemberQuery<R>, { roleId: R; roleName: string }>({
    scopeKey,
    run: async (target, context) => {
      if (target.kind !== "ids" || !actions.bulkChangeRole) return []
      // 実行の直前（最初の実行と、失敗した人の再試行の両方）に、所有者と分かっている人を送らない。所有者が関わる変更は 1 人ずつ行う
      const owners = target.ids.filter((id) => knownOwners.current.has(id))
      const send = target.ids.filter((id) => !knownOwners.current.has(id))
      const skipped: BulkItemResult[] = owners.map((id) => ({ id, outcome: "failed", message: t("所有者は、一括では変更しません。1 人ずつ変更してください"), retryable: false }))
      if (send.length === 0) return skipped
      sentIds.current.set(JSON.stringify(target.ids), send)
      try {
        return [...skipped, ...(await actions.bulkChangeRole({ memberIds: send, roleId: context.payload.roleId }, { signal: context.signal }))]
      } catch (error) {
        // 要求の全体の失敗と結果不明は、送った人にだけ当てはめる（送らなかった所有者の結果は変えない）
        const outcome = error instanceof BulkRequestError && error.outcome === "failed" ? "failed" : "unknown"
        const message = error instanceof Error ? error.message : t("応答を受け取れませんでした")
        return [...skipped, ...send.map((id): BulkItemResult => ({ id, outcome, message }))]
      }
    },
    onSettled: (summary) => {
      selection.settle(summary)
      members.reload()
      if (isBulkFullySucceeded(summary)) operations.notify(locale === "en" ? `Changed the roles of ${summary.succeeded.length} people to ${summary.payload.roleName}.` : `${summary.succeeded.length}人のロールを${summary.payload.roleName}に変更しました`)
      else requestAnimationFrame(() => resultRef.current?.focus())
    },
  })
  const running = action.running !== null
  /**
   * 一括の変更の結果が不明な人を、製品の照会（要求の ID）で確かめる。確かめられなかった人は、不明のまま残す。
   * 照会を始めたときのスコープが変わったら反映しない（resolveUnknown の from）。照会の間は、重ねて照会しない
   */
  const [checkingBulk, setCheckingBulk] = React.useState(false)
  const checkBulk = async () => {
    const summary = action.summary
    if (checkingBulk) return
    if (!summary || summary.unknown.length === 0 || !actions.checkBulkChangeRole) {
      members.reload()
      return
    }
    const from = action.capture()
    // 押した時点のフォーカス（照会の間に、利用者が別の場所へ移した場合は奪わない）
    const startFocus = document.activeElement
    setCheckingBulk(true)
    try {
      const fixed = summary.target.kind === "ids" ? summary.target.ids : summary.unknown.map((i) => i.id)
      // 照会は、実際に送った人で行う（送らなかった所有者を含めない）
      const target = sentIds.current.get(JSON.stringify(fixed)) ?? fixed
      const results = await actions.checkBulkChangeRole({ memberIds: target, roleId: summary.payload.roleId })
      const unknownIds = new Set(summary.unknown.map((i) => i.id))
      const resolved = results.filter((r) => unknownIds.has(r.id))
      const moved = action.resolveUnknown(resolved, { from })
      // すべて完了した場合は、結果の表示が閉じる。完了を知らせ、なくなったボタンの代わりに検索欄へフォーカスを移す
      // 判定は、結果の表示を閉じる条件（isBulkFullySucceeded：失敗がなく、結果の照合が完全で、要求の全体の失敗がない）と同じにする
      // moved は、不明だった行のうち解けた行の数（応答に同じ ID が重なっても数えない）。結果は、resolveUnknown と同じく同じ ID の後の結果で判定する
      const allResolved = moved > 0 && moved === summary.unknown.length
      const allDone =
        allResolved && summary.failed.length === 0 && summary.integrity.complete && summary.requestError === null && [...new Map(resolved.map((r) => [r.id, r])).values()].every((r) => r.outcome === "succeeded")
      // 「状態を確認」は、不明がなくても、結果の照合が不完全な場合と、要求の全体の結果が不明な場合に残る（BulkResultAlert と同じ条件）
      const checkRemains = (summary.integrity.reconciled && !summary.integrity.complete) || summary.requestError?.outcome === "unknown"
      if (allDone) {
        const count = summary.target.kind === "ids" ? summary.target.ids.length : resolved.length
        operations.notify(locale === "en" ? `Changed the roles of ${count} people to ${summary.payload.roleName}.` : `${count}人のロールを${summary.payload.roleName}に変更しました`)
        focusAfter(() => searchRef.current, undefined, startFocus)
      } else if (allResolved && !checkRemains) {
        // 不明がすべて解けて「状態を確認」がなくなった（失敗が残る）：結果の表示へフォーカスを移す
        focusAfter(() => resultRef.current, undefined, startFocus)
      }
    } catch {
      // 照会できなかった：不明のまま残し、知らせる
      operations.announce("alert", t("一括の変更の状態を確認できませんでした。時間をおいて、もう一度確認してください。"))
    } finally {
      setCheckingBulk(false)
    }
    members.reload()
  }
  const [bulkRole, setBulkRole] = React.useState<{ snapshot: ScopeSnapshot; role: MemberRoleOption<P, R> } | null>(null)
  // 変更後のロールは、開いた時点の写しではなく、いまの一覧から読む（一覧にない間だけ写しを使う）。名前と権限は、開いている間に変わることがある
  const bulkPending = bulkRole && operations.isCurrent(bulkRole.snapshot) ? (roleOptions.find((r) => r.id === bulkRole.role.id) ?? bulkRole.role) : null
  // 選択がなくなった（全員が所有者になって選択から外れた、など）場合は、一括の確認を閉じる
  React.useEffect(() => {
    if (bulkPending && (selection.count ?? 0) === 0) setBulkRole(null)
  }, [bulkPending, selection.count])
  // 一括の確認の内容（対象の名前と、増減する操作）を示せない理由。示せない間は、実行もできない。
  // ロールの一覧がない場合は増減を示せないため、取得に失敗した場合と、閲覧の権限がなくなった場合も、その理由を示して止める
  const bulkHeld = concealed
    ? concealNotice
    : roleOptions.length === 0 && !rolesReady
      ? rolesNoticeText(roles.status, t)
      : rows.length === 0 && locked
        ? t(members.status === "error" ? "最新の一覧を取得できませんでした" : "読み込み中")
        : null
  const bulkHeldError = access.status === "stale" || (!concealed && (roles.status === "error" || (roles.status !== "unavailable" && members.status === "error")))
  // 確認が示すもの（変更後のロールの名前、対象ごとの名前、今のロール、増減する操作）を、すべて targetKey に含める。
  // 内容を隠している間は、最後に示した値と比べる。選択から外れた人は、隠している間も、すぐに反映する
  const bulkIds = [...selection.selectedIds].sort()
  const bulkShown = useShownContent(
    bulkPending?.id ?? "",
    bulkPending && JSON.stringify([bulkPending.name, bulkIds.map((id) => [id, labelOf(id), ...bulkChangeOf(rows.find((r) => r.id === id)?.roleId, roleOptions, bulkPending)])]),
    bulkHeld !== null
  ).shown
  const [bulkShownName, bulkShownRows] = bulkShown ? (JSON.parse(bulkShown) as [string, [string, ...unknown[]][]]) : [null, []]
  const bulkTargetKey = JSON.stringify([scopeKey, bulkIds, bulkPending?.id ?? null, bulkShownName, bulkShownRows.filter(([id]) => bulkIds.includes(id as R))])

  // ---------------------------------------------------------------- 簡易の詳細、確認、ロールの変更
  const openRow = rows.find((r) => r.id === openId) ?? null
  const [roleChange, setRoleChange] = React.useState<{ snapshot: ScopeSnapshot; item: Extract<MemberItem<R>, { kind: "member" }> } | null>(null)
  // 今のロールは、開いた時点の写しではなく、いまの一覧から読む（一覧にない間だけ写しを使う）。ほかの人が先に変えたら、影響を示し直し、確かめ直す
  const roleTarget = roleChange && operations.isCurrent(roleChange.snapshot) ? (rows.find((r): r is Extract<MemberItem<R>, { kind: "member" }> => r.id === roleChange.item.id && r.kind === "member") ?? roleChange.item) : null
  const [confirmState, setConfirm] = React.useState<{ snapshot: ScopeSnapshot; confirm: Confirm; version: number } | null>(null)
  const confirm = confirmState && operations.isCurrent(confirmState.snapshot) ? confirmState.confirm : null
  // 確認の対象も、いまの一覧から読む（名前が変わったら知らせる）。一覧からなくなったら、最後に読んだ写しを残す。
  // 要求で送る版（version）は、開いたときのもの。「変更後の内容を確かめました」を押したら、そのときのものにする。確認が示していない
  // 変更（所有者になったなど）の後は、サーバーが古い版として拒否する
  const confirmItem = confirm && rows.find((r) => r.id === confirm.item.id && r.kind === confirm.item.kind)
  if (confirm && confirmItem && confirmItem !== confirm.item) setConfirm({ ...confirmState!, confirm: { ...confirm, item: confirmItem } })
  const [reauth, setReauth] = React.useState<{ snapshot: ScopeSnapshot; action: string; retry: () => void } | null>(null)
  const reauthNow = reauth && operations.isCurrent(reauth.snapshot) ? reauth : null
  const [reauthFocus, setReauthFocus] = React.useState<{ snapshot: ScopeSnapshot; start: Element | null } | null>(null)
  // 再認証後の変更は認可と一覧を再取得する。Sheet の操作が一度消えるため、再描画を待って戻す。
  React.useEffect(() => {
    if (!reauthFocus) return
    if (!operations.isCurrent(reauthFocus.snapshot)) { setReauthFocus(null); return }
    if (reauthNow || concealed || locked || operations.busy !== null) return
    const sheet = document.querySelector<HTMLElement>(`[data-member-sheet="${idPrefix}"]`)
    const target = sheet ? sheet.querySelector<HTMLElement>("[data-sheet-action=role]") : searchRef.current
    if (!target) return
    const active = document.activeElement
    if (!active || active === document.body || active === reauthFocus.start || active.matches("[role=dialog],[role=alertdialog]")) target.focus()
    setReauthFocus(null)
  })

  // 影響（担当の件数、最後の所有者か）は、Dialog を開く前に取得する。行のメニューを開いた時点で取得を始め、ロールの変更と除外の
  // Dialog は、影響が届くか、取得に失敗してから開く（開いた後に文が加わって、Dialog の大きさと操作の位置が変わることを防ぐ）。
  // 待つ間は、押したメニューのボタン（簡易の詳細では、押したボタン）を処理中にする
  const [menuId, setMenuId] = React.useState<string | null>(null)
  // 開いているメニューが行と一緒になくなった場合は、閉じたことが知らされない。残した記録で、影響を取得し続けない
  if (menuId !== null && (concealed || !rows.some((r) => r.id === menuId))) setMenuId(null)
  const [waitingState, setWaiting] = React.useState<(WaitingDialog & { snapshot: ScopeSnapshot; openId: string | null; dialogs: Element[] }) | null>(null)
  const waiting = waitingState && operations.isCurrent(waitingState.snapshot) ? waitingState : null
  const openImpact = roleTarget?.id ?? (confirm?.item.kind === "member" ? confirm.item.id : null)
  const actionId = openImpact ?? waiting?.id ?? menuId
  // 簡易の詳細の対象と、操作の対象は、別の行の場合がある。簡易の詳細を開いたまま別の行を操作しても、簡易の詳細の影響を取得し直さない
  const sheetId = actionId !== null && actionId === openId ? actionId : openRow?.kind === "member" ? openRow.id : null
  const impactOptions = (id: string | null) => ({
    query: id,
    queryKey: JSON.stringify([id, refreshToken ?? 0]),
    scopeKey: dataScopeKey,
    enabled: id !== null && canEdit,
    keepPreviousData: false,
    fetcher: (target: string | null, { signal }: { signal: AbortSignal }) => fetchImpact(target!, { signal }),
  })
  const sheetImpact = useBrowseData<string | null, MemberImpact>(impactOptions(sheetId))
  const actionImpact = useBrowseData<string | null, MemberImpact>(impactOptions(actionId === sheetId ? null : actionId))
  const impact = actionId !== null && actionId !== sheetId ? actionImpact : sheetImpact
  const currentImpact = impact.isCurrent ? impact.data : undefined
  const known = useLastImpact(actionId, impact, dataScopeKey)
  const sheetKnown = useLastImpact(sheetId ?? openId, sheetImpact, dataScopeKey)
  const knownImpact = known.data
  // 認可の版が変わった後は、前の版で取得した件数を示さない。取得し直している間だけ、文の場所を残す（取得しない場合と失敗した場合は、件数のない文を示す）
  const impactStale = known.stale
  const impactHeld = impactStale && (impact.status === "loading" || impact.status === "refreshing")
  const confirmImpact = impactStale ? undefined : knownImpact

  const removeHeld = confirm?.kind === "remove" && impactHeld
  const confirmText = confirm ? confirmDescription(confirm, removeHeld || concealed ? knownImpact : confirmImpact, impact.status === "error", roleNameOf(confirm.item), locale, t) : null
  // 確認が示すもの（対象の名前、担当の件数、再開するロールの名前）。隠している間と、件数を取得し直している間は、最後に示したものと比べる
  const confirmShown = useShownContent(confirm ? `${confirm.kind}:${confirm.item.id}` : "", confirm && JSON.stringify([confirmTitle(confirm), confirmText]), concealed || removeHeld).shown

  const requestDialog = (kind: WaitingDialog["kind"], item: MemberItem, source: WaitingDialog["source"]) => {
    // 待っている間に別の操作を押した場合は、後から押した操作だけを待つ（どの押下も、処理中か Dialog を示す）
    if (item.kind === "member") setWaiting({ kind, id: item.id, source, snapshot: operations.capture(), openId, dialogs: openDialogs() })
  }
  const impactSettled = impact.isCurrent || impact.status === "error"
  // 待っている間に、利用者がほかの操作を始めたか、対象がなくなった場合は、後から Dialog を開かない。
  // やめるのは、押した後に変わったことだけによる（押す前から残っている状態でやめると、押しても何も起きない）。
  // このページの中のほかの操作（行のメニュー、利用の停止など）は、その操作を始めた時点でやめる（handlers）
  React.useLayoutEffect(() => {
    if (!waitingState) return
    const item = rows.find((r) => r.id === waitingState.id)
    const others = openDialogs().some((d) => !waitingState.dialogs.includes(d) && d.dataset.memberSheet !== idPrefix)
    if (!waiting || item?.kind !== "member" || concealed || !canEdit || openId !== waitingState.openId || others) {
      setWaiting(null)
      return
    }
    if (!impactSettled) return
    setWaiting(null)
    // 簡易の詳細では、最後の所有者の操作は止まり、理由が内容の最後に見える
    if (waitingState.source === "sheet" && currentImpact?.isLastOwner) return
    if (waitingState.kind === "role") setRoleChange({ snapshot: waitingState.snapshot, item })
    else setConfirm({ snapshot: waitingState.snapshot, confirm: { kind: "remove", item }, version: item.version })
  })

  const afterChange = () => {
    members.reload()
    sheetImpact.reload()
    actionImpact.reload()
  }

  /**
   * 拒否の結果の扱い：再認証が必要なら再認証の後に同じ内容で送り直す。版の競合と対象の消失は、一覧を取得し直す
   * （開いている確認は、古い版を持っているため閉じる。呼び出す側が conflict を見て閉じる）
   */
  const handleRejection = (label: string, result: AdminResult<unknown> | null, retry: () => void, target: string | null = null): string | null => {
    if (!result || result.outcome !== "rejected") return null
    if (result.reason === "reauthentication") {
      // 再認証の後の続きも、実行の直前に最新の認可で判断し直す
      setReauth({ snapshot: operations.capture(), action: label, retry: () => allowedNow(target) && retry() })
      return null
    }
    if (result.reason === "conflict" || result.reason === "not-found") afterChange()
    return result.message
  }

  const runConfirm = async (c: Confirm, from: ScopeSnapshot): Promise<AdminResult<unknown> | null> => {
    if (c.kind === "revoke") {
      return operations.run(
        `revoke:${c.item.id}`,
        t("招待の取り消し"),
        () => actions.revokeInvitation({ invitationId: c.item.id, expectedVersion: c.item.version }),
        {
          success: () => t(`${nameOf(c.item)}への招待を取り消しました`),
          target: c.item.id,
          targetLabel: locale === "en" ? `cancellation of the invitation for ${nameOf(c.item)}` : `${nameOf(c.item)}への招待の取り消し`,
          onSucceeded: () => {
            onOpenChange(null)
            afterChange()
            focusAfter(() => searchRef.current, () => !rowShown(c.item.id))
          },
          onApplied: afterChange,
        },
        from
      )
    }
    const input = { memberId: c.item.id, expectedVersion: c.item.version }
    const name = nameOf(c.item)
    if (c.kind === "remove") {
      return operations.run(
        `remove:${c.item.id}`,
        t("組織からの除外"),
        () => actions.remove(input),
        {
          success: () => t(`${name}を組織から除外しました`),
          target: c.item.id,
          targetLabel: locale === "en" ? `removal of ${name} from the organization` : `${name}を組織から除外する操作`,
          onSucceeded: () => {
            onOpenChange(null)
            afterChange()
            // 行と Sheet がなくなる。行が一覧から消えた後に、フォーカスを一覧の起点（検索欄）へ移す
            focusAfter(() => searchRef.current, () => !rowShown(c.item.id))
          },
          onApplied: afterChange,
        },
        from
      )
    }
    const label = c.kind === "deactivate" ? t("利用の停止") : t("利用の再開")
    return operations.run(
      `${c.kind}:${c.item.id}`,
      label,
      () => (c.kind === "deactivate" ? actions.deactivate(input) : actions.reactivate(input)),
      {
        success: () => (c.kind === "deactivate" ? t(`${name}の利用を停止しました`) : t(`${name}の利用を再開しました`)),
        target: c.item.id,
        targetLabel: locale === "en"
          ? `${c.kind === "deactivate" ? "deactivation" : "reactivation"} of ${name}`
          : `${name}の${label}`,
        onSucceeded: () => {
          afterChange()
          // 押したボタンは、反対の操作のボタンに入れ替わる。入れ替わった後のボタンへフォーカスを移す
          focusAfter(() => document.querySelector<HTMLElement>(`[data-member-sheet="${idPrefix}"] [data-sheet-action="${c.kind === "deactivate" ? "reactivate" : "deactivate"}"]`))
        },
        onApplied: afterChange,
      },
      from
    )
  }

  /**
   * 操作の後に、押した要素がなくなった場合のフォーカスの移動先。利用者が自分でフォーカスを移した場合は奪わない。
   * 一覧の取得し直しを待つため、移動先が描画されるまで、フレームごとに確かめる
   */
  /** 行が一覧に表示されているか（ID を CSS のセレクターに埋め込まずに比べる） */
  const rowShown = (id: string) => Array.from(root.current?.querySelectorAll<HTMLElement>("[data-row-id]") ?? []).some((el) => el.dataset.rowId === id)
  const focusAfter = (target: () => HTMLElement | null, replaced?: () => boolean, startAt?: Element | null) => {
    // 操作を始めた時点でフォーカスしていた要素（押したボタン、閉じる途中の Dialog のボタン）。省略すると、呼んだ時点の要素
    const start = startAt === undefined ? document.activeElement : startAt
    let frames = 0
    const tick = () => {
      const active = document.activeElement as HTMLElement | null
      // フォーカスが、押した要素、body、閉じる途中の Dialog・Sheet、なくなる行（Dialog と Sheet が閉じたときに戻した先）にある間は、
      // この操作の続きとして扱う。それ以外の要素へ利用者が移した場合は、奪わない
      const lost = !active || active === document.body || !document.contains(active) || active.matches("[role=dialog],[role=alertdialog]")
      const ours = lost || active === start || (replaced !== undefined && !replaced() && active.closest("[data-row-id]") !== null)
      if (!ours) return
      const done = replaced ? replaced() : true
      const el = done && (lost || active === start || active.closest("[data-row-id]")) ? target() : null
      if (el) el.focus()
      // 認可の再確認と一覧の取得し直しを待つ（最大でおよそ 3 秒。それより後は、利用者の操作を優先して動かさない）
      else if (frames++ < 180) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }

  const resend = (item: Extract<MemberItem, { kind: "invitation" }>) => {
    // 実行中は、同じ操作を重ねて送らない
    if (operations.busy !== null || !allowedNow(item.id)) return
    void operations
      .run(`resend:${item.id}`, t("招待の送り直し"), () => actions.resendInvitation({ invitationId: item.id, expectedVersion: item.version }), {
        success: () => t(`${item.email}に招待を送り直しました`),
        target: item.id,
        targetLabel: locale === "en" ? `invitation resend to ${item.email}` : `${item.email}への招待の送り直し`,
        onSucceeded: afterChange,
        onApplied: afterChange,
      })
      .then((r) => {
        const message = handleRejection(t("招待の送り直し"), r, () => resend(item), item.id)
        if (message) operations.announce("alert", message, item.id)
      })
  }

  const handlers: RowHandlers = {
    open: (id) => onOpenChange(id),
    menu: (item, open) => {
      if (open) setWaiting(null)
      if (item.kind === "member") setMenuId((current) => (open ? item.id : current === item.id ? null : current))
    },
    changeRole: (item, source) => requestDialog("role", item, source),
    remove: (item, source) => requestDialog("remove", item, source),
    confirm: (c) => {
      setWaiting(null)
      setConfirm({ snapshot: operations.capture(), confirm: c, version: c.item.version })
    },
    resend,
  }

  // ---------------------------------------------------------------- 戻ったときの位置
  const [restoreKey] = React.useState(() => (initialPosition ? JSON.stringify([memberQuery, refreshToken ?? 0]) : null))
  useListPositionRestore({
    position: initialPosition,
    ready: members.isCurrent,
    scrollReady: members.data !== undefined && members.dataKey === restoreKey,
    targetKey: restoreKey,
    dataKey: members.dataKey,
    root,
    scrollElement: scroller,
    fallbackFocus: () => searchRef.current,
  })
  const openRole = (roleId: R, rowId: string | null) => onOpenRole?.(roleId, captureListPosition({ scrollElement: scroller.current, root: root.current, rowId }))

  // ---------------------------------------------------------------- 表
  const columns = React.useMemo(
    () =>
      helper.columns([
        ...(bulkEnabled
          ? [
              helper.display({
                id: "select",
                header: ({ table }) => <DataTablePageCheckbox table={table} label={t("このページの行をすべて選択")} />,
                cell: ({ row }) => <DataTableRowCheckbox row={row} label={t(`${nameOf(row.original)}を選択`)} />,
                size: 48,
                minSize: 48,
                enableSorting: false,
                enableHiding: false,
                enableResizing: false,
              }),
            ]
          : []),
        helper.accessor((r) => nameOf(r), {
          id: "name",
          header: ({ column }) => <DataTableColumnHeader column={column} />,
          cell: ({ row }) => (
            // 狭い画面でも、名前とメールアドレスを読める幅を保つ（表は、表の領域の中で横にスクロールする）
            <div className="flex min-w-44 flex-col gap-0.5">
              <DataTableRowTrigger row={row} className="[overflow-wrap:anywhere]">
                {t(nameOf(row.original))}
                {t(row.original.kind === "member" && row.original.isSelf && <span className="font-normal text-muted-foreground">{t("（自分）")}</span>)}
              </DataTableRowTrigger>
              {t(row.original.kind === "member" && <span className="text-caption text-muted-foreground [overflow-wrap:anywhere]">{t(row.original.email)}</span>)}
              {/* 狭い画面では、状態の列を隠し、名前の下に示す（横にスクロールしなくても、判断に必要な状態がわかる） */}
              {t(mobile && <StatusCell item={row.original} formatDay={formatDay} />)}
            </div>
          ),
          meta: { label: t("名前") },
          size: 280,
          minSize: 180,
          enableHiding: false,
          sortDescFirst: false,
        }),
        helper.accessor("roleName", {
          id: "role",
          header: ({ column }) => <DataTableColumnHeader column={column} />,
          cell: ({ row }) => roleNameOf(row.original),
          meta: { label: t("ロール"), cellClassName: "whitespace-nowrap" },
          size: 160,
          sortDescFirst: false,
        }),
        helper.accessor("status", {
          id: "status",
          header: ({ column }) => <DataTableColumnHeader column={column} />,
          cell: ({ row }) => <StatusCell item={row.original} formatDay={formatDay} />,
          meta: { label: t("状態") },
          size: 180,
          sortDescFirst: false,
        }),
        helper.accessor((r) => (r.kind === "member" ? r.joinedAt : r.invitedAt), {
          id: "joinedAt",
          header: ({ column }) => <DataTableColumnHeader column={column} />,
          cell: ({ row }) => (
            <span className="whitespace-nowrap tabular-nums">
              {t(row.original.kind === "member" ? formatDay(row.original.joinedAt) : `${formatDay(row.original.invitedAt)}（招待）`)}
            </span>
          ),
          meta: { label: t("参加日・招待日") },
          size: 150,
          sortDescFirst: true,
        }),
        ...(canEdit
          ? [
              helper.display({
                id: "actions",
                header: () => <span className="sr-only">{t("操作")}</span>,
                cell: ({ row }) => <RowMenu item={row.original} />,
                size: 64,
                minSize: 64,
                enableSorting: false,
                enableHiding: false,
                enableResizing: false,
              }),
            ]
          : []),
      ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bulkEnabled, canEdit, dates, mobile, t, roleNameOf]
  )

  const table = useTable({
    ...dataTableDefaults,
    features: dataTableFeatures,
    columns,
    data: rows,
    getRowId: (row) => row.id,
    state: {
      sorting: q.sorting,
      pagination: q.pagination,
      rowSelection: selection.rowSelection,
      columnVisibility: mobile ? { joinedAt: false, status: false } : {},
    },
    onSortingChange: browse.onSortingChange,
    onPaginationChange: browse.onPaginationChange,
    onRowSelectionChange: selection.onRowSelectionChange,
    manualFiltering: true,
    manualSorting: true,
    manualPagination: true,
    // ロールの一覧を待つ間は、件数を渡さない（読み込み中と同じく、ページの番号を置かない。行が届いた後に番号が動かない）
    rowCount: waitingForRoles ? undefined : (total ?? pageOnlyTotal),
    autoResetPageIndex: false,
    enableRowSelection: (row) => bulkEnabled && bulkSelectable(row.original),
  })

  const roleFilterValue = q.filters.roleIds.length === 0 ? "all" : q.filters.roleIds.length === 1 ? q.filters.roleIds[0] : "multiple"
  const statusFilterValue = q.filters.statuses.length === 0 ? "all" : q.filters.statuses.length === 1 ? q.filters.statuses[0] : "multiple"
  const clearAll = () => {
    browse.clearAll()
    searchRef.current?.focus()
  }

  const countText =
    tableStatus === "loading"
      ? t("読み込み中")
      : members.status === "error"
        ? t("件数を取得できませんでした")
        : page
          ? locale === "en"
            ? `${page.total.toLocaleString("en-US")} ${page.total === 1 ? "member" : "members"}`
            : `${page.total.toLocaleString("ja-JP")}件`
          : ""

  const bar = bulkEnabled && selection.hasSelection && (
    <DataTableSelectionBar
      labels={locale === "en" ? englishSelectionLabels : undefined}
      className="min-w-0"
      // 結果が不明の一括の変更を照会している間は、新しい一括の変更を始めない（照会の結果を、別の実行の結果に反映しないため）
      disabled={locked || checkingBulk}
      disabledReason={t((checkingBulk ? "状態を確認しています" : members.refreshFailed ? "再取得するまで操作できません" : undefined))}
      selectedCount={selection.mode === "ids" ? (selection.count ?? 0) : 0}
      hiddenCount={selection.hiddenCount ?? 0}
      onClearSelection={selection.clear}
    >
      {t(running ? (
        <BulkRunStatus locale={locale} action={action.running!.action} count={action.running!.target.kind === "ids" ? action.running!.target.ids.length : (action.running!.target.expectedCount ?? 0)} progress={action.progress} />
      ) : (
        <DropdownMenu>
          <span className="contents" {...pressProps}>
            <DropdownMenuTrigger
              disabled={!manage.allowed}
              render={<Button variant="secondary" size="sm" disabled={!manage.allowed} focusableWhenDisabled aria-describedby={manageReason ? bulkReasonId : undefined} data-testid={`${idPrefix}-bulk-role`} />}
            >
              <UserRoundCog />{t("ロールを変更")}<ChevronDown />
            </DropdownMenuTrigger>
            {t(manageReason && <BlockedReason id={bulkReasonId} kind={manageKind}>{t(manageReason)}</BlockedReason>)}
            {pressReason}
          </span>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{locale === "en" ? `Change roles for ${(selection.count ?? 0).toLocaleString("en-US")} members` : `${selection.count ?? 0}人のロールを変更`}</DropdownMenuLabel>
              {t(roleOptions.map((r) => {
                const a = assignable(r)
                // 所有者のロールは、一括では付与しない（1 人ずつ変更する。必要な場合は再認証を求める）
                const owner = r.isOwner
                const reason = !a.allowed ? a.reason : owner ? "1 人ずつ変更してください" : null
                return (
                  <DropdownMenuItem
                    key={r.id}
                    disabled={reason !== null}
                    onClick={() => setBulkRole({ snapshot: operations.capture(), role: r })}
                    data-testid={`${idPrefix}-bulk-role-${r.id}`}
                  >
                    {r.name}
                    {t(reason && <span className="text-caption text-muted-foreground">（{t(reason)}）</span>)}
                  </DropdownMenuItem>
                )
              }))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ))}
    </DataTableSelectionBar>
  )

  return (
    <RowContext.Provider value={{ handlers, canEdit, blocked: manageReason ?? (locked ? t("一覧を取得し直すまで操作できません") : null) ?? (operations.busy !== null ? t("処理が終わるまで操作できません") : null), waitingId: waiting?.source === "menu" ? waiting.id : null, idPrefix }}>
      <RecheckReturn
        checking={concealed && access.status !== "stale"}
        unverified={concealed && access.status === "stale"}
        hidden={concealed || tableStatus === "loading"}
        conditions={selectionKey}
        root={pageRef}
        scrollElement={() => scroller.current}
      />
      <div ref={root} hidden={concealed} className="flex min-w-0 flex-col gap-4" data-testid={concealed ? undefined : `${idPrefix}-list`}>
        <div role="search" aria-label={t("メンバーの検索と絞り込み")} className="flex flex-wrap items-center gap-3">
          <DataTableSearch
            ref={searchRef}
            className="sm:max-w-80"
            placeholder={t("名前・メールアドレスで検索")}
            value={browse.searchInput}
            onValueChange={browse.setSearchInput}
            data-testid={`${idPrefix}-search`}
          />
          {/* ロールの一覧の取得中は、同じ大きさの Skeleton で場所を確保する（取得の後に、右（狭い画面では下）の「状態」と、同じ行の検索を動かさない）。
              大きさは、読み込んだ後の絞り込み（「すべてのロール」）を見えない状態で置いてとる。フォントと言語によって文字が 2 行に折り返す場合も、同じ高さになる */}
          {roles.status === "loading" && (
            <Skeleton className="w-full sm:w-44" data-testid={`${idPrefix}-filter-role-pending`}>
              <FilterSelect label={t("ロール")} value="all" allLabel={t("すべてのロール")} multipleLabel="" options={[]} onChange={() => {}} testId={`${idPrefix}-filter-role-placeholder`} />
            </Skeleton>
          )}
          {t(rolesReady && (
            <FilterSelect
              label={t("ロール")}
              value={roleFilterValue}
              allLabel={t("すべてのロール")}
              multipleLabel={q.filters.roleIds.map((id) => roleOptions.find((r) => r.id === id)?.name ?? id).join(locale === "en" ? ", " : "、")}
              options={roleOptions.map((r) => ({ value: r.id, label: r.name }))}
              translateOptions={false}
              onChange={(v) => browse.setFilters({ roleIds: v === "all" ? [] : [v as R] })}
              testId={`${idPrefix}-filter-role`}
            />
          ))}
          <FilterSelect
            label={t("状態")}
            value={statusFilterValue}
            allLabel={t("すべての状態")}
            multipleLabel={q.filters.statuses.map((s) => t(statusLabels[s])).join(locale === "en" ? ", " : "、")}
            options={memberStatuses.map((s) => ({ value: s, label: statusLabels[s] }))}
            onChange={(v) => browse.setFilters({ statuses: v === "all" ? [] : [v as MemberStatus] })}
            testId={`${idPrefix}-filter-status`}
          />
          {t(browse.isFiltered && (
            <Button variant="ghost" size="sm" onClick={clearAll} data-testid={`${idPrefix}-clear`}>
              {t(q.search ? "検索語と条件をすべて解除" : "条件をすべて解除")}
            </Button>
          ))}
        </div>

        <OperationStatus operations={operations} idPrefix={idPrefix} />

        {t(selection.notice && (
          <p role="status" className="text-ui text-muted-foreground">
            {t(selection.notice)}
          </p>
        ))}
        {t(action.summary && !isBulkFullySucceeded(action.summary) && (
          <div ref={resultRef} tabIndex={-1} className="outline-none" data-testid={`${idPrefix}-bulk-result`}>
            <BulkResultAlert
              locale={locale}
              formatMessage={t}
              summary={action.summary}
              getItemLabel={(id) => t(labelOf(id))}
              onRetryFailed={() => void action.retryFailed()}
              onCheckLatest={() => void checkBulk()}
              // 失敗した行の再試行を止める間：実行中、照会の間（再試行の結果が、照会した結果の表示を置き換えるため）、一覧とロールの一覧が
              // 最新でない間（所有者の判定が古い）。BulkResultAlert には理由つきで無効にする引数がないため、retrying で止める
              retrying={running || checkingBulk || locked || !rolesReady}
              onDismiss={() => {
                action.dismiss()
                searchRef.current?.focus()
              }}
            />
          </div>
        ))}
        {t(members.refreshFailed && (
          <DataRegionError
            variant="warning"
            title={t("最新の一覧を取得できませんでした")}
            description={t("前に取得した一覧を表示しています。")}
            onRetry={members.reload}
            retryLabel={t("再試行")}
            data-testid={`${idPrefix}-refresh-error`}
          />
        ))}

        <div className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4">
          <div className="flex min-h-12 min-w-0 items-center">
            {t(bar || (
              <p className={cn("text-ui tabular-nums", !members.isCurrent && members.status !== "loading" && "text-muted-foreground")} data-testid={`${idPrefix}-count`}>
                {t(countText)}
              </p>
            ))}
            <p className="sr-only" aria-live="polite">
              {t(running ? `${action.running!.action}を実行中` : members.isCurrent && !waitingForRoles ? countText : "")}
            </p>
          </div>
          <DataRefreshIndicator active={members.status === "refreshing"}>{t("更新中")}</DataRefreshIndicator>
        </div>

        <LoadingReveal loading={tableStatus === "loading"}>
          <TableScrollArea data-testid={`${idPrefix}-scroll`}>
            <DataTable
              announcementLabels={locale === "en" ? englishTableAnnouncements : undefined}
              table={table}
              status={t(tableStatus)}
              locked={locked}
              filtered={browse.isFiltered}
              caption={t("メンバーと招待の一覧")}
              onRowOpen={(row) => onOpenChange(row.id)}
              activeRowId={openId}
              loadingRowCount={Math.min(q.pagination.pageSize, 8)}
              empty={<DataTableMessage title={t("メンバーはまだいません")} description={t(canEdit ? "招待したメンバーと招待中のメールアドレスが、ここに表示されます。" : undefined)} />}
              noResults={
                <DataTableMessage
                  title={t("条件に一致するメンバーはいません")}
                  description={t("検索語や条件を変えてください。")}
                  action={
                    <Button variant="outline" size="sm" onClick={clearAll}>
                      {t(q.search ? "検索語と条件をすべて解除" : "条件をすべて解除")}
                    </Button>
                  }
                />
              }
              error={
                <DataTableMessage
                  status="error"
                  title={<span id={`${idPrefix}-load-error`}>{t("メンバーの一覧を取得できませんでした")}</span>}
                  description={t("時間をおいて、もう一度お試しください。")}
                  action={
                    <Button variant="outline" size="sm" onClick={members.reload}>{t("再試行")}</Button>
                  }
                />
              }
            />
          </TableScrollArea>
        </LoadingReveal>
        <div className={cn("transition-opacity duration-(--duration-fast)", showLoading && members.status === "refreshing" && "opacity-60")}>
          <DataTablePagination table={table} pageSizeOptions={pageSizeOptions} disabled={tableStatus === "loading" || members.status === "error"} disabledReasonId={members.status === "error" ? `${idPrefix}-load-error` : undefined} labels={locale === "en" ? englishPaginationLabels : undefined} unit={locale === "en" ? " members" : undefined} aria-label={locale === "en" ? "Member pages" : undefined} />
        </div>
      </div>

      <MemberDetailSheet
        open={openId !== null}
        openId={openId}
        concealed={concealed}
        concealNotice={concealNotice}
        item={openRow}
        listReady={members.isCurrent}
        onClose={() => onOpenChange(null)}
        canEdit={canEdit}
        manageReason={manageReason}
        manageKind={manageKind}
        locked={locked}
        // 取得し直す間も、最後の所有者の理由と、操作の停止を保つ。件数は、前の認可の版のものを示さない
        impact={sheetKnown.stale ? undefined : sheetKnown.data}
        lastOwner={sheetKnown.data?.isLastOwner === true}
        impactStatus={sheetImpact.status}
        waiting={waiting?.source === "sheet" ? waiting.kind : null}
        busy={operations.busy !== null}
        operations={operations}
        formatDay={formatDay}
        handlers={handlers}
        rolesReady={rolesReady}
        roleName={openRow ? roleNameOf(openRow) : ""}
        onOpenRole={onOpenRole ? (roleId) => openRole(roleId as R, openId) : undefined}
        idPrefix={idPrefix}
      />

      {t(roleTarget && (
        <ChangeRoleDialog
          key={`${scopeKey}:${roleTarget.id}`}
          item={roleTarget}
          roles={roleOptions}
          rolesStatus={roles.status}
          catalog={catalog}
          assignable={assignable}
          impact={knownImpact}
          blockedReason={manageReason}
          blockedKind={manageKind}
          busy={operations.busy === `role:${roleTarget.id}`}
          conceal={concealed ? { notice: concealNotice, failed: access.status === "stale" } : null}
          unknownActive={operations.unknown !== null}
          checking={operations.checking}
          onCheck={() => void operations.check()}
          onClose={() => setRoleChange(null)}
          onSubmit={async (role) => {
            if (!allowedNow()) return null
            const from = roleChange!.snapshot
            const submit = () =>
              operations.run(
                `role:${roleTarget.id}`,
                "ロールの変更",
                () => actions.changeRole({ memberId: roleTarget.id, roleId: role.id, expectedVersion: roleTarget.version }),
                {
                  success: () => locale === "en" ? `Changed role of ${roleTarget.name} to ${role.name}` : `${roleTarget.name}のロールを${role.name}に変更しました`,
                  target: roleTarget.id,
                  targetLabel: locale === "en" ? `role change for ${roleTarget.name}` : `${roleTarget.name}のロールの変更`,
                  onSucceeded: () => {
                    setRoleChange(null)
                    afterChange()
                  },
                  onApplied: () => {
                    setRoleChange(null)
                    afterChange()
                  },
                },
                from
              )
            const result = await submit()
            // 結果が不明：Dialog を閉じずに知らせ、もう一度変更するボタンを置かない（状態を確認するまで）
            if (result?.outcome === "unknown") return "unknown"
            // 再認証の後の続き（もう一度再認証が必要な場合も同じ続き）。再認証へ進むときに Dialog を閉じるため、続きの結果
            // （結果不明の「状態を確認」、拒否の理由）は、一覧の上に示す（モーダルの Dialog の後ろに隠れない）
            const retry = () => {
              void submit().then((r) => {
                const m = handleRejection("ロールの変更", r, retry, roleTarget.id)
                if (m) operations.announce("alert", r?.outcome === "rejected" && (r.reason === "conflict" || r.reason === "not-found") ? `${m} 最新の一覧で確かめてから、もう一度操作してください。` : m, roleTarget.id)
              })
            }
            const message = handleRejection("ロールの変更", result, retry, roleTarget.id)
            if (message === null && result?.outcome === "rejected") {
              // 再認証へ進む：ロールの変更の Dialog を閉じる（確定は済んでいる。続きは再認証の後に送る）
              setRoleChange(null)
              return null
            }
            if (message && result?.outcome === "rejected" && (result.reason === "conflict" || result.reason === "not-found")) {
              // Dialog は古い版を持つため閉じ、一覧の上に理由を示す（一覧は取得し直している）
              setRoleChange(null)
              operations.announce("alert", `${message} 最新の一覧で確かめてから、もう一度操作してください。`, roleTarget.id)
              return null
            }
            return message
          }}
          idPrefix={idPrefix}
        />
      ))}

      <ConfirmActionDialog
        open={confirm !== null}
        cancelLabel={t("キャンセル")}
        changedAcknowledgeLabel={t("変更後の内容を確かめました")}
        closeLabel={t("閉じる")}
        unknownFallbackMessage={t("実行されたかを確かめられていません。最新の状態を確かめてから、必要な場合だけもう一度実行してください。")}
        confirmationMismatchMessage={t("入力した文字が一致していません")}
        formatResultMessage={t}
        changedNotice={t("表示している間に、対象か内容が変わりました。変更後の内容を確かめてください。")}
        onOpenChange={(open) => !open && setConfirm(null)}
        onAcknowledge={() => setConfirm((s) => s && { ...s, version: s.confirm.item.version })}
        variant={confirm?.kind === "remove" || confirm?.kind === "revoke" ? "destructive" : "default"}
        // 最新の権限を確認している間は、対象の名前と影響を示さない（確認の表示は閉じず、文の場所を残す。実行は blockedReason で止める）
        title={confirm ? <HeldText held={concealed} notice={concealNotice} alert={access.status === "stale"}>{t(confirmTitle(confirm))}</HeldText> : ""}
        description={confirm ? <HeldText held={concealed || removeHeld} notice={concealed ? undefined : confirmDescription(confirm, undefined, false, roleNameOf(confirm.item), locale, t)}>{confirmText ?? ""}</HeldText> : undefined}
        confirmLabel={t(confirm ? confirmLabel[confirm.kind] : "")}
        // 結果が不明の後に照会で解いた場合は、同じ対象でも実行のボタンを示し直す（resolved を含める）
        targetKey={confirm ? JSON.stringify([scopeKey, confirm.kind, confirm.item.id, operations.resolved, confirmShown]) : undefined}
        operationKey={confirm ? JSON.stringify([scopeKey, confirm.kind, confirm.item.id, operations.resolved]) : undefined}
        // 除外の影響を示せない間は、実行もできない
        blockedReason={manageReason ?? (removeHeld ? t("読み込み中") : undefined)}
        blockedReasonKind={manageKind ?? (removeHeld ? "pending" : null)}
        onConfirm={async () => {
          if (!confirm) return
          if (!allowedNow()) return { error: t("最新の権限では、この操作はできません。") }
          const c = { ...confirm, item: { ...confirm.item, version: confirmState!.version } }
          const from = confirmState!.snapshot
          const result = await runConfirm(c, from)
          if (!result) return
          if (result.outcome === "succeeded") {
            setConfirm(null)
            return
          }
          if (result.outcome === "unknown") return { unknown: t("応答を受け取れませんでした。処理されている場合があります。閉じた後に、一覧の上の「状態を確認」で確かめてください。") }
          // 再認証の後の続き（もう一度再認証が必要になった場合も、同じ続きを使う）。結果は一覧の上に示す
          const retry = () => {
            void runConfirm(c, from).then((r) => {
              const m = handleRejection(confirmLabel[c.kind], r, retry, c.item.id)
              if (m) operations.announce("alert", m, c.item.id)
            })
          }
          const message = handleRejection(confirmLabel[c.kind], result, retry, c.item.id)
          // 再認証が必要な場合は、確認を閉じて再認証の Dialog を開く（確定は済んでいる）
          if (message === null) {
            setConfirm(null)
            return
          }
          // 版の競合と対象の消失：確認は古い版を持つため閉じ、一覧の上に理由を示す（一覧は取得し直している）
          if (result.reason === "conflict" || result.reason === "not-found") {
            setConfirm(null)
            operations.announce("alert", t(`${message} 最新の一覧で確かめてから、もう一度操作してください。`), c.item.id)
            return
          }
          return { error: message }
        }}
        data-testid={`${idPrefix}-confirm`}
      />

      <ConfirmActionDialog
        open={bulkPending !== null}
        cancelLabel={t("キャンセル")}
        changedAcknowledgeLabel={t("変更後の内容を確かめました")}
        closeLabel={t("閉じる")}
        unknownFallbackMessage={t("実行されたかを確かめられていません。最新の状態を確かめてから、必要な場合だけもう一度実行してください。")}
        confirmationMismatchMessage={t("入力した文字が一致していません")}
        formatResultMessage={t}
        changedNotice={t("表示している間に、対象か内容が変わりました。変更後の内容を確かめてください。")}
        onOpenChange={(open) => !open && setBulkRole(null)}
        progress="external"
        title={bulkPending ? locale === "en" ? `Change the roles of ${selection.count ?? 0} people to ${bulkPending.name}?` : `${selection.count ?? 0}人のロールを${bulkPending.name}に変更しますか？` : ""}
        confirmLabel={bulkPending ? t(`${selection.count ?? 0}人のロールを変更`) : ""}
        targetKey={bulkTargetKey}
        operationKey={JSON.stringify([scopeKey, "bulk-role", bulkPending?.id ?? null, bulkIds])}
        // 一覧の取得し直しは、処理中と同じ、終わると解ける理由。内容を示せない理由は、内容の場所に見える文で示すため、行を加えない
        blockedReasonKind={manageKind ?? (bulkHeld !== null || locked ? "pending" : null)}
        blockedReason={
          manageReason ??
          bulkHeld ??
          (locked ? t("一覧を取得し直すまで実行できません") : undefined) ??
          (selectedOwners.length > 0 ? t(`所有者（${selectedOwners.map(labelOf).join("、")}）は、一括では変更しません。1 人ずつ変更してください`) : undefined)
        }
        onConfirm={() => {
          if (!bulkPending || !allowedNow()) return { error: t("最新の権限では、この操作はできません。") }
          void action.start(t("ロールの変更"), selection.snapshot(), { roleId: bulkPending.id, roleName: bulkPending.name })
        }}
        data-testid={`${idPrefix}-bulk-confirm`}
      >
        {bulkPending && (
          // 確認の後も、一覧とロールが届くまでは、前の内容の場所を残す
          <HeldContent held={bulkHeld !== null} notice={<p role={bulkHeldError ? "alert" : undefined} className={cn("text-ui", bulkHeldError ? "text-destructive" : "text-muted-foreground")}>{bulkHeld}</p>}>
            <BulkRoleImpact ids={[...selection.selectedIds]} rows={rows} labelOf={labelOf} roles={roleOptions} next={bulkPending} catalog={catalog} idPrefix={idPrefix} />
          </HeldContent>
        )}
      </ConfirmActionDialog>

      {t(inviteOpen && (
        <InviteDialog
          key={scopeKey}
          scopeKey={scopeKey}
          roles={roleOptions}
          rolesStatus={roles.status}
          conceal={concealed ? { notice: concealNotice, failed: access.status === "stale" } : null}
          assignable={assignable}
          notice={t(invitationNotice)}
          blockedReason={manageReason}
          blockedKind={manageKind}
          onClose={() => onInviteOpenChange(false)}
          allowedNow={allowedNow}
          invite={(input) => actions.invite(input)}
          onInvited={(email) => {
            operations.notify(`${email}を招待しました`)
            members.reload()
          }}
          onReauthenticateNeeded={(retry) => setReauth({ snapshot: operations.capture(), action: "この招待", retry: () => allowedNow() && retry() })}
          idPrefix={idPrefix}
        />
      ))}

      <ReauthenticateDialog
        open={reauthNow !== null}
        onOpenChange={(open) => !open && setReauth(null)}
        onReauthenticate={onReauthenticate}
        onConfirmed={() => {
          if (!reauthNow) return
          setReauthFocus({ snapshot: reauthNow.snapshot, start: document.activeElement })
          reauthNow.retry()
        }}
        action={reauthNow?.action ?? ""}
        hint={t(reauthenticateHint)}
        idPrefix={idPrefix}
        finalFocus={() => {
          const sheet = document.querySelector<HTMLElement>(`[data-member-sheet="${idPrefix}"]`)
          return sheet?.querySelector<HTMLElement>("[data-sheet-action=role]") ?? sheet ?? searchRef.current
        }}
      />
    </RowContext.Provider>
  )
}


/**
 * 対象の、最後に届いた影響。取得し直す間も、文と操作の位置を変えず、止めた操作を止めたままにするために残す（対象が変わるか、取得に失敗したら捨てる）。
 * 一覧を取得し直して行が一時的にない間は、開いている対象の ID を渡し、残す。
 * stale は、前の認可の版で取得した値（件数を示さない）
 */
function useLastImpact(id: string | null, impact: { data: MemberImpact | undefined; isCurrent: boolean; status: string }, scope: string) {
  const current = impact.isCurrent ? impact.data : undefined
  const [last, setLast] = React.useState<{ id: string; scope: string; data: MemberImpact } | null>(null)
  if (id === null || impact.status === "error" ? last !== null : last !== null && last.id !== id) setLast(null)
  else if (id !== null && current && (last?.data !== current || last.scope !== scope)) setLast({ id, scope, data: current })
  const data = current ?? (last?.id === id && impact.status !== "error" ? last?.data : undefined)
  return { data, stale: !current && data !== undefined && last?.scope !== scope }
}

const confirmLabel: Record<Confirm["kind"], string> = { deactivate: "利用を停止", reactivate: "利用を再開", remove: "組織から除外", revoke: "招待を取り消す" }

function confirmTitle(c: Confirm) {
  const name = nameOf(c.item)
  switch (c.kind) {
    case "deactivate":
      return `${name}の利用を停止しますか？`
    case "reactivate":
      return `${name}の利用を再開しますか？`
    case "remove":
      return `${name}を組織から除外しますか？`
    case "revoke":
      return `${name}への招待を取り消しますか？`
  }
}

function confirmDescription(c: Confirm, impact: MemberImpact | undefined, impactFailed: boolean, roleName: string, locale: "ja" | "en", t: (value: string) => string) {
  switch (c.kind) {
    case "deactivate":
      return t("この組織にログインできなくなり、操作もできなくなります。所属とロールは残り、あとで再開できます。")
    case "reactivate":
      return locale === "en" ? `The ${roleName} role will allow you to use this organization again.` : `${roleName}のロールで、この組織を再び利用できるようになります。`
    case "remove": {
      const o = impact?.ownership
      const owned = impactFailed && !impact ? "担当の件数を確認できませんでした。" : !o ? "" : o.count === null ? `${o.label}：${o.onRemove}` : o.count > 0 ? `${o.label} ${o.count}件：${o.onRemove}` : ""
      return t(`アカウントは削除されません。ほかの組織への所属も残ります。この組織のデータを利用できなくなります。${owned}`)
    }
    case "revoke":
      return t("送った招待のリンクは使えなくなります。もう一度招待するには、新しく招待してください。")
  }
}

/** 今のロールから next に変わると、名前がどう変わり、どの操作が増減するか。一覧の順の違いで変わらないよう、並べ替える */
function bulkChangeOf<P extends string, R extends string>(fromId: R | undefined, roles: readonly MemberRoleOption<P, R>[], next: MemberRoleOption<P, R>) {
  const from = roles.find((r) => r.id === fromId)
  if (!from) return [null]
  const { added, removed } = diffPermissions(from.permissions, next.permissions)
  return [from.id, from.name, [...added].sort(), [...removed].sort()]
}

/** 一括のロールの変更の影響：今のロールごとに、人と、変わると増える操作・減る操作 */
function BulkRoleImpact<P extends string, R extends string>({
  ids,
  rows,
  labelOf,
  roles,
  next,
  catalog,
  idPrefix,
}: {
  ids: string[]
  rows: MemberItem<R>[]
  labelOf: (id: string) => string
  roles: readonly MemberRoleOption<P, R>[]
  next: MemberRoleOption<P, R>
  catalog: PermissionCatalog<P>
  idPrefix: string
}) {
  const t = usePageText()
  const locale = usePageLocale()
  const groups = new Map<string, string[]>()
  for (const id of ids) {
    const r = rows.find((x) => x.id === id)
    const key = r?.roleId ?? ""
    groups.set(key, [...(groups.get(key) ?? []), id])
  }
  return (
    <div className="flex max-h-72 flex-col gap-4 overflow-y-auto text-ui" data-testid={`${idPrefix}-bulk-targets`}>
      {t([...groups].map(([roleId, members]) => {
        const from = roles.find((r) => r.id === roleId)
        const { added, removed } = from ? diffPermissions(from.permissions, next.permissions) : { added: [], removed: [] }
        return (
          <div key={roleId || "unknown"} className="flex flex-col gap-2">
            <p className="font-medium [word-break:auto-phrase]">
              {locale === "en"
                ? `${from?.name ?? t("現在のロールを確認できない人")} to ${next.name} (${members.map(labelOf).join(", ")})`
                : `${from?.name ?? "現在のロールを確認できない人"}から${next.name}（${members.map(labelOf).join("、")}）`}
            </p>
            {t(from && from.id !== next.id && <PermissionChanges catalog={catalog} added={added} removed={removed} />)}
            {t(from && from.id === next.id && <p className="text-muted-foreground">{locale === "en" ? `Already ${next.name}` : `すでに${next.name}です`}</p>)}
          </div>
        )
      }))}
    </div>
  )
}

// ---------------------------------------------------------------- 表の部品

function StatusCell({ item, formatDay }: { item: MemberItem; formatDay: (ms: number) => string }) {
  const t = usePageText()
  // 通常の状態（有効）は文字だけで示し、Badge は注意が必要な状態（利用停止、招待中、期限切れ）に限る
  return (
    <div className="flex min-w-28 flex-col items-start gap-0.5" data-status={item.status}>
      {t(item.status === "active" ? (
        <span className="text-ui">{t(statusLabels.active)}</span>
      ) : (
        <Badge variant={statusVariant[item.status]}>{t(statusLabels[item.status])}</Badge>
      ))}
      {t(item.kind === "invitation" && <span className="text-caption whitespace-nowrap text-muted-foreground tabular-nums">{t("期限 ")}{t(formatDay(item.expiresAt))}</span>)}
    </div>
  )
}

function RowMenu({ item }: { item: MemberItem }) {
  const t = usePageText()
  const locale = usePageLocale()
  const context = React.useContext(RowContext)
  const { locked } = useDataTableStatus()
  if (!context || !context.canEdit) return null
  const { handlers, blocked: blockedReason, waitingId, idPrefix } = context
  const waiting = waitingId === item.id
  const blocked = blockedReason !== null
  const reasonId = `${idPrefix}-menu-reason-${item.id}`
  const describedBy = blocked ? reasonId : undefined
  const self = item.kind === "member" && item.isSelf
  // 自分の行には、自分のロールと所属を変える操作を置かない（簡易の詳細に理由を示す）
  if (self) return null
  return (
    <DropdownMenu onOpenChange={(open) => handlers.menu(item, open)}>
      <DropdownMenuTrigger
        disabled={locked || waiting}
        render={<Button variant="ghost" size="icon-sm" loading={waiting} aria-label={t(`${nameOf(item)}の操作`)} className="pointer-coarse:size-12" data-testid={`${idPrefix}-row-menu-${item.id}`} />}
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {/* 止めた項目の理由は、項目ごとに繰り返さず、1 つだけ示す */}
        <MenuBlockedReason id={reasonId} locale={locale} prefix={locale === "en" ? "All except “Show details”: " : "「詳細を表示」以外："}>{blockedReason}</MenuBlockedReason>
        <DropdownMenuItem onClick={() => handlers.open(item.id)}>{t("詳細を表示")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        {t(item.kind === "member" ? (
          <>
            <DropdownMenuItem disabled={blocked || item.status !== "active"} aria-describedby={describedBy} onClick={() => handlers.changeRole(item, "menu")} data-testid={`${idPrefix}-menu-role`}>{t("ロールを変更")}</DropdownMenuItem>
            {t(item.status === "active" ? (
              <DropdownMenuItem disabled={blocked} aria-describedby={describedBy} onClick={() => handlers.confirm({ kind: "deactivate", item })} data-testid={`${idPrefix}-menu-deactivate`}>{t("利用を停止")}</DropdownMenuItem>
            ) : (
              <DropdownMenuItem disabled={blocked} aria-describedby={describedBy} onClick={() => handlers.confirm({ kind: "reactivate", item })} data-testid={`${idPrefix}-menu-reactivate`}>{t("利用を再開")}</DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={blocked} aria-describedby={describedBy} onClick={() => handlers.remove(item, "menu")} data-testid={`${idPrefix}-menu-remove`}>{t("組織から除外")}</DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuItem disabled={blocked} aria-describedby={describedBy} onClick={() => handlers.resend(item)} data-testid={`${idPrefix}-menu-resend`}>{t("招待を送り直す")}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={blocked} aria-describedby={describedBy} onClick={() => handlers.confirm({ kind: "revoke", item })} data-testid={`${idPrefix}-menu-revoke`}>{t("招待を取り消す")}</DropdownMenuItem>
          </>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function FilterSelect({
  label,
  value,
  allLabel,
  multipleLabel,
  options,
  translateOptions = true,
  onChange,
  testId,
}: {
  label: string
  value: string
  allLabel: string
  multipleLabel: string
  options: { value: string; label: string }[]
  translateOptions?: boolean
  onChange: (value: string) => void
  testId: string
}) {
  const t = usePageText()
  const items = [{ value: "all", label: t(allLabel) }, ...options.map((option) => ({ ...option, label: translateOptions ? t(option.label) : option.label })), ...(value === "multiple" ? [{ value: "multiple", label: translateOptions ? t(multipleLabel) : multipleLabel }] : [])]
  return (
    <Select items={items} value={value} onValueChange={(v) => v !== null && v !== "multiple" && onChange(v as string)}>
      <SelectTrigger aria-label={t(label)} className="w-full sm:w-44" data-testid={testId}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {t(items.map((o) => (
          <SelectItem key={o.value} value={o.value} disabled={o.value === "multiple"}>
            {o.label}
          </SelectItem>
        )))}
      </SelectContent>
    </Select>
  )
}

// ---------------------------------------------------------------- 確認と取得の間の、内容の場所

/**
 * 内容を示せない間（held：最新の権限の確認中、前の内容を使えない取得中）も、最後に示した内容の場所を残す（Dialog の大きさと、操作の位置を変えない）。
 * 残した内容は、見えず、操作できず、読み上げない（visibility: hidden と inert）。notice は、その場所に代わりに示す。
 * 中の操作がフォーカスを持っていた場合は、held の間は Dialog に置き、終わったら同じ操作へ戻す（利用者がほかへ移した場合は動かさない）
 */
function HeldContent({ held, notice, className, children, ...props }: { held: boolean; notice?: React.ReactNode } & React.ComponentProps<"div">) {
  const [shown, setShown] = React.useState<React.ReactNode>(held ? null : children)
  if (!held && shown !== children) setShown(children)
  const ref = React.useRef<HTMLDivElement>(null)
  const focused = React.useRef<HTMLElement | null>(null)
  React.useLayoutEffect(() => {
    const content = ref.current
    const popup = content?.closest<HTMLElement>("[role=dialog],[role=alertdialog]")
    if (!content || !popup) return
    const active = document.activeElement
    if (held) {
      if (!(active instanceof HTMLElement) || !content.contains(active)) return
      focused.current = active
      popup.focus({ preventScroll: true })
      return
    }
    const target = focused.current
    focused.current = null
    if (target?.isConnected && (active === popup || active === document.body)) target.focus({ preventScroll: true })
  }, [held])
  return (
    <div className="grid min-w-0 grid-cols-1" {...props}>
      <div ref={ref} inert={held} aria-hidden={held || undefined} className={cn("col-start-1 row-start-1 min-w-0", className, held && "invisible")}>
        {held ? shown : children}
      </div>
      {held && notice && <div className="col-start-1 row-start-1 min-w-0">{notice}</div>}
    </div>
  )
}

/** HeldContent の、1 つの文のための形。notice は文の場所に重ね、配置に加えない */
function HeldText({ held, notice, alert = false, children }: { held: boolean; notice?: string; alert?: boolean; children: string }) {
  if (!held) return <>{children}</>
  return (
    <span className="relative block">
      <span aria-hidden="true" className="invisible">{children}</span>
      {notice && <span role={alert ? "alert" : undefined} className="absolute inset-x-0 top-0">{notice}</span>}
    </span>
  )
}

/** ロールの一覧を示せない間に、その場所に示す文 */
function rolesNotice(status: "loading" | "ready" | "unavailable" | "error", conceal: Conceal | null, t: (value: string) => string) {
  // 権限がないことは、失敗ではない（もう一度試しても変わらない）ため、エラーの色で示さない
  const failed = conceal ? conceal.failed : status === "error"
  return <p role={failed ? "alert" : undefined} className={cn("text-ui", failed ? "text-destructive" : "text-muted-foreground")}>{conceal?.notice ?? rolesNoticeText(status, t)}</p>
}
const rolesNoticeText = (status: "loading" | "ready" | "unavailable" | "error", t: (value: string) => string) =>
  t(status === "error" ? "ロールの一覧を取得できませんでした" : status === "unavailable" ? "ロールを表示する権限がありません。必要な場合は、組織の管理者に依頼してください。" : "ロールを読み込んでいます")
/** 最新の権限を確認している（確認に失敗した）間に、隠した内容の場所に示す文 */
type Conceal = { notice: string; failed: boolean }

/**
 * 止まっている間に押し始めた押下で、離す前に押せるようになった選択肢を選ばない。止めた理由の説明を持たない要素（選択肢のラベルなど）の
 * ための形（ボタンは useBlockedPress が扱う）。止まることがある選択肢を含む要素に渡す
 */
function useStoppedPress(stopped: boolean) {
  const began = React.useRef(false)
  const cancel = (event: React.SyntheticEvent) => {
    if (!began.current || stopped) return
    // 押下のない click（支援技術からの操作）は、前の押下と関係がない
    if (event.type === "click" && (event.nativeEvent as MouseEvent).detail === 0) return
    event.preventDefault()
    event.stopPropagation()
  }
  return {
    onPointerDownCapture: () => { began.current = stopped },
    onKeyDownCapture: (event: React.KeyboardEvent) => { if (!event.repeat) began.current = stopped },
    onKeyUpCapture: cancel,
    onClickCapture: cancel,
  }
}

// ---------------------------------------------------------------- 簡易の詳細

function MemberDetailSheet({
  open,
  openId,
  concealed,
  concealNotice,
  item,
  listReady,
  onClose,
  canEdit,
  manageReason,
  manageKind,
  locked,
  impact,
  lastOwner: ownerIsLast,
  impactStatus,
  waiting,
  busy,
  operations,
  formatDay,
  handlers,
  rolesReady,
  roleName,
  onOpenRole,
  idPrefix,
}: {
  open: boolean
  /** Sheet が開いている対象の ID（一覧の行が一時的になくなっても変わらない） */
  openId: string | null
  /** 最新の権限を確認している間は、内容を表示しない（Sheet は閉じずに、フォーカスを保つ） */
  concealed: boolean
  concealNotice: string
  item: MemberItem | null
  listReady: boolean
  onClose: () => void
  canEdit: boolean
  manageReason: string | null
  /** manageReason の種類（decideAccess の reason.kind） */
  manageKind: RestrictionKind | null
  locked: boolean
  impact: MemberImpact | undefined
  /** 組織の最後の所有者（影響を取得し直している間は、最後に届いた値） */
  lastOwner: boolean
  impactStatus: string
  /** 影響が届くのを待っている操作（押したボタンを処理中にする） */
  waiting: WaitingDialog["kind"] | null
  /** 変更の操作を実行している（重ねて送らない） */
  busy: boolean
  /**
   * 変更の結果（結果が不明の照会、拒否の理由）。Sheet が一覧を覆う狭い画面でも見えるよう、Sheet の中にも示す
   * （読み上げは、一覧の上の Live Region が行う。ここは見た目の表示と、照会の後のフォーカスの移動先）
   */
  operations: AdminOperations
  formatDay: (ms: number) => string
  handlers: RowHandlers
  rolesReady: boolean
  roleName: string
  onOpenRole?: (roleId: string) => void
  idPrefix: string
}) {
  const t = usePageText()
  const locale = usePageLocale()
  // Sheet の中に示す結果の文：
  // - 照会の結果：この Sheet で対象を開いた後に出たものだけ（対象の名前を含むため、どのメンバーの Sheet にも示す）。開く前に出た照会の
  //   結果は、Sheet を開く操作と関係のない古い結果のため示さない
  // - この対象への alert の文（拒否、この対象の照会の失敗）：開いた時点にかかわらず示す（この対象について確かめる必要がある文のため）
  // 開いた時点は、Sheet が開いている対象の ID（openId）で記録する（一覧の取得し直しで行が一時的になくなっても、記録し直さない）
  const n = operations.notice
  const [openedAt, setOpenedAt] = React.useState<{ id: string | null; seq: number }>({ id: null, seq: 0 })
  if (openedAt.id !== openId) setOpenedAt({ id: openId, seq: n?.seq ?? 0 })
  const sheetNotice = n && item && ((n.fromCheck && n.seq > openedAt.seq) || (n.tone === "alert" && n.target === item.id)) ? n : null
  const sheetNoticeRef = React.useRef<HTMLParagraphElement>(null)
  const pendingCheckFocus = React.useRef<{ openId: string | null; noticeSeq: number } | null>(null)
  // 照会ボタンが消え、結果の文が DOM に入った commit でだけ移す。応答直後の animation frame は commit より先に実行され得る。
  React.useLayoutEffect(() => {
    const pending = pendingCheckFocus.current
    if (!pending) return
    if (!open || pending.openId !== openId) { pendingCheckFocus.current = null; return }
    if (!sheetNotice?.fromCheck || sheetNotice.seq <= pending.noticeSeq || !sheetNoticeRef.current) return
    pendingCheckFocus.current = null
    // 利用者がほかの操作へ移したフォーカスは奪わない。消えたボタンの代わりに body / Sheet 枠が残った場合だけ移す。
    const active = document.activeElement as HTMLElement | null
    if (!active || active === document.body || !document.contains(active) || active.matches("[role=dialog],[role=alertdialog]")) sheetNoticeRef.current.focus()
  }, [open, openId, sheetNotice])
  const checkFromSheet = () => {
    pendingCheckFocus.current = { openId, noticeSeq: n?.seq ?? 0 }
    void operations.check()
  }
  const blocked = manageReason !== null || locked || busy
  const self = item?.kind === "member" && item.isSelf
  const lastOwner = item?.kind === "member" && ownerIsLast
  // 無効にした操作の理由（1 つだけ示し、無効の操作から aria-describedby で関連付ける）
  // 一時的な理由（接続、取得し直し、処理中など）は、見える行にしない。押したときに、操作の近くで示す（blocked-press.tsx）。
  // 対象の性質による理由は、内容の最後に、見える文で示す。一時的な理由がある間も外さない
  const { pressProps, pressReason } = useBlockedPress()
  const reasonId = `${idPrefix}-sheet-reason`
  const blockedId = `${idPrefix}-sheet-blocked`
  const blockedReason = manageReason ?? (locked ? t("一覧を取得し直すまで操作できません") : null) ?? (busy ? t("処理が終わるまで操作できません") : null)
  const blockedKind: RestrictionKind = manageKind ?? "pending"
  const reason =
    (lastOwner ? t("この組織の最後の所有者です。組織には所有者が 1 人以上必要なため、ロールの変更、利用の停止、組織からの除外はできません。先に、ほかのメンバーを所有者にしてください。") : null) ??
    (item?.kind === "member" && item.status !== "active" ? t("利用を再開すると、ロールを変更できます。") : null)
  return (
    <Sheet mode="view" open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent size="default" data-member-sheet={idPrefix} data-testid={`${idPrefix}-sheet`}>
        {t(concealed ? (
          <SheetHeader>
            <SheetTitle>{t("メンバーの詳細")}</SheetTitle>
            <SheetDescription aria-busy="true">{concealNotice}</SheetDescription>
          </SheetHeader>
        ) : item ? (
          <>
            <SheetHeader>
              <SheetTitle className="[overflow-wrap:anywhere]">{t(nameOf(item))}</SheetTitle>
              <SheetDescription className="[overflow-wrap:anywhere]">{t(item.kind === "member" ? item.email : item.status === "invited" ? "招待中のメールアドレス" : "期限が切れた招待")}</SheetDescription>
            </SheetHeader>
            <SheetBody className="flex flex-col gap-8">
              {t((operations.unknown || (sheetNotice !== null)) && (
                <div className="flex flex-col gap-3" data-testid={`${idPrefix}-sheet-status`}>
                  {t(operations.unknown && (
                    <Alert variant="warning">
                      <AlertTitle className="[word-break:auto-phrase]">{locale === "en" ? `Cannot confirm whether the ${t(operations.unknown.label)} was completed` : `${operations.unknown.label}が完了したかを確認できていません`}</AlertTitle>
                      <AlertAction>
                        <Button size="sm" variant="secondary" onClick={checkFromSheet} loading={operations.checking}>{t("状態を確認")}</Button>
                      </AlertAction>
                    </Alert>
                  ))}
                  {t(sheetNotice && (
                    // 読み上げは一覧の上の Live Region が行う。ここは見た目の表示と、照会の後のフォーカスの移動先
                    <p ref={sheetNoticeRef} tabIndex={-1} className={cn("text-ui outline-none [word-break:auto-phrase]", sheetNotice.tone === "alert" && "text-destructive")} data-testid={`${idPrefix}-sheet-notice`}>
                      {t(sheetNotice.text)}
                    </p>
                  ))}
                </div>
              ))}
              <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-3 text-ui" data-testid={`${idPrefix}-sheet-details`}>
                <dt className="text-muted-foreground">{t("ロール")}</dt>
                <dd className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  {roleName}
                  {t(onOpenRole && rolesReady && (
                    <button
                      type="button"
                      // Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす
                      tabIndex={0}
                      className="rounded-xs text-ui underline underline-offset-4 outline-none focus-visible:focus-ring"
                      onClick={() => onOpenRole(item.roleId)}
                      data-testid={`${idPrefix}-sheet-open-role`}
                    >{t("できる操作を見る")}</button>
                  ))}
                </dd>
                <dt className="text-muted-foreground">{t("状態")}</dt>
                <dd>
                  <StatusCell item={item} formatDay={formatDay} />
                </dd>
                {t(item.kind === "member" ? (
                  <>
                    <dt className="text-muted-foreground">{t("参加日")}</dt>
                    <dd className="tabular-nums">{t(formatDay(item.joinedAt))}</dd>
                    {t(canEdit && impact?.ownership !== null && (
                      <>
                        <dt className="text-muted-foreground">{t(impact?.ownership?.label ?? "担当")}</dt>
                        <dd className="tabular-nums" data-testid={`${idPrefix}-sheet-owned`}>
                          {t(impact?.ownership
                            ? impact.ownership.count === null
                              ? "確認できません"
                              : `${impact.ownership.count}件`
                            : impactStatus === "error"
                              ? "取得できませんでした"
                              : <Skeleton className="h-4 w-12" />)}
                        </dd>
                      </>
                    ))}
                  </>
                ) : (
                  <>
                    <dt className="text-muted-foreground">{t("招待した人")}</dt>
                    <dd>{t(item.invitedByName)}</dd>
                    <dt className="text-muted-foreground">{t("招待日")}</dt>
                    <dd className="tabular-nums">{t(formatDay(item.invitedAt))}</dd>
                  </>
                ))}
              </dl>
              {t(canEdit && self && (
                <p className="text-ui text-muted-foreground" data-testid={`${idPrefix}-sheet-self`}>{t("自分のロールと所属は、ほかの管理者が変更します。")}</p>
              ))}
              {/* 対象の性質による理由は、内容の最後に置く（影響の取得の後に現れても、下端の操作を動かさない） */}
              {t(canEdit && !self && reason && (
                <p id={reasonId} className="text-ui text-muted-foreground [word-break:auto-phrase]" data-testid={`${idPrefix}-sheet-reason`}>{t(reason)}</p>
              ))}
            </SheetBody>
            {t(canEdit && !self && (
              <SheetFooter className="flex-col flex-nowrap items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-start" {...pressProps}>
                {t(item.kind === "member" ? (
                  <>
                    <Button
                      variant="secondary"
                      loading={waiting === "role"}
                      disabled={blocked || lastOwner || item.status !== "active" || !rolesReady}
                      focusableWhenDisabled
                      aria-describedby={blocked ? blockedId : lastOwner || item.status !== "active" ? reasonId : undefined}
                      onClick={() => handlers.changeRole(item, "sheet")}
                      data-sheet-action="role"
                      data-testid={`${idPrefix}-sheet-role`}
                    >{t("ロールを変更")}</Button>
                    {t(item.status === "active" ? (
                      <Button variant="secondary" disabled={blocked || lastOwner} focusableWhenDisabled aria-describedby={blocked ? blockedId : lastOwner ? reasonId : undefined} onClick={() => handlers.confirm({ kind: "deactivate", item })} data-sheet-action="deactivate" data-testid={`${idPrefix}-sheet-deactivate`}>{t("利用を停止")}</Button>
                    ) : (
                      <Button variant="secondary" disabled={blocked} focusableWhenDisabled aria-describedby={blocked ? blockedId : undefined} onClick={() => handlers.confirm({ kind: "reactivate", item })} data-sheet-action="reactivate" data-testid={`${idPrefix}-sheet-reactivate`}>{t("利用を再開")}</Button>
                    ))}
                    <Button variant="ghost" className="text-destructive" loading={waiting === "remove"} disabled={blocked || lastOwner} focusableWhenDisabled aria-describedby={blocked ? blockedId : lastOwner ? reasonId : undefined} onClick={() => handlers.remove(item, "sheet")} data-testid={`${idPrefix}-sheet-remove`}>{t("組織から除外")}</Button>
                  </>
                ) : (
                  <>
                    <Button variant="secondary" disabled={blocked} focusableWhenDisabled aria-describedby={blocked ? blockedId : undefined} onClick={() => handlers.resend(item)} data-testid={`${idPrefix}-sheet-resend`}>{t("招待を送り直す")}</Button>
                    <Button variant="ghost" className="text-destructive" disabled={blocked} focusableWhenDisabled aria-describedby={blocked ? blockedId : undefined} onClick={() => handlers.confirm({ kind: "revoke", item })} data-testid={`${idPrefix}-sheet-revoke`}>{t("招待を取り消す")}</Button>
                  </>
                ))}
                {t(blockedReason && <BlockedReason id={blockedId} kind={blockedKind} className="sm:basis-full!" data-testid={`${idPrefix}-sheet-blocked-reason`}>{t(blockedReason)}</BlockedReason>)}
                {pressReason}
              </SheetFooter>
            ))}
          </>
        ) : (
          <>
            <SheetHeader>
              <SheetTitle>{t(listReady ? "メンバーが見つかりません" : "読み込んでいます")}</SheetTitle>
              <SheetDescription>{t(listReady ? "表示中の一覧に含まれていません。組織から除外された場合や、条件に一致しない場合も、このように表示されます。" : "メンバーの一覧を取得しています。")}</SheetDescription>
            </SheetHeader>
          </>
        ))}
      </SheetContent>
    </Sheet>
  )
}

// ---------------------------------------------------------------- ロールの変更

function ChangeRoleDialog<P extends string, R extends string>({
  item,
  roles,
  rolesStatus,
  catalog,
  assignable,
  impact,
  blockedReason,
  blockedKind,
  busy,
  conceal,
  unknownActive,
  checking,
  onCheck,
  onClose,
  onSubmit,
  idPrefix,
}: {
  item: Extract<MemberItem<R>, { kind: "member" }>
  roles: readonly MemberRoleOption<P, R>[]
  rolesStatus: MemberManagementProps<P, string, R>["roles"]["status"]
  catalog: PermissionCatalog<P>
  assignable: (role: MemberRoleOption<P, R>) => RoleAssignability
  impact: MemberImpact | undefined
  blockedReason: string | null
  /** blockedReason の種類（decideAccess の reason.kind） */
  blockedKind: RestrictionKind | null
  busy: boolean
  /** 最新の権限を確認している（対象と影響を示さない） */
  conceal: Conceal | null
  /** 結果が不明の要求がある（照会で解かれたら、もう一度変更できる） */
  unknownActive: boolean
  checking: boolean
  onCheck: () => void
  onClose: () => void
  /** 確定した失敗の文（Dialog の中に示す）、結果が不明（"unknown"）、null（成功、再認証へ進んだ）を返す */
  onSubmit: (role: MemberRoleOption<P, R>) => Promise<string | null>
  idPrefix: string
}) {
  const t = usePageText()
  const locale = usePageLocale()
  const [selected, setSelected] = React.useState<R>(item.roleId)
  const [error, setError] = React.useState<string | null>(null)
  const [unknown, setUnknown] = React.useState(false)
  // 照会で解かれた（処理されていなかった、拒否されていた）：もう一度変更できる状態に戻す
  React.useEffect(() => {
    if (unknown && !unknownActive) setUnknown(false)
  }, [unknown, unknownActive])
  const current = roles.find((r) => r.id === item.roleId)
  const next = roles.find((r) => r.id === selected)
  const changed = next !== undefined && next.id !== item.roleId
  const { added, removed } = next && current ? diffPermissions(current.permissions, next.permissions) : { added: [], removed: [] }
  // 選び直していないのに、示している名前か影響が変わったら、確認の Dialog と同じ知らせを示し、確かめるまで変更できない。ほかの人の変更で、
  // 選んだロールが今のロールと違うようになった場合（影響が現れる）と、同じになった場合（影響がなくなる）も含む。
  // この Dialog から送った変更の結果を待つ間は、数えない（一覧が、応答より先に新しいロールになることがある）
  const { changes } = useShownContent(
    selected,
    next ? JSON.stringify([item.name, ...(changed ? [current?.name ?? item.roleName, next.name, [...added].sort(), [...removed].sort()] : [])]) : null,
    conceal !== null || (rolesStatus !== "ready" && roles.length === 0) || busy || unknown || checking
  )
  const [acknowledged, setAcknowledged] = React.useState(0)
  const unreviewed = changes !== acknowledged
  const footerRef = React.useRef<HTMLDivElement>(null)
  const impactRef = React.useRef<HTMLElement>(null)
  const choicesRef = React.useRef<HTMLDivElement>(null)
  const acknowledgeRef = React.useRef<HTMLButtonElement>(null)
  const lastOwner = impact?.isLastOwner === true
  const { pressProps, pressReason } = useBlockedPress()
  const reasonId = `${idPrefix}-role-reason`
  const noticeId = `${idPrefix}-role-changed`
  // 今のロールの行の文（「営業リーダー（現在のロール）」）。選んでいるロールが今のロールと同じ間、変更できない理由になる
  const currentId = `${idPrefix}-role-current`
  const concealed = conceal !== null
  // ロールを示せない間は、変更もできない。理由は、ロールの場所に見える文で示す
  const rolesMissing = rolesStatus !== "ready" && roles.length === 0
  const stopReason = blockedReason ?? (rolesMissing ? rolesNoticeText(rolesStatus, t) : null)
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!changed || !next || busy || stopReason || unreviewed) return
    setError(null)
    const message = await onSubmit(next)
    if (message === "unknown") setUnknown(true)
    else if (message) setError(message)
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && !checking && onClose()}>
      <DialogContent size="default" data-testid={`${idPrefix}-role-dialog`}>
        <form noValidate onSubmit={(e) => void submit(e)} className="contents">
          <DialogHeader>
            <DialogTitle><HeldText held={concealed} notice={t("ロールを変更")}>{t(`${item.name}のロールを変更`)}</HeldText></DialogTitle>
            <DialogDescription><HeldText held={concealed} notice={conceal?.notice} alert={conceal?.failed}>{t(`変更すると、${item.name}のできる操作がすぐに変わります。`)}</HeldText></DialogDescription>
          </DialogHeader>
          <DialogBody>
            {/* 確認の後も、ロールの一覧が届くまでは、前の内容の場所を残す */}
            <HeldContent held={concealed || rolesMissing} notice={!concealed && rolesNotice(rolesStatus, null, t)} className="flex flex-col gap-6">
              <Field>
                <FieldSet render={<RadioGroup value={selected} onValueChange={(v) => setSelected(v as R)} />}>
                  <FieldLegend variant="label">{t("ロール")}</FieldLegend>
                  {/* 隠れている間に位置が変わった選択肢も、現れてから 0.5 秒の間は押せない（PressOrigin の arriving） */}
                  <div ref={changes > 0 && !concealed && !rolesMissing ? choicesRef : undefined} className="flex flex-col gap-1">
                    {t(roles.map((r) => {
                      const a = assignable(r)
                      const disabled = !a.allowed && r.id !== item.roleId
                      return (
                        <FieldItem key={r.id} className="items-start" data-press-control="" data-confirm-control={`role ${r.id}`} data-testid={`${idPrefix}-role-option-${r.id}`}>
                          <RadioGroupItem value={r.id} disabled={disabled} className="mt-3" />
                          <FieldLabel className="flex-col items-start gap-0.5 py-2">
                            <span id={r.id === item.roleId ? currentId : undefined}>
                              {r.name}
                              {t(r.id === item.roleId && <span className="font-normal text-muted-foreground">{t("（現在のロール）")}</span>)}
                            </span>
                            <span className="text-caption font-normal text-muted-foreground">{disabled && !a.allowed ? t(a.reason) : r.description}</span>
                          </FieldLabel>
                        </FieldItem>
                      )
                    }))}
                  </div>
                </FieldSet>
              </Field>
              {t(changed && next && (
                <section ref={impactRef} aria-label={t("変更の影響")} className="flex flex-col gap-2" data-testid={`${idPrefix}-role-impact`}>
                  <h3 className="text-ui font-medium">
                    {locale === "en" ? `Changing from ${current?.name ?? item.roleName} to ${next.name}` : `${current?.name ?? item.roleName}から${next.name}に変わると`}</h3>
                  <PermissionChanges catalog={catalog} added={added} removed={removed} data-testid={`${idPrefix}-role-changes`} />
                </section>
              ))}
              {t(lastOwner && (
                <p id={`${idPrefix}-role-last-owner`} className="text-ui text-muted-foreground" data-testid={`${idPrefix}-role-last-owner`}>{t("最後の所有者のため、ロールを変更できません。")}</p>
              ))}
              {t(error && (
                <Alert variant="destructive" role="alert" data-testid={`${idPrefix}-role-error`}>
                  <AlertTitle>{t("ロールを変更できませんでした")}</AlertTitle>
                  <AlertDescription>{t(error)}</AlertDescription>
                </Alert>
              ))}
              {t(unknown && (
                <Alert variant="warning" role="alert" data-testid={`${idPrefix}-role-unknown`}>
                  <AlertTitle>{t("ロールが変更されたかを確認できていません")}</AlertTitle>
                  <AlertDescription>{t("応答を受け取れませんでした。変更されている場合があります。")}</AlertDescription>
                  <AlertAction>
                    <Button type="button" size="sm" variant="secondary" onClick={onCheck} loading={checking} data-testid={`${idPrefix}-role-check`}>{t("状態を確認")}</Button>
                  </AlertAction>
                </Alert>
              ))}
            </HeldContent>
          </DialogBody>
          {changes > 0 && (
            <ChangedNotice
              className="shrink-0"
              changes={changes}
              changed={unreviewed}
              waitingId={stopReason && !unknown ? reasonId : undefined}
              notice={t("表示している間に、対象か内容が変わりました。変更後の内容を確かめてください。")}
              noticeId={noticeId}
              acknowledgeLabel={t("変更後の内容を確かめました")}
              acknowledgeRef={acknowledgeRef}
              onAcknowledge={() => setAcknowledged(changes)}
              {...pressProps}
            />
          )}
          <DialogFooter ref={footerRef} {...pressProps}>
            {t(stopReason && !unknown && <BlockedReason id={reasonId} kind={blockedReason ? blockedKind : "pending"} className="basis-full!">{t(stopReason)}</BlockedReason>)}
            {pressReason}
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy || checking} data-confirm-control="cancel">
              {t(unknown ? "閉じる" : "キャンセル")}
            </Button>
            {t(!unknown && <Button
              type="submit"
              loading={busy}
              disabled={!changed || !!stopReason || lastOwner || unreviewed}
              focusableWhenDisabled
              data-confirm-control="run"
              aria-describedby={[stopReason ? reasonId : null, lastOwner ? `${idPrefix}-role-last-owner` : null, unreviewed ? noticeId : null, !changed && current && !concealed && !rolesMissing ? currentId : null].filter(Boolean).join(" ") || undefined}
              data-testid={`${idPrefix}-role-submit`}
            >{t("ロールを変更")}</Button>)}
          </DialogFooter>
          {/* 知らせが現れても、下のボタンの位置を変えない。別の選択肢があった位置に来た選択肢と、現れた「変更後の内容を確かめました」は、
              0.5 秒の間、ポインターを受け取らない。位置を動かす 2 つの後に置く */}
          <KeepFooter open changes={changes} parts={String(changes)} footer={footerRef} />
          <ShowChangedImpact changes={changes} section={impactRef} />
          <PressOrigin records={["data-confirm-control"]} arriving={[choicesRef, acknowledgeRef]} />
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** 知らせの分だけ低くなった本文の下に、変わった影響が隠れないようにする（KeepFooter が高さを決めた後に動く） */
function ShowChangedImpact({ changes, section }: { changes: number; section: React.RefObject<HTMLElement | null> }) {
  React.useLayoutEffect(() => {
    const impact = section.current
    const body = impact?.closest<HTMLElement>("[data-slot=dialog-body]")
    if (changes === 0 || !impact || !body) return
    const [at, view] = [impact.getBoundingClientRect(), body.getBoundingClientRect()]
    body.scrollTop += Math.max(0, Math.min(at.bottom - view.bottom, at.top - view.top))
  }, [changes, section])
  return null
}

// ---------------------------------------------------------------- 招待

type InviteValues = { email: string; roleId: string }
// メールアドレスの形式の検証は、Authentication の checkEmailFormat を使う（全角の＠と空白を区別して示す）
const emailMessages: Record<Exclude<EmailCheck, { ok: true }>["reason"], string> = {
  empty: "メールアドレスを入力してください",
  "missing-at": "メールアドレスの形式で入力してください（例：name@example.com）",
  "fullwidth-at": "「＠」を半角の「@」にしてください",
  "missing-local": "「@」の前を入力してください",
  "missing-domain": "「@」の後を入力してください",
  space: "空白を取り除いてください",
}
// ラベルの行の終わりに示す、規則のエラーの短い文（直し方）。全文は入力欄の説明で伝える（Item 50）
const emailShort: Record<Exclude<EmailCheck, { ok: true }>["reason"], string> = {
  empty: "入力してください",
  "missing-at": "「@」を入力",
  "fullwidth-at": "「@」を半角に",
  "missing-local": "「@」の前を入力",
  "missing-domain": "「@」の後を入力",
  space: "空白なしで入力",
}

function InviteDialog<P extends string, R extends string>({
  scopeKey,
  roles,
  rolesStatus,
  conceal,
  assignable,
  notice,
  blockedReason,
  blockedKind,
  onClose,
  allowedNow,
  invite,
  onInvited,
  onReauthenticateNeeded,
  idPrefix,
}: {
  scopeKey: string
  roles: readonly MemberRoleOption<P, R>[]
  rolesStatus: MemberManagementProps<P, string, R>["roles"]["status"]
  /** 最新の権限を確認している（ロールの一覧の場所だけを残し、内容を示さない） */
  conceal: Conceal | null
  assignable: (role: MemberRoleOption<P, R>) => RoleAssignability
  notice?: React.ReactNode
  blockedReason: string | null
  /** blockedReason の種類（decideAccess の reason.kind） */
  blockedKind: RestrictionKind | null
  onClose: () => void
  allowedNow: () => boolean
  invite: (input: { email: string; roleId: R }) => Promise<AdminResult<unknown>>
  onInvited: (email: string) => void
  onReauthenticateNeeded: (retry: () => void) => void
  idPrefix: string
}) {
  const { pressProps, pressReason } = useBlockedPress()
  const rolesReady = rolesStatus === "ready"
  const rolePress = useStoppedPress(conceal !== null || !rolesReady)
  const t = usePageText()
  // ロールを選べない間は、送信もできない。理由は、ロールの場所に見える文で示す
  const stopReason = blockedReason ?? (rolesReady ? null : rolesNoticeText(rolesStatus, t))
  const locale = usePageLocale()
  const fields = React.useMemo<FormFields<InviteValues>>(
    () => ({
      email: {
        label: t("メールアドレス"),
        required: true,
        requiredMessage: t(emailMessages.empty),
        normalize: (v) => v.trim().toLowerCase(),
        validate: (v) => {
          const r = checkEmailFormat(v)
          return r.ok ? null : t(emailMessages[r.reason])
        },
      },
      roleId: { label: t("ロール"), required: true, requiredMessage: t("ロールを選んでください") },
    }),
    [t]
  )
  const form = useFormState<InviteValues>({ initialValues: { email: "", roleId: "" }, fields, scopeKey, locale })
  // 照会の結果は、照会を始めたときのスコープにだけ反映する（アンマウントと組織の切り替えの後に、続きの処理を始めない）
  const guard = useScopeGuard(scopeKey)
  const check = React.useRef<(() => Promise<AdminCheckResult<unknown>>) | null>(null)
  const [checking, setChecking] = React.useState(false)
  const [checkText, setCheckText] = React.useState("")
  const [discardOpen, setDiscardOpen] = React.useState(false)
  const unknown = form.status === "unknown"
  const dirty = form.isDirty || unknown
  useUnsavedChanges({ dirty, unknown, saving: form.submitting, label: t("招待"), revision: form.revision, onDiscard: () => form.discard() })

  const save = form.handleSubmit(
    async (values) => {
      if (!allowedNow()) throw new FormSaveError(t("最新の権限では、招待できません。"), "failed")
      const r = await invite({ email: (values.email ?? "").trim().toLowerCase(), roleId: values.roleId as R })
      if (r.outcome === "succeeded") return { status: "success" }
      if (r.outcome === "unknown") {
        check.current = r.check
        throw new FormSaveError(t("応答を受け取れませんでした。招待されている場合があります。「状態を確認」で確かめてください。"), "unknown")
      }
      if (r.reason === "reauthentication") {
        onReauthenticateNeeded(() => void save())
        return { status: "failed", formError: t("この招待には、パスワードの確認が必要です。確認の後に、もう一度送ります。") }
      }
      if (r.fieldErrors) return { status: "invalid", fieldErrors: r.fieldErrors as Partial<Record<keyof InviteValues, string>> }
      return r.reason === "invalid" || r.reason === "precondition" ? { status: "invalid", formError: r.message } : { status: "failed", formError: r.message }
    },
    {
      onBlocked: (blockers) => blockers[0] && focusFormControl(`${idPrefix}-invite-${blockers[0].name}`),
      onSuccess: (saved) => {
        onInvited((saved.email ?? "").trim().toLowerCase())
        onClose()
      },
    }
  )

  const confirmInvited = async () => {
    const c = check.current
    if (!c || checking) return
    const ticket = guard.begin("invite-check")
    setChecking(true)
    setCheckText("")
    try {
      const r = await c()
      if (!guard.isLatest(ticket)) return
      if (r.state === "applied") {
        const email = form.submittedValues?.email ?? form.values.email
        form.resolveUnknown({ saved: true })
        check.current = null
        onInvited(email.trim().toLowerCase())
        onClose()
        return
      }
      check.current = null
      form.resolveUnknown({ saved: false })
      setCheckText(r.state === "rejected" ? t(`招待されていませんでした。${r.message}`) : t("招待されていませんでした。もう一度送れます。"))
    } catch {
      if (guard.isLatest(ticket)) setCheckText(t("確認できませんでした。時間をおいて、もう一度確認してください。"))
    } finally {
      if (guard.isLatest(ticket)) setChecking(false)
      guard.release(ticket)
    }
  }

  const close = () => {
    if (form.submitting) return
    if (dirty) setDiscardOpen(true)
    else onClose()
  }
  const emailId = `${idPrefix}-invite-email`
  const roleError = form.error("roleId")
  // メールアドレスの規則のエラーは、配置を変えずに示す（Item 50。Record Create の会社名と同じ）。Blur で出るため、ロールを押した瞬間
  // （mousedown）に出る。入力欄の下に文を足すと、押しているロールの選択肢が動き、離した位置で別のロールが選ばれるか、何も選ばれない。
  // ラベルの行の終わりの短い文（直し方）、入力欄の中のアイコン、全文は入力欄の説明（sr-only の FieldError）。
  // 規則のエラーかは値で決める（招待の時にサーバーが返したエラーは、入力欄の下に示す）
  const emailError = form.error("email")
  const emailCheck = checkEmailFormat(form.values.email)
  const emailRule = emailError !== null && !emailCheck.ok ? emailCheck.reason : null
  return (
    <>
      <Dialog open unsavedChanges={dirty} onDiscardRequest={() => setDiscardOpen(true)} onOpenChange={(open) => !open && close()}>
        <DialogContent size="default" data-testid={`${idPrefix}-invite-dialog`}>
          <form noValidate onSubmit={(e) => void save(e)} onKeyDown={(e) => submitOnEnter(e, save)} className="contents">
            <DialogHeader>
              <DialogTitle>{t("メンバーを招待")}</DialogTitle>
              <DialogDescription>{t("招待を受け入れると、選んだロールでこの組織に参加します。")}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-6">
              {t(notice && <div className="text-ui text-muted-foreground">{t(notice)}</div>)}
              <Field invalid={!!emailError}>
                <FieldLabelRow status={emailRule && t(emailShort[emailRule])} data-testid={`${idPrefix}-invite-email-label-row`}>
                  <FieldLabel htmlFor={emailId}>{t("メールアドレス")}</FieldLabel>
                </FieldLabelRow>
                <FieldControl invalid={emailRule !== null}>
                  <Input {...form.inputProps("email")} id={emailId} type="email" autoComplete="off" inputMode="email" data-testid={`${idPrefix}-invite-email`} />
                </FieldControl>
                {t(emailError && <FieldError className={emailRule ? "sr-only" : undefined} data-testid={`${idPrefix}-invite-email-error`}>{t(emailError)}</FieldError>)}
              </Field>
              <Field invalid={!!roleError}>
                <FieldSet
                  id={`${idPrefix}-invite-roleId`}
                  render={<RadioGroup value={form.values.roleId} onValueChange={(v) => form.setValue("roleId", v as string, { commit: true })} />}
                >
                  <FieldLegend variant="label">{t("ロール")}</FieldLegend>
                  {/* 開いている間の取得し直しでは、前の一覧を同じ場所に残し、選べない状態にする */}
                  <HeldContent held={conceal !== null || (!rolesReady && (rolesStatus !== "loading" || roles.length === 0))} notice={rolesNotice(rolesStatus, conceal, t)} className="flex flex-col gap-1" {...rolePress}>
                    {t(roles.map((r) => {
                      const a = assignable(r)
                      return (
                        <FieldItem key={r.id} className="items-start" data-testid={`${idPrefix}-invite-role-${r.id}`}>
                          <RadioGroupItem value={r.id} disabled={!a.allowed || !rolesReady} className="mt-3" />
                          <FieldLabel className="flex-col items-start gap-0.5 py-2">
                            <span>{r.name}</span>
                            <span className="text-caption font-normal text-muted-foreground">{a.allowed ? r.description : t(a.reason)}</span>
                          </FieldLabel>
                        </FieldItem>
                      )
                    }))}
                  </HeldContent>
                </FieldSet>
                {t(roleError && <FieldError>{t(roleError)}</FieldError>)}
              </Field>
              {t(form.formError && (
                <Alert variant={unknown ? "warning" : "destructive"} role="alert" data-testid={`${idPrefix}-invite-form-error`}>
                  <AlertDescription>{t(form.formError)}</AlertDescription>
                  {t(unknown && (
                    <AlertAction>
                      <Button type="button" size="sm" variant="secondary" onClick={() => void confirmInvited()} loading={checking} data-testid={`${idPrefix}-invite-check`}>{t("状態を確認")}</Button>
                    </AlertAction>
                  ))}
                </Alert>
              ))}
              <div className="flex flex-col gap-2">
              <p role="status" className="text-ui" data-testid={`${idPrefix}-invite-check-result`}>
                {t(checkText)}
              </p>
              <SaveBlockerNotice
                locale={locale}
                id={`${idPrefix}-invite-notice`}
                blockers={form.blockers}
                hidden={form.submitting || form.composing}
                goal={t("招待できます")}
                detail
                holdWhilePressed
                onFocusField={(name) => focusFormControl(`${idPrefix}-invite-${String(name)}`)}
                data-testid={`${idPrefix}-invite-notice`}
              />
              </div>
            </DialogBody>
            <DialogFooter {...pressProps}>
              {t(stopReason && <BlockedReason id={`${idPrefix}-invite-blocked`} kind={blockedReason ? blockedKind : "pending"} className="basis-full!">{t(stopReason)}</BlockedReason>)}
              {pressReason}
              <Button type="button" variant="secondary" onClick={close} disabled={form.submitting}>{t("キャンセル")}</Button>
              <Button
                type="submit"
                loading={form.submitting}
                disabled={!form.canSubmit || !!stopReason}
                focusableWhenDisabled
                aria-describedby={[`${idPrefix}-invite-notice`, stopReason ? `${idPrefix}-invite-blocked` : null].filter(Boolean).join(" ")}
                data-testid={`${idPrefix}-invite-submit`}
              >{t("招待する")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <DiscardChangesAlert
        title={t("変更を破棄しますか？")}
        description={t(unknown ? "保存されたかを確認できていません。閉じる前に、保存されたかを確かめてください。" : "入力した内容は保存されません。")}
        keepEditingLabel={t("編集を続ける")}
        discardLabel={t("変更を破棄")}
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        unknown={unknown}
        onDiscard={() => {
          setDiscardOpen(false)
          form.discard()
          onClose()
        }}
        data-testid={`${idPrefix}-invite-discard`}
      />
    </>
  )
}
