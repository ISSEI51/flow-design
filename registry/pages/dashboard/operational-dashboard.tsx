"use client"

import * as React from "react"
import { CircleAlert, CircleHelp, TriangleAlert, WifiOff } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import type { ActionPresentation } from "@/patterns/access-decision"
import { AnalysisRegion, revealOrder } from "@/patterns/analysis-region"
import { ConfirmActionDialog } from "@/patterns/confirm-action"
import { DrillDownLink } from "@/patterns/drill-down"
import { JobStatusItem, JobStatusList } from "@/patterns/job-status"
import { RecheckReturn } from "@/patterns/list-detail"
import { Metric, MetricGroup, MetricTarget } from "@/patterns/metric"
import { PageLayout } from "@/patterns/page-layout"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { RestrictedAction } from "@/patterns/restricted-action"
import { SectionStack } from "@/patterns/section-layout"
import { ServiceHealthLabel, SystemStatusIndicator } from "@/patterns/service-state"
import { conditionLabels, type ConnectivityStatus, type JobProgress, type JobState, type ServiceHealth } from "@/patterns/system-status"
import { cn } from "@/lib/utils"

import { ChartDetails, DashboardDailyBars, regionErrorOf, regionLabelsOf, useFocusKeeper, type DashboardDailyCount, type DashboardLink, type DashboardRegionData } from "./dashboard-parts"

// Flow Design Pages / Operational Dashboard（業務の処理の状況を確かめ、対応するダッシュボード）
// 資料：docs/web/pages/operational-dashboard.md
//
// 考える順：対応が必要な事項（異常）→ 今日の状況（状況と進捗）→ 処理を待っている対象 → システムの処理の状況（詳細）。
// - 重大な障害と、結果を確認できない処理（ジョブと、この画面で送った処理）を、先頭に置く。正常な機能は一覧にしない。
// - 接続、機能の状態、システムの処理の状況のどれかを確認できていない間は、「対応が必要な事項はありません」と示さない。
// - 接続を確認できていない間（unknown、connecting、offline）は、変更の操作（処理、キャンセル、照会）を止め、
//   操作のある領域ごとに、操作の近くに理由を示す（system-states.md、button.md）。止めた操作は、同じ領域の理由を参照する。
// - 業務の実績（処理した件数）と、システムの処理（ジョブ）の件数を、別の指標として示す。ジョブの件数を実績に含めない。
// - 目標、実際の進捗、業務時間の経過を別の文で示す。進捗と業務時間の経過は同じ単位（％）で示し、経過に比例すると仮定した目安は示さない。
// - キャンセルの要求は、停止の確認ではない（cancel-requested）。結果が不明（unknown）は、失敗と示さず、再実行の代わりに状態の確認を置く。
// - 新しく届いた項目は、一覧へすぐに差し込まない。件数を示し、利用者が押したときに加える（閲覧の位置、フォーカス、操作の対象を保つ）。
//   一覧に加えていない項目も、対応が必要な事項の判定には含める（製品が held で渡す）。
// - 機能ごとの障害は、その機能の領域だけに示す。関係のない領域は、そのまま使える。
// - 押したボタンが消えたときは、同じ項目の中の結果か操作へフォーカスを移す（useFocusKeeper、却下の確認の後は finalFocus）。
// - 読み上げ：処理の結果と新着の件数はページの 1 つの領域（ops-live）、ジョブの状態の変化は JobStatusList の領域、
//   結果が不明と失敗は行の中の role="alert"（却下の確認の Dialog が同じ内容を示している間は、行では読み上げない）。
//
// この Page が持たないもの（製品の責務）：データの取得と更新の頻度、接続の確認、障害の監視、ジョブの実行、処理の API、移動。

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
  /**
   * 集計した日（「11/25」）。表示に使わない（領域の見出し「今日の状況」と、ヘッダーの更新の時刻から分かる）。
   * 既存の接続のために受け取る
   */
  dayLabel?: string
  received: number
  /** 業務の実績：その日に処理した（承認か却下を記録した）件数 */
  processed: number
  /** 処理を待っている件数 */
  pending: number
  /** 処理を待っている件数のうち、確認中の件数 */
  inReview: number
  /** 1 日の目標。設定していない場合は null（0 として扱わない）。0 は「0 を目標にする」設定 */
  dailyTarget: number | null
  /** 業務時間（「9:00〜18:00」。わからない場合は null）と、経過した割合（0〜1） */
  businessHours: { label?: string | null; elapsed: number }
  /** 集計の時刻（「10:00」）。表示に使わない（ヘッダーの更新の時刻で示す）。既存の接続のために受け取る */
  asOfLabel?: string
  /** 直近の日ごとの件数（古い順） */
  days: DashboardDailyCount[]
  /** システムの処理（ジョブ）の件数。業務の実績ではない */
  jobs: { running: number; queued: number; needsReview: number }
}

type QueueRow = {
  id: string
  /** 対象の版。却下の確認を開いた時点の版で送る（確認の間の変更を、利用者が見ていない変更として拒否させる） */
  version?: number
  title: string
  /**
   * 状態（statusLabel）と日時（receivedLabel）の後に示す説明（プラン、担当者など）。配列で渡すと、部分の間に区切り（「・」/ " · "）を入れる。
   * 行の説明は、状態、日時、説明の部分の間で折り返し、部分の途中では折り返さない（部分が 1 行より長い場合だけ、途中で折り返す）。
   * 人の名前は、ほかの語と分けた部分に入れる（「担当 伊藤 大輔」/ "Assigned to 伊藤 大輔"）。名前の途中で改行しない
   */
  detail: string | readonly string[]
  statusLabel: string
  /** 受け付けた日時（例：「2026/11/25 09:00 申込」/ "Submitted 11/25/2026 09:00"）。状態（statusLabel。「受付」など）と同じ語を繰り返さない */
  receivedLabel: string
  /** この画面を開いた後に処理された（自分、またはほかの利用者が）。処理の操作を置かない */
  processedLabel?: string | null
  /**
   * 処理の要求の状態。unknown は、処理されたかわからない（状態の確認を置く。再実行しない）。
   * notice は、確定した結果の知らせ（「処理されていませんでした。もう一度処理できます。」など。処理の操作は戻す）
   */
  operation?: { state: "saving" | "unknown" | "checking" | "failed" | "notice"; message?: string } | null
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
  /** 開始の時刻と、始めた人 */
  startedLabel: string
  /** 結果の件数（「成功 120件、失敗 3件」） */
  resultLabel?: string | null
  /** キャンセルを要求できる場合だけ。要求している間は渡さない */
  onCancel?: () => void
  /** 結果が不明の処理の状態の確認。checking の間は押せない */
  check?: { onCheck: () => void; checking: boolean } | null
  /** 結果の詳細へ進む（取り込みの結果など）。accessibleLabel は、同じ名前のリンクを区別する名前（見える文を含める） */
  link?: DashboardLink & { label: string; accessibleLabel?: string }
  /** 要求の結果（キャンセルを要求した、状態を確認した、など）。現在の状態に対する文だけを渡す */
  message?: string | null
}

