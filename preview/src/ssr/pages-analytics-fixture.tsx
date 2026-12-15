import { TooltipProvider } from "@/components/ui/tooltip"
import { comparisonRange, resolvePeriod, type PeriodContext } from "@/patterns/analysis-period"
import { useAnalysisQuery, useCrossFilter } from "@/patterns/analysis-query"
import { AnalysisOverview } from "@/pages/analytics/analysis-overview"
import type { AnalyticsFilterField, AnalyticsMetricSpec, RegionState } from "@/pages/analytics/analytics-format"
import { ComparisonReport } from "@/pages/analytics/comparison-report"
import { DrillDownDetail } from "@/pages/analytics/drill-down-detail"

import { AnalysisOverviewPreview } from "../reference/pages/analytics/analytics-preview"

// Analytics の Pages の、SSR と Hydration の検品用の画面。
// 1. Registry の 3 つの Page を、固定の props（固定の今日、固定の値、読み込み中、失敗）で描画する（製品が SSR で使う形）
// 2. 個別のプレビューの枠：サーバーでは、セッションとデータを取得しない（最初の描画は、保護された情報を含まない）
// サーバーとブラウザで、同じ結果にならなければならない（今日と集計の時刻は固定の値。実行した日時に依存しない）。

type F = { plans: string[]; regions: string[] }
const context: PeriodContext = { today: new Date(2026, 10, 25), weekStartsOn: 1, fiscalYearStartMonth: 4, timeZone: "Asia/Tokyo", asOf: Date.UTC(2026, 10, 25, 1) }
const fields: AnalyticsFilterField<keyof F & string>[] = [
  { key: "plans", label: "プラン", placement: "primary", options: [{ value: "a", label: "プラン A" }] },
  { key: "regions", label: "地域", placement: "more", options: [{ value: "r1", label: "地域 1" }] },
]
const rate: AnalyticsMetricSpec<"rate" | "count"> = { id: "rate", label: "解約率", format: { style: "ratio", maximumFractionDigits: 1, minimumFractionDigits: 1 }, kind: "ratio", direction: "decrease", definition: "期間に解約した数 ÷ 期首の数", detailUnit: "顧客" }
const count: AnalyticsMetricSpec<"rate" | "count"> = { id: "count", label: "解約した企業", format: { unit: "社" }, kind: "cumulative", direction: "decrease", definition: "期間に解約した数", detailUnit: "顧客" }
const applied = { range: { from: "2026-10-01", to: "2026-10-31" }, filters: { plans: [], regions: [] } }
const loading = <T,>(): RegionState<T> => ({ status: "loading", data: undefined, reload: () => {} })
const failed = <T,>(): RegionState<T> => ({ status: "error", data: undefined, reload: () => {}, failure: { title: "取得できませんでした", retry: true } })
const link = () => ({ href: "#/x", onClick: () => {} })
type Row = { key: string; name: string; amount: number }

