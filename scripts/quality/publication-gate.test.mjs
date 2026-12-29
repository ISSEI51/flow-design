import assert from "node:assert/strict"
import { test } from "node:test"
import { readFile } from "node:fs/promises"
import { preservedVersions, verifyPublication } from "./publication-gate.mjs"

const sha = "a".repeat(40)
const tree = "b".repeat(40)
const repository = "ISSEI51/flow-design"
const env = { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: repository,
  GITHUB_REF: "refs/heads/main", GITHUB_SHA: sha, APPROVED_SHA: sha }
const manifest = { latest: "v0.1.0", cli: "4.23.1", versions: { "v0.1.0": { status: "released" } } }
const runsPath = `/actions/workflows/quality.yml/runs?head_sha=${sha}&event=push&branch=main&per_page=100`
const jobsPath = "/actions/runs/17/attempts/1/jobs?per_page=100"
const required = ["plan", "static", "registry-install", "site-browser"]
const run = { id: 17, run_number: 42, run_attempt: 1, head_sha: sha, head_branch: "main",
  event: "push", status: "in_progress", conclusion: null,
  repository: { full_name: repository }, head_repository: { full_name: repository } }
const jobs = required.map((name, index) => ({ id: 100 + index, run_id: 17, run_attempt: 1, head_sha: sha,
  name, status: "completed", conclusion: "success" }))
const responses = {
  "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha } },
  [`/git/commits/${sha}`]: { tree: { sha: tree } },
  "/releases/tags/v0.1.0": { tag_name: "v0.1.0", draft: false, prerelease: false,
    published_at: "2026-12-03T00:00:00Z" },
  "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "tag", sha: "c".repeat(40) } },
  [`/git/tags/${"c".repeat(40)}`]: { object: { type: "commit", sha } },
  [runsPath]: { total_count: 1, workflow_runs: [run] },
  "/actions/runs/17": run,
  [jobsPath]: { total_count: 4, jobs },
}
const verify = (changes = {}, apiChanges = {}) => verifyPublication({
  env: { ...env, ...changes.env }, head: changes.head ?? sha, manifest: changes.manifest ?? manifest,
  get: async (path) => ({ ...responses, ...apiChanges })[path],
})
const withJobs = (changed) => ({ [jobsPath]: { total_count: changed.length, jobs: changed } })

test("v0.1.0 accepts successful short jobs while the Linux full run continues or fails", async () => {
  const expected = { approved: sha, version: "v0.1.0", qualityRunId: 17, qualityAttempt: 1,
    qualityDecision: "v0.1.0-short-checks", cli: "4.23.1" }
  assert.deepEqual(await verify(), expected)
  for (const [status, conclusion] of [["completed", "failure"], ["completed", "cancelled"]]) {
    const full = [{ id: 104, run_id: 17, run_attempt: 1, head_sha: sha, name: "preview-full-run1", status: "completed", conclusion }]
    assert.deepEqual(await verify({}, {
      [runsPath]: { total_count: 1, workflow_runs: [{ ...run, status, conclusion }] },
      "/actions/runs/17": { ...run, status, conclusion },
      ...withJobs([...jobs, ...full]),
    }), expected)
  }
  // A protected failure review may leave the overall run waiting; it is outside this gate.
  assert.deepEqual(await verify({}, { [runsPath]: { total_count: 1,
    workflow_runs: [{ ...run, status: "waiting" }] } }), expected)
})

