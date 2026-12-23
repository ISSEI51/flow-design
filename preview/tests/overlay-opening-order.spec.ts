import { expect, test, type Locator, type Page } from "@playwright/test"
import { writeFileSync } from "node:fs"

import { openedOverlay, revealOption, settledBox } from "./helpers"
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
  // 左端：トリガーの左端に揃う（align="start"）。外側の動きが終わると位置を計算し直すため（useMenuAnchor）、ずれは
  // device pixel への丸め（0.5px 以下）だけ。計算し直さない ec5ee0d2 は、開き終わる直前に開く順序で 0.33〜1px ずれたまま
  // 残った（2026-12-18 の手元の計測。Combobox [webkit]、[webkit-mobile]、Multi Select [desktop]、[webkit]、[webkit-mobile]）
  expect(Math.abs(m.x - t.x), `menu x ${m.x}, trigger x ${t.x}`).toBeLessThanOrEqual(0.5)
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

// ---------------------------------------------------------------- メニューの幅の基準：CSS の zoom と scale（item 36 の続き）
// メニュー（Portal で body の中に置く）の表示上の幅と左端が、トリガーの表示上の幅と左端に一致すること。
// - 欄を囲む要素の zoom 1.25 と scale 0.8：外側の zoom と動いていない transform は、トリガーの表示上の大きさに含まれ、
//   メニューにはかからない。ec5ee0d2 は幅を offsetWidth（zoom と transform を含まない）から読み、メニューが欄より
//   zoom 1.25 で 69〜96px 狭く、scale 0.8 で 69〜77px 広かった（独立レビューの計測）
// - html と body の zoom 1.25：zoom はメニューにもかかる。幅だけを確かめる。位置は、Floating UI が CSS の zoom を
//   扱わないため、トリガーからずれる（PR #106 より前から同じ。docs/web/components/select.md の 5 章）
type MenuTarget = { name: string; page: string; trigger: string; menu: string }
const menuTargets: MenuTarget[] = [
  { name: "Select", page: "/#/select", trigger: "[data-testid=select-industry]", menu: "[data-testid=select-industry-content][data-open]" },
  { name: "Combobox", page: "/#/combobox", trigger: "[data-testid=combobox-basic]", menu: "[data-testid=combobox-basic-content][data-open]" },
  {
    name: "Multi Select",
    page: "/#/multi-select",
    trigger: "[data-testid=multi-0] [data-slot=multi-select-trigger]",
    menu: "[data-slot=combobox-content][data-open]",
  },
]

/** 欄（Field）、html、body のいずれかに style を足してから、メニューを開く */
async function openMenuWithStyle(page: Page, target: MenuTarget, where: "field" | "html" | "body", style: string) {
  await page.goto(target.page)
  await page.getByRole("heading", { level: 1 }).waitFor()
  const trigger = page.locator(target.trigger)
  await trigger.evaluate((el, [where, style]) => {
    const element = where === "html" ? document.documentElement : where === "body" ? document.body : el.closest("[data-slot=field]")
    if (!(element instanceof HTMLElement)) throw new Error("no element to style")
    element.style.cssText += `;${style}`
  }, [where, style] as const)
  await trigger.click()
  const menu = page.locator(target.menu)
  await openedOverlay(menu)
  return { trigger, menu }
}

/** メニューの表示上の幅（最小幅より狭いトリガーは最小幅）と、左端 */
async function menuGeometry(trigger: Locator, menu: Locator) {
  const t = (await trigger.boundingBox())!
  const m = (await menu.boundingBox())!
  // メニューの最小幅（CSS の px）を、メニューの表示上の大きさの比で、表示上の px に直す
  const min = await menu.evaluate((el) => {
    const minWidth = parseFloat(getComputedStyle(el).minWidth) || 0
    return (minWidth * el.getBoundingClientRect().width) / ((el as HTMLElement).offsetWidth || 1)
  })
  return { t, m, expectedWidth: Math.max(t.width, min) }
}

