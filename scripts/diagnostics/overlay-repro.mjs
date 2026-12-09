// Branch-only Ubuntu check of the overlay-opening-order candidate 069f783 (fix/overlay-opening-capture-09aac78)
// against the 09aac78 spec. Same mechanism as diag/overlay-repro-09aac78.
// The same 15 tests (5 titles x mobile, webkit, webkit-mobile; overlay-repro-selection.txt) run on one runner in
// four conditions, in this order:
//   w1-fixed      09aac78 spec as committed                       --workers=1
//   w1-candidate  069f783 spec placed over the checkout's spec    --workers=1
//   w3-fixed      09aac78 spec as committed                       --workers=3
//   w3-candidate  069f783 spec placed over the checkout's spec    --workers=3
// Each run uses the formal lane's command shape (scripts/verify/parallel-lane.sh): preview/playwright.config.ts,
// --test-list, --reporter=list,json, --trace=retain-on-failure, port 5489. Assertions, the 30-second test timeout,
// retries (0) and skip conditions come from the spec and config unchanged.
//
// usage:
//   node scripts/diagnostics/overlay-repro.mjs run <out>                             GitHub Actions only
//   node scripts/diagnostics/overlay-repro.mjs local-trial <out> <port> <condition>  never in GitHub Actions
//   node scripts/diagnostics/overlay-repro.mjs summarize <out>
//   node scripts/diagnostics/overlay-repro.mjs check <out>
//
// run and local-trial exit non-zero only when the sources cannot be prepared or the command is interrupted. Every
// condition runs even when an earlier one fails, and failed tests do not change the exit status. summarize writes
// <out>/summary.json. check exits 1 only for evidence problems (missing or invalid evidence, a different runtime,
// a different selection, a run that did not complete); failed tests are results, not evidence problems.
import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { appendFileSync, copyFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import net from "node:net"
import os from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(SCRIPT_DIR, "../..")
const SPEC = "preview/tests/overlay-opening-order.spec.ts"
const SPEC_FILE = "overlay-opening-order.spec.ts"
const CONFIG = "preview/playwright.config.ts"
const SELECTION = join(SCRIPT_DIR, "overlay-repro-selection.txt")
const SOURCE_SCRIPT = join(SCRIPT_DIR, "overlay-repro-source.sh")
const SPEC_BLOBS = { fixed: "5b7aa3373e6d5268a776296ddce4ce6cda0f78ec", candidate: "4e70514c7a91a82db4aeceed37fa2bd2c98de1df" }
const CONFIG_BLOB = "87b905b83412b6923124284d5006d30b73431dcf"
const SELECTION_BLOB = "0b1ef4e85b20cd3060d5c5f3ec5d500d96ee44b7"
const DESCRIBE = "opening a menu while the outer overlay is still opening"
const PROJECTS = ["mobile", "webkit", "webkit-mobile"]
const TITLES = [
  "Combobox inside a Dialog",
  "Multi Select inside a Dialog",
  "Select inside a Dialog",
  "Select inside a Popover",
  "Select inside an Alert Dialog (bulk owner change)",
]
// limitMs bounds a run that does not end by itself (15 tests x 30 s would be 7.5 min); it is not a test timeout.
const CONDITIONS = [
  { name: "w1-fixed", revision: "fixed", workers: 1, limitMs: 6 * 60_000 },
  { name: "w1-candidate", revision: "candidate", workers: 1, limitMs: 6 * 60_000 },
  { name: "w3-fixed", revision: "fixed", workers: 3, limitMs: 3 * 60_000 },
  { name: "w3-candidate", revision: "candidate", workers: 3, limitMs: 3 * 60_000 },
]
const CI_PORT = 5489
const TEST_TIMEOUT_MS = 30_000
const KILL_GRACE_MS = 30_000
const EXPECTED_RUNTIME = {
  node: "v26.14.0",
  packages: { "@playwright/test": "1.65.1", playwright: "1.65.1", "playwright-core": "1.65.1", vite: "8.3.8" },
  browserVersions: { chromium: "159.0.8154.6", webkit: "27.2" },
  ci: { platform: "linux", ubuntuVersion: "24.04" },
}
// Stop locations of run 48263142177 in the 09aac78 spec (failures-13/REPORT.md 3.1). Fixed revision only.
const FIXED_SECTIONS = { 26: "A", 32: "B", 39: "C", 81: "D" }
// Assertion lines of expectOpeningPaused and expectMenuFitsTrigger in the 069f783 spec. Candidate revision only.
const CANDIDATE_LINES = {
  129: "poll: capture status stayed waiting or awaiting-ready",
  154: "status captured",
  155: "same element",
  156: "paused > 0",
  157: "readiness",
  158: "attached",
  159: "pending",
  160: "playState",
  161: "progress > 0",
  162: "progress < 1",
  164: "scale < 1",
  218: "width",
  239: "gap >= 0",
  240: "gap <= 16",
  247: "Select anchor width",
}
const CLEARED_ENV = ["PREVIEW_TEST_FRAME_DELAY_MS", "PREVIEW_TEST_TASK_DELAY_MS", "PREVIEW_TRACE_PROFILE", "PLAYWRIGHT_JSON_OUTPUT_FILE"]

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"))
const writeNew = (path, text) => writeFileSync(path, text, { flag: "wx" })
const writeJsonNew = (path, value) => writeNew(path, JSON.stringify(value, null, 2) + "\n")
const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex")
const stripAnsi = (text) => String(text ?? "").replace(/\u001b\[[0-9;]*m/g, "")
const expectedPairs = () => PROJECTS.flatMap((project) => TITLES.map((title) => `${project} | ${title}`))

function git(...args) {
  const result = spawnSync("git", args, { cwd: REPO, encoding: "utf8" })
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`)
  return result.stdout.trimEnd()
}

function githubContext() {
  const env = process.env
  return {
    actions: env.GITHUB_ACTIONS === "true",
    sha: env.GITHUB_SHA ?? null, ref: env.GITHUB_REF ?? null, repository: env.GITHUB_REPOSITORY ?? null,
    event: env.GITHUB_EVENT_NAME ?? null, workflow: env.GITHUB_WORKFLOW ?? null, job: env.GITHUB_JOB ?? null,
    runId: env.GITHUB_RUN_ID ?? null, runAttempt: env.GITHUB_RUN_ATTEMPT ?? null,
    runnerName: env.RUNNER_NAME ?? null, runnerOs: env.RUNNER_OS ?? null, runnerArch: env.RUNNER_ARCH ?? null,
    imageOS: env.ImageOS ?? null, imageVersion: env.ImageVersion ?? null,
  }
}

function testEnv(port, reportFile) {
  const env = { ...process.env, PREVIEW_TEST_PORT: String(port) }
  for (const key of CLEARED_ENV) delete env[key]
  if (reportFile) env.PLAYWRIGHT_JSON_OUTPUT_FILE = reportFile
  return env
}

const projectArgs = PROJECTS.map((project) => `--project=${project}`)
const listArgv = (workers) => ["node_modules/playwright/cli.js", "test", "-c", CONFIG, `--test-list=${SELECTION}`,
  ...projectArgs, `--workers=${workers}`, "--list", "--reporter=json"]
const runArgv = (workers, dir) => ["node_modules/playwright/cli.js", "test", "-c", CONFIG, `--test-list=${SELECTION}`,
  ...projectArgs, `--workers=${workers}`, "--reporter=list,json", `--output=${join(dir, "test-results")}`, "--trace=retain-on-failure"]

function packageVersion(name) {
  try { return readJson(join(REPO, "node_modules", name, "package.json")).version } catch { return null }
}

async function measureVersions() {
  const versions = {
    measuredAt: new Date().toISOString(), platform: process.platform, arch: process.arch, osRelease: os.release(),
    ubuntuVersion: null, cpus: os.cpus().length, totalMemoryBytes: os.totalmem(), node: process.version,
    packages: Object.fromEntries(Object.keys(EXPECTED_RUNTIME.packages).map((name) => [name, packageVersion(name)])),
    browserVersions: {}, browserErrors: {}, runnerImage: { imageOS: process.env.ImageOS ?? null, imageVersion: process.env.ImageVersion ?? null },
  }
  try {
    versions.ubuntuVersion = readFileSync("/etc/os-release", "utf8").match(/^VERSION_ID="?([^"\n]+)"?$/m)?.[1] ?? null
  } catch { /* not Linux */ }
  const playwright = createRequire(join(REPO, "package.json"))("@playwright/test")
  for (const engine of Object.keys(EXPECTED_RUNTIME.browserVersions)) {
    try {
      const browser = await playwright[engine].launch()
      try { versions.browserVersions[engine] = browser.version() } finally { await browser.close() }
    } catch (error) {
      versions.browserErrors[engine] = String(error?.message ?? error).split("\n")[0]
    }
  }
  return versions
}

function portStateOnce(port) {
  const probe = (host) => new Promise((resolvePromise) => {
    const server = net.createServer()
    server.once("error", (error) => resolvePromise(error.code ?? String(error.message)))
    server.listen(port, host, () => server.close(() => resolvePromise("free")))
  })
  return Promise.all([probe("127.0.0.1"), probe("::1")]).then(([ipv4, ipv6]) => ({ ipv4, ipv6, free: ipv4 !== "EADDRINUSE" && ipv6 !== "EADDRINUSE" }))
}

async function waitForPort(port, waitMs) {
  const started = Date.now()
  let state = await portStateOnce(port)
  while (!state.free && Date.now() - started < waitMs) {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 1000))
    state = await portStateOnce(port)
  }
  return { port, ...state, waitedMs: Date.now() - started, waitLimitMs: waitMs, checkedAt: new Date().toISOString() }
}

function viteCacheState() {
  const metadata = join(REPO, "node_modules", ".vite-test", "deps", "_metadata.json")
  const state = { dir: "node_modules/.vite-test", exists: existsSync(join(REPO, "node_modules", ".vite-test")), metadata: null }
  if (existsSync(metadata)) {
    let parsed = {}
    try { parsed = readJson(metadata) } catch { /* recorded by sha256 only */ }
    state.metadata = { sha256: sha256(metadata), mtime: statSync(metadata).mtime.toISOString(), hash: parsed.hash ?? null,
      browserHash: parsed.browserHash ?? null, optimized: Object.keys(parsed.optimized ?? {}).length }
  }
  return state
}

function placeSpec(sources, revision) {
  copyFileSync(join(sources, `${revision}.spec.ts`), join(REPO, SPEC))
  return git("hash-object", SPEC)
}

let currentChild = null
let interrupted = null

function runTests(argv, env, rawLog, limitMs) {
  return new Promise((resolvePromise) => {
    const log = createWriteStream(rawLog, { flags: "wx" })
    const startedAt = new Date()
    const timing = { startedAt: startedAt.toISOString(), endedAt: null, durationMs: null, limitMs, limitReached: false,
      signalsSent: [], exitCode: null, signal: null, spawnError: null }
    const child = spawn(process.execPath, argv, { cwd: REPO, env, stdio: ["ignore", "pipe", "pipe"] })
    currentChild = child
    let settled = false
    const finish = (code, signal) => {
      if (settled) return
      settled = true
      clearTimeout(term)
      clearTimeout(kill)
      currentChild = null
      const endedAt = new Date()
      Object.assign(timing, { endedAt: endedAt.toISOString(), durationMs: endedAt - startedAt, exitCode: code, signal })
      log.end(() => resolvePromise(timing))
    }
    const forward = (chunk) => { log.write(chunk); process.stdout.write(chunk) }
    child.stdout.on("data", forward)
    child.stderr.on("data", forward)
    const send = (signal) => { timing.signalsSent.push({ signal, at: new Date().toISOString() }); child.kill(signal) }
    const term = setTimeout(() => { timing.limitReached = true; send("SIGTERM") }, limitMs)
    const kill = setTimeout(() => send("SIGKILL"), limitMs + KILL_GRACE_MS)
    child.on("error", (error) => {
      timing.spawnError = String(error?.message ?? error)
      if (child.pid === undefined) finish(null, null)
    })
    child.on("close", (code, signal) => finish(code, signal))
  })
}

async function runCondition(out, sources, condition, order, port) {
  const dir = join(out, "runs", condition.name)
  if (existsSync(dir)) throw new Error(`run directory already exists: ${dir}`)
  mkdirSync(dir, { recursive: true })
  const expectedSpecBlob = SPEC_BLOBS[condition.revision]
  const list = listArgv(condition.workers)
  const run = runArgv(condition.workers, dir)
  writeJsonNew(join(dir, "condition.json"), {
    order, ...condition, port, expectedSpecBlob, testTimeoutMs: TEST_TIMEOUT_MS, killGraceMs: KILL_GRACE_MS, cwd: REPO,
    listArgv: [process.execPath, ...list], runArgv: [process.execPath, ...run],
    clearedEnv: CLEARED_ENV, inheritedBeforeClearing: CLEARED_ENV.filter((key) => process.env[key] !== undefined),
  })
  const specBlob = placeSpec(sources, condition.revision)
  writeJsonNew(join(dir, "run-source.json"), {
    head: git("rev-parse", "HEAD"), tree: git("rev-parse", "HEAD^{tree}"), parent: git("rev-parse", "HEAD^"),
    specBlob, expectedSpecBlob, configBlob: git("hash-object", CONFIG), selectionBlob: git("hash-object", SELECTION),
    gitStatus: git("status", "--porcelain"), github: githubContext(),
  })
  if (specBlob !== expectedSpecBlob) {
    writeNew(join(dir, "not-run"), `spec placement produced ${specBlob}, expected ${expectedSpecBlob}\n`)
    return
  }
  writeJsonNew(join(dir, "versions.json"), await measureVersions())
  writeJsonNew(join(dir, "port-before.json"), await waitForPort(port, 30_000))
  writeJsonNew(join(dir, "vite-cache-before.json"), viteCacheState())
  const listed = spawnSync(process.execPath, list, { cwd: REPO, env: testEnv(port), encoding: "utf8", maxBuffer: 64_000_000, timeout: 120_000 })
  writeNew(join(dir, "list.json"), listed.stdout ?? "")
  writeNew(join(dir, "list.stderr"), listed.stderr ?? "")
  writeNew(join(dir, "list-exit-code"), `${listed.status ?? `signal:${listed.signal}`}\n`)
  if (interrupted) return
  console.log(`OVERLAY-REPRO start ${condition.name} workers=${condition.workers} revision=${condition.revision} spec=${specBlob}`)
  const timing = await runTests(run, testEnv(port, join(dir, "report.json")), join(dir, "raw.log"), condition.limitMs)
  writeNew(join(dir, "exit-code"), `${timing.exitCode ?? `signal:${timing.signal}`}\n`)
  writeJsonNew(join(dir, "timing.json"), timing)
  console.log(`OVERLAY-REPRO end ${condition.name} exit=${timing.exitCode ?? `signal:${timing.signal}`} durationMs=${timing.durationMs}`)
  const after = { specBlobAfterRun: git("hash-object", SPEC) }
  if (condition.revision !== "fixed") after.restoredSpecBlob = placeSpec(sources, "fixed")
  after.gitStatus = git("status", "--porcelain")
  writeJsonNew(join(dir, "spec-after.json"), after)
  writeJsonNew(join(dir, "port-after.json"), await waitForPort(port, 15_000))
  const logSummary = spawnSync(process.execPath, ["scripts/verify/summarize-log.mjs", join(dir, "raw.log")], { cwd: REPO, encoding: "utf8" })
  writeNew(join(dir, "log-summary.json"), logSummary.stdout ?? "")
}

async function runConditions(out, conditions, port, mode) {
  if (existsSync(out)) throw new Error(`output already exists: ${out}`)
  mkdirSync(out, { recursive: true })
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {
      interrupted ??= { signal, at: new Date().toISOString() }
      if (currentChild) currentChild.kill(signal)
    })
  }
  const sources = join(out, "sources")
  const prepared = spawnSync("bash", [SOURCE_SCRIPT, "prepare", sources], { cwd: REPO, encoding: "utf8" })
  writeNew(join(out, "source-prepare.log"), `${prepared.stdout ?? ""}${prepared.stderr ?? ""}exit=${prepared.status ?? prepared.signal}\n`)
  process.stdout.write(`${prepared.stdout ?? ""}${prepared.stderr ?? ""}`)
  writeJsonNew(join(out, "plan.json"), {
    schemaVersion: 1, mode, port, order: conditions.map((c) => c.name), conditions, projects: PROJECTS, titles: TITLES,
    describe: DESCRIBE, selection: relative(REPO, SELECTION), testTimeoutMs: TEST_TIMEOUT_MS, createdAt: new Date().toISOString(),
    sourcesPrepared: prepared.status === 0,
  })
  if (prepared.status !== 0) {
    process.exitCode = 1
    return
  }
  writeJsonNew(join(out, "source.json"), {
    head: git("rev-parse", "HEAD"), tree: git("rev-parse", "HEAD^{tree}"), parent: git("rev-parse", "HEAD^"),
    branch: git("branch", "--show-current"), github: githubContext(),
    blobs: { fixedSpec: SPEC_BLOBS.fixed, candidateSpec: SPEC_BLOBS.candidate, config: CONFIG_BLOB, selection: SELECTION_BLOB },
    sha256: Object.fromEntries(["fixed.spec.ts", "candidate.spec.ts", "overlay-opening-order-069f783.patch"].map((name) => [name, sha256(join(sources, name))])),
  })
  try {
    for (const [index, condition] of conditions.entries()) {
      if (interrupted) break
      try {
        await runCondition(out, sources, condition, index + 1, port)
      } catch (error) {
        const dir = join(out, "runs", condition.name)
        mkdirSync(dir, { recursive: true })
        appendFileSync(join(dir, "orchestrator-error.txt"), `${error?.stack ?? error}\n`)
        console.error(`OVERLAY-REPRO error ${condition.name}: ${error?.message ?? error}`)
      }
    }
  } finally {
    const restoredSpecBlob = placeSpec(sources, "fixed")
    writeJsonNew(join(out, "final-state.json"), { restoredSpecBlob, gitStatus: git("status", "--porcelain"), interrupted, endedAt: new Date().toISOString() })
    if (interrupted) process.exitCode = 1
  }
}

function testsOf(report) {
  const tests = []
  const walk = (suite, titles) => {
    for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) tests.push({ spec, test, titles: [...titles, spec.title] })
    for (const child of suite.suites ?? []) walk(child, [...titles, child.title])
  }
  for (const suite of report.suites ?? []) walk(suite, [suite.title])
  return tests
}

const pairOf = ({ spec, test, titles }) => (spec.file === SPEC_FILE && titles.length === 3 && titles[0] === SPEC_FILE && titles[1] === DESCRIBE)
  ? `${test.projectName} | ${spec.title}` : `${test.projectName} | ${titles.join(" > ")}`

function compareSelection(found, label, problems) {
  const expected = expectedPairs()
  const sorted = [...found].sort()
  if (JSON.stringify(sorted) !== JSON.stringify([...expected].sort())) {
    problems.push(`${label}: selection differs from the 15 expected tests (got ${found.length}: ${sorted.join("; ")})`)
    return false
  }
  return true
}

function decodePause(attachment) {
  try {
    const detail = JSON.parse(Buffer.from(attachment.body, "base64").toString("utf8"))
    return { decoded: true, status: detail?.status ?? null, readiness: detail?.readiness ?? null, detail }
  } catch (error) {
    return { decoded: false, error: String(error?.message ?? error) }
  }
}

function summarizeRun(out, condition, mode, problems) {
  const name = condition.name
  const dir = join(out, "runs", name)
  const run = { revision: condition.revision, workers: condition.workers, exitCode: null, timing: null, notRun: null,
    listExitCode: null, listMatches: false, reportErrors: [], reportStats: null, reportWorkers: null, counts: {}, cases: [] }
  const need = (file) => {
    if (!existsSync(join(dir, file))) { problems.push(`${name}: missing ${file}`); return false }
    return true
  }
  if (!existsSync(dir)) { problems.push(`${name}: run directory missing`); return run }
  if (existsSync(join(dir, "orchestrator-error.txt"))) problems.push(`${name}: orchestrator error: ${readFileSync(join(dir, "orchestrator-error.txt"), "utf8").split("\n")[0]}`)
  if (existsSync(join(dir, "not-run"))) {
    run.notRun = readFileSync(join(dir, "not-run"), "utf8").trim()
    problems.push(`${name}: not run: ${run.notRun}`)
    return run
  }
  try {
    if (need("run-source.json")) {
      const source = readJson(join(dir, "run-source.json"))
      run.source = { head: source.head, tree: source.tree, parent: source.parent, specBlob: source.specBlob, gitStatus: source.gitStatus }
      if (source.specBlob !== SPEC_BLOBS[condition.revision]) problems.push(`${name}: executed spec blob ${source.specBlob}`)
      if (source.configBlob !== CONFIG_BLOB) problems.push(`${name}: config blob ${source.configBlob}`)
      if (source.selectionBlob !== SELECTION_BLOB) problems.push(`${name}: selection blob ${source.selectionBlob}`)
    }
    if (need("versions.json")) {
      const versions = readJson(join(dir, "versions.json"))
      run.versions = { node: versions.node, packages: versions.packages, browserVersions: versions.browserVersions,
        platform: versions.platform, ubuntuVersion: versions.ubuntuVersion, runnerImage: versions.runnerImage, cpus: versions.cpus }
      const differences = []
      if (versions.node !== EXPECTED_RUNTIME.node) differences.push(`node ${versions.node}`)
      for (const [pkg, version] of Object.entries(EXPECTED_RUNTIME.packages)) if (versions.packages?.[pkg] !== version) differences.push(`${pkg} ${versions.packages?.[pkg]}`)
      for (const [engine, version] of Object.entries(EXPECTED_RUNTIME.browserVersions)) if (versions.browserVersions?.[engine] !== version) differences.push(`${engine} ${versions.browserVersions?.[engine] ?? versions.browserErrors?.[engine]}`)
      if (mode === "ci" && (versions.platform !== EXPECTED_RUNTIME.ci.platform || versions.ubuntuVersion !== EXPECTED_RUNTIME.ci.ubuntuVersion)) differences.push(`os ${versions.platform} ${versions.ubuntuVersion}`)
      if (differences.length) problems.push(`${name}: runtime differs: ${differences.join(", ")}`)
    }
    for (const file of ["port-before.json", "vite-cache-before.json", "port-after.json"]) if (need(file)) run[file.replace(".json", "")] = readJson(join(dir, file))
    if (run["port-before"] && !run["port-before"].free) problems.push(`${name}: port ${run["port-before"].port} was in use before the run`)
    if (need("list-exit-code")) run.listExitCode = readFileSync(join(dir, "list-exit-code"), "utf8").trim()
    if (run.listExitCode !== "0") problems.push(`${name}: --list exit ${run.listExitCode}`)
    if (need("list.json")) {
      const listed = readJson(join(dir, "list.json"))
      run.listMatches = compareSelection(testsOf(listed).map(pairOf), `${name} --list`, problems)
    }
    if (need("exit-code")) run.exitCode = readFileSync(join(dir, "exit-code"), "utf8").trim()
    if (need("timing.json")) {
      run.timing = readJson(join(dir, "timing.json"))
      if (run.timing.limitReached) problems.push(`${name}: run limit ${run.timing.limitMs} ms reached; the run did not complete`)
      if (run.timing.spawnError) problems.push(`${name}: spawn error ${run.timing.spawnError}`)
    }
    need("raw.log")
    if (need("log-summary.json")) {
      try { run.logSummary = readJson(join(dir, "log-summary.json")) } catch { problems.push(`${name}: log-summary.json is not JSON`) }
    }
    if (need("spec-after.json")) {
      const after = readJson(join(dir, "spec-after.json"))
      run.specAfter = after
      if (after.specBlobAfterRun !== SPEC_BLOBS[condition.revision]) problems.push(`${name}: spec changed during the run (${after.specBlobAfterRun})`)
      if (condition.revision !== "fixed" && after.restoredSpecBlob !== SPEC_BLOBS.fixed) problems.push(`${name}: fixed spec not restored (${after.restoredSpecBlob})`)
    }
    if (!need("report.json")) return run
    const report = readJson(join(dir, "report.json"))
    run.reportStats = report.stats ?? null
    run.reportWorkers = { configured: report.config?.workers ?? null, actual: report.config?.metadata?.actualWorkers ?? null }
    run.playwrightVersion = report.config?.version ?? null
    run.reportErrors = (report.errors ?? []).map((error) => stripAnsi(error.message).split("\n")[0])
    if (run.reportErrors.length) problems.push(`${name}: report has ${run.reportErrors.length} global error(s): ${run.reportErrors[0]}`)
    if (report.config?.workers !== condition.workers) problems.push(`${name}: report workers ${report.config?.workers}`)
    const tests = testsOf(report)
    compareSelection(tests.map(pairOf), `${name} report`, problems)
    for (const entry of tests) {
      const { spec, test } = entry
      const results = test.results ?? []
      const result = results[0]
      const item = { project: test.projectName, title: spec.title, line: spec.line, playwrightId: spec.id, expectedStatus: test.expectedStatus,
        timeout: test.timeout, resultCount: results.length, status: result?.status ?? "not-run", retry: result?.retry ?? null,
        startTime: result?.startTime ?? null, durationMs: result?.duration ?? null, workerIndex: result?.workerIndex ?? null,
        parallelIndex: result?.parallelIndex ?? null, errors: [], section: null, attachments: [], trace: null, pause: null }
      if (results.length !== 1) problems.push(`${name}: ${pairOf(entry)} has ${results.length} result(s); expected exactly 1 (retry 0)`)
      if (test.timeout !== TEST_TIMEOUT_MS) problems.push(`${name}: ${pairOf(entry)} timeout ${test.timeout}`)
      for (const error of result?.errors ?? []) {
        const location = error.location ? { file: relative(REPO, error.location.file), line: error.location.line, column: error.location.column } : null
        item.errors.push({ message: stripAnsi(error.message).split("\n").filter(Boolean).slice(0, 3).join(" / "), location })
      }
      const specLocation = item.errors.map((error) => error.location).find((location) => location?.file?.endsWith(SPEC_FILE))
      if (specLocation) {
        item.section = condition.revision === "fixed"
          ? (FIXED_SECTIONS[specLocation.line] ?? `line ${specLocation.line}`)
          : (CANDIDATE_LINES[specLocation.line] ? `${specLocation.line}: ${CANDIDATE_LINES[specLocation.line]}` : `line ${specLocation.line}`)
      }
      for (const attachment of result?.attachments ?? []) {
        const path = attachment.path ? relative(out, attachment.path) : null
        const present = attachment.path ? existsSync(attachment.path) : attachment.body !== undefined
        item.attachments.push({ name: attachment.name, contentType: attachment.contentType, path, present })
        if (attachment.name === "trace") item.trace = { path, present, sha256: present ? sha256(attachment.path) : null }
        if (attachment.name === "overlay-opening-capture.json" && attachment.body !== undefined) item.pause = decodePause(attachment)
        if (attachment.name === "overlay-width-state.json" && attachment.body !== undefined) item.widthState = decodePause(attachment).detail ?? null
      }
      if (["failed", "timedOut", "interrupted"].includes(item.status) && !item.trace?.present) {
        problems.push(`${name}: ${pairOf(entry)} ended ${item.status} without a retained trace`)
      }
      run.counts[item.status] = (run.counts[item.status] ?? 0) + 1
      run.cases.push(item)
    }
  } catch (error) {
    problems.push(`${name}: invalid evidence: ${error?.message ?? error}`)
  }
  return run
}

function summarize(out) {
  const problems = []
  let plan = null
  try { plan = readJson(join(out, "plan.json")) } catch (error) { problems.push(`missing or invalid plan.json: ${error?.message ?? error}`) }
  if (plan && !plan.sourcesPrepared) problems.push("sources were not prepared; no run was started")
  let source = null
  if (plan?.sourcesPrepared) {
    try { source = readJson(join(out, "source.json")) } catch (error) { problems.push(`missing or invalid source.json: ${error?.message ?? error}`) }
  }
  let finalState = null
  try {
    finalState = readJson(join(out, "final-state.json"))
    if (finalState.restoredSpecBlob !== SPEC_BLOBS.fixed || finalState.gitStatus !== "") problems.push(`checkout not restored: ${JSON.stringify(finalState)}`)
    if (finalState.interrupted) problems.push(`interrupted by ${finalState.interrupted.signal}`)
  } catch (error) {
    if (plan?.sourcesPrepared) problems.push(`missing or invalid final-state.json: ${error?.message ?? error}`)
  }
  const runs = {}
  if (plan?.sourcesPrepared) {
    if (plan.mode === "ci" && JSON.stringify(plan.order) !== JSON.stringify(CONDITIONS.map((c) => c.name))) problems.push(`unexpected condition order ${plan.order}`)
    for (const condition of plan.conditions) runs[condition.name] = summarizeRun(out, condition, plan.mode, problems)
  }
  const summary = { schemaVersion: 1, mode: plan?.mode ?? null, generatedAt: new Date().toISOString(), ok: problems.length === 0,
    note: "ok describes evidence completeness only; test outcomes are in runs.*.exitCode, counts and cases", problems, source, finalState, order: plan?.order ?? [], runs }
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n")
  const brief = Object.fromEntries(Object.entries(runs).map(([name, run]) => [name, { exitCode: run.exitCode, counts: run.counts,
    sections: run.cases.filter((c) => c.section).map((c) => `${c.project}/${c.title}: ${c.section}`) }]))
  console.log(JSON.stringify({ ok: summary.ok, problems, runs: brief }))
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = Object.entries(runs).map(([name, run]) => `| ${name} | ${run.exitCode ?? "-"} | ${Object.entries(run.counts).map(([k, v]) => `${k} ${v}`).join(", ") || "-"} | ${run.timing?.durationMs ?? "-"} |`)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, [`### overlay-opening-order reproduction (evidence ${summary.ok ? "complete" : "incomplete"})`, "",
      "| run | raw exit | statuses | duration ms |", "| --- | ---: | --- | ---: |", ...rows, "",
      ...(problems.length ? ["Evidence problems:", ...problems.map((p) => `- ${p}`)] : []), ""].join("\n"))
  }
}

