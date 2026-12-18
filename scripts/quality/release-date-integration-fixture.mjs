/** Date-only evidence bridge for the Quality judge. Mac evidence remains a release preflight. */
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, realpathSync } from "node:fs"
import { lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, delimiter, dirname, isAbsolute, join, resolve, sep } from "node:path"
import { githubRequest, verifiedArtifact } from "./github-artifact.mjs"
import { checkIsolatedHttp, compareArtifacts, compareSource, verifyDateOnly } from "./verify-release-date-only.mjs"

const REPOSITORY = "ISSEI51/flow-design"
const API_ORIGIN = `https://api.github.com/repos/${REPOSITORY}`
const REQUIRED = ["plan", "static", "registry-install", "site-browser", "preview-full"]
const ALL_JOBS = [...REQUIRED, "preview-full-run1", "preview-full-review", "preview-scoped"]
const STEPS = ["typecheck", "preview:build", "test:tokens", "test:ssr", "test:patterns", "test:pages", "test:components"]
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const positive = (value) => Number.isSafeInteger(value) && value > 0
const requireValue = (condition, message) => { if (!condition) throw new Error(message) }
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1" } }).trim()

/**
 * Production transport: every metadata response is read from this repository's authenticated GitHub API, through
 * githubRequest (a bounded retry on HTTP 5xx and network errors, 30 s per attempt). retry: githubRequest's options, for tests.
 */
export function githubGet(token, fetchImpl = fetch, retry = {}) {
  requireValue(typeof token === "string" && token.length > 0, "GitHub token is required")
  return async (path) => {
    requireValue(path === "/actions/workflows/quality.yml" ||
      /^\/actions\/runs\/[1-9]\d*$/.test(path) ||
      /^\/actions\/runs\/[1-9]\d*\/attempts\/[1-9]\d*$/.test(path) ||
      /^\/actions\/runs\/[1-9]\d*\/attempts\/[1-9]\d*\/jobs\?per_page=100$/.test(path) ||
      /^\/actions\/runs\/[1-9]\d*\/artifacts\?per_page=100$/.test(path) ||
      /^\/git\/commits\/[a-f0-9]{40}$/.test(path), "invalid GitHub API path")
    const result = await githubRequest(`${API_ORIGIN}${path}`, {
      redirect: "error",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      read: (response) => response.json(), label: `GET ${path}`, fetchImpl, ...retry,
    })
    requireValue(result.ok, `GitHub API ${path} returned HTTP ${result.status}`)
    return result.body
  }
}

/**
 * GitHub artifact ZIPs redirect to storage; follow once over HTTPS without any API credential. The storage request keeps
 * the caller's signal, so the attempt's timeout (githubRequest) also covers the download from storage.
 */
export async function artifactFetchWithoutCredentialForward(fetchImpl, url, options) {
  requireValue(/^https:\/\/api\.github\.com\/repos\/ISSEI51\/flow-design\/actions\/artifacts\/[1-9]\d*\/zip$/.test(url),
    "invalid GitHub artifact URL")
  const response = await fetchImpl(url, { ...options, redirect: "manual" })
  if (![301, 302, 303, 307, 308].includes(response.status)) return response
  const location = response.headers.get("location")
  const target = location && new URL(location, url)
  requireValue(target?.protocol === "https:" && !target.username && !target.password, "invalid GitHub artifact redirect")
  return fetchImpl(target.href, { redirect: "error", headers: { Accept: "application/octet-stream" }, ...(options?.signal ? { signal: options.signal } : {}) })
}

/**
 * The baseline must be a complete main push Quality attempt. A reviewed raw
 * failure is accepted only when GitHub's current-attempt review and judge jobs
 * completed and the authenticated verdict carries the bound review decision.
 * Quality uploads retain artifacts for seven days; expired evidence is rejected.
 * The injected get/fetch functions are for tests; a trusted caller must use
 * githubGet with the GitHub token, not caller-provided JSON metadata.
 */
