import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtemp, mkdir, writeFile, copyFile, readFile, readdir, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { renderReleaseNotes } from "../registry/release-notes.mjs"
import { checkIsolatedHttp, compareArtifacts, compareManifest, compareSource, dateOffsets, validDate, verifyBaselineSnapshot, verifyPriorEvidence } from "./verify-release-date-only.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const current = JSON.parse(await readFile(join(root, "registry/releases/manifest.json")))
// Exercise the v0.1.0-only date exception with its historical release selection.
const base = { ...current, latest: "v0.1.0", versions: { "v0.1.0": structuredClone(current.versions["v0.1.0"]) } }
const next = structuredClone(base)
next.versions["v0.1.0"].release.date = "2026-12-07"
const date = { before: base.versions["v0.1.0"].release.date, after: next.versions["v0.1.0"].release.date, base, final: next }
const run = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim()

test("only a real calendar date and one manifest value qualify", () => {
  assert.ok(validDate("2028-02-29"))
  for (const bad of ["2026-02-29", "2026-13-01", "2026-12-7", "2026-00-01", "bad"]) assert.equal(validDate(bad), false)
  assert.deepEqual(compareManifest(base, next), { before: date.before, after: date.after })
  const changed = structuredClone(next)
  changed.cli = "0.0.0"
  assert.throws(() => compareManifest(base, changed), /besides release.date/)
  changed.cli = base.cli
  changed.versions["v0.1.0"].release.date = "2026-02-29"
  assert.throws(() => compareManifest(base, changed), /valid calendar date/)
})

test("v0.1.1 selection cannot use the v0.1.0 date-only exception", () => {
  const newer = { ...base, latest: "v0.1.1", versions: { ...base.versions,
    "v0.1.1": { status: "released" } } }
  const changed = structuredClone(newer)
  changed.versions["v0.1.0"].release.date = date.after
  assert.throws(() => compareManifest(newer, changed), /v0\.1\.0/)
})

test("date offsets reject an unrelated same-day mutation while preserving an existing new date", () => {
  const old = '<time datetime="2026-12-06">2026-12-06</time><p>2026-12-07</p>'
  const valid = '<time datetime="2026-12-07">2026-12-07</time><p>2026-12-07</p>'
  assert.deepEqual(dateOffsets(old, valid, "2026-12-06", "2026-12-07").length, 2)
  assert.throws(() => dateOffsets(old, valid.replace("<p>2026-12-07", "<p>2026-12-08"), "2026-12-06", "2026-12-07"), /date text only/)
})

