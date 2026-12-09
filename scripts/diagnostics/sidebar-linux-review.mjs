import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const [mode, out] = process.argv.slice(2)
if (!mode || !out) throw new Error("usage: sidebar-linux-review.mjs <versions|list|write|check> <output-dir>")

const expected = {
  id: "5d2868f7d23420c27cca-1741b2f929c6f1ffe31c",
  title: "collapsed items show their name in a tooltip after 700ms",
  file: "navigation.spec.ts",
  projects: ["desktop", "webkit"],
}

// The source blob is checked in verify-source. These line numbers bind a passing
// trace action to each clock, layout, Tooltip, pointer, and keyboard assertion.
const reach = [
  ["clock installed before navigation", "Install clock", 322],
  ["clock paused before navigation", "Pause clock", 323],
  ["navigation", "Navigate", 324],
  ["startup advanced 200 ms", 'Run clock "200"', 325],
  ["heading ready", "Wait for selector", 326],
  ["expanded hover", "Hover", 331],
  ["expanded 900 ms", 'Run clock "900"', 332],
  ["expanded Tooltip absent", 'Expect "toHaveCount"', 334],
  ["collapse click", "Click", 335],
  ["collapse 400 ms", 'Run clock "400"', 338],
  ["width 64 px", 'Expect "poll toBe"', 339],
  ["finite animations finished", 'Expect "poll toBe"', 344],
  ["pointer moved off", "Mouse move", 345],
  ["collapsed hover", "Hover", 346],
  ["collapsed 300 ms", 'Run clock "300"', 348],
  ["Tooltip absent at 300 ms", 'Expect "toHaveCount"', 350],
  ["collapsed 800 ms total", 'Run clock "500"', 351],
  ["Tooltip visible at 800 ms", 'Expect "toBeVisible"', 353],
  ["clock resumed after timing checks", "Resume clock", 354],
  ["Tooltip text", 'Expect "toHaveText"', 355],
  ["Tooltip position", 'Expect "toBeGreaterThan"', 357],
  ["accessible name", 'Expect "toHaveAccessibleName"', 358],
  ["pointer exit", "Mouse move", 359],
  ["Tooltip hidden on exit", 'Expect "toBeHidden"', 360],
  ["keyboard focus", "Focus", 362],
  ["keyboard navigation", "Press ", 363],
  ["next link focused", 'Expect "toBeFocused"', 364],
  ["keyboard Tooltip text", 'Expect "toHaveText"', 365],
]

function readJson(file) {
  return JSON.parse(readFileSync(join(out, file), "utf8"))
}

function specsIn(suites, collected = []) {
  for (const suite of suites ?? []) {
    collected.push(...(suite.specs ?? []))
    specsIn(suite.suites, collected)
  }
  return collected
}

function traceReach(tracePath) {
  const trace = execFileSync("unzip", ["-p", tracePath, "test.trace"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })
  const events = trace.trim().split("\n").map((line) => JSON.parse(line))
  const befores = events.filter((event) => event.type === "before")
  const afters = new Map(events.filter((event) => event.type === "after").map((event) => [event.callId, event]))
  const reached = []
  let index = 0
  for (const [guarantee, title, line] of reach) {
    const next = befores.findIndex((event, i) =>
      i >= index && event.title?.startsWith(title) &&
      event.stack?.some((frame) => frame.file?.endsWith("/navigation.spec.ts") && frame.line === line)
    )
    if (next < 0) throw new Error(`trace has not reached ${guarantee} at navigation.spec.ts:${line}`)
    const before = befores[next]
    const after = afters.get(before.callId)
    if (!after || after.error) throw new Error(`trace action did not finish successfully: ${guarantee}`)
    reached.push({ guarantee, line, title: before.title })
    index = next + 1
  }
  return { sha256: createHash("sha256").update(readFileSync(tracePath)).digest("hex"), reached }
}

