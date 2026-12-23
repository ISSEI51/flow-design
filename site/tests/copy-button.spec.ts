import { expect, test, type Locator, type Page } from "@playwright/test"

// Copying must not move the page: the button keeps one size in every state, so the command beside it does not wrap again. The clipboard
// is replaced, because WebKit has no clipboard permission in Playwright; install-docs.spec.ts and docs.spec.ts read the real one.

async function setClipboard(page: Page, succeeds: boolean) {
  await page.addInitScript((ok) => {
    const target = window as unknown as { copiedTexts: string[] }
    target.copiedTexts = []
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (text: string) => {
      if (!ok) return Promise.reject(new DOMException("denied", "NotAllowedError"))
      target.copiedTexts.push(text)
      return Promise.resolve()
    } } })
  }, succeeds)
}
const copiedTexts = (page: Page) => page.evaluate(() => (window as unknown as { copiedTexts: string[] }).copiedTexts)
// Positions are relative to the document, because a press can scroll the page.
const layout = (block: Locator) => block.evaluate((element) => {
  const box = (target: Element) => { const rect = target.getBoundingClientRect(); return [rect.left, rect.top + scrollY, rect.width, rect.height].map((value) => Math.round(value * 10) / 10) }
  return { block: box(element), button: box(element.querySelector("button")!), command: box(element.querySelector("code")!), page: document.documentElement.scrollHeight, sideways: document.documentElement.scrollWidth - innerWidth }
})

const pages = [["docs/get-started/", 4], ["docs/components/button/", null], ["docs/agent-skills/", 7]] as const
for (const [locale, copied, failed] of [["ja", "コピーしました", "コピーできませんでした。"], ["en", "Copied", "Could not copy"]] as const) for (const width of [320, 390, 768, 1440]) {
  test(`${locale} ${width} px: copying moves nothing and is announced`, { tag: "@webkit" }, async ({ page }) => {
    await setClipboard(page, true)
    await page.setViewportSize({ width, height: 900 })
    for (const [path, count] of pages) {
      await page.goto(`${locale}/${path}`)
      const blocks = page.locator(".docs-code")
      if (count) await expect(blocks).toHaveCount(count)
      const copies: string[] = []
      for (const [index, block] of (await blocks.all()).entries()) {
        const button = block.getByRole("button")
        const name = await button.evaluate((element) => element.getAttribute("aria-label") ?? element.textContent)
        const before = await layout(block)
        await button.click()
        await expect.poll(() => copiedTexts(page), `${path} block ${index}: the command is copied`).toEqual([...copies, (await block.locator("pre code").textContent())!])
        copies.push((await copiedTexts(page)).at(-1)!)
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
        expect(await layout(block), `${path} block ${index}: copied`).toEqual(before)
        await expect(block.getByRole("status"), `${path} block ${index}`).toHaveText(copied)
        await expect(button.locator("svg")).toBeVisible()
        await expect(button).toHaveAccessibleName(name!)
        if (index > 0) continue
        // The label returns, so that the button says again what it does.
        await expect(block.getByRole("status")).toHaveText("")
        await expect(button.locator("svg")).toHaveCount(0)
        expect(await layout(block), `${path} block ${index}: after the check mark`).toEqual(before)
      }
    }
  })

  test(`${locale} ${width} px: the message of a failed copy moves nothing and is readable`, { tag: "@webkit" }, async ({ page }) => {
    await setClipboard(page, false)
    await page.setViewportSize({ width, height: 900 })
    for (const [path] of pages) {
      await page.goto(`${locale}/${path}`)
      for (const [index, block] of (await page.locator(".docs-code").all()).entries()) {
        const before = await layout(block)
        await block.getByRole("button").click()
        const message = block.getByRole("alert")
        await expect(message, `${path} block ${index}`).toContainText(failed)
        expect(await layout(block), `${path} block ${index}: failed`).toEqual(before)
        await message.scrollIntoViewIfNeeded()
        const shown = await message.evaluate((element) => {
          const rect = element.getBoundingClientRect()
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
          return { onTop: element.contains(hit), left: rect.left >= 0, right: rect.right <= innerWidth }
        })
        expect(shown, `${path} block ${index}`).toEqual({ onTop: true, left: true, right: true })
        await page.keyboard.press("Shift")
        await expect(message).toHaveCount(0)
      }
    }
  })
}
