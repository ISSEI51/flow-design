import { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"

import { SystemBanner, type SystemBannerIssue, type SystemBannerNotice } from "@/patterns/system-banner"

// SystemBanner の検品だけに使う画面（system-account-system.spec.ts が ssr.html の入口を差し替えて開く）。
// window.__sb.set で問題と知らせを変える。?placement=flow で、置いた位置に全文を示す配置にする。
// 問題の actions は文字列で受け取り、押すとその問題を取り除くボタンにする（フォーカスのある操作が消える場合の検品）。

type State = { issues: (Omit<SystemBannerIssue, "actions"> & { action2?: string })[]; notice: SystemBannerNotice | null }

declare global {
  interface Window {
    __sb: { set: (next: Partial<State>) => void; pressed: number }
  }
}

const placement = new URLSearchParams(window.location.search).get("placement") === "flow" ? "flow" : "header"

function Harness() {
  const [state, setState] = useState<State>({ issues: [], notice: null })
  const [pressed, setPressed] = useState(0)
  window.__sb = { set: (next) => flushSync(() => setState((s) => ({ ...s, ...next }))), pressed }
  const remove = (id: string) => setState((s) => ({ issues: s.issues.filter((i) => i.id !== id), notice: s.notice?.id === id ? null : s.notice }))
  const banner = (
    <SystemBanner
      placement={placement}
      announceDelay={50}
      issues={state.issues.map(({ action2, ...issue }) => ({ ...issue, actions: action2 && <button onClick={() => remove(issue.id)}>{action2}</button> }))}
      notice={state.notice}
      onDismiss={remove}
    />
  )
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="flex min-h-16 items-center gap-2 px-4" data-testid="sb-header">
        <button data-testid="sb-menu" className="size-10 shrink-0">≡</button>
        <span className="min-w-0 truncate text-ui" data-testid="sb-name">本社営業部</span>
        {placement === "header" && banner}
        <button data-testid="sb-bell" className="ms-auto size-10 shrink-0">!</button>
      </header>
      {placement === "flow" && banner}
      <main className="px-4 py-6">
        <h1 className="text-page-title" tabIndex={-1}>顧客</h1>
        <button data-testid="sb-save" className="mt-4 h-10 rounded-md bg-muted px-4" onClick={() => setPressed((n) => n + 1)}>保存</button>
        <button data-testid="sb-delete" className="mt-4 block h-10 rounded-md bg-muted px-4">削除</button>
      </main>
    </div>
  )
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Harness />
  </StrictMode>
)
