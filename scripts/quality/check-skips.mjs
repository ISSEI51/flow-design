/**
 * Check every skip in preview/tests without a browser, with the parser that the CI evaluation uses.
 *
 * The evaluation of a complete run (parallel-full-ci.mjs) accepts a skipped test only if parallel-skip-source.mjs can
 * prove its condition from the source. A condition in another form fails the run after all its tests, although every
 * test behaves as intended (run 52042172429). This check asks the same parser for the value of each condition, for each
 * test and project of `playwright test --list`, and fails if the parser cannot read one.
 *
 * A skip or fixme of any other object is refused, because the evaluation accepts only test.skip(condition, "reason"):
 * another name of test or of its info, a destructured skip, a test object of its own, a reference that is not called.
 *
 * Not checked:
 * - whether a test adds annotations before its skip, and a condition that has another value while the test runs;
 * - a skip in a file outside preview/tests, and one whose name is computed while the test runs (test[name]());
 * - a function of a test file that receives the skip function through a parameter named { skip }.
 *
 * usage: node scripts/quality/check-skips.mjs
 */
import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { listCommand } from "./parallel-selection.mjs"
import { runtimeSkipCondition, sourceIndex } from "./parallel-skip-source.mjs"

/**
 * Conditions that depend on values of the run, so the parser cannot read them. They are false in the CI, where the test
 * runs. If one is true there, the evaluation refuses the skip. An entry that matches no skip fails this check.
 */
export const RUN_CONDITIONS = Object.freeze([
  { file: "app-structure-checks.spec.ts", condition: "!coarse", why: "the mobile projects have a coarse pointer" },
  { file: "app-structure.spec.ts", condition: "!coarse", why: "the mobile projects have a coarse pointer" },
  { file: "pointer-guard.spec.ts", condition: "FRAME_DELAY_MS > 0 || TASK_DELAY_MS > 0", why: "the CI does not set the variables of the load simulation" },
])

const named = (node, name) => node?.type === "Identifier" && node.name === name
const isFunction = (node) => ["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"].includes(node?.type)
const SKIPS = ["skip", "fixme"]
/** The name of a member (a.skip, a["skip"], a?.skip), or null if it is computed. */
const memberName = (node) => !["MemberExpression", "OptionalMemberExpression"].includes(node?.type) ? null
  : !node.computed ? node.property.name ?? null : node.property.type === "StringLiteral" ? node.property.value
  : node.property.type === "TemplateLiteral" && node.property.quasis.length === 1 ? node.property.quasis[0].value.cooked : null
/** Does this pattern take skip or fixme out of an object? An own function may name one of its options so (fillCustomer). */
function takesSkip(pattern, parent) {
  if (pattern.type !== "ObjectPattern" || !pattern.properties.some((property) => property.type === "ObjectProperty" && SKIPS.includes(property.key.name ?? property.key.value))) return false
  let owner = parent.get(pattern)
  while (["AssignmentPattern", "ObjectProperty", "ObjectPattern", "ArrayPattern", "RestElement"].includes(owner?.type)) owner = parent.get(owner)
  return !isFunction(owner) || ["CallExpression", "OptionalCallExpression"].includes(parent.get(owner)?.type)
}
const method = (node) => node?.type === "CallExpression" && node.callee.type === "MemberExpression"
  ? node.callee.property.name ?? node.callee.property.value : null
/** `test`, `info`, `testInfo` or `test.info()`: the objects whose skip() and fixme() end a running test. */
const runner = (node) => ["test", "info", "testInfo"].some((name) => named(node, name)) || method(node) === "info" && named(node.callee.object, "test")

/** The listed tests of each file, with the lines of their declaration and of the enclosing describes. */
function listedTests(report) {
  const files = new Map()
  const walk = (suite, scopes) => {
    for (const spec of suite.specs ?? []) for (const test of spec.tests) {
      if (!files.has(spec.file)) files.set(spec.file, [])
      files.get(spec.file).push({ file: spec.file, line: spec.line, scopes, playwrightId: spec.id, project: test.projectName,
        titles: [...scopes.map((scope) => scope.title), spec.title], expectedStatus: test.expectedStatus, annotations: test.annotations })
    }
    for (const child of suite.suites ?? []) walk(child, [...scopes, { title: child.title, line: child.line }])
  }
  for (const suite of report.suites) walk(suite, [])
  return files
}

/**
 * The problems of all skips. `sources` maps each file name of preview/tests to its text; `report` is the JSON of --list.
 * @returns {{ problems: string[], skips: number, values: number }}
 */
