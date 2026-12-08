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
  await expect(page.locator('[data-slot="command-input-wrapper"]')).toHaveCSS("box-shadow", /inset/)

  await input.fill("デザイン思想")
  const japanese = page.getByRole("option", { name: "デザイン思想", exact: true })
  await expect(japanese).toBeVisible()
  await expect(japanese.locator("small")).toHaveCount(0)
  await expect(japanese).toHaveAttribute("data-highlighted")
  await expect(japanese).toHaveCSS("outline-style", "none")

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

test("Search distinguishes identical titles by destination and keeps each URL", async ({ page }) => {
  await page.goto("en/")
  await page.getByRole("button", { name: "Search" }).click()
  const input = page.getByRole("combobox", { name: "Search documentation" })
  await input.fill("Strategic Dashboard")
  const gallery = page.getByRole("option", { name: "Strategic Dashboard Gallery", exact: true })
  const docs = page.getByRole("option", { name: "Strategic Dashboard Docs", exact: true })
  await expect(gallery.locator("small")).toHaveText("Gallery")
  await expect(docs.locator("small")).toHaveText("Docs")
  await gallery.click()
  await expect(page).toHaveURL(/\/en\/gallery\/strategic-dashboard\/$/)

  await page.goto("en/")
  await page.getByRole("button", { name: "Search" }).click()
  await page.getByRole("combobox", { name: "Search documentation" }).fill("Strategic Dashboard")
  await page.getByRole("option", { name: "Strategic Dashboard Docs", exact: true }).click()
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
