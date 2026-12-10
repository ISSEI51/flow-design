import type { TestInfo } from "@playwright/test"

// 一時的な診断（非出荷）。run2.sh が、修正前と修正後の両方の tree の preview/tests/ に同じ内容で置き、
// pages-analytics-comparison.spec.ts に import の 1 行と installRoDiag(test) の 1 行を加える（test の本文は変えない）。
// ページの初期化スクリプトで、ResizeObserver の通知と、Select の popup の表示・終了・削除、URL の変更、集計の状態の変化を記録する。
//   - ResizeObserver を包み、observer ごとに作成時のスタック（どの部品の observer か）と、観察する要素を記録する。
//   - 記録の期間（期間の Select の popup が最初に表示されてから、popup が消えて 2 s まで）、callback ごとに、
//     時刻、observer、届いた要素と大きさを記録する。callback の後のマイクロタスクで、すべての observer の観察する要素のうち、
//     最後に届いた大きさ（offsetWidth と offsetHeight）から変わったものを記録する（届かなかった通知の候補）。
//   - Floating UI の Positioner の --available-height と --anchor-width、popup の大きさ、トリガーの位置を、変わったときに記録する。
//   - "ResizeObserver loop completed with undelivered notifications." の window の error の時刻を記録する。
// afterEach で、記録を "RO-DIAG " で始まる 1 行の JSON として標準出力に出す（reporter.mjs が results.jsonl に入れる）。
// 詳しい記録（events）は、通知があった回と、各 project の最初の 2 回だけ。ほかの回は時刻の要約だけ。

