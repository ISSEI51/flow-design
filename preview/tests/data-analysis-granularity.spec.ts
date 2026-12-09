import { expect, test } from "@playwright/test"
import { addDays } from "date-fns"
import { createElement } from "react"
import { renderToString } from "react-dom/server"

import { makeDate, toDateString } from "../../registry/lib/date"
import {
  availableGranularities,
  buildBuckets,
  countBuckets,
  defaultGranularity,
  granularityOrder,
  periodDays,
  type AnalysisPeriod,
  type DayRange,
  type Granularity,
  type PeriodContext,
} from "../../registry/patterns/analysis-period"
import { useAnalysisQuery } from "../../registry/patterns/analysis-query"
import { hourSlotsOf, isValidTimeZone } from "../../registry/patterns/analysis-time"

// 集計単位の候補（availableGranularities、defaultGranularity、countBuckets）が、区間を作って数えていた実装と同じ結果に
// なることの単体の検品。ブラウザを使わず Node.js で実行する。同じ処理を繰り返さないよう、desktop の project だけで実行する。
//
// 参照の実装（reference*）は、変更前（a98e5da）の countBuckets と availableGranularities と defaultGranularity である。
// 区間の数は buildBuckets で区間をすべて作って数える。比べるのは、使える集計単位の一覧、初期値、区間の数、
// 例外（タイムゾーンに存在しない日付の RangeError の文）。参照の区間の数は、同じ期間と文脈では 1 回だけ求める。

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Node.js の単体の検品。desktop の project だけで実行する")
})

type Outcome<T> = { value: T } | { error: string }
const outcome = <T,>(f: () => T): Outcome<T> => {
  try {
    return { value: f() }
  } catch (e) {
    return { error: `${(e as Error).constructor.name}: ${(e as Error).message}` }
  }
}

// ------------------------------------------------------------------ 参照の実装（変更前）
function referenceCountUncached(range: DayRange, granularity: Granularity, context: PeriodContext) {
  if (granularity === "hour") {
    const tz = context.timeZone
    if (!isValidTimeZone(tz)) return 0
    let n = 0
    for (let day = range.from; toDateString(range.to) >= toDateString(day); day = addDays(day, 1)) n += hourSlotsOf(toDateString(day), tz).length
    return n
  }
  return buildBuckets(range, granularity, context).length
}

// 参照の区間の数（例外を含む）を、期間と文脈ごとに 1 回だけ求める
const referenceCounts = new Map<string, Outcome<number>>()
function referenceCount(range: DayRange, granularity: Granularity, context: PeriodContext): number {
  // 実行環境のタイムゾーン（process.env.TZ）も鍵に含める（実行環境のタイムゾーンを変える検品で、前の結果を使わない）
  const key = JSON.stringify([process.env.TZ ?? null, toDateString(range.from), toDateString(range.to), granularity, context.timeZone ?? null, "weekStartsOn" in context ? context.weekStartsOn : "-", "fiscalYearStartMonth" in context ? context.fiscalYearStartMonth : "-"])
  let r = referenceCounts.get(key)
  if (!r) {
    r = outcome(() => referenceCountUncached(range, granularity, context))
    referenceCounts.set(key, r)
  }
  if ("error" in r) throw new RangeError(r.error.replace(/^RangeError: /, ""))
  return r.value
}

function referenceAvailable(range: DayRange, context: PeriodContext, { maxBuckets = 400 } = {}): Granularity[] {
  const days = periodDays(range)
  const list = granularityOrder.filter((g) => {
    if (g === "hour") {
      if (days > 7 || !isValidTimeZone(context.timeZone)) return false
      const n = referenceCount(range, "hour", context)
      return n >= 2 && n <= maxBuckets
    }
    if (g === "day" && days === 1) return true
    const n = referenceCount(range, g, context)
    return n >= 2 && n <= maxBuckets
  })
  return list.length ? list : ["day"]
}

function referenceDefault(range: DayRange, context: PeriodContext): Granularity {
  const days = periodDays(range)
  const pick: Granularity = days <= 1 ? "hour" : days <= 62 ? "day" : days <= 92 ? "week" : "month"
  const available = referenceAvailable(range, context)
  return available.includes(pick) ? pick : available.includes("day") ? "day" : available[0]
}

