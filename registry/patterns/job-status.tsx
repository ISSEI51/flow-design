"use client"

import * as React from "react"
import { CircleAlert, CircleCheck, CircleHelp, CircleMinus, Clock, LoaderCircle, TriangleAlert } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress"
import { cn } from "@/lib/utils"

import { isJobActive, jobProgressRatio, jobStateLabels, normalizeJobProgress, normalizeJobState, type JobProgress, type JobState } from "@/patterns/system-status"

// Flow Design Background Job Status（Patterns / System & Account / System States）
// 長時間の処理（書き出し、取り込み、一括の更新など）の状態の一覧。ページを離れても続く処理を、後から確かめられるようにする。
// 定義と判断基準は docs/web/patterns/system-states.md を参照。一括操作の実行中の表示は Bulk Actions の BulkRunStatus を使う。
//
// この部品が守ること
// - 待機中、処理中、キャンセルの要求中、キャンセルの完了、成功、部分的な失敗、失敗、結果が不明を、文とアイコンで区別する。
// - 実際の進捗（progress）がある場合だけ、進捗率と件数を示す。ない場合は、進捗率を作らない。
//   正しくない進捗（負、合計を超える件数、100 % を超える進捗率、NaN）は示さず、「進み具合を確認できません」と示す（normalizeJobProgress）。
// - 成功と部分的な失敗は、進捗と件数が正しい場合だけ示す。製品は state に displayJobState の結果を渡す（正しくない場合は unknown）。
// - キャンセルを要求した後は「キャンセルを要求しました」と示し、停止したとは示さない（サーバーが停止を確かめるまで）。
//   キャンセルの操作は、待機中と処理中の間だけ置く。
// - 状態の変化（終わった、キャンセルした）は、常に置いた領域（role="status"）で 1 回だけ伝える。進捗の変化は読み上げない
//   （Progress の値で伝える）。最初の表示で、既にある処理の状態を読み上げない。
//
// この部品が持たないもの（製品の責務）
// - ジョブの実行と管理の基盤、状態の取得（ポーリングや通知）、古い応答の判定（mergeJobUpdates を使う）、キャンセルの処理。
// - 結果の確認の操作（ダウンロード、失敗した行の確認など）。actions で渡す。

const fmt = new Intl.NumberFormat("ja-JP")
const pct = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 1 })

const stateIcons: Record<JobState, { icon: typeof CircleCheck; className: string; spin?: boolean }> = {
  queued: { icon: Clock, className: "text-muted-foreground" },
  running: { icon: LoaderCircle, className: "text-muted-foreground", spin: true },
  "cancel-requested": { icon: LoaderCircle, className: "text-muted-foreground", spin: true },
  cancelled: { icon: CircleMinus, className: "text-muted-foreground" },
  succeeded: { icon: CircleCheck, className: "text-success" },
  partial: { icon: TriangleAlert, className: "text-warning" },
  failed: { icon: CircleAlert, className: "text-destructive" },
  unknown: { icon: CircleHelp, className: "text-warning" },
}

const englishStateLabels: Record<JobState, string> = {
  queued: "Queued", running: "Running", "cancel-requested": "Cancellation requested", cancelled: "Cancelled",
  succeeded: "Completed", partial: "Partially failed", failed: "Failed", unknown: "Result unknown",
}

function JobStateLabel({ state: stateProp, stateLabel, className, locale = "ja" }: { state: JobState; stateLabel?: string; className?: string; locale?: "ja" | "en" }) {
  const state = normalizeJobState(stateProp)
  const { icon: Icon, className: tone, spin } = stateIcons[state]
  return (
    <span data-slot="job-state" data-state={state} className={cn("inline-flex items-center gap-2 text-ui", className)}>
      <Icon aria-hidden="true" className={cn("size-4 shrink-0", tone, spin && "motion-safe:animate-spin")} />
      {stateLabel ?? (locale === "en" ? englishStateLabels[state] : jobStateLabels[state])}
    </span>
  )
}

