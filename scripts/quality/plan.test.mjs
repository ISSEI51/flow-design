import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { LANES_BY_PREVIEW_GROUP, classify, classifyPreviewGroups, classifySkills, dateOnlyPlan, planFromRange, resolveRange, scopedLanes } from "./plan.mjs"
import { LANES, PLAN_GROUPS, lanesForPlanGroups } from "./parallel-selection.mjs"

test("date-only plan is unavailable outside the first main push attempt", () => {
  for (const [event, attempt] of [["pull_request", 1], ["push", 2], ["push", 0]]) {
    assert.equal(dateOnlyPlan({ files: ["registry/releases/manifest.json"], event, attempt }), false)
  }
  assert.equal(dateOnlyPlan({ files: ["registry/releases/manifest.json"], event: "push", attempt: 1 }), true)
  assert.equal(dateOnlyPlan({ files: ["registry/releases/manifest.json", "README.md"], event: "push", attempt: 1 }), false)
})

// The v0.1.1 publication-date change (PR #65: dfc0563 and b29cfd8, pushed to main as 71450a7) changed only the
// release manifest and the release notes. The plan selects every check (full, site, registry, all four Preview groups)
// and is not a date-only candidate, on the pull request and on the main push. Whether the nine lanes then run or an
// earlier full result is reused is decided by preview-full-reuse (scripts/quality/full-reuse.mjs), not by the plan.
test("the release date and notes change selects every check and is not a date-only candidate", () => {
  const files = ["registry/releases/manifest.json", "registry/releases/v0.1.1-release-notes.md"]
  assert.deepEqual(classify(files), { full: true, preview: true, site: true, registry: true })
  assert.deepEqual(classifyPreviewGroups(files), ["Components", "Patterns", "Pages", "SSR"])
  assert.deepEqual(classifySkills(files), { skills: false, skillsFixtures: false })
  const base = "30c18285a95e57201466aca35444d57afd82e1aa"
  for (const [event, head, source, attempt] of [
    ["pull_request", "e90af9c92a5055b7f542bd53b603d0c146c88bfb", "merge-first-parent", 1],
    ["push", "71450a721da79e70b43154c321a6428b0f9d9eb3", "push-before", 1],
    ["push", "71450a721da79e70b43154c321a6428b0f9d9eb3", "push-before", 2],
  ]) {
    const plan = planFromRange({ event, base, head, source, reason: null }, files, { attempt })
    assert.equal(plan.full, true, `${event} ${attempt}`)
    assert.equal(plan.site, true)
    assert.equal(plan.registry, true)
    assert.deepEqual(plan.previewGroups, ["Components", "Patterns", "Pages", "SSR"])
    assert.deepEqual(plan.scopedLanes, [])
    assert.equal(plan.dateCandidate, false, `${event} attempt ${attempt}`)
  }
  // Each file alone also selects every check; only the manifest alone, on attempt 1 of a main push, is a date candidate.
  for (const file of files) assert.equal(classify([file]).full, true, file)
  const manifestOnly = planFromRange({ event: "push", base, head: base, source: "push-before", reason: null }, [files[0]], { attempt: 1 })
  assert.equal(manifestOnly.dateCandidate, true)
  const notesOnly = planFromRange({ event: "push", base, head: base, source: "push-before", reason: null }, [files[1]], { attempt: 1 })
  assert.equal(notesOnly.dateCandidate, false)
})

