import { execFileSync, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { appendFileSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { chromium } from "@playwright/test"

import { assertBuildIdentity, assertDateFieldFormat, assertDistinctCaptureImage, assertInitialSetupCapture, assertNoUntrackedBuildInputs, assertPrivateEvidenceDirectory, digestDirectory, galleryBlankShare, galleryCardImage, galleryCutThrough, galleryFrameCandidates, galleryFrameCut, galleryFrameHeight, galleryImageHeight, jpegDimensions, pngDimensions, requestPolicy, sha256 } from "./gallery-capture-evidence.mjs"
import { captureBrowserOptions, contractRegistrationFromCustomer, demoAccounts, prepareGalleryItem, shownDate } from "./capture-frame-steps.mjs"

const items = JSON.parse(await readFile("site/content/pages.json", "utf8")).filter((page) => page.gallery)
const locale = process.argv[2] === "en" ? "en" : "ja"
const selected = ["en", "ja"].includes(process.argv[2]) ? process.argv[3] : process.argv[2]
const targets = items.filter((item) => (locale === "ja" || item.gallery.previewId !== "reference-app") && (!selected || item.gallery.previewId === selected))
const port = Number(process.env.GALLERY_CAPTURE_PORT ?? 5199)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid GALLERY_CAPTURE_PORT: ${process.env.GALLERY_CAPTURE_PORT}`)
const origin = `http://127.0.0.1:${port}`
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
for (const path of ["site/content/pages.json", "site/scripts/capture-gallery.mjs", "site/scripts/capture-frame-steps.mjs", "site/scripts/gallery-capture-evidence.mjs", "preview/src/reference/fixture.ts", "preview/src/reference/pages/catalog.ts"]) {
  sources[path] = sha256(await readFile(path))
}
const englishFeaturePath = "site/public/images/reference-application-dashboard-en.png"
const englishFeatureBytes = locale === "en" ? await readFile(englishFeaturePath) : null
const manifest = {
  schema: 1, runId, status: "running", startedAt: new Date().toISOString(), completedAt: null,
  head, trackedChangesAtStart, untrackedAtStart, command: [process.execPath, ...process.argv.slice(1)], node: process.version,
  build: { command: ["npm", "run", "site:build"], head: null, exitCode: null, outputDigest: null, fileCount: null, filesPath: buildFilesPath },
  localServer: origin, browser: { launch: captureBrowserOptions(locale), version: null }, viewport: { width: 1920, height: 900, deviceScaleFactor: 1, reducedMotion: "reduce" },
  listingFrame: { cardAspect: "16:10", cardHeight: Math.floor(1440 / 1.6), maxFrameHeight: 1020, retryBlankShare: 0.2, acceptBlankShare: 0.1, minimumGain: 0.05, step: 10, jpegQuality: 78 },
  localMockData: { backend: "existing in-process Reference Page previews at this Git head", sourceHashes: sources, flowBusiness: `normal form sign-in as ${demoAccounts.flowBusiness}; no external authentication`, initialSetup: "opened signed in as the existing no-workspace fixture (site/src/initial-setup-demo.tsx)", contractRegistration: `opened from a customer: frame hash ${contractRegistrationFromCustomer}`, recordCreate: "contacts and notes section opened (record-create-show-details)", import: "sample file (fictional data) chosen, then Next: column mapping step" },
  targets: { galleryItems: items.length, selected: selected ?? null, expectedCaptured: targets.length, expectedFullJapanese: 21, expectedFullEnglish: 20,
    englishException: locale === "en" ? { previewId: "reference-app", reason: "Existing Website English dashboard PNG is used for the feature card, so no duplicate JPEG is published.", path: englishFeaturePath, sha256: sha256(englishFeatureBytes), dimensions: pngDimensions(englishFeatureBytes) } : null },
  items: [], blockedRequests: [], networkFailures: [], pageErrors: [], error: null,
}
function log(message) {
  const line = `${new Date().toISOString()} ${message}`
  appendFileSync(stdoutPath, `${line}\n`)
  console.log(line)
}
// Framing of the listing image. The image is the managed frame (1440 wide). A scrolled area whose bottom edge is the frame's bottom edge
// (the document, or an inner scroll container such as the AppShell main region) usually cuts its content there, often in the middle of
// a row. galleryFrameCut finds the lowest clean line in each such area, and the content of the area below that line is hidden
// (visibility: hidden; the layout does not change). Fixed and sticky elements and other areas (side panels) are not changed.
// When the line leaves more than 20% of the image blank (it is above a section with a chart or a table that the frame cuts), taller
// frames are tried, 10px at a time, up to 1020px (the tallest frame the stage gives); see galleryFrameHeight. The frame grows with the
// capture page's height, as in a taller window. The Gallery card is 16:10 and covers its box with the image (gallery.css), so an image
// shorter than 1440x900 loses its right side on the card. The frame therefore starts at the card's height (900px), not at the stage's
// default height at a 900px capture page (755px); a taller frame is scaled down to 900px and the right edge is filled with the Page's
// background (galleryCardImage). Every listing image is 1440x900. The heights tried, their blank shares, the scaling, the lines and
// the hidden counts are recorded in the manifest.
async function frameAreas(frame) {
  return frame.evaluate(() => {
    for (const marked of document.querySelectorAll("[data-gallery-frame-area]")) marked.removeAttribute("data-gallery-frame-area")
    const viewportHeight = window.innerHeight
    const visible = (element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    const pinned = (element) => { for (let node = element; node; node = node.parentElement) { const position = getComputedStyle(node).position; if (position === "fixed" || position === "sticky") return true } return false }
    const areas = []
    const root = document.scrollingElement
    if (root.scrollHeight > viewportHeight + 1) areas.push({ element: root, label: "document", top: 0, bottom: viewportHeight })
    for (const element of document.body.querySelectorAll("*")) {
      if (!/(auto|scroll)/.test(getComputedStyle(element).overflowY) || element.scrollHeight <= element.clientHeight + 1) continue
      const rect = element.getBoundingClientRect()
      const bottom = rect.top + element.clientTop + element.clientHeight
      // Only an area cut by the frame's bottom edge; a scroll container inside the Page (a list, a table) keeps its own edge
      if (rect.width < 320 || rect.height < 240 || bottom < viewportHeight - 2 || rect.top >= viewportHeight || !visible(element)) continue
      const slot = element.getAttribute("data-slot")
      areas.push({ element, label: `${element.tagName.toLowerCase()}${slot ? `[data-slot=${slot}]` : ""}`, top: Math.max(0, rect.top + element.clientTop), bottom: Math.min(viewportHeight, bottom) })
    }
    // The preview's verification controls (「検証用の操作」, [data-testid="reference-verify"]) are not part of the Page. An area that holds
    // them ends above them, as at a bottom bar, so the line is drawn above them and they are hidden with the content below it. A Page
    // that does not scroll gets a document area for this. The blank share still counts the image down to the area's previous bottom
    // (blankBottom): the hidden controls leave that part of the image empty, so a taller frame is not chosen to show them
    for (const controls of document.querySelectorAll('[data-testid="reference-verify"]')) {
      const rect = controls.getBoundingClientRect()
      if (!visible(controls) || rect.height === 0 || rect.top >= viewportHeight) continue
      const owners = areas.filter((area) => area.element === root || area.element.contains(controls))
      let owner = owners.find((area) => !owners.some((other) => other !== area && area.element.contains(other.element)))
      if (!owner) {
        owner = { element: root, label: "document", top: 0, bottom: viewportHeight }
        areas.push(owner)
      }
      if (rect.top >= owner.bottom) continue
      owner.blankBottom = owner.bottom
      owner.bottom = Math.max(owner.top, rect.top)
      owner.endsAbove = "verification-controls"
    }
    // The visible bottom of an area: a sticky or fixed bar at its bottom edge (a form's action bar) covers the content behind it, so
    // the area ends at the bar's top. Bars that start in the upper part of the area (a header) are not counted
    const bars = [...document.body.querySelectorAll("*")].filter((element) => { const position = getComputedStyle(element).position; return (position === "sticky" || position === "fixed") && visible(element) })
    for (const area of areas) {
      const box = area.element === root ? { left: 0, right: window.innerWidth } : area.element.getBoundingClientRect()
      for (const bar of bars) {
        if (area.element !== root && !area.element.contains(bar)) continue
        const rect = bar.getBoundingClientRect()
        const overlap = Math.min(rect.right, box.right) - Math.max(rect.left, box.left)
        if (rect.height < 8 || overlap < 200 || rect.top <= area.top + (area.bottom - area.top) / 2 || rect.top >= area.bottom || rect.bottom < area.bottom - 2) continue
        const slot = bar.getAttribute("data-slot")
        area.bottom = rect.top
        area.coveredBy = `${bar.tagName.toLowerCase()}${slot ? `[data-slot=${slot}]` : ""}`
      }
    }
    areas.forEach((area, index) => area.element.setAttribute("data-gallery-frame-area", String(index)))
    const graphics = new Set(["img", "svg", "canvas", "video", "picture"])
    const controls = new Set(["input", "select", "textarea", "button", "progress", "meter"])
    const controlRoles = new Set(["button", "checkbox", "combobox", "meter", "progressbar", "radio", "slider", "switch"])
    const transparent = (color) => color === "transparent" || /(,|\/)\s*0\)$/.test(color)
    return areas.map((area, index) => {
      const scope = area.element === root ? document.body : area.element
      const owned = (element) => element.closest("[data-gallery-frame-area]") === area.element && !pinned(element)
      const near = (rect) => rect.width >= 2 && rect.height >= 2 && rect.bottom > area.top && rect.top < area.bottom + 400
      const atoms = []
      const sections = []
      for (const element of scope.querySelectorAll("*")) {
        if (!owned(element) || !visible(element)) continue
        const rect = element.getBoundingClientRect()
        if (!near(rect)) continue
        const tag = element.tagName.toLowerCase()
        const role = element.getAttribute("role")
        const innerSvg = element instanceof SVGElement && element.ownerSVGElement
        let kind = null
        // A row: a table row, role=row, or an item of Import's column mapping (registry/patterns/import-review.tsx: one <li> per file
        // column, with a line between the items), so that a line between two mapping rows is a row boundary
        if (tag === "tr" || role === "row" || (tag === "li" && element.parentElement?.matches('[data-slot="column-mapping"]'))) kind = "row"
        else if ((graphics.has(tag) && !innerSvg) || role === "img") kind = "graphic"
        else if (element instanceof SVGElement) continue
        else if ((controls.has(tag) && element.getAttribute("type") !== "hidden") || controlRoles.has(role)) kind = "control"
        else if (rect.height <= 220) {
          const style = getComputedStyle(element)
          const border = ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== "none" && !transparent(style[`border${side}Color`]))
          if (border || !transparent(style.backgroundColor) || style.boxShadow !== "none") kind = "box"
        }
        if (kind) atoms.push({ top: rect.top, bottom: rect.bottom, kind, name: `${tag}${element.getAttribute("data-slot") ? `[data-slot=${element.getAttribute("data-slot")}]` : ""}` })
        if (element.matches("section, article, fieldset, [role=region], [data-slot=analysis-region]")) {
          const heading = [...element.querySelectorAll("h1, h2, h3, h4, h5, h6, [role=heading]")].find((candidate) => visible(candidate) && candidate.getBoundingClientRect().height > 0)
          sections.push({ top: rect.top, bottom: rect.bottom, headingBottom: heading ? heading.getBoundingClientRect().bottom : null })
        }
      }
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement
        if (!/\S/.test(node.textContent ?? "") || !parent || !owned(parent) || !visible(parent)) continue
        range.selectNodeContents(node)
        for (const rect of range.getClientRects()) if (near(rect)) atoms.push({ top: rect.top, bottom: rect.bottom, kind: "text" })
      }
      return { index, label: area.label, top: area.top, bottom: area.bottom, blankBottom: area.blankBottom ?? null, coveredBy: area.coveredBy ?? null, endsAbove: area.endsAbove ?? null, atoms, sections }
    })
  })
}