export function checkSkips({ sources, report, repo, runConditions = RUN_CONDITIONS }) {
  const problems = []
  const listed = listedTests(report)
  const used = new Set()
  const runnerCli = join(repo, "node_modules/playwright/cli.js")
  let skips = 0, values = 0
  if (!listed.size) problems.push("the listing contains no test")
  for (const [file, tests] of listed) for (const test of tests) {
    // test.skip("title", ...) and test.describe.skip(...): the evaluation needs a reason in an annotation of the listing.
    if (test.expectedStatus === "skipped" && !test.annotations.some((entry) => ["skip", "fixme"].includes(entry.type) && entry.description))
      problems.push(`${file}:${test.line} [${test.project}]: always skipped, without a reason`)
  }
  for (const [file, source] of sources) {
    const index = sourceIndex(source, file)
    if (!index) { problems.push(`${file}: the parser cannot read the file`); continue }
    const fileReport = { suites: report.suites.filter((suite) => suite.file === file) }
    for (const found of index.nodes) {
      const kind = memberName(found)
      if (!SKIPS.includes(kind) && !takesSkip(found, index.parent)) continue
      const node = index.parent.get(found)
      const called = SKIPS.includes(kind) && node.type === "CallExpression" && node.callee === found
      // A registration, test.skip("title", callback) or test.describe.skip("title", callback): checked above from the listing.
      const registration = called && ["StringLiteral", "TemplateLiteral"].includes(node.arguments[0]?.type) && isFunction(node.arguments.at(-1))
      if (registration && (runner(found.object) || memberName(found.object) === "describe" && named(found.object.object, "test"))) continue
      if (!called || !runner(found.object)) {
        problems.push(`${file}:${found.loc.start.line}: ${source.slice(found.start, found.end).split("\n")[0]}: this check does not know this skip. Write test.skip(condition, "reason") in the test`); continue
      }
      skips++
      const where = `${file}:${node.callee.property.loc.start.line}`
      const text = node.arguments[0] ? source.slice(node.arguments[0].start, node.arguments[0].end) : ""
      if (kind !== "skip" || !named(node.callee.object, "test") || node.arguments.length !== 2 || node.arguments[1].type !== "StringLiteral") {
        problems.push(`${where}: only test.skip(condition, "reason") is accepted during a test`); continue
      }
      const known = runConditions.find((entry) => entry.file === file && entry.condition === text)
      if (known) { used.add(known); continue }
      // The tests that the skip can reach: the one around it, otherwise those of the innermost describe or of the file.
      let owner = index.parent.get(node)
      while (owner && !(owner.type === "CallExpression" && (named(owner.callee, "test") || method(owner) === "describe" && named(owner.callee.object, "test"))))
        owner = index.parent.get(owner)
      const line = owner?.loc.start.line
      const reached = (listed.get(file) ?? []).filter((test) => !owner || (named(owner.callee, "test") ? test.line === line : test.scopes.some((scope) => scope.line === line)))
      if (!reached.length) { problems.push(`${where}: no listed test belongs to this skip`); continue }
      const annotation = { type: "skip", description: node.arguments[1].value, location: { file: join(repo, "preview/tests", file),
        line: node.callee.property.loc.start.line, column: node.callee.property.loc.start.column + 1 } }
      const unread = reached.filter((test) => runtimeSkipCondition(test, annotation, runnerCli, fileReport, repo) === null)
      values += reached.length
      if (unread.length) problems.push(`${where}: test.skip(${text}): the CI evaluation cannot verify this condition for ${unread.length} of ${reached.length} tests, ` +
        `first ${unread[0].titles.at(-1)} [${[...new Set(unread.map((test) => test.project))].join(", ")}]`)
    }
  }
  for (const entry of runConditions) if (!used.has(entry)) problems.push(`RUN_CONDITIONS: ${entry.file} has no test.skip(${entry.condition})`)
  return { problems, skips, values }
}

function list(repo) {
  const env = { ...process.env, PREVIEW_TEST_PORT: "5489", FORCE_COLOR: "0" }
  for (const name of ["PREVIEW_TEST_FRAME_DELAY_MS", "PREVIEW_TEST_TASK_DELAY_MS", "PREVIEW_TRACE_PROFILE"]) delete env[name]
  const result = spawnSync(process.execPath, listCommand("full"), { cwd: repo, env, encoding: "utf8", maxBuffer: 64_000_000 })
  let report = null
  try { report = JSON.parse(result.stdout) } catch { /* reported below */ }
  if (result.status !== 0 || !report || report.errors.length) throw new Error(`playwright --list failed (Node.js ${process.version}): ${
    report?.errors.map((error) => error.message).join("\n") || result.stderr || result.error}`.slice(0, 2000))
  return report
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repo = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "")
  const directory = join(repo, "preview/tests")
  const sources = new Map(readdirSync(directory, { recursive: true }).filter((file) => /\.[cm]?[jt]sx?$/.test(file)).sort().map((file) => [file, readFileSync(join(directory, file), "utf8")]))
  const { problems, skips, values } = checkSkips({ sources, report: list(repo), repo })
  for (const problem of problems) console.error(problem)
  if (problems.length) {
    console.error(`${problems.length} problems. Accepted conditions: isMobile, browserName, and info.project.name compared with desktop, mobile, webkit or chromium (docs/quality/ci-verification.md)`)
    process.exitCode = 1
  } else console.log(`Skip conditions passed: ${skips} skips, ${values} conditions read for one test in one project`)
}
