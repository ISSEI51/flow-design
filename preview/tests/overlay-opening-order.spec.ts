import { expect, test, type Locator, type Page } from "@playwright/test"
import { writeFileSync } from "node:fs"

import { openedOverlay } from "./helpers"
import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"
import { noteWidthFailure, saveWidthFailure } from "./overlay-width-failure"

// 外側の Overlay（Dialog、Alert Dialog、Popover）が開く動きの途中で、中の Select、Combobox、Multi Select を開く順序の検品。
// 利用者が、外側が開き終わる前（拡大の動きの --duration-normal、現行 180ms の間）に中のメニューを開いた場合と同じ順序である。
// PR #14 で、既存の検品は「開き終わってから操作する」順序にした（検品の範囲が減った）。この spec が、その順序を確かめる。
// - 外側の開く動き（CSS の transition）を、Web Animations の pause で途中に止めてから中のメニューを開き、動きを再開する
//   （CPU の負荷に頼らず、毎回、動きの途中で開く）。
// - この順序では、ブラウザが ResizeObserver の通知の持ち越しを報告する場合がある。page-errors.ts は、条件をすべて満たす
//   報告だけを失敗にせず、記録と注記に残す（docs/web/pages/verification-stability.md の 7 章）。
// - 利用者への影響がないことを、動きが終わった後の状態で確かめる：メニューの幅がトリガーの幅と一致する、メニューが
//   トリガーに接している（上か下）、選べる、選んだ値が反映される。

collectPageErrors(test)

/** 外側の Overlay の開く動きが始まるのを待ち、途中で止める。止めた動きの数を返す */
async function pauseOpening(outer: Locator) {
  await expect(outer).toBeVisible()
  await expect
    .poll(() => outer.evaluate((el) => el.getAnimations().filter((a) => a.playState === "running").length))
    .toBeGreaterThan(0)
  const paused = await outer.evaluate((el) => {
    const running = el.getAnimations().filter((a) => a.playState === "running")
    for (const a of running) a.pause()
    return running.length
  })
  expect(paused).toBeGreaterThan(0)
  // 拡大の途中（scale が 1 未満）で止まっている
  // Tailwind の scale-95 は CSS の scale の属性（transform ではない）
  const scale = await outer.evaluate((el) => {
    const s = getComputedStyle(el).scale
    return s === "none" ? 1 : parseFloat(s)
  })
  expect(scale).toBeLessThan(1)
}

// Popover の対象だけ。opacity の transition が残っていても、scale がすでに 1 なら停止しない。
// 確認と停止を同じ page.evaluate に入れ、Playwright の往復の間に拡大が終わる余地をなくす。
async function pauseRunningScale(el: Element, readyTimeoutMs: number) {
  const running = el.getAnimations().filter((a) => a.playState === "running")
  const scaleTransition = running.find((a) => "transitionProperty" in a && a.transitionProperty === "scale")
  const readScale = () => {
    const value = getComputedStyle(el).scale
    return value === "none" ? 1 : parseFloat(value)
  }
  const scale = readScale()
  if (!scaleTransition || !(scale < 1)) {
    return { requested: false, readiness: "not-requested", pending: false, playState: "", scaleAfter: scale }
  }
  for (const a of running) a.pause()
  // ready resolves only after the pending pause has completed. A rejected or
  // unresolved ready, a finished/cancelled animation, or an endpoint scale fails.
  const readiness = await new Promise<"resolved" | "rejected" | "timed-out">((resolve) => {
    const timer = setTimeout(() => resolve("timed-out"), readyTimeoutMs)
    scaleTransition.ready.then(
      () => { clearTimeout(timer); resolve("resolved") },
      () => { clearTimeout(timer); resolve("rejected") },
    )
  })
  return {
    requested: true,
    readiness,
    pending: scaleTransition.pending,
    playState: scaleTransition.playState,
    scaleAfter: readScale(),
  }
}

async function pauseScaleOpening(outer: Locator) {
  await expect(outer).toBeVisible()
  let stopped: Awaited<ReturnType<typeof pauseRunningScale>> | undefined
  await expect.poll(async () => {
    const result = await outer.evaluate(pauseRunningScale, 4000)
    if (result.requested) stopped = result
    return result.requested
  }).toBe(true)
  expect(stopped?.readiness, "scale transition pause must complete within the existing 5-second expect budget").toBe("resolved")
  expect(stopped?.pending, "scale transition must not be pending").toBe(false)
  expect(stopped?.playState, "scale transition must remain paused").toBe("paused")
  expect(stopped?.scaleAfter).toBeLessThan(1)
}

/** 止めた動きを再開する */
const resumeOpening = (outer: Locator) => outer.evaluate((el) => el.getAnimations().forEach((a) => a.playState === "paused" && a.play()))

/** 動きが終わった後の、メニューとトリガーの位置の関係 */
async function expectMenuFitsTrigger(page: Page, trigger: Locator, menuSelector: string) {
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

/** 親が scale 中でも、Select の anchor 幅はトリガーのレイアウト幅を使う。 */
async function expectSelectAnchorUsesLayoutWidth(trigger: Locator, menu: Locator) {
  const layoutWidth = await trigger.evaluate((el) => (el as HTMLElement).offsetWidth)
  const anchorWidth = await menu.evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue("--anchor-width")))
  expect(Math.abs(anchorWidth - layoutWidth)).toBeLessThanOrEqual(1)
}

