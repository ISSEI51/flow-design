#!/usr/bin/env node
// `just ci` の本体。GitHub Actions の Quality（.github/workflows/quality.yml）の job を、手元で並列に実行する。
//
// 使い方（リポジトリの中で）:
//   node scripts/verify/local-ci.mjs [plan | <job>,<job>...] [--with-preview] [--dry-run]
//     plan（既定）: CI と同じ plan（scripts/quality/plan.mjs、origin/main との merge-base から HEAD までの差分）が選ぶ job。
//       origin/main がなく範囲を決められない場合は、CI と同じくすべての job。ただし preview は、--with-preview を付けた
//       場合だけ実行する（共有の排他ロックを全件の 2 回の実行の間持つため。下の PREVIEW_HOLD）。付けない場合、plan が選んだ
//       preview は not-run と記録し、全体の結果は incomplete（終了コード 3）になる
//     <job>,<job>...: 指定した job だけ（static、registry-install、site-browser、skills-package、skills-fixtures、preview）。
//       plan が選ぶ job のうち指定しなかったものは not-run と記録し、全体の結果は incomplete になる
//     --dry-run: 選んだ job と、各 job で実行する手順・飛ばす手順を出力し、実行しない
//   node scripts/verify/local-ci.mjs --unit-tests
//     作業ツリーで、ブラウザを使わない test を実行する（`just test`。下の unitTestCommands）
//
// 方式:
//   - quality.yml の job の一覧を読み、下の LOCAL_JOBS の対応と比べる。対応のない job、選択の条件（if:）の変更、
//     plan の outputs の変更（PLAN_OUTPUTS）、手元の別の処理が代わる 9 つの job（plan、preview の 7 つ、quality-summary）の
//     行の変更（REPLACED_JOBS_DIGEST）、手順を実行する 5 つの job の needs:、runs-on:、timeout-minutes:、permissions: の
//     行の変更（STEP_JOBS_SETUP_DIGEST）、飛ばす action の with: と手順の key のうち SKIPPED_ACTION_WITH にないもの、
//     手元で実行できない書き方（${{ runner.temp }} 以外の式、手順の if:、job の env:、最上位の env: と defaults: など）が
//     あれば、実行せずに終了コード 2 で終わる（quality.yml が変わったのに、このスクリプトが古い対応で実行することを防ぐ）。
//     選んだ job のすべての手順を、どの job も始める前に確かめる。
//   - 実行する Node.js は、.node-version（CI の setup-node が使う版）と同じでなければならない。このスクリプトの node と、
//     手順が使う PATH の node の両方を確かめ、違えば終了コード 2。版は start と summary に記録する。
//   - node_modules は、作業ツリーの node_modules を複製する。複製の前に、HEAD の package-lock.json の各 package の version と、
//     node_modules に入っている version を比べ、違えば終了コード 2（npm ci を実行してから、もう一度実行する）。
//   - static、registry-install、site-browser、skills-package、skills-fixtures は、quality.yml のその job の `run:` を
//     そのまま実行する。CI と同じく、失敗した手順で job を止める。飛ばす手順は次のものだけである:
//       `uses:` の actions/checkout、actions/setup-node（`node-version-file: .node-version` の場合だけ）、actions/upload-artifact
//       （SKIPPED_ACTIONS）。ほかの action は終了コード 2。これらの with: と手順の key は、CI の結果を変えない値だけを認める
//       （SKIPPED_ACTION_WITH）。action の版（`@<sha>`）は比べない。
//       `npm ci`（上の node_modules の複製）。
//       `node scripts/verify/apt-sources.mjs prune`（Ubuntu の apt の設定。Linux 以外だけ飛ばす）。
//   - 各 job は、HEAD の別の checkout（`git worktree add --detach`、一時ディレクトリ）で実行する。CI と同じく、job ごとに
//     別の checkout にする（registry/dist、site/dist、preview/dist を複数の job が同時に書くため）。確定していない変更は
//     実行の対象にならない（記録の dirty に件数を出す）。checkout は終了時に消す。
//   - Playwright を使う job（registry-install、site-browser）は、scripts/verify/lock.pl で、リポジトリのすべての worktree が
//     共有する排他ロック（git common directory の flow-design-verify.lock。start の lock に記録する）を取ってから実行する。
//     別の clone で実行すると、その clone の .git のロックになり、共有のロックではない。
//   - preview は、CI の preview-scoped-lane、preview-scoped、preview-full-lane、preview-full-run1、preview-full-review、
//     preview-full に対応する。これらの job は GitHub の artifact と API を判定に使うため、手元では実行できない。
//     手元では、全件の検品の正式な入口 scripts/verify/full-pair.sh（7 段階を 2 回、排他ロックを取る）を実行する。
//     plan が scoped の lane だけを選んだ場合も、全件を実行する。date-only の判定（GitHub の認証が要る）は行わない。
//     CI の preview-full-reuse（前の run の受理された全件の結果の再利用。GitHub の run と artifact を読む）も行わず、
//     手元では常に全件を実行する。
//     始める前に、ロックを持つ見込みの時間を notice の行で出す。
//   - 出力: 標準出力に JSON の行（start、notice、job ごとに 1 行、summary）。記録は <リポジトリ>/.just/ci/<時刻>-<HEAD>/ に
//     summary.json、plan.json、<job>/job.log、<job>/steps.jsonl、<job>/runner-temp/ を残す。
//   - 終了コード: すべて pass なら 0、失敗した job があれば 1、使い方・対応の不一致・準備の失敗は 2、plan が選んだ job の
//     一部を実行しなかった場合（incomplete）は 3、中断は 130 か 143。
//   - SIGINT と SIGTERM では、実行中の手順のプロセスグループを終わらせ、checkout を消す。SIGKILL では何もできないため、
//     手順のプロセスと checkout（一時ディレクトリの flow-design-ci-*）が残る。git worktree list で確かめ、プロセスを終わらせてから
//     git worktree remove --force <path> で消す。
import { execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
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
    workflow: ["preview-scoped-lane", "preview-scoped", "preview-full-reuse", "preview-full-lane", "preview-full-run1", "preview-full-review", "preview-full"],
    conditions: {
      "preview-scoped-lane": "${{ needs.plan.outputs.preview == 'true' && needs.plan.outputs.full != 'true' && needs.plan.outputs.scoped_lanes != '[]' }}",
      "preview-full-reuse": "${{ needs.plan.outputs.full == 'true' && needs.plan.outputs.date_only != 'true' }}",
      "preview-full-lane": "${{ !cancelled() && needs.plan.result == 'success' && needs.static.result == 'success' && needs.plan.outputs.full == 'true' && needs.plan.outputs.date_only != 'true' && !(needs.preview-full-reuse.result == 'success' && needs.preview-full-reuse.outputs.reuse == 'true') }}",
    },
    select: (plan) => plan.full || (plan.preview && plan.scopedLanes.length > 0) },
  { job: "quality-summary", workflow: ["quality-summary"], mode: "summary" },
]
const RUNNABLE = LOCAL_JOBS.filter((entry) => entry.select).map((entry) => entry.job)