test("v0.1.0 keeps the existing dispatch, main, Release, tag, manifest and checkout guards", async () => {
  for (const changed of [
    { env: { GITHUB_REPOSITORY: "other/repo" } }, { env: { GITHUB_REF: "refs/heads/feature" } },
    { env: { GITHUB_EVENT_NAME: "push" } }, { env: { GITHUB_SHA: "d".repeat(40) } },
    { head: "d".repeat(40) }, { manifest: { ...manifest, latest: null } },
  ]) await assert.rejects(verify(changed))
  for (const api of [
    { "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } },
    { "/releases/tags/v0.1.0": { ...responses["/releases/tags/v0.1.0"], draft: true } },
    { [`/git/tags/${"c".repeat(40)}`]: { object: { type: "commit", sha: "d".repeat(40) } } },
    { [`/git/commits/${sha}`]: { tree: { sha: "invalid" } } },
  ]) await assert.rejects(verify({}, api))
})

test("only the newest main push run and its latest attempt can satisfy the short gate", async () => {
  const older = { ...run, id: 16, run_number: 41, status: "completed", conclusion: "success" }
  const newer = { ...run, id: 18, run_number: 43, run_attempt: 2 }
  const runList = { total_count: 2, workflow_runs: [older, newer] }
  await assert.rejects(verify({}, { [runsPath]: runList,
    "/actions/runs/18": newer,
    "/actions/runs/18/attempts/2/jobs?per_page=100": { total_count: 0, jobs: [] } }))
  const latestJobs = jobs.map((job) => ({ ...job, id: job.id + 20, run_id: 18, run_attempt: 2 }))
  assert.equal((await verify({}, { [runsPath]: runList,
    "/actions/runs/18": newer,
    "/actions/runs/18/attempts/2/jobs?per_page=100": { total_count: 4, jobs: latestJobs } })).qualityRunId, 18)
  for (const changed of [
    { ...newer, head_sha: "d".repeat(40) }, { ...newer, head_branch: "feature" },
    { ...newer, event: "pull_request" }, { ...newer, repository: { full_name: "other/repo" } },
    { ...newer, head_repository: { full_name: "other/repo" } },
  ]) await assert.rejects(verify({}, { [runsPath]: { total_count: 1, workflow_runs: [changed] } }))
  await assert.rejects(verify({}, { [runsPath]: { total_count: 2,
    workflow_runs: [older, { ...newer, repository: { full_name: "other/repo" } }] } }))
  await assert.rejects(verify({}, { "/actions/runs/17": { ...run, run_attempt: 2 } }))
  await assert.rejects(verify({}, { "/actions/runs/17": { ...run, head_sha: "d".repeat(40) } }))
  await assert.rejects(verify({}, { [runsPath]: { total_count: 2, workflow_runs: [run] } }))
})

test("missing, pending, failed, skipped, duplicate, and foreign short jobs are rejected", async () => {
  for (const changed of [
    jobs.slice(0, -1),
    jobs.map((job) => job.name === "static" ? { ...job, status: "in_progress", conclusion: null } : job),
    jobs.map((job) => job.name === "site-browser" ? { ...job, conclusion: "failure" } : job),
    jobs.map((job) => job.name === "registry-install" ? { ...job, conclusion: "cancelled" } : job),
    jobs.map((job) => job.name === "plan" ? { ...job, conclusion: "skipped" } : job),
    [...jobs, { ...jobs[0], id: 105 }],
    jobs.map((job) => job.name === "static" ? { ...job, run_id: 16 } : job),
    jobs.map((job) => job.name === "static" ? { ...job, run_attempt: 2 } : job),
    jobs.map((job) => job.name === "static" ? { ...job, head_sha: "d".repeat(40) } : job),
  ]) await assert.rejects(verify({}, withJobs(changed)))
  await assert.rejects(verify({}, { [jobsPath]: { total_count: 5, jobs } }))
})

// v0.1.1 fixture: the v0.1.0 Release, tag, archive tree, and manifest record are unchanged.
const oldCommit = "48d9cdaaa0dd567de38aa4855a76e673c882f67d"
const oldTree = "e".repeat(40)
const archive = [{ path: "registry/releases/v0.1.0/catalog.json", mode: "100644", type: "blob", sha: "f".repeat(40) }]
const oldRecord = { status: "released", files: { "catalog.json": "1".repeat(64) } }
const nextManifest = { ...manifest, latest: "v0.1.1", versions: { "v0.1.0": oldRecord, "v0.1.1": { status: "released" } } }
const next = {
  "/releases/tags/v0.1.1": { tag_name: "v0.1.1", draft: false, prerelease: false, published_at: "2026-12-08T00:00:00Z" },
  "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "commit", sha } },
  "/releases/tags/v0.1.0": { ...responses["/releases/tags/v0.1.0"], id: 473146679, target_commitish: oldCommit },
  "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "commit", sha: oldCommit } },
  [`/git/commits/${oldCommit}`]: { tree: { sha: oldTree } },
  [`/git/trees/${oldTree}?recursive=1`]: { truncated: false, tree: archive },
  [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: archive },
  [`/contents/registry/releases/manifest.json?ref=${oldCommit}`]: { encoding: "base64", content: Buffer.from(JSON.stringify({ versions: { "v0.1.0": oldRecord } })).toString("base64") },
}
const nextOptions = { env: { RELEASE_VERSION: "v0.1.1" }, manifest: nextManifest }
const nextExpected = { approved: sha, version: "v0.1.1", qualityRunId: 17, qualityAttempt: 1,
  qualityDecision: "v0.1.0-short-checks", cli: "4.23.1" }
const verifyNext = (apiChanges = {}, changes = {}) => verify({ ...nextOptions, ...changes }, { ...next, ...apiChanges })
const shortJobError = /requires successful (plan|static|registry-install|site-browser)|incomplete or duplicated/
const fullJob = (name, index, status, conclusion) => ({ id: 200 + index, run_id: 17, run_attempt: 1, head_sha: sha,
  name, status, conclusion })

test("v0.1.1 uses the v0.1.0 short-check condition while the Linux full run continues or fails", async () => {
  assert.deepEqual(await verifyNext(), nextExpected)
  for (const [status, conclusion] of [["in_progress", null], ["waiting", null], ["completed", "failure"], ["completed", "cancelled"]]) {
    assert.deepEqual(await verifyNext({
      [runsPath]: { total_count: 1, workflow_runs: [{ ...run, status, conclusion }] },
      "/actions/runs/17": { ...run, status, conclusion },
    }), nextExpected)
  }
})

test("v0.1.1 rejects missing, pending, failed, skipped, duplicate, and foreign short jobs", async () => {
  // Successful full-run jobs do not replace any short job.
  const fullSuccess = ["preview-full-run1", "preview-full-review", "preview-full"]
    .map((name, index) => fullJob(name, index, "completed", "success"))
  for (const changed of [
    jobs.slice(0, -1),
    jobs.filter((job) => job.name !== "plan"),
    jobs.map((job) => job.name === "static" ? { ...job, status: "in_progress", conclusion: null } : job),
    jobs.map((job) => job.name === "site-browser" ? { ...job, conclusion: "failure" } : job),
    jobs.map((job) => job.name === "registry-install" ? { ...job, conclusion: "cancelled" } : job),
    jobs.map((job) => job.name === "plan" ? { ...job, conclusion: "skipped" } : job),
    [...jobs, { ...jobs[0], id: 105 }],
    jobs.map((job) => job.name === "static" ? { ...job, run_id: 16 } : job),
    jobs.map((job) => job.name === "static" ? { ...job, run_attempt: 2 } : job),
    jobs.map((job) => job.name === "static" ? { ...job, head_sha: "d".repeat(40) } : job),
    jobs.map((job) => job.name === "static" ? { ...job, status: "in_progress" } : job),
    jobs.map((job) => job.name === "static" ? { ...job, id: 0 } : job),
    jobs.map((job) => job.name === "site-browser" ? { ...job, id: jobs[0].id } : job),
  ]) {
    await assert.rejects(verifyNext(withJobs(changed)), shortJobError)
    await assert.rejects(verifyNext(withJobs([...changed, ...fullSuccess])), shortJobError)
  }
  await assert.rejects(verifyNext({ [jobsPath]: { total_count: 5, jobs } }), shortJobError)
})

test("v0.1.1 rejects foreign or superseded Quality run metadata", async () => {
  for (const changed of [
    { ...run, head_sha: "d".repeat(40) }, { ...run, head_branch: "feature" },
    { ...run, event: "pull_request" }, { ...run, repository: { full_name: "other/repo" } },
    { ...run, head_repository: { full_name: "other/repo" } },
  ]) await assert.rejects(verifyNext({ [runsPath]: { total_count: 1, workflow_runs: [changed] } }), /foreign metadata/)
  for (const detail of [
    { ...run, run_attempt: 2 }, { ...run, head_sha: "d".repeat(40) }, { ...run, event: "workflow_dispatch" },
    { ...run, head_repository: { full_name: "other/repo" } },
    { ...run, id: 18 }, { ...run, run_number: 41 }, { ...run, head_branch: "feature" },
    { ...run, repository: { full_name: "other/repo" } },
  ]) await assert.rejects(verifyNext({ "/actions/runs/17": detail }), /run or attempt changed/)
  for (const changed of [{ ...run, run_number: 0 }, { ...run, id: 0 }, { ...run, run_attempt: 0 }]) {
    await assert.rejects(verifyNext({ [runsPath]: { total_count: 1, workflow_runs: [changed] } }), /valid main Quality run/)
  }
  await assert.rejects(verifyNext({ [runsPath]: { total_count: 0, workflow_runs: [] } }), /complete Quality run list/)
  await assert.rejects(verifyNext({ [runsPath]: { total_count: 2, workflow_runs: [run] } }), /complete Quality run list/)
  const newest = { ...run, id: 18, run_number: 43, run_attempt: 2 }
  await assert.rejects(verifyNext({ [runsPath]: { total_count: 2, workflow_runs: [run, newest] },
    "/actions/runs/18": newest, "/actions/runs/18/attempts/2/jobs?per_page=100": { total_count: 0, jobs: [] } }),
  /requires successful plan/)
})

// After "Re-run failed jobs", GitHub lists each reused job under the new attempt with a new job ID and the
// new run_attempt (run 48433951669, attempt 2). The short jobs reused from attempt 1 therefore satisfy the gate.
test("v0.1.0 and v0.1.1 accept short jobs reused by a re-run of failed jobs", async () => {
  const rerun = { ...run, run_attempt: 2, status: "in_progress", conclusion: null }
  const reused = jobs.map((job, index) => ({ ...job, id: 300 + index, run_attempt: 2 }))
  const full = { ...fullJob("preview-full-run1", 0, "in_progress", null), run_attempt: 2 }
  const api = { [runsPath]: { total_count: 1, workflow_runs: [rerun] }, "/actions/runs/17": rerun,
    "/actions/runs/17/attempts/2/jobs?per_page=100": { total_count: 5, jobs: [...reused, full] } }
  assert.deepEqual(await verify({}, api), { approved: sha, version: "v0.1.0", qualityRunId: 17, qualityAttempt: 2,
    qualityDecision: "v0.1.0-short-checks", cli: "4.23.1" })
  assert.deepEqual(await verifyNext(api), { ...nextExpected, qualityAttempt: 2 })
})

test("v0.1.1 keeps the Release, tag, manifest, and v0.1.0 preservation guards", async () => {
  for (const [changed, reason] of [
    [{ "/releases/tags/v0.1.1": { ...next["/releases/tags/v0.1.1"], draft: true } }, /v0\.1\.1 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "commit", sha: "d".repeat(40) } } }, /v0\.1\.1 tag does not resolve to approved commit/],
    [{ "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "commit", sha } } }, /v0\.1\.0 official tag moved/],
    [{ "/releases/tags/v0.1.0": { ...next["/releases/tags/v0.1.0"], id: 1 } }, /v0\.1\.0 GitHub Release identity changed/],
    [{ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [{ ...archive[0], sha: "d".repeat(40) }] } }, /v0\.1\.0 archive differs from official tag/],
    [{ [`/contents/registry/releases/manifest.json?ref=${oldCommit}`]: { encoding: "base64", content: Buffer.from(JSON.stringify({ versions: { "v0.1.0": { status: "changed" } } })).toString("base64") } }, /v0\.1\.0 manifest record differs/],
    [{ "/releases/tags/v0.1.0": { ...next["/releases/tags/v0.1.0"], draft: true } }, /v0\.1\.0 GitHub Release must be published/],
    [{ "/releases/tags/v0.1.0": { ...next["/releases/tags/v0.1.0"], target_commitish: sha } }, /v0\.1\.0 GitHub Release identity changed/],
    [{ [`/git/commits/${oldCommit}`]: { tree: { sha: "invalid" } } }, /Previous release commit tree is missing/],
    [{ [`/git/trees/${tree}?recursive=1`]: { truncated: true, tree: archive } }, /Complete Git tree is required/],
    [{ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [] } }, /Previous release archive is absent or invalid/],
    [{ [`/contents/registry/releases/manifest.json?ref=${oldCommit}`]: { encoding: "none", content: "" } }, /Official previous manifest is unavailable/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/other", object: { sha } } }, /Remote main differs from approved commit/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } }, /Remote main differs from approved commit/],
    [{ [`/git/commits/${sha}`]: { tree: { sha: "invalid" } } }, /Approved commit tree is missing/],
    [{ "/releases/tags/v0.1.1": { ...next["/releases/tags/v0.1.1"], tag_name: "v0.1.0" } }, /v0\.1\.1 GitHub Release must be published/],
    [{ "/releases/tags/v0.1.1": { ...next["/releases/tags/v0.1.1"], prerelease: true } }, /v0\.1\.1 GitHub Release must be published/],
    [{ "/releases/tags/v0.1.1": { ...next["/releases/tags/v0.1.1"], published_at: null } }, /v0\.1\.1 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.0", object: { type: "commit", sha } } }, /v0\.1\.1 tag ref is missing/],
    [{ "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "tree", sha } } }, /v0\.1\.1 tag does not resolve to a commit/],
    [{ "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "commit", sha: "abc" } } }, /v0\.1\.1 tag does not resolve to a commit/],
    // Six annotated tags in a chain: the gate follows at most five.
    [{ "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "tag", sha: "0".repeat(40) } },
      ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((level) => [`/git/tags/${String(level).repeat(40)}`,
        { object: level < 5 ? { type: "tag", sha: String(level + 1).repeat(40) } : { type: "commit", sha } }])) },
    /v0\.1\.1 tag does not resolve to a commit/],
  ]) await assert.rejects(verifyNext(changed), reason)
  for (const [changes, reason] of [
    [{ env: { ...nextOptions.env, GITHUB_EVENT_NAME: "push" } }, /Pages requires a manual dispatch/],
    [{ env: { ...nextOptions.env, GITHUB_REPOSITORY: "other/repo" } }, /Pages requires ISSEI51\/flow-design/],
    [{ env: { ...nextOptions.env, GITHUB_REF: "refs/heads/feature" } }, /Pages requires the main branch ref/],
    [{ env: { ...nextOptions.env, APPROVED_SHA: "abc", GITHUB_SHA: "abc" }, head: "abc" }, /A full approved commit SHA is required/],
    [{ env: { ...nextOptions.env, GITHUB_SHA: "d".repeat(40) } }, /approved commit differ/],
    [{ head: "d".repeat(40) }, /approved commit differ/],
    [{ manifest: { ...nextManifest, versions: { ...nextManifest.versions, "v0.1.1": { status: "draft" } } } }, /v0\.1\.1 must be released in the manifest/],
    [{ manifest: { ...nextManifest, cli: "latest" } }, /A verified shadcn CLI version is required/],
    [{ manifest: { ...nextManifest, versions: { ...nextManifest.versions, "v0.1.0": { ...oldRecord, status: "deprecated" } } } }, /v0\.1\.0 must remain released in the manifest/],
  ]) await assert.rejects(verifyNext({}, changes), reason)
  await assert.rejects(verifyNext({}, { env: { ...nextOptions.env, APPROVED_SHA: "d".repeat(40) } }), /approved commit differ/)
  await assert.rejects(verifyNext({}, { env: { RELEASE_VERSION: "v0.2.6" } }), /Only v0\.1\.0, v0\.1\.1, v0\.1\.2, v0\.1\.3, v0\.1\.4, v0\.1\.5, v0\.2\.0, v0\.2\.1, v0\.2\.2, v0\.2\.3, v0\.2\.4, and v0\.2\.5 are supported/)
  await assert.rejects(verifyNext({}, { manifest: { ...nextManifest, latest: "v0.1.0" } }), /Registry latest must be v0\.1\.1/)
})

// Regression guard for the owner decision of 2026-12-11: before it, v0.1.1 required a successful
// preview-full, a completed preview-full-run1, and a successful preview-full-review after a raw failure.
// Every case below except "preview-full-run1 passed, preview-full passed" was rejected by that rule. That case
// was accepted with qualityDecision "full-run-raw-pass"; it differs from nextExpected only in qualityDecision.
// This test fails if that requirement is restored.
test("v0.1.1 does not require preview-full, preview-full-run1, or preview-full-review", async () => {
  const cases = {
    "no full-run jobs": [],
    "preview-full-run1 in progress": [fullJob("preview-full-run1", 0, "in_progress", null)],
    "preview-full-run1 failed, review waiting, preview-full pending": [
      fullJob("preview-full-run1", 0, "completed", "failure"), fullJob("preview-full-review", 1, "waiting", null),
      fullJob("preview-full", 2, "pending", null)],
    "preview-full-run1 failed, no review, preview-full failed": [
      fullJob("preview-full-run1", 0, "completed", "failure"), fullJob("preview-full", 2, "completed", "failure")],
    "preview-full-run1 failed, review failed, preview-full failed": [
      fullJob("preview-full-run1", 0, "completed", "failure"), fullJob("preview-full-review", 1, "completed", "failure"),
      fullJob("preview-full", 2, "completed", "failure")],
    "preview-full-run1 cancelled, preview-full failed": [
      fullJob("preview-full-run1", 0, "completed", "cancelled"), fullJob("preview-full", 2, "completed", "failure")],
    "preview-full-run1 passed, preview-full passed": [
      fullJob("preview-full-run1", 0, "completed", "success"), fullJob("preview-full", 2, "completed", "success")],
    // preview-full passes in the cases below, so each one checks the run1 or review condition separately.
    "preview-full passed, no preview-full-run1": [fullJob("preview-full", 2, "completed", "success")],
    "preview-full passed, preview-full-run1 cancelled": [
      fullJob("preview-full-run1", 0, "completed", "cancelled"), fullJob("preview-full", 2, "completed", "success")],
    "preview-full passed, preview-full-run1 failed, no review": [
      fullJob("preview-full-run1", 0, "completed", "failure"), fullJob("preview-full", 2, "completed", "success")],
    "preview-full passed, preview-full-run1 failed, review failed": [
      fullJob("preview-full-run1", 0, "completed", "failure"), fullJob("preview-full-review", 1, "completed", "failure"),
      fullJob("preview-full", 2, "completed", "success")],
  }
  for (const [label, full] of Object.entries(cases)) {
    assert.deepEqual(await verifyNext(withJobs([...jobs, ...full])), nextExpected, label)
  }
})

// v0.1.2 fixture: the v0.1.0 and v0.1.1 Releases, tags, archive trees, and manifest records are unchanged.
const publishedCommit = "71450a721da79e70b43154c321a6428b0f9d9eb3"
const publishedTree = "9".repeat(40)
const publishedArchive = [{ path: "registry/releases/v0.1.1/catalog.json", mode: "100644", type: "blob", sha: "8".repeat(40) }]
const publishedRecord = { status: "released", files: { "catalog.json": "2".repeat(64) } }
const candidateManifest = { ...manifest, latest: "v0.1.2",
  versions: { "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": { status: "released" } } }
const encodedManifest = (versions) => ({ encoding: "base64", content: Buffer.from(JSON.stringify({ versions })).toString("base64") })
const candidate = { ...next,
  "/releases/tags/v0.1.2": { tag_name: "v0.1.2", draft: false, prerelease: false, published_at: "2026-12-23T00:00:00Z" },
  "/git/ref/tags/v0.1.2": { ref: "refs/tags/v0.1.2", object: { type: "commit", sha } },
  "/releases/tags/v0.1.1": { ...next["/releases/tags/v0.1.1"], id: 481067558, target_commitish: publishedCommit },
  "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "commit", sha: publishedCommit } },
  [`/git/commits/${publishedCommit}`]: { tree: { sha: publishedTree } },
  [`/git/trees/${publishedTree}?recursive=1`]: { truncated: false, tree: [...archive, ...publishedArchive] },
  [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...archive, ...publishedArchive] },
  [`/contents/registry/releases/manifest.json?ref=${publishedCommit}`]: encodedManifest({ "v0.1.0": oldRecord, "v0.1.1": publishedRecord }),
}
const candidateOptions = { env: { RELEASE_VERSION: "v0.1.2" }, manifest: candidateManifest }
const candidateExpected = { ...nextExpected, version: "v0.1.2" }
const verifyCandidate = (apiChanges = {}, changes = {}) => verify({ ...candidateOptions, ...changes }, { ...candidate, ...apiChanges })

test("v0.1.2 uses the same short-check condition and does not read the Linux full run", async () => {
  assert.deepEqual(await verifyCandidate(), candidateExpected)
  for (const full of [
    [fullJob("preview-full-run1", 0, "in_progress", null)],
    [fullJob("preview-full-run1", 0, "completed", "failure"), fullJob("preview-full", 2, "completed", "failure")],
    [fullJob("preview-full-run1", 0, "completed", "success"), fullJob("preview-full", 2, "completed", "success")],
  ]) assert.deepEqual(await verifyCandidate(withJobs([...jobs, ...full])), candidateExpected)
  for (const name of required) {
    for (const change of [
      { conclusion: "failure" }, { conclusion: "skipped" }, { conclusion: "cancelled" },
      { status: "in_progress", conclusion: null }, { run_attempt: 2 }, { head_sha: "d".repeat(40) },
    ]) await assert.rejects(verifyCandidate(withJobs(jobs.map((job) => job.name === name ? { ...job, ...change } : job))),
      new RegExp(`requires successful ${name}`))
    await assert.rejects(verifyCandidate(withJobs(jobs.filter((job) => job.name !== name))), new RegExp(`requires successful ${name}`))
  }
})

test("v0.1.2 keeps its own dispatch, Release, tag, and manifest guards", async () => {
  for (const [changed, reason] of [
    [{ "/releases/tags/v0.1.2": { ...candidate["/releases/tags/v0.1.2"], draft: true } }, /v0\.1\.2 GitHub Release must be published/],
    [{ "/releases/tags/v0.1.2": { ...candidate["/releases/tags/v0.1.2"], prerelease: true } }, /v0\.1\.2 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.1.2": { ref: "refs/tags/v0.1.2", object: { type: "commit", sha: publishedCommit } } }, /v0\.1\.2 tag does not resolve to approved commit/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } }, /Remote main differs from approved commit/],
  ]) await assert.rejects(verifyCandidate(changed), reason)
  for (const [changes, reason] of [
    [{ env: { ...candidateOptions.env, GITHUB_EVENT_NAME: "push" } }, /Pages requires a manual dispatch/],
    [{ env: { ...candidateOptions.env, GITHUB_REF: "refs/heads/feature" } }, /Pages requires the main branch ref/],
    [{ head: "d".repeat(40) }, /approved commit differ/],
    [{ manifest: { ...candidateManifest, latest: "v0.1.1" } }, /Registry latest must be v0\.1\.2/],
    [{ manifest: { ...candidateManifest, versions: { ...candidateManifest.versions, "v0.1.2": { status: "candidate" } } } }, /v0\.1\.2 must be released in the manifest/],
  ]) await assert.rejects(verifyCandidate({}, changes), reason)
  // v0.1.1 can no longer be selected after latest moves to v0.1.2.
  await assert.rejects(verifyCandidate({}, { env: { RELEASE_VERSION: "v0.1.1" } }), /Registry latest must be v0\.1\.1/)
})

test("v0.1.2 requires both v0.1.0 and v0.1.1 to be preserved", async () => {
  const entries = { "v0.1.0": archive, "v0.1.1": publishedArchive }
  for (const [version, commit, versionTree] of [["v0.1.0", oldCommit, oldTree], ["v0.1.1", publishedCommit, publishedTree]]) {
    const name = version.replaceAll(".", "\\.")
    const release = candidate[`/releases/tags/${version}`]
    const other = version === "v0.1.0" ? "v0.1.1" : "v0.1.0"
    const approvedTree = (changed) => ({ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...entries[other], ...changed] } })
    for (const [changed, reason] of [
      [{ [`/releases/tags/${version}`]: { ...release, id: 1 } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, target_commitish: sha } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, draft: true } }, `${name} GitHub Release must be published`],
      [{ [`/git/ref/tags/${version}`]: { ref: `refs/tags/${version}`, object: { type: "commit", sha } } }, `${name} official tag moved`],
      [{ [`/git/commits/${commit}`]: { tree: { sha: "invalid" } } }, "Previous release commit tree is missing"],
      [{ [`/git/trees/${versionTree}?recursive=1`]: { truncated: true, tree: entries[version] } }, "Complete Git tree is required"],
      [approvedTree([{ ...entries[version][0], sha: "d".repeat(40) }]), `${name} archive differs from official tag`],
      [approvedTree([{ ...entries[version][0], mode: "100755" }]), `${name} archive differs from official tag`],
      [approvedTree([...entries[version], { ...entries[version][0], path: `registry/releases/${version}/extra.json` }]), `${name} archive differs from official tag`],
      [approvedTree([]), "Previous release archive is absent or invalid"],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: encodedManifest({ [version]: { status: "changed" } }) }, `${name} manifest record differs`],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: { encoding: "none", content: "" } }, "Official previous manifest is unavailable"],
    ]) await assert.rejects(verifyCandidate(changed), new RegExp(reason), `${version}: ${reason}`)
    const versions = { ...candidateManifest.versions }
    delete versions[version]
    await assert.rejects(verifyCandidate({}, { manifest: { ...candidateManifest, versions } }), new RegExp(`${name} must remain released`))
    await assert.rejects(verifyCandidate({}, { manifest: { ...candidateManifest, versions: { ...candidateManifest.versions,
      [version]: { ...candidateManifest.versions[version], files: {} } } } }), new RegExp(`${name} manifest record differs`))
  }
})

