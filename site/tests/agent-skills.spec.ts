import { expect, test } from "@playwright/test"
import { chooseOption } from "./choose-option"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"

const install = "npx skills@1.12.2 add https://github.com/ISSEI51/flow-design/tree/agent-skills-v0.1.1/skills/flow-design --agent universal claude-code --copy"

test("Agent Skills Docs retain locale, installation guidance, and Get Started links", async ({ page }) => {
  for (const locale of ["ja", "en"] as const) {
    await page.goto(`${locale}/docs/get-started/`)
    await page.getByRole("main").getByRole("link", { name: "Agent Skills" }).click()
    await expect(page).toHaveURL(new RegExp(`/${locale}/docs/agent-skills/$`))
    await expect(page.getByRole("heading", { name: "Agent Skills", level: 1 })).toBeVisible()
    // The page starts with the installation.
    await expect(page.locator("article h2").first()).toHaveText(locale === "ja" ? "インストール" : "Install")
    // One command for every agent, pinned to the tag, then the manual copy with the folders.
    await expect(page.locator("#install pre code")).toHaveText(install)
    await expect(page.locator("#manual pre code")).toContainText("--branch agent-skills-v0.1.1 https://github.com/ISSEI51/flow-design.git")
    await expect(page.locator("#manual pre code")).toContainText("scripts/check-package.mjs")
    // A failed clone ends the command, so that it leaves no empty folder.
    await expect(page.locator("#manual pre code")).toContainText('flow-design.git "$src" &&\nif')
    await expect(page.locator("#manual td code")).toHaveText([".agents/skills/flow-design", ".claude/skills/flow-design", "~/.agents/skills/flow-design", "~/.claude/skills/flow-design"])
    // What was run, what was only listed, and what is only documented are separate rows; a documented agent links to its own page.
    const status = page.locator("#agents tbody tr")
    await expect(status).toHaveCount(3)
    await expect(status.nth(0).locator("td")).toHaveText(/^Claude Code 2\.1\.354(、|, )Codex CLI 0\.179\.0$/)
    await expect(status.nth(1).locator("td")).toContainText("Gemini CLI 0.74.1")
    await expect(status.nth(2).getByRole("link")).toHaveText([/^Goose/, /^Kiro CLI/, /^Zed/])
    await expect(page.getByRole("link", { name: "Registry v0.1.3", exact: true })).toHaveAttribute(
      "href",
      "https://issei51.github.io/flow-design/r/v0.1.3/catalog.json",
    )
    await chooseOption(page.getByRole("combobox", { name: locale === "ja" ? "言語" : "Language" }), locale === "ja" ? "English" : "日本語")
    await expect(page).toHaveURL(new RegExp(`/${locale === "ja" ? "en" : "ja"}/docs/agent-skills/$`))
  }
})

test("Agent Skills commands have copy buttons that copy the shown text, and literal values render as code", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  for (const [locale, copy, copied, names] of [
    ["ja", "コピー", "コピーしました", ["インストール", "手動でコピーする", "更新と削除"]],
    ["en", "Copy", "Copied", ["Install", "Copy it manually", "Update and remove"]],
  ] as const) {
    await page.goto(`${locale}/docs/agent-skills/`)
    const blocks = page.locator("article .docs-code")
    await expect(blocks).toHaveCount(names.length)
    for (const [index, name] of names.entries()) {
      // Each block is a group named by its section heading, so the "Copy" buttons can be told apart.
      const block = page.getByRole("group", { name, exact: true }).locator(".docs-code")
      const button = block.getByRole("button")
      await expect(button).toHaveAccessibleName(copy)
      await button.click()
      await expect(block.getByRole("status")).toHaveText(copied)
      const text = await page.evaluate(() => navigator.clipboard.readText())
      expect(text).toBe(await blocks.nth(index).locator("pre code").textContent())
      if (index === 0) expect(text).toBe(install)
    }
    await expect(page.locator("#use li code")).toHaveText(["/flow-design", "$flow-design"])
    await expect(page.locator("article")).not.toContainText("`")
  }
})

test("the Agent Skills page has no sideways scroll, also in its tables, from 320 px", { tag: "@webkit" }, async ({ page }) => {
  for (const locale of ["ja", "en"] as const) {
    await page.goto(`${locale}/docs/agent-skills/`)
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll("article .docs-props, article pre")]
        .filter((element) => element.scrollWidth > element.clientWidth).map((element) => element.className || element.tagName))
      expect(wide, `${locale} ${width} px`).toEqual([])
      // The folder names in the tables are not broken inside a name.
      const broken = await page.locator(".docs-skill-table code > span").evaluateAll((spans) => spans.filter((span) => span.getBoundingClientRect().height > parseFloat(getComputedStyle(span).lineHeight) * 1.5).map((span) => span.textContent))
      expect(broken, `${locale} ${width} px`).toEqual([])
    }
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
    expect(html).toContain(`id="install"`)
    expect(html).toContain(`id="manual"`)
    expect(html).toContain("<code>/flow-design</code>")
    expect(html).toContain(`hreflang="${locale}"`)
    expect(docs).toContain(route)
    expect(index.some((item) => item.href === route && item.locale === locale)).toBe(true)
  }
})
