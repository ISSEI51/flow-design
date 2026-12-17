"use client"

import * as React from "react"
import { enUS } from "react-day-picker/locale"

import { Button } from "@/components/ui/button"
import { DateRangePicker, dateErrorMessage, type DateRangeErrors } from "@/components/ui/date-picker"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { addDays } from "date-fns"

import { fromDateString, isBeforeDate, isValidDate, toDateString, type DateRange, type DateString } from "@/lib/date"
import {
  comparisonBasisLabels,
  comparisonLabels,
  comparisonRange,
  describeRange,
  granularityLabels,
  granularityOrder,
  relativePeriods,
  type AnalysisPeriod,
  type ComparisonBasis,
  type ComparisonMode,
  type ComparisonRange,
  type Granularity,
  type PeriodContext,
  type RelativePeriodId,
  type ResolvedPeriod,
} from "@/patterns/analysis-period"
import { cn } from "@/lib/utils"

// Flow Design Analysis Controls（Patterns / Data Analysis / Analysis Filters・Period Comparison）
// 分析対象の期間、比較の条件、集計単位の操作。定義は docs/web/patterns/analysis-filters.md を参照。
//
// - AnalysisPeriodFilter：プリセット（製品が必要なものだけを選ぶ）と、期間の指定。プリセットはすぐに適用する。
//   指定した期間は「この期間で集計」で適用する。開始日と終了日がそろい、正しい順序で、選べる範囲（min、max）の中の
//   ときだけ押せる（不完全な条件や、片方の日付だけを変えた途中の期間で集計しない）。入力中の値と、適用中の期間を区別して示す。
// - ComparisonSelect：比較の条件。解決した比較期間（同経過期間、調整の理由）を文字で示す。
// - GranularitySelect：集計単位。期間に対して使える単位だけを示す。
// 3 つは別の操作であり、1 つのフィルターのメニューにまとめない。

function ControlLabel({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <span id={id} className="text-caption text-muted-foreground">
      {children}
    </span>
  )
}

const CUSTOM = "custom"
const englishPeriods: Record<RelativePeriodId, string> = {
  today: "Today", yesterday: "Yesterday", "this-week": "This week", "last-week": "Last week",
  "this-month": "This month", "last-month": "Last month", "last-7-days": "Last 7 days",
  "last-30-days": "Last 30 days", "last-90-days": "Last 90 days", "last-12-months": "Last 12 months",
  "this-quarter": "This quarter", "last-quarter": "Last quarter", "this-year": "This year",
  "this-fiscal-year": "This fiscal year", "last-fiscal-year": "Last fiscal year",
}
const englishComparisons: Record<ComparisonMode, string> = {
  none: "No comparison", "previous-period": "Previous period", "previous-month": "Previous month",
  "previous-quarter": "Previous quarter", "previous-year": "Same period last year", custom: "Custom range",
}
const englishGranularities: Record<Granularity, string> = {
  hour: "Hourly", day: "Daily", week: "Weekly", month: "Monthly", quarter: "Quarterly", year: "Yearly",
}
const englishBasis: Record<ComparisonBasis, string> = {
  calendar: "calendar period", "elapsed-days": "same elapsed days", "elapsed-time": "same elapsed time",
  "point-in-time": "same point in time", weekday: "same weekdays", "business-days": "same business days",
}
const englishInvalidComparison: Record<Extract<ComparisonRange, { status: "invalid" }>["reason"], string> = {
  overlap: "The comparison period overlaps the selected period. Change the comparison or period.",
  "end-before-start": "The comparison end date is before its start date. Select the comparison period again.",
  missing: "Select a comparison period.",
  future: "The comparison period includes a future date. Select the comparison period again.",
  "unknown-mode": "The comparison type is invalid. Select another type.",
  "no-business-days": "The selected period has no business days. Change the comparison method or period.",
  "as-of-required": "Comparing the same elapsed time requires a data as-of time. Change the comparison method.",
  "invalid-time-zone": "The analytics time zone is invalid, so the periods cannot be compared.",
  "business-calendar-required": "Comparing the same number of business days requires a business calendar. Change the comparison method.",
  "out-of-range": "The comparison period falls outside the supported years (1 to 9999), so the periods cannot be compared. Change the comparison or period.",
}
const japaneseInvalidComparison: Record<Extract<ComparisonRange, { status: "invalid" }>["reason"], string> = {
  overlap: "比較期間が分析の対象の期間と重なるため、比較できません。比較の対象か期間を変えてください",
  "end-before-start": "比較の終了日が開始日より前です。比較期間を指定し直してください",
  missing: "比較期間を指定してください",
  future: "比較期間に今日より後の日が含まれます。比較期間を指定し直してください",
  "unknown-mode": "比較の対象が不正です。比較の対象を選び直してください",
  "no-business-days": "分析の対象に営業日がないため、同じ営業日数で比べられません。比較の方式か期間を変えてください",
  "as-of-required": "同じ経過時間で比べるには、集計済みの時刻が必要です。比較の方式を変えてください",
  "invalid-time-zone": "集計のタイムゾーンが不正なため、比較できません",
  "business-calendar-required": "同じ営業日数で比べるには、営業日のカレンダーが必要です。比較の方式を変えてください",
  "out-of-range": "比較期間が扱える範囲（1〜9999 年）の外になるため、比較できません。比較の対象か期間を変えてください",
}
/**
 * 比較の選択の下に示す、公平でない理由の文。集計が済んでいない理由（今日を含む、対象の終わりまで未集計）は、短い 1 行にする
 * （「増減は示しません（今日は集計の途中）」/ "No change shown (today in progress)"）。公平でない比較は、増減の代わりに理由を示すため
 * （data-analysis.md）、結果（増減を示さない）と理由を 1 つの語句にする。全文（「今日のデータは集計の途中のため、比較期間の確定した値と
 * 公平に比べられません」）は、条件の欄で 2 行に折り返し、読む量が多かった（v0.1.2 から）。comparison.reason の値は変えない。
 * ほかの理由（日数の違いなど）は、数を含む文のまま示す。
 * 英語は日本語と同じ意味の "No change shown"（比較の値は示し、増減だけを示さない）。"Not compared" は、指標の "Not comparable" と
 * 読み分けにくく、比較の値を示していることと合わなかった（独立したレビューの N-b）
 */