// v0.1.3 fixture: the v0.1.0, v0.1.1, and v0.1.2 Releases, tags, archive trees, and manifest records are unchanged.
const latestCommit = "825ce4427ea4ca5b928672f6bac0c7926ec516eb"
const latestTree = "7".repeat(40)
const latestArchive = [{ path: "registry/releases/v0.1.2/catalog.json", mode: "100644", type: "blob", sha: "6".repeat(40) }]
const latestRecord = { status: "released", files: { "catalog.json": "3".repeat(64) } }
const releaseManifest = { ...manifest, latest: "v0.1.3",
  versions: { "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": latestRecord, "v0.1.3": { status: "released" } } }
const release013 = { ...candidate,
  "/releases/tags/v0.1.3": { tag_name: "v0.1.3", draft: false, prerelease: false, published_at: "2026-12-24T00:00:00Z" },
  "/git/ref/tags/v0.1.3": { ref: "refs/tags/v0.1.3", object: { type: "commit", sha } },
  "/releases/tags/v0.1.2": { ...candidate["/releases/tags/v0.1.2"], id: 493772690, target_commitish: latestCommit },
  "/git/ref/tags/v0.1.2": { ref: "refs/tags/v0.1.2", object: { type: "commit", sha: latestCommit } },
  [`/git/commits/${latestCommit}`]: { tree: { sha: latestTree } },
  [`/git/trees/${latestTree}?recursive=1`]: { truncated: false, tree: [...archive, ...publishedArchive, ...latestArchive] },
  [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...archive, ...publishedArchive, ...latestArchive] },
  [`/contents/registry/releases/manifest.json?ref=${latestCommit}`]: encodedManifest({ "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": latestRecord }),
}
const verify013 = (apiChanges = {}, changes = {}) => verify({ env: { RELEASE_VERSION: "v0.1.3" }, manifest: releaseManifest, ...changes }, { ...release013, ...apiChanges })

test("v0.1.3 uses the same short-check condition and does not read the Linux full run", async () => {
  const expected = { ...nextExpected, version: "v0.1.3" }
  assert.deepEqual(await verify013(), expected)
  for (const conclusion of ["failure", "success"]) {
    assert.deepEqual(await verify013(withJobs([...jobs, fullJob("preview-full-run1", 0, "completed", conclusion), fullJob("preview-full", 2, "completed", conclusion)])), expected)
  }
  assert.deepEqual(await verify013(withJobs([...jobs, fullJob("preview-full-run1", 0, "in_progress", null)])), expected)
  for (const name of required) {
    for (const change of [
      { conclusion: "failure" }, { conclusion: "skipped" }, { conclusion: "cancelled" },
      { status: "in_progress", conclusion: null }, { run_attempt: 2 }, { head_sha: "d".repeat(40) },
    ]) await assert.rejects(verify013(withJobs(jobs.map((job) => job.name === name ? { ...job, ...change } : job))),
      new RegExp(`requires successful ${name}`))
    await assert.rejects(verify013(withJobs(jobs.filter((job) => job.name !== name))), new RegExp(`requires successful ${name}`))
  }
})

test("v0.1.3 keeps its own dispatch, Release, tag, and manifest guards", async () => {
  for (const [changed, reason] of [
    [{ "/releases/tags/v0.1.3": { ...release013["/releases/tags/v0.1.3"], draft: true } }, /v0\.1\.3 GitHub Release must be published/],
    [{ "/releases/tags/v0.1.3": { ...release013["/releases/tags/v0.1.3"], prerelease: true } }, /v0\.1\.3 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.1.3": { ref: "refs/tags/v0.1.3", object: { type: "commit", sha: latestCommit } } }, /v0\.1\.3 tag does not resolve to approved commit/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } }, /Remote main differs from approved commit/],
  ]) await assert.rejects(verify013(changed), reason)
  for (const [changes, reason] of [
    [{ env: { RELEASE_VERSION: "v0.1.3", GITHUB_EVENT_NAME: "push" } }, /Pages requires a manual dispatch/],
    [{ env: { RELEASE_VERSION: "v0.1.3", GITHUB_REF: "refs/heads/feature" } }, /Pages requires the main branch ref/],
    [{ head: "d".repeat(40) }, /approved commit differ/],
    [{ manifest: { ...releaseManifest, latest: "v0.1.2" } }, /Registry latest must be v0\.1\.3/],
    [{ manifest: { ...releaseManifest, versions: { ...releaseManifest.versions, "v0.1.3": { status: "candidate" } } } }, /v0\.1\.3 must be released in the manifest/],
    // v0.1.2 can no longer be selected after latest moves to v0.1.3.
    [{ env: { RELEASE_VERSION: "v0.1.2" } }, /Registry latest must be v0\.1\.2/],
  ]) await assert.rejects(verify013({}, changes), reason)
})

test("v0.1.3 requires v0.1.0, v0.1.1, and v0.1.2 to be preserved", async () => {
  const entries = { "v0.1.0": archive, "v0.1.1": publishedArchive, "v0.1.2": latestArchive }
  for (const [version, commit, versionTree] of [["v0.1.0", oldCommit, oldTree], ["v0.1.1", publishedCommit, publishedTree], ["v0.1.2", latestCommit, latestTree]]) {
    const name = version.replaceAll(".", "\\.")
    const release = release013[`/releases/tags/${version}`]
    const others = Object.entries(entries).filter(([other]) => other !== version).flatMap(([, files]) => files)
    const approvedTree = (changed) => ({ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...others, ...changed] } })
    for (const [changed, reason] of [
      [{ [`/releases/tags/${version}`]: { ...release, id: 1 } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, target_commitish: sha } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, draft: true } }, `${name} GitHub Release must be published`],
      [{ [`/git/ref/tags/${version}`]: { ref: `refs/tags/${version}`, object: { type: "commit", sha } } }, `${name} official tag moved`],
      [{ [`/git/commits/${commit}`]: { tree: { sha: "invalid" } } }, "Previous release commit tree is missing"],
      [{ [`/git/trees/${versionTree}?recursive=1`]: { truncated: true, tree: entries[version] } }, "Complete Git tree is required"],
      [approvedTree([{ ...entries[version][0], sha: "d".repeat(40) }]), `${name} archive differs from official tag`],
      [approvedTree([{ ...entries[version][0], mode: "100755" }]), `${name} archive differs from official tag`],
      [approvedTree([...entries[version], { ...entries[version][0], path: `registry/releases/${version}/extra.json` }]), `${name} archive differs from official tag`],
      [approvedTree([]), "Previous release archive is absent or invalid"],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: encodedManifest({ [version]: { status: "changed" } }) }, `${name} manifest record differs`],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: { encoding: "none", content: "" } }, "Official previous manifest is unavailable"],
    ]) await assert.rejects(verify013(changed), new RegExp(reason), `${version}: ${reason}`)
    const versions = { ...releaseManifest.versions }
    delete versions[version]
    await assert.rejects(verify013({}, { manifest: { ...releaseManifest, versions } }), new RegExp(`${name} must remain released`))
    await assert.rejects(verify013({}, { manifest: { ...releaseManifest, versions: { ...releaseManifest.versions,
      [version]: { ...releaseManifest.versions[version], files: {} } } } }), new RegExp(`${name} manifest record differs`))
  }
})

