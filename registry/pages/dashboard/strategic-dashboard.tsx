"use client"

import * as React from "react"
import { TriangleAlert } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DataTableAppliedFilters } from "@/components/ui/data-table"
import { AnalysisPeriodFilter, ComparisonSelect, GranularitySelect } from "@/patterns/analysis-controls"
import type { AnalysisPeriod, ComparisonMode, ComparisonRange, Granularity, PeriodContext, RelativePeriodId, ResolvedPeriod } from "@/patterns/analysis-period"
import { AnalysisRegion, AnalysisScopeNote, revealOrder } from "@/patterns/analysis-region"
import type { BrowseDataStatus } from "@/patterns/browse-data"
import { compareValues, formatDifference, type EvaluationDirection } from "@/patterns/comparison"
import type { Loadable } from "@/patterns/data-states"
import { DrillDownLink } from "@/patterns/drill-down"
import { RecheckReturn } from "@/patterns/list-detail"
import { ComparisonValue, Metric, MetricDefinition, MetricGroup, MetricTarget, type MetricStatus } from "@/patterns/metric"
import { formatMetricValue, type MetricFormat } from "@/patterns/metric-format"
import { PageColumns, PageLayout } from "@/patterns/page-layout"
import { PageHeader, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { SectionStack } from "@/patterns/section-layout"
import { TableScrollArea } from "@/patterns/table-scroll-area"

import {
  ChartDetails,
  DashboardBreakdownList,
  DashboardTrendChart,
  formatText,
  regionErrorOf,
  regionLabelsOf,
  type DashboardAction,
  type DashboardBreakdownItem,
  type DashboardLink,
  type DashboardRegionData,
  type DashboardTrendPoint,
} from "./dashboard-parts"

// Flow Design Pages / Strategic Dashboard（経営の判断のためのダッシュボード）
// 資料：docs/web/pages/strategic-dashboard.md
//
// 考える順：現在の状況（主要な指標と目標）→ 推移 → 増減の要因と内訳 → 確認が必要な事項 → 次の操作。
// - 主要な指標は 3〜5 個。中心の指標（primary）を大きく示し、ほかの指標は同じ大きさで並べる。
// - 過去との比較（ComparisonValue）と、目標に対する進み具合（MetricTarget）を、別の表示にする。時点の指標の目標に、
//   期間の経過を渡さない（月末の目標を、日数の経過に比例させて比べない）。累積の指標と期間の率の目標だけが、経過を示す。
// - 欠損を 0 にしない。比較が公平でない場合は、増減率を示さず理由を示す（incomparableReason）。
// - MRR の増減は、期首 + 新規 + 増額 − 減額 − 解約（+ 移入 − 移出）= 期末を示し、プランごとの行の合計が全体と一致することを示す。
// - 内訳の行を選ぶと、同じ画面のほかの領域（targets）を絞り込む（Cross-filtering）。主要な指標は全体の値のまま。
// - 確認が必要な事項は、製品が実際の判断の対象を渡した場合だけ示す（ない場合は領域を置かない）。
//
// この Page が持たないもの（製品の責務）：データの取得（API）、集計の規則、目標と判断の対象の決定、URL との同期、移動。

type StrategicMetric = {
  id: string
  label: string
  value: number | null
  format: MetricFormat
  /** point：時点の値。cumulative：期間の合計。ratio：率 */
  kind: "point" | "cumulative" | "ratio"
  /** 増えることが良い指標は increase、減ることが良い指標は decrease */
  direction: EvaluationDirection
  /** 時点、途中経過、古いデータなどの状態（「11/25時点」） */
  status?: MetricStatus
  /** 指標の定義。定義によって結果が変わる指標だけ */
  definition?: string
  /** 値がない場合の表示（既定は「データなし」。算出の条件がない場合は「算出できません」など） */
  emptyLabel?: string
  note?: string
  /** 過去との比較。比較しない場合は null */
  comparison?: {
    /** 比較の名前（「前月比」） */
    label: string
    baseline: number | null
    /** 比較の対象の値の説明（「前月 9,640万円」「10/25時点 9,700万円」） */
    baselineLabel: string
    /**
     * 公平に比較できない理由。ある場合は増減率を示さない。短い語句（「今日は集計の途中」/ "today in progress"）。
     * 指標の「比較できません（…）」と、領域の「増減は示しません（…）」/ "No change shown (…)" の括弧の中に示す。
     * Analytics の Pages と同じ語にする（analytics-format.ts の unfairReasonShort）
     */
    incomparableReason: string | null
    /** 比較の値を取得できなかった */
    unavailable?: boolean
  } | null
  /**
   * 目標。製品が目標を使わない指標は渡さない（undefined）。value が null は、この期間の目標が設定されていない（欠損。0 ではない）
   */
  target?: {
    value: number | null
    /** 目標の名前（「11月の目標」「11月の上限」「11月末の目標」） */
    label: string
    /** 期間の経過。累積の指標と期間の率の目標だけに渡す。時点の指標（月末の MRR など）には渡さない */
    elapsed?: { elapsedDays: number; totalDays: number; ratio: number; todayInProgress?: boolean }
  }
  /** この指標の明細へ進む（実際に集計した期間と条件を引き継ぐ） */
  link?: DashboardLink & { label: string }
}

type StrategicOverview = { primary: StrategicMetric; metrics: StrategicMetric[] }

type StrategicTrend = {
  metricLabel: string
  format: MetricFormat
  points: DashboardTrendPoint[]
  /** グラフの説明（期間、区間の単位、途中の区間の扱い、比較の系列） */
  description: string
  currentLabel: string
  baselineLabel: string | null
}

type MrrBridgeValues = {
  /** 期首（期間の初日の前日）と期末（期間の最終日）の MRR。データの範囲の外は null */
  start: number | null
  added: number
  expansion: number
  contraction: number
  churn: number
  /** プランの条件で絞った場合の、プランの変更による出入り（契約は続いている） */
  transferIn: number
  transferOut: number
  end: number | null
}

type StrategicBridge = {
  format: MetricFormat
  /** 期首と期末の日の名前（「10/31」「11/25」） */
  startLabel: string
  endLabel: string
  total: MrrBridgeValues
  /** 区分（プラン）ごとの増減。行の合計は total と一致する */
  rows: ({ key: string; label: string } & MrrBridgeValues)[]
  /** 行の区分の名前（「プラン」） */
  rowLabel: string
  /**
   * 全体の増減に、移入と移出を示すか（行の区分の条件で絞っている場合。契約は続いているが、区分の変更で条件の対象に出入りした月額）。
   * 区分ごとの行は、区分の変更を含めた純額で示す（区分をまたぐ変更は、区分ごとには移入と移出になり、全体では増額か減額になる）
   */
  showTransfers: boolean
}

type StrategicBreakdown = {
  items: DashboardBreakdownItem[]
  format: MetricFormat
  /** 同じ条件の全体の値。率と、重なりのある数は、内訳の合計と一致しない */
  total: number | null
  /** 内訳を足すと全体になるか */
  additive: boolean
}

type StrategicBreakdownRegion = {
  /** 領域の ID（Cross-filtering の選択元と適用先の判定に使う） */
  id: string
  title: string
  /** 区分の名前（「プラン」「地域」） */
  dimensionLabel: string
  region: DashboardRegionData<StrategicBreakdown>
}

/** Cross-filtering の選択。主要な指標には適用しない（全体の値のまま） */
type StrategicCrossFilter = {
  selected: { source: string; key: string; label: string; dimensionLabel: string } | null
  /** 選択を適用する領域の ID（選択元を除く）。"trend" は推移の領域 */
  targets: readonly string[]
  /** 選択を適用する領域の説明（内訳の行の選択のボタンの、支援技術に伝える説明に使う。「推移ともう一方の内訳」） */
  targetsLabel: string
  onToggle: (source: string, item: { key: string; label: string }) => void
  onClear: () => void
}

type StrategicConditions = {
  period: AnalysisPeriod
  resolved: ResolvedPeriod
  presets: readonly RelativePeriodId[]
  onPeriodChange: (period: AnalysisPeriod) => boolean | void
  comparison: ComparisonMode
  comparisonRange: ComparisonRange
  comparisonOptions: readonly ComparisonMode[]
  onComparisonChange: (mode: ComparisonMode) => void
  customRange?: { from: string; to: string } | null
  onCustomRangeChange?: (range: { from: string; to: string }) => void
  context: PeriodContext
  /** 集計の対象の最初の日 */
  min?: Date
  /** 製品の絞り込み（地域、プランなど）。ページ全体の条件のグループの中に置く */
  filters?: React.ReactNode
  /**
   * 絞り込みの選択肢を取得中で、置く絞り込みの数が決まっていない（v0.1.2）。条件の行の高さが変わる場合があるため、
   * 決まるまで、下の領域（主要な指標から）を deferred にする（押せる操作を、位置が決まる前に置かない）。
   * 置くかが取得の後に決まる絞り込みは、filters の最後に置く（前の操作を動かさない）
   */
  filtersPending?: boolean
  /** 条件を自動で変えたこと、復元した条件を変えたことの知らせ */
  notice?: string | null
}

type StrategicTrendControls = {
  metric: string
  metricOptions: readonly { value: string; label: string }[]
  onMetricChange: (metric: string) => void
  granularity: Granularity
  /** 現在の期間で使える集計単位 */
  granularities: readonly Granularity[]
  /** 製品が提供する集計単位（一覧に示す単位。提供しない単位は示さない）。省略するとすべての単位 */
  shownGranularities?: readonly Granularity[]
  onGranularityChange: (granularity: Granularity) => void
}

type StrategicDashboardProps = {
  /** Display language. Omitted for existing Japanese product integrations. */
  locale?: "ja" | "en"
  title?: string
  description?: React.ReactNode
  /** 集計の時点（「2026/11/25 10:00 時点の集計」）。集計の応答から作る */
  asOfLabel?: string | null
  conditions: StrategicConditions
  overview: DashboardRegionData<StrategicOverview>
  trend: DashboardRegionData<StrategicTrend>
  trendControls: StrategicTrendControls
  /** 増減の内訳（MRR など）。製品が持たない場合は省略する */
  bridge?: DashboardRegionData<StrategicBridge>
  /** 増減の内訳の領域の題名（既定は「MRR の増減」） */
  bridgeTitle?: string
  /** 増減の求め方の説明（製品の集計の規則）。既定では置かない。行の名前から分からない規則がある場合だけ渡す */
  bridgeDescription?: string
  breakdowns: readonly StrategicBreakdownRegion[]
  crossFilter?: StrategicCrossFilter
  /** 確認が必要な事項。実際の判断の対象だけを渡す。空の場合は領域を置かない */
  attention?: readonly DashboardAction[]
  /** 次の操作（分析、明細、一覧への移動） */
  actions?: readonly DashboardAction[]
  /** 主要な指標の領域に示す、全体の条件の注記（「関東の契約だけを集計しています」） */
  scopeNote?: React.ReactNode
  /**
   * 最新の権限を確認している間（値を渡さず、領域を読み込み中にしている）に true にする。確認の間に外れた操作のフォーカスと、読んでいた場所を、
   * 成功した後に戻す（RecheckReturn）。確認に失敗した場合の表示への置き換えと、その後のフォーカスは、製品が扱う
   */
  accessChecking?: boolean
  className?: string
}

const ready = (value: number | null | undefined) => ({ status: "ready" as const, value: value ?? null })

function loadable(status: BrowseDataStatus, value: number | null | undefined): Loadable<number> {
  if (status === "loading" || status === "idle") return { status: "loading" }
  if (status === "error") return { status: "unavailable" }
  return ready(value)
}

function StrategicMetricView({
  metric,
  size,
  status,
  sharedReason,
  locale = "ja",
  className,
}: {
  metric: StrategicMetric
  size: "hero" | "secondary"
  status: BrowseDataStatus
  /** すべての指標に共通する、比較できない理由（領域に 1 回だけ示す）。この理由の指標は、比較の値だけを示す */
  sharedReason?: string | null
  locale?: "ja" | "en"
  className?: string
}) {
  const m = metric
  const cmp = m.comparison
  const valueKind = m.kind === "ratio" ? "ratio" : "amount"
  const exact = formatMetricValue(m.value, { ...m.format, notation: "standard" })?.text
  return (
    <Metric
      className={className}
      size={size}
      label={m.label}
      value={loadable(status, m.value)}
      format={m.format}
      emptyLabel={m.emptyLabel ?? (locale === "en" ? "No data" : undefined)}
      status={m.status}
      note={m.note}
      definition={
        m.definition ? (
          <MetricDefinition label={m.label} exact={m.format.style === "ratio" ? null : exact} locale={locale}>
            <p>{m.definition}</p>
          </MetricDefinition>
        ) : undefined
      }
      comparison={
        cmp && sharedReason && cmp.incomparableReason === sharedReason ? (
          <span className="text-ui text-muted-foreground tabular-nums" data-testid={`strategic-${m.id}-comparison`}>
            {cmp.baselineLabel}
          </span>
        ) : (
          cmp && (
          <ComparisonValue
            result={
              status === "ready" || status === "refreshing"
                ? compareValues({ current: ready(m.value), baseline: cmp.unavailable ? { status: "unavailable" } : ready(cmp.baseline), kind: valueKind, incomparableReason: cmp.incomparableReason })
                : compareValues({ current: { status: status === "error" ? "unavailable" : "loading" }, baseline: undefined })
            }
            label={cmp.label}
            baseline={cmp.baselineLabel}
            direction={m.direction}
            format={m.format}
            kind={valueKind}
            data-testid={`strategic-${m.id}-comparison`}
          />
          )
        )
      }
      target={
        m.target && status !== "loading" && status !== "idle" ? (
          <MetricTarget value={m.value} target={m.target.value} direction={m.direction} format={m.format} label={m.target.label} elapsed={m.target.elapsed} className="max-w-80" />
        ) : undefined
      }
      action={
        m.link ? (
          <DrillDownLink origin={`metric-${m.id}`} href={m.link.href} onClick={m.link.onClick}>
            {m.link.label}
          </DrillDownLink>
        ) : undefined
      }
      data-testid={`strategic-metric-${m.id}`}
    />
  )
}

const signed = (value: number, format: MetricFormat) => formatDifference(value, { ...format, notation: "standard" }) ?? "—"

/** 期首 + 増減 = 期末。表示の前に照合し、一致しない場合は示す（増減の内訳が欠けている可能性） */
function bridgeGap(v: MrrBridgeValues) {
  if (v.start === null || v.end === null) return null
  return v.end - (v.start + v.added + v.expansion - v.contraction - v.churn + v.transferIn - v.transferOut)
}

/** 期首から期末までの表の、増減の行の名前（要求の前に決まる。読み込み中の場所と同じ） */
const bridgeItemLabels = {
  added: { ja: "新規", en: "New" },
  expansion: { ja: "増額", en: "Expansion" },
  contraction: { ja: "減額", en: "Contraction" },
  churn: { ja: "解約", en: "Churn" },
} as const

/**
 * 増減の要因の読み込み中の場所（v0.1.2）。期首から期末までの表は、行（期首、新規、増額、減額、解約、期末）が要求の前に決まるため、
 * 同じ表を代わりの値で作り、Skeleton にする。上の領域の読み込みが終わっても、下の領域（deferred）のエラーと再試行は、表の分は動かない。
 * 区分の変更による移入と移出の行、照合の注意、区分ごとの表は応答で決まり、読み込みの後に高さが変わる（dashboard-layout.md の例外）
 */
function BridgePlaceholder({ locale = "ja" }: { locale?: "ja" | "en" }) {
  const en = locale === "en"
  return (
    <div className="flex min-w-0 flex-col gap-8" data-part="bridge-pending">
      <Skeleton className="w-full max-w-xl" data-part="bridge-total">
        <TableScrollArea className="max-w-xl">
          <Table>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">{en ? "Start (1/1)" : "期首（1/1）"}</TableCell>
                <TableCell align="right" className="tabular-nums">0</TableCell>
              </TableRow>
              {Object.entries(bridgeItemLabels).map(([key, label]) => (
                <TableRow key={key}>
                  <TableCell className="text-muted-foreground">{label[locale]}</TableCell>
                  <TableCell align="right" className="tabular-nums">0</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="font-semibold">{en ? "End (1/1)" : "期末（1/1）"}</TableCell>
                <TableCell align="right" className="font-semibold tabular-nums">0</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </TableScrollArea>
      </Skeleton>
    </div>
  )
}

function BridgeContent({ data, title, locale = "ja" }: { data: StrategicBridge; title: string; locale?: "ja" | "en" }) {
  const en = locale === "en"
  const t = data.total
  const f = data.format
  const items = [
    { key: "added", label: bridgeItemLabels.added[locale], value: t.added },
    { key: "expansion", label: bridgeItemLabels.expansion[locale], value: t.expansion },
    { key: "contraction", label: bridgeItemLabels.contraction[locale], value: -t.contraction },
    { key: "churn", label: bridgeItemLabels.churn[locale], value: -t.churn },
    ...(data.showTransfers
      ? [
          { key: "transferIn", label: en ? `Transfer into ${data.rowLabel}` : `${data.rowLabel}の変更による移入`, value: t.transferIn },
          { key: "transferOut", label: en ? `Transfer out of ${data.rowLabel}` : `${data.rowLabel}の変更による移出`, value: -t.transferOut },
        ]
      : []),
  ]
  const gap = bridgeGap(t)
  // 行の合計と全体の照合（期首、新規、解約、期末は区分の合計と一致する。増額・減額・移入・移出は、区分をまたぐ変更があるため純額で照合する）
  const sum = (pick: (r: MrrBridgeValues) => number | null) => data.rows.reduce<number | null>((s, r) => (s === null || pick(r) === null ? null : s + (pick(r) as number)), 0)
  const net = (v: MrrBridgeValues) => v.expansion - v.contraction + v.transferIn - v.transferOut
  const rowsMatch =
    data.rows.length === 0 ||
    (sum((r) => r.start) === t.start && sum((r) => r.end) === t.end && sum((r) => r.added) === t.added && sum((r) => r.churn) === t.churn && sum(net) === net(t))
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <TableScrollArea className="max-w-xl" data-testid="strategic-bridge-total">
        <Table>
          <TableCaption className="sr-only">{en ? `${title}, start to end of period` : `${title}（期首から期末まで）`}</TableCaption>
          <TableBody>
            <TableRow data-row-key="start">
              <TableCell className="font-medium">{en ? `Start (${data.startLabel})` : `期首（${data.startLabel}）`}</TableCell>
              <TableCell align="right" className="tabular-nums">
                {formatText(t.start, { ...f, notation: "standard" })}
              </TableCell>
            </TableRow>
            {items.map((i) => (
              <TableRow key={i.key} data-row-key={i.key}>
                <TableCell className="text-muted-foreground">{i.label}</TableCell>
                <TableCell align="right" className="tabular-nums">
                  {signed(i.value, f)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow data-row-key="end">
              <TableCell className="font-semibold">{en ? `End (${data.endLabel})` : `期末（${data.endLabel}）`}</TableCell>
              <TableCell align="right" className="font-semibold tabular-nums">
                {formatText(t.end, { ...f, notation: "standard" })}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </TableScrollArea>
      {gap !== null && gap !== 0 && (
        <Alert variant="warning" data-testid="strategic-bridge-gap">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{en ? "Changes do not reconcile with the ending value" : "期首と増減の合計が、期末と一致しません"}</AlertTitle>
          <AlertDescription>{en ? `Difference: ${signed(gap, f)}. Some changes may be missing.` : `差：${signed(gap, f)}。増減の内訳が欠けている可能性があります。`}</AlertDescription>
        </Alert>
      )}
      {data.rows.length > 0 && (
        <div className="flex min-w-0 flex-col gap-3">
          <h3 className="text-heading">{en ? `Changes by ${data.rowLabel.toLowerCase()}` : `${data.rowLabel}ごとの増減`}</h3>
          <TableScrollArea className="max-w-full" data-testid="strategic-bridge-rows" data-scroll-key="bridge-rows">
            <Table>
              {/* 一致を照合できた場合だけ、一致すると読み上げる（一致しない場合は、表の下に見える文で示す） */}
              <TableCaption className="sr-only">{en ? `${title} by ${data.rowLabel.toLowerCase()}.${rowsMatch ? " Rows reconcile with the total." : ""}` : `${data.rowLabel}ごとの${title}${rowsMatch ? "。行の合計は全体と一致します" : ""}`}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>{data.rowLabel}</TableHead>
                  <TableHead align="right">{en ? "Start" : "期首"}</TableHead>
                  <TableHead align="right">{en ? "New" : "新規"}</TableHead>
                  <TableHead align="right">{en ? "Net changes" : `増額・減額・${data.rowLabel}の変更（純額）`}</TableHead>
                  <TableHead align="right">{en ? "Churn" : "解約"}</TableHead>
                  <TableHead align="right">{en ? "End" : "期末"}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((r) => (
                  <TableRow key={r.key} data-row-key={r.key}>
                    <TableCell className="min-w-28 font-medium">{r.label}</TableCell>
                    <TableCell align="right" className="whitespace-nowrap tabular-nums">
                      {formatText(r.start, { ...f, notation: "standard" })}
                    </TableCell>
                    <TableCell align="right" className="whitespace-nowrap tabular-nums">
                      {signed(r.added, { ...f, notation: "standard" })}
                    </TableCell>
                    <TableCell align="right" className="whitespace-nowrap tabular-nums">
                      {signed(net(r), { ...f, notation: "standard" })}
                    </TableCell>
                    <TableCell align="right" className="whitespace-nowrap tabular-nums">
                      {signed(-r.churn, { ...f, notation: "standard" })}
                    </TableCell>
                    <TableCell align="right" className="whitespace-nowrap tabular-nums">
                      {formatText(r.end, { ...f, notation: "standard" })}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow data-row-key="total">
                  <TableCell className="font-semibold">{en ? "Total" : "合計"}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap font-semibold tabular-nums">
                    {formatText(t.start, { ...f, notation: "standard" })}
                  </TableCell>
                  <TableCell align="right" className="whitespace-nowrap font-semibold tabular-nums">
                    {signed(t.added, { ...f, notation: "standard" })}
                  </TableCell>
                  <TableCell align="right" className="whitespace-nowrap font-semibold tabular-nums">
                    {signed(net(t), { ...f, notation: "standard" })}
                  </TableCell>
                  <TableCell align="right" className="whitespace-nowrap font-semibold tabular-nums">
                    {signed(-t.churn, { ...f, notation: "standard" })}
                  </TableCell>
                  <TableCell align="right" className="whitespace-nowrap font-semibold tabular-nums">
                    {formatText(t.end, { ...f, notation: "standard" })}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </TableScrollArea>
          {!rowsMatch && (
            <p className="text-caption text-foreground" data-testid="strategic-bridge-rows-mismatch">
              {en ? `The sum by ${data.rowLabel.toLowerCase()} does not match the total.` : `${data.rowLabel}ごとの合計が、全体の値と一致しません。`}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** Cross-filtering の適用の注記と、解除の操作 */
/**
 * Cross-filtering の適用の注記。解除の Chip は、選択元の隣の内訳にだけ置く（同じ名前の解除の操作を、画面に 2 つ置かない）。
 * 推移には注記だけを置く。主要な指標が全体の値であることは、絞り込んだ領域のうち最初の 1 つ（totals）だけに示す
 */
function CrossFilterNote({ crossFilter, onCleared, chip = true, totals = true, locale = "ja" }: { crossFilter: StrategicCrossFilter; onCleared: (selection: { source: string; key: string }) => void; chip?: boolean; totals?: boolean; locale?: "ja" | "en" }) {
  const s = crossFilter.selected
  if (!s) return null
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <AnalysisScopeNote data-testid="strategic-cross-filter-note">
        {locale === "en" ? `Filtered by ${s.dimensionLabel}: ${s.label}.${totals ? " Key metrics remain totals." : ""}` : `${s.dimensionLabel}「${s.label}」で絞り込んでいます${totals ? "（主要な指標は全体の値です）" : ""}`}
      </AnalysisScopeNote>
      {/* 解除は、ほかの分析の画面と同じ Chip（「選択中のプラン：スタンダードの条件を解除」）。解除した後は、選択元の行へフォーカスを戻す */}
      {chip && (
      <DataTableAppliedFilters
        filters={[
          {
            id: `${s.source}:${s.key}`,
            label: locale === "en" ? `Selected ${s.dimensionLabel}` : `選択中の${s.dimensionLabel}`,
            value: s.label,
            onRemove: () => {
              crossFilter.onClear()
              onCleared({ source: s.source, key: s.key })
            },
          },
        ]}
        labels={locale === "en" ? { group: "Applied filters", separator: ": ", remove: (label, value) => `Remove ${label}: ${value} filter` } : undefined}
      />
      )}
    </div>
  )
}

/** 名詞に「の」を付ける。英数字で終わる名前（MRR）は、間に空白を入れる（資料の表記と同じ） */
const withNo = (noun: string) => (/[A-Za-z0-9]$/.test(noun) ? `${noun} の` : `${noun}の`)

function StrategicDashboard({
  locale = "ja",
  title,
  description,
  asOfLabel,
  conditions: c,
  overview,
  trend,
  trendControls,
  bridge,
  bridgeTitle = locale === "en" ? "MRR changes" : "MRR の増減",
  bridgeDescription,
  breakdowns,
  crossFilter,
  attention = [],
  actions = [],
  scopeNote,
  accessChecking = false,
  className,
}: StrategicDashboardProps) {
  const en = locale === "en"
  const o = overview.data
  const st = overview.status
  // Cross-filtering を解除した後に、選択元の行へフォーカスを戻す（押した Chip がなくなるため）。
  // 選択元の内訳がまだ表示されていない場合は、表示された後に戻す。その前に利用者がほかへフォーカスを移したら、戻さない
  const pageRoot = React.useRef<HTMLDivElement>(null)
  const returnFocus = React.useRef<{ source: string; key: string } | null>(null)
  React.useEffect(() => {
    const target = returnFocus.current
    if (!target) return
    const active = document.activeElement
    if (active && active !== document.body) {
      returnFocus.current = null
      return
    }
    const button = pageRoot.current?.querySelector<HTMLElement>(`[data-breakdown-source="${CSS.escape(target.source)}"] li[data-key="${CSS.escape(target.key)}"] button`)
    if (!button) return
    returnFocus.current = null
    button.focus()
  })
  const [, setCleared] = React.useState(0)
  const onCleared = (selection: { source: string; key: string }) => {
    returnFocus.current = selection
    setCleared((n) => n + 1)
  }
  const hintId = `strategic-hint-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const appliesTo = (id: string) => Boolean(crossFilter?.selected && crossFilter.selected.source !== id && crossFilter.targets.includes(id))
  const trendData = trend.data
  // すべての指標が同じ理由で比較できない場合（今日は集計の途中など）は、理由を領域に 1 回だけ示す（指標ごとに繰り返さない）
  const comparisons = o ? [o.primary, ...o.metrics].map((m) => m.comparison).filter((c): c is NonNullable<StrategicMetric["comparison"]> => Boolean(c)) : []
  const sharedReason = comparisons.length > 1 && comparisons.every((c) => c.incomparableReason && c.incomparableReason === comparisons[0].incomparableReason) ? comparisons[0].incomparableReason : null
  // 比較の条件（ComparisonSelect）が、表示中の比較を公平でないと判定し、その理由を条件の下に示している場合は、
  // 主要な指標の注記で理由を繰り返さない（理由は画面に 1 回）。incomparableReason は、comparisonRange の reason から作る（period-comparison.md）。
  // 条件の下の理由は、選んだ比較の理由である。表示中の結果は、再取得の間（refreshing）と再取得の失敗（refreshFailed）の間は、前の条件の結果である。
  // そのため、表示中の結果を取得したときに条件の下に示していた理由を記録し、いま条件の下に同じ理由がある場合だけ注記を置かない。
  // 選んだ比較が公平な場合や、別の理由の場合は、注記に表示中の結果の理由を含める（画面から表示中の結果の理由がなくならない）
  const selectedReason = c.comparisonRange.status === "ready" && !c.comparisonRange.fair && c.comparisonRange.reason ? c.comparisonRange.reason : null
  const resultCurrent = st === "ready" && !overview.refreshFailed
  // undefined は「表示中の結果の条件がわからない」（最初の描画から再取得の間だった場合）。この場合は注記を置く
  const [resultReason, setResultReason] = React.useState<string | null | undefined>(() => (resultCurrent ? selectedReason : undefined))
  if (resultCurrent && resultReason !== selectedReason) setResultReason(selectedReason)
  const conditionsShowReason = selectedReason !== null && (resultCurrent || selectedReason === resultReason)
  // 再取得の間は、注記を再取得の前と同じに保つ（行を足さず、下の内容の位置を変えない）。再取得の前に条件の下に理由があり、
  // 注記を置いていなかった場合（resultReason が文字列）と、再取得の前がわからない場合は、表示中の結果の理由を更新中の表示（「表示中：…」）に添える。
  // 再取得に失敗した間は、指標の値を示している場合（同じ条件の再取得の失敗。warning）だけ注記に示す。新しい条件の取得の失敗（error）では、
  // 領域は失敗の表示だけで値を示さないため、値についての注記を置かない（独立したレビューの N1）
  // 文は Analytics の Pages（Comparison Report、Analysis Overview）と同じ短い形（「増減は示しません（今日は集計の途中）」/ "No change shown (today in progress)"）。
  // 比較の名前（前月比）は、指標の比較の値（「前月 …」「9/30時点 …」）で分かるため繰り返さない。
  // 更新中の表示の文は「更新中」の Popover と領域の aria-describedby で示し、見出しの行には並べない（v0.1.2。AnalysisRegion）。
  // 見出しの右に並べていた間は、1280px で "Change vs. previous month is not shown (…)" を添えた文が 968px になり、
  // 折り返した（Linux の Chromium、DejaVu Sans 12px。CI の run 49397553410）
  const reasonText = sharedReason && !conditionsShowReason ? (en ? `No change shown (${sharedReason})` : `増減は示しません（${sharedReason}）`) : null
  const reasonInStale = reasonText !== null && st === "refreshing" && resultReason !== null
  const reasonNote = reasonText !== null && !reasonInStale && st !== "error" ? reasonText : null
  const staleReasonText = reasonInStale ? reasonText : null
  // 上の領域が読み込み中の間は、下の領域の操作と内容を出さない（読み込みの後に、押せる操作を動かさない）。
  // 内訳は並べて置くが、狭い画面では縦に並ぶため、左（上）から順に出す。
  // 絞り込みの選択肢の取得中は、条件の行の高さが決まらないため、主要な指標から出さない（filtersPending）
  const order = revealOrder([c.filtersPending ? "loading" : "ready", st, trend.status, bridge?.status ?? "ready", ...breakdowns.map((b) => b.region.status), "ready"])
  const overviewDeferred = order[1]
  const trendDeferred = order[2]
  const bridgeDeferred = order[3]
  const breakdownDeferred = order.slice(4, 4 + breakdowns.length)
  const restDeferred = order[4 + breakdowns.length]
  return (
    <div ref={pageRoot} className="min-w-0">
    <RecheckReturn
      unverified={false}
      checking={accessChecking}
      hidden={accessChecking || Boolean(c.filtersPending) || [st, trend.status, bridge?.status, ...breakdowns.map((b) => b.region.status)].includes("loading")}
      conditions={JSON.stringify([c.period, c.comparison, c.customRange])}
      root={pageRoot}
    />
    <PageLayout width="wide" className={className} data-testid="strategic-dashboard">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{title ?? (en ? "Business overview" : "事業の状況")}</PageHeaderTitle>
          {(description || asOfLabel) && (
            <PageHeaderDescription>
              {asOfLabel && <span data-testid="strategic-as-of">{asOfLabel}</span>}
              {asOfLabel && description ? (en ? ". " : "。") : null}
              {description}
            </PageHeaderDescription>
          )}
        </PageHeaderContent>
      </PageHeader>

      {/* ページ全体の条件。Page Header の直下に置き、すべての領域に適用する */}
      <div className="flex min-w-0 flex-col gap-3">
        <div role="group" aria-label={en ? "Dashboard filters" : "ページ全体の条件"} className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-4" data-testid="strategic-conditions">
          <AnalysisPeriodFilter value={c.period} onValueChange={c.onPeriodChange} presets={c.presets} resolved={c.resolved} context={c.context} min={c.min} locale={en ? "en-US" : "ja-JP"} />
          <ComparisonSelect
            value={c.comparison}
            onValueChange={c.onComparisonChange}
            options={c.comparisonOptions}
            comparison={c.comparisonRange}
            period={c.resolved}
            context={c.context}
            customRange={c.customRange}
            onCustomRangeChange={c.onCustomRangeChange}
            min={c.min}
            locale={en ? "en-US" : "ja-JP"}
            className="max-w-sm"
          />
          {c.filters}
        </div>
        {/* 常に置いた読み上げの領域の文を書き換える（文と同時に作った領域は、読み上げられない場合がある） */}
        <p role="status" className={c.notice ? "text-caption text-foreground" : "sr-only"} data-testid="strategic-notice">
          {c.notice}
        </p>
      </div>

      <SectionStack spacing="section">
        {/* 1 現在の状況 */}
        <AnalysisRegion
          {...regionLabelsOf(locale)}
          title={en ? "Key metrics" : "主要な指標"}
          status={st}
          deferred={overviewDeferred}
          staleLabel={overview.staleLabel && reasonInStale ? <>{overview.staleLabel}{en ? " · " : "・"}<span data-testid="strategic-comparison-stale">{staleReasonText}</span></> : overview.staleLabel}
          error={regionErrorOf(overview, en ? "Key metrics" : "主要な指標", locale)}
          conditions={
            scopeNote || reasonNote ? (
              <>
                {scopeNote && <AnalysisScopeNote>{scopeNote}</AnalysisScopeNote>}
                {/* 表示中の結果の理由を比較の条件の下に示している間は、注記を置かない（理由と、増減のない比較の値で分かる）。
                    条件の下に理由がない場合と、別の理由がある場合（再取得に失敗した間に比較を変えた場合など）だけ、表示中の結果の理由を示す。
                    再取得の間は、更新中の表示に添える（reasonInStale） */}
                {reasonNote && (
                  <AnalysisScopeNote data-testid="strategic-comparison-note">
                    {reasonNote}{en ? "." : "。"}
                  </AnalysisScopeNote>
                )}
              </>
            ) : null
          }
          data-testid="strategic-overview"
        >
          <div className="flex min-w-0 flex-col gap-12">
            {o ? (
              <>
                <MetricGroup minItemWidth="100%">
                  <StrategicMetricView metric={o.primary} size="hero" status={st} sharedReason={sharedReason} locale={locale} />
                </MetricGroup>
                {/* 同じ重要度の指標だけを、同じ大きさで並べる */}
                <MetricGroup minItemWidth="14rem" className="gap-y-10">
                  {o.metrics.map((m) => (
                    <StrategicMetricView key={m.id} metric={m} size="secondary" status={st} sharedReason={sharedReason} locale={locale} />
                  ))}
                </MetricGroup>
              </>
            ) : (
              // 最初の読み込み：指標の場所を同じ高さで確保する（読み込みの前後でレイアウトを保つ）
              <div aria-hidden="true" className="flex min-w-0 flex-col gap-12">
                <Skeleton className="h-24 w-full max-w-md" />
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-x-12 gap-y-10">
                  {[0, 1, 2].map((i) => (
                    <Skeleton key={i} className="h-20 w-full" />
                  ))}
                </div>
              </div>
            )}
          </div>
        </AnalysisRegion>

        {/* 2 推移 */}
        <AnalysisRegion
          {...regionLabelsOf(locale)}
          title={en ? `${trendData?.metricLabel ?? "Metric"} trend` : trendData ? `${withNo(trendData.metricLabel)}推移` : "推移"}
          divider
          status={trend.status}
          deferred={trendDeferred}
          staleLabel={trend.staleLabel}
          error={regionErrorOf(trend, en ? "Trend" : "推移", locale)}
          actions={
            <div className="flex min-w-0 flex-wrap items-end gap-3">
              <TrendMetricSelect controls={trendControls} label={en ? "Metric" : "指標"} />
              <GranularitySelect value={trendControls.granularity} onValueChange={trendControls.onGranularityChange} options={trendControls.granularities} shown={trendControls.shownGranularities} locale={en ? "en-US" : "ja-JP"} />
            </div>
          }
          conditions={crossFilter && appliesTo("trend") ? <CrossFilterNote crossFilter={crossFilter} onCleared={onCleared} chip={false} locale={locale} /> : null}
          data-testid="strategic-trend"
        >
          {trendData ? (
            <DashboardTrendChart
              title={en ? `${trendData.metricLabel} trend` : `${withNo(trendData.metricLabel)}推移`}
              description={trendData.description}
              points={trendData.points}
              format={trendData.format}
              currentLabel={trendData.currentLabel}
              baselineLabel={trendData.baselineLabel}
              locale={locale}
              testId="strategic-trend-chart"
            />
          ) : (
            // 読み込み中は、グラフ（320px）と「数値を表で見る」の行の場所を、読み込みの後と同じ大きさで確保する（v0.1.2）。
            // 上の領域の読み込みの後に、下の領域（deferred）のエラーと再試行を動かさない
            <div className="flex min-w-0 flex-col gap-3" data-slot="trend-pending">
              <div className="h-80" />
              <Skeleton className="w-fit rounded-sm">
                <ChartDetails label={en ? "View values as a table" : undefined}>{null}</ChartDetails>
              </Skeleton>
            </div>
          )}
        </AnalysisRegion>

        {/* 3 増減の要因 */}
        {bridge && (
          <AnalysisRegion
            {...regionLabelsOf(locale)}
            title={bridgeTitle}
            // 期首と期末の日は、表の行（「期首（10/31）」「期末（11/25）」）と読み上げの caption で示す。増減の求め方は、行の名前
            // （新規、増額、減額、解約）から分かるため、既定では説明を置かない（製品が必要な場合だけ bridgeDescription で渡す）
            description={bridgeDescription || undefined}
            divider
            status={bridge.status}
            deferred={bridgeDeferred}
            staleLabel={bridge.staleLabel}
            error={regionErrorOf(bridge, bridgeTitle, locale)}
            data-testid="strategic-bridge"
          >
            {bridge.data ? <BridgeContent data={bridge.data} title={bridgeTitle} locale={locale} /> : <BridgePlaceholder locale={locale} />}
          </AnalysisRegion>
        )}

        {/* 3 内訳：関連する 2 つの内訳を並べる（狭い画面では 1 列） */}
        {breakdowns.length > 0 && (
          <AnalysisRegion
            {...regionLabelsOf(locale)}
            title={en ? "Breakdown" : "内訳"}
            // 行を選べることは、行のボタンの表示（ポインターを重ねた背景、選んだ行の背景、ほかの行の棒の色）で示し、常時の説明を置かない。
            // 選ぶと何が起きるかは、選択のボタンの説明（aria-describedby）として支援技術にだけ伝える（見える文にしない）。
            // 主要な指標が全体の値のままであることと解除の操作は、選択中の注記（CrossFilterNote）と解除の Chip で示す。
            // 選択の状態は、ボタンの aria-pressed で伝わる
            divider
            status="ready"
            data-testid="strategic-breakdowns"
          >
            {crossFilter && (
              <span id={hintId} className="sr-only" data-testid="strategic-breakdown-hint">
                {en ? `Select a row to filter ${crossFilter.targetsLabel}.` : `行を選ぶと、${crossFilter.targetsLabel}を絞り込みます。`}
              </span>
            )}
            <PageColumns layout="equal">
              {breakdowns.map((b, i) => (
                <BreakdownRegion key={b.id} breakdown={b} deferred={breakdownDeferred[i]} crossFilter={crossFilter} applied={appliesTo(b.id)} totalsNote={!appliesTo("trend")} onCleared={onCleared} hintId={hintId} locale={locale} />
              ))}
            </PageColumns>
          </AnalysisRegion>
        )}

        {/* 4 確認が必要な事項：実際の判断の対象がある場合だけ */}
        {attention.length > 0 && (
          <AnalysisRegion title={en ? "Needs attention" : "確認が必要な事項"} divider status="ready" deferred={restDeferred} data-testid="strategic-attention">
            <ul className="flex max-w-3xl flex-col divide-y divide-border">
              {attention.map((a) => (
                <li key={a.id} data-attention-id={a.id} className="flex flex-col gap-1 py-4 first:pt-0">
                  <p className="flex items-start gap-2 text-ui font-medium [word-break:auto-phrase]">
                    <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
                    {a.label}
                  </p>
                  {a.description && <p className="ps-6 text-ui text-muted-foreground [word-break:auto-phrase]">{a.description}</p>}
                  <span className="ps-6 pt-1">
                    <DrillDownLink origin={`attention-${a.id}`} href={a.link.href} onClick={a.link.onClick}>
                      {a.linkLabel ?? (en ? "View details" : "詳しく確かめる")}
                    </DrillDownLink>
                  </span>
                </li>
              ))}
            </ul>
          </AnalysisRegion>
        )}

        {/* 5 次の操作 */}
        {actions.length > 0 && (
          <AnalysisRegion title={en ? "Next actions" : "次の操作"} divider status="ready" deferred={restDeferred} data-testid="strategic-actions">
            <ul className="flex flex-col gap-4">
              {actions.map((a) => (
                <li key={a.id} className="flex flex-col gap-1">
                  <DrillDownLink origin={`action-${a.id}`} href={a.link.href} onClick={a.link.onClick} className="self-start">
                    {a.label}
                  </DrillDownLink>
                  {a.description && <p className="text-caption text-muted-foreground [word-break:auto-phrase]">{a.description}</p>}
                </li>
              ))}
            </ul>
          </AnalysisRegion>
        )}
      </SectionStack>
    </PageLayout>
    </div>
  )
}

function TrendMetricSelect({ controls, label = "指標" }: { controls: StrategicTrendControls; label?: string }) {
  const id = React.useId()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span id={id} className="text-caption text-muted-foreground">
        {label}
      </span>
      <Select items={controls.metricOptions} value={controls.metric} onValueChange={(v) => v && controls.onMetricChange(String(v))}>
        <SelectTrigger aria-labelledby={id} size="sm" className="w-44 max-w-full text-ui" data-testid="strategic-trend-metric">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {controls.metricOptions.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function BreakdownRegion({
  locale = "ja",
  breakdown: b,
  deferred = false,
  crossFilter,
  applied,
  totalsNote,
  onCleared,
  hintId,
}: {
  breakdown: StrategicBreakdownRegion
  /** 上の領域が読み込み中で、位置がまだ決まらない（revealOrder） */
  deferred?: boolean
  crossFilter?: StrategicCrossFilter
  applied: boolean
  /** 主要な指標が全体の値であることを、この領域の注記に示す（推移を絞り込んでいない場合。推移を絞り込んでいる場合は推移に示す） */
  totalsNote: boolean
  onCleared: (selection: { source: string; key: string }) => void
  hintId: string
  locale?: "ja" | "en"
}) {
  const d = b.region.data
  const selected = crossFilter?.selected && crossFilter.selected.source === b.id ? crossFilter.selected.key : null
  // 加算できる指標は、区分の合計と全体を照合してから「一致します」と示す
  const sum = d ? d.items.reduce<number | null>((n, i) => (n === null || i.value === null ? null : n + i.value), 0) : null
  const matches = d !== undefined && d.total !== null && sum !== null && Math.abs(sum - d.total) < 1e-6 * Math.max(1, Math.abs(d.total))
  return (
    <AnalysisRegion
      {...regionLabelsOf(locale)}
      title={b.title}
      status={b.region.status}
      deferred={deferred}
      staleLabel={b.region.staleLabel}
      error={regionErrorOf(b.region, b.title, locale)}
      conditions={crossFilter && applied ? <CrossFilterNote crossFilter={crossFilter} onCleared={onCleared} totals={totalsNote} locale={locale} /> : null}
      data-testid={`strategic-breakdown-${b.id}`}
    >
      {d ? (
        <div className="flex min-w-0 flex-col gap-3" data-breakdown-source={b.id}>
          <DashboardBreakdownList
            items={d.items}
            format={d.format}
            selected={selected}
            onSelect={crossFilter ? (item) => crossFilter.onToggle(b.id, item) : undefined}
            hintId={crossFilter ? hintId : undefined}
            testId={`strategic-breakdown-${b.id}-list`}
            locale={locale}
          />
          <p className="text-caption text-muted-foreground tabular-nums" data-testid={`strategic-breakdown-${b.id}-total`}>
            {d.additive && (sum === null || d.total === null)
              ? locale === "en" ? `Total ${formatText(d.total, d.format)} (cannot reconcile due to missing data)` : `全体 ${formatText(d.total, d.format)}（${sum === null ? `データのない${b.dimensionLabel}がある` : "全体の値がない"}ため、合計と照合していません）`
              : d.additive
              ? matches
                ? // 一致した場合は合計だけを示す（照合は表示の前に行い、一致しない場合とデータが欠けた場合だけ理由を示す）
                  locale === "en" ? `Total ${formatText(d.total, d.format)}` : `合計 ${formatText(d.total, d.format)}`
                : locale === "en" ? `Total ${formatText(d.total, d.format)} (does not match the sum by ${b.dimensionLabel}: ${formatText(sum, d.format)})` : `全体 ${formatText(d.total, d.format)}（${b.dimensionLabel}ごとの値の合計 ${formatText(sum, d.format)} と一致しません）`
              : locale === "en" ? `Total ${formatText(d.total, d.format)} (values by ${b.dimensionLabel} are not additive)` : `全体 ${formatText(d.total, d.format)}（${b.dimensionLabel}ごとの値は足し合わせられません）`}
          </p>
        </div>
      ) : (
        <div className="h-48" />
      )}
    </AnalysisRegion>
  )
}

export { StrategicDashboard }
export type {
  MrrBridgeValues,
  StrategicBreakdown,
  StrategicBreakdownRegion,
  StrategicBridge,
  StrategicConditions,
  StrategicCrossFilter,
  StrategicDashboardProps,
  StrategicMetric,
  StrategicOverview,
  StrategicTrend,
  StrategicTrendControls,
}
