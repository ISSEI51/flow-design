/**
 * Quality の全件の検品（preview-full）を、GitHub Actions で 1 回実行するときの、記録と判定。
 *
 * CI の preview-full-run1 が 7 段階を 1 回実行する（scripts/verify/full-run-ci.sh）。最後の job（表示名 preview-full）が、
 * 同じ workflow の実行と試行（attempt）の証拠を判定する。ローカルの正式な検品は、引き続き full-pair.sh である。
 *
 * 使い方:
 *   node scripts/quality/preview-full-ci.mjs start <証拠のディレクトリ> <回の番号>
 *     各回の job で、検品の前に <証拠>/ci-start.json を書く。HEAD が github.sha と異なるか、作業ツリーに変更があれば、
 *     記録した後に終了コード 1 で終わる。
 *   node scripts/quality/preview-full-ci.mjs end <証拠のディレクトリ> <回の番号>
 *     各回の job で、検品の後に（失敗しても）<証拠>/ci-end.json を書く。full-run-ci.sh の終了コード（<証拠>/run-exit-code）と
 *     検品の step の結果（環境変数 RUN_OUTCOME）を記録する。HEAD か作業ツリーが変わっていれば、終了コード 1。
 *   node scripts/quality/preview-full-ci.mjs judge <判定のディレクトリ>
 *     最後の job で、<判定>/run1（現在の run_id と attempt の名前で取得した artifact）を判定し、
 *     <判定>/verdict.json を書く。fail の場合は終了コード 1。needs の結果は環境変数 NEEDS_JSON（toJSON(needs)）で受け取る。
 *
 * 判定（すべてを満たす場合だけ pass。どれかの記録が欠けているか、読めない場合も fail）:
 *   - needs の plan、static、preview-full-run1 の結果がすべて success。
 *   - artifact に、ci-start.json、ci-end.json、out/summary.jsonl、out/runs.jsonl、out/env.json、out/verdict.json、
 *     out/events.log と 7 段階のログがある。
 *     JSON のファイルと JSON Lines の各行は、オブジェクトである（null、false、0、文字列、配列は記録の欠落として扱う）。
 *   - summary.jsonl の各行の detail が、summarize-log.mjs の出力の形（DETAIL_SCHEMA。counts、pageErrors、pointerGuard、vite、
 *     anomalies のキーと、0 以上の整数の値）である。欠けた件数や型の違う件数を、0 件として合格にしない。
 *   - 各回の記録の run_id、attempt、github.sha、job、回の番号が、判定の job と一致する（前の attempt の記録を混ぜない）。
 *   - 各回の開始と終了で、HEAD が github.sha と同じで、作業ツリーに変更がない。full-run-ci.sh の終了コードが 0。
 *   - 各回の summary.jsonl が、STEPS（scripts/verify/full-common.sh）と同じ順序の 7 行で、run がその回の番号である。
 *     runs.jsonl はその回の 1 行（sameHead が true、dirty が 0）。各回の verdict.json が pass で、行の内容と矛盾しない。
 *   - 1 回の 7 行が、ローカルの full-pair.sh と同じ行ごとの条件（scripts/verify/verdict.mjs の verdictReasons）を満たす。
 *   - 固定した版と設定（Node、npm、Vite、Playwright、Chromium、WebKit、ワーカー 3、ポート 5489、lockfile と設定のファイルの
 *     SHA-256）が、記録の開始と終了、判定の job の checkout で一致する。
 * 記録だけ（不合格の条件にしない）: runner の image の版、kernel、CPU の数、時刻、証拠のファイルの数。
 * ホストや CPU の負荷が同じだったことは示さない。
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { verdictReasons } from "../verify/verdict.mjs"
import { currentApprovals, failureInventory, reviewProblems } from "./preview-failure-review.mjs"
import { verifiedArtifact } from "./github-artifact.mjs"

export const RUN_JOBS = { 1: "preview-full-run1" }
export const NEEDED_JOBS = ["plan", "static", RUN_JOBS[1]]
// workers：1 台で全 project を順に実行する全件の検品（scripts/verify/full-common.sh の WORKERS=3）が env.json に書く値。
// CI の並列 lane の workers ではない。lane の workers は LANES（scripts/quality/parallel-selection.mjs）だけで決まり、
// scripts/quality/parallel-full-ci.mjs が lane ごとに確かめる（ssr 3、WebKit と Chromium の lane 2）。
export const FIXED = { workers: 3, port: 5489 }
const fullSha = /^[a-f0-9]{40}$/
/** 記録の開始と終了、判定の job の checkout で同じでなければならないファイル */
export const FINGERPRINT_FILES = [
  "package-lock.json",
  "package.json",
  ".node-version",
  "preview/playwright.config.ts",
  "scripts/verify/full-pair.sh",
  "scripts/verify/full-common.sh",
  "scripts/verify/full-run-ci.sh",
  "scripts/verify/verdict.mjs",
  "scripts/verify/summarize-log.mjs",
  "scripts/verify/lock.pl",
  "scripts/quality/preview-full-ci.mjs",
  "scripts/quality/preview-failure-review.mjs",
  "scripts/quality/github-artifact.mjs",
  ".github/workflows/quality.yml",
]
/** 記録だけにする実行環境の値 */
const RECORD_KEYS = ["runner.imageOS", "runner.imageVersion", "system.kernel", "system.cpus", "system.osRelease.prettyName"]

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const pick = (value, path) => path.split(".").reduce((v, k) => (v == null ? undefined : v[k]), value)
const git = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8" })
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value)
const isCount = (value) => Number.isInteger(value) && value >= 0

