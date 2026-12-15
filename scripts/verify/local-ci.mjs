#!/usr/bin/env node
// `just ci` の本体。GitHub Actions の Quality（.github/workflows/quality.yml）の job を、手元で並列に実行する。
//
// 使い方（リポジトリの中で）:
//   node scripts/verify/local-ci.mjs [plan | <job>,<job>...] [--dry-run]
//     plan（既定）: CI と同じ plan（scripts/quality/plan.mjs、origin/main との merge-base から HEAD までの差分）が選ぶ job。
//       origin/main がなく範囲を決められない場合は、CI と同じくすべての job
//     <job>,<job>...: 指定した job だけ（static、registry-install、site-browser、skills-package、skills-fixtures、preview）
//     --dry-run: 選んだ job と、各 job で実行する手順・飛ばす手順を出力し、実行しない
//   node scripts/verify/local-ci.mjs --unit-tests
//     作業ツリーで、ブラウザを使わない test を実行する（`just test`。下の unitTestCommands）
//
// 方式:
//   - quality.yml の job の一覧を読み、下の LOCAL_JOBS の対応と比べる。対応のない job、選択の条件（if:）の変更、
//     手元で実行できない書き方（${{ runner.temp }} 以外の式、手順の if:、job の env: など）があれば、実行せずに
//     終了コード 2 で終わる（quality.yml が変わったのに、このスクリプトが古い対応で実行することを防ぐ）。
//   - static、registry-install、site-browser、skills-package、skills-fixtures は、quality.yml のその job の `run:` を
//     そのまま実行する。CI と同じく、失敗した手順で job を止める。飛ばす手順は次のものだけである:
//       `uses:`（checkout、setup-node、upload-artifact）。
//       `npm ci`（node_modules は、作業ツリーの node_modules を複製する。static の `npm ls --all` が package-lock.json と照合する）。
//       `node scripts/verify/apt-sources.mjs prune`（Ubuntu の apt の設定。Linux 以外だけ飛ばす）。
//   - 各 job は、HEAD の別の checkout（`git worktree add --detach`、一時ディレクトリ）で実行する。CI と同じく、job ごとに
//     別の checkout にする（registry/dist、site/dist、preview/dist を複数の job が同時に書くため）。確定していない変更は
//     実行の対象にならない（記録の dirty に件数を出す）。checkout は終了時に消す。
//   - Playwright を使う job（registry-install、site-browser）は、scripts/verify/lock.pl で、リポジトリのすべての worktree が
//     共有する排他ロック（git common directory の flow-design-verify.lock）を取ってから実行する。
//   - preview は、CI の preview-scoped-lane、preview-scoped、preview-full-lane、preview-full-run1、preview-full-review、
//     preview-full に対応する。これらの job は GitHub の artifact と API を判定に使うため、手元では実行できない。
//     手元では、全件の検品の正式な入口 scripts/verify/full-pair.sh（7 段階を 2 回、排他ロックを取る）を実行する。
//     plan が scoped の lane だけを選んだ場合も、全件を実行する。date-only の判定（GitHub の認証が要る）は行わない。
//   - 出力: 標準出力に JSON の行（start、job ごとに 1 行、summary）。記録は <リポジトリ>/.just/ci/<時刻>-<HEAD>/ に
//     summary.json、plan.json、<job>/job.log、<job>/steps.jsonl、<job>/runner-temp/ を残す。
//   - 終了コード: すべて pass なら 0、失敗した job があれば 1、使い方・対応の不一致・準備の失敗は 2、中断は 130 か 143。
import { execFileSync, spawn } from "node:child_process"
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const WORKFLOW = ".github/workflows/quality.yml"
const SELF = fileURLToPath(import.meta.url)

