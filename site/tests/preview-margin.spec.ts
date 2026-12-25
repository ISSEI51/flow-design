import { expect, test, type Page } from "@playwright/test"
import { chooseOption } from "./choose-option"

// The previews of components, patterns and Glass have the page margin of Page Layout (16px, and 24px from a width of 768px) inside
// the frame. A preview that shows a whole application screen reaches the frame.
async function openPreview(page: Page, path: string) {
  await page.goto(path)
  await page.locator(".managed-preview").scrollIntoViewIfNeeded()
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  return page.frameLocator(".managed-preview iframe").locator("#preview-root")
}
/** The distances from the frame to the first visible text (start and top) and to the sections of the page (end). */
const margins = (root: Awaited<ReturnType<typeof openPreview>>) => root.evaluate((element) => {
  const text = [...element.querySelectorAll("h1, h2, p")].find((item) => item.getBoundingClientRect().width > 1)!.getBoundingClientRect()
  const ends = [...element.querySelectorAll("section")].filter((section) => !section.parentElement!.closest("section")).map((section) => section.getBoundingClientRect().right)
  const { clientWidth } = document.documentElement
  return { frame: innerWidth, start: text.left, top: text.top + scrollY, end: clientWidth - Math.max(...ends) }
})
const expectMargin = async (root: Awaited<ReturnType<typeof openPreview>>, frame: number, margin: number) => {
  await expect.poll(async () => (await margins(root)).frame).toBe(frame)
  const measured = await margins(root)
  expect({ start: measured.start, end: measured.end }).toEqual({ start: margin, end: margin })
  expect(measured.top).toBeGreaterThanOrEqual(margin)
  expect(measured.top).toBeLessThan(margin + 8)
}

for (const locale of ["ja", "en"]) test(`the previews of components, patterns and Glass have a margin inside the selected width (${locale})`, { tag: "@webkit" }, async ({ page }) => {
  for (const path of ["docs/components/table/", "docs/patterns/list-and-detail/"]) {
    await page.setViewportSize({ width: 1280, height: 900 })
    const root = await openPreview(page, `${locale}/${path}`)
    await expectMargin(root, 960, 24)
    const label = locale === "ja" ? "表示幅" : "Preview width"
    const names = locale === "ja" ? ["タブレット · 768px", "モバイル · 390px"] : ["Tablet · 768px", "Mobile · 390px"]
    for (const [name, width, margin] of [[names[0], 768, 24], [names[1], 390, 16]] as const) {
      await chooseOption(page.getByRole("combobox", { name: label }), name)
      await expectMargin(root, width, margin)
    }
  }
  await openPreview(page, `${locale}/docs/glass/`)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const frame = await page.locator(".managed-preview iframe").evaluate((element) => element.clientWidth)
    await expectMargin(page.frameLocator(".managed-preview iframe").locator("#preview-root"), frame, frame >= 768 ? 24 : 16)
  }
})

test("a preview of a whole application screen reaches the frame, also the examples inside a page", { tag: "@webkit" }, async ({ page }) => {
  const reaches = (element: Element) => {
    // The frame is empty until its script has drawn the screen.
    const screen = element.firstElementChild?.firstElementChild
    if (!screen) return false
    const { left, top, right, bottom } = screen.getBoundingClientRect()
    return left === 0 && top === 0 && right === document.documentElement.clientWidth && bottom >= innerHeight
  }
  for (const path of ["en/gallery/data-list/", "en/gallery/reference-application/", "en/gallery/sign-in/", "en/docs/pages/data-list/"]) {
    const root = await openPreview(page, path)
    await expect.poll(() => root.evaluate(reaches), { message: path }).toBe(true)
  }
  const shell = await openPreview(page, "en/docs/patterns/app-shell/")
  const example = shell.locator("iframe").first()
  await example.scrollIntoViewIfNeeded()
  await expect.poll(() => example.contentFrame().locator("#preview-root").evaluate(reaches)).toBe(true)
})

test("the preview of Glass does not repeat the name and the category of the page", async ({ page }) => {
  const root = await openPreview(page, "en/docs/glass/")
  await expect(root.getByRole("heading", { level: 1, name: "Glass", exact: true })).toHaveCount(1)
  expect(await root.getByRole("heading", { level: 1 }).evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(1)
  await expect(root.getByText("Foundation", { exact: true })).toHaveCount(0)
})
