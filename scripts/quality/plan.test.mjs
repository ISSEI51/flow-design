import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { LANES_BY_PREVIEW_GROUP, SKILLS_AREAS, classify, classifyPreviewGroups, classifySkills, dateOnlyPlan, planFromRange, resolveRange, scopedLanes } from "./plan.mjs"
import { LANES, PLAN_GROUPS, lanesForPlanGroups } from "./parallel-selection.mjs"
import { REQUEST_TIMEOUT_MS } from "./github-artifact.mjs"
import { previousRunBase, previousRunBaseFromEnv } from "./plan-base.mjs"
import { RELEASE_REFERENCE_PATTERN } from "./full-reuse.mjs"
import { createSpecReader, siteSelectionProblems, specSelectionProblems } from "./preview-spec-sources.mjs"

// plan.mjs and the modules it imports; a checkout runs them without node_modules.
const PLAN_MODULES = ["plan.mjs", "plan-base.mjs", "github-artifact.mjs"]

test("date-only plan is unavailable outside the first main push attempt", () => {
  for (const [event, attempt] of [["pull_request", 1], ["push", 2], ["push", 0]]) {
    assert.equal(dateOnlyPlan({ files: ["registry/releases/manifest.json"], event, attempt }), false)
  }
  assert.equal(dateOnlyPlan({ files: ["registry/releases/manifest.json"], event: "push", attempt: 1 }), true)
  assert.equal(dateOnlyPlan({ files: ["registry/releases/manifest.json", "README.md"], event: "push", attempt: 1 }), false)
})

