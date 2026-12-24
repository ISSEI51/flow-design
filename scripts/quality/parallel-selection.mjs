/** Deterministic, disjoint selection of the eleven Linux browser lanes. */
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

// workers is the lane's Playwright --workers. It is defined only here: lane-start records it, parallel-lane.sh runs the
// lane with it (`node scripts/quality/parallel-selection.mjs workers <lane>`), and the same-project listing and the
// judges (aggregate, judge, scoped-judge) check the report and the records against it. ssr runs 3 workers and every
// other lane 2 (the five WebKit lanes and the five Chromium lanes); the tests, expectations, timeouts, retries and
// traces are the same for both values. Basis (docs/quality/ci-verification.md):
// - WebKit: diagnostic run 48424381619 ran the whole pages-webkit selection with 3 and 2 workers on the same runner
//   (6 runners); with 2 workers each test took 0.70-0.72 times as long and the lane 3.4-6.7% longer, and no test failed
//   in 12 runs.
// - Chromium: diagnostic run 48627620836 (ee7c1f8 + 5 diagnostic files, 16 runners) ran the whole selection of each of
//   the four former Chromium lanes with 3 and 2 workers on the same runner. The median of the per-test ratio of
//   2 workers to 3 workers was 0.694-0.739 per lane (duration-weighted 0.711-0.748) and the lane took 1.043-1.163 times
//   as long; 35 of 17,512 test executions failed with 3 workers and 8 with 2 workers, 7 of the 8 being tests that also
//   failed with 3 workers in the same job. pages-chromium was not measured on EPYC 7763, and the failure rate with
//   2 workers was measured only with the ee7c1f8 tests.
// pages-chromium is split by spec file into pages-chromium-1 and pages-chromium-2 (PAGES_CHROMIUM_SHARDS) so that the
// longer 2-worker lane runs on two runners.
// pages-webkit is split by spec file into pages-webkit-1, pages-webkit-2 and pages-webkit-3 (PAGES_WEBKIT_SHARDS), because
// it alone decided the duration of a complete run (56-110 minutes; the measurements are in docs/quality/ci-verification.md).
// It keeps 2 workers: with 2 workers the median CPU use of the lane was already 88-93 %.
export const LANES = Object.freeze({
  ssr: { group: "ssr", projects: ["desktop", "mobile", "webkit", "webkit-mobile"], workers: 3 },
  "patterns-chromium-desktop": { group: "patterns", projects: ["desktop"], workers: 2 },
  "patterns-chromium-mobile": { group: "patterns", projects: ["mobile"], workers: 2 },
  "patterns-webkit": { group: "patterns", projects: ["webkit", "webkit-mobile"], workers: 2 },
  "pages-chromium-1": { group: "pages", projects: ["desktop", "mobile"], workers: 2 },
  "pages-chromium-2": { group: "pages", projects: ["desktop", "mobile"], workers: 2 },
  "pages-webkit-1": { group: "pages", projects: ["webkit", "webkit-mobile"], workers: 2 },
  "pages-webkit-2": { group: "pages", projects: ["webkit", "webkit-mobile"], workers: 2 },
  "pages-webkit-3": { group: "pages", projects: ["webkit", "webkit-mobile"], workers: 2 },
  "components-chromium": { group: "components", projects: ["desktop", "mobile"], workers: 2 },
  "components-webkit": { group: "components", projects: ["webkit", "webkit-mobile"], workers: 2 },
})
/**
 * The pages-chromium lane of each Pages spec file (desktop and mobile tests of a file go to the same lane). The table
 * is the measured split: each file's weight is the mean, over the four pages-chromium jobs of diagnostic run
 * 48627620836 (Xeon 6975P-C x2, EPYC 9V74 x2), of the summed 2-worker durations (`results[0].duration`) of its tests
 * whose status is not skipped; files were sorted by weight (descending, then name) and each was put in the lane with
 * the smaller sum (pages-chromium-1 on a tie). The weights add up to 2,151.7 s and 2,153.5 s. A spec file that is not
 * in the table (added after the measurement) goes to pagesChromiumLaneOf's SHA-256 fallback, so every Pages Chromium
 * test belongs to exactly one of the two lanes.
 */
