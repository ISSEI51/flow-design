import { expect, test } from "@playwright/test"

import rawPages from "../content/pages.json" with { type: "json" }

type Copy = { heading: string }
type Page = { path: string; source: string; ja: Copy; en: Copy; docs?: object; gallery?: object; searchTerms?: { ja?: string[] } }
const pages = rawPages as unknown as Page[]
type Entry = { label: string; title?: string; keywords: string[]; searchTerms?: string[]; href: string; locale: string }

test("the search index has every page under its visible title, and the Japanese names of the Docs pages", async ({ request }) => {
  const index = await (await request.get("search-index.json")).json() as Entry[]
  for (const page of pages) for (const locale of ["ja", "en"] as const) {
    const href = `/flow-design/${locale}/${page.path ? `${page.path}/` : ""}`
    const names = index.filter((entry) => entry.href === href).flatMap((entry) => [entry.label, entry.title ?? "", ...entry.keywords, ...(entry.searchTerms ?? [])])
    expect(names.some((name) => name.includes(page[locale].heading)), `${href}: ${page[locale].heading}`).toBe(true)
    if (locale === "ja" && page.docs) {
      const gallery = pages.find((candidate) => candidate.gallery && candidate.source === page.source)
      const japanese = [...(page.searchTerms?.ja ?? []), ...(gallery ? [gallery.ja.heading] : [])]
      expect(japanese.length, `${href}: a Japanese name`).toBeGreaterThan(0)
      for (const name of japanese) expect(names, href).toContain(name)
    }
  }
})

for (const view of [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 390, height: 844 }]) {
  test(`${view.name}: a page is the first result for its Japanese name`, { tag: "@webkit" }, async ({ page }) => {
    await page.setViewportSize(view)
    await page.goto("ja/")
    await page.getByRole("button", { name: "検索" }).click()
    const input = page.getByRole("combobox", { name: "資料を検索" })
    const first = page.getByRole("option").first()
    for (const [query, title, path] of [
      ["はじめる", "はじめる", "docs/get-started"], ["Get Started", "はじめる", "docs/get-started"], ["ボタン", "Button", "docs/components/button"],
      ["ﾎﾞﾀﾝ", "Button", "docs/components/button"], ["ダイアログ", "Dialog", "docs/components/dialog"], ["一括操作", "Bulk Actions", "docs/patterns/bulk-actions"],
      ["設定", "Settings", "docs/patterns/settings"], ["初期設定", "初期設定", "gallery/initial-setup"], ["変更履歴", "Changelog", "changelog"], ["テーマ", "Theme Builder", "theme-builder"],
    ]) {
      await input.fill(query)
      await expect(first.locator("span").first(), query).toHaveText(title)
      await expect(first, query).toHaveAttribute("data-highlighted")
      if (query !== "ボタン" && query !== "はじめる") continue
      await page.keyboard.press("Enter")
      await expect(page).toHaveURL(new RegExp(`/ja/${path}/$`))
      await page.goto("ja/")
      await page.getByRole("button", { name: "検索" }).click()
    }
  })
}
