// Pages の共通の基盤：分析の模擬のサービス（プレビュー専用。Registry には含めない）。
// KPI、系列、内訳、MRR の増減、明細、目標を、同じ顧客と契約の記録から計算する（計算の規則は metrics.ts）。
// Dashboard と Analytics の画面は、固定の数値を持たず、このサービスの応答だけを表示する。
//
// すべての応答に meta を付ける：集計に使ったタイムゾーン、週の始まり、会計年度の開始月、今日、集計済みの時刻（asOf）、
// 取得した時刻（fetchedAt）、実際に使った期間と条件、業務データの版、認可の版。
// 画面は、表示している値がどの条件と時点のものかを、meta から示す（要求した条件ではなく、実際に使った条件）。
//
// 期間は "YYYY-MM-DD" の文字列で受け渡す（両端を含む）。期間と比較期間の解決は、画面が Registry の analysis-period.ts で行う。
// データの範囲（dataStart〜今日）の外を含む期間の値と、算出できない値は null である（0 にしない）。

import { matchesSearch } from "@/lib/search"

import { Reject, type Authorized, type Core, type RequestOptions, type RequestScope } from "../core"
import { isDateString } from "../dates"
import { planName } from "../fixture"
import {
  countJobsByState,
  defaultMetricFilters,
  dimensionMembers,
  metricBase,
  metricCatalog,
  metricDetails,
  metricIds,
  metricValue,
  mrrBridge,
  processedApplicationsByDay,
  summarizeOperations,
  type DayRangeInput,
  type MetricDetailRow,
  type MetricDimension,
  type MetricFilters,
  type MetricId,
  type MrrBridge,
  type OperationsSummary,
  UNASSIGNED_OWNER,
} from "../metrics"
import { contractTerms, regionLabels, regions, termLabels, type ContractTerm, type PlanId, type Region, type TargetMetric, type WeekStartsOn, type WorkspaceId } from "../model"
import type { JobState } from "@/patterns/system-status"
import type { DateString } from "@/lib/date"

export type AnalysisMeta = {
  workspaceId: WorkspaceId
  timeZone: string
  weekStartsOn: WeekStartsOn
  fiscalYearStartMonth: number
  /** 集計の対象の最初の日と、今日（組織のタイムゾーン） */
  dataStart: DateString
  today: DateString
  /** 集計済みの時刻。この時刻までの記録を集計に含めた */
  asOf: number
  /** 応答を作った時刻（模擬の時計） */
  fetchedAt: number
  /** 実際に集計に使った期間と条件 */
  range: DayRangeInput | null
  filters: MetricFilters
  dataVersion: number
  authzRevision: number
}

export type MetricValues = { values: Partial<Record<MetricId, number | null>>; meta: AnalysisMeta }
export type MetricSeries = { metric: MetricId; points: { key: string; from: DateString; to: DateString; value: number | null }[]; meta: AnalysisMeta }
export type MetricBreakdown = {
  metric: MetricId
  dimension: MetricDimension
  rows: { key: string; label: string; value: number | null; base: number | null }[]
  /** 同じ条件の全体の値。率と、重なりのある数は、内訳の合計と一致しない（additive が false の指標） */
  total: number | null
  meta: AnalysisMeta
}

export type MetricDetailQuery = {
  metric: MetricId
  range: DayRangeInput
  filters?: MetricFilters
  /**
   * 選んだ内訳の区分（Drill-down で選んだ分類。「その他」は、実際の区分の集合を渡す）。filters との積集合を、明細の条件にする。
   * 積集合が空の場合は、条件を外さずに、対象なし（conflict）として応答する
   */
  member?: { dimension: MetricDimension; keys: string[] }
  search?: string
  sort?: { key: "customerName" | "amount" | "date"; desc: boolean } | null
  page?: { index: number; size: number }
}

