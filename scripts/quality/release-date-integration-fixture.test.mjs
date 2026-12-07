import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtemp, mkdir, copyFile, readdir, readFile, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { bindReviewedMac, bindReviewedSnapshot, buildFinalFromCleanCheckout, githubGet, verifyBaselineGithub, verifyDateOnlyIntegration } from "./release-date-integration-fixture.mjs"

const sha = "a".repeat(40)
const tree = "b".repeat(40)
const steps = ["typecheck", "preview:build", "test:tokens", "test:ssr", "test:patterns", "test:pages", "test:components"]
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex")
const clone = (value) => structuredClone(value)

async function fixture(decision = "raw-pass", fixtureSha = sha, fixtureTree = tree) {
  const sha = fixtureSha
  const tree = fixtureTree
  const dir = await mkdtemp(join(tmpdir(), "flow-date-auth-fixture-"))
  const runId = 107
  const attempt = 2
  const zip = (name, content) => {
    const file = join(dir, name)
    execFileSync("zip", ["-q", file, content], { cwd: dir })
    return readFile(file)
  }
  await writeFile(join(dir, "raw.txt"), "complete run-1 evidence")
  const rawZip = await zip("raw.zip", "raw.txt")
  const rawDigest = digest(rawZip)
  const verdict = {
    verdict: "pass", reasons: [], runId: String(runId), runAttempt: String(attempt), sha, tree, steps,
    records: { run1: { eventsLog: true, stepLogs: 7, artifactFiles: 15 } },
    decision, rawArtifact: { id: 501, digest: `sha256:${rawDigest}`, zipSha256: rawDigest },
  }
  if (decision === "evaluated-failures") Object.assign(verdict, { rawVerdict: "fail", failedTests: [{ id: "one" }], reviewer: "independent-reviewer" })
  await writeFile(join(dir, "verdict.json"), JSON.stringify(verdict) + "\n")
  const verdictText = await readFile(join(dir, "verdict.json"), "utf8")
  const verdictZip = await zip("verdict.zip", "verdict.json")
  const artifact = (id, name, bytes) => ({ id, name, digest: `sha256:${digest(bytes)}`, size_in_bytes: bytes.length,
    expired: false, workflow_run: { id: runId, head_sha: sha } })
  const artifacts = [artifact(501, `preview-full-${runId}-${attempt}-run1`, rawZip),
    artifact(502, `preview-full-${runId}-${attempt}-verdict`, verdictZip)]
  const names = ["plan", "static", "registry-install", "site-browser", "preview-full", "preview-full-run1", "preview-full-review", "preview-scoped"]
  const jobs = names.map((name, index) => ({ id: 100 + index, name, run_id: runId, head_sha: sha,
    status: "completed", conclusion: name === "preview-scoped" ? "skipped" : name === "preview-full-review" ?
      decision === "raw-pass" ? "skipped" : "success" : name === "preview-full-run1" && decision !== "raw-pass" ? "failure" : "success" }))
  const run = { id: runId, run_attempt: attempt, workflow_id: 91, repository: { full_name: "ISSEI51/flow-design" },
    head_sha: sha, head_branch: "main", event: "push", status: "completed", conclusion: decision === "raw-pass" ? "success" : "failure" }
  const responses = {
    "/actions/workflows/quality.yml": { id: 91, path: ".github/workflows/quality.yml" },
    [`/actions/runs/${runId}/attempts/${attempt}`]: run,
    [`/git/commits/${sha}`]: { tree: { sha: tree } },
    [`/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`]: { jobs, total_count: jobs.length },
    [`/actions/runs/${runId}/artifacts?per_page=100`]: { artifacts, total_count: artifacts.length },
  }
  const get = async (path) => clone(responses[path])
  const fetchImpl = async (url) => {
    const id = Number(/\/artifacts\/(\d+)\/zip$/.exec(url)?.[1])
    return new Response(id === 501 ? rawZip : id === 502 ? verdictZip : "missing", { status: id === 501 || id === 502 ? 200 : 404 })
  }
  return { dir, runId, attempt, verdict, verdictText, rawZip, responses, jobs, run, artifacts, get, fetchImpl,
    input: { get, fetchImpl, token: "fixture-only", baseSha: sha, baseTree: tree, runId, attempt,
      linuxVerdict: join(dir, "verdict.json"), linuxArtifact: join(dir, "raw.zip") } }
}