/**
 * summary.jsonl の各行の detail の形。scripts/verify/summarize-log.mjs がすべての段階に出力するキーと、0 以上の整数の値。
 * counts は Playwright の集計行があった項目だけを持つ（Playwright でない段階は空）。unparsed は読めない記録の行があった場合だけ。
 * 判定の条件（verdict.mjs の verdictReasons）は変えない。値が欠けた行や型の違う行を、0 件として合格にしないための確認である。
 */
export const DETAIL_SCHEMA = {
  counts: { required: [], optional: ["passed", "failed", "flaky", "skipped", "interrupted", "didNotRun"] },
  pageErrors: { required: ["reports", "unexplained", "consoleProduct", "environment", "resizeObserver", "consoleEnvironment"], optional: ["unparsed"] },
  pointerGuard: { required: ["retried", "delivered", "unverified"], optional: ["unparsed"] },
  vite: { required: ["hmrUpdate", "pageReload", "depsOptimized"], optional: [] },
  anomalies: { required: ["v8Fatal", "sigabrt", "connectionRefused", "portInUse"], optional: [] },
}

/** detail が DETAIL_SCHEMA と一致しない理由を返す（空なら一致） */
export function detailProblems(detail) {
  if (!isObject(detail)) return [`detail is ${JSON.stringify(detail) ?? "missing"} (expected an object)`]
  const problems = []
  for (const key of Object.keys(detail)) if (!Object.hasOwn(DETAIL_SCHEMA, key)) problems.push(`detail has an unexpected key ${key}`)
  for (const [group, { required, optional }] of Object.entries(DETAIL_SCHEMA)) {
    const value = detail[group]
    if (!isObject(value)) {
      problems.push(`detail.${group} is ${JSON.stringify(value) ?? "missing"} (expected an object)`)
      continue
    }
    for (const key of required) if (!Object.hasOwn(value, key)) problems.push(`detail.${group}.${key} is missing`)
    for (const [key, v] of Object.entries(value)) {
      if (!required.includes(key) && !optional.includes(key)) problems.push(`detail.${group} has an unexpected key ${key}`)
      else if (!isCount(v)) problems.push(`detail.${group}.${key} is ${JSON.stringify(v)} (expected an integer of 0 or more)`)
    }
  }
  return problems
}

/** scripts/verify/full-common.sh の STEPS（ローカルと CI の 1 回分の段階）を読む */
export function readSteps(repo = root) {
  const text = readFileSync(join(repo, "scripts/verify/full-common.sh"), "utf8")
  const m = /^STEPS="([^"]+)"$/m.exec(text)
  if (!m) throw new Error("STEPS is not defined in scripts/verify/full-common.sh")
  return m[1].split(/\s+/).filter(Boolean)
}

/** full-common.sh の dirty() と同じ数え方（git status --porcelain の行のうち、"?? node_modules" を除く） */
export function dirtyCount(statusText) {
  return statusText.split("\n").filter((line) => line && line !== "?? node_modules").length
}

export function fileHashes(repo = root) {
  const out = {}
  for (const file of FINGERPRINT_FILES) {
    try {
      out[file] = sha256(readFileSync(join(repo, file)))
    } catch {
      out[file] = null
    }
  }
  return out
}

function osRelease() {
  try {
    const text = readFileSync("/etc/os-release", "utf8")
    const get = (key) => new RegExp(`^${key}="?([^"\\n]*)"?$`, "m").exec(text)?.[1] ?? null
    return { id: get("ID"), versionId: get("VERSION_ID"), prettyName: get("PRETTY_NAME") }
  } catch {
    return null
  }
}

function npmVersion() {
  try {
    return execFileSync("npm", ["-v"], { encoding: "utf8" }).trim()
  } catch {
    return null
  }
}

/** npm ci で導入した Playwright の配布メタデータから、Linux の headless 実行で使う browserVersion を読む。 */
export function browserVersionsFromMetadata(lock, packages, metadata) {
  const names = ["@playwright/test", "playwright", "playwright-core"]
  const locked = names.map((name) => lock?.packages?.[`node_modules/${name}`]?.version)
  if (locked.some((version) => typeof version !== "string" || !version) || new Set(locked).size !== 1) {
    throw new Error("lockfile Playwright package versions are missing or inconsistent")
  }
  for (const [index, name] of names.entries()) {
    if (packages?.[name]?.version !== locked[index]) throw new Error(`${name} installed version differs from the lockfile`)
  }
  if (!isObject(metadata) || !Array.isArray(metadata.browsers)) throw new Error("playwright-core/browsers.json is invalid")
  const browser = (name) => {
    const matches = metadata.browsers.filter((entry) => isObject(entry) && entry.name === name)
    if (matches.length !== 1 || matches[0].installByDefault !== true ||
        typeof matches[0].revision !== "string" || !/^[0-9]+$/.test(matches[0].revision) ||
        typeof matches[0].browserVersion !== "string" || !/^[0-9]+(?:\.[0-9]+)+$/.test(matches[0].browserVersion)) {
      throw new Error(`playwright-core/browsers.json has no valid ${name} browserVersion`)
    }
    return matches[0]
  }
  const chromium = browser("chromium-headless-shell")
  const chromeForTesting = browser("chromium")
  if (chromium.browserVersion !== chromeForTesting.browserVersion) throw new Error("Playwright Chromium browserVersions disagree")
  const webkit = browser("webkit")
  if (webkit.revisionOverrides !== undefined && (!isObject(webkit.revisionOverrides) ||
      Object.values(webkit.revisionOverrides).some((revision) => typeof revision !== "string" || !/^[0-9]+$/.test(revision)))) {
    throw new Error("Playwright WebKit revisionOverrides is invalid")
  }
  if (Object.keys(webkit.revisionOverrides ?? {}).some((key) => key.startsWith("ubuntu24.04"))) {
    throw new Error("Playwright WebKit has an unverified Ubuntu 24.04 revision override")
  }
  return { chromium: chromium.browserVersion, webkit: webkit.browserVersion }
}

