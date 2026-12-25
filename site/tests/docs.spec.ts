import { expect, test } from "@playwright/test"
import { chooseOption } from "./choose-option"
import { access, mkdir, readFile, readdir } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { resolve } from "node:path"
import { parse } from "@babel/parser"

const screenshotDir = fileURLToPath(new URL("../screenshots/", import.meta.url))
const root = fileURLToPath(new URL("../../", import.meta.url))

test("Docs inventory and preview keys match established source catalogs", async () => {
  const pages = JSON.parse(await readFile(resolve(root, "site/content/pages.json"), "utf8")) as { id: string; source: string; docs?: { layer: string; previewId: string }; ja: { usage?: string }; en: { usage?: string } }[]
  const read = (path: string) => readFile(resolve(root, path), "utf8")
  const components = [...(await read("docs/web/components/README.md")).matchAll(/^\| [^|]+ \| \[([\w-]+)\.md\]/gm)].map((match) => `docs/web/components/${match[1]}.md`)
  const patternTable = (await read("docs/web/patterns/integration-review.md")).split("### Patterns（27 種類）", 2)[1].split("## 3.", 1)[0]
  const patterns = [...patternTable.matchAll(/^\|(?: [^|]+|) \| ([^|]+) \| `/gm)].map((match) => match[1].trim().toLowerCase().replaceAll(" & ", "-and-").replaceAll(" ", "-")).filter((slug) => !slug.startsWith("（")).map((slug) => `docs/web/patterns/${slug}.md`)
  const pageTable = (await read("docs/web/pages/overview.md")).split("## 初期の 20 種類", 2)[1].split("## 進め方", 1)[0]
  const referencePages = [...pageTable.matchAll(/^\|(?: [^|]+|) \| [^|]+ \| `[^`]+` \| `[^`]+\/([\w-]+)\.tsx`/gm)].map((match) => `docs/web/pages/${match[1]}.md`)
  for (const [layer, source] of [["component", components], ["pattern", patterns], ["page", referencePages]] as const) {
    expect(pages.filter((page) => page.docs?.layer === layer).map((page) => page.source).sort()).toEqual(source.sort())
  }
  const previewIds = new Set([...(await read("preview/src/catalog.ts")).matchAll(/\bid: "([^"]+)"/g)].map((match) => match[1]))
  const catalogDir = resolve(root, "preview/src/reference/pages")
  for (const group of await readdir(catalogDir, { withFileTypes: true })) {
    if (!group.isDirectory()) continue
    const catalog = await readFile(resolve(catalogDir, group.name, "catalog.ts"), "utf8").catch(() => "")
    for (const match of catalog.matchAll(/\bid: "([^"]+)"/g)) previewIds.add(match[1])
  }
  for (const page of pages.filter((candidate) => candidate.docs)) {
    expect(previewIds.has(page.docs!.previewId), page.source).toBe(true)
    expect(page.ja.usage?.length, `${page.source}: Japanese usage`).toBeGreaterThan(25)
    expect(page.en.usage?.length, `${page.source}: English usage`).toBeGreaterThan(25)
    const source = await read(page.source)
    const files = [...new Set([...source.matchAll(/registry\/(?:components|patterns|pages)\/[a-z0-9./-]+\.tsx?/g)].map((match) => match[0]))]
    expect(files.length, `${page.source}: API source`).toBeGreaterThan(0)
    for (const file of files) await access(resolve(root, file))
    const api = JSON.parse(await readFile(resolve(root, "site/dist/docs-api", `${page.id}.json`), "utf8")) as { files: string[] }
    expect(api.files, `${page.source}: generated API links`).toEqual(files)
  }
  const buttonApi = JSON.parse(await readFile(resolve(root, "site/dist/docs-api/docs-component-button.json"), "utf8")) as { defaults: { symbol: string; name: string; expression: string }[] }
  expect(buttonApi.defaults).toEqual(expect.arrayContaining([
    expect.objectContaining({ symbol: "Button", name: "variant", expression: '"default"' }),
    expect.objectContaining({ symbol: "Button", name: "size", expression: '"default"' }),
    expect.objectContaining({ symbol: "Button", name: "loading", expression: "false" }),
  ]))
})

test("English detailed guidance covers each source and its actual sections", async () => {
  const pages = JSON.parse(await readFile(resolve(root, "site/content/pages.json"), "utf8")) as { id: string; path: string; source: string; docs?: { layer: "component" | "pattern" | "page" } }[]
  const guidance = JSON.parse(await readFile(resolve(root, "site/content/docs-guidance.en.json"), "utf8")) as Record<string, { title: string; sourceHeading: string; text: string; example?: string; searchTerms?: string[]; rows?: { avoid: string; reason: string; instead: string }[] }[]>
  const searchIndex = JSON.parse(await readFile(resolve(root, "site/dist/search-index.json"), "utf8")) as { value: string; href: string; keywords: string[] }[]
  const docsPages = pages.filter((page) => page.docs)
  const sources = docsPages.map((page) => page.source)
  expect(Object.keys(guidance).sort()).toEqual(sources.sort())
  for (const { id, path, source, docs } of docsPages) {
    const markdown = await readFile(resolve(root, source), "utf8")
    const headings = new Set([...markdown.matchAll(/^## (.+)$/gm)].map((match) => match[1]))
    expect(guidance[source], source).toHaveLength(docs?.layer === "component" ? 5 : 4)
    expect(JSON.parse(await readFile(resolve(root, "site/dist/docs-guide", `${id}.json`), "utf8"))).toEqual(guidance[source])
    for (const section of guidance[source]) {
      expect(headings.has(section.sourceHeading), `${source}: ${section.sourceHeading}`).toBe(true)
      expect(section.text.trim(), `${source}: ${section.title}`).not.toBe("")
      expect(section.text, `${source}: untranslated text`).not.toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u)
      for (const term of section.searchTerms ?? []) expect(section.text.toLowerCase(), `${source}: search term`).toContain(term.toLowerCase())
    }
    const entry = searchIndex.find((candidate) => candidate.value === `en:${id}`)
    expect(entry?.href, `${source}: search route`).toBe(`/flow-design/en/${path}/`)
    for (const section of guidance[source]) {
      expect(entry?.keywords, `${source}: section heading`).toContain(section.title)
      for (const term of section.searchTerms ?? []) expect(entry?.keywords, `${source}: important term`).toContain(term)
    }
    if (docs?.layer === "component") {
      const antiPattern = markdown.split("## 6. Anti-patterns\n")[1]?.split(/^## /m)[0] ?? ""
      const sourceRows = antiPattern.split("\n").filter((line) => line.trim().startsWith("|") && !/^\|[\s:|-]+\|$/.test(line.trim())).slice(1)
      const rows = guidance[source].find((section) => section.sourceHeading === "6. Anti-patterns")?.rows
      expect(rows?.length, `${source}: anti-pattern row count`).toBe(sourceRows.length)
      const html = await readFile(resolve(root, "site/dist/en", path, "index.html"), "utf8")
      const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;")
      for (const row of rows ?? []) {
        for (const cell of [row.avoid, row.reason, row.instead]) expect(cell.trim(), `${source}: anti-pattern cell`).not.toBe("")
        expect(html, `${source}: static anti-pattern row`).toContain(`<tr><th scope="row">${escape(row.avoid)}</th><td>${escape(row.reason)}</td><td>${escape(row.instead)}</td></tr>`)
        expect(html, `${source}: static narrow anti-pattern card`).toContain(`<dl><dt>Avoid</dt><dd>${escape(row.avoid)}</dd><dt>Why</dt><dd>${escape(row.reason)}</dd><dt>Use instead</dt><dd>${escape(row.instead)}</dd></dl>`)
      }
    }
  }
  const lookup = (term: string, href: string) => {
    expect(searchIndex.some((entry) => entry.href === href && entry.keywords.some((keyword) => keyword.toLowerCase().includes(term.toLowerCase()))), `${term}: search mapping`).toBe(true)
  }
  lookup("loading prevents another activation", "/flow-design/en/docs/components/button/")
  lookup("canOperate", "/flow-design/en/docs/patterns/data-states/")
  lookup("aggregate values", "/flow-design/en/docs/pages/analysis-overview/")
  lookup("drillLink", "/flow-design/en/docs/pages/analysis-overview/")
  const chart = guidance["docs/web/components/chart.md"].find((section) => section.title === "Variant rules")?.text ?? ""
  expect(chart).toContain("Do not distinguish series by color alone")
  expect(chart).toContain("color-vision simulations and grayscale")
  const fieldRow = guidance["docs/web/components/field.md"].find((section) => section.title === "Design guidelines")?.rows?.[0]
  expect(fieldRow?.avoid).toContain("errors only on top")
  expect(fieldRow?.instead).toContain("FieldError directly below")
  const textareaRow = guidance["docs/web/components/textarea.md"].find((section) => section.title === "Design guidelines")?.rows?.[0]
  expect(textareaRow?.avoid).toContain("one line tall")
  expect(textareaRow?.instead).toContain("Set rows")
  expect(guidance["docs/web/components/field.md"].find((section) => section.title === "Variants and anatomy")?.text).toContain("FieldDescription provides supporting text")
  expect(guidance["docs/web/components/dialog.md"].find((section) => section.title === "Behavior and accessibility")?.text).toContain("onDiscardRequest")
  expect(guidance["docs/web/patterns/authentication.md"].find((section) => section.title === "Variations and decisions")?.text).toContain("not authenticated until that additional check succeeds")
  expect(guidance["docs/web/components/button.md"].find((section) => section.title === "Behavior and accessibility")?.text).toContain("loading prevents another activation")
  const buttonExample = guidance["docs/web/components/button.md"].find((section) => section.title === "Behavior and accessibility")?.example
  expect(buttonExample).toContain('import { Button, buttonVariants } from "@/components/ui/button"')
  parse(buttonExample!, { sourceType: "module", plugins: ["typescript", "jsx"] })
  expect(guidance["docs/web/patterns/data-states.md"].find((section) => section.title === "Variations and decisions")?.text).toContain("canOperate")
  expect(guidance["docs/web/pages/analysis-overview.md"].find((section) => section.title === "States and decisions")?.text).toContain("aggregate values")
})

test("English direct HTML and hydrated Docs expose source-based decisions and states", async ({ page, request }) => {
  for (const [path, phrase] of [
    ["components/button", "loading prevents another activation"],
    ["patterns/data-states", "canOperate is false while refreshing"],
    ["pages/analysis-overview", "keep aggregate values"],
  ] as const) {
    const response = await request.get(`en/docs/${path}/`)
    expect(response.status()).toBe(200)
    expect(await response.text()).toContain(phrase)
    await page.goto(`en/docs/${path}/`)
    await expect(page.getByText(phrase, { exact: false }).first()).toBeVisible()
    if (path === "components/button") {
      await expect(page.locator(".docs-guide .docs-code-keyword").first()).toBeVisible()
      await expect(page.getByRole("heading", { name: "Defaults declared by exported functions" })).toBeVisible()
      await page.context().grantPermissions(["clipboard-write"], { origin: new URL(page.url()).origin })
      await page.getByRole("button", { name: "Copy code" }).click()
      await expect(page.locator(".docs-code").getByRole("status").filter({ hasText: "Copied" })).toHaveCount(1)
    }
    if (path === "pages/analysis-overview") {
      const related = page.getByRole("region", { name: "Related" })
      await expect(related.getByRole("link", { name: /Data States/ })).toHaveAttribute("href", "/flow-design/en/docs/patterns/data-states/")
      await expect(related.getByRole("link", { name: /Chart/ })).toHaveAttribute("href", "/flow-design/en/docs/components/chart/")
    }
  }
})

test("code copy explains a denied Clipboard write", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.clipboard, "writeText", { configurable: true, value: () => Promise.reject(new DOMException("denied", "NotAllowedError")) })
  })
  await page.goto("en/docs/components/button/")
  await page.getByRole("button", { name: "Copy code" }).click()
  await expect(page.getByRole("alert")).toHaveText("Could not copy. Select the text and copy it manually.")
  await expect(page.getByRole("button", { name: "Copy code" })).toBeVisible()
})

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
  await expect(page.getByRole("link", { name: /registry\/components\/ui\/button\.tsx/ })).toHaveAttribute("href", "https://github.com/ISSEI51/flow-design/blob/main/registry/components/ui/button.tsx")
  await expect(page.getByRole("heading", { name: "Exported symbols" })).toBeVisible()
  await expect(page.getByRole("row", { name: /loading loading\?: boolean/ })).toBeVisible()
  const release = JSON.parse(await readFile(resolve(root, "registry/releases/manifest.json"), "utf8")) as {
    latest: string | null
    cli: string | null
    versions: Record<string, { status: string }>
  }
  const installation = page.getByRole("region", { name: "Installation" })
  const pendingMessage = "The CLI installation command appears after Registry validation for this item."
  if (release.latest === null) {
    await expect(installation.getByText(pendingMessage, { exact: true })).toBeVisible()
    await expect(installation.locator("pre code")).toHaveCount(0)
  } else {
    expect(release.versions[release.latest]?.status).toBe("released")
    expect(release.cli).toMatch(/^\d+\.\d+\.\d+$/)
    const command = installation.locator("pre code")
    await expect(command).toHaveText(`npx shadcn@${release.cli} add @flow-design/button`)
    await expect(command).toBeVisible()
    await expect(installation.getByText(pendingMessage, { exact: true })).toHaveCount(0)
  }
  await chooseOption(page.getByRole("combobox", { name: "Language" }), "日本語")
  await expect(page).toHaveURL(/\/ja\/docs\/components\/button\/$/)
  await expect(page.getByText("処理を実行するための操作。ページの移動にはリンクを使う。").first()).toBeVisible()
  for (const heading of ["プレビュー", "導入", "設計仕様", "API リファレンス", "関連項目"]) await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible()
})

test("Changelog shows only released manifest versions in static and interactive content", async ({ page, request }) => {
  const manifestText = await readFile(resolve(root, "registry/releases/manifest.json"), "utf8").catch(() => "")
  const versions = manifestText ? Object.entries((JSON.parse(manifestText) as { versions: Record<string, { status: string }> }).versions) : []
  const released = versions.filter(([, entry]) => entry.status === "released").map(([version]) => version)
  const candidate = versions.filter(([, entry]) => entry.status !== "released").map(([version]) => version)
  await page.goto("en/changelog/")
  await expect(page.getByRole("heading", { name: "Changelog" })).toBeVisible()
  const html = await (await request.get("en/changelog/")).text()
  if (released.length) {
    for (const version of released) { await expect(page.getByRole("heading", { name: version })).toBeVisible(); expect(html).toContain(`<h2>${version}</h2>`) }
  } else {
    await expect(page.getByText("There are no formal Registry & Gallery releases.")).toBeVisible()
    expect(html).toContain("There are no formal Registry &amp; Gallery releases.")
  }
  for (const version of candidate) { await expect(page.getByRole("heading", { name: version })).toHaveCount(0); expect(html).not.toContain(`<h2>${version}</h2>`) }
  await expect(page.getByRole("link", { name: "GitHub Releases" })).toHaveAttribute("href", "https://github.com/ISSEI51/flow-design/releases")
})

test("Docs layouts at desktop and narrow mobile widths", async ({ page }) => {
  await mkdir(screenshotDir, { recursive: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("en/docs/")
  await expect(page.locator("#components li")).toHaveCount(39)
  await page.screenshot({ path: `${screenshotDir}/docs-index-en-desktop.png`, fullPage: true })
  await page.goto("ja/docs/pages/data-list/")
  await expect(page.getByRole("heading", { name: "導入" })).toBeVisible()
  await page.screenshot({ path: `${screenshotDir}/docs-data-list-ja-desktop.png`, fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("en/docs/components/button/")
  await expect(page.getByRole("heading", { name: "Installation" })).toBeVisible()
  const firstGuideline = page.locator(".docs-guide .docs-guideline-cards dl").first()
  await expect(firstGuideline).toBeVisible()
  await expect(firstGuideline.locator("dt")).toHaveText(["Avoid", "Why", "Use instead"])
  await expect(firstGuideline.locator("dd")).toHaveCount(3)
  await expect(page.locator(".docs-guide .docs-guidelines").first()).toBeHidden()
  expect(await firstGuideline.evaluate((element) => element.getBoundingClientRect().right <= innerWidth)).toBe(true)
  await page.screenshot({ path: `${screenshotDir}/docs-button-en-mobile.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole("button", { name: "Dark mode", pressed: false }).click()
  await expect(page.locator("html")).toHaveClass(/dark/)
  await page.screenshot({ path: `${screenshotDir}/docs-button-en-dark-mobile.png`, fullPage: true })
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto("ja/docs/")
  await expect(page.locator("#components li")).toHaveCount(39)
  await page.screenshot({ path: `${screenshotDir}/docs-index-ja-320.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
