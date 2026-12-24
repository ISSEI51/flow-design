import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "@babel/parser"
import { LANE_SCOPES, RUNTIME_DIAGNOSTIC_TYPES, TRACE_PROFILES, TRACE_PROFILE_LANES, collectScoped, commandMain, decide, inputHashes, inspectLane, laneEvents, laneTrace,
  laneTraceProfile, recordRunnerInfo, requireCurrentLaneArtifacts, requireScopedLaneArtifacts, runtimeDiagnostic, runtimeSkipFromSource, scopedCoverageProblems,
  scopedDecision, scopedPlan, getJson, selectJobs, selectScopedJobs, staticJobProblems } from "./parallel-full-ci.mjs"
import { enginesForLane } from "../verify/measure-runtime-versions.mjs"
import { captureRunnerInfo } from "../verify/runner-info.mjs"
import { LANES, hash, lanesForPlanGroups, listLaneCheckout, plannedGroupTests, selectionEvidence, selectionFromListings, testIdentity,
  testListLine, testsOf } from "./parallel-selection.mjs"
import { parallelReviewProblems } from "./parallel-review.mjs"

const SHA = "a".repeat(40)
const TREE = "b".repeat(40)
const ZIP = "c".repeat(64)
const REPO = "ISSEI51/flow-design"
const env = { GITHUB_REPOSITORY: REPO, GITHUB_REF: "refs/heads/main", GITHUB_WORKFLOW_REF: `${REPO}/.github/workflows/quality.yml@refs/heads/main`,
  GITHUB_EVENT_NAME: "push", GITHUB_RUN_ID: "47", GITHUB_RUN_ATTEMPT: "2", GITHUB_SHA: SHA }
const github = { repository: REPO, ref: env.GITHUB_REF, workflow: env.GITHUB_WORKFLOW_REF,
  event: "push", runId: "47", attempt: "2", sha: SHA }
const checkout = { head: SHA, tree: TREE, inputs: { "package-lock.json": "d".repeat(64) }, nodeVersion: "24.10.0",
  packages: { vite: "8.3.8", "@playwright/test": "1.65.1" }, browserVersions: { chromium: "159.0.8154.6", webkit: "27.2" } }

test("lane input digests include the checked-in skip verifier and the runner environment capture", () => {
  assert.equal(inputHashes()["scripts/quality/parallel-skip-source.mjs"],
    hash(readFileSync(new URL("./parallel-skip-source.mjs", import.meta.url))))
  assert.equal(inputHashes()["scripts/verify/runner-info.mjs"], hash(readFileSync(new URL("../verify/runner-info.mjs", import.meta.url))))
})

function rawTest(project, file, title) {
  return { id: `${project}\0${file}\0playwright-id\0${title}`, playwrightId: "playwright-id", project, file,
    titles: [title], expectedStatus: "passed", timeout: 30000, annotations: [] }
}

function testReport(t, status = "expected") {
  const outcome = status === "expected" ? "passed" : status === "unexpected" ? "failed" : "skipped"
  return { config: { version: "1.65.1", workers: 3, maxFailures: 0, shard: null, grep: {}, grepInvert: null,
    projects: ["desktop", "mobile", "webkit", "webkit-mobile"].map((name) => ({ name, retries: 0, repeatEach: 1, timeout: 30000 })),
    filteredProjects: ["desktop", "mobile"].map((name) => ({ name })) },
    suites: [{ title: t.file, file: t.file, specs: [{ id: t.playwrightId, file: t.file, title: t.titles[0],
      tests: [{ projectId: t.project, projectName: t.project, annotations: [], expectedStatus: "passed", timeout: 30000,
        status, results: status === "skipped" ? [] : [{ status: outcome }] }] }] }], errors: [],
    stats: { startTime: "2026-12-09T00:01:00.000Z", duration: 1000,
      expected: status === "expected" ? 1 : 0, unexpected: status === "unexpected" ? 1 : 0,
      skipped: status === "skipped" ? 1 : 0, flaky: 0 } }
}

// lane → Playwright workers as parallel-lane.sh runs the lane (LANES[lane].workers): 3 for ssr, 2 for the WebKit lanes
// and the Chromium lanes. The fixture writes the lane's own value into the report, the argv, the lane records and the log.
const LANE_WORKERS = { ssr: 3, "patterns-chromium-desktop": 2, "patterns-chromium-mobile": 2, "patterns-webkit": 2,
  "pages-chromium-1": 2, "pages-chromium-2": 2, "pages-chromium-3": 2, "pages-webkit-1": 2, "pages-webkit-2": 2, "pages-webkit-3": 2, "components-chromium": 2, "components-webkit": 2 }
// A Pages spec file of PAGES_CHROMIUM_SHARDS or PAGES_WEBKIT_SHARDS for each pages lane, so that a listing assigns the test to
// that lane.
const PAGES_SHARD_FILE = { "pages-chromium-1": "pages-dashboard-strategic.spec.ts", "pages-chromium-2": "pages-app-shell.spec.ts",
  "pages-chromium-3": "pages-app-flows.spec.ts",
  "pages-webkit-1": "pages-administration-members.spec.ts", "pages-webkit-2": "pages-loading-layout.spec.ts",
  "pages-webkit-3": "pages-analytics-overview.spec.ts" }

function laneFixture(change = () => {}, lane = "components-chromium", project = "desktop", file = PAGES_SHARD_FILE[lane] ?? "example.spec.ts") {
  const dir = mkdtempSync(join(tmpdir(), "parallel-judge-test-"))
  const original = `/home/runner/work/_temp/preview-full-${lane}`
  const workers = LANE_WORKERS[lane]
  const t = rawTest(project, file, "works")
  const selection = selectionEvidence({ [lane]: [t] }, lane)
  const report = testReport(t)
  report.config.filteredProjects = LANES[lane].projects.map((name) => ({ name }))
  report.config.workers = workers
  report.config.argv = [process.execPath, "/repo/node_modules/playwright/cli.js", "test", "-c", "preview/playwright.config.ts",
    `--test-list=${join(original, "selection.txt")}`, ...LANES[lane].projects.map((name) => `--project=${name}`), `--workers=${workers}`,
    "--reporter=list,json", `--output=${join(original, "test-results")}`, "--trace=retain-on-failure"]
  const log = `Running 1 test using ${workers} workers\n  1 passed (1s)\n`
  const base = { schemaVersion: 2, lane, github, job: "preview-full-lane", runnerTemp: "/home/runner/work/_temp", evidenceDir: original,
    command: { executable: "node_modules/playwright/cli.js", config: "preview/playwright.config.ts",
      projects: LANES[lane].projects, workers, testList: "selection.txt", reporter: "list,json",
      output: "test-results", trace: "retain-on-failure" },
    checkout: { sha: SHA, tree: TREE, dirty: 0 }, inputs: checkout.inputs,
    selection: { jsonSha256: hash(JSON.stringify(selection.selected) + "\n"), listSha256: hash(selection.list), count: 1 },
    runner: { os: "Linux", arch: "X64" }, environment: { ci: "true", githubActions: "true" },
    tools: { node: "v24.10.0", npm: "11.0.0", packages: checkout.packages,
      browserVersions: checkout.browserVersions }, port: 5489 }
  const state = { dir, lane, t, selection, report, log, exit: "0", start: { ...base, phase: "start", time: "2026-12-09T00:00:00.000Z" },
    end: { ...base, phase: "end", time: "2026-12-09T00:03:00.000Z", exitCode: 0, rawOutcome: "success" },
    laneListing: structuredClone(testsOf(report)),
    runtimeVersions: { schemaVersion: 1, lane, measuredAt: "2026-12-09T00:00:25.000Z",
      packages: { ...checkout.packages }, browserVersions: { chromium: checkout.browserVersions.chromium } },
    job: { id: 700, name: `preview-full-run1 (${lane})`, run_id: 47, head_sha: SHA, status: "completed", conclusion: "success" },
    artifact: { id: 701, digest: `sha256:${ZIP}`, zipSha256: ZIP, runId: 47, attempt: 2, sha: SHA, metadataSha: SHA } }
  change(state)
  writeFileSync(join(dir, "selection.json"), JSON.stringify(selection.selected) + "\n")
  writeFileSync(join(dir, "selection.txt"), selection.list)
  writeFileSync(join(dir, "lane-start.json"), JSON.stringify(state.start))
  writeFileSync(join(dir, "lane-end.json"), JSON.stringify(state.end))
  writeFileSync(join(dir, "report.json"), JSON.stringify(state.report))
  writeFileSync(join(dir, "runtime-versions.json"), JSON.stringify(state.runtimeVersions) + "\n")
  writeFileSync(join(dir, "raw.log"), state.log)
  writeFileSync(join(dir, "run-exit-code"), state.exit + "\n")
  // runner-info.json is written only when a test sets it (a string is written as is).
  if (state.runnerInfo !== undefined) writeFileSync(join(dir, "runner-info.json"),
    typeof state.runnerInfo === "string" ? state.runnerInfo : JSON.stringify(state.runnerInfo) + "\n")
  const logSummary = JSON.parse(execFileSync(process.execPath, [new URL("../verify/summarize-log.mjs", import.meta.url).pathname,
    join(dir, "raw.log")], { encoding: "utf8" }))
  writeFileSync(join(dir, "log-summary.json"), JSON.stringify(logSummary))
  writeFileSync(join(dir, "events.jsonl"), (state.events ?? [
    { time: "2026-12-09T00:00:10Z", phase: "browser-install-start", laneId: lane },
    { time: "2026-12-09T00:00:20Z", phase: "browser-install-end", laneId: lane },
    { time: "2026-12-09T00:00:30Z", phase: "test-start", laneId: lane },
    { time: "2026-12-09T00:02:00Z", phase: "test-end", laneId: lane },
  ]).map((v) => JSON.stringify(v)).join("\n") + "\n")
  writeFileSync(join(dir, "heartbeat.jsonl"), JSON.stringify({ at: "2026-12-09T00:00:15Z",
    memory: { totalBytes: 100000, freeBytes: 40000 }, progress: { bytes: 0, lastNonHeartbeatOutputAt: null } }) + "\n")
  state.end.reportSha256 = hash(readFileSync(join(dir, "report.json")))
  state.end.logSha256 = hash(readFileSync(join(dir, "raw.log")))
  state.end.logSummarySha256 = hash(readFileSync(join(dir, "log-summary.json")))
  state.end.eventsSha256 = hash(readFileSync(join(dir, "events.jsonl")))
  state.end.heartbeatSha256 = hash(readFileSync(join(dir, "heartbeat.jsonl")))
  state.end.runtimeVersionsSha256 = hash(readFileSync(join(dir, "runtime-versions.json")))
  writeFileSync(join(dir, "lane-end.json"), JSON.stringify(state.end))
  return state
}

function judged(change = () => {}, lane = "components-chromium", project = "desktop", scope = undefined) {
  const s = laneFixture(change, lane, project)
  try { return inspectLane({ dir: s.dir, lane: s.lane, env, checkout, selection: s.selection,
    laneListing: s.laneListing, job: s.job, artifact: s.artifact, ...(scope ? { scope } : {}) }) }
  finally { rmSync(s.dir, { recursive: true, force: true }) }
}

test("one lane with one selected result and authenticated raw evidence passes", () => {
  const result = judged()
  assert.deepEqual(result.reasons, [])
  assert.deepEqual(result.failures, [])
  assert.equal(result.summary.tests, 1)
})

// scripts/verify/install-browsers.mjs repeats an installation without progress once and adds two events.
test("a lane whose browser installation was repeated once passes; any other additional or missing event fails", () => {
  const lane = "components-chromium"
  const at = (time, phase, more = {}) => ({ time: `2026-12-09T00:00:${time}Z`, phase, laneId: lane, ...more })
  const repeated = () => [at("02", "browser-install-start"), at("08", "browser-install-timeout", { attempt: 1 }),
    at("09", "browser-install-retry", { attempt: 2 }), at("20", "browser-install-end"), at("30", "test-start"),
    { ...at("00", "test-end"), time: "2026-12-09T00:02:00Z" }]
  const reasonsOf = (change) => { const events = repeated(); change(events); return judged((s) => { s.events = events }).reasons }
  assert.deepEqual(reasonsOf(() => {}), [])
  assert.equal(laneEvents(repeated(), lane)["browser-install-end"], "2026-12-09T00:00:20Z")
  const invalid = [`${lane}: lane event sequence is invalid`]
  for (const [name, change] of [
    ["a timeout without a repetition", (e) => e.splice(2, 1)],
    ["a repetition without a timeout", (e) => e.splice(1, 1)],
    ["two repetitions", (e) => e.splice(3, 0, e[1], e[2])],
    ["the repetition before the timeout", (e) => e.splice(1, 2, e[2], e[1])],
    ["a second timeout and no test", (e) => e.splice(3, 3, at("15", "browser-install-timeout", { attempt: 2 }), at("20", "browser-install-end"))],
    ["no test phases", (e) => e.splice(4, 2)],
    ["another lane", (e) => { e[1].laneId = "ssr" }],
    ["a time that goes back", (e) => { e[2].time = "2026-12-09T00:00:07Z" }],
    ["another attempt number", (e) => { e[2].attempt = 3 }],
    ["an unknown phase", (e) => { e[1].phase = "browser-install-slow" }],
  ]) assert.deepEqual(reasonsOf(change), invalid, name)
  // The times of the test phases are still compared after a repetition.
  assert.match(reasonsOf((e) => { e[4].time = "2026-12-09T00:01:50Z" }).join("\n"), /Playwright timing is outside the test events/)
})

// A runner-info.json as lane-start writes it on an Azure runner (values of run 48352859081 pages-webkit where known).
function runnerInfo(lane, change = () => {}) {
  const info = { schemaVersion: 1, lane, capturedAt: "2026-12-09T00:00:01.000Z",
    cpu: { model: "AMD EPYC 7763 64-Core Processor", vendor: "AuthenticAMD", logicalCpus: 4, nproc: 4, threadsPerCore: 2,
      coresPerSocket: 2, sockets: 1, hypervisorVendor: "Microsoft", cgroupCpuMax: "max 100000" },
    memory: { totalBytes: 16759283712, availableBytes: 15000000000 },
    os: { id: "ubuntu", versionId: "24.04", prettyName: "Ubuntu 24.04.3 LTS", kernel: "6.11.0-1018-azure" },
    runner: { name: "GitHub Actions 1000001017", os: "Linux", arch: "X64", environment: "github-hosted", imageOS: "ubuntu24",
      imageVersion: "20261129.29.1" },
    host: { provider: "Azure", region: "eastus2", setupInfo: "/home/runner/actions-runner/cached/.setup_info",
      provisioner: "Hosted Compute Agent", provisionerVersion: "20261111.635", image: "ubuntu-24.04", imageVersion: "20261129.29.1",
      operatingSystem: "Ubuntu 24.04.5 LTS", dmi: { sysVendor: "Microsoft Corporation", productName: "Virtual Machine" } },
    sources: null, errors: [] }
  change(info)
  return info
}

test("a lane's runner environment is listed with the lane and is never a verdict reason", () => {
  const recorded = judged((s) => { s.runnerInfo = runnerInfo(s.lane) })
  assert.deepEqual(recorded.reasons, [])
  assert.deepEqual(recorded.runner, { lane: "components-chromium", recorded: true, cpuModel: "AMD EPYC 7763 64-Core Processor",
    logicalCpus: 4, nproc: 4, memoryTotalBytes: 16759283712, provider: "Azure", region: "eastus2", runnerName: "GitHub Actions 1000001017",
    imageVersion: "20261129.29.1", errors: [], problems: [] })
  // Missing, not JSON, another lane's, wrong value types or nothing captured: stated in the entry, no reason.
  for (const [name, value, check] of [
    ["missing", undefined, (r) => assert.deepEqual([r.recorded, r.problems], [false, ["runner-info.json is missing"]])],
    ["not JSON", "{", (r) => { assert.equal(r.recorded, false); assert.match(r.problems[0], /^runner-info\.json is not readable JSON: /) }],
    ["null", "null\n", (r) => assert.deepEqual([r.recorded, r.problems], [false, ["record is not an object"]])],
    ["another lane", runnerInfo("ssr"), (r) => assert.deepEqual(r.problems, ['lane is "ssr", not components-chromium'])],
    ["wrong types", runnerInfo("components-chromium", (i) => { i.cpu.logicalCpus = "4"; i.memory.totalBytes = -1 }),
      (r) => { assert.deepEqual([r.logicalCpus, r.memoryTotalBytes], [null, null]); assert.equal(r.problems.length, 2) }],
    ["nothing captured", runnerInfo("components-chromium", (i) => {
      i.cpu = null; i.memory = null; i.host = null; i.runner = null
      i.errors = [{ item: "capture", message: "spawnSync lscpu ETIMEDOUT" }]
    }), (r) => assert.deepEqual([r.recorded, r.cpuModel, r.region, r.errors, r.problems], [true, null, null, ["capture"], []])],
  ]) {
    const result = judged((s) => { s.runnerInfo = value })
    assert.deepEqual(result.reasons, [], name)
    assert.equal(result.summary.tests, 1, name)
    check(result.runner)
  }
  // The entry is also returned when required raw evidence is missing.
  const s = laneFixture((state) => { state.runnerInfo = runnerInfo(state.lane) })
  try {
    unlinkSync(join(s.dir, "report.json"))
    const result = inspectLane({ dir: s.dir, lane: s.lane, env, checkout, selection: s.selection, laneListing: s.laneListing,
      job: s.job, artifact: s.artifact })
    assert.match(result.reasons[0], /required raw evidence is missing/)
    assert.equal(result.runner.region, "eastus2")
  } finally { rmSync(s.dir, { recursive: true, force: true }) }
})

test("the judge lists lanes whose CPU and region differ and passes on the raw evidence alone", async () => {
  const aws = (i) => { i.cpu.model = "Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz"; i.host.provider = "AWS"; i.host.region = "us-west-2" }
  const runners = [judged((s) => { s.runnerInfo = runnerInfo(s.lane) }).runner,
    judged((s) => { s.runnerInfo = runnerInfo(s.lane, aws) }, "components-webkit", "webkit").runner,
    judged(() => {}, "ssr", "webkit").runner]
  const raw = { reasons: [], failures: [], summaries: [], runners, artifacts: [{ metadataSha: SHA }],
    jobs: { aggregate: { status: "completed", conclusion: "success", head_sha: SHA } } }
  const needs = { plan: { result: "success" }, static: { result: "success" }, "preview-full-run1": { result: "success" } }
  const verdict = await decide({ raw, env, checkout, needs, get: async () => { throw new Error("no API call is expected") } })
  assert.equal(verdict.verdict, "pass")
  assert.equal(verdict.decision, "raw-pass")
  assert.equal(verdict.runnerEnvironments.usedForVerdict, false)
  assert.deepEqual(verdict.runnerEnvironments.lanes.map((entry) => [entry.lane, entry.provider, entry.region]),
    [["components-chromium", "Azure", "eastus2"], ["components-webkit", "AWS", "us-west-2"], ["ssr", null, null]])
  assert.deepEqual(verdict.runnerEnvironments.differs, ["cpuModel", "provider", "region"])
  assert.deepEqual(verdict.runnerEnvironments.unknown.region, ["ssr"])
  // An invalid raw verdict keeps the same list.
  const invalid = await decide({ raw: { ...raw, reasons: ["components-webkit: missing test x"] }, env, checkout, needs, get: async () => ({}) })
  assert.equal(invalid.decision, "raw-invalid")
  assert.deepEqual(invalid.runnerEnvironments.differs, ["cpuModel", "provider", "region"])
})

