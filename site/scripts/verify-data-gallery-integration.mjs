import { strict as assert } from "node:assert"
import { resolve } from "node:path"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"
import react from "@vitejs/plugin-react"

const vite = await createServer({
  configFile: false,
  root: process.cwd(),
  plugins: [react()],
  resolve: { alias: { "@": resolve("registry") } },
  server: { middlewareMode: true, hmr: false, ws: false },
})
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props))
const checks = {}
try {
  const { PreviewLocaleProvider } = await vite.ssrLoadModule("/preview/src/preview-locale.tsx")
  const { useAnalysisQuery } = await vite.ssrLoadModule("/preview/src/pages/data-analysis/analysis-query-locale.ts")
  const { GranularitySelect } = await vite.ssrLoadModule("/preview/src/pages/data-analysis/analysis-controls-locale.ts")
  const { AnalysisPeriodFilter, ComparisonSelect } = await vite.ssrLoadModule("/registry/patterns/analysis-controls.tsx")
  const { AnalysisRegion } = await vite.ssrLoadModule("/preview/src/pages/data-analysis/analysis-region.tsx")
  const { MetricDefinition } = await vite.ssrLoadModule("/preview/src/pages/data-analysis/analysis-metric.tsx")
  const { BulkResultAlert, BulkRunStatus } = await vite.ssrLoadModule("/registry/patterns/bulk-actions.tsx")
  const { comparisonRange, resolvePeriod } = await vite.ssrLoadModule("/registry/patterns/analysis-period.ts")
  const h = React.createElement
  const localized = (locale, component, props) => render(PreviewLocaleProvider, { locale, children: h(component, props) })
  const context = { today: new Date(2026, 9, 25), weekStartsOn: 1, timeZone: "Asia/Tokyo" }
  function QueryProbe({ locale }) {
    const q = useAnalysisQuery({
      locale,
      defaultQuery: { period: { kind: "relative", id: "this-month" }, comparison: "previous-month", filters: {} },
      initialQuery: { period: { kind: "relative", id: "invalid" }, comparison: "invalid", granularity: "hour", granularityMode: "manual" },
      context,
      allowedGranularities: ["month"],
    })
    return h("output", null, JSON.stringify({ notice: q.notice, granularity: q.query.granularity, comparison: q.query.comparison, periodStatus: q.period.status }))
  }
  const queryJa = render(QueryProbe, { locale: "ja" })
  const queryEn = render(QueryProbe, { locale: "en" })
  assert.match(queryJa, /指定された期間/)
  assert.match(queryJa, /指定された比較/)
  assert.match(queryEn, /requested period is invalid/)
  assert.match(queryEn, /requested comparison is invalid/)
  assert.match(queryEn, /requested hour granularity is unavailable/)
  assert.match(queryEn, /&quot;granularity&quot;:&quot;month&quot;/)
  checks.restoredQuery = true

  const period = { kind: "relative", id: "this-month" }
  const common = { value: period, onValueChange() {}, context, presets: ["this-month", "last-month"], resolved: resolvePeriod(period, context) }
  const periodJa = render(AnalysisPeriodFilter, common)
  const periodEn = render(AnalysisPeriodFilter, { ...common, locale: "en-US" })
  assert.match(periodJa, /期間/)
  assert.match(periodEn, /Period/)
  const granJa = render(GranularitySelect, { value: "month", options: ["month"], onValueChange() {} })
  const granEn = render(GranularitySelect, { value: "month", options: ["month"], locale: "en-US", onValueChange() {} })
  assert.match(granJa, /集計単位/)
  assert.match(granEn, /Interval/)
  const comp = comparisonRange({ period: { status: "ready", range: { from: new Date(2026, 9, 1), to: new Date(2026, 9, 25) }, partial: true }, mode: "none", context })
  const compJa = render(ComparisonSelect, { value: "none", options: ["none", "previous-month"], comparison: comp, onValueChange() {} })
  const compEn = render(ComparisonSelect, { value: "none", options: ["none", "previous-month"], comparison: comp, locale: "en-US", onValueChange() {} })
  assert.match(compJa, /比較/)
  assert.match(compEn, /Compare with/)
  checks.periodComparisonGranularity = true

  const regionProps = { title: "Status", status: "error", error: { title: "主要な指標を取得できませんでした", onRetry() {} }, children: "Data" }
  const regionJa = localized("ja", AnalysisRegion, regionProps)
  const regionEn = localized("en", AnalysisRegion, regionProps)
  assert.match(regionJa, /主要な指標を取得できませんでした/)
  assert.match(regionJa, /再試行/)
  assert.match(regionEn, /Could not retrieve the primary metrics/)
  assert.match(regionEn, /Retry/)
  assert.match(localized("en", AnalysisRegion, { title: "Status", status: "refreshing", staleLabel: "October", children: "Data" }), /Refreshing/)
  checks.regionRetryRefresh = true

  const metricJa = localized("ja", MetricDefinition, { label: "MRR", exact: "¥1,000", children: "Definition" })
  const metricEn = localized("en", MetricDefinition, { label: "MRR", exact: "¥1,000", children: "Definition" })
  assert.match(metricJa, /MRRの定義/)
  assert.match(metricEn, /Definition of MRR/)
  checks.metricDefinition = true

  const integrity = { missing: 0, duplicates: 0, unexpected: 0, invalid: 0, confirmedCount: 3, unreported: 0, overReported: 0, unexpectedIds: [], expectedCount: 3, countChanged: false, reconciled: true, complete: true }
  const summary = { action: "Change assignee", target: { kind: "ids", ids: ["a", "b", "c"] }, payload: null, succeeded: [{ id: "a", outcome: "succeeded" }], failed: [{ id: "b", outcome: "failed", message: "権限がありません", retryable: true }], unknown: [{ id: "c", outcome: "unknown" }], requestError: null, integrity }
  const props = { summary, getItemLabel: (id) => id, onRetryFailed() {}, onCheckLatest() {}, onDismiss() {} }
  const bulkJa = render(BulkResultAlert, props)
  const bulkEn = render(BulkResultAlert, { ...props, locale: "en", formatMessage: (message) => message === "権限がありません" ? "Permission denied" : message })
  assert.match(bulkJa, /結果が不明/)
  assert.match(bulkEn, /Unknown/)
  assert.match(bulkEn, /Permission denied/)
  assert.match(bulkEn, /Retry/)
  const unknown = render(BulkResultAlert, { ...props, locale: "en", summary: { ...summary, succeeded: [], failed: [], unknown: [], requestError: { outcome: "unknown", message: "通信が切断されました" } }, formatMessage: () => "Connection lost" })
  assert.match(unknown, /Could not confirm the result/)
  assert.match(unknown, /Connection lost/)
  assert.match(unknown, /Check status/)
  assert.doesNotMatch(unknown, /Retry/)
  const runningJa = render(BulkRunStatus, { action: "Change assignee", count: 3, progress: { done: 1, total: 3 } })
  const runningEn = render(BulkRunStatus, { action: "Change assignee", count: 3, progress: { done: 1, total: 3 }, locale: "en" })
  assert.match(runningJa, /件/)
  assert.match(runningEn, /3 items/)
  checks.bulkPartialUnknownRunning = true
  console.log(JSON.stringify(checks, null, 2))
} finally {
  await vite.close()
}
