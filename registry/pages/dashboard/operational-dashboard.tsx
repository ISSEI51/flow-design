"use client"

import * as React from "react"
import { CircleAlert, CircleHelp, TriangleAlert, WifiOff } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import type { ActionPresentation } from "@/patterns/access-decision"
import { AnalysisRegion } from "@/patterns/analysis-region"
import { ConfirmActionDialog } from "@/patterns/confirm-action"
import { DrillDownLink } from "@/patterns/drill-down"
import { JobStatusItem, JobStatusList } from "@/patterns/job-status"
import { Metric, MetricGroup, MetricTarget } from "@/patterns/metric"
import { PageLayout } from "@/patterns/page-layout"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { RestrictedAction } from "@/patterns/restricted-action"
import { SectionStack } from "@/patterns/section-layout"
import { ServiceHealthLabel, SystemStatusIndicator } from "@/patterns/service-state"
import { conditionLabels, type ConnectivityStatus, type JobProgress, type JobState, type ServiceHealth } from "@/patterns/system-status"
import { cn } from "@/lib/utils"

import { DashboardDailyBars, regionErrorOf, type DashboardDailyCount, type DashboardLink, type DashboardRegionData } from "./dashboard-parts"

// Flow Design Pages / Operational Dashboard（業務の処理の状況を確かめ、対応するダッシュボード）
// 資料：docs/web/pages/operational-dashboard.md
//
// 考える順：対応が必要な事項（異常）→ 今日の処理（状況と進捗）→ 処理を待っている対象 → 処理の状況（詳細）。
// - 重大な障害と、結果を確認できない処理を、先頭に置く。正常な機能は一覧にしない（判断に必要な場合だけ示す）。
// - 接続を確認していない間（unknown、connecting）は、「対応が必要な事項はありません」と示さない（正常と扱わない）。
// - 業務の実績（処理した件数）と、システムの処理（ジョブ）の件数を、別の指標として示す。ジョブの件数を実績に含めない。
// - 目標、実際の進捗、業務時間の経過を別の文で示す。経過に比例すると仮定した目安は、仮定であることを明記する。
// - キャンセルの要求は、停止の確認ではない（cancel-requested）。結果が不明（unknown）は、失敗と示さず、再実行の代わりに照会を置く。
// - 新しく届いた項目は、一覧へすぐに差し込まない。件数を示し、利用者が押したときに加える（閲覧の位置、フォーカス、操作の対象を保つ）。
// - 機能ごとの障害は、その機能の領域だけに示す。関係のない領域は、そのまま使える。
//
// この Page が持たないもの（製品の責務）：データの取得と更新の頻度、接続の確認、障害の監視、ジョブの実行、申込の処理の API、移動。

/** 領域のデータに、機能の障害を加えたもの。unavailable がある間は、その領域の内容を示さず、障害を示す */
type OperationalRegion<T> = DashboardRegionData<T> & { unavailable?: { serviceLabel: string; health: ServiceHealth } | null }

type OperationalService = {
  id: string
  label: string
  health: ServiceHealth
  /** 影響を受ける業務（「申込の一覧と処理」） */
  impact?: string
}

type OperationalWorkload = {
  /** 集計した日（「11/25」） */
  dayLabel: string
  received: number
  /** 業務の実績：その日に処理した（承認か却下を記録した）件数 */
  processed: number
  /** 処理を待っている件数（受付と確認中） */
  pending: number
  inReview: number
  /** 1 日の目標。設定していない場合は null（0 として扱わない）。0 は「0 を目標にする」設定 */
  dailyTarget: number | null
  /** 業務時間（「9:00〜18:00」。わからない場合は null）と、経過した割合（0〜1） */
  businessHours: { label?: string | null; elapsed: number }
  /** 集計の時刻（「10:00」） */
  asOfLabel: string
  /** 直近の日ごとの件数（古い順） */
  days: DashboardDailyCount[]
  /** システムの処理（ジョブ）の件数。業務の実績ではない */
  jobs: { running: number; queued: number; needsReview: number }
}

