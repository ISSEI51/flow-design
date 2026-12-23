import { useEffect, useMemo, useRef, useState } from "react"

import { decideAccess, presentAction, resolveContentAccess, restrictionText, useAccess } from "@/patterns/access"
import { AccessState } from "@/patterns/access-state"
import { useBrowseData, type BrowseDataStatus } from "@/patterns/browse-data"
import { DataRegionError } from "@/patterns/data-states"
import { PageLayout } from "@/patterns/page-layout"
import { useScopeGuard, type ScopeSnapshot } from "@/patterns/scope-guard"
import { displayJobState, jobStateLabels, type ServiceHealth } from "@/patterns/system-status"
import { OperationalDashboard, type OperationalJob, type OperationalRegion, type QueueRow } from "@/pages/dashboard/operational-dashboard"
import type { DashboardLink } from "@/pages/dashboard/dashboard-parts"

import {
  applicationStatusLabels,
  classifyReferenceError,
  createOperationId,
  destination,
  isDefiniteFailure,
  permissionById,
  planName,
  referenceDataScopeKey,
  referenceScopeKey,
  serviceComponentLabels,
  toJobSnapshot,
  type JobView,
  type PermissionId,
  type ReferenceDestination,
  type ReferenceGrants,
  type RequestScope,
  type ServiceComponent,
} from "../.."
import { ReferencePreview, useAccessSignal, useDataSignal, useReferenceConnectivity, useReferenceSignal, type ReferencePageContext } from "../../adapter"
import { ContextDisplayFocus, type ContextDisplay } from "../context-refresh"
import { clockTime, dateTime, fullDay, monthDay, planDisplayName } from "./dashboard-preview-shared"
import { decisionTracker, observeDecisionResets, type Decision } from "./decision-tracker"

// Operational Dashboard の個別のプレビュー（#/pages-operational-dashboard）。
// 模擬のバックエンド（analytics.operations、applications、jobs、system）とルーターを、Registry の Page の props に対応させる。
// - 接続：useReferenceConnectivity（疎通の確認は system.probe）。確認するまでは unknown（正常と扱わない）。確認できていない間は、変更の要求を送らない。
// - 更新：業務データとジョブの知らせで、同じ条件のまま取得し直す（reload。失敗しても前の結果を残す）。自動の更新を止めた間は取得しない。
// - 新着の保留：表示している申込とジョブの ID を持ち、新しく届いたものは件数だけを示す。押したときに一覧へ加える。
//   表示中の行の値（状態、処理済み）は、その場で書き換える（行の順序、フォーカス、操作の対象を変えない）。
//   保留中のジョブも、対応が必要な事項の判定には含める（held）。
// - 機能の障害：system.status の機能の状態が outage、maintenance の間は、その機能の要求を送らず、その領域だけに障害を示す。
// - 申込の処理：実行の直前に decideAccess(access.latest())。operationId は、申込、決定（承認か却下）、版の組ごとに 1 つ作る。
//   結果が不明の間は保持し、operations.status で照会する（再実行しない）。内容（決定、版）が変われば、新しい operationId にする。
// - ジョブ：キャンセルの要求は、停止の確認ではない。結果が不明のジョブは jobs.get で状態を確かめる（再実行しない）。

export function OperationalDashboardPreview({ locale = "ja" }: { locale?: "ja" | "en" }) {
  return (
    <ReferencePreview
      base="pages-operational-dashboard"
      locale={locale}
      initial={destination("dashboard.operational")}
      routes={{ "dashboard.operational": (context) => context.scope && <OperationalScreen key={locale} {...context} scope={context.scope} locale={locale} /> }}
    />
  )
}

type Ctx = ReferencePageContext<"dashboard.operational"> & { scope: RequestScope }

/** 領域の要求が使う機能。機能が止まっている間は、その領域の要求を送らない */
const regionService = { workload: "analytics", queue: "applications", jobs: "imports" } as const satisfies Record<string, ServiceComponent>
const blocking = (h: ServiceHealth | undefined) => h === "outage" || h === "maintenance"
const impact: Partial<Record<ServiceComponent, string>> = {
  analytics: "今日の状況の件数と推移",
  applications: "申込の一覧と処理",
  imports: "取り込みとシステムの処理の状況",
}

type RowOp = { state: "saving" | "unknown" | "checking" | "failed" | "notice"; message?: string; decision?: Decision }
/** ジョブへの要求の文。示したときのジョブの状態と組で持ち、状態が変わったら示さない */
type JobNote = { state: JobView["state"]; text: string }
/** 一覧の外で確かめた処理の状態と、それを取得したスコープ（利用者、組織、認可の版）と世代 */
type PinnedJob = { job: JobView; at: ScopeSnapshot }

/**
 * 一覧の外で確かめた処理の状態を更新する。
 * - 同じスコープと世代（at）の間は、版が新しいものだけを反映する（遅れて届いた確認の応答や、取得し直しの古い版で、新しい状態を上書きしない）。
 * - 別のスコープか世代で取得した状態は、新しい値で置き換える（前のスコープの版と比べない）。
 * - 版が有限の数でない値は反映しない。add が false の場合は、確かめた処理（すでにある ID）だけを更新する。
 * 変更がない場合は、同じオブジェクトを返す。
 */
function updatePinned(current: Record<string, PinnedJob>, updates: readonly JobView[], at: ScopeSnapshot, add: boolean): Record<string, PinnedJob> {
  let next: Record<string, PinnedJob> | null = null
  for (const job of updates) {
    if (!Number.isFinite(job.revision)) continue
    const prev = (next ?? current)[job.id]
    if (!prev && !add) continue
    if (prev && prev.at.scope === at.scope && prev.at.generation === at.generation && job.revision <= prev.job.revision) continue
    next ??= { ...current }
    next[job.id] = { job, at }
  }
  return next ?? current
}

