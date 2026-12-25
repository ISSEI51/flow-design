#!/usr/bin/env node
// A stable all-scope check. Keep raw full verification and release approval
// separate: preview-full remains the authority for its protected review path.
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { lanesForPlanGroups } from "../quality/parallel-selection.mjs"

const out = process.argv[2]
if (!out || process.argv.length !== 3) {
  console.error("usage: node scripts/verify/quality-summary.mjs <verdict-json>")
  process.exit(2)
}

const problems = []
let needs = {}
let needsValid = true
try {
  needs = JSON.parse(process.env.NEEDS_JSON ?? "")
  if (!needs || Array.isArray(needs) || typeof needs !== "object") throw Error("object required")
} catch (error) {
  needsValid = false
  needs = {}
  problems.push("NEEDS_JSON is missing or invalid: " + error.message)
}
// The jobs that the plan's outputs require to run in this run (selectedJobs in the verdict), and whether the plan's
// outputs were valid. selectedJobsConcluded tells the plan of a later main push (scripts/quality/plan-base.mjs) whether
// this run's range was checked: it is true only when the outputs were valid and every selected job ended in success or
// failure. A selected job that was skipped (a job it needs failed) or cancelled leaves it false.
const selected = new Set()
let planOutputsValid = true
function planProblem(message) {
  problems.push(message)
  planOutputsValid = false
}

const expectedJobs = [
  "plan", "static", "site-browser", "registry-install", "preview-scoped-lane", "preview-scoped",
  "preview-full-reuse", "preview-full-lane", "preview-full-run1", "preview-full-review", "preview-full",
  "skills-package", "skills-fixtures",
]
for (const name of expectedJobs) {
  if (!needs[name] || typeof needs[name] !== "object") problems.push(`missing job: ${name}`)
}
for (const name of Object.keys(needs)) {
  if (!expectedJobs.includes(name)) problems.push(`unexpected job: ${name}`)
}

function result(name) {
  return needs[name]?.result
}
function requireResult(name, expected) {
  if (expected === "success") selected.add(name)
  const actual = result(name)
  if (actual !== expected) problems.push(`${name}: expected ${expected}, got ${actual ?? "missing"}`)
}
function flag(name) {
  const value = needs.plan?.outputs?.[name]
  if (value !== "true" && value !== "false") {
    planProblem(`plan.outputs.${name}: expected true or false, got ${value ?? "missing"}`)
  }
  return value === "true"
}

requireResult("plan", "success")
requireResult("static", "success")
const full = flag("full")
const preview = flag("preview")
const site = flag("site")
const registry = flag("registry")
const skills = flag("skills")
const skillsFixtures = flag("skills_fixtures")
// The skills jobs that the plan left out of an unresolved range because the commit tracks no file of their area
// (scripts/quality/plan.mjs unresolvedSkillsScope), each with the reason. The verdict records them as unselectedJobs, so
// it says why a skills job of a run that selects every check was skipped. An entry is valid only for a skills job whose
// output is false, and only in full scope (an unresolved range).
const skillsOutputs = { "skills-package": "skills", "skills-fixtures": "skills_fixtures" }
let unselectedJobs = []
try {
  const value = needs.plan?.outputs?.unselected_jobs
  const list = typeof value === "string" ? JSON.parse(value) : null
  if (!Array.isArray(list)) throw Error(`expected a JSON list, got ${value ?? "missing"}`)
  const seen = new Set()
  for (const item of list) {
    const valid = item && typeof item === "object" && !Array.isArray(item) && Object.keys(item).sort().join(",") === "job,reason" &&
      typeof item.job === "string" && Object.hasOwn(skillsOutputs, item.job) && !seen.has(item.job) &&
      typeof item.reason === "string" && item.reason !== ""
    if (!valid) throw Error(`invalid entry ${JSON.stringify(item)}`)
    seen.add(item.job)
    const output = skillsOutputs[item.job]
    if (needs.plan.outputs[output] !== "false") throw Error(`${item.job} is left out, but ${output} is ${needs.plan.outputs[output] ?? "missing"}`)
  }
  if (list.length && !full) throw Error("jobs are left out only on an unresolved range, which has full scope")
  unselectedJobs = list
} catch (error) {
  planProblem(`plan.outputs.unselected_jobs: ${error.message}`)
}
const dateOnlyValue = needs.plan?.outputs?.date_only
if (dateOnlyValue !== undefined && dateOnlyValue !== "" &&
    dateOnlyValue !== "false" && dateOnlyValue !== "true") {
  planProblem(`plan.outputs.date_only: expected true, false, or empty, got ${dateOnlyValue}`)
}
const dateOnly = dateOnlyValue === "true"
if (full && (!preview || !site || !registry)) {
  planProblem("full scope requires preview, site, and registry")
}
if (dateOnly && !full) planProblem("date_only requires full scope")
if (dateOnly && process.env.GITHUB_EVENT_NAME !== "push") planProblem("date_only requires a push")
if (dateOnly && process.env.GITHUB_RUN_ATTEMPT !== "1") planProblem("date_only requires attempt 1")

