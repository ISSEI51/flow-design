// The Chromium lanes run 2 Playwright workers and pages-chromium is split by spec file into
// pages-chromium-1 to -3 (scripts/quality/parallel-selection.mjs LANES and PAGES_CHROMIUM_SHARDS). These tests check that the
// judges reject a lane that ran with another worker count, a missing shard, a test ID saved by two lanes and a test ID
// saved by no lane. The modules are imported as namespaces so that each test fails on its own, not at module link time,
// when it runs against a checkout without these exports.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { test } from "node:test"
import * as fullCi from "./parallel-full-ci.mjs"
import * as ledger from "./preview-test-ledger.mjs"
import * as review from "./parallel-review.mjs"
import * as selection from "./parallel-selection.mjs"

const LANE_WORKERS = { ssr: 3, "patterns-chromium-desktop": 2, "patterns-chromium-mobile": 2, "patterns-webkit": 2,
  "pages-chromium-1": 2, "pages-chromium-2": 2, "pages-chromium-3": 2, "pages-webkit-1": 2, "pages-webkit-2": 2, "pages-webkit-3": 2, "components-chromium": 2, "components-webkit": 2 }
const PARTS = ["pages-chromium-1", "pages-chromium-2", "pages-chromium-3"]
const CHROMIUM_LANES = ["patterns-chromium-desktop", "patterns-chromium-mobile", "pages-chromium-1", "pages-chromium-2", "pages-chromium-3", "components-chromium"]
const ENV = { GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1" }

test("LANES has these lanes in matrix order; every Chromium lane runs 2 workers, ssr 3 and the WebKit lanes 2", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(selection.LANES).map(([lane, value]) => [lane, value.workers])), LANE_WORKERS)
  assert.deepEqual(Object.keys(selection.LANES), Object.keys(LANE_WORKERS))
  for (const lane of PARTS)
    assert.deepEqual(selection.LANES[lane], { group: "pages", projects: ["desktop", "mobile"], workers: 2 }, lane)
  assert.equal(Object.hasOwn(selection.LANES, "pages-chromium"), false)
})

test("the workers command prints 2 for each Chromium lane and rejects the former pages-chromium lane", () => {
  const run = (lane) => spawnSync(process.execPath, ["scripts/quality/parallel-selection.mjs", "workers", lane], { encoding: "utf8" })
  for (const lane of CHROMIUM_LANES) {
    const result = run(lane)
    assert.deepEqual({ status: result.status, stdout: result.stdout }, { status: 0, stdout: "2\n" }, lane)
  }
  const former = run("pages-chromium")
  assert.deepEqual({ status: former.status, stdout: former.stdout }, { status: 2, stdout: "" })
})

// recordProblems compares the lane-start and lane-end records with LANES in both scopes; inspectLane compares the
// Playwright report's config.workers and argv with the same value (parallel-full-ci.test.mjs runs those end to end).
test("a Chromium lane record with 3 workers is rejected in the full and the scoped scope; 2 workers is accepted", () => {
  const empty = { selected: [], list: "" }
  for (const scope of [fullCi.LANE_SCOPES.full, fullCi.LANE_SCOPES.scoped]) for (const lane of CHROMIUM_LANES) {
    const commandReasons = (workers) => {
      const record = { schemaVersion: 2, phase: "start", lane, command: { executable: "node_modules/playwright/cli.js",
        config: "preview/playwright.config.ts", projects: selection.LANES[lane].projects, workers, testList: "selection.txt",
        reporter: "list,json", output: "test-results", trace: fullCi.laneTrace(lane) } }
      return fullCi.recordProblems(record, { env: {}, checkout: {}, lane, phase: "start", selection: empty, scope })
        .filter((reason) => reason === `${lane} start: command or projects differ`)
    }
    assert.deepEqual(commandReasons(3), [`${lane} start: command or projects differ`], `${scope.job} ${lane}`)
    assert.deepEqual(commandReasons(1), [`${lane} start: command or projects differ`], `${scope.job} ${lane}`)
    assert.deepEqual(commandReasons(2), [], `${scope.job} ${lane}`)
  }
})