// v0.1.4 fixture: the v0.1.0, v0.1.1, v0.1.2, and v0.1.3 Releases, tags, archive trees, and manifest records are unchanged.
const commit013 = "bdb3cdbd0049eb18463ef3a3ea85ffc29494975a"
const tree013 = "8".repeat(40)
const archive013 = [{ path: "registry/releases/v0.1.3/catalog.json", mode: "100644", type: "blob", sha: "9".repeat(40) }]
const record013 = { status: "released", files: { "catalog.json": "4".repeat(64) } }
const archives014 = [...archive, ...publishedArchive, ...latestArchive, ...archive013]
const manifest014 = { ...manifest, latest: "v0.1.4",
  versions: { "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": latestRecord, "v0.1.3": record013, "v0.1.4": { status: "released" } } }
const release014 = { ...release013,
  "/releases/tags/v0.1.4": { tag_name: "v0.1.4", draft: false, prerelease: false, published_at: "2099-01-01T00:00:00Z" },
  "/git/ref/tags/v0.1.4": { ref: "refs/tags/v0.1.4", object: { type: "commit", sha } },
  "/releases/tags/v0.1.3": { ...release013["/releases/tags/v0.1.3"], id: 495598602, target_commitish: commit013 },
  "/git/ref/tags/v0.1.3": { ref: "refs/tags/v0.1.3", object: { type: "commit", sha: commit013 } },
  [`/git/commits/${commit013}`]: { tree: { sha: tree013 } },
  [`/git/trees/${tree013}?recursive=1`]: { truncated: false, tree: archives014 },
  [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: archives014 },
  [`/contents/registry/releases/manifest.json?ref=${commit013}`]: encodedManifest({ "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": latestRecord, "v0.1.3": record013 }),
}
const verify014 = (apiChanges = {}, changes = {}) => verify({ env: { RELEASE_VERSION: "v0.1.4" }, manifest: manifest014, ...changes }, { ...release014, ...apiChanges })

test("v0.1.4 uses the same short-check condition and does not read the Linux full run", async () => {
  const expected = { ...nextExpected, version: "v0.1.4" }
  assert.deepEqual(await verify014(), expected)
  for (const conclusion of ["failure", "success"]) {
    assert.deepEqual(await verify014(withJobs([...jobs, fullJob("preview-full-run1", 0, "completed", conclusion), fullJob("preview-full", 2, "completed", conclusion)])), expected)
  }
  assert.deepEqual(await verify014(withJobs([...jobs, fullJob("preview-full-run1", 0, "in_progress", null)])), expected)
  for (const name of required) {
    for (const change of [
      { conclusion: "failure" }, { conclusion: "skipped" }, { conclusion: "cancelled" },
      { status: "in_progress", conclusion: null }, { run_attempt: 2 }, { head_sha: "d".repeat(40) },
    ]) await assert.rejects(verify014(withJobs(jobs.map((job) => job.name === name ? { ...job, ...change } : job))),
      new RegExp(`requires successful ${name}`))
    await assert.rejects(verify014(withJobs(jobs.filter((job) => job.name !== name))), new RegExp(`requires successful ${name}`))
  }
})

test("v0.1.4 keeps its own dispatch, Release, tag, and manifest guards", async () => {
  for (const [changed, reason] of [
    [{ "/releases/tags/v0.1.4": { ...release014["/releases/tags/v0.1.4"], draft: true } }, /v0\.1\.4 GitHub Release must be published/],
    [{ "/releases/tags/v0.1.4": { ...release014["/releases/tags/v0.1.4"], prerelease: true } }, /v0\.1\.4 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.1.4": { ref: "refs/tags/v0.1.4", object: { type: "commit", sha: commit013 } } }, /v0\.1\.4 tag does not resolve to approved commit/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } }, /Remote main differs from approved commit/],
  ]) await assert.rejects(verify014(changed), reason)
  for (const [changes, reason] of [
    [{ env: { RELEASE_VERSION: "v0.1.4", GITHUB_EVENT_NAME: "push" } }, /Pages requires a manual dispatch/],
    [{ env: { RELEASE_VERSION: "v0.1.4", GITHUB_REF: "refs/heads/feature" } }, /Pages requires the main branch ref/],
    [{ head: "d".repeat(40) }, /approved commit differ/],
    [{ manifest: { ...manifest014, latest: "v0.1.3" } }, /Registry latest must be v0\.1\.4/],
    [{ manifest: { ...manifest014, versions: { ...manifest014.versions, "v0.1.4": { status: "candidate" } } } }, /v0\.1\.4 must be released in the manifest/],
    // v0.1.3 can no longer be selected after latest moves to v0.1.4.
    [{ env: { RELEASE_VERSION: "v0.1.3" } }, /Registry latest must be v0\.1\.3/],
  ]) await assert.rejects(verify014({}, changes), reason)
})

test("v0.1.4 requires v0.1.0, v0.1.1, v0.1.2, and v0.1.3 to be preserved", async () => {
  const entries = { "v0.1.0": archive, "v0.1.1": publishedArchive, "v0.1.2": latestArchive, "v0.1.3": archive013 }
  for (const [version, commit, versionTree] of [["v0.1.0", oldCommit, oldTree], ["v0.1.1", publishedCommit, publishedTree], ["v0.1.2", latestCommit, latestTree], ["v0.1.3", commit013, tree013]]) {
    const name = version.replaceAll(".", "\\.")
    const release = release014[`/releases/tags/${version}`]
    const others = Object.entries(entries).filter(([other]) => other !== version).flatMap(([, files]) => files)
    const approvedTree = (changed) => ({ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...others, ...changed] } })
    for (const [changed, reason] of [
      [{ [`/releases/tags/${version}`]: { ...release, id: 1 } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, target_commitish: sha } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, draft: true } }, `${name} GitHub Release must be published`],
      [{ [`/git/ref/tags/${version}`]: { ref: `refs/tags/${version}`, object: { type: "commit", sha } } }, `${name} official tag moved`],
      [{ [`/git/commits/${commit}`]: { tree: { sha: "invalid" } } }, "Previous release commit tree is missing"],
      [{ [`/git/trees/${versionTree}?recursive=1`]: { truncated: true, tree: entries[version] } }, "Complete Git tree is required"],
      [approvedTree([{ ...entries[version][0], sha: "d".repeat(40) }]), `${name} archive differs from official tag`],
      [approvedTree([{ ...entries[version][0], mode: "100755" }]), `${name} archive differs from official tag`],
      [approvedTree([...entries[version], { ...entries[version][0], path: `registry/releases/${version}/extra.json` }]), `${name} archive differs from official tag`],
      [approvedTree([]), "Previous release archive is absent or invalid"],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: encodedManifest({ [version]: { status: "changed" } }) }, `${name} manifest record differs`],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: { encoding: "none", content: "" } }, "Official previous manifest is unavailable"],
    ]) await assert.rejects(verify014(changed), new RegExp(reason), `${version}: ${reason}`)
    const versions = { ...manifest014.versions }
    delete versions[version]
    await assert.rejects(verify014({}, { manifest: { ...manifest014, versions } }), new RegExp(`${name} must remain released`))
    await assert.rejects(verify014({}, { manifest: { ...manifest014, versions: { ...manifest014.versions,
      [version]: { ...manifest014.versions[version], files: {} } } } }), new RegExp(`${name} manifest record differs`))
  }
})

// v0.1.5 fixture: the Releases, tags, archive trees, and manifest records of v0.1.0 to v0.1.4 are unchanged.
const commit014 = "e2f1ac2a8444e05842c8246bd1fed2e4ad3757f3"
const tree014 = "a1".repeat(20)
const archive014 = [{ path: "registry/releases/v0.1.4/catalog.json", mode: "100644", type: "blob", sha: "b2".repeat(20) }]
const record014 = { status: "released", files: { "catalog.json": "5".repeat(64) } }
const archives015 = [...archives014, ...archive014]
const published015 = { "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": latestRecord, "v0.1.3": record013, "v0.1.4": record014 }
const manifest015 = { ...manifest, latest: "v0.1.5", versions: { ...published015, "v0.1.5": { status: "released" } } }
const release015 = { ...release014,
  "/releases/tags/v0.1.5": { tag_name: "v0.1.5", draft: false, prerelease: false, published_at: "2099-01-01T00:00:00Z" },
  "/git/ref/tags/v0.1.5": { ref: "refs/tags/v0.1.5", object: { type: "commit", sha } },
  "/releases/tags/v0.1.4": { ...release014["/releases/tags/v0.1.4"], id: 496863675, target_commitish: commit014 },
  "/git/ref/tags/v0.1.4": { ref: "refs/tags/v0.1.4", object: { type: "commit", sha: commit014 } },
  [`/git/commits/${commit014}`]: { tree: { sha: tree014 } },
  [`/git/trees/${tree014}?recursive=1`]: { truncated: false, tree: archives015 },
  [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: archives015 },
  [`/contents/registry/releases/manifest.json?ref=${commit014}`]: encodedManifest(published015),
}
const verify015 = (apiChanges = {}, changes = {}) => verify({ env: { RELEASE_VERSION: "v0.1.5" }, manifest: manifest015, ...changes }, { ...release015, ...apiChanges })

test("v0.1.5 uses the same short-check condition and does not read the Linux full run", async () => {
  const expected = { ...nextExpected, version: "v0.1.5" }
  assert.deepEqual(await verify015(), expected)
  for (const conclusion of ["failure", "success"]) {
    assert.deepEqual(await verify015(withJobs([...jobs, fullJob("preview-full-run1", 0, "completed", conclusion), fullJob("preview-full", 2, "completed", conclusion)])), expected)
  }
  assert.deepEqual(await verify015(withJobs([...jobs, fullJob("preview-full-run1", 0, "in_progress", null)])), expected)
  for (const name of required) {
    for (const change of [
      { conclusion: "failure" }, { conclusion: "skipped" }, { conclusion: "cancelled" },
      { status: "in_progress", conclusion: null }, { run_attempt: 2 }, { head_sha: "d".repeat(40) },
    ]) await assert.rejects(verify015(withJobs(jobs.map((job) => job.name === name ? { ...job, ...change } : job))),
      new RegExp(`requires successful ${name}`))
    await assert.rejects(verify015(withJobs(jobs.filter((job) => job.name !== name))), new RegExp(`requires successful ${name}`))
  }
})

