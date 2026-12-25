import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { REQUEST_TIMEOUT_MS } from "./github-artifact.mjs"
import { LANES } from "./parallel-selection.mjs"
import {
  apiTreeEntries, buildDigest, candidateOf, classifyDifferences, compareBuilds, decideCommand, findSource as findSourceAt, getJson, isReleaseMetadata,
  judgeCommand as judgeCommandAt, MAX_SEARCH_REQUESTS, MAX_SOURCE_RUNS, MIN_RATE_REMAINING, NOT_COMPARED, parseLsTree, proofMarkdown,
  failureAfterSource, rebuildSourceTree, RERUN_WINDOW_DAYS, REUSE_RECOVERY, reuseNeedsProblems, runIdentityProblem, scanReleaseReferences, SearchBudgetError,
  searchCommand as searchCommandAt, searchRequests, SEARCH_EXPIRY_MARGIN_MS, SEARCH_TIME_LIMIT_MS, sourceVerdictProblems, summaryText,
  treeDifferences, verifySourceRun as verifySourceRunAt,
} from "./full-reuse.mjs"

// The fake runs are dated 2026-12-11 to 2026-12-13, and the search keeps the runs active in the 7 days before it. Every
// search and judgement in this file runs at NOW unless the test gives another time, and the fake verdicts expire relative
// to NOW, so that no result depends on the date the tests run.
const NOW = new Date("2026-12-14T03:00:00Z")
const findSource = (options) => findSourceAt({ now: NOW, ...options })
const verifySourceRun = (options) => verifySourceRunAt({ now: NOW, ...options })
const searchCommand = (options) => searchCommandAt({ ...options, deps: { now: NOW, ...options.deps } })
const judgeCommand = (options) => judgeCommandAt({ ...options, deps: { now: NOW, ...options.deps } })

const REPO = "ISSEI51/flow-design"
const IMAGE = "20261129.29.1"
const hex = (c) => c.repeat(40)
const entry = (sha, mode = "100644") => ({ mode, type: "blob", sha })

test("only the release manifest and versioned release notes are release metadata", () => {
  for (const path of ["registry/releases/manifest.json", "registry/releases/v0.1.1-release-notes.md", "registry/releases/v12.0.3-release-notes.md"])
    assert.equal(isReleaseMetadata(path), true, path)
  for (const path of ["registry/releases/v0.1.1/registry.json", "registry/releases/v0.1.1/base-ui-react-1.9.0-flow.6036.1.tgz",
    "registry/releases/notes.md", "registry/releases/v0.1-release-notes.md", "registry/releases/v01.1.1-release-notes.md",
    "registry/releases/manifest.json.bak", "x/registry/releases/manifest.json", "registry/components/ui/button.tsx", "package-lock.json"])
    assert.equal(isReleaseMetadata(path), false, path)
})

test("tree differences classify the same tree, release metadata only, and any other change", () => {
  const source = new Map([["a.ts", entry(hex("1"))], ["registry/releases/manifest.json", entry(hex("2"))],
    ["registry/releases/v0.1.1-release-notes.md", entry(hex("3"))]])
  assert.deepEqual(classifyDifferences(treeDifferences(source, new Map(source))), { kind: "same-tree", outside: [] })
  const release = new Map(source)
  release.set("registry/releases/manifest.json", entry(hex("4")))
  release.set("registry/releases/v0.1.2-release-notes.md", entry(hex("5")))
  const differences = treeDifferences(source, release)
  assert.deepEqual(differences.map((d) => d.path), ["registry/releases/manifest.json", "registry/releases/v0.1.2-release-notes.md"])
  assert.equal(differences[1].source, null)
  assert.equal(classifyDifferences(differences).kind, "release-metadata")
  for (const change of [
    (m) => m.set("a.ts", entry(hex("6"))),
    (m) => m.set("a.ts", entry(hex("1"), "100755")),
    (m) => m.delete("a.ts"),
    (m) => m.set("registry/releases/v0.1.1/registry.json", entry(hex("7"))),
  ]) {
    const candidate = new Map(release)
    change(candidate)
    const classified = classifyDifferences(treeDifferences(source, candidate))
    assert.equal(classified.kind, "different")
    assert.equal(classified.outside.length, 1)
  }
})

test("git ls-tree and GitHub tree listings parse to the same entries and reject an incomplete tree", () => {
  const parsed = parseLsTree(`100644 blob ${hex("a")}\tpreview/a b.ts\x00100755 blob ${hex("b")}\tscripts/x.sh\x00`)
  assert.deepEqual([...parsed.keys()], ["preview/a b.ts", "scripts/x.sh"])
  const api = { sha: hex("c"), truncated: false, tree: [{ path: "preview", mode: "040000", type: "tree", sha: hex("d") },
    { path: "preview/a b.ts", mode: "100644", type: "blob", sha: hex("a") }, { path: "scripts/x.sh", mode: "100755", type: "blob", sha: hex("b") }] }
  assert.deepEqual(apiTreeEntries(api, hex("c")), parsed)
  assert.throws(() => apiTreeEntries({ ...api, truncated: true }, hex("c")), /truncated/)
  assert.throws(() => apiTreeEntries(api, hex("e")), /another tree/)
  assert.throws(() => apiTreeEntries({ ...api, tree: [...api.tree, api.tree[1]] }, hex("c")), /invalid entry/)
  assert.throws(() => parseLsTree("garbage\x00"), /unexpected/)
})

function rawPassVerdict({ runId = "48793556411", attempt = "1", sha = hex("a"), tree = hex("b"), image = IMAGE } = {}) {
  const lanes = Object.keys(LANES).map((lane, i) => ({ lane, tests: 100 + i, expected: 90 + i, skipped: 10, failures: 0, exitCode: 0,
    runtimeVersions: { packages: { vite: "8.3.8", "@playwright/test": "1.65.1" }, browserVersions: { chromium: "159.0.8154.6", webkit: "27.2" } },
    artifact: { id: 1000 + i, digest: `sha256:${String(i).padStart(64, "0")}` } }))
  return { schemaVersion: 2, verdict: "pass", decision: "raw-pass", runId, attempt, repository: REPO,
    workflow: `${REPO}/.github/workflows/quality.yml@refs/heads/main`, sha, tree, rawOutcome: "success", rawReasons: [], reasons: [],
    failedTests: [], lanes, runnerEnvironments: { lanes: Object.keys(LANES).map((lane) => ({ lane, imageVersion: image })) } }
}

/** The pullRequestMerge record a judge writes for a pull request run (preview-full-ci.mjs checkoutIdentity). */
function mergeRecord(verdict, change = {}) {
  return { mergeCommit: verdict.sha, tree: verdict.tree, testedBase: hex("5"), head: hex("c"), prBase: hex("5"),
    currentMergeCommit: verdict.sha, superseded: false, ...change }
}

test("only a complete raw pass of the browser lanes is a source verdict", () => {
  assert.deepEqual(sourceVerdictProblems(rawPassVerdict(), { runId: 48793556411, attempt: 1 }), [])
  // A main push records no merge (null); a pull request run records its merge commit, superseded or not.
  for (const pullRequestMerge of [null, mergeRecord(rawPassVerdict()), mergeRecord(rawPassVerdict(), { superseded: true })])
    assert.deepEqual(sourceVerdictProblems({ ...rawPassVerdict(), pullRequestMerge }, { runId: 48793556411, attempt: 1 }), [])
  for (const [name, change, problem] of [
    ["review-rejected", (v) => { v.verdict = "fail"; v.decision = "review-rejected" }, /not pass\/raw-pass/],
    ["evaluated failures", (v) => { v.decision = "evaluated-failures" }, /not pass\/raw-pass/],
    ["reused result", (v) => { v.decision = "reused-full" }, /not pass\/raw-pass/],
    ["failed test", (v) => { v.failedTests = [{ id: "x" }] }, /failedTests/],
    ["lane failure", (v) => { v.lanes[3].failures = 1 }, /lane patterns-webkit/],
    ["lane exit", (v) => { v.lanes[0].exitCode = 1 }, /lane ssr/],
    ["lane count", (v) => { v.lanes[2].expected -= 1 }, /lane patterns-chromium-mobile/],
    ["one lane less", (v) => { v.lanes.pop() }, /lanes of LANES/],
    // A verdict from before 2026-12-24 has nine lanes, one of them pages-webkit: it is never a source.
    ["the nine lanes before pages-chromium-3 and the split of pages-webkit", (v) => {
      const former = (lanes) => lanes.filter(({ lane }) => !/^pages-(?:webkit-[23]|chromium-3)$/.test(lane))
        .map((lane) => lane.lane === "pages-webkit-1" ? { ...lane, lane: "pages-webkit" } : lane)
      v.lanes = former(v.lanes); v.runnerEnvironments.lanes = former(v.runnerEnvironments.lanes)
      assert.equal(v.lanes.length, 9)
    }, /verdict lanes are not the lanes of LANES; verdict runner image of each lane is not recorded/],
    ["other attempt", (v) => { v.attempt = "2" }, /run or attempt/],
    ["other run (a copied record)", (v) => { v.runId = "49000000000" }, /run or attempt/],
    ["other workflow", (v) => { v.workflow = `${REPO}/.github/workflows/other.yml@refs/heads/main` }, /workflow/],
    ["no image", (v) => { delete v.runnerEnvironments.lanes[4].imageVersion }, /runner image/],
    ["raw reasons", (v) => { v.rawReasons = ["x"] }, /rawReasons/],
    ["merge record not an object", (v) => { v.pullRequestMerge = "superseded" }, /pullRequestMerge is invalid/],
    ["superseded not a boolean", (v) => { v.pullRequestMerge = mergeRecord(v, { superseded: "true" }) }, /pullRequestMerge is invalid/],
    ["superseded absent", (v) => { v.pullRequestMerge = mergeRecord(v); delete v.pullRequestMerge.superseded }, /pullRequestMerge is invalid/],
    ["merge record of another commit", (v) => { v.pullRequestMerge = mergeRecord(v, { mergeCommit: hex("7") }) }, /pullRequestMerge is invalid/],
    ["merge record of another tree", (v) => { v.pullRequestMerge = mergeRecord(v, { tree: hex("7") }) }, /pullRequestMerge is invalid/],
  ]) {
    const verdict = rawPassVerdict()
    change(verdict)
    assert.match(sourceVerdictProblems(verdict, { runId: 48793556411, attempt: 1 }).join("; "), problem, name)
  }
})

const candidateTree = hex("b")
const releaseTree = hex("f")
const baseEntries = new Map([["preview/a.ts", entry(hex("1"))], ["registry/releases/manifest.json", entry(hex("2"))]])
const releaseEntries = new Map([["preview/a.ts", entry(hex("1"))], ["registry/releases/manifest.json", entry(hex("3"))]])
const candidate = { repository: REPO, runId: "900", attempt: "1", event: "push", sha: hex("9"), tree: candidateTree, image: { os: "ubuntu24", version: IMAGE } }
// A pull request run, which may reuse a pull request source as well as a main push source.
const prCandidate = { ...candidate, event: "pull_request", ref: "refs/pull/8/merge" }

/** One page of the Quality run list, with its total. */
const listOf = (runs) => ({ total_count: runs.length, workflow_runs: runs })

/** A fake GitHub API with one push run (100) and one pull request run (200, merge commit hex("e")). */
function fakeGitHub({ verdicts = {}, rawVerdicts = {}, scopedVerdicts = {}, jobs = {}, trees = {}, runOverrides = {}, expires = {}, attempts = {}, broken = [],
  expired = [], uploaded = {}, laneListing = {} } = {}) {
  const runs = {
    100: { id: 100, run_attempt: 1, event: "push", head_branch: "main", status: "completed", head_sha: hex("a"), path: ".github/workflows/quality.yml",
      created_at: "2026-12-11T13:00:00Z", repository: { full_name: REPO }, head_repository: { full_name: REPO }, head_commit: { tree_id: candidateTree } },
    200: { id: 200, run_attempt: 2, event: "pull_request", head_branch: "feature", status: "completed", head_sha: hex("c"), path: ".github/workflows/quality.yml",
      created_at: "2026-12-12T13:00:00Z", repository: { full_name: REPO }, head_repository: { full_name: REPO }, head_commit: { tree_id: hex("0") } },
  }
  for (const [id, override] of Object.entries(runOverrides)) Object.assign(runs[id], override)
  const commits = { [hex("a")]: { sha: hex("a"), commit: { tree: { sha: candidateTree } }, parents: [{ sha: hex("5") }] },
    [hex("e")]: { sha: hex("e"), commit: { tree: { sha: candidateTree } }, parents: [{ sha: hex("5") }, { sha: hex("c") }] } }
  const calls = []
  const get = async (path) => {
    calls.push(path)
    let match
    if ((match = /^\/actions\/runs\/(\d+)\/attempts\/(\d+)\/jobs/.exec(path)))
      return jobs[match[1]] ?? { total_count: 2, jobs: [{ id: 1, name: "preview-full", status: "completed", conclusion: "success" }, { id: 2, name: "static" }] }
    if ((match = /^\/actions\/runs\/(\d+)\/artifacts/.exec(path))) {
      // expired: "<run>/<attempt>/<suffix>" artifacts that are listed as expired (suffix scoped-verdict for preview-scoped).
      // uploaded: the creation time of a run's artifacts; by default the run's latest activity.
      const item = (attempt, suffix, prefix = "preview-full") => ({ name: `${prefix}-${match[1]}-${attempt}-${suffix}`,
        created_at: uploaded[match[1]] ?? runs[match[1]]?.updated_at ?? runs[match[1]]?.created_at,
        expired: expired.includes(`${match[1]}/${attempt}/${prefix === "preview-scoped" ? "scoped-verdict" : suffix}`),
        expires_at: expires[match[1]] ?? new Date(NOW.getTime() + 3 * 86_400_000).toISOString() })
      // broken: "<run>/<attempt>/<suffix>" artifacts that are listed but whose download fails.
      const names = [...Object.keys(verdicts[match[1]] ?? {}).map((attempt) => item(attempt, "verdict")),
        ...Object.keys(rawVerdicts[match[1]] ?? {}).map((attempt) => item(attempt, "raw-verdict")),
        ...Object.keys(scopedVerdicts[match[1]] ?? {}).map((attempt) => item(attempt, "verdict", "preview-scoped")),
        ...broken.filter((key) => key.startsWith(`${match[1]}/`)).map((key) => item(key.split("/")[1], key.split("/")[2]))]
      // The lane artifacts of each attempt that has a verdict with lanes, with the IDs and digests that it records, as
      // GitHub lists them. laneListing[run] changes the listed lane items of a run.
      const lanes = Object.entries(verdicts[match[1]] ?? {}).flatMap(([attempt, verdict]) => (Array.isArray(verdict?.lanes) ? verdict.lanes : [])
        .map((lane) => ({ ...item(attempt, lane.lane), id: lane.artifact?.id, digest: lane.artifact?.digest, expired: false })))
      names.push(...(laneListing[match[1]] ?? ((items) => items))(lanes))
      return { total_count: names.length + 1, artifacts: [...names, { name: `quality-summary-${match[1]}-1` }] }
    }
    if ((match = /^\/actions\/runs\/(\d+)$/.exec(path))) return runs[match[1]]
    // One attempt of a run: completed unless attempts["<run>/<attempt>"] says otherwise.
    if ((match = /^\/actions\/runs\/(\d+)\/attempts\/(\d+)$/.exec(path)))
      return attempts[`${match[1]}/${match[2]}`] ?? { ...runs[match[1]], run_attempt: Number(match[2]), status: "completed" }
    if ((match = /^\/commits\/([0-9a-f]{40})$/.exec(path))) return commits[match[1]]
    if ((match = /^\/git\/trees\/([0-9a-f]{40})\?recursive=1$/.exec(path))) return trees[match[1]]
    if (path.startsWith("/actions/workflows/quality.yml/runs?")) return listOf([runs[100], runs[200]])
    throw new Error(`unexpected path ${path}`)
  }
  const fetchVerdict = async ({ runId, attempt, metadataSha, prefix = "preview-full", suffix = "verdict" }) => {
    const record = prefix === "preview-scoped" ? "scoped-verdict" : suffix
    calls.push(`download ${runId}-${attempt}-${record}`)
    // GitHub refuses the download of an expired artifact, and selectArtifact refuses an expired item.
    if (expired.includes(`${runId}/${attempt}/${record}`)) throw new Error("GitHub artifact ID, digest, size, run or HEAD is invalid")
    if (broken.includes(`${runId}/${attempt}/${record}`)) throw new Error("HTTP 502")
    const verdict = { verdict: verdicts, "raw-verdict": rawVerdicts, "scoped-verdict": scopedVerdicts }[record][runId]?.[attempt]
    if (!verdict) throw new Error("no artifact")
    assert.equal(metadataSha, runs[runId].head_sha)
    return { id: 5000 + runId, name: `${prefix}-${runId}-${attempt}-${suffix}`, digest: `sha256:${"9".repeat(64)}`, content: JSON.stringify(verdict) }
  }
  return { get, fetchVerdict, runs, calls }
}

