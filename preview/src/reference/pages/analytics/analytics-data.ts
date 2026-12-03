// Analytics の個別のプレビュー（プレビュー専用。Registry には含めない）：模擬のバックエンドの値を、Registry の Page の props にする。
// - 指標の定義（metricCatalog）を、Page の指標の定義（AnalyticsMetricSpec）にする
// - route の条件（AnalysisParams）と、Registry の useAnalysisQuery の条件を、相互に変換する
// - 取得の失敗を、領域の表示（再試行できるか）に分類する

import type { AnalysisQuery } from "@/patterns/analysis-query"
import { comparisonBasisLabels, type AnalysisPeriod, type ComparisonBasis, type Granularity } from "@/patterns/analysis-period"
import type { MetricFormat } from "@/patterns/metric-format"
import type { AnalyticsFilterField, AnalyticsMetricSpec, DrillRequest } from "@/pages/analytics/analytics-format"

import {
  classifyReferenceError,
  contractTerms,
  defaultMetricFilters,
  destination,
  metricCatalog,
  referencePlans,
  regionLabels,
  termLabels,
  UNASSIGNED_OWNER,
  type AnalysisParams,
  type MetricDimension,
  type MetricFilters,
  type MetricId,
  type ReferenceDestination,
  type ReferenceGranularity,
  type ReferenceRouteParams,
  type Region,
} from "../.."

export type Filters = MetricFilters
export type AnalyticsLocale = "ja" | "en"

