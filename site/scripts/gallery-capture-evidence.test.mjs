import assert from "node:assert/strict"
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import { assertBuildIdentity, assertDistinctCaptureImage, assertInitialSetupCapture, assertNoUntrackedBuildInputs, assertPrivateEvidenceDirectory, assertSameCaptureDigest, digestDirectory, jpegDimensions, pngDimensions, replaceDirectoryWithRollback, requestPolicy, sha256, validateCaptureEvidence, writeAppliedRecord } from "./gallery-capture-evidence.mjs"

const origin = "http://127.0.0.1:5199"

test("initial setup requires the no-workspace account and its own rendered form", () => {
  const ja = { heading: "組織を作成", nameFieldVisible: true, signInVisible: false, userId: "usr_nakamura", needsSetup: true }
  assert.doesNotThrow(() => assertInitialSetupCapture("ja", ja))
  assert.doesNotThrow(() => assertInitialSetupCapture("en", { ...ja, heading: "Create organization" }))
  assert.throws(() => assertInitialSetupCapture("ja", { ...ja, heading: "ログイン", nameFieldVisible: false, signInVisible: true }), /did not reach/)
  assert.throws(() => assertInitialSetupCapture("en", { ...ja, heading: "Create organization", userId: "usr_sato", needsSetup: false }), /did not reach/)
})

test("different Gallery IDs cannot publish identical images in the same locale", () => {
  const seen = new Map()
  assertDistinctCaptureImage(seen, "ja", "pages-sign-in", "same-bytes")
  assert.throws(() => assertDistinctCaptureImage(seen, "ja", "pages-initial-setup", "same-bytes"), /identical/)
  assert.doesNotThrow(() => assertDistinctCaptureImage(seen, "en", "pages-initial-setup", "same-bytes"))
})

test("capture request policy keeps only the built local site and rejects legacy avatars", () => {
  for (const url of [
    `${origin}/flow-design/ja/gallery/`,
    `ws://127.0.0.1:5199/flow-design/preview-frame/`,
    "data:image/png;base64,AA==",
    "blob:http://127.0.0.1:5199/example",
  ]) assert.equal(requestPolicy(url, origin).blocked, false, url)

  for (const url of [
    `${origin}/avatars/landscape.png`,
    `${origin}/flow-design/avatars/portrait.png`,
    "https://example.com/assets/screenshot.png?token=secret",
    "wss://example.com/socket",
    "http://127.0.0.1:5200/other-local-server",
  ]) assert.equal(requestPolicy(url, origin).blocked, true, url)

  assert.deepEqual(requestPolicy("https://example.com/assets/screenshot.png?token=secret", origin), {
    blocked: true, reason: "external-request", url: "https://example.com/assets/screenshot.png",
  })
})

test("capture evidence reads the existing image formats and Gallery target counts", async () => {
  const jpeg = await readFile("site/public/gallery-images/reference-app.jpg")
  const png = await readFile("site/public/images/reference-application-dashboard-en.png")
  assert.ok(jpegDimensions(jpeg).width > 0)
  assert.ok(jpegDimensions(jpeg).height > 0)
  assert.ok(pngDimensions(png).width > 0)
  assert.match(sha256(jpeg), /^[a-f0-9]{64}$/)

  const pages = JSON.parse(await readFile("site/content/pages.json", "utf8"))
  const items = pages.filter((page) => page.gallery)
  assert.equal(items.length, 21)
  assert.equal(items.filter((page) => page.gallery.previewId !== "reference-app").length, 20)
  assert.equal(items.filter((page) => page.gallery.imageEn).length, 21)
  assert.equal(items.find((page) => page.gallery.previewId === "reference-app").gallery.imageEn, "images/reference-application-dashboard-en.png")
  for (const page of items.filter((entry) => entry.gallery.previewId !== "reference-app")) {
    assert.equal(page.gallery.imageEn, `gallery-images/${page.gallery.previewId}-en.jpg`)
  }
})

test("capture rejects evidence paths inside public artifacts, including symlinks", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "fd-gallery-evidence-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, "site/public"), { recursive: true })
  await mkdir(join(root, "site/screenshots"), { recursive: true })
  await symlink(join(root, "site/public"), join(root, "site/screenshots/leak"))
  await assert.rejects(assertPrivateEvidenceDirectory(join(root, "site/public/evidence"), root), /outside published artifacts/)
  await assert.rejects(assertPrivateEvidenceDirectory(join(root, "site/screenshots/leak/evidence"), root), /outside published artifacts/)
  assert.equal(await assertPrivateEvidenceDirectory(join(root, "site/screenshots/evidence"), root), join(await realpath(root), "site/screenshots/evidence"))
})