export type MetricDetailPage = {
  rows: (Omit<MetricDetailRow, "restricted"> & { ownerName: string | null })[]
  /** 閲覧できる明細の件数（検索の後） */
  total: number
  pageIndex: number
  /**
   * 閲覧の権限がないために含めなかった明細の件数。方針（hiddenCountPolicy）が hide の場合は null
   * （閲覧できない明細の有無にかかわらず null にし、応答の形から存在がわからないようにする）
   */
  hiddenCount: number | null
  /** 同じ期間と条件の指標の値と、率の分母。明細の件数と、指標の母集団の違いを示すために使う */
  value: number | null
  base: number | null
  /** 全体の条件と、選んだ区分が重ならない（対象がない）。rows は空で、value は null。全件の明細にはしない */
  conflict: boolean
  /** 実際に使った期間と条件（meta.filters は、区分との積集合） */
  meta: AnalysisMeta
}

export type AnalysisContext = Pick<AnalysisMeta, "workspaceId" | "timeZone" | "weekStartsOn" | "fiscalYearStartMonth" | "dataStart" | "today" | "asOf" | "dataVersion" | "authzRevision">

export type OperationsOverview = {
  summary: OperationsSummary
  /** 直近 7 日の、日ごとの件数（古い順） */
  byDay: { day: DateString; processed: number; received: number }[]
  /** 1 日に処理する件数の目標。設定していない組織は null（0 として扱わない） */
  dailyTarget: number | null
  /** ジョブの状態ごとの件数（システムの処理。業務の実績ではない） */
  jobs: Record<JobState, number>
  meta: AnalysisMeta
}