test("authenticated baseline raw pass binds main run, jobs, tree and both GitHub ZIPs", async () => {
  const f = await fixture()
  try {
    const result = await verifyBaselineGithub(f.input)
    assert.equal(result.decision, "raw-pass")
    assert.deepEqual([result.runId, result.attempt, result.sha, result.tree], [107, 2, sha, tree])
    assert.equal(result.rawArtifact.digest, f.artifacts[0].digest)
  } finally { await rm(f.dir, { recursive: true, force: true }) }
})

test("reviewed raw failure uses the evaluated verdict and review job, not a raw-pass label", async () => {
  const f = await fixture("evaluated-failures")
  try { assert.equal((await verifyBaselineGithub(f.input)).decision, "evaluated-failures") }
  finally { await rm(f.dir, { recursive: true, force: true }) }
})

test("wrong attempt, tree, missing static job and skipped full job fail closed", async (t) => {
  const f = await fixture()
  try {
    for (const [name, change] of [
      ["attempt", () => { f.run.run_attempt = 1 }],
      ["tree", () => { f.responses[`/git/commits/${sha}`].tree.sha = "c".repeat(40) }],
      ["static", () => { f.jobs.find((job) => job.name === "static").conclusion = "skipped" }],
      ["preview-full", () => { f.jobs.find((job) => job.name === "preview-full").conclusion = "skipped" }],
    ]) {
      const state = clone(f.responses)
      change()
      await t.test(name, async () => assert.rejects(verifyBaselineGithub(f.input)))
      for (const key of Object.keys(state)) f.responses[key] = state[key]
      f.run = f.responses[`/actions/runs/${f.runId}/attempts/${f.attempt}`]
      f.jobs = f.responses[`/actions/runs/${f.runId}/attempts/${f.attempt}/jobs?per_page=100`].jobs
    }
  } finally { await rm(f.dir, { recursive: true, force: true }) }
})

test("local self-reported ZIP digest cannot substitute for GitHub artifact bytes", async (t) => {
  const f = await fixture()
  try {
    await writeFile(f.input.linuxArtifact, "substituted local bytes")
    await t.test("changed local ZIP", async () => assert.rejects(verifyBaselineGithub(f.input), /local Linux evidence differs/))
    await writeFile(f.input.linuxArtifact, f.rawZip)
    f.artifacts[0].digest = `sha256:${"f".repeat(64)}`
    await t.test("API digest mismatch", async () => assert.rejects(verifyBaselineGithub(f.input), /ZIP SHA-256 differs/))
  } finally { await rm(f.dir, { recursive: true, force: true }) }
})

