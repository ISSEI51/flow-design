// full-pair.sh（ローカルの正式な検品）と full-run-ci.sh（CI の 1 回分の入口）の検品。
// 一時的な git リポジトリに scripts/verify の写しを置き、npm、sleep、ps、lsof、pmset、caffeinate を
// 置き換えた PATH で実行する（Playwright、Vite、ブラウザは起動しない。ロックは一時的なリポジトリの .git に取る）。
// 確かめること: full-pair.sh の使い方、2 回 × 7 段階の順、各段階のコマンドと引数、出力の形式、判定と終了コードが
// 変わらないこと。環境変数（CI、GITHUB_ACTIONS）で full-pair.sh の挙動が変わらないこと。full-run-ci.sh が
// 同じ段階、コマンド、集計で 1 回分を実行し、GitHub Actions の外、回の番号の誤り、空でない出力先では開始しないこと。
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const STEPS = ["typecheck", "preview:build", "test:tokens", "test:ssr", "test:patterns", "test:pages", "test:components"]
const PLAYWRIGHT = new Set(["test:ssr", "test:patterns", "test:pages", "test:components"])
const FILES = ["full-pair.sh", "full-common.sh", "full-run-ci.sh", "verdict.mjs", "summarize-log.mjs", "lock.pl"]
const PORT = "5489"

let root
let repo
let bin
let outCount = 0

const STUB_NPM = `#!/bin/bash
printf '%s\\n' "$*|port=\${PREVIEW_TEST_PORT-unset}|frame=\${PREVIEW_TEST_FRAME_DELAY_MS-unset}|task=\${PREVIEW_TEST_TASK_DELAY_MS-unset}" >> "$STUB_LOG"
if [ "$1" = -v ]; then echo 11.0.0-stub; exit 0; fi
step=$2
key=$step
for a in "$@"; do case $a in --output=*) key=$(basename "\${a#--output=}") ;; esac; done
fail=0
if [ -n "\${STUB_FAIL:-}" ] && { [ "$step" = "$STUB_FAIL" ] || [ "$key" = "results-$STUB_FAIL" ]; }; then fail=1; fi
case $key in
  results-*)
    printf 'Running 3 tests using 3 workers\\n\\n'
    printf 'PAGE-ERRORS {"unexplained":0,"consoleProduct":0,"environment":1,"resizeObserver":0,"consoleEnvironment":0}\\n'
    if [ $fail = 1 ]; then printf '  1 failed\\n  2 passed (1.0s)\\n'; exit 1; fi
    printf '  3 passed (1.0s)\\n'
    ;;
  *)
    if [ $fail = 1 ]; then echo "stub failure in $step"; exit 2; fi
    echo "stub ok $step"
    ;;
esac
`
const STUBS = {
  npm: STUB_NPM,
  sleep: "#!/bin/sh\nexit 0\n",
  caffeinate: "#!/bin/sh\nexit 0\n",
  ps: "#!/bin/sh\nexit 0\n",
  lsof: "#!/bin/sh\nexit 1\n",
  pmset: "#!/bin/sh\necho \"Now drawing from 'AC Power'\"\n",
}

function git(...args) {
  const r = spawnSync("git", ["-c", "user.name=verify-test", "-c", "user.email=verify-test@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8", env: { PATH: process.env.PATH, HOME: root } })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

before(() => {
  root = mkdtempSync(join(tmpdir(), "full-scripts-"))
  repo = join(root, "repo")
  bin = join(root, "bin")
  mkdirSync(join(repo, "scripts/verify"), { recursive: true })
  mkdirSync(bin)
  for (const f of FILES) copyFileSync(join(here, f), join(repo, "scripts/verify", f))
  writeFileSync(join(repo, ".gitignore"), "node_modules\n")
  const pw = join(repo, "node_modules/@playwright/test")
  mkdirSync(pw, { recursive: true })
  mkdirSync(join(repo, "node_modules/vite"), { recursive: true })
  writeFileSync(join(repo, "node_modules/vite/package.json"), JSON.stringify({ name: "vite", version: "0.0.0-stub" }))
  writeFileSync(join(pw, "package.json"), JSON.stringify({ name: "@playwright/test", version: "0.0.0-stub", main: "index.js" }))
  writeFileSync(join(pw, "index.js"), 'const b = (v) => ({ launch: async () => ({ version: () => v, close: async () => {} }) })\nmodule.exports = { chromium: b("stub-chromium"), webkit: b("stub-webkit") }\n')
  for (const [name, text] of Object.entries(STUBS)) {
    writeFileSync(join(bin, name), text)
    chmodSync(join(bin, name), 0o755)
  }
  spawnSync("git", ["init", "-q", repo], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: root } })
  git("add", "-A")
  git("commit", "-q", "-m", "fixture")
})

