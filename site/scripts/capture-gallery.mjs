import { spawn } from "node:child_process"
import { mkdir, readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { chromium } from "@playwright/test"

const items = JSON.parse(await readFile("site/content/pages.json", "utf8")).filter((page) => page.gallery)
const selected = process.argv[2]
const output = resolve("site/public/gallery-images")
const origin = "http://127.0.0.1:5187"
await mkdir(output, { recursive: true })

const server = spawn("./node_modules/.bin/vite", ["preview", "--config", "preview/vite.config.ts", "--host", "127.0.0.1", "--port", "5187", "--strictPort"], { stdio: ["ignore", "pipe", "pipe"] })
let logs = ""
for (const stream of [server.stdout, server.stderr]) stream.on("data", (data) => { logs += String(data) })

async function ready() {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (server.exitCode !== null) throw new Error(`Preview server exited ${server.exitCode}: ${logs}`)
    try { if ((await fetch(origin)).ok) return } catch { /* Starting. */ }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250))
  }
  throw new Error(`Preview server did not start: ${logs}`)
}

let browser
try {
  await ready()
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, reducedMotion: "reduce" })
  const requests = new Set()
  page.on("request", (request) => { if (/\/avatars\/(landscape|portrait)\.png/.test(request.url())) requests.add(request.url()) })
  for (const item of items) {
    const id = item.gallery.previewId
    if (selected && selected !== id) continue
    await page.goto(`${origin}/#/${id}${id === "reference-app" ? "?route=dashboard.strategic" : ""}`, { waitUntil: "load" })
    await page.locator("#root").waitFor({ state: "visible" })
    if (id === "reference-app") {
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await page.evaluate(() => window.__fdReference.control.signInAs("usr_sato"))
      await page.getByTestId("app-shell").waitFor({ state: "visible" })
    }
    await page.waitForTimeout(800)
    if (requests.size) throw new Error(`Unverified avatar asset was requested for ${id}: ${[...requests].join(", ")}`)
    await page.screenshot({ path: resolve(output, `${id}.jpg`), type: "jpeg", quality: 78, animations: "disabled" })
    console.log(`Captured ${id}`)
  }
  await page.close()
} finally {
  await browser?.close()
  server.kill("SIGTERM")
}