test("a main push source with the same tree is accepted with its authenticated verdict and lanes", async () => {
  const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) } } })
  const result = await verifySourceRun({ run: gh.runs[100], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(result.ok, true, result.reason)
  assert.equal(result.comparison.kind, "same-tree")
  assert.deepEqual(result.comparison.differences, [])
  assert.equal(result.source.verdictArtifact.id, 5100)
  assert.deepEqual(result.source.lanes.map((lane) => lane.lane), Object.keys(LANES))
  assert.equal(result.source.imageVersion, IMAGE)
})

test("a pull request source is accepted through its merge commit, and a re-run attempt uses the latest verdict artifact", async () => {
  const verdict = rawPassVerdict({ runId: "200", sha: hex("e"), attempt: "1" })
  verdict.workflow = `${REPO}/.github/workflows/quality.yml@refs/pull/7/merge`
  // Attempt 2 re-ran failed jobs only; preview-full and its verdict artifact are from attempt 1.
  const gh = fakeGitHub({ verdicts: { 200: { 1: verdict } } })
  const result = await verifySourceRun({ run: gh.runs[200], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate: prCandidate, candidateEntries: baseEntries })
  assert.equal(result.ok, true, result.reason)
  assert.equal(result.source.verdictArtifact.attempt, 1)
  // A merge commit whose second parent is not the run's head is rejected.
  const other = rawPassVerdict({ runId: "200", sha: hex("a"), attempt: "1" })
  other.workflow = verdict.workflow
  const wrong = fakeGitHub({ verdicts: { 200: { 1: other } } })
  assert.match((await verifySourceRun({ run: wrong.runs[200], get: wrong.get, fetchVerdict: wrong.fetchVerdict, candidate: prCandidate, candidateEntries: baseEntries })).reason,
    /not the run's tested commit/)
})

test("a source is rejected for a fork, another event, a failed judge, another image or another tree", async () => {
  const ok = { 100: { 1: rawPassVerdict({ runId: "100" }) } }
  const cases = [
    ["fork", { runOverrides: { 100: { head_repository: { full_name: "someone/flow-design" } } } }, /fork/],
    ["branch push", { runOverrides: { 100: { head_branch: "feature" } } }, /not a main push/],
    ["schedule", { runOverrides: { 100: { event: "schedule" } } }, /not a main push/],
    ["judge failed", { jobs: { 100: { total_count: 1, jobs: [{ id: 1, name: "preview-full", status: "completed", conclusion: "failure" }] } } }, /completed\/failure/],
    ["judge skipped", { jobs: { 100: { total_count: 1, jobs: [{ id: 1, name: "preview-full", status: "completed", conclusion: "skipped" }] } } }, /completed\/skipped/],
    ["no verdict", { verdicts: {} }, /no preview-full verdict/],
    ["other image", { verdicts: { 100: { 1: rawPassVerdict({ runId: "100", image: "20261207.1.1" }) } } }, /runner image 20261207.1.1 differs/],
  ]
  for (const [name, options, reason] of cases) {
    const gh = fakeGitHub({ verdicts: ok, ...options })
    const result = await verifySourceRun({ run: gh.runs[100], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
    assert.equal(result.ok, false, name)
    assert.match(result.reason, reason, name)
  }
  // A push run whose tree differs outside release metadata is rejected before its jobs and artifacts are read.
  const otherTree = hex("7")
  const gh = fakeGitHub({ verdicts: ok, runOverrides: { 100: { head_commit: { tree_id: otherTree } } },
    trees: { [otherTree]: { sha: otherTree, truncated: false, tree: [{ path: "preview/a.ts", mode: "100644", type: "blob", sha: hex("8") },
      { path: "registry/releases/manifest.json", mode: "100644", type: "blob", sha: hex("2") }] } } })
  const rejected = await verifySourceRun({ run: gh.runs[100], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.match(rejected.reason, /outside release metadata in 1 path\(s\), first preview\/a\.ts/)
  assert.equal(gh.calls.some((path) => path.includes("/jobs")), false)
  // A pull request run's verdict tree is compared before its merge commit is read: a run of other inputs costs no
  // /commits request.
  const prVerdict = rawPassVerdict({ runId: "200", sha: hex("e"), attempt: "2", tree: otherTree })
  const pr = fakeGitHub({ verdicts: { 200: { 2: prVerdict } }, trees: { [otherTree]: { sha: otherTree, truncated: false,
    tree: [{ path: "preview/a.ts", mode: "100644", type: "blob", sha: hex("8") }, { path: "registry/releases/manifest.json", mode: "100644", type: "blob", sha: hex("2") }] } } })
  const prRejected = await verifySourceRun({ run: pr.runs[200], get: pr.get, fetchVerdict: pr.fetchVerdict, candidate: prCandidate, candidateEntries: baseEntries })
  assert.match(prRejected.reason, /outside release metadata/)
  assert.equal(pr.calls.some((path) => path.startsWith("/commits/")), false, pr.calls.join(" "))
})

test("a source differing only in release metadata is accepted with the differing paths", async () => {
  const verdict = rawPassVerdict({ runId: "100", tree: releaseTree })
  const gh = fakeGitHub({ verdicts: { 100: { 1: verdict } }, runOverrides: { 100: { head_commit: { tree_id: releaseTree } } },
    trees: { [releaseTree]: { sha: releaseTree, truncated: false, tree: [{ path: "preview/a.ts", mode: "100644", type: "blob", sha: hex("1") },
      { path: "registry/releases/manifest.json", mode: "100644", type: "blob", sha: hex("3") }] } } })
  gh.get.commitTree = releaseTree
  const get = async (path) => path === `/commits/${hex("a")}` ? { sha: hex("a"), commit: { tree: { sha: releaseTree } }, parents: [] } : gh.get(path)
  const result = await verifySourceRun({ run: gh.runs[100], get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(result.ok, true, result.reason)
  assert.equal(result.comparison.kind, "release-metadata")
  assert.deepEqual(result.comparison.differences.map((d) => [d.path, d.source.sha, d.candidate.sha]),
    [["registry/releases/manifest.json", hex("3"), hex("2")]])
  void releaseEntries
})

test("the result of a superseded pull request merge commit is reused only for the same tree", async () => {
  const supersededVerdict = (tree, superseded = true) => {
    const verdict = rawPassVerdict({ runId: "200", sha: hex("e"), attempt: "1", tree })
    verdict.workflow = `${REPO}/.github/workflows/quality.yml@refs/pull/7/merge`
    verdict.pullRequestMerge = mergeRecord(verdict, { superseded, currentMergeCommit: superseded ? hex("d") : hex("e") })
    return verdict
  }
  const same = fakeGitHub({ verdicts: { 200: { 1: supersededVerdict(candidateTree) } } })
  const accepted = await verifySourceRun({ run: same.runs[200], get: same.get, fetchVerdict: same.fetchVerdict, candidate: prCandidate, candidateEntries: baseEntries })
  assert.equal(accepted.ok, true, accepted.reason)
  assert.equal(accepted.comparison.kind, "same-tree")
  // A tree that differs only in release metadata: refused for a superseded merge commit, accepted otherwise.
  const trees = { [releaseTree]: { sha: releaseTree, truncated: false, tree: [{ path: "preview/a.ts", mode: "100644", type: "blob", sha: hex("1") },
    { path: "registry/releases/manifest.json", mode: "100644", type: "blob", sha: hex("3") }] } }
  for (const superseded of [true, false]) {
    const gh = fakeGitHub({ verdicts: { 200: { 1: supersededVerdict(releaseTree, superseded) } }, trees })
    const get = async (path) => path === `/commits/${hex("e")}`
      ? { sha: hex("e"), commit: { tree: { sha: releaseTree } }, parents: [{ sha: hex("5") }, { sha: hex("c") }] } : gh.get(path)
    const result = await verifySourceRun({ run: gh.runs[200], get, fetchVerdict: gh.fetchVerdict, candidate: prCandidate, candidateEntries: baseEntries })
    if (superseded) {
      assert.equal(result.ok, false)
      assert.match(result.reason, new RegExp(`superseded merge commit \\(the PR's merge commit is now ${hex("d")}\\); its result is reused only for the same tree`))
      assert.equal(gh.calls.some((path) => path.startsWith("/commits/")), false, gh.calls.join(" "))
    } else {
      assert.equal(result.ok, true, result.reason)
      assert.equal(result.comparison.kind, "release-metadata")
    }
  }
})

test("the search skips this run, reads the retention window newest first and stops at the first source", async () => {
  const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) } } })
  const pr = gh.runs[200]
  // The newer pull request run has no full result; the older main push is the source.
  const listed = []
  const get = async (path) => {
    if (path.startsWith("/actions/workflows/quality.yml/runs?")) {
      listed.push(path)
      return listOf([gh.runs[100], { ...pr, id: 900 }, pr])
    }
    if (path.startsWith("/actions/runs/200/attempts/")) return { total_count: 0, jobs: [] }
    return gh.get(path)
  }
  const log = []
  const result = await findSource({ get, fetchVerdict: gh.fetchVerdict, candidate: prCandidate, candidateEntries: baseEntries,
    now: new Date("2026-12-14T03:00:00Z"), log: (line) => log.push(line) })
  // The list starts exactly 30 days (the re-run limit) before the search, not at the start of that calendar day; the
  // retention window (window.since) starts 7 days before it.
  // Runs of every status are listed: a run that has not completed may already have reported failed tests.
  assert.match(listed[0], /\/runs\?per_page=100&created=%3E%3D2026-11-14T03%3A00%3A00Z$/)
  assert.deepEqual([result.window.since, result.window.listedSince, result.window.rerunDays], ["2026-12-07T03:00:00Z", "2026-11-14T03:00:00Z", RERUN_WINDOW_DAYS])
  assert.equal(result.found.source.runId, 100)
  assert.deepEqual(result.inspected.map((entry) => [entry.runId, entry.result]), [[200, "not used"], [100, "source (same-tree)"]])
  assert.match(result.inspected[0].reason, /0 preview-full job/)
  assert.equal(log.length, 2)
  const none = await findSource({ get: async (path) => path.startsWith("/actions/workflows") ? listOf([pr]) : get(path),
    fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(none.found, null)
})

test("runs that fail the checks without an API request do not use up the limit of runs the search inspects", async () => {
  const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) } } })
  // MAX_SOURCE_RUNS + 5 newer runs that can never be a source: forks, a push to another branch, a schedule run.
  const newer = Array.from({ length: MAX_SOURCE_RUNS + 5 }, (_, i) => ({ ...gh.runs[200], id: 1000 + i, created_at: `2026-12-13T${String(i % 24).padStart(2, "0")}:00:00Z`,
    ...(i % 3 === 0 ? { head_repository: { full_name: "someone/flow-design" } } : i % 3 === 1 ? { event: "push", head_branch: "feature" } : { event: "schedule" }) }))
  const get = async (path) => path.startsWith("/actions/workflows/quality.yml/runs?") ? listOf([...newer, gh.runs[100]]) : gh.get(path)
  const result = await findSource({ get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries, now: new Date("2026-12-14T03:00:00Z") })
  assert.equal(result.found?.source.runId, 100)
  assert.deepEqual(result.window, { since: "2026-12-07T03:00:00Z", listedSince: "2026-11-14T03:00:00Z", days: 7, rerunDays: 30,
    maxRuns: MAX_SOURCE_RUNS, total: MAX_SOURCE_RUNS + 6, pages: 1, readings: 1, listed: MAX_SOURCE_RUNS + 6, outsideWindow: 0, skipped: MAX_SOURCE_RUNS + 5, inspected: 1,
    afterSource: 0 })
  assert.deepEqual(result.inspected.map((entry) => entry.runId), [100])
  // No request was made for a run that failed those checks.
  assert.ok(!gh.calls.some((path) => /^\/actions\/runs\/1\d{3}\//.test(path)), gh.calls.join(" "))
  assert.equal(runIdentityProblem(newer[0], candidate), "run is not a Quality run of this repository (fork or other workflow)")
  assert.match(runIdentityProblem(newer[1], candidate), /event push on feature is not a main push/)
  assert.equal(runIdentityProblem(gh.runs[100], candidate), null)
})

test("the search reads every page of the run list and stops without a source when the list is incomplete", async () => {
  const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) } } })
  // 150 scoped pull request runs created after run 100: run 100 is on page 2.
  const scoped = Array.from({ length: 150 }, (_, i) => ({ ...gh.runs[200], id: 2000 + i, created_at: "2026-12-13T00:00:00Z", updated_at: "2026-12-13T00:00:00Z" }))
  const all = [...scoped, gh.runs[100]]
  const pages = []
  const pagedGet = (total) => async (path) => {
    if (!path.startsWith("/actions/workflows/quality.yml/runs?")) return path.startsWith("/actions/runs/2") && /\/runs\/2\d{3}\//.test(path)
      ? gh.get(path.replace(/\/runs\/2\d{3}\//, "/runs/200/")) : gh.get(path)
    pages.push(path)
    const page = Number(/&page=(\d+)$/.exec(path)?.[1] ?? 1)
    return { total_count: total, workflow_runs: all.slice((page - 1) * 100, page * 100) }
  }
  // Run 100 was re-run last (newest updated_at): it is read first and is the source, although it is on page 2.
  gh.runs[100].updated_at = "2026-12-13T12:00:00Z"
  let result = await findSource({ get: pagedGet(all.length), fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries,
    now: new Date("2026-12-14T03:00:00Z") })
  assert.equal(pages.length, 2)
  assert.match(pages[1], /&page=2$/)
  assert.deepEqual([result.window.total, result.window.pages, result.window.listed], [151, 2, 151])
  assert.equal(result.found?.source.runId, 100)
  assert.deepEqual(result.inspected.map((entry) => entry.runId), [100])
  // A total larger than the runs the pages return: no source, and the reason is recorded.
  pages.length = 0
  result = await findSource({ get: pagedGet(all.length + 1), fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(result.found, null)
  assert.match(result.stopped, /run list is incomplete: 151 of 152 runs listed in 3 page\(s\)/)
  assert.deepEqual(result.inspected, [])
})

// GitHub pages the run list by offset. A run created between the reads of pages 1 and 2 moves the last run of page 1 onto
// page 2 and is itself on neither page, so the first reading lists one run less than the total. The list is read once
// more from the first page, past the request cache of searchRequests; a second incomplete reading stops the search.
test("a run created between two page reads is found by a second reading of the run list from its first page", async () => {
  const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) } } })
  const older = [...Array.from({ length: 150 }, (_, i) => ({ ...gh.runs[200], id: 2000 + i, created_at: "2026-12-13T00:00:00Z",
    updated_at: "2026-12-13T00:00:00Z" })), gh.runs[100]]
  gh.runs[100].updated_at = "2026-12-13T12:00:00Z"
  const created = { ...gh.runs[200], id: 3000, created_at: "2026-12-14T02:00:00Z", updated_at: "2026-12-14T02:00:00Z" }
  const run = ({ createAfterRead = 1, createAgainAfterRead = null } = {}) => {
    let list = [...older]
    const reads = []
    const get = async (path) => {
      if (!path.startsWith("/actions/workflows/quality.yml/runs?")) return /\/runs\/[23]\d{3}\//.test(path)
        ? gh.get(path.replace(/\/runs\/[23]\d{3}\//, "/runs/200/")) : gh.get(path)
      const page = Number(/&page=(\d+)$/.exec(path)?.[1] ?? 1)
      const response = { total_count: list.length, workflow_runs: list.slice((page - 1) * 100, page * 100) }
      reads.push(path)
      if (reads.length === createAfterRead) list = [created, ...list]
      if (reads.length === createAgainAfterRead) list = [{ ...created, id: 3001 }, ...list]
      return response
    }
    return { reads, get: searchRequests(get).get }
  }
  const once = run()
  const result = await findSource({ get: once.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.deepEqual([result.window.readings, result.window.total, result.window.listed], [2, 152, 152])
  assert.equal(result.found?.source.runId, 100)
  // First reading: pages 1, 2, 3 (page 3 is empty); second reading: pages 1 and 2, sent again although cached.
  assert.deepEqual(once.reads.map((path) => Number(/&page=(\d+)$/.exec(path)?.[1] ?? 1)), [1, 2, 3, 1, 2])
  // A run created during each reading: the search stops without a source.
  const twice = run({ createAgainAfterRead: 4 })
  const stopped = await findSource({ get: twice.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(stopped.found, null)
  assert.match(stopped.stopped, /run list is incomplete: 152 of 153 runs listed in 3 page\(s\), read 2 times/)
})

test("a newer run that reported a result other than a pass for the same lane inputs stops the search; a run without such a record does not", async () => {
  // Run 200 (pull request, attempt 2) is newer than the raw-pass source 100 and is inspected first.
  const failedJudge = { 200: { total_count: 1, jobs: [{ id: 1, name: "preview-full", status: "completed", conclusion: "failure" }] } }
  const failed = (over = {}) => ({ schemaVersion: 2, verdict: "fail", decision: "raw-invalid", runId: "200", attempt: "2", sha: hex("e"),
    tree: candidateTree, failedTests: [{ project: "desktop", file: "overlays.spec.ts", line: 2114 }], ...over })
  const search = (options) => {
    const gh = fakeGitHub({ jobs: failedJudge, ...options, verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, ...options.verdicts } })
    return findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate: prCandidate, candidateEntries: baseEntries }).then((result) => ({ result, gh }))
  }
  // The judge failed after a test failed on the same tree: the search stops, and the older pass is not reused.
  let { result } = await search({ verdicts: { 200: { 2: failed() } } })
  assert.equal(result.found, null)
  assert.deepEqual(result.blocked, { runId: 200, attempt: 2, record: "verdict", verdict: "fail", decision: "raw-invalid", tree: candidateTree, kind: "same-tree", failedTests: 1 })
  assert.deepEqual(result.inspected.map((entry) => [entry.runId, entry.result]), [[200, "blocks reuse"]])
  // The judge stopped with an error (no tree, no failedTests): the raw verdict of the aggregate reports the failed test.
  ;({ result } = await search({ verdicts: { 200: { 2: { schemaVersion: 2, verdict: "fail", decision: "error", reasons: ["x"] } } },
    rawVerdicts: { 200: { 2: failed({ decision: "raw" }) } } }))
  assert.equal(result.blocked?.record, "raw-verdict")
  // A pass that evaluated failures (review) of the same tree also stops the search.
  ;({ result } = await search({ jobs: {}, verdicts: { 200: { 2: failed({ verdict: "pass", decision: "evaluated-failures" }) } } }))
  assert.equal(result.blocked?.decision, "evaluated-failures")
  // Failed tests on a tree that differs only in release metadata stop the search; on another tree they do not.
  const releaseTree = hex("8")
  const releaseOnly = [...baseEntries].map(([path, value]) => ({ path, ...value }))
  ;({ result } = await search({ verdicts: { 200: { 2: failed({ tree: releaseTree }) } }, trees: { [releaseTree]: { sha: releaseTree, truncated: false,
    tree: releaseOnly.map((e) => e.path === "registry/releases/manifest.json" ? { ...e, sha: hex("7") } : e) } } }))
  assert.equal(result.blocked?.kind, "release-metadata")
  const otherTree = hex("6")
  ;({ result } = await search({ verdicts: { 200: { 2: failed({ tree: otherTree }) } }, trees: { [otherTree]: { sha: otherTree, truncated: false,
    tree: releaseOnly.map((e) => e.path === "preview/a.ts" ? { ...e, sha: hex("7") } : e) } } }))
  assert.equal(result.blocked, undefined)
  assert.equal(result.found?.source.runId, 100)
  // A failed result without a failed test (a lane that exited non-zero) stops the search too.
  ;({ result } = await search({ verdicts: { 200: { 2: failed({ failedTests: [] }) } } }))
  assert.deepEqual([result.found, result.blocked?.decision, result.blocked?.failedTests], [null, "raw-invalid", 0])
  // An error without a tree (a lane that timed out): the raw verdict gives the tree; a pull request run whose records
  // have no tree blocks, because its inputs are unknown; a push run uses its head tree.
  const error = { schemaVersion: 2, verdict: "fail", decision: "error", reasons: ["lane pages-webkit-1 artifact is missing"] }
  ;({ result } = await search({ verdicts: { 200: { 2: error } }, rawVerdicts: { 200: { 2: failed({ decision: "raw", verdict: "fail", failedTests: [], tree: otherTree }) } },
    trees: { [otherTree]: { sha: otherTree, truncated: false, tree: releaseOnly.map((e) => e.path === "preview/a.ts" ? { ...e, sha: hex("7") } : e) } } }))
  assert.equal(result.found?.source.runId, 100)
  ;({ result } = await search({ verdicts: { 200: { 2: error } } }))
  assert.deepEqual([result.found, result.blocked?.decision, result.blocked?.kind, result.blocked?.tree], [null, "error", "unknown tree", null])
  // A pull request run cancelled by a newer push of the same branch records an error without a tree (here the judge's
  // "GitHub run does not identify this PR head and base"): it tested an older head and does not stop the search.
  const cancelledError = { ...error, reasons: ["GitHub run does not identify this PR head and base"] }
  const newerPush = { ...fakeGitHub().runs[200], id: 250, created_at: "2026-12-12T14:00:00Z", status: "in_progress" }
  const supersede = (gh) => async (path) => path.startsWith("/actions/workflows/quality.yml/runs?") ? listOf([newerPush, gh.runs[100], gh.runs[200]])
    : path.startsWith("/actions/runs/250/") ? { total_count: 0, artifacts: [], jobs: [] } : gh.get(path)
  let sg = fakeGitHub({ jobs: failedJudge, verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, 200: { 2: cancelledError } }, rawVerdicts: { 200: { 2: cancelledError } },
    runOverrides: { 200: { conclusion: "cancelled" } } })
  result = await findSource({ get: supersede(sg), fetchVerdict: sg.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.deepEqual(result.inspected.map((entry) => [entry.runId, entry.result]), [[250, "not used"], [200, "not used"], [100, "source (same-tree)"]])
  // A superseded run that was not cancelled (here a lane timed out, and its records have no tree) may have tested the
  // same inputs (a newer push of the same tree), so it still stops the search.
  sg = fakeGitHub({ jobs: failedJudge, verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, 200: { 2: error } }, rawVerdicts: { 200: { 2: error } },
    runOverrides: { 200: { conclusion: "failure" } } })
  result = await findSource({ get: supersede(sg), fetchVerdict: sg.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.deepEqual([result.found, result.blocked?.runId, result.blocked?.kind], [null, 200, "unknown tree"])
  // A superseded run whose record has a tree of the same inputs still stops it.
  sg = fakeGitHub({ jobs: failedJudge, verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, 200: { 2: failed() } } })
  result = await findSource({ get: supersede(sg), fetchVerdict: sg.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(result.blocked?.runId, 200)
  // A run whose result is a pass does not stop the search (here a raw-pass refused for another runner image).
  ;({ result } = await search({ jobs: {}, verdicts: { 200: { 2: { ...rawPassVerdict({ runId: "200", attempt: "2", sha: hex("e"), image: "20261207.1.1" }) } } } }))
  assert.match(result.inspected[0].reason, /runner image 20261207\.1\.1 differs/)
  assert.equal(result.found?.source.runId, 100)
  // A run that has neither record (scoped, or cancelled before its aggregate) does not stop it.
  const cancelled = { 200: { total_count: 1, jobs: [{ id: 1, name: "preview-full", status: "completed", conclusion: "cancelled" }] } }
  ;({ result } = await search({ jobs: cancelled }))
  assert.equal(result.found?.source.runId, 100)
  // A run cancelled after its aggregate reported failed tests stops the search.
  ;({ result } = await search({ jobs: cancelled, rawVerdicts: { 200: { 2: failed({ decision: "raw" }) } } }))
  assert.deepEqual([result.found, result.blocked?.record, result.blocked?.attempt], [null, "raw-verdict", 2])
  // A judge that passed after evaluating failures stops the search even when the run was refused before its verdict was
  // read (here: the verdict artifact expires within the search margin).
  ;({ result } = await search({ jobs: {}, verdicts: { 200: { 2: failed({ verdict: "pass", decision: "evaluated-failures" }) } },
    expires: { 200: new Date(NOW.getTime() + 3_600_000).toISOString() } }))
  assert.match(result.inspected[0].reason, /expires at/)
  assert.equal(result.blocked?.decision, "evaluated-failures")
  // A listed verdict that cannot be downloaded stops the search (it may list failed tests), unless a readable record of
  // the run shows a tree that differs outside release metadata.
  let gh
  ;({ result, gh } = await search({ jobs: {}, broken: ["200/2/verdict"] }))
  assert.equal(result.found, null)
  assert.deepEqual(result.blocked?.unreadable, ["verdict of attempt 2: HTTP 502"])
  assert.match(result.inspected[0].reason, /^error: HTTP 502/)
  assert.equal(gh.calls.filter((path) => path === "download 200-2-verdict").length, 2)
  ;({ result } = await search({ jobs: {}, broken: ["200/2/verdict"], rawVerdicts: { 200: { 2: failed({ decision: "raw", failedTests: [], tree: otherTree }) } },
    trees: { [otherTree]: { sha: otherTree, truncated: false, tree: releaseOnly.map((e) => e.path === "preview/a.ts" ? { ...e, sha: hex("7") } : e) } } }))
  assert.equal(result.found?.source.runId, 100)
  // A refused source whose verdict was already read is not downloaded again.
  ;({ result, gh } = await search({ jobs: {}, verdicts: { 200: { 2: failed({ verdict: "pass", decision: "evaluated-failures" }) } } }))
  assert.equal(gh.calls.filter((path) => path.startsWith("download 200-")).length, 1)
  // An error while comparing the tree of a run that reported failed tests stops the search too.
  ;({ result } = await search({ verdicts: { 200: { 2: failed({ tree: hex("6") }) } } }))
  assert.equal(result.found, null)
  assert.match(result.blocked?.error ?? "", /GitHub tree 6{40} is missing/)
})

test("a scoped run's result other than a pass for the same lane inputs stops the search; an expired record does not", async () => {
  // Run 200 (pull request, newer than the raw-pass source 100) planned scoped lanes, so it has a preview-scoped verdict
  // and no preview-full record.
  const skippedJudge = { 200: { total_count: 1, jobs: [{ id: 1, name: "preview-full", status: "completed", conclusion: "skipped" }] } }
  const scoped = (over = {}) => ({ schemaVersion: 2, scope: "scoped", verdict: "fail", decision: "scoped-invalid", runId: "200", attempt: "2",
    sha: hex("e"), tree: candidateTree, reasons: [], failedTests: [{ project: "desktop", file: "overlays.spec.ts", line: 2114 }], ...over })
  const search = (options) => {
    const gh = fakeGitHub({ jobs: skippedJudge, ...options, verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, ...options.verdicts } })
    return findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  }
  let result = await search({ scopedVerdicts: { 200: { 2: scoped() } } })
  assert.deepEqual(result.blocked, { runId: 200, attempt: 2, record: "scoped-verdict", verdict: "fail", decision: "scoped-invalid", tree: candidateTree,
    kind: "same-tree", failedTests: 1 })
  // A scoped judge that stopped with an error on the same tree stops it too.
  result = await search({ scopedVerdicts: { 200: { 2: scoped({ decision: "error", failedTests: undefined, reasons: ["HTTP 502"] }) } } })
  assert.deepEqual([result.found, result.blocked?.record, result.blocked?.decision], [null, "scoped-verdict", "error"])
  // A scoped pass, and a scoped failure on a tree that differs outside release metadata, do not.
  result = await search({ scopedVerdicts: { 200: { 2: scoped({ verdict: "pass", decision: "scoped-pass", failedTests: [] }) } } })
  assert.equal(result.found?.source.runId, 100)
  const otherTree = hex("6")
  result = await search({ scopedVerdicts: { 200: { 2: scoped({ tree: otherTree }) } }, trees: { [otherTree]: { sha: otherTree, truncated: false,
    tree: [...baseEntries].map(([path, value]) => ({ path, ...value, ...(path === "preview/a.ts" ? { sha: hex("7") } : {}) })) } } })
  assert.equal(result.found?.source.runId, 100)
  // An expired record (here the failed full verdict of run 200's attempt 2) was uploaded before any verdict that is still
  // a source, so its result is older than the source's pass: it does not stop the search. A record that is not expired does.
  const failedJudge = { 200: { total_count: 1, jobs: [{ id: 1, name: "preview-full", status: "completed", conclusion: "failure" }] } }
  const failed = { schemaVersion: 2, verdict: "fail", decision: "raw-invalid", runId: "200", attempt: "2", sha: hex("e"), tree: candidateTree,
    failedTests: [{ project: "desktop", file: "overlays.spec.ts", line: 2114 }] }
  result = await search({ jobs: failedJudge, verdicts: { 200: { 2: failed } }, expired: ["200/2/verdict"] })
  assert.deepEqual([result.blocked, result.found?.source.runId], [undefined, 100])
  result = await search({ jobs: failedJudge, verdicts: { 200: { 2: failed } } })
  assert.deepEqual([result.found, result.blocked?.record], [null, "verdict"])
  // An expired scoped verdict does not stop it either.
  result = await search({ scopedVerdicts: { 200: { 2: scoped() } }, expired: ["200/2/scoped-verdict"] })
  assert.equal(result.found?.source.runId, 100)
})

test("a failed reuse judge ran no lane, so its verdict does not stop the search; a later attempt's lane results still do", async () => {
  // Run 200 (attempt 2) is newer than the raw-pass source 100. Its preview-full is a reuse judge that failed with an error
  // of the GitHub API: it records the checkout tree, but no lane ran in that attempt.
  const reusedFail = { schemaVersion: 2, verdict: "fail", decision: "reused-full", reasons: ["GitHub API returned HTTP 502 for /actions/runs/100/attempts/1"],
    runId: "200", attempt: "2", sha: hex("e"), tree: candidateTree }
  const failedJudge = { 200: { total_count: 1, jobs: [{ id: 1, name: "preview-full", status: "completed", conclusion: "failure" }] } }
  const search = (options = {}) => {
    const gh = fakeGitHub({ jobs: failedJudge, ...options, verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, 200: { 2: reusedFail }, ...options.verdicts } })
    return findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  }
  let result = await search()
  assert.equal(result.blocked, undefined, JSON.stringify(result.blocked))
  assert.equal(result.found?.source.runId, 100)
  assert.deepEqual(result.inspected.map((entry) => [entry.runId, entry.result]), [[200, "not used"], [100, "source (same-tree)"]])
  // The same failed reuse judge without a tree (it could not read its checkout) does not stop the search either.
  const { tree: _tree, ...noTree } = reusedFail
  result = await search({ verdicts: { 200: { 2: noTree } } })
  assert.equal(result.found?.source.runId, 100)
  // "Re-run all jobs" ran the browser lanes in attempt 3, whose aggregate reported failed tests before its judge: they stop it.
  result = await search({ runOverrides: { 200: { run_attempt: 3 } }, rawVerdicts: { 200: { 3: { schemaVersion: 2, verdict: "fail", decision: "raw",
    runId: "200", attempt: "3", sha: hex("e"), tree: candidateTree, failedTests: [{ project: "desktop", file: "overlays.spec.ts", line: 2114 }] } } } })
  assert.deepEqual([result.found, result.blocked?.record, result.blocked?.attempt, result.blocked?.kind], [null, "raw-verdict", 3, "same-tree"])
  // A failed judge of the browser lanes is still a result (here an error with the tested tree).
  result = await search({ verdicts: { 200: { 2: { ...reusedFail, decision: "error", reasons: ["lane pages-webkit-1 artifact is missing"] } } } })
  assert.deepEqual([result.found, result.blocked?.decision, result.blocked?.kind], [null, "error", "same-tree"])
})

test("the search reads runs by their latest activity, so a re-run that failed after a newer pass stops it", async () => {
  // Run 100 (created first) passed; run 200 was created later and passed too. Then run 100 was re-run (attempt 2), and
  // its lanes failed on the same tree. Ordered by creation, run 200 would be reused without reading that failure.
  const pass200 = rawPassVerdict({ runId: "200", sha: hex("e"), attempt: "2" })
  pass200.workflow = `${REPO}/.github/workflows/quality.yml@refs/pull/7/merge`
  const failed100 = { schemaVersion: 2, verdict: "fail", decision: "raw-invalid", runId: "100", attempt: "2", sha: hex("a"), tree: candidateTree,
    failedTests: [{ project: "desktop", file: "button.spec.ts", line: 250 }] }
  const failedJudge = { 100: { total_count: 1, jobs: [{ id: 1, name: "preview-full", status: "completed", conclusion: "failure" }] } }
  const gh = fakeGitHub({ jobs: failedJudge, verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }), 2: failed100 }, 200: { 2: pass200 } },
    runOverrides: { 100: { run_attempt: 2, updated_at: "2026-12-13T09:00:00Z" }, 200: { updated_at: "2026-12-12T14:00:00Z" } } })
  const result = await findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(result.found, null)
  assert.deepEqual(result.inspected.map((entry) => [entry.runId, entry.result]), [[100, "blocks reuse"]])
  assert.deepEqual([result.blocked?.runId, result.blocked?.attempt, result.blocked?.record], [100, 2, "verdict"])
  // Without the re-run, run 200 is the newest and is the source.
  const before = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, 200: { 2: pass200 } },
    runOverrides: { 100: { updated_at: "2026-12-11T14:00:00Z" }, 200: { updated_at: "2026-12-12T14:00:00Z" } } })
  assert.equal((await findSource({ get: before.get, fetchVerdict: before.fetchVerdict, candidate: prCandidate, candidateEntries: baseEntries })).found?.source.runId, 200)
})