export const PAGES_CHROMIUM_SHARDS = Object.freeze({
  // Added after the measurement (item 76): pages-chromium-2, because pages-label-row-wrap.spec.ts was added to the other lane.
  "pages-access-recheck-return.spec.ts": 2,
  // Added after the measurement (item 75): pages-chromium-1, because the spec file added before it went to pages-chromium-2.
  "pages-access-recheck.spec.ts": 1,
  "pages-administration-members.spec.ts": 1,
  "pages-administration-roles.spec.ts": 1,
  "pages-administration-screenshots.spec.ts": 1,
  "pages-analytics-comparison.spec.ts": 2,
  "pages-analytics-drill-down.spec.ts": 2,
  "pages-analytics-logic.spec.ts": 1,
  "pages-analytics-overview.spec.ts": 1,
  "pages-analytics-screenshots.spec.ts": 1,
  "pages-app-flows.spec.ts": 2,
  "pages-app-review-gaps.spec.ts": 2,
  "pages-app-screenshots.spec.ts": 2,
  "pages-app-shell.spec.ts": 1,
  "pages-authentication-administration-i18n.spec.ts": 2,
  "pages-authentication-initial-setup.spec.ts": 1,
  "pages-authentication-layout.spec.ts": 1,
  "pages-authentication-recheck.spec.ts": 1,
  "pages-authentication-recovery.spec.ts": 1,
  "pages-authentication-sign-in.spec.ts": 2,
  "pages-authentication-sign-up.spec.ts": 2,
  "pages-dashboard-operational.spec.ts": 2,
  "pages-dashboard-strategic.spec.ts": 1,
  "pages-data-management-flow.spec.ts": 2,
  "pages-data-management-forms.spec.ts": 2,
  "pages-data-management-list.spec.ts": 2,
  "pages-data-management-screenshots.spec.ts": 2,
  "pages-foundation-fixture.spec.ts": 1,
  "pages-foundation-harness.spec.ts": 2,
  "pages-foundation-preview.spec.ts": 1,
  "pages-foundation-registry.spec.ts": 1,
  "pages-foundation-routes.spec.ts": 1,
  "pages-foundation-service.spec.ts": 2,
  "pages-foundation-shell.spec.ts": 2,
  // Added after the measurement (item 50, PR for the label-row wrap): pages-chromium-1, the lane with the smaller sum.
  "pages-label-row-wrap.spec.ts": 1,
  "pages-loading-layout.spec.ts": 1,
  "pages-review-probes.spec.ts": 1,
  "pages-settings-navigation.spec.ts": 1,
  "pages-settings-notifications.spec.ts": 1,
  "pages-settings-organization.spec.ts": 1,
  "pages-settings-profile.spec.ts": 2,
  "pages-settings-screenshots.spec.ts": 2,
  // Added after the measurement (item 70): pages-chromium-2, because the spec file added before it went to pages-chromium-1.
  "pages-temporary-reason.spec.ts": 2,
  "pages-workflows-import.spec.ts": 1,
  "pages-workflows-registration.spec.ts": 1,
  "pages-workflows-screenshots.spec.ts": 2,
})
/**
 * The pages-webkit lane of each Pages spec file (webkit and webkit-mobile tests of a file go to the same lane). The table
 * is the measured split: each file's weight is the sum over its tests of the mean 2-worker duration
 * (`results[0].duration`, status not skipped) in the pages-webkit lanes of runs 51503027039, 51535371515, 51556289521,
 * 51562416516 and 51569448648. Each run's durations were first divided by the median per-test ratio of that run to run
 * 51535371515 (0.962-1.430), so that the CPU model of a runner does not change the weights. Twelve tests of
 * pages-access-recheck.spec.ts that no run had measured count with the mean of the file. Files were sorted by weight
 * (descending, then name) and each was put in the lane with the smallest sum (the lower number on a tie). Then the order
 * in which Playwright runs the files (project, then file name; one file and project on one worker) was replayed for two
 * workers, and the exchange of two files or the move of one that shortened the longest lane most was made, until none
 * shortened it by 0.05 minutes. Equal sums alone are not enough: a long file that starts last leaves one worker without a
 * test. The replayed test times are 27.1, 26.5 and 27.1 minutes at the speed of a Xeon 6975P-C. A spec file that is not in
 * the table goes to pagesWebkitLaneOf's SHA-256 fallback, so every Pages WebKit test belongs to exactly one lane.
 */
