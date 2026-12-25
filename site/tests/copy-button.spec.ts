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
/** Records in the page what a copy shows. It is shown for 2 seconds only, which a slow test process can miss. */
const watchCopied = (block: Locator) => block.evaluate((element) => {
  const target = window as unknown as { copiedState?: unknown }
  target.copiedState = undefined
  const status = element.querySelector('[role="status"]')!, button = element.querySelector("button")!
  const observer = new MutationObserver(() => {
    if (!status.textContent) return
    observer.disconnect()
    const rect = button.getBoundingClientRect()
    target.copiedState = { status: status.textContent, mark: button.querySelector("svg")?.checkVisibility() ?? false, button: [rect.left, rect.top + scrollY, rect.width, rect.height].map((value) => Math.round(value * 10) / 10) }
  })
  observer.observe(status, { childList: true, characterData: true, subtree: true })
})

const pages = [["docs/get-started/", 4], ["docs/components/button/", null], ["docs/agent-skills/", 3]] as const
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
        await watchCopied(block)
        await button.click()
        await expect.poll(() => copiedTexts(page), `${path} block ${index}: the command is copied`).toEqual([...copies, (await block.locator("pre code").textContent())!])
        copies.push((await copiedTexts(page)).at(-1)!)
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
        expect(await layout(block), `${path} block ${index}: copied`).toEqual(before)
        expect(await page.evaluate(() => (window as unknown as { copiedState: unknown }).copiedState), `${path} block ${index}`).toEqual({ status: copied, mark: true, button: before.button })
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
        const shown = await message.evaluate((element) => {
          const rect = element.getBoundingClientRect()
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
          return { onTop: element.contains(hit), left: rect.left >= 0, right: rect.right <= innerWidth }
        })
        expect(shown, `${path} block ${index}`).toEqual({ onTop: true, left: true, right: true })
        await page.keyboard.press("Escape")
        await expect(message).toHaveCount(0)
      }
    }
  })
}

// Where the message is, and whether it covers its command.
const messageState = (block: Locator) => block.evaluate((element) => {
  const message = element.querySelector('[role="alert"]')!.getBoundingClientRect(), box = element.getBoundingClientRect()
  return { inside: message.top >= document.querySelector(".site-header")!.getBoundingClientRect().bottom && message.bottom <= innerHeight && message.left >= 0 && message.right <= document.documentElement.clientWidth, covers: message.top < box.bottom && message.bottom > box.top }
})
// A finger drag that scrolls the page. Playwright can send one only in Chromium; in WebKit its first event and the scroll are sent apart.
async function touchScroll(page: Page, distance: number) {
  const before = await page.evaluate(() => scrollY)
  if (test.info().project.name === "chromium") {
    const session = await page.context().newCDPSession(page)
    const point = (y: number) => [{ x: 60, y }]
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(500) })
    for (let step = 1; step <= 10; step++) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(500 - distance * step / 10) })
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  } else await page.evaluate((y) => {
    document.elementFromPoint(60, 500)!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }))
    scrollBy({ top: y, behavior: "instant" })
  }, distance)
  await expect.poll(() => page.evaluate(() => scrollY)).not.toBe(before)
}
// Aligns the block with the bottom of the window or with the header at its top, 1 px inside.
// WebKit ends a scroll to a fraction of a pixel one frame later, up to 1 px further, so this scrolls to whole pixels and waits.
const align = (block: Locator, edge: "bottom" | "top") => block.evaluate(async (element, at) => {
  const box = element.getBoundingClientRect()
  scrollTo({ top: Math.round(scrollY + (at === "bottom" ? box.bottom - innerHeight + 1 : box.top - document.querySelector(".site-header")!.getBoundingClientRect().bottom - 1)), behavior: "instant" })
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
}, edge)

