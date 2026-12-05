// preview-full-ci.mjs の判定の検品。合格の 1 例と、欠落、取消、skip、前の attempt の混入、作業ツリーの変更、
// 判定の異常などの不合格の例を、artifact と同じ配置の fixture で確かめる。
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { dirtyCount, FINGERPRINT_FILES, judge, readSteps, recordProblems } from "./preview-full-ci.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const STEPS = ["typecheck", "preview:build", "test:tokens", "test:ssr", "test:patterns", "test:pages", "test:components"]
const SHA = "a".repeat(40)
const FILES = Object.fromEntries(FINGERPRINT_FILES.map((file, k) => [file, String(k % 10).repeat(64)]))
const CHECKOUT = { head: SHA, files: FILES, nodeVersion: "26.14.0", steps: STEPS }
const NEEDS = { plan: { result: "success", outputs: { full: "true" } }, static: { result: "success", outputs: {} }, "preview-full-run1": { result: "success", outputs: {} }, "preview-full-run2": { result: "success", outputs: {} } }
const ENV = { GITHUB_RUN_ID: "4747", GITHUB_RUN_ATTEMPT: "1", GITHUB_SHA: SHA, NEEDS_JSON: JSON.stringify(NEEDS) }

const playwright = (step) => step.startsWith("test:") && step !== "test:tokens"