type OperationalJobs = {
  items: OperationalJob[]
  /** 一覧に加えていない（保留中の）処理。一覧には示さないが、対応が必要な事項の判定に含める */
  held?: OperationalJob[]
  /**
   * 一覧の件数の外にある、対応が必要な処理（失敗、一部の失敗、結果が不明）。製品が状態で絞って取得する。
   * 一覧の件数の上限のために、対応が必要な処理を見落とさない
   */
  attention?: OperationalJob[]
}

/** 領域の題名と、処理の対象の名前。既定は、申込を処理する業務の例 */
type OperationalLabels = {
  issues: string
  workload: string
  queue: string
  jobs: string
  /** 処理の対象の名前（「申込」） */
  item: string
  /** システムの処理の説明。既定では置かない（見出し「システムの処理」で、申込の処理の実績と分かれていることが分かる） */
  systemNote?: string
  /** 直近の日ごとの件数のグラフの名前。既定は、渡した日数から作る */
  daily?: string
}

const defaultLabels: OperationalLabels = {
  issues: "対応が必要な事項",
  workload: "今日の状況",
  queue: "処理を待っている申込",
  jobs: "システムの処理の状況",
  item: "申込",
}

type OperationalDashboardProps = {
  /** 表示言語。省略時は既存の日本語表示 */
  locale?: "ja" | "en"
  title?: string
  description?: React.ReactNode
  labels?: Partial<OperationalLabels>
  /** 接続の状態（useConnectivity）。unknown を正常と扱わない */
  connection: { status: ConnectivityStatus; checking: boolean; onCheck: () => void; lastConfirmedLabel?: string | null }
  /** 更新の方式。更新の頻度と取得は製品が決める */
  updates: {
    auto: boolean
    onAutoChange: (auto: boolean) => void
    onRefresh: () => void
    updatedLabel?: string | null
    /**
     * 最初の取得の前（updatedLabel がない間）に、同じ大きさの Skeleton を置くための文（現在の時刻で作った updatedLabel と同じ形の文）。
     * 取得を待っている間だけ渡す（取得に失敗した後は渡さない。場所を残さない）
     */
    updatedPlaceholder?: string | null
    refreshing?: boolean
  }
  services: DashboardRegionData<{ items: OperationalService[] }>
  workload: OperationalRegion<OperationalWorkload>
  queue: OperationalRegion<OperationalQueue>
  /** 処理を待っている対象の操作（承認、却下、状態の確認）。権限は presentation で示し、実行の直前に製品が確かめる */
  queueActions: {
    presentation: ActionPresentation
    reason?: string | null
    onApprove: (id: string) => void
    /** 却下は取り消せないため、確認の後に実行する。version は確認を開いた時点の版。結果が不明の場合は { unknown } を返す */
    onReject: (id: string, version: number | undefined) => Promise<void | { error: string } | { unknown: string }>
    onCheck: (id: string) => void
  }
  jobs: OperationalRegion<OperationalJobs>
  /** 新しく届いた項目（一覧に加えていない件数）。押したときに一覧へ加える */
  held?: { queue?: { count: number; onShow: () => void } | null; jobs?: { count: number; onShow: () => void } | null }
  /** 移動の元から指定された処理（通知から開いた場合など）。missing は、見つからない（削除、ほかの組織） */
  focusJob?: { id: string; status: "found" | "missing" } | null
  /** 指定された処理の名前（「通知から開いた処理」）。既定は「指定された処理」 */
  focusJobLabel?: string
  /**
   * 最新の権限を確認している間（値を渡さず、領域を読み込み中にしている）に true にする。確認の間に外れた操作のフォーカスと、読んでいた場所を、
   * 成功した後に戻す（RecheckReturn）。確認に失敗した場合の表示への置き換えと、その後のフォーカスは、製品が扱う
   */
  accessChecking?: boolean
  className?: string
}

type Issue = {
  id: string
  severity: "critical" | "warning"
  title: string
  description?: string
  /** 説明の要素の id（止めた操作の理由として参照する場合） */
  descriptionId?: string
  action?: React.ReactNode
  /** 接続を確認できない間に止める操作を持つ */
  blockable?: boolean
}

const healthSeverity = (h: ServiceHealth): Issue["severity"] | null => (h === "outage" || h === "partial-outage" ? "critical" : h === "operational" ? null : "warning")

const issueIcon = { critical: CircleAlert, warning: TriangleAlert } as const

/** 接続を確認できていない間に、変更の操作を止める理由。確認できている場合は null */
function connectionBlock(status: ConnectivityStatus, locale: "ja" | "en") {
  if (status === "online") return null
  return locale === "en"
    ? status === "offline" ? "Actions are unavailable while disconnected. Check the connection and try again." : "Checking the connection. Actions are unavailable until it is confirmed."
    : status === "offline" ? "接続できないため、処理できません。接続を確かめてから、もう一度操作してください。" : "接続を確認しています。確認できるまで、処理できません。"
}

