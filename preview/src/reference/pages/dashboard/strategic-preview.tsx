import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { fromDateString, toDateString, type DateString } from "@/lib/date"
import { resolveContentAccess, useAccess } from "@/patterns/access"
import { AccessState } from "@/patterns/access-state"
import {
  alignBuckets,
  buildBuckets,
  comparisonRange,
  describeRange,
  fullPeriodOf,
  getPeriodElapsed,
  type AnalysisPeriod,
  type ComparisonMode,
  type ComparisonRange,
  type PeriodContext,
  type RelativePeriodId,
} from "@/patterns/analysis-period"
import { scopeFilters, useAnalysisQuery, useCrossFilter, type AnalysisQuery, type CrossFilterSelection } from "@/patterns/analysis-query"
import { useBrowseData, type BrowseDataStatus } from "@/patterns/browse-data"
import { captureAnalysisPosition, useAnalysisPositionRestore, type AnalysisPosition } from "@/patterns/drill-down"
import { formatMetricValue } from "@/patterns/metric-format"
import { DataRegionError } from "@/patterns/data-states"
import { PageLayout } from "@/patterns/page-layout"
import { Skeleton } from "@/components/ui/skeleton"
import {
  StrategicDashboard,
  type MrrBridgeValues,
  type StrategicBreakdownRegion,
  type StrategicMetric,
} from "@/pages/dashboard/strategic-dashboard"
import type { DashboardAction, DashboardLink, DashboardRegionData } from "@/pages/dashboard/dashboard-parts"

import {
  destination,
  metricCatalog,
  monthKey,
  planName,
  referenceDataScopeKey,
  referenceGranularities,
  referencePlans,
  referenceScopeKey,
  toPeriodContext,
  type AnalysisContext,
  type AnalysisMeta,
  type MetricDimension,
  type MetricFilters,
  type MetricId,
  type PlanId,
  type ReferenceDestination,
  type ReferenceGrants,
  type ReferenceGranularity,
  type ReferenceRouteParams,
  type Region,
  type RequestScope,
  type TargetMetric,
} from "../.."
import { contentScrollElement, ReferencePreview, useAccessSignal, useDataSignal, useMockNow, type ReferencePageContext } from "../../adapter"
import { ContextDisplayFocus, useReloadOnWorkspaceDay, useWorkspaceSettingsSignal, type ContextDisplay } from "../context-refresh"
import { baselineShort, comparisonShort, dateTime, describeFilters, filterParams, formatOf, monthDay, planDisplayName, regionName, unfairReason, yenFormat } from "./dashboard-preview-shared"
import { unfairReasonShort } from "@/pages/analytics/analytics-format"

// Strategic Dashboard の個別のプレビュー（#/pages-strategic-dashboard）。
// 模擬のバックエンド（analytics.*）とルーターを、Registry の Page（registry/pages/dashboard/strategic-dashboard.tsx）の props に対応させる。
// - 認可：useAccess（認可の変更の知らせで取得し直す）。閲覧は resolveContentAccess（確認中は保護された情報を表示しない）。
// - 取得：領域ごとの useBrowseData。取得したデータのスコープに認可の版を含める。主要な指標は 1 回の要求で、集計の時点をそろえる。
// - 条件：useAnalysisQuery（allowedGranularities に referenceGranularities）。条件の変更は router.replaceParams で URL に反映する。
// - 移動：Drill-down は、応答の meta（実際に集計に使った期間と条件）を渡す。離れる前に位置と Cross-filtering の選択を記録し、
//   戻る・進むで来た場合だけ復元する。

export function StrategicDashboardPreview({ locale = "ja" }: { locale?: "ja" | "en" }) {
  return (
    <ReferencePreview
      base="pages-strategic-dashboard"
      locale={locale}
      initial={destination("dashboard.strategic")}
      routes={{ "dashboard.strategic": (context) => context.scope && <StrategicScreen {...context} scope={context.scope} locale={locale} /> }}
    />
  )
}

type Ctx = ReferencePageContext<"dashboard.strategic"> & { scope: RequestScope }

