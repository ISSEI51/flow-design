import { useEffect, useMemo, useState } from "react"

import { toDateString } from "@/lib/date"
import { alignBuckets, buildBuckets, type DayRange } from "@/patterns/analysis-period"
import { useAnalysisQuery } from "@/patterns/analysis-query"
import { useBrowseData } from "@/patterns/browse-data"
import type { AnalysisPosition } from "@/patterns/drill-down"
import { ComparisonReport, type ChangeBridgeData, type ComparisonBreakdownData, type ComparisonSeriesData, type ComparisonSummaryData } from "@/pages/analytics/comparison-report"
import { comparisonFor, conditionsLabel, type SeriesPoint } from "@/pages/analytics/analytics-format"

import { defaultMetricFilters, destination, monthKey, referenceGranularities, type MetricDimension, type MetricId, type RequestScope, type TargetMetric } from "../.."
import { getContentScrollElement, type ReferencePageContext } from "../../adapter"
import { accessUnverifiedOf, AnalyticsGate, can, toRegion, type AnalyticsAccess, type AnalyticsBase, type Verifying } from "./analytics-base"
import { bucketLabel, comparisonBasisFrom, comparisonMetricIds, dimensionsFor, drillDestination, filterFields, granularityLabel, initialQueryFrom, metricSpec, overviewMetricIds, paramsFromQuery, siblingDestination, type Filters } from "./analytics-data"
import { fetchGroupedBreakdown } from "./breakdown-groups"

// Comparison Report の個別のプレビューの画面（プレビュー専用）。
// - 比較期間は、指標の種類ごとに Registry の comparisonRange で決める（時点の指標は「同じ時点」）
// - 時系列は、現在の区間と比較期間の区間を Registry の alignBuckets で対応付ける（時点の指標だけ、長さの異なる区間を比べる）
// - 目標は月ごとに設定されている。期間が 1 か月の全体の場合だけ、目標と比べられる（それ以外は理由を示して選べなくする）

type Record_ = { position: AnalysisPosition }
const RECORD = "analytics-comparison"
const TITLE = "期間の比較"
const targetMetricOf: Partial<Record<MetricId, TargetMetric>> = { revenue: "revenue", mrr: "mrr", "customer-churn-rate": "customer-churn-rate-limit" }

export function ComparisonScreen({ params, backend, router, scope, locale = "ja" }: ReferencePageContext<"analytics.comparison"> & { scope: RequestScope; locale?: "ja" | "en" }) {
  return (
    <AnalyticsGate backend={backend} scope={scope} title={locale === "en" ? "Period comparison" : TITLE} permissions={["analytics.view"]} locale={locale}>
      {(gate) => <ComparisonLoaded {...gate} params={params} backend={backend} router={router} scope={scope} locale={locale} />}
    </AnalyticsGate>
  )
}

