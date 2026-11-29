"use client"

import * as React from "react"
import type { RowData } from "@tanstack/react-table"

import { DataTableAppliedFilters } from "@/components/ui/data-table"
import { toDateString } from "@/lib/date"
import { GranularitySelect } from "@/patterns/analysis-controls"
import type { ComparisonMode, ComparisonRange, Granularity, PeriodContext, RelativePeriodId } from "@/patterns/analysis-period"
import { useCrossFilter } from "@/patterns/analysis-query"
import { AnalysisRegion, AnalysisScopeNote } from "@/patterns/analysis-region"
import { compareValues } from "@/patterns/comparison"
import { DataRegionError } from "@/patterns/data-states"
import { DrillDownLink, type AnalysisPosition } from "@/patterns/drill-down"
import { ComparisonValue, Metric, MetricDefinition, MetricGroup } from "@/patterns/metric"
import { PageHeader, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { SectionStack } from "@/patterns/section-layout"
import { ViewSwitcher } from "@/patterns/view-switcher"

import { AnalyticsConditions, AppliedConditionsText, BreakdownBars, DetailTable, Incomparable, RegionSelect, TrendChart, useLeaveLink, usePageRestore } from "./analytics-parts"
import { baselineName, comparisonShort, dateText, fmt, includesToday, pairFormat, regionError, unfairNote, unfairReason, type AnalysisController, type AnalyticsFilterField, type AnalyticsFilterValues, type AnalyticsMetricSpec, type AppliedConditions, type BreakdownGroup, type DetailColumn, type DrillRequest, type Freshness, type LinkProps, type RegionState, type SeriesPoint } from "./analytics-format"

// Flow Design Pages / Analytics / Analysis Overview（分析の概要）
// 原因と根拠を確かめる画面。考える順：主要な指標 → 推移 → 内訳 → 明細と次の操作。定義は docs/web/pages/analysis-overview.md。
//
// - Dashboard は状況の把握、この画面は原因の分析。指標は 3〜5 個に絞る（製品が metrics で渡す）。
// - ページ全体の条件（期間、比較、絞り込み）は見出しの下に置く。領域だけの操作（指標、集計単位、表示の方式、内訳の区分）は、
//   その領域の見出しの右に置く。期間、集計単位、比較、内訳の区分、指標、表示の方式を、1 つの操作に混ぜない。
// - 内訳の区分を選ぶと、推移と明細を絞り込む（Cross-filtering。選択元の内訳と主要な指標には適用しない）。
//   明細へ進むリンク（Drill-down）は、選択とは別の操作にする。
// - 領域ごとに、読み込み、再取得、失敗を示す（1 つの領域の失敗で、ほかの領域を隠さない）。
// - 値は、製品の応答（実際に集計した期間と条件）だけを示す。欠損は「—」（データなし）で、0 と区別する。
//
// この Page が持たないもの（製品の責務）：取得、URL への同期、ルーター、権限の判断、指標の計算、「その他」の値の再集計。

/** 主要な指標の値。comparisons は、集計に使った比較期間（default：累積の指標と率、point：時点の指標） */
type OverviewSummaryData<M extends string, F extends AnalyticsFilterValues> = {
  applied: AppliedConditions<F>
  values: Partial<Record<M, number | null>>
  /** 比較期間の値。比較しない場合は null */
  baseline: Partial<Record<M, number | null>> | null
  /** 率の分母（期間の初日の前日の件数） */
  bases?: Partial<Record<M, number | null>>
  comparisons: { default: ComparisonRange; point: ComparisonRange }
}

/** 推移。granularity は、実際に集計した単位（再取得の間の条件の文に使う） */
type OverviewTrendData<M extends string, F extends AnalyticsFilterValues> = { applied: AppliedConditions<F>; metric: M; granularity: Granularity; points: SeriesPoint[] }

/** 内訳。groups は、製品が Registry の groupOther でまとめた区分。comparison は、baseline の比較期間 */
type OverviewBreakdownData<M extends string, F extends AnalyticsFilterValues, D extends string> = {
  applied: AppliedConditions<F>
  metric: M
  dimension: D
  groups: BreakdownGroup[]
  comparison: ComparisonRange
}

/**
 * 明細の一部（並び順の上位）。total：閲覧できる明細の件数。hiddenCount：閲覧の権限がないために含めなかった件数
 * （製品の方針で公開しない場合は null）。value：同じ条件の指標の値
 */
type OverviewDetailsData<M extends string, F extends AnalyticsFilterValues, R> = {
  applied: AppliedConditions<F>
  metric: M
  rows: R[]
  total: number
  hiddenCount: number | null
  value: number | null
}

type AnalysisOverviewProps<M extends string, F extends AnalyticsFilterValues, D extends string, R extends RowData> = {
  title: string
  /** 見出しの補足（模擬のデータであることなど）。製品の説明の文は置かない */
  description?: React.ReactNode
  analysis: AnalysisController<F>
  context: PeriodContext
  /** 集計できる最初の日。これより前を含む期間の値は欠損になる */
  dataStart?: Date
  periodPresets: readonly RelativePeriodId[]
  comparisonOptions: readonly ComparisonMode[]
  /** 製品が提供する集計単位（時間別を提供しない場合など）。選択肢はこの中から、期間に対して使えるものだけ */
  granularityOptions: readonly Granularity[]
  filterFields: readonly AnalyticsFilterField<keyof F & string>[]
  /** 主要な指標（3〜5 個）。最初の指標を、分析の中心の指標にする */
  metrics: readonly AnalyticsMetricSpec<M>[]
  /** 推移、内訳、明細に示す指標 */
  metric: M
  onMetricChange: (metric: M) => void
  dimensions: readonly { value: D; label: string }[]
  dimension: D
  onDimensionChange: (dimension: D) => void
  view: "chart" | "table"
  onViewChange: (view: "chart" | "table") => void
  /** 内訳の選択（Registry の useCrossFilter）。推移（"trend"）と明細（"details"）に適用する */
  crossFilter: ReturnType<typeof useCrossFilter>
  summary: RegionState<OverviewSummaryData<M, F>>
  trend: RegionState<OverviewTrendData<M, F>>
  breakdown: RegionState<OverviewBreakdownData<M, F, D>>
  details: RegionState<OverviewDetailsData<M, F, R>>
  detailColumns: readonly DetailColumn<R>[]
  detailRowKey: (row: R) => string
  /** 上位の明細の並び順の名前（「解約日の新しい順」）。製品が並び順を決める */
  detailOrder: string
  /** 製品が URL などから条件を読み取ったときに、外した値の知らせ */
  notice?: string | null
  freshness: Freshness | null
  /** 明細へ進むリンク。明細を閲覧する権限がない場合は null（リンクを置かない） */
  drillLink: (request: DrillRequest<M, F, D>) => LinkProps | null
  /** 同じ条件の期間の比較（Comparison Report）へのリンク */
  comparisonLink?: LinkProps | null
  /** 戻ったときに復元する位置（製品が、戻る操作のときだけ渡す） */
  restore?: AnalysisPosition | null
  onRestored?: () => void
  /** 明細へ進む直前の位置（製品が、履歴の項目に記録する） */
  onLeave?: (position: AnalysisPosition) => void
  scrollElement?: () => HTMLElement | null
}

const BREAKDOWN_SOURCE = "breakdown"
const viewOptions = [
  { value: "chart" as const, label: "グラフ" },
  { value: "table" as const, label: "表" },
]

function AnalysisOverview<M extends string, F extends AnalyticsFilterValues, D extends string, R extends RowData>({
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
  crossFilter,
  summary,
  trend,
  breakdown,
  details,
  detailColumns,
  detailRowKey,
  detailOrder,
  notice,
  freshness,
  drillLink,
  comparisonLink,
  restore,
  onRestored,
  onLeave,
  scrollElement,
}: AnalysisOverviewProps<M, F, D, R>) {
  const root = React.useRef<HTMLDivElement>(null)
  const leave = useLeaveLink({ root, onLeave, scrollElement })
  const link = (request: DrillRequest<M, F, D>) => {
    const l = drillLink(request)
    return l ? leave(l) : null
  }
  const settled = (s: RegionState<unknown>) => s.status === "ready" || s.status === "error"
  usePageRestore({ restore, ready: [summary, trend, breakdown, details].every(settled), root, scrollElement, onRestored })

  const spec = metrics.find((m) => m.id === metric) ?? metrics[0]
  const selection = crossFilter.selection
  const dimensionLabel = (d: string) => dimensions.find((x) => x.value === d)?.label ?? d
  const selectionNote = selection ? `${dimensionLabel(selection.field)}：${selection.label}（内訳で選択）` : null
  const period = analysis.period
  const outOfRange = period.status === "ready" && dataStart !== undefined && period.range.from.getTime() < dataStart.getTime()
  // 内訳の選択を解除すると、解除の Chip はなくなる。フォーカスを、選んでいた区分の行へ戻す（body に残さない）
  const clearSelection = () => {
    const key = selection?.value
    crossFilter.clear()
    requestAnimationFrame(() => {
      const active = document.activeElement
      if (active && active !== document.body && active.isConnected) return
      root.current?.querySelector<HTMLElement>(`[data-slot="breakdown-bars"] li[data-key="${CSS.escape(key ?? "")}"] button`)?.focus()
    })
  }
  const comparison = comparisonLink ? leave(comparisonLink) : null
  const trendSpec = metrics.find((m) => m.id === trend.data?.metric) ?? spec

  return (
    <PageLayout width="wide" data-testid="analysis-overview">
      <div ref={root} className="flex min-w-0 flex-col gap-8">
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>{title}</PageHeaderTitle>
            {description && <PageHeaderDescription>{description}</PageHeaderDescription>}
            <AppliedConditionsText applied={summary.data?.applied} fields={filterFields} freshness={freshness} data-testid="overview-applied" />
          </PageHeaderContent>
        </PageHeader>

        <AnalyticsConditions analysis={analysis} context={context} presets={periodPresets} comparisonOptions={comparisonOptions} fields={filterFields} min={dataStart} notice={notice} />

        {analysis.status === "invalid" ? (
          <DataRegionError variant="warning" title="分析の条件が正しくありません" description={analysis.invalidReason ?? undefined} data-testid="overview-invalid" />
        ) : (
          <>
            {outOfRange && (
              <DataRegionError
                variant="warning"
                title="期間に、集計できる範囲の外の日が含まれます"
                description={`集計できるのは ${dateText(toDateString(dataStart!))}〜${dateText(toDateString(context.today))} です。範囲の外を含む期間の合計と率は「—」（データなし）と示し、0 として数えません。`}
                data-testid="overview-out-of-range"
              />
            )}
            <SectionStack spacing="section">
              <SummaryRegion metrics={metrics} summary={summary} analysis={analysis} context={context} link={link} selectionNote={selectionNote} comparisonLink={comparison} />

              <AnalysisRegion
                title={`${spec.label}の推移`}
                divider
                status={trend.status}
                staleLabel={trend.staleLabel}
                error={regionError(trend, "推移を取得できませんでした")}
                conditions={selectionNote ? <AnalysisScopeNote>{selectionNote}</AnalysisScopeNote> : null}
                actions={
                  <>
                    <RegionSelect label="指標" value={metric} options={metrics.map((m) => ({ value: m.id, label: m.label }))} onChange={onMetricChange} testId="overview-metric" />
                    <GranularitySelect value={analysis.granularity} onValueChange={analysis.setGranularity} options={analysis.granularities} shown={granularityOptions} />
                    <div className="flex flex-col gap-1">
                      <span className="text-caption text-muted-foreground" aria-hidden="true">
                        表示
                      </span>
                      <ViewSwitcher label="推移の表示" value={view} onValueChange={onViewChange} options={viewOptions} data-testid="overview-view" />
                    </div>
                  </>
                }
                data-testid="overview-trend"
              >
                {trend.data && (
                  <TrendChart
                    // 表示中のデータの指標の書式で描く（指標を変えた直後の再取得の間に、前の指標の値を新しい指標の書式で描かない）
                    title={`${trendSpec.label}の推移`}
                    format={trendSpec.format}
                    view={view}
                    zeroBased={trendSpec.kind !== "point"}
                    description={`${trendSpec.definition}。`}
                    rows={trend.data.points.map((p) => ({
                      key: p.key,
                      label: p.label,
                      fullLabel: p.fullLabel,
                      current: p.value,
                      status: p.status,
                      partial: p.partial,
                      drill: link({ metric: trend.data!.metric, range: { from: p.from, to: p.to }, filters: trend.data!.applied.filters, member: null }),
                    }))}
                    testId="overview-trend-content"
                  />
                )}
              </AnalysisRegion>

              <AnalysisRegion
                title={`${spec.label}の内訳`}
                divider
                description="区分を選ぶと、推移と明細をその区分で絞り込みます。主要な指標は変わりません。"
                status={breakdown.status}
                staleLabel={breakdown.staleLabel}
                error={regionError(breakdown, "内訳を取得できませんでした")}
                conditions={selection && <DataTableAppliedFilters filters={[{ id: "cross", label: dimensionLabel(selection.field), value: selection.label, onRemove: clearSelection }]} />}
                actions={<RegionSelect label="区分" value={dimension} options={dimensions} onChange={onDimensionChange} testId="overview-dimension" />}
                data-testid="overview-breakdown"
              >
                {breakdown.data && (
                  <BreakdownContent
                    data={breakdown.data}
                    spec={metrics.find((m) => m.id === breakdown.data!.metric) ?? spec}
                    crossFilter={crossFilter}
                    // 再取得の間と、区分を切り替えた直後（前の区分の棒が残っている間）は、選択を受け付けない
                    selectDisabled={breakdown.status !== "ready" || breakdown.data.dimension !== dimension}
                    link={link}
                  />
                )}
              </AnalysisRegion>

              <AnalysisRegion
                title={`${spec.label}の明細`}
                divider
                status={details.status}
                staleLabel={details.staleLabel}
                error={regionError(details, "明細を取得できませんでした")}
                conditions={selectionNote ? <AnalysisScopeNote>{selectionNote}</AnalysisScopeNote> : null}
                data-testid="overview-details"
              >
                {details.data && <DetailsContent data={details.data} spec={metrics.find((m) => m.id === details.data!.metric) ?? spec} columns={detailColumns} rowKey={detailRowKey} order={detailOrder} link={link} status={details.status} />}
              </AnalysisRegion>
            </SectionStack>
          </>
        )}
      </div>
    </PageLayout>
  )
}

function SummaryRegion<M extends string, F extends AnalyticsFilterValues, D extends string>({
  metrics,
  summary,
  analysis,
  context,
  link,
  selectionNote,
  comparisonLink,
}: {
  metrics: readonly AnalyticsMetricSpec<M>[]
  summary: RegionState<OverviewSummaryData<M, F>>
  analysis: AnalysisController<F>
  context: PeriodContext
  link: (request: DrillRequest<M, F, D>) => LinkProps | null
  selectionNote: string | null
  comparisonLink: LinkProps | null
}) {
  const s = summary.data
  const st = summary.status
  // 公平でない比較の理由は、ここに 1 回だけ示す（指標ごとには短い文）
  const note = s ? unfairNote({ cumulative: s.comparisons.default, point: s.comparisons.point }, includesToday(s.applied.range, context)) : null
  return (
    <AnalysisRegion
      title="主要な指標"
      status={st}
      staleLabel={summary.staleLabel}
      error={regionError(summary, "主要な指標を取得できませんでした")}
      conditions={
        <>
          {note && (
            <AnalysisScopeNote kind="override" data-testid="overview-unfair">
              {note}
            </AnalysisScopeNote>
          )}
          {selectionNote && <AnalysisScopeNote>内訳の選択は、主要な指標には適用していません</AnalysisScopeNote>}
        </>
      }
      data-testid="overview-summary"
    >
      {/* 取得できない（権限を確認できない場合を含む）間は、指標を並べない（理由は領域の見出しの下に 1 回だけ） */}
      {!(st === "error" && !s) && (
        <MetricGroup>
          {metrics.map((m) => {
            const value = st === "error" ? null : s?.values[m.id]
            // 表示中の結果の比較期間（再取得の間も、表示している値の比較期間で示す）
            const cmp = s ? (m.kind === "point" ? s.comparisons.point : s.comparisons.default) : analysis.comparison
            const showCmp = cmp.status === "ready" && s?.baseline
            const ratio = m.format.style === "ratio"
            const baseline = showCmp ? (s!.baseline![m.id] ?? null) : null
            const format = pairFormat(m.format, value, baseline)
            const result = compareValues({
              current: !s ? { status: "loading" } : { status: "ready", value: value ?? null },
              baseline: showCmp ? { status: "ready", value: baseline } : undefined,
              kind: ratio ? "ratio" : "amount",
            })
            const unfair = Boolean(unfairReason(cmp))
            const range = s?.applied.range
            const drill = range ? link({ metric: m.id, range, filters: s!.applied.filters, member: null }) : null
            const base = s?.bases?.[m.id]
            return (
              <Metric
                key={m.id}
                label={m.label}
                value={st === "error" ? { status: "unavailable" } : !s ? { status: "loading" } : { status: "ready", value: value ?? null }}
                format={format}
                definition={
                  <MetricDefinition label={m.label}>
                    <p>
                      {m.definition}
                      {m.kind === "point" ? "（期間の最終日の値）" : ""}。
                    </p>
                    {m.baseLabel && base !== undefined && (
                      <p className="tabular-nums">
                        {m.baseLabel}：{fmt(base, m.baseFormat ?? {})}
                      </p>
                    )}
                  </MetricDefinition>
                }
                comparison={
                  showCmp && cmp.status === "ready" && unfair ? (
                    <Incomparable label={comparisonShort(cmp.mode)} baseline={`（${baselineName(cmp) ?? ""} ${fmt(baseline, format)}）`} data-testid={`overview-comparison-${m.id}`} />
                  ) : showCmp && cmp.status === "ready" ? (
                    <ComparisonValue
                      result={result}
                      label={comparisonShort(cmp.mode)}
                      baseline={`${baselineName(cmp) ?? ""} ${fmt(baseline, format)}`}
                      direction={m.direction}
                      kind={ratio ? "ratio" : "amount"}
                      format={format}
                      show={ratio ? "points" : "auto"}
                      data-testid={`overview-comparison-${m.id}`}
                    />
                  ) : undefined
                }
                note={showCmp && m.kind === "point" && cmp.status === "ready" ? `比較：${dateText(toDateString(cmp.range.to))}時点` : undefined}
                action={
                  drill && (
                    <DrillDownLink origin={`metric:${m.id}`} href={drill.href} onClick={drill.onClick} className="text-caption">
                      <span className="sr-only">{m.label}の</span>明細を見る
                    </DrillDownLink>
                  )
                }
                data-testid={`overview-metric-${m.id}`}
              />
            )
          })}
        </MetricGroup>
      )}
      {comparisonLink && (
        <div className="mt-8">
          <DrillDownLink origin="summary:comparison" href={comparisonLink.href} onClick={comparisonLink.onClick} data-testid="overview-comparison-link">
            同じ条件で期間を比較する
          </DrillDownLink>
        </div>
      )}
    </AnalysisRegion>
  )
}

function BreakdownContent<M extends string, F extends AnalyticsFilterValues, D extends string>({
  data,
  spec,
  crossFilter,
  selectDisabled,
  link,
}: {
  data: OverviewBreakdownData<M, F, D>
  spec: AnalyticsMetricSpec<M>
  crossFilter: ReturnType<typeof useCrossFilter>
  selectDisabled: boolean
  link: (request: DrillRequest<M, F, D>) => LinkProps | null
}) {
  const range = data.applied.range
  if (data.groups.length === 0) return <p className="text-ui text-muted-foreground">この条件で表示できる区分はありません。</p>
  const cmpName = baselineName(data.comparison)
  return (
    <BreakdownBars
      testId="overview-breakdown-bars"
      format={spec.format}
      selected={crossFilter.selection?.source === BREAKDOWN_SOURCE && crossFilter.selection.field === data.dimension ? crossFilter.selection.value : null}
      selectDisabled={selectDisabled}
      onSelect={(item) => crossFilter.toggle({ source: BREAKDOWN_SOURCE, field: data.dimension, value: item.key, label: item.label, targets: ["trend", "details"] })}
      selectLabel={(item) => `${item.label}で推移と明細を絞り込む（${spec.label} ${fmt(item.value, spec.format)}）`}
      items={data.groups.map((g) => ({
        key: g.key,
        label: g.other ? `${g.label}（${g.members.length}区分）` : g.label,
        value: g.value,
        selectable: !g.other,
        detail: [
          cmpName && g.baseline !== undefined ? `${cmpName} ${fmt(g.baseline, spec.format)}` : null,
          spec.baseLabel && g.base !== undefined && g.base !== null ? `分母 ${fmt(g.base, spec.baseFormat ?? {})}` : null,
        ]
          .filter(Boolean)
          .join(" ・ "),
        drill: range ? link({ metric: data.metric, range, filters: data.applied.filters, member: { dimension: data.dimension, keys: g.members } }) : null,
        drillLabel: `${g.label}の明細`,
      }))}
    />
  )
}

function DetailsContent<M extends string, F extends AnalyticsFilterValues, D extends string, R extends RowData>({
  data,
  spec,
  columns,
  rowKey,
  order,
  link,
  status,
}: {
  data: OverviewDetailsData<M, F, R>
  spec: AnalyticsMetricSpec<M>
  columns: readonly DetailColumn<R>[]
  rowKey: (row: R) => string
  order: string
  link: (request: DrillRequest<M, F, D>) => LinkProps | null
  status: RegionState<unknown>["status"]
}) {
  const range = data.applied.range
  const all = range ? link({ metric: data.metric, range, filters: data.applied.filters, member: null }) : null
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-ui" data-testid="overview-details-count">
        <span className="tabular-nums">{`${spec.detailUnit}の明細 ${data.total.toLocaleString("ja-JP")}件`}</span>
        {data.rows.length < data.total && <span className="text-muted-foreground">{`（${order}に ${data.rows.length}件を表示）`}</span>}
        {data.hiddenCount !== null && data.hiddenCount > 0 && (
          <span className="block text-caption text-muted-foreground" data-testid="overview-details-hidden">
            {`ほかに、閲覧の権限がない ${data.hiddenCount.toLocaleString("ja-JP")}件があります（集計の値には含まれます）。`}
          </span>
        )}
        {data.hiddenCount === null && (
          <span className="block text-caption text-muted-foreground" data-testid="overview-details-concealed">
            閲覧の権限がある明細だけを表示しています。集計の値と件数が一致しない場合があります。
          </span>
        )}
      </p>
      {data.rows.length > 0 ? (
        <DetailTable rows={data.rows} columns={columns} rowKey={rowKey} caption={`${spec.label}の明細`} status={status === "refreshing" ? "refreshing" : "ready"} testId="overview-details-table" />
      ) : (
        <p className="text-ui text-muted-foreground">この条件で表示できる明細はありません。</p>
      )}
      {all && (
        <DrillDownLink origin="details:all" href={all.href} onClick={all.onClick} className="self-start" data-testid="overview-details-all">
          すべての明細を見る
        </DrillDownLink>
      )}
    </div>
  )
}

export { AnalysisOverview }
export type { AnalysisOverviewProps, OverviewBreakdownData, OverviewDetailsData, OverviewSummaryData, OverviewTrendData }
