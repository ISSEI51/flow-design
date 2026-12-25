import { expect, test, type Page } from "@playwright/test"
import { existsSync, readFileSync, statSync } from "node:fs"
import { fileURLToPath } from "node:url"

const dist = fileURLToPath(new URL("../dist/", import.meta.url))
const pages = JSON.parse(readFileSync(fileURLToPath(new URL("../content/pages.json", import.meta.url)), "utf8")) as { path: string }[]
/** GitHub Pages answers an address without a file with 404.html and HTTP 404; the test server does not. Returns the pages requested. */
async function likeGitHubPages(page: Page) {
  const documents: string[] = []
  await page.route("**/flow-design/**", (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    // The frame of a preview is a document too, but no page.
    if (request.isNavigationRequest() && pathname !== "/flow-design/preview-frame/") documents.push(pathname)
    const file = dist + decodeURIComponent(pathname).slice("/flow-design/".length)
    if (existsSync(file) && (statSync(file).isFile() || existsSync(`${file}/index.html`))) return route.continue()
    return route.fulfill({ status: 404, contentType: "text/html; charset=utf-8", body: readFileSync(`${dist}404.html`, "utf8") })
  })
  return documents
}
const save = (page: Page, language: string) => page.addInitScript((value) => localStorage.setItem("flow-design-language", value), language)

for (const [name, locale, saved, expected] of [
  ["the saved language", "en-US", "ja", "ja"],
  ["the language of the browser", "ja-JP", null, "ja"],
  ["English when the site has neither", "fr-FR", "fr", "en"],
] as const) test.describe(name, () => {
  test.use({ locale })
  test(`an address without a language leads to the page in ${name}`, { tag: "@webkit" }, async ({ page }) => {
    const documents = await likeGitHubPages(page)
    if (saved) await save(page, saved)
    await page.goto("docs/glass/?from=notes&x=%E3%81%82#install")
    await page.waitForURL(`**/flow-design/${expected}/docs/glass/?from=notes&x=%E3%81%82#install`)
    await expect(page.getByRole("heading", { level: 1, name: "Glass" })).toBeVisible()
    // The slash at the end can be missing, index.html can follow it, and the root page has the same rule.
    await page.goto("docs/components/table")
    await page.waitForURL(`**/flow-design/${expected}/docs/components/table/`)
    await page.goto("docs/components/table/index.html")
    await page.waitForURL(`**/flow-design/${expected}/docs/components/table/`)
    await page.goto("")
    await page.waitForURL(`**/flow-design/${expected}/`)
    expect(documents).toEqual(["/flow-design/docs/glass/", `/flow-design/${expected}/docs/glass/`, "/flow-design/docs/components/table", `/flow-design/${expected}/docs/components/table/`, "/flow-design/docs/components/table/index.html", `/flow-design/${expected}/docs/components/table/`, "/flow-design/", `/flow-design/${expected}/`])
  })
})

test("blocked storage does not stop the redirect", async ({ page }) => {
  await likeGitHubPages(page)
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("blocked", "SecurityError") } }))
  await page.goto("docs/glass/")
  await page.waitForURL("**/flow-design/en/docs/glass/")
})

test("Page not found stays hidden during a redirect, and appears when the page does not load", { tag: "@webkit" }, async ({ page }) => {
  await likeGitHubPages(page)
  let answer = () => {}
  const held = new Promise<void>((done) => { answer = done })
  await page.route("**/flow-design/en/docs/glass/", async (route) => { await held; await route.fallback() })
  // A locator waits for the end of the navigation, so the page itself reports what it shows.
  const shown: { text: string; time: number }[] = []
  page.on("console", (message) => { if (message.text().startsWith("shown:")) shown.push({ text: message.text().slice(6), time: Date.now() }) })
  await page.addInitScript(() => {
    let last: string | undefined
    setInterval(() => {
      const main = location.pathname === "/flow-design/docs/glass/" && document.querySelector("main")
      const text = main ? main.getClientRects().length ? main.innerText.replace(/\s+/g, " ") : "nothing" : undefined
      if (text !== last && text) console.log(`shown:${text}`)
      last = text
    }, 20)
  })
  await page.goto("docs/glass/", { waitUntil: "commit" })
  await expect.poll(() => shown.map(({ text }) => text), { timeout: 10_000 })
    .toEqual(["nothing", "Page not found The requested page does not exist. English home · 日本語ホーム"])
  expect(shown[1].time - shown[0].time).toBeGreaterThan(4000)
  // A late answer still leads to the page.
  answer()
  await page.waitForURL("**/flow-design/en/docs/glass/")
})

test("Back leads to the page before the address without a language", { tag: "@webkit" }, async ({ page }) => {
  await likeGitHubPages(page)
  await page.goto("en/docs/")
  await page.evaluate(() => { location.href = "/flow-design/docs/glass/" })
  await page.waitForURL("**/flow-design/en/docs/glass/")
  await page.goBack()
  await expect(page).toHaveURL(/\/flow-design\/en\/docs\/$/)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
})

test("every page has an address without a language", async ({ page }) => {
  await likeGitHubPages(page)
  await page.goto("no-such-page/")
  const script = await page.locator("head script").textContent()
  const listed = JSON.parse(/\[.*?\]/.exec(script!.slice(script!.indexOf("if(")))![0]) as string[]
  expect(listed).toEqual(pages.map((item) => item.path).filter(Boolean))
  expect(listed.filter((path) => /^(?:ja|en)(?:\/|$)/.test(path))).toEqual([])
})

test("an address that exists in no language shows Page not found, without a loop", { tag: "@webkit" }, async ({ page }) => {
  const documents = await likeGitHubPages(page)
  await save(page, "ja")
  const addresses = ["docs/no-such-page/", "ja/docs/no-such-page/", "ja/en/docs/glass/", "fr/docs/glass/", "docs/glass/more/", "docs/glass/more/index.html", "docs//glass/", "constructor", "404.html"]
  for (const address of addresses) {
    await page.goto(address)
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible()
    await expect(page.getByRole("link", { name: "日本語ホーム" })).toBeVisible()
  }
  await page.waitForTimeout(500)
  expect(documents).toEqual(addresses.map((address) => `/flow-design/${address}`))
})

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false })
  test("an address without a language offers the links of Page not found", async ({ page }) => {
    await likeGitHubPages(page)
    await page.goto("docs/glass/")
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible()
    await expect(page.getByRole("link", { name: "English home" })).toHaveAttribute("href", "/flow-design/en/")
    await expect(page.getByRole("link", { name: "日本語ホーム" })).toHaveAttribute("href", "/flow-design/ja/")
  })
})
