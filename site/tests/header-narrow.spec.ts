import { expect, test } from "@playwright/test"

for (const locale of ["ja", "en"] as const) for (const theme of ["light", "dark"] as const) {
  test(`${locale} ${theme}: a narrow header shows the whole language name, or up to 384 px its icon, on one line`, { tag: "@webkit" }, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("flow-design-theme", value), theme)
    for (const width of [320, 350, 384, 385, 390]) {
      await page.setViewportSize({ width, height: 700 })
      await page.goto(`${locale}/`)
      await page.evaluate(() => document.fonts.ready)
      const header = await page.evaluate(() => {
        const select = document.querySelector<HTMLElement>(".locale-control .site-select")!
        const boxes = [".wordmark", ".search-trigger", ".locale-control .site-select", ".icon-button:not(.mobile-menu-button)", ".mobile-menu-button"].map((selector) => {
          const { left, right, top, bottom, width, height } = document.querySelector(selector)!.getBoundingClientRect()
          return { left, right, middle: (top + bottom) / 2, width, height }
        })
        // The width that the select takes for its longest name and its arrow.
        const natural = select.cloneNode(true) as HTMLElement
        natural.style.cssText = "position:absolute;width:max-content;max-width:none"
        select.after(natural)
        const needed = natural.getBoundingClientRect().width
        natural.remove()
        const mark = document.querySelector(".wordmark")!
        return { boxes, needed, name: select.querySelector("[data-slot=select-value]")!.getBoundingClientRect().width, icon: select.querySelector("svg")!.checkVisibility(), markLines: mark.getBoundingClientRect().height / parseFloat(getComputedStyle(mark).fontSize), sideways: document.documentElement.scrollWidth - innerWidth }
      })
      const [mark, search, select, themeButton, menu] = header.boxes
      expect(select.width, `${width} px: the select has room for the name`).toBeGreaterThanOrEqual(header.needed - 0.1)
      expect(header.icon).toBe(true)
      if (width <= 384) expect(header.name, `${width} px: only the icon`).toBeLessThanOrEqual(1)
      else expect(header.name, `${width} px: the name`).toBeGreaterThan(20)
      // The name of the control and its value stay for assistive technology.
      await expect(page.getByRole("combobox", { name: locale === "ja" ? "言語" : "Language", exact: true })).toHaveText(locale === "ja" ? "日本語" : "English")
      for (const [index, box] of header.boxes.entries()) {
        expect(Math.abs(box.middle - mark.middle), `${width} px: item ${index} is on the line`).toBeLessThanOrEqual(2)
        if (index > 0) expect(box.left, `${width} px: item ${index} does not cover the one before it`).toBeGreaterThanOrEqual(header.boxes[index - 1].right - 0.1)
      }
      expect(header.markLines, `${width} px: Flow Design is one line`).toBeLessThan(2)
      expect(menu.right).toBeLessThanOrEqual(width)
      expect(header.sideways).toBe(0)
      const size = width <= 384 ? 44 : 40
      for (const button of [search, select, themeButton, menu]) { expect(button.width).toBeGreaterThanOrEqual(size); expect(button.height).toBeGreaterThanOrEqual(size) }
    }
  })
}

for (const locale of ["ja", "en"] as const) for (const theme of ["light", "dark"] as const) {
  test(`${locale} ${theme}: the header is one row without overlap at every width from 320 to 1440 px`, { tag: "@webkit" }, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("flow-design-theme", value), theme)
    await page.goto(`${locale}/docs/agent-skills/`)
    await page.evaluate(() => document.fonts.ready)
    const navigations = new Set<string>()
    // 370 px is the last width of the most compact row, 371 px the first of the next one.
    const widths = [370, 371, ...Array.from({ length: 57 }, (_, index) => 320 + index * 20)].sort((a, b) => a - b)
    for (const width of widths) {
      await page.setViewportSize({ width, height: 700 })
      const header = await page.evaluate(() => {
        const shown = [...document.querySelectorAll<HTMLElement>(".wordmark, .desktop-nav > a, .header-actions > *")].filter((element) => element.checkVisibility())
        const text = document.createRange()
        return {
          items: shown.map((element) => {
            const { left, right, top, bottom } = element.getBoundingClientRect()
            text.selectNodeContents(element)
            return { name: element.textContent, left, right, middle: (top + bottom) / 2, link: element.matches("a"), lines: text.getBoundingClientRect().height / parseFloat(getComputedStyle(element).fontSize) }
          }),
          navigation: document.querySelector(".desktop-nav")!.checkVisibility() ? "links" : "menu",
          menuButton: document.querySelector(".mobile-menu-button")!.checkVisibility(),
          sideways: document.documentElement.scrollWidth - innerWidth,
        }
      })
      navigations.add(header.navigation)
      expect(header.menuButton, `${width} px: either the links or the menu button`).toBe(header.navigation === "menu")
      expect(header.sideways, `${width} px`).toBe(0)
      expect(header.items.at(-1)!.right, `${width} px`).toBeLessThanOrEqual(width)
      for (const [index, item] of header.items.entries()) {
        expect(Math.abs(item.middle - header.items[0].middle), `${width} px: ${item.name} is on the line`).toBeLessThanOrEqual(2)
        if (item.link) expect(item.lines, `${width} px: ${item.name} is one line`).toBeLessThan(2)
        // Links have at least 12 px between them; the controls of a narrow header may touch.
        if (index > 0) expect(item.left - header.items[index - 1].right, `${width} px: space before ${item.name}`).toBeGreaterThanOrEqual(item.link ? 12 : -0.1)
      }
    }
    expect([...navigations]).toEqual(["menu", "links"])
  })
}

