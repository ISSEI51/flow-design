import { expect, test } from "@playwright/test"

test("opaque iframe accepts current request and ignores stale or unrelated messages", async ({ page }) => {
  await page.goto("en/")
  await page.evaluate(async () => {
    const protocol = await import("/flow-design/preview-contract.js")
    const frame = document.createElement("iframe")
    frame.setAttribute("sandbox", "allow-scripts")
    frame.setAttribute("loading", "eager")
    frame.title = "Managed preview"
    const harness = { frame, controller: null as ReturnType<typeof protocol.connectPreview> | null, readyCount: 0, responses: [] as Array<{ requestId: string }>, slow: "", fast: "" }
    ;(window as typeof window & { __preview: typeof harness }).__preview = harness
    harness.controller = protocol.connectPreview(frame, "button", () => { harness.readyCount++ }, (response) => { harness.responses.push(response) })
    document.body.append(frame)
  })
  const state = () => page.evaluate(() => {
    const harness = (window as typeof window & { __preview: { readyCount: number; responses: Array<{ requestId: string }>; controller: { generation: () => string; isReady: () => boolean } } }).__preview
    return { readyCount: harness.readyCount, responses: harness.responses.map((response) => response.requestId), generation: harness.controller.generation(), ready: harness.controller.isReady() }
  })
  await expect.poll(async () => (await state()).readyCount).toBe(1)
  await expect(page.frameLocator('iframe[title="Managed preview"]').locator("#preview-status")).toHaveText("Ready")
  await page.evaluate(() => {
    const harness = (window as any).__preview
    harness.slow = harness.controller.request("configure", { locale: "ja", theme: "light", state: "delayed" })
    harness.fast = harness.controller.request("configure", { locale: "en", theme: "dark", state: "fast" })
  })
  await expect.poll(async () => (await state()).responses.length).toBe(1)
  await page.waitForTimeout(250)
  const accepted = await page.evaluate(() => { const harness = (window as any).__preview; return { responses: harness.responses.map((value: { requestId: string }) => value.requestId), fast: harness.fast, slow: harness.slow } })
  expect(accepted.responses).toEqual([accepted.fast])
  expect(accepted.responses).not.toContain(accepted.slow)

  await page.evaluate(() => {
    const harness = (window as any).__preview
    const valid = { channel: "flow-design-preview", version: 1, type: "applied", id: "button", generation: harness.controller.generation(), requestId: harness.fast }
    window.dispatchEvent(new MessageEvent("message", { origin: "null", source: window, data: valid }))
    window.dispatchEvent(new MessageEvent("message", { origin: "https://attacker.example", source: harness.frame.contentWindow, data: valid }))
    window.dispatchEvent(new MessageEvent("message", { origin: "null", source: harness.frame.contentWindow, data: { ...valid, requestId: 123 } }))
  })
  expect((await state()).responses).toEqual([accepted.fast])

  const previousGeneration = (await state()).generation
  await page.evaluate(() => { const harness = (window as any).__preview; harness.frame.src = harness.frame.src })
  await expect.poll(async () => (await state()).generation).not.toBe(previousGeneration)
  await expect.poll(async () => (await state()).ready).toBe(true)
  await page.evaluate((generation) => {
    const harness = (window as any).__preview
    window.dispatchEvent(new MessageEvent("message", { origin: "null", source: harness.frame.contentWindow, data: { channel: "flow-design-preview", version: 1, type: "applied", id: "button", generation, requestId: harness.fast } }))
    harness.controller.request("configure", { locale: "ja", theme: "dark", state: "reconnected" })
  }, previousGeneration)
  await expect.poll(async () => (await state()).responses.length).toBe(2)
  await expect(page.frameLocator('iframe[title="Managed preview"]').locator("#preview-status")).toHaveText("ja / dark / reconnected")
  await page.evaluate(() => {
    const harness = (window as any).__preview
    harness.frame.contentWindow.postMessage({ channel: "flow-design-preview", version: 1, type: "configure", id: "button", generation: harness.controller.generation(), requestId: "invalid-width", locale: "ja", theme: "dark", state: "invalid", width: 99999 }, "*")
    const rogue = document.createElement("iframe")
    rogue.title = "Unrelated window"
    document.body.append(rogue)
  })
  const rogueFrame = page.frames().find((frame) => frame !== page.mainFrame() && frame.url() === "about:blank")
  expect(rogueFrame).toBeDefined()
  await rogueFrame!.evaluate((generation) => {
    window.parent.frames[0].postMessage({ channel: "flow-design-preview", version: 1, type: "configure", id: "button", generation, requestId: "rogue-window", locale: "ja", theme: "dark", state: "rogue" }, "*")
  }, (await state()).generation)
  await page.waitForTimeout(50)
  expect((await state()).responses.length).toBe(2)
  await expect(page.frameLocator('iframe[title="Managed preview"]').locator("#preview-status")).toHaveText("ja / dark / reconnected")
  await page.evaluate(() => { const harness = (window as any).__preview; harness.controller.disconnect(); harness.frame.remove() })
  expect(await page.evaluate(() => { try { (window as any).__preview.controller.request("reset", { locale: "en", theme: "light" }); return false } catch { return true } })).toBe(true)
  expect(await page.evaluate(async () => {
    const protocol = await import("/flow-design/preview-contract.js")
    const frame = document.createElement("iframe")
    frame.setAttribute("sandbox", "allow-scripts allow-forms")
    document.body.append(frame)
    try { protocol.connectPreview(frame, "badge", () => {}, () => {}); return false } catch { frame.remove(); return true }
  })).toBe(true)
})
