import assert from "node:assert/strict"
import { test } from "node:test"
import { buildInputPaths, legacyPages, packageDifferences, previewPatch, releaseCommit,
  releaseId, repository, verifySiteAhead } from "./site-ahead-gate.mjs"

const approved = "a".repeat(40)
const env = { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: repository,
  GITHUB_REF: "refs/heads/main", GITHUB_SHA: approved, APPROVED_SHA: approved,
  GITHUB_RUN_ID: "90", GITHUB_RUN_ATTEMPT: "1" }
const checkout = { head: approved, releaseCommit, previewSourceSha: legacyPages.sha,
  previewTree: legacyPages.previewTree, lockSha256: "b".repeat(64),
  packageScriptDifferences: [],
  buildInputs: Object.fromEntries(buildInputPaths.map((path) => [path, "b".repeat(64)])) }
const quality = { id: 19, run_number: 43, run_attempt: 2, head_sha: approved,
  head_branch: "main", event: "push", repository: { full_name: repository },
  head_repository: { full_name: repository } }
const qualityJobs = ["plan", "static", "site-browser"].map((name, index) => ({
  id: 200 + index, run_id: 19, run_attempt: 2, head_sha: approved,
  name, status: "completed", conclusion: "success",
}))
const runsPath = "/actions/workflows/quality.yml/runs?head_sha=" + approved + "&event=push&branch=main&per_page=100"
const baseDeployment = { id: legacyPages.deploymentId, sha: legacyPages.sha,
  environment: "github-pages", ref: "main" }
const run = { id: legacyPages.runId, head_sha: legacyPages.sha, head_branch: "main",
  run_attempt: 1, event: "workflow_dispatch", status: "completed", conclusion: "success",
  path: ".github/workflows/pages-site-update.yml", repository: { full_name: repository } }
const successful = (name, steps) => ({ id: name === "deploy" ? 147475413171 : 147474898302,
  run_id: legacyPages.runId, run_attempt: 1, name, status: "completed", conclusion: "success",
  head_sha: legacyPages.sha, steps: steps.map((step) => ({ name: step, conclusion: "success" })) })
const jobs = [successful("build", [
  "Verify main, unchanged release, and short site Quality jobs", "Run npm run quality:site",
  "Upload only the verified static site",
]), successful("deploy", ["Deploy the verified artifact from this workflow run"])]
const statusUrl = "https://github.com/" + repository + "/actions/runs/" + legacyPages.runId + "/job/147475413171"
const api = {
  "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: approved } },
  "/releases/latest": { id: releaseId, tag_name: "v0.1.0" },
  "/releases/tags/v0.1.0": { id: releaseId, tag_name: "v0.1.0", target_commitish: releaseCommit,
    draft: false, prerelease: false, published_at: "2026-12-08T02:18:27Z" },
  "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "commit", sha: releaseCommit } },
  "/deployments?environment=github-pages&per_page=100": [baseDeployment],
  ["/deployments/" + legacyPages.deploymentId + "/statuses?per_page=100"]:
    [{ state: "success", log_url: statusUrl }],
  ["/actions/runs/" + legacyPages.runId]: run,
  ["/actions/runs/" + legacyPages.runId + "/attempts/1/jobs?per_page=100"]:
    { total_count: jobs.length, jobs },
  ["/actions/runs/" + legacyPages.runId + "/artifacts?per_page=100"]: {
    total_count: 1, artifacts: [{ id: legacyPages.artifactId, name: "github-pages",
      digest: legacyPages.artifactDigest, expired: false,
      workflow_run: { id: legacyPages.runId, head_sha: legacyPages.sha } }],
  },
  [runsPath]: { total_count: 1, workflow_runs: [quality] },
  "/actions/runs/19": quality,
  "/actions/runs/19/attempts/2/jobs?per_page=100":
    { total_count: qualityJobs.length, jobs: qualityJobs },
}
function request(url, changed = {}) {
  const path = url.split("/flow-design/")[1]
  const value = changed[path] ?? (path === "r/catalog.json" ? { version: "v0.1.0" } :
    { releases: [{ version: "v0.1.0" }] })
  const bytes = Buffer.from(JSON.stringify(value))
  return { status: 200, url, arrayBuffer: async () => bytes }
}
function verify({ responses = {}, changedEnv = {}, changedCheckout = {}, publicChanged = {},
  baselineId = null, allowCurrentDeployment = false } = {}) {
  return verifySiteAhead({ env: { ...env, ...changedEnv },
    checkout: { ...checkout, ...changedCheckout }, baselineId, allowCurrentDeployment,
    get: async (path) => ({ ...api, ...responses })[path],
    request: async (url) => request(url, publicChanged) })
}

test("current successful Pages deployment and v0.1.0 yield a bound proof", async () => {
  const proof = await verify()
  assert.equal(proof.baseline.deploymentId, legacyPages.deploymentId)
  assert.equal(proof.baseline.runId, legacyPages.runId)
  assert.equal(proof.previewSourceSha, legacyPages.sha)
  assert.equal(proof.qualityAttempt, 2)
})

test("expired historical ZIP does not replace deployment, job, and live-HTTP proof", async () => {
  const path = "/actions/runs/" + legacyPages.runId + "/artifacts?per_page=100"
  const expired = { ...api[path], artifacts: [{ ...api[path].artifacts[0], expired: true }] }
  assert.equal((await verify({ responses: { [path]: expired } })).baseline.deploymentId,
    legacyPages.deploymentId)
  await assert.rejects(verify({ responses: { [path]: { total_count: 2,
    artifacts: [api[path].artifacts[0], api[path].artifacts[0]] } } }), /Duplicate/)
})