function ComparisonLoaded({
  params,
  backend,
  router,
  scope,
  base,
  access,
  scopeKey,
  dataScope,
  verifying,
  locale,
}: Pick<ReferencePageContext<"analytics.comparison">, "params" | "backend" | "router"> & { scope: RequestScope; base: AnalyticsBase; access: AnalyticsAccess; scopeKey: string; dataScope: string; verifying: Verifying; locale: "ja" | "en" }) {
  const en = locale === "en"
  const metrics = useMemo(() => comparisonMetricIds.map((id) => metricSpec(id, locale)), [locale])
  const [record] = useState(() => (router.entry.arrival === "pop" ? router.records.read<Record_>(RECORD, scopeKey) : null))
  const [initial] = useState(() => initialQueryFrom(params, base.choices, locale))
  const fields = useMemo(() => filterFields(base.choices, verifying, locale), [base.choices, verifying, locale])
  const metric: MetricId = params.metric && comparisonMetricIds.includes(params.metric) ? params.metric : "customer-churn-rate"
  const dimension: MetricDimension = params.dimension ?? "plan"
  const view = params.view ?? "chart"
  const targetOn = params.target ?? false
  // 比較の方式（route の basis）は、最初の値を保ち、URL にも書き続ける（条件の変更で、黙って既定の方式に戻さない）
  const [basis] = useState(() => comparisonBasisFrom(params.basis))
  const extras = { metric, dimension, view, basis, ...(targetOn ? { target: true } : {}) }
  // URL から外した条件の知らせ。利用者が条件を変えたら消す
  const [notice, setNotice] = useState(initial.notice)
  const analysis = useAnalysisQuery<Filters>({
    defaultQuery: { period: { kind: "relative", id: "last-month" }, comparison: "previous-month", filters: defaultMetricFilters },
    initialQuery: initial.query,
    context: base.period,
    allowedGranularities: referenceGranularities,
    comparisonBasis: basis,
    locale,
    onQueryChange: (q) => {
      setNotice(null)
      router.replaceParams(destination("analytics.comparison", paramsFromQuery(q, extras)))
    },
  })
  // 最初の表示で、解釈した条件（外した値を除いたもの）を URL に書き直す（捨てた値を URL に残さない。組織を切り替えた後に、
  // 外した値がもう一度適用されない）
  useEffect(() => {
    router.replaceParams(destination("analytics.comparison", paramsFromQuery(analysis.query, extras)))
    // 最初の表示だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const setExtras = (patch: Partial<{ metric: MetricId; dimension: MetricDimension; view: "chart" | "table"; target: boolean | undefined }>) => {
    const next = { ...extras, ...patch }
    router.replaceParams(destination("analytics.comparison", paramsFromQuery(analysis.query, { ...next, target: next.target || undefined })))
  }

  const range = analysis.period.status === "ready" ? analysis.period.range : null
  const day = (r: DayRange) => ({ from: toDateString(r.from), to: toDateString(r.to) })
  const filters = analysis.query.filters
  const key = analysis.key === null ? null : JSON.stringify([analysis.key, base.context.dataVersion])
  const pointCmp = comparisonFor("point", analysis, base.period)
  const cmpOf = (m: MetricId) => (metricSpec(m, locale).kind === "point" ? pointCmp : analysis.comparison)

  // 目標：1 か月の全体の期間だけ（目標は月ごとに設定されている）
  const period = analysis.period
  const month =
    period.status === "ready" && !period.inProgress && period.range.from.getDate() === 1 && period.range.from.getMonth() === period.range.to.getMonth() && period.range.from.getFullYear() === period.range.to.getFullYear() && new Date(period.range.to.getFullYear(), period.range.to.getMonth(), period.range.to.getDate() + 1).getDate() === 1
      ? monthKey(toDateString(period.range.from))
      : null
  // 目標は組織の全体の値である。絞り込んだ値とは比べない（母集団が異なる）
  const filtered = Object.values(filters).some((v) => v.length > 0)
  const targetReason = filtered
    ? en ? "Targets apply to the whole organization. Clear filters to compare with targets." : "目標は組織の全体の値です。絞り込みを外すと、目標と比べられます。"
    : month
      ? null
      : period.status === "ready" && period.inProgress
        ? // 1 文で、目標のスイッチの下の幅（max-w-64）の 1 行に収める（「…比べま / せん」のように、最後の文字だけが次の行に折り返さない）
          en ? "Select a completed month to compare." : "終わった月を選ぶと、目標と比べられます。"
        : en ? "Targets are monthly. Select one complete month to compare." : "目標は月ごとに設定されています。期間に 1 か月の全体を選ぶと、目標と比べられます。"
  const targetAvailable = month !== null && !filtered
  const showTarget = targetOn && targetAvailable

  // ---------------------------------------------------------------- 主要な差と詳細表
  const summary = useBrowseData<string | null, ComparisonSummaryData<MetricId, Filters> & { asOf: number }>({
    query: key === null ? null : JSON.stringify([key, showTarget]),
    scopeKey: dataScope,
    enabled: key !== null && range !== null,
    fetcher: async (_k, { signal }) => {
      const r = day(range!)
      const cmp = analysis.comparison
      const targetIds = showTarget ? comparisonMetricIds.filter((m) => targetMetricOf[m]) : []
      const [current, baseline, pointBaseline, ...targets] = await Promise.all([
        backend.api.analytics.values(scope, { metrics: comparisonMetricIds, range: r, filters }, { signal }),
        cmp.status === "ready" ? backend.api.analytics.values(scope, { metrics: metrics.filter((m) => m.kind !== "point").map((m) => m.id), range: day(cmp.range), filters }, { signal }) : null,
        pointCmp.status === "ready" ? backend.api.analytics.values(scope, { metrics: metrics.filter((m) => m.kind === "point").map((m) => m.id), range: day(pointCmp.range), filters }, { signal }) : null,
        ...targetIds.map((m) => backend.api.analytics.targets(scope, { metric: targetMetricOf[m]!, periods: [month!] }, { signal })),
      ])
      const targetOf = new Map(targetIds.map((m, i) => [m, targets[i]!.targets[month!] ?? null]))
      return {
        applied: { range: current.meta.range, filters: current.meta.filters },
        rows: metrics.map((m) => ({
          metric: m.id,
          current: current.values[m.id] ?? null,
          baseline: (m.kind === "point" ? pointBaseline : baseline)?.values[m.id] ?? null,
          comparison: cmpOf(m.id),
          // 目標を比べる場合：目標のない指標は undefined、設定のない月は null（0 は「0 を目標にする」設定）
          ...(showTarget ? { target: targetMetricOf[m.id] ? (targetOf.get(m.id) ?? null) : undefined } : {}),
        })),
        asOf: current.meta.asOf,
      }
    },
  })

  // ---------------------------------------------------------------- 時系列
  const spec = metricSpec(metric, locale)
  const seriesKey = key === null ? null : JSON.stringify([key, metric, analysis.granularity, showTarget])
  const series = useBrowseData<string | null, ComparisonSeriesData<MetricId, Filters>>({
    query: seriesKey,
    scopeKey: dataScope,
    enabled: seriesKey !== null && range !== null,
    fetcher: async (_k, { signal }) => {
      // 時系列の比較期間は、分析の条件の比較期間（時点の指標も、区間の最終日の値を同じ位置の区間と比べる）
      const cmp = analysis.comparison
      const current = buildBuckets(range!, analysis.granularity, base.period)
      const baseline = cmp.status === "ready" ? buildBuckets(cmp.range, analysis.granularity, base.period) : []
      const req = (list: typeof current) => backend.api.analytics.series(scope, { metric, buckets: list.map((b) => ({ key: b.key, ...day(b) })), filters }, { signal })
      const [cur, bas, target] = await Promise.all([
        req(current),
        baseline.length ? req(baseline) : null,
        showTarget && metric === "mrr" ? backend.api.analytics.targets(scope, { metric: "mrr", periods: [month!] }, { signal }) : null,
      ])
      const point = (b: (typeof current)[number], values: Map<string, number | null>): SeriesPoint => ({ key: b.key, ...bucketLabel(b, analysis.granularity, locale), ...day(b), status: b.status, partial: b.partial, value: values.get(b.key) ?? null })
      const curValues = new Map(cur.points.map((p) => [p.key, p.value]))
      const basValues = new Map(bas?.points.map((p) => [p.key, p.value]) ?? [])
      const rows = alignBuckets(current, baseline, { by: "elapsed", allowDifferentLength: spec.kind === "point" }).map((r) => ({
        key: r.key,
        current: r.current ? point(r.current, curValues) : null,
        baseline: r.baseline ? point(r.baseline, basValues) : null,
        comparable: r.comparable,
        reason: r.reason,
      }))
      const t = target?.targets[month!] ?? null
      return { applied: { range: cur.meta.range, filters: cur.meta.filters }, metric, granularity: analysis.granularity, comparison: cmp, rows, target: t === null ? null : { value: t, label: en ? `Target for ${new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date(`${month}-01T00:00:00`))}` : `${month!.replace("-", "年")}月末の目標` } }
    },
  })

  // ---------------------------------------------------------------- 分類別の差
  const breakdownKey = key === null ? null : JSON.stringify([key, metric, dimension])
  const breakdown = useBrowseData<string | null, ComparisonBreakdownData<MetricId, Filters, MetricDimension>>({
    query: breakdownKey,
    scopeKey: dataScope,
    enabled: breakdownKey !== null && range !== null,
    fetcher: async (_k, { signal }) => {
      const cmp = cmpOf(metric)
      const { groups, meta } = await fetchGroupedBreakdown(backend, scope, { metric, dimension, range: day(range!), baselineRange: cmp.status === "ready" ? day(cmp.range) : null, filters, locale }, signal)
      return {
        applied: { range: meta.range, filters: meta.filters },
        metric,
        dimension,
        comparison: cmp,
        rows: groups.map((g) => ({ key: g.key, label: g.label, current: g.value, baseline: g.baseline ?? null, members: g.members, other: g.other })),
      }
    },
  })

  // ---------------------------------------------------------------- MRR の増減の内訳（指標が MRR の場合）
  const bridgeKey = key === null || metric !== "mrr" ? null : JSON.stringify([key, "bridge"])
  const bridge = useBrowseData<string | null, ChangeBridgeData<Filters>>({
    query: bridgeKey,
    scopeKey: dataScope,
    enabled: bridgeKey !== null && range !== null,
    fetcher: async (_k, { signal }) => {
      const res = await backend.api.analytics.bridge(scope, { range: day(range!), filters }, { signal })
      const b = res.bridge
      const transfer = filters.plans.length > 0
      return {
        applied: { range: res.meta.range, filters: res.meta.filters },
        label: en ? "MRR change breakdown" : "MRRの増減の内訳",
        valueLabel: en ? "Monthly amount" : "月額",
        start: b.start,
        end: b.end,
        format: spec.format,
        items: [
          { key: "added", label: en ? "New" : "新規", value: b.added, sign: 1 as const },
          { key: "expansion", label: en ? "Expansion" : "増額", value: b.expansion, sign: 1 as const },
          ...(transfer ? [{ key: "transferIn", label: en ? "Monthly amount added by plan change" : "プランの変更で対象に入った月額", value: b.transferIn, sign: 1 as const }] : []),
          { key: "contraction", label: en ? "Contraction" : "減額", value: b.contraction, sign: -1 as const },
          { key: "churn", label: en ? "Churn" : "解約", value: b.churn, sign: -1 as const },
          ...(transfer ? [{ key: "transferOut", label: en ? "Monthly amount removed by plan change" : "プランの変更で対象から出た月額", value: b.transferOut, sign: -1 as const }] : []),
        ],
      }
    },
  })

  const canDrill = can(access, ["analytics.view", "customers.view"])
  const label = (extra: string[] = []) => (d: { applied: { range: { from: string; to: string } | null; filters: Filters } } | undefined) => conditionsLabel(d?.applied, fields, extra, locale)
  // 指標ごとの領域は、表示中の結果の指標の名前も示す（指標を変えた直後の再取得の間に、前の指標の値であることがわかる）
  const metricLabel = (d: { applied: { range: { from: string; to: string } | null; filters: Filters }; metric: MetricId } | undefined) => conditionsLabel(d?.applied, fields, d ? [metricSpec(d.metric, locale).label] : [], locale)

  return (
    <ComparisonReport<MetricId, Filters, MetricDimension>
      scrollElement={getContentScrollElement}
      title={en ? "Period comparison" : TITLE}
      locale={locale}
      analysis={analysis}
      context={base.period}
      dataStart={base.dataStart}
      periodPresets={["last-month", "this-month", "last-quarter", "this-quarter", "last-fiscal-year", "this-fiscal-year", "last-12-months"]}
      comparisonOptions={["previous-month", "previous-quarter", "previous-year", "previous-period", "custom", "none"]}
      granularityOptions={referenceGranularities}
      filterFields={fields}
      metrics={metrics}
      metric={metric}
      onMetricChange={(m) => setExtras({ metric: m })}
      dimensions={dimensionsFor(locale)}
      dimension={dimension}
      onDimensionChange={(d) => setExtras({ dimension: d })}
      view={view}
      onViewChange={(v) => setExtras({ view: v })}
      target={{ enabled: targetOn, available: targetAvailable, reason: targetReason, onChange: (t) => setExtras({ target: t || undefined }) }}
      summary={toRegion(summary, en ? "Could not load comparison values" : "比較の値を取得できませんでした", label(), verifying, locale)}
      series={toRegion(series, en ? "Could not load trend" : "推移を取得できませんでした", (d) => conditionsLabel(d?.applied, fields, d ? [metricSpec(d.metric, locale).label, granularityLabel(d.granularity, locale)] : [], locale), verifying, locale)}
      breakdown={toRegion(breakdown, en ? "Could not load segment differences" : "分類別の差を取得できませんでした", metricLabel, verifying, locale)}
      bridge={metric === "mrr" ? toRegion(bridge, en ? "Could not load change breakdown" : "増減の内訳を取得できませんでした", label(), verifying, locale) : null}
      freshness={!verifying && summary.isCurrent && summary.data ? { asOf: summary.data.asOf, timeZone: base.context.timeZone } : null}
      notice={notice}
      drillLink={(request) => (canDrill ? router.linkProps(drillDestination(request, "analytics.comparison")) : null)}
      overviewLink={router.linkProps(siblingDestination("analytics.overview", analysis.query, range ? day(range) : null, { metric: overviewMetricIds.includes(metric) ? metric : undefined, dimension, basis }))}
      accessUnverified={accessUnverifiedOf(access)}
      accessChecking={verifying === "pending"}
      restore={record?.position ?? null}
      onLeave={(position) => router.records.write<Record_>(RECORD, scopeKey, { position })}
    />
  )
}