async function hideBelowCuts(frame, cuts) {
  return frame.evaluate(async (lines) => {
    const pinned = (element) => { for (let node = element; node; node = node.parentElement) { const position = getComputedStyle(node).position; if (position === "fixed" || position === "sticky") return true } return false }
    const result = []
    for (const { index, cut } of lines) {
      const area = document.querySelector(`[data-gallery-frame-area="${index}"]`)
      const scope = area === document.documentElement ? document.body : area
      const owned = (element) => element.closest("[data-gallery-frame-area]") === area && !pinned(element)
      const below = []
      for (const element of scope.querySelectorAll("*")) {
        if (!owned(element)) continue
        const rect = element.getBoundingClientRect()
        if ((rect.width > 0 || rect.height > 0) && rect.top >= cut - 0.5) below.push(element)
      }
      for (const element of below) element.style.setProperty("visibility", "hidden", "important")
      const hiddenSet = new Set(below)
      // Text directly inside an element that starts above the line
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
      const texts = []
      const range = document.createRange()
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement
        if (!/\S/.test(node.textContent ?? "") || !parent || !owned(parent) || hiddenSet.has(parent)) continue
        range.selectNodeContents(node)
        const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0)
        if (rects.length && rects.every((rect) => rect.top >= cut - 0.5)) texts.push(node)
      }
      for (const node of texts) {
        const wrapper = document.createElement("span")
        wrapper.style.setProperty("visibility", "hidden", "important")
        node.replaceWith(wrapper)
        wrapper.append(node)
      }
      result.push({ index, hiddenElements: below.length, hiddenTextNodes: texts.length })
    }
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    return result
  }, cuts)
}

