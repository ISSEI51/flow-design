import { TableNoValue } from "@/components/ui/table"
import { dateText, fmt, type DetailColumn } from "@/pages/analytics/analytics-format"

import { metricCatalog, planName, regionLabels, termLabels, type MetricDetailPage, type MetricDetailQuery, type MetricId } from "../.."
import { planLabel, regionLabel, type AnalyticsLocale } from "./analytics-data"

// 明細の表の列（プレビュー専用）。指標ごとに、行の金額と日付の意味が変わる（契約の月額、期間の売上、解約の発効日など）。
// 件数の指標（1 行が 1 件）は、金額の列を置かない。

type DetailRow = MetricDetailPage["rows"][number]
export type DetailSortKey = NonNullable<MetricDetailQuery["sort"]>["key"]

const amountHeader: Partial<Record<MetricId, string>> = {
  mrr: "月額",
  revenue: "期間の売上",
  "gross-profit": "期間の粗利",
  "gross-margin": "期間の粗利",
  "churned-mrr": "解約の直前の月額",
}

const dateHeader = (metric: MetricId) => {
  if (metric.startsWith("new-")) return "開始日"
  if (metric.startsWith("churned-") || metric.endsWith("churn-rate")) return "解約日"
  return "契約の開始日"
}

/** 行の金額があるか（件数の指標は 1 行が 1 件で、金額を持たない） */
export const hasAmount = (metric: MetricId) => metric in amountHeader

export function detailColumnsFor(metric: MetricId, locale: AnalyticsLocale = "ja"): DetailColumn<DetailRow, DetailSortKey>[] {
  const en = locale === "en"
  const yen = en ? { style: "currency" as const, currency: "JPY", locale: "en-US", notation: "standard" as const } : { style: "currency" as const, unit: "円", notation: "standard" as const }
  const customerMetric = metricCatalog[metric].detail === "customer"
  // 狭い画面でも、指標に関わる金額と日付が先に見えるよう、会社名の次に置く
  return [
    { id: "name", header: en ? "Company" : "会社名", cell: (r) => r.customerName, sortKey: "customerName" },
    ...(hasAmount(metric) ? [{ id: "amount", header: en ? ({ mrr: "Monthly amount", revenue: "Revenue in period", "gross-profit": "Gross profit", "gross-margin": "Gross profit", "churned-mrr": "Monthly amount before churn" } as Record<string, string>)[metric] : amountHeader[metric]!, align: "right" as const, cell: (r: DetailRow) => fmt(r.amount, yen), sortKey: "amount" as const, sortDescFirst: true, nowrap: true }] : []),
    { id: "date", header: en ? metric.startsWith("new-") ? "Start date" : metric.startsWith("churned-") || metric.endsWith("churn-rate") ? "Churn date" : "Contract start date" : dateHeader(metric), cell: (r) => (r.date ? dateText(r.date, locale) : <TableNoValue label={en ? "No data" : "データなし"} />), sortKey: "date", sortDescFirst: true, nowrap: true },
    // 顧客の単位の明細で、複数の契約が該当する行は、プランと契約期間を 1 つに決められない（「複数」）
    { id: "plan", header: en ? "Plan" : "プラン", cell: (r) => (r.planId ? en ? planLabel(r.planId, locale) : planName(r.planId) : customerMetric ? en ? "Multiple" : "複数" : <TableNoValue label={en ? "No data" : "データなし"} />), nowrap: true },
    { id: "term", header: en ? "Contract term" : "契約期間", cell: (r) => (r.term ? en ? ({ monthly: "Monthly", annual: "1 year", "multi-year": "3 years" } as const)[r.term] : termLabels[r.term] : customerMetric ? en ? "Multiple" : "複数" : <TableNoValue label={en ? "No data" : "データなし"} />), nowrap: true },
    { id: "region", header: en ? "Region" : "地域", cell: (r) => en ? regionLabel(r.region, locale) : regionLabels[r.region], nowrap: true },
    { id: "owner", header: en ? "Owner" : "担当者", cell: (r) => r.ownerName ?? (en ? "Unassigned" : "未設定"), nowrap: true },
  ]
}

/** 上位の明細の並び順。金額の指標は金額の大きい順、件数の指標は日付の新しい順 */
export const detailSortFor = (metric: MetricId): { key: DetailSortKey; desc: boolean } => (hasAmount(metric) ? { key: "amount", desc: true } : { key: "date", desc: true })
