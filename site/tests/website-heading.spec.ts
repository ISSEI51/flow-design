import { expect, test } from "@playwright/test"

const widths = [320, 390, 834, 1440] as const
const layers = ["foundation", "components", "patterns", "pages"] as const

test("Home layer heading keeps Japanese phrases intact at four widths", async ({ page, request }) => {
  const html = await (await request.get("ja/")).text()
  expect(html).toContain('<h2 id="layers-title"><span class="heading-phrase">思想を</span><span class="heading-phrase">実装までつなぐ、</span><span class="heading-phrase">4つの層。</span></h2>')
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("ja/")
    await page.evaluate(() => document.fonts.ready)
    const heading = page.locator("#layers-title")
    await expect(heading).toHaveText("思想を実装までつなぐ、4つの層。")
    await expect(heading.locator(".heading-phrase")).toHaveText(["思想を", "実装までつなぐ、", "4つの層。"])
    const geometry = await heading.evaluate((element) => ({
      pageWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
      heading: element.getBoundingClientRect().toJSON(),
      phrases: [...element.querySelectorAll(".heading-phrase")].map((part) => ({
        text: part.textContent,
        rect: part.getBoundingClientRect().toJSON(),
        lineCount: part.getClientRects().length,
      })),
    }))
    expect(geometry.pageWidth, `${width}px document overflow`).toBeLessThanOrEqual(geometry.viewportWidth)
    for (const part of geometry.phrases) {
      expect(part.lineCount, `${width}px ${part.text} split`).toBe(1)
      expect(part.rect.left).toBeGreaterThanOrEqual(geometry.heading.left - 1)
      expect(part.rect.right).toBeLessThanOrEqual(geometry.heading.right + 1)
    }
    for (const layer of layers) {
      await expect(page.locator(`.layer-list a[href="/flow-design/ja/docs/#${layer}"]`)).toHaveCount(1)
    }
  }
})

test("Philosophy hero keeps Japanese phrases intact in static HTML and at four widths", async ({ page, request }) => {
  const html = await (await request.get("ja/philosophy/")).text()
  expect(html).toContain('<h1 aria-label="考えなくてもわかる。"><span class="hero-line">考えなくても</span><span class="hero-line">わかる。</span></h1>')
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("ja/philosophy/")
    await page.evaluate(() => document.fonts.ready)
    const heading = page.locator(".hero h1")
    await expect(heading).toHaveText("考えなくてもわかる。")
    await expect(heading.locator(".hero-line")).toHaveText(["考えなくても", "わかる。"])
    const geometry = await heading.evaluate((element) => ({
      pageWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
      lines: [...element.querySelectorAll(".hero-line")].map((part) => {
        const range = document.createRange()
        range.selectNodeContents(part)
        return { rect: range.getBoundingClientRect().toJSON(), lineCount: range.getClientRects().length }
      }),
    }))
    expect(geometry.pageWidth, `${width}px document overflow`).toBeLessThanOrEqual(geometry.viewportWidth)
    for (const line of geometry.lines) {
      expect(line.lineCount).toBe(1)
      expect(line.rect.left).toBeGreaterThanOrEqual(-1)
      expect(line.rect.right).toBeLessThanOrEqual(width + 1)
    }
  }
})

test("English headings and layer links retain their text and destinations", async ({ page, request }) => {
  const home = await (await request.get("en/")).text()
  const philosophy = await (await request.get("en/philosophy/")).text()
  expect(home).toContain("Four layers connect ideas to implementation.")
  expect(philosophy).toContain("Make understanding effortless.")
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("en/")
    await expect(page.locator("#layers-title")).toHaveText("Four layers connect ideas to implementation.")
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    for (const layer of layers) {
      await expect(page.locator(`.layer-list a[href="/flow-design/en/docs/#${layer}"]`)).toHaveCount(1)
    }
    await page.goto("en/philosophy/")
    await expect(page.locator(".hero h1")).toHaveText("Make understanding effortless.")
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})

test("English Philosophy hero fits narrow screens with a wide system font fallback", async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("en/philosophy/")
    await page.addStyleTag({ content: '.hero h1 { font-family: Verdana, "DejaVu Sans", sans-serif; }' })
    const geometry = await page.locator(".hero h1").evaluate((heading) => ({
      headingWidth: heading.clientWidth,
      textWidth: heading.scrollWidth,
      pageWidth: document.documentElement.scrollWidth,
    }))
    expect(geometry.textWidth, `${width}px heading overflow`).toBeLessThanOrEqual(geometry.headingWidth)
    expect(geometry.pageWidth, `${width}px document overflow`).toBeLessThanOrEqual(width)
  }
})