export async function verifyBaselineGithub({ get, fetchImpl = fetch, token, baseSha, baseTree, runId, attempt, linuxVerdict, linuxArtifact }) {
  requireValue(typeof get === "function" && token && positive(runId) && positive(attempt) &&
    /^[a-f0-9]{40}$/.test(baseSha) && /^[a-f0-9]{40}$/.test(baseTree), "baseline GitHub identity is incomplete")
  const [workflow, latest, run, commit, jobs] = await Promise.all([
    get("/actions/workflows/quality.yml"),
    get(`/actions/runs/${runId}`),
    get(`/actions/runs/${runId}/attempts/${attempt}`),
    get(`/git/commits/${baseSha}`),
    get(`/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`),
  ])
  requireValue(positive(workflow?.id) && workflow.path === ".github/workflows/quality.yml" &&
    latest?.id === runId && latest?.run_attempt === attempt && latest?.head_sha === baseSha &&
    latest?.repository?.full_name === REPOSITORY && latest?.head_branch === "main" &&
    latest?.event === "push" && latest?.status === "completed" &&
    run?.id === runId && run?.run_attempt === attempt && run?.workflow_id === workflow.id &&
    run?.repository?.full_name === REPOSITORY && run?.head_sha === baseSha &&
    run?.head_branch === "main" && run?.event === "push" && run?.status === "completed" &&
    run?.conclusion === latest.conclusion && commit?.tree?.sha === baseTree,
  "baseline is not the latest main Quality attempt at the requested checkout/tree")
  const rows = jobs?.jobs
  requireValue(Array.isArray(rows) && jobs.total_count === ALL_JOBS.length && rows.length === ALL_JOBS.length &&
    new Set(rows.map((job) => job.name)).size === ALL_JOBS.length &&
    new Set(rows.map((job) => job.id)).size === ALL_JOBS.length &&
    rows.every((job) => ALL_JOBS.includes(job.name) && positive(job.id) && job.run_id === runId &&
      job.head_sha === baseSha && job.status === "completed"), "baseline Quality job set or identity differs")
  const job = (name) => rows.find((row) => row.name === name)
  requireValue(REQUIRED.every((name) => job(name)?.conclusion === "success") &&
    job("preview-scoped")?.conclusion === "skipped", "baseline required Quality jobs did not succeed")
  const raw = run.conclusion === "success" && job("preview-full-run1")?.conclusion === "success" &&
    job("preview-full-review")?.conclusion === "skipped"
  const evaluated = run.conclusion === "failure" && job("preview-full-run1")?.conclusion === "failure" &&
    job("preview-full-review")?.conclusion === "success"
  requireValue(raw || evaluated, "baseline run is neither raw pass nor reviewed raw failure")
  const request = { repository: REPOSITORY, token, get,
    fetchImpl: (url, options) => artifactFetchWithoutCredentialForward(fetchImpl, url, options), runId, attempt, sha: baseSha }
  const [rawArtifact, verdictArtifact] = await Promise.all([
    verifiedArtifact({ ...request, suffix: "run1" }),
    verifiedArtifact({ ...request, suffix: "verdict", file: "verdict.json" }),
  ])
  const verdict = JSON.parse(verdictArtifact.content)
  requireValue(verdict?.verdict === "pass" && Array.isArray(verdict.reasons) && verdict.reasons.length === 0 &&
    verdict.sha === baseSha && verdict.tree === baseTree && verdict.runId === String(runId) &&
    verdict.runAttempt === String(attempt) && JSON.stringify(verdict.steps) === JSON.stringify(STEPS) &&
    verdict.records?.run1?.eventsLog === true && verdict.records.run1.stepLogs === 7 &&
    positive(verdict.records.run1.artifactFiles), "authenticated baseline verdict is incomplete")
  requireValue(verdict.rawArtifact?.id === rawArtifact.id && verdict.rawArtifact?.digest === rawArtifact.digest &&
    verdict.rawArtifact?.zipSha256 === rawArtifact.zipSha256, "verdict identifies a different raw artifact")
  requireValue(raw ? verdict.decision === "raw-pass" && (!verdict.rawVerdict || verdict.rawVerdict === "pass") :
    verdict.decision === "evaluated-failures" && verdict.rawVerdict === "fail" &&
    Array.isArray(verdict.failedTests) && verdict.failedTests.length > 0 &&
    typeof verdict.reviewer === "string" && verdict.reviewer.length > 0,
  "baseline decision differs from the GitHub job outcomes")
  requireValue((linuxVerdict === undefined && linuxArtifact === undefined) ||
    (linuxVerdict !== undefined && linuxArtifact !== undefined &&
      (await readFile(linuxVerdict, "utf8")) === verdictArtifact.content &&
      sha256(await readFile(linuxArtifact)) === rawArtifact.zipSha256),
  "local Linux evidence differs from authenticated GitHub artifact bytes")
  const current = await get(`/actions/runs/${runId}`)
  requireValue(current?.id === runId && current?.run_attempt === attempt && current?.head_sha === baseSha &&
    current?.status === "completed" && current?.conclusion === run.conclusion,
  "baseline Quality run changed during artifact verification")
  return { runId, attempt, sha: baseSha, tree: baseTree, decision: verdict.decision,
    localVerdictSha256: sha256(Buffer.from(verdictArtifact.content)), localRawZipSha256: rawArtifact.zipSha256,
    rawArtifact: { id: rawArtifact.id, digest: rawArtifact.digest },
    verdictArtifact: { id: verdictArtifact.id, digest: verdictArtifact.digest } }
}

