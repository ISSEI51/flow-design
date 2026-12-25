import { expect, test, type Page } from "@playwright/test"
import { chooseOption } from "./choose-option"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"

// Each published page is one HTML file with the same content that React renders. React must take over that content without replacing,
// moving or removing any of it. The client scripts are held, so that the first HTML is measured as the reader sees it before they run.
const views = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
  { name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
]
const pages = [
  { name: "Home", path: "en/" },
  { name: "Philosophy", path: "ja/philosophy/" },
  { name: "Docs index", path: "en/docs/" },
  { name: "Get Started", path: "en/docs/get-started/" },
  { name: "Agent Skills", path: "en/docs/agent-skills/" },
  { name: "Agent Skills in Japanese", path: "ja/docs/agent-skills/" },
  { name: "Design Tokens", path: "en/docs/design-tokens/" },
  { name: "Registry", path: "en/docs/registry/" },
  { name: "Component with a direct preview", path: "en/docs/components/button/" },
  { name: "Component with a framed preview", path: "ja/docs/components/data-table/" },
  { name: "Page item", path: "en/docs/pages/data-list/" },
  { name: "Changelog", path: "en/changelog/" },
  { name: "Changelog in Japanese", path: "ja/changelog/" },
  { name: "Gallery", path: "en/gallery/" },
  { name: "Gallery in the dark theme", path: "ja/gallery/", dark: true },
  { name: "Gallery page", path: "en/gallery/data-list/" },
  { name: "Gallery page in the dark theme", path: "ja/gallery/reference-application/", dark: true },
  { name: "Theme Builder", path: "en/theme-builder/" },
]

/** Opens a page whose client scripts wait for the returned function. */
async function openFirstHtml(page: Page, path: string) {
  let release = () => {}
  const held = new Promise<void>((done) => { release = done })
  await page.route(/\/flow-design\/assets\/[^/]+\.js$/, async (route) => { await held; await route.continue() })
  // The scripts are held, so load does not fire yet. "interactive" means that the whole HTML is read.
  await page.goto(path, { waitUntil: "commit" })
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await page.waitForFunction(() => document.readyState !== "loading" && [...document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet]")].every((link) => link.sheet))
  return release
}

const waitForReact = (page: Page) => page.waitForFunction(() => {
  const button = document.querySelector(".search-trigger")
  return button !== null && Object.keys(button).some((key) => key.startsWith("__reactProps")) && !("flowEarlyActions" in window && window.flowEarlyActions)
})

/** Remembers each visible piece of text in the page (not in a status, which reports a change) with its element and position. */
const rememberText = (page: Page) => page.evaluate(() => {
  const range = document.createRange()
  const position = (node: Node) => { range.selectNodeContents(node); const box = range.getBoundingClientRect(); return { x: box.x + scrollX, y: box.y + scrollY, width: box.width, height: box.height } }
  const pieces: { node: Text; text: string; box: ReturnType<typeof position> }[] = []
  const walker = document.createTreeWalker(document.getElementById("root")!, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!node.data.trim() || node.parentElement!.closest("script, noscript, option, [role=status]")) continue
    const box = position(node)
    if (box.width && box.height) pieces.push({ node, text: node.data, box })
  }
  Object.assign(window, { firstText: { pieces, position } })
  return pieces.length
})

/** The remembered text that is no longer the same node, has other content, or moved by more than half a pixel. */
const changedText = (page: Page) => page.evaluate(() => {
  type Box = { x: number; y: number; width: number; height: number }
  const { pieces, position } = (window as unknown as { firstText: { pieces: { node: Text; text: string; box: Box }[]; position: (node: Node) => Box } }).firstText
  return pieces.flatMap(({ node, text, box }) => {
    if (!node.isConnected) return [`removed: ${text}`]
    if (node.data !== text) return [`changed: ${text} -> ${node.data}`]
    const now = position(node)
    const moved = (["x", "y", "width", "height"] as const).filter((key) => Math.abs(now[key] - box[key]) > 0.5)
    return moved.length ? [`moved: ${text} (${moved.map((key) => `${key} ${box[key].toFixed(1)} -> ${now[key].toFixed(1)}`).join(", ")})`] : []
  }).slice(0, 8)
})

