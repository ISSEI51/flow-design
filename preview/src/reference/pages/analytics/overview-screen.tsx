import { useEffect, useMemo, useState } from "react"

import { toDateString } from "@/lib/date"
import { buildBuckets, type DayRange } from "@/patterns/analysis-period"
import { scopeFilters, useAnalysisQuery, useCrossFilter, type CrossFilterSelection } from "@/patterns/analysis-query"
import { useBrowseData } from "@/patterns/browse-data"
import type { AnalysisPosition } from "@/patterns/drill-down"
import { AnalysisOverview, type OverviewBreakdownData, type OverviewDetailsData, type OverviewSummaryData, type OverviewTrendData } from "@/pages/analytics/analysis-overview"
import { comparisonFor, conditionsLabel, type DetailColumn } from "@/pages/analytics/analytics-format"

import {
  addDays,
  defaultMetricFilters,
  destination,
  referenceGranularities,
  type MetricDetailPage,
  type MetricDimension,
  type MetricId,
  type RequestScope,
} from "../.."
import { getContentScrollElement, type ReferencePageContext } from "../../adapter"
import { accessUnverifiedOf, AnalyticsGate, can, staticRegion, toRegion, type AnalyticsAccess, type AnalyticsBase, type Verifying } from "./analytics-base"
import { bucketLabel, comparisonBasisFrom, comparisonMetricIds, dimensionsFor, drillDestination, filterFields, granularityLabel, initialQueryFrom, metricSpec, overviewMetricIds, paramsFromQuery, siblingDestination, type Filters } from "./analytics-data"
import { fetchGroupedBreakdown, filterKeyOf } from "./breakdown-groups"
import { detailColumnsFor, detailSortFor } from "./detail-columns"

// Analysis Overview の個別のプレビューの画面（プレビュー専用）。模擬のバックエンドとルーターを、Registry の Page の props にする。
// - 分析の条件：Registry の useAnalysisQuery。URL（route の条件）と同期する（router.replaceParams）
// - 取得：領域ごとの useBrowseData。取得したデータのスコープに認可の版、取得の条件に分析の条件と業務データの版を含める
// - 内訳の選択（useCrossFilter）：推移と明細に適用する。分析の条件、組織、内訳の区分が変わったら解除する
// - 明細へ進む前に、位置と内訳の選択を、履歴の項目の記録（router.records）に書く。戻ったとき（arrival が pop）だけ復元する

type DetailRow = MetricDetailPage["rows"][number]
type Record_ = { position: AnalysisPosition; cross: { selection: CrossFilterSelection | null; resetKey?: string } }

const RECORD = "analytics-overview"
const TITLE = "解約の分析"

export function OverviewScreen({ params, backend, router, scope, locale = "ja" }: ReferencePageContext<"analytics.overview"> & { scope: RequestScope; locale?: "ja" | "en" }) {
  return (
    <AnalyticsGate backend={backend} scope={scope} title={locale === "en" ? "Churn analysis" : TITLE} permissions={["analytics.view"]} locale={locale}>
      {(gate) => <OverviewLoaded {...gate} params={params} backend={backend} router={router} scope={scope} locale={locale} />}
    </AnalyticsGate>
  )
}