test("a run active after the source's verdict stops the search, although the source run changed state later and is read first", async () => {
  // Run 100's verdict was uploaded at 2026-12-12T10:00Z, and another job of run 100 changed state at 2026-12-13T12:00Z (for
  // example a re-run of site-browser), so the search reads run 100 first. Run 200 reported failed tests of the same tree at
  // 2026-12-13T09:00Z, after run 100's verdict.
  const failed200 = { schemaVersion: 2, verdict: "fail", decision: "raw-invalid", runId: "200", attempt: "2", sha: hex("e"), tree: candidateTree,
    failedTests: [{ project: "desktop", file: "button.spec.ts", line: 250 }] }
  const search = ({ verdict200, activity200 = "2026-12-13T09:00:00Z" }) => {
    const gh = fakeGitHub({ uploaded: { 100: "2026-12-12T10:00:00Z" }, verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, 200: { 2: verdict200 } },
      runOverrides: { 100: { updated_at: "2026-12-13T12:00:00Z" }, 200: { updated_at: activity200 } } })
    return findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  }
  let result = await search({ verdict200: failed200 })
  assert.equal(result.found, null)
  assert.deepEqual(result.inspected.map((entry) => [entry.runId, entry.result]), [[100, "source (same-tree)"], [200, "blocks reuse"]])
  assert.deepEqual([result.blocked?.runId, result.blocked?.afterSource, result.blocked?.kind, result.blocked?.failedTests], [200, 100, "same-tree", 1])
  assert.equal(result.window.afterSource, 1)
  // A pass of run 200 after the source's verdict does not stop it.
  result = await search({ verdict200: rawPassVerdict({ runId: "200", attempt: "2", sha: hex("e") }) })
  assert.equal(result.found?.source.runId, 100)
  assert.deepEqual(result.inspected.map((entry) => [entry.runId, entry.result]), [[100, "source (same-tree)"], [200, "no other result after the source"]])
  // A run whose latest activity is before the source's verdict reported its result before the source's pass: it is not read.
  result = await search({ verdict200: failed200, activity200: "2026-12-12T09:00:00Z" })
  assert.equal(result.found?.source.runId, 100)
  assert.deepEqual(result.inspected.map((entry) => entry.runId), [100])
  assert.equal(result.window.afterSource, 0)
  // A verdict artifact without a creation time is not a source (the runs after it cannot be found).
  const gh = fakeGitHub({ uploaded: { 100: "unknown" }, verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) } } })
  result = await findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(result.found, null)
  assert.match(result.inspected.find((entry) => entry.runId === 100).reason, /verdict artifact of attempt 1 has no creation time/)
})

