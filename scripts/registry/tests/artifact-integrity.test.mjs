import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const version = "v0.3.0"
const scripts = ["archive.mjs", "publish-artifacts.mjs", "release-notes.mjs", "validate-artifact-set.mjs"]
const fixtureDir = join(root, "registry/dist/r/candidate")

function run(dir, script, ...args) {
  return spawnSync(process.execPath, [join(dir, "scripts/registry", script), ...args], { cwd: dir, encoding: "utf8" })
}

function hash(bytes) { return createHash("sha256").update(bytes).digest("hex") }
async function json(path) { return JSON.parse(await readFile(path, "utf8")) }
async function writeJson(path, value) { await writeFile(path, `${JSON.stringify(value, null, 2)}\n`) }

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "flow-registry-integrity-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const scriptDir = join(dir, "scripts/registry")
  const candidateDir = join(dir, "registry/dist/r/candidate")
  await mkdir(scriptDir, { recursive: true })
  await mkdir(candidateDir, { recursive: true })
  await mkdir(join(dir, "registry/releases"), { recursive: true })
  await mkdir(join(dir, "registry/metadata"), { recursive: true })
  await symlink(join(root, "node_modules"), join(dir, "node_modules"), "dir")
  for (const script of scripts) await cp(join(root, "scripts/registry", script), join(scriptDir, script))
  const catalog = await json(join(root, "registry/metadata/catalog.json"))
  catalog.version = version
  catalog.items = catalog.items.filter((item) => item.name === "foundation")
  const index = await json(join(fixtureDir, "registry.json"))
  index.items = index.items.filter((item) => item.name === "foundation")
  await writeJson(join(dir, "registry/dist/r/catalog.json"), catalog)
  await writeJson(join(dir, "registry/metadata/catalog.json"), catalog)
  await writeJson(join(candidateDir, "registry.json"), index)
  await cp(join(fixtureDir, "foundation.json"), join(candidateDir, "foundation.json"))
  await writeJson(join(dir, "registry/releases/manifest.json"), { latest: null, cli: null, versions: {} })
  return { dir, candidateDir, catalog, index }
}

async function releasedFixture(t) {
  const value = await fixture(t)
  const archive = run(value.dir, "archive.mjs", version)
  assert.equal(archive.status, 0, archive.stderr)
  const manifestPath = join(value.dir, "registry/releases/manifest.json")
  const manifest = await json(manifestPath)
  manifest.latest = version
  manifest.cli = "4.23.0"
  const empty = { ja: [], en: [] }
  manifest.versions[version].status = "released"
  manifest.versions[version].release = {
    date: "2026-12-03", affectedItems: ["foundation"],
    added: empty, improved: empty, fixed: empty, breaking: empty, migration: empty, security: empty,
  }
  await writeJson(manifestPath, manifest)
  const output = join(value.dir, "site/dist")
  const publish = run(value.dir, "publish-artifacts.mjs", output)
  assert.equal(publish.status, 0, publish.stderr)
  const publicFile = join(output, "r/foundation.json")
  const original = await readFile(publicFile)
  return { ...value, manifest, manifestPath, output, publicFile, original, archiveDir: join(value.dir, "registry/releases", version) }
}

test("archive accepts a complete candidate and preserves artifacts on invalid item sets", async (t) => {
  const valid = await fixture(t)
  assert.equal(run(valid.dir, "archive.mjs", version).status, 0)
  assert.deepEqual((await readdir(join(valid.dir, "registry/releases", version))).sort(), ["catalog.json", "foundation.json", "registry.json"])

  for (const corruption of ["missing", "unexpected", "catalog", "index", "item-name"]) {
    await t.test(corruption, async (inner) => {
      const value = await fixture(inner)
      const file = join(value.candidateDir, "foundation.json")
      if (corruption === "missing") await rm(file)
      if (corruption === "unexpected") {
        await cp(file, join(value.candidateDir, "bogus.json"))
        await rm(file)
      }
      if (corruption === "catalog") {
        value.catalog.items[0].name = "renamed"
        await writeJson(join(value.dir, "registry/dist/r/catalog.json"), value.catalog)
      }
      if (corruption === "index") {
        value.index.items[0].name = "renamed"
        await writeJson(join(value.candidateDir, "registry.json"), value.index)
      }
      if (corruption === "item-name") {
        const item = await json(file)
        item.name = "renamed"
        await writeJson(file, item)
      }
      const before = await readFile(join(value.dir, "registry/releases/manifest.json"))
      const result = run(value.dir, "archive.mjs", version)
      assert.notEqual(result.status, 0)
      assert.deepEqual(await readFile(join(value.dir, "registry/releases/manifest.json")), before)
      assert.deepEqual(await readdir(join(value.dir, "registry/releases")), ["manifest.json"])
    })
  }
})

test("publish retains existing output on invalid archived item sets", async (t) => {
  for (const corruption of ["missing", "unexpected", "catalog", "index", "item-name"]) {
    await t.test(corruption, async (inner) => {
      const value = await releasedFixture(inner)
      const file = join(value.archiveDir, "foundation.json")
      if (corruption === "missing") {
        await rm(file)
        delete value.manifest.versions[version].files["foundation.json"]
      }
      if (corruption === "unexpected") {
        const bytes = await readFile(file)
        await rm(file)
        await writeFile(join(value.archiveDir, "bogus.json"), bytes)
        delete value.manifest.versions[version].files["foundation.json"]
        value.manifest.versions[version].files["bogus.json"] = hash(bytes)
      }
      if (corruption === "catalog") {
        const path = join(value.archiveDir, "catalog.json")
        const catalog = await json(path)
        catalog.items[0].name = "renamed"
        await writeJson(path, catalog)
        value.manifest.versions[version].files["catalog.json"] = hash(await readFile(path))
      }
      if (corruption === "index") {
        const path = join(value.archiveDir, "registry.json")
        const index = await json(path)
        index.items[0].name = "renamed"
        await writeJson(path, index)
        value.manifest.versions[version].files["registry.json"] = hash(await readFile(path))
      }
      if (corruption === "item-name") {
        const item = await json(file)
        item.name = "renamed"
        await writeJson(file, item)
        value.manifest.versions[version].files["foundation.json"] = hash(await readFile(file))
      }
      await writeJson(value.manifestPath, value.manifest)
      const result = run(value.dir, "publish-artifacts.mjs", value.output)
      assert.notEqual(result.status, 0)
      assert.deepEqual(await readFile(value.publicFile), value.original)
      assert.deepEqual((await readdir(join(value.output, "r"))).sort(), ["catalog.json", "changelog.json", "foundation.json", "registry.json", version])
    })
  }
})
