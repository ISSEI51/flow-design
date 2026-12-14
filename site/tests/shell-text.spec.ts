import { expect, test } from "@playwright/test"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../../", import.meta.url))

// Site shell text: no line that only repeats a heading or what the controls already show.

test("single Gallery Pages show the heading without a body that repeats it", async ({ page, request }) => {
  for (const [locale, heading, repeated] of [
    ["ja", "データ一覧", "データ一覧の完成画面を操作できます。"],
    ["en", "Data List", "Explore the working Data List screen."],
  ] as const) {
    const html = await (await request.get(`${locale}/gallery/data-list/`)).text()
    expect(html).toContain(`<h1>${heading}</h1>`)
    expect(html).not.toContain(repeated)
    await page.goto(`${locale}/gallery/data-list/`)
    await expect(page.locator(".gallery-detail-heading h1")).toHaveText(heading)
    await expect(page.locator(".gallery-detail-heading p")).toHaveCount(0)
    await expect(page.getByText(repeated)).toHaveCount(0)
  }
})

test("the Reference Application keeps the body that explains how its pages connect, and its note does not repeat it", async ({ page, request }) => {
  for (const [locale, body, note, repeated] of [
    ["ja", "20種類の画面が、1つの模擬バックエンドでつながる業務アプリケーションです。", "顧客の登録と編集がダッシュボード、分析、通知に反映される流れを確かめられます。", "模擬バックエンド"],
    ["en", "A working business application connecting all 20 pages through one simulated backend.", "Create or edit a customer and see the change flow through dashboards, analysis, and notifications.", "simulated backend"],
  ] as const) {
    const html = await (await request.get(`${locale}/gallery/reference-application/`)).text()
    expect(html).toContain(`<p class="intro">${body}</p>`)
    expect(html).toContain(`<p>${note}</p>`)
    await page.goto(`${locale}/gallery/reference-application/`)
    await expect(page.locator(".gallery-detail-heading p")).toHaveText(body)
    await expect(page.locator(".gallery-detail-notes section").first().locator("p")).toHaveText(note)
    await expect(page.locator(".gallery-detail-notes")).not.toContainText(repeated)
  }
})

test("the Gallery index shows no sentence that repeats its headings or the link to the application", async ({ page }) => {
  for (const [locale, sentences] of [
    ["ja", ["画面を見て、操作して、設計の理由を確かめる。", "架空の業務アプリで、登録から分析までを体験できます。"]],
    ["en", ["See the screens, use them, and understand their design.", "Explore a fictional business application, from records to analysis."]],
  ] as const) {
    await page.goto(`${locale}/gallery/`)
    await expect(page.locator(".gallery-heading > p")).toHaveText(["Gallery"])
    await expect(page.locator(".gallery-feature p")).toHaveCount(0)
    await expect(page.locator(".gallery-feature strong")).toHaveText(locale === "ja" ? "アプリを体験する" : "Explore the application")
    for (const sentence of sentences) await expect(page.getByText(sentence)).toHaveCount(0)
  }
})

test("Japanese Gallery labels keep a space between Latin and Japanese words", async ({ page, request }) => {
  const html = await (await request.get("ja/gallery/data-list/")).text()
  expect(html).not.toContain("Galleryに戻る")
  expect(html).toContain("Gallery に戻る")
  await page.goto("ja/gallery/data-list/")
  await expect(page.locator(".gallery-detail-top a")).toHaveText("Gallery に戻る")
  const notes = page.locator(".gallery-detail-notes")
  await expect(notes.getByRole("link", { name: "Docs で導入方法を見る" })).toBeVisible()
  await expect(notes.getByRole("link", { name: "Page の設計資料" })).toBeVisible()
  await expect(notes.getByRole("heading", { name: "使用する Patterns" })).toBeVisible()
  await expect(page.locator("main")).not.toContainText(/Galleryに|Docsで|Pageの|するPatterns/)
  // The Reference Application uses no Patterns, so it links to the Patterns in Docs.
  await page.goto("ja/gallery/reference-application/")
  await expect(page.locator(".gallery-detail-notes").getByRole("link", { name: "Docs で Patterns を見る" })).toBeVisible()
  await page.locator(".search-trigger").click()
  await expect(page.getByRole("dialog", { name: "サイト内検索" })).toHaveAccessibleDescription("資料を検索します。矢印キーで選び、Enter で開きます。")
})

