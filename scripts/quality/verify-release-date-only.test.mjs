import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtemp, mkdir, writeFile, copyFile, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { renderReleaseNotes } from "../registry/release-notes.mjs"
import { checkIsolatedHttp, compareArtifacts, compareManifest, compareSource, validDate, verifyBaselineSnapshot, verifyPriorEvidence } from "./verify-release-date-only.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const base = JSON.parse(await readFile(join(root, "registry/releases/manifest.json")))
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

test("Git requires the checked base as direct parent and manifest as sole changed file", async () => {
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
    assert.throws(() => compareSource(dir, finalSha, baseSha), /direct date-only child/)
    await writeFile(join(dir, "package-lock.json"), "changed")
    run(dir, "add", ".")
    run(dir, "commit", "-qm", "lock")
    assert.throws(() => compareSource(dir, finalSha, run(dir, "rev-parse", "HEAD")), /source includes code/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("site, immutable archive, notes and isolated HTTP accept only the date projection", async () => {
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
    await writeFile(join(sites[1], "r/v0.1.0/button.json"), "{}")
    await assert.rejects(compareArtifacts(...args), /unexpected site artifact change/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("missing, wrong-base or failed prior evidence cannot be carried to final SHA", async () => {
  await assert.rejects(verifyPriorEvidence({}, "a".repeat(40), "b".repeat(40)), /base SHA differs/)
  await assert.rejects(verifyPriorEvidence({ baseSha: "a".repeat(40), baseTree: "c".repeat(40) }, "a".repeat(40), "b".repeat(40)), /base tree differs/)
  await assert.rejects(verifyPriorEvidence({ baseSha: "a".repeat(40), baseTree: "b".repeat(40) }, "a".repeat(40), "b".repeat(40)), /paths are required/)
})

test("complete two-run Mac and one-run Linux evidence bind to the same base SHA", async () => {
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
  const summary = [1, 2].flatMap((run) => steps.map((step) => ({ run, step, exit: 0, head: baseSha.slice(0, 7), detail })))
  const linux = { verdict: "pass", reasons: [], sha: baseSha, steps, runId: "123", runAttempt: "1" }
  const artifact = join(dir, "linux-artifact.zip")
  const verdictFile = join(dir, "linux-verdict.json")
  const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
  try {
    await writeFile(join(dir, "verdict.json"), JSON.stringify({ verdict: "pass", reasons: [] }))
    await writeFile(join(dir, "summary.jsonl"), summary.map(JSON.stringify).join("\n") + "\n")
    await writeFile(join(dir, "runs.jsonl"), [1, 2].map((run) => JSON.stringify({ run, sameHead: true, dirty: 0 })).join("\n") + "\n")
    await writeFile(join(dir, "env.json"), JSON.stringify({ os: "macOS 15", node: "v26.14.0", nodeLts: "Krypton", workers: 3 }))
    await writeFile(join(dir, "events.log"), ["lock acquired /tmp/lock pid=1 waited=0s", ...[1, 2].flatMap((run) => [`run ${run} start head=${baseSha} dirty=0 load=1 power=AC Power`, `run ${run} end head=${baseSha} dirty=0 same-head=yes power=AC Power`]), "lock released /tmp/lock pid=1 exit=0"].join("\n") + "\n")
    await writeFile(verdictFile, JSON.stringify(linux))
    await writeFile(artifact, "archive")
    const input = { baseSha, baseTree, mac: { dir }, linux: { verdict: verdictFile, artifact, artifactSha256: sha256(Buffer.from("archive")) } }
    assert.equal((await verifyPriorEvidence(input, baseSha, baseTree)).linux.runId, "123")
    await writeFile(join(dir, "summary.jsonl"), summary.slice(0, 13).map(JSON.stringify).join("\n") + "\n")
    await assert.rejects(verifyPriorEvidence(input, baseSha, baseTree), /13 !== 14/)
    await writeFile(join(dir, "summary.jsonl"), summary.map(JSON.stringify).join("\n") + "\n")
    await writeFile(verdictFile, JSON.stringify({ ...linux, sha: "c".repeat(40) }))
    await assert.rejects(verifyPriorEvidence(input, baseSha, baseTree), /checked-out SHA differs/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
