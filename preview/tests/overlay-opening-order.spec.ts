import { expect, test, type Locator, type Page } from "@playwright/test"
import { writeFileSync } from "node:fs"

import { openedOverlay, revealOption } from "./helpers"
import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"
import { noteWidthFailure, saveWidthFailure } from "./overlay-width-failure"

// 外側の Overlay（Dialog、Alert Dialog、Popover）が開く動きの途中で、中の Select、Combobox、Multi Select を開く順序の検品。
// 利用者が、外側が開き終わる前（拡大の動きの --duration-normal または --duration-slow の間）に中のメニューを開いた場合と同じ順序である。
// PR #14 で、既存の検品は「開き終わってから操作する」順序にした（検品の範囲が減った）。この spec が、その順序を確かめる。
// - 外側の開く動き（CSS の transition）を、Web Animations の pause で途中に止めてから中のメニューを開き、動きを再開する
//   （CPU の負荷に頼らず、毎回、動きの途中で開く）。
// - 止める処理はページの中で行う。外側を開くクリックの前に MutationObserver を登録し、外側の要素から
//   data-starting-style が外れた DOM の変更の直後（同じタスクのマイクロタスク）に、その変更で作られた transition を
//   pause し、各 transition の長さの OPENING_SEEK_FRACTION の位置に置く。この間にブラウザの描画の更新は入らないため、
//   Playwright 側の観測が遅れても（クリックから観測までの時間に関係なく）、止める位置は変わらない。
//   製品の transition（種類、長さ、easing）は変えず、新しい animation も作らない。
// - この順序では、ブラウザが ResizeObserver の通知の持ち越しを報告する場合がある。page-errors.ts は、条件をすべて満たす
//   報告だけを失敗にせず、記録と注記に残す（docs/web/pages/verification-stability.md の 7 章）。
// - 利用者への影響がないことを、動きが終わった後の状態で確かめる：メニューの幅がトリガーの幅と一致する、メニューが
//   トリガーに接している（上か下）、選べる、選んだ値が反映される。

collectPageErrors(test)

/** 止める位置（各 transition の長さに対する割合）。0 と 1 の間で、拡大の途中（scale が 1 未満）になる位置 */
const OPENING_SEEK_FRACTION = 0.1

type AnimationRecord = {
  property: string
  playState: string
  pending: boolean
  currentTime: number | null
  duration: number | null
  progress: number | null
}

type OpeningCaptureRecord = {
  selector: string
  status: "waiting" | "awaiting-ready" | "captured" | "no-scale-transition"
  readiness: "not-requested" | "resolved" | "rejected" | "timed-out"
  paused: number
  atRemoval: AnimationRecord[] | null
  afterSeek: { scale: number; opacity: string; animations: AnimationRecord[] } | null
  atReady: { scale: number; opacity: string; animations: AnimationRecord[] } | null
}

type OpeningCapture = { record: OpeningCaptureRecord; element: Element | null; scale: Animation | null }

/**
 * 外側を開くクリックの前に呼ぶ。selector に一致する要素から data-starting-style が外れた直後に、
 * その要素の running の animation（opacity と scale の transition）をすべて pause し、途中の位置に置く。
 */