test("PAGES_CHROMIUM_SHARDS assigns whole Pages spec files to shard 1, 2 or 3; other files use the first byte of SHA-256 modulo 3", () => {
  const table = Object.entries(selection.PAGES_CHROMIUM_SHARDS)
  assert.ok(table.length > 0)
  assert.ok(table.every(([file, shard]) => /^pages-[a-z0-9-]+\.spec\.ts$/.test(file) && !file.endsWith("-ssr.spec.ts") && [1, 2, 3].includes(shard)))
  assert.deepEqual([...new Set(table.map(([, shard]) => shard))].sort(), [1, 2, 3])
  for (const [file, shard] of table) assert.equal(selection.pagesChromiumLaneOf(file), `pages-chromium-${shard}`, file)
  // A file that is not in the table: the first byte of SHA-256(file name), modulo 3, plus 1. Fixed expected values.
  assert.deepEqual(["pages-zz-new-d.spec.ts", "pages-zz-new-g.spec.ts", "pages-zz-new-a.spec.ts"].map(selection.pagesChromiumLaneOf), PARTS)
  for (const file of ["pages-zz-new-a.spec.ts", "pages-zz-new-b.spec.ts"]) {
    const shard = parseInt(createHash("sha256").update(file).digest("hex").slice(0, 2), 16) % 3 + 1
    assert.equal(selection.pagesChromiumLaneOf(file), `pages-chromium-${shard}`, file)
  }
  for (const invalid of ["", undefined, null, 1]) assert.throws(() => selection.pagesChromiumLaneOf(invalid), /invalid Pages spec file/)
})

// A Pages spec file outside the table still goes to one shard (the SHA-256 fallback), but not by its measured weight,
// and a removed or renamed file leaves an entry that no listing has. A PR that adds, renames or removes a Pages spec
// file therefore updates PAGES_CHROMIUM_SHARDS too (docs/quality/ci-verification.md).
test("PAGES_CHROMIUM_SHARDS lists exactly the Pages spec files of the test ledger that are not SSR files", () => {
  const pages = [...ledger.readManifest()].filter(([file, group]) => group === "Pages" && !file.endsWith("-ssr.spec.ts"))
    .map(([file]) => file).sort()
  assert.ok(pages.length > 0)
  assert.deepEqual(Object.keys(selection.PAGES_CHROMIUM_SHARDS).sort(), pages,
    "update PAGES_CHROMIUM_SHARDS in scripts/quality/parallel-selection.mjs with the Pages spec files of preview/test-ledger.json")
})

const spec = (file, title, projects) => ({ title: file, file, specs: [{ id: `${file}-${title}`, file, title,
  tests: projects.map((project) => ({ projectId: project, projectName: project, expectedStatus: "passed", annotations: [],
    timeout: 30000, results: [], status: "skipped" })) }] })
const report = (suites) => ({ suites, errors: [], stats: { unexpected: 0 }, config: { projects: selection.ALL_PROJECTS.map((name) => ({ name })) } })
const ALL = ["desktop", "mobile", "webkit", "webkit-mobile"]
function listings(pagesFiles) {
  const pages = pagesFiles.flatMap((file) => [spec(file, "first", ALL), spec(file, "second", ALL)])
  const ssr = [spec("pages-foundation-ssr.spec.ts", "ssr", ALL)]
  const patterns = [spec("advanced.spec.ts", "pattern", ALL)]
  const components = [spec("components.spec.ts", "component", ALL)]
  return { full: report([...ssr, ...patterns, ...pages, ...components]), ssr: report(ssr), patterns: report(patterns),
    pages: report(pages), components: report(components) }
}
const ids = (tests) => tests.map(selection.testIdentity)