test("new release, foreign deployment, and missing legacy source steps are refused", async () => {
  await assert.rejects(verify({ responses: {
    "/releases/latest": { id: 999, tag_name: "v0.1.1" },
  } }), /rollback/)
  await assert.rejects(verify({ responses: {
    "/deployments?environment=github-pages&per_page=100": [
      { id: 999, sha: approved, environment: "github-pages", ref: "main" }, baseDeployment,
    ],
  }, baselineId: legacyPages.deploymentId }), /baseline changed/)
  const path = "/actions/runs/" + legacyPages.runId + "/attempts/1/jobs?per_page=100"
  const changed = [{ ...jobs[0], steps: jobs[0].steps.filter((step) =>
    step.name !== "Verify main, unchanged release, and short site Quality jobs") }, jobs[1]]
  await assert.rejects(verify({ responses: { [path]: { total_count: 2, jobs: changed } } }),
    /Legacy Pages source/)
  await assert.rejects(verify({ publicChanged: { "r/catalog.json": { version: "v0.1.1" } } }),
    /Public latest/)
})

test("recheck permits only this run's pending deployment above its pinned baseline", async () => {
  const pending = { id: 999, sha: approved, environment: "github-pages", ref: "main" }
  const responses = {
    "/deployments?environment=github-pages&per_page=100": [pending, baseDeployment],
    "/deployments/999/statuses?per_page=100": [{ state: "queued",
      log_url: "https://github.com/" + repository + "/actions/runs/90/job/2" }],
  }
  assert.equal((await verify({ responses, baselineId: legacyPages.deploymentId,
    allowCurrentDeployment: true })).baseline.deploymentId, legacyPages.deploymentId)
  await assert.rejects(verify({ responses, baselineId: legacyPages.deploymentId }))
  await assert.rejects(verify({ responses: { ...responses, "/deployments/999/statuses?per_page=100":
    [{ state: "success", log_url: "https://github.com/" + repository + "/actions/runs/90/job/2" }] },
  baselineId: legacyPages.deploymentId, allowCurrentDeployment: true }))
})

test("a later ahead deployment uses its public Preview provenance, not run HEAD", async () => {
  const later = { id: 999, sha: "c".repeat(40), environment: "github-pages", ref: "main" }
  const laterRun = { ...run, id: 120, head_sha: later.sha,
    path: ".github/workflows/pages-site-ahead.yml" }
  const laterJobs = [successful("build", [
    "Verify main, published release, Pages deployment, and Quality jobs",
    "Upload only the verified static site",
  ]), successful("deploy", ["Deploy the verified artifact from this workflow run"])]
    .map((job) => ({ ...job, id: job.name === "deploy" ? 3 : 2,
      run_id: 120, head_sha: later.sha }))
  const provenance = { schema: 1, repository, runId: 120, attempt: 1,
    approvedSha: later.sha, releaseCommit, previewSourceSha: legacyPages.sha,
    previewTree: legacyPages.previewTree, patchCommit: previewPatch.commit,
    patchFileSha256: previewPatch.patchedSha256,
    patchedFrameSha256: previewPatch.patchedFrameSha256,
    protectedAssets: [
      ...Array.from({ length: 114 }, (_, i) => ({ path: "r/v0.1.0/file-" + i + ".json", sha256: "d".repeat(64) })),
      ...Array.from({ length: 114 }, (_, i) => ({ path: "r/file-" + i + ".json", sha256: "d".repeat(64) })),
      ...Array.from({ length: 25 }, (_, i) => ({ path: "preview-pages/page-" + i + ".js", sha256: "d".repeat(64) })),
      { path: "preview-frame-app.js", sha256: previewPatch.patchedFrameSha256 },
    ] }
  const responses = {
    "/deployments?environment=github-pages&per_page=100": [later, baseDeployment],
    "/deployments/999/statuses?per_page=100": [{ state: "success",
      log_url: "https://github.com/" + repository + "/actions/runs/120/job/3" }],
    "/actions/runs/120": laterRun,
    "/actions/runs/120/attempts/1/jobs?per_page=100": { total_count: 2, jobs: laterJobs },
    "/actions/runs/120/artifacts?per_page=100": { total_count: 0, artifacts: [] },
  }
  const proof = await verify({ responses, publicChanged: { "site-ahead-provenance.json": provenance } })
  assert.equal(proof.baseline.sha, later.sha)
  assert.equal(proof.previewSourceSha, legacyPages.sha)
  await assert.rejects(verify({ responses, publicChanged: {
    "site-ahead-provenance.json": { ...provenance, patchFileSha256: "e".repeat(64) },
  } }), /provenance/)
})

test("dependency or build script changes are refused", () => {
  const tagged = { dependencies: { react: "1" }, scripts: {
    "site:build": "node build.mjs", "test:pages": "old test",
  } }
  const candidate = structuredClone(tagged)
  candidate.scripts["test:pages"] = "new test"
  assert.equal(packageDifferences(JSON.stringify(candidate), JSON.stringify(tagged)).length, 1)
  candidate.dependencies.react = "2"
  assert.throws(() => packageDifferences(JSON.stringify(candidate), JSON.stringify(tagged)))
  candidate.dependencies.react = "1"
  candidate.scripts["site:build"] = "unsafe"
  assert.throws(() => packageDifferences(JSON.stringify(candidate), JSON.stringify(tagged)))
})
