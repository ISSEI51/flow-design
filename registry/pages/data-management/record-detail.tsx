"use client"

import * as React from "react"
import { ChevronDown } from "lucide-react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useToast } from "@/components/ui/toast"
import { AccessState } from "@/patterns/access-state"
import { useBrowseData } from "@/patterns/browse-data"
import { ConfirmActionDialog, useUndoableAction } from "@/patterns/confirm-action"
import { DataRegionError, LoadingReveal } from "@/patterns/data-states"
import { FormSaveError } from "@/patterns/form-state"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { Section, SectionActions, SectionHeader, SectionStack, SectionTitle } from "@/patterns/section-layout"
import { TableScrollArea } from "@/patterns/table-scroll-area"

import {
  defaultDiscardOnError,
  formatCount,
  formatDateString,
  formatDateTime,
  formatYen,
  labelOf,
  permitLatest,
  permitOf,
  standingLabels,
  statusLabels,
  uniqueReasons,
  UNAVAILABLE,
  viewAccessOf,
  type AccessInput,
  type ActivityItem,
  type ActivityPage,
  type ContractSummary,
  type CustomerDetail,
  type CustomerRecord,
  type DeletionImpact,
  type Option,
  type UnknownResolution,
} from "./customer-data"
import { Facts, RecordBreadcrumb, type TrailLink } from "./record-parts"

// Flow Design Pages / Data Management：Record Detail（顧客の詳細）。資料は docs/web/pages/record-detail.md。
// 対象の名前 → 状態 → 基本の情報 → 関連の情報（契約） → 業務の履歴の順に、セクションを縦に並べる（自然な縦のスクロール）。
//
// - 詳細の取得は useBrowseData。取得したデータのスコープに認可の範囲を含める。別の顧客の内容を表示しない（keepPreviousData は同じ顧客だけ）。
// - 認可の確認中は、名前を含めて顧客の内容を表示しない（見出し、Breadcrumb、確認の Dialog、Toast）。
// - 閲覧の権限がない、または顧客が見つからない（削除された、別の組織、閲覧を限った顧客）場合は、内容を示さずに理由と戻る先を示す。
// - 業務の履歴は、詳細とは別に取得する（部分的な失敗は、その領域だけで示す）。発生した時点の値を示し、現在の値で書き換えない。
// - 編集は権限に従う。アーカイブは取り消せる操作（useUndoableAction）。削除は「その他の操作」に分け、影響と取り消せないことを示して確かめる。
//   契約の記録がある顧客は削除できない（アーカイブを案内する）。

export type DetailSection = "overview" | "contracts" | "activity"

export type RecordDetailProps = AccessInput & {
  scopeKey: string
  dataScopeKey: string
  customerId: string
  /** 開いたときに示すセクション（通知から契約へ移る場合など）。overview と省略は、先頭から */
  section?: DetailSection | null
  fetchDetail: (id: string, context: { signal: AbortSignal }) => Promise<CustomerDetail | null>
  /** 業務の履歴。新しい順に limit 件（「さらに表示」で件数を増やして取得し直す） */
  fetchActivity: (id: string, page: { limit: number }, context: { signal: AbortSignal }) => Promise<ActivityPage>
  fetchDeletionImpact: (id: string, context: { signal: AbortSignal }) => Promise<DeletionImpact>
  /** 確定した失敗は FormSaveError（failed）。それ以外の例外は結果が不明 */
  archive: (record: Pick<CustomerRecord, "id" | "version">) => Promise<Pick<CustomerRecord, "id" | "version">>
  restoreArchived: (record: Pick<CustomerRecord, "id" | "version">) => Promise<Pick<CustomerRecord, "id" | "version">>
  remove: (record: Pick<CustomerRecord, "id" | "version">) => Promise<void>
  /** 結果が不明の削除を照会する（同じ冪等キーで、現在の認可で照会するのは製品の責務） */
  confirmRemoveUnknown: () => Promise<UnknownResolution<void>>
  regionOptions: readonly Option[]
  /** 一覧へ戻るリンク（Breadcrumb と、見つからない場合の戻る先） */
  listLink: TrailLink
  onEdit: () => void
  /** 契約の登録へ移る。省略すると入口を置かない */
  onRegisterContract?: () => void
  /** 削除の後（一覧へ戻る） */
  onDeleted: () => void
  refreshKey?: number
  timeZone?: string
  /**
   * 取得し直しの失敗のうち、前の内容を表示し続けてはいけないもの（権限の喪失、見つからない、認証の失効など、サーバーが処理せずに拒否した失敗）。
   * true を返すと前の内容を捨てる。それ以外（通信の一時的な失敗）は、前の内容と取得した時刻を示したまま、再試行を置く。
   * 省略すると `defaultDiscardOnError`（例外の status が 401、403、404）
   */
  discardOnError?: (error: unknown) => boolean
}

