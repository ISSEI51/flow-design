// Pages の共通の基盤：集計の業務ルール（プレビュー専用。Registry には含めない）。
// KPI、グラフ、比較値、内訳、明細は、すべてこのファイルの関数で、同じ顧客と契約の記録から計算する。
// 画面ごとに固定の数値を持たない。会計と分析のロジックは、画面ではなく模擬のサービスの側（このファイル）に置く。
//
// 業務ルール（架空の製品の定義。Data Analysis の検証画面 preview/src/data/data-analysis/subscriptions.ts と同じ定義を、
// 顧客と契約を分けたモデルに合わせて書き直したもの）
//
// 1. MRR（時点の値）：その日に有効な契約の月額の合計。契約は startDate の日から有効で、endDate の日から無効（半開区間）。
//    月額は、その日を含む区間（FeeSegment）の fee。顧客を登録しただけでは変わらない（契約がないため）。
// 2. 期間の売上（累積の値）：日ごとの MRR × 12 ÷ 365 の合計（DAILY_RATE）。月の日数で割らない
//    （同じ日数の期間が、30 日の月と 31 日の月で異なる値にならないようにするため）。
// 3. 契約数と契約企業数（時点の値）：契約数は、その日に有効な契約の件数。契約企業数は、その日に有効な契約を
//    1 件以上持つ顧客の数。1 つの顧客が複数の契約を持つため、2 つの値は一致しない。
// 4. 解約した契約と解約した企業（累積の値）：
//    - 解約した契約：endDate が期間に含まれる契約の件数。
//    - 解約した企業：期間の中のある日 E について、E の前日には有効な契約があり、E には有効な契約が 1 件もない顧客の数。
//      契約の 1 件を解約しても、ほかの契約が有効な顧客は、解約した企業に数えない。同じ日に別の契約が始まる場合も数えない。
//    - 新規の契約、新規の契約企業も、同じ考え方で数える（startDate、有効な契約が 0 件から 1 件以上になった日）。
// 5. 解約率（率の値）：期間に解約した件数 ÷ 期間の初日の前日の件数。契約の解約率と企業の解約率を分ける。
//    分母が 0 か、算出できない場合は null。率は、内訳どうしを足し合わせない。
// 6. 粗利と粗利率：粗利 = 売上 − 原価。原価 = 月額 × プランの原価率（組織の設定 Workspace.costRates）を日割りにした値の合計。
//    原価率の設定がないプランの売上を含む期間の粗利と粗利率は、欠損（null）にする（原価を 0 として計算しない）。
// 7. データの範囲：集計の対象は dataStart から today（模擬の時計の、組織のタイムゾーンでの今日）まで。
//    範囲の外を一部でも含む期間の値は null（算出できない）。範囲の外の日を 0 として合計しない。
// 8. 業務の処理件数とジョブの件数は別の指標である。
//    - 業務の処理件数：申込（Application）のうち、承認か却下を記録した件数（processedAt の日付で数える）。
//    - ジョブの件数：システムの処理（Job）の、状態ごとの件数。処理中、待機中、結果不明を、業務の実績に含めない。

import type { DateString } from "@/lib/date"

import { addDays, dateStringIn, dayNumber, dayString, minutesOfDayIn } from "./dates"
import type { Application, Contract, ContractTerm, Customer, CustomerId, FeeSegment, Job, PlanId, Region, UserId, Workspace } from "./model"

/** 1 日あたりの売上の比率。月額 × 12 ÷ 365（架空の計上の規則） */
export const DAILY_RATE = 12 / 365

// ---------------------------------------------------------------- 指標の定義
export type MetricId =
  | "mrr"
  | "active-contracts"
  | "active-customers"
  | "revenue"
  | "gross-profit"
  | "gross-margin"
  | "new-contracts"
  | "new-customers"
  | "churned-contracts"
  | "churned-customers"
  | "churned-mrr"
  | "contract-churn-rate"
  | "customer-churn-rate"

/**
 * 指標の種類。point：時点の値（期間の最終日の値）。cumulative：期間の合計。ratio：率（期間ごとに算出し、足し合わせない）。
 * 時点の値は「同じ時点」と、累積の値は「同じ経過日数」などと比べる（Period Comparison の比較の方式を、指標の種類に合わせて選ぶ）。
 */
export type MetricKind = "point" | "cumulative" | "ratio"

