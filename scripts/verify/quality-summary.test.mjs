import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

const names = ["plan", "static", "site-browser", "registry-install", "preview-scoped",
  "preview-full-lane", "preview-full-run1", "preview-full-review", "preview-full",
  "skills-package", "skills-fixtures"]
function needs(flags = {}) {
  const value = Object.fromEntries(names.map((name) => [name, { result: "skipped", outputs: {} }]))
  value.plan = { result: "success", outputs: {
    full: "false", preview: "false", site: "false", registry: "false",
    skills: "false", skills_fixtures: "false", date_only: "", ...flags,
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