test("checkout without node_modules plans ordinary PR/main and a date candidate", () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-quality-plan-no-modules-"))
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim()
  const script = join(dir, "scripts/quality/plan.mjs")
  try {
    mkdirSync(dirname(script), { recursive: true })
    mkdirSync(join(dir, "registry/releases"), { recursive: true })
    copyFileSync(new URL("./plan.mjs", import.meta.url), script)
    writeFileSync(join(dir, "package.json"), '{"type":"module"}\n')
    writeFileSync(join(dir, "registry/releases/manifest.json"), '{"release":{"date":"2026-12-06"}}\n')
    git("init", "-q")
    git("add", ".")
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "base")
    const base = git("rev-parse", "HEAD")
    const run = (event, attempt, label) => {
      const output = join(dir, `${label}.outputs`)
      const result = spawnSync(process.execPath, [script, base, "HEAD"], { cwd: dir, encoding: "utf8",
        env: { ...process.env, GITHUB_EVENT_NAME: event, GITHUB_RUN_ATTEMPT: String(attempt), GITHUB_OUTPUT: output } })
      assert.equal(result.status, 0, result.stderr)
      assert.equal(existsSync(join(dir, "node_modules")), false)
      const lines = Object.fromEntries(readFileSync(output, "utf8").trim().split("\n").map((line) => line.split("=")))
      rmSync(output)
      assert.equal(lines.base_sha, base)
      const plan = JSON.parse(result.stdout)
      assert.equal(lines.preview_groups, plan.previewGroups.join(","))
      assert.equal(lines.scoped_lanes, JSON.stringify(plan.scopedLanes))
      assert.deepEqual(plan.scopedLanes, [])
      assert.equal(lines.skills, String(plan.skills))
      assert.equal(lines.skills_fixtures, String(plan.skillsFixtures))
      return { plan, lines }
    }
    writeFileSync(join(dir, "README.md"), "ordinary change\n")
    git("add", ".")
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "ordinary")
    for (const event of ["pull_request", "push"]) {
      const { plan, lines } = run(event, 1, event)
      assert.deepEqual(plan.files, ["README.md"])
      assert.equal(lines.date_candidate, "false")
    }
    git("reset", "--hard", base)
    writeFileSync(join(dir, "registry/releases/manifest.json"), '{"release":{"date":"2026-12-07"}}\n')
    git("add", ".")
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "date")
    const { plan, lines } = run("push", 1, "date")
    assert.deepEqual(plan.files, ["registry/releases/manifest.json"])
    assert.equal(lines.date_candidate, "true")
    assert.equal(lines.full, "true")
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

const tracked = new Set(execFileSync("git", ["ls-files"], { encoding: "utf8" }).trim().split("\n"))
function actual(path) {
  assert.ok(tracked.has(path), `Expected tracked fixture path: ${path}`)
  return classify([path])
}

test("shared reference root and directories require full verification", () => {
  for (const path of [
    "preview/src/reference/backend.ts",
    "preview/src/reference/core.ts",
    "preview/src/reference/model.ts",
    "preview/src/reference/transport.ts",
    "preview/src/reference/routes.ts",
    "preview/src/reference/index.ts",
    "preview/src/reference/services/auth.ts",
    "preview/src/reference/adapter/reference-preview.tsx",
    "preview/tests/page-errors.ts",
    "preview/playwright.config.ts",
  ]) assert.equal(actual(path).full, true, path)
  assert.equal(actual("preview/src/ssr/pages-foundation-fixture.tsx").full, false)
  assert.deepEqual(classifyPreviewGroups(["preview/src/ssr/pages-foundation-fixture.tsx"]), ["SSR"])
})

test("bounded page and site edits keep their narrower browser scope", () => {
  assert.deepEqual(actual("preview/src/reference/pages/dashboard/strategic-preview.tsx"), { full: false, preview: true, site: false, registry: false })
  assert.deepEqual(actual("preview/tests/pages-dashboard-strategic.spec.ts"), { full: false, preview: true, site: false, registry: false })
  assert.deepEqual(actual("site/src/style.css"), { full: false, preview: false, site: true, registry: false })
})

test("shared and unknown preview paths require full verification", () => {
  for (const path of [
    "preview/src/catalog.ts",
    "preview/src/app.tsx",
    "preview/src/layout/section.tsx",
    "preview/src/reference/pages/catalog.ts",
  ]) assert.equal(actual(path).full, true, path)
  for (const path of [
    "preview/src/new-shared/api.ts",
    "preview/src/pages/new-group/example.tsx",
    "preview/tests/new-shared.spec.ts",
    "preview/new-config.ts",
  ]) assert.equal(classify([path]).full, true, path)
})