function JobStatusItem({
  name,
  state: stateProp,
  stateLabel,
  progress,
  locale = "ja",
  unit = "件",
  progressUnknownLabel,
  progressLabel,
  description,
  onCancel,
  cancelBlockedBy,
  cancelLabel,
  actions,
  className,
  ...props
}: Omit<React.ComponentProps<"li">, "children"> & {
  /** 処理の名前（「顧客の書き出し」） */
  name: string
  /** 示す状態。キャンセルを要求した後は displayJobState の結果を渡す */
  state: JobState
  /** 状態の表示名。省略時は既存の日本語 */
  stateLabel?: string
  /** 実際の進捗。わからない場合は null */
  progress: JobProgress | null
  locale?: "ja" | "en"
  /** 進捗の単位 */
  unit?: string
  /** 進捗が正しくない値の場合に示す文 */
  progressUnknownLabel?: string
  /** 進捗の読み上げ名。省略時は「{name}の進捗」 */
  progressLabel?: string
  /** 補足（開始した時刻、成功と失敗の件数、失敗の理由など） */
  description?: React.ReactNode
  /** キャンセルを要求する。待機中と処理中の間だけ示す */
  onCancel?: () => void
  /**
   * 一時的な理由（接続など）でキャンセルを止めている間の、理由の要素の id（blocked-press.tsx の BlockedReason）。
   * ボタンは外さず、同じ場所で止める（外すと、隣の操作が動く）
   */
  cancelBlockedBy?: string
  cancelLabel?: string
  /** 結果の確認の操作（ダウンロード、結果を確認など） */
  actions?: React.ReactNode
}) {
  const state = normalizeJobState(stateProp)
  const real = normalizeJobProgress(progress)
  const ratio = jobProgressRatio(real)
  const invalid = progress != null && real === null
  const active = isJobActive(state)
  const cancellable = onCancel && (state === "queued" || state === "running")
  return (
    <li data-slot="job-status-item" data-state={state} data-progress={real ? "real" : invalid ? "invalid" : "none"} className={cn("flex flex-col gap-3 py-4", className)} {...props}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <p data-slot="job-name" className="text-ui font-medium [word-break:auto-phrase]">{name}</p>
          <JobStateLabel state={state} stateLabel={stateLabel} locale={locale} className="text-muted-foreground" />
        </div>
        {(cancellable || actions) && (
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            {cancellable && (
              <Button variant="ghost" size="sm" onClick={onCancel} disabled={cancelBlockedBy !== undefined} focusableWhenDisabled aria-describedby={cancelBlockedBy} data-item-action="cancel">
                {cancelLabel ?? (locale === "en" ? "Cancel" : "キャンセル")}
              </Button>
            )}
          </div>
        )}
      </div>
      {/* 実際の進捗がある間だけ進捗率を示す。終わった後は、件数を説明に書く（製品） */}
      {active && real && ratio !== null && (
        <Progress value={ratio * 100} status={state === "cancel-requested" ? "paused" : "default"} className="max-w-md gap-1">
          <ProgressLabel className="sr-only">{progressLabel ?? (locale === "en" ? `${name} progress` : `${name}の進捗`)}</ProgressLabel>
          <ProgressValue>{() => (real.percent !== undefined ? `${pct.format(real.percent)} %` : `${fmt.format(real.done)} / ${fmt.format(real.total)}${unit}`)}</ProgressValue>
        </Progress>
      )}
      {active && invalid && (
        <p data-slot="job-progress-unknown" className="text-ui text-muted-foreground">
          {progressUnknownLabel ?? (locale === "en" ? "Progress is unavailable" : "進み具合を確認できません")}
        </p>
      )}
      {description && <div className="text-ui text-muted-foreground [word-break:auto-phrase]">{description}</div>}
    </li>
  )
}

const terminalAnnouncement: Partial<Record<JobState, string>> = {
  succeeded: "が完了しました",
  partial: "が一部失敗しました",
  failed: "が失敗しました",
  unknown: "の結果を確認できません",
  cancelled: "をキャンセルしました",
}