const recordLayoutShifts = (page: Page) => page.addInitScript(() => {
  const shifts: number[] = []
  Object.assign(window, { layoutShifts: shifts })
  // WebKit has no layout-shift entries; the positions of the text cover it.
  if (PerformanceObserver.supportedEntryTypes.includes("layout-shift")) new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) shifts.push((entry as unknown as { value: number }).value)
  }).observe({ type: "layout-shift", buffered: true })
})
const layoutShift = (page: Page) => page.evaluate(() => (window as unknown as { layoutShifts: number[] }).layoutShifts.reduce((sum, value) => sum + value, 0))

for (const view of views) {
  test.describe(`${view.name}: the first HTML stays`, { tag: "@webkit" }, () => {
    test.use({ viewport: view.viewport, isMobile: view.isMobile, hasTouch: view.hasTouch })

    for (const { name, path, dark } of pages) {
      test(name, async ({ page }) => {
        const errors: string[] = []
        page.on("pageerror", (error) => errors.push(error.message))
        if (dark) await page.addInitScript(() => { if (window === window.top) localStorage.setItem("flow-design-theme", "dark") })
        await recordLayoutShifts(page)
        const release = await openFirstHtml(page, path)
        expect(await rememberText(page)).toBeGreaterThan(5)
        const height = await page.evaluate(() => document.documentElement.scrollHeight)
        release()
        await waitForReact(page)
        await page.waitForLoadState("load")
        expect(await changedText(page)).toEqual([])

        // A framed preview loads when it is near the viewport.
        const preview = page.locator(".managed-preview")
        if (await preview.count()) {
          await preview.scrollIntoViewIfNeeded()
          await expect(preview).toHaveAttribute("data-status", "ready")
          // Fixed and sticky text is compared at the scroll position where it was remembered.
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }))
          await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
          expect(await changedText(page)).toEqual([])
        }

        // Each image that is below the viewport has its space before it loads.
        await page.evaluate(() => Promise.all([...document.querySelectorAll<HTMLImageElement>("#root img")].filter((image) => image.offsetParent && !image.complete)
          .map((image) => new Promise((done) => { image.onload = image.onerror = done; image.loading = "eager" }))))
        expect(await changedText(page)).toEqual([])
        expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height)
        expect(await layoutShift(page)).toBeLessThan(0.001)
        // React reports a difference between the first HTML and its own content as an error, and replaces the page.
        expect(errors).toEqual([])
      })
    }

    test("controls used before React starts take effect when it does", async ({ page }) => {
      let release = await openFirstHtml(page, "en/gallery/")
      await page.getByRole("button", { name: "Analytics" }).click()
      await page.getByRole("button", { name: "Dark mode" }).click()
      await page.getByRole("button", { name: "Search" }).click()
      release()
      await expect(page.getByRole("combobox", { name: "Search documentation" })).toBeFocused()
      await expect(page.locator("html")).toHaveClass(/dark/)
      await expect(page.locator(".gallery-card")).toHaveCount(3)

      await page.unrouteAll()
      release = await openFirstHtml(page, "en/theme-builder/")
      await page.getByLabel("primary", { exact: true }).fill("#154ea0")
      await page.getByRole("combobox", { name: "Font" }).selectOption("serif")
      release()
      await expect(page.getByLabel("primary color", { exact: true })).toHaveValue("#154ea0")
      await expect.poll(() => page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem("flow-design-theme-builder-v1") ?? "{}")
        return [saved.light?.primary, saved.font]
      })).toEqual(["#154ea0", "serif"])

      await page.unrouteAll()
      release = await openFirstHtml(page, "en/changelog/")
      // The list opens when React starts.
      await page.getByRole("combobox", { name: "Language" }).click()
      release()
      await page.getByRole("option", { name: "日本語" }).click()
      await expect(page).toHaveURL(/\/ja\/changelog\/$/)
    })
  })
}

