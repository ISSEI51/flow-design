import assert from "node:assert/strict"
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import { assertBuildIdentity, assertDateFieldFormat, assertDistinctCaptureImage, assertInitialSetupCapture, assertNoUntrackedBuildInputs, assertPrivateEvidenceDirectory, assertSameCaptureDigest, digestDirectory, galleryBlankShare, galleryCutThrough, galleryFrameCandidates, galleryCardImage, galleryFrameCut, galleryFrameHeight, galleryImageHeight, jpegDimensions, pngDimensions, replaceDirectoryWithRollback, requestPolicy, sha256, validateCaptureEvidence, writeAppliedRecord } from "./gallery-capture-evidence.mjs"

const origin = "http://127.0.0.1:5199"

test("initial setup requires the no-workspace account and its own rendered form", () => {
  const ja = { heading: "組織を作成", nameFieldVisible: true, signInVisible: false, userId: "usr_nakamura", needsSetup: true }
  assert.doesNotThrow(() => assertInitialSetupCapture("ja", ja))
  assert.doesNotThrow(() => assertInitialSetupCapture("en", { ...ja, heading: "Create organization" }))
  assert.throws(() => assertInitialSetupCapture("ja", { ...ja, heading: "ログイン", nameFieldVisible: false, signInVisible: true }), /did not reach/)
  assert.throws(() => assertInitialSetupCapture("en", { ...ja, heading: "Create organization", userId: "usr_sato", needsSetup: false }), /did not reach/)
})

