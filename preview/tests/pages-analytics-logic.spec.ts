import { expect, test } from "@playwright/test"

import { fromDateString } from "@/lib/date"
import { buildBuckets, comparisonRange, resolvePeriod } from "@/patterns/analysis-period"
import { toDateString } from "@/lib/date"
import type { AnalysisQuery } from "@/patterns/analysis-query"
import { comparisonFor } from "@/pages/analytics/analytics-format"

import { createReferenceBackend, parseDestination, serializeDestination, toPeriodContext, UNASSIGNED_OWNER, type MetricId } from "../src/reference"
import { drillDestination, filtersFromDrill, initialQueryFrom, metricSpec, paramsFromQuery, siblingDestination, type Filters } from "../src/reference/pages/analytics/analytics-data"
import { fetchGroupedBreakdown } from "../src/reference/pages/analytics/breakdown-groups"

// Analytics の Pages の、ブラウザを使わない検品（desktop の project だけで実行する）。
// - route の条件 ⇔ 分析の条件の変換、明細の移動先の往復
// - 内訳の「その他」：実際の区分の集合で、サーバーが集計し直した値（率を足し合わせない）
// - 集計の値と明細の整合（同じ期間と条件の明細の件数・金額が、指標の値と一致する）

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Node.js の単体の検品。desktop の project だけで実行する")
})

const sato = { userId: "usr_sato", workspaceId: "ws_hq" }
const range = { from: "2026-07-01", to: "2026-09-30" }
const all: Filters = { regions: [], plans: [], terms: [], ownerIds: [] }
const choices = {
  regions: [
    { value: "kanto", label: "関東" },
    { value: "kinki", label: "近畿" },
  ],
  owners: [
    { value: "usr_sato", label: "佐藤 花子" },
    { value: UNASSIGNED_OWNER, label: "未設定" },
  ],
}

test.describe("analytics route conditions", () => {
  test("restores the period, comparison and filters; drops values this workspace does not have and says so", () => {
    const r = initialQueryFrom({ period: "last-month", from: "2026-10-01", to: "2026-10-31", comparison: "custom", compareFrom: "2025-10-01", compareTo: "2025-10-31", granularity: "week", regions: ["kanto", "kyushu-okinawa"], ownerIds: ["usr_sato", "usr_ghost"] }, choices)
    // period を優先する（from と to は、移動の元で実際に使った期間）
    expect(r.query.period).toEqual({ kind: "relative", id: "last-month" })
    expect(r.query.comparisonCustom).toEqual({ from: "2025-10-01", to: "2025-10-31" })
    expect(r.query.granularityMode).toBe("manual")
    expect(r.query.filters).toEqual({ regions: ["kanto"], plans: [], terms: [], ownerIds: ["usr_sato"] })
    expect(r.notice).toBe("この組織のデータにない条件（担当者、九州・沖縄）を外しました。")
    // 固定の期間
    expect(initialQueryFrom({ from: "2026-01-01", to: "2026-03-31" }, choices).query.period).toEqual({ kind: "absolute", from: "2026-01-01", to: "2026-03-31" })
  })

  test("writes the applied query back to the URL conditions without mixing period, granularity, comparison, dimension, metric and view", () => {
    const q: AnalysisQuery<Filters> = { period: { kind: "relative", id: "last-quarter" }, granularity: "month", granularityMode: "manual", comparison: "previous-year", comparisonCustom: null, filters: { ...all, plans: ["standard"] } }
    expect(paramsFromQuery(q, { metric: "mrr", dimension: "region", view: "table" })).toEqual({ period: "last-quarter", comparison: "previous-year", granularity: "month", plans: ["standard"], metric: "mrr", dimension: "region", view: "table" })
    // 自動の集計単位は書かない（期間に合わせて決める）
    expect(paramsFromQuery({ ...q, granularityMode: "auto" })).not.toHaveProperty("granularity")
    // ほかの分析の画面へは、相対期間と実際の期間の両方を渡す
    const d = siblingDestination("analytics.comparison", q, { from: "2026-07-01", to: "2026-09-30" })
    expect(d.params).toMatchObject({ period: "last-quarter", from: "2026-07-01", to: "2026-09-30" })
  })

  test("the drill-down destination carries the actual period, filters and the member set, and survives the URL", () => {
    const d = drillDestination({ metric: "churned-customers", range, filters: { ...all, terms: ["annual"] }, member: { dimension: "owner", keys: ["usr_sato", UNASSIGNED_OWNER] } }, "analytics.overview")
    const back = parseDestination(serializeDestination(d))
    expect(back).toEqual(d)
    expect(back?.route).toBe("analytics.drill-down")
    if (back?.route !== "analytics.drill-down") return
    expect(filtersFromDrill(back.params)).toEqual({ ...all, terms: ["annual"] })
    expect(back.params.members).toEqual(["usr_sato", UNASSIGNED_OWNER])
  })

  test("point-in-time metrics compare the same point in time; the others use the query's comparison", () => {
    const context = toPeriodContext({ today: "2026-11-25", timeZone: "Asia/Tokyo", weekStartsOn: 1, fiscalYearStartMonth: 4, asOf: Date.UTC(2026, 10, 25, 1) })
    const period = resolvePeriod({ kind: "relative", id: "last-month" }, context)
    if (period.status !== "ready") throw new Error("period")
    const comparison = comparisonRange({ period, mode: "previous-month", context })
    const analysis = { period, comparison, query: { comparison: "previous-month" as const, comparisonCustom: null } }
    const point = comparisonFor("point", analysis as never, context)
    expect(point.status === "ready" && point.basis).toBe("point-in-time")
    expect(point.status === "ready" && [point.range.from, point.range.to].map((d) => d.toDateString())).toEqual([fromDateString("2026-09-30")!.toDateString(), fromDateString("2026-09-30")!.toDateString()])
    expect(comparisonFor("ratio", analysis as never, context)).toBe(comparison)
  })
})