test("lane-start writes the selection and the lane record when the runner environment cannot be captured", async () => {
  const temp = mkdtempSync(join(tmpdir(), "parallel-lane-start-runner-"))
  const lane = "components-chromium"
  const t = rawTest("desktop", "example.spec.ts", "works")
  const laneEnv = { ...env, GITHUB_JOB: "preview-full-lane", RUNNER_TEMP: temp, PREVIEW_TEST_PORT: "5489", RUNNER_OS: "Linux", RUNNER_ARCH: "X64" }
  const unreadable = { readText: () => { throw new Error("EACCES") }, readLink: () => { throw new Error("ENOENT") }, exists: () => false,
    listDir: () => { throw new Error("ENOENT") }, run: (command) => { throw new Error(`spawnSync ${command} ETIMEDOUT`) },
    node: () => { throw new Error("os.cpus failed") } }
  try {
    for (const [name, capture, check] of [
      ["the capture throws", () => { throw new Error("lscpu did not return") },
        (info) => assert.deepEqual(info.errors, [{ item: "capture", message: "lscpu did not return" }])],
      ["the capture throws a value that is not an Error", () => { throw "stopped" },
        (info) => assert.deepEqual(info.errors, [{ item: "capture", message: "stopped" }])],
      ["no source can be read", (args) => captureRunnerInfo({ ...args, deps: unreadable }),
        (info) => { assert.equal(info.cpu.model, null); assert.equal(info.host.region, null); assert.ok(info.errors.length > 10) }],
    ]) {
      const target = join(temp, `preview-full-${lane}`)
      rmSync(target, { recursive: true, force: true })
      const code = await commandMain(["lane-start", target, lane], laneEnv,
        { checkoutOf: () => ({ head: SHA, dirty: 0 }), listCurrentCheckout: () => ({ [lane]: [t] }), captureRunnerInfo: capture })
      assert.equal(code, 0, name)
      for (const file of ["selection.json", "selection.txt", "lane-start.json", "runner-info.json"]) assert.ok(existsSync(join(target, file)), `${name}: ${file}`)
      assert.equal(JSON.parse(readFileSync(join(target, "lane-start.json"), "utf8")).selection.count, 1, name)
      const info = JSON.parse(readFileSync(join(target, "runner-info.json"), "utf8"))
      assert.equal(info.lane, lane, name)
      check(info)
    }
    // A runner-info.json that cannot be written does not stop lane-start either.
    assert.doesNotThrow(() => recordRunnerInfo(join(temp, "absent", "dir"), lane, laneEnv, () => runnerInfo(lane)))
  } finally { rmSync(temp, { recursive: true, force: true }) }
})

// lane-start lists the whole partition and saves only its own lane's part. Every lane of the listed partition has its own
// tests, so that a lane-start that saved another lane's part (for example pages-chromium-1's part in pages-chromium-2)
// gives a different selection.json and selection.txt.
test("lane-start of each lane in LANES saves exactly that lane's part of the selection in both scopes", async (t) => {
  t.mock.method(console, "log", () => {})
  const byLane = Object.fromEntries(Object.keys(LANES).map((lane) => [lane, LANES[lane].projects.map((project) =>
    rawTest(project, PAGES_SHARD_FILE[lane] ?? `${lane}.spec.ts`, `${lane} works`))]))
  const temp = mkdtempSync(join(tmpdir(), "parallel-lane-start-selection-"))
  try {
    for (const scope of [LANE_SCOPES.full, LANE_SCOPES.scoped]) for (const lane of Object.keys(LANES)) {
      const target = join(temp, `${scope.prefix}-${lane}`)
      const code = await commandMain(["lane-start", target, lane], { ...env, GITHUB_JOB: scope.job, RUNNER_TEMP: temp,
        PREVIEW_TEST_PORT: "5489", RUNNER_OS: "Linux", RUNNER_ARCH: "X64" }, { checkoutOf: () => ({ head: SHA, dirty: 0 }),
        listCurrentCheckout: () => structuredClone(byLane), captureRunnerInfo: () => runnerInfo(lane) })
      assert.equal(code, 0, `${scope.job} ${lane}`)
      const expected = selectionEvidence(byLane, lane)
      assert.deepEqual(JSON.parse(readFileSync(join(target, "selection.json"), "utf8")), expected.selected, `${scope.job} ${lane}`)
      assert.equal(readFileSync(join(target, "selection.txt"), "utf8"), expected.list, `${scope.job} ${lane}`)
      const record = JSON.parse(readFileSync(join(target, "lane-start.json"), "utf8"))
      assert.deepEqual([record.lane, record.selection.count, record.selection.listSha256], [lane, byLane[lane].length, hash(expected.list)],
        `${scope.job} ${lane}`)
    }
  } finally { rmSync(temp, { recursive: true, force: true }) }
})

// The profiled lanes as parallel-lane.sh runs them: PREVIEW_TRACE_PROFILE instead of the CLI --trace.
const profiledUse = () => ({ trace: { mode: "retain-on-failure", screenshots: false, snapshots: true, sources: true, attachments: true },
  screenshot: "only-on-failure" })
const chromiumProfile = () => ({ name: "chromium-desktop-noscreencast", trace: "retain-on-failure", desktop: profiledUse() })
const webkitProfile = () => ({ name: "webkit-desktop-noscreencast", trace: "retain-on-failure", webkit: profiledUse() })
// lane → [profile metadata, profiled project, the other profile]
const PROFILED = { "patterns-chromium-desktop": [chromiumProfile, "desktop", webkitProfile],
  "patterns-webkit": [webkitProfile, "webkit", chromiumProfile], "pages-webkit-1": [webkitProfile, "webkit", chromiumProfile],
  "pages-webkit-2": [webkitProfile, "webkit", chromiumProfile], "pages-webkit-3": [webkitProfile, "webkit", chromiumProfile] }
// lane → a project of the lane used for the selected test
const UNPROFILED = { ssr: "webkit", "patterns-chromium-mobile": "mobile", "pages-chromium-1": "desktop", "pages-chromium-2": "mobile",
  "pages-chromium-3": "desktop",
  "components-chromium": "desktop", "components-webkit": "webkit" }
const ALL_PROJECTS = ["desktop", "mobile", "webkit", "webkit-mobile"]
const engine = (s) => { s.runtimeVersions.browserVersions = Object.fromEntries(enginesForLane(s.lane).map((e) => [e, checkout.browserVersions[e]])) }
const withProfile = (s, metadata) => {
  s.report.config.argv = s.report.config.argv.filter((arg) => arg !== "--trace=retain-on-failure")
  s.report.config.metadata = { ci: { commitHash: SHA }, previewTraceProfile: metadata }
  s.start.command = { ...s.start.command, trace: { profile: metadata.name } }
  s.end.command = { ...s.end.command, trace: { profile: metadata.name } }
}
const profiled = (change = () => {}, lane = "patterns-webkit", project = PROFILED[lane][1]) =>
  judged((s) => { engine(s); withProfile(s, PROFILED[lane][0]()); change(s) }, lane, project)
const plain = (change, lane, project) => judged((s) => { engine(s); change(s) }, lane, project)

test("both Patterns Chromium projects have independent authenticated job and command identities", () => {
  for (const project of ["desktop", "mobile"]) {
    const lane = `patterns-chromium-${project}`
    // patterns-chromium-desktop runs with its trace profile (parallel-lane.sh); patterns-chromium-mobile keeps the CLI trace
    const run = (change) => project === "desktop" ? profiled(change, lane, project) : judged(change, lane, project)
    assert.deepEqual(run(() => {}).reasons, [])
    assert.match(run((s) => { s.job.name = "preview-full-run1 (patterns-chromium)" }).reasons.join("\n"), /GitHub matrix job/)
    assert.match(run((s) => { s.report.config.argv.push(`--project=${project === "desktop" ? "mobile" : "desktop"}`) }).reasons.join("\n"), /Playwright invocation differs/)
  }
})

test("only patterns-chromium-desktop, patterns-webkit and pages-webkit-1 to -3 are judged with a trace profile and without the CLI trace", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(TRACE_PROFILES)),
    { "chromium-desktop-noscreencast": chromiumProfile(), "webkit-desktop-noscreencast": webkitProfile() })
  assert.deepEqual({ ...TRACE_PROFILE_LANES }, { "patterns-chromium-desktop": "chromium-desktop-noscreencast",
    "patterns-webkit": "webkit-desktop-noscreencast", "pages-webkit-1": "webkit-desktop-noscreencast",
    "pages-webkit-2": "webkit-desktop-noscreencast", "pages-webkit-3": "webkit-desktop-noscreencast" })
  assert.deepEqual(Object.keys(LANES).sort(), [...Object.keys(PROFILED), ...Object.keys(UNPROFILED)].sort())
  for (const lane of Object.keys(LANES)) {
    assert.deepEqual(laneTrace(lane), PROFILED[lane] ? { profile: PROFILED[lane][0]().name } : "retain-on-failure", lane)
    assert.deepEqual(JSON.parse(JSON.stringify(laneTraceProfile(lane) ?? null)), PROFILED[lane]?.[0]() ?? null, lane)
  }
  for (const lane of ["patterns-chromium", "pages-webkit", "pages-webkit-4", "pages", "webkit", "__proto__", "constructor", "toString", ""]) {
    assert.equal(laneTraceProfile(lane), undefined, lane)
    assert.equal(laneTrace(lane), "retain-on-failure", lane)
  }
  for (const lane of Object.keys(PROFILED)) {
    for (const project of LANES[lane].projects) assert.deepEqual(profiled(() => {}, lane, project).reasons, [], `${lane} ${project}`)
    // the conventional full-trace evidence of this lane is no longer the fixed lane
    const conventional = plain(() => {}, lane, PROFILED[lane][1]).reasons.join("\n")
    for (const reason of [new RegExp(`${lane} start: command or projects differ`), new RegExp(`${lane} end: command or projects differ`),
      /Playwright invocation differs/, /Playwright trace profile differs from the lane/]) assert.match(conventional, reason, lane)
  }
})

test("profiled lanes reject an unintended CLI trace, a changed or swapped profile and other projects", () => {
  for (const [lane, [, key, other]] of Object.entries(PROFILED)) {
    const otherProjects = ALL_PROJECTS.filter((project) => project !== key)
    const extra = LANES[lane].projects.includes("webkit") ? "desktop" : "mobile"
    const cases = [
      ["CLI full trace", (s) => { s.report.config.argv.push("--trace=retain-on-failure") }, /Playwright invocation differs/],
      ["CLI trace on", (s) => { s.report.config.argv.push("--trace=on") }, /Playwright invocation differs/],
      ["CLI trace before projects", (s) => { s.report.config.argv.splice(5, 0, "--trace=retain-on-failure") }, /Playwright invocation differs/],
      ["profile missing", (s) => { delete s.report.config.metadata.previewTraceProfile }, /trace profile differs/],
      ["metadata missing", (s) => { delete s.report.config.metadata }, /trace profile differs/],
      ["screencast kept", (s) => { s.report.config.metadata.previewTraceProfile[key].trace.screenshots = true }, /trace profile differs/],
      ["DOM snapshots dropped", (s) => { s.report.config.metadata.previewTraceProfile[key].trace.snapshots = false }, /trace profile differs/],
      ["sources dropped", (s) => { s.report.config.metadata.previewTraceProfile[key].trace.sources = false }, /trace profile differs/],
      ["attachments dropped", (s) => { s.report.config.metadata.previewTraceProfile[key].trace.attachments = false }, /trace profile differs/],
      ["PNG dropped", (s) => { delete s.report.config.metadata.previewTraceProfile[key].screenshot }, /trace profile differs/],
      ["mode on", (s) => { s.report.config.metadata.previewTraceProfile[key].trace.mode = "on" }, /trace profile differs/],
      ["other projects without full trace", (s) => { s.report.config.metadata.previewTraceProfile.trace = "off" }, /trace profile differs/],
      ...otherProjects.map((project) => [`${project} also changed`, (s) => {
        s.report.config.metadata.previewTraceProfile[project] = s.report.config.metadata.previewTraceProfile[key] }, /trace profile differs/]),
      ...otherProjects.map((project) => [`moved to ${project}`, (s) => { const metadata = s.report.config.metadata.previewTraceProfile
        metadata[project] = metadata[key]; delete metadata[key] }, /trace profile differs/]),
      ["other profile name", (s) => { s.report.config.metadata.previewTraceProfile.name = "desktop-noscreencast" }, /trace profile differs/],
      ["swapped profile", (s) => { withProfile(s, other()) },
        new RegExp(`${lane} start: command or projects differ[\\s\\S]*${lane} end: command or projects differ[\\s\\S]*Playwright trace profile differs`)],
      ["swapped profile metadata only", (s) => { s.report.config.metadata.previewTraceProfile = other() }, /trace profile differs/],
      ["record keeps CLI trace", (s) => { s.start.command = { ...s.start.command, trace: "retain-on-failure" } }, new RegExp(`${lane} start: command or projects differ`)],
      ["record other profile", (s) => { s.end.command = { ...s.end.command, trace: { profile: "desktop-noscreencast" } } }, new RegExp(`${lane} end: command or projects differ`)],
      ["record swapped profile", (s) => { s.start.command = { ...s.start.command, trace: { profile: other().name } } }, new RegExp(`${lane} start: command or projects differ`)],
      [`${extra} project added`, (s) => { s.report.config.argv.splice(6, 0, `--project=${extra}`) }, /Playwright invocation differs/],
      [`${extra} project run`, (s) => { s.report.config.filteredProjects.push({ name: extra }) }, /Playwright configuration differs/],
    ]
    if (LANES[lane].projects.length === 2) cases.push(["desktop webkit only", (s) => { s.report.config.filteredProjects = [{ name: "webkit" }]
      s.report.config.argv = s.report.config.argv.filter((arg) => arg !== "--project=webkit-mobile") },
    /Playwright configuration differs[\s\S]*Playwright invocation differs/])
    for (const [name, change, reason] of cases) assert.match(profiled(change, lane).reasons.join("\n"), reason, `${lane}: ${name}`)
  }
})

test("lanes other than the profiled lanes keep the CLI full trace and reject either trace profile", () => {
  for (const [lane, project] of Object.entries(UNPROFILED)) {
    assert.deepEqual(plain(() => {}, lane, project).reasons, [], lane)
    assert.match(plain((s) => { s.report.config.argv.pop() }, lane, project).reasons.join("\n"), /Playwright invocation differs/, lane)
    for (const metadata of [chromiumProfile, webkitProfile]) {
      const where = `${lane} ${metadata().name}`
      assert.match(plain((s) => { s.report.config.metadata = { previewTraceProfile: metadata() } }, lane, project).reasons.join("\n"),
        /trace profile differs/, where)
      assert.match(plain((s) => { s.start.command = { ...s.start.command, trace: { profile: metadata().name } } }, lane, project)
        .reasons.join("\n"), new RegExp(`${lane} start: command or projects differ`), where)
      // the whole lane run as parallel-lane.sh runs a profiled lane
      const reasons = plain((s) => { withProfile(s, metadata()) }, lane, project).reasons.join("\n")
      for (const reason of [new RegExp(`${lane} start: command or projects differ`), new RegExp(`${lane} end: command or projects differ`),
        /Playwright invocation differs/, /Playwright trace profile differs from the lane/]) assert.match(reasons, reason, where)
    }
  }
})

// A lane's evidence as parallel-lane.sh writes it for the lane name in the given scope (trace profile, scoped paths).
const laneEvidence = (change, lane, scope = LANE_SCOPES.full) => judged((s) => { engine(s)
  if (PROFILED[lane]) withProfile(s, PROFILED[lane][0]())
  if (scope === LANE_SCOPES.scoped) scopedEvidence(s)
  change(s) }, lane, PROFILED[lane]?.[1] ?? UNPROFILED[lane], scope)
// The lane run with n Playwright workers: the report's config and argv, both lane records and the log.
const withWorkers = (s, n) => {
  s.report.config.workers = n
  s.report.config.argv = s.report.config.argv.map((arg) => arg.startsWith("--workers=") ? `--workers=${n}` : arg)
  s.start.command = { ...s.start.command, workers: n }
  s.end.command = { ...s.end.command, workers: n }
  s.log = s.log.replace(/ using [0-9]+ workers/, ` using ${n} workers`)
}
const workersReasons = (lane) => [new RegExp(`${lane} start: command or projects differ`), new RegExp(`${lane} end: command or projects differ`),
  /Playwright configuration differs/, /Playwright invocation differs/]

test("each lane is judged with its own LANES workers, 3 for ssr and 2 for the WebKit and Chromium lanes, in both scopes", async () => {
  assert.deepEqual(Object.fromEntries(Object.entries(LANES).map(([lane, { workers }]) => [lane, workers])), LANE_WORKERS)
  for (const lane of Object.keys(LANES)) for (const scope of Object.values(LANE_SCOPES)) {
    const s = laneFixture((state) => { engine(state); if (PROFILED[lane]) withProfile(state, PROFILED[lane][0]())
      if (scope === LANE_SCOPES.scoped) scopedEvidence(state) }, lane, PROFILED[lane]?.[1] ?? UNPROFILED[lane])
    try {
      const report = JSON.parse(readFileSync(join(s.dir, "report.json"), "utf8"))
      assert.equal(report.config.workers, LANE_WORKERS[lane], `${lane} ${scope.job}`)
      assert.equal(report.config.argv.filter((arg) => arg.startsWith("--workers=")).join(), `--workers=${LANE_WORKERS[lane]}`, `${lane} ${scope.job}`)
      assert.deepEqual(inspectLane({ dir: s.dir, lane, env, checkout, selection: s.selection, laneListing: s.laneListing, job: s.job,
        artifact: s.artifact, scope }).reasons, [], `${lane} ${scope.job}`)
    } finally { rmSync(s.dir, { recursive: true, force: true }) }
  }
  // lane-start records the lane's own workers in lane-start.json
  const temp = mkdtempSync(join(tmpdir(), "parallel-lane-start-workers-"))
  try {
    for (const [lane, project] of [["components-chromium", "desktop"], ["components-webkit", "webkit"], ["pages-webkit-1", "webkit-mobile"]]) {
      const target = join(temp, `preview-full-${lane}`)
      const code = await commandMain(["lane-start", target, lane], { ...env, GITHUB_JOB: "preview-full-lane", RUNNER_TEMP: temp,
        PREVIEW_TEST_PORT: "5489", RUNNER_OS: "Linux", RUNNER_ARCH: "X64" }, { checkoutOf: () => ({ head: SHA, dirty: 0 }),
        listCurrentCheckout: () => ({ [lane]: [rawTest(project, "example.spec.ts", "works")] }), captureRunnerInfo: () => runnerInfo(lane) })
      assert.equal(code, 0, lane)
      assert.equal(JSON.parse(readFileSync(join(target, "lane-start.json"), "utf8")).command.workers, LANE_WORKERS[lane], lane)
    }
  } finally { rmSync(temp, { recursive: true, force: true }) }
})

// Both directions: a WebKit or Chromium lane run with 3 workers and the ssr lane run with 2 workers. The outcome of every
// lane and scope is compared as one table so that a lane which is accepted, or rejected for fewer reasons, is listed.
test("a lane run with the other lanes' workers is rejected by the full and the scoped lane checks in both directions", () => {
  const outcome = (reasons, patterns) => patterns.filter((pattern) => pattern.test(reasons.join("\n"))).map(String)
  const actual = {}
  const expected = {}
  for (const lane of Object.keys(LANES)) for (const scope of Object.values(LANE_SCOPES)) {
    const other = LANE_WORKERS[lane] === 2 ? 3 : 2
    const key = `${lane} ${scope.job} workers=${other}`
    actual[key] = {
      run: outcome(laneEvidence((s) => withWorkers(s, other), lane, scope).reasons, workersReasons(lane)),
      reportConfig: outcome(laneEvidence((s) => { s.report.config.workers = other }, lane, scope).reasons, [/Playwright configuration differs/]),
      argv: outcome(laneEvidence((s) => { s.report.config.argv = s.report.config.argv.map((arg) =>
        arg.startsWith("--workers=") ? `--workers=${other}` : arg) }, lane, scope).reasons, [/Playwright invocation differs/]),
      startRecord: outcome(laneEvidence((s) => { s.start.command = { ...s.start.command, workers: other } }, lane, scope).reasons,
        [new RegExp(`${lane} start: command or projects differ`)]),
      endRecord: outcome(laneEvidence((s) => { s.end.command = { ...s.end.command, workers: other } }, lane, scope).reasons,
        [new RegExp(`${lane} end: command or projects differ`)]),
    }
    expected[key] = { run: workersReasons(lane).map(String), reportConfig: [String(/Playwright configuration differs/)],
      argv: [String(/Playwright invocation differs/)], startRecord: [String(new RegExp(`${lane} start: command or projects differ`))],
      endRecord: [String(new RegExp(`${lane} end: command or projects differ`))] }
  }
  assert.deepEqual(actual, expected)
})

