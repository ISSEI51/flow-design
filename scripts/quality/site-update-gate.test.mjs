import assert from "node:assert/strict"
import { test } from "node:test"
import { releaseCommit, releaseId, verifySiteUpdate } from "./site-update-gate.mjs"

const sha = "a".repeat(40)
const nextCommit = "c".repeat(40)
const repository = "ISSEI51/flow-design"
const env = { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: repository,
  GITHUB_REF: "refs/heads/main", GITHUB_SHA: sha, APPROVED_SHA: sha }
const manifest = JSON.stringify({ latest: "v0.1.0", cli: "4.23.1",
  versions: { "v0.1.0": { status: "released" } } })
const nextManifest = JSON.stringify({ latest: "v0.1.1", cli: "4.23.1",
  versions: { "v0.1.0": { status: "released" }, "v0.1.1": { status: "released" } } })
const run = { id: 19, run_number: 43, run_attempt: 2, head_sha: sha, head_branch: "main", event: "push",
  repository: { full_name: repository }, head_repository: { full_name: repository } }
const jobs = ["plan", "static", "site-browser"].map((name, index) => ({ id: 200 + index,
  run_id: 19, run_attempt: 2, head_sha: sha, name, status: "completed", conclusion: "success" }))
const runsPath = `/actions/workflows/quality.yml/runs?head_sha=${sha}&event=push&branch=main&per_page=100`
const jobsPath = "/actions/runs/19/attempts/2/jobs?per_page=100"
const responses = {
  "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha } },
  "/releases/tags/v0.1.0": { id: releaseId, tag_name: "v0.1.0", draft: false, prerelease: false,
    published_at: "2026-12-08T02:18:27Z" },
  "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "tag", sha: "b".repeat(40) } },
  [`/git/tags/${"b".repeat(40)}`]: { object: { type: "commit", sha: releaseCommit } },
  [runsPath]: { total_count: 1, workflow_runs: [run] },
  "/actions/runs/19": run,
  [jobsPath]: { total_count: 3, jobs },
}
const verify = (changed = {}, api = {}) => verifySiteUpdate({
  env: { ...env, ...changed.env }, head: changed.head ?? sha,
  tagCommit: changed.tagCommit ?? releaseCommit,
  registryUnchanged: changed.registryUnchanged ?? true,
  lockUnchanged: changed.lockUnchanged ?? true,
  initialTagCommit: changed.initialTagCommit ?? releaseCommit,
  historicalUnchanged: changed.historicalUnchanged ?? true,
  manifest: changed.manifest ?? manifest,
  taggedManifest: changed.taggedManifest ?? manifest,
  get: async (path) => ({ ...responses, ...api })[path],
})

test("site update accepts a newer main commit while the release tag stays fixed", async () => {
  assert.deepEqual(await verify(), { approved: sha, releaseCommit, releaseId, qualityRunId: 19, qualityAttempt: 2 })
  assert.deepEqual(await verify({}, {
    [jobsPath]: { total_count: 4, jobs: [...jobs, { id: 203, run_id: 19, head_sha: sha,
      name: "registry-install", status: "in_progress", conclusion: null }] },
  }), { approved: sha, releaseCommit, releaseId, qualityRunId: 19, qualityAttempt: 2 })
})

test("v0.1.1 accepts only the published canonical tag and identical Registry source", async () => {
  const published = { id: 500, tag_name: "v0.1.1", draft: false, prerelease: false,
    published_at: "2026-12-09T00:00:00Z" }
  const api = { "/releases/tags/v0.1.1": published,
    "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "commit", sha: nextCommit } } }
  const changed = { manifest: nextManifest, taggedManifest: nextManifest, tagCommit: nextCommit }
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 500, qualityRunId: 19, qualityAttempt: 2 })
  for (const invalid of [
    { historicalUnchanged: false }, { registryUnchanged: false }, { lockUnchanged: false },
    { taggedManifest: `${nextManifest}\n` }, { tagCommit: "short" },
    { initialTagCommit: nextCommit },
  ]) await assert.rejects(verify({ ...changed, ...invalid }, api))
  for (const invalidApi of [
    { "/releases/tags/v0.1.1": undefined },
    { "/releases/tags/v0.1.1": { ...published, draft: true } },
    { "/releases/tags/v0.1.1": { ...published, published_at: null } },
    { "/releases/tags/v0.1.1": { ...published, id: 0 } },
    { "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "commit", sha } } },
  ]) await assert.rejects(verify(changed, { ...api, ...invalidApi }))
})

