import { expect, test } from "@playwright/test"

test("managed frames render Registry and keep tokens, focus, reset, and state separate", async ({ page }) => {
  await page.goto("en/")
  await page.evaluate(async () => {
    const protocol = await import("/flow-design/preview-contract.js")
    const frames = ["button", "badge"].map((id) => {
      const frame = document.createElement("iframe")
      frame.title = `${id} test preview`
      frame.setAttribute("sandbox", "allow-scripts")
      document.body.append(frame)
      return { id, frame, ready: false, responses: [] as string[], connection: null as ReturnType<typeof protocol.connectPreview> | null }
    })
    for (const item of frames) item.connection = protocol.connectPreview(item.frame, item.id, () => { item.ready = true }, (response) => item.responses.push(response.type))
    ;(window as typeof window & { __frames: typeof frames }).__frames = frames
  })
  const frame = page.frameLocator('iframe[title="button test preview"]')
  const other = page.frameLocator('iframe[title="badge test preview"]')
  await expect.poll(() => page.evaluate(() => (window as any).__frames.every((item: { ready: boolean }) => item.ready))).toBe(true)
  await expect(frame.locator('[data-slot="button"]')).not.toHaveCount(0)
  await expect(other.locator('[data-slot="badge"]')).not.toHaveCount(0)

  const parentColor = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim())
  await page.evaluate(() => {
    const [first] = (window as any).__frames
    first.connection.request("configure", { locale: "en", theme: "dark", width: 390, tokens: { "--primary": "#123456", "--fd-radius-lg": "1.25rem", "--fd-font-sans": 'ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"' } })
  })
  await expect.poll(() => page.evaluate(() => (window as any).__frames[0].responses.length)).toBe(1)
  await expect(frame.locator("html")).toHaveClass(/dark/)
  expect(await frame.locator("html").evaluate((element) => element.style.getPropertyValue("--primary"))).toBe("#123456")
  expect(await frame.locator("html").evaluate((element) => element.style.getPropertyValue("--fd-font-sans"))).toContain("Apple Color Emoji")
  expect(await other.locator("html").evaluate((element) => element.style.getPropertyValue("--primary"))).toBe("")
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim())).toBe(parentColor)
  await frame.locator('[data-slot="button"]').first().focus()
  expect(await frame.locator('[data-slot="button"]').first().evaluate((element) => element === document.activeElement)).toBe(true)
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("IFRAME")

  expect(await page.evaluate(() => {
    const [first] = (window as any).__frames
    try { first.connection.request("configure", { locale: "en", theme: "light", tokens: { "--background": "url(https://example.com/x)" } }); return false } catch { return true }
  })).toBe(true)
  await page.evaluate(() => (window as any).__frames[0].connection.request("reset", { locale: "ja", theme: "light" }))
  await expect.poll(() => page.evaluate(() => (window as any).__frames[0].responses.length)).toBe(2)
  expect(await frame.locator("html").evaluate((element) => element.style.getPropertyValue("--primary"))).toBe("")
  await expect(frame.locator("html")).not.toHaveClass(/dark/)
  await page.evaluate(() => {
    const [first] = (window as any).__frames
    first.connection.disconnect()
    first.frame.remove()
  })
  await expect(other.locator('[data-slot="badge"]')).not.toHaveCount(0)
})
