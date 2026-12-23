import { expect, test } from "@playwright/test"

test("Home heading keeps Japanese phrases intact and the site dark background is black", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("flow-design-theme", "dark"))
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("ja/")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("画面ではなく、目的からゴールまでをデザインする。")
    await expect(page.locator(".hero-line")).toHaveCount(3)
    const layout = await page.evaluate(() => ({
      background: getComputedStyle(document.body).backgroundColor,
      pageWidth: document.documentElement.scrollWidth,
      viewport: innerWidth,
      lines: [...document.querySelectorAll(".hero-line")].map((line) => {
        const box = line.getBoundingClientRect()
        return { left: box.left, right: box.right, width: box.width, textWidth: line.scrollWidth }
      }),
    }))
    expect(layout.background).toBe("rgb(0, 0, 0)")
    expect(layout.pageWidth).toBeLessThanOrEqual(layout.viewport)
    for (const line of layout.lines) {
      expect(line.left).toBeGreaterThanOrEqual(0)
      expect(line.right).toBeLessThanOrEqual(width)
      expect(line.left + line.textWidth).toBeLessThanOrEqual(width)
    }
  }
})

test("Search has one integrated input focus state and concise language-aware results", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("flow-design-theme", "dark"))
  await page.goto("ja/")
  await page.getByRole("button", { name: "検索" }).click()
  const input = page.getByRole("combobox", { name: "資料を検索" })
  await expect(input).toBeFocused()
  await expect(input).toHaveCSS("outline-style", "none")
  const field = page.locator('[data-slot="command-input-wrapper"]')
  await expect(field).toHaveCSS("box-shadow", "none")
  await expect(field).toHaveCSS("border-top-color", "rgb(138, 138, 138)")

  await input.fill("デザイン思想")
  const japanese = page.getByRole("option", { name: "デザイン思想", exact: true })
  await expect(japanese).toBeVisible()
  await expect(japanese.locator("small")).toHaveCount(0)
  await expect(japanese).toHaveAttribute("data-highlighted")
  await expect(japanese).toHaveAttribute("aria-selected", "true")
  await expect(japanese).toHaveCSS("outline-style", "none")
  await expect(japanese).toHaveCSS("box-shadow", "none")

  await input.fill("Quiet elegance")
  const english = page.getByRole("option", { name: "Quiet elegance English" })
  await expect(english).toBeVisible()
  await expect(english.locator("small")).toHaveText("English")
  const composingCanceled = await input.evaluate((element) => {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true })
    element.dispatchEvent(event)
    return event.defaultPrevented
  })
  expect(composingCanceled).toBe(false)
  await expect(page.getByRole("dialog", { name: "サイト内検索" })).toBeVisible()
  await input.dispatchEvent("compositionstart")
  const legacyCanceled = await input.evaluate((element) => {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
    Object.defineProperties(event, { keyCode: { value: 229 }, which: { value: 229 } })
    element.dispatchEvent(event)
    return event.defaultPrevented
  })
  expect(legacyCanceled).toBe(false)
  await expect(page.getByRole("dialog", { name: "サイト内検索" })).toBeVisible()
  const residualCanceled = await input.evaluate((element) => {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
    element.dispatchEvent(event)
    return event.defaultPrevented
  })
  expect(residualCanceled).toBe(false)
  await expect(page.getByRole("dialog", { name: "サイト内検索" })).toBeVisible()
  await input.dispatchEvent("compositionend")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/en\/philosophy\/#aesthetics-1$/)
})

