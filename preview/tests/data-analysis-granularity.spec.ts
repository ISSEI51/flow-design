import { expect, test } from "@playwright/test"
import { addDays } from "date-fns"
import { createElement } from "react"
import { renderToString } from "react-dom/server"

import { formatDate, fromDateString, makeDate, toDateString } from "../../registry/lib/date"
import {
  availableGranularities,
  buildBuckets,
  comparisonRange,
  countBuckets,
  defaultGranularity,
  granularityOrder,
  periodDays,
  reconcileGranularity,
  resolvePeriod,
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

// ------------------------------------------------------------------ 期間の日付の範囲
// 期間の開始日か終了日が Invalid Date、または扱う範囲（1〜9999 年）の外の日付の場合と、9999/12/31 までの期間（区間の単位の
// 終わりや次の区間の開始日が 10000 年になる）。変更前（71450a7）は、開始日が不正な場合と 9999 年 12 月を含む期間で、区間の
// 開始日を進める繰り返しが終わらず（buildBuckets はメモリ不足、countBuckets は終わらない）、終了日が不正な場合は区間を 0 個と
// して返していた。区間の関数は、区間を 1 つ進めるたびに期間の終了日と比べるため、終了日を読んだ回数が上限を超えたら例外にして、
// 繰り返しが終わらない場合も検品を止める。
const guardedRange = (from: Date, to: Date, limit = 10_000): DayRange => {
  let reads = 0
  return {
    from,
    get to() {
      if (++reads > limit) throw new Error(`期間の終了日を ${limit} 回より多く読んだ（区間の開始日を進める繰り返しが終わらない）`)
      return to
    },
  }
}
// 年を 0〜99 年も含めて設定した、ローカル時刻の 0 時の Date（makeDate は 1〜9999 年の外を作らない）
const anyYear = (year: number, month: number, day: number) => {
  const d = new Date(2000, 0, 1)
  d.setFullYear(year, month - 1, day)
  d.setHours(0, 0, 0, 0)
  return d
}

test.describe("Dates outside the supported range", () => {
  test("Invalid Date and dates outside years 1–9999 give a RangeError, and do not leave the bucket loop running", () => {
    const valid = makeDate(2026, 11, 1)!
    const invalid: [string, Date][] = [
      ["Invalid Date", new Date(Number.NaN)],
      ["10000-01-01", anyYear(10000, 1, 1)],
      ["0000-12-31", anyYear(0, 12, 31)],
    ]
    const failures: string[] = []
    const check = (label: string, f: () => unknown, expected: string) => {
      const r = outcome(f)
      if (!("error" in r) || r.error !== `RangeError: ${expected}`) failures.push(`${label}: expected RangeError: ${expected}, got ${JSON.stringify(r).slice(0, 200)}`)
    }
    for (const [name, bad] of invalid)
      for (const tz of [null, "Asia/Tokyo"]) {
        const c = contextOf(tz)
        for (const [side, range] of [["開始日", { from: bad, to: valid }], ["終了日", { from: valid, to: bad }]] as const) {
          const message = (fn: string) => `${fn}: 期間の${side}が不正です（1〜9999 年の有効な日付が必要です）`
          const label = `${side}=${name} tz=${tz}`
          for (const g of granularityOrder) {
            check(`${label} buildBuckets ${g}`, () => buildBuckets(guardedRange(range.from, range.to), g, c), message("buildBuckets"))
            check(`${label} countBuckets ${g}`, () => countBuckets(guardedRange(range.from, range.to), g, c), message("countBuckets"))
          }
          check(`${label} availableGranularities`, () => availableGranularities(guardedRange(range.from, range.to), c), message("availableGranularities"))
          check(`${label} defaultGranularity`, () => defaultGranularity(guardedRange(range.from, range.to), c), message("defaultGranularity"))
          for (const manual of [false, true])
            check(`${label} reconcileGranularity manual=${manual}`, () => reconcileGranularity({ current: "day", manual, range: guardedRange(range.from, range.to), context: c }), message("reconcileGranularity"))
        }
      }
    expect(failures).toEqual([])
  })

  test("periods that end on 9999/12/31 end the bucket loop, keep the buckets inside the period, and countBuckets matches buildBuckets", () => {
    const ranges: [string, string][] = [
      ["9999-12-31", "9999-12-31"],
      ["9999-12-01", "9999-12-31"],
      ["9999-11-15", "9999-12-20"],
      ["9998-02-10", "9999-12-31"],
    ]
    const failures: string[] = []
    for (const [fromText, toText] of ranges)
      for (const weekStartsOn of [null, 0, 3, 6] as const)
        for (const fiscal of [null, 4, 12])
          for (const g of granularityOrder.filter((x) => x !== "hour")) {
            const from = makeDate(...(fromText.split("-").map(Number) as [number, number, number]))!
            const to = makeDate(...(toText.split("-").map(Number) as [number, number, number]))!
            const c = contextOf(null, weekStartsOn, fiscal)
            const label = `${fromText}..${toText} week=${weekStartsOn} fy=${fiscal} ${g}`
            const built = outcome(() => buildBuckets(guardedRange(from, to), g, c))
            const counted = outcome(() => countBuckets(guardedRange(from, to), g, c))
            if (!("value" in built)) {
              failures.push(`${label}: buildBuckets ${JSON.stringify(built)}`)
              continue
            }
            const b = built.value
            if (JSON.stringify(counted) !== JSON.stringify({ value: b.length })) failures.push(`${label}: countBuckets ${JSON.stringify(counted)}, buildBuckets(...).length ${b.length}`)
            // 区間は期間の開始日から終了日まで、重ならず、すき間なく続く（10000 年の日付を含まない）
            const days = b.map((x) => [toDateString(x.from), toDateString(x.to)])
            const contiguous = b.every((x, i) => i === 0 || toDateString(addDays(b[i - 1].to, 1)) === toDateString(x.from))
            if (days[0]?.[0] !== fromText || days.at(-1)?.[1] !== toText || days.some(([f, t]) => !f || !t || t < f) || !contiguous) failures.push(`${label}: buckets ${JSON.stringify(days)}`)
          }
    expect(failures).toEqual([])
    // 例：月曜始まりの 9999/12 の週別は 5 区間。最後の週（9999/12/27〜）は 10000/01/02 までの週を期間の終了日で切った区間
    const weeks = buildBuckets(guardedRange(makeDate(9999, 12, 1)!, makeDate(9999, 12, 31)!), "week", contextOf(null))
    expect(weeks.map((x) => [toDateString(x.from), toDateString(x.to), x.partial])).toEqual([
      ["9999-12-01", "9999-12-05", true],
      ["9999-12-06", "9999-12-12", false],
      ["9999-12-13", "9999-12-19", false],
      ["9999-12-20", "9999-12-26", false],
      ["9999-12-27", "9999-12-31", true],
    ])
    expect(availableGranularities(guardedRange(makeDate(9999, 12, 25)!, makeDate(9999, 12, 31)!), contextOf(null))).toEqual(["day", "week"])
  })

  test("with a time zone, a period that ends on 9999/12/31 gives a RangeError that names the function; a period that ends on 9999/12/30 gives buckets", () => {
    // 区間の終わりの時刻（終了日の翌日の 0 時）が 10000/01/01 になり、日付として扱えないため
    const failures: string[] = []
    for (const tz of ["Asia/Tokyo", "America/New_York"])
      for (const [fromText, days] of [["9999-12-31", 1], ["9999-12-25", 7], ["9999-10-01", 92]] as const) {
        const range = rangeOf(fromText, days)
        const c = contextOf(tz)
        const expected = (fn: string) => `RangeError: ${fn}: タイムゾーンがある場合、期間の終了日は 9999/12/30 までです（区間の終わりの時刻が 10000/01/01 になるため）`
        const calls: [string, () => unknown][] = [
          ...granularityOrder.flatMap((g): [string, () => unknown][] => [
            [`buildBuckets ${g}`, () => buildBuckets(guardedRange(range.from, range.to), g, c)],
            [`countBuckets ${g}`, () => countBuckets(guardedRange(range.from, range.to), g, c)],
          ]),
          ["availableGranularities", () => availableGranularities(guardedRange(range.from, range.to), c)],
          ["defaultGranularity", () => defaultGranularity(guardedRange(range.from, range.to), c)],
          ["reconcileGranularity", () => reconcileGranularity({ current: "day", manual: true, range: guardedRange(range.from, range.to), context: c })],
        ]
        for (const [name, f] of calls) {
          const r = outcome(f)
          if (!("error" in r) || r.error !== expected(name.split(" ")[0])) failures.push(`${tz} ${fromText} +${days}d ${name}: ${JSON.stringify(r).slice(0, 200)}`)
        }
      }
    expect(failures).toEqual([])
    // 9999/12/30 で終わる期間は、最後の区間の終わりの時刻が 9999/12/31 の 0 時（Asia/Tokyo）
    const last = buildBuckets(guardedRange(makeDate(9999, 12, 24)!, makeDate(9999, 12, 30)!), "day", contextOf("Asia/Tokyo"))
    expect(last.length).toBe(7)
    expect(countBuckets(guardedRange(makeDate(9999, 12, 24)!, makeDate(9999, 12, 30)!), "day", contextOf("Asia/Tokyo"))).toBe(7)
    expect(new Date(last.at(-1)!.end!).toISOString()).toBe("9999-12-30T15:00:00.000Z")
    expect(availableGranularities(guardedRange(makeDate(9999, 12, 24)!, makeDate(9999, 12, 30)!), contextOf("Asia/Tokyo"))).toEqual(["hour", "day", "week"])
  })

  test("periods that start on 0001/01/01 keep the buckets inside the period, and countBuckets matches buildBuckets", () => {
    const failures: string[] = []
    for (const days of [1, 14, 100, 400])
      for (const weekStartsOn of [null, 0, 3, 6] as const)
        for (const fiscal of [null, 4, 12])
          for (const g of granularityOrder.filter((x) => x !== "hour")) {
            const range = rangeOf("0001-01-01", days)
            const c = contextOf(null, weekStartsOn, fiscal)
            const b = buildBuckets(guardedRange(range.from, range.to), g, c)
            const spans = b.map((x) => [toDateString(x.from), toDateString(x.to)])
            if (countBuckets(guardedRange(range.from, range.to), g, c) !== b.length || spans[0]?.[0] !== "0001-01-01" || spans.at(-1)?.[1] !== toDateString(range.to) || spans.some(([f, t]) => !f || !t))
              failures.push(`+${days}d week=${weekStartsOn} fy=${fiscal} ${g}: ${JSON.stringify(spans).slice(0, 200)}`)
            // 0 年に始まる週（0001/01/01 を含む週）の名前は、期間で切った区間の開始日（日付の文が空にならない）
            if (b.some((x) => x.fullLabel.startsWith("の") || x.label === "" || x.fullLabel === "")) failures.push(`+${days}d week=${weekStartsOn} fy=${fiscal} ${g}: labels ${JSON.stringify(b.map((x) => x.fullLabel)).slice(0, 200)}`)
          }
    expect(failures).toEqual([])
    const weeks = buildBuckets(rangeOf("0001-01-01", 14), "week", contextOf(null, 0))
    expect(weeks.map((x) => [toDateString(x.from), x.label, x.fullLabel, x.partial])).toEqual([
      ["0001-01-01", "1/1〜", `${formatDate(makeDate(1, 1, 1)!)}の週`, true],
      ["0001-01-07", "1/7〜", `${formatDate(makeDate(1, 1, 7)!)}の週`, false],
      ["0001-01-14", "1/14〜", `${formatDate(makeDate(1, 1, 14)!)}の週`, true],
    ])
  })

  test("with a time zone, periods in years 1 to 99 give buckets whose start is that day in the time zone", () => {
    // Date.UTC は 0〜99 年を 1900〜1999 年として扱う。変更の前は、0001/01/01 を 1901/01/01 の時差で探し、存在しない日付の RangeError になった
    const failures: string[] = []
    const localDate = (epoch: number, timeZone: string) => {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date(epoch))
      const get = (t: string) => Number(parts.find((p) => p.type === t)!.value)
      return `${get("year")}-${get("month")}-${get("day")}`
    }
    for (const tz of ["Asia/Tokyo", "America/New_York", "UTC"])
      for (const [start, days] of [["0001-01-01", 1], ["0001-01-01", 14], ["0050-06-15", 31], ["0099-12-25", 14]] as const)
        for (const g of granularityOrder) {
          if (g === "hour" && days > 7) continue
          const range = rangeOf(start, days)
          const c = contextOf(tz)
          const built = outcome(() => buildBuckets(guardedRange(range.from, range.to), g, c))
          const counted = outcome(() => countBuckets(guardedRange(range.from, range.to), g, c))
          const label = `${tz} ${start} +${days}d ${g}`
          if (!("value" in built)) {
            failures.push(`${label}: buildBuckets ${JSON.stringify(built)}`)
            continue
          }
          if (JSON.stringify(counted) !== JSON.stringify({ value: built.value.length })) failures.push(`${label}: countBuckets ${JSON.stringify(counted)}, buildBuckets(...).length ${built.value.length}`)
          for (const b of built.value) {
            const day = g === "hour" ? null : `${b.from.getFullYear()}-${b.from.getMonth() + 1}-${b.from.getDate()}`
            if (b.start === null || b.end === null || b.end <= b.start || (day !== null && localDate(b.start, tz) !== day)) failures.push(`${label}: bucket ${toDateString(b.from)} start ${b.start} end ${b.end}`)
          }
          if (g !== "hour" && !("value" in outcome(() => availableGranularities(guardedRange(range.from, range.to), c)))) failures.push(`${label}: availableGranularities ${JSON.stringify(outcome(() => availableGranularities(range, c)))}`)
        }
    expect(failures).toEqual([])
  })

  test("comparison and relative periods that would start before year 1 are invalid, and business-day comparisons of periods that end on 9999/12/31 end", () => {
    // 今日が 1 年の初めの場合、過去 7 日間などは 0 年に始まる。区間を作れないため、不正な期間にする
    const early = { today: makeDate(1, 1, 3)! }
    expect(resolvePeriod({ kind: "relative", id: "last-7-days" }, early)).toEqual({ status: "invalid", reason: "invalid-date" })
    expect(resolvePeriod({ kind: "relative", id: "last-month" }, early)).toEqual({ status: "invalid", reason: "invalid-date" })
    const thisMonth = resolvePeriod({ kind: "relative", id: "this-month" }, early)
    expect(thisMonth.status === "ready" && [toDateString(thisMonth.range.from), toDateString(thisMonth.range.to)]).toEqual(["0001-01-01", "0001-01-03"])
    // 比較期間が 0 年に始まる場合は out-of-range（変更の前は、0 年の期間を ready で返すか、例外になった）
    const businessCalendar = { isBusinessDay: (d: Date) => d.getDay() !== 0 && d.getDay() !== 6 }
    const failures: string[] = []
    for (const tz of [null, "Asia/Tokyo"]) {
      const context = { today: makeDate(1, 2, 1)!, ...(tz ? { timeZone: tz, asOf: makeDate(1, 2, 1)!.getTime() } : {}) }
      const period = resolvePeriod({ kind: "absolute", from: "0001-01-05", to: "0001-01-10" }, context)
      if (period.status !== "ready") throw new Error("period")
      for (const mode of ["previous-period", "previous-month", "previous-quarter", "previous-year"] as const)
        for (const basis of [undefined, "calendar", "elapsed-days", "weekday", "business-days", "point-in-time", "elapsed-time"] as const) {
          if (mode === "previous-period" && basis === "point-in-time") continue
          const r = outcome(() => comparisonRange({ period: { ...period, range: guardedRange(period.range.from, period.range.to) }, mode, basis, context, businessCalendar }))
          if (JSON.stringify(r) !== JSON.stringify({ value: { status: "invalid", reason: "out-of-range" } })) failures.push(`tz=${tz} ${mode} ${basis}: ${JSON.stringify(r).slice(0, 200)}`)
        }
      const year0 = new Date(2000, 0, 1)
      year0.setFullYear(0, 11, 20)
      year0.setHours(0, 0, 0, 0)
      const custom = outcome(() => comparisonRange({ period, mode: "custom", custom: { from: year0, to: addDays(year0, 5) }, context }))
      if (JSON.stringify(custom) !== JSON.stringify({ value: { status: "invalid", reason: "out-of-range" } })) failures.push(`tz=${tz} custom year 0: ${JSON.stringify(custom).slice(0, 200)}`)
    }
    // 製品が作った ready の期間で、開始日か終了日が Invalid Date、0 年、10000 年の場合：どの比較も out-of-range。
    // a7d2a97 の営業日の比較（前月、前四半期、前年）は、終了日が Invalid Date の場合に繰り返しが終わらなかった
    // （guardedRange が終了日を 10000 回読んだ時点で例外にして、検品を止める）
    const nov = resolvePeriod({ kind: "absolute", from: "2026-11-01", to: "2026-11-30" }, { today: makeDate(2026, 12, 14)! })
    if (nov.status !== "ready") throw new Error("period")
    const badDates = [["Invalid Date", new Date(NaN)], ["0000-12-31", anyYear(0, 12, 31)], ["10000-01-01", anyYear(10000, 1, 1)]] as const
    for (const [name, bad] of badDates)
      for (const side of ["from", "to"] as const)
        for (const mode of ["previous-period", "previous-month", "previous-quarter", "previous-year", "custom"] as const)
          for (const basis of [undefined, "calendar", "elapsed-days", "weekday", "business-days", "point-in-time", "elapsed-time"] as const) {
            if (mode === "previous-period" && basis === "point-in-time") continue
            const range = side === "from" ? guardedRange(bad, nov.range.to) : guardedRange(nov.range.from, bad)
            const custom = mode === "custom" ? { from: makeDate(2026, 10, 1)!, to: makeDate(2026, 10, 30)! } : undefined
            const ctx = { today: makeDate(2026, 12, 14)!, timeZone: "Asia/Tokyo", asOf: makeDate(2026, 12, 14)!.getTime() }
            const r = outcome(() => comparisonRange({ period: { ...nov, range }, mode, custom, basis, context: ctx, businessCalendar }))
            if (JSON.stringify(r) !== JSON.stringify({ value: { status: "invalid", reason: "out-of-range" } })) failures.push(`period ${side}=${name} ${mode} ${basis}: ${JSON.stringify(r).slice(0, 200)}`)
          }
    // 曜日をそろえる比較で、暦でずらした開始日（0002/01/01）よりさらに前にずらした開始日が 0 年になる場合も out-of-range
    // （a7d2a97 と main は、0000/12/26〜0001/12/26 を ready で返した）。1 年に始まる場合は ready
    for (const [from, to, expected] of [["0002-01-01", "0003-01-01", "out-of-range"], ["0003-01-01", "0004-01-01", "0001-12-26..0002-12-26"]] as const) {
      const ctx = { today: makeDate(4, 2, 1)! }
      const p = resolvePeriod({ kind: "absolute", from, to }, ctx)
      if (p.status !== "ready") throw new Error("period")
      const r = outcome(() => comparisonRange({ period: p, mode: "previous-year", basis: "weekday", context: ctx }))
      const got = "value" in r ? (r.value.status === "ready" ? `${toDateString(r.value.range.from)}..${toDateString(r.value.range.to)}` : r.value.status === "invalid" ? r.value.reason : r.value.status) : JSON.stringify(r)
      if (got !== expected) failures.push(`${from}..${to} previous-year weekday: ${got}`)
    }
    // 9999/12/31 で終わる期間の営業日の比較：営業日を数える繰り返しが終わる（変更の前は、翌日の 10000 年の日付で終わらなかった）
    const context = { today: makeDate(9999, 12, 31)! }
    const period = resolvePeriod({ kind: "absolute", from: "9999-12-20", to: "9999-12-31" }, context)
    if (period.status !== "ready") throw new Error("period")
    for (const mode of ["previous-period", "previous-month", "previous-year"] as const) {
      const r = outcome(() => comparisonRange({ period: { ...period, range: guardedRange(period.range.from, period.range.to) }, mode, basis: "business-days", context, businessCalendar }))
      if (!("value" in r)) failures.push(`9999-12-20..31 ${mode} business-days: ${JSON.stringify(r).slice(0, 200)}`)
    }
    // 営業日を探す範囲の終わり（比較期間の開始日 + 日数 × 3 + 31 日）が 10000 年になる期間でも、2025 年の同じ長さの期間と同じ結果
    // （分析の対象と重なるため overlap）。変更の前は、範囲の終わりの日付を空の文字列として比べ、営業日 0 日の ready（truncated）を返した
    for (const len of [366, 401])
      for (const mode of ["previous-month", "previous-quarter"] as const) {
        const results = [["2025-06-01", makeDate(2027, 1, 31)!], ["9997-06-01", makeDate(9999, 12, 30)!]].map(([from, today]) => {
          const start = fromDateString(from as string)!
          const ctx = { today: today as Date }
          const p = resolvePeriod({ kind: "absolute", from: from as string, to: toDateString(addDays(start, len - 1)) }, ctx)
          if (p.status !== "ready") throw new Error("period")
          const r = outcome(() => comparisonRange({ period: p, mode, basis: "business-days", context: ctx, businessCalendar }))
          return "value" in r && r.value.status === "invalid" ? `invalid ${r.value.reason}` : JSON.stringify(r).slice(0, 200)
        })
        if (results[0] !== "invalid overlap" || results[1] !== results[0]) failures.push(`+${len}d ${mode} business-days: 2025=${results[0]} 9997=${results[1]}`)
      }
    expect(failures).toEqual([])
  })
})