test("v0.1.5 keeps its own dispatch, Release, tag, and manifest guards", async () => {
  for (const [changed, reason] of [
    [{ "/releases/tags/v0.1.5": { ...release015["/releases/tags/v0.1.5"], draft: true } }, /v0\.1\.5 GitHub Release must be published/],
    [{ "/releases/tags/v0.1.5": { ...release015["/releases/tags/v0.1.5"], prerelease: true } }, /v0\.1\.5 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.1.5": { ref: "refs/tags/v0.1.5", object: { type: "commit", sha: commit014 } } }, /v0\.1\.5 tag does not resolve to approved commit/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } }, /Remote main differs from approved commit/],
  ]) await assert.rejects(verify015(changed), reason)
  for (const [changes, reason] of [
    [{ env: { RELEASE_VERSION: "v0.1.5", GITHUB_EVENT_NAME: "push" } }, /Pages requires a manual dispatch/],
    [{ env: { RELEASE_VERSION: "v0.1.5", GITHUB_REF: "refs/heads/feature" } }, /Pages requires the main branch ref/],
    [{ head: "d".repeat(40) }, /approved commit differ/],
    [{ manifest: { ...manifest015, latest: "v0.1.4" } }, /Registry latest must be v0\.1\.5/],
    [{ manifest: { ...manifest015, versions: { ...manifest015.versions, "v0.1.5": { status: "candidate" } } } }, /v0\.1\.5 must be released in the manifest/],
    // v0.1.4 can no longer be selected after latest moves to v0.1.5.
    [{ env: { RELEASE_VERSION: "v0.1.4" } }, /Registry latest must be v0\.1\.4/],
  ]) await assert.rejects(verify015({}, changes), reason)
})

test("v0.1.5 requires v0.1.0, v0.1.1, v0.1.2, v0.1.3, and v0.1.4 to be preserved", async () => {
  const entries = { "v0.1.0": archive, "v0.1.1": publishedArchive, "v0.1.2": latestArchive, "v0.1.3": archive013, "v0.1.4": archive014 }
  for (const [version, commit, versionTree] of [["v0.1.0", oldCommit, oldTree], ["v0.1.1", publishedCommit, publishedTree], ["v0.1.2", latestCommit, latestTree], ["v0.1.3", commit013, tree013], ["v0.1.4", commit014, tree014]]) {
    const name = version.replaceAll(".", "\\.")
    const release = release015[`/releases/tags/${version}`]
    const others = Object.entries(entries).filter(([other]) => other !== version).flatMap(([, files]) => files)
    const approvedTree = (changed) => ({ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...others, ...changed] } })
    for (const [changed, reason] of [
      [{ [`/releases/tags/${version}`]: { ...release, id: 1 } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, target_commitish: sha } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, draft: true } }, `${name} GitHub Release must be published`],
      [{ [`/git/ref/tags/${version}`]: { ref: `refs/tags/${version}`, object: { type: "commit", sha } } }, `${name} official tag moved`],
      [{ [`/git/commits/${commit}`]: { tree: { sha: "invalid" } } }, "Previous release commit tree is missing"],
      [{ [`/git/trees/${versionTree}?recursive=1`]: { truncated: true, tree: entries[version] } }, "Complete Git tree is required"],
      [approvedTree([{ ...entries[version][0], sha: "d".repeat(40) }]), `${name} archive differs from official tag`],
      [approvedTree([{ ...entries[version][0], mode: "100755" }]), `${name} archive differs from official tag`],
      [approvedTree([...entries[version], { ...entries[version][0], path: `registry/releases/${version}/extra.json` }]), `${name} archive differs from official tag`],
      [approvedTree([]), "Previous release archive is absent or invalid"],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: encodedManifest({ [version]: { status: "changed" } }) }, `${name} manifest record differs`],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: { encoding: "none", content: "" } }, "Official previous manifest is unavailable"],
    ]) await assert.rejects(verify015(changed), new RegExp(reason), `${version}: ${reason}`)
    const versions = { ...manifest015.versions }
    delete versions[version]
    await assert.rejects(verify015({}, { manifest: { ...manifest015, versions } }), new RegExp(`${name} must remain released`))
    await assert.rejects(verify015({}, { manifest: { ...manifest015, versions: { ...manifest015.versions,
      [version]: { ...manifest015.versions[version], files: {} } } } }), new RegExp(`${name} manifest record differs`))
  }
})

// v0.2.0 fixture: the Releases, tags, archive trees, and manifest records of v0.1.0 to v0.1.5 are unchanged.
const commit015 = "d4b2204baf16601c15bd75fda65285a0206ec140"
const tree015 = "c3".repeat(20)
const archive015 = [{ path: "registry/releases/v0.1.5/catalog.json", mode: "100644", type: "blob", sha: "d4".repeat(20) }]
const record015 = { status: "released", files: { "catalog.json": "6".repeat(64) } }
const archives020 = [...archives015, ...archive015]
const published020 = { "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": latestRecord, "v0.1.3": record013, "v0.1.4": record014, "v0.1.5": record015 }
const manifest020 = { ...manifest, latest: "v0.2.0", versions: { ...published020, "v0.2.0": { status: "released" } } }
const release020 = { ...release015,
  "/releases/tags/v0.2.0": { tag_name: "v0.2.0", draft: false, prerelease: false, published_at: "2099-01-01T00:00:00Z" },
  "/git/ref/tags/v0.2.0": { ref: "refs/tags/v0.2.0", object: { type: "commit", sha } },
  "/releases/tags/v0.1.5": { ...release015["/releases/tags/v0.1.5"], id: 497349740, target_commitish: commit015 },
  "/git/ref/tags/v0.1.5": { ref: "refs/tags/v0.1.5", object: { type: "commit", sha: commit015 } },
  [`/git/commits/${commit015}`]: { tree: { sha: tree015 } },
  [`/git/trees/${tree015}?recursive=1`]: { truncated: false, tree: archives020 },
  [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: archives020 },
  [`/contents/registry/releases/manifest.json?ref=${commit015}`]: encodedManifest(published020),
}
const verify020 = (apiChanges = {}, changes = {}) => verify({ env: { RELEASE_VERSION: "v0.2.0" }, manifest: manifest020, ...changes }, { ...release020, ...apiChanges })

test("v0.2.0 uses the same short-check condition and does not read the Linux full run", async () => {
  const expected = { ...nextExpected, version: "v0.2.0" }
  assert.deepEqual(await verify020(), expected)
  for (const conclusion of ["failure", "success"]) {
    assert.deepEqual(await verify020(withJobs([...jobs, fullJob("preview-full-run1", 0, "completed", conclusion), fullJob("preview-full", 2, "completed", conclusion)])), expected)
  }
  assert.deepEqual(await verify020(withJobs([...jobs, fullJob("preview-full-run1", 0, "in_progress", null)])), expected)
  for (const name of required) {
    for (const change of [
      { conclusion: "failure" }, { conclusion: "skipped" }, { conclusion: "cancelled" },
      { status: "in_progress", conclusion: null }, { run_attempt: 2 }, { head_sha: "d".repeat(40) },
    ]) await assert.rejects(verify020(withJobs(jobs.map((job) => job.name === name ? { ...job, ...change } : job))),
      new RegExp(`requires successful ${name}`))
    await assert.rejects(verify020(withJobs(jobs.filter((job) => job.name !== name))), new RegExp(`requires successful ${name}`))
  }
})

test("v0.2.0 keeps its own dispatch, Release, tag, and manifest guards", async () => {
  for (const [changed, reason] of [
    [{ "/releases/tags/v0.2.0": { ...release020["/releases/tags/v0.2.0"], draft: true } }, /v0\.2\.0 GitHub Release must be published/],
    [{ "/releases/tags/v0.2.0": { ...release020["/releases/tags/v0.2.0"], prerelease: true } }, /v0\.2\.0 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.2.0": { ref: "refs/tags/v0.2.0", object: { type: "commit", sha: commit015 } } }, /v0\.2\.0 tag does not resolve to approved commit/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } }, /Remote main differs from approved commit/],
  ]) await assert.rejects(verify020(changed), reason)
  for (const [changes, reason] of [
    [{ env: { RELEASE_VERSION: "v0.2.0", GITHUB_EVENT_NAME: "push" } }, /Pages requires a manual dispatch/],
    [{ env: { RELEASE_VERSION: "v0.2.0", GITHUB_REF: "refs/heads/feature" } }, /Pages requires the main branch ref/],
    [{ head: "d".repeat(40) }, /approved commit differ/],
    [{ manifest: { ...manifest020, latest: "v0.1.5" } }, /Registry latest must be v0\.2\.0/],
    [{ manifest: { ...manifest020, versions: { ...manifest020.versions, "v0.2.0": { status: "candidate" } } } }, /v0\.2\.0 must be released in the manifest/],
    // v0.1.5 can no longer be selected after latest moves to v0.2.0.
    [{ env: { RELEASE_VERSION: "v0.1.5" } }, /Registry latest must be v0\.1\.5/],
  ]) await assert.rejects(verify020({}, changes), reason)
})

test("v0.2.0 requires v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, and v0.1.5 to be preserved", async () => {
  const entries = { "v0.1.0": archive, "v0.1.1": publishedArchive, "v0.1.2": latestArchive, "v0.1.3": archive013, "v0.1.4": archive014, "v0.1.5": archive015 }
  for (const [version, commit, versionTree] of [["v0.1.0", oldCommit, oldTree], ["v0.1.1", publishedCommit, publishedTree], ["v0.1.2", latestCommit, latestTree], ["v0.1.3", commit013, tree013], ["v0.1.4", commit014, tree014], ["v0.1.5", commit015, tree015]]) {
    const name = version.replaceAll(".", "\\.")
    const release = release020[`/releases/tags/${version}`]
    const others = Object.entries(entries).filter(([other]) => other !== version).flatMap(([, files]) => files)
    const approvedTree = (changed) => ({ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...others, ...changed] } })
    for (const [changed, reason] of [
      [{ [`/releases/tags/${version}`]: { ...release, id: 1 } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, target_commitish: sha } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, draft: true } }, `${name} GitHub Release must be published`],
      [{ [`/git/ref/tags/${version}`]: { ref: `refs/tags/${version}`, object: { type: "commit", sha } } }, `${name} official tag moved`],
      [{ [`/git/commits/${commit}`]: { tree: { sha: "invalid" } } }, "Previous release commit tree is missing"],
      [{ [`/git/trees/${versionTree}?recursive=1`]: { truncated: true, tree: entries[version] } }, "Complete Git tree is required"],
      [approvedTree([{ ...entries[version][0], sha: "d".repeat(40) }]), `${name} archive differs from official tag`],
      [approvedTree([{ ...entries[version][0], mode: "100755" }]), `${name} archive differs from official tag`],
      [approvedTree([...entries[version], { ...entries[version][0], path: `registry/releases/${version}/extra.json` }]), `${name} archive differs from official tag`],
      [approvedTree([]), "Previous release archive is absent or invalid"],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: encodedManifest({ [version]: { status: "changed" } }) }, `${name} manifest record differs`],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: { encoding: "none", content: "" } }, "Official previous manifest is unavailable"],
    ]) await assert.rejects(verify020(changed), new RegExp(reason), `${version}: ${reason}`)
    const versions = { ...manifest020.versions }
    delete versions[version]
    await assert.rejects(verify020({}, { manifest: { ...manifest020, versions } }), new RegExp(`${name} must remain released`))
    await assert.rejects(verify020({}, { manifest: { ...manifest020, versions: { ...manifest020.versions,
      [version]: { ...manifest020.versions[version], files: {} } } } }), new RegExp(`${name} manifest record differs`))
  }
})

// v0.2.1 fixture: the Releases, tags, archive trees, and manifest records of v0.1.0 to v0.2.0 are unchanged.
const commit020 = "388323b954509d230d79d00c21ff98424a1aade8"
const tree020 = "e5".repeat(20)
const archive020 = [{ path: "registry/releases/v0.2.0/catalog.json", mode: "100644", type: "blob", sha: "f6".repeat(20) }]
const record020 = { status: "released", files: { "catalog.json": "7".repeat(64) } }
const archives021 = [...archives020, ...archive020]
const published021 = { "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": latestRecord, "v0.1.3": record013, "v0.1.4": record014, "v0.1.5": record015, "v0.2.0": record020 }
const manifest021 = { ...manifest, latest: "v0.2.1", versions: { ...published021, "v0.2.1": { status: "released" } } }
const release021 = { ...release020,
  "/releases/tags/v0.2.1": { tag_name: "v0.2.1", draft: false, prerelease: false, published_at: "2099-01-01T00:00:00Z" },
  "/git/ref/tags/v0.2.1": { ref: "refs/tags/v0.2.1", object: { type: "commit", sha } },
  "/releases/tags/v0.2.0": { ...release020["/releases/tags/v0.2.0"], id: 497651489, target_commitish: commit020 },
  "/git/ref/tags/v0.2.0": { ref: "refs/tags/v0.2.0", object: { type: "commit", sha: commit020 } },
  [`/git/commits/${commit020}`]: { tree: { sha: tree020 } },
  [`/git/trees/${tree020}?recursive=1`]: { truncated: false, tree: archives021 },
  [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: archives021 },
  [`/contents/registry/releases/manifest.json?ref=${commit020}`]: encodedManifest(published021),
}
const verify021 = (apiChanges = {}, changes = {}) => verify({ env: { RELEASE_VERSION: "v0.2.1" }, manifest: manifest021, ...changes }, { ...release021, ...apiChanges })

