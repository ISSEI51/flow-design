// Browser contract fixture: a product may pass access "checking" again after the steps are shown
// (the Page hides the steps until access is granted again). The reference service never does this
// (its re-check keeps the grants and only sets verified to false), so the Registry boundary is exercised directly.
// window.__importRecheck.set(status) switches the access prop, and job(status) switches the job prop, without moving the keyboard focus.
// locale(value) switches the locale prop, and restriction(text) replaces the text of the "restricted" status.
// answers: what the next requests return. A test sets window.__importRecheckInitial before the page loads to start in the wizard
// (no job yet) or to mount with another job.
import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { ImportPage, type ImportAccess, type ImportJobLoad } from "@/pages/workflows/import"
import { UnsavedChangesProvider } from "@/patterns/unsaved-changes"
import { TooltipProvider } from "@/components/ui/tooltip"

type AccessStatus = "checking" | "granted" | "refreshing" | "restricted" | "error" | "forbidden"
type JobStatus = "ready" | "some" | "cancelled" | "succeeded" | "unknown" | "running" | "loading" | "error"

declare global {
  interface Window {
    __importRecheck?: {
      set: (status: AccessStatus) => void
      job: (status: JobStatus) => void
      locale: (locale: "ja" | "en") => void
      restriction: (text: string) => void
      checks: number
      answers: { start: "not-started" | "started" | "rejected"; delay?: () => number; status: "done" | "unknown-row" | "fails"; cancel: "requested" | "rejected" }
    }
    __importRecheckInitial?: "wizard" | JobStatus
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
const ready: Extract<ImportJobLoad, { status: "ready" }> = { status: "ready", job: { id: "recheck-job", name: "検品の取り込み", state: "failed", progress: null, total: 1, done: 1, counts: { created: 0, updated: 0, skipped: 0, failed: 1 }, rows: [{ row: 1, outcome: "failed", reason: "一時的な失敗", retryable: true }], retryableRows: 1, mode: "partial" } }
// 失敗した行の一部だけを再処理できる：再処理のボタンは、結果の Alert の外に示す。キャンセルした処理も同じ
const some: ImportJobLoad = { status: "ready", job: { ...ready.job, total: 2, done: 2, counts: { created: 0, updated: 0, skipped: 0, failed: 2 }, rows: [...ready.job.rows!, { row: 2, outcome: "failed", reason: "形式の誤り", retryable: false }] } }
const cancelled: ImportJobLoad = { status: "ready", job: { ...ready.job, state: "cancelled", total: 2 } }
// 実行中のジョブ：JobStatusItem の「取り込みをキャンセル」を示す（data-testid がなく、data-slot と表示名で見分ける操作）
const running: ImportJobLoad = { status: "ready", job: { id: "recheck-job", name: "検品の取り込み", state: "running", progress: null, total: 1, done: 0, counts: null, rows: null, retryableRows: 0, mode: "partial" } }
const succeeded: ImportJobLoad = { status: "ready", job: { id: "recheck-job", name: "検品の取り込み", state: "succeeded", progress: null, total: 1, done: 1, counts: { created: 1, updated: 0, skipped: 0, failed: 0 }, rows: [{ row: 1, outcome: "created" }], retryableRows: 0, mode: "partial" } }
// 結果が不明な行：「状態を確認」を示す
const unknown: ImportJobLoad = { status: "ready", job: { id: "recheck-job", name: "検品の取り込み", state: "unknown", progress: null, total: 1, done: 1, counts: { created: 0, updated: 0, skipped: 0, failed: 0, unknown: 1 }, rows: [{ row: 1, outcome: "unknown" }], retryableRows: 0, mode: "partial" } }
const jobs: Record<JobStatus, ImportJobLoad> = { ready, some, cancelled, succeeded, unknown, running, loading: { status: "loading" }, error: { status: "error", onRetry: () => undefined } }

function Fixture() {
  const [access, setAccess] = useState<ImportAccess>(granted)
  const initial = window.__importRecheckInitial ?? "ready"
  const [job, setJob] = useState<ImportJobLoad | null>(initial === "wizard" ? null : jobs[initial])
  const [jobId, setJobId] = useState(initial === "wizard" ? null : "recheck-job")
  const [locale, setLocale] = useState<"ja" | "en">("ja")
  useEffect(() => {
    window.__importRecheck = {
      set: (status) => setAccess(states[status]),
      job: (status) => setJob(jobs[status]),
      locale: setLocale,
      restriction: (text) => setAccess({ ...states.granted, restriction: text } as ImportAccess),
      checks: 0,
      answers: { start: "not-started", status: "done", cancel: "requested" },
    }
  }, [])
  return <TooltipProvider><UnsavedChangesProvider>
    {/* 画面の外の操作（確認の間に利用者がフォーカスを移す先） */}
    <button type="button" data-testid="recheck-outside">画面の外の操作</button>
    <ImportPage
      locale={locale}
      access={access}
      jobId={jobId}
      job={job}
      fields={[{ id: "name", label: "会社名", required: true }]}
      accept=".csv" maxBytes={1024} fileDescription="CSV"
      sample={{ label: "見本のファイル", create: () => new File([""], "sample.csv") }}
      readFile={async () => ({ headers: ["会社名"], rows: [{ row: 1, cells: ["株式会社みなと"] }] })}
      validate={async (rows) => rows.map((r) => ({ row: r.row, state: "valid", issues: [] }))}
      // 応答が届かない開始
      onStart={async () => { throw new TypeError("network") }}
      // 応答が届かない再処理：結果が不明になり、「確認」を示す
      onRetryFailed={async () => { throw new TypeError("network") }}
      onCheckStart={async () => {
        window.__importRecheck!.checks++
        const { start, delay } = window.__importRecheck!.answers
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay()))
        return start === "started" ? { state: "started", jobId: "recheck-job" } : start === "rejected" ? { state: "rejected", message: "ファイルが大きすぎるため、始まりませんでした。" } : { state: "not-started" }
      }}
      onStarted={(id) => {
        setJobId(id)
        setJob(running)
      }}
      onCheckStatus={async () => {
        const { status } = window.__importRecheck!.answers
        if (status === "fails") throw new TypeError("network")
        return { unknownRows: status === "unknown-row" ? [1] : [] }
      }}
      onCancelJob={async () => (window.__importRecheck!.answers.cancel === "rejected" ? { status: "rejected", message: "この取り込みはキャンセルできません" } : { status: "requested" })}
      onDownload={() => undefined} now={() => new Date("2026-11-25T00:00:00Z")}
      onCancel={() => undefined} onStartOver={() => undefined} onOpenList={() => undefined}
    />
  </UnsavedChangesProvider></TooltipProvider>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
