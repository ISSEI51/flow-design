import { expect, test } from "@playwright/test"
import { chooseOption } from "./choose-option"
import { readFile } from "node:fs/promises"

const locations = [
  { path: "", current: "Flow Design", state: "page" },
  { path: "philosophy/", current: "Philosophy", state: "page" },
  { path: "docs/", current: "Docs", state: "page" },
  { path: "docs/components/button/", current: "Docs", state: "location" },
  { path: "gallery/", current: "Gallery", state: "page" },
  { path: "gallery/reference-application/", current: "Gallery", state: "location" },
  { path: "docs/agent-skills/", current: "Agent Skills", state: "page" },
] as const

for (const locale of ["ja", "en"] as const) {
  for (const width of [1440, 390]) {
    test(`${locale} navigation at ${width}px preserves destinations and section context`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 900 })
      const mobile = width <= 960
      const navName = mobile ? locale === "ja" ? "モバイルナビゲーション" : "Mobile navigation" : locale === "ja" ? "メインナビゲーション" : "Main navigation"
      for (const item of locations) {
        const path = `${locale}/${item.path}`
        const html = await (await request.get(path)).text()
        expect(html).toContain(`aria-current="${item.state}"`)
        await page.goto(path)
        if (mobile) await page.getByRole("button", { name: locale === "ja" ? "メニュー" : "Menu" }).click()
        const nav = page.getByRole("navigation", { name: navName })
        await expect(nav).toBeVisible()
        const links = nav.locator(":scope > a")
        await expect(links).toHaveCount(5)
        await expect(links.nth(0)).toHaveText("Philosophy")
        await expect(links.nth(1)).toHaveText("Docs")
        await expect(links.nth(2)).toHaveText("Gallery")
        await expect(links.nth(3)).toHaveText("Agent Skills")
        await expect(links.nth(4)).toContainText("GitHub")
        const current = item.current === "Flow Design" ? page.getByRole("link", { name: "Flow Design", exact: true }) : nav.getByRole("link", { name: item.current })
        await expect(current).toHaveAttribute("aria-current", item.state)
        // Agent Skills is under /docs/, but marks only its own entry.
        await expect(page.locator(".wordmark[aria-current]").or(nav.locator("[aria-current]"))).toHaveCount(1)
        await expect(nav.getByRole("link", { name: "Agent Skills" })).toHaveAttribute("href", `/flow-design/${locale}/docs/agent-skills/`)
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
      if (item.id === "docs-agent-skills") {
        expect(html).toContain(`href="/flow-design/${locale}/docs/agent-skills/" aria-current="page"`)
        expect(html).not.toContain('aria-current="location"')
        continue
      }
      const parent = item.id.startsWith("gallery-") ? "gallery" : "docs"
      expect(html, `${locale}/${item.path}/`).toContain(`href="/flow-design/${locale}/${parent}/" aria-current="location"`)
    }
  }
})

test("static navigation has all five destinations in both locales and viewport sizes without JavaScript", async ({ browser }) => {
  for (const locale of ["ja", "en"] as const) {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width, height: 844 } })
      try {
        const page = await context.newPage()
        await page.goto(`${locale}/docs/components/button/`)
        const nav = page.getByRole("navigation", { name: width === 390 ? locale === "ja" ? "モバイルナビゲーション" : "Mobile navigation" : locale === "ja" ? "メインナビゲーション" : "Main navigation" })
        await expect(nav).toBeVisible()
        const links = nav.locator(":scope > a")
        await expect(links).toHaveCount(5)
        await expect(links.nth(0)).toHaveText("Philosophy")
        await expect(links.nth(1)).toHaveText("Docs")
        await expect(links.nth(2)).toHaveText("Gallery")
        await expect(links.nth(3)).toHaveText("Agent Skills")
        await expect(links.nth(4)).toContainText("GitHub")
        await expect(links.nth(1)).toHaveAttribute("aria-current", "location")
        await expect(links.nth(4)).toHaveAttribute("href", "https://github.com/ISSEI51/flow-design")
      } finally {
        await context.close()
      }
    }
  }
})

test("integrated Home links keep their destination, arrow and primary action appearance", async ({ page, request }) => {
  await page.addInitScript(() => localStorage.setItem("flow-design-theme", "light"))
  for (const locale of ["ja", "en"] as const) {
    const label = locale === "ja" ? "思想を読む" : "Read the philosophy"
    const target = `/flow-design/${locale}/philosophy/`
    const html = await (await request.get(`${locale}/`)).text()
    expect(html).toContain(`href="${target}">${label}<span aria-hidden="true">→</span>`)
    await page.goto(`${locale}/`)
    const first = page.locator(".hero-home .hero-links a").first()
    await expect(first).toHaveAttribute("href", target)
    await expect(first).toContainText(label)
    await expect(first.locator("[aria-hidden=true]")).toHaveText("→")
    // --primary of the Registry, as every default Button has it.
    await expect(first).toHaveCSS("background-color", "rgb(38, 38, 38)")
    // The line at its edge belongs to the glass and has no colour of its own when the surfaces are solid.
    await expect(first).toHaveAttribute("data-surface", "glass")
    await page.emulateMedia({ contrast: "more" })
    await expect(first).not.toHaveAttribute("data-surface")
    await expect(first).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)")
    await expect(first).toHaveCSS("background-color", "rgb(38, 38, 38)")
    await page.emulateMedia({ contrast: null })
    await page.goto(`${locale}/philosophy/`)
    await expect(page.locator(".hero-links a [aria-hidden=true]")).toHaveText("↗")
  }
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
  await chooseOption(page.getByRole("combobox", { name: "Language" }), "日本語")
  await expect(page).toHaveURL(/\/ja\/docs\/components\/button\/$/)
  const link = page.getByRole("navigation", { name: "メインナビゲーション" }).getByRole("link", { name: "Docs" })
  await link.focus()
  await expect(link).toHaveCSS("outline-style", "solid")
})
