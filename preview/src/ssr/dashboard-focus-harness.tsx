import { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"

import "../app.css"
import { TooltipProvider } from "@/components/ui/tooltip"
import { OperationalDashboard, type OperationalDashboardProps } from "@/pages/dashboard/operational-dashboard"

// Operational Dashboard のフォーカスの検品用の画面（preview/tests/pages-dashboard-operational.spec.ts）。画面には置かない。
// preview/ssr.html の client のスクリプトを、このファイルに置き換えて開く。StrictMode で描画する。
// 参照の製品では、対応が必要な事項の行の操作だけが外れて戻る状態と、却下の確認の間に行が消える状態を作れないため、props を直接変える。

type Queue = NonNullable<OperationalDashboardProps["queue"]["data"]>["rows"][number]
type Job = NonNullable<OperationalDashboardProps["jobs"]["data"]>["items"][number]
type State = { away: boolean; covered: boolean; rows: Pick<Queue, "id" | "operation" | "processedLabel">[]; jobs: Pick<Job, "id" | "state">[]; held: Pick<Job, "id" | "state">[] }

declare global {
  interface Window {
    __dashboardFocus: { set: (next: Partial<State>) => void; runs: string[] }
  }
}

const runs: string[] = []
const noop = () => {}
const open = (name: string) => ({ href: "#", onClick: (event: { preventDefault: () => void }) => (event.preventDefault(), void runs.push(name)) })

function Harness() {
  const [state, setState] = useState<State>({
    away: false,
    covered: false,
    rows: [{ id: "a1" }, { id: "a2", operation: { state: "unknown", message: "結果を確認できません。" } }],
    jobs: [
      { id: "j1", state: "unknown" },
      { id: "j2", state: "failed" },
    ],
    held: [{ id: "j3", state: "unknown" }],
  })
  window.__dashboardFocus = { set: (next) => setState((s) => ({ ...s, ...next })), runs }
  const region = <T,>(data: T) => (state.away ? { status: "loading" as const, data: undefined } : { status: "ready" as const, data })
  const job = (j: State["jobs"][number]): Job => ({
    ...j,
    name: `処理 ${j.id}`,
    progress: null,
    startedLabel: "09:00 開始",
    link: { label: "結果を確認", ...open(`open ${j.id}`) },
    check: j.state === "unknown" ? { onCheck: () => runs.push(`check ${j.id}`), checking: false } : null,
  })
  return (
    <OperationalDashboard
      connection={{ status: "online", checking: false, onCheck: noop }}
      updates={{ auto: true, onAutoChange: noop, onRefresh: noop }}
      // covered：機能の状態の最初の取得の間。下の領域の取得済みの内容は、見えない状態で文書に残る（inert）
      services={state.covered ? { status: "loading" as const, data: undefined } : { status: "ready", data: { items: [] } }}
      workload={{ status: "ready", data: { received: 1, processed: 1, pending: 1, inReview: 0, dailyTarget: null, businessHours: { elapsed: 0.1 }, days: [], jobs: { running: 0, queued: 0, needsReview: 2 } } }}
      queue={region({ total: state.rows.length, rows: state.rows.map((r) => ({ ...r, title: `申込 ${r.id}`, detail: "プラン", statusLabel: "受付", receivedLabel: "09:00 申込", link: { label: "詳細", ...open(`open ${r.id}`) } })) })}
      queueActions={{ presentation: { mode: "enabled", reason: null }, onApprove: (id) => runs.push(`approve ${id}`), onReject: async (id) => void runs.push(`reject ${id}`), onCheck: (id) => runs.push(`check ${id}`) }}
      jobs={region({ items: state.jobs.map(job), held: state.held.map(job) })}
      held={{ jobs: { count: state.held.length, onShow: () => (runs.push("add"), setState((s) => ({ ...s, jobs: [...s.held, ...s.jobs], held: [] }))) } }}
    />
  )
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <Harness />
    </TooltipProvider>
  </StrictMode>
)
