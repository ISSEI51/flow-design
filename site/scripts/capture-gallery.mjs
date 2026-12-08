import { execFileSync, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { appendFileSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { chromium } from "@playwright/test"

import { assertBuildIdentity, assertDistinctCaptureImage, assertInitialSetupCapture, assertNoUntrackedBuildInputs, assertPrivateEvidenceDirectory, digestDirectory, jpegDimensions, pngDimensions, requestPolicy, sha256 } from "./gallery-capture-evidence.mjs"

const items = JSON.parse(await readFile("site/content/pages.json", "utf8")).filter((page) => page.gallery)
const locale = process.argv[2] === "en" ? "en" : "ja"
const selected = ["en", "ja"].includes(process.argv[2]) ? process.argv[3] : process.argv[2]
const targets = items.filter((item) => (locale === "ja" || item.gallery.previewId !== "reference-app") && (!selected || item.gallery.previewId === selected))
const port = Number(process.env.GALLERY_CAPTURE_PORT ?? 5199)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid GALLERY_CAPTURE_PORT: ${process.env.GALLERY_CAPTURE_PORT}`)
const origin = `http://127.0.0.1:${port}`
const demoPassword = "flow-demo-2026"
const demoAccounts = { flowBusiness: "hanako.sato@example.com", initialSetup: "aoi.nakamura@example.com" }
const settingsCategories = { "pages-profile-settings": "profile", "pages-organization-settings": "organization", "pages-notification-settings": "notifications" }
const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
const trackedChanges = () => execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], { encoding: "utf8" }).trim().split("\n").filter(Boolean)
const allChanges = () => execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { encoding: "utf8" }).trim()
const untrackedBuildFiles = () => execFileSync("git", ["ls-files", "--others", "--", "site/src", "site/content", "site/public", "site/scripts", "site/index.html", "site/vite.config.ts", "preview/src", "preview/public", "registry", "docs", "scripts"], { encoding: "utf8" }).trim().split("\n").filter(Boolean)
const trackedChangesAtStart = trackedChanges()
const untrackedAtStart = assertNoUntrackedBuildInputs(allChanges(), untrackedBuildFiles())
const runId = `${new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-")}-${locale}-${randomUUID().slice(0, 8)}`
const evidence = await assertPrivateEvidenceDirectory(resolve(process.env.GALLERY_CAPTURE_EVIDENCE_DIR ?? "site/screenshots/gallery-capture-evidence", runId))
const staged = join(evidence, "images")
const stdoutPath = join(evidence, "stdout.log")
const networkPath = join(evidence, "network.jsonl")
const vitePath = join(evidence, "vite.log")
const buildLogPath = join(evidence, "build.log")
const buildFilesPath = join(evidence, "build-files.json")
await mkdir(staged, { recursive: true })
await Promise.all([writeFile(stdoutPath, ""), writeFile(networkPath, ""), writeFile(vitePath, ""), writeFile(buildLogPath, "")])

const sources = {}
for (const path of ["site/content/pages.json", "site/scripts/capture-gallery.mjs", "site/scripts/gallery-capture-evidence.mjs", "preview/src/reference/fixture.ts", "preview/src/reference/pages/catalog.ts"]) {
  sources[path] = sha256(await readFile(path))
}
const englishFeaturePath = "site/public/images/reference-application-dashboard-en.png"
const englishFeatureBytes = locale === "en" ? await readFile(englishFeaturePath) : null
const manifest = {
  schema: 1, runId, status: "running", startedAt: new Date().toISOString(), completedAt: null,
  head, trackedChangesAtStart, untrackedAtStart, command: [process.execPath, ...process.argv.slice(1)], node: process.version,
  build: { command: ["npm", "run", "site:build"], head: null, exitCode: null, outputDigest: null, fileCount: null, filesPath: buildFilesPath },
  localServer: origin, viewport: { width: 1920, height: 900, deviceScaleFactor: 1, reducedMotion: "reduce" },
  localMockData: { backend: "existing in-process Reference Page previews at this Git head", sourceHashes: sources, flowBusiness: `normal form sign-in as ${demoAccounts.flowBusiness}; no external authentication`, initialSetup: `normal form sign-in as ${demoAccounts.initialSetup}; existing no-workspace fixture` },
  targets: { galleryItems: items.length, selected: selected ?? null, expectedCaptured: targets.length, expectedFullJapanese: 21, expectedFullEnglish: 20,
    englishException: locale === "en" ? { previewId: "reference-app", reason: "Existing Website English dashboard PNG is used for the feature card, so no duplicate JPEG is published.", path: englishFeaturePath, sha256: sha256(englishFeatureBytes), dimensions: pngDimensions(englishFeatureBytes) } : null },
  items: [], blockedRequests: [], networkFailures: [], pageErrors: [], error: null,
}
function log(message) {
  const line = `${new Date().toISOString()} ${message}`
  appendFileSync(stdoutPath, `${line}\n`)
  console.log(line)
}
const networkEvents = []
function networkEvent(kind, itemId, rawUrl, extra = {}) {
  const event = { at: new Date().toISOString(), kind, itemId, url: requestPolicy(rawUrl, origin).url, ...extra }
  networkEvents.push(event)
  appendFileSync(networkPath, `${JSON.stringify(event)}\n`)
}

