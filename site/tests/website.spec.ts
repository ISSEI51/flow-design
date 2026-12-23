import { expect, test } from "@playwright/test"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../../", import.meta.url))

test("localized Home and Philosophy content is present in direct HTML responses", async ({ request }) => {
  const home = await (await request.get("en/")).text()
  const homeJa = await (await request.get("ja/")).text()
  const philosophyJa = await (await request.get("ja/philosophy/")).text()
  const philosophyEn = await (await request.get("en/philosophy/")).text()
  expect(home).toContain("Design the journey, not just the interface.")
  expect(home).toContain("Reference Application")
  expect(home).toContain("reference-application-dashboard-en.png")
  expect(home).toContain("reference-application-dashboard-en-mobile.png")
  expect(home).toContain("reference-application-dashboard-en-dark.png")
  expect(home).toContain("reference-application-dashboard-en-dark-mobile.png")
  expect(homeJa).toContain("reference-application-dashboard.png")
  expect(homeJa).toContain("reference-application-dashboard-mobile.png")
  expect(homeJa).toContain("reference-application-dashboard-dark.png")
  expect(homeJa).toContain("reference-application-dashboard-dark-mobile.png")
  expect(homeJa).not.toContain("reference-application-dashboard-en.png")
  for (const [locale, html] of [["ja", homeJa], ["en", home]] as const) {
    const sections = [...html.matchAll(/<section class="site-section ([^"]+)"/g)].map((match) => match[1])
    expect(sections).toEqual(["journey-section", "product-section", "layer-section", "closing-section"])
    expect(html).toContain(`/flow-design/${locale}/gallery/reference-application/`)
    for (const layer of ["foundation", "components", "patterns", "pages"]) {
      expect(html).toContain(`/flow-design/${locale}/docs/#${layer}`)
    }
    expect(html).not.toMatch(/公開準備中|in preparation/)
  }
  expect(philosophyJa).toContain("8つの美的基準")
  expect(philosophyJa).toContain("11の避けるべきパターン")
  expect(philosophyJa).not.toContain("Eight aesthetic standards")
  expect(philosophyEn).toContain("Eight aesthetic standards")
  expect(philosophyEn).toContain("Eleven patterns to avoid")
  expect(philosophyEn).not.toContain("8つの美的基準")
})

test("Home loads localized application captures in both themes and widths", async ({ page }) => {
  for (const locale of ["ja", "en"] as const) for (const theme of ["light", "dark"] as const) for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`${locale}/`)
    const button = page.getByRole("button", { name: locale === "ja" ? "ダークモード" : "Dark mode", exact: true })
    if (await button.getAttribute("aria-pressed") !== String(theme === "dark")) await button.click()
    const image = page.locator(`.product-image-${theme} img`)
    await image.scrollIntoViewIfNeeded()
    await expect(image).toBeVisible()
    await expect(image).toHaveAttribute("alt", locale === "ja" ? /事業の状況.*MRR/ : /business overview.*MRR/)
    await expect(image).toHaveJSProperty("complete", true)
    expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)
    const suffix = `${locale === "en" ? "-en" : ""}${theme === "dark" ? "-dark" : ""}${width === 390 ? "-mobile" : ""}.png`
    expect(await image.evaluate((element: HTMLImageElement) => element.currentSrc)).toMatch(new RegExp(`reference-application-dashboard${suffix.replace(".", "\\.")}$`))
    expect(await page.locator(`.product-image-${theme === "dark" ? "light" : "dark"} img`).isVisible()).toBe(false)
  }
})