test.describe("menu width under CSS zoom and scale around the field", { tag: "@webkit" }, () => {
  const fieldCases = [
    { condition: "zoom 1.25 on the field", style: "zoom: 1.25" },
    { condition: "scale 0.8 on the field", style: "scale: 0.8" },
  ]
  for (const target of menuTargets) {
    for (const { condition, style } of fieldCases) {
      test(`${target.name}: ${condition}`, async ({ page }) => {
        const { trigger, menu } = await openMenuWithStyle(page, target, "field", style)
        const { t, m, expectedWidth } = await menuGeometry(trigger, menu)
        expect(Math.abs(m.width - expectedWidth), `menu ${m.width}px, trigger ${t.width}px`).toBeLessThanOrEqual(1)
        expect(Math.abs(m.x - t.x), `menu x ${m.x}, trigger x ${t.x}`).toBeLessThanOrEqual(1)
      })
    }
    for (const where of ["html", "body"] as const) {
      test(`${target.name}: zoom 1.25 on ${where}`, async ({ page }) => {
        const { trigger, menu } = await openMenuWithStyle(page, target, where, "zoom: 1.25")
        const { t, m, expectedWidth } = await menuGeometry(trigger, menu)
        expect(Math.abs(m.width - expectedWidth), `menu ${m.width}px, trigger ${t.width}px`).toBeLessThanOrEqual(1)
      })
    }
  }

  // 小数の幅の欄（device pixel ratio 2）。Base UI は --anchor-width を device pixel に合わせる（基準の左端と右端を丸める）。
  // --anchor-width が、トリガーの表示上の矩形から同じ計算をした値と一致すること。ec5ee0d2 は整数の offsetWidth を使い、
  // 300.4px の欄で 0.4px（device pixel ratio 2 で 1 device pixel）ずれた（独立レビューの L1）
  test.describe("fractional field width at device pixel ratio 2", () => {
    test.use({ deviceScaleFactor: 2 })
    for (const target of menuTargets) {
      test(`${target.name}: width 300.4px`, async ({ page }) => {
        const { trigger, menu } = await openMenuWithStyle(page, target, "field", "width: 300.4px; max-width: none")
        const expected = await trigger.evaluate((el) => {
          const r = el.getBoundingClientRect()
          const d = devicePixelRatio
          return (Math.round((r.left + scrollX + r.width) * d) - Math.round((r.left + scrollX) * d)) / d
        })
        const anchorWidth = await menu.evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue("--anchor-width")))
        expect(Math.abs(anchorWidth - expected), `--anchor-width ${anchorWidth}px, snapped trigger width ${expected}px`).toBeLessThanOrEqual(0.01)
      })
    }
  })
})

