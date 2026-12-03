import { spawn } from "node:child_process"
import { mkdir, readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { chromium } from "@playwright/test"

const items = JSON.parse(await readFile("site/content/pages.json", "utf8")).filter((page) => page.gallery)
const locale = process.argv[2] === "en" ? "en" : "ja"
const selected = locale === "en" ? process.argv[3] : process.argv[2]
const output = resolve("site/public/gallery-images")
const origin = "http://127.0.0.1:5199"
await mkdir(output, { recursive: true })

// The built site serves the same ManagedPreview and iframe used by Gallery visitors.
const server = spawn("./node_modules/.bin/vite", ["preview", "--config", "site/vite.config.ts", "--host", "127.0.0.1", "--port", "5199", "--strictPort"], { stdio: ["ignore", "pipe", "pipe"] })
let logs = ""
for (const stream of [server.stdout, server.stderr]) stream.on("data", (data) => { logs += String(data) })

async function ready() {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (server.exitCode !== null) throw new Error(`Site server exited ${server.exitCode}: ${logs}`)
    try { if ((await fetch(`${origin}/flow-design/ja/gallery/`)).ok) return } catch { /* Starting. */ }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250))
  }
  throw new Error(`Site server did not start: ${logs}`)
}

let browser
try {
  await ready()
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1920, height: 900 }, deviceScaleFactor: 1, reducedMotion: "reduce" })
  const requests = new Set()
  page.on("request", (request) => { if (/\/avatars\/(landscape|portrait)\.png/.test(request.url())) requests.add(request.url()) })
  for (const item of items) {
    const id = item.gallery.previewId
    if (selected && selected !== id) continue
    await page.goto(`${origin}/flow-design/${locale}/${item.path}/`, { waitUntil: "load" })
    try { await page.locator(".managed-preview[data-status=ready]").waitFor({ timeout: 10_000 }) }
    catch (error) { console.error("Gallery detail", page.url(), await page.locator("body").innerText(), logs); throw error }
    await page.locator(".main").evaluate((element) => { element.style.maxWidth = "none" })
    const frame = page.frames().find((candidate) => candidate.url().includes("/flow-design/preview-frame/"))
    if (!frame) throw new Error(`Missing preview frame: ${id}`)
    const frameLocale = await frame.locator("html").getAttribute("lang")
    if (frameLocale !== locale) throw new Error(`Preview locale mismatch for ${id}: expected ${locale}, received ${frameLocale}`)
    if (id === "reference-app") {
      await frame.waitForFunction(() => window.__fdReference !== undefined)
      await frame.getByTestId("sign-in-email").fill("hanako.sato@example.com")
      await frame.getByTestId("sign-in-password").fill("flow-demo-2026")
      await frame.getByTestId("sign-in-submit").click()
      try { await frame.getByTestId("app-shell").waitFor({ state: "visible", timeout: 10_000 }) }
      catch (error) { console.error("Flow Business frame", frame.url(), await frame.locator("body").innerText()); throw error }
      await frame.getByTestId("strategic-metric-mrr").locator("data").waitFor({ state: "visible", timeout: 10_000 })
    }
    await frame.locator('[aria-busy="true"]').first().waitFor({ state: "hidden", timeout: 10_000 })
    await frame.evaluate(async () => { await document.fonts.ready; await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))) })
    if (requests.size) throw new Error(`Unverified avatar asset was requested for ${id}: ${[...requests].join(", ")}`)
    await page.locator(".managed-preview iframe").screenshot({ path: resolve(output, `${id}${locale === "en" ? "-en" : ""}.jpg`), type: "jpeg", quality: 78, animations: "disabled" })
    console.log(`Captured ${id} (${locale})`)
  }
  await page.close()
} finally {
  await browser?.close()
  server.kill("SIGTERM")
}