function unfairReasonText(reason: string, en: boolean): string {
  if (reason.startsWith("今日のデータは集計の途中")) return en ? "No change shown (today in progress)" : "増減は示しません（今日は集計の途中）"
  if (reason.startsWith("分析の対象の終わりまで集計が済んでいない")) return en ? "No change shown (aggregation not finished)" : "増減は示しません（集計が済んでいない）"
  return en ? englishComparisonExplanation(reason, "reason") : reason
}
function englishComparisonExplanation(value: string, kind: "reason" | "note"): string {
  if (value.startsWith("今日のデータは集計の途中")) return "Today's data is still being aggregated, so it cannot be fairly compared with the completed comparison period."
  if (value.startsWith("分析の対象の終わりまで集計が済んでいない")) return "The current period has not finished aggregating, so it cannot be fairly compared with the completed comparison period."
  if (value.startsWith("集計済みの時刻が分析の対象の始まり以前")) return "No elapsed time is available to compare because the data as-of time is at or before the start of the selected period."
  if (value.startsWith("比較期間と分析の対象の日数が異なります")) return "The selected and comparison periods have different lengths."
  if (value.startsWith("途中の期間を、比較期間の全体と比べています")) return "A partial period is being compared with a complete period."
  const businessShort = value.match(/^比較先の営業日が (\d+) 日しかありません（分析の対象は (\d+) 日）$/)
  if (businessShort) return `The comparison period has only ${businessShort[1]} business days; the selected period has ${businessShort[2]}.`
  const businessTruncated = value.match(/^比較先の営業日が (\d+) 日のため、(\d+) 日分と比べます$/)
  if (businessTruncated) return `The comparison uses ${businessTruncated[2]} business days because only ${businessTruncated[1]} are available in the comparison period.`
  const businessEqual = value.match(/^同じ営業日数（(\d+) 日）で比べます$/)
  if (businessEqual) return `Comparing the same ${businessEqual[1]} business days.`
  const shiftedWeekdays = value.match(/^曜日をそろえるため、(\d+) 日前の期間と比べます$/)
  if (shiftedWeekdays) return `The comparison period is shifted ${shiftedWeekdays[1]} days earlier to align weekdays.`
  const elapsedShort = value.match(/^比較先は (\d+) 日間しかありません（分析の対象は (\d+) 日間）$/)
  if (elapsedShort) return `The comparison period has only ${elapsedShort[1]} days; the selected period has ${elapsedShort[2]}.`
  const elapsedNote = value.match(/^比較先は (.+) までの (\d+) 日間です（分析の対象は (\d+) 日間）$/)
  if (elapsedNote) return `The comparison period ends on ${elapsedNote[1]} after ${elapsedNote[2]} days; the selected period has ${elapsedNote[3]} days.`
  if (value.startsWith("比較先の期間が、同じ経過時間より短くなります")) return "The comparison period is shorter than the elapsed time in the selected period."
  const missingCalendarDate = value.match(/^(.+) に対応する日がないため、(.+) (?:の時点|まで)と比べます$/)
  if (missingCalendarDate) return `There is no corresponding date for ${missingCalendarDate[1]}; comparing through ${missingCalendarDate[2]}.`
  const elapsedTime = value.match(/^(.+) から (.+) まで（(?:同じ経過時間|経過時間 0)）$/)
  if (elapsedTime) return `Comparison interval: ${elapsedTime[1]} to ${elapsedTime[2]}.`
  const calendarLength = value.match(/^暦の月の日数が異なります（(\d+) 日間と (\d+) 日間）$/)
  if (calendarLength) return `The calendar months have different lengths (${calendarLength[1]} and ${calendarLength[2]} days).`
  const comparedLength = value.match(/^比較期間は (\d+) 日間（分析の対象は (\d+) 日間）$/)
  if (comparedLength) return `The comparison period has ${comparedLength[1]} days; the selected period has ${comparedLength[2]} days.`
  const comparedFullLength = value.match(/^比較期間は (\d+) 日間の全体です（分析の対象は (\d+) 日間の途中）$/)
  if (comparedFullLength) return `The full comparison period has ${comparedFullLength[1]} days; the selected partial period has ${comparedFullLength[2]} days so far.`
  return kind === "reason" ? "The selected periods are not directly comparable." : "The displayed comparison dates reflect the selected method."
}
const displayRange = (range: { from: Date; to: Date }, locale: string) =>
  locale.startsWith("en") ? describeRange(range, locale).replace("〜", " – ") : describeRange(range, locale)