// ---------------------------------------------------------------- 押してから離すまでの文書のスクロール（item 36 の続き）
// Combobox と Multi Select は、トリガーを押した時点で開き、メニューの中の検索欄にフォーカスを移す。検索欄が表示領域の外に
// あると文書がスクロールし、トリガーがポインターの下から移る。Base UI は、離した位置の要素がトリガーでもメニューでもなく、
// ポインターが離した時点のトリガーの矩形（周りに 5px）の外にあれば、開くのを取り消す（cancel-open）。combobox.tsx の
// useReleaseOverPressedTrigger は、離した位置が押した時点のトリガーの矩形（周りに 5px）の中なら、取り消しを止める。
// - html の zoom 1.25 では、メニューは欄から離れた位置に置かれる（Floating UI が CSS の zoom を扱わない。select.md の 5 章の
//   制限）。欄の前に高さ 3000px の要素を足し、どの project でもメニューが表示領域の外に置かれるようにする
// - 押す前に、トリガーを表示領域の上の方（上端から約 160px）に置く。フォーカスによるスクロールの後に、ポインターの下が
//   メニューにならないようにするため（2026-12-19 の手元の計測：macOS の WebKit と Chromium は検索欄を表示領域の中央付近へ、
//   Linux の WebKit（CI と同じ版）は下端付近へスクロールした。中央へのスクロールでは、表示領域の中央付近で押したポインターの
//   下に検索欄が来て、Base UI は取り消さなかった）
// - 押したまま、検索欄にフォーカスが移り、文書がスクロールし、ポインターの下がトリガーでもメニューでもなくなったことを確かめて
//   から離す。Playwright の click は押下と離す操作の間が短く、スクロールが離す前に起きるかは実行ごとに変わる（main の CI run
//   50345534904 の「Multi Select: zoom 1.25 on html」[webkit-mobile]）。手元の Linux の WebKit（CI と同じ版）で、押したまま
//   150ms 待ってから離すと 9 回中 9 回スクロールが先に起き、変更前の実装ではメニューが閉じた
// - 押した時点の矩形の外で離した場合：スクロールの後に、押した時点の矩形の上端から 12px 上（5px の余白の外）へ動かして離すと
//   閉じる。変更の前後で同じ結果になる。開いたままにする条件が、スクロールの後のすべての離す操作に広がっていないことを確かめる
// - 対照：スクロールのない状態で、押したまま押した時点のトリガーの外（右）へ動かして離すと、従来どおり閉じる
test.describe("release after the menu's search field scrolls the page during the press", { tag: "@webkit" }, () => {
  /** html の zoom 1.25 と欄の前の 3000px の要素を足し、トリガーを押したまま、検索欄へのフォーカスで文書がスクロールするまで待つ */
  async function pressUntilFocusScroll(page: Page, target: MenuTarget) {
    await page.goto(target.page)
    await page.getByRole("heading", { level: 1 }).waitFor()
    const trigger = page.locator(target.trigger)
    await trigger.evaluate((el) => {
      const field = el.closest("[data-slot=field]")
      if (!(field instanceof HTMLElement)) throw new Error("no field")
      const spacer = document.createElement("div")
      spacer.style.height = "3000px"
      field.before(spacer)
      document.documentElement.style.zoom = "1.25"
    })
    await trigger.evaluate((el) => {
      el.scrollIntoView({ block: "start" })
      window.scrollBy(0, -160)
    })
    const box = await settledBox(trigger)
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    expect(
      await trigger.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), point),
      "the press point is over the trigger"
    ).toBe(true)
    const scrollBefore = await page.evaluate(() => scrollY)
    await page.mouse.move(point.x, point.y)
    await page.mouse.down()
    const menu = page.locator(target.menu)
    const search = menu.locator("[data-slot=combobox-input]")
    await expect(search).toBeFocused()
    await expect
      .poll(() => page.evaluate(() => scrollY), { message: "focusing the search field scrolled the page" })
      .not.toBe(scrollBefore)
    return { trigger, box, point, menu, search }
  }

  /** 点の下がトリガーかメニューか、点が今のトリガーの矩形（周りに 5px。Base UI の判定）の中か */
  async function underPoint(trigger: Locator, point: { x: number; y: number }) {
    return trigger.evaluate((el, { x, y }) => {
      const hit = document.elementFromPoint(x, y)
      const popup = document.querySelector("[data-slot=combobox-content][data-open]")
      const r = el.getBoundingClientRect()
      return {
        trigger: !!hit && el.contains(hit),
        menu: !!hit && !!popup?.parentElement?.contains(hit),
        nearTrigger: x >= r.left - 5 && x <= r.right + 5 && y >= r.top - 5 && y <= r.bottom + 5,
      }
    }, point)
  }

  for (const target of menuTargets.filter((t) => t.name !== "Select")) {
    test(`${target.name}: releasing without moving keeps the menu open`, async ({ page }) => {
      const { trigger, point, menu, search } = await pressUntilFocusScroll(page, target)
      // 離す位置の下は、トリガーでもメニューでもなく、今のトリガーの矩形の外にある（Base UI が取り消す条件）
      expect(await underPoint(trigger, point), "the trigger and the menu moved away from the pointer").toEqual({
        trigger: false,
        menu: false,
        nearTrigger: false,
      })
      await page.mouse.up()
      // 離した後の mouseup と click の処理が終わるまで待つ
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      await openedOverlay(menu)
      await expect(search).toBeFocused()
    })

    test(`${target.name}: after the scroll, releasing off the pressed trigger's place closes the menu`, async ({ page }) => {
      const { trigger, box, point, menu } = await pressUntilFocusScroll(page, target)
      // 押した時点のトリガーの矩形の上端から 12px 上（Base UI と useReleaseOverPressedTrigger の 5px の余白の外）
      const off = { x: point.x, y: box.y - 12 }
      expect(off.y, "a point above the press-time rectangle inside the viewport").toBeGreaterThan(0)
      expect(await underPoint(trigger, off), "the release point is over neither the trigger nor the menu").toEqual({
        trigger: false,
        menu: false,
        nearTrigger: false,
      })
      await page.mouse.move(off.x, off.y)
      await page.mouse.up()
      await expect(menu).toHaveCount(0)
    })

    test(`${target.name}: moving off the pressed trigger before releasing closes the menu`, async ({ page }) => {
      await page.goto(target.page)
      await page.getByRole("heading", { level: 1 }).waitFor()
      const trigger = page.locator(target.trigger)
      await trigger.scrollIntoViewIfNeeded()
      const box = await settledBox(trigger)
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      const menu = page.locator(target.menu)
      await expect(menu.locator("[data-slot=combobox-input]")).toBeFocused()
      // トリガーの右の 12px（Base UI と useReleaseOverPressedTrigger の 5px の余白の外）。メニューは欄の左端にそろうため、
      // メニューの外でもある
      const viewport = page.viewportSize()!
      const off = { x: Math.min(box.x + box.width + 12, viewport.width - 2), y: box.y + box.height / 2 }
      expect(off.x, "a point right of the trigger inside the viewport").toBeGreaterThan(box.x + box.width + 5)
      await page.mouse.move(off.x, off.y)
      await page.mouse.up()
      await expect(page.locator(target.menu)).toHaveCount(0)
    })
  }
})

