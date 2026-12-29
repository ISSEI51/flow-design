import { expect, test, type Locator } from "@playwright/test"
import { chooseOption } from "./choose-option"
import { readFile } from "node:fs/promises"
import { evaluateContrastPair, hex, pairs } from "../../scripts/tokens/contrast-core.mjs"

const source = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), "utf8")
function declarations(css: string, selector: ":root" | ".dark"): Record<string, string> {
  const result: Record<string, string> = {}
  const pattern = new RegExp(`${selector === ":root" ? ":root" : "\\.dark"}\\s*\\{([^}]*)\\}`, "g")
  for (const block of css.matchAll(pattern)) for (const match of block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) result[match[1]] = match[2].trim()
  return result
}
const colors = (locator: Locator) => locator.evaluate((element) => {
  const style = getComputedStyle(element)
  return { background: style.backgroundColor, color: style.color }
})
// Playwright's scrollIntoViewIfNeeded waits for a stable box and can time out on nodes inside the managed frame's scroll
// container; scroll the node directly instead.
const reveal = (locator: Locator) => locator.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }))
const typography = (locator: Locator) => locator.evaluate((element) => {
  const style = getComputedStyle(element)
  return { fontSize: style.fontSize, fontWeight: style.fontWeight }
})

test("the shared preview Dark palette passes the shared contrast pairs", async () => {
  const palette = {
    ...declarations(await source("registry/foundation/theme.css"), ":root"),
    ...declarations(await source("site/src/preview-theme.css"), ".dark"),
  }
  const resolve = (name: string, stack: string[] = []): string => {
    if (stack.includes(name)) throw new Error(`Circular token: ${[...stack, name].join(" -> ")}`)
    const value = palette[name]
    if (!value) throw new Error(`Missing token: ${name}`)
    const reference = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
    return reference ? resolve(reference, [...stack, name]) : value
  }
  const token = (name: string) => hex(resolve(`--${name}`), `--${name}`)
  const failures = pairs.filter((pair) => !evaluateContrastPair(pair, token, token("background")).pass).map(([foreground, background]) => `${foreground} on ${background}`)
  expect(failures).toEqual([])
})

test("the Gallery theme switch moves the preview Sidebar between the light and dark surfaces", async ({ page }) => {
  await page.goto("en/gallery/profile-settings/")
  const preview = page.locator(".managed-preview")
  await expect(preview).toHaveAttribute("data-status", "ready")
  // The opaque Sidebar shows the values of the tokens; the glass one lets the background through.
  await chooseOption(page.locator(".gallery-toolbar-selects").getByLabel("Surface"), "Standard")
  const frame = page.frameLocator(".managed-preview iframe")
  await expect(frame.locator("[data-surface]")).toHaveCount(0)
  const sidebar = frame.locator('[data-slot="sidebar-container"]').first()
  const current = frame.locator('[data-slot="sidebar-menu-button"][aria-current="page"]').first()
  await expect(sidebar).toBeVisible()
  await expect.poll(() => colors(sidebar)).toEqual({ background: "rgb(245, 245, 245)", color: "rgb(32, 32, 32)" })
  const theme = page.locator(".gallery-toolbar-selects").getByLabel("Theme")
  await chooseOption(theme, "Dark")
  await expect(frame.locator("html")).toHaveClass(/\bdark\b/)
  await expect(preview).toHaveAttribute("data-status", "ready")
  // --sidebar #272727 with --sidebar-foreground #f5f5f5; the current item uses --sidebar-accent #303030.
  await expect.poll(() => colors(sidebar)).toEqual({ background: "rgb(39, 39, 39)", color: "rgb(245, 245, 245)" })
  // The menu button animates color changes; wait for the end values.
  await expect.poll(() => colors(current)).toEqual({ background: "rgb(48, 48, 48)", color: "rgb(245, 245, 245)" })
  await chooseOption(theme, "Light")
  await expect(frame.locator("html")).not.toHaveClass(/\bdark\b/)
  await expect.poll(() => colors(sidebar)).toEqual({ background: "rgb(245, 245, 245)", color: "rgb(32, 32, 32)" })
})

