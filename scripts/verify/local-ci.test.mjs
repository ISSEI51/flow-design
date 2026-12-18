import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { checkCorrespondence, jobStatuses, LOCAL_JOBS, localStep, nodeModulesProblems, nodeProblems, parseWorkflow, PLAN_OUTPUTS, PREVIEW_HOLD, REPLACED_JOBS,
  REPLACED_JOBS_DIGEST, replacedJobsDigest, RUN_STEP_KEYS, selectJobs, SELECTION_OUTPUTS, SKIPPED_ACTION_WITH, SKIPPED_ACTIONS, SKIPPED_STEP_KEYS,
  SKIPPED_STEPS_DIGEST, skippedStepsDigest, STEP_JOB_KEYS, STEP_JOBS_SETUP_DIGEST, stepJobsSetupDigest, stepJobStepProblems, stepPlans, TOP_LEVEL_KEYS,
  topLevelProblems, unitTestCommands, WORKFLOW, WORKFLOW_SETTINGS_DIGEST, workflowProblems, workflowSettingsDigest } from "./local-ci.mjs"

const root = fileURLToPath(new URL("../..", import.meta.url))
const script = fileURLToPath(new URL("./local-ci.mjs", import.meta.url))
const workflowText = readFileSync(join(root, WORKFLOW), "utf8")
const jobs = parseWorkflow(workflowText)
const plan = (overrides = {}) => ({ full: false, preview: false, site: false, registry: false, skills: false, skillsFixtures: false,
  scopedLanes: [], ...overrides })
