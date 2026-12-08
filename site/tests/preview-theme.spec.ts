import { expect, test, type Locator } from "@playwright/test"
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
  const frame = page.frameLocator(".managed-preview iframe")
  const sidebar = frame.locator('[data-slot="sidebar-container"]').first()
  const current = frame.locator('[data-slot="sidebar-menu-button"][aria-current="page"]').first()
  await expect(sidebar).toBeVisible()
  expect(await colors(sidebar)).toEqual({ background: "rgb(245, 245, 245)", color: "rgb(32, 32, 32)" })
  const theme = page.locator(".gallery-toolbar-selects").getByLabel("Theme")
  await theme.selectOption("dark")
  await expect(frame.locator("html")).toHaveClass(/\bdark\b/)
  await expect(preview).toHaveAttribute("data-status", "ready")
  // --sidebar #272727 with --sidebar-foreground #f5f5f5; the current item uses --sidebar-accent #303030.
  await expect.poll(() => colors(sidebar)).toEqual({ background: "rgb(39, 39, 39)", color: "rgb(245, 245, 245)" })
  // The menu button animates color changes; wait for the end values.
  await expect.poll(() => colors(current)).toEqual({ background: "rgb(48, 48, 48)", color: "rgb(245, 245, 245)" })
  await theme.selectOption("light")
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
