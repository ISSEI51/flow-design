import { test, expect } from "@playwright/test"
import { chooseOption } from "./choose-option"
import { mkdir } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { isPreviewRequest, isPreviewResponse, isControlledPreviewUrl, isTrustedSiteOrigin } from "../src/preview-contract"

const screenshotDir = fileURLToPath(new URL("../screenshots/", import.meta.url))

test("preview messages reject malformed payloads and unrelated windows", () => {
  const request = { channel: "flow-design-preview", version: 1, id: "button", generation: "generation-1", requestId: "request-1", type: "configure", locale: "ja", theme: "light", width: 390 }
  expect(isPreviewRequest(request)).toBe(true)
  expect(isPreviewRequest({ ...request, width: 99999 })).toBe(false)
  expect(isPreviewResponse({ channel: "flow-design-preview", version: 1, id: "button", generation: "generation-1", requestId: "request-1", type: "applied" })).toBe(true)
  expect(isPreviewResponse({ ...request, type: "ready" })).toBe(false)
  expect(isControlledPreviewUrl("https://issei51.github.io/flow-design/preview-frame/#id=button&generation=one", "https://issei51.github.io")).toBe(true)
  expect(isControlledPreviewUrl("https://attacker.example/flow-design/preview-frame/#id=button&generation=one", "https://issei51.github.io")).toBe(false)
  expect(isTrustedSiteOrigin("http://127.0.0.1:5198")).toBe(true)
  expect(isTrustedSiteOrigin("http://localhost:5198")).toBe(false)
})

test("explicit localized HTML and same-page language switch", async ({ page, request }) => {
  const response = await request.get("ja/docs/")
  expect(response.status()).toBe(200)
  const html = await response.text()
  expect(html).toContain('<html lang="ja">')
  expect(html).toContain('<h1>設計から実装まで。</h1>')
  expect(html).toContain('rel="canonical" href="https://issei51.github.io/flow-design/ja/docs/"')
  await page.goto("ja/docs/")
  await chooseOption(page.getByRole("combobox", { name: "言語" }), "English")
  await expect(page).toHaveURL(/\/en\/docs\/$/)
  await expect(page.getByRole("heading", { name: "From design to implementation." })).toBeVisible()
})

test("root language preference survives storage denial", async ({ browser }) => {
  const context = await browser.newContext({ locale: "ja-JP" })
  await context.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new Error("Storage denied") } }))
  const page = await context.newPage()
  await page.goto("./")
  await expect(page).toHaveURL(/\/ja\/$/)
  await expect(page.getByRole("heading", { name: /画面ではなく/ })).toBeVisible()
  await context.close()
})

test("saved manual language yields to explicit URL", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("flow-design-language", "ja"))
  await page.goto("./")
  await expect(page).toHaveURL(/\/ja\/$/)
  await page.goto("en/")
  await expect(page.getByRole("heading", { name: "Design the journey, not just the interface." })).toBeVisible()
})

test("search loads generated document index and restores focus", async ({ page }) => {
  await page.goto("en/")
  const trigger = page.getByRole("button", { name: /Search/ })
  await trigger.click()
  const input = page.getByRole("combobox", { name: "Search documentation" })
  await expect(input).toBeFocused()
  await input.fill("Command")
  await expect(page.getByRole("option", { name: /Command/ }).first()).toBeVisible()
  await input.fill("オーナー最終承認")
  await expect(page.getByRole("option", { name: /Pages Integration Review/ })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(trigger).toBeFocused()
  await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k")
  await expect(input).toBeFocused()
})

test("search filters titles and keywords while preserving empty state and keyboard navigation", async ({ page }) => {
  await page.goto("en/")
  await page.getByRole("button", { name: /Search/ }).click()
  const input = page.getByRole("combobox", { name: "Search documentation" })
  const dialog = page.getByRole("dialog", { name: "Site search" })
  await input.fill("button")
  await expect(dialog.getByRole("option")).toHaveText(["Button", "Radio Group", "Drawer", "Button日本語"])
  await expect(dialog.getByRole("option", { name: /Philosophy/ })).toHaveCount(0)
  await input.fill("loading")
  await expect(dialog.getByRole("option")).toHaveCount(6)
  await input.fill("オーナー最終承認")
  await expect(dialog.getByRole("option", { name: /Pages Integration Review/ })).toBeVisible()
  await input.fill("flow-design-no-match-48291")
  await expect(dialog.getByRole("option")).toHaveCount(0)
  await expect(page.getByText("No results.")).toBeVisible()
  await input.fill("Button | Flow Design Docs")
  const buttonOption = dialog.getByRole("option", { name: /Button/ }).first()
  await expect(buttonOption).toBeVisible()
  await expect(buttonOption).toHaveAttribute("data-highlighted", "")
  await page.keyboard.press("ArrowDown")
  await expect(dialog.getByRole("option", { name: /Radio Group/ })).toHaveAttribute("data-highlighted", "")
  await page.keyboard.press("ArrowDown")
  await expect(dialog.getByRole("option", { name: /Drawer/ })).toHaveAttribute("data-highlighted", "")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/en\/docs\/components\/drawer\/$/)
})

