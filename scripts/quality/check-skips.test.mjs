import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { checkSkips } from "./check-skips.mjs"

const PROJECTS = ["desktop", "mobile", "webkit", "webkit-mobile"]

/** Run the check on one spec file. Its tests are listed as Playwright would: `declared` has the text of each declaration. */
function check(source, declared, { scope, runConditions = [], annotations = [], expectedStatus = "passed" } = {}) {
  const repo = mkdtempSync(join(tmpdir(), "check-skips-"))
  const file = "case.spec.ts"
  const line = (text) => { assert.ok(source.includes(text), text); return source.slice(0, source.indexOf(text)).split("\n").length }
  try {
    mkdirSync(join(repo, "preview/tests"), { recursive: true })
    writeFileSync(join(repo, "preview/tests", file), source)
    const specs = declared.map(([text, title], i) => ({ id: `id-${i}`, file, line: line(text), title,
      tests: PROJECTS.map((projectName) => ({ projectName, expectedStatus, annotations })) }))
    const report = { suites: [scope ? { title: file, file, specs: [], suites: [{ title: scope, line: line("test.describe("), specs }] } : { title: file, file, specs }] }
    return checkSkips({ sources: new Map([[file, source]]), report, repo, runConditions })
  } finally { rmSync(repo, { recursive: true, force: true }) }
}
const one = (condition, parameters = "{ isMobile, browserName }, info") =>
  check(`test("one", async (${parameters}) => {\n  test.skip(${condition}, "r")\n})\n`, [['test("one"', "one"]])

test("conditions that the CI evaluation can read pass, also when they are false in every project", () => {
  for (const condition of ["isMobile", "!isMobile || browserName !== \"chromium\"", "isMobile && browserName === \"webkit\"",
    "info.project.name !== \"desktop\"", "info.project.name.includes(\"mobile\")", "isMobile && !isMobile"])
    assert.deepEqual(one(condition), { problems: [], skips: 1, values: 4 }, condition)
})

test("the conditions that failed run 52042172429 after all its tests are refused, with their line and projects", () => {
  for (const condition of ["info.project.name === \"webkit-mobile\"", "![\"desktop\", \"webkit\"].includes(info.project.name)"]) {
    const { problems } = one(condition)
    assert.equal(problems.length, 1)
    assert.ok(problems[0].startsWith(`case.spec.ts:2: test.skip(${condition}): the CI evaluation cannot verify this condition for 4 of 4 tests`), problems[0])
    assert.match(problems[0], /\[desktop, mobile, webkit, webkit-mobile\]$/)
  }
})

test("a skip outside the forms of the evaluation is refused", () => {
  assert.equal(one("isMobile", "{ page }").problems.length, 1, "a fixture that the callback does not take")
  const inner = (body) => check(`test("one", async ({ isMobile }, info) => {\n  ${body}\n})\n`, [['test("one"', "one"]]).problems
  assert.equal(inner('if (isMobile) { test.skip(isMobile, "r") }').length, 1, "inside another statement")
  for (const body of ['test.skip(isMobile)', 'test.skip()', 'test.skip(isMobile, `r`)', 'test.fixme(isMobile, "r")', 'info.skip(isMobile, "r")', 'test.info().skip(isMobile, "r")'])
    assert.match(inner(body).join("\n"), /only test\.skip\(condition, "reason"\) is accepted/, body)
  const helper = check('function onDesktop(isMobile) {\n  test.skip(isMobile, "r")\n}\ntest("one", async ({ isMobile }) => {\n  onDesktop(isMobile)\n})\n', [['test("one"', "one"]])
  assert.equal(helper.problems.length, 1, "in a function that a test calls")
})

test("a skip of a describe or a beforeEach is checked for each test in its scope", () => {
  const source = (skip) => `test.describe("scope", () => {\n  ${skip}\n  test("one", async () => {})\n  test("two", async () => {})\n})\n`
  const run = (skip) => check(source(skip), [['test("one"', "one"], ['test("two"', "two"]], { scope: "scope" })
  assert.deepEqual(run('test.skip(({ isMobile }) => isMobile, "r")'), { problems: [], skips: 1, values: 8 })
  assert.deepEqual(run('test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "r"))'), { problems: [], skips: 1, values: 8 })
  assert.match(run('test.beforeEach(({}, info) => test.skip(info.project.name === "webkit-mobile", "r"))').problems.join("\n"), /for 8 of 8 tests/)
})

test("only the skip of its own test is read, and a skip that no listed test reaches is refused", () => {
  const source = 'test("one", async ({ isMobile }) => {\n  test.skip(isMobile, "r")\n})\ntest("two", async () => {})\n'
  assert.equal(check(source, [['test("one"', "one"], ['test("two"', "two"]]).values, 4)
  assert.match(check(source, [['test("two"', "two"]]).problems.join("\n"), /case\.spec\.ts:2: no listed test belongs to this skip/)
  assert.deepEqual(check("", []).problems, ["the listing contains no test"])
})

test("a test that is always skipped needs a reason in the listing", () => {
  const source = 'test.skip("one", async () => {})\n', declared = [['test.skip("one"', "one"]]
  assert.equal(check(source, declared, { expectedStatus: "skipped", annotations: [{ type: "skip" }] }).problems.length, 4)
  assert.deepEqual(check(source, declared, { expectedStatus: "skipped", annotations: [{ type: "skip", description: "r" }] }).problems, [])
})

test("a condition of the run is accepted only for its file and text, and a left-over entry is refused", () => {
  const source = 'test("one", async () => {\n  test.skip(!coarse, "r")\n})\n', declared = [['test("one"', "one"]]
  const known = { file: "case.spec.ts", condition: "!coarse" }
  assert.deepEqual(check(source, declared, { runConditions: [known] }).problems, [])
  assert.equal(check(source, declared, { runConditions: [{ ...known, file: "other.spec.ts" }] }).problems.length, 2)
  assert.deepEqual(check(source.replace("!coarse", "coarse"), declared, { runConditions: [known] }).problems.length, 2)
})

test("the static job runs the check, so just ci runs it too", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")
  assert.equal(JSON.parse(read("package.json")).scripts["quality:skips"], "node scripts/quality/check-skips.mjs")
  const workflow = read(".github/workflows/quality.yml")
  assert.match(workflow.slice(workflow.indexOf("\n  static:\n"), workflow.indexOf("\n  registry-install:\n")), /\n {6}- run: npm run quality:skips\n/)
})