async function prepareOpeningPause(page: Page, selector: string) {
  await page.evaluate(({ selector, seekFraction, readyTimeoutMs }) => {
    const describe = (a: Animation) => {
      const timing = a.effect?.getComputedTiming()
      return {
        property: "transitionProperty" in a ? String(a.transitionProperty) : a.constructor.name,
        playState: a.playState,
        pending: a.pending,
        currentTime: typeof a.currentTime === "number" ? a.currentTime : null,
        duration: typeof timing?.duration === "number" ? timing.duration : null,
        progress: timing?.progress ?? null,
      }
    }
    const readState = (el: Element) => {
      const css = getComputedStyle(el)
      return {
        scale: css.scale === "none" ? 1 : parseFloat(css.scale),
        opacity: css.opacity,
        animations: el.getAnimations().map(describe),
      }
    }
    const capture: OpeningCapture = {
      record: { selector, status: "waiting", readiness: "not-requested", paused: 0, atRemoval: null, afterSeek: null, atReady: null },
      element: null,
      scale: null,
    }
    window.__fdOpeningCapture = capture
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const el = mutation.target
        // 属性があった（oldValue が null でない）要素から外れた変更だけを対象にする
        if (!(el instanceof Element) || mutation.oldValue === null || el.hasAttribute("data-starting-style") || !el.matches(selector)) continue
        observer.disconnect()
        capture.element = el
        // getAnimations() はスタイルを更新するため、data-starting-style が外れたことによる transition がここで作られる
        const running = el.getAnimations().filter((a) => a.playState === "running")
        capture.record.atRemoval = running.map(describe)
        const scale = running.find((a) => "transitionProperty" in a && a.transitionProperty === "scale")
        if (!scale) {
          capture.record.status = "no-scale-transition"
          return
        }
        capture.scale = scale
        for (const a of running) a.pause()
        capture.record.paused = running.length
        for (const a of running) {
          const duration = a.effect?.getComputedTiming().duration
          if (typeof duration === "number" && Number.isFinite(duration) && duration > 0) a.currentTime = duration * seekFraction
        }
        capture.record.afterSeek = readState(el)
        capture.record.status = "awaiting-ready"
        const timer = setTimeout(() => finish("timed-out"), readyTimeoutMs)
        const finish = (readiness: OpeningCaptureRecord["readiness"]) => {
          if (capture.record.status !== "awaiting-ready") return
          clearTimeout(timer)
          capture.record.readiness = readiness
          capture.record.atReady = readState(el)
          capture.record.status = "captured"
        }
        scale.ready.then(() => finish("resolved"), () => finish("rejected"))
        return
      }
    })
    observer.observe(document.documentElement, {
      subtree: true, attributes: true, attributeFilter: ["data-starting-style"], attributeOldValue: true,
    })
  }, { selector, seekFraction: OPENING_SEEK_FRACTION, readyTimeoutMs: 4000 })
}

/** prepareOpeningPause で止めた外側の開く動きが、外側の要素の上で、拡大の途中に止まっている */
async function expectOpeningPaused(outer: Locator) {
  await expect(outer).toBeVisible()
  const page = outer.page()
  const readStatus = () => page.evaluate(() => window.__fdOpeningCapture?.record.status ?? "not-prepared")
  try {
    await expect.poll(readStatus, { message: "the opening transition must be captured when data-starting-style is removed" })
      .not.toMatch(/^(waiting|awaiting-ready)$/)
  } finally {
    const record = await page.evaluate(() => window.__fdOpeningCapture?.record ?? null).catch(() => null)
    await test.info().attach("overlay-opening-capture.json", { body: JSON.stringify(record, null, 2), contentType: "application/json" })
  }
  // 確認の時点の状態を、外側の要素から読み直す
  const live = await outer.evaluate((el) => {
    const capture = window.__fdOpeningCapture
    const scale = capture?.scale ?? null
    const timing = scale?.effect?.getComputedTiming()
    const css = getComputedStyle(el)
    return {
      status: capture?.record.status ?? "not-prepared",
      sameElement: capture?.element === el,
      paused: capture?.record.paused ?? 0,
      readiness: capture?.record.readiness ?? "not-requested",
      attached: scale ? el.getAnimations().includes(scale) : false,
      playState: scale?.playState ?? "",
      pending: scale?.pending ?? false,
      progress: timing?.progress ?? null,
      // Tailwind の scale-95 は CSS の scale の属性（transform ではない）
      scale: css.scale === "none" ? 1 : parseFloat(css.scale),
    }
  })
  expect(live.status, "the outer overlay must start a scale transition when it opens").toBe("captured")
  expect(live.sameElement, "the captured transition must belong to the outer overlay under test").toBe(true)
  expect(live.paused).toBeGreaterThan(0)
  expect(live.readiness, "scale transition pause must complete within the existing 5-second expect budget").toBe("resolved")
  expect(live.attached, "the original scale transition must remain attached").toBe(true)
  expect(live.pending, "scale transition must not be pending").toBe(false)
  expect(live.playState, "scale transition must remain paused").toBe("paused")
  expect(live.progress, "scale transition must be between its endpoints").toBeGreaterThan(0)
  expect(live.progress, "scale transition must be between its endpoints").toBeLessThan(1)
  // 拡大の途中（scale が 1 未満）で止まっている
  expect(live.scale).toBeLessThan(1)
}