export const PAGES_WEBKIT_SHARDS = Object.freeze({
  "pages-access-recheck-return.spec.ts": 3,
  "pages-access-recheck.spec.ts": 3,
  "pages-administration-members.spec.ts": 1,
  "pages-administration-roles.spec.ts": 1,
  "pages-administration-screenshots.spec.ts": 2,
  "pages-analytics-comparison.spec.ts": 3,
  "pages-analytics-drill-down.spec.ts": 3,
  "pages-analytics-overview.spec.ts": 3,
  "pages-analytics-screenshots.spec.ts": 2,
  "pages-app-flows.spec.ts": 1,
  "pages-app-review-gaps.spec.ts": 3,
  "pages-app-screenshots.spec.ts": 2,
  "pages-app-shell.spec.ts": 2,
  "pages-authentication-initial-setup.spec.ts": 2,
  "pages-authentication-layout.spec.ts": 2,
  "pages-authentication-recheck.spec.ts": 3,
  "pages-authentication-recovery.spec.ts": 2,
  "pages-authentication-sign-in.spec.ts": 1,
  "pages-authentication-sign-up.spec.ts": 1,
  "pages-dashboard-operational.spec.ts": 1,
  "pages-dashboard-strategic.spec.ts": 1,
  "pages-data-management-flow.spec.ts": 3,
  "pages-data-management-forms.spec.ts": 3,
  "pages-data-management-list.spec.ts": 3,
  "pages-data-management-screenshots.spec.ts": 3,
  "pages-foundation-harness.spec.ts": 3,
  "pages-foundation-preview.spec.ts": 1,
  "pages-foundation-shell.spec.ts": 2,
  "pages-label-row-wrap.spec.ts": 2,
  "pages-loading-layout.spec.ts": 2,
  "pages-settings-navigation.spec.ts": 3,
  "pages-settings-notifications.spec.ts": 1,
  "pages-settings-organization.spec.ts": 2,
  "pages-settings-profile.spec.ts": 2,
  "pages-settings-screenshots.spec.ts": 1,
  "pages-temporary-reason.spec.ts": 1,
  "pages-workflows-import.spec.ts": 2,
  "pages-workflows-registration.spec.ts": 1,
  "pages-workflows-screenshots.spec.ts": 1,
})
/** The shard of a spec file: the table, else the first byte of SHA-256 of the file name modulo the number of shards, plus 1. */
function shardOf(file, table, shards) {
  if (typeof file !== "string" || !file) throw new Error(`invalid Pages spec file ${JSON.stringify(file)}`)
  return Object.hasOwn(table, file) ? table[file]
    : parseInt(createHash("sha256").update(file).digest("hex").slice(0, 2), 16) % shards + 1
}
/** pages-chromium-1 or pages-chromium-2 for a Pages spec file. */
export const pagesChromiumLaneOf = (file) => `pages-chromium-${shardOf(file, PAGES_CHROMIUM_SHARDS, 2)}`
/** pages-webkit-1, pages-webkit-2 or pages-webkit-3 for a Pages spec file. */
export const pagesWebkitLaneOf = (file) => `pages-webkit-${shardOf(file, PAGES_WEBKIT_SHARDS, 3)}`
const chromiumProject = (project) => project === "desktop" || project === "mobile"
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

/**
 * Why a lane partition is not complete, or null. The group listings must select every test of the full listing
 * (assignedSize), the lanes together must hold as many tests as the full listing (a test put in no lane or in two lanes
 * changes the sum), and every lane must have a test.
 */
export function lanePartitionProblem({ universeSize, assignedSize, byLane }) {
  if (assignedSize !== universeSize) return `lane partition is incomplete: the groups select ${assignedSize} of the ${universeSize} full listing tests`
  const held = Object.values(byLane).reduce((sum, tests) => sum + tests.length, 0)
  if (held !== universeSize) return `lane partition is incomplete: the lanes hold ${held} tests, the full listing ${universeSize}`
  const empty = Object.keys(byLane).filter((lane) => !byLane[lane].length)
  if (empty.length) return `lane partition is incomplete: no test in ${empty.join(", ")}`
  return null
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
    const lane = group === "ssr" ? "ssr"
      : !chromiumProject(test.project) ? (group === "pages" ? pagesWebkitLaneOf(test.file) : `${group}-webkit`)
      : group === "patterns" ? `patterns-chromium-${test.project}` : group === "pages" ? pagesChromiumLaneOf(test.file) : `${group}-chromium`
    byLane[lane].push(test)
  }
  const problem = lanePartitionProblem({ universeSize: universe.size, assignedSize: assigned.size, byLane })
  if (problem) throw new Error(problem)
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