test("the search lists the runs created within the re-run limit and inspects those active in the retention window", async () => {
  // GitHub filters the list by the query's creation bound; this fake does the same.
  const listing = (runs) => (path) => {
    const bound = Date.parse(decodeURIComponent(/&created=([^&]+)/.exec(path)[1]).replace(/^>=/, ""))
    return listOf(runs.filter((run) => Date.parse(run.created_at) >= bound))
  }
  const failed300 = { schemaVersion: 2, verdict: "fail", decision: "raw-invalid", runId: "300", attempt: "2", sha: hex("a"), tree: candidateTree,
    failedTests: [{ project: "desktop", file: "button.spec.ts", line: 250 }] }
  const make = () => {
    const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, 300: { 2: failed300 } },
      jobs: { 300: { total_count: 1, jobs: [{ id: 1, name: "preview-full", status: "completed", conclusion: "failure" }] } } })
    // Run 300: a main push created 20 days before the search and re-run (attempt 2) the day before it; its lanes failed on
    // the tree of the candidate. Run 400: a main push created 25 days before the search, last active 9 days before it.
    gh.runs[300] = { ...gh.runs[100], id: 300, run_attempt: 2, created_at: "2026-11-24T03:00:00Z", updated_at: "2026-12-13T03:00:00Z" }
    gh.runs[400] = { ...gh.runs[100], id: 400, created_at: "2026-11-19T03:00:00Z", updated_at: "2026-12-05T03:00:00Z" }
    return gh
  }
  let gh = make()
  let get = async (path) => path.startsWith("/actions/workflows/quality.yml/runs?") ? listing([gh.runs[100], gh.runs[300], gh.runs[400]])(path) : gh.get(path)
  let result = await findSource({ get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  // The re-run's failure is read, and the older pass of run 100 is not reused.
  assert.equal(result.found, null)
  assert.deepEqual([result.blocked?.runId, result.blocked?.attempt, result.blocked?.kind], [300, 2, "same-tree"])
  assert.deepEqual([result.window.listed, result.window.outsideWindow], [3, 1])
  // Run 400 is listed, but its latest activity is before the retention window: it is not inspected, and no request reads it.
  assert.ok(!result.inspected.some((entry) => entry.runId === 400))
  assert.ok(!gh.calls.some((path) => path.startsWith("/actions/runs/400")), gh.calls.join(" "))
  // A run created 31 days before the search is outside the list: GitHub no longer accepts a re-run of it.
  gh = make()
  gh.runs[300].created_at = "2026-11-13T03:00:00Z"
  get = async (path) => path.startsWith("/actions/workflows/quality.yml/runs?") ? listing([gh.runs[100], gh.runs[300]])(path) : gh.get(path)
  result = await findSource({ get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(result.found?.source.runId, 100)
  assert.deepEqual([result.window.listed, result.window.outsideWindow], [1, 0])
})

test("a run that has not completed is never a source, but a result other than a pass that it reported stops the search", async () => {
  const failedRaw = { schemaVersion: 2, verdict: "fail", decision: "raw", runId: "200", attempt: "2", sha: hex("e"), tree: candidateTree,
    failedTests: [{ project: "webkit", file: "button.spec.ts", line: 250 }] }
  const pending = { 200: { total_count: 2, jobs: [{ id: 1, name: "preview-full-run1", status: "completed", conclusion: "success" },
    { id: 2, name: "preview-full-review", status: "waiting", conclusion: null }, { id: 3, name: "preview-full", status: "queued", conclusion: null }] } }
  pending[200].total_count = pending[200].jobs.length
  const base = { verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) } }, jobs: pending }
  // Run 200 waits for the review of its raw failure: its raw verdict stops the search.
  let gh = fakeGitHub({ ...base, rawVerdicts: { 200: { 2: failedRaw } }, runOverrides: { 200: { status: "waiting" } } })
  let result = await findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(result.inspected[0].reason, "run is not completed")
  assert.deepEqual([result.found, result.blocked?.record, result.blocked?.kind], [null, "raw-verdict", "same-tree"])
  // A re-run in progress whose attempt 1 judge failed with failed tests: the verdict of attempt 1 stops the search.
  gh = fakeGitHub({ ...base, verdicts: { ...base.verdicts, 200: { 1: { ...failedRaw, decision: "raw-invalid", attempt: "1" } } },
    runOverrides: { 200: { status: "in_progress" } } })
  result = await findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.deepEqual([result.blocked?.record, result.blocked?.attempt], ["verdict", 1])
  // A run in progress without a raw verdict yet, and a run whose raw verdict is a pass, do not stop it.
  for (const rawVerdicts of [{}, { 200: { 2: { ...failedRaw, verdict: "pass", reasons: [], failedTests: [] } } }]) {
    gh = fakeGitHub({ ...base, rawVerdicts, runOverrides: { 200: { status: "in_progress" } } })
    result = await findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
    assert.equal(result.found?.source.runId, 100)
  }
  assert.equal(runIdentityProblem({ ...gh.runs[200], status: "in_progress" }, candidate), "run is not completed")
  assert.equal(runIdentityProblem({ ...gh.runs[200], status: "in_progress" }, candidate, { completed: false }), null)
})

test("the search caches repeated requests, stops at its request budget, and is skipped when few requests remain", async () => withDir(async (dir) => {
  const repo = gitRepo()
  try {
    const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100", tree: repo.candidate.tree }) } },
      runOverrides: { 100: { head_commit: { tree_id: repo.candidate.tree } } } })
    const sent = []
    const get = async (path) => {
      sent.push(path)
      if (path === `/commits/${hex("a")}`) return { sha: hex("a"), commit: { tree: { sha: repo.candidate.tree } }, parents: [] }
      if (path.startsWith("/actions/workflows/")) return listOf([{ ...gh.runs[200], id: 300 }, gh.runs[100]])
      if (path.startsWith("/actions/runs/300/")) return gh.get(path.replace("/300/", "/200/"))
      return gh.get(path)
    }
    const env = { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: REPO, GITHUB_SHA: repo.candidate.sha, GITHUB_RUN_ID: "900", GITHUB_RUN_ATTEMPT: "1",
      GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main", ImageVersion: IMAGE, ImageOS: "ubuntu24" }
    const checkoutState = () => ({ head: repo.candidate.sha, tree: repo.candidate.tree, dirty: 0 })
    const limits = []
    const rateLimit = async () => { limits.push(1); return { limit: 1000, remaining: 900 - limits.length, reset: 1 } }
    const ok = await searchCommand({ dir, env, repo: repo.dir, deps: { get, fetchVerdict: gh.fetchVerdict, checkoutState, rateLimit } })
    assert.equal(ok.kind, "same-tree", ok.reasons.join("; "))
    assert.deepEqual(ok.rateLimit, { before: { limit: 1000, remaining: 899, reset: 1 }, after: { limit: 1000, remaining: 898, reset: 1 } })
    // Each distinct GET is sent once; the verdict download counts as one more request.
    assert.equal(new Set(sent).size, sent.length, sent.join(" "))
    assert.equal(ok.requests.used, sent.length + 1)
    assert.equal(ok.requests.limit, MAX_SEARCH_REQUESTS)
    // A budget smaller than the search needs ends it without a source, and keeps what it inspected.
    const small = await searchCommand({ dir, env, repo: repo.dir, deps: { get, fetchVerdict: gh.fetchVerdict, checkoutState, rateLimit, maxRequests: 3 } })
    assert.equal(small.kind, "none")
    assert.match(small.reasons.join(" "), /search stopped: request budget of 3 GitHub API requests reached/)
    assert.equal(small.requests.used, 3)
    // Fewer than MIN_RATE_REMAINING requests left: no request is sent.
    sent.length = 0
    const low = await searchCommand({ dir, env, repo: repo.dir, deps: { get, fetchVerdict: gh.fetchVerdict, checkoutState,
      rateLimit: async () => ({ limit: 1000, remaining: MIN_RATE_REMAINING - 1, reset: 1 }) } })
    assert.equal(low.kind, "none")
    assert.match(low.reasons.join(" "), new RegExp(`remaining ${MIN_RATE_REMAINING - 1} is below ${MIN_RATE_REMAINING}`))
    assert.deepEqual(sent, [])
    // searchRequests on its own: the cache returns copies, and the budget counts downloads.
    const requests = searchRequests(async () => ({ value: 1 }), 2)
    const first = await requests.get("/a")
    first.value = 2
    assert.deepEqual(await requests.get("/a"), { value: 1 })
    await requests.counted(async () => "zip")({})
    await assert.rejects(requests.get("/b"), (error) => error instanceof SearchBudgetError)
  } finally { rmSync(repo.dir, { recursive: true, force: true }) }
}))

test("summary text keeps each reason on one table row", () => {
  const markdown = proofMarkdown({ reuse: false, reasons: ["search error: Command failed: git cat-file\nfatal: bad object"], window: { since: "2026-12-07T03:00:00Z" },
    inspected: [{ runId: 1, attempt: 1, event: "push", result: "not used", reason: "error: a | b\r\nsecond line" }] })
  assert.match(markdown, /^Not reused: search error: Command failed: git cat-file fatal: bad object\. The browser lanes run in this attempt\.$/m)
  assert.match(markdown, /^\| 1 \| 1 \| push \| not used \| error: a \/ b second line \|$/m)
  assert.equal(summaryText("a\n\nb\rc"), "a b c")
})

test("a source whose verdict artifact expires soon is refused by the search; the judge needs it only unexpired", async () => {
  const now = new Date("2026-12-14T03:00:00Z")
  const verdicts = { 100: { 1: rawPassVerdict({ runId: "100" }) } }
  const check = (expiresAt, minRemainingMs, expired = false) => {
    const gh = fakeGitHub({ verdicts, expires: { 100: expiresAt } })
    const get = async (path) => {
      const value = await gh.get(path)
      if (/^\/actions\/runs\/100\/artifacts/.test(path)) for (const item of value.artifacts) if (item.name.endsWith("-verdict")) item.expired = expired
      return value
    }
    return verifySourceRun({ run: gh.runs[100], get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries, now, minRemainingMs })
  }
  const margin = SEARCH_EXPIRY_MARGIN_MS
  assert.equal(margin, 6 * 3_600_000)
  assert.equal((await check("2026-12-14T09:00:00Z", margin)).ok, true, "exactly the margin")
  const soon = await check("2026-12-14T08:59:59Z", margin)
  assert.equal(soon.ok, false)
  assert.match(soon.reason, /verdict artifact of attempt 1 expires at 2026-12-14T08:59:59Z, less than 6 h after 2026-12-14T03:00:00.000Z/)
  assert.equal((await check("2026-12-14T03:05:00Z", 0)).ok, true, "the judge accepts an artifact that has not expired")
  assert.equal((await check("2026-12-14T02:59:00Z", 0)).ok, false, "the judge refuses an expired artifact")
  assert.equal((await check("2026-12-18T00:00:00Z", 0, true)).ok, false, "an artifact marked expired")
  assert.match((await check("not a time", 0)).reason, /expires at not a time/)
  // findSource applies the margin.
  const gh = fakeGitHub({ verdicts, expires: { 100: "2026-12-14T05:00:00Z" } })
  const found = await findSource({ get: async (path) => path.startsWith("/actions/workflows") ? listOf([gh.runs[100]]) : gh.get(path),
    fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries, now })
  assert.equal(found.found, null)
  assert.match(found.inspected[0].reason, /expires at 2026-12-14T05:00:00Z/)
})

/** A repository with a source commit and a candidate that differs only in release metadata; mention: a lane input of both
 * commits mentions a release path. */
function gitRepo({ mention = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "flow-full-reuse-repo-"))
  const run = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim()
  run("init", "-q")
  run("config", "user.email", "test@example.invalid")
  run("config", "user.name", "test")
  const write = (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text) }
  write("preview/src/app.ts", mention ? "export const notes = \"registry/releases/manifest.json\"\n" : "export const app = 1\n")
  write("registry/components/ui/button.tsx", "export const Button = () => null\n")
  write("registry/releases/manifest.json", "{\"date\":\"2026-12-12\"}\n")
  write("registry/releases/v0.1.1-release-notes.md", "Released 2026-12-12\n")
  write("package.json", "{}\n")
  run("add", "-A")
  run("commit", "-q", "-m", "source")
  const source = { sha: run("rev-parse", "HEAD"), tree: run("rev-parse", "HEAD^{tree}") }
  write("registry/releases/manifest.json", "{\"date\":\"2026-12-14\"}\n")
  write("registry/releases/v0.1.1-release-notes.md", "Released 2026-12-14\n")
  run("commit", "-q", "-am", "candidate")
  const candidate = { sha: run("rev-parse", "HEAD"), tree: run("rev-parse", "HEAD^{tree}") }
  const blobs = Object.fromEntries(["registry/releases/manifest.json", "registry/releases/v0.1.1-release-notes.md"].map((path) => {
    const sha = run("rev-parse", `${source.sha}:${path}`)
    return [sha, { sha, encoding: "base64", content: Buffer.from(execFileSync("git", ["cat-file", "blob", sha], { cwd: dir })).toString("base64") }]
  }))
  return { dir, run, write, source, candidate, blobs }
}