test("the Pages Chromium shards hold each Pages Chromium test ID once, together exactly the former pages-chromium IDs", () => {
  // every table file and three files outside the table, one for each fallback shard
  const files = [...Object.keys(selection.PAGES_CHROMIUM_SHARDS), "pages-zz-new-d.spec.ts", "pages-zz-new-g.spec.ts", "pages-zz-new-a.spec.ts"]
  const input = listings(files)
  const byLane = selection.selectionFromListings(input)
  assert.deepEqual(Object.keys(byLane), Object.keys(LANE_WORKERS))
  // the former pages-chromium lane selected every Pages test of the desktop and mobile projects
  const former = selection.testsOf(input.pages).filter((t) => t.project === "desktop" || t.project === "mobile")
  const held = PARTS.flatMap((lane) => ids(byLane[lane]))
  assert.equal(new Set(held).size, held.length)
  assert.equal(held.length, files.length * 2 * 2)
  assert.deepEqual(held.sort(), ids(former).sort())
  // a spec file's desktop and mobile tests are in the same shard, the shard of its file
  for (const lane of PARTS) for (const t of byLane[lane]) {
    assert.ok(t.project === "desktop" || t.project === "mobile", lane)
    assert.equal(selection.pagesChromiumLaneOf(t.file), lane, t.file)
  }
  // every listed test is in exactly one lane
  const all = Object.values(byLane).flatMap(ids)
  assert.equal(all.length, new Set(all).size)
  assert.equal(all.length, selection.testsOf(input.full).length)
  // deterministic: the same listing gives the same partition, also from a reordered listing
  assert.deepEqual(selection.selectionFromListings(listings(files)), byLane)
  assert.deepEqual(Object.fromEntries(Object.entries(selection.selectionFromListings(listings([...files].reverse()))).map(([l, t]) => [l, ids(t)])),
    Object.fromEntries(Object.entries(byLane).map(([l, t]) => [l, ids(t)])))
})

test("a Pages listing that leaves one shard without a test is rejected", () => {
  for (const shard of [1, 2, 3]) {
    const files = Object.keys(selection.PAGES_CHROMIUM_SHARDS).filter((file) => selection.PAGES_CHROMIUM_SHARDS[file] !== shard)
    assert.throws(() => selection.selectionFromListings(listings(files)),
      { message: `lane partition is incomplete: no test in pages-chromium-${shard}` })
  }
})

// The partition is complete only when the lanes together hold every test of the full listing once. A test that only
// the full listing has is in no group (the groups select fewer tests than the full listing); a Pages file outside the
// table is still in one of the shards, so the lanes hold exactly as many tests as the full listing.
test("the lanes hold every full listing test once; a test that only the full listing has fails the lane partition", () => {
  const files = [...Object.keys(selection.PAGES_CHROMIUM_SHARDS), "pages-zz-new-a.spec.ts", "pages-zz-new-b.spec.ts"]
  const byLane = selection.selectionFromListings(listings(files))
  const full = selection.testsOf(listings(files).full).length
  assert.equal(full, (3 + files.length * 2) * 4)
  assert.equal(Object.values(byLane).reduce((sum, tests) => sum + tests.length, 0), full)
  assert.deepEqual(Object.values(byLane).flatMap(ids).sort(), ids(selection.testsOf(listings(files).full)).sort())
  const input = listings(files)
  input.full = report([...input.full.suites, spec("pages-zz-full-only.spec.ts", "only in the full listing", ["desktop"])])
  assert.throws(() => selection.selectionFromListings(input),
    { message: `lane partition is incomplete: the groups select ${full} of the ${full + 1} full listing tests` })
})

test("lanePartitionProblem compares the sum of the lanes with the full listing and rejects an empty lane", () => {
  const lanes = (counts) => Object.fromEntries(Object.keys(LANE_WORKERS).map((lane) => [lane, Array.from({ length: counts[lane] ?? 1 }, (_, i) => ({ i }))]))
  const n = Object.keys(LANE_WORKERS).length // one test in each lane
  const problem = (universeSize, assignedSize, counts) => selection.lanePartitionProblem({ universeSize, assignedSize, byLane: lanes(counts) })
  assert.equal(problem(n, n, {}), null)
  // a test put in no lane, and a test put in two lanes
  assert.equal(problem(n + 1, n + 1, {}), `lane partition is incomplete: the lanes hold ${n} tests, the full listing ${n + 1}`)
  assert.equal(problem(n, n, { "pages-chromium-2": 2 }), `lane partition is incomplete: the lanes hold ${n + 1} tests, the full listing ${n}`)
  assert.equal(problem(n + 1, n, {}), `lane partition is incomplete: the groups select ${n} of the ${n + 1} full listing tests`)
  assert.equal(problem(n, n, { "pages-chromium-1": 2, "pages-chromium-2": 0 }), "lane partition is incomplete: no test in pages-chromium-2")
  // an empty lane other than the Pages Chromium shards: the sum stays the same, only the empty lane is reported
  assert.equal(problem(n, n, { ssr: 0, "components-webkit": 2 }), "lane partition is incomplete: no test in ssr")
})