// listLaneCheckout itself, not the deps.listLaneCheckout replacement that the judges' tests use: only spawnSync is replaced.
// The replacement records the Playwright arguments and returns the --list report that Playwright writes for them
// (config.workers from --workers, config.argv from the arguments); `change` then edits that report. The outcome is the
// number of listed tests or the thrown message.
function listLane(lane, change = () => {}) {
  const calls = []
  const t = rawTest(LANES[lane].projects[0], "example.spec.ts", "works")
  const spawn = (executable, args, options) => {
    calls.push({ executable, args, cwd: options.cwd })
    const report = testReport(t)
    report.config.filteredProjects = LANES[lane].projects.map((name) => ({ name }))
    const workers = args.filter((arg) => arg.startsWith("--workers="))
    report.config.workers = workers.length === 1 ? Number(workers[0].slice("--workers=".length)) : null
    report.config.argv = [executable, join(options.cwd, args[0]), ...args.slice(1)]
    change(report)
    return { status: 0, stdout: JSON.stringify(report), stderr: "" }
  }
  let outcome
  try {
    outcome = listLaneCheckout("/repo", lane, selectionEvidence({ [lane]: [t] }, lane), checkout.packages["@playwright/test"], spawn).length
  } catch (error) { outcome = error.message }
  return { calls, outcome }
}

test("listLaneCheckout passes each lane's LANES workers to Playwright and accepts the listing of that value", () => {
  const actual = {}
  const expected = {}
  for (const lane of Object.keys(LANES)) {
    const { calls, outcome } = listLane(lane)
    actual[lane] = { calls: calls.length, executable: calls[0]?.executable, cwd: calls[0]?.cwd,
      projects: calls[0]?.args.filter((arg) => arg.startsWith("--project=")),
      workers: calls[0]?.args.filter((arg) => arg.startsWith("--workers=")), outcome }
    expected[lane] = { calls: 1, executable: process.execPath, cwd: "/repo",
      projects: LANES[lane].projects.map((name) => `--project=${name}`), workers: [`--workers=${LANE_WORKERS[lane]}`], outcome: 1 }
  }
  assert.deepEqual(actual, expected)
})

test("listLaneCheckout rejects a listing whose config.workers or argv --workers is the other lanes' value, in both directions", () => {
  const actual = {}
  const expected = {}
  for (const lane of Object.keys(LANES)) {
    const other = LANE_WORKERS[lane] === 2 ? 3 : 2
    actual[lane] = {
      configWorkers: listLane(lane, (report) => { report.config.workers = other }).outcome,
      argvWorkers: listLane(lane, (report) => { report.config.argv = report.config.argv.map((arg) =>
        arg.startsWith("--workers=") ? `--workers=${other}` : arg) }).outcome,
    }
    expected[lane] = { configWorkers: `${lane} same-project listing configuration differs`,
      argvWorkers: `${lane} same-project listing configuration differs` }
  }
  assert.deepEqual(actual, expected)
})

test("same-project listing authenticates merged spec IDs without using a different project representative", () => {
  const changedRepresentative = judged((s) => { s.selection.selected[0].playwrightId = "all-project-id"
    s.selection.selected[0].id = `desktop\0example.spec.ts\0all-project-id\0works`
    s.start.selection.jsonSha256 = hash(JSON.stringify(s.selection.selected) + "\n") })
  assert.deepEqual(changedRepresentative.reasons, [])
  for (const change of [
    (s) => { s.report.suites[0].specs[0].id = "unlisted-id" },
    (s) => { s.laneListing[0].playwrightId = "unlisted-id" },
    (s) => { s.laneListing.push(structuredClone(s.laneListing[0])) },
    (s) => { s.laneListing = [] },
  ]) assert.notEqual(judged(change).reasons.length, 0)
})

test("checked-in runtime diagnostic annotations preserve raw page and pointer error checks", () => {
  const consoleAnnotation = { type: "console-environment", description: "検品の環境から出たコンソールのエラー 3 件（記録だけ）" }
  const withConsole = (s) => {
    s.report.suites[0].specs[0].tests[0].annotations = [consoleAnnotation]
    s.report.suites[0].specs[0].tests[0].results[0].annotations = [consoleAnnotation]
    s.log = 'PAGE-ERRORS {"unexplained":0,"consoleProduct":0,"consoleEnvironment":3}\nRunning 1 test using 3 workers\n  1 passed (1s)\n'
  }
  assert.deepEqual(judged(withConsole).reasons, [])
  const staticAnnotation = { type: "note", description: "checked-in expectation" }
  const withStatic = (s) => {
    withConsole(s)
    s.selection.selected[0].annotations = [staticAnnotation]
    s.laneListing[0].annotations = [staticAnnotation]
    s.start.selection.jsonSha256 = hash(JSON.stringify(s.selection.selected) + "\n")
    s.report.suites[0].specs[0].tests[0].annotations.unshift(staticAnnotation)
    s.report.suites[0].specs[0].tests[0].results[0].annotations.unshift(staticAnnotation)
  }
  assert.deepEqual(judged(withStatic).reasons, [])
  assert.match(judged((s) => {
    withStatic(s)
    s.report.suites[0].specs[0].tests[0].annotations[0] = { type: "note", description: "changed" }
  }).reasons.join("\n"), /test annotations changed/)
  for (const annotation of [
    { type: "skip", description: "runtime skip" },
    { type: "fixme", description: "runtime fixme" },
    { type: "retry", description: "runtime retry" },
    { type: "unexpected-diagnostic", description: "recorded" },
    { type: "console-environment", description: "unverified console error" },
    { type: "webkit-non-finite-pointer-event", description: "座標が有限でないイベント 0 件、そのうえで Playwright の expectHitTarget で起きた例外 0 件（webkit 27.2）" },
  ]) {
    const result = judged((s) => { withConsole(s); s.report.suites[0].specs[0].tests[0].annotations.push(annotation) })
    assert.match(result.reasons.join("\n"), /test annotations changed/)
  }
  for (const badLog of [
    'PAGE-ERRORS {"unexplained":1,"consoleProduct":0,"consoleEnvironment":3}\n',
    'PAGE-ERRORS {"unexplained":0,"consoleProduct":1,"consoleEnvironment":3}\n',
    'POINTER-GUARD {"test":"example.spec.ts","delivered":null}\n',
  ]) {
    const result = judged((s) => { withConsole(s); s.log = badLog + s.log })
    assert.match(result.reasons.join("\n"), /product, Vite or environment anomaly in raw log/)
  }
  for (const annotation of [
    { type: "pointer-guard", description: "locator.click：1 回目で入力が届いた（12ms）" },
    { type: "resize-observer-notification", description: "ResizeObserver の通知の持ち越し 1 件（外側の Overlay の動きと、幅がトリガーに従うメニューが重なった。記録だけ。Dialog）" },
    { type: "webkit-non-finite-pointer-event", description: "座標が有限でないイベント 1 件、そのうえで Playwright の expectHitTarget で起きた例外 0 件（webkit 27.2）" },
    { type: "field-sizing", description: "supported" },
  ]) assert.deepEqual(judged((s) => {
    s.report.suites[0].specs[0].tests[0].annotations = [annotation]
  }).reasons, [], annotation.type)
})

// preview/tests/advanced.spec.ts (expectVisibleControlsNamed) records the two Locator.count() values it compares:
// test.info().annotations.push({ type: "named-controls", description: `visible=${total} roleMatched=${roleMatched}` }).
test("a named-controls annotation is accepted only as the two counts that advanced.spec.ts records", () => {
  const reasons = (annotation, planned = false) => judged((s) => {
    const listed = { type: "note", description: "checked-in expectation" }
    if (planned) {
      s.selection.selected[0].annotations = [listed]
      s.laneListing[0].annotations = [listed]
      s.start.selection.jsonSha256 = hash(JSON.stringify(s.selection.selected) + "\n")
    }
    s.report.suites[0].specs[0].tests[0].annotations = [...(planned ? [listed] : []), annotation]
    s.report.suites[0].specs[0].tests[0].results[0].annotations = [...(planned ? [listed] : []), annotation]
  }).reasons
  // Decimal counts without a leading zero; 0 is a count; the two values are read by separate calls, so either may be larger.
  for (const description of ["visible=12 roleMatched=12", "visible=0 roleMatched=0", "visible=7 roleMatched=3",
    "visible=3 roleMatched=7", "visible=1024 roleMatched=10"]) {
    assert.deepEqual(reasons({ type: "named-controls", description }), [], description)
    assert.deepEqual(reasons({ type: "named-controls", description }, true), [], `${description} after a listed annotation`)
  }
  for (const annotation of [
    { type: "named-controls", description: "" },
    { type: "named-controls", description: "visible=12" },
    { type: "named-controls", description: "visible=12 roleMatched=" },
    { type: "named-controls", description: "visible=012 roleMatched=12" },
    { type: "named-controls", description: "visible=12 roleMatched=00" },
    { type: "named-controls", description: "visible=-1 roleMatched=0" },
    { type: "named-controls", description: "visible=1.5 roleMatched=1" },
    { type: "named-controls", description: "visible=12, roleMatched=12" },
    { type: "named-controls", description: "visible=12  roleMatched=12" },
    { type: "named-controls", description: "roleMatched=12 visible=12" },
    { type: "named-controls", description: " visible=12 roleMatched=12" },
    { type: "named-controls", description: "visible=12 roleMatched=12 " },
    { type: "named-controls", description: "visible=12 roleMatched=12\n" },
    { type: "named-controls", description: "visible=１２ roleMatched=12" },
    // the names are lower-case visible and camel-case roleMatched, as advanced.spec.ts writes them
    { type: "named-controls", description: "VISIBLE=12 ROLEMATCHED=12" },
    { type: "named-controls", description: "Visible=12 roleMatched=12" },
    { type: "named-controls", description: "visible=12 rolematched=12" },
    // exactly the two counts: no item before, between or after them
    { type: "named-controls", description: "visible=12 roleMatched=12 extra=1" },
    { type: "named-controls", description: "visible=12 roleMatched=12 hidden=0" },
    { type: "named-controls", description: "visible=12 roleMatched=12 visible=12" },
    { type: "named-controls", description: "visible=12 hidden=0 roleMatched=12" },
    { type: "named-controls", description: "extra=1 visible=12 roleMatched=12" },
    { type: "named-controls", description: 12 },
    { type: "named-controls" },
    { type: "named-controls", description: "visible=12 roleMatched=12", note: "extra key" },
    { type: "Named-controls", description: "visible=12 roleMatched=12" },
    { type: "named-control", description: "visible=12 roleMatched=12" },
    { type: "skip", description: "visible=12 roleMatched=12" },
    { type: "fixme", description: "visible=12 roleMatched=12" },
  ]) assert.match(reasons(annotation).join("\n"), /test annotations changed/, JSON.stringify(annotation))
})

test("the registered runtime annotation types are exactly the checked-in diagnostics", () => {
  assert.deepEqual([...RUNTIME_DIAGNOSTIC_TYPES].sort(), ["console-environment", "field-sizing", "intl-calls", "named-controls",
    "pointer-guard", "resize-observer-notification", "select-closing", "select-open", "select-reopened",
    "webkit-non-finite-pointer-event"])
  // the lookup is by own key: names of Object.prototype and near names are not registered types
  for (const type of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf", "intl-call", "Intl-calls", "intl-calls ",
    "select", "select-moved", "select-opened", "select-closed", "select-closing-anchor", ""])
    assert.equal(runtimeDiagnostic({ type, description: "{}" }), false, JSON.stringify(type))
})

// Descriptions recorded by run 48730528889 (ba3e37f merged on main 65785c8): pages-analytics-overview.spec.ts and
// pages-analytics-comparison.spec.ts (PR #59) and select-closing-anchor.spec.ts (PR #60).
const recordedState = (transform, availableHeight, triggerY, popupY) =>
  ({ height: 384, transform, availableHeight, triggerY, popupY, scrollY: 0 })
const recordedFollows = JSON.stringify({ before: recordedState("translate(16px, 306.666667px)", "488.234375px", 262.8, 306.7),
  after: recordedState("translate(16px, 298.666667px)", "496.234375px", 254.8, 298.7), notices: [] })
const closingState = (triggerY, popupY) => ({ height: 347, transform: "translate(16px, 307px)", availableHeight: "347.234375px",
  triggerY, popupY, scrollY: 0 })
const recordedClosing = JSON.stringify({ opened: closingState(262.8, 307), closing: closingState(262.8, 307),
  moved: closingState(254.8, 306.8), order: "after the position update", notices: [] })
const ACCEPTED_RUNTIME_ANNOTATIONS = [
  { type: "intl-calls", description: '{"dateTimeFormats":85,"formatToParts":1629}' },
  { type: "intl-calls", description: '{"dateTimeFormats":217,"formatToParts":4628}' },
  { type: "intl-calls", description: '{"dateTimeFormats":0,"formatToParts":0}' },
  // intlCallsAtReady returns null when the count was not recorded; the test then fails on its own expectation
  { type: "intl-calls", description: "null" },
  { type: "select-open", description: recordedFollows },
  { type: "select-reopened", description: recordedFollows },
  { type: "select-open", description: JSON.stringify({ ...JSON.parse(recordedFollows), notices: [1520, 1534] }) },
  { type: "select-closing", description: recordedClosing },
  { type: "select-closing", description: JSON.stringify({ ...JSON.parse(recordedClosing), order: "no position update in 1 s", notices: [812] }) },
]

test("the runtime annotations of PR #59 and PR #60 are accepted only as the descriptions their tests write", () => {
  const reasons = (annotations, planned = false) => judged((s) => {
    const listed = { type: "note", description: "checked-in expectation" }
    if (planned) {
      s.selection.selected[0].annotations = [listed]
      s.laneListing[0].annotations = [listed]
      s.start.selection.jsonSha256 = hash(JSON.stringify(s.selection.selected) + "\n")
    }
    s.report.suites[0].specs[0].tests[0].annotations = [...(planned ? [listed] : []), ...annotations]
    s.report.suites[0].specs[0].tests[0].results[0].annotations = [...(planned ? [listed] : []), ...annotations]
  }).reasons
  for (const annotation of ACCEPTED_RUNTIME_ANNOTATIONS) {
    assert.equal(runtimeDiagnostic(annotation), true, JSON.stringify(annotation))
    assert.deepEqual(reasons([annotation]), [], JSON.stringify(annotation))
    assert.deepEqual(reasons([annotation], true), [], `${JSON.stringify(annotation)} after a listed annotation`)
  }
  // select-closing-anchor.spec.ts appends select-open and, in another test, select-reopened; one test with several is accepted too
  assert.deepEqual(reasons(ACCEPTED_RUNTIME_ANNOTATIONS.slice(4, 6)), [])
  const follows = JSON.parse(recordedFollows)
  const closing = JSON.parse(recordedClosing)
  const without = (value, key) => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key))
  for (const annotation of [
    { type: "intl-calls", description: "" },
    { type: "intl-calls", description: "85 1629" },
    { type: "intl-calls", description: '{"dateTimeFormats":85}' },
    { type: "intl-calls", description: '{"formatToParts":1629,"dateTimeFormats":85}' },
    { type: "intl-calls", description: '{"dateTimeFormats":85,"formatToParts":1629,"atReady":null}' },
    { type: "intl-calls", description: '{"dateTimeFormats":85, "formatToParts":1629}' },
    { type: "intl-calls", description: '{"dateTimeFormats":85,"formatToParts":1629}\n' },
    { type: "intl-calls", description: '{"dateTimeFormats":-1,"formatToParts":1629}' },
    { type: "intl-calls", description: '{"dateTimeFormats":8.5,"formatToParts":1629}' },
    { type: "intl-calls", description: '{"dateTimeFormats":"85","formatToParts":1629}' },
    { type: "intl-calls", description: '{"dateTimeFormats":85.0,"formatToParts":1629}' },
    { type: "intl-calls", description: "[85,1629]" },
    { type: "intl-calls", description: "{}" },
    { type: "intl-calls", description: "Null" },
    { type: "intl-calls", description: null },
    { type: "intl-calls" },
    { type: "intl-calls", description: "null", note: "extra key" },
    { type: "select-open", description: recordedClosing },
    { type: "select-closing", description: recordedFollows },
    { type: "select-open", description: JSON.stringify(without(follows, "notices")) },
    { type: "select-open", description: JSON.stringify({ ...follows, extra: 1 }) },
    { type: "select-open", description: JSON.stringify({ after: follows.after, before: follows.before, notices: [] }) },
    { type: "select-open", description: JSON.stringify({ ...follows, before: without(follows.before, "scrollY") }) },
    { type: "select-open", description: JSON.stringify({ ...follows, before: { ...follows.before, extra: 0 } }) },
    { type: "select-open", description: JSON.stringify({ ...follows, before: { ...follows.before, height: 383.5 } }) },
    { type: "select-open", description: JSON.stringify({ ...follows, before: { ...follows.before, height: null } }) },
    { type: "select-open", description: JSON.stringify({ ...follows, before: { ...follows.before, transform: 0 } }) },
    { type: "select-open", description: JSON.stringify({ ...follows, before: { ...follows.before, triggerY: "262.8" } }) },
    { type: "select-open", description: JSON.stringify({ ...follows, notices: [12.5] }) },
    { type: "select-open", description: JSON.stringify({ ...follows, notices: ["12"] }) },
    { type: "select-open", description: JSON.stringify({ ...follows, notices: {} }) },
    { type: "select-reopened", description: JSON.stringify(follows, null, 1) },
    { type: "select-closing", description: JSON.stringify({ ...closing, order: "after a position update" }) },
    { type: "select-closing", description: JSON.stringify(without(closing, "order")) },
    { type: "select-closing", description: JSON.stringify({ ...closing, moved: follows.before, extra: true }) },
    { type: "select-closing", description: JSON.stringify({ ...closing, opened: [] }) },
    { type: "select-reopened", description: JSON.stringify({ ...follows, after: { ...follows.after, height: null } }) },
    { type: "select-closing", description: JSON.stringify({ ...closing, opened: { ...closing.opened, transform: 0 } }) },
    { type: "select-closing", description: JSON.stringify({ ...closing, closing: { ...closing.closing, popupY: "307" } }) },
    { type: "select-closing", description: JSON.stringify({ ...closing, moved: { ...closing.moved, scrollY: null } }) },
    { type: "console-environment", description: ["検品の環境から出たコンソールのエラー 1 件（記録だけ）"] },
    // a registered description under an unregistered type
    { type: "select-moved", description: recordedFollows },
    { type: "intl-call", description: '{"dateTimeFormats":85,"formatToParts":1629}' },
    { type: "skip", description: recordedFollows },
  ]) assert.match(reasons([annotation]).join("\n"), /test annotations changed/, JSON.stringify(annotation))
})

test("a changed planned annotation or an unregistered runtime type is rejected next to registered runtime annotations", () => {
  const listed = { type: "issue", description: "checked-in expectation" }
  const reasons = (runtime, planned = [listed]) => judged((s) => {
    s.selection.selected[0].annotations = [listed]
    s.laneListing[0].annotations = [listed]
    s.start.selection.jsonSha256 = hash(JSON.stringify(s.selection.selected) + "\n")
    s.report.suites[0].specs[0].tests[0].annotations = [...planned, ...runtime]
    s.report.suites[0].specs[0].tests[0].results[0].annotations = [...planned, ...runtime]
  }).reasons
  const registered = ACCEPTED_RUNTIME_ANNOTATIONS.slice(0, 1).concat(ACCEPTED_RUNTIME_ANNOTATIONS.slice(4, 5))
  assert.deepEqual(reasons(registered), [])
  // the planned (listed) annotation changed, dropped, moved after the runtime ones or duplicated
  for (const [runtime, planned] of [
    [registered, [{ ...listed, description: "changed" }]],
    [registered, [{ ...listed, type: "note" }]],
    [registered, []],
    [[...registered, listed], []],
    [registered, [listed, listed]],
  ]) assert.match(reasons(runtime, planned).join("\n"), /test annotations changed/, JSON.stringify({ runtime, planned }))
  // an unregistered runtime type before, between or after registered runtime annotations
  const unregistered = { type: "unexpected-diagnostic", description: "recorded" }
  for (const runtime of [[unregistered, ...registered], [registered[0], unregistered, registered[1]], [...registered, unregistered]])
    assert.match(reasons(runtime).join("\n"), /test annotations changed/, JSON.stringify(runtime))
})