const englishMetrics: Record<MetricId, { label: string; definition: string }> = {
  mrr: { label: "MRR", definition: "Total monthly value of contracts active on the selected date." },
  "active-contracts": { label: "Active contracts", definition: "Number of contracts active on the selected date." },
  "active-customers": { label: "Active customers", definition: "Customers with at least one active contract on the selected date." },
  revenue: { label: "Revenue", definition: "Sum of daily prorated MRR over the period (12 ÷ 365)." },
  "gross-profit": { label: "Gross profit", definition: "Revenue minus costs calculated using each plan's cost rate." },
  "gross-margin": { label: "Gross margin", definition: "Gross profit divided by revenue." },
  "new-contracts": { label: "New contracts", definition: "Contracts that started during the period." },
  "new-customers": { label: "New customers", definition: "Customers whose active contract count rose from zero during the period." },
  "churned-contracts": { label: "Churned contracts", definition: "Contracts whose cancellation took effect during the period." },
  "churned-customers": { label: "Churned customers", definition: "Customers whose active contract count fell to zero during the period." },
  "churned-mrr": { label: "Churned MRR", definition: "Monthly value of churned contracts just before cancellation." },
  "contract-churn-rate": { label: "Contract churn rate", definition: "Churned contracts divided by active contracts on the day before the period began." },
  "customer-churn-rate": { label: "Customer churn rate", definition: "Churned customers divided by active customers on the day before the period began." },
}
export const metricLabel = (id: MetricId, locale: AnalyticsLocale = "ja") => locale === "en" ? englishMetrics[id].label : metricCatalog[id].label
export const regionLabel = (id: Region, locale: AnalyticsLocale = "ja") => locale === "en" ? ({ "hokkaido-tohoku": "Hokkaido / Tohoku", kanto: "Kanto", chubu: "Chubu", kinki: "Kinki", "chugoku-shikoku": "Chugoku / Shikoku", "kyushu-okinawa": "Kyushu / Okinawa" } as const)[id] : regionLabels[id]
export const planLabel = (id: (typeof referencePlans)[number]["id"], locale: AnalyticsLocale = "ja") => locale === "en" ? ({ light: "Light", standard: "Standard", enterprise: "Enterprise" } as const)[id] : referencePlans.find((p) => p.id === id)?.name ?? id
export const granularityLabel = (g: Granularity, locale: AnalyticsLocale = "ja") => locale === "en" ? ({ hour: "Hourly", day: "Daily", week: "Weekly", month: "Monthly", quarter: "Quarterly", year: "Yearly" } as const)[g] : ({ hour: "時間別", day: "日別", week: "週別", month: "月別", quarter: "四半期別", year: "年別" } as const)[g]
export function bucketLabel(bucket: { from: Date; to: Date; label: string; fullLabel: string }, granularity: Granularity, locale: AnalyticsLocale = "ja") {
  if (locale === "ja") return { label: bucket.label, fullLabel: bucket.fullLabel }
  const date = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric" }).format(bucket.from)
  if (granularity === "day") return { label: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(bucket.from), fullLabel: date }
  if (granularity === "week") return { label: `Week of ${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(bucket.from)}`, fullLabel: `Week of ${date}` }
  if (granularity === "month") return { label: new Intl.DateTimeFormat("en-US", { month: "short" }).format(bucket.from), fullLabel: new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long" }).format(bucket.from) }
  if (granularity === "quarter") return { label: bucket.label, fullLabel: bucket.fullLabel.replace(/(\d{4})年度/, "FY$1").replace(/(\d{4})年/, "$1") }
  if (granularity === "year") return { label: bucket.label.replace(/(\d{4})年度/, "FY$1").replace(/(\d{4})年/, "$1"), fullLabel: bucket.fullLabel.replace(/(\d{4})年度/, "FY$1").replace(/(\d{4})年/, "$1") }
  return { label: date, fullLabel: date }
}

// ---------------------------------------------------------------- 指標
const formats: Record<"円" | "社" | "件" | "%", MetricFormat> = {
  円: { style: "currency", unit: "円" },
  社: { unit: "社" },
  件: { unit: "件" },
  "%": { style: "ratio", maximumFractionDigits: 1, minimumFractionDigits: 1 },
}

const bases: Partial<Record<MetricId, { label: string; format: MetricFormat }>> = {
  "customer-churn-rate": { label: "期間の初日の前日の契約企業数", format: formats["社"] },
  "contract-churn-rate": { label: "期間の初日の前日の契約数", format: formats["件"] },
}

export function metricSpec(id: MetricId, locale: AnalyticsLocale = "ja"): AnalyticsMetricSpec<MetricId> {
  const d = metricCatalog[id]
  const en = locale === "en"
  return {
    id,
    label: en ? englishMetrics[id].label : d.label,
    format: en ? d.unit === "円" ? { style: "currency", currency: "JPY", locale: "en-US" } : d.unit === "%" ? { ...formats["%"], locale: "en-US" } : { locale: "en-US" } : formats[d.unit],
    kind: d.kind,
    direction: d.direction === "higher-is-better" ? "increase" : "decrease",
    definition: en ? englishMetrics[id].definition : d.definition,
    detailUnit: en ? d.detail === "contract" ? "contract" : "customer" : d.detail === "contract" ? "契約" : "顧客",
    ...(bases[id] ? { baseLabel: en ? id === "customer-churn-rate" ? "Active customers before the period" : "Active contracts before the period" : bases[id]!.label, baseFormat: en ? { locale: "en-US" } : bases[id]!.format } : {}),
  }
}

/** Analysis Overview の主要な指標（解約と顧客の維持）。最初の指標が、分析の中心の指標 */
export const overviewMetricIds: MetricId[] = ["customer-churn-rate", "churned-customers", "churned-mrr", "mrr"]
/** Comparison Report の指標 */
export const comparisonMetricIds: MetricId[] = ["mrr", "active-customers", "revenue", "churned-customers", "customer-churn-rate"]

export const dimensionOptions: { value: MetricDimension; label: string }[] = [
  { value: "plan", label: "プラン" },
  { value: "region", label: "地域" },
  { value: "term", label: "契約期間" },
  { value: "owner", label: "担当者" },
]
export const dimensionsFor = (locale: AnalyticsLocale = "ja") => locale === "en" ? [
  { value: "plan" as const, label: "Plan" }, { value: "region" as const, label: "Region" },
  { value: "term" as const, label: "Contract term" }, { value: "owner" as const, label: "Owner" },
] : dimensionOptions

// ---------------------------------------------------------------- 絞り込みの項目
export type DimensionChoices = { regions: { value: string; label: string }[]; owners: { value: string; label: string }[] }

/**
 * 絞り込みの項目。地域と担当者の選択肢は、この組織の集計のデータに含まれる区分（analytics.breakdown の区分）にする。
 * 組織のデータが 1 つの地域だけの場合は、地域を選べなくし、理由を示す
 */
export function filterFields(choices: DimensionChoices, verifying: false | "pending" | "stale" = false, locale: AnalyticsLocale = "ja"): AnalyticsFilterField<keyof Filters & string>[] {
  // 認可を確認できていない間は、担当者の氏名（取得した選択肢）を示さない。適用中の条件の表示も、氏名と ID の代わりの文にする
  const en = locale === "en"
  const ownerHidden = verifying === "stale" ? en ? "access not verified" : "権限を確認できていません" : verifying ? en ? "verifying access" : "権限を確認しています" : null
  return [
    { key: "plans", label: en ? "Plan" : "プラン", options: referencePlans.map((p) => ({ value: p.id, label: en ? planLabel(p.id, locale) : p.name })), placement: "primary" },
    {
      key: "regions",
      label: en ? "Region" : "地域",
      options: en ? choices.regions.map((r) => ({ ...r, label: regionLabel(r.value as Region, locale) })) : choices.regions,
      placement: "primary",
      disabledReason: choices.regions.length <= 1 ? en ? `This workspace has data for ${choices.regions[0] ? regionLabel(choices.regions[0].value as Region, locale) : "one region"} only.` : `この組織のデータは${choices.regions[0]?.label ?? "1 つの地域"}だけです` : null,
    },
    { key: "terms", label: en ? "Contract term" : "契約期間", options: contractTerms.map((t) => ({ value: t, label: en ? ({ monthly: "Monthly", annual: "1 year", "multi-year": "3 years" } as const)[t] : termLabels[t] })), placement: "more" },
    { key: "ownerIds", label: en ? "Owner" : "担当者", options: ownerHidden ? choices.owners.map((o, i) => ({ value: o.value, label: en ? `Owner ${i + 1} (${ownerHidden})` : `担当者 ${i + 1}（${ownerHidden}）` })) : choices.owners.map((o) => ({ ...o, label: en && o.label === "未設定" ? "Unassigned" : o.label })), placement: "more", disabledReason: ownerHidden },
  ]
}

// ---------------------------------------------------------------- route の条件 ⇔ 分析の条件
const isGranularity = (g: Granularity): g is ReferenceGranularity => g !== "hour"

/**
 * route の条件から、useAnalysisQuery の最初の値と、外した値の知らせを作る。
 * period を優先し、なければ from と to（固定の期間）。担当者は、この組織の区分にない値を外す（黙って外さず、知らせる）
 */
export function initialQueryFrom(params: AnalysisParams, choices: DimensionChoices, locale: AnalyticsLocale = "ja"): { query: Partial<AnalysisQuery<Filters>>; notice: string | null } {
  const en = locale === "en"
  const period: AnalysisPeriod | undefined = params.period ? { kind: "relative", id: params.period } : params.from && params.to ? { kind: "absolute", from: params.from, to: params.to } : undefined
  const known = new Set(choices.owners.map((o) => o.value))
  const ownerIds = (params.ownerIds ?? []).filter((o) => known.has(o))
  const knownRegions = new Set(choices.regions.map((r) => r.value))
  // データが 1 つの地域だけの組織では、その地域の条件は「制限なし」と同じ（選べない項目に、解除できない条件を残さない）
  const regions = choices.regions.length <= 1 ? [] : (params.regions ?? []).filter((r) => knownRegions.has(r))
  const droppedData = [
    ...(params.ownerIds ?? []).filter((o) => !known.has(o)).map(() => en ? "owner" : "担当者"),
    ...(params.regions ?? []).filter((r) => !knownRegions.has(r)).map((r) => regionLabel(r, locale)),
  ]
  const droppedBasis = params.basis && !comparisonBasisFrom(params.basis) ? comparisonBasisLabels[params.basis] : null
  const notices = [
    droppedData.length ? en ? `Removed conditions not present in this organization (${[...new Set(droppedData)].join(", ")}).` : `この組織のデータにない条件（${[...new Set(droppedData)].join("、")}）を外しました。` : null,
    droppedBasis ? en ? "The selected comparison method is not available for this page's daily data; using the default method." : `比較の方式「${droppedBasis}」は、この画面のデータ（日付の単位）では使えないため、既定の方式で比べています。` : null,
  ].filter(Boolean)
  return {
    query: {
      ...(period ? { period } : {}),
      ...(params.comparison ? { comparison: params.comparison } : {}),
      ...(params.comparison === "custom" && params.compareFrom && params.compareTo ? { comparisonCustom: { from: params.compareFrom, to: params.compareTo } } : {}),
      ...(params.granularity ? { granularity: params.granularity, granularityMode: "manual" as const } : {}),
      filters: { regions: regions as Region[], plans: params.plans ?? [], terms: params.terms ?? [], ownerIds: ownerIds as Filters["ownerIds"] },
    },
    notice: notices.length ? notices.join(en ? " " : "") : null,
  }
}

/** 分析の条件を、route の条件にする（URL に同期する値）。既定の値と同じ項目も書く（共有した URL で同じ条件を再現する） */
export function paramsFromQuery(q: AnalysisQuery<Filters>, extra: Pick<AnalysisParams, "dimension" | "view" | "target" | "basis"> & { metric?: MetricId } = {}): AnalysisParams & { metric?: MetricId } {
  const defined = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined))
  return {
    ...(q.period.kind === "relative" ? { period: q.period.id } : { from: q.period.from, to: q.period.to }),
    comparison: q.comparison,
    ...(q.comparison === "custom" && q.comparisonCustom ? { compareFrom: q.comparisonCustom.from, compareTo: q.comparisonCustom.to } : {}),
    ...(q.granularityMode === "manual" && isGranularity(q.granularity) ? { granularity: q.granularity } : {}),
    ...(q.filters.regions.length ? { regions: q.filters.regions } : {}),
    ...(q.filters.plans.length ? { plans: q.filters.plans } : {}),
    ...(q.filters.terms.length ? { terms: q.filters.terms } : {}),
    ...(q.filters.ownerIds.length ? { ownerIds: q.filters.ownerIds } : {}),
    ...defined,
  }
}