type QueueRow = {
  id: string
  title: string
  detail: string
  statusLabel: string
  receivedLabel: string
  /** この画面を開いた後に処理された（自分、またはほかの利用者が）。処理の操作を置かない */
  processedLabel?: string | null
  /** 処理の要求の状態。unknown は、処理されたかわからない（照会の操作を置く。再実行しない） */
  operation?: { state: "saving" | "unknown" | "checking" | "failed"; message?: string } | null
  link?: DashboardLink & { label: string }
}

type OperationalQueue = { rows: QueueRow[]; total: number }

type OperationalJob = {
  id: string
  name: string
  /** 示す状態（キャンセルを要求した後は、サーバーが停止を確かめるまで cancel-requested） */
  state: JobState
  /** 実際の進捗。わからない場合は null */
  progress: JobProgress | null
  /** 開始の時刻と、始めた人（「11/25 9:40 開始・鈴木 一郎」） */
  startedLabel: string
  /** 結果の件数（「成功 120件、失敗 3件」） */
  resultLabel?: string | null
  /** キャンセルを要求できる場合だけ */
  onCancel?: () => void
  /** 結果が不明の処理の照会。checking の間は押せない */
  check?: { onCheck: () => void; checking: boolean; message?: string | null } | null
  /** 結果の詳細へ進む（取り込みの結果など） */
  link?: DashboardLink & { label: string }
  /** 要求の結果（キャンセルの要求が届かなかった、など） */
  message?: string | null
}

type OperationalJobs = { items: OperationalJob[] }

type OperationalDashboardProps = {
  title?: string
  description?: React.ReactNode
  /** 接続の状態（useConnectivity）。unknown を正常と扱わない */
  connection: { status: ConnectivityStatus; checking: boolean; onCheck: () => void; lastConfirmedLabel?: string | null }
  /** 更新の方式。更新の頻度と取得は製品が決める */
  updates: { auto: boolean; onAutoChange: (auto: boolean) => void; onRefresh: () => void; updatedLabel?: string | null; refreshing?: boolean }
  services: DashboardRegionData<{ items: OperationalService[] }>
  workload: OperationalRegion<OperationalWorkload>
  queue: OperationalRegion<OperationalQueue>
  /** 処理を待っている対象の操作（承認、却下、照会）。権限は presentation で示し、実行の直前に製品が確かめる */
  queueActions: {
    presentation: ActionPresentation
    reason?: string | null
    onApprove: (id: string) => void
    /** 却下は取り消せないため、確認の後に実行する。結果が不明の場合は { unknown } を返す */
    onReject: (id: string) => Promise<void | { error: string } | { unknown: string }>
    onCheck: (id: string) => void
  }
  jobs: OperationalRegion<OperationalJobs>
  /** 新しく届いた項目（一覧に加えていない件数）。押したときに一覧へ加える */
  held?: { queue?: { count: number; onShow: () => void } | null; jobs?: { count: number; onShow: () => void } | null }
  /** 移動の元から指定された処理（通知から開いた場合など）。missing は、見つからない（削除、ほかの組織） */
  focusJob?: { id: string; status: "found" | "missing" } | null
  className?: string
}

type Issue = {
  id: string
  severity: "critical" | "warning"
  title: string
  description?: string
  action?: React.ReactNode
}

const healthSeverity = (h: ServiceHealth): Issue["severity"] | null => (h === "outage" || h === "partial-outage" ? "critical" : h === "operational" ? null : "warning")

const issueIcon = { critical: CircleAlert, warning: TriangleAlert } as const

