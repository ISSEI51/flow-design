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

test("v0.1.1 requires a completed full raw run and verdict in the same latest attempt, and preserves v0.1.0", async () => {
  const oldCommit = "48d9cdaaa0dd567de38aa4855a76e673c882f67d"
  const oldTree = "e".repeat(40)
  const archive = [{ path: "registry/releases/v0.1.0/catalog.json", mode: "100644", type: "blob", sha: "f".repeat(40) }]
  const oldRecord = { status: "released", files: { "catalog.json": "1".repeat(64) } }
  const nextManifest = { ...manifest, latest: "v0.1.1", versions: { "v0.1.0": oldRecord, "v0.1.1": { status: "released" } } }
  const full = ["preview-full-run1", "preview-full"].map((name, index) => ({ id: 200 + index,
    run_id: 17, run_attempt: 1, head_sha: sha, name, status: "completed", conclusion: "success" }))
  const nextJobs = [...jobs, ...full]
  const next = {
    "/releases/tags/v0.1.1": { tag_name: "v0.1.1", draft: false, prerelease: false, published_at: "2026-12-08T00:00:00Z" },
    "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "commit", sha } },
    "/releases/tags/v0.1.0": { ...responses["/releases/tags/v0.1.0"], id: 473146679, target_commitish: oldCommit },
    "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "commit", sha: oldCommit } },
    [`/git/commits/${oldCommit}`]: { tree: { sha: oldTree } },
    [`/git/trees/${oldTree}?recursive=1`]: { truncated: false, tree: archive },
    [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: archive },
    [`/contents/registry/releases/manifest.json?ref=${oldCommit}`]: { encoding: "base64", content: Buffer.from(JSON.stringify({ versions: { "v0.1.0": oldRecord } })).toString("base64") },
    [jobsPath]: { total_count: nextJobs.length, jobs: nextJobs },
  }
  const options = { env: { RELEASE_VERSION: "v0.1.1" }, manifest: nextManifest }
  assert.equal((await verify(options, next)).qualityDecision, "full-run-raw-pass")
  const failedRaw = nextJobs.map((job) => job.name === "preview-full-run1" ? { ...job, conclusion: "failure" } : job)
  const review = { id: 202, run_id: 17, run_attempt: 1, head_sha: sha,
    name: "preview-full-review", status: "completed", conclusion: "success" }
  assert.equal((await verify(options, { ...next, [jobsPath]: { total_count: 7, jobs: [...failedRaw, review] } })).qualityDecision,
    "full-run-evaluated-failures")
  for (const changed of [
    { [jobsPath]: { total_count: jobs.length, jobs } },
    { [jobsPath]: { total_count: nextJobs.length, jobs: failedRaw } },
    { [jobsPath]: { total_count: 7, jobs: [...failedRaw, { ...review, conclusion: "skipped" }] } },
    { [jobsPath]: { total_count: 7, jobs: [...failedRaw, { ...review, run_attempt: 2 }] } },
    { [jobsPath]: { total_count: 7, jobs: [...failedRaw, { ...review, run_id: 18 }] } },
    { [jobsPath]: { total_count: 7, jobs: [...failedRaw, { ...review, head_sha: "d".repeat(40) }] } },
    { [jobsPath]: { total_count: nextJobs.length, jobs: nextJobs.map((job) => job.name === "preview-full-run1" ? { ...job, conclusion: "skipped" } : job) } },
    { [jobsPath]: { total_count: nextJobs.length, jobs: nextJobs.map((job) => job.name === "preview-full" ? { ...job, run_id: 16 } : job) } },
    { [jobsPath]: { total_count: nextJobs.length, jobs: nextJobs.map((job) => job.name === "preview-full" ? { ...job, run_attempt: 2 } : job) } },
    { [jobsPath]: { total_count: nextJobs.length, jobs: nextJobs.map((job) => job.name === "preview-full" ? { ...job, head_sha: "d".repeat(40) } : job) } },
    { "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "commit", sha } } },
    { "/releases/tags/v0.1.0": { ...next["/releases/tags/v0.1.0"], id: 1 } },
    { [`/git/trees/${tree}?recursive=1`]: { truncated: false, tree: [{ ...archive[0], sha: "d".repeat(40) }] } },
    { [`/contents/registry/releases/manifest.json?ref=${oldCommit}`]: { encoding: "base64", content: Buffer.from(JSON.stringify({ versions: { "v0.1.0": { status: "changed" } } })).toString("base64") } },
  ]) await assert.rejects(verify(options, { ...next, ...changed }))
  await assert.rejects(verify({ ...options, env: { ...options.env, APPROVED_SHA: "d".repeat(40) } }, next))
  await assert.rejects(verify({ ...options, env: { RELEASE_VERSION: "v0.1.2" } }, next))
  await assert.rejects(verify({ ...options, manifest: { ...nextManifest, latest: "v0.1.0" } }, next))
  const newest = { ...run, id: 18, run_number: 43, run_attempt: 2 }
  await assert.rejects(verify(options, { ...next, [runsPath]: { total_count: 2, workflow_runs: [run, newest] },
    "/actions/runs/18": newest, "/actions/runs/18/attempts/2/jobs?per_page=100": { total_count: 0, jobs: [] } }))
})
