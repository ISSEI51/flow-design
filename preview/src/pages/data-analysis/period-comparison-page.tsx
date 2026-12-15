import { useState } from "react"
import { DataAppLink as AppLink } from "../data-browsing/data-app-link"
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"

import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, chartAnimation, chartStyles, type ChartConfig } from "@/components/ui/chart"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDate, isBeforeDate, makeDate } from "@/lib/date"
import {
  alignBuckets,
  buildBuckets,
  comparisonBasisLabels,
  comparisonLabels,
  comparisonRange,
  describeRange,
  resolvePeriod,
  type AlignBy,
  type ComparisonBasis,
  type ComparisonMode,
} from "@/patterns/analysis-period"
import { TableScrollArea } from "@/patterns/table-scroll-area"
import { compareValues, describeComparison, type ComparableValue } from "@/patterns/comparison"
import { ComparisonValue } from "./analysis-metric"

import { mrrTrend } from "../../data/data-analysis/analysis-model"
import { ANALYSIS_TODAY, defaultAnalysisFilters, plans, revenueIn } from "../../data/data-analysis/subscriptions"
import { Compare, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { Bullets } from "../app-structure/parts"
import { DemoControls, DemoFrame, Mock, Radio, Rules } from "../data-browsing/doc-parts"
import { ChartDetails, ComparisonTable, DiffBarChart, MrrTrendChart, analysisPlanLabel, fmt, manYen, ready, yenFormat , localizedMetricFormat} from "./analysis-parts"
import { analysisContext } from "./business-dashboard"
import { usePreviewLocale } from "../../preview-locale"

// Patterns / Data Analysis / Period Comparison の資料のページ。

// ---------------------------------------------------------------- 比較期間の決め方
const todays: [string, Date][] = [
  ["2026/11/25（月の途中）", makeDate(2026, 11, 25)!],
  ["2026/03/30（前月に同じ日がない）", makeDate(2026, 3, 30)!],
  ["2024/02/29（うるう日）", makeDate(2024, 2, 29)!],
  ["2026/01/10（年をまたぐ）", makeDate(2026, 1, 10)!],
]
const englishTodayLabels = ["Nov 25, 2026 (mid-month)", "Mar 30, 2026 (no matching day last month)", "Feb 29, 2024 (leap day)", "Jan 10, 2026 (year boundary)"]
const englishModes: Partial<Record<ComparisonMode, string>> = { "previous-month": "Previous month", "previous-year": "Same period last year", "previous-period": "Previous period" }
const englishBasis: Partial<Record<ComparisonBasis, string>> = { calendar: "Calendar period", "elapsed-days": "Same elapsed days", "elapsed-time": "Same elapsed time", "point-in-time": "Same point in time", weekday: "Same weekdays", "business-days": "Same business days" }
const englishBucketReason: Record<string, string> = {
  "現在の期間に対応する区間がありません": "No matching interval in the current period",
  "比較期間に対応する区間がありません": "No matching interval in the comparison period",
  "まだ始まっていない区間です": "This interval has not started",
  "集計済みの時刻がわからない区間です": "The data as-of time is unknown for this interval",
  "集計の途中の区間です": "This interval is still being aggregated",
  "比較期間の区間が確定していません": "The comparison interval is incomplete",
  "区間の長さが異なります": "The intervals have different lengths",
}
function englishComparisonExplanation(value: string | null, kind: "reason" | "note") {
  if (!value) return ""
  if (value.startsWith("今日のデータは集計の途中")) return "Today's data is still being aggregated, so this is not a fair comparison."
  if (value.startsWith("比較期間と分析の対象の日数が異なります")) return "The periods have different lengths."
  if (value.startsWith("途中の期間を、比較期間の全体と比べています")) return "A partial period is compared with a complete period."
  if (value.startsWith("比較先の期間が、同じ経過時間より短くなります")) return "The comparison period is shorter than the elapsed time in the selected period."
  if (value.startsWith("集計済みの時刻が分析の対象の始まり以前")) return "No elapsed time is available for comparison."
  const days = value.match(/(\d+) 日間.*?(\d+) 日間/)
  if (days) return `The periods have different lengths (${days[1]} and ${days[2]} days).`
  const business = value.match(/比較先の営業日が (\d+) 日/)
  if (business) return `The comparison period has ${business[1]} business days.`
  return kind === "reason" ? "The periods cannot be fairly compared." : "The comparison dates reflect the selected method."
}

function RangeDemo() {
  const __previewLocale = usePreviewLocale()
  const [today, setToday] = useState(0)
  const ctx = { ...analysisContext, today: todays[today][1] }
  const periods = [
    ["今月", resolvePeriod({ kind: "relative", id: "this-month" }, ctx)],
    ["先月（月の全体）", resolvePeriod({ kind: "relative", id: "last-month" }, ctx)],
    ["過去7日間", resolvePeriod({ kind: "relative", id: "last-7-days" }, ctx)],
  ] as const
  const modes: ComparisonMode[] = ["previous-month", "previous-year", "previous-period"]
  return (
    <DemoFrame testId="pc-ranges">
      <div className="flex flex-col gap-4">
        <DemoControls legend={__previewLocale === "en" ? "today" : "今日"}>
          {todays.map(([l], i) => (
            <Radio key={l} name="pc-today" checked={today === i} onChange={() => setToday(i)}>
              {__previewLocale === "en" ? englishTodayLabels[i] : l}
            </Radio>
          ))}
        </DemoControls>
        <div className="min-w-0 max-w-full">
          <TableScrollArea>
          <Table>
            <TableCaption className="sr-only">{__previewLocale === "en" ? "comparison period" : "比較期間"}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{__previewLocale === "en" ? "Target of analysis" : "分析の対象"}</TableHead>
                {modes.map((m) => (
                  <TableHead key={m}>{__previewLocale === "en" ? englishModes[m] : comparisonLabels[m]}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {periods.map(([label, p]) =>
                p.status !== "ready" ? null : (
                  <TableRow key={label}>
                    <TableCell className="whitespace-nowrap">
                      {__previewLocale === "en" ? ({ "今月": "This month", "先月（月の全体）": "Last month (full month)", "過去7日間": "Last 7 days" } as Record<string, string>)[label] ?? label : label}
                      <span className="block text-caption text-muted-foreground tabular-nums">{describeRange(p.range, __previewLocale === "en" ? "en-US" : "ja-JP")}</span>
                    </TableCell>
                    {modes.map((m) => {
                      const c = comparisonRange({ period: p, mode: m })
                      return (
                        <TableCell key={m} className="align-top" data-testid={`pc-range-${m}`}>
                          {c.status === "ready" && (
                            <>
                              <span className="tabular-nums">{describeRange(c.range, __previewLocale === "en" ? "en-US" : "ja-JP")}</span>
                              <span className="block text-caption text-muted-foreground">
                                {__previewLocale === "en" ? (c.alignment === "same-elapsed" ? "Same elapsed days" : c.alignment === "full" ? "Full month" : `${c.days} days`) : (c.alignment === "same-elapsed" ? "同じ経過日数" : c.alignment === "full" ? "月の全体" : `${c.days} 日間`)}
                                {/* 暦の月の全体どうしの公平な比較では、月ごとの日数の違いを示さない（「月の全体」で足りる。Analysis Filters の比較の選択と同じ） */}
                                {c.note && !(c.basis === "calendar" && c.alignment === "full" && c.fair) && (__previewLocale === "en" ? `. ${englishComparisonExplanation(c.note, "note")}` : `。${c.note}`)}
                              </span>
                            </>
                          )}
                        </TableCell>
                      )
                    })}
                  </TableRow>
                )
              )}
            </TableBody>
          </Table></TableScrollArea>
        </div>
      </div>
    </DemoFrame>
  )
}

// ---------------------------------------------------------------- 比較の方式
const bases: ComparisonBasis[] = ["elapsed-days", "calendar", "weekday", "business-days", "point-in-time", "elapsed-time"]
// 例の営業日のカレンダー（土日を休み）。実際の営業日のカレンダーは製品の責務
const weekdays = { isBusinessDay: (d: Date) => d.getDay() !== 0 && d.getDay() !== 6 }

function BasisDemo() {
  const __previewLocale = usePreviewLocale()
  const [todayIndex, setTodayIndex] = useState(0)
  const ctx = { ...analysisContext, today: todays[todayIndex][1], timeZone: "Asia/Tokyo", asOf: Date.UTC(todays[todayIndex][1].getFullYear(), todays[todayIndex][1].getMonth(), todays[todayIndex][1].getDate(), 5, 30) }
  const p = resolvePeriod({ kind: "relative", id: "this-month" }, ctx)
  if (p.status !== "ready") return null
  return (
    <DemoFrame testId="pc-basis">
      <div className="flex flex-col gap-4">
        <DemoControls legend={__previewLocale === "en" ? "Today (collected time is 14:30)" : "今日（集計済みの時刻は 14:30）"}>
          {todays.map(([l], k) => (
            <Radio key={l} name="pc-basis-today" checked={todayIndex === k} onChange={() => setTodayIndex(k)}>
              {__previewLocale === "en" ? englishTodayLabels[k] : l}
            </Radio>
          ))}
        </DemoControls>
        <p className="text-ui">{__previewLocale === "en" ? `Comparing this month (${describeRange(p.range, "en-US")}) with the previous month` : `今月（${describeRange(p.range, "ja-JP")}）を前月と比べる場合`}</p>
        <div className="min-w-0 max-w-full">
          <TableScrollArea>
          <Table>
            <TableCaption className="sr-only">{__previewLocale === "en" ? "Comparison period for each comparison method" : "比較の方式ごとの比較期間"}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{__previewLocale === "en" ? "Method of comparison" : "比較の方式"}</TableHead>
                <TableHead>{__previewLocale === "en" ? "comparison period" : "比較期間"}</TableHead>
                <TableHead>{__previewLocale === "en" ? "Is it a fair comparison?" : "公平な比較か"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bases.map((b) => {
                const c = comparisonRange({ period: p, mode: "previous-month", basis: b, context: ctx, businessCalendar: weekdays })
                return (
                  <TableRow key={b} data-basis={b}>
                    <TableCell className="whitespace-nowrap">{__previewLocale === "en" ? englishBasis[b] : comparisonBasisLabels[b]}</TableCell>
                    <TableCell className="tabular-nums">
                      {c.status === "ready" ? describeRange(c.range, __previewLocale === "en" ? "en-US" : "ja-JP") : "—"}
                      {c.status === "ready" && c.note && <span className="block text-caption text-muted-foreground">{__previewLocale === "en" ? englishComparisonExplanation(c.note, "note") : c.note}</span>}
                    </TableCell>
                    <TableCell>{c.status === "ready" ? (c.fair ? (__previewLocale === "en" ? "Fair" : "公平") : (__previewLocale === "en" ? `Not fair: ${englishComparisonExplanation(c.reason, "reason")}` : `公平ではない：${c.reason}`)) : (__previewLocale === "en" ? "Cannot compare" : "比較できない")}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table></TableScrollArea>
        </div>
        <p className="text-caption text-muted-foreground">{__previewLocale === "en" ? "For example, business days include Saturdays and Sundays as holidays (holidays are not included). The actual business day calendar will be delivered by the product." : "営業日は例として土日を休みにしている（祝日は含めていない）。実際の営業日のカレンダーは製品が渡す。"}</p>
      </div>
    </DemoFrame>
  )
}

// ---------------------------------------------------------------- 区間の位置合わせ
function AlignDemo() {
  const __previewLocale = usePreviewLocale()
  const [by, setBy] = useState<AlignBy>("elapsed")
  const cur = buildBuckets({ from: makeDate(2026, 11, 1)!, to: ANALYSIS_TODAY }, "week", analysisContext)
  const prev = buildBuckets({ from: makeDate(2026, 10, 1)!, to: makeDate(2026, 10, 25)! }, "week", analysisContext)
  const rows = alignBuckets(cur, prev, { by })
  return (
    <DemoFrame testId="pc-align">
      <div className="flex flex-col gap-4">
        <DemoControls legend={__previewLocale === "en" ? "How to map (by week. November 1st to 25th of this month and October 1st to 25th of the previous month)" : "対応付けの方法（週別。今月の 11/1〜25 と前月の 10/1〜25）"}>
          {(
            [
              ["position", "順番"],
              ["elapsed", "期間の開始からの経過"],
              ["calendar", "暦の位置"],
            ] as [AlignBy, string][]
          ).map(([v, l]) => (
            <Radio key={v} name="pc-align-by" checked={by === v} onChange={() => setBy(v)}>
              {__previewLocale === "en" ? ({ position: "By position", elapsed: "Elapsed from the period start", calendar: "Calendar position" } as Record<AlignBy, string>)[v] : l}
            </Radio>
          ))}
        </DemoControls>
        <div className="min-w-0 max-w-full">
          <TableScrollArea>
          <Table density="compact">
            <TableCaption className="sr-only">{__previewLocale === "en" ? "Interval mapping" : "区間の対応付け"}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{__previewLocale === "en" ? "This month's section" : "今月の区間"}</TableHead>
                <TableHead>{__previewLocale === "en" ? "Previous month's section" : "前月の区間"}</TableHead>
                <TableHead>{__previewLocale === "en" ? "Can it be compared numerically?" : "数値として比べられるか"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.key} data-comparable={r.comparable}>
                  <TableCell className="tabular-nums">{r.current ? (__previewLocale === "en" ? `${describeRange(r.current, "en-US")} (${r.current.days} days)` : `${describeRange(r.current, "ja-JP")}（${r.current.days}日）`) : "—"}</TableCell>
                  <TableCell className="tabular-nums">{r.baseline ? (__previewLocale === "en" ? `${describeRange(r.baseline, "en-US")} (${r.baseline.days} days)` : `${describeRange(r.baseline, "ja-JP")}（${r.baseline.days}日）`) : "—"}</TableCell>
                  <TableCell>{r.comparable ? (__previewLocale === "en" ? "Comparable" : "比べられる") : (__previewLocale === "en" ? `Not compared: ${r.reason ? englishBucketReason[r.reason] ?? "The intervals cannot be compared" : "No matching interval"}` : `比べない：${r.reason}`)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table></TableScrollArea>
        </div>
        <p className="text-caption text-muted-foreground">{__previewLocale === "en" ? "For periods starting in the middle of the week, the number of days in the sections is different even if the order is the same. For intervals that cannot be compared, do not calculate the rate of increase or decrease, but instead graph the actual dates." : "週の途中から始まる期間では、順番が同じでも区間の日数が異なる。比べられない区間には増減率を求めず、実際の日付のグラフにする。"}</p>
      </div>
    </DemoFrame>
  )
}

// ---------------------------------------------------------------- 比較できない場合
const cases: { label: string; current: ComparableValue; baseline: ComparableValue | undefined; kind?: "ratio"; reason?: string; unit: string }[] = [
  { label: "通常", current: ready(428), baseline: ready(400), unit: "社" },
  { label: "基準値が 0", current: ready(12), baseline: ready(0), unit: "件" },
  { label: "ともに 0", current: ready(0), baseline: ready(0), unit: "件" },
  { label: "基準値がマイナス", current: ready(-40_000), baseline: ready(-120_000), unit: "円" },
  { label: "赤字から黒字", current: ready(800_000), baseline: ready(-1_200_000), unit: "円" },
  { label: "割合（4.0% → 3.2%）", current: ready(0.032), baseline: ready(0.04), kind: "ratio", unit: "" },
  { label: "比較のデータがない", current: ready(18), baseline: ready(null), unit: "件" },
  { label: "比較のデータの取得に失敗", current: ready(18), baseline: { status: "unavailable" }, unit: "件" },
  { label: "集計の条件が異なる", current: ready(18), baseline: ready(15), reason: "前年は解約の定義が異なる", unit: "件" },
]
const englishCaseLabels: Record<string, string> = {
  "通常": "Standard", "基準値が 0": "Baseline is zero", "ともに 0": "Both are zero",
  "基準値がマイナス": "Negative baseline", "赤字から黒字": "Loss to profit",
  "割合（4.0% → 3.2%）": "Percentage (4.0% → 3.2%)",
  "比較のデータがない": "No comparison data", "比較のデータの取得に失敗": "Comparison data unavailable",
  "集計の条件が異なる": "Different aggregation criteria",
}

function CasesDemo() {
  const __previewLocale = usePreviewLocale()
  return (
    <div className="min-w-0 max-w-full" data-testid="pc-cases">
      <TableScrollArea>
      <Table>
        <TableCaption className="sr-only">{__previewLocale === "en" ? "Whether comparison values can be calculated" : "比較値の算出の可否"}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{__previewLocale === "en" ? "Status" : "状態"}</TableHead>
            <TableHead align="right">{__previewLocale === "en" ? "real difference" : "実数差"}</TableHead>
            <TableHead align="right">{__previewLocale === "en" ? "Increase/decrease rate" : "増減率"}</TableHead>
            <TableHead>{__previewLocale === "en" ? "Display" : "表示"}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {cases.map((c) => {
            const r = compareValues({ current: c.current, baseline: c.baseline, kind: c.kind, incomparableReason: c.reason && __previewLocale === "en" ? "Churn was defined differently last year" : c.reason })
            const format = __previewLocale === "en" && c.unit === "円"
              ? { style: "currency" as const, currency: "JPY", locale: "en-US" }
              : localizedMetricFormat(c.kind === "ratio" ? { style: "ratio" as const, maximumFractionDigits: 1, minimumFractionDigits: 1 } : { unit: c.unit }, __previewLocale)
            const rate = describeComparison(r, { format, show: "rate" })
            return (
              <TableRow key={c.label} data-case={c.label}>
                <TableCell>{__previewLocale === "en" ? englishCaseLabels[c.label] : c.label}</TableCell>
                <TableCell align="right" className="whitespace-nowrap tabular-nums">
                  {r.status === "ready" ? (c.kind === "ratio" ? describeComparison(r, { format, show: "points" }).text : describeComparison(r, { format, show: "difference" }).text) : "—"}
                </TableCell>
                <TableCell align="right" className="whitespace-nowrap tabular-nums text-muted-foreground">
                  {r.status === "ready" ? (r.rate === null ? (__previewLocale === "en" ? "Cannot calculate" : "算出できない") : rate.text) : "—"}
                </TableCell>
                <TableCell>
                  <ComparisonValue result={r} label={__previewLocale === "en" ? "Compared to previous period" : "前期比"} format={format} kind={c.kind} direction="increase" evaluationLabel="never" />
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table></TableScrollArea>
    </div>
  )
}

// ---------------------------------------------------------------- 比較のグラフ
const overlayConfig = {
  current: { label: "今月（11/1〜11/25）", color: "var(--chart-1)", indicator: "line" },
  // 凡例の印の間隔（dash）は、比較期間の Line の strokeDasharray と同じ
  baseline: { label: "前月（10/1〜10/31）", color: "var(--border-strong)", indicator: "dashed", dash: "4 4" },
} satisfies ChartConfig

function OverlayChart() {
  const __previewLocale = usePreviewLocale()
  const config = __previewLocale === "en" ? {
    current: { ...overlayConfig.current, label: "This month (Nov 1–25)" },
    baseline: { ...overlayConfig.baseline, label: "Previous month (Oct 1–31)" },
  } : overlayConfig
  const p = resolvePeriod({ kind: "relative", id: "this-month" }, analysisContext)
  if (p.status !== "ready") return null
  const cur = buildBuckets({ from: p.range.from, to: makeDate(2026, 11, 30)! }, "day", analysisContext)
  const prev = buildBuckets({ from: makeDate(2026, 10, 1)!, to: makeDate(2026, 10, 31)! }, "day", analysisContext)
  let a: number | null = 0
  let b: number | null = 0
  // 1 日目からの累計の売上を、期間の中の位置（経過日）でそろえて重ねる。未来の日は描かない（0 にしない）。
  // 欠損の日がある場合は、それ以降の累計を求めない（欠損を 0 として累計に加えない）。
  const add = (sum: number | null, v: number | null) => (sum === null || v === null ? null : sum + v)
  const rows = alignBuckets(cur, prev).map((r, index) => {
    const future = r.current && isBeforeDate(ANALYSIS_TODAY, r.current.from)
    if (r.current && !future) a = add(a, revenueIn(r.current, defaultAnalysisFilters))
    if (r.baseline) b = add(b, revenueIn(r.baseline, defaultAnalysisFilters))
    return {
      day: __previewLocale === "en" ? `Day ${index + 1}` : `${index + 1}日目`,
      current: r.current && !future ? a : null,
      baseline: r.baseline ? b : null,
      currentDate: r.current ? formatDate(r.current.from, __previewLocale === "en" ? "en-US" : "ja-JP") : "—",
      baselineDate: r.baseline ? formatDate(r.baseline.from, __previewLocale === "en" ? "en-US" : "ja-JP") : "—",
    }
  })
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="pc-overlay">
      <p id="pc-overlay-desc" className="text-caption text-muted-foreground">{__previewLocale === "en" ? "The cumulative sales from the 1st of the month are stacked by the elapsed day. You can check the original date in the tooltip and table." : "月の 1 日からの累計の売上を、経過した日でそろえて重ねる。Tooltip と表で元の日付を確かめられる。"}</p>
      <ChartContainer config={config} aria-label={__previewLocale === "en" ? "Cumulative sales for this month and the previous month" : "今月と前月の累計の売上"} aria-describedby="pc-overlay-desc" className="aspect-auto h-64 w-full">
        <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...chartStyles.grid} />
          <XAxis dataKey="day" {...chartStyles.axis} interval="preserveStartEnd" minTickGap={24} />
          <YAxis {...chartStyles.axis} width={64} tickFormatter={(v: number) => __previewLocale === "en" ? fmt(v, localizedMetricFormat(yenFormat, "en")) : manYen(v)} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => {
                  const r = payload?.[0]?.payload as (typeof rows)[number] | undefined
                  return r ? (__previewLocale === "en" ? `${r.day} (this month ${r.currentDate}; previous month ${r.baselineDate})` : `${r.day}（今月 ${r.currentDate}、前月 ${r.baselineDate}）`) : ""
                }}
                valueFormatter={(v) => fmt(v, localizedMetricFormat(yenFormat, __previewLocale))}
              />
            }
          />
          <ChartLegend content={<ChartLegendContent />} />
          <Line dataKey="baseline" stroke="var(--color-baseline)" {...chartStyles.forecastLine} strokeDasharray="4 4" {...chartAnimation} />
          <Line dataKey="current" stroke="var(--color-current)" {...chartStyles.line} {...chartAnimation} />
        </LineChart>
      </ChartContainer>
      <ChartDetails>
        <Table density="compact">
          <TableCaption className="sr-only">{__previewLocale === "en" ? "Cumulative sales for this month and the previous month" : "今月と前月の累計の売上"}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{__previewLocale === "en" ? "elapsed date" : "経過日"}</TableHead>
              <TableHead>{__previewLocale === "en" ? "This month's date" : "今月の日付"}</TableHead>
              <TableHead align="right">{__previewLocale === "en" ? "This month's total" : "今月の累計"}</TableHead>
              <TableHead>{__previewLocale === "en" ? "Date of previous month" : "前月の日付"}</TableHead>
              <TableHead align="right">{__previewLocale === "en" ? "Cumulative total for previous month" : "前月の累計"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.day}>
                <TableCell>{r.day}</TableCell>
                <TableCell className="tabular-nums">{r.currentDate}</TableCell>
                <TableCell align="right" className="tabular-nums">
                  {r.current === null ? "—" : fmt(r.current, localizedMetricFormat(yenFormat, __previewLocale))}
                </TableCell>
                <TableCell className="tabular-nums">{r.baselineDate}</TableCell>
                <TableCell align="right" className="tabular-nums">
                  {r.baseline === null ? "—" : fmt(r.baseline, localizedMetricFormat(yenFormat, __previewLocale))}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ChartDetails>
    </div>
  )
}

const barConfig = {
  current: { label: "今月（25日間）", color: "var(--chart-1)" },
  baseline: { label: "前月の同じ 25 日間", color: "var(--border-strong)" },
} satisfies ChartConfig

function PlanComparison() {
  const __previewLocale = usePreviewLocale()
  const config = __previewLocale === "en" ? {
    current: { ...barConfig.current, label: "This month (25 days)" },
    baseline: { ...barConfig.baseline, label: "Same 25 days last month" },
  } : barConfig
  const cur = { from: makeDate(2026, 11, 1)!, to: ANALYSIS_TODAY }
  const base = { from: makeDate(2026, 10, 1)!, to: makeDate(2026, 10, 25)! }
  const rows = plans.map((p) => {
    const f = { ...defaultAnalysisFilters, plans: [p] }
    return { key: p, label: analysisPlanLabel(p, __previewLocale), current: revenueIn(cur, f), baseline: revenueIn(base, f) }
  })
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <div data-testid="pc-bars">
        <ChartContainer config={config} aria-label={__previewLocale === "en" ? "Comparison of sales by plan (lined bars)" : "プラン別の売上の比較（並べた棒）"} className="aspect-auto h-64 w-full">
          <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid {...chartStyles.grid} />
            <XAxis dataKey="label" {...chartStyles.axis} />
            <YAxis {...chartStyles.axis} width={64} tickFormatter={__previewLocale === "en" ? (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "JPY", notation: "compact", maximumFractionDigits: 1 }).format(value) : manYen} domain={[0, "auto"]} />
            <ChartTooltip content={<ChartTooltipContent valueFormatter={(v) => fmt(v, localizedMetricFormat(yenFormat, __previewLocale))} />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="baseline" fill="var(--color-baseline)" radius={chartStyles.barRadius} {...chartAnimation} />
            <Bar dataKey="current" fill="var(--color-current)" radius={chartStyles.barRadius} {...chartAnimation} />
          </BarChart>
        </ChartContainer>
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-ui font-medium">{__previewLocale === "en" ? "Difference between increase and decrease (positive and negative values)" : "増減の差（正と負の値）"}</p>
        <DiffBarChart items={rows.map((r) => ({ key: r.key, label: r.label, value: r.current !== null && r.baseline !== null ? r.current - r.baseline : null }))} format={yenFormat} title={__previewLocale === "en" ? "Change in sales by plan" : "プラン別の売上の増減"} testId="pc-diff" />
      </div>
      <ComparisonTable
        testId="pc-table"
        caption={__previewLocale === "en" ? "Comparison of sales by plan" : "プラン別の売上の比較"}
        currentLabel={__previewLocale === "en" ? "This month (11/1–11/25)" : "今月（11/1〜11/25）"}
        baselineLabel={__previewLocale === "en" ? "Previous month (10/1–10/25)" : "前月（10/1〜10/25）"}
        notation="compact"
        rows={rows.map((r) => ({ key: r.key, label: r.label, current: r.current, baseline: r.baseline, format: yenFormat, direction: "increase" }))}
      />
    </div>
  )
}

function ForecastDemo() {
  const __previewLocale = usePreviewLocale()
  const [forecast, setForecast] = useState(true)
  const t = mrrTrend({ filters: defaultAnalysisFilters, withForecast: forecast })
  return (
    <DemoFrame testId="pc-forecast">
      <div className="flex flex-col gap-4">
        <DemoControls legend={__previewLocale === "en" ? "Forecast data" : "予測のデータ"}>
          <Radio name="pc-forecast" checked={forecast} onChange={() => setForecast(true)}>{__previewLocale === "en" ? "Yes (calculated by product)" : "ある（製品が算出）"}</Radio>
          <Radio name="pc-forecast" checked={!forecast} onChange={() => setForecast(false)}>{__previewLocale === "en" ? "No" : "ない"}</Radio>
        </DemoControls>
        <MrrTrendChart rows={t.rows} forecastBasis={t.forecastBasis} height="h-72" />
        {forecast && (
          <p className="text-caption text-muted-foreground">
            {__previewLocale === "en" ? `Forecast basis: ${ANALYSIS_TODAY.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}. This fictional example adds the average month-end MRR increase from the previous six months. The range widens by ±1.5% each month.` : `予測の基準日：${formatDate(ANALYSIS_TODAY)}。算出の方法：直近 6 か月の月末の MRR の増加の平均を加える（架空の例）。範囲は月ごとに ±1.5% ずつ広げた値。`}
          </p>
        )}
      </div>
    </DemoFrame>
  )
}

// 比較の見本の数値も、同じ記録から求める
const mtd = revenueIn({ from: makeDate(2026, 11, 1)!, to: ANALYSIS_TODAY }, defaultAnalysisFilters)!
const prevFull = revenueIn({ from: makeDate(2026, 10, 1)!, to: makeDate(2026, 10, 31)! }, defaultAnalysisFilters)!
const prevSame = revenueIn({ from: makeDate(2026, 10, 1)!, to: makeDate(2026, 10, 25)! }, defaultAnalysisFilters)!
const signedPct = (a: number, b: number) => describeComparison(compareValues({ current: ready(a), baseline: ready(b) }), { show: "rate" }).text

export function PeriodComparisonPage() {
  const __previewLocale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / Data Analysis"
        name="Period Comparison"
        lead={__previewLocale === "en" ? "Compare and show what has changed over a fair period of time. Intermediate periods are compared with periods of the same progression, and if comparisons cannot be made, reasons are given. Distinguish between real number differences, percentage increases and decreases, and percentage point differences." : "何が変化したかを、公平な期間どうしで比べて示す。途中の期間は同じ経過の期間と比べ、比較できない場合は理由を示す。実数差、増減率、パーセントポイント差を区別する。"}
      />

      <Section title={__previewLocale === "en" ? "How to decide the comparison period" : "比較期間の決め方"} lead={__previewLocale === "en" ? "The period in between (25 days of this month) is compared to the same 25 days of the previous month. If the comparison destination does not have the same day (the month before 3/30, the year before 2/29), indicate this by matching it to the end of the month. The whole month is compared even if the number of days is different." : "途中の期間（今月の 25 日間）は、前月の同じ 25 日間と比べる。比較先に同じ日がない場合（3/30 の前月、2/29 の前年）は月末に合わせ、そのことを示す。月の全体どうしは、日数が異なっても月の全体で比べる。"}>
        <RangeDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Method of comparison" : "比較の方式"} lead={__previewLocale === "en" ? "The product selects the comparison method that matches the index. The cumulative number of days in the middle of the period is the same number of elapsed days, the indicators at the same time are the same point in time, and the indicators that change depending on the day of the week are the same day of the week. If the comparison target is too short to follow the same path, it indicates that the comparison has been truncated and is not treated as a fair comparison." : "指標に合う比較の方式を製品が選ぶ。期間の途中の累積は同じ経過日数、時点の指標は同じ時点、曜日で変動する指標は同じ曜日。比較先が短く同じ経過を取れない場合は、切り詰めたことを示し、公平な比較として扱わない。"}>
        <BasisDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Aligning sections" : "区間の位置合わせ"} lead={__previewLocale === "en" ? "Distinguish between correlating intervals and comparing them numerically. The lengths of the sections are different, one is missing, and sections in the middle are not compared." : "区間を対応付けることと、数値として比べてよいことを区別する。区間の長さが異なる、片方がない、途中の区間は比べない。"}>
        <AlignDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Whether comparison values can be calculated" : "比較値の算出の可否"} lead={__previewLocale === "en" ? "If the reference value is 0, the increase/decrease rate cannot be calculated. If the reference value is negative, it indicates a real difference. Do not display NaN or Infinity. Differences between percentages are expressed in pt." : "基準値が 0 の場合は増減率を算出できない。基準値がマイナスの場合は実数差を示す。NaN や Infinity を表示しない。割合どうしの差は pt で示す。"}>
        <CasesDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "comparison graph" : "比較のグラフ"} lead={__previewLocale === "en" ? "Current performance is a solid line in the main color, past performance is a neutral dashed line. Don't differentiate between series by color alone; use legends and line types together. Bar graphs start at 0." : "現在の実績は主要な色の実線、過去の実績は Neutral の破線。色だけで系列を区別せず、凡例と線の種類を併用する。棒グラフは 0 から始める。"}>
        <div className="flex flex-col gap-12">
          <OverlayChart />
          <PlanComparison />
        </div>
      </Section>

      <Section title={__previewLocale === "en" ? "Confirmed results, progress, and forecasts" : "確定した実績、途中経過、予測"} lead={__previewLocale === "en" ? "Confirmed results are shown as solid lines, interim progress is shown as dotted lines and white dots, and predictions are shown as broken lines and ranges in different colors. If there is no prediction data, do not supplement the future. It is the responsibility of the product to calculate the forecast." : "確定した実績は実線、途中経過は点線と白抜きの点、予測は別の色の破線と範囲で示す。予測のデータがない場合は、未来を補完しない。予測の算出は製品の責務。"}>
        <ForecastDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Criteria for decision-making" : "判断基準"}>
        <Rules
          rows={[
            [(__previewLocale === "en" ? "Comparison" : "比較の対象"), (__previewLocale === "en" ? "No comparison of the day before, last week, last month, previous quarter, previous year hronization, the same length period before, target, budget, period. Show only what you need for analysis purposes" : "前日・前週、前月・前四半期、前年同期、直前の同じ長さの期間、目標・予算、期間の指定、比較なし。分析の目的に必要なものだけを示す")],
            [(__previewLocale === "en" ? "cumulative during the period" : "期間の途中の累積"), (__previewLocale === "en" ? "Sales and new contracts are compared to the same period of the past. Do not evaluate the results in the middle of the month as worse as the whole of the previous month" : "売上や新規の契約などは、過去の同じ経過の期間と比べる。月の途中の実績を前月の全体と比べて、悪化と評価しない")],
            [(__previewLocale === "en" ? "Current Indicators" : "時点の指標"), (__previewLocale === "en" ? "MRR, the number of contract companies, etc., indicates at the point of comparison (as of October 25)" : "MRR、契約企業数などは、比較の基準の時点（10/25時点）を示す")],
            [(__previewLocale === "en" ? "Rate and Average" : "割合と平均"), (__previewLocale === "en" ? "Learn how to group, group, and aggregate. Unify the inner value of the proportion to 0-1 (not mixed with 0-100 with API)" : "母集団、分母、集計の方法をそろえる。割合の内部の値は 0〜1 に統一する（API で 0〜100 と混在させない）")],
            [(__previewLocale === "en" ? "Display" : "表示"), (__previewLocale === "en" ? "Show one primary value. Show both the absolute difference and change rate only when both help the decision. Calculate from unrounded values." : "主に示す値を 1 つにする。実数差と増減率の両方を示すのは、判断に役立つ場合だけ。計算は丸める前の値で行う")],
            [(__previewLocale === "en" ? "Graph Axes" : "グラフの軸"), (__previewLocale === "en" ? "When comparing graphs, the range and unit of the axis can be pulled. To make sure the original date is checked in the table with Tooltip" : "比べるグラフを並べる場合は、軸の範囲と単位をそろえる。重ねる場合は、元の日付を Tooltip と表で確かめられるようにする")],
            [(__previewLocale === "en" ? "Comparison with goals" : "目標との比較"), (__previewLocale === "en" ? "Distinguish comparison with past results from progress toward a target. Show both only when needed. Treat a lower-is-better metric as an upper limit." : "過去の実績との比較と、目標の達成率を区別する。両方が必要な場合だけ並べる。小さい方が望ましい指標は上限として示す")],
            ["Waterfall Chart", (__previewLocale === "en" ? "Effective when stacking breakdowns (new, increase, decrease, cancellation) from the end of period. Not a general-purpose component, at this stage, the graph of the increase and decrease of the breakdown and the table of the actual values (the breakdown of the increase and decrease of MRR on the verification screen). When the product is made, the starting point of the pole is returned to the end point of the previous pole, the total pole is distinguished, and the table of the number is combined" : "期首から期末への増減の内訳（新規、増額、減額、解約）を順に積み上げる場合に有効。汎用の部品にはせず、この段階では内訳の増減差のグラフと数値の表で示す（検証画面の「MRR の増減の内訳」）。製品が作る場合は、棒の始点を前の棒の終点にそろえ、合計の棒を区別し、数値の表を併記する")],
            [(__previewLocale === "en" ? "Operation position" : "操作の位置"), (__previewLocale === "en" ? "The whole page comparison is close to the period. The comparison of tables and graphs is the right of the heading. Leave the comparison target and change operation even on mobile" : "ページ全体の比較は期間の近く。表やグラフだけの比較は、その見出しの右。モバイルでも比較の対象と変更の操作を残す")],
          ]}
        />
      </Section>

      <Section title={__previewLocale === "en" ? "Accessibility" : "アクセシビリティ"}>
        <Bullets
          items={[
            (__previewLocale === "en" ? "The comparison value reads the orientation and evaluation in sentences like \"+7.0% (increase, improvement)\"." : "比較値は「+7.0%（増加、改善）」のように、向きと評価を文で読み上げる。"),
            (__previewLocale === "en" ? "The comparison chart distinguishes the series by the character of the legend and the type of line, and the table of numbers is combined." : "比較のグラフは、凡例の文字と線の種類で系列を区別し、数値の表を併記する。"),
            (__previewLocale === "en" ? "If it is not possible to compare, it is not a symbol, but a reason statement (\"No comparison data\" \"I can not compare\" ( In the previous year, the definition of cancellation is different)" : "比較できない場合は、記号ではなく理由の文（「比較データなし」「比較できません（前年は解約の定義が異なる）」）で示す。"),
          ]}
        />
        <div className="mt-6">
          <AppLink href="#/analysis-app?page=business">{__previewLocale === "en" ? "Check on the verification screen (business status)" : "検証画面（事業の状況）で確かめる"}</AppLink>
        </div>
      </Section>

      <Section title={__previewLocale === "en" ? "Use/Avoid" : "使う・避ける"}>
        <Compare
          bad={
            <Mock label={__previewLocale === "en" ? "Example of displaying sales in the middle of a month as worse compared to the whole of the previous month" : "月の途中の売上を前月の全体と比べて、悪化と表示した例"}>
              <span className="text-caption text-muted-foreground">{__previewLocale === "en" ? "This month's sales (25 days)" : "今月の売上（25日間）"}</span>
              <span className="text-heading">{fmt(mtd, localizedMetricFormat(yenFormat, __previewLocale))}</span>
              <span className="text-caption text-destructive">
                ↘ {signedPct(mtd, prevFull)}{__previewLocale === "en" ? "(previous month " : "（前月 "}{fmt(prevFull, localizedMetricFormat(yenFormat, __previewLocale))}{__previewLocale === "en" ? ")" : "）"}
              </span>
            </Mock>
          }
          badNote={__previewLocale === "en" ? "Because the number of days that have passed is different, it appears that sales have decreased." : "経過した日数が違うため、売上が減ったように見える。"}
          good={
            <Mock label={__previewLocale === "en" ? "Example of sales during the middle of the month compared to the same 25 days of the previous month" : "月の途中の売上を前月の同じ 25 日間と比べた例"}>
              <span className="text-caption text-muted-foreground">{__previewLocale === "en" ? "This month's sales (25 days)" : "今月の売上（25日間）"}</span>
              <span className="text-heading">{fmt(mtd, localizedMetricFormat(yenFormat, __previewLocale))}</span>
              <span className="text-caption text-success">
                ↗ {signedPct(mtd, prevSame)}{__previewLocale === "en" ? "(same 25 days in the previous month: " : "（前月の同じ 25 日間 "}{fmt(prevSame, localizedMetricFormat(yenFormat, __previewLocale))}{__previewLocale === "en" ? ")" : "）"}
              </span>
            </Mock>
          }
          goodNote={__previewLocale === "en" ? "Compare over the same period of time and indicate the subject of comparison with letters." : "同じ経過の期間で比べ、比較の対象を文字で示す。"}
        />
      </Section>
    </article>
  )
}