// quality.yml の plan の outputs（完全一致。値の変更、追加、削除は終了コード 2）。選択の条件（LOCAL_JOBS の conditions）が
// 使う 7 つは、plan.mjs（id: scope の手順）の同じ名前の出力でなければならない。手元の選択は plan.mjs の JSON の同じ値を
// 使うため、別の出力を割り当てると CI だけが別の job を実行する（PR #100 の差分のレビューの L3）。ほかの 3 つは preview の
// job が使う（手元では full-pair.sh が代わり、使わない）。
export const SELECTION_OUTPUTS = ["full", "preview", "scoped_lanes", "site", "registry", "skills", "skills_fixtures"]
export const PLAN_OUTPUTS = {
  ...Object.fromEntries(SELECTION_OUTPUTS.map((name) => [name, `\${{ steps.scope.outputs.${name} }}`])),
  preview_groups: "${{ steps.scope.outputs.preview_groups }}",
  date_only: "${{ steps.date_ready.outputs.date_only }}",
  base_sha: "${{ steps.scope.outputs.base_sha }}",
}
// local-ci が quality.yml の手順を実行せず、手元の別の処理が代わる job（mode が steps でないもの）: plan（plan.mjs を
// merge-base から HEAD の範囲で実行する）、preview の 7 つ（scripts/verify/full-pair.sh）、quality-summary（下の summary）。
export const REPLACED_JOBS = LOCAL_JOBS.filter((entry) => entry.mode !== "steps").flatMap((entry) => entry.workflow)
// REPLACED_JOBS の行の sha256（replacedJobsDigest）。job の行（if:、needs:、strategy: の matrix、env:、outputs:、permissions:、
// 手順のすべて）が変われば終了コード 2。空行、行末の空白、YAML の注釈だけの行は除く。`run: |` の block の中の `#` の行は
// block の内容なので含む（PR #100 の差分のレビューの L3、2 回目の差分のレビューの D2-1）。
// 更新の手順: 終了コード 2 の行（と local-ci.test.mjs の失敗）が新しい値を示す。手元の plan、full-pair.sh、summary が、
// 変わった job と同じ内容を実行することを確かめてから、この値を新しい値にする。
// Dependabot（.github/dependabot.yml の github-actions）が、これらの job の `uses: actions/...@<sha>` の行を変える PR では、
// static の job の local-ci.test.mjs が、この値を更新するまで失敗する。手元はこれらの action を使わない（plan、full-pair.sh、
// summary のどれも action を実行しない）ため、変わった行が `uses:` の行だけであることを確かめて、同じ branch で値を更新する。
export const REPLACED_JOBS_DIGEST = "475625d581efd606dc61b71f8bed30b87058fed961c4c35794855d8c3ae507f0"
// 手順を実行する job（mode が steps）の key のうち、local-ci が適用しないもの。値が変わると CI の結果だけが変わりうる
// （例: needs: に skipped になりうる job を加えると、GitHub はその job も skipped にし、quality-summary が失敗する。runs-on: の
// 別の OS、短い timeout-minutes:、permissions: の不足も CI だけが失敗する）。その行（入れ子の行を含む。空行、行末の空白、
// YAML の注釈だけの行は除く）の sha256 が変われば終了コード 2（PR #100 の 3 回目の差分のレビューの D3-1）。job の if: は
// LOCAL_JOBS の conditions と完全に比べるため、ここには含めない。`uses:` の行（手順の中）も含めないため、Dependabot の
// action の更新では止まらない。手順の timeout-minutes: は適用せず、比べもしない。
// 更新の手順: 終了コード 2 の行（と local-ci.test.mjs の失敗）が新しい値を示す。変わった job が、手元と同じく選ばれたときに
// 実行され（needs: の job が skipped にならない）、Ubuntu の runner で、手順に足りる時間と権限で実行されることを確かめてから、
// この値を新しい値にする。
export const STEP_JOB_SETUP_KEYS = ["needs", "runs-on", "timeout-minutes", "permissions"]
export const STEP_JOBS_SETUP_DIGEST = "12ea6fa197843b2d9f65410c2861d93f9d3ea5939a2235358981fb27cef76b1e"
export function stepJobsSetupDigest(jobs) {
  const ids = LOCAL_JOBS.filter((entry) => entry.mode === "steps").flatMap((entry) => entry.workflow)
  return createHash("sha256").update(JSON.stringify(ids.map((id) => [id, jobs.get(id)?.setup ?? null]))).digest("hex")
}
export function replacedJobsDigest(jobs) {
  return createHash("sha256").update(JSON.stringify(REPLACED_JOBS.map((id) => [id, jobs.get(id)?.source ?? null]))).digest("hex")
}