function Pages() {
  const analysis = useAnalysisQuery<F>({ defaultQuery: { period: { kind: "relative", id: "last-month" }, comparison: "previous-month", filters: { plans: [], regions: [] } }, context, allowedGranularities: ["day", "week", "month", "quarter", "year"] })
  const cross = useCrossFilter({ resetKey: "ssr" })
  const period = resolvePeriod({ kind: "relative", id: "last-month" }, context)
  const cmp = period.status === "ready" ? comparisonRange({ period, mode: "previous-month", context }) : analysis.comparison
  const common = { analysis, context, periodPresets: ["last-month", "this-month"] as const, comparisonOptions: ["previous-month", "none"] as const, granularityOptions: ["day", "week", "month"] as const, filterFields: fields, metrics: [rate, count], metric: "rate" as const, onMetricChange: () => {}, dimensions: [{ value: "plan" as const, label: "プラン" }], dimension: "plan" as const, onDimensionChange: () => {}, view: "chart" as const, onViewChange: () => {}, freshness: { asOf: context.asOf!, timeZone: "Asia/Tokyo" }, drillLink: link }
  return (
    <div data-testid="ssr-analytics-pages">
      <AnalysisOverview<"rate" | "count", F, "plan", Row>
        {...common}
        title="解約の分析"
        crossFilter={cross}
        summary={{ status: "ready", data: { applied, values: { rate: 0.012, count: 7 }, baseline: { rate: 0.02, count: null }, comparisons: { default: cmp, point: cmp } }, reload: () => {} }}
        trend={{ status: "ready", data: { applied, metric: "rate", granularity: "week", points: [{ key: "2026-10-01", label: "10/1", fullLabel: "2026/10/01の週", from: "2026-10-01", to: "2026-10-04", status: "complete", partial: true, value: 0.004 }] }, reload: () => {} }}
        breakdown={failed()}
        details={loading()}
        detailColumns={[{ id: "name", header: "会社名", cell: (r: Row) => r.name }]}
        detailRowKey={(r) => r.key}
        detailOrder="解約日の新しい順"
      />
      <ComparisonReport<"rate" | "count", F, "plan">
        {...common}
        title="期間の比較"
        target={{ enabled: false, available: false, reason: "目標は月ごとに設定されています。", onChange: () => {} }}
        summary={{ status: "ready", data: { applied, rows: [{ metric: "rate", current: 0.012, baseline: 0.02, comparison: cmp }, { metric: "count", current: 7, baseline: 0, comparison: cmp }] }, reload: () => {} }}
        series={loading()}
        breakdown={loading()}
      />
      <DrillDownDetail<Row, "name", F>
        metric={count}
        // 集計の時刻は、期間が集計の時刻の日付まで続く場合だけ示す。組織のタイムゾーンで示すことを確かめるため、今日を含む期間にする
        conditions={{ range: { from: "2026-11-01", to: "2026-11-25" }, filters: applied.filters, member: { dimensionLabel: "プラン", labels: ["プラン A"] } }}
        filterFields={fields}
        freshness={{ asOf: context.asOf!, timeZone: "Asia/Tokyo" }}
        back={{ label: "解約の分析", ...link() }}
        result={{ status: "ready", data: { rows: [{ key: "c1", name: "架空の会社", amount: 1 }], total: 1, pageIndex: 0, hiddenCount: 2, value: 3, base: null, conflict: false, search: "", size: 25 }, reload: () => {} }}
        columns={[{ id: "name", header: "会社名", cell: (r: Row) => r.name, sortKey: "name" }]}
        rowKey={(r) => r.key}
        rowName={(r) => r.name}
        search={{ value: "", onChange: () => {}, label: "会社名で検索", placeholder: "会社名で検索" }}
        sort={{ key: null, desc: false, onChange: () => {} }}
        page={{ index: 0, size: 25, sizeOptions: [25, 50], onChange: () => {} }}
        open={{ key: null, onOpen: () => {}, onClose: () => {} }}
        renderDetail={() => null}
      />
    </div>
  )
}

// Drill-down Detail の、明細の件数と指標の値の説明（期間の合計の指標で、値が明細の件数と同じ数の場合）。
// 件数の指標は、件数と同じ値を文で繰り返さない。金額の指標は、同じ数でも値を示す（件数から値は分からない）
const sales: AnalyticsMetricSpec<"sales"> = { id: "sales", label: "売上", format: { style: "currency", unit: "円" }, kind: "cumulative", direction: "increase", definition: "期間の売上の合計", detailUnit: "契約" }

export function DrillPopulationFixture({ metric }: { metric: "count" | "sales" }) {
  return (
    <TooltipProvider>
      <DrillDownDetail<Row, "name", F>
        metric={metric === "count" ? count : sales}
        conditions={{ range: applied.range, filters: applied.filters, member: null }}
        filterFields={fields}
        freshness={{ asOf: context.asOf!, timeZone: "Asia/Tokyo" }}
        back={{ label: "解約の分析", ...link() }}
        result={{ status: "ready", data: { rows: [{ key: "c1", name: "架空の会社", amount: 1 }], total: 30, pageIndex: 0, hiddenCount: 0, value: 30, base: null, conflict: false, search: "", size: 25 }, reload: () => {} }}
        columns={[{ id: "name", header: "会社名", cell: (r: Row) => r.name, sortKey: "name" }]}
        rowKey={(r) => r.key}
        rowName={(r) => r.name}
        search={{ value: "", onChange: () => {}, label: "会社名で検索", placeholder: "会社名で検索" }}
        sort={{ key: null, desc: false, onChange: () => {} }}
        page={{ index: 0, size: 25, sizeOptions: [25, 50], onChange: () => {} }}
        open={{ key: null, onOpen: () => {}, onClose: () => {} }}
        renderDetail={() => null}
      />
    </TooltipProvider>
  )
}

export function PagesAnalyticsSsrFixture() {
  return (
    <TooltipProvider>
      <Pages />
      <AnalysisOverviewPreview />
    </TooltipProvider>
  )
}