/** 止めた動きを再開する */
const resumeOpening = (outer: Locator) => outer.evaluate((el) => el.getAnimations().forEach((a) => a.playState === "paused" && a.play()))

/** 幅の assert が失敗したときに、トリガー、メニュー、外側の Overlay の状態を記録する（assert の結果は変えない） */
async function attachWidthFailure(trigger: Locator, menu: Locator, outer: Locator, measured: object) {
  const elements = await Promise.all([trigger.elementHandle({ timeout: 1000 }), menu.elementHandle({ timeout: 1000 })])
  const state = await outer.evaluate((el, [triggerEl, menuEl]) => {
    const box = (target: Element | null) => {
      if (!target) return null
      const rect = target.getBoundingClientRect()
      const css = getComputedStyle(target)
      return {
        x: rect.x, y: rect.y, width: rect.width, height: rect.height,
        offsetWidth: target instanceof HTMLElement ? target.offsetWidth : null,
        cssWidth: css.width, minWidth: css.minWidth, scale: css.scale,
        transitionProperty: css.transitionProperty, transitionDuration: css.transitionDuration,
        startingStyle: target.hasAttribute("data-starting-style"),
        animations: target.getAnimations().map((a) => ({
          property: "transitionProperty" in a ? String(a.transitionProperty) : a.constructor.name,
          playState: a.playState,
          pending: a.pending,
          currentTime: typeof a.currentTime === "number" ? a.currentTime : null,
          progress: a.effect?.getComputedTiming().progress ?? null,
        })),
      }
    }
    const positioner = menuEl?.parentElement ?? null
    return {
      dpr: devicePixelRatio,
      viewport: { width: innerWidth, height: innerHeight },
      trigger: box(triggerEl), menu: box(menuEl), positioner: box(positioner), outer: box(el),
      anchorWidth: positioner ? getComputedStyle(positioner).getPropertyValue("--anchor-width").trim() : null,
      capture: window.__fdOpeningCapture?.record ?? null,
    }
  }, elements)
  await test.info().attach("overlay-width-state.json", {
    body: JSON.stringify({ measured, state }, null, 2),
    contentType: "application/json",
  })
}

/** 動きが終わった後の、メニューとトリガーの位置の関係 */
async function expectMenuFitsTrigger(page: Page, trigger: Locator, menuSelector: string, outer: Locator) {
  const menu = page.locator(menuSelector)
  await openedOverlay(menu)
  const t = (await trigger.boundingBox())!
  const m = (await menu.boundingBox())!
  // 幅：トリガーの幅に従う（メニューの最小幅より狭いトリガーは、最小幅）
  const min = await menu.evaluate((el) => parseFloat(getComputedStyle(el).minWidth) || 0)
  const widthDelta = Math.abs(m.width - Math.max(t.width, min))
  try {
    expect(widthDelta).toBeLessThanOrEqual(1)
  } catch (widthError) {
    const info = test.info()
    try { await attachWidthFailure(trigger, menu, outer, { triggerBox: t, menuBox: m, minWidth: min, widthDelta }) }
    catch { /* Keep the original width Error. */ }
    if (info.title === "Combobox inside a Dialog" && info.project.name === "desktop") {
      try { noteWidthFailure(info, page, { triggerBox: t, menuBox: m, minWidth: min, widthDelta }) }
      catch { /* Keep the original width Error. */ }
    }
    if (info.title === "Combobox inside a Dialog" && info.project.name === "webkit") {
      const original = { triggerBox: t, menuBox: m, minWidth: min, widthDelta }
      try {
        writeFileSync(info.outputPath("overlay-width-failure.json"), JSON.stringify(original, null, 2))
      } catch {
        try { console.error(`OVERLAY-WIDTH-OUTPUT-FAILED ${JSON.stringify(original)}`) } catch { /* Keep the width failure. */ }
      }
    }
    throw widthError
  }
  // 位置：トリガーの上か下に接している（間隔は sideOffset の範囲）
  const gap = m.y >= t.y + t.height ? m.y - (t.y + t.height) : t.y - (m.y + m.height)
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThanOrEqual(16)
}

