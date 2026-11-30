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

export function metricSpec(id: MetricId): AnalyticsMetricSpec<MetricId> {
  const d = metricCatalog[id]
  return {
    id,
    label: d.label,
    format: formats[d.unit],
    kind: d.kind,
    direction: d.direction === "higher-is-better" ? "increase" : "decrease",
    definition: d.definition,
    detailUnit: d.detail === "contract" ? "契約" : "顧客",
    ...(bases[id] ? { baseLabel: bases[id]!.label, baseFormat: bases[id]!.format } : {}),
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

// ---------------------------------------------------------------- 絞り込みの項目
export type DimensionChoices = { regions: { value: string; label: string }[]; owners: { value: string; label: string }[] }

/**
 * 絞り込みの項目。地域と担当者の選択肢は、この組織の集計のデータに含まれる区分（analytics.breakdown の区分）にする。
 * 組織のデータが 1 つの地域だけの場合は、地域を選べなくし、理由を示す
 */
export function filterFields(choices: DimensionChoices, verifying: false | "pending" | "stale" = false): AnalyticsFilterField<keyof Filters & string>[] {
  // 認可を確認できていない間は、担当者の氏名（取得した選択肢）を示さない。適用中の条件の表示も、氏名と ID の代わりの文にする
  const ownerHidden = verifying === "stale" ? "権限を確認できていません" : verifying ? "権限を確認しています" : null
  return [
    { key: "plans", label: "プラン", options: referencePlans.map((p) => ({ value: p.id, label: p.name })), placement: "primary" },
    {
      key: "regions",
      label: "地域",
      options: choices.regions,
      placement: "primary",
      disabledReason: choices.regions.length <= 1 ? `この組織のデータは${choices.regions[0]?.label ?? "1 つの地域"}だけです` : null,
    },
    { key: "terms", label: "契約期間", options: contractTerms.map((t) => ({ value: t, label: termLabels[t] })), placement: "more" },
    { key: "ownerIds", label: "担当者", options: ownerHidden ? choices.owners.map((o, i) => ({ value: o.value, label: `担当者 ${i + 1}（${ownerHidden}）` })) : choices.owners, placement: "more", disabledReason: ownerHidden },
  ]
}

// ---------------------------------------------------------------- route の条件 ⇔ 分析の条件
const isGranularity = (g: Granularity): g is ReferenceGranularity => g !== "hour"

/**
 * route の条件から、useAnalysisQuery の最初の値と、外した値の知らせを作る。
 * period を優先し、なければ from と to（固定の期間）。担当者は、この組織の区分にない値を外す（黙って外さず、知らせる）
 */
export function initialQueryFrom(params: AnalysisParams, choices: DimensionChoices): { query: Partial<AnalysisQuery<Filters>>; notice: string | null } {
  const period: AnalysisPeriod | undefined = params.period ? { kind: "relative", id: params.period } : params.from && params.to ? { kind: "absolute", from: params.from, to: params.to } : undefined
  const known = new Set(choices.owners.map((o) => o.value))
  const ownerIds = (params.ownerIds ?? []).filter((o) => known.has(o))
  const knownRegions = new Set(choices.regions.map((r) => r.value))
  // データが 1 つの地域だけの組織では、その地域の条件は「制限なし」と同じ（選べない項目に、解除できない条件を残さない）
  const regions = choices.regions.length <= 1 ? [] : (params.regions ?? []).filter((r) => knownRegions.has(r))
  const droppedData = [
    ...(params.ownerIds ?? []).filter((o) => !known.has(o)).map(() => "担当者"),
    ...(params.regions ?? []).filter((r) => !knownRegions.has(r)).map((r) => regionLabels[r]),
  ]
  const droppedBasis = params.basis && !comparisonBasisFrom(params.basis) ? comparisonBasisLabels[params.basis] : null
  const notices = [
    droppedData.length ? `この組織のデータにない条件（${[...new Set(droppedData)].join("、")}）を外しました。` : null,
    droppedBasis ? `比較の方式「${droppedBasis}」は、この画面のデータ（日付の単位）では使えないため、既定の方式で比べています。` : null,
  ].filter(Boolean)
  return {
    query: {
      ...(period ? { period } : {}),
      ...(params.comparison ? { comparison: params.comparison } : {}),
      ...(params.comparison === "custom" && params.compareFrom && params.compareTo ? { comparisonCustom: { from: params.compareFrom, to: params.compareTo } } : {}),
      ...(params.granularity ? { granularity: params.granularity, granularityMode: "manual" as const } : {}),
      filters: { regions: regions as Region[], plans: params.plans ?? [], terms: params.terms ?? [], ownerIds: ownerIds as Filters["ownerIds"] },
    },
    notice: notices.length ? notices.join("") : null,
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
export function failureOf(error: unknown, fallback: string): { title: string; description?: string; retry: boolean; kind: "error" | "restricted" } {
  const c = classifyReferenceError(error)
  // 権限の不足と不正な条件は、取得の失敗ではない（再試行で解決しない。赤の表示にしない）
  if (c === "forbidden") return { title: "この内容を表示する権限がありません", description: "必要な場合は、組織の管理者に閲覧の権限を依頼してください。", retry: false, kind: "restricted" }
  if (c === "invalid") return { title: "条件が正しくないため、集計できません", description: error instanceof Error ? error.message : undefined, retry: false, kind: "restricted" }
  if (c === "unavailable") return { title: fallback, description: "分析のサービスが応答していません。時間をおいて、もう一度お試しください。", retry: true, kind: "error" }
  return { title: fallback, description: "ほかの領域は表示しています。", retry: true, kind: "error" }
}
