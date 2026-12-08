import { expect, test } from "@playwright/test"

test("localized Home and Philosophy content is present in direct HTML responses", async ({ request }) => {
  const home = await (await request.get("en/")).text()
  const homeJa = await (await request.get("ja/")).text()
  const philosophyJa = await (await request.get("ja/philosophy/")).text()
  const philosophyEn = await (await request.get("en/philosophy/")).text()
  expect(home).toContain("Design the journey, not just the interface.")
  expect(home).toContain("Reference Application")
  expect(home).toContain("reference-application-dashboard-en.png")
  expect(home).toContain("reference-application-dashboard-en-mobile.png")
  expect(homeJa).toContain("reference-application-dashboard.png")
  expect(homeJa).toContain("reference-application-dashboard-mobile.png")
  expect(homeJa).not.toContain("reference-application-dashboard-en.png")
  expect(philosophyJa).toContain("8つの美的基準")
  expect(philosophyJa).toContain("11の避けるべきパターン")
  expect(philosophyJa).not.toContain("Eight aesthetic standards")
  expect(philosophyEn).toContain("Eight aesthetic standards")
  expect(philosophyEn).toContain("Eleven patterns to avoid")
  expect(philosophyEn).not.toContain("8つの美的基準")
})

test("English Home loads the English application capture at desktop and mobile widths", async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("en/")
    const image = page.locator(".product-figure img")
    await image.scrollIntoViewIfNeeded()
    await expect(image).toHaveJSProperty("complete", true)
    expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)
    expect(await image.evaluate((element: HTMLImageElement) => element.currentSrc)).toMatch(
      width === 390 ? /reference-application-dashboard-en-mobile\.png$/ : /reference-application-dashboard-en\.png$/,
    )
  }
})

test("mobile Home and Philosophy keep their actions and content within the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto("ja/")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("画面ではなく、目的からゴールまでをデザインする。")
  await expect(page.getByRole("button", { name: "検索" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Get Started" }).first()).toBeVisible()
  await expect(page.locator(".product-figure source")).toHaveAttribute("srcset", /dashboard-mobile\.png$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole("button", { name: "メニュー" }).click()
  await expect(page.getByRole("navigation", { name: "モバイルナビゲーション" })).toBeVisible()
  await page.getByRole("navigation", { name: "モバイルナビゲーション" }).getByRole("link", { name: "思想" }).click()
  await expect(page.getByRole("heading", { name: "11の避けるべきパターン" })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("Philosophy index entries match localized static content and section anchors", async ({ request }) => {
  const index = await (await request.get("search-index.json")).json() as Array<{ value: string; label: string; href: string; locale: "ja" | "en" }>
  const entries = index.filter((item) => item.value.startsWith("philosophy:"))
  expect(entries).toHaveLength(80)
  const html = {
    ja: await (await request.get("ja/philosophy/")).text(),
    en: await (await request.get("en/philosophy/")).text(),
  }
  for (const entry of entries) {
    const target = new URL(entry.href, "http://127.0.0.1:5200")
    expect(target.pathname).toBe(`/flow-design/${entry.locale}/philosophy/`)
    expect(html[entry.locale], entry.value).toContain(`id="${target.hash.slice(1)}"`)
    expect(html[entry.locale], entry.value).toContain(entry.label)
  }
  expect(entries.find((item) => item.label === "Quiet elegance")?.href).toBe("/flow-design/en/philosophy/#aesthetics-1")
  expect(entries.find((item) => item.label === "必要なものは削らない")?.href).toBe("/flow-design/ja/philosophy/#principles-8")
})

test("search opens representative Philosophy results in the correct language", async ({ page }) => {
  await page.goto("en/")
  await page.getByRole("button", { name: "Search" }).click()
  await page.getByRole("combobox", { name: "Search documentation" }).fill("Quiet elegance")
  await page.getByRole("option", { name: /Quiet elegance/ }).click()
  await expect(page).toHaveURL(/\/en\/philosophy\/#aesthetics-1$/)
  await expect(page.locator("#aesthetics-1")).toBeVisible()

  await page.goto("ja/")
  await page.getByRole("button", { name: "検索" }).click()
  await page.getByRole("combobox", { name: "資料を検索" }).fill("必要なものは削らない")
  await page.getByRole("option", { name: /必要なものは削らない/ }).click()
  await expect(page).toHaveURL(/\/ja\/philosophy\/#principles-8$/)
  await expect(page.locator("#principles-8")).toBeVisible()
})

test("established journey diagram is available in both themes with localized text alternatives", async ({ page, request }) => {
  for (const mode of ["light", "dark"] as const) {
    const response = await request.get(`diagrams/journey-${mode}.svg`)
    expect(response.status()).toBe(200)
    expect(response.headers()["content-type"]).toContain("image/svg+xml")
  }
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("en/philosophy/")
  await expect(page.locator(".philosophy-diagram figcaption")).toContainText("purpose, understanding, decision, action, and goal")
  await expect(page.locator(".philosophy-diagram .diagram-light")).toBeVisible()
  expect(await page.locator(".philosophy-diagram .diagram-light").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  await page.getByRole("button", { name: "Theme: system" }).click()
  await page.getByRole("button", { name: "Theme: light" }).click()
  const darkDiagram = page.locator(".philosophy-diagram .diagram-dark")
  await darkDiagram.scrollIntoViewIfNeeded()
  await expect(darkDiagram).toBeVisible()
  await expect.poll(() => darkDiagram.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  await page.goto("ja/philosophy/")
  await expect(page.locator(".philosophy-diagram figcaption")).toContainText("目的、理解、判断、行動、ゴール")
  await expect(page.locator(".philosophy-diagram .diagram-dark")).toHaveAttribute("alt", /目的から、状況を理解し/)
  await page.setViewportSize({ width: 390, height: 844 })
  const widths = await page.locator(".diagram-viewport").evaluate((region) => ({ visible: region.clientWidth, full: region.scrollWidth }))
  expect(widths.full).toBeGreaterThan(widths.visible)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
