import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../../", import.meta.url))
const manifestPath = join(root, "preview/test-ledger.json")
const playwright = join(root, "node_modules/playwright/cli.js")
const groupNames = ["Components", "Patterns", "Pages", "SSR"]

export function readManifest(path = manifestPath) {
  const manifest = JSON.parse(readFileSync(path, "utf8"))
  assert.equal(manifest.schemaVersion, 1, "unsupported preview test ledger version")
  assert.deepEqual(Object.keys(manifest.groups).sort(), [...groupNames].sort(), "preview test groups differ")
  const owner = new Map()
  for (const group of groupNames) {
    const files = manifest.groups[group]
    assert.ok(Array.isArray(files) && files.length, `${group} has no spec files`)
    for (const file of files) {
      assert.match(file, /^[a-z0-9-]+\.spec\.ts$/, `invalid spec name: ${file}`)
      assert.ok(!owner.has(file), `spec has more than one owner: ${file}`)
      owner.set(file, group)
    }
  }
  return owner
}

export function validateSpecFiles(owner, directory = join(root, "preview/tests")) {
  const actual = new Set(readdirSync(directory).filter(file => file.endsWith(".spec.ts")))
  for (const file of actual) assert.ok(owner.has(file), `unclassified preview spec file: ${file}`)
  for (const file of owner.keys()) assert.ok(actual.has(file), `registered preview spec file is missing: ${file}`)
}

export function parseList(output) {
  const rows = []
  for (const line of output.split("\n")) {
    if (!line.startsWith("  [")) continue
    const match = /^  \[([^\]]+)\] › ([^:]+):(\d+):(\d+) › (.+)$/.exec(line)
    assert.ok(match, `cannot parse Playwright --list line: ${line}`)
    const [, project, file, locationLine, locationColumn, titlePath] = match
    const titles = titlePath.split(" › ")
    assert.ok(titles.every(title => title && !title.includes("›")), `ambiguous title delimiter: ${line}`)
    const id = JSON.stringify([project, file, ...titles])
    rows.push({ id, project, file, titles, line: Number(locationLine), column: Number(locationColumn) })
  }
  const total = output.match(/^Total: (\d+) tests? in (\d+) files?$/m)
  assert.ok(total, "Playwright --list did not report a total")
  assert.equal(rows.length, Number(total[1]), "Playwright --list row count differs from its total")
  assert.equal(new Set(rows.map(row => row.id)).size, rows.length, "duplicate project/file/title test ID")
  return rows
}