/** Reference Application（08）も、この画面をそのまま接続する */
export function StrategicScreen(props: Ctx & { locale?: "ja" | "en" }) {
  const { backend, scope, locale = "ja" } = props
  const scopeKey = referenceScopeKey(scope)
  const accessSignal = useAccessSignal(scope.workspaceId)
  const access = useAccess<string, string, ReferenceGrants>({ scopeKey, revision: accessSignal, fetcher: ({ signal }) => backend.api.access.get(scope, { signal }) })
  const content = resolveContentAccess(access, { view: ["analytics.view"], feature: "analytics" })
  const dataSignal = useDataSignal(scope.workspaceId)
  const now = useMockNow()
  const settingsSignal = useWorkspaceSettingsSignal(scope.workspaceId)
  // 集計の文脈（今日、タイムゾーン、週の始まり、会計年度、集計済みの時刻）。組織の日付が変わったとき（読み込んだ文脈のタイムゾーンの日付。
  // context-refresh.tsx）と、組織の設定（タイムゾーン、週の始まり、会計年度など）が変わったときに取得し直す。
  // 業務データのほかの変更では取得し直さない（集計済みの時刻が変わると条件のキーが変わり、同じ条件の再取得にならないため。
  // 業務データの変更は、各領域が同じ条件のまま reload する）。
  // 文脈は、認可の版を含めないスコープで持つ（権限の変更だけで、選んでいる期間と条件を失わない）。
  // 取得し直しに失敗したら、前の文脈と画面の内容を表示せず、最初の取得の失敗と同じ表示にする（再試行は URL の条件を保つ）
  const context = useBrowseData<number, AnalysisContext>({
    query: settingsSignal,
    scopeKey,
    enabled: content.mode === "edit" || content.mode === "read-only",
    discardOnError: () => true,
    fetcher: (_q, { signal }) => backend.api.analytics.context(scope, { signal }),
  })
  useReloadOnWorkspaceDay(context, context.data, now)
  const accessFailed = content.mode === "pending" && (content.status === "error" || content.status === "stale")
  const display: ContextDisplay = content.mode === "hidden" ? "hidden" : accessFailed ? "access-error" : context.data ? "content" : context.status === "error" ? "failure" : "pending"
  // 表示を置き換えて、フォーカスのあった要素が外れたときに、フォーカスを次の表示の h1 へ移す（ContextDisplayFocus）
  const heading = useRef<HTMLHeadingElement>(null)
  if (content.mode === "hidden") {
    return (
      <ContextDisplayFocus display={display} heading={heading}>
        <PageLayout width="wide">
          <AccessState kind="forbidden" title={locale === "en" ? "You cannot view this dashboard" : "ダッシュボードを表示する権限がありません"} description={locale === "en" ? "Ask a workspace administrator for access." : "必要な場合は、組織の管理者に閲覧の権限を依頼してください。"} data-testid="strategic-forbidden" />
        </PageLayout>
      </ContextDisplayFocus>
    )
  }
  // 認可を確かめられない（通信の失敗など）：読み込み中のまま止めず、理由と取得し直す操作を示す
  if (accessFailed) {
    return (
      <ContextDisplayFocus display={display} heading={heading}>
        <PageLayout width="wide" data-testid="strategic-access-error">
          <h1 ref={heading} className="text-page-title">{locale === "en" ? "Business overview" : "事業の状況"}</h1>
          <DataRegionError title={locale === "en" ? "Could not verify access" : "権限を確認できませんでした"} description={locale === "en" ? "Check your connection and try again. Metrics stay hidden until access is verified." : "接続を確かめてから、もう一度確認してください。権限を確認するまで、集計の値は表示しません。"} onRetry={access.reload} retryLabel={locale === "en" ? "Try again" : "もう一度確認"} />
        </PageLayout>
      </ContextDisplayFocus>
    )
  }
  if (!context.data) {
    const failed = context.status === "error"
    return (
      <ContextDisplayFocus display={display} heading={heading}>
        <PageLayout width="wide" data-testid="strategic-loading" aria-busy={failed ? undefined : "true"}>
          <h1 ref={heading} className="text-page-title">
            {locale === "en" ? "Business overview" : "事業の状況"}
          </h1>
          {failed ? (
            <DataRegionError title={locale === "en" ? "Could not load analytics" : "集計の情報を取得できませんでした"} description={locale === "en" ? "Check your connection and try again." : "接続を確かめてから、もう一度取得してください。"} onRetry={context.reload} retryLabel={locale === "en" ? "Try again" : undefined} />
          ) : (
            <div aria-hidden="true" className="flex flex-col gap-8">
              <Skeleton className="h-10 w-full max-w-xl" />
              <Skeleton className="h-24 w-full max-w-md" />
            </div>
          )}
        </PageLayout>
      </ContextDisplayFocus>
    )
  }
  return (
    <ContextDisplayFocus display={display} heading={heading}>
      <StrategicContent {...props} locale={locale} context={context.data} access={access} verified={content.mode !== "pending"} dataSignal={dataSignal} />
    </ContextDisplayFocus>
  )
}

type StrategicFilters = { regions: Region[]; plans: PlanId[] }
const defaultFilters: StrategicFilters = { regions: [], plans: [] }
const presets: RelativePeriodId[] = ["this-month", "last-month", "this-quarter", "last-quarter", "this-fiscal-year", "last-fiscal-year"]
const comparisonOptions: ComparisonMode[] = ["previous-month", "previous-quarter", "previous-year", "previous-period", "custom", "none"]
const trendMetrics: MetricId[] = ["mrr", "active-customers", "revenue", "customer-churn-rate", "gross-margin", "new-customers", "churned-customers"]
const overviewMetrics: MetricId[] = ["mrr", "active-customers", "customer-churn-rate", "gross-margin", "revenue"]
const englishMetricLabels: Partial<Record<MetricId, string>> = {
  mrr: "MRR", "active-customers": "Active customers", "customer-churn-rate": "Customer churn rate",
  "gross-margin": "Gross margin", revenue: "Revenue", "new-customers": "New customers",
  "churned-customers": "Churned customers", "churned-mrr": "Churned MRR",
}
const englishComparisonShort: Record<ComparisonMode, string> = {
  none: "", "previous-period": "vs. previous period", "previous-month": "vs. previous month",
  "previous-quarter": "vs. previous quarter", "previous-year": "vs. last year", custom: "vs. comparison range",
}
const englishBaselineShort: Record<ComparisonMode, string> = {
  none: "", "previous-period": "Previous period", "previous-month": "Previous month",
  "previous-quarter": "Previous quarter", "previous-year": "Last year", custom: "Comparison range",
}
const labelOf = (id: MetricId, locale: "ja" | "en") => locale === "en" ? englishMetricLabels[id] ?? metricCatalog[id].label : metricCatalog[id].label
const metricFormat = (id: MetricId, locale: "ja" | "en") => {
  const base = formatOf(id)
  if (locale === "ja") return base
  return base.style === "currency" ? { ...base, locale: "en-US", unit: undefined, currency: "JPY" } : { ...base, locale: "en-US", unit: base.unit === "社" || base.unit === "件" ? undefined : base.unit }
}
const yenFor = (locale: "ja" | "en") => locale === "en" ? { ...yenFormat, locale: "en-US", unit: undefined, currency: "JPY" } : yenFormat
const englishBucketLabel = (bucket: ReturnType<typeof buildBuckets>[number], fiscalStartMonth: number | undefined) => {
  const start = bucket.unitStart
  const fiscalMonth = fiscalStartMonth ?? 1
  const month = new Intl.DateTimeFormat("en-US", { month: "short" }).format(start)
  const year = start.getFullYear()
  const date = `${month} ${start.getDate()}, ${year}`
  if (bucket.granularity === "day") return { label: `${month} ${start.getDate()}`, fullLabel: date }
  if (bucket.granularity === "week") return { label: `${month} ${start.getDate()}–`, fullLabel: `Week of ${date}` }
  if (bucket.granularity === "month") return { label: month, fullLabel: `${month} ${year}` }
  if (bucket.granularity === "quarter") {
    const fiscalYear = start.getMonth() + 1 < fiscalMonth ? year - 1 : year
    const quarter = Math.floor(((start.getMonth() + 1 - fiscalMonth + 12) % 12) / 3) + 1
    return { label: `Q${quarter}`, fullLabel: `${fiscalMonth === 1 ? "" : "FY"}${fiscalYear} Q${quarter}` }
  }
  if (bucket.granularity === "year") return { label: fiscalMonth === 1 ? String(year) : `FY${year}`, fullLabel: fiscalMonth === 1 ? String(year) : `Fiscal year ${year}` }
  return { label: bucket.label, fullLabel: bucket.fullLabel }
}
/**
 * 指標ごとに示す、短い理由（「今日は集計の途中」）。比較の条件の下（ComparisonSelect）に全文を示すため、指標ごとに同じ長い文を繰り返さない。
 * Analytics の Pages と同じ語にする（unfairReasonShort）。理由の判定は Registry の comparisonRange の結果（fair）のまま変えない
 */
