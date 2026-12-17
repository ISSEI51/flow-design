import { createHash } from "node:crypto"
import { lstat, readdir, readFile, realpath, rename, rm } from "node:fs/promises"
import { basename, dirname, join, relative, resolve, sep } from "node:path"

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")

export function assertInitialSetupCapture(locale, { heading, nameFieldVisible, signInVisible, userId, needsSetup }) {
  const expected = locale === "en" ? "Create organization" : "組織を作成"
  if (heading !== expected || !nameFieldVisible || signInVisible || userId !== "usr_nakamura" || needsSetup !== true) {
    throw new Error(`Initial Setup did not reach the authenticated organization step (${locale})`)
  }
}

/**
 * A native date field shows its value (YYYY-MM-DD) in the browser's interface language: 2026/11/25 in Japanese, 11/25/2026 in US
 * English. A Japanese listing image must not show the US English format. Returns the shown text without direction marks.
 */
export function assertDateFieldFormat(locale, shown, value) {
  const [year, month, day] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)?.slice(1) ?? []
  if (!year) throw new Error(`Not a date field value: ${value}`)
  const text = shown.replace(/[\u200e\u200f\s]/g, "")
  const expected = locale === "ja" ? `${year}/${month}/${day}` : `${month}/${day}/${year}`
  if (text !== expected) throw new Error(`The ${locale} capture shows the date ${value} as ${JSON.stringify(shown)}, not ${expected}`)
  return text
}

export function assertDistinctCaptureImage(previous, locale, previewId, imageHash) {
  const key = `${locale}:${imageHash}`
  const prior = previous.get(key)
  if (prior && prior !== previewId) throw new Error(`Gallery images for ${prior} and ${previewId} are identical in ${locale}`)
  previous.set(key, previewId)
}

const within = (parent, child) => child === parent || child.startsWith(`${parent}${sep}`)

async function physicalPath(path) {
  const suffix = []
  let current = resolve(path)
  while (true) {
    try { return resolve(await realpath(current), ...suffix.reverse()) }
    catch (error) {
      if (error?.code !== "ENOENT") throw error
      suffix.push(basename(current))
      current = dirname(current)
    }
  }
}

export async function assertPrivateEvidenceDirectory(path, projectRoot = process.cwd()) {
  const root = await physicalPath(projectRoot)
  const candidate = await physicalPath(path)
  for (const dir of ["site/public", "site/dist", "preview/public", "preview/dist"]) {
    if (within(await physicalPath(join(root, dir)), candidate)) throw new Error(`Capture evidence must remain outside published artifacts: ${candidate}`)
  }
  return candidate
}

export async function digestDirectory(path) {
  const root = resolve(path)
  const files = []
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const child = join(dir, entry.name)
      if (entry.isDirectory()) await walk(child)
      else {
        const stat = await lstat(child)
        if (!stat.isFile()) throw new Error(`Build output contains a non-file: ${child}`)
        const bytes = await readFile(child)
        files.push({ path: relative(root, child).split(sep).join("/"), bytes: bytes.length, sha256: sha256(bytes) })
      }
    }
  }
  await walk(root)
  files.sort((a, b) => a.path.localeCompare(b.path, "en"))
  if (!files.length) throw new Error(`Build output is empty: ${root}`)
  return { digest: sha256(Buffer.from(JSON.stringify(files))), fileCount: files.length, files }
}

export function assertBuildIdentity(captureHead, buildHead, currentHead, buildDigest, servedDigest) {
  if (captureHead !== buildHead || captureHead !== currentHead) throw new Error("Capture and built site must use the same Git HEAD")
  if (buildDigest !== servedDigest) throw new Error("Built site changed after its digest was recorded")
}

export function assertNoUntrackedBuildInputs(status, sourceFiles = []) {
  const untracked = status.split("\n").filter((line) => line.startsWith("?? ")).map((line) => line.slice(3))
  const unexpected = [...new Set([...untracked.filter((path) => path !== "node_modules" && path !== "node_modules/"), ...sourceFiles])]
  if (unexpected.length) throw new Error(`Untracked files may enter the Site build: ${unexpected.join(", ")}`)
  return untracked
}

export function assertSameCaptureDigest(japaneseDigest, englishDigest) {
  if (japaneseDigest !== englishDigest) throw new Error("Japanese and English captures must use the same built site digest")
}

const requiredEvidence = {
  stdout: "stdout.log",
  network: "network.jsonl",
  vite: "vite.log",
  buildLog: "build.log",
  buildFiles: "build-files.json",
}