let server
let browser
let currentId = null
const capturedHashes = new Map()
try {
  if (trackedChangesAtStart.length) throw new Error("Tracked source changes prevent a fixed-commit capture; see trackedChangesAtStart in manifest")
  if (!targets.length) throw new Error(`No publishable Gallery item matches ${selected ?? locale}`)
  if (!selected && targets.length !== (locale === "ja" ? 21 : 20)) throw new Error(`Unexpected ${locale} Gallery item count: ${targets.length}`)
  log(`Start Gallery capture: head=${head} locale=${locale} items=${targets.length} evidence=${evidence}`)
  await rm("site/dist", { recursive: true, force: true })
  const build = spawn("npm", ["run", "site:build"], { env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}` }, stdio: ["ignore", "pipe", "pipe"] })
  for (const stream of [build.stdout, build.stderr]) stream.on("data", (data) => appendFileSync(buildLogPath, data))
  manifest.build.exitCode = await new Promise((done, reject) => { build.once("error", reject); build.once("close", done) })
  if (manifest.build.exitCode !== 0) throw new Error(`Site build exited ${manifest.build.exitCode}; see ${buildLogPath}`)
  manifest.build.head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
  if (trackedChanges().length) throw new Error("Site build changed tracked source files")
  assertNoUntrackedBuildInputs(allChanges(), untrackedBuildFiles())
  const built = await digestDirectory("site/dist")
  manifest.build.outputDigest = built.digest
  manifest.build.fileCount = built.fileCount
  await writeFile(buildFilesPath, `${JSON.stringify(built.files, null, 2)}\n`)
  assertBuildIdentity(head, manifest.build.head, manifest.build.head, built.digest, built.digest)
  log(`Built site: head=${manifest.build.head} files=${built.fileCount} digest=${built.digest}`)
  server = spawn("./node_modules/.bin/vite", ["preview", "--config", "site/vite.config.ts", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: ["ignore", "pipe", "pipe"] })
  let serverError = null
  server.on("error", (error) => { serverError = error })
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (data) => appendFileSync(vitePath, data))
  let ready = false
  for (let attempt = 0; attempt < 80; attempt++) {
    if (serverError) throw serverError
    if (server.exitCode !== null) throw new Error(`Site server exited ${server.exitCode}; see ${vitePath}`)
    try { if ((await fetch(`${origin}/flow-design/ja/gallery/`)).ok) { ready = true; break } } catch { /* Starting. */ }
    await new Promise((wait) => setTimeout(wait, 250))
  }
  if (!ready) throw new Error(`Site server did not start; see ${vitePath}`)

  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1920, height: 900 }, deviceScaleFactor: 1, reducedMotion: "reduce", serviceWorkers: "block" })
  const identities = new WeakMap()
  let nextRequestId = 0
  const identity = (request) => {
    if (!identities.has(request)) identities.set(request, { requestId: ++nextRequestId, itemId: currentId })
    return identities.get(request)
  }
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
  page.on("request", (request) => {
    const owner = identity(request)
    networkEvent("request", owner.itemId, request.url(), { requestId: owner.requestId, method: request.method(), resourceType: request.resourceType() })
  })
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

  for (const item of targets) {
    const id = item.gallery.previewId
    currentId = id
    const entry = { previewId: id, detailUrl: `/flow-design/${locale}/${item.path}/`, frameUrl: null, status: "loading", screen: null, image: null, network: null, error: null }
    manifest.items.push(entry)
    try {
      await page.goto(`${origin}${entry.detailUrl}`, { waitUntil: "load" })
      await page.locator(".managed-preview[data-status=ready]").waitFor({ timeout: 10_000 })
      await page.locator(".main").evaluate((element) => { element.style.maxWidth = "none" })
      const frame = page.frames().find((candidate) => candidate.url().includes("/flow-design/preview-frame/"))
      if (!frame) throw new Error(`Missing managed preview frame for ${id}`)
      entry.frameUrl = requestPolicy(frame.url(), origin).url
      const frameLocale = await frame.locator("html").getAttribute("lang")
      if (frameLocale !== locale) throw new Error(`Preview locale mismatch for ${id}: expected ${locale}, received ${frameLocale}`)
      if (id === "reference-app") {
        await frame.waitForFunction(() => window.__fdReference !== undefined)
        await frame.getByTestId("sign-in-email").fill(demoAccounts.flowBusiness)
        await frame.getByTestId("sign-in-password").fill(demoPassword)
        await frame.getByTestId("sign-in-submit").click()
        await frame.getByTestId("app-shell").waitFor({ state: "visible", timeout: 10_000 })
        await frame.getByTestId("strategic-metric-mrr").locator("data").waitFor({ state: "visible", timeout: 10_000 })
      }
      if (id === "pages-initial-setup") {
        // The published preview starts signed out. Use its normal form and the existing no-workspace account.
        await frame.waitForFunction(() => window.__fdReference !== undefined)
        await frame.getByTestId("sign-in-email").fill(demoAccounts.initialSetup)
        await frame.getByTestId("sign-in-password").fill(demoPassword)
        await frame.getByTestId("sign-in-submit").click()
        await frame.getByTestId("initial-setup").waitFor({ state: "visible", timeout: 10_000 })
        await frame.getByTestId("initial-setup-name").waitFor({ state: "visible", timeout: 10_000 })
      }
      await frame.locator('[aria-busy="true"]').first().waitFor({ state: "hidden", timeout: 10_000 })
      await frame.evaluate(async () => { await document.fonts.ready; await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))) })
      const heading = (await frame.locator("h1:visible").first().innerText({ timeout: 10_000 })).trim()
      const signInVisible = await frame.getByTestId("sign-in").isVisible()
      if (!heading || (id !== "pages-sign-in" && signInVisible)) throw new Error(`Unexpected sign-in or missing Page heading for ${id}`)
      entry.screen = { heading, signInVisible }
      const expectedCategory = settingsCategories[id]
      if (expectedCategory) {
        const category = await frame.locator('[data-slot="settings-page"]').getAttribute("data-category")
        const categoryHeading = (await frame.locator("[data-settings-heading]").innerText()).trim()
        if (category !== expectedCategory || !categoryHeading) throw new Error(`Unexpected Settings category for ${id}: ${category}`)
        entry.screen = { ...entry.screen, category, categoryHeading }
      }
      if (id === "pages-initial-setup") {
        const session = await frame.evaluate(async () => {
          const current = await window.__fdReference?.api.auth.session()
          return current ? { userId: current.userId, needsSetup: current.needsSetup } : null
        })
        const nameFieldVisible = await frame.getByTestId("initial-setup-name").isVisible()
        assertInitialSetupCapture(locale, { heading, nameFieldVisible, signInVisible, userId: session?.userId, needsSetup: session?.needsSetup })
        entry.screen = { ...entry.screen, nameFieldVisible, userId: session?.userId, needsSetup: session?.needsSetup }
        if (locale === "en") {
          const stepper = frame.getByTestId("initial-setup-stepper")
          const toggle = stepper.getByRole("button", { name: "All steps" })
          const listId = await toggle.getAttribute("aria-controls")
          const position = (await stepper.locator('[data-slot="stepper-current"] > span').first().innerText()).trim()
          const currentNamed = (await stepper.locator('[data-slot="stepper-current"] .sr-only').textContent())?.trim()
          if (!listId || position !== "Step 1 of 2" || currentNamed !== "Current step: Create organization" || await toggle.getAttribute("aria-expanded") !== "false") throw new Error("English Initial Setup stepper is not at the closed organization step")
          await toggle.click()
          const list = stepper.locator(`[id="${listId}"]`)
          const currentStep = (await list.locator('li[aria-current="step"]').textContent())?.trim() ?? ""
          const upcomingStep = (await list.locator('li[data-status="upcoming"]').textContent())?.trim() ?? ""
          if (await toggle.getAttribute("aria-expanded") !== "true" || !await list.isVisible() || !currentStep.includes("Create organization") || !currentStep.includes("(Current step)") || !upcomingStep.includes("Region and fiscal year (optional)") || !upcomingStep.includes("(Not complete)")) throw new Error("English Initial Setup expanded steps or screen-reader states are incorrect")
          const expandedBytes = await page.locator(".managed-preview iframe").screenshot({ type: "png", animations: "disabled" })
          const expandedImage = { path: "initial-setup-stepper-expanded-en.png", sha256: sha256(expandedBytes), dimensions: pngDimensions(expandedBytes) }
          await writeFile(join(evidence, expandedImage.path), expandedBytes)
          await toggle.click()
          if (await toggle.getAttribute("aria-expanded") !== "false" || await list.isVisible()) throw new Error("English Initial Setup stepper did not close before JPEG capture")
          entry.screen.stepper = { position, currentNamed, currentStep, upcomingStep, expandedImage }
        }
      }
      if (manifest.blockedRequests.length || manifest.networkFailures.length || manifest.pageErrors.length) throw new Error(`Blocked request, failed request, or page error during ${id}`)
      const bytes = await page.locator(".managed-preview iframe").screenshot({ type: "jpeg", quality: 78, animations: "disabled" })
      const dimensions = jpegDimensions(bytes)
      if (dimensions.width !== 1440 || dimensions.height <= 0) throw new Error(`Unexpected image dimensions for ${id}: ${JSON.stringify(dimensions)}`)
      if (manifest.blockedRequests.length || manifest.networkFailures.length || manifest.pageErrors.length) throw new Error(`Blocked request, failed request, or page error during ${id}`)
      assertDistinctCaptureImage(capturedHashes, locale, id, sha256(bytes))
      const filename = `${id}${locale === "en" ? "-en" : ""}.jpg`
      await writeFile(join(staged, filename), bytes)
      entry.image = { path: `images/${filename}`, intendedPublicPath: `site/public/gallery-images/${filename}`, dimensions, bytes: bytes.length, sha256: sha256(bytes) }
      entry.status = "captured"
      log(`Captured ${id} (${locale}) ${dimensions.width}x${dimensions.height} sha256=${entry.image.sha256}`)
    } catch (error) {
      entry.status = "failed"
      entry.error = error instanceof Error ? error.message : String(error)
      throw error
    }
  }
  if (manifest.items.filter((item) => item.status === "captured").length !== targets.length) throw new Error("Capture count mismatch")
  if (manifest.blockedRequests.length || manifest.networkFailures.length || manifest.pageErrors.length) throw new Error("Blocked request, failed request, or page error in Gallery capture")
  const currentHead = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
  if (trackedChanges().length) throw new Error("Tracked source files changed during capture")
  assertNoUntrackedBuildInputs(allChanges(), untrackedBuildFiles())
  const served = await digestDirectory("site/dist")
  assertBuildIdentity(head, manifest.build.head, currentHead, built.digest, served.digest)
  manifest.build.servedDigest = served.digest
  manifest.status = "success"
  log(`Completed isolated Gallery capture: ${targets.length} images; English feature exception=${locale === "en" ? 1 : 0}`)
  await page.close()
} catch (error) {
  manifest.status = "failed"
  manifest.error = error instanceof Error ? error.message : String(error)
  log(`Gallery capture failed: ${manifest.error}`)
  throw error
} finally {
  await browser?.close()
  if (server && server.exitCode === null) {
    server.kill("SIGTERM")
    await new Promise((done) => {
      const timeout = setTimeout(done, 3_000)
      server.once("close", () => { clearTimeout(timeout); done() })
    })
  }
  for (const item of manifest.items) {
    const events = networkEvents.filter((event) => event.itemId === item.previewId)
    item.network = { requests: events.filter((event) => event.kind === "request").length, responses: events.filter((event) => event.kind === "response").length,
      failed: events.filter((event) => event.kind === "requestfailed").length, httpErrors: events.filter((event) => event.kind === "response" && event.status >= 400).length,
      blocked: events.filter((event) => event.kind === "blocked").length }
  }
  manifest.completedAt = new Date().toISOString()
  manifest.evidenceFiles = { stdout: { path: stdoutPath, sha256: sha256(await readFile(stdoutPath)) }, network: { path: networkPath, sha256: sha256(await readFile(networkPath)) }, vite: { path: vitePath, sha256: sha256(await readFile(vitePath)) }, buildLog: { path: buildLogPath, sha256: sha256(await readFile(buildLogPath)) }, buildFiles: manifest.build.outputDigest ? { path: buildFilesPath, sha256: sha256(await readFile(buildFilesPath)) } : null }
  await writeFile(join(evidence, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`)
}
