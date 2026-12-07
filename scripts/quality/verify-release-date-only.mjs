/** Prove the narrow release.date exception. This does not replace any full verification gate. */
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { existsSync, realpathSync } from "node:fs"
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
// Read the stored objects only: replacement objects (refs/replace) must not substitute the commits, trees or blobs under review.
const gitEnv = { ...process.env, GIT_NO_REPLACE_OBJECTS: "1" }
const git = (repo, ...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", env: gitEnv, stdio: ["ignore", "pipe", "pipe"] }).trim()
const gitBlob = (repo, object) => execFileSync("git", ["-C", repo, "show", object], { env: gitEnv, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024 })
/** Tree and parents from the raw commit object (grafts and replacement objects do not apply to cat-file with gitEnv). */
function commitHeader(repo, sha) {
  assert.equal(git(repo, "rev-parse", "--verify", `${sha}^{commit}`), sha, "commit identity differs")
  const header = git(repo, "cat-file", "commit", sha).split("\n\n")[0].split("\n")
  const tree = header.find((line) => line.startsWith("tree "))?.slice(5)
  assert.match(tree ?? "", /^[0-9a-f]{40}$/, "commit tree is invalid")
  assert.equal(git(repo, "cat-file", "-t", tree), "tree", "commit tree is invalid")
  return { tree, parents: header.filter((line) => line.startsWith("parent ")).map((line) => line.slice(7)) }
}
const SHARED_LOCK = /^lock acquired (.+\/flow-design-verify\.lock) pid=([1-9]\d*) waited=\d+s$/
/** Offsets where prior and next differ; each difference must be a whole occurrence of before (prior) and after (next) at the same offset. */
export function dateOffsets(prior, next, before, after) {
  assert.equal(next.length, prior.length, "change is not date text only")
  const offsets = []
  for (let i = 0; i < prior.length; i++) {
    if (prior[i] === next[i]) continue
    let start = -1
    for (let j = Math.max(0, i - before.length + 1); j <= i && start < 0; j++) if (prior.startsWith(before, j) && next.startsWith(after, j)) start = j
    assert.ok(start >= 0, "change is not date text only")
    offsets.push(start)
    i = start + before.length - 1
  }
  return offsets
}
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
  assert.equal(git(repo, "for-each-ref", "--format=%(refname)", "refs/replace"), "", "Git replacement refs are not allowed")
  assert.ok(!existsSync(resolve(repo, git(repo, "rev-parse", "--git-path", "info/grafts"))), "Git grafts are not allowed")
  let finalCommit
  try { finalCommit = commitHeader(repo, finalSha) } catch { throw new Error("final must be a direct date-only child of the verified base") }
  let dateCommitSha = finalSha
  if (finalCommit.parents.length === 2) {
    assert.equal(finalCommit.parents[0], baseSha, "merge first parent must be the verified base")
    dateCommitSha = finalCommit.parents[1]
    const dateCommit = commitHeader(repo, dateCommitSha)
    assert.deepEqual(dateCommit.parents, [baseSha], "merge second parent must be a direct date-only child of the verified base")
    assert.equal(finalCommit.tree, dateCommit.tree, "merge tree must equal the date-only second parent tree")
  } else {
    assert.deepEqual(finalCommit.parents, [baseSha], "final must be a direct date-only child of the verified base")
  }
  const baseCommit = commitHeader(repo, baseSha)
  const changed = git(repo, "diff-tree", "-r", "--no-renames", "--raw", "--no-abbrev", baseCommit.tree, finalCommit.tree).split("\n")
  const change = /^:100644 100644 [0-9a-f]{40} [0-9a-f]{40} M\t(.+)$/.exec(changed[0] ?? "")
  assert.ok(changed.length === 1 && change?.[1] === MANIFEST, "source includes code, test, config, lock, Registry, vendor or mode changes")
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
  return { ...dates, base, final, dateCommitSha, baseManifestSha256: sha256(gitBlob(repo, `${baseSha}:${MANIFEST}`)), baseTree: baseCommit.tree, finalTree: finalCommit.tree }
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
      let offsets
      try { offsets = dateOffsets(prior, next, source.before, source.after) } catch { throw new Error(`${path}: change is not date text only`) }
      if (path.endsWith(".html")) {
        const oldTag = `<time datetime="${source.before}">${source.before}</time>`
        const newTag = `<time datetime="${source.after}">${source.after}</time>`
        assert.equal(prior.split(oldTag).length, 2, `${path}: one release <time> is required`)
        assert.equal(next, prior.replace(oldTag, newTag), `${path}: change outside release <time>`)
      } else {
        assert.equal(offsets.length, 1, `${path}: exactly one JSON date occurrence must change`)
      }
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
  assert.deepEqual(dateOffsets(await readFile(baseNotes, "utf8"), await readFile(finalNotes, "utf8"), source.before, source.after).length, 1, "notes must change in one date occurrence only")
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
export async function verifyPriorEvidence(evidence, baseSha, baseTree, { expectedSharedLock } = {}) {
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
  // events.log of one full-pair invocation (full-common.sh log() and lock.pl event()): one shared-lock acquisition, run 1, run 2, and the release by the same pid with exit 0
  const marks = (await readFile(join(mac, "events.log"), "utf8")).split("\n")
    .filter((line) => /^(?:\d{4}-\d\d-\d\d \d\d:\d\d:\d\d )?(?:lock (?:acquired|released) |run \d+ (?:start|end) |verdict exit=)/.test(line))
    .map((line) => {
      const match = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) (.*)$/.exec(line)
      assert.ok(match, "Mac control event lacks timestamp")
      const iso = match[1].replace(" ", "T") + "Z"
      assert.equal(new Date(iso).toISOString(), iso.replace("Z", ".000Z"), "Mac control event timestamp is invalid")
      return { time: match[1], event: match[2] }
    })
  assert.equal(marks.length, 7, "Mac events are not one lock acquisition, two consecutive runs, verdict and one release")
  for (let i = 1; i < marks.length; i++) assert.ok(marks[i - 1].time <= marks[i].time, "Mac control events are out of time order")
  const lock = SHARED_LOCK.exec(marks[0].event)
  assert.ok(lock, "Mac shared-lock acquisition missing")
  if (expectedSharedLock !== undefined) assert.equal(lock[1], expectedSharedLock, "Mac shared-lock path differs from trusted common Git lock")
  const bounds = []
  for (const [at, run] of [[1, 1], [3, 2]]) {
    assert.match(marks[at].event, new RegExp(`^run ${run} start head=${baseSha} dirty=0 load=.* power='AC Power'$`), "Mac run start evidence missing")
    assert.equal(marks[at + 1].event, `run ${run} end head=${baseSha} dirty=0 same-head=yes power='AC Power'`, "Mac run end evidence missing")
    assert.ok(marks[at].time < marks[at + 1].time, "Mac run has no positive interval")
    bounds.push([marks[at].time, marks[at + 1].time])
  }
  assert.ok(marks[2].time < marks[3].time, "Mac runs overlap or are out of order")
  assert.match(marks[5].event, /^verdict exit=0 (\{.*\})$/, "Mac verdict event with exit 0 missing")
  assert.deepEqual(JSON.parse(marks[5].event.slice("verdict exit=0 ".length)), verdict, "Mac verdict event differs from verdict.json")
  assert.equal(marks[6].event, `lock released ${lock[1]} pid=${lock[2]} exit=0`, "Mac shared-lock release with exit 0 missing")
  const summaryOffset = String(summary[0].started ?? "").slice(-5)
  for (const [index, line] of summary.entries()) {
    assert.equal(line.exit, 0, `Mac summary exit ${index + 1} is nonzero`)
    const start = String(line.started ?? "").slice(0, 19).replace("T", " ")
    const end = String(line.ended ?? "").slice(0, 19).replace("T", " ")
    assert.match(String(line.started ?? ""), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d{4}$/)
    assert.match(String(line.ended ?? ""), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d{4}$/)
    assert.equal(line.started.slice(-5), summaryOffset, "Mac summary timezone differs")
    assert.equal(line.ended.slice(-5), summaryOffset, "Mac summary timezone differs")
    const [runStart, runEnd] = bounds[Math.floor(index / 7)]
    assert.ok(runStart <= start && start <= end && end <= runEnd, `Mac summary ${index + 1} is outside run interval`)
    if (index % 7) assert.ok(summary[index - 1].ended <= line.started, `Mac summary ${index + 1} overlaps prior step`)
  }
  const linux = await readJson(evidence.linux.verdict)
  assert.equal(linux.verdict, "pass", "Linux full verdict is not pass")
  assert.deepEqual(linux.reasons, [], "Linux full verdict has reasons")
  assert.equal(linux.sha, baseSha, "Linux checked-out SHA differs")
  assert.deepEqual(linux.steps, STEPS, "Linux step set differs")
  for (const [value, label] of [[linux.runId, "run ID"], [linux.runAttempt, "attempt"]]) {
    assert.ok((typeof value === "string" && /^[1-9]\d*$/.test(value) || typeof value === "number" && Number.isSafeInteger(value) && value > 0) && Number.isSafeInteger(Number(value)), `Linux ${label} must be a positive safe integer`)
  }
  assert.ok(evidence.linux.artifact && evidence.linux.artifactSha256, "Linux full artifact and digest are required")
  assert.equal(sha256(await readFile(evidence.linux.artifact)), evidence.linux.artifactSha256, "Linux artifact digest differs")
  return { mac: { dir: mac, summarySha256: sha256(await readFile(join(mac, "summary.jsonl"))), verdictSha256: sha256(await readFile(join(mac, "verdict.json"))) }, linux: { runId: linux.runId, runAttempt: linux.runAttempt, verdictSha256: sha256(await readFile(evidence.linux.verdict)), artifactSha256: evidence.linux.artifactSha256 } }
}