test("the source tree is rebuilt from the candidate and the source blobs, and a wrong blob is refused", async () => {
  const repo = gitRepo()
  const work = mkdtempSync(join(tmpdir(), "flow-full-reuse-work-"))
  try {
    const differences = treeDifferences(parseLsTree(repo.run("ls-tree", "-r", "-z", "--full-tree", repo.source.tree)),
      parseLsTree(repo.run("ls-tree", "-r", "-z", "--full-tree", repo.candidate.tree)))
    assert.equal(classifyDifferences(differences).kind, "release-metadata")
    const get = async (path) => repo.blobs[path.replace("/git/blobs/", "")]
    const rebuilt = await rebuildSourceTree({ repo: repo.dir, candidateTree: repo.candidate.tree, differences, get, dir: work })
    assert.equal(rebuilt.tree, repo.source.tree)
    assert.equal(readFileSync(join(work, "source-files/registry/releases/manifest.json"), "utf8"), "{\"date\":\"2026-12-12\"}\n")
    // A blob whose bytes do not hash to the listed object ID.
    const sha = differences[0].source.sha
    const forged = async () => ({ sha, encoding: "base64", content: Buffer.from("{\"date\":\"2030-01-01\"}\n").toString("base64") })
    await assert.rejects(rebuildSourceTree({ repo: repo.dir, candidateTree: repo.candidate.tree, differences, get: forged, dir: join(work, "x") }), /hashes to/)
    // A product path is never rebuilt as release metadata.
    await assert.rejects(rebuildSourceTree({ repo: repo.dir, candidateTree: repo.candidate.tree, get,
      differences: [{ path: "preview/src/app.ts", source: entry(hex("1")), candidate: entry(hex("2")) }], dir: join(work, "y") }), /not release metadata/)

    // The build comparison builds the candidate, then the source files over the checkout, and restores the checkout.
    const copyBuild = (include) => (outDir) => {
      rmSync(outDir, { recursive: true, force: true })
      mkdirSync(outDir, { recursive: true })
      for (const path of include) if (existsSync(join(repo.dir, path))) cpSync(join(repo.dir, path), join(outDir, path), { recursive: true })
      return buildDigest(outDir)
    }
    const equal = compareBuilds({ repo: repo.dir, dir: work, files: rebuilt.files, build: copyBuild(["preview"]) })
    assert.equal(equal.equal, true)
    assert.equal(repo.run("status", "--porcelain", "--untracked-files=all"), "")
    const reached = compareBuilds({ repo: repo.dir, dir: work, files: rebuilt.files, build: copyBuild(["preview", "registry/releases"]) })
    assert.equal(reached.equal, false, "a build that contains the release files differs")
    assert.equal(repo.run("status", "--porcelain", "--untracked-files=all"), "")
    repo.write("preview/src/extra.ts", "dirty\n")
    assert.throws(() => compareBuilds({ repo: repo.dir, dir: work, files: rebuilt.files, build: copyBuild(["preview"]) }), /not clean before/)
  } finally {
    rmSync(repo.dir, { recursive: true, force: true })
    rmSync(work, { recursive: true, force: true })
  }
})

test("the release reference scan finds a lane input that mentions a release path", () => {
  const repo = gitRepo()
  try {
    assert.deepEqual(scanReleaseReferences(repo.dir).matches, [])
    assert.equal(scanReleaseReferences(repo.dir).files, 3)
    for (const text of ["import m from '../../registry/releases/manifest.json'", "readFileSync(join(root, \"releases\", name))",
      "const notes = 'v0.1.1-release-notes.md'"]) {
      repo.write("preview/tests/reads.spec.ts", `${text}\n`)
      repo.run("add", "-A")
      assert.equal(scanReleaseReferences(repo.dir).matches.length, 1, text)
    }
    // A release path in a file the lanes do not read is not a match.
    repo.run("rm", "-q", "-f", "preview/tests/reads.spec.ts")
    repo.write("scripts/registry/build.mjs", "readFileSync('registry/releases/manifest.json')\n")
    repo.run("add", "-A")
    assert.deepEqual(scanReleaseReferences(repo.dir).matches, [])
  } finally { rmSync(repo.dir, { recursive: true, force: true }) }
})

test("the repository's lane inputs do not mention a release path", () => {
  // fileURLToPath decodes the path (a checkout path with a space or a non-ASCII character); URL.pathname keeps %20.
  const scan = scanReleaseReferences(fileURLToPath(new URL("../..", import.meta.url)))
  // A lane input that mentions a release path makes every release-metadata reuse refuse (the search's reference scan).
  // Change that input, or accept that release metadata changes always run the browser lanes and change this test
  // (docs/quality/ci-verification.md, the reference scan).
  assert.deepEqual(scan.matches, [], "a lane input mentions a release path, so release metadata changes can never reuse a full result")
  assert.ok(scan.files > 100)
})

function withDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), "flow-full-reuse-decide-"))
  try { return fn(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

test("decide reuses only a same-tree source or release metadata with equal builds, and records why not", () => withDir((dir) => {
  const search = { schema: 1, kind: "same-tree", reasons: [], candidate, inspected: [{ runId: 100 }], window: { since: "2026-12-07" },
    source: { runId: 100, imageVersion: IMAGE, verdictArtifact: { id: 1, digest: "d", attempt: 1 }, verdict: { tree: candidateTree, sha: hex("a"), decision: "raw-pass" } },
    comparison: { kind: "same-tree", differences: [] } }
  const outputs = join(dir, "outputs.txt")
  const decide = (value, builds) => {
    writeFileSync(join(dir, "search.json"), JSON.stringify(value))
    rmSync(join(dir, "builds.json"), { force: true })
    if (builds) writeFileSync(join(dir, "builds.json"), JSON.stringify(builds))
    writeFileSync(outputs, "")
    return decideCommand({ dir, env: { GITHUB_OUTPUT: outputs } })
  }
  assert.equal(decide(search).reuse, true)
  // The step outputs name the source run and the attempt of its verdict, which quality-summary records.
  assert.equal(readFileSync(outputs, "utf8"), "reuse=true\nsource_run=100\nsource_attempt=1\n")
  const release = { ...search, kind: "release-metadata", comparison: { kind: "release-metadata", differences: [{ path: "registry/releases/manifest.json" }],
    rebuiltTree: candidateTree, scan: { files: 3, matches: [] }, sourceFiles: [] } }
  const builds = (a, b) => ({ candidate: { sha256: a }, source: { sha256: b }, equal: a === b })
  assert.equal(decide(release, builds("1".repeat(64), "1".repeat(64))).reuse, true)
  assert.equal(JSON.parse(readFileSync(join(dir, "proof.json"), "utf8")).comparison.sourceFiles, undefined)
  const unequal = decide(release, builds("1".repeat(64), "2".repeat(64)))
  assert.equal(unequal.reuse, false)
  assert.match(unequal.reasons.join(" "), /Preview builds are not shown equal/)
  assert.equal(decide(release).reuse, false, "missing builds.json")
  assert.equal(decide({ ...search, kind: "none", reasons: ["no source"] }).reuse, false)
  assert.equal(readFileSync(outputs, "utf8"), "reuse=false\n")
  writeFileSync(join(dir, "search.json"), "not json")
  assert.equal(decideCommand({ dir, env: {} }).reuse, false)
}))

test("search does not reuse on a re-run attempt or without a runner image", async () => withDir(async (dir) => {
  const env = { GITHUB_REPOSITORY: REPO, GITHUB_SHA: hex("9"), GITHUB_RUN_ID: "900", GITHUB_RUN_ATTEMPT: "2", ImageVersion: IMAGE, ImageOS: "ubuntu24" }
  const checkoutState = () => ({ head: hex("9"), tree: candidateTree, dirty: 0 })
  const get = async () => { throw new Error("no API call is expected") }
  const second = await searchCommand({ dir, env, deps: { checkoutState, get } })
  assert.equal(second.kind, "none")
  assert.match(second.reasons[0], /attempt 2: reuse is attempted only on attempt 1/)
  const noImage = await searchCommand({ dir, env: { ...env, GITHUB_RUN_ATTEMPT: "1", ImageVersion: "" }, deps: { checkoutState, get } })
  assert.match(noImage.reasons[0], /runner image version is not known/)
  const dirty = await searchCommand({ dir, env: { ...env, GITHUB_RUN_ATTEMPT: "1" }, deps: { checkoutState: () => ({ ...checkoutState(), dirty: 1 }), get } })
  assert.match(dirty.reasons[0], /search error: reuse checkout or run identity is invalid/)
  assert.throws(() => candidateOf({ ...env, GITHUB_SHA: hex("8") }, checkoutState()), /invalid/)
}))

test("the rebuild of a release-metadata source has its own requests beyond the search budget", async () => withDir(async (dir) => {
  const repo = gitRepo()
  try {
    const apiTree = (tree) => ({ sha: tree, truncated: false, tree: repo.run("ls-tree", "-r", "--full-tree", tree).split("\n").map((line) => {
      const [meta, path] = line.split("\t")
      const [mode, type, sha] = meta.split(" ")
      return { path, mode, type, sha }
    }) })
    const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100", tree: repo.source.tree }) } },
      runOverrides: { 100: { head_commit: { tree_id: repo.source.tree } } } })
    const get = async (path) => {
      if (path === `/commits/${hex("a")}`) return { sha: hex("a"), commit: { tree: { sha: repo.source.tree } }, parents: [] }
      if (path === `/git/trees/${repo.source.tree}?recursive=1`) return apiTree(repo.source.tree)
      if (path.startsWith("/git/blobs/")) return repo.blobs[path.replace("/git/blobs/", "")]
      if (path.startsWith("/actions/workflows/")) return listOf([gh.runs[100]])
      return gh.get(path)
    }
    const env = { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: REPO, GITHUB_SHA: repo.candidate.sha, GITHUB_RUN_ID: "900", GITHUB_RUN_ATTEMPT: "1",
      GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main", ImageVersion: IMAGE, ImageOS: "ubuntu24" }
    const deps = { get, fetchVerdict: gh.fetchVerdict, checkoutState: () => ({ head: repo.candidate.sha, tree: repo.candidate.tree, dirty: 0 }) }
    const full = await searchCommand({ dir, env, repo: repo.dir, deps })
    assert.equal(full.kind, "release-metadata", full.reasons.join("; "))
    const blobs = full.comparison.differences.length
    assert.equal(blobs, 2)
    // A budget that only finding the source uses up: the two blob requests of the rebuild are added, and the source is kept.
    const exact = await searchCommand({ dir, env, repo: repo.dir, deps: { ...deps, maxRequests: full.requests.used - blobs } })
    assert.equal(exact.kind, "release-metadata", exact.reasons.join("; "))
    assert.deepEqual([exact.requests.used, exact.requests.limit], [full.requests.used, full.requests.used])
  } finally { rmSync(repo.dir, { recursive: true, force: true }) }
}))

test("a search error after a source was found keeps the source and the runs inspected in search.json", async () => withDir(async (dir) => {
  const repo = gitRepo()
  try {
    const apiTree = (tree) => ({ sha: tree, truncated: false, tree: repo.run("ls-tree", "-r", "--full-tree", tree).split("\n").map((line) => {
      const [meta, path] = line.split("\t")
      const [mode, type, sha] = meta.split(" ")
      return { path, mode, type, sha }
    }) })
    const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100", tree: repo.source.tree }) } },
      runOverrides: { 100: { head_commit: { tree_id: repo.source.tree } } } })
    const get = async (path) => {
      if (path === `/commits/${hex("a")}`) return { sha: hex("a"), commit: { tree: { sha: repo.source.tree } }, parents: [] }
      if (path === `/git/trees/${repo.source.tree}?recursive=1`) return apiTree(repo.source.tree)
      if (path.startsWith("/git/blobs/")) throw new Error("GitHub API GET /git/blobs: HTTP 502")
      if (path.startsWith("/actions/workflows/")) return listOf([gh.runs[100]])
      return gh.get(path)
    }
    const env = { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: REPO, GITHUB_SHA: repo.candidate.sha, GITHUB_RUN_ID: "900", GITHUB_RUN_ATTEMPT: "1",
      GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main", ImageVersion: IMAGE, ImageOS: "ubuntu24" }
    const search = await searchCommand({ dir, env, repo: repo.dir, deps: { get, fetchVerdict: gh.fetchVerdict,
      checkoutState: () => ({ head: repo.candidate.sha, tree: repo.candidate.tree, dirty: 0 }), now: new Date("2026-12-14T03:00:00Z") } })
    assert.equal(search.kind, "none")
    assert.match(search.reasons.join(" "), /search error: GitHub API GET \/git\/blobs: HTTP 502/)
    assert.equal(search.source.runId, 100, "the source that was found is recorded")
    assert.equal(search.comparison.kind, "release-metadata")
    assert.deepEqual(search.inspected.map((entry) => [entry.runId, entry.result]), [[100, "source (release-metadata)"]])
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "search.json"), "utf8")).inspected, search.inspected)
    const proof = decideCommand({ dir, env: {} })
    assert.equal(proof.reuse, false)
    assert.equal(proof.inspected.length, 1)
  } finally { rmSync(repo.dir, { recursive: true, force: true }) }
}))

test("the reuse judge requires the reuse needs, this attempt's proof and a source that still qualifies", async () => withDir(async (dir) => {
  const needs = { plan: { result: "success", outputs: { full: "true", date_only: "" } }, static: { result: "success" },
    "preview-full-reuse": { result: "success", outputs: { reuse: "true", proof_attempt: "1" } },
    "preview-full-run1": { result: "skipped" }, "preview-full-review": { result: "skipped" } }
  assert.deepEqual(reuseNeedsProblems(needs), [])
  for (const [change, problem] of [
    [(n) => { n["preview-full-run1"].result = "success" }, /preview-full-run1 is success/],
    [(n) => { n["preview-full-reuse"].outputs.reuse = "false" }, /did not decide a reuse/],
    [(n) => { n.plan.outputs.date_only = "true" }, /ordinary full run/],
    [(n) => { n.static.result = "failure" }, /static/],
  ]) {
    const copy = structuredClone(needs)
    change(copy)
    assert.match(reuseNeedsProblems(copy).join("; "), problem)
  }
  const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) } } })
  const source = await verifySourceRun({ run: gh.runs[100], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  const proof = { schema: 1, reuse: true, kind: "same-tree", reasons: [], candidate: { ...candidate, attempt: "1" }, source: source.source,
    comparison: { kind: "same-tree", differences: [], builds: null }, inspected: [] }
  const env = { GITHUB_TOKEN: "t", NEEDS_JSON: JSON.stringify(needs), GITHUB_REPOSITORY: REPO, GITHUB_SHA: hex("9"), GITHUB_RUN_ID: "900",
    GITHUB_RUN_ATTEMPT: "1", GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main", ImageVersion: IMAGE }
  const repo = gitRepo()
  try {
    const deps = (proofValue) => ({ get: gh.get, fetchVerdict: gh.fetchVerdict, checkoutIdentity: async () => ({ metadataSha: hex("9"), pullRequestMerge: null }),
      checkoutState: () => ({ head: hex("9"), tree: candidateTree, dirty: 0 }),
      fetchProof: async (args) => {
        assert.equal(args.prefix, "preview-reuse")
        assert.equal(args.attempt, "1")
        return { id: 77, name: "preview-reuse-900-1-proof", digest: `sha256:${"7".repeat(64)}`, content: JSON.stringify(proofValue) }
      } })
    // localTreeEntries reads the candidate tree from the repository; use a repository whose HEAD tree is the fake candidate.
    const judge = (proofValue, extraEnv = {}) => judgeCommand({ dir, env: { ...env, ...extraEnv }, repo: repo.dir, deps: deps(proofValue) })
    // The fake tree hex("b") is not in the test repository, so the judge fails reading it; the same-tree path is checked
    // with the repository's own tree below.
    const failed = await judge(proof)
    assert.equal(failed.verdict, "fail")
    // The failed judgement records the tree of the checkout, so that a later search relates this failure to its inputs.
    assert.deepEqual([failed.tree, failed.sha, failed.repository], [candidateTree, hex("9"), REPO])
    assert.equal(JSON.parse(readFileSync(join(dir, "verdict.json"), "utf8")).tree, candidateTree)
    // A checkout that is not the run's commit, or has changes, gives no tree.
    for (const state of [{ head: hex("8"), tree: candidateTree, dirty: 0 }, { head: hex("9"), tree: candidateTree, dirty: 1 }]) {
      const unknown = await judgeCommand({ dir, env, repo: repo.dir, deps: { ...deps(proof), checkoutState: () => state } })
      assert.deepEqual([unknown.verdict, unknown.tree], ["fail", null])
    }
    const realTree = repo.candidate.tree
    const realEntries = parseLsTree(repo.run("ls-tree", "-r", "-z", "--full-tree", realTree))
    const realCandidate = { ...candidate, tree: realTree }
    const realGh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100", tree: realTree }) } }, runOverrides: { 100: { head_commit: { tree_id: realTree } } } })
    const realGet = async (path) => path === `/commits/${hex("a")}` ? { sha: hex("a"), commit: { tree: { sha: realTree } }, parents: [] } : realGh.get(path)
    const realSource = await verifySourceRun({ run: realGh.runs[100], get: realGet, fetchVerdict: realGh.fetchVerdict, candidate: realCandidate, candidateEntries: realEntries })
    assert.equal(realSource.ok, true, realSource.reason)
    const realProof = { ...proof, candidate: { ...realCandidate, attempt: "1" }, source: realSource.source }
    const realDeps = (proofValue) => ({ ...deps(proofValue), get: realGet, fetchVerdict: realGh.fetchVerdict,
      checkoutState: () => ({ head: hex("9"), tree: realTree, dirty: 0 }) })
    const passed = await judgeCommand({ dir, env, repo: repo.dir, deps: realDeps(realProof) })
    assert.equal(passed.verdict, "pass", JSON.stringify(passed.reasons))
    assert.equal(passed.decision, "reused-full")
    assert.equal(passed.source.runId, 100)
    assert.equal(passed.proofArtifact.id, 77)
    assert.equal(JSON.parse(readFileSync(join(dir, "verdict.json"), "utf8")).decision, "reused-full")
    // The judge records the checkout identity's pullRequestMerge, as preview-full does: null for a main push, and the
    // tested merge commit, marked superseded when the PR's merge commit was replaced, for a pull request run.
    assert.equal(passed.pullRequestMerge, null)
    const superseded = { mergeCommit: hex("9"), tree: realTree, testedBase: hex("5"), head: hex("c"), prBase: hex("5"), currentMergeCommit: hex("d"), superseded: true }
    let identityArgs
    const recorded = await judgeCommand({ dir, env, repo: repo.dir, deps: { ...realDeps(realProof),
      checkoutIdentity: async (args) => { identityArgs = args; return { metadataSha: hex("c"), pullRequestMerge: superseded } } } })
    assert.equal(recorded.verdict, "pass", JSON.stringify(recorded.reasons))
    assert.deepEqual(recorded.pullRequestMerge, superseded)
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "verdict.json"), "utf8")).pullRequestMerge, superseded)
    assert.deepEqual([identityArgs.env, identityArgs.checkout.tree], [env, realTree])
    for (const [name, change, reason] of [
      ["proof for another tree", (p) => { p.candidate.tree = hex("4") }, /does not decide a reuse for this run/],
      ["proof for another attempt", (p) => { p.candidate.attempt = "2" }, /does not decide a reuse for this run/],
      ["proof without reuse", (p) => { p.reuse = false }, /does not decide a reuse for this run/],
      ["source verdict artifact replaced", (p) => { p.source.verdictArtifact.digest = `sha256:${"1".repeat(64)}` }, /differ from the proof/],
      ["source run with another image", (p) => { p.candidate.image.version = "20261207.1.1" }, /no longer qualifies: runner image/],
      ["proof without the source attempt", (p) => { delete p.source.runAttempt }, /does not decide a reuse for this run/],
    ]) {
      const changed = structuredClone(realProof)
      change(changed)
      const result = await judgeCommand({ dir, env, repo: repo.dir, deps: realDeps(changed) })
      assert.equal(result.verdict, "fail", name)
      assert.match(result.reasons.join(" "), reason, name)
    }
    const ran = await judgeCommand({ dir, env: { ...env, NEEDS_JSON: JSON.stringify({ ...needs, "preview-full-run1": { result: "success" } }) },
      repo: repo.dir, deps: realDeps(realProof) })
    assert.equal(ran.verdict, "fail")
    // A re-run of the source run after the search: its latest attempt (2) is in progress. The judge reads the attempt of
    // the proof (1), which is unchanged, and does not read the run's latest attempt.
    Object.assign(realGh.runs[100], { status: "in_progress", run_attempt: 2 })
    const rerun = await judgeCommand({ dir, env, repo: repo.dir, deps: realDeps(realProof) })
    assert.equal(rerun.verdict, "pass", JSON.stringify(rerun.reasons))
    assert.equal(rerun.source.verdictArtifact.attempt, 1)
    assert.ok(!realGh.calls.includes("/actions/runs/100"), "the judge does not read the latest attempt")
    assert.ok(realGh.calls.includes("/actions/runs/100/attempts/1"))
    // GitHub answering with another attempt is refused.
    const other = await judgeCommand({ dir, env, repo: repo.dir, deps: { ...realDeps(realProof),
      get: async (path) => path === "/actions/runs/100/attempts/1" ? { ...realGh.runs[100], run_attempt: 2, status: "completed" } : realGet(path) } })
    assert.equal(other.verdict, "fail")
    assert.match(other.reasons.join(" "), /another run or attempt for source run 100 attempt 1/)
  } finally { rmSync(repo.dir, { recursive: true, force: true }) }
}))

