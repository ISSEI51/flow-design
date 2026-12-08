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
  await result.click()
  await expect(page).toHaveURL(/\/ja\/docs\/patterns\/period-comparison\/$/)
})

test("Gallery uses a distributed dark Reference image", async ({ page, request }) => {
  const response = await request.get("en/gallery/")
  expect(await response.text()).toContain("reference-application-dashboard-en-dark.png")
  await page.addInitScript(() => localStorage.setItem("flow-design-theme", "dark"))
  await page.goto("en/gallery/")
  const image = page.locator(".gallery-feature img")
  await expect(image).toHaveAttribute("src", /reference-application-dashboard-en-dark\.png$/)
  expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)
  await expect(page.locator(".gallery-feature .lucide-arrow-right")).toHaveCount(1)
})