/** 対応が必要な事項。接続、機能の障害、結果が不明の処理、失敗した処理の順（重大な順） */
function collectIssues(
  { connection, services, jobs, queue, queueActions, held }: Pick<OperationalDashboardProps, "connection" | "services" | "jobs" | "queue" | "queueActions" | "held">,
  labels: OperationalLabels,
  blocked: boolean,
  blockId: string,
  locale: "ja" | "en"
): Issue[] {
  const en = locale === "en"
  const describedBy = blocked ? blockId : undefined
  const shownJobIds = new Set((jobs.data?.items ?? []).map((j) => j.id))
  const issues: Issue[] = []
  if (connection.status === "offline") {
    issues.push({
      id: "connection",
      // 切断の間は、この事項の説明を、止めた操作の理由として参照する（同じ領域に、同じ趣旨の文を重ねない）
      descriptionId: blockId,
      severity: "critical",
      title: en ? "Cannot connect to the service" : "サービスに接続できません",
      description: en ? `The displayed content was retrieved ${connection.lastConfirmedLabel ? `by ${connection.lastConfirmedLabel}` : "before the connection was lost"}. Actions are unavailable until the connection is confirmed.` : `表示している内容は、${connection.lastConfirmedLabel ? `${connection.lastConfirmedLabel}までに` : "接続を失う前に"}取得したものです。接続を確認するまで、処理の操作はできません。`,
      action: (
        <Button variant="outline" size="sm" onClick={connection.onCheck} loading={connection.checking} focusableWhenDisabled>
          {en ? "Try reconnecting" : "再接続を試す"}
        </Button>
      ),
    })
  }
  for (const s of services.data?.items ?? []) {
    const severity = healthSeverity(s.health)
    if (!severity) continue
    issues.push({ id: `service:${s.id}`, severity, title: `${s.label}${en ? ": " : "："}${en ? s.health.replaceAll("-", " ") : conditionLabels[s.health]}`, description: s.impact ? (en ? `Impact: ${s.impact}` : `影響：${s.impact}`) : undefined })
  }
  // この画面で送った処理の結果が不明（処理の対象の行の中にも示す）
  for (const [index, r] of (queue.data?.rows ?? []).entries()) {
    if (r.processedLabel || (r.operation?.state !== "unknown" && r.operation?.state !== "checking")) continue
    const permissionBlocked = queueActions.presentation.mode !== "enabled"
    // 権限で止めた場合は、この事項の説明（理由を含む）を、止めた操作の理由として参照する。id は対象の ID から作らない（空白を含む ID で、参照が分かれないように）
    const reasonId = `${blockId}-item-${index}`
    issues.push({
      id: `item:${r.id}`,
      descriptionId: permissionBlocked && !blocked ? reasonId : undefined,
      blockable: true,
      severity: "critical",
      title: en ? `Cannot confirm the result for ${r.title}` : `${r.title}の${labels.item}の処理の結果を確認できません`,
      description: en ? `Check the status before trying again.${permissionBlocked ? ` (${queueActions.reason ?? "You do not have permission for this action."})` : ""}` : `もう一度処理せずに、状態を確認してください。${permissionBlocked ? `（${queueActions.reason ?? "この操作の権限がありません"}）` : ""}`,
      action: (
        <Button
          variant="outline"
          size="sm"
          onClick={() => queueActions.onCheck(r.id)}
          loading={r.operation?.state === "checking"}
          disabled={blocked || queueActions.presentation.mode !== "enabled"}
          focusableWhenDisabled
          aria-label={en ? `Check ${r.title} status` : `${r.title}の${labels.item}の状態を確認`}
          aria-describedby={describedBy ?? (permissionBlocked ? reasonId : undefined)}
          data-testid={`ops-issue-check-${r.id}`}
        >
          {en ? "Check status" : "状態を確認"}
        </Button>
      ),
    })
  }
  const heldIds = new Set((jobs.data?.held ?? []).map((j) => j.id))
  const listed = [...(jobs.data?.items ?? []), ...(jobs.data?.held ?? [])]
  const listedIds = new Set(listed.map((j) => j.id))
  for (const j of [...listed, ...(jobs.data?.attention ?? []).filter((x) => !listedIds.has(x.id))]) {
    const isHeld = heldIds.has(j.id)
    // 一覧に加えていない処理は、一覧へ加える操作を示す（その処理の操作は、一覧に加えた後に行う）
    const showHeld = isHeld && held?.jobs ? (
      <Button variant="outline" size="sm" onClick={held.jobs.onShow}>
        {en ? "Add to list and check" : "一覧に加えて確かめる"}
      </Button>
    ) : undefined
    if (j.state === "unknown") {
      issues.push({
        id: `job:${j.id}`,
        blockable: !(isHeld && held?.jobs) && Boolean(j.check),
        severity: "critical",
        title: en ? `Cannot confirm the result of ${j.name}` : `${j.name}の結果を確認できません`,
        // 結果が分からないことは題名で示す。説明は、もう一度実行してよいか（実行せずに状態を確認する）だけにする。
        // 状態の確認の結果：一覧に示していない処理は、この事項の中に示す。一覧に示している処理は、一覧の中に示し、ここでは場所だけを示す
        description: en ? `Check its status before trying again.${j.message ? (shownJobIds.has(j.id) ? " The result is shown under System jobs." : ` ${j.message}`) : ""}` : `もう一度実行せずに、状態を確認してください。${j.message ? (shownJobIds.has(j.id) ? "（確認の結果は、システムの処理の状況に示しています）" : `（${j.message}）`) : ""}`,
        action:
          showHeld ??
          (j.check ? (
            <Button
              variant="outline"
              size="sm"
              onClick={j.check.onCheck}
              loading={j.check.checking}
              disabled={blocked}
              focusableWhenDisabled
              aria-label={en ? `Check ${j.name} status` : `${j.name}の状態を確認`}
              aria-describedby={describedBy}
              data-testid={`ops-issue-check-${j.id}`}
            >
              {en ? "Check status" : "状態を確認"}
            </Button>
          ) : undefined),
      })
    } else if (j.state === "failed" || j.state === "partial") {
      issues.push({
        id: `job:${j.id}`,
        severity: "warning",
        title: en ? `${j.name} ${j.state === "failed" ? "failed" : "partially failed"}` : `${j.name}${j.state === "failed" ? "が失敗しました" : "の一部が失敗しました"}`,
        description: j.resultLabel ?? undefined,
        action:
          showHeld ??
          (j.link ? (
            <DrillDownLink origin={`issue-job-${j.id}`} href={j.link.href} onClick={j.link.onClick} aria-label={j.link.accessibleLabel}>
              {j.link.label}
            </DrillDownLink>
          ) : undefined),
      })
    }
  }
  const rank = (i: Issue) => (i.severity === "critical" ? 0 : 1)
  return issues.map((i, index) => ({ i, index })).sort((a, b) => rank(a.i) - rank(b.i) || a.index - b.index).map(({ i }) => i)
}

/** 接続を確認できない間に、操作を止めている理由（操作の近くに置く） */
function BlockReason({ id, text }: { id: string; text: string }) {
  return (
    <p id={id} className="text-ui text-muted-foreground" data-testid="ops-block-reason">
      {text}
    </p>
  )
}

function UnavailableNotice({ unavailable, what, locale = "ja" }: { unavailable: { serviceLabel: string; health: ServiceHealth }; what: string; locale?: "ja" | "en" }) {
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid="ops-region-unavailable">
      <ServiceHealthLabel health={unavailable.health} label={locale === "en" ? `${unavailable.serviceLabel}: ${unavailable.health.replaceAll("-", " ")}` : `${unavailable.serviceLabel}：${conditionLabels[unavailable.health]}`} />
      <p className="text-ui text-muted-foreground">{locale === "en" ? `${what} is unavailable. Other sections remain available.` : `${what}を表示できません。ほかの領域は、そのまま使えます。`}</p>
    </div>
  )
}

/**
 * 新着の表示（Notifications の「新着と閲覧の位置」と同じ規則）。見出しの行の右に、行の高さを最初から確保する
 * （ボタンが現れても、表示中の項目の位置を動かさない。幅も確保し、狭い画面での見出しの行の折り返しを変えない）。
 * 件数の読み上げは、ページの読み上げの領域で行う
 */
function HeldNotice({ held, testId, locale = "ja" }: { held: { count: number; onShow: () => void } | null | undefined; testId: string; locale?: "ja" | "en" }) {
  return (
    // 幅も確保する（狭い画面で、ボタンが現れたときに見出しの行が折り返し、下の項目の位置が動かないようにする）
    <div className="flex min-h-12 min-w-40 items-center justify-end">
      {held && held.count > 0 && (
        <Button variant="outline" size="sm" onClick={held.onShow} data-testid={testId}>
          {locale === "en" ? `Show ${held.count.toLocaleString("en-US")} new` : `新着 ${held.count.toLocaleString("ja-JP")}件を表示`}
        </Button>
      )}
    </div>
  )
}

/** 直近の日ごとの件数のグラフの高さ（読み込み中の場所と同じ） */
const DAILY_BARS_HEIGHT = 200

