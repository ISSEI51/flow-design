import { useEffect, useRef, useState } from "react"

import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { RecheckReturn } from "@/patterns/list-detail"

// Pages の共通の基盤の、検品用の画面（#/pages-foundation-recheck-return）。製品の画面ではない。
// RecheckReturn（権限の再確認の間の、位置とフォーカス）を、h1 がなく、Sheet の中でスクロールする内容で確かめる。
// - フォーカスの移動先は、Sheet の題名（SheetTitle）
// - scrollElement を渡さない。内容は、横だけにスクロールする要素（overflow-x: auto）の中に置く。縦にスクロールするのは、その外側の SheetBody
// 状態は、検品のコードが window.__fdRecheckReturn で変える

/** loading：確認に成功し、内容を取得している */
type State = "ready" | "checking" | "loading" | "failed"
declare global {
  interface Window {
    __fdRecheckReturn?: (state: State) => void
  }
}

function useHarnessState() {
  const [state, setState] = useState<State>("ready")
  useEffect(() => {
    window.__fdRecheckReturn = setState
    return () => {
      delete window.__fdRecheckReturn
    }
  }, [])
  return [state, setState] as const
}

export function RecheckReturnHarness() {
  const [state] = useHarnessState()
  const root = useRef<HTMLDivElement>(null)
  return (
    <main className="px-4 py-8">
      <h1 className="text-section">検品用の画面（権限の再確認）</h1>
      <Sheet open>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>検品用の Sheet</SheetTitle>
          </SheetHeader>
          <SheetBody data-testid="recheck-scroller">
            <div className="overflow-x-auto">
              <div ref={root} className="flex min-w-0 flex-col gap-6">
                <RecheckReturn unverified={state === "failed"} checking={state === "checking"} hidden={state !== "ready"} conditions="" root={root} />
                {state === "ready" ? (
                  ["連絡先", "契約", "担当"].map((title) => (
                    <section key={title} className="flex min-h-120 flex-col gap-2">
                      <h2 className="text-heading">{title}</h2>
                      <label className="flex flex-col gap-1">
                        {title}の名前
                        <input name="name" defaultValue="株式会社検品" className="h-10 rounded-md border border-border bg-background px-3 outline-none focus-visible:focus-ring" />
                      </label>
                    </section>
                  ))
                ) : (
                  <p data-testid="recheck-placeholder">{state === "failed" ? "権限を確認できませんでした" : state === "checking" ? "権限を確認しています" : "読み込んでいます"}</p>
                )}
              </div>
            </div>
          </SheetBody>
        </SheetContent>
      </Sheet>
    </main>
  )
}

/**
 * 検品用の画面（#/pages-foundation-recheck-return-dialog）。root はページ全体で、h1 を含む。
 * - 再確認の操作は、h1 を含まない Dialog の中にある。フォーカスを自分で扱わない、role="dialog" だけの要素にする
 * - 「条件を外す」は、押すと自分で外れる。知らせは変わらない
 */
export function RecheckReturnDialogHarness() {
  const [state, setState] = useHarnessState()
  const [filtered, setFiltered] = useState(true)
  const root = useRef<HTMLElement>(null)
  const button = "h-10 self-start rounded-md border border-border px-3 outline-none focus-visible:focus-ring"
  return (
    <main ref={root} tabIndex={-1} className="flex flex-col gap-4 px-4 py-8 outline-none">
      <RecheckReturn unverified={state === "failed"} checking={state === "checking"} hidden={state !== "ready"} conditions="" root={root} />
      <h1 className="text-section">検品用の画面（Dialog の中の再確認）</h1>
      {filtered && (
        <button type="button" className={button} onClick={() => setFiltered(false)}>
          条件を外す
        </button>
      )}
      <div role="dialog" aria-label="権限の確認" tabIndex={-1} className="flex min-h-24 flex-col rounded-md border border-border p-4">
        {state === "failed" && (
          <button type="button" className={button} onClick={() => setState("ready")}>
            権限を再確認
          </button>
        )}
      </div>
    </main>
  )
}
