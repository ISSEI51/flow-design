// Capture of the 8 Home Reference Application PNGs (site/public/images/reference-application-dashboard*.png):
// Japanese and English, light and dark, desktop 1440 x 900 and mobile 390 x 1200.
//
// Run from the repository root of a clean worktree at the commit to capture:
//   node site/scripts/capture-home.mjs    env: HOME_CAPTURE_PORT (5198-5200, default 5199), HOME_CAPTURE_EVIDENCE_DIR (outside the repo)
// It builds the site at HEAD, serves site/dist, and opens the Reference Application Gallery page. The managed preview iframe
// is set to the target viewport with the Gallery's own device switch (Desktop / Mobile); a temporary capture style changes
// only the stage height, so that the iframe is exactly 900 or 1200 px high at 100 %. It signs in with the displayed demo
// account through the normal form, waits for the Strategic Dashboard and the MRR value (prepareHomeFrame in capture-frame-steps.mjs),
// and saves a PNG of the iframe only.
// The PNGs are written to <evidence>/images; copying them to site/public/images is a separate, reviewed step.
// Requests: only the local origin is allowed (requestPolicy from site/scripts/gallery-capture-evidence.mjs); every request,
// response and failure is written to network.jsonl, and the manifest records the hashes of all evidence files.
import { execFileSync, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { appendFileSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { chromium } from "@playwright/test"

import { demoAccounts, prepareHomeFrame } from "./capture-frame-steps.mjs"
import { assertBuildIdentity, assertNoUntrackedBuildInputs, assertPrivateEvidenceDirectory, digestDirectory, pngDimensions, requestPolicy, sha256 } from "./gallery-capture-evidence.mjs"

const port = Number(process.env.HOME_CAPTURE_PORT ?? 5199)
if (![5198, 5199, 5200].includes(port)) throw new Error(`HOME_CAPTURE_PORT must be 5198, 5199 or 5200 (the preview frame trusts only these): ${process.env.HOME_CAPTURE_PORT}`)
if (!process.env.HOME_CAPTURE_EVIDENCE_DIR) throw new Error("Set HOME_CAPTURE_EVIDENCE_DIR to a directory outside the repository")
const origin = `http://127.0.0.1:${port}`
const item = JSON.parse(await readFile("site/content/pages.json", "utf8")).find((page) => page.gallery?.previewId === "reference-app")
if (!item) throw new Error("No Gallery item with previewId reference-app in site/content/pages.json")
const targets = []
for (const locale of ["ja", "en"]) for (const theme of ["light", "dark"]) for (const device of ["desktop", "mobile"]) {
  targets.push({ locale, theme, device, width: device === "desktop" ? 1440 : 390, height: device === "desktop" ? 900 : 1200,
    file: `reference-application-dashboard${locale === "en" ? "-en" : ""}${theme === "dark" ? "-dark" : ""}${device === "mobile" ? "-mobile" : ""}.png` })
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim()
const head = git("rev-parse", "HEAD")
const trackedChanges = () => git("status", "--porcelain", "--untracked-files=no").split("\n").filter(Boolean)
const allChanges = () => git("status", "--porcelain", "--untracked-files=all")
const untrackedBuildFiles = () => git("ls-files", "--others", "--", "site/src", "site/content", "site/public", "site/scripts", "site/index.html", "site/vite.config.ts", "preview/src", "preview/public", "registry", "docs", "scripts").split("\n").filter(Boolean)
const trackedChangesAtStart = trackedChanges()
const untrackedAtStart = assertNoUntrackedBuildInputs(allChanges(), untrackedBuildFiles())
const runId = `${new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-")}-home-${randomUUID().slice(0, 8)}`
const evidence = await assertPrivateEvidenceDirectory(resolve(process.env.HOME_CAPTURE_EVIDENCE_DIR, runId))
const staged = join(evidence, "images")
const paths = { stdout: join(evidence, "stdout.log"), network: join(evidence, "network.jsonl"), vite: join(evidence, "vite.log"), buildLog: join(evidence, "build.log"), buildFiles: join(evidence, "build-files.json") }
await mkdir(staged, { recursive: true })
await Promise.all([paths.stdout, paths.network, paths.vite, paths.buildLog].map((path) => writeFile(path, "")))

const sources = {}
for (const path of ["site/content/pages.json", "site/scripts/capture-home.mjs", "site/scripts/capture-frame-steps.mjs", "site/scripts/gallery-capture-evidence.mjs", "site/src/gallery.tsx", "site/src/gallery.css", "preview/src/reference/fixture.ts", "preview/src/reference/pages/catalog.ts", "registry/pages/dashboard/strategic-dashboard.tsx"]) {
  sources[path] = sha256(await readFile(path))
}
const manifest = {
  schema: 1, runId, status: "running", startedAt: new Date().toISOString(), completedAt: null,
  head, trackedChangesAtStart, untrackedAtStart, command: [process.execPath, ...process.argv.slice(1)], captureScriptSha256: sha256(await readFile(process.argv[1])), node: process.version,
  build: { command: ["npm", "run", "site:build"], head: null, exitCode: null, outputDigest: null, fileCount: null, servedDigest: null, filesPath: paths.buildFiles },
  localServer: origin, galleryPage: `/flow-design/{locale}/${item.path}/`, pageViewport: { width: 1920, height: 1700, deviceScaleFactor: 1, reducedMotion: "reduce" },
  localMockData: { backend: "existing in-process Reference Application preview at this Git head", sourceHashes: sources, account: `normal form sign-in as ${demoAccounts.flowBusiness}; no external authentication` },
  targets: targets.map(({ file, locale, theme, device, width, height }) => ({ file, locale, theme, device, width, height })),
  items: [], blockedRequests: [], networkFailures: [], pageErrors: [], error: null,
  rightsReview: "separate human review required",
}
function log(message) {
  const line = `${new Date().toISOString()} ${message}`
  appendFileSync(paths.stdout, `${line}\n`)
  console.log(line)
}
function networkEvent(kind, itemId, rawUrl, extra = {}) {
  appendFileSync(paths.network, `${JSON.stringify({ at: new Date().toISOString(), kind, itemId, url: requestPolicy(rawUrl, origin).url, ...extra })}\n`)
}

// Set the managed preview iframe to width x height at 100 %, with the Gallery's device switch and the stage height.
async function setFrame(page, target) {
  const group = page.getByRole("group", { name: target.locale === "ja" ? "画面幅" : "Viewport" })
  await group.getByRole("button", { name: target.device === "desktop" ? "Desktop" : "Mobile", exact: true }).click()
  const size = page.locator(".gallery-viewport-size")
  const read = async () => {
    const match = (await size.innerText()).match(/^(\d+) × (\d+) px · (\d+)%$/)
    if (!match) throw new Error(`Unexpected viewport size text: ${await size.innerText()}`)
    return match.slice(1).map(Number)
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const [width, height, percent] = await read()
    if (width === target.width && height === target.height && percent === 100) {
      // The iframe can start at a fractional position (y = 145.5), and its element screenshot then covers one more row (901).
      // A relative offset of the stage (no transform: the iframe has its own scale transform) moves it to the nearest whole pixel.
      // The page's fonts are loaded first, because a font swap above the stage changes its position.
      const iframe = page.locator(".managed-preview iframe")
      await page.evaluate(async () => { await document.fonts.ready; await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))) })
      let shift = 0
      let box = null
      for (let step = 0; step < 5; step++) {
        box = await iframe.evaluate((element) => { const rect = element.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height } })
        const fraction = box.y - Math.round(box.y)
        if (Math.abs(box.x - Math.round(box.x)) > 0.01) throw new Error(`The iframe starts at a fractional x: ${JSON.stringify(box)}`)
        if (Math.abs(fraction) <= 0.01) break
        shift -= fraction
        await page.evaluate((top) => {
          let style = document.getElementById("home-capture-offset")
          if (!style) { style = document.createElement("style"); style.id = "home-capture-offset"; document.head.append(style) }
          style.textContent = `.gallery-stage { position: relative; top: ${top}px; }`
        }, shift)
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      }
      if (Math.abs(box.y - Math.round(box.y)) > 0.01 || box.width !== target.width || box.height !== target.height) throw new Error(`The iframe is not on whole pixels: ${JSON.stringify(box)}`)
      return { width, height, percent, attempts: attempt, stageShift: shift, iframeBox: box }
    }
    if (width !== target.width || percent !== 100) throw new Error(`The Gallery shows ${width} px at ${percent}% for ${target.device}; expected ${target.width} px at 100%`)
    const stage = await page.locator(".gallery-stage").evaluate((element) => element.getBoundingClientRect().height)
    await page.evaluate((px) => {
      let style = document.getElementById("home-capture-stage")
      if (!style) { style = document.createElement("style"); style.id = "home-capture-stage"; document.head.append(style) }
      style.textContent = `.gallery-stage { height: ${px}px !important; }`
    }, stage + (target.height - height))
    await page.waitForFunction((previous) => document.querySelector(".gallery-viewport-size")?.textContent !== previous, `${width} × ${height} px · ${percent}%`, { timeout: 5_000 }).catch(() => {})
  }
  throw new Error(`Could not set the frame to ${target.width} × ${target.height}: ${(await read()).join(" ")}`)
}