// The search checks the runs active after the source's verdict only up to its own time. The judge checks them again:
// preview-full runs minutes later in the same attempt, or days later after "Re-run failed jobs" (the needs keep
// proof_attempt 1). A run that reported a failure for these lane inputs after the source's verdict stops the reuse; a run
// whose latest activity is before that verdict, and this run's own earlier judgement, do not.
test("the reuse judge stops the reuse when a run active after the source's verdict reported a failure for these lane inputs", async () => withDir(async (dir) => {
  const needs = { plan: { result: "success", outputs: { full: "true", date_only: "" } }, static: { result: "success" },
    "preview-full-reuse": { result: "success", outputs: { reuse: "true", proof_attempt: "1" } },
    "preview-full-run1": { result: "skipped" }, "preview-full-review": { result: "skipped" } }
  const repo = gitRepo()
  try {
    const tree = repo.candidate.tree
    const entries = parseLsTree(repo.run("ls-tree", "-r", "-z", "--full-tree", tree))
    // Run 100 (main push) is the source; run 200 (pull request) is created after its verdict (2026-12-11T13:00:00Z).
    const verdicts = { 100: { 1: rawPassVerdict({ runId: "100", tree }) } }
    const gh = fakeGitHub({ verdicts, runOverrides: { 100: { head_commit: { tree_id: tree } } } })
    const get = async (path) => path === `/commits/${hex("a")}` ? { sha: hex("a"), commit: { tree: { sha: tree } }, parents: [] } : gh.get(path)
    const base = { ...candidate, tree }
    const source = await verifySourceRun({ run: gh.runs[100], get, fetchVerdict: gh.fetchVerdict, candidate: base, candidateEntries: entries })
    assert.equal(source.ok, true, source.reason)
    mkdirSync(dir, { recursive: true })
    const summaryFile = join(dir, "summary.md")
    const judge = (runId, attempt = "1", getRuns = get, fetchDeps = { fetchVerdict: gh.fetchVerdict }) => {
      const proof = { schema: 1, reuse: true, kind: "same-tree", reasons: [], candidate: { ...base, runId, attempt: "1" }, source: source.source,
        comparison: { kind: "same-tree", differences: [], builds: null }, inspected: [{ runId: 100, attempt: 1, event: "push", result: "source (same-tree)" }],
        window: { since: "2026-12-07T03:00:00Z", listedSince: "2026-11-14T03:00:00Z" } }
      const env = { GITHUB_TOKEN: "t", NEEDS_JSON: JSON.stringify(needs), GITHUB_REPOSITORY: REPO, GITHUB_SHA: hex("9"), GITHUB_RUN_ID: runId,
        GITHUB_RUN_ATTEMPT: attempt, GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main", ImageVersion: IMAGE, GITHUB_STEP_SUMMARY: summaryFile }
      writeFileSync(summaryFile, "")
      return judgeCommand({ dir, env, repo: repo.dir, deps: { get: getRuns, ...fetchDeps, checkoutIdentity: async () => ({ metadataSha: hex("9"), pullRequestMerge: null }),
        checkoutState: () => ({ head: hex("9"), tree, dirty: 0 }),
        fetchProof: async () => ({ id: 77, name: `preview-reuse-${runId}-1-proof`, digest: `sha256:${"7".repeat(64)}`, content: JSON.stringify(proof) }) } })
    }
    // Run 200 reported failed tests of the same tree after the source's verdict (attempt 2). This run's preview-full is
    // judged again in its attempt 2 ("Re-run failed jobs").
    verdicts[200] = { 2: { schemaVersion: 2, verdict: "fail", decision: "raw-invalid", runId: "200", attempt: "2", sha: hex("e"), tree,
      failedTests: [{ project: "desktop", file: "overlays.spec.ts", line: 2114 }], reasons: [], rawReasons: [] } }
    const failed = await judge("900", "2")
    assert.equal(failed.verdict, "fail")
    assert.match(failed.reasons.join(" "), /run 200 was active after the verdict of source run 100 and reported a result other than a pass for these lane inputs \(verdict of attempt 2: fail\/raw-invalid, 1 failed test\(s\), same-tree\)/)
    // Without that record: the judge passes and records the runs it checked again (100 and 200) and the search's runs.
    const record = verdicts[200]
    delete verdicts[200]
    const passed = await judge("900")
    assert.equal(passed.verdict, "pass", JSON.stringify(passed.reasons))
    assert.deepEqual([passed.afterSource.since, passed.afterSource.runsChecked], ["2026-12-11T13:00:00Z", 2])
    assert.deepEqual(passed.search.inspected.map((entry) => entry.runId), [100])
    // The job summary shows the runs the search inspected (from the proof) and the judge's own check.
    const shown = readFileSync(summaryFile, "utf8")
    assert.match(shown, /Candidates inspected: 1 \(active since 2026-12-07T03:00:00Z, created since 2026-11-14T03:00:00Z\)\./)
    assert.match(shown, /\| 100 \| 1 \| push \| source \(same-tree\) \|/)
    assert.match(shown, /The judge checked again 2 run\(s\) active since the source's verdict \(2026-12-11T13:00:00Z\)/)
    // A run list that is not complete in two readings: the runs after the source cannot be checked, and the judge fails.
    const incomplete = await judge("900", "1", async (path, options) => !path.startsWith("/actions/workflows/quality.yml/runs?") ? get(path, options)
      : /&page=\d+$/.test(path) ? { total_count: 3, workflow_runs: [] } : { ...(await get(path, options)), total_count: 3 })
    assert.equal(incomplete.verdict, "fail")
    assert.match(incomplete.reasons.join(" "), /runs active after the source's verdict cannot be checked: the Quality run list is incomplete: 2 of 3 runs listed in 2 page\(s\), read 2 times/)
    // A source without the creation time of its verdict artifact is refused (verifySourceRun refuses it before the judge
    // reaches this check).
    await assert.rejects(failureAfterSource({ get, fetchVerdict: gh.fetchVerdict, candidate: base, candidateEntries: entries,
      source: { ...source.source, verdictArtifact: { ...source.source.verdictArtifact, createdAt: undefined } } }), /has no creation time/)
    verdicts[200] = record
    // The same record of a run whose latest activity is before the source's verdict does not stop the reuse.
    Object.assign(gh.runs[200], { created_at: "2026-12-10T13:00:00Z", updated_at: "2026-12-10T13:00:00Z" })
    const before = await judge("900")
    assert.equal(before.verdict, "pass", JSON.stringify(before.reasons))
    assert.equal(before.afterSource.runsChecked, 1)
    // This run's own earlier judgement (run 200 judged again after "Re-run failed jobs") is not another result.
    Object.assign(gh.runs[200], { created_at: "2026-12-12T13:00:00Z", updated_at: "2026-12-13T13:00:00Z" })
    const own = await judge("200", "3")
    assert.equal(own.verdict, "pass", JSON.stringify(own.reasons))
    assert.equal(own.afterSource.runsChecked, 1)
    // Another run's reuse judge that failed (here with an error of the GitHub API) ran no lane: it does not stop the reuse.
    verdicts[200] = { 2: { schemaVersion: 2, verdict: "fail", decision: "reused-full", reasons: ["GitHub API returned HTTP 502"], runId: "200",
      attempt: "2", sha: hex("e"), tree } }
    const otherReuse = await judge("900")
    assert.equal(otherReuse.verdict, "pass", JSON.stringify(otherReuse.reasons))
    assert.equal(otherReuse.afterSource.runsChecked, 2)
    // The judge's check reads verdicts with its own counted, cached get: the artifact list that the verdict reader reads
    // (verifiedArtifact) is the one failureOnSameInputs read already, so it is sent once and counted.
    verdicts[200] = { 2: { ...rawPassVerdict({ runId: "200", attempt: "2", sha: hex("e"), tree }) } }
    const listings = () => gh.calls.filter((path) => path === "/actions/runs/200/artifacts?per_page=100").length
    const sent = listings()
    const reader = ({ get: through }) => async (args) => { await through(`/actions/runs/${args.runId}/artifacts?per_page=100`); return gh.fetchVerdict(args) }
    const counted = await judge("900", "1", get, { verdictFetcher: reader })
    assert.equal(counted.verdict, "pass", JSON.stringify(counted.reasons))
    assert.equal(listings() - sent, 1)
    // The run list (1 page), and for runs 100 and 200 the artifact list and the verdict download.
    assert.equal(counted.afterSource.requests, 5)
  } finally { rmSync(repo.dir, { recursive: true, force: true }) }
}))

const workflow = readFileSync(new URL("../../.github/workflows/quality.yml", import.meta.url), "utf8")
const jobBlock = (name) => {
  const match = new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^  [a-z0-9-]+:\\n|^  # |(?![\\s\\S]))`, "m").exec(workflow)
  assert.ok(match, `job ${name} is missing`)
  return match[1]
}

test("the search's requests end at least 2 minutes before the search step's limit, and decide and the upload then run", () => {
  const reuse = jobBlock("preview-full-reuse")
  // The lines of the search step, up to the next step ("      - ").
  const step = /id: search\n(?:(?! {6}- ).*\n)*? {8}timeout-minutes: (\d+)\n/.exec(reuse)
  assert.ok(step, "the search step has a timeout-minutes")
  assert.ok(SEARCH_TIME_LIMIT_MS + 120_000 <= Number(step[1]) * 60_000, `${SEARCH_TIME_LIMIT_MS} ms and ${step[1]} min`)
  assert.match(reuse, /id: decide\n\s+if: steps\.search\.outcome == 'success'\n/)
  assert.match(reuse, /id: upload\n\s+if: \$\{\{ always\(\) && steps\.decide\.outcome == 'success' \}\}\n/)
  assert.match(reuse, /\$\{\{ runner\.temp \}\}\/preview-full-reuse\/proof\.json\n\s+\$\{\{ runner\.temp \}\}\/preview-full-reuse\/search\.json\n/)
})

test("Quality skips the browser lanes only when the reuse job decided a reuse with an uploaded proof", () => {
  const reuse = jobBlock("preview-full-reuse")
  assert.match(reuse, /^    needs: plan$/m)
  assert.match(reuse, /if: \$\{\{ needs\.plan\.outputs\.full == 'true' && needs\.plan\.outputs\.date_only != 'true' \}\}/)
  assert.match(reuse, /reuse: \$\{\{ steps\.ready\.outputs\.reuse \|\| 'false' \}\}/)
  for (const id of ["search", "install", "builds", "decide", "upload"]) assert.match(reuse, new RegExp(`id: ${id}\\n(?:.*\\n)*?\\s+continue-on-error: true`), id)
  assert.match(reuse, /id: install\n\s+if: steps\.search\.outputs\.kind == 'release-metadata'/)
  // npm ci runs only for release metadata: an npm cache would make the post step of setup-node save a cache directory
  // that does not exist on a cache miss without npm ci, and so could fail the job after ready set reuse=true.
  assert.match(reuse, /uses: actions\/setup-node@[0-9a-f]{40} # v[\d.]+\n\s+with:\n\s+node-version-file: \.node-version\n\s+- name: Search /)
  assert.doesNotMatch(reuse, /^\s+cache:/m, "the reuse job does not use the npm cache of setup-node")
  assert.match(reuse, /name: preview-reuse-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}-proof/)
  assert.match(reuse, /id: ready\n\s+if: steps\.decide\.outputs\.reuse == 'true' && steps\.upload\.outcome == 'success'/)
  // The job outputs name the source run and the attempt of its verdict (decide's outputs, passed on by ready only with
  // reuse=true), and quality-summary records them.
  assert.match(reuse, /source_run: \$\{\{ steps\.ready\.outputs\.source_run \}\}\n\s+source_attempt: \$\{\{ steps\.ready\.outputs\.source_attempt \}\}\n/)
  assert.match(reuse, new RegExp("id: ready\\n.*\\n\\s+env:\\n\\s+SOURCE_RUN: \\$\\{\\{ steps\\.decide\\.outputs\\.source_run \\}\\}\\n" +
    "\\s+SOURCE_ATTEMPT: \\$\\{\\{ steps\\.decide\\.outputs\\.source_attempt \\}\\}\\n\\s+run: printf 'reuse=true\\\\nproof_attempt=%s\\\\n" +
    "source_run=%s\\\\nsource_attempt=%s\\\\n' \"\\$GITHUB_RUN_ATTEMPT\" \"\\$SOURCE_RUN\" \"\\$SOURCE_ATTEMPT\" >> \"\\$GITHUB_OUTPUT\""))
  // Only a successful reuse job with reuse=true skips the lanes; a failed or cancelled reuse job leaves them to run.
  const reused = "!(needs.preview-full-reuse.result == 'success' && needs.preview-full-reuse.outputs.reuse == 'true')"
  const quoted = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  assert.match(jobBlock("preview-full-lane"), new RegExp(quoted("needs: [plan, static, preview-full-reuse]\n    if: ${{ !cancelled() && " +
    "needs.plan.result == 'success' && needs.static.result == 'success' && needs.plan.outputs.full == 'true' && " +
    `needs.plan.outputs.date_only != 'true' && ${reused} }}`)))
  assert.match(jobBlock("preview-full-run1"), new RegExp(quoted(`always() && needs.plan.outputs.date_only != 'true' && ${reused} &&`)))
  assert.doesNotMatch(workflow, /needs\.preview-full-reuse\.outputs\.reuse [!=]= 'true'(?! *\))/, "every use of the output also checks the job result")
  // The step limits stay below the job limit, so a slow step ends as reuse=false and not as a failed job.
  const jobLimit = Number(/^    timeout-minutes: (\d+)$/m.exec(reuse)[1])
  const stepLimits = [...reuse.matchAll(/^        timeout-minutes: (\d+)$/gm)].map((match) => Number(match[1]))
  assert.deepEqual(stepLimits, [6, 5, 5, 2, 2])
  // A failure of the job itself does not fail the run; the browser lanes then decide it.
  assert.match(reuse, /^    timeout-minutes: 25\n    continue-on-error: true$/m)
  assert.ok(stepLimits.reduce((a, b) => a + b, 0) + 5 <= jobLimit, `${stepLimits} and 5 minutes of setup exceed ${jobLimit}`)
  const judge = jobBlock("preview-full")
  assert.match(judge, /needs: \[plan, static, preview-full-reuse, preview-full-run1, preview-full-review\]/)
  assert.match(judge, new RegExp(quoted(`name: Judge the run\n        if: \${{ always() && needs.plan.outputs.date_only != 'true' && ${reused} }}`)))
  assert.match(judge, new RegExp(quoted("name: Judge the reused full result\n        if: ${{ always() && (needs.preview-full-reuse.result == 'success' && " +
    "needs.preview-full-reuse.outputs.reuse == 'true') }}") + "[\\s\\S]*?" + quoted('full-reuse.mjs judge "$RUNNER_TEMP/preview-full-judge"')))
  assert.match(jobBlock("quality-summary"), /- preview-full-reuse\n/)
  // The lanes test the Vite dev server; the limit of the production build comparison is recorded in every proof.
  assert.ok(NOT_COMPARED.some((item) => /only the Vite dev server runs/.test(item) && /directory listing/.test(item)))
  assert.match(jobBlock("static"), /scripts\/quality\/full-reuse\.test\.mjs/)
})

// ---------------------------------------------------------------------------------------------------------------------
// The independent review of PR #68 at b9fc63b6 found checks whose removal no test caught (mutants X04, X10, X11, X16, X18,
// X19, X26, X27 and X28) and four gaps (GAP-1 to GAP-4). The tests below are adapted from its review tests.
// ---------------------------------------------------------------------------------------------------------------------

/** A pull request run's raw-pass verdict of run 200 (merge commit hex e, second parent the run's head hex c). */
function prVerdict(change = {}) {
  const verdict = rawPassVerdict({ runId: "200", sha: hex("e"), attempt: "1" })
  verdict.workflow = `${REPO}/.github/workflows/quality.yml@refs/pull/7/merge`
  return Object.assign(verdict, change)
}

const failedRaw = (change = {}) => ({ schemaVersion: 2, verdict: "fail", decision: "raw", runId: "200", attempt: "2", sha: hex("e"), tree: candidateTree,
  failedTests: [{ project: "webkit", file: "button.spec.ts", line: 250 }], reasons: [], rawReasons: [], ...change })

test("a run waiting for review of a newer raw failure stops the search although its older verdict passed (X04)", async () => {
  // Run 200 (same tree): attempt 1 raw-pass; "Re-run all jobs" attempt 2 failed a test and waits for the protected review,
  // so attempt 2 has a raw verdict and no verdict yet.
  const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, 200: { 1: prVerdict() } }, rawVerdicts: { 200: { 2: failedRaw() } },
    runOverrides: { 200: { status: "waiting" } } })
  for (const who of [candidate, prCandidate]) {
    const result = await findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate: who, candidateEntries: baseEntries })
    assert.equal(result.found, null, who.event)
    assert.deepEqual([result.blocked?.runId, result.blocked?.record, result.blocked?.attempt], [200, "raw-verdict", 2], who.event)
  }
})