/** 対応が必要な事項。接続、機能の障害、結果が不明の処理、失敗した処理の順（重大な順） */
function collectIssues({ connection, services, jobs }: Pick<OperationalDashboardProps, "connection" | "services" | "jobs">): Issue[] {
  const issues: Issue[] = []
  if (connection.status === "offline") {
    issues.push({
      id: "connection",
      severity: "critical",
      title: "サービスに接続できません",
      description: `表示している内容は、${connection.lastConfirmedLabel ? `${connection.lastConfirmedLabel}までに` : "接続を失う前に"}取得したものです。接続を確認するまで、処理の操作はできません。`,
      action: (
        <Button variant="outline" size="sm" onClick={connection.onCheck} disabled={connection.checking}>
          再接続を試す
        </Button>
      ),
    })
  }
  for (const s of services.data?.items ?? []) {
    const severity = healthSeverity(s.health)
    if (!severity) continue
    issues.push({ id: `service:${s.id}`, severity, title: `${s.label}：${conditionLabels[s.health]}`, description: s.impact ? `影響：${s.impact}` : undefined })
  }
  for (const j of jobs.data?.items ?? []) {
    if (j.state === "unknown") {
      issues.push({
        id: `job:${j.id}`,
        severity: "critical",
        title: `${j.name}の結果を確認できません`,
        description: "処理が終わったかどうかが分かりません。もう一度実行せずに、結果を照会してください。",
        action: j.check ? (
          <Button variant="outline" size="sm" onClick={j.check.onCheck} disabled={j.check.checking} data-testid={`ops-issue-check-${j.id}`}>
            {j.check.checking ? "照会しています" : "結果を照会"}
          </Button>
        ) : undefined,
      })
    } else if (j.state === "failed" || j.state === "partial") {
      issues.push({
        id: `job:${j.id}`,
        severity: "warning",
        title: `${j.name}${j.state === "failed" ? "が失敗しました" : "の一部が失敗しました"}`,
        description: j.resultLabel ?? undefined,
        action: j.link ? (
          <DrillDownLink origin={`issue-job-${j.id}`} href={j.link.href} onClick={j.link.onClick}>
            {j.link.label}
          </DrillDownLink>
        ) : undefined,
      })
    }
  }
  const rank = (i: Issue) => (i.severity === "critical" ? 0 : 1)
  return issues.map((i, index) => ({ i, index })).sort((a, b) => rank(a.i) - rank(b.i) || a.index - b.index).map(({ i }) => i)
}

function UnavailableNotice({ unavailable, what }: { unavailable: { serviceLabel: string; health: ServiceHealth }; what: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid="ops-region-unavailable">
      <ServiceHealthLabel health={unavailable.health} label={`${unavailable.serviceLabel}：${conditionLabels[unavailable.health]}`} />
      <p className="text-ui text-muted-foreground">{what}を表示できません。ほかの領域は、そのまま使えます。</p>
    </div>
  )
}

function HeldNotice({ held, label, testId }: { held: { count: number; onShow: () => void } | null | undefined; label: string; testId: string }) {
  if (!held || held.count === 0) return null
  return (
    <Button variant="outline" size="sm" onClick={held.onShow} data-testid={testId}>
      {label}を表示（{held.count.toLocaleString("ja-JP")}件）
    </Button>
  )
}

