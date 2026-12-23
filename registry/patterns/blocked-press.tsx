"use client"

import * as React from "react"

import { Popover, PopoverContent } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

// Flow Design Blocked Press（Patterns / System & Account / Permission States の「一時的な理由」）
// 接続、機能の停止、処理中など、利用者が何もしなくても現れて消える理由で止めた操作の、理由の示し方。
// 定義は docs/web/patterns/permission-states.md を参照。
//
// - 見える行にすると、状態が変わるたびに下の操作が動き、押してから離すまでの間に動くと押下が失われる。
//   配置に加わらない文（TemporaryReason）として置き、操作の説明（aria-describedby）にする。
// - 目で見る利用者には、止めた操作を押したときに、操作の近くの Popover で示す（useBlockedPress）。
// - 製品の全体に関わる状態（オフラインなど）の見える表示は、ヘッダーの System Banner が受け持つ（system-states.md）。

/**
 * 一時的な理由の文。配置に加わらず（下の操作を動かさない）、支援技術は、止めた操作の説明（aria-describedby）として読む。
 * 目で見る利用者には、useBlockedPress が、止めた操作を押したときに示す
 */
function TemporaryReason({ className, ...props }: React.ComponentProps<"p">) {
  return <p data-slot="temporary-reason" data-temporary-reason="" className={cn("sr-only", className)} {...props} />
}

// 1 つの押下を、内側（Dialog、RestrictedAction）と外側（ページ）の両方で扱わない
const handledPresses = new WeakSet<Event>()

/** 止めた操作の、一時的な理由の文。aria-describedby が参照する要素のうち、TemporaryReason だけを読む */
function temporaryReasonOf(control: Element): string {
  const ids = control.getAttribute("aria-describedby")?.split(/\s+/).filter(Boolean) ?? []
  return ids
    .map((id) => control.ownerDocument.getElementById(id))
    .filter((el): el is HTMLElement => el !== null && el.hasAttribute("data-temporary-reason"))
    .map((el) => el.textContent?.trim() ?? "")
    .filter(Boolean)
    .join(" ")
}

/**
 * 一時的な理由で止めた操作を押したときに、実行せずに、操作の近くの Popover で理由を示す（マウス、タッチ、Enter、Space）。
 * - pressProps：止めた操作を含む要素に渡す。操作は disabled と focusableWhenDisabled にし、aria-describedby で TemporaryReason を参照する。
 * - pressReason：同じ部品の中に描画する。Dialog と Sheet の中の操作は、その中でこの Hook を使う（Popover を、その前面に出すため）。
 * - 押してから離すまでの間に操作が止まった場合も、同じ要素への click として届き、理由を示す。
 * - フォーカスは、押した操作から動かさない。Escape、外側の押下、別の操作へのフォーカスの移動、操作が押せるようになるか
 *   なくなったときに閉じる。Dialog の中では、Escape は理由だけを閉じる。理由が変わったら、文を替える。
 * - メニューの項目は対象にしない（Popover がメニューの上に重なるため。項目の aria-describedby で伝える）
 */
function useBlockedPress(): { pressProps: { onClick: (event: React.MouseEvent) => void; onKeyDown: (event: React.KeyboardEvent) => void }; pressReason: React.ReactNode } {
  const [shown, setShown] = React.useState<{ control: HTMLElement; text: string } | null>(null)
  const [open, setOpen] = React.useState(false)
  const press = (event: React.SyntheticEvent) => {
    if (handledPresses.has(event.nativeEvent)) return
    const control = event.target instanceof Element ? event.target.closest<HTMLElement>('[aria-disabled="true"]') : null
    if (!control || control.getAttribute("role")?.startsWith("menuitem")) return
    const text = temporaryReasonOf(control)
    if (!text) return
    handledPresses.add(event.nativeEvent)
    setShown({ control, text })
    setOpen(true)
  }
  React.useLayoutEffect(() => {
    if (!open || !shown) return
    const text = shown.control.isConnected && shown.control.getAttribute("aria-disabled") === "true" ? temporaryReasonOf(shown.control) : ""
    if (!text) setOpen(false)
    else if (text !== shown.text) setShown({ control: shown.control, text })
  })
  // フォーカスは操作に残るため、Dialog と Sheet の中では、Escape を先に受け取るのは Dialog になる（Base UI の Dialog は、
  // 中で開いた、フォーカスのない Popover を考慮しない）。文書の capture で先に受け取り、理由だけを閉じる。
  // Tab などでフォーカスが別の操作へ移ったときも閉じる
  const control = open ? shown?.control : undefined
  React.useEffect(() => {
    if (!control) return
    const doc = control.ownerDocument
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (target instanceof Element && !control.contains(target) && !target.closest("[data-slot=blocked-press-reason]")) setOpen(false)
    }
    doc.addEventListener("keydown", onKeyDown, true)
    doc.addEventListener("focusin", onFocusIn)
    return () => {
      doc.removeEventListener("keydown", onKeyDown, true)
      doc.removeEventListener("focusin", onFocusIn)
    }
  }, [control])
  return {
    pressProps: {
      onClick: press,
      onKeyDown: (event) => {
        // 止めたボタンは、Enter と Space で click を出さない
        if (!event.repeat && (event.key === "Enter" || event.key === " ")) press(event)
      },
    },
    pressReason: (
      <>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverContent anchor={shown?.control} side="top" initialFocus={false} finalFocus={false} className="max-w-[min(var(--available-width),20rem)] p-3" data-slot="blocked-press-reason">
            <p className="[word-break:auto-phrase]">{shown?.text}</p>
          </PopoverContent>
        </Popover>
        {/* 押したことへの応答を、フォーカスを動かさずに読み上げる */}
        <span role="status" className="sr-only">
          {open ? shown?.text : ""}
        </span>
      </>
    ),
  }
}

export { TemporaryReason, useBlockedPress }
