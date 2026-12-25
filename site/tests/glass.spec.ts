import { expect, test, type Page } from "@playwright/test"
import { chooseOption } from "./choose-option"

// The glass surfaces of the site: the header at the top of the window, its menu on a phone, the selects, and the quiet background.
const entryPages = ["", "philosophy/", "gallery/", "gallery/data-list/", "docs/agent-skills/"]
const textPages = ["docs/", "docs/get-started/", "docs/components/button/", "theme-builder/", "changelog/"]
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
const started = (page: Page) => page.waitForFunction(() => Object.keys(document.querySelector(".search-trigger") ?? {}).some((key) => key.startsWith("__reactProps")) && !window.flowEarlyActions)
const alpha = (page: Page, selector: string) => page.locator(selector).evaluate((element) => {
  const canvas = document.createElement("canvas").getContext("2d")!
  canvas.fillStyle = getComputedStyle(element).backgroundColor
  canvas.fillRect(0, 0, 1, 1)
  return canvas.getImageData(0, 0, 1, 1).data[3]
})

test("the header stays at the top of the window and covers no target of the skip link, a fragment or the Tab key", { tag: "@webkit" }, async ({ page, browserName }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 700 })
    await page.goto("en/docs/components/button/")
    await started(page)
    const bar = page.locator(".header-inner")
    const top = (await bar.boundingBox())!
    await page.evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; scrollTo(0, 1500) })
    expect(await bar.boundingBox()).toEqual(top)
    const targets = await page.locator("main h2[id^=docs-]").evaluateAll((headings) => headings.map((heading) => heading.id))
    expect(targets.length).toBeGreaterThan(4)
    for (const id of targets) {
      await page.evaluate((hash) => { location.hash = hash }, id)
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      expect(await page.locator(`#${id}`).evaluate((section) => section.getBoundingClientRect().top), id).toBeGreaterThanOrEqual(top.y + top.height)
    }
    // From the end of the page upwards, every link that gets the focus lies below the bar. WebKit on macOS skips links with Tab.
    if (browserName !== "chromium") continue
    await page.locator(".docs-section a").last().focus()
    for (let step = 0; step < 40; step++) {
      await page.keyboard.press("Shift+Tab")
      const focus = await page.evaluate(() => {
        const element = document.activeElement!
        // The controls of a direct preview are in a shadow root.
        const { top, height } = (element.shadowRoot?.activeElement ?? element).getBoundingClientRect()
        return { inMain: element.closest("main") !== null && !element.matches("iframe"), sticky: element.closest(".docs-aside") !== null, top, height, name: element.outerHTML.slice(0, 80) }
      })
      if (focus.inMain && !focus.sticky && focus.height < 500) expect(focus.top, focus.name).toBeGreaterThanOrEqual(top.y + top.height)
    }
  }
})

test("the menu closes when the Tab key leaves it, and covers no control after it", { tag: "@webkit" }, async ({ page, browserName }) => {
  // Safari on macOS moves to links with Option and Tab.
  const tab = browserName === "webkit" ? "Alt+Tab" : "Tab"
  await page.setViewportSize({ width: 390, height: 700 })
  for (const path of ["en/docs/components/button/", "ja/gallery/data-list/"]) {
    await page.goto(path)
    await started(page)
    const menu = page.locator("#mobile-nav")
    await page.locator(".mobile-menu-button").focus()
    await page.keyboard.press("Enter")
    await expect(menu).toBeVisible()
    for (const link of await menu.getByRole("link").all()) { await page.keyboard.press(tab); await expect(link).toBeFocused(); await expect(menu).toBeVisible() }
    await page.keyboard.press(tab)
    await expect(menu).toBeHidden()
    const next = page.locator("main a").first()
    await expect(next).toBeFocused()
    expect(await next.evaluate((element) => { const box = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) }), path).toBe(true)
  }
})

test("a press on the visible label of a select moves the focus to it", { tag: "@webkit" }, async ({ page }) => {
  await page.goto("en/gallery/data-list/")
  await started(page)
  await page.locator(".site-select-label", { hasText: "Color" }).click()
  await expect(page.getByRole("combobox", { name: "Color", exact: true })).toBeFocused()
})

