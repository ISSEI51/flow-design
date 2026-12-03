import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import test from "node:test"
import { classify } from "./plan.mjs"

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
