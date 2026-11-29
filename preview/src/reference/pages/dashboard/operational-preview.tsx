import { useEffect, useMemo, useRef, useState } from "react"

import { decideAccess, presentAction, resolveContentAccess, restrictionText, useAccess } from "@/patterns/access"
import { AccessState } from "@/patterns/access-state"
import { useBrowseData, type BrowseDataStatus } from "@/patterns/browse-data"
import { PageLayout } from "@/patterns/page-layout"
import { useScopeGuard } from "@/patterns/scope-guard"
import { displayJobState, type ServiceHealth } from "@/patterns/system-status"
import { useConnectivity } from "@/patterns/system-status-hooks"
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
import { ReferencePreview, useAccessSignal, useDataSignal, useReferenceSignal, type ReferencePageContext } from "../../adapter"
import { clockTime, dateTime, fullDay, monthDay } from "./dashboard-preview-shared"

// Operational Dashboard の個別のプレビュー（#/pages-operational-dashboard）。
// 模擬のバックエンド（analytics.operations、applications、jobs、system）とルーターを、Registry の Page の props に対応させる。
// - 接続：useConnectivity（疎通の確認は system.probe）。確認するまでは unknown（正常と扱わない）。
// - 更新：業務データとジョブの知らせで取得し直す（自動の更新を止めた間は取得しない）。更新の頻度は、この製品の側の判断。
// - 新着の保留：表示している申込とジョブの ID を持ち、新しく届いたものは件数だけを示す。押したときに一覧へ加える。
//   表示中の行の値（状態、処理済み）は、その場で書き換える（行の順序、フォーカス、操作の対象を変えない）。
// - 機能の障害：system.status の機能の状態が outage、maintenance の間は、その機能の要求を送らず、その領域だけに障害を示す。
// - 申込の処理：実行の直前に decideAccess(access.latest())。operationId を要求ごとに 1 つ作り、結果が不明の間は保持し、
//   operations.status で照会する（再実行しない）。
// - ジョブ：キャンセルの要求は、停止の確認ではない。結果が不明のジョブは jobs.get で照会する（再実行しない）。

export function OperationalDashboardPreview() {
  return (
    <ReferencePreview
      base="pages-operational-dashboard"
      initial={destination("dashboard.operational")}
      routes={{ "dashboard.operational": (context) => context.scope && <OperationalScreen {...context} scope={context.scope} /> }}
    />
  )
}

type Ctx = ReferencePageContext<"dashboard.operational"> & { scope: RequestScope }

/** 領域の要求が使う機能。機能が止まっている間は、その領域の要求を送らない */
const regionService = { workload: "analytics", queue: "applications", jobs: "imports" } as const satisfies Record<string, ServiceComponent>
const blocking = (h: ServiceHealth | undefined) => h === "outage" || h === "maintenance"
const impact: Partial<Record<ServiceComponent, string>> = {
  analytics: "今日の処理の件数と推移",
  applications: "申込の一覧と処理",
  imports: "取り込みと処理の状況",
}

type Decision = { label: string; by: "self" | "other" }
type RowOp = { state: "saving" | "unknown" | "checking" | "failed"; message?: string; decision?: "approved" | "rejected" }

