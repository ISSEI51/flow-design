"use client"

import * as React from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableNoValue, TableRow } from "@/components/ui/table"
import { fromDateString, toDateString } from "@/lib/date"
import { GranularitySelect } from "@/patterns/analysis-controls"
import { comparisonBasisLabels, describeRange, type ComparisonMode, type ComparisonRange, type Granularity, type PeriodContext, type RelativePeriodId } from "@/patterns/analysis-period"
import { AnalysisRegion, revealOrder } from "@/patterns/analysis-region"
import { compareValues, type ComparisonResult } from "@/patterns/comparison"
import { DataRegionError } from "@/patterns/data-states"
import { DrillDownLink, type AnalysisPosition } from "@/patterns/drill-down"
import { RecheckReturn } from "@/patterns/list-detail"
import { ComparisonValue, Metric, MetricGroup } from "@/patterns/metric"
import { PageHeader, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { SectionStack } from "@/patterns/section-layout"
import { TableScrollArea } from "@/patterns/table-scroll-area"
import { ViewSwitcher } from "@/patterns/view-switcher"

import { AccessUnverified, AnalyticsConditions, AppliedConditionsText, ComparisonPlaceholder, Incomparable, RegionSelect, TrendChart, ValueText, useLeaveLink, usePageRestore } from "./analytics-parts"
import { baselineName, comparisonFor, comparisonShort, dateText, fmt, includesToday, pairFormat, pendingFreshness, rangeText, regionError, shownComparisonPlacement, staleUnfairNote, unfairNote, unfairReason, withheld, type AccessUnverifiedState, type AnalysisController, type AnalyticsFilterField, type AnalyticsFilterValues, type AnalyticsMetricSpec, type AppliedConditions, type DrillRequest, type Freshness, type LinkProps, type RegionState, type SeriesPoint } from "./analytics-format"

// Flow Design Pages / Analytics / Comparison Report（期間の比較）
// 実際の現在の期間と比較期間を先に示し、主要な差 → 時系列 → 分類別の差 → 詳細表の順に並べる。
// 定義は docs/web/pages/comparison-report.md。
//
// - 比較の対象（前期、前年同期、直前の同じ長さの期間、期間の指定、比較なし）は、利用者の選択を保つ。使えなくなった比較を、
//   黙って別の比較に変えない（ComparisonSelect が理由と変更の方法を示す）。目標との比較は、比較の対象とは別の条件。
// - 比較の方式は指標の種類に合わせる：時点の指標は「同じ時点」、累積の指標と率は分析の条件の方式（Registry の comparisonRange）。
//   公平でない比較（集計の途中の今日を含む、日数が異なる）は、増減の代わりに理由を示す。
// - 実数差、増減率、pt（率の差）、基準値 0・負、欠損と 0、有限でない値、目標 0 は、Registry の compareValues で扱う。
// - 現在、比較期間、目標は、線の種類、凡例、表の列の名前で区別する。予測の値は、製品が渡した場合にだけ示す（この Page は予測を作らない）。
// - Waterfall のグラフは作らない（資料の選択肢）。増減の内訳は表で示す。
// - 比較の結果から、その期間の明細へ進める（現在の期間と比較期間の、それぞれの実際の期間）。

/** 1 つの指標の比較。comparison は、この指標に使った比較期間（時点の指標は「同じ時点」）。target は目標（設定がなければ null） */
type ComparisonSummaryRow<M extends string> = { metric: M; current: number | null; baseline: number | null; comparison: ComparisonRange; target?: number | null }

type ComparisonSummaryData<M extends string, F extends AnalyticsFilterValues> = { applied: AppliedConditions<F>; rows: ComparisonSummaryRow<M>[] }

/**
 * 時系列。rows は、現在の区間と比較期間の区間を、製品が Registry の alignBuckets で対応付けた結果。
 * comparable が false の行は、増減を示さず、reason を示す
 */
type ComparisonSeriesData<M extends string, F extends AnalyticsFilterValues> = {
  applied: AppliedConditions<F>
  metric: M
  /** 実際に集計した単位（再取得の間の条件の文に使う） */
  granularity: Granularity
  comparison: ComparisonRange
  rows: { key: string; current: SeriesPoint | null; baseline: SeriesPoint | null; comparable: boolean; reason: string | null }[]
  /** 区間の値と比べられる 1 つの目標（月末の MRR の目標など）。ない場合は null */
  target?: { value: number; label: string } | null
}

/** 分類別の差。区分ごとの現在と比較期間の値。members は、明細へ進むときの区分の集合（「その他」を含む） */
type ComparisonBreakdownData<M extends string, F extends AnalyticsFilterValues, D extends string> = {
  applied: AppliedConditions<F>
  metric: M
  dimension: D
  comparison: ComparisonRange
  rows: { key: string; label: string; current: number | null; baseline: number | null; members: string[]; other: boolean }[]
}

/** 増減の内訳（期首から期末までの変化を、種類ごとに分けた値）。項目の和が期末と一致する（製品が保証する） */
type ChangeBridgeData<F extends AnalyticsFilterValues> = {
  applied: AppliedConditions<F>
  label: string
  /** 値の列の名前（「金額」「件数」） */
  valueLabel: string
  start: number | null
  end: number | null
  items: { key: string; label: string; value: number; sign: 1 | -1 }[]
  format: AnalyticsMetricSpec["format"]
}

type ComparisonReportProps<M extends string, F extends AnalyticsFilterValues, D extends string> = {
  locale?: "ja" | "en"
  title: string
  description?: React.ReactNode
  analysis: AnalysisController<F>
  context: PeriodContext
  dataStart?: Date
  periodPresets: readonly RelativePeriodId[]
  comparisonOptions: readonly ComparisonMode[]
  granularityOptions: readonly Granularity[]
  filterFields: readonly AnalyticsFilterField<keyof F & string>[]
  metrics: readonly AnalyticsMetricSpec<M>[]
  metric: M
  onMetricChange: (metric: M) => void
  dimensions: readonly { value: D; label: string }[]
  dimension: D
  onDimensionChange: (dimension: D) => void
  view: "chart" | "table"
  onViewChange: (view: "chart" | "table") => void
  /** 目標との比較。available が false の場合は、理由（reason）を示して選べなくする */
  target: { enabled: boolean; available: boolean; reason: string | null; onChange: (enabled: boolean) => void }
  summary: RegionState<ComparisonSummaryData<M, F>>
  series: RegionState<ComparisonSeriesData<M, F>>
  breakdown: RegionState<ComparisonBreakdownData<M, F, D>>
  /** 選んだ指標の増減の内訳（MRR の新規、増額、減額、解約など）。指標が対応していない場合は null */
  bridge?: RegionState<ChangeBridgeData<F>> | null
  freshness: Freshness | null
  drillLink: (request: DrillRequest<M, F, D>) => LinkProps | null
  overviewLink?: LinkProps | null
  /** 製品が URL などから条件を読み取ったときに、外した値の知らせ */
  notice?: string | null
  restore?: AnalysisPosition | null
  onRestored?: () => void
  /** 最新の権限の再確認に失敗した間に渡す。領域の代わりに、理由と再確認の操作を 1 つだけ示す（見出しと条件は動かさない） */
  accessUnverified?: AccessUnverifiedState | null
  /** 最新の認可を確認している間（領域を読み込み中にしている）。確認の間に外れた操作のフォーカスを、成功した後に戻すために使う */
  accessChecking?: boolean
  onLeave?: (position: AnalysisPosition) => void
  scrollElement?: () => HTMLElement | null
}

const viewOptions = [
  { value: "chart" as const, label: "グラフ" },
  { value: "table" as const, label: "表" },
]

const day = (d: Date) => toDateString(d)

function ComparisonReport<M extends string, F extends AnalyticsFilterValues, D extends string>({
  title,
  description,
  analysis,
  context,
  dataStart,
  periodPresets,
  comparisonOptions,
  granularityOptions,
  filterFields,
  metrics,
  metric,
  onMetricChange,
  dimensions,
  dimension,
  onDimensionChange,
  view,
  onViewChange,
  target,
  summary: summaryState,
  series: seriesState,
  breakdown: breakdownState,
  bridge: bridgeState,
  freshness: resultFreshness,
  drillLink,
  overviewLink,
  accessUnverified,
  accessChecking = false,
  notice,
  restore,
  onRestored,
  onLeave,
  scrollElement,
  locale = "ja",
}: ComparisonReportProps<M, F, D>) {
  const en = locale === "en"
  // 最新の権限を確認できない間は、製品が値を渡していても使わない
  const summary = withheld(summaryState, accessUnverified, locale)
  const series = withheld(seriesState, accessUnverified, locale)
  const breakdown = withheld(breakdownState, accessUnverified, locale)
  const bridge = bridgeState && withheld(bridgeState, accessUnverified, locale)
  const freshness = accessUnverified ? null : resultFreshness
  const root = React.useRef<HTMLDivElement>(null)
  const leave = useLeaveLink({ root, onLeave, scrollElement })
  const link = (request: DrillRequest<M, F, D>) => {
    const l = drillLink(request)
    return l ? leave(l) : null
  }
  const settled = (s: RegionState<unknown> | null | undefined) => !s || s.status === "ready" || s.status === "error"
  usePageRestore({ restore, ready: !accessUnverified && [summary, series, breakdown, bridge].every(settled), root, scrollElement, onRestored })

  const spec = metrics.find((m) => m.id === metric) ?? metrics[0]
  const noComparison = analysis.query.comparison === "none"
  const shownComparison = shownComparisonOf({ summary, context, metrics, selected: { period: analysis.period, comparison: analysis.comparison }, locale })
  // 最初の取得の前（と、最初の取得に失敗した後、再取得の間）は、要求した条件の結果として見出しの行を求める。
  // 比較期間は、取得と同じ方法で条件から求める（comparisonFor）。取得の後と同じ行数の場所を先に確保し、下の条件の操作を動かさない
  // 要求した条件（期間と絞り込み）。最初の結果が届く前に、見出しの条件の文と、見出しの下の行の場所を確保するために使う
  const requested = analysis.period.status === "ready" ? { range: { from: toDateString(analysis.period.range.from), to: toDateString(analysis.period.range.to) }, filters: analysis.query.filters } : undefined
  const refreshing = summary.status === "refreshing"
  const requestedComparison =
    (!summary.data || refreshing) && analysis.status === "ready" && requested
      ? shownComparisonOf({
          summary: {
            status: "ready",
            data: {
              applied: requested,
              rows: metrics.map((m) => ({ metric: m.id, current: null, baseline: null, comparison: comparisonFor(m.kind, analysis, context) })),
            },
            reload: summary.reload,
          },
          context,
          metrics,
          selected: { period: analysis.period, comparison: analysis.comparison },
          locale,
        })
      : null
  // 条件を変えた再取得（比較の変更など）の間に、見出しの下の行が、要求した条件の結果の行と異なる（v0.1.2）。
  // 行の大きさは要求した条件の行で決め（文は見せない）、表示中の結果の行の文は更新中の表示に添える。
  // 表示中の結果の行を残すと、結果が届いたときに行の数が変わり、下の条件の操作が動く（期間の指定から前月への変更で 26px）
  const lineText = (c: typeof shownComparison) => (c ? [c.sameAsSelected ? "" : "periods", c.methodText, c.unfair ?? ""].join("|") : "")
  const lineReplaced = refreshing && shownComparison !== null && requestedComparison !== null && lineText(shownComparison) !== lineText(requestedComparison)
  // 主要な差と詳細表の更新中の表示：製品の staleLabel（期間と絞り込み）に、表示中の結果の比較期間、方式、理由を添える。
  // 見出しの下の行を要求した条件の大きさにした間は、表示中の結果の行の文（比較の方式、時点の指標の比較の日、理由）も添える
  const staleSuffix = [shownComparison?.staleSuffix, lineReplaced ? shownComparison?.methodText : null, lineReplaced ? shownComparison?.unfairShort : null].filter(Boolean).join(en ? " · " : " ・ ")
  const summaryStale = summary.staleLabel && staleSuffix ? <>{summary.staleLabel}{en ? " · " : " ・ "}{staleSuffix}</> : summary.staleLabel
  const switchId = React.useId()
  const overview = overviewLink ? leave(overviewLink) : null
  // 上の領域が読み込み中の間は、下の領域の操作と内容を出さない（読み込みの後に、押せる操作を動かさない）
  const [, seriesDeferred, breakdownDeferred, bridgeDeferred, tableDeferred] = revealOrder([summary.status, series.status, breakdown.status, bridge?.status ?? "ready", summary.status])

  return (
    <PageLayout width="wide" data-testid="comparison-report">
      <RecheckReturn
        unverified={Boolean(accessUnverified)}
        checking={accessChecking}
        hidden={Boolean(accessUnverified) || accessChecking || [summary, series, breakdown, bridge].some((s) => s?.status === "loading")}
        conditions={JSON.stringify([analysis.query, metric, dimension, view, target.enabled])}
        root={root}
        scrollElement={scrollElement}
      />
      <div ref={root} className="flex min-w-0 flex-col gap-8">
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>{title}</PageHeaderTitle>
            {description && <PageHeaderDescription>{description}</PageHeaderDescription>}
            {shownComparison && !lineReplaced ? (
              <PeriodsLine shown={shownComparison} locale={locale} />
            ) : (
              <PeriodsLine shown={requestedComparison} pending={summary.status === "error" ? "failed" : refreshing ? "refreshing" : "loading"} locale={locale} />
            )}
            {/* 期間は、期間の選択の下に示す（見出しでは繰り返さない） */}
            <AppliedConditionsText applied={summary.data?.applied} requested={requested} failed={summary.status === "error"} refreshing={summary.status === "refreshing"} fields={filterFields} freshness={freshness} pendingFreshness={requested ? pendingFreshness(requested.range, context) : null} showRange={false} className="text-caption" data-testid="comparison-applied" locale={locale} />
          </PageHeaderContent>
        </PageHeader>

        <AnalyticsConditions
          analysis={analysis}
          context={context}
          presets={periodPresets}
          comparisonOptions={comparisonOptions}
          fields={filterFields}
          min={dataStart}
          notice={notice}
          locale={locale}
          extra={
            <div className="flex min-w-0 flex-col gap-1" data-testid="comparison-target">
              {/* 期間と比較の欄と、高さをそろえる（読み上げはスイッチの名前だけ） */}
              <span className="text-caption text-muted-foreground" aria-hidden="true">
                {en ? "Target" : "目標"}
              </span>
              <label className="flex min-h-9 items-center gap-3 text-ui">
                <Switch
                  aria-labelledby={`${switchId}-text`}
                  aria-describedby={!target.available && target.reason ? `${switchId}-reason` : undefined}
                  checked={target.enabled && target.available}
                  disabled={!target.available}
                  onCheckedChange={(c) => target.onChange(c)}
                />
                <span id={`${switchId}-text`}>{en ? "Compare with target" : "目標と比べる"}</span>
              </label>
              {!target.available && target.reason && (
                <span id={`${switchId}-reason`} className="max-w-64 text-caption text-muted-foreground">
                  {target.reason}
                </span>
              )}
            </div>
          }
        />

        {accessUnverified ? (
          <AccessUnverified {...accessUnverified} locale={locale} />
        ) : analysis.status === "invalid" ? (
          <DataRegionError variant="warning" title={en ? "Invalid analysis conditions" : "分析の条件が正しくありません"} description={analysis.invalidReason ?? undefined} />
        ) : (
          <SectionStack spacing="section">
            <AnalysisRegion title={en ? "Key differences" : "主要な差"} status={summary.status} staleLabel={summaryStale} stalePrefix={en ? "Showing: " : undefined} refreshLabel={en ? "Refreshing" : undefined} refreshFailedLabel={en ? "Not updated" : undefined} retryLabel={en ? "Try again" : undefined} retryWaitLabel={en ? "You can retry after the sections above load" : undefined} error={regionError(summary, en ? "Could not load comparison values" : "比較の値を取得できませんでした", locale)} data-testid="comparison-summary">
              {summary.data ? (
                <KeyDifferences data={summary.data} metrics={metrics} noComparison={noComparison} locale={locale} />
              ) : (
                summary.status !== "error" && <KeyDifferencesPending metrics={metrics} noComparison={noComparison} comparisonOf={(kind) => comparisonFor(kind, analysis, context)} locale={locale} />
              )}
            </AnalysisRegion>

            <AnalysisRegion
              title={en ? `${spec.label} trend` : `${spec.label}の推移`}
              divider
              status={series.status}
              deferred={seriesDeferred}
              staleLabel={series.staleLabel}
              stalePrefix={en ? "Showing: " : undefined}
              refreshLabel={en ? "Refreshing" : undefined}
              refreshFailedLabel={en ? "Not updated" : undefined}
              retryLabel={en ? "Try again" : undefined}
              retryWaitLabel={en ? "You can retry after the sections above load" : undefined}
              error={regionError(series, en ? "Could not load trend" : "推移を取得できませんでした", locale)}
              actions={
                <>
                  <RegionSelect label={en ? "Metric" : "指標"} value={metric} options={metrics.map((m) => ({ value: m.id, label: m.label }))} onChange={onMetricChange} testId="comparison-metric" />
                  <GranularitySelect value={analysis.granularity} onValueChange={analysis.setGranularity} options={analysis.granularities} shown={granularityOptions} locale={en ? "en-US" : undefined} />
                  <div className="flex flex-col gap-1">
                    <span className="text-caption text-muted-foreground" aria-hidden="true">
                      {en ? "View" : "表示"}
                    </span>
                    <ViewSwitcher label={en ? "Trend view" : "推移の表示"} value={view} onValueChange={onViewChange} options={en ? [{ value: "chart", label: "Chart" }, { value: "table", label: "Table" }] : viewOptions} data-testid="comparison-view" />
                  </div>
                </>
              }
              data-testid="comparison-series"
            >
              {series.data ? (
                <SeriesContent data={series.data} spec={metrics.find((m) => m.id === series.data!.metric) ?? spec} view={view} link={link} showTarget={target.enabled && target.available} locale={locale} />
              ) : (
                // 読み込み中は、グラフと同じ高さ（h-64）の場所を確保する（期間の一部の区間の注記と、表の行の数は、応答で決まる）
                <Skeleton className="h-64 w-full" data-slot="trend-pending" />
              )}
            </AnalysisRegion>

            <AnalysisRegion
              title={en ? `${spec.label} by segment` : `${spec.label}の分類別の差`}
              divider
              status={breakdown.status}
              deferred={breakdownDeferred}
              staleLabel={breakdown.staleLabel}
              stalePrefix={en ? "Showing: " : undefined}
              refreshLabel={en ? "Refreshing" : undefined}
              refreshFailedLabel={en ? "Not updated" : undefined}
              retryLabel={en ? "Try again" : undefined}
              retryWaitLabel={en ? "You can retry after the sections above load" : undefined}
              error={regionError(breakdown, en ? "Could not load segment differences" : "分類別の差を取得できませんでした", locale)}
              actions={<RegionSelect label={en ? "Group by" : "区分"} value={dimension} options={dimensions} onChange={onDimensionChange} testId="comparison-dimension" />}
              data-testid="comparison-breakdown"
            >
              {breakdown.data && <BreakdownTable data={breakdown.data} spec={metrics.find((m) => m.id === breakdown.data!.metric) ?? spec} link={link} locale={locale} />}
            </AnalysisRegion>

            {bridge && (
              <AnalysisRegion title={bridge.data?.label ?? (en ? "Change breakdown" : "増減の内訳")} divider status={bridge.status} deferred={bridgeDeferred} staleLabel={bridge.staleLabel} stalePrefix={en ? "Showing: " : undefined} refreshLabel={en ? "Refreshing" : undefined} refreshFailedLabel={en ? "Not updated" : undefined} retryLabel={en ? "Try again" : undefined} retryWaitLabel={en ? "You can retry after the sections above load" : undefined} error={regionError(bridge, en ? "Could not load change breakdown" : "増減の内訳を取得できませんでした", locale)} data-testid="comparison-bridge">
                {bridge.data && <BridgeTable data={bridge.data} locale={locale} />}
              </AnalysisRegion>
            )}

            <AnalysisRegion title={en ? "Detailed table" : "詳細表"} divider status={summary.status} deferred={tableDeferred} staleLabel={summaryStale} stalePrefix={en ? "Showing: " : undefined} refreshLabel={en ? "Refreshing" : undefined} refreshFailedLabel={en ? "Not updated" : undefined} retryLabel={en ? "Try again" : undefined} retryWaitLabel={en ? "You can retry after the sections above load" : undefined} error={regionError(summary, en ? "Could not load comparison values" : "比較の値を取得できませんでした", locale)} data-testid="comparison-table">
              {summary.data && (
                <DetailedTable
                  data={summary.data}
                  metrics={metrics}
                  link={link}
                  // 目標の列は、表示中のデータが目標を含む場合だけ示す（スイッチを入れた直後の再取得の間に、前の結果で「未設定」と示さない）
                  showTarget={target.enabled && target.available && summary.data.rows.some((r) => "target" in r)}
                  noComparison={noComparison}
                  locale={locale}
                />
              )}
              {overview && (
                <div className="mt-6">
                  <DrillDownLink origin="comparison:overview" href={overview.href} onClick={overview.onClick} data-testid="comparison-overview-link">
                    {en ? "View analysis overview with the same conditions" : "同じ条件で分析の概要を見る"}
                  </DrillDownLink>
                </div>
              )}
            </AnalysisRegion>
          </SectionStack>
        )}
      </div>
    </PageLayout>
  )
}

/** 実際の現在の期間と比較期間（表示中の結果の期間）。見出しのすぐ下に、最初に示す */
/**
 * 表示中の結果（summary.data）の比較の示し方。見出しの行（PeriodsLine）と、更新中の表示（staleLabel）に添える文を返す。
 * 再取得の間は、見出しを再取得の前と同じ内容に保ち（行を足さない）、選択の下にも見出しにもない比較期間、比較の方式、
 * 公平でない理由を、更新中の表示（「表示中：…」）に添える（shownComparisonPlacement）。期間は更新中の表示の先頭にあるため繰り返さない
 */
function shownComparisonOf<M extends string, F extends AnalyticsFilterValues>({
  summary,
  context,
  metrics,
  selected,
  locale = "ja",
}: {
  summary: RegionState<ComparisonSummaryData<M, F>>
  context: PeriodContext
  metrics: readonly AnalyticsMetricSpec<M>[]
  /** 期間と比較の選択の下に示している、選んだ期間と比較期間 */
  selected: { period: AnalysisController<F>["period"]; comparison: ComparisonRange }
  locale?: "ja" | "en"
}) {
  const en = locale === "en"
  const data = summary.data
  const range = data?.applied.range
  if (!data || !range) return null
  // 見出しの比較期間は、累積の指標と率の比較期間（時点の指標の「同じ時点」は、次の行で示す）
  // 表示中のデータの比較期間だけを使う（再取得の間に、現在の条件の比較期間を混ぜない）
  // 指標の種類で分ける（比較期間の状態からは判断しない。時点の比較だけが成り立たない場合に、見出しを「比較しない」にしない）
  const kindOf = (id: M) => metrics.find((m) => m.id === id)?.kind
  // 時点の指標だけを示す製品では、時点の比較期間を見出しに使う
  const cmp = data.rows.find((r) => kindOf(r.metric) !== "point")?.comparison ?? data.rows[0]?.comparison ?? { status: "none" as const }
  const point = data.rows.find((r) => kindOf(r.metric) === "point")?.comparison
  const ranges = { cumulative: cmp, point: point ?? { status: "none" as const } }
  // 理由は、表示中のデータの期間（今日を含むか）で判断する（再取得の間も、表示している値と一致させる）
  const inProgress = includesToday(range, context)
  const unfairText = unfairNote(ranges, inProgress, locale)
  const pointFair = point !== undefined && point.status === "ready" && point.fair
  // 期間と比較の選択の下に、選んだ期間・比較期間・比較の方式・公平でない理由を示している。表示中の結果と同じ間は、見出しで繰り返さない。
  // 再取得に失敗した間など、表示中の結果が選択と異なる場合だけ、表示中の結果のものを見出しに示す（strategic-dashboard.tsx と同じ規則）。
  // 再取得の間は、見出しを再取得の前と同じに保ち、異なるものは更新中の表示に添える
  const place = shownComparisonPlacement({ range, cumulative: cmp, point }, selected, summary.status === "refreshing")
  const shown = place.header
  const rangeOf = (r: { from: Date; to: Date }) => rangeText({ from: toDateString(r.from), to: toDateString(r.to) }, locale)
  // 比較の方式は、暦の期間以外で、選択の下に同じ方式を示していない場合だけ示す（月や四半期の全体を比べる画面では、選択から分かる）。
  // 時点の指標の比較の日は、上の比較期間の最終日と異なる場合だけ示す（同じ場合は、期間と、詳細表の「時点の値」から分かる）
  const basisName = cmp.status === "ready" && cmp.basis !== "calendar" ? (en ? englishBasisNames[cmp.basis] : comparisonBasisLabels[cmp.basis]) : null
  const basisText = basisName && !shown.basis ? (en ? `Comparison method: ${basisName}` : `比較の方式：${basisName}`) : null
  const pointText =
    pointFair && point.status === "ready" && cmp.status === "ready" && day(point.range.to) !== day(cmp.range.to)
      ? en
        ? `Point metrics compare ${dateText(day(fromKey(range.to)), locale)} with ${dateText(day(point.range.to), locale)}`
        : `時点の指標は ${dateText(day(fromKey(range.to)))} と ${dateText(day(point.range.to))} の値を比べます`
      : null
  // 更新中の表示に添える文：比較期間（と方式）、公平でない理由
  const stale = place.stale
  // 英語は比較期間の名前を「vs.」にする（期間の日付と方式で示す）。文は「更新中」の Popover と領域の aria-describedby で示し、
  // 見出しの行には並べない（v0.1.2。AnalysisRegion）。見出しの右に並べていた間は、1280px で名前つきの文が 977px になり、
  // 見出しの右の 952px を超えて折り返した（Linux の Chromium、DejaVu Sans 12px。CI の run 49397553410）
  const staleComparison = stale.periods
    ? cmp.status === "ready"
      ? `${en ? "vs." : baselineName(cmp, locale)} ${rangeOf(cmp.range)}${stale.basis && basisName ? (en ? ` (${basisName})` : `（${basisName}）`) : ""}`
      : cmp.status === "none"
        ? en ? "No comparison" : "比較しない"
        : null
    : stale.basis && basisName
      ? en ? `Comparison method: ${basisName}` : `比較の方式：${basisName}`
      : null
  const staleSuffix = [staleComparison, stale.reason ? staleUnfairNote(ranges, inProgress, locale) : null].filter(Boolean).join(en ? " · " : " ・ ")
  const unfair = shown.reason ? null : unfairText
  // 最初の取得に失敗した後に示す、要求した比較の文（結果の条件と読まれない語。v0.1.2）。見出しの下の行より長くしない
  // （行と同じ場所に重ねて示し、下の条件の操作を動かさない）。時点の指標の比較の日は、日付だけを短く示す
  const pointShort =
    pointText && point?.status === "ready"
      ? en
        ? `point metrics ${dateText(day(fromKey(range.to)), locale)} vs. ${dateText(day(point.range.to), locale)}`
        : `時点の指標 ${dateText(day(fromKey(range.to)))} と ${dateText(day(point.range.to))}`
      : null
  const requestedParts = [basisText ? basisName : null, pointShort, unfair ? staleUnfairNote(ranges, inProgress, locale) : null].filter(Boolean)
  return {
    range,
    cmp,
    rangeOf,
    // 現在と比較の期間は、表示中のデータの期間が選んだ期間と異なる場合だけ示す
    sameAsSelected: shown.periods,
    methodText: [basisText, pointText].filter(Boolean).join(en ? " · " : " ・ "),
    // 公平でない理由は、選択の下に同じ理由を示していない場合だけ示す（表と指標は「比較できません」だけ）
    unfair,
    // 見出しに示した理由の短い形（見出しの下の行を要求した条件の大きさにした間に、更新中の表示に添える）
    unfairShort: unfair ? staleUnfairNote(ranges, inProgress, locale) : null,
    requestedText: requestedParts.length ? `${en ? "Requested: " : "要求した比較："}${requestedParts.join(en ? " · " : "・")}` : null,
    staleSuffix: staleSuffix || null,
  }
}

/**
 * pending：表示中の結果がない（最初の取得の前、最初の取得に失敗した後）か、条件を変えた再取得の間。shown は要求した条件の結果として求めたもの。
 * - loading：同じ大きさの Skeleton に、文を見えない状態で置く（場所を先に確保し、取得の後に下の条件の操作を動かさない）
 * - failed：Skeleton を残さない。要求した比較を、結果の条件と読まれない語で示す（「要求した比較：…」。v0.1.2）。
 *   見えない行と同じ格子に重ね、場所の大きさを最初の読み込みの間と同じに保つ（下の条件の操作と、領域の失敗の文と再試行を動かさない）
 * - refreshing：文を見せずに、要求した条件の行の大きさの場所を残す（表示中の結果の行の文は、更新中の表示に添える）
 */
function PeriodsLine({ shown, pending, locale = "ja" }: { shown: ReturnType<typeof shownComparisonOf>; pending?: "loading" | "failed" | "refreshing"; locale?: "ja" | "en" }) {
  const en = locale === "en"
  if (!shown) return null
  const { range, cmp, rangeOf, sameAsSelected, methodText, unfair, requestedText } = shown
  if (sameAsSelected && !methodText && !unfair) return null
  // 見えない文には、テストの識別子を付けない（取得の後の文と区別する）
  const testId = (id: string) => (pending ? undefined : id)
  const line = (
    <div className="flex flex-col gap-1 text-body" data-testid={testId("comparison-periods")}>
      {!sameAsSelected && <p data-testid={testId("comparison-periods-shown")}>
        <span className="font-semibold">{en ? "Current" : "現在"}</span> <span className="tabular-nums">{rangeOf({ from: fromKey(range.from), to: fromKey(range.to) })}</span>
        {cmp.status === "ready" ? (
          <>
            {" "}
            <span className="text-muted-foreground">{en ? "vs." : "と"}</span> <span className="font-semibold">{baselineName(cmp, locale)}</span> <span className="tabular-nums">{rangeOf(cmp.range)}</span>
          </>
        ) : cmp.status === "none" ? (
          <span className="text-muted-foreground">{en ? " (no comparison)" : "（比較しない）"}</span>
        ) : null}
      </p>}
      {methodText && <p className="text-caption text-muted-foreground">{methodText}</p>}
      {/* 公平でない比較の理由は、画面に 1 回だけ示す（選択の下に示していない場合だけ、ここに示す） */}
      {unfair && (
        <p className="text-ui font-medium" data-testid={testId("comparison-unfair")}>
          {unfair}
        </p>
      )}
    </div>
  )
  if (pending === "failed") {
    // 場所の大きさは、見えない行（最初の読み込みの間の Skeleton と同じ）で決め、要求した比較の文をその上に重ねる。
    // 文が長い場合も場所を広げず、収まらない部分は見せない（読み上げでは全文を読む）
    return (
      <div className="relative min-w-0" data-testid="comparison-periods-failed">
        <div aria-hidden="true" className="invisible w-fit max-w-full">
          {line}
        </div>
        {requestedText && (
          <p className="absolute inset-0 min-w-0 overflow-hidden text-caption text-muted-foreground" data-slot="comparison-periods-unloaded">
            {requestedText}
          </p>
        )}
      </div>
    )
  }
  if (pending === "refreshing") {
    return (
      <div aria-hidden="true" className="invisible w-fit max-w-full" data-testid="comparison-periods-refreshing">
        {line}
      </div>
    )
  }
  if (pending === "loading") return <Skeleton className="w-fit max-w-full rounded-sm">{line}</Skeleton>
  return line
}

const englishBasisNames: Record<string, string> = { calendar: "calendar period", "elapsed-days": "same elapsed days", "elapsed-time": "same elapsed time", weekday: "same weekdays", "business-days": "same business days", "point-in-time": "same point in time" }

const fromKey = (d: string) => fromDateString(d)!

function resultOf(current: number | null, baseline: number | null, comparison: ComparisonRange, ratio: boolean): ComparisonResult {
  return compareValues({
    current: { status: "ready", value: current },
    baseline: comparison.status === "ready" ? { status: "ready", value: baseline } : undefined,
    kind: ratio ? "ratio" : "amount",
  })
}

function KeyDifferences<M extends string, F extends AnalyticsFilterValues>({ data, metrics, noComparison, locale = "ja" }: { data: ComparisonSummaryData<M, F>; metrics: readonly AnalyticsMetricSpec<M>[]; noComparison: boolean; locale?: "ja" | "en" }) {
  const en = locale === "en"
  return (
    <div className="flex flex-col gap-6">
      {noComparison && <p className="text-ui text-muted-foreground">{en ? "Select a comparison period to see differences." : "比較の対象を選ぶと、差を示します。"}</p>}
      <MetricGroup>
        {data.rows.map((r) => {
          const m = metrics.find((x) => x.id === r.metric)
          if (!m) return null
          const ratio = m.format.style === "ratio"
          const name = baselineName(r.comparison, locale)
          const format = pairFormat(m.format, r.current, r.baseline)
          return (
            <Metric
              key={r.metric}
              label={m.label}
              size="secondary"
              value={{ status: "ready", value: r.current }}
              format={format}
              comparison={
                noComparison || r.comparison.status !== "ready" ? undefined : unfairReason(r.comparison) ? (
                  <Incomparable label={comparisonShort(r.comparison.mode, locale)} baseline={name ? en ? `(${name} ${fmt(r.baseline, format)})` : `（${name} ${fmt(r.baseline, format)}）` : undefined} data-testid={`comparison-key-${r.metric}`} locale={locale} />
                ) : (
                  <ComparisonValue
                    result={resultOf(r.current, r.baseline, r.comparison, ratio)}
                    label={comparisonShort(r.comparison.mode, locale)}
                    baseline={name ? `${name} ${fmt(r.baseline, format)}` : undefined}
                    direction={m.direction}
                    kind={ratio ? "ratio" : "amount"}
                    format={format}
                    show={ratio ? "points" : "auto"}
                    data-testid={`comparison-key-${r.metric}`}
                  />
                )
              }
              // 時点の値であること（比べる日）は、詳細表の指標の列（「時点の値（2026/10/31）」）で示し、指標ごとには繰り返さない
              data-testid={`comparison-metric-${r.metric}`}
            />
          )
        })}
      </MetricGroup>
    </div>
  )
}

function SeriesContent<M extends string, F extends AnalyticsFilterValues, D extends string>({
  data,
  spec,
  view,
  link,
  showTarget,
  locale = "ja",
}: {
  data: ComparisonSeriesData<M, F>
  spec: AnalyticsMetricSpec<M>
  view: "chart" | "table"
  link: (request: DrillRequest<M, F, D>) => LinkProps | null
  showTarget: boolean
  locale?: "ja" | "en"
}) {
  const en = locale === "en"
  const name = baselineName(data.comparison, locale)
  const filters = data.applied.filters
  const target = showTarget ? (data.target ?? null) : null
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <TrendChart
        title={en ? `${spec.label} trend` : `${spec.label}の推移`}
        locale={locale}
        format={spec.format}
        view={view}
        zeroBased={spec.kind !== "point"}
        baselineName={name}
        target={target}
        description={en ? [spec.definition, spec.kind === "point" ? " Values are taken at the end of each interval." : "", name ? ` The ${name} line shows values for matching intervals.` : ""].join("") : [`${spec.definition}。`, spec.kind === "point" ? "区間の最終日の値です。" : "", name ? `${name}の線は、同じ位置の区間の値です。` : ""].join("")}
        rows={data.rows
          .filter((r) => r.current)
          .map((r) => ({
            key: r.key,
            label: r.current!.label,
            fullLabel: r.current!.fullLabel,
            current: r.current!.value,
            status: r.current!.status,
            partial: r.current!.partial,
            ...(data.comparison.status === "ready" ? { baseline: r.baseline?.value ?? null, baselineLabel: r.baseline?.fullLabel ?? null } : {}),
            comparable: r.comparable,
            reason: r.reason,
            drill: link({ metric: data.metric, range: { from: r.current!.from, to: r.current!.to }, filters, member: null }),
            drillBaseline: r.baseline ? link({ metric: data.metric, range: { from: r.baseline.from, to: r.baseline.to }, filters, member: null }) : null,
          }))}
        testId="comparison-series-content"
      />
      {/* 比べられない区間の数と理由の文は置かない。集計の途中の区間は、凡例と点線で示し、指標は「比較できません」を示す。
          区間ごとの理由は、表の表示（グラフの隣の切り替え）の各行に示す */}
    </div>
  )
}