test("the Gallery reserves the width of the viewport size and no more", { tag: "@webkit" }, async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1440, height: 1200 }, { width: 1024, height: 1000 }, { width: 390, height: 844 }, { width: 390, height: 1100 }, { width: 390, height: 1145 }, { width: 390, height: 1146 }, { width: 390, height: 1200 }, { width: 1440, height: 1100 }]) {
    await page.setViewportSize(viewport)
    for (const locale of ["ja", "en"]) {
      const release = await openFirstHtml(page, `${locale}/gallery/data-list/`)
      const size = page.locator(".gallery-viewport-size")
      const reserved = (await size.boundingBox())!
      expect(await size.textContent()).toBe("")
      release()
      await expect(size).toHaveText(/ px · \d+%$/)
      const text = await size.evaluate((element) => { const range = document.createRange(); range.selectNodeContents(element.firstChild!); return range.getBoundingClientRect().width })
      const name = `${locale} ${viewport.width} x ${viewport.height}: ${await size.textContent()}`
      expect(Math.abs(reserved.width - text), name).toBeLessThan(1)
      expect(await size.boundingBox(), name).toEqual(reserved)
      await page.unrouteAll()
    }
  }
})

test("React waits for CSS that arrives after the scripts, but not for CSS that fails", { tag: "@webkit" }, async ({ page }) => {
  await recordLayoutShifts(page)
  await page.route(/\/flow-design\/assets\/[^/]+\.css$/, async (route) => { await new Promise((done) => setTimeout(done, 1000)); await route.continue() })
  await page.goto("ja/gallery/data-list/")
  await waitForReact(page)
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  expect(await layoutShift(page)).toBeLessThan(0.001)

  await page.unrouteAll()
  await page.route(/\/flow-design\/assets\/[^/]+\.css$/, (route) => route.abort())
  await page.goto("en/changelog/")
  await waitForReact(page)
})

test("React starts after 10 seconds when a CSS request never ends", { tag: "@webkit" }, async ({ page }) => {
  await page.clock.install()
  let requested = () => {}
  const hanging = new Promise<void>((done) => { requested = done })
  await page.route("**/never-ends.css", () => requested())
  await page.route("**/en/changelog/", async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace("</head>", '<link rel="stylesheet" href="/never-ends.css"></head>') })
  })
  const script = page.waitForResponse(/\/assets\/index-[^/]+\.js$/)
  await page.goto("en/changelog/", { waitUntil: "commit" })
  await Promise.all([hanging, script])
  const started = () => page.evaluate(() => Object.keys(document.querySelector(".search-trigger") ?? {}).some((key) => key.startsWith("__reactProps")))
  // Slow CSS can still arrive now. The real wait lets the scripts of the page load and run.
  await page.waitForTimeout(1500)
  await page.clock.runFor(7000)
  expect(await started()).toBe(false)
  await page.clock.runFor(3000)
  await expect.poll(started).toBe(true)
})

test("a URL without a page goes to Home without an error", { tag: "@webkit" }, async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("en/gallery/index.html", { waitUntil: "commit" })
  await expect(page).toHaveURL(/\/flow-design\/en\/$/)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  expect(errors).toEqual([])
})

test("a Docs fragment opens before React starts, which does not move a reader who then scrolled", { tag: "@webkit" }, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  // The browser animates the scroll to the fragment and the wheel: returns the position when it no longer changes.
  const settled = async (changedFrom: number) => {
    let position = -1
    await expect.poll(async () => {
      const before = position
      position = await page.evaluate(() => scrollY)
      return position === before && position !== changedFrom
    }, { intervals: [200] }).toBe(true)
    return position
  }
  const release = await openFirstHtml(page, "en/docs/#pages")
  const opened = await settled(0)
  const top = (await page.locator("#pages").boundingBox())!.y
  expect(top).toBeGreaterThanOrEqual(0)
  expect(top).toBeLessThan(90)

  await page.mouse.move(700, 500)
  await page.mouse.wheel(0, -600)
  const read = await settled(opened)
  release()
  await expect(page.locator("#pages h2")).toBeFocused()
  await page.waitForLoadState("load")
  // Longer than the animation of a scroll to the fragment.
  await page.waitForTimeout(1500)
  expect(await page.evaluate(() => scrollY)).toBe(read)
})