test("preview documents keep the Registry button typography and link-button colors", async ({ page }) => {
  // Site chrome rules are unlayered and would override the Registry utilities: button font 16px/400 instead of
  // text-ui font-medium, and anchor color inherit instead of text-primary-foreground.
  await page.goto("en/docs/components/pagination/")
  const preview = page.locator(".managed-preview")
  await preview.scrollIntoViewIfNeeded()
  await expect(preview).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  // The links example renders anchors styled with the Registry button variants.
  const currentPage = frame.getByTestId("pagination-links").locator('a[data-slot="pagination-link"][aria-current="page"]')
  await expect(currentPage).toBeVisible()
  expect(await colors(currentPage)).toEqual({ background: "rgb(38, 38, 38)", color: "rgb(255, 255, 255)" })

  await page.goto("en/docs/components/dialog/")
  await preview.scrollIntoViewIfNeeded()
  await expect(preview).toHaveAttribute("data-status", "ready")
  const framedButton = frame.locator('button[data-slot="dialog-trigger"]').first()
  await expect(framedButton).toBeVisible()
  expect(await typography(framedButton)).toEqual({ fontSize: "14px", fontWeight: "500" })

  await page.goto("en/docs/components/button/")
  const shadowButton = page.locator('.component-preview-shadow [data-slot="button"]')
  await expect(shadowButton).toBeVisible()
  expect(await typography(shadowButton)).toEqual({ fontSize: "14px", fontWeight: "500" })
})