// The v0.1.1 publication-date change (PR #65: dfc0563 and b29cfd8, pushed to main as 71450a7) changed only the
// release manifest and the release notes. The plan selects every check (full, site, registry, all four Preview groups)
// and is not a date-only candidate, on the pull request and on the main push. Whether the browser lanes then run or an
// earlier full result is reused is decided by preview-full-reuse (scripts/quality/full-reuse.mjs), not by the plan.
test("the release date and notes change selects every check and is not a date-only candidate", () => {
  const files = ["registry/releases/manifest.json", "registry/releases/v0.1.1-release-notes.md"]
  assert.deepEqual(classify(files), { full: true, preview: true, site: true, registry: true })
  assert.deepEqual(classifyPreviewGroups(files), ["Components", "Patterns", "Pages", "SSR"])
  assert.deepEqual(classifySkills(files), { skills: false, skillsFixtures: false })
  const base = "30c18285a95e57201466aca35444d57afd82e1aa"
  for (const [event, head, source, attempt] of [
    ["pull_request", "e90af9c92a5055b7f542bd53b603d0c146c88bfb", "merge-first-parent", 1],
    ["push", "71450a721da79e70b43154c321a6428b0f9d9eb3", "push-previous-run", 1],
    ["push", "71450a721da79e70b43154c321a6428b0f9d9eb3", "push-previous-run", 2],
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
  const manifestOnly = planFromRange({ event: "push", base, head: base, source: "push-previous-run", reason: null }, [files[0]], { attempt: 1 })
  assert.equal(manifestOnly.dateCandidate, true)
  const notesOnly = planFromRange({ event: "push", base, head: base, source: "push-previous-run", reason: null }, [files[1]], { attempt: 1 })
  assert.equal(notesOnly.dateCandidate, false)
})

test("checkout without node_modules plans ordinary PR/main and a date candidate", () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-quality-plan-no-modules-"))
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim()
  const script = join(dir, "scripts/quality/plan.mjs")
  try {
    mkdirSync(dirname(script), { recursive: true })
    mkdirSync(join(dir, "registry/releases"), { recursive: true })
    for (const name of PLAN_MODULES) copyFileSync(new URL(`./${name}`, import.meta.url), join(dirname(script), name))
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
      assert.equal(lines.unselected_jobs, "[]")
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
  assert.deepEqual(classifyPreviewGroups(["preview/src/ssr/pages-foundation-fixture.tsx"]), ["Components", "Patterns", "Pages", "SSR"])
})

test("bounded page and site edits keep their narrower browser scope", () => {
  assert.deepEqual(actual("preview/src/reference/pages/dashboard/strategic-preview.tsx"), { full: false, preview: true, site: true, registry: false })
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
  // Sources that specs of every group open; the change still runs as a scoped plan, not as a full one.
  for (const path of [
    "preview/src/reference/pages/dashboard/strategic-preview.tsx",
    "preview/src/pages/data-analysis/operations-dashboard.tsx",
    "preview/src/pages/advanced/demo.tsx",
    "preview/src/data/data-display/customers.ts",
    "preview/src/ssr/closing-layer-harness.tsx",
    "registry/pages/dashboard/strategic-dashboard.tsx",
    "registry/patterns/page-layout.tsx",
  ]) {
    assert.deepEqual(groups([path]), ["Components", "Patterns", "Pages", "SSR"], path)
    // The site shows these sources too. Only registry/ also selects registry-install, and none selects a skills job.
    assert.deepEqual(classify([path]), { full: false, preview: true, site: true, registry: path.startsWith("registry/") }, path)
    assert.deepEqual(classifySkills([path]), { skills: false, skillsFixtures: false }, path)
  }
  assert.deepEqual(groups(["docs/web/components/button.md"]), ["Components"])
  assert.deepEqual(groups(["docs/web/patterns/app-structure.md"]), ["Patterns"])
  assert.deepEqual(groups(["docs/web/pages/dashboard.md"]), ["Pages"])
  // A document outside these directories that a spec reads selects the group of the spec, in addition to the site.
  assert.deepEqual(groups(["docs/web/glass.md"]), ["Components"])
  assert.deepEqual(classify(["docs/web/glass.md"]), { full: false, preview: true, site: true, registry: false })
  assert.deepEqual(scopedLanes({ ...classify(["docs/web/glass.md"]), previewGroups: groups(["docs/web/glass.md"]) }), ["components-chromium", "components-webkit"])
  assert.deepEqual(classify(["docs/web/tokens.md"]), { full: false, preview: false, site: true, registry: false })
  assert.deepEqual(groups(["docs/web/tokens.md"]), [])
  assert.deepEqual(groups(["site/src/style.css"]), [])
  assert.deepEqual(groups(["docs/diagrams/journey-light.svg"]), [])
  assert.deepEqual(groups(["docs/web/components/button.md", "docs/web/pages/dashboard.md", "preview/tests/button.spec.ts"]), ["Components", "Pages"])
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
  // The Get Started install steps come from pages.json through docs.tsx; registry-install runs them.
  assert.deepEqual(classify(["site/content/pages.json"]), { full: false, preview: false, site: true, registry: true })
  assert.deepEqual(classify(["site/scripts/website-static.mjs"]), { full: false, preview: false, site: true, registry: true })
  assert.deepEqual(classify(["site/scripts/docs-static.mjs"]), { full: false, preview: false, site: true, registry: true })
  // registry-install compares step 4's Next.js theme.css path with the source document of Get Started.
  assert.deepEqual(classify(["docs/web/registry-gallery/get-started.md"]), { full: false, preview: false, site: true, registry: true })
  assert.deepEqual(classify(["docs/web/registry-gallery/distribution.md"]), { full: false, preview: false, site: true, registry: false })
  assert.deepEqual(classify(["site/src/docs.tsx"]), { full: false, preview: false, site: true, registry: true })
  assert.deepEqual(classify(["site/public/brand/GitHub_Invertocat_Black.svg"]), { full: false, preview: false, site: true, registry: false })
  assert.equal(classify(["site/src/preview-contract.ts"]).full, true)
  assert.equal(classify(["site/scripts/postbuild.mjs"]).full, true)
  assert.equal(classify(fixture["51"]).full, true) // This PR also changes a workflow and quality gate scripts.
  assert.equal(classify(fixture["51"]).site, true)
  assert.deepEqual(classifySkills(fixture["51"]), { skills: false, skillsFixtures: false })
  // PR #44 changed site/content/pages.json and site/src/docs.tsx, the sources of the Get Started install steps.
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

// The plan and the spec files: a change to a file that a spec opens must select the group of the spec.
const repository = fileURLToPath(new URL("../..", import.meta.url))
const specGroups = JSON.parse(readFileSync(join(repository, "preview/test-ledger.json"), "utf8")).groups
// The groups whose lanes run: without `preview`, the plan starts no Preview job, whatever the groups are.
const groupsFor = (path) => classify([path]).preview ? classifyPreviewGroups([path]) : []
let repositoryReader = null
const readRepository = () => (repositoryReader ??= createSpecReader(repository))

// Specs that open no page of the Preview. What they import is still compared with the plan.
const SPECS_WITHOUT_PAGE = {
  "cn.spec.ts": "calls cn() and withFlowDesign() in Node.js and reads theme.css",
  "date.spec.ts": "calls registry/lib/date.ts in Node.js",
  "pointer-guard.spec.ts": "opens /__pointer-guard, whose HTML the spec itself supplies with page.route",
  "data-analysis-granularity.spec.ts": "calls the period functions in Node.js; renders with renderToString",
  "data-analysis-logic.spec.ts": "calls the analysis functions and the mock data in Node.js; renders with renderToString",
  "data-browsing-results.spec.ts": "calls reconcileBulkResults in Node.js",
  "system-account-auth-logic.spec.ts": "calls the functions of auth-flow.ts in Node.js",
  "system-account-getting-started-disabled.spec.ts": "renders the checklist with renderToString in Node.js",
  "system-account-notifications-logic.spec.ts": "calls the functions of notification-state.ts in Node.js",
  "system-account-onboarding-logic.spec.ts": "calls the functions of onboarding.ts and the mock server in Node.js",
  "system-account-permission-logic.spec.ts": "calls the functions of access-decision.ts and the mock server in Node.js",
  "system-account-settings-logic.spec.ts": "calls the setting functions in Node.js",
  "system-account-system-logic.spec.ts": "calls the functions of system-status.ts in Node.js",
  "pages-analytics-logic.spec.ts": "calls the query functions of the Analytics pages and the mock backend in Node.js",
  "pages-foundation-fixture.spec.ts": "calls the mock backend of preview/src/reference in Node.js",
  "pages-foundation-registry.spec.ts": "reads the sources of registry/ in Node.js",
  "pages-foundation-service.spec.ts": "calls the mock services of preview/src/reference in Node.js",
}
// Files and addresses that stay outside the plan on purpose.
const SPEC_EXCEPTIONS = {
  "ssr-forms-workflows.spec.ts src/ssr/no-hydration.tsx": "a script without a file; the spec supplies an empty one with page.route, so that React does not start",
}

test("a change to any file that a Preview spec opens selects the group of the spec", () => {
  const problems = specSelectionProblems({ reader: readRepository(), groups: specGroups, groupsFor, withoutPage: SPECS_WITHOUT_PAGE, allowed: SPEC_EXCEPTIONS })
  assert.deepEqual(problems, [], "each line names the place to correct; a deliberate exception belongs in SPECS_WITHOUT_PAGE or SPEC_EXCEPTIONS, with a reason")
})

test("the table of before 2026-12-30 fails the comparison of the specs with the plan, in each of its directories", () => {
  const before = [
    [/^(?:preview\/src\/reference\/pages|registry\/pages)\//, ["Pages", "SSR"], ["closing-layer.spec.ts (Components)", "press-origin.spec.ts (Patterns)"]],
    [/^preview\/src\/ssr\//, ["SSR"], ["closing-layer.spec.ts (Components)", "bulk-result-press.spec.ts (Patterns)", "pages-dashboard-operational.spec.ts (Pages)"]],
    [/^registry\/patterns\//, ["Patterns", "Pages", "SSR"], ["closing-layer.spec.ts (Components)", "floating-sidebar.spec.ts (Components)", "glass.spec.ts (Components)",
      "overlay-opening-order.spec.ts (Components)", "select-closing-anchor.spec.ts (Components)", "data-display.spec.ts (Components)"]],
    [/^preview\/src\/(?:pages|data)\/(?:app-structure|data-analysis|data-browsing|forms-workflows|patterns-integration|system-account)\//, ["Patterns", "Pages", "SSR"], ["navigation.spec.ts (Components)"]],
    [/^preview\/src\/pages\/(?:(?:advanced|data-display|feedback|forms|navigation|overlays)\/|button-page\.tsx$)/, ["Components", "SSR"], ["data-browsing.spec.ts (Patterns)", "pages-foundation-preview.spec.ts (Pages)"]],
    [/^preview\/src\/data\/data-display\//, ["Components", "SSR"], ["app-structure.spec.ts (Patterns)", "pages-label-row-wrap.spec.ts (Pages)"]],
  ]
  for (const [paths, groups, expected] of before) {
    const problems = specSelectionProblems({ reader: readRepository(), groups: specGroups, groupsFor: (path) => paths.test(path) ? groups : groupsFor(path),
      withoutPage: SPECS_WITHOUT_PAGE, allowed: SPEC_EXCEPTIONS })
    for (const spec of expected) assert.ok(problems.some((problem) => problem.startsWith(`${spec} opens `)), `${paths}: ${spec}`)
  }
})

test("a new spec, page or harness outside the plan fails the comparison", () => {
  const root = mkdtempSync(join(tmpdir(), "flow-plan-specs-"))
  const write = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text) }
  const check = (spec, options = {}) => {
    write("preview/tests/new.spec.ts", spec)
    return specSelectionProblems({ reader: createSpecReader(root), groups: { Components: ["new.spec.ts"] }, groupsFor, ...options })
  }
  try {
    const catalog = 'import { ButtonPage } from "./pages/button-page"\nexport const catalog = [{ id: "button", name: "Button", page: ButtonPage }]\n'
    write("preview/src/catalog.ts", catalog)
    write("preview/src/pages/button-page.tsx", 'import { Button } from "@/components/ui/button"\nexport const ButtonPage = () => <Button />\n')
    write("registry/components/ui/button.tsx", "export const Button = () => null\n")
    write("site/src/search.tsx", "export type Hit = string\nexport const search = () => []\n")
    write("preview/src/ssr/site-harness.tsx", 'import { search } from "../../../site/src/search"\nsearch()\n')
    write("preview/src/ssr/type-harness.tsx", 'import type { Hit } from "../../../site/src/search"\nexport const hit: Hit = ""\n')
    const opens = (name) => `body.replace("/src/ssr/client.tsx", "/src/ssr/${name}.tsx")\n`
    write("preview/src/ssr/client.tsx", "export {}\n")

    assert.deepEqual(check('await page.goto("/#/button")\n'), [])
    // A harness that loads a file of the site, whose change selects no Preview group. A type is not loaded.
    assert.deepEqual(check(opens("site-harness")), ["new.spec.ts (Components) opens src/ssr/site-harness.tsx, but a change to site/src/search.tsx does not select Components; add the file to documentsReadBySpecs in plan.mjs"])
    assert.deepEqual(check(opens("type-harness")), [])
    // A page or harness that the reader cannot find
    assert.deepEqual(check("await page.goto(`/#/${id}`)\n"), ["new.spec.ts: cannot find the page of #/${…}"])
    assert.deepEqual(check(opens("missing")), ["new.spec.ts: cannot find the page of src/ssr/missing.tsx"])
    assert.deepEqual(check("await page.goto(address)\n"), ["new.spec.ts: opens no page that this check finds; add the spec to the list with a reason"])
    // A computed id with its value in the spec
    assert.deepEqual(check('const open = (id) => page.goto(`/#/${id}`)\nawait open("button")\n'), [])
    // A document that the spec reads, in each form with the path in one string
    write("docs/web/x.md", "text\n")
    const document = 'await page.goto("/#/button")\n'
    for (const [form, name] of [
      ['readFileSync(join(import.meta.dirname, "../../docs/web/x.md"))', "../../docs/web/x.md"],
      ['readFileSync(join(import.meta.dirname, "./../../docs/web/x.md"))', "./../../docs/web/x.md"],
      ['readFileSync(join(import.meta.dirname, "..", "..", "docs/web/x.md"))', "docs/web/x.md"],
      ['const root = fileURLToPath(new URL("../../", import.meta.url))\nreadFileSync(join(root, "docs/web/x.md"))', "docs/web/x.md"],
      ['readFileSync("docs/web/x.md")', "docs/web/x.md"],
    ]) assert.deepEqual(check(`${document}${form}\n`), [`new.spec.ts (Components) opens ${name}, but a change to docs/web/x.md does not select Components; add the file to documentsReadBySpecs in plan.mjs`], form)
    write("preview/src/ssr/text-harness.tsx", 'import text from "../../../docs/web/x.md?raw"\ntext.trim()\n')
    assert.match(check(opens("text-harness")).join(), /a change to docs\/web\/x\.md does not select Components; add the file to documentsReadBySpecs/)
    // What the reader cannot follow is a line of the report, beside the other problems
    write("preview/src/ssr/broken-harness.tsx", 'import "./gone"\nimport { search } from "../../../site/src/search"\nsearch()\n')
    const broken = check(opens("broken-harness"))
    assert.equal(broken[0], "preview/src/ssr/broken-harness.tsx imports ./gone, which is not a file")
    assert.match(broken[1], /^new\.spec\.ts \(Components\) opens src\/ssr\/broken-harness\.tsx, but a change to site\/src\/search\.tsx/)
    assert.deepEqual(check(document, { groups: { Components: ["new.spec.ts", "renamed.spec.ts"] } }),
      ["renamed.spec.ts: is in preview/test-ledger.json, but preview/tests/ has no such file; correct the ledger"])
    write("preview/src/catalog.ts", 'import { ButtonPage } from "./pages/button-page"\nexport const catalog = [{ id: "button", page: ButtonPage }, { id: "inline", page: () => null }]\n')
    assert.deepEqual(check('await page.goto("/#/inline")\n'),
      ["preview/src/catalog.ts: the component of the page inline is not an imported name, so its file is unknown; import it by name from its own file"])
    write("preview/src/catalog.ts", catalog)
    // The lists hold only what is needed
    assert.deepEqual(check("run()\n", { withoutPage: { "new.spec.ts": "no page" } }), [])
    assert.match(check('await page.goto("/#/button")\n', { withoutPage: { "new.spec.ts": "no page" } }).join(), /is in the list of specs without a page, but opens #\/button/)
    assert.match(check('await page.goto("/#/button")\n', { withoutPage: { "old.spec.ts": "no page" }, allowed: { "old.spec.ts a.ts": "none" } }).join(), /not in the ledger,.*the exception is not needed/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("a change to any file that the site loads from preview/ or registry/ selects the site", () => {
  const reader = readRepository()
  const problems = (selectsSite) => siteSelectionProblems({ reader, selectsSite })
  assert.deepEqual(problems((path) => classify([path]).site), [])
  // The Gallery demo imports a Preview screen directly; the frames load the pages of the catalogs with their Patterns and Pages.
  const imported = reader.readSite().get("site/src/initial-setup-demo.tsx")
  for (const path of ["preview/src/reference/pages/authentication/authentication-preview.tsx", "registry/pages/authentication/initial-setup.tsx"]) assert.ok(imported.has(path), path)
  // Without the site for one of the directories, the comparison reports it.
  for (const directory of ["registry/patterns/", "registry/pages/", "preview/src/pages/", "preview/src/data/", "preview/src/reference/pages/", "preview/src/ssr/"]) {
    const found = problems((path) => !path.startsWith(directory))
    assert.ok(found.some((problem) => problem.includes(`(site) loads ${directory}`)), directory)
    // Except the harnesses, which the site reads only for class names, a page of the catalogs loads each of them.
    assert.equal(found.some((problem) => problem.startsWith("the page ")), directory !== "preview/src/ssr/", directory)
  }
})

test("the reader of the specs names no file of a published version, which would stop the reuse of results", () => {
  assert.doesNotMatch(readFileSync(new URL("./preview-spec-sources.mjs", import.meta.url), "utf8"), new RegExp(RELEASE_REFERENCE_PATTERN))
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
// `${{ ... }}` of github.* paths. `a || b`: the first non-empty value, or an empty string. `p == 'x' && a || ''`: a when
// the path p equals x, otherwise an empty string (GitHub's && and || return one of their operands).
const evaluate = (text, context) => text.replace(/\$\{\{\s*(.+?)\s*\}\}/g, (_, expression) => {
  const read = (part) => {
    assert.match(part, /^github(?:\.[a-z_]+)+$/, `unsupported expression ${part}`)
    return part.split(".").slice(1).reduce((node, key) => node?.[key], context)
  }
  const present = (value) => value !== undefined && value !== null && value !== ""
  const guarded = /^(github(?:\.[a-z_]+)+) == '([a-z_]+)' && (github(?:\.[a-z_]+)+) \|\| ''$/.exec(expression)
  if (guarded) return read(guarded[1]) === guarded[2] && present(read(guarded[3])) ? String(read(guarded[3])) : ""
  for (const part of expression.split("||").map((value) => value.trim())) {
    const value = read(part)
    if (present(value)) return String(value)
  }
  return ""
})
// Runs the plan step. `github` adds workflow variables; a push points GITHUB_API_URL at githubStub below. Without it,
// GITHUB_API_URL is a closed loopback port, so no test reaches the real GitHub API.
async function runPlanStep(dir, context, github = {}) {
  const { env, run } = planStep()
  const output = join(dir, ".git", "plan-step.outputs")
  writeFileSync(output, "")
  const stepEnv = { PATH: `${dirname(process.execPath)}:${process.env.PATH}`, HOME: process.env.HOME, GITHUB_ACTIONS: "true",
    GITHUB_EVENT_NAME: context.event_name, GITHUB_RUN_ATTEMPT: "1", GITHUB_SHA: context.sha, GITHUB_OUTPUT: output,
    GITHUB_REPOSITORY: "ISSEI51/flow-design", GITHUB_API_URL: "http://127.0.0.1:9", ...github }
  for (const [name, value] of Object.entries(env)) stepEnv[name] = evaluate(value, context)
  // spawn, not spawnSync: the GitHub stub answers from this process while the step runs.
  const result = await new Promise((resolve, reject) => {
    const child = spawn("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", run], { cwd: dir, env: stepEnv })
    let stdout = ""
    let stderr = ""
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk })
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk })
    child.on("error", reject)
    child.on("close", (status) => resolve({ status, stdout, stderr }))
  })
  const outputs = Object.fromEntries(readFileSync(output, "utf8").split("\n").filter(Boolean)
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]))
  let plan = null
  try { plan = JSON.parse(result.stdout.split("\n")[0]) } catch {}
  return { ...result, outputs, plan }
}

// A temporary repository with plan.mjs (and the modules it imports), the spec ledger, two Components/Patterns specs
// and two full-scope paths. Like main, it has scripts/verify/check-skill-fixtures.mjs but neither skills/ nor
// docs/agent-skills/.
function rangeFixture() {
  const dir = mkdtempSync(join(tmpdir(), "flow-quality-plan-range-"))
  const git = (...args) => execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" }).trim()
  const write = (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text) }
  const commit = (message) => { git("add", "-A"); git("commit", "-qm", message); return git("rev-parse", "HEAD") }
  git("init", "-q", "-b", "main")
  write("package.json", '{"type":"module"}\n')
  mkdirSync(join(dir, "scripts/quality"), { recursive: true })
  for (const name of PLAN_MODULES) copyFileSync(new URL(`./${name}`, import.meta.url), join(dir, "scripts/quality", name))
  mkdirSync(join(dir, "preview"), { recursive: true })
  copyFileSync(new URL("../../preview/test-ledger.json", import.meta.url), join(dir, "preview/test-ledger.json"))
  for (const path of ["preview/tests/advanced.spec.ts", "preview/tests/system-account-system.spec.ts",
    "scripts/quality/parallel-full-ci.mjs", ".github/workflows/quality.yml", "scripts/verify/check-skill-fixtures.mjs"]) write(path, "base\n")
  const root = commit("base")
  return { dir, git, write, commit, root }
}
const SPEC_A = "preview/tests/advanced.spec.ts" // Components in preview/test-ledger.json
const SPEC_B = "preview/tests/system-account-system.spec.ts" // Patterns
const COMPONENTS_AND_PATTERNS = ["patterns-chromium-desktop", "patterns-chromium-mobile", "patterns-webkit", "components-chromium", "components-webkit"]
const prContext = (sha, baseSha, headSha) => ({ event_name: "pull_request", sha,
  event: { pull_request: { base: { sha: baseSha }, head: { sha: headSha } } } })
const pushContext = (sha, before) => ({ event_name: "push", sha, token: "fixture-token", event: { before } })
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
// The jobs an unresolved range leaves out when the commit tracks no file of their areas (main; rangeFixture), and the
// warning that states them.
const NO_SKILLS_AREAS = [
  { job: "skills-package", reason: "the commit tracks no file under skills/flow-design/ or docs/agent-skills/, and no site/content/agent-skills.json" },
  { job: "skills-fixtures", reason: "the commit tracks no file under docs/agent-skills/fixtures/" }]
const NO_SKILLS_WARNING = ". Not selected, because they have no file to check: skills-package (the commit tracks no file under " +
  "skills/flow-design/ or docs/agent-skills/, and no site/content/agent-skills.json); skills-fixtures (the commit tracks no file " +
  "under docs/agent-skills/fixtures/)"
// Every check of an unresolved range. skillsFiles: the commit tracks files of both skills areas, so both jobs are selected;
// otherwise the plan, its unselected_jobs output and the one warning say which jobs it left out and why.
const everyCheck = (result, reason, label = "", { skillsFiles = false } = {}) => {
  assert.equal(result.status, 0, `${label} ${result.stderr}`)
  assert.equal(result.plan.full, true, label)
  assert.deepEqual(result.plan.files, [], label)
  assert.deepEqual(result.plan.previewGroups, ["Components", "Patterns", "Pages", "SSR"], label)
  assert.deepEqual(result.plan.scopedLanes, [], label)
  assert.equal(result.plan.range.source, "unresolved", label)
  assert.match(result.plan.range.reason, reason, label)
  const unselected = skillsFiles ? [] : NO_SKILLS_AREAS
  for (const [key, value] of Object.entries({ full: "true", preview: "true", site: "true", registry: "true", skills: String(skillsFiles),
    skills_fixtures: String(skillsFiles), unselected_jobs: JSON.stringify(unselected), scoped_lanes: "[]",
    preview_groups: "Components,Patterns,Pages,SSR", date_candidate: "false", base_sha: "" }))
    assert.equal(result.outputs[key], value, `${label} ${key}`)
  assert.deepEqual(result.plan.unselectedJobs, unselected, label)
  const annotations = result.stdout.split("\n").filter((line) => line.startsWith("::"))
  assert.deepEqual(annotations, [`::warning title=Quality plan selects every check::${result.plan.range.reason}${skillsFiles ? "" : NO_SKILLS_WARNING}`], label)
}

// GitHub REST API stub for the plan step of a push (scripts/quality/plan-base.mjs). runs[0] is the current run.
// summaries maps a run ID to its quality-summary artifact: { verdict, expired, corrupt } (corrupt: the served ZIP bytes
// differ from the listed digest). fail maps a path prefix (below /repos/ISSEI51/flow-design) to an HTTP status; flaky maps a
// prefix to { status, times }: the first `times` requests under it get `status`, later ones the normal answer.
const WORKFLOW_ID = 439191392 // Quality
const mainRun = (id, number, headSha, { status = "completed", conclusion = "success", attempt = 1 } = {}) => ({ id, run_number: number,
  run_attempt: attempt, head_sha: headSha, status, conclusion: status === "completed" ? conclusion : null, event: "push",
  head_branch: "main", workflow_id: WORKFLOW_ID })
const summaryOf = (run, concluded) => ({ schema: 1, runId: String(run.id), runAttempt: String(run.run_attempt), sha: run.head_sha,
  verdict: concluded ? "pass" : "fail", problems: [], selectedJobs: ["plan", "static"], selectedJobsConcluded: concluded })
const counted = (run) => ({ [run.id]: { verdict: summaryOf(run, true) } })
async function githubStub({ runs, summaries = {}, fail = {}, flaky = {} }) {
  const dir = mkdtempSync(join(tmpdir(), "flow-quality-plan-github-"))
  const requests = []
  const listings = new Map()
  const zips = new Map()
  let artifactId = 17134392093
  for (const run of runs) {
    const items = []
    const summary = summaries[run.id]
    if (summary) {
      writeFileSync(join(dir, "verdict.json"), JSON.stringify(summary.verdict, null, 2) + "\n")
      rmSync(join(dir, "artifact.zip"), { force: true })
      execFileSync("zip", ["-q", "artifact.zip", "verdict.json"], { cwd: dir })
      const bytes = readFileSync(join(dir, "artifact.zip"))
      const id = artifactId++
      zips.set(id, summary.corrupt ? Buffer.from(bytes).fill(0) : bytes)
      items.push({ id, name: `quality-summary-${run.id}-${run.run_attempt}`, size_in_bytes: bytes.length, expired: summary.expired ?? false,
        digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`, workflow_run: { id: run.id, head_sha: run.head_sha } })
    }
    listings.set(run.id, { total_count: items.length, artifacts: items })
  }
  const server = createServer((request, response) => {
    requests.push({ url: request.url, authorization: request.headers.authorization })
    const send = (status, body) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)) }
    if (!request.url.startsWith("/repos/ISSEI51/flow-design/")) return send(404, { message: "Not Found" })
    if (request.headers.authorization !== "Bearer fixture-token") return send(401, { message: "Bad credentials" })
    const path = request.url.slice("/repos/ISSEI51/flow-design".length)
    for (const [prefix, status] of Object.entries(fail)) if (path.startsWith(prefix)) return send(status, { message: "stub failure" })
    for (const [prefix, rule] of Object.entries(flaky)) {
      if (path.startsWith(prefix) && rule.times > 0) { rule.times--; return send(rule.status, { message: "stub flaky failure" }) }
    }
    let match
    if ((match = /^\/actions\/runs\/([0-9]+)$/.exec(path))) {
      const run = runs.find((item) => item.id === Number(match[1]))
      return run ? send(200, run) : send(404, { message: "Not Found" })
    }
    if (path === `/actions/workflows/${WORKFLOW_ID}/runs?branch=main&event=push&per_page=100`) {
      return send(200, { total_count: runs.length, workflow_runs: runs })
    }
    if ((match = /^\/actions\/runs\/([0-9]+)\/artifacts\?per_page=100$/.exec(path))) {
      return send(200, listings.get(Number(match[1])) ?? { total_count: 0, artifacts: [] })
    }
    if ((match = /^\/actions\/artifacts\/([0-9]+)\/zip$/.exec(path)) && zips.has(Number(match[1]))) {
      response.writeHead(200, { "content-type": "application/zip" })
      return response.end(zips.get(Number(match[1])))
    }
    send(404, { message: "Not Found" })
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  return { url: `http://127.0.0.1:${server.address().port}`, requests,
    close: async () => { await new Promise((resolve) => server.close(resolve)); rmSync(dir, { recursive: true, force: true }) } }
}
// The plan step of a push of `head`, with the GitHub stub serving `runs` (runs[0] is the current run).
async function pushPlan(dir, { head, before, runs, summaries, fail, flaky, env = {}, context = {} }) {
  const stub = await githubStub({ runs, summaries, fail, flaky })
  try {
    const result = await runPlanStep(dir, { ...pushContext(head, before), ...context },
      { GITHUB_API_URL: stub.url, GITHUB_RUN_ID: String(runs[0].id), GITHUB_RUN_NUMBER: String(runs[0].run_number), ...env })
    return { ...result, requests: stub.requests }
  } finally { await stub.close() }
}

test("plan step: a pull request whose base branch moved is planned from the merge commit's first parent", async () => {
  const f = rangeFixture()
  try {
    const { head, baseTip, merge } = pullRequest(f, { advanceBase: true })
    // The event still reports the base tip from before the base branch moved (run 48326783209).
    scopedSpecs(await runPlanStep(f.dir, prContext(merge, f.root, head)), baseTip)
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: a pull request on an unchanged base keeps its scoped plan", async () => {
  const f = rangeFixture()
  try {
    const { head, merge } = pullRequest(f, { advanceBase: false })
    scopedSpecs(await runPlanStep(f.dir, prContext(merge, f.root, head)), f.root)
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: a push to main is planned from the head of the newest earlier main push run whose selected jobs ran to a conclusion", async () => {
  const f = rangeFixture()
  try {
    f.write(SPEC_A, "push A\n"); f.commit("push A")
    f.write(SPEC_B, "push B\n")
    const pushed = f.commit("push B")
    const previous = mainRun(101, 11, f.root)
    const result = await pushPlan(f.dir, { head: pushed, before: f.root, runs: [mainRun(102, 12, pushed, { status: "in_progress" }), previous],
      summaries: counted(previous) })
    scopedSpecs(result, f.root)
    assert.equal(result.plan.range.source, "push-previous-run")
    assert.deepEqual(result.plan.range.push, { before: f.root, passedOver: [],
      baseRun: { id: 101, number: 11, attempt: 1, headSha: f.root, status: "completed", conclusion: "success" } })
    assert.match(result.stdout, new RegExp(`^::notice title=Quality plan base::base ${f.root} is the head of run 101 \\(#11, attempt 1, success\\), ` +
      `the newest earlier main push run whose selected jobs ran to a conclusion; push before ${f.root}; newer runs passed over: none$`, "m"))
    assert.ok(result.requests.length >= 4 && result.requests.every((request) => request.authorization === "Bearer fixture-token"))
    // A pushed merge commit: the newest run that counts is the previous push's. before is only recorded, so a zero before
    // (or any other value) does not change the range.
    const { merge } = pullRequest(f, { advanceBase: false })
    const second = mainRun(102, 12, pushed)
    const merged = await pushPlan(f.dir, { head: merge, before: "0".repeat(40),
      runs: [mainRun(103, 13, merge, { status: "in_progress" }), second, previous], summaries: { ...counted(second), ...counted(previous) } })
    assert.equal(merged.status, 0, merged.stderr)
    assert.deepEqual(merged.plan.files, [SPEC_A, SPEC_B])
    assert.equal(merged.outputs.base_sha, pushed)
    assert.equal(merged.plan.range.push.before, "0".repeat(40))
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

// Main push runs of 2026-12-17: 50082435240 (#274, 5d4710d2, success), 50083051873 (#275, 8aa77592, cancelled while pending
// when 50089008835 was queued: no jobs, no artifacts) and 50089008835 (#279, ec5ee0d2). Run 50089008835 planned
// 8aa77592..ec5ee0d2 from its before, so no run planned 5d4710d2..8aa77592. The files are those of the two ranges.
const REPLACED_RANGE = ["docs/quality/ci-verification.md", "docs/web/patterns/integration-review.md", "scripts/quality/full-reuse.mjs",
  "scripts/quality/full-reuse.test.mjs", "scripts/quality/install-candidate.mjs", "scripts/quality/install-check-docs.test.mjs",
  "scripts/quality/shadcn-pin.mjs", "scripts/quality/shadcn-pin.test.mjs", "scripts/quality/shadcn-pin/THIRD_PARTY_NOTICES.md",
  "scripts/quality/shadcn-pin/pin.json", "scripts/verify/apt-sources.mjs", "scripts/verify/apt-sources.test.mjs", "scripts/verify/lock.pl",
  "scripts/verify/lock.test.mjs", "scripts/verify/quality-summary.mjs"]
const LATER_RANGE = ["docs/web/components/combobox.md", "docs/web/components/multi-select.md", "preview/src/ssr/combobox-anchor-harness.tsx",
  "preview/tests/advanced.spec.ts", "preview/tests/overlay-opening-order.spec.ts", "registry/components/ui/combobox.tsx",
  "registry/components/ui/multi-select.tsx"]

test("plan step: the push of a run cancelled while pending is planned with the next push (runs 50083051873 and 50089008835)", async () => {
  const f = rangeFixture()
  try {
    for (const path of REPLACED_RANGE) f.write(path, "8aa77592\n")
    const replaced = f.commit("8aa77592")
    for (const path of LATER_RANGE) f.write(path, "ec5ee0d2\n")
    const head = f.commit("ec5ee0d2")
    const source = mainRun(50082435240, 274, f.root)
    // A pull request run of the same workflow (#278) is not a main push run, even with a summary that would count.
    const pullRequestRun = { ...mainRun(50088000000, 278, replaced), event: "pull_request", head_branch: "ISSEI51/feature" }
    const result = await pushPlan(f.dir, { head, before: replaced, runs: [mainRun(50089008835, 279, head, { status: "in_progress" }),
      pullRequestRun, mainRun(50083051873, 275, replaced, { conclusion: "cancelled" }), source],
    summaries: { ...counted(source), ...counted(pullRequestRun) } })
    assert.equal(result.status, 0, result.stderr)
    const union = [...REPLACED_RANGE, ...LATER_RANGE].sort()
    assert.deepEqual(result.plan.files, union)
    assert.equal(result.outputs.base_sha, f.root)
    assert.deepEqual({ ...classify(union), ...classifySkills(union), previewGroups: classifyPreviewGroups(union) },
      { full: result.plan.full, preview: result.plan.preview, site: result.plan.site, registry: result.plan.registry,
        skills: result.plan.skills, skillsFixtures: result.plan.skillsFixtures, previewGroups: result.plan.previewGroups })
    assert.equal(result.plan.range.push.baseRun.id, 50082435240)
    assert.deepEqual(result.plan.range.push.passedOver, [{ id: 50083051873, number: 275, attempt: 1, headSha: replaced, status: "completed",
      conclusion: "cancelled", reason: "no quality-summary-50083051873-1 artifact: the run ended before its quality-summary job" }])
    assert.match(result.stdout, /newer runs passed over: #275 [a-f0-9]{8} \(no quality-summary-50083051873-1 artifact/)
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: skills and site-only changes of a push whose run did not check them are planned with the next push", async () => {
  // Every case runs; the failures are listed together.
  const failures = []
  for (const [label, path, selection] of [
    ["skills", "skills/flow-design/SKILL.md", { skills: true, skillsFixtures: false, site: false }],
    ["skill fixtures", "docs/agent-skills/fixtures/sample/README.md", { skills: true, skillsFixtures: true, site: false }],
    ["site-only", "site/src/docs.tsx", { skills: false, skillsFixtures: false, site: true }],
  ]) {
    for (const [kind, middle, middleSummary, reason] of [
      ["cancelled while pending", (sha) => mainRun(202, 22, sha, { conclusion: "cancelled" }), null, /^no quality-summary-202-1 artifact/],
      ["still pending", (sha) => mainRun(202, 22, sha, { status: "queued" }), null, /^not completed$/],
      ["failed in static, so its selected jobs did not conclude", (sha) => mainRun(202, 22, sha, { conclusion: "failure" }), false,
        /^not every selected job ended in success or failure$/],
    ]) {
      const what = `${label}, ${kind}`
      const f = rangeFixture()
      let result = null
      try {
        f.write(path, `${label}\n`)
        const replaced = f.commit(label)
        f.write(SPEC_A, "later\n")
        const head = f.commit("later")
        const previous = mainRun(201, 21, f.root)
        const run = middle(replaced)
        const summaries = counted(previous)
        if (middleSummary !== null) summaries[run.id] = { verdict: summaryOf(run, middleSummary) }
        result = await pushPlan(f.dir, { head, before: replaced, runs: [mainRun(203, 23, head, { status: "in_progress" }), run, previous], summaries })
        assert.equal(result.status, 0, `${what}: ${result.stderr}`)
        assert.deepEqual(result.plan.files, [path, SPEC_A].sort(), what)
        assert.equal(result.outputs.base_sha, f.root, what)
        assert.equal(result.plan.full, false, what)
        assert.deepEqual(result.plan.previewGroups, ["Components"], what)
        for (const [key, value] of Object.entries(selection)) assert.equal(result.plan[key], value, `${what}: ${key}`)
        assert.equal(result.outputs.skills, String(selection.skills), what)
        assert.equal(result.outputs.skills_fixtures, String(selection.skillsFixtures), what)
        assert.equal(result.outputs.site, String(selection.site), what)
        assert.deepEqual(result.plan.range.push.passedOver.map((item) => item.id), [202], what)
        assert.match(result.plan.range.push.passedOver[0].reason, reason, what)
      } catch (error) {
        const plan = result?.plan
        failures.push(`${what}: files=${JSON.stringify(plan?.files)} base=${result?.outputs?.base_sha} skills=${plan?.skills} ` +
          `skillsFixtures=${plan?.skillsFixtures} site=${plan?.site} (${error.message.split("\n")[0]})`)
      } finally { rmSync(f.dir, { recursive: true, force: true }) }
    }
  }
  assert.deepEqual(failures, [])
})

test("plan step: a failed run whose selected jobs all concluded is the base of the next push", async () => {
  const f = rangeFixture()
  try {
    f.write("site/src/docs.tsx", "failed in site-browser\n")
    const failed = f.commit("failed")
    f.write(SPEC_A, "later\n")
    const head = f.commit("later")
    const run = mainRun(202, 22, failed, { conclusion: "failure" })
    const result = await pushPlan(f.dir, { head, before: failed, runs: [mainRun(203, 23, head, { status: "in_progress" }), run,
      mainRun(201, 21, f.root)], summaries: { ...counted(run), ...counted(mainRun(201, 21, f.root)) } })
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(result.plan.files, [SPEC_A])
    assert.equal(result.outputs.base_sha, failed)
    assert.equal(result.plan.site, false)
    assert.deepEqual(result.plan.range.push.baseRun, { id: 202, number: 22, attempt: 1, headSha: failed, status: "completed", conclusion: "failure" })
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: a push selects every check when its base cannot be determined", async () => {
  const f = rangeFixture()
  try {
    f.git("checkout", "-q", "-b", "discarded", f.root)
    f.write("README.md", "discarded\n")
    const discarded = f.commit("discarded")
    f.git("checkout", "-q", "main")
    // The push changes one Components spec, and before is its parent: a plan from before..head would be scoped.
    f.write(SPEC_A, "pushed\n")
    const head = f.commit("pushed")
    const current = mainRun(302, 32, head, { status: "in_progress" })
    const previous = mainRun(301, 31, f.root)
    const elsewhere = mainRun(301, 31, discarded)
    const cases = [
      // HTTP 5xx is retried twice (3 requests, 2 s and 8 s apart) before the plan gives up; 4xx is not retried.
      ["the current run cannot be read (5xx after the retries)", { fail: { "/actions/runs/302": 503 }, requests: ["/actions/runs/302", 3] },
        /^the current run could not be read: GitHub API \/actions\/runs\/302 returned HTTP 503$/],
      ["the run list cannot be read (4xx)", { fail: { "/actions/workflows/": 403 }, requests: ["/actions/workflows/", 1] },
        /^the earlier runs could not be listed: GitHub API \/actions\/workflows\/439191392\/runs\?branch=main&event=push&per_page=100 returned HTTP 403$/],
      ["the artifact list cannot be read (4xx)", { fail: { "/actions/runs/301/artifacts": 404 }, requests: ["/actions/runs/301/artifacts", 1] },
        /^the artifacts of run 301 could not be listed: GitHub API \/actions\/runs\/301\/artifacts\?per_page=100 returned HTTP 404$/],
      ["the summary cannot be downloaded (4xx)", { fail: { "/actions/artifacts/": 410 }, requests: ["/actions/artifacts/", 1] },
        /^quality-summary-301-1 of run 301 could not be read: GitHub artifact [0-9]+ download returned HTTP 410$/],
      ["the token is missing", { context: { token: "" } }, /^GITHUB_TOKEN is not set, so the earlier runs cannot be read$/],
      ["the API root is not GitHub", { env: { GITHUB_API_URL: "http://example.invalid" } },
        /^GITHUB_API_URL "http:\/\/example\.invalid" is not the GitHub REST API$/],
      ["the current run is not this push", { runs: [{ ...current, head_sha: f.root }, previous] },
        /^the current run 302 is not a main push run of [a-f0-9]{40} with a workflow and a run number$/],
      ["there is no earlier run", { runs: [current] },
        /^no earlier main push Quality run whose selected jobs ran to a conclusion among the 0 listed earlier run\(s\)$/],
      ["no earlier run counts", { runs: [current, mainRun(301, 31, f.root, { conclusion: "cancelled" }), mainRun(300, 30, f.root, { status: "waiting" })], summaries: {} },
        /^no earlier main push Quality run whose selected jobs ran to a conclusion among the 2 listed earlier run\(s\)$/],
      ["the base is not an ancestor of the head", { runs: [current, elsewhere], summaries: counted(elsewhere) },
        /^push base [a-f0-9]{40} \(the head of run 301\) is not an ancestor of [a-f0-9]{40} \(rewritten history\)$/],
      ["the summary has expired", { summaries: { 301: { verdict: summaryOf(previous, true), expired: true } } },
        /^quality-summary-301-1 of run 301 has expired, so whether its selected jobs concluded cannot be determined$/],
      ["the summary does not record selectedJobsConcluded", { summaries: { 301: { verdict: { ...summaryOf(previous, true), selectedJobsConcluded: undefined } } } },
        /^quality-summary-301-1 of run 301 does not record selectedJobsConcluded \(a summary made before the rule\)$/],
      ["the summary is of another commit", { summaries: { 301: { verdict: { ...summaryOf(previous, true), sha: head } } } },
        /^quality-summary-301-1 of run 301 does not belong to run 301 attempt 1 at [a-f0-9]{40}$/],
      ["the summary ZIP differs from its digest", { summaries: { 301: { verdict: summaryOf(previous, true), corrupt: true } } },
        /^quality-summary-301-1 of run 301 could not be read: GitHub artifact [0-9]+ ZIP SHA-256 differs from metadata$/],
    ]
    // Every case runs; the failures are listed together.
    const failures = []
    for (const [label, change, reason] of cases) {
      const result = await pushPlan(f.dir, { head, before: f.root, runs: change.runs ?? [current, previous],
        summaries: change.summaries ?? counted(previous), fail: change.fail, env: change.env, context: change.context })
      try {
        everyCheck(result, reason, label)
        assert.equal(result.plan.range.push.before, f.root, label)
        if (change.requests) {
          const [prefix, count] = change.requests
          assert.equal(result.requests.filter((request) => request.url.startsWith(`/repos/ISSEI51/flow-design${prefix}`)).length, count, label)
          assert.equal(result.stderr.split("\n").filter((line) => line.startsWith("GitHub request ")).length, count - 1, label)
        }
      } catch (error) {
        failures.push(`${label}: full=${result.plan?.full} files=${JSON.stringify(result.plan?.files)} source=${result.plan?.range?.source} ` +
          `reason=${JSON.stringify(result.plan?.range?.reason ?? null)}`)
      }
    }
    assert.deepEqual(failures, [])
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: a GitHub 5xx while the base is searched is retried and logged, and the push keeps its scoped plan", async () => {
  const f = rangeFixture()
  try {
    f.write(SPEC_A, "push A\n"); f.commit("push A")
    f.write(SPEC_B, "push B\n")
    const pushed = f.commit("push B")
    const previous = mainRun(101, 11, f.root)
    // The run list (githubGet) and the summary download (verifiedArtifact) each fail once.
    const result = await pushPlan(f.dir, { head: pushed, before: f.root, runs: [mainRun(102, 12, pushed, { status: "in_progress" }), previous],
      summaries: counted(previous), flaky: { "/actions/workflows/": { status: 502, times: 1 }, "/actions/artifacts/": { status: 503, times: 1 } } })
    scopedSpecs(result, f.root)
    assert.equal(result.plan.range.source, "push-previous-run")
    assert.deepEqual(result.stderr.split("\n").filter((line) => line.startsWith("GitHub request ")).map((line) => line.replace(/artifact [0-9]+/, "artifact <id>")), [
      "GitHub request GET /actions/workflows/439191392/runs?branch=main&event=push&per_page=100 failed with HTTP 502; retry 1 of 2 in 2000 ms",
      "GitHub request artifact <id> download failed with HTTP 503; retry 1 of 2 in 2000 ms"])
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

// previousRunBase with a GitHub API held in memory. runs[0] is the current run; artifacts maps a run ID to its artifact
// list (default: the summary of its latest attempt); verdicts maps an artifact name to its verdict.json object.
const SHA_1 = "1".repeat(40)
const SHA_2 = "2".repeat(40)
const SHA_3 = "3".repeat(40)
async function baseOf({ runs, artifacts = {}, verdicts = {} }) {
  const summaryName = (run) => `quality-summary-${run.id}-${run.run_attempt}`
  const listingOf = (run) => artifacts[run.id] ?? { total_count: 1, artifacts: [{ id: run.id * 10, name: summaryName(run), expired: false }] }
  const get = async (path) => {
    let match
    if ((match = /^\/actions\/runs\/([0-9]+)$/.exec(path))) return runs.find((run) => run.id === Number(match[1]))
    if (path.startsWith(`/actions/workflows/${WORKFLOW_ID}/runs?`)) return { total_count: runs.length, workflow_runs: runs }
    if ((match = /^\/actions\/runs\/([0-9]+)\/artifacts\?per_page=100$/.exec(path))) return listingOf(runs.find((run) => run.id === Number(match[1])))
    throw new Error(`unexpected path ${path}`)
  }
  const fetchSummary = async ({ run }) => JSON.stringify(verdicts[summaryName(run)] ?? summaryOf(run, true))
  return previousRunBase({ get, fetchSummary, runId: runs[0].id, head: runs[0].head_sha })
}

test("push base: the summary of the run's latest attempt decides, also after a re-run (run_attempt 2)", async () => {
  const current = mainRun(503, 53, SHA_3, { status: "in_progress" })
  const rerun = mainRun(502, 52, SHA_2, { attempt: 2 })
  const older = mainRun(501, 51, SHA_1)
  const attempt1 = { ...rerun, run_attempt: 1 }
  // Only the attempt 2 summary exists and it counts: the base is the re-run's head.
  let result = await baseOf({ runs: [current, rerun, older] })
  assert.equal(result.reason, null)
  assert.equal(result.base, SHA_2)
  assert.deepEqual(result.baseRun, { id: 502, number: 52, attempt: 2, headSha: SHA_2, status: "completed", conclusion: "success" })
  // Both attempts left a summary. Attempt 1 concluded, attempt 2 did not: the latest attempt decides, so the run is passed over.
  result = await baseOf({ runs: [current, rerun, older],
    artifacts: { 502: { total_count: 2, artifacts: [{ id: 5021, name: "quality-summary-502-1", expired: false }, { id: 5022, name: "quality-summary-502-2", expired: false }] } },
    verdicts: { "quality-summary-502-1": summaryOf(attempt1, true), "quality-summary-502-2": summaryOf(rerun, false) } })
  assert.equal(result.base, SHA_1)
  assert.deepEqual(result.passedOver.map((run) => [run.id, run.attempt, run.reason]), [[502, 2, "not every selected job ended in success or failure"]])
  // An attempt 2 verdict that names attempt 1 does not belong to the run's latest attempt.
  result = await baseOf({ runs: [current, rerun, older], verdicts: { "quality-summary-502-2": summaryOf(attempt1, true) } })
  assert.equal(result.base, null)
  assert.equal(result.reason, `quality-summary-502-2 of run 502 does not belong to run 502 attempt 2 at ${SHA_2}`)
})

test("push base: the newest earlier run by run number counts first, whatever the API's order", async () => {
  const current = mainRun(503, 53, SHA_3, { status: "in_progress" })
  const result = await baseOf({ runs: [current, mainRun(501, 51, SHA_1), mainRun(502, 52, SHA_2)] })
  assert.equal(result.base, SHA_2)
  assert.equal(result.baseRun.id, 502)
})

test("push base: invalid or incomplete GitHub data leaves the base undetermined (every check), not passed over", async () => {
  const current = mainRun(503, 53, SHA_3, { status: "in_progress" })
  const earlier = mainRun(502, 52, SHA_2)
  const older = mainRun(501, 51, SHA_1)
  const summary = (id, extra = {}) => ({ id, name: "quality-summary-502-1", expired: false, ...extra })
  const cases = [
    ["the current run is a pull_request run", { runs: [{ ...current, event: "pull_request" }, earlier, older] },
      `the current run 503 is not a main push run of ${SHA_3} with a workflow and a run number`],
    ["the current run is on another branch", { runs: [{ ...current, head_branch: "other" }, earlier, older] },
      `the current run 503 is not a main push run of ${SHA_3} with a workflow and a run number`],
    ["the newest earlier run has an invalid head SHA", { runs: [current, { ...earlier, head_sha: "abc" }, older] },
      "run #52 has an invalid ID, attempt, head SHA or status"],
    ["the newest earlier run has no attempt", { runs: [current, { ...earlier, run_attempt: 0 }, older] },
      "run #52 has an invalid ID, attempt, head SHA or status"],
    ["the artifact list has more artifacts than it lists", { runs: [current, earlier, older], artifacts: { 502: { total_count: 101, artifacts: [summary(5021)] } } },
      "the artifact list of run 502 is incomplete"],
    ["two artifacts have the summary's name", { runs: [current, earlier, older], artifacts: { 502: { total_count: 2, artifacts: [summary(5021), summary(5022)] } } },
      "run 502 has 2 artifacts named quality-summary-502-1"],
    ["the summary's expired field is missing", { runs: [current, earlier, older], artifacts: { 502: { total_count: 1, artifacts: [summary(5021, { expired: undefined })] } } },
      "quality-summary-502-1 of run 502 has expired, so whether its selected jobs concluded cannot be determined"],
    ["the summary's expired field is null", { runs: [current, earlier, older], artifacts: { 502: { total_count: 1, artifacts: [summary(5021, { expired: null })] } } },
      "quality-summary-502-1 of run 502 has expired, so whether its selected jobs concluded cannot be determined"],
  ]
  const failures = []
  for (const [label, change, reason] of cases) {
    const result = await baseOf(change)
    if (result.base !== null || result.reason !== reason) failures.push(`${label}: base=${result.base} reason=${JSON.stringify(result.reason)}`)
  }
  assert.deepEqual(failures, [])
})

test("push base: every GitHub request of the plan step, the summary download included, ends after REQUEST_TIMEOUT_MS (30 s)", async () => {
  const current = mainRun(503, 53, SHA_3, { status: "in_progress" })
  const previous = mainRun(502, 52, SHA_2)
  const stub = await githubStub({ runs: [current, previous], summaries: counted(previous) })
  const timeouts = []
  const signals = []
  const original = AbortSignal.timeout
  AbortSignal.timeout = (ms) => { timeouts.push(ms); return original.call(AbortSignal, ms) }
  try {
    const result = await previousRunBaseFromEnv({ head: SHA_3,
      env: { GITHUB_TOKEN: "fixture-token", GITHUB_API_URL: stub.url, GITHUB_REPOSITORY: "ISSEI51/flow-design", GITHUB_RUN_ID: "503" },
      fetchImpl: (url, options) => { signals.push([new URL(url).pathname, options?.signal instanceof AbortSignal]); return fetch(url, options) } })
    assert.equal(result.base, SHA_2)
  } finally { AbortSignal.timeout = original; await stub.close() }
  assert.equal(REQUEST_TIMEOUT_MS, 30_000)
  assert.deepEqual(signals, [
    ["/repos/ISSEI51/flow-design/actions/runs/503", true],
    [`/repos/ISSEI51/flow-design/actions/workflows/${WORKFLOW_ID}/runs`, true],
    ["/repos/ISSEI51/flow-design/actions/runs/502/artifacts", true],
    ["/repos/ISSEI51/flow-design/actions/artifacts/17134392093/zip", true]])
  assert.deepEqual(timeouts, [30_000, 30_000, 30_000, 30_000])
})

test("push base: each GitHub request ends after its timeout, is retried, and an unanswered search leaves the base undetermined", async () => {
  const requests = []
  const server = createServer((request) => { requests.push(request.url) }) // never answers
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const lines = []
  try {
    const result = await previousRunBaseFromEnv({ head: SHA_3,
      env: { GITHUB_TOKEN: "fixture-token", GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, GITHUB_REPOSITORY: "ISSEI51/flow-design", GITHUB_RUN_ID: "503" },
      retry: { timeoutMs: 100, log: (line) => lines.push(line), sleep: async () => {} } })
    assert.equal(result.base, null)
    assert.equal(result.reason, "the current run could not be read: GitHub request GET /actions/runs/503 failed after 3 attempts: no response within 100 ms")
    assert.deepEqual(requests, ["/repos/ISSEI51/flow-design/actions/runs/503", "/repos/ISSEI51/flow-design/actions/runs/503", "/repos/ISSEI51/flow-design/actions/runs/503"])
    assert.deepEqual(lines, ["GitHub request GET /actions/runs/503 failed with no response within 100 ms; retry 1 of 2 in 2000 ms",
      "GitHub request GET /actions/runs/503 failed with no response within 100 ms; retry 2 of 2 in 8000 ms"])
  } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)) }
})

test("plan step: a merge commit whose first parent is not in a shallow clone selects every check", async () => {
  const f = rangeFixture()
  const shallow = mkdtempSync(join(tmpdir(), "flow-quality-plan-shallow-"))
  try {
    const { head, merge } = pullRequest(f, { advanceBase: true })
    execFileSync("git", ["clone", "-q", "--depth", "1", "--no-local", `file://${f.dir}`, shallow])
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: shallow, encoding: "utf8" }).trim(), merge)
    assert.equal(execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd: shallow, encoding: "utf8" }).trim(), "true")
    everyCheck(await runPlanStep(shallow, prContext(merge, f.root, head)), /^first parent [a-f0-9]{40} of [a-f0-9]{40} is not in the clone/)
  } finally {
    rmSync(f.dir, { recursive: true, force: true })
    rmSync(shallow, { recursive: true, force: true })
  }
})

test("plan step: other unresolved pull request ranges select every check and record the reason", async () => {
  const f = rangeFixture()
  try {
    const { head, merge } = pullRequest(f, { advanceBase: true })
    // pull_request with a checked-out commit that is not a two-parent merge commit
    everyCheck(await runPlanStep(f.dir, prContext(head, f.root, head)), /has 1 parent\(s\), not the two of a GitHub merge commit/)
    // pull_request whose second parent is not the event's pull request head
    everyCheck(await runPlanStep(f.dir, prContext(merge, f.root, f.root)), /is not the pull request head/)
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: an event other than pull_request and push has no range and selects every check", async () => {
  const f = rangeFixture()
  try {
    // The head carries scoped spec changes only, so an empty or guessed range would not select every check.
    const { merge } = pullRequest(f, { advanceBase: false })
    for (const event_name of ["workflow_dispatch", "merge_group"])
      everyCheck(await runPlanStep(f.dir, { event_name, sha: merge, event: {} }), new RegExp(`^event "${event_name}" has no defined range$`))
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test("plan step: on an unresolved range a skills job runs when the commit tracks a file of its area (run 50188000567)", async () => {
  const f = rangeFixture()
  const dispatch = () => runPlanStep(f.dir, { event_name: "workflow_dispatch", sha: f.git("rev-parse", "HEAD"), event: {} })
  try {
    pullRequest(f, { advanceBase: false })
    // Main has neither skills/ nor docs/agent-skills/: both jobs are left out (everyCheck), not run without their files.
    everyCheck(await dispatch(), /has no defined range$/, "no skills files")
    // A file that only the working tree has does not count: the jobs check out the commit.
    f.write("docs/agent-skills/fixtures/README.md", "untracked\n")
    everyCheck(await dispatch(), /has no defined range$/, "untracked fixture")
    rmSync(join(f.dir, "docs"), { recursive: true })
    // One tracked file of the skills-package area, none of the fixtures area.
    f.write("site/content/agent-skills.json", "{}\n")
    f.commit("agent skills page")
    let result = await dispatch()
    assert.deepEqual([result.outputs.skills, result.outputs.skills_fixtures, result.outputs.unselected_jobs],
      ["true", "false", JSON.stringify([NO_SKILLS_AREAS[1]])])
    assert.match(result.stdout, /^::warning title=Quality plan selects every check::.*\. Not selected, because they have no file to check: skills-fixtures \(the commit tracks no file under docs\/agent-skills\/fixtures\/\)$/m)
    // Run from a subdirectory, the plan still reads the whole tree of the commit (git ls-tree --full-tree; review of
    // PR #113's delta, N-a). Without --full-tree, git lists only preview/'s files, and skills-package is left out.
    const fromSubdirectory = spawnSync(process.execPath, [join(f.dir, "scripts/quality/plan.mjs"), "--event", "workflow_dispatch",
      "--head", f.git("rev-parse", "HEAD")], { cwd: join(f.dir, "preview"), encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: process.env.HOME, GITHUB_API_URL: "http://127.0.0.1:9" } })
    assert.equal(fromSubdirectory.status, 0, fromSubdirectory.stderr)
    const subdirectoryPlan = JSON.parse(fromSubdirectory.stdout.split("\n")[0])
    assert.deepEqual([subdirectoryPlan.range.source, subdirectoryPlan.skills, subdirectoryPlan.skillsFixtures, subdirectoryPlan.unselectedJobs],
      ["unresolved", true, false, [NO_SKILLS_AREAS[1]]])
    // A fixture file without the react-host files that skills-fixtures needs: both jobs run (and skills-fixtures fails).
    f.write("docs/agent-skills/fixtures/README.md", "fixtures\n")
    f.commit("fixtures")
    everyCheck(await dispatch(), /has no defined range$/, "partial skills tree", { skillsFiles: true })
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

// The files of PR #44's tree (f4262e99, Agent Skills) in the two skills areas, and the checker of skills-fixtures. Each case
// of the independent review of PR #113 (deletion-case/result.json) removes one file that a skills job needs.
const PR44_SKILLS_FILES = [
  ...["LICENSE", "SKILL.md", "references/design.md", "references/implementation.md", "references/philosophy.md", "references/registry.md",
    "references/review.md", "scripts/check-package.mjs"].map((name) => `skills/flow-design/${name}`),
  ...["architecture", "compatibility", "design-knowledge", "installation", "integration-review", "overview", "registry-integration", "review",
    "validation"].map((name) => `docs/agent-skills/${name}.md`),
  ...["README.md", "bad-ui/index.html", "billing/copy.js", "billing/index.html", "billing/mock-api.js", "brand-extension/index.html",
    "brand-extension/mock-api.js", "button/index.html", "csv-import/index.html", "csv-import/mock-api.js", "csv-import/sample-invalid.csv",
    "csv-import/sample-valid.csv", "customers/index.html", "dashboard/data.json", "dashboard/index.html", "react-host/.gitignore",
    "react-host/components.json", "react-host/index.html", "react-host/package-lock.json", "react-host/package.json",
    "react-host/samples/sample-invalid.csv", "react-host/samples/sample-valid.csv", "react-host/scripts/prepare-button.mjs",
    "react-host/src/App.tsx", "react-host/src/dashboard-data.json", "react-host/src/index.css", "react-host/src/main.tsx",
    "react-host/src/vite-env.d.ts", "react-host/tsconfig.json", "react-host/vite.config.ts", "review-only/index.html", "style.css"]
    .map((name) => `docs/agent-skills/fixtures/${name}`),
  "site/content/agent-skills.json", "scripts/verify/check-skill-fixtures.mjs", "scripts/verify/check-skill-fixtures.test.mjs",
]

test("an unresolved range runs a skills job whose needed file was deleted, so the job fails (review of PR #113, M1)", () => {
  const unresolved = { event: "push", base: null, head: "a".repeat(40), source: "unresolved", reason: "fixture" }
  assert.equal(PR44_SKILLS_FILES.length, 52)
  for (const removed of [null, "skills/flow-design/scripts/check-package.mjs", "scripts/verify/check-skill-fixtures.mjs",
    "docs/agent-skills/fixtures/react-host/package-lock.json", "docs/agent-skills/fixtures/react-host/scripts/prepare-button.mjs"]) {
    const trackedFiles = ["README.md", "scripts/quality/plan.mjs", ...PR44_SKILLS_FILES.filter((file) => file !== removed)]
    const plan = planFromRange(unresolved, [], { trackedFiles })
    assert.deepEqual([plan.skills, plan.skillsFixtures, plan.unselectedJobs], [true, true, []], `removed ${removed}`)
    // A resolved range whose diff is that deletion selects the same jobs, except for the checker under scripts/, which
    // selects every check but not skills-fixtures (classifySkills; unchanged).
    if (removed && !removed.startsWith("scripts/")) {
      const resolved = planFromRange({ ...unresolved, base: "b".repeat(40), source: "push-previous-run" }, [removed], { trackedFiles: [] })
      assert.equal(resolved.skills, true, `resolved, removed ${removed}`)
    }
  }
  // Only when no file of an area is tracked is its job left out.
  const withoutSkillsPackage = PR44_SKILLS_FILES.filter((file) => !file.startsWith("skills/flow-design/") && !file.startsWith("docs/agent-skills/") &&
    file !== "site/content/agent-skills.json")
  assert.deepEqual(planFromRange(unresolved, [], { trackedFiles: withoutSkillsPackage }).unselectedJobs, NO_SKILLS_AREAS)
  const withoutFixtures = PR44_SKILLS_FILES.filter((file) => !file.startsWith("docs/agent-skills/fixtures/"))
  const plan = planFromRange(unresolved, [], { trackedFiles: withoutFixtures })
  assert.deepEqual([plan.skills, plan.skillsFixtures, plan.unselectedJobs], [true, false, [NO_SKILLS_AREAS[1]]])
})

test("an unresolved range needs the tracked files; a resolved range keeps the selection by changed files", () => {
  const unresolved = { event: "workflow_dispatch", base: null, head: "a".repeat(40), source: "unresolved", reason: "no range" }
  assert.throws(() => planFromRange(unresolved, []), /an unresolved range needs the tracked files of the commit/)
  let plan = planFromRange(unresolved, [], { trackedFiles: [] })
  assert.deepEqual([plan.full, plan.site, plan.registry, plan.skills, plan.skillsFixtures, plan.unselectedJobs], [true, true, true, false, false, NO_SKILLS_AREAS])
  // Each area alone.
  for (const [file, skills, skillsFixtures] of [["skills/flow-design/SKILL.md", true, false], ["docs/agent-skills/overview.md", true, false],
    ["site/content/agent-skills.json", true, false], ["docs/agent-skills/fixtures/style.css", true, true],
    ["scripts/verify/check-skill-fixtures.mjs", false, false], ["skills/other/SKILL.md", false, false], ["docs/agent-skills.md", false, false]]) {
    plan = planFromRange(unresolved, [], { trackedFiles: [file] })
    assert.deepEqual([plan.skills, plan.skillsFixtures], [skills, skillsFixtures], file)
    assert.deepEqual(plan.unselectedJobs, NO_SKILLS_AREAS.filter((item) => item.job === "skills-package" ? !skills : !skillsFixtures), file)
  }
  // A resolved range does not look at the tracked files: a skills change selects the skills jobs, and nothing is left out.
  const resolved = { event: "pull_request", base: "b".repeat(40), head: "a".repeat(40), source: "pull-request-merge", reason: null }
  plan = planFromRange(resolved, ["skills/flow-design/SKILL.md"], { trackedFiles: [] })
  assert.deepEqual([plan.skills, plan.skillsFixtures, plan.unselectedJobs], [true, false, []])
  plan = planFromRange(resolved, ["docs/web/pages/reference-contract.md"], { trackedFiles: PR44_SKILLS_FILES })
  assert.deepEqual([plan.skills, plan.skillsFixtures, plan.unselectedJobs], [false, false, []])
  plan = planFromRange(resolved, ["docs/web/pages/reference-contract.md"])
  assert.deepEqual([plan.skills, plan.skillsFixtures, plan.unselectedJobs], [false, false, []])
})

// The repository paths that a job of quality.yml names (review of PR #113, L2; its delta review, L-a; review of PR #116, T1):
// - paths with a slash, file names with an extension (a dot and a letter, then letters, digits, _ or -) and dotfiles,
//   also at the repository root;
// - the values of path keys (cache-dependency-path, node-version-file, working-directory, path);
// - the directory argument of cd, pushd, --prefix, --cwd and -C, which can be a bare name (cd fixture, npm --prefix preview),
//   and the workspace of npm's --workspace and -w (npm ci --workspace preview; review of PR #118, N4), read as a directory
//   (a workspace given by its package name is not a path of the area, so the check fails);
// - shell variables that the job assigns (a value under $RUNNER_TEMP is not a repository path).
// A ${{ }} expression outside ref:, an if: other than the job's plan output, a multi-line path value and a variable that
// the job does not assign stop the check,
// because the paths they build are not known here. Not seen: files that a command reads without naming them (npm reads
// package.json in its directory, a script reads its own inputs), and other bare names without an extension (cat LICENSE).
const workflowJob = (workflow, job) => workflow.match(new RegExp(`^  ${job}:\\n((?:    .*\\n|\\n)*)`, "m"))?.[1]
function jobPaths(job, block) {
  const lines = block.split("\n").filter((text) => !/^ *(?:- )?uses:/.test(text) && !/^ *#/.test(text))
  const variables = new Map([...block.matchAll(/^ *(\w+)=(\S+)$/gm)].map(([, name, value]) => [name, value.replace(/^"|"$/g, "")]))
  const paths = new Set()
  for (const line of lines) {
    // The checkout's ref and the job's condition on its plan output are the expressions that are allowed; they name no path.
    if (/^ *ref: \$\{\{ github\.sha \}\}$/.test(line) || /^    if: needs\.plan\.outputs\.\w+ == 'true'$/.test(line)) continue
    if (/^ *(?:- )?if:/.test(line)) throw new Error(`${job}: an if: expression is not checked: ${line.trim()}`)
    if (line.includes("${{")) throw new Error(`${job}: a \${{ }} expression is not checked: ${line.trim()}`)
    const key = line.match(/^ *(?:- )?((?:[\w-]+-)?(?:path|file|directory)): *(.*)$/)
    if (key) {
      if (/^[|>]/.test(key[2])) throw new Error(`${job}: a multi-line ${key[1]} is not checked`)
      paths.add(key[2].replace(/^["']|["']$/g, ""))
    }
    const rest = line.replace(/"?\$\{?(\w+)\}?((?:\/[\w.-]+)*)"?/g, (_, name, suffix) => {
      const value = name === "RUNNER_TEMP" ? "$RUNNER_TEMP" : variables.get(name)
      if (value === undefined) throw new Error(`${job}: variable ${name} has no assignment in the job`)
      if (!value.startsWith("$RUNNER_TEMP")) paths.add(`${value}${suffix}`)
      return " "
    })
    for (const pattern of [/(?<![\w$\/.-])[\w.-]+(?:\/[\w.-]+)+/g,
      /(?<![\w$\/.-])[\w-]+(?:\.[\w-]+)*\.[A-Za-z][\w-]*(?![\w.\/-])/g,
      /(?<![\w$\/.-])\.\w[\w.-]*(?![\w.\/-])/g]) for (const [path] of rest.matchAll(pattern)) paths.add(path)
    for (const [, path] of rest.matchAll(/(?:^|[\s;&|(])(?:cd|pushd|--prefix|--cwd|-C)(?:\s+|=)["']?([\w.-][\w.\/-]*)/g)) paths.add(path)
    // -w is npm's only in an npm command (grep -w is not a directory); --workspaces (every workspace) names none.
    for (const [command] of rest.matchAll(/(?:^|[\s;&|(])npm\s[^;&|)]*/g))
      for (const [, path] of command.matchAll(/\s(?:--workspace|-w)(?:\s+|=)["']?([\w.-][\w.\/-]*)/g)) paths.add(path)
  }
  return [...paths].sort()
}

// The paths that the skills jobs read in quality.yml lie in the areas of plan.mjs (SKILLS_AREAS), and each job runs on the
// output of its area. On an unresolved range a job runs when the commit tracks any file of its area, so an input inside the
// area that is missing makes the job fail; an input outside the area would not be seen. Outside an area are only files that
// every tree tracks: .node-version (setup-node) and skills-fixtures' checker, scripts/verify/check-skill-fixtures.mjs (a change
// to either selects every check).
test("the paths that the skills jobs read in quality.yml lie in their areas (review of PR #113, L2 and L-a)", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/quality.yml", import.meta.url), "utf8")
  const outsideArea = { "skills-package": [".node-version"], "skills-fixtures": [".node-version", "scripts/verify/check-skill-fixtures.mjs"] }
  assert.deepEqual(Object.keys(SKILLS_AREAS), ["skills-package", "skills-fixtures"])
  for (const [job, area] of Object.entries(SKILLS_AREAS)) {
    const block = workflowJob(workflow, job)
    assert.ok(block, `quality.yml has job ${job}`)
    assert.match(block, new RegExp(`^    if: needs\\.plan\\.outputs\\.${area.output} == 'true'$`, "m"), job)
    assert.match(workflow, new RegExp(`^      ${area.output}: \\$\\{\\{ steps\\.scope\\.outputs\\.${area.output} \\}\\}$`, "m"), job)
    const paths = jobPaths(job, block)
    const inArea = (path) => area.pattern.test(path) || area.pattern.test(`${path}/`)
    assert.ok(paths.some(inArea), `${job} reads a file of its area: ${paths.join(", ")}`)
    assert.deepEqual(paths.filter((path) => !inArea(path)), outsideArea[job], `${job}: paths outside its area (the commit tracks ${area.noFiles} otherwise)`)
  }
  for (const path of Object.values(outsideArea).flat()) assert.ok(existsSync(new URL(`../../${path}`, import.meta.url)), path)
  // The forms that the first version of this test did not see (delta review of PR #113, L-a): each one is a path, or stops
  // the check.
  const fixtures = workflowJob(workflow, "skills-fixtures")
  const lock = "cache-dependency-path: docs/agent-skills/fixtures/react-host/package-lock.json\n"
  const build = "          npm run build\n"
  const pathsOf = (edit) => jobPaths("skills-fixtures", edit(fixtures))
  const before = jobPaths("skills-fixtures", fixtures)
  const added = (edit) => pathsOf(edit).filter((path) => !before.includes(path))
  assert.deepEqual(added((b) => b.replace(lock, "cache-dependency-path: package-lock.json\n")), ["package-lock.json"])
  assert.deepEqual(added((b) => b.replace(lock, "cache-dependency-path: 'fixture.lock'\n")), ["fixture.lock"])
  assert.deepEqual(added((b) => b.replace(build, `${build}          node check.mjs\n          cat .npmrc\n`)), [".npmrc", "check.mjs"])
  assert.deepEqual(added((b) => b.replace("    timeout-minutes: 30\n", "    timeout-minutes: 30\n    defaults:\n      run:\n        working-directory: fixture\n")), ["fixture"])
  // A bare directory name as a command's directory argument, and an extension that is not a common one (review of PR #116, T1).
  assert.deepEqual(added((b) => b.replace(build, `${build}          cd fixture && npm ci\n`)), ["fixture"])
  assert.deepEqual(added((b) => b.replace(build, `${build}          npm --prefix preview ci\n`)), ["preview"])
  assert.deepEqual(added((b) => b.replace(build, `${build}          npm ci --prefix=site\n          pushd "vendor"\n          git -C registry status\n`)),
    ["registry", "site", "vendor"])
  assert.deepEqual(added((b) => b.replace(build, `${build}          bun install --frozen-lockfile fixture.lockb\n`)), ["fixture.lockb"])
  // npm's workspace directory (review of PR #118, N4); -w of another command and --workspaces name no directory.
  assert.deepEqual(added((b) => b.replace(build, `${build}          npm ci --workspace preview\n          npm run build -w site -w=vendor && grep -w word notes\n` +
    "          npm ci --workspaces\n")), ["preview", "site", "vendor"])
  // A quoted workspace value names the same directory (independent review of PR #127, nit 3).
  assert.deepEqual(added((b) => b.replace(build, `${build}          npm ci -w "preview"\n          npm run build --workspace 'site' --workspace="vendor"\n`)),
    ["preview", "site", "vendor"])
  // The checkout's ref and the job's if: are the expressions that are allowed, and name no path; another if: stops the check.
  assert.equal(before.some((path) => /github|needs/.test(path)), false)
  assert.throws(() => pathsOf((b) => b.replace("      - name: Build an isolated React fixture\n", "      - name: Build an isolated React fixture\n        if: hashFiles('package-lock.json') != ''\n")),
    /an if: expression is not checked/)
  assert.throws(() => pathsOf((b) => b.replace(build, `${build}          node \${{ github.workspace }}/vendor/x.mjs\n`)), /a \$\{\{ \}\} expression is not checked/)
  assert.throws(() => pathsOf((b) => b.replace(lock, "cache-dependency-path: |\n            package-lock.json\n")), /a multi-line cache-dependency-path is not checked/)
  assert.throws(() => pathsOf((b) => b.replace(build, `${build}          test -f "$FIXTURE_ROOT/package.json"\n`)), /variable FIXTURE_ROOT has no assignment in the job/)
})

test("plan step: a push base that is not in the clone states whether the clone is shallow", async () => {
  const f = rangeFixture()
  const full = mkdtempSync(join(tmpdir(), "flow-quality-plan-force-"))
  const shallow = mkdtempSync(join(tmpdir(), "flow-quality-plan-shallow-push-"))
  const inClone = (dir, sha) => spawnSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: dir }).status === 0
  const isShallow = (dir) => execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd: dir, encoding: "utf8" }).trim()
  try {
    // Force push: main pointed at the base run's head, then moved to a commit that does not contain it. No ref reaches
    // that head any more, so a clone that is not shallow does not contain it.
    f.write(SPEC_A, "before the force push\n")
    const before = f.commit("before the force push")
    f.git("reset", "-q", "--hard", f.root)
    f.write(SPEC_B, "after the force push\n")
    const forced = f.commit("after the force push")
    execFileSync("git", ["clone", "-q", "--no-local", `file://${f.dir}`, full])
    assert.equal(isShallow(full), "false")
    assert.equal(inClone(full, forced), true)
    assert.equal(inClone(full, before), false)
    const gone = mainRun(401, 41, before)
    everyCheck(await pushPlan(full, { head: forced, before, runs: [mainRun(402, 42, forced, { status: "in_progress" }), gone], summaries: counted(gone) }),
      /^push base [a-f0-9]{40} \(the head of run 401\) is not in the clone, which is not shallow: no fetched ref reaches it \(for example after a force push\)$/)
    // Shallow clone of an ordinary push: the base run's head is the parent of the pushed head, left out by the fetch depth.
    f.write(SPEC_A, "pushed\n")
    const pushed = f.commit("pushed")
    execFileSync("git", ["clone", "-q", "--depth", "1", "--no-local", `file://${f.dir}`, shallow])
    assert.equal(isShallow(shallow), "true")
    assert.equal(inClone(shallow, pushed), true)
    assert.equal(inClone(shallow, forced), false)
    const parent = mainRun(402, 42, forced)
    everyCheck(await pushPlan(shallow, { head: pushed, before: forced, runs: [mainRun(403, 43, pushed, { status: "in_progress" }), parent],
      summaries: counted(parent) }),
    /^push base [a-f0-9]{40} \(the head of run 402\) is not in the clone, which is shallow: the fetch depth or a force push can have left it out, and the two causes cannot be told apart$/)
  } finally {
    rmSync(f.dir, { recursive: true, force: true })
    rmSync(full, { recursive: true, force: true })
    rmSync(shallow, { recursive: true, force: true })
  }
})

test("a push base that is not in a clone of unknown depth names both possible causes", () => {
  const head = "a".repeat(40)
  const base = "b".repeat(40)
  const previous = { base, baseRun: { id: 7 }, passedOver: [] }
  // Only the head is in the clone, and `git rev-parse --is-shallow-repository` fails (Git before 2.15).
  const git = (args) => {
    if (args.join(" ") === `cat-file -e ${head}^{commit}`) return ""
    throw new Error(`git ${args.join(" ")} failed`)
  }
  assert.deepEqual(resolveRange({ event: "push", head, before: base, previous, git }), { event: "push", base: null, head, source: "unresolved",
    reason: `push base ${base} (the head of run 7) is not in the clone, which is of unknown depth: ` +
      "the fetch depth or a force push can have left it out, and the two causes cannot be told apart",
    push: { before: base, baseRun: { id: 7 }, passedOver: [] } })
  // Without a searched base (no `previous`), a push is unresolved.
  assert.equal(resolveRange({ event: "push", head, before: base, git }).reason, "the base of the push was not searched")
})

test("plan step derives the range from the checked-out commit, not from the event's base SHA", () => {
  const { env, run } = planStep()
  assert.doesNotMatch(JSON.stringify({ env, run }), /pull_request\.base/)
  assert.equal(env.HEAD_SHA, "${{ github.sha }}")
  // The push base is read from the earlier runs with the job's token (actions: read). A pull request's plan does not
  // read the API, so its step gets an empty token.
  assert.equal(env.GITHUB_TOKEN, "${{ github.event_name == 'push' && github.token || '' }}")
  assert.equal(evaluate(env.GITHUB_TOKEN, { ...pushContext("a".repeat(40), "b".repeat(40)), token: "fixture-token" }), "fixture-token")
  assert.equal(evaluate(env.GITHUB_TOKEN, { ...prContext("a".repeat(40), "b".repeat(40), "c".repeat(40)), token: "fixture-token" }), "")
  assert.match(workflowText, /\n {2}plan:\n {4}runs-on: [^\n]+\n {4}permissions:\n {6}contents: read\n {6}actions: read\n/)
  assert.match(workflowText, /- uses: actions\/checkout@[a-f0-9]{40} # v[0-9.]+\n {8}with:\n {10}fetch-depth: 0\n {10}persist-credentials: false\n(?: {6}#.*\n)* {6}- id: scope\n/)
})