after(() => rmSync(root, { recursive: true, force: true }))

/** スクリプトを一時的なリポジトリで実行する。環境は明示したものだけ（呼び出した側の CI、GITHUB_ACTIONS を引き継がない） */
function run(script, args, extraEnv = {}) {
  const out = args.out ?? join(root, `out-${++outCount}`)
  const log = join(root, `npm-${outCount}.log`)
  const env = {
    PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
    HOME: root,
    LANG: "C",
    STUB_LOG: log,
    // 呼び出した側に残っていても、検品では無効になること
    PREVIEW_TEST_FRAME_DELAY_MS: "7",
    PREVIEW_TEST_TASK_DELAY_MS: "9",
    ...extraEnv,
  }
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k]
  const r = spawnSync(join(repo, "scripts/verify", script), [out, ...args.rest], { cwd: repo, env, encoding: "utf8" })
  const read = (f) => (existsSync(join(out, f)) ? readFileSync(join(out, f), "utf8") : null)
  const jsonl = (f) => (read(f) ?? "").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter((l) => l.startsWith("run ")) : []
  return {
    status: r.status,
    stderr: r.stderr,
    stdout: r.stdout,
    out,
    summary: jsonl("summary.jsonl"),
    runs: jsonl("runs.jsonl"),
    env: read("env.json") && JSON.parse(read("env.json")),
    verdict: read("verdict.json") && JSON.parse(read("verdict.json")),
    events: read("events.log") ?? "",
    files: existsSync(out) ? readdirSync(out).sort() : null,
    // 出力先のパスを除いた npm の呼び出し（full-pair.sh と full-run-ci.sh で比べる）
    calls: calls.map((l) => l.replaceAll(out, "<out>")),
  }
}

const expectedCalls = (r) =>
  STEPS.map((s) => `run ${s}${PLAYWRIGHT.has(s) ? ` -- --workers=3 --output=<out>/results-run${r}-${s.replace(/:/g, "_")}` : ""}|port=${PORT}|frame=unset|task=unset`)

test("the scripts are executable and full-common.sh runs nothing when sourced", () => {
  for (const f of ["full-pair.sh", "full-run-ci.sh"]) assert.ok(statSync(join(here, f)).mode & 0o100, `${f} is not executable`)
  const r = spawnSync("bash", ["-c", '. "$0"; echo "$WORKERS|$STEPS"', join(here, "full-common.sh")], { encoding: "utf8", env: { PATH: process.env.PATH } })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, `3|${STEPS.join(" ")}\n`)
})