const SCRIPT = () => {
  try {
    const w = window as unknown as Record<string, unknown>
    if (w.__fdRoDiag) return
    const MSG = "ResizeObserver loop completed with undelivered notifications."
    const perf = performance.now.bind(performance)
    const now = () => Math.round(perf() * 10) / 10
    const r1 = (n: number) => Math.round(n * 10) / 10
    const MAX = 900
    const events: unknown[] = []
    let recording = false
    let stopAt = Infinity
    const summary = {
      popupMount: [] as number[],
      popupEnding: [] as number[],
      popupUnmount: [] as number[],
      optionPointer: [] as number[],
      hash: [] as [number, string][],
      status: [] as [number, string, string][],
      errors: [] as number[],
      roCallbacks: {} as Record<string, number>,
      changedAfterCallback: 0,
      dropped: 0,
    }
    const push = (e: Record<string, unknown>) => {
      if (events.length < MAX) events.push(e)
      else summary.dropped++
    }
    const desc = (el: Element | null) => {
      if (!el || !(el as Element).tagName) return String(el)
      const slot = el.getAttribute("data-slot") || el.getAttribute("data-testid") || el.getAttribute("role") || ""
      return el.tagName.toLowerCase() + (slot ? `[${slot.slice(0, 40)}]` : "")
    }
    const box = (el: Element) => {
      const h = el as HTMLElement
      if (typeof h.offsetWidth === "number") return [h.offsetWidth, h.offsetHeight]
      const r = el.getBoundingClientRect()
      return [r1(r.width), r1(r.height)]
    }
    const view = () => ({
      iw: window.innerWidth,
      ih: window.innerHeight,
      cw: document.documentElement.clientWidth,
      ch: document.documentElement.clientHeight,
      sy: r1(window.scrollY),
      vvh: window.visualViewport ? r1(window.visualViewport.height) : null,
      bodyOverflow: document.body ? document.body.style.overflow : null,
    })
    const tagOf = (stack: string) => {
      const frames = stack
        .split("\n")
        .slice(1)
        .map((l) => l.replace(/^[^@]*@/, "").replace(/^https?:\/\/[^/]+/, "").replace(/\?[^:]*/, ""))
        .filter((l) => l && !l.includes("ro-diag"))
      return frames.slice(0, 6).map((f) => f.slice(-100))
    }

    type Entry = { id: number; frames: string[]; last: Map<Element, number[]> }
    const registry: Entry[] = []
    const byObserver = new WeakMap<ResizeObserver, Entry>()
    const Original = window.ResizeObserver
    let nextId = 0
    class DiagResizeObserver extends Original {
      constructor(cb: ResizeObserverCallback) {
        const entry: Entry = { id: ++nextId, frames: tagOf(new Error().stack || ""), last: new Map() }
        registry.push(entry)
        super((entries, observer) => {
          if (recording && perf() > stopAt) recording = false
          if (recording) {
            summary.roCallbacks[entry.id] = (summary.roCallbacks[entry.id] ?? 0) + 1
            push({
              k: "ro",
              t: now(),
              id: entry.id,
              n: entries.length,
              e: entries.slice(0, 6).map((en) => [desc(en.target), r1(en.contentRect.width), r1(en.contentRect.height)]),
            })
          }
          for (const en of entries) entry.last.set(en.target, box(en.target))
          try {
            cb(entries, observer)
          } finally {
            if (recording) {
              const at = entry.id
              queueMicrotask(() => {
                const changed: unknown[] = []
                for (const o of registry) {
                  for (const [el, wh] of o.last) {
                    if (!el.isConnected) continue
                    const b = box(el)
                    if (b[0] !== wh[0] || b[1] !== wh[1]) changed.push([o.id, desc(el), wh, b])
                  }
                }
                if (changed.length) {
                  summary.changedAfterCallback++
                  push({ k: "changed", t: now(), after: at, c: changed.slice(0, 8) })
                }
              })
            }
          }
        })
        byObserver.set(this, entry)
      }
      observe(target: Element, options?: ResizeObserverOptions) {
        const entry = byObserver.get(this)
        if (entry && !entry.last.has(target)) entry.last.set(target, box(target))
        return super.observe(target, options)
      }
      unobserve(target: Element) {
        byObserver.get(this)?.last.delete(target)
        return super.unobserve(target)
      }
      disconnect() {
        byObserver.get(this)?.last.clear()
        return super.disconnect()
      }
    }
    window.ResizeObserver = DiagResizeObserver

    let popup: Element | null = null
    let lastPos = ""
    const positioner = () => (popup && popup.parentElement) || null
    const trigger = () => document.querySelector("[data-slot=analysis-period-select]")
    const posRecord = (why: string) => {
      const p = positioner()
      const t = trigger()
      const rec = {
        avail: p ? (p as HTMLElement).style.getPropertyValue("--available-height") : null,
        anchorW: p ? (p as HTMLElement).style.getPropertyValue("--anchor-width") : null,
        pos: p ? [(p as HTMLElement).style.top, (p as HTMLElement).style.left, (p as HTMLElement).style.transform] : null,
        popup: popup && popup.isConnected ? box(popup) : null,
        trig: t ? [r1(t.getBoundingClientRect().y), (t as HTMLElement).offsetWidth, (t as HTMLElement).offsetHeight] : null,
      }
      const key = JSON.stringify(rec)
      if (key === lastPos && why === "style") return
      lastPos = key
      push({ k: "pos", t: now(), why, ...rec, v: view() })
    }

    const posMo = new MutationObserver(() => {
      if (recording && perf() > stopAt) recording = false
      if (recording) posRecord("style")
    })
    const mo = new MutationObserver((records) => {
      for (const m of records) {
        const target = m.target as Element
        if (m.type === "childList") {
          for (const n of Array.from(m.addedNodes)) {
            if (!(n instanceof Element)) continue
            const found = n.matches("[data-slot=select-content]") ? n : n.querySelector("[data-slot=select-content]")
            if (found && !popup && summary.popupMount.length === 0) {
              popup = found
              recording = true
              summary.popupMount.push(now())
              push({ k: "popup-mount", t: now(), v: view() })
              const p = positioner()
              if (p) posMo.observe(p, { attributes: true, attributeFilter: ["style"] })
              posRecord("mount")
            }
          }
          for (const n of Array.from(m.removedNodes)) {
            if (popup && n instanceof Element && (n === popup || n.contains(popup))) {
              summary.popupUnmount.push(now())
              push({ k: "popup-unmount", t: now(), v: view() })
              stopAt = perf() + 2000
              posMo.disconnect()
              popup = null
            }
          }
        } else if (m.type === "attributes") {
          if (popup && target === popup && m.attributeName === "data-ending-style" && popup.hasAttribute("data-ending-style")) {
            summary.popupEnding.push(now())
            push({ k: "popup-ending", t: now(), v: view() })
            posRecord("ending")
          } else if (m.attributeName === "data-status") {
            const id = target.getAttribute("data-testid") || desc(target)
            const value = target.getAttribute("data-status") || ""
            summary.status.push([now(), id.slice(0, 40), value])
            if (recording) push({ k: "status", t: now(), id: id.slice(0, 40), value })
          }
        }
        if (recording && perf() > stopAt) recording = false
      }
    })
    const start = () => {
      mo.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-ending-style", "data-status"] })
    }
    start()
    window.addEventListener(
      "error",
      (e) => {
        if (e.message !== MSG) return
        summary.errors.push(now())
        push({ k: "error", t: now(), v: view() })
        posRecord("error")
      },
      true
    )
    window.addEventListener("hashchange", () => {
      summary.hash.push([now(), location.hash.slice(0, 160)])
      if (recording) push({ k: "hash", t: now() })
    })
    document.addEventListener(
      "pointerdown",
      (e) => {
        const t = e.target as Element | null
        if (t && t.closest && t.closest("[role=option]")) {
          summary.optionPointer.push(now())
          push({ k: "option-pointerdown", t: now(), v: view() })
          posRecord("option")
        }
      },
      true
    )
    w.__fdRoDiag = {
      dump: () => ({
        summary,
        events,
        observers: registry.map((o) => ({ id: o.id, frames: o.frames, observed: Array.from(o.last.keys()).slice(0, 6).map(desc) })),
      }),
    }
  } catch (error) {
    ;(window as unknown as Record<string, unknown>).__fdRoDiagError = String((error as Error)?.stack ?? error).slice(0, 500)
  }
}

type Hooks = {
  beforeEach: (fn: (args: { page: import("@playwright/test").Page }) => Promise<void>) => void
  afterEach: (fn: (args: { page: import("@playwright/test").Page }, info: TestInfo) => Promise<void>) => void
}

export function installRoDiag(test: Hooks) {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(SCRIPT)
  })
  test.afterEach(async ({ page }, info) => {
    const rec = (await page
      .evaluate(() => {
        const g = window as unknown as { __fdRoDiag?: { dump: () => unknown }; __fdRoDiagError?: string }
        return g.__fdRoDiag ? g.__fdRoDiag.dump() : { scriptError: g.__fdRoDiagError ?? "not installed", summary: { errors: [] }, events: [], observers: [] }
      })
      .catch(() => null)) as { summary: { errors: number[] }; events: unknown[]; observers: unknown[] } | null
    const hasError = !!rec && rec.summary.errors.length > 0
    const full = hasError || info.repeatEachIndex < 2 || info.status !== info.expectedStatus
    const out = {
      project: info.project.name,
      repeatEachIndex: info.repeatEachIndex,
      full,
      summary: rec ? rec.summary : null,
      observers: rec && full ? rec.observers : null,
      events: rec && full ? rec.events : null,
    }
    console.log(`RO-DIAG ${JSON.stringify(out)}`)
  })
}