test("Japanese page titles, descriptions and headings keep a space between Latin and Japanese words", async () => {
  const pages = JSON.parse(await readFile(resolve(root, "site/content/pages.json"), "utf8")) as { id: string; ja: Record<string, unknown> }[]
  const adjacent = /[A-Za-z][\u3040-\u30ff\u4e00-\u9fff]|[\u3040-\u30ff\u4e00-\u9fff][A-Za-z]/
  const found = pages.flatMap((item) => (["title", "description", "heading", "body"] as const)
    .filter((key) => typeof item.ja[key] === "string" && adjacent.test(item.ja[key] as string))
    .map((key) => `${item.id}.${key}: ${item.ja[key]}`))
  expect(found).toEqual([])
})

test("Changelog lists the versions under its heading, without an intro or a heading that repeats them", async ({ page, request }) => {
  for (const [locale, intro, section] of [
    ["ja", "各バージョンで変わった点と、影響する Registry アイテムを確認できます。", "正式リリース"],
    ["en", "See what changed in each version and which Registry items it affects.", "Formal releases"],
  ] as const) {
    const html = await (await request.get(`${locale}/changelog/`)).text()
    expect(html).not.toContain(`<p class="intro">${intro}</p>`)
    await page.goto(`${locale}/changelog/`)
    const article = page.locator("article.docs-general")
    await expect(article.locator(".docs-release").first()).toBeVisible()
    await expect(article.locator(".docs-lead")).toHaveCount(0)
    await expect(article.getByText(intro)).toHaveCount(0)
    await expect(article.getByRole("heading", { name: section })).toHaveCount(0)
    // Versions are h2 and their sections h3, as in the static HTML.
    await expect(article.locator(".docs-release header h2").first()).toHaveText(/^v\d+\.\d+\.\d+$/)
    await expect(article.locator(".docs-release h3").first()).toBeVisible()
    await expect(article.locator("h4")).toHaveCount(0)
  }
})

test("Changelog GitHub Release link is spaced from the affected item list", async ({ page }) => {
  for (const locale of ["ja", "en"] as const) {
    await page.goto(`${locale}/changelog/`)
    const links = page.locator(".docs-release > a")
    await expect(links.first()).toBeVisible()
    for (const link of await links.all()) {
      const gap = await link.evaluate((element) => element.getBoundingClientRect().top - element.previousElementSibling!.getBoundingClientRect().bottom)
      expect(gap).toBeGreaterThanOrEqual(16)
    }
  }
})

test("Gallery thumbnails are framed and dimmed only in dark mode, and the cards keep their names", async ({ page }) => {
  // The page captures have no dark variant (site/public/gallery-images is light-only).
  await page.setViewportSize({ width: 1440, height: 900 })
  const names: Record<string, string[]> = {}
  for (const theme of ["light", "dark"] as const) {
    await page.goto("en/gallery/")
    const button = page.getByRole("button", { name: "Dark mode", exact: true })
    if (await button.getAttribute("aria-pressed") !== String(theme === "dark")) await button.click()
    const cards = page.locator(".gallery-card")
    await expect(cards).toHaveCount(20)
    const style = await cards.first().locator(".gallery-card-image").evaluate((frame) => {
      const image = frame.querySelector("img")!
      return { padding: getComputedStyle(frame).paddingTop, filter: getComputedStyle(image).filter }
    })
    expect(style).toEqual(theme === "dark" ? { padding: "9.6px", filter: "brightness(0.86)" } : { padding: "0px", filter: "none" })
    await expect(cards.locator("img[alt='']")).toHaveCount(20)
    names[theme] = await cards.evaluateAll((links) => links.map((link) => link.textContent ?? ""))
  }
  expect(names.dark).toEqual(names.light)
  expect(names.dark.every((name) => name.trim().length > 0)).toBe(true)
})