test("full-pair.sh runs 7 stages twice in one launch and passes", () => {
  const r = run("full-pair.sh", { rest: [PORT] })
  assert.equal(r.status, 0, r.stderr + r.stdout)
  assert.deepEqual(r.summary.map((l) => [l.run, l.step, l.exit]), [1, 2].flatMap((n) => STEPS.map((s) => [n, s, 0])))
  assert.deepEqual(r.runs, [{ run: 1, sameHead: true, dirty: 0 }, { run: 2, sameHead: true, dirty: 0 }])
  assert.deepEqual(r.verdict, { verdict: "pass", reasons: [] })
  assert.equal(r.stdout, '{"verdict":"pass","reasons":[]}\n')
  assert.deepEqual(r.calls, [...expectedCalls(1), ...expectedCalls(2)])
  assert.equal(r.env.workers, 3)
  assert.equal(r.env.port, Number(PORT))
  assert.deepEqual(r.env.browsers, { chromium: "stub-chromium", webkit: "stub-webkit" })
  for (const l of r.summary) {
    assert.deepEqual(Object.keys(l), ["run", "step", "exit", "started", "ended", "seconds", "head", "detail"])
    assert.deepEqual(Object.keys(l.detail), ["counts", "pageErrors", "pointerGuard", "vite", "anomalies"])
    if (PLAYWRIGHT.has(l.step)) assert.equal(l.detail.counts.passed, 3)
  }
  for (const n of [1, 2]) for (const s of STEPS) assert.ok(r.files.includes(`run${n}-${s.replace(/:/g, "_")}.log`))
  // events.log の順（ロックの取得、各回の開始と終了、判定、ロックの解放）
  const head = git("rev-parse", "HEAD")
  const events = r.events.split("\n").filter(Boolean).map((l) => l.slice(20)).filter((e) => /^(lock acquired|run [12] (start|end)|verdict exit=|lock released)/.test(e))
  const expected = [/^lock acquired \S*\/repo\/\.git\/flow-design-verify\.lock pid=\d+ waited=\d+s$/, ...[1, 2].flatMap((n) => [new RegExp(`^run ${n} start head=${head} dirty=0 `), new RegExp(`^run ${n} end head=${head} dirty=0 same-head=yes `)]), /^verdict exit=0 \{"verdict":"pass","reasons":\[\]\}$/, /^lock released .* exit=0$/]
  assert.equal(events.length, expected.length, events.join("\n"))
  events.forEach((e, k) => assert.match(e, expected[k]))
})

test("full-pair.sh keeps going after a failed stage and fails the verdict with exit 1", () => {
  const r = run("full-pair.sh", { rest: [PORT] }, { STUB_FAIL: "run1-test_ssr" })
  assert.equal(r.status, 1)
  assert.equal(r.summary.length, 14)
  assert.deepEqual(r.summary.filter((l) => l.exit !== 0).map((l) => [l.run, l.step, l.exit]), [[1, "test:ssr", 1]])
  assert.deepEqual(r.verdict, { verdict: "fail", reasons: ["run 1 test:ssr: exit 1", "run 1 test:ssr: failed 1"] })
})

test("full-pair.sh does not change with CI or GITHUB_ACTIONS in the environment", () => {
  const r = run("full-pair.sh", { rest: [PORT] }, { CI: "true", GITHUB_ACTIONS: "true" })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.summary.length, 14)
  assert.deepEqual(r.runs.map((x) => x.run), [1, 2])
  assert.deepEqual(r.calls, [...expectedCalls(1), ...expectedCalls(2)])
})

test("full-pair.sh keeps its usage errors", () => {
  assert.equal(run("full-pair.sh", { rest: [] }).status, 2)
  assert.equal(run("full-pair.sh", { rest: [PORT, "1"] }).status, 2)
  const out = join(root, "not-empty")
  mkdirSync(out)
  writeFileSync(join(out, "summary.jsonl"), "{}\n")
  const r = run("full-pair.sh", { out, rest: [PORT] })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /output directory is not empty/)
  assert.deepEqual(r.files, ["summary.jsonl"])
})

test("full-run-ci.sh runs one run of the same 7 stages with the given run number", () => {
  const pair = run("full-pair.sh", { rest: [PORT] })
  const r = run("full-run-ci.sh", { rest: [PORT, "2"] }, { GITHUB_ACTIONS: "true" })
  assert.equal(r.status, 0, r.stderr + r.stdout)
  assert.deepEqual(r.summary.map((l) => [l.run, l.step, l.exit]), STEPS.map((s) => [2, s, 0]))
  assert.deepEqual(r.runs, [{ run: 2, sameHead: true, dirty: 0 }])
  assert.deepEqual(r.verdict, { verdict: "pass", reasons: [] })
  assert.deepEqual(r.calls, expectedCalls(2))
  // 同じ段階の同じコマンド、同じ集計（full-pair.sh の 2 回目と同じ）
  assert.deepEqual(r.calls, pair.calls.slice(7))
  assert.deepEqual(r.summary.map((l) => l.detail), pair.summary.slice(7).map((l) => l.detail))
  assert.deepEqual(Object.keys(r.env), Object.keys(pair.env))
  assert.deepEqual(r.files.filter((f) => !f.startsWith("results-")), ["env.json", "events.log", ...STEPS.map((s) => `run2-${s.replace(/:/g, "_")}.log`).sort(), "runs.jsonl", "summary.jsonl", "verdict.json"].sort())
  // 共有のロックのファイル（git common directory の flow-design-verify.lock。full-pair.sh と同じ）を、札の順序を通して取り、札を残さない
  assert.match(r.events, /lock acquired \S*\/repo\/\.git\/flow-design-verify\.lock pid=\d+ waited=\d+s/)
  assert.match(r.events, /lock released .* exit=0/)
  assert.deepEqual(readdirSync(join(repo, ".git", "flow-design-verify.lock.queue")).filter((n) => /^t-/.test(n)), [])
})