test("v0.2.1 uses the same short-check condition and does not read the Linux full run", async () => {
  const expected = { ...nextExpected, version: "v0.2.1" }
  assert.deepEqual(await verify021(), expected)
  for (const conclusion of ["failure", "success"]) {
    assert.deepEqual(await verify021(withJobs([...jobs, fullJob("preview-full-run1", 0, "completed", conclusion), fullJob("preview-full", 2, "completed", conclusion)])), expected)
  }
  assert.deepEqual(await verify021(withJobs([...jobs, fullJob("preview-full-run1", 0, "in_progress", null)])), expected)
  for (const name of required) {
    for (const change of [
      { conclusion: "failure" }, { conclusion: "skipped" }, { conclusion: "cancelled" },
      { status: "in_progress", conclusion: null }, { run_attempt: 2 }, { head_sha: "d".repeat(40) },
    ]) await assert.rejects(verify021(withJobs(jobs.map((job) => job.name === name ? { ...job, ...change } : job))),
      new RegExp(`requires successful ${name}`))
    await assert.rejects(verify021(withJobs(jobs.filter((job) => job.name !== name))), new RegExp(`requires successful ${name}`))
  }
})

test("v0.2.1 keeps its own dispatch, Release, tag, and manifest guards", async () => {
  for (const [changed, reason] of [
    [{ "/releases/tags/v0.2.1": { ...release021["/releases/tags/v0.2.1"], draft: true } }, /v0\.2\.1 GitHub Release must be published/],
    [{ "/releases/tags/v0.2.1": { ...release021["/releases/tags/v0.2.1"], prerelease: true } }, /v0\.2\.1 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.2.1": { ref: "refs/tags/v0.2.1", object: { type: "commit", sha: commit020 } } }, /v0\.2\.1 tag does not resolve to approved commit/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } }, /Remote main differs from approved commit/],
  ]) await assert.rejects(verify021(changed), reason)
  for (const [changes, reason] of [
    [{ env: { RELEASE_VERSION: "v0.2.1", GITHUB_EVENT_NAME: "push" } }, /Pages requires a manual dispatch/],
    [{ env: { RELEASE_VERSION: "v0.2.1", GITHUB_REF: "refs/heads/feature" } }, /Pages requires the main branch ref/],
    [{ head: "d".repeat(40) }, /approved commit differ/],
    [{ manifest: { ...manifest021, latest: "v0.2.0" } }, /Registry latest must be v0\.2\.1/],
    [{ manifest: { ...manifest021, versions: { ...manifest021.versions, "v0.2.1": { status: "candidate" } } } }, /v0\.2\.1 must be released in the manifest/],
    // v0.2.0 can no longer be selected after latest moves to v0.2.1.
    [{ env: { RELEASE_VERSION: "v0.2.0" } }, /Registry latest must be v0\.2\.0/],
  ]) await assert.rejects(verify021({}, changes), reason)
})

test("v0.2.1 requires v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, and v0.2.0 to be preserved", async () => {
  const entries = { "v0.1.0": archive, "v0.1.1": publishedArchive, "v0.1.2": latestArchive, "v0.1.3": archive013, "v0.1.4": archive014, "v0.1.5": archive015, "v0.2.0": archive020 }
  for (const [version, commit, versionTree] of [["v0.1.0", oldCommit, oldTree], ["v0.1.1", publishedCommit, publishedTree], ["v0.1.2", latestCommit, latestTree], ["v0.1.3", commit013, tree013], ["v0.1.4", commit014, tree014], ["v0.1.5", commit015, tree015], ["v0.2.0", commit020, tree020]]) {
    const name = version.replaceAll(".", "\\.")
    const release = release021[`/releases/tags/${version}`]
    const others = Object.entries(entries).filter(([other]) => other !== version).flatMap(([, files]) => files)
    const approvedTree = (changed) => ({ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...others, ...changed] } })
    for (const [changed, reason] of [
      [{ [`/releases/tags/${version}`]: { ...release, id: 1 } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, target_commitish: sha } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, draft: true } }, `${name} GitHub Release must be published`],
      [{ [`/git/ref/tags/${version}`]: { ref: `refs/tags/${version}`, object: { type: "commit", sha } } }, `${name} official tag moved`],
      [{ [`/git/commits/${commit}`]: { tree: { sha: "invalid" } } }, "Previous release commit tree is missing"],
      [{ [`/git/trees/${versionTree}?recursive=1`]: { truncated: true, tree: entries[version] } }, "Complete Git tree is required"],
      [approvedTree([{ ...entries[version][0], sha: "d".repeat(40) }]), `${name} archive differs from official tag`],
      [approvedTree([{ ...entries[version][0], mode: "100755" }]), `${name} archive differs from official tag`],
      [approvedTree([...entries[version], { ...entries[version][0], path: `registry/releases/${version}/extra.json` }]), `${name} archive differs from official tag`],
      [approvedTree([]), "Previous release archive is absent or invalid"],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: encodedManifest({ [version]: { status: "changed" } }) }, `${name} manifest record differs`],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: { encoding: "none", content: "" } }, "Official previous manifest is unavailable"],
    ]) await assert.rejects(verify021(changed), new RegExp(reason), `${version}: ${reason}`)
    const versions = { ...manifest021.versions }
    delete versions[version]
    await assert.rejects(verify021({}, { manifest: { ...manifest021, versions } }), new RegExp(`${name} must remain released`))
    await assert.rejects(verify021({}, { manifest: { ...manifest021, versions: { ...manifest021.versions,
      [version]: { ...manifest021.versions[version], files: {} } } } }), new RegExp(`${name} manifest record differs`))
  }
})

// v0.2.2 fixture: the Releases, tags, archive trees, and manifest records of v0.1.0 to v0.2.1 are unchanged.
const commit021 = "e869385301ab3a981854129a12750012508796ea"
const tree021 = "1a".repeat(20)
const archive021 = [{ path: "registry/releases/v0.2.1/catalog.json", mode: "100644", type: "blob", sha: "2b".repeat(20) }]
const record021 = { status: "released", files: { "catalog.json": "8".repeat(64) } }
const archives022 = [...archives021, ...archive021]
const published022 = { "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": latestRecord, "v0.1.3": record013, "v0.1.4": record014, "v0.1.5": record015, "v0.2.0": record020, "v0.2.1": record021 }
const manifest022 = { ...manifest, latest: "v0.2.2", versions: { ...published022, "v0.2.2": { status: "released" } } }
const release022 = { ...release021,
  "/releases/tags/v0.2.2": { tag_name: "v0.2.2", draft: false, prerelease: false, published_at: "2099-01-01T00:00:00Z" },
  "/git/ref/tags/v0.2.2": { ref: "refs/tags/v0.2.2", object: { type: "commit", sha } },
  "/releases/tags/v0.2.1": { ...release021["/releases/tags/v0.2.1"], id: 499008217, target_commitish: commit021 },
  "/git/ref/tags/v0.2.1": { ref: "refs/tags/v0.2.1", object: { type: "commit", sha: commit021 } },
  [`/git/commits/${commit021}`]: { tree: { sha: tree021 } },
  [`/git/trees/${tree021}?recursive=1`]: { truncated: false, tree: archives022 },
  [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: archives022 },
  [`/contents/registry/releases/manifest.json?ref=${commit021}`]: encodedManifest(published022),
}
const verify022 = (apiChanges = {}, changes = {}) => verify({ env: { RELEASE_VERSION: "v0.2.2" }, manifest: manifest022, ...changes }, { ...release022, ...apiChanges })

test("v0.2.2 uses the same short-check condition and does not read the Linux full run", async () => {
  const expected = { ...nextExpected, version: "v0.2.2" }
  assert.deepEqual(await verify022(), expected)
  for (const conclusion of ["failure", "success"]) {
    assert.deepEqual(await verify022(withJobs([...jobs, fullJob("preview-full-run1", 0, "completed", conclusion), fullJob("preview-full", 2, "completed", conclusion)])), expected)
  }
  assert.deepEqual(await verify022(withJobs([...jobs, fullJob("preview-full-run1", 0, "in_progress", null)])), expected)
  for (const name of required) {
    for (const change of [
      { conclusion: "failure" }, { conclusion: "skipped" }, { conclusion: "cancelled" },
      { status: "in_progress", conclusion: null }, { run_attempt: 2 }, { head_sha: "d".repeat(40) },
    ]) await assert.rejects(verify022(withJobs(jobs.map((job) => job.name === name ? { ...job, ...change } : job))),
      new RegExp(`requires successful ${name}`))
    await assert.rejects(verify022(withJobs(jobs.filter((job) => job.name !== name))), new RegExp(`requires successful ${name}`))
  }
})

test("v0.2.2 keeps its own dispatch, Release, tag, and manifest guards", async () => {
  for (const [changed, reason] of [
    [{ "/releases/tags/v0.2.2": { ...release022["/releases/tags/v0.2.2"], draft: true } }, /v0\.2\.2 GitHub Release must be published/],
    [{ "/releases/tags/v0.2.2": { ...release022["/releases/tags/v0.2.2"], prerelease: true } }, /v0\.2\.2 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.2.2": { ref: "refs/tags/v0.2.2", object: { type: "commit", sha: commit021 } } }, /v0\.2\.2 tag does not resolve to approved commit/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } }, /Remote main differs from approved commit/],
  ]) await assert.rejects(verify022(changed), reason)
  for (const [changes, reason] of [
    [{ env: { RELEASE_VERSION: "v0.2.2", GITHUB_EVENT_NAME: "push" } }, /Pages requires a manual dispatch/],
    [{ env: { RELEASE_VERSION: "v0.2.2", GITHUB_REF: "refs/heads/feature" } }, /Pages requires the main branch ref/],
    [{ head: "d".repeat(40) }, /approved commit differ/],
    [{ manifest: { ...manifest022, latest: "v0.2.1" } }, /Registry latest must be v0\.2\.2/],
    [{ manifest: { ...manifest022, versions: { ...manifest022.versions, "v0.2.2": { status: "candidate" } } } }, /v0\.2\.2 must be released in the manifest/],
    // v0.2.1 can no longer be selected after latest moves to v0.2.2.
    [{ env: { RELEASE_VERSION: "v0.2.1" } }, /Registry latest must be v0\.2\.1/],
  ]) await assert.rejects(verify022({}, changes), reason)
})

test("v0.2.2 requires v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, and v0.2.1 to be preserved", async () => {
  const entries = { "v0.1.0": archive, "v0.1.1": publishedArchive, "v0.1.2": latestArchive, "v0.1.3": archive013, "v0.1.4": archive014, "v0.1.5": archive015, "v0.2.0": archive020, "v0.2.1": archive021 }
  for (const [version, commit, versionTree] of [["v0.1.0", oldCommit, oldTree], ["v0.1.1", publishedCommit, publishedTree], ["v0.1.2", latestCommit, latestTree], ["v0.1.3", commit013, tree013], ["v0.1.4", commit014, tree014], ["v0.1.5", commit015, tree015], ["v0.2.0", commit020, tree020], ["v0.2.1", commit021, tree021]]) {
    const name = version.replaceAll(".", "\\.")
    const release = release022[`/releases/tags/${version}`]
    const others = Object.entries(entries).filter(([other]) => other !== version).flatMap(([, files]) => files)
    const approvedTree = (changed) => ({ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...others, ...changed] } })
    for (const [changed, reason] of [
      [{ [`/releases/tags/${version}`]: { ...release, id: 1 } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, target_commitish: sha } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, draft: true } }, `${name} GitHub Release must be published`],
      [{ [`/git/ref/tags/${version}`]: { ref: `refs/tags/${version}`, object: { type: "commit", sha } } }, `${name} official tag moved`],
      [{ [`/git/commits/${commit}`]: { tree: { sha: "invalid" } } }, "Previous release commit tree is missing"],
      [{ [`/git/trees/${versionTree}?recursive=1`]: { truncated: true, tree: entries[version] } }, "Complete Git tree is required"],
      [approvedTree([{ ...entries[version][0], sha: "d".repeat(40) }]), `${name} archive differs from official tag`],
      [approvedTree([{ ...entries[version][0], mode: "100755" }]), `${name} archive differs from official tag`],
      [approvedTree([...entries[version], { ...entries[version][0], path: `registry/releases/${version}/extra.json` }]), `${name} archive differs from official tag`],
      [approvedTree([]), "Previous release archive is absent or invalid"],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: encodedManifest({ [version]: { status: "changed" } }) }, `${name} manifest record differs`],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: { encoding: "none", content: "" } }, "Official previous manifest is unavailable"],
    ]) await assert.rejects(verify022(changed), new RegExp(reason), `${version}: ${reason}`)
    const versions = { ...manifest022.versions }
    delete versions[version]
    await assert.rejects(verify022({}, { manifest: { ...manifest022, versions } }), new RegExp(`${name} must remain released`))
    await assert.rejects(verify022({}, { manifest: { ...manifest022, versions: { ...manifest022.versions,
      [version]: { ...manifest022.versions[version], files: {} } } } }), new RegExp(`${name} manifest record differs`))
  }
})