test("each required Quality job belongs to the selected run attempt", async () => {
  for (const name of ["plan", "static", "site-browser"]) {
    const withAttempt = (change) => jobs.map((job) => job.name === name ? change(job) : job)
    const matching = withAttempt((job) => ({ ...job, run_attempt: run.run_attempt }))
    assert.equal((await verify({}, { [jobsPath]: { total_count: matching.length, jobs: matching } })).qualityAttempt,
      run.run_attempt)
    for (const changed of [
      withAttempt((job) => ({ ...job, run_attempt: run.run_attempt - 1 })),
      withAttempt((job) => { const { run_attempt, ...missing } = job; return missing }),
    ]) await assert.rejects(verify({}, { [jobsPath]: { total_count: changed.length, jobs: changed } }),
      new RegExp(`The latest Quality attempt requires successful ${name}`))
  }
})

test("dispatch and fixed distribution guards reject changed inputs", async () => {
  for (const changed of [
    { env: { GITHUB_EVENT_NAME: "push" } }, { env: { GITHUB_REPOSITORY: "other/repo" } },
    { env: { GITHUB_REF: "refs/heads/feature" } }, { env: { APPROVED_SHA: "short" } },
    { env: { GITHUB_SHA: releaseCommit } }, { head: releaseCommit },
    { tagCommit: sha }, { registryUnchanged: false }, { lockUnchanged: false },
    { taggedManifest: `${manifest}\n` },
    { manifest: JSON.stringify({ ...JSON.parse(manifest), latest: null }) },
    { manifest: JSON.stringify({ ...JSON.parse(manifest), versions: { ...JSON.parse(manifest).versions,
      "v0.2.0": { status: "released" } } }) },
  ]) await assert.rejects(verify(changed))
})

test("moved main, tag, or replaced Release is rejected", async () => {
  for (const api of [
    { "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: releaseCommit } } },
    { "/releases/tags/v0.1.0": { ...responses["/releases/tags/v0.1.0"], id: releaseId + 1 } },
    { "/releases/tags/v0.1.0": { ...responses["/releases/tags/v0.1.0"], draft: true } },
    { "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "commit", sha } } },
  ]) await assert.rejects(verify({}, api))
})

test("only successful site checks from the newest main Quality attempt qualify", async () => {
  const old = { ...run, id: 18, run_number: 42, run_attempt: 1 }
  await assert.rejects(verify({}, { [runsPath]: { total_count: 2, workflow_runs: [old, run] },
    [jobsPath]: { total_count: 2, jobs: jobs.slice(0, 2) } }))
  for (const changed of [
    jobs.slice(0, 2),
    jobs.map((job) => job.name === "site-browser" ? { ...job, status: "in_progress", conclusion: null } : job),
    jobs.map((job) => job.name === "static" ? { ...job, conclusion: "failure" } : job),
    jobs.map((job) => job.name === "plan" ? { ...job, conclusion: "skipped" } : job),
    [...jobs, { ...jobs[0], id: 204 }],
    jobs.map((job) => job.name === "static" ? { ...job, head_sha: releaseCommit } : job),
  ]) await assert.rejects(verify({}, { [jobsPath]: { total_count: changed.length, jobs: changed } }))
  await assert.rejects(verify({}, { "/actions/runs/19": { ...run, run_attempt: 3 } }))
  await assert.rejects(verify({}, { [runsPath]: { total_count: 2, workflow_runs: [run] } }))
})
