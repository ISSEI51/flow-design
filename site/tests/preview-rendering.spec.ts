import { expect, test } from "@playwright/test"
import { mkdir, readFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { createCustomerFromList, editCustomerFromDetail } from "./preview-form-routes"

test("public Avatar and Billing previews use fallback without requesting local demo photos", async ({ page }) => {
  const photoRequests: string[] = []
  page.on("request", (request) => {
    if (/\/avatars\/(?:landscape|portrait)\.png(?:\?|$)/.test(request.url())) photoRequests.push(request.url())
  })
  await page.goto("en/")
  await page.evaluate(async () => {
    const protocol = await import("/flow-design/preview-contract.js")
    ;(window as any).__photoFrames = ["avatar", "billing"].map((id) => {
      const frame = document.createElement("iframe")
      frame.title = `${id} public preview`
      frame.setAttribute("sandbox", "allow-scripts")
      document.body.append(frame)
      const item = { id, frame, applied: false, connection: null as ReturnType<typeof protocol.connectPreview> | null }
      item.connection = protocol.connectPreview(frame, id, () => item.connection?.request("configure", { locale: "ja", theme: "light" }), (response) => { item.applied = response.type === "applied" })
      return item
    })
  })
  await expect.poll(() => page.evaluate(() => (window as any).__photoFrames.every((item: { applied: boolean }) => item.applied))).toBe(true)
  await expect(page.frameLocator('iframe[title="avatar public preview"]').getByTestId("avatar-portrait").locator('[data-slot="avatar-fallback"]')).toBeVisible()
  await expect(page.frameLocator('iframe[title="billing public preview"]').locator('[data-slot="avatar-fallback"]').first()).toBeVisible()
  expect(photoRequests).toEqual([])
  await page.evaluate(() => (window as any).__photoFrames.forEach((item: { frame: HTMLIFrameElement; connection: { disconnect: () => void } }) => { item.connection.disconnect(); item.frame.remove() }))
})

test("hidden Reference Pages do not have public frame bundles", async ({ request }) => {
  const dist = fileURLToPath(new URL("../dist/preview-pages/pages-foundation-harness.js", import.meta.url))
  expect(existsSync(dist)).toBe(false)
  const frameHtml = fileURLToPath(new URL("../dist/preview-frame/index.html", import.meta.url))
  expect(await readFile(frameHtml, "utf8")).not.toContain('"pages-foundation-harness"')
  const legacy = fileURLToPath(new URL("../dist/preview-frame-app.js", import.meta.url))
  const legacyCode = await readFile(legacy, "utf8")
  for (const id of ["pages-foundation-harness", "pages-foundation-shell", "pages-administration-checks", "structure-checks", "forms-checks", "patterns-integration"]) expect(legacyCode).not.toContain(id)
  const fallback = await request.get("preview-pages/pages-foundation-harness.js")
  expect(fallback.headers()["content-type"]).not.toMatch(/javascript/)
})

test("the compatibility bundle rejects IDs outside the public catalog", async ({ page, request }) => {
  await page.goto("en/")
  await page.evaluate(async () => {
    const protocol = await import("/flow-design/preview-contract.js")
    ;(window as any).__unknownPreviews = ["constructor", "not-a-preview"].map((id) => {
      const frame = document.createElement("iframe")
      frame.title = `${id} unknown preview`
      frame.setAttribute("sandbox", "allow-scripts")
      document.body.append(frame)
      const state = { frame, ready: false, connection: protocol.connectPreview(frame, id, () => { state.ready = true }, () => {}) }
      return state
    })
  })
  for (const id of ["constructor", "not-a-preview"]) {
    await expect(page.frameLocator(`iframe[title="${id} unknown preview"]`).locator("#preview-status")).toHaveText("Preview unavailable")
  }
  expect(await page.evaluate(() => (window as any).__unknownPreviews.map((item: { ready: boolean }) => item.ready))).toEqual([false, false])
  const unknownPage = await request.get("preview-pages/constructor.js")
  expect(unknownPage.headers()["content-type"] ?? "").not.toMatch(/javascript/)
  await page.evaluate(() => (window as any).__unknownPreviews.forEach((item: { frame: HTMLIFrameElement; connection: { disconnect: () => void } }) => { item.connection.disconnect(); item.frame.remove() }))
})

test("Data Management routes can submit forms reached from list and detail", async ({ page }) => {
  await page.goto("en/")
  for (const id of ["pages-data-list", "pages-record-detail"]) {
    await page.evaluate(async (itemId) => {
      const protocol = await import("/flow-design/preview-contract.js")
      const frame = document.createElement("iframe")
      frame.title = `${itemId} route preview`
      frame.setAttribute("sandbox", "allow-scripts allow-forms")
      frame.style.width = "1280px"
      frame.style.height = "900px"
      document.body.append(frame)
      ;(window as any).__routeConnection = protocol.connectPreview(frame, itemId, () => {}, () => {})
    }, id)
    const frame = page.frameLocator(`iframe[title="${id} route preview"]`)
    if (id === "pages-data-list") await createCustomerFromList(frame)
    else await editCustomerFromDetail(frame)
    await page.evaluate(() => { (window as any).__routeConnection.disconnect(); document.querySelector("iframe[title$='route preview']")?.remove() })
  }
})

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
  await expect(page.locator('iframe[title="badge test preview"]')).toHaveAttribute("sandbox", "allow-scripts")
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
  expect(await frame.locator("html").evaluate((element) => getComputedStyle(element).getPropertyValue("--background").trim())).toBe("#151515")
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
  await page.evaluate(() => (window as any).__frames[0].connection.request("reset", { locale: "ja", theme: "light", tokens: { "--primary": "#ff0000" } }))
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

test("a delayed older request cannot overwrite the latest frame configuration", async ({ page }) => {
  await page.clock.install()
  await page.goto("en/")
  await page.evaluate(async () => {
    const protocol = await import("/flow-design/preview-contract.js")
    const frame = document.createElement("iframe")
    frame.title = "Request order preview"
    frame.setAttribute("sandbox", "allow-scripts")
    document.body.append(frame)
    const harness = { ready: false, responses: [] as string[], connection: null as ReturnType<typeof protocol.connectPreview> | null }
    harness.connection = protocol.connectPreview(frame, "button", () => { harness.ready = true }, (response) => harness.responses.push(response.requestId))
    ;(window as typeof window & { __order: typeof harness }).__order = harness
  })
  await expect.poll(() => page.evaluate(() => (window as any).__order.ready)).toBe(true)
  await page.evaluate(() => {
    const harness = (window as any).__order
    harness.connection.request("configure", { locale: "ja", theme: "dark", state: "delayed", tokens: { "--primary": "#ff0000" } })
    harness.latest = harness.connection.request("configure", { locale: "en", theme: "light", state: "fast", tokens: { "--primary": "#0000ff" } })
  })
  const frame = page.frameLocator('iframe[title="Request order preview"]')
  await expect.poll(() => page.evaluate(() => (window as any).__order.responses.length)).toBe(1)
  await page.clock.runFor(250)
  expect(await page.evaluate(() => (window as any).__order.responses)).toEqual([await page.evaluate(() => (window as any).__order.latest)])
  await expect(frame.locator("html")).not.toHaveClass(/dark/)
  expect(await frame.locator("html").evaluate((element) => element.style.getPropertyValue("--primary"))).toBe("#0000ff")
  await expect(frame.locator("#preview-status")).toHaveText("en / light / fast")
})

test("Reference Application login navigates without reconnecting the managed frame", async ({ page }) => {
  const scripts: string[] = []
  page.on("request", (request) => { if (request.url().endsWith(".js")) scripts.push(request.url()) })
  await page.goto("en/")
  await page.evaluate(async () => {
    const protocol = await import("/flow-design/preview-contract.js")
    const frame = document.createElement("iframe")
    frame.title = "Reference Application test preview"
    frame.setAttribute("sandbox", "allow-scripts allow-forms")
    frame.style.width = "1280px"
    frame.style.height = "900px"
    document.body.append(frame)
    const harness = { frame, readyCount: 0, connection: null as ReturnType<typeof protocol.connectPreview> | null }
    harness.connection = protocol.connectPreview(frame, "reference-app", () => { harness.readyCount++ }, () => {})
    ;(window as typeof window & { __flowBusiness: typeof harness }).__flowBusiness = harness
  })
  const frame = page.frameLocator('iframe[title="Reference Application test preview"]')
  await expect(page.locator('iframe[title="Reference Application test preview"]')).toHaveAttribute("sandbox", "allow-scripts allow-forms")
  await expect.poll(() => page.evaluate(() => (window as any).__flowBusiness.readyCount)).toBe(1)
  expect(scripts.some((url) => url.endsWith("/preview-pages/reference-app.js"))).toBe(true)
  expect(scripts.some((url) => url.endsWith("/preview-frame-app.js"))).toBe(false)
  await frame.getByTestId("sign-in-email").fill("hanako.sato@example.com")
  await frame.getByTestId("sign-in-password").fill("flow-demo-2026")
  await frame.getByTestId("sign-in-submit").click()
  await expect(frame.getByTestId("app-shell")).toBeVisible()
  expect(await page.evaluate(() => (window as any).__flowBusiness.readyCount)).toBe(1)
  await expect(frame.locator('[data-slot="app-shell-main"]')).toBeFocused()
  const screenshots = fileURLToPath(new URL("../screenshots/", import.meta.url))
  await mkdir(screenshots, { recursive: true })
  await frame.locator("body").screenshot({ path: `${screenshots}/preview-reference-application-desktop.png` })
  await page.evaluate(() => {
    const harness = (window as any).__flowBusiness
    harness.frame.style.width = "390px"
    harness.connection.request("configure", { locale: "ja", theme: "dark", width: 390 })
  })
  await expect(frame.locator("html")).toHaveClass(/dark/)
  await expect(frame.locator('[data-slot="app-shell-main"]')).toBeFocused()
  await frame.locator("body").screenshot({ path: `${screenshots}/preview-reference-application-mobile-dark.png` })
  const parentUrl = page.url()
  const frameUrl = page.frames().find((item) => item !== page.mainFrame())!.url()
  const externalRequests: string[] = []
  page.on("request", (request) => { if (request.url().startsWith("https://example.invalid/")) externalRequests.push(request.url()) })
  await frame.locator("html").evaluate(() => {
    const form = document.createElement("form")
    form.action = "https://example.invalid/preview-form"
    form.method = "post"
    document.body.append(form)
    const event = new Event("submit", { bubbles: true, cancelable: true })
    form.dispatchEvent(event)
    if (!event.defaultPrevented) throw new Error("Native submit was not prevented")
    ;(window as any).__formViolations = []
    document.addEventListener("securitypolicyviolation", (violation) => (window as any).__formViolations.push(violation.violatedDirective))
    HTMLFormElement.prototype.submit.call(form)
  })
  await expect.poll(() => frame.locator("html").evaluate(() => (window as any).__formViolations)).toContain("form-action")
  expect(externalRequests).toEqual([])
  expect(page.url()).toBe(parentUrl)
  expect(page.frames().find((item) => item !== page.mainFrame())!.url()).toBe(frameUrl)
})
test("static embed shows an accessible error for an unregistered route", async ({ page }) => {
  await page.goto("preview-embed/?id=unknown&locale=en&theme=light")
  await expect(page.getByRole("alert")).toHaveText("Preview unavailable")
  await expect(page.locator("#preview-root")).toBeEmpty()
})