/** 各回の job の記録（開始か終了） */
export function jobRecord({ repo = root, env, phase, runIndex }) {
  return {
    schema: 1,
    phase,
    runIndex,
    time: new Date().toISOString(),
    github: {
      runId: env.GITHUB_RUN_ID ?? null,
      runAttempt: env.GITHUB_RUN_ATTEMPT ?? null,
      sha: env.GITHUB_SHA ?? null,
      job: env.GITHUB_JOB ?? null,
      workflowRef: env.GITHUB_WORKFLOW_REF ?? null,
      eventName: env.GITHUB_EVENT_NAME ?? null,
      ref: env.GITHUB_REF ?? null,
      repository: env.GITHUB_REPOSITORY ?? null,
    },
    runner: {
      imageOS: env.ImageOS ?? null,
      imageVersion: env.ImageVersion ?? null,
      os: env.RUNNER_OS ?? null,
      arch: env.RUNNER_ARCH ?? null,
      name: env.RUNNER_NAME ?? null,
      environment: env.RUNNER_ENVIRONMENT ?? null,
    },
    system: { platform: process.platform, arch: process.arch, kernel: os.release(), cpus: os.cpus().length, osRelease: osRelease() },
    tools: { node: process.version, npm: npmVersion() },
    files: fileHashes(repo),
    git: { head: git(repo, ["rev-parse", "HEAD"]).trim(), dirty: dirtyCount(git(repo, ["status", "--porcelain"])) },
  }
}

/** 記録した job が、指定した回の job で、checkout が github.sha のままで、作業ツリーに変更がないか */
export function recordProblems(record, runIndex) {
  const problems = []
  if (!RUN_JOBS[runIndex]) problems.push(`run index must be 1: ${runIndex}`)
  if (!record.github.runId || !record.github.runAttempt) problems.push("GITHUB_RUN_ID or GITHUB_RUN_ATTEMPT is missing")
  if (!/^[0-9a-f]{40}$/.test(record.github.sha ?? "")) problems.push(`GITHUB_SHA is not a full commit SHA: ${record.github.sha}`)
  if (record.github.job !== RUN_JOBS[runIndex]) problems.push(`job ${record.github.job} is not ${RUN_JOBS[runIndex]}`)
  if (record.git.head !== record.github.sha) problems.push(`HEAD ${record.git.head} differs from github.sha ${record.github.sha}`)
  if (record.git.dirty !== 0) problems.push(`working tree changed (${record.git.dirty} entries)`)
  return problems
}

function readText(file) {
  return existsSync(file) && statSync(file).isFile() ? readFileSync(file, "utf8") : null
}

function countFiles(dir) {
  if (!existsSync(dir)) return 0
  let n = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) n += entry.isDirectory() ? countFiles(join(dir, entry.name)) : 1
  return n
}

