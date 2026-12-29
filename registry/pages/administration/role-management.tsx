"use client"

import { PageLocaleBoundary, translatePageText, usePageLocale, usePageText, type PageLocale } from "../authentication/page-locale"

import * as React from "react"
import { ArrowLeft } from "lucide-react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldControl, FieldDescription, FieldError, FieldLabel, FieldLabelRow, FieldOptionalMark } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { useIsMobile } from "@/hooks/use-mobile"
import { cn } from "@/lib/utils"
import { decideAccess, presentAction, resolveContentAccess, type AccessResult, type RestrictionKind } from "@/patterns/access"
import { BlockedReason, useBlockedPress } from "@/patterns/blocked-press"
import { AccessState } from "@/patterns/access-state"
import { useBrowseData } from "@/patterns/browse-data"
import { ConfirmActionDialog, useShownContent } from "@/patterns/confirm-action"
import { DataRefreshIndicator, DataRegionError } from "@/patterns/data-states"
import { FormActions, SaveBlockerNotice, focusFormControl } from "@/patterns/form-layout"
import { FormSaveError, submitOnEnter, useFormState, type FormFields } from "@/patterns/form-state"
import { RecheckReturn } from "@/patterns/list-detail"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { RestrictedAction, RestrictionNotice } from "@/patterns/restricted-action"
import { useNavigationGuard, useUnsavedChanges } from "@/patterns/unsaved-changes"
import { useScopeGuard, type ScopeSnapshot } from "@/patterns/scope-guard"

import {
  administrationRestrictionText,
  OperationStatus,
  PermissionChanges,
  PermissionMatrix,
  ReauthenticateDialog,
  orderPermissions,
  permissionLabelOf,
  requirementMessages,
  useAdminOperations,
  type AdminCheckResult,
  type AdminResult,
  type PermissionCatalog,
  type PermissionGrantSource,
  type ReauthenticateHandler,
} from "./administration-parts"

// Flow Design Pages / Administration：Role Management（ロールの一覧 → 対象の詳細 → 権限の確認と編集）。
// 定義と判断基準：docs/web/pages/role-management.md
//
// - ロールの名前だけでなく、実際にできる操作を、業務の領域 × 操作の Matrix で示す。存在しない権限の選択肢は出さない。
// - 標準のロール（読み取り専用）と、組織が作ったロール（変更できる）を区別する。継承した権限は、継承元とともに示し、ここでは外せない。
// - ロールのモデル（権限の一覧、前提の権限、継承）は製品のデータである。前提の権限を満たさない組み合わせは保存できない
//   （表示の検証。製品のバックエンドも拒否する）。
// - 権限の変更は、影響を受けるメンバーの人数と名前、できるようになる操作とできなくなる操作を示して確認する。
//   確認の後で影響を受けるメンバーが変わった場合は（人数が同じでも）、確認し直す（impactKey）。
// - 使用中のロールの削除は、移行先のロールを選んだ場合だけ行う。
// - 編集中に、ほかのロールや表示に切り替える場合は、未保存の変更を確かめる（useNavigationGuard）。

// ---------------------------------------------------------------- 型（製品が渡すデータ）

export type RoleItem<P extends string = string, R extends string = string> = {
  id: R
  name: string
  description: string
  /** system：標準のロール（読み取り専用）。custom：組織が作ったロール（変更できる） */
  kind: "system" | "custom"
  /** 所有者のロール（すべての権限を持つ。組織に 1 人以上必要） */
  isOwner: boolean
  /** 実際に持つ権限（明示的な付与と、継承した権限の両方） */
  permissions: readonly P[]
  /** 権限ごとの付与の由来。渡さない権限は明示的な付与。継承した権限は、このロールでは外せない */
  sources?: Partial<Record<P, PermissionGrantSource>>
  /** このロールのメンバー（利用を停止した人を含む）と、招待中の人数 */
  memberCount: number
  pendingInvitations: number
  /** 操作する人が、このロールを持っている（自分のロールは変更できない） */
  isOwnRole: boolean
  version: number
}

