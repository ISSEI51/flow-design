import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { join } from "node:path"

const [mode, out] = process.argv.slice(2)
if (!mode || !out) throw new Error("usage: system-forms-linux-review.mjs <versions|list|write|check> <output-dir>")

const expected = new Map([
  ["ead44b68e9becad3ddc4-f9e94183466c75f61261", {
    title: "a component outage that stops operations is shown and announced at once; a slowdown waits for the display delay",
    file: "system-account-system.spec.ts",
    projects: ["desktop", "mobile"],
  }],
  ["f0607ce368dcdb700ecd-cc79c6293cab8886ba48", {
    title: "double submit sends one request; failure keeps the input; server-side errors show on the field",
    file: "forms-workflows.spec.ts",
    projects: ["desktop", "mobile", "webkit", "webkit-mobile"],
  }],
])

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

function inspect(file, completed) {
  const problems = []
  if (!existsSync(join(out, file))) return [`${file} is missing`]
  let report
  try { report = readJson(file) } catch (error) { return [`${file}: ${error}`] }
  const specs = specsIn(report.suites)
  if (specs.length !== 2) problems.push(`${file}: expected 2 specs, got ${specs.length}`)
  const seen = new Set()
  for (const spec of specs) {
    const wanted = expected.get(spec.id)
    if (!wanted) { problems.push(`${file}: unexpected test ID ${spec.id}`); continue }
    if (seen.has(spec.id)) problems.push(`${file}: duplicate test ID ${spec.id}`)
    seen.add(spec.id)
    if (spec.title !== wanted.title || spec.file !== wanted.file) problems.push(`${file}: title/file mismatch for ${spec.id}`)
    const projects = spec.tests.map((test) => test.projectName).sort()
    if (JSON.stringify(projects) !== JSON.stringify([...wanted.projects].sort())) problems.push(`${file}: projects mismatch for ${spec.id}: ${projects}`)
    for (const test of spec.tests) {
      if (test.timeout !== 30000 || test.expectedStatus !== "passed" || test.annotations.length !== 0) problems.push(`${file}: timeout/expected/annotation mismatch for ${spec.id}/${test.projectName}`)
      if (completed) {
        if (test.status !== "expected" || test.results.length !== 1 || test.results[0].status !== "passed" || test.results[0].retry !== 0) problems.push(`${file}: result mismatch for ${spec.id}/${test.projectName}`)
        const trace = test.results[0]?.attachments?.find((item) => item.name === "trace")
        if (!trace?.path || !existsSync(trace.path)) problems.push(`${file}: trace is missing for ${spec.id}/${test.projectName}`)
      }
    }
  }
  for (const id of expected.keys()) if (!seen.has(id)) problems.push(`${file}: missing test ID ${id}`)
  for (const project of report.config?.projects ?? []) {
    if (project.timeout !== 30000 || project.retries !== 0 || project.repeatEach !== 1) problems.push(`${file}: project configuration changed for ${project.name}`)
  }
  if ((report.config?.projects ?? []).length !== 4) problems.push(`${file}: expected 4 configured projects`)
  if (completed) {
    const stats = report.stats ?? {}
    if (stats.expected !== 6 || stats.unexpected !== 0 || stats.skipped !== 0 || stats.flaky !== 0) problems.push(`${file}: result totals differ from 6 passed, 0 other`)
  }
  return problems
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
  if (versions.node !== "v26.14.0" || versions.playwright !== "1.65.1" || versions.browsers.length !== 2) throw new Error("unexpected runtime versions")
} else if (mode === "list") {
  const problems = inspect("list.json", false)
  if (problems.length) throw new Error(problems.join("\n"))
} else if (mode === "write" || mode === "check") {
  if (mode === "write") {
    const problems = inspect("list.json", false).concat(inspect("report.json", true))
    const rawExit = existsSync(join(out, "raw-exit-code")) ? readFileSync(join(out, "raw-exit-code"), "utf8").trim() : null
    if (rawExit !== "0") problems.push(`raw exit code is ${rawExit ?? "missing"}`)
    if (!existsSync(join(out, "versions.json"))) problems.push("versions.json is missing")
    if (!existsSync(join(out, "source.txt")) || !existsSync(join(out, "changed-files.txt"))) problems.push("source evidence is missing")
    writeFileSync(join(out, "summary.json"), JSON.stringify({ problems, rawExit }, null, 2) + "\n")
  } else {
    const summary = readJson("summary.json")
    if (summary.problems.length) throw new Error(summary.problems.join("\n"))
  }
} else {
  throw new Error(`unknown mode: ${mode}`)
}