const round = (value) => Math.round(value * 100) / 100
async function measureFraming(frame) {
  const areas = await frameAreas(frame)
  return areas.map((area) => {
    const { cut, changed, fallback, steps } = galleryFrameCut({ top: area.top, bottom: area.bottom }, area.atoms, area.sections)
    const through = galleryCutThrough(cut, area.atoms).map((atom) => ({ kind: atom.kind, name: atom.name, top: round(atom.top), bottom: round(atom.bottom) }))
    return { index: area.index, area: area.label, top: round(area.top), bottom: round(area.bottom), ...(area.blankBottom === null ? {} : { blankBottom: round(area.blankBottom) }), coveredBy: area.coveredBy, ...(area.endsAbove === null ? {} : { endsAbove: area.endsAbove }), cut: round(cut), changed, fallback, steps: steps.map((step) => ({ at: round(step.at), reason: step.reason })), atoms: area.atoms.length, sections: area.sections.length, ...(through.length ? { cutsThrough: through } : {}) }
  })
}

// The frame height follows the stage, whose height follows the capture page's height (gallery.css); the page height is changed by the
// difference and checked against the iframe and the frame's own window. Heights here are image heights (galleryImageHeight).
async function setImageHeight(page, frame, base, height) {
  const iframe = page.locator(".managed-preview iframe")
  let viewportHeight = base.viewportHeight + (height - base.imageHeight)
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.setViewportSize({ width: 1920, height: viewportHeight })
    await page.waitForFunction((target) => Math.abs(document.querySelector(".managed-preview iframe").getBoundingClientRect().height - target) < 0.5, height - base.outside, { timeout: 2_000 }).catch(() => {})
    const actual = galleryImageHeight(await iframe.boundingBox())
    if (actual === height) break
    viewportHeight += height - actual
  }
  const box = await iframe.boundingBox()
  if (galleryImageHeight(box) !== height) throw new Error(`The managed frame did not reach an image height of ${height}px (${JSON.stringify(box)})`)
  await frame.waitForFunction((inner) => window.innerHeight === inner, Math.round(box.height) - base.chrome, { timeout: 5_000 })
  await frame.evaluate(async () => { await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))) })
}