// ---------------------------------------------------------------- 外側の動きの終わりの 1px 未満の移動（item 36 の続き）
// 欄を囲む要素の transform の動きの途中でメニューを開き、動きが終わったときに、メニューの位置を計算し直すこと
// （select.tsx と combobox.tsx の useMenuAnchor）。動きの終わりの移動を 0.9px にし、動きの後の欄の左端を「px の整数 + 0.05px」に
// そろえる。Floating UI の autoUpdate（IntersectionObserver）は、計測した位置を px の整数に切り捨てた範囲を監視するため、
// この移動では通知が来ない。計算し直さない実装（ec5ee0d2）では、メニューの左端が動きの途中の位置（約 0.9px 右）のまま残る。
// 計算し直すと、ずれは device pixel への丸めだけになる（device pixel ratio 1〜3 で 0.2px 以下）
test.describe("menu position after the outer animation ends with a sub-pixel move", { tag: "@webkit" }, () => {
  for (const target of menuTargets) {
    test(`${target.name}: translate from 0.9px to 0 on the field`, async ({ page }) => {
      await page.goto(target.page)
      await page.getByRole("heading", { level: 1 }).waitFor()
      const trigger = page.locator(target.trigger)
      await trigger.evaluate((el) => {
        const field = el.closest("[data-slot=field]")
        if (!(field instanceof HTMLElement)) throw new Error("no field")
        const x = el.getBoundingClientRect().x
        const end = Math.ceil(x) - x + 0.05
        field.style.translate = `${end}px 0`
        const animation = field.animate([{ translate: `${end + 0.9}px 0` }, { translate: `${end}px 0` }], { duration: 10000 })
        animation.pause()
        window.__fdSubpixelMove = animation
      })
      await trigger.click()
      const menu = page.locator(target.menu)
      await openedOverlay(menu)
      const before = { t: (await trigger.boundingBox())!, m: (await menu.boundingBox())! }
      expect(Math.abs(before.m.x - before.t.x), `while paused: menu x ${before.m.x}, trigger x ${before.t.x}`).toBeLessThanOrEqual(0.5)
      await page.evaluate(() => window.__fdSubpixelMove!.finish())
      expect(before.t.x - (await trigger.boundingBox())!.x, "the field moved 0.9px to the left").toBeCloseTo(0.9, 1)
      await expect
        .poll(async () => Math.abs((await menu.boundingBox())!.x - (await trigger.boundingBox())!.x), {
          message: "after the animation ends, the menu's left edge follows the field",
        })
        .toBeLessThanOrEqual(0.5)
    })
  }

  // Select の閉じる動きの途中は、外側の動きが終わっても、メニューの位置を計算し直さない（SelectContent の
  // disableAnchorTracking と同じ理由。docs/web/components/select.md の 5 章）。欄を囲む要素の、24px 下から始まる動きを始めで
  // 止めて開き、閉じる動き（10 秒にのばす）の途中で外側の動きを終わらせる。bea21ed8 は、動きの終わりに位置を計算し直し、
  // 閉じる途中のメニューが欄に合わせて上に移った（PR #109 のレビュー）
  test("Select: a closing menu stays in place when the outer animation ends", async ({ page }) => {
    const target = menuTargets[0]
    await page.goto(target.page)
    await page.getByRole("heading", { level: 1 }).waitFor()
    const trigger = page.locator(target.trigger)
    await trigger.evaluate((el) => {
      const field = el.closest("[data-slot=field]")
      if (!(field instanceof HTMLElement)) throw new Error("no field")
      const animation = field.animate([{ translate: "0 24px" }, { translate: "0 0" }], { duration: 10000 })
      animation.pause()
      window.__fdOuterMove = animation
    })
    await trigger.click()
    await openedOverlay(page.locator(target.menu))
    const popup = page.getByTestId("select-industry-content")
    await popup.evaluate((el) => (el as HTMLElement).style.setProperty("--duration-normal", "10s"))
    const positioner = popup.locator("xpath=..")
    const open = (await positioner.boundingBox())!
    await page.keyboard.press("Escape")
    await expect(popup).toHaveAttribute("data-ending-style", "")
    const triggerBefore = (await trigger.boundingBox())!
    await page.evaluate(() => window.__fdOuterMove!.finish())
    expect(triggerBefore.y - (await trigger.boundingBox())!.y, "the field moved 24px up").toBeCloseTo(24, 0)
    await page.evaluate(async () => {
      for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(r))
    })
    await expect(popup, "the menu is still closing").toHaveAttribute("data-ending-style", "")
    const closing = (await positioner.boundingBox())!
    expect(Math.abs(closing.y - open.y), `menu y while open ${open.y}, while closing ${closing.y}`).toBeLessThanOrEqual(0.5)
  })
})