const ACTIVITY_PAGE = 5
const contractStateLabels: Record<ContractSummary["state"], string> = { scheduled: "開始前", active: "契約中", ending: "解約の予定", ended: "解約済み" }

/** 組織、利用者、顧客ごとに作り直す（前の顧客の状態、開いている確認、取り消しの通知を持ち越さない） */
export function RecordDetail(props: RecordDetailProps) {
  return <RecordDetailBody key={`${props.scopeKey}:${props.customerId}`} {...props} />
}

function RecordDetailBody(props: RecordDetailProps) {
  const { scopeKey, dataScopeKey, customerId, section, fetchDetail, fetchActivity, fetchDeletionImpact, archive, restoreArchived, remove, confirmRemoveUnknown, regionOptions, listLink, onEdit, onRegisterContract, onDeleted, refreshKey = 0, timeZone } = props
  const { toast } = useToast()
  const viewAccess = viewAccessOf(props.access, props.permissions)
  const viewing = viewAccess === "allowed"
  const edit = permitOf(props, "edit")
  const archiving = permitOf(props, "archive")
  const contracting = permitOf(props, "manageContracts")

  const detail = useBrowseData<string, CustomerDetail | null>({
    query: customerId,
    scopeKey: dataScopeKey,
    enabled: viewing,
    // 同じ顧客の取得し直し（保存の後、ほかの人の変更の後）は、前の内容を残す。別の顧客の内容は残さない
    keepPreviousData: (previousKey, nextKey) => previousKey === nextKey,
    // 権限を失った、見つからなくなった場合は、前の内容を表示しない
    discardOnError: (error) => (props.discardOnError ?? defaultDiscardOnError)(error),
    fetcher: (id, { signal }) => fetchDetail(id, { signal }),
  })
  const [activityPages, setActivityPages] = React.useState(1)
  const activity = useBrowseData<{ id: string; pages: number }, ActivityPage>({
    query: { id: customerId, pages: activityPages },
    scopeKey: dataScopeKey,
    enabled: viewing && detail.data != null,
    fetcher: (q, { signal }) => fetchActivity(q.id, { limit: q.pages * ACTIVITY_PAGE }, { signal }),
  })
  const reloadDetail = detail.reload
  const reloadActivity = activity.reload
  const seenRefresh = React.useRef(refreshKey)
  React.useEffect(() => {
    if (seenRefresh.current === refreshKey) return
    seenRefresh.current = refreshKey
    reloadDetail()
    reloadActivity()
  }, [refreshKey, reloadDetail, reloadActivity])

  const d = viewing ? (detail.data ?? null) : null
  const record = d?.record ?? null
  const missing = viewing && detail.status === "ready" && detail.data === null
  const failed = viewing && detail.status === "error" && !record

  // 開いたときに示すセクション：内容を表示した後に 1 回だけ、見出しへ移る（利用者が操作を始めていたら移らない）
  const contractsRef = React.useRef<HTMLHeadingElement>(null)
  const activityRef = React.useRef<HTMLHeadingElement>(null)
  const sectionDone = React.useRef(false)
  React.useEffect(() => {
    if (sectionDone.current || !record || !section || section === "overview") return
    sectionDone.current = true
    const target = section === "contracts" ? contractsRef.current : activityRef.current
    if (!target) return
    const active = document.activeElement
    if (active && active !== document.body && !active.matches("main, [data-slot=page-layout] *:not(a, button, input, select, textarea)")) return
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: "start" })
  }, [record, section])

  // ---------------------------------------------------------------- アーカイブ（取り消せる操作）
  // 通知は顧客の名前を含む。閲覧を確かめていない間はスコープを変え、前の通知を閉じる（古い通知から取り消さない）
  const undo = useUndoableAction({ scopeKey: `${scopeKey}:${customerId}:${viewing ? "view" : "checking"}` })
  const toggleArchive = async (r: CustomerRecord) => {
    const next = r.status === "archived" ? "active" : "archived"
    const latest = permitLatest(props, "archive")
    if (!latest.allowed) {
      toast({ variant: "destructive", title: next === "archived" ? "アーカイブしていません" : "アーカイブを解除していません", description: latest.reason ?? undefined })
      return
    }
    const forward = next === "archived" ? archive : restoreArchived
    const backward = next === "archived" ? restoreArchived : archive
    await undo.run({
      perform: () => forward({ id: r.id, version: r.version }),
      undo: async (result) => {
        await backward(result)
        reloadDetail()
        reloadActivity()
      },
      title: next === "archived" ? `${r.name}をアーカイブしました` : `${r.name}のアーカイブを解除しました`,
      undoneTitle: next === "archived" ? `${r.name}のアーカイブを解除しました` : `${r.name}をアーカイブしました`,
      failedTitle: next === "archived" ? "アーカイブできませんでした" : "アーカイブを解除できませんでした",
      unknownTitle: next === "archived" ? "アーカイブされたかを確かめられていません" : "アーカイブが解除されたかを確かめられていません",
    })
    reloadDetail()
    reloadActivity()
  }

  // ---------------------------------------------------------------- 削除
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  // 開くたびに影響を取得し直す（前に開いたときの影響で、確認を開かない）
  const [deleteSeq, setDeleteSeq] = React.useState(0)
  const impact = useBrowseData<{ id: string; seq: number }, DeletionImpact>({
    query: { id: customerId, seq: deleteSeq },
    scopeKey: dataScopeKey,
    enabled: deleteOpen && viewing,
    keepPreviousData: false,
    fetcher: (q, { signal }) => fetchDeletionImpact(q.id, { signal }),
  })
  const [deleteUnknown, setDeleteUnknown] = React.useState(false)
  // 認可の確認中と、権限の喪失では、開いている削除の確認を閉じる（確認の文に、保護された内容を残さない）
  // 顧客の内容を捨てた（拒否、見つからない）：開いていた確認と「その他の操作」が外れるため、フォーカスが <body> に落ちたら
  // 見出しへ移す（1 秒の間）
  const hadRecord = React.useRef(false)
  React.useEffect(() => {
    if (record) {
      hadRecord.current = true
      return
    }
    if (!hadRecord.current) return
    hadRecord.current = false
    const until = performance.now() + 1000
    let frame = 0
    const check = () => {
      const active = document.activeElement
      if (!active || active === document.body || !active.isConnected) {
        const title = document.querySelector<HTMLElement>("[data-testid=record-detail-title]")
        if (title) {
          title.tabIndex = -1
          title.focus()
        }
        return
      }
      if (performance.now() < until) frame = requestAnimationFrame(check)
    }
    frame = requestAnimationFrame(check)
    return () => cancelAnimationFrame(frame)
  }, [record])
  // 顧客の内容を捨てた（拒否、見つからない）場合も閉じる（回復したときに、前に取得した影響で開き直さない）
  React.useEffect(() => {
    if (!viewing || !archiving.allowed || record === null) setDeleteOpen(false)
  }, [viewing, archiving.allowed, record])
  const [deleteNotice, setDeleteNotice] = React.useState<string | null>(null)
  const [checkingDelete, setCheckingDelete] = React.useState(false)
  // 結果が不明の削除を、同じ冪等キーと現在の認可で照会する。確かめるまで、削除もアーカイブもさせない
  const checkDelete = async () => {
    if (checkingDelete) return
    setCheckingDelete(true)
    try {
      const r = await confirmRemoveUnknown()
      setDeleteUnknown(false)
      if (r.state === "applied") {
        toast({ variant: "success", title: "顧客は削除されていました" })
        onDeleted()
      } else setDeleteNotice(r.state === "rejected" ? `削除されていませんでした。${r.message}` : "削除されていませんでした。必要な場合は、もう一度削除できます。")
    } catch {
      toast({ variant: "destructive", title: "削除されたかを確かめられませんでした", description: "時間をおいて、もう一度確かめてください。" })
    } finally {
      setCheckingDelete(false)
    }
  }

  const reasons = uniqueReasons(edit.reason, archiving.reason)
  const reasonId = (r: string | null) => (r ? `record-detail-reason-${reasons.indexOf(r)}` : undefined)
  const title = record ? record.name : "顧客の詳細"

  const header = (
    <PageHeader>
      <div className="basis-full">
        <RecordBreadcrumb items={[listLink]} current={record ? record.name : "顧客の詳細"} testId="record-detail-breadcrumb" />
      </div>
      <PageHeaderContent>
        <PageHeaderTitle data-testid="record-detail-title">{title}</PageHeaderTitle>
        {record && (
          <PageHeaderDescription>
            {[labelOf(regionOptions, record.region), record.ownerName ? `担当：${record.ownerName}` : "担当者は未設定"].join("・")}
          </PageHeaderDescription>
        )}
      </PageHeaderContent>
      {record && (
        <PageHeaderActions className="w-fit flex-row flex-wrap">
          {archiving.presentation.mode !== "hidden" && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="secondary" data-testid="record-detail-more" />}>
                その他の操作
                <ChevronDown />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuItem disabled={!archiving.allowed || deleteUnknown} onClick={() => void toggleArchive(record)} data-testid="record-detail-archive">
                    {record.status === "archived" ? "アーカイブを解除" : "アーカイブ"}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem variant="destructive" disabled={!archiving.allowed || deleteUnknown} onClick={() => { setDeleteNotice(null); setDeleteSeq((n) => n + 1); setDeleteOpen(true) }} data-testid="record-detail-delete">
                    削除…
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {edit.presentation.mode !== "hidden" && (
            <Button disabled={!edit.allowed} focusableWhenDisabled aria-describedby={reasonId(edit.reason)} onClick={onEdit} data-testid="record-detail-edit">
              編集
            </Button>
          )}
        </PageHeaderActions>
      )}
      {record && reasons.length > 0 && (
        <div className="basis-full flex flex-col gap-1 text-ui text-muted-foreground" data-testid="record-detail-restrictions">
          {reasons.map((r) => (
            <p key={r} id={reasonId(r)}>
              {r}
            </p>
          ))}
        </div>
      )}
    </PageHeader>
  )

  let body: React.ReactNode
  if (viewAccess === "pending") {
    body = (
      <p role="status" className="text-ui text-muted-foreground" data-testid="record-detail-access-pending">
        {props.access.status === "stale" || props.access.status === "error" ? "最新の権限を確かめられませんでした。確かめられるまで、顧客の情報は表示しません。" : "最新の権限を確かめています。確かめられるまで、顧客の情報は表示しません。"}
      </p>
    )
  } else if (viewAccess === "denied") {
    body = <AccessState kind="forbidden" headingLevel={2} description="顧客を閲覧する権限がありません。必要な場合は、組織の管理者に依頼してください。" data-testid="record-detail-forbidden" />
  } else if (missing) {
    body = (
      <AccessState
        kind="not-found"
        headingLevel={2}
        title="顧客が見つかりません"
        description="削除されたか、閲覧できない顧客です。"
        actions={
          <Button variant="secondary" nativeButton={false} render={<a href={listLink.href} onClick={listLink.onClick} />} data-testid="record-detail-missing-back">
            顧客の一覧へ
          </Button>
        }
        data-testid="record-detail-missing"
      />
    )
  } else if (failed) {
    body = <DataRegionError title="顧客の情報を取得できませんでした" onRetry={reloadDetail} data-testid="record-detail-error" />
  } else {
    body = (
      <LoadingReveal loading={!record}>
        <SectionStack aria-busy={!record || detail.status === "refreshing" || undefined}>
          {deleteUnknown && (
            <Alert variant="warning" role="alert" data-testid="record-detail-delete-unknown">
              <AlertTitle>削除されたかを確かめられていません</AlertTitle>
              <AlertDescription>応答を受け取れませんでした。削除されている場合があります。確かめるまで、もう一度削除しないでください。</AlertDescription>
              <AlertAction>
                <Button size="sm" variant="secondary" loading={checkingDelete} onClick={() => void checkDelete()} data-testid="record-detail-delete-check">
                  削除されたかを確認
                </Button>
              </AlertAction>
            </Alert>
          )}
          <p role="status" className="text-ui empty:hidden" data-testid="record-detail-delete-status">
            {deleteNotice}
          </p>
          {detail.refreshFailed && (
            <DataRegionError variant="warning" title="最新の情報を取得できませんでした" description={d ? `${formatDateTime(d.fetchedAt, timeZone)}の時点の情報を表示しています。` : undefined} onRetry={reloadDetail} />
          )}
          <Section data-testid="record-detail-status">
            <SectionHeader>
              <SectionTitle>状態</SectionTitle>
            </SectionHeader>
            {record ? (
              <Facts
                items={[
                  { label: "契約の状態", value: record.standing ? standingLabels[record.standing] : UNAVAILABLE, muted: record.standing === null },
                  { label: "月額", value: record.mrr === null ? UNAVAILABLE : formatYen(record.mrr), muted: record.mrr === null, numeric: true },
                  ...(record.status === "archived" ? [{ label: "表示", value: statusLabels.archived }] : []),
                ]}
                className="@xl:grid-cols-3"
              />
            ) : (
              <FactsSkeleton count={3} />
            )}
            {record?.standing === null && <p className="mt-4 text-ui text-muted-foreground">契約を閲覧する権限がないため、契約の状態と月額は表示しません。</p>}
            {record?.status === "archived" && <p className="mt-4 text-ui text-muted-foreground">アーカイブ済みのため、一覧の既定の表示に含めません。契約と月額の集計は変わりません。</p>}
          </Section>

          <Section data-testid="record-detail-basics">
            <SectionHeader>
              <SectionTitle>基本の情報</SectionTitle>
            </SectionHeader>
            {record ? (
              <Facts
                items={[
                  { label: "地域", value: labelOf(regionOptions, record.region) },
                  { label: "担当者", value: record.ownerName ?? "未設定", muted: record.ownerName === null },
                  { label: "連絡先の氏名", value: record.contactName || "未登録", muted: !record.contactName },
                  { label: "メールアドレス", value: record.email || "未登録", muted: !record.email },
                  { label: "電話番号", value: record.phone || "未登録", muted: !record.phone },
                  { label: "登録日時", value: formatDateTime(record.createdAt, timeZone), numeric: true },
                  { label: "メモ", value: record.note || "未登録", muted: !record.note, wide: true },
                ]}
              />
            ) : (
              <FactsSkeleton count={6} />
            )}
          </Section>

          <Section data-testid="record-detail-contracts">
            <SectionHeader>
              <SectionTitle ref={contractsRef} tabIndex={-1} className="outline-none">
                契約
              </SectionTitle>
              {record && onRegisterContract && contracting.presentation.mode !== "hidden" && record.status === "active" && (
                <SectionActions>
                  <Button variant="secondary" size="sm" disabled={!contracting.allowed} focusableWhenDisabled aria-describedby={contracting.reason ? "record-detail-contract-reason" : undefined} onClick={onRegisterContract} data-testid="record-detail-register-contract">
                    契約を登録
                  </Button>
                </SectionActions>
              )}
            </SectionHeader>
            {contracting.reason && record && onRegisterContract && (
              <p id="record-detail-contract-reason" className="mb-4 text-ui text-muted-foreground">
                {contracting.reason}
              </p>
            )}
            {d ? <Contracts contracts={d.contracts} /> : <FactsSkeleton count={2} />}
          </Section>

          <Section data-testid="record-detail-activity">
            <SectionHeader>
              <SectionTitle ref={activityRef} tabIndex={-1} className="outline-none">
                業務の履歴
              </SectionTitle>
            </SectionHeader>
            <Activity
              state={activity}
              timeZone={timeZone}
              onMore={() => setActivityPages((n) => n + 1)}
              onRetry={reloadActivity}
            />
          </Section>
        </SectionStack>
      </LoadingReveal>
    )
  }

  return (
    <PageLayout width="standard" data-testid="record-detail">
      {header}
      {body}
      {/* 契約の記録があり削除できない：押せない削除のボタンを並べず、代わりの操作（アーカイブ）を示す */}
      <AlertDialog open={deleteOpen && record !== null && impact.isCurrent && impact.status === "ready" && impact.data?.canDelete === false} onOpenChange={setDeleteOpen}>
        <AlertDialogContent data-testid="record-detail-cannot-delete">
          <AlertDialogHeader>
            <AlertDialogTitle>この顧客は削除できません</AlertDialogTitle>
            <AlertDialogDescription>{impact.data ? deleteDescription(impact.data, impact.status) : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>閉じる</AlertDialogCancel>
            {impact.data?.canArchive && archiving.allowed && record && (
              <AlertDialogAction
                onClick={() => {
                  setDeleteOpen(false)
                  void toggleArchive(record)
                }}
                data-testid="record-detail-delete-archive-instead"
              >
                代わりにアーカイブ
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ConfirmActionDialog
        // 影響を確かめ終えてから開く（契約のある顧客に、破壊的な確認を一瞬でも示さない。取得の失敗は、理由を示して実行を止める）
        open={deleteOpen && record !== null && ((impact.isCurrent && impact.status === "ready" && impact.data?.canDelete === true) || impact.status === "error")}
        onOpenChange={setDeleteOpen}
        variant="destructive"
        title="この顧客を削除しますか？"
        description={deleteDescription(impact.data, impact.status)}
        confirmLabel="顧客を削除"
        targetKey={record ? `${scopeKey}:${record.id}:${record.version}` : undefined}
        blockedReason={
          impact.status === "loading" || impact.status === "idle"
            ? "削除の影響を確かめています"
            : impact.status === "error"
              ? "削除の影響を確かめられませんでした。閉じて、もう一度開いてください"
              : (archiving.reason ?? undefined)
        }
        data-testid="record-detail-delete-confirm"
        onConfirm={async ({ targetKey }) => {
          if (!record || targetKey !== `${scopeKey}:${record.id}:${record.version}`) return { error: "対象が変わりました。確かめてから、もう一度実行してください。" }
          const latest = permitLatest(props, "archive")
          if (!latest.allowed) return { error: latest.reason ?? "削除する権限がありません。" }
          try {
            await remove({ id: record.id, version: record.version })
          } catch (e) {
            if (e instanceof FormSaveError && e.outcome === "failed") return { error: e.message }
            // 結果が不明：確かめるまで、もう一度削除させない
            setDeleteOpen(false)
            setDeleteUnknown(true)
            return
          }
          // 認可を確かめ直している間は、通知に顧客の名前を入れない
          toast({ variant: "success", title: viewAccessOf(props.access.latest(), props.permissions) === "allowed" ? `${record.name}を削除しました` : "顧客を削除しました" })
          onDeleted()
        }}
      />
    </PageLayout>
  )
}

function deleteDescription(impact: DeletionImpact | undefined, status: string) {
  if (!impact) return status === "error" ? "削除の影響を確かめられませんでした。" : "削除の影響を確かめています。"
  if (!impact.canDelete) {
    const contracts = impact.contracts === null ? "契約の記録" : `契約の記録（${formatCount(impact.contracts)}件）`
    return `${contracts}があるため、削除すると過去の集計が変わります。一覧に表示しない場合は、アーカイブしてください（後から解除できます）。`
  }
  const applications = impact.applications > 0 ? `この顧客に結び付いた申込が ${formatCount(impact.applications)}件あります。` : ""
  return `削除した顧客は、元に戻せません。${applications}`
}

function FactsSkeleton({ count }: { count: number }) {
  return (
    <div className="grid grid-cols-1 gap-x-8 gap-y-5 @md:grid-cols-2" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-5 w-40" />
        </div>
      ))}
    </div>
  )
}

