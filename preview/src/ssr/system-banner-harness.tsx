import { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"

import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { SystemBanner, type SystemBannerIssue, type SystemBannerNotice } from "@/patterns/system-banner"

// SystemBanner の検品だけに使う画面（system-account-system.spec.ts が ssr.html の入口を差し替えて開く）。
// window.__sb.set で問題と知らせを変える。?placement=flow で、置いた位置に全文を示す配置にする。
// 問題の actions は文字列で受け取り、押すとその問題を取り除くボタンにする（フォーカスのある操作が消える場合の検品）。
// "dialog" と "menu" は、AlertDialog と DropdownMenu を開くボタンにする。"disable" と "hide" は、押すと自分の状態だけで無効か非表示に
// なるボタンにする（window.__sbIdle で元に戻す）。?locale=en で英語、?name= で組織の名前を変える。

type State = { issues: (Omit<SystemBannerIssue, "actions"> & { action2?: string })[]; notice: SystemBannerNotice | null }

declare global {
  interface Window {
    __sb: { set: (next: Partial<State>) => void; pressed: number }
    __sbIdle?: () => void
  }
}

const params = new URLSearchParams(window.location.search)
const placement = params.get("placement") === "flow" ? "flow" : "header"
const locale = params.get("locale") === "en" ? "en" : "ja"

function BusyButton({ mode }: { mode: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <button
      disabled={busy && mode === "disable"}
      hidden={busy && mode === "hide"}
      onClick={() => {
        window.__sbIdle = () => flushSync(() => setBusy(false))
        setBusy(true)
      }}
    >
      再接続を試す
    </button>
  )
}

function Action({ label, onRemove }: { label: string; onRemove: () => void }) {
  if (label === "dialog")
    return (
      <AlertDialog>
        <AlertDialogTrigger render={<button>確認を開く</button>} />
        <AlertDialogContent>
          <AlertDialogTitle>再接続の確認</AlertDialogTitle>
          <BusyButton mode="disable" />
          <AlertDialogCancel>やめる</AlertDialogCancel>
        </AlertDialogContent>
      </AlertDialog>
    )
  if (label === "menu")
    return (
      <DropdownMenu>
        <DropdownMenuTrigger render={<button>メニューを開く</button>} />
        <DropdownMenuContent>
          <DropdownMenuItem>詳細を見る</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  if (label === "disable" || label === "hide") return <BusyButton mode={label} />
  return <button onClick={onRemove}>{label}</button>
}

function Harness() {
  const [state, setState] = useState<State>({ issues: [], notice: null })
  const [pressed, setPressed] = useState(0)
  window.__sb = { set: (next) => flushSync(() => setState((s) => ({ ...s, ...next }))), pressed }
  const remove = (id: string) => setState((s) => ({ issues: s.issues.filter((i) => i.id !== id), notice: s.notice?.id === id ? null : s.notice }))
  const banner = (
    <SystemBanner
      placement={placement}
      locale={locale}
      announceDelay={50}
      issues={state.issues.map(({ action2, ...issue }) => ({ ...issue, actions: action2 && <Action label={action2} onRemove={() => remove(issue.id)} /> }))}
      notice={state.notice}
      onDismiss={remove}
    />
  )
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="flex min-h-16 items-center gap-2 px-4" data-testid="sb-header">
        <button data-testid="sb-menu" className="size-10 shrink-0">≡</button>
        <span className="min-w-0 truncate text-ui" data-testid="sb-name">{params.get("name") ?? "本社営業部"}</span>
        {placement === "header" && banner}
        <button data-testid="sb-bell" className="ms-auto size-10 shrink-0">!</button>
      </header>
      {placement === "flow" && banner}
      <main className="px-4 py-6">
        <h1 className="text-page-title" tabIndex={-1}>顧客</h1>
        <button data-testid="sb-save" className="mt-4 h-10 rounded-md bg-muted px-4" onClick={() => setPressed((n) => n + 1)}>保存</button>
        <button data-testid="sb-delete" className="mt-4 block h-10 rounded-md bg-muted px-4" onClick={() => setPressed((n) => n + 1)}>削除</button>
        <input data-testid="sb-input" aria-label="メモ" className="mt-4 block h-10 w-full max-w-60 rounded-md border border-input px-4" />
      </main>
    </div>
  )
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Harness />
  </StrictMode>
)
