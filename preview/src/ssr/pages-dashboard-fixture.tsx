import { TooltipProvider } from "@/components/ui/tooltip"
import { resolvePeriod, comparisonRange, type PeriodContext } from "@/patterns/analysis-period"
import { OperationalDashboard } from "@/pages/dashboard/operational-dashboard"
import { StrategicDashboard, type StrategicMetric } from "@/pages/dashboard/strategic-dashboard"

// Dashboard の Registry の Page の、SSR と Hydration の検品用の画面。Registry の Page を、固定の props で描画する。
// サーバーでは window、document、navigator がない。描画の結果は、サーバーとブラウザで同じでなければならない。
// 1. 最初の読み込みの状態（データを持たない。サーバーでセッションとデータを取得しない場合の最初の描画）
// 2. 取得済みの状態（製品がサーバーで取得したデータを渡した場合）。値は検品のための固定の値で、業務の値ではない

const context: PeriodContext = { today: new Date(2026, 10, 25), weekStartsOn: 1, fiscalYearStartMonth: 4, timeZone: "Asia/Tokyo" }
const resolved = resolvePeriod({ kind: "relative", id: "last-month" }, context)
const cmp = resolved.status === "ready" ? comparisonRange({ period: resolved, mode: "previous-month", context }) : ({ status: "none" } as const)
const noop = () => {}
const yen = { style: "currency" as const, unit: "円" }

const conditions = {
  period: { kind: "relative" as const, id: "last-month" as const },
  resolved,
  presets: ["this-month", "last-month"] as const,
  onPeriodChange: noop,
  comparison: "previous-month" as const,
  comparisonRange: cmp,
  comparisonOptions: ["previous-month", "none"] as const,
  onComparisonChange: noop,
  context,
}
const trendControls = { metric: "mrr", metricOptions: [{ value: "mrr", label: "MRR" }], onMetricChange: noop, granularity: "day" as const, granularities: ["day", "week"] as const, onGranularityChange: noop }
const metric = (id: string, label: string, value: number | null): StrategicMetric => ({ id, label, value, format: yen, kind: "point", direction: "increase", comparison: { label: "前月比", baseline: 900, baselineLabel: "9/30時点 900円", incomparableReason: null } })

function StrategicLoading() {
  const loading = { status: "loading" as const, data: undefined }
  return <StrategicDashboard conditions={conditions} overview={loading} trend={loading} trendControls={trendControls} bridge={loading} breakdowns={[{ id: "plan", title: "プラン別", dimensionLabel: "プラン", region: loading }]} />
}

function StrategicReady() {
  const ready = <T,>(data: T) => ({ status: "ready" as const, data })
  return (
    <StrategicDashboard
      asOfLabel="2026/11/25 10:00 時点の集計"
      conditions={conditions}
      overview={ready({ primary: metric("mrr", "MRR", 1000), metrics: [metric("a", "契約企業数", 10), metric("b", "売上", null)] })}
      trend={ready({ metricLabel: "MRR", format: yen, description: "検品の推移", currentLabel: "今回の期間", baselineLabel: null, points: [{ key: "1", label: "10/1", fullLabel: "2026/10/01", value: 1000, baseline: null, inProgress: false }] })}
      trendControls={trendControls}
      bridge={ready({ format: yen, startLabel: "9/30", endLabel: "10/31", rowLabel: "プラン", showTransfers: false, total: { start: 900, added: 200, expansion: 0, contraction: 0, churn: 100, transferIn: 0, transferOut: 0, end: 1000 }, rows: [] })}
      breakdowns={[{ id: "plan", title: "プラン別", dimensionLabel: "プラン", region: ready({ format: yen, total: 1000, additive: true, items: [{ key: "a", label: "A", value: 1000 }] }) }]}
      actions={[{ id: "x", label: "同じ条件で分析する", link: { href: "#/x" } }]}
    />
  )
}

function OperationalLoading() {
  const loading = { status: "loading" as const, data: undefined }
  return (
    <OperationalDashboard
      connection={{ status: "unknown", checking: false, onCheck: noop }}
      updates={{ auto: true, onAutoChange: noop, onRefresh: noop }}
      services={loading}
      workload={loading}
      queue={loading}
      queueActions={{ presentation: { mode: "enabled", reason: null }, onApprove: noop, onReject: async () => undefined, onCheck: noop }}
      jobs={loading}
    />
  )
}

function OperationalReady() {
  const ready = <T,>(data: T) => ({ status: "ready" as const, data })
  return (
    <OperationalDashboard
      connection={{ status: "online", checking: false, onCheck: noop }}
      updates={{ auto: true, onAutoChange: noop, onRefresh: noop, updatedLabel: "10:00 に更新" }}
      services={ready({ items: [{ id: "a", label: "機能 A", health: "outage" as const, impact: "検品の業務" }] })}
      workload={ready({
        dayLabel: "11/25（今日）",
        received: 6,
        processed: 3,
        pending: 7,
        inReview: 3,
        dailyTarget: 12,
        businessHours: { label: "9:00〜18:00", elapsed: 0.11 },
        asOfLabel: "10:00",
        days: [{ key: "2026-11-25", label: "11/25", fullLabel: "2026/11/25", values: { processed: 3, received: 6 }, inProgress: true }],
        jobs: { running: 1, queued: 1, needsReview: 1 },
      })}
      queue={ready({ total: 1, rows: [{ id: "r1", title: "検品の会社", detail: "プラン", statusLabel: "受付", receivedLabel: "2026/11/25 09:00 受付" }] })}
      queueActions={{ presentation: { mode: "enabled", reason: null }, onApprove: noop, onReject: async () => undefined, onCheck: noop }}
      jobs={ready({ items: [{ id: "j1", name: "検品の処理", state: "unknown" as const, progress: { done: 1, total: 2 }, startedLabel: "2026/11/25 09:00 開始", check: { onCheck: noop, checking: false } }] })}
      held={{ queue: { count: 1, onShow: noop } }}
    />
  )
}

export function PagesDashboardSsrFixture() {
  return (
    <TooltipProvider>
      <div data-testid="ssr-strategic-loading">
        <StrategicLoading />
      </div>
      <div data-testid="ssr-strategic-ready">
        <StrategicReady />
      </div>
      <div data-testid="ssr-operational-loading">
        <OperationalLoading />
      </div>
      <div data-testid="ssr-operational-ready">
        <OperationalReady />
      </div>
    </TooltipProvider>
  )
}