test("site shell, preview contract, and unknown site paths require full verification", () => {
  for (const path of ["site/src/main.tsx", "site/src/preview-contract.ts", "site/vite.config.ts"]) assert.equal(actual(path).full, true, path)
  assert.equal(actual("site/src/app.tsx").full, false)
  for (const path of ["site/src/new-shared.ts", "site/scripts/new-build.mjs", "site/new-config.ts"]) assert.equal(classify([path]).full, true, path)
  assert.deepEqual(actual("site/src/search.tsx"), { full: false, preview: false, site: true, registry: false })
})

test("verification rules and token safety changes require full verification", () => {
  for (const path of [
    "AGENTS.md",
    ".gitignore",
    "docs/web/pages/reference-contract.md",
    "docs/web/registry-gallery/foundation.md",
    "scripts/tokens/check-contrast.mjs",
    "scripts/tokens/verify-theme.mjs",
  ]) assert.equal(actual(path).full, true, path)
  assert.equal(classify(["scripts/new-shared-check.mjs"]).full, true)
  // A vendored npm package is product runtime code for the Preview, the site, and every Registry recipient.
  assert.equal(classify(["vendor/base-ui-react/base-ui-react-1.9.0-flow.6036.1.tgz"]).full, true)
  assert.equal(classify(["vendor/new-package/provenance.json"]).full, true)
})

test("Git rename and deletion classification keeps the original path", () => {
  function change(oldPath, newPath) {
    const directory = mkdtempSync(join(tmpdir(), "flow-quality-plan-"))
    const git = (...args) => execFileSync("git", args, { cwd: directory, encoding: "utf8" }).trim()
    try {
      git("init", "-q")
      mkdirSync(join(directory, dirname(oldPath)), { recursive: true })
      writeFileSync(join(directory, oldPath), "unchanged content\n")
      git("add", ".")
      git("-c", "user.name=Quality Test", "-c", "user.email=quality@example.test", "commit", "-qm", "base")
      const base = git("rev-parse", "HEAD")
      if (newPath) {
        mkdirSync(join(directory, dirname(newPath)), { recursive: true })
        git("mv", oldPath, newPath)
      } else git("rm", oldPath)
      git("-c", "user.name=Quality Test", "-c", "user.email=quality@example.test", "commit", "-qm", "change")
      return JSON.parse(execFileSync(process.execPath, [new URL("./plan.mjs", import.meta.url).pathname, base, "HEAD"], { cwd: directory, encoding: "utf8" }))
    } finally { rmSync(directory, { recursive: true, force: true }) }
  }
  const sharedToNarrow = change("preview/src/app.tsx", "preview/src/pages/advanced/app.tsx")
  assert.deepEqual(new Set(sharedToNarrow.files), new Set(["preview/src/app.tsx", "preview/src/pages/advanced/app.tsx"]))
  assert.equal(sharedToNarrow.full, true)
  const narrowToShared = change("preview/src/pages/advanced/app.tsx", "preview/src/app.tsx")
  assert.equal(narrowToShared.full, true)
  assert.equal(change("preview/src/app.tsx", null).full, true)
  const narrowToNarrow = change("preview/src/pages/advanced/first.tsx", "preview/src/pages/advanced/second.tsx")
  assert.equal(narrowToNarrow.full, false)
  assert.equal(narrowToNarrow.preview, true)
})

test("preview group plan includes narrow owners and their dependent verification", () => {
  const owners = new Map([["button.spec.ts", "Components"], ["pages-dashboard.spec.ts", "Pages"]])
  const groups = files => classifyPreviewGroups(files, owners)
  assert.deepEqual(groups(["preview/tests/button.spec.ts"]), ["Components"])
  assert.deepEqual(groups(["preview/tests/pages-dashboard.spec.ts"]), ["Pages"])
  assert.deepEqual(groups(["preview/src/reference/pages/dashboard/strategic-preview.tsx"]), ["Pages", "SSR"])
  assert.deepEqual(groups(["preview/src/pages/data-analysis/operations-dashboard.tsx"]), ["Patterns", "Pages", "SSR"])
  assert.deepEqual(groups(["preview/src/pages/advanced/demo.tsx"]), ["Components", "SSR"])
  assert.deepEqual(groups(["registry/pages/dashboard/strategic-dashboard.tsx"]), ["Pages", "SSR"])
  assert.deepEqual(groups(["registry/patterns/page-layout.tsx"]), ["Patterns", "Pages", "SSR"])
  assert.deepEqual(groups(["docs/web/components/button.md"]), ["Components"])
  assert.deepEqual(groups(["docs/web/patterns/app-structure.md"]), ["Patterns"])
  assert.deepEqual(groups(["docs/web/pages/dashboard.md"]), ["Pages"])
  assert.deepEqual(groups(["site/src/style.css"]), [])
  assert.deepEqual(groups(["docs/diagrams/journey-light.svg"]), [])
  assert.deepEqual(groups(["docs/web/components/button.md", "registry/pages/dashboard/strategic-dashboard.tsx"]),
    ["Components", "Pages", "SSR"])
})