/** 1 回分の artifact を読み、その回だけで分かる不合格の理由と、判定に使う値を返す */
function readRun({ base, runIndex: i, steps, env, checkout, evaluated = false }) {
  const problems = []
  const where = (message) => `run ${i}: ${message}`
  const sha = env.GITHUB_SHA
  if (!existsSync(base) || countFiles(base) === 0) {
    problems.push(where(`artifact preview-full-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}-run${i} is missing or empty`))
    return { problems }
  }
  const readJson = (rel) => {
    const text = readText(join(base, rel))
    if (text === null) return problems.push(where(`${rel} is missing`)), null
    let value
    try {
      value = JSON.parse(text)
    } catch {
      return problems.push(where(`${rel} is not valid JSON`)), null
    }
    // JSON として正しくても、オブジェクトでない値（null、false、0、文字列、配列）は記録として扱わない
    if (!isObject(value)) return problems.push(where(`${rel} is not a JSON object`)), null
    return value
  }
  const readLines = (rel) => {
    const text = readText(join(base, rel))
    if (text === null) return problems.push(where(`${rel} is missing`)), null
    if (!text.trim()) return problems.push(where(`${rel} is empty`)), null
    const rows = []
    for (const [k, line] of text.trim().split("\n").entries()) {
      try {
        const row = JSON.parse(line)
        if (!isObject(row)) throw new Error("not an object")
        rows.push(row)
      } catch {
        problems.push(where(`${rel} line ${k + 1} is not a JSON object`))
        return null
      }
    }
    return rows
  }
  const start = readJson("ci-start.json")
  const end = readJson("ci-end.json")
  const summary = readLines("out/summary.jsonl")
  const runs = readLines("out/runs.jsonl")
  const envJson = readJson("out/env.json")
  const verdict = readJson("out/verdict.json")

  // job の記録：同じ workflow の実行と attempt、同じ SHA、回の番号、開始と終了の HEAD と作業ツリー
  for (const [name, record, phase] of [["ci-start.json", start, "start"], ["ci-end.json", end, "end"]]) {
    if (!record) continue
    if (record.schema !== 1 || record.phase !== phase) problems.push(where(`${name} has an unexpected schema or phase`))
    if (!Array.isArray(record.problems) || record.problems.length !== 0) problems.push(where(`${name} recorded verification problems`))
    if (record.runIndex !== i) problems.push(where(`${name} run index ${record.runIndex} (expected ${i})`))
    if (pick(record, "github.job") !== RUN_JOBS[i]) problems.push(where(`${name} job ${pick(record, "github.job")} (expected ${RUN_JOBS[i]})`))
    if (pick(record, "github.runId") !== env.GITHUB_RUN_ID) problems.push(where(`${name} workflow run ${pick(record, "github.runId")} (expected ${env.GITHUB_RUN_ID})`))
    if (pick(record, "github.runAttempt") !== env.GITHUB_RUN_ATTEMPT) problems.push(where(`${name} attempt ${pick(record, "github.runAttempt")} (expected ${env.GITHUB_RUN_ATTEMPT})`))
    if (pick(record, "github.sha") !== sha) problems.push(where(`${name} github.sha ${pick(record, "github.sha")} (expected ${sha})`))
    for (const [key, expected] of [["workflowRef", env.GITHUB_WORKFLOW_REF], ["eventName", env.GITHUB_EVENT_NAME], ["ref", env.GITHUB_REF], ["repository", env.GITHUB_REPOSITORY]]) {
      if (!expected || pick(record, `github.${key}`) !== expected) problems.push(where(`${name} ${key} ${pick(record, `github.${key}`)} (expected ${expected ?? "a recorded value"})`))
    }
    if (pick(record, "git.head") !== sha) problems.push(where(`${name} HEAD ${pick(record, "git.head")} (expected ${sha})`))
    if (pick(record, "git.dirty") !== 0) problems.push(where(`${name} working tree changed (${pick(record, "git.dirty")} entries)`))
    if (pick(record, "runner.os") !== "Linux" || pick(record, "runner.arch") !== "X64" ||
        pick(record, "system.platform") !== "linux" || pick(record, "system.arch") !== "x64" ||
        pick(record, "system.osRelease.id") !== "ubuntu" || pick(record, "system.osRelease.versionId") !== "24.04") {
      problems.push(where(`${name} did not run on ubuntu-24.04 x64`))
    }
    for (const file of FINGERPRINT_FILES) {
      if (pick(record, "files")?.[file] !== checkout.files[file] || !checkout.files[file]) problems.push(where(`${name} ${file} differs from the judged checkout`))
    }
  }
  if (end) {
    if (end.runExit !== (evaluated ? 1 : 0)) problems.push(where(`full-run-ci.sh exit ${end.runExit ?? "missing"}`))
    if (end.runOutcome !== (evaluated ? "failure" : "success")) problems.push(where(`verification step outcome ${end.runOutcome ?? "missing"}`))
  }

  // summary.jsonl：STEPS と同じ順序の 7 行。run はこの回の番号、head は github.sha
  if (summary) {
    if (summary.length !== steps.length) problems.push(where(`summary.jsonl has ${summary.length} rows (expected ${steps.length})`))
    summary.forEach((row, k) => {
      const at = `summary.jsonl row ${k + 1}`
      if (row.run !== i) problems.push(where(`${at} run ${row.run} (expected ${i})`))
      if (row.step !== steps[k]) problems.push(where(`${at} step ${row.step} (expected ${steps[k] ?? "no row"})`))
      if (!Number.isInteger(row.exit)) problems.push(where(`${at} exit is not an integer`))
      if (typeof row.started !== "string" || !row.started || typeof row.ended !== "string" || !row.ended || !isCount(row.seconds)) problems.push(where(`${at} timing evidence is missing or invalid`))
      if (typeof row.head !== "string" || row.head.length < 7 || !sha?.startsWith(row.head)) problems.push(where(`${at} head ${row.head} is not github.sha`))
      // detail は summarize-log.mjs の出力の形で、判定に使う件数がすべて 0 以上の整数であること
      if (row.detail === undefined) problems.push(where(`${at} has no detail`))
      else for (const p of detailProblems(row.detail)) problems.push(where(`${at} ${p}`))
    })
  }
  // runs.jsonl：この回の 1 行
  if (runs) {
    if (runs.length !== 1) problems.push(where(`runs.jsonl has ${runs.length} rows (expected 1)`))
    for (const r of runs) {
      if (r.run !== i) problems.push(where(`runs.jsonl run ${r.run} (expected ${i})`))
      if (r.sameHead !== true || r.dirty !== 0) problems.push(where(`runs.jsonl sameHead ${r.sameHead}, dirty ${r.dirty} (expected true, 0)`))
    }
  }
  // 生の verdict.json は変更しない。評価経路でも fail と全理由の一致が必須。
  if (verdict) {
    if (!evaluated && (verdict.verdict !== "pass" || !Array.isArray(verdict.reasons) || verdict.reasons.length !== 0)) problems.push(where(`verdict.json is ${JSON.stringify(verdict)} (expected pass with no reasons)`))
    else if (summary && runs) {
      let recomputed
      try {
        recomputed = verdictReasons(summary, runs, steps.length)
      } catch (error) {
        recomputed = [String(error?.message ?? error)]
      }
      if (evaluated && (verdict.verdict !== "fail" || !Array.isArray(verdict.reasons) || JSON.stringify(verdict.reasons) !== JSON.stringify(recomputed) || !recomputed.length)) problems.push(where("verdict.json does not match the raw failed run"))
      if (!evaluated && recomputed.length) problems.push(where("verdict.json is pass, but summary.jsonl and runs.jsonl do not satisfy the conditions"))
    }
  }
  // env.json：固定した版と設定
  if (envJson) {
    if (envJson.arch !== "x64") problems.push(where(`env.json arch ${envJson.arch} (expected x64)`))
    if (envJson.workers !== FIXED.workers) problems.push(where(`env.json workers ${envJson.workers} (expected ${FIXED.workers})`))
    if (envJson.port !== FIXED.port) problems.push(where(`env.json port ${envJson.port} (expected ${FIXED.port})`))
    if (envJson.node !== `v${checkout.nodeVersion}`) problems.push(where(`env.json node ${envJson.node} (expected v${checkout.nodeVersion} from .node-version)`))
    for (const key of ["npm", "vite", "playwright", "browsers.chromium", "browsers.webkit"]) {
      const value = pick(envJson, key)
      if (typeof value !== "string" || !value || value.startsWith("error")) problems.push(where(`env.json ${key} is not recorded`))
    }
    for (const [name, record] of [["ci-start.json", start], ["ci-end.json", end]]) {
      if (record && pick(record, "tools.node") !== envJson.node) problems.push(where(`${name} node ${pick(record, "tools.node")} differs from env.json node ${envJson.node}`))
      if (record && pick(record, "tools.npm") !== envJson.npm) problems.push(where(`${name} npm ${pick(record, "tools.npm")} differs from env.json npm ${envJson.npm}`))
    }
    for (const [key, packageName] of [["vite", "vite"], ["playwright", "@playwright/test"]]) {
      const expected = checkout.packages?.[packageName]
      if (!expected || envJson[key] !== expected) problems.push(where(`env.json ${key} ${envJson[key]} (expected ${expected ?? "a locked version"})`))
    }
    for (const key of ["chromium", "webkit"]) {
      const expected = checkout.browserVersions?.[key]
      const actual = envJson.browsers?.[key]
      if (!expected || actual !== expected) problems.push(where(`env.json browsers.${key} ${actual} (expected ${expected ?? "a verified Playwright browserVersion"})`))
    }
  }

  for (const rel of ["out/events.log", ...steps.map((step) => `out/run${i}-${step.replace(/:/g, "_")}.log`)]) {
    const contents = readText(join(base, rel))
    if (contents === null || !contents.trim()) problems.push(where(`${rel} is missing or empty`))
  }

  const record = {
    artifactFiles: countFiles(base),
    eventsLog: readText(join(base, "out/events.log")) !== null,
    stepLogs: steps.filter((step) => readText(join(base, `out/run${i}-${step.replace(/:/g, "_")}.log`)) !== null).length,
    startedAt: start?.time ?? null,
    endedAt: end?.time ?? null,
    firstStepStarted: summary?.[0]?.started ?? null,
    lastStepEnded: summary?.at(-1)?.ended ?? null,
  }
  for (const key of RECORD_KEYS) record[key] = pick(start, key) ?? null
  return { problems, start, end, summary, runs, envJson, verdict, record }
}