test.describe("phone", { tag: "@webkit" }, () => {
  test.use(phone)

  test("the menu lies over the page and closes with Escape, a press on the page, and its button", async ({ page }) => {
    await page.goto("en/")
    await started(page)
    const button = page.locator(".mobile-menu-button"), menu = page.locator("#mobile-nav")
    const heading = await page.locator("h1").boundingBox()
    await button.tap()
    await expect(menu).toBeVisible()
    expect(await page.locator("h1").boundingBox()).toEqual(heading)
    await expect(menu.getByRole("link")).toHaveText(["Philosophy", "Docs", "Gallery", "Agent Skills", /GitHub/])
    for (const link of await menu.getByRole("link").all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await page.keyboard.press("Escape")
    await expect(menu).toBeHidden()
    await expect(button).toHaveAttribute("aria-expanded", "false")
    await button.tap()
    await page.touchscreen.tap(200, 700)
    await expect(menu).toBeHidden()
    await button.tap()
    await button.tap()
    await expect(menu).toBeHidden()
  })

  test("every option of a select is in the window and high enough for a finger", async ({ page }) => {
    await page.goto("en/gallery/data-list/")
    await started(page)
    await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
    for (const name of ["Language", "Theme", "Color"]) {
      await page.getByRole("combobox", { name, exact: true }).tap()
      const options = page.getByRole("option")
      await expect(options.first()).toBeVisible()
      for (const option of await options.all()) {
        await expect(option).toBeInViewport({ ratio: 1 })
        // The list opens with an animation of its scale.
        await expect.poll(async () => (await option.boundingBox())!.height, name).toBeGreaterThanOrEqual(44)
      }
      await page.keyboard.press("Escape")
      await expect(options).toHaveCount(0)
    }
  })
})

test("the selects work with the keyboard and keep the focus", { tag: "@webkit" }, async ({ page }) => {
  await page.goto("en/gallery/data-list/")
  await started(page)
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const color = page.getByRole("combobox", { name: "Color", exact: true })
  const first = (await color.innerText()).trim()
  await color.focus()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("option", { name: first, exact: true })).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("option")).toHaveCount(0)
  await expect(color).not.toHaveText(first)
  await expect(color).toBeFocused()
  await chooseOption(color, first)
  await expect(color).toHaveText(first)
})

for (const [name, media] of [["more contrast", { contrast: "more" }], ["forced colors", { forcedColors: "active" }]] as const) {
  test(`${name}: the surfaces are solid in the first HTML and after React starts`, async ({ page }) => {
    await page.emulateMedia(media)
    let release = () => {}
    const held = new Promise<void>((done) => { release = done })
    await page.route("**/assets/*.js", async (route) => { await held; await route.continue() })
    await page.goto("en/", { waitUntil: "commit" })
    const state = async () => ({ alpha: await alpha(page, ".header-inner"), glass: await page.locator('[data-surface="glass"]').count(), box: await page.locator(".header-inner").boundingBox() })
    await expect(page.locator(".footer")).toBeAttached()
    const before = await state()
    expect(before).toMatchObject({ alpha: 255, glass: 0 })
    await expect(page.locator(".page-background")).toBeHidden()
    release()
    await started(page)
    expect(await state()).toEqual(before)
  })
}

test("the quiet background is on the entry pages only and ends with the first screen", async ({ page }) => {
  for (const path of entryPages) {
    await page.goto(`en/${path}`)
    const background = (await page.locator(".page-background").boundingBox())!
    expect(background.y, path).toBe(0)
    expect(background.height, path).toBeLessThanOrEqual(page.viewportSize()!.height)
    // It lies behind the page and takes no press.
    expect(await page.evaluate(() => document.elementFromPoint(innerWidth - 2, 200)?.closest(".page-background") ?? null), path).toBeNull()
  }
  for (const path of textPages) {
    await page.goto(`en/${path}`)
    await expect(page.locator("h1")).toBeVisible()
    await expect(page.locator(".page-background"), path).toHaveCount(0)
  }
})

test("the search dialog restores the brightness behind it, which its overlay reduces", { tag: "@webkit" }, async ({ page }) => {
  await page.goto("en/")
  await started(page)
  await page.getByRole("button", { name: "Search", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toHaveAttribute("data-surface", "glass")
  expect(await dialog.evaluate((element) => getComputedStyle(element).getPropertyValue("--glass-behind-overlay").trim())).toBe("brightness(1.6667)")
})