async function frameListingImage(page, frame) {
  const { listingFrame } = manifest
  const box = await page.locator(".managed-preview iframe").boundingBox()
  const imageHeight = galleryImageHeight(box)
  const base = { viewportHeight: page.viewportSize().height, imageHeight, outside: imageHeight - Math.round(box.height), chrome: Math.round(box.height) - await frame.evaluate(() => window.innerHeight) }
  const startHeight = Math.max(imageHeight, listingFrame.cardHeight)
  if (startHeight !== imageHeight) await setImageHeight(page, frame, base, startHeight)
  const tried = [{ height: startHeight, framing: await measureFraming(frame) }]
  tried[0].blank = galleryBlankShare(tried[0].framing, startHeight)
  if (tried[0].blank > listingFrame.retryBlankShare) {
    for (const height of galleryFrameCandidates(startHeight, listingFrame.maxFrameHeight, { step: listingFrame.step })) {
      await setImageHeight(page, frame, base, height)
      const framing = await measureFraming(frame)
      tried.push({ height, framing, blank: galleryBlankShare(framing, height) })
      if (tried.at(-1).blank <= listingFrame.acceptBlankShare) break
    }
  }
  const chosen = galleryFrameHeight(tried, { retry: listingFrame.retryBlankShare, accept: listingFrame.acceptBlankShare, minimumGain: listingFrame.minimumGain })
  if (tried.at(-1).height !== chosen.height) await setImageHeight(page, frame, base, chosen.height)
  // Measured again at the chosen height: it marks the areas that hideBelowCuts uses
  const framing = await measureFraming(frame)
  // An area kept as it is ends at its bottom edge; the run fails when that edge cuts a row or a control
  const cutAreas = framing.filter((entry) => entry.cutsThrough)
  if (cutAreas.length) throw new Error(`The listing image of ${currentId} (${locale}, ${chosen.height}px) ends inside content: ${cutAreas.map((entry) => `${entry.area} at y ${entry.cut} cuts ${entry.cutsThrough.map((atom) => `${atom.kind} ${JSON.stringify(atom.name)} (${atom.top}-${atom.bottom})`).join(", ")}`).join("; ")}`)
  const hidden = await hideBelowCuts(frame, framing.filter((entry) => entry.changed).map(({ index, cut }) => ({ index, cut })))
  return {
    defaultHeight: imageHeight, startHeight, imageHeight: chosen.height, reason: chosen.reason, blank: round(galleryBlankShare(framing, chosen.height)),
    iframe: { top: round(box.y), height: round(box.height), outsideRows: base.outside, frameChrome: base.chrome },
    tried: tried.map((entry) => ({ height: entry.height, blank: round(entry.blank) })),
    areas: framing.map((entry) => ({ ...entry, ...(hidden.find((item) => item.index === entry.index) ?? { hiddenElements: 0, hiddenTextNodes: 0 }) })),
  }
}

