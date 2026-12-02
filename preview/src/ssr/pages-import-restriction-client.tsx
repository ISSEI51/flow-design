// Browser contract fixture: the reference service currently couples read/run permissions,
// so verified-but-read-only results are exercised directly at the Registry boundary.
import { useState } from "react"
import { createRoot } from "react-dom/client"
import { ImportPage } from "@/pages/workflows/import"
import { UnsavedChangesProvider } from "@/patterns/unsaved-changes"
import { TooltipProvider } from "@/components/ui/tooltip"

function Fixture() {
  const [verified, setVerified] = useState(false)
  return <TooltipProvider><UnsavedChangesProvider>
    <button onClick={() => setVerified(true)}>認可確認を完了</button>
    <ImportPage
      access={{ status: "granted", verified, restriction: "結果の閲覧のみ許可されています", overwriteRestriction: null }}
      jobId="restricted-job"
      job={{ status: "ready", job: { id: "restricted-job", name: "検品の取り込み", state: "failed", progress: null, total: 1, done: 1, counts: { failed: 1 }, rows: [{ row: 1, outcome: "failed", reason: "一時的な失敗", retryable: true }], retryableRows: 1, mode: "partial" } }}
      fields={[{ id: "name", label: "会社名", required: true }]}
      accept=".csv" maxBytes={1024} fileDescription="CSV"
      readFile={async () => { throw new Error("unexpected read") }}
      validate={async () => []}
      onStart={async () => { throw new Error("unexpected start") }}
      onRetryFailed={async () => { throw new Error("unexpected retry") }}
      onCheckStart={async () => ({ state: "not-started" })}
      onStarted={() => undefined}
      onCheckStatus={async () => ({ unknownRows: [] })}
      onDownload={() => undefined} now={() => new Date("2026-11-25T00:00:00Z")}
      onCancel={() => undefined} onStartOver={() => undefined} onOpenList={() => undefined}
    />
  </UnsavedChangesProvider></TooltipProvider>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