// v0.2.3 fixture: the Releases, tags, archive trees, and manifest records of v0.1.0 to v0.2.2 are unchanged.
const commit022 = "a00016e7ad8b8203fe9c4e08926bf2d0dc673e2b"
const tree022 = "3c".repeat(20)
const archive022 = [{ path: "registry/releases/v0.2.2/catalog.json", mode: "100644", type: "blob", sha: "4d".repeat(20) }]
const record022 = { status: "released", files: { "catalog.json": "9".repeat(64) } }
const archives023 = [...archives022, ...archive022]
const published023 = { "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": latestRecord, "v0.1.3": record013, "v0.1.4": record014, "v0.1.5": record015, "v0.2.0": record020, "v0.2.1": record021, "v0.2.2": record022 }
const manifest023 = { ...manifest, latest: "v0.2.3", versions: { ...published023, "v0.2.3": { status: "released" } } }
const release023 = { ...release022,
  "/releases/tags/v0.2.3": { tag_name: "v0.2.3", draft: false, prerelease: false, published_at: "2099-01-01T00:00:00Z" },
  "/git/ref/tags/v0.2.3": { ref: "refs/tags/v0.2.3", object: { type: "commit", sha } },
  "/releases/tags/v0.2.2": { ...release022["/releases/tags/v0.2.2"], id: 499376380, target_commitish: commit022 },
  "/git/ref/tags/v0.2.2": { ref: "refs/tags/v0.2.2", object: { type: "commit", sha: commit022 } },
  [`/git/commits/${commit022}`]: { tree: { sha: tree022 } },
  [`/git/trees/${tree022}?recursive=1`]: { truncated: false, tree: archives023 },
  [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: archives023 },
  [`/contents/registry/releases/manifest.json?ref=${commit022}`]: encodedManifest(published023),
}
const verify023 = (apiChanges = {}, changes = {}) => verify({ env: { RELEASE_VERSION: "v0.2.3" }, manifest: manifest023, ...changes }, { ...release023, ...apiChanges })

test("v0.2.3 uses the same short-check condition and does not read the Linux full run", async () => {
  const expected = { ...nextExpected, version: "v0.2.3" }
  assert.deepEqual(await verify023(), expected)
  for (const conclusion of ["failure", "success"]) {
    assert.deepEqual(await verify023(withJobs([...jobs, fullJob("preview-full-run1", 0, "completed", conclusion), fullJob("preview-full", 2, "completed", conclusion)])), expected)
  }
  assert.deepEqual(await verify023(withJobs([...jobs, fullJob("preview-full-run1", 0, "in_progress", null)])), expected)
  for (const name of required) {
    for (const change of [
      { conclusion: "failure" }, { conclusion: "skipped" }, { conclusion: "cancelled" },
      { status: "in_progress", conclusion: null }, { run_attempt: 2 }, { head_sha: "d".repeat(40) },
    ]) await assert.rejects(verify023(withJobs(jobs.map((job) => job.name === name ? { ...job, ...change } : job))),
      new RegExp(`requires successful ${name}`))
    await assert.rejects(verify023(withJobs(jobs.filter((job) => job.name !== name))), new RegExp(`requires successful ${name}`))
  }
})

test("v0.2.3 keeps its own dispatch, Release, tag, and manifest guards", async () => {
  for (const [changed, reason] of [
    [{ "/releases/tags/v0.2.3": { ...release023["/releases/tags/v0.2.3"], draft: true } }, /v0\.2\.3 GitHub Release must be published/],
    [{ "/releases/tags/v0.2.3": { ...release023["/releases/tags/v0.2.3"], prerelease: true } }, /v0\.2\.3 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.2.3": { ref: "refs/tags/v0.2.3", object: { type: "commit", sha: commit022 } } }, /v0\.2\.3 tag does not resolve to approved commit/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } }, /Remote main differs from approved commit/],
  ]) await assert.rejects(verify023(changed), reason)
  for (const [changes, reason] of [
    [{ env: { RELEASE_VERSION: "v0.2.3", GITHUB_EVENT_NAME: "push" } }, /Pages requires a manual dispatch/],
    [{ env: { RELEASE_VERSION: "v0.2.3", GITHUB_REF: "refs/heads/feature" } }, /Pages requires the main branch ref/],
    [{ head: "d".repeat(40) }, /approved commit differ/],
    [{ manifest: { ...manifest023, latest: "v0.2.2" } }, /Registry latest must be v0\.2\.3/],
    [{ manifest: { ...manifest023, versions: { ...manifest023.versions, "v0.2.3": { status: "candidate" } } } }, /v0\.2\.3 must be released in the manifest/],
    // v0.2.2 can no longer be selected after latest moves to v0.2.3.
    [{ env: { RELEASE_VERSION: "v0.2.2" } }, /Registry latest must be v0\.2\.2/],
  ]) await assert.rejects(verify023({}, changes), reason)
})

test("v0.2.3 requires v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, v0.2.1, and v0.2.2 to be preserved", async () => {
  const entries = { "v0.1.0": archive, "v0.1.1": publishedArchive, "v0.1.2": latestArchive, "v0.1.3": archive013, "v0.1.4": archive014, "v0.1.5": archive015, "v0.2.0": archive020, "v0.2.1": archive021, "v0.2.2": archive022 }
  for (const [version, commit, versionTree] of [["v0.1.0", oldCommit, oldTree], ["v0.1.1", publishedCommit, publishedTree], ["v0.1.2", latestCommit, latestTree], ["v0.1.3", commit013, tree013], ["v0.1.4", commit014, tree014], ["v0.1.5", commit015, tree015], ["v0.2.0", commit020, tree020], ["v0.2.1", commit021, tree021], ["v0.2.2", commit022, tree022]]) {
    const name = version.replaceAll(".", "\\.")
    const release = release023[`/releases/tags/${version}`]
    const others = Object.entries(entries).filter(([other]) => other !== version).flatMap(([, files]) => files)
    const approvedTree = (changed) => ({ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...others, ...changed] } })
    for (const [changed, reason] of [
      [{ [`/releases/tags/${version}`]: { ...release, id: 1 } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, target_commitish: sha } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, draft: true } }, `${name} GitHub Release must be published`],
      [{ [`/git/ref/tags/${version}`]: { ref: `refs/tags/${version}`, object: { type: "commit", sha } } }, `${name} official tag moved`],
      [{ [`/git/commits/${commit}`]: { tree: { sha: "invalid" } } }, "Previous release commit tree is missing"],
      [{ [`/git/trees/${versionTree}?recursive=1`]: { truncated: true, tree: entries[version] } }, "Complete Git tree is required"],
      [approvedTree([{ ...entries[version][0], sha: "d".repeat(40) }]), `${name} archive differs from official tag`],
      [approvedTree([{ ...entries[version][0], mode: "100755" }]), `${name} archive differs from official tag`],
      [approvedTree([...entries[version], { ...entries[version][0], path: `registry/releases/${version}/extra.json` }]), `${name} archive differs from official tag`],
      [approvedTree([]), "Previous release archive is absent or invalid"],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: encodedManifest({ [version]: { status: "changed" } }) }, `${name} manifest record differs`],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: { encoding: "none", content: "" } }, "Official previous manifest is unavailable"],
    ]) await assert.rejects(verify023(changed), new RegExp(reason), `${version}: ${reason}`)
    const versions = { ...manifest023.versions }
    delete versions[version]
    await assert.rejects(verify023({}, { manifest: { ...manifest023, versions } }), new RegExp(`${name} must remain released`))
    await assert.rejects(verify023({}, { manifest: { ...manifest023, versions: { ...manifest023.versions,
      [version]: { ...manifest023.versions[version], files: {} } } } }), new RegExp(`${name} manifest record differs`))
  }
})

// v0.2.4 fixture: the Releases, tags, archive trees, and manifest records of v0.1.0 to v0.2.3 are unchanged.
const commit023 = "f588d5799dc94bd5ada2548277c581f35a59d764"
const tree023 = "5e".repeat(20)
const archive023 = [{ path: "registry/releases/v0.2.3/catalog.json", mode: "100644", type: "blob", sha: "6f".repeat(20) }]
const record023 = { status: "released", files: { "catalog.json": "b".repeat(64) } }
const archives024 = [...archives023, ...archive023]
const published024 = { "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": latestRecord, "v0.1.3": record013, "v0.1.4": record014, "v0.1.5": record015, "v0.2.0": record020, "v0.2.1": record021, "v0.2.2": record022, "v0.2.3": record023 }
const manifest024 = { ...manifest, latest: "v0.2.4", versions: { ...published024, "v0.2.4": { status: "released" } } }
const release024 = { ...release023,
  "/releases/tags/v0.2.4": { tag_name: "v0.2.4", draft: false, prerelease: false, published_at: "2099-01-01T00:00:00Z" },
  "/git/ref/tags/v0.2.4": { ref: "refs/tags/v0.2.4", object: { type: "commit", sha } },
  "/releases/tags/v0.2.3": { ...release023["/releases/tags/v0.2.3"], id: 500134355, target_commitish: commit023 },
  "/git/ref/tags/v0.2.3": { ref: "refs/tags/v0.2.3", object: { type: "commit", sha: commit023 } },
  [`/git/commits/${commit023}`]: { tree: { sha: tree023 } },
  [`/git/trees/${tree023}?recursive=1`]: { truncated: false, tree: archives024 },
  [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: archives024 },
  [`/contents/registry/releases/manifest.json?ref=${commit023}`]: encodedManifest(published024),
}
const verify024 = (apiChanges = {}, changes = {}) => verify({ env: { RELEASE_VERSION: "v0.2.4" }, manifest: manifest024, ...changes }, { ...release024, ...apiChanges })

test("v0.2.4 uses the same short-check condition and does not read the Linux full run", async () => {
  const expected = { ...nextExpected, version: "v0.2.4" }
  assert.deepEqual(await verify024(), expected)
  for (const conclusion of ["failure", "success"]) {
    assert.deepEqual(await verify024(withJobs([...jobs, fullJob("preview-full-run1", 0, "completed", conclusion), fullJob("preview-full", 2, "completed", conclusion)])), expected)
  }
  assert.deepEqual(await verify024(withJobs([...jobs, fullJob("preview-full-run1", 0, "in_progress", null)])), expected)
  for (const name of required) {
    for (const change of [
      { conclusion: "failure" }, { conclusion: "skipped" }, { conclusion: "cancelled" },
      { status: "in_progress", conclusion: null }, { run_attempt: 2 }, { head_sha: "d".repeat(40) },
    ]) await assert.rejects(verify024(withJobs(jobs.map((job) => job.name === name ? { ...job, ...change } : job))),
      new RegExp(`requires successful ${name}`))
    await assert.rejects(verify024(withJobs(jobs.filter((job) => job.name !== name))), new RegExp(`requires successful ${name}`))
  }
})

