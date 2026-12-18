#!/usr/bin/env node
// `just ci` の本体。GitHub Actions の Quality（.github/workflows/quality.yml）の job を、手元で並列に実行する。
//
// 使い方（リポジトリの中で）:
//   node scripts/verify/local-ci.mjs [plan | <job>,<job>...] [--with-preview] [--dry-run]
//     plan（既定）: CI と同じ plan（scripts/quality/plan.mjs、origin/main との merge-base から HEAD までの差分）が選ぶ job。
//       origin/main がなく範囲を決められない場合は、CI と同じくすべての job（skills-package と skills-fixtures は、CI と
//       同じく、HEAD がその job の領域の file を 1 つでも追跡する場合だけ）。ただし preview は、--with-preview を付けた
//       場合だけ実行する（共有の排他ロックを全件の 2 回の実行の間持つため。下の PREVIEW_HOLD）。付けない場合、plan が選んだ
//       preview は not-run と記録し、全体の結果は incomplete（終了コード 3）になる
//     <job>,<job>...: 指定した job だけ（static、registry-install、site-browser、skills-package、skills-fixtures、preview）。
//       plan が選ぶ job のうち指定しなかったものは not-run と記録し、全体の結果は incomplete になる
//     --dry-run: 選んだ job と、各 job で実行する手順・飛ばす手順を出力し、実行しない
//   node scripts/verify/local-ci.mjs --unit-tests
//     作業ツリーで、ブラウザを使わない test を実行する（`just test`。下の unitTestCommands）
//
// 方式:
//   - quality.yml の各 key を、手元で実行するか、決まった値か digest と比べるか、終了コード 2 で止める。key ごとの表は
//     scripts/verify/local-ci-keys.md にあり、local-ci.test.mjs がその表と quality.yml とこのスクリプトを照らし合わせる。
//     規則の集合は次のとおりで、どれかに合わなければ、何も実行せずに終了コード 2 で終わる（quality.yml が変わったのに、
//     このスクリプトが古い対応で実行することを防ぐ）:
//       LOCAL_JOBS（quality.yml の job の対応と、選択の条件 if: の完全な一致）、PLAN_OUTPUTS（plan の outputs）、
//       REPLACED_JOBS_DIGEST（手元の別の処理が代わる 9 つの job、plan、preview の 7 つ、quality-summary の行）、
//       TOP_LEVEL_KEYS と WORKFLOW_SETTINGS_DIGEST（最上位の key と、name:、on:、permissions:、concurrency: の行）、
//       STEP_JOB_KEYS と STEP_JOBS_SETUP_DIGEST（手順を実行する 5 つの job の key と、needs:、runs-on:、timeout-minutes:、
//       permissions: の行）、STEP_JOB_PREPARATION（checkout、setup-node、npm ci は 1〜3 番目の手順に 1 回だけ。upload-artifact は
//       job に 1 つで、name は `<job>-${{ github.run_id }}`）、RUN_STEP_KEYS（実行する手順の key。式は ${{ runner.temp }} だけ）、
//       SKIPPED_ACTIONS、SKIPPED_STEP_KEYS、SKIPPED_ACTION_WITH（飛ばす action、その手順の key、with: の key と値）、
//       SKIPPED_STEPS_DIGEST（飛ばす手順の行。action の版を含む）、parseWorkflow が読む YAML の書き方（anchor、alias、tag、
//       手順の flow の値、tab の字下げ、重複した key などは範囲外）。
//     選んだ job のすべての手順を、どの job も始める前に確かめる。
//   - 実行する Node.js は、.node-version（CI の setup-node が使う版）と同じでなければならない。このスクリプトの node と、
//     手順が使う PATH の node の両方を確かめ、違えば終了コード 2。版は start と summary に記録する。
//   - node_modules は、作業ツリーの node_modules を複製する。複製の前に、HEAD の package-lock.json の各 package の version と、
//     node_modules に入っている version を比べ、違えば終了コード 2（npm ci を実行してから、もう一度実行する）。
//   - static、registry-install、site-browser、skills-package、skills-fixtures は、quality.yml のその job の `run:` を
//     そのまま実行する。CI と同じく、失敗した手順で job を止める。飛ばす手順は次のものだけである:
//       `uses:` の actions/checkout（1 番目の手順）、actions/setup-node（2 番目の手順。`node-version-file: .node-version` の
//       場合だけ）、actions/upload-artifact（job に 1 つ）（SKIPPED_ACTIONS）。ほかの action は終了コード 2。これらの手順の key は
//       SKIPPED_STEP_KEYS、with: の key と値は SKIPPED_ACTION_WITH が認めるものだけで、手順の行（action の版を含む）は
//       SKIPPED_STEPS_DIGEST と比べる。
//       `npm ci`（3 番目の手順。上の node_modules の複製）。
//       `node scripts/verify/apt-sources.mjs prune`（Ubuntu の apt の設定。Linux 以外だけ飛ばす）。
//   - CI との環境の違い（local-ci は止めない。local-ci-keys.md の「環境の違い」）: pull_request の CI は branch と main の
//     merge commit を検品し、local-ci は HEAD を検品する（main の変更と合わさって、CI だけが失敗しうる。GitHub の main に合わせた
//     origin/main を merge した commit で just ci を実行すれば、CI と同じ merge の内容を検品できる）。手順は手元の macOS で実行し、CI は Ubuntu で実行する
//     （大文字と小文字を区別しない file system、BSD の sed や date などの tool、PATH の bash の版が違う）。fetch-depth: 0 のない
//     checkout では、CI は 1 つの commit だけを持ち、手元の checkout はすべての履歴を持つ。手順の環境変数は、呼び出した shell の
//     環境（just が set dotenv-load で読む .env の値と TZ を含む）に CI=true と RUNNER_TEMP を加えたもので、local-ci は
//     GITHUB_ACTIONS などの GITHUB_* と、RUNNER_TEMP 以外の RUNNER_* を設定しない（呼び出した shell や .env にあれば、
//     そのまま渡る）。upload-artifact は、" : < > | * ? と CR、LF を含む file の path を拒んで失敗する（actions/toolkit の
//     upload の検証からの推測）が、手元は file 名を確かめずに写す。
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