export async function validateCaptureEvidence(manifest, runDirectory) {
  const runRoot = await realpath(runDirectory)
  const evidence = manifest.evidenceFiles
  if (!evidence || JSON.stringify(Object.keys(evidence).sort()) !== JSON.stringify(Object.keys(requiredEvidence).sort())) throw new Error(`Missing or unexpected capture evidence in ${runRoot}`)
  const bytesByKey = {}
  for (const [key, filename] of Object.entries(requiredEvidence)) {
    const expected = join(runRoot, filename)
    const entry = evidence[key]
    if (resolve(entry?.path ?? "") !== expected) throw new Error(`Evidence path escapes its run: ${key}`)
    const stat = await lstat(expected)
    if (!stat.isFile() || stat.isSymbolicLink() || await realpath(expected) !== expected) throw new Error(`Evidence file is not local to its run: ${key}`)
    const bytes = await readFile(expected)
    if (!bytes.length || sha256(bytes) !== entry.sha256) throw new Error(`Missing, empty or corrupt capture evidence: ${key}`)
    bytesByKey[key] = bytes
  }
  const buildFiles = JSON.parse(bytesByKey.buildFiles)
  if (!Array.isArray(buildFiles) || !buildFiles.length) throw new Error("Build output file list is empty or invalid")
  const paths = new Set()
  for (const file of buildFiles) {
    if (typeof file.path !== "string" || !file.path || file.path.startsWith("/") || file.path.split("/").some((part) => part === ".." || part === "." || !part) || paths.has(file.path) || !Number.isInteger(file.bytes) || file.bytes < 0 || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error("Build output file list contains an invalid entry")
    paths.add(file.path)
  }
  const build = manifest.build
  const digest = sha256(Buffer.from(JSON.stringify(buildFiles)))
  if (build?.exitCode !== 0 || build.fileCount !== buildFiles.length || build.filesPath !== join(runRoot, requiredEvidence.buildFiles) || build.outputDigest !== digest || build.servedDigest !== digest || !/^[a-f0-9]{64}$/.test(digest)) throw new Error("Build output list does not match the captured build")
  for (const line of bytesByKey.network.toString("utf8").trim().split("\n")) {
    const event = JSON.parse(line)
    if (!event || typeof event.kind !== "string" || typeof event.itemId !== "string") throw new Error("Network evidence contains an invalid event")
  }
  if (manifest.blockedRequests?.length || manifest.networkFailures?.length || manifest.pageErrors?.length) throw new Error("Capture evidence reports blocked or failed requests")
  return digest
}

export async function writeAppliedRecord(write, record) {
  try { await write(record); return { persisted: true } }
  catch (error) { return { persisted: false, error: error instanceof Error ? error.message : String(error) } }
}

export async function replaceDirectoryWithRollback(destination, staged, backup, { afterBackup } = {}) {
  let movedOld = false
  try {
    await rename(destination, backup)
    movedOld = true
    await afterBackup?.()
    await rename(staged, destination)
  } catch (error) {
    if (movedOld) await rename(backup, destination)
    throw error
  }
  // The replacement is complete. A failed backup cleanup must not report that the old images remain active.
  try { await rm(backup, { recursive: true, force: true }) } catch { /* Backup can be removed manually. */ }
}

export function requestPolicy(rawUrl, localOrigin) {
  const url = new URL(rawUrl)
  const legacyAvatar = /(?:^|\/)avatars\/(landscape|portrait)\.png$/i.test(url.pathname)
  const transportOrigin = url.protocol === "ws:" ? url.origin.replace(/^ws:/, "http:") : url.protocol === "wss:" ? url.origin.replace(/^wss:/, "https:") : url.origin
  const local = ["http:", "https:", "ws:", "wss:"].includes(url.protocol) && transportOrigin === localOrigin
  const inline = ["data:", "blob:", "about:"].includes(url.protocol)
  return {
    blocked: legacyAvatar || (!local && !inline),
    reason: legacyAvatar ? "unverified-avatar" : !local && !inline ? "external-request" : null,
    // Preserve local routes and query parameters; do not retain external query strings.
    url: local ? `${url.pathname}${url.search}` : inline ? url.protocol : `${url.origin}${url.pathname}`,
  }
}

export function jpegDimensions(bytes) {
  if (bytes.readUInt16BE(0) !== 0xffd8) throw new Error("Not a JPEG image")
  let offset = 2
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) throw new Error("Invalid JPEG marker")
    let marker = bytes[++offset]
    while (marker === 0xff) marker = bytes[++offset]
    offset += 1
    if (marker === 0xd9 || marker === 0xda) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    const length = bytes.readUInt16BE(offset)
    if (length < 2 || offset + length > bytes.length) throw new Error("Invalid JPEG segment")
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) }
    }
    offset += length
  }
  throw new Error("JPEG dimensions were not found")
}