const laneJobName = (lane) => `preview-full-run1 (${lane})`
function jobListing(lanes) {
  const jobs = [...lanes.map((lane, i) => ({ id: 200 + i, name: laneJobName(lane), run_id: 123, run_attempt: 1 })),
    { id: 300, name: "plan", run_id: 123, run_attempt: 1 }, { id: 301, name: "static", run_id: 123, run_attempt: 1 },
    { id: 302, name: "preview-full-run1", run_id: 123, run_attempt: 1 }]
  return { total_count: jobs.length, jobs }
}
const artifactListing = (lanes) => {
  const artifacts = lanes.map((lane, i) => ({ id: 100 + i, name: `preview-full-123-1-${lane}` }))
  return { total_count: artifacts.length, artifacts }
}
const withoutLane = (lane) => Object.keys(LANE_WORKERS).filter((name) => name !== lane)

test("a full run without one Pages Chromium shard job, or with the former single pages-chromium job, is rejected", () => {
  const selected = fullCi.selectJobs(jobListing(Object.keys(LANE_WORKERS)), ENV)
  assert.deepEqual(selected.lanes.map((job) => job.lane), Object.keys(LANE_WORKERS))
  for (const missing of PARTS)
    assert.throws(() => fullCi.selectJobs(jobListing(withoutLane(missing)), ENV),
      new RegExp(`differ from the ${Object.keys(LANE_WORKERS).length} expected lanes: missing \\["preview-full-run1 \\(${missing}\\)"\\]`))
  const former = [...Object.keys(LANE_WORKERS).filter((lane) => !PARTS.includes(lane)), "pages-chromium"]
  assert.throws(() => fullCi.selectJobs(jobListing(former), ENV),
    /missing \["preview-full-run1 \(pages-chromium-1\)","preview-full-run1 \(pages-chromium-2\)","preview-full-run1 \(pages-chromium-3\)"\], extra \["preview-full-run1 \(pages-chromium\)"\]/)
  assert.throws(() => fullCi.selectJobs(jobListing([...Object.keys(LANE_WORKERS), "pages-chromium-2"]), ENV), /repeated \["preview-full-run1 \(pages-chromium-2\)"\]/)
})

test("a full run without one Pages Chromium shard artifact is rejected before any download", () => {
  assert.doesNotThrow(() => fullCi.requireCurrentLaneArtifacts(artifactListing(Object.keys(LANE_WORKERS)), ENV))
  for (const missing of PARTS)
    assert.throws(() => fullCi.requireCurrentLaneArtifacts(artifactListing(withoutLane(missing)), ENV),
      new RegExp(`differ from the ${Object.keys(LANE_WORKERS).length} expected lanes: missing \\["preview-full-123-1-${missing}"\\]`))
})

test("a scoped Pages run without one shard job or artifact is rejected", () => {
  const lanes = selection.lanesForPlanGroups(["Pages"])
  assert.deepEqual(lanes, [...PARTS, "pages-webkit-1", "pages-webkit-2", "pages-webkit-3"])
  const scope = fullCi.LANE_SCOPES.scoped
  const jobs = (planned) => {
    const list = [...planned.map((lane, i) => ({ id: 400 + i, name: scope.jobName(lane), run_id: 123, run_attempt: 1 })),
      { id: 300, name: "plan", run_id: 123, run_attempt: 1 }, { id: 301, name: "static", run_id: 123, run_attempt: 1 }]
    return { total_count: list.length, jobs: list }
  }
  const artifacts = (planned) => {
    const list = planned.map((lane, i) => ({ id: 500 + i, name: `${scope.prefix}-123-1-${lane}` }))
    return { total_count: list.length, artifacts: list }
  }
  assert.deepEqual(fullCi.selectScopedJobs(jobs(lanes), ENV, lanes).lanes.map((job) => job.lane), lanes)
  assert.doesNotThrow(() => fullCi.requireScopedLaneArtifacts(artifacts(lanes), ENV, lanes))
  for (const missing of PARTS) {
    const present = lanes.filter((lane) => lane !== missing)
    assert.throws(() => fullCi.selectScopedJobs(jobs(present), ENV, lanes), new RegExp(`missing \\["preview-scoped \\(${missing}\\)"\\]`))
    assert.throws(() => fullCi.requireScopedLaneArtifacts(artifacts(present), ENV, lanes), new RegExp(`missing \\["${scope.prefix}-123-1-${missing}"\\]`))
  }
})

