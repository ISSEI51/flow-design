import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { classify, dateOnlyPlan } from "./plan.mjs"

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
      return { plan: JSON.parse(result.stdout), lines }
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
    "preview/src/ssr/pages-foundation-fixture.tsx",
    "preview/tests/page-errors.ts",
    "preview/playwright.config.ts",
  ]) assert.equal(actual(path).full, true, path)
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
  for (const path of ["site/src/app.tsx", "site/src/main.tsx", "site/src/preview-contract.ts", "site/vite.config.ts"]) assert.equal(actual(path).full, true, path)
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
