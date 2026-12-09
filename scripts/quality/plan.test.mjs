import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { LANES_BY_PREVIEW_GROUP, classify, classifyPreviewGroups, classifySkills, dateOnlyPlan, scopedLanes } from "./plan.mjs"
import { LANES, PLAN_GROUPS, lanesForPlanGroups } from "./parallel-selection.mjs"

test("date-only plan is unavailable outside the first main push attempt", () => {
  for (const [event, attempt] of [["pull_request", 1], ["push", 2], ["push", 0]]) {
    assert.equal(dateOnlyPlan({ files: ["registry/releases/manifest.json"], event, attempt }), false)
  }
  assert.equal(dateOnlyPlan({ files: ["registry/releases/manifest.json"], event: "push", attempt: 1 }), true)
  assert.equal(dateOnlyPlan({ files: ["registry/releases/manifest.json", "README.md"], event: "push", attempt: 1 }), false)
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
  assert.deepEqual(classify(["site/content/pages.json"]), { full: false, preview: false, site: true, registry: false })
  assert.deepEqual(classify(["site/public/brand/GitHub_Invertocat_Black.svg"]), { full: false, preview: false, site: true, registry: false })
  assert.equal(classify(["site/src/preview-contract.ts"]).full, true)
  assert.equal(classify(["site/scripts/postbuild.mjs"]).full, true)
  assert.equal(classify(fixture["51"]).full, true) // This PR also changes a workflow and quality gate scripts.
  assert.equal(classify(fixture["51"]).site, true)
  assert.deepEqual(classifySkills(fixture["51"]), { skills: false, skillsFixtures: false })
  assert.deepEqual(classify(fixture["44"]), { full: false, preview: false, site: true, registry: false })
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
