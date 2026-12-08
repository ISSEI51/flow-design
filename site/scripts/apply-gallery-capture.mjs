import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { cp, copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"

import { assertBuildIdentity, assertSameCaptureDigest, jpegDimensions, pngDimensions, replaceDirectoryWithRollback, sha256, validateCaptureEvidence, writeAppliedRecord } from "./gallery-capture-evidence.mjs"

if (process.argv.length !== 4) throw new Error("Usage: node site/scripts/apply-gallery-capture.mjs <Japanese evidence run> <English evidence run>")
const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
const dirty = execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], { encoding: "utf8" }).trim()
if (dirty) throw new Error(`Tracked files changed before image application:\n${dirty}`)

const pages = JSON.parse(await readFile("site/content/pages.json", "utf8"))
const items = pages.filter((page) => page.gallery)
const destination = resolve("site/public/gallery-images")
const plan = []
const sources = []
const runs = []

for (const [locale, dir] of [["ja", process.argv[2]], ["en", process.argv[3]]]) {
  const root = resolve(dir)
  const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"))
  const expected = items.filter((item) => locale === "ja" || item.gallery.previewId !== "reference-app")
  if (manifest.status !== "success" || manifest.targets.selected !== null || manifest.items.length !== expected.length) throw new Error(`Incomplete ${locale} capture: ${root}`)
  assertBuildIdentity(head, manifest.build.head, manifest.head, manifest.build.outputDigest, manifest.build.servedDigest)
  const digest = await validateCaptureEvidence(manifest, root)
  runs.push({ locale, root, manifest, expected, digest })
  sources.push({ locale, runId: manifest.runId, head: manifest.head, digest })
}
assertSameCaptureDigest(runs[0].digest, runs[1].digest)

for (const { locale, root, manifest, expected } of runs) {
  if (locale === "en") {
    const feature = await readFile("site/public/images/reference-application-dashboard-en.png")
    if (manifest.targets.englishException?.sha256 !== sha256(feature) || JSON.stringify(manifest.targets.englishException.dimensions) !== JSON.stringify(pngDimensions(feature))) throw new Error("English Reference Application feature image changed after capture")
  }
  for (const item of expected) {
    const id = item.gallery.previewId
    const captured = manifest.items.find((entry) => entry.previewId === id)
    const filename = `${id}${locale === "en" ? "-en" : ""}.jpg`
    if (!captured || captured.status !== "captured" || captured.image?.path !== `images/${filename}`) throw new Error(`Missing ${locale} capture: ${id}`)
    const path = join(root, "images", filename)
    const bytes = await readFile(path)
    if (sha256(bytes) !== captured.image.sha256 || JSON.stringify(jpegDimensions(bytes)) !== JSON.stringify(captured.image.dimensions)) throw new Error(`Image hash or dimensions changed: ${path}`)
    plan.push({ source: path, filename, sha256: captured.image.sha256 })
  }
}

if (plan.length !== 41 || new Set(plan.map((entry) => entry.filename)).size !== 41) throw new Error("Expected 21 Japanese and 20 English distinct JPEGs")
const applyRoot = resolve("site/screenshots/gallery-apply", randomUUID())
const staged = join(applyRoot, "staged-gallery-images")
const backup = join(applyRoot, "previous-gallery-images")
await mkdir(applyRoot, { recursive: true })
const record = { head, sources, images: plan.map(({ filename, sha256 }) => ({ filename, sha256 })), status: "preparing" }
const recordPath = join(applyRoot, "apply.json")
async function saveRecord(value) {
  const temporary = `${recordPath}.tmp`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`)
  await rename(temporary, recordPath)
}
await saveRecord(record)
try {
  await cp(destination, staged, { recursive: true })
  for (const entry of plan) await copyFile(entry.source, join(staged, entry.filename))
  for (const entry of plan) {
    if (sha256(await readFile(join(staged, entry.filename))) !== entry.sha256) throw new Error(`Staged image hash mismatch: ${entry.filename}`)
  }
  record.status = "ready-to-apply"
  await saveRecord(record)
  await replaceDirectoryWithRollback(destination, staged, backup)
  record.status = "applied"
  record.completedAt = new Date().toISOString()
  const finalRecord = await writeAppliedRecord(saveRecord, record)
  if (!finalRecord.persisted) console.error(`Images were applied, but the final record could not be written: ${finalRecord.error}; compare public image hashes with ${recordPath}`)
  console.log(`Applied 41 Gallery JPEGs from fixed head ${head}; record: ${recordPath}`)
} catch (error) {
  record.status = "failed"
  record.error = error instanceof Error ? error.message : String(error)
  await saveRecord(record)
  throw error
} finally {
  try { await rm(staged, { recursive: true, force: true }) } catch (error) { console.error(`Staging cleanup failed: ${error}`) }
}