const shortComparisonReason = (comparison: ComparisonRange, locale: "ja" | "en") => {
  const reason = unfairReason(comparison)
  return reason === null ? null : unfairReasonShort(reason, locale)
}

const toMetricFilters = (f: StrategicFilters): MetricFilters => ({ regions: [...f.regions], plans: [...f.plans], terms: [], ownerIds: [] })
const day = (d: Date) => toDateString(d)
const rangeOf = (r: { from: Date; to: Date }) => ({ from: day(r.from), to: day(r.to) })

/** URL の条件を、分析の条件にする。この画面で使わない条件（契約期間、担当者）は外し、知らせる */
function restore(params: ReferenceRouteParams["dashboard.strategic"], locale: "ja" | "en"): { query: Partial<AnalysisQuery<StrategicFilters>>; notice: string | null } {
  const period: AnalysisPeriod | undefined = params.period ? { kind: "relative", id: params.period } : params.from && params.to ? { kind: "absolute", from: params.from, to: params.to } : undefined
  const dropped = [params.terms?.length ? (locale === "en" ? "contract term" : "契約期間") : null, params.ownerIds?.length ? (locale === "en" ? "owner" : "担当者") : null].filter(Boolean)
  return {
    query: {
      ...(period ? { period } : {}),
      ...(params.comparison ? { comparison: params.comparison } : {}),
      ...(params.comparison === "custom" && params.compareFrom && params.compareTo ? { comparisonCustom: { from: params.compareFrom, to: params.compareTo } } : {}),
      ...(params.granularity ? { granularity: params.granularity, granularityMode: "manual" as const } : {}),
      filters: { regions: params.regions ?? [], plans: params.plans ?? [] },
    },
    notice: dropped.length ? locale === "en" ? `This dashboard does not use ${dropped.join(" or ")} filters, so they were removed.` : `この画面では${dropped.join("と")}の条件を使わないため、外して表示しています` : null,
  }
}

function toParams(q: AnalysisQuery<StrategicFilters>, metric: MetricId, granularity: ReferenceGranularity): ReferenceRouteParams["dashboard.strategic"] {
  return {
    ...(q.period.kind === "relative" ? { period: q.period.id } : { from: q.period.from, to: q.period.to }),
    comparison: q.comparison,
    ...(q.comparison === "custom" && q.comparisonCustom ? { compareFrom: q.comparisonCustom.from, compareTo: q.comparisonCustom.to } : {}),
    ...(q.granularityMode === "manual" ? { granularity } : {}),
    ...(q.filters.regions.length ? { regions: q.filters.regions } : {}),
    ...(q.filters.plans.length ? { plans: q.filters.plans } : {}),
    ...(metric !== "mrr" ? { metric } : {}),
  }
}

type Overview = {
  values: Partial<Record<MetricId, number | null>>
  baseline: Partial<Record<MetricId, number | null>> | null
  pointBaseline: Partial<Record<MetricId, number | null>> | null
  targets: Partial<Record<TargetMetric, { value: number | null }>>
  cmp: ComparisonRange
  pointCmp: ComparisonRange
  meta: AnalysisMeta
}

/** 位置の記録（戻る・進むで来たときに復元する） */
type PositionRecord = { position: AnalysisPosition; cross: { selection: CrossFilterSelection | null; resetKey?: string } }

const fetchTargets = async (api: Ctx["backend"]["api"], scope: RequestScope, metric: TargetMetric, month: string, signal: AbortSignal) => {
  // その組織が、この指標の目標を使っているか（直近 12 か月に 1 件でも設定があるか）。使っていない場合は、目標の表示を置かない
  const [y, m] = month.split("-").map(Number)
  const periods = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(y, m - 1 - i, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
  })
  const res = await api.analytics.targets(scope, { metric, periods }, { signal })
  const used = Object.values(res.targets).some((v) => v !== null)
  return used ? { value: res.targets[month] ?? null } : undefined
}