test("the first HTML shows the shortcut and theme of the browser", { tag: "@webkit" }, async ({ browser, baseURL }) => {
  for (const [platform, label] of [["MacIntel", "⌘K"], ["Linux x86_64", "Ctrl+K"]]) for (const colorScheme of ["light", "dark"] as const) {
    const page = await browser.newPage({ baseURL, colorScheme, viewport: { width: 390, height: 844 } })
    await page.addInitScript((value) => {
      Object.defineProperty(navigator, "platform", { value, configurable: true })
      Object.defineProperty(navigator, "userAgentData", { value: undefined, configurable: true })
    }, platform)
    const release = await openFirstHtml(page, "en/gallery/data-list/")
    const values = async () => ({
      label: await page.locator(".search-trigger kbd").textContent(),
      icon: await page.locator(".header-actions svg[class*=theme-icon]:visible").getAttribute("class"),
      pressed: await page.getByRole("button", { name: "Dark mode" }).getAttribute("aria-pressed"),
      device: await page.locator(".gallery-segment button[aria-pressed=true]").textContent(),
      theme: await (await page.getByRole("combobox", { name: "Theme" }).innerText()).trim().toLowerCase(),
    })
    const first = await values()
    expect(first).toEqual({ label, icon: expect.stringContaining(`theme-icon-${colorScheme}`), pressed: String(colorScheme === "dark"), device: "Mobile", theme: colorScheme })
    release()
    await waitForReact(page)
    expect(await values()).toEqual(first)
    await page.close()
  }
})

for (const view of views) {
  test.describe(`${view.name}: without JavaScript`, { tag: "@webkit" }, () => {
    test.use({ viewport: view.viewport, isMobile: view.isMobile, hasTouch: view.hasTouch, javaScriptEnabled: false })

    test("pages show their content and no control that needs JavaScript", async ({ page }) => {
      const manifest = JSON.parse(await readFile(fileURLToPath(new URL("../../registry/releases/manifest.json", import.meta.url)), "utf8")) as { versions: Record<string, { status: string }> }
      const released = Object.entries(manifest.versions).filter(([, entry]) => entry.status === "released").map(([version]) => version)
      await page.goto("en/changelog/")
      await expect(page.locator(".docs-release h2")).toHaveText(released.reverse())
      await expect(page.getByText("Loading release history.")).toHaveCount(0)

      await page.goto("ja/gallery/")
      await expect(page.locator(".gallery-card:visible")).toHaveCount(20)
      await expect(page.locator(".gallery-feature img:visible")).toHaveCount(1)

      await page.goto("en/gallery/data-list/")
      await expect(page.getByRole("img", { name: "Data List" })).toBeVisible()
      await expect(page.getByRole("heading", { name: "Patterns used" })).toBeVisible()

      await page.goto("en/docs/components/button/")
      for (const heading of ["When to use", "Installation", "Design specification", "API Reference", "Related"]) await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible()
      await expect(page.getByRole("heading", { name: "Preview", exact: true })).toBeHidden()

      for (const path of ["en/", "ja/changelog/", "ja/gallery/", "en/gallery/data-list/", "en/docs/components/button/", "ja/docs/get-started/", "ja/docs/agent-skills/", "en/theme-builder/"]) {
        await page.goto(path)
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
        await expect(page.locator("button:visible, select:visible, input:visible"), path).toHaveCount(0)
      }
    })
  })
}