test("unknown tests, shared dependencies, locks, workflows, and skills select every preview group", () => {
  const owners = new Map([["button.spec.ts", "Components"]])
  for (const path of [
    "preview/tests/new.spec.ts", "preview/tests/helpers.ts", "preview/src/app.tsx",
    "registry/components/ui/button.tsx", "registry/lib/date.ts", "registry/metadata/catalog.json",
    "package-lock.json", ".github/workflows/quality.yml", "scripts/verify/full-common.sh",
    ".agents/skills/example/SKILL.md", "docs/web/pages/reference-contract.md",
    "new-root/config.json",
  ]) assert.deepEqual(classifyPreviewGroups([path], owners), ["Components", "Patterns", "Pages", "SSR"], path)
  assert.equal(classify(["registry/pages/dashboard/strategic-dashboard.tsx"]).full, false)
  assert.equal(classify(["registry/patterns/page-layout.tsx"]).full, false)
  assert.equal(classify([".agents/skills/example/SKILL.md"]).full, true)
  assert.equal(classify(["new-root/config.json"]).full, true)
  assert.deepEqual(classify(["docs/diagrams/journey-light.svg"]), { full: false, preview: false, site: true, registry: false })
})

test("actual pull request path fixtures select site and Skill checks without losing CI safety", () => {
  const fixture = JSON.parse(readFileSync(new URL("./plan-pr-paths.fixture.json", import.meta.url)))
  assert.equal(fixture["51"].length, 31)
  assert.equal(fixture["44"].length, 53)
  assert.equal(fixture["46"].length, 11)
  assert.deepEqual(classify(["site/src/app.tsx"]), { full: false, preview: false, site: true, registry: false })
  // The Get Started install steps come from pages.json through docs-static.mjs; registry-install runs them.
  assert.deepEqual(classify(["site/content/pages.json"]), { full: false, preview: false, site: true, registry: true })
  assert.deepEqual(classify(["site/scripts/docs-static.mjs"]), { full: false, preview: false, site: true, registry: true })
  // registry-install compares step 4's Next.js theme.css path with the source document of Get Started.
  assert.deepEqual(classify(["docs/web/registry-gallery/get-started.md"]), { full: false, preview: false, site: true, registry: true })
  assert.deepEqual(classify(["docs/web/registry-gallery/distribution.md"]), { full: false, preview: false, site: true, registry: false })
  assert.deepEqual(classify(["site/src/docs.tsx"]), { full: false, preview: false, site: true, registry: false })
  assert.deepEqual(classify(["site/public/brand/GitHub_Invertocat_Black.svg"]), { full: false, preview: false, site: true, registry: false })
  assert.equal(classify(["site/src/preview-contract.ts"]).full, true)
  assert.equal(classify(["site/scripts/postbuild.mjs"]).full, true)
  assert.equal(classify(fixture["51"]).full, true) // This PR also changes a workflow and quality gate scripts.
  assert.equal(classify(fixture["51"]).site, true)
  assert.deepEqual(classifySkills(fixture["51"]), { skills: false, skillsFixtures: false })
  // PR #44 changed site/content/pages.json and site/scripts/docs-static.mjs, the sources of the Get Started install steps.
  assert.deepEqual(classify(fixture["44"]), { full: false, preview: false, site: true, registry: true })
  assert.deepEqual(classifySkills(fixture["44"]), { skills: true, skillsFixtures: true })
  assert.deepEqual(classifyPreviewGroups(fixture["44"]), [])
  assert.deepEqual(classify(fixture["46"]), { full: false, preview: false, site: false, registry: false })
  assert.deepEqual(classifySkills(fixture["46"]), { skills: true, skillsFixtures: true })
  assert.deepEqual(classifyPreviewGroups(fixture["46"]), [])
  assert.equal(classify(["skills/flow-design/scripts/new-check.mjs"]).full, true)
  assert.equal(classify(["docs/agent-skills/fixtures/new.bin"]).full, true)
})