function StrategicContent({
  locale = "ja",
  params,
  backend,
  router,
  scope,
  context: raw,
  access,
  verified,
  dataSignal,
}: Ctx & { locale?: "ja" | "en"; context: AnalysisContext; access: ReturnType<typeof useAccess<string, string, ReferenceGrants>>; verified: boolean; dataSignal: number }) {
  const en = locale === "en"
  const api = backend.api
  const scopeKey = referenceScopeKey(scope)
  const dataScope = referenceDataScopeKey({ ...scope, authzRevision: verified && access.grants ? access.grants.revision : "unverified" })
  const pctx: PeriodContext = useMemo(() => toPeriodContext(raw), [raw])
  const [restored] = useState(() => restore(params, locale))
  const [metric, setMetricState] = useState<MetricId>(params.metric && trendMetrics.includes(params.metric) ? params.metric : "mrr")
  const metricRef = useRef(metric)
  const a = useAnalysisQuery<StrategicFilters>({
    locale,
    defaultQuery: { period: { kind: "relative", id: "this-month" }, comparison: "previous-month", filters: defaultFilters },
    initialQuery: restored.query,
    context: pctx,
    allowedGranularities: referenceGranularities,
    aggregationKey: "reference-metrics:v1",
    onQueryChange: (q) => router.replaceParams(destination("dashboard.strategic", toParams(q, metricRef.current, q.granularity as ReferenceGranularity))),
  })
  const setMetric = (m: string) => {
    const next = m as MetricId
    metricRef.current = next
    setMetricState(next)
    router.replaceParams(destination("dashboard.strategic", toParams(a.query, next, a.granularity as ReferenceGranularity)))
  }

  const period = a.period
  const ready = period.status === "ready" ? period : null
  const range = ready ? rangeOf(ready.range) : null
  const filters = toMetricFilters(a.query.filters)
  const cmp = a.comparison
  // 時点の指標（MRR、契約企業数）は、同じ比較の対象を「同じ時点」の方式で比べる
  const pointCmp: ComparisonRange = ready && cmp.status === "ready" ? comparisonRange({ period: ready, mode: a.query.comparison, basis: "point-in-time", custom: cmp.mode === "custom" ? cmp.range : null, context: pctx }) : cmp
  const enabled = verified && a.key !== null && range !== null
  // 主要な指標、増減、内訳の取得の条件のキー。集計の単位は推移だけの条件のため、含めない
  // （集計の単位を変えても、ほかの領域を取得し直さず、Cross-filtering の選択も保つ）
  // Pattern の key の形に依存せず、この画面が使う条件から作る（a.key が null の場合は、条件が不正で取得しない）
  const baseKey =
    a.key === null || !ready
      ? null
      : JSON.stringify({
          range: rangeOf(ready.range),
          comparison: cmp.status === "ready" ? [rangeOf(cmp.range), cmp.basis] : cmp.status,
          point: pointCmp.status === "ready" ? rangeOf(pointCmp.range) : pointCmp.status,
          filters: a.query.filters,
          timeZone: pctx.timeZone ?? null,
          weekStartsOn: pctx.weekStartsOn ?? null,
          fiscalYearStartMonth: pctx.fiscalYearStartMonth ?? null,
          asOf: pctx.asOf ?? null,
        })

  // 絞り込みの選択肢（この組織に記録のある地域）。契約から求める内訳の区分を使う
  const regionOptions = useBrowseData({
    query: raw.today,
    scopeKey: dataScope,
    enabled: verified,
    fetcher: async (_q, { signal }) => (await api.analytics.breakdown(scope, { metric: "active-customers", dimension: "region", range: { from: raw.today, to: raw.today } }, { signal })).rows.map((r) => r.key as Region),
  })

  // 1 主要な指標：1 回の要求で、集計の時点をそろえる
  const overview = useBrowseData<string | null, Overview>({
    query: baseKey,
    scopeKey: dataScope,
    enabled,
    fetcher: async (_q, { signal }) => {
      const cmpRange = cmp.status === "ready" ? rangeOf(cmp.range) : null
      const pointRange = pointCmp.status === "ready" ? rangeOf(pointCmp.range) : null
      const month = ready!.unit === "month" ? monthKey(range!.to) : null
      // 目標は組織の全体の目標。絞り込んでいる間は比べない
      const useTargets = month !== null && filters.regions.length === 0 && filters.plans.length === 0
      const [current, baseline, point, mrrT, revenueT, churnT] = await Promise.all([
        api.analytics.values(scope, { metrics: overviewMetrics, range: range!, filters }, { signal }),
        cmpRange ? api.analytics.values(scope, { metrics: ["revenue", "customer-churn-rate", "gross-margin"], range: cmpRange, filters }, { signal }) : null,
        pointRange ? api.analytics.values(scope, { metrics: ["mrr", "active-customers"], range: pointRange, filters }, { signal }) : null,
        useTargets ? fetchTargets(api, scope, "mrr", month!, signal) : undefined,
        useTargets ? fetchTargets(api, scope, "revenue", month!, signal) : undefined,
        useTargets ? fetchTargets(api, scope, "customer-churn-rate-limit", month!, signal) : undefined,
      ])
      return {
        values: current.values,
        baseline: baseline?.values ?? null,
        pointBaseline: point?.values ?? null,
        targets: { mrr: mrrT, revenue: revenueT, "customer-churn-rate-limit": churnT },
        cmp,
        pointCmp,
        meta: current.meta,
      }
    },
  })

  // Cross-filtering：内訳の行の選択で、推移ともう一方の内訳を絞り込む。主要な指標には適用しない。
  // 全体の条件（期間、比較、絞り込み）か、指標が変わったら解除する
  const [restoredPosition] = useState(() => (router.entry.arrival === "pop" ? router.records.read<PositionRecord>("strategic-position", scopeKey) : null))
  const cross = useCrossFilter({ resetKey: `${baseKey}:${metric}`, initialSelection: restoredPosition?.cross ?? null })
  // リンクを押した時点の選択を記録する（リンクの onClick は、指標の表示を作った描画の値を持ち続けるため、最新の選択を ref で読む）
  const crossSnapshot = useRef(cross.snapshot)
  useEffect(() => {
    crossSnapshot.current = cross.snapshot
  })
  const narrowedFor = (regionId: string): MetricFilters | null => {
    const s = cross.forRegion(regionId)
    if (!s) return filters
    const scoped = scopeFilters(filters, { [s.field]: [s.value] } as Partial<MetricFilters>)
    return scoped.status === "ready" ? scoped.filters : null
  }

  // 2 推移：選んだ指標を、期間の区間ごとに。比較の期間の同じ位置の区間を、比較の系列にする
  const trendFilters = narrowedFor("trend")
  const trendKey = enabled && trendFilters ? JSON.stringify([baseKey, metric, a.granularity, trendFilters]) : null
  const trend = useBrowseData({
    query: trendKey,
    scopeKey: dataScope,
    enabled: trendKey !== null,
    fetcher: async (_q, { signal }) => {
      const buckets = buildBuckets(ready!.range, a.granularity, pctx)
      const toInput = (list: typeof buckets) => list.map((b) => ({ key: b.key, from: day(b.from), to: day(b.to) }))
      const baseBuckets = cmp.status === "ready" ? buildBuckets(cmp.range, a.granularity, pctx) : null
      const [cur, base] = await Promise.all([
        api.analytics.series(scope, { metric, buckets: toInput(buckets), filters: trendFilters! }, { signal }),
        baseBuckets ? api.analytics.series(scope, { metric, buckets: toInput(baseBuckets), filters: trendFilters! }, { signal }) : null,
      ])
      const aligned = baseBuckets ? alignBuckets(buckets, baseBuckets, { by: "position", allowDifferentLength: true }) : []
      const baseValue = new Map(base?.points.map((p) => [p.key, p.value]) ?? [])
      const curValue = new Map(cur.points.map((p) => [p.key, p.value]))
      const baseFor = new Map(aligned.filter((r) => r.current && r.baseline).map((r) => [r.current!.key, baseValue.get(r.baseline!.key) ?? null]))
      return {
        metric,
        granularity: a.granularity,
        cmp,
        filters: trendFilters!,
        meta: cur.meta,
        // 応答の点は、区間のキーで対応させる（順序に頼らない）
        points: buckets.map((b) => ({ key: b.key, ...(en ? englishBucketLabel(b, pctx.fiscalYearStartMonth) : { label: b.label, fullLabel: b.fullLabel }), value: curValue.get(b.key) ?? null, baseline: baseFor.get(b.key) ?? null, inProgress: b.inProgress })),
      }
    },
  })

  // 3 MRR の増減：全体と、プランごと（プランごとの行の合計は、全体と一致する）
  const bridge = useBrowseData({
    query: enabled ? baseKey : null,
    scopeKey: dataScope,
    enabled,
    fetcher: async (_q, { signal }) => {
      const plans = filters.plans.length ? filters.plans : referencePlans.map((p) => p.id)
      const [total, ...rows] = await Promise.all([
        api.analytics.bridge(scope, { range: range!, filters }, { signal }),
        ...plans.map((p) => api.analytics.bridge(scope, { range: range!, filters: { ...filters, plans: [p] } }, { signal })),
      ])
      return { total: total.bridge, rows: plans.map((p, i) => ({ key: p, label: planDisplayName(p, locale), ...rows[i].bridge })), meta: total.meta }
    },
  })

  // 内訳：プラン別と地域別（選んだ指標）
  const breakdownOf = (id: "plan" | "region") => {
    const f = narrowedFor(id)
    const key = enabled && f ? JSON.stringify([baseKey, metric, id, f]) : null
    return { key, filters: f }
  }
  const planQ = breakdownOf("plan")
  const regionQ = breakdownOf("region")
  const fetchBreakdown = (dimension: MetricDimension, f: MetricFilters) => async (_q: unknown, { signal }: { signal: AbortSignal }) => {
    const res = await api.analytics.breakdown(scope, { metric, dimension, range: range!, filters: f }, { signal })
    return { ...res, filters: f }
  }
  const planBreakdown = useBrowseData({ query: planQ.key, scopeKey: dataScope, enabled: planQ.key !== null, fetcher: fetchBreakdown("plan", planQ.filters!) })
  const regionBreakdown = useBrowseData({ query: regionQ.key, scopeKey: dataScope, enabled: regionQ.key !== null, fetcher: fetchBreakdown("region", regionQ.filters!) })

  // 業務データが変わったら、同じ条件のまま取得し直す（条件の変更ではないため、失敗したときは前の結果を残し、更新できなかったことを示す）
  const shownSignal = useRef(dataSignal)
  useEffect(() => {
    if (shownSignal.current === dataSignal) return
    shownSignal.current = dataSignal
    for (const r of [overview, trend, bridge, planBreakdown, regionBreakdown, regionOptions]) r.reload()
  }, [dataSignal]) // eslint-disable-line react-hooks/exhaustive-deps

  // 戻る・進むで来た場合の、位置の復元（すべての領域の表示が終わった後に 1 回）
  const root = useRef<HTMLDivElement>(null)
  // App Shell の中では AppShellMain がスクロールする（Reference Application）。個別のプレビューは文書
  const scroller = contentScrollElement
  const allReady = [overview, trend, bridge, planBreakdown, regionBreakdown].every((r) => r.status === "ready")
  useAnalysisPositionRestore({ position: restoredPosition?.position ?? null, ready: allReady, root, scrollElement: scroller })
  const linkTo = (dest: ReferenceDestination): DashboardLink => {
    const link = router.linkProps(dest)
    return {
      href: link.href,
      onClick: (event: MouseEvent<HTMLAnchorElement>) => {
        router.records.write<PositionRecord>("strategic-position", scopeKey, {
          position: captureAnalysisPosition({ scrollElement: scroller.current, origin: event.currentTarget, root: root.current }),
          cross: crossSnapshot.current,
        })
        link.onClick(event)
      },
    }
  }

  // 実際に集計に使った期間と条件（meta）で、明細へ移る
  const drillTo = (m: MetricId, meta: AnalysisMeta, member?: { dimension: MetricDimension; keys: string[] }) =>
    linkTo(
      destination("analytics.drill-down", {
        metric: m,
        from: meta.range!.from,
        to: meta.range!.to,
        ...filterParams(meta.filters),
        ...(member ? { dimension: member.dimension, members: member.keys } : {}),
        source: "dashboard.strategic",
      })
    )

  const o = overview.data
  const tz = raw.timeZone
  // 再取得の間に表示している結果の条件。条件が変わった再取得は「前の条件」、同じ条件の再取得（業務データの変更）は「更新前」。
  // 英語の範囲の区切りは、期間の選択と同じ " – "
  const stale = (meta: AnalysisMeta | undefined, extra?: string, filtersNow: MetricFilters | null = filters, sameOther = true) => {
    if (!meta?.range) return null
    const same = sameOther && range !== null && meta.range.from === range.from && meta.range.to === range.to && JSON.stringify(meta.filters) === JSON.stringify(filtersNow)
    const where = describeFilters({ regions: meta.filters.regions, plans: meta.filters.plans }, planName, locale)
    return en
      ? `Results for ${describeRange({ from: fromDateString(meta.range.from)!, to: fromDateString(meta.range.to)! }, "en-US").replace("〜", " – ")}${where ? ` · ${where}` : ""}${extra ? ` · ${extra}` : ""} (${same ? "before update" : "previous filters"})`
      : `${describeRange({ from: fromDateString(meta.range.from)!, to: fromDateString(meta.range.to)! })}${where ? `・${where}` : ""}${extra ? `・${extra}` : ""}の結果（${same ? "更新前" : "前の条件"}）`
  }
  // 領域の取得の状態（data は、表示の形に変えてから渡す）
  const region = (r: { status: BrowseDataStatus; refreshFailed: boolean; reload: () => void }, label: string | null): Omit<DashboardRegionData<never>, "data"> => ({
    status: r.status,
    refreshFailed: r.refreshFailed,
    staleLabel: label,
    onRetry: r.reload,
  })

  const overviewView = useMemo(() => (o ? buildOverview(o, pctx, drillTo, locale) : undefined), [o, locale]) // eslint-disable-line react-hooks/exhaustive-deps

  const t = trend.data
  const trendView = t
    ? {
        metricLabel: labelOf(t.metric, locale),
        format: metricFormat(t.metric, locale),
        points: t.points,
        currentLabel: en ? "Current period" : "今回の期間",
        baselineLabel: t.cmp.status === "ready" ? en ? `${englishBaselineShort[t.cmp.mode]} (${describeRange(t.cmp.range, "en-US")})` : `${baselineShort[t.cmp.mode]}（${describeRange(t.cmp.range)}）` : null,
        // 集計の途中の区間と比較の系列は、凡例（線の種類と名前）と数値の表の「状態」の列で示すため、説明で繰り返さない。
        // 時点の指標を 1 日より長い区間で示す場合だけ、値が区間の最終日の値であることを示す（日別では自明。日英で同じ条件）
        description: (() => {
          const range = describeRange(ready?.range ?? { from: pctx.today, to: pctx.today }, en ? "en-US" : undefined)
          const lastDay = metricCatalog[t.metric].kind === "point" && t.granularity !== "day"
          return en
            ? `Values by ${t.granularity} for ${range}.${lastDay ? " Each value is from the last day of its interval." : ""}`
            : `${range}の${t.granularity === "day" ? "日" : t.granularity === "week" ? "週" : t.granularity === "month" ? "月" : t.granularity === "quarter" ? "四半期" : "年"}ごとの値。${lastDay ? "各区間の最終日の値。" : ""}`
        })(),
      }
    : undefined

  const b = bridge.data
  const bridgeView = b
    ? {
        format: yenFor(locale),
        startLabel: monthDay(shiftDay(b.meta.range!.from, -1)),
        endLabel: monthDay(b.meta.range!.to),
        total: b.total as MrrBridgeValues,
        rows: b.rows,
        rowLabel: en ? "Plan" : "プラン",
        showTransfers: b.meta.filters.plans.length > 0,
      }
    : undefined

  const breakdownView = (r: typeof planBreakdown, dimension: MetricDimension) =>
    r.data
      ? {
          format: metricFormat(r.data.metric, locale),
          total: r.data.total,
          additive: metricCatalog[r.data.metric].additive,
          items: r.data.rows.map((row) => ({
            key: row.key,
            label: dimension === "plan" ? planDisplayName(row.key as PlanId, locale) : regionName(row.key as Region, locale),
            value: row.value,
            link: { label: en ? `View ${dimension === "plan" ? planDisplayName(row.key as PlanId, locale) : regionName(row.key as Region, locale)} details` : `${row.label}の明細を見る`, ...drillTo(r.data!.metric, r.data!.meta, { dimension, keys: [row.key] }) },
          })),
        }
      : undefined
  const metricLabel = labelOf(metric, locale)
  const breakdowns: StrategicBreakdownRegion[] = [
    { id: "plan", title: en ? `${metricLabel} by plan` : `プラン別の${spaced(metricLabel)}`, dimensionLabel: en ? "plan" : "プラン", region: { ...region(planBreakdown, stale(planBreakdown.data?.meta, undefined, planQ.filters, planBreakdown.data?.metric === metric)), data: breakdownView(planBreakdown, "plan") } },
    { id: "region", title: en ? `${metricLabel} by region` : `地域別の${spaced(metricLabel)}`, dimensionLabel: en ? "region" : "地域", region: { ...region(regionBreakdown, stale(regionBreakdown.data?.meta, undefined, regionQ.filters, regionBreakdown.data?.metric === metric)), data: breakdownView(regionBreakdown, "region") } },
  ]

  const selection = cross.selection
  const fieldOf = { plan: "plans", region: "regions" } as const

  // 確認が必要な事項：実際の判断の対象だけ（解約率が上限を超えた、MRR が期首より減った）
  const attention: DashboardAction[] = []
  if (o) {
    const churn = o.values["customer-churn-rate"]
    const limit = o.targets["customer-churn-rate-limit"]?.value
    if (typeof churn === "number" && typeof limit === "number" && churn > limit) {
      attention.push({
        id: "churn-over-limit",
        label: en ? `Churn rate exceeds the ${monthLabel(o.meta.range!.to, locale)} limit (${(limit * 100).toFixed(1)}%)` : `解約率が${monthLabel(o.meta.range!.to)}の上限（${(limit * 100).toFixed(1)}%）を超えています`,
        description: en ? `Current rate: ${(churn * 100).toFixed(1)}%. Review churned customers.` : `現在 ${(churn * 100).toFixed(1)}%。解約した企業を確かめてください。`,
        link: drillTo("churned-customers", o.meta),
        linkLabel: en ? "View churned customers" : "解約した企業を見る",
      })
    }
  }
  if (b && b.total.start !== null && b.total.end !== null && b.total.end < b.total.start) {
    attention.push({
      id: "mrr-decrease",
      label: en ? "MRR decreased during this period" : "MRR が期首より減っています",
      description: en ? `Down ${formatMetricValue(b.total.start - b.total.end, { style: "currency", currency: "JPY", locale: "en-US", notation: "standard" })?.text} from the period start. Review churned MRR.` : `期首から ${new Intl.NumberFormat("ja-JP").format(b.total.start - b.total.end)}円の減少。解約した月額を確かめてください。`,
      link: drillTo("churned-mrr", b.meta),
      linkLabel: en ? "View churned MRR details" : "解約した月額の明細を見る",
    })
  }

  const metaForLinks = o?.meta
  // 移動先には、表示している結果の条件を渡す（再取得の間に、要求中の条件と混ぜない）
  const shownComparison: ComparisonMode = o ? (o.cmp.status === "ready" ? o.cmp.mode : "none") : a.query.comparison
  const shownMetric: MetricId = t?.metric ?? metric
  // 次の操作は、リンクの名前で行き先が分かるため、行き先を言い換える説明を添えない
  const actions: DashboardAction[] = metaForLinks?.range
    ? [
        {
          id: "analysis",
          label: en ? "Analyze with these filters" : "同じ条件で分析する",
          link: linkTo(destination("analytics.overview", { from: metaForLinks.range.from, to: metaForLinks.range.to, comparison: shownComparison, ...filterParams(metaForLinks.filters), metric: shownMetric })),
        },
        {
          id: "comparison",
          label: en ? "Compare periods" : "期間を比べる",
          link: linkTo(destination("analytics.comparison", { from: metaForLinks.range.from, to: metaForLinks.range.to, comparison: shownComparison === "none" ? "previous-period" : shownComparison, ...filterParams(metaForLinks.filters), metric: shownMetric })),
        },
        {
          id: "customers",
          label: en ? "View active customers" : "契約中の顧客の一覧",
          link: linkTo(destination("data.list", { standing: ["active"], ...(metaForLinks.filters.regions.length ? { regions: metaForLinks.filters.regions } : {}), ...(metaForLinks.filters.plans.length ? { plans: metaForLinks.filters.plans } : {}) })),
        },
      ]
    : []

  const regionChoices = regionOptions.data ?? []
  const regionOptionsLoading = regionOptions.status === "loading" || regionOptions.status === "idle"
  const filterControls = (
    <>
      <FilterSelect
        label={en ? "Plan" : "プラン"}
        testId="strategic-plan-filter"
        value={a.query.filters.plans[0] ?? "all"}
        items={[{ value: "all", label: en ? "All plans" : "すべてのプラン" }, ...referencePlans.map((p) => ({ value: p.id, label: planDisplayName(p.id, locale) }))]}
        onChange={(v) => a.setFilters({ plans: v === "all" ? [] : [v as PlanId] })}
      />
      {/*
        地域の絞り込みは、地域が 2 つ以上ある組織だけに置く。置くかは選択肢の取得の後に決まるため、行の最後に置く
        （取得の後に消えても、前の「プラン」などを動かさない）。取得中は、同じ大きさの Skeleton で場所を確保する。
        取得に失敗した場合は置かない（地域で絞り込まない。ほかの操作は使える）
      */}
      {regionOptionsLoading && (
        <Skeleton className="w-fit rounded-md">
          <FilterSelect label={en ? "Region" : "地域"} testId="strategic-region-filter-pending" value="all" items={[{ value: "all", label: en ? "All regions" : "すべての地域" }]} onChange={() => {}} />
        </Skeleton>
      )}
      {!regionOptionsLoading && regionChoices.length > 1 && (
        <FilterSelect
          label={en ? "Region" : "地域"}
          testId="strategic-region-filter"
          value={a.query.filters.regions[0] ?? "all"}
          items={[{ value: "all", label: en ? "All regions" : "すべての地域" }, ...regionChoices.map((r) => ({ value: r, label: regionName(r, locale) }))]}
          onChange={(v) => a.setFilters({ regions: v === "all" ? [] : [v as Region] })}
        />
      )}
    </>
  )
  const shownFilters = o?.meta.filters ?? filters
  const scopeText = describeFilters({ regions: shownFilters.regions, plans: shownFilters.plans }, planName, locale)

  return (
    <div ref={root} className="min-w-0">
      <StrategicDashboard
        locale={locale}
        accessChecking={!verified}
        // 模擬のデータであることは、ほかの Pages と同じく、画面の下の「検証用の操作（模擬のデータ。製品の画面ではありません）」で示す
        description={en ? "Amounts exclude tax." : "金額は税抜き。"}
        asOfLabel={o ? en ? `Data as of ${dateTime(o.meta.asOf, tz, locale)}` : `${dateTime(o.meta.asOf, tz)} 時点の集計` : null}
        conditions={{
          period: a.query.period,
          resolved: period,
          presets,
          onPeriodChange: a.setPeriod,
          comparison: a.query.comparison,
          comparisonRange: cmp,
          comparisonOptions,
          onComparisonChange: (m) => a.setComparison(m),
          customRange: a.query.comparisonCustom,
          onCustomRangeChange: (r) => a.setComparison("custom", r),
          context: pctx,
          min: fromDateString(raw.dataStart),
          filters: filterControls,
          // 地域の選択肢の取得中は、地域の絞り込みを置くかが決まらない（条件の行の高さが変わる場合がある）
          filtersPending: regionOptionsLoading,
          notice: [restored.notice, a.notice].filter(Boolean).join(en ? " " : "。") || null,
        }}
        scopeNote={scopeText ? en ? `Showing contracts for ${scopeText}. Workspace-wide targets are hidden while filters are active.` : `${scopeText}の契約だけを集計しています。目標は組織の全体の目標のため、絞り込んでいる間は示しません。` : null}
        overview={{ ...region(overview, stale(o?.meta, undefined, filters, o ? JSON.stringify(o.cmp) === JSON.stringify(cmp) : true)), data: overviewView }}
        trend={{ ...region(trend, stale(t?.meta, t ? labelOf(t.metric, locale) : undefined, trendFilters, t?.metric === metric && t?.granularity === a.granularity && JSON.stringify(t?.cmp) === JSON.stringify(cmp))), data: trendView }}
        trendControls={{
          metric,
          metricOptions: trendMetrics.map((m) => ({ value: m, label: labelOf(m, locale) })),
          onMetricChange: setMetric,
          granularity: a.granularity,
          granularities: a.granularities,
          shownGranularities: referenceGranularities,
          onGranularityChange: a.setGranularity,
        }}
        bridge={{ ...region(bridge, stale(b?.meta)), data: bridgeView }}
        bridgeTitle={en ? "MRR changes" : undefined}
        breakdowns={breakdowns}
        crossFilter={{
          selected: selection ? { source: selection.source, key: selection.value, label: selection.label, dimensionLabel: selection.source === "plan" ? (en ? "plan" : "プラン") : (en ? "region" : "地域") } : null,
          targets: selection ? (selection.targets ?? []) : [],
          onToggle: (source, item) => {
            const id = source as "plan" | "region"
            cross.toggle({ source: id, field: fieldOf[id], value: item.key, label: item.label, targets: ["trend", id === "plan" ? "region" : "plan"] })
          },
          onClear: cross.clear,
          targetsLabel: en ? "the trend and other breakdown" : "推移ともう一方の内訳",
        }}
        attention={attention}
        actions={actions}
      />
    </div>
  )
}