/**
 * 今日の状況の名前（指標、システムの処理の見出しと件数、件数のグラフ）。要求の前に決まる（日数だけは応答で決まる）。
 * 読み込み中の場所と、読み込みの後で同じ文にする
 */
function workloadNames(labels: OperationalLabels, locale: "ja" | "en", days: number) {
  const en = locale === "en"
  // 英語の名前の先頭は大文字にする。labels.item は文の途中に入れるため小文字で受け取る
  const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
  return {
    processed: en ? capitalized(`${labels.item}s processed today`) : `今日処理した${labels.item}`,
    pending: en ? capitalized(`${labels.item}s awaiting action`) : `処理を待っている${labels.item}`,
    received: en ? capitalized(`${labels.item}s received today`) : `今日受け付けた${labels.item}`,
    noTarget: en ? "No daily target is set" : "1 日の目標は設定されていません",
    inReview: (n: number) => (en ? `${n.toLocaleString("en-US")} under review` : `うち確認中 ${n.toLocaleString("ja-JP")}件`),
    jobs: en ? "System jobs" : "システムの処理",
    jobStates: en ? (["Running", "Queued", "Needs review"] as const) : (["処理中", "待機中", "確認が必要"] as const),
    daily: labels.daily ?? (en ? capitalized(`${labels.item}s in the last ${days} days`) : `直近 ${days} 日の${labels.item}の件数`),
    detailsLabel: en ? "View values as a table" : undefined,
  }
}

/**
 * 今日の状況の読み込み中の場所（v0.1.2）。読み込みの後と同じ部品を、要求で決まる文で作る：3 つの指標の名前と値の行、
 * 1 日の目標の行（目標がない場合の注記と同じ 1 行）、確認中の件数の行、業務時間の経過の行、システムの処理の見出しと 3 つの件数、
 * 件数のグラフの名前（日数は代わりの値 7）、グラフ（DAILY_BARS_HEIGHT）、「数値を表で見る」の行。値と文は Skeleton にする。
 * 上の領域の読み込みが終わっても、下の領域（deferred）のエラーと再試行は、確保した部分の分は動かない。
 * 応答で決まる部分（1 日の目標の棒、業務時間の名前、「今日は集計の途中です。」、値の幅による折り返し）は、
 * 読み込みの後に高さが変わることがある（dashboard-layout.md の例外）
 */
function WorkloadPlaceholder({ labels, locale }: { labels: OperationalLabels; locale: "ja" | "en" }) {
  const en = locale === "en"
  const names = workloadNames(labels, locale, 7)
  const count = { unit: en ? "" : "件", locale: en ? "en-US" : undefined }
  const text = (value: string) => <Skeleton className="w-fit max-w-full rounded-sm">{value}</Skeleton>
  return (
    <div className="flex min-w-0 flex-col gap-10" data-part="workload-pending">
      <MetricGroup minItemWidth="13rem">
        <Metric label={names.processed} value={{ status: "loading" }} format={count} note={text(names.noTarget)} data-part="workload-processed" />
        <Metric label={names.pending} value={{ status: "loading" }} format={count} note={text(names.inReview(0))} />
        <Metric label={names.received} value={{ status: "loading" }} format={count} />
      </MetricGroup>
      <div className="flex min-w-0 flex-col gap-1 text-ui">{text(en ? "Business hours elapsed: 0%" : "業務時間の経過：0%")}</div>
      <div className="flex min-w-0 flex-col gap-3" data-part="workload-jobs">
        <h3 className="text-heading">{names.jobs}</h3>
        {labels.systemNote && <p className="text-caption text-muted-foreground">{labels.systemNote}</p>}
        <MetricGroup minItemWidth="10rem">
          {names.jobStates.map((label) => (
            <Metric key={label} size="compact" label={label} value={{ status: "loading" }} format={count} />
          ))}
        </MetricGroup>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <Skeleton className="w-fit max-w-full rounded-sm text-ui font-medium [word-break:auto-phrase]">{names.daily}</Skeleton>
        </div>
        <Skeleton className="w-full" style={{ height: DAILY_BARS_HEIGHT }} data-part="workload-chart" />
        <Skeleton className="w-fit rounded-sm">
          <ChartDetails label={names.detailsLabel}>{null}</ChartDetails>
        </Skeleton>
      </div>
    </div>
  )
}

