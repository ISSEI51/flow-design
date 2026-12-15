import { useEffect, useMemo, useState } from "react"

import { toDateString } from "@/lib/date"

import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { comparisonRange, describeRange, zonedStartOfDay, fullPeriodOf, getPeriodElapsed, type ComparisonMode, type ComparisonRange, type PeriodUnit } from "@/patterns/analysis-period"
import { AnalysisPeriodFilter, ComparisonSelect } from "@/patterns/analysis-controls"
import { useAnalysisQuery } from "./analysis-query-locale"
import { AnalysisRegion, AnalysisScopeNote } from "./analysis-region"
import type { BrowseDataStatus } from "@/patterns/browse-data"
import { compareValues, formatDifference } from "@/patterns/comparison"
import { DrillDownLink } from "@/patterns/drill-down"
import { ComparisonValue, Metric, MetricDefinition, MetricGroup, MetricTarget, Sparkline } from "./analysis-metric"
import { formatMetricValue } from "@/patterns/metric-format"
import { PageColumns, PageLayout } from "@/patterns/page-layout"
import { PageHeader, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { SectionStack } from "@/patterns/section-layout"
import type { Loadable } from "@/patterns/data-states"

import { bridgeData, mrrTrend, overviewData, profitByRegion, withScope, type OverviewData } from "../../data/data-analysis/analysis-model"
import { analysisServer } from "../../data/data-analysis/analysis-server"
import { scopeOf, staleLabelOf, useAnalysisData, useSession, type ShownConditions } from "./analysis-session"
import {
  ANALYSIS_TODAY,
  DATA_START,
  defaultAnalysisFilters,
  regionLabels,
  regions,
  type AnalysisFilters,
  type Region,
} from "../../data/data-analysis/subscriptions"
import { ComparisonTable, DiffBarChart, MrrTrendChart, analysisRegionLabel, countFormat, fmt, marginFormat, ratioFormat, ready, yenFormat, type ComparisonRowSpec , localizedMetricFormat} from "./analysis-parts"
import { paramsFromQuery, queryFromParams, replaceHash, singleRegionQuery, type Route } from "./analysis-route"
import { usePreviewLocale } from "../../preview-locale"

// Strategic Dashboard（経営・意思決定）の例：事業の状況。
// 考える順：現在の状況（主要指標と目標）→ 推移（MRR）→ 増減の要因 → 収益性 → 期間の比較 → 次にすること。
// 主要指標は 1 回の要求で取得し、集計の時点をそろえる（MRR、契約企業数、売上、解約率が同じ時点の値になる）。

export const analysisContext = { today: ANALYSIS_TODAY, weekStartsOn: 1 as const, fiscalYearStartMonth: 4, timeZone: "Asia/Tokyo" }

/**
 * 製品が渡す集計の文脈。模擬のデータは ANALYSIS_TODAY（2026/11/25）の終わりまで集計済みとする。
 * asOf（集計済みの時刻）は、集計のタイムゾーンでの翌日の 0 時。今日のデータが確定しているかは Registry が推測せず、この値で判断する。
 */
export function analysisContextFor(timeZone: string) {
  return { ...analysisContext, timeZone, asOf: zonedStartOfDay(toDateString(new Date(ANALYSIS_TODAY.getFullYear(), ANALYSIS_TODAY.getMonth(), ANALYSIS_TODAY.getDate() + 1)), timeZone) }
}

/** 比較が公平でない場合（今日が集計の途中、期間の長さが異なるなど）に、増減の代わりに示す理由。時点の指標には時点の比較を渡す */
export const unfairReason = (c: ComparisonRange | undefined) => (c && c.status === "ready" && !c.fair ? c.reason : null)

export function comparisonOptionsFor(unit: PeriodUnit | null): ComparisonMode[] {
  if (unit === "month") return ["previous-month", "previous-year", "none"]
  if (unit === "quarter") return ["previous-quarter", "previous-year", "none"]
  if (unit === "year" || unit === "fiscal-year") return ["previous-year", "none"]
  return ["previous-period", "previous-year", "none"]
}

const allComparisonOptions: ComparisonMode[] = ["previous-month", "previous-quarter", "previous-year", "previous-period", "custom", "none"]

export const comparisonShort: Record<ComparisonMode, string> = {
  none: "",
  "previous-period": "前期間比",
  "previous-month": "前月比",
  "previous-quarter": "前四半期比",
  "previous-year": "前年同期比",
  custom: "比較期間比",
}
export const baselineShort: Record<ComparisonMode, string> = {
  none: "",
  "previous-period": "前期間",
  "previous-month": "前月",
  "previous-quarter": "前四半期",
  "previous-year": "前年同期",
  custom: "比較期間",
}
const englishComparisonShort: Record<ComparisonMode, string> = { none: "", "previous-period": "vs. previous period", "previous-month": "vs. previous month", "previous-quarter": "vs. previous quarter", "previous-year": "vs. same period last year", custom: "vs. comparison period" }
const englishBaselineShort: Record<ComparisonMode, string> = { none: "", "previous-period": "Previous period", "previous-month": "Previous month", "previous-quarter": "Previous quarter", "previous-year": "Same period last year", custom: "Comparison period" }
export const localizedComparisonShort = (mode: ComparisonMode, locale: "ja" | "en") => locale === "en" ? englishComparisonShort[mode] : comparisonShort[mode]
export const localizedBaselineShort = (mode: ComparisonMode, locale: "ja" | "en") => locale === "en" ? englishBaselineShort[mode] : baselineShort[mode]
const regionItemsByLocale = {
  ja: [{ value: "all", label: "すべての地域" }, ...regions.map((r) => ({ value: r, label: analysisRegionLabel(r, "ja") }))],
  en: [{ value: "all", label: "All regions" }, ...regions.map((r) => ({ value: r, label: analysisRegionLabel(r, "en") }))],
}

export function RegionSelect({
  value,
  onChange,
  label,
  disabledReason = null,
}: {
  value: Region[]
  onChange: (v: Region[]) => void
  label?: string
  /** ワークスペースで地域が決まっている場合など、選べない理由 */
  disabledReason?: string | null
}) {
  const locale = usePreviewLocale()
  const regionItems = regionItemsByLocale[locale]
  label ??= locale === "en" ? "Region" : "地域"
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span id="analysis-region-label" className="text-caption text-muted-foreground">
        {label}
      </span>
      <Select items={regionItems} value={value[0] ?? "all"} disabled={Boolean(disabledReason)} onValueChange={(v) => onChange(!v || String(v) === "all" ? [] : [v as Region])}>
        <SelectTrigger aria-labelledby="analysis-region-label" size="sm" className="w-44 max-w-full text-ui" data-testid="analysis-region-filter">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {regionItems.map((r) => (
            <SelectItem key={r.value} value={r.value}>
              {r.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {disabledReason && <span className="text-caption text-muted-foreground">{disabledReason}</span>}
    </div>
  )
}

/** 取得の状態から、指標の値の状態を決める。取得の失敗は「取得できません」、値がない場合は ready の null */
export function loadable(status: BrowseDataStatus, value: number | null | undefined): Loadable<number> {
  if (status === "loading" || status === "idle") return { status: "loading" }
  if (status === "error") return { status: "unavailable" }
  return ready(value)
}

const regionError = (name: string, reload: () => void) => ({ title: `${name}を取得できませんでした`, description: "ほかの領域は表示しています。この領域だけを再取得できます。", onRetry: reload })

/** ワークスペースで地域が決まっている場合の、地域の選択を無効にする理由 */
export const workspaceRegionReason = (workspace: string, locale: "ja" | "en" = "ja") => (workspace === "kyushu" ? (locale === "en" ? "This workspace includes only Kyushu and Okinawa" : "このワークスペースは九州・沖縄だけ") : null)

/**
 * ワークスペース（データのスコープ）と画面の条件が重ならない場合の表示。取得はしない（条件を外して全件を取得しない）。
 * 復元した URL の地域が、ワークスペースの外にある場合など
 */
export function OutOfScopeNotice({ filters, onClear }: { filters: AnalysisFilters; onClear: () => void }) {
  const __previewLocale = usePreviewLocale()
  return (
    <div role="status" className="flex min-w-0 flex-col items-start gap-3" data-testid="analysis-out-of-scope">
      <p className="text-ui font-medium">{__previewLocale === "en" ? "There are no targets in this workspace" : "このワークスペースでは対象がありません"}</p>
      <p className="max-w-[40rem] text-ui text-muted-foreground">
        {__previewLocale === "en" ? `The selected regions (${filters.regions.map((r) => analysisRegionLabel(r, __previewLocale)).join(", ")}) are outside this workspace. Remove the region filter to analyze the data in this workspace.` : `指定された地域（${filters.regions.map((r) => regionLabels[r]).join("、")}）は、このワークスペースのデータに含まれません。地域の条件を外すと、このワークスペースのデータで集計します。`}
      </p>
      <Button variant="outline" size="sm" onClick={onClear}>{__previewLocale === "en" ? "Remove regional criteria" : "地域の条件を外す"}</Button>
    </div>
  )
}

/** 地域を 1 つだけ選べる画面で、URL の地域を減らしたことの知らせ */
export function RegionNotice({ notice }: { notice: string | null }) {
  return notice ? (
    <p role="status" className="text-caption text-foreground" data-testid="analysis-region-notice">
      {notice}
    </p>
  ) : null
}

export function BusinessDashboard({ route }: { route: Route }) {
  const __previewLocale = usePreviewLocale()
  const { session } = useSession()
  const scope = scopeOf(session)
  // 集計のタイムゾーンは製品が明示的に渡す。結果の意味が変わるため、取得の条件のキーに含まれる（useAnalysisQuery の key）。
  const context = useMemo(() => analysisContextFor(session.timeZone), [session.timeZone])
  // URL の地域が複数の場合は、この画面で選べる 1 つにし、知らせる（画面に示す条件と、集計の条件を同じにする）
  const restored = useMemo(() => singleRegionQuery(queryFromParams(route.params), __previewLocale), [__previewLocale]) // eslint-disable-line react-hooks/exhaustive-deps
  const a = useAnalysisQuery<AnalysisFilters>({
    locale: __previewLocale,
    defaultQuery: { period: { kind: "relative", id: "this-month" }, comparison: "previous-month", filters: defaultAnalysisFilters },
    initialQuery: restored.query,
    context,
    aggregationKey: "revenue:12/365",
    onQueryChange: (q) => replaceHash(`#/analysis-app?${paramsFromQuery("business", q).toString()}`),
  })
  // 使わなかった地域を URL に残さない
  useEffect(() => {
    if (restored.notice) replaceHash(`#/analysis-app?${paramsFromQuery("business", a.query).toString()}`)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const period = a.period
  // 比較の対象は利用者の選択を維持する。期間の変更で使えなくなった場合は、比較できない理由と変更の方法を示す（自動で変えない）。
  // 時点の指標（MRR、契約企業数）は、同じ比較の対象を「同じ時点」の方式で比べる。
  const pointCmp: ComparisonRange =
    period.status === "ready" && a.comparison.status === "ready" ? comparisonRange({ period, mode: a.query.comparison, basis: "point-in-time", custom: a.comparison.mode === "custom" ? a.comparison.range : null, context }) : a.comparison

  const full = period.status === "ready" ? fullPeriodOf(period, context) : null
  // ワークスペースの条件と画面の条件の積集合（実際に集計に使う条件）。重ならない場合は取得しない
  const scoped = withScope(session.workspace, a.query.filters)
  const filters = scoped.status === "ready" ? scoped.filters : null
  const key = filters ? a.key : null
  // 取得の結果に、集計に使った比較の条件と、実際に集計に使った条件（cond）を含める。
  // 再取得の間に前の結果を表示するとき、比較の見出しと、表示中の結果の条件（staleLabel）を、前の結果の条件で示す
  const condOf = (): ShownConditions => ({ range: period.status === "ready" ? period.range : null, filters: filters!, timeZone: session.timeZone })
  const overview = useAnalysisData("overview", key, () => ({ ...overviewData({ period: period as never, full, comparison: a.comparison, pointComparison: pointCmp, filters: filters! }), cmp: a.comparison, pointCmp, cond: condOf() }), scope)
  const trendKey = filters ? JSON.stringify({ f: filters, forecast: analysisServer.forecast, tz: session.timeZone }) : null
  const trend = useAnalysisData(
    "trend",
    trendKey,
    () => ({ ...mrrTrend({ filters: filters!, withForecast: analysisServer.forecast }), cond: { range: null, rangeLabel: "過去 24 か月と今後 3 か月", filters: filters!, timeZone: session.timeZone } as ShownConditions }),
    scope
  )
  const bridge = useAnalysisData("bridge", key, () => ({ ...bridgeData({ period: period as never, comparison: a.comparison, filters: filters! }), cmp: a.comparison, cond: condOf() }), scope)
  const profit = useAnalysisData("profit", key, () => ({ rows: profitByRegion({ period: period as never, comparison: a.comparison, filters: filters! }), cmp: a.comparison, cond: condOf() }), scope)
  const stale = (d: Parameters<typeof staleLabelOf>[0]) => staleLabelOf(d, session, __previewLocale)

  const range = period.status === "ready" ? period.range : null
  const o = overview.data as (OverviewData & { cmp: ComparisonRange; pointCmp: ComparisonRange; cond: ShownConditions }) | undefined
  // 領域の注記は、表示中の結果の集計に使った条件で示す（ワークスペースで決まる地域を含む）
  const shownRegions = o?.cond.filters.regions ?? filters?.regions ?? []
  // 表示中のデータの比較の条件（再取得の間は前の結果の条件）。データがまだない場合は現在の条件
  const cmp = o?.cmp ?? a.comparison
  const pcmp = o?.pointCmp ?? pointCmp
  const cmpLabel = cmp.status === "ready" ? localizedComparisonShort(cmp.mode, __previewLocale) : ""
  const base = cmp.status === "ready" ? localizedBaselineShort(cmp.mode, __previewLocale) : ""
  const st = overview.status
  const asOfText = range ? (__previewLocale === "en" ? `as of ${describeRange({ from: range.to, to: range.to }, "en-US")}` : `${describeRange({ from: range.to, to: range.to }, "ja-JP")}時点`) : ""
  const elapsed = full && period.status === "ready" && period.inProgress ? getPeriodElapsed(full, ANALYSIS_TODAY, { todayComplete: true }) /* asOf が今日の終わりのため、今日も集計済み */ : undefined

  // 期間の合計の指標は期間の比較の公平さ、時点の指標（MRR、契約企業数）は時点の比較の公平さで判断する
  const cmpValue = (current: number | null | undefined, baseline: number | null | undefined, kind: "amount" | "ratio" = "amount", basis: "period" | "point" = "period") =>
    st === "ready" || st === "refreshing"
      ? compareValues({ current: ready(current), baseline: cmp.status === "ready" ? ready(baseline) : undefined, kind, incomparableReason: unfairReason(basis === "point" ? pcmp : cmp) })
      : compareValues({ current: { status: st === "error" ? "unavailable" : "loading" }, baseline: undefined })

  const showComparison = cmp.status === "ready" && a.comparison.status === "ready"
  // 顧客維持の分析へ、同じ期間（固定の日付）と全体の絞り込みを引き継ぐ。比較は顧客維持の分析の既定（前年同期）にする。
  const retentionHref = () =>
    range ? `${"#/analysis-app"}?${paramsFromQuery("retention", { ...a.query, period: { kind: "absolute", from: toKey(range.from), to: toKey(range.to) }, comparison: "previous-year", granularityMode: "auto" }).toString()}` : "#"

  return (
    <PageLayout width="wide" data-testid="analysis-business">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{__previewLocale === "en" ? "Business status" : "事業の状況"}</PageHeaderTitle>
          <PageHeaderDescription>{__previewLocale === "en" ? "Fictitious data." : "架空のデータ。"}{describeRange({ from: ANALYSIS_TODAY, to: ANALYSIS_TODAY }, __previewLocale === "en" ? "en-US" : "ja-JP")}{__previewLocale === "en" ? "As of. Amounts are exclusive of tax. The fiscal year begins in April." : "時点。金額は税抜き。会計年度は 4 月始まり。"}</PageHeaderDescription>
        </PageHeaderContent>
      </PageHeader>

      {/* ページ全体の条件。Page Header の直下に置き、すべての領域に適用する */}
      <div role="group" aria-label={__previewLocale === "en" ? "Conditions for the entire page" : "ページ全体の条件"} className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-4" data-testid="analysis-global-filters">
        <AnalysisPeriodFilter
              locale={__previewLocale === "en" ? "en-US" : "ja-JP"}
              label={__previewLocale === "en" ? "Period" : undefined}
          value={a.query.period}
          onValueChange={a.setPeriod}
          presets={["this-month", "last-month", "this-quarter", "last-quarter", "this-fiscal-year"]}
          resolved={period}
          context={context}
          min={DATA_START}
        />
        <ComparisonSelect
              locale={__previewLocale === "en" ? "en-US" : "ja-JP"}
              label={__previewLocale === "en" ? "Compare with" : undefined}
          value={a.query.comparison}
          onValueChange={(m) => a.setComparison(m)}
          options={allComparisonOptions}
          comparison={a.comparison}
          period={period}
          customRange={a.query.comparisonCustom}
          onCustomRangeChange={(r) => a.setComparison("custom", r)}
          context={context}
          min={DATA_START}
        />
        <RegionSelect value={filters?.regions ?? a.query.filters.regions} onChange={(regions) => a.setFilters({ regions })} disabledReason={workspaceRegionReason(session.workspace, __previewLocale)} />
      </div>
      <RegionNotice notice={restored.notice} />

      {!filters ? (
        <OutOfScopeNotice filters={a.query.filters} onClear={() => a.setFilters({ regions: [] })} />
      ) : (
      <SectionStack spacing="section">
        {/* 1 Overview：現在の状況 */}
        <AnalysisRegion
          title={__previewLocale === "en" ? "Key indicators" : "主要な指標"}
          status={st}
          staleLabel={stale(overview)}
          error={st === "error" ? regionError("主要な指標", overview.reload) : null}
          data-testid="business-overview"
          conditions={shownRegions.length ? <AnalysisScopeNote>{__previewLocale === "en" ? `Only contracts in ${shownRegions.map((r) => analysisRegionLabel(r, __previewLocale)).join(", ")} are included in the calculations. Sales targets are not displayed because they are company-wide targets.` : `${shownRegions.map((r) => regionLabels[r]).join("、")}の契約だけを集計しています。売上の目標は全社の目標のため表示しません。`}</AnalysisScopeNote> : null}
        >
          <MetricGroup minItemWidth="15rem" className="gap-y-12">
            <Metric
              className="col-span-full"
              size="hero"
              label={__previewLocale === "en" ? "MRR (Monthly Recurring Revenue)" : "MRR（月額の契約金額）"}
              value={loadable(st, o?.mrr.current)}
              format={yenFormat}
              definition={
                <MetricDefinition label="MRR" exact={formatMetricValue(o?.mrr.current, localizedMetricFormat({ ...yenFormat, notation: "standard" }, __previewLocale))?.text}>
                  <p>{__previewLocale === "en" ? "The total monthly amount (excluding tax) of contracts valid on that day. Initial costs and usage-based charges are not included. Cancellations are excluded from the effective date of cancellation." : "その日に有効な契約の月額の合計（税抜き）。初期費用と従量の料金を含めない。解約は、解約の発効日から除く。"}</p>
                </MetricDefinition>
              }
              status={{ kind: "partial", text: asOfText }}
              comparison={
                showComparison && (
                  <ComparisonValue
                    result={cmpValue(o?.mrr.current, o?.mrr.baseline, "amount", "point")}
                    label={cmpLabel}
                    baseline={o?.baselineAsOf ? `${describeRange({ from: o.baselineAsOf, to: o.baselineAsOf }, __previewLocale === "en" ? "en-US" : "ja-JP")}時点 ${fmt(o.mrr.baseline, localizedMetricFormat(yenFormat, __previewLocale))}` : undefined}
                    direction="increase"
                    format={yenFormat}
                    data-testid="business-mrr-comparison"
                  />
                )
              }
              sparkline={o && <Sparkline data={o.mrrSpark} label={__previewLocale === "en" ? `Month-end MRR over the last 12 months changed from ${fmt(o.mrrSpark[0], localizedMetricFormat(yenFormat, __previewLocale))} to ${fmt(o.mrrSpark[11], localizedMetricFormat(yenFormat, __previewLocale))}` : `過去 12 か月の月末の MRR は ${fmt(o.mrrSpark[0], localizedMetricFormat(yenFormat, __previewLocale))}から ${fmt(o.mrrSpark[11], localizedMetricFormat(yenFormat, __previewLocale))}に変化`} />}
              data-testid="metric-mrr"
            />
            <Metric
              label={__previewLocale === "en" ? "Revenue" : "売上"}
              value={loadable(st, o?.revenue.current)}
              format={yenFormat}
              definition={
                <MetricDefinition label={__previewLocale === "en" ? "Revenue" : "売上"} exact={formatMetricValue(o?.revenue.current, localizedMetricFormat({ ...yenFormat, notation: "standard" }, __previewLocale))?.text}>
                  <p>{__previewLocale === "en" ? "The sum of the monthly amounts of contracts valid on each day of the period, calculated on a pro-rata basis (monthly amount × 12 ÷ 365) (excluding tax). The daily revenue does not change based on the number of days in the month." : "期間の各日に有効な契約の月額を、日割り（月額 × 12 ÷ 365）にして合計した値（税抜き）。月の日数によって 1 日の売上を変えない。"}</p>
                </MetricDefinition>
              }
              status={period.status === "ready" && period.inProgress ? { kind: "provisional", text: __previewLocale === "en" ? `In progress (${asOfText})` : `途中経過（${asOfText}）` } : undefined}
              comparison={
                showComparison && (
                  <ComparisonValue result={cmpValue(o?.revenue.current, o?.revenue.baseline)} label={cmpLabel} baseline={`${base} ${fmt(o?.revenue.baseline, localizedMetricFormat(yenFormat, __previewLocale))}`} direction="increase" format={yenFormat} />
                )
              }
              target={o && o.revenueTarget !== null && <MetricTarget value={o.revenue.current} target={o.revenueTarget} format={yenFormat} label={__previewLocale === "en" ? "Target for selected period" : `${period.status === "ready" && period.label ? period.label : "期間"}の目標`} elapsed={elapsed} />}
              data-testid="metric-revenue"
            />
            <Metric
              label={__previewLocale === "en" ? "Number of contracted companies" : "契約企業数"}
              value={loadable(st, o?.accounts.current)}
              format={countFormat("社")}
              status={{ kind: "partial", text: asOfText }}
              comparison={
                showComparison && (
                  <ComparisonValue
                    result={cmpValue(o?.accounts.current, o?.accounts.baseline, "amount", "point")}
                    label={cmpLabel}
                    baseline={o?.baselineAsOf ? `${describeRange({ from: o.baselineAsOf, to: o.baselineAsOf }, __previewLocale === "en" ? "en-US" : "ja-JP")}時点 ${fmt(o.accounts.baseline, localizedMetricFormat(countFormat("社"), __previewLocale))}` : undefined}
                    direction="increase"
                    format={countFormat("社")}
                    show="difference"
                    data-testid="business-accounts-comparison"
                  />
                )
              }
              data-testid="metric-accounts"
            />
            <Metric
              label={__previewLocale === "en" ? "Cancellation rate" : "解約率"}
              value={loadable(st, o?.churnRate.current)}
              format={ratioFormat}
              definition={
                <MetricDefinition label={__previewLocale === "en" ? "Cancellation rate" : "解約率"}>
                  <p>{__previewLocale === "en" ? "Number of contracts canceled during the period ÷ Number of contracts in effect on the day before the first day of the period. Calculated based on the number of contracts, not the monthly amount." : "期間に解約した契約の件数 ÷ 期間の初日の前日に契約中だった件数。月額の金額ではなく、件数で計算する。"}</p>
                </MetricDefinition>
              }
              comparison={
                showComparison && (
                  <ComparisonValue result={cmpValue(o?.churnRate.current, o?.churnRate.baseline, "ratio")} label={cmpLabel} baseline={`${base} ${fmt(o?.churnRate.baseline, localizedMetricFormat(ratioFormat, __previewLocale))}`} direction="decrease" kind="ratio" format={ratioFormat} data-testid="business-churn-comparison" />
                )
              }
              target={o && o.churnLimit !== null && <MetricTarget value={o.churnRate.current} target={o.churnLimit} direction="decrease" format={ratioFormat} label={__previewLocale === "en" ? "Monthly limit" : "月の上限"} elapsed={elapsed} />}
              action={
                range && (
                  <DrillDownLink origin="metric-churn" href={retentionHref()}>{__previewLocale === "en" ? "View breakdown of cancellations" : "解約の内訳を見る"}</DrillDownLink>
                )
              }
              data-testid="metric-churn"
            />
          </MetricGroup>
        </AnalysisRegion>

        {/* 2 Trend：どのように変化したか */}
        <AnalysisRegion
          title={__previewLocale === "en" ? "MRR Trends" : "MRR の推移"}
          divider
          status={trend.status}
          staleLabel={stale(trend)}
          error={trend.status === "error" ? regionError("MRR の推移", trend.reload) : null}
          conditions={<AnalysisScopeNote kind="override">{__previewLocale === "en" ? "Period: The past 24 months and the next 3 months (different from the period on the page)" : "期間：過去 24 か月と今後 3 か月（ページの期間とは別）"}</AnalysisScopeNote>}
          data-testid="business-trend"
        >
          {trend.data ? <MrrTrendChart rows={trend.data.rows} forecastBasis={trend.data.forecastBasis} testId="business-trend-chart" /> : <div className="h-80" />}
        </AnalysisRegion>

        {/* 3 Breakdown：変化の要因 */}
        <AnalysisRegion
          title={__previewLocale === "en" ? "Breakdown of MRR fluctuations" : "MRR の増減の内訳"}
          description={range ? `${describeRange({ from: range.from, to: range.from }, __previewLocale === "en" ? "en-US" : "ja-JP")}の前日から${describeRange({ from: range.to, to: range.to }, __previewLocale === "en" ? "en-US" : "ja-JP")}までの増減。期間の中で契約して解約した契約は含めない。` : undefined}
          divider
          status={bridge.status}
          staleLabel={stale(bridge)}
          error={bridge.status === "error" ? regionError("MRR の増減の内訳", bridge.reload) : null}
          data-testid="business-bridge"
        >
          {bridge.data ? <BridgeContent data={bridge.data} cmp={bridge.data.cmp} newAccounts={o?.newAccounts} status={st} /> : <div className="h-64" />}
        </AnalysisRegion>

        {/* 収益性 */}
        <AnalysisRegion
          title={__previewLocale === "en" ? "Operating profit by region" : "地域別の営業利益"}
          description={__previewLocale === "en" ? "Operating profit = Gross profit (sales − cost of goods sold) − regional fixed costs. Kyushu and Okinawa opened offices in April 2024." : "営業利益 = 粗利（売上 − 原価）− 地域の固定費。九州・沖縄は 2024 年 4 月に拠点を開いた。"}
          divider
          status={profit.status}
          staleLabel={stale(profit)}
          error={profit.status === "error" ? regionError("地域別の営業利益", profit.reload) : null}
          data-testid="business-profit"
        >
          <div className="flex flex-col gap-8">
            <MetricGroup>
              <Metric
                size="secondary"
                label={__previewLocale === "en" ? "Gross profit margin" : "粗利率"}
                value={loadable(st, o?.grossMargin.current)}
                format={marginFormat}
                comparison={
                  showComparison && <ComparisonValue result={cmpValue(o?.grossMargin.current, o?.grossMargin.baseline, "ratio")} label={cmpLabel} baseline={`${base} ${fmt(o?.grossMargin.baseline, localizedMetricFormat(marginFormat, __previewLocale))}`} direction="increase" kind="ratio" format={marginFormat} />
                }
              />
            </MetricGroup>
            {profit.data && (
              <ComparisonTable
                testId="business-profit-table"
                notation="compact"
                caption={__previewLocale === "en" ? "Operating profit by region" : "地域別の営業利益"}
                currentLabel={range ? describeRange(range, __previewLocale === "en" ? "en-US" : "ja-JP") : "現在"}
                baselineLabel={profit.data.cmp.status === "ready" ? `${localizedBaselineShort(profit.data.cmp.mode, __previewLocale)}${__previewLocale === "en" ? " (" : "（"}${describeRange(profit.data.cmp.range, __previewLocale === "en" ? "en-US" : "ja-JP")}${__previewLocale === "en" ? ")" : "）"}` : (__previewLocale === "en" ? "No comparison" : "比較なし")}
                rows={profit.data.rows.map((r) => ({
                  key: r.region,
                  label: analysisRegionLabel(r.region, __previewLocale),
                  current: r.current,
                  baseline: profit.data!.cmp.status === "ready" ? r.baseline : null,
                  format: yenFormat,
                  direction: "increase",
                  incomparable: unfairReason(profit.data!.cmp),
                }))}
              />
            )}
          </div>
        </AnalysisRegion>

        <PeriodComparisonSection global={a} filters={filters} scope={scope} context={context} />

        {/* 5 Action：次にすること */}
        <AnalysisRegion title={__previewLocale === "en" ? "Next steps" : "次にすること"} divider status="ready" data-testid="business-actions">
          <ul className="flex flex-col gap-3 text-ui">
            {o && o.revenueTarget !== null && o.revenue.current !== null && o.revenue.current < o.revenueTarget && (
              <li>
                {__previewLocale === "en" ? `Remaining to reach the revenue target for the selected period: ${fmt(o.revenueTarget - o.revenue.current, localizedMetricFormat(yenFormat, __previewLocale))}.` : <>{period.status === "ready" && period.label}の売上の目標まで、あと {fmt(o.revenueTarget - o.revenue.current, localizedMetricFormat(yenFormat, __previewLocale))}。</>}
              </li>
            )}
            {range && (
              <li>
                <DrillDownLink origin="action-retention" href={retentionHref()}>{__previewLocale === "en" ? "Check the breakdown of cancellations during the same period (customer retention analysis)" : "同じ期間の解約の内訳を確かめる（顧客維持の分析）"}</DrillDownLink>
              </li>
            )}
          </ul>
        </AnalysisRegion>
      </SectionStack>
      )}
    </PageLayout>
  )
}

const toKey = (d: Date) => toDateString(d)

function BridgeContent({
  data,
  cmp,
  newAccounts,
  status,
}: {
  data: ReturnType<typeof bridgeData>
  cmp: ComparisonRange
  newAccounts?: { current: number | null; baseline: number | null }
  status: BrowseDataStatus
}) {
  const __previewLocale = usePreviewLocale()
  const c = data.current
  const items = [
    { key: "added", label: "新規の契約", value: c.added },
    { key: "expansion", label: "増額", value: c.expansion },
    { key: "contraction", label: "減額", value: -c.contraction },
    { key: "churn", label: "解約", value: -c.churn },
  ]
  return (
    <PageColumns layout="main-aside">
      <div className="flex min-w-0 flex-col gap-4">
        <p className="text-ui">
          <span className="text-muted-foreground">{__previewLocale === "en" ? "Beginning of the period " : "期首 "}</span>
          <span className="tabular-nums">{fmt(c.start, localizedMetricFormat(yenFormat, __previewLocale))}</span>
          <span className="text-muted-foreground">{__previewLocale === "en" ? " → End of period " : " → 期末 "}</span>
          <span className="font-medium tabular-nums">{fmt(c.end, localizedMetricFormat(yenFormat, __previewLocale))}</span>
          <span className="text-muted-foreground">{__previewLocale === "en" ? "(Increase/decrease " : "（増減 "}</span>
          <span className="tabular-nums">{c.start !== null && c.end !== null ? (formatDifference(c.end - c.start, localizedMetricFormat({ ...yenFormat, notation: "compact" }, __previewLocale)) ?? "—") : "—"}</span>
          <span className="text-muted-foreground">）</span>
        </p>
        <DiffBarChart items={items} format={yenFormat} title={__previewLocale === "en" ? "Breakdown of MRR fluctuations" : "MRR の増減の内訳"} testId="business-bridge-chart" />
        <ComparisonTable
          testId="business-bridge-table"
          notation="compact"
          caption={__previewLocale === "en" ? "Breakdown of MRR fluctuations" : "MRR の増減の内訳"}
          currentLabel={__previewLocale === "en" ? "Current period" : "今回の期間"}
          baselineLabel={cmp.status === "ready" ? `${__previewLocale === "en" ? "Comparison period (" : "比較期間（"}${describeRange(cmp.range, __previewLocale === "en" ? "en-US" : "ja-JP")}${__previewLocale === "en" ? ")" : "）"}` : (__previewLocale === "en" ? "No comparison" : "比較なし")}
          rows={[
            { key: "added", label: "新規の契約", current: c.added, baseline: data.baseline?.added ?? null, format: yenFormat, direction: "increase", incomparable: unfairReason(cmp) },
            { key: "expansion", label: "増額", current: c.expansion, baseline: data.baseline?.expansion ?? null, format: yenFormat, direction: "increase", incomparable: unfairReason(cmp) },
            { key: "contraction", label: "減額", current: c.contraction, baseline: data.baseline?.contraction ?? null, format: yenFormat, direction: "decrease", incomparable: unfairReason(cmp) },
            { key: "churn", label: "解約", current: c.churn, baseline: data.baseline?.churn ?? null, format: yenFormat, direction: "decrease", incomparable: unfairReason(cmp) },
          ]}
        />
      </div>
      {/* 補足：件数。増減の金額の内訳の理解を補う */}
      <MetricGroup minItemWidth="10rem" className="gap-y-8">
        <Metric
          size="compact"
          label={__previewLocale === "en" ? "New contracts" : "新規の契約"}
          value={loadable(status, newAccounts?.current)}
          format={countFormat("件")}
          comparison={cmp.status === "ready" && newAccounts && <ComparisonValue result={compareValues({ current: ready(newAccounts.current), baseline: ready(newAccounts.baseline), incomparableReason: unfairReason(cmp) })} label={localizedComparisonShort(cmp.mode, __previewLocale)} baseline={`${localizedBaselineShort(cmp.mode, __previewLocale)} ${fmt(newAccounts.baseline, localizedMetricFormat(countFormat("件"), __previewLocale))}`} direction="increase" format={countFormat("件")} show="difference" />}
        />
      </MetricGroup>
    </PageColumns>
  )
}

// 期間の比較。ページ全体の比較とは別に、この表だけの比較の条件を持つ（個別の比較は対象の直上・右に置く）。
function PeriodComparisonSection({
  global,
  filters,
  scope,
  context,
}: {
  global: ReturnType<typeof useAnalysisQuery<AnalysisFilters>>
  filters: AnalysisFilters
  scope: string
  context: typeof analysisContext & { timeZone: string }
}) {
  const __previewLocale = usePreviewLocale()
  const [mode, setMode] = useState<ComparisonMode>("previous-year")
  const period = global.period
  const local = period.status === "ready" ? comparisonRange({ period, mode, context }) : ({ status: "none" } as ComparisonRange)
  const point = period.status === "ready" ? comparisonRange({ period, mode, basis: "point-in-time", context }) : local
  const key = global.key === null ? null : JSON.stringify([global.key, mode])
  const data = useAnalysisData(
    "comparison",
    key,
    // 取得の結果に、集計に使った比較の条件を含める（再取得の間は、見出しと公平さを表示中の結果の条件で示す）
    () => ({ ...overviewData({ period: period as never, full: fullPeriodOf(period as never, context), comparison: local, pointComparison: point, filters }), local, point }),
    scope
  )
  const o = data.data
  const shownLocal = o?.local ?? local
  const shownPoint = o?.point ?? point
  const rows: ComparisonRowSpec[] = o
    ? [
        { key: "revenue", label: __previewLocale === "en" ? "Revenue" : "売上", current: o.revenue.current, baseline: o.revenue.baseline, format: yenFormat, direction: "increase", incomparable: unfairReason(shownLocal) },
        { key: "mrr", label: __previewLocale === "en" ? "MRR (period end)" : "MRR（期間の最終日）", current: o.mrr.current, baseline: o.mrr.baseline, format: yenFormat, direction: "increase", incomparable: unfairReason(shownPoint) },
        { key: "accounts", label: __previewLocale === "en" ? "Contracted companies (period end)" : "契約企業数（期間の最終日）", current: o.accounts.current, baseline: o.accounts.baseline, format: countFormat("社"), direction: "increase", incomparable: unfairReason(shownPoint) },
        { key: "new", label: __previewLocale === "en" ? "New contracts" : "新規の契約", current: o.newAccounts.current, baseline: o.newAccounts.baseline, format: countFormat("件"), direction: "increase", incomparable: unfairReason(shownLocal) },
        { key: "churn", label: __previewLocale === "en" ? "Churn rate" : "解約率", current: o.churnRate.current, baseline: o.churnRate.baseline, format: ratioFormat, direction: "decrease", kind: "ratio", incomparable: unfairReason(shownLocal) },
        { key: "margin", label: __previewLocale === "en" ? "Gross margin" : "粗利率", current: o.grossMargin.current, baseline: o.grossMargin.baseline, format: marginFormat, direction: "increase", kind: "ratio", incomparable: unfairReason(shownLocal) },
      ]
    : []
  return (
    <AnalysisRegion
      title={__previewLocale === "en" ? "Comparison of periods" : "期間の比較"}
      divider
      status={data.status}
      staleLabel={data.status === "refreshing" && o && o.local.status === "ready" ? (__previewLocale === "en" ? `Comparison period ${describeRange(o.local.range, "en-US").replace("〜", " – ")} (previous conditions)` : `比較期間 ${describeRange(o.local.range, "ja-JP")}の結果（前の条件）`) : null}
      error={data.status === "error" ? regionError("期間の比較", data.reload) : null}
      actions={<ComparisonSelect locale={__previewLocale === "en" ? "en-US" : "ja-JP"} label={__previewLocale === "en" ? "Comparison of this table" : "この表の比較"} value={mode} onValueChange={setMode} options={["previous-year", "previous-period", "previous-month"]}
          disabledOptions={period.status === "ready" && period.unit === "month" ? [] : ["previous-month"]} comparison={local} context={context} />}
      conditions={<AnalysisScopeNote kind="override">{__previewLocale === "en" ? "Comparison: Conditions for this table only (separate from page comparison)" : "比較：この表だけの条件（ページの比較とは別）"}</AnalysisScopeNote>}
      data-testid="business-comparison"
    >
      {o && shownLocal.status === "ready" && period.status === "ready" && (
        <ComparisonTable
          testId="business-comparison-table"
          caption={__previewLocale === "en" ? "Comparison of periods" : "期間の比較"}
          currentLabel={describeRange(period.range, __previewLocale === "en" ? "en-US" : "ja-JP")}
          baselineLabel={describeRange(shownLocal.range, __previewLocale === "en" ? "en-US" : "ja-JP")}
          rows={rows}
        />
      )}
    </AnalysisRegion>
  )
}