const SOURCE_EXTENSIONS = /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/
const ANNOTATION_READS = new Set(["filter", "map", "some", "every", "find", "findIndex", "findLast", "findLastIndex", "includes",
  "indexOf", "lastIndexOf", "forEach", "slice", "at", "join", "flatMap", "reduce", "length", "entries", "keys", "values"])
const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression", "ObjectMethod", "ClassMethod"])

/**
 * The runtime annotation types that the given source files append, for the static guard below. Every `.annotations` in a
 * file is either a read (a call of a non-mutating Array method, length, for-of or a spread) or a push or unshift call
 * whose arguments are object literals with a `type`. The type resolves to string literals: a literal, a template without
 * expressions, a conditional of these, the only const of that name in the file with such a value, or a parameter of the
 * only function of that name in the file whose every call in the file passes such a value (or omits it for a literal
 * default), when that function is not exported and its name is used only to call it. Anything else, and a file that
 * cannot be parsed, is listed as unresolved with its location.
 */
function runtimeAnnotationTypes(files) {
  const types = new Map()
  const unresolved = []
  for (const { file, text } of files) {
    let ast
    try { ast = parse(text, { sourceType: "module", sourceFilename: file, plugins: ["typescript", "jsx"] }) }
    catch (error) { unresolved.push(`${file}: cannot be parsed: ${error.message}`); continue }
    const parent = new WeakMap()
    const nodes = []
    const visit = (node, owner) => {
      if (!node || typeof node !== "object") return
      if (Array.isArray(node)) { for (const item of node) visit(item, owner); return }
      if (typeof node.type !== "string") return
      if (owner) parent.set(node, owner)
      nodes.push(node)
      for (const [key, value] of Object.entries(node))
        if (!["loc", "extra", "leadingComments", "trailingComments", "innerComments", "comments", "tokens", "errors"].includes(key)) visit(value, node)
    }
    visit(ast.program, null)
    const at = (node) => `${file}:${node.loc?.start.line ?? "?"}`
    const fail = (node, message) => { unresolved.push(`${at(node)}: ${message}`); return null }
    const functionName = (fn) => fn.id?.name ?? (parent.get(fn)?.type === "VariableDeclarator" && parent.get(fn).id.type === "Identifier" ?
      parent.get(fn).id.name : null)
    // Calls in this file are all the calls only when the function is not exported and its name is used for nothing but
    // calls: an exported function, or one passed or assigned as a value, can be called from where this file cannot see.
    const exportedOrPassed = (fn, name) => {
      const holder = fn.type === "FunctionDeclaration" ? fn : parent.get(parent.get(fn))
      if (["ExportNamedDeclaration", "ExportDefaultDeclaration"].includes(parent.get(holder)?.type)) return true
      const ids = new Set([fn.id, parent.get(fn)?.type === "VariableDeclarator" ? parent.get(fn).id : null])
      return nodes.some((n) => {
        if (n.type !== "Identifier" || n.name !== name || ids.has(n)) return false
        const use = parent.get(n)
        return !(["CallExpression", "OptionalCallExpression"].includes(use?.type) && use.callee === n ||
          ["MemberExpression", "OptionalMemberExpression"].includes(use?.type) && use.property === n && !use.computed ||
          ["ObjectProperty", "ObjectMethod", "ClassMethod", "ClassProperty"].includes(use?.type) && use.key === n && !use.computed)
      })
    }
    const strings = (node, seen = new Set()) => {
      if (!node) return null
      if (node.type === "StringLiteral") return [node.value]
      if (node.type === "TemplateLiteral" && node.expressions.length === 0) return [node.quasis[0].value.cooked]
      if (["TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression", "ParenthesizedExpression"].includes(node.type)) return strings(node.expression, seen)
      if (node.type === "ConditionalExpression") {
        const both = [strings(node.consequent, seen), strings(node.alternate, seen)]
        return both.every(Boolean) ? both.flat() : null
      }
      if (node.type !== "Identifier") return fail(node, `annotation type is a ${node.type}, not a string literal`)
      for (let owner = parent.get(node); owner; owner = parent.get(owner)) {
        if (!FUNCTION_TYPES.has(owner.type)) continue
        const index = owner.params.findIndex((param) => param.type === "Identifier" && param.name === node.name ||
          param.type === "AssignmentPattern" && param.left.type === "Identifier" && param.left.name === node.name)
        if (index < 0) continue
        const name = functionName(owner)
        if (!name || seen.has(owner)) return fail(node, `annotation type ${node.name} is a parameter of an unnamed or recursive function`)
        const declared = nodes.filter((n) => FUNCTION_TYPES.has(n.type) && functionName(n) === name)
        if (declared.length !== 1) return fail(node, `annotation type ${node.name}: ${declared.length} functions are named ${name}`)
        if (exportedOrPassed(owner, name)) return fail(node, `annotation type ${node.name}: ${name} is exported or used other than by a call`)
        const calls = nodes.filter((n) => n.type === "CallExpression" && n.callee.type === "Identifier" && n.callee.name === name)
        if (!calls.length) return fail(node, `annotation type ${node.name}: ${name} is not called in this file`)
        const param = owner.params[index]
        const values = []
        for (const call of calls) {
          if (call.arguments.slice(0, index + 1).some((arg) => arg.type === "SpreadElement")) return fail(call, `call of ${name} spreads its arguments`)
          const value = call.arguments[index] ?? (param.type === "AssignmentPattern" ? param.right : null)
          if (!value) return fail(call, `call of ${name} has no annotation type argument`)
          const resolved = strings(value, new Set([...seen, owner]))
          if (!resolved) return null
          values.push(...resolved)
        }
        return values
      }
      const consts = nodes.filter((n) => n.type === "VariableDeclarator" && n.id.type === "Identifier" && n.id.name === node.name)
      if (consts.length !== 1 || parent.get(consts[0])?.kind !== "const" || !consts[0].init)
        return fail(node, `annotation type ${node.name} is not the only const of that name with a value in this file`)
      return strings(consts[0].init, seen)
    }
    for (const node of nodes) {
      if (!["MemberExpression", "OptionalMemberExpression"].includes(node.type) || node.computed ||
          node.property.type !== "Identifier" || node.property.name !== "annotations") continue
      const use = parent.get(node)
      const member = ["MemberExpression", "OptionalMemberExpression"].includes(use?.type) && use.object === node && !use.computed &&
        use.property.type === "Identifier" ? use.property.name : null
      if (use?.type === "ForOfStatement" && use.right === node || use?.type === "SpreadElement") continue
      if (member && ANNOTATION_READS.has(member)) continue
      const callOf = parent.get(use)
      if ((member === "push" || member === "unshift") && ["CallExpression", "OptionalCallExpression"].includes(callOf?.type) && callOf.callee === use) {
        for (const arg of callOf.arguments) {
          if (arg.type !== "ObjectExpression") { fail(arg, `annotations.${member} of a ${arg.type}, not an object literal`); continue }
          if (arg.properties.some((p) => p.type !== "ObjectProperty" || p.computed)) { fail(arg, "annotation object has a spread, method or computed key"); continue }
          const typed = arg.properties.filter((p) => p.key.type === "Identifier" && p.key.name === "type" || p.key.type === "StringLiteral" && p.key.value === "type")
          if (typed.length !== 1) { fail(arg, "annotation object has no single type"); continue }
          for (const type of strings(typed[0].value) ?? []) types.set(type, [...(types.get(type) ?? []), at(arg)])
        }
        continue
      }
      fail(node, `annotations used as ${member ? `.${member}` : use?.type ?? "a value"}; only push or unshift of object literals and reads are recognized`)
    }
  }
  return { types, unresolved }
}

