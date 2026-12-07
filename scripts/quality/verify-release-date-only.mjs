/** Prove the narrow release.date exception. This does not replace any full verification gate. */
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { readFile, readdir, stat } from "node:fs/promises"
import { join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { renderReleaseNotes } from "../registry/release-notes.mjs"
import { verifyReleaseHttp } from "./check-release-http.mjs"
import { detailProblems } from "./preview-full-ci.mjs"
import { verdictReasons } from "../verify/verdict.mjs"

const VERSION = "v0.1.0"
const MANIFEST = "registry/releases/manifest.json"
const DATE_ARTIFACTS = ["r/changelog.json", "ja/changelog/index.html", "en/changelog/index.html"]
const STEPS = ["typecheck", "preview:build", "test:tokens", "test:ssr", "test:patterns", "test:pages", "test:components"]
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const git = (repo, ...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
const gitBlob = (repo, object) => execFileSync("git", ["-C", repo, "show", object], { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024 })
const json = (bytes) => JSON.parse(bytes.toString())
const readJson = async (path) => json(await readFile(path))

export function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

export function compareManifest(base, final) {
  assert.equal(base.latest, VERSION)
  assert.equal(final.latest, VERSION)
  assert.equal(base.versions?.[VERSION]?.status, "released")
  assert.equal(final.versions?.[VERSION]?.status, "released")
  const before = base.versions[VERSION].release?.date
  const after = final.versions[VERSION].release?.date
  assert.ok(validDate(before) && validDate(after) && before !== after, "one distinct valid calendar date is required")
  const normalized = structuredClone(final)
  normalized.versions[VERSION].release.date = before
  assert.deepEqual(normalized, base, "manifest has changes besides release.date")
  assert.equal(Object.keys(base.versions[VERSION].files).length, 113, "expected immutable 113 JSON files")
  assert.equal(Object.keys(base.versions[VERSION].packages ?? {}).length, 1, "expected one immutable tarball")
  return { before, after }
}

export function compareSource(repo, baseSha, finalSha) {
  assert.match(baseSha, /^[0-9a-f]{40}$/)
  assert.match(finalSha, /^[0-9a-f]{40}$/)
  let parent
  try { parent = git(repo, "rev-parse", `${finalSha}^`) } catch { throw new Error("final must be a direct date-only child of the verified base") }
  assert.equal(parent, baseSha, "final must be a direct date-only child of the verified base")
  const changed = git(repo, "diff", "--name-only", baseSha, finalSha).split("\n")
  assert.deepEqual(changed, [MANIFEST], "source includes code, test, config, lock, Registry or vendor changes")
  const baseText = gitBlob(repo, `${baseSha}:${MANIFEST}`).toString("utf8")
  const finalText = gitBlob(repo, `${finalSha}:${MANIFEST}`).toString("utf8")
  const base = JSON.parse(baseText)
  const final = JSON.parse(finalText)
  const dates = compareManifest(base, final)
  assert.equal(finalText.replaceAll(dates.after, dates.before), baseText, "manifest bytes changed beyond date text")
  const record = base.versions[VERSION]
  const archivePath = `registry/releases/${VERSION}`
  const archiveNames = git(repo, "ls-tree", "-r", "--name-only", baseSha, archivePath).split("\n").map((path) => path.slice(archivePath.length + 1)).sort()
  assert.deepEqual(archiveNames, [...Object.keys(record.files), ...Object.keys(record.packages)].sort(), "source archive path set differs from immutable manifest")
  for (const [name, hash] of Object.entries(record.files)) assert.equal(sha256(gitBlob(repo, `${baseSha}:${archivePath}/${name}`)), hash, `source archive JSON ${name} differs from manifest`)
  for (const [name, expected] of Object.entries(record.packages)) {
    const bytes = gitBlob(repo, `${baseSha}:${archivePath}/${name}`)
    assert.equal(sha256(bytes), expected.sha256, `source archive tarball ${name} differs from manifest`)
    assert.equal(`sha512-${createHash("sha512").update(bytes).digest("base64")}`, expected.integrity, `source archive tarball ${name} SRI differs`)
  }
  return { ...dates, base, final, baseManifestSha256: sha256(gitBlob(repo, `${baseSha}:${MANIFEST}`)), baseTree: git(repo, "rev-parse", `${baseSha}^{tree}`), finalTree: git(repo, "rev-parse", `${finalSha}^{tree}`) }
}

async function allFiles(root, path = "") {
  const found = []
  for (const entry of await readdir(join(root, path), { withFileTypes: true })) {
    assert.ok(!entry.isSymbolicLink(), `symlink in artifact: ${join(path, entry.name)}`)
    const next = join(path, entry.name)
    if (entry.isDirectory()) found.push(...await allFiles(root, next))
    else if (entry.isFile()) found.push(next.split(sep).join("/"))
    else throw new Error(`unexpected artifact entry: ${next}`)
  }
  return found.sort()
}

export async function compareArtifacts(baseSite, finalSite, source, baseNotes, finalNotes) {
  const oldFiles = await allFiles(baseSite)
  const newFiles = await allFiles(finalSite)
  assert.deepEqual(newFiles, oldFiles, "site artifact path set changed")
  const changed = []
  for (const path of oldFiles) {
    const before = await readFile(join(baseSite, path))
    const after = await readFile(join(finalSite, path))
    if (!before.equals(after)) {
      changed.push(path)
      assert.ok(DATE_ARTIFACTS.includes(path), `unexpected site artifact change: ${path}`)
      const prior = before.toString("utf8")
      const next = after.toString("utf8")
      assert.ok(next.includes(source.after), `${path}: new date absent`)
      assert.equal(next.replaceAll(source.after, source.before), prior, `${path}: change is not date text only`)
    }
  }
  assert.deepEqual(changed.sort(), [...DATE_ARTIFACTS].sort(), "exactly three date artifacts must change")
  for (const [site, manifest] of [[baseSite, source.base], [finalSite, source.final]]) {
    const changelog = await readJson(join(site, "r/changelog.json"))
    assert.deepEqual(changelog, { source: MANIFEST, releases: [{ version: VERSION, ...manifest.versions[VERSION].release }] }, "changelog differs from manifest")
    const fixedDir = join(site, "r", VERSION)
    const names = (await readdir(fixedDir)).sort()
    assert.deepEqual(names, [...Object.keys(manifest.versions[VERSION].files), ...Object.keys(manifest.versions[VERSION].packages)].sort(), "immutable archive set differs")
    for (const [name, expected] of Object.entries(manifest.versions[VERSION].files)) {
      assert.equal(sha256(await readFile(join(fixedDir, name))), expected, `${name}: immutable hash mismatch`)
    }
    for (const [name, expected] of Object.entries(manifest.versions[VERSION].packages)) {
      const bytes = await readFile(join(fixedDir, name))
      assert.equal(sha256(bytes), expected.sha256, `${name}: immutable hash mismatch`)
      assert.equal(`sha512-${createHash("sha512").update(bytes).digest("base64")}`, expected.integrity, `${name}: immutable SRI mismatch`)
    }
  }
  assert.equal(await readFile(baseNotes, "utf8"), renderReleaseNotes(VERSION, source.base.versions[VERSION].release), "base notes differ from manifest")
  assert.equal(await readFile(finalNotes, "utf8"), renderReleaseNotes(VERSION, source.final.versions[VERSION].release), "final notes differ from manifest")
  assert.equal((await readFile(finalNotes, "utf8")).replaceAll(source.after, source.before), await readFile(baseNotes, "utf8"), "notes changed beyond date")
  return { files: oldFiles.length, changed, immutableJson: 113, immutableTarballs: 1 }
}

/** Bind the baseline build to a previously reviewed file-by-file snapshot. */
export async function verifyBaselineSnapshot(snapshot, baseSite, source) {
  assert.ok(snapshot && typeof snapshot.site_files === "object" && snapshot.site_files !== null, "baseline site snapshot missing")
  const files = await allFiles(baseSite)
  assert.deepEqual(Object.keys(snapshot.site_files).sort(), files, "baseline snapshot file set differs")
  for (const path of files) assert.equal(sha256(await readFile(join(baseSite, path))), snapshot.site_files[path], `baseline snapshot differs: ${path}`)
  assert.equal(snapshot.source_hashes?.[MANIFEST], source.baseManifestSha256, "baseline manifest snapshot differs")
  return { files: files.length }
}

/** Reuse the existing distribution HTTP checker against an isolated server; live Pages is a separate gate. */
export async function checkIsolatedHttp(publicRoot, manifest) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost")
      const path = decodeURIComponent(url.pathname)
      if (!path.startsWith("/flow-design/r/") || path.includes("..") || !/^\/flow-design\/r\/[a-z0-9/.-]+$/.test(path)) { res.writeHead(404); res.end(); return }
      const file = resolve(publicRoot, path.slice("/flow-design/".length))
      if (!file.startsWith(resolve(publicRoot) + sep) || !(await stat(file)).isFile()) { res.writeHead(404); res.end(); return }
      res.setHeader("content-type", file.endsWith(".tgz") ? "application/gzip" : "application/json")
      res.end(await readFile(file))
    } catch { res.writeHead(404); res.end() }
  })
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve) })
  try {
    return await verifyReleaseHttp({ baseUrl: `http://127.0.0.1:${server.address().port}/flow-design`, publicRoot, manifest })
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

function lines(value) { return value.trim().split("\n").map(JSON.parse) }
export async function verifyPriorEvidence(evidence, baseSha, baseTree) {
  assert.equal(evidence?.baseSha, baseSha, "evidence base SHA differs")
  assert.equal(evidence?.baseTree, baseTree, "evidence base tree differs")
  assert.ok(evidence.mac?.dir && evidence.linux?.verdict, "Mac and Linux evidence paths are required")
  const mac = evidence.mac.dir
  const verdict = await readJson(join(mac, "verdict.json"))
  const summary = lines(await readFile(join(mac, "summary.jsonl"), "utf8"))
  const runs = lines(await readFile(join(mac, "runs.jsonl"), "utf8"))
  const env = await readJson(join(mac, "env.json"))
  assert.deepEqual(verdict, { verdict: "pass", reasons: [] }, "Mac full-pair verdict is not pass")
  assert.equal(summary.length, 14)
  assert.deepEqual(runs.map((r) => r.run), [1, 2])
  for (const [index, line] of summary.entries()) {
    assert.equal(line.run, Math.floor(index / 7) + 1)
    assert.equal(line.step, STEPS[index % 7])
    assert.ok(typeof line.head === "string" && line.head.length >= 7 && baseSha.startsWith(line.head), "Mac summary HEAD differs")
    assert.deepEqual(detailProblems(line.detail), [], `Mac summary detail ${index + 1} is incomplete`)
  }
  assert.deepEqual(verdictReasons(summary, runs, 14), [], "Mac full-pair raw results do not pass")
  assert.ok(env.os?.startsWith("macOS") && env.node === "v26.14.0" && env.nodeLts && env.workers === 3, "Mac environment differs")
  const events = await readFile(join(mac, "events.log"), "utf8")
  assert.match(events, /lock acquired .* pid=\d+ waited=\d+s/, "Mac shared-lock acquisition missing")
  assert.match(events, /lock released .* pid=\d+ exit=0(?:\n|$)/, "Mac shared-lock release with exit 0 missing")
  for (const run of [1, 2]) {
    assert.match(events, new RegExp(`run ${run} start head=${baseSha} dirty=0 .*power=AC Power`), "Mac run start evidence missing")
    assert.match(events, new RegExp(`run ${run} end head=${baseSha} dirty=0 same-head=yes power=AC Power`), "Mac run end evidence missing")
  }
  const linux = await readJson(evidence.linux.verdict)
  assert.equal(linux.verdict, "pass", "Linux full verdict is not pass")
  assert.deepEqual(linux.reasons, [], "Linux full verdict has reasons")
  assert.equal(linux.sha, baseSha, "Linux checked-out SHA differs")
  assert.deepEqual(linux.steps, STEPS, "Linux step set differs")
  assert.match(String(linux.runId), /^\d+$/, "Linux run ID missing")
  assert.match(String(linux.runAttempt), /^\d+$/, "Linux attempt missing")
  assert.ok(evidence.linux.artifact && evidence.linux.artifactSha256, "Linux full artifact and digest are required")
  assert.equal(sha256(await readFile(evidence.linux.artifact)), evidence.linux.artifactSha256, "Linux artifact digest differs")
  return { mac: { dir: mac, summarySha256: sha256(await readFile(join(mac, "summary.jsonl"))), verdictSha256: sha256(await readFile(join(mac, "verdict.json"))) }, linux: { runId: linux.runId, runAttempt: linux.runAttempt, verdictSha256: sha256(await readFile(evidence.linux.verdict)), artifactSha256: evidence.linux.artifactSha256 } }
}

export async function verifyDateOnly(options) {
  const source = compareSource(options.repo, options.baseSha, options.finalSha)
  const artifacts = await compareArtifacts(options.baseSite, options.finalSite, source, options.baseNotes, options.finalNotes)
  const http = { base: await checkIsolatedHttp(options.baseSite, source.base), final: await checkIsolatedHttp(options.finalSite, source.final) }
  const input = await readJson(options.evidence)
  assert.ok(input.baseSiteSnapshot, "baseline site snapshot path is required")
  const snapshot = await verifyBaselineSnapshot(await readJson(input.baseSiteSnapshot), options.baseSite, source)
  const evidence = await verifyPriorEvidence(input, options.baseSha, source.baseTree)
  return { dateOnlyProjectionVerified: true, baseSha: options.baseSha, baseTree: source.baseTree, finalSha: options.finalSha, finalTree: source.finalTree, date: { before: source.before, after: source.after }, artifacts, http, snapshot, evidence, remaining: ["final SHA independent review", "current static checks", "live Pages HTTP", "Registry Vite/Next install", "rights decision", "release owner approval"] }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const keys = ["repo", "baseSha", "finalSha", "baseSite", "finalSite", "baseNotes", "finalNotes", "evidence"]
  const options = Object.fromEntries(process.argv.slice(2).map((arg) => { const at = arg.indexOf("="); return [arg.slice(2, at), arg.slice(at + 1)] }))
  try {
    assert.deepEqual(Object.keys(options).sort(), keys.sort(), "usage: node scripts/quality/verify-release-date-only.mjs --repo=PATH --baseSha=SHA --finalSha=SHA --baseSite=PATH --finalSite=PATH --baseNotes=PATH --finalNotes=PATH --evidence=JSON")
    process.stdout.write(JSON.stringify(await verifyDateOnly(options), null, 2) + "\n")
  } catch (error) {
    process.stderr.write(`release.date scoped verification rejected: ${error.message}\n`)
    process.exitCode = 1
  }
}