test("Mac review requires a trusted adapter that binds the complete inventory to SHA and tree", async (t) => {
  const f = await fixture()
  try {
    for (const name of ["verdict.json", "summary.jsonl", "runs.jsonl", "env.json", "events.log"]) await writeFile(join(f.dir, name), `${name}\n`)
    await t.test("no adapter", async () => assert.rejects(bindReviewedMac({ dir: f.dir, baseSha: sha, baseTree: tree }), /trusted Mac review adapter/))
    await t.test("wrong inventory", async () => assert.rejects(bindReviewedMac({ dir: f.dir, baseSha: sha, baseTree: tree,
      authenticateMac: async ({ sha, tree }) => ({ decision: "reviewed-pass", sha, tree, inventorySha256: "f".repeat(64), reviewId: "review", sharedLockPath: "/repo/.git/flow-design-verify.lock" }) }), /not bound/))
    await t.test("missing trusted common Git lock path", async () => assert.rejects(bindReviewedMac({ dir: f.dir, baseSha: sha, baseTree: tree,
      authenticateMac: async ({ sha, tree, inventorySha256 }) => ({ decision: "reviewed-pass", sha, tree, inventorySha256, reviewId: "review" }) }), /common Git lock path/))
    const result = await bindReviewedMac({ dir: f.dir, baseSha: sha, baseTree: tree,
      authenticateMac: async ({ sha, tree, inventorySha256 }) => ({ decision: "reviewed-pass", sha, tree, inventorySha256, reviewId: "trusted-review-1", sharedLockPath: "/repo/.git/flow-design-verify.lock" }) })
    assert.equal(result.reviewId, "trusted-review-1")
    assert.equal(result.sharedLockPath, "/repo/.git/flow-design-verify.lock")
    assert.ok(result.files >= 5)
  } finally { await rm(f.dir, { recursive: true, force: true }) }
})