function sourceFilesUnder(repo, dir) {
  return readdirSync(join(repo, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && SOURCE_EXTENSIONS.test(entry.name))
    .map((entry) => relative(repo, join(entry.parentPath, entry.name)))
    .sort()
    .map((file) => ({ file, text: readFileSync(join(repo, file), "utf8") }))
}

test("the runtime annotation scanner resolves literal, const, conditional and parameter types and reports anything else", () => {
  const scan = (text) => runtimeAnnotationTypes([{ file: "x.spec.ts", text }])
  const found = scan(`
    import { test, type TestInfo } from "@playwright/test"
    const KIND = "kind-const"
    function note(info: TestInfo, label: string, extra = "kind-default") {
      info.annotations.push({ type: label, description: "a" }, { type: extra, description: "b" })
    }
    const arrow = (kind: string) => test.info().annotations.unshift({ type: kind as string, description: "c" })
    test("t", async () => {
      test.info().annotations.push({ type: "kind-literal", description: "d" })
      test.info().annotations.push({ "type": \`kind-template\`, description: "e" })
      test.info().annotations.push({ type: process.env.X ? "kind-yes" : "kind-no", description: "f" })
      test.info().annotations.push({ type: KIND, description: "g" })
      note(test.info(), "kind-param-1"); note(test.info(), "kind-param-2", "kind-param-3")
      arrow("kind-arrow")
      const seen = test.info().annotations.filter((a) => a.type === "x").length + test.info().annotations.length
      for (const a of test.info().annotations) void a
      void [...test.info().annotations]
    })
  `)
  assert.deepEqual(found.unresolved, [])
  assert.deepEqual([...found.types.keys()].sort(), ["kind-arrow", "kind-const", "kind-default", "kind-literal", "kind-no",
    "kind-param-1", "kind-param-2", "kind-param-3", "kind-template", "kind-yes"])
  for (const text of [
    `test.info().annotations.push({ type: \`kind-\${n}\`, description: "a" })`,
    `for (const t of ["a"]) test.info().annotations.push({ type: t, description: "a" })`,
    `import { KIND } from "./kinds"; test.info().annotations.push({ type: KIND, description: "a" })`,
    `let KIND = "a"; test.info().annotations.push({ type: KIND, description: "a" })`,
    `function f(t) { test.info().annotations.push({ type: t, description: "a" }) }`,
    `function f(t) { test.info().annotations.push({ type: t, description: "a" }) } f(name)`,
    `function f(t) { test.info().annotations.push({ type: t, description: "a" }) } f()`,
    `function f(t) { test.info().annotations.push({ type: t, description: "a" }) } f(...args)`,
    // the calls in this file are not all the calls: exported, or passed or assigned as a value
    `export function f(t) { test.info().annotations.push({ type: t, description: "a" }) } f("a")`,
    `export const f = (t) => test.info().annotations.push({ type: t, description: "a" }); f("a")`,
    `function f(t) { test.info().annotations.push({ type: t, description: "a" }) } f("a"); export { f }`,
    `function f(t) { test.info().annotations.push({ type: t, description: "a" }) } f("a"); export default f`,
    `function f(t) { test.info().annotations.push({ type: t, description: "a" }) } f("a"); ["b"].forEach(f)`,
    `const f = (t) => test.info().annotations.push({ type: t, description: "a" }); f("a"); const g = f; g("b")`,
    `function f(t) { test.info().annotations.push({ type: t, description: "a" }) } f("a"); const helpers = { f }`,
    `test.info().annotations.push(annotation)`,
    `test.info().annotations.push({ ...base, description: "a" })`,
    `test.info().annotations.push({ description: "a" })`,
    `test.info().annotations.push({ [key]: "a", description: "a" })`,
    `test.info().annotations.splice(0, 0, { type: "a", description: "a" })`,
    `test.info().annotations[0] = { type: "a", description: "a" }`,
    `test.info().annotations = [{ type: "a", description: "a" }]`,
    `Object.assign(test.info().annotations, [])`,
    `test.info().annotations.push({ type: "a", description: "a" }`,
  ]) assert.notDeepEqual(scan(text).unresolved, [], text)
})

// The static job runs this file (quality.yml), before any browser lane: a runtime annotation type that a pull request adds
// to preview/tests without registering it fails here, not in the full run's judges.
test("every runtime annotation type that preview/tests appends is registered", (t) => {
  const repo = fileURLToPath(new URL("../..", import.meta.url))
  const files = [...sourceFilesUnder(repo, "preview/tests"), ...["preview/playwright.config.ts"].map((file) =>
    ({ file, text: readFileSync(join(repo, file), "utf8") }))]
  const { types, unresolved } = runtimeAnnotationTypes(files)
  assert.deepEqual(unresolved, [], "make each runtime annotation type resolvable to string literals in its file")
  assert.notEqual(types.size, 0, "no runtime annotation was found in preview/tests")
  for (const [type, where] of [...types].sort(([a], [b]) => a.localeCompare(b, "en"))) t.diagnostic(`${type}: ${where.join(", ")}`)
  const unregistered = [...types].filter(([type]) => !RUNTIME_DIAGNOSTIC_TYPES.includes(type)).map(([type, where]) => `${type} (${where.join(", ")})`)
  assert.deepEqual(unregistered, [], "register each runtime annotation type in RUNTIME_DIAGNOSTICS of scripts/quality/parallel-full-ci.mjs " +
    "in the same pull request (docs/quality/ci-verification.md)")
})

test("a consistent but source-free runtime skip is rejected while a selected static skip is preserved", () => {
  const addSkipped = (s, plannedSkip) => {
    const second = rawTest("mobile", "example.spec.ts", "second")
    const annotation = { type: "skip", description: "a plausible reason" }
    if (plannedSkip) { second.expectedStatus = "skipped"; second.annotations = [annotation] }
    s.selection.selected.push(second)
    s.laneListing.push(structuredClone(second))
    s.selection.list += testListLine(second) + "\n"
    s.start.selection.jsonSha256 = hash(JSON.stringify(s.selection.selected) + "\n")
    s.start.selection.listSha256 = hash(s.selection.list)
    s.start.selection.count = 2
    s.report.suites[0].specs.push({ id: second.playwrightId, file: second.file, title: "second",
      tests: [{ projectId: "mobile", projectName: "mobile", annotations: [annotation], expectedStatus: "skipped",
        timeout: 30000, status: "skipped", results: [{ status: "skipped", annotations: [annotation] }] }] })
    s.report.stats = { ...s.report.stats, expected: 1, skipped: 1 }
    s.log = "Running 2 tests using 3 workers\n  1 passed (1s)\n  1 skipped\n"
  }
  const rejected = judged((s) => addSkipped(s, false))
  assert.match(rejected.reasons.join("\n"), /unexplained skip or changed skip annotation/)
  assert.deepEqual(judged((s) => addSkipped(s, true)).reasons, [])
  const accepted = judged((s) => {
    const file = "app-structure-checks.spec.ts"
    const title = "parent page / child open / child closed / not containing; aria-current=page only on the page itself"
    const second = { ...rawTest("mobile", file, title), playwrightId: "source-id",
      titles: ["Navigation: how a parent shows the current location", title] }
    second.id = `${second.project}\0${file}\0${second.playwrightId}\0${second.titles.join("\0")}`
    const annotation = { type: "skip", description: "展開した Sidebar（デスクトップ）",
      location: { file: `/repo/preview/tests/${file}`, line: 26, column: 8 } }
    s.selection.selected.push(second)
    s.laneListing.push(structuredClone(second))
    s.selection.list += testListLine(second) + "\n"
    s.start.selection.jsonSha256 = hash(JSON.stringify(s.selection.selected) + "\n")
    s.start.selection.listSha256 = hash(s.selection.list)
    s.start.selection.count = 2
    s.report.suites.push({ title: file, file, suites: [{ title: second.titles[0], line: 25,
      specs: [{ id: second.playwrightId, file, line: 28, title,
        tests: [{ projectId: "mobile", projectName: "mobile", annotations: [annotation], expectedStatus: "skipped",
          timeout: 30000, status: "skipped", results: [{ status: "skipped", annotations: [annotation] }] }] }] }] })
    s.report.stats = { ...s.report.stats, expected: 1, skipped: 1 }
    s.log = "Running 2 tests using 3 workers\n  1 passed (1s)\n  1 skipped\n"
  })
  assert.deepEqual(accepted.reasons, [])
})

test("runtime skip requires an exact checked-in source location, reason and applicable condition", () => {
  const runnerCli = "/repo/node_modules/playwright/cli.js"
  const test = { file: "app-structure-checks.spec.ts", project: "webkit-mobile", playwrightId: "source-id",
    titles: ["Navigation: how a parent shows the current location",
      "parent page / child open / child closed / not containing; aria-current=page only on the page itself"] }
  const report = { suites: [{ title: "app-structure-checks.spec.ts", suites: [{
    title: "Navigation: how a parent shows the current location", line: 25,
    specs: [{ id: "source-id", file: test.file, line: 28, title: test.titles[1], tests: [{ projectName: "webkit-mobile" }] }],
  }] }] }
  const annotation = { type: "skip", description: "展開した Sidebar（デスクトップ）",
    location: { file: "/repo/preview/tests/app-structure-checks.spec.ts", line: 26, column: 8 } }
  assert.equal(runtimeSkipFromSource(test, annotation, runnerCli, report), true)
  for (const [changedTest, changedAnnotation] of [
    [test, { ...annotation, description: "unrelated reason" }],
    [test, { ...annotation, location: { ...annotation.location, line: 27 } }],
    [test, { ...annotation, location: { ...annotation.location, column: 7 } }],
    [test, { ...annotation, location: { ...annotation.location, file: "/repo/other.spec.ts" } }],
    [{ ...test, project: "webkit" }, annotation],
    [{ ...test, file: "../app-structure-checks.spec.ts" }, annotation],
    [{ ...test, playwrightId: "other-test-id" }, annotation],
  ]) assert.equal(runtimeSkipFromSource(changedTest, changedAnnotation, runnerCli, report), false)
  const insideTest = { ...test, project: "webkit",
    titles: ["Navigation: links, routers, IDs", "modifier click opens a new tab and does not navigate in place"] }
  const inTestReport = { suites: [{ title: "app-structure-checks.spec.ts", suites: [{
    title: "Navigation: links, routers, IDs", line: 115,
    specs: [{ id: "source-id", file: test.file, line: 184, title: insideTest.titles[1],
      tests: [{ projectName: "webkit" }] }],
  }] }] }
  const inTestAnnotation = { type: "skip", description: "Playwright の WebKit は修飾キー付きのクリックで新しいページを開かない環境がある",
    location: { file: annotation.location.file, line: 185, column: 10 } }
  assert.equal(runtimeSkipFromSource(insideTest, inTestAnnotation, runnerCli, inTestReport), true)
  inTestReport.suites[0].suites[0].specs[0].title = "another selected test"
  assert.equal(runtimeSkipFromSource(insideTest, inTestAnnotation, runnerCli, inTestReport), false)
})

test("runtime skip conditions require unmodified Playwright callback bindings", () => {
  const sourceCase = (source) => {
    const repo = mkdtempSync(join(tmpdir(), "parallel-skip-binding-"))
    const file = "case.spec.ts"
    try {
      mkdirSync(join(repo, "preview/tests"), { recursive: true })
      writeFileSync(join(repo, "preview/tests", file), source)
      const declaration = source.slice(0, source.indexOf('test("one"')).split("\n").length
      const beforeSkip = source.slice(0, source.indexOf("test.skip("))
      const line = beforeSkip.split("\n").length
      const column = beforeSkip.split("\n").at(-1).length + 6
      const selected = { project: "mobile", file, playwrightId: "source-id", titles: ["one"] }
      const report = { suites: [{ title: file, specs: [{ file, id: "source-id", line: declaration,
        title: "one", tests: [{ projectName: "mobile" }] }] }] }
      const annotation = { type: "skip", description: "r",
        location: { file: join(repo, "preview/tests", file), line, column } }
      return runtimeSkipFromSource(selected, annotation, join(repo, "node_modules/playwright/cli.js"), report, repo)
    } finally { rmSync(repo, { recursive: true, force: true }) }
  }
  assert.equal(sourceCase('test("one", ({ isMobile }) => {\n  test.skip(isMobile, "r")\n})\n'), true)
  assert.equal(sourceCase('const isMobile = Boolean(process.env.FORCE_SKIP)\ntest("one", () => {\n  test.skip(isMobile, "r")\n})\n'), false)
  assert.equal(sourceCase('const isMobile = Boolean(process.env.FORCE_SKIP)\ntest("one", ({ isMobile }) => {\n  test.skip(isMobile, "r")\n})\n'), true)
  assert.equal(sourceCase('test("one", ({ isMobile }) => {\n  isMobile = Boolean(process.env.FORCE_SKIP)\n  test.skip(isMobile, "r")\n})\n'), false)
  assert.equal(sourceCase('test("one", ({ isMobile }) => {\n  var isMobile = Boolean(process.env.FORCE_SKIP)\n  test.skip(isMobile, "r")\n})\n'), false)
  assert.equal(sourceCase('test("one", ({ isMobile }) => {\n  { const isMobile = Boolean(process.env.FORCE_SKIP); test.skip(isMobile, "r") }\n})\n'), false)
  assert.equal(sourceCase('const info = { project: { name: "mobile" } }\ntest("one", () => {\n  test.skip(info.project.name !== "desktop", "r")\n})\n'), false)
  assert.equal(sourceCase('test("one", ({}, info) => {\n  info.project.name = "mobile"\n  test.skip(info.project.name !== "desktop", "r")\n})\n'), false)
  assert.equal(sourceCase('test("one", ({ isMobile }) => {\n  eval("isMobile = true")\n  test.skip(isMobile, "r")\n})\n'), false)
})

test("literal for-of registrations bind values, titles and skip conditions without executing source", () => {
  const check = (source, title, project = "mobile", scope = "scope", alter = () => {}) => {
    const repo = mkdtempSync(join(tmpdir(), "parallel-literal-loop-"))
    const file = "case.spec.ts"
    try {
      mkdirSync(join(repo, "preview/tests"), { recursive: true })
      writeFileSync(join(repo, "preview/tests", file), source)
      const line = (needle) => source.slice(0, source.indexOf(needle)).split("\n").length
      const beforeSkip = source.slice(0, source.indexOf("test.skip("))
      const annotation = { type: "skip", description: "r", location: {
        file: join(repo, "preview/tests", file), line: line("test.skip("),
        column: beforeSkip.split("\n").at(-1).length + 6 } }
      const selected = { project, file, playwrightId: "source-id", titles: [scope, title] }
      const report = { suites: [{ title: file, suites: [{ title: scope, line: 1,
        specs: [{ file, id: "source-id", line: line("test(`"), title,
          tests: [{ projectName: project }] }] }] }] }
      alter(report, selected, annotation)
      return runtimeSkipFromSource(selected, annotation, join(repo, "node_modules/playwright/cli.js"), report, repo)
    } finally { rmSync(repo, { recursive: true, force: true }) }
  }
  const width = (prefix = "", values = "[null, 1440, 320]", condition = "isMobile && width !== null") =>
    `test.describe("scope", () => {\n  const widths = ${values}\n  ${prefix}for (const width of widths) {\n    test(\`capture \${width ? \`\${width}px\` : "project viewport"}\`, ({ isMobile }) => {\n      test.skip(${condition}, "r")\n    })\n  }\n})\n`
  assert.equal(check(width(), "capture 1440px"), true)
  assert.equal(check(width(), "capture 1440px", "mobile", "scope", (report) => { report.suites[0].suites[0].specs[0].line++ }), false)
  assert.equal(check(width(), "capture 1440px", "mobile", "scope", (report) => { report.suites[0].suites[0].specs[0].tests[0].projectName = "desktop" }), false)
  assert.equal(check(width(), "capture 1440px", "mobile", "scope", (report) => {
    report.suites[0].suites[0].specs.push(structuredClone(report.suites[0].suites[0].specs[0]))
  }), false)
  assert.equal(check(width(), "capture project viewport"), false)
  assert.equal(check(width("consume(widths); "), "capture 1440px"), false)
  assert.equal(check(width("widths = [320]; "), "capture 1440px"), false)
  assert.equal(check(width("", "process.env.WIDTHS"), "capture 1440px"), false)
  assert.equal(check(width("", "[1440, 1440]"), "capture 1440px"), false)
  assert.equal(check(width("", "[null, 1440, 320]", "!isMobile && width !== null"), "capture 1440px"), false)
  assert.equal(check(width().replace("test.skip(isMobile", "const width = 1440; test.skip(isMobile"), "capture 1440px"), false)
  assert.equal(check(width().replace('"scope"', '"another"'), "capture 1440px"), false)
  assert.equal(check(width(), "capture 320px", "desktop"), false)

  const scenarios = (extra = "", names = '[{ name: "dialog", modal: true, setup: async () => {} }]') =>
    `test.describe("scope", () => {\n  const scenarios = ${names}\n  ${extra}for (const sc of scenarios) {\n    test(\`\${sc.name}: keyboard\`, ({ isMobile }) => {\n      test.skip(isMobile, "r")\n    })\n  }\n})\n`
  assert.equal(check(scenarios(), "dialog: keyboard"), true)
  assert.equal(check(scenarios('scenarios[0].name = "other"; '), "dialog: keyboard"), false)
  assert.equal(check(scenarios("consume(scenarios); "), "dialog: keyboard"), false)
  assert.equal(check(scenarios("", '[{ name: "dialog", modal: true, setup: async () => {} }, { name: "dialog", modal: true, setup: async () => {} }]'), "dialog: keyboard"), false)
  assert.equal(check(scenarios().replace("test.skip(isMobile", 'sc.name = "other"; test.skip(isMobile'), "dialog: keyboard"), false)
  assert.equal(check(scenarios().replace("test.skip(isMobile", 'mutate(sc); test.skip(isMobile'), "dialog: keyboard"), false)

  const tuple = 'test.describe("scope", () => {\n  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "r"))\n  for (const [browser, version] of [["chromium", "159.0"], ["webkit", "27.2"]] as const) {\n    test(`case (${browser})`, () => {})\n  }\n})\n'
  assert.equal(check(tuple, "case (chromium)"), true)
  assert.equal(check(tuple, "case (other)"), false)
  const ids = 'test.describe("scope", () => {\n  for (const id of ["f-memo", "f-kind", "f-account"]) {\n    test(`Enter in ${id}`, ({ isMobile }) => {\n      test.skip(isMobile && (id === "f-kind" || id === "f-account"), "r")\n    })\n  }\n})\n'
  assert.equal(check(ids, "Enter in f-kind"), true)
  assert.equal(check(ids, "Enter in f-memo"), false)
})

test("a file-level beforeEach skip is bound to a selected test and a true project condition", () => {
  const file = "pages-foundation-service.spec.ts"
  const title = "signs in with the demo password; the session lists memberships"
  const report = { suites: [{ title: file, suites: [{ title: "authentication", line: 62,
    specs: [{ file, id: "source-id", line: 63, title, tests: [{ projectName: "mobile" }] }] }] }] }
  const selected = { project: "mobile", file, playwrightId: "source-id", titles: ["authentication", title] }
  const annotation = { type: "skip", description: "Node.js の単体の検品。desktop の project だけで実行する",
    location: { file: `/repo/preview/tests/${file}`, line: 44, column: 8 } }
  const cli = "/repo/node_modules/playwright/cli.js"
  assert.equal(runtimeSkipFromSource(selected, annotation, cli, report), true)
  const desktop = structuredClone(report)
  desktop.suites[0].suites[0].specs[0].tests[0].projectName = "desktop"
  assert.equal(runtimeSkipFromSource({ ...selected, project: "desktop" }, annotation, cli, desktop), false)
  assert.equal(runtimeSkipFromSource(selected, { ...annotation, description: "different reason" }, cli, report), false)
  assert.equal(runtimeSkipFromSource(selected, { ...annotation, location: { ...annotation.location, line: 45 } }, cli, report), false)
  assert.equal(runtimeSkipFromSource(selected, annotation, cli, { suites: [] }), false)
})

test("a describe beforeEach skip cannot be transferred to a sibling scope", () => {
  const file = "pages-data-management-list.spec.ts"
  const title = "shows the first page of 937 active customers, pages through the URL, and clamps a page beyond the last"
  const cli = "/repo/node_modules/playwright/cli.js"
  const annotation = { type: "skip", description: "デスクトップの配置の検品（モバイルは下の describe）",
    location: { file: `/repo/preview/tests/${file}`, line: 38, column: 38 } }
  const selected = { project: "mobile", file, playwrightId: "source-id",
    titles: ["Data List: conditions, URL and pages", title] }
  const report = { suites: [{ title: file, suites: [{ title: selected.titles[0], line: 37,
    specs: [{ file, id: "source-id", line: 40, title, tests: [{ projectName: "mobile" }] }] }] }] }
  assert.equal(runtimeSkipFromSource(selected, annotation, cli, report), true)
  const siblingTitle = "conditions move into a drawer, and all applied conditions are chips"
  const sibling = { ...selected, titles: ["Data List: mobile", siblingTitle] }
  const siblingReport = { suites: [{ title: file, suites: [{ title: "Data List: mobile", line: 617,
    specs: [{ file, id: "source-id", line: 620, title: siblingTitle, tests: [{ projectName: "mobile" }] }] }] }] }
  assert.equal(runtimeSkipFromSource(sibling, annotation, cli, siblingReport), false)
})

test("measured browser and installed package versions are required for the selected engine", () => {
  for (const change of [
    (s) => { s.runtimeVersions.browserVersions.chromium = "0.0.0.0" },
    (s) => { s.runtimeVersions.browserVersions = {} },
    (s) => { s.runtimeVersions.browserVersions.webkit = checkout.browserVersions.webkit },
    (s) => { s.runtimeVersions.packages.vite = "0.0.0" },
    (s) => { s.runtimeVersions.packages["@playwright/test"] = "0.0.0" },
    (s) => { s.runtimeVersions.lane = "pages-chromium-1" },
    (s) => { s.runtimeVersions.measuredAt = "2026-12-09T00:01:00.000Z" },
  ].entries()) assert.notEqual(judged(change[1]).reasons.length, 0, `invalid runtime case ${change[0]}`)
  const s = laneFixture()
  try {
    s.end.runtimeVersionsSha256 = "f".repeat(64)
    writeFileSync(join(s.dir, "lane-end.json"), JSON.stringify(s.end))
    assert.match(inspectLane({ dir: s.dir, lane: s.lane, env, checkout, selection: s.selection, laneListing: s.laneListing, job: s.job,
      artifact: s.artifact }).reasons.join(), /end record differs/)
    unlinkSync(join(s.dir, "runtime-versions.json"))
    assert.match(inspectLane({ dir: s.dir, lane: s.lane, env, checkout, selection: s.selection, laneListing: s.laneListing, job: s.job,
      artifact: s.artifact }).reasons.join(), /missing/)
  } finally { rmSync(s.dir, { recursive: true, force: true }) }
})

test("a captured Playwright 1.65.1 JSON report retains its project, file, title and result", () => {
  const real = JSON.parse(readFileSync(new URL("./fixtures/parallel-playwright-report.json", import.meta.url)))
  const tests = testsOf(real)
  assert.equal(tests.length, 1)
  assert.equal(tests[0].project, "desktop")
  assert.equal(tests[0].file, "cn.spec.ts")
  assert.deepEqual(tests[0].titles, ["cn() keeps Flow Design classes next to colors"])
  assert.equal(tests[0].status, "expected")
  assert.equal(tests[0].results[0].status, "passed")
  assert.equal(real.config.argv[2], "test")
})

test("a checked-in runtime test.setTimeout is diagnostic while project and CLI timeout changes fail", () => {
  const captured = JSON.parse(readFileSync(new URL("./fixtures/parallel-runtime-timeout.json", import.meta.url)))
  const timeoutCase = captured.cases.find((item) => item.title === "override timeout")
  assert.equal(timeoutCase.listed.timeout, 30000)
  assert.equal(timeoutCase.executed.timeout, 60000)
  assert.equal(timeoutCase.executed.results[0].status, "passed")
  const useCapturedResult = (s) => {
    s.report.suites[0].specs[0].tests[0] = { ...timeoutCase.executed, projectId: "desktop", projectName: "desktop" }
  }
  const result = judged(useCapturedResult)
  assert.deepEqual(result.reasons, [])
  assert.deepEqual(result.summary.timeoutDifferences, [{ id: rawTest("desktop", "example.spec.ts", "works").id,
    project: "desktop", file: "example.spec.ts", titles: ["works"], listed: 30000, reported: 60000 }])
  const failed = judged((s) => {
    useCapturedResult(s)
    s.report.suites[0].specs[0].tests[0].status = "unexpected"
    s.report.suites[0].specs[0].tests[0].results[0].status = "failed"
    s.report.stats = { ...s.report.stats, expected: 0, unexpected: 1 }
    s.log = "Running 1 test using 3 workers\n  1 failed\n"
    s.exit = "1"; s.end.exitCode = 1; s.end.rawOutcome = "failure"; s.job.conclusion = "failure"
  })
  assert.deepEqual(failed.reasons, [])
  assert.equal(failed.failures.length, 1)
  assert.deepEqual(failed.summary.timeoutDifferences, result.summary.timeoutDifferences)
  for (const change of [
    (s) => { useCapturedResult(s); s.report.config.projects[0].timeout = 60000 },
    (s) => { useCapturedResult(s); s.report.config.projects[0].retries = 1 },
    (s) => { useCapturedResult(s); s.report.config.argv.push("--timeout=60000") },
    (s) => { useCapturedResult(s); s.report.config.argv.push("--retries=1") },
    (s) => { useCapturedResult(s); s.report.suites[0].specs[0].tests[0].timeout = -1 },
  ]) assert.notEqual(judged(change).reasons.length, 0)
})

test("missing, duplicated and changed selection results are rejected", () => {
  for (const change of [
    (s) => { s.report.suites = [] ; s.report.stats.expected = 0 },
    (s) => { s.report.suites.push(structuredClone(s.report.suites[0])); s.report.stats.expected = 2 },
    (s) => { s.report.suites[0].specs[0].title = "changed" },
  ]) assert.notEqual(judged(change).reasons.length, 0)
  const s = laneFixture()
  try {
    unlinkSync(join(s.dir, "report.json"))
    assert.match(inspectLane({ dir: s.dir, lane: s.lane, env, checkout, selection: s.selection, laneListing: s.laneListing, job: s.job, artifact: s.artifact }).reasons.join(), /missing/)
    writeFileSync(join(s.dir, "report.json"), JSON.stringify(s.report))
    unlinkSync(join(s.dir, "heartbeat.jsonl"))
    assert.match(inspectLane({ dir: s.dir, lane: s.lane, env, checkout, selection: s.selection, laneListing: s.laneListing, job: s.job, artifact: s.artifact }).reasons.join(), /missing/)
  } finally { rmSync(s.dir, { recursive: true, force: true }) }
})

test("wrong SHA, attempt, job conclusion, skip and exit are rejected", () => {
  for (const change of [
    (s) => { s.start.github = { ...github, attempt: "1" } },
    (s) => { s.end.checkout = { sha: "f".repeat(40), tree: TREE, dirty: 0 } },
    (s) => { s.artifact.attempt = 1 },
    (s) => { s.job.conclusion = "skipped" },
    (s) => { s.report.suites[0].specs[0].tests[0].status = "skipped"; s.report.stats = { ...s.report.stats, expected: 0, skipped: 1 } },
    (s) => { s.exit = "1" },
    (s) => { s.start.evidenceDir = "/home/runner/work/_temp/preview-full-other" },
    (s) => { s.report.config.argv[5] = "--test-list=/home/runner/work/_temp/preview-full-other/selection.txt" },
    (s) => { s.report.config.argv[10] = "--output=/home/runner/work/_temp/preview-full-other/test-results" },
    (s) => { s.report.config.argv[8] = "--retries=1" },
    (s) => { s.report.suites[0].specs[0].tests[0].status = "unexpected";
      s.report.suites[0].specs[0].tests[0].results[0].status = "timedOut";
      s.report.stats = { ...s.report.stats, expected: 0, unexpected: 1 } },
  ]) assert.notEqual(judged(change).reasons.length, 0)
})

test("one failed test is inventoried by a unique ID and preserves the failed raw outcome", () => {
  const result = judged((s) => {
    s.report.suites[0].specs[0].tests[0].status = "unexpected"
    s.report.suites[0].specs[0].tests[0].results[0].status = "failed"
    s.report.stats = { ...s.report.stats, expected: 0, unexpected: 1 }
    s.log = "Running 1 test using 3 workers\n  1 failed\n"
    s.exit = "1"; s.end.exitCode = 1; s.end.rawOutcome = "failure"; s.job.conclusion = "failure"
  })
  assert.deepEqual(result.reasons, [])
  assert.equal(result.failures.length, 1)
  assert.match(result.failures[0].id, /^[a-f0-9]{64}$/)
  assert.deepEqual(result.failures[0].raw, { artifactId: 701, artifactDigest: `sha256:${ZIP}`,
    report: "report.json", resultIndex: 0 })
})

test("a timeout has its own raw failure ID but remains ineligible for review", () => {
  const result = judged((s) => {
    s.report.suites[0].specs[0].tests[0].status = "unexpected"
    s.report.suites[0].specs[0].tests[0].results[0].status = "timedOut"
    s.report.stats = { ...s.report.stats, expected: 0, unexpected: 1 }
    s.log = "Running 1 test using 3 workers\n  1 failed\n"
    s.exit = "1"; s.end.exitCode = 1; s.end.rawOutcome = "failure"; s.job.conclusion = "failure"
  })
  assert.equal(result.failures.length, 1)
  assert.match(result.failures[0].id, /^[a-f0-9]{64}$/)
  assert.equal(result.failures[0].result, "timedOut")
  assert.deepEqual(result.failures[0].raw, { artifactId: 701, artifactDigest: `sha256:${ZIP}`,
    report: "report.json", resultIndex: 0 })
  assert.equal(result.reasons.length, 1)
  assert.match(result.reasons[0], /unreviewable timeout/)
  assert.doesNotMatch(result.reasons.join("\n"), /stats differ|raw log failed count differs/)
})

test("group selection rejects overlap and missing full-list tests without fixing a count", () => {
  const make = (project, file) => ({ title: file, file, specs: [{ id: `${file}-id`, file, title: "works",
    tests: [{ projectId: project, projectName: project, expectedStatus: "passed", annotations: [], timeout: 30000, results: [], status: "skipped" }] }] })
  const files = [make("desktop", "a.spec.ts"), make("desktop", "b.spec.ts"), make("webkit", "c.spec.ts"),
    make("desktop", PAGES_SHARD_FILE["pages-chromium-1"]), make("webkit", "pages-administration-members.spec.ts"), make("desktop", "f.spec.ts"),
    make("webkit", "g.spec.ts"), make("mobile", "h.spec.ts"), make("mobile", PAGES_SHARD_FILE["pages-chromium-2"]),
    make("desktop", PAGES_SHARD_FILE["pages-chromium-3"]), make("webkit", "pages-loading-layout.spec.ts"), make("webkit-mobile", "pages-analytics-overview.spec.ts")]
  const report = (suites) => ({ suites, errors: [], stats: { unexpected: 0 }, config: { projects: ["desktop", "mobile", "webkit", "webkit-mobile"].map((name) => ({ name })) } })
  const listings = { full: report(files), ssr: report(files.slice(0, 1)), patterns: report([files[1], files[2], files[7]]),
    pages: report([files[3], files[4], ...files.slice(8)]), components: report(files.slice(5, 7)) }
  const byLane = selectionFromListings(listings)
  assert.equal(Object.values(byLane).flat().length, files.length)
  assert.deepEqual(byLane["patterns-chromium-desktop"].map((item) => item.project), ["desktop"])
  assert.deepEqual(byLane["patterns-chromium-mobile"].map((item) => item.project), ["mobile"])
  assert.deepEqual(byLane["pages-chromium-1"].map((item) => [item.project, item.file]), [["desktop", PAGES_SHARD_FILE["pages-chromium-1"]]])
  assert.deepEqual(byLane["pages-chromium-2"].map((item) => [item.project, item.file]), [["mobile", PAGES_SHARD_FILE["pages-chromium-2"]]])
  assert.deepEqual(byLane["pages-chromium-3"].map((item) => [item.project, item.file]), [["desktop", PAGES_SHARD_FILE["pages-chromium-3"]]])
  assert.deepEqual(["pages-webkit-1", "pages-webkit-2", "pages-webkit-3"].map((lane) => byLane[lane].map((item) => [item.project, item.file])),
    [[["webkit", "pages-administration-members.spec.ts"]], [["webkit", "pages-loading-layout.spec.ts"]],
      [["webkit-mobile", "pages-analytics-overview.spec.ts"]]])
  assert.equal(new Set(Object.values(byLane).flat().map((item) => JSON.stringify([item.project, item.file, item.titles]))).size, files.length)
  const differingRepresentative = structuredClone(listings)
  differingRepresentative.patterns.suites[0].specs[0].id = "another-project-representative"
  assert.equal(Object.values(selectionFromListings(differingRepresentative)).flat().length, files.length)
  assert.throws(() => selectionFromListings({ ...listings, patterns: report(files.slice(0, 3)) }), /overlapping/)
  assert.throws(() => selectionFromListings({ ...listings, components: report(files.slice(5, 6)) }), /incomplete/)
  const duplicate = structuredClone(listings)
  duplicate.full.suites.push(structuredClone(duplicate.full.suites[0]))
  duplicate.full.suites.at(-1).specs[0].id = "another-spec-id"
  assert.throws(() => selectionFromListings(duplicate), /duplicate project\/file\/title/)
})

test("protected approval binds the artifacts and jobs of every lane, failures and the exact attempt", () => {
  const artifacts = Object.keys(LANES).map((lane, i) => ({ lane, id: i + 100, digest: `sha256:${i.toString(16).repeat(64)}`,
    zipSha256: i.toString(16).repeat(64), metadataSha: SHA }))
  const laneJobs = Object.keys(LANES).map((lane, i) => ({ lane, id: i + 200 }))
  const aggregateJob = { id: 300 }
  const reviewJob = { id: 301, status: "completed", conclusion: "success" }
  const failures = [{ id: "e".repeat(64) }]
  const rawArtifacts = artifacts.map((a) => ({ lane: a.lane, id: a.id, digest: a.digest })).sort((a, b) => a.lane.localeCompare(b.lane, "en"))
  const laneJobIds = Object.fromEntries(laneJobs.map((j) => [j.lane, j.id]).sort(([a], [b]) => a.localeCompare(b, "en")))
  const evidence = { schema: 2, repository: REPO, workflow: env.GITHUB_WORKFLOW_REF, runId: 47, attempt: 2,
    sha: SHA, tree: TREE, rawArtifacts, laneJobIds, aggregateJobId: 300, reviewJobId: 301,
    failures: [{ id: failures[0].id, classification: "ci-environment", cause: "Verified runner dependency error", impact: "Affected only this browser verification", evidence: `https://github.com/${REPO}/issues/22`,
      productProof: null, knownIssue: null }] }
  const state = { env, checkout, artifacts, laneJobs, aggregateJob, reviewJob, failures, reviewNeed: "success",
    environment: { id: 5, name: "linux-full-failure-review", can_admins_bypass: false,
      protection_rules: [{ type: "required_reviewers", prevent_self_review: true,
        reviewers: [{ type: "User", reviewer: { id: 2, login: "reviewer" } }] }] },
    approvals: [{ state: "approved", environments: [{ id: 5, name: "linux-full-failure-review" }],
      user: { id: 2, login: "reviewer" }, comment: JSON.stringify(evidence) }],
    run: { id: 47, run_attempt: 2, head_sha: SHA, event: "push", repository: { full_name: REPO }, actor: { id: 1 }, triggering_actor: { id: 1 } },
    pull: null, reviewerAccess: { permission: "read", user: { id: 2, login: "reviewer" } } }
  assert.deepEqual(parallelReviewProblems(state), [])
  const legacyArtifacts = artifacts.filter((a) => a.lane !== "patterns-chromium-mobile")
  const legacyJobs = laneJobs.filter((j) => j.lane !== "patterns-chromium-mobile")
  const legacyEvidence = { ...evidence, rawArtifacts: legacyArtifacts.map((a) => ({ lane: a.lane, id: a.id, digest: a.digest }))
    .sort((a, b) => a.lane.localeCompare(b.lane, "en")),
    laneJobIds: Object.fromEntries(legacyJobs.map((j) => [j.lane, j.id]).sort(([a], [b]) => a.localeCompare(b, "en"))) }
  assert.match(parallelReviewProblems({ ...state, artifacts: legacyArtifacts, laneJobs: legacyJobs,
    approvals: [{ ...state.approvals[0], comment: JSON.stringify(legacyEvidence) }] }).join("\n"), /exactly the [0-9]+ expected lanes/)
  for (const bad of [
    { approvals: [] },
    { approvals: [{ ...state.approvals[0], comment: JSON.stringify({ ...evidence, attempt: 1 }) }] },
    { approvals: [{ ...state.approvals[0], comment: JSON.stringify({ ...evidence,
      failures: [{ ...evidence.failures[0], id: "f".repeat(64) }] }) }] },
    { environment: { ...state.environment, can_admins_bypass: true } },
    { artifacts: artifacts.map((a, i) => i ? a : { ...a, digest: `sha256:${"f".repeat(64)}` }) },
    { artifacts: artifacts.filter((a) => a.lane !== "patterns-chromium-mobile") },
    { laneJobs: laneJobs.filter((j) => j.lane !== "patterns-chromium-mobile") },
    { run: { ...state.run, run_attempt: 1 } },
    { reviewerAccess: null },
    { reviewNeed: "skipped" },
  ]) assert.notEqual(parallelReviewProblems({ ...state, ...bad }).length, 0)
})

test("current attempt requires exactly the named lane jobs and artifacts", () => {
  const laneNames = Object.keys(LANES)
  const jobs = laneNames.map((lane, i) => ({ id: i + 1, name: `preview-full-run1 (${lane})`, run_id: 47 }))
  const listing = { total_count: jobs.length + 3, jobs: [...jobs,
    { id: 20, name: "plan", run_id: 47 }, { id: 21, name: "static", run_id: 47 },
    { id: 22, name: "preview-full-run1", run_id: 47 }] }
  assert.deepEqual(selectJobs(listing, env).lanes.map((job) => job.lane), laneNames)
  for (const changed of [jobs.slice(1), [...jobs, jobs[0]], [...jobs, { id: 23, name: "preview-full-run1 (patterns-chromium)", run_id: 47 }]]) {
    const other = listing.jobs.filter((job) => !jobs.includes(job))
    assert.throws(() => selectJobs({ jobs: [...changed, ...other], total_count: changed.length + other.length }, env), /lane|current-attempt/)
  }
  const wrongAttempt = listing.jobs.map((job) => job.name === "preview-full-run1 (patterns-chromium-mobile)" ?
    { ...job, run_attempt: 1 } : job)
  assert.throws(() => selectJobs({ jobs: wrongAttempt, total_count: wrongAttempt.length }, env), /current-attempt/)
  const prefix = `preview-full-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}-`
  const artifacts = laneNames.map((lane) => ({ name: prefix + lane }))
  const artifactList = (items) => ({ artifacts: items, total_count: items.length })
  assert.doesNotThrow(() => requireCurrentLaneArtifacts(artifactList([...artifacts,
    { name: prefix + "raw-verdict" }, { name: "preview-full-47-1-patterns-chromium" }]), env))
  for (const changed of [artifacts.slice(1), [...artifacts, artifacts[0]],
    [...artifacts, { name: prefix + "patterns-chromium" }],
    [...artifacts.slice(1), { name: "preview-full-47-1-ssr" }]]) {
    assert.throws(() => requireCurrentLaneArtifacts(artifactList(changed), env), / expected lanes: /)
  }
})

test("static's three verification steps must succeed once in the same attempt", () => {
  const job = (name) => ({ name, run_id: 47, run_attempt: 2, head_sha: SHA, status: "completed", conclusion: "success" })
  const staticJob = { ...job("static"), steps: ["Static typecheck", "Static preview build", "Static design tokens"]
    .map((name, i) => ({ name, number: i + 1, status: "completed", conclusion: "success" })) }
  const jobs = { plan: job("plan"), static: staticJob }
  assert.deepEqual(staticJobProblems(jobs, env, SHA), [])
  assert.notEqual(staticJobProblems({ ...jobs, static: { ...staticJob, steps: staticJob.steps.slice(1) } }, env, SHA).length, 0)
  assert.notEqual(staticJobProblems({ ...jobs, static: { ...staticJob, steps: [...staticJob.steps, staticJob.steps[0]] } }, env, SHA).length, 0)
  assert.notEqual(staticJobProblems({ ...jobs, static: { ...staticJob, run_attempt: 1 } }, env, SHA).length, 0)
  assert.notEqual(staticJobProblems({ ...jobs, static: { ...staticJob, steps: staticJob.steps.map((s, i) => i === 1 ? { ...s, conclusion: "skipped" } : s) } }, env, SHA).length, 0)
})

// A scoped lane as the preview-scoped-lane matrix job records it: same files, other job/path/artifact names.
const scopedEvidence = (s) => {
  const dir = `/home/runner/work/_temp/preview-scoped-${s.lane}`
  for (const record of [s.start, s.end]) { record.job = "preview-scoped-lane"; record.evidenceDir = dir }
  s.report.config.argv = s.report.config.argv.map((arg) => arg.replace(`/preview-full-${s.lane}/`, `/preview-scoped-${s.lane}/`))
  s.job.name = `preview-scoped (${s.lane})`
}

test("a scoped lane is judged by the full lane checks under its own job, path and artifact names", () => {
  assert.deepEqual(Object.keys(LANE_SCOPES), ["full", "scoped"])
  assert.equal(LANE_SCOPES.scoped.jobName("components-webkit"), "preview-scoped (components-webkit)")
  assert.equal(LANE_SCOPES.full.jobName("components-webkit"), "preview-full-run1 (components-webkit)")
  assert.deepEqual(judged(scopedEvidence, "components-chromium", "desktop", LANE_SCOPES.scoped).reasons, [])
  assert.deepEqual(judged(() => {}, "components-chromium", "desktop", LANE_SCOPES.full).reasons, [])
  assert.notEqual(profiled((s) => scopedEvidence(s), "patterns-webkit", "webkit").reasons.length, 0)
  assert.deepEqual(judged((s) => { engine(s); withProfile(s, webkitProfile()); scopedEvidence(s) }, "patterns-webkit", "webkit",
    LANE_SCOPES.scoped).reasons, [])
  // scoped evidence is not full evidence, and full evidence is not scoped evidence
  const asFull = judged(scopedEvidence).reasons.join("\n")
  for (const reason of [/start: job identity is invalid/, /end: original runner evidence path is invalid/, /GitHub matrix job/]) assert.match(asFull, reason)
  const asScoped = judged(() => {}, "components-chromium", "desktop", LANE_SCOPES.scoped).reasons.join("\n")
  for (const reason of [/start: job identity is invalid/, /end: original runner evidence path is invalid/, /GitHub matrix job/]) assert.match(asScoped, reason)
  for (const [name, change, reason] of [
    ["evidence missing in a scoped lane", null, /required raw evidence is missing/],
    ["selected and executed IDs differ", (s) => { s.report.suites[0].specs[0].title = "changed" }, /unexpected or duplicate test[\s\S]*missing test/],
    ["selection differs from the judged checkout", (s) => { s.selection = selectionEvidence({ [s.lane]: [rawTest("desktop", "other.spec.ts", "works")] }, s.lane) },
      /selected tests differ from the judged checkout/],
    ["test-list path of the full lane", (s) => { s.report.config.argv[5] = `--test-list=/home/runner/work/_temp/preview-full-${s.lane}/selection.txt` },
      /Playwright invocation differs/],
    ["job of another scoped lane", (s) => { s.job.name = "preview-scoped (components-webkit)" }, /GitHub matrix job/],
  ]) {
    const s = laneFixture((state) => { scopedEvidence(state); change?.(state) })
    try {
      if (!change) unlinkSync(join(s.dir, "report.json"))
      assert.match(inspectLane({ dir: s.dir, lane: s.lane, env, checkout, selection: s.selection, laneListing: s.laneListing,
        job: s.job, artifact: s.artifact, scope: LANE_SCOPES.scoped }).reasons.join("\n"), reason, name)
    } finally { rmSync(s.dir, { recursive: true, force: true }) }
  }
})

// The trace profile belongs to the lane name, not to the scope: preview-scoped-lane runs the same parallel-lane.sh, so a
// scoped lane carries exactly the profile of the full lane of the same name (TRACE_PROFILE_LANES).
test("a scoped lane is judged against the trace profile of the full lane of the same name", () => {
  const scoped = (change, lane, project) => judged((s) => { engine(s); change(s); scopedEvidence(s) }, lane, project, LANE_SCOPES.scoped)
  const conventionalReasons = (lane) => [new RegExp(`${lane} start: command or projects differ`),
    new RegExp(`${lane} end: command or projects differ`), /Playwright invocation differs/, /Playwright trace profile differs from the lane/]
  for (const [lane, [metadata, , other]] of Object.entries(PROFILED)) {
    for (const project of LANES[lane].projects) {
      const where = `${lane} ${project}`
      assert.deepEqual(scoped((s) => { withProfile(s, metadata()) }, lane, project).reasons, [], where)
      // the same profiled evidence under the full scope is rejected by its job, path and artifact names
      assert.match(profiled(scopedEvidence, lane, project).reasons.join("\n"), /start: job identity is invalid/, where)
      // a profiled scoped lane run with the CLI full trace instead of its profile is rejected
      const conventional = scoped(() => {}, lane, project).reasons.join("\n")
      for (const reason of conventionalReasons(lane)) assert.match(conventional, reason, `${where} conventional`)
      // the other profile, in the record and the report
      const swapped = scoped((s) => { withProfile(s, other()) }, lane, project).reasons.join("\n")
      for (const reason of [new RegExp(`${lane} start: command or projects differ`), new RegExp(`${lane} end: command or projects differ`),
        /Playwright trace profile differs from the lane/]) assert.match(swapped, reason, `${where} swapped`)
      // the profile in the report only, with the record of the CLI full trace
      assert.match(scoped((s) => { withProfile(s, metadata()); s.start.command = { ...s.start.command, trace: "retain-on-failure" } },
        lane, project).reasons.join("\n"), new RegExp(`${lane} start: command or projects differ`), `${where} record`)
    }
  }
  for (const [lane, project] of Object.entries(UNPROFILED)) {
    assert.deepEqual(scoped(() => {}, lane, project).reasons, [], lane)
    for (const metadata of [chromiumProfile, webkitProfile]) {
      const reasons = scoped((s) => { withProfile(s, metadata()) }, lane, project).reasons.join("\n")
      for (const reason of conventionalReasons(lane)) assert.match(reasons, reason, `${lane} ${metadata().name}`)
    }
  }
})

const scopedNeeds = (outputs = {}, extra = {}) => ({ plan: { result: "success", outputs: { full: "false", preview: "true",
  preview_groups: "Components,Patterns", scoped_lanes: JSON.stringify(["patterns-chromium-desktop", "patterns-chromium-mobile",
    "patterns-webkit", "components-chromium", "components-webkit"]), ...outputs } }, static: { result: "success" },
  "preview-scoped-lane": { result: "success" }, ...extra })

test("the scoped plan selects whole groups of the full lane table and rejects inconsistent plan outputs", () => {
  const planned = ["patterns-chromium-desktop", "patterns-chromium-mobile", "patterns-webkit", "components-chromium", "components-webkit"]
  assert.deepEqual(scopedPlan(scopedNeeds()), { labels: ["Components", "Patterns"], lanes: planned })
  assert.deepEqual(lanesForPlanGroups(["SSR"]), ["ssr"])
  assert.deepEqual(lanesForPlanGroups(["Pages", "SSR"]), ["ssr", "pages-chromium-1", "pages-chromium-2", "pages-chromium-3", "pages-webkit-1", "pages-webkit-2", "pages-webkit-3"])
  assert.deepEqual(lanesForPlanGroups(["Components", "Patterns", "Pages", "SSR"]), Object.keys(LANES))
  for (const labels of [[], ["Unknown"], ["Components", "Components"], ["components"], "Components"])
    assert.throws(() => lanesForPlanGroups(labels), /invalid or empty preview groups/)
  for (const [name, needs, reason] of [
    ["extra lane", scopedNeeds({ scoped_lanes: JSON.stringify([...planned, "pages-chromium-1"]) }), /scoped_lanes/],
    ["missing lane", scopedNeeds({ scoped_lanes: JSON.stringify(planned.slice(1)) }), /scoped_lanes/],
    ["partial group", scopedNeeds({ scoped_lanes: JSON.stringify(planned.filter((lane) => lane !== "components-webkit")) }), /scoped_lanes/],
    ["order changed", scopedNeeds({ scoped_lanes: JSON.stringify([...planned].reverse()) }), /scoped_lanes/],
    ["lane list missing", scopedNeeds({ scoped_lanes: undefined }), /scoped_lanes missing/],
    ["no group", scopedNeeds({ preview_groups: "", scoped_lanes: "[]" }), /invalid or empty preview groups/],
    ["unknown group", scopedNeeds({ preview_groups: "Components,Other" }), /invalid or empty preview groups/],
    ["full run", scopedNeeds({ full: "true" }), /did not select a scoped preview run/],
    ["no preview", scopedNeeds({ preview: "false" }), /did not select a scoped preview run/],
    ["plan failed", { ...scopedNeeds(), plan: { ...scopedNeeds().plan, result: "failure" } }, /did not select a scoped preview run/],
  ]) assert.throws(() => scopedPlan(needs), reason, name)
})

test("scoped jobs and artifacts of the current attempt are exactly the planned lanes", () => {
  const planned = lanesForPlanGroups(["Components", "Patterns"])
  const jobs = planned.map((lane, i) => ({ id: i + 1, name: `preview-scoped (${lane})`, run_id: 47 }))
  const others = [{ id: 20, name: "plan", run_id: 47 }, { id: 21, name: "static", run_id: 47 }, { id: 22, name: "preview-scoped", run_id: 47 },
    { id: 23, name: "preview-full-run1 (${{ matrix.lane }})", run_id: 47 }, { id: 24, name: "preview-full-run1", run_id: 47 }]
  const listing = (items) => ({ jobs: [...items, ...others], total_count: items.length + others.length })
  const selected = selectScopedJobs(listing(jobs), env, planned)
  assert.deepEqual(selected.lanes.map((job) => job.lane), planned)
  assert.equal(selected.plan.id, 20)
  for (const [name, changed, reason] of [
    ["missing lane job", jobs.slice(1), /missing \["preview-scoped \(patterns-chromium-desktop\)"\]/],
    ["extra lane job", [...jobs, { id: 30, name: "preview-scoped (pages-chromium-1)", run_id: 47 }], /extra \["preview-scoped \(pages-chromium-1\)"\]/],
    ["repeated lane job", [...jobs, { ...jobs[0], id: 31 }], /repeated/],
    ["skipped matrix", [{ id: 32, name: "preview-scoped (${{ matrix.lane }})", run_id: 47 }], /differ from the planned lanes/],
    ["partial group lane", [...jobs, { id: 33, name: "preview-scoped (components)", run_id: 47 }], /extra/],
  ]) assert.throws(() => selectScopedJobs(listing(changed), env, planned), reason, name)
  const wrongAttempt = jobs.map((job, i) => i ? job : { ...job, run_attempt: 1 })
  assert.throws(() => selectScopedJobs(listing(wrongAttempt), env, planned), /current-attempt/)
  assert.throws(() => selectScopedJobs({ jobs, total_count: jobs.length + 1 }, env, planned), /incomplete/)

  const prefix = `preview-scoped-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}-`
  const artifacts = planned.map((lane) => ({ name: prefix + lane }))
  const artifactList = (items) => ({ artifacts: items, total_count: items.length })
  assert.doesNotThrow(() => requireScopedLaneArtifacts(artifactList([...artifacts, { name: prefix + "verdict" },
    { name: "preview-scoped-47-1-pages-chromium-1" }, { name: "preview-full-47-2-pages-chromium-1" }]), env, planned))
  for (const [name, changed, reason] of [
    ["missing lane evidence", artifacts.slice(1), /missing/],
    ["extra lane evidence", [...artifacts, { name: prefix + "ssr" }], /extra \["preview-scoped-47-2-ssr"\]/],
    ["repeated lane evidence", [...artifacts, artifacts[0]], /repeated/],
    ["evidence of another attempt", [...artifacts.slice(1), { name: "preview-scoped-47-1-patterns-chromium-desktop" }], /missing/],
  ]) assert.throws(() => requireScopedLaneArtifacts(artifactList(changed), env, planned), reason, name)
})

test("the executed lanes' selections must be exactly the planned groups' IDs, each once", () => {
  const make = (project, file, title = "works") => ({ title: file, file, specs: [{ id: `${file}-${title}`, file, title,
    tests: [{ projectId: project, projectName: project, expectedStatus: "passed", annotations: [], timeout: 30000, results: [], status: "skipped" }] }] })
  const report = (suites) => ({ suites, errors: [], stats: { unexpected: 0 }, config: { projects: ["desktop", "mobile", "webkit", "webkit-mobile"].map((name) => ({ name })) } })
  const files = { ssr: [make("desktop", "ssr.spec.ts")], patterns: [make("desktop", "p.spec.ts"), make("mobile", "p.spec.ts"), make("webkit", "p.spec.ts")],
    pages: [make("desktop", PAGES_SHARD_FILE["pages-chromium-1"]), make("mobile", PAGES_SHARD_FILE["pages-chromium-2"]),
      make("desktop", PAGES_SHARD_FILE["pages-chromium-3"]),
      make("webkit", "pages-administration-members.spec.ts"), make("webkit", "pages-loading-layout.spec.ts"),
      make("webkit-mobile", "pages-analytics-overview.spec.ts")],
    components: [make("mobile", "c.spec.ts"), make("webkit-mobile", "c.spec.ts")] }
  const listings = { full: report(Object.values(files).flat()), ...Object.fromEntries(Object.entries(files).map(([group, suites]) => [group, report(suites)])) }
  const byLane = selectionFromListings(listings)
  const labels = ["Components", "Patterns"]
  const lanes = lanesForPlanGroups(labels)
  const groupTests = plannedGroupTests(listings, labels)
  assert.equal(groupTests.size, 5)
  const laneSelections = Object.fromEntries(lanes.map((lane) => [lane, selectionEvidence(byLane, lane).selected]))
  assert.deepEqual(scopedCoverageProblems({ lanes, laneSelections, groupTests }), [])
  // the union equals the planned groups' listing and each lane is the full-run lane selection
  assert.deepEqual(new Set(Object.values(laneSelections).flat().map(testIdentity)), new Set(groupTests.keys()))
  for (const lane of lanes) assert.deepEqual(laneSelections[lane], selectionEvidence(byLane, lane).selected)
  const problems = (changed) => scopedCoverageProblems({ lanes, laneSelections: { ...laneSelections, ...changed }, groupTests }).join("\n")
  assert.match(problems({ "components-webkit": [] }), /1 planned group test IDs are in no executed lane/)
  assert.match(problems({ "components-webkit": [...laneSelections["components-webkit"], laneSelections["components-chromium"][0]] }),
    /1 test IDs are selected more than once/)
  assert.match(problems({ "pages-chromium-1": selectionEvidence(byLane, "pages-chromium-1").selected }), /outside the planned groups[\s\S]*unplanned lane pages-chromium-1/)
  const renamed = structuredClone(laneSelections["patterns-webkit"])
  renamed[0].titles = ["renamed"]
  assert.match(problems({ "patterns-webkit": renamed }), /1 selected test IDs are outside the planned groups[\s\S]*1 planned group test IDs are in no executed lane/)
  assert.throws(() => plannedGroupTests({ ...listings, patterns: report([...files.patterns, files.components[0]]) }, labels), /overlap/)
  assert.throws(() => plannedGroupTests(listings, []), /invalid or empty/)
})

test("the scoped judge stops before any download when a planned lane job or artifact is missing or extra", async () => {
  const planned = lanesForPlanGroups(["Components", "Patterns"])
  const jobs = [...planned.map((lane, i) => ({ id: i + 1, name: `preview-scoped (${lane})`, run_id: 47 })),
    { id: 20, name: "plan", run_id: 47 }, { id: 21, name: "static", run_id: 47 }]
  const artifacts = planned.map((lane) => ({ name: `preview-scoped-47-2-${lane}` }))
  const get = (jobList, artifactList) => async (path) => {
    if (path === "/actions/runs/47/attempts/2") return { id: 47, run_attempt: 2, repository: { full_name: REPO }, event: "push", head_sha: SHA }
    if (path === "/actions/runs/47/attempts/2/jobs?per_page=100") return { jobs: jobList, total_count: jobList.length }
    if (path === "/actions/runs/47/artifacts?per_page=100") return { artifacts: artifactList, total_count: artifactList.length }
    throw new Error(`unexpected request ${path}`)
  }
  const run = (jobList, artifactList, needs = scopedNeeds()) => collectScoped({ dir: "/nonexistent", env, checkout: { ...checkout, dirty: 0 },
    get: get(jobList, artifactList), token: "token", listings: null, needs })
  await assert.rejects(run([...jobs, { id: 30, name: "preview-scoped (ssr)", run_id: 47 }], artifacts), /scoped lane jobs differ[\s\S]*extra/)
  await assert.rejects(run(jobs.slice(1), artifacts), /scoped lane jobs differ[\s\S]*missing/)
  await assert.rejects(run(jobs, artifacts.slice(1)), /scoped artifacts differ[\s\S]*missing/)
  await assert.rejects(run(jobs, [...artifacts, { name: "preview-scoped-47-2-pages-webkit-1" }]), /scoped artifacts differ[\s\S]*extra/)
  await assert.rejects(run(jobs, artifacts, scopedNeeds({ scoped_lanes: JSON.stringify(planned.slice(0, 3)) })), /scoped_lanes/)
  await assert.rejects(collectScoped({ dir: "/nonexistent", env, checkout: { ...checkout, head: "f".repeat(40) }, get: get(jobs, artifacts),
    token: "token", listings: null, needs: scopedNeeds() }), /checkout is invalid/)
})

test("a scoped verdict passes only without evidence problems and failed tests", () => {
  assert.deepEqual(scopedDecision({ reasons: [], failures: [] }), { verdict: "pass", decision: "scoped-pass" })
  assert.deepEqual(scopedDecision({ reasons: [], failures: [{ id: "x" }] }), { verdict: "fail", decision: "scoped-failures" })
  assert.deepEqual(scopedDecision({ reasons: ["components-webkit: missing test x"], failures: [] }), { verdict: "fail", decision: "scoped-invalid" })
})

test("lane records and the scoped judge use the scope of their own job", async () => {
  const temp = mkdtempSync(join(tmpdir(), "parallel-scope-path-test-"))
  try {
    const base = { RUNNER_TEMP: temp }
    await assert.rejects(commandMain(["lane-start", join(temp, "preview-full-ssr"), "ssr"], { ...base, GITHUB_JOB: "preview-scoped-lane" }),
      /outside its fixed runner path/)
    await assert.rejects(commandMain(["lane-start", join(temp, "preview-scoped-ssr"), "ssr"], { ...base, GITHUB_JOB: "preview-full-lane" }),
      /outside its fixed runner path/)
    // past the path check, the checkout identity is checked next (GITHUB_SHA is absent here)
    await assert.rejects(commandMain(["lane-start", join(temp, "preview-scoped-ssr"), "ssr"], { ...base, GITHUB_JOB: "preview-scoped-lane" }),
      /does not match github.sha/)
    const output = join(temp, "github-output")
    writeFileSync(output, "")
    const judge = join(temp, "preview-scoped-judge")
    const code = await commandMain(["scoped-judge", judge], { GITHUB_OUTPUT: output, NEEDS_JSON: JSON.stringify(scopedNeeds()) })
    assert.equal(code, 1)
    assert.equal(readFileSync(output, "utf8"), "lanes=[]\n")
    assert.deepEqual(JSON.parse(readFileSync(join(judge, "verdict.json"), "utf8")),
      { schemaVersion: 2, scope: "scoped", verdict: "fail", decision: "error", reasons: ["GITHUB_TOKEN is missing"] })
  } finally { rmSync(temp, { recursive: true, force: true }) }
})

// A pull_request run of PR 9 for judgeRun: the checkout (SHA, TREE) is the merge commit of PR_HEAD into TESTED_BASE,
// which descends from the PR base PR_BASE and is an ancestor of the base branch tip BASE_TIP.
const PR = { number: 9, head: "1".repeat(40), base: "2".repeat(40), testedBase: "3".repeat(40), tip: "4".repeat(40) }
const prEnv = { ...env, GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: `refs/pull/${PR.number}/merge`,
  GITHUB_WORKFLOW_REF: `${REPO}/.github/workflows/quality.yml@refs/pull/${PR.number}/merge` }

// One run as the judges receive it: each lane's evidence behind the artifact download and the lane listing, the run, its
// jobs and its artifacts behind the GitHub API, and the checkout and listings of the judged commit. runnerInfos gives a
// lane's runner-info.json content (undefined: no file); every other lane has runnerInfo(lane). listCurrentListings
// assumes that the run's lanes use different projects (the scoped Components lanes), since their tests share one file.
// With pullRequest, the run is the pull_request run of PR (judged with prEnv), and pullRequest.currentMerge is the PR's
// merge_commit_sha when the judge reads it (SHA while GitHub has not replaced the run's merge commit).
function judgeRun({ scope = LANE_SCOPES.full, lanes = Object.keys(LANES), runnerInfos = {}, changes = {}, extraArtifacts = [],
  pullRequest = null } = {}) {
  const inputs = inputHashes()
  const states = {}
  // GitHub records the PR head on a pull_request run, its jobs and its artifacts.
  const metadataSha = pullRequest ? PR.head : SHA
  // Each lane's one test has its own file (a Pages spec file of its shard for the pages-chromium and pages-webkit lanes), so that the lanes'
  // tests are distinct IDs, as in a real partition.
  const laneFile = (lane) => PAGES_SHARD_FILE[lane] ?? `${lane}.spec.ts`
  for (const [i, lane] of lanes.entries()) states[lane] = laneFixture((s) => {
    engine(s)
    if (PROFILED[lane]) withProfile(s, PROFILED[lane][0]())
    if (scope === LANE_SCOPES.scoped) scopedEvidence(s)
    s.start.inputs = inputs
    s.end.inputs = inputs
    s.job.id = 700 + i
    s.runnerInfo = Object.hasOwn(runnerInfos, lane) ? runnerInfos[lane] : runnerInfo(lane)
    if (pullRequest) {
      for (const record of [s.start, s.end]) record.github = { ...record.github, ref: prEnv.GITHUB_REF, workflow: prEnv.GITHUB_WORKFLOW_REF, event: "pull_request" }
      s.job.head_sha = metadataSha
      s.artifact.metadataSha = metadataSha
    }
    changes[lane]?.(s)
  }, lane, PROFILED[lane]?.[1] ?? UNPROFILED[lane], laneFile(lane))
  const job = (id, name) => ({ id, name, run_id: 47, run_attempt: 2, head_sha: metadataSha, status: "completed", conclusion: "success" })
  const jobs = [...lanes.map((lane) => states[lane].job), job(20, "plan"), { ...job(21, "static"), steps: ["Static typecheck",
    "Static preview build", "Static design tokens"].map((name, i) => ({ name, number: i + 1, status: "completed", conclusion: "success" })) },
    ...(scope === LANE_SCOPES.full ? [job(22, "preview-full-run1")] : [])]
  const artifacts = [...lanes.map((lane) => ({ name: `${scope.prefix}-47-2-${lane}` })), ...extraArtifacts.map((name) => ({ name }))]
  // A lane outside the run has one test of its own file, so that the group listings cover every lane.
  const laneTest = (lane) => states[lane]?.t ?? rawTest(PROFILED[lane]?.[1] ?? UNPROFILED[lane], laneFile(lane), "works")
  const listing = (tests) => ({ config: { projects: ALL_PROJECTS.map((name) => ({ name })) }, errors: [], stats: { unexpected: 0 },
    suites: tests.map((t) => ({ title: t.file, file: t.file, specs: [{ id: t.playwrightId, file: t.file, title: t.titles[0],
      tests: [{ projectId: t.project, projectName: t.project, expectedStatus: t.expectedStatus, annotations: t.annotations,
        timeout: t.timeout, results: [], status: "skipped" }] }] })) })
  const groupLanes = (group) => Object.keys(LANES).filter((lane) => LANES[lane].group === group)
  const deps = {
    checkoutOf: () => ({ head: SHA, tree: TREE, dirty: 0, nodeVersion: checkout.nodeVersion, packages: checkout.packages,
      browserVersions: checkout.browserVersions }),
    listCurrentCheckout: () => Object.fromEntries(lanes.map((lane) => [lane, [states[lane].t]])),
    listCurrentListings: () => ({ full: listing(Object.keys(LANES).map(laneTest)),
      ...Object.fromEntries(["ssr", "patterns", "pages", "components"].map((group) => [group, listing(groupLanes(group).map(laneTest))])) }),
    get: async (path) => {
      if (path === "/actions/runs/47/attempts/2/jobs?per_page=100") return { jobs, total_count: jobs.length }
      if (path === "/actions/runs/47/artifacts?per_page=100") return { artifacts, total_count: artifacts.length }
      if (!pullRequest) {
        if (path === "/actions/runs/47/attempts/2") return { id: 47, run_attempt: 2, repository: { full_name: REPO }, event: "push", head_sha: SHA }
        throw new Error(`unexpected request ${path}`)
      }
      const url = `https://api.github.com/repos/${REPO}`
      const ancestor = (older) => ({ status: "ahead", ahead_by: 1, behind_by: 0, base_commit: { sha: older }, merge_base_commit: { sha: older } })
      const responses = {
        "/actions/runs/47/attempts/2": { id: 47, run_attempt: 2, repository: { full_name: REPO }, event: "pull_request", head_sha: PR.head,
          pull_requests: [{ number: PR.number, head: { sha: PR.head, repo: { url } }, base: { sha: PR.base, repo: { url } } }] },
        [`/pulls/${PR.number}`]: { number: PR.number, state: "open", head: { sha: PR.head, repo: { full_name: REPO } },
          base: { sha: PR.base, ref: "main", repo: { full_name: REPO } }, merge_commit_sha: pullRequest.currentMerge },
        [`/commits/${SHA}`]: { sha: SHA, commit: { tree: { sha: TREE } }, parents: [{ sha: PR.testedBase }, { sha: PR.head }] },
        "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: PR.tip, type: "commit" } },
        [`/compare/${PR.base}...${PR.testedBase}?per_page=1`]: ancestor(PR.base),
        [`/compare/${PR.testedBase}...${PR.tip}?per_page=1`]: ancestor(PR.testedBase),
      }
      if (Object.hasOwn(responses, path)) return responses[path]
      throw new Error(`unexpected request ${path}`)
    },
    verifiedArtifact: async ({ prefix = "preview-full", suffix, extractTo }) => {
      assert.equal(prefix, scope.prefix)
      assert.equal(existsSync(extractTo), false)
      cpSync(states[suffix].dir, extractTo, { recursive: true })
      return { ...states[suffix].artifact }
    },
    listLaneCheckout: (repo, lane) => structuredClone(states[lane].laneListing),
  }
  return { deps, cleanup: () => { for (const s of Object.values(states)) rmSync(s.dir, { recursive: true, force: true }) } }
}

const summaryNotWritten = (errors) => errors.mock.calls.some((call) => /^job summary was not written: EISDIR/.test(String(call.arguments[0])))

test("aggregate and judge pass on the raw evidence alone with lanes whose runner-info.json is missing, unreadable or another lane's", async (t) => {
  const aws = runnerInfo("components-webkit", (i) => {
    i.cpu.model = "Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz"; i.host.provider = "AWS"; i.host.region = "us-west-2"
  })
  const run = judgeRun({ runnerInfos: { ssr: undefined, "pages-webkit-1": "{", "patterns-webkit": runnerInfo("ssr"), "components-webkit": aws } })
  const errors = t.mock.method(console, "error", () => {})
  t.mock.method(console, "log", () => {})
  const temp = mkdtempSync(join(tmpdir(), "parallel-judge-runner-"))
  const needs = { plan: { result: "success" }, static: { result: "success" },
    "preview-full-run1": { result: "success", outputs: { review_eligible: "false" } } }
  const judgeEnv = { ...env, GITHUB_TOKEN: "token", NEEDS_JSON: JSON.stringify(needs) }
  try {
    const summary = join(temp, "summary.md")
    writeFileSync(summary, "")
    for (const [command, file, decision] of [["aggregate", "raw-verdict.json", "raw"], ["judge", "verdict.json", "raw-pass"]]) {
      const dir = join(temp, command)
      assert.equal(await commandMain([command, dir], { ...judgeEnv, GITHUB_STEP_SUMMARY: summary }, run.deps), 0, command)
      const verdict = JSON.parse(readFileSync(join(dir, file), "utf8"))
      assert.deepEqual([verdict.verdict, verdict.decision, verdict.reasons, verdict.lanes.length], ["pass", decision, [], Object.keys(LANES).length], command)
      assert.deepEqual(verdict.runnerEnvironments.lanes.map((entry) => [entry.lane, entry.recorded, entry.problems.length]), [
        ["ssr", false, 1], ["patterns-chromium-desktop", true, 0], ["patterns-chromium-mobile", true, 0], ["patterns-webkit", true, 1],
        ["pages-chromium-1", true, 0], ["pages-chromium-2", true, 0], ["pages-chromium-3", true, 0],
        ["pages-webkit-1", false, 1], ["pages-webkit-2", true, 0],
        ["pages-webkit-3", true, 0], ["components-chromium", true, 0],
        ["components-webkit", true, 0]], command)
      assert.equal(verdict.runnerEnvironments.usedForVerdict, false, command)
      assert.deepEqual(verdict.runnerEnvironments.differs, ["cpuModel", "provider", "region"], command)
    }
    // The job summary table: the problems of a recorded file next to its errors, and the reason a lane has no record.
    const table = readFileSync(summary, "utf8")
    assert.match(table, /\| record problems \|\n/)
    assert.match(table, /\| patterns-webkit \| Azure \| eastus2 \| AMD EPYC 7763 64-Core Processor \| 4 \| 4 \| 15\.6 GiB \| GitHub Actions 1000001017 \| 20261129\.29\.1 \| none \| lane is "ssr", not patterns-webkit \|/)
    assert.match(table, /\| ssr \| (— \| ){9}runner-info\.json is missing \|/)
    assert.match(table, /\| pages-webkit-1 \| (— \| ){9}runner-info\.json is not readable JSON: /)
    assert.match(table, /\| components-chromium \| Azure \| eastus2 \| [^\n]* \| none \| none \|/)
    assert.equal(summaryNotWritten(errors), false)
    // A job summary that cannot be appended (here a directory) is printed and changes neither the exit code nor the verdict.
    const dir = join(temp, "aggregate-summary-not-written")
    assert.equal(await commandMain(["aggregate", dir], { ...judgeEnv, GITHUB_STEP_SUMMARY: temp }, run.deps), 0)
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "raw-verdict.json"), "utf8")).reasons, [])
    assert.equal(summaryNotWritten(errors), true)
  } finally {
    rmSync(temp, { recursive: true, force: true })
    run.cleanup()
  }
})