/** CI transport has no caller-supplied metadata or fetch implementation. */
export async function verifyBaselineGithubCi({ token, baseSha, baseTree, runId, attempt, linuxVerdict, linuxArtifact }) {
  return verifyBaselineGithub({ get: githubGet(token), token, baseSha, baseTree, runId, attempt,
    linuxVerdict, linuxArtifact })
}

/** A SHA-bound inventory pointer for later audit, never proof that Mac verification ran. */
export function readMacInventoryAudit({ repo, source, baseSha, runId, attempt }) {
  requireValue(source?.dateCommitSha && source?.baseTree, "date commit is missing")
  const raw = git(repo, "cat-file", "commit", source.dateCommitSha)
  const message = raw.slice(raw.indexOf("\n\n") + 2)
  const field = (key) => {
    const values = message.split("\n").filter((line) => line.startsWith(`${key}: `))
    requireValue(values.length === 1, `expected exactly one ${key} audit trailer`)
    return values[0].slice(key.length + 2)
  }
  const runMatch = /^([1-9]\d*)\/([1-9]\d*)$/.exec(field("Linux-Base-Run"))
  requireValue(runMatch && positive(Number(runMatch[1])) && positive(Number(runMatch[2])), "Linux run audit trailer is invalid")
  const auditedRunId = Number(runMatch[1])
  const auditedAttempt = Number(runMatch[2])
  requireValue((runId === undefined || runId === auditedRunId) &&
    (attempt === undefined || attempt === auditedAttempt) &&
    field("Mac-Pair-Review") === "flow-design-mac-pair-review/v1" &&
    field("Mac-Base") === `${baseSha} ${source.baseTree}`,
  "date commit audit trailer identifies another base or run")
  const inventory = /^sha256=([a-f0-9]{64}) files=([1-9]\d*) runs=2 stages=14 shared-lock=verified$/.exec(field("Mac-Inventory"))
  requireValue(inventory && positive(Number(inventory[2])), "Mac inventory audit trailer is invalid")
  return { dateCommitSha: source.dateCommitSha, runId: auditedRunId, attempt: auditedAttempt,
    inventorySha256: inventory[1], files: Number(inventory[2]),
    authentication: "unverified-commit-message", publicationDecisionEligible: false }
}

/** Hash every Mac evidence file; a trusted reviewer adapter must authenticate this complete inventory. */
export async function macInventory(dir) {
  const root = await lstat(dir)
  requireValue(root.isDirectory() && !root.isSymbolicLink(), "Mac evidence root is not a real directory")
  const entries = []
  async function visit(relative = "") {
    for (const item of await readdir(join(dir, relative), { withFileTypes: true })) {
      const path = join(relative, item.name)
      const full = join(dir, path)
      const info = await lstat(full)
      requireValue(!info.isSymbolicLink(), `Mac evidence contains a symlink: ${path}`)
      if (info.isDirectory()) await visit(path)
      else {
        requireValue(info.isFile(), `Mac evidence contains a non-file: ${path}`)
        entries.push([path.split(sep).join("/"), sha256(await readFile(full))])
      }
    }
  }
  await visit()
  entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  for (const name of ["verdict.json", "summary.jsonl", "runs.jsonl", "env.json", "events.log"]) {
    requireValue(entries.some(([path]) => path === name), `Mac evidence is missing ${name}`)
  }
  return { files: entries.length, sha256: sha256(Buffer.from(JSON.stringify(entries))) }
}

/** Local test fixture only: an injected callback cannot establish publication-grade Mac provenance. */
export async function bindReviewedMac({ dir, baseSha, baseTree, authenticateMac }) {
  requireValue(typeof authenticateMac === "function", "trusted Mac review adapter is required")
  const inventory = await macInventory(dir)
  const review = await authenticateMac({ sha: baseSha, tree: baseTree, inventorySha256: inventory.sha256 })
  requireValue(review?.decision === "reviewed-pass" && review.sha === baseSha && review.tree === baseTree &&
    review.inventorySha256 === inventory.sha256 && typeof review.reviewId === "string" && review.reviewId.length > 0,
  "Mac evidence is not bound to a trusted reviewed run")
  requireValue(typeof review.sharedLockPath === "string" && isAbsolute(review.sharedLockPath) &&
    basename(review.sharedLockPath) === "flow-design-verify.lock" &&
    resolve(review.sharedLockPath) === review.sharedLockPath,
  "trusted Mac review has no common Git lock path")
  return { ...inventory, reviewId: review.reviewId, sharedLockPath: review.sharedLockPath }
}