/** 親が scale 中でも、メニュー（Select、Combobox、Multi Select）の anchor 幅はトリガーのレイアウト幅を使う。 */
async function expectAnchorUsesLayoutWidth(trigger: Locator, menu: Locator) {
  const layoutWidth = await trigger.evaluate((el) => (el as HTMLElement).offsetWidth)
  const anchorWidth = await menu.evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue("--anchor-width")))
  expect(Math.abs(anchorWidth - layoutWidth)).toBeLessThanOrEqual(1)
}

type UntrackedEndSeek = {
  time: number
  /** 動きの終わりの時刻（delay + activeDuration） */
  end: number
  scale: string
  width: number
  finalWidth: number
  /** その位置の表示上の幅を --anchor-width に使った場合に、動きの後に残る幅の差（device pixel に合わせた幅の差） */
  snappedWidthError: number
}

/**
 * prepareOpeningPause で止めた外側の開く動きを、動きの終わりの直前の、次の位置に置き直す。
 * 利用者が、外側が開き終わる直前にメニューを開いた場合と同じ状態になる。
 * - その位置から動きの終わりまでの、トリガーの表示上の位置と大きさの変化を、Floating UI の autoUpdate が受け取らない。
 *   autoUpdate（@floating-ui/dom 1.8.0 の observeMove）の IntersectionObserver は、最後に計測した時点のトリガーの位置を
 *   px の整数に切り捨てた範囲を、交差の割合のしきい値で監視する。その範囲に収まる変化では通知が来ず、計算し直さないことがある。変化は外側の scale（transform）に
 *   よるため、ResizeObserver も通知しない
 * - そのような位置のうち、トリガーの表示上の幅（Base UI が --anchor-width に使う、device pixel に合わせた幅）と動きの後の
 *   幅の差が最も大きい位置
 * 表示上の幅を --anchor-width に使う実装では、動きの後もメニューの幅がこの差だけ狭いまま残る（CI の Quality run
 * 49293212430、50021256175 の Multi Select inside a Dialog [desktop]：430px のトリガーに 428px のメニュー）。
 * 差が 1px を超える位置があるかは、外側とトリガーの位置と大きさによる（2026-12-17 の macOS の計測：Multi Select は desktop と
 * webkit で 2px、mobile で 0.76px、webkit-mobile で 0.67px）。差が 1px 以下の画面でも、同じ順序で開き、動きの後の幅を確かめる。
 * 動きを止めたまま各位置へ動かして測る（描画の更新を挟まない）。動きの終わりの直前（0.25ms 前）の位置は、常に条件を満たす。
 */
async function seekOpeningIntoUntrackedEnd(trigger: Locator) {
  const chosen = await trigger.evaluate((el): UntrackedEndSeek | null => {
    const capture = window.__fdOpeningCapture
    const outer = capture?.element
    const scale = capture?.scale
    // 動きの終わりの時刻。transition-delay がある場合も、動きの終わりの位置を基準にする。
    const timing = scale?.effect?.getComputedTiming()
    const start = typeof timing?.delay === "number" ? timing.delay : 0
    const end = typeof timing?.activeDuration === "number" ? start + timing.activeDuration : NaN
    if (!outer || !scale || !Number.isFinite(end)) return null
    const paused = outer.getAnimations().filter((a) => a.playState === "paused")
    const seek = (time: number) => {
      for (const a of paused) a.currentTime = time
      return el.getBoundingClientRect()
    }
    const root = document.documentElement
    const dpr = devicePixelRatio
    const snapped = (r: DOMRect) => (Math.round(r.right * dpr) - Math.round(r.left * dpr)) / dpr
    const final = seek(end)
    let best: { time: number; width: number; error: number } | null = null
    for (let time = end - 0.25; time > start; time -= 0.25) {
      const r = seek(time)
      const untracked = final.left >= Math.floor(r.left) && final.top >= Math.floor(r.top)
        && root.clientWidth - final.right >= Math.floor(root.clientWidth - r.right)
        && root.clientHeight - final.bottom >= Math.floor(root.clientHeight - r.bottom)
      if (!untracked) break
      const error = snapped(final) - snapped(r)
      if (!best || error > best.error) best = { time, width: r.width, error }
    }
    if (!best) return null
    seek(best.time)
    return {
      time: best.time, end, scale: getComputedStyle(outer).scale,
      width: best.width, finalWidth: final.width, snappedWidthError: best.error,
    }
  })
  await test.info().attach("overlay-opening-seek.json", { body: JSON.stringify(chosen, null, 2), contentType: "application/json" })
  expect(chosen, "the opening transition must have a position just before its end").not.toBeNull()
}

