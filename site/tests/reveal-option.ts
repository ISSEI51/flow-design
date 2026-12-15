import type { Locator } from "@playwright/test"

/**
 * Shows an option of an open list (Select) before it is pressed with click({ scroll: "none" }). The site version of
 * revealOption in preview/tests/helpers.ts (the site suite does not import the preview helpers), with one more step for
 * lists inside a preview frame. See docs/web/pages/verification-stability.md, section 6, rule 6.
 *
 * Playwright's default click scroll (scrollIntoViewIfNeeded) also scrolls the document whose scroll the open list locks;
 * the list can then move between the press and the release, and nothing is chosen (Issue #67). This function never
 * scrolls the document that holds the list:
 * 1. In the list's document: it waits until the list stops moving (the open animation and the list's own scroll), then, if
 *    the option is outside the nearest scrollable box (the list) or something else covers its centre, it changes only that
 *    box's scrollTop so the option sits in the middle of the box.
 * 2. In the page: a preview frame can extend past the page viewport (the gallery stage scales a 1440 × 645 frame), so an
 *    option can be inside the frame's viewport but outside the page's. The function then scrolls the page's own document,
 *    which moves the frame as a whole; the frame's document, whose scroll the list locks, does not move.
 * It fails at once, with the reason, when the option is still outside a viewport afterwards.
 * It waits for animation frames, so it cannot be used while page.clock pauses the clock.
 */
export async function revealOption(option: Locator) {
  await option.evaluate(async (el) => {
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
    const scroller = () => {
      for (let b = el.parentElement; b && b !== document.body && b !== document.documentElement; b = b.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(b).overflowY) && b.scrollHeight > b.clientHeight) return b
      }
      return null
    }
    // Wait for the open animation (data-starting-style, finite animations and transitions) and the list's own scroll on
    // opening (it shows the chosen option). A scroll before they end can be undone by them.
    const popup = el.closest("[data-open]") ?? el.parentElement ?? el
    let last = ""
    let same = 0
    for (let i = 0; same < 3; i++) {
      if (i >= 300) throw new Error("revealOption: the open list did not stop moving")
      await frame()
      const finite = popup.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().iterations !== Infinity)
      await Promise.all(finite.map((a) => a.finished.catch(() => undefined)))
      const box = scroller()
      const starting = popup.hasAttribute("data-starting-style")
      const key = `${starting} ${box?.scrollTop} ${box?.clientHeight} ${el.getBoundingClientRect().top.toFixed(1)}`
      same = !starting && key === last ? same + 1 : 0
      last = key
    }
    const box = scroller()
    if (box) {
      const r = el.getBoundingClientRect()
      const c = box.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (!(r.top >= c.top && r.bottom <= c.bottom && hit !== null && el.contains(hit))) {
        box.scrollTop += r.top - c.top - (c.height - r.height) / 2
        await frame()
        await frame()
      }
    }
    const r = el.getBoundingClientRect()
    if (r.top < 0 || r.bottom > window.innerHeight || r.left < 0 || r.right > window.innerWidth) {
      throw new Error(
        `revealOption: the option is outside the viewport of its document after the list stopped moving (top ${Math.round(r.top)}, bottom ${Math.round(r.bottom)}, viewport height ${window.innerHeight}). ` +
          "Content above the trigger may have changed while the list was open (docs/web/pages/verification-stability.md, section 6, rule 8)."
      )
    }
  })
  const page = option.page()
  const viewport = page.viewportSize()
  if (!viewport) return
  const inside = (b: { y: number; height: number } | null) => b !== null && b.y >= 0 && b.y + b.height <= viewport.height
  let b = await option.boundingBox()
  if (b && !inside(b)) {
    const dy = b.y + b.height / 2 - viewport.height / 2
    await page.evaluate(async (d) => {
      window.scrollBy({ top: d, behavior: "instant" })
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    }, dy)
    b = await option.boundingBox()
  }
  if (!inside(b)) {
    throw new Error(`revealOption: the option is outside the page viewport (box ${JSON.stringify(b)}, viewport height ${viewport.height}).`)
  }
}