test("scoped lanes are the full-matrix lanes of whole planned groups", () => {
  assert.deepEqual(Object.values(LANES_BY_PREVIEW_GROUP).flat(), Object.keys(LANES))
  assert.deepEqual(Object.keys(LANES_BY_PREVIEW_GROUP).sort(), Object.keys(PLAN_GROUPS).sort())
  for (const [label, lanes] of Object.entries(LANES_BY_PREVIEW_GROUP)) {
    assert.deepEqual(lanes, lanesForPlanGroups([label]), label)
    for (const lane of lanes) assert.equal(LANES[lane].group, PLAN_GROUPS[label], lane)
  }
  const labels = ["Components", "Patterns", "Pages", "SSR"]
  for (let mask = 1; mask < 16; mask++) {
    const previewGroups = labels.filter((_, i) => mask & (1 << i))
    assert.deepEqual(scopedLanes({ full: false, preview: true, previewGroups }), lanesForPlanGroups(previewGroups), previewGroups.join())
  }
  assert.deepEqual(scopedLanes({ full: true, preview: true, previewGroups: labels }), [])
  assert.deepEqual(scopedLanes({ full: false, preview: false, previewGroups: [] }), [])
  assert.deepEqual(scopedLanes({ full: false, preview: true, previewGroups: [] }), [])
})

test("the three PR #55 specs plan the Components and Patterns lanes only", () => {
  const files = ["preview/tests/forms-workflows.spec.ts", "preview/tests/navigation.spec.ts", "preview/tests/system-account-system.spec.ts"]
  const scope = classify(files)
  const previewGroups = classifyPreviewGroups(files)
  assert.deepEqual({ ...scope, previewGroups }, { full: false, preview: true, site: false, registry: false, previewGroups: ["Components", "Patterns"] })
  assert.deepEqual(scopedLanes({ ...scope, previewGroups }),
    ["patterns-chromium-desktop", "patterns-chromium-mobile", "patterns-webkit", "components-chromium", "components-webkit"])
})

// The plan step of .github/workflows/quality.yml, run the way GitHub Actions runs it: its env values are
// evaluated from a GitHub context and its run command is executed with bash in a checkout.
const workflowText = readFileSync(new URL("../../.github/workflows/quality.yml", import.meta.url), "utf8")
function planStep() {
  const lines = workflowText.split("\n")
  const start = lines.indexOf("      - id: scope")
  assert.notEqual(start, -1, "plan step id: scope is missing")
  const env = {}
  let run = null
  let inEnv = false
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith("        ")) break
    if (line === "        env:") { inEnv = true; continue }
    const variable = /^ {10}([A-Z_]+): (.+)$/.exec(line)
    if (inEnv && variable) { env[variable[1]] = variable[2]; continue }
    inEnv = false
    const command = /^ {8}run: (.+)$/.exec(line)
    if (command) run = command[1]
  }
  assert.ok(run && !run.startsWith("|") && !run.startsWith(">"), "plan step run must be one line")
  return { env, run }
}
// `${{ a || b }}` of github.* paths: the first non-empty value, or an empty string.
const evaluate = (text, context) => text.replace(/\$\{\{\s*(.+?)\s*\}\}/g, (_, expression) => {
  for (const part of expression.split("||").map((value) => value.trim())) {
    assert.match(part, /^github(?:\.[a-z_]+)+$/, `unsupported expression ${part}`)
    const value = part.split(".").slice(1).reduce((node, key) => node?.[key], context)
    if (value !== undefined && value !== null && value !== "") return String(value)
  }
  return ""
})
function runPlanStep(dir, context) {
  const { env, run } = planStep()
  const output = join(dir, ".git", "plan-step.outputs")
  writeFileSync(output, "")
  const stepEnv = { PATH: `${dirname(process.execPath)}:${process.env.PATH}`, HOME: process.env.HOME, GITHUB_ACTIONS: "true",
    GITHUB_EVENT_NAME: context.event_name, GITHUB_RUN_ATTEMPT: "1", GITHUB_SHA: context.sha, GITHUB_OUTPUT: output }
  for (const [name, value] of Object.entries(env)) stepEnv[name] = evaluate(value, context)
  const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", run], { cwd: dir, encoding: "utf8", env: stepEnv })
  const outputs = Object.fromEntries(readFileSync(output, "utf8").split("\n").filter(Boolean)
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]))
  let plan = null
  try { plan = JSON.parse(result.stdout.split("\n")[0]) } catch {}
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, outputs, plan }
}