export type MetricDefinition = {
  id: MetricId
  label: string
  unit: "円" | "社" | "件" | "%"
  kind: MetricKind
  /** 内訳（プラン、地域など）の値を足すと、全体の値になるか。率と、重なりのある数（契約企業数の契約期間別など）は false */
  additive: boolean
  /** 値が増えることが良い変化か（Comparison の評価に使う） */
  direction: "higher-is-better" | "lower-is-better"
  /** 明細の単位。contract：契約の行、customer：顧客の行 */
  detail: "contract" | "customer"
  /** 指標の定義（画面の説明に使える文） */
  definition: string
}

export const metricCatalog: Record<MetricId, MetricDefinition> = {
  mrr: { id: "mrr", label: "MRR", unit: "円", kind: "point", additive: true, direction: "higher-is-better", detail: "contract", definition: "その日に有効な契約の月額の合計" },
  "active-contracts": { id: "active-contracts", label: "契約数", unit: "件", kind: "point", additive: true, direction: "higher-is-better", detail: "contract", definition: "その日に有効な契約の件数" },
  "active-customers": { id: "active-customers", label: "契約企業数", unit: "社", kind: "point", additive: false, direction: "higher-is-better", detail: "customer", definition: "その日に有効な契約を 1 件以上持つ顧客の数" },
  revenue: { id: "revenue", label: "売上", unit: "円", kind: "cumulative", additive: true, direction: "higher-is-better", detail: "contract", definition: "期間の日ごとの MRR を日割り（12 ÷ 365）にした合計" },
  "gross-profit": { id: "gross-profit", label: "粗利", unit: "円", kind: "cumulative", additive: true, direction: "higher-is-better", detail: "contract", definition: "売上から、プランの原価率で計算した原価を引いた値" },
  "gross-margin": { id: "gross-margin", label: "粗利率", unit: "%", kind: "ratio", additive: false, direction: "higher-is-better", detail: "contract", definition: "粗利 ÷ 売上" },
  "new-contracts": { id: "new-contracts", label: "新規の契約", unit: "件", kind: "cumulative", additive: true, direction: "higher-is-better", detail: "contract", definition: "期間に開始した契約の件数" },
  "new-customers": { id: "new-customers", label: "新規の契約企業", unit: "社", kind: "cumulative", additive: false, direction: "higher-is-better", detail: "customer", definition: "期間に、有効な契約が 0 件から 1 件以上になった顧客の数" },
  "churned-contracts": { id: "churned-contracts", label: "解約した契約", unit: "件", kind: "cumulative", additive: true, direction: "lower-is-better", detail: "contract", definition: "期間に解約が発効した契約の件数" },
  "churned-customers": { id: "churned-customers", label: "解約した企業", unit: "社", kind: "cumulative", additive: false, direction: "lower-is-better", detail: "customer", definition: "期間に、有効な契約が 1 件以上から 0 件になった顧客の数" },
  "churned-mrr": { id: "churned-mrr", label: "解約した月額", unit: "円", kind: "cumulative", additive: true, direction: "lower-is-better", detail: "contract", definition: "期間に解約が発効した契約の、解約の直前の月額の合計" },
  "contract-churn-rate": { id: "contract-churn-rate", label: "契約の解約率", unit: "%", kind: "ratio", additive: false, direction: "lower-is-better", detail: "contract", definition: "期間に解約した契約の件数 ÷ 期間の初日の前日の契約数" },
  "customer-churn-rate": { id: "customer-churn-rate", label: "解約率", unit: "%", kind: "ratio", additive: false, direction: "lower-is-better", detail: "customer", definition: "期間に解約した企業の数 ÷ 期間の初日の前日の契約企業数" },
}
export const metricIds = Object.keys(metricCatalog) as MetricId[]

// ---------------------------------------------------------------- 条件
/** 担当者が未設定の顧客を表す、担当者の条件と内訳の区分の値 */
export const UNASSIGNED_OWNER = "unassigned"

/**
 * 分析の条件。空の配列は「制限なし（すべて）」（Registry の scopeFilters の契約と同じ）。
 * regions と ownerIds は顧客の属性、terms は契約の属性、plans はその日の月額の区間のプランで判定する。
 * ownerIds の "unassigned"（UNASSIGNED_OWNER）は、担当者が未設定の顧客。
 */
export type MetricFilters = { regions: Region[]; plans: PlanId[]; terms: ContractTerm[]; ownerIds: (UserId | typeof UNASSIGNED_OWNER)[] }
export const defaultMetricFilters: MetricFilters = { regions: [], plans: [], terms: [], ownerIds: [] }
export type MetricDimension = "plan" | "region" | "term" | "owner"