/**
 * 主要な差の読み込み中の場所。要求で決まる部分（指標の並び、比較の行）を、読み込みの後と同じ大きさで確保する（v0.1.2）。
 * 比較の行は、指標の比較期間（comparisonOf：取得と同じ comparisonFor）から作る。
 * 上の領域の読み込みの後に、下の領域（deferred）のエラーと再試行を動かさない。値の幅による比較の文の折り返しは、読み込みの前に分からない
 */
function KeyDifferencesPending<M extends string>({ metrics, noComparison, comparisonOf, locale = "ja" }: { metrics: readonly AnalyticsMetricSpec<M>[]; noComparison: boolean; comparisonOf: (kind: AnalyticsMetricSpec["kind"]) => ComparisonRange; locale?: "ja" | "en" }) {
  const en = locale === "en"
  return (
    <div className="flex flex-col gap-6" data-slot="key-differences-pending">
      {noComparison && <p className="text-ui text-muted-foreground">{en ? "Select a comparison period to see differences." : "比較の対象を選ぶと、差を示します。"}</p>}
      <MetricGroup>
        {metrics.map((m) => {
          const cmp = comparisonOf(m.kind)
          return (
            <Metric
              key={m.id}
              label={m.label}
              size="secondary"
              value={{ status: "loading" }}
              format={m.format}
              comparison={!noComparison && cmp.status === "ready" ? <ComparisonPlaceholder spec={m} comparison={cmp} locale={locale} /> : undefined}
            />
          )
        })}
      </MetricGroup>
    </div>
  )
}