/** The snapshot is local until its exact bytes are bound to an independently reviewed baseline record. */
export async function bindReviewedSnapshot({ path, baseSha, baseTree, authenticateSnapshot }) {
  requireValue(typeof authenticateSnapshot === "function", "trusted baseline snapshot adapter is required")
  const snapshotSha256 = sha256(await readFile(path))
  const review = await authenticateSnapshot({ sha: baseSha, tree: baseTree, snapshotSha256 })
  requireValue(review?.decision === "reviewed-baseline" && review.sha === baseSha && review.tree === baseTree &&
    review.snapshotSha256 === snapshotSha256 && typeof review.reviewId === "string" && review.reviewId.length > 0,
  "baseline site snapshot is not bound to a trusted reviewed record")
  return { snapshotSha256, reviewId: review.reviewId }
}

/** Build the final SHA in an absent temporary directory, preserving logs and output for review. */
export async function buildFinalFromCleanCheckout({ repo, finalSha, stage }) {
  requireValue(process.version === "v26.14.0", "Node 26.14.0 is required for the final build")
  assert.match(finalSha, /^[a-f0-9]{40}$/)
  const target = resolve(stage)
  requireValue([resolve(tmpdir()), "/tmp", "/private/tmp"].some((prefix) => target.startsWith(`${prefix}${sep}`)) &&
    !existsSync(target), "final build target must be a new temporary path")
  await mkdir(target)
  const checkout = join(target, "checkout")
  const run = async (label, executable, args, cwd) => {
    const result = spawnSync(executable, args, { cwd, encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}` } })
    await writeFile(join(target, `${label}.log`), `${result.stdout ?? ""}${result.stderr ?? ""}`)
    if (result.error || result.status !== 0) throw new Error(`${label} failed with ${result.status ?? result.error?.message}`)
    return result.stdout
  }
  await run("clone", "git", ["clone", "--shared", "--no-checkout", realpathSync(repo), checkout], target)
  await run("checkout", "git", ["checkout", "--detach", finalSha], checkout)
  requireValue(git(checkout, "rev-parse", "HEAD") === finalSha && git(checkout, "status", "--porcelain") === "",
    "final checkout is not clean at the requested SHA")
  requireValue((await readFile(join(checkout, ".node-version"), "utf8")).trim() === "26.14.0", "final checkout Node version differs")
  await run("npm-ci", "npm", ["ci"], checkout)
  await run("quality-site", "npm", ["run", "quality:site"], checkout)
  await run("quality-artifact", "npm", ["run", "quality:artifact"], checkout)
  const notes = join(target, "release-notes.md")
  const rendered = await run("release-notes", process.execPath, ["scripts/registry/render-release-notes.mjs", "v0.1.0"], checkout)
  await writeFile(notes, rendered)
  requireValue(git(checkout, "rev-parse", "HEAD") === finalSha && git(checkout, "status", "--porcelain") === "",
    "final build changed the checkout")
  return { site: join(checkout, "site/dist"), notes, checkout, sha: finalSha }
}

/**
 * Build both commits under the same fixed Node process and dependency lock.
 * This removes the need to attest an externally supplied baseline site snapshot.
 * It does not authenticate the Mac full-pair or authorize publication.
 */
export async function compareFreshDatePair({ repo, baseSha, finalSha, stage }) {
  const source = compareSource(repo, baseSha, finalSha)
  const root = resolve(stage)
  requireValue([resolve(tmpdir()), "/tmp", "/private/tmp"].some((prefix) => root.startsWith(`${prefix}${sep}`)) &&
    !existsSync(root), "paired build target must be a new temporary path")
  await mkdir(root)
  const base = await buildFinalFromCleanCheckout({ repo, finalSha: baseSha, stage: join(root, "base") })
  const final = await buildFinalFromCleanCheckout({ repo, finalSha, stage: join(root, "final") })
  requireValue(base.sha === baseSha && final.sha === finalSha, "paired build SHA differs")
  const artifacts = await compareArtifacts(base.site, final.site, source, base.notes, final.notes)
  const http = { base: await checkIsolatedHttp(base.site, source.base),
    final: await checkIsolatedHttp(final.site, source.final) }
  return { dateOnlyProjectionVerified: true, publicationDecisionEligible: false,
    baseSha, baseTree: source.baseTree, finalSha, finalTree: source.finalTree,
    date: { before: source.before, after: source.after }, artifacts, http,
    builds: { base: base.checkout, final: final.checkout },
    snapshotAuthentication: "not-required-both-sites-built-in-one-process" }
}

/**
 * Quality's date-only judge: authenticate the prior Linux attempt with GitHub,
 * then build both trees in clean checkouts. The Mac trailer is only an audit
 * pointer; a release coordinator checks the private Mac originals separately.
 */
export async function verifyDateOnlyCiCandidate({ repo, baseSha, finalSha, stage, token,
  runId, attempt, linuxVerdict, linuxArtifact }) {
  const source = compareSource(repo, baseSha, finalSha)
  const audit = readMacInventoryAudit({ repo, source, baseSha, runId, attempt })
  const baseline = await verifyBaselineGithubCi({ token, baseSha, baseTree: source.baseTree,
    runId: audit.runId, attempt: audit.attempt, linuxVerdict, linuxArtifact })
  const projection = await compareFreshDatePair({ repo, baseSha, finalSha, stage })
  return { baseline, audit, projection, scopedEvidenceReady: true, publicationDecisionEligible: false,
    remaining: ["release coordinator must inspect the private baseline Mac full-pair originals and record SHA/tree/inventory digest",
      "final SHA static, Quality required jobs, live Pages, Registry installation and rights decision"] }
}

/**
 * Local pre-publication fixture, never a publication decision. The injected
 * callbacks support regression tests but cannot authenticate Mac raw evidence.
 */
export async function verifyDateOnlyIntegration({ repo, baseSha, finalSha, baseSite, baseNotes, evidencePath,
  stage, github, authenticateMac, authenticateSnapshot, buildFinal = buildFinalFromCleanCheckout, project = verifyDateOnly }) {
  const source = compareSource(repo, baseSha, finalSha)
  const evidenceBytes = await readFile(evidencePath)
  const evidence = JSON.parse(evidenceBytes.toString("utf8"))
  requireValue(evidence.baseSha === baseSha && evidence.baseTree === source.baseTree, "baseline evidence identifies another commit/tree")
  const [baseline, mac, snapshot] = await Promise.all([
    verifyBaselineGithub({ ...github, baseSha, baseTree: source.baseTree,
      linuxVerdict: evidence.linux?.verdict, linuxArtifact: evidence.linux?.artifact }),
    bindReviewedMac({ dir: evidence.mac?.dir, baseSha, baseTree: source.baseTree, authenticateMac }),
    bindReviewedSnapshot({ path: evidence.baseSiteSnapshot, baseSha, baseTree: source.baseTree, authenticateSnapshot }),
  ])
  const built = await buildFinal({ repo, finalSha, stage })
  requireValue(built.sha === finalSha && built.site && built.notes, "final build is not bound to the requested SHA")
  const projection = await project({ repo, baseSha, finalSha, baseSite, finalSite: built.site,
    baseNotes, finalNotes: built.notes, evidence: evidencePath, expectedSharedLock: mac.sharedLockPath })
  requireValue(projection.dateOnlyProjectionVerified === true && projection.publicationDecisionEligible === false &&
    projection.evidenceAuthentication === "unverified-local-input" && projection.baseTree === source.baseTree &&
    projection.finalTree === source.finalTree && projection.finalSha === finalSha,
  "date-only local projection or authentication boundary differs")
  requireValue((await readFile(evidencePath)).equals(evidenceBytes) &&
    sha256(await readFile(evidence.linux.verdict)) === baseline.localVerdictSha256 &&
    sha256(await readFile(evidence.linux.artifact)) === baseline.localRawZipSha256 &&
    (await macInventory(evidence.mac.dir)).sha256 === mac.sha256 &&
    sha256(await readFile(evidence.baseSiteSnapshot)) === snapshot.snapshotSha256,
  "reviewed baseline evidence changed during projection")
  return { localProjectionReady: true, scopedEvidenceReady: false, publicationDecisionEligible: false, baseSha, baseTree: source.baseTree,
    finalSha, finalTree: source.finalTree, baseline, mac, snapshot, finalBuild: { checkout: built.checkout, site: built.site },
    requiredAfterThisFixture: ["final SHA Quality static and required jobs", "live Pages HTTP and SRI", "final SHA Registry Vite/Next install", "rights decision", "existing publication gate"] }
}