function AnalysisPeriodFilter({
  value,
  onValueChange,
  presets,
  resolved,
  context,
  allowCustom = true,
  label,
  min,
  max,
  className,
  locale = "ja-JP",
}: {
  value: AnalysisPeriod
  /** 期間を適用する。適用できない（不正な）期間なら false を返す（useAnalysisQuery の setPeriod） */
  onValueChange: (period: AnalysisPeriod) => boolean | void
  /** 表示するプリセット。製品の分析の目的に必要なものだけ */
  presets: readonly RelativePeriodId[]
  /** 適用中の期間（useAnalysisQuery の period） */
  resolved: ResolvedPeriod
  context: PeriodContext
  allowCustom?: boolean
  label?: string
  /** 選べる最初の日（データのある最初の日） */
  min?: Date
  /** 選べる最後の日。既定は今日（未来の日はデータがない） */
  max?: Date
  className?: string
  locale?: string
}) {
  const en = locale.startsWith("en")
  label ??= en ? "Period" : "期間"
  const id = React.useId()
  const appliedRange = resolved.status === "ready" ? resolved.range : null
  const [editing, setEditing] = React.useState(value.kind === "absolute")
  const [draft, setDraft] = React.useState<DateRange>(() => (appliedRange ? { ...appliedRange } : { from: undefined, to: undefined }))
  const [errors, setErrors] = React.useState<DateRangeErrors>({ from: null, to: null, range: null })
  // 外から値が変わった場合（URL、ほかの画面からの移動、条件のリセット）は、表示をその値に合わせる。
  const valueKey = JSON.stringify(value)
  const [seenKey, setSeenKey] = React.useState(valueKey)
  if (seenKey !== valueKey) {
    setSeenKey(valueKey)
    setEditing(value.kind === "absolute")
    if (appliedRange) setDraft({ ...appliedRange })
  }
  const selectValue = editing ? CUSTOM : value.kind === "absolute" ? CUSTOM : value.id
  const items = [
    ...presets.map((p) => ({ value: p, label: en ? englishPeriods[p] : relativePeriods[p].label })),
    ...(allowCustom ? [{ value: CUSTOM, label: en ? "Custom range" : "期間を指定" }] : []),
  ]
  const draftComplete = isValidDate(draft.from) && isValidDate(draft.to) && !isBeforeDate(draft.to!, draft.from!)
  const hasError = Boolean(errors.from || errors.to || errors.range)
  const draftApplied =
    draftComplete && appliedRange && toDateString(draft.from!) === toDateString(appliedRange.from) && toDateString(draft.to!) === toDateString(appliedRange.to)
  const messages = [
    errors.from && `${en ? "Start date: " : "開始日："}${dateErrorMessage(errors.from, { min, max: max ?? context.today, locale })}`,
    errors.to && `${en ? "End date: " : "終了日："}${dateErrorMessage(errors.to, { min, max: max ?? context.today, locale })}`,
    errors.range && dateErrorMessage(errors.range, { locale }),
  ].filter(Boolean) as string[]
  const pending = editing && !draftApplied
  // 期間の指定は「この期間で集計」で適用する。開始日と終了日は欄ごとに確定するため、片方だけを変えた途中の期間で集計しない。
  const apply = () => {
    if (!draftComplete || hasError) return
    onValueChange({ kind: "absolute", from: toDateString(draft.from!), to: toDateString(draft.to!) })
  }

  return (
    <div data-slot="analysis-period-filter" className={cn("flex min-w-0 flex-col gap-2", className)}>
      <div className="flex min-w-0 flex-wrap items-end gap-x-3 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <ControlLabel id={`${id}-label`}>{label}</ControlLabel>
          <Select
            items={items}
            value={selectValue}
            onValueChange={(v) => {
              if (v === CUSTOM) {
                // 期間の指定を始める。適用中の期間を写し、まだ何も変えない。
                setEditing(true)
                if (appliedRange) setDraft({ ...appliedRange })
                return
              }
              setEditing(false)
              onValueChange({ kind: "relative", id: v as RelativePeriodId })
            }}
          >
            <SelectTrigger aria-labelledby={`${id}-label`} size="sm" className="w-60 max-w-full text-ui" data-slot="analysis-period-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {items.map((it) => (
                <SelectItem key={it.value} value={it.value}>
                  {it.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {editing && (
          <div className="flex min-w-0 flex-[1_1_26rem] flex-wrap items-end gap-x-3 gap-y-3">
            <div className="min-w-0 flex-[1_1_20rem]">
              <DateRangePicker
                value={draft}
                locale={locale}
                min={min}
                max={max ?? context.today}
                calendarProps={{ weekStartsOn: context.weekStartsOn ?? 1, locale: en ? enUS : undefined }}
                labels={{ start: en ? "Start date" : "開始日", end: en ? "End date" : "終了日", ...(en ? { open: "Choose a period from the calendar", title: "Select a period" } : {}) }}
                aria-describedby={messages.length ? `${id}-errors` : undefined}
                onErrorChange={setErrors}
                onValueChange={setDraft}
              />
            </div>
            <Button size="sm" variant="secondary" className="h-control" disabled={!pending || !draftComplete || hasError} onClick={apply} data-slot="analysis-period-apply">
              {en ? "Apply range" : "この期間で集計"}
            </Button>
            {pending && appliedRange && (
              <Button size="sm" variant="ghost" className="h-control" onClick={() => setDraft({ ...appliedRange })}>
                {en ? "Restore" : "元に戻す"}
              </Button>
            )}
          </div>
        )}
      </div>
      {messages.length > 0 && (
        <p id={`${id}-errors`} className="text-caption text-destructive">
          {messages.join(" ")}
        </p>
      )}
      <p data-slot="analysis-period-applied" className="text-caption text-muted-foreground tabular-nums">
        {pending ? (en ? "Applied range: " : "適用中の期間：") : ""}
        {appliedRange ? displayRange(appliedRange, locale) : "—"}
        {resolved.status === "ready" && resolved.inProgress && (en ? " (in progress)" : "（途中の期間）")}
        {resolved.status === "ready" && resolved.truncated && resolved.requestedTo && (en ? ` (through today; requested through ${displayRange({ from: resolved.requestedTo, to: resolved.requestedTo }, locale)})` : `（${describeRange({ from: resolved.requestedTo, to: resolved.requestedTo }, locale)}までの指定のうち、今日まで）`)}
        {pending && (en ? " · The entered range has not been applied" : " ・ 入力した期間は、まだ適用していません")}
      </p>
    </div>
  )
}

/**
 * 比較の選択の下に示す、比較期間の注記（comparisonRange の note）。示さない場合は null。表示だけの判断で、note、reason、fair の値は変えない。
 * 暦の月の全体どうしの公平な比較（10 月の全体と 9 月の全体）では、月ごとの日数の違いは判断を変えないため示さない。
 * 公平でない比較の理由、月末に合わせたこと、切り詰めたこと、営業日や曜日でそろえたことは、引き続き示す。
 */
function shownComparisonNote(comparison: ComparisonRange): string | null {
  if (comparison.status !== "ready") return null
  return comparison.basis === "calendar" && comparison.alignment === "full" && comparison.fair ? null : comparison.note
}

function ComparisonSelect({
  value,
  onValueChange,
  options,
  disabledOptions = [],
  comparison,
  period,
  basis,
  context,
  customRange,
  onCustomRangeChange,
  label,
  min,
  className,
  locale = "ja-JP",
}: {
  value: ComparisonMode
  onValueChange: (mode: ComparisonMode) => void
  /** 表示する比較の条件。分析の目的に必要なものだけ。期間によって変えず、使えない条件は disabledOptions で無効にする（GranularitySelect と同じ理由） */
  options: readonly ComparisonMode[]
  disabledOptions?: readonly ComparisonMode[]
  /** 解決した比較期間（useAnalysisQuery の comparison） */
  comparison: ComparisonRange
  /** 分析の対象の期間。渡すと、比較期間が重なる比較の条件を無効にする */
  period?: ResolvedPeriod
  /** 比較の方式と、その判定に必要な値（useAnalysisQuery の comparisonBasis と context）。無効にする選択肢の判定に使う */
  basis?: ComparisonBasis | null
  context?: PeriodContext
  /** 期間を指定する比較（custom）の期間 */
  customRange?: { from: DateString; to: DateString } | null
  /** custom の期間を適用する。渡すと、options の custom で期間を入力できる */
  onCustomRangeChange?: (range: { from: DateString; to: DateString }) => void
  label?: string
  /** 比較の期間として選べる最初の日 */
  min?: Date
  className?: string
  locale?: string
}) {
  const en = locale.startsWith("en")
  label ??= en ? "Compare with" : "比較"
  const id = React.useId()
  const disabled = new Set(disabledOptions)
  // 分析の対象と重なる比較期間は、同じ日を両方で数えるため選べない（3 か月の期間の前月など）。
  if (period?.status === "ready") {
    for (const m of options) if (m !== "custom" && m !== "none" && comparisonRange({ period, mode: m, basis: basis ?? undefined, context }).status === "invalid") disabled.add(m)
  }
  const items = options.map((o) => ({ value: o, label: en ? englishComparisons[o] : comparisonLabels[o] }))
  const initialDraft = (): DateRange => ({ from: fromDateString(customRange?.from), to: fromDateString(customRange?.to) })
  const [draft, setDraft] = React.useState<DateRange>(initialDraft)
  const [errors, setErrors] = React.useState<DateRangeErrors>({ from: null, to: null, range: null })
  const draftComplete = isValidDate(draft.from) && isValidDate(draft.to) && !isBeforeDate(draft.to!, draft.from!)
  const draftApplied = draftComplete && customRange?.from === toDateString(draft.from!) && customRange?.to === toDateString(draft.to!)
  const max = period?.status === "ready" ? addDays(period.range.from, -1) : undefined
  const note = shownComparisonNote(comparison)
  return (
    <div data-slot="comparison-select" className={cn("flex min-w-0 flex-col gap-1", className)}>
      <ControlLabel id={`${id}-label`}>{label}</ControlLabel>
      <Select items={items} value={value} onValueChange={(v) => onValueChange(v as ComparisonMode)}>
        <SelectTrigger aria-labelledby={`${id}-label`} aria-describedby={`${id}-range`} size="sm" className="w-52 max-w-full text-ui">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((it) => (
            <SelectItem key={it.value} value={it.value} disabled={disabled.has(it.value)}>
              {it.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value === "custom" && onCustomRangeChange && (
        <div className="mt-2 flex min-w-0 flex-wrap items-end gap-3" data-slot="comparison-custom">
          <div className="min-w-0 flex-[1_1_20rem]">
            <DateRangePicker
              value={draft}
              locale={locale}
              min={min}
              max={max}
              calendarProps={{ locale: en ? enUS : undefined }}
              labels={{ start: en ? "Comparison start" : "比較の開始日", end: en ? "Comparison end" : "比較の終了日", ...(en ? { open: "Choose a comparison period from the calendar", title: "Select a comparison period" } : {}) }}
              onErrorChange={setErrors}
              onValueChange={setDraft}
            />
          </div>
          <Button
            size="sm"
            variant="secondary"
            className="h-control"
            disabled={!draftComplete || draftApplied || Boolean(errors.from || errors.to || errors.range)}
            onClick={() => onCustomRangeChange({ from: toDateString(draft.from!), to: toDateString(draft.to!) })}
          >
            {en ? "Compare range" : "この期間と比較"}
          </Button>
        </div>
      )}
      <p id={`${id}-range`} data-slot="comparison-range" className="text-caption text-muted-foreground tabular-nums [word-break:auto-phrase]">
        {comparison.status === "ready" ? (
          <>
            {displayRange(comparison.range, locale)}
            {/* 期間を指定した比較は、比較の方式でそろえた期間ではないため、方式の名前を示さない（長さが異なる場合は理由を示す） */}
            {comparison.mode !== "custom" && comparison.basis !== "calendar" && (en ? ` (${englishBasis[comparison.basis]})` : `（${comparisonBasisLabels[comparison.basis]}）`)}
            {!comparison.fair && comparison.reason && <span className="block text-foreground" data-slot="comparison-unfair">{unfairReasonText(comparison.reason, en)}</span>}
            {note && <span className="block">{en ? englishComparisonExplanation(note, "note") : note}</span>}
          </>
        ) : comparison.status === "invalid" ? (
          <span className="text-foreground" data-slot="comparison-unavailable">
            {en ? englishInvalidComparison[comparison.reason] : japaneseInvalidComparison[comparison.reason]}
          </span>
        ) : (
          (en ? "No comparison" : "比較しません")
        )}
      </p>
    </div>
  )
}

function GranularitySelect({
  value,
  onValueChange,
  options,
  shown,
  label,
  locale = "ja-JP",
  className,
}: {
  value: Granularity
  onValueChange: (granularity: Granularity) => void
  /** 期間に対して使える集計単位（useAnalysisQuery の granularities）。ほかの単位は無効として示す */
  options: readonly Granularity[]
  /** 一覧に示す単位（固定）。既定はすべての単位 */
  shown?: readonly Granularity[]
  label?: string
  locale?: string
  className?: string
}) {
  const en = locale.startsWith("en")
  label ??= en ? "Interval" : "集計単位"
  const id = React.useId()
  // 選択肢の一覧は固定し、期間に対して使えない単位は無効にする。
  // Base UI の Select は、選択肢の一覧が変わった時点で現在の値が一覧にないと、値を最初の値に戻す（onValueChange を呼ぶ）。
  // 期間の変更で一覧を入れ替えると、この処理が変更の前の値で走り、利用者が選んでいない単位に変わるため。
  const items = (shown ?? granularityOrder).map((g) => ({ value: g, label: en ? englishGranularities[g] : granularityLabels[g] }))
  return (
    <div data-slot="granularity-select" className={cn("flex min-w-0 flex-col gap-1", className)}>
      <ControlLabel id={`${id}-label`}>{label}</ControlLabel>
      <Select items={items} value={value} onValueChange={(v) => onValueChange(v as Granularity)}>
        <SelectTrigger aria-labelledby={`${id}-label`} size="sm" className="w-32 max-w-full text-ui">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((it) => (
            <SelectItem key={it.value} value={it.value} disabled={!options.includes(it.value)}>
              {it.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export { AnalysisPeriodFilter, ComparisonSelect, GranularitySelect }