test.describe("opening a menu while the outer overlay is still opening", { tag: "@webkit" }, () => {
  test.afterEach(async ({}, info) => {
    try { await saveWidthFailure(info) } catch { /* Keep the original test result. */ }
  })

  test("Combobox inside a Dialog", async ({ page }) => {
    await page.goto("/#/combobox")
    await page.getByRole("heading", { level: 1 }).waitFor()
    await prepareOpeningPause(page, "[data-slot=dialog-content]")
    await page.getByTestId("combobox-dialog-trigger").click()
    const dialog = page.getByRole("dialog", { name: "配送の条件を編集" })
    await expectOpeningPaused(dialog)
    const account = page.getByTestId("combobox-dialog-account")
    await account.click()
    const menu = page.locator("[data-slot=combobox-content][data-open]")
    await expect(menu).toBeVisible()
    await expectAnchorUsesLayoutWidth(account, menu)
    await resumeOpening(dialog)
    await openedOverlay(dialog)
    await expectMenuFitsTrigger(page, account, "[data-slot=combobox-content][data-open]", dialog)
    await page.locator("[data-slot=combobox-input]").fill("ほくせい")
    await page.getByRole("option", { name: "北星物流株式会社" }).click({ scroll: "none" })
    await expect(account).toHaveText(/北星物流株式会社/)
    await expect(dialog).toBeVisible()
  })

  test("Multi Select inside a Dialog", async ({ page }) => {
    await page.goto("/#/combobox")
    await page.getByRole("heading", { level: 1 }).waitFor()
    await prepareOpeningPause(page, "[data-slot=dialog-content]")
    await page.getByTestId("combobox-dialog-trigger").click()
    const dialog = page.getByRole("dialog", { name: "配送の条件を編集" })
    await expectOpeningPaused(dialog)
    const regions = page.getByTestId("combobox-dialog-regions")
    await regions.locator("[data-slot=multi-select-trigger]").click()
    const menu = page.locator("[data-slot=combobox-content][data-open]")
    await expect(menu).toBeVisible()
    await expectAnchorUsesLayoutWidth(regions.locator("[data-slot=multi-select-trigger]"), menu)
    await resumeOpening(dialog)
    await openedOverlay(dialog)
    await expectMenuFitsTrigger(page, regions.locator("[data-slot=multi-select-trigger]"), "[data-slot=combobox-content][data-open]", dialog)
    // 都道府県の一覧は枠の中で scroll する。押す候補を、文書を動かさずに枠の中に表示する（helpers.ts の revealOption）
    const tokyo = page.getByRole("option", { name: "東京都" })
    await revealOption(tokyo)
    await tokyo.click({ scroll: "none" })
    await expect(regions).toContainText("東京都")
    await expect(dialog).toBeVisible()
  })

  test("Select inside a Dialog", async ({ page }) => {
    await page.goto("/#/dialog")
    await page.getByRole("heading", { level: 1 }).waitFor()
    await prepareOpeningPause(page, "[data-testid=dialog-select]")
    await page.getByTestId("dialog-select-trigger").click()
    const dialog = page.getByTestId("dialog-select")
    await expectOpeningPaused(dialog)
    const select = page.getByTestId("dialog-select-field")
    await select.click()
    const menu = page.locator("[data-slot=select-content][data-open]")
    await expect(menu).toBeVisible()
    await expectAnchorUsesLayoutWidth(select, menu)
    await resumeOpening(dialog)
    await openedOverlay(dialog)
    await expectMenuFitsTrigger(page, select, "[data-slot=select-content][data-open]", dialog)
    await page.getByRole("option", { name: "請求管理" }).click({ scroll: "none" })
    await expect(page.getByRole("listbox")).toBeHidden()
    await expect(select).toHaveText(/請求管理/)
    await expect(dialog).toBeVisible()
  })

  test("Select inside a Popover", async ({ page }) => {
    // この検品は、motion-safe の拡大が存在する条件でだけ成立する。
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.goto("/#/popover")
    await page.getByRole("heading", { level: 1 }).waitFor()
    await prepareOpeningPause(page, "[data-testid=popover-filter]")
    await page.getByTestId("popover-filter-trigger").click()
    const popover = page.getByTestId("popover-filter")
    await expectOpeningPaused(popover)
    const select = page.getByTestId("popover-filter-owner")
    await select.click()
    await expect(page.locator("[data-slot=select-content][data-open]")).toBeVisible()
    await resumeOpening(popover)
    await openedOverlay(popover)
    await expectMenuFitsTrigger(page, select, "[data-slot=select-content][data-open]", popover)
    const option = page.getByRole("option").nth(1)
    const label = (await option.textContent())!.trim()
    await option.click({ scroll: "none" })
    await expect(page.getByRole("listbox")).toBeHidden()
    await expect(select).toHaveText(new RegExp(label))
    await expect(popover).toBeVisible()
  })

  test("Select inside an Alert Dialog (bulk owner change)", async ({ page }) => {
    await page.goto("/#/pages-data-list?route=data.list")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").first().click()
    await prepareOpeningPause(page, "[role=alertdialog]")
    await page.getByTestId("data-list-bulk-owner").click()
    const dialog = page.getByRole("alertdialog")
    await expectOpeningPaused(dialog)
    const select = page.getByTestId("data-list-bulk-owner-choice")
    await select.click()
    const menu = page.locator("[data-slot=select-content][data-open]")
    await expect(menu).toBeVisible()
    await expectAnchorUsesLayoutWidth(select, menu)
    await resumeOpening(dialog)
    await openedOverlay(dialog)
    await expectMenuFitsTrigger(page, select, "[data-slot=select-content][data-open]", dialog)
    await page.getByRole("option", { name: "高橋 健" }).click({ scroll: "none" })
    await expect(page.getByRole("listbox")).toBeHidden()
    await expect(dialog.getByRole("button", { name: "1件の担当者を高橋 健に変更" })).toBeVisible()
  })
})