// preview（full-pair.sh）が共有のロックを持つ見込みの時間。手元の機械での測定はない。根拠は、1 台の GitHub の runner で
// 全件を 1 回実行した preview-full-run1 の 16 回（開始は 2026-12-07T20:46Z〜2026-12-11T06:59Z、UTC）の所要で、full-pair.sh はそれを 2 回実行する。
export const PREVIEW_HOLD = {
  runs: 2,
  minutesPerRunOnCiRunner: [166, 274],
  expectedHoldMinutes: [332, 548],
  basis: "preview-full-run1 (one full run on one GitHub-hosted runner), 16 runs started from 2026-12-07T20:46Z to 2026-12-11T06:59Z (UTC); not measured on a local machine",
}
const PREVIEW_OPT_IN = `preview runs scripts/verify/full-pair.sh, which holds the shared lock for two full runs (about ${PREVIEW_HOLD.expectedHoldMinutes.join(" to ")} minutes); ` +
  "run it with just ci --with-preview, or name it in the job list"

// quality.yml の最上位の key のうち、手元の実行に影響しないもの。ほかの key（env:、defaults: など）は終了コード 2。
// これらの値は比べない（key の名前だけを確かめる）。最上位の permissions: は、自分の permissions: がない job（static などの
// 手順の job、preview-scoped-lane、preview-full-lane、preview-full-review、quality-summary）に適用される。その値の変更で
// CI の結果が変わるかは GitHub で確かめておらず、変わっても local-ci は止まらない（PR #100 の 2 回目の差分のレビューの Low 1）。
export const TOP_LEVEL_KEYS = ["name", "on", "permissions", "concurrency", "jobs"]
// 手元で飛ばす action と、手元でその代わりになるもの。ほかの action は終了コード 2。
export const SKIPPED_ACTIONS = new Map([
  ["actions/checkout", "the job runs in a detached checkout of HEAD"],
  ["actions/setup-node", "local-ci checks that node is the version in .node-version"],
  ["actions/upload-artifact", "files inside the checkout are copied to <job>/artifacts/"],
])
// 飛ばす action の with: と手順の key のうち、CI の結果を変えないもの（null は値を問わない）。ほかの with:、値、手順の key は終了コード 2
// （例: upload-artifact の if-no-files-found: error は、files がなければ CI だけが失敗する。checkout の path: は、CI だけが
// 別のディレクトリに checkout し、後の手順が失敗する。PR #100 の 3 回目の差分のレビューの D3-1）。手順の if: は upload-artifact の
// always() だけを認める（checkout に always() があると、CI は前の手順が失敗した後にも checkout を実行し、既定の clean: true が
// 追跡されていないファイルを消すため、後の always() の手順が読むファイルが手元と変わる）。
// 比べないもの: action の版（`@<sha>`。Dependabot が変える。新しい major 版が既定値を変えると CI の結果が変わりうる。3 回目の
// 差分のレビューの Low 1）。checkout の fetch-depth: を指定しない job では、CI は 1 つの commit だけを取得し、手元の checkout は
// すべての履歴を持つため、履歴を読む手順は CI だけで失敗しうる。
export const SKIPPED_ACTION_WITH = new Map([
  ["actions/checkout", { ref: ["${{ github.sha }}"], "fetch-depth": ["0"], "persist-credentials": ["false"] }],
  ["actions/setup-node", { "node-version-file": [".node-version"], cache: ["npm"], "cache-dependency-path": null }],
  ["actions/upload-artifact", { name: null, path: null, "if-no-files-found": ["ignore", "warn"], "retention-days": null }],
])
const SKIPPED_STEP_KEYS = { line: null, name: null, id: null, uses: null, with: null, if: ["always()"] }
// 手順を実行する job の先頭の手順。手元は、どの手順よりも前に checkout を作り、node を確かめ、node_modules を複製する。CI では
// これらの手順の位置で用意される。このため、これらの手順を消す、後ろに動かす、2 回目を加えると、CI だけが用意のない状態で
// 手順を実行する（checkout がない、別の node、node_modules がない。checkout の 2 回目は既定の clean: true で git clean -ffdx を実行し、
// node_modules と作った物を消す）。checkout は 1 番目、setup-node は 2 番目、npm ci（SKIPPED_RUNS）は 3 番目だけを認める。
// upload-artifact は job に 1 つまでで、name は `<job>-${{ github.run_id }}` だけを認める（同じ run で同じ name を 2 回 upload すると、
// 2 回目の upload は失敗する）。PR #100 の 4 回目の差分のレビューの D4-1。
export const STEP_JOB_PREPARATION = ["actions/checkout", "actions/setup-node", "npm ci"]
export function stepJobStepProblems(id, job) {
  const problems = []
  const kind = (step) => step.uses ? step.uses.split("@")[0] : SKIPPED_RUNS.has(step.run) ? "npm ci" : null
  const kinds = job.steps.map(kind)
  for (const [index, expected] of STEP_JOB_PREPARATION.slice(0, 2).entries()) {
    if (kinds[index] !== expected) problems.push(`quality.yml job ${id} step ${index + 1} is ${index >= kinds.length ? "missing" : kinds[index] ?? "a run step"}; local-ci prepares the job as if step ${index + 1} were ${expected}`)
  }
  kinds.forEach((kind, index) => {
    const expected = STEP_JOB_PREPARATION.indexOf(kind)
    if (expected >= 0 && expected !== index) {
      problems.push(`${WORKFLOW}:${job.steps[index].line}: ${kind} as step ${index + 1} of job ${id} is not supported by local-ci (it prepares ${kind} before the first step; only step ${expected + 1} is allowed)`)
    }
    if (kind === "actions/upload-artifact" && kinds.indexOf(kind) !== index) {
      problems.push(`${WORKFLOW}:${job.steps[index].line}: a second actions/upload-artifact in job ${id} is not supported by local-ci (two uploads of the same name fail in CI)`)
    }
    if (kind === "actions/upload-artifact" && job.steps[index].with?.name !== `${id}-\${{ github.run_id }}`) {
      problems.push(`${WORKFLOW}:${job.steps[index].line}: actions/upload-artifact name ${JSON.stringify(job.steps[index].with?.name ?? null)} in job ${id} is not supported by local-ci (only ${id}-\${{ github.run_id }}, so that no two uploads in a run share a name)`)
    }
  })
  return problems
}

