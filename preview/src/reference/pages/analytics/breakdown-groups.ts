import { scopeFilters } from "@/patterns/analysis-query"
import { groupOther } from "@/patterns/drill-down"
import type { BreakdownGroup } from "@/pages/analytics/analytics-format"

import { addDays, type AnalysisMeta, type DayRangeInput, type MetricDimension, type MetricId, type ReferenceBackend, type RequestScope } from "../.."
import { planLabel, regionLabel, type AnalyticsLocale, type Filters } from "./analytics-data"

// 内訳を、上位の区分と「その他」にまとめる（プレビュー専用）。
// - Registry の groupOther で、値の大きい順に limit 件（既定 3 件）を残し、残りを「その他」にする。値が欠損した区分は、
//   「その他」がある場合はその集合に含め、ない場合は区分のまま示す
// - 「その他」の値は、含まれる区分の集合の条件で、模擬のサーバーが集計し直す（率と、重なりのある数を足し合わせない）
// - 比較期間の値も、同じ区分の集合で集計する

/** 率の分母の指標（期間の初日の前日の件数） */
const baseMetricOf: Partial<Record<MetricId, MetricId>> = { "customer-churn-rate": "active-customers", "contract-churn-rate": "active-contracts" }

export const filterKeyOf: Record<MetricDimension, keyof Filters> = { plan: "plans", region: "regions", term: "terms", owner: "ownerIds" }

export async function fetchGroupedBreakdown(
  backend: ReferenceBackend,
  scope: RequestScope,
  input: { metric: MetricId; dimension: MetricDimension; range: DayRangeInput; baselineRange: DayRangeInput | null; filters: Filters; limit?: number; locale?: AnalyticsLocale },
  signal: AbortSignal
): Promise<{ groups: BreakdownGroup[]; meta: AnalysisMeta }> {
  const { metric, dimension, range, baselineRange, filters } = input
  const en = input.locale === "en"
  const displayLabel = (key: string, label: string) => !en ? label : dimension === "plan" ? planLabel(key as Parameters<typeof planLabel>[0], "en") : dimension === "region" ? regionLabel(key as Parameters<typeof regionLabel>[0], "en") : dimension === "term" ? ({ monthly: "Monthly", annual: "1 year", "multi-year": "3 years" } as Record<string, string>)[key] ?? label : key === "unassigned" ? "Unassigned" : label
  const [current, baseline] = await Promise.all([
    backend.api.analytics.breakdown(scope, { metric, dimension, range, filters }, { signal }),
    baselineRange ? backend.api.analytics.breakdown(scope, { metric, dimension, range: baselineRange, filters }, { signal }) : null,
  ])
  const baselineOf = new Map(baseline?.rows.map((x) => [x.key, x.value]) ?? [])
  const rowOf = new Map(current.rows.map((x) => [x.key, x]))
  const { groups, skipped } = groupOther(current.rows, { limit: input.limit ?? 3, key: (x) => x.key, label: (x) => x.label, value: (x) => x.value, aggregate: () => null })
  // 値が欠損した区分：「その他」がある場合は、その集合に含める（明細へ進めるように）。ない場合は、区分のまま「データなし」と示す
  // （欠損した区分だけで「その他」を作らない。Registry の includeSkippedInOther は、この場合も「その他」を作るため使わない）
  const hasOther = groups.some((g) => g.kind === "other")
  const skippedKeys = skipped.map((x) => x.key)
  const out: BreakdownGroup[] = []
  for (const g of groups) {
    if (g.kind === "item") {
      out.push({ key: g.key, label: displayLabel(g.key, g.label), value: g.value, members: [g.key], other: false, base: rowOf.get(g.key)?.base ?? null, ...(baseline ? { baseline: baselineOf.get(g.key) ?? null } : {}) })
      continue
    }
    const members = [...g.members, ...skippedKeys]
    const f = scopeFilters(filters, { [filterKeyOf[dimension]]: members } as Partial<Filters>)
    let value: number | null = null
    let base: number | null = null
    let baselineValue: number | null = null
    if (f.status === "ready") {
      const baseMetric = baseMetricOf[metric]
      const before = addDays(range.from, -1)
      const [v, b, d] = await Promise.all([
        backend.api.analytics.values(scope, { metrics: [metric], range, filters: f.filters }, { signal }),
        baselineRange ? backend.api.analytics.values(scope, { metrics: [metric], range: baselineRange, filters: f.filters }, { signal }) : null,
        // 率の分母も、区分の集合で集計し直す（1 つの顧客が複数のプランの契約を持つため、区分の分母を足し合わせない）
        baseMetric ? backend.api.analytics.values(scope, { metrics: [baseMetric], range: { from: before, to: before }, filters: f.filters }, { signal }) : null,
      ])
      value = v.values[metric] ?? null
      baselineValue = b ? (b.values[metric] ?? null) : null
      base = d && baseMetric ? (d.values[baseMetric] ?? null) : null
    }
    out.push({ key: g.key, label: en ? "Other" : g.label, value, members, other: true, base, ...(baseline ? { baseline: baselineValue } : {}) })
  }
  if (!hasOther) for (const x of skipped) out.push({ key: x.key, label: displayLabel(x.key, x.label), value: null, members: [x.key], other: false, base: x.base, ...(baseline ? { baseline: baselineOf.get(x.key) ?? null } : {}) })
  return { groups: out, meta: current.meta }
}