test("v0.2.4 keeps its own dispatch, Release, tag, and manifest guards", async () => {
  for (const [changed, reason] of [
    [{ "/releases/tags/v0.2.4": { ...release024["/releases/tags/v0.2.4"], draft: true } }, /v0\.2\.4 GitHub Release must be published/],
    [{ "/releases/tags/v0.2.4": { ...release024["/releases/tags/v0.2.4"], prerelease: true } }, /v0\.2\.4 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.2.4": { ref: "refs/tags/v0.2.4", object: { type: "commit", sha: commit023 } } }, /v0\.2\.4 tag does not resolve to approved commit/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } }, /Remote main differs from approved commit/],
  ]) await assert.rejects(verify024(changed), reason)
  for (const [changes, reason] of [
    [{ env: { RELEASE_VERSION: "v0.2.4", GITHUB_EVENT_NAME: "push" } }, /Pages requires a manual dispatch/],
    [{ env: { RELEASE_VERSION: "v0.2.4", GITHUB_REF: "refs/heads/feature" } }, /Pages requires the main branch ref/],
    [{ head: "d".repeat(40) }, /approved commit differ/],
    [{ manifest: { ...manifest024, latest: "v0.2.3" } }, /Registry latest must be v0\.2\.4/],
    [{ manifest: { ...manifest024, versions: { ...manifest024.versions, "v0.2.4": { status: "candidate" } } } }, /v0\.2\.4 must be released in the manifest/],
    // v0.2.3 can no longer be selected after latest moves to v0.2.4.
    [{ env: { RELEASE_VERSION: "v0.2.3" } }, /Registry latest must be v0\.2\.3/],
  ]) await assert.rejects(verify024({}, changes), reason)
})

test("v0.2.4 requires v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, v0.2.1, v0.2.2, and v0.2.3 to be preserved", async () => {
  const entries = { "v0.1.0": archive, "v0.1.1": publishedArchive, "v0.1.2": latestArchive, "v0.1.3": archive013, "v0.1.4": archive014, "v0.1.5": archive015, "v0.2.0": archive020, "v0.2.1": archive021, "v0.2.2": archive022, "v0.2.3": archive023 }
  for (const [version, commit, versionTree] of [["v0.1.0", oldCommit, oldTree], ["v0.1.1", publishedCommit, publishedTree], ["v0.1.2", latestCommit, latestTree], ["v0.1.3", commit013, tree013], ["v0.1.4", commit014, tree014], ["v0.1.5", commit015, tree015], ["v0.2.0", commit020, tree020], ["v0.2.1", commit021, tree021], ["v0.2.2", commit022, tree022], ["v0.2.3", commit023, tree023]]) {
    const name = version.replaceAll(".", "\\.")
    const release = release024[`/releases/tags/${version}`]
    const others = Object.entries(entries).filter(([other]) => other !== version).flatMap(([, files]) => files)
    const approvedTree = (changed) => ({ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...others, ...changed] } })
    for (const [changed, reason] of [
      [{ [`/releases/tags/${version}`]: { ...release, id: 1 } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, target_commitish: sha } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, draft: true } }, `${name} GitHub Release must be published`],
      [{ [`/git/ref/tags/${version}`]: { ref: `refs/tags/${version}`, object: { type: "commit", sha } } }, `${name} official tag moved`],
      [{ [`/git/commits/${commit}`]: { tree: { sha: "invalid" } } }, "Previous release commit tree is missing"],
      [{ [`/git/trees/${versionTree}?recursive=1`]: { truncated: true, tree: entries[version] } }, "Complete Git tree is required"],
      [approvedTree([{ ...entries[version][0], sha: "d".repeat(40) }]), `${name} archive differs from official tag`],
      [approvedTree([{ ...entries[version][0], mode: "100755" }]), `${name} archive differs from official tag`],
      [approvedTree([...entries[version], { ...entries[version][0], path: `registry/releases/${version}/extra.json` }]), `${name} archive differs from official tag`],
      [approvedTree([]), "Previous release archive is absent or invalid"],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: encodedManifest({ [version]: { status: "changed" } }) }, `${name} manifest record differs`],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: { encoding: "none", content: "" } }, "Official previous manifest is unavailable"],
    ]) await assert.rejects(verify024(changed), new RegExp(reason), `${version}: ${reason}`)
    const versions = { ...manifest024.versions }
    delete versions[version]
    await assert.rejects(verify024({}, { manifest: { ...manifest024, versions } }), new RegExp(`${name} must remain released`))
    await assert.rejects(verify024({}, { manifest: { ...manifest024, versions: { ...manifest024.versions,
      [version]: { ...manifest024.versions[version], files: {} } } } }), new RegExp(`${name} manifest record differs`))
  }
})

// v0.2.5 fixture: the Releases, tags, archive trees, and manifest records of v0.1.0 to v0.2.4 are unchanged.
const commit024 = "d2713604f67127946b650a4b70f4839995e3806e"
const tree024 = "7a".repeat(20)
const archive024 = [{ path: "registry/releases/v0.2.4/catalog.json", mode: "100644", type: "blob", sha: "8b".repeat(20) }]
const record024 = { status: "released", files: { "catalog.json": "d".repeat(64) } }
const archives025 = [...archives024, ...archive024]
const published025 = { "v0.1.0": oldRecord, "v0.1.1": publishedRecord, "v0.1.2": latestRecord, "v0.1.3": record013, "v0.1.4": record014, "v0.1.5": record015, "v0.2.0": record020, "v0.2.1": record021, "v0.2.2": record022, "v0.2.3": record023, "v0.2.4": record024 }
const manifest025 = { ...manifest, latest: "v0.2.5", versions: { ...published025, "v0.2.5": { status: "released" } } }
const release025 = { ...release024,
  "/releases/tags/v0.2.5": { tag_name: "v0.2.5", draft: false, prerelease: false, published_at: "2099-01-01T00:00:00Z" },
  "/git/ref/tags/v0.2.5": { ref: "refs/tags/v0.2.5", object: { type: "commit", sha } },
  "/releases/tags/v0.2.4": { ...release024["/releases/tags/v0.2.4"], id: 502255233, target_commitish: commit024 },
  "/git/ref/tags/v0.2.4": { ref: "refs/tags/v0.2.4", object: { type: "commit", sha: commit024 } },
  [`/git/commits/${commit024}`]: { tree: { sha: tree024 } },
  [`/git/trees/${tree024}?recursive=1`]: { truncated: false, tree: archives025 },
  [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: archives025 },
  [`/contents/registry/releases/manifest.json?ref=${commit024}`]: encodedManifest(published025),
}
const verify025 = (apiChanges = {}, changes = {}) => verify({ env: { RELEASE_VERSION: "v0.2.5" }, manifest: manifest025, ...changes }, { ...release025, ...apiChanges })

test("v0.2.5 uses the same short-check condition and does not read the Linux full run", async () => {
  const expected = { ...nextExpected, version: "v0.2.5" }
  assert.deepEqual(await verify025(), expected)
  for (const conclusion of ["failure", "success"]) {
    assert.deepEqual(await verify025(withJobs([...jobs, fullJob("preview-full-run1", 0, "completed", conclusion), fullJob("preview-full", 2, "completed", conclusion)])), expected)
  }
  assert.deepEqual(await verify025(withJobs([...jobs, fullJob("preview-full-run1", 0, "in_progress", null)])), expected)
  for (const name of required) {
    for (const change of [
      { conclusion: "failure" }, { conclusion: "skipped" }, { conclusion: "cancelled" },
      { status: "in_progress", conclusion: null }, { run_attempt: 2 }, { head_sha: "d".repeat(40) },
    ]) await assert.rejects(verify025(withJobs(jobs.map((job) => job.name === name ? { ...job, ...change } : job))),
      new RegExp(`requires successful ${name}`))
    await assert.rejects(verify025(withJobs(jobs.filter((job) => job.name !== name))), new RegExp(`requires successful ${name}`))
  }
})

test("v0.2.5 keeps its own dispatch, Release, tag, and manifest guards", async () => {
  for (const [changed, reason] of [
    [{ "/releases/tags/v0.2.5": { ...release025["/releases/tags/v0.2.5"], draft: true } }, /v0\.2\.5 GitHub Release must be published/],
    [{ "/releases/tags/v0.2.5": { ...release025["/releases/tags/v0.2.5"], prerelease: true } }, /v0\.2\.5 GitHub Release must be published/],
    [{ "/git/ref/tags/v0.2.5": { ref: "refs/tags/v0.2.5", object: { type: "commit", sha: commit024 } } }, /v0\.2\.5 tag does not resolve to approved commit/],
    [{ "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "d".repeat(40) } } }, /Remote main differs from approved commit/],
  ]) await assert.rejects(verify025(changed), reason)
  for (const [changes, reason] of [
    [{ env: { RELEASE_VERSION: "v0.2.5", GITHUB_EVENT_NAME: "push" } }, /Pages requires a manual dispatch/],
    [{ env: { RELEASE_VERSION: "v0.2.5", GITHUB_REF: "refs/heads/feature" } }, /Pages requires the main branch ref/],
    [{ head: "d".repeat(40) }, /approved commit differ/],
    [{ manifest: { ...manifest025, latest: "v0.2.4" } }, /Registry latest must be v0\.2\.5/],
    [{ manifest: { ...manifest025, versions: { ...manifest025.versions, "v0.2.5": { status: "candidate" } } } }, /v0\.2\.5 must be released in the manifest/],
    // v0.2.4 can no longer be selected after latest moves to v0.2.5.
    [{ env: { RELEASE_VERSION: "v0.2.4" } }, /Registry latest must be v0\.2\.4/],
  ]) await assert.rejects(verify025({}, changes), reason)
})

test("v0.2.5 requires v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, v0.2.1, v0.2.2, v0.2.3, and v0.2.4 to be preserved", async () => {
  const entries = { "v0.1.0": archive, "v0.1.1": publishedArchive, "v0.1.2": latestArchive, "v0.1.3": archive013, "v0.1.4": archive014, "v0.1.5": archive015, "v0.2.0": archive020, "v0.2.1": archive021, "v0.2.2": archive022, "v0.2.3": archive023, "v0.2.4": archive024 }
  for (const [version, commit, versionTree] of [["v0.1.0", oldCommit, oldTree], ["v0.1.1", publishedCommit, publishedTree], ["v0.1.2", latestCommit, latestTree], ["v0.1.3", commit013, tree013], ["v0.1.4", commit014, tree014], ["v0.1.5", commit015, tree015], ["v0.2.0", commit020, tree020], ["v0.2.1", commit021, tree021], ["v0.2.2", commit022, tree022], ["v0.2.3", commit023, tree023], ["v0.2.4", commit024, tree024]]) {
    const name = version.replaceAll(".", "\\.")
    const release = release025[`/releases/tags/${version}`]
    const others = Object.entries(entries).filter(([other]) => other !== version).flatMap(([, files]) => files)
    const approvedTree = (changed) => ({ [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [...others, ...changed] } })
    for (const [changed, reason] of [
      [{ [`/releases/tags/${version}`]: { ...release, id: 1 } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, target_commitish: sha } }, `${name} GitHub Release identity changed`],
      [{ [`/releases/tags/${version}`]: { ...release, draft: true } }, `${name} GitHub Release must be published`],
      [{ [`/git/ref/tags/${version}`]: { ref: `refs/tags/${version}`, object: { type: "commit", sha } } }, `${name} official tag moved`],
      [{ [`/git/commits/${commit}`]: { tree: { sha: "invalid" } } }, "Previous release commit tree is missing"],
      [{ [`/git/trees/${versionTree}?recursive=1`]: { truncated: true, tree: entries[version] } }, "Complete Git tree is required"],
      [approvedTree([{ ...entries[version][0], sha: "d".repeat(40) }]), `${name} archive differs from official tag`],
      [approvedTree([{ ...entries[version][0], mode: "100755" }]), `${name} archive differs from official tag`],
      [approvedTree([...entries[version], { ...entries[version][0], path: `registry/releases/${version}/extra.json` }]), `${name} archive differs from official tag`],
      [approvedTree([]), "Previous release archive is absent or invalid"],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: encodedManifest({ [version]: { status: "changed" } }) }, `${name} manifest record differs`],
      [{ [`/contents/registry/releases/manifest.json?ref=${commit}`]: { encoding: "none", content: "" } }, "Official previous manifest is unavailable"],
    ]) await assert.rejects(verify025(changed), new RegExp(reason), `${version}: ${reason}`)
    const versions = { ...manifest025.versions }
    delete versions[version]
    await assert.rejects(verify025({}, { manifest: { ...manifest025, versions } }), new RegExp(`${name} must remain released`))
    await assert.rejects(verify025({}, { manifest: { ...manifest025, versions: { ...manifest025.versions,
      [version]: { ...manifest025.versions[version], files: {} } } } }), new RegExp(`${name} manifest record differs`))
  }
})

test("the manual Pages workflow offers exactly the versions that the gate supports", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/pages-manual.yml", import.meta.url), "utf8")
  const options = workflow.match(/^ {8}options:\n((?: {10}- .+\n)+)/m)?.[1]
  assert.deepEqual(options?.trim().split(/\n\s*/).map((line) => line.slice(2)), [...preservedVersions.keys()])
})