// 最上位の key を確かめる（parseWorkflow は jobs: の中だけを読むため、最上位の env: や defaults: は別に確かめる）。
export function topLevelProblems(text) {
  const problems = []
  text.split("\n").forEach((line, index) => {
    if (line.trim() === "" || line.startsWith("#") || /^\s/.test(line)) return
    const key = /^([A-Za-z0-9_-]+):(?:\s|$)/.exec(line)?.[1]
    if (!key) problems.push(`${WORKFLOW}:${index + 1}: unsupported top-level line for local-ci: ${line.trim()}`)
    else if (!TOP_LEVEL_KEYS.includes(key)) problems.push(`${WORKFLOW}:${index + 1}: top-level ${key} is not applied by local-ci`)
  })
  return problems
}

// .node-version の版と、このスクリプトの node（running）、手順が使う PATH の node（onPath）を比べる。
export function nodeProblems(nodeVersionFile, { running, onPath }) {
  const required = `v${nodeVersionFile.trim().replace(/^v/, "")}`
  const problems = []
  if (running !== required) problems.push(`local-ci runs on node ${running}; .node-version (used by CI's setup-node) requires ${required}. Put Node ${required} first on PATH`)
  if (onPath !== required) problems.push(`the node on PATH, which the job steps run, is ${onPath ?? "missing"}; .node-version requires ${required}`)
  return { required, problems }
}

const nodeOnPath = () => { try { return execFileSync("node", ["--version"], { encoding: "utf8" }).trim() } catch { return null } }

