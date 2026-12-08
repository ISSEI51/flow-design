import { expect, test } from "@playwright/test"
import { readFile } from "node:fs/promises"

const locations = [
  { path: "", current: "Flow Design", state: "page" },
  { path: "philosophy/", current: "Philosophy", state: "page" },
  { path: "docs/", current: "Docs", state: "page" },
  { path: "docs/components/button/", current: "Docs", state: "location" },
  { path: "gallery/", current: "Gallery", state: "page" },
  { path: "gallery/reference-application/", current: "Gallery", state: "location" },
] as const

for (const locale of ["ja", "en"] as const) {
  for (const width of [1440, 390]) {
    test(`${locale} navigation at ${width}px preserves destinations and section context`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 900 })
      const mobile = width < 920
      const navName = mobile ? locale === "ja" ? "モバイルナビゲーション" : "Mobile navigation" : locale === "ja" ? "メインナビゲーション" : "Main navigation"
      for (const item of locations) {
        const path = `${locale}/${item.path}`
        const html = await (await request.get(path)).text()
        expect(html).toContain(`aria-current="${item.state}"`)
        await page.goto(path)
        if (mobile) await page.getByRole("button", { name: locale === "ja" ? "メニュー" : "Menu" }).click()
        const nav = page.getByRole("navigation", { name: navName })
        await expect(nav).toBeVisible()
        const name = item.current === "Philosophy" && locale === "ja" ? "思想" : item.current
        const current = name === "Flow Design" ? page.getByRole("link", { name, exact: true }) : nav.getByRole("link", { name })
        await expect(current).toHaveAttribute("aria-current", item.state)
        const github = nav.getByRole("link", { name: /GitHub/ })
        await expect(github).toHaveAttribute("href", "https://github.com/ISSEI51/flow-design")
        await expect(github).toHaveAttribute("target", "_blank")
        await expect(github.locator(".github-mark img")).toHaveCount(2)
        await expect(github.locator(".github-external-arrow")).toHaveCount(0)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      }
    })
  }
}

test("every Docs and Gallery child route has the parent location in direct HTML", async ({ request }) => {
  const pages = JSON.parse(await readFile(new URL("../content/pages.json", import.meta.url), "utf8")) as Array<{ id: string; path: string }>
  for (const locale of ["ja", "en"] as const) {
    for (const item of pages.filter((candidate) => candidate.id.startsWith("docs-") || candidate.id.startsWith("gallery-") || candidate.id === "changelog")) {
      const html = await (await request.get(`${locale}/${item.path}/`)).text()
      const parent = item.id.startsWith("gallery-") ? "gallery" : "docs"
      expect(html, `${locale}/${item.path}/`).toContain(`href="/flow-design/${locale}/${parent}/" aria-current="location"`)
    }
  }
})

test("mobile static navigation remains available without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } })
  try {
    const page = await context.newPage()
    await page.goto("en/docs/components/button/")
    const nav = page.getByRole("navigation", { name: "Mobile navigation" })
    await expect(nav).toBeVisible()
    await expect(nav.getByRole("link", { name: "Docs" })).toHaveAttribute("aria-current", "location")
    await expect(nav.getByRole("link", { name: /GitHub/ })).toHaveAttribute("href", "https://github.com/ISSEI51/flow-design")
  } finally {
    await context.close()
  }
})

test("Home links distinguish internal destinations and primary action", async ({ page, request }) => {
  const html = await (await request.get("en/")).text()
  expect(html).toContain('href="/flow-design/en/docs/">Get Started<span aria-hidden="true">→</span>')
  await page.goto("en/")
  const first = page.locator(".hero-home .hero-links a").first()
  await expect(first).toHaveAttribute("href", "/flow-design/en/docs/")
  await expect(first.locator("[aria-hidden=true]")).toHaveText("→")
  await expect(first).toHaveCSS("background-color", "rgb(32, 32, 32)")
  await page.goto("en/philosophy/")
  await expect(page.locator(".hero-links a [aria-hidden=true]")).toHaveText("↗")
})

test("theme, search, locale and keyboard focus remain usable", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("flow-design-theme", "light"))
  await page.goto("en/docs/components/button/")
  const theme = page.getByRole("button", { name: "Dark mode" })
  await expect(theme).toHaveAttribute("aria-pressed", "false")
  await theme.click()
  await expect(theme).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator("html")).toHaveClass(/dark/)
  await expect(page.locator(".desktop-nav .github-mark-dark")).toBeVisible()
  await theme.click()
  await expect(theme).toHaveAttribute("aria-pressed", "false")
  await expect(page.locator("html")).not.toHaveClass(/dark/)
  await expect(page.locator(".desktop-nav .github-mark-light")).toBeVisible()
  await page.getByRole("button", { name: "Search" }).click()
  await expect(page.getByRole("combobox", { name: "Search documentation" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("button", { name: "Search" })).toBeFocused()
  await page.getByRole("combobox", { name: "Language" }).selectOption("ja")
  await expect(page).toHaveURL(/\/ja\/docs\/components\/button\/$/)
  const link = page.getByRole("navigation", { name: "メインナビゲーション" }).getByRole("link", { name: "Docs" })
  await link.focus()
  await expect(link).toHaveCSS("outline-style", "solid")
})
