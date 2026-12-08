import { rename, rm, writeFile } from "node:fs/promises"
import { performance } from "node:perf_hooks"
import type { Page, TestInfo } from "@playwright/test"

type Box = { x: number; y: number; width: number; height: number }
export type OriginalWidth = { triggerBox: Box; menuBox: Box; minWidth: number; widthDelta: number }

type Identity = { project: string; testId: string; retry: number }
const failures = new Map<string, { page: Page; original: OriginalWidth; identity: Identity; widthCatchMs: number }>()

export function noteWidthFailure(info: TestInfo, page: Page, original: OriginalWidth) {
  failures.set(info.testId, {
    page, original,
    identity: { project: info.project.name, testId: info.testId, retry: info.retry },
    widthCatchMs: performance.now(),
  })
}

function within<T>(task: Promise<T>, ms: number): Promise<{ ok: true; value: T } | { ok: false }> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false }), ms)
    task.then(
      (value) => { clearTimeout(timer); resolve({ ok: true, value }) },
      () => { clearTimeout(timer); resolve({ ok: false }) },
    )
  })
}

// This is called by afterEach, after the original width Error has been rethrown.
export async function saveWidthFailure(info: TestInfo) {
  const failure = failures.get(info.testId)
  failures.delete(info.testId)
  if (!failure) return
  const afterEachStartMs = performance.now()
  const nodeTiming = {
    clock: "node.performance.now" as const,
    widthCatchMs: failure.widthCatchMs,
    afterEachStartMs,
    catchToAfterEachMs: afterEachStartMs - failure.widthCatchMs,
  }
  const fallback = () => {
    try {
      console.error(`OVERLAY-WIDTH-DIAGNOSTIC-SAVE-FAILED ${JSON.stringify({
        schema: 2, identity: failure.identity, original: failure.original,
      })}`)
    } catch { /* Keep the original width Error. */ }
  }
  try {
    const read = failure.page.isClosed() ? { ok: false as const } : await within(failure.page.evaluate(async () => {
      const started = window.performance.now()
      const trigger = document.querySelector<HTMLElement>('[data-testid="combobox-dialog-account"]')
      const menu = document.querySelector<HTMLElement>('[data-slot="combobox-content"][data-open]')
      const positioner = menu?.parentElement ?? null
      const dialog = document.querySelector<HTMLElement>('[data-slot="dialog-content"][data-open]')
      const geometry = (el: HTMLElement | null) => {
        if (!el) return null
        const box = el.getBoundingClientRect()
        const css = getComputedStyle(el)
        const animations = el.getAnimations()
        return {
          x: box.x, y: box.y, width: box.width, height: box.height,
          cssWidth: css.width, minWidth: css.minWidth, scale: css.scale,
          transitionProperty: css.transitionProperty, transitionDuration: css.transitionDuration,
          startingStyle: el.hasAttribute("data-starting-style"),
          animations: animations.slice(0, 4).map((a) => ({
            property: "transitionProperty" in a && (a.transitionProperty === "scale" || a.transitionProperty === "opacity") ? a.transitionProperty : "other",
            state: a.playState, pending: a.pending,
          })),
          animationsOverflow: animations.length > 4,
        }
      }
      const sample = () => ({
        ms: Math.round(window.performance.now() - started),
        trigger: geometry(trigger), positioner: geometry(positioner), menu: geometry(menu), dialog: geometry(dialog),
        anchorWidth: positioner ? getComputedStyle(positioner).getPropertyValue("--anchor-width").trim() : null,
      })
      const initial = sample()
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      return { dpr: devicePixelRatio, viewport: { width: innerWidth, height: innerHeight },
        initial, afterTwoFrames: sample() }
    }), 750)
    const observed = read.ok && read.value?.initial && read.value?.afterTwoFrames
      ? { capture: "recorded" as const, browserEvaluation: {
        clock: "browser.performance.now; ms relative to evaluate start" as const,
        ...read.value,
      } }
      : { capture: "unavailable" as const }
    const path = info.outputPath("overlay-width-failure.json")
    const temporary = `${path}.tmp`
    const controller = new AbortController()
    const written = await within(writeFile(temporary, JSON.stringify({
      schema: 2, identity: failure.identity, original: failure.original, nodeTiming, ...observed,
    }) + "\n", { signal: controller.signal }), 500)
    if (!written.ok) { controller.abort(); void rm(temporary, { force: true }).catch(() => {}); fallback(); return }
    const moved = await within(rename(temporary, path), 500)
    if (!moved.ok) { void rm(temporary, { force: true }).catch(() => {}); fallback() }
  } catch { fallback() }
}
