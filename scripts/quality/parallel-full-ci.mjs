/** Eleven disjoint browser lanes (LANES): immutable raw evidence and a separate formal decision. A scoped pull request
 * runs the lanes of its planned groups with the same selection, runner script and evidence files. */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { basename, isAbsolute, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { checkoutIdentity, checkoutOf, dirtyCount, fileHashes } from "./preview-full-ci.mjs"
import { githubRequest, verifiedArtifact } from "./github-artifact.mjs"
import { parallelReviewProblems } from "./parallel-review.mjs"
import { LANES, hash, lanesForPlanGroups, listCurrentCheckout, listCurrentListings, listLaneCheckout, plannedGroupTests,
  selectedFromFiles, selectionEvidence, selectionFromListings, testIdentity, testsOf } from "./parallel-selection.mjs"
import { checkedInRuntimeSkip } from "./parallel-skip-source.mjs"
import { enginesForLane } from "../verify/measure-runtime-versions.mjs"
import { RUNNER_INFO_FILE, captureRunnerInfo, runnerEnvironment, runnerEnvironments, runnerEnvironmentsMarkdown,
  unavailableRunnerInfo } from "../verify/runner-info.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const sha = /^[a-f0-9]{40}$/
const digest = /^sha256:[a-f0-9]{64}$/
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v)
const integer = (v) => Number.isSafeInteger(v) && v > 0
const iso = (v) => typeof v === "string" && Number.isFinite(Date.parse(v))
const read = (file) => readFileSync(file, "utf8")
const json = (file) => JSON.parse(read(file))
const bytesHash = (file) => hash(readFileSync(file))
// Five lanes use a trace profile of preview/playwright.config.ts (set by parallel-lane.sh, one value per lane):
// patterns-chromium-desktop uses chromium-desktop-noscreencast (desktop project), patterns-webkit and pages-webkit-1 to -3 use
// webkit-desktop-noscreencast (webkit project). The profiled project drops trace screencast frames and saves an
// only-on-failure PNG; every other project of the lane (webkit-mobile) keeps the full trace, and the CLI --trace is
// omitted because it would replace the per-project trace. Every other lane keeps the CLI --trace=retain-on-failure and
// must not carry a profile. The profile belongs to the lane name, not to the scope: a scoped lane (preview-scoped-lane)
// runs the same parallel-lane.sh and is judged against the same laneTraceProfile(lane) as the full lane of that name.
// Basis: limited Ubuntu runs only (data-browsing.spec.ts:1412 [webkit] as of fce0cc5, the single test before the
// per-width split; run 48279724570 with 3 concurrent repeats of data-browsing.spec.ts:1412 [desktop] as of fce0cc5
// (the single test before the per-width split), pages-administration-screenshots:37 [webkit] and
// pages-authentication-layout:53 [webkit], one run per condition); no full-suite measurement after adoption.
const profiledUse = Object.freeze({ trace: Object.freeze({ mode: "retain-on-failure", screenshots: false, snapshots: true,
  sources: true, attachments: true }), screenshot: "only-on-failure" })
export const TRACE_PROFILES = Object.freeze({
  "chromium-desktop-noscreencast": Object.freeze({ name: "chromium-desktop-noscreencast", trace: "retain-on-failure", desktop: profiledUse }),
  "webkit-desktop-noscreencast": Object.freeze({ name: "webkit-desktop-noscreencast", trace: "retain-on-failure", webkit: profiledUse }),
})
export const TRACE_PROFILE_LANES = Object.freeze({ "patterns-chromium-desktop": "chromium-desktop-noscreencast",
  "patterns-webkit": "webkit-desktop-noscreencast", "pages-webkit-1": "webkit-desktop-noscreencast",
  "pages-webkit-2": "webkit-desktop-noscreencast", "pages-webkit-3": "webkit-desktop-noscreencast" })
export const laneTraceProfile = (lane) => Object.hasOwn(TRACE_PROFILE_LANES, lane) ? TRACE_PROFILES[TRACE_PROFILE_LANES[lane]] : undefined
export const laneTrace = (lane) => laneTraceProfile(lane) ? { profile: laneTraceProfile(lane).name } : "retain-on-failure"
const traceArgs = (lane) => laneTraceProfile(lane) ? [] : ["--trace=retain-on-failure"]
// The full matrix and the scoped matrix differ only in the job, evidence path and artifact names.
export const LANE_SCOPES = Object.freeze({
  full: Object.freeze({ job: "preview-full-lane", prefix: "preview-full", jobName: (lane) => `preview-full-run1 (${lane})` }),
  scoped: Object.freeze({ job: "preview-scoped-lane", prefix: "preview-scoped", jobName: (lane) => `preview-scoped (${lane})` }),
})
const scopeOfJob = (job) => job === LANE_SCOPES.scoped.job ? LANE_SCOPES.scoped : LANE_SCOPES.full
const github = (env) => ({ repository: env.GITHUB_REPOSITORY, ref: env.GITHUB_REF, workflow: env.GITHUB_WORKFLOW_REF,
  event: env.GITHUB_EVENT_NAME, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, sha: env.GITHUB_SHA })

export function inputHashes(repo = root) {
  const files = fileHashes(repo)
  for (const file of ["scripts/quality/parallel-full-ci.mjs", "scripts/quality/parallel-selection.mjs",
    "scripts/quality/parallel-skip-source.mjs", "scripts/quality/parallel-review.mjs",
    "scripts/verify/parallel-lane.sh", "scripts/verify/install-browsers.mjs", "scripts/verify/measure-runtime-versions.mjs", "scripts/verify/runner-info.mjs"])
    files[file] = bytesHash(join(repo, file))
  return files
}