/** 期間。from と to の両方を含む（"YYYY-MM-DD"） */
export type DayRangeInput = { from: DateString; to: DateString }

export type MetricsInput = {
  workspace: Pick<Workspace, "costRates">
  /** 1 つの組織の顧客と契約（ほかの組織の記録を渡さない） */
  customers: readonly Customer[]
  contracts: readonly Contract[]
  dataStart: DateString
  /** 集計の対象の最後の日（模擬の時計の、組織のタイムゾーンでの今日） */
  today: DateString
}

const filtersKey = (f: MetricFilters) => JSON.stringify([[...f.regions].sort(), [...f.plans].sort(), [...f.terms].sort(), [...f.ownerIds].sort()])

function customerMatches(c: Customer, f: MetricFilters) {
  if (f.regions.length && !f.regions.includes(c.region)) return false
  if (f.ownerIds.length && !f.ownerIds.includes(c.ownerId ?? UNASSIGNED_OWNER)) return false
  return true
}
const contractMatches = (k: Contract, f: MetricFilters) => !f.terms.length || f.terms.includes(k.term)
const segmentMatches = (s: FeeSegment, f: MetricFilters) => !f.plans.length || f.plans.includes(s.planId)

/** その日の月額の区間。契約が有効でない日は null */
export function segmentOn(k: Contract, day: DateString): FeeSegment | null {
  if (day < k.startDate || (k.endDate !== null && day >= k.endDate)) return null
  let seg = k.segments[0]
  for (const s of k.segments) if (s.from <= day) seg = s
  return seg
}

/** 解約の直前の日の区間（解約した契約のプランと月額）。契約中は null */
export function lastSegment(k: Contract): FeeSegment | null {
  return k.endDate === null ? null : segmentOn(k, addDays(k.endDate, -1))
}

// ---------------------------------------------------------------- 日ごとの系列
export type DailySeries = {
  /** 系列の最初の日（dataStart）と、日数 */
  start: number
  days: number
  mrr: Float64Array
  /** 原価（月額 × 原価率）。原価率の設定があるプランの分だけ */
  cost: Float64Array
  /** 原価率の設定がないプランの月額の合計。0 より大きい日は、原価を確定できない */
  uncosted: Float64Array
  activeContracts: Int32Array
  activeCustomers: Int32Array
  newContracts: Int32Array
  churnedContracts: Int32Array
  churnedMrr: Float64Array
  newCustomers: Int32Array
  churnedCustomers: Int32Array
}

type Interval = [number, number]