test.describe("opening a menu while the outer overlay is still opening", { tag: "@webkit" }, () => {
  test.afterEach(async ({}, info) => {
    try { await saveWidthFailure(info) } catch { /* Keep the original test result. */ }
  })

  test("Combobox inside a Dialog", async ({ page }) => {
    await page.goto("/#/combobox")
    await page.getByRole("heading", { level: 1 }).waitFor()
    await page.getByTestId("combobox-dialog-trigger").click()
    const dialog = page.getByRole("dialog", { name: "配送の条件を編集" })
    await pauseOpening(dialog)
    const account = page.getByTestId("combobox-dialog-account")
    await account.click()
    await expect(page.locator("[data-slot=combobox-content][data-open]")).toBeVisible()
    await resumeOpening(dialog)
    await openedOverlay(dialog)
    await expectMenuFitsTrigger(page, account, "[data-slot=combobox-content][data-open]")
    await page.locator("[data-slot=combobox-input]").fill("ほくせい")
    await page.getByRole("option", { name: "北星物流株式会社" }).click()
    await expect(account).toHaveText(/北星物流株式会社/)
    await expect(dialog).toBeVisible()
  })

  test("Multi Select inside a Dialog", async ({ page }) => {
    await page.goto("/#/combobox")
    await page.getByRole("heading", { level: 1 }).waitFor()
    await page.getByTestId("combobox-dialog-trigger").click()
    const dialog = page.getByRole("dialog", { name: "配送の条件を編集" })
    await pauseOpening(dialog)
    const regions = page.getByTestId("combobox-dialog-regions")
    await regions.locator("[data-slot=multi-select-trigger]").click()
    await expect(page.locator("[data-slot=combobox-content][data-open]")).toBeVisible()
    await resumeOpening(dialog)
    await openedOverlay(dialog)
    await expectMenuFitsTrigger(page, regions.locator("[data-slot=multi-select-trigger]"), "[data-slot=combobox-content][data-open]")
    await page.getByRole("option", { name: "東京都" }).click()
    await expect(regions).toContainText("東京都")
    await expect(dialog).toBeVisible()
  })

  test("Select inside a Dialog", async ({ page }) => {
    await page.goto("/#/dialog")
    await page.getByRole("heading", { level: 1 }).waitFor()
    await page.getByTestId("dialog-select-trigger").click()
    const dialog = page.getByTestId("dialog-select")
    await pauseOpening(dialog)
    const select = page.getByTestId("dialog-select-field")
    await select.click()
    const menu = page.locator("[data-slot=select-content][data-open]")
    await expect(menu).toBeVisible()
    await expectSelectAnchorUsesLayoutWidth(select, menu)
    await resumeOpening(dialog)
    await openedOverlay(dialog)
    await expectMenuFitsTrigger(page, select, "[data-slot=select-content][data-open]")
    await page.getByRole("option", { name: "請求管理" }).click()
    await expect(page.getByRole("listbox")).toBeHidden()
    await expect(select).toHaveText(/請求管理/)
    await expect(dialog).toBeVisible()
  })

  test("Select inside a Popover", async ({ page }) => {
    // この検品は、motion-safe の拡大が存在する条件でだけ成立する。
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.goto("/#/popover")
    await page.getByRole("heading", { level: 1 }).waitFor()
    await page.getByTestId("popover-filter-trigger").click()
    const popover = page.getByTestId("popover-filter")
    await pauseScaleOpening(popover)
    const select = page.getByTestId("popover-filter-owner")
    await select.click()
    await expect(page.locator("[data-slot=select-content][data-open]")).toBeVisible()
    await resumeOpening(popover)
    await openedOverlay(popover)
    await expectMenuFitsTrigger(page, select, "[data-slot=select-content][data-open]")
    const option = page.getByRole("option").nth(1)
    const label = (await option.textContent())!.trim()
    await option.click()
    await expect(page.getByRole("listbox")).toBeHidden()
    await expect(select).toHaveText(new RegExp(label))
    await expect(popover).toBeVisible()
  })

  test("Select inside an Alert Dialog (bulk owner change)", async ({ page }) => {
    await page.goto("/#/pages-data-list?route=data.list")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").first().click()
    await page.getByTestId("data-list-bulk-owner").click()
    const dialog = page.getByRole("alertdialog")
    await pauseOpening(dialog)
    const select = page.getByTestId("data-list-bulk-owner-choice")
    await select.click()
    const menu = page.locator("[data-slot=select-content][data-open]")
    await expect(menu).toBeVisible()
    await expectSelectAnchorUsesLayoutWidth(select, menu)
    await resumeOpening(dialog)
    await openedOverlay(dialog)
    await expectMenuFitsTrigger(page, select, "[data-slot=select-content][data-open]")
    await page.getByRole("option", { name: "高橋 健" }).click()
    await expect(page.getByRole("listbox")).toBeHidden()
    await expect(dialog.getByRole("button", { name: "1件の担当者を高橋 健に変更" })).toBeVisible()
  })
})

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}
