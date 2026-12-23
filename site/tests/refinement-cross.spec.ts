import { expect, test } from "@playwright/test"

const fragments = ["foundation", "components", "patterns", "pages"] as const

for (const locale of ["ja", "en"] as const) {
  test(`${locale} Docs index deep links work in static HTML and after hydration`, async ({ browser, request }) => {
    const response = await request.get(`${locale}/docs/`)
    expect(response.status()).toBe(200)
    const html = await response.text()
    for (const fragment of fragments) expect(html).toContain(`id="${fragment}"`)

    for (const fragment of fragments) {
      const page = await browser.newPage({ viewport: { width: 834, height: 800 } })
      await page.goto(`${locale}/docs/#${fragment}`)
      const target = page.locator(`#${fragment}`)
      await expect(target).toBeVisible()
      await expect.poll(async () => Math.round((await target.boundingBox())?.y ?? -1)).toBeGreaterThanOrEqual(0)
      await expect.poll(async () => Math.round((await target.boundingBox())?.y ?? -1)).toBeLessThan(90)
      await expect.poll(async () => page.evaluate((id) => Boolean(document.activeElement?.closest(`#${id}`)), fragment)).toBe(true)
      await page.keyboard.press("Tab")
      expect(await page.evaluate((id) => Boolean(document.activeElement?.closest(`#${id}`)), fragment)).toBe(true)
      await page.close()
    }
  })
}

test("Docs ignores malformed URL fragments and keeps encoded deep links", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  for (const fragment of ["%%", "%E0%A4%A"]) {
    await page.goto(`en/docs/#${fragment}`)
    await expect(page.locator(".docs-index")).toBeVisible()
    await expect(page.getByRole("heading", { name: "From design to implementation.", level: 1 })).toBeVisible()
    expect(errors).toEqual([])
  }
  await page.goto("en/gallery/")
  await page.goto("en/docs/#%70ages")
  await expect(page.locator("#pages h2")).toBeFocused()
  await expect.poll(async () => Math.round((await page.locator("#pages").boundingBox())?.y ?? -1)).toBeLessThan(90)
  expect(errors).toEqual([])
})

test("Docs focuses valid same-document fragments and ignores malformed fragments", async ({ browser }) => {
  for (const locale of ["ja", "en"] as const) {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } })
    const errors: string[] = []
    page.on("pageerror", (error) => errors.push(error.message))
    await page.goto(`${locale}/docs/#%%`)
    await expect(page.locator(".docs-index")).toBeVisible()
    await page.goto(`${locale}/docs/#%70ages`)
    await expect(page.locator("#pages h2")).toBeFocused()
    await expect.poll(async () => Math.round((await page.locator("#pages").boundingBox())?.y ?? -1)).toBeLessThan(90)
    await page.goto(`${locale}/docs/#%E0%A4%A`)
    await expect(page.locator(".docs-index")).toBeVisible()
    await page.goto(`${locale}/docs/#components`)
    await expect(page.locator("#components h2")).toBeFocused()
    expect(errors).toEqual([])
    await page.close()
  }
})

test("English static Docs heading fits a 320 px browser without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 800 }, javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto("en/docs/")
  const heading = page.locator("main .docs-index h1")
  await expect(heading).toHaveText("From design to implementation.")
  const dimensions = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>("main .docs-index h1")!
    return { viewport: innerWidth, documentWidth: document.documentElement.scrollWidth, headingWidth: element.clientWidth, textWidth: element.scrollWidth }
  })
  expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewport)
  expect(dimensions.textWidth).toBeLessThanOrEqual(dimensions.headingWidth)
  // The dependency names in the installation section are long words.
  await page.goto("en/docs/components/button/")
  await expect(page.getByText(/^npm dependencies: /)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await context.close()
})

test("Docs index keeps one heading per layer and diagram alternatives without redundant explanation", async ({ page, request }) => {
  for (const locale of ["ja", "en"] as const) {
    const response = await request.get(`${locale}/docs/`)
    const html = await response.text()
    expect(html).not.toContain(locale === "ja" ? "言語とテーマに合わせて表示します" : "shown in the selected language and theme")
    await page.goto(`${locale}/docs/`)
    await expect(page.locator(".docs-index-intro h2")).toHaveCount(3)
    await expect(page.locator(".docs-index-intro .section-index")).toHaveCount(0)
    await expect(page.locator(".docs-diagram-library > p")).toHaveCount(0)
    expect(await page.locator(".docs-diagram-library img").first().getAttribute("alt")).toBeTruthy()
  }
})

test("Docs breadcrumb fragment and browser history return to the item", async ({ page }) => {
  await page.goto("en/docs/components/button/")
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Components" }).click()
  await expect(page).toHaveURL(/\/en\/docs\/#components$/)
  await expect.poll(async () => page.evaluate(() => Boolean(document.activeElement?.closest("#components")))).toBe(true)
  await page.goBack()
  await expect(page).toHaveURL(/\/en\/docs\/components\/button\/$/)
  await expect(page.getByRole("heading", { name: "Button", level: 1 })).toBeVisible()
})

test("Japanese period comparison query finds the pattern", async ({ page }) => {
  await page.goto("ja/docs/")
  await page.getByRole("button", { name: "検索" }).click()
  const input = page.getByRole("combobox", { name: "資料を検索" })
  await expect(input).toBeFocused()
  await input.fill("期間比較")
  await expect(page.getByRole("option")).toHaveCount(1)
  const result = page.getByRole("option", { name: /Period Comparison/ })
  await expect(result).toBeVisible()
  await result.click({ scroll: "none" })
  await expect(page).toHaveURL(/\/ja\/docs\/patterns\/period-comparison\/$/)
})

test("Gallery uses a distributed dark Reference image", async ({ page, request }) => {
  const response = await request.get("en/gallery/")
  expect(await response.text()).toContain("reference-application-dashboard-en-dark.png")
  await page.addInitScript(() => localStorage.setItem("flow-design-theme", "dark"))
  await page.goto("en/gallery/")
  const image = page.locator(".gallery-feature img:visible")
  await expect(image).toHaveAttribute("src", /reference-application-dashboard-en-dark\.png$/)
  // The image is lazy, so the load event does not wait for it.
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)
  await expect(page.locator(".gallery-feature .lucide-arrow-right")).toHaveCount(1)
})
