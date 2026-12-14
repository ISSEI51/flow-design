import assert from "node:assert/strict"
import { test } from "node:test"
import { verifyPublication } from "./publication-gate.mjs"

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
  await assert.rejects(verifyNext({}, { env: { RELEASE_VERSION: "v0.1.2" } }), /Only v0\.1\.0 and v0\.1\.1/)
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
