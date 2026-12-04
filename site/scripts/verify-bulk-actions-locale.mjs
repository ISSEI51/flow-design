import assert from "node:assert/strict"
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

try {
  const { BulkResultAlert, BulkRunStatus } = await vite.ssrLoadModule("/registry/patterns/bulk-actions.tsx")
  const render = (component, props) => renderToStaticMarkup(React.createElement(component, props))
  const items = (count, outcome) => Array.from({ length: count }, (_, index) => ({ id: `row-${index + 1}`, outcome, retryable: true }))
  const baseIntegrity = { missing: 0, duplicates: 0, unexpected: 0, invalid: 0, confirmedCount: null, unreported: null, overReported: 0, unexpectedIds: [], expectedCount: null, countChanged: false, reconciled: true, complete: true }
  const summary = ({ succeeded = 0, failed = 0, unknown = 0, requestError = null, integrity = {} } = {}) => ({
    action: "Change assignee",
    target: { kind: "ids", ids: [] },
    payload: null,
    succeeded: items(succeeded, "succeeded"),
    failed: items(failed, "failed"),
    unknown: items(unknown, "unknown"),
    requestError,
    integrity: { ...baseIntegrity, ...integrity },
  })
  const result = (counts, locale) => render(BulkResultAlert, { summary: summary(counts), locale, onRetryFailed() {}, onCheckLatest() {}, onDismiss() {} })

  const successOne = result({ succeeded: 1 }, "en")
  const successTwo = result({ succeeded: 2 }, "en")
  assert.match(successOne, /Change assignee completed for 1 item\./)
  assert.match(successTwo, /Change assignee completed for 2 items\./)

  const failedOne = result({ failed: 1 }, "en")
  const failedTwo = result({ failed: 2 }, "en")
  assert.match(failedOne, /failed for 1 item\./)
  assert.match(failedOne, /Failed row/)
  assert.match(failedOne, /The failed row remains selected\./)
  assert.match(failedOne, /Retry 1 item that failed/)
  assert.doesNotMatch(failedOne, /all 1 item|1 items/)
  assert.match(failedTwo, /failed for all 2 items\./)
  assert.match(failedTwo, /Failed rows remain selected\./)
  assert.match(failedTwo, /Retry 2 items that failed/)

  const unknownOne = result({ unknown: 1 }, "en")
  const unknownTwo = result({ unknown: 2 }, "en")
  assert.match(unknownOne, /Could not confirm Change assignee for 1 item\./)
  assert.match(unknownOne, /whether 1 item was processed/)
  assert.match(unknownOne, /It has been deselected/)
  assert.doesNotMatch(unknownOne, /Retry 1 item/)
  assert.match(unknownTwo, /Could not confirm Change assignee for 2 items\./)
  assert.match(unknownTwo, /whether 2 items were processed/)
  assert.match(unknownTwo, /They have been deselected/)

  const changed = result({ succeeded: 1, integrity: { complete: false, countChanged: true, expectedCount: 1, confirmedCount: 2, overReported: 1, invalid: 1, unexpected: 1, unexpectedIds: ["row-3"] } }, "en")
  assert.match(changed, /1 item was selected, but 2 items were targeted/)
  assert.match(changed, /Received 1 more result than targets/)
  assert.match(changed, /Received 1 result with an invalid format/)
  assert.match(changed, /This result is excluded from counts, but the row may have changed/)

  const requestUnknown = result({ requestError: { outcome: "unknown", message: "Connection lost" } }, "en")
  const requestFailed = result({ requestError: { outcome: "failed", message: "Permission denied" } }, "en")
  assert.match(requestUnknown, /Could not confirm the result of Change assignee/)
  assert.match(requestUnknown, /Check status/)
  assert.doesNotMatch(requestUnknown, /Run again/)
  assert.match(requestFailed, /Could not run Change assignee/)
  assert.match(requestFailed, /Run again/)

  const runningOne = render(BulkRunStatus, { action: "Change assignee", count: 1, progress: { done: 0, total: 1 }, locale: "en" })
  const runningZero = render(BulkRunStatus, { action: "Change assignee", count: 0, progress: null, locale: "en" })
  const runningTwo = render(BulkRunStatus, { action: "Change assignee", count: 2, progress: { done: 1, total: 2 }, locale: "en" })
  assert.match(runningOne, /Running Change assignee for 1 item/)
  assert.match(runningZero, /Running Change assignee for 0 items/)
  assert.match(runningTwo, /Running Change assignee for 2 items/)

  const japaneseOne = result({ failed: 1 }, undefined)
  const japaneseTwo = result({ unknown: 2 }, undefined)
  const japaneseRunning = render(BulkRunStatus, { action: "担当者の変更", count: 1, progress: null })
  assert.match(japaneseOne, /1件のChange assigneeがすべて失敗しました/)
  assert.match(japaneseOne, /失敗した行は選択したままにしています/)
  assert.match(japaneseTwo, /2件は、処理されたかを確認できませんでした/)
  assert.match(japaneseRunning, /1件の担当者の変更を実行中/)
  console.log("bulk-actions locale SSR: completed, failed, unknown, retry, running, integrity, and Japanese defaults passed for one and two items")
} finally {
  await vite.close()
}