// package-lock.json（lock）の各 package の version と、root の node_modules に入っている version を比べる（範囲ではなく完全一致）。
// 入っていない optional または devOptional の package（別の OS 用など）は問題にしない。lock にない最上位の package（npm ci なら消える）は
// 問題にする。読めない node_modules のディレクトリ（中身を消された一時ディレクトリの worktree など）も、例外ではなく問題の行にする。
export function nodeModulesProblems(lock, root) {
  const problems = []
  const packages = lock?.packages ?? {}
  for (const [key, entry] of Object.entries(packages)) {
    if (!key.startsWith("node_modules/") || entry.link) continue
    let version = null
    try { version = JSON.parse(readFileSync(join(root, key, "package.json"), "utf8")).version ?? null } catch {}
    if (version === null) {
      if (!entry.optional && !entry.devOptional) problems.push(`${key}: missing (package-lock.json has ${entry.version})`)
    } else if (version !== entry.version) problems.push(`${key}: ${version} is installed (package-lock.json has ${entry.version})`)
  }
  const top = join(root, "node_modules")
  const list = (dir, label) => {
    try { return readdirSync(dir).filter((name) => !name.startsWith(".")) } catch (error) {
      problems.push(`${label}: cannot be read (${error.code ?? error.message})`)
      return []
    }
  }
  const names = existsSync(top) ? list(top, "node_modules").flatMap((name) =>
    name.startsWith("@") ? list(join(top, name), `node_modules/${name}`).map((sub) => `${name}/${sub}`) : [name]) : []
  for (const name of names) if (!packages[`node_modules/${name}`]) problems.push(`node_modules/${name}: not in package-lock.json`)
  return problems
}

const MODULES_HINT = "run npm ci in the working tree (local-ci copies its node_modules), then run local-ci again"
const modulesProblem = (problems, lockName) =>
  `node_modules differs from ${lockName} in ${problems.length} package${problems.length === 1 ? "" : "s"}: ${problems.slice(0, 10).join("; ")}${problems.length > 10 ? "; …" : ""}. ${MODULES_HINT}`

const indentOf = (line) => line.length - line.trimStart().length
// 引用符のない値は、YAML と同じく " #" 以降を注釈として除く（uses: の "# v7.0.1" など）。
const scalar = (value) => /^(['"]).*\1$/.test(value) ? value.slice(1, -1) : value.replace(/\s+#.*$/, "")

// quality.yml の書き方の範囲（job、job の if:、outputs:、steps の項目と、その env: と with:、ブロックの文字列 |）だけを読む。
// 範囲外の行があれば、行番号を付けて例外にする。job の source は、job の行（空行と、注釈だけの行を除き、行末の空白を除く）。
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
      if (line.trim() === "" || indentOf(line) > block.indent) {
        block.lines.push(line)
        if (line.trim()) job.source.push(line.trimEnd())
        continue
      }
      finishBlock()
    }
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue
    if (indentOf(line) === 0) break
    let match
    if ((match = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line))) {
      job = { id: match[1], line: index + 1, if: null, keys: [], steps: [], outputs: {}, source: [line.trimEnd()], setup: [] }
      jobs.set(job.id, job)
      section = null; step = null; map = null
      continue
    }
    if (!job) unsupported(index)
    job.source.push(line.trimEnd())
    const key = /^ {4}([A-Za-z0-9_-]+):/.exec(line)?.[1] ?? section
    if (STEP_JOB_SETUP_KEYS.includes(key)) job.setup.push(line.trimEnd())
    if ((match = /^ {4}([A-Za-z0-9_-]+):(?:\s+(.*))?$/.exec(line))) {
      job.keys.push(match[1])
      if (match[1] === "if") job.if = match[2].trim()
      section = match[1]
      step = null; map = null
      continue
    }
    if (section === "outputs" && (match = /^ {6}([A-Za-z0-9_-]+):\s+(.*)$/.exec(line))) { job.outputs[match[1]] = scalar(match[2].trim()); continue }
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
      if (job) problems.push(...stepJobStepProblems(entry.workflow[0], job))
    }
  }
  const setupDigest = stepJobsSetupDigest(jobs)
  if (LOCAL_JOBS.filter((entry) => entry.mode === "steps").every((entry) => jobs.has(entry.workflow[0])) && setupDigest !== STEP_JOBS_SETUP_DIGEST) {
    problems.push(`quality.yml step job settings changed (digest ${setupDigest}, local-ci expects ${STEP_JOBS_SETUP_DIGEST}): ` +
      `local-ci does not apply ${STEP_JOB_SETUP_KEYS.join(", ")}; check that each changed job still runs when selected (no job in needs can be skipped), ` +
      `on an Ubuntu runner, with enough time and permissions for its steps, then update STEP_JOBS_SETUP_DIGEST in ${relativeSelf()}`)
  }
  if (REPLACED_JOBS.every((id) => jobs.has(id))) {
    const digest = replacedJobsDigest(jobs)
    if (digest !== REPLACED_JOBS_DIGEST) {
      problems.push(`quality.yml replaced jobs changed (digest ${digest}, local-ci expects ${REPLACED_JOBS_DIGEST}): ` +
        `check that the local plan, scripts/verify/full-pair.sh and the local summary still do what ${REPLACED_JOBS.join(", ")} do, ` +
        `then update REPLACED_JOBS_DIGEST in ${relativeSelf()}`)
    }
  }
  if (jobs.has("plan")) {
    const outputs = jobs.get("plan").outputs
    for (const [name, expected] of Object.entries(PLAN_OUTPUTS)) {
      if (outputs[name] !== expected) problems.push(`quality.yml plan output ${name} is ${JSON.stringify(outputs[name] ?? null)} (local-ci expects ${JSON.stringify(expected)})`)
    }
    for (const name of Object.keys(outputs)) if (!(name in PLAN_OUTPUTS)) problems.push(`quality.yml plan output ${name} is not known to local-ci`)
  }
  return problems
}