// A temporary repository with plan.mjs, the spec ledger, two Components/Patterns specs and two full-scope paths.
function rangeFixture() {
  const dir = mkdtempSync(join(tmpdir(), "flow-quality-plan-range-"))
  const git = (...args) => execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" }).trim()
  const write = (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text) }
  const commit = (message) => { git("add", "-A"); git("commit", "-qm", message); return git("rev-parse", "HEAD") }
  git("init", "-q", "-b", "main")
  write("package.json", '{"type":"module"}\n')
  mkdirSync(join(dir, "scripts/quality"), { recursive: true })
  copyFileSync(new URL("./plan.mjs", import.meta.url), join(dir, "scripts/quality/plan.mjs"))
  mkdirSync(join(dir, "preview"), { recursive: true })
  copyFileSync(new URL("../../preview/test-ledger.json", import.meta.url), join(dir, "preview/test-ledger.json"))
  for (const path of ["preview/tests/advanced.spec.ts", "preview/tests/system-account-system.spec.ts",
    "scripts/quality/parallel-full-ci.mjs", ".github/workflows/quality.yml"]) write(path, "base\n")
  const root = commit("base")
  return { dir, git, write, commit, root }
}
const SPEC_A = "preview/tests/advanced.spec.ts" // Components in preview/test-ledger.json
const SPEC_B = "preview/tests/system-account-system.spec.ts" // Patterns
const COMPONENTS_AND_PATTERNS = ["patterns-chromium-desktop", "patterns-chromium-mobile", "patterns-webkit", "components-chromium", "components-webkit"]
const prContext = (sha, baseSha, headSha) => ({ event_name: "pull_request", sha,
  event: { pull_request: { base: { sha: baseSha }, head: { sha: headSha } } } })
const pushContext = (sha, before) => ({ event_name: "push", sha, event: { before } })
// A pull request branch from the root and, optionally, base commits after it; the GitHub merge commit
// has the base tip as its first parent and the pull request head as its second parent.
function pullRequest(f, { advanceBase }) {
  let baseTip = f.git("rev-parse", "main")
  f.git("checkout", "-q", "-b", "pr", "main")
  f.write(SPEC_A, "pull request A\n"); f.write(SPEC_B, "pull request B\n")
  const head = f.commit("pull request")
  f.git("checkout", "-q", "main")
  if (advanceBase) {
    f.write("scripts/quality/parallel-full-ci.mjs", "base branch moved\n"); f.write(".github/workflows/quality.yml", "base branch moved\n")
    baseTip = f.commit("base branch moved")
  }
  f.git("merge", "-q", "--no-ff", "--no-edit", "pr")
  const merge = f.git("rev-parse", "HEAD")
  assert.equal(f.git("rev-parse", `${merge}^1`), baseTip)
  assert.equal(f.git("rev-parse", `${merge}^2`), head)
  return { head, baseTip, merge }
}
const scopedSpecs = (result, base) => {
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.plan.files, [SPEC_A, SPEC_B])
  assert.equal(result.plan.full, false)
  assert.deepEqual(result.plan.previewGroups, ["Components", "Patterns"])
  assert.deepEqual(result.plan.scopedLanes, COMPONENTS_AND_PATTERNS)
  assert.equal(result.outputs.full, "false")
  assert.equal(result.outputs.scoped_lanes, JSON.stringify(COMPONENTS_AND_PATTERNS))
  assert.equal(result.outputs.base_sha, base)
}
const everyCheck = (result, reason) => {
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.plan.full, true)
  assert.deepEqual(result.plan.files, [])
  assert.deepEqual(result.plan.previewGroups, ["Components", "Patterns", "Pages", "SSR"])
  assert.deepEqual(result.plan.scopedLanes, [])
  assert.equal(result.plan.range.source, "unresolved")
  assert.match(result.plan.range.reason, reason)
  for (const [key, value] of Object.entries({ full: "true", preview: "true", site: "true", registry: "true", skills: "true",
    skills_fixtures: "true", scoped_lanes: "[]", preview_groups: "Components,Patterns,Pages,SSR", date_candidate: "false", base_sha: "" }))
    assert.equal(result.outputs[key], value, key)
  assert.match(result.stdout, /^::warning title=Quality plan selects every check::/m)
}

