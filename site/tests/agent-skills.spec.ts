import { expect, test } from "@playwright/test"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"

test("Agent Skills Docs retain locale, installation guidance, and Get Started links", async ({ page }) => {
  for (const locale of ["ja", "en"] as const) {
    await page.goto(`${locale}/docs/get-started/`)
    await page.getByRole("link", { name: "Agent Skills" }).click()
    await expect(page).toHaveURL(new RegExp(`/${locale}/docs/agent-skills/$`))
    await expect(page.getByRole("heading", { name: "Agent Skills", level: 1 })).toBeVisible()
    // Each install section has separate blocks: obtain and check, project placement, user placement.
    for (const [id, root] of [["install-claude", ".claude/skills"], ["install-codex", ".agents/skills"]] as const) {
      const blocks = page.locator(`#${id} pre code`)
      await expect(blocks).toHaveCount(3)
      await expect(blocks.nth(0)).toContainText("scripts/check-package.mjs")
      await expect(blocks.nth(1)).toContainText(`cp -R ~/flow-design-skill-source/skills/flow-design ${root}/flow-design`)
      await expect(blocks.nth(1)).not.toContainText("~/" + root)
      await expect(blocks.nth(2)).toContainText(`~/${root}/flow-design`)
    }
    await expect(page.getByRole("link", { name: "Registry v0.1.2", exact: true })).toHaveAttribute(
      "href",
      "https://issei51.github.io/flow-design/r/v0.1.2/catalog.json",
    )
    await page.getByRole("combobox", { name: locale === "ja" ? "言語" : "Language" }).selectOption(locale === "ja" ? "en" : "ja")
    await expect(page).toHaveURL(new RegExp(`/${locale === "ja" ? "en" : "ja"}/docs/agent-skills/$`))
  }
})

test("Agent Skills commands have copy buttons that copy the shown text, and literal values render as code", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  for (const [locale, copy, copied] of [["ja", "コピー", "コピーしました"], ["en", "Copy", "Copied"]] as const) {
    await page.goto(`${locale}/docs/agent-skills/`)
    const blocks = page.locator("article .docs-code")
    // Three blocks in each install section and the components.json block in the Registry section.
    await expect(blocks).toHaveCount(7)
    for (const block of await blocks.all()) {
      // The button's name changes from "Copy" to "Copied", so it is found as the block's only button, not by name.
      const button = block.getByRole("button")
      await expect(button).toHaveAccessibleName(copy)
      await button.click()
      await expect(button).toHaveText(copied)
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await block.locator("pre code").textContent())
    }
    // Each install block is a group named by its section and block headings, so the "Copy" buttons can be told apart.
    await expect(page.locator("#install-claude").getByRole("group")).toHaveCount(3)
    await expect(page.locator("#install-codex").getByRole("group").first()).toHaveAccessibleName(locale === "ja" ? "Codex CLI に配置する 取得と package check" : "Place in Codex CLI Obtain and check the package")
    await expect(page.locator("#install-claude p code")).toHaveText(['"status": "pass"', "/flow-design"])
    await expect(page.locator("#install-codex p code")).toHaveText(['"status": "pass"', "$flow-design"])
    await expect(page.locator("article")).not.toContainText("`")
  }
})

test("Docs index lists Agent Skills with the start and foundation links", async ({ page }) => {
  for (const locale of ["ja", "en"] as const) {
    await page.goto(`${locale}/docs/`)
    const entries = page.getByRole("navigation", { name: locale === "ja" ? "導入と基礎" : "Start and foundation" })
    await expect(entries.getByRole("link", { name: "Agent Skills" })).toHaveAttribute("href", `/flow-design/${locale}/docs/agent-skills/`)
    await expect(page.getByRole("navigation", { name: "Agent Skills", exact: true })).toHaveCount(0)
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
    expect(html).toContain("<code>/flow-design</code>")
    expect(html).toContain(`hreflang="${locale}"`)
    expect(docs).toContain(route)
    expect(index.some((item) => item.href === route && item.locale === locale)).toBe(true)
  }
})