// Resolves computed colours through a canvas so color-mix() and system colours compare as sRGB, then returns WCAG contrast ratios.
function searchColours() {
  const rgb = (value: string) => {
    const context = document.createElement("canvas").getContext("2d")!
    context.fillStyle = value
    context.fillRect(0, 0, 1, 1)
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
  }
  const luminance = (colour: number[]) => colour.map((value) => { value /= 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4 }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
  const ratio = (a: number[], b: number[]) => { const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (high + 0.05) / (low + 0.05) }
  const dialog = rgb(getComputedStyle(document.querySelector('[data-slot="command-dialog"]')!).backgroundColor)
  const current = document.querySelector<HTMLElement>('[data-slot="command-item"][data-highlighted]')!
  const currentBackground = rgb(getComputedStyle(current).backgroundColor)
  const hovered = document.querySelector<HTMLElement>('[data-slot="command-item"]:hover:not([data-highlighted])')
  const field = rgb(getComputedStyle(document.querySelector('[data-slot="command-input-wrapper"]')!).borderTopColor)
  return {
    currentAgainstDialog: ratio(currentBackground, dialog),
    currentText: ratio(rgb(getComputedStyle(current).color), currentBackground),
    currentLabels: [...current.querySelectorAll("small")].map((label) => ratio(rgb(getComputedStyle(label).color), currentBackground)),
    hoverBackground: hovered ? rgb(getComputedStyle(hovered).backgroundColor).join() : null,
    currentBackground: currentBackground.join(),
    dialog: dialog.join(),
    fieldAgainstDialog: ratio(field, dialog),
  }
}

for (const theme of ["light", "dark"] as const) test(`Search keeps DOM focus, the keyboard option and hover apart in ${theme}`, async ({ page }) => {
  await page.addInitScript((value) => localStorage.setItem("flow-design-theme", value), theme)
  await page.goto("en/")
  await page.getByRole("button", { name: "Search" }).click()
  const input = page.getByRole("combobox", { name: "Search documentation" })
  await expect(input).toBeFocused()
  await page.mouse.move(1, 1)
  await input.fill("theme")
  const options = page.getByRole("option")
  await expect(options.nth(3)).toBeVisible()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  // The third result is a Japanese entry, so its language label is measured on the current row as well.
  const current = options.nth(2)
  await expect(current.locator(".site-search-language")).toHaveText("日本語")
  await expect(current).toHaveAttribute("aria-selected", "true")
  await expect(page.locator('[aria-selected="true"]')).toHaveCount(1)
  await expect(input).toHaveAttribute("aria-activedescendant", (await current.getAttribute("id"))!)
  await expect(current).toHaveCSS("box-shadow", "none")
  await expect(current).toHaveCSS("outline-style", "none")
  let colours = await page.evaluate(searchColours)
  expect(colours.currentAgainstDialog).toBeGreaterThanOrEqual(3)
  expect(colours.currentText).toBeGreaterThanOrEqual(4.5)
  expect(colours.currentLabels.length).toBeGreaterThan(0)
  for (const label of colours.currentLabels) expect(label).toBeGreaterThanOrEqual(4.5)
  expect(colours.fieldAgainstDialog).toBeGreaterThanOrEqual(3)

  // Hover gets its own quieter surface and does not move aria-activedescendant or aria-selected.
  const hovered = options.nth(0)
  await hovered.hover()
  await expect(hovered).not.toHaveAttribute("data-highlighted")
  await expect(hovered).not.toHaveAttribute("aria-selected")
  await expect(current).toHaveAttribute("aria-selected", "true")
  colours = await page.evaluate(searchColours)
  expect(colours.hoverBackground).not.toBeNull()
  expect(colours.hoverBackground).not.toBe(colours.currentBackground)
  expect(colours.hoverBackground).not.toBe(colours.dialog)
  await page.keyboard.press("ArrowDown")
  await expect(options.nth(3)).toHaveAttribute("aria-selected", "true")

  // Right-click and presses outside the input keep DOM focus in the input, the keyboard option and the URL.
  const url = page.url()
  await hovered.click({ button: "right" })
  for (const region of ['[data-slot="command-input-wrapper"] svg', '[data-slot="command-group-heading"]']) await page.locator(region).click()
  const list = await page.locator('[data-slot="command-list"]').boundingBox()
  await page.mouse.click(list!.x + 3, list!.y + 3)
  await expect(input).toBeFocused()
  await expect(options.nth(3)).toHaveAttribute("aria-selected", "true")
  expect(page.url()).toBe(url)
  await page.keyboard.type(" zz")
  await expect(input).toHaveValue("theme zz")
  await expect(page.locator('[data-slot="command-empty"]')).toHaveText("No results.")
  await page.locator('[data-slot="command-empty"]').click()
  await expect(input).toBeFocused()

  // Forced colours keep the keyboard option visible with system colours.
  await input.fill("Theme Builder")
  await page.emulateMedia({ forcedColors: "active" })
  colours = await page.evaluate(searchColours)
  expect(colours.currentBackground).not.toBe(colours.dialog)
})

test("Search on a touch screen keeps the input focused and opens the tapped option", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await page.goto("en/")
  await page.getByRole("button", { name: "Search" }).tap()
  const input = page.getByRole("combobox", { name: "Search documentation" })
  await input.fill("Strategic Dashboard")
  await page.locator('[data-slot="command-group-heading"]').tap()
  await expect(input).toBeFocused()
  await page.getByRole("option", { name: "Strategic Dashboard Docs", exact: true }).tap({ scroll: "none" })
  await expect(page).toHaveURL(/\/en\/docs\/pages\/strategic-dashboard\/$/)
  await context.close()
})

