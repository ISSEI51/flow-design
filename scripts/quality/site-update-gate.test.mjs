import assert from "node:assert/strict"
import { test } from "node:test"
import { packageDifferences, publishedPages, releaseCommit, releaseId, repository,
  verifyDeploymentApproval, verifySiteUpdate } from "./site-update-gate.mjs"

const approved = "a".repeat(40)
const env = { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: repository,
  GITHUB_REF: "refs/heads/main", GITHUB_SHA: approved, APPROVED_SHA: approved,
  GITHUB_RUN_ID: "90", GITHUB_RUN_ATTEMPT: "1" }
const checkout = { head: approved, releaseCommit, publishedPreviewSha: publishedPages.sha,
  lockSha256: "b".repeat(64), packageScriptDifferences: [],
  buildInputs: Object.fromEntries([
    "package.json", "package-lock.json", ".node-version",
    "scripts/registry/publish-artifacts.mjs", "scripts/quality/prepare-pages.mjs",
    "scripts/quality/check-artifact.mjs", "site/vite.config.ts",
    "site/scripts/build-preview-bundle.mjs", "site/scripts/postbuild.mjs",
  ].map((path) => [path, "b".repeat(64)])) }
const quality = { id: 19, run_number: 43, run_attempt: 2, head_sha: approved,
  head_branch: "main", event: "push", repository: { full_name: repository },
  head_repository: { full_name: repository } }
const jobs = ["plan", "static", "site-browser"].map((name, index) => ({
  id: 200 + index, run_id: 19, run_attempt: 2, head_sha: approved, name,
  status: "completed", conclusion: "success",
}))
const runsPath = "/actions/workflows/quality.yml/runs?head_sha=" + approved + "&event=push&branch=main&per_page=100"
const jobPath = "/actions/runs/19/attempts/2/jobs?per_page=100"
const pagesRunPath = "/actions/runs/" + publishedPages.runId
const deploymentPath = "/deployments/" + publishedPages.deploymentId + "/statuses?per_page=100"
const baseline = {
  "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: approved } },
  "/releases/latest": { id: releaseId, tag_name: "v0.1.0" },
  "/releases/tags/v0.1.0": { id: releaseId, tag_name: "v0.1.0",
    target_commitish: releaseCommit, draft: false, prerelease: false,
    published_at: "2026-12-08T02:18:27Z" },
  "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "commit", sha: releaseCommit } },
  "/deployments?environment=github-pages&per_page=100": [{
    id: publishedPages.deploymentId, sha: publishedPages.sha, environment: "github-pages", ref: "main",
  }],
  [deploymentPath]: [{ state: "success",
    log_url: "https://github.com/" + repository + "/actions/runs/" + publishedPages.runId + "/job/1" }],
  [pagesRunPath]: { id: publishedPages.runId, head_sha: publishedPages.sha,
    run_attempt: publishedPages.attempt, event: "workflow_dispatch", status: "completed",
    conclusion: "success", path: ".github/workflows/pages-site-update.yml",
    repository: { full_name: repository } },
  [pagesRunPath + "/artifacts?per_page=100"]: {
    total_count: 1, artifacts: [{ id: publishedPages.artifactId, name: "github-pages",
      digest: publishedPages.artifactDigest, expired: false }],
  },
  [runsPath]: { total_count: 1, workflow_runs: [quality] },
  "/actions/runs/19": quality,
  [jobPath]: { total_count: jobs.length, jobs },
}
const catalogUrl = "https://issei51.github.io/flow-design/r/catalog.json"
const changelogUrl = "https://issei51.github.io/flow-design/r/changelog.json"
function verify({ api = {}, changedEnv = {}, changedCheckout = {}, publicChanged = {},
  allowCurrentDeployment = false } = {}) {
  return verifySiteUpdate({ env: { ...env, ...changedEnv }, checkout: { ...checkout, ...changedCheckout },
    get: async (path) => ({ ...baseline, ...api })[path], allowCurrentDeployment,
    request: async (url) => ({ status: 200, url, json: async () => publicChanged[url] ??
      (url === catalogUrl ? { version: "v0.1.0" } : { releases: [{ version: "v0.1.0" }] }) }) })
}

test("reviewed main and published v0.1.0 produce one bound proof", async () => {
  const proof = await verify()
  assert.equal(proof.approvedSha, approved)
  assert.equal(proof.qualityRunId, 19)
  assert.equal(proof.qualityAttempt, 2)
  assert.deepEqual(proof.publishedPages, publishedPages)
})