function Contracts({ contracts }: { contracts: ContractSummary[] | null }) {
  if (contracts === null) return <p className="text-ui text-muted-foreground">契約を閲覧する権限がないため、契約は表示しません。</p>
  if (contracts.length === 0) return <p className="text-ui text-muted-foreground" data-testid="record-detail-no-contracts">契約はまだありません。顧客の登録だけでは、契約と月額の集計は変わりません。</p>
  return (
    <TableScrollArea>
      <Table data-testid="record-detail-contract-table">
        <TableCaption className="sr-only">契約の一覧</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>プラン</TableHead>
            <TableHead>状態</TableHead>
            <TableHead align="right">契約の月額</TableHead>
            <TableHead>契約期間</TableHead>
            <TableHead>開始日</TableHead>
            <TableHead>解約の発効日</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {contracts.map((k) => (
            <TableRow key={k.id}>
              <TableCell className="whitespace-nowrap">{k.planLabel}</TableCell>
              <TableCell className="whitespace-nowrap">{contractStateLabels[k.state]}</TableCell>
              <TableCell align="right" className="tabular-nums whitespace-nowrap">
                {formatYen(k.fee)}
              </TableCell>
              <TableCell className="whitespace-nowrap">{k.termLabel}</TableCell>
              <TableCell className="tabular-nums whitespace-nowrap">{formatDateString(k.startDate)}</TableCell>
              <TableCell className="tabular-nums whitespace-nowrap">{k.endDate ? formatDateString(k.endDate) : <span className="text-muted-foreground">—</span>}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableScrollArea>
  )
}

function Activity({
  state,
  timeZone,
  onMore,
  onRetry,
}: {
  state: { data: ActivityPage | undefined; status: string; isCurrent: boolean; refreshFailed: boolean }
  timeZone?: string
  onMore: () => void
  onRetry: () => void
}) {
  // 業務の履歴だけの失敗は、この領域だけで示す（詳細のほかの情報は表示したまま）
  if (state.status === "error" && !state.data) return <DataRegionError title="業務の履歴を取得できませんでした" onRetry={onRetry} data-testid="record-detail-activity-error" />
  // 「さらに表示」の取得の失敗：取得できた分を残し、この領域に理由と再試行を示す
  const moreFailed = state.status === "error" && state.data !== undefined
  if (!state.data) return <FactsSkeleton count={2} />
  const { items, hasMore } = state.data
  if (items.length === 0) return <p className="text-ui text-muted-foreground">業務の履歴はありません。</p>
  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-col gap-5" data-testid="record-detail-activity-list" aria-busy={state.status === "refreshing" || undefined}>
        {items.map((item) => (
          <ActivityEntry key={item.id} item={item} timeZone={timeZone} />
        ))}
      </ol>
      {state.refreshFailed && <p className="text-ui text-muted-foreground">最新の履歴を取得できませんでした。前回取得した履歴を表示しています。</p>}
      {/* 失敗しても「さらに表示」を残し、押すと取得し直す（押したボタンを消さず、フォーカスを <body> に落とさない） */}
      {moreFailed && (
        <p role="alert" className="text-ui text-destructive" data-testid="record-detail-activity-more-error">
          続きの業務の履歴を取得できませんでした。もう一度「さらに表示」を押してください。
        </p>
      )}
      {(hasMore || moreFailed) && (
        <div>
          <Button variant="secondary" size="sm" onClick={moreFailed ? onRetry : onMore} loading={state.status === "refreshing" || state.status === "loading"} data-testid="record-detail-activity-more">
            さらに表示
          </Button>
        </div>
      )}
    </div>
  )
}

function ActivityEntry({ item, timeZone }: { item: ActivityItem; timeZone?: string }) {
  return (
    <li className="flex flex-col gap-1 border-s-2 border-border ps-4" data-testid="record-detail-activity-item">
      <p className="text-body">{item.summary}</p>
      {item.changes.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-ui">
          {item.changes.map((c) => (
            <li key={c.label} className="[overflow-wrap:anywhere]">
              {c.before === null ? `${c.label}：${c.after ?? "未設定"}` : `${c.label}：${c.before} → ${c.after ?? "未設定"}`}
            </li>
          ))}
        </ul>
      )}
      <p className="text-caption text-muted-foreground tabular-nums">
        {formatDateTime(item.at, timeZone)}
        {item.actorName ? `・${item.actorName}` : ""}
      </p>
    </li>
  )
}