/**
 * This is a local differential check, not a publication gate. The evidence JSON
 * contains caller-controlled paths and a caller-controlled digest. A trusted
 * caller must separately bind the baseline raw/evaluated records and artifact
 * to the GitHub run, attempt, checkout and API digest, bind the Mac output to
 * its reviewed run, and use a fresh final-SHA site build. This function never
 * returns publicationDecisionEligible=true from local inputs.
 */
export async function verifyDateOnly(options) {
  const source = compareSource(options.repo, options.baseSha, options.finalSha)
  const artifacts = await compareArtifacts(options.baseSite, options.finalSite, source, options.baseNotes, options.finalNotes)
  const http = { base: await checkIsolatedHttp(options.baseSite, source.base), final: await checkIsolatedHttp(options.finalSite, source.final) }
  const input = await readJson(options.evidence)
  assert.ok(input.baseSiteSnapshot, "baseline site snapshot path is required")
  const snapshot = await verifyBaselineSnapshot(await readJson(input.baseSiteSnapshot), options.baseSite, source)
  const evidence = await verifyPriorEvidence(input, options.baseSha, source.baseTree, { expectedSharedLock: options.expectedSharedLock })
  return {
    dateOnlyProjectionVerified: true,
    publicationDecisionEligible: false,
    evidenceAuthentication: "unverified-local-input",
    baseSha: options.baseSha,
    baseTree: source.baseTree,
    finalSha: options.finalSha,
    finalTree: source.finalTree,
    date: { before: source.before, after: source.after },
    artifacts, http, snapshot, evidence,
    remaining: [
      "independent GitHub API authentication of baseline raw/evaluated evidence and artifact for the same base SHA, run, attempt and API digest",
      "authenticated origin of the Mac full-pair directory",
      "fresh site build from the final SHA",
      "final SHA main push Quality run with every required job (publication-gate)",
      "final SHA independent review", "current static checks", "live Pages HTTP", "Registry Vite/Next install", "rights decision",
    ],
  }
}

// Compare real paths (macOS /tmp is a symlink to /private/tmp), so a direct run never ends with exit 0 and no output.
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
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
