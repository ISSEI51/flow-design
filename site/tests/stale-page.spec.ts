import { expect, test, type Page } from "@playwright/test"
import { chooseOption } from "./choose-option"
import { readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

// The page asks for a file that it cannot get: a deployment has removed the files of the previous version, or the network is lost.
const views = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
  { name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
]
const script = /\/flow-design\/assets\/[^/]+\.js$/
const names = readdirSync(fileURLToPath(new URL("../dist/assets", import.meta.url)))
const renamed = (text: string, prefix = "new-") => names.reduce((result, name) => result.replaceAll(name, `${prefix}${name}`), text)

/** A site with two versions that differ in the names of their files. deploy() replaces the first by the second. */
async function twoVersions(page: Page, { cachedHtml = false } = {}) {
  let deployed = cachedHtml
  let cached = cachedHtml
  await page.route(/\/flow-design\/(?:(?:ja|en)\/|assets\/)/, async (route) => {
    const url = new URL(route.request().url())
    if (!deployed) return route.continue()
    if (url.pathname.includes("/assets/")) {
      if (!url.pathname.includes("/new-")) return route.fulfill({ status: 404 })
      const response = await route.fetch({ url: url.href.replace("/new-", "/") })
      return route.fulfill({ response, body: renamed(await response.text()) })
    }
    // The browser cache answers the first request.
    if (cached) { cached = false; return route.continue() }
    const response = await route.fetch()
    return route.fulfill({ response, body: renamed(await response.text()) })
  })
  return () => { deployed = true }
}
const isNewVersion = (page: Page) => page.evaluate(() => document.querySelector<HTMLScriptElement>("script[src]")!.src.includes("/new-"))

/** Counts how often the page itself is loaded. */
function countLoads(page: Page) {
  const loads: string[] = []
  page.on("request", (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads.push(request.url()) })
  return loads
}
const ready = (page: Page) => page.waitForFunction(() => {
  const button = document.querySelector(".search-trigger")
  return button !== null && Object.keys(button).some((key) => key.startsWith("__reactProps")) && !window.flowEarlyActions
})
const searchField = (page: Page) => page.getByRole("combobox", { name: "Search documentation" })
const previewField = (page: Page) => page.frameLocator(".managed-preview iframe").getByRole("textbox").or(page.frameLocator(".managed-preview iframe").getByRole("searchbox")).first()
const message = (page: Page) => page.locator(".search-failure")
/** The position of every element that is shown, without what lies over the page: the message and the menu. */
const layout = (page: Page) => page.evaluate(() => JSON.stringify([...document.querySelectorAll("#root *:not(.search-failure-place, .search-failure-place *, .gallery-stage *, #mobile-nav, #mobile-nav *)")].filter((element) => element.checkVisibility()).map((element) => {
  const { x, y, width, height } = element.getBoundingClientRect()
  return [Math.round(x), Math.round(y + scrollY), Math.round(width), Math.round(height)]
})))
const blockStorage = (page: Page) => page.addInitScript(() => {
  for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(window, name, { get() { throw new DOMException("blocked", "SecurityError") } })
})

for (const view of views) test.describe(`${view.name}: missing files`, { tag: "@webkit" }, () => {
  test.use({ viewport: view.viewport, isMobile: view.isMobile, hasTouch: view.hasTouch })
  // A page that has just reloaded still loads files when the test ends, and their handlers would fail in the next test.
  test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }))

  test("Search after a deployment reloads the page once and opens", async ({ page }) => {
    const deploy = await twoVersions(page)
    const loads = countLoads(page)
    await page.goto("en/docs/components/button/#docs-api")
    await ready(page)
    // The scroll to the fragment is animated.
    await page.waitForTimeout(1000)
    await page.evaluate(() => window.scrollTo({ top: 1500, behavior: "instant" }))
    await page.waitForTimeout(300)
    const position = await page.evaluate(() => scrollY)
    expect(Math.abs(position - 1500)).toBeLessThan(50)
    deploy()
    await page.keyboard.press("ControlOrMeta+k")
    await expect(searchField(page)).toBeFocused()
    expect(await isNewVersion(page)).toBe(true)
    await page.keyboard.type("dialog")
    await expect(page.getByRole("option").first()).toContainText("Dialog")
    await page.keyboard.press("Escape")
    await expect(searchField(page)).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => [scrollY, location.hash])).toEqual([position, "#docs-api"])
    expect(loads).toHaveLength(2)

    // The search does not open again when the reader reloads the page.
    await page.reload()
    await ready(page)
    await page.waitForTimeout(500)
    await expect(searchField(page)).toHaveCount(0)
  })

  test("with storage blocked the page is not reloaded by itself, and Reload opens the search", async ({ page }) => {
    await blockStorage(page)
    const deploy = await twoVersions(page)
    const loads = countLoads(page)
    await page.goto("en/docs/components/button/")
    await ready(page)
    deploy()
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await expect(message(page)).toContainText("Reload the page to search.")
    expect(loads).toHaveLength(1)
    await page.getByRole("button", { name: "Reload", exact: true }).click()
    await expect(searchField(page)).toBeFocused()
    expect(loads).toHaveLength(2)
  })

  test("a page with a choice of the reader is not reloaded, and offers it", async ({ page }) => {
    const deploy = await twoVersions(page)
    const loads = countLoads(page)
    await page.goto("en/gallery/data-list/")
    await ready(page)
    await chooseOption(page.getByRole("combobox", { name: "Color" }), "Violet")
    await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
    deploy()
    const before = await layout(page)
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await expect(message(page)).toHaveText("Reload the page to search. What you entered here may be lost.Reload")
    await expect(page.getByRole("combobox", { name: "Color" })).toHaveText("Violet")
    expect(await layout(page)).toBe(before)
    expect(loads).toHaveLength(1)
    await page.getByRole("button", { name: "Reload", exact: true }).click()
    await expect(searchField(page)).toBeFocused()
    expect(loads).toHaveLength(2)
  })

  const uses: Array<[string, (page: Page) => Promise<unknown>, (page: Page) => Promise<unknown>]> = [
    ["text in a preview", (page) => previewField(page).click().then(() => previewField(page).pressSequentially("Aoba")), (page) => expect(previewField(page)).toHaveValue("Aoba")],
    ["the theme", (page) => page.getByRole("button", { name: "Dark mode" }).click(), (page) => expect(page.locator("html")).toHaveClass(/dark/)],
    ["selected text", (page) => page.evaluate(() => getSelection()!.selectAllChildren(document.querySelector("h1")!)), (page) => expect.poll(() => page.evaluate(() => getSelection()!.toString())).toBe("Data List")],
    ["the keyboard focus", (page) => page.locator(".footer").evaluate((footer) => { footer.tabIndex = -1; footer.focus({ preventScroll: true }) }), (page) => expect(page.locator(".footer")).toBeFocused()],
  ]
  for (const [name, use, isKept] of uses) test(`${name} stops the automatic reload`, async ({ page }) => {
    const deploy = await twoVersions(page)
    const loads = countLoads(page)
    await page.goto("en/gallery/data-list/")
    await ready(page)
    await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
    await use(page)
    deploy()
    // The shortcut keeps the focus and the selection. A key press in the preview does not reach the page.
    if (name === "text in a preview" || name === "the theme") await page.getByRole("button", { name: "Search", exact: true }).click()
    else await page.keyboard.press("ControlOrMeta+k")
    await expect(message(page)).toContainText("Reload the page to search.")
    await isKept(page)
    expect(loads).toHaveLength(1)
    await page.locator("h1").click()
    await expect(message(page)).toHaveCount(0)
  })

  test("the message is near the Search button for the keyboard, and replaces the open menu", async ({ page }) => {
    const deploy = await twoVersions(page)
    await page.goto("en/theme-builder/")
    await ready(page)
    if (view.isMobile) await page.locator(".mobile-menu-button").click()
    else await page.getByRole("combobox", { name: "Font" }).selectOption("serif")
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }))
    deploy()
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await expect(message(page)).toBeVisible()
    if (view.isMobile) {
      await expect(page.locator("#mobile-nav")).toBeHidden()
      const header = (await page.locator(".header-inner").boundingBox())!
      expect((await message(page).boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height)
    }
    // After the button in the order of the page come only the rest of the header and then the message.
    expect(await message(page).evaluate((element) => element.closest("#root > *")!.previousElementSibling!.className)).toBe("site-header")
  })

  if (view.isMobile) test("the message is in the window when the menu was open further down the page", async ({ page }) => {
    const deploy = await twoVersions(page)
    await page.goto("en/docs/components/button/")
    await ready(page)
    await page.locator(".mobile-menu-button").click()
    await page.evaluate(() => window.scrollTo({ top: 1500, behavior: "instant" }))
    deploy()
    const before = await layout(page)
    await page.keyboard.press("ControlOrMeta+k")
    await expect(message(page)).toBeInViewport({ ratio: 1 })
    expect(await layout(page)).toBe(before)
    expect(await page.evaluate(() => scrollY)).toBe(1500)
  })

  test("the full screen view of the Gallery shows the message and the search", async ({ page, context }) => {
    const deploy = await twoVersions(page)
    await page.goto("en/gallery/data-list/?fullscreen=1")
    await ready(page)
    await chooseOption(page.getByRole("combobox", { name: "Color" }), "Violet")
    const isOnTop = (locator: ReturnType<typeof message>) => locator.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      return element.contains(document.elementFromPoint(x + width / 2, y + height / 2))
    })
    await context.setOffline(true)
    await page.keyboard.press("ControlOrMeta+k")
    await expect(message(page)).toHaveText("Search could not load. Check your connection.")
    expect(await isOnTop(message(page))).toBe(true)
    // The first Escape closes only the message.
    await page.keyboard.press("Escape")
    await expect(message(page)).toHaveCount(0)
    await expect(page.locator(".gallery-fullscreen")).toHaveCount(1)
    await context.setOffline(false)
    deploy()
    await page.keyboard.press("ControlOrMeta+k")
    await expect(message(page)).toContainText("Reload the page to search.")
    expect(await isOnTop(message(page))).toBe(true)
    await message(page).getByRole("button", { name: "Reload" }).click()
    await expect(searchField(page)).toBeFocused()
    expect(await isOnTop(searchField(page))).toBe(true)
  })

  for (const answer of ["never comes", "takes 20 seconds"]) test(`a reload whose answer ${answer}`, async ({ page }) => {
    test.setTimeout(60_000)
    const deploy = await twoVersions(page)
    await page.goto("en/docs/components/button/#docs-api")
    await ready(page)
    deploy()
    // The browser stays on the page after 204, as when the reader stops the reload.
    await page.route(/\/en\/docs\/components\/button\/$/, async (route) => {
      if (!route.request().isNavigationRequest()) return route.fallback()
      if (answer === "never comes") return route.fulfill({ status: 204 })
      await new Promise((done) => setTimeout(done, 20_000))
      return route.fallback()
    })
    await page.getByRole("button", { name: "Search", exact: true }).click()
    if (answer === "never comes") {
      await expect(message(page)).toContainText("Reload the page to search.", { timeout: 20_000 })
      await page.unrouteAll({ behavior: "ignoreErrors" })
      await message(page).getByRole("button", { name: "Reload" }).click()
    } else await expect.poll(() => isNewVersion(page).catch(() => false), { timeout: 30_000 }).toBe(true)
    await expect(searchField(page)).toBeFocused()
    await expect.poll(() => page.evaluate(() => location.hash)).toBe("#docs-api")
  })

  for (const action of ["Search", "a colour"]) test(`a cached old page while the reader uses it: ${action}`, async ({ page }) => {
    await twoVersions(page, { cachedHtml: true })
    const loads = countLoads(page)
    // The CSS is still in the cache. The missing scripts answer late, so the reader uses the page before.
    await page.route(/\/assets\/(?!new-)[^/]+\.css$/, (route) => route.continue())
    let answer = () => {}
    const held = new Promise<void>((done) => { answer = done })
    await page.route(/\/assets\/(?!new-)[^/]+\.js$/, async (route) => { await held; await route.fulfill({ status: 404 }) })
    await page.goto("en/theme-builder/", { waitUntil: "commit" })
    if (action === "Search") await page.getByRole("button", { name: "Search", exact: true }).click()
    else await page.getByLabel("primary", { exact: true }).fill("#154ea0")
    answer()
    if (action === "Search") {
      await expect(searchField(page)).toBeFocused()
      expect(await isNewVersion(page)).toBe(true)
    } else {
      await expect(message(page)).toHaveText("Reload the page to use its controls. What you entered here may be lost.Reload")
      await expect(page.locator("#tb-primary")).toHaveValue("#154ea0")
      expect(loads).toHaveLength(1)
      await page.getByRole("button", { name: "Reload", exact: true }).click()
      await ready(page)
      expect(await isNewVersion(page)).toBe(true)
      await expect(searchField(page)).toHaveCount(0)
    }
    expect(loads).toHaveLength(2)
  })

  test("a cached old page without its CSS also loads the new version once", async ({ page }) => {
    await twoVersions(page, { cachedHtml: true })
    const loads = countLoads(page)
    await page.goto("en/gallery/", { waitUntil: "commit" })
    await expect.poll(() => isNewVersion(page).catch(() => false)).toBe(true)
    await ready(page)
    await page.waitForTimeout(500)
    await expect(page.locator(".header-inner")).toHaveCSS("display", "flex")
    expect(loads).toHaveLength(2)
  })

  // The CSS fails after the page has stopped waiting for it, and the server names other files in every answer.
  for (const oldHtml of [false, true]) test(`CSS that fails after more than 10 seconds reloads the page at most once, ${oldHtml ? "the address keeps the old HTML" : "HTML that always differs"}`, async ({ page }) => {
    test.setTimeout(90_000)
    const loads = countLoads(page)
    let version = 0
    await page.route(/\/en\/docs\/components\/button\/$/, async (route) => {
      const response = await route.fetch()
      const keep = oldHtml && route.request().isNavigationRequest()
      version++
      await route.fulfill({ response, body: keep ? await response.text() : renamed(await response.text(), `v${version}-`) })
    })
    await page.route(/\/assets\//, async (route) => {
      const url = route.request().url()
      if (url.endsWith(".css")) {
        await new Promise((done) => setTimeout(done, 11_500))
        return route.fulfill({ status: 404 }).catch(() => {})
      }
      const prefix = /\/assets\/(v\d+-)/.exec(url)?.[1] ?? ""
      const response = await route.fetch({ url: url.replace(`/${prefix}`, "/") })
      await route.fulfill({ response, body: renamed(await response.text(), prefix) })
    })
    await page.goto("en/docs/components/button/", { waitUntil: "commit" })
    await page.waitForTimeout(40_000)
    expect(loads.length).toBeLessThanOrEqual(2)
  })

  test("a preview that fails after a deployment: Reset does not reload the page, and Reload warns and does not open the search", async ({ page }) => {
    const deploy = await twoVersions(page)
    const loads = countLoads(page)
    let answer = () => {}
    const held = new Promise<void>((done) => { answer = done })
    await page.route("**/preview-frame/**", async (route) => { await held; await route.fulfill({ status: 404 }) })
    await page.goto("en/gallery/data-list/", { waitUntil: "commit" })
    await ready(page)
    await chooseOption(page.getByRole("combobox", { name: "Theme" }), "Dark")
    deploy()
    answer()
    const preview = page.locator(".managed-preview")
    await expect(preview).toHaveAttribute("data-status", "error")
    await page.waitForTimeout(500)
    await page.getByRole("button", { name: "Reset", exact: true }).first().click()
    await expect(preview).toHaveAttribute("data-status", "loading")
    await expect(preview).toHaveAttribute("data-status", "error")
    expect(loads).toHaveLength(1)
    await expect(page.getByRole("combobox", { name: "Theme" })).toHaveText("Dark")
    await expect(preview).toContainText("Reload the page to show the preview. What you entered here may be lost.")
    // The only instruction.
    await expect(page.locator(".gallery-status")).toHaveText("The screen could not load.")
    await page.unroute("**/preview-frame/**")
    await preview.getByRole("button", { name: "Reload", exact: true }).click()
    await expect.poll(() => isNewVersion(page).catch(() => false)).toBe(true)
    await expect(preview).toHaveAttribute("data-status", "ready")
    await expect(searchField(page)).toHaveCount(0)
    expect(loads).toHaveLength(2)
  })

  test("a lost network: the control says so, nothing moves or is lost, and a later press works", async ({ page, context }) => {
    const loads = countLoads(page)
    await page.goto("en/theme-builder/")
    await ready(page)
    await page.getByRole("combobox", { name: "Font" }).selectOption("serif")
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }))
    const before = await layout(page)
    await context.setOffline(true)
    const search = page.getByRole("button", { name: "Search", exact: true })
    for (let press = 0; press < 2; press++) {
      await search.click()
      await expect(message(page)).toHaveText("Search could not load. Check your connection.")
    }
    const box = (await message(page).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(view.viewport.width)
    expect(box.y).toBeGreaterThan(await page.locator(".site-header").evaluate((header) => header.getBoundingClientRect().bottom))
    expect(await layout(page)).toBe(before)
    await context.setOffline(false)
    await search.click()
    await expect(searchField(page)).toBeFocused()
    await expect(message(page)).toHaveCount(0)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("combobox", { name: "Font" })).toHaveValue("serif")
    expect(loads).toHaveLength(1)
  })

  test("the search data and a preview: a failure is shown, and works later without a reload", async ({ page }) => {
    const loads = countLoads(page)
    await page.goto("en/")
    await ready(page)
    await page.route("**/search-index.json", (route) => route.abort())
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await searchField(page).pressSequentially("dial")
    await expect(page.getByRole("dialog")).toContainText("Search could not load.")
    await page.unrouteAll()
    await searchField(page).pressSequentially("og")
    await expect(page.getByRole("option").first()).toContainText("Dialog")
    await expect(searchField(page)).toHaveValue("dialog")
    expect(loads).toHaveLength(1)

    for (const file of ["preview-frame-app.css", "preview-pages/pages-data-list.js", "preview-frame/"]) {
      await page.route(`**/${file}`, (route) => route.abort())
      await page.goto("en/gallery/data-list/")
      const preview = page.locator(".managed-preview")
      await expect(preview, file).toHaveAttribute("data-status", "error", { timeout: 8_000 })
      await page.unrouteAll()
      await page.getByRole("button", { name: "Reset", exact: true }).first().click()
      await expect(preview, file).toHaveAttribute("data-status", "ready")
    }
    expect(loads).toHaveLength(4)
  })

  test("a search file that does not fit the page does not remove the page", async ({ page }) => {
    await page.goto("en/")
    await ready(page)
    await page.route("**/search-index.json", (route) => route.fulfill({ json: [{ value: "x", keywords: [] }] }))
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await expect(message(page)).toHaveText("Search could not load. Try again later.")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    await page.unrouteAll()
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await searchField(page).fill("dialog")
    await expect(page.getByRole("option").first()).toContainText("Dialog")
  })

  for (const html of ["the same", "different every time"]) test(`scripts that answer 404 for ever, HTML ${html}: no loop, and the page works without them`, async ({ page }) => {
    await page.clock.install()
    const loads = countLoads(page)
    let version = 0
    await page.route(script, (route) => route.fulfill({ status: 404 }))
    if (html !== "the same") await page.route(/\/en\/gallery\/data-list\/$/, async (route) => {
      const response = await route.fetch()
      version++
      await route.fulfill({ response, body: (await response.text()).replaceAll("/flow-design/assets/index-", `/flow-design/assets/v${version}-`) })
    })
    await page.goto("en/gallery/data-list/", { waitUntil: "commit" })
    await expect(page.locator("html")).toHaveAttribute("data-scripts", "failed")
    const expected = html === "the same" ? 1 : 2
    expect(loads).toHaveLength(expected)
    if (html === "the same") {
      await expect(page.getByRole("img", { name: "Data List" })).toBeInViewport()
      await expect(page.locator(":is(button:not(.mobile-menu-button), select, input):visible")).toHaveCount(0)
      const position = await page.locator("h1").boundingBox()
      const menu = page.locator(".mobile-menu-button")
      if (view.isMobile) {
        await menu.click()
        await expect(page.locator("#mobile-nav").getByRole("link", { name: "Docs" })).toBeVisible()
        await menu.click()
        await expect(page.locator("#mobile-nav")).toBeHidden()
      } else await expect(menu).toBeHidden()
      expect(await page.locator("h1").boundingBox()).toEqual(position)
    }
    // After 10 minutes the tab may reload once more, when the network or the reader comes back.
    for (let minute = 0; minute < 9; minute++) {
      await page.clock.runFor(60_000)
      await page.evaluate(() => { window.dispatchEvent(new Event("online")) })
      await page.waitForTimeout(100)
    }
    expect(loads).toHaveLength(expected)
  })

  test("without the scripts nothing moves, and the page starts when the network is back", async ({ page }) => {
    for (const path of ["en/docs/patterns/list-and-detail/", "ja/theme-builder/", "en/gallery/reference-application/"]) {
      let answer = () => {}
      const held = new Promise<void>((done) => { answer = done })
      await page.route(script, async (route) => { await held; await route.abort() })
      await page.goto(path, { waitUntil: "commit" })
      await expect(page.locator("h1")).toBeVisible()
      await page.waitForFunction(() => document.readyState !== "loading" && [...document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet]")].every((link) => link.sheet))
      // Everything that is not in a hidden area keeps its place, and the hidden areas keep their size.
      const boxes = () => page.evaluate(() => JSON.stringify([...document.querySelectorAll("h1, h2, #root p:not(.gallery-status), [data-needs-js]:not(.gallery-stage-inner), .gallery-stage, footer")].map((element) => { const box = element.getBoundingClientRect(); return [box.x, box.y + scrollY, box.width, box.height] })))
      const before = await boxes()
      answer()
      await expect(page.locator("html"), path).toHaveAttribute("data-scripts", "failed")
      expect(await boxes(), path).toBe(before)
      await expect(page.locator(".search-trigger"), path).toBeHidden()
      const missing = page.locator("[data-missing]")
      await expect(missing, path).toHaveCount(path.includes("/gallery/") ? 0 : 1)
      if (await missing.count()) expect(await missing.evaluate((element) => getComputedStyle(element, "::before").visibility)).toBe("visible")

      await page.unrouteAll()
      const loads = countLoads(page)
      // The three pages stand for three tabs: one tab would reload by itself only once.
      await page.evaluate(() => { sessionStorage.clear(); window.dispatchEvent(new Event("online")) })
      await ready(page)
      await expect(page.locator(".search-trigger"), path).toBeVisible()
      expect(loads.length, path).toBe(1)
      page.removeAllListeners("request")
    }
  })

  for (const use of ["selected text", "the keyboard focus"]) test(`without the scripts, ${use} stops the reload when the network is back`, async ({ page }) => {
    await page.route(script, (route) => route.abort())
    await page.goto("en/docs/get-started/")
    await expect(page.locator("html")).toHaveAttribute("data-scripts", "failed")
    const heading = page.locator("h1")
    const link = page.locator("#main a").first()
    if (use === "selected text") await heading.evaluate((element) => getSelection()!.selectAllChildren(element))
    else await link.focus()
    const loads = countLoads(page)
    await page.unrouteAll()
    await page.evaluate(() => { window.dispatchEvent(new Event("online")) })
    await expect(message(page)).toContainText("Reload the page to use its controls.")
    if (use === "selected text") expect(await page.evaluate(() => getSelection()!.toString())).toBe(await heading.textContent())
    else await expect(link).toBeFocused()
    expect(loads).toHaveLength(0)
    await page.getByRole("button", { name: "Reload", exact: true }).click()
    await ready(page)
    expect(loads).toHaveLength(1)
  })

  test("CSS and images of a lost network come back", async ({ page }) => {
    const loads = countLoads(page)
    await page.route(/\/assets\/[^/]+\.css$|\/gallery-images\//, (route) => route.abort())
    await page.goto("en/gallery/")
    await ready(page)
    const broken = () => page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>(".gallery-card img")].filter((image) => image.complete && !image.naturalWidth && image.currentSrc).length)
    await page.locator(".gallery-card").nth(2).scrollIntoViewIfNeeded()
    await expect.poll(broken).toBeGreaterThan(0)
    await page.unrouteAll()
    await page.evaluate(() => { window.dispatchEvent(new Event("online")) })
    await expect.poll(broken).toBe(0)
    await expect(page.locator(".site-header .header-inner")).toHaveCSS("display", "flex")
    expect(loads).toHaveLength(1)
  })

  test("a normal load is one request for the page", async ({ page }) => {
    const requests: string[] = []
    page.on("request", (request) => { if (/\/(?:ja|en)\//.test(new URL(request.url()).pathname) && !/\.\w+$/.test(new URL(request.url()).pathname)) requests.push(request.url()) })
    const paths = ["en/", "ja/docs/components/button/", "en/gallery/data-list/", "ja/theme-builder/"]
    for (const path of paths) {
      await page.goto(path)
      await ready(page)
      const preview = page.locator(".managed-preview")
      if (await preview.count()) {
        await preview.scrollIntoViewIfNeeded()
        // The product decides after 15 seconds at the latest: "ready", or "error" when the preview did not answer. Wait for that result.
        await expect(preview).not.toHaveAttribute("data-status", "loading", { timeout: 20_000 })
        await expect(preview).toHaveAttribute("data-status", "ready")
      }
      expect(await page.evaluate(() => [history.state, sessionStorage.length, document.documentElement.dataset.scripts ?? null])).toEqual([null, 0, null])
    }
    await page.getByRole("button", { name: "検索" }).click()
    await expect(page.getByRole("combobox", { name: "資料を検索" })).toBeFocused()
    expect(requests).toHaveLength(paths.length)
  })
})