// 手元の job と、それが対応する quality.yml の job。conditions は、選択に使う job の if: の文字列（変われば終了コード 2）。
export const LOCAL_JOBS = [
  { job: "plan", workflow: ["plan"], mode: "plan" },
  { job: "static", workflow: ["static"], mode: "steps", conditions: { static: null }, select: () => true },
  { job: "registry-install", workflow: ["registry-install"], mode: "steps", lock: true,
    conditions: { "registry-install": "needs.plan.outputs.registry == 'true'" }, select: (plan) => plan.registry },
  { job: "site-browser", workflow: ["site-browser"], mode: "steps", lock: true,
    conditions: { "site-browser": "needs.plan.outputs.site == 'true'" }, select: (plan) => plan.site },
  { job: "skills-package", workflow: ["skills-package"], mode: "steps",
    conditions: { "skills-package": "needs.plan.outputs.skills == 'true'" }, select: (plan) => plan.skills },
  { job: "skills-fixtures", workflow: ["skills-fixtures"], mode: "steps",
    conditions: { "skills-fixtures": "needs.plan.outputs.skills_fixtures == 'true'" }, select: (plan) => plan.skillsFixtures },
  { job: "preview", mode: "full-pair",
    workflow: ["preview-scoped-lane", "preview-scoped", "preview-full-lane", "preview-full-run1", "preview-full-review", "preview-full"],
    conditions: {
      "preview-scoped-lane": "${{ needs.plan.outputs.preview == 'true' && needs.plan.outputs.full != 'true' && needs.plan.outputs.scoped_lanes != '[]' }}",
      "preview-full-lane": "${{ needs.plan.outputs.full == 'true' && needs.plan.outputs.date_only != 'true' }}",
    },
    select: (plan) => plan.full || (plan.preview && plan.scopedLanes.length > 0) },
  { job: "quality-summary", workflow: ["quality-summary"], mode: "summary" },
]
const RUNNABLE = LOCAL_JOBS.filter((entry) => entry.select).map((entry) => entry.job)

