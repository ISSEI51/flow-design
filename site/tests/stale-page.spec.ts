import { expect, test, type Page } from "@playwright/test"
import { readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

// The page asks for a file that it cannot get: a deployment has removed the files of the previous version, or the network is lost.
const views = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
  { name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
]
const script = /\/flow-design\/assets\/[^/]+\.js$/
const names = readdirSync(fileURLToPath(new URL("../dist/assets", import.meta.url)))
const renamed = (text: string) => names.reduce((result, name) => result.replaceAll(name, `new-${name}`), text)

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
const message = (page: Page) => page.locator(".search-failure")
/** The position of every element that is shown. */
const layout = (page: Page) => page.evaluate(() => JSON.stringify([...document.querySelectorAll("#root *:not(.search-failure, .search-failure *, .gallery-stage *, #mobile-nav *)")].filter((element) => element.checkVisibility()).map((element) => {
  const { x, y, width, height } = element.getBoundingClientRect()
  return [Math.round(x), Math.round(y + scrollY), Math.round(width), Math.round(height)]
})))
const blockStorage = (page: Page) => page.addInitScript(() => {
  for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(window, name, { get() { throw new DOMException("blocked", "SecurityError") } })
})

for (const view of views) test.describe(`${view.name}: missing files`, { tag: "@webkit" }, () => {
  test.use({ viewport: view.viewport, isMobile: view.isMobile, hasTouch: view.hasTouch })

  for (const storage of ["allowed", "blocked"]) test(`Search after a deployment reloads the page once and opens, storage ${storage}`, async ({ page }) => {
    if (storage === "blocked") await blockStorage(page)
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

  test("a page with a choice of the reader is not reloaded, and offers it", async ({ page }) => {
    const deploy = await twoVersions(page)
    const loads = countLoads(page)
    await page.goto("en/gallery/data-list/")
    await ready(page)
    await page.getByRole("combobox", { name: "Color" }).selectOption("violet")
    await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
    deploy()
    const before = await layout(page)
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await expect(message(page)).toHaveText("Reload the page to search. What you entered here may be lost.Reload")
    await expect(page.getByRole("combobox", { name: "Color" })).toHaveValue("violet")
    expect(await layout(page)).toBe(before)
    expect(loads).toHaveLength(1)
    await page.getByRole("button", { name: "Reload", exact: true }).click()
    await expect(searchField(page)).toBeFocused()
    expect(loads).toHaveLength(2)
  })

  test("text in a preview, and a theme that cannot be saved, also stop the reload", async ({ page }) => {
    const deploy = await twoVersions(page)
    const loads = countLoads(page)
    await page.goto("en/gallery/data-list/")
    await ready(page)
    const field = page.frameLocator(".managed-preview iframe").getByRole("textbox").or(page.frameLocator(".managed-preview iframe").getByRole("searchbox")).first()
    await field.click()
    await field.pressSequentially("Aoba")
    deploy()
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await expect(message(page)).toContainText("Reload the page to search.")
    await expect(field).toHaveValue("Aoba")
    await page.keyboard.press("Escape")
    await expect(message(page)).toHaveCount(0)
    expect(loads).toHaveLength(1)

    const other = await page.context().newPage()
    await blockStorage(other)
    const deployOther = await twoVersions(other)
    await other.goto("en/")
    await ready(other)
    await other.getByRole("button", { name: "Dark mode" }).click()
    deployOther()
    await other.getByRole("button", { name: "Search", exact: true }).click()
    await expect(message(other)).toContainText("Reload the page to search.")
    await expect(other.locator("html")).toHaveClass(/dark/)
  })

  test("a cached old page loads the new version once and applies what the reader pressed", async ({ page }) => {
    await twoVersions(page, { cachedHtml: true })
    const loads = countLoads(page)
    // The CSS is still in the cache. The missing scripts answer late, so the reader uses the page before.
    await page.route(/\/assets\/(?!new-)[^/]+\.css$/, (route) => route.continue())
    let answer = () => {}
    const held = new Promise<void>((done) => { answer = done })
    await page.route(/\/assets\/(?!new-)[^/]+\.js$/, async (route) => { await held; await route.fulfill({ status: 404 }) })
    await page.goto("en/theme-builder/", { waitUntil: "commit" })
    await page.getByLabel("primary", { exact: true }).fill("#154ea0")
    await page.getByRole("button", { name: "Search", exact: true }).click()
    answer()
    await expect(searchField(page)).toBeFocused()
    expect(await isNewVersion(page)).toBe(true)
    await expect(page.locator("#tb-primary")).toHaveValue("#154ea0")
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
    for (let minute = 0; minute < 10; minute++) {
      await page.clock.runFor(60_000)
      await page.evaluate(() => { window.dispatchEvent(new Event("online")) })
      await page.waitForTimeout(100)
    }
    expect(loads).toHaveLength(expected)
  })

  test("without the scripts nothing moves, and the page starts when the network is back", async ({ page }) => {
    for (const path of ["en/docs/patterns/list-detail/", "ja/theme-builder/", "en/gallery/reference-application/"]) {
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
      if (await missing.count()) expect(await missing.evaluate((element) => getComputedStyle(element, "::before").visibility)).toBe("visible")

      await page.unrouteAll()
      const loads = countLoads(page)
      await page.evaluate(() => { window.dispatchEvent(new Event("online")) })
      await ready(page)
      await expect(page.locator(".search-trigger"), path).toBeVisible()
      expect(loads.length, path).toBe(1)
      page.removeAllListeners("request")
    }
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
      if (await preview.count()) { await preview.scrollIntoViewIfNeeded(); await expect(preview).toHaveAttribute("data-status", "ready") }
      expect(await page.evaluate(() => [history.state, document.documentElement.dataset.scripts ?? null])).toEqual([null, null])
    }
    await page.getByRole("button", { name: "検索" }).click()
    await expect(page.getByRole("combobox", { name: "資料を検索" })).toBeFocused()
    expect(requests).toHaveLength(paths.length)
  })
})
