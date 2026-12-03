import { expect, test } from "@playwright/test"
import { mkdir } from "node:fs/promises"
import { fileURLToPath } from "node:url"

const screenshotDir = fileURLToPath(new URL("../screenshots/", import.meta.url))

test("Docs index exposes every established item and localized routes", async ({ page, request }) => {
  await page.goto("en/docs/")
  await expect(page.getByRole("heading", { name: "From design to implementation." })).toBeVisible()
  await expect(page.locator("#components li")).toHaveCount(39)
  await expect(page.locator("#patterns li")).toHaveCount(27)
  await expect(page.locator("#pages li")).toHaveCount(20)
  const response = await request.get("ja/docs/components/button/")
  expect(response.status()).toBe(200)
  const html = await response.text()
  expect(html).toContain('<html lang="ja">')
  expect(html).toContain('<h1>Button</h1>')
  expect(html).toContain('<link rel="canonical" href="https://issei51.github.io/flow-design/ja/docs/components/button/">')
  await page.getByRole("link", { name: /Button/ }).click()
  await expect(page).toHaveURL(/\/en\/docs\/components\/button\/$/)
  await expect(page.getByRole("heading", { name: "Installation" })).toBeVisible()
  await expect(page.getByText("The CLI installation command appears after Registry validation for this item.")).toBeVisible()
  await page.getByRole("combobox", { name: "Language" }).selectOption("ja")
  await expect(page).toHaveURL(/\/ja\/docs\/components\/button\/$/)
  await expect(page.getByText("処理を実行するための操作。ページの移動にはリンクを使う。").first()).toBeVisible()
})

test("Changelog does not claim an unpublished release", async ({ page }) => {
  await page.goto("en/changelog/")
  await expect(page.getByRole("heading", { name: "Changelog" })).toBeVisible()
  await expect(page.getByText("There are no formal Registry & Gallery releases.")).toBeVisible()
  await expect(page.getByRole("link", { name: "GitHub Releases" })).toHaveAttribute("href", "https://github.com/ISSEI51/flow-design/releases")
})

test("Docs layouts at desktop and narrow mobile widths", async ({ page }) => {
  await mkdir(screenshotDir, { recursive: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("en/docs/")
  await expect(page.locator("#components li")).toHaveCount(39)
  await page.screenshot({ path: `${screenshotDir}/docs-index-en-desktop.png`, fullPage: true })
  await page.goto("ja/docs/pages/data-list/")
  await expect(page.getByRole("heading", { name: "Installation" })).toBeVisible()
  await page.screenshot({ path: `${screenshotDir}/docs-data-list-ja-desktop.png`, fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("en/docs/components/button/")
  await expect(page.getByRole("heading", { name: "Installation" })).toBeVisible()
  await page.screenshot({ path: `${screenshotDir}/docs-button-en-mobile.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto("ja/docs/")
  await expect(page.locator("#components li")).toHaveCount(39)
  await page.screenshot({ path: `${screenshotDir}/docs-index-ja-320.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
