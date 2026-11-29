// Pages の共通の基盤：日付の計算（プレビュー専用）。
// 模擬のサービスは、日付だけの値を "YYYY-MM-DD" の文字列（DateString）で持ち、受け渡しもこの形式で行う
// （registry/lib/date.ts の規則と同じ。Date を toISOString() で送ると、UTC に変換されて前日になることがある）。
// 日数の計算は、ブラウザのタイムゾーンに依存しないよう、UTC の日付の番号（1970-01-01 からの日数）で行う。
// 業務の時刻（エポックからのミリ秒）から日付を求めるときは、必ず集計のタイムゾーンを渡す（dateStringIn）。

import type { DateString } from "@/lib/date"

const DAY_MS = 86_400_000
const pad = (n: number, len = 2) => String(n).padStart(len, "0")

/** "YYYY-MM-DD" を、1970-01-01 からの日数にする。形式が違う値と存在しない日付は RangeError */
export function dayNumber(day: DateString): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!m) throw new RangeError(`dayNumber: 日付の形式が正しくありません（${day}）`)
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const ms = Date.UTC(y, mo - 1, d)
  const back = new Date(ms)
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) throw new RangeError(`dayNumber: 存在しない日付です（${day}）`)
  return Math.round(ms / DAY_MS)
}

/** 1970-01-01 からの日数を "YYYY-MM-DD" にする */
export function dayString(n: number): DateString {
  const d = new Date(n * DAY_MS)
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

export const addDays = (day: DateString, n: number): DateString => dayString(dayNumber(day) + n)

/** 日数の差（to − from）。同じ日は 0 */
export const diffDays = (from: DateString, to: DateString) => dayNumber(to) - dayNumber(from)

/** その日を含む月の初日 */
export const startOfMonth = (day: DateString): DateString => `${day.slice(0, 7)}-01`

/** その日を含む月の末日 */
export function endOfMonth(day: DateString): DateString {
  const y = Number(day.slice(0, 4))
  const m = Number(day.slice(5, 7))
  return `${day.slice(0, 7)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`
}

/** その日を含む月から n か月ずらした月の、初日（"YYYY-MM-01"）。日は引き継がない（date-fns の addMonths とは異なる） */
export function startOfMonthAfter(day: DateString, n: number): DateString {
  const y = Number(day.slice(0, 4))
  const m = Number(day.slice(5, 7)) - 1 + n
  const d = new Date(Date.UTC(y + Math.floor(m / 12), ((m % 12) + 12) % 12, 1))
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-01`
}

/** "YYYY-MM"（目標などの月のキー） */
export const monthKey = (day: DateString) => day.slice(0, 7)

const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(timeZone: string) {
  let f = formatters.get(timeZone)
  if (!f) {
    try {
      f = new Intl.DateTimeFormat("en-US", {
        timeZone,
        calendar: "gregory",
        numberingSystem: "latn",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        hourCycle: "h23",
      })
    } catch {
      throw new RangeError(`不正なタイムゾーンです（${timeZone}）`)
    }
    formatters.set(timeZone, f)
  }
  return f
}

function zonedParts(epochMs: number, timeZone: string) {
  if (!Number.isFinite(epochMs)) throw new RangeError("時刻が有限の数ではありません")
  const parts = formatter(timeZone).formatToParts(new Date(epochMs))
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value)
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") }
}

/** 時刻（エポックからのミリ秒）の、指定したタイムゾーンでの日付 */
export function dateStringIn(timeZone: string, epochMs: number): DateString {
  const p = zonedParts(epochMs, timeZone)
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`
}

/** 時刻の、指定したタイムゾーンでの 0 時からの分（0〜1439）。業務時間の経過の計算に使う */
export function minutesOfDayIn(timeZone: string, epochMs: number): number {
  const p = zonedParts(epochMs, timeZone)
  return p.hour * 60 + p.minute
}

/**
 * 指定したタイムゾーンの、その日の 0 時の時刻（エポックからのミリ秒）。
 * 夏時間で 0 時が存在しない日は、その日の最初の時刻を返す。UTC との差を、日付が一致するまで調べて求める。
 */
export function zonedStartOfDay(timeZone: string, day: DateString): number {
  const base = dayNumber(day) * DAY_MS
  // UTC との差は −12 時間〜+14 時間。候補の時刻の前後 1 日を、分の単位で確かめる。
  let lo = base - 14 * 3_600_000
  let hi = base + 12 * 3_600_000
  // lo はその日より前、hi はその日以降になるようにしてから、境界を二分探索する。
  while (dateStringIn(timeZone, lo) >= day) lo -= DAY_MS
  while (dateStringIn(timeZone, hi) < day) hi += DAY_MS
  while (hi - lo > 60_000) {
    const mid = lo + Math.floor((hi - lo) / 2 / 60_000) * 60_000
    if (dateStringIn(timeZone, mid) < day) lo = mid
    else hi = mid
  }
  return hi
}

/** タイムゾーンの名前が有効か */
export function isValidTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== "string" || !timeZone) return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone })
    return true
  } catch {
    return false
  }
}

export const isDateString = (v: unknown): v is DateString => {
  if (typeof v !== "string") return false
  try {
    dayNumber(v)
    return true
  } catch {
    return false
  }
}