test("Home image sizes in the HTML match the PNG files", async ({ request }) => {
  // A <source> without width and height makes the browser reserve the <img> aspect ratio (1440x900) for the 390x1200 mobile capture.
  const pngSize = async (name: string) => {
    const bytes = await readFile(resolve(root, "site/public/images", name))
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)].map(String)
  }
  for (const locale of ["ja", "en"] as const) {
    const html = await (await request.get(`${locale}/`)).text()
    for (const theme of ["", "-dark"]) {
      const name = `reference-application-dashboard${locale === "en" ? "-en" : ""}${theme}`
      const source = html.match(new RegExp(`<source media="\\(max-width: 600px\\)" srcSet="[^"]*/${name}-mobile\\.png" width="(\\d+)" height="(\\d+)"`))
      expect(source, `${locale}${theme}: mobile <source> with width and height`).not.toBeNull()
      expect(source!.slice(1)).toEqual(await pngSize(`${name}-mobile.png`))
      const img = html.match(new RegExp(`<img src="[^"]*/${name}\\.png" width="(\\d+)" height="(\\d+)"`))
      expect(img, `${locale}${theme}: <img> with width and height`).not.toBeNull()
      expect(img!.slice(1)).toEqual(await pngSize(`${name}.png`))
    }
  }
})

test("Home keeps the application capture's box height while the image loads", async ({ page }) => {
  // Each condition requests a different file, and its response is held until the placeholder height is measured.
  let held = Promise.resolve()
  let release = () => {}
  await page.route(/reference-application-dashboard[^/]*\.png$/, async (route) => { await held; await route.continue() })
  for (const [locale, theme, width] of [["ja", "light", 390], ["en", "dark", 390], ["en", "light", 1440]] as const) {
    held = new Promise<void>((done) => { release = done })
    await page.setViewportSize({ width, height: 844 })
    // The image response is held, and WebKit delays the load event for it; the steps below wait for their own elements.
    await page.goto(`${locale}/`, { waitUntil: "domcontentloaded" })
    const button = page.getByRole("button", { name: locale === "ja" ? "ダークモード" : "Dark mode", exact: true })
    if (await button.getAttribute("aria-pressed") !== String(theme === "dark")) await button.click()
    const image = page.locator(`.product-image-${theme} img`)
    await image.scrollIntoViewIfNeeded()
    await expect(image).toHaveJSProperty("complete", false)
    const before = (await image.boundingBox())!.height
    release()
    await expect(image).toHaveJSProperty("complete", true)
    expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)
    expect(Math.abs((await image.boundingBox())!.height - before), `${locale} ${theme} ${width}px: height before load ${before}`).toBeLessThanOrEqual(1)
  }
})

test("Home actions open the Reference Application and Get Started guide directly", async ({ page }) => {
  await page.goto("ja/")
  await page.getByRole("link", { name: "Reference Application を体験する" }).click()
  await expect(page).toHaveURL(/\/ja\/gallery\/reference-application\/$/)
  await expect(page.getByRole("heading", { level: 1, name: "Reference Application" })).toBeVisible()
  await page.goto("en/")
  await page.getByRole("link", { name: "Get Started" }).click()
  await expect(page).toHaveURL(/\/en\/docs\/get-started\/$/)
  await expect(page.getByRole("heading", { level: 1, name: "Get Started" })).toBeVisible()
})