const relativeSelf = () => "scripts/verify/local-ci.mjs"
const SKIPPED_RUNS = new Map([
  ["npm ci", "node_modules is a copy of the working tree's node_modules, checked against HEAD's package-lock.json"],
  ["npm ci --ignore-scripts", "node_modules is a copy of the working tree's node_modules, checked against HEAD's package-lock.json"],
])

// 1 つの手順を、手元で実行するコマンドか、飛ばす理由にする。手元で実行できない書き方は例外にする。
export function localStep(step, { runnerTemp, platform = process.platform }) {
  const name = step.name ?? step.run ?? step.uses
  if (step.uses) {
    const action = step.uses.split("@")[0]
    if (!SKIPPED_ACTIONS.has(action)) {
      throw new Error(`${WORKFLOW}:${step.line}: action ${action} is not supported by local-ci (it skips only ${[...SKIPPED_ACTIONS.keys()].join(", ")})`)
    }
    if (action === "actions/setup-node" && (step.with?.["node-version-file"] !== ".node-version" || step.with?.["node-version"] !== undefined)) {
      throw new Error(`${WORKFLOW}:${step.line}: actions/setup-node without node-version-file: .node-version is not supported by local-ci (it checks node against .node-version)`)
    }
    for (const [key, value] of Object.entries(step)) {
      const rule = SKIPPED_STEP_KEYS[key]
      if (rule === undefined || (rule && !(action === "actions/upload-artifact" && rule.includes(value)))) {
        throw new Error(`${WORKFLOW}:${step.line}: step key ${key}${key === "if" ? ` ${value}` : ""} of ${action} is not supported by local-ci (it skips the action)`)
      }
    }
    for (const [key, value] of Object.entries(step.with ?? {})) {
      const rule = SKIPPED_ACTION_WITH.get(action)[key]
      if (rule === undefined || (rule && !rule.includes(value))) {
        throw new Error(`${WORKFLOW}:${step.line}: ${action} with ${key}: ${JSON.stringify(value)} is not supported by local-ci (it skips the action)`)
      }
    }
    const artifacts = action === "actions/upload-artifact" && typeof step.with?.path === "string"
      ? step.with.path.split("\n").map((path) => path.trim()).filter(Boolean) : []
    return { name, action: "skip", reason: `GitHub action ${action}: ${SKIPPED_ACTIONS.get(action)}`, artifacts }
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

// plan の結果（plan.mjs の JSON。null は範囲を決められなかった場合で、CI と同じくすべてを選ぶ）と引数から、
// CI が実行する job（planned）と、手元で実行する job（run）を決める。plan では、preview は withPreview の場合だけ run に入る。
export function selectJobs(argument, plan, { withPreview = false } = {}) {
  const planned = plan === null ? new Set(RUNNABLE) : new Set(LOCAL_JOBS.filter((entry) => entry.select?.(plan)).map((entry) => entry.job))
  if (argument === "plan") return { planned, run: new Set([...planned].filter((job) => job !== "preview" || withPreview)) }
  if (withPreview) throw new Error("--with-preview applies only to plan; name preview in the job list instead")
  const names = argument.split(",").map((name) => name.trim()).filter(Boolean)
  const unknown = names.filter((name) => !RUNNABLE.includes(name))
  if (!names.length || unknown.length) throw new Error(`unknown job ${unknown.join(", ") || "(none)"}; use plan or ${RUNNABLE.join(", ")}`)
  return { planned, run: new Set(names) }
}

// 各 job の状態と全体の結果。plan が選んだが実行しなかった job は not-run（理由つき）で、全体は incomplete になる。
// results は実行した job の結果（status は pass、fail、interrupted）。
export function jobStatuses({ argument, planned, run, results, planResolved, interrupted }) {
  const failed = [...results.values()].some((result) => result.status !== "pass")
  const jobs = LOCAL_JOBS.filter((entry) => entry.select).map((entry) => {
    const result = results.get(entry.job)
    const base = { job: entry.job, workflowJobs: entry.workflow }
    if (result) return { ...base, status: result.status, exit: result.exit, seconds: result.seconds, failedStep: result.failedStep }
    if (run.has(entry.job)) return { ...base, status: "not-run", reason: "local-ci stopped before this job ran" }
    if (planned.has(entry.job)) return { ...base, status: "not-run", reason: entry.job === "preview" && argument === "plan" ? PREVIEW_OPT_IN : "not in the requested job list" }
    return { ...base, status: "not-selected" }
  })
  const notRun = jobs.some((job) => job.status === "not-run")
  const status = interrupted ? "interrupted" : failed ? "fail" : notRun ? "incomplete" : "pass"
  const plan = LOCAL_JOBS.find((entry) => entry.mode === "plan")
  const summary = LOCAL_JOBS.find((entry) => entry.mode === "summary")
  return {
    status,
    jobs: [{ job: plan.job, workflowJobs: plan.workflow, status: planResolved ? "pass" : "not-resolved" }, ...jobs, { job: summary.job, workflowJobs: summary.workflow, status }],
  }
}

// 実行する job のうち、quality.yml の手順を実行する job のすべての手順を、手元の手順にする（どの job も始める前）。
// 手元で実行できない手順があれば例外にする。
export function stepPlans(jobs, run) {
  return new Map(LOCAL_JOBS.filter((entry) => run.has(entry.job) && entry.mode === "steps")
    .map((entry) => [entry.job, jobs.get(entry.workflow[0]).steps.map((step) => localStep(step, { runnerTemp: "<runner-temp>" }))]))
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
  // すべての手順を、最初の手順を実行する前に手元の手順にする（手元で実行できない手順があれば、何も実行せずに終了コード 2）
  let locals
  try { locals = jobs.get(jobId).steps.map((step) => localStep(step, { runnerTemp })) } catch (error) {
    appendFileSync(log, `${error.message}\n`)
    return 2
  }
  for (const [index, local] of locals.entries()) {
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
  const withPreview = args.includes("--with-preview")
  const positional = args.filter((arg) => arg !== "--dry-run" && arg !== "--with-preview")
  if (positional.length > 1 || positional.some((arg) => arg.startsWith("--"))) {
    process.stderr.write("usage: node scripts/verify/local-ci.mjs [plan | <job>,<job>...] [--with-preview] [--dry-run]\n       node scripts/verify/local-ci.mjs --unit-tests\n")
    return 2
  }
  const argument = positional[0] ?? "plan"
  const head = git(["rev-parse", "HEAD"], root)
  const dirty = git(["status", "--porcelain"], root).split("\n").filter(Boolean).length
  const lockFile = join(realpathSync(resolve(root, git(["rev-parse", "--git-common-dir"], root))), "flow-design-verify.lock")
  const onPath = nodeOnPath()
  const node = nodeProblems(git(["show", `${head}:.node-version`], root), { running: process.version, onPath })
  const nodeRecord = { required: node.required, running: process.version, onPath }
  const workflowText = git(["show", `${head}:${WORKFLOW}`], root)
  const jobs = parseWorkflow(workflowText)
  const problems = [...node.problems, ...topLevelProblems(workflowText), ...checkCorrespondence(jobs)]
  let selection = null
  let plans = null
  if (!problems.length) {
    let base = null
    try { base = git(["merge-base", "HEAD", "origin/main"], root) } catch {}
    const plan = base ? JSON.parse(execFileSync(process.execPath, ["scripts/quality/plan.mjs", base, head], { cwd: root, encoding: "utf8" })) : null
    try {
      selection = { plan, ...selectJobs(argument, plan, { withPreview }) }
      plans = stepPlans(jobs, selection.run)
    } catch (error) { problems.push(error.message) }
  }
  if (problems.length) {
    emit({ event: "summary", status: "error", head, node: nodeRecord, problems })
    return 2
  }
  const { plan, planned, run } = selection
  const planReason = plan ? null : "origin/main is not available; every job is selected, as in CI for an unresolved range"
  const out = join(root, ".just", "ci", `${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}-${head.slice(0, 8)}`)
  const planSummary = plan && { base: plan.base, files: plan.files.length, full: plan.full, preview: plan.preview, site: plan.site,
    registry: plan.registry, skills: plan.skills, skillsFixtures: plan.skillsFixtures, scopedLanes: plan.scopedLanes, dateCandidate: plan.dateCandidate }
  const notRun = [...planned].filter((job) => !run.has(job))
  emit({ event: "start", head, dirty, node: nodeRecord, lock: lockFile, plan: planSummary, planReason, planned: [...planned], selected: [...run], notRun, out: dryRun ? null : out })
  const previewNotice = { event: "notice", job: "preview", lock: lockFile, hold: PREVIEW_HOLD,
    message: `preview holds the shared lock for two full runs, expected ${PREVIEW_HOLD.expectedHoldMinutes.join(" to ")} minutes; other Playwright sessions on this machine wait for it` }
  if (dryRun) {
    for (const entry of LOCAL_JOBS.filter((item) => run.has(item.job))) {
      const steps = entry.mode === "steps"
        ? plans.get(entry.job).map((local) => local.action === "run" ? { name: local.name, action: "run" } : { name: local.name, action: "skip", reason: local.reason })
        : [{ name: "scripts/verify/full-pair.sh <out> <PREVIEW_TEST_PORT>", action: "run" }]
      if (entry.mode === "full-pair") emit(previewNotice)
      emit({ event: "dry-run", job: entry.job, workflowJobs: entry.workflow, lock: Boolean(entry.lock || entry.mode === "full-pair"), steps })
    }
    return 0
  }
  // node_modules を複製する job があれば、複製の前に HEAD の package-lock.json と比べる
  const needsModules = (entry) => entry.mode === "full-pair" || jobs.get(entry.workflow[0]).steps.some((step) => SKIPPED_RUNS.has(step.run))
  if (LOCAL_JOBS.some((entry) => run.has(entry.job) && needsModules(entry))) {
    const modules = existsSync(join(root, "node_modules"))
      ? nodeModulesProblems(JSON.parse(git(["show", `${head}:package-lock.json`], root)), root) : ["node_modules: missing"]
    if (modules.length) {
      emit({ event: "summary", status: "error", head, node: nodeRecord, problems: [modulesProblem(modules, "HEAD's package-lock.json")] })
      return 2
    }
  }
  mkdirSync(out, { recursive: true })
  if (plan) writeFileSync(join(out, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`)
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
      if (needsModules(entry)) {
        // macOS は APFS の複製（clonefile）、Linux は reflink（できなければ通常の複製）。node_modules の symlink は Vite が読めない。
        execFileSync("cp", process.platform === "darwin" ? ["-cR", join(root, "node_modules"), checkout] : ["-R", "--reflink=auto", join(root, "node_modules"), checkout])
      }
      if (interrupted) exit = 128
      else if (entry.mode === "full-pair") {
        emit(previewNotice)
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

  await Promise.all(LOCAL_JOBS.filter((entry) => run.has(entry.job)).map(runJob))
  const removed = []
  for (const checkout of checkouts) {
    try { git(["worktree", "remove", "--force", checkout], root); removed.push(checkout) } catch (error) { appendFileSync(join(out, "cleanup.log"), `${checkout}: ${error.message}\n`) }
  }
  const { status, jobs: jobsSummary } = jobStatuses({ argument, planned, run, results, planResolved: plan !== null, interrupted })
  const summary = { event: "summary", status, head, dirty, node: nodeRecord, lock: lockFile, plan: planSummary, planReason, jobs: jobsSummary, out,
    checkoutsRemoved: removed.length === checkouts.length }
  writeFileSync(join(out, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`)
  emit(summary)
  if (interrupted) return interrupted === "SIGINT" ? 130 : 143
  return status === "fail" ? 1 : status === "incomplete" ? 3 : 0
}

// `just test`: 作業ツリーで、ブラウザを使わない test を実行する。static の job の手順のうち、quality:plan:test、
// test:tokens、registry:verify（artifact-integrity の test が使う registry/dist を作る）と、すべての `node --test` の手順
// （このスクリプトの test を含む）。手順は quality.yml から読むため、CI の一覧と変わらない。
// 各コマンドの出力は .just/test/<時刻>/<番号>.log に残し、標準出力には JSON の行（件数と終了コード）だけを出す。
export function unitTestCommands(jobs) {
  const runs = jobs.get("static").steps.map((step) => step.run).filter(Boolean)
  const wanted = ["npm run quality:plan:test", "npm run test:tokens", "npm run registry:verify"]
  for (const run of wanted) if (!runs.includes(run)) throw new Error(`quality.yml static no longer runs ${run}; update ${relativeSelf()}`)
  return [...wanted, ...runs.filter((run) => run.startsWith("node --test "))]
}

async function unitTests(root) {
  // CI と同じ Node.js、最上位の key、package-lock.json の node_modules でなければ、実行せずに終了コード 2
  const workflowText = readFileSync(join(root, WORKFLOW), "utf8")
  const onPath = nodeOnPath()
  const node = nodeProblems(readFileSync(join(root, ".node-version"), "utf8"), { running: process.version, onPath })
  const nodeRecord = { required: node.required, running: process.version, onPath }
  const problems = [...node.problems, ...topLevelProblems(workflowText)]
  if (!problems.length) {
    const modules = existsSync(join(root, "node_modules")) ? nodeModulesProblems(JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")), root) : ["node_modules: missing"]
    if (modules.length) problems.push(modulesProblem(modules, "package-lock.json"))
  }
  if (problems.length) {
    emit({ event: "summary", status: "error", node: nodeRecord, problems })
    return 2
  }
  const commands = unitTestCommands(parseWorkflow(workflowText))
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
  emit({ event: "summary", status: failed ? "fail" : "pass", node: nodeRecord, commands: commands.length, failed, out })
  return failed ? 1 : 0
}

const directRun = process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(SELF)
if (directRun) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code }, (error) => {
    process.stderr.write(`${error.stack}\n`)
    process.exitCode = 2
  })
}