// ---------------------------------------------------------------- 終わらない動き（item 36 の続き）
// 繰り返しが無限の動きは、外側の動きとして扱わず、表示上の幅を使う（終わった後の幅と、計算し直す時点がないため）。
// bea21ed8 は、動きの間としてレイアウトの幅を使い、scale 0.9 が続く欄より、メニューが欄の幅の約 1 割広かった（PR #109 のレビュー）
test.describe("menu width with a never-ending animation around the field", { tag: "@webkit" }, () => {
  for (const target of menuTargets) {
    test(`${target.name}: an infinite scale animation on the field`, async ({ page }) => {
      await page.goto(target.page)
      await page.getByRole("heading", { level: 1 }).waitFor()
      const trigger = page.locator(target.trigger)
      await trigger.evaluate((el) => {
        const field = el.closest("[data-slot=field]")
        if (!(field instanceof HTMLElement)) throw new Error("no field")
        field.animate([{ scale: "0.9" }, { scale: "0.9" }], { duration: 1000, iterations: Infinity })
      })
      await trigger.click()
      const menu = page.locator(target.menu)
      await openedOverlay(menu)
      const { t, m, expectedWidth } = await menuGeometry(trigger, menu)
      expect(Math.abs(m.width - expectedWidth), `menu ${m.width}px, trigger ${t.width}px`).toBeLessThanOrEqual(1)
      expect(Math.abs(m.x - t.x), `menu x ${m.x}, trigger x ${t.x}`).toBeLessThanOrEqual(1)
    })
  }
})

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
    __fdOpeningCapture?: OpeningCapture
    __fdSubpixelMove?: Animation
    __fdOuterMove?: Animation
  }
}