test("mobile Home and Philosophy keep their actions and content within the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto("ja/")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("画面ではなく、目的からゴールまでをデザインする。")
  await expect(page.getByRole("button", { name: "検索" })).toBeVisible()
  await expect(page.getByRole("link", { name: "思想を読む" }).first()).toBeVisible()
  await expect(page.locator(".product-image-light source")).toHaveAttribute("srcset", /dashboard-mobile\.png$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole("button", { name: "メニュー" }).click()
  await expect(page.getByRole("navigation", { name: "モバイルナビゲーション" })).toBeVisible()
  await page.getByRole("navigation", { name: "モバイルナビゲーション" }).getByRole("link", { name: "Philosophy" }).click()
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
  await page.getByRole("option", { name: /Quiet elegance/ }).click({ scroll: "none" })
  await expect(page).toHaveURL(/\/en\/philosophy\/#aesthetics-1$/)
  await expect(page.locator("#aesthetics-1")).toBeVisible()

  await page.goto("ja/")
  await page.getByRole("button", { name: "検索" }).click()
  await page.getByRole("combobox", { name: "資料を検索" }).fill("必要なものは削らない")
  await page.getByRole("option", { name: /必要なものは削らない/ }).click({ scroll: "none" })
  await expect(page).toHaveURL(/\/ja\/philosophy\/#principles-8$/)
  await expect(page.locator("#principles-8")).toBeVisible()
})

test("established journey diagram is available in both themes with localized text alternatives", async ({ page, request }) => {
  for (const locale of ["ja", "en"] as const) {
    for (const mode of ["light", "dark"] as const) {
      const response = await request.get(`diagrams/journey${locale === "en" ? "-en" : ""}-${mode}.svg`)
      expect(response.status()).toBe(200)
      expect(response.headers()["content-type"]).toContain("image/svg+xml")
      if (locale === "en") expect(await response.text()).not.toMatch(/[\u3040-\u30ff\u3400-\u9fff]/)
    }
  }
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("en/philosophy/")
  await expect(page.locator(".philosophy-diagram figcaption")).toBeHidden()
  await expect(page.locator(".philosophy-diagram .diagram-light")).toHaveAttribute("src", /journey-en-light\.svg$/)
  await expect(page.locator(".philosophy-diagram .diagram-light")).toHaveAttribute("alt", /understanding the situation/)
  await expect(page.locator(".philosophy-journey .journey-steps")).toHaveCount(0)
  await expect(page.locator(".philosophy-diagram .diagram-light")).toBeVisible()
  await expect(page.locator(".idea-section .docs-diagram figcaption:visible")).toHaveText(["Clear Wording Without Repetition", "Layout: Avoid and Use"])
  expect(await page.locator(".philosophy-diagram .diagram-light").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  await page.getByRole("button", { name: "Dark mode", pressed: false }).click()
  const darkDiagram = page.locator(".philosophy-diagram .diagram-dark")
  await darkDiagram.scrollIntoViewIfNeeded()
  await expect(darkDiagram).toBeVisible()
  await expect.poll(() => darkDiagram.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  await page.goto("ja/philosophy/")
  await expect(page.locator(".philosophy-diagram figcaption")).toContainText("図は左右にスクロールできます")
  await expect(page.locator(".philosophy-journey .journey-steps")).toHaveCount(0)
  await expect(page.locator(".philosophy-diagram .diagram-light")).toHaveAttribute("src", /journey-light\.svg$/)
  await expect(page.locator(".philosophy-diagram .diagram-dark")).toHaveAttribute("alt", /目的から、状況を理解し/)
  await page.setViewportSize({ width: 390, height: 844 })
  const widths = await page.locator(".diagram-viewport").evaluate((region) => ({ visible: region.clientWidth, full: region.scrollWidth }))
  expect(widths.full).toBeGreaterThan(widths.visible)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("Docs figures use the route language and selected theme in static HTML and the client", async ({ page, request }) => {
  const cases = [
    ["docs/design-tokens", "tokens"],
    ["docs/components/button", "button-anatomy"],
    ["docs/patterns/analysis-filters", "analysis-operations"],
    ["docs/pages/member-management", "pages-administration-invitation"],
  ] as const
  for (const [route, name] of cases) {
    for (const locale of ["ja", "en"] as const) {
      const html = await (await request.get(`${locale}/${route}/`)).text()
      const stem = `diagrams/${name}${locale === "en" ? "-en" : ""}`
      expect(html).toContain(`${stem}-light.svg`)
      expect(html).toContain(`${stem}-dark.svg`)
      if (locale === "en") expect(html).not.toContain(`diagrams/${name}-light.svg`)
    }
    const svg = await (await request.get(`diagrams/${name}-en-light.svg`)).text()
    expect(svg).not.toMatch(/[\u3040-\u30ff\u3400-\u9fff、／〜（）]/)
  }
  await page.goto("en/docs/components/button/")
  const light = page.locator(".docs-diagram .diagram-light").first()
  await expect(light).toHaveAttribute("src", /button-anatomy-en-light\.svg$/)
  await expect(light).toHaveAttribute("alt", /48px-high container/)
  await expect(light).toBeVisible()
  await light.scrollIntoViewIfNeeded()
  await expect.poll(() => light.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  await page.getByRole("button", { name: "Dark mode", pressed: false }).click()
  const dark = page.locator(".docs-diagram .diagram-dark").first()
  await dark.scrollIntoViewIfNeeded()
  await expect(dark).toBeVisible()
  await expect.poll(() => dark.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
})

test("focused Docs and Journey diagrams scroll horizontally with arrow keys", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const locale of ["ja", "en"] as const) {
    for (const route of ["philosophy", "docs"] as const) {
      await page.goto(`${locale}/${route}/`)
      const themeButton = page.getByRole("button", { name: locale === "ja" ? "ダークモード" : "Dark mode", exact: true })
      // Open the disclosure once the interactive app has replaced the prerendered HTML.
      await expect(themeButton).toHaveAttribute("aria-pressed", /^(true|false)$/)
      if (route === "docs") {
        const disclosure = page.locator(".docs-diagram-library details").first()
        await disclosure.locator("summary").click()
        await expect(disclosure).toHaveJSProperty("open", true)
      }
      const viewport = route === "docs"
        ? page.locator(".docs-diagram-library .docs-diagram-viewport").first()
        : page.locator(".philosophy-diagram .diagram-viewport")
      for (const theme of ["light", "dark"] as const) {
        const pressed = String(theme === "dark")
        if (await themeButton.getAttribute("aria-pressed") !== pressed) await themeButton.click()
        await expect(themeButton).toHaveAttribute("aria-pressed", pressed)
        // Lazy image and font loading can change scrollY independently of the arrow key.
        await page.evaluate(() => document.fonts.ready)
        await viewport.scrollIntoViewIfNeeded()
        const image = viewport.locator("img:visible")
        await image.scrollIntoViewIfNeeded()
        await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)
        await viewport.focus()
        await expect(viewport).toBeFocused()
        const before = await viewport.evaluate((element) => {
          element.scrollLeft = 0
          return { width: element.scrollWidth - element.clientWidth, y: window.scrollY }
        })
        expect(before.width).toBeGreaterThan(0)
        await page.keyboard.press("ArrowRight")
        const afterRight = await viewport.evaluate((element) => ({ x: element.scrollLeft, y: window.scrollY }))
        expect(afterRight.x).toBeGreaterThan(0)
        expect(afterRight.y).toBe(before.y)
        await page.keyboard.press("ArrowLeft")
        const afterLeft = await viewport.evaluate((element) => ({ x: element.scrollLeft, y: window.scrollY }))
        expect(afterLeft.x).toBe(0)
        expect(afterLeft.y).toBe(before.y)
        await expect(viewport).toBeFocused()
      }
    }
  }
})

test("diagram arrows retain default behavior when scrolling is unavailable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("en/philosophy/")
  const viewport = page.locator(".philosophy-diagram .diagram-viewport")
  await viewport.focus()
  const results = await viewport.evaluate((element) => {
    const dispatch = (target: Element, key: string, options = {}) => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options })
      target.dispatchEvent(event)
      return event.defaultPrevented
    }
    element.scrollLeft = 0
    const leftEdge = dispatch(element, "ArrowLeft")
    const modified = ["altKey", "ctrlKey", "metaKey", "shiftKey"].map((key) => dispatch(element, "ArrowRight", { [key]: true }))
    const child = dispatch(element.querySelector("img")!, "ArrowRight")
    const button = document.querySelector("button") as HTMLButtonElement
    button.focus()
    const unfocused = dispatch(element, "ArrowRight")
    element.focus()
    element.scrollLeft = element.scrollWidth
    const rightEdge = dispatch(element, "ArrowRight")
    return { leftEdge, modified, child, unfocused, rightEdge, atRightEdge: element.scrollLeft === element.scrollWidth - element.clientWidth }
  })
  expect(results).toEqual({ leftEdge: false, modified: [false, false, false, false], child: false, unfocused: false, rightEdge: false, atRightEdge: true })
  await page.setViewportSize({ width: 1280, height: 844 })
  const noOverflow = await viewport.evaluate((element) => {
    const event = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })
    element.dispatchEvent(event)
    return { prevented: event.defaultPrevented, overflow: element.scrollWidth - element.clientWidth }
  })
  expect(noOverflow.overflow).toBeLessThanOrEqual(0)
  expect(noOverflow.prevented).toBe(false)
})