// collectRaw rejects an artifact of this attempt that matches no lane of LANES before it downloads the lanes' ZIPs
// (requireCurrentLaneArtifacts). The lanes' own artifacts alone pass; with the former pages-chromium artifact, or an
// artifact of a lane that does not exist, aggregate and judge fail.
test("aggregate and judge fail when the attempt has an extra artifact that matches no lane, such as the former pages-chromium", async (t) => {
  t.mock.method(console, "log", () => {})
  t.mock.method(console, "error", () => {})
  const temp = mkdtempSync(join(tmpdir(), "parallel-judge-extra-artifact-"))
  const needs = { plan: { result: "success" }, static: { result: "success" },
    "preview-full-run1": { result: "success", outputs: { review_eligible: "false" } } }
  const judgeEnv = { ...env, GITHUB_TOKEN: "token", NEEDS_JSON: JSON.stringify(needs) }
  try {
    for (const extra of [[], ["preview-full-47-2-pages-chromium"], ["preview-full-47-2-pages-chromium-4"]]) {
      const run = judgeRun({ extraArtifacts: extra })
      try {
        for (const [command, file] of [["aggregate", "raw-verdict.json"], ["judge", "verdict.json"]]) {
          const dir = join(temp, `${command}-${extra.length ? extra[0] : "none"}`)
          const code = await commandMain([command, dir], judgeEnv, run.deps)
          const verdict = JSON.parse(readFileSync(join(dir, file), "utf8"))
          if (!extra.length) {
            assert.deepEqual([code, verdict.verdict, verdict.reasons], [0, "pass", []], command)
            continue
          }
          assert.deepEqual([code, verdict.verdict, verdict.decision], [1, "fail", "error"], `${command} ${extra[0]}`)
          assert.deepEqual(verdict.reasons, [`GitHub attempt artifacts differ from the ${Object.keys(LANES).length} expected lanes: missing [], extra ${JSON.stringify(extra)}, repeated []`],
            `${command} ${extra[0]}`)
        }
      } finally { run.cleanup() }
    }
  } finally { rmSync(temp, { recursive: true, force: true }) }
})