test("plan step: a pull request whose base branch moved is planned from the merge commit's first parent", () => {
  const f = rangeFixture()
  try {
    const { head, baseTip, merge } = pullRequest(f, { advanceBase: true })
    // The event still reports the base tip from before the base branch moved (run 48326783209).
    scopedSpecs(runPlanStep(f.dir, prContext(merge, f.root, head)), baseTip)
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: a pull request on an unchanged base keeps its scoped plan", () => {
  const f = rangeFixture()
  try {
    const { head, merge } = pullRequest(f, { advanceBase: false })
    scopedSpecs(runPlanStep(f.dir, prContext(merge, f.root, head)), f.root)
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: a push to main is planned from the push's before to the pushed head", () => {
  const f = rangeFixture()
  try {
    f.write(SPEC_A, "push A\n"); f.commit("push A")
    f.write(SPEC_B, "push B\n")
    const pushed = f.commit("push B")
    scopedSpecs(runPlanStep(f.dir, pushContext(pushed, f.root)), f.root)
    // A pushed merge commit keeps the same range (before is the first parent).
    const { merge } = pullRequest(f, { advanceBase: false })
    const result = runPlanStep(f.dir, pushContext(merge, pushed))
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(result.plan.files, [SPEC_A, SPEC_B])
    assert.equal(result.outputs.base_sha, pushed)
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: a merge commit whose first parent is not in a shallow clone selects every check", () => {
  const f = rangeFixture()
  const shallow = mkdtempSync(join(tmpdir(), "flow-quality-plan-shallow-"))
  try {
    const { head, merge } = pullRequest(f, { advanceBase: true })
    execFileSync("git", ["clone", "-q", "--depth", "1", "--no-local", `file://${f.dir}`, shallow])
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: shallow, encoding: "utf8" }).trim(), merge)
    assert.equal(execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd: shallow, encoding: "utf8" }).trim(), "true")
    everyCheck(runPlanStep(shallow, prContext(merge, f.root, head)), /^first parent [a-f0-9]{40} of [a-f0-9]{40} is not in the clone/)
  } finally {
    rmSync(f.dir, { recursive: true, force: true })
    rmSync(shallow, { recursive: true, force: true })
  }
})