test("Search distinguishes identical titles by destination and keeps each URL", async ({ page }) => {
  await page.goto("en/")
  await page.getByRole("button", { name: "Search" }).click()
  const input = page.getByRole("combobox", { name: "Search documentation" })
  await input.fill("Strategic Dashboard")
  const gallery = page.getByRole("option", { name: "Strategic Dashboard Gallery", exact: true })
  const docs = page.getByRole("option", { name: "Strategic Dashboard Docs", exact: true })
  await expect(gallery.locator("small")).toHaveText("Gallery")
  await expect(docs.locator("small")).toHaveText("Docs")
  await gallery.click({ scroll: "none" })
  await expect(page).toHaveURL(/\/en\/gallery\/strategic-dashboard\/$/)

  await page.goto("en/")
  await page.getByRole("button", { name: "Search" }).click()
  await page.getByRole("combobox", { name: "Search documentation" }).fill("Strategic Dashboard")
  await page.getByRole("option", { name: "Strategic Dashboard Docs", exact: true }).click({ scroll: "none" })
  await expect(page).toHaveURL(/\/en\/docs\/pages\/strategic-dashboard\/$/)

  await page.goto("ja/")
  await page.getByRole("button", { name: "検索" }).click()
  await page.getByRole("combobox", { name: "資料を検索" }).fill("Theme Builder")
  await expect(page.getByRole("option", { name: "Theme Builder ツール", exact: true })).toBeVisible()
  await expect(page.getByRole("option", { name: "Theme Builder 資料", exact: true })).toBeVisible()
  await expect(page.getByRole("option", { name: "Theme Builder English", exact: true })).toBeVisible()
})

test("Search restores pointer and keyboard focus and remains within a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto("en/")
  const trigger = page.getByRole("button", { name: "Search" })
  await trigger.click()
  await expect(page.getByRole("combobox", { name: "Search documentation" })).toBeFocused()
  const bounds = await page.getByRole("dialog", { name: "Site search" }).evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { left: box.left, right: box.right, viewport: innerWidth, pageWidth: document.documentElement.scrollWidth }
  })
  expect(bounds.left).toBeGreaterThanOrEqual(0)
  expect(bounds.right).toBeLessThanOrEqual(bounds.viewport)
  expect(bounds.pageWidth).toBeLessThanOrEqual(bounds.viewport)
  await page.keyboard.press("Escape")
  await expect(trigger).toBeFocused()

  const link = page.getByRole("link", { name: "Get Started" }).first()
  await link.focus()
  const isMac = await page.evaluate(() => /mac|iphone|ipad/i.test(navigator.platform))
  await page.keyboard.press(isMac ? "Meta+k" : "Control+k")
  await expect(page.getByRole("combobox", { name: "Search documentation" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(link).toBeFocused()
})