/**
 * 別の分析の画面（Analysis Overview ⇔ Comparison Report）へ、同じ条件で移る移動先。
 * 相対期間は、period と、実際に集計した期間（from、to）の両方を渡す（受け取った画面は period を優先する）
 */
export function siblingDestination(route: "analytics.overview" | "analytics.comparison", q: AnalysisQuery<Filters>, range: { from: string; to: string } | null, extra: { metric?: MetricId; dimension?: MetricDimension; basis?: ComparisonBasis } = {}): ReferenceDestination {
  const p = paramsFromQuery(q, extra)
  return destination(route, { ...p, ...(range && q.period.kind === "relative" ? { from: range.from, to: range.to } : {}) })
}

/** 明細（Drill-down Detail）の移動先。実際に集計に使った期間と条件、選んだ区分を渡す */
export function drillDestination(request: DrillRequest<MetricId, Filters, MetricDimension>, source: NonNullable<ReferenceRouteParams["analytics.drill-down"]["source"]>): ReferenceDestination {
  const f = request.filters
  return destination("analytics.drill-down", {
    metric: request.metric,
    from: request.range.from,
    to: request.range.to,
    ...(f.regions.length ? { regions: f.regions } : {}),
    ...(f.plans.length ? { plans: f.plans } : {}),
    ...(f.terms.length ? { terms: f.terms } : {}),
    ...(f.ownerIds.length ? { ownerIds: f.ownerIds } : {}),
    ...(request.member ? { dimension: request.member.dimension, members: request.member.keys } : {}),
    source,
  })
}