test("a verdict tree that is not its commit's tree on GitHub is refused, so release metadata is not passed off as the same tree (X11)", async () => {
  // Run 100's head commit hex a has releaseTree (differs from the candidate only in release metadata); its verdict claims the
  // candidate's tree. Accepting it would skip the rebuild, the reference scan and the build comparison.
  const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100", tree: candidateTree }) } },
    trees: { [releaseTree]: { sha: releaseTree, truncated: false, tree: [...releaseEntries].map(([path, e]) => ({ path, ...e })) } },
    runOverrides: { 100: { head_commit: { tree_id: releaseTree } } } })
  const get = async (path) => path === `/commits/${hex("a")}` ? { sha: hex("a"), commit: { tree: { sha: releaseTree } }, parents: [] } : gh.get(path)
  const result = await verifySourceRun({ run: gh.runs[100], get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(result.ok, false)
  assert.match(result.reason, /verdict commit or tree differs from GitHub/)
})

test("each lane artifact that a source verdict names is listed in the source run with the same ID and digest (GAP-1)", async () => {
  const verify = async (laneListing) => {
    const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) } }, laneListing: { 100: laneListing } })
    return verifySourceRun({ run: gh.runs[100], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  }
  assert.equal((await verify((items) => items)).ok, true)
  const change = (lane, values) => (items) => items.map((item) => item.name === `preview-full-100-1-${lane}` ? { ...item, ...values } : item)
  for (const [name, listing, reason] of [
    ["no lane artifact listed", () => [], /lane artifact preview-full-100-1-ssr is listed 0 times/],
    ["another ID", change("pages-webkit-1", { id: 4242 }), /lane artifact preview-full-100-1-pages-webkit-1 is 4242 sha256:[0-9a-f]{64}, not \d+ sha256:/],
    ["another digest", change("components-webkit", { digest: `sha256:${"f".repeat(64)}` }), /preview-full-100-1-components-webkit is \d+ sha256:f{64}, not/],
    ["listed twice", (items) => [...items, items.find((item) => item.name.endsWith("-ssr"))], /preview-full-100-1-ssr is listed 2 times/],
    ["expired", change("ssr", { expired: true }), /lane artifact preview-full-100-1-ssr is expired/],
    ["the lanes of another attempt", (items) => items.map((item) => ({ ...item, name: item.name.replace("-100-1-", "-100-2-") })), /listed 0 times/],
  ]) {
    const result = await verify(listing)
    assert.equal(result.ok, false, name)
    assert.match(result.reason, reason, name)
  }
})

test("a later attempt whose verdict artifact is missing does not bring back an earlier pass (GAP-2)", async () => {
  // Run 200 is at attempt 2. Attempt 2's aggregate reported a failed test, and its verdict artifact was deleted, so the
  // newest listed verdict is attempt 1's raw-pass.
  const gh = fakeGitHub({ verdicts: { 200: { 1: prVerdict() } }, rawVerdicts: { 200: { 2: failedRaw({ decision: "raw-invalid" }) } } })
  const result = await verifySourceRun({ run: gh.runs[200], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate: prCandidate, candidateEntries: baseEntries })
  assert.equal(result.ok, false)
  assert.match(result.reason, /attempt 2 has lane or raw-verdict artifacts but no verdict artifact/)
  // The search then reads attempt 2's raw verdict and stops at its failed test.
  const search = await findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate: prCandidate, candidateEntries: baseEntries })
  assert.deepEqual([search.found, search.blocked?.runId, search.blocked?.record, search.blocked?.attempt], [null, 200, "raw-verdict", 2])
  // Attempt 2's lane artifacts without its verdict (the aggregate did not upload a raw verdict) also refuse attempt 1.
  const lanes = fakeGitHub({ verdicts: { 200: { 1: prVerdict() } }, laneListing: { 200: (items) => [...items,
    ...items.map((item) => ({ ...item, id: item.id + 100, name: item.name.replace("-200-1-", "-200-2-") }))] } })
  assert.match((await verifySourceRun({ run: lanes.runs[200], get: lanes.get, fetchVerdict: lanes.fetchVerdict, candidate: prCandidate,
    candidateEntries: baseEntries })).reason, /attempt 2 has lane or raw-verdict artifacts but no verdict artifact/)
})

test("a pull request source's verdict records its merge commit, and a main push source's verdict records none (GAP-3)", async () => {
  const pushVerdict = rawPassVerdict({ runId: "100" })
  for (const [runId, verdict, who, reason] of [
    [200, prVerdict({ pullRequestMerge: null }), prCandidate, /verdict pullRequestMerge is null in a pull_request run/],
    [100, { ...pushVerdict, pullRequestMerge: mergeRecord(pushVerdict) }, candidate, /verdict pullRequestMerge is a merge record in a push run/],
  ]) {
    const gh = fakeGitHub({ verdicts: { [runId]: { 1: verdict } } })
    const result = await verifySourceRun({ run: gh.runs[runId], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate: who, candidateEntries: baseEntries })
    assert.equal(result.ok, false, String(runId))
    assert.match(result.reason, reason)
  }
  for (const [runId, verdict, who] of [[200, prVerdict({ pullRequestMerge: mergeRecord(prVerdict()) }), prCandidate],
    [100, { ...pushVerdict, pullRequestMerge: null }, candidate]]) {
    const gh = fakeGitHub({ verdicts: { [runId]: { 1: verdict } } })
    const result = await verifySourceRun({ run: gh.runs[runId], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate: who, candidateEntries: baseEntries })
    assert.equal(result.ok, true, `${runId}: ${result.reason}`)
  }
})

test("a main push reuses only a main push source; a pull request run also reuses a pull request source (GAP-4)", async () => {
  // Run 200's own head commit has a completely different tree (hex 0); only its verdict names the merge commit hex e with
  // the candidate's tree. GitHub's run record does not contain the merge commit that a pull_request run tested.
  const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, 200: { 1: prVerdict() } } })
  assert.notEqual(gh.runs[200].head_commit.tree_id, candidateTree)
  const refused = await verifySourceRun({ run: gh.runs[200], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.equal(refused.ok, false)
  assert.match(refused.reason, /^a push run reuses only a main push source, not a pull_request run$/)
  assert.deepEqual(gh.calls, [], "refused before any request")
  // A candidate whose event is neither push nor pull_request is refused a pull request source as well (fail closed; the
  // PR #68 delta review's crafted A-1, which kills the mutant that tests candidate.event === "push").
  for (const event of [null, undefined, "workflow_dispatch", "PULL_REQUEST"]) {
    const other = await verifySourceRun({ run: gh.runs[200], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate: { ...candidate, event },
      candidateEntries: baseEntries })
    assert.deepEqual([other.ok, other.reason], [false, `a ${event ?? "unknown"} run reuses only a main push source, not a pull_request run`], String(event))
  }
  assert.deepEqual(gh.calls, [], "refused before any request")
  assert.equal((await verifySourceRun({ run: gh.runs[200], get: gh.get, fetchVerdict: gh.fetchVerdict, candidate: prCandidate,
    candidateEntries: baseEntries })).ok, true)
  // The search of a main push passes over the newer pull request source to the main push source.
  const search = await findSource({ get: gh.get, fetchVerdict: gh.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.deepEqual(search.inspected.map((entry) => [entry.runId, entry.result]), [[200, "not used"], [100, "source (same-tree)"]])
  // A pull request run's failed test of the same tree still stops the search of a main push.
  const failed = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100" }) }, 200: { 1: prVerdict({ verdict: "fail", decision: "raw-invalid",
    failedTests: [{ project: "desktop", file: "overlays.spec.ts", line: 1 }] }) } } })
  const blocked = await findSource({ get: failed.get, fetchVerdict: failed.fetchVerdict, candidate, candidateEntries: baseEntries })
  assert.deepEqual([blocked.found, blocked.blocked?.runId, blocked.blocked?.kind], [null, 200, "same-tree"])
})

const equalBuilds = { equal: true, candidate: { files: 5, bytes: 10, sha256: "a".repeat(64) }, source: { files: 5, bytes: 10, sha256: "a".repeat(64) } }

/** GitHub's recursive listing of a local tree; manifestMode replaces the mode it reports for the release manifest. */
const apiListing = (repo, tree, manifestMode = null) => ({ sha: tree, truncated: false,
  tree: [...parseLsTree(repo.run("ls-tree", "-r", "-z", "--full-tree", tree))].map(([path, e]) => ({ path, type: e.type, sha: e.sha,
    mode: manifestMode && path === "registry/releases/manifest.json" ? manifestMode : e.mode })) })

/** The GitHub reader of gitRepo's release-metadata source (run 100, commit hex a with the source tree). */
function releaseGitHub(repo, { manifestMode = null } = {}) {
  const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100", tree: repo.source.tree }) } },
    trees: { [repo.source.tree]: apiListing(repo, repo.source.tree, manifestMode) }, runOverrides: { 100: { head_commit: { tree_id: repo.source.tree } } } })
  const get = async (path) => {
    if (path === `/commits/${hex("a")}`) return { sha: hex("a"), commit: { tree: { sha: repo.source.tree } }, parents: [] }
    if (path.startsWith("/git/blobs/")) return repo.blobs[path.slice("/git/blobs/".length)]
    return gh.get(path)
  }
  return { gh, get }
}

test("the reuse judge checks the release-metadata evidence again: builds, reference scan and rebuilt tree (X16, X18, X19)", async () => withDir(async (dir) => {
  const judge = async ({ mention = false, manifestMode = null, builds = equalBuilds } = {}) => {
    const repo = gitRepo({ mention })
    try {
      const candidateEntries = localTreeEntriesOf(repo, repo.candidate.tree)
      const base = { ...candidate, tree: repo.candidate.tree }
      // manifestMode: GitHub's listing of the source tree (read by the search and by the judge) reports another mode.
      const { gh, get } = releaseGitHub(repo, { manifestMode })
      const found = await verifySourceRun({ run: gh.runs[100], get, fetchVerdict: gh.fetchVerdict, candidate: base, candidateEntries })
      assert.equal(found.ok, true, found.reason)
      assert.equal(found.comparison.kind, "release-metadata")
      const proof = { schema: 1, reuse: true, kind: "release-metadata", reasons: [], candidate: { ...base, attempt: "1" }, source: found.source,
        comparison: { kind: "release-metadata", differences: found.comparison.differences, builds }, inspected: [], window: null }
      return await judgeCommand({ dir, env: judgeEnv(), repo: repo.dir, deps: { get, fetchVerdict: gh.fetchVerdict,
        checkoutIdentity: async () => ({ metadataSha: hex("9"), pullRequestMerge: null }),
        checkoutState: () => ({ head: hex("9"), tree: repo.candidate.tree, dirty: 0 }), fetchProof: proofArtifact(proof) } })
    } finally { rmSync(repo.dir, { recursive: true, force: true }) }
  }
  const passed = await judge()
  assert.equal(passed.verdict, "pass", JSON.stringify(passed.reasons))
  assert.deepEqual([passed.decision, passed.comparison.kind, passed.comparison.scan.matches.length], ["reused-full", "release-metadata", 0])
  // X16: a proof without equal builds.
  for (const builds of [{ ...equalBuilds, equal: false }, { ...equalBuilds, source: { ...equalBuilds.source, sha256: "b".repeat(64) } }, null]) {
    const verdict = await judge({ builds })
    assert.equal(verdict.verdict, "fail")
    assert.match(verdict.reasons.join(" "), /the proof does not show equal Preview builds/)
  }
  // X18: a lane input that mentions a release path.
  const mentioned = await judge({ mention: true })
  assert.equal(mentioned.verdict, "fail")
  assert.match(mentioned.reasons.join(" "), /1 lane input line\(s\) mention a release path/)
  // X19: GitHub's listing of the source tree gives the manifest another mode, so the rebuilt tree is not the source tree.
  const rebuilt = await judge({ manifestMode: "100755" })
  assert.equal(rebuilt.verdict, "fail")
  assert.match(rebuilt.reasons.join(" "), /rebuilt source tree [0-9a-f]{40} differs from [0-9a-f]{40}/)
}))