const indentOf = (line) => line.length - line.trimStart().length
// 引用符のない値は、YAML と同じく " #" 以降を注釈として除く（uses: の "# v7.0.1" など）。
const scalar = (value) => /^(['"]).*\1$/.test(value) ? value.slice(1, -1) : value.replace(/\s+#.*$/, "")

// quality.yml の書き方の範囲（job、job の if:、steps の項目と、その env: と with:、ブロックの文字列 |）だけを読む。
// 範囲外の行があれば、行番号を付けて例外にする。
export function parseWorkflow(text) {
  const lines = text.split("\n")
  const start = lines.indexOf("jobs:")
  if (start < 0) throw new Error(`${WORKFLOW}: no top-level jobs:`)
  const jobs = new Map()
  let job = null
  let section = null
  let step = null
  let map = null
  let block = null
  const unsupported = (index) => { throw new Error(`${WORKFLOW}:${index + 1}: unsupported syntax for local-ci: ${lines[index].trim()}`) }
  const finishBlock = () => {
    const body = block.lines.slice()
    while (body.length && body.at(-1).trim() === "") body.pop()
    const margin = Math.min(...body.filter((line) => line.trim()).map(indentOf))
    block.target[block.key] = body.map((line) => line.slice(margin)).join("\n")
    block = null
  }
  const keyValue = (text, index, target, keyIndent) => {
    const match = /^([A-Za-z0-9_-]+):(?:\s+(.*))?$/.exec(text)
    if (!match) unsupported(index)
    const [, key, raw = ""] = match
    const value = raw.trim()
    if (/^[|>][-+]?$/.test(value)) {
      if (value !== "|") unsupported(index)
      block = { target, key, indent: keyIndent, lines: [] }
      return null
    }
    if (value === "") { target[key] = {}; return key }
    target[key] = scalar(value)
    return null
  }
  for (let index = start + 1; index < lines.length; index++) {
    const line = lines[index]
    if (block) {
      if (line.trim() === "" || indentOf(line) > block.indent) { block.lines.push(line); continue }
      finishBlock()
    }
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue
    if (indentOf(line) === 0) break
    let match
    if ((match = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line))) {
      job = { id: match[1], line: index + 1, if: null, keys: [], steps: [] }
      jobs.set(job.id, job)
      section = null; step = null; map = null
      continue
    }
    if (!job) unsupported(index)
    if ((match = /^ {4}([A-Za-z0-9_-]+):(?:\s+(.*))?$/.exec(line))) {
      job.keys.push(match[1])
      if (match[1] === "if") job.if = match[2].trim()
      section = match[1]
      step = null; map = null
      continue
    }
    if (section !== "steps") continue
    if ((match = /^ {6}- (.*)$/.exec(line))) {
      step = { line: index + 1 }
      job.steps.push(step)
      map = keyValue(match[1], index, step, 8)
      continue
    }
    if ((match = /^ {8}(\S.*)$/.exec(line)) && step) { map = keyValue(match[1], index, step, 8); continue }
    if ((match = /^ {10}(\S.*)$/.exec(line)) && step && map) { keyValue(match[1], index, step[map], 10); continue }
    unsupported(index)
  }
  if (block) finishBlock()
  return jobs
}

// quality.yml の job の一覧と選択の条件が、LOCAL_JOBS と一致することを確かめる。不一致の説明の配列を返す（空なら一致）。
export function checkCorrespondence(jobs) {
  const problems = []
  const mapped = new Set(LOCAL_JOBS.flatMap((entry) => entry.workflow))
  for (const id of jobs.keys()) if (!mapped.has(id)) problems.push(`quality.yml job ${id} has no local counterpart in ${relativeSelf()}`)
  for (const id of mapped) if (!jobs.has(id)) problems.push(`${relativeSelf()} maps quality.yml job ${id}, which no longer exists`)
  for (const entry of LOCAL_JOBS) {
    for (const [id, expected] of Object.entries(entry.conditions ?? {})) {
      const actual = jobs.get(id)?.if ?? null
      if (jobs.has(id) && actual !== expected) problems.push(`quality.yml job ${id} condition changed: ${JSON.stringify(actual)} (local-ci expects ${JSON.stringify(expected)})`)
    }
    if (entry.mode === "steps") {
      const job = jobs.get(entry.workflow[0])
      const extra = (job?.keys ?? []).filter((key) => !["needs", "if", "runs-on", "timeout-minutes", "steps", "permissions"].includes(key))
      if (extra.length) problems.push(`quality.yml job ${entry.workflow[0]} uses ${extra.join(", ")}, which local-ci does not apply`)
    }
  }
  return problems
}

const relativeSelf = () => "scripts/verify/local-ci.mjs"
const SKIPPED_RUNS = new Map([
  ["npm ci", "node_modules is a copy of the working tree's node_modules; static's `npm ls --all` checks it against package-lock.json"],
  ["npm ci --ignore-scripts", "node_modules is a copy of the working tree's node_modules; static's `npm ls --all` checks it against package-lock.json"],
])

// 1 つの手順を、手元で実行するコマンドか、飛ばす理由にする。手元で実行できない書き方は例外にする。
export function localStep(step, { runnerTemp, platform = process.platform }) {
  const name = step.name ?? step.run ?? step.uses
  if (step.uses) {
    const artifacts = step.uses.startsWith("actions/upload-artifact@") && typeof step.with?.path === "string"
      ? step.with.path.split("\n").map((path) => path.trim()).filter(Boolean) : []
    return { name, action: "skip", reason: `GitHub action ${step.uses.split("@")[0]}`, artifacts }
  }
  if (typeof step.run !== "string") throw new Error(`${WORKFLOW}:${step.line}: a step without run: or uses:`)
  const extra = Object.keys(step).filter((key) => !["line", "name", "id", "run", "shell", "env", "timeout-minutes"].includes(key))
  if (extra.length) throw new Error(`${WORKFLOW}:${step.line}: step key ${extra.join(", ")} is not supported by local-ci`)
  if (SKIPPED_RUNS.has(step.run)) return { name, action: "skip", reason: SKIPPED_RUNS.get(step.run) }
  if (step.run === "node scripts/verify/apt-sources.mjs prune" && platform !== "linux") {
    return { name, action: "skip", reason: "apt sources exist only on Ubuntu runners" }
  }
  const env = {}
  for (const [key, value] of Object.entries(step.env ?? {})) {
    env[key] = String(value).replaceAll("${{ runner.temp }}", runnerTemp)
  }
  for (const text of [step.run, ...Object.values(env)]) {
    if (text.includes("${{")) throw new Error(`${WORKFLOW}:${step.line}: expression ${text.slice(text.indexOf("${{")).split("}}")[0]}}} is not supported by local-ci`)
  }
  let shell
  if (step.shell === undefined) shell = ["bash", "-e", "-c"]
  else if (step.shell === "bash") shell = ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c"]
  else throw new Error(`${WORKFLOW}:${step.line}: shell ${step.shell} is not supported by local-ci`)
  return { name, action: "run", command: [...shell, step.run], env }
}

// plan の結果（plan.mjs の JSON。null は範囲を決められなかった場合で、CI と同じくすべてを選ぶ）と引数から、実行する job を決める。
export function selectJobs(argument, plan) {
  if (argument === "plan") {
    if (plan === null) return new Set(RUNNABLE)
    return new Set(LOCAL_JOBS.filter((entry) => entry.select?.(plan)).map((entry) => entry.job))
  }
  const names = argument.split(",").map((name) => name.trim()).filter(Boolean)
  const unknown = names.filter((name) => !RUNNABLE.includes(name))
  if (!names.length || unknown.length) throw new Error(`unknown job ${unknown.join(", ") || "(none)"}; use plan or ${RUNNABLE.join(", ")}`)
  return new Set(names)
}

const git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
const emit = (record) => process.stdout.write(`${JSON.stringify(record)}\n`)
const seconds = (since) => Math.round((Date.now() - since) / 100) / 10

// detached: true は別のプロセスグループで起動する（中断のとき、グループ全体にシグナルを送るため）。--run-steps の手順は
// 同じグループで起動する（lock.pl が送るシグナルと、lock.pl が解放の前に確かめるプロセスグループに含めるため）。
function spawnLogged(command, { cwd, env, log, detached = true }) {
  return new Promise((resolvePromise) => {
    const fd = openSync(log, "a")
    const child = spawn(command[0], command.slice(1), { cwd, env, detached, stdio: ["ignore", fd, fd] })
    closeSync(fd)
    children.add(child)
    child.on("error", (error) => { appendFileSync(log, `${error.stack}\n`); })
    child.on("close", (code, signal) => { children.delete(child); resolvePromise(code ?? 128 + (signal === "SIGINT" ? 2 : signal === "SIGTERM" ? 15 : 9)) })
  })
}
const children = new Set()

// --run-steps <job> <checkout> <job-dir>: checkout の中で、その job の手順を順に実行する（ロックの中で呼ばれる）。
async function runSteps(jobId, checkout, jobDir) {
  const jobs = parseWorkflow(readFileSync(join(checkout, WORKFLOW), "utf8"))
  const runnerTemp = join(jobDir, "runner-temp")
  mkdirSync(runnerTemp, { recursive: true })
  const log = join(jobDir, "job.log")
  const steps = join(jobDir, "steps.jsonl")
  const env = { ...process.env, CI: "true", RUNNER_TEMP: runnerTemp }
  const artifacts = []
  let failed = null
  for (const [index, step] of jobs.get(jobId).steps.entries()) {
    const local = localStep(step, { runnerTemp })
    if (local.artifacts) artifacts.push(...local.artifacts)
    if (local.action === "skip" || failed) {
      appendFileSync(steps, `${JSON.stringify({ step: index + 1, name: local.name, status: failed && local.action === "run" ? "not-run" : "skipped", reason: local.reason ?? `step ${failed} failed` })}\n`)
      continue
    }
    appendFileSync(log, `\n## step ${index + 1}: ${local.name}\n`)
    const since = Date.now()
    const exit = await spawnLogged(local.command, { cwd: checkout, env: { ...env, ...local.env }, log, detached: false })
    appendFileSync(steps, `${JSON.stringify({ step: index + 1, name: local.name, status: exit === 0 ? "pass" : "fail", exit, seconds: seconds(since) })}\n`)
    if (exit !== 0) failed = index + 1
  }
  // CI が upload-artifact で残すもののうち、checkout の中にあるもの（runner.temp の中は job-dir に残る）を写す。
  for (const path of artifacts) {
    if (path.includes("${{") || path.includes("*")) continue
    const source = join(checkout, path)
    if (existsSync(source)) cpSync(source, join(jobDir, "artifacts", path), { recursive: true })
  }
  return failed === null ? 0 : 1
}

async function main(args) {
  if (args[0] === "--run-steps") return runSteps(args[1], args[2], args[3])
  const root = git(["rev-parse", "--show-toplevel"])
  if (args[0] === "--unit-tests") return unitTests(root)
  const dryRun = args.includes("--dry-run")
  const positional = args.filter((arg) => arg !== "--dry-run")
  if (positional.length > 1 || positional.some((arg) => arg.startsWith("--"))) {
    process.stderr.write("usage: node scripts/verify/local-ci.mjs [plan | <job>,<job>...] [--dry-run]\n       node scripts/verify/local-ci.mjs --unit-tests\n")
    return 2
  }
  const head = git(["rev-parse", "HEAD"], root)
  const dirty = git(["status", "--porcelain"], root).split("\n").filter(Boolean).length
  const jobs = parseWorkflow(git(["show", `${head}:${WORKFLOW}`], root))
  const problems = checkCorrespondence(jobs)
  if (problems.length) {
    emit({ event: "summary", status: "error", head, problems })
    return 2
  }
  let base = null
  let plan = null
  let planReason = null
  try { base = git(["merge-base", "HEAD", "origin/main"], root) } catch { planReason = "origin/main is not available; every job is selected, as in CI for an unresolved range" }
  if (base) plan = JSON.parse(execFileSync(process.execPath, ["scripts/quality/plan.mjs", base, head], { cwd: root, encoding: "utf8" }))
  const selected = selectJobs(positional[0] ?? "plan", plan)
  const out = join(root, ".just", "ci", `${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}-${head.slice(0, 8)}`)
  const planSummary = plan && { base: plan.base, files: plan.files.length, full: plan.full, preview: plan.preview, site: plan.site,
    registry: plan.registry, skills: plan.skills, skillsFixtures: plan.skillsFixtures, scopedLanes: plan.scopedLanes, dateCandidate: plan.dateCandidate }
  emit({ event: "start", head, dirty, plan: planSummary, planReason, selected: [...selected], out: dryRun ? null : out })
  if (dryRun) {
    for (const entry of LOCAL_JOBS.filter((item) => selected.has(item.job))) {
      const steps = entry.mode === "steps"
        ? jobs.get(entry.workflow[0]).steps.map((step) => {
          const local = localStep(step, { runnerTemp: "<runner-temp>" })
          return local.action === "run" ? { name: local.name, action: "run" } : { name: local.name, action: "skip", reason: local.reason }
        })
        : [{ name: "scripts/verify/full-pair.sh <out> <PREVIEW_TEST_PORT>", action: "run" }]
      emit({ event: "dry-run", job: entry.job, workflowJobs: entry.workflow, lock: Boolean(entry.lock || entry.mode === "full-pair"), steps })
    }
    return 0
  }
  mkdirSync(out, { recursive: true })
  if (plan) writeFileSync(join(out, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`)
  const lockFile = join(realpathSync(resolve(root, git(["rev-parse", "--git-common-dir"], root))), "flow-design-verify.lock")
  const scratch = mkdtempSync(join(tmpdir(), "flow-design-ci-"))
  const checkouts = []
  const results = new Map()
  let interrupted = null
  const stop = (signal) => {
    interrupted ??= signal
    for (const child of children) { try { process.kill(-child.pid, signal) } catch {} }
  }
  process.on("SIGINT", () => stop("SIGINT"))
  process.on("SIGTERM", () => stop("SIGTERM"))

  const runJob = async (entry) => {
    const since = Date.now()
    const jobDir = join(out, entry.job)
    mkdirSync(jobDir, { recursive: true })
    const log = join(jobDir, "job.log")
    const checkout = join(scratch, entry.job)
    let exit
    try {
      git(["worktree", "add", "--detach", checkout, head], root)
      checkouts.push(checkout)
      const needsModules = entry.mode === "full-pair" || jobs.get(entry.workflow[0]).steps.some((step) => SKIPPED_RUNS.has(step.run))
      if (needsModules) {
        if (!existsSync(join(root, "node_modules"))) throw new Error("node_modules is missing in the working tree; run npm ci first")
        // macOS は APFS の複製（clonefile）、Linux は reflink（できなければ通常の複製）。node_modules の symlink は Vite が読めない。
        execFileSync("cp", process.platform === "darwin" ? ["-cR", join(root, "node_modules"), checkout] : ["-R", "--reflink=auto", join(root, "node_modules"), checkout])
      }
      if (interrupted) exit = 128
      else if (entry.mode === "full-pair") {
        exit = await spawnLogged(["bash", "scripts/verify/full-pair.sh", join(jobDir, "full-pair"), process.env.PREVIEW_TEST_PORT ?? "5174"], { cwd: checkout, env: process.env, log })
      } else {
        const command = [process.execPath, SELF, "--run-steps", entry.workflow[0], checkout, jobDir]
        exit = await spawnLogged(entry.lock
          ? ["/usr/bin/perl", join(root, "scripts/verify/lock.pl"), lockFile, process.env.FLOW_VERIFY_LOCK_TIMEOUT ?? "10800", join(jobDir, "lock-events.log"), "--", ...command]
          : command, { cwd: checkout, env: process.env, log })
      }
    } catch (error) {
      appendFileSync(log, `${error.stack}\n`)
      exit = 2
    }
    let failedStep = null
    if (existsSync(join(jobDir, "steps.jsonl"))) {
      const failedRecord = readFileSync(join(jobDir, "steps.jsonl"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)).find((record) => record.status === "fail")
      failedStep = failedRecord ? `${failedRecord.step}: ${failedRecord.name}` : null
    }
    const result = { event: "job", job: entry.job, workflowJobs: entry.workflow, status: interrupted ? "interrupted" : exit === 0 ? "pass" : "fail",
      exit, seconds: seconds(since), failedStep, log }
    results.set(entry.job, result)
    emit(result)
  }

  await Promise.all(LOCAL_JOBS.filter((entry) => selected.has(entry.job)).map(runJob))
  const removed = []
  for (const checkout of checkouts) {
    try { git(["worktree", "remove", "--force", checkout], root); removed.push(checkout) } catch (error) { appendFileSync(join(out, "cleanup.log"), `${checkout}: ${error.message}\n`) }
  }
  const failed = [...results.values()].some((result) => result.status !== "pass")
  const status = interrupted ? "interrupted" : failed ? "fail" : "pass"
  const jobsSummary = LOCAL_JOBS.map((entry) => {
    if (entry.mode === "plan") return { job: "plan", workflowJobs: entry.workflow, status: plan ? "pass" : "not-resolved" }
    if (entry.mode === "summary") return { job: entry.job, workflowJobs: entry.workflow, status }
    const result = results.get(entry.job)
    if (result) return { job: entry.job, workflowJobs: entry.workflow, status: result.status, exit: result.exit, seconds: result.seconds, failedStep: result.failedStep }
    const wanted = (positional[0] ?? "plan") === "plan"
    return { job: entry.job, workflowJobs: entry.workflow, status: wanted ? "not-selected" : "not-requested" }
  })
  const summary = { event: "summary", status, head, dirty, plan: planSummary, planReason, jobs: jobsSummary, out,
    checkoutsRemoved: removed.length === checkouts.length }
  writeFileSync(join(out, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`)
  emit(summary)
  if (interrupted) return interrupted === "SIGINT" ? 130 : 143
  return failed ? 1 : 0
}

// `just test`: 作業ツリーで、ブラウザを使わない test を実行する。static の job の手順のうち、quality:plan:test、
// test:tokens、registry:verify（artifact-integrity の test が使う registry/dist を作る）と、すべての `node --test` の手順、
// それにこのスクリプトの test（quality.yml には登録していない）。手順は quality.yml から読むため、CI の一覧と変わらない。
// 各コマンドの出力は .just/test/<時刻>/<番号>.log に残し、標準出力には JSON の行（件数と終了コード）だけを出す。
export function unitTestCommands(jobs) {
  const runs = jobs.get("static").steps.map((step) => step.run).filter(Boolean)
  const wanted = ["npm run quality:plan:test", "npm run test:tokens", "npm run registry:verify"]
  for (const run of wanted) if (!runs.includes(run)) throw new Error(`quality.yml static no longer runs ${run}; update ${relativeSelf()}`)
  return [...wanted, ...runs.filter((run) => run.startsWith("node --test ")), "node --test scripts/verify/local-ci.test.mjs"]
}

async function unitTests(root) {
  const commands = unitTestCommands(parseWorkflow(readFileSync(join(root, WORKFLOW), "utf8")))
  const out = join(root, ".just", "test", new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z"))
  mkdirSync(out, { recursive: true })
  let failed = 0
  for (const [index, run] of commands.entries()) {
    const since = Date.now()
    const log = join(out, `${index + 1}.log`)
    const exit = await spawnLogged(["bash", "-e", "-c", run], { cwd: root, env: process.env, log })
    const text = readFileSync(log, "utf8")
    const count = (name) => Number(new RegExp(`^(?:ℹ|#) ${name} (\\d+)$`, "m").exec(text)?.[1] ?? NaN)
    emit({ event: "test", command: run.length > 100 ? `${run.slice(0, 97)}...` : run, exit, pass: count("pass"), fail: count("fail"),
      seconds: seconds(since), log })
    if (exit !== 0) failed++
  }
  emit({ event: "summary", status: failed ? "fail" : "pass", commands: commands.length, failed, out })
  return failed ? 1 : 0
}

const directRun = process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(SELF)
if (directRun) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code }, (error) => {
    process.stderr.write(`${error.stack}\n`)
    process.exitCode = 2
  })
}