function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  const out: Interval[] = []
  for (const [a, b] of sorted) {
    const last = out[out.length - 1]
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

/**
 * 条件に一致する契約の、日ごとの系列を作る。O(契約数 + 日数)。
 * 未来の startDate の契約は、その日が来るまで含めない。未来の endDate（解約の予定）の契約は、today まで有効として扱う。
 */
export function buildDailySeries(input: MetricsInput, filters: MetricFilters = defaultMetricFilters): DailySeries {
  const start = dayNumber(input.dataStart)
  const days = dayNumber(input.today) - start + 1
  if (days <= 0) throw new RangeError("buildDailySeries: today が dataStart より前です")
  const idx = (day: DateString) => dayNumber(day) - start
  const mrrDiff = new Float64Array(days + 1)
  const costDiff = new Float64Array(days + 1)
  const uncostedDiff = new Float64Array(days + 1)
  const contractDiff = new Int32Array(days + 1)
  const customerDiff = new Int32Array(days + 1)
  const series: DailySeries = {
    start,
    days,
    mrr: new Float64Array(days),
    cost: new Float64Array(days),
    uncosted: new Float64Array(days),
    activeContracts: new Int32Array(days),
    activeCustomers: new Int32Array(days),
    newContracts: new Int32Array(days),
    churnedContracts: new Int32Array(days),
    churnedMrr: new Float64Array(days),
    newCustomers: new Int32Array(days),
    churnedCustomers: new Int32Array(days),
  }
  const byCustomer = new Map<CustomerId, Contract[]>()
  for (const k of input.contracts) {
    const list = byCustomer.get(k.customerId)
    if (list) list.push(k)
    else byCustomer.set(k.customerId, [k])
  }
  const INF = days + 1
  for (const c of input.customers) {
    if (!customerMatches(c, filters)) continue
    const contracts = byCustomer.get(c.id)
    if (!contracts) continue
    const matching: Interval[] = []
    const all: Interval[] = []
    for (const k of contracts) {
      const from = idx(k.startDate)
      const end = k.endDate === null ? INF : idx(k.endDate)
      all.push([from, end])
      if (!contractMatches(k, filters)) continue
      const endIdx = Math.min(days, end)
      for (let i = 0; i < k.segments.length; i++) {
        const s = k.segments[i]
        if (!segmentMatches(s, filters)) continue
        const a = Math.max(0, idx(s.from))
        const b = i + 1 < k.segments.length ? Math.min(endIdx, idx(k.segments[i + 1].from)) : endIdx
        if (b <= a) continue
        matching.push([a, b])
        mrrDiff[a] += s.fee
        mrrDiff[b] -= s.fee
        const rate = input.workspace.costRates[s.planId]
        if (rate === undefined) {
          uncostedDiff[a] += s.fee
          uncostedDiff[b] -= s.fee
        } else {
          costDiff[a] += s.fee * rate
          costDiff[b] -= s.fee * rate
        }
        contractDiff[a] += 1
        contractDiff[b] -= 1
      }
      // 新規と解約の契約は、最初の区間と、解約の直前の区間のプランで判定する
      if (from >= 0 && from < days && segmentMatches(k.segments[0], filters)) series.newContracts[from] += 1
      if (k.endDate !== null && end >= 0 && end < days) {
        const last = lastSegment(k)
        if (last && segmentMatches(last, filters)) {
          series.churnedContracts[end] += 1
          series.churnedMrr[end] += last.fee
        }
      }
    }
    for (const [a, b] of mergeIntervals(matching)) {
      customerDiff[a] += 1
      customerDiff[Math.min(days, b)] -= 1
    }
    // 企業の単位の新規と解約：条件に関係なく、その顧客のすべての契約の有効な期間の和集合の端で判定する。
    // 条件への帰属は、その日（解約は前日）に有効な、条件に一致する契約があるかで決める。
    const matchesOn = (i: number) => {
      const day = dayString(start + i)
      return contracts.some((k) => {
        if (!contractMatches(k, filters)) return false
        const seg = segmentOn(k, day)
        return seg !== null && segmentMatches(seg, filters)
      })
    }
    for (const [a, b] of mergeIntervals(all)) {
      if (a >= 0 && a < days && matchesOn(a)) series.newCustomers[a] += 1
      if (b >= 1 && b < days && matchesOn(b - 1)) series.churnedCustomers[b] += 1
    }
  }
  let m = 0
  let co = 0
  let un = 0
  let nk = 0
  let nc = 0
  for (let i = 0; i < days; i++) {
    m += mrrDiff[i]
    co += costDiff[i]
    un += uncostedDiff[i]
    nk += contractDiff[i]
    nc += customerDiff[i]
    series.mrr[i] = m
    series.cost[i] = co
    series.uncosted[i] = un
    series.activeContracts[i] = nk
    series.activeCustomers[i] = nc
  }
  return series
}

/** 条件ごとの系列を保持する。データが変わったら作り直す（模擬のサービスが、データの版ごとに作る） */
export function createSeriesCache(input: MetricsInput) {
  const cache = new Map<string, DailySeries>()
  return (filters: MetricFilters = defaultMetricFilters) => {
    const key = filtersKey(filters)
    let s = cache.get(key)
    if (!s) {
      s = buildDailySeries(input, filters)
      cache.set(key, s)
    }
    return s
  }
}

// ---------------------------------------------------------------- 値
const at = (s: DailySeries, day: DateString) => {
  const i = dayNumber(day) - s.start
  return i >= 0 && i < s.days ? i : null
}

function sum(arr: ArrayLike<number>, s: DailySeries, range: DayRangeInput, scale = 1) {
  const a = at(s, range.from)
  const b = at(s, range.to)
  if (a === null || b === null || b < a) return null
  let total = 0
  for (let i = a; i <= b; i++) total += arr[i]
  return total * scale
}

/**
 * 指標の値。時点の指標は期間の最終日（range.to）の値、累積の指標と率は期間の値。
 * データの範囲の外を含む場合と、算出できない場合（分母が 0、原価率の設定がない）は null。
 */
export function metricValue(s: DailySeries, metric: MetricId, range: DayRangeInput): number | null {
  const end = at(s, range.to)
  const before = at(s, addDays(range.from, -1))
  switch (metric) {
    case "mrr":
      return end === null ? null : s.mrr[end]
    case "active-contracts":
      return end === null ? null : s.activeContracts[end]
    case "active-customers":
      return end === null ? null : s.activeCustomers[end]
    case "revenue":
      return sum(s.mrr, s, range, DAILY_RATE)
    case "gross-profit": {
      const revenue = sum(s.mrr, s, range, DAILY_RATE)
      const cost = sum(s.cost, s, range, DAILY_RATE)
      const uncosted = sum(s.uncosted, s, range)
      if (revenue === null || cost === null || uncosted === null || uncosted > 0) return null
      return revenue - cost
    }
    case "gross-margin": {
      const revenue = metricValue(s, "revenue", range)
      const profit = metricValue(s, "gross-profit", range)
      return revenue === null || profit === null || revenue === 0 ? null : profit / revenue
    }
    case "new-contracts":
      return sum(s.newContracts, s, range)
    case "new-customers":
      return sum(s.newCustomers, s, range)
    case "churned-contracts":
      return sum(s.churnedContracts, s, range)
    case "churned-customers":
      return sum(s.churnedCustomers, s, range)
    case "churned-mrr":
      return sum(s.churnedMrr, s, range)
    case "contract-churn-rate": {
      const churned = sum(s.churnedContracts, s, range)
      if (churned === null || before === null || s.activeContracts[before] === 0) return null
      return churned / s.activeContracts[before]
    }
    case "customer-churn-rate": {
      const churned = sum(s.churnedCustomers, s, range)
      if (churned === null || before === null || s.activeCustomers[before] === 0) return null
      return churned / s.activeCustomers[before]
    }
  }
}

/** 率の分母（期間の初日の前日の件数）。明細の件数と、指標の母集団の違いを示すために使う */
export function metricBase(s: DailySeries, metric: MetricId, range: DayRangeInput): number | null {
  const before = at(s, addDays(range.from, -1))
  if (before === null) return null
  if (metric === "contract-churn-rate") return s.activeContracts[before]
  if (metric === "customer-churn-rate") return s.activeCustomers[before]
  return null
}

// ---------------------------------------------------------------- MRR の増減の内訳
export type MrrBridge = {
  /** 期間の初日の前日の MRR */
  start: number | null
  /** 新規：前日に契約がなく、最終日に契約がある顧客の月額 */
  added: number
  /** 増額と減額：前日も最終日も、条件に一致する契約があり、月額が変わった顧客の差 */
  expansion: number
  contraction: number
  /** 解約：前日に契約があり、最終日に契約がない顧客の月額 */
  churn: number
  /**
   * プランの条件で絞った場合だけ値を持つ。契約は続いているが、プランの変更で、条件の対象に入った月額（transferIn）と、
   * 対象から出た月額（transferOut）。新規と解約に含めない。プランの条件がない場合は 0
   */
  transferIn: number
  transferOut: number
  /** 期間の最終日の MRR。start + added + transferIn + expansion − contraction − churn − transferOut と一致する */
  end: number | null
}

/**
 * MRR の増減の内訳（顧客の単位）。データの範囲の外を含む場合は、start と end が null。
 * 新規と解約は、プランの条件を除いた条件（地域、契約期間、担当者）での契約の有無で判定する。プランを変えただけの顧客を、
 * 変更の前のプランの「解約」と、変更の後のプランの「新規」に数えない（transferOut と transferIn に分ける）。
 * そのため、プランごとの added と churn の合計は、全体の added と churn と一致する。
 */
export function mrrBridge(input: MetricsInput, range: DayRangeInput, filters: MetricFilters = defaultMetricFilters): MrrBridge {
  const startDay = addDays(range.from, -1)
  const inData = (day: DateString) => day >= input.dataStart && day <= input.today
  const anyPlan: MetricFilters = { ...filters, plans: [] }
  const feeOn = (contracts: readonly Contract[], day: DateString, f: MetricFilters) => {
    let total = 0
    for (const k of contracts) {
      if (!contractMatches(k, f)) continue
      const seg = segmentOn(k, day)
      if (seg && segmentMatches(seg, f)) total += seg.fee
    }
    return total
  }
  const byCustomer = new Map<CustomerId, Contract[]>()
  for (const k of input.contracts) byCustomer.set(k.customerId, [...(byCustomer.get(k.customerId) ?? []), k])
  const out: MrrBridge = { start: null, added: 0, expansion: 0, contraction: 0, churn: 0, transferIn: 0, transferOut: 0, end: null }
  if (!inData(startDay) || !inData(range.to) || range.to < range.from) return out
  let start = 0
  let end = 0
  for (const c of input.customers) {
    if (!customerMatches(c, filters)) continue
    const contracts = byCustomer.get(c.id)
    if (!contracts) continue
    const f0 = feeOn(contracts, startDay, filters)
    const f1 = feeOn(contracts, range.to, filters)
    start += f0
    end += f1
    if (f0 === 0 && f1 > 0) {
      if (feeOn(contracts, startDay, anyPlan) === 0) out.added += f1
      else out.transferIn += f1
    } else if (f0 > 0 && f1 === 0) {
      if (feeOn(contracts, range.to, anyPlan) === 0) out.churn += f0
      else out.transferOut += f0
    } else if (f1 > f0) out.expansion += f1 - f0
    else if (f1 < f0) out.contraction += f0 - f1
  }
  out.start = start
  out.end = end
  return out
}

// ---------------------------------------------------------------- 内訳
/** 内訳の区分の値と、その区分だけに絞った条件。条件にその項目の指定がある場合は、指定された値だけを区分にする */
export function dimensionMembers(
  dimension: MetricDimension,
  filters: MetricFilters,
  all: { plans: readonly PlanId[]; regions: readonly Region[]; terms: readonly ContractTerm[]; ownerIds: readonly MetricFilters["ownerIds"][number][] }
): { key: string; filters: MetricFilters }[] {
  switch (dimension) {
    case "plan":
      return (filters.plans.length ? filters.plans : all.plans).map((p) => ({ key: p, filters: { ...filters, plans: [p] } }))
    case "region":
      return (filters.regions.length ? filters.regions : all.regions).map((r) => ({ key: r, filters: { ...filters, regions: [r] } }))
    case "term":
      return (filters.terms.length ? filters.terms : all.terms).map((t) => ({ key: t, filters: { ...filters, terms: [t] } }))
    case "owner":
      return (filters.ownerIds.length ? filters.ownerIds : all.ownerIds).map((o) => ({ key: o, filters: { ...filters, ownerIds: [o] } }))
  }
}

// ---------------------------------------------------------------- 明細
export type MetricDetailRow = {
  /** 行のキー（契約の行は契約の ID、顧客の行は顧客の ID） */
  key: string
  customerId: CustomerId
  customerName: string
  contractId: string | null
  planId: PlanId | null
  term: ContractTerm | null
  region: Region
  ownerId: UserId | null
  /** 指標への寄与（MRR は月額、売上と粗利は期間の金額、件数の指標は 1）。合計は指標の値と一致する */
  amount: number | null
  /** 行の日付（新規は開始日、解約は解約の発効日、時点の指標は契約の開始日） */
  date: DateString | null
  restricted: boolean
}

/**
 * 指標の値を構成する明細。率の指標は、分子（解約した契約、解約した企業）の明細を返す。
 * 行の amount の合計は、同じ条件の metricValue と一致する（率と粗利率を除く）。データの範囲の外を含む期間は null。
 */
export function metricDetails(input: MetricsInput, metric: MetricId, range: DayRangeInput, filters: MetricFilters = defaultMetricFilters): MetricDetailRow[] | null {
  const inData = (day: DateString) => day >= input.dataStart && day <= input.today
  const point = metricCatalog[metric].kind === "point"
  if (!inData(range.to) || (!point && (!inData(range.from) || range.to < range.from))) return null
  const customers = new Map(input.customers.filter((c) => customerMatches(c, filters)).map((c) => [c.id, c]))
  const rows: MetricDetailRow[] = []
  const contractRow = (c: Customer, k: Contract, seg: FeeSegment | null, amount: number | null, date: DateString | null): MetricDetailRow => ({
    key: k.id,
    customerId: c.id,
    customerName: c.name,
    contractId: k.id,
    planId: seg?.planId ?? null,
    term: k.term,
    region: c.region,
    ownerId: c.ownerId,
    amount,
    date,
    restricted: c.restricted,
  })
  const inRange = (day: DateString) => day >= range.from && day <= range.to
  const byCustomer = new Map<CustomerId, Contract[]>()
  for (const k of input.contracts) byCustomer.set(k.customerId, [...(byCustomer.get(k.customerId) ?? []), k])

  if (metric === "mrr" || metric === "active-contracts") {
    for (const k of input.contracts) {
      const c = customers.get(k.customerId)
      if (!c || !contractMatches(k, filters)) continue
      const seg = segmentOn(k, range.to)
      if (seg && segmentMatches(seg, filters)) rows.push(contractRow(c, k, seg, metric === "mrr" ? seg.fee : 1, k.startDate))
    }
  } else if (metric === "revenue" || metric === "gross-profit" || metric === "gross-margin") {
    // 契約ごとの、期間の売上（粗利は売上 − 原価）。期間の日ごとに、その日の区間で計算する
    const a = dayNumber(range.from)
    const b = dayNumber(range.to)
    for (const k of input.contracts) {
      const c = customers.get(k.customerId)
      if (!c || !contractMatches(k, filters)) continue
      let revenue = 0
      let cost: number | null = 0
      let last: FeeSegment | null = null
      const from = Math.max(a, dayNumber(k.startDate))
      const to = k.endDate === null ? b : Math.min(b, dayNumber(k.endDate) - 1)
      for (let d = from; d <= to; d++) {
        const seg = segmentOn(k, dayString(d))
        if (!seg || !segmentMatches(seg, filters)) continue
        last = seg
        revenue += seg.fee * DAILY_RATE
        const rate = input.workspace.costRates[seg.planId]
        if (rate === undefined) cost = null
        else if (cost !== null) cost += seg.fee * rate * DAILY_RATE
      }
      if (!last) continue
      rows.push(contractRow(c, k, last, metric === "revenue" ? revenue : cost === null ? null : revenue - cost, k.startDate))
    }
  } else if (metric === "new-contracts") {
    for (const k of input.contracts) {
      const c = customers.get(k.customerId)
      if (c && contractMatches(k, filters) && inRange(k.startDate) && segmentMatches(k.segments[0], filters)) rows.push(contractRow(c, k, k.segments[0], 1, k.startDate))
    }
  } else if (metric === "churned-contracts" || metric === "churned-mrr" || metric === "contract-churn-rate") {
    for (const k of input.contracts) {
      const c = customers.get(k.customerId)
      if (!c || !contractMatches(k, filters) || k.endDate === null || !inRange(k.endDate)) continue
      const last = lastSegment(k)
      if (last && segmentMatches(last, filters)) rows.push(contractRow(c, k, last, metric === "churned-mrr" ? last.fee : 1, k.endDate))
    }
  } else {
    // 顧客の単位：契約企業数、新規の契約企業、解約した企業、解約率
    const start = dayNumber(input.dataStart)
    for (const c of customers.values()) {
      const contracts = byCustomer.get(c.id)
      if (!contracts) continue
      const matching = (day: DateString) =>
        contracts.filter((k) => {
          if (!contractMatches(k, filters)) return false
          const seg = segmentOn(k, day)
          return seg !== null && segmentMatches(seg, filters)
        })
      const row = (date: DateString | null, day: DateString): MetricDetailRow => {
        const list = matching(day)
        const first = list[0]
        const seg = first ? segmentOn(first, day) : null
        return {
          key: c.id,
          customerId: c.id,
          customerName: c.name,
          contractId: list.length === 1 ? first.id : null,
          planId: list.length === 1 ? (seg?.planId ?? null) : null,
          term: list.length === 1 ? first.term : null,
          region: c.region,
          ownerId: c.ownerId,
          amount: 1,
          date,
          restricted: c.restricted,
        }
      }
      if (metric === "active-customers") {
        if (matching(range.to).length > 0) rows.push(row(null, range.to))
        continue
      }
      const all = mergeIntervals(contracts.map((k): Interval => [dayNumber(k.startDate) - start, k.endDate === null ? Number.MAX_SAFE_INTEGER : dayNumber(k.endDate) - start]))
      for (const [a, b] of all) {
        if (metric === "new-customers") {
          const day = dayString(start + a)
          if (inRange(day) && matching(day).length > 0) rows.push(row(day, day))
        } else if (b !== Number.MAX_SAFE_INTEGER) {
          const day = dayString(start + b)
          const before = addDays(day, -1)
          if (inRange(day) && matching(before).length > 0) rows.push(row(day, before))
        }
      }
    }
  }
  return rows.sort((x, y) => (x.date === y.date ? x.key.localeCompare(y.key) : (y.date ?? "").localeCompare(x.date ?? "")))
}

// ---------------------------------------------------------------- 顧客の契約の状態
export type CustomerContractSummary = {
  standing: "none" | "active" | "ended"
  /** その日の月額の合計（契約中でなければ 0） */
  mrr: number
  /** その日に有効な契約の件数 */
  activeContracts: number
  /** その日に有効な契約のプラン（重複を除く） */
  planIds: PlanId[]
}

/**
 * 顧客ごとの契約の状態（一覧と詳細に使う）。契約のない顧客は含まない（standing は none として扱う）。
 * 開始日が未来の契約だけを持つ顧客は、まだ契約していない（none）。
 */
export function summarizeContractsByCustomer(contracts: readonly Contract[], day: DateString): Map<CustomerId, CustomerContractSummary> {
  const out = new Map<CustomerId, CustomerContractSummary>()
  for (const k of contracts) {
    let s = out.get(k.customerId)
    if (!s) {
      s = { standing: "none", mrr: 0, activeContracts: 0, planIds: [] }
      out.set(k.customerId, s)
    }
    const seg = segmentOn(k, day)
    if (seg) {
      s.standing = "active"
      s.mrr += seg.fee
      s.activeContracts += 1
      if (!s.planIds.includes(seg.planId)) s.planIds.push(seg.planId)
    } else if (k.endDate !== null && k.endDate <= day && s.standing === "none") {
      s.standing = "ended"
    }
  }
  return out
}

// ---------------------------------------------------------------- 業務の処理とジョブ
export type OperationsSummary = {
  /** 集計した日（組織のタイムゾーン） */
  day: DateString
  /** その日に受け付けた申込の件数 */
  received: number
  /** その日に処理した（承認か却下を記録した）申込の件数（業務の実績） */
  processed: number
  /** 現在、処理を待っている申込の件数（受付と確認中。受け付けた日を問わない） */
  pending: number
  /** 現在、確認中の申込の件数 */
  inReview: number
  /** 業務時間のうち、経過した割合（0〜1）。業務時間の前は 0、後は 1 */
  businessHoursElapsed: number
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number)
  return h * 60 + m
}