test("the search refuses release metadata when a lane input mentions a release path or the source tree cannot be rebuilt (X26, X27)", async () => withDir(async (dir) => {
  const search = async ({ mention = false, manifestMode = null } = {}) => {
    const repo = gitRepo({ mention })
    try {
      const { gh, get } = releaseGitHub(repo, { manifestMode })
      const env = { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: REPO, GITHUB_SHA: repo.candidate.sha, GITHUB_RUN_ID: "900", GITHUB_RUN_ATTEMPT: "1",
        GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main", ImageVersion: IMAGE, ImageOS: "ubuntu24" }
      return await searchCommand({ dir, env, repo: repo.dir, deps: { get: async (path) => path.startsWith("/actions/workflows/") ? listOf([gh.runs[100]]) : get(path),
        fetchVerdict: gh.fetchVerdict, checkoutState: () => ({ head: repo.candidate.sha, tree: repo.candidate.tree, dirty: 0 }) } })
    } finally { rmSync(repo.dir, { recursive: true, force: true }) }
  }
  assert.equal((await search()).kind, "release-metadata")
  const mentioned = await search({ mention: true })
  assert.equal(mentioned.kind, "none")
  assert.match(mentioned.reasons.join(" "), /1 lane input line\(s\) mention a release path/)
  const rebuilt = await search({ manifestMode: "100755" })
  assert.equal(rebuilt.kind, "none")
  assert.match(rebuilt.reasons.join(" "), /rebuilt source tree [0-9a-f]{40} differs from [0-9a-f]{40}/)
}))

const localTreeEntriesOf = (repo, tree) => parseLsTree(repo.run("ls-tree", "-r", "-z", "--full-tree", tree))
const judgeNeeds = { plan: { result: "success", outputs: { full: "true", date_only: "" } }, static: { result: "success" },
  "preview-full-reuse": { result: "success", outputs: { reuse: "true", proof_attempt: "1" } },
  "preview-full-run1": { result: "skipped" }, "preview-full-review": { result: "skipped" } }
const judgeEnv = (change = {}) => ({ GITHUB_TOKEN: "t", NEEDS_JSON: JSON.stringify(judgeNeeds), GITHUB_REPOSITORY: REPO, GITHUB_SHA: hex("9"),
  GITHUB_RUN_ID: "900", GITHUB_RUN_ATTEMPT: "1", GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main", ImageVersion: IMAGE, ...change })
const proofArtifact = (proof) => async () => ({ id: 77, name: "preview-reuse-900-1-proof", digest: `sha256:${"7".repeat(64)}`, content: JSON.stringify(proof) })

/** A same-tree reuse of main push run 100 by run 900, judged through get (the judge's GitHub reader). rawVerdicts: the raw
 * verdicts of the fake GitHub, given the candidate's tree. */
function sameTreeJudge({ rawVerdicts = () => ({}) } = {}) {
  const repo = gitRepo()
  const tree = repo.candidate.tree
  const entries = localTreeEntriesOf(repo, tree)
  const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100", tree }) } }, rawVerdicts: rawVerdicts(tree),
    runOverrides: { 100: { head_commit: { tree_id: tree } } } })
  const get = async (path) => path === `/commits/${hex("a")}` ? { sha: hex("a"), commit: { tree: { sha: tree } }, parents: [] } : gh.get(path)
  const base = { ...candidate, tree }
  const judge = async (dir, { attempt = "1", through = get, summaryFile } = {}) => {
    const source = await verifySourceRun({ run: gh.runs[100], get, fetchVerdict: gh.fetchVerdict, candidate: base, candidateEntries: entries })
    assert.equal(source.ok, true, source.reason)
    const proof = { schema: 1, reuse: true, kind: "same-tree", reasons: [], candidate: { ...base, attempt: "1" }, source: source.source,
      comparison: { kind: "same-tree", differences: [], builds: null }, inspected: [], window: null }
    return judgeCommand({ dir, env: judgeEnv({ GITHUB_RUN_ATTEMPT: attempt, ...(summaryFile ? { GITHUB_STEP_SUMMARY: summaryFile } : {}) }), repo: repo.dir,
      deps: { get: through, fetchVerdict: gh.fetchVerdict, checkoutIdentity: async () => ({ metadataSha: hex("9"), pullRequestMerge: null }),
        checkoutState: () => ({ head: hex("9"), tree, dirty: 0 }), fetchProof: proofArtifact(proof) } })
  }
  return { repo, gh, get, judge }
}

test("a failed reuse judgement names the recovery: an API error, the request limit, an incomplete list or a failure after the source (X28)", async () => withDir(async (dir) => {
  const summaryFile = join(dir, "summary.md")
  const check = (verdict, cause, name) => {
    assert.deepEqual([verdict.verdict, verdict.decision], ["fail", "reused-full"], name)
    assert.equal(verdict.reasons.length, 1, name)
    assert.match(verdict.reasons[0], cause, name)
    assert.ok(verdict.reasons[0].endsWith(`. ${REUSE_RECOVERY}`), `${name}: ${verdict.reasons[0]}`)
    const summary = readFileSync(summaryFile, "utf8")
    assert.ok(summary.includes(`The reuse judge failed: `) && summary.includes(REUSE_RECOVERY), name)
    rmSync(summaryFile, { force: true })
  }
  assert.match(REUSE_RECOVERY, /^To run the browser lanes, use "Re-run all jobs": a re-run attempt does not reuse\. "Re-run failed jobs" repeats/)
  const { repo, gh, get, judge } = sameTreeJudge()
  try {
    // HTTP 502 on the recheck's run list.
    check(await judge(dir, { summaryFile, through: async (path) => {
      if (path.startsWith("/actions/workflows/quality.yml/runs?")) throw new Error(`GitHub API ${path} returned HTTP 502`)
      return get(path)
    } }), /runs active after the source's verdict|HTTP 502/, "API error")
    // 160 pull request runs active after the source's verdict: the recheck's limit of 150 requests is reached (X28).
    const many = Array.from({ length: 160 }, (_, i) => ({ ...gh.runs[200], id: 1000 + i, head_branch: `b${i}`, head_sha: hex("d"),
      created_at: "2026-12-13T00:00:00Z", updated_at: "2026-12-13T00:00:00Z" }))
    check(await judge(dir, { summaryFile, through: async (path) =>
      path.startsWith("/actions/workflows/quality.yml/runs?") ? listOf([gh.runs[100], ...many]) : get(path) }), /request budget of 150 GitHub API requests reached/, "limit")
    // The artifact list of a run active after the source is not complete (more than 100 artifacts).
    check(await judge(dir, { summaryFile, through: async (path) => path === "/actions/runs/200/artifacts?per_page=100"
      ? { total_count: 101, artifacts: [] } : get(path) }), /artifact list is incomplete/, "incomplete list")
  } finally { rmSync(repo.dir, { recursive: true, force: true }) }
  // Run 200 (active after the source's verdict) reported a failed test of the same tree.
  const after = sameTreeJudge({ rawVerdicts: (tree) => ({ 200: { 2: failedRaw({ tree }) } }) })
  try {
    check(await after.judge(dir, { summaryFile }), /run 200 was active after the verdict of source run 100 and reported a result other than a pass/,
      "failure after the source")
  } finally { rmSync(after.repo.dir, { recursive: true, force: true }) }
}))

test("\"Re-run failed jobs\" repeats the reuse judgement with the attempt-1 proof and passes once a transient error is gone", async () => withDir(async (dir) => {
  const { repo, get, judge } = sameTreeJudge()
  try {
    const failing = async (path) => { if (path.startsWith("/actions/workflows/quality.yml/runs?")) throw new Error("GitHub API returned HTTP 502"); return get(path) }
    assert.equal((await judge(dir, { attempt: "1", through: failing })).verdict, "fail")
    const rerun = await judge(dir, { attempt: "2", through: get })
    assert.equal(rerun.verdict, "pass", JSON.stringify(rerun.reasons))
    assert.deepEqual([rerun.attempt, rerun.proofArtifact.attempt], ["2", 1])
  } finally { rmSync(repo.dir, { recursive: true, force: true }) }
}))

// A loopback server: a request whose path starts with a key of routes gets the next of its steps (the last repeats): a
// status (a JSON body), "hang" (no response), "zip" (the bytes of zip) or an object (a 200 JSON body).
async function routeServer(routes, zip = Buffer.alloc(0)) {
  const requests = []
  const server = createServer((request, response) => {
    const key = Object.keys(routes).find((prefix) => request.url.startsWith(prefix))
    const seen = requests.filter((entry) => entry.key === key).length
    const steps = routes[key] ?? [404]
    const step = steps[Math.min(seen, steps.length - 1)]
    requests.push({ key, url: request.url, step, authorization: request.headers.authorization })
    if (step === "hang") return
    if (step === "zip") { response.writeHead(200, { "content-type": "application/zip" }); return response.end(zip) }
    if (typeof step === "object") { response.writeHead(200, { "content-type": "application/json" }); return response.end(JSON.stringify(step)) }
    response.writeHead(step, { "content-type": "application/json" })
    response.end(JSON.stringify({ message: `stub ${step}` }))
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  return { url: `http://127.0.0.1:${server.address().port}`, requests,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve) }) }
}

const retryLog = () => {
  const lines = []
  return { lines, request: { delaysMs: [1, 1], log: (line) => lines.push(line) } }
}

test("the reuse GETs retry HTTP 5xx and network errors with a 30 s limit per attempt, and not 4xx", async () => {
  const server = await routeServer({ "/repos/ISSEI51/flow-design/a": [502, { ok: 1 }], "/repos/ISSEI51/flow-design/b": [404] })
  try {
    const { lines, request } = retryLog()
    const get = getJson("t", { api: server.url, request })
    assert.deepEqual(await get("/a"), { ok: 1 })
    assert.deepEqual(lines, ["GitHub request GET /a failed with HTTP 502; retry 1 of 2 in 1 ms"])
    await assert.rejects(get("/b"), /^Error: GitHub API \/b returned HTTP 404$/)
    assert.deepEqual(server.requests.map((entry) => [entry.url, entry.step, entry.authorization]),
      [["/repos/ISSEI51/flow-design/a", 502, "Bearer t"], ["/repos/ISSEI51/flow-design/a", { ok: 1 }, "Bearer t"], ["/repos/ISSEI51/flow-design/b", 404, "Bearer t"]])
  } finally { await server.close() }
  // Each attempt has a signal, and its limit is 30 s.
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push(options)
    if (calls.length === 1) throw new DOMException("The operation was aborted due to timeout", "TimeoutError")
    return Response.json({ ok: 2 })
  }
  const { lines, request } = retryLog()
  assert.deepEqual(await getJson("t", { request: { ...request, fetchImpl } })("/c"), { ok: 2 })
  assert.ok(calls.every((options) => options.signal instanceof AbortSignal))
  assert.deepEqual(lines, [`GitHub request GET /c failed with no response within ${REQUEST_TIMEOUT_MS} ms; retry 1 of 2 in 1 ms`])
})

test("each retry of a search GET counts as one request against the search budget", async () => {
  const server = await routeServer({ "/repos/ISSEI51/flow-design/a": [500, 500, { ok: 1 }] })
  try {
    const { request } = retryLog()
    const requests = searchRequests(getJson("t", { api: server.url, request }), 5)
    assert.deepEqual(await requests.get("/a"), { ok: 1 })
    assert.equal(requests.budget.used, 3)
    assert.equal(server.requests.length, 3)
    // The cached answer sends and counts nothing.
    assert.deepEqual(await requests.get("/a"), { ok: 1 })
    assert.equal(requests.budget.used, 3)
  } finally { await server.close() }
  const busy = await routeServer({ "/repos/ISSEI51/flow-design/a": [500] })
  try {
    const { request } = retryLog()
    const requests = searchRequests(getJson("t", { api: busy.url, request }), 2)
    await assert.rejects(requests.get("/a"), (error) => error instanceof SearchBudgetError && /request budget of 2 GitHub API requests reached/.test(error.message))
    // The 2nd attempt used the budget; the 3rd was not sent.
    assert.equal(busy.requests.length, 2)
    assert.equal(requests.budget.used, 2)
  } finally { await busy.close() }
})

/**
 * A search over the in-process run 100 of fakeGitHub (same tree as the candidate) whose verdict artifact is listed with
 * its real ID, digest and size, so that the search's own verdictFetcher downloads it from a loopback server.
 */
function realVerdictSearch(repo) {
  const zipDir = mkdtempSync(join(tmpdir(), "flow-full-reuse-zip-"))
  try {
    writeFileSync(join(zipDir, "verdict.json"), JSON.stringify(rawPassVerdict({ runId: "100", tree: repo.candidate.tree })))
    execFileSync("zip", ["-q", "verdict.zip", "verdict.json"], { cwd: zipDir })
    const zip = readFileSync(join(zipDir, "verdict.zip"))
    const gh = fakeGitHub({ verdicts: { 100: { 1: rawPassVerdict({ runId: "100", tree: repo.candidate.tree }) } },
      runOverrides: { 100: { head_commit: { tree_id: repo.candidate.tree } } } })
    const sent = []
    const get = async (path) => {
      sent.push(path)
      if (path === `/commits/${hex("a")}`) return { sha: hex("a"), commit: { tree: { sha: repo.candidate.tree } }, parents: [] }
      if (path.startsWith("/actions/workflows/")) return listOf([gh.runs[100]])
      const answer = await gh.get(path)
      if (path === "/actions/runs/100/artifacts?per_page=100") {
        for (const item of answer.artifacts.filter((item) => item.name === "preview-full-100-1-verdict")) Object.assign(item, { id: 5100,
          digest: `sha256:${createHash("sha256").update(zip).digest("hex")}`, size_in_bytes: zip.length, workflow_run: { id: 100, head_sha: hex("a") } })
      }
      return answer
    }
    const env = { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: REPO, GITHUB_SHA: repo.candidate.sha, GITHUB_RUN_ID: "900", GITHUB_RUN_ATTEMPT: "1",
      GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main", ImageVersion: IMAGE, ImageOS: "ubuntu24" }
    const checkoutState = () => ({ head: repo.candidate.sha, tree: repo.candidate.tree, dirty: 0 })
    return { zip, get, sent, env, checkoutState }
  } finally { rmSync(zipDir, { recursive: true, force: true }) }
}

const DOWNLOAD = "/repos/ISSEI51/flow-design/actions/artifacts/5100/zip"

test("a verdict download of the search is retried, and the retry counts against the search budget", async () => {
  const repo = gitRepo()
  const dir = mkdtempSync(join(tmpdir(), "flow-full-reuse-retry-"))
  const fixture = realVerdictSearch(repo)
  const server = await routeServer({ [DOWNLOAD]: [502, "zip"] }, fixture.zip)
  try {
    const { lines, request } = retryLog()
    const search = await searchCommand({ dir, env: fixture.env, repo: repo.dir, deps: { get: fixture.get, checkoutState: fixture.checkoutState,
      api: server.url, request } })
    assert.equal(search.kind, "same-tree", search.reasons.join("; "))
    assert.equal(search.source.verdictArtifact.id, 5100)
    assert.deepEqual(server.requests.map((entry) => entry.step), [502, "zip"])
    assert.deepEqual(lines, ["GitHub request artifact 5100 download failed with HTTP 502; retry 1 of 2 in 1 ms"])
    // Each distinct GET once, the download, and its retry.
    assert.equal(new Set(fixture.sent).size, fixture.sent.length)
    assert.equal(search.requests.used, fixture.sent.length + 2)
  } finally { await server.close(); rmSync(dir, { recursive: true, force: true }); rmSync(repo.dir, { recursive: true, force: true }) }
})

test("a hung request ends the search at its time limit, with search.json and the proof written", { timeout: 30_000 }, async () => {
  assert.equal(SEARCH_TIME_LIMIT_MS, 240_000)
  const repo = gitRepo()
  const dir = mkdtempSync(join(tmpdir(), "flow-full-reuse-deadline-"))
  const fixture = realVerdictSearch(repo)
  // The verdict download gets no response.
  const server = await routeServer({ [DOWNLOAD]: ["hang"] }, fixture.zip)
  try {
    const started = Date.now()
    const search = await searchCommand({ dir, env: fixture.env, repo: repo.dir, deps: { get: fixture.get, checkoutState: fixture.checkoutState,
      api: server.url, request: retryLog().request, timeLimitMs: 400 } })
    assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`)
    assert.equal(search.kind, "none")
    assert.match(search.reasons.join("; "), /^search stopped: time limit of the search reached: GitHub request artifact 5100 download reached its deadline: no response within \d+ ms$/)
    assert.equal(server.requests.length, 1)
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "search.json"), "utf8")).reasons, search.reasons)
    const proof = decideCommand({ dir, env: {} })
    assert.equal(proof.reuse, false)
    assert.deepEqual(proof.reasons, search.reasons)
    assert.equal(JSON.parse(readFileSync(join(dir, "proof.json"), "utf8")).reuse, false)
  } finally { await server.close(); rmSync(dir, { recursive: true, force: true }) }
  // The rate limit read is bounded too: it gets no response, and the search sends nothing after its time limit.
  const dir2 = mkdtempSync(join(tmpdir(), "flow-full-reuse-deadline-"))
  const silent = await routeServer({ "/": ["hang"] })
  try {
    const started = Date.now()
    const search = await searchCommand({ dir: dir2, env: fixture.env, repo: repo.dir, deps: { checkoutState: fixture.checkoutState,
      api: silent.url, request: retryLog().request, timeLimitMs: 400 } })
    assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`)
    assert.equal(search.kind, "none")
    assert.equal(search.rateLimit.before, null)
    // The time limit reached while the run list is read is a stop, as at a later request (review of PR #118, N2).
    assert.match(search.reasons.join("; "), /^search stopped: time limit of the search reached: GitHub request GET \/actions\/workflows\/quality\.yml\/runs\?.* was not sent: its deadline has passed$/)
    assert.deepEqual(silent.requests.map((entry) => entry.url), ["/rate_limit"])
    assert.ok(existsSync(join(dir2, "search.json")))
  } finally { await silent.close(); rmSync(dir2, { recursive: true, force: true }); rmSync(repo.dir, { recursive: true, force: true }) }
})