// 問題の行の種類（job と内容の説明の前まで。digest の値は除く）
const kinds = (problems) => problems.map((problem) => problem.split(/:| \(digest /)[0])
const DIGEST_CHANGED = "quality.yml replaced jobs changed"
// plan の行の変更は REPLACED_JOBS_DIGEST も変える。先頭の digest の行を確かめて、残りの行を返す
const afterDigest = (problems) => { assert.equal(kinds(problems)[0], DIGEST_CHANGED); return problems.slice(1) }
// 飛ばす 3 つの action の uses: の値（版の注釈を含む）。Dependabot が版を変えても、2 つの digest の更新だけで test が通るように、
// SHA を書かずに quality.yml から読む（PR #100 の 5 回目の差分のレビューの L1）。action ごとに 1 つの値だけを認める
function usesOf(action) {
  const values = [...new Set(workflowText.match(new RegExp(`${action}@[0-9a-f]{40}[^\\n]*`, "g")))]
  assert.equal(values.length, 1, `${action}: quality.yml has ${values.length} distinct references`)
  return values[0]
}
const CHECKOUT_USES = usesOf("actions/checkout")
const SETUP_NODE_USES = usesOf("actions/setup-node")
const UPLOAD_USES = usesOf("actions/upload-artifact")
const RUNNABLE_STEP_JOBS = LOCAL_JOBS.filter((entry) => entry.mode === "steps").map((entry) => entry.job)
// quality.yml の 1 つの job の行（次の job の行の前まで）だけを書き換えた全文
function editJob(id, edit) {
  const start = workflowText.indexOf(`\n  ${id}:\n`) + 1
  assert.ok(start > 0, `job ${id}`)
  const next = /\n {2}[A-Za-z0-9_-]+:\n|\n[^\s#]/.exec(workflowText.slice(start))
  const end = next ? start + next.index + 1 : workflowText.length
  const body = workflowText.slice(start, end)
  const changed = edit(body)
  assert.notEqual(changed, body, `the edit changed job ${id}`)
  return workflowText.slice(0, start) + changed + workflowText.slice(end)
}
const SKIPPED_DIGEST_CHANGED = "quality.yml skipped steps changed"
// local-ci が quality.yml の全文で止まる理由のすべて（workflowProblems と、手順を実行する 5 つの job の手順の確認）。空なら止まらない
function localCiProblems(text) {
  const { jobs: parsed, problems } = workflowProblems(text)
  if (!parsed) return problems
  try { stepPlans(parsed, new Set(RUNNABLE_STEP_JOBS)) } catch (error) { return [...problems, error.message] }
  return problems
}

test("every quality.yml job has a local counterpart and the selection conditions are the ones local-ci mirrors", () => {
  assert.deepEqual(checkCorrespondence(jobs), [])
  assert.deepEqual([...jobs.keys()].sort(), LOCAL_JOBS.flatMap((entry) => entry.workflow).sort())
})

test("the parser reads single-line runs, block runs, step env and upload-artifact paths from quality.yml", () => {
  const runs = jobs.get("static").steps.map((step) => step.run).filter(Boolean)
  assert.equal(runs[0], "npm ci")
  assert.ok(runs.includes("npm run quality:source"))
  assert.ok(runs.includes("npm run typecheck"), "a run under a named step")
  assert.ok(runs.some((run) => run.startsWith("node --test scripts/quality/github-artifact.test.mjs ")))
  const install = jobs.get("registry-install").steps.find((step) => step.run === "npm run quality:install-candidate")
  assert.deepEqual(install.env, { QUALITY_INSTALL_OUT: "${{ runner.temp }}/registry-install" })
  const fixture = jobs.get("skills-fixtures").steps.find((step) => step.name === "Build an isolated React fixture")
  assert.equal(fixture.shell, "bash")
  assert.match(fixture.run, /^set -euo pipefail\nsource=docs\/agent-skills\/fixtures\/react-host\n/)
  assert.match(fixture.run, /\nnpm run build$/)
  const upload = jobs.get("site-browser").steps.find((step) => step.uses?.startsWith("actions/upload-artifact@"))
  assert.equal(upload.with.path, "site/screenshots/\nsite/test-results/\nsite/test-results-dev/")
  assert.doesNotMatch(upload.uses, /#/, "the YAML comment after uses: is not part of the value")
  assert.equal(jobs.get("registry-install").if, "needs.plan.outputs.registry == 'true'")
})

test("an unquoted step value that YAML reads as null, a boolean or a number reaches the step as the GitHub runner's text", () => {
  // PR #100 の 5 回目の差分のレビューの L3: env: の X_VERSION: 3.10 は、CI の手順には 3.1 が渡り、手元は 3.10 を渡していた。GitHub の
  // runner は YAML 1.2 の core schema で null、bool、数として読み、文字列に戻す（null は ""、bool は true か false、数は G15）
  const runStep = "      - name: Verify the Agent Skill package and fixed source\n"
  const withEnv = (value) => editJob("skills-package", (body) => body.replace(runStep, `${runStep}        env:\n          X_VERSION: ${value}\n`))
  const envOf = (value) => stepPlans(parseWorkflow(withEnv(value)), new Set(["skills-package"])).get("skills-package").at(-1).env.X_VERSION
  const converted = { "3.10": "3.1", "1.0": "1", "-3.10": "-3.1", "+1": "1", "010": "10", "0.0": "0", ".5": "0.5", "5.": "5", "1e3": "1000",
    "1.5e-3": "0.0015", "0.0001": "0.0001", "123456789012345": "123456789012345", "0x10": "16", "0x7fffffff": "2147483647", "0o10": "8",
    "~": "", "null": "", "NULL": "", "True": "true", "TRUE": "true", "False": "false", "true": "true", "0": "0", "7": "7" }
  const unchanged = { "'3.10'": "3.10", '"3.10"': "3.10", "3.10.0": "3.10.0", "v3.10": "v3.10", "1_000": "1_000", "0X10": "0X10", "0o8": "0o8",
    "1e": "1e", "-.nan": "-.nan", "yes": "yes", "3.10 # comment": "3.1" }
  for (const [value, text] of Object.entries({ ...converted, ...unchanged })) assert.equal(envOf(value), text, value)
  // G15 の文字列を値の書き方から確実に求められない数は止める
  for (const value of ["-0", "-0.0", "1e15", "1000000000000000", "1234567890123456", "1.234567890123456", "0.00001", "1e-5", ".inf", "-.Inf", ".nan", "0x80000000",
    "0x000000010", "0o20000000000"]) {
    assert.deepEqual(localCiProblems(withEnv(value)), [`.github/workflows/quality.yml:${jobs.get("skills-package").steps.at(-1).line + 2}: unsupported syntax for local-ci: X_VERSION: ${value}`], value)
  }
  // with: の値も同じ（飛ばす手順の行は、別に SKIPPED_STEPS_DIGEST で止まる）
  const checkout = parseWorkflow(editJob("skills-package", (body) => body.replace("          fetch-depth: 0\n", "          fetch-depth: 00\n")
    .replace("          persist-credentials: false\n", "          persist-credentials: False\n"))).get("skills-package").steps[0]
  assert.deepEqual([checkout.with["fetch-depth"], checkout.with["persist-credentials"]], ["0", "false"])
})

test("the parser rejects syntax outside the subset it reads, with the line number", () => {
  const folded = "jobs:\n  static:\n    steps:\n      - run: >\n          npm ci\n"
  assert.throws(() => parseWorkflow(folded), /quality\.yml:4: unsupported syntax/)
  const stray = "jobs:\n  static:\n    steps:\n      - run: npm ci\n         odd: indent\n"
  assert.throws(() => parseWorkflow(stray), /quality\.yml:5: unsupported syntax/)
  // PR #100 の 4 回目の差分のレビューへの対応: YAML での意味がこの読み方と変わる書き方と、digest の行から区別できない書き方
  const base = "jobs:\n  static:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: npm ci\n"
  assert.equal(parseWorkflow(base).get("static").steps[0].run, "npm ci")
  const cases = {
    "a tab in the indentation": ["jobs:\n  static:\n\truns-on: ubuntu-24.04\n", 3],
    "a second job with the same id": [`${base}  static:\n    runs-on: ubuntu-24.04\n`, 6],
    "a second job key with the same name": ["jobs:\n  static:\n    runs-on: ubuntu-24.04\n    runs-on: windows-2025\n", 4],
    "a second step key with the same name": [`${base}        run: npm test\n`, 6],
    "a second with: key with the same name": ["jobs:\n  static:\n    steps:\n      - uses: actions/checkout@abc\n        with:\n          ref: a\n          ref: b\n", 7],
    "the continuation of a job key's value": ["jobs:\n  static:\n    if: needs.plan.outputs.site == 'true' &&\n      needs.plan.outputs.registry == 'true'\n", 4],
    "a block scalar as a job key's value": ["jobs:\n  static:\n    if: >-\n      always()\n", 3],
    "a block scalar under a job key": ["jobs:\n  static:\n    env:\n      A: |\n        x\n", 4],
    "a line shallower than the job keys": ["jobs:\n  static:\n    needs: plan\n   runs-on: x\n", 4],
    "a job with a value": ["jobs:\n  static: {}\n", 2],
    "an anchor": ["jobs:\n  static:\n    runs-on: &os ubuntu-24.04\n", 3],
    "an alias": ["jobs:\n  static:\n    runs-on: *os\n", 3],
    "a tag": ["jobs:\n  static:\n    if: !cancelled()\n", 3],
    "a merge key": ["jobs:\n  static:\n    env:\n      <<: *common\n", 4],
    "a flow mapping as a step value": ["jobs:\n  static:\n    steps:\n      - uses: actions/checkout@abc\n        with: { ref: main }\n", 5],
    "a flow sequence as a run": ["jobs:\n  static:\n    steps:\n      - run: [ -f x ]\n", 4],
    "': ' in a plain step value": ["jobs:\n  static:\n    steps:\n      - run: echo a: b\n", 4],
    "an escape in a double-quoted step value": ['jobs:\n  static:\n    steps:\n      - run: "echo \\t"\n', 4],
    "a quoted step value that continues on the next line": ['jobs:\n  static:\n    steps:\n      - run: "echo\n          more"\n', 4],
    "a block line shallower than the block's first line": ["jobs:\n  static:\n    steps:\n      - run: |\n            echo a\n          echo b\n", 6],
    "a __proto__ step key": ["jobs:\n  static:\n    steps:\n      - run: npm ci\n        __proto__: x\n", 5],
    "steps: with a value and step lines": ["jobs:\n  static:\n    steps: []\n      - run: x\n", 4],
  }
  for (const [what, [text, line]] of Object.entries(cases)) {
    assert.throws(() => parseWorkflow(text), new RegExp(`quality\\.yml:${line}: unsupported syntax for local-ci`), what)
  }
  // 読む値: '' の中の ''、引用符の中の #、引用符のない値の後ろの注釈
  const step = parseWorkflow("jobs:\n  static:\n    steps:\n      - name: 'it''s # one'\n        run: echo a # note\n").get("static").steps[0]
  assert.deepEqual([step.name, step.run], ["it's # one", "echo a"])
})

test("a new, removed or re-conditioned quality.yml job, or a job-level env, stops local-ci before it runs", () => {
  const added = parseWorkflow(`${workflowText}\n  lint:\n    needs: plan\n    runs-on: ubuntu-24.04\n    steps:\n      - run: npm run lint\n`)
  assert.deepEqual(checkCorrespondence(added), ["quality.yml job lint has no local counterpart in scripts/verify/local-ci.mjs"])
  const removed = new Map(jobs)
  removed.delete("skills-fixtures")
  assert.deepEqual(checkCorrespondence(removed), ["scripts/verify/local-ci.mjs maps quality.yml job skills-fixtures, which no longer exists"])
  const conditioned = parseWorkflow(workflowText.replace("    if: needs.plan.outputs.site == 'true'\n", "    if: needs.plan.outputs.site == 'true' || needs.plan.outputs.registry == 'true'\n"))
  assert.equal(checkCorrespondence(conditioned).length, 1)
  assert.match(checkCorrespondence(conditioned)[0], /^quality\.yml job site-browser condition changed/)
  // preview の job の条件の変更は、条件の行と、REPLACED_JOBS_DIGEST の行になる
  const fullCondition = parseWorkflow(workflowText.replace("needs.plan.outputs.date_only != 'true' && !(needs.preview-full-reuse", "!(needs.preview-full-reuse"))
  assert.deepEqual(kinds(checkCorrespondence(fullCondition)), ["quality.yml job preview-full-lane condition changed", DIGEST_CHANGED])
  const reuseCondition = parseWorkflow(workflowText.replace("  preview-full-reuse:\n    needs: plan\n    if: ${{ needs.plan.outputs.full == 'true' && needs.plan.outputs.date_only != 'true' }}\n",
    "  preview-full-reuse:\n    needs: plan\n    if: ${{ needs.plan.outputs.full == 'true' }}\n"))
  assert.deepEqual(kinds(checkCorrespondence(reuseCondition)), ["quality.yml job preview-full-reuse condition changed", DIGEST_CHANGED])
  const withEnv = parseWorkflow(workflowText.replace("  static:\n    needs: plan\n", "  static:\n    needs: plan\n    env:\n      FOO: bar\n"))
  assert.deepEqual(checkCorrespondence(withEnv), ["quality.yml job static uses env, which local-ci does not apply"])
})

test("the plan job's outputs must be the plan.mjs outputs local-ci selects with; any other mapping stops local-ci", () => {
  assert.deepEqual(jobs.get("plan").outputs, PLAN_OUTPUTS)
  // 選択の条件が使う plan の出力は、7 つすべてが SELECTION_OUTPUTS にある
  const used = new Set(LOCAL_JOBS.flatMap((entry) => Object.values(entry.conditions ?? {})).flatMap((condition) =>
    [...(condition ?? "").matchAll(/needs\.plan\.outputs\.([a-z_]+)/g)].map((match) => match[1])))
  assert.deepEqual([...used].filter((name) => name !== "date_only").sort(), [...SELECTION_OUTPUTS].sort())
  // L3 の再現: skills_fixtures に skills の出力を割り当てると、CI は skills の変更で skills-fixtures を実行し、手元は実行しない
  const swapped = parseWorkflow(editJob("plan", (body) => body.replace("skills_fixtures: ${{ steps.scope.outputs.skills_fixtures }}", "skills_fixtures: ${{ steps.scope.outputs.skills }}")))
  assert.deepEqual(afterDigest(checkCorrespondence(swapped)), ['quality.yml plan output skills_fixtures is "${{ steps.scope.outputs.skills }}" (local-ci expects "${{ steps.scope.outputs.skills_fixtures }}")'])
  for (const name of Object.keys(PLAN_OUTPUTS)) {
    const other = name === "full" ? "preview" : "full"
    const changed = parseWorkflow(editJob("plan", (body) => body.replace(new RegExp(`\n {6}${name}: .*\n`), `\n      ${name}: \${{ steps.scope.outputs.${other} }}\n`)))
    assert.deepEqual(afterDigest(checkCorrespondence(changed)), [`quality.yml plan output ${name} is "\${{ steps.scope.outputs.${other} }}" (local-ci expects "${PLAN_OUTPUTS[name]}")`], name)
    const removed = parseWorkflow(editJob("plan", (body) => body.replace(new RegExp(`\n {6}${name}: .*\n`), "\n")))
    assert.deepEqual(afterDigest(checkCorrespondence(removed)), [`quality.yml plan output ${name} is null (local-ci expects ${JSON.stringify(PLAN_OUTPUTS[name])})`], name)
  }
  const added = parseWorkflow(editJob("plan", (body) => body.replace("    outputs:\n", "    outputs:\n      lint: ${{ steps.scope.outputs.lint }}\n")))
  assert.deepEqual(afterDigest(checkCorrespondence(added)), ["quality.yml plan output lint is not known to local-ci"])
})

test("any change to the lines of plan, the 7 preview jobs or quality-summary stops local-ci until REPLACED_JOBS_DIGEST is updated; comments and blank lines do not", () => {
  assert.equal(replacedJobsDigest(jobs), REPLACED_JOBS_DIGEST)
  const preview = LOCAL_JOBS.find((entry) => entry.mode === "full-pair").workflow
  // local-ci が quality.yml の手順を実行しない job のすべて（ほかの job は手順をそのまま実行する）
  assert.deepEqual(REPLACED_JOBS, ["plan", ...preview, "quality-summary"])
  assert.deepEqual(LOCAL_JOBS.filter((entry) => !entry.workflow.some((id) => REPLACED_JOBS.includes(id))).map((entry) => entry.mode),
    ["steps", "steps", "steps", "steps", "steps"])
  const changes = {
    "a new step in preview-full-lane": editJob("preview-full-lane", (body) => body.replace("\n    steps:\n", "\n    steps:\n      - run: npm run extra-check\n")),
    "a changed run in preview-full-reuse": editJob("preview-full-reuse", (body) => body.replace(/\n( +run: )(.*)\n/, "\n$1$2 --extra\n")),
    "a changed line inside a run block of preview-full-lane": editJob("preview-full-lane", (body) => body.replace("          set -o pipefail\n", "          set -o pipefail\n          export EXTRA=1\n")),
    "a removed matrix lane in preview-full-lane": editJob("preview-full-lane", (body) => body.replace("          - ssr\n", "")),
    "the preview-full condition": editJob("preview-full", (body) => body.replace(/\n {4}if: .*\n/, "\n    if: ${{ always() }}\n")),
    "preview-full-review's needs": editJob("preview-full-review", (body) => body.replace(/\n {4}needs: .*\n/, "\n    needs: [plan, preview-full-run1]\n")),
    "a job-level env in preview-scoped": editJob("preview-scoped", (body) => body.replace("\n    steps:\n", "\n    env:\n      EXTRA: \"1\"\n    steps:\n")),
    // PR #100 の 2 回目の差分のレビューの D2-1: 手元の plan と summary は、これらの行を読まない
    "a failing step in quality-summary": editJob("quality-summary", (body) => body.replace("\n    steps:\n", "\n    steps:\n      - run: test -d docs/agent-skills/fixtures\n")),
    "a changed command in quality-summary": editJob("quality-summary", (body) => body.replace(/(run: node scripts\/verify\/quality-summary\.mjs .*)\n/, "$1 --strict\n")),
    "quality-summary's needs": editJob("quality-summary", (body) => body.replace("      - preview-full\n    if: always()\n", "    if: always()\n")),
    "a changed plan.mjs argument in plan": editJob("plan", (body) => body.replace(' --before "$PUSH_BEFORE"\n', "\n")),
    "an extra output line in plan's date_ready step": editJob("plan", (body) => body.replace(`run: echo 'date_only=true' >> "$GITHUB_OUTPUT"\n`, `run: echo 'date_only=true' >> "$GITHUB_OUTPUT"; echo 'skills_fixtures=true' >> "$GITHUB_OUTPUT"\n`)),
    "a step condition in plan": editJob("plan", (body) => body.replace("\n        if: steps.date_proof.outcome == 'success' && steps.date_upload.outcome == 'success'\n", "\n        if: steps.date_proof.outcome == 'success'\n")),
    "a job-level condition on plan": editJob("plan", (body) => body.replace("  plan:\n", "  plan:\n    if: github.event_name == 'push'\n")),
  }
  for (const [what, text] of Object.entries(changes)) {
    const problems = checkCorrespondence(parseWorkflow(text))
    assert.deepEqual(kinds(problems), [DIGEST_CHANGED], what)
    assert.match(problems[0], /^quality\.yml replaced jobs changed \(digest [0-9a-f]{64}, local-ci expects [0-9a-f]{64}\): check that the local plan, scripts\/verify\/full-pair\.sh and the local summary still do what plan, preview-scoped-lane, preview-scoped, preview-full-reuse, preview-full-lane, preview-full-run1, preview-full-review, preview-full, quality-summary do, then update REPLACED_JOBS_DIGEST in scripts\/verify\/local-ci\.mjs$/, what)
  }
  // YAML の注釈だけの行、空行、行末の空白、REPLACED_JOBS でない job の変更は、digest を変えない
  const unchanged = {
    "a comment line": editJob("preview-full-lane", (body) => body.replace("\n    steps:\n", "\n    # a note\n    steps:\n")),
    "a blank line": editJob("preview-full", (body) => body.replace("\n    steps:\n", "\n\n    steps:\n")),
    "trailing spaces": editJob("preview-scoped-lane", (body) => body.replace("\n    steps:\n", "\n    steps:   \n")),
    "a comment line in quality-summary": editJob("quality-summary", (body) => body.replace("\n    steps:\n", "\n    # a note\n    steps:\n")),
    "a change in static": editJob("static", (body) => body.replace("\n    steps:\n", "\n    steps:\n      - run: npm run extra-check\n")),
  }
  for (const [what, text] of Object.entries(unchanged)) assert.equal(replacedJobsDigest(parseWorkflow(text)), REPLACED_JOBS_DIGEST, what)
  assert.equal(preview.length, 7)
})

test("local steps: npm ci and GitHub actions are skipped, apt pruning only off Linux, runner.temp is the job's directory", () => {
  const ctx = { runnerTemp: "/tmp/job/runner-temp", platform: "darwin" }
  assert.equal(localStep({ run: "npm ci" }, ctx).action, "skip")
  assert.equal(localStep({ run: "npm ci --ignore-scripts" }, ctx).action, "skip")
  assert.equal(localStep({ run: "npm ci && echo more" }, ctx).action, "run", "only the whole step npm ci is skipped")
  assert.deepEqual(localStep({ uses: "actions/upload-artifact@x", with: { path: "a/\nb/" } }, ctx).artifacts, ["a/", "b/"])
  assert.equal(localStep({ run: "node scripts/verify/apt-sources.mjs prune" }, ctx).action, "skip")
  assert.equal(localStep({ run: "node scripts/verify/apt-sources.mjs prune" }, { ...ctx, platform: "linux" }).action, "run")
  const install = localStep({ run: "npm run quality:install-candidate", env: { QUALITY_INSTALL_OUT: "${{ runner.temp }}/registry-install" } }, ctx)
  assert.deepEqual(install, { name: "npm run quality:install-candidate", action: "run",
    command: ["bash", "-e", "-c", "npm run quality:install-candidate"], env: { QUALITY_INSTALL_OUT: "/tmp/job/runner-temp/registry-install" } })
  assert.deepEqual(localStep({ run: "a | b", shell: "bash" }, ctx).command, ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", "a | b"])
})

test("local steps refuse what they cannot reproduce: other expressions, step conditions, other shells", () => {
  const ctx = { runnerTemp: "/tmp/r", platform: "darwin" }
  assert.throws(() => localStep({ line: 7, run: "echo ${{ github.sha }}" }, ctx), /quality\.yml:7: expression \$\{\{ github\.sha \}\} is not supported/)
  assert.throws(() => localStep({ line: 8, run: "x", env: { T: "${{ github.token }}" } }, ctx), /quality\.yml:8: expression/)
  assert.throws(() => localStep({ line: 9, run: "x", if: "always()" }, ctx), /quality\.yml:9: step key if is not supported/)
  assert.throws(() => localStep({ line: 10, run: "x", "continue-on-error": "true" }, ctx), /step key continue-on-error/)
  assert.throws(() => localStep({ line: 11, run: "x", "working-directory": "site" }, ctx), /step key working-directory/)
  assert.throws(() => localStep({ line: 12, run: "x", shell: "sh" }, ctx), /shell sh is not supported/)
  // PR #100 の 4 回目の差分のレビューへの対応: それまで受け入れて適用しなかった id: と timeout-minutes:、評価しない式、値の形
  assert.throws(() => localStep({ line: 13, run: "x", id: "build" }, ctx), /quality\.yml:13: step key id is not supported by local-ci/)
  assert.throws(() => localStep({ line: 14, run: "x", "timeout-minutes": "5" }, ctx), /quality\.yml:14: step key timeout-minutes is not supported by local-ci/)
  assert.throws(() => localStep({ line: 15, name: "Build ${{ matrix.os }}", run: "x" }, ctx), /quality\.yml:15: expression in step name "Build \$\{\{ matrix\.os \}\}" is not supported/)
  assert.throws(() => localStep({ line: 16, run: "npm ci", env: { NODE_ENV: "production" } }, ctx), /quality\.yml:16: step key env of npm ci is not supported by local-ci \(it skips the step\)/)
  assert.throws(() => localStep({ line: 17, run: "npm ci --ignore-scripts", shell: "bash" }, ctx), /step key shell of npm ci --ignore-scripts is not supported/)
  assert.equal(localStep({ line: 18, name: "Install", run: "npm ci" }, ctx).action, "skip")
  assert.throws(() => localStep({ line: 19, run: "x", env: "A=b" }, ctx), /quality\.yml:19: step key env is not a mapping of strings/)
  assert.throws(() => localStep({ line: 20, run: {} }, ctx), /quality\.yml:20: step key run is not a string/)
  assert.throws(() => localStep({ line: 21, uses: "actions/checkout@abc", constructor: "x" }, ctx), /step key constructor of actions\/checkout is not supported/)
  assert.throws(() => localStep({ line: 22, uses: "actions/checkout@abc", with: { toString: "x" } }, ctx), /actions\/checkout with toString: "x" is not supported/)
})

test("every step of the step-run jobs in quality.yml is reproducible", () => {
  for (const entry of LOCAL_JOBS.filter((item) => item.mode === "steps")) {
    for (const step of jobs.get(entry.workflow[0]).steps) localStep(step, { runnerTemp: "/tmp/r", platform: "darwin" })
  }
})

test("job selection follows the plan as quality.yml's conditions do; preview runs only when it is requested", () => {
  const select = (argument, value, options) => {
    const { planned, run } = selectJobs(argument, value, options)
    return { planned: [...planned], run: [...run] }
  }
  assert.deepEqual(select("plan", plan()), { planned: ["static"], run: ["static"] })
  assert.deepEqual(select("plan", plan({ registry: true })).run, ["static", "registry-install"])
  assert.deepEqual(select("plan", plan({ site: true, skills: true, skillsFixtures: true })).run, ["static", "site-browser", "skills-package", "skills-fixtures"])
  assert.deepEqual(select("plan", plan({ preview: true, scopedLanes: [] })).planned, ["static"], "a preview group with no lane runs no lane in CI")
  // Independent review I1: the plan selects preview, but local-ci runs it only with --with-preview (full-pair.sh holds the
  // shared lock for two full runs).
  assert.deepEqual(select("plan", plan({ preview: true, scopedLanes: ["ssr"] })), { planned: ["static", "preview"], run: ["static"] })
  assert.deepEqual(select("plan", plan({ preview: true, scopedLanes: ["ssr"] }), { withPreview: true }).run, ["static", "preview"])
  assert.deepEqual(select("plan", plan({ full: true, preview: true, site: true, registry: true })),
    { planned: ["static", "registry-install", "site-browser", "preview"], run: ["static", "registry-install", "site-browser"] })
  assert.equal(selectJobs("plan", null).planned.size, 6, "an unresolved range selects every job, as in CI")
  // As in CI (plan.mjs unresolvedSkillsScope), an unresolved range leaves out a skills job when HEAD tracks no file of its area.
  assert.deepEqual([...selectJobs("plan", null, { unresolvedSkills: { skills: false, skillsFixtures: false } }).planned],
    ["static", "registry-install", "site-browser", "preview"])
  assert.deepEqual([...selectJobs("plan", null, { unresolvedSkills: { skills: true, skillsFixtures: false } }).planned],
    ["static", "registry-install", "site-browser", "skills-package", "preview"])
  assert.equal(selectJobs("plan", null).run.has("preview"), false)
  assert.deepEqual(select("static,preview", plan()), { planned: ["static"], run: ["static", "preview"] })
  assert.throws(() => selectJobs("static,lint", plan()), /unknown job lint/)
  assert.throws(() => selectJobs("all", plan()), /unknown job all/)
  assert.throws(() => selectJobs("static", plan(), { withPreview: true }), /--with-preview applies only to plan/)
})

test("a job that the plan selects but local-ci does not run is not-run, and the result is incomplete, not pass", () => {
  const pass = (seconds = 1) => ({ status: "pass", exit: 0, seconds, failedStep: null })
  const statuses = (options) => {
    const { status, jobs } = jobStatuses({ planResolved: true, interrupted: null, ...options })
    return { status, jobs: Object.fromEntries(jobs.map(({ job, status, reason }) => [job, reason ? `${status}: ${reason}` : status])) }
  }
  const planned = new Set(["static", "registry-install", "preview"])
  // plan without --with-preview
  const noPreview = statuses({ argument: "plan", planned, run: new Set(["static", "registry-install"]), results: new Map([["static", pass()], ["registry-install", pass()]]) })
  assert.equal(noPreview.status, "incomplete")
  assert.match(noPreview.jobs.preview, /^not-run: preview runs scripts\/verify\/full-pair\.sh, which holds the shared lock for two full runs \(about 332 to 548 minutes\); run it with just ci --with-preview/)
  assert.equal(noPreview.jobs["quality-summary"], "incomplete")
  assert.equal(noPreview.jobs["site-browser"], "not-selected")
  assert.equal(noPreview.jobs.plan, "pass")
  // every planned job ran and passed
  assert.equal(statuses({ argument: "plan", planned, run: planned, results: new Map([...planned].map((job) => [job, pass()])) }).status, "pass")
  // an explicit job list that leaves out a planned job (independent review N1)
  const listed = statuses({ argument: "static", planned, run: new Set(["static"]), results: new Map([["static", pass()]]) })
  assert.equal(listed.status, "incomplete")
  assert.equal(listed.jobs["registry-install"], "not-run: not in the requested job list")
  assert.equal(listed.jobs.preview, "not-run: not in the requested job list")
  // a failure or an interruption comes before incomplete
  assert.equal(statuses({ argument: "static", planned, run: new Set(["static"]), results: new Map([["static", { ...pass(), status: "fail", exit: 1 }]]) }).status, "fail")
  assert.equal(statuses({ argument: "static", planned, run: new Set(["static"]), results: new Map([["static", { ...pass(), status: "interrupted" }]]), interrupted: "SIGINT" }).status, "interrupted")
  assert.equal(statuses({ argument: "plan", planned: new Set(["static"]), run: new Set(["static"]), results: new Map([["static", pass()]]), planResolved: false }).jobs.plan, "not-resolved")
  assert.deepEqual(PREVIEW_HOLD.expectedHoldMinutes, PREVIEW_HOLD.minutesPerRunOnCiRunner.map((minutes) => minutes * PREVIEW_HOLD.runs))
})

test("quality.yml's top-level env: and defaults: stop local-ci; only name, on, permissions, concurrency and jobs are read", () => {
  assert.deepEqual(topLevelProblems(workflowText), [])
  // Independent review M10, M11 and M25: a workflow env or a default shell would change every run step in CI.
  const withEnv = workflowText.replace("\njobs:\n", "\nenv:\n  NODE_OPTIONS: --max-old-space-size=8192\n\njobs:\n")
  assert.match(topLevelProblems(withEnv).join("\n"), /quality\.yml:\d+: top-level env is not applied by local-ci/)
  const withDefaults = workflowText.replace("\njobs:\n", "\ndefaults:\n  run:\n    shell: bash\n\njobs:\n")
  assert.match(topLevelProblems(withDefaults).join("\n"), /top-level defaults is not applied by local-ci/)
  assert.match(topLevelProblems(`${workflowText}\nenv:\n  A: b\n`).join("\n"), /top-level env is not applied/, "a key after jobs: is read too")
  assert.match(topLevelProblems(`---\n${workflowText}`).join("\n"), /quality\.yml:1: unsupported top-level line for local-ci: ---/)
})

test("only checkout, setup-node with .node-version and upload-artifact are skipped; any other action stops local-ci", () => {
  const ctx = { runnerTemp: "/tmp/r", platform: "darwin" }
  assert.deepEqual([...SKIPPED_ACTIONS.keys()], ["actions/checkout", "actions/setup-node", "actions/upload-artifact"])
  // the actions that quality.yml uses for the step-run jobs are all in the list
  const used = new Set(LOCAL_JOBS.filter((entry) => entry.mode === "steps").flatMap((entry) => jobs.get(entry.workflow[0]).steps).filter((step) => step.uses).map((step) => step.uses.split("@")[0]))
  assert.deepEqual([...used].sort(), [...SKIPPED_ACTIONS.keys()].sort())
  // Independent review M08 and M24: a composite action (or any other action) would run in CI but not locally.
  assert.throws(() => localStep({ line: 20, uses: "./.github/actions/extra-check" }, ctx), /quality\.yml:20: action \.\/\.github\/actions\/extra-check is not supported by local-ci/)
  assert.throws(() => localStep({ line: 21, uses: "actions/cache@abc" }, ctx), /action actions\/cache is not supported/)
  // M12: setup-node with another Node.js version than .node-version
  assert.throws(() => localStep({ line: 22, uses: "actions/setup-node@abc", with: { "node-version": "24" } }, ctx), /quality\.yml:22: actions\/setup-node without node-version-file: \.node-version/)
  assert.throws(() => localStep({ line: 23, uses: "actions/setup-node@abc", with: { "node-version-file": ".node-version", "node-version": "24" } }, ctx), /without node-version-file/)
  assert.equal(localStep({ uses: "actions/setup-node@abc", with: { "node-version-file": ".node-version", cache: "npm" } }, ctx).action, "skip")
  assert.equal(localStep({ uses: "actions/checkout@abc # v6" }, ctx).action, "skip")
  // 3 回目の差分のレビュー: CI の結果を変える with: と手順の key は止める
  assert.throws(() => localStep({ line: 24, uses: "actions/upload-artifact@abc", with: { name: "x", path: "missing/", "if-no-files-found": "error" } }, ctx), /quality\.yml:24: actions\/upload-artifact with if-no-files-found: "error" is not supported/)
  assert.throws(() => localStep({ line: 25, uses: "actions/checkout@abc", with: { ref: "${{ github.sha }}", path: "src" } }, ctx), /actions\/checkout with path: "src" is not supported/)
  assert.throws(() => localStep({ line: 26, uses: "actions/checkout@abc", with: { ref: "main" } }, ctx), /actions\/checkout with ref: "main" is not supported/)
  assert.throws(() => localStep({ line: 27, uses: "actions/checkout@abc", if: "false" }, ctx), /step key if false of actions\/checkout is not supported/)
  assert.throws(() => localStep({ line: 28, uses: "actions/upload-artifact@abc", "continue-on-error": "true" }, ctx), /step key continue-on-error of actions\/upload-artifact/)
  assert.throws(() => localStep({ line: 29, uses: "actions/checkout@abc", if: "always()" }, ctx), /quality\.yml:29: step key if always\(\) of actions\/checkout is not supported/)
  assert.equal(localStep({ uses: "actions/upload-artifact@abc", if: "always()", with: { name: "x", path: "a/", "if-no-files-found": "ignore", "retention-days": "7" } }, ctx).action, "skip")
  // 4 回目の差分のレビューの nit 2: upload-artifact の if: は always() だけ
  for (const condition of ["failure()", "success()", "always() && false"]) {
    assert.throws(() => localStep({ line: 30, uses: "actions/upload-artifact@abc", if: condition, with: { name: "x" } }, ctx),
      (error) => error.message === `.github/workflows/quality.yml:30: step key if ${condition} of actions/upload-artifact is not supported by local-ci (it skips the action)`, condition)
  }
})

test("needs, runs-on, timeout-minutes and permissions of a step-run job stop local-ci until STEP_JOBS_SETUP_DIGEST is updated", () => {
  assert.equal(stepJobsSetupDigest(jobs), STEP_JOBS_SETUP_DIGEST)
  // PR #100 の 3 回目の差分のレビューの K1〜K4。どれも、手元は job を実行し、CI だけが skipped か失敗になりうる
  const changes = {
    "registry-install needs skills-fixtures": workflowText.replace("  registry-install:\n    needs: [plan, static]\n", "  registry-install:\n    needs: [plan, static, skills-fixtures]\n"),
    "skills-package runs-on windows": editJob("skills-package", (body) => body.replace("    runs-on: ubuntu-24.04\n", "    runs-on: windows-2025\n")),
    "skills-fixtures timeout-minutes": workflowText.replace("    timeout-minutes: 30\n", "    timeout-minutes: 3\n"),
    "registry-install permissions": workflowText.replace("  registry-install:\n    needs: [plan, static]\n", "  registry-install:\n    needs: [plan, static]\n    permissions: {}\n"),
    "a permission inside a block of static": editJob("static", (body) => body.replace("    runs-on: ubuntu-24.04\n", "    runs-on: ubuntu-24.04\n    permissions:\n      contents: read\n")),
  }
  for (const [what, text] of Object.entries(changes)) {
    assert.notEqual(text, workflowText, what)
    assert.deepEqual(kinds(checkCorrespondence(parseWorkflow(text))), ["quality.yml step job settings changed"], what)
  }
  const block = parseWorkflow(changes["a permission inside a block of static"])
  const nested = parseWorkflow(editJob("static", (body) => body.replace("    runs-on: ubuntu-24.04\n", "    runs-on: ubuntu-24.04\n    permissions:\n      contents: write\n")))
  assert.notEqual(stepJobsSetupDigest(nested), stepJobsSetupDigest(block), "a nested line of a key is part of the digest")
  const comment = workflowText.replace("  registry-install:\n    needs: [plan, static]\n", "  registry-install:\n    # a note\n    needs: [plan, static]\n")
  assert.equal(stepJobsSetupDigest(parseWorkflow(comment)), STEP_JOBS_SETUP_DIGEST)
})

test("the top-level name, on, permissions and concurrency stop local-ci until WORKFLOW_SETTINGS_DIGEST is updated", () => {
  assert.equal(workflowSettingsDigest(workflowText), WORKFLOW_SETTINGS_DIGEST)
  assert.deepEqual(workflowProblems(workflowText).problems, [])
  // PR #100 の 4 回目の差分のレビューへの対応: 2 回目の差分のレビューの Low 1（最上位の値を比べない）をやめた
  const changes = {
    "contents: none for the jobs without their own permissions": workflowText.replace("\npermissions:\n  contents: read\n", "\npermissions:\n  contents: none\n"),
    "a paths filter on pull_request": workflowText.replace("\n  pull_request:\n", "\n  pull_request:\n    paths:\n      - src/**\n"),
    "cancel-in-progress for every event": workflowText.replace("  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n", "  cancel-in-progress: true\n"),
    "another workflow name": workflowText.replace("name: Quality\n", "name: Quality checks\n"),
  }
  for (const [what, text] of Object.entries(changes)) {
    assert.notEqual(text, workflowText, what)
    const { problems } = workflowProblems(text)
    assert.deepEqual(kinds(problems), ["quality.yml top-level settings changed"], what)
    assert.match(problems[0], /^quality\.yml top-level settings changed \(digest [0-9a-f]{64}, local-ci expects [0-9a-f]{64}\): local-ci does not apply name, on, permissions, concurrency; .* then update WORKFLOW_SETTINGS_DIGEST in scripts\/verify\/local-ci\.mjs$/, what)
  }
  // 注釈、空行、行末の空白と、jobs: の中の変更は、digest を変えない
  const unchanged = {
    "a comment line": workflowText.replace("\non:\n", "\n# a note\non:\n"),
    "a blank line": workflowText.replace("\non:\n", "\n\non:\n"),
    "trailing spaces": workflowText.replace("\non:\n", "\non:   \n"),
    "a change in static": editJob("static", (body) => body.replace("      - run: npm run quality:source\n", "      - run: npm run quality:source\n      - run: echo extra\n")),
  }
  for (const [what, text] of Object.entries(unchanged)) {
    assert.notEqual(text, workflowText, what)
    assert.equal(workflowSettingsDigest(text), WORKFLOW_SETTINGS_DIGEST, what)
  }
  // 最上位の同じ key の 2 回目、ブロックの文字列、tab の字下げ
  assert.match(topLevelProblems(`${workflowText}\non:\n  push:\n`).join("\n"), /: top-level on appears twice, which local-ci does not read/)
  assert.match(topLevelProblems(workflowText.replace("name: Quality\n", "name: |\n  Quality\n")).join("\n"), /quality\.yml:1: unsupported syntax for local-ci: name: \|/)
  assert.match(topLevelProblems(workflowText.replace("\n  contents: read\n", "\n\tcontents: read\n")).join("\n"), /quality\.yml:9: unsupported syntax for local-ci: contents: read/)
})

test("the lines of the skipped steps (action versions, with: values, names, conditions) stop local-ci until SKIPPED_STEPS_DIGEST is updated", () => {
  assert.equal(skippedStepsDigest(jobs), SKIPPED_STEPS_DIGEST)
  // PR #100 の 4 回目の差分のレビューへの対応: 版と、値を問わない with: の値（null の規則）は、それまで比べなかった
  const changes = {
    "a new version of actions/upload-artifact in site-browser": editJob("site-browser", (body) => body.replace(UPLOAD_USES, "actions/upload-artifact@0123456789abcdef0123456789abcdef01234567 # v8.0.0")),
    "the retention of registry-install's upload": editJob("registry-install", (body) => body.replace("          retention-days: 7\n", "          retention-days: 90\n")),
    "a path removed from site-browser's upload": editJob("site-browser", (body) => body.replace("            site/test-results-dev/\n", "")),
    "skills-fixtures' cache-dependency-path": editJob("skills-fixtures", (body) => body.replace("fixtures/react-host/package-lock.json", "fixtures/react-host/missing-lock.json")),
    "fetch-depth: 0 removed from skills-package (P7 of the fourth review)": editJob("skills-package", (body) => body.replace("          fetch-depth: 0\n", "")),
    "a name on static's checkout": editJob("static", (body) => body.replace("      - uses: actions/checkout@", "      - name: Check out\n        uses: actions/checkout@")),
    "a name on registry-install's npm ci": editJob("registry-install", (body) => body.replace("      - run: npm ci\n", "      - name: Install\n        run: npm ci\n")),
  }
  for (const [what, text] of Object.entries(changes)) {
    const problems = checkCorrespondence(parseWorkflow(text))
    assert.deepEqual(kinds(problems), [SKIPPED_DIGEST_CHANGED], what)
    assert.match(problems[0], /^quality\.yml skipped steps changed \(digest [0-9a-f]{64}, local-ci expects [0-9a-f]{64}\): local-ci does not run actions\/checkout, actions\/setup-node, actions\/upload-artifact and npm ci in the step-run jobs; .* then update SKIPPED_STEPS_DIGEST in scripts\/verify\/local-ci\.mjs$/, what)
  }
  // Dependabot は、ある action のすべての uses: の行を変える。手元の別の処理が代わる job の行も変わるため、REPLACED_JOBS_DIGEST でも止まる
  const bump = workflowText.replaceAll(CHECKOUT_USES, "actions/checkout@0123456789abcdef0123456789abcdef01234567 # v7.1.0")
  assert.deepEqual(kinds(checkCorrespondence(parseWorkflow(bump))), [SKIPPED_DIGEST_CHANGED, DIGEST_CHANGED])
  // 実行する手順の追加と変更、注釈、空行は、digest を変えない
  const unchanged = {
    "a new run step": editJob("static", (body) => body.replace("      - run: npm run quality:source\n", "      - run: npm run quality:source\n      - run: echo extra\n")),
    "a changed run step": editJob("skills-fixtures", (body) => body.replace("          npm run build\n", "          npm run build\n          npm test\n")),
    "a comment line in a with: mapping": editJob("skills-package", (body) => body.replace("          fetch-depth: 0\n", "          # full history\n          fetch-depth: 0\n")),
    "a blank line between steps": editJob("static", (body) => body.replace("      - run: npm ci\n", "      - run: npm ci\n\n")),
  }
  for (const [what, text] of Object.entries(unchanged)) assert.equal(skippedStepsDigest(parseWorkflow(text)), SKIPPED_STEPS_DIGEST, what)
})

test("local-ci refuses another Node.js than .node-version, for itself and for the node on PATH", () => {
  assert.deepEqual(nodeProblems("26.14.0\n", { running: "v26.14.0", onPath: "v26.14.0" }), { required: "v26.14.0", problems: [] })
  assert.deepEqual(nodeProblems("v26.14.0", { running: "v26.14.0", onPath: "v26.14.0" }).problems, [])
  // Independent review I3: the default node on the reviewer's Mac is v24.10.0, and a static test fails with it.
  assert.deepEqual(nodeProblems("26.14.0", { running: "v24.10.0", onPath: "v24.10.0" }).problems, [
    "local-ci runs on node v24.10.0; .node-version (used by CI's setup-node) requires v26.14.0. Put Node v26.14.0 first on PATH",
    "the node on PATH, which the job steps run, is v24.10.0; .node-version requires v26.14.0",
  ])
  assert.deepEqual(nodeProblems("26.14.0", { running: "v26.14.0", onPath: null }).problems, ["the node on PATH, which the job steps run, is missing; .node-version requires v26.14.0"])
})

test("node_modules must hold the exact versions of package-lock.json; a missing optional or devOptional package is allowed", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "local-ci-modules-")))
  try {
    const put = (path, version) => { mkdirSync(join(dir, path), { recursive: true }); writeFileSync(join(dir, path, "package.json"), JSON.stringify({ version })) }
    put("node_modules/a", "1.0.0")
    put("node_modules/a/node_modules/e", "3.0.0")
    put("node_modules/b", "2.0.1")
    put("node_modules/@s/z", "1.0.0")
    put("node_modules/@s/y", "1.0.0")
    put("node_modules/x", "1.0.0")
    mkdirSync(join(dir, "node_modules/.bin"))
    writeFileSync(join(dir, "node_modules/.package-lock.json"), "{}")
    // 中身を消されたディレクトリの代わり（PR #100 の差分のレビューの nit 4：例外で終わった）
    symlinkSync(join(dir, "gone"), join(dir, "node_modules/@gone"))
    const lock = { packages: {
      "": { name: "root" },
      "node_modules/a": { version: "1.0.0" },
      "node_modules/a/node_modules/e": { version: "3.0.0" },
      "node_modules/b": { version: "2.0.0" },
      "node_modules/@s/z": { version: "1.0.0" },
      "node_modules/c": { version: "1.0.0", optional: true, os: ["linux"] },
      "node_modules/f": { version: "1.0.0", devOptional: true },
      "node_modules/d": { version: "1.0.0" },
      "node_modules/l": { resolved: "packages/l", link: true },
    } }
    // Independent review M3: @babel/core 7.29.13 against the lock's 7.29.17 was not reported by npm ls --all.
    assert.deepEqual(nodeModulesProblems(lock, dir), [
      "node_modules/b: 2.0.1 is installed (package-lock.json has 2.0.0)",
      "node_modules/d: missing (package-lock.json has 1.0.0)",
      "node_modules/@gone: cannot be read (ENOENT)",
      "node_modules/@s/y: not in package-lock.json",
      "node_modules/x: not in package-lock.json",
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  // The repository's own node_modules after npm ci (CI) or an up-to-date install matches its package-lock.json.
  // just test checks this first and exits 2; node --test run directly fails here instead (PR #100 delta review nit 3).
  assert.deepEqual(nodeModulesProblems(JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")), root), [],
    "this working tree's node_modules differs from package-lock.json; run npm ci, then run the test again")
})

test("every step of every selected job is checked before any job starts", () => {
  // Independent review M2: a run step before an unsupported step ran in a real run.
  const mutated = parseWorkflow(workflowText.replace("      - name: Verify the Agent Skill package and fixed source\n",
    "      - name: First\n        run: echo first\n      - name: Second\n        if: always()\n        run: echo second\n      - name: Verify the Agent Skill package and fixed source\n"))
  assert.throws(() => stepPlans(mutated, new Set(["static", "skills-package"])), /step key if is not supported by local-ci/)
  assert.equal(stepPlans(mutated, new Set(["static"])).size, 1, "a job that is not selected is not checked")
  assert.deepEqual([...stepPlans(jobs, new Set(["static", "preview"])).keys()], ["static"], "preview runs full-pair.sh, not quality.yml steps")
})

test("with: values and step keys of a skipped action in the real quality.yml stop local-ci when CI could fail", () => {
  // PR #100 の 3 回目の差分のレビューの U1 と U2: 手元は action を飛ばすため、これらの値では手元だけが合格した
  const step = "      - name: Verify the Agent Skill package and fixed source\n"
  const u1 = parseWorkflow(workflowText.replace(step, `      - uses: ${UPLOAD_USES}\n` +
    "        with:\n          name: skills-package-report\n          path: skills/flow-design/report/\n          if-no-files-found: error\n" + step))
  assert.throws(() => stepPlans(u1, new Set(["skills-package"])), /actions\/upload-artifact with if-no-files-found: "error" is not supported by local-ci/)
  const checkout = editJob("skills-package", (body) => body.replace("          persist-credentials: false\n", "          persist-credentials: false\n          path: src\n"))
  assert.throws(() => stepPlans(parseWorkflow(checkout), new Set(["skills-package"])), /actions\/checkout with path: "src" is not supported by local-ci/)
  // 変えない値（ignore、warn、retention-days、if: always()）と、実際の quality.yml の 5 つの job は止めない
  const warn = parseWorkflow(workflowText.replace(step, `      - if: always()\n        uses: ${UPLOAD_USES}\n` +
    "        with:\n          name: skills-package-report\n          path: skills/flow-design/report/\n          if-no-files-found: warn\n          retention-days: 3\n" + step))
  assert.equal(stepPlans(warn, new Set(["skills-package"])).get("skills-package").filter((plan) => plan.action === "skip").length, 3)
  assert.equal(stepPlans(jobs, new Set(RUNNABLE_STEP_JOBS)).size, 5)
})

test("checkout, setup-node and npm ci must be the first steps of a step-run job, once; an upload-artifact name is <job>-run_id", () => {
  // PR #100 の 4 回目の差分のレビューの D4-1: 手元はこれらを最初の手順の前に用意するため、消す、動かす、2 回目を加えると手元だけが合格した
  for (const entry of LOCAL_JOBS.filter((item) => item.mode === "steps")) assert.deepEqual(stepJobStepProblems(entry.workflow[0], jobs.get(entry.workflow[0])), [], entry.job)
  const checkout = `      - uses: ${CHECKOUT_USES}\n` + "        with:\n          ref: ${{ github.sha }}\n          fetch-depth: 0\n          persist-credentials: false\n"
  const setup = `      - uses: ${SETUP_NODE_USES}\n` + "        with:\n          node-version-file: .node-version\n"
  const npmCi = "      - run: npm ci\n"
  const second = `      - uses: ${CHECKOUT_USES}\n` + "        with:\n          persist-credentials: false\n"
  const changes = {
    "skills-package without checkout": editJob("skills-package", (body) => body.replace(checkout, "")),
    "skills-package without setup-node": editJob("skills-package", (body) => body.replace(setup, "")),
    "skills-package checkout after the run step": editJob("skills-package", (body) => body.replace(checkout, "").replace(/\n$/, "").concat(checkout, "\n")),
    "static: a second checkout after npm ci": editJob("static", (body) => body.replace(npmCi, npmCi + second)),
    "static: npm ci after npm run quality:source": editJob("static", (body) => body.replace(npmCi, "").replace("      - run: npm run quality:source\n", "      - run: npm run quality:source\n" + npmCi)),
    "static: setup-node after npm ci": editJob("static", (body) => { const s = body.indexOf("      - uses: actions/setup-node"); const e = body.indexOf(npmCi); return body.slice(0, s) + npmCi + body.slice(s, e) + body.slice(e + npmCi.length) }),
    "registry-install upload-artifact named like site-browser's": editJob("registry-install", (body) => body.replace("name: registry-install-${{ github.run_id }}", "name: site-browser-${{ github.run_id }}")),
    "registry-install: a second upload-artifact": editJob("registry-install", (body) => { const s = body.indexOf("      - name: Preserve"); const e = body.indexOf("          retention-days: 7\n", s) + "          retention-days: 7\n".length; assert.ok(s > 0 && e > s); return body.slice(0, e) + body.slice(s, e) + body.slice(e) }),
  }
  for (const [what, text] of Object.entries(changes)) {
    const problems = checkCorrespondence(parseWorkflow(text)).filter((problem) => !/^quality\.yml (?:step job settings|skipped steps) changed/.test(problem))
    assert.ok(problems.length > 0 && problems.every((problem) => /step \d+|actions\/upload-artifact name|a second actions\/upload-artifact/.test(problem)), `${what}: ${problems.join(" | ")}`)
  }
  // 実行する手順の追加と、job の最後の upload-artifact は止めない
  const added = editJob("static", (body) => body.replace("      - run: npm run quality:source\n", "      - run: npm run quality:source\n      - run: echo extra\n"))
  assert.deepEqual(checkCorrespondence(parseWorkflow(added)), [])
})

// scripts/verify/local-ci-keys.md の 4 つの表（workflow、job、step、with）。行は、列の値の配列（` を除く。\| は表の中の |）
const KEY_TABLES = (() => {
  const tables = {}
  let name = null
  for (const line of readFileSync(fileURLToPath(new URL("./local-ci-keys.md", import.meta.url)), "utf8").split("\n")) {
    const heading = /^## ([a-z]+)/.exec(line)
    if (heading) { name = heading[1]; continue }
    if (name && line.startsWith("|")) (tables[name] ??= []).push(line.replace(/^\|\s*|\s*\|$/g, "").split(/\s*(?<!\\)\|\s*/).map((cell) => cell.replaceAll("`", "")))
  }
  // 見出しの行と区切りの行を除く
  return Object.fromEntries(Object.entries(tables).map(([table, [, , ...rows]]) => [table, rows]))
})()
const tableColumn = (table, column) => new Map(KEY_TABLES[table].map((cells) => [cells[0], cells[column]]))
const KEYS = {
  workflow: tableColumn("workflow", 1),
  jobSteps: tableColumn("job", 1), jobReplaced: tableColumn("job", 2),
  stepRun: tableColumn("step", 1), stepSkipped: tableColumn("step", 2), stepReplaced: tableColumn("step", 3),
  with: new Map((KEY_TABLES.with ?? []).map(([action, key, local]) => [`${action} ${key}`, local])),
}
// GitHub の workflow の構文（docs.github.com の Workflow syntax for GitHub Actions）の key
// github/docs の content/actions/reference/workflows-and-actions/workflow-syntax.md（commit 51b65b01、2026-12-16）の見出しの key。
// この後に GitHub が加える key は、表の * の行で扱われる（PR #100 の 5 回目の差分のレビューの L2: cache-mode、background、wait、
// wait-all、cancel、parallel が欠けていた）
const GITHUB_KEYS = {
  workflow: ["name", "run-name", "on", "permissions", "env", "defaults", "concurrency", "cache-mode", "jobs"],
  job: ["name", "permissions", "needs", "if", "runs-on", "snapshot", "environment", "concurrency", "cache-mode", "outputs", "env", "defaults", "steps",
    "timeout-minutes", "strategy", "continue-on-error", "container", "services", "uses", "with", "secrets"],
  step: ["id", "if", "name", "uses", "run", "working-directory", "shell", "with", "env", "continue-on-error", "timeout-minutes", "background",
    "wait", "wait-all", "cancel", "parallel"],
}

test("local-ci-keys.md lists every GitHub workflow key and every key quality.yml uses, and matches the keys local-ci.mjs accepts", () => {
  // PR #100 の 4 回目の差分のレビューへの対応: 1 つずつ見つかった誤った合格をやめるため、すべての key の扱いを表にする
  for (const [table, keys] of Object.entries(GITHUB_KEYS)) {
    const listed = KEY_TABLES[table].map((cells) => cells[0])
    assert.equal(new Set(listed).size, listed.length, `${table}: a key is listed twice`)
    assert.deepEqual([...keys, "*"].filter((key) => !listed.includes(key)), [], `${table}: keys missing from local-ci-keys.md`)
    const columns = { workflow: 1, job: 2, step: 3 }[table]
    for (const cells of KEY_TABLES[table]) for (const value of cells.slice(1, 1 + columns)) assert.ok(["run", "compare", "stop"].includes(value), `${table} ${cells[0]}: ${value}`)
  }
  for (const [, , value] of KEY_TABLES.with) assert.ok(["compare", "stop"].includes(value), value)
  for (const action of SKIPPED_ACTIONS.keys()) assert.equal(KEYS.with.get(`${action} *`), "stop", action)
  // 表にない key は、手順を実行する job では止め、代わる job では REPLACED_JOBS_DIGEST で比べる
  assert.deepEqual([KEYS.workflow, KEYS.jobSteps, KEYS.stepRun, KEYS.stepSkipped].map((rows) => rows.get("*")), ["stop", "stop", "stop", "stop"])
  assert.deepEqual([...new Set([...KEYS.jobReplaced.values(), ...KEYS.stepReplaced.values()])], ["compare"])

  // quality.yml が使うすべての key が表にあり（* の行ではない）、その列は stop でない
  const used = []
  for (const line of workflowText.split("\n")) {
    const key = /^([A-Za-z0-9_-]+):/.exec(line)?.[1]
    if (key) used.push(["workflow", key, KEYS.workflow])
  }
  for (const [id, job] of jobs) {
    const replaced = REPLACED_JOBS.includes(id)
    for (const key of job.keys) used.push([`job ${id}`, key, replaced ? KEYS.jobReplaced : KEYS.jobSteps])
    for (const step of job.steps) {
      const where = `${WORKFLOW}:${step.line}`
      for (const key of Object.keys(step).filter((key) => key !== "line")) {
        used.push([`step ${where}`, key, replaced ? KEYS.stepReplaced : step.uses !== undefined ? KEYS.stepSkipped : KEYS.stepRun])
      }
      if (!replaced && step.uses !== undefined) for (const key of Object.keys(step.with ?? {})) used.push([`with ${where}`, `${step.uses.split("@")[0]} ${key}`, KEYS.with])
    }
  }
  assert.ok(used.length > 200, `${used.length} keys`)
  assert.deepEqual(used.filter(([, key, rows]) => !rows.has(key)).map(([where, key]) => `${where} ${key}`), [], "quality.yml uses keys that local-ci-keys.md does not list")
  assert.deepEqual(used.filter(([, key, rows]) => rows.get(key) === "stop").map(([where, key]) => `${where} ${key}`), [], "quality.yml uses keys that local-ci-keys.md says stop local-ci")

  // local-ci.mjs の規則が受け入れる key は、表の run と compare の key
  const accepted = (rows) => [...rows].filter(([key, value]) => key !== "*" && value !== "stop").map(([key]) => key).sort()
  assert.deepEqual(accepted(KEYS.workflow), [...TOP_LEVEL_KEYS].sort())
  assert.deepEqual(accepted(KEYS.jobSteps), [...STEP_JOB_KEYS].sort())
  assert.deepEqual(accepted(KEYS.stepRun), [...RUN_STEP_KEYS].sort())
  assert.deepEqual(accepted(KEYS.stepSkipped), Object.keys(SKIPPED_STEP_KEYS).sort())
  for (const [action, rules] of SKIPPED_ACTION_WITH) {
    assert.deepEqual(KEY_TABLES.with.filter(([name, key, local]) => name === action && key !== "*" && local !== "stop").map(([, key]) => key).sort(), Object.keys(rules).sort(), action)
  }
})

test("each row of local-ci-keys.md is what local-ci does: a stop key stops it, a changed or removed compare value stops it, a run key is applied", () => {
  assert.deepEqual(localCiProblems(workflowText), [])
  const ctx = { runnerTemp: "/tmp/job/runner-temp", platform: "darwin" }
  const lines = workflowText.split("\n")
  const insertAfter = (lineNumber, added) => { const copy = lines.slice(); copy.splice(lineNumber, 0, added); return copy.join("\n") }
  const keyOf = (key) => key === "*" ? "x-unknown-key" : key
  const expectStop = (what, text, pattern) => {
    assert.notEqual(text, workflowText, what)
    const problems = localCiProblems(text)
    assert.ok(problems.length > 0, `${what}: local-ci does not stop`)
    if (pattern) assert.ok(problems.some((problem) => pattern.test(problem)), `${what}: ${problems.join(" | ")}`)
  }
  const run = (what, check) => { assert.ok(check, `${what}: the test has no check for this run row`); check() }
  const compare = (what, change) => { assert.ok(change, `${what}: the test has no change for this compare row`); expectStop(what, ...change) }

  // workflow
  const workflowChanges = {
    name: [workflowText.replace("name: Quality\n", "name: Quality checks\n"), /top-level settings changed/],
    on: [workflowText.replace("\n  pull_request:\n", "\n  pull_request:\n    paths:\n      - src/**\n"), /top-level settings changed/],
    permissions: [workflowText.replace("\npermissions:\n  contents: read\n", "\npermissions:\n  contents: write\n"), /top-level settings changed/],
    concurrency: [workflowText.replace("  group: quality-${{ github.ref }}\n", "  group: quality\n"), /top-level settings changed/],
  }
  const workflowRuns = { jobs: () => assert.deepEqual([...jobs.keys()].sort(), LOCAL_JOBS.flatMap((entry) => entry.workflow).sort()) }
  for (const [key, value] of KEYS.workflow) {
    const what = `workflow key ${key}`
    if (value === "stop") expectStop(what, workflowText.replace("\njobs:\n", `\n${keyOf(key)}: x\n\njobs:\n`), new RegExp(`top-level ${keyOf(key)} is not applied by local-ci`))
    else if (value === "compare") compare(what, workflowChanges[key])
    else run(what, workflowRuns[key])
  }

  // job: 手順を実行する job（skills-package に加える）
  const jobChanges = {
    needs: [editJob("skills-package", (body) => body.replace("    needs: plan\n", "    needs: [plan, static]\n")), /step job settings changed/],
    if: [editJob("skills-package", (body) => body.replace("    if: needs.plan.outputs.skills == 'true'\n", "    if: always()\n")), /job skills-package condition changed/],
    "runs-on": [editJob("skills-package", (body) => body.replace("    runs-on: ubuntu-24.04\n", "    runs-on: macos-15\n")), /step job settings changed/],
    "timeout-minutes": [editJob("skills-fixtures", (body) => body.replace("    timeout-minutes: 30\n", "    timeout-minutes: 3\n")), /step job settings changed/],
    permissions: [editJob("static", (body) => body.replace("    runs-on: ubuntu-24.04\n", "    runs-on: ubuntu-24.04\n    permissions:\n      contents: write\n")), /step job settings changed/],
  }
  const jobRuns = {
    steps: () => {
      const plans = stepPlans(jobs, new Set(RUNNABLE_STEP_JOBS))
      assert.deepEqual([...plans.keys()], RUNNABLE_STEP_JOBS)
      for (const [job, steps] of plans) assert.ok(steps.some((step) => step.action === "run"), job)
    },
  }
  for (const [key, value] of KEYS.jobSteps) {
    const what = `job key ${key} of a step-run job`
    if (value === "stop") expectStop(what, editJob("skills-package", (body) => body.replace("  skills-package:\n", `  skills-package:\n    ${keyOf(key)}: x\n`)), new RegExp(`job skills-package uses ${keyOf(key)}, which local-ci does not apply`))
    else if (value === "compare") compare(what, jobChanges[key])
    else run(what, jobRuns[key])
  }
  // job: 代わる job（その key のない最初の job に加える。すべての job にある key は値を変える）
  for (const key of KEYS.jobReplaced.keys()) {
    const id = REPLACED_JOBS.find((job) => !jobs.get(job).keys.includes(keyOf(key)))
    const text = id ? editJob(id, (body) => body.replace(`  ${id}:\n`, `  ${id}:\n    ${keyOf(key)}: x\n`))
      : { "runs-on": editJob("preview-full", (body) => body.replace("    runs-on: ubuntu-24.04\n", "    runs-on: ubuntu-22.04\n")),
        steps: editJob("quality-summary", (body) => body.replace("\n    steps:\n", "\n    steps:\n      - run: echo extra\n")) }[key]
    compare(`job key ${key} of a replaced job`, text && [text, /^quality\.yml replaced jobs changed/])
  }

  // step: 実行する手順（skills-package の name: のある run: の手順に加える）
  const runStep = "      - name: Verify the Agent Skill package and fixed source\n"
  const stepRuns = {
    run: () => {
      assert.deepEqual(localStep({ line: 1, run: "echo a" }, ctx).command, ["bash", "-e", "-c", "echo a"])
      assert.equal(stepPlans(jobs, new Set(["skills-package"])).get("skills-package").at(-1).command.at(-1), jobs.get("skills-package").steps.at(-1).run)
    },
    name: () => {
      assert.equal(localStep({ line: 1, name: "Check", run: "x" }, ctx).name, "Check")
      assert.throws(() => localStep({ line: 1, name: "Check ${{ matrix.os }}", run: "x" }, ctx), /expression in step name/)
    },
    shell: () => {
      assert.deepEqual(localStep({ line: 1, shell: "bash", run: "x" }, ctx).command, ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", "x"])
      assert.throws(() => localStep({ line: 1, shell: "sh", run: "x" }, ctx), /shell sh is not supported/)
    },
    env: () => {
      assert.deepEqual(localStep({ line: 1, run: "x", env: { A: "${{ runner.temp }}/a" } }, ctx).env, { A: "/tmp/job/runner-temp/a" })
      assert.throws(() => localStep({ line: 1, run: "x", env: { A: "${{ github.sha }}" } }, ctx), /expression \$\{\{ github\.sha \}\} is not supported/)
    },
  }
  for (const [key, value] of KEYS.stepRun) {
    const what = `step key ${key} of a run step`
    if (value === "stop") expectStop(what, editJob("skills-package", (body) => body.replace(runStep, `${runStep}        ${keyOf(key)}: x\n`)))
    else if (value === "run") run(what, stepRuns[key])
    else assert.fail(`${what}: no compare rows are expected for run steps`)
  }
  // step: 飛ばす手順（skills-package の checkout に加える）
  const checkout = `      - uses: ${CHECKOUT_USES}\n`
  const skippedChanges = {
    uses: [editJob("skills-package", (body) => body.replace(SETUP_NODE_USES.split(" ")[0], "actions/setup-node@0123456789abcdef0123456789abcdef01234567")), /skipped steps changed/],
    with: [editJob("skills-package", (body) => body.replace("          fetch-depth: 0\n", "          fetch-depth: 1\n")), /actions\/checkout with fetch-depth: "1" is not supported/],
    name: [editJob("skills-package", (body) => body.replace(checkout, `${checkout}        name: Check out\n`)), /skipped steps changed/],
    if: [editJob("registry-install", (body) => body.replace("        if: always()\n", "        if: failure()\n")), /step key if failure\(\) of actions\/upload-artifact is not supported/],
  }
  for (const [key, value] of KEYS.stepSkipped) {
    const what = `step key ${key} of a skipped step`
    // 飛ばす手順の行はすべて SKIPPED_STEPS_DIGEST に入るため、digest の行ではなく、key の規則の行を求める（5 回目の差分のレビューの L4）
    // env: は mapping の値で加える（x では「mapping でない」の行で止まり、key の規則を確かめない）
    const added = key === "env" ? "env:\n          A: x" : `${keyOf(key)}: x`
    if (value === "stop") expectStop(what, editJob("skills-package", (body) => body.replace(checkout, `${checkout}        ${added}\n`)),
      new RegExp(`: step key ${keyOf(key)} of actions/checkout is not supported by local-ci \\(it skips the action\\)$`))
    else if (value === "compare") compare(what, skippedChanges[key])
    else assert.fail(`${what}: no run rows are expected for skipped steps`)
  }
  // step: 代わる job の手順（その key のない、ブロックで始まらない最初の手順に加える）
  for (const key of KEYS.stepReplaced.keys()) {
    const step = REPLACED_JOBS.flatMap((id) => jobs.get(id).steps).find((item) => !Object.hasOwn(item, keyOf(key)) && !/:\s*\|$/.test(lines[item.line - 1]))
    compare(`step key ${key} of a replaced job`, [insertAfter(step.line, `        ${keyOf(key)}: x`), /^quality\.yml replaced jobs changed/])
  }

  // with: 認める値は変えると止まり、行を消しても止まる（ブロックの値は中の行を変える）。ほかの key は加えると止まる
  for (const [action, key, value] of KEY_TABLES.with) {
    const what = `with ${key} of ${action}`
    const steps = RUNNABLE_STEP_JOBS.flatMap((id) => jobs.get(id).steps).filter((step) => step.uses?.startsWith(`${action}@`))
    if (value === "stop") {
      const withLine = lines.findIndex((line, index) => index >= steps[0].line - 1 && line === "        with:")
      // 飛ばす手順の行はすべて SKIPPED_STEPS_DIGEST に入るため、digest の行ではなく、with: の規則の行を求める（setup-node の
      // node-version は、node-version-file の規則の行）
      expectStop(what, insertAfter(withLine + 1, `          ${keyOf(key)}: x`), action === "actions/setup-node" && key === "node-version"
        ? /: actions\/setup-node without node-version-file: \.node-version is not supported by local-ci/
        : new RegExp(`: ${action} with ${keyOf(key)}: "x" is not supported by local-ci \\(it skips the action\\)$`))
      continue
    }
    const step = steps.find((item) => item.with?.[key] !== undefined)
    assert.ok(step, `${what}: quality.yml does not use this compare row`)
    const index = lines.findIndex((line, at) => at >= step.line - 1 && line.startsWith(`          ${key}:`))
    const block = /:\s*\|$/.test(lines[index])
    const changed = lines.slice()
    changed[index + (block ? 1 : 0)] += "x"
    expectStop(`${what} changed`, changed.join("\n"))
    if (!block) expectStop(`${what} removed`, lines.filter((_, at) => at !== index).join("\n"))
  }
})

test("static's node --test line runs this test, and just test takes the line from quality.yml", () => {
  const runs = jobs.get("static").steps.map((step) => step.run).filter(Boolean)
  assert.equal(runs.filter((run) => run.startsWith("node --test ") && run.split(" ").includes("scripts/verify/local-ci.test.mjs")).length, 1)
  assert.equal(unitTestCommands(jobs).filter((run) => run.includes("scripts/verify/local-ci.test.mjs")).length, 1)
})

test("--run-steps runs the job's steps in order, stops at the first failure and keeps RUNNER_TEMP in the job directory", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "local-ci-test-")))
  try {
    const checkout = join(dir, "checkout")
    const jobDir = join(dir, "job")
    mkdirSync(join(checkout, ".github/workflows"), { recursive: true })
    mkdirSync(jobDir)
    writeFileSync(join(checkout, WORKFLOW), [
      "jobs:",
      "  static:",
      "    runs-on: ubuntu-24.04",
      "    steps:",
      "      - uses: actions/checkout@abc # v1",
      "      - run: npm ci",
      "      - name: Write into runner temp",
      "        env:",
      "          TARGET: ${{ runner.temp }}/out.txt",
      "        run: printf '%s' \"$CI $PWD\" > \"$TARGET\"",
      "      - name: Fail with 3",
      "        shell: bash",
      "        run: |",
      "          echo before",
      "          exit 3",
      "      - run: touch never-run",
      "      - uses: actions/upload-artifact@def",
      "        with:",
      "          path: |",
      "            kept/",
      "",
    ].join("\n"))
    mkdirSync(join(checkout, "kept"))
    writeFileSync(join(checkout, "kept/file.txt"), "evidence")
    const result = spawnSync(process.execPath, [script, "--run-steps", "static", checkout, jobDir], { encoding: "utf8" })
    assert.equal(result.status, 1)
    const steps = readFileSync(join(jobDir, "steps.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line))
    assert.deepEqual(steps.map(({ step, status, exit }) => ({ step, status, exit })), [
      { step: 1, status: "skipped", exit: undefined },
      { step: 2, status: "skipped", exit: undefined },
      { step: 3, status: "pass", exit: 0 },
      { step: 4, status: "fail", exit: 3 },
      { step: 5, status: "not-run", exit: undefined },
      { step: 6, status: "skipped", exit: undefined },
    ])
    assert.equal(readFileSync(join(jobDir, "runner-temp/out.txt"), "utf8"), `true ${checkout}`)
    assert.equal(existsSync(join(checkout, "never-run")), false)
    assert.match(readFileSync(join(jobDir, "job.log"), "utf8"), /## step 4: Fail with 3\nbefore\n/)
    assert.equal(readFileSync(join(jobDir, "artifacts/kept/file.txt"), "utf8"), "evidence")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("--run-steps runs nothing when a later step is unsupported", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "local-ci-test-")))
  try {
    const checkout = join(dir, "checkout")
    const jobDir = join(dir, "job")
    mkdirSync(join(checkout, ".github/workflows"), { recursive: true })
    mkdirSync(jobDir)
    writeFileSync(join(checkout, WORKFLOW), ["jobs:", "  static:", "    runs-on: ubuntu-24.04", "    steps:",
      "      - run: touch first-ran", "      - name: Second", "        if: always()", "        run: echo second", ""].join("\n"))
    const result = spawnSync(process.execPath, [script, "--run-steps", "static", checkout, jobDir], { encoding: "utf8" })
    assert.equal(result.status, 2)
    assert.equal(existsSync(join(checkout, "first-ran")), false)
    assert.equal(existsSync(join(jobDir, "steps.jsonl")), false)
    assert.match(readFileSync(join(jobDir, "job.log"), "utf8"), /quality\.yml:6: step key if is not supported by local-ci/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("--dry-run prints JSON lines: the plan, then each requested job with its run and skipped steps", () => {
  const result = spawnSync(process.execPath, [script, "static,skills-fixtures", "--dry-run"], { cwd: root, encoding: "utf8" })
  assert.equal(result.status, 0, result.stderr)
  const records = result.stdout.trim().split("\n").map((line) => JSON.parse(line))
  assert.equal(records[0].event, "start")
  assert.equal(records[0].head, execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim())
  assert.deepEqual(records[0].node, { required: `v${readFileSync(join(root, ".node-version"), "utf8").trim()}`, running: process.version, onPath: process.version })
  assert.match(records[0].lock, /\/flow-design-verify\.lock$/)
  assert.deepEqual(records.slice(1).map((record) => record.job), ["static", "skills-fixtures"])
  const staticSteps = records[1].steps
  assert.deepEqual(staticSteps.find((step) => step.name === "npm ci").action, "skip")
  assert.ok(staticSteps.some((step) => step.name === "npm run quality:source" && step.action === "run"))
  assert.deepEqual(records[2].steps.filter((step) => step.action === "run").map((step) => step.name),
    ["Verify static Agent Skills fixture inputs", "Build an isolated React fixture"])
})

test("--dry-run of the plan leaves preview out unless --with-preview, which first states the expected hold of the shared lock", () => {
  // A repository with only quality.yml and .node-version, and no origin/main: the range is unresolved, so the plan selects
  // every job, preview among them, as in CI, except a skills job when HEAD tracks no file of its area (plan.mjs
  // unresolvedSkillsScope). (The plan of this repository depends on the branch.)
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "local-ci-plan-")))
  try {
    mkdirSync(join(dir, ".github/workflows"), { recursive: true })
    writeFileSync(join(dir, WORKFLOW), workflowText)
    writeFileSync(join(dir, ".node-version"), readFileSync(join(root, ".node-version")))
    const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    git("init", "-q")
    git("add", ".")
    git("-c", "user.name=local-ci test", "-c", "user.email=local-ci@example.invalid", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "fixture")
    const dryRun = (...args) => {
      const result = spawnSync(process.execPath, [script, ...args, "--dry-run"], { cwd: dir, encoding: "utf8" })
      assert.equal(result.status, 0, result.stdout + result.stderr)
      return result.stdout.trim().split("\n").map((line) => JSON.parse(line))
    }
    const commit = (message) => {
      git("add", "-A")
      git("-c", "user.name=local-ci test", "-c", "user.email=local-ci@example.invalid", "-c", "commit.gpgsign=false", "commit", "-q", "-m", message)
    }
    const write = (file) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), "fixture\n") }
    const noSkills = "origin/main is not available; every job is selected, as in CI for an unresolved range (left out: " +
      "skills-package: the commit tracks no file under skills/flow-design/ or docs/agent-skills/, and no site/content/agent-skills.json; " +
      "skills-fixtures: the commit tracks no file under docs/agent-skills/fixtures/)"
    let [start, ...rest] = dryRun()
    assert.equal(start.planReason, noSkills)
    assert.deepEqual(start.planned, ["static", "registry-install", "site-browser", "preview"])
    assert.deepEqual(start.notRun, ["preview"])
    assert.deepEqual(rest.map((record) => record.job), ["static", "registry-install", "site-browser"])
    // Files that only the working tree has do not count, as in CI: the jobs run on a checkout of HEAD (review of PR #113, L1).
    for (const file of ["skills/flow-design/scripts/check-package.mjs", "docs/agent-skills/fixtures/react-host/package-lock.json"]) write(file)
    ;[start] = dryRun()
    assert.equal(start.dirty, 2)
    assert.equal(start.planReason, noSkills)
    assert.deepEqual(start.planned, ["static", "registry-install", "site-browser", "preview"])
    // With a tracked file in each skills area, the plan selects both jobs, also when the working tree has deleted the files.
    commit("skills")
    for (const file of ["skills", "docs"]) rmSync(join(dir, file), { recursive: true })
    ;[start, ...rest] = dryRun()
    assert.equal(start.dirty, 2)
    assert.equal(start.planReason, "origin/main is not available; every job is selected, as in CI for an unresolved range")
    assert.deepEqual(start.planned, ["static", "registry-install", "site-browser", "skills-package", "skills-fixtures", "preview"])
    assert.deepEqual(start.notRun, ["preview"])
    assert.deepEqual(rest.map((record) => record.job), ["static", "registry-install", "site-browser", "skills-package", "skills-fixtures"])
    assert.equal(rest.some((record) => record.event === "notice"), false)
    const opted = dryRun("--with-preview")
    assert.deepEqual(opted[0].notRun, [])
    assert.deepEqual(opted.slice(-2).map((record) => [record.event, record.job]), [["notice", "preview"], ["dry-run", "preview"]], "the notice comes right before the preview job")
    assert.deepEqual(opted.at(-2).hold, PREVIEW_HOLD)
    assert.match(opted.at(-2).message, /two full runs, expected 332 to 548 minutes/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