test("baseline site snapshot needs an independent reviewed byte hash", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flow-date-snapshot-"))
  try {
    const path = join(dir, "snapshot.json")
    await writeFile(path, "{}")
    await assert.rejects(bindReviewedSnapshot({ path, baseSha: sha, baseTree: tree }), /trusted baseline snapshot adapter/)
    const result = await bindReviewedSnapshot({ path, baseSha: sha, baseTree: tree,
      authenticateSnapshot: async ({ sha, tree, snapshotSha256 }) => ({ decision: "reviewed-baseline", sha, tree, snapshotSha256, reviewId: "reviewed-site" }) })
    assert.equal(result.reviewId, "reviewed-site")
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("GitHub transport is pinned to the repository and rejects an API error", async () => {
  const seen = []
  const get = githubGet("fixture-token", async (url, options) => { seen.push([url, options.headers.Authorization]); return new Response("{}", { status: 404 }) })
  await assert.rejects(get("/actions/workflows/quality.yml"), /HTTP 404/)
  assert.deepEqual(seen, [["https://api.github.com/repos/ISSEI51/flow-design/actions/workflows/quality.yml", "Bearer fixture-token"]])
  await assert.rejects(get("/../another-repository"), /invalid GitHub API path/)
})

test("the integration fixture accepts a direct date-only child but never authorizes publication", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "flow-date-bridge-"))
  const repo = join(dir, "repo")
  const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim()
  let f
  try {
    await mkdir(join(repo, "registry/releases/v0.1.0"), { recursive: true })
    git("init", "-q")
    for (const name of await readdir(join(root, "registry/releases/v0.1.0"))) {
      await copyFile(join(root, "registry/releases/v0.1.0", name), join(repo, "registry/releases/v0.1.0", name))
    }
    const manifest = await readFile(join(root, "registry/releases/manifest.json"), "utf8")
    await writeFile(join(repo, "registry/releases/manifest.json"), manifest)
    git("add", ".")
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "base")
    const baseSha = git("rev-parse", "HEAD")
    const baseTree = git("rev-parse", "HEAD^{tree}")
    const oldDate = JSON.parse(manifest).versions["v0.1.0"].release.date
    await writeFile(join(repo, "registry/releases/manifest.json"), manifest.replace(`"date": "${oldDate}"`, '"date": "2099-01-01"'))
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qam", "date")
    const finalSha = git("rev-parse", "HEAD")
    f = await fixture("raw-pass", baseSha, baseTree)
    const mac = join(dir, "mac")
    await mkdir(mac)
    for (const name of ["verdict.json", "summary.jsonl", "runs.jsonl", "env.json", "events.log"]) await writeFile(join(mac, name), name)
    const evidencePath = join(dir, "evidence.json")
    const snapshotPath = join(dir, "baseline-snapshot.json")
    await writeFile(snapshotPath, "{}")
    await writeFile(evidencePath, JSON.stringify({ baseSha, baseTree, baseSiteSnapshot: snapshotPath, mac: { dir: mac }, linux: {
      verdict: f.input.linuxVerdict, artifact: f.input.linuxArtifact, artifactSha256: digest(f.rawZip),
    } }))
    let built = 0
    let projected = 0
    const input = { repo, baseSha, finalSha, baseSite: join(dir, "base-site"), baseNotes: join(dir, "base-notes"),
      evidencePath, stage: join(dir, "new-stage"), github: f.input,
      authenticateMac: async ({ sha, tree, inventorySha256 }) => ({ decision: "reviewed-pass", sha, tree, inventorySha256, reviewId: "trusted-fixture", sharedLockPath: "/repo/.git/flow-design-verify.lock" }),
      authenticateSnapshot: async ({ sha, tree, snapshotSha256 }) => ({ decision: "reviewed-baseline", sha, tree, snapshotSha256, reviewId: "trusted-site-fixture" }),
      buildFinal: async () => { built++; return { sha: finalSha, site: join(dir, "final-site"), notes: join(dir, "final-notes"), checkout: join(dir, "checkout") } },
      project: async (options) => { assert.equal(options.expectedSharedLock, "/repo/.git/flow-design-verify.lock"); projected++; return { dateOnlyProjectionVerified: true, publicationDecisionEligible: false,
        evidenceAuthentication: "unverified-local-input", baseTree, finalTree: git("rev-parse", "HEAD^{tree}"), finalSha } },
    }
    const result = await verifyDateOnlyIntegration(input)
    assert.equal(result.scopedEvidenceReady, true)
    assert.equal(result.publicationDecisionEligible, false)
    assert.deepEqual([built, projected], [1, 1])
    await t.test("missing base Quality job prevents build and projection", async () => {
      f.jobs.find((job) => job.name === "static").conclusion = "skipped"
      await assert.rejects(verifyDateOnlyIntegration(input), /required Quality jobs/)
      assert.deepEqual([built, projected], [1, 1])
      f.jobs.find((job) => job.name === "static").conclusion = "success"
    })
    await t.test("merge commit with the same date tree is not a direct child", async () => {
      const merged = git("commit-tree", git("rev-parse", "HEAD^{tree}"), "-p", baseSha, "-p", finalSha, "-m", "merge")
      await assert.rejects(verifyDateOnlyIntegration({ ...input, finalSha: merged }), /direct date-only child/)
      assert.deepEqual([built, projected], [1, 1])
    })
    await t.test("a later squash-like child with the wrong verified parent is rejected", async () => {
      const later = git("commit-tree", git("rev-parse", "HEAD^{tree}"), "-p", finalSha, "-m", "later")
      await assert.rejects(verifyDateOnlyIntegration({ ...input, finalSha: later }), /direct date-only child/)
    })
    await t.test("a local artifact changed after GitHub verification is rejected", async () => {
      const original = await readFile(f.input.linuxArtifact)
      try {
        await assert.rejects(verifyDateOnlyIntegration({ ...input, project: async (options) => {
          await writeFile(f.input.linuxArtifact, "modified after authenticated download")
          return input.project(options)
        } }), /reviewed baseline evidence changed during projection/)
      } finally { await writeFile(f.input.linuxArtifact, original) }
    })
  } finally {
    if (f) await rm(f.dir, { recursive: true, force: true })
    await rm(dir, { recursive: true, force: true })
  }
})

test("fresh final build refuses an existing output directory before clone or npm", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flow-date-existing-build-"))
  try { await assert.rejects(buildFinalFromCleanCheckout({ repo: dir, finalSha: sha, stage: dir }), /new temporary path/) }
  finally { await rm(dir, { recursive: true, force: true }) }
})
