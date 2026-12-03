import { useEffect, useId, useState, type ReactNode } from "react"
import { BarChart3, CircleAlert } from "lucide-react"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Label,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  Scatter,
  ScatterChart,
  XAxis,
  YAxis,
  ZAxis,
  type XAxisTickContentProps,
} from "recharts"

import {
  ChartContainer,
  ChartDataTable,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  chartAnimation,
  chartStyles,
  getCompositionError,
  type ChartConfig,
  type ChartDataColumn,
} from "@/components/ui/chart"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { cn } from "@/lib/utils"

import { customers } from "../../data/data-display/customers"
import {
  contractChangeByRegion,
  contractsByPlan,
  monthlyRevenue,
  newContractsByRegion,
  statusByQuarter,
  usersByPlan,
} from "../../data/data-display/metrics"
import { usePreviewLocale } from "../../preview-locale"

// グラフの例。グラフの種類ごとに Recharts の部品を組み立てる。Chart の Variant は使わない。
// 各グラフは、目的がわかる見出し、単位・期間・対象の説明、同じ数値の表を持つ。

// 狭い画面では、項目名の長い棒グラフを横向きにし、項目名を縦軸に並べる（文字を重ねない、省かない）。
function useNarrow() {
  const query = "(max-width: 39.99rem)"
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setNarrow(mq.matches)
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])
  return narrow
}

const man = (v: number) => `${v.toLocaleString("ja-JP")}万円`
const ken = (v: number) => `${v.toLocaleString("ja-JP")}件`
const nin = (v: number) => `${v.toLocaleString("ja-JP")}人`
const enYen = new Intl.NumberFormat("en-US", { style: "currency", currency: "JPY", maximumFractionDigits: 0 })
const enRegion: Record<string, string> = {
  "北海道": "Hokkaido", "東北": "Tohoku", "関東": "Kanto", "中部": "Chubu",
  "近畿": "Kinki", "中国": "Chugoku", "四国": "Shikoku", "九州・沖縄": "Kyushu and Okinawa",
}