/** 英語の件数（"1 member"、"2 members"）。1 件だけ単数形にする */
function englishCount(count: number, noun: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? noun : `${noun}s`}`
}

/** System names are product copy. Custom names and descriptions are user input. */
function roleName(role: RoleItem, locale: PageLocale): string {
  return role.kind === "system" ? translatePageText(locale, role.name) : role.name
}

function roleDescription(role: RoleItem, locale: PageLocale): string {
  return role.kind === "system" ? translatePageText(locale, role.description) : role.description
}

function displaySources<P extends string, R extends string>(
  sources: RoleItem<P, R>["sources"],
  roles: readonly RoleItem<P, R>[],
  locale: PageLocale
): RoleItem<P, R>["sources"] {
  if (locale === "ja" || !sources) return sources
  return Object.fromEntries((Object.keys(sources) as P[]).map((permission) => {
    const source = sources[permission]
    return [
      permission,
      source?.source === "inherited"
        ? { ...source, from: roles.find((role) => role.name === source.from && role.kind === "system")
            ? translatePageText(locale, source.from)
            : source.from }
        : source,
    ]
  })) as RoleItem<P, R>["sources"]
}

/**
 * 権限を変えた場合の影響。impactKey は、影響を受けるメンバーの集合を表す（人数が同じでも、対象が変われば変わる）。値が変わると、確認の
 * Dialog は確かめ直しを求める。ロールの版は含めない（説明だけの変更で、見える違いのない知らせが出る。版は expectedVersion で送る）
 */
export type RoleImpactPreview<P extends string = string> = { memberCount: number; memberNames: readonly string[]; impactKey: string; added: readonly P[]; removed: readonly P[] }

export type RoleFormValues<P extends string = string> = { name: string; description: string; permissions: P[] }

export type RoleActions<P extends string = string, R extends string = string> = {
  impact: (input: { roleId: R; permissions: P[] }, context: { signal: AbortSignal }) => Promise<RoleImpactPreview<P>>
  create: (values: RoleFormValues<P>) => Promise<AdminResult<{ id: R }>>
  /**
   * 変更。expectedImpactKey を渡すと、確認した後で影響を受けるメンバーが変わった変更を、バックエンドが拒否する
   * （rejected の reason が conflict、code が impact-changed）
   */
  update: (input: { roleId: R; expectedVersion: number; expectedImpactKey?: string; patch: Partial<RoleFormValues<P>> }) => Promise<AdminResult<{ id: R }>>
  /** 削除。使用中のロールは、移行先（reassignTo）を指定した場合だけ削除できる */
  delete: (input: { roleId: R; expectedVersion: number; reassignTo?: R }) => Promise<AdminResult<{ reassignedMembers: number }>>
}

export type RoleSelection<R extends string = string> = { roleId: R | null; mode: "view" | "edit" | "new" }

export type RoleManagementProps<P extends string = string, F extends string = string, R extends string = string> = {
  locale?: "ja" | "en"
  organizationName: string
  access: AccessResult<P, F>
  /** 閲覧と管理に必要な権限。feature は、ロールの作成と変更に必要な契約プランの機能（ない場合は省略） */
  permissions: { view: P; manage: P; feature?: F }
  scopeKey: string
  dataScopeKey: string
  catalog: PermissionCatalog<P>
  fetchRoles: (context: { signal: AbortSignal }) => Promise<readonly RoleItem<P, R>[]>
  actions: RoleActions<P, R>
  onReauthenticate: ReauthenticateHandler
  reauthenticateHint?: React.ReactNode
  /** 変わったら、取得し直す（ほかの人の変更の知らせ） */
  refreshToken?: string | number
  /** 選んでいるロールと表示（製品が URL の条件と同期する） */
  selection: RoleSelection<R>
  /** 選択と表示を変える。編集中の未保存の変更は、Page が確かめてから呼ぶ */
  onSelectionChange: (next: RoleSelection<R>) => void
  /** このロールのメンバーの一覧を開く（Member Management） */
  onOpenMembers?: (roleId: R) => void
  /** 削除の移行先に選べるか（製品の規則：所有者のロール、自分が持たない権限を含むロールなど）。最終の判断はバックエンドが行う */
  canAssign?: (role: RoleItem<P, R>) => { allowed: true } | { allowed: false; reason: string }
  availability?: { connectivity?: "online" | "offline" | "unconfirmed"; service?: "available" | "unavailable" }
  /** ロールの名前と説明の文字数の上限（製品の値。省略すると 40 と 200） */
  limits?: { name: number; description: number }
  idPrefix?: string
}

/** 入力の上限の既定（製品の値は limits で渡す） */
const defaultLimits = { name: 40, description: 200 }

export function RoleManagement<P extends string, F extends string, R extends string>(props: RoleManagementProps<P, F, R>) {
  return <PageLocaleBoundary locale={props.locale}><RoleManagementContent {...props} /></PageLocaleBoundary>
}

function RoleManagementContent<P extends string, F extends string, R extends string>(props: RoleManagementProps<P, F, R>) {
  const t = usePageText()
  const locale = usePageLocale()
  const { organizationName, access, permissions, scopeKey, dataScopeKey, selection, onSelectionChange, idPrefix = "roles" } = props
  const mobile = useIsMobile()
  const guard = useNavigationGuard()
  const view = resolveContentAccess(access, { view: [permissions.view], edit: [permissions.manage] })
  // 画面の構造（操作の配置）は、確認中も前の権限で決める。保護された情報（ロールの内容）は、確認中は表示しない
  const structure = resolveContentAccess(access, { view: [permissions.view], edit: [permissions.manage], sensitivity: "public-structure" })
  const concealed = view.mode === "pending"
  const requirement = { permissions: [permissions.manage], feature: permissions.feature, connectivity: props.availability?.connectivity, service: props.availability?.service }
  const operations = useAdminOperations(scopeKey)
  const manageDecision = decideAccess(access, { ...requirement, pending: operations.blockedReason !== null })
  const createPresentation = presentAction(decideAccess(access, requirement), { relevance: "admin" })
  const label = permissionLabelOf(props.catalog)
  const reasonText = (d: ReturnType<typeof decideAccess<P, F>>) =>
    d.allowed ? null : operations.blockedReason && d.reason.kind === "pending" ? t(operations.blockedReason) : administrationRestrictionText(d.reason, locale, { permission: label, feature: () => "ロールの作成と変更" })

  const roles = useBrowseData<string, readonly RoleItem<P, R>[]>({
    query: "roles",
    queryKey: JSON.stringify(["roles", props.refreshToken ?? 0]),
    scopeKey: dataScopeKey,
    enabled: structure.mode === "edit" || structure.mode === "read-only",
    fetcher: (_q, { signal }) => props.fetchRoles({ signal }),
    discardOnError: () => true,
  })
  const list = roles.data ?? []
  const editingMode = selection.mode === "edit" || selection.mode === "new"
  // 選んでいるロール。広い画面で選んでいない場合は、最初のロールを示す（URL は変えない）
  const selectedId = selection.roleId ?? (mobile || selection.mode === "new" ? null : (list[0]?.id ?? null))
  const found = selectedId ? (list.find((r) => r.id === selectedId) ?? null) : null
  // 編集中に、認可の変更でロールを取得し直している間も、編集中の入力を保つ（最後に表示したロールで、編集の画面を作り直さない）
  const [lastRole, setLastRole] = React.useState<RoleItem<P, R> | null>(null)
  React.useEffect(() => {
    if (found) setLastRole(found)
  }, [found])
  const reloading = roles.status === "loading" || roles.status === "idle"
  // 取得し直しの失敗でも、編集中の入力を捨てない（編集の画面を残し、取得の失敗を上に示す）
  const fetchFailed = roles.status === "error" && !roles.data
  const selected = found ?? ((reloading || fetchFailed) && selection.mode === "edit" && lastRole?.id === selectedId ? lastRole : null)

  // ---------------------------------------------------------------- 表示を切り替えた後のフォーカス
  // 押した操作（編集、キャンセル、保存、ロールの選択）が、切り替えで描画されなくなる。切り替えた先の見出しへフォーカスを移す
  // （URL の条件の変更（replaceParams）では、枠と App Shell はフォーカスを動かさない。reference-contract 11 章）
  const pageRef = React.useRef<HTMLDivElement>(null)
  const content = React.useRef<HTMLDivElement>(null)
  const focusRequest = React.useRef(false)
  const select = (next: RoleSelection<R>) => {
    focusRequest.current = true
    onSelectionChange(next)
  }
  React.useEffect(() => {
    if (!focusRequest.current) return
    const root = content.current
    // 詳細を表示している場合は、詳細の見出し（まだ描画されていなければ、描画されるまで待つ）。一覧だけの場合は、一覧の見出し
    const detail = root?.querySelector<HTMLElement>(`[data-testid="${idPrefix}-detail"]`)
    const target = detail ? detail.querySelector<HTMLElement>("[data-focus-target]") : root?.querySelector<HTMLElement>(`[data-testid="${idPrefix}-list"] [data-focus-target]`)
    if (!target) return
    focusRequest.current = false
    // 利用者が、切り替えの間に自分でフォーカスを移した場合は、奪わない
    const active = document.activeElement
    if (active && active !== document.body && root?.contains(active) === false) return
    target.focus()
  }, [idPrefix, selection.roleId, selection.mode, selected?.id, roles.status])

  /** 選択と表示を変える。編集中の未保存の変更は、確かめてから変える */
  const change = (next: RoleSelection<R>) => {
    guard.confirmNavigation(() => select(next))
  }

  // 再認証の Dialog の状態は、開いたときのスコープと世代と組で持つ（A → B → A で、最初の A の Dialog を戻さない）
  const [reauth, setReauth] = React.useState<{ snapshot: ScopeSnapshot; action: string; retry: () => void } | null>(null)
  const reauthNow = reauth && operations.isCurrent(reauth.snapshot) ? reauth : null

  const showList = !mobile || (selection.roleId === null && selection.mode !== "new")
  const showDetail = !mobile || selection.roleId !== null || selection.mode === "new"

  return (
    <PageLayout ref={pageRef} width="wide" data-testid={idPrefix} data-scope={scopeKey}>
      <RecheckReturn
        checking={view.mode === "pending" && view.status !== "stale" && view.status !== "error"}
        unverified={view.mode === "pending" && (view.status === "stale" || view.status === "error")}
        hidden={concealed || reloading}
        conditions={JSON.stringify([selection.roleId, selection.mode])}
        root={pageRef}
      />
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{locale === "en" ? "Roles" : "ロール"}</PageHeaderTitle>
          {/* 見出し（ロール）に、対象の組織の名前だけを添える（一覧の内容は、見出しと表で分かる） */}
          <PageHeaderDescription data-testid={`${idPrefix}-organization`}>{t(organizationName)}</PageHeaderDescription>
        </PageHeaderContent>
        {t(createPresentation.mode !== "hidden" && structure.mode !== "hidden" && !editingMode && !(mobile && !showList) && (
          <PageHeaderActions>
            <RestrictedAction className="items-end" presentation={createPresentation} reason={t(createPresentation.mode === "disabled" ? reasonText(decideAccess(access, requirement)) : undefined)}>
              {t((control) => (
                <Button {...control} onClick={() => change({ roleId: null, mode: "new" })} data-testid={`${idPrefix}-create`}>{t("ロールを作成")}</Button>
              ))}
            </RestrictedAction>
          </PageHeaderActions>
        ))}
      </PageHeader>

      {t(view.mode === "hidden" ? (
        <AccessState kind="forbidden" headingLevel={2} title={t("このページを表示する権限がありません")} description={t("ロールを表示する権限がありません。必要な場合は、組織の管理者に依頼してください。")} data-testid={`${idPrefix}-forbidden`} />
      ) : view.mode === "pending" && (view.status === "loading" || view.status === "error") ? (
        view.status === "error" ? (
          <DataRegionError title={t("権限を確認できませんでした")} description={t("確認できるまで、ロールを表示しません。")} onRetry={access.reload} retryLabel={t("権限を再確認")} data-testid={`${idPrefix}-access-error`} />
        ) : (
          <p className="text-ui text-muted-foreground" aria-busy="true" data-testid={`${idPrefix}-access-pending`}>{t("権限を確認しています")}</p>
        )
      ) : fetchFailed && !editingMode ? (
        <DataRegionError title={t("ロールを取得できませんでした")} description={t("時間をおいて、もう一度お試しください。")} onRetry={roles.reload} retryLabel={t("再試行")} data-testid={`${idPrefix}-error`} />
      ) : (
        <div className="flex min-w-0 flex-col gap-6">
          {/* 最新の権限を確認している間は、ロールの内容を表示しない。編集中の入力は保つ（内容を hidden にして、作り直さない） */}
          {t(concealed &&
            (view.mode === "pending" && view.status === "stale" ? (
              <DataRegionError title={t("最新の権限を確認できませんでした")} description={t("確認できるまで、ロールを表示しません。")} onRetry={access.reload} retryLabel={t("権限を再確認")} data-testid={`${idPrefix}-access-error`} />
            ) : (
              <p className="text-ui text-muted-foreground" aria-busy="true" data-testid={`${idPrefix}-access-pending`}>{t("最新の権限を確認しています")}</p>
            )))}
          <OperationStatus operations={operations} idPrefix={idPrefix} />
          {t(roles.refreshFailed && <DataRegionError variant="warning" title={t("最新のロールを取得できませんでした")} description={t("前に取得した内容を表示しています。")} onRetry={roles.reload} retryLabel={t("再試行")} />)}
          {t(fetchFailed && editingMode && (
            <DataRegionError variant="warning" title={t("最新のロールを取得できませんでした")} description={t("編集中の内容は残っています。")} onRetry={roles.reload} retryLabel={t("再試行")} data-testid={`${idPrefix}-refresh-error`} />
          ))}
          <div ref={content} hidden={concealed} className="@container min-w-0">
            {/* 文字を拡大して 2 列に収まらない場合は、一覧の下に詳細を置く */}
            <div className="grid min-w-0 gap-x-12 gap-y-8 @[26rem]:md:grid-cols-[16rem_minmax(0,1fr)]">
            {t(showList && (
              <RoleList
                roles={list}
                loading={roles.status === "loading" || roles.status === "idle"}
                refreshing={roles.status === "refreshing"}
                selectedId={selection.mode === "new" ? null : selectedId}
                onSelect={(id) => change({ roleId: id, mode: "view" })}
                idPrefix={idPrefix}
              />
            ))}
            {t(showDetail && (
              <div className="min-w-0" data-testid={`${idPrefix}-detail`}>
                {t(mobile && (
                  <Button variant="ghost" size="sm" className="mb-4 -ms-2" onClick={() => change({ roleId: null, mode: "view" })} data-testid={`${idPrefix}-back`}>
                    <ArrowLeft />{t("ロールの一覧")}</Button>
                ))}
                {t(selection.mode === "new" ? (
                  <RoleEditor
                    key={`${scopeKey}:new`}
                    {...props}
                    role={null}
                    roles={list}
                    canSave={manageDecision.allowed}
                    blockedReason={reasonText(manageDecision)}
                    blockedKind={manageDecision.allowed ? null : manageDecision.reason.kind}
                    operations={operations}
                    concealed={concealed}
                    onDone={(id) => select({ roleId: id, mode: "view" })}
                    onCancel={() => change({ roleId: null, mode: "view" })}
                    idPrefix={idPrefix}
                  />
                ) : !selected && reloading ? (
                  <div className="flex flex-col gap-4" aria-busy="true">
                    <Skeleton className="h-7 w-48" />
                    <Skeleton className="h-4 w-80" />
                    <Skeleton className="h-64 w-full" />
                    <span className="sr-only">{t("読み込み中")}</span>
                  </div>
                ) : !selected ? (
                  <AccessState
                    kind="not-found"
                    headingLevel={2}
                    title={t("ロールが見つかりません")}
                    description={t("削除された場合や、表示する権限がない場合も、このように表示されます。")}
                    actions={
                      list.length > 0 ? (
                        <Button variant="outline" onClick={() => onSelectionChange({ roleId: list[0].id, mode: "view" })}>
                          {locale === "en" ? `View ${roleName(list[0], locale)}` : `${list[0].name}を表示`}</Button>
                      ) : undefined
                    }
                    data-testid={`${idPrefix}-not-found`}
                  />
                ) : (
                  <RoleDetail
                    key={`${scopeKey}:${selected.id}`}
                    {...props}
                    role={selected}
                    roles={list}
                    editing={selection.mode === "edit"}
                    canManage={structure.mode === "edit"}
                    manageDecision={manageDecision}
                    blockedReason={reasonText(manageDecision)}
                    blockedKind={manageDecision.allowed ? null : manageDecision.reason.kind}
                    operations={operations}
                    onEdit={() => change({ roleId: selected.id, mode: "edit" })}
                    onCancelEdit={() => change({ roleId: selected.id, mode: "view" })}
                    concealed={concealed}
                    onSaved={() => {
                      roles.reload()
                      select({ roleId: selected.id, mode: "view" })
                    }}
                    onDeleted={() => {
                      roles.reload()
                      select({ roleId: null, mode: "view" })
                    }}
                    onReload={roles.reload}
                    restrictedNow={() => {
                      if (operations.blockedReason) return operations.blockedReason
                      const d = decideAccess(access.latest(), requirement)
                      return d.allowed ? null : `${administrationRestrictionText(d.reason, locale, { permission: label, feature: () => "ロールの作成と変更" })}${locale === "en" ? "." : "。"}`
                    }}
                    // 再認証の後の続きも、実行の直前に最新の認可で判断し直す
                    onReauthenticateNeeded={(action, retry) => {
                      const snapshot = operations.capture()
                      setReauth({
                        snapshot,
                        action,
                        retry: () => {
                          const d = decideAccess(access.latest(), requirement)
                          if (d.allowed) retry()
                          else operations.announce("alert", `${administrationRestrictionText(d.reason, locale, { permission: label, feature: () => "ロールの作成と変更" })}${locale === "en" ? "." : "。"}`)
                        },
                      })
                    }}
                    idPrefix={idPrefix}
                  />
                ))}
              </div>
            ))}
            </div>
          </div>
        </div>
      ))}
      <ReauthenticateDialog
        open={reauthNow !== null}
        onOpenChange={(open) => !open && setReauth(null)}
        onReauthenticate={props.onReauthenticate}
        onConfirmed={() => reauthNow?.retry()}
        action={reauthNow?.action ?? ""}
        hint={t(props.reauthenticateHint)}
        idPrefix={idPrefix}
      />
    </PageLayout>
  )
}

// ---------------------------------------------------------------- ロールの一覧

function RoleList<P extends string, R extends string>({
  roles,
  loading,
  refreshing,
  selectedId,
  onSelect,
  idPrefix,
}: {
  roles: readonly RoleItem<P, R>[]
  loading: boolean
  refreshing: boolean
  selectedId: R | null
  onSelect: (id: R) => void
  idPrefix: string
}) {
  const t = usePageText()
  const locale = usePageLocale()
  return (
    <nav aria-label={t("ロールの一覧")} className="flex min-w-0 flex-col gap-2" data-testid={`${idPrefix}-list`}>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h2 tabIndex={-1} data-focus-target className="text-ui font-medium text-muted-foreground outline-none">
          {t(loading ? "ロール" : `ロール（${roles.length}）`)}
        </h2>
        <DataRefreshIndicator active={refreshing}>{t("更新中")}</DataRefreshIndicator>
      </div>
      {t(loading ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {t([0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          )))}
          <span className="sr-only">{t("読み込み中")}</span>
        </div>
      ) : (
        <ul className="flex flex-col gap-1">
          {t(roles.map((r) => {
            const current = r.id === selectedId
            return (
              <li key={r.id}>
                <button
                  type="button"
                  // Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす
                  tabIndex={0}
                  onClick={() => onSelect(r.id)}
                  aria-current={current ? "true" : undefined}
                  className={cn(
                    "flex min-h-12 w-full flex-col items-start gap-0.5 rounded-md px-3 py-2 text-left outline-none focus-visible:focus-ring",
                    "hover:bg-accent",
                    current && "bg-accent"
                  )}
                  data-testid={`${idPrefix}-item-${r.id}`}
                >
                  <span className="text-ui font-medium [overflow-wrap:anywhere]">{roleName(r, locale)}</span>
                  <span className="text-caption text-muted-foreground">
                    {locale === "en"
                      ? `${r.kind === "system" ? "Standard" : "Organization-created"} · ${englishCount(r.memberCount, "member")}`
                      : `${r.kind === "system" ? "標準" : "組織が作成"}・${r.memberCount}人`}</span>
                </button>
              </li>
            )
          }))}
        </ul>
      ))}
    </nav>
  )
}

// ---------------------------------------------------------------- ロールの詳細

type DetailProps<P extends string, F extends string, R extends string> = RoleManagementProps<P, F, R> & {
  concealed?: boolean
  /** 実行の直前の、最新の認可での判断。許可されない場合は理由の文（許可される場合は null） */
  restrictedNow: () => string | null
  role: RoleItem<P, R>
  roles: readonly RoleItem<P, R>[]
  editing: boolean
  canManage: boolean
  manageDecision: ReturnType<typeof decideAccess<P, F>>
  blockedReason: string | null
  /** blockedReason の種類（decideAccess の reason.kind）。見える文にするかは、BlockedReason と ConfirmActionDialog が決める */
  blockedKind: RestrictionKind | null
  operations: ReturnType<typeof useAdminOperations>
  onEdit: () => void
  onCancelEdit: () => void
  onSaved: () => void
  onDeleted: () => void
  onReload: () => void
  onReauthenticateNeeded: (action: string, retry: () => void) => void
  idPrefix: string
}

function RoleDetail<P extends string, F extends string, R extends string>(props: DetailProps<P, F, R>) {
  const t = usePageText()
  const locale = usePageLocale()
  const { role, roles, catalog, canManage, manageDecision, blockedReason, blockedKind, operations, onOpenMembers, idPrefix } = props
  const { pressProps, pressReason } = useBlockedPress()
  const [deletingFrom, setDeletingFrom] = React.useState<ScopeSnapshot | null>(null)
  const deleting = deletingFrom !== null && operations.isCurrent(deletingFrom)
  const setDeleting = (open: boolean) => setDeletingFrom(open ? operations.capture() : null)
  // 変更できない理由（ロールの性質）。権限と接続の理由（blockedReason）とは別に示す
  const fixedReason = role.kind === "system" ? t("標準のロールは変更できません。") : role.isOwnRole ? t("自分が持っているロールは変更できません。ほかの管理者に依頼してください。") : null
  const editable = canManage && fixedReason === null

  if (props.editing && editable) {
    return (
      <RoleEditor
        key={`${props.scopeKey}:${role.id}:edit`}
        {...props}
        role={role}
        canSave={manageDecision.allowed}
        onDone={() => props.onSaved()}
        onCancel={props.onCancelEdit}
      />
    )
  }

  const inUse = role.memberCount + role.pendingInvitations
  return (
    <section aria-labelledby={`${idPrefix}-role-title`} className="flex min-w-0 flex-col gap-8" data-role={role.id} data-kind={role.kind}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id={`${idPrefix}-role-title`} tabIndex={-1} data-focus-target className="text-section outline-none [overflow-wrap:anywhere]">
              {roleName(role, locale)}
            </h2>
            <p className="text-ui text-muted-foreground" data-testid={`${idPrefix}-role-kind`}>
              {t(role.kind === "system" ? "標準のロール（変更できません）" : "組織が作ったロール")}
            </p>
          </div>
          {t(canManage && role.kind === "custom" && (
            <div className="flex flex-wrap items-start gap-2" {...pressProps}>
              <Button variant="secondary" disabled={!editable || !manageDecision.allowed} focusableWhenDisabled aria-describedby={fixedReason ?? blockedReason ? `${idPrefix}-role-reason` : undefined} onClick={props.onEdit} data-testid={`${idPrefix}-edit`}>{t("編集")}</Button>
              <Button variant="ghost" className="text-destructive" disabled={!editable || !manageDecision.allowed} focusableWhenDisabled aria-describedby={fixedReason ?? blockedReason ? `${idPrefix}-role-reason` : undefined} onClick={() => setDeleting(true)} data-testid={`${idPrefix}-delete`}>{t("削除")}</Button>
            </div>
          ))}
        </div>
        {t(role.description && <p className="max-w-[40rem] text-body [word-break:auto-phrase]">{roleDescription(role, locale)}</p>)}
        {pressReason}
        {t(canManage && role.kind === "custom" && (fixedReason ?? blockedReason) && (
          <BlockedReason id={`${idPrefix}-role-reason`} kind={fixedReason ? null : blockedKind} data-testid={`${idPrefix}-role-reason`}>
            {t(fixedReason ?? blockedReason)}
          </BlockedReason>
        ))}
        {t(props.editing && !editable && (
          <RestrictionNotice title={t("このロールは変更できません")} description={t(fixedReason ?? (canManage ? "" : "ロールの変更には、ロールを管理する権限が必要です。"))} data-testid={`${idPrefix}-not-editable`} />
        ))}
      </div>

      <dl className="flex flex-wrap gap-x-10 gap-y-3 text-ui" data-testid={`${idPrefix}-role-usage`}>
        <div className="flex flex-col gap-0.5">
          {/* 「メンバー」はロールの名前（Member）にも使うため、英語の見出しは複数形をここで決める */}
          <dt className="text-muted-foreground">{locale === "en" ? "Members" : "メンバー"}</dt>
          <dd className="flex min-h-6 flex-wrap items-center gap-x-3 tabular-nums">
            {locale === "en" ? englishCount(role.memberCount, "member") : `${role.memberCount}人`}{t(onOpenMembers && role.memberCount > 0 && (
              <Button variant="link" size="sm" className="h-auto p-0" onClick={() => onOpenMembers(role.id)} data-testid={`${idPrefix}-open-members`}>{t("メンバーを見る")}</Button>
            ))}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t("招待中")}</dt>
          <dd className="flex min-h-6 items-center tabular-nums">{locale === "en" ? englishCount(role.pendingInvitations, "invitation") : `${role.pendingInvitations}件`}</dd>
        </div>
      </dl>

      <section aria-labelledby={`${idPrefix}-matrix-title`} className="flex min-w-0 flex-col gap-4">
        <h3 id={`${idPrefix}-matrix-title`} className="text-heading">{t("できる操作")}</h3>
        <PermissionMatrix
          catalog={catalog}
          granted={role.permissions}
          sources={displaySources(role.sources, roles, locale)}
          mode="view"
          caption={locale === "en" ? `Permissions granted by ${roleName(role, locale)}` : `${role.name}のロールでできる操作`}
          idPrefix={`${idPrefix}-view`}
          data-testid={`${idPrefix}-matrix`}
        />
      </section>

      {t(deleting && (
        <DeleteRoleDialog
          role={role}
          roles={roles}
          catalog={catalog}
          inUse={inUse}
          blockedReason={blockedReason}
          blockedKind={blockedKind}
          canAssign={props.canAssign}
          onClose={() => setDeleting(false)}
          onConfirm={async (reassignTo) => {
            // 実行の直前に、最新の認可で判断し直す
            const reason = props.restrictedNow()
            if (reason) return { error: reason }
            const from = deletingFrom
            const run = () =>
              operations.run(
                `delete:${role.id}`,
                locale === "en" ? `deletion of role ${roleName(role, locale)}` : "ロールの削除",
                () => props.actions.delete({ roleId: role.id, expectedVersion: role.version, reassignTo: reassignTo ?? undefined }),
                {
                  success: (v) => locale === "en"
                    ? v.reassignedMembers > 0 ? `Role "${roleName(role, locale)}" has been deleted. ${v.reassignedMembers} people migrated` : `Role "${roleName(role, locale)}" has been deleted`
                    : v.reassignedMembers > 0 ? `ロール「${role.name}」を削除しました。${v.reassignedMembers}人を移行しました` : `ロール「${role.name}」を削除しました`,
                  onSucceeded: props.onDeleted,
                  onApplied: props.onDeleted,
                },
                from ?? undefined
              )
            const result = await run()
            if (!result || result.outcome === "succeeded") return
            if (result.outcome === "unknown") return { unknown: "応答を受け取れませんでした。削除されている場合があります。閉じた後に「状態を確認」で確かめてください。" }
            if (result.reason === "reauthentication") {
              setDeleting(false)
              // 再認証の後の続き。拒否された場合は、画面の上に理由を示す（もう一度再認証が必要な場合も、同じ続きを使う）
              const retry = () => {
                void run().then((r) => {
                  if (r?.outcome !== "rejected") return
                  if (r.reason === "reauthentication") props.onReauthenticateNeeded("ロールの削除", retry)
                  else {
                    if (r.reason === "conflict" || r.reason === "not-found") props.onReload()
                    operations.announce("alert", `ロールを削除できませんでした。${r.message}`)
                  }
                })
              }
              props.onReauthenticateNeeded("ロールの削除", retry)
              return
            }
            if (result.reason === "conflict" || result.reason === "not-found") props.onReload()
            return { error: result.message }
          }}
          idPrefix={idPrefix}
        />
      ))}
    </section>
  )
}

function DeleteRoleDialog<P extends string, R extends string>({
  role,
  roles,
  catalog,
  inUse,
  blockedReason,
  blockedKind,
  canAssign,
  onClose,
  onConfirm,
  idPrefix,
}: {
  canAssign?: (role: RoleItem<P, R>) => { allowed: true } | { allowed: false; reason: string }
  role: RoleItem<P, R>
  roles: readonly RoleItem<P, R>[]
  catalog: PermissionCatalog<P>
  inUse: number
  blockedReason: string | null
  /** blockedReason の種類（decideAccess の reason.kind）。見える文にするかは、BlockedReason と ConfirmActionDialog が決める */
  blockedKind: RestrictionKind | null
  onClose: () => void
  onConfirm: (reassignTo: R | null) => Promise<{ error: string } | { unknown: string } | void>
  idPrefix: string
}) {
  const t = usePageText()
  const locale = usePageLocale()
  const [target, setTarget] = React.useState<R | null>(null)
  const candidates = roles.filter((r) => r.id !== role.id)
  const next = candidates.find((r) => r.id === target)
  const needsTarget = inUse > 0
  const assign = (r: RoleItem<P, R>) => canAssign?.(r) ?? { allowed: true as const }
  const nextCheck = next ? assign(next) : null
  const blocked = blockedReason ?? (needsTarget && !next ? t("移行先のロールを選んでください") : nextCheck && !nextCheck.allowed ? nextCheck.reason : null)
  const added = next ? next.permissions.filter((p) => !role.permissions.includes(p)) : []
  const removed = next ? role.permissions.filter((p) => !next.permissions.includes(p)) : []
  // 移行先の選択は、対象の変更ではない（実行のボタンの名前に示す）。選んだ移行先の名前か、増減する操作が変わった場合だけ数える
  const nextShown = useShownContent(target ?? "", next ? JSON.stringify([roleName(next, locale), [...added].sort(), [...removed].sort()]) : null)
  return (
    <ConfirmActionDialog
      open
      cancelLabel={t("キャンセル")}
      changedAcknowledgeLabel={t("変更後の内容を確かめました")}
      closeLabel={t("閉じる")}
      unknownFallbackMessage={t("実行されたかを確かめられていません。最新の状態を確かめてから、必要な場合だけもう一度実行してください。")}
      confirmationMismatchMessage={t("入力した文字が一致していません")}
      formatResultMessage={t}
      changedNotice={t("表示している間に、対象か内容が変わりました。変更後の内容を確かめてください。")}
      onOpenChange={(open) => !open && onClose()}
      variant="destructive"
      title={locale === "en" ? `Do you want to delete role "${roleName(role, locale)}"?` : `ロール「${role.name}」を削除しますか？`}
      description={
        t(needsTarget
          ? `このロールは${[role.memberCount > 0 ? ` ${role.memberCount}人のメンバー` : "", role.pendingInvitations > 0 ? ` ${role.pendingInvitations}件の招待` : ""].filter(Boolean).join("と")}で使われています。移行先のロールに移してから削除します。削除は取り消せません。`
          : "このロールを使っているメンバーと招待はありません。削除は取り消せません。")
      }
      confirmLabel={needsTarget && next ? locale === "en" ? `Migrate to ${roleName(next, locale)} and remove role` : `${next.name}に移行してロールを削除` : t("ロールを削除")}
      // 対象のロール、名前、使用している人数、選んだ移行先の内容が変われば確かめ直す。版は含めない（説明だけの変更では、示しているものが
      // 変わらない。削除の要求は、いまの版を送り、サーバーが確かめる）
      operationKey={JSON.stringify(["delete", role.id])}
      targetKey={JSON.stringify([role.id, roleName(role, locale), role.memberCount, role.pendingInvitations, nextShown.changes])}
      blockedReasonKind={blockedReason !== null ? blockedKind : null}
      blockedReason={t(blocked ?? undefined)}
      onConfirm={() => onConfirm(needsTarget ? target : null)}
      data-testid={`${idPrefix}-delete-dialog`}
    >
      {t(needsTarget && (
        <div className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-reassign`}>{t("移行先のロール")}</FieldLabel>
            <Select items={candidates.map((r) => ({ value: r.id, label: roleName(r, locale) }))} value={target} onValueChange={(v) => setTarget(v as R | null)}>
              <SelectTrigger id={`${idPrefix}-reassign`} className="w-full sm:max-w-72" data-testid={`${idPrefix}-reassign`}>
                <SelectValue placeholder={t("選んでください")} />
              </SelectTrigger>
              <SelectContent>
                {t(candidates.map((r) => (
                  <SelectItem key={r.id} value={r.id} disabled={!assign(r).allowed}>
                    {roleName(r, locale)}
                    {t(!assign(r).allowed && <span className="text-muted-foreground">（{t((assign(r) as { reason: string }).reason)}）</span>)}
                  </SelectItem>
                )))}
              </SelectContent>
            </Select>
          </Field>
          {t(next && <PermissionChanges catalog={catalog} added={added} removed={removed} emptyText={t("移行しても、できる操作は変わりません")} data-testid={`${idPrefix}-reassign-changes`} />)}
        </div>
      ))}
    </ConfirmActionDialog>
  )
}