export function createAnalyticsService(core: Core) {
  const data = () => core.state.data

  function metaOf(auth: Authorized, range: DayRangeInput | null, filters: MetricFilters): AnalysisMeta {
    const w = auth.workspace
    return {
      workspaceId: w.id,
      timeZone: w.timeZone,
      weekStartsOn: w.weekStartsOn,
      fiscalYearStartMonth: w.fiscalYearStartMonth,
      dataStart: data().dataStart,
      today: core.todayIn(w.id),
      asOf: core.now(),
      fetchedAt: core.now(),
      range: range ? { ...range } : null,
      filters: structuredClone(filters),
      dataVersion: data().dataVersions[w.id],
      authzRevision: data().authzRevisions[w.id],
    }
  }

  /** 担当者の内訳の区分。担当者が未設定の顧客がある場合は、「未設定」の区分を最後に加える（内訳の合計が全体と一致するように） */
  const ownersOf = (auth: Authorized): MetricFilters["ownerIds"] => {
    const customers = data().customers.filter((c) => c.workspaceId === auth.workspace.id)
    const ids: MetricFilters["ownerIds"] = [...new Set(customers.filter((c) => c.ownerId !== null).map((c) => c.ownerId!))].sort()
    return customers.some((c) => c.ownerId === null) ? [...ids, UNASSIGNED_OWNER] : ids
  }

  /** 条件の検証。未知の値を、黙って「すべて」や「対象なし」に変えない */
  function checkFilters(auth: Authorized, filters: MetricFilters | undefined): MetricFilters {
    const f = filters ?? defaultMetricFilters
    const bad =
      !Array.isArray(f.regions) ||
      !Array.isArray(f.plans) ||
      !Array.isArray(f.terms) ||
      !Array.isArray(f.ownerIds) ||
      f.regions.some((r) => !regions.includes(r)) ||
      f.plans.some((p) => !data().plans.some((x) => x.id === p)) ||
      f.terms.some((t) => !contractTerms.includes(t)) ||
      f.ownerIds.some((o) => o !== UNASSIGNED_OWNER && !core.memberOf(o, auth.workspace.id))
    if (bad) throw new Reject("invalid", "分析の条件が正しくありません。", { code: "invalid-filters" })
    return f
  }

  function checkRange(range: DayRangeInput) {
    if (!range || !isDateString(range.from) || !isDateString(range.to) || range.to < range.from) throw new Reject("invalid", "期間が正しくありません。", { code: "invalid-range" })
    return range
  }

  const checkMetric = (metric: MetricId) => {
    if (!metricIds.includes(metric)) throw new Reject("invalid", "指標が正しくありません。", { code: "invalid-metric" })
    return metric
  }

  const memberLabel = (dimension: MetricDimension, key: string) =>
    dimension === "plan" ? planName(key as PlanId) : dimension === "region" ? regionLabels[key as Region] : dimension === "term" ? termLabels[key as ContractTerm] : key === UNASSIGNED_OWNER ? "未設定" : (core.userOf(key)?.name ?? key)

  const guard = { permissions: ["analytics.view"] as const, feature: "analytics" as const }

  /** 条件に、内訳の区分を加える（積集合）。重ならない場合は null。区分の値は、条件と同じ規則で検証する */
  function narrow(auth: Authorized, filters: MetricFilters, member: { dimension: MetricDimension; keys: string[] }): MetricFilters | null {
    const field = ({ plan: "plans", region: "regions", term: "terms", owner: "ownerIds" } as const)[member.dimension]
    if (!field || !Array.isArray(member.keys) || member.keys.length === 0) throw new Reject("invalid", "内訳の区分が正しくありません。", { code: "invalid-member" })
    const current = filters[field] as string[]
    const keys = current.length ? member.keys.filter((k) => current.includes(k)) : [...member.keys]
    if (keys.length === 0) return null
    return checkFilters(auth, { ...filters, [field]: keys } as MetricFilters)
  }

  return {
    /** 集計の文脈（今日、タイムゾーン、週の始まり、会計年度、集計済みの時刻）。PeriodContext を作るために使う */
    context(scope: RequestScope, options?: RequestOptions): Promise<AnalysisContext> {
      return core.query({ kind: "analytics.context", component: "analytics", key: "context", signal: options?.signal }, scope, guard, (auth) => {
        const { range: _range, filters: _filters, fetchedAt: _fetchedAt, ...context } = metaOf(auth, null, defaultMetricFilters)
        return context
      })
    },

    /** 指標の値。時点の指標は期間の最終日の値、累積の指標と率は期間の値 */
    values(scope: RequestScope, input: { metrics: MetricId[]; range: DayRangeInput; filters?: MetricFilters }, options?: RequestOptions): Promise<MetricValues> {
      return core.query({ kind: "analytics.values", component: "analytics", key: JSON.stringify(input), payload: input, signal: options?.signal }, scope, guard, (auth) => {
        const filters = checkFilters(auth, input.filters)
        const range = checkRange(input.range)
        const series = core.metricsFor(auth.workspace.id).series(filters)
        const values: Partial<Record<MetricId, number | null>> = {}
        for (const m of input.metrics) values[checkMetric(m)] = metricValue(series, m, range)
        return { values, meta: metaOf(auth, range, filters) }
      })
    },

    /**
     * 区間ごとの値。区間（開始日、終了日。両端を含む "YYYY-MM-DD"）は、画面が Registry の buildBuckets で作り、
     * Bucket の from と to（Date）を toDateString（registry/lib/date.ts）で文字列にして渡す。
     * 区間は、日付の順で、重ならないこと。集計の単位は、日、週、月、四半期、年（referenceGranularities）。
     * 時間別の区間（同じ日の区間が複数ある）は提供していない。422（invalid-buckets）で拒否する（1 日の値を、時間ごとの値として返さない）
     */
    series(scope: RequestScope, input: { metric: MetricId; buckets: { key: string; from: DateString; to: DateString }[]; filters?: MetricFilters }, options?: RequestOptions): Promise<MetricSeries> {
      return core.query({ kind: "analytics.series", component: "analytics", key: JSON.stringify(input), payload: input, signal: options?.signal }, scope, guard, (auth) => {
        const filters = checkFilters(auth, input.filters)
        const metric = checkMetric(input.metric)
        if (!Array.isArray(input.buckets) || input.buckets.length > 800) throw new Reject("invalid", "区間の指定が正しくありません。", { code: "invalid-buckets" })
        input.buckets.forEach(checkRange)
        // 前の区間の終了日より後に始まること（同じ日を 2 つの区間に含めない。時間別の区間は、この検証で拒否される）
        if (input.buckets.some((b, i) => i > 0 && b.from <= input.buckets[i - 1].to)) {
          throw new Reject("invalid", "区間が重なっています。時間別の集計は利用できません。", { code: "invalid-buckets" })
        }
        const series = core.metricsFor(auth.workspace.id).series(filters)
        const points = input.buckets.map((b) => {
          return { key: b.key, from: b.from, to: b.to, value: metricValue(series, metric, b) }
        })
        const range = points.length ? { from: points[0].from, to: points[points.length - 1].to } : null
        return { metric, points, meta: metaOf(auth, range, filters) }
      })
    },

    /** 内訳。区分ごとに、その区分だけに絞った条件で指標を計算する（率を足し合わせない） */
    breakdown(scope: RequestScope, input: { metric: MetricId; dimension: MetricDimension; range: DayRangeInput; filters?: MetricFilters }, options?: RequestOptions): Promise<MetricBreakdown> {
      return core.query({ kind: "analytics.breakdown", component: "analytics", key: JSON.stringify(input), payload: input, signal: options?.signal }, scope, guard, (auth) => {
        const filters = checkFilters(auth, input.filters)
        const range = checkRange(input.range)
        const metric = checkMetric(input.metric)
        const { series } = core.metricsFor(auth.workspace.id)
        const members = dimensionMembers(input.dimension, filters, { plans: data().plans.map((p) => p.id), regions, terms: contractTerms, ownerIds: ownersOf(auth) })
        const rows = members
          .map((m) => {
            const s = series(m.filters)
            return { key: m.key, label: memberLabel(input.dimension, m.key), value: metricValue(s, metric, range), base: metricBase(s, metric, range) }
          })
          // この組織に記録のない区分（九州支店の、九州・沖縄のほかの地域など）は含めない
          .filter((r) => input.dimension !== "region" || data().customers.some((c) => c.workspaceId === auth.workspace.id && c.region === r.key))
        return { metric, dimension: input.dimension, rows, total: metricValue(series(filters), metric, range), meta: metaOf(auth, range, filters) }
      })
    },

    /** MRR の増減の内訳。start + added + expansion − contraction − churn = end */
    bridge(scope: RequestScope, input: { range: DayRangeInput; filters?: MetricFilters }, options?: RequestOptions): Promise<{ bridge: MrrBridge; meta: AnalysisMeta }> {
      return core.query({ kind: "analytics.bridge", component: "analytics", key: JSON.stringify(input), payload: input, signal: options?.signal }, scope, guard, (auth) => {
        const filters = checkFilters(auth, input.filters)
        const range = checkRange(input.range)
        return { bridge: mrrBridge(core.metricsFor(auth.workspace.id).input, range, filters), meta: metaOf(auth, range, filters) }
      })
    },

    /**
     * 指標の明細（Drill-down）。集計に使った期間と条件を、そのまま渡す。閲覧を限った顧客の行は、
     * customers.view-restricted の権限がなければ含めない（サーバーで除く。画面で隠さない）。集計値には含まれる。
     */
    details(scope: RequestScope, input: MetricDetailQuery, options?: RequestOptions): Promise<MetricDetailPage> {
      return core.query({ kind: "analytics.details", component: "analytics", key: JSON.stringify(input), payload: input, signal: options?.signal }, scope, { ...guard, permissions: ["analytics.view", "customers.view"] }, (auth) => {
        const base = checkFilters(auth, input.filters)
        const range = checkRange(input.range)
        const metric = checkMetric(input.metric)
        // 選んだ区分と、全体の条件の積集合。重ならない場合は、条件を外さずに、対象なしとして応答する
        const narrowed = input.member ? narrow(auth, base, input.member) : base
        if (narrowed === null) {
          return { rows: [], total: 0, pageIndex: 0, hiddenCount: core.state.hiddenCountPolicy === "hide" ? null : 0, value: null, base: null, conflict: true, meta: metaOf(auth, range, base) }
        }
        const filters = narrowed
        const { input: metricsInput, series } = core.metricsFor(auth.workspace.id)
        const all = metricDetails(metricsInput, metric, range, filters) ?? []
        const visible = core.can(auth, "customers.view-restricted") ? all : all.filter((r) => !r.restricted)
        const searched = visible.filter((r) => matchesSearch([r.customerName], input.search ?? ""))
        const sort = input.sort
        if (sort) {
          const dir = sort.desc ? -1 : 1
          searched.sort((a, b) => {
            const d = sort.key === "customerName" ? a.customerName.localeCompare(b.customerName, "ja") : sort.key === "amount" ? (a.amount ?? -Infinity) - (b.amount ?? -Infinity) : (a.date ?? "").localeCompare(b.date ?? "")
            return d * dir || a.key.localeCompare(b.key)
          })
        }
        const size = input.page?.size ?? 25
        if (!Number.isInteger(size) || size < 1 || size > 200) throw new Reject("invalid", "ページの指定が正しくありません。", { code: "invalid-page" })
        const pageIndex = Math.min(Math.max(0, input.page?.index ?? 0), Math.max(0, Math.ceil(searched.length / size) - 1))
        const s = series(filters)
        return {
          rows: searched.slice(pageIndex * size, pageIndex * size + size).map(({ restricted: _restricted, ...r }) => ({ ...r, ownerName: core.userOf(r.ownerId)?.name ?? null })),
          total: searched.length,
          pageIndex,
          hiddenCount: core.state.hiddenCountPolicy === "hide" ? null : all.length - visible.length,
          value: metricValue(s, metric, range),
          base: metricBase(s, metric, range),
          conflict: false,
          meta: metaOf(auth, range, filters),
        }
      })
    },

    /** 目標。設定のない期間は null（欠損）。0 は「0 を目標にする」設定で、欠損とは別 */
    targets(scope: RequestScope, input: { metric: TargetMetric; periods: string[] }, options?: RequestOptions): Promise<{ metric: TargetMetric; targets: Record<string, number | null>; meta: AnalysisMeta }> {
      return core.query({ kind: "analytics.targets", component: "analytics", key: JSON.stringify(input), payload: input, signal: options?.signal }, scope, guard, (auth) => {
        const targets: Record<string, number | null> = {}
        for (const period of input.periods) {
          targets[period] = data().targets.find((t) => t.workspaceId === auth.workspace.id && t.metric === input.metric && t.period === period)?.value ?? null
        }
        return { metric: input.metric, targets, meta: metaOf(auth, null, defaultMetricFilters) }
      })
    },

    /** 業務の処理の状況（申込の実績）と、ジョブの状態ごとの件数。2 つは別の指標である */
    operations(scope: RequestScope, options?: RequestOptions): Promise<OperationsOverview> {
      return core.query({ kind: "analytics.operations", component: "analytics", key: "operations", signal: options?.signal }, scope, { ...guard, permissions: ["analytics.view", "applications.view"] }, (auth) => {
        const applications = data().applications.filter((a) => a.workspaceId === auth.workspace.id)
        return {
          summary: summarizeOperations(applications, auth.workspace, core.now()),
          byDay: processedApplicationsByDay(applications, auth.workspace.timeZone, core.now(), 7),
          dailyTarget: data().targets.find((t) => t.workspaceId === auth.workspace.id && t.metric === "applications-processed-daily" && t.period === "daily")?.value ?? null,
          jobs: countJobsByState(data().jobs.filter((j) => j.workspaceId === auth.workspace.id)),
          meta: metaOf(auth, null, defaultMetricFilters),
        }
      })
    },
  }
}

export { metricCatalog }