for (const locale of ["en", "ja"] as const) {
  test(`the Sidebar docs show the nested business app in the selected theme with a working menu (${locale})`, async ({ page }) => {
    const text = locale === "en"
      ? { mobile: "Examples of mobile business applications", app: "Examples of Business Applications", open: "Open an example of a business app", close: "Close the example of a business app", invoices: "Invoices", home: "Home", theme: "Dark mode" }
      : { mobile: "モバイルの業務アプリケーションの例", app: "業務アプリケーションの例", open: "業務アプリの例を開く", close: "業務アプリの例を閉じる", invoices: "請求書", home: "ホーム", theme: "ダークモード" }
    await page.goto(`${locale}/docs/components/sidebar/`)
    const preview = page.locator(".managed-preview")
    await expect(preview).toHaveAttribute("data-status", "ready")
    const frame = page.frameLocator(".managed-preview iframe")
    // A hash src would resolve to the managed frame document, which rejects a request without a connection.
    const mobileFrame = frame.getByTitle(text.mobile, { exact: true })
    await reveal(mobileFrame)
    await expect(mobileFrame).toHaveAttribute("src", `/flow-design/preview-embed/?locale=${locale}&theme=light&id=app&page=customers`)
    await expect(mobileFrame).toHaveAttribute("sandbox", "allow-scripts")
    const mobile = frame.frameLocator(`iframe[title="${text.mobile}"]`)
    await expect(mobile.locator("html")).not.toHaveClass(/\bdark\b/)
    await expect(mobile.locator('[data-slot="sidebar-trigger"]')).toBeVisible()
    // The frame fits the 576px preview viewport (min(44rem, 100dvh - 2rem)); the example scrolls inside it.
    await reveal(mobileFrame)
    const frameBox = (await mobileFrame.boundingBox())!
    expect(frameBox.height).toBe(544)
    await page.mouse.move(frameBox.x + frameBox.width / 2, frameBox.y + frameBox.height / 2)
    await page.mouse.wheel(0, 300)
    await expect.poll(() => mobile.locator("html").evaluate((element) => element.scrollTop)).toBeGreaterThan(0)

    // The button flips the displayed light mode to dark in one click.
    const themeButton = page.getByRole("button", { name: text.theme, exact: true })
    await expect(themeButton).toHaveAttribute("aria-pressed", "false")
    await themeButton.click()
    await expect(themeButton).toHaveAttribute("aria-pressed", "true")
    await expect(frame.locator("html")).toHaveClass(/\bdark\b/)
    await expect(mobileFrame).toHaveAttribute("src", `/flow-design/preview-embed/?locale=${locale}&theme=dark&id=app&page=customers`)
    await expect(mobile.locator("html")).toHaveClass(/\bdark\b/)
    await expect.poll(() => colors(mobile.locator("body"))).toEqual({ background: "rgb(21, 21, 21)", color: "rgb(245, 245, 245)" })

    // Below 768px the menu button opens the Sidebar as a Sheet, and choosing a page closes it.
    const trigger = mobile.locator('[data-slot="sidebar-trigger"]')
    await reveal(mobileFrame)
    const menu = locale === "en" ? "Menu" : "メニュー"
    await expect(trigger).toHaveAccessibleName(menu)
    await expect(mobile.getByRole("navigation", { name: locale === "en" ? "Breadcrumb" : "パンくずリスト" })).toHaveCount(1)
    await trigger.click()
    const sheet = mobile.getByRole("dialog")
    await expect(sheet).toBeVisible()
    await expect(sheet).toHaveAccessibleName(menu)
    await expect(sheet).toHaveAccessibleDescription(locale === "en" ? "Navigate to key features" : "主要な機能へ移動する")
    await expect(sheet.getByRole("button", { name: locale === "en" ? "Close menu" : "メニューを閉じる" })).toBeVisible()
    await expect.poll(() => colors(sheet)).toEqual({ background: "rgb(39, 39, 39)", color: "rgb(245, 245, 245)" })
    // A pointer click without force: Playwright checks that the link itself receives the click at its on-screen point.
    await sheet.locator('a[href="#/app?page=invoices"]').click()
    await expect(sheet).toBeHidden()
    await expect(mobile.getByRole("heading", { level: 1 })).toHaveText(text.invoices)
    // Keyboard: open the menu with Enter, move with Tab, and follow the Home link with Enter.
    await trigger.focus()
    await page.keyboard.press("Enter")
    await expect(sheet).toBeVisible()
    const focusedHref = () => mobile.locator(":focus").evaluate((element) => element.getAttribute("href")).catch(() => null)
    for (let i = 0; i < 20 && await focusedHref() !== "#/app?page=home"; i++) await page.keyboard.press("Tab")
    expect(await focusedHref()).toBe("#/app?page=home")
    await page.keyboard.press("Enter")
    await expect(sheet).toBeHidden()
    await expect(mobile.getByRole("heading", { level: 1 })).toHaveText(text.home)

    // The managed frame cannot navigate, so the example opens in place and the button states the action.
    const toggle = frame.getByRole("button", { name: text.open, exact: true })
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await reveal(toggle)
    await toggle.click()
    const closeToggle = frame.getByRole("button", { name: text.close, exact: true })
    await expect(closeToggle).toHaveAttribute("aria-expanded", "true")
    const appFrame = frame.getByTitle(text.app, { exact: true })
    await expect(appFrame).toHaveAttribute("src", `/flow-design/preview-embed/?locale=${locale}&theme=dark&id=app&page=home`)
    await expect(appFrame).toHaveAttribute("sandbox", "allow-scripts")
    const app = frame.frameLocator(`iframe[title="${text.app}"]`)
    await expect(app.locator("html")).toHaveClass(/\bdark\b/)
    await reveal(appFrame)
    await app.locator('[data-slot="sidebar-container"] a[href="#/app?page=invoices"]').click()
    await expect(app.getByRole("heading", { level: 1 })).toHaveText(text.invoices)
    await closeToggle.click()
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await expect(appFrame).toHaveCount(0)
    // The row label for the standalone link does not describe the in-place action.
    await expect(frame.getByText(locale === "en" ? "Open entire screen" : "画面全体で開く", { exact: true })).toHaveCount(0)

    await themeButton.click()
    await expect(themeButton).toHaveAttribute("aria-pressed", "false")
    await expect(frame.locator("html")).not.toHaveClass(/\bdark\b/)
    await expect(mobileFrame).toHaveAttribute("src", `/flow-design/preview-embed/?locale=${locale}&theme=light&id=app&page=customers`)
    await expect(mobile.locator("html")).not.toHaveClass(/\bdark\b/)
  })
}