// ---------------------------------------------------------------- 作成と編集

type EditorProps<P extends string, F extends string, R extends string> = RoleManagementProps<P, F, R> & {
  /** 最新の権限を確認している（影響を受けるメンバーの名前を示さない） */
  concealed?: boolean
  role: RoleItem<P, R> | null
  roles: readonly RoleItem<P, R>[]
  canSave: boolean
  blockedReason: string | null
  /** blockedReason の種類（decideAccess の reason.kind）。見える文にするかは、BlockedReason と ConfirmActionDialog が決める */
  blockedKind: RestrictionKind | null
  operations: ReturnType<typeof useAdminOperations>
  onDone: (id: R) => void
  onCancel: () => void
  idPrefix: string
}

function RoleEditor<P extends string, F extends string, R extends string>({
  role: latestRole,
  roles,
  catalog,
  scopeKey,
  dataScopeKey,
  limits = defaultLimits,
  concealed = false,
  access,
  permissions: required,
  availability,
  actions,
  canSave,
  blockedReason,
  blockedKind,
  operations,
  onDone,
  onCancel,
  idPrefix,
}: EditorProps<P, F, R>) {
  const { pressProps, pressReason } = useBlockedPress()
  const t = usePageText()
  const locale = usePageLocale()
  // 編集の基準：編集を始めた時点のロール（版、権限、継承）。一覧を取得し直しても、基準と送る版を変えない
  // （ほかの人の変更を、確かめずに上書きしないため。版が変わったことは示し、利用者が選んで基準を新しくする）
  const [role, setBase] = React.useState(latestRole)
  const changedElsewhere = role !== null && latestRole !== null && latestRole.version !== role.version
  // 明示的に付与した権限だけを入力の値にする（継承した権限は、継承元で変更する）
  const inherited = React.useMemo(() => (role ? role.permissions.filter((p) => role.sources?.[p]?.source === "inherited") : []), [role])
  const explicit = React.useMemo(() => (role ? role.permissions.filter((p) => !inherited.includes(p)) : []), [role, inherited])
  const fields = React.useMemo<FormFields<RoleFormValues<P>>>(
    () => ({
      name: {
        label: t("ロールの名前"),
        required: true,
        requiredMessage: t("ロールの名前を入力してください"),
        normalize: (v) => v.trim(),
        validate: (v) => {
          const name = v.trim()
          if (name.length > limits.name) return t(`ロールの名前は ${limits.name} 文字以内で入力してください`)
          if (roles.some((r) => r.id !== role?.id && r.name === name)) return t("同じ名前のロールがあります")
          return null
        },
      },
      description: {
        label: t("説明"),
        normalize: (v) => v.trim(),
        validate: (v) => (v.trim().length > limits.description ? t(`説明は ${limits.description} 文字以内で入力してください`) : null),
      },
      permissions: {
        label: t("権限"),
        required: true,
        requiredMessage: t("権限を 1 つ以上選んでください"),
        isEmpty: (v) => v.length === 0,
        normalize: (v) => orderPermissions(catalog, v).join(","),
        validate: (v) => {
          const messages = requirementMessages(catalog, [...v, ...inherited])
          return messages.length === 0 ? null : messages.join("\n")
        },
      },
    }),
    [catalog, roles, role, inherited, limits, t]
  )
  const form = useFormState<RoleFormValues<P>>({
    initialValues: { name: role?.name ?? "", description: role?.description ?? "", permissions: [...explicit] },
    fields,
    scopeKey: `${scopeKey}:${role?.id ?? "new"}`,
    requireChanges: role !== null,
    locale,
  })
  const unknown = form.status === "unknown"
  useUnsavedChanges({ dirty: form.isDirty || unknown, unknown, saving: form.submitting, label: role ? locale === "en" ? `Role "${roleName(role, locale)}"` : `ロール「${role.name}」` : t("新しいロール"), revision: form.revision, onDiscard: () => form.discard() })

  const granted = orderPermissions(catalog, [...form.values.permissions, ...inherited])
  const added = role ? granted.filter((p) => !role.permissions.includes(p)) : granted
  const removed = role ? role.permissions.filter((p) => !granted.includes(p)) : []
  const permissionsChanged = added.length > 0 || removed.length > 0

  // ---------------------------------------------------------------- 影響の確認（権限を変える編集）
  const [confirming, setConfirming] = React.useState(false)
  const impactInput = confirming && role ? JSON.stringify(granted) : null
  const [impactReload, setImpactReload] = React.useState(0)
  const impact = useBrowseData<string | null, Awaited<ReturnType<RoleActions<P, R>["impact"]>>>({
    query: impactInput,
    // 認可の版が進んだら、前の表示を保ったまま取得し直す（dataScopeKey を条件に含める。影響のキーが変われば確かめ直しを求める）
    queryKey: JSON.stringify([impactInput, impactReload, dataScopeKey]),
    // 影響の取得は、利用者と組織のスコープで行う（認可の版を含めると、確認の表示中の認可の変更で、表示が消えて作り直される）。
    // 認可を確認している間は、影響を受けるメンバーの名前を示さない（concealed）。保存の要求は、影響のキーをサーバーが照合する
    scopeKey,
    enabled: impactInput !== null,
    keepPreviousData: true,
    fetcher: (_q, { signal }) => actions.impact({ roleId: role!.id, permissions: granted }, { signal }),
  })
  // 表示する影響：取得し直している間は、前に確かめた影響を示したままにする（取得できたら、確認の表示が変わったことを示す）
  const impactShown = impact.data
  const impactReady = impact.isCurrent && !impact.refreshFailed
  const impactFailed = impact.status === "error" || impact.refreshFailed
  const showsAccessReason = concealed && blockedReason !== null
  const impactText = impactShown && impactShown.memberCount > 0
    ? `保存すると、${impactShown.memberCount}人のメンバーのできる操作がすぐに変わります。`
    : "このロールの有効なメンバーはいません。"
  const lastResult = React.useRef<AdminResult<{ id: R }> | null>(null)
  const pendingCheck = React.useRef<(() => Promise<AdminCheckResult<unknown>>) | null>(null)
  const [checking, setChecking] = React.useState(false)
  const [checkText, setCheckText] = React.useState("")
  // 照会で解いた回数。解いた後の保存では、確認の Dialog に実行のボタンを示し直す（operationKey）
  const [resolved, setResolved] = React.useState(0)

  const allowedNow = () => decideAccess(access.latest(), { permissions: [required.manage], feature: required.feature, connectivity: availability?.connectivity, service: availability?.service }).allowed && operations.blockedReason === null

  const send = (impactKey: string | undefined) =>
    form.handleSubmit(
      async (values) => {
        lastResult.current = null
        if (!allowedNow()) throw new FormSaveError(t("最新の権限では、ロールを保存できません。"), "failed")
        const explicitValues = orderPermissions(catalog, (values.permissions ?? []).filter((p) => !inherited.includes(p)))
        const r = role
          ? await actions.update({
              roleId: role.id,
              expectedVersion: role.version,
              expectedImpactKey: impactKey,
              patch: { name: (values.name ?? "").trim(), description: (values.description ?? "").trim(), ...(permissionsChanged ? { permissions: explicitValues } : {}) },
            })
          : await actions.create({ name: (values.name ?? "").trim(), description: (values.description ?? "").trim(), permissions: explicitValues })
        lastResult.current = r
        if (r.outcome === "succeeded") return { status: "success" }
        if (r.outcome === "unknown") {
          pendingCheck.current = r.check
          throw new FormSaveError(
            role ? t("応答を受け取れませんでした。保存されている場合があります。「保存されたかを確認」で確かめてください。") : t("応答を受け取れませんでした。登録されている場合があります。「登録されたかを確認」で確かめてください。"),
            "unknown"
          )
        }
        if (r.code === "impact-changed") return { status: "invalid", formError: t("影響を受けるメンバーが変わりました。もう一度、影響を確かめてください。") }
        if (r.fieldErrors) return { status: "invalid", fieldErrors: r.fieldErrors as Partial<Record<keyof RoleFormValues<P>, string>> }
        return r.reason === "invalid" || r.reason === "precondition" || r.reason === "conflict" ? { status: "invalid", formError: r.message } : { status: "failed", formError: r.message }
      },
      {
        onBlocked: (blockers) => blockers[0] && focusFormControl(blockers[0].name === "permissions" ? `${idPrefix}-editor-permissions` : `${idPrefix}-editor-${String(blockers[0].name)}`),
        onSuccess: () => {
          const r = lastResult.current
          setConfirming(false)
          const name = (form.values.name ?? "").trim()
          operations.notify(locale === "en" ? role ? `Role "${name}" saved` : `Role "${name}" has been registered` : role ? `ロール「${name}」を保存しました` : `ロール「${name}」を登録しました`)
          if (r?.outcome === "succeeded") onDone(r.value.id)
        },
      }
    )

  const submit = (event?: React.FormEvent) => {
    event?.preventDefault()
    if (form.submitting || unknown) return
    if (!form.canSubmit) {
      form.revealAll()
      const first = form.blockers[0]
      if (first) focusFormControl(first.name === "permissions" ? `${idPrefix}-editor-permissions` : `${idPrefix}-editor-${String(first.name)}`)
      return
    }
    // 権限を変える編集は、影響を確かめてから保存する（作成と、名前と説明だけの変更は、確かめずに保存する）
    if (role && permissionsChanged) setConfirming(true)
    else void send(undefined)()
  }

  // 照会の結果は、照会を始めたときのスコープにだけ反映する（組織の切り替えとアンマウントの後に、移動を始めない）
  const guard = useScopeGuard(scopeKey)
  const confirmSaved = async () => {
    const c = pendingCheck.current
    if (!c || checking) return
    const ticket = guard.begin("role-check")
    setChecking(true)
    setCheckText("")
    try {
      const r = await c()
      if (!guard.isLatest(ticket)) return
      pendingCheck.current = null
      setResolved((n) => n + 1)
      if (r.state === "applied") {
        form.resolveUnknown({ saved: true })
        const value = r.value as { id: R } | null
        operations.notify(role ? t("保存されていました") : t("登録されていました"))
        const id = value?.id ?? role?.id
        if (id) onDone(id)
        return
      }
      form.resolveUnknown({ saved: false })
      setCheckText(r.state === "rejected"
        ? `${role ? t("保存されていませんでした。") : t("登録されていませんでした。")} ${t(r.message)}`
        : role ? t("保存されていませんでした。もう一度保存できます。") : t("登録されていませんでした。もう一度登録できます。"))
    } catch {
      if (guard.isLatest(ticket)) setCheckText(t("確認できませんでした。時間をおいて、もう一度確認してください。"))
    } finally {
      if (guard.isLatest(ticket)) setChecking(false)
      guard.release(ticket)
    }
  }

  const nameError = form.error("name")
  const descriptionError = form.error("description")
  // 名前と説明の規則のエラー（未入力、文字数、同じ名前）は、配置を変えずに示す（Item 50。Record Create の会社名と同じ）。Blur で出るため、
  // 次の欄や権限を押した瞬間（mousedown）に出る。入力欄の下に文を足すと、押している欄やチェックボックスが動く。ラベルの行の終わりの
  // 短い文、入力欄の中のアイコン、全文は入力欄の説明（sr-only の FieldError）。規則のエラーかは値で決める（保存の時にサーバーが返した
  // エラーは、入力欄の下に示す）。同じ名前は、読み込んだロールの一覧と重なった場合だけ規則のエラーとして扱い、原因を示す
  // （正しい直し方が、そのロールを使うことである場合があるため。forms.md のエラー）
  const nameValue = form.values.name.trim()
  const nameRule =
    nameError === null
      ? null
      : nameValue === ""
        ? ("required" as const)
        : nameValue.length > limits.name
          ? ("too-long" as const)
          : roles.some((r) => r.id !== role?.id && r.name === nameValue)
            ? ("duplicate" as const)
            : null
  const nameShort = nameRule === "required" ? t("入力してください") : nameRule === "too-long" ? t(`${limits.name} 文字以内にしてください`) : nameRule === "duplicate" ? t("登録済みの名前です") : null
  const descriptionRule = descriptionError !== null && form.values.description.trim().length > limits.description
  const permissionsError = form.error("permissions")
  const permissionsErrorId = `${idPrefix}-editor-permissions-error`

  return (
    <form
      noValidate
      onSubmit={submit}
      onKeyDown={(e) => submitOnEnter(e, async () => (submit(), true))}
      className="flex min-w-0 flex-col gap-8"
      data-testid={`${idPrefix}-editor`}
      data-dirty={form.isDirty || undefined}
      data-status={form.status}
    >
      <div className="flex flex-col gap-1">
        <h2 tabIndex={-1} data-focus-target className="text-section outline-none [overflow-wrap:anywhere]">
          {role ? locale === "en" ? `Edit role "${roleName(role, locale)}"` : `ロール「${role.name}」を編集` : t("ロールを作成")}
        </h2>
        <p className="text-ui text-muted-foreground">{t("「任意」と書かれていない項目は必須です。")}</p>
      </div>
      {t(changedElsewhere && latestRole && (
        <Alert variant="warning" data-testid={`${idPrefix}-editor-stale`}>
          <AlertTitle>{t("編集している間に、ほかの人がこのロールを変更しました")}</AlertTitle>
          <AlertDescription>{t("このまま保存すると、保存できません（変更を上書きしないため）。最新の内容で編集し直すと、入力した内容は失われます。")}</AlertDescription>
          <AlertAction>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                const nextInherited = latestRole.permissions.filter((p) => latestRole.sources?.[p]?.source === "inherited")
                setBase(latestRole)
                form.reset({ name: latestRole.name, description: latestRole.description, permissions: latestRole.permissions.filter((p) => !nextInherited.includes(p)) })
              }}
              data-testid={`${idPrefix}-editor-reload`}
            >{t("最新の内容で編集し直す")}</Button>
          </AlertAction>
        </Alert>
      ))}
      <div className="flex max-w-[40rem] flex-col gap-6">
        <Field invalid={!!nameError}>
          <FieldLabelRow status={nameShort} data-testid={`${idPrefix}-editor-name-label-row`}>
            <FieldLabel htmlFor={`${idPrefix}-editor-name`}>{t("ロールの名前")}</FieldLabel>
          </FieldLabelRow>
          <FieldControl invalid={nameRule !== null}>
            <Input {...form.inputProps("name")} id={`${idPrefix}-editor-name`} autoComplete="off" data-testid={`${idPrefix}-editor-name`} />
          </FieldControl>
          {t(nameError && <FieldError className={nameRule ? "sr-only" : undefined} data-testid={`${idPrefix}-editor-name-error`}>{t(nameError)}</FieldError>)}
        </Field>
        <Field invalid={!!descriptionError}>
          <FieldLabelRow status={descriptionRule ? t(`${limits.description} 文字以内にしてください`) : null} data-testid={`${idPrefix}-editor-description-label-row`}>
            <FieldLabel htmlFor={`${idPrefix}-editor-description`}>
              {/* 英語では "Optional" を渡す（FieldOptionalMark の既定の「任意」は日本語。Pages の FieldOptionalMark は、英語ではすべて "Optional"） */}
              {t("説明")} <FieldOptionalMark>{locale === "en" ? "Optional" : "任意"}</FieldOptionalMark>
            </FieldLabel>
          </FieldLabelRow>
          <FieldControl invalid={descriptionRule}>
            <Textarea {...form.inputProps("description")} id={`${idPrefix}-editor-description`} rows={2} data-testid={`${idPrefix}-editor-description`} />
          </FieldControl>
          <FieldDescription>{t("どのような業務の人に付与するロールかを書きます。")}</FieldDescription>
          {t(descriptionError && <FieldError className={descriptionRule ? "sr-only" : undefined} data-testid={`${idPrefix}-editor-description-error`}>{t(descriptionError)}</FieldError>)}
        </Field>
      </div>

      <section aria-labelledby={`${idPrefix}-editor-permissions-title`} className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 id={`${idPrefix}-editor-permissions-title`} className="text-heading">{t("できる操作")}</h3>
          {t(inherited.length > 0 && <p className="text-ui text-muted-foreground">{t("継承した権限は、継承元のロールで変更します。")}</p>)}
        </div>
        <div id={`${idPrefix}-editor-permissions`} tabIndex={-1} className="outline-none">
          <PermissionMatrix
            catalog={catalog}
            granted={granted}
            sources={role ? displaySources(role.sources, roles, locale) : undefined}
            mode="edit"
            onChange={(next) => form.setValue("permissions", next.filter((p) => !inherited.includes(p)), { commit: true })}
            disabled={form.submitting || unknown}
            caption={role ? locale === "en" ? `Permissions granted by ${roleName(role, locale)}` : `${role.name}のロールでできる操作` : t("新しいロールでできる操作")}
            idPrefix={`${idPrefix}-editor-perm`}
            describedBy={permissionsError ? permissionsErrorId : undefined}
            data-testid={`${idPrefix}-editor-matrix`}
          />
        </div>
        {t(permissionsError && (
          <ul id={permissionsErrorId} role="alert" className="flex flex-col gap-1 text-ui text-destructive [word-break:auto-phrase]" data-testid={`${idPrefix}-editor-permissions-error`}>
            {t(permissionsError.split("\n").map((m) => (
              <li key={m}>{t(m)}</li>
            )))}
          </ul>
        ))}
        {t(role && permissionsChanged && (
          <div className="flex flex-col gap-2" data-testid={`${idPrefix}-editor-changes`}>
            <p className="text-ui font-medium">{t("保存すると")}</p>
            <PermissionChanges catalog={catalog} added={added} removed={removed} />
          </div>
        ))}
      </section>

      {t(confirming && impactShown === undefined && impact.status === "error" && (
        <DataRegionError
          title={t("影響を受けるメンバーを確認できませんでした")}
          description={t("確認できるまで、権限の変更を保存しません。")}
          onRetry={() => setImpactReload((n) => n + 1)}
          retryLabel={t("再試行")}
          data-testid={`${idPrefix}-impact-error`}
        />
      ))}
      {t(form.formError && (
        <Alert variant={unknown ? "warning" : "destructive"} role="alert" data-testid={`${idPrefix}-editor-error`}>
          <AlertTitle>{unknown
            ? role ? t("保存されたかを確認できていません") : t("登録されたかを確認できていません")
            : role ? t("保存できませんでした") : t("登録できませんでした")}</AlertTitle>
          <AlertDescription>{t(form.formError)}</AlertDescription>
          {t(unknown && (
            <AlertAction>
              <Button type="button" size="sm" variant="secondary" onClick={() => void confirmSaved()} loading={checking} data-testid={`${idPrefix}-editor-check`}>
                {t(role ? "保存されたかを確認" : "登録されたかを確認")}
              </Button>
            </AlertAction>
          ))}
        </Alert>
      ))}
      <p role="status" className={checkText ? "text-ui" : "sr-only"} data-testid={`${idPrefix}-editor-check-result`}>
        {t(checkText)}
      </p>

      {pressReason}
      <FormActions
        {...pressProps}
        notice={
          t(<>
            <SaveBlockerNotice locale={locale} id={`${idPrefix}-editor-notice`} blockers={form.blockers} hidden={form.submitting || form.composing} unchanged={form.unchanged} />
            {t(blockedReason && (
              <BlockedReason id={`${idPrefix}-editor-blocked`} kind={blockedKind}>
                {t(blockedReason)}
              </BlockedReason>
            ))}
          </>)
        }
      >
        <Button type="button" variant="secondary" onClick={onCancel} disabled={form.submitting} data-testid={`${idPrefix}-editor-cancel`}>{t("キャンセル")}</Button>
        <Button
          type="submit"
          loading={(form.submitting && !confirming) || (confirming && impactShown === undefined && impact.status !== "error")}
          disabled={!form.canSubmit || !canSave || unknown}
          focusableWhenDisabled
          aria-describedby={[`${idPrefix}-editor-notice`, blockedReason ? `${idPrefix}-editor-blocked` : null].filter(Boolean).join(" ")}
          data-testid={`${idPrefix}-editor-save`}
        >
          {t(role ? "保存する" : "登録する")}
        </Button>
      </FormActions>

      {t(role && (
        <ConfirmActionDialog
          open={confirming && impactShown !== undefined}
          cancelLabel={t("キャンセル")}
          changedAcknowledgeLabel={t("変更後の内容を確かめました")}
          closeLabel={t("閉じる")}
          unknownFallbackMessage={t("実行されたかを確かめられていません。最新の状態を確かめてから、必要な場合だけもう一度実行してください。")}
          confirmationMismatchMessage={t("入力した文字が一致していません")}
          formatResultMessage={t}
          changedNotice={t("表示している間に、対象か内容が変わりました。変更後の内容を確かめてください。")}
          onOpenChange={(open) => {
            if (!open) setConfirming(false)
          }}
          title={locale === "en" ? `Do you want to change the permissions of role "${roleName(role, locale)}"?` : `ロール「${role.name}」の権限を変更しますか？`}
          description={
            concealed ? (
              // 名前を隠した理由（確認中、確認の失敗）を、文の場所に重ねて示す。文の大きさは変えない
              <span className="relative block">
                <span aria-hidden="true" className="invisible">{t(impactText)}</span>
                <span role={access.status === "stale" ? "alert" : undefined} className="absolute inset-x-0 top-0">
                  {t(access.status === "stale" ? "最新の権限を確認できませんでした" : "最新の権限を確認しています")}
                </span>
              </span>
            ) : (
              t(impactText)
            )
          }
          confirmLabel={t("保存する")}
          operationKey={JSON.stringify(["change-permissions", role.id, resolved])}
          // impactKey は、影響を受けるメンバーの集合を表す。名前と、増減する操作（元の権限が変わった場合）は、示しているものを含める
          targetKey={impactShown ? JSON.stringify([impactShown.impactKey, granted, roleName(role, locale), impactShown.memberCount, [...impactShown.memberNames].sort(), [...impactShown.added].sort(), [...impactShown.removed].sort()]) : undefined}
          // 影響を取得し直している間は、前の影響を残し、理由の行を加えない（操作の位置を変えない）。取得の失敗は、見える文で示す。
          // 権限を確認している間は、影響の取得より先に、文の場所に示したものと同じ理由を示す
          blockedReasonKind={showsAccessReason || impactReady ? blockedKind : impactFailed ? null : "pending"}
          blockedReason={t(showsAccessReason || impactReady ? (blockedReason ?? undefined) : impactFailed ? "影響を確認できませんでした" : "影響を確認しています")}
          onConfirm={async () => {
            if (!impactShown || !impactReady) return { error: "影響を確認できていません。" }
            const ok = await send(impactShown.impactKey)()
            if (ok) return
            const r = lastResult.current
            if (r?.outcome === "unknown") return { unknown: "応答を受け取れませんでした。保存されている場合があります。閉じた後に「保存されたかを確認」で確かめてください。" }
            if (r?.outcome === "rejected" && r.code === "impact-changed") {
              // 影響を確かめ直す。影響を受けるメンバーが変われば、確認の表示が変わったことを示し、確かめ直させる
              setImpactReload((n) => n + 1)
              return { error: "影響を受けるメンバーが変わりました。変更後の内容を確かめてください。" }
            }
            return { error: r?.outcome === "rejected" ? r.message : "保存できませんでした。" }
          }}
          data-testid={`${idPrefix}-impact-dialog`}
        >
          {t(impactShown && (
            <div className="flex flex-col gap-4">
              {t(impactShown.memberCount > 0 && (
                <div className="text-ui">
                  <p className="font-medium">{locale === "en" ? `Affected members (${impactShown.memberCount.toLocaleString("en-US")})` : `影響を受けるメンバー（${impactShown.memberCount}人）`}</p>
                  {/* 権限を確認している間も、名前の場所を残す（操作の位置を変えない）。名前は、見えず、読み上げない */}
                  <p className={cn("mt-1 text-muted-foreground [word-break:auto-phrase]", concealed && "invisible")} data-testid={`${idPrefix}-impact-members`}>
                    {t(impactShown.memberNames.join("、"))}
                  </p>
                </div>
              ))}
              <PermissionChanges catalog={catalog} added={impactShown.added} removed={impactShown.removed} data-testid={`${idPrefix}-impact-changes`} />
              {t(impact.refreshFailed && <DataRegionError title={t("最新の影響を確認できませんでした")} onRetry={() => setImpactReload((n) => n + 1)} retryLabel={t("再試行")} />)}
            </div>
          ))}
        </ConfirmActionDialog>
      ))}
    </form>
  )
}
