// Browser contract fixture: a product may pass access "checking" again after the steps are shown
// (the Page hides the steps until access is granted again). The reference service never does this
// (its re-check keeps the grants and only sets verified to false), so the Registry boundary is exercised directly.
// window.__importRecheck.set(status) switches the access prop, and job(status) switches the job prop, without moving the keyboard focus.
import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { ImportPage, type ImportAccess, type ImportJobLoad } from "@/pages/workflows/import"
import { UnsavedChangesProvider } from "@/patterns/unsaved-changes"
import { TooltipProvider } from "@/components/ui/tooltip"

type AccessStatus = "checking" | "granted" | "refreshing" | "restricted" | "error" | "forbidden"
type JobStatus = "ready" | "running" | "loading" | "error"

declare global {
  interface Window {
    __importRecheck?: { set: (status: AccessStatus) => void; job: (status: JobStatus) => void; checks: number }
  }
}

const granted: ImportAccess = { status: "granted", verified: true, restriction: null, overwriteRestriction: null }
const states: Record<AccessStatus, ImportAccess> = {
  checking: { status: "checking" },
  granted,
  refreshing: { ...granted, verified: false, restriction: "権限を確認しています。確認が終わると取り込めます" },
  // 確認の後も残る制限（再処理の権限がない）：結果は示すが、再処理のボタンは置かない
  restricted: { ...granted, restriction: "再処理する権限がありません" },
  error: { status: "error", onRetry: () => undefined },
  forbidden: { status: "forbidden" },
}
const ready: ImportJobLoad = { status: "ready", job: { id: "recheck-job", name: "検品の取り込み", state: "failed", progress: null, total: 1, done: 1, counts: { created: 0, updated: 0, skipped: 0, failed: 1 }, rows: [{ row: 1, outcome: "failed", reason: "一時的な失敗", retryable: true }], retryableRows: 1, mode: "partial" } }
// 実行中のジョブ：JobStatusItem の「取り込みをキャンセル」を示す（data-testid がなく、data-slot と表示名で見分ける操作）
const running: ImportJobLoad = { status: "ready", job: { id: "recheck-job", name: "検品の取り込み", state: "running", progress: null, total: 1, done: 0, counts: null, rows: null, retryableRows: 0, mode: "partial" } }
const jobs: Record<JobStatus, ImportJobLoad> = { ready, running, loading: { status: "loading" }, error: { status: "error", onRetry: () => undefined } }

function Fixture() {
  const [access, setAccess] = useState<ImportAccess>(granted)
  const [job, setJob] = useState<ImportJobLoad>(ready)
  useEffect(() => {
    window.__importRecheck = { set: (status) => setAccess(states[status]), job: (status) => setJob(jobs[status]), checks: 0 }
  }, [])
  return <TooltipProvider><UnsavedChangesProvider>
    {/* 画面の外の操作（確認の間に利用者がフォーカスを移す先） */}
    <button type="button" data-testid="recheck-outside">画面の外の操作</button>
    <ImportPage
      access={access}
      jobId="recheck-job"
      job={job}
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
      onCancelJob={async () => ({ status: "requested" })}
      onDownload={() => undefined} now={() => new Date("2026-11-25T00:00:00Z")}
      onCancel={() => undefined} onStartOver={() => undefined} onOpenList={() => undefined}
    />
  </UnsavedChangesProvider></TooltipProvider>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