test("newer release, Pages deployment, or public latest prevent rollback", async () => {
  for (const api of [
    { "/releases/latest": { id: 800, tag_name: "v0.1.1" } },
    { "/releases/tags/v0.1.0": { ...baseline["/releases/tags/v0.1.0"], id: 800 } },
    { "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "commit", sha: approved } } },
    { "/deployments?environment=github-pages&per_page=100": [
      { id: 9999, sha: approved, environment: "github-pages", ref: "main" },
      ...baseline["/deployments?environment=github-pages&per_page=100"],
    ] },
  ]) await assert.rejects(verify({ api }))
  await assert.rejects(verify({ publicChanged: { [catalogUrl]: { version: "v0.1.1" } } }))
  await assert.rejects(verify({ publicChanged: { [changelogUrl]: {
    releases: [{ version: "v0.1.1" }, { version: "v0.1.0" }],
  } } }))
})

test("recheck tolerates only this run's pending Pages deployment", async () => {
  const api = { "/deployments?environment=github-pages&per_page=100": [
    { id: 9999, sha: approved, environment: "github-pages", ref: "main" },
    ...baseline["/deployments?environment=github-pages&per_page=100"],
  ], "/deployments/9999/statuses?per_page=100": [{
    state: "waiting", log_url: "https://github.com/" + repository + "/actions/runs/90/job/4",
  }] }
  assert.equal((await verify({ api, allowCurrentDeployment: true })).approvedSha, approved)
  await assert.rejects(verify({ api }))
  await assert.rejects(verify({ api: { ...api, "/deployments/9999/statuses?per_page=100": [{
    state: "success", log_url: "https://github.com/" + repository + "/actions/runs/90/job/4",
  }] }, allowCurrentDeployment: true }))
})

test("missing, duplicate, failed, or stale Quality evidence is refused", async () => {
  for (const changedJobs of [jobs.slice(0, 2), [...jobs, { ...jobs[0], id: 999 }],
    jobs.map((j) => j.name === "static" ? { ...j, conclusion: "failure" } : j),
    jobs.map((j) => j.name === "site-browser" ? { ...j, run_attempt: 1 } : j)]) {
    await assert.rejects(verify({ api: { [jobPath]: { total_count: changedJobs.length, jobs: changedJobs } } }))
  }
  await assert.rejects(verify({ api: { [runsPath]: { total_count: 2, workflow_runs: [quality] } } }))
  await assert.rejects(verify({ changedEnv: { APPROVED_SHA: releaseCommit } }))
  await assert.rejects(verify({ changedCheckout: { lockSha256: "invalid" } }))
})

test("dependency and build scripts remain identical to the release tag", () => {
  const tagged = { dependencies: { react: "1" }, scripts: {
    "site:build": "node build.mjs", "test:pages": "old test",
  } }
  const candidate = structuredClone(tagged)
  candidate.scripts["test:pages"] = "new test"
  assert.deepEqual(packageDifferences(JSON.stringify(candidate), JSON.stringify(tagged)), [{
    name: "test:pages", released: "old test", current: "new test",
  }])
  candidate.dependencies.react = "2"
  assert.throws(() => packageDifferences(JSON.stringify(candidate), JSON.stringify(tagged)), /dependencies/)
  candidate.dependencies.react = "1"
  candidate.scripts["site:build"] = "node unsafe.mjs"
  assert.throws(() => packageDifferences(JSON.stringify(candidate), JSON.stringify(tagged)), /Build/)
})

test("independent approval binds run and artifact and refuses bypass", async () => {
  const proof = { schema: 1, approvedSha: approved, runId: 90, attempt: 1,
    artifactSha256: "c".repeat(64) }
  const comment = { schema: 1, repository, runId: 90, attempt: 1, approvedSha: approved,
    artifactSha256: proof.artifactSha256, publishedDeploymentId: publishedPages.deploymentId,
    knownPreviewFailure: "site/tests/preview-i18n.spec.ts: English Pattern previews explain required setup and blocked push delivery",
    impact: "Published Preview already has a Japanese switch name in English." }
  const environment = { id: 10, name: "github-pages", can_admins_bypass: false,
    protection_rules: [{ type: "required_reviewers", prevent_self_review: true,
      reviewers: [{ type: "User", reviewer: { id: 88 } }] }] }
  const approval = { state: "approved", user: { id: 88, login: "reviewer" },
    environments: [{ id: 10, name: "github-pages" }], comment: JSON.stringify(comment) }
  const run = { id: 90, run_attempt: 1, head_sha: approved, repository: { full_name: repository },
    actor: { id: 77 }, triggering_actor: { id: 77 } }
  const replies = { "/environments/github-pages": environment, "/actions/runs/90/approvals": [approval],
    "/actions/runs/90/attempts/1": run,
    "/actions/runs/90/artifacts?per_page=100": { total_count: 1, artifacts: [{
      id: 400, name: "github-pages", digest: "sha256:" + "e".repeat(64), expired: false,
      size_in_bytes: 1200, workflow_run: { id: 90, head_sha: approved },
    }] },
    "/collaborators/reviewer/permission": { user: { id: 88 }, permission: "write" } }
  const approvalCheck = (api = {}) => verifyDeploymentApproval({ env, proof,
    get: async (path) => ({ ...replies, ...api })[path] })
  await approvalCheck()
  await assert.rejects(approvalCheck({ "/environments/github-pages": {
    ...environment, can_admins_bypass: true,
  } }))
  await assert.rejects(approvalCheck({ "/actions/runs/90/approvals": [{
    ...approval, user: { id: 77, login: "actor" },
  }] }))
  await assert.rejects(approvalCheck({ "/actions/runs/90/approvals": [{
    ...approval, comment: JSON.stringify({ ...comment, artifactSha256: "d".repeat(64) }),
  }] }))
  await assert.rejects(approvalCheck({ "/actions/runs/90/artifacts?per_page=100": {
    total_count: 0, artifacts: [],
  } }))
})