function OperationalDashboard({
  title = "業務の状況",
  description,
  connection,
  updates,
  services,
  workload,
  queue,
  queueActions,
  jobs,
  held,
  focusJob,
  className,
}: OperationalDashboardProps) {
  const issues = collectIssues({ connection, services, jobs })
  // 正常と言えるのは、接続を確認でき、機能の状態と処理の状況を取得できた場合だけ
  const verified = connection.status === "online" && services.status !== "loading" && services.status !== "idle" && services.status !== "error" && jobs.status !== "loading" && jobs.status !== "idle"
  const [rejecting, setRejecting] = React.useState<QueueRow | null>(null)

  // 移動の元から指定された処理を、最初に見つかったときに 1 回だけ画面に入れる（フォーカスは動かさない。読み上げで知らせる）
  const scrolledTo = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (!focusJob || focusJob.status !== "found" || scrolledTo.current === focusJob.id) return
    const el = document.querySelector<HTMLElement>(`[data-job-id="${CSS.escape(focusJob.id)}"]`)
    if (!el) return
    scrolledTo.current = focusJob.id
    el.scrollIntoView({ block: "center" })
  })

  const w = workload.data
  return (
    <PageLayout width="wide" className={className} data-testid="operational-dashboard">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{title}</PageHeaderTitle>
          {description && <PageHeaderDescription>{description}</PageHeaderDescription>}
        </PageHeaderContent>
        <PageHeaderActions className="flex-wrap items-center gap-x-4 gap-y-2">
          {/* 接続を確認していない状態を、正常と示さない。確認できている間は、更新した時刻だけを示す */}
          {connection.status === "online" ? (
            updates.updatedLabel && (
              <span role="status" className="text-caption text-muted-foreground tabular-nums" data-testid="ops-updated">
                {updates.updatedLabel}
              </span>
            )
          ) : (
            <SystemStatusIndicator
              condition={connection.status === "offline" ? "offline" : connection.status === "connecting" ? "connecting" : "unknown"}
              label={connection.status === "offline" ? "接続できません" : "接続を確認しています"}
              detail={updates.updatedLabel}
              data-testid="ops-connection"
            />
          )}
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-ui">
            <Switch checked={updates.auto} onCheckedChange={updates.onAutoChange} data-testid="ops-auto" />
            自動で更新
          </label>
          <Button variant="secondary" size="sm" onClick={updates.onRefresh} disabled={updates.refreshing} data-testid="ops-refresh">
            最新の情報に更新
          </Button>
        </PageHeaderActions>
      </PageHeader>

      <SectionStack spacing="section">
        {/* 1 異常：対応が必要な事項 */}
        <AnalysisRegion
          title={issues.length ? `対応が必要な事項 ${issues.length}件` : "対応が必要な事項"}
          status={services.status === "idle" ? "loading" : services.status === "error" ? "ready" : services.status}
          // 機能の状態を取得できなくても、接続と処理の状況から分かる事項は示し続ける（領域の内容を隠さない）
          error={
            services.status === "error" || services.refreshFailed
              ? { title: "機能の状態を取得できませんでした", description: "接続と処理の状況から分かる事項だけを示しています。", onRetry: services.onRetry, variant: "warning" as const }
              : null
          }
          data-testid="ops-issues"
        >
          {issues.length > 0 ? (
            <ul className="flex max-w-4xl flex-col divide-y divide-border" data-testid="ops-issue-list">
              {issues.map((i) => {
                const Icon = issueIcon[i.severity]
                return (
                  <li key={i.id} data-issue-id={i.id} data-severity={i.severity} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3 first:pt-0">
                    <div className="flex min-w-0 flex-[1_1_20rem] gap-3">
                      <Icon aria-hidden="true" className={cn("mt-0.5 size-5 shrink-0", i.severity === "critical" ? "text-destructive" : "text-warning")} />
                      <div className="flex min-w-0 flex-col gap-1">
                        <p className="text-ui font-medium [word-break:auto-phrase]">
                          <span className={i.severity === "critical" ? "text-destructive" : "text-warning"}>{i.severity === "critical" ? "重大" : "注意"}</span>
                          <span className="mx-2 text-muted-foreground" aria-hidden="true">
                            ・
                          </span>
                          <span className="sr-only">：</span>
                          {i.title}
                        </p>
                        {i.description && <p className="text-caption text-muted-foreground [word-break:auto-phrase]">{i.description}</p>}
                      </div>
                    </div>
                    {i.action && <div className="shrink-0">{i.action}</div>}
                  </li>
                )
              })}
            </ul>
          ) : verified ? (
            <p className="text-ui text-muted-foreground" data-testid="ops-no-issues">
              対応が必要な事項はありません。
            </p>
          ) : (
            <p className="flex items-center gap-2 text-ui text-muted-foreground" data-testid="ops-unverified">
              {connection.status === "offline" ? <WifiOff aria-hidden="true" className="size-4" /> : <CircleHelp aria-hidden="true" className="size-4" />}
              接続と処理の状況を確認するまで、対応が必要な事項があるかは分かりません。
            </p>
          )}
        </AnalysisRegion>

        {/* 2 状況と進捗：業務の実績と、システムの処理の件数を分ける */}
        <AnalysisRegion
          title="今日の処理"
          description={w ? `${w.dayLabel}、${w.asOfLabel}時点` : undefined}
          divider
          status={workload.status}
          staleLabel={workload.staleLabel}
          error={workload.unavailable ? null : regionErrorOf(workload, "今日の処理")}
          data-testid="ops-workload"
        >
          {workload.unavailable ? (
            <UnavailableNotice unavailable={workload.unavailable} what="今日の処理" />
          ) : w ? (
            <div className="flex min-w-0 flex-col gap-10">
              <MetricGroup minItemWidth="13rem">
                <Metric
                  label="今日処理した申込"
                  value={{ status: "ready", value: w.processed }}
                  format={{ unit: "件" }}
                  target={w.dailyTarget !== null ? <MetricTarget value={w.processed} target={w.dailyTarget} format={{ unit: "件" }} label="1 日の目標" className="max-w-72" /> : undefined}
                  note={w.dailyTarget === null ? "1 日の目標は設定されていません" : undefined}
                  data-testid="ops-processed"
                />
                <Metric label="処理を待っている申込" value={{ status: "ready", value: w.pending }} format={{ unit: "件" }} note={`うち確認中 ${w.inReview.toLocaleString("ja-JP")}件`} data-testid="ops-pending" />
                <Metric label="今日受け付けた申込" value={{ status: "ready", value: w.received }} format={{ unit: "件" }} data-testid="ops-received" />
              </MetricGroup>
              <div className="flex min-w-0 flex-col gap-1 text-ui" data-testid="ops-business-hours">
                <p>
                  業務時間{w.businessHours.label ? `（${w.businessHours.label}）` : ""}の経過：<span className="font-medium tabular-nums">{Math.round(w.businessHours.elapsed * 100)}%</span>
                </p>
                {w.dailyTarget !== null && w.dailyTarget > 0 && (
                  <p className="text-caption text-muted-foreground" data-testid="ops-pace">
                    業務時間の経過に比例して処理すると仮定した場合の、{w.asOfLabel}時点の目安：{Math.floor(w.dailyTarget * w.businessHours.elapsed).toLocaleString("ja-JP")}件（仮定であり、目標ではありません）
                  </p>
                )}
              </div>
              <div className="flex min-w-0 flex-col gap-3" data-testid="ops-job-counts">
                <h3 className="text-heading">システムの処理</h3>
                <p className="text-caption text-muted-foreground">取り込みや請求データの作成などの処理の件数です。申込の処理の実績には含めません。</p>
                <MetricGroup minItemWidth="10rem">
                  <Metric size="compact" label="処理中" value={{ status: "ready", value: w.jobs.running }} format={{ unit: "件" }} />
                  <Metric size="compact" label="待機中" value={{ status: "ready", value: w.jobs.queued }} format={{ unit: "件" }} />
                  <Metric size="compact" label="確認が必要" value={{ status: "ready", value: w.jobs.needsReview }} format={{ unit: "件" }} note="失敗、一部の失敗、結果を確認できない処理" />
                </MetricGroup>
              </div>
              <DashboardDailyBars
                title="直近 7 日の申込の件数"
                description="日ごとに、受け付けた件数と処理した件数を示します。今日は集計の途中です。"
                days={w.days}
                series={[
                  { key: "processed", label: "処理した件数" },
                  { key: "received", label: "受け付けた件数" },
                ]}
                unit="件"
                testId="ops-daily"
              />
            </div>
          ) : (
            <div className="h-64" />
          )}
        </AnalysisRegion>

        {/* 3 処理対象 */}
        <AnalysisRegion
          title="処理を待っている申込"
          divider
          status={queue.status}
          staleLabel={queue.staleLabel}
          error={queue.unavailable ? null : regionErrorOf(queue, "処理を待っている申込")}
          actions={<HeldNotice held={held?.queue} label="新しい申込" testId="ops-show-new-applications" />}
          data-testid="ops-queue"
        >
          {queue.unavailable ? (
            <UnavailableNotice unavailable={queue.unavailable} what="申込" />
          ) : queue.data ? (
            queue.data.rows.length === 0 ? (
              <p className="text-ui text-muted-foreground" data-testid="ops-queue-empty">
                処理を待っている申込はありません。
              </p>
            ) : (
              <RestrictedAction presentation={queueActions.presentation} reason={queueActions.reason ?? undefined} className="gap-4">
                {(control) => (
                  <ul className="flex flex-col divide-y divide-border" aria-label="処理を待っている申込" data-testid="ops-queue-list">
                    {queue.data!.rows.map((r) => (
                      <QueueItem key={r.id} row={r} control={control} offline={connection.status === "offline"} onApprove={queueActions.onApprove} onReject={() => setRejecting(r)} onCheck={queueActions.onCheck} />
                    ))}
                  </ul>
                )}
              </RestrictedAction>
            )
          ) : (
            <div className="h-48" />
          )}
        </AnalysisRegion>

        {/* 4 詳細：処理の状況（ジョブ） */}
        <AnalysisRegion
          title="処理の状況"
          divider
          status={jobs.status}
          staleLabel={jobs.staleLabel}
          error={jobs.unavailable ? null : regionErrorOf(jobs, "処理の状況")}
          actions={<HeldNotice held={held?.jobs} label="新しい処理" testId="ops-show-new-jobs" />}
          data-testid="ops-jobs"
        >
          {focusJob?.status === "missing" && (
            <p role="status" className="mb-4 text-ui text-foreground" data-testid="ops-focus-missing">
              指定された処理は見つかりません。削除されたか、この組織の処理ではありません。
            </p>
          )}
          {jobs.unavailable ? (
            <UnavailableNotice unavailable={jobs.unavailable} what="処理の状況" />
          ) : jobs.data ? (
            <JobStatusList
              jobs={jobs.data.items.map((j) => ({ id: j.id, name: j.name, state: j.state }))}
              label="処理の状況"
              empty={<p className="text-ui text-muted-foreground">処理はありません。</p>}
              data-testid="ops-job-list"
            >
              {jobs.data.items.map((j) => (
                <JobStatusItem
                  key={j.id}
                  data-job-id={j.id}
                  data-focused={focusJob?.id === j.id || undefined}
                  name={j.name}
                  state={j.state}
                  progress={j.progress}
                  onCancel={connection.status === "offline" ? undefined : j.onCancel}
                  className={cn(focusJob?.id === j.id && "-mx-3 rounded-md bg-accent px-3")}
                  description={
                    <span className="flex flex-col gap-1">
                      <span>{j.startedLabel}</span>
                      {j.resultLabel && <span>{j.resultLabel}</span>}
                      {j.check?.message && (
                        <span role="status" className="text-foreground">
                          {j.check.message}
                        </span>
                      )}
                      {j.message && (
                        <span role="status" className="text-foreground">
                          {j.message}
                        </span>
                      )}
                    </span>
                  }
                  actions={
                    <>
                      {j.state === "unknown" && j.check && (
                        <Button variant="outline" size="sm" onClick={j.check.onCheck} disabled={j.check.checking || connection.status === "offline"} data-testid={`ops-job-check-${j.id}`}>
                          {j.check.checking ? "照会しています" : "結果を照会"}
                        </Button>
                      )}
                      {j.link && (
                        <DrillDownLink origin={`job-${j.id}`} href={j.link.href} onClick={j.link.onClick}>
                          {j.link.label}
                        </DrillDownLink>
                      )}
                    </>
                  }
                />
              ))}
            </JobStatusList>
          ) : (
            <div className="h-48" />
          )}
        </AnalysisRegion>
      </SectionStack>

      <ConfirmActionDialog
        open={rejecting !== null}
        onOpenChange={(open) => !open && setRejecting(null)}
        title={rejecting ? `${rejecting.title}の申込を却下しますか？` : "申込を却下しますか？"}
        description="却下した申込は、元に戻せません。"
        confirmLabel="却下する"
        variant="destructive"
        targetKey={rejecting?.id}
        blockedReason={queueActions.presentation.mode !== "enabled" ? (queueActions.reason ?? "この操作の権限がありません") : connection.status === "offline" ? "接続を確認するまで、処理できません" : undefined}
        onConfirm={async ({ targetKey }) => (targetKey ? queueActions.onReject(targetKey) : undefined)}
      />
    </PageLayout>
  )
}

