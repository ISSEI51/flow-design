import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

const cases = ["bad-ui", "billing", "brand-extension", "button",
  "csv-import", "customers", "dashboard", "review-only"]
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "flow-skill-fixtures-test-"))
  writeFileSync(join(root, "README.md"), "Synthetic fixture inputs\n")
  writeFileSync(join(root, "style.css"), "body { color: black; }\n")
  for (const name of cases) {
    mkdirSync(join(root, name))
    writeFileSync(join(root, name, "index.html"),
      "<!doctype html><html><script>const ready = true;</script></html>\n")
  }
  writeFileSync(join(root, "billing", "index.html"),
    '<!doctype html><html><script src="copy.js"></script><script src="mock-api.js"></script><script>window.billingCopy.ja;</script></html>\n')
  writeFileSync(join(root, "billing", "copy.js"), "window.billingCopy = { ja: {}, en: {} };\n")
  writeFileSync(join(root, "billing", "mock-api.js"), "window.billingApi = {};\n")
  writeFileSync(join(root, "dashboard", "data.json"), '{"current":{},"previous":{},"details":[]}\n')
  writeFileSync(join(root, "csv-import", "sample-valid.csv"), "name\nA\n")
  writeFileSync(join(root, "csv-import", "sample-invalid.csv"), 'name\n"unclosed\n')
  return root
}
function check(root) {
  return spawnSync(process.execPath, ["scripts/verify/check-skill-fixtures.mjs", root],
    { cwd: process.cwd(), encoding: "utf8" })
}

test("well-formed static fixture inputs pass without executing a browser", () => {
  const root = fixture()
  try {
    const result = check(root)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(JSON.parse(result.stdout).html, 8)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("fixtures predating billing pass without a billing directory", () => {
  const root = fixture()
  try {
    rmSync(join(root, "billing"), { recursive: true })
    const result = check(root)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(JSON.parse(result.stdout).html, 7)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("a broken billing JavaScript input fails", () => {
  const root = fixture()
  try {
    writeFileSync(join(root, "billing", "copy.js"), "window.billingCopy = {\n")
    const result = check(root)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /invalid JavaScript billing\/copy\.js/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("a broken dashboard JSON input fails", () => {
  const root = fixture()
  try {
    writeFileSync(join(root, "dashboard", "data.json"), '{"current":\n')
    const result = check(root)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /invalid JSON dashboard\/data\.json/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("a missing billing dependency fails", () => {
  const root = fixture()
  try {
    writeFileSync(join(root, "billing", "index.html"),
      '<!doctype html><html><script src="copy.js"></script><script>window.billingCopy.ja;</script></html>\n')
    const result = check(root)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /billing scripts must load copy.js before mock-api.js/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
