import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { readRunVerdict, verifyPublication } from "./publication-gate.mjs"

const sha = "a".repeat(40)
const tree = "b".repeat(40)
const env = { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: "ISSEI51/flow-design", GITHUB_REF: "refs/heads/main", GITHUB_SHA: sha, APPROVED_SHA: sha }
const manifest = { latest: "v0.1.0", cli: "4.23.1", versions: { "v0.1.0": { status: "released" } } }
const jobsPath = "/actions/runs/17/attempts/1/jobs?per_page=100"
const jobNames = ["plan", "static", "registry-install", "site-browser", "preview-full", "preview-full-run1", "preview-full-review", "preview-scoped"]
const rawJobs = { total_count: 8, jobs: jobNames.map((name, index) => ({ id: 100 + index, run_id: 17, head_sha: sha, name, status: "completed",
  conclusion: ["preview-full-review", "preview-scoped"].includes(name) ? "skipped" : "success" })) }
const responses = {
  "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha } },
  [`/git/commits/${sha}`]: { tree: { sha: tree } },
  "/releases/tags/v0.1.0": { tag_name: "v0.1.0", draft: false, prerelease: false, published_at: "2026-12-03T00:00:00Z" },
  "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "tag", sha: "b".repeat(40) } },
  [`/git/tags/${"b".repeat(40)}`]: { object: { type: "commit", sha } },
  [`/actions/workflows/quality.yml/runs?head_sha=${sha}&event=push&status=completed&per_page=100`]: { workflow_runs: [{ id: 17, run_attempt: 1, head_sha: sha, head_branch: "main", event: "push", status: "completed", conclusion: "success" }] },
  [jobsPath]: rawJobs,
}
const rawVerdict = { verdict: "pass", decision: "raw-pass", sha, tree, runId: "17", runAttempt: "1" }
const verify = (changes = {}, apiChanges = {}) => verifyPublication({ env: { ...env, ...changes.env }, head: changes.head ?? sha, manifest: changes.manifest ?? manifest,
  get: async (path) => ({ ...responses, ...apiChanges })[path], readVerdict: async () => changes.verdict ?? rawVerdict })

test("requires exact repo, main, checkout, published Release, tag commit, and all Quality jobs", async () => {
  assert.deepEqual(await verify(), { approved: sha, version: "v0.1.0", qualityRunId: 17, qualityDecision: "raw-pass", cli: "4.23.1" })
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
  await assert.rejects(verify({}, { [jobsPath]: { ...rawJobs, jobs: rawJobs.jobs.slice(0, -1) } }))
})

test("publication distinguishes an approved evaluated failure from a raw pass and rejects foreign verdicts", async () => {
  const evaluated = { ...rawVerdict, decision: "evaluated-failures", rawVerdict: "fail", reviewer: "independent-reviewer", failedTests: [{ id: "d".repeat(64) }] }
  const failedRun = { ...responses[`/actions/workflows/quality.yml/runs?head_sha=${sha}&event=push&status=completed&per_page=100`], workflow_runs: [{ ...responses[`/actions/workflows/quality.yml/runs?head_sha=${sha}&event=push&status=completed&per_page=100`].workflow_runs[0], conclusion: "failure" }] }
  const failedJobs = { total_count: 8, jobs: rawJobs.jobs.map((job) => ({ ...job, conclusion: job.name === "preview-full-run1" ? "failure" : job.name === "preview-scoped" ? "skipped" : "success" })) }
  const failedApi = { [`/actions/workflows/quality.yml/runs?head_sha=${sha}&event=push&status=completed&per_page=100`]: failedRun, [jobsPath]: failedJobs }
  assert.equal((await verify({ verdict: evaluated }, failedApi)).qualityDecision, "evaluated-failures")
  for (const verdict of [
    { ...evaluated, sha: "b".repeat(40) }, { ...evaluated, tree: "c".repeat(40) }, { ...evaluated, runAttempt: "2" },
    { ...evaluated, failedTests: [] }, { ...evaluated, reviewer: null },
    { ...rawVerdict, decision: "unknown" }, { ...rawVerdict, verdict: "fail" },
  ]) await assert.rejects(verify({ verdict }, failedApi))
  await assert.rejects(verify({ verdict: evaluated })) // raw job succeeded, so a review cannot replace a raw pass
  await assert.rejects(verify({ verdict: evaluated }, { ...failedApi, [jobsPath]: { ...failedJobs, jobs: failedJobs.jobs.map((job) => job.name === "static" ? { ...job, conclusion: "failure" } : job) } }))
  for (const changed of [
    rawJobs.jobs.map((job) => job.name === "preview-scoped" ? { ...job, conclusion: "success" } : job),
    rawJobs.jobs.map((job) => job.name === "preview-scoped" ? { ...job, conclusion: "cancelled" } : job),
    rawJobs.jobs.map((job) => job.name === "static" ? { ...job, conclusion: "skipped" } : job),
    rawJobs.jobs.map((job) => job.name === "preview-scoped" ? { ...job, name: "unknown" } : job),
    rawJobs.jobs.map((job) => job.name === "preview-scoped" ? { ...job, name: "static" } : job),
    rawJobs.jobs.map((job) => job.name === "preview-scoped" ? { ...job, head_sha: "c".repeat(40) } : job),
  ]) await assert.rejects(verify({}, { [jobsPath]: { total_count: 8, jobs: changed } }))
})

test("publication reads only the same-run, same-attempt verdict artifact", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-publication-verdict-test-"))
  const previousFetch = globalThis.fetch
  try {
    writeFileSync(join(dir, "verdict.json"), JSON.stringify(rawVerdict))
    execFileSync("zip", ["-q", "verdict.zip", "verdict.json"], { cwd: dir })
    globalThis.fetch = async () => new Response(readFileSync(join(dir, "verdict.zip")), { status: 200 })
    const zip = readFileSync(join(dir, "verdict.zip"))
    const artifact = { id: 99, name: "preview-full-17-1-verdict", expired: false, size_in_bytes: zip.length,
      digest: `sha256:${createHash("sha256").update(zip).digest("hex")}`, workflow_run: { id: 17, head_sha: sha } }
    const input = { run: { id: 17, run_attempt: 1 }, approved: sha, token: "fixture-token", get: async () => ({ total_count: 1, artifacts: [artifact] }) }
    assert.deepEqual(await readRunVerdict(input), rawVerdict)
    await assert.rejects(readRunVerdict({ ...input, get: async () => ({ total_count: 1, artifacts: [{ ...artifact, name: "preview-full-17-2-verdict" }] }) }))
    await assert.rejects(readRunVerdict({ ...input, get: async () => ({ total_count: 1, artifacts: [{ ...artifact, workflow_run: { id: 17, head_sha: "c".repeat(40) } }] }) }))
    await assert.rejects(readRunVerdict({ ...input, get: async () => ({ total_count: 1, artifacts: [{ ...artifact, digest: `sha256:${"f".repeat(64)}` }] }) }))
    await assert.rejects(readRunVerdict({ ...input, get: async () => ({ total_count: 1, artifacts: [{ ...artifact, digest: null }] }) }))
    await assert.rejects(readRunVerdict({ ...input, get: async () => ({ total_count: 2, artifacts: [artifact, { ...artifact, id: 100 }] }) }))
    globalThis.fetch = async () => new Response(Buffer.alloc(zip.length, 0), { status: 200 })
    await assert.rejects(readRunVerdict(input))
  } finally { globalThis.fetch = previousFetch; rmSync(dir, { recursive: true, force: true }) }
})