function QueueItem({
  row: r,
  control,
  offline,
  onApprove,
  onReject,
  onCheck,
}: {
  row: QueueRow
  control: { disabled: boolean; focusableWhenDisabled: boolean; "aria-describedby"?: string }
  offline: boolean
  onApprove: (id: string) => void
  onReject: () => void
  onCheck: (id: string) => void
}) {
  const op = r.operation
  const busy = op?.state === "saving" || op?.state === "checking"
  const blocked = control.disabled || offline
  return (
    <li data-application-id={r.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 py-3">
      <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-1">
        <p className="text-ui font-medium [word-break:auto-phrase]">{r.title}</p>
        <p className="text-caption text-muted-foreground [word-break:auto-phrase]">
          {r.statusLabel}・{r.receivedLabel}・{r.detail}
        </p>
        {r.link && (
          <DrillDownLink origin={`application-${r.id}`} href={r.link.href} onClick={r.link.onClick} className="self-start text-caption">
            {r.link.label}
          </DrillDownLink>
        )}
      </div>
      <div className="flex min-w-0 flex-col items-start gap-2 sm:items-end">
        {r.processedLabel ? (
          <p role="status" className="text-ui font-medium" data-testid={`ops-application-done-${r.id}`}>
            {r.processedLabel}
          </p>
        ) : op?.state === "unknown" || (op?.state === "checking" && !r.processedLabel) ? (
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <p role="alert" className="text-ui text-foreground [word-break:auto-phrase]" data-testid={`ops-application-unknown-${r.id}`}>
              {op.message ?? "処理されたかを確認できません。もう一度処理せずに、結果を照会してください。"}
            </p>
            <Button variant="outline" size="sm" onClick={() => onCheck(r.id)} disabled={op.state === "checking" || offline} data-testid={`ops-application-check-${r.id}`}>
              {op.state === "checking" ? "照会しています" : "処理されたかを照会"}
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={blocked || busy} focusableWhenDisabled={control.focusableWhenDisabled} aria-describedby={control["aria-describedby"]} onClick={() => onApprove(r.id)} data-testid={`ops-approve-${r.id}`}>
                {op?.state === "saving" ? "処理しています" : "承認"}
              </Button>
              <Button size="sm" variant="ghost" disabled={blocked || busy} focusableWhenDisabled={control.focusableWhenDisabled} aria-describedby={control["aria-describedby"]} onClick={onReject} data-testid={`ops-reject-${r.id}`}>
                却下
              </Button>
            </div>
            {op?.state === "failed" && op.message && (
              <p role="alert" className="text-caption text-destructive [word-break:auto-phrase]">
                {op.message}
              </p>
            )}
          </>
        )}
      </div>
    </li>
  )
}

export { OperationalDashboard }
export type { OperationalDashboardProps, OperationalJob, OperationalJobs, OperationalQueue, OperationalRegion, OperationalService, OperationalWorkload, QueueRow }