export function pngDimensions(bytes) {
  if (bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" || bytes.subarray(12, 16).toString() !== "IHDR") throw new Error("Not a PNG image")
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

/**
 * Where a Gallery listing image ends inside one scrolled area of a Page (the document, or an inner scroll container such as the
 * AppShell main region). The image keeps the frame's full size; content of the area below the returned line is hidden before the
 * screenshot, so the image ends on a clean boundary instead of in the middle of a row.
 * - area: { top, bottom } — the visible top and the visible bottom edge of the area in frame pixels (the bottom edge cuts content).
 * - atoms: [{ top, bottom, kind }] — content that must not be split: "text" (one line box), "control", "graphic" (img, svg, canvas),
 *   "box" (a bordered or filled element up to 220px tall) and "row" (a table row, role=row, or an item of Import's column mapping;
 *   rows may end where the next begins).
 * - sections: [{ top, bottom, headingBottom }] — section-like elements, with the bottom of their first heading (null without one).
 * The line moves up until it crosses no atom and either leaves at least `minGap` px of empty space before the next content or lies
 * on a row boundary. A tall graphic (a chart) that would be cut moves the line above its section; a section that would show only its
 * heading (less than `orphan` px of its content below the heading) is hidden whole. The line is then placed `margin` px below the last
 * visible content, so separators and empty boxes that start below it are hidden too. If the line would leave less than
 * `minimumShare` of the area, the area is not changed (cut === bottom, fallback: true), so a reviewer sees the original framing.
 */
export function galleryFrameCut(area, atoms, sections = [], { minGap = 16, tallGraphic = 120, orphan = 56, margin = 8, minimumShare = 0.35 } = {}) {
  const eps = 0.5
  const { top, bottom } = area
  const steps = []
  let cut = bottom
  for (let guard = 0; guard < 1000; guard++) {
    const crossing = atoms.filter((atom) => atom.top < cut - eps && atom.bottom > cut + eps)
    if (crossing.length) {
      let next = Math.min(...crossing.map((atom) => atom.top))
      const graphic = crossing.find((atom) => atom.kind === "graphic" && atom.bottom - atom.top >= tallGraphic)
      const section = graphic && sections.filter((candidate) => candidate.top > top + eps && candidate.top < graphic.top - eps && candidate.bottom >= graphic.bottom - eps).sort((a, b) => b.top - a.top)[0]
      if (section) next = Math.min(next, section.top)
      steps.push({ at: cut, reason: section ? "graphic-section" : `crosses-${crossing.find((atom) => atom.top === next)?.kind ?? crossing[0].kind}` })
      cut = next
      continue
    }
    const rowBoundary = atoms.some((atom) => atom.kind === "row" && Math.abs(atom.bottom - cut) <= eps)
    const above = Math.max(top, ...atoms.filter((atom) => atom.bottom <= cut + eps).map((atom) => atom.bottom))
    const below = Math.min(Infinity, ...atoms.filter((atom) => atom.top >= cut - eps).map((atom) => atom.top))
    if (!rowBoundary && below - above < minGap && above > top + eps) {
      steps.push({ at: cut, reason: "small-gap" })
      cut = Math.min(...atoms.filter((atom) => atom.bottom >= above - eps && atom.bottom <= cut + eps).map((atom) => atom.top))
      continue
    }
    const orphaned = sections.filter((section) => section.top > top + eps && section.top < cut - eps && section.bottom > cut + eps && section.headingBottom !== null && section.headingBottom <= cut + eps && cut - section.headingBottom < orphan).sort((a, b) => a.top - b.top)[0]
    if (orphaned) {
      steps.push({ at: cut, reason: "heading-only-section" })
      cut = orphaned.top
      continue
    }
    if (!rowBoundary) cut = Math.min(cut, above + margin)
    break
  }
  if (cut < top + minimumShare * (bottom - top)) return { cut: bottom, changed: false, fallback: true, steps }
  return { cut, changed: cut < bottom - eps, fallback: false, steps }
}

/**
 * The rows and controls that a framing line cuts through: those that start above the line and end below it. galleryFrameCut moves a
 * line above everything it crosses, so only an area that it keeps as it is (fallback) can end inside one; the capture fails then,
 * instead of publishing an image that ends inside a row (Import's sixth mapping row and its select, before its items counted as
 * rows). Text, graphics and boxes are not checked: a line of text's box can reach above the edge with no glyph drawn there
 * (Notification Settings: a box from y 897.58 crosses the edge at 899, and the image's rows 896-899 are white), and Operational
 * Dashboard's image ends inside its chart.
 */
export function galleryCutThrough(cut, atoms) {
  const eps = 0.5
  return atoms.filter((atom) => (atom.kind === "row" || atom.kind === "control") && atom.top < cut - eps && atom.bottom > cut + eps)
}

/**
 * Share of a listing image left blank below its framing lines: the largest (bottom − cut) of the framed areas, over the image height.
 * - framing: [{ bottom, cut, blankBottom? }] — the areas measured by the capture and their lines from galleryFrameCut. An area that
 *   ends above the preview's verification controls has blankBottom, its bottom before that: the controls are hidden, so the image is
 *   blank from the line down to blankBottom.
 */
export function galleryBlankShare(framing, imageHeight) {
  return framing.reduce((share, area) => Math.max(share, ((area.blankBottom ?? area.bottom) - area.cut) / imageHeight), 0)
}

/**
 * Height of an element's screenshot: Playwright rounds the clip outward to whole pixels (enclosingIntRect, with a 0.001px tolerance),
 * so the image can be 1px taller than the element (an element at a fractional top).
 */
export function galleryImageHeight(box) {
  return Math.ceil(box.y + box.height - 1e-3) - Math.floor(box.y + 1e-3)
}

/**
 * Taller image heights to try for a listing image whose framing leaves much of it blank (the clean line is above a section with a
 * chart or a table that the frame's bottom edge cuts). The heights rise by `step` px from the default height and end at `limit`
 * (the tallest frame the Gallery stage gives). An image taller than the card's shape is scaled for the card (galleryCardImage).
 */
export function galleryFrameCandidates(defaultHeight, limit, { step = 10 } = {}) {
  const heights = []
  for (let height = defaultHeight + step; height < limit; height += step) heights.push(height)
  if (limit > defaultHeight) heights.push(limit)
  return heights
}

/**
 * The listing image of a frame screenshot (width × height) for the Gallery card. The card's image box is 16:10 and the image covers
 * it from its top left (object-fit: cover in gallery.css), so the card shows the whole image only when it is exactly
 * `width / aspect` high. A shorter image is scaled up to the box's height and loses its right side (a 1440×755 image lost 232 px);
 * the capture starts every frame at that height, and a shorter screenshot is rejected here. A taller image would lose its bottom
 * edge, so a taller screenshot is scaled down to that height, and the right edge that the scaling leaves (padRight) is filled with
 * the Page's background, so the image keeps the card's shape and the frame's width.
 */
export function galleryCardImage(width, height, { aspect = 16 / 10 } = {}) {
  const cardHeight = Math.floor(width / aspect)
  if (height < cardHeight) throw new Error(`A ${width}x${height} listing image is shorter than the card's ${width}x${cardHeight}, so the card would cut its right side`)
  if (height === cardHeight) return { scaled: false, width, height }
  const scale = cardHeight / height
  const contentWidth = Math.round(width * scale)
  return { scaled: true, width, height: cardHeight, scale, contentWidth, padRight: width - contentWidth }
}

/**
 * The image height of a listing image, from the blank shares measured at the default height and at taller heights.
 * - measured: [{ height, blank }] — the default height first, then taller heights in ascending order (the capture stops measuring at
 *   the first height whose blank share is at most `accept`).
 * The default height is kept when its blank share is at most `retry`. Otherwise the first taller height with a blank share of at
 * most `accept` is used. When no taller height reaches it, the height with the smallest blank share is used if that share is at least
 * `minimumGain` below the default's; otherwise the default height is kept.
 */
export function galleryFrameHeight(measured, { retry = 0.2, accept = 0.1, minimumGain = 0.05 } = {}) {
  const [base, ...taller] = measured
  if (base.blank <= retry) return { height: base.height, reason: "default" }
  const fit = taller.find((candidate) => candidate.blank <= accept)
  if (fit) return { height: fit.height, reason: "taller" }
  const least = taller.reduce((best, candidate) => (candidate.blank < best.blank ? candidate : best), base)
  if (least !== base && least.blank <= base.blank - minimumGain) return { height: least.height, reason: "least-blank" }
  return { height: base.height, reason: "no-taller-fit" }
}
