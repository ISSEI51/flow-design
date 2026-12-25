import { expect, test, type Locator, type Page } from "@playwright/test"

import { animationsDone, css } from "./helpers"
import { collectPageErrors } from "./page-errors"

// App Shell の overlay（main を、浮かぶ Sidebar、ヘッダー、Bottom Navigation の下まで広げる）の検品。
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
  // overlay が効いていないと、パネルが内容に重ならず、下の検品は何も確かめない
  if (query.includes("overlay=1")) expect(await page.getByTestId("fl-main").evaluate((el) => el.getBoundingClientRect().top)).toBe(0)
}

const rect = (l: Locator) => l.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } })
const isPhone = (page: Page) => page.viewportSize()!.width < 768
const panelOf = (page: Page) => page.locator("[data-slot=sidebar-container]")
const main = (page: Page) => page.getByTestId("fl-main")
const near = (actual: number, expected: number, tolerance = 1) => expect(Math.abs(actual - expected), `${actual} ≈ ${expected}`).toBeLessThanOrEqual(tolerance)
/** その点で、ポインターを受ける要素が l の中にあるか */
const hits = (l: Locator, x: number, y: number) => l.evaluate((el, [px, py]) => el.contains(document.elementFromPoint(px, py)), [x, y])

test.describe("content below the panels (App Shell overlay)", { tag: "@webkit" }, () => {
  test("main fills the window, and its content begins beside the Sidebar and below the header", async ({ page }) => {
    for (const state of ["", "&open=0"]) {
      await open(page, `overlay=1${state}`)
      const { width, height } = page.viewportSize()!
      const m = await rect(main(page))
      expect([m.left, m.top, m.right, m.bottom]).toEqual([0, 0, width, height])
      const cover = isPhone(page) ? 0 : state ? 64 : 240
      expect((await rect(page.getByTestId("fl-page"))).left).toBe(cover)
      expect((await rect(page.getByTestId("fl-page"))).top).toBe((await rect(page.getByTestId("fl-header"))).height)
      // 製品が読む変数
      const vars = await main(page).evaluate((el) => {
        const probe = el.appendChild(document.createElement("div"))
        const read = (name: string) => { probe.style.cssText = `position:absolute;width:var(${name})`; return probe.getBoundingClientRect().width }
        const result = ["start", "top", "bottom"].map((n) => read(`--app-shell-cover-${n}`))
        probe.remove()
        return result
      })
      expect(vars).toEqual([cover, (await rect(page.getByTestId("fl-header"))).height, 0])
    }
  })

  test("the content scrolls below the header, whose buttons stay in place and can be pressed; between them the content can be pressed", async ({ page }) => {
    await open(page, "overlay=1")
    const header = page.getByTestId("fl-header")
    const search = page.getByTestId("fl-search")
    const before = await rect(search)
    await main(page).evaluate((el) => (el.scrollTop = 400))
    expect(await rect(search)).toEqual(before)
    expect(await hits(search, before.left + before.width / 2, before.top + before.height / 2)).toBe(true)
    const h = await rect(header)
    const middle = isPhone(page) ? h.width / 2 : h.left + h.width / 2
    if (isPhone(page)) {
      // バー：1 つのパネル。間も押せない
      await expect(page.locator("[data-slot=app-shell-header-bar]")).toBeVisible()
      expect(await hits(header, middle, h.top + h.height / 2)).toBe(true)
    } else {
      // 丸いボタン：間は下の内容に届く
      await expect(page.locator("[data-slot=app-shell-header-bar]")).toBeHidden()
      expect(await css(search, "border-top-left-radius")).not.toBe("12px")
      expect(await css(search, "background-color")).not.toBe("rgba(0, 0, 0, 0)")
      expect(await hits(main(page), middle, h.top + h.height / 2)).toBe(true)
      expect(await css(main(page), "mask-image")).toContain("linear-gradient")
    }
  })

  test("focus, anchors and the last content stop beside the panels, not below them", async ({ page, browserName }) => {
    await open(page, "overlay=1&bottom=1&sticky=1")
    const m = main(page)
    const pageHeader = page.getByTestId("fl-page-header")
    const nav = page.locator("[data-slot=bottom-nav]")
    const bottom = async () => (isPhone(page) ? (await rect(nav)).top : page.viewportSize()!.height)
    // 固定した Page Header は、ヘッダーのすぐ下にとどまる
    await m.evaluate((el) => (el.scrollTop = 900))
    await expect(pageHeader).toHaveAttribute("data-stuck", "true")
    near((await rect(pageHeader)).top, (await rect(page.getByTestId("fl-header"))).bottom)
    // 前へ（Shift+Tab）と後ろへ移ったフォーカスは、パネルの間に入る
    const link = (n: number) => page.locator(`#item-${n} a`)
    const key = browserName === "webkit" ? "Alt+Tab" : "Tab"
    await link(20).focus()
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press(`Shift+${key}`)
      const r = await rect(page.locator(":focus"))
      expect(r.top).toBeGreaterThanOrEqual((await rect(pageHeader)).bottom - 1)
    }
    for (let i = 0; i < 26; i++) {
      await page.keyboard.press(key)
      const r = await rect(page.locator(":focus"))
      expect(r.bottom).toBeLessThanOrEqual((await bottom()) + 1)
      expect(r.top).toBeGreaterThanOrEqual((await rect(pageHeader)).bottom - 1)
    }
    // アンカーの移動先
    await m.evaluate((el) => (el.scrollTop = 0))
    await page.evaluate(() => (location.hash = "#item-15"))
    await expect.poll(async () => Math.abs((await rect(page.locator("#item-15"))).top - (await rect(pageHeader)).bottom)).toBeLessThanOrEqual(2)
    // 最後の内容
    await m.evaluate((el) => (el.scrollTop = el.scrollHeight))
    expect((await rect(page.locator("#item-40"))).bottom).toBeLessThanOrEqual((await bottom()) + 1)
  })

  test("the skip link lies above the panels and leads to main; navigation moves the focus to the heading", async ({ page }) => {
    await open(page, "overlay=1")
    const skip = page.locator("[data-slot=app-shell-skip-link]")
    await skip.focus()
    const r = await rect(skip)
    expect(await hits(skip, r.left + r.width / 2, r.top + r.height / 2)).toBe(true)
    await page.keyboard.press("Enter")
    await expect(main(page)).toBeFocused()
    if (isPhone(page)) return
    await main(page).evaluate((el) => (el.scrollTop = 500))
    await panelOf(page).getByRole("link", { name: "請求" }).click()
    const heading = page.getByRole("heading", { level: 1 })
    await expect(heading).toBeFocused()
    expect(await main(page).evaluate((el) => el.scrollTop)).toBe(0)
    expect((await rect(heading)).top).toBeGreaterThanOrEqual((await rect(page.getByTestId("fl-header"))).bottom)
  })

  test("phone: the bottom navigation is a floating bar above the safe area; main reaches the lower edge", async ({ page }) => {
    test.skip(!isPhone(page), "モバイルの表示")
    await open(page, "overlay=1&bottom=1")
    const nav = page.locator("[data-slot=bottom-nav]")
    const bar = nav.locator("ul")
    const { width, height } = page.viewportSize()!
    const b = await rect(bar)
    near(b.left, 8); near(b.right, width - 8); near(b.bottom, height - 8)
    expect((await rect(main(page))).bottom).toBe(height)
    // バーの外側は、下の内容に届く
    expect(await hits(nav, 3, b.top + 30)).toBe(false)
    expect(await hits(nav, width / 2, b.top + 30)).toBe(true)
    const padding = () => main(page).evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))
    const plain = await padding()
    near(plain, (await rect(nav)).height)
    // 製品が設定した Safe Area に追従する
    await page.locator("[data-app-shell]").evaluate((el) => el.style.setProperty("--app-safe-bottom", "34px"))
    await expect.poll(padding).toBeGreaterThan(plain + 10)
    near((await rect(bar)).bottom, height - 28)
  })

  test("form: the sticky actions stand above the bottom navigation and keep the focused field visible", async ({ page }) => {
    // Bottom Navigation と固定した操作ボタンが同時にある幅（640〜767px）
    await page.setViewportSize({ width: 700, height: 800 })
    await open(page, "overlay=1&bottom=1&form=1&header=bar")
    const actions = page.getByTestId("fl-actions")
    const field = page.getByLabel("項目 3", { exact: true })
    await field.scrollIntoViewIfNeeded()
    near((await rect(actions)).bottom, (await rect(page.locator("[data-slot=bottom-nav]"))).top)
  })

  test("a table that scrolls sideways passes below the Sidebar; its first column begins beside it, and focus stays beside it", async ({ page }) => {
    test.skip(isPhone(page), "デスクトップの表示")
    await open(page, "overlay=1&table=wide")
    const container = page.locator("[data-slot=table-container]")
    const panel = await rect(panelOf(page))
    const first = container.locator("thead th").first()
    near((await rect(container)).left, 0)
    near((await rect(first)).left, (await rect(page.getByRole("heading", { level: 1 }))).left)
    await container.evaluate((el) => (el.scrollLeft = 150))
    // 2 列目がパネルの端で切れずに、下を通る
    expect((await rect(first)).left).toBeLessThan(panel.right)
    const cell = await rect(container.locator("tbody tr").nth(0).locator("td").first())
    expect(await hits(panelOf(page), panel.right - 20, cell.top + 10)).toBe(true)
    // フォーカスした要素は、パネルの横まで表示する
    await container.evaluate((el) => (el.scrollLeft = el.scrollWidth))
    await container.locator("tbody tr").first().locator("a").first().focus()
    expect((await rect(container.locator("tbody tr").first().locator("a").first())).left).toBeGreaterThanOrEqual(panel.right)
    // 折りたたむと、表の始めの位置も移る
    await page.getByTestId("fl-trigger").click()
    await animationsDone(page.locator("body"))
    await container.evaluate((el) => (el.scrollLeft = 0))
    near((await rect(first)).left, 64 + 24)
  })

  test("a table with a pinned first column begins beside the Sidebar, and the column stays there", async ({ page }) => {
    test.skip(isPhone(page), "デスクトップの表示")
    await open(page, "overlay=1&table=pinned")
    const container = page.locator("[data-slot=table-container]")
    const pinned = container.locator("tbody tr").first().locator("td").first()
    const start = (await rect(page.getByRole("heading", { level: 1 }))).left
    near((await rect(container)).left, start)
    await container.evaluate((el) => (el.scrollLeft = 400))
    near((await rect(pinned)).left, start)
    expect(await container.evaluate((el) => el.scrollLeft)).toBe(400)
  })

  test("print and forced colors: main has no fading edge", async ({ page, browserName }) => {
    test.skip(isPhone(page), "デスクトップの表示")
    await open(page, "overlay=1&header=buttons")
    expect(await css(main(page), "mask-image")).toContain("linear-gradient")
    await page.emulateMedia({ media: "print" })
    expect(await css(main(page), "mask-image")).toBe("none")
    if (browserName === "webkit") return
    await page.emulateMedia({ media: "screen", forcedColors: "active" })
    expect(await css(main(page), "mask-image")).toBe("none")
  })

  test("without the option, nothing lies over main", async ({ page }) => {
    await open(page, "header=bar&bottom=1")
    const m = await rect(main(page))
    near(m.top, (await rect(page.getByTestId("fl-header"))).bottom)
    if (isPhone(page)) near(m.bottom, (await rect(page.locator("[data-slot=bottom-nav]"))).top)
    else expect(m.left).toBe(240)
    await expect(page.locator("[data-slot=app-shell-header-bar]")).toHaveCount(0)
    expect(await page.locator("[data-app-shell]").evaluate((el) => (el as HTMLElement).style.getPropertyValue("--app-shell-cover-top"))).toBe("")
  })
})