function check(out) {
  let summary
  try { summary = readJson(join(out, "summary.json")) } catch (error) {
    console.error(`missing or invalid summary.json: ${error?.message ?? error}`)
    process.exitCode = 1
    return
  }
  const outcomes = Object.fromEntries(Object.entries(summary.runs ?? {}).map(([name, run]) => [name, { exitCode: run.exitCode, counts: run.counts }]))
  if (!summary.ok) {
    console.error(`evidence problems (${summary.problems.length}):\n${summary.problems.join("\n")}`)
    process.exitCode = 1
  }
  console.log(JSON.stringify({ evidenceComplete: summary.ok, testOutcomes: outcomes }))
}

const [command, ...args] = process.argv.slice(2)
if (command === "run" && args.length === 1) {
  if (process.env.GITHUB_ACTIONS !== "true") throw new Error("run is for GitHub Actions; use local-trial locally")
  await runConditions(resolve(args[0]), CONDITIONS, CI_PORT, "ci")
} else if (command === "local-trial" && args.length === 3) {
  if (process.env.GITHUB_ACTIONS === "true") throw new Error("local-trial is not for GitHub Actions")
  const port = Number(args[1])
  const condition = CONDITIONS.find((c) => c.name === args[2])
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !condition) throw new Error("usage: local-trial <out> <port> <w1-fixed|w1-candidate|w3-fixed|w3-candidate>")
  await runConditions(resolve(args[0]), [condition], port, "local-trial")
} else if (command === "summarize" && args.length === 1) {
  summarize(resolve(args[0]))
} else if (command === "check" && args.length === 1) {
  check(resolve(args[0]))
} else {
  console.error("usage: overlay-repro.mjs run <out> | local-trial <out> <port> <condition> | summarize <out> | check <out>")
  process.exitCode = 2
}