/** Actual process, checkout and selection data. No artificial time or runner identity. */
export function laneRecord({ repo = root, env, lane, phase, selection }) {
  if (!LANES[lane]) throw new Error(`unknown lane ${lane}`)
  const installed = checkoutOf(repo)
  const git = (args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim()
  const record = { schemaVersion: 2, phase, lane, github: github(env), job: env.GITHUB_JOB ?? null,
    runnerTemp: env.RUNNER_TEMP ? resolve(env.RUNNER_TEMP) : null,
    evidenceDir: env.EVIDENCE_DIR ? resolve(env.EVIDENCE_DIR) : null,
    command: { executable: "node_modules/playwright/cli.js", config: "preview/playwright.config.ts",
      projects: LANES[lane].projects, workers: LANES[lane].workers, testList: "selection.txt", reporter: "list,json",
      output: "test-results", trace: laneTrace(lane) },
    time: new Date().toISOString(), checkout: { sha: git(["rev-parse", "HEAD"]), tree: git(["rev-parse", "HEAD^{tree}"]),
      dirty: dirtyCount(execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" })) },
    inputs: inputHashes(repo), selection: { jsonSha256: hash(JSON.stringify(selection.selected) + "\n"), listSha256: hash(selection.list),
      count: selection.selected.length },
    runner: { os: env.RUNNER_OS ?? null, arch: env.RUNNER_ARCH ?? null, imageOS: env.ImageOS ?? null,
      imageVersion: env.ImageVersion ?? null, name: env.RUNNER_NAME ?? null },
    environment: { ci: env.CI ?? null, githubActions: env.GITHUB_ACTIONS ?? null },
    tools: { node: process.version, npm: execFileSync("npm", ["-v"], { encoding: "utf8" }).trim(),
      packages: installed.packages, browserVersions: installed.browserVersions },
    port: Number(env.PREVIEW_TEST_PORT),
  }
  if (phase === "end") {
    const exit = existsSync(join(env.EVIDENCE_DIR, "run-exit-code")) ? read(join(env.EVIDENCE_DIR, "run-exit-code")).trim() : ""
    record.exitCode = /^(0|[1-9][0-9]*)$/.test(exit) ? Number(exit) : null
    record.rawOutcome = env.RUN_OUTCOME ?? null
    record.reportSha256 = existsSync(join(env.EVIDENCE_DIR, "report.json")) ? bytesHash(join(env.EVIDENCE_DIR, "report.json")) : null
    record.logSha256 = existsSync(join(env.EVIDENCE_DIR, "raw.log")) ? bytesHash(join(env.EVIDENCE_DIR, "raw.log")) : null
    record.logSummarySha256 = existsSync(join(env.EVIDENCE_DIR, "log-summary.json")) ? bytesHash(join(env.EVIDENCE_DIR, "log-summary.json")) : null
    record.eventsSha256 = existsSync(join(env.EVIDENCE_DIR, "events.jsonl")) ? bytesHash(join(env.EVIDENCE_DIR, "events.jsonl")) : null
    record.heartbeatSha256 = existsSync(join(env.EVIDENCE_DIR, "heartbeat.jsonl")) ? bytesHash(join(env.EVIDENCE_DIR, "heartbeat.jsonl")) : null
    record.runtimeVersionsSha256 = existsSync(join(env.EVIDENCE_DIR, "runtime-versions.json")) ? bytesHash(join(env.EVIDENCE_DIR, "runtime-versions.json")) : null
  }
  return record
}

export function recordProblems(record, { env, checkout, lane, phase, selection, scope = LANE_SCOPES.full }) {
  const reasons = []
  const where = `${lane} ${phase}`
  if (!object(record) || record.schemaVersion !== 2 || record.phase !== phase || record.lane !== lane) return [`${where}: record schema or lane is invalid`]
  if (JSON.stringify(record.github) !== JSON.stringify(github(env))) reasons.push(`${where}: workflow/run/attempt/ref/checkout identity differs`)
  if (record.job !== scope.job) reasons.push(`${where}: job identity is invalid`)
  if (!iso(record.time)) reasons.push(`${where}: timestamp is invalid`)
  if (!isAbsolute(record.runnerTemp ?? "") || !isAbsolute(record.evidenceDir ?? "") ||
      record.evidenceDir !== join(record.runnerTemp, `${scope.prefix}-${lane}`)) reasons.push(`${where}: original runner evidence path is invalid`)
  if (record.checkout?.sha !== checkout.head || record.checkout?.tree !== checkout.tree || record.checkout?.dirty !== 0) reasons.push(`${where}: checkout is not the clean judged tree`)
  if (JSON.stringify(record.inputs) !== JSON.stringify(checkout.inputs)) reasons.push(`${where}: input hashes differ`)
  if (!Object.values(record.inputs ?? {}).every((value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value))) reasons.push(`${where}: input digest is missing`)
  if (record.tools?.node !== `v${checkout.nodeVersion}` || !/^[0-9]+(?:\.[0-9]+)+$/.test(record.tools?.npm ?? "") ||
      JSON.stringify(record.tools?.packages) !== JSON.stringify(checkout.packages) ||
      JSON.stringify(record.tools?.browserVersions) !== JSON.stringify(checkout.browserVersions)) reasons.push(`${where}: tool versions differ`)
  if (record.port !== 5489) reasons.push(`${where}: preview test port differs`)
  if (record.runner?.os !== "Linux" || record.runner?.arch !== "X64") reasons.push(`${where}: runner platform differs`)
  if (record.environment?.ci !== "true" || record.environment?.githubActions !== "true") reasons.push(`${where}: CI environment differs`)
  const expectedCommand = { executable: "node_modules/playwright/cli.js", config: "preview/playwright.config.ts",
    projects: LANES[lane].projects, workers: LANES[lane].workers, testList: "selection.txt", reporter: "list,json",
    output: "test-results", trace: laneTrace(lane) }
  if (JSON.stringify(record.command) !== JSON.stringify(expectedCommand)) reasons.push(`${where}: command or projects differ`)
  if (record.selection?.jsonSha256 !== hash(JSON.stringify(selection.selected) + "\n") ||
      record.selection?.listSha256 !== hash(selection.list) || record.selection?.count !== selection.selected.length) reasons.push(`${where}: selection digest or count differs`)
  return reasons
}

const summarize = (file) => JSON.parse(execFileSync(process.execPath, [join(root, "scripts/verify/summarize-log.mjs"), file], { encoding: "utf8" }))
const abnormal = (detail) => detail.pageErrors?.unexplained || detail.pageErrors?.consoleProduct || detail.pageErrors?.unparsed ||
  detail.pointerGuard?.unverified || detail.pointerGuard?.unparsed || Object.values(detail.vite ?? {}).some(Boolean) ||
  Object.values(detail.anomalies ?? {}).some(Boolean)
const failureId = (test) => createHash("sha256").update(test.id).digest("hex")
const nonNegativeInteger = (v) => Number.isSafeInteger(v) && v >= 0
const finiteNumber = (v) => typeof v === "number" && Number.isFinite(v)
// A description that JSON.stringify wrote from an object with exactly these keys in this order: the parsed object, or null.
const jsonObject = (description, keys) => {
  let value
  try { value = JSON.parse(description) } catch { return null }
  return object(value) && Object.keys(value).join() === keys.join() && JSON.stringify(value) === description ? value : null
}
// preview/tests/select-closing-anchor.spec.ts: popupState (the popup's height, its positioner's transform and
// --available-height, the rounded trigger and popup y, window.scrollY) and roNotices (rounded performance.now() values).
const popupState = (state) => object(state) &&
  Object.keys(state).join() === "height,transform,availableHeight,triggerY,popupY,scrollY" && nonNegativeInteger(state.height) &&
  typeof state.transform === "string" && typeof state.availableHeight === "string" &&
  finiteNumber(state.triggerY) && finiteNumber(state.popupY) && finiteNumber(state.scrollY)
const roNotices = (notices) => Array.isArray(notices) && notices.every(nonNegativeInteger)
const popupFollows = (description) => {
  const value = jsonObject(description, ["before", "after", "notices"])
  return !!value && popupState(value.before) && popupState(value.after) && roNotices(value.notices)
}
/**
 * Runtime annotations that checked-in tests append during execution, after --list has captured the static selection,
 * by exact type. Each entry accepts only the description that its test writes. skip, fixme and every type that is not a
 * key here stay outside this allowance; PAGE-ERRORS and POINTER-GUARD remain independently checked from the raw log
 * below. A pull request that adds a runtime annotation type to preview/tests registers it here in the same pull request
 * (docs/quality/ci-verification.md); the unit test "every runtime annotation type that preview/tests appends is
 * registered" in parallel-full-ci.test.mjs fails in the static job otherwise, for a type appended by
 * `.annotations.push` or `.unshift`.
 */
const RUNTIME_DIAGNOSTICS = Object.freeze({
  // preview/tests/page-errors.ts
  "console-environment": (description) => /^検品の環境から出たコンソールのエラー [1-9][0-9]* 件（記録だけ）$/.test(description),
  "resize-observer-notification": (description) => /^ResizeObserver の通知の持ち越し [1-9][0-9]* 件（外側の Overlay の動きと、幅がトリガーに従うメニューが重なった。記録だけ。.*）$/.test(description),
  "webkit-non-finite-pointer-event": (description) => {
    const counts = /^座標が有限でないイベント ([0-9]+) 件、そのうえで Playwright の expectHitTarget で起きた例外 ([0-9]+) 件（(?:chromium|webkit) [0-9]+(?:\.[0-9]+)+）$/.exec(description)
    return !!counts && (Number(counts[1]) > 0 || Number(counts[2]) > 0)
  },
  // preview/tests/pointer-guard.ts
  "pointer-guard": (description) => /^[^：\r\n]+：(?:[1-9][0-9]* 回目で入力が届いた（[0-9]+ms）|入力が届いていない。届くまでやり直す|[1-9][0-9]* 回目の後、届いたことを確かめられない（[0-9]+ms）)$/.test(description),
  // preview/tests/forms.spec.ts
  "field-sizing": (description) => description === "supported" || description === "not supported",
  // preview/tests/advanced.spec.ts expectVisibleControlsNamed (PR #55, a8f99d0): `visible=${total} roleMatched=${roleMatched}`,
  // two Locator.count() values (decimal, no leading zero, 0 possible). They are read by separate calls, so the judge does
  // not require roleMatched <= visible; the test itself checks the accessible names.
  "named-controls": (description) => /^visible=(?:0|[1-9][0-9]*) roleMatched=(?:0|[1-9][0-9]*)$/.test(description),
  // preview/tests/pages-analytics-overview.spec.ts and pages-analytics-comparison.spec.ts (PR #59): JSON.stringify of
  // intlCallsAtReady (preview/tests/intl-calls.ts), the two counts at ready, or null when they were not recorded (the test
  // then fails on its own expectation).
  "intl-calls": (description) => {
    if (description === "null") return true
    const calls = jsonObject(description, ["dateTimeFormats", "formatToParts"])
    return !!calls && nonNegativeInteger(calls.dateTimeFormats) && nonNegativeInteger(calls.formatToParts)
  },
  // preview/tests/select-closing-anchor.spec.ts (PR #60) expectFollowsTrigger: JSON.stringify({ before, after, notices })
  "select-open": popupFollows,
  "select-reopened": popupFollows,
  // preview/tests/select-closing-anchor.spec.ts (PR #60): JSON.stringify({ opened, closing, moved, order, notices })
  "select-closing": (description) => {
    const value = jsonObject(description, ["opened", "closing", "moved", "order", "notices"])
    return !!value && popupState(value.opened) && popupState(value.closing) && popupState(value.moved) &&
      (value.order === "after the position update" || value.order === "no position update in 1 s") && roNotices(value.notices)
  },
})
export const RUNTIME_DIAGNOSTIC_TYPES = Object.freeze(Object.keys(RUNTIME_DIAGNOSTICS))
export const runtimeDiagnostic = (annotation) => {
  if (!object(annotation) || Object.keys(annotation).sort().join() !== "description,type") return false
  const { type, description } = annotation
  return typeof type === "string" && typeof description === "string" && Object.hasOwn(RUNTIME_DIAGNOSTICS, type) &&
    RUNTIME_DIAGNOSTICS[type](description)
}

/** Runtime skip provenance is decided only by the source parser and bound project fixtures. */
export function runtimeSkipFromSource(test, annotation, runnerCli, report, repo = root) {
  return checkedInRuntimeSkip(test, annotation, runnerCli, report, repo)
}

/**
 * The lane's runner-info.json as one entry of the verdicts' runner environment list. A missing, unreadable or malformed
 * file is stated in the entry; it is never a verdict reason (the runner environment is not used for pass or fail).
 */
export function laneRunnerEnvironment(dir, lane) {
  const file = join(dir, RUNNER_INFO_FILE)
  try {
    if (!existsSync(file)) return runnerEnvironment(lane, null, `${RUNNER_INFO_FILE} is missing`)
    let info
    try { info = json(file) } catch (error) { return runnerEnvironment(lane, null, `${RUNNER_INFO_FILE} is not readable JSON: ${error.message}`) }
    return runnerEnvironment(lane, info)
  } catch (error) { return runnerEnvironment(lane, null, `${RUNNER_INFO_FILE} could not be read: ${error?.message ?? error}`) }
}

/**
 * The times of a complete lane's phases, or null when the event sequence is not one that parallel-lane.sh writes. One
 * browser installation that made no progress and was repeated (scripts/verify/install-browsers.mjs) adds its two events.
 */
export function laneEvents(events, lane) {
  const repeated = Array.isArray(events) && events.length === 6
  const phases = ["browser-install-start", ...(repeated ? ["browser-install-timeout", "browser-install-retry"] : []),
    "browser-install-end", "test-start", "test-end"]
  if (!Array.isArray(events) || events.length !== phases.length || events.some((event, i) =>
    !object(event) || event.phase !== phases[i] || event.laneId !== lane || !iso(event.time) ||
    (i > 0 && Date.parse(event.time) < Date.parse(events[i - 1]?.time)))) return null
  if (repeated && (events[1].attempt !== 1 || events[2].attempt !== 2)) return null
  return Object.fromEntries(events.map((event) => [event.phase, event.time]))
}

/** Validate one extracted artifact against a fresh selection from the judged checkout. */
export function inspectLane({ dir, lane, env, checkout, selection, laneListing, job, artifact, scope = LANE_SCOPES.full }) {
  const reasons = []
  const failures = []
  const where = (message) => `${lane}: ${message}`
  const runner = laneRunnerEnvironment(dir, lane)
  let start, end, saved, report, rawLog, exit, logSummary, events, heartbeat, runtimeVersions
  try {
    start = json(join(dir, "lane-start.json")); end = json(join(dir, "lane-end.json"))
    saved = selectedFromFiles(dir); report = json(join(dir, "report.json"))
    logSummary = json(join(dir, "log-summary.json"))
    events = read(join(dir, "events.jsonl")).trim().split("\n").map((line) => JSON.parse(line))
    heartbeat = read(join(dir, "heartbeat.jsonl")).trim().split("\n").map((line) => JSON.parse(line))
    runtimeVersions = json(join(dir, "runtime-versions.json"))
    rawLog = read(join(dir, "raw.log")); exit = read(join(dir, "run-exit-code")).trim()
  } catch (error) { return { reasons: [where(`required raw evidence is missing or invalid: ${error.message}`)], failures, runner } }
  if (!rawLog.trim() || !/^(0|[1-9][0-9]*)$/.test(exit)) reasons.push(where("raw log or exit code is invalid"))
  if (JSON.stringify(saved.selected) !== JSON.stringify(selection.selected) || saved.list !== selection.list) reasons.push(where("selected tests differ from the judged checkout"))
  reasons.push(...recordProblems(start, { env, checkout, lane, phase: "start", selection, scope }))
  reasons.push(...recordProblems(end, { env, checkout, lane, phase: "end", selection, scope }))
  if (!start?.job || start.job !== end?.job) reasons.push(where("start and end job identities differ"))
  if (start?.runnerTemp !== end?.runnerTemp || start?.evidenceDir !== end?.evidenceDir) reasons.push(where("start and end evidence paths differ"))
  if (!isDeepStrictEqual(start?.runner, end?.runner) || !isDeepStrictEqual(start?.tools, end?.tools) ||
      !isDeepStrictEqual(start?.environment, end?.environment) || start?.port !== end?.port)
    reasons.push(where("start and end execution environment differs"))
  if (iso(start?.time) && iso(end?.time) && Date.parse(start.time) > Date.parse(end.time)) reasons.push(where("end precedes start"))
  if (end?.exitCode !== Number(exit) || end?.reportSha256 !== bytesHash(join(dir, "report.json")) ||
      end?.logSha256 !== bytesHash(join(dir, "raw.log")) ||
      end?.logSummarySha256 !== bytesHash(join(dir, "log-summary.json")) ||
      end?.eventsSha256 !== bytesHash(join(dir, "events.jsonl")) ||
      end?.heartbeatSha256 !== bytesHash(join(dir, "heartbeat.jsonl")) ||
      end?.runtimeVersionsSha256 !== bytesHash(join(dir, "runtime-versions.json"))) reasons.push(where("end record differs from raw files"))
  const steps = laneEvents(events, lane)
  if (!steps) reasons.push(where("lane event sequence is invalid"))
  const expectedEngines = enginesForLane(lane)
  if (!object(runtimeVersions) || runtimeVersions.schemaVersion !== 1 || runtimeVersions.lane !== lane ||
      !iso(runtimeVersions.measuredAt) || !object(runtimeVersions.packages) ||
      Object.keys(runtimeVersions.packages).sort().join() !== ["@playwright/test", "vite"].join() ||
      !isDeepStrictEqual(runtimeVersions.packages, checkout.packages) ||
      !object(runtimeVersions.browserVersions) ||
      Object.keys(runtimeVersions.browserVersions).sort().join() !== [...expectedEngines].sort().join() ||
      expectedEngines.some((engine) => runtimeVersions.browserVersions[engine] !== checkout.browserVersions[engine]))
    reasons.push(where("measured runtime versions differ from the lockfile or browser metadata"))
  if (steps && iso(runtimeVersions?.measuredAt) &&
      (Date.parse(runtimeVersions.measuredAt) < Date.parse(steps["browser-install-end"]) - 1000 ||
        Date.parse(runtimeVersions.measuredAt) > Date.parse(steps["test-start"]) + 1000))
    reasons.push(where("runtime versions were not measured between browser installation and tests"))
  if (!Array.isArray(heartbeat) || !heartbeat.length || heartbeat.some((sample) =>
    !object(sample) || !iso(sample.at) || !Number.isSafeInteger(sample.progress?.bytes) || sample.progress.bytes < 0 ||
    !Number.isSafeInteger(sample.memory?.totalBytes) || !Number.isSafeInteger(sample.memory?.freeBytes)))
    reasons.push(where("runner heartbeat is missing or invalid"))
  if (end?.rawOutcome !== (Number(exit) === 0 ? "success" : "failure")) reasons.push(where("raw outcome differs from exit code"))
  if (!artifact || artifact.runId !== Number(env.GITHUB_RUN_ID) || artifact.attempt !== Number(env.GITHUB_RUN_ATTEMPT) ||
      artifact.sha !== env.GITHUB_SHA || !digest.test(artifact.digest ?? "") || artifact.digest !== `sha256:${artifact.zipSha256}`) reasons.push(where("GitHub artifact identity or ZIP digest is invalid"))
  const projects = Array.isArray(report.config?.projects) ? report.config.projects : []
  const filteredProjects = Array.isArray(report.config?.filteredProjects) ? report.config.filteredProjects : []
  // workers: the lane's own value of LANES (3 for ssr, 2 for the WebKit and Chromium lanes), in both scopes
  if (!object(report.config) || report.config.version !== checkout.packages["@playwright/test"] || report.config.workers !== LANES[lane].workers ||
      report.config.maxFailures !== 0 || report.config.shard !== null || report.config.grepInvert !== null ||
      projects.map((p) => p.name).join() !== ["desktop", "mobile", "webkit", "webkit-mobile"].join() ||
      filteredProjects.map((p) => p.name).join() !== LANES[lane].projects.join() ||
      projects.some((p) => p.retries !== 0 || p.repeatEach !== 1 || p.timeout !== 30000) ||
      JSON.stringify(report.config.grep) !== "{}") reasons.push(where("Playwright configuration differs"))
  const argv = report.config?.argv ?? []
  const expectedArgs = ["test", "-c", "preview/playwright.config.ts", `--test-list=${join(start?.evidenceDir ?? "", "selection.txt")}`,
    ...LANES[lane].projects.map((project) => `--project=${project}`), `--workers=${LANES[lane].workers}`, "--reporter=list,json",
    `--output=${join(start?.evidenceDir ?? "", "test-results")}`, ...traceArgs(lane)]
  if (!Array.isArray(argv) || !argv[1]?.endsWith("/node_modules/playwright/cli.js") ||
      JSON.stringify(argv.slice(2)) !== JSON.stringify(expectedArgs)) reasons.push(where("Playwright invocation differs"))
  if (!isDeepStrictEqual(report.config?.metadata?.previewTraceProfile, laneTraceProfile(lane)))
    reasons.push(where("Playwright trace profile differs from the lane"))
  let actual = []
  try { actual = testsOf(report) } catch (error) { reasons.push(where(error.message)) }
  const expected = new Map()
  for (const test of selection.selected) {
    const key = testIdentity(test)
    if (expected.has(key)) reasons.push(where(`duplicate selected project/file/title ${key}`))
    expected.set(key, test)
  }
  const listed = new Map()
  if (!Array.isArray(laneListing)) reasons.push(where("same-project listing is missing"))
  else for (const test of laneListing) {
    const key = testIdentity(test)
    if (listed.has(key)) reasons.push(where(`duplicate same-project listing test ${key}`))
    listed.set(key, test)
    const planned = expected.get(key)
    if (!planned || test.expectedStatus !== planned.expectedStatus || test.timeout !== planned.timeout ||
        !isDeepStrictEqual(test.annotations, planned.annotations)) reasons.push(where(`same-project listing differs from selection ${key}`))
  }
  for (const key of expected.keys()) if (!listed.has(key)) reasons.push(where(`same-project listing misses selected test ${key}`))
  const seen = new Set()
  const timeoutDifferences = []
  for (const test of actual) {
    const key = testIdentity(test)
    const planned = expected.get(key)
    if (!planned || seen.has(key)) { reasons.push(where(`unexpected or duplicate test ${key}`)); continue }
    seen.add(key)
    if (test.playwrightId !== listed.get(key)?.playwrightId) {
      reasons.push(where(`same-project Playwright ID differs: ${key}`))
      continue
    }
    // test.setTimeout() inside a checked-in spec runs after --list. The report
    // retains the effective timeout; the fixed project config and exact CLI
    // remain separate, mandatory checks above.
    if (test.timeout !== planned.timeout) timeoutDifferences.push({ id: test.id, project: test.project,
      file: test.file, titles: test.titles, listed: planned.timeout, reported: test.timeout })
    if (test.expectedStatus !== planned.expectedStatus && test.status !== "skipped") reasons.push(where(`test expected status changed: ${test.id}`))
    if (test.status !== "skipped" && (!isDeepStrictEqual(test.annotations.slice(0, planned.annotations.length), planned.annotations) ||
        test.annotations.slice(planned.annotations.length).some((annotation) => !runtimeDiagnostic(annotation))))
      reasons.push(where(`test annotations changed: ${test.id}`))
    if (test.results.length > 1 || test.status === "flaky" || test.status === "interrupted") reasons.push(where(`retry, flaky or interruption: ${test.id}`))
    if (test.status === "skipped") {
      const extra = test.annotations.slice(planned.annotations.length)
      const staticSkip = planned.expectedStatus === "skipped" && test.expectedStatus === "skipped" &&
        isDeepStrictEqual(test.annotations, planned.annotations) &&
        planned.annotations.some((annotation) => (annotation.type === "skip" || annotation.type === "fixme") &&
          typeof annotation.description === "string" && annotation.description.length > 0)
      const checkedInRuntimeSkip = planned.expectedStatus !== "skipped" && test.expectedStatus === "skipped" &&
        isDeepStrictEqual(test.annotations.slice(0, planned.annotations.length), planned.annotations) &&
        extra.length === 1 && runtimeSkipFromSource(test, extra[0], argv[1], report) &&
        test.results.length === 1 && isDeepStrictEqual(test.results[0]?.annotations, test.annotations)
      if (!staticSkip && !checkedInRuntimeSkip) reasons.push(where(`unexplained skip or changed skip annotation: ${test.id}`))
    } else if (test.status === "expected") {
      if (test.results.length !== 1 || test.results[0]?.status !== "passed") reasons.push(where(`inconsistent pass: ${test.id}`))
    } else if (test.status === "unexpected") {
      const status = test.results[0]?.status
      if (test.results.length !== 1 || !["failed", "timedOut"].includes(status))
        reasons.push(where(`unreviewable failure result: ${test.id}`))
      else {
        failures.push({ id: failureId(test), lane, testId: test.playwrightId, project: test.project, file: test.file,
          titles: test.titles, result: status, raw: { artifactId: artifact?.id ?? null,
            artifactDigest: artifact?.digest ?? null, report: "report.json", resultIndex: 0 } })
        if (status === "timedOut") reasons.push(where(`unreviewable timeout: ${test.id}`))
      }
    } else reasons.push(where(`invalid test status ${test.status}: ${test.id}`))
  }
  for (const key of expected.keys()) if (!seen.has(key)) reasons.push(where(`missing test ${key}`))
  const stats = report.stats
  if (!object(stats) || !iso(stats.startTime) || !Number.isFinite(stats.duration) || stats.duration < 0 ||
      stats.expected !== actual.filter((test) => test.status === "expected").length ||
      stats.skipped !== actual.filter((test) => test.status === "skipped").length ||
      stats.unexpected !== failures.length || stats.flaky !== 0 || stats.expected + failures.length < 1) reasons.push(where("Playwright stats differ from individual tests"))
  if (iso(start?.time) && iso(end?.time) && iso(stats?.startTime) &&
      (Date.parse(stats.startTime) < Date.parse(start.time) || Date.parse(stats.startTime) + stats.duration > Date.parse(end.time) + 2000))
    reasons.push(where("Playwright timing is outside the recorded lane"))
  if (steps && iso(stats?.startTime) &&
      (Date.parse(stats.startTime) < Date.parse(steps["test-start"]) - 1000 ||
        Date.parse(stats.startTime) + stats.duration > Date.parse(steps["test-end"]) + 2000))
    reasons.push(where("Playwright timing is outside the test events"))
  let detail
  try { detail = summarize(join(dir, "raw.log")) } catch (error) { reasons.push(where(`raw log cannot be summarized: ${error.message}`)) }
  if (detail) {
    if (!isDeepStrictEqual(logSummary, detail)) reasons.push(where("recorded log summary differs from raw log"))
    if (abnormal(detail)) reasons.push(where("product, Vite or environment anomaly in raw log"))
    for (const [name, count] of [["passed", stats?.expected], ["failed", failures.length], ["skipped", stats?.skipped]]) {
      if ((detail.counts[name] ?? 0) !== count) reasons.push(where(`raw log ${name} count differs from report`))
    }
    if (detail.counts.flaky || detail.counts.interrupted || detail.counts.didNotRun) reasons.push(where("raw log has flaky, interrupted or unrun tests"))
  }
  if (failures.length && Number(exit) === 0 || !failures.length && Number(exit) !== 0) reasons.push(where("exit code differs from raw test failures"))
  if (!object(job) || !integer(job.id) || job.run_id !== Number(env.GITHUB_RUN_ID) || job.head_sha !== artifact?.metadataSha ||
      job.status !== "completed" || job.name !== scope.jobName(lane) ||
      (job.run_attempt !== undefined && job.run_attempt !== Number(env.GITHUB_RUN_ATTEMPT)) ||
      job.conclusion !== (failures.length ? "failure" : "success")) reasons.push(where("GitHub matrix job conclusion or identity differs"))
  return { reasons, failures, runner, summary: { lane, tests: actual.length, expected: stats?.expected ?? null, skipped: stats?.skipped ?? null,
    failures: failures.length, exitCode: Number(exit), startedAt: start?.time ?? null, endedAt: end?.time ?? null,
    timeoutDifferences, runtimeVersions, artifact: artifact && { id: artifact.id, digest: artifact.digest, zipSha256: artifact.zipSha256 }, jobId: job?.id ?? null } }
}

// GET of the REST API below /repos/<repository>, through githubRequest (a bounded retry on HTTP 5xx and network errors).
// api and retry (githubRequest's options) are for tests.
export const getJson = (token, repository, { api = "https://api.github.com", retry = {} } = {}) => async (path) => {
  const result = await githubRequest(`${api}/repos/${repository}${path}`, { headers: {
    Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
  }, read: (response) => response.json(), label: `GET ${path}`, ...retry })
  if (!result.ok) throw new Error(`GitHub API ${path} returned HTTP ${result.status}`)
  return result.body
}

function currentAttemptJob(listing, env, name) {
  const matches = listing.jobs.filter((job) => job.name === name)
  if (matches.length !== 1 || !integer(matches[0].id) || matches[0].run_id !== Number(env.GITHUB_RUN_ID) ||
      (matches[0].run_attempt !== undefined && matches[0].run_attempt !== Number(env.GITHUB_RUN_ATTEMPT)))
    throw new Error(`expected one current-attempt job ${name}`)
  return matches[0]
}

export function selectJobs(listing, env) {
  if (!Array.isArray(listing?.jobs) || listing.total_count !== listing.jobs.length) throw new Error("GitHub attempt job list is incomplete")
  const laneNames = Object.keys(LANES).map((lane) => `preview-full-run1 (${lane})`)
  const listedLanes = listing.jobs.filter((job) => /^preview-full-run1 \(.+\)$/.test(job.name ?? ""))
  const difference = differences(listedLanes.map((job) => job.name), laneNames)
  if (difference) throw new Error(`GitHub attempt matrix jobs differ from the ${laneNames.length} expected lanes: ${difference}`)
  const named = (name) => currentAttemptJob(listing, env, name)
  return { lanes: Object.keys(LANES).map((lane) => ({ ...named(`preview-full-run1 (${lane})`), lane })),
    plan: named("plan"), static: named("static"), aggregate: named("preview-full-run1"),
    review: listing.jobs.filter((job) => job.name === "preview-full-review") }
}

/** Reject a stale lane from this attempt before downloading the expected ZIPs. */
export function requireCurrentLaneArtifacts(listing, env) {
  if (!Array.isArray(listing?.artifacts) || listing.total_count !== listing.artifacts.length)
    throw new Error("GitHub artifact list is incomplete")
  const prefix = `preview-full-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}-`
  const expected = Object.keys(LANES).map((lane) => `${prefix}${lane}`)
  const current = listing.artifacts.map((artifact) => artifact.name).filter((name) => name?.startsWith(prefix) &&
    name !== `${prefix}raw-verdict` && name !== `${prefix}verdict`)
  const difference = differences(current, expected)
  if (difference) throw new Error(`GitHub attempt artifacts differ from the ${expected.length} expected lanes: ${difference}`)
}

function differences(actual, expected) {
  const extra = actual.filter((name) => !expected.includes(name))
  const missing = expected.filter((name) => !actual.includes(name))
  const repeated = actual.filter((name, i) => actual.indexOf(name) !== i)
  return extra.length || missing.length || repeated.length ?
    `missing ${JSON.stringify(missing)}, extra ${JSON.stringify(extra)}, repeated ${JSON.stringify(repeated)}` : null
}

/**
 * The full run's saved lane selections (selection.json of every lane in LANES) together are exactly the judged checkout's
 * partition, each test ID in one lane: an ID saved by two lanes (for example by two shards of pages-chromium or pages-webkit), an ID that
 * no lane saved, an ID outside the partition and a lane without a saved selection are reasons. inspectLane separately
 * compares each lane's saved selection with that lane's part of the partition.
 */
export function fullCoverageProblems({ laneSelections, selectionByLane }) {
  const expected = new Map()
  for (const lane of Object.keys(LANES)) for (const test of selectionByLane[lane] ?? []) expected.set(testIdentity(test), lane)
  const owner = new Map()
  const repeated = []
  const outside = []
  const absent = Object.keys(LANES).filter((lane) => !Array.isArray(laneSelections[lane]))
  for (const lane of Object.keys(LANES)) for (const test of Array.isArray(laneSelections[lane]) ? laneSelections[lane] : []) {
    if (!object(test) || typeof test.project !== "string" || typeof test.file !== "string" || !Array.isArray(test.titles)) {
      outside.push(`invalid selection entry (${lane})`)
      continue
    }
    const key = testIdentity(test)
    if (owner.has(key)) repeated.push(`${key} (${owner.get(key)}, ${lane})`)
    else owner.set(key, lane)
    if (!expected.has(key)) outside.push(`${key} (${lane})`)
  }
  for (const lane of Object.keys(laneSelections)) if (!Object.hasOwn(LANES, lane)) outside.push(`unknown lane ${lane}`)
  const missing = [...expected.keys()].filter((key) => !owner.has(key))
  const first = (items) => items.slice(0, 5).join("; ")
  return [
    ...(absent.length ? [`full: ${absent.length} lanes have no saved selection: ${absent.join(", ")}`] : []),
    ...(repeated.length ? [`full: ${repeated.length} test IDs are selected by more than one lane: ${first(repeated)}`] : []),
    ...(outside.length ? [`full: ${outside.length} selected test IDs are outside the judged partition: ${first(outside)}`] : []),
    ...(missing.length ? [`full: ${missing.length} test IDs of the judged partition are in no lane: ${first(missing)}`] : []),
  ]
}

/** Every scoped matrix job of this attempt, exactly the planned lanes: a missing, extra or repeated lane fails. */
export function selectScopedJobs(listing, env, lanes) {
  if (!Array.isArray(listing?.jobs) || listing.total_count !== listing.jobs.length) throw new Error("GitHub attempt job list is incomplete")
  const scope = LANE_SCOPES.scoped
  const listed = listing.jobs.map((job) => job.name).filter((name) => /^preview-scoped \(.+\)$/.test(name ?? ""))
  const difference = differences(listed, lanes.map(scope.jobName))
  if (difference) throw new Error(`GitHub attempt scoped lane jobs differ from the planned lanes: ${difference}`)
  return { lanes: lanes.map((lane) => ({ ...currentAttemptJob(listing, env, scope.jobName(lane)), lane })),
    plan: currentAttemptJob(listing, env, "plan"), static: currentAttemptJob(listing, env, "static") }
}

/** Every scoped lane artifact of this attempt, exactly the planned lanes, before any ZIP is downloaded. */
export function requireScopedLaneArtifacts(listing, env, lanes) {
  if (!Array.isArray(listing?.artifacts) || listing.total_count !== listing.artifacts.length)
    throw new Error("GitHub artifact list is incomplete")
  const prefix = `${LANE_SCOPES.scoped.prefix}-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}-`
  const current = listing.artifacts.map((artifact) => artifact.name).filter((name) => name?.startsWith(prefix) && name !== `${prefix}verdict`)
  const difference = differences(current, lanes.map((lane) => `${prefix}${lane}`))
  if (difference) throw new Error(`GitHub attempt scoped artifacts differ from the planned lanes: ${difference}`)
}

/** The planned lanes of a scoped run, from plan outputs that must agree with each other and with LANES. */
export function scopedPlan(needs) {
  const outputs = needs?.plan?.outputs ?? {}
  if (needs?.plan?.result !== "success" || outputs.preview !== "true" || outputs.full !== "false")
    throw new Error("plan did not select a scoped preview run")
  const labels = typeof outputs.preview_groups === "string" && outputs.preview_groups ? outputs.preview_groups.split(",") : []
  const lanes = lanesForPlanGroups(labels)
  if (outputs.scoped_lanes !== JSON.stringify(lanes)) throw new Error(`plan scoped_lanes ${outputs.scoped_lanes ?? "missing"} differ from the lanes of ${outputs.preview_groups}`)
  return { labels, lanes }
}

/** The executed lanes' saved selections together are exactly the planned groups' listing, each ID once. */
export function scopedCoverageProblems({ lanes, laneSelections, groupTests }) {
  const owner = new Map()
  const repeated = []
  const outside = []
  for (const lane of lanes) for (const test of laneSelections[lane] ?? []) {
    const key = testIdentity(test)
    if (owner.has(key)) repeated.push(`${key} (${owner.get(key)}, ${lane})`)
    else owner.set(key, lane)
    if (!groupTests.has(key)) outside.push(`${key} (${lane})`)
  }
  for (const lane of Object.keys(laneSelections)) if (!lanes.includes(lane)) outside.push(`unplanned lane ${lane}`)
  const missing = [...groupTests.keys()].filter((key) => !owner.has(key))
  const first = (items) => items.slice(0, 5).join("; ")
  return [
    ...(repeated.length ? [`scoped: ${repeated.length} test IDs are selected more than once: ${first(repeated)}`] : []),
    ...(outside.length ? [`scoped: ${outside.length} selected test IDs are outside the planned groups: ${first(outside)}`] : []),
    ...(missing.length ? [`scoped: ${missing.length} planned group test IDs are in no executed lane: ${first(missing)}`] : []),
  ]
}

export function staticJobProblems(jobs, env, metadataSha) {
  const reasons = []
  for (const name of ["plan", "static"]) {
    const job = jobs[name]
    if (job?.run_id !== Number(env.GITHUB_RUN_ID) || job?.head_sha !== metadataSha || job?.status !== "completed" ||
        job?.conclusion !== "success" || (job?.run_attempt !== undefined && job.run_attempt !== Number(env.GITHUB_RUN_ATTEMPT)))
      reasons.push(`${name} GitHub job identity or conclusion differs`)
  }
  const steps = jobs.static?.steps
  if (!Array.isArray(steps)) return [...reasons, "static GitHub steps are missing"]
  const numbers = []
  for (const name of ["Static typecheck", "Static preview build", "Static design tokens"]) {
    const matches = steps.filter((step) => step.name === name)
    if (matches.length !== 1 || matches[0].status !== "completed" || matches[0].conclusion !== "success" ||
        !integer(matches[0].number)) reasons.push(`${name} was not completed successfully exactly once`)
    else numbers.push(matches[0].number)
  }
  if (numbers.length === 3 && !(numbers[0] < numbers[1] && numbers[1] < numbers[2])) reasons.push("static verification steps are out of order")
  return reasons
}

/**
 * GitHub artifact ZIPs and the current checkout are checked again by the formal judge. deps.verifiedArtifact and
 * deps.listLaneCheckout replace the artifact download and the lane's Playwright listing in tests.
 */
export async function collectRaw({ dir, env, checkout, get, token, selectionByLane, deps = {} }) {
  const reasons = []
  if (checkout.head !== env.GITHUB_SHA || checkout.dirty !== 0 || !sha.test(checkout.tree ?? "") ||
      env.GITHUB_REPOSITORY !== "ISSEI51/flow-design") throw new Error("raw aggregation checkout is invalid")
  const { metadataSha, pullRequestMerge } = await checkoutIdentity({ env, checkout, get })
  const listing = await get(`/actions/runs/${env.GITHUB_RUN_ID}/attempts/${env.GITHUB_RUN_ATTEMPT}/jobs?per_page=100`)
  const jobs = selectJobs(listing, env)
  requireCurrentLaneArtifacts(await get(`/actions/runs/${env.GITHUB_RUN_ID}/artifacts?per_page=100`), env)
  reasons.push(...staticJobProblems(jobs, env, metadataSha))
  const artifacts = []
  const summaries = []
  const failures = []
  const runners = []
  const laneSelections = {}
  for (const lane of Object.keys(LANES)) {
    const artifact = await (deps.verifiedArtifact ?? verifiedArtifact)({ repository: env.GITHUB_REPOSITORY, token, get,
      runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, sha: env.GITHUB_SHA, metadataSha,
      suffix: lane, extractTo: join(dir, lane) })
    artifact.lane = lane
    artifacts.push(artifact)
    const selected = selectionEvidence(selectionByLane, lane)
    const laneListing = (deps.listLaneCheckout ?? listLaneCheckout)(root, lane, selected, checkout.packages["@playwright/test"])
    const result = inspectLane({ dir: join(dir, lane), lane, env, checkout, selection: selected,
      laneListing, job: jobs.lanes.find((job) => job.lane === lane), artifact })
    reasons.push(...result.reasons)
    failures.push(...result.failures)
    runners.push(result.runner)
    if (result.summary) summaries.push(result.summary)
    try { laneSelections[lane] = selectedFromFiles(join(dir, lane)).selected } catch { laneSelections[lane] = undefined }
  }
  reasons.push(...fullCoverageProblems({ laneSelections, selectionByLane }))
  if (new Set(failures.map((failure) => failure.id)).size !== failures.length) reasons.push("duplicate failure ID across lanes")
  return { reasons, failures, summaries, artifacts, jobs, runners, pullRequestMerge }
}

/**
 * Authenticate and inspect exactly the planned scoped lanes; no protected review applies to a scoped run. deps is the
 * same as for collectRaw.
 */
export async function collectScoped({ dir, env, checkout, get, token, listings, needs, deps = {} }) {
  if (checkout.head !== env.GITHUB_SHA || checkout.dirty !== 0 || !sha.test(checkout.tree ?? "") ||
      env.GITHUB_REPOSITORY !== "ISSEI51/flow-design") throw new Error("scoped judge checkout is invalid")
  const { labels, lanes } = scopedPlan(needs)
  const reasons = []
  if (needs?.static?.result !== "success") reasons.push("static prerequisite did not succeed")
  const { metadataSha, pullRequestMerge } = await checkoutIdentity({ env, checkout, get })
  const jobs = selectScopedJobs(await get(`/actions/runs/${env.GITHUB_RUN_ID}/attempts/${env.GITHUB_RUN_ATTEMPT}/jobs?per_page=100`), env, lanes)
  requireScopedLaneArtifacts(await get(`/actions/runs/${env.GITHUB_RUN_ID}/artifacts?per_page=100`), env, lanes)
  reasons.push(...staticJobProblems(jobs, env, metadataSha))
  const selectionByLane = selectionFromListings(listings)
  const groupTests = plannedGroupTests(listings, labels)
  const artifacts = []
  const summaries = []
  const failures = []
  const laneSelections = {}
  const inspected = []
  const runners = []
  for (const lane of lanes) {
    const artifact = await (deps.verifiedArtifact ?? verifiedArtifact)({ repository: env.GITHUB_REPOSITORY, token, get,
      runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, sha: env.GITHUB_SHA, metadataSha,
      prefix: LANE_SCOPES.scoped.prefix, suffix: lane, extractTo: join(dir, lane) })
    artifact.lane = lane
    artifacts.push(artifact)
    const selected = selectionEvidence(selectionByLane, lane)
    const laneListing = (deps.listLaneCheckout ?? listLaneCheckout)(root, lane, selected, checkout.packages["@playwright/test"])
    const result = inspectLane({ dir: join(dir, lane), lane, env, checkout, selection: selected, laneListing,
      job: jobs.lanes.find((job) => job.lane === lane), artifact, scope: LANE_SCOPES.scoped })
    inspected.push(lane)
    runners.push(result.runner)
    reasons.push(...result.reasons)
    failures.push(...result.failures)
    if (result.summary) summaries.push(result.summary)
    try { laneSelections[lane] = selectedFromFiles(join(dir, lane)).selected } catch { laneSelections[lane] = [] }
    if (!Array.isArray(laneSelections[lane])) laneSelections[lane] = []
  }
  reasons.push(...scopedCoverageProblems({ lanes, laneSelections, groupTests }))
  if (new Set(failures.map((failure) => failure.id)).size !== failures.length) reasons.push("duplicate failure ID across lanes")
  const laneResult = needs?.["preview-scoped-lane"]?.result
  if (laneResult !== (failures.length ? "failure" : "success")) reasons.push(`NEEDS_JSON scoped lane result differs: ${laneResult ?? "missing"}`)
  const executed = Object.values(laneSelections).reduce((sum, selected) => sum + selected.length, 0)
  return { labels, lanes, inspected, reasons, failures, summaries, artifacts, runners, pullRequestMerge,
    coverage: { plannedGroupTests: groupTests.size, executedLaneSelections: executed } }
}

/** A scoped verdict passes only with complete planned-lane evidence and no failed test. */
export function scopedDecision(raw) {
  const decision = raw.reasons.length ? "scoped-invalid" : raw.failures.length ? "scoped-failures" : "scoped-pass"
  return { verdict: decision === "scoped-pass" ? "pass" : "fail", decision }
}

function needsOf(env) {
  let needs
  try { needs = JSON.parse(env.NEEDS_JSON ?? "") } catch { throw new Error("NEEDS_JSON is missing or invalid") }
  if (!object(needs)) throw new Error("NEEDS_JSON is not an object")
  return needs
}

/** Pure policy decision over already authenticated raw evidence and GitHub records. */
export async function decide({ raw, env, checkout, needs, get }) {
  const reasons = [...raw.reasons]
  if (needs?.plan?.result !== "success" || needs?.static?.result !== "success") reasons.push("plan or static prerequisite did not succeed")
  const failed = raw.failures.length > 0
  const aggregate = raw.jobs.aggregate
  if (aggregate.status !== "completed" || aggregate.conclusion !== (failed ? "failure" : "success") ||
      (aggregate.run_attempt !== undefined && aggregate.run_attempt !== Number(env.GITHUB_RUN_ATTEMPT)) ||
      aggregate.head_sha !== raw.artifacts[0]?.metadataSha) reasons.push("raw aggregate job conclusion or identity differs")
  if (needs?.["preview-full-run1"]?.result !== (failed ? "failure" : "success")) reasons.push("NEEDS_JSON raw aggregate result differs")
  if (failed && needs?.["preview-full-run1"]?.outputs?.review_eligible !== "true") reasons.push("raw aggregate did not mark the failure review eligible")
  const base = { schemaVersion: 2, verdict: "fail", decision: "raw-invalid", runId: env.GITHUB_RUN_ID,
    attempt: env.GITHUB_RUN_ATTEMPT, repository: env.GITHUB_REPOSITORY, workflow: env.GITHUB_WORKFLOW_REF,
    sha: checkout.head, tree: checkout.tree, pullRequestMerge: raw.pullRequestMerge, rawOutcome: failed ? "failure" : "success", rawReasons: raw.reasons,
    lanes: raw.summaries, failedTests: raw.failures, reasons, runnerEnvironments: runnerEnvironments(raw.runners ?? []) }
  if (reasons.length) return base
  if (!failed) return { ...base, verdict: "pass", decision: "raw-pass", reasons: [] }
  const reviewJobs = raw.jobs.review
  if (reviewJobs.length !== 1 || !integer(reviewJobs[0].id) || reviewJobs[0].run_id !== Number(env.GITHUB_RUN_ID) ||
      (reviewJobs[0].run_attempt !== undefined && reviewJobs[0].run_attempt !== Number(env.GITHUB_RUN_ATTEMPT)) ||
      reviewJobs[0].head_sha !== raw.artifacts[0]?.metadataSha) return { ...base, reasons: ["current-attempt review job is invalid"] }
  const [environment, approvals, run] = await Promise.all([
    get("/environments/linux-full-failure-review"), get(`/actions/runs/${env.GITHUB_RUN_ID}/approvals`),
    get(`/actions/runs/${env.GITHUB_RUN_ID}/attempts/${env.GITHUB_RUN_ATTEMPT}`),
  ])
  const number = /^refs\/pull\/([1-9][0-9]*)\/merge$/.exec(env.GITHUB_REF ?? "")?.[1]
  const pull = number ? await get(`/pulls/${number}`) : null
  const artifactSet = raw.artifacts.map((a) => ({ lane: a.lane, id: a.id, digest: a.digest })).sort((a, b) => a.lane.localeCompare(b.lane, "en"))
  const selected = Array.isArray(approvals) ? approvals.filter((approval) => {
    try { return isDeepStrictEqual(JSON.parse(approval.comment).rawArtifacts, artifactSet) } catch { return false }
  }) : []
  const reviewer = selected.length === 1 ? selected[0].user?.login : null
  const reviewerAccess = reviewer ? await get(`/collaborators/${encodeURIComponent(reviewer)}/permission`) : null
  const reviewReasons = parallelReviewProblems({ env, checkout, environment, approvals, run, pull,
    reviewerAccess, artifacts: raw.artifacts, laneJobs: raw.jobs.lanes, aggregateJob: aggregate,
    reviewJob: reviewJobs[0], failures: raw.failures, reviewNeed: needs?.["preview-full-review"]?.result })
  return { ...base, verdict: reviewReasons.length ? "fail" : "pass", decision: reviewReasons.length ? "review-rejected" : "evaluated-failures",
    reasons: reviewReasons, reviewer }
}

/**
 * Capture the runner environment and write runner-info.json into the lane evidence directory. A capture or write that
 * fails is printed and recorded in the file where possible; it never stops lane-start.
 */
export function recordRunnerInfo(target, lane, env, capture = captureRunnerInfo) {
  let info
  try { info = capture({ lane, env }) } catch (error) { info = unavailableRunnerInfo(lane, new Date().toISOString(), error) }
  try {
    writeFileSync(join(target, RUNNER_INFO_FILE), JSON.stringify(info) + "\n")
  } catch (error) {
    console.error(`${RUNNER_INFO_FILE} was not written: ${error?.message ?? error}`)
    return info
  }
  const entry = runnerEnvironment(lane, info)
  console.log(`RUNNER-INFO ${JSON.stringify({ lane, provider: entry.provider, region: entry.region, cpuModel: entry.cpuModel,
    logicalCpus: entry.logicalCpus, nproc: entry.nproc, memoryTotalBytes: entry.memoryTotalBytes, notCaptured: entry.errors })}`)
  return info
}

// The job summary table is a display of the verdict file; a failure to append it does not change the verdict.
function appendRunnerSummary(env, environments) {
  if (!env.GITHUB_STEP_SUMMARY || !environments) return
  try { appendFileSync(env.GITHUB_STEP_SUMMARY, runnerEnvironmentsMarkdown(environments)) }
  catch (error) { console.error(`job summary was not written: ${error?.message ?? error}`) }
}

/**
 * The tested commit and tree of a judge whose decision is "error", read from the checkout when it is a clean checkout of
 * github.sha (otherwise nothing): a later reuse search (full-reuse.mjs, failureOnSameInputs) compares a result other than
 * a pass with its own inputs by this tree, for example a lane that timed out and left no artifact.
 */
export const errorInputs = (checkout, env) => checkout && checkout.head === env.GITHUB_SHA && checkout.dirty === 0 && sha.test(checkout.tree ?? "")
  ? { sha: checkout.head, tree: checkout.tree } : {}

/**
 * deps replaces, in tests, the checkout (checkoutOf), the test listings (listCurrentCheckout, listCurrentListings), the
 * runner capture of lane-start (captureRunnerInfo), and for the judges the GitHub API (get), the artifact download
 * (verifiedArtifact) and the lane listing (listLaneCheckout).
 */
export async function commandMain(argv, env = process.env, deps = {}) {
  const [command, target, lane] = argv
  if (!target) throw new Error("usage: parallel-full-ci.mjs <lane-start|lane-end> <evidence-dir> <lane> | <aggregate|judge|scoped-judge> <judge-dir>")
  const scope = scopeOfJob(env.GITHUB_JOB)
  if (command === "lane-start") {
    if (!LANES[lane] || existsSync(target)) throw new Error("lane-start needs a new evidence directory and a valid lane")
    if (!env.RUNNER_TEMP || resolve(target) !== join(resolve(env.RUNNER_TEMP), `${scope.prefix}-${lane}`))
      throw new Error("lane-start evidence directory is outside its fixed runner path")
    // The runner environment is captured first, before the checkout and selection checks, and written once the
    // evidence directory exists. Its capture cannot fail lane-start.
    let captured
    try {
      const info = (deps.captureRunnerInfo ?? captureRunnerInfo)({ lane, env })
      captured = () => info
    } catch (error) { captured = () => { throw error } }
    const checkout = (deps.checkoutOf ?? checkoutOf)(root)
    if (checkout.head !== env.GITHUB_SHA || checkout.dirty !== 0) throw new Error("lane checkout is not clean or does not match github.sha")
    const selected = selectionEvidence((deps.listCurrentCheckout ?? listCurrentCheckout)(root), lane)
    mkdirSync(target, { recursive: true })
    recordRunnerInfo(target, lane, env, captured)
    writeFileSync(join(target, "selection.json"), JSON.stringify(selected.selected) + "\n")
    writeFileSync(join(target, "selection.txt"), selected.list)
    const record = laneRecord({ env: { ...env, EVIDENCE_DIR: target }, lane, phase: "start", selection: selected })
    writeFileSync(join(target, "lane-start.json"), JSON.stringify(record) + "\n")
    console.log(JSON.stringify({ lane, count: selected.selected.length, selection: record.selection }))
    return 0
  }
  if (command === "lane-end") {
    if (!LANES[lane] || !existsSync(join(target, "lane-start.json")) || existsSync(join(target, "lane-end.json"))) throw new Error("lane-end needs one existing start record")
    if (!env.RUNNER_TEMP || resolve(target) !== join(resolve(env.RUNNER_TEMP), `${scope.prefix}-${lane}`))
      throw new Error("lane-end evidence directory is outside its fixed runner path")
    const selected = selectedFromFiles(target)
    const record = laneRecord({ env: { ...env, EVIDENCE_DIR: target }, lane, phase: "end", selection: selected })
    writeFileSync(join(target, "lane-end.json"), JSON.stringify(record) + "\n")
    return record.checkout.dirty === 0 && record.checkout.sha === env.GITHUB_SHA && record.exitCode !== null ? 0 : 1
  }
  if (command === "scoped-judge") {
    mkdirSync(target, { recursive: true })
    let result
    let inspected = []
    let checkout = null
    try {
      if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN is missing")
      const needs = needsOf(env)
      checkout = { ...(deps.checkoutOf ?? checkoutOf)(root), inputs: inputHashes(root) }
      const raw = await collectScoped({ dir: target, env, checkout, get: deps.get ?? getJson(env.GITHUB_TOKEN, env.GITHUB_REPOSITORY),
        token: env.GITHUB_TOKEN, listings: (deps.listCurrentListings ?? listCurrentListings)(root), needs, deps })
      inspected = raw.inspected
      result = { schemaVersion: 2, scope: "scoped", ...scopedDecision(raw), previewGroups: raw.labels, plannedLanes: raw.lanes,
        reasons: raw.reasons, failedTests: raw.failures, lanes: raw.summaries, coverage: raw.coverage,
        runnerEnvironments: runnerEnvironments(raw.runners),
        artifacts: raw.artifacts.map((a) => ({ lane: a.lane, id: a.id, digest: a.digest })), pullRequestMerge: raw.pullRequestMerge,
        runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, sha: checkout.head, tree: checkout.tree }
    } catch (error) {
      result = { schemaVersion: 2, scope: "scoped", verdict: "fail", decision: "error", reasons: [String(error?.message ?? error)], ...errorInputs(checkout, env) }
    }
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `lanes=${JSON.stringify(inspected)}\n`)
    writeFileSync(join(target, "verdict.json"), JSON.stringify(result) + "\n")
    appendRunnerSummary(env, result.runnerEnvironments)
    console.log(JSON.stringify(result, null, 2))
    return result.verdict === "pass" ? 0 : 1
  }
  if (command !== "aggregate" && command !== "judge") throw new Error("unknown command")
  mkdirSync(target, { recursive: true })
  let result
  let checkout = null
  try {
    if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN is missing")
    checkout = { ...(deps.checkoutOf ?? checkoutOf)(root), inputs: inputHashes(root) }
    const get = deps.get ?? getJson(env.GITHUB_TOKEN, env.GITHUB_REPOSITORY)
    const raw = await collectRaw({ dir: target, env, checkout, get, token: env.GITHUB_TOKEN,
      selectionByLane: (deps.listCurrentCheckout ?? listCurrentCheckout)(root), deps })
    if (command === "aggregate") {
      const needs = needsOf(env)
      const reasons = [...raw.reasons]
      if (needs?.plan?.result !== "success" || needs?.static?.result !== "success") reasons.push("plan or static prerequisite did not succeed")
      const reviewEligible = reasons.length === 0 && raw.failures.length > 0
      result = { schemaVersion: 2, verdict: reasons.length || raw.failures.length ? "fail" : "pass", decision: "raw",
        reviewEligible,
        reasons, failedTests: raw.failures, lanes: raw.summaries, runnerEnvironments: runnerEnvironments(raw.runners),
        runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, sha: checkout.head, tree: checkout.tree,
        pullRequestMerge: raw.pullRequestMerge }
    } else result = await decide({ raw, env, checkout, needs: needsOf(env), get })
  } catch (error) { result = { schemaVersion: 2, verdict: "fail", decision: "error", reasons: [String(error?.message ?? error)], ...errorInputs(checkout, env) } }
  if (command === "aggregate") {
    result.reviewEligible ??= false
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `review_eligible=${result.reviewEligible ? "true" : "false"}\n`)
  }
  writeFileSync(join(target, command === "aggregate" ? "raw-verdict.json" : "verdict.json"), JSON.stringify(result) + "\n")
  appendRunnerSummary(env, result.runnerEnvironments)
  console.log(JSON.stringify(result, null, 2))
  return result.verdict === "pass" ? 0 : 1
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)))
  process.exit(await commandMain(process.argv.slice(2)))