test("a Japanese capture must show a date field in the Japanese format, an English one in the US format", () => {
  assert.equal(assertDateFieldFormat("ja", "2026/11/25", "2026-11-25"), "2026/11/25")
  assert.equal(assertDateFieldFormat("en", "11/25/2026", "2026-11-25"), "11/25/2026")
  // Direction marks and spaces that a browser may draw around the fields are not part of the format.
  assert.equal(assertDateFieldFormat("ja", "\u200e2026/11/25\u200e", "2026-11-25"), "2026/11/25")
  // The headless shell drew the US format in the Japanese capture (PR #101 review, section 4).
  assert.throws(() => assertDateFieldFormat("ja", "11/25/2026", "2026-11-25"), /ja capture shows the date 2026-11-25 as "11\/25\/2026", not 2026\/11\/25/)
  assert.throws(() => assertDateFieldFormat("en", "2026/11/25", "2026-11-25"), /not 11\/25\/2026/)
  assert.throws(() => assertDateFieldFormat("ja", "", "2026-11-25"), /as ""/)
  assert.throws(() => assertDateFieldFormat("ja", "2026/11/25", "11/25/2026"), /Not a date field value/)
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
  // Paths are relative to this file, so the test passes from any working directory (the CI static job runs it from the repository root)
  const jpeg = await readFile(new URL("../public/gallery-images/reference-app.jpg", import.meta.url))
  const png = await readFile(new URL("../public/images/reference-application-dashboard-en.png", import.meta.url))
  assert.ok(jpegDimensions(jpeg).width > 0)
  assert.ok(jpegDimensions(jpeg).height > 0)
  assert.ok(pngDimensions(png).width > 0)
  assert.match(sha256(jpeg), /^[a-f0-9]{64}$/)

  const pages = JSON.parse(await readFile(new URL("../content/pages.json", import.meta.url), "utf8"))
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

test("a listing image ends after a complete table row, not inside one", () => {
  const rows = [0, 1, 2, 3].map((i) => ({ top: 600 + i * 40, bottom: 640 + i * 40, kind: "row" }))
  const text = rows.map((row) => ({ top: row.top + 10, bottom: row.top + 30, kind: "text" }))
  // the frame edge (755) cuts the fourth row (720-760); its text (730-750) is visible, the row is not: the line is the row boundary
  const result = galleryFrameCut({ top: 0, bottom: 755 }, [...rows, ...text])
  assert.equal(result.cut, 720)
  assert.equal(result.changed, true)
})

test("Import's column mapping ends after its fifth row when the mapping items count as rows, and a fallback that cuts a control fails", () => {
  // The geometry of the f47e3cf capture (pages-import manifest): six 110px mapping items from y 305.58, each with the column's
  // header, its number, a select and the select's text; the frame's bottom edge (899) is inside the sixth item
  const page = [{ top: 100, bottom: 130, kind: "text" }, { top: 150, bottom: 200, kind: "box" }, { top: 250, bottom: 270, kind: "text" }]
  const at = (y) => Math.round(y * 100) / 100
  const mapping = (kind) => [0, 1, 2, 3, 4, 5].flatMap((i) => {
    const top = at(305.58 + i * 110)
    return [{ top, bottom: at(top + 110), kind }, { top: at(top + 16), bottom: at(top + 36), kind: "text" }, { top: at(top + 40), bottom: at(top + 58), kind: "text" },
      { top: at(top + 16), bottom: at(top + 52), kind: "control" }, { top: at(top + 26), bottom: at(top + 46), kind: "text" }]
  })
  const area = { top: 0, bottom: 899 }
  // Items counted as bordered boxes (before): no line between two items has 16px of space, the line moves up 5 items, would leave
  // less than 35% of the area, and the area is kept, so the image ends through the sixth item's select
  const boxes = galleryFrameCut(area, [...page, ...mapping("box")])
  assert.deepEqual(boxes.steps.map((step) => `${step.reason}@${step.at}`), ["crosses-box@899", "small-gap@855.58", "small-gap@745.58", "small-gap@635.58", "small-gap@525.58", "small-gap@415.58"])
  assert.equal(boxes.fallback, true)
  assert.deepEqual(galleryCutThrough(boxes.cut, [...page, ...mapping("box")]).map((atom) => `${atom.kind} ${atom.top}`), ["control 871.58"])
  // Items counted as rows (after): the line between the fifth and the sixth item is a row boundary
  const rows = galleryFrameCut(area, [...page, ...mapping("row")])
  assert.deepEqual(rows, { cut: 855.58, changed: true, fallback: false, steps: [{ at: 899, reason: "crosses-row" }] })
  assert.deepEqual(galleryCutThrough(rows.cut, [...page, ...mapping("row")]), [])
  assert.equal(Math.round(galleryBlankShare([{ bottom: 899, cut: rows.cut }], 900) * 1000) / 1000, 0.048)
})

test("an area kept as it is may end inside text, a graphic or a box, not inside a row or a control", () => {
  const tallRow = galleryFrameCut({ top: 0, bottom: 755 }, [{ top: 10, bottom: 30, kind: "text" }, { top: 100, bottom: 900, kind: "row" }])
  assert.deepEqual([tallRow.cut, tallRow.fallback], [755, true])
  assert.deepEqual(galleryCutThrough(755, [{ top: 10, bottom: 30, kind: "text" }, { top: 100, bottom: 900, kind: "row" }]).map((atom) => atom.kind), ["row"])
  // Notification Settings: a line of text whose box starts 1.42px above the edge (no glyph is drawn there), a box and a chart
  const kept = [{ top: 897.58, bottom: 912.58, kind: "text" }, { top: 860, bottom: 950, kind: "box" }, { top: 400, bottom: 950, kind: "graphic" },
    { top: 868, bottom: 899.4, kind: "control" }, { top: 898.6, bottom: 930, kind: "control" }, { top: 800, bottom: 899.3, kind: "row" }]
  assert.deepEqual(galleryCutThrough(899, kept), [])
  assert.deepEqual(galleryCutThrough(899, [...kept, { top: 897.58, bottom: 912.58, kind: "control" }]).map((atom) => atom.kind), ["control"])
})

test("a label is not left without its value, and a box is not cut", () => {
  const atoms = [
    { top: 560, bottom: 600, kind: "text" },
    // metric: label, then the value 6px below it; the frame edge cuts the value
    { top: 640, bottom: 656, kind: "text" },
    { top: 662, bottom: 700, kind: "text" },
    { top: 704, bottom: 720, kind: "text" },
    { top: 740, bottom: 762, kind: "box" },
  ]
  // the frame edge (690) cuts the value: the label (6px above it) is hidden with it, and the line goes 8px after the text above
  const value = galleryFrameCut({ top: 0, bottom: 690 }, atoms)
  assert.equal(value.cut, 608)
  assert.deepEqual(value.steps.map((step) => step.reason), ["crosses-text", "small-gap"])
  // the frame edge (755) cuts the box: the metric stays whole (20px before the box)
  const box = galleryFrameCut({ top: 0, bottom: 755 }, atoms)
  assert.equal(box.cut, 728)
  assert.deepEqual(box.steps.map((step) => step.reason), ["crosses-box"])
})

test("a cut chart hides its whole section; a section with only its heading visible is hidden", () => {
  const atoms = [
    { top: 300, bottom: 340, kind: "text" },
    { top: 420, bottom: 450, kind: "text" },
    { top: 470, bottom: 490, kind: "text" },
    { top: 510, bottom: 800, kind: "graphic" },
  ]
  const sections = [{ top: 400, bottom: 820, headingBottom: 450 }]
  assert.equal(galleryFrameCut({ top: 0, bottom: 755 }, atoms, sections).cut, 348)
  // the heading (420-450) is visible, 30px of the section's content below it: the section is hidden whole
  const tableSection = { top: 400, bottom: 900, headingBottom: 450 }
  const rows = [{ top: 460, bottom: 480, kind: "row" }, { top: 480, bottom: 900, kind: "box" }]
  assert.equal(galleryFrameCut({ top: 0, bottom: 755 }, [atoms[0], atoms[1], ...rows], [tableSection]).cut, 348)
})

test("a clean frame edge is kept; separators below the last content are hidden; too large a cut is refused", () => {
  const clean = galleryFrameCut({ top: 0, bottom: 755 }, [{ top: 680, bottom: 700, kind: "text" }, { top: 790, bottom: 810, kind: "text" }])
  assert.equal(clean.cut, 708)
  assert.deepEqual(clean.steps, [])
  const nothing = galleryFrameCut({ top: 0, bottom: 755 }, [{ top: 100, bottom: 120, kind: "text" }, { top: 130, bottom: 900, kind: "graphic" }], [])
  assert.deepEqual([nothing.cut, nothing.changed, nothing.fallback], [755, false, true])
  const inner = galleryFrameCut({ top: 64, bottom: 755 }, [{ top: 64, bottom: 700, kind: "text" }, { top: 720, bottom: 760, kind: "control" }])
  assert.equal(inner.cut, 708)
})

test("a listing image half blank below its clean line is captured taller, up to the stage's tallest frame", () => {
  // the frame edge (755) cuts a chart; its section (400-860) is hidden, so 47% of the image is blank
  const framing = [{ bottom: 754, cut: 400 }, { bottom: 754, cut: 700 }]
  assert.equal(Math.round(galleryBlankShare(framing, 755) * 1000), 469)
  assert.equal(galleryBlankShare([], 755), 0)
  const heights = galleryFrameCandidates(755, 1020)
  assert.deepEqual([heights[0], heights.at(-2), heights.at(-1), heights.length], [765, 1015, 1020, 27])
  assert.deepEqual(galleryFrameCandidates(1020, 1020), [])
  // the section ends at 860: from 870 the image shows it whole, with little blank below it
  const measured = [{ height: 755, blank: 0.47 }, { height: 765, blank: 0.47 }, { height: 865, blank: 0.47 }, { height: 875, blank: 0.02 }]
  assert.deepEqual(galleryFrameHeight(measured), { height: 875, reason: "taller" })
})

test("an area that ends above the preview's verification controls is framed above them and counts the hidden controls as blank", () => {
  // Record Create: the form ends at 625; the verification controls (「検証用の操作」) start at 745 and are hidden below the line.
  // The area ends at the controls' top (745) for the line, and the image is blank from the line down to the previous bottom (824)
  const atoms = [{ top: 100, bottom: 600, kind: "control" }, { top: 600, bottom: 625, kind: "text" }]
  const line = galleryFrameCut({ top: 0, bottom: 745 }, atoms)
  assert.deepEqual([line.cut, line.changed, line.fallback], [633, true, false])
  const framing = [{ bottom: 745, blankBottom: 824, cut: line.cut }]
  assert.equal(Math.round(galleryBlankShare(framing, 825) * 1000), 232)
  // without blankBottom, only the space above the controls would count, and a frame that shows the controls would look complete
  assert.equal(Math.round(galleryBlankShare([{ bottom: 745, cut: line.cut }], 825) * 1000), 136)
  // a taller frame shows no more of the Page: its blank share only grows, so the default height is kept
  assert.deepEqual(galleryFrameHeight([{ height: 755, blank: 0.16 }]), { height: 755, reason: "default" })
  assert.deepEqual(galleryFrameHeight([{ height: 755, blank: 0.25 }, { height: 765, blank: 0.26 }, { height: 1020, blank: 0.45 }]), { height: 755, reason: "no-taller-fit" })
})

test("a listing image keeps its height when it is not much blank, or when a taller one is not clearly better", () => {
  assert.deepEqual(galleryFrameHeight([{ height: 755, blank: 0.19 }, { height: 765, blank: 0 }]), { height: 755, reason: "default" })
  // the content ends early (a short form): taller images are as blank
  assert.deepEqual(galleryFrameHeight([{ height: 755, blank: 0.3 }, { height: 765, blank: 0.31 }, { height: 900, blank: 0.4 }]), { height: 755, reason: "no-taller-fit" })
  assert.deepEqual(galleryFrameHeight([{ height: 755, blank: 0.3 }, { height: 765, blank: 0.27 }]), { height: 755, reason: "no-taller-fit" })
  // no height reaches 10%, but one is clearly less blank: the first of the least blank heights
  assert.deepEqual(galleryFrameHeight([{ height: 755, blank: 0.45 }, { height: 800, blank: 0.2 }, { height: 850, blank: 0.2 }, { height: 900, blank: 0.3 }]), { height: 800, reason: "least-blank" })
})

test("the image height is the screenshot's, rounded outward as Playwright clips it", () => {
  // the managed frame at a fractional top: 754px of frame, 755 rows in the image
  assert.equal(galleryImageHeight({ y: 145.5, height: 754 }), 755)
  assert.equal(galleryImageHeight({ y: 145, height: 754 }), 754)
  assert.equal(galleryImageHeight({ y: 145.0004, height: 754 }), 754)
})

test("a listing image taller than the card's 16:10 shape is scaled to it, the right edge is filled, and a shorter one is rejected", () => {
  // the card shows a 1440px wide image whole only at 900px tall
  // A shorter image is scaled up on the card and loses its right side (1440x755: 232 px), so it is rejected
  assert.throws(() => galleryCardImage(1440, 755), /1440x755 listing image is shorter than the card's 1440x900/)
  assert.throws(() => galleryCardImage(1440, 899), /shorter than the card/)
  assert.deepEqual(galleryCardImage(1440, 900), { scaled: false, width: 1440, height: 900 })
  const tall = galleryCardImage(1440, 925)
  assert.deepEqual([tall.scaled, tall.width, tall.height, tall.contentWidth, tall.padRight], [true, 1440, 900, 1401, 39])
  assert.equal(Math.round(tall.scale * 1000), 973)
})