function FilterSelect({ label, value, items, onChange, testId }: { label: string; value: string; items: { value: string; label: string }[]; onChange: (v: string) => void; testId: string }) {
  const id = `${testId}-label`
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span id={id} className="text-caption text-muted-foreground">
        {label}
      </span>
      <Select items={items} value={value} onValueChange={(v) => v && onChange(String(v))}>
        <SelectTrigger aria-labelledby={id} size="sm" className="w-44 max-w-full text-ui" data-testid={testId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((i) => (
            <SelectItem key={i.value} value={i.value}>
              {i.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** 英字で始まる名前（MRR）の前に空白を入れる（「プラン別の MRR」） */
const spaced = (noun: string) => (/^[A-Za-z0-9]/.test(noun) ? ` ${noun}` : noun).trimEnd()
const monthLabel = (d: DateString, locale: "ja" | "en" = "ja") => locale === "en"
  ? new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`))
  : `${Number(d.slice(5, 7))}月`
function shiftDay(d: DateString, n: number): DateString {
  const x = fromDateString(d)!
  return toDateString(new Date(x.getFullYear(), x.getMonth(), x.getDate() + n))
}

/** 主要な指標の表示。比較は、取得した結果の比較の条件（再取得の間は前の結果の条件）で示す */
function buildOverview(o: Overview, pctx: PeriodContext, drillTo: (m: MetricId, meta: AnalysisMeta) => DashboardLink, locale: "ja" | "en") {
  const en = locale === "en"
  const meta = o.meta
  const end = meta.range!.to
  const asOf = en ? `As of ${monthDay(end)}` : `${monthDay(end)}時点`
  const cmp = o.cmp
  const pcmp = o.pointCmp
  const period = { from: fromDateString(meta.range!.from)!, to: fromDateString(end)! }
  const inProgress = end === meta.today
  const month = monthLabel(end, locale)
  // 目標と比べる期間の経過（累積の指標と、期間の率だけに使う。時点の指標には使わない）
  const full = fullPeriodOf({ status: "ready", range: period, days: 0, inProgress, unit: "month", label: null, truncated: false, requestedTo: null }, pctx)
  const elapsed = full && inProgress ? getPeriodElapsed(full, pctx.today, { todayComplete: false }) : undefined
  const pointCmpOf = (m: MetricId): StrategicMetric["comparison"] =>
    pcmp.status === "ready"
      ? { label: en ? englishComparisonShort[pcmp.mode] : comparisonShort[pcmp.mode], baseline: o.pointBaseline?.[m] ?? null, baselineLabel: en ? `As of ${monthDay(day(pcmp.range.to))}: ${fmtValue(o.pointBaseline?.[m], m, locale)}` : `${monthDay(day(pcmp.range.to))}時点 ${fmtValue(o.pointBaseline?.[m], m, locale)}`, incomparableReason: shortComparisonReason(pcmp, locale) }
      : null
  const periodCmpOf = (m: MetricId): StrategicMetric["comparison"] =>
    cmp.status === "ready" ? { label: en ? englishComparisonShort[cmp.mode] : comparisonShort[cmp.mode], baseline: o.baseline?.[m] ?? null, baselineLabel: `${en ? englishBaselineShort[cmp.mode] : baselineShort[cmp.mode]} ${fmtValue(o.baseline?.[m], m, locale)}`, incomparableReason: shortComparisonReason(cmp, locale) } : null
  const t = o.targets
  const primary: StrategicMetric = {
    id: "mrr",
    label: en ? "MRR (monthly recurring revenue)" : "MRR（月額の契約金額）",
    value: o.values.mrr ?? null,
    format: yenFor(locale),
    kind: "point",
    direction: "increase",
    status: { kind: "partial", text: asOf },
    definition: en ? "Monthly value of active contracts, excluding tax. Churned contracts are removed on their effective date." : metricCatalog.mrr.definition + "（税抜き）。解約は、解約の発効日から除く。",
    comparison: pointCmpOf("mrr"),
    // 月末の MRR の目標。時点の指標のため、期間の経過を渡さない
    target: t.mrr ? { value: t.mrr.value, label: en ? `${month} target` : `${month}末の目標` } : undefined,
    link: { label: en ? "View MRR details" : "MRR の明細を見る", ...drillTo("mrr", meta) },
  }
  const metrics: StrategicMetric[] = [
    {
      id: "active-customers",
      label: en ? "Active customers" : "契約企業数",
      value: o.values["active-customers"] ?? null,
      format: metricFormat("active-customers", locale),
      kind: "point",
      direction: "increase",
      status: { kind: "partial", text: asOf },
      definition: en ? "Customers with at least one active contract. Customers without a contract are excluded." : metricCatalog["active-customers"].definition + "。契約を登録していない顧客は含めない。",
      comparison: pointCmpOf("active-customers"),
      link: { label: en ? "View customer details" : "契約企業の明細を見る", ...drillTo("active-customers", meta) },
    },
    {
      id: "customer-churn-rate",
      label: en ? "Customer churn rate" : "解約率",
      value: o.values["customer-churn-rate"] ?? null,
      format: metricFormat("customer-churn-rate", locale),
      kind: "ratio",
      direction: "decrease",
      definition: en ? "Share of customers whose last active contract ended during the period." : metricCatalog["customer-churn-rate"].definition + "。契約の 1 件を解約しても、ほかの契約が有効な企業は数えない。",
      comparison: periodCmpOf("customer-churn-rate"),
      target: t["customer-churn-rate-limit"] ? { value: t["customer-churn-rate-limit"].value, label: en ? `${month} limit` : `${month}の上限`, elapsed } : undefined,
      link: { label: en ? "View churned customers" : "解約した企業を見る", ...drillTo("churned-customers", meta) },
    },
    {
      id: "gross-margin",
      label: en ? "Gross margin" : "粗利率",
      value: o.values["gross-margin"] ?? null,
      format: metricFormat("gross-margin", locale),
      kind: "ratio",
      direction: "increase",
      emptyLabel: en ? "Unavailable" : "算出できません",
      definition: en ? "Gross profit divided by revenue. Unavailable when a plan has no cost rate." : metricCatalog["gross-margin"].definition + "。原価率の設定がないプランの売上を含む場合は、算出できません。",
      comparison: periodCmpOf("gross-margin"),
    },
    {
      id: "revenue",
      label: en ? "Revenue" : "売上",
      value: o.values.revenue ?? null,
      format: yenFor(locale),
      kind: "cumulative",
      direction: "increase",
      status: inProgress ? { kind: "provisional", text: en ? `In progress (${asOf})` : `途中経過（${asOf}）` } : undefined,
      definition: en ? "Revenue based on daily prorated MRR, excluding tax." : metricCatalog.revenue.definition + "（税抜き）。",
      comparison: periodCmpOf("revenue"),
      target: t.revenue ? { value: t.revenue.value, label: en ? `${month} target` : `${month}の目標`, elapsed } : undefined,
    },
  ]
  return { primary, metrics }
}

function fmtValue(v: number | null | undefined, m: MetricId, locale: "ja" | "en") {
  return formatMetricValue(v, metricFormat(m, locale))?.text ?? (locale === "en" ? "No data" : "データなし")
}