/**
 * 処理の状態の変化を、読み上げる文にする。終わった状態とキャンセルの完了に変わったときだけ文を返す。
 * 最初の描画で既にある処理と、進捗の変化では返さない。
 */
function useJobAnnouncement(
  jobs: readonly { id: string; name: string; state: JobState }[],
  include: (state: JobState) => boolean = () => true,
  localeOrLabel: "ja" | "en" | ((job: { id: string; name: string; state: JobState }) => string) = "ja",
  announcementSeparator?: string
) {
  const locale = typeof localeOrLabel === "string" ? localeOrLabel : "ja"
  const announcementLabel = typeof localeOrLabel === "function" ? localeOrLabel : undefined
  const separator = announcementSeparator ?? (locale === "en" ? ". " : "。")
  const includeRef = React.useRef(include)
  const labelRef = React.useRef(announcementLabel)
  const separatorRef = React.useRef(separator)
  const seen = React.useRef<Map<string, JobState> | null>(null)
  const [text, setText] = React.useState("")
  const key = jobs.map((j) => `${j.id}:${j.state}`).join("|")
  const latest = React.useRef(jobs)
  // 描画の中では ref を書き換えない（破棄された描画の値を使わないため）。下の effect より前に、commit の後に更新する
  React.useEffect(() => {
    includeRef.current = include
    labelRef.current = announcementLabel
    separatorRef.current = separator
    latest.current = jobs
  })
  React.useEffect(() => {
    const prev = seen.current
    const next = new Map(latest.current.map((j) => [j.id, j.state]))
    seen.current = next
    if (!prev) return
    const changed = latest.current.filter(
      (j) => prev.has(j.id) && prev.get(j.id) !== j.state && terminalAnnouncement[j.state] && includeRef.current(j.state)
    )
    if (changed.length > 0) setText(changed.map((j) => labelRef.current?.(j) ?? (locale === "en" ? `${j.name}: ${englishStateLabels[j.state]}` : `${j.name}${terminalAnnouncement[j.state]}`)).join(separatorRef.current))
  }, [key, locale])
  return text
}

function JobStatusList({
  jobs,
  label = "処理の状況",
  announce = true,
  locale = "ja",
  announcementLabel,
  announcementSeparator,
  empty,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  /** 読み上げに使う処理の一覧（ID、名前、示す状態） */
  jobs: readonly { id: string; name: string; state: JobState }[]
  locale?: "ja" | "en"
  label?: string
  /**
   * 状態の変化を、この一覧の読み上げの領域で伝えるか。関数を渡すと、true を返した状態だけを伝える。
   * 製品が Toast で一部の変化（成功など）を伝える場合は、その状態を除く（重ねて読み上げない）。
   * 失敗、部分的な失敗、結果不明は、Toast を使う設定でも伝えない状態にしない（伝わらなくなる）。
   */
  announce?: boolean | ((state: JobState) => boolean)
  /** 状態の変化を読み上げる文。省略時は既存の日本語 */
  announcementLabel?: (job: { id: string; name: string; state: JobState }) => string
  /** 複数の通知の区切り。省略時は「。」 */
  announcementSeparator?: string
  /** 処理がないときの表示 */
  empty?: React.ReactNode
  /** JobStatusItem を並べる */
  children?: React.ReactNode
}) {
  const announcement = useJobAnnouncement(jobs, typeof announce === "function" ? announce : () => announce, announcementLabel ?? locale, announcementSeparator ?? (locale === "en" ? ". " : "。"))
  return (
    <div data-slot="job-status-list" className={cn("min-w-0", className)} {...props}>
      <p role="status" aria-live="polite" aria-atomic="true" data-slot="job-status-live" className="sr-only">
        {announcement}
      </p>
      {jobs.length === 0 ? (
        empty
      ) : (
        <ul aria-label={label} className="flex flex-col divide-y divide-border">
          {children}
        </ul>
      )}
    </div>
  )
}

export { JobStateLabel, JobStatusItem, JobStatusList, useJobAnnouncement }