/** 明細の条件（route）から、絞り込みの条件を作る */
export function filtersFromDrill(p: ReferenceRouteParams["analytics.drill-down"]): Filters {
  return { ...defaultMetricFilters, regions: p.regions ?? [], plans: p.plans ?? [], terms: p.terms ?? [], ownerIds: (p.ownerIds ?? []) as Filters["ownerIds"] }
}

/**
 * route の比較の方式のうち、この模擬のデータで成り立つもの。顧客と契約の記録は日付の単位のため、同じ経過時間（elapsed-time）と、
 * 営業日のカレンダーが必要な方式（business-days）、時点の方式（point-in-time。時点の指標にだけ使う）は受け付けない
 */
export const comparisonBasisFrom = (basis: ComparisonBasis | undefined): ComparisonBasis | undefined =>
  basis === "calendar" || basis === "elapsed-days" || basis === "weekday" ? basis : undefined

export { UNASSIGNED_OWNER }

// ---------------------------------------------------------------- 失敗の分類
/**
 * 取得の失敗を、領域の表示にする。権限の不足と不正な条件は、再試行で解決しないため、再試行を置かない。
 * 応答がない（通信の失敗、サービスの障害）は、再試行を置く
 */
export function failureOf(error: unknown, fallback: string, locale: AnalyticsLocale = "ja"): { title: string; description?: string; retry: boolean; kind: "error" | "restricted" } {
  const c = classifyReferenceError(error)
  const en = locale === "en"
  // 権限の不足と不正な条件は、取得の失敗ではない（再試行で解決しない。赤の表示にしない）
  if (c === "forbidden") return { title: en ? "You cannot view this content" : "この内容を表示する権限がありません", description: en ? "Ask an organization administrator for access if needed." : "必要な場合は、組織の管理者に閲覧の権限を依頼してください。", retry: false, kind: "restricted" }
  if (c === "invalid") return { title: en ? "Invalid analysis conditions" : "条件が正しくないため、集計できません", description: en ? "Check the selected conditions and try again." : error instanceof Error ? error.message : undefined, retry: false, kind: "restricted" }
  if (c === "unavailable") return { title: fallback, description: en ? "The analytics service is not responding. Please try again later." : "分析のサービスが応答していません。時間をおいて、もう一度お試しください。", retry: true, kind: "error" }
  return { title: fallback, description: en ? "Other sections remain available." : "ほかの領域は表示しています。", retry: true, kind: "error" }
}