import { trackedFilesOf, unresolvedSkillsScope } from "../quality/plan.mjs"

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
// 使うため、別の出力を割り当てると CI だけが別の job を実行する（PR #100 の差分のレビューの L3）。ほかの 4 つのうち、
// preview_groups、date_only、base_sha は preview の job が使い（手元では full-pair.sh が代わり、使わない）、unselected_jobs は
// quality-summary が verdict に記録する（手元では、範囲を決められない場合の planReason に同じ job と理由を書く）。
export const SELECTION_OUTPUTS = ["full", "preview", "scoped_lanes", "site", "registry", "skills", "skills_fixtures"]
export const PLAN_OUTPUTS = {
  ...Object.fromEntries(SELECTION_OUTPUTS.map((name) => [name, `\${{ steps.scope.outputs.${name} }}`])),
  preview_groups: "${{ steps.scope.outputs.preview_groups }}",
  date_only: "${{ steps.date_ready.outputs.date_only }}",
  base_sha: "${{ steps.scope.outputs.base_sha }}",
  unselected_jobs: "${{ steps.scope.outputs.unselected_jobs }}",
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
export const REPLACED_JOBS_DIGEST = "171bb33962e1271dcedf42ce37417839681b96e40405450958e2572259aa78ea"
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
const skippedStep = (step) => step.uses !== undefined || SKIPPED_RUNS.has(step.run)
export function skippedStepsDigest(jobs) {
  const ids = LOCAL_JOBS.filter((entry) => entry.mode === "steps").flatMap((entry) => entry.workflow)
  return createHash("sha256").update(JSON.stringify(ids.map((id) => {
    const job = jobs.get(id)
    return [id, job ? job.steps.flatMap((step, index) => skippedStep(step) ? [job.stepLines[index]] : []) : null]
  }))).digest("hex")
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

// quality.yml の最上位の key のうち、local-ci が読むもの。ほかの key（run-name:、env:、defaults: など）は終了コード 2。
// name:、on:、permissions:、concurrency: は適用しない。その行（入れ子の行を含む。空行、行末の空白、YAML の注釈だけの行は除く）の
// sha256 が変われば終了コード 2（WORKFLOW_SETTINGS_DIGEST。PR #100 の 4 回目の差分のレビューへの対応で、2 回目の差分の
// レビューの Low 1 の「値は比べない」をやめた）。最上位の permissions: は、自分の permissions: がない job（static などの手順の job、
// preview-scoped-lane、preview-full-lane、preview-full-review、quality-summary）に適用される。
// 更新の手順: 終了コード 2 の行（と local-ci.test.mjs の失敗）が新しい値を示す。CI がこの workflow をすべての pull request と
// main への push で始めること、自分の permissions: がない job の手順に足りる権限があること、concurrency: が取り消すのは同じ ref の
// 新しい run がある run だけであることを確かめてから、この値を新しい値にする。
export const TOP_LEVEL_KEYS = ["name", "on", "permissions", "concurrency", "jobs"]
export const WORKFLOW_SETTINGS_DIGEST = "7eda71ce7c4efaf3418ec5f4e362461a2a370f1d3a0b42598d3cd640f9556e28"
// 手元で飛ばす action と、手元でその代わりになるもの。ほかの action は終了コード 2。
export const SKIPPED_ACTIONS = new Map([
  ["actions/checkout", "the job runs in a detached checkout of HEAD"],
  ["actions/setup-node", "local-ci checks that node is the version in .node-version"],
  ["actions/upload-artifact", "files inside the checkout are copied to <job>/artifacts/"],
])
// 飛ばす action の with: のうち、CI の結果を変えないもの。配列は認める値で、null は値を問わないが、その行は SKIPPED_STEPS_DIGEST に
// 入る（変われば終了コード 2）。ほかの with: の key と値は終了コード 2（例: upload-artifact の if-no-files-found: error は、files が
// なければ CI だけが失敗する。checkout の path: は、CI だけが別のディレクトリに checkout し、後の手順が失敗する。PR #100 の 3 回目の
// 差分のレビューの D3-1）。upload-artifact の name: は、下の stepJobStepProblems が `<job>-${{ github.run_id }}` だけを認める。
export const SKIPPED_ACTION_WITH = new Map([
  ["actions/checkout", { ref: ["${{ github.sha }}"], "fetch-depth": ["0"], "persist-credentials": ["false"] }],
  ["actions/setup-node", { "node-version-file": [".node-version"], cache: ["npm"], "cache-dependency-path": null }],
  ["actions/upload-artifact", { name: null, path: null, "if-no-files-found": ["ignore", "warn"], "retention-days": null }],
])
// 手順を実行する job の key。if: は LOCAL_JOBS の conditions と完全に比べ、steps: の手順を実行し、ほかの 4 つは
// STEP_JOBS_SETUP_DIGEST で比べる。ほかの key（name:、env:、strategy:、container:、services:、outputs: など）は終了コード 2。
export const STEP_JOB_KEYS = ["needs", "if", "runs-on", "timeout-minutes", "steps", "permissions"]
// 実行する手順（run:）の key。ほかの key（id:、if:、continue-on-error:、working-directory:、timeout-minutes:、with: など）は
// 終了コード 2。手順の timeout-minutes: は手元で適用できないため止める。id: は、手順を実行する job では、それを読む式も job の
// outputs: も終了コード 2 のため、使い道がなく止める（PR #100 の 4 回目の差分のレビューへの対応。それまでは両方を受け入れて
// 適用しなかった）。
export const RUN_STEP_KEYS = ["name", "run", "shell", "env"]
// 飛ばす手順（uses:）の key。null は値を問わないが、その行は SKIPPED_STEPS_DIGEST に入る。if: は upload-artifact の always() だけを
// 認める（checkout に always() があると、CI は前の手順が失敗した後にも checkout を実行し、既定の clean: true が追跡されていない
// ファイルを消すため、後の always() の手順が読むファイルが手元と変わる）。ほかの key（id: など）は終了コード 2。
export const SKIPPED_STEP_KEYS = { name: null, uses: null, with: null, if: ["always()"] }
// 飛ばす手順（actions/checkout、actions/setup-node、actions/upload-artifact と、SKIPPED_RUNS の npm ci）の行（入れ子の行と
// ブロックの行を含む。空行、行末の空白、YAML の注釈だけの行は除く）の sha256。action の版（`@<sha>`）、with: の値、手順の
// name: と if: が変われば終了コード 2（PR #100 の 4 回目の差分のレビューへの対応。それまでは版と、上の null の with: の値を
// 比べなかった）。Dependabot が action の版を変える PR では、REPLACED_JOBS_DIGEST と同じく、この値を更新するまで static の
// local-ci.test.mjs が失敗する。2 つの値を更新すれば、local-ci.test.mjs も通る（test は 3 つの action の uses: の値を quality.yml
// から読み、SHA を書かない。PR #100 の 5 回目の差分のレビューの L1）。
// 更新の手順: 終了コード 2 の行が新しい値を示す。版が変わったなら、その版の release notes で、quality.yml が指定しない input の
// 既定値と、指定した input の意味が変わっていないことを確かめる。with: の値、name:、if: が変わったなら、その値で CI の手順が
// 失敗しないことを確かめる。それから、この値を新しい値にする。
export const SKIPPED_STEPS_DIGEST = "4926fb7b6ba6b1019138de928b492ff8792c07333862d1d8405acb3354ccd14f"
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

// YAML のブロックの文字列（| と >）を始める行。digest は YAML の注釈だけの行を除くため、ブロックの中の `#` の行を区別できない。
// digest だけで比べる場所（最上位、job の key の値と入れ子の行）では範囲外にする。
const BLOCK_SCALAR = /(?:^-|:)\s+[|>][-+0-9]*\s*(?:#.*)?$/

// 最上位の key を確かめる（parseWorkflow は jobs: の中だけを読むため、最上位の env: や defaults: は別に確かめる）。
// 同じ key の 2 回目と、jobs: の外の tab の字下げとブロックの文字列も止める。
export function topLevelProblems(text) {
  const problems = []
  const seen = new Set()
  let section = null
  text.split("\n").forEach((line, index) => {
    if (line.trim() === "" || line.trimStart().startsWith("#")) return
    const at = `${WORKFLOW}:${index + 1}`
    if (/^\s/.test(line)) {
      if (section !== "jobs" && (/^\s*\t/.test(line) || BLOCK_SCALAR.test(line.trim()))) problems.push(`${at}: unsupported syntax for local-ci: ${line.trim()}`)
      return
    }
    const key = /^([A-Za-z0-9_-]+):(?:\s|$)/.exec(line)?.[1] ?? null
    section = key
    if (!key) problems.push(`${at}: unsupported top-level line for local-ci: ${line.trim()}`)
    else if (seen.has(key)) problems.push(`${at}: top-level ${key} appears twice, which local-ci does not read`)
    else if (!TOP_LEVEL_KEYS.includes(key)) problems.push(`${at}: top-level ${key} is not applied by local-ci`)
    else if (BLOCK_SCALAR.test(line.trim())) problems.push(`${at}: unsupported syntax for local-ci: ${line.trim()}`)
    if (key) seen.add(key)
  })
  return problems
}

// 最上位の name:、on:、permissions:、concurrency: の行（jobs: の外の行。空行と YAML の注釈だけの行を除き、行末の空白を除く）の sha256
export function workflowSettingsDigest(text) {
  const lines = []
  let section = null
  for (const line of text.split("\n")) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue
    if (!/^\s/.test(line)) section = /^([A-Za-z0-9_-]+):/.exec(line)?.[1] ?? null
    if (section !== "jobs") lines.push(line.trimEnd())
  }
  return createHash("sha256").update(JSON.stringify(lines)).digest("hex")
}
export function workflowSettingsProblems(text) {
  const digest = workflowSettingsDigest(text)
  if (digest === WORKFLOW_SETTINGS_DIGEST) return []
  return [`quality.yml top-level settings changed (digest ${digest}, local-ci expects ${WORKFLOW_SETTINGS_DIGEST}): local-ci does not apply ` +
    `${TOP_LEVEL_KEYS.filter((key) => key !== "jobs").join(", ")}; check that CI still starts this workflow for every pull request and for pushes to main, ` +
    `that the jobs without their own permissions still have what their steps need, and that a run is cancelled only by a newer run of the same ref, ` +
    `then update WORKFLOW_SETTINGS_DIGEST in ${relativeSelf()}`]
}

// quality.yml の全文を確かめる（main と local-ci.test.mjs が使う）。読めない書き方、最上位、対応の不一致の問題の行と、読んだ job を返す。
export function workflowProblems(text) {
  let jobs = null
  try { jobs = parseWorkflow(text) } catch (error) { return { jobs, problems: [error.message] } }
  return { jobs, problems: [...topLevelProblems(text), ...workflowSettingsProblems(text), ...checkCorrespondence(jobs)] }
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

// 行頭の空白の数（YAML の字下げは空白だけ。tab の字下げは範囲外にする）
const indentOf = (line) => /^ */.exec(line)[0].length
// 手順の値。引用符のない値は、YAML と同じく " #" 以降を注釈として除く（uses: の "# v7.0.1" など）。YAML での意味がこの読み方と
// 変わる値（flow の [] と {}、anchor、alias、tag、予約された文字で始まる値、": " を含む値、escape のある "" と閉じない引用符）は
// fail を呼ぶ。'' の中の '' は ' にする。引用符のない値のうち YAML が null、bool、数として読むものは、coreSchemaText で GitHub の
// runner と同じ文字列にする。
function scalar(value, fail) {
  if (value.startsWith("'")) {
    const match = /^'((?:[^']|'')*)'(?:\s+#.*)?$/.exec(value)
    if (!match) fail()
    return match[1].replaceAll("''", "'")
  }
  if (value.startsWith('"')) {
    const match = /^"([^"\\]*)"(?:\s+#.*)?$/.exec(value)
    if (!match) fail()
    return match[1]
  }
  const plain = value.replace(/\s+#.*$/, "")
  if (/^[[\]{},#&*!|>%@`]/.test(plain) || /^[-?:](?:\s|$)/.test(plain) || /:(?:\s|$)/.test(plain)) fail()
  return coreSchemaText(plain, fail)
}
// 引用符のない値のうち、YAML 1.2 の core schema で null、bool、数になるもの。GitHub の runner は、これらを型の付いた値として読み
// （actions/runner の src/Sdk/WorkflowParser/YamlObjectReader.cs の MatchNull、MatchBoolean、MatchInteger、MatchFloat）、文字列が要る
// key（env:、with:、run:、name: など）では文字列に戻す（TemplateReader.cs。null は ""、bool は "true" か "false"、数は double の
// ToString("G15")）。手元も同じ文字列にする: 3.10 は "3.1"、1.0 は "1"、010 は "10"、1e3 は "1000"、0x10 は "16"、0o10 は "8"、~ と
// null は ""、True は "true"。G15 の文字列を値の書き方から確実に求められない数（有効数字が 15 桁を超える、指数表記になる大きさ、-0、
// 8 桁を超えるか Int32 を超える 16 進と 11 桁を超えるか Int32 を超える 8 進、.inf、.nan）は fail を呼ぶ（PR #100 の 5 回目の差分の
// レビューの L3。それまでは、手元だけが書いたままの文字列を使った）。
function coreSchemaText(plain, fail) {
  if (/^(?:~|null|Null|NULL)$/.test(plain)) return ""
  if (/^(?:true|True|TRUE)$/.test(plain)) return "true"
  if (/^(?:false|False|FALSE)$/.test(plain)) return "false"
  const radix = /^0x[0-9a-fA-F]+$/.test(plain) ? 16 : /^0o[0-7]+$/.test(plain) ? 8 : 0
  if (radix) {
    const digits = plain.slice(2)
    const value = Number.parseInt(digits, radix)
    if (digits.length > (radix === 16 ? 8 : 11) || value > 0x7fffffff) fail()
    return String(value)
  }
  if (/^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?$/.test(plain)) return g15Text(plain, fail)
  if (/^[-+]?\.(?:inf|Inf|INF)$|^\.(?:nan|NaN|NAN)$/.test(plain)) fail()
  return plain
}
// 10 進の数の値の、double の ToString("G15")。有効数字が 15 桁以下で、固定小数点で書かれる大きさ（指数が -5 より大きく 15 より
// 小さい）の値だけを扱う。この範囲では、double は値の 10 進の有効数字に戻るため、G15 の文字列は、値の有効数字を固定小数点で書いた
// ものになる（先頭と末尾の 0 と、小数のない小数点を除く）。
function g15Text(plain, fail) {
  const [, sign, whole, fraction = "", exponent = "0"] = /^([-+]?)([0-9]*)(?:\.([0-9]*))?(?:[eE]([-+]?[0-9]+))?$/.exec(plain)
  const all = whole + fraction
  const significant = all.replace(/^0+/, "").replace(/0+$/, "")
  if (significant === "") {
    if (sign === "-") fail()
    return "0"
  }
  // 小数点の位置（significant の先頭から数えた桁数）。指数表記での指数は point - 1
  const point = whole.length + Number(exponent) - (all.length - all.replace(/^0+/, "").length)
  if (significant.length > 15 || point - 1 >= 15 || point - 1 <= -5) fail()
  const text = point <= 0 ? `0.${"0".repeat(-point)}${significant}`
    : point >= significant.length ? significant + "0".repeat(point - significant.length)
    : `${significant.slice(0, point)}.${significant.slice(point)}`
  return sign === "-" ? `-${text}` : text
}
// anchor（&）、alias（*）、tag（!）、merge key（<<:）、複雑な key（? ）。digest の行の意味が別の行で変わるため、jobs: の中の
// どの行（ブロックの文字列の中を除く）でも範囲外にする。
function yamlReference(trimmed) {
  let rest = trimmed
  while (/^-(?:\s|$)/.test(rest)) rest = rest.slice(1).trimStart()
  if (/^\?(?:\s|$)/.test(rest) || /^<<\s*:/.test(rest)) return true
  const key = /^(?:'[^']*'|"[^"]*"|[^\s'"#][^#]*?):(?:\s+|$)/.exec(rest)
  if (key) rest = rest.slice(key[0].length)
  return /^[&*!]/.test(rest)
}

// quality.yml の書き方の範囲（job、job の key、outputs:、steps の項目と、その env: と with:、ブロックの文字列 |）だけを読む。
// 範囲外の行があれば、行番号を付けて例外にする: tab の字下げ、合わない字下げ、値のある key の続きの行（複数行の値）、重複した
// job と key、job の key と入れ子の行のブロックの文字列、手順のブロックの文字列の | 以外の書き方と浅い行、yamlReference、
// scalar が読めない手順の値。job の source は、job の行（空行と、注釈だけの行を除き、行末の空白を除く）。stepLines は手順ごとの同じ行。
export function parseWorkflow(text) {
  const lines = text.split("\n")
  const start = lines.indexOf("jobs:")
  if (start < 0) throw new Error(`${WORKFLOW}: no top-level jobs:`)
  const jobs = new Map()
  let job = null
  let section = null
  let nested = false
  let step = null
  let map = null
  let block = null
  const unsupported = (index) => { throw new Error(`${WORKFLOW}:${index + 1}: unsupported syntax for local-ci: ${lines[index].trim()}`) }
  const finishBlock = () => {
    const body = block.lines.slice()
    while (body.length && body.at(-1).trim() === "") body.pop()
    // ブロックの字下げは、最初の空でない行の字下げ。それより浅い行は、GitHub では workflow の誤りになる
    const first = body.find((line) => line.trim())
    const margin = first === undefined ? 0 : indentOf(first)
    body.forEach((line, offset) => { if (line.trim() && indentOf(line) < margin) unsupported(block.start + 1 + offset) })
    block.target[block.key] = body.map((line) => line.slice(margin)).join("\n")
    block = null
  }
  const keyValue = (text, index, target, keyIndent) => {
    const match = /^([A-Za-z0-9_-]+):(?:\s+(.*))?$/.exec(text)
    if (!match || match[1] === "__proto__" || Object.hasOwn(target, match[1])) unsupported(index)
    const [, key, raw = ""] = match
    const value = raw.trim()
    if (/^[|>]/.test(value)) {
      if (value !== "|") unsupported(index)
      block = { target, key, indent: keyIndent, start: index, lines: [], into: job.stepLines.at(-1) }
      return null
    }
    if (value === "") { target[key] = {}; return key }
    target[key] = scalar(value, () => unsupported(index))
    return null
  }
  for (let index = start + 1; index < lines.length; index++) {
    const line = lines[index]
    if (block) {
      if (line.trim() === "" || indentOf(line) > block.indent) {
        block.lines.push(line)
        if (line.trim()) { job.source.push(line.trimEnd()); block.into.push(line.trimEnd()) }
        continue
      }
      finishBlock()
    }
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue
    if (/^\s*\t/.test(line) || yamlReference(line.trim())) unsupported(index)
    const indent = indentOf(line)
    if (indent === 0) break
    let match
    if (indent === 2) {
      match = /^ {2}([A-Za-z0-9_-]+):(?:\s+#.*)?$/.exec(line.trimEnd())
      if (!match || jobs.has(match[1])) unsupported(index)
      job = { id: match[1], line: index + 1, if: null, keys: [], steps: [], stepLines: [], outputs: {}, source: [line.trimEnd()], setup: [] }
      jobs.set(job.id, job)
      section = null; nested = false; step = null; map = null
      continue
    }
    if (!job) unsupported(index)
    job.source.push(line.trimEnd())
    const key = /^ {4}([A-Za-z0-9_-]+):/.exec(line)?.[1] ?? section
    if (STEP_JOB_SETUP_KEYS.includes(key)) job.setup.push(line.trimEnd())
    if ((match = /^ {4}([A-Za-z0-9_-]+):(?:\s+(.*))?$/.exec(line))) {
      if (job.keys.includes(match[1])) unsupported(index)
      job.keys.push(match[1])
      const value = (match[2] ?? "").trim()
      if (/^[|>]/.test(value)) unsupported(index)
      // 値のない key の下だけに入れ子の行を認める（値のある key の続きの行は、複数行の値）
      nested = value === "" || value.startsWith("#")
      if (match[1] === "if") job.if = value
      section = match[1]
      step = null; map = null
      continue
    }
    if (!nested) unsupported(index)
    if (section === "steps") {
      if ((match = /^ {6}- (.*)$/.exec(line))) {
        step = { line: index + 1 }
        job.steps.push(step)
        job.stepLines.push([line.trimEnd()])
        map = keyValue(match[1], index, step, 8)
        continue
      }
      if ((match = /^ {8}(\S.*)$/.exec(line)) && step) { job.stepLines.at(-1).push(line.trimEnd()); map = keyValue(match[1], index, step, 8); continue }
      if ((match = /^ {10}(\S.*)$/.exec(line)) && step && map) { job.stepLines.at(-1).push(line.trimEnd()); keyValue(match[1], index, step[map], 10); continue }
      unsupported(index)
    }
    // ほかの key の下の入れ子の行（その値は、比べるか digest に入る）。job の key より浅い行と、ブロックの文字列は範囲外
    if (indent < 4 || (indent === 4 && !/^ {4}-(?:\s|$)/.test(line)) || BLOCK_SCALAR.test(line.trim())) unsupported(index)
    if (section === "outputs" && (match = /^ {6}([A-Za-z0-9_-]+):\s+(.*)$/.exec(line))) {
      if (match[1] === "__proto__" || Object.hasOwn(job.outputs, match[1])) unsupported(index)
      job.outputs[match[1]] = scalar(match[2].trim(), () => unsupported(index))
    }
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
      const extra = (job?.keys ?? []).filter((key) => !STEP_JOB_KEYS.includes(key))
      if (extra.length) problems.push(`quality.yml job ${entry.workflow[0]} uses ${extra.join(", ")}, which local-ci does not apply`)
      if (job) problems.push(...stepJobStepProblems(entry.workflow[0], job))
    }
  }
  const stepJobsPresent = LOCAL_JOBS.filter((entry) => entry.mode === "steps").every((entry) => jobs.has(entry.workflow[0]))
  const setupDigest = stepJobsSetupDigest(jobs)
  if (stepJobsPresent && setupDigest !== STEP_JOBS_SETUP_DIGEST) {
    problems.push(`quality.yml step job settings changed (digest ${setupDigest}, local-ci expects ${STEP_JOBS_SETUP_DIGEST}): ` +
      `local-ci does not apply ${STEP_JOB_SETUP_KEYS.join(", ")}; check that each changed job still runs when selected (no job in needs can be skipped), ` +
      `on an Ubuntu runner, with enough time and permissions for its steps, then update STEP_JOBS_SETUP_DIGEST in ${relativeSelf()}`)
  }
  const skippedDigest = skippedStepsDigest(jobs)
  if (stepJobsPresent && skippedDigest !== SKIPPED_STEPS_DIGEST) {
    problems.push(`quality.yml skipped steps changed (digest ${skippedDigest}, local-ci expects ${SKIPPED_STEPS_DIGEST}): local-ci does not run ` +
      `actions/checkout, actions/setup-node, actions/upload-artifact and npm ci in the step-run jobs; check that a changed action version does not change ` +
      `the defaults or the meaning of the inputs, and that changed with: values, names and conditions cannot fail the step in CI, then update SKIPPED_STEPS_DIGEST in ${relativeSelf()}`)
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
  const at = `${WORKFLOW}:${step.line}`
  const keys = Object.keys(step).filter((key) => key !== "line")
  // name:、uses:、run:、shell:、if: は文字列、with: と env: は文字列の値の mapping（parseWorkflow が読む形）でなければならない
  for (const key of ["name", "uses", "run", "shell", "if"]) {
    if (step[key] !== undefined && typeof step[key] !== "string") throw new Error(`${at}: step key ${key} is not a string, which local-ci does not read`)
  }
  for (const key of ["with", "env"]) {
    const value = step[key]
    if (value !== undefined && !(value && typeof value === "object" && Object.values(value).every((item) => typeof item === "string"))) {
      throw new Error(`${at}: step key ${key} is not a mapping of strings, which local-ci does not read`)
    }
  }
  // CI は手順の name: の式を評価する（誤った式は workflow の誤りになる）。手元は評価しないため止める
  if (step.name?.includes("${{")) throw new Error(`${at}: expression in step name ${JSON.stringify(step.name)} is not supported by local-ci`)
  const name = step.name ?? step.run ?? step.uses
  const own = (rules, key) => Object.hasOwn(rules, key) ? rules[key] : undefined
  if (step.uses !== undefined) {
    const action = step.uses.split("@")[0]
    if (!SKIPPED_ACTIONS.has(action)) {
      throw new Error(`${at}: action ${action} is not supported by local-ci (it skips only ${[...SKIPPED_ACTIONS.keys()].join(", ")})`)
    }
    if (action === "actions/setup-node" && (step.with?.["node-version-file"] !== ".node-version" || step.with?.["node-version"] !== undefined)) {
      throw new Error(`${at}: actions/setup-node without node-version-file: .node-version is not supported by local-ci (it checks node against .node-version)`)
    }
    for (const key of keys) {
      const rule = own(SKIPPED_STEP_KEYS, key)
      if (rule === undefined || (rule && !(action === "actions/upload-artifact" && rule.includes(step[key])))) {
        throw new Error(`${at}: step key ${key}${key === "if" ? ` ${step[key]}` : ""} of ${action} is not supported by local-ci (it skips the action)`)
      }
    }
    for (const [key, value] of Object.entries(step.with ?? {})) {
      const rule = own(SKIPPED_ACTION_WITH.get(action), key)
      if (rule === undefined || (rule && !rule.includes(value))) {
        throw new Error(`${at}: ${action} with ${key}: ${JSON.stringify(value)} is not supported by local-ci (it skips the action)`)
      }
    }
    const artifacts = action === "actions/upload-artifact" && typeof step.with?.path === "string"
      ? step.with.path.split("\n").map((path) => path.trim()).filter(Boolean) : []
    return { name, action: "skip", reason: `GitHub action ${action}: ${SKIPPED_ACTIONS.get(action)}`, artifacts }
  }
  if (step.run === undefined) throw new Error(`${at}: a step without run: or uses:`)
  const extra = keys.filter((key) => !RUN_STEP_KEYS.includes(key))
  if (extra.length) throw new Error(`${at}: step key ${extra.join(", ")} is not supported by local-ci`)
  if (SKIPPED_RUNS.has(step.run)) {
    // 飛ばす npm ci の env: と shell: は、手元の複製に適用できない
    const other = keys.filter((key) => key !== "name" && key !== "run")
    if (other.length) throw new Error(`${at}: step key ${other.join(", ")} of ${step.run} is not supported by local-ci (it skips the step)`)
    return { name, action: "skip", reason: SKIPPED_RUNS.get(step.run) }
  }
  if (step.run === "node scripts/verify/apt-sources.mjs prune" && platform !== "linux") {
    return { name, action: "skip", reason: "apt sources exist only on Ubuntu runners" }
  }
  const env = {}
  for (const [key, value] of Object.entries(step.env ?? {})) {
    env[key] = String(value).replaceAll("${{ runner.temp }}", runnerTemp)
  }
  for (const text of [step.run, ...Object.values(env)]) {
    if (text.includes("${{")) throw new Error(`${at}: expression ${text.slice(text.indexOf("${{")).split("}}")[0]}}} is not supported by local-ci`)
  }
  let shell
  if (step.shell === undefined) shell = ["bash", "-e", "-c"]
  else if (step.shell === "bash") shell = ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c"]
  else throw new Error(`${at}: shell ${step.shell} is not supported by local-ci`)
  return { name, action: "run", command: [...shell, step.run], env }
}

// plan の結果（plan.mjs の JSON。null は範囲を決められなかった場合で、CI と同じくすべてを選ぶ。ただし skills の 2 つの
// job は、CI と同じく、HEAD がその job の領域の file を 1 つでも追跡する場合だけ選ぶ：unresolvedSkills は plan.mjs の
// unresolvedSkillsScope の結果）と引数から、CI が実行する job（planned）と、手元で実行する job（run）を決める。plan では、preview は
// withPreview の場合だけ run に入る。
export function selectJobs(argument, plan, { withPreview = false, unresolvedSkills = { skills: true, skillsFixtures: true } } = {}) {
  const planned = plan === null
    ? new Set(RUNNABLE.filter((job) => (job !== "skills-package" || unresolvedSkills.skills) && (job !== "skills-fixtures" || unresolvedSkills.skillsFixtures)))
    : new Set(LOCAL_JOBS.filter((entry) => entry.select?.(plan)).map((entry) => entry.job))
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
  const workflow = workflowProblems(workflowText)
  const jobs = workflow.jobs
  const problems = [...node.problems, ...workflow.problems]
  let selection = null
  let plans = null
  if (!problems.length) {
    let base = null
    try { base = git(["merge-base", "HEAD", "origin/main"], root) } catch {}
    const plan = base ? JSON.parse(execFileSync(process.execPath, ["scripts/quality/plan.mjs", base, head], { cwd: root, encoding: "utf8" })) : null
    try {
      // CI の plan と同じく HEAD が追跡する file で決める（job は HEAD を checkout して実行し、作業ツリーの変更は実行しない）。
      const unresolvedSkills = plan ? undefined : unresolvedSkillsScope(trackedFilesOf("HEAD", root))
      selection = { plan, unselectedJobs: unresolvedSkills?.unselectedJobs ?? [], ...selectJobs(argument, plan, { withPreview, unresolvedSkills }) }
      plans = stepPlans(jobs, selection.run)
    } catch (error) { problems.push(error.message) }
  }
  if (problems.length) {
    emit({ event: "summary", status: "error", head, node: nodeRecord, problems })
    return 2
  }
  const { plan, planned, run, unselectedJobs } = selection
  const planReason = plan ? null : "origin/main is not available; every job is selected, as in CI for an unresolved range" +
    (unselectedJobs.length ? ` (left out: ${unselectedJobs.map((item) => `${item.job}: ${item.reason}`).join("; ")})` : "")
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
