import { test, expect } from "@playwright/test"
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
  await page.getByRole("combobox", { name: "言語" }).selectOption("en")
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

test("desktop and mobile layouts, theme, and screenshots", async ({ page }) => {
  await mkdir(screenshotDir, { recursive: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("en/")
  await page.screenshot({ path: `${screenshotDir}/home-en-light-desktop.png`, fullPage: true })
  await page.getByRole("button", { name: "Theme: system" }).click()
  await page.getByRole("button", { name: "Theme: light" }).click()
  await expect(page.locator("html")).toHaveClass(/dark/)
  expect(await page.locator("body").evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(21, 21, 21)")
  await page.screenshot({ path: `${screenshotDir}/home-en-dark-desktop.png`, fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("ja/")
  await page.screenshot({ path: `${screenshotDir}/home-ja-dark-mobile.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole("button", { name: "メニュー" }).click()
  await expect(page.getByRole("navigation", { name: "モバイルナビゲーション" })).toBeVisible()
  await page.getByRole("button", { name: "テーマ: dark" }).click()
  await page.screenshot({ path: `${screenshotDir}/home-ja-light-mobile.png`, fullPage: true })
  await page.setViewportSize({ width: 320, height: 740 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