test("CLI reached through a filesystem symlink rejects missing arguments", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flow-date-cli-"))
  try {
    const alias = join(dir, "verify-date.mjs")
    await symlink(join(root, "scripts/quality/verify-release-date-only.mjs"), alias)
    const result = spawnSync(process.execPath, [alias], { encoding: "utf8" })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /release.date scoped verification rejected/)
    assert.equal(result.stdout, "")
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("import with a nonexistent argv path does not execute the CLI or throw", async () => {
  const absent = join(tmpdir(), `flow-date-absent-${process.pid}.mjs`)
  const module = new URL("./verify-release-date-only.mjs", import.meta.url).href
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(module)})`, absent], { encoding: "utf8" })
  assert.equal(result.status, 0)
  assert.equal(result.stdout, "")
  assert.equal(result.stderr, "")
})

test("Git requires the checked base as direct parent and manifest as sole changed file", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "flow-date-git-"))
  try {
    run(dir, "init", "-q")
    run(dir, "config", "user.name", "Test")
    run(dir, "config", "user.email", "test@example.invalid")
    await mkdir(join(dir, "registry/releases"), { recursive: true })
    await mkdir(join(dir, "registry/releases/v0.1.0"))
    for (const name of await readdir(join(root, "registry/releases/v0.1.0"))) await copyFile(join(root, "registry/releases/v0.1.0", name), join(dir, "registry/releases/v0.1.0", name))
    await writeFile(join(dir, "registry/releases/manifest.json"), JSON.stringify(base))
    run(dir, "add", ".")
    run(dir, "commit", "-qm", "base")
    const baseSha = run(dir, "rev-parse", "HEAD")
    await writeFile(join(dir, "registry/releases/manifest.json"), JSON.stringify(next))
    run(dir, "commit", "-qam", "date")
    const finalSha = run(dir, "rev-parse", "HEAD")
    assert.equal(compareSource(dir, baseSha, finalSha).after, date.after)
    const validMerge = run(dir, "commit-tree", run(dir, "rev-parse", `${finalSha}^{tree}`), "-p", baseSha, "-p", finalSha, "-m", "merge date")
    assert.equal(compareSource(dir, baseSha, validMerge).dateCommitSha, finalSha)
    await t.test("merge parent order and tree must match the direct date child", () => {
      const otherFirst = run(dir, "commit-tree", run(dir, "rev-parse", `${baseSha}^{tree}`), "-p", baseSha, "-m", "other first")
      const swapped = run(dir, "commit-tree", run(dir, "rev-parse", `${finalSha}^{tree}`), "-p", otherFirst, "-p", finalSha, "-m", "swapped")
      assert.throws(() => compareSource(dir, baseSha, swapped), /merge first parent/)
      const wrongTree = run(dir, "commit-tree", run(dir, "rev-parse", `${baseSha}^{tree}`), "-p", baseSha, "-p", finalSha, "-m", "wrong tree")
      assert.throws(() => compareSource(dir, baseSha, wrongTree), /merge tree must equal/)
      const wrongBase = run(dir, "commit-tree", run(dir, "rev-parse", `${finalSha}^{tree}`), "-p", finalSha, "-p", otherFirst, "-m", "wrong base")
      assert.throws(() => compareSource(dir, baseSha, wrongBase), /merge first parent/)
    })
    assert.throws(() => compareSource(dir, finalSha, baseSha), /direct date-only child/)
    await writeFile(join(dir, "package-lock.json"), "changed")
    run(dir, "add", ".")
    run(dir, "commit", "-qm", "lock")
    assert.throws(() => compareSource(dir, finalSha, run(dir, "rev-parse", "HEAD")), /source includes code/)
    const lockSha = run(dir, "rev-parse", "HEAD")
    // A merge with an unrelated second parent, a mode change, and replacement objects must not qualify.
    run(dir, "checkout", "-q", "-b", "side", baseSha)
    await writeFile(join(dir, "side.txt"), "unverified")
    run(dir, "add", ".")
    run(dir, "commit", "-qm", "side")
    const sideParent = run(dir, "rev-parse", "HEAD")
    const merge = run(dir, "commit-tree", run(dir, "rev-parse", `${finalSha}^{tree}`), "-p", baseSha, "-p", sideParent, "-m", "merge")
    await t.test("merge with a different second-parent tree is rejected", () => assert.throws(() => compareSource(dir, baseSha, merge), /merge tree must equal/))
    const nestedSide = run(dir, "commit-tree", run(dir, "rev-parse", `${sideParent}^{tree}`), "-p", sideParent, "-m", "nested side")
    const nestedMerge = run(dir, "commit-tree", run(dir, "rev-parse", `${finalSha}^{tree}`), "-p", baseSha, "-p", nestedSide, "-m", "merge nested side")
    await t.test("merge with an indirect second parent is rejected", () => assert.throws(() => compareSource(dir, baseSha, nestedMerge), /merge second parent/))
    const extraChange = run(dir, "commit-tree", run(dir, "rev-parse", `${lockSha}^{tree}`), "-p", baseSha, "-m", "date plus lock")
    const extraMerge = run(dir, "commit-tree", run(dir, "rev-parse", `${lockSha}^{tree}`), "-p", baseSha, "-p", extraChange, "-m", "merge date plus lock")
    await t.test("merge with an additional lock change is rejected", () => assert.throws(() => compareSource(dir, baseSha, extraMerge), /source includes code/))
    run(dir, "checkout", "-q", "--detach", finalSha)
    run(dir, "update-index", "--chmod=+x", "registry/releases/manifest.json")
    run(dir, "commit", "-qm", "mode")
    await t.test("manifest executable mode is rejected", () => assert.throws(() => compareSource(dir, baseSha, run(dir, "commit-tree", run(dir, "rev-parse", "HEAD^{tree}"), "-p", baseSha, "-m", "date and mode")), /mode changes/))
    const modeChild = run(dir, "commit-tree", run(dir, "rev-parse", "HEAD^{tree}"), "-p", baseSha, "-m", "date and mode")
    const modeMerge = run(dir, "commit-tree", run(dir, "rev-parse", "HEAD^{tree}"), "-p", baseSha, "-p", modeChild, "-m", "merge date and mode")
    await t.test("manifest mode change in a merge is rejected", () => assert.throws(() => compareSource(dir, baseSha, modeMerge), /mode changes/))
    const lockOnBase = run(dir, "commit-tree", run(dir, "rev-parse", `${lockSha}^{tree}`), "-p", baseSha, "-m", "date and lock")
    run(dir, "replace", lockOnBase, finalSha)
    await t.test("replacement ref is rejected", () => assert.throws(() => compareSource(dir, baseSha, lockOnBase), /replacement refs are not allowed/))
    run(dir, "replace", "-d", lockOnBase)
    const orphan = run(dir, "commit-tree", run(dir, "rev-parse", `${finalSha}^{tree}`), "-m", "orphan")
    await writeFile(join(dir, ".git/info/grafts"), `${orphan} ${baseSha}\n`)
    await t.test("graft is rejected", () => assert.throws(() => compareSource(dir, baseSha, orphan), /grafts are not allowed/))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("site, immutable archive, notes and isolated HTTP accept only the date projection", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "flow-date-artifact-"))
  const sites = [join(dir, "base"), join(dir, "final")]
  try {
    for (const [index, site] of sites.entries()) {
      const manifest = index ? next : base
      await mkdir(join(site, "r/v0.1.0"), { recursive: true })
      await mkdir(join(site, "en/changelog"), { recursive: true })
      await mkdir(join(site, "ja/changelog"), { recursive: true })
      const release = manifest.versions["v0.1.0"].release
      await writeFile(join(site, "r/changelog.json"), JSON.stringify({ source: "registry/releases/manifest.json", releases: [{ version: "v0.1.0", ...release }] }))
      for (const locale of ["en", "ja"]) await writeFile(join(site, locale, "changelog/index.html"), `<time datetime="${release.date}">${release.date}</time>`)
      for (const name of [...Object.keys(manifest.versions["v0.1.0"].files), ...Object.keys(manifest.versions["v0.1.0"].packages)]) {
        const source = join(root, "registry/releases/v0.1.0", name)
        await copyFile(source, join(site, "r/v0.1.0", name))
        if (name.endsWith(".json") && name !== "catalog.json") await copyFile(source, join(site, "r", name))
      }
      await copyFile(join(site, "r/v0.1.0/catalog.json"), join(site, "r/catalog.json"))
      await writeFile(join(dir, index ? "final.md" : "base.md"), renderReleaseNotes("v0.1.0", release))
    }
    const args = [...sites, date, join(dir, "base.md"), join(dir, "final.md")]
    assert.equal((await compareArtifacts(...args)).immutableJson, 113)
    assert.equal((await checkIsolatedHttp(sites[1], next)).packages, 1)
    const snapshot = { source_hashes: { "registry/releases/manifest.json": "base-manifest-hash" }, site_files: {} }
    async function addSnapshotFiles(folder, prefix = "") {
      for (const entry of await readdir(join(folder, prefix), { withFileTypes: true })) {
        const path = join(prefix, entry.name)
        if (entry.isDirectory()) await addSnapshotFiles(folder, path)
        else snapshot.site_files[path.replaceAll("\\", "/")] = sha256(await readFile(join(folder, path)))
      }
    }
    const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
    await addSnapshotFiles(sites[0])
    assert.equal((await verifyBaselineSnapshot(snapshot, sites[0], { baseManifestSha256: "base-manifest-hash" })).files, Object.keys(snapshot.site_files).length)
    delete snapshot.site_files["en/changelog/index.html"]
    await assert.rejects(verifyBaselineSnapshot(snapshot, sites[0], { baseManifestSha256: "base-manifest-hash" }), /snapshot file set differs/)
    await writeFile(join(sites[1], "extra.js"), "unrelated")
    await assert.rejects(compareArtifacts(...args), /path set changed/)
    await rm(join(sites[1], "extra.js"))
    await writeFile(join(sites[1], "en/changelog/index.html"), "<time>changed behavior</time>")
    await assert.rejects(compareArtifacts(...args), /new date absent/)
    await writeFile(join(sites[1], "en/changelog/index.html"), `<time datetime="${date.after}">${date.after}</time>`)
    // The release date may change only inside <time>; a new date that already appears elsewhere stays allowed
    for (const [index, extra] of [[0, date.before], [1, date.after]]) await writeFile(join(sites[index], "en/changelog/index.html"), `<time datetime="${index ? date.after : date.before}">${index ? date.after : date.before}</time><meta content="${extra}">`)
    await t.test("unrelated old date changed in HTML is rejected", async () => assert.rejects(compareArtifacts(...args), /outside release <time>/))
    for (const index of [0, 1]) await writeFile(join(sites[index], "en/changelog/index.html"), `<time datetime="${index ? date.after : date.before}">${index ? date.after : date.before}</time><p>${date.after}</p>`)
    await t.test("unrelated same new date preserved in HTML is accepted", async () => assert.deepEqual((await compareArtifacts(...args)).changed.sort(), ["en/changelog/index.html", "ja/changelog/index.html", "r/changelog.json"]))
    await writeFile(join(sites[1], "r/v0.1.0/button.json"), "{}")
    await assert.rejects(compareArtifacts(...args), /unexpected site artifact change/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("missing, wrong-base or failed prior evidence cannot be carried to final SHA", async () => {
  await assert.rejects(verifyPriorEvidence({}, "a".repeat(40), "b".repeat(40)), /base SHA differs/)
  await assert.rejects(verifyPriorEvidence({ baseSha: "a".repeat(40), baseTree: "c".repeat(40) }, "a".repeat(40), "b".repeat(40)), /base tree differs/)
  await assert.rejects(verifyPriorEvidence({ baseSha: "a".repeat(40), baseTree: "b".repeat(40) }, "a".repeat(40), "b".repeat(40)), /paths are required/)
})

test("complete two-run Mac and one-run Linux evidence bind to the same base SHA", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "flow-date-evidence-"))
  const baseSha = "a".repeat(40)
  const baseTree = "b".repeat(40)
  const detail = {
    counts: { passed: 1 },
    pageErrors: { reports: 0, unexplained: 0, consoleProduct: 0, environment: 0, resizeObserver: 0, consoleEnvironment: 0 },
    pointerGuard: { retried: 0, delivered: 0, unverified: 0 },
    vite: { hmrUpdate: 0, pageReload: 0, depsOptimized: 0 },
    anomalies: { v8Fatal: 0, sigabrt: 0, connectionRefused: 0, portInUse: 0 },
  }
  const steps = ["typecheck", "preview:build", "test:tokens", "test:ssr", "test:patterns", "test:pages", "test:components"]
  const summary = [1, 2].flatMap((run) => steps.map((step, index) => ({ run, step, exit: 0, started: `2026-12-07T${run === 1 ? "00" : "02"}:${String(24 + index).padStart(2, "0")}:00+0900`, ended: `2026-12-07T${run === 1 ? "00" : "02"}:${String(25 + index).padStart(2, "0")}:00+0900`, head: baseSha.slice(0, 7), detail })))
  const linux = { verdict: "pass", reasons: [], sha: baseSha, steps, runId: "123", runAttempt: "1" }
  const artifact = join(dir, "linux-artifact.zip")
  const verdictFile = join(dir, "linux-verdict.json")
  const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
  try {
    await writeFile(join(dir, "verdict.json"), JSON.stringify({ verdict: "pass", reasons: [] }))
    await writeFile(join(dir, "summary.jsonl"), summary.map(JSON.stringify).join("\n") + "\n")
    await writeFile(join(dir, "runs.jsonl"), [1, 2].map((run) => JSON.stringify({ run, sameHead: true, dirty: 0 })).join("\n") + "\n")
    await writeFile(join(dir, "env.json"), JSON.stringify({ os: "macOS 15", node: "v26.14.0", nodeLts: "Krypton", workers: 3 }))
    // The real full-pair format: full-common.sh log() and lock.pl event() prefix a timestamp, and power() keeps the quotes printed by pmset
    const lock = "/repo/.git/flow-design-verify.lock"
    const eventLines = [`2026-12-07 00:22:42 lock acquired ${lock} pid=1 waited=0s`, "2026-12-07 00:22:42 env {}", ...[1, 2].flatMap((run) => [`2026-12-07 ${run === 1 ? "00:23:23" : "02:23:23"} run ${run} start head=${baseSha} dirty=0 load={ 1.69 1.90 1.90 } power='AC Power'`, `2026-12-07 ${run === 1 ? "00:40:21" : "02:40:21"} run ${run} end head=${baseSha} dirty=0 same-head=yes power='AC Power'`]), '2026-12-07 02:40:22 verdict exit=0 {"verdict":"pass","reasons":[]}', `2026-12-07 02:40:22 lock released ${lock} pid=1 exit=0`]
    await writeFile(join(dir, "events.log"), eventLines.join("\n") + "\n")
    await writeFile(verdictFile, JSON.stringify(linux))
    await writeFile(artifact, "archive")
    const input = { baseSha, baseTree, mac: { dir }, linux: { verdict: verdictFile, artifact, artifactSha256: sha256(Buffer.from("archive")) } }
    assert.equal((await verifyPriorEvidence(input, baseSha, baseTree)).linux.runId, "123")
    assert.equal((await verifyPriorEvidence(input, baseSha, baseTree, { expectedSharedLock: lock })).linux.runId, "123")
    const otherLock = "/other/common/.git/flow-design-verify.lock"
    await writeFile(join(dir, "events.log"), eventLines.map((line) => line.replaceAll(lock, otherLock)).join("\n") + "\n")
    await t.test("another lock path is rejected when the reviewed common Git path is known", async () =>
      assert.rejects(verifyPriorEvidence(input, baseSha, baseTree, { expectedSharedLock: lock }), /path differs from trusted common Git lock/))
    await t.test("the same full alternate lock path is accepted when independently bound", async () =>
      assert.equal((await verifyPriorEvidence(input, baseSha, baseTree, { expectedSharedLock: otherLock })).linux.runId, "123"))
    await writeFile(join(dir, "events.log"), eventLines.join("\n") + "\n")
    for (const [name, lines, pattern] of [
      ["reordered run markers are rejected", [...eventLines].reverse(), /out of time order|acquisition missing/],
      ["different release PID is rejected", eventLines.map((line) => line.replace(`${lock} pid=1 exit=0`, `${lock} pid=2 exit=0`)), /release with exit 0 missing/],
      ["two lock acquisitions are rejected", [...eventLines.slice(0, 4), eventLines[7].replace("exit=0", "exit=1"), eventLines[0], ...eventLines.slice(4)], /not one lock acquisition/],
      ["battery run is rejected", eventLines.map((line) => line.replace("power='AC Power'", "power='Battery Power'")), /run (start|end) evidence missing/],
      ["duplicate run end is rejected", [...eventLines.slice(0, 6), eventLines[5].replace("same-head=yes", "same-head=no"), ...eventLines.slice(6)], /not one lock acquisition/],
      ["verdict exit one is rejected", eventLines.map((line) => line.replace("verdict exit=0", "verdict exit=1")), /verdict event with exit 0 missing/],
    ]) {
      await writeFile(join(dir, "events.log"), lines.join("\n") + "\n")
      await t.test(name, async () => assert.rejects(verifyPriorEvidence(input, baseSha, baseTree), pattern))
    }
    await writeFile(join(dir, "events.log"), eventLines.join("\n") + "\n")
    await writeFile(join(dir, "summary.jsonl"), summary.slice(0, 13).map(JSON.stringify).join("\n") + "\n")
    await t.test("missing one of fourteen steps is rejected", async () => assert.rejects(verifyPriorEvidence(input, baseSha, baseTree), /13 !== 14/))
    await writeFile(join(dir, "summary.jsonl"), summary.map(JSON.stringify).join("\n") + "\n")
    await writeFile(join(dir, "summary.jsonl"), [{ ...summary[0], ended: summary[0].ended.replace("+0900", "+0000") }, ...summary.slice(1)].map(JSON.stringify).join("\n") + "\n")
    await t.test("mixed Mac summary timezone is rejected", async () => assert.rejects(verifyPriorEvidence(input, baseSha, baseTree), /timezone differs/))
    await writeFile(join(dir, "summary.jsonl"), summary.map(JSON.stringify).join("\n") + "\n")
    await writeFile(verdictFile, JSON.stringify({ ...linux, sha: "c".repeat(40) }))
    await t.test("different Linux checkout is rejected", async () => assert.rejects(verifyPriorEvidence(input, baseSha, baseTree), /checked-out SHA differs/))
    await writeFile(verdictFile, JSON.stringify({ ...linux, runId: 0 }))
    await t.test("zero run ID is rejected", async () => assert.rejects(verifyPriorEvidence(input, baseSha, baseTree), /positive safe integer/))
    await writeFile(verdictFile, JSON.stringify({ ...linux, runAttempt: 1.5 }))
    await t.test("fractional attempt is rejected", async () => assert.rejects(verifyPriorEvidence(input, baseSha, baseTree), /positive safe integer/))
  } finally { await rm(dir, { recursive: true, force: true }) }
})