test("desktop and mobile layouts, theme, and screenshots", async ({ page }) => {
  await mkdir(screenshotDir, { recursive: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("en/")
  await page.screenshot({ path: `${screenshotDir}/home-en-light-desktop.png`, fullPage: true })
  await page.getByRole("button", { name: "Dark mode", pressed: false }).click()
  await expect(page.locator("html")).toHaveClass(/dark/)
  expect(await page.locator("body").evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(0, 0, 0)")
  await page.screenshot({ path: `${screenshotDir}/home-en-dark-desktop.png`, fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("ja/")
  await page.screenshot({ path: `${screenshotDir}/home-ja-dark-mobile.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole("button", { name: "メニュー" }).click()
  await expect(page.getByRole("navigation", { name: "モバイルナビゲーション" })).toBeVisible()
  await page.getByRole("button", { name: "ダークモード", pressed: true }).click()
  await page.screenshot({ path: `${screenshotDir}/home-ja-light-mobile.png`, fullPage: true })
  await page.setViewportSize({ width: 320, height: 740 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

for (const locale of ["ja", "en"] as const) {
  for (const [width, systemTheme] of [[1440, "dark"], [390, "light"]] as const) {
    test(`the theme changes in one click and survives reload (${locale}, ${width}px, system ${systemTheme})`, async ({ page }) => {
      const opposite = systemTheme === "dark" ? "light" : "dark"
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme: systemTheme })
      await page.goto(`${locale}/`)
      const toggle = page.getByRole("button", { name: locale === "ja" ? "ダークモード" : "Dark mode", exact: true })
      const expectTheme = async (theme: "light" | "dark", stored: "light" | "dark" | null) => {
        await expect(toggle).toHaveAttribute("aria-pressed", String(theme === "dark"))
        await expect.poll(() => page.evaluate(() => ({
          dark: document.documentElement.classList.contains("dark"),
          colorScheme: getComputedStyle(document.documentElement).colorScheme,
          stored: localStorage.getItem("flow-design-theme"),
        }))).toEqual({ dark: theme === "dark", colorScheme: theme, stored })
      }
      await expectTheme(systemTheme, null)
      await page.emulateMedia({ colorScheme: opposite })
      await expectTheme(opposite, null)
      await page.emulateMedia({ colorScheme: systemTheme })
      await expectTheme(systemTheme, null)

      await toggle.click()
      await expectTheme(opposite, opposite)
      await page.reload()
      await expectTheme(opposite, opposite)
      await page.emulateMedia({ colorScheme: opposite })
      await page.emulateMedia({ colorScheme: systemTheme })
      await expectTheme(opposite, opposite)

      await toggle.click()
      await expectTheme(systemTheme, systemTheme)
      await page.reload()
      await expectTheme(systemTheme, systemTheme)
    })
  }
}

test("the home layers retain their row separators and the following section border", async ({ page }) => {
  for (const locale of ["ja", "en"] as const) {
    await page.goto(`${locale}/`)
    const rows = page.locator(".layer-list > li")
    await expect(rows).toHaveCount(4)
    for (const width of [1440, 834, 390]) {
      await page.setViewportSize({ width, height: 900 })
      for (const row of await rows.all()) {
        await expect(row).toHaveCSS("border-top-width", "1px")
        await expect(row).toHaveCSS("border-bottom-width", "0px")
      }
      await expect(page.locator(".layer-section + section")).toHaveCSS("border-top-width", "1px")
    }
  }
})
