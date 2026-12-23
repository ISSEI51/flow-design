import { expect, test } from "@playwright/test"

for (const locale of ["ja", "en"] as const) for (const theme of ["light", "dark"] as const) {
  test(`${locale} ${theme}: a narrow header shows the whole language name on one line`, { tag: "@webkit" }, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("flow-design-theme", value), theme)
    for (const width of [320, 350, 390]) {
      await page.setViewportSize({ width, height: 700 })
      await page.goto(`${locale}/`)
      await page.evaluate(() => document.fonts.ready)
      const header = await page.evaluate(() => {
        const select = document.querySelector<HTMLSelectElement>(".locale-control select")!
        const boxes = [".wordmark", ".search-trigger", ".locale-control select", ".icon-button:not(.mobile-menu-button)", ".mobile-menu-button"].map((selector) => {
          const { left, right, top, bottom, width, height } = document.querySelector(selector)!.getBoundingClientRect()
          return { left, right, middle: (top + bottom) / 2, width, height }
        })
        // The width that the browser gives the select for its longest name and its own arrow.
        const natural = select.cloneNode(true) as HTMLSelectElement
        natural.style.cssText = "position:absolute;max-width:none"
        select.after(natural)
        const needed = natural.getBoundingClientRect().width
        natural.remove()
        const mark = document.querySelector(".wordmark")!
        return { boxes, needed, markLines: mark.getBoundingClientRect().height / parseFloat(getComputedStyle(mark).fontSize), sideways: document.documentElement.scrollWidth - innerWidth }
      })
      const [mark, search, select, themeButton, menu] = header.boxes
      expect(select.width, `${width} px: the select has room for the name`).toBeGreaterThanOrEqual(header.needed - 0.1)
      for (const [index, box] of header.boxes.entries()) {
        expect(Math.abs(box.middle - mark.middle), `${width} px: item ${index} is on the line`).toBeLessThanOrEqual(2)
        if (index > 0) expect(box.left, `${width} px: item ${index} does not cover the one before it`).toBeGreaterThanOrEqual(header.boxes[index - 1].right - 0.1)
      }
      expect(header.markLines, `${width} px: Flow Design is one line`).toBeLessThan(2)
      expect(menu.right).toBeLessThanOrEqual(width)
      expect(header.sideways).toBe(0)
      for (const button of [search, themeButton, menu]) { expect(button.width).toBeGreaterThanOrEqual(40); expect(button.height).toBeGreaterThanOrEqual(40) }
    }
  })
}