// 外側（Dialog）が開き終わる直前にメニューを開く順序。動きの終わりの変化を Floating UI が受け取らない位置で開き、
// 動きが終わった後に、メニューの幅がトリガーの幅と一致することを確かめる（seekOpeningIntoUntrackedEnd を参照）。
// CI で 2 回観測した失敗（Multi Select inside a Dialog [desktop] の幅の差 2px）と同じ状態を、毎回同じ位置で作る。
// メニューの幅をトリガーの表示上の幅から取る実装（修正前）では、2026-12-17 の macOS の計測で Multi Select [desktop]、[webkit]、
// Combobox [webkit]、[webkit-mobile] が 2px の差で失敗した。Combobox [desktop]、[mobile] は、動きの後に IntersectionObserver の
// 通知が来て計算し直された。Multi Select [mobile]、[webkit-mobile] は、条件を満たす位置での差が 1px 以下（0.76px、0.67px）。
test.describe("opening a menu just before the outer overlay finishes opening", { tag: "@webkit" }, () => {
  const cases = [
    { name: "Combobox in a Dialog", field: (page: Page) => page.getByTestId("combobox-dialog-account") },
    {
      name: "Multi Select in a Dialog",
      field: (page: Page) => page.getByTestId("combobox-dialog-regions").locator("[data-slot=multi-select-trigger]"),
    },
  ]
  for (const { name, field: fieldOf } of cases) {
    test(name, async ({ page }) => {
      await page.goto("/#/combobox")
      await page.getByRole("heading", { level: 1 }).waitFor()
      await prepareOpeningPause(page, "[data-slot=dialog-content]")
      await page.getByTestId("combobox-dialog-trigger").click()
      const dialog = page.getByRole("dialog", { name: "配送の条件を編集" })
      await expectOpeningPaused(dialog)
      const field = fieldOf(page)
      await seekOpeningIntoUntrackedEnd(field)
      await field.click()
      const menu = page.locator("[data-slot=combobox-content][data-open]")
      await openedOverlay(menu)
      await resumeOpening(dialog)
      await openedOverlay(dialog)
      await expectMenuFitsTrigger(page, field, "[data-slot=combobox-content][data-open]", dialog)
    })
  }
})

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
    __fdOpeningCapture?: OpeningCapture
  }
}