function OverviewLoaded({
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
}: Pick<ReferencePageContext<"analytics.overview">, "params" | "backend" | "router"> & { scope: RequestScope; base: AnalyticsBase; access: AnalyticsAccess; scopeKey: string; dataScope: string; verifying: Verifying; locale: "ja" | "en" }) {
  const en = locale === "en"
  const metrics = useMemo(() => overviewMetricIds.map((id) => metricSpec(id, locale)), [locale])
  // 戻る操作（arrival が pop）のときだけ、記録した位置と内訳の選択を使う
  const [record] = useState(() => (router.entry.arrival === "pop" ? router.records.read<Record_>(RECORD, scopeKey) : null))
  const [initial] = useState(() => initialQueryFrom(params, base.choices, locale))
  const fields = useMemo(() => filterFields(base.choices, verifying, locale), [base.choices, verifying, locale])
  const metric: MetricId = params.metric && overviewMetricIds.includes(params.metric) ? params.metric : overviewMetricIds[0]
  const dimension: MetricDimension = params.dimension ?? "plan"
  const view = params.view ?? "chart"
  // 比較の方式（route の basis）は、最初の値を保ち、URL にも書き続ける（条件の変更で、黙って既定の方式に戻さない）
  const [basis] = useState(() => comparisonBasisFrom(params.basis))
  const extras = { metric, dimension, view, basis }
  // URL から外した条件の知らせ。利用者が条件を変えたら消す
  const [notice, setNotice] = useState(initial.notice)
  const analysis = useAnalysisQuery<Filters>({
    defaultQuery: { period: { kind: "relative", id: "last-quarter" }, comparison: "previous-year", filters: defaultMetricFilters },
    initialQuery: initial.query,
    context: base.period,
    allowedGranularities: referenceGranularities,
    comparisonBasis: basis,
    locale,
    onQueryChange: (q) => {
      setNotice(null)
      router.replaceParams(destination("analytics.overview", paramsFromQuery(q, extras)))
    },
  })
  // 最初の表示で、解釈した条件（外した値を除いたもの）を URL に書き直す（捨てた値を URL に残さない。組織を切り替えた後に、
  // 外した値がもう一度適用されない）
  useEffect(() => {
    router.replaceParams(destination("analytics.overview", paramsFromQuery(analysis.query, extras)))
    // 最初の表示だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const setExtras = (patch: Partial<typeof extras>) => router.replaceParams(destination("analytics.overview", paramsFromQuery(analysis.query, { ...extras, ...patch })))

  const range = analysis.period.status === "ready" ? analysis.period.range : null
  const day = (r: DayRange) => ({ from: toDateString(r.from), to: toDateString(r.to) })
  const filters = analysis.query.filters
  const version = base.context.dataVersion
  const key = analysis.key === null ? null : JSON.stringify([analysis.key, version])

  // 内訳の選択。利用者が決めた条件（解決した期間、比較、絞り込み）、組織、内訳の区分が変わったら解除する。
  // 集計済みの時刻とデータの版は含めない（時計が進んだだけで、選択を解除しない）。戻ったときも、同じ条件の場合だけ復元する
  const resolved = range ? day(range) : null
  const cross = useCrossFilter({ resetKey: JSON.stringify([scopeKey, resolved, analysis.query.comparison, analysis.query.comparisonCustom, filters, dimension]), initialSelection: record?.cross ?? null })
  const narrowed = (region: string) => {
    const sel = cross.forRegion(region)
    if (!sel) return { status: "ready" as const, filters }
    const r = scopeFilters(filters, { [filterKeyOf[sel.field as MetricDimension]]: [sel.value] } as Partial<Filters>)
    return r.status === "ready" ? { status: "ready" as const, filters: r.filters } : { status: "conflict" as const }
  }
  const trendScope = narrowed("trend")
  const detailScope = narrowed("details")
  const pointCmp = comparisonFor("point", analysis, base.period)

  // ---------------------------------------------------------------- 主要な指標
  const summary = useBrowseData<string | null, OverviewSummaryData<MetricId, Filters> & { asOf: number }>({
    query: key,
    scopeKey: dataScope,
    enabled: key !== null && range !== null,
    fetcher: async (_k, { signal }) => {
      const r = day(range!)
      const ids = metrics.map((m) => m.id)
      const cmp = analysis.comparison
      const [current, baseline, pointBaseline, bases] = await Promise.all([
        backend.api.analytics.values(scope, { metrics: ids, range: r, filters }, { signal }),
        cmp.status === "ready" ? backend.api.analytics.values(scope, { metrics: metrics.filter((m) => m.kind !== "point").map((m) => m.id), range: day(cmp.range), filters }, { signal }) : null,
        pointCmp.status === "ready" ? backend.api.analytics.values(scope, { metrics: metrics.filter((m) => m.kind === "point").map((m) => m.id), range: day(pointCmp.range), filters }, { signal }) : null,
        // 率の分母（期間の初日の前日の契約企業数）。取得に失敗したら、領域の失敗にする（黙って「—」にしない）
        backend.api.analytics.values(scope, { metrics: ["active-customers"], range: { from: addDays(r.from, -1), to: addDays(r.from, -1) }, filters }, { signal }),
      ])
      return {
        applied: { range: current.meta.range, filters: current.meta.filters },
        values: current.values,
        baseline: baseline || pointBaseline ? { ...(baseline?.values ?? {}), ...(pointBaseline?.values ?? {}) } : null,
        bases: { "customer-churn-rate": bases.values["active-customers"] ?? null },
        comparisons: { default: cmp, point: pointCmp },
        asOf: current.meta.asOf,
      }
    },
  })

  // ---------------------------------------------------------------- 推移（内訳の選択を適用する）
  const trendKey = key === null || trendScope.status !== "ready" ? null : JSON.stringify([key, metric, analysis.granularity, trendScope.filters])
  const trend = useBrowseData<string | null, OverviewTrendData<MetricId, Filters>>({
    query: trendKey,
    scopeKey: dataScope,
    enabled: trendKey !== null && range !== null,
    fetcher: async (_k, { signal }) => {
      const buckets = buildBuckets(range!, analysis.granularity, base.period)
      const res = await backend.api.analytics.series(scope, { metric, buckets: buckets.map((b) => ({ key: b.key, ...day(b) })), filters: trendScope.filters! }, { signal })
      const byKey = new Map(res.points.map((p) => [p.key, p.value]))
      return {
        applied: { range: res.meta.range, filters: res.meta.filters },
        metric,
        granularity: analysis.granularity,
        points: buckets.map((b) => ({ key: b.key, ...bucketLabel(b, analysis.granularity, locale), ...day(b), status: b.status, partial: b.partial, value: byKey.get(b.key) ?? null })),
      }
    },
  })

  // ---------------------------------------------------------------- 内訳（選択元。内訳の選択を適用しない）
  const breakdownKey = key === null ? null : JSON.stringify([key, metric, dimension])
  const breakdown = useBrowseData<string | null, OverviewBreakdownData<MetricId, Filters, MetricDimension>>({
    query: breakdownKey,
    scopeKey: dataScope,
    enabled: breakdownKey !== null && range !== null,
    fetcher: async (_k, { signal }) => {
      const cmp = metricSpec(metric, locale).kind === "point" ? pointCmp : analysis.comparison
      const { groups, meta } = await fetchGroupedBreakdown(backend, scope, { metric, dimension, range: day(range!), baselineRange: cmp.status === "ready" ? day(cmp.range) : null, filters, locale }, signal)
      return { applied: { range: meta.range, filters: meta.filters }, metric, dimension, groups, comparison: cmp }
    },
  })

  // ---------------------------------------------------------------- 明細（上位。明細の閲覧の権限が必要）
  // 明細の権限。認可の再確認の間は「権限がない」と示さず、ほかの領域と同じく読み込み中にする（下の detailsRegion）
  const canDrill = can(access, ["analytics.view", "customers.view"])
  // 権限を確認している間は、確認の前に明細へのリンクを示していた場合だけ、同じ場所を確保する（指標の高さを変えず、下の領域を動かさない）。
  // この間、指標は読み込み中のため、リンクは見えず、押せない。リンクの権限がない利用者には、場所を作らない
  const [couldDrill, setCouldDrill] = useState(canDrill)
  if (!verifying && couldDrill !== canDrill) setCouldDrill(canDrill)
  const detailKey = key === null || detailScope.status !== "ready" || !canDrill ? null : JSON.stringify([key, metric, detailScope.filters])
  const details = useBrowseData<string | null, OverviewDetailsData<MetricId, Filters, DetailRow>>({
    query: detailKey,
    scopeKey: dataScope,
    enabled: detailKey !== null && range !== null,
    fetcher: async (_k, { signal }) => {
      const res = await backend.api.analytics.details(scope, { metric, range: day(range!), filters: detailScope.filters!, sort: detailSortFor(metric), page: { index: 0, size: 5 } }, { signal })
      return { applied: { range: res.meta.range, filters: res.meta.filters }, metric, rows: res.rows, total: res.total, hiddenCount: res.hiddenCount, value: res.value }
    },
  })

  const label = (extra: string[] = []) => (d: { applied: { range: { from: string; to: string } | null; filters: Filters } } | undefined) => conditionsLabel(d?.applied, fields, extra, locale)
  // 指標ごとの領域は、表示中の結果の指標の名前も示す（指標を変えた直後の再取得の間に、前の指標の値であることがわかる）
  const metricLabel = (d: { applied: { range: { from: string; to: string } | null; filters: Filters }; metric: MetricId } | undefined) => conditionsLabel(d?.applied, fields, d ? [metricSpec(d.metric, locale).label] : [], locale)
  const noTarget = { title: en ? "The selected segment does not overlap page conditions" : "選んだ区分は、ページ全体の条件と重なりません", description: en ? "No matching data was aggregated. Clear the breakdown selection." : "対象がないため、集計していません。内訳の選択を解除してください。", retry: false, kind: "restricted" as const }
  const trendRegion =
    trendScope.status === "conflict"
      ? staticRegion<OverviewTrendData<MetricId, Filters>>({ kind: "error", failure: noTarget })
      : // 表示中の結果の指標と集計単位も示す（指標を変えた直後の再取得の間に、前の指標の値であることがわかる）
        toRegion(trend, en ? "Could not load trend" : "推移を取得できませんでした", (d) => conditionsLabel(d?.applied, fields, d ? [metricSpec(d.metric, locale).label, granularityLabel(d.granularity, locale)] : [], locale), verifying, locale)
  const detailsRegion = verifying
    ? toRegion(details, en ? "Could not load details" : "明細を取得できませんでした", label(), verifying, locale)
    : !canDrill
    ? staticRegion<OverviewDetailsData<MetricId, Filters, DetailRow>>({ kind: "error", failure: { title: en ? "You cannot view details" : "明細を表示する権限がありません", description: en ? "Aggregate values remain available. Ask an organization administrator for customer access if you need details." : "集計の値は表示しています。明細が必要な場合は、組織の管理者に顧客の閲覧の権限を依頼してください。", retry: false, kind: "restricted" } })
    : detailScope.status === "conflict"
      ? staticRegion<OverviewDetailsData<MetricId, Filters, DetailRow>>({ kind: "error", failure: noTarget })
      : toRegion(details, en ? "Could not load details" : "明細を取得できませんでした", metricLabel, verifying, locale)
  const columns: DetailColumn<DetailRow>[] = useMemo(() => detailColumnsFor(metric, locale), [metric, locale])

  return (
    <AnalysisOverview<MetricId, Filters, MetricDimension, DetailRow>
      scrollElement={getContentScrollElement}
      title={en ? "Churn analysis" : TITLE}
      locale={locale}
      analysis={analysis}
      context={base.period}
      dataStart={base.dataStart}
      periodPresets={["last-month", "last-quarter", "this-fiscal-year", "last-fiscal-year", "last-12-months", "this-month"]}
      comparisonOptions={["previous-year", "previous-period", "previous-month", "previous-quarter", "custom", "none"]}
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
      // 認可を確認できていない間は、選んだ区分の名前（担当者の氏名を含む）を示さない
      crossFilter={verifying && cross.selection ? { ...cross, selection: { ...cross.selection, label: verifying === "stale" ? en ? "(access not verified)" : "（権限を確認できていません）" : en ? "(verifying access)" : "（権限を確認しています）" } } : cross}
      summary={toRegion(summary, en ? "Could not load key metrics" : "主要な指標を取得できませんでした", label(), verifying, locale)}
      trend={trendRegion}
      breakdown={toRegion(breakdown, en ? "Could not load breakdown" : "内訳を取得できませんでした", metricLabel, verifying, locale)}
      details={detailsRegion}
      detailColumns={columns}
      detailRowKey={(r) => r.key}
      // 集計の時点は、現在の条件の結果を表示している間だけ示す（前の条件の結果の時点を残さない）
      freshness={!verifying && summary.isCurrent && summary.data ? { asOf: summary.data.asOf, timeZone: base.context.timeZone } : null}
      detailOrder={detailSortFor(metric).key === "amount" ? en ? `Highest ${detailColumnsFor(metric, locale).find((c) => c.id === "amount")!.header} first` : `${detailColumnsFor(metric).find((c) => c.id === "amount")!.header}の大きい順` : en ? `Newest ${detailColumnsFor(metric, locale).find((c) => c.id === "date")!.header} first` : `${detailColumnsFor(metric).find((c) => c.id === "date")!.header}の新しい順`}
      notice={notice}
      drillLink={(request) => (canDrill || (verifying === "pending" && couldDrill) ? router.linkProps(drillDestination(request, "analytics.overview")) : null)}
      comparisonLink={router.linkProps(siblingDestination("analytics.comparison", analysis.query, range ? day(range) : null, { metric: comparisonMetricIds.includes(metric) ? metric : undefined, dimension, basis }))}
      accessUnverified={accessUnverifiedOf(access)}
      accessChecking={verifying === "pending"}
      restore={record?.position ?? null}
      onLeave={(position) => router.records.write<Record_>(RECORD, scopeKey, { position, cross: cross.snapshot })}
    />
  )
}