function OperationalScreen({ params, backend, router, scope, session }: Ctx) {
  const api = backend.api
  const scopeKey = referenceScopeKey(scope)
  const accessSignal = useAccessSignal(scope.workspaceId)
  const access = useAccess<string, string, ReferenceGrants>({ scopeKey, revision: accessSignal, fetcher: ({ signal }) => api.access.get(scope, { signal }) })
  const content = resolveContentAccess(access, { view: ["analytics.view", "applications.view"] })
  const verified = content.mode === "edit" || content.mode === "read-only"
  const dataScope = referenceDataScopeKey({ ...scope, authzRevision: verified && access.grants ? access.grants.revision : "unverified" })
  const timeZone = access.grants?.workspace.timeZone ?? "Asia/Tokyo"

  // ---------------------------------------------------------------- 更新の方式
  const dataSignal = useDataSignal(scope.workspaceId)
  const jobSignal = useReferenceSignal((e) => e.type === "job" && e.workspaceId === scope.workspaceId)
  const systemSignal = useReferenceSignal((e) => e.type === "system")
  const [auto, setAuto] = useState(true)
  const [manual, setManual] = useState(0)
  const [frozen, setFrozen] = useState({ data: dataSignal, job: jobSignal })
  const live = { data: dataSignal, job: jobSignal }
  const signals = auto ? live : frozen
  const changeAuto = (next: boolean) => {
    if (!next) setFrozen(live)
    setAuto(next)
  }
  const refresh = () => {
    setFrozen(live)
    setManual((n) => n + 1)
  }

  // ---------------------------------------------------------------- 接続と機能の状態
  const connectivity = useConnectivity({ probe: ({ signal }) => api.system.probe({ signal }), retry: { maxAttempts: 1 }, now: () => backend.clock.now(), target: scopeKey })
  const checkRef = useRef(connectivity.check)
  useEffect(() => {
    checkRef.current = connectivity.check
  })
  // 接続とサービスの状態が変わった知らせで、疎通を確かめ直す
  useEffect(() => {
    if (systemSignal > 0) checkRef.current()
  }, [systemSignal])
  const services = useBrowseData({ query: { systemSignal, manual }, scopeKey: dataScope, enabled: verified, fetcher: (_q, { signal }) => api.system.status({ signal }) })
  const health = services.data?.components
  const unavailableOf = (c: ServiceComponent) => (health && blocking(health[c]) ? { serviceLabel: serviceComponentLabels[c], health: health[c] as ServiceHealth } : null)

  // 接続が回復したら、認可と各領域を取得し直す（切断の間の失敗を残さない）。更新の要求は送り直さない
  const recovered = connectivity.lastOutage?.seq ?? 0
  const accessReload = useRef(access.reload)
  useEffect(() => {
    accessReload.current = access.reload
  })
  useEffect(() => {
    if (recovered === 0) return
    accessReload.current()
    setManual((n) => n + 1)
  }, [recovered])

  // ---------------------------------------------------------------- 今日の処理
  const workload = useBrowseData({
    query: { data: signals.data, job: signals.job, manual },
    scopeKey: dataScope,
    enabled: verified && !unavailableOf(regionService.workload),
    fetcher: (_q, { signal }) => api.analytics.operations(scope, { signal }),
  })

  // ---------------------------------------------------------------- 申込（処理の対象）
  const queue = useBrowseData({
    query: { data: signals.data, manual },
    scopeKey: dataScope,
    enabled: verified && !unavailableOf(regionService.queue),
    fetcher: (_q, { signal }) => api.applications.list(scope, { limit: 500 }, { signal }),
  })
  // 表示している申込（最初の取得の時点で処理を待っていたもの）。新しく届いた申込は、押すまで加えない
  const [shownApps, setShownApps] = useState<string[] | null>(null)
  const pendingIds = (queue.data?.rows ?? []).filter((a) => a.status === "received" || a.status === "in-review").map((a) => a.id)
  useEffect(() => {
    if (shownApps === null && queue.status === "ready" && queue.data) setShownApps(pendingIds)
  }, [queue.status, queue.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const heldApps = shownApps ? pendingIds.filter((id) => !shownApps.includes(id)) : []

  // ---------------------------------------------------------------- ジョブ
  const jobs = useBrowseData({
    query: { job: signals.job, manual },
    scopeKey: dataScope,
    enabled: verified && !unavailableOf(regionService.jobs),
    fetcher: (_q, { signal }) => api.jobs.list(scope, { limit: 50 }, { signal }),
  })
  const [shownJobs, setShownJobs] = useState<string[] | null>(null)
  useEffect(() => {
    if (shownJobs === null && jobs.status === "ready" && jobs.data) setShownJobs(jobs.data.jobs.map((j) => j.id))
  }, [jobs.status, jobs.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const heldJobs = shownJobs ? (jobs.data?.jobs ?? []).filter((j) => !shownJobs.includes(j.id)) : []

  // 新しく加えた最初の項目へフォーカスを移す（押したボタンがなくなるため。body に落とさない）
  const focusAfterShow = useRef<string | null>(null)
  useEffect(() => {
    if (!focusAfterShow.current) return
    const el = document.querySelector<HTMLElement>(focusAfterShow.current)
    focusAfterShow.current = null
    el?.focus()
  })

  // ---------------------------------------------------------------- 申込の処理
  const guard = useScopeGuard(scopeKey)
  const operations = useRef(new Map<string, string>())
  const [rowOps, setRowOps] = useState<Record<string, RowOp>>({})
  const [decided, setDecided] = useState<Record<string, Decision>>({})
  const setOp = (id: string, op: RowOp | null) =>
    setRowOps((s) => {
      const next = { ...s }
      if (op) next[id] = op
      else delete next[id]
      return next
    })
  const decisionLabel = (d: "approved" | "rejected") => (d === "approved" ? "承認しました" : "却下しました")

  /** 申込を処理する。結果が確定したら operationId を捨て、不明の間は保持する */
  const decide = async (id: string, decision: "approved" | "rejected"): Promise<"done" | { error: string } | { unknown: string }> => {
    const row = queue.data?.rows.find((r) => r.id === id)
    if (!row) return { error: "申込が見つかりません。" }
    const allowed = decideAccess(access.latest(), { permissions: ["applications.process"] })
    if (!allowed.allowed) {
      const message = "申込を処理する権限を確認できないため、処理しませんでした。"
      setOp(id, { state: "failed", message })
      return { error: message }
    }
    const ticket = guard.begin(`decide:${id}`)
    let operationId = operations.current.get(id)
    if (!operationId) {
      operationId = createOperationId()
      operations.current.set(id, operationId)
    }
    setOp(id, { state: "saving", decision })
    try {
      const result = await api.applications.decide(scope, { id, expectedVersion: row.version, decision }, { operationId })
      if (!guard.isLatest(ticket)) return "done"
      operations.current.delete(id)
      if (result.outcome === "succeeded") {
        setOp(id, null)
        setDecided((s) => ({ ...s, [id]: { label: decisionLabel(decision), by: "self" } }))
        return "done"
      }
      const message = result.code === "already-processed" ? "この申込は、すでに処理されています。" : result.message
      setOp(id, { state: "failed", message })
      if (result.code === "already-processed") queue.reload()
      return { error: message }
    } catch (error) {
      if (!guard.isLatest(ticket)) return "done"
      if (isDefiniteFailure(error)) {
        operations.current.delete(id)
        const message = classifyReferenceError(error) === "unauthenticated" ? "ログインし直してから、もう一度処理してください。" : "処理できませんでした。"
        setOp(id, { state: "failed", message })
        return { error: message }
      }
      // 結果が不明：処理されたかわからない。operationId を保持し、照会するまで送り直さない
      const message = "処理されたかを確認できません。もう一度処理せずに、結果を照会してください。"
      setOp(id, { state: "unknown", message, decision })
      return { unknown: message }
    } finally {
      guard.release(ticket)
    }
  }

  const checkApplication = async (id: string) => {
    const operationId = operations.current.get(id)
    const op = rowOps[id]
    if (!operationId) return
    const ticket = guard.begin(`decide:${id}`)
    setOp(id, { ...op, state: "checking" })
    try {
      const status = await api.operations.status(scope, operationId)
      if (!guard.isLatest(ticket)) return
      if (status.state === "applied") {
        operations.current.delete(id)
        setOp(id, null)
        setDecided((s) => ({ ...s, [id]: { label: op?.decision ? decisionLabel(op.decision) : "処理されていました", by: "self" } }))
      } else if (status.state === "rejected") {
        operations.current.delete(id)
        setOp(id, { state: "failed", message: "処理されませんでした。内容を確かめて、もう一度処理してください。" })
        queue.reload()
      } else {
        // 届いていない：処理されていない。同じ operationId で、もう一度処理できる
        setOp(id, null)
      }
    } catch {
      if (!guard.isLatest(ticket)) return
      setOp(id, { ...op, state: "unknown", message: "照会できませんでした。接続を確かめてから、もう一度照会してください。" })
    } finally {
      guard.release(ticket)
    }
  }

  // ---------------------------------------------------------------- ジョブの操作
  const [jobMessages, setJobMessages] = useState<Record<string, string>>({})
  const [checkingJobs, setCheckingJobs] = useState<string[]>([])
  const cancelOps = useRef(new Map<string, string>())
  const cancelJob = async (job: JobView) => {
    const allowed = decideAccess(access.latest(), { permissions: ["imports.run"] })
    if (!allowed.allowed) {
      setJobMessages((s) => ({ ...s, [job.id]: "キャンセルする権限を確認できないため、要求しませんでした。" }))
      return
    }
    const ticket = guard.begin(`cancel:${job.id}`)
    const operationId = cancelOps.current.get(job.id) ?? createOperationId()
    cancelOps.current.set(job.id, operationId)
    try {
      const result = await api.jobs.cancel(scope, { jobId: job.id }, { operationId })
      if (!guard.isLatest(ticket)) return
      cancelOps.current.delete(job.id)
      setJobMessages((s) => ({ ...s, [job.id]: result.outcome === "succeeded" ? "キャンセルを要求しました。処理が止まるまで、状態は変わります。" : result.message }))
      jobs.reload()
    } catch {
      if (!guard.isLatest(ticket)) return
      setJobMessages((s) => ({ ...s, [job.id]: "キャンセルの要求が届いたかを確認できません。処理の状況を取得し直してください。" }))
    } finally {
      guard.release(ticket)
    }
  }
  const checkJob = async (job: JobView) => {
    const ticket = guard.begin(`check:${job.id}`)
    setCheckingJobs((s) => [...s, job.id])
    try {
      const current = await api.jobs.get(scope, job.id)
      if (!guard.isLatest(ticket)) return
      const at = clockTime(backend.clock.now(), timeZone)
      setJobMessages((s) => ({
        ...s,
        [job.id]: !current ? "処理が見つかりません。" : current.state === "unknown" ? `${at} に照会しました。まだ結果を確認できません。` : `${at} に照会しました。`,
      }))
      jobs.reload()
    } catch {
      if (!guard.isLatest(ticket)) return
      setJobMessages((s) => ({ ...s, [job.id]: "照会できませんでした。もう一度照会してください。" }))
    } finally {
      guard.release(ticket)
      setCheckingJobs((s) => s.filter((id) => id !== job.id))
    }
  }

  // 移動の前に何も記録しない（この画面の状態は、戻ったときに取得し直す）。移動はルーターのリンクで行う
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
  const workloadView = w
    ? {
        dayLabel: `${monthDay(w.summary.day)}（今日）`,
        received: w.summary.received,
        processed: w.summary.processed,
        pending: w.summary.pending,
        inReview: w.summary.inReview,
        dailyTarget: w.dailyTarget,
        businessHours: { label: null, elapsed: w.summary.businessHoursElapsed },
        asOfLabel: clockTime(w.meta.asOf, timeZone),
        days: w.byDay.map((d) => ({ key: d.day, label: monthDay(d.day), fullLabel: fullDay(d.day), values: { processed: d.processed, received: d.received }, inProgress: d.day === w.summary.day })),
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
        const mine = decided[a.id]
        const verb = a.status === "approved" ? "承認" : "却下"
        // 自分の処理は、照会の前に取得し直した結果で分かった場合も「承認しました」と示す（結果が不明だった処理を含む）
        const processedLabel = mine ? mine.label : done ? (a.assigneeId === userId ? `${verb}しました` : `${a.assigneeName ?? "ほかの利用者"}が${verb}しました`) : null
        return {
          id: a.id,
          title: a.companyName,
          detail: `${planName(a.planId)}・${a.assigneeName ? `担当 ${a.assigneeName}` : "担当なし"}`,
          statusLabel: applicationStatusLabels[a.status],
          receivedLabel: `${dateTime(a.receivedAt, timeZone)} 受付`,
          processedLabel,
          operation: processedLabel ? null : (rowOps[a.id] ?? null),
          link: a.customerId ? { label: "顧客の詳細", ...linkTo(destination("data.detail", { customerId: a.customerId })) } : undefined,
        }
      })
  }, [queue.data, shownApps, decided, rowOps, timeZone, userId]) // eslint-disable-line react-hooks/exhaustive-deps

  const jobItems: OperationalJob[] = (jobs.data?.jobs ?? [])
    .filter((j) => !shownJobs || shownJobs.includes(j.id))
    .map((j) => {
      const state = displayJobState(toJobSnapshot(j), false)
      const terminal = !(state === "queued" || state === "running" || state === "cancel-requested")
      return {
        id: j.id,
        name: j.title,
        state,
        progress: j.total > 0 ? { done: j.done, total: j.total } : null,
        startedLabel: `${dateTime(j.createdAt, timeZone)} 開始・${j.startedByName ?? "システム"}`,
        resultLabel: state === "unknown" ? `処理を確認できた件数 ${j.done.toLocaleString("ja-JP")} / ${j.total.toLocaleString("ja-JP")}件（残りの結果は不明）` : terminal && j.done > 0 ? `成功 ${j.succeeded.toLocaleString("ja-JP")}件、失敗 ${j.failed.toLocaleString("ja-JP")}件（処理した ${j.done.toLocaleString("ja-JP")} / ${j.total.toLocaleString("ja-JP")}件）` : null,
        onCancel: canCancel(j) ? () => void cancelJob(j) : undefined,
        check: state === "unknown" ? { onCheck: () => void checkJob(j), checking: checkingJobs.includes(j.id), message: null } : null,
        link: j.kind === "import" ? { label: "取り込みの結果を確認", ...linkTo(destination("workflow.import", { jobId: j.id })) } : undefined,
        message: jobMessages[j.id] ?? null,
      }
    })

  const processPresentation = presentAction(decideAccess(access, { permissions: ["applications.process"] }), { relevance: "task" })
  const processReason = processPresentation.mode === "disabled" ? restrictionText(processPresentation.reason, { permission: (p) => permissionById.get(p as PermissionId)?.label ?? p }) : null

  const focusJob = params.jobId && jobs.data ? { id: params.jobId, status: jobs.data.jobs.some((j) => j.id === params.jobId) ? ("found" as const) : ("missing" as const) } : null
  const updatedAt = Math.max(w?.meta.fetchedAt ?? 0, jobs.data?.fetchedAt ?? 0, queue.data?.fetchedAt ?? 0)

  if (content.mode === "hidden") {
    return (
      <PageLayout width="wide">
        <AccessState kind="forbidden" title="業務の状況を表示する権限がありません" description="必要な場合は、組織の管理者に閲覧の権限を依頼してください。" data-testid="ops-forbidden" />
      </PageLayout>
    )
  }

  return (
    <OperationalDashboard
      description="模擬のデータです。申込の処理と、システムの処理の状況を確かめます。"
      connection={{
        status: connectivity.status,
        checking: connectivity.checking,
        onCheck: () => void connectivity.check(),
        lastConfirmedLabel: connectivity.confirmedAt ? clockTime(connectivity.confirmedAt, timeZone) : null,
      }}
      updates={{
        auto,
        onAutoChange: changeAuto,
        onRefresh: refresh,
        updatedLabel: updatedAt > 0 ? `${clockTime(updatedAt, timeZone)} に更新` : null,
        refreshing: workload.status === "refreshing" || jobs.status === "refreshing",
      }}
      services={{
        status: services.status,
        data: health ? { items: (Object.keys(health) as ServiceComponent[]).map((c) => ({ id: c, label: serviceComponentLabels[c], health: health[c] as ServiceHealth, impact: impact[c] })) } : undefined,
        refreshFailed: services.refreshFailed,
        onRetry: services.reload,
      }}
      workload={regionOf(workload, workloadView, w ? `${clockTime(w.meta.asOf, timeZone)}時点の結果` : null, unavailableOf(regionService.workload))}
      queue={regionOf(queue, queue.data ? { rows: queueRows, total: queue.data.total } : undefined, queue.data ? `${clockTime(queue.data.fetchedAt, timeZone)}時点の結果` : null, unavailableOf(regionService.queue))}
      queueActions={{
        presentation: processPresentation,
        reason: processReason,
        onApprove: (id) => void decide(id, "approved"),
        onReject: async (id) => {
          const r = await decide(id, "rejected")
          return r === "done" ? undefined : r
        },
        onCheck: (id) => void checkApplication(id),
      }}
      jobs={regionOf(jobs, jobs.data ? { items: jobItems } : undefined, jobs.data ? `${clockTime(jobs.data.fetchedAt, timeZone)}時点の結果` : null, unavailableOf(regionService.jobs))}
      held={{
        queue: heldApps.length
          ? {
              count: heldApps.length,
              onShow: () => {
                focusAfterShow.current = `[data-testid="ops-approve-${heldApps[0]}"]`
                setShownApps((s) => [...(s ?? []), ...heldApps])
              },
            }
          : null,
        jobs: heldJobs.length
          ? {
              count: heldJobs.length,
              onShow: () => {
                focusAfterShow.current = `[data-job-id="${heldJobs[0].id}"] button, [data-job-id="${heldJobs[0].id}"] a`
                setShownJobs((s) => [...heldJobs.map((j) => j.id), ...(s ?? [])])
              },
            }
          : null,
      }}
      focusJob={focusJob}
    />
  )
}