// A judge that stops with an error records the commit and tree it tested, when its checkout is a clean checkout of
// github.sha: the reuse search (full-reuse.mjs) compares an error of a run (for example a lane that timed out) with its own
// inputs by this tree, and a record without a tree is of unknown inputs. Here every GitHub request fails after the checkout.
test("an error verdict of aggregate, judge and scoped-judge records the tested tree only for a clean checkout of github.sha", async (t) => {
  t.mock.method(console, "log", () => {})
  t.mock.method(console, "error", () => {})
  const temp = mkdtempSync(join(tmpdir(), "parallel-judge-error-tree-"))
  const run = judgeRun()
  const lanes = lanesForPlanGroups(["Components"])
  const fullNeeds = JSON.stringify({ plan: { result: "success" }, static: { result: "success" },
    "preview-full-run1": { result: "success", outputs: { review_eligible: "false" } } })
  const scopedNeedsJson = JSON.stringify(scopedNeeds({ preview_groups: "Components", scoped_lanes: JSON.stringify(lanes) }))
  try {
    for (const [name, change, expected] of [
      ["clean checkout of github.sha", {}, [SHA, TREE]],
      ["dirty checkout", { dirty: 1 }, [undefined, undefined]],
      ["checkout of another commit", { head: "c".repeat(40) }, [undefined, undefined]],
      ["tree that is not a full SHA", { tree: "b".repeat(39) }, [undefined, undefined]],
    ]) {
      const deps = { ...run.deps, checkoutOf: () => ({ ...run.deps.checkoutOf(), ...change }), get: async () => { throw new Error("HTTP 502") } }
      for (const [command, file, needs] of [["aggregate", "raw-verdict.json", fullNeeds], ["judge", "verdict.json", fullNeeds],
        ["scoped-judge", "verdict.json", scopedNeedsJson]]) {
        const dir = join(temp, `${command}-${name.replaceAll(" ", "-")}`)
        assert.equal(await commandMain([command, dir], { ...env, GITHUB_TOKEN: "token", NEEDS_JSON: needs }, deps), 1, `${command} ${name}`)
        const verdict = JSON.parse(readFileSync(join(dir, file), "utf8"))
        assert.deepEqual([verdict.verdict, verdict.decision, verdict.sha, verdict.tree], ["fail", "error", ...expected], `${command} ${name}`)
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
    run.cleanup()
  }
})

test("the scoped judge passes on the raw evidence alone with a planned lane without runner-info.json", async (t) => {
  const lanes = lanesForPlanGroups(["Components"])
  const run = judgeRun({ scope: LANE_SCOPES.scoped, lanes, runnerInfos: { "components-webkit": undefined } })
  const errors = t.mock.method(console, "error", () => {})
  t.mock.method(console, "log", () => {})
  const temp = mkdtempSync(join(tmpdir(), "parallel-scoped-runner-"))
  try {
    const output = join(temp, "github-output")
    writeFileSync(output, "")
    const needs = scopedNeeds({ preview_groups: "Components", scoped_lanes: JSON.stringify(lanes) })
    const dir = join(temp, "preview-scoped-judge")
    // The job summary is a directory: the failed append is printed and changes neither the exit code nor the verdict.
    assert.equal(await commandMain(["scoped-judge", dir], { ...env, GITHUB_TOKEN: "token", NEEDS_JSON: JSON.stringify(needs),
      GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: temp }, run.deps), 0)
    const verdict = JSON.parse(readFileSync(join(dir, "verdict.json"), "utf8"))
    assert.deepEqual([verdict.verdict, verdict.decision, verdict.reasons], ["pass", "scoped-pass", []])
    assert.deepEqual(verdict.coverage, { plannedGroupTests: 2, executedLaneSelections: 2 })
    assert.deepEqual(verdict.runnerEnvironments.lanes.map((entry) => [entry.lane, entry.recorded, entry.problems]),
      [["components-chromium", true, []], ["components-webkit", false, ["runner-info.json is missing"]]])
    assert.deepEqual(verdict.runnerEnvironments.unknown.region, ["components-webkit"])
    assert.equal(readFileSync(output, "utf8"), `lanes=${JSON.stringify(lanes)}\n`)
    assert.equal(summaryNotWritten(errors), true)
  } finally {
    rmSync(temp, { recursive: true, force: true })
    run.cleanup()
  }
})

// GitHub creates a new merge commit for an open PR when its base branch moves; a run keeps the merge commit of its event.
// The three judges accept the run's merge commit when every other identity check passes (checkoutIdentity), and record
// the tested merge commit, its tree, its first parent as the tested base, and the PR's merge_commit_sha when they read
// it. merge_commit_sha is null when GitHub cannot merge the PR (PR #91 after main 2ecec6fa). A main push records null.
test("aggregate, judge and scoped-judge record the tested merge commit of a pull request run, also after GitHub replaced it", async (t) => {
  t.mock.method(console, "log", () => {})
  t.mock.method(console, "error", () => {})
  const temp = mkdtempSync(join(tmpdir(), "parallel-judge-merge-"))
  const needs = { plan: { result: "success" }, static: { result: "success" },
    "preview-full-run1": { result: "success", outputs: { review_eligible: "false" } } }
  const record = (currentMerge) => ({ mergeCommit: SHA, tree: TREE, testedBase: PR.testedBase, head: PR.head, prBase: PR.base,
    currentMergeCommit: currentMerge, superseded: currentMerge !== SHA })
  const replaced = "5".repeat(40)
  const lanes = lanesForPlanGroups(["Components"])
  try {
    for (const [i, [name, pullRequest, runEnv, expected]] of [
      ["a merge commit GitHub replaced", { currentMerge: replaced }, prEnv, record(replaced)],
      ["a PR GitHub cannot merge", { currentMerge: null }, prEnv, record(null)],
      ["the PR's current merge commit", { currentMerge: SHA }, prEnv, record(SHA)],
      ["main push", null, env, null],
    ].entries()) {
      const full = judgeRun({ pullRequest })
      try {
        for (const [command, file, decision] of [["aggregate", "raw-verdict.json", "raw"], ["judge", "verdict.json", "raw-pass"]]) {
          const dir = join(temp, `${command}-${i}`)
          assert.equal(await commandMain([command, dir], { ...runEnv, GITHUB_TOKEN: "token", NEEDS_JSON: JSON.stringify(needs) }, full.deps), 0,
            `${command}: ${name}`)
          const verdict = JSON.parse(readFileSync(join(dir, file), "utf8"))
          assert.deepEqual([verdict.verdict, verdict.decision, verdict.reasons, verdict.sha, verdict.tree], ["pass", decision, [], SHA, TREE],
            `${command}: ${name}`)
          assert.deepEqual(verdict.pullRequestMerge, expected, `${command}: ${name}`)
        }
      } finally { full.cleanup() }
      const scoped = judgeRun({ scope: LANE_SCOPES.scoped, lanes, pullRequest })
      try {
        const dir = join(temp, `scoped-judge-${i}`)
        const output = join(temp, `github-output-${i}`)
        writeFileSync(output, "")
        assert.equal(await commandMain(["scoped-judge", dir], { ...runEnv, GITHUB_TOKEN: "token", GITHUB_OUTPUT: output,
          NEEDS_JSON: JSON.stringify(scopedNeeds({ preview_groups: "Components", scoped_lanes: JSON.stringify(lanes) })) }, scoped.deps), 0,
          `scoped-judge: ${name}`)
        const verdict = JSON.parse(readFileSync(join(dir, "verdict.json"), "utf8"))
        assert.deepEqual([verdict.verdict, verdict.decision, verdict.reasons, verdict.sha, verdict.tree], ["pass", "scoped-pass", [], SHA, TREE],
          `scoped-judge: ${name}`)
        assert.deepEqual(verdict.pullRequestMerge, expected, `scoped-judge: ${name}`)
      } finally { scoped.cleanup() }
    }
  } finally { rmSync(temp, { recursive: true, force: true }) }
})

test("aggregate, judge and scoped-judge fail a run whose lane used another lane's workers", async (t) => {
  t.mock.method(console, "error", () => {})
  t.mock.method(console, "log", () => {})
  const temp = mkdtempSync(join(tmpdir(), "parallel-judge-workers-"))
  const needs = { plan: { result: "success" }, static: { result: "success" },
    "preview-full-run1": { result: "success", outputs: { review_eligible: "false" } } }
  const full = judgeRun({ changes: { "pages-webkit-1": (s) => withWorkers(s, 3), "pages-chromium-1": (s) => withWorkers(s, 3),
    ssr: (s) => withWorkers(s, 2) } })
  try {
    for (const [command, file] of [["aggregate", "raw-verdict.json"], ["judge", "verdict.json"]]) {
      const dir = join(temp, command)
      assert.equal(await commandMain([command, dir], { ...env, GITHUB_TOKEN: "token", NEEDS_JSON: JSON.stringify(needs) }, full.deps), 1, command)
      const verdict = JSON.parse(readFileSync(join(dir, file), "utf8"))
      assert.equal(verdict.verdict, "fail", command)
      const reasons = verdict.reasons.join("\n")
      for (const lane of ["pages-webkit-1", "pages-chromium-1", "ssr"]) for (const reason of [new RegExp(`${lane} start: command or projects differ`),
        new RegExp(`${lane} end: command or projects differ`), new RegExp(`${lane}: Playwright configuration differs`),
        new RegExp(`${lane}: Playwright invocation differs`)]) assert.match(reasons, reason, `${command} ${lane}`)
      // the other lanes run their own workers and add no reason
      assert.deepEqual(verdict.reasons.filter((reason) => !/^(pages-webkit-1|pages-chromium-1|ssr)[: ]/.test(reason)), [], command)
    }
  } finally { full.cleanup() }
  for (const [group, lane, workers] of [["Components", "components-webkit", 3], ["Components", "components-chromium", 3], ["SSR", "ssr", 2]]) {
    const lanes = lanesForPlanGroups([group])
    const scoped = judgeRun({ scope: LANE_SCOPES.scoped, lanes, changes: { [lane]: (s) => withWorkers(s, workers) } })
    try {
      const output = join(temp, `github-output-${lane}`)
      writeFileSync(output, "")
      const dir = join(temp, `preview-scoped-judge-${lane}`)
      const scopedEnv = { ...env, GITHUB_TOKEN: "token", GITHUB_OUTPUT: output,
        NEEDS_JSON: JSON.stringify(scopedNeeds({ preview_groups: group, scoped_lanes: JSON.stringify(lanes) })) }
      assert.equal(await commandMain(["scoped-judge", dir], scopedEnv, scoped.deps), 1, lane)
      const verdict = JSON.parse(readFileSync(join(dir, "verdict.json"), "utf8"))
      assert.deepEqual([verdict.verdict, verdict.decision], ["fail", "scoped-invalid"], lane)
      for (const reason of workersReasons(lane)) assert.match(verdict.reasons.join("\n"), reason, lane)
      assert.deepEqual(verdict.reasons.filter((reason) => !reason.startsWith(lane)), [], lane)
    } finally { scoped.cleanup() }
  }
  rmSync(temp, { recursive: true, force: true })
})

// The full judges also check the saved selections of all lanes together (fullCoverageProblems): a test ID that both Pages
// Chromium shards saved, or one that neither saved, is a reason in addition to the shard's own selection reason.
test("aggregate and judge fail a run whose Pages Chromium shards save one test ID twice or not at all", async (t) => {
  t.mock.method(console, "error", () => {})
  t.mock.method(console, "log", () => {})
  const temp = mkdtempSync(join(tmpdir(), "parallel-judge-coverage-"))
  const needs = { plan: { result: "success" }, static: { result: "success" },
    "preview-full-run1": { result: "success", outputs: { review_eligible: "false" } } }
  const shard1Test = selectionEvidence({ "pages-chromium-1": [rawTest(UNPROFILED["pages-chromium-1"], PAGES_SHARD_FILE["pages-chromium-1"], "works")] },
    "pages-chromium-1").selected[0]
  for (const [name, change, coverage] of [
    ["duplicate", (s) => { s.selection.selected.push(structuredClone(shard1Test)) },
      /^full: 1 test IDs are selected by more than one lane: .*\(pages-chromium-1, pages-chromium-2\)$/],
    ["missing", (s) => { s.selection.selected.length = 0 }, /^full: 1 test IDs of the judged partition are in no lane: \["mobile","pages-app-shell\.spec\.ts","works"\]$/],
  ]) {
    const run = judgeRun({ changes: { "pages-chromium-2": change } })
    try {
      for (const [command, file] of [["aggregate", "raw-verdict.json"], ["judge", "verdict.json"]]) {
        const dir = join(temp, `${name}-${command}`)
        assert.equal(await commandMain([command, dir], { ...env, GITHUB_TOKEN: "token", NEEDS_JSON: JSON.stringify(needs) }, run.deps), 1, `${name} ${command}`)
        const verdict = JSON.parse(readFileSync(join(dir, file), "utf8"))
        assert.equal(verdict.verdict, "fail", `${name} ${command}`)
        assert.equal(verdict.reasons.filter((reason) => coverage.test(reason)).length, 1, `${name} ${command}: ${verdict.reasons.join("\n")}`)
        assert.ok(verdict.reasons.includes("pages-chromium-2: selected tests differ from the judged checkout"), `${name} ${command}`)
        // only pages-chromium-2 and the full coverage check add reasons
        assert.deepEqual(verdict.reasons.filter((reason) => !/^(pages-chromium-2[: ]|full: )/.test(reason)), [], `${name} ${command}`)
      }
    } finally { run.cleanup() }
  }
  rmSync(temp, { recursive: true, force: true })
})

const workflow = readFileSync(new URL("../../.github/workflows/quality.yml", import.meta.url), "utf8")
const jobBlock = (name) => {
  const match = new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^  [a-z0-9-]+:\\n|^  # |(?![\\s\\S]))`, "m").exec(workflow)
  assert.ok(match, `job ${name} is missing`)
  return match[1]
}

test("the scoped matrix runs the full lane steps for the plan's lanes and keeps the check names", () => {
  const full = jobBlock("preview-full-lane")
  const scoped = jobBlock("preview-scoped-lane")
  const literal = /matrix:\n\s+lane:\n((?:\s+- [a-z0-9-]+\n)+)/.exec(full)
  assert.deepEqual(literal[1].trim().split("\n").map((line) => line.trim().slice(2)), Object.keys(LANES))
  assert.match(scoped, /matrix:\n\s+lane: \$\{\{ fromJSON\(needs\.plan\.outputs\.scoped_lanes\) \}\}\n/)
  assert.match(full, /^    name: preview-full-run1 \(\$\{\{ matrix\.lane \}\}\)$/m)
  assert.match(scoped, /^    name: preview-scoped \(\$\{\{ matrix\.lane \}\}\)$/m)
  assert.match(scoped, /if: \$\{\{ needs\.plan\.outputs\.preview == 'true' && needs\.plan\.outputs\.full != 'true' && needs\.plan\.outputs\.scoped_lanes != '\[\]' \}\}/)
  const after = (block, marker) => block.slice(block.indexOf(marker))
  for (const marker of ["    env:\n", "    strategy:\n"]) assert.ok(scoped.includes(marker) && full.includes(marker))
  assert.equal(after(scoped, "    steps:\n"), after(full, "    steps:\n").replaceAll("preview-full-", "preview-scoped-"))
  assert.equal(after(scoped, "    runs-on:").split("    steps:\n")[0], after(full, "    runs-on:").split("    steps:\n")[0])
  assert.equal(scoped.split("    strategy:")[0].split("    env:\n")[1], full.split("    strategy:")[0].split("    env:\n")[1])
  const judge = jobBlock("preview-scoped")
  assert.match(judge, /needs: \[plan, static, preview-scoped-lane\]/)
  assert.match(judge, /parallel-full-ci\.mjs scoped-judge "\$RUNNER_TEMP\/preview-scoped-judge"/)
  assert.match(judge, /lanes: \$\{\{ steps\.judge\.outputs\.lanes \}\}/)
  assert.match(jobBlock("plan"), /scoped_lanes: \$\{\{ steps\.scope\.outputs\.scoped_lanes \}\}/)
  assert.match(jobBlock("quality-summary"), /- preview-scoped-lane\n\s+- preview-scoped\n/)
  // the full path keeps its jobs and check names
  for (const name of ["preview-full-run1", "preview-full-review", "preview-full", "quality-summary"]) jobBlock(name)
  assert.doesNotMatch(workflow, /scoped-ci\.sh/)
})

// getJson (the REST reader of the judges): HTTP 5xx is retried twice and logged; 4xx is not retried.
test("getJson retries HTTP 5xx twice with a log line each time, and does not retry 4xx", async () => {
  const run = async (statuses) => {
    const requests = []
    const server = createServer((request, response) => {
      const status = statuses[Math.min(requests.length, statuses.length - 1)]
      requests.push({ url: request.url, authorization: request.headers.authorization })
      response.writeHead(status, { "content-type": "application/json" })
      response.end(JSON.stringify(status === 200 ? { total_count: 0, jobs: [] } : { message: `stub ${status}` }))
    })
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
    const lines = []
    const get = getJson("fixture-token", "ISSEI51/flow-design", { api: `http://127.0.0.1:${server.address().port}`,
      retry: { log: (line) => lines.push(line), sleep: async () => {} } })
    try {
      return { result: await get("/actions/runs/4747/attempts/1/jobs?per_page=100"), requests, lines }
    } catch (error) { return { error, requests, lines } } finally { await new Promise((resolve) => server.close(resolve)) }
  }
  const retried = await run([500, 200])
  assert.deepEqual(retried.result, { total_count: 0, jobs: [] })
  assert.equal(retried.requests.length, 2)
  assert.ok(retried.requests.every((request) => request.url === "/repos/ISSEI51/flow-design/actions/runs/4747/attempts/1/jobs?per_page=100" &&
    request.authorization === "Bearer fixture-token"))
  assert.deepEqual(retried.lines, ["GitHub request GET /actions/runs/4747/attempts/1/jobs?per_page=100 failed with HTTP 500; retry 1 of 2 in 2000 ms"])
  const always = await run([502])
  assert.equal(always.error?.message, "GitHub API /actions/runs/4747/attempts/1/jobs?per_page=100 returned HTTP 502")
  assert.equal(always.requests.length, 3)
  assert.equal(always.lines.length, 2)
  for (const status of [403, 404]) {
    const client = await run([status, 200])
    assert.equal(client.error?.message, `GitHub API /actions/runs/4747/attempts/1/jobs?per_page=100 returned HTTP ${status}`)
    assert.equal(client.requests.length, 1)
    assert.deepEqual(client.lines, [])
  }
})

test("each attempt of getJson ends after 30 s by default, so a request without a response fails in about 100 s", async () => {
  const calls = []
  const lines = []
  const fetchImpl = async (url, options) => {
    calls.push(options)
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError")
  }
  const get = getJson("fixture-token", "ISSEI51/flow-design", { retry: { fetchImpl, log: (line) => lines.push(line), sleep: async () => {} } })
  await assert.rejects(get("/actions/runs/4747"),
    /^Error: GitHub request GET \/actions\/runs\/4747 failed after 3 attempts: no response within 30000 ms$/)
  assert.equal(calls.length, 3)
  assert.ok(calls.every((options) => options.signal instanceof AbortSignal))
  assert.equal(lines.length, 2)
})
