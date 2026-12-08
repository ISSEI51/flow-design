import { expect, test } from "@playwright/test"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"

test("Agent Skills Docs retain locale, installation guidance, and Get Started links", async ({ page }) => {
  for (const locale of ["ja", "en"] as const) {
    await page.goto(`${locale}/docs/get-started/`)
    await page.getByRole("link", { name: "Agent Skills" }).click()
    await expect(page).toHaveURL(new RegExp(`/${locale}/docs/agent-skills/$`))
    await expect(page.getByRole("heading", { name: "Agent Skills", level: 1 })).toBeVisible()
    await expect(page.locator("#install-claude code")).toContainText(".claude/skills/flow-design")
    await expect(page.locator("#install-codex code")).toContainText(".agents/skills/flow-design")
    await expect(page.getByRole("link", { name: "Registry v0.1.0", exact: true })).toHaveAttribute(
      "href",
      "https://issei51.github.io/flow-design/r/v0.1.0/catalog.json",
    )
    await page.getByRole("combobox", { name: locale === "ja" ? "言語" : "Language" }).selectOption(locale === "ja" ? "en" : "ja")
    await expect(page).toHaveURL(new RegExp(`/${locale === "ja" ? "en" : "ja"}/docs/agent-skills/$`))
  }
})

test("Agent Skills static HTML and search index include both locales", async () => {
  const root = resolve(import.meta.dirname, "../dist")
  const index = JSON.parse(await readFile(resolve(root, "search-index.json"), "utf8")) as { href: string; locale: string }[]
  for (const locale of ["ja", "en"] as const) {
    const route = `/flow-design/${locale}/docs/agent-skills/`
    const html = await readFile(resolve(root, locale, "docs/agent-skills/index.html"), "utf8")
    const docs = await readFile(resolve(root, locale, "docs/index.html"), "utf8")
    expect(html).toContain(`id="install-claude"`)
    expect(html).toContain(`id="install-codex"`)
    expect(html).toContain(`hreflang="${locale}"`)
    expect(docs).toContain(route)
    expect(index.some((item) => item.href === route && item.locale === locale)).toBe(true)
  }
})