/** 最後の job の判定。checkout は判定の job の checkout（head、files、nodeVersion、steps） */
export function judge({ dir, env, checkout }) {
  const reasons = []
  const steps = checkout.steps
  const sha = env.GITHUB_SHA
  if (!env.GITHUB_RUN_ID || !env.GITHUB_RUN_ATTEMPT || !/^[0-9a-f]{40}$/.test(sha ?? "")) reasons.push("judge: GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, or GITHUB_SHA is missing")
  if (checkout.head !== sha) reasons.push(`judge: checkout ${checkout.head} differs from github.sha ${sha}`)
  if (checkout.dirty !== 0) reasons.push(`judge: working tree changed (${checkout.dirty ?? "missing"} entries)`)
  if (steps.length !== 7) reasons.push(`judge: STEPS has ${steps.length} steps (expected 7)`)

  // needs：plan、static、検品 job がすべて success（failure、cancelled、skipped、値なしは fail）
  // NEEDS_JSON は JSON のオブジェクトであること
  let needs
  try {
    needs = JSON.parse(env.NEEDS_JSON ?? "")
  } catch {
    reasons.push("needs: NEEDS_JSON is missing or not valid JSON")
  }
  if (needs !== undefined && !isObject(needs)) reasons.push(`needs: NEEDS_JSON is ${JSON.stringify(needs)} (expected a JSON object)`)
  for (const job of NEEDED_JOBS) {
    const result = isObject(needs) && isObject(needs[job]) ? needs[job].result : undefined
    if (result !== "success") reasons.push(`needs ${job}: ${result ?? "missing"} (expected success)`)
  }

  const run = readRun({ base: join(dir, "run1"), runIndex: 1, steps, env, checkout })
  reasons.push(...run.problems)

  // 1 回の 7 行を、ローカルの full-pair.sh と同じ行ごとの条件で判定する
  const lines = run.summary ?? []
  const runLines = run.runs ?? []
  try {
    reasons.push(...verdictReasons(lines, runLines, steps.length))
  } catch (error) {
    reasons.push(`summary could not be judged: ${error?.message ?? error}`)
  }

  return {
    verdict: reasons.length ? "fail" : "pass",
    reasons,
    runId: env.GITHUB_RUN_ID ?? null,
    runAttempt: env.GITHUB_RUN_ATTEMPT ?? null,
    sha: sha ?? null,
    tree: checkout.tree ?? null,
    steps,
    records: { run1: run.record ?? null },
  }
}