let server
let browser
let currentId = null
try {
  if (trackedChangesAtStart.length) throw new Error("Tracked source changes prevent a fixed-commit capture; see trackedChangesAtStart in manifest")
  log(`Start Home capture: head=${head} targets=${targets.length} evidence=${evidence}`)
  await rm("site/dist", { recursive: true, force: true })
  const build = spawn("npm", ["run", "site:build"], { env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}` }, stdio: ["ignore", "pipe", "pipe"] })
  for (const stream of [build.stdout, build.stderr]) stream.on("data", (data) => appendFileSync(paths.buildLog, data))
  manifest.build.exitCode = await new Promise((done, reject) => { build.once("error", reject); build.once("close", done) })
  if (manifest.build.exitCode !== 0) throw new Error(`Site build exited ${manifest.build.exitCode}; see ${paths.buildLog}`)
  manifest.build.head = git("rev-parse", "HEAD")
  if (trackedChanges().length) throw new Error("Site build changed tracked source files")
  assertNoUntrackedBuildInputs(allChanges(), untrackedBuildFiles())
  const built = await digestDirectory("site/dist")
  Object.assign(manifest.build, { outputDigest: built.digest, fileCount: built.fileCount })
  await writeFile(paths.buildFiles, `${JSON.stringify(built.files, null, 2)}\n`)
  assertBuildIdentity(head, manifest.build.head, manifest.build.head, built.digest, built.digest)
  log(`Built site: head=${manifest.build.head} files=${built.fileCount} digest=${built.digest}`)

  server = spawn("./node_modules/.bin/vite", ["preview", "--config", "site/vite.config.ts", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: ["ignore", "pipe", "pipe"] })
  let serverError = null
  server.on("error", (error) => { serverError = error })
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (data) => appendFileSync(paths.vite, data))
  let ready = false
  for (let attempt = 0; attempt < 80 && !ready; attempt++) {
    if (serverError) throw serverError
    if (server.exitCode !== null) throw new Error(`Site server exited ${server.exitCode}; see ${paths.vite}`)
    try { ready = (await fetch(`${origin}/flow-design/ja/gallery/`)).ok } catch { /* Starting. */ }
    if (!ready) await new Promise((wait) => setTimeout(wait, 250))
  }
  if (!ready) throw new Error(`Site server did not start; see ${paths.vite}`)

  browser = await chromium.launch()
  let nextRequestId = 0
  for (const target of targets) {
    currentId = target.file
    const entry = { ...target, detailUrl: `/flow-design/${target.locale}/${item.path}/`, frame: null, screen: null, image: null, status: "loading", error: null }
    manifest.items.push(entry)
    const context = await browser.newContext({ viewport: manifest.pageViewport, deviceScaleFactor: 1, reducedMotion: "reduce", serviceWorkers: "block", colorScheme: target.theme })
    await context.addInitScript((theme) => { try { localStorage.setItem("flow-design-theme", theme) } catch { /* Storage blocked. */ } }, target.theme)
    const page = await context.newPage()
    const identities = new WeakMap()
    const identity = (request) => { if (!identities.has(request)) identities.set(request, { requestId: ++nextRequestId, itemId: currentId }); return identities.get(request) }
    await page.route("**/*", async (route) => {
      const request = route.request()
      const owner = identity(request)
      const policy = requestPolicy(request.url(), origin)
      if (!policy.blocked) return route.continue()
      manifest.blockedRequests.push({ ...owner, url: policy.url, reason: policy.reason })
      networkEvent("blocked", owner.itemId, request.url(), { requestId: owner.requestId, reason: policy.reason })
      await route.abort("blockedbyclient")
    })
    await page.routeWebSocket("**/*", async (socket) => {
      const policy = requestPolicy(socket.url(), origin)
      networkEvent("websocket", currentId, socket.url(), { reason: policy.reason })
      if (!policy.blocked) return socket.connectToServer()
      manifest.blockedRequests.push({ itemId: currentId, url: policy.url, reason: policy.reason })
      await socket.close({ code: 1008, reason: "External or unverified asset" })
    })
    page.on("request", (request) => { const owner = identity(request); networkEvent("request", owner.itemId, request.url(), { requestId: owner.requestId, method: request.method(), resourceType: request.resourceType() }) })
    page.on("response", (response) => {
      const owner = identity(response.request())
      networkEvent("response", owner.itemId, response.url(), { requestId: owner.requestId, status: response.status() })
      if (response.status() >= 400) manifest.networkFailures.push({ ...owner, url: requestPolicy(response.url(), origin).url, status: response.status() })
    })
    page.on("requestfailed", (request) => {
      const owner = identity(request)
      const failure = request.failure()?.errorText ?? "unknown failure"
      networkEvent("requestfailed", owner.itemId, request.url(), { requestId: owner.requestId, failure })
      manifest.networkFailures.push({ ...owner, url: requestPolicy(request.url(), origin).url, failure })
    })
    page.on("pageerror", (error) => manifest.pageErrors.push({ itemId: currentId, message: error.message }))
    try {
      await page.goto(`${origin}${entry.detailUrl}`, { waitUntil: "load" })
      await page.locator(".managed-preview[data-status=ready]").waitFor({ timeout: 10_000 })
      await page.locator(".main").evaluate((element) => { element.style.maxWidth = "none" })
      entry.frame = await setFrame(page, target)
      const frame = page.frames().find((candidate) => candidate.url().includes("/flow-design/preview-frame/"))
      if (!frame) throw new Error("Missing managed preview frame")
      const frameState = await frame.evaluate(() => ({ lang: document.documentElement.lang, dark: document.documentElement.classList.contains("dark"), innerWidth, innerHeight }))
      if (frameState.lang !== target.locale) throw new Error(`Preview locale ${frameState.lang}, expected ${target.locale}`)
      if (frameState.dark !== (target.theme === "dark")) throw new Error(`Preview theme dark=${frameState.dark}, expected ${target.theme}`)
      if (frameState.innerWidth !== target.width || frameState.innerHeight !== target.height) throw new Error(`Preview viewport ${frameState.innerWidth} × ${frameState.innerHeight}`)
      Object.assign(entry.frame, { url: requestPolicy(frame.url(), origin).url, ...frameState })
      const { closedNotice, reopen } = await prepareHomeFrame(frame, target.locale)
      if (!reopen || reopen.disabled || reopen.opacity !== "1") throw new Error(`The "Getting started" button is not enabled: ${JSON.stringify(reopen)}`)
      const mrr = frame.getByTestId("strategic-metric-mrr").locator("data")
      const heading = (await frame.locator("h1:visible").first().innerText({ timeout: 10_000 })).trim()
      const signInVisible = await frame.getByTestId("sign-in").isVisible()
      if (!heading || signInVisible) throw new Error(`Unexpected sign-in or missing heading: ${heading}`)
      entry.screen = { heading, closedNotice, gettingStartedButton: reopen, mrrValue: await mrr.getAttribute("value"), mrrText: (await mrr.innerText()).trim(), signInVisible, scrollTop: await frame.evaluate(() => Math.max(document.scrollingElement.scrollTop, ...[...document.querySelectorAll("*")].map((element) => element.scrollTop))) }
      if (entry.screen.mrrValue !== "97430000") throw new Error(`MRR value ${entry.screen.mrrValue}, expected the fixed fixture 97430000`)
      if (manifest.blockedRequests.length || manifest.networkFailures.length || manifest.pageErrors.length) throw new Error("Blocked request, failed request, or page error")
      const finalBox = await page.locator(".managed-preview iframe").evaluate((element) => { const rect = element.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height } })
      if (Math.abs(finalBox.y - Math.round(finalBox.y)) > 0.01 || Math.abs(finalBox.x - Math.round(finalBox.x)) > 0.01) throw new Error(`The iframe moved off whole pixels before the screenshot: ${JSON.stringify(finalBox)}`)
      entry.frame.finalBox = finalBox
      const bytes = await page.locator(".managed-preview iframe").screenshot({ type: "png", animations: "disabled" })
      const dimensions = pngDimensions(bytes)
      if (dimensions.width !== target.width || dimensions.height !== target.height) throw new Error(`PNG is ${dimensions.width} × ${dimensions.height}`)
      await writeFile(join(staged, target.file), bytes)
      entry.image = { path: `images/${target.file}`, sha256: sha256(bytes), bytes: bytes.length, ...dimensions }
      entry.status = "captured"
      log(`Captured ${target.file}: ${dimensions.width}x${dimensions.height} sha256=${entry.image.sha256} heading=${heading} mrr=${entry.screen.mrrText}`)
    } catch (error) {
      entry.status = "failed"
      entry.error = error instanceof Error ? error.message : String(error)
      await page.screenshot({ path: join(evidence, `failed-${target.file}`) }).catch(() => {})
      throw error
    } finally {
      await context.close()
    }
  }
  if (manifest.items.filter((entry) => entry.status === "captured").length !== targets.length) throw new Error("Capture count mismatch")
  const served = await digestDirectory("site/dist")
  manifest.build.servedDigest = served.digest
  assertBuildIdentity(head, manifest.build.head, git("rev-parse", "HEAD"), built.digest, served.digest)
  manifest.status = "success"
  log(`Home capture succeeded: ${targets.length} PNG`)
} catch (error) {
  manifest.status = "failed"
  manifest.error = error instanceof Error ? error.message : String(error)
  log(`Home capture failed: ${manifest.error}`)
  process.exitCode = 1
} finally {
  if (browser) await browser.close().catch(() => {})
  if (server && server.exitCode === null) {
    server.kill("SIGTERM")
    await new Promise((done) => { const timeout = setTimeout(done, 5_000); server.once("close", () => { clearTimeout(timeout); done() }) })
  }
  manifest.completedAt = new Date().toISOString()
  const network = (await readFile(paths.network, "utf8")).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line))
  manifest.networkSummary = { requests: network.filter((event) => event.kind === "request").length, responses: network.filter((event) => event.kind === "response").length,
    http200: network.filter((event) => event.kind === "response" && event.status === 200).length, statuses: [...new Set(network.filter((event) => event.kind === "response").map((event) => event.status))],
    failed: network.filter((event) => event.kind === "requestfailed").length, blocked: network.filter((event) => event.kind === "blocked").length, websocket: network.filter((event) => event.kind === "websocket").length }
  manifest.evidenceFiles = Object.fromEntries(await Promise.all(Object.entries(paths).map(async ([key, path]) => [key, { path, sha256: sha256(await readFile(path)) }])))
  await writeFile(join(evidence, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`manifest ${join(evidence, "manifest.json")} sha256=${sha256(await readFile(join(evidence, "manifest.json")))}`)
}
