import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { classifyRows, diffSnapshots, parseList, readManifest, snapshot, validateSpecFiles } from "./preview-test-ledger.mjs"

const groups = {
  Components: ["button.spec.ts"], Patterns: ["app-structure.spec.ts"],
  Pages: ["pages-dashboard.spec.ts"], SSR: ["ssr.spec.ts"],
}

function fixtureManifest(edit = value => value) {
  const dir = mkdtempSync(join(tmpdir(), "flow-preview-ledger-test-"))
  const path = join(dir, "test-ledger.json")
  writeFileSync(path, JSON.stringify({ schemaVersion: 1, groups: edit(structuredClone(groups)) }))
  return { path, close: () => rmSync(dir, { recursive: true, force: true }) }
}

function lines(items) {
  return `Listing tests:\n${items.map(([project, file, title]) => `  [${project}] › ${file}:1:1 › ${title}`).join("\n")}\nTotal: ${items.length} tests in ${new Set(items.map(item => item[1])).size} files\n`
}

test("the ledger rejects duplicate spec ownership", () => {
  const fixture = fixtureManifest(value => { value.Pages.push("button.spec.ts"); return value })
  try { assert.throws(() => readManifest(fixture.path), /more than one owner/) }
  finally { fixture.close() }
})

test("filesystem audit rejects a new spec even when it contains no tests", () => {
  const fixture = fixtureManifest()
  const directory = mkdtempSync(join(tmpdir(), "flow-preview-spec-files-"))
  try {
    const owner = readManifest(fixture.path)
    for (const file of owner.keys()) writeFileSync(join(directory, file), "")
    validateSpecFiles(owner, directory)
    writeFileSync(join(directory, "new.spec.ts"), "")
    assert.throws(() => validateSpecFiles(owner, directory), /unclassified/)
  } finally {
    fixture.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test("project, file, and full title path identify a test", () => {
  const raw = lines([
    ["desktop", "button.spec.ts", "Button › same title"],
    ["mobile", "button.spec.ts", "Button › same title"],
    ["desktop", "app-structure.spec.ts", "Pattern › same title"],
    ["desktop", "pages-dashboard.spec.ts", "Pages › same title"],
    ["desktop", "ssr.spec.ts", "SSR › same title"],
  ])
  const fixture = fixtureManifest()
  try {
    const rows = parseList(raw)
    assert.equal(new Set(rows.map(row => row.id)).size, 5)
    const assigned = classifyRows(rows, readManifest(fixture.path))
    assert.deepEqual(Object.fromEntries(Object.entries(assigned).map(([group, tests]) => [group, tests.length])),
      { Components: 2, Patterns: 1, Pages: 1, SSR: 1 })
    assert.equal(snapshot(rows, assigned).total, 5)
  } finally { fixture.close() }
})

test("unclassified additions and missing registered specs fail", () => {
  const fixture = fixtureManifest()
  try {
    const owner = readManifest(fixture.path)
    assert.throws(() => classifyRows(parseList(lines([["desktop", "new.spec.ts", "new"]])), owner), /unclassified/)
    assert.throws(() => classifyRows(parseList(lines([["desktop", "button.spec.ts", "known"]])), owner), /has no tests/)
  } finally { fixture.close() }
})

test("snapshot comparison reports additions, removals, and ownership changes", () => {
  const previous = { tests: [
    { id: '["desktop","a.spec.ts","old"]', group: "Components" },
    { id: '["mobile","a.spec.ts","same"]', group: "Components" },
  ] }
  const current = { tests: [
    { id: '["mobile","a.spec.ts","same"]', group: "Patterns" },
    { id: '["desktop","a.spec.ts","new"]', group: "Components" },
  ] }
  const result = diffSnapshots(previous, current)
  assert.deepEqual(result.added.map(row => row.id), ['["desktop","a.spec.ts","new"]'])
  assert.deepEqual(result.removed.map(row => row.id), ['["desktop","a.spec.ts","old"]'])
  assert.deepEqual(result.moved, [{ id: '["mobile","a.spec.ts","same"]', from: "Components", to: "Patterns" }])
})

test("current Playwright inventory selects every owned group without overlap", () => {
  const result = spawnSync(process.execPath, [new URL("./preview-test-ledger.mjs", import.meta.url).pathname, "check"],
    { encoding: "utf8", maxBuffer: 1024 * 1024 })
  assert.equal(result.status, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.partitionUnionEqualsFull, true)
  assert.equal(Object.values(report.counts).reduce((sum, count) => sum + count, 0), report.total)
})
