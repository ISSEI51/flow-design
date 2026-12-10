/** Deterministic, disjoint selection of the eight Linux browser lanes. */
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

// workers is the lane's Playwright --workers. It is defined only here: lane-start records it, parallel-lane.sh runs the
// lane with it (`node scripts/quality/parallel-selection.mjs workers <lane>`), and the same-project listing and the
// judges (aggregate, judge, scoped-judge) check the report and the records against it. The three WebKit lanes run 2
// workers and the other lanes 3; the tests, expectations, timeouts and retries are the same for both values. Basis
// (docs/quality/ci-verification.md): diagnostic run 48424381619 ran the whole pages-webkit selection with 3 and 2
// workers on the same runner (6 runners); with 2 workers each test took 0.70-0.72 times as long and the lane 3.4-6.7%
// longer, and no test failed in 12 runs. 2 workers on the slowest observed runners (EPYC 7763) is not measured.
export const LANES = Object.freeze({
  ssr: { group: "ssr", projects: ["desktop", "mobile", "webkit", "webkit-mobile"], workers: 3 },
  "patterns-chromium-desktop": { group: "patterns", projects: ["desktop"], workers: 3 },
  "patterns-chromium-mobile": { group: "patterns", projects: ["mobile"], workers: 3 },
  "patterns-webkit": { group: "patterns", projects: ["webkit", "webkit-mobile"], workers: 2 },
  "pages-chromium": { group: "pages", projects: ["desktop", "mobile"], workers: 3 },
  "pages-webkit": { group: "pages", projects: ["webkit", "webkit-mobile"], workers: 2 },
  "components-chromium": { group: "components", projects: ["desktop", "mobile"], workers: 3 },
  "components-webkit": { group: "components", projects: ["webkit", "webkit-mobile"], workers: 2 },
})
export const GROUPS = ["ssr", "patterns", "pages", "components"]
/** plan.mjs preview_groups labels and the lane group each one selects. */
export const PLAN_GROUPS = Object.freeze({ Components: "components", Patterns: "patterns", Pages: "pages", SSR: "ssr" })
/** The full-matrix lanes of the planned groups, in LANES order. A group is never split into partial lanes. */
export function lanesForPlanGroups(labels) {
  if (!Array.isArray(labels) || !labels.length || new Set(labels).size !== labels.length ||
      labels.some((label) => !Object.hasOwn(PLAN_GROUPS, label))) throw new Error(`invalid or empty preview groups: ${JSON.stringify(labels)}`)
  const groups = new Set(labels.map((label) => PLAN_GROUPS[label]))
  return Object.keys(LANES).filter((lane) => groups.has(LANES[lane].group))
}
export const ALL_PROJECTS = ["desktop", "mobile", "webkit", "webkit-mobile"]
export const hash = (value) => createHash("sha256").update(value).digest("hex")
const valid = (v) => v !== null && typeof v === "object" && !Array.isArray(v)
/** The ledger's complete identity; a merged JSON spec.id belongs to one representative project. */
export const testIdentity = (test) => JSON.stringify([test.project, test.file, ...test.titles])
const uniqueTests = (tests, label) => {
  const map = new Map()
  for (const test of tests) {
    const key = testIdentity(test)
    if (map.has(key)) throw new Error(`${label} has duplicate project/file/title identity ${key}`)
    map.set(key, test)
  }
  return map
}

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
  uniqueTests(tests, "Playwright report")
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
    sets[group] = uniqueTests(tests, `${group} listing`)
  }
  const universe = uniqueTests(testsOf(listings.full), "full listing")
  if (!universe.size || listings.full?.stats?.unexpected !== 0) throw new Error("full listing is incomplete")
  const assigned = new Set()
  const byLane = Object.fromEntries(Object.keys(LANES).map((lane) => [lane, []]))
  for (const group of GROUPS) for (const [key, test] of sets[group]) {
    if (assigned.has(key)) throw new Error(`overlapping group test ${key}`)
    const full = universe.get(key)
    if (!full) throw new Error(`${group} selects a test outside the full listing`)
    if (test.expectedStatus !== full.expectedStatus || test.timeout !== full.timeout ||
        JSON.stringify(test.annotations) !== JSON.stringify(full.annotations)) throw new Error(`${group} changes test configuration ${key}`)
    assigned.add(key)
    const lane = group === "ssr" ? "ssr" : group === "patterns" && ["desktop", "mobile"].includes(test.project)
      ? `patterns-chromium-${test.project}` : `${group}-${["desktop", "mobile"].includes(test.project) ? "chromium" : "webkit"}`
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

// The full and group listings are not lane runs: their --workers=3 does not change the listed tests, and no lane's
// workers is derived from them.
export function listCommand(group) {
  if (group !== "full" && !GROUPS.includes(group)) throw new Error(`unknown group ${group}`)
  const options = [...ALL_PROJECTS.map((project) => `--project=${project}`), "--workers=3", "--list", "--reporter=json"]
  return group === "full" ? ["node_modules/@playwright/test/cli.js", "test", "-c", "preview/playwright.config.ts", ...options]
    : ["run", "--silent", `test:${group}`, "--", ...options]
}

/** The full and four group listings of the current checkout; selectionFromListings partitions them into lanes. */
export function listCurrentListings(repo) {
  const listings = {}
  for (const group of ["full", ...GROUPS]) {
    const command = listCommand(group)
    const result = spawnSync(group === "full" ? process.execPath : "npm", command, { cwd: repo, encoding: "utf8", maxBuffer: 32_000_000,
      env: { ...process.env, PREVIEW_TEST_PORT: "5489" } })
    if (result.status !== 0 || result.error) throw new Error(`${group} --list failed: ${result.stderr?.slice(0, 500) ?? result.error}`)
    try { listings[group] = JSON.parse(result.stdout) } catch { throw new Error(`${group} --list is not JSON`) }
  }
  return listings
}

export function listCurrentCheckout(repo) {
  return selectionFromListings(listCurrentListings(repo))
}

/** The union of the planned groups' own listings (their npm test scripts), keyed by project/file/title identity. */
export function plannedGroupTests(listings, labels) {
  lanesForPlanGroups(labels)
  const tests = new Map()
  for (const label of labels) for (const test of testsOf(listings[PLAN_GROUPS[label]])) {
    const key = testIdentity(test)
    if (tests.has(key)) throw new Error(`planned groups overlap at ${key}`)
    tests.set(key, test)
  }
  if (!tests.size) throw new Error("planned groups list no tests")
  return tests
}

/**
 * Re-enumerate exactly the selected lane and projects, with the lane's workers, without running tests.
 * `spawn` is spawnSync; only the unit test replaces it, to check this function's own arguments and configuration check
 * with the LANES values (the judges' tests replace the whole listing through deps.listLaneCheckout).
 */
export function listLaneCheckout(repo, lane, selection, playwrightVersion, spawn = spawnSync) {
  if (!LANES[lane] || typeof selection?.list !== "string") throw new Error("lane listing needs a valid selection")
  const directory = mkdtempSync(join(tmpdir(), "flow-lane-list-"))
  try {
    const file = join(directory, "selection.txt")
    writeFileSync(file, selection.list, { flag: "wx" })
    const args = ["node_modules/playwright/cli.js", "test", "-c", "preview/playwright.config.ts", `--test-list=${file}`,
      ...LANES[lane].projects.map((project) => `--project=${project}`), `--workers=${LANES[lane].workers}`, "--list", "--reporter=json"]
    const env = { ...process.env, CI: "true", PREVIEW_TEST_PORT: "5489", FORCE_COLOR: "0" }
    delete env.PREVIEW_TEST_FRAME_DELAY_MS
    delete env.PREVIEW_TEST_TASK_DELAY_MS
    const result = spawn(process.execPath, args, { cwd: repo, env, encoding: "utf8", maxBuffer: 32_000_000 })
    if (result.status !== 0 || result.error) throw new Error(`${lane} same-project --list failed: ${result.stderr?.slice(0, 500) ?? result.error}`)
    let report
    try { report = JSON.parse(result.stdout) } catch { throw new Error(`${lane} same-project --list is not JSON`) }
    if (report.stats?.unexpected !== 0 || report.config?.version !== playwrightVersion || report.config?.workers !== LANES[lane].workers ||
        report.config?.projects?.map((project) => project.name).join() !== ALL_PROJECTS.join() ||
        report.config?.filteredProjects?.map((project) => project.name).join() !== LANES[lane].projects.join() ||
        JSON.stringify(report.config?.argv?.slice(2)) !== JSON.stringify(args.slice(1)))
      throw new Error(`${lane} same-project listing configuration differs`)
    return testsOf(report)
  } finally { rmSync(directory, { recursive: true, force: true }) }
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

/** `workers <lane>` prints LANES[lane].workers for parallel-lane.sh; any other argument exits 2 without output. */
export function workersCommand(argv) {
  const [command, lane, ...rest] = argv
  if (command !== "workers" || rest.length || !Object.hasOwn(LANES, lane)) {
    console.error("usage: parallel-selection.mjs workers <lane>")
    return 2
  }
  console.log(LANES[lane].workers)
  return 0
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)))
  process.exit(workersCommand(process.argv.slice(2)))
