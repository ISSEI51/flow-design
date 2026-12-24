// pages-webkit is split by spec file into pages-webkit-1, pages-webkit-2 and pages-webkit-3 (scripts/quality/parallel-selection.mjs
// LANES and PAGES_WEBKIT_SHARDS), as pages-chromium is (parallel-chromium-lanes.test.mjs). These tests check that every Pages
// WebKit test is in exactly one of these lanes, that the table lists the Pages spec files with WebKit tests, and that the
// judges reject a missing, an extra and a repeated part and the former single lane.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import * as fullCi from "./parallel-full-ci.mjs"
import * as ledger from "./preview-test-ledger.mjs"
import * as review from "./parallel-review.mjs"
import * as selection from "./parallel-selection.mjs"

const SHARDS = ["pages-webkit-1", "pages-webkit-2", "pages-webkit-3"]
const ALL_LANES = Object.keys(selection.LANES)
const TABLE = selection.PAGES_WEBKIT_SHARDS
const filesOf = (shard) => Object.keys(TABLE).filter((file) => TABLE[file] === shard)
const ENV = { GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1" }
const without = (lane) => ALL_LANES.filter((name) => name !== lane)
const FORMER = [...ALL_LANES.filter((lane) => !SHARDS.includes(lane) && lane !== "pages-chromium-3"), "pages-webkit"]

test("LANES has the three Pages WebKit parts with both WebKit projects and 2 workers, and no pages-webkit lane", () => {
  assert.deepEqual(ALL_LANES.filter((lane) => lane.startsWith("pages-webkit")), SHARDS)
  for (const lane of SHARDS) assert.deepEqual(selection.LANES[lane], { group: "pages", projects: ["webkit", "webkit-mobile"], workers: 2 }, lane)
})

test("PAGES_WEBKIT_SHARDS assigns whole Pages spec files to shard 1, 2 or 3; other files use the first byte of SHA-256 modulo 3", () => {
  assert.deepEqual([...new Set(Object.values(TABLE))].sort(), [1, 2, 3])
  for (const [file, shard] of Object.entries(TABLE)) assert.equal(selection.pagesWebkitLaneOf(file), `pages-webkit-${shard}`, file)
  // Files that are not in the table; first bytes of SHA-256(file name) 0, 52, 209. Fixed expected values.
  assert.deepEqual(["pages-zz-new-d.spec.ts", "pages-zz-new-g.spec.ts", "pages-zz-new-a.spec.ts"].map(selection.pagesWebkitLaneOf), SHARDS)
  for (const invalid of ["", undefined, null, 1]) assert.throws(() => selection.pagesWebkitLaneOf(invalid), /invalid Pages spec file/)
})

// A Pages spec file outside the table still goes to one part (the SHA-256 fallback), but not by its measured weight. A PR
// that adds, renames or removes a Pages spec file with @webkit tests therefore updates PAGES_WEBKIT_SHARDS too. The WebKit
// projects select the tests tagged @webkit (preview/playwright.config.ts).
test("PAGES_WEBKIT_SHARDS lists exactly the Pages spec files of the test ledger with @webkit tests that are not SSR files", () => {
  const pages = [...ledger.readManifest()].filter(([file, group]) => group === "Pages" && !file.endsWith("-ssr.spec.ts"))
    .map(([file]) => file).filter((file) => readFileSync(new URL(`../../preview/tests/${file}`, import.meta.url), "utf8").includes("@webkit")).sort()
  assert.ok(pages.length > 0)
  assert.deepEqual(Object.keys(TABLE).sort(), pages,
    "update PAGES_WEBKIT_SHARDS in scripts/quality/parallel-selection.mjs with the Pages spec files that have @webkit tests")
})

// JavaScript keeps only the last of two equal keys of an object, so a repeated file is visible only in the source text.
test("PAGES_CHROMIUM_SHARDS and PAGES_WEBKIT_SHARDS name each spec file once in the source text", () => {
  const source = readFileSync(new URL("./parallel-selection.mjs", import.meta.url), "utf8")
  for (const name of ["PAGES_CHROMIUM_SHARDS", "PAGES_WEBKIT_SHARDS"]) {
    const body = source.split(`export const ${name} = Object.freeze({\n`)[1].split("\n})")[0]
    const files = [...body.matchAll(/^\s*"([^"]+)":/gm)].map((match) => match[1])
    assert.deepEqual(files.filter((file, i) => files.indexOf(file) !== i), [], `${name} names a file more than once`)
    assert.deepEqual(files.toSorted(), Object.keys(selection[name]).sort(), name)
  }
})

const spec = (file, title) => ({ title: file, file, specs: [{ id: `${file}-${title}`, file, title,
  tests: selection.ALL_PROJECTS.map((project) => ({ projectId: project, projectName: project, expectedStatus: "passed", annotations: [],
    timeout: 30000, results: [], status: "skipped" })) }] })
const report = (suites) => ({ suites, errors: [], stats: { unexpected: 0 }, config: { projects: selection.ALL_PROJECTS.map((name) => ({ name })) } })
function listings(files) {
  const pages = files.flatMap((file) => [spec(file, "first"), spec(file, "second")])
  const ssr = [spec("pages-foundation-ssr.spec.ts", "ssr")]
  const patterns = [spec("advanced.spec.ts", "pattern")]
  const components = [spec("components.spec.ts", "component")]
  return { full: report([...ssr, ...patterns, ...pages, ...components]), ssr: report(ssr), patterns: report(patterns),
    pages: report(pages), components: report(components) }
}
const ids = (tests) => tests.map(selection.testIdentity)

test("the three parts hold each Pages WebKit test ID once, together exactly the former pages-webkit IDs", () => {
  const files = [...Object.keys(TABLE), "pages-zz-new-a.spec.ts", "pages-zz-new-d.spec.ts"]
  const input = listings(files)
  const byLane = selection.selectionFromListings(input)
  // the former pages-webkit lane selected every Pages test of the webkit and webkit-mobile projects
  const former = selection.testsOf(input.pages).filter((t) => t.project === "webkit" || t.project === "webkit-mobile")
  const held = SHARDS.flatMap((lane) => ids(byLane[lane]))
  assert.equal(new Set(held).size, held.length)
  assert.equal(held.length, files.length * 2 * 2)
  assert.deepEqual(held.sort(), ids(former).sort())
  // both WebKit projects of a spec file are in the part of the file, and no Chromium test is
  for (const lane of SHARDS) for (const t of byLane[lane]) {
    assert.ok(t.project === "webkit" || t.project === "webkit-mobile", lane)
    assert.equal(selection.pagesWebkitLaneOf(t.file), lane, t.file)
  }
  const all = Object.values(byLane).flatMap(ids)
  assert.equal(new Set(all).size, all.length)
  assert.equal(all.length, selection.testsOf(input.full).length)
  assert.deepEqual(selection.selectionFromListings(listings(files)), byLane)
})

test("a Pages listing that leaves one part without a test is rejected", () => {
  for (const shard of [1, 2, 3]) {
    const files = Object.keys(TABLE).filter((file) => TABLE[file] !== shard)
    assert.throws(() => selection.selectionFromListings(listings(files)),
      { message: `lane partition is incomplete: no test in pages-webkit-${shard}` }, String(shard))
  }
})

const listing = (key, items) => ({ total_count: items.length, [key]: items })
const jobs = (scope, lanes) => listing("jobs", [...lanes.map((lane, i) => ({ id: 200 + i, name: scope.jobName(lane), run_id: 123, run_attempt: 1 })),
  { id: 300, name: "plan", run_id: 123, run_attempt: 1 }, { id: 301, name: "static", run_id: 123, run_attempt: 1 },
  ...(scope === fullCi.LANE_SCOPES.full ? [{ id: 302, name: "preview-full-run1", run_id: 123, run_attempt: 1 }] : [])])
const artifacts = (scope, lanes) => listing("artifacts", lanes.map((lane, i) => ({ id: 100 + i, name: `${scope.prefix}-123-1-${lane}` })))

test("a full and a scoped run with a missing, an extra or a repeated part, or with the former pages-webkit lane, are rejected", () => {
  const { full, scoped } = fullCi.LANE_SCOPES
  const planned = selection.lanesForPlanGroups(["Pages"])
  assert.deepEqual(planned, ["pages-chromium-1", "pages-chromium-2", "pages-chromium-3", ...SHARDS])
  for (const [scope, expected, selectJobs, requireArtifacts] of [
    [full, ALL_LANES, (value) => fullCi.selectJobs(value, ENV), (value) => fullCi.requireCurrentLaneArtifacts(value, ENV)],
    [scoped, planned, (value) => fullCi.selectScopedJobs(value, ENV, planned), (value) => fullCi.requireScopedLaneArtifacts(value, ENV, planned)],
  ]) {
    assert.deepEqual(selectJobs(jobs(scope, expected)).lanes.map((job) => job.lane), expected)
    assert.doesNotThrow(() => requireArtifacts(artifacts(scope, expected)))
    const check = (lanes, kind, lane) => {
      assert.throws(() => selectJobs(jobs(scope, lanes)), (error) => error.message.includes(`${kind} ["${scope.jobName(lane)}"`), `${scope.job} job ${kind} ${lane}`)
      assert.throws(() => requireArtifacts(artifacts(scope, lanes)), (error) => error.message.includes(`${kind} ["${scope.prefix}-123-1-${lane}"`),
        `${scope.job} artifact ${kind} ${lane}`)
    }
    for (const lane of SHARDS) {
      check(expected.filter((name) => name !== lane), "missing", lane)
      check([...expected, lane], "repeated", lane)
    }
    check([...expected, "pages-webkit-4"], "extra", "pages-webkit-4")
    const former = [...expected.filter((lane) => !SHARDS.includes(lane)), "pages-webkit"]
    check(former, "missing", "pages-webkit-1")
    check(former, "extra", "pages-webkit")
  }
})

test("a protected review that binds the lanes without one part, or the nine lanes before the split, is rejected", () => {
  const reasonsFor = (lanes) => review.parallelReviewProblems({ env: ENV, checkout: {}, environment: undefined, approvals: undefined,
    run: undefined, pull: undefined, jobs: [], reviewerAccess: undefined,
    artifacts: lanes.map((lane, i) => ({ lane, id: 100 + i, digest: `sha256:${"a".repeat(64)}`, zipSha256: "a".repeat(64) })),
    laneJobs: lanes.map((lane, i) => ({ lane, id: 200 + i })), aggregateJob: undefined, reviewJob: undefined, failures: [], reviewNeed: "success" })
    .filter((reason) => /expected lanes/.test(reason))
  assert.deepEqual(reasonsFor(ALL_LANES), [])
  assert.equal(FORMER.length, 9)
  for (const lanes of [...SHARDS.map(without), FORMER]) assert.deepEqual(reasonsFor(lanes), [`review does not contain exactly the ${ALL_LANES.length} expected lanes`], lanes.join())
})

test("full coverage rejects a test ID saved by two parts, a missing ID, an absent part and the former pages-webkit lane", () => {
  const selectionByLane = Object.fromEntries(ALL_LANES.map((lane) => [lane, selection.LANES[lane].projects.map((project) =>
    ({ project, file: SHARDS.includes(lane) ? filesOf(Number(lane.at(-1)))[0] : `${lane}.spec.ts`, titles: ["works"] }))]))
  const problems = (change) => {
    const laneSelections = structuredClone(selectionByLane)
    change(laneSelections)
    return fullCi.fullCoverageProblems({ laneSelections, selectionByLane })
  }
  assert.deepEqual(problems(() => {}), [])
  const repeated = problems((lanes) => { lanes["pages-webkit-3"].push(structuredClone(lanes["pages-webkit-1"][0])) })
  assert.equal(repeated.length, 1)
  assert.match(repeated[0], /^full: 1 test IDs are selected by more than one lane: .*\(pages-webkit-1, pages-webkit-3\)$/)
  const dropped = selectionByLane["pages-webkit-2"].at(-1)
  assert.deepEqual(problems((lanes) => { lanes["pages-webkit-2"].pop() }),
    [`full: 1 test IDs of the judged partition are in no lane: ${selection.testIdentity(dropped)}`])
  assert.equal(problems((lanes) => { delete lanes["pages-webkit-2"] })[0], "full: 1 lanes have no saved selection: pages-webkit-2")
  const former = problems((lanes) => {
    lanes["pages-webkit"] = SHARDS.flatMap((lane) => lanes[lane])
    for (const lane of SHARDS) delete lanes[lane]
  })
  assert.equal(former[0], "full: 3 lanes have no saved selection: pages-webkit-1, pages-webkit-2, pages-webkit-3")
  assert.ok(former.some((reason) => reason.includes("unknown lane pages-webkit")), former.join("\n"))
})