const decisionLabel = (d: Decision, locale: "ja" | "en") => locale === "en" ? (d === "approved" ? "Approved" : "Rejected") : (d === "approved" ? "承認しました" : "却下しました")

function englishJobTitle(title: string): string {
  const month = (value: string) => new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2026, Number(value) - 1, 1)))
  let match = /^顧客の取り込み（(.+)）$/.exec(title)
  if (match) return `Customer import (${match[1]})`
  match = /^(\d+) 月分の請求データの(再?)作成$/.exec(title)
  if (match) return `${match[2] ? "Regenerate" : "Generate"} billing data for ${month(match[1])}`
  match = /^(\d+) 月の月次レポートの作成$/.exec(title)
  if (match) return `Generate monthly report for ${month(match[1])}`
  return title
}

/** Reference Application（08）も、この画面をそのまま接続する */
export function OperationalScreen({ params, backend, router, scope, session, locale = "ja" }: Ctx & { locale?: "ja" | "en" }) {
  const en = locale === "en"
  const tr = (ja: string, english: string) => en ? english : ja
  const api = backend.api
  const scopeKey = referenceScopeKey(scope)
  const accessSignal = useAccessSignal(scope.workspaceId)
  const access = useAccess<string, string, ReferenceGrants>({ scopeKey, revision: accessSignal, fetcher: ({ signal }) => api.access.get(scope, { signal }) })
  // 接続が回復した後の、認可の取得し直しの間：権限の変更の知らせがない限り、前の権限で表示を続ける（whileUnverified: "keep"）。
  // 表示を読み込み中に替えると、切断の間も見えていた操作がなくなり、押下が失われるため。変更の操作は、確認が終わるまで止める
  const [rechecking, setRechecking] = useState<{ signal: number } | null>(null)
  if (rechecking && access.verified) setRechecking(null)
  const keeping = rechecking !== null && rechecking.signal === accessSignal && access.status === "refreshing"
  const content = resolveContentAccess(access, { view: ["analytics.view", "applications.view"], whileUnverified: keeping ? "keep" : "hide" })
  const verified = content.mode === "edit" || content.mode === "read-only"
  const dataScope = referenceDataScopeKey({ ...scope, authzRevision: verified && access.grants ? access.grants.revision : "unverified" })
  const timeZone = access.grants?.workspace.timeZone ?? "Asia/Tokyo"

  // ---------------------------------------------------------------- 接続と機能の状態
  const systemSignal = useReferenceSignal((e) => e.type === "system")
  // 製品の枠（Reference Application）の中では、ヘッダーと同じ状態を使う。個別のプレビューでは、このページが自分で確かめる
  const connectivity = useReferenceConnectivity(backend, { browserOnline: undefined, retry: { maxAttempts: 1 }, target: scopeKey })
  const { shared } = connectivity
  const online = connectivity.status === "online"
  const onlineRef = useRef(online)
  const checkRef = useRef(connectivity.check)
  useEffect(() => {
    checkRef.current = connectivity.check
    onlineRef.current = online
  })
  // 接続とサービスの状態が変わった知らせで、疎通を確かめ直す
  useEffect(() => {
    if (systemSignal > 0 && !shared) checkRef.current()
  }, [systemSignal, shared])
  const services = useBrowseData({ query: "status", scopeKey: dataScope, enabled: verified, fetcher: (_q, { signal }) => api.system.status({ signal }) })
  const health = services.data?.components
  const unavailableOf = (c: ServiceComponent) => (health && blocking(health[c]) ? { serviceLabel: en ? c.replaceAll("-", " ") : serviceComponentLabels[c], health: health[c] as ServiceHealth } : null)

  // ---------------------------------------------------------------- 取得
  const workload = useBrowseData({
    query: "operations",
    scopeKey: dataScope,
    enabled: verified && !unavailableOf(regionService.workload),
    fetcher: (_q, { signal }) => api.analytics.operations(scope, { signal }),
  })
  const queue = useBrowseData({
    query: "applications",
    scopeKey: dataScope,
    enabled: verified && !unavailableOf(regionService.queue),
    fetcher: (_q, { signal }) => api.applications.list(scope, { limit: 500 }, { signal }),
  })
  const pinnedIdsRef = useRef(new Set<string>())
  const jobs = useBrowseData({
    query: "jobs",
    scopeKey: dataScope,
    enabled: verified && !unavailableOf(regionService.jobs),
    fetcher: async (_q, { signal }) => {
      // 一覧（新しい順の 50 件）と、対応が必要な処理（状態で絞る）。一覧の件数の上限で、対応が必要な処理を見落とさない。
      // 一覧の外で確かめた処理（pinnedIds）も、取得し直すたびに、現在の状態を取得する（確かめた時点の写しを使い続けない）
      const [list, attention] = await Promise.all([
        api.jobs.list(scope, { limit: 50 }, { signal }),
        api.jobs.list(scope, { states: ["unknown", "failed", "partial"], limit: 50 }, { signal }),
      ])
      // 一覧に含まれない処理だけを取得する。1 件の取得の失敗で、一覧の全体の更新を失敗にしない
      // （失敗した処理と見つからない処理は、同じスコープと世代で取得した最新の状態を使う。下の pinnedJobs）
      const listed = new Set(list.jobs.map((j) => j.id))
      const ids = [...pinnedIdsRef.current].filter((id) => !listed.has(id))
      const pinned = await Promise.allSettled(ids.map((id) => api.jobs.get(scope, id, { signal })))
      return { ...list, attention: attention.jobs, pinned: pinned.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : [])) }
    },
  })
  // 業務時間（組織の設定を閲覧できる場合だけ。閲覧できない場合は、範囲を示さずに経過の割合だけを示す）
  const canViewOrg = access.grants?.permissions.includes("settings.org.view") === true
  const organization = useBrowseData({ query: "organization", scopeKey: dataScope, enabled: verified && canViewOrg, fetcher: (_q, { signal }) => api.settings.getOrganization(scope, { signal }) })

  // ---------------------------------------------------------------- 更新の方式
  // 知らせで、同じ条件のまま取得し直す（条件のキーを変えない。失敗しても前の結果を残し、更新できなかったことを示す）
  const dataSignal = useDataSignal(scope.workspaceId)
  const jobSignal = useReferenceSignal((e) => e.type === "job" && e.workspaceId === scope.workspaceId)
  const [auto, setAuto] = useState(true)
  const heading = useRef<HTMLHeadingElement>(null)
  const latest = useRef({ workload, queue, jobs, services, organization })
  useEffect(() => {
    latest.current = { workload, queue, jobs, services, organization }
  })
  const reloadAll = (): void => {
    const r = latest.current
    for (const x of [r.workload, r.queue, r.jobs, r.services]) x.reload()
  }
  const seenSignals = useRef({ data: dataSignal, job: jobSignal, system: systemSignal })
  useEffect(() => {
    const prev = seenSignals.current
    seenSignals.current = { data: dataSignal, job: jobSignal, system: systemSignal }
    if (prev.system !== systemSignal) latest.current.services.reload()
    if (!auto) return
    if (prev.data !== dataSignal) {
      latest.current.workload.reload()
      latest.current.queue.reload()
    }
    if (prev.job !== jobSignal) {
      latest.current.workload.reload()
      latest.current.jobs.reload()
    }
  }, [dataSignal, jobSignal, systemSignal, auto])

  // 接続が回復したら、認可と各領域を取得し直す（切断の間の失敗を残さない）。更新の要求は送り直さない
  const recovered = connectivity.lastOutage?.seq ?? 0
  const accessReload = useRef(access.reload)
  useEffect(() => {
    accessReload.current = access.reload
  })
  // 枠の状態は、このページを開く前の回復の記録も持つ。開いた後の回復だけを扱う
  const seenRecovery = useRef(recovered)
  useEffect(() => {
    if (recovered === seenRecovery.current) return
    seenRecovery.current = recovered
    if (recovered === 0) return
    setRechecking({ signal: accessSignal })
    accessReload.current()
    reloadAll()
  }, [recovered]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- 新着の保留
  // 表示している申込（最初の取得の時点で処理を待っていたもの）。新しく届いた申込は、押すまで加えない
  const [shownApps, setShownApps] = useState<string[] | null>(null)
  const pendingIds = (queue.data?.rows ?? []).filter((a) => a.status === "received" || a.status === "in-review").map((a) => a.id)
  useEffect(() => {
    if (shownApps === null && queue.status === "ready" && queue.data) setShownApps(pendingIds)
  }, [queue.status, queue.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const heldApps = shownApps ? pendingIds.filter((id) => !shownApps.includes(id)) : []

  const [shownJobs, setShownJobs] = useState<string[] | null>(null)
  useEffect(() => {
    if (shownJobs === null && jobs.status === "ready" && jobs.data) setShownJobs(jobs.data.jobs.map((j) => j.id))
  }, [jobs.status, jobs.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const heldJobs = shownJobs ? (jobs.data?.jobs ?? []).filter((j) => !shownJobs.includes(j.id)) : []

  // 新しく加えた最初の項目へフォーカスを移す（押したボタンがなくなるため。body に落とさない）
  const focusAfterShow = useRef<string | null>(null)
  useEffect(() => {
    if (!focusAfterShow.current) return
    const item = document.querySelector<HTMLElement>(focusAfterShow.current)
    focusAfterShow.current = null
    // 加えた項目の名前へ移す（処理のボタンに、内容を読む前にフォーカスを置かない）
    const target = item?.querySelector<HTMLElement>("[data-item-title]") ?? item
    if (target && !target.matches("button, a[href]")) target.setAttribute("tabindex", "-1")
    target?.focus()
  })

  // ---------------------------------------------------------------- 申込の処理
  const guard = useScopeGuard(scopeKey)
  // 結果が確定していない要求は、画面より長く、利用者と組織の組ごとに保持する（decision-tracker.ts）
  const operations = useMemo(() => decisionTracker(backend, scope), [backend, scope.userId, scope.workspaceId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { observeDecisionResets(backend) }, [backend])
  const unknownMessage = tr("処理されたかを確認できません。もう一度処理せずに、状態を確認してください。", "The result is unknown. Check the status before trying again.")
  // 前に開いた画面で送った要求のうち、結果を確かめていないものは、結果が不明として示す（照会するまで処理の操作を置かない）
  const [rowOps, setRowOps] = useState<Record<string, RowOp>>(() =>
    Object.fromEntries(operations.entries().map(([id, entry]) => [id, { state: "unknown", message: unknownMessage, decision: entry.decision } satisfies RowOp]))
  )
  const [decided, setDecided] = useState<Record<string, Decision>>({})
  const setOp = (id: string, op: RowOp | null) =>
    setRowOps((s) => {
      const next = { ...s }
      if (op) next[id] = op
      else delete next[id]
      return next
    })
  const notConnected = tr("接続を確認できないため、処理していません。接続を確かめてから、もう一度操作してください。", "No action was taken because the connection could not be confirmed. Check the connection and try again.")

  /** 申込を処理する。結果が確定したら operationId を捨て、不明の間は保持する */
  /** version：確認を開いた時点の版（却下）。省略すると、押した時点の一覧の版（承認） */
  const decide = async (id: string, decision: Decision, version?: number): Promise<"done" | { error: string } | { unknown: string }> => {
    const listed = queue.data?.rows.find((r) => r.id === id)
    if (!listed) return { error: tr("申込が見つかりません。", "Application not found.") }
    const row = { ...listed, version: version ?? listed.version }
    if (!onlineRef.current) {
      setOp(id, { state: "failed", message: notConnected })
      return { error: notConnected }
    }
    const allowed = decideAccess(access.latest(), { permissions: ["applications.process"] })
    if (!allowed.allowed) {
      const message = tr("申込を処理する権限を確認できないため、処理しませんでした。", "No action was taken because permission to process this application could not be confirmed.")
      setOp(id, { state: "failed", message })
      return { error: message }
    }
    // 結果が不明の要求がある間は、送らない（元の operationId で照会してから。画面を離れて戻った場合を含む）
    const prev = operations.get(id)
    if (prev && (prev.outcome === "sending" || rowOps[id]?.state !== "notice")) {
      setOp(id, { state: "unknown", message: unknownMessage, decision: prev.decision })
      return { unknown: unknownMessage }
    }
    const ticket = guard.begin(`decide:${id}`)
    if (!guard.isCurrent(ticket)) return "done"
    // 同じ内容（決定と版）の要求だけ、前の operationId を使い直す（届いていなかった要求の送り直し）
    const pending = prev && prev.decision === decision && prev.version === row.version ? { ...prev, outcome: "sending" as const } : { operationId: createOperationId(), decision, version: row.version, outcome: "sending" as const }
    operations.set(id, pending)
    setOp(id, { state: "saving", decision })
    try {
      const result = await api.applications.decide(scope, { id, expectedVersion: row.version, decision }, { operationId: pending.operationId })
      // 結果が確定した。画面を離れた後に応答が届いた場合も、記録は消す（同じ利用者と組織の記録だけ）
      operations.settle(id, pending.operationId)
      if (!guard.isLatest(ticket)) return "done"
      if (result.outcome === "succeeded") {
        setOp(id, null)
        setDecided((s) => ({ ...s, [id]: decision }))
        return "done"
      }
      // 競合（ほかの利用者が先に変更した）と、処理済み：最新の状態を取得し直す（同じ版のままでは、何度送っても拒否される）
      const stale = result.reason === "conflict" || result.code === "already-processed"
      const message = stale ? tr("ほかの利用者が先に変更しました。最新の状態を表示します。", "Another user changed this application first. The latest status is shown.") : (en ? "The application could not be processed." : result.message)
      setOp(id, { state: "failed", message })
      if (stale) latest.current.queue.reload()
      return { error: message }
    } catch (error) {
      if (isDefiniteFailure(error)) operations.settle(id, pending.operationId)
      else operations.markUnknown(id, pending.operationId)
      if (!guard.isLatest(ticket)) return "done"
      if (isDefiniteFailure(error)) {
        const message = classifyReferenceError(error) === "unauthenticated" ? tr("ログインし直してから、もう一度処理してください。", "Sign in again and retry.") : tr("処理できませんでした。", "The application could not be processed.")
        setOp(id, { state: "failed", message })
        return { error: message }
      }
      // 結果が不明：処理されたかわからない。operationId を保持し、照会するまで送り直さない
      setOp(id, { state: "unknown", message: unknownMessage, decision })
      return { unknown: unknownMessage }
    } finally {
      guard.release(ticket)
    }
  }

  const checkApplication = async (id: string) => {
    const pending = operations.get(id)
    const op = rowOps[id]
    if (!onlineRef.current) return
    if (!pending) {
      // 前の画面で送った要求の応答が、その後に届いて結果が確定した：最新の状態を取得し直して示す
      setOp(id, null)
      latest.current.queue.reload()
      return
    }
    const ticket = guard.begin(`decide:${id}`)
    if (!guard.isCurrent(ticket)) return
    setOp(id, { ...op, state: "checking" })
    try {
      const status = await api.operations.status(scope, pending.operationId)
      if (status.state !== "not-found") operations.settle(id, pending.operationId)
      if (!guard.isLatest(ticket)) return
      if (status.state === "applied") {
        setOp(id, null)
        setDecided((s) => ({ ...s, [id]: pending.decision }))
      } else if (status.state === "rejected") {
        setOp(id, { state: "failed", message: tr("処理されませんでした。最新の状態を確かめて、もう一度処理してください。", "The application was not processed. Check its latest status before trying again.") })
        latest.current.queue.reload()
      } else if (pending.outcome === "sending") {
        // 元の要求が進行中なら、照会時点の未検出は未実行の確定ではない。再送の案内を出さない。
        setOp(id, { state: "unknown", message: unknownMessage, decision: pending.decision })
      } else {
        // 届いていない：処理されていない。同じ内容なら、同じ operationId で、もう一度処理できる
        setOp(id, { state: "notice", message: tr("処理されていませんでした。もう一度処理できます。", "The application was not processed. You can try again.") })
      }
    } catch (error) {
      if (!guard.isLatest(ticket)) return
      const forbidden = classifyReferenceError(error) === "forbidden"
      setOp(id, { ...op, state: "unknown", message: forbidden ? tr("状態を確認する権限がありません。権限を確かめてから、もう一度確認してください。", "You do not have permission to check the status. Confirm your access and try again.") : tr("状態を確認できませんでした。接続を確かめてから、もう一度確認してください。", "The status could not be checked. Check the connection and try again.") })
    } finally {
      guard.release(ticket)
    }
  }

  // ---------------------------------------------------------------- ジョブの操作
  const [jobNotes, setJobNotes] = useState<Record<string, JobNote>>({})
  const [checkingJobs, setCheckingJobs] = useState<string[]>([])
  const [cancelling, setCancelling] = useState<string[]>([])
  const [cancelRequested, setCancelRequested] = useState<string[]>([])
  // 一覧（新しい順の 50 件）の外の処理のうち、この画面で確かめた処理の最新の状態（通知から指定された処理、対応が必要な古い処理）。
  // 一覧に加えて示し、確かめるたびに更新する（取得した時点の写しを使い続けない）。
  // 状態は、取得したデータのスコープ（利用者、組織、認可の版）と、その世代（pinGuard）とともに持つ。同じスコープと世代の間だけ、
  // 取得した最新の版を、一覧の外の処理の取得が失敗した場合（見つからない場合を含む）の表示に使う
  const pinGuard = useScopeGuard(dataScope)
  const [pinnedJobs, setPinnedJobs] = useState<Record<string, PinnedJob>>({})
  // 確かめた処理を一覧に加えるか、状態を更新する。確かめ始めたときのスコープと世代（at）が現在のものである場合だけ反映する
  // （スコープや認可の変更の後、A → B → A と戻った後、アンマウントの後に届いた応答を反映しない）
  const pin = (job: JobView, at: ScopeSnapshot) => {
    if (!pinGuard.isCurrent(at)) return
    setPinnedJobs((s) => updatePinned(s, [job], at, true))
  }
  // 取得の処理（fetcher）が読む、確かめた処理の ID（取得の条件のキーは変えない。取得し直すたびに含める）
  useEffect(() => {
    pinnedIdsRef.current = new Set(Object.keys(pinnedJobs))
  })
  // 取得し直した結果から、確かめた処理の状態を、版が新しい場合だけ更新する。useBrowseData が、現在のスコープの最新の要求の結果として
  // 受け入れた値（jobs.data）だけを使う。fetcher の中では書かない（受け入れられない古い要求や、別のスコープの要求の結果を反映しないため）
  useEffect(() => {
    const data = jobs.data
    if (!data) return
    const at = pinGuard.capture()
    if (!pinGuard.isCurrent(at)) return
    setPinnedJobs((s) => updatePinned(s, [...data.jobs, ...data.attention, ...data.pinned], at, false))
  }, [jobs.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const cancelOps = useRef(new Map<string, string>())
  const note = (job: Pick<JobView, "id" | "state">, text: string) => setJobNotes((s) => ({ ...s, [job.id]: { state: job.state, text } }))
  const cancelJob = async (job: JobView) => {
    if (!onlineRef.current) return
    const allowed = decideAccess(access.latest(), { permissions: ["imports.run"] })
    if (!allowed.allowed) {
      note(job, tr("キャンセルする権限を確認できないため、要求しませんでした。", "Cancellation was not requested because permission could not be confirmed."))
      return
    }
    const ticket = guard.begin(`cancel:${job.id}`)
    const operationId = cancelOps.current.get(job.id) ?? createOperationId()
    cancelOps.current.set(job.id, operationId)
    setCancelling((s) => [...s, job.id])
    try {
      const result = await api.jobs.cancel(scope, { jobId: job.id }, { operationId })
      if (!guard.isLatest(ticket)) return
      cancelOps.current.delete(job.id)
      if (result.outcome === "succeeded") {
        setCancelRequested((s) => [...s, job.id])
        note(result.value, tr("キャンセルを要求しました。処理が止まるまで、状態は変わります。", "Cancellation requested. The status may change until the job stops."))
      } else note(job, en ? "Cancellation could not be requested." : result.message)
      latest.current.jobs.reload()
    } catch (error) {
      if (!guard.isLatest(ticket)) return
      if (isDefiniteFailure(error)) {
        cancelOps.current.delete(job.id)
        note(job, tr("キャンセルを要求できませんでした。", "Cancellation could not be requested."))
      } else {
        // 結果が不明：同じ operationId を保持する。取得し直した状態がまだ処理中なら、もう一度キャンセルできる
        // （同じ operationId で送るため、要求が届いていた場合も、二重のキャンセルにはならない）
        note(job, tr("キャンセルの要求が届いたかを確認できません。処理が続いている場合は、もう一度キャンセルすると、同じ要求として送り直します。", "The cancellation request could not be confirmed. If the job continues, retrying cancellation sends the same request."))
      }
      latest.current.jobs.reload()
    } finally {
      guard.release(ticket)
      setCancelling((s) => s.filter((id) => id !== job.id))
    }
  }
  const checkJob = async (job: JobView) => {
    if (!onlineRef.current) return
    const ticket = guard.begin(`check:${job.id}`)
    // 確かめ始めたときの、取得したデータのスコープと世代（認可の版の変更も含めて照合する）
    const pinAt = pinGuard.capture()
    setCheckingJobs((s) => [...s, job.id])
    try {
      const current = await api.jobs.get(scope, job.id)
      // 操作が最新で、確かめ始めたときの取得したデータのスコープと世代（認可の版を含む）が現在のものである場合だけ反映する
      // （認可を確かめ直した後に届いた前の認可の結果は、文としても示さない。一覧は、新しい認可で取得し直される）
      if (!guard.isLatest(ticket) || !pinGuard.isCurrent(pinAt)) return
      const at = clockTime(backend.clock.now(), timeZone)
      // 取得した一覧に含まれない処理は、確かめるたびに最新の状態で一覧に加える（更新する）。
      // 結果の知らせ：一覧に示していた処理が終わった状態に変わった場合は、JobStatusList が読み上げる（二重に伝えない）。
      // それ以外（初めて一覧に加える処理、終わっていない状態への変化）は、文で知らせる
      const inFetchedList = (jobs.data?.jobs ?? []).some((j) => j.id === job.id)
      // 一覧の外で確かめた処理は、現在のスコープと世代の状態を持つもの（表示に使うもの）だけを「示していた」とする
      const pinnedEntry = pinnedJobs[job.id]
      const shownBefore = (inFetchedList && (!shownJobs || shownJobs.includes(job.id))) || (pinnedEntry !== undefined && pinGuard.isCurrent(pinnedEntry.at))
      if (!current) note(job, tr("処理が見つかりません。", "Job not found."))
      else {
        if (!inFetchedList) pin(current, pinAt)
        if (current.state === job.state) note(current, en ? `Checked at ${at}. The result is still unknown.` : `${at} に確認しました。まだ結果を確認できません。`)
        else if (!shownBefore || current.state === "queued" || current.state === "running" || current.state === "cancel-requested") note(current, en ? `Checked at ${at}. Status: ${current.state.replaceAll("-", " ")}` : `${at} に確認しました。結果：${jobStateLabels[current.state]}`)
      }
      latest.current.jobs.reload()
    } catch {
      if (!guard.isLatest(ticket) || !pinGuard.isCurrent(pinAt)) return
      note(job, tr("状態を確認できませんでした。もう一度確認してください。", "The status could not be checked. Try again."))
    } finally {
      guard.release(ticket)
      setCheckingJobs((s) => s.filter((id) => id !== job.id))
    }
  }

  // 指定された処理（通知から開いた場合など）：一覧の上位にない場合は、ID で確かめる（古い処理を「見つかりません」としない）
  const [extraJob, setExtraJob] = useState<{ id: string; job: JobView | null } | null>(null)
  const listedFocus = params.jobId ? (jobs.data?.jobs.some((j) => j.id === params.jobId) ?? null) : null
  useEffect(() => {
    if (!params.jobId || listedFocus !== false || extraJob?.id === params.jobId) return
    const ticket = guard.begin("focus-job")
    const pinAt = pinGuard.capture()
    api.jobs
      .get(scope, params.jobId)
      .then((job) => {
        // 操作が最新で、確かめ始めたときの取得したデータのスコープと世代が現在のものである場合だけ反映する
        // （反映しない場合は extraJob を設定しないため、新しいスコープの一覧を取得した後に、この効果がもう一度確かめる）
        if (!guard.isLatest(ticket) || !pinGuard.isCurrent(pinAt)) return
        setExtraJob({ id: params.jobId!, job })
        if (job) pin(job, pinAt)
      })
      // 確かめられなかった場合は、次に一覧を取得したときに、もう一度確かめる（「見つかりません」と断定しない）
      .catch(() => {})
      .finally(() => guard.release(ticket))
  }, [params.jobId, listedFocus, jobs.data]) // eslint-disable-line react-hooks/exhaustive-deps
  // 指定された処理が保留中の新着だった場合は、一覧に加える
  useEffect(() => {
    if (params.jobId && listedFocus && shownJobs && !shownJobs.includes(params.jobId)) setShownJobs((s) => [params.jobId!, ...(s ?? [])])
  }, [params.jobId, listedFocus, shownJobs])

  const linkTo = (dest: ReferenceDestination): DashboardLink => {
    const link = router.linkProps(dest)
    return { href: link.href, onClick: (event) => link.onClick(event) }
  }

  // ---------------------------------------------------------------- Page の props
  const userId = session?.userId ?? scope.userId
  const canCancel = (j: JobView) =>
    j.kind === "import" && j.startedBy !== null && (j.state === "queued" || j.state === "running") && (j.startedBy === userId || access.grants?.isOwner === true) && access.grants?.permissions.includes("imports.run") === true

  const regionOf = <T,>(r: { status: BrowseDataStatus; refreshFailed: boolean; reload: () => void }, data: T | undefined, label: string | null, unavailable: OperationalRegion<T>["unavailable"] = null): OperationalRegion<T> => ({
    status: r.status,
    data,
    refreshFailed: r.refreshFailed,
    staleLabel: label,
    onRetry: r.reload,
    unavailable,
  })

  const w = workload.data
  const hours = organization.data?.basics.businessHours
  const workloadView = w
    ? {
        dayLabel: en ? `${monthDay(w.summary.day)} (today)` : `${monthDay(w.summary.day)}（今日）`,
        received: w.summary.received,
        processed: w.summary.processed,
        pending: w.summary.pending,
        inReview: w.summary.inReview,
        dailyTarget: w.dailyTarget,
        businessHours: { label: hours ? `${hours.start}${en ? "–" : "〜"}${hours.end}` : null, elapsed: w.summary.businessHoursElapsed },
        asOfLabel: clockTime(w.meta.asOf, timeZone),
        days: w.byDay.map((d) => ({ key: d.day, label: monthDay(d.day), fullLabel: en ? dateTime(new Date(`${d.day}T00:00:00Z`).getTime(), "UTC", "en").split(" ")[0] : fullDay(d.day), values: { processed: d.processed, received: d.received }, inProgress: d.day === w.summary.day })),
        jobs: { running: w.jobs.running + w.jobs["cancel-requested"], queued: w.jobs.queued, needsReview: w.jobs.unknown + w.jobs.failed + w.jobs.partial },
      }
    : undefined

  const queueRows: QueueRow[] = useMemo(() => {
    if (!queue.data || !shownApps) return []
    const byId = new Map(queue.data.rows.map((a) => [a.id, a]))
    return shownApps
      .map((id) => byId.get(id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .map((a) => {
        const done = a.status === "approved" || a.status === "rejected"
        const verb = a.status === "approved" ? tr("承認", "approved") : tr("却下", "rejected")
        // 自分の処理は、照会の前に取得し直した結果で分かった場合も「承認しました」と示す（結果が不明だった処理を含む）
        const processedLabel = decided[a.id] ? decisionLabel(decided[a.id], locale) : (done ? (en ? `${a.assigneeId === userId ? "You" : a.assigneeName ?? "Another user"} ${verb} this application` : (a.assigneeId === userId ? `${verb}しました` : `${a.assigneeName ?? "ほかの利用者"}が${verb}しました`)) : null)
        return {
          id: a.id,
          version: a.version,
          title: a.companyName,
          // 担当者は別の部分にする（名前の途中で改行しない。QueueRow.detail）
          detail: en ? [planDisplayName(a.planId, locale), a.assigneeName ? `Assigned to ${a.assigneeName}` : "Unassigned"] : [planName(a.planId), a.assigneeName ? `担当 ${a.assigneeName}` : "担当なし"],
          statusLabel: en ? ({ received: "Received", "in-review": "In review", approved: "Approved", rejected: "Rejected" } as Record<typeof a.status, string>)[a.status] : applicationStatusLabels[a.status],
          // 受け付けた日時。状態の「受付」/ "Received" と同じ語にしない（「受付・… 受付」と重なった。v0.1.2 から）
          receivedLabel: en ? `Submitted ${dateTime(a.receivedAt, timeZone, locale)}` : `${dateTime(a.receivedAt, timeZone)} 申込`,
          processedLabel,
          operation: processedLabel ? null : (rowOps[a.id] ?? null),
          link: a.customerId ? { label: en ? `View ${a.companyName} details` : `${a.companyName}の詳細`, ...linkTo(destination("data.detail", { customerId: a.customerId })) } : undefined,
        }
      })
  }, [queue.data, shownApps, decided, rowOps, timeZone, userId, locale]) // eslint-disable-line react-hooks/exhaustive-deps

  const toItem = (j: JobView): OperationalJob => {
    const state = displayJobState(toJobSnapshot(j), cancelRequested.includes(j.id))
    const terminal = !(state === "queued" || state === "running" || state === "cancel-requested")
    const n = jobNotes[j.id]
    return {
      id: j.id,
      name: en ? englishJobTitle(j.title) : j.title,
      state,
      progress: j.total > 0 ? { done: j.done, total: j.total } : null,
      startedLabel: en ? `Started ${dateTime(j.createdAt, timeZone, locale)} · ${j.startedByName ?? "System"}` : `${dateTime(j.createdAt, timeZone)} 開始・${j.startedByName ?? "システム"}`,
      resultLabel:
        state === "unknown"
          ? (en ? `${j.done.toLocaleString("en-US")} of ${j.total.toLocaleString("en-US")} processed; remaining results unknown` : `処理を確認できた件数 ${j.done.toLocaleString("ja-JP")} / ${j.total.toLocaleString("ja-JP")}件（残りの結果は不明）`)
          : terminal && j.done > 0
            ? (en ? `${j.succeeded.toLocaleString("en-US")} succeeded, ${j.failed.toLocaleString("en-US")} failed (${j.done.toLocaleString("en-US")} of ${j.total.toLocaleString("en-US")} processed)` : `成功 ${j.succeeded.toLocaleString("ja-JP")}件、失敗 ${j.failed.toLocaleString("ja-JP")}件（処理した ${j.done.toLocaleString("ja-JP")} / ${j.total.toLocaleString("ja-JP")}件）`)
            : null,
      onCancel: canCancel(j) && !cancelling.includes(j.id) && !cancelRequested.includes(j.id) ? () => void cancelJob(j) : undefined,
      check: state === "unknown" ? { onCheck: () => void checkJob(j), checking: checkingJobs.includes(j.id) } : null,
      link: j.kind === "import" ? { label: tr("取り込みの結果を確認", "View import results"), accessibleLabel: en ? `View ${englishJobTitle(j.title)} results` : `${j.title}の結果を確認`, ...linkTo(destination("workflow.import", { jobId: j.id })) } : undefined,
      // 要求の文は、示したときのジョブの状態のままの間だけ示す（状態が変わった後に、古い文を残さない）
      message: n && n.state === j.state ? n.text : null,
    }
  }
  const listedIds = new Set((jobs.data?.jobs ?? []).map((j) => j.id))
  // 一覧の外で確かめた処理：取得し直した「対応が必要な処理」か一覧の外の処理の取得に同じ処理があれば、その状態を使う（新しい方）。
  // 確かめた処理の状態は、現在のスコープと世代で取得したものだけを使う（別のスコープ、前の認可、A → B → A の前の世代の状態を示さない）
  const freshById = new Map([...(jobs.data?.attention ?? []), ...(jobs.data?.pinned ?? [])].map((j) => [j.id, j]))
  const pinned = Object.values(pinnedJobs)
    .filter((p) => !listedIds.has(p.job.id))
    .flatMap((p) => {
      const fresh = freshById.get(p.job.id)
      const known = pinGuard.isCurrent(p.at) ? p.job : null
      if (fresh && (!known || fresh.revision >= known.revision)) return [fresh]
      return known ? [known] : []
    })
  const allJobs = [...(jobs.data?.jobs ?? []), ...pinned]
  const pinnedIds = new Set(pinned.map((j) => j.id))
  const jobItems = allJobs.filter((j) => !shownJobs || shownJobs.includes(j.id) || pinnedIds.has(j.id)).map(toItem)
  const heldItems = heldJobs.map(toItem)
  const attentionItems = (jobs.data?.attention ?? []).filter((j) => !pinnedIds.has(j.id)).map(toItem)

  const processPresentation = presentAction(decideAccess(access, { permissions: ["applications.process"] }), { relevance: "task" })
  const processReason = processPresentation.mode === "disabled" ? (en ? (processPresentation.reason.kind === "authorization" ? "You do not have permission to process applications." : "Checking your permissions. Actions are unavailable until they are confirmed.") : restrictionText(processPresentation.reason, { permission: (p) => permissionById.get(p as PermissionId)?.label ?? p })) : null

  const focusStatus = !params.jobId || !jobs.data ? null : listedFocus ? "found" : extraJob?.id === params.jobId ? (extraJob.job ? "found" : "missing") : null
  const focusJob = params.jobId && focusStatus ? { id: params.jobId, status: focusStatus as "found" | "missing" } : null
  const updatedAt = Math.max(w?.meta.fetchedAt ?? 0, jobs.data?.fetchedAt ?? 0, queue.data?.fetchedAt ?? 0)

  // 認可の確認の失敗から再試行したときに、フォーカスを次の表示の h1 へ移す（context-refresh.tsx）
  const accessFailed = content.mode === "pending" && (content.status === "error" || content.status === "stale")
  const display: ContextDisplay = content.mode === "hidden" ? "hidden" : accessFailed ? "access-error" : "content"
  if (content.mode === "hidden") {
    return (
      <ContextDisplayFocus display={display} heading={heading}>
        <PageLayout width="wide">
          <AccessState kind="forbidden" title={tr("業務の状況を表示する権限がありません", "You do not have permission to view operations")} description={tr("必要な場合は、組織の管理者に閲覧の権限を依頼してください。", "Ask a workspace administrator for access if needed.")} data-testid="ops-forbidden" />
        </PageLayout>
      </ContextDisplayFocus>
    )
  }
  // 認可を確かめられない（通信の失敗。前の権限の再確認に失敗した stale を含む）：読み込み中のまま止めず、理由と取得し直す操作を示す
  if (accessFailed) {
    return (
      <ContextDisplayFocus display={display} heading={heading}>
        <PageLayout width="wide" data-testid="ops-access-error">
          <h1 ref={heading} className="text-page-title">{tr("業務の状況", "Operations")}</h1>
          <DataRegionError title={tr("権限を確認できませんでした", "Could not verify permission")} description={tr("接続を確かめてから、もう一度確認してください。権限を確認するまで、業務の情報は表示しません。", "Check the connection and try again. Operations data is hidden until permission is verified.")} onRetry={access.reload} retryLabel={tr("もう一度確認", "Check again")} />
        </PageLayout>
      </ContextDisplayFocus>
    )
  }

  return (
    <ContextDisplayFocus display={display} heading={heading}>
      <OperationalDashboard
        locale={locale}
        accessChecking={content.mode === "pending"}
        // 説明を置かない：模擬のデータであることは、ほかの Pages と同じく画面の下の「検証用の操作（模擬のデータ。製品の画面ではありません）」で示し、
        // 画面の目的（申込とシステムの処理の状況）は、各領域の見出しで示す
        connection={{
          status: connectivity.status,
          // 認可を確かめ直している間は、操作を止めたままにする
          checkingAccess: online && access.status === "refreshing",
          checking: connectivity.checking,
          onCheck: () => void connectivity.check(),
          lastConfirmedLabel: connectivity.confirmedAt ? clockTime(connectivity.confirmedAt, timeZone) : null,
        }}
        // 接続と機能の問題は、ヘッダーが示していれば、タイトルの右に繰り返さない
        systemStateInHeader={shared}
        updates={{
          auto,
          onAutoChange: (next) => {
            setAuto(next)
            // 止めている間に届いた知らせの分を、再開した時点で取得し直す
            if (next) reloadAll()
          },
          onRefresh: reloadAll,
          updatedLabel: updatedAt > 0 ? (en ? `Updated ${clockTime(updatedAt, timeZone)}` : `${clockTime(updatedAt, timeZone)} に更新`) : null,
          // 最初の取得を待っている間（権限の確認中を含む。確認が終わるまで取得を始めない）は、現在の時刻で同じ形の文を作り、同じ大きさの場所を確保する。
          // 3 つの領域がすべて取得しない状態（機能の停止）では置かない（更新の時刻は示されないため）
          updatedPlaceholder: updatedAt === 0 && (content.mode === "pending" || [workload, jobs, queue].some((r) => r.status === "loading")) ? (en ? `Updated ${clockTime(backend.clock.now(), timeZone)}` : `${clockTime(backend.clock.now(), timeZone)} に更新`) : null,
          refreshing: workload.status === "refreshing" || jobs.status === "refreshing" || queue.status === "refreshing",
        }}
        services={{
          status: services.status,
          data: health ? { items: (Object.keys(health) as ServiceComponent[]).map((c) => ({ id: c, label: en ? c.replaceAll("-", " ") : serviceComponentLabels[c], health: health[c] as ServiceHealth, impact: en ? ({ analytics: "today's activity and trends", applications: "application list and processing", imports: "import and system jobs" } as Partial<Record<ServiceComponent, string>>)[c] : impact[c] })) } : undefined,
          refreshFailed: services.refreshFailed,
          onRetry: services.reload,
        }}
        workload={regionOf(workload, workloadView, w ? (en ? `Results as of ${clockTime(w.meta.asOf, timeZone)}` : `${clockTime(w.meta.asOf, timeZone)}時点の結果`) : null, unavailableOf(regionService.workload))}
        queue={regionOf(queue, queue.data ? { rows: queueRows, total: queue.data.total } : undefined, queue.data ? (en ? `Results as of ${clockTime(queue.data.fetchedAt, timeZone)}` : `${clockTime(queue.data.fetchedAt, timeZone)}時点の結果`) : null, unavailableOf(regionService.queue))}
        queueActions={{
          presentation: processPresentation,
          reason: processReason,
          onApprove: (id) => void decide(id, "approved"),
          onReject: async (id, version) => {
            const r = await decide(id, "rejected", version)
            return r === "done" ? undefined : r
          },
          onCheck: (id) => void checkApplication(id),
        }}
        jobs={regionOf(jobs, jobs.data ? { items: jobItems, held: heldItems, attention: attentionItems } : undefined, jobs.data ? (en ? `Results as of ${clockTime(jobs.data.fetchedAt, timeZone)}` : `${clockTime(jobs.data.fetchedAt, timeZone)}時点の結果`) : null, unavailableOf(regionService.jobs))}
        held={{
          queue: heldApps.length
            ? {
                count: heldApps.length,
                onShow: () => {
                  focusAfterShow.current = `[data-application-id="${heldApps[0]}"]`
                  setShownApps((s) => [...(s ?? []), ...heldApps])
                },
              }
            : null,
          jobs: heldJobs.length
            ? {
                count: heldJobs.length,
                onShow: () => {
                  focusAfterShow.current = `[data-job-id="${heldJobs[0].id}"]`
                  setShownJobs((s) => [...heldJobs.map((j) => j.id), ...(s ?? [])])
                },
              }
            : null,
        }}
        focusJob={focusJob}
      />
    </ContextDisplayFocus>
  )
}