test("a protected review that binds the lanes without one Pages Chromium shard is rejected", () => {
  const reasonsFor = (lanes) => review.parallelReviewProblems({ env: ENV, checkout: {}, environment: undefined, approvals: undefined,
    run: undefined, pull: undefined, jobs: [], reviewerAccess: undefined,
    artifacts: lanes.map((lane, i) => ({ lane, id: 100 + i, digest: `sha256:${"a".repeat(64)}`, zipSha256: "a".repeat(64) })),
    laneJobs: lanes.map((lane, i) => ({ lane, id: 200 + i })), aggregateJob: undefined, reviewJob: undefined, failures: [], reviewNeed: "success" })
    .filter((reason) => /expected lanes/.test(reason))
  assert.deepEqual(reasonsFor(Object.keys(LANE_WORKERS)), [])
  for (const missing of PARTS)
    assert.deepEqual(reasonsFor(withoutLane(missing)), [`review does not contain exactly the ${Object.keys(LANE_WORKERS).length} expected lanes`], missing)
})

function partition() {
  const byLane = {}
  for (const lane of Object.keys(LANE_WORKERS)) byLane[lane] = selection.LANES[lane].projects.map((project) =>
    ({ project, file: lane.startsWith("pages-chromium-") ? Object.keys(selection.PAGES_CHROMIUM_SHARDS)
      .find((file) => selection.PAGES_CHROMIUM_SHARDS[file] === Number(lane.at(-1))) : `${lane}.spec.ts`, titles: ["works"] }))
  return byLane
}

test("full coverage rejects a test ID saved by two Pages Chromium shards, a missing ID, an absent shard and a foreign lane", () => {
  const selectionByLane = partition()
  assert.deepEqual(fullCi.fullCoverageProblems({ laneSelections: structuredClone(selectionByLane), selectionByLane }), [])

  const duplicated = structuredClone(selectionByLane)
  duplicated["pages-chromium-2"].push(structuredClone(selectionByLane["pages-chromium-1"][0]))
  const duplicateReasons = fullCi.fullCoverageProblems({ laneSelections: duplicated, selectionByLane })
  assert.equal(duplicateReasons.length, 1)
  assert.match(duplicateReasons[0], /^full: 1 test IDs are selected by more than one lane: .*\(pages-chromium-1, pages-chromium-2\)$/)

  const missing = structuredClone(selectionByLane)
  const dropped = missing["pages-chromium-2"].pop()
  const missingReasons = fullCi.fullCoverageProblems({ laneSelections: missing, selectionByLane })
  assert.deepEqual(missingReasons, [`full: 1 test IDs of the judged partition are in no lane: ${selection.testIdentity(dropped)}`])

  const absent = structuredClone(selectionByLane)
  delete absent["pages-chromium-1"]
  const absentReasons = fullCi.fullCoverageProblems({ laneSelections: absent, selectionByLane })
  assert.equal(absentReasons[0], "full: 1 lanes have no saved selection: pages-chromium-1")
  assert.match(absentReasons[1], /^full: 2 test IDs of the judged partition are in no lane: /)

  const foreign = structuredClone(selectionByLane)
  foreign["pages-chromium"] = [{ project: "desktop", file: "pages-zz-new-a.spec.ts", titles: ["works"] }]
  foreign["pages-chromium-1"].push(null)
  assert.deepEqual(fullCi.fullCoverageProblems({ laneSelections: foreign, selectionByLane }),
    ["full: 2 selected test IDs are outside the judged partition: invalid selection entry (pages-chromium-1); unknown lane pages-chromium"])
})