/** 比較の差のセル（表の中）。理由の長い文は、見出しの近くに 1 回だけ示す */
function DiffCell({ current, baseline, comparison, spec, label, locale = "ja" }: { current: number | null; baseline: number | null; comparison: ComparisonRange; spec: AnalyticsMetricSpec; label: string; locale?: "ja" | "en" }) {
  const ratio = spec.format.style === "ratio"
  if (unfairReason(comparison)) return <Incomparable label={<span className="sr-only">{label}</span>} locale={locale} />
  return (
    <ComparisonValue
      label={<span className="sr-only">{label}</span>}
      result={resultOf(current, baseline, comparison, ratio)}
      direction={spec.direction}
      kind={ratio ? "ratio" : "amount"}
      format={pairFormat(spec.format, current, baseline)}
      show={ratio ? "points" : "auto"}
    />
  )
}

function BreakdownTable<M extends string, F extends AnalyticsFilterValues, D extends string>({ data, spec, link, locale = "ja" }: { data: ComparisonBreakdownData<M, F, D>; spec: AnalyticsMetricSpec<M>; link: (request: DrillRequest<M, F, D>) => LinkProps | null; locale?: "ja" | "en" }) {
  const en = locale === "en"
  const name = baselineName(data.comparison, locale)
  const range = data.applied.range
  if (data.rows.length === 0) return <p className="text-ui text-muted-foreground">{en ? "No segments are available for these conditions." : "この条件で表示できる区分はありません。"}</p>
  return (
    <TableScrollArea className="max-w-full" data-scroll-key="comparison-breakdown" data-testid="comparison-breakdown-table">
      <Table>
        <TableCaption className="sr-only">{en ? `${spec.label} by segment` : `${spec.label}の分類別の差`}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{en ? "Segment" : "区分"}</TableHead>
            <TableHead align="right">{en ? "Current" : "現在"}</TableHead>
            {name && <TableHead align="right">{en ? "Difference" : "差"}</TableHead>}
            {name && <TableHead align="right">{name}</TableHead>}
            <TableHead>{en ? "Details" : "明細"}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.rows.map((r) => {
            const drill = range ? link({ metric: data.metric, range, filters: data.applied.filters, member: { dimension: data.dimension, keys: r.members } }) : null
            const format = pairFormat(spec.format, r.current, r.baseline)
            const label = r.other ? en ? `${r.label} (${r.members.length} segments)` : `${r.label}（${r.members.length}区分）` : r.label
            return (
              <TableRow key={r.key} data-row-key={r.key}>
                <TableCell className="min-w-28 font-medium">{label}</TableCell>
                <TableCell align="right" className="whitespace-nowrap">
                  <ValueText value={r.current} format={format} missingLabel={en ? "No data" : undefined} />
                </TableCell>
                {name && (
                  <TableCell align="right" className="min-w-36">
                    <DiffCell current={r.current} baseline={r.baseline} comparison={data.comparison} spec={spec} label={en ? `Difference from ${name}` : `${name}との差`} locale={locale} />
                  </TableCell>
                )}
                {name && (
                  <TableCell align="right" className="whitespace-nowrap text-muted-foreground">
                    <ValueText value={r.baseline} format={format} missingLabel={en ? "No data" : undefined} />
                  </TableCell>
                )}
                <TableCell>
                  {drill && (
                    <DrillDownLink origin={`breakdown:${r.key}`} href={drill.href} onClick={drill.onClick} showIcon={false} className="text-caption">
                      {en ? `${r.label} details` : `${r.label}の明細`}
                    </DrillDownLink>
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </TableScrollArea>
  )
}

/** 増減の内訳。期首 → 種類ごとの増減 → 期末を表で示す（Waterfall のグラフにしない）。同じ列の表記をそろえる（省略しない） */
function BridgeTable<F extends AnalyticsFilterValues>({ data, locale = "ja" }: { data: ChangeBridgeData<F>; locale?: "ja" | "en" }) {
  const en = locale === "en"
  const format = { ...data.format, notation: "standard" as const }
  const signed = (v: number, sign: 1 | -1) => (v === 0 ? fmt(0, format) : `${sign > 0 ? "+" : "−"}${fmt(Math.abs(v), format)}`)
  return (
    <TableScrollArea className="max-w-full" data-testid="comparison-bridge-table">
      <Table density="compact" className="max-w-xl">
        <TableCaption className="sr-only">{data.label}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{en ? "Item" : "項目"}</TableHead>
            <TableHead align="right">{data.valueLabel}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell className="font-medium">{en ? "Start of period (" : "期首（"}{data.applied.range ? dateText(prevDay(data.applied.range.from), locale) : "—"}{en ? ")" : "）"}</TableCell>
            <TableCell align="right">
              <ValueText value={data.start} format={format} />
            </TableCell>
          </TableRow>
          {data.items.map((i) => (
            <TableRow key={i.key} data-row-key={i.key}>
              <TableCell>{i.label}</TableCell>
              <TableCell align="right" className="tabular-nums">
                {signed(i.value, i.sign)}
              </TableCell>
            </TableRow>
          ))}
          <TableRow>
            <TableCell className="font-medium">{en ? "End of period (" : "期末（"}{data.applied.range ? dateText(data.applied.range.to, locale) : "—"}{en ? ")" : "）"}</TableCell>
            <TableCell align="right" className="font-medium">
              <ValueText value={data.end} format={format} />
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </TableScrollArea>
  )
}

const prevDay = (d: string) => {
  const x = fromKey(d)
  return day(new Date(x.getFullYear(), x.getMonth(), x.getDate() - 1))
}

/** 指標ごとの比較の表。列の順は、分類別の差の表と同じ（現在 → 差 → 比較期間）。狭い画面でも、差が現在の隣に見える */
function DetailedTable<M extends string, F extends AnalyticsFilterValues, D extends string>({
  data,
  metrics,
  link,
  showTarget,
  noComparison,
  locale = "ja",
}: {
  data: ComparisonSummaryData<M, F>
  metrics: readonly AnalyticsMetricSpec<M>[]
  link: (request: DrillRequest<M, F, D>) => LinkProps | null
  showTarget: boolean
  noComparison: boolean
  locale?: "ja" | "en"
}) {
  const en = locale === "en"
  const range = data.applied.range
  return (
    <TableScrollArea className="max-w-full" data-scroll-key="comparison-detail-table" data-testid="comparison-detail-table">
      <Table>
        <TableCaption className="sr-only">{en ? "Comparison by metric" : "指標ごとの比較"}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{en ? "Metric" : "指標"}</TableHead>
            <TableHead align="right">{en ? "Current" : "現在"}</TableHead>
            {!noComparison && <TableHead align="right">{en ? "Difference" : "差"}</TableHead>}
            {!noComparison && <TableHead align="right">{en ? "Comparison period" : "比較期間"}</TableHead>}
            {showTarget && <TableHead align="right">{en ? "Target" : "目標"}</TableHead>}
            {showTarget && <TableHead>{en ? "Difference from target" : "目標との差"}</TableHead>}
            <TableHead>{en ? "Details" : "明細"}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.rows.map((r) => {
            const m = metrics.find((x) => x.id === r.metric)
            if (!m) return null
            const ratio = m.format.style === "ratio"
            const cmp = r.comparison
            const format = pairFormat(m.format, r.current, r.baseline, r.target)
            const current = range ? link({ metric: r.metric, range, filters: data.applied.filters, member: null }) : null
            const baseline = cmp.status === "ready" ? link({ metric: r.metric, range: { from: day(cmp.range.from), to: day(cmp.range.to) }, filters: data.applied.filters, member: null }) : null
            return (
              <TableRow key={r.metric} data-row-key={r.metric}>
                <TableCell className="min-w-32 font-medium">
                  {m.label}
                  {/* 時点の値は、比べる日を示す（比較期間の列の日付と合わせて、2 つの日を表で確かめられる） */}
                  <span className="block text-caption font-normal text-muted-foreground">{m.kind === "point" ? range ? en ? `Point-in-time value (${dateText(range.to, locale)})` : `時点の値（${dateText(range.to)}）` : en ? "Point-in-time value (last day)" : "時点の値（期間の最終日）" : m.kind === "ratio" ? en ? "Rate" : "率" : en ? "Period total" : "期間の合計"}</span>
                </TableCell>
                <TableCell align="right" className="whitespace-nowrap">
                  <ValueText value={r.current} format={format} />
                </TableCell>
                {!noComparison && (
                  <TableCell align="right" className="min-w-40" data-testid={`comparison-diff-${r.metric}`}>
                    {cmp.status === "ready" ? <DiffCell current={r.current} baseline={r.baseline} comparison={cmp} spec={m} label={en ? "Difference from comparison period" : "比較期間との差"} locale={locale} /> : <TableNoValue label={en ? "No comparison period" : "比較期間がありません"} />}
                  </TableCell>
                )}
                {!noComparison && (
                  <TableCell align="right" className="whitespace-nowrap text-muted-foreground">
                    {cmp.status === "ready" ? <ValueText value={r.baseline} format={format} missingLabel={en ? "No data" : undefined} /> : <TableNoValue label={en ? "No comparison period" : "比較期間がありません"} />}
                    {cmp.status === "ready" && <span className="block text-caption">{describeRange(cmp.range, en ? "en-US" : undefined)}</span>}
                  </TableCell>
                )}
                {showTarget && (
                  <TableCell align="right" className="whitespace-nowrap text-muted-foreground" data-testid={`comparison-target-${r.metric}`}>
                    {r.target === undefined ? <TableNoValue label={en ? "No target for this metric" : "目標の設定がない指標"} /> : r.target === null ? <span className="text-caption">{en ? "Not set" : "未設定"}</span> : fmt(r.target, format)}
                  </TableCell>
                )}
                {showTarget && (
                  <TableCell className="min-w-40">
                    {r.target !== undefined && r.target !== null ? (
                      <ComparisonValue
                        label={<span className="sr-only">{en ? "Difference from target" : "目標との差"}</span>}
                        result={compareValues({ current: { status: "ready", value: r.current }, baseline: { status: "ready", value: r.target }, kind: ratio ? "ratio" : "amount" })}
                        direction={m.direction}
                        kind={ratio ? "ratio" : "amount"}
                        format={format}
                        show={ratio ? "points" : "difference"}
                        evaluationLabel="always"
                      />
                    ) : null}
                  </TableCell>
                )}
                <TableCell>
                  <span className="flex flex-wrap gap-x-4 gap-y-1">
                    {current && (
                      <DrillDownLink origin={`table:${r.metric}`} href={current.href} onClick={current.onClick} showIcon={false} className="text-caption">
                        <span className="sr-only">{en ? `${m.label} ` : `${m.label}の`}</span>{en ? "Current" : "現在"}<span className="sr-only">{en ? " details" : "の明細"}</span>
                      </DrillDownLink>
                    )}
                    {baseline && (
                      <DrillDownLink origin={`table-baseline:${r.metric}`} href={baseline.href} onClick={baseline.onClick} showIcon={false} className="text-caption text-muted-foreground">
                        <span className="sr-only">{en ? `${m.label} ` : `${m.label}の`}</span>
                        {baselineName(cmp, locale)}
                        <span className="sr-only">{en ? " details" : "の明細"}</span>
                      </DrillDownLink>
                    )}
                  </span>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </TableScrollArea>
  )
}

export { ComparisonReport }
export type { ChangeBridgeData, ComparisonBreakdownData, ComparisonReportProps, ComparisonSeriesData, ComparisonSummaryData, ComparisonSummaryRow }