/** GitHub records a PR's head on runs, jobs and artifacts, while checkout uses the tested merge commit. */
export async function artifactHeadForCheckout({ env, checkout, get }) {
  return (await checkoutIdentity({ env, checkout, get })).metadataSha
}

/**
 * The identity of the judged checkout. metadataSha is the SHA GitHub records on the run, its jobs and its artifacts:
 * the PR head for a pull_request run and github.sha for a main push. pullRequestMerge is null for a main push. For a
 * pull_request run it records the tested merge commit (github.sha), its tree, its first parent (the tested base), its
 * second parent (the PR head), the PR's base.sha when the judge reads it (prBase; GitHub computes the run's pull_requests
 * when it is read, so this is not necessarily the base of the event), and the PR's merge_commit_sha when the judge reads
 * it. superseded is true when the judge cannot confirm that the tested merge commit is the PR's current one: the PR's
 * merge_commit_sha differs, or it is null (GitHub cannot merge the PR, or is still computing the merge commit).
 *
 * GitHub creates a new merge commit for an open PR when its base branch moves, and a re-run keeps the run's github.sha.
 * The run's merge commit is therefore accepted although the PR's current merge_commit_sha differs (superseded: true;
 * merge_commit_sha is null when GitHub cannot merge the PR), when every other check passes: it is a merge commit whose
 * second parent is the PR head of the run, whose tree is the checkout tree, and whose first parent is the PR base or a
 * descendant of it and in the base branch (requireBaseBranchParent). A PR head that moved after the run started is
 * rejected.
 */
export async function checkoutIdentity({ env, checkout, get }) {
  const runId = Number(env.GITHUB_RUN_ID)
  const attempt = Number(env.GITHUB_RUN_ATTEMPT)
  if (env.GITHUB_REPOSITORY !== "ISSEI51/flow-design" || !Number.isSafeInteger(runId) || runId < 1 ||
      !Number.isSafeInteger(attempt) || attempt < 1 || !fullSha.test(env.GITHUB_SHA ?? "") ||
      checkout.head !== env.GITHUB_SHA || !fullSha.test(checkout.tree ?? "") || checkout.dirty !== 0) {
    throw new Error("judge checkout identity is invalid")
  }
  const run = await get(`/actions/runs/${runId}/attempts/${attempt}`)
  if (run?.id !== runId || run.run_attempt !== attempt || run.repository?.full_name !== env.GITHUB_REPOSITORY ||
      run.event !== env.GITHUB_EVENT_NAME || !fullSha.test(run.head_sha ?? "")) {
    throw new Error("GitHub run identity differs from this attempt")
  }
  if (env.GITHUB_EVENT_NAME === "push") {
    if (env.GITHUB_REF !== "refs/heads/main" || run.head_sha !== env.GITHUB_SHA) throw new Error("main run HEAD differs from checkout")
    return { metadataSha: run.head_sha, pullRequestMerge: null }
  }
  const number = /^refs\/pull\/([1-9][0-9]*)\/merge$/.exec(env.GITHUB_REF ?? "")?.[1]
  if (env.GITHUB_EVENT_NAME !== "pull_request" || !number) throw new Error("unsupported PR run ref")
  const linked = run.pull_requests
  if (!Array.isArray(linked) || linked.length !== 1 || linked[0]?.number !== Number(number) ||
      linked[0]?.head?.sha !== run.head_sha || linked[0]?.head?.repo?.url !== `https://api.github.com/repos/${env.GITHUB_REPOSITORY}` ||
      linked[0]?.base?.repo?.url !== `https://api.github.com/repos/${env.GITHUB_REPOSITORY}` ||
      !fullSha.test(linked[0]?.base?.sha ?? "")) throw new Error("GitHub run does not identify this PR head and base")
  const [pull, merge] = await Promise.all([get(`/pulls/${number}`), get(`/commits/${env.GITHUB_SHA}`)])
  if (pull?.number !== Number(number) || pull?.state !== "open" || pull?.base?.sha !== linked[0].base.sha ||
      pull.head?.repo?.full_name !== env.GITHUB_REPOSITORY || pull.base.repo?.full_name !== env.GITHUB_REPOSITORY)
    throw new Error(`PR #${number} is not open in this repository with the run's base ${linked[0].base.sha}`)
  if (pull.head?.sha !== run.head_sha) throw new Error(`PR head ${pull.head?.sha ?? null} is not the run's head ${run.head_sha}: the PR head moved after the run started`)
  const parents = Array.isArray(merge?.parents) ? merge.parents.map((parent) => parent?.sha) : []
  if (merge?.sha !== env.GITHUB_SHA || parents.length !== 2 || !fullSha.test(parents[0] ?? ""))
    throw new Error(`github.sha ${env.GITHUB_SHA} is not a merge commit with two parents on GitHub`)
  if (parents[1] !== pull.head.sha) throw new Error(`PR merge commit ${env.GITHUB_SHA} second parent ${parents[1] ?? null} is not the PR head ${pull.head.sha}`)
  if (merge.commit?.tree?.sha !== checkout.tree)
    throw new Error(`PR merge commit ${env.GITHUB_SHA} tree ${merge.commit?.tree?.sha ?? null} differs from the checkout tree ${checkout.tree}`)
  await requireBaseBranchParent({ get, ref: pull.base.ref, prBase: pull.base.sha, parent: parents[0] })
  const current = fullSha.test(pull.merge_commit_sha ?? "") ? pull.merge_commit_sha : null
  return { metadataSha: run.head_sha, pullRequestMerge: { mergeCommit: env.GITHUB_SHA, tree: checkout.tree, testedBase: parents[0],
    head: parents[1], prBase: pull.base.sha, currentMergeCommit: current, superseded: current !== env.GITHUB_SHA } }
}

