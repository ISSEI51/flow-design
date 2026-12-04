import assert from "node:assert/strict"
import { test } from "node:test"
import { verifyPublication } from "./publication-gate.mjs"

const sha = "a".repeat(40)
const env = { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: "ISSEI51/flow-design", GITHUB_REF: "refs/heads/main", GITHUB_SHA: sha, APPROVED_SHA: sha }
const manifest = { latest: "v0.1.0", cli: "4.23.1", versions: { "v0.1.0": { status: "released" } } }
const responses = {
  "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha } },
  "/releases/tags/v0.1.0": { tag_name: "v0.1.0", draft: false, prerelease: false, published_at: "2026-12-03T00:00:00Z" },
  "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "tag", sha: "b".repeat(40) } },
  [`/git/tags/${"b".repeat(40)}`]: { object: { type: "commit", sha } },
  [`/actions/workflows/quality.yml/runs?head_sha=${sha}&event=push&status=completed&per_page=100`]: { workflow_runs: [{ id: 17, head_sha: sha, head_branch: "main", event: "push", status: "completed", conclusion: "success" }] },
  "/actions/runs/17/jobs?per_page=100": { jobs: ["plan", "static", "registry-install", "site-browser", "preview-full"].map((name) => ({ name, status: "completed", conclusion: "success" })) },
}
const verify = (changes = {}, apiChanges = {}) => verifyPublication({ env: { ...env, ...changes.env }, head: changes.head ?? sha, manifest: changes.manifest ?? manifest, get: async (path) => ({ ...responses, ...apiChanges })[path] })

test("requires exact repo, main, checkout, published Release, tag commit, and all Quality jobs", async () => {
  assert.deepEqual(await verify(), { approved: sha, version: "v0.1.0", qualityRunId: 17, cli: "4.23.1" })
  for (const changed of [
    { env: { GITHUB_REPOSITORY: "other/repo" } },
    { env: { GITHUB_REF: "refs/heads/feature" } },
    { env: { GITHUB_SHA: "c".repeat(40) } },
    { head: "c".repeat(40) },
    { manifest: { ...manifest, latest: null } },
  ]) await assert.rejects(verify(changed))
  await assert.rejects(verify({}, { "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: "c".repeat(40) } } }))
  await assert.rejects(verify({}, { "/releases/tags/v0.1.0": { ...responses["/releases/tags/v0.1.0"], draft: true } }))
  await assert.rejects(verify({}, { [`/git/tags/${"b".repeat(40)}`]: { object: { type: "commit", sha: "c".repeat(40) } } }))
  await assert.rejects(verify({}, { "/actions/runs/17/jobs?per_page=100": { jobs: responses["/actions/runs/17/jobs?per_page=100"].jobs.slice(0, -1) } }))
})
