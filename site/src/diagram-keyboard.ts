import type { KeyboardEvent } from "react"

const arrowStep = 80

export function scrollDiagramWithArrow(event: KeyboardEvent<HTMLDivElement>) {
  if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
  if (!direction) return

  const viewport = event.currentTarget
  if (viewport.ownerDocument.activeElement !== viewport) return
  const maxScroll = viewport.scrollWidth - viewport.clientWidth
  if (maxScroll <= 0) return
  const next = Math.max(0, Math.min(maxScroll, viewport.scrollLeft + direction * arrowStep))
  if (next === viewport.scrollLeft) return

  event.preventDefault()
  viewport.scrollLeft = next
}