// A branch name whose /-separated parts are safe to place in an API path; other names are rejected.
const branchName = /^(?!.*\.\.)[A-Za-z0-9_-][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/

/**
 * The first parent of the PR merge commit is the base branch commit GitHub merged the PR head into. It is not
 * compared with pull.base.sha, which can remain an older tip after the base branch moved (run 48326783209
 * reported 09aac78 while its merge commit 7d290b8 was made on 1a28c90). The parent must be on the base branch
 * instead: pull.base.sha is its ancestor or itself, and it is an ancestor of the branch's current tip or the tip.
 */
async function requireBaseBranchParent({ get, ref, prBase, parent }) {
  if (typeof ref !== "string" || !branchName.test(ref)) throw new Error(`PR base ref ${JSON.stringify(ref ?? null)} is not a supported branch name`)
  const branch = await get(`/git/ref/heads/${ref.split("/").map(encodeURIComponent).join("/")}`)
  const tip = branch?.object?.sha
  if (branch?.ref !== `refs/heads/${ref}` || branch.object?.type !== "commit" || !fullSha.test(tip ?? ""))
    throw new Error(`base branch ${ref} has no commit tip`)
  // GET /compare/{older}...{newer}: behind_by 0 and merge base {older} mean that {older} is an ancestor of {newer} or equal to it.
  const reaches = async (older, newer) => {
    const comparison = await get(`/compare/${older}...${newer}?per_page=1`)
    return comparison?.base_commit?.sha === older && comparison.merge_base_commit?.sha === older &&
      comparison.behind_by === 0 && ["ahead", "identical"].includes(comparison.status)
  }
  const [fromPrBase, toTip] = await Promise.all([reaches(prBase, parent), reaches(parent, tip)])
  if (!fromPrBase) throw new Error(`PR merge first parent ${parent} is not the PR base ${prBase} or a descendant of it`)
  if (!toTip) throw new Error(`PR merge first parent ${parent} is not in base branch ${ref} (tip ${tip})`)
}

/** Evaluate a complete raw failure only after GitHub's protected Environment review. */
export async function judgeWithReview({ dir, env, checkout, get, artifact }) {
  const strict = judge({ dir, env, checkout })
  if (!artifact || artifact.runId !== Number(env.GITHUB_RUN_ID) || artifact.attempt !== Number(env.GITHUB_RUN_ATTEMPT) ||
      artifact.sha !== env.GITHUB_SHA || !fullSha.test(artifact.metadataSha ?? "") || !Number.isSafeInteger(artifact.id) || !/^sha256:[a-f0-9]{64}$/.test(artifact.digest ?? "") ||
      artifact.digest !== `sha256:${artifact.zipSha256}`) return { ...strict, verdict: "fail", decision: "unverified-artifact", reasons: ["raw artifact identity or ZIP digest is unverified"] }
  const rawArtifact = { id: artifact.id, digest: artifact.digest, zipSha256: artifact.zipSha256 }
  if (strict.verdict === "pass") return { ...strict, decision: "raw-pass", rawArtifact }
  const reasons = []
  const needs = JSON.parse(env.NEEDS_JSON ?? "null")
  if (env.GITHUB_REPOSITORY !== "ISSEI51/flow-design" || !["pull_request", "push"].includes(env.GITHUB_EVENT_NAME)) reasons.push("unsupported repository or event")
  if (checkout.head !== env.GITHUB_SHA || checkout.dirty !== 0 || checkout.steps.length !== 7 || !/^[a-f0-9]{40}$/.test(checkout.tree ?? "")) reasons.push("checkout is not the complete clean run")
  if (needs?.plan?.result !== "success" || needs?.static?.result !== "success" || needs?.[RUN_JOBS[1]]?.result !== "failure") reasons.push("the seven-stage job or prerequisite jobs have an invalid result")
  const raw = readRun({ base: join(dir, "run1"), runIndex: 1, steps: checkout.steps, env, checkout, evaluated: true })
  reasons.push(...raw.problems)
  let inventory = []
  if (raw.summary && raw.runs) {
    const rawReasons = verdictReasons(raw.summary, raw.runs, checkout.steps.length)
    const expected = raw.summary.flatMap((row) => row.detail?.counts?.failed
      ? [`run 1 ${row.step}: exit 1`, `run 1 ${row.step}: failed ${row.detail.counts.failed}`] : [])
    if (JSON.stringify(rawReasons) !== JSON.stringify(expected)) reasons.push("raw failure includes a result outside individual failed tests")
    else try { inventory = failureInventory(raw.summary, join(dir, "run1")) } catch (error) { reasons.push(String(error.message)) }
  }
  if (!inventory.length) reasons.push("no complete individual failure inventory")
  if (reasons.length) return { ...strict, decision: "rejected-raw-failure", reasons }
  const runId = env.GITHUB_RUN_ID
  const attempt = env.GITHUB_RUN_ATTEMPT
  const [environment, approvals, run, jobs] = await Promise.all([
    get("/environments/linux-full-failure-review"),
    get(`/actions/runs/${runId}/approvals`),
    get(`/actions/runs/${runId}/attempts/${attempt}`),
    get(`/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`),
  ])
  const pullNumber = /^refs\/pull\/([1-9][0-9]*)\/merge$/.exec(env.GITHUB_REF ?? "")?.[1]
  const pull = env.GITHUB_EVENT_NAME === "pull_request" && pullNumber ? await get(`/pulls/${pullNumber}`) : null
  const selected = currentApprovals(approvals, environment, artifact)
  const reviewer = selected.length === 1 ? selected[0].user?.login : null
  const reviewerAccess = reviewer ? await get(`/collaborators/${encodeURIComponent(reviewer)}/permission`) : null
  reasons.push(...reviewProblems({ env, checkout, failures: inventory, environment, approvals, run, pull, jobs, artifact,
    reviewerAccess, reviewJob: needs?.["preview-full-review"]?.result }))
  return { ...strict, verdict: reasons.length ? "fail" : "pass", decision: reasons.length ? "review-rejected" : "evaluated-failures", reasons,
    rawVerdict: "fail", rawReasons: raw.verdict.reasons, rawArtifact, failedTests: inventory, reviewer: selected.length === 1 ? selected[0].user?.login : null }
}

export function checkoutOf(repo = root) {
  const lock = JSON.parse(readFileSync(join(repo, "package-lock.json"), "utf8"))
  const installed = Object.fromEntries(["@playwright/test", "playwright", "playwright-core"].map((name) => [name, JSON.parse(readFileSync(join(repo, "node_modules", name, "package.json"), "utf8"))]))
  const browserMetadata = JSON.parse(readFileSync(join(repo, "node_modules/playwright-core/browsers.json"), "utf8"))
  return {
    head: git(repo, ["rev-parse", "HEAD"]).trim(),
    tree: git(repo, ["rev-parse", "HEAD^{tree}"]).trim(),
    dirty: dirtyCount(git(repo, ["status", "--porcelain"])),
    files: fileHashes(repo),
    nodeVersion: readFileSync(join(repo, ".node-version"), "utf8").trim(),
    packages: Object.fromEntries(["vite", "@playwright/test"].map((name) => [name, lock.packages[`node_modules/${name}`]?.version ?? null])),
    browserVersions: browserVersionsFromMetadata(lock, installed, browserMetadata),
    steps: readSteps(repo),
  }
}

async function main(argv, env) {
  const [command, target, index] = argv
  if (command === "start" || command === "end") {
    const runIndex = Number(index)
    if (!target || !RUN_JOBS[runIndex]) throw new Error(`usage: preview-full-ci.mjs ${command} <evidence-dir> <1>`)
    mkdirSync(target, { recursive: true })
    const file = join(target, `ci-${command}.json`)
    if (existsSync(file)) throw new Error(`${file} already exists`)
    if (command === "start" && existsSync(join(target, "out"))) throw new Error(`${join(target, "out")} already exists`)
    const record = jobRecord({ env, phase: command, runIndex })
    if (command === "end") {
      const exitText = readText(join(target, "run-exit-code"))
      record.runExit = exitText !== null && /^\d+$/.test(exitText.trim()) ? Number(exitText.trim()) : null
      record.runOutcome = env.RUN_OUTCOME || null
    }
    const problems = recordProblems(record, runIndex)
    record.problems = problems
    writeFileSync(file, JSON.stringify(record, null, 2) + "\n")
    console.log(JSON.stringify({ file, head: record.git.head, dirty: record.git.dirty, runExit: record.runExit, problems }))
    return problems.length ? 1 : 0
  }
  if (command === "judge") {
    if (!target) throw new Error("usage: preview-full-ci.mjs judge <judge-dir>")
    let result
    try {
      if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN is required to verify the raw artifact")
      const get = async (path) => {
        const response = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}${path}`, { headers: {
          Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
        } })
        if (!response.ok) throw new Error(`GitHub API ${path} returned HTTP ${response.status}`)
        return response.json()
      }
      const checkout = checkoutOf()
      const metadataSha = await artifactHeadForCheckout({ env, checkout, get })
      const artifact = await verifiedArtifact({ repository: env.GITHUB_REPOSITORY, token: env.GITHUB_TOKEN, get,
        runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, sha: env.GITHUB_SHA, metadataSha,
        suffix: "run1", extractTo: join(target, "run1") })
      result = await judgeWithReview({ dir: target, env, checkout, get, artifact })
    } catch (error) {
      result = { verdict: "fail", reasons: [`judge error: ${error?.message ?? error}`] }
    }
    mkdirSync(target, { recursive: true })
    writeFileSync(join(target, "verdict.json"), JSON.stringify(result) + "\n")
    console.log(JSON.stringify(result, null, 2))
    return result.verdict === "pass" ? 0 : 1
  }
  throw new Error("usage: preview-full-ci.mjs <start|end> <evidence-dir> <1> | judge <judge-dir>")
}

// 直接実行の判定は実体のパスで比べる（symlink を含むパスから呼ばれても、判定を書かずに終了コード 0 で終わらない）
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exit(await main(process.argv.slice(2), process.env))