for (const [locale, copyLabel] of [["ja", "コードをコピー"], ["en", "Copy code"]] as const) {
  test.describe(`${locale}: the message of a failed copy on a phone`, { tag: "@webkit" }, () => {
    test.use({ viewport: { width: 390, height: 700 }, hasTouch: true })
    test("is in the window at each position of the block, and stays during a touch scroll", async ({ page }) => {
      await setClipboard(page, false)
      await page.goto(`${locale}/docs/get-started/`)
      const blocks = await page.locator(".docs-code").all()
      for (const [index, block] of blocks.entries()) for (const edge of ["bottom", "top"] as const) {
        await align(block, edge)
        const before = await page.evaluate(() => scrollY)
        await block.getByRole("button").tap()
        const message = block.getByRole("alert")
        await expect(message).toBeVisible()
        expect(await messageState(block), `block ${index} at the ${edge}`).toEqual({ inside: true, covers: false })
        expect(await page.evaluate(() => scrollY)).toBe(before)
        if (index === 1) { await touchScroll(page, 120); await expect(message).toBeVisible(); expect((await messageState(block)).covers).toBe(false) }
        await page.keyboard.press("Shift")
        await expect(message).toBeVisible()
        // The next copy closes it, also when that copy is in another block.
        await blocks[(index + 1) % blocks.length].getByRole("button").tap()
        await expect(message).toHaveCount(0)
        await page.keyboard.press("Escape")
        await expect(page.locator(".copy-error")).toHaveCount(0)
      }
    })

    test("stays while the command is selected and closes after the manual copy", async ({ page }) => {
      await setClipboard(page, false)
      await page.goto(`${locale}/docs/get-started/`)
      const block = page.locator(".docs-code").first()
      await block.getByRole("button").click()
      const message = block.getByRole("alert")
      await expect(message).toBeVisible()
      const line = (await block.locator(".docs-code-line").first().boundingBox())!
      for (const clickCount of [2, 3]) {
        await page.mouse.click(line.x + 30, line.y + 8, { clickCount })
        expect(await page.evaluate(() => getSelection()!.toString().length)).toBeGreaterThan(0)
        await expect(message).toBeVisible()
        // A press on selected text would drag that text. The wait is longer than the time between the clicks of a double click.
        await page.evaluate(() => getSelection()!.removeAllRanges())
        await page.waitForTimeout(600)
      }
      await page.mouse.move(line.x + 4, line.y + 8)
      await page.mouse.down()
      await page.mouse.move(line.x + 120, line.y + 8, { steps: 5 })
      await page.mouse.up()
      expect(await page.evaluate(() => getSelection()!.toString().length)).toBeGreaterThan(0)
      await expect(message).toBeVisible()
      await page.evaluate(() => document.dispatchEvent(new ClipboardEvent("copy", { bubbles: true })))
      await expect(message).toHaveCount(0)
    })

    test("is in the window when the block is higher than the window", async ({ page }) => {
      await setClipboard(page, false)
      await page.setViewportSize({ width: 320, height: 200 })
      await page.goto(`${locale}/docs/get-started/`)
      const block = page.locator(".docs-code").nth(1)
      await align(block, "top")
      await block.getByRole("button").tap()
      await expect(block.getByRole("alert")).toBeVisible()
      expect((await messageState(block)).inside).toBe(true)
    })
  })

  test(`${locale}: the Code tab of a preview has the same copy button`, { tag: "@webkit" }, async ({ page }) => {
    await setClipboard(page, true)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`${locale}/docs/components/button/`)
    await page.getByRole("tab", { name: locale === "ja" ? "コード" : "Code" }).click()
    const block = page.locator(".component-preview-code")
    const button = block.getByRole("button", { name: copyLabel })
    const before = await layout(block)
    await button.click()
    await expect(block.getByRole("status")).toHaveText(locale === "ja" ? "コピーしました" : "Copied")
    await expect(button.locator("svg")).toBeVisible()
    expect(await layout(block)).toEqual(before)
    await expect(button.locator("svg")).toHaveCount(0)
    await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("denied")) })
    await align(block, "bottom")
    await button.click()
    const message = block.getByRole("alert")
    await expect(message).toBeVisible()
    expect(await messageState(block)).toEqual({ inside: true, covers: false })
    // The rules for the paragraphs of the page do not change the message.
    expect(await message.evaluate((element) => {
      const text = element.appendChild(document.createElement("span"))
      text.style.color = "var(--popover-foreground)"
      const colors = [getComputedStyle(element).color, getComputedStyle(text).color]
      text.remove()
      return colors[0] === colors[1]
    })).toBe(true)
    // The frame of the preview does not cut the message.
    expect(await message.evaluate((element) => { const box = element.getBoundingClientRect(); return [box.top + 2, box.bottom - 2].every((y) => element.contains(document.elementFromPoint(box.left + box.width / 2, y))) })).toBe(true)
    expect(await layout(block)).toEqual(before)
  })
}
