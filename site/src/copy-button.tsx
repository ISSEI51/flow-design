import { useEffect, useState } from "react"
import { Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SurfaceElement } from "@/lib/surface"
import type { Locale } from "./content"
import "./copy-button.css"

// The message of a failed copy lies outside the block of its command, so that the command can be selected and nothing moves: below the
// block, or above it when the window has no room below. When the block fills the window, the message is at the bottom of the window.
// The header at the top of the window covers what lies below it.
function placeMessage(message: HTMLElement | null) {
  const block = message?.offsetParent?.getBoundingClientRect()
  if (!message || !block) return
  const space = message.offsetHeight + 12
  message.dataset.place = block.bottom + space <= window.innerHeight ? "below" : block.top - (document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0) >= space ? "above" : "window"
}

/**
 * The copy button of every code block. Its block needs position: relative.
 * Copying changes no size: a check mark covers the label for 2 seconds, and the button keeps its label and its name. A status that is
 * not shown tells a screen reader that the text was copied. The message of a failed copy stays while the reader scrolls and selects
 * the command. It closes after a manual copy, with Escape, or with a click or tap outside the
 * command, which includes the next copy.
 */
export function CopyButton({ code, label, name, locale }: { code: string; label: string; name?: string; locale: Locale }) {
  const [result, setResult] = useState<"copied" | "failed">()
  const copy = async () => {
    setResult(undefined)
    try { await navigator.clipboard.writeText(code); setResult("copied") }
    catch { setResult("failed") }
  }
  useEffect(() => {
    if (!result) return
    const clear = () => setResult(undefined)
    if (result === "copied") { const timer = setTimeout(clear, 2_000); return () => clearTimeout(timer) }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") clear() }
    // A click on the command can be the start of a selection, and a drag that selects it also ends with a click. The message is still needed then.
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element
      if (target.closest(".copy-button") || !target.closest("pre") && window.getSelection()?.isCollapsed !== false) clear()
    }
    // In the capture phase: a rejected Clipboard write can show the message while the click that caused it still bubbles to the document.
    document.addEventListener("click", onClick, true)
    document.addEventListener("copy", clear)
    document.addEventListener("keydown", onKeyDown)
    return () => { document.removeEventListener("click", onClick, true); document.removeEventListener("copy", clear); document.removeEventListener("keydown", onKeyDown) }
  }, [result])
  const ja = locale === "ja"
  return <>
    <Button variant="outline" size="xs" className="copy-button rounded-full" data-needs-js data-copied={result === "copied" || undefined} aria-label={name} onClick={() => { void copy() }}><span>{label}</span>{result === "copied" && <Check size={14} aria-hidden="true"/>}</Button>
    <span className="sr-only" role="status">{result === "copied" ? ja ? "コピーしました" : "Copied" : ""}</span>
    {result === "failed" && <SurfaceElement as="p" group="menu" ref={placeMessage} className="copy-error border bg-popover shadow-popover" role="alert">{ja ? "コピーできませんでした。テキストを選択して手動でコピーしてください。" : "Could not copy. Select the text and copy it manually."}</SurfaceElement>}
  </>
}
