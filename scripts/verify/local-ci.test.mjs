import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { checkCorrespondence, LOCAL_JOBS, localStep, parseWorkflow, selectJobs, WORKFLOW } from "./local-ci.mjs"

const root = fileURLToPath(new URL("../..", import.meta.url))
const script = fileURLToPath(new URL("./local-ci.mjs", import.meta.url))
const workflowText = readFileSync(join(root, WORKFLOW), "utf8")
const jobs = parseWorkflow(workflowText)
const plan = (overrides = {}) => ({ full: false, preview: false, site: false, registry: false, skills: false, skillsFixtures: false,
  scopedLanes: [], ...overrides })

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

test("the parser rejects syntax outside the subset it reads, with the line number", () => {
  const folded = "jobs:\n  static:\n    steps:\n      - run: >\n          npm ci\n"
  assert.throws(() => parseWorkflow(folded), /quality\.yml:4: unsupported syntax/)
  const stray = "jobs:\n  static:\n    steps:\n      - run: npm ci\n         odd: indent\n"
  assert.throws(() => parseWorkflow(stray), /quality\.yml:5: unsupported syntax/)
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
  const fullCondition = parseWorkflow(workflowText.replace("needs.plan.outputs.full == 'true' && needs.plan.outputs.date_only != 'true' }}", "needs.plan.outputs.full == 'true' }}"))
  assert.match(checkCorrespondence(fullCondition)[0], /^quality\.yml job preview-full-lane condition changed/)
  const withEnv = parseWorkflow(workflowText.replace("  static:\n    needs: plan\n", "  static:\n    needs: plan\n    env:\n      FOO: bar\n"))
  assert.deepEqual(checkCorrespondence(withEnv), ["quality.yml job static uses env, which local-ci does not apply"])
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
})

test("every step of the step-run jobs in quality.yml is reproducible", () => {
  for (const entry of LOCAL_JOBS.filter((item) => item.mode === "steps")) {
    for (const step of jobs.get(entry.workflow[0]).steps) localStep(step, { runnerTemp: "/tmp/r", platform: "darwin" })
  }
})

test("job selection follows the plan as quality.yml's conditions do", () => {
  assert.deepEqual([...selectJobs("plan", plan())], ["static"])
  assert.deepEqual([...selectJobs("plan", plan({ registry: true }))], ["static", "registry-install"])
  assert.deepEqual([...selectJobs("plan", plan({ site: true, skills: true, skillsFixtures: true }))], ["static", "site-browser", "skills-package", "skills-fixtures"])
  assert.deepEqual([...selectJobs("plan", plan({ preview: true, scopedLanes: [] }))], ["static"], "a preview group with no lane runs no lane in CI")
  assert.deepEqual([...selectJobs("plan", plan({ preview: true, scopedLanes: ["ssr"] }))], ["static", "preview"])
  assert.deepEqual([...selectJobs("plan", plan({ full: true, preview: true, site: true, registry: true }))], ["static", "registry-install", "site-browser", "preview"])
  assert.equal(selectJobs("plan", null).size, 6, "an unresolved range selects every job, as in CI")
  assert.deepEqual([...selectJobs("static,preview", plan())], ["static", "preview"])
  assert.throws(() => selectJobs("static,lint", plan()), /unknown job lint/)
  assert.throws(() => selectJobs("all", plan()), /unknown job all/)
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

test("--dry-run prints JSON lines: the plan, then each requested job with its run and skipped steps", () => {
  const result = spawnSync(process.execPath, [script, "static,skills-fixtures", "--dry-run"], { cwd: root, encoding: "utf8" })
  assert.equal(result.status, 0, result.stderr)
  const records = result.stdout.trim().split("\n").map((line) => JSON.parse(line))
  assert.equal(records[0].event, "start")
  assert.equal(records[0].head, execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim())
  assert.deepEqual(records.slice(1).map((record) => record.job), ["static", "skills-fixtures"])
  const staticSteps = records[1].steps
  assert.deepEqual(staticSteps.find((step) => step.name === "npm ci").action, "skip")
  assert.ok(staticSteps.some((step) => step.name === "npm run quality:source" && step.action === "run"))
  assert.deepEqual(records[2].steps.filter((step) => step.action === "run").map((step) => step.name),
    ["Verify static Agent Skills fixture inputs", "Build an isolated React fixture"])
})