requireResult("site-browser", site ? "success" : "skipped")
requireResult("registry-install", registry ? "success" : "skipped")
// A scoped run executes exactly the full-matrix lanes of the planned groups. The
// plan's lane list, the lanes the preview-scoped judge inspected, and the lanes of
// preview_groups must be the same list; the judge checks each lane's evidence and IDs.
const scopedLanesValue = needs.plan?.outputs?.scoped_lanes
if (preview && !full) {
  let expected = null
  try {
    const groups = needs.plan?.outputs?.preview_groups
    expected = JSON.stringify(lanesForPlanGroups(typeof groups === "string" && groups ? groups.split(",") : []))
  } catch (error) {
    planProblem(`plan.outputs.preview_groups: ${error.message}`)
  }
  if (expected !== null && scopedLanesValue !== expected) {
    planProblem(`plan.outputs.scoped_lanes: expected ${expected}, got ${scopedLanesValue ?? "missing"}`)
  }
  const judged = needs["preview-scoped"]?.outputs?.lanes
  if (expected !== null && judged !== expected) {
    problems.push(`preview-scoped.outputs.lanes: expected ${expected}, got ${judged ?? "missing"}`)
  }
  requireResult("preview-scoped-lane", "success")
  requireResult("preview-scoped", "success")
} else {
  if (scopedLanesValue !== "[]") planProblem(`plan.outputs.scoped_lanes: expected [], got ${scopedLanesValue ?? "missing"}`)
  requireResult("preview-scoped-lane", "skipped")
  requireResult("preview-scoped", "skipped")
}
requireResult("skills-package", skills ? "success" : "skipped")
requireResult("skills-fixtures", skillsFixtures ? "success" : "skipped")

// preview-full-reuse runs for every full scope except date_only. It succeeds whether or not it reuses; its output
// reuse is "true" only with an uploaded proof, and then the browser lanes, the raw aggregate and the review are skipped
// and preview-full judges the reuse (scripts/quality/full-reuse.mjs). Only a successful job with reuse "true" skips
// the lanes: if the job itself fails or is cancelled (checkout, setup-node, a lost runner), nothing is reused and the
// browser lanes are required below, as in a run without the reuse job.
const reuseJob = result("preview-full-reuse")
const reuseValue = needs["preview-full-reuse"]?.outputs?.reuse
let reuse = false
let reusedFrom = null
if (full && !dateOnly) {
  selected.add("preview-full-reuse")
  if (reuseJob === "success") {
    if (reuseValue !== "true" && reuseValue !== "false") {
      problems.push(`preview-full-reuse.outputs.reuse: expected true or false, got ${reuseValue ?? "missing"}`)
    }
    reuse = reuseValue === "true"
    if (reuse) {
      // The source run and the attempt of its verdict, as decided by the reuse job. full-reuse.mjs decide copies them from the
      // same proof that preview-full authenticates; neither preview-full nor this summary compares them with the proof again.
      const outputs = needs["preview-full-reuse"].outputs
      for (const name of ["source_run", "source_attempt"]) {
        if (!/^[1-9][0-9]*$/.test(outputs?.[name] ?? "")) {
          problems.push(`preview-full-reuse.outputs.${name}: expected a positive integer, got ${outputs?.[name] || "missing"}`)
        }
      }
      reusedFrom = { runId: outputs?.source_run ?? null, attempt: outputs?.source_attempt ?? null }
    }
  } else if (reuseJob !== "failure" && reuseJob !== "cancelled") {
    problems.push(`preview-full-reuse: expected success, failure, or cancelled, got ${reuseJob ?? "missing"}`)
  }
} else {
  requireResult("preview-full-reuse", "skipped")
}
if (full) {
  requireResult("preview-full", "success")
  if (dateOnly || reuse) {
    requireResult("preview-full-lane", "skipped")
    requireResult("preview-full-run1", "skipped")
    requireResult("preview-full-review", "skipped")
  } else {
    const lane = result("preview-full-lane")
    const raw = result("preview-full-run1")
    selected.add("preview-full-lane")
    selected.add("preview-full-run1")
    if (lane !== "success" && lane !== "failure") {
      problems.push(`preview-full-lane: expected success or failure, got ${lane ?? "missing"}`)
    }
    if (raw !== "success" && raw !== "failure") {
      problems.push(`preview-full-run1: expected success or failure, got ${raw ?? "missing"}`)
    }
    if (raw === "success") {
      requireResult("preview-full-lane", "success")
      requireResult("preview-full-review", "skipped")
    } else if (raw === "failure") {
      const eligible = needs["preview-full-run1"]?.outputs?.review_eligible === "true"
      requireResult("preview-full-review", eligible ? "success" : "skipped")
      if (!eligible) problems.push("raw failure was not eligible for protected review")
    }
  }
} else {
  for (const name of ["preview-full-lane", "preview-full-run1", "preview-full-review", "preview-full"]) {
    requireResult(name, "skipped")
  }
}

const selectedJobs = expectedJobs.filter((name) => selected.has(name))
const selectedJobsConcluded = needsValid && planOutputsValid &&
  selectedJobs.every((name) => result(name) === "success" || result(name) === "failure")

const verdict = {
  schema: 1,
  runId: process.env.GITHUB_RUN_ID ?? null,
  runAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
  sha: process.env.GITHUB_SHA ?? null,
  verdict: problems.length ? "fail" : "pass",
  fullResultReused: reuse,
  fullResultSource: reusedFrom,
  problems,
  results: Object.fromEntries(expectedJobs.map((name) => [name, result(name) ?? null])),
  selectedJobs,
  selectedJobsConcluded,
  unselectedJobs,
}
mkdirSync(dirname(resolve(out)), { recursive: true })
writeFileSync(out, JSON.stringify(verdict, null, 2) + "\n")
console.log(JSON.stringify(verdict))
if (problems.length) process.exit(1)
