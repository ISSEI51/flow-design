// Browser contract fixture: a product may pass access "checking" again after the steps are shown
// (the Page hides the steps until access is granted again). The reference service never does this
// (its re-check keeps the grants and only sets verified to false), so the Registry boundary is exercised directly.
// window.__importRecheck.set(status) switches the access prop without moving the keyboard focus.
import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { ImportPage, type ImportAccess } from "@/pages/workflows/import"
import { UnsavedChangesProvider } from "@/patterns/unsaved-changes"
import { TooltipProvider } from "@/components/ui/tooltip"

declare global {
  interface Window {
    __importRecheck?: { set: (status: "checking" | "granted" | "refreshing") => void; checks: number }
  }
}

const granted: ImportAccess = { status: "granted", verified: true, restriction: null, overwriteRestriction: null }
const states: Record<"checking" | "granted" | "refreshing", ImportAccess> = {
  checking: { status: "checking" },
  granted,
  refreshing: { ...granted, verified: false, restriction: "権限を確認しています。確認が終わると取り込めます" },
}

function Fixture() {
  const [access, setAccess] = useState<ImportAccess>(granted)
  useEffect(() => {
    window.__importRecheck = { set: (status) => setAccess(states[status]), checks: 0 }
  }, [])
  return <TooltipProvider><UnsavedChangesProvider>
    {/* 画面の外の操作（確認の間に利用者がフォーカスを移す先） */}
    <button type="button" data-testid="recheck-outside">画面の外の操作</button>
    <ImportPage
      access={access}
      jobId="recheck-job"
      job={{ status: "ready", job: { id: "recheck-job", name: "検品の取り込み", state: "failed", progress: null, total: 1, done: 1, counts: { created: 0, updated: 0, skipped: 0, failed: 1 }, rows: [{ row: 1, outcome: "failed", reason: "一時的な失敗", retryable: true }], retryableRows: 1, mode: "partial" } }}
      fields={[{ id: "name", label: "会社名", required: true }]}
      accept=".csv" maxBytes={1024} fileDescription="CSV"
      readFile={async () => { throw new Error("unexpected read") }}
      validate={async () => []}
      onStart={async () => { throw new Error("unexpected start") }}
      // 応答が届かない再処理：結果が不明になり、「確認」を示す
      onRetryFailed={async () => { throw new TypeError("network") }}
      onCheckStart={async () => {
        window.__importRecheck!.checks++
        return { state: "not-started" }
      }}
      onStarted={() => undefined}
      onCheckStatus={async () => ({ unknownRows: [] })}
      onDownload={() => undefined} now={() => new Date("2026-11-25T00:00:00Z")}
      onCancel={() => undefined} onStartOver={() => undefined} onOpenList={() => undefined}
    />
  </UnsavedChangesProvider></TooltipProvider>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