// ------------------------------------------------------------------ 組み合わせ
const today = makeDate(2030, 1, 1)!
const rangeOf = (start: string, days: number): DayRange => {
  const from = makeDate(...(start.split("-").map(Number) as [number, number, number]))!
  return { from, to: addDays(from, days - 1) }
}
const contextOf = (timeZone: string | null, weekStartsOn: PeriodContext["weekStartsOn"] | null = null, fiscalYearStartMonth: number | null = null): PeriodContext => ({
  today,
  ...(timeZone === null ? {} : { timeZone }),
  ...(weekStartsOn === null ? {} : { weekStartsOn }),
  ...(fiscalYearStartMonth === null ? {} : { fiscalYearStartMonth }),
})

/** 一致しなかった組み合わせを集める（最初の数件を、期待値と実際の値で示す） */
function compare(cases: { label: string; range: DayRange; context: PeriodContext; maxBuckets?: number; counts?: boolean }[]) {
  const mismatches: string[] = []
  for (const c of cases) {
    const opts = c.maxBuckets === undefined ? undefined : { maxBuckets: c.maxBuckets }
    const pairs: [string, Outcome<unknown>, Outcome<unknown>][] = [
      ["available", outcome(() => availableGranularities(c.range, c.context, opts)), outcome(() => referenceAvailable(c.range, c.context, opts))],
      // 2 回目（覚えた結果）も同じ
      ["available (again)", outcome(() => availableGranularities(c.range, c.context, opts)), outcome(() => referenceAvailable(c.range, c.context, opts))],
    ]
    if (c.maxBuckets === undefined) pairs.push(["default", outcome(() => defaultGranularity(c.range, c.context)), outcome(() => referenceDefault(c.range, c.context))])
    if (c.counts) {
      for (const g of granularityOrder) {
        if (g === "hour" && periodDays(c.range) > 7) continue
        pairs.push([`count ${g}`, outcome(() => countBuckets(c.range, g, c.context)), outcome(() => referenceCount(c.range, g, c.context))])
      }
    }
    for (const [what, actual, expected] of pairs) {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) mismatches.push(`${c.label} ${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
    }
  }
  return mismatches
}

const timeZones = ["UTC", "Asia/Tokyo", "America/New_York", "Australia/Lord_Howe", "Asia/Kolkata", "Asia/Kathmandu"]
// 1 日、2 日、7 日と 8 日（時間別の上限）、62 日と 63 日、92 日と 93 日（初期値の境界）、365 日、400 日と 401 日（日別の maxBuckets）
const lengths = [1, 2, 7, 8, 31, 62, 63, 92, 93, 365, 400, 401]

test.describe("Granularity availability matches counting built buckets", () => {
  test("time zones with daylight saving time and 30- and 45-minute offsets, period lengths around the limits", () => {
    const cases = []
    // 2026/03/08（America/New_York の夏時間の開始）、2026/10/04（Australia/Lord_Howe の 30 分の夏時間の開始）
    for (const tz of [null, ...timeZones])
      for (const start of ["2026-03-08", "2026-10-04"])
        for (const days of lengths) cases.push({ label: `${tz} ${start} +${days}d`, range: rangeOf(start, days), context: contextOf(tz), counts: true })
    // 730 日（2 年）
    for (const tz of [null, "Asia/Tokyo", "America/New_York"]) cases.push({ label: `${tz} 730d`, range: rangeOf("2024-10-01", 730), context: contextOf(tz), counts: true })
    expect(cases.length).toBe(7 * 2 * lengths.length + 3)
    expect(compare(cases)).toEqual([])
  })

  test("week starts and fiscal year start months", () => {
    const cases = []
    const weekStarts = [null, 0, 1, 2, 3, 4, 5, 6] as const
    for (const tz of [null, "America/New_York"])
      for (const weekStartsOn of tz === null ? weekStarts : ([null, 0, 6] as const))
        for (const fiscal of tz === null ? [null, 1, 4, 7, 10, 12] : [null, 4])
          for (const start of ["2026-07-01", "2026-12-28"])
            for (const days of [1, 2, 7, 8, 31, 63, 92, 93, 366])
              cases.push({ label: `${tz} week=${weekStartsOn} fy=${fiscal} ${start} +${days}d`, range: rangeOf(start, days), context: contextOf(tz, weekStartsOn, fiscal), counts: true })
    expect(compare(cases)).toEqual([])
  })

  test("maxBuckets just below, at and above the number of buckets", () => {
    const cases = []
    for (const tz of [null, "America/New_York", "Asia/Kathmandu"])
      for (const start of ["2026-03-08", "2026-12-28"])
        for (const days of [1, 2, 7, 8, 31, 92, 366])
          for (const maxBuckets of [0, 1, 2, 3, 4, 13, 14, 15, 23, 24, 25, 31, 32, 91, 92, 93, 167, 168, 169, 365, 366, 367])
            cases.push({ label: `${tz} ${start} +${days}d max=${maxBuckets}`, range: rangeOf(start, days), context: contextOf(tz), maxBuckets })
    expect(compare(cases)).toEqual([])
  })

  test("dates that do not exist in the time zone give the same RangeError", () => {
    const cases = []
    // Pacific/Apia は 2011/12/30 を飛ばした。Pacific/Kiritimati は 1994/12/31 を飛ばした
    for (const [tz, start] of [["Pacific/Apia", "2011-12-25"], ["Pacific/Kiritimati", "1994-12-26"]] as const)
      for (let offset = 0; offset < 7; offset++)
        for (const days of [1, 2, 3, 8, 40])
          cases.push({ label: `${tz} ${start}+${offset} +${days}d`, range: rangeOf(toDateString(addDays(rangeOf(start, 1).from, offset)), days), context: contextOf(tz), counts: true })
    expect(compare(cases)).toEqual([])
    // 例外になる組み合わせを含む（すべてが成功する組み合わせだけを比べていない）
    expect(() => availableGranularities(rangeOf("2011-12-28", 5), contextOf("Pacific/Apia"))).toThrow("2011-12-30 は Pacific/Apia に存在しない日付です")
    expect(() => countBuckets(rangeOf("2011-12-29", 1), "week", contextOf("Pacific/Apia"))).toThrow(RangeError)
    expect(countBuckets(rangeOf("2011-12-29", 1), "hour", contextOf("Pacific/Apia"))).toBe(24)
  })

  test("each time zone of the runtime gives the same result as before, including dates the runtime skips; a result is not reused after the runtime changes", () => {
    const original = process.env.TZ
    try {
      // 同じ日付の期間を、実行環境のタイムゾーンを変えて順に比べる（開始日をずらさないため、前の実行環境で覚えた結果を
      // 使うと一致しない場合がある）。夏時間の切り替えの日（2026/03/08、03/29、11/01）を含む期間と、実行環境が飛ばす日付
      // （Pacific/Apia の 2011/12/30、Pacific/Kiritimati の 1994/12/31。その日の Date は作れず、addDays は次の日に進む）を
      // 含む期間にする
      for (const runtime of ["America/New_York", "Pacific/Apia", "Asia/Kolkata", "Pacific/Kiritimati", "UTC"]) {
        process.env.TZ = runtime
        const cases = []
        for (const tz of [null, "America/New_York", "Europe/Berlin", "Pacific/Apia"])
          for (const [start, lengths] of [["2026-03-04", [6, 8, 92, 93]], ["2026-03-25", [6, 8]], ["2026-10-28", [6, 8, 92]], ["2011-12-23", [2, 4, 8, 15, 40]], ["2011-12-28", [2, 4, 5]], ["1994-12-27", [4, 6, 8, 15]]] as const)
            for (const days of lengths) cases.push({ label: `runtime=${runtime} ${tz} ${start} +${days}d`, range: rangeOf(start, days), context: contextOf(tz), counts: true })
        expect(compare(cases), runtime).toEqual([])
      }
      // 実行環境が飛ばす日付を含む期間では、区間の数と使える単位が実行環境によって違う。Asia/Tokyo で覚えた結果を
      // Pacific/Apia で使わない（上の比較が、実行環境による違いを含むことの確認を兼ねる）
      const results: Record<string, { day: number; available: Granularity[] }> = {}
      for (const runtime of ["Asia/Tokyo", "Pacific/Apia"]) {
        process.env.TZ = runtime
        const range = rangeOf("2011-12-23", 15)
        results[runtime] = { day: countBuckets(range, "day", contextOf(null)), available: availableGranularities(range, contextOf(null), { maxBuckets: 14 }) }
        expect(results[runtime], runtime).toEqual({ day: referenceCount(range, "day", contextOf(null)), available: referenceAvailable(range, contextOf(null), { maxBuckets: 14 }) })
      }
      expect(results["Asia/Tokyo"].day).toBe(15)
      expect(results["Pacific/Apia"].day).toBe(14)
      expect(results["Asia/Tokyo"].available).not.toEqual(results["Pacific/Apia"].available)
    } finally {
      // undefined を代入すると "undefined" という文字列になるため、元がない場合は消す
      if (original === undefined) delete process.env.TZ
      else process.env.TZ = original
    }
  })

  test("the remembered result is a copy, and is not shared between different conditions", () => {
    const range = rangeOf("2026-07-01", 92)
    const first = availableGranularities(range, contextOf("Asia/Tokyo"))
    first.push("hour")
    expect(availableGranularities(range, contextOf("Asia/Tokyo"))).toEqual(["day", "week", "month"])
    // 週の始まり、会計年度、タイムゾーン、maxBuckets が違えば別の結果
    expect(availableGranularities(rangeOf("2026-11-01", 7), contextOf("Asia/Tokyo"))).toEqual(["hour", "day", "week"])
    expect(availableGranularities(rangeOf("2026-11-01", 7), contextOf(null))).toEqual(["day", "week"])
    // 2026/11/02（月）〜11/08（日）：月曜始まりでは 1 週、日曜始まりでは 2 週
    expect(availableGranularities(rangeOf("2026-11-02", 7), contextOf(null, 1))).toEqual(["day"])
    expect(availableGranularities(rangeOf("2026-11-02", 7), contextOf(null, 0))).toEqual(["day", "week"])
    // 2026/03/01〜04/30：暦年では年が 1 つ、4 月始まりの会計年度では年度が 2 つ
    expect(availableGranularities(rangeOf("2026-03-01", 61), contextOf(null, null, 1))).toEqual(["day", "week", "month", "quarter"])
    expect(availableGranularities(rangeOf("2026-03-01", 61), contextOf(null, null, 4))).toEqual(["day", "week", "month", "quarter", "year"])
    expect(availableGranularities(range, contextOf("Asia/Tokyo"), { maxBuckets: 13 })).toEqual(["month"])
  })

  test("useAnalysisQuery offers the same granularities and initial granularity as before", () => {
    type F = { regions: string[] }
    const run = (opts: Parameters<typeof useAnalysisQuery<F>>[0]) => {
      let out: ReturnType<typeof useAnalysisQuery<F>> | null = null
      const Probe = () => {
        out = useAnalysisQuery<F>(opts)
        return null
      }
      renderToString(createElement(Probe))
      return out!
    }
    const ctx: PeriodContext = { today: makeDate(2026, 11, 25)!, timeZone: "Asia/Tokyo" }
    const periods: AnalysisPeriod[] = [
      { kind: "relative", id: "today" },
      { kind: "relative", id: "this-week" },
      { kind: "relative", id: "last-quarter" },
      { kind: "relative", id: "last-12-months" },
      { kind: "absolute", from: "2024-10-01", to: "2026-09-30" },
    ]
    for (const allowed of [undefined, ["day", "week", "month"] as Granularity[]])
      for (const period of periods) {
        const q = run({ defaultQuery: { period, comparison: "none", filters: { regions: [] } }, context: ctx, allowedGranularities: allowed })
        const range = q.period.status === "ready" ? q.period.range : null
        expect(range).not.toBeNull()
        const list = referenceAvailable(range!, ctx).filter((g) => (allowed ?? granularityOrder).includes(g))
        const expected = list.length ? list : [(allowed ?? granularityOrder)[0]]
        expect(q.granularities, JSON.stringify(period)).toEqual(expected)
        const d = referenceDefault(range!, ctx)
        expect(q.granularity, JSON.stringify(period)).toBe(expected.includes(d) ? d : expected[0])
      }
  })
})