function inspect(file, completed) {
  const problems = []
  const traces = {}
  if (!existsSync(join(out, file))) return { problems: [`${file} is missing`], traces }
  let report
  try { report = readJson(file) } catch (error) { return { problems: [`${file}: ${error}`], traces } }
  const specs = specsIn(report.suites)
  if (specs.length !== 1) problems.push(`${file}: expected 1 spec, got ${specs.length}`)
  for (const spec of specs) {
    if (spec.id !== expected.id || spec.title !== expected.title || spec.file !== expected.file || !spec.tags?.includes("webkit"))
      problems.push(`${file}: original Sidebar ID/title/file/tag changed`)
    const projects = spec.tests.map((test) => test.projectName).sort()
    if (JSON.stringify(projects) !== JSON.stringify(expected.projects)) problems.push(`${file}: projects mismatch: ${projects}`)
    for (const test of spec.tests) {
      if (test.timeout !== 30000 || test.expectedStatus !== "passed" || test.annotations.length !== 0)
        problems.push(`${file}: timeout/expected/annotation mismatch for ${test.projectName}`)
      if (completed) {
        if (test.status !== "expected" || test.results.length !== 1 || test.results[0].status !== "passed" || test.results[0].retry !== 0)
          problems.push(`${file}: result/retry mismatch for ${test.projectName}`)
        const attachment = test.results[0]?.attachments?.find((item) => item.name === "trace")
        if (!attachment?.path || !existsSync(attachment.path)) {
          problems.push(`${file}: trace is missing for ${test.projectName}`)
        } else {
          try { traces[test.projectName] = traceReach(attachment.path) }
          catch (error) { problems.push(`${file}: ${test.projectName}: ${error}`) }
        }
      }
    }
  }
  const configured = report.config?.projects ?? []
  if (configured.length !== 4 || configured.some((project) => project.timeout !== 30000 || project.retries !== 0 || project.repeatEach !== 1))
    problems.push(`${file}: configured timeout/retries/repeatEach changed`)
  if (completed) {
    const stats = report.stats ?? {}
    if (stats.expected !== 2 || stats.unexpected !== 0 || stats.skipped !== 0 || stats.flaky !== 0)
      problems.push(`${file}: result totals differ from 2 passed, 0 other`)
  }
  return { problems, traces }
}

if (mode === "versions") {
  const browsers = JSON.parse(readFileSync("node_modules/playwright-core/browsers.json", "utf8")).browsers
  const versions = {
    node: process.version,
    playwright: JSON.parse(readFileSync("node_modules/@playwright/test/package.json", "utf8")).version,
    osRelease: existsSync("/etc/os-release") ? readFileSync("/etc/os-release", "utf8") : null,
    browsers: browsers.filter((item) => ["chromium", "webkit"].includes(item.name)).map(({ name, revision, browserVersion }) => ({ name, revision, browserVersion })),
    runnerOs: process.env.RUNNER_OS ?? null,
    runnerArch: process.env.RUNNER_ARCH ?? null,
  }
  writeFileSync(join(out, "versions.json"), JSON.stringify(versions, null, 2) + "\n")
  if (versions.node !== "v26.14.0" || versions.playwright !== "1.65.1" || versions.browsers.length !== 2)
    throw new Error("unexpected runtime versions")
} else if (mode === "list") {
  const { problems } = inspect("list.json", false)
  if (problems.length) throw new Error(problems.join("\n"))
} else if (mode === "write" || mode === "check") {
  if (mode === "write") {
    const listed = inspect("list.json", false)
    const completed = inspect("report.json", true)
    const problems = [...listed.problems, ...completed.problems]
    const rawExit = existsSync(join(out, "raw-exit-code")) ? readFileSync(join(out, "raw-exit-code"), "utf8").trim() : null
    if (rawExit !== "0") problems.push(`raw exit code is ${rawExit ?? "missing"}`)
    for (const file of ["versions.json", "source.txt", "changed-files.txt", "raw.log"])
      if (!existsSync(join(out, file))) problems.push(`${file} is missing`)
    writeFileSync(join(out, "summary.json"), JSON.stringify({ problems, rawExit, traces: completed.traces }, null, 2) + "\n")
  } else {
    const summary = readJson("summary.json")
    if (summary.problems.length) throw new Error(summary.problems.join("\n"))
  }
} else {
  throw new Error(`unknown mode: ${mode}`)
}