for (const locale of ["ja", "en"] as const) test(`${locale}: text of 200 % leaves every control of the header in the bar and in the window`, { tag: "@webkit" }, async ({ page }) => {
  await page.goto(`${locale}/docs/components/button/`)
  await page.addStyleTag({ content: "html { font-size: 200% !important }" })
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    const header = await page.evaluate(() => {
      const bar = document.querySelector(".header-inner")!.getBoundingClientRect()
      const items = [...document.querySelectorAll(".wordmark, .desktop-nav > a, .header-actions > *")].filter((element) => element.checkVisibility()).map((element) => element.getBoundingClientRect())
      return {
        sideways: document.documentElement.scrollWidth - innerWidth,
        outside: items.filter((item) => item.left < bar.left || item.right > bar.right || item.top < bar.top || item.bottom > bar.bottom).length,
        overlaps: items.filter((item, index) => items.slice(index + 1).some((other) => item.left < other.right - 1 && other.left < item.right - 1 && item.top < other.bottom - 1 && other.top < item.bottom - 1)).length,
      }
    })
    expect(header, `${width} px`).toEqual({ sideways: 0, outside: 0, overlaps: 0 })
    // A fragment opens below the bar, and the menu starts at its lower edge.
    const bar = page.locator(".header-inner")
    const end = await bar.evaluate((element) => element.getBoundingClientRect().bottom)
    await page.evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; scrollTo(0, 0); location.hash = ""; location.hash = "docs-installation" })
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0)
    expect(await page.locator("#docs-installation").evaluate((heading) => heading.getBoundingClientRect().top), `${width} px`).toBeGreaterThanOrEqual(end)
    const button = page.locator(".mobile-menu-button")
    if (!await button.isVisible()) continue
    await button.click()
    expect(await page.locator("#mobile-nav").evaluate((menu) => menu.getBoundingClientRect().top), `${width} px`).toBeGreaterThanOrEqual(end - 2)
    await button.click()
  }
})

// The fonts of Linux draw the texts wider than those of macOS, so a header that fits on one can leave the window on the other.
const widerText = "body * { letter-spacing: .055em !important } body .wordmark { letter-spacing: .01em !important }"
for (const locale of ["ja", "en"] as const) test(`${locale}: text that is about 10 % wider leaves the header on one line and every control in the window`, { tag: "@webkit" }, async ({ page }) => {
  for (const path of ["docs/components/button/", "gallery/data-list/", "theme-builder/"]) {
    await page.goto(`${locale}/${path}`)
    const mark = () => page.locator(".wordmark").evaluate((element) => element.getBoundingClientRect().width)
    const before = await mark()
    await page.addStyleTag({ content: widerText })
    expect(await mark()).toBeGreaterThan(before * 1.08)
    // The header is the same on every page; the pages after the first only need the widths of their own steps.
    const widths = path.startsWith("docs") ? [...Array.from({ length: 41 }, (_, index) => 320 + index * 4), 600, 768, 960, 961, 976, 1024, 1280, 1440] : [320, 360, 390, 480, 600, 768, 961, 1024, 1440]
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 })
      const state = await page.evaluate(() => {
        const bar = document.querySelector(".header-inner")!.getBoundingClientRect()
        const items = [...document.querySelectorAll(".wordmark, .desktop-nav > a, .header-actions > *")].filter((element) => element.checkVisibility()).map((element) => element.getBoundingClientRect())
        const controls = [...document.querySelectorAll("main :is(button, a, input, select, [role=combobox]), .docs-aside a")].filter((element) => element.checkVisibility() && !element.closest("pre, table, .docs-props, .gallery-stage"))
        return {
          sideways: document.documentElement.scrollWidth - innerWidth,
          outside: items.filter((item) => item.left < bar.left || item.right > bar.right).length,
          lines: items.filter((item) => Math.abs((item.top + item.bottom) / 2 - (items[0].top + items[0].bottom) / 2) > 2).length,
          overlaps: items.filter((item, index) => index > 0 && item.left < items[index - 1].right - 0.1).length,
          cut: controls.filter((element) => { const { left, right } = element.getBoundingClientRect(); return left < -1 || right > innerWidth + 1 }).map((element) => element.textContent),
        }
      })
      expect(state, `${path} ${width} px`).toEqual({ sideways: 0, outside: 0, lines: 0, overlaps: 0, cut: [] })
    }
  }
})