test("a build from another HEAD or changed output cannot be used for capture", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "fd-gallery-build-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, "index.html"), "<title>fixed build</title>")
  const built = await digestDirectory(root)
  assert.equal(built.fileCount, 1)
  assert.doesNotThrow(() => assertBuildIdentity("head-a", "head-a", "head-a", built.digest, built.digest))
  assert.throws(() => assertBuildIdentity("head-a", "head-b", "head-a", built.digest, built.digest), /same Git HEAD/)
  await writeFile(join(root, "index.html"), "<title>different build</title>")
  const changed = await digestDirectory(root)
  assert.throws(() => assertBuildIdentity("head-a", "head-a", "head-a", built.digest, changed.digest), /changed after/)
})

test("failed image application restores previous images after the first rename", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "fd-gallery-apply-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const destination = join(root, "gallery-images")
  const staged = join(root, "new-images")
  const backup = join(root, "backup")
  await mkdir(destination)
  await mkdir(staged)
  await writeFile(join(destination, "reference-app.jpg"), "original image bytes")
  await writeFile(join(staged, "reference-app.jpg"), "replacement image bytes")
  await assert.rejects(replaceDirectoryWithRollback(destination, staged, backup, { afterBackup: () => { throw new Error("injected failure") } }), /injected failure/)
  assert.equal(await readFile(join(destination, "reference-app.jpg"), "utf8"), "original image bytes")
  await replaceDirectoryWithRollback(destination, staged, backup)
  assert.equal(await readFile(join(destination, "reference-app.jpg"), "utf8"), "replacement image bytes")
})

test("untracked build inputs and distinct language builds are rejected", () => {
  assert.deepEqual(assertNoUntrackedBuildInputs("?? node_modules\n"), ["node_modules"])
  assert.throws(() => assertNoUntrackedBuildInputs("?? node_modules\n?? site/public/untracked.png\n"), /Untracked files may enter/)
  assert.throws(() => assertNoUntrackedBuildInputs("?? node_modules\n", ["site/public/ignored-by-git.png"]), /Untracked files may enter/)
  assert.doesNotThrow(() => assertSameCaptureDigest("one-build", "one-build"))
  assert.throws(() => assertSameCaptureDigest("ja-build", "en-build"), /same built site digest/)
})

test("required evidence and nonempty build list are verified inside the run", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "fd-gallery-run-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const files = [{ path: "index.html", bytes: 5, sha256: sha256(Buffer.from("hello")) }]
  const digest = sha256(Buffer.from(JSON.stringify(files)))
  const content = {
    stdout: ["stdout.log", "captured\n"],
    network: ["network.jsonl", '{"kind":"request","itemId":"reference-app"}\n'],
    vite: ["vite.log", "local server\n"],
    buildLog: ["build.log", "build succeeded\n"],
    buildFiles: ["build-files.json", `${JSON.stringify(files)}\n`],
  }
  const evidenceFiles = {}
  for (const [key, [name, value]] of Object.entries(content)) {
    const path = join(root, name)
    await writeFile(path, value)
    evidenceFiles[key] = { path: await realpath(path), sha256: sha256(Buffer.from(value)) }
  }
  const manifest = { evidenceFiles, build: { exitCode: 0, fileCount: 1, filesPath: evidenceFiles.buildFiles.path, outputDigest: digest, servedDigest: digest }, blockedRequests: [], networkFailures: [], pageErrors: [] }
  assert.equal(await validateCaptureEvidence(manifest, root), digest)
  await assert.rejects(validateCaptureEvidence({ ...manifest, evidenceFiles: {} }, root), /Missing or unexpected/)
  await assert.rejects(validateCaptureEvidence({ ...manifest, evidenceFiles: { ...evidenceFiles, network: { ...evidenceFiles.network, path: join(tmpdir(), "network.jsonl") } } }, root), /escapes its run/)
  await writeFile(evidenceFiles.buildFiles.path, "[]")
  await assert.rejects(validateCaptureEvidence(manifest, root), /empty or corrupt/)
  evidenceFiles.buildFiles.sha256 = sha256(Buffer.from("[]"))
  await assert.rejects(validateCaptureEvidence(manifest, root), /file list is empty/)
  await writeFile(evidenceFiles.stdout.path, "")
  evidenceFiles.stdout.sha256 = sha256(Buffer.alloc(0))
  await assert.rejects(validateCaptureEvidence(manifest, root), /Missing, empty or corrupt/)
})

test("a failed final record write leaves an applied operation successful", async () => {
  const result = await writeAppliedRecord(() => { throw new Error("disk error") }, { status: "applied" })
  assert.deepEqual(result, { persisted: false, error: "disk error" })
})