/** 申込の処理の状況。件数は、申込の記録から数える（ジョブの件数を含めない） */
export function summarizeOperations(applications: readonly Application[], workspace: Pick<Workspace, "timeZone" | "businessHours">, now: number): OperationsSummary {
  const day = dateStringIn(workspace.timeZone, now)
  const dayOf = (t: number) => dateStringIn(workspace.timeZone, t)
  const start = toMinutes(workspace.businessHours.start)
  const end = toMinutes(workspace.businessHours.end)
  const minutes = minutesOfDayIn(workspace.timeZone, now)
  return {
    day,
    received: applications.filter((a) => dayOf(a.receivedAt) === day).length,
    processed: applications.filter((a) => a.processedAt !== null && dayOf(a.processedAt) === day).length,
    pending: applications.filter((a) => a.status === "received" || a.status === "in-review").length,
    inReview: applications.filter((a) => a.status === "in-review").length,
    businessHoursElapsed: end > start ? Math.min(1, Math.max(0, (minutes - start) / (end - start))) : 0,
  }
}

/** 日ごとの、処理した申込の件数（古い順）。days は、今日を含む日数 */
export function processedApplicationsByDay(applications: readonly Application[], timeZone: string, now: number, days: number): { day: DateString; processed: number; received: number }[] {
  const today = dateStringIn(timeZone, now)
  const out: { day: DateString; processed: number; received: number }[] = []
  for (let i = days - 1; i >= 0; i--) out.push({ day: addDays(today, -i), processed: 0, received: 0 })
  const index = new Map(out.map((o) => [o.day, o]))
  for (const a of applications) {
    const r = index.get(dateStringIn(timeZone, a.receivedAt))
    if (r) r.received += 1
    if (a.processedAt !== null) {
      const p = index.get(dateStringIn(timeZone, a.processedAt))
      if (p) p.processed += 1
    }
  }
  return out
}

/** ジョブの状態ごとの件数（システムの処理の件数。業務の実績ではない） */
export function countJobsByState(jobs: readonly Job[]): Record<Job["state"], number> {
  const out: Record<Job["state"], number> = { queued: 0, running: 0, "cancel-requested": 0, cancelled: 0, succeeded: 0, partial: 0, failed: 0, unknown: 0 }
  for (const j of jobs) out[j.state] += 1
  return out
}