test.describe("analytics data consistency", () => {
  test("the breakdown's 'other' group is recomputed from its actual members, not summed rates", async () => {
    const backend = createReferenceBackend({ signedInAs: "usr_sato" })
    const signal = new AbortController().signal
    const metric: MetricId = "customer-churn-rate"
    const { groups } = await fetchGroupedBreakdown(backend, sato, { metric, dimension: "owner", range, baselineRange: null, filters: all, limit: 2 }, signal)
    const other = groups.find((g) => g.other)!
    expect(other.members.length).toBeGreaterThan(1)
    const union = await backend.api.analytics.values(sato, { metrics: [metric], range, filters: { ...all, ownerIds: other.members as Filters["ownerIds"] } })
    expect(other.value).toBe(union.values[metric])
    // 分母も、区分の集合で集計し直す
    const before = await backend.api.analytics.values(sato, { metrics: ["active-customers"], range: { from: "2026-06-30", to: "2026-06-30" }, filters: { ...all, ownerIds: other.members as Filters["ownerIds"] } })
    expect(other.base).toBe(before.values["active-customers"])
    // 上位の区分は、サーバーの内訳の値そのもの
    const raw = await backend.api.analytics.breakdown(sato, { metric, dimension: "owner", range })
    for (const g of groups.filter((x) => !x.other)) expect(g.value).toBe(raw.rows.find((r) => r.key === g.key)!.value)
  })

  test("details count and amounts match the metric value for the same period and filters", async () => {
    const backend = createReferenceBackend({ signedInAs: "usr_sato" })
    for (const metric of ["churned-customers", "churned-mrr", "mrr", "customer-churn-rate"] as MetricId[]) {
      const values = await backend.api.analytics.values(sato, { metrics: [metric, "churned-customers"], range, filters: all })
      const details = await backend.api.analytics.details(sato, { metric, range, filters: all, page: { index: 0, size: 200 } })
      // すべてのページの行（1 ページは最大 200 件）
      const rows = [...details.rows]
      for (let i = 1; i * 200 < details.total; i++) rows.push(...(await backend.api.analytics.details(sato, { metric, range, filters: all, page: { index: i, size: 200 } })).rows)
      expect(rows).toHaveLength(details.total)
      // 所有者は、閲覧を限った顧客も閲覧できる（hiddenCount は 0）
      expect(details.hiddenCount).toBe(0)
      if (metricSpec(metric).format.style === "ratio") {
        // 率の明細は、分子（解約した企業）の明細
        expect(details.total).toBe(values.values["churned-customers"])
        expect(details.value).toBe(values.values[metric])
      } else if (metric === "churned-customers") expect(details.total).toBe(values.values[metric])
      else expect(rows.reduce((s, r) => s + (r.amount ?? 0), 0)).toBeCloseTo(values.values[metric]!, 6)
    }
  })

  test("a member set outside the filters is a conflict, not all rows", async () => {
    const backend = createReferenceBackend({ signedInAs: "usr_sato" })
    const res = await backend.api.analytics.details(sato, { metric: "churned-customers", range, filters: { ...all, plans: ["light"] }, member: { dimension: "plan", keys: ["standard"] } })
    expect(res.conflict).toBe(true)
    expect(res.rows).toEqual([])
    expect(res.value).toBeNull()
  })

  test("buckets follow the workspace's week start and fiscal year; partial buckets at the edges add up to the period total (half-open contract days)", async () => {
    const backend = createReferenceBackend({ signedInAs: "usr_sato" })
    const ctx = await backend.api.analytics.context(sato)
    const context = toPeriodContext(ctx)
    // 前四半期（会計年度は 4 月始まり）：2026/07/01〜2026/09/30
    const period = resolvePeriod({ kind: "relative", id: "last-quarter" }, context)
    if (period.status !== "ready") throw new Error("period")
    expect([toDateString(period.range.from), toDateString(period.range.to)]).toEqual(["2026-07-01", "2026-09-30"])
    const weeks = buildBuckets(period.range, "week", context)
    // 週は月曜始まり。最初の週は期間の境界で切られる（期間の一部）
    expect(weeks[0].unitStart.getDay()).toBe(1)
    expect(toDateString(weeks[0].from)).toBe("2026-07-01")
    expect(weeks[0].partial).toBe(true)
    expect(weeks.every((w, i) => i === 0 || toDateString(w.from) > toDateString(weeks[i - 1].to))).toBe(true)
    const series = await backend.api.analytics.series(sato, { metric: "churned-customers", buckets: weeks.map((b) => ({ key: b.key, from: toDateString(b.from), to: toDateString(b.to) })) })
    const total = await backend.api.analytics.values(sato, { metrics: ["churned-customers", "churned-contracts"], range })
    expect(series.points.reduce((s, p) => s + (p.value ?? 0), 0)).toBe(total.values["churned-customers"])
    // 会計年度（4 月始まり）：今年度は 2026/04/01 から。四半期別の最初の区間は 4〜6 月（暦の四半期の 1〜3 月ではない）
    const fy = resolvePeriod({ kind: "relative", id: "this-fiscal-year" }, context)
    if (fy.status !== "ready") throw new Error("fiscal year")
    expect(toDateString(fy.range.from)).toBe("2026-04-01")
    const quarters = buildBuckets(fy.range, "quarter", context)
    expect(quarters.map((q) => [toDateString(q.from), toDateString(q.to)]).slice(0, 2)).toEqual([
      ["2026-04-01", "2026-06-30"],
      ["2026-07-01", "2026-09-30"],
    ])
    // 時間別の区間は提供していない（同じ日を 2 つの区間に含む要求は 422）
    await expect(backend.api.analytics.series(sato, { metric: "churned-customers", buckets: [{ key: "a", from: "2026-07-01", to: "2026-07-01" }, { key: "b", from: "2026-07-01", to: "2026-07-01" }] })).rejects.toMatchObject({ code: "invalid" })
  })
})
