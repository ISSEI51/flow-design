import { expect, test } from "@playwright/test"

import rawPages from "../content/pages.json" with { type: "json" }

type Copy = { heading: string }
type Page = { path: string; source: string; ja: Copy; en: Copy; docs?: object; gallery?: object; searchTerms?: { ja?: string[] } }
const pages = rawPages as unknown as Page[]
type Entry = { label: string; title?: string; keywords: string[]; names?: string[]; searchTerms?: string[]; href: string; locale: string }

test("the search index has every page under its visible title, and the Japanese names of the Docs pages", async ({ request }) => {
  const index = await (await request.get("search-index.json")).json() as Entry[]
  for (const page of pages) for (const locale of ["ja", "en"] as const) {
    const href = `/flow-design/${locale}/${page.path ? `${page.path}/` : ""}`
    const names = index.filter((entry) => entry.href === href).flatMap((entry) => [entry.label, entry.title ?? "", ...entry.keywords, ...(entry.names ?? []), ...(entry.searchTerms ?? [])])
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
      ["サインアップ", "アカウント登録", "gallery/sign-up"], ["パスワード再設定", "アカウントの復旧", "gallery/account-recovery"], ["はじめに", "はじめる", "docs/get-started"], ["インストール", "はじめる", "docs/get-started"],
      ["プルダウン", "Select", "docs/components/select"], ["セレクトボックス", "Select", "docs/components/select"], ["トグル", "Switch", "docs/components/switch"],
      // A page with the word in its name comes before a page that has it only as a search term.
      ["権限", "Permission States", "docs/patterns/permission-states"], ["表", "Table", "docs/components/table"], ["メニュー", "Dropdown Menu", "docs/components/dropdown-menu"], ["Import", "Import", "docs/pages/import"],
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

  test(`${view.name}: a page is the first result for a common English word`, { tag: "@webkit" }, async ({ page }) => {
    await page.setViewportSize(view)
    await page.goto("en/")
    await page.getByRole("button", { name: "Search" }).click()
    const input = page.getByRole("combobox", { name: "Search documentation" })
    for (const [query, title] of [["login", "Sign In"], ["password", "Account Recovery"], ["register", "Sign Up"], ["toggle", "Switch"], ["modal", "Dialog"], ["install", "Get Started"], ["getting started", "Get Started"],
      // A page with the word in its name comes before a page that has it only as a search term.
      ["upload", "File Upload"], ["permission", "Permission States"], ["dropdown", "Dropdown Menu"], ["confirm", "Confirmation"], ["create", "Create & Edit"], ["setup", "Initial Setup"], ["menu", "Dropdown Menu"]]) {
      await input.fill(query)
      await expect(page.getByRole("option").first().locator("span").first(), query).toHaveText(title)
    }
  })
}

test("a section with the word in its heading comes before results that only mention the word", { tag: "@webkit" }, async ({ page }) => {
  const options = page.getByRole("option")
  const position = async (title: string) => (await options.locator("span:first-child").allTextContents()).indexOf(title)
  for (const [locale, words] of [
    ["ja", [["基準", "8つの美的基準", "静けさと上品さ"], ["理解", "操作や理解を妨げるアニメーションを使う", "考えなくてもわかる"], ["設計", "8つの設計ステップ", "考えなくてもわかる"]]],
    ["en", [["design", "Eight design principles", "Make understanding effortless"], ["menu", "Hiding primary actions deep in menus", "Hiding primary actions deep in menus"]]],
  ] as const) {
    await page.goto(`${locale}/`)
    await page.getByRole("button", { name: locale === "ja" ? "検索" : "Search" }).click()
    for (const [query, section, mention] of words) {
      await page.getByRole("combobox", { name: locale === "ja" ? "資料を検索" : "Search documentation" }).fill(query)
      await expect(options.first(), query).toHaveAttribute("data-highlighted")
      await expect(options.getByText(section, { exact: true }), query).toHaveCount(1)
      // The page of the word stays before the section.
      if (query === "menu") expect(await position("Dropdown Menu")).toBeLessThan(await position(section))
      else expect(await position(section), query).toBeLessThan(await position(mention))
    }
  }
})