// 正例の detail は、実際の scripts/verify/summarize-log.mjs の出力を使う（手で書いた形と、実際に生成される形を取り違えない）
function summarize(text) {
  const dir = mkdtempSync(join(tmpdir(), "preview-full-summarize-"))
  try {
    writeFileSync(join(dir, "step.log"), text)
    const r = spawnSync(process.execPath, [join(here, "../verify/summarize-log.mjs"), join(dir, "step.log")], { encoding: "utf8" })
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const PAGE_ERRORS = 'PAGE-ERRORS {"unexplained":0,"consoleProduct":0,"environment":0,"resizeObserver":1,"consoleEnvironment":4}'
const DETAIL = {
  // Playwright の段階：集計行、ページの例外の記録 2 行、ポインターの確認の記録 1 行
  playwright: summarize(`Running 103 tests using 3 workers\n${PAGE_ERRORS}\n${PAGE_ERRORS.replace('"resizeObserver":1', '"resizeObserver":0')}\nPOINTER-GUARD {"test":"pages-x.spec.ts","delivered":true}\n\n  3 skipped\n  100 passed (12.3m)\n`),
  // Playwright でない段階：集計行がない（counts は空）
  other: summarize("> tsc -p preview/tsconfig.json\n"),
}
const row = (run, step, k) => ({
  run,
  step,
  exit: 0,
  started: `2026-12-06T0${run}:${String(k).padStart(2, "0")}:00+0000`,
  ended: `2026-12-06T0${run}:${String(k).padStart(2, "0")}:30+0000`,
  seconds: 30,
  head: SHA.slice(0, 7),
  detail: structuredClone(playwright(step) ? DETAIL.playwright : DETAIL.other),
})
const record = (run, phase) => ({
  schema: 1,
  phase,
  runIndex: run,
  time: `2026-12-06T0${run}:${phase === "start" ? "00" : "59"}:00.000Z`,
  github: { runId: "4747", runAttempt: "1", sha: SHA, job: `preview-full-run${run}`, workflowRef: "o/r/.github/workflows/quality.yml@refs/pull/37/merge", eventName: "pull_request", ref: "refs/pull/37/merge", repository: "o/r" },
  runner: { imageOS: "ubuntu24", imageVersion: "20261130.1", os: "Linux", arch: "X64", name: `runner-${run}`, environment: "github-hosted" },
  system: { platform: "linux", arch: "x64", kernel: "6.8.0-1017-azure", cpus: 4, osRelease: { id: "ubuntu", versionId: "24.04", prettyName: "Ubuntu 24.04.3 LTS" } },
  tools: { node: "v26.14.0", npm: "11.21.3" },
  files: { ...FILES },
  git: { head: SHA, dirty: 0 },
  problems: [],
  ...(phase === "end" ? { runExit: 0, runOutcome: "success" } : {}),
})
const runData = (run) => ({
  "ci-start.json": record(run, "start"),
  "ci-end.json": record(run, "end"),
  "out/summary.jsonl": STEPS.map((step, k) => row(run, step, k)),
  "out/runs.jsonl": [{ run, sameHead: true, dirty: 0 }],
  "out/env.json": { os: "Linux 6.8.0-1017-azure", arch: "x64", cpus: 4, node: "v26.14.0", nodeLts: "Lithium", nodePath: "/opt/node/bin/node", npm: "11.21.3", vite: "8.3.8", playwright: "1.65.1", browsers: { chromium: "159.0.8154.6", webkit: "27.2" }, workers: 3, port: 5489 },
  "out/verdict.json": { verdict: "pass", reasons: [] },
  "out/events.log": `2026-12-06 0${run}:00:00 lock acquired x pid=1 waited=0s\n`,
  ...Object.fromEntries(STEPS.map((step) => [`out/run${run}-${step.replace(/:/g, "_")}.log`, "log\n"])),
})

function writeData(base, data) {
  for (const [rel, value] of Object.entries(data)) {
    if (value === undefined) continue
    const file = join(base, rel)
    mkdirSync(dirname(file), { recursive: true })
    const text = typeof value === "string" ? value : rel.endsWith(".jsonl") ? value.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join("\n") + "\n" : JSON.stringify(value)
    writeFileSync(file, text)
  }
}

/** run1 と run2 の fixture を書き、change で 1 か所を変えて判定する。change({ run1, run2, env }) は値を直接変える */
function scenario(change = () => {}, { checkout = CHECKOUT } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "preview-full-judge-"))
  const runs = { run1: runData(1), run2: runData(2), env: { ...ENV } }
  change(runs)
  try {
    if (runs.run1) writeData(join(dir, "run1"), runs.run1)
    if (runs.run2) writeData(join(dir, "run2"), runs.run2)
    return judge({ dir, env: runs.env, checkout })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function assertFails(name, change, expected, options) {
  const result = scenario(change, options)
  assert.equal(result.verdict, "fail", `${name}: expected fail, got pass`)
  for (const text of [expected].flat()) assert.ok(result.reasons.some((r) => r.includes(text)), `${name}: no reason includes "${text}"\n${result.reasons.join("\n")}`)
}

test("STEPS comes from full-common.sh and has the 7 stages in the local order", () => {
  assert.deepEqual(readSteps(join(here, "../..")), STEPS)
})

test("the positive fixture uses the detail that summarize-log.mjs writes", () => {
  assert.deepEqual(DETAIL.playwright, {
    counts: { skipped: 3, passed: 100 },
    pageErrors: { reports: 2, unexplained: 0, consoleProduct: 0, environment: 0, resizeObserver: 1, consoleEnvironment: 8 },
    pointerGuard: { retried: 0, delivered: 1, unverified: 0 },
    vite: { hmrUpdate: 0, pageReload: 0, depsOptimized: 0 },
    anomalies: { v8Fatal: 0, sigabrt: 0, connectionRefused: 0, portInUse: 0 },
  })
  assert.deepEqual(DETAIL.other.counts, {})
  assert.deepEqual(Object.keys(DETAIL.other), ["counts", "pageErrors", "pointerGuard", "vite", "anomalies"])
  // 読めない記録の行（unparsed）と、Playwright のすべての集計の種類も、実際の出力の形として合格する
  const unusual = summarize(`PAGE-ERRORS {broken\nPOINTER-GUARD {broken\n  1 flaky\n  0 failed\n  2 interrupted\n  4 did not run\n  5 passed (1.0s)\n`)
  assert.equal(unusual.pageErrors.unparsed, 1)
  assert.equal(unusual.pointerGuard.unparsed, 1)
  const result = scenario((s) => (s.run2["out/summary.jsonl"][4].detail = unusual))
  assert.equal(result.verdict, "fail")
  // 不合格の理由は既存の条件（flaky、interrupted、didNotRun）だけで、detail の形は理由にならない
  assert.deepEqual(result.reasons.filter((r) => r.includes("detail")), [])
  assert.ok(result.reasons.includes("run 2 test:patterns: flaky 1"))
})

test("passes only the complete pair from this workflow run and attempt", () => {
  const result = scenario()
  assert.deepEqual(result.reasons, [])
  assert.equal(result.verdict, "pass")
  assert.deepEqual(result.records.differences, {})
  assert.equal(result.records.run1.stepLogs, 7)
  assert.equal(result.records.run2.eventsLog, true)
})

test("runner image, kernel, and CPU differences are recorded but do not fail", () => {
  const result = scenario((s) => {
    s.run2["ci-start.json"].runner.imageVersion = "20261207.2"
    s.run2["ci-start.json"].system.kernel = "7.0.0-1018-aws"
    s.run2["ci-start.json"].system.cpus = 2
  })
  assert.equal(result.verdict, "pass", result.reasons.join("\n"))
  assert.deepEqual(result.records.differences["runner.imageVersion"], ["20261130.1", "20261207.2"])
  assert.deepEqual(result.records.differences["system.cpus"], [4, 2])
})

test("a full re-run of every job in a later attempt is judged like the first attempt", () => {
  const result = scenario((s) => {
    s.env.GITHUB_RUN_ATTEMPT = "2"
    for (const run of [s.run1, s.run2]) for (const name of ["ci-start.json", "ci-end.json"]) run[name].github.runAttempt = "2"
  })
  assert.equal(result.verdict, "pass", result.reasons.join("\n"))
})

test("needs results other than success fail closed", () => {
  const needs = (job, value) => (s) => {
    const n = JSON.parse(s.env.NEEDS_JSON)
    if (value === undefined) delete n[job]
    else n[job].result = value
    s.env.NEEDS_JSON = JSON.stringify(n)
  }
  assertFails("run1 failure", needs("preview-full-run1", "failure"), "needs preview-full-run1: failure")
  assertFails("run2 cancelled", needs("preview-full-run2", "cancelled"), "needs preview-full-run2: cancelled")
  assertFails("run2 skipped", needs("preview-full-run2", "skipped"), "needs preview-full-run2: skipped")
  assertFails("static failure", needs("static", "failure"), "needs static: failure")
  assertFails("plan missing", needs("plan", undefined), "needs plan: missing")
  assertFails("needs not JSON", (s) => (s.env.NEEDS_JSON = "{"), "NEEDS_JSON is missing or not valid JSON")
  assertFails("needs absent", (s) => delete s.env.NEEDS_JSON, "NEEDS_JSON is missing or not valid JSON")
})

test("NEEDS_JSON that is valid JSON but not an object does not skip the 4 results", () => {
  for (const text of ["null", "false", "0", '""', "true", "1", '"success"', "[]", '[{"result":"success"}]']) {
    assertFails(`NEEDS_JSON ${text}`, (s) => (s.env.NEEDS_JSON = text), [`needs: NEEDS_JSON is ${text} (expected a JSON object)`, "needs plan: missing", "needs static: missing", "needs preview-full-run1: missing", "needs preview-full-run2: missing"])
  }
  // 各 job の値がオブジェクトでない場合（result を持たない）
  assertFails("needs entries are strings", (s) => (s.env.NEEDS_JSON = JSON.stringify({ plan: "success", static: "success", "preview-full-run1": "success", "preview-full-run2": "success" })), ["needs plan: missing", "needs preview-full-run2: missing"])
  assertFails("needs entry null", (s) => {
    const n = JSON.parse(s.env.NEEDS_JSON)
    n["preview-full-run1"] = null
    s.env.NEEDS_JSON = JSON.stringify(n)
  }, "needs preview-full-run1: missing")
  assertFails("result true", (s) => {
    const n = JSON.parse(s.env.NEEDS_JSON)
    n.static.result = true
    s.env.NEEDS_JSON = JSON.stringify(n)
  }, "needs static: true (expected success)")
})

test("record files that are valid JSON but not objects are treated as missing records", () => {
  for (const [file, text] of [["ci-start.json", "null"], ["ci-end.json", "false"], ["out/env.json", "0"], ["out/verdict.json", '""'], ["ci-end.json", "[]"], ["out/verdict.json", '"pass"']]) {
    assertFails(`${file} = ${text}`, (s) => (s.run2[file] = text), `run 2: ${file} is not a JSON object`)
  }
})

test("summary detail must have the summarize-log.mjs schema with integer counters", () => {
  const detail = (run, k, change) => (s) => change(s[`run${run}`]["out/summary.jsonl"][k])
  // Playwright の段階で counts だけ（ページの例外、Vite、環境の異常の件数がない）
  assertFails("counts only", detail(1, 5, (r) => (r.detail = { counts: { passed: 1 } })), [
    "run 1: summary.jsonl row 6 detail.pageErrors is missing (expected an object)",
    "run 1: summary.jsonl row 6 detail.pointerGuard is missing (expected an object)",
    "run 1: summary.jsonl row 6 detail.vite is missing (expected an object)",
    "run 1: summary.jsonl row 6 detail.anomalies is missing (expected an object)",
  ])
  // summarize-log.mjs が失敗したときの full-common.sh の代わりの値（{}）
  assertFails("empty detail", detail(2, 0, (r) => (r.detail = {})), ["run 2: summary.jsonl row 1 detail.counts is missing", "run 2: summary.jsonl row 1 detail.anomalies is missing"])
  for (const value of [null, false, 0, "", [], "{}"]) {
    assertFails(`detail ${JSON.stringify(value)}`, detail(1, 3, (r) => (r.detail = value)), `run 1: summary.jsonl row 4 detail is ${JSON.stringify(value)} (expected an object)`)
  }
  for (const group of ["counts", "pageErrors", "pointerGuard", "vite", "anomalies"]) {
    assertFails(`${group} missing`, detail(2, 6, (r) => delete r.detail[group]), `run 2: summary.jsonl row 7 detail.${group} is missing (expected an object)`)
    assertFails(`${group} null`, detail(2, 2, (r) => (r.detail[group] = null)), `run 2: summary.jsonl row 3 detail.${group} is null (expected an object)`)
    assertFails(`${group} array`, detail(1, 1, (r) => (r.detail[group] = [])), `run 1: summary.jsonl row 2 detail.${group} is [] (expected an object)`)
  }
  for (const [group, key] of [["pageErrors", "unexplained"], ["pageErrors", "consoleProduct"], ["pageErrors", "reports"], ["pointerGuard", "retried"], ["vite", "hmrUpdate"], ["vite", "pageReload"], ["vite", "depsOptimized"], ["anomalies", "v8Fatal"], ["anomalies", "sigabrt"], ["anomalies", "connectionRefused"], ["anomalies", "portInUse"]]) {
    assertFails(`${group}.${key} missing`, detail(1, 6, (r) => delete r.detail[group][key]), `run 1: summary.jsonl row 7 detail.${group}.${key} is missing`)
  }
  // 件数の値の型（summarize-log.mjs の NaN は JSON では null になる）
  for (const [value, text] of [[null, "null"], [false, "false"], ["0", '"0"'], [-1, "-1"], [0.5, "0.5"], [true, "true"], [{}, "{}"]]) {
    assertFails(`pageErrors.consoleProduct ${text}`, detail(2, 5, (r) => (r.detail.pageErrors.consoleProduct = value)), `run 2: summary.jsonl row 6 detail.pageErrors.consoleProduct is ${text} (expected an integer of 0 or more)`)
    assertFails(`anomalies.sigabrt ${text}`, detail(1, 0, (r) => (r.detail.anomalies.sigabrt = value)), `run 1: summary.jsonl row 1 detail.anomalies.sigabrt is ${text} (expected an integer of 0 or more)`)
  }
  assertFails("counts.passed as a string", detail(1, 4, (r) => (r.detail.counts.passed = "100")), 'run 1: summary.jsonl row 5 detail.counts.passed is "100" (expected an integer of 0 or more)')
  assertFails("counts.failed null", detail(2, 3, (r) => (r.detail.counts.failed = null)), "run 2: summary.jsonl row 4 detail.counts.failed is null (expected an integer of 0 or more)")
  assertFails("counts.flaky false", detail(2, 4, (r) => (r.detail.counts.flaky = false)), "run 2: summary.jsonl row 5 detail.counts.flaky is false (expected an integer of 0 or more)")
  assertFails("vite with an unknown key", detail(1, 2, (r) => (r.detail.vite.fullReload = 0)), "run 1: summary.jsonl row 3 detail.vite has an unexpected key fullReload")
  assertFails("detail with an unknown group", detail(2, 1, (r) => (r.detail.extra = {})), "run 2: summary.jsonl row 2 detail has an unexpected key extra")
  assertFails("counts with an unknown key", detail(1, 5, (r) => (r.detail.counts.timedOut = 0)), "run 1: summary.jsonl row 6 detail.counts has an unexpected key timedOut")
})

test("a missing or empty artifact fails, and rows of the other run do not fill the gap", () => {
  assertFails("run2 artifact missing", (s) => delete s.run2, ["artifact preview-full-4747-1-run2 is missing", "steps: 7 (expected 14)"])
  assertFails("run1 artifact empty", (s) => (s.run1 = {}), "artifact preview-full-4747-1-run1 is missing or empty")
  for (const file of ["ci-start.json", "ci-end.json", "out/summary.jsonl", "out/runs.jsonl", "out/env.json", "out/verdict.json"]) {
    assertFails(`run1 ${file} missing`, (s) => (s.run1[file] = undefined), `run 1: ${file} is missing`)
  }
})

test("malformed records fail", () => {
  assertFails("summary line not JSON", (s) => (s.run1["out/summary.jsonl"][3] = "{not json"), "run 1: out/summary.jsonl line 4 is not a JSON object")
  assertFails("summary empty", (s) => (s.run2["out/summary.jsonl"] = ""), "run 2: out/summary.jsonl is empty")
  assertFails("runs line is an array", (s) => (s.run2["out/runs.jsonl"] = ["[1]"]), "run 2: out/runs.jsonl line 1 is not a JSON object")
  assertFails("env.json not JSON", (s) => (s.run1["out/env.json"] = "{"), "run 1: out/env.json is not valid JSON")
  assertFails("ci-end.json not JSON", (s) => (s.run2["ci-end.json"] = "null x"), "run 2: ci-end.json is not valid JSON")
  assertFails("row without detail", (s) => delete s.run1["out/summary.jsonl"][0].detail, "run 1: summary.jsonl row 1 has no detail")
})

test("each run needs exactly the 7 stages in order with its own run number", () => {
  assertFails("duplicate row (8 rows)", (s) => s.run1["out/summary.jsonl"].splice(5, 0, row(1, "test:pages", 5)), ["run 1: summary.jsonl has 8 rows (expected 7)", "steps: 15 (expected 14)"])
  assertFails("missing last stage (6 rows)", (s) => s.run2["out/summary.jsonl"].pop(), ["run 2: summary.jsonl has 6 rows (expected 7)", "steps: 13 (expected 14)"])
  assertFails("8 + 6 rows still total 14", (s) => {
    s.run1["out/summary.jsonl"].push(row(1, "test:components", 7))
    s.run2["out/summary.jsonl"].pop()
  }, ["run 1: summary.jsonl has 8 rows", "run 2: summary.jsonl has 6 rows"])
  assertFails("test:pages twice and no test:components", (s) => (s.run2["out/summary.jsonl"][6] = row(2, "test:pages", 6)), "run 2: summary.jsonl row 7 step test:pages (expected test:components)")
  assertFails("order swapped", (s) => {
    const rows = s.run1["out/summary.jsonl"]
    ;[rows[3], rows[4]] = [rows[4], rows[3]]
  }, "run 1: summary.jsonl row 4 step test:patterns (expected test:ssr)")
  assertFails("run2 rows say run 1", (s) => s.run2["out/summary.jsonl"].forEach((r) => (r.run = 1)), "run 2: summary.jsonl row 1 run 1 (expected 2)")
  assertFails("artifacts swapped", (s) => ([s.run1, s.run2] = [s.run2, s.run1]), ["run 1: ci-start.json run index 2 (expected 1)", "run 1: summary.jsonl row 1 run 2 (expected 1)"])
  assertFails("runs.jsonl with both runs", (s) => s.run1["out/runs.jsonl"].push({ run: 2, sameHead: true, dirty: 0 }), "run 1: runs.jsonl has 2 rows (expected 1)")
  assertFails("runs.jsonl with the wrong run", (s) => (s.run2["out/runs.jsonl"] = [{ run: 1, sameHead: true, dirty: 0 }]), "run 2: runs.jsonl run 1 (expected 2)")
})

test("records from another workflow run, attempt, job, or commit fail", () => {
  assertFails("run1 from an earlier attempt (partial re-run)", (s) => {
    s.env.GITHUB_RUN_ATTEMPT = "2"
    for (const name of ["ci-start.json", "ci-end.json"]) s.run2[name].github.runAttempt = "2"
  }, ["run 1: ci-start.json attempt 1 (expected 2)", "run 1: ci-end.json attempt 1 (expected 2)"])
  assertFails("only the final job re-run", (s) => (s.env.GITHUB_RUN_ATTEMPT = "2"), ["run 1: ci-start.json attempt 1 (expected 2)", "run 2: ci-start.json attempt 1 (expected 2)"])
  assertFails("another workflow run", (s) => (s.run2["ci-end.json"].github.runId = "4700"), "run 2: ci-end.json workflow run 4700 (expected 4747)")
  assertFails("another job name", (s) => (s.run1["ci-start.json"].github.job = "preview-full"), "run 1: ci-start.json job preview-full (expected preview-full-run1)")
  const other = "b".repeat(40)
  assertFails("run2 checked out another commit", (s) => {
    s.run2["ci-start.json"].github.sha = other
    s.run2["ci-start.json"].git.head = other
  }, ["run 2: ci-start.json github.sha", "run 2: ci-start.json HEAD"])
  assertFails("summary head is another commit", (s) => s.run1["out/summary.jsonl"].forEach((r) => (r.head = "bbbbbbb")), "run 1: summary.jsonl row 1 head bbbbbbb is not github.sha")
  assertFails("judge checkout differs", () => {}, "judge: checkout", { checkout: { ...CHECKOUT, head: other } })
  assertFails("judge without attempt", (s) => delete s.env.GITHUB_RUN_ATTEMPT, "judge: GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, or GITHUB_SHA is missing")
})

test("HEAD changes and working tree changes fail", () => {
  assertFails("runs.jsonl dirty", (s) => (s.run2["out/runs.jsonl"][0].dirty = 1), ["run 2: working tree changed (1 entries)", "run 2: runs.jsonl sameHead true, dirty 1"])
  assertFails("runs.jsonl same head false", (s) => (s.run1["out/runs.jsonl"][0].sameHead = false), "run 1: HEAD changed during the run")
  assertFails("runs.jsonl without dirty", (s) => delete s.run1["out/runs.jsonl"][0].dirty, "run 1: runs.jsonl sameHead true, dirty undefined")
  assertFails("dirty at the start", (s) => (s.run1["ci-start.json"].git.dirty = 2), "run 1: ci-start.json working tree changed (2 entries)")
  assertFails("HEAD moved by the end", (s) => (s.run2["ci-end.json"].git.head = "c".repeat(40)), "run 2: ci-end.json HEAD")
})

test("abnormal exits and verdict anomalies fail", () => {
  assertFails("row exit 1", (s) => (s.run1["out/summary.jsonl"][5].exit = 1), "run 1 test:pages: exit 1")
  assertFails("row exit not an integer", (s) => (s.run1["out/summary.jsonl"][0].exit = "0"), "run 1: summary.jsonl row 1 exit is not an integer")
  assertFails("full-run-ci.sh exit 1", (s) => (s.run2["ci-end.json"].runExit = 1), "run 2: full-run-ci.sh exit 1")
  assertFails("full-run-ci.sh exit missing", (s) => (s.run2["ci-end.json"].runExit = null), "run 2: full-run-ci.sh exit missing")
  assertFails("verification step cancelled", (s) => (s.run1["ci-end.json"].runOutcome = "cancelled"), "run 1: verification step outcome cancelled")
  assertFails("run verdict fail", (s) => (s.run2["out/verdict.json"] = { verdict: "fail", reasons: ["run 2 test:pages: exit 1"] }), "run 2: verdict.json is")
  assertFails("verdict pass with reasons", (s) => (s.run2["out/verdict.json"] = { verdict: "pass", reasons: ["x"] }), "run 2: verdict.json is")
  assertFails("verdict pass but the rows fail", (s) => (s.run1["out/summary.jsonl"][6].detail.counts.failed = 1), ["run 1: verdict.json is pass, but summary.jsonl and runs.jsonl do not satisfy the conditions", "run 1 test:components: failed 1"])
})

test("the existing per-row pass conditions apply to all 14 rows", () => {
  const counts = (run, k, change) => (s) => Object.assign(s[`run${run}`]["out/summary.jsonl"][k].detail.counts, change)
  assertFails("failed", counts(2, 4, { failed: 2 }), "run 2 test:patterns: failed 2")
  assertFails("flaky", counts(1, 3, { flaky: 1 }), "run 1 test:ssr: flaky 1")
  assertFails("interrupted", counts(2, 6, { interrupted: 1 }), "run 2 test:components: interrupted 1")
  assertFails("did not run", counts(2, 5, { didNotRun: 4 }), "run 2 test:pages: didNotRun 4")
  assertFails("no passed tests", (s) => (s.run1["out/summary.jsonl"][4].detail.counts = {}), "run 1 test:patterns: no passed tests in the summary")
  assertFails("vite reload", (s) => (s.run2["out/summary.jsonl"][6].detail.vite.pageReload = 1), "run 2 test:components: vite pageReload 1")
  assertFails("unexplained page errors", (s) => (s.run1["out/summary.jsonl"][5].detail.pageErrors.unexplained = 1), "run 1 test:pages: unexplained page errors 1")
  assertFails("product console errors", (s) => (s.run2["out/summary.jsonl"][3].detail.pageErrors.consoleProduct = 3), "run 2 test:ssr: product console errors 3")
  assertFails("anomaly", (s) => (s.run1["out/summary.jsonl"][6].detail.anomalies.portInUse = 1), "run 1 test:components: portInUse 1")
})

test("fixed versions and settings must match between the runs and the checkout", () => {
  assertFails("Playwright version", (s) => (s.run2["out/env.json"].playwright = "1.66.0"), "runs differ in env.json playwright")
  assertFails("WebKit version", (s) => (s.run1["out/env.json"].browsers.webkit = "27.3"), "runs differ in env.json browsers.webkit")
  assertFails("browser not launched", (s) => (s.run1["out/env.json"].browsers.chromium = "error: missing"), "run 1: env.json browsers.chromium is not recorded")
  assertFails("workers", (s) => (s.run2["out/env.json"].workers = 2), ["run 2: env.json workers 2 (expected 3)", "runs differ in env.json workers"])
  assertFails("port", (s) => (s.run1["out/env.json"].port = 5490), "run 1: env.json port 5490 (expected 5489)")
  assertFails("Node not from .node-version", (s) => {
    s.run1["out/env.json"].node = "v24.0.0"
    s.run2["out/env.json"].node = "v24.0.0"
  }, "run 1: env.json node v24.0.0 (expected v26.14.0 from .node-version)")
  assertFails("lockfile differs", (s) => (s.run2["ci-start.json"].files["package-lock.json"] = "f".repeat(64)), "run 2: ci-start.json package-lock.json differs from the judged checkout")
  assertFails("Playwright config differs", (s) => (s.run1["ci-end.json"].files["preview/playwright.config.ts"] = "f".repeat(64)), "run 1: ci-end.json preview/playwright.config.ts differs from the judged checkout")
})

test("job records report a wrong job, another commit, and a changed working tree", () => {
  const base = { github: { runId: "1", runAttempt: "1", sha: SHA, job: "preview-full-run1" }, git: { head: SHA, dirty: 0 } }
  assert.deepEqual(recordProblems(base, 1), [])
  assert.ok(recordProblems(base, 2).some((p) => p.includes("is not preview-full-run2")))
  assert.ok(recordProblems({ ...base, git: { head: "b".repeat(40), dirty: 0 } }, 1).some((p) => p.includes("differs from github.sha")))
  assert.ok(recordProblems({ ...base, git: { head: SHA, dirty: 3 } }, 1).some((p) => p.includes("working tree changed (3 entries)")))
  assert.ok(recordProblems({ ...base, github: { ...base.github, runAttempt: null } }, 1).some((p) => p.includes("GITHUB_RUN_ATTEMPT is missing")))
  assert.equal(dirtyCount("?? node_modules\n M package.json\n?? x\n"), 2)
  assert.equal(dirtyCount(""), 0)
})

test("the judge command writes a failing verdict when the artifacts are missing, also through a symlinked path", () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-full-judge-cli-"))
  try {
    // 直接のパスと、symlink を含むパス（判定を書かずに終了コード 0 で終わらないこと）
    symlinkSync(here, join(dir, "quality-link"))
    for (const script of [join(here, "preview-full-ci.mjs"), join(dir, "quality-link", "preview-full-ci.mjs")]) {
      const target = mkdtempSync(join(dir, "judge-"))
      const result = spawnSync(process.execPath, [script, "judge", target], { env: { PATH: process.env.PATH, ...ENV }, encoding: "utf8" })
      assert.equal(result.status, 1, script)
      const verdict = JSON.parse(readFileSync(join(target, "verdict.json"), "utf8"))
      assert.equal(verdict.verdict, "fail")
      assert.ok(verdict.reasons.some((r) => r.includes("artifact preview-full-4747-1-run1 is missing")))
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("the start command records the job and fails for another job", () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-full-start-"))
  try {
    const result = spawnSync(process.execPath, [join(here, "preview-full-ci.mjs"), "start", dir, "2"], { env: { PATH: process.env.PATH, GITHUB_RUN_ID: "1", GITHUB_RUN_ATTEMPT: "1", GITHUB_SHA: SHA, GITHUB_JOB: "preview-full-run1" }, encoding: "utf8" })
    assert.equal(result.status, 1)
    const record = JSON.parse(readFileSync(join(dir, "ci-start.json"), "utf8"))
    assert.equal(record.runIndex, 2)
    assert.ok(record.problems.some((p) => p.includes("is not preview-full-run2")))
    assert.equal(Object.keys(record.files).length, FINGERPRINT_FILES.length)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