test("plan step: other unresolved ranges select every check and record the reason", () => {
  const f = rangeFixture()
  try {
    const { head, merge } = pullRequest(f, { advanceBase: true })
    // pull_request with a checked-out commit that is not a two-parent merge commit
    everyCheck(runPlanStep(f.dir, prContext(head, f.root, head)), /has 1 parent\(s\), not the two of a GitHub merge commit/)
    // pull_request whose second parent is not the event's pull request head
    everyCheck(runPlanStep(f.dir, prContext(merge, f.root, f.root)), /is not the pull request head/)
    // push without a previous commit
    everyCheck(runPlanStep(f.dir, pushContext(merge, "0".repeat(40))), /push before is not a previous commit/)
    // push after rewritten history: before is not an ancestor of the pushed head
    f.git("checkout", "-q", "-b", "discarded", f.root)
    f.write("README.md", "discarded\n")
    const discarded = f.commit("discarded")
    everyCheck(runPlanStep(f.dir, pushContext(merge, discarded)), /is not an ancestor of/)
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: an event other than pull_request and push has no range and selects every check", () => {
  const f = rangeFixture()
  try {
    // The head carries scoped spec changes only, so an empty or guessed range would not select every check.
    const { merge } = pullRequest(f, { advanceBase: false })
    for (const event_name of ["workflow_dispatch", "merge_group"])
      everyCheck(runPlanStep(f.dir, { event_name, sha: merge, event: {} }), new RegExp(`^event "${event_name}" has no defined range$`))
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: a push whose before is not in the clone states whether the clone is shallow", () => {
  const f = rangeFixture()
  const full = mkdtempSync(join(tmpdir(), "flow-quality-plan-force-"))
  const shallow = mkdtempSync(join(tmpdir(), "flow-quality-plan-shallow-push-"))
  const inClone = (dir, sha) => spawnSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: dir }).status === 0
  const isShallow = (dir) => execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd: dir, encoding: "utf8" }).trim()
  try {
    // Force push: main pointed at `before`, then moved to a commit that does not contain it. No ref reaches
    // `before` any more, so a clone that is not shallow does not contain it.
    f.write(SPEC_A, "before the force push\n")
    const before = f.commit("before the force push")
    f.git("reset", "-q", "--hard", f.root)
    f.write(SPEC_B, "after the force push\n")
    const forced = f.commit("after the force push")
    execFileSync("git", ["clone", "-q", "--no-local", `file://${f.dir}`, full])
    assert.equal(isShallow(full), "false")
    assert.equal(inClone(full, forced), true)
    assert.equal(inClone(full, before), false)
    everyCheck(runPlanStep(full, pushContext(forced, before)),
      /^push before [a-f0-9]{40} is not in the clone, which is not shallow: no fetched ref reaches it \(for example after a force push\)$/)
    // Shallow clone of an ordinary push: before is the parent of the pushed head, left out by the fetch depth.
    f.write(SPEC_A, "pushed\n")
    const pushed = f.commit("pushed")
    execFileSync("git", ["clone", "-q", "--depth", "1", "--no-local", `file://${f.dir}`, shallow])
    assert.equal(isShallow(shallow), "true")
    assert.equal(inClone(shallow, pushed), true)
    assert.equal(inClone(shallow, forced), false)
    everyCheck(runPlanStep(shallow, pushContext(pushed, forced)),
      /^push before [a-f0-9]{40} is not in the clone, which is shallow: the fetch depth or a force push can have left it out, and the two causes cannot be told apart$/)
  } finally {
    rmSync(f.dir, { recursive: true, force: true })
    rmSync(full, { recursive: true, force: true })
    rmSync(shallow, { recursive: true, force: true })
  }
})

test("a push before that is not in a clone of unknown depth names both possible causes", () => {
  const head = "a".repeat(40)
  const before = "b".repeat(40)
  // Only the head is in the clone, and `git rev-parse --is-shallow-repository` fails (Git before 2.15).
  const git = (args) => {
    if (args.join(" ") === `cat-file -e ${head}^{commit}`) return ""
    throw new Error(`git ${args.join(" ")} failed`)
  }
  assert.deepEqual(resolveRange({ event: "push", head, before, git }), { event: "push", base: null, head, source: "unresolved",
    reason: `push before ${before} is not in the clone, which is of unknown depth: ` +
      "the fetch depth or a force push can have left it out, and the two causes cannot be told apart" })
})

test("plan step derives the range from the checked-out commit, not from the event's base SHA", () => {
  const { env, run } = planStep()
  assert.doesNotMatch(JSON.stringify({ env, run }), /pull_request\.base/)
  assert.equal(env.HEAD_SHA, "${{ github.sha }}")
  assert.match(workflowText, /- uses: actions\/checkout@[a-f0-9]{40} # v[0-9.]+\n {8}with:\n {10}fetch-depth: 0\n {10}persist-credentials: false\n(?: {6}#.*\n)* {6}- id: scope\n/)
})
