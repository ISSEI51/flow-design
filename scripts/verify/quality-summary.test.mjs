import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

const names = ["plan", "static", "site-browser", "registry-install", "preview-scoped-lane", "preview-scoped",
  "preview-full-reuse", "preview-full-lane", "preview-full-run1", "preview-full-review", "preview-full",
  "skills-package", "skills-fixtures"]
function needs(flags = {}) {
  const value = Object.fromEntries(names.map((name) => [name, { result: "skipped", outputs: {} }]))
  value.plan = { result: "success", outputs: {
    full: "false", preview: "false", site: "false", registry: "false",
    skills: "false", skills_fixtures: "false", unselected_jobs: "[]", date_only: "", scoped_lanes: "[]", ...flags,
  } }
  value.static.result = "success"
  return value
}
function run(value, extraEnv = {}) {
  const dir = mkdtempSync(join(tmpdir(), "flow-quality-summary-test-"))
  try {
    const path = join(dir, "verdict.json")
    const result = spawnSync(process.execPath, ["scripts/verify/quality-summary.mjs", path], {
      cwd: process.cwd(), encoding: "utf8",
      env: { ...process.env, NEEDS_JSON: JSON.stringify(value),
        GITHUB_EVENT_NAME: "pull_request", GITHUB_RUN_ATTEMPT: "1", ...extraEnv },
    })
    return { code: result.status, verdict: JSON.parse(readFileSync(path, "utf8")) }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

test("site-only scope passes with exact skip results", () => {
  const value = needs({ site: "true" })
  value["site-browser"].result = "success"
  const result = run(value)
  assert.equal(result.code, 0)
  assert.equal(result.verdict.verdict, "pass")
})

// An unresolved range whose commit tracks no file of the skills areas (scripts/quality/plan.mjs unresolvedSkillsScope):
// every check except the two skills jobs, which the plan names with the reason.
const LEFT_OUT = [
  { job: "skills-package", reason: "the commit tracks no file under skills/flow-design/ or docs/agent-skills/, and no site/content/agent-skills.json" },
  { job: "skills-fixtures", reason: "the commit tracks no file under docs/agent-skills/fixtures/" }]
function unresolvedRun(unselected = LEFT_OUT, flags = {}) {
  const value = needs({ full: "true", preview: "true", site: "true", registry: "true", unselected_jobs: JSON.stringify(unselected), ...flags })
  for (const name of ["site-browser", "registry-install", "preview-full", "preview-full-lane", "preview-full-run1"]) value[name].result = "success"
  value["preview-full-reuse"] = { result: "success", outputs: { reuse: "false" } }
  return value
}

test("the verdict records the skills jobs that an unresolved range left out, and why (review of PR #113, N1)", () => {
  let result = run(unresolvedRun(), { GITHUB_EVENT_NAME: "push" })
  assert.equal(result.code, 0, JSON.stringify(result.verdict.problems))
  assert.deepEqual(result.verdict.unselectedJobs, LEFT_OUT)
  assert.equal(result.verdict.selectedJobsConcluded, true)
  assert.deepEqual([result.verdict.results["skills-package"], result.verdict.results["skills-fixtures"]], ["skipped", "skipped"])
  // One job left out, the other selected and run.
  const one = unresolvedRun([LEFT_OUT[1]], { skills: "true" })
  one["skills-package"].result = "success"
  result = run(one, { GITHUB_EVENT_NAME: "push" })
  assert.equal(result.code, 0, JSON.stringify(result.verdict.problems))
  assert.deepEqual(result.verdict.unselectedJobs, [LEFT_OUT[1]])
  // A run that selected its jobs by changed files records an empty list.
  result = run(needs())
  assert.equal(result.code, 0)
  assert.deepEqual(result.verdict.unselectedJobs, [])
})

test("an invalid list of left-out jobs fails closed", () => {
  const selectedButLeftOut = unresolvedRun(LEFT_OUT, { skills: "true" })
  selectedButLeftOut["skills-package"].result = "success"
  const cases = [
    ["missing", (() => { const v = unresolvedRun(); delete v.plan.outputs.unselected_jobs; return v })(), /unselected_jobs: expected a JSON list, got missing/],
    ["not JSON", unresolvedRun(), /unselected_jobs: /, "skills-package"],
    ["not a list", unresolvedRun(), /unselected_jobs: expected a JSON list, got \{\}/, "{}"],
    ["an unknown job", unresolvedRun([{ job: "static", reason: "x" }]), /unselected_jobs: invalid entry \{"job":"static","reason":"x"\}/],
    ["a prototype key as job", unresolvedRun([{ job: "toString", reason: "x" }]), /unselected_jobs: invalid entry/],
    ["a job that is not a string", unresolvedRun([{ job: 1, reason: "x" }]), /unselected_jobs: invalid entry \{"job":1,"reason":"x"\}/],
    ["an entry that is not an object", unresolvedRun(["skills-package"]), /unselected_jobs: invalid entry "skills-package"/],
    ["a null entry", unresolvedRun([null]), /unselected_jobs: invalid entry null/],
    ["a list as entry", unresolvedRun([["skills-package", "x"]]), /unselected_jobs: invalid entry \["skills-package","x"\]/],
    ["a missing reason", unresolvedRun([{ job: "skills-package" }]), /unselected_jobs: invalid entry \{"job":"skills-package"\}/],
    ["a reason that is not a string", unresolvedRun([{ job: "skills-package", reason: 1 }]), /unselected_jobs: invalid entry/],
    ["an empty reason", unresolvedRun([{ job: "skills-package", reason: "" }]), /unselected_jobs: invalid entry/],
    ["an extra key", unresolvedRun([{ ...LEFT_OUT[0], files: [] }]), /unselected_jobs: invalid entry/],
    ["a job twice", unresolvedRun([LEFT_OUT[0], LEFT_OUT[0]]), /unselected_jobs: invalid entry/],
    ["a job that was selected", selectedButLeftOut, /unselected_jobs: skills-package is left out, but skills is true/],
    ["a job whose output is missing", (() => { const v = unresolvedRun([LEFT_OUT[0]]); delete v.plan.outputs.skills; return v })(),
      /unselected_jobs: skills-package is left out, but skills is missing/],
    ["a scoped run", needs({ unselected_jobs: JSON.stringify([LEFT_OUT[1]]) }), /unselected_jobs: jobs are left out only on an unresolved range/],
  ]
  for (const [name, value, problem, raw] of cases) {
    if (raw !== undefined) value.plan.outputs.unselected_jobs = raw
    const result = run(value, { GITHUB_EVENT_NAME: "push" })
    assert.equal(result.code, 1, name)
    assert.match(result.verdict.problems.join("\n"), problem, name)
    assert.equal(result.verdict.selectedJobsConcluded, false, name)
    assert.deepEqual(result.verdict.unselectedJobs, [], name)
  }
})

test("a missing applicable job fails closed", () => {
  const value = needs({ site: "true" })
  const result = run(value)
  assert.equal(result.code, 1)
  assert.match(result.verdict.problems.join(" "), /site-browser/)
})

test("missing or empty date_only uses the ordinary path; unknown values fail", () => {
  const value = needs()
  assert.equal(run(value).code, 0)
  delete value.plan.outputs.date_only
  assert.equal(run(value).code, 0)
  value.plan.outputs.date_only = "unknown"
  const result = run(value)
  assert.equal(result.code, 1)
  assert.match(result.verdict.problems.join(" "), /plan.outputs.date_only/)
})

test("full scope cannot omit preview, site, or registry", () => {
  const value = needs({ full: "true" })
  const result = run(value)
  assert.equal(result.code, 1)
  assert.match(result.verdict.problems.join(" "), /full scope requires preview, site, and registry/)
})

test("the protected review path preserves a raw failure", () => {
  const value = needs({ full: "true", preview: "true", site: "true", registry: "true" })
  for (const name of ["site-browser", "registry-install", "preview-full"]) value[name].result = "success"
  value["preview-full-reuse"] = { result: "success", outputs: { reuse: "false" } }
  for (const name of ["preview-full-lane", "preview-full-run1"]) value[name].result = "failure"
  value["preview-full-run1"].outputs.review_eligible = "true"
  value["preview-full-review"].result = "success"
  assert.equal(run(value).code, 0)
  value["preview-full-run1"].outputs.review_eligible = "false"
  assert.equal(run(value).code, 1)
})

test("date-only full scope skips browser lanes but requires the final verdict", () => {
  const value = needs({ full: "true", preview: "true", site: "true", registry: "true", date_only: "true" })
  for (const name of ["site-browser", "registry-install", "preview-full"]) value[name].result = "success"
  assert.equal(run(value, { GITHUB_EVENT_NAME: "push" }).code, 0)
})

function fullRun(reuse) {
  const value = needs({ full: "true", preview: "true", site: "true", registry: "true" })
  for (const name of ["site-browser", "registry-install", "preview-full"]) value[name].result = "success"
  value["preview-full-reuse"] = { result: "success", outputs: reuse === "true" ? { reuse, proof_attempt: "1", source_run: "49198518588", source_attempt: "2" } : { reuse } }
  if (reuse === "false") for (const name of ["preview-full-lane", "preview-full-run1"]) value[name].result = "success"
  return value
}

test("a full run that reuses an earlier full result requires the reuse job, the final verdict and skipped lanes", () => {
  const reused = run(fullRun("true"), { GITHUB_EVENT_NAME: "push" })
  assert.equal(reused.code, 0, JSON.stringify(reused.verdict.problems))
  assert.equal(reused.verdict.fullResultReused, true)
  assert.deepEqual(reused.verdict.fullResultSource, { runId: "49198518588", attempt: "2" })
  const executed = run(fullRun("false"))
  assert.equal(executed.code, 0, JSON.stringify(executed.verdict.problems))
  assert.equal(executed.verdict.fullResultReused, false)
  assert.equal(executed.verdict.fullResultSource, null)
  for (const [name, change, problem] of [
    ["the lanes ran although the result was reused", (v) => { v["preview-full-lane"].result = "success" }, /preview-full-lane: expected skipped/],
    ["the raw aggregate ran although the result was reused", (v) => { v["preview-full-run1"].result = "success" }, /preview-full-run1: expected skipped/],
    ["the reuse judge failed", (v) => { v["preview-full"].result = "failure" }, /preview-full: expected success/],
    ["the reuse job failed after it set reuse=true, so nothing is reused and the lanes are required",
      (v) => { v["preview-full-reuse"].result = "failure" }, /preview-full-lane: expected success or failure, got skipped/],
    ["the reuse job was skipped in a full run", (v) => { v["preview-full-reuse"].result = "skipped" },
      /preview-full-reuse: expected success, failure, or cancelled, got skipped/],
    ["the reuse output is missing", (v) => { v["preview-full-reuse"].outputs = {} }, /preview-full-reuse.outputs.reuse: expected true or false, got missing/],
    ["the reuse output is unknown", (v) => { v["preview-full-reuse"].outputs.reuse = "yes" }, /preview-full-reuse.outputs.reuse/],
    ["the reuse job is missing from needs", (v) => { delete v["preview-full-reuse"] }, /missing job: preview-full-reuse/],
    ["the source run of the reuse is missing", (v) => { delete v["preview-full-reuse"].outputs.source_run },
      /preview-full-reuse.outputs.source_run: expected a positive integer, got missing/],
    ["the source run of the reuse is empty", (v) => { v["preview-full-reuse"].outputs.source_run = "" },
      /preview-full-reuse.outputs.source_run: expected a positive integer, got missing/],
    ["the source attempt of the reuse is not a number", (v) => { v["preview-full-reuse"].outputs.source_attempt = "two" },
      /preview-full-reuse.outputs.source_attempt: expected a positive integer, got two/],
  ]) {
    const value = fullRun("true")
    change(value)
    const result = run(value, { GITHUB_EVENT_NAME: "push" })
    assert.equal(result.code, 1, name)
    assert.match(result.verdict.problems.join("\n"), problem, name)
  }
  const notReused = fullRun("false")
  for (const name of ["preview-full-lane", "preview-full-run1"]) notReused[name].result = "skipped"
  assert.equal(run(notReused).code, 1, "without reuse the browser lanes and the raw aggregate must run")
})

test("a failed or cancelled reuse job reuses nothing; the run passes only with the browser lanes", () => {
  for (const [result, outputs] of [["failure", { reuse: "false" }], ["failure", {}], ["cancelled", {}]]) {
    const value = fullRun("false")
    value["preview-full-reuse"] = { result, outputs }
    const executed = run(value)
    assert.equal(executed.code, 0, `${result}: ${JSON.stringify(executed.verdict.problems)}`)
    assert.equal(executed.verdict.fullResultReused, false)
    assert.equal(executed.verdict.results["preview-full-reuse"], result)
    for (const name of ["preview-full-lane", "preview-full-run1"]) value[name].result = "skipped"
    assert.match(run(value).verdict.problems.join(" "), /preview-full-lane: expected success or failure, got skipped/, result)
  }
})

test("the reuse job is skipped outside an ordinary full run", () => {
  const siteOnly = needs({ site: "true" })
  siteOnly["site-browser"].result = "success"
  siteOnly["preview-full-reuse"].result = "success"
  assert.match(run(siteOnly).verdict.problems.join(" "), /preview-full-reuse: expected skipped/)
  const dateOnly = needs({ full: "true", preview: "true", site: "true", registry: "true", date_only: "true" })
  for (const name of ["site-browser", "registry-install", "preview-full"]) dateOnly[name].result = "success"
  dateOnly["preview-full-reuse"] = { result: "success", outputs: { reuse: "true" } }
  assert.match(run(dateOnly, { GITHUB_EVENT_NAME: "push" }).verdict.problems.join(" "), /preview-full-reuse: expected skipped/)
})

const planned = JSON.stringify(["patterns-chromium-desktop", "patterns-chromium-mobile", "patterns-webkit",
  "components-chromium", "components-webkit"])
function scoped() {
  const value = needs({ preview: "true", preview_groups: "Components,Patterns", scoped_lanes: planned })
  value["preview-scoped-lane"].result = "success"
  value["preview-scoped"] = { result: "success", outputs: { lanes: planned } }
  return value
}

test("a scoped run passes when the judged lanes are exactly the lanes of the planned groups", () => {
  const result = run(scoped())
  assert.equal(result.code, 0, JSON.stringify(result.verdict.problems))
  assert.equal(result.verdict.results["preview-scoped-lane"], "success")
})

test("a scoped run fails for missing, extra or mismatched lanes and for a failed lane or judge", () => {
  const lanes = JSON.parse(planned)
  for (const [name, change, problem] of [
    ["judge inspected a lane less (evidence missing)", (v) => { v["preview-scoped"].outputs.lanes = JSON.stringify(lanes.slice(1)) }, /preview-scoped.outputs.lanes/],
    ["judge inspected an extra lane", (v) => { v["preview-scoped"].outputs.lanes = JSON.stringify(["ssr", ...lanes]) }, /preview-scoped.outputs.lanes/],
    ["judge recorded no lanes", (v) => { delete v["preview-scoped"].outputs.lanes }, /preview-scoped.outputs.lanes: expected .* got missing/],
    ["plan lists an extra lane", (v) => { v.plan.outputs.scoped_lanes = JSON.stringify([...lanes, "pages-chromium"]) }, /plan.outputs.scoped_lanes/],
    ["plan omits a lane of a planned group", (v) => { v.plan.outputs.scoped_lanes = JSON.stringify(lanes.slice(0, 4)) }, /plan.outputs.scoped_lanes/],
    ["plan has no group", (v) => { v.plan.outputs.preview_groups = "" }, /plan.outputs.preview_groups/],
    ["plan has an unknown group", (v) => { v.plan.outputs.preview_groups = "Components,Unknown" }, /plan.outputs.preview_groups/],
    ["selected and executed IDs differ (judge failed)", (v) => { v["preview-scoped"].result = "failure" }, /preview-scoped: expected success, got failure/],
    ["a lane failed", (v) => { v["preview-scoped-lane"].result = "failure" }, /preview-scoped-lane: expected success, got failure/],
    ["lanes did not run", (v) => { v["preview-scoped-lane"].result = "skipped" }, /preview-scoped-lane: expected success, got skipped/],
    ["judge did not run", (v) => { v["preview-scoped"] = { result: "skipped", outputs: {} } }, /preview-scoped: expected success, got skipped/],
    ["lane job missing from needs", (v) => { delete v["preview-scoped-lane"] }, /missing job: preview-scoped-lane/],
  ]) {
    const value = scoped()
    change(value)
    const result = run(value)
    assert.equal(result.code, 1, name)
    assert.match(result.verdict.problems.join("\n"), problem, name)
  }
})

// The Pages group runs pages-chromium-1 to -3 and pages-webkit-1 to -3; a plan or judge with the former single
// pages-chromium or pages-webkit lane, or without one of the shards, fails.
test("a scoped Pages run passes with every Pages shard and fails without one or with a former single lane", () => {
  const pages = JSON.stringify(["pages-chromium-1", "pages-chromium-2", "pages-chromium-3", "pages-webkit-1", "pages-webkit-2", "pages-webkit-3"])
  const value = (lanes, judged = lanes) => {
    const v = needs({ preview: "true", preview_groups: "Pages", scoped_lanes: lanes })
    v["preview-scoped-lane"].result = "success"
    v["preview-scoped"] = { result: "success", outputs: { lanes: judged } }
    return v
  }
  const passed = run(value(pages))
  assert.equal(passed.code, 0, JSON.stringify(passed.verdict.problems))
  const without = (missing) => JSON.stringify(JSON.parse(pages).filter((lane) => lane !== missing))
  for (const [name, lanes, judged, problem] of [
    ["plan and judge list the former single lanes", JSON.stringify(["pages-chromium", "pages-webkit"]), undefined,
      /plan.outputs.scoped_lanes: expected \["pages-chromium-1","pages-chromium-2","pages-chromium-3","pages-webkit-1","pages-webkit-2","pages-webkit-3"\]/],
    ["plan and judge list the former pages-webkit lane", JSON.stringify(["pages-chromium-1", "pages-chromium-2", "pages-chromium-3", "pages-webkit"]), undefined,
      /plan.outputs.scoped_lanes/],
    ...["pages-chromium-2", "pages-chromium-3", "pages-webkit-1", "pages-webkit-2", "pages-webkit-3"].flatMap((lane) => [
      [`plan and judge omit ${lane}`, without(lane), undefined, /plan.outputs.scoped_lanes/],
      [`judge did not inspect ${lane}`, pages, without(lane), /preview-scoped.outputs.lanes/]]),
  ]) {
    const result = run(value(lanes, judged))
    assert.equal(result.code, 1, name)
    assert.match(result.verdict.problems.join("\n"), problem, name)
  }
})

test("outside a scoped run, the scoped lanes and judge must be skipped and the plan lists no lane", () => {
  for (const flags of [{}, { full: "true", preview: "true", site: "true", registry: "true" }]) {
    const base = () => {
      const value = needs(flags)
      if (flags.full) {
        for (const name of ["site-browser", "registry-install", "preview-full", "preview-full-lane", "preview-full-run1"]) value[name].result = "success"
        value["preview-full-reuse"] = { result: "success", outputs: { reuse: "false" } }
      }
      return value
    }
    assert.equal(run(base()).code, 0, JSON.stringify(flags))
    for (const [change, problem] of [
      [(v) => { v["preview-scoped-lane"].result = "success" }, /preview-scoped-lane: expected skipped/],
      [(v) => { v["preview-scoped"].result = "success" }, /preview-scoped: expected skipped/],
      [(v) => { v.plan.outputs.scoped_lanes = planned }, /plan.outputs.scoped_lanes: expected \[\]/],
    ]) {
      const value = base()
      change(value)
      const result = run(value)
      assert.equal(result.code, 1, JSON.stringify(flags))
      assert.match(result.verdict.problems.join("\n"), problem)
    }
  }
})

// selectedJobsConcluded tells the plan of a later main push whether this run's range was checked
// (scripts/quality/plan-base.mjs): every job the plan selected ended in success or failure.
test("selectedJobs lists the jobs the plan selected; selectedJobsConcluded needs each of them to end in success or failure", () => {
  const cases = [
    ["a site-only run", () => { const v = needs({ site: "true" }); v["site-browser"].result = "success"; return v },
      ["plan", "static", "site-browser"], true, 0],
    ["a failed selected job still concluded", () => { const v = needs({ site: "true" }); v["site-browser"].result = "failure"; return v },
      ["plan", "static", "site-browser"], true, 1],
    ["static failed, so the selected site-browser was skipped", () => {
      const v = needs({ site: "true" }); v.static.result = "failure"; return v }, ["plan", "static", "site-browser"], false, 1],
    ["a selected job was cancelled", () => { const v = needs({ site: "true" }); v["site-browser"].result = "cancelled"; return v },
      ["plan", "static", "site-browser"], false, 1],
    ["a skills run", () => { const v = needs({ skills: "true", skills_fixtures: "true" })
      v["skills-package"].result = "success"; v["skills-fixtures"].result = "success"; return v },
    ["plan", "static", "skills-package", "skills-fixtures"], true, 0],
    ["a scoped run", scoped, ["plan", "static", "preview-scoped-lane", "preview-scoped"], true, 0],
    ["a full run with the browser lanes", () => fullRun("false"), ["plan", "static", "site-browser", "registry-install",
      "preview-full-reuse", "preview-full-lane", "preview-full-run1", "preview-full"], true, 0],
    ["a full run that reused an earlier result", () => fullRun("true"),
      ["plan", "static", "site-browser", "registry-install", "preview-full-reuse", "preview-full"], true, 0],
    ["a full run whose lanes were cancelled", () => { const v = fullRun("false")
      for (const name of ["preview-full-lane", "preview-full-run1", "preview-full"]) v[name].result = "cancelled"; return v },
    ["plan", "static", "site-browser", "registry-install", "preview-full-reuse", "preview-full-lane", "preview-full-run1", "preview-full"], false, 1],
    ["a raw failure with its protected review", () => { const v = fullRun("false")
      for (const name of ["preview-full-lane", "preview-full-run1"]) v[name].result = "failure"
      v["preview-full-run1"].outputs.review_eligible = "true"; v["preview-full-review"].result = "success"; return v },
    ["plan", "static", "site-browser", "registry-install", "preview-full-reuse", "preview-full-lane", "preview-full-run1",
      "preview-full-review", "preview-full"], true, 0],
    ["a date-only run", () => { const v = needs({ full: "true", preview: "true", site: "true", registry: "true", date_only: "true" })
      for (const name of ["site-browser", "registry-install", "preview-full"]) v[name].result = "success"; return v },
    ["plan", "static", "site-browser", "registry-install", "preview-full"], true, 0],
    ["the plan failed and has no outputs", () => { const v = needs(); v.plan = { result: "failure", outputs: {} }
      v.static.result = "skipped"; return v }, ["plan", "static"], false, 1],
    ["the plan's outputs are inconsistent", () => { const v = needs({ full: "true" }); return v },
      ["plan", "static", "preview-full-reuse", "preview-full-lane", "preview-full-run1", "preview-full"], false, 1],
    // plan and static succeeded, but an output is not true or false: the selection is not known.
    ["a plan output is not true or false", () => needs({ site: "maybe" }), ["plan", "static"], false, 1],
  ]
  for (const [name, make, jobs, concluded, code] of cases) {
    const result = run(make(), { GITHUB_EVENT_NAME: "push" })
    assert.equal(result.code, code, `${name}: ${JSON.stringify(result.verdict.problems)}`)
    assert.deepEqual(result.verdict.selectedJobs, jobs, name)
    assert.equal(result.verdict.selectedJobsConcluded, concluded, name)
  }
  const dir = mkdtempSync(join(tmpdir(), "flow-quality-summary-test-"))
  try {
    const invalid = spawnSync(process.execPath, ["scripts/verify/quality-summary.mjs", join(dir, "verdict.json")],
      { cwd: process.cwd(), encoding: "utf8", env: { ...process.env, NEEDS_JSON: "null" } })
    assert.equal(invalid.status, 1)
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "verdict.json"), "utf8")).selectedJobsConcluded, false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
