import { StrictMode, useState } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import { GlassProvider } from "@/glass/glass"
import { BulkResultAlert } from "@/patterns/bulk-actions"
import type { BulkSummary } from "@/patterns/bulk-selection"
import "../app.css"

// BulkResultAlert の検品だけに使う画面（preview/tests/bulk-result-press.spec.ts が ssr.html の client.tsx の代わりに開く）。
// 模擬の画面では作れない組み合わせ（関数を渡さない、途中で外す、長い操作の名前、件数の多い結果）を、値だけで作る。
type Options = {
  action?: string
  locale?: "ja" | "en"
  succeeded?: number
  failed?: number
  fixed?: number
  unknown?: number
  retry?: boolean
  check?: boolean
  retrying?: boolean
  /** 行の ID の前に付ける文字。別の行の結果を作る */
  rows?: string
  /** 操作の内容 */
  payload?: unknown
  /** 検索条件の全件を対象にした操作（省略か null は、行を対象にした操作） */
  query?: { key: string; excluded?: string[] } | null
  scope?: string
  /** 要求そのものの失敗。行ごとの結果はない */
  requestError?: "failed" | "unknown" | null
}
const items = (count: number, outcome: "succeeded" | "failed" | "unknown", from: string, retryable = true) =>
  Array.from({ length: count }, (_, i) => ({ id: `${from}-${i + 1}`, outcome, message: outcome === "failed" ? "x" : undefined, retryable }))
const calls = { retry: 0, check: 0, dismiss: 0 }

function Harness() {
  const [o, setOptions] = useState<Options>({})
  // 呼んだ時点で描画する（検品の次の操作が、描画の前に届かないようにする）
  const set = (next: Options) => flushSync(() => setOptions((prev) => ({ ...prev, ...next })))
  Object.assign(window, { __bulkResult: { calls, set } })
  const { action = "アーカイブ", rows = "", query, scope, requestError } = o
  const { succeeded = 1, failed = 1, fixed = 0, unknown = 1 } = requestError ? { succeeded: 0, failed: 0, fixed: 0, unknown: 0 } : o
  const total = succeeded + failed + fixed + unknown
  const summary: BulkSummary = {
    action,
    target: query ? { kind: "query", query: query.key, queryKey: query.key, excludedIds: query.excluded ?? [], expectedCount: null, scope } : { kind: "ids", ids: [], scope },
    payload: o.payload ?? null,
    succeeded: items(succeeded, "succeeded", `${rows}s`),
    failed: [...items(failed, "failed", `${rows}f`), ...items(fixed, "failed", `${rows}x`, false)],
    unknown: items(unknown, "unknown", `${rows}u`),
    requestError: requestError ? { outcome: requestError, message: "x" } : null,
    integrity: { missing: 0, duplicates: 0, unexpected: 0, invalid: 0, confirmedCount: total, unreported: null, overReported: 0, unexpectedIds: [], expectedCount: total, countChanged: false, reconciled: !requestError, complete: !requestError },
  }
  return (
    <main className="p-4">
      <BulkResultAlert
        summary={summary}
        locale={o.locale}
        retrying={o.retrying}
        onRetryFailed={o.retry === false ? undefined : () => void calls.retry++}
        onCheckLatest={o.check === false ? undefined : () => void calls.check++}
        onDismiss={() => void calls.dismiss++}
      />
    </main>
  )
}

const glass = new URLSearchParams(window.location.search).has("glass")
const page = document.getElementById("root")!
page.replaceChildren()
// ?shadow=open、?shadow=closed：shadow root の中に置く（埋め込みの画面）。スタイルは写す
const mode = new URLSearchParams(window.location.search).get("shadow") as ShadowRootMode | null
let root: HTMLElement = page
if (mode) {
  const shadow = page.attachShadow({ mode })
  shadow.append(...[...document.querySelectorAll("style")].map((style) => style.cloneNode(true)))
  root = shadow.appendChild(document.createElement("div"))
  Object.assign(window, { __bulkResultRoot: root })
}
createRoot(root).render(<StrictMode>{glass ? <GlassProvider><Harness /></GlassProvider> : <Harness />}</StrictMode>)