// グラフの見出し、説明、本体、数値の表をまとめる。表は <details> で開閉し、Tooltip を使えない人も数値を確認できる。
export function ChartFigure<T extends Record<string, unknown>>({
  title,
  description,
  children,
  data,
  columns,
  testId,
  className,
  headingLevel = 3,
}: {
  title: string
  description: ReactNode
  children: (ids: { titleId: string; descId: string }) => ReactNode
  data?: readonly T[]
  columns?: readonly ChartDataColumn<T>[]
  testId?: string
  className?: string
  headingLevel?: 3 | 4
}) {
  const __previewLocale = usePreviewLocale()
  const id = useId()
  const titleId = `${id}-title`
  const descId = `${id}-desc`
  const H = headingLevel === 3 ? "h3" : "h4"
  return (
    <div data-testid={testId} className={cn("min-w-0", className)}>
      <H id={titleId} className="text-heading">
        {title}
      </H>
      <p id={descId} className="mt-1 text-ui text-muted-foreground">
        {description}
      </p>
      <div className="mt-6">{children({ titleId, descId })}</div>
      {data && columns && (
        <details className="group mt-4">
          <summary className="inline-flex min-h-10 cursor-pointer items-center rounded-sm text-ui font-medium underline-offset-4 outline-none hover:underline focus-visible:focus-ring pointer-coarse:min-h-12">{__previewLocale === "en" ? "View figures in a table" : "数値を表で見る"}</summary>
          <div className="mt-2">
            <ChartDataTable data={data} columns={columns} caption={title} />
          </div>
        </details>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Line
const revenueConfig = {
  actual: { label: "実績", color: "var(--chart-1)", indicator: "line" },
  forecast: { label: "予測", color: "var(--chart-1)", indicator: "dashed" },
} satisfies ChartConfig

export function RevenueLineChart({ testId = "chart-line", headingLevel }: { testId?: string; headingLevel?: 3 | 4 }) {
  const __previewLocale = usePreviewLocale()
  const en = __previewLocale === "en"
  const displayedRevenue = en ? monthlyRevenue.map((row) => {
    const [year, month] = row.month.split("/").map(Number)
    return { ...row, month: new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit" }).format(new Date(year, month - 1, 1)) }
  }) : monthlyRevenue
  const config = en ? {
    actual: { ...revenueConfig.actual, label: "Actual" },
    forecast: { ...revenueConfig.forecast, label: "Forecast" },
  } : revenueConfig
  return (
    <ChartFigure
      testId={testId}
      headingLevel={headingLevel}
      title={__previewLocale === "en" ? "Monthly sales" : "月次売上"}
      description={__previewLocale === "en" ? "Unit: 10,000 yen. Actual results from December 2025 to November 2026 and forecasts up to February 2027 (dashed line). The line is interrupted because data for June 2026 could not be aggregated." : "単位：万円。2025 年 12 月〜2026 年 11 月の実績と、2027 年 2 月までの予測（破線）。2026 年 6 月は集計できなかったため線を途切れさせている。"}
      data={displayedRevenue}
      columns={[
        { key: "month", label: en ? "Month" : "月" },
        { key: "actual", label: en ? "Actual (10,000 JPY)" : "実績（万円）", numeric: true },
        { key: "forecast", label: en ? "Forecast (10,000 JPY)" : "予測（万円）", numeric: true, format: (v, row) => (row.actual !== null ? "—" : (v as number).toLocaleString(en ? "en-US" : "ja-JP")) },
      ]}
    >
      {({ titleId, descId }) => (
        <ChartContainer config={config} aria-labelledby={titleId} aria-describedby={descId} className="aspect-auto h-64 w-full">
          <LineChart data={displayedRevenue} margin={{ left: 8, right: 8 }}>
            <CartesianGrid {...chartStyles.grid} />
            <XAxis dataKey="month" {...chartStyles.axis} interval="preserveStartEnd" minTickGap={16} />
            <YAxis {...chartStyles.axis} width={56} tickFormatter={(v: number) => v.toLocaleString(en ? "en-US" : "ja-JP")} domain={[1600, 2800]} />
            <ChartTooltip content={<ChartTooltipContent valueFormatter={en ? (v) => enYen.format(Number(v) * 10_000) : man} />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Line dataKey="actual" type="linear" stroke="var(--color-actual)" connectNulls={false} {...chartStyles.line} {...chartAnimation} />
            <Line dataKey="forecast" type="linear" stroke="var(--color-forecast)" {...chartStyles.forecastLine} {...chartAnimation} />
          </LineChart>
        </ChartContainer>
      )}
    </ChartFigure>
  )
}

const usersConfig = {
  basic: { label: "ベーシック", color: "var(--chart-1)", indicator: "line" },
  standard: { label: "スタンダード", color: "var(--chart-2)", indicator: "dashed" },
  enterprise: { label: "エンタープライズ", color: "var(--chart-3)", indicator: "line" },
} satisfies ChartConfig

export function UsersLineChart() {
  const __previewLocale = usePreviewLocale()
  const en = __previewLocale === "en"
  const config = en ? { basic: { ...usersConfig.basic, label: "Basic" }, standard: { ...usersConfig.standard, label: "Standard" }, enterprise: { ...usersConfig.enterprise, label: "Enterprise" } } : usersConfig
  return (
    <ChartFigure
      testId="chart-line-multi"
      title={__previewLocale === "en" ? "Number of users by plan" : "プラン別の利用者数"}
      description={__previewLocale === "en" ? "Unit: people. As of the end of each month from June to November 2026. In addition to color, series are distinguished by line type and legend." : "単位：人。2026 年 6 月〜11 月の月末時点。系列は色に加えて線の種類と凡例で区別する。"}
      data={usersByPlan}
      columns={[
        { key: "month", label: en ? "Month" : "月" },
        { key: "basic", label: en ? "Basic (users)" : "ベーシック（人）", numeric: true },
        { key: "standard", label: en ? "Standard (users)" : "スタンダード（人）", numeric: true },
        { key: "enterprise", label: en ? "Enterprise (users)" : "エンタープライズ（人）", numeric: true },
      ]}
    >
      {({ titleId, descId }) => (
        <ChartContainer config={config} aria-labelledby={titleId} aria-describedby={descId} className="aspect-auto h-64 w-full">
          <LineChart data={usersByPlan} margin={{ left: 8, right: 8 }}>
            <CartesianGrid {...chartStyles.grid} />
            <XAxis dataKey="month" {...chartStyles.axis} tickFormatter={en ? (value: string) => value.replace("月", "") : undefined} />
            <YAxis {...chartStyles.axis} width={56} tickFormatter={(v: number) => v.toLocaleString(en ? "en-US" : "ja-JP")} />
            <ChartTooltip content={<ChartTooltipContent valueFormatter={en ? (v) => `${Number(v).toLocaleString("en-US")} users` : nin} />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Line dataKey="basic" stroke="var(--color-basic)" {...chartStyles.line} {...chartAnimation} />
            <Line dataKey="standard" stroke="var(--color-standard)" {...chartStyles.line} strokeDasharray="6 4" {...chartAnimation} />
            <Line dataKey="enterprise" stroke="var(--color-enterprise)" {...chartStyles.line} dot={{ r: 3 }} {...chartAnimation} />
          </LineChart>
        </ChartContainer>
      )}
    </ChartFigure>
  )
}

// ---------------------------------------------------------------- Bar
const regionConfig = { count: { label: "新規契約", color: "var(--chart-1)" } } satisfies ChartConfig

export function RegionBarChart({
  highlight,
  testId = "chart-bar",
  headingLevel,
}: {
  /** 強調する地域。指定すると、それ以外をニュートラルの色にする */
  highlight?: string
  testId?: string
  headingLevel?: 3 | 4
}) {
  const __previewLocale = usePreviewLocale()
  const en = __previewLocale === "en"
  const narrow = useNarrow()
  const displayRows = en ? newContractsByRegion.map((row) => ({ ...row, regionKey: row.region, region: enRegion[row.region] ?? row.region })) : newContractsByRegion
  const displayHighlight = highlight ? en ? enRegion[highlight] ?? highlight : highlight : undefined
  return (
    <ChartFigure
      testId={testId}
      headingLevel={headingLevel}
      title={highlight ? en ? `New contracts by region (highlighting ${displayHighlight})` : `地域別の新規契約数（${highlight}を強調）` : en ? "New contracts by region" : "地域別の新規契約数"}
      description={
        highlight
          ? en ? `Unit: contracts. October 2026. Only ${displayHighlight} uses the brand color; other regions use a neutral color.` : `単位：件。2026 年 10 月。比べたい${highlight}だけをブランドの色にし、ほかはニュートラルの色にする。`
          : en ? "Unit: contracts. October 2026. Use one color for a single series and start the value axis at zero." : "単位：件。2026 年 10 月。単一の系列は 1 色で表す。数値の軸は 0 から始める。"
      }
      data={displayRows}
      columns={[
        { key: "region", label: en ? "Region" : "地域" },
        { key: "count", label: en ? "New contracts" : "新規契約（件）", numeric: true },
      ]}
    >
      {({ titleId, descId }) => (
        <ChartContainer
          config={en ? { count: { ...regionConfig.count, label: "New contracts" } } : regionConfig}
          aria-labelledby={titleId}
          aria-describedby={descId}
          className={narrow ? "aspect-auto h-80 w-full" : "aspect-auto h-64 w-full"}
        >
          <BarChart data={displayRows} layout={narrow ? "vertical" : "horizontal"} margin={{ left: 8, right: 8 }}>
            <CartesianGrid {...(narrow ? { horizontal: false } : chartStyles.grid)} />
            {narrow ? (
              <>
                <XAxis type="number" {...chartStyles.axis} domain={[0, "auto"]} allowDecimals={false} />
                <YAxis type="category" dataKey="region" {...chartStyles.axis} width={72} interval={0} />
              </>
            ) : (
              <>
                <XAxis dataKey="region" {...chartStyles.axis} interval={0} />
                <YAxis {...chartStyles.axis} width={40} domain={[0, "auto"]} allowDecimals={false} />
              </>
            )}
            <ChartTooltip cursor={false} content={<ChartTooltipContent valueFormatter={en ? (v) => `${Number(v).toLocaleString("en-US")} contracts` : ken} hideIndicator={!!highlight} />} />
            <Bar
              dataKey="count"
              fill="var(--color-count)"
              radius={narrow ? [0, chartStyles.barRadius, chartStyles.barRadius, 0] : [chartStyles.barRadius, chartStyles.barRadius, 0, 0]}
              {...chartAnimation}
            >
              {highlight &&
                newContractsByRegion.map((d) => (
                  <Cell key={d.region} fill={d.region === highlight ? "var(--primary)" : "var(--border-strong)"} />
                ))}
            </Bar>
          </BarChart>
        </ChartContainer>
      )}
    </ChartFigure>
  )
}

const changeConfig = { change: { label: "前年同月比", color: "var(--chart-1)" } } satisfies ChartConfig

export function ChangeBarChart() {
  const __previewLocale = usePreviewLocale()
  const en = __previewLocale === "en"
  const data = en ? contractChangeByRegion.map((row) => ({ ...row, region: ({ 北海道: "Hokkaido", 東北: "Tohoku", 関東: "Kanto", 中部: "Chubu", 近畿: "Kinki", 中国: "Chugoku", 四国: "Shikoku", 九州: "Kyushu", 沖縄: "Okinawa" } as Record<string, string>)[row.region] ?? row.region })) : contractChangeByRegion
  const narrow = useNarrow()
  return (
    <ChartFigure
      testId="chart-bar-negative"
      title={__previewLocale === "en" ? "Changes in the number of new contracts by region" : "地域別の新規契約数の増減"}
      description={__previewLocale === "en" ? "Unit: number of contracts. Difference between October 2026 and the same month of the previous year. Negative values extend below the 0 line. The direction of the increase or decrease is indicated by position, and the color does not change." : "単位：件。2026 年 10 月と前年同月の差。負の値は 0 の線より下に伸ばす。増減の向きは位置で示し、色を変えない。"}
      data={data}
      columns={[
        { key: "region", label: en ? "Region" : "地域" },
        { key: "change", label: en ? "Change (contracts)" : "増減（件）", numeric: true, format: (v) => ((v as number) > 0 ? `+${v}` : (v as number) < 0 ? `−${Math.abs(v as number)}` : "0") },
      ]}
    >
      {({ titleId, descId }) => (
        <ChartContainer
          config={en ? { change: { ...changeConfig.change, label: "Year-over-year change" } } : changeConfig}
          aria-labelledby={titleId}
          aria-describedby={descId}
          className={narrow ? "aspect-auto h-80 w-full" : "aspect-auto h-64 w-full"}
        >
          <BarChart data={data} layout={narrow ? "vertical" : "horizontal"} margin={{ left: 8, right: 8 }}>
            <CartesianGrid {...(narrow ? { horizontal: false } : chartStyles.grid)} />
            {narrow ? (
              <>
                <XAxis type="number" {...chartStyles.axis} domain={[-10, 25]} ticks={[-10, 0, 10, 20]} />
                <YAxis type="category" dataKey="region" {...chartStyles.axis} width={72} interval={0} />
                <ReferenceLine x={0} stroke="var(--border-strong)" />
              </>
            ) : (
              <>
                <XAxis dataKey="region" {...chartStyles.axis} interval={0} />
                <YAxis {...chartStyles.axis} width={40} domain={[-10, 25]} ticks={[-10, 0, 10, 20]} />
                <ReferenceLine y={0} stroke="var(--border-strong)" />
              </>
            )}
            <ChartTooltip cursor={false} content={<ChartTooltipContent valueFormatter={(v) => en ? `${v > 0 ? "+" : ""}${v} contracts` : (v > 0 ? `+${v}件` : `${v}件`)} />} />
            <Bar dataKey="change" fill="var(--color-change)" radius={chartStyles.barRadius} {...chartAnimation} />
          </BarChart>
        </ChartContainer>
      )}
    </ChartFigure>
  )
}

// ---------------------------------------------------------------- Area
const areaConfig = { total: { label: "利用者数", color: "var(--chart-1)" } } satisfies ChartConfig
const totalUsers = usersByPlan.map((d) => ({ month: d.month, total: d.basic + d.standard + d.enterprise }))

export function UsersAreaChart() {
  const __previewLocale = usePreviewLocale()
  const en = __previewLocale === "en"
  return (
    <ChartFigure
      testId="chart-area"
      title={__previewLocale === "en" ? "Total number of users" : "利用者数の合計"}
      description={__previewLocale === "en" ? "Unit: people. As of the end of each month from June to November 2026. Show the change in quantity on the graph. The axis for the numericactual values on the chart starts from 0." : "単位：人。2026 年 6 月〜11 月の月末時点。量の推移を面で示す。面の数値の軸は 0 から始める。"}
      data={totalUsers}
      columns={[
        { key: "month", label: en ? "Month" : "月" },
        { key: "total", label: en ? "Users" : "利用者数（人）", numeric: true },
      ]}
    >
      {({ titleId, descId }) => (
        <ChartContainer config={en ? { total: { ...areaConfig.total, label: "Users" } } : areaConfig} aria-labelledby={titleId} aria-describedby={descId} className="aspect-auto h-64 w-full">
          <AreaChart data={totalUsers} margin={{ left: 8, right: 8 }}>
            <CartesianGrid {...chartStyles.grid} />
            <XAxis dataKey="month" {...chartStyles.axis} tickFormatter={en ? (value: string) => value.replace("月", "") : undefined} />
            <YAxis {...chartStyles.axis} width={56} domain={[0, "auto"]} tickFormatter={(v: number) => v.toLocaleString(en ? "en-US" : "ja-JP")} />
            <ChartTooltip content={<ChartTooltipContent valueFormatter={en ? (v) => `${Number(v).toLocaleString("en-US")} users` : nin} indicator="line" />} />
            {/* グラデーションは使わず、同じ色の透明度だけで面を示す。 */}
            <Area dataKey="total" type="linear" stroke="var(--color-total)" fill="var(--color-total)" fillOpacity={0.16} {...chartStyles.line} {...chartAnimation} />
          </AreaChart>
        </ChartContainer>
      )}
    </ChartFigure>
  )
}

// ---------------------------------------------------------------- Donut
const planConfig = {
  basic: { label: "ベーシック", color: "var(--chart-1)" },
  standard: { label: "スタンダード", color: "var(--chart-2)" },
  enterprise: { label: "エンタープライズ", color: "var(--chart-3)" },
} satisfies ChartConfig
const planTotal = contractsByPlan.reduce((s, d) => s + d.count, 0)
const planData = contractsByPlan.map((d) => ({ ...d, fill: `var(--color-${d.plan})`, share: Math.round((d.count / planTotal) * 1000) / 10 }))

export function PlanDonutChart({ headingLevel }: { headingLevel?: 3 | 4 }) {
  const __previewLocale = usePreviewLocale()
  const en = __previewLocale === "en"
  const data = en ? planData.map((row) => ({ ...row, label: ({ basic: "Basic", standard: "Standard", enterprise: "Enterprise" } as Record<string, string>)[row.plan] ?? row.label })) : planData
  const config = en ? { basic: { ...planConfig.basic, label: "Basic" }, standard: { ...planConfig.standard, label: "Standard" }, enterprise: { ...planConfig.enterprise, label: "Enterprise" } } : planConfig
  return (
    <ChartFigure
      testId="chart-donut"
      headingLevel={headingLevel}
      title={__previewLocale === "en" ? "Composition ratio of the number of contracts by plan" : "プラン別の契約数の構成比"}
      description={en ? `Share of ${planTotal} contracts at the end of November 2026. The legend shows counts and percentages.` : `2026 年 11 月末の全契約 ${planTotal}件に対する割合。凡例に件数と割合を示す。`}
      data={data}
      columns={[
        { key: "label", label: en ? "Plan" : "プラン" },
        { key: "count", label: en ? "Contracts" : "契約数（件）", numeric: true },
        { key: "share", label: en ? "Share (%)" : "割合（%）", numeric: true, format: (v) => `${(v as number).toFixed(1)}%` },
      ]}
    >
      {({ titleId, descId }) => (
        <div className="flex flex-col items-center gap-6 sm:flex-row">
          <ChartContainer config={config} aria-labelledby={titleId} aria-describedby={descId} className="aspect-square w-full max-w-56">
            <PieChart>
              <ChartTooltip content={<ChartTooltipContent nameKey={en ? "label" : "plan"} valueFormatter={en ? (value) => `${Number(value).toLocaleString("en-US")} contracts` : ken} />} />
              <Pie data={data} dataKey="count" nameKey={en ? "label" : "plan"} innerRadius="62%" outerRadius="100%" strokeWidth={2} {...chartAnimation}>
                <Label
                  content={({ viewBox }) => {
                    const vb = viewBox as { cx?: number; cy?: number }
                    if (vb?.cx == null || vb.cy == null) return null
                    return (
                      <text x={vb.cx} y={vb.cy} textAnchor="middle" dominantBaseline="middle">
                        <tspan x={vb.cx} y={vb.cy - 8} className="fill-foreground text-heading font-semibold tabular-nums">
                          {planTotal}
                        </tspan>
                        <tspan x={vb.cx} y={vb.cy + 14} className="fill-muted-foreground text-caption">
                          {en ? "contracts" : "件"}
                        </tspan>
                      </text>
                    )
                  }}
                />
              </Pie>
            </PieChart>
          </ChartContainer>
          <ul className="grid w-full max-w-64 gap-3 text-ui" aria-label={__previewLocale === "en" ? "Legend" : "凡例"}>
            {data.map((d) => (
              <li key={d.plan} className="flex items-center gap-2">
                <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[2px]" style={{ background: `var(--chart-${d.plan === "basic" ? 1 : d.plan === "standard" ? 2 : 3})` }} />
                <span className="flex-1">{d.label}</span>
                <span className="tabular-nums">{en ? `${d.count} contracts` : `${d.count}件`}</span>
                <span className="w-14 text-right text-muted-foreground tabular-nums">{d.share.toFixed(1)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ChartFigure>
  )
}

// ---------------------------------------------------------------- Stacked Bar
const stackConfig = {
  active: { label: "契約中", color: "var(--chart-1)" },
  trial: { label: "試用中", color: "var(--chart-2)" },
  paused: { label: "休止中", color: "var(--chart-3)" },
} satisfies ChartConfig

export function StatusStackedBarChart() {
  const __previewLocale = usePreviewLocale()
  const en = __previewLocale === "en"
  const config = en ? { active: { ...stackConfig.active, label: "Active" }, trial: { ...stackConfig.trial, label: "Trial" }, paused: { ...stackConfig.paused, label: "Paused" } } : stackConfig
  return (
    <ChartFigure
      testId="chart-stacked"
      title={__previewLocale === "en" ? "Breakdown of contract status by quarter" : "四半期ごとの契約状況の内訳"}
      description={__previewLocale === "en" ? "Unit: number of contracts. As of the last day of the quarter. For Q4 2026, the figures are interim totals as of the end of November and are not final (indicated as \"interim\" on the axis label)." : "単位：件。四半期の末日時点。2026 年 4Q は 11 月末時点の途中集計で、確定値ではない（軸のラベルに「途中」と示す）。"}
      data={statusByQuarter}
      columns={[
        { key: "quarter", label: en ? "Quarter" : "四半期", format: (v, row) => `${v}${row.provisional ? (en ? " (interim)" : "（途中集計）") : ""}` },
        { key: "active", label: en ? "Active contracts" : "契約中（件）", numeric: true },
        { key: "trial", label: en ? "Trial contracts" : "試用中（件）", numeric: true },
        { key: "paused", label: en ? "Paused contracts" : "休止中（件）", numeric: true },
      ]}
    >
      {({ titleId, descId }) => (
        <ChartContainer config={config} aria-labelledby={titleId} aria-describedby={descId} className="aspect-auto h-64 w-full">
          <BarChart data={statusByQuarter} margin={{ left: 8, right: 8 }}>
            <CartesianGrid {...chartStyles.grid} />
            <XAxis
              dataKey="quarter"
              {...chartStyles.axis}
              tickFormatter={(v: string) => (statusByQuarter.find((q) => q.quarter === v)?.provisional ? (en ? `${v} (interim)` : `${v}（途中）`) : v)}
            />
            <YAxis {...chartStyles.axis} width={40} domain={[0, "auto"]} />
            <ChartTooltip cursor={false} content={<ChartTooltipContent valueFormatter={en ? (value) => `${Number(value).toLocaleString("en-US")} contracts` : ken} />} />
            <ChartLegend content={<ChartLegendContent />} />
            {/* 系列の間に背景色の細い線を入れ、隣り合う色の境目を色だけに頼らずに示す。 */}
            {/* 途中集計の四半期は、すべての系列を淡くして確定値と区別する（軸のラベルにも「途中」と示す）。 */}
            {(["active", "trial", "paused"] as const).map((key, i, all) => (
              <Bar
                key={key}
                dataKey={key}
                stackId="s"
                fill={`var(--color-${key})`}
                stroke="var(--background)"
                strokeWidth={1}
                radius={i === all.length - 1 ? [chartStyles.barRadius, chartStyles.barRadius, 0, 0] : 0}
                {...chartAnimation}
              >
                {statusByQuarter.map((q) => (
                  <Cell key={q.quarter} fillOpacity={q.provisional ? 0.55 : 1} />
                ))}
              </Bar>
            ))}
          </BarChart>
        </ChartContainer>
      )}
    </ChartFigure>
  )
}

// ---------------------------------------------------------------- Scatter
const scatterConfig = { customer: { label: "顧客", color: "var(--chart-1)" } } satisfies ChartConfig
const scatterData = customers
  .filter((c) => c.status === "active" && c.monthlyFee)
  .slice(0, 120)
  .map((c) => ({ company: c.company, seats: c.seats, fee: Math.round((c.monthlyFee ?? 0) / 1000) / 10 }))

export function SeatsFeeScatterChart() {
  const __previewLocale = usePreviewLocale()
  const en = __previewLocale === "en"
  return (
    <ChartFigure
      testId="chart-scatter"
      title={__previewLocale === "en" ? "Relationship between the number of users and the monthly fee" : "利用者数と月額の関係"}
      description={__previewLocale === "en" ? "120 customers under contract. The horizontal axis represents the number of users (people), and the vertical axis represents the monthly fee (in ten thousand yen). Customers with an unset monthly fee are not included." : "契約中の顧客 120 社。横軸は利用者数（人）、縦軸は月額（万円）。月額が未設定の顧客は含めない。"}
      data={scatterData.slice(0, 20)}
      columns={[
        { key: "company", label: en ? "Company (first 20)" : "会社名（先頭 20 社）" },
        { key: "seats", label: en ? "Users" : "利用者数（人）", numeric: true },
        { key: "fee", label: en ? "Monthly fee (¥10,000)" : "月額（万円）", numeric: true },
      ]}
    >
      {({ titleId, descId }) => (
        <ChartContainer config={en ? { customer: { ...scatterConfig.customer, label: "Customer" } } : scatterConfig} aria-labelledby={titleId} aria-describedby={descId} className="aspect-auto h-72 w-full">
          <ScatterChart margin={{ left: 8, right: 8, bottom: 16 }}>
            <CartesianGrid {...chartStyles.grid} />
            <XAxis type="number" dataKey="seats" name={en ? "Users" : "利用者数"} unit={en ? " users" : "人"} {...chartStyles.axis} domain={[0, "auto"]}>
              <Label value={en ? "Users" : "利用者数（人）"} position="insideBottom" offset={-12} className="text-caption" />
            </XAxis>
            <YAxis type="number" dataKey="fee" name={en ? "Monthly fee" : "月額"} unit={en ? " ×¥10,000" : "万円"} {...chartStyles.axis} width={64} domain={[0, "auto"]} />
            <ZAxis range={[36, 36]} />
            <ChartTooltip
              cursor={{ strokeDasharray: "3 3" }}
              content={
                <ChartTooltipContent
                  hideIndicator
                  labelKey="company"
                  formatter={(value, name, item) => (
                    <div className="flex w-full justify-between gap-4">
                      <span className="text-muted-foreground">{name}</span>
                      <span className="font-medium text-foreground tabular-nums">
                        {Number(value).toLocaleString(en ? "en-US" : "ja-JP")}
                        {item.unit}
                      </span>
                    </div>
                  )}
                  labelFormatter={(_, payload) => (payload?.[0]?.payload as { company?: string })?.company}
                />
              }
            />
            <Scatter data={scatterData} fill="var(--color-customer)" fillOpacity={0.7} {...chartAnimation} />
          </ScatterChart>
        </ChartContainer>
      )}
    </ChartFigure>
  )
}

// ---------------------------------------------------------------- データの扱い
const visitsConfig = { visits: { label: "訪問件数", color: "var(--chart-1)" } } satisfies ChartConfig
// 0 は「訪問しなかった」、null は「記録がない（欠損）」。棒の長さではどちらも区別できないため、値のラベルで示す。
const visits: { region: string; visits: number | null }[] = [
  { region: "北海道", visits: 12 },
  { region: "東北", visits: 0 },
  { region: "関東", visits: 31 },
  { region: "中部", visits: null },
  { region: "近畿", visits: 18 },
]

export function ZeroAndMissingBarChart() {
  const __previewLocale = usePreviewLocale()
  const en = __previewLocale === "en"
  const data = en ? visits.map((item) => ({ ...item, region: ({ 北海道: "Hokkaido", 東北: "Tohoku", 関東: "Kanto", 中部: "Chubu", 近畿: "Kinki" } as Record<string, string>)[item.region] ?? item.region })) : visits
  return (
    <ChartFigure
      testId="chart-zero-missing"
      title={__previewLocale === "en" ? "Number of visits by region" : "地域別の訪問件数"}
      description={__previewLocale === "en" ? "Unit: number of visits. November 2026. Tohoku has 0 visits (no visits), and there are no records for Chubu (no data). Distinguish by showing the values on the horizontal axis." : "単位：件。2026 年 11 月。東北は 0 件（訪問なし）、中部は記録がない（データなし）。横軸に値を示して区別する。"}
      data={data}
      columns={[
        { key: "region", label: en ? "Region" : "地域" },
        { key: "visits", label: en ? "Visits" : "訪問件数（件）", numeric: true },
      ]}
    >
      {({ titleId, descId }) => (
        <ChartContainer config={en ? { visits: { ...visitsConfig.visits, label: "Visits" } } : visitsConfig} aria-labelledby={titleId} aria-describedby={descId} className="aspect-auto h-56 w-full">
          <BarChart data={data} margin={{ left: 8, right: 8, top: 8 }}>
            <CartesianGrid {...chartStyles.grid} />
            {/* 0 と欠損は、どちらも棒の長さが 0 になる。横軸の 2 行目に値を常に示し、「0件」と「データなし」を区別する。 */}
            <XAxis
              dataKey="region"
              {...chartStyles.axis}
              interval={0}
              height={52}
              tick={(props: XAxisTickContentProps) => {
                const x = Number(props.x)
                const y = Number(props.y)
                const payload = props.payload as { value: string }
                const v = data.find((d) => d.region === payload.value)?.visits
                const missing = v === null || v === undefined
                return (
                  <text x={x} y={y + 4} textAnchor="middle" className="text-caption" data-slot="chart-category" data-value={missing ? "missing" : String(v)}>
                    <tspan x={x} dy="0.71em" className="fill-muted-foreground">
                      {payload.value}
                    </tspan>
                    <tspan x={x} dy="1.5em" className={missing ? "fill-muted-foreground" : "fill-foreground"}>
                      {en ? (missing ? "No data" : `${v} visits`) : (missing ? "データなし" : `${v}件`)}
                    </tspan>
                  </text>
                )
              }}
            />
            <YAxis {...chartStyles.axis} width={40} domain={[0, "auto"]} allowDecimals={false} />
            <Bar dataKey="visits" fill="var(--color-visits)" radius={[chartStyles.barRadius, chartStyles.barRadius, 0, 0]} {...chartAnimation} />
          </BarChart>
        </ChartContainer>
      )}
    </ChartFigure>
  )
}

// データがない期間は、空のグラフ（軸だけ）を描かず、Empty で理由を示す。
export function EmptyChart() {
  const __previewLocale = usePreviewLocale()
  return (
    <div data-testid="chart-empty">
      <h3 className="text-heading">{__previewLocale === "en" ? "Number of cancellations last month" : "先月の解約数"}</h3>
      <p className="mt-1 text-ui text-muted-foreground">{__previewLocale === "en" ? "Unit: cases. October 2026." : "単位：件。2026 年 10 月。"}</p>
      <Empty status="empty" className="py-10">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BarChart3 />
          </EmptyMedia>
          <EmptyTitle>{__previewLocale === "en" ? "There were no cancellations during this period." : "この期間の解約はありません"}</EmptyTitle>
          <EmptyDescription>{__previewLocale === "en" ? "If there are any cancellations, the trend will be displayed here." : "解約があると、ここに推移を表示します。"}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  )
}

// 構成比に使えない値（負の値、欠損、合計 0）があるときは、Donut を描かずに理由を示す。
const invalidPlanData = [
  { plan: "basic", label: "ベーシック", count: 214 },
  { plan: "standard", label: "スタンダード", count: -12 },
  { plan: "enterprise", label: "エンタープライズ", count: 98 },
]
export function InvalidCompositionChart() {
  const __previewLocale = usePreviewLocale()
  const error = getCompositionError(invalidPlanData.map((d) => d.count))
  return (
    <div data-testid="chart-invalid-composition">
      <h3 className="text-heading">{__previewLocale === "en" ? "Increase or decrease in the number of subscriptions by plan" : "プラン別の契約数の増減"}</h3>
      <p className="mt-1 text-ui text-muted-foreground">{__previewLocale === "en" ? "Difference from the previous month. Since it includes negative values, it cannot be represented as a composition ratio (donut chart)." : "前月との差。負の値を含むため、構成比（Donut）では表せない。"}</p>
      {error && (
        <Empty status="error" className="py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CircleAlert />
            </EmptyMedia>
            <EmptyTitle>{__previewLocale === "en" ? "Unable to display the composition ratio" : "構成比を表示できません"}</EmptyTitle>
            <EmptyDescription>{__previewLocale === "en" ? "A negative value cannot be used for a composition ratio. Show the changes in a bar chart around a zero baseline." : `${error}。増減は棒グラフで、0 の線をはさんで表します。`}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  )
}
