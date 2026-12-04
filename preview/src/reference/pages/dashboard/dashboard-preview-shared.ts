// Dashboard の個別のプレビューが共有する、表示の変換（プレビュー専用。Registry には含めない）。
// 模擬の API の応答（指標の ID、条件、日付の文字列）を、Registry の Page の props（文と表示の形式）にする。

import { fromDateString, type DateString } from "@/lib/date"
import type { ComparisonMode, ComparisonRange } from "@/patterns/analysis-period"
import type { MetricFormat } from "@/patterns/metric-format"

import { metricCatalog, planName as metricPlanName, regionLabels, type AnalysisParams, type MetricFilters, type MetricId, type PlanId, type Region } from "../.."

export const yenFormat: MetricFormat = { style: "currency", unit: "円" }
export const ratioFormat: MetricFormat = { style: "ratio", maximumFractionDigits: 1, minimumFractionDigits: 1 }
const englishRegions: Record<Region, string> = {
  "hokkaido-tohoku": "Hokkaido / Tohoku", kanto: "Kanto", chubu: "Chubu", kinki: "Kinki",
  "chugoku-shikoku": "Chugoku / Shikoku", "kyushu-okinawa": "Kyushu / Okinawa",
}
const englishPlans: Record<PlanId, string> = { light: "Light", standard: "Standard", enterprise: "Enterprise" }
export const regionName = (id: Region, locale: "ja" | "en" = "ja") => locale === "en" ? englishRegions[id] : regionLabels[id]
export const planDisplayName = (id: PlanId, locale: "ja" | "en" = "ja") => locale === "en" ? englishPlans[id] : metricPlanName(id)

/** 指標の単位から、表示の形式を決める */
export function formatOf(metric: MetricId): MetricFormat {
  const unit = metricCatalog[metric].unit
  if (unit === "円") return yenFormat
  if (unit === "%") return ratioFormat
  return { unit }
}

const pad = (n: number) => String(n).padStart(2, "0")

/** "2026-11-25" → "11/25" */
export function monthDay(day: DateString): string {
  const d = fromDateString(day)
  return d ? `${d.getMonth() + 1}/${d.getDate()}` : day
}

/** "2026-11-25" → "2026/11/25" */
export function fullDay(day: DateString): string {
  const d = fromDateString(day)
  return d ? `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}` : day
}

/** 時刻（模擬の時計の ms）を、組織のタイムゾーンで「2026/11/25 10:00」にする */
export function dateTime(epochMs: number, timeZone: string, locale: "ja" | "en" = "ja"): string {
  const parts = new Intl.DateTimeFormat(locale === "en" ? "en-US" : "ja-JP", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(epochMs))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  return locale === "en" ? `${get("month")}/${get("day")}/${get("year")} ${get("hour")}:${get("minute")}` : `${get("year")}/${get("month")}/${get("day")} ${get("hour")}:${get("minute")}`
}

/** 時刻を「10:00」にする */
export function clockTime(epochMs: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("ja-JP", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(epochMs))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  return `${Number(get("hour"))}:${get("minute")}`
}

export const comparisonShort: Record<ComparisonMode, string> = {
  none: "",
  "previous-period": "前期間比",
  "previous-month": "前月比",
  "previous-quarter": "前四半期比",
  "previous-year": "前年同期比",
  custom: "比較期間比",
}
export const baselineShort: Record<ComparisonMode, string> = {
  none: "",
  "previous-period": "前期間",
  "previous-month": "前月",
  "previous-quarter": "前四半期",
  "previous-year": "前年同期",
  custom: "比較期間",
}

/** 比較が公平でない場合に、増減の代わりに示す理由 */
export const unfairReason = (c: ComparisonRange | null | undefined) => (c && c.status === "ready" && !c.fair ? c.reason : null)

/**
 * 指標ごとに示す、短い理由。比較の条件の下（ComparisonSelect）に全文を示すため、指標ごとに同じ長い文を繰り返さない。
 * 理由の判定は Registry の comparisonRange の結果（fair）のまま変えない
 */
export const shortUnfairReason = (c: ComparisonRange | null | undefined) => {
  const reason = unfairReason(c)
  if (reason === null) return null
  return reason.startsWith("今日のデータは集計の途中") ? "今日は集計の途中のため" : reason
}

/**
 * 集計に実際に使った条件を、移動先の条件（AnalysisParams の絞り込み）にする。
 * 移動先の条件の担当者（ownerIds）は利用者の ID だけを受け付け、担当者が未設定（"unassigned"）を表せない。
 * Dashboard は担当者の条件を使わないため問題にならないが、担当者の条件を使う画面で使う場合は、未設定を含む条件を渡せないことに注意する
 * （条件が広がる。Integration Review で route の条件を判断する）
 */
export function filterParams(filters: MetricFilters): Pick<AnalysisParams, "regions" | "plans" | "terms" | "ownerIds"> {
  return {
    ...(filters.regions.length ? { regions: [...filters.regions] } : {}),
    ...(filters.plans.length ? { plans: [...filters.plans] } : {}),
    ...(filters.terms.length ? { terms: [...filters.terms] } : {}),
    ...(filters.ownerIds.length ? { ownerIds: filters.ownerIds.filter((o): o is Exclude<typeof o, "unassigned"> => o !== "unassigned") } : {}),
  }
}

/** 条件の文（「関東・スタンダード」）。条件がなければ空 */
export function describeFilters(filters: { regions: Region[]; plans: PlanId[] }, planName: (id: PlanId) => string, locale: "ja" | "en" = "ja"): string {
  return [...filters.regions.map((r) => regionName(r, locale)), ...filters.plans.map((id) => locale === "en" ? planDisplayName(id, locale) : planName(id))].join(locale === "en" ? ", " : "・")
}