test("full-run-ci.sh continues after a failed stage and exits 1", () => {
  const r = run("full-run-ci.sh", { rest: [PORT, "1"] }, { GITHUB_ACTIONS: "true", STUB_FAIL: "typecheck" })
  assert.equal(r.status, 1)
  assert.deepEqual(r.summary.map((l) => [l.step, l.exit]), STEPS.map((s) => [s, s === "typecheck" ? 2 : 0]))
  assert.deepEqual(r.verdict, { verdict: "fail", reasons: ["run 1 typecheck: exit 2"] })
  assert.match(r.events, /lock released .* exit=1/)
})

test("full-run-ci.sh fails when the working tree changes", () => {
  writeFileSync(join(repo, "stray.txt"), "x\n")
  try {
    const r = run("full-run-ci.sh", { rest: [PORT, "1"] }, { GITHUB_ACTIONS: "true" })
    assert.equal(r.status, 1)
    assert.deepEqual(r.runs, [{ run: 1, sameHead: true, dirty: 1 }])
    assert.deepEqual(r.verdict.reasons, ["run 1: working tree changed (1 entries)"])
  } finally {
    rmSync(join(repo, "stray.txt"))
  }
})

test("full-run-ci.sh refuses to start outside GitHub Actions, with a wrong run number, or with a used output directory", () => {
  for (const [name, args, env] of [
    ["no GITHUB_ACTIONS", [PORT, "1"], {}],
    ["GITHUB_ACTIONS=false", [PORT, "1"], { GITHUB_ACTIONS: "false" }],
    ["CI=true only", [PORT, "1"], { CI: "true" }],
    ["run 3", [PORT, "3"], { GITHUB_ACTIONS: "true" }],
    ["run 0", [PORT, "0"], { GITHUB_ACTIONS: "true" }],
    ["two arguments", [PORT], { GITHUB_ACTIONS: "true" }],
  ]) {
    const r = run("full-run-ci.sh", { rest: args }, env)
    assert.equal(r.status, 2, name)
    assert.equal(r.files, null, `${name}: output directory was created`)
    assert.deepEqual(r.calls, [], `${name}: npm was called`)
  }
  const out = join(root, "used")
  mkdirSync(out)
  writeFileSync(join(out, "events.log"), "x\n")
  const r = run("full-run-ci.sh", { out, rest: [PORT, "1"] }, { GITHUB_ACTIONS: "true" })
  assert.equal(r.status, 2)
  assert.deepEqual(r.files, ["events.log"])
})

test("verdict.mjs writes the verdict when it is called through a symlinked directory", () => {
  // macOS の /tmp（/private/tmp への symlink）の worktree で、pwd の論理パスから呼ばれる場合と同じ条件
  const link = join(root, "verify-link")
  symlinkSync(join(repo, "scripts/verify"), link)
  for (const [rows, status, verdict] of [
    [[{ run: 1, step: "typecheck", exit: 0, detail: {} }], 0, "pass"],
    [[{ run: 1, step: "typecheck", exit: 2, detail: {} }], 1, "fail"],
  ]) {
    const out = mkdtempSync(join(root, "verdict-"))
    writeFileSync(join(out, "summary.jsonl"), rows.map((l) => JSON.stringify(l) + "\n").join(""))
    writeFileSync(join(out, "runs.jsonl"), '{"run":1,"sameHead":true,"dirty":0}\n')
    const r = spawnSync(process.execPath, [join(link, "verdict.mjs"), out, "1"], { encoding: "utf8" })
    assert.equal(r.status, status, r.stderr)
    assert.equal(JSON.parse(readFileSync(join(out, "verdict.json"), "utf8")).verdict, verdict)
  }
})