// A frame taller than the card's shape: its PNG screenshot is scaled down in a separate blank page (no network) and encoded as JPEG
let scaler = null
async function cardImageBytes(page, frame) {
  const iframe = page.locator(".managed-preview iframe")
  const shot = { type: "jpeg", quality: manifest.listingFrame.jpegQuality, animations: "disabled" }
  const box = await iframe.boundingBox()
  const card = galleryCardImage(1440, galleryImageHeight(box))
  if (!card.scaled) return { bytes: await iframe.screenshot(shot), card }
  const png = await iframe.screenshot({ type: "png", animations: "disabled" })
  const source = pngDimensions(png)
  if (source.width !== 1440 || source.height !== galleryImageHeight(box)) throw new Error(`Unexpected frame screenshot ${JSON.stringify(source)}`)
  const background = await frame.evaluate(() => {
    const transparent = (color) => color === "transparent" || /(,|\/)\s*0\)$/.test(color)
    const html = getComputedStyle(document.documentElement).backgroundColor
    const body = getComputedStyle(document.body).backgroundColor
    return !transparent(html) ? html : !transparent(body) ? body : "rgb(255, 255, 255)"
  })
  scaler ??= await browser.newPage({ viewport: { width: 320, height: 240 }, deviceScaleFactor: 1 })
  const dataUrl = await scaler.evaluate(async ({ url, card, background, quality }) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement("canvas")
    canvas.width = card.width
    canvas.height = card.height
    const context = canvas.getContext("2d")
    context.fillStyle = background
    context.fillRect(0, 0, card.width, card.height)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = "high"
    context.drawImage(image, 0, 0, card.contentWidth, card.height)
    return canvas.toDataURL("image/jpeg", quality / 100)
  }, { url: `data:image/png;base64,${png.toString("base64")}`, card, background, quality: manifest.listingFrame.jpegQuality })
  return { bytes: Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"), card: { ...card, background, frameScreenshot: { dimensions: source, sha256: sha256(png) } } }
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

  // The Japanese run uses full Chromium, so that a native date field shows the Japanese format; the English run uses the headless
  // shell (capture-frame-steps.mjs: captureBrowserOptions)
  browser = await chromium.launch(captureBrowserOptions(locale))
  manifest.browser.version = browser.version()
  log(`Browser: ${JSON.stringify(manifest.browser)}`)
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
      await page.setViewportSize({ width: 1920, height: 900 })
      await page.goto(`${origin}${entry.detailUrl}`, { waitUntil: "load" })
      await page.locator(".managed-preview[data-status=ready]").waitFor({ timeout: 10_000 })
      await page.locator(".main").evaluate((element) => { element.style.maxWidth = "none" })
      const frame = page.frames().find((candidate) => candidate.url().includes("/flow-design/preview-frame/"))
      if (!frame) throw new Error(`Missing managed preview frame for ${id}`)
      entry.frameUrl = requestPolicy(frame.url(), origin).url
      const frameLocale = await frame.locator("html").getAttribute("lang")
      if (frameLocale !== locale) throw new Error(`Preview locale mismatch for ${id}: expected ${locale}, received ${frameLocale}`)
      const iframe = page.locator(".managed-preview iframe")
      const frameTop = (await iframe.boundingBox()).y
      // Sign-in for the Reference Application and Initial Setup, and Multi-step Registration opened from a customer (capture-frame-steps.mjs)
      const itemState = await prepareGalleryItem(frame, id)
      await frame.locator('[aria-busy="true"]').first().waitFor({ state: "hidden", timeout: 10_000 })
      // Pending checks end before the capture: no save blocker notice reads 「…を確認しています」 / "Checking …" for 1.5 s in a row
      // (Record Edit checks the loaded company name when it opens, after a 400 ms pause), so a listing image does not show that
      // transient state. Spinners are not waited for: a running job in Operational Dashboard is content
      await frame.waitForFunction(() => {
        const checking = [...document.querySelectorAll("[data-slot=save-blocker-notice]")].some((element) => /を確認しています|(^|\n)Checking /.test(element.innerText))
        const now = performance.now()
        if (checking || window.__galleryQuietSince === undefined) window.__galleryQuietSince = now
        return !checking && now - window.__galleryQuietSince >= 1_500
      }, null, { timeout: 15_000, polling: 100 })
      await frame.evaluate(async () => { await document.fonts.ready; await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))) })
      const heading = (await frame.locator("h1:visible").first().innerText({ timeout: 10_000 })).trim()
      const signInVisible = await frame.getByTestId("sign-in").isVisible()
      if (!heading || (id !== "pages-sign-in" && signInVisible)) throw new Error(`Unexpected sign-in or missing Page heading for ${id}`)
      entry.screen = { heading, signInVisible, ...(itemState ?? {}) }
      if (id === "pages-contract-registration") {
        // The start date is a native date field, drawn by the browser: the run fails when it is not in the locale's format
        const value = await frame.getByTestId("registration-startDate").inputValue()
        entry.screen.startDate = { value, shown: assertDateFieldFormat(locale, await shownDate(page, frame, "registration-startDate"), value) }
      }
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
      // A click in the steps scrolls the capture page when its target is below the window (Record Create, Import, the English Initial
      // Setup stepper), which moved the frame up by up to 492px, and the frame screenshot then ended with a gray row from outside the
      // frame. The page is scrolled back, and the run fails unless the frame is where it was before the steps
      const movedTo = (await iframe.boundingBox()).y
      // The last click also leaves the pointer over the frame, where a glass control under it shows its hover colour (Import). The full
      // Chromium build keeps the hover of the frame when the pointer leaves it in one step, so it first moves inside the frame
      for (let attempt = 0; await frame.evaluate(() => document.querySelector("#preview-root :hover") !== null); attempt++) {
        if (attempt === 20) throw new Error(`The pointer stays over the preview of ${id}`)
        const { x, y } = await iframe.boundingBox()
        await page.mouse.move(x + 2, Math.max(y, 0) + 2)
        await page.mouse.move(Math.max(x - 20, 0), 0, { steps: 4 })
        await page.waitForTimeout(50)
      }
      await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: "instant" }))
      const capturedAt = (await iframe.boundingBox()).y
      entry.frameTop = { beforeSteps: round(frameTop), afterSteps: round(movedTo), captured: round(capturedAt) }
      if (Math.abs(capturedAt - frameTop) > 0.01) throw new Error(`The preview frame of ${id} is at y ${capturedAt}, not at y ${frameTop} as before the capture steps`)
      entry.framing = await frameListingImage(page, frame)
      log(`Framing ${id} (${locale}): height ${entry.framing.defaultHeight}->${entry.framing.imageHeight} (${entry.framing.reason}; blank ${entry.framing.tried.map((tried) => `${tried.height}:${tried.blank}`).join(" ")}); ${entry.framing.areas.map((area) => `${area.area} ${area.bottom}->${area.cut}${area.fallback ? " (unchanged: line too high)" : ""}`).join("; ") || "no cut area"}`)
      const { bytes, card } = await cardImageBytes(page, frame)
      entry.framing.card = card
      if (card.scaled) log(`Scaled ${id} (${locale}) for the card: 1440x${entry.framing.imageHeight} -> ${card.contentWidth}x${card.height} on 1440x${card.height}, right edge ${card.padRight}px ${card.background}`)
      const dimensions = jpegDimensions(bytes)
      if (dimensions.width !== 1440 || dimensions.height !== card.height || (!card.scaled && card.height !== entry.framing.imageHeight)) throw new Error(`Unexpected image dimensions for ${id}: ${JSON.stringify(dimensions)}, expected 1440x${card.height}`)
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
