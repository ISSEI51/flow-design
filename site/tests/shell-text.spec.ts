import { expect, test } from "@playwright/test"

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

test("the Reference Application keeps the body that explains how its pages connect", async ({ page, request }) => {
  for (const [locale, body] of [
    ["ja", "20種類の画面が、1つの模擬バックエンドでつながる業務アプリケーションです。"],
    ["en", "A working business application connecting all 20 pages through one simulated backend."],
  ] as const) {
    expect(await (await request.get(`${locale}/gallery/reference-application/`)).text()).toContain(`<p class="intro">${body}</p>`)
    await page.goto(`${locale}/gallery/reference-application/`)
    await expect(page.locator(".gallery-detail-heading p")).toHaveText(body)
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
})

test("Changelog intro says what the reader finds instead of the data source", async ({ page }) => {
  for (const [locale, intro] of [
    ["ja", "各バージョンで変わった点と、影響する Registry アイテムを確認できます。"],
    ["en", "See what changed in each version and which Registry items it affects."],
  ] as const) {
    await page.goto(`${locale}/changelog/`)
    await expect(page.locator(".docs-lead")).toHaveText(intro)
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
