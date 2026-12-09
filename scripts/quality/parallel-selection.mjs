/** Deterministic, disjoint selection of the seven Linux browser lanes. */
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"

export const LANES = Object.freeze({
  ssr: { group: "ssr", projects: ["desktop", "mobile", "webkit", "webkit-mobile"] },
  "patterns-chromium": { group: "patterns", projects: ["desktop", "mobile"] },
  "patterns-webkit": { group: "patterns", projects: ["webkit", "webkit-mobile"] },
  "pages-chromium": { group: "pages", projects: ["desktop", "mobile"] },
  "pages-webkit": { group: "pages", projects: ["webkit", "webkit-mobile"] },
  "components-chromium": { group: "components", projects: ["desktop", "mobile"] },
  "components-webkit": { group: "components", projects: ["webkit", "webkit-mobile"] },
})
export const GROUPS = ["ssr", "patterns", "pages", "components"]
export const ALL_PROJECTS = ["desktop", "mobile", "webkit", "webkit-mobile"]
export const hash = (value) => createHash("sha256").update(value).digest("hex")
const valid = (v) => v !== null && typeof v === "object" && !Array.isArray(v)

/** A report's suite path is needed because a title alone need not be unique. */
export function testsOf(report) {
  if (!valid(report) || !Array.isArray(report.suites) || !Array.isArray(report.errors) || report.errors.length) throw new Error("Playwright JSON suites or errors are invalid")
  const tests = []
  const walk = (suite, parents = [], root = false) => {
    if (!valid(suite) || (suite.specs !== undefined && !Array.isArray(suite.specs)) ||
        (suite.suites !== undefined && !Array.isArray(suite.suites))) throw new Error("Playwright suite is invalid")
    const path = root ? [] : [...parents, suite.title] // the root suite is the file name
    for (const spec of suite.specs ?? []) {
      if (!valid(spec) || !Array.isArray(spec.tests) || typeof spec.id !== "string" ||
          typeof spec.file !== "string" || !spec.file || typeof spec.title !== "string" || !spec.title) throw new Error("Playwright spec is invalid")
      for (const test of spec.tests) {
        if (!valid(test) || !ALL_PROJECTS.includes(test.projectName) || test.projectId !== test.projectName ||
            !Array.isArray(test.annotations) || !Array.isArray(test.results) || !Number.isInteger(test.timeout) || test.timeout < 1) throw new Error("Playwright test is invalid")
        const titlePath = [...path, spec.title]
        if (titlePath.some((title) => typeof title !== "string" || !title || title.includes("›") || title.includes("\n"))) throw new Error("test title cannot be represented in a test list")
        const id = `${test.projectName}\0${spec.file}\0${spec.id}\0${titlePath.join("\0")}`
        tests.push({ id, playwrightId: spec.id, project: test.projectName, file: spec.file, titles: titlePath,
          expectedStatus: test.expectedStatus, timeout: test.timeout, annotations: test.annotations,
          status: test.status, results: test.results })
      }
    }
    for (const child of suite.suites ?? []) walk(child, path)
  }
  for (const suite of report.suites) walk(suite, [], true)
  if (new Set(tests.map((test) => test.id)).size !== tests.length) throw new Error("duplicate Playwright test identity")
  return tests
}

export function testListLine(test) {
  return `[${test.project}] › ${test.file} › ${test.titles.join(" › ")}`
}

export function selectionFromListings(listings) {
  const sets = {}
  for (const group of GROUPS) {
    const report = listings[group]
    const tests = testsOf(report)
    if (!tests.length || report.stats?.unexpected !== 0 || !Array.isArray(report.config?.projects) ||
        report.config.projects.map((p) => p.name).join() !== ALL_PROJECTS.join()) throw new Error(`${group} listing is incomplete`)
    sets[group] = new Map(tests.map((test) => [test.id, test]))
  }
  const universe = new Map(testsOf(listings.full).map((test) => [test.id, test]))
  if (!universe.size || listings.full?.stats?.unexpected !== 0) throw new Error("full listing is incomplete")
  const assigned = new Set()
  const byLane = Object.fromEntries(Object.keys(LANES).map((lane) => [lane, []]))
  for (const group of GROUPS) for (const test of sets[group].values()) {
    if (assigned.has(test.id)) throw new Error(`overlapping group test ${test.id}`)
    if (!universe.has(test.id)) throw new Error(`${group} selects a test outside the full listing`)
    assigned.add(test.id)
    const lane = group === "ssr" ? "ssr" : `${group}-${["desktop", "mobile"].includes(test.project) ? "chromium" : "webkit"}`
    byLane[lane].push(test)
  }
  if (assigned.size !== universe.size || Object.values(byLane).some((tests) => !tests.length)) throw new Error("lane partition is incomplete")
  for (const [lane, tests] of Object.entries(byLane)) {
    const projects = LANES[lane].projects
    if (tests.some((test) => !projects.includes(test.project))) throw new Error(`${lane} contains a wrong project`)
    tests.sort((a, b) => a.id.localeCompare(b.id, "en"))
  }
  return byLane
}

export function listCommand(group) {
  if (group !== "full" && !GROUPS.includes(group)) throw new Error(`unknown group ${group}`)
  const options = [...ALL_PROJECTS.map((project) => `--project=${project}`), "--workers=3", "--list", "--reporter=json"]
  return group === "full" ? ["node_modules/@playwright/test/cli.js", "test", "-c", "preview/playwright.config.ts", ...options]
    : ["run", "--silent", `test:${group}`, "--", ...options]
}

export function listCurrentCheckout(repo) {
  const listings = {}
  for (const group of ["full", ...GROUPS]) {
    const command = listCommand(group)
    const result = spawnSync(group === "full" ? process.execPath : "npm", command, { cwd: repo, encoding: "utf8", maxBuffer: 32_000_000,
      env: { ...process.env, PREVIEW_TEST_PORT: "5489" } })
    if (result.status !== 0 || result.error) throw new Error(`${group} --list failed: ${result.stderr?.slice(0, 500) ?? result.error}`)
    try { listings[group] = JSON.parse(result.stdout) } catch { throw new Error(`${group} --list is not JSON`) }
  }
  return selectionFromListings(listings)
}

export function selectionEvidence(byLane, lane) {
  if (!LANES[lane]) throw new Error(`unknown lane ${lane}`)
  const selected = byLane[lane].map(({ id, playwrightId, project, file, titles, expectedStatus, timeout, annotations }) =>
    ({ id, playwrightId, project, file, titles, expectedStatus, timeout, annotations }))
  const list = selected.map(testListLine).join("\n") + "\n"
  if (new Set(list.trimEnd().split("\n")).size !== selected.length) throw new Error("duplicate test-list line")
  return { selected, list }
}

export function selectedFromFiles(dir) {
  const selected = JSON.parse(readFileSync(join(dir, "selection.json"), "utf8"))
  const list = readFileSync(join(dir, "selection.txt"), "utf8")
  return { selected, list }
}
