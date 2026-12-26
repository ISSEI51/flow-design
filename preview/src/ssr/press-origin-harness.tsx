import { StrictMode, useState } from "react"
import { createPortal, flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import { PressOrigin } from "@/lib/press-origin"

// PressOrigin の検品だけに使う画面（preview/tests/press-origin.spec.ts が ssr.html の client.tsx の代わりに開く）。
// 模擬の画面では作れない組み合わせ（shadow root の中の一覧、同じ要素が別の対象の操作に変わる一覧、指の下に現れる mousedown で開く操作）を作る。
type State = { ids: string[]; space: number; cover: boolean; done: string[]; loading: boolean; gap: number }
const calls: string[] = []

function List() {
  const [state, setState] = useState<State>({ ids: ["a", "b", "c"], space: 0, cover: false, done: [], loading: false, gap: 0 })
  Object.assign(window, { __press: { calls, set: (next: Partial<State>) => flushSync(() => setState((prev) => ({ ...prev, ...next }))) } })
  return (
    <div style={{ font: "16px sans-serif" }}>
      <PressOrigin records={["data-record"]} />
      <div style={{ height: state.space }} />
      {state.cover ? (
        <button style={{ display: "block", width: 200, height: 180 }} onMouseDown={() => calls.push("mousedown")} onClick={() => calls.push("cover")}>
          Menu
        </button>
      ) : (
        // key は位置：対象が変わっても、同じ要素を使う
        !state.loading &&
        state.ids.map((id, index) => (
          <div key={index} data-record={id} style={{ height: 60, marginBottom: state.gap }}>
            {!state.done.includes(id) && (
              <button style={{ display: "block", width: 200, height: 60 }} onClick={() => calls.push(id)}>
                承認
              </button>
            )}
          </div>
        ))
      )}
    </div>
  )
}

const mode = new URLSearchParams(window.location.search).get("root")
const root = document.getElementById("root")!
root.replaceChildren()
if (mode) {
  const shadow = root.attachShadow({ mode: mode as ShadowRootMode })
  Object.assign(window, { __shadow: shadow })
  const host = document.body.appendChild(document.createElement("div"))
  createRoot(host).render(<StrictMode>{createPortal(<List />, shadow)}</StrictMode>)
} else createRoot(root).render(<StrictMode><List /></StrictMode>)