function OperationalDashboard({
  title,
  locale = "ja",
  description,
  labels: labelsProp,
  connection,
  updates,
  services,
  workload,
  queue,
  queueActions,
  jobs,
  held,
  focusJob,
  focusJobLabel,
  accessChecking = false,
  className,
}: OperationalDashboardProps) {
  const en = locale === "en"
  const tr = (ja: string, english: string) => en ? english : ja
  const labels = { ...defaultLabels, ...(en ? { issues: "Needs attention", workload: "Today's activity", queue: "Applications awaiting action", jobs: "System jobs", item: "application" } : {}), ...labelsProp }
  title ??= tr("業務の状況", "Operations")
  focusJobLabel ??= tr("指定された処理", "Selected job")
  const block = connectionBlock(connection.status, locale)
  const blocked = block !== null
  // 操作を止める理由は、操作のある領域ごとに、操作の近くに示し、止めた操作から aria-describedby で参照する
  const idBase = `ops-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const blockIds = { issues: `${idBase}-issues-block`, queue: `${idBase}-queue-block`, jobs: `${idBase}-jobs-block` }
  const issues = collectIssues({ connection, services, jobs, queue, queueActions, held }, labels, blocked, blockIds.issues, locale)
  const issuesHaveActions = issues.some((i) => i.blockable)
  const jobsHaveActions = (jobs.data?.items ?? []).some((j) => j.check || j.onCancel)
  // 正常と言えるのは、接続を確認でき、機能の状態とシステムの処理の状況を取得できた場合だけ
  const settled = (r: DashboardRegionData<unknown>) => r.status === "ready" || r.status === "refreshing"
  const jobsKnown = settled(jobs) && !jobs.refreshFailed && !jobs.unavailable
  const verified = connection.status === "online" && settled(services) && !services.refreshFailed && jobsKnown
  // 却下の確認。開くたびに番号を変える（結果が不明になった前の確認の状態を、照会の後に開いた新しい確認へ持ち越さない。
  // 結果が不明の間は、行に却下のボタンを置かないため、照会の前に開き直すことはない）
  const [rejecting, setRejecting] = React.useState<{ row: QueueRow; seq: number } | null>(null)
  const rejectSeq = React.useRef(0)
  const rejectedId = React.useRef<string | null>(null)
  const root = React.useRef<HTMLDivElement>(null)
  const issuesKeeper = useFocusKeeper<HTMLDivElement>("data-issue-id")
  const queueKeeper = useFocusKeeper<HTMLUListElement>("data-application-id")
  const jobsKeeper = useFocusKeeper<HTMLDivElement>("data-job-id")

  // 結果の読み上げ：1 つの常に置いた領域で、変化だけを伝える（行の中に読み上げの領域を作らない）
  const [announcement, setAnnouncement] = React.useState("")
  const seen = React.useRef<{ processed: Map<string, string>; messages: Map<string, string>; heldQueue: number; heldJobs: number } | null>(null)
  const rowsKey = (queue.data?.rows ?? []).map((r) => `${r.id}:${r.processedLabel ?? ""}:${r.operation?.state === "notice" ? (r.operation.message ?? "") : ""}`).join("|")
  const messageJobs = [...(jobs.data?.items ?? []), ...(jobs.data?.attention ?? []).filter((a) => !(jobs.data?.items ?? []).some((i) => i.id === a.id))]
  const messagesKey = messageJobs.map((j) => `${j.id}:${j.message ?? ""}`).join("|")
  const heldQueue = held?.queue?.count ?? 0
  const heldJobs = held?.jobs?.count ?? 0
  React.useEffect(() => {
    const rows = queue.data?.rows ?? []
    const processed = new Map([
      ...rows.filter((r) => r.processedLabel).map((r) => [r.id, `${r.title}：${r.processedLabel}`] as const),
      ...rows.filter((r) => !r.processedLabel && r.operation?.state === "notice" && r.operation.message).map((r) => [r.id, `${r.title}：${r.operation!.message}`] as const),
    ])
    const messages = new Map(messageJobs.filter((j) => j.message).map((j) => [j.id, `${j.name}：${j.message}`]))
    const prev = seen.current
    seen.current = { processed, messages, heldQueue, heldJobs }
    if (!prev) return
    const texts = [
      ...[...processed].filter(([id, t]) => prev.processed.get(id) !== t).map(([, t]) => t),
      ...[...messages].filter(([id, t]) => prev.messages.get(id) !== t).map(([, t]) => t),
      ...(heldQueue > prev.heldQueue ? [en ? `${heldQueue.toLocaleString("en-US")} new ${labels.item}${heldQueue === 1 ? "" : "s"}` : `新しい${labels.item}が ${heldQueue.toLocaleString("ja-JP")}件あります`] : []),
      ...(heldJobs > prev.heldJobs ? [en ? `${heldJobs.toLocaleString("en-US")} new system jobs` : `新しいシステムの処理が ${heldJobs.toLocaleString("ja-JP")}件あります`] : []),
    ]
    if (texts.length) setAnnouncement(texts.join("。"))
  }, [rowsKey, messagesKey, heldQueue, heldJobs]) // eslint-disable-line react-hooks/exhaustive-deps

  // 移動の元から指定された処理を、最初に見つかったときに 1 回だけ画面に入れる（フォーカスは動かさない）
  const scrolledTo = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (!focusJob || focusJob.status !== "found" || scrolledTo.current === focusJob.id) return
    const el = root.current?.querySelector<HTMLElement>(`[data-job-id="${CSS.escape(focusJob.id)}"]`)
    if (!el) return
    scrolledTo.current = focusJob.id
    el.scrollIntoView({ block: "center" })
  })

  // 機能の状態と、システムの処理の状況の取得の失敗。両方が失敗した場合は、両方を示す
  const servicesFailed = services.status === "error" || services.refreshFailed
  const jobsFailed = jobs.status === "error" || jobs.refreshFailed
  const issuesError =
    servicesFailed || jobsFailed
      ? {
          title: en ? `Could not load ${[servicesFailed ? "service status" : null, jobsFailed ? "system jobs" : null].filter(Boolean).join(" and ")}` : [servicesFailed ? "機能の状態" : null, jobsFailed ? "システムの処理の状況" : null].filter(Boolean).join("と") + "を取得できませんでした",
          description: [
            servicesFailed ? (en ? (services.status === "error" ? "Service health is unknown. " : "Previously loaded service status is shown. ") : (services.status === "error" ? "機能の障害があるかは分かりません。" : "前に取得した機能の状態を表示しています。")) : null,
            jobsFailed ? tr("結果を確認できない処理があるかは分かりません。", "Jobs with unknown results may be missing.") : null,
          ]
            .filter(Boolean)
            .join(""),
          onRetry: () => {
            if (servicesFailed) services.onRetry?.()
            if (jobsFailed) jobs.onRetry?.()
          },
          variant: "warning" as const,
          // 1 度も取得できていない場合は、分からないことを内容と一緒に最初から示す。前に取得した状態を示している間の再取得の失敗だけは、
          // ほかの領域と同じく、見出しの右の確保した場所に示す（一覧を動かさない）
          placement: services.status === "error" || jobs.status === "error" ? ("content" as const) : ("header" as const),
        }
      : null
  // 却下の確認を閉じた後のフォーカス：押した却下のボタンは、結果の文に置き換わっている場合がある。同じ行の結果、操作、領域の見出しの順に探す
  const afterReject = () => {
    const id = rejectedId.current
    const row = id ? root.current?.querySelector<HTMLElement>(`[data-application-id="${CSS.escape(id)}"]`) : null
    // 確認をやめた場合は、押した却下のボタンへ戻す。確定して却下のボタンがなくなった場合は、結果の文へ移す
    const target =
      row?.querySelector<HTMLElement>("[data-reject]") ??
      row?.querySelector<HTMLElement>("[data-focus-target]") ??
      row?.querySelector<HTMLElement>("button:not([disabled]), a[href]") ??
      root.current?.querySelector<HTMLElement>('[data-testid="ops-queue"] [data-slot=section-title]') ??
      null
    if (target && !target.matches("button, a[href]") && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1")
    return target
  }

  const w = workload.data
  const names = workloadNames(labels, locale, w?.days.length ?? 0)
  // 対応が必要な事項は、機能の状態、処理対象、システムの処理から集める。いずれかが最初の読み込み中の間は、領域を読み込み中とする
  const firstLoad = (r: { status: string; unavailable?: unknown }) => !r.unavailable && r.status === "loading"
  const issuesStatus = firstLoad(services) || firstLoad(queue) || firstLoad(jobs) || services.status === "idle" ? "loading" : services.status === "error" ? "ready" : services.status
  // 上の領域が読み込み中の間は、下の領域の操作と内容を出さない（読み込みの後に、押せる操作を動かさない）
  const [, workloadDeferred, queueDeferred, jobsDeferred] = revealOrder([issuesStatus, workload.unavailable ? "ready" : workload.status, queue.unavailable ? "ready" : queue.status, jobs.unavailable ? "ready" : jobs.status])
  return (
    <div ref={root} className="min-w-0">
      <RecheckReturn
        unverified={false}
        checking={accessChecking}
        hidden={accessChecking || [issuesStatus, workload.status, queue.status, jobs.status].includes("loading")}
        conditions=""
        root={root}
      />
      <PageLayout width="wide" className={className} data-testid="operational-dashboard">
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>{title}</PageHeaderTitle>
            {description && <PageHeaderDescription>{description}</PageHeaderDescription>}
          </PageHeaderContent>
          <PageHeaderActions className="flex-wrap items-center gap-x-4 gap-y-2">
            {/* 接続を確認していない状態を、正常と示さない。確認できている間は、更新した時刻だけを示す（読み上げない） */}
            {connection.status === "online" ? (
              updates.updatedLabel ? (
                <span className="text-caption text-muted-foreground tabular-nums" data-testid="ops-updated">
                  {updates.updatedLabel}
                </span>
              ) : (
                // 最初の取得の前は、同じ大きさの Skeleton で場所を確保する（取得の後に、右の操作を動かさない）
                updates.updatedPlaceholder && (
                  <Skeleton className="w-fit rounded-sm">
                    <span className="text-caption tabular-nums">{updates.updatedPlaceholder}</span>
                  </Skeleton>
                )
              )
            ) : (
              <SystemStatusIndicator
                condition={connection.status === "offline" ? "offline" : connection.status === "connecting" ? "connecting" : "unknown"}
                label={connection.status === "offline" ? tr("接続できません", "Disconnected") : tr("接続を確認しています", "Checking connection")}
                detail={updates.updatedLabel}
                data-testid="ops-connection"
              />
            )}
            <label className="flex min-h-10 cursor-pointer items-center gap-2 text-ui">
              <Switch checked={updates.auto} onCheckedChange={updates.onAutoChange} data-testid="ops-auto" />
              {tr("自動で更新", "Auto update")}
            </label>
            <Button variant="secondary" size="sm" onClick={updates.onRefresh} loading={updates.refreshing} focusableWhenDisabled data-testid="ops-refresh">
              {tr("最新の情報に更新", "Refresh")}
            </Button>
          </PageHeaderActions>
        </PageHeader>
        <p role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="ops-live">
          {announcement}
        </p>

        <SectionStack spacing="section">
          {/* 1 異常：対応が必要な事項 */}
          <AnalysisRegion
            {...regionLabelsOf(locale)}
            title={issues.length ? `${labels.issues} ${issues.length}${en ? "" : "件"}` : labels.issues}
            status={issuesStatus}
            // 機能の状態やシステムの処理の状況を取得できなくても、分かる事項は示し続ける（領域の内容を隠さない）
            error={issuesError}
            data-testid="ops-issues"
          >
            {/* フォーカスの保持の範囲は、事項がなくなっても残る要素にする（最後の事項が解消したときに、見出しへフォーカスを移す） */}
            <div ref={issuesKeeper.ref} {...issuesKeeper.handlers} className="flex min-w-0 flex-col gap-3">
            {block && issuesHaveActions && connection.status !== "offline" && <BlockReason id={blockIds.issues} text={block} />}
            {issues.length > 0 ? (
              <ul className="flex max-w-4xl flex-col divide-y divide-border" data-testid="ops-issue-list">
                {issues.map((i) => {
                  const Icon = issueIcon[i.severity]
                  return (
                    <li key={i.id} data-issue-id={i.id} data-severity={i.severity} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3 first:pt-0">
                      <div className="flex min-w-0 flex-[1_1_20rem] gap-3">
                        <Icon aria-hidden="true" className={cn("mt-0.5 size-5 shrink-0", i.severity === "critical" ? "text-destructive" : "text-warning")} />
                        <div className="flex min-w-0 flex-col gap-1">
                          <p className="text-ui font-medium [word-break:auto-phrase]" data-focus-target="" tabIndex={-1}>
                            <span className={i.severity === "critical" ? "text-destructive" : "text-warning"}>{i.severity === "critical" ? tr("重大", "Critical") : tr("注意", "Warning")}</span>
                            {/* 区切りは、英語では " · " と、読み上げの ": "（日本語の「・」「：」を英語の文に混ぜない。v0.1.2 から） */}
                            <span className="mx-2 text-muted-foreground" aria-hidden="true">
                              {en ? "·" : "・"}
                            </span>
                            <span className="sr-only">{en ? ": " : "："}</span>
                            {i.title}
                          </p>
                          {i.description && (
                            <p id={i.descriptionId} className="text-caption text-muted-foreground [word-break:auto-phrase]">
                              {i.description}
                            </p>
                          )}
                        </div>
                      </div>
                      {i.action && <div className="shrink-0">{i.action}</div>}
                    </li>
                  )
                })}
              </ul>
            ) : verified ? (
              <p className="text-ui text-muted-foreground" data-testid="ops-no-issues">
                {tr("対応が必要な事項はありません。", "No issues need attention.")}
              </p>
            ) : (
              <p className="flex items-center gap-2 text-ui text-muted-foreground" data-testid="ops-unverified">
                {connection.status === "offline" ? <WifiOff aria-hidden="true" className="size-4" /> : <CircleHelp aria-hidden="true" className="size-4" />}
                {tr("接続と処理の状況を確認するまで、対応が必要な事項があるかは分かりません。", "Issue status is unknown until the connection and jobs are checked.")}
              </p>
            )}
            </div>
          </AnalysisRegion>

          {/* 2 状況と進捗：業務の実績と、システムの処理の件数を分ける */}
          <AnalysisRegion
            {...regionLabelsOf(locale)}
            title={labels.workload}
            // 集計の時刻は、ヘッダーの更新の時刻（「10:00 に更新」）で示し、領域の説明で繰り返さない。古い結果は staleLabel で示す
            divider
            // 機能の障害で取得しない間は、読み込み中（aria-busy）にしない
            status={workload.unavailable ? "ready" : workload.status}
            deferred={workloadDeferred}
            staleLabel={workload.staleLabel}
            error={workload.unavailable ? null : regionErrorOf(workload, labels.workload, locale)}
            data-testid="ops-workload"
          >
            {workload.unavailable ? (
              <UnavailableNotice unavailable={workload.unavailable} what={labels.workload} locale={locale} />
            ) : w ? (
              <div className="flex min-w-0 flex-col gap-10" data-part="workload-content">
                <MetricGroup minItemWidth="13rem">
                  <Metric
                    label={names.processed}
                    value={{ status: "ready", value: w.processed }}
                    format={{ unit: en ? "" : "件", locale: en ? "en-US" : undefined }}
                    target={w.dailyTarget !== null ? <MetricTarget value={w.processed} target={w.dailyTarget} format={{ unit: en ? "" : "件", locale: en ? "en-US" : undefined }} label={tr("1 日の目標", "Daily target")} className="max-w-72" /> : undefined}
                    note={w.dailyTarget === null ? names.noTarget : undefined}
                    data-part="workload-processed"
                    data-testid="ops-processed"
                  />
                  <Metric label={names.pending} value={{ status: "ready", value: w.pending }} format={{ unit: en ? "" : "件", locale: en ? "en-US" : undefined }} note={names.inReview(w.inReview)} data-testid="ops-pending" />
                  <Metric label={names.received} value={{ status: "ready", value: w.received }} format={{ unit: en ? "" : "件", locale: en ? "en-US" : undefined }} data-testid="ops-received" />
                </MetricGroup>
                {/* 業務時間の経過は、1 日の目標に対する割合（％）と同じ単位で示し、目標とは別の文にする。
                    経過に比例すると仮定した目安の件数は、2 つの割合から分かるため示さない */}
                <div className="flex min-w-0 flex-col gap-1 text-ui" data-testid="ops-business-hours">
                  <p>
                    {en ? `Business hours${w.businessHours.label ? ` (${w.businessHours.label})` : ""} elapsed: ` : `業務時間${w.businessHours.label ? `（${w.businessHours.label}）` : ""}の経過：`}<span className="font-medium tabular-nums">{Math.round(w.businessHours.elapsed * 100)}%</span>
                  </p>
                </div>
                <div className="flex min-w-0 flex-col gap-3" data-part="workload-jobs" data-testid="ops-job-counts">
                  <h3 className="text-heading">{names.jobs}</h3>
                  {labels.systemNote && <p className="text-caption text-muted-foreground">{labels.systemNote}</p>}
                  <MetricGroup minItemWidth="10rem">
                    {[w.jobs.running, w.jobs.queued, w.jobs.needsReview].map((value, i) => (
                      <Metric key={i} size="compact" label={names.jobStates[i]} value={{ status: "ready", value }} format={{ unit: en ? "" : "件", locale: en ? "en-US" : undefined }} />
                    ))}
                  </MetricGroup>
                </div>
                <DashboardDailyBars
                  title={names.daily}
                  // 系列（受け付けた件数、処理した件数）は凡例で示す。説明は、集計の途中の日がある場合だけ示す
                  description={w.days.some((d) => d.inProgress) ? tr("今日は集計の途中です。", "Today is still in progress.") : ""}
                  days={w.days}
                  series={[
                    { key: "processed", label: tr("処理した件数", "Processed") },
                    { key: "received", label: tr("受け付けた件数", "Received") },
                  ]}
                  unit={en ? "" : "件"}
                  locale={locale}
                  height={DAILY_BARS_HEIGHT}
                  testId="ops-daily"
                />
              </div>
            ) : (
              <WorkloadPlaceholder labels={labels} locale={locale} />
            )}
          </AnalysisRegion>

          {/* 3 処理対象 */}
          <AnalysisRegion
            {...regionLabelsOf(locale)}
            title={labels.queue}
            divider
            // 機能の障害で取得しない間は、読み込み中（aria-busy）にしない
            status={queue.unavailable ? "ready" : queue.status}
            deferred={queueDeferred}
            staleLabel={queue.staleLabel}
            error={queue.unavailable ? null : regionErrorOf(queue, labels.queue, locale)}
            actions={<HeldNotice held={held?.queue} testId="ops-show-new-applications" locale={locale} />}
            data-testid="ops-queue"
          >
            {queue.unavailable ? (
              <UnavailableNotice unavailable={queue.unavailable} what={labels.item} locale={locale} />
            ) : queue.data ? (
              queue.data.rows.length === 0 ? (
                <p className="text-ui text-muted-foreground" data-testid="ops-queue-empty">
                  {en ? `No ${labels.item}s are awaiting action.` : `${labels.queue}はありません。`}
                </p>
              ) : (
                (() => {
                  // 処理の操作を示さない利用者（hidden）にも、一覧は示す（操作だけを除く）
                  const list = (control: { disabled: boolean; "aria-describedby"?: string } | null) => (
                    <ul ref={queueKeeper.ref} {...queueKeeper.handlers} className="flex max-w-4xl flex-col divide-y divide-border" aria-label={labels.queue} data-testid="ops-queue-list">
                      {queue.data!.rows.map((r) => (
                        <QueueItem
                          key={r.id}
                          row={r}
                          item={labels.item}
                          locale={locale}
                          actions={control !== null}
                          disabled={(control?.disabled ?? true) || blocked}
                          describedBy={[control?.["aria-describedby"], blocked && queueActions.presentation.mode === "enabled" ? blockIds.queue : null].filter(Boolean).join(" ") || undefined}
                          quiet={rejecting?.row.id === r.id}
                          onApprove={queueActions.onApprove}
                          onReject={() => {
                            rejectSeq.current += 1
                            rejectedId.current = r.id
                            setRejecting({ row: r, seq: rejectSeq.current })
                          }}
                          onCheck={queueActions.onCheck}
                        />
                      ))}
                    </ul>
                  )
                  return queueActions.presentation.mode === "hidden" ? (
                    list(null)
                  ) : (
                    <div className="flex min-w-0 flex-col gap-3">
                      {block && queueActions.presentation.mode === "enabled" && <BlockReason id={blockIds.queue} text={block} />}
                      <RestrictedAction presentation={queueActions.presentation} reason={queueActions.reason ?? undefined} className="gap-4">
                        {(control) => list(control)}
                      </RestrictedAction>
                    </div>
                  )
                })()
              )
            ) : (
              <div className="h-48" />
            )}
          </AnalysisRegion>

          {/* 4 詳細：システムの処理の状況（ジョブ） */}
          <AnalysisRegion
            {...regionLabelsOf(locale)}
            title={labels.jobs}
            divider
            // 機能の障害で取得しない間は、読み込み中（aria-busy）にしない
            status={jobs.unavailable ? "ready" : jobs.status}
            deferred={jobsDeferred}
            staleLabel={jobs.staleLabel}
            error={jobs.unavailable ? null : regionErrorOf(jobs, labels.jobs, locale)}
            actions={<HeldNotice held={held?.jobs} testId="ops-show-new-jobs" locale={locale} />}
            data-testid="ops-jobs"
          >
            {focusJob?.status === "missing" && (
              <p className="mb-4 text-ui text-foreground" data-testid="ops-focus-missing">
                {tr("指定された処理は見つかりません。削除されたか、この組織の処理ではありません。", "The selected job was not found. It may have been deleted or belong to another workspace.")}
              </p>
            )}
            {jobs.unavailable ? (
              <UnavailableNotice unavailable={jobs.unavailable} what={labels.jobs} locale={locale} />
            ) : jobs.data ? (
              <div ref={jobsKeeper.ref} {...jobsKeeper.handlers} className="flex min-w-0 flex-col gap-4">
                {block && jobsHaveActions && <BlockReason id={blockIds.jobs} text={block} />}
                <JobStatusList
                  jobs={jobs.data.items.map((j) => ({ id: j.id, name: j.name, state: j.state }))}
                  label={labels.jobs}
                  empty={<p className="text-ui text-muted-foreground">{tr("処理はありません。", "No jobs.")}</p>}
                  locale={locale}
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
                      locale={locale}
                      unit={en ? "" : undefined}
                      onCancel={blocked ? undefined : j.onCancel}
                      className={cn(focusJob?.id === j.id && "-mx-3 rounded-md bg-accent px-3")}
                      aria-current={focusJob?.id === j.id ? "true" : undefined}
                      description={
                        <span className="flex flex-col gap-1">
                          {focusJob?.id === j.id && <span className="font-medium text-foreground">{focusJobLabel}</span>}
                          <span>{j.startedLabel}</span>
                          {j.resultLabel && <span>{j.resultLabel}</span>}
                          {j.message && (
                            <span className="text-foreground" data-focus-target="" tabIndex={-1}>
                              {j.message}
                            </span>
                          )}
                        </span>
                      }
                      actions={
                        <>
                          {j.state === "unknown" && j.check && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={j.check.onCheck}
                              loading={j.check.checking}
                              disabled={blocked}
                              focusableWhenDisabled
                              aria-label={en ? `Check ${j.name} status` : `${j.name}の状態を確認`}
                              aria-describedby={blocked ? blockIds.jobs : undefined}
                              data-testid={`ops-job-check-${j.id}`}
                            >
                              {tr("状態を確認", "Check status")}
                            </Button>
                          )}
                          {j.link && (
                            <DrillDownLink origin={`job-${j.id}`} href={j.link.href} onClick={j.link.onClick} aria-label={j.link.accessibleLabel}>
                              {j.link.label}
                            </DrillDownLink>
                          )}
                        </>
                      }
                    />
                  ))}
                </JobStatusList>
              </div>
            ) : (
              <div className="h-48" />
            )}
          </AnalysisRegion>
        </SectionStack>

        <ConfirmActionDialog
          open={rejecting !== null}
          onOpenChange={(open) => !open && setRejecting(null)}
          title={en ? (rejecting ? `Reject ${rejecting.row.title}?` : `Reject ${labels.item}?`) : (rejecting ? `${rejecting.row.title}の${labels.item}を却下しますか？` : `${labels.item}を却下しますか？`)}
          description={en ? `A rejected ${labels.item} cannot be restored.` : `却下した${labels.item}は、元に戻せません。`}
          confirmLabel={tr("却下する", "Reject")}
          variant="destructive"
          targetKey={rejecting ? `${rejecting.row.id}:${rejecting.seq}` : undefined}
          blockedReason={queueActions.presentation.mode !== "enabled" ? (queueActions.reason ?? tr("この操作の権限がありません", "You do not have permission for this action.")) : (block ?? undefined)}
          onConfirm={async () => (rejecting ? queueActions.onReject(rejecting.row.id, rejecting.row.version) : undefined)}
          finalFocus={afterReject}
        />
      </PageLayout>
    </div>
  )
}

/**
 * 行の説明（状態、日時、説明の部分）。部分ごとに inline-block にし、部分の間だけで折り返す（狭い画面で、日時や人の名前の途中で改行しない）。
 * 区切りは前の部分の終わりに付ける（行の始めに区切りを置かない）。文字の内容は、区切りでつないだ文と同じ（読み上げも同じ）
 */
function QueueCaption({ parts, en }: { parts: readonly string[]; en: boolean }) {
  return parts.map((part, i) => (
    <React.Fragment key={i}>
      {en && i > 0 ? " " : null}
      <span className="inline-block max-w-full">
        {part}
        {i < parts.length - 1 ? (en ? " ·" : "・") : null}
      </span>
    </React.Fragment>
  ))
}

function QueueItem({
  row: r,
  item,
  locale = "ja",
  actions,
  disabled,
  describedBy,
  quiet,
  onApprove,
  onReject,
  onCheck,
}: {
  row: QueueRow
  item: string
  locale?: "ja" | "en"
  /** 処理の操作を示すか（権限で操作を示さない場合も、行の内容は示す） */
  actions: boolean
  disabled: boolean
  describedBy?: string
  /** 却下の確認の Dialog が、同じ結果を示している間は、行では読み上げない */
  quiet: boolean
  onApprove: (id: string) => void
  onReject: () => void
  onCheck: (id: string) => void
}) {
  const en = locale === "en"
  const op = r.operation
  const saving = op?.state === "saving"
  return (
    <li data-application-id={r.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 py-3">
      <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-1">
        {/* 新しく加えた行のフォーカスの移動先（取り消せない処理のボタンに、読む前にフォーカスを置かない） */}
        <p className="text-ui font-medium outline-none [word-break:auto-phrase]" data-item-title="" tabIndex={-1}>
          {r.title}
        </p>
        <p className="text-caption text-muted-foreground [word-break:auto-phrase]">
          <QueueCaption parts={[r.statusLabel, r.receivedLabel, ...(typeof r.detail === "string" ? [r.detail] : r.detail)]} en={en} />
        </p>
        {r.link && (
          <DrillDownLink origin={`application-${r.id}`} href={r.link.href} onClick={r.link.onClick} className="self-start text-caption">
            {r.link.label}
          </DrillDownLink>
        )}
      </div>
      <div className="flex min-w-0 flex-col items-start gap-2 sm:items-end">
        {r.processedLabel ? (
          // 押したボタンの代わりに、結果へフォーカスを移せるようにする（読み上げは、ページの読み上げの領域で行う）
          <p className="text-ui font-medium outline-none" data-focus-target="" tabIndex={-1} data-testid={`ops-application-done-${r.id}`}>
            {r.processedLabel}
          </p>
        ) : !actions ? null : op?.state === "unknown" || op?.state === "checking" ? (
          // 状態ごとに key を変え、要素を作り直す（同じ位置のボタンの DOM を使い回すと、状態の確認のボタンのフォーカスが、
          // 作り直した却下のボタンに残る）
          <div key="unknown" className="flex flex-col items-start gap-2 sm:items-end">
            <p role={quiet ? undefined : "alert"} className="text-ui text-foreground [word-break:auto-phrase]" data-focus-target="" tabIndex={-1} data-testid={`ops-application-unknown-${r.id}`}>
              {op.message ?? (en ? "The result is unknown. Check the status before trying again." : "処理されたかを確認できません。もう一度処理せずに、状態を確認してください。")}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onCheck(r.id)}
              loading={op.state === "checking"}
              disabled={disabled}
              focusableWhenDisabled
              aria-describedby={describedBy}
              aria-label={en ? `Check ${r.title} status` : `${r.title}の${item}の状態を確認`}
              data-testid={`ops-application-check-${r.id}`}
            >
              {en ? "Check status" : "状態を確認"}
            </Button>
          </div>
        ) : (
          <>
            <div key="actions" className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={disabled}
                loading={saving}
                focusableWhenDisabled
                aria-describedby={describedBy}
                aria-label={en ? `Approve ${r.title}` : `${r.title}の${item}を承認`}
                onClick={() => onApprove(r.id)}
                data-testid={`ops-approve-${r.id}`}
              >
                {en ? "Approve" : "承認"}
              </Button>
              <Button size="sm" variant="ghost" disabled={disabled || saving} focusableWhenDisabled aria-describedby={describedBy} aria-label={en ? `Reject ${r.title}` : `${r.title}の${item}を却下`} onClick={onReject} data-reject="" data-testid={`ops-reject-${r.id}`}>
                {en ? "Reject" : "却下"}
              </Button>
            </div>
            {op?.state === "failed" && op.message && (
              <p role={quiet ? undefined : "alert"} className="text-caption text-destructive [word-break:auto-phrase]">
                {op.message}
              </p>
            )}
            {op?.state === "notice" && op.message && (
              // 確定した結果の知らせ（読み上げは、ページの読み上げの領域で行う）。状態の確認のボタンの代わりのフォーカスの移動先
              <p className="text-caption text-foreground outline-none [word-break:auto-phrase]" data-focus-target="" tabIndex={-1} data-testid={`ops-application-notice-${r.id}`}>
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
export type { OperationalDashboardProps, OperationalJob, OperationalJobs, OperationalLabels, OperationalQueue, OperationalRegion, OperationalService, OperationalWorkload, QueueRow }