function list(args) {
  const result = spawnSync(process.execPath, [playwright, "test", "-c", "preview/playwright.config.ts", ...args, "--list"], {
    cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, FORCE_COLOR: "0" },
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Playwright --list exited ${result.status}: ${result.stderr || result.stdout}`)
  return parseList(result.stdout)
}

export function classifyRows(rows, owner) {
  const groups = Object.fromEntries(groupNames.map(group => [group, []]))
  const seenFiles = new Set()
  for (const row of rows) {
    const file = basename(row.file)
    assert.equal(row.file, file, `unexpected Playwright spec path: ${row.file}`)
    const group = owner.get(file)
    assert.ok(group, `unclassified preview spec: ${file}`)
    seenFiles.add(file)
    groups[group].push(row)
  }
  for (const file of owner.keys()) assert.ok(seenFiles.has(file), `registered preview spec has no tests: ${file}`)
  const ids = Object.values(groups).flat().map(row => row.id)
  assert.equal(ids.length, rows.length, "partition row count differs from full --list")
  assert.deepEqual(new Set(ids), new Set(rows.map(row => row.id)), "partition union differs from full --list")
  return groups
}

function testList(rows) {
  return rows.map(row => `[${row.project}] › ${row.file} › ${row.titles.join(" › ")}`).join("\n") + "\n"
}

function withTestLists(groups, run) {
  const directory = mkdtempSync(join(tmpdir(), "flow-preview-ledger-"))
  try {
    const paths = Object.fromEntries(groupNames.map(group => {
      const path = join(directory, `${group.toLowerCase()}.txt`)
      writeFileSync(path, testList(groups[group]))
      return [group, path]
    }))
    return run(paths)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function verifySelection(group, expected, path) {
  const selected = list(["--test-list", path])
  assert.deepEqual(new Set(selected.map(row => row.id)), new Set(expected.map(row => row.id)), `${group} --test-list selection differs from the ledger`)
  assert.equal(selected.length, expected.length, `${group} --test-list count differs from the ledger`)
  return selected.length
}

export function snapshot(rows, groups) {
  const groupById = new Map(Object.entries(groups).flatMap(([group, entries]) => entries.map(row => [row.id, group])))
  const tests = rows.map(({ id, project, file, titles, line, column }) => ({ id, project, file, titles, line, column, group: groupById.get(id) }))
    .sort((a, b) => a.id.localeCompare(b.id, "en"))
  return { schemaVersion: 1, total: tests.length,
    counts: Object.fromEntries(groupNames.map(group => [group, groups[group].length])), tests }
}

export function diffSnapshots(before, after) {
  const old = new Map(before.tests.map(row => [row.id, row]))
  const current = new Map(after.tests.map(row => [row.id, row]))
  const added = [...current.values()].filter(row => !old.has(row.id))
  const removed = [...old.values()].filter(row => !current.has(row.id))
  const moved = [...current.values()].filter(row => old.has(row.id) && old.get(row.id).group !== row.group)
    .map(row => ({ id: row.id, from: old.get(row.id).group, to: row.group }))
  return { added, removed, moved }
}

function output(value, path) {
  const json = JSON.stringify(value, null, 2) + "\n"
  if (path) writeFileSync(path, json)
  else process.stdout.write(json)
}

function main() {
  const [action, ...params] = process.argv.slice(2)
  if (action === "diff") {
    const [beforePath, afterPath] = params
    assert.ok(beforePath && afterPath && params.length === 2, "usage: diff <before.json> <after.json>")
    const result = diffSnapshots(JSON.parse(readFileSync(beforePath)), JSON.parse(readFileSync(afterPath)))
    output(result)
    if (result.added.length || result.removed.length || result.moved.length) process.exitCode = 1
    return
  }
  const owner = readManifest()
  validateSpecFiles(owner)
  const rows = list([])
  const groups = classifyRows(rows, owner)
  if (action === "snapshot") {
    assert.ok(params.length <= 2 && (params.length === 0 || params[0] === "--output"), "usage: snapshot [--output <path>]")
    output(snapshot(rows, groups), params[1])
    return
  }
  if (action === "check") {
    assert.ok(params.length <= 2 && (params.length === 0 || params[0] === "--output"), "usage: check [--output <path>]")
    const selected = withTestLists(groups, paths => Object.fromEntries(groupNames.map(group => [group, verifySelection(group, groups[group], paths[group])])))
    output({ total: rows.length, counts: selected, files: owner.size, partitionUnionEqualsFull: true }, params[1])
    return
  }
  if (action === "run") {
    const [group, ...extra] = params
    assert.ok(groupNames.includes(group), `usage: run <${groupNames.join("|")}> [-- Playwright args]`)
    const args = extra[0] === "--" ? extra.slice(1) : extra
    assert.ok(!args.some(arg => /^(?:-c|--config|--test-list(?:-invert)?)(?:=|$)/.test(arg)), "config and test-list options are owned by the ledger")
    withTestLists(groups, paths => {
      verifySelection(group, groups[group], paths[group])
      process.stderr.write(`Preview ${group}: ${groups[group].length} tests in the current ledger\n`)
      const result = spawnSync(process.execPath, [playwright, "test", "-c", "preview/playwright.config.ts", "--test-list", paths[group], ...args], {
        cwd: root, stdio: "inherit", env: process.env,
      })
      if (result.error) throw result.error
      process.exitCode = result.status ?? 1
    })
    return
  }
  throw new Error("usage: preview-test-ledger.mjs <check|snapshot|diff|run>")
}

const directRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (directRun) {
  try { main() } catch (error) { console.error(error.message); process.exitCode = 1 }
}
