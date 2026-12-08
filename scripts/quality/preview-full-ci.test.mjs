// preview-full-ci.mjs の判定の検品。合格の 1 例と、欠落、取消、skip、前の attempt の混入、作業ツリーの変更、
// 判定の異常などの不合格の例を、artifact と同じ配置の fixture で確かめる。
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { artifactHeadForCheckout, browserVersionsFromMetadata, checkoutOf, dirtyCount, FINGERPRINT_FILES, judge, judgeWithReview, readSteps, recordProblems } from "./preview-full-ci.mjs"
import { failureInventory } from "./preview-failure-review.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const STEPS = ["typecheck", "preview:build", "test:tokens", "test:ssr", "test:patterns", "test:pages", "test:components"]
const SHA = "a".repeat(40)
const FILES = Object.fromEntries(FINGERPRINT_FILES.map((file, k) => [file, String(k % 10).repeat(64)]))
const CHECKOUT = { head: SHA, dirty: 0, files: FILES, nodeVersion: "26.14.0", packages: { vite: "8.3.8", "@playwright/test": "1.65.1" }, browserVersions: { chromium: "159.0.8154.6", webkit: "27.2" }, steps: STEPS }
CHECKOUT.tree = "b".repeat(40)
const NEEDS = { plan: { result: "success", outputs: { full: "true" } }, static: { result: "success", outputs: {} }, "preview-full-run1": { result: "success", outputs: {} } }
const ENV = { GITHUB_RUN_ID: "4747", GITHUB_RUN_ATTEMPT: "1", GITHUB_SHA: SHA, GITHUB_WORKFLOW_REF: "o/r/.github/workflows/quality.yml@refs/pull/37/merge", GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/37/merge", GITHUB_REPOSITORY: "o/r", NEEDS_JSON: JSON.stringify(NEEDS) }

const playwright = (step) => step.startsWith("test:") && step !== "test:tokens"

// 正例の detail は、実際の scripts/verify/summarize-log.mjs の出力を使う（手で書いた形と、実際に生成される形を取り違えない）
function summarize(text) {
  const dir = mkdtempSync(join(tmpdir(), "preview-full-summarize-"))
  try {
    writeFileSync(join(dir, "step.log"), text)
    const r = spawnSync(process.execPath, [join(here, "../verify/summarize-log.mjs"), join(dir, "step.log")], { encoding: "utf8" })
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const PAGE_ERRORS = 'PAGE-ERRORS {"unexplained":0,"consoleProduct":0,"environment":0,"resizeObserver":1,"consoleEnvironment":4}'
const DETAIL = {
  // Playwright の段階：集計行、ページの例外の記録 2 行、ポインターの確認の記録 1 行
  playwright: summarize(`Running 103 tests using 3 workers\n${PAGE_ERRORS}\n${PAGE_ERRORS.replace('"resizeObserver":1', '"resizeObserver":0')}\nPOINTER-GUARD {"test":"pages-x.spec.ts","delivered":true}\n\n  3 skipped\n  100 passed (12.3m)\n`),
  // Playwright でない段階：集計行がない（counts は空）
  other: summarize("> tsc -p preview/tsconfig.json\n"),
}
const row = (run, step, k) => ({
  run,
  step,
  exit: 0,
  started: `2026-12-06T0${run}:${String(k).padStart(2, "0")}:00+0000`,
  ended: `2026-12-06T0${run}:${String(k).padStart(2, "0")}:30+0000`,
  seconds: 30,
  head: SHA.slice(0, 7),
  detail: structuredClone(playwright(step) ? DETAIL.playwright : DETAIL.other),
})
const record = (run, phase) => ({
  schema: 1,
  phase,
  runIndex: run,
  time: `2026-12-06T0${run}:${phase === "start" ? "00" : "59"}:00.000Z`,
  github: { runId: "4747", runAttempt: "1", sha: SHA, job: `preview-full-run${run}`, workflowRef: "o/r/.github/workflows/quality.yml@refs/pull/37/merge", eventName: "pull_request", ref: "refs/pull/37/merge", repository: "o/r" },
  runner: { imageOS: "ubuntu24", imageVersion: "20261130.1", os: "Linux", arch: "X64", name: `runner-${run}`, environment: "github-hosted" },
  system: { platform: "linux", arch: "x64", kernel: "6.8.0-1017-azure", cpus: 4, osRelease: { id: "ubuntu", versionId: "24.04", prettyName: "Ubuntu 24.04.3 LTS" } },
  tools: { node: "v26.14.0", npm: "11.21.3" },
  files: { ...FILES },
  git: { head: SHA, dirty: 0 },
  problems: [],
  ...(phase === "end" ? { runExit: 0, runOutcome: "success" } : {}),
})
const runData = (run) => ({
  "ci-start.json": record(run, "start"),
  "ci-end.json": record(run, "end"),
  "out/summary.jsonl": STEPS.map((step, k) => row(run, step, k)),
  "out/runs.jsonl": [{ run, sameHead: true, dirty: 0 }],
  "out/env.json": { os: "Linux 6.8.0-1017-azure", arch: "x64", cpus: 4, node: "v26.14.0", nodeLts: "Lithium", nodePath: "/opt/node/bin/node", npm: "11.21.3", vite: "8.3.8", playwright: "1.65.1", browsers: { chromium: "159.0.8154.6", webkit: "27.2" }, workers: 3, port: 5489 },
  "out/verdict.json": { verdict: "pass", reasons: [] },
  "out/events.log": `2026-12-06 0${run}:00:00 lock acquired x pid=1 waited=0s\n`,
  ...Object.fromEntries(STEPS.map((step) => [`out/run${run}-${step.replace(/:/g, "_")}.log`, "log\n"])),
})

function writeData(base, data) {
  for (const [rel, value] of Object.entries(data)) {
    if (value === undefined) continue
    const file = join(base, rel)
    mkdirSync(dirname(file), { recursive: true })
    const text = typeof value === "string" ? value : rel.endsWith(".jsonl") ? value.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join("\n") + "\n" : JSON.stringify(value)
    writeFileSync(file, text)
  }
}

/** 1 回の fixture を書き、change で記録または判定環境を変える。 */
function scenario(change = () => {}, { checkout = CHECKOUT } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "preview-full-judge-"))
  const state = { run1: runData(1), env: { ...ENV } }
  change(state)
  try {
    if (state.run1) writeData(join(dir, "run1"), state.run1)
    return judge({ dir, env: state.env, checkout })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function assertFails(name, change, expected, options) {
  const result = scenario(change, options)
  assert.equal(result.verdict, "fail", `${name}: expected fail, got pass`)
  for (const text of [expected].flat()) assert.ok(result.reasons.some((r) => r.includes(text)), `${name}: no reason includes "${text}"\n${result.reasons.join("\n")}`)
}

test("STEPS comes from full-common.sh and has the 7 stages in the local order", () => {
  assert.deepEqual(readSteps(join(here, "../..")), STEPS)
})

test("the fixture uses the actual log summarizer schema", () => {
  assert.deepEqual(DETAIL.playwright.counts, { skipped: 3, passed: 100 })
  assert.deepEqual(DETAIL.other.counts, {})
  assert.equal(DETAIL.playwright.pageErrors.unexplained, 0)
})

test("one complete seven-stage run from this workflow and attempt passes", () => {
  const result = scenario()
  assert.equal(result.verdict, "pass", result.reasons.join("\n"))
  assert.equal(result.records.run1.stepLogs, 7)
  assert.equal(result.records.run1.eventsLog, true)
  assert.equal(result.records.run2, undefined)
})

test("a complete main push from the same workflow also passes", () => {
  const result = scenario((s) => {
    s.env.GITHUB_WORKFLOW_REF = "o/r/.github/workflows/quality.yml@refs/heads/main"
    s.env.GITHUB_EVENT_NAME = "push"
    s.env.GITHUB_REF = "refs/heads/main"
    for (const phase of ["ci-start.json", "ci-end.json"]) {
      s.run1[phase].github.workflowRef = s.env.GITHUB_WORKFLOW_REF
      s.run1[phase].github.eventName = s.env.GITHUB_EVENT_NAME
      s.run1[phase].github.ref = s.env.GITHUB_REF
    }
  })
  assert.equal(result.verdict, "pass", result.reasons.join("\n"))
})

test("saved PR #37 API shape binds run head to the tested merge checkout and tree", async () => {
  const head = "88da616d396c6cae3772c5a864ef902b301ace4a"
  const base = "29af1d6485114871545341ac68174ec37609ca3c"
  const mergeSha = "10828e95e9bc079811cbea0aa4718334e146460c"
  const tree = "c32120078cd55c2d55a5b2fa5fea94131c5de02d"
  const repo = "ISSEI51/flow-design"
  const url = `https://api.github.com/repos/${repo}`
  const env = { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: "47803640311", GITHUB_RUN_ATTEMPT: "1",
    GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/37/merge", GITHUB_SHA: mergeSha }
  const checkout = { head: mergeSha, tree, dirty: 0 }
  const run = { id: 47803640311, run_attempt: 1, head_sha: head, event: "pull_request",
    repository: { full_name: repo }, pull_requests: [{ number: 37, head: { sha: head, repo: { url } },
      base: { sha: base, repo: { url } } }] }
  const pull = { number: 37, state: "open", head: { sha: head, repo: { full_name: repo } },
    base: { sha: base, repo: { full_name: repo } }, merge_commit_sha: mergeSha }
  // GET /commits/{sha} nests the tree under commit; GET /git/commits/{sha} does not.
  const merge = { sha: mergeSha, commit: { tree: { sha: tree } }, parents: [{ sha: base }, { sha: head }] }
  const get = async (path) => {
    if (path === "/actions/runs/47803640311/attempts/1") return run
    if (path === "/pulls/37") return pull
    if (path === `/commits/${mergeSha}`) return merge
    throw new Error(`unexpected API path ${path}`)
  }
  assert.equal(await artifactHeadForCheckout({ env, checkout, get }), head)
  const cases = [
    [{ ...env, GITHUB_REF: "refs/pull/38/merge" }, checkout, run, pull, merge],
    [env, checkout, { ...run, id: 47803640312 }, pull, merge],
    [{ ...env, GITHUB_RUN_ATTEMPT: "2" }, checkout, run, pull, merge],
    [env, { ...checkout, head: head }, run, pull, merge],
    [env, { ...checkout, tree: "f".repeat(40) }, run, pull, merge],
    [env, checkout, { ...run, head_sha: "f".repeat(40) }, pull, merge],
    [env, checkout, run, { ...pull, head: { ...pull.head, sha: "f".repeat(40) } }, merge],
    [env, checkout, run, pull, { ...merge, parents: [{ sha: head }, { sha: base }] }],
    [env, checkout, run, pull, { sha: mergeSha, tree: { sha: tree }, parents: merge.parents }],
    [env, checkout, run, pull, { ...merge, commit: { tree: { sha: "f".repeat(40) } } }],
  ]
  for (const [badEnv, badCheckout, badRun, badPull, badMerge] of cases) {
    const badGet = async (path) => path.startsWith("/actions/runs/") ? badRun : path.startsWith("/pulls/") ? badPull : badMerge
    await assert.rejects(artifactHeadForCheckout({ env: badEnv, checkout: badCheckout, get: badGet }))
  }
  const push = { ...env, GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main", GITHUB_SHA: head }
  const pushCheckout = { ...checkout, head }
  const pushRun = { ...run, event: "push", pull_requests: [] }
  assert.equal(await artifactHeadForCheckout({ env: push, checkout: pushCheckout, get: async () => pushRun }), head)
  await assert.rejects(artifactHeadForCheckout({ env: push, checkout: pushCheckout,
    get: async () => ({ ...pushRun, head_sha: mergeSha }) }))
})

async function reviewedScenario(change = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), "preview-full-reviewed-"))
  const state = { run1: runData(1), env: { ...ENV } }
  state.run1["out/summary.jsonl"][4].exit = 1
  state.run1["out/summary.jsonl"][4].detail.counts.failed = 1
  state.run1["ci-end.json"].runExit = 1
  state.run1["ci-end.json"].runOutcome = "failure"
  state.run1["out/verdict.json"] = { verdict: "fail", reasons: ["run 1 test:patterns: exit 1", "run 1 test:patterns: failed 1"] }
  state.run1["out/run1-test_patterns.log"] = "  1) [desktop] › preview/tests/example.spec.ts:4:3 › example failure\n\n  1 failed\n  99 passed\n"
  state.env.NEEDS_JSON = JSON.stringify({ ...NEEDS, "preview-full-run1": { result: "failure" }, "preview-full-review": { result: "success" } })
  const environment = { id: 5, name: "linux-full-failure-review", can_admins_bypass: false, protection_rules: [{ type: "required_reviewers", prevent_self_review: true, reviewers: [{ type: "User", reviewer: { id: 2, login: "reviewer" } }] }] }
  const reviewerAccess = { permission: "read", user: { id: 2, login: "reviewer" } }
  const run = { id: 4747, run_attempt: 1, head_sha: SHA, repository: { full_name: "ISSEI51/flow-design" }, event: "pull_request", actor: { id: 1 }, triggering_actor: { id: 1 } }
  const artifact = { id: 707, digest: `sha256:${"c".repeat(64)}`, zipSha256: "c".repeat(64), runId: 4747, attempt: 1, sha: SHA, metadataSha: SHA }
  const jobs = { total_count: 2, jobs: [
    { id: 900, run_id: 4747, head_sha: SHA, name: "preview-full-run1", status: "completed", conclusion: "failure" },
    { id: 901, run_id: 4747, head_sha: SHA, name: "preview-full-review", status: "completed", conclusion: "success" },
  ] }
  const pull = { state: "open", base: { repo: { full_name: "ISSEI51/flow-design" } }, head: { sha: SHA, repo: { full_name: "ISSEI51/flow-design" } }, merge_commit_sha: SHA, user: { id: 1 } }
  state.env.GITHUB_REPOSITORY = "ISSEI51/flow-design"
  for (const phase of ["ci-start.json", "ci-end.json"]) state.run1[phase].github.repository = state.env.GITHUB_REPOSITORY
  writeData(join(dir, "run1"), state.run1)
  const failures = failureInventory(state.run1["out/summary.jsonl"], join(dir, "run1"))
  const evidence = { schema: 1, repository: state.env.GITHUB_REPOSITORY, workflow: state.env.GITHUB_WORKFLOW_REF,
    runId: 4747, attempt: 1, sha: SHA, tree: CHECKOUT.tree,
    rawArtifactId: artifact.id, rawArtifactDigest: artifact.digest, rawJobId: 900, reviewJobId: 901,
    failures: [{ id: failures[0].id, classification: "ci-environment", cause: "Measured runner process failure with an independent trace", impact: "The product behaved correctly in a focused rerun on the same commit", evidence: "https://github.com/ISSEI51/flow-design/actions/runs/4747", productProof: null, knownIssue: null }] }
  const approvals = [{ state: "approved", environments: [{ id: 5, name: environment.name }], user: { id: 2, login: "reviewer" }, comment: JSON.stringify(evidence) }]
  change({ state, environment, run, pull, jobs, artifact, evidence, approvals, reviewerAccess, failures, dir })
  // Rewrite the fixture after mutations, including changes to raw records.
  rmSync(join(dir, "run1"), { recursive: true, force: true })
  writeData(join(dir, "run1"), state.run1)
  const get = async (path) => {
    if (path === "/environments/linux-full-failure-review") return environment
    if (path === "/actions/runs/4747/approvals") return approvals
    if (path === "/actions/runs/4747/attempts/1") return run
    if (path === "/actions/runs/4747/attempts/1/jobs?per_page=100") return jobs
    if (path === "/pulls/37") return pull
    if (path === "/collaborators/reviewer/permission") return reviewerAccess
    throw new Error(`unexpected API path ${path}`)
  }
  try { return await judgeWithReview({ dir, env: state.env, checkout: CHECKOUT, get, artifact }) }
  finally { rmSync(dir, { recursive: true, force: true }) }
}

test("a complete raw failure requires a protected GitHub review of its exact test ID", async () => {
  const result = await reviewedScenario()
  assert.equal(result.verdict, "pass", result.reasons.join("\n"))
  assert.equal(result.decision, "evaluated-failures")
  assert.equal(result.rawVerdict, "fail")
  assert.equal(result.failedTests.length, 1)
})

test("a PR merge checkout retains the raw failure when its Environment has no protection", async () => {
  const head = "88da616d396c6cae3772c5a864ef902b301ace4a"
  const result = await reviewedScenario((s) => {
    s.run.head_sha = head
    s.jobs.jobs.forEach((job) => { job.head_sha = head })
    s.artifact.metadataSha = head
    s.pull.head.sha = head
    s.environment.protection_rules = []
    s.environment.can_admins_bypass = true
    s.approvals.length = 0
  })
  assert.equal(result.verdict, "fail")
  assert.equal(result.decision, "review-rejected")
  assert.equal(result.rawVerdict, "fail")
  assert.equal(result.failedTests.length, 1)
  assert.ok(result.reasons.some((reason) => reason.includes("protected review Environment is not configured")))
  assert.ok(result.rawReasons.includes("run 1 test:patterns: failed 1"))
})

test("raw-pass does not request Environment or reviewer permission", async () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-full-raw-pass-"))
  try {
    writeData(join(dir, "run1"), runData(1))
    const artifact = { id: 707, digest: `sha256:${"c".repeat(64)}`, zipSha256: "c".repeat(64), runId: 4747, attempt: 1, sha: SHA, metadataSha: SHA }
    const result = await judgeWithReview({ dir, env: { ...ENV }, checkout: CHECKOUT, artifact,
      get: async () => { throw new Error("raw-pass must not query the review API") } })
    assert.equal(result.verdict, "pass", result.reasons.join("; "))
    assert.equal(result.decision, "raw-pass")
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("a complete PR raw pass keeps the merge checkout SHA distinct from artifact metadata HEAD", async () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-full-pr-raw-pass-"))
  try {
    writeData(join(dir, "run1"), runData(1))
    const artifact = { id: 707, digest: `sha256:${"c".repeat(64)}`, zipSha256: "c".repeat(64),
      runId: 4747, attempt: 1, sha: SHA, metadataSha: "88da616d396c6cae3772c5a864ef902b301ace4a" }
    const result = await judgeWithReview({ dir, env: { ...ENV }, checkout: CHECKOUT, artifact,
      get: async () => { throw new Error("raw-pass must not query the review API") } })
    assert.equal(result.verdict, "pass", result.reasons.join("; "))
    assert.equal(result.decision, "raw-pass")
    assert.equal(result.sha, SHA)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("an explicitly required User with read permission can approve the same attempt", async () => {
  for (const permission of ["read", "write", "admin"]) {
    const result = await reviewedScenario((s) => { s.reviewerAccess.permission = permission })
    assert.equal(result.decision, "evaluated-failures", `${permission}: ${result.reasons.join("; ")}`)
  }
})

test("unregistered, Team-only, missing-permission, and unrelated reviewer identities fail closed", async () => {
  const cases = [
    [(s) => { s.environment.protection_rules[0].reviewers = [] }, "not configured"],
    [(s) => { s.environment.protection_rules[0].reviewers[0].reviewer.id = 3 }, "not an explicitly required User"],
    [(s) => { s.environment.protection_rules[0].reviewers[0].reviewer.login = "other" }, "not an explicitly required User"],
    [(s) => { s.environment.protection_rules[0].reviewers[0].type = "Team" }, "not an explicitly required User"],
    [(s) => { s.reviewerAccess.permission = "none" }, "repository permission is invalid"],
    [(s) => { delete s.reviewerAccess.permission }, "repository permission is invalid"],
    [(s) => { delete s.reviewerAccess.user }, "repository permission is invalid"],
    [(s) => { s.reviewerAccess.user.id = 3 }, "repository permission is invalid"],
    [(s) => { s.reviewerAccess.user.login = "other" }, "repository permission is invalid"],
    [(s) => { s.environment.can_admins_bypass = true }, "not configured"],
    [(s) => { s.run.actor.id = 2 }, "reviewer identity"],
    [(s) => { s.run.triggering_actor.id = 2 }, "reviewer identity"],
    [(s) => { s.pull.user.id = 2 }, "reviewer identity"],
    [(s) => { s.evidence.rawArtifactId = 708 }, "exactly one approved review"],
  ]
  for (const [mutate, expected] of cases) {
    const result = await reviewedScenario((s) => { mutate(s); if (s.approvals[0]) s.approvals[0].comment = JSON.stringify(s.evidence) })
    assert.equal(result.verdict, "fail", expected)
    assert.ok(result.reasons.some((reason) => reason.includes(expected)), `${expected}: ${result.reasons.join("; ")}`)
  }
})

test("test-specific proof and a tracked minor product issue are separate supported classifications", async () => {
  for (const classification of ["test-definition", "minor-product"]) {
    const result = await reviewedScenario((s) => {
      const item = s.evidence.failures[0]
      item.classification = classification
      if (classification === "test-definition") item.productProof = "https://github.com/ISSEI51/flow-design/pull/39"
      else item.knownIssue = "https://github.com/ISSEI51/flow-design/issues/12"
      s.approvals[0].comment = JSON.stringify(s.evidence)
    })
    assert.equal(result.verdict, "pass", `${classification}: ${result.reasons.join("; ")}`)
  }
})

test("an earlier attempt's approved artifact cannot replace the current attempt's review", async () => {
  const result = await reviewedScenario((s) => {
    const earlier = { ...s.evidence, attempt: 0, rawArtifactId: 706, rawArtifactDigest: `sha256:${"b".repeat(64)}` }
    s.approvals.unshift({ ...s.approvals[0], comment: JSON.stringify(earlier) })
  })
  assert.equal(result.verdict, "pass", result.reasons.join("; "))
  assert.equal(result.decision, "evaluated-failures")
})

test("reviewed failures reject wrong attempt, checkout, missing or duplicate IDs, and unknown causes", async () => {
  const cases = [
    [(s) => { s.evidence.attempt = 2 }, "different checkout or attempt"],
    [(s) => { s.evidence.rawArtifactId = 708 }, "exactly one approved review"],
    [(s) => { s.evidence.rawArtifactDigest = `sha256:${"d".repeat(64)}` }, "exactly one approved review"],
    [(s) => { s.evidence.rawJobId = 902 }, "different artifact or job"],
    [(s) => { s.evidence.reviewJobId = 902 }, "different artifact or job"],
    [(s) => { s.jobs.jobs[1].head_sha = "d".repeat(40) }, "current-attempt raw or review job identity"],
    [(s) => { s.jobs.jobs[1].id = s.jobs.jobs[0].id }, "current-attempt raw or review job identity"],
    [(s) => { s.artifact.zipSha256 = "d".repeat(64) }, "raw artifact identity or ZIP digest"],
    [(s) => { s.evidence.tree = "c".repeat(40) }, "different checkout or attempt"],
    [(s) => { s.evidence.failures = [] }, "failure count differs"],
    [(s) => { s.evidence.failures.push({ ...s.evidence.failures[0] }) }, "failure count differs"],
    [(s) => { s.evidence.failures[0].classification = "unknown" }, "unreviewable classification"],
    [(s) => { s.evidence.failures[0].classification = "test-definition" }, "independent product proof is missing"],
    [(s) => { s.evidence.failures[0].id = "f".repeat(64) }, "unknown or repeated failure ID"],
    [(s) => { s.approvals.push({ ...s.approvals[0] }) }, "exactly one approved review"],
    [(s) => { s.approvals.length = 0 }, "exactly one approved review"],
    [(s) => { s.run.run_attempt = 2 }, "run attempt differs"],
    [(s) => { s.pull.merge_commit_sha = "c".repeat(40) }, "pull request does not identify"],
    [(s) => { s.pull.user.id = 2 }, "reviewer identity"],
    [(s) => { s.environment.protection_rules = [] }, "not configured"],
    [(s) => { s.environment.can_admins_bypass = true }, "not configured"],
    [(s) => { s.run.triggering_actor.id = 2 }, "reviewer identity"],
    [(s) => { s.state.env.NEEDS_JSON = JSON.stringify({ ...NEEDS, "preview-full-run1": { result: "failure" }, "preview-full-review": { result: "skipped" } }) }, "review job did not complete"],
    [(s) => { s.state.run1["out/summary.jsonl"][4].detail.counts.flaky = 1 }, "does not match the raw failed run"],
    [(s) => { s.state.run1["out/summary.jsonl"].pop() }, "summary.jsonl has 6 rows"],
  ]
  for (const [mutate, expected] of cases) {
    const result = await reviewedScenario((s) => { mutate(s); if (s.approvals[0]) s.approvals[0].comment = JSON.stringify(s.evidence) })
    assert.equal(result.verdict, "fail", expected)
    assert.ok(result.reasons.some((reason) => reason.includes(expected)), `${expected}: ${result.reasons.join("; ")}`)
  }
})

test("installed Playwright metadata yields the locked headless Chromium and Ubuntu WebKit versions", () => {
  assert.deepEqual(checkoutOf(join(here, "../..")).browserVersions, CHECKOUT.browserVersions)
  const version = "1.65.1"
  const lock = { packages: Object.fromEntries(["@playwright/test", "playwright", "playwright-core"].map((name) => [`node_modules/${name}`, { version }])) }
  const packages = Object.fromEntries(["@playwright/test", "playwright", "playwright-core"].map((name) => [name, { version }]))
  const metadata = { browsers: [
    { name: "chromium", revision: "1255", installByDefault: true, browserVersion: "159.0.8154.6" },
    { name: "chromium-headless-shell", revision: "1255", installByDefault: true, browserVersion: "159.0.8154.6" },
    { name: "webkit", revision: "2388", installByDefault: true, browserVersion: "27.2", revisionOverrides: { "mac14-arm64": "2251" } },
  ] }
  assert.deepEqual(browserVersionsFromMetadata(lock, packages, metadata), CHECKOUT.browserVersions)
  const fails = (change, message) => {
    const state = { lock: structuredClone(lock), packages: structuredClone(packages), metadata: structuredClone(metadata) }
    change(state)
    assert.throws(() => browserVersionsFromMetadata(state.lock, state.packages, state.metadata), new RegExp(message))
  }
  fails((s) => { s.metadata = undefined }, "browsers.json is invalid")
  fails((s) => { s.metadata.browsers = [] }, "no valid chromium-headless-shell")
  fails((s) => { s.metadata.browsers[1].browserVersion = "invalid" }, "no valid chromium-headless-shell")
  fails((s) => { s.metadata.browsers[1].browserVersion = 159.0 }, "no valid chromium-headless-shell")
  fails((s) => { s.metadata.browsers[2].browserVersion = null }, "no valid webkit")
  fails((s) => { s.metadata.browsers[2].revisionOverrides = { "ubuntu24.04-x64": "2390" } }, "unverified Ubuntu 24.04")
  fails((s) => { s.lock.packages["node_modules/playwright-core"].version = "1.64.0" }, "lockfile Playwright package versions")
  fails((s) => { s.packages["playwright-core"].version = "1.64.0" }, "installed version differs")
})

test("a complete later attempt passes, but an artifact from the earlier attempt fails", () => {
  const change = (s) => {
    s.env.GITHUB_RUN_ATTEMPT = "2"
    for (const phase of ["ci-start.json", "ci-end.json"]) s.run1[phase].github.runAttempt = "2"
  }
  assert.equal(scenario(change).verdict, "pass")
  assertFails("old artifact", (s) => { s.env.GITHUB_RUN_ATTEMPT = "2" }, "run 1: ci-start.json attempt 1 (expected 2)")
})

test("missing, failed, cancelled, and skipped prerequisites fail closed", () => {
  for (const job of ["plan", "static", "preview-full-run1"]) {
    for (const result of ["failure", "cancelled", "skipped"]) {
      assertFails(`${job} ${result}`, (s) => {
        const needs = JSON.parse(s.env.NEEDS_JSON)
        needs[job].result = result
        s.env.NEEDS_JSON = JSON.stringify(needs)
      }, `needs ${job}: ${result}`)
    }
    assertFails(`${job} missing`, (s) => {
      const needs = JSON.parse(s.env.NEEDS_JSON)
      delete needs[job]
      s.env.NEEDS_JSON = JSON.stringify(needs)
    }, `needs ${job}: missing`)
  }
  for (const bad of ["null", "false", "[]", "{"]) assertFails(`needs ${bad}`, (s) => { s.env.NEEDS_JSON = bad }, "needs plan: missing")
})

test("missing artifact, records, event log, and every stage log fail", () => {
  assertFails("artifact", (s) => { delete s.run1 }, "artifact preview-full-4747-1-run1 is missing")
  for (const file of ["ci-start.json", "ci-end.json", "out/summary.jsonl", "out/runs.jsonl", "out/env.json", "out/verdict.json"]) {
    assertFails(file, (s) => { delete s.run1[file] }, `${file} is missing`)
  }
  assertFails("events", (s) => { delete s.run1["out/events.log"] }, "out/events.log is missing or empty")
  for (const step of STEPS) {
    const file = `out/run1-${step.replace(/:/g, "_")}.log`
    assertFails(file, (s) => { s.run1[file] = "" }, `${file} is missing or empty`)
  }
})

test("non-object and malformed records fail", () => {
  for (const [file, bad] of [["ci-start.json", "null"], ["ci-end.json", "false"], ["out/env.json", "[]"], ["out/verdict.json", '"pass"']]) {
    assertFails(file, (s) => { s.run1[file] = bad }, `${file} is not a JSON object`)
  }
  assertFails("malformed row", (s) => { s.run1["out/summary.jsonl"][0] = "{bad" }, "out/summary.jsonl line 1 is not a JSON object")
  assertFails("empty row file", (s) => { s.run1["out/runs.jsonl"] = "" }, "out/runs.jsonl is empty")
})

test("seven stages, row order, run identity, and detail schema are required", () => {
  assertFails("missing row", (s) => { s.run1["out/summary.jsonl"].pop() }, ["summary.jsonl has 6 rows (expected 7)", "steps: 6 (expected 7)"])
  assertFails("extra row", (s) => { s.run1["out/summary.jsonl"].push(row(1, "test:components", 7)) }, "summary.jsonl has 8 rows (expected 7)")
  assertFails("wrong stage", (s) => { s.run1["out/summary.jsonl"][6].step = "test:pages" }, "row 7 step test:pages (expected test:components)")
  assertFails("wrong run", (s) => { s.run1["out/summary.jsonl"][1].run = 2 }, "row 2 run 2 (expected 1)")
  assertFails("missing detail", (s) => { delete s.run1["out/summary.jsonl"][0].detail }, "row 1 has no detail")
  assertFails("missing timing", (s) => { delete s.run1["out/summary.jsonl"][0].started }, "row 1 timing evidence is missing or invalid")
  assertFails("missing anomaly count", (s) => { delete s.run1["out/summary.jsonl"][5].detail.anomalies.sigabrt }, "detail.anomalies.sigabrt is missing")
  assertFails("null page error count", (s) => { s.run1["out/summary.jsonl"][5].detail.pageErrors.unexplained = null }, "detail.pageErrors.unexplained is null")
  assertFails("wrong runs row", (s) => { s.run1["out/runs.jsonl"][0].run = 2 }, "runs.jsonl run 2 (expected 1)")
})

test("foreign workflow, run, attempt, commit, and checkout fail", () => {
  for (const [field, bad] of [["workflowRef", "o/r/.github/workflows/other.yml@refs/pull/37/merge"], ["runId", "4700"], ["runAttempt", "2"], ["sha", "b".repeat(40)]]) {
    assertFails(field, (s) => { s.run1["ci-start.json"].github[field] = bad }, `ci-start.json ${field === "runId" ? "workflow run" : field === "runAttempt" ? "attempt" : field === "sha" ? "github.sha" : field}`)
  }
  assertFails("wrong job", (s) => { s.run1["ci-start.json"].github.job = "preview-full" }, "job preview-full (expected preview-full-run1)")
  assertFails("row from foreign commit", (s) => { s.run1["out/summary.jsonl"][0].head = "bbbbbbb" }, "head bbbbbbb is not github.sha")
  assertFails("judge checkout", () => {}, "judge: checkout", { checkout: { ...CHECKOUT, head: "b".repeat(40) } })
  assertFails("dirty judge checkout", () => {}, "judge: working tree changed", { checkout: { ...CHECKOUT, dirty: 1 } })
})

test("dirty trees, unexpected exits, failed verdicts, and retries fail", () => {
  assertFails("dirty start", (s) => { s.run1["ci-start.json"].git.dirty = 1 }, "ci-start.json working tree changed")
  assertFails("changed end HEAD", (s) => { s.run1["ci-end.json"].git.head = "b".repeat(40) }, "ci-end.json HEAD")
  assertFails("dirty run", (s) => { s.run1["out/runs.jsonl"][0].dirty = 1 }, "runs.jsonl sameHead true, dirty 1")
  assertFails("stage exit", (s) => { s.run1["out/summary.jsonl"][5].exit = 1 }, "run 1 test:pages: exit 1")
  assertFails("script exit", (s) => { s.run1["ci-end.json"].runExit = 1 }, "full-run-ci.sh exit 1")
  assertFails("cancelled step", (s) => { s.run1["ci-end.json"].runOutcome = "cancelled" }, "verification step outcome cancelled")
  assertFails("failed verdict", (s) => { s.run1["out/verdict.json"].verdict = "fail" }, "verdict.json is")
  assertFails("recorded start problem", (s) => { s.run1["ci-start.json"].problems = ["dirty"] }, "ci-start.json recorded verification problems")
  assertFails("flaky", (s) => { s.run1["out/summary.jsonl"][4].detail.counts.flaky = 1 }, "run 1 test:patterns: flaky 1")
  assertFails("failed count", (s) => { s.run1["out/summary.jsonl"][4].detail.counts.failed = 1 }, "run 1 test:patterns: failed 1")
  assertFails("interrupted", (s) => { s.run1["out/summary.jsonl"][6].detail.counts.interrupted = 1 }, "run 1 test:components: interrupted 1")
  assertFails("did not run", (s) => { s.run1["out/summary.jsonl"][5].detail.counts.didNotRun = 1 }, "run 1 test:pages: didNotRun 1")
  assertFails("no passed tests", (s) => { s.run1["out/summary.jsonl"][5].detail.counts = {} }, "run 1 test:pages: no passed tests")
  assertFails("page error", (s) => { s.run1["out/summary.jsonl"][5].detail.pageErrors.unexplained = 1 }, "unexplained page errors 1")
  assertFails("product console error", (s) => { s.run1["out/summary.jsonl"][5].detail.pageErrors.consoleProduct = 1 }, "product console errors 1")
  assertFails("vite reload", (s) => { s.run1["out/summary.jsonl"][5].detail.vite.pageReload = 1 }, "vite pageReload 1")
  assertFails("environment anomaly", (s) => { s.run1["out/summary.jsonl"][5].detail.anomalies.portInUse = 1 }, "portInUse 1")
})

test("fixed environment and fingerprint must match the judged checkout", () => {
  assertFails("node", (s) => { s.run1["out/env.json"].node = "v24.0.0" }, "env.json node v24.0.0")
  assertFails("npm", (s) => { s.run1["ci-end.json"].tools.npm = "0.0.0" }, "ci-end.json npm 0.0.0")
  assertFails("vite", (s) => { s.run1["out/env.json"].vite = "8.9.9" }, "env.json vite 8.9.9")
  assertFails("playwright", (s) => { s.run1["out/env.json"].playwright = "1.0.0" }, "env.json playwright 1.0.0")
  assertFails("browser missing", (s) => { s.run1["out/env.json"].browsers.webkit = "error: missing" }, "browsers.webkit is not recorded")
  assertFails("different valid Chromium version", (s) => { s.run1["out/env.json"].browsers.chromium = "160.0.0.0" }, "browsers.chromium 160.0.0.0 (expected 159.0.8154.6)")
  assertFails("different valid WebKit version", (s) => { s.run1["out/env.json"].browsers.webkit = "99.0" }, "browsers.webkit 99.0 (expected 27.2)")
  assertFails("expected metadata missing", () => {}, "expected a verified Playwright browserVersion", { checkout: { ...CHECKOUT, browserVersions: null } })
  assertFails("workers", (s) => { s.run1["out/env.json"].workers = 2 }, "env.json workers 2")
  assertFails("port", (s) => { s.run1["out/env.json"].port = 5490 }, "env.json port 5490")
  assertFails("runner", (s) => { s.run1["ci-start.json"].system.platform = "darwin" }, "did not run on ubuntu-24.04 x64")
  assertFails("runner version", (s) => { s.run1["ci-end.json"].system.osRelease.versionId = "22.04" }, "did not run on ubuntu-24.04 x64")
  assertFails("environment arch", (s) => { s.run1["out/env.json"].arch = "arm64" }, "env.json arch arm64")
  assertFails("lockfile", (s) => { s.run1["ci-start.json"].files["package-lock.json"] = "f".repeat(64) }, "package-lock.json differs from the judged checkout")
  assertFails("config", (s) => { s.run1["ci-end.json"].files["preview/playwright.config.ts"] = "f".repeat(64) }, "preview/playwright.config.ts differs from the judged checkout")
})

test("job records reject a wrong job, commit, or changed tree", () => {
  const base = { github: { runId: "1", runAttempt: "1", sha: SHA, job: "preview-full-run1" }, git: { head: SHA, dirty: 0 } }
  assert.deepEqual(recordProblems(base, 1), [])
  assert.ok(recordProblems(base, 2).some((p) => p.includes("run index must be 1")))
  assert.ok(recordProblems({ ...base, git: { head: SHA, dirty: 3 } }, 1).some((p) => p.includes("working tree changed")))
  assert.equal(dirtyCount("?? node_modules\n M package.json\n?? x\n"), 2)
})

test("the judge command rejects an unverified artifact without a GitHub token, also through a symlink", () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-full-judge-cli-"))
  try {
    symlinkSync(here, join(dir, "quality-link"))
    for (const script of [join(here, "preview-full-ci.mjs"), join(dir, "quality-link", "preview-full-ci.mjs")]) {
      const target = mkdtempSync(join(dir, "judge-"))
      const result = spawnSync(process.execPath, [script, "judge", target], { env: { PATH: process.env.PATH, ...ENV }, encoding: "utf8" })
      assert.equal(result.status, 1, script)
      const verdict = JSON.parse(readFileSync(join(target, "verdict.json"), "utf8"))
      assert.equal(verdict.verdict, "fail")
      assert.ok(verdict.reasons.some((r) => r.includes("GITHUB_TOKEN is required")))
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
