import { expect, test, type Locator, type Page } from "@playwright/test"

import { animationsDone, css } from "./helpers"
import { collectPageErrors } from "./page-errors"

// 浮かぶ Sidebar（variant="floating"）の検品。
// 画面は preview/src/ssr/floating-layout-harness.tsx。
collectPageErrors(test)

async function open(page: Page, query: string) {
  await page.route("**/ssr.html*", async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, body: (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/floating-layout-harness.tsx") })
  })
  await page.goto(`/ssr.html?${query}`)
  await page.waitForSelector("html[data-ready]")
  await animationsDone(page.locator("body"))
}

const rect = (l: Locator) => l.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } })
const isPhone = (page: Page) => page.viewportSize()!.width < 768
const panelOf = (page: Page) => page.locator("[data-slot=sidebar-container]")
const near = (actual: number, expected: number, tolerance = 1) => expect(Math.abs(actual - expected), `${actual} ≈ ${expected}`).toBeLessThanOrEqual(tolerance)

// 前の要素から Tab で target に移る。Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす（Playwright の WebKit も同じ）。
async function expectTabReaches(page: Page, target: Locator) {
  await target.focus()
  await page.keyboard.press("Shift+Tab")
  await expect(target).not.toBeFocused()
  await expect(page.locator(":focus")).toHaveCount(1)
  await page.keyboard.press("Tab")
  await expect(target).toBeFocused()
}

test.describe("floating Sidebar", { tag: "@webkit" }, () => {
  test("desktop: the panel stands 8px from the edges, inside the width of the standard Sidebar, and the content keeps its place", async ({ page, isMobile }) => {
    test.skip(isMobile, "デスクトップの表示")
    for (const state of ["", "&open=0"]) {
      await open(page, `variant=sidebar&header=bar${state}`)
      const standard = { page: await rect(page.getByTestId("fl-page")), width: (await rect(panelOf(page))).width }
      await open(page, `variant=floating&header=bar${state}`)
      const panel = await rect(panelOf(page))
      const height = page.viewportSize()!.height
      near(panel.left, 8); near(panel.top, 8); near(panel.bottom, height - 8); near(panel.width, standard.width - 16)
      expect(await css(panelOf(page), "border-top-left-radius")).toBe("28px")
      expect(await css(panelOf(page), "box-shadow")).not.toBe("none")
      expect(await rect(page.getByTestId("fl-page"))).toEqual(standard.page)
    }
  })

  test("desktop: collapsed, every control lies whole in the middle of the panel, with its focus ring", async ({ page, browserName, isMobile }) => {
    test.skip(isMobile, "デスクトップの表示")
    await open(page, "variant=floating&header=none&open=0")
    const box = await rect(panelOf(page))
    const controls = panelOf(page).locator("a:visible,button:not([aria-hidden=true]):visible")
    expect(await controls.count()).toBeGreaterThan(5)
    for (const control of await controls.all()) {
      const r = await rect(control)
      near((r.left + r.right) / 2, (box.left + box.right) / 2)
      // 枠 2px と間隔 1px が、パネルの枠（1px）の内側に収まる
      expect(r.left - 3).toBeGreaterThanOrEqual(box.left + 1 - 0.5)
      expect(r.right + 3).toBeLessThanOrEqual(box.right - 1 + 0.5)
    }
    await controls.nth(3).focus()
    await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab")
    const focused = panelOf(page).locator(":focus-visible")
    expect(parseFloat(await css(focused, "outline-offset")) + parseFloat(await css(focused, "outline-width"))).toBeLessThanOrEqual(3)
  })

  test("desktop: the current entry is a pill, and the user menu stands at the lower end", async ({ page, isMobile }) => {
    test.skip(isMobile, "デスクトップの表示")
    await open(page, "variant=floating&header=bar")
    const current = panelOf(page).locator("[aria-current=page]")
    const r = await rect(current)
    expect(parseFloat(await css(current, "border-top-left-radius"))).toBeGreaterThanOrEqual(r.height / 2)
    const user = panelOf(page).getByRole("button", { name: /@/ })
    expect((await rect(panelOf(page))).bottom - (await rect(user)).bottom).toBeLessThanOrEqual(16)
    await user.click()
    const menu = page.getByRole("menu")
    await expect(menu).toBeVisible()
    await animationsDone(menu)
    expect((await rect(menu)).left).toBeGreaterThanOrEqual((await rect(panelOf(page))).right - 1)
  })

  test("the button outside the panel opens and closes it, and Tab reaches a group of the Sidebar and a TooltipTrigger", async ({ page }) => {
    await open(page, "variant=floating&header=bar&tip=1")
    await expectTabReaches(page, page.getByTestId("fl-tip"))
    const trigger = page.getByTestId("fl-trigger")
    expect(await page.locator("[data-slot=sidebar] [data-slot=sidebar-trigger]").count()).toBe(0)
    if (isPhone(page)) {
      await expect(trigger).toHaveAttribute("aria-expanded", "false")
      await trigger.click()
      const sheet = page.locator("[data-slot=sidebar][data-mobile=true]")
      await expect(sheet).toBeVisible()
      await animationsDone(sheet)
      const r = await rect(sheet)
      const { height } = page.viewportSize()!
      near(r.left, 8); near(r.top, 8); near(r.bottom, height - 8)
      expect(await css(sheet, "border-top-right-radius")).toBe("28px")
      const current = sheet.locator("[aria-current=page]")
      expect(parseFloat(await css(current, "border-top-left-radius"))).toBeGreaterThanOrEqual((await rect(current)).height / 2)
      await expectTabReaches(page, sheet.getByRole("button", { name: "レポート", exact: true }))
      await page.keyboard.press("Escape")
      await expect(sheet).toBeHidden()
      await expect(trigger).toBeFocused()
      return
    }
    await expect(trigger).toHaveAttribute("aria-expanded", "true")
    await expectTabReaches(page, panelOf(page).getByRole("button", { name: "レポート", exact: true }))
    const before = await rect(panelOf(page))
    await trigger.click()
    await expect(trigger).toHaveAttribute("aria-expanded", "false")
    await animationsDone(page.locator("body"))
    const after = await rect(panelOf(page))
    expect(after.width).toBe(48)
    expect([after.left, after.top, after.bottom]).toEqual([before.left, before.top, before.bottom])
    await trigger.click()
    await animationsDone(page.locator("body"))
    expect(await rect(panelOf(page))).toEqual(before)
  })

  test("desktop, right to left: the panel stands at the right edge", async ({ page, isMobile }) => {
    test.skip(isMobile, "デスクトップの表示")
    for (const overlay of ["", "&overlay=1"]) {
      await open(page, `variant=floating&header=bar&dir=rtl${overlay}`)
      const width = page.viewportSize()!.width
      const panel = await rect(panelOf(page))
      near(panel.right, width - 8)
      near(panel.width, 224)
      expect((await rect(page.getByRole("heading", { level: 1 }))).right).toBeLessThan(panel.left)
    }
  })

  test("forced colors: the current entry has a border of its own", async ({ page, browserName, isMobile }) => {
    test.skip(browserName !== "chromium" || isMobile, "強制カラーは Chromium のデスクトップで確かめる")
    await page.emulateMedia({ forcedColors: "active" })
    await open(page, "variant=floating&header=bar")
    const items = panelOf(page).locator("[data-slot=sidebar-menu-button]")
    expect(await css(panelOf(page).locator("[aria-current=page]"), "border-top-width")).toBe("1px")
    expect(await css(items.last(), "border-top-width")).toBe("0px")
  })
})
