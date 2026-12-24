import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile, readdir } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { renderReleaseNotes, validateReleaseNotes } from "../release-notes.mjs"

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const releases = join(root, "registry/releases")
const manifest = JSON.parse(await readFile(join(releases, "manifest.json"), "utf8"))
const version = "v0.1.4"
const record = manifest.versions[version]
const archive = join(releases, version)
const tarball = "base-ui-react-1.9.0-flow.6036.1.tgz"
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const readJson = async (directory, name) => JSON.parse(await readFile(join(releases, directory, name), "utf8"))

test("v0.1.4 is the latest released version, after v0.1.0, v0.1.1, v0.1.2, and v0.1.3", () => {
  assert.equal(manifest.latest, version)
  assert.equal(manifest.cli, "4.23.1")
  assert.deepEqual(Object.keys(manifest.versions), ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", version])
  assert.equal(record.status, "released")
})

test("the v0.1.4 archive contains exactly the recorded files with the recorded hashes", async () => {
  assert.equal(Object.keys(record.files).length, 116)
  assert.deepEqual(Object.keys(record.packages), [tarball])
  assert.deepEqual((await readdir(archive)).sort(), [...Object.keys(record.files), tarball].sort())
  for (const [name, hash] of Object.entries(record.files)) assert.equal(sha256(await readFile(join(archive, name))), hash, name)
  const bytes = await readFile(join(archive, tarball))
  assert.equal(sha256(bytes), record.packages[tarball].sha256)
  assert.equal(`sha512-${createHash("sha512").update(bytes).digest("base64")}`, record.packages[tarball].integrity)
  // The vendored package is the one that every earlier version ships.
  assert.deepEqual(record.packages, manifest.versions["v0.1.3"].packages)
})

test("the v0.1.4 archive uses only v0.1.4 internal and vendored URLs", async () => {
  const fixedRoot = `https://issei51.github.io/flow-design/r/${version}/`
  const names = new Set((await readJson(version, "catalog.json")).items.map((item) => item.name))
  let internalCount = 0
  let vendoredCount = 0
  for (const name of Object.keys(record.files)) {
    const text = await readFile(join(archive, name), "utf8")
    assert.doesNotMatch(text, /flow-design\/r\/v0\.1\.[0-3]\//, `${name} refers to an earlier version`)
    if (name === "catalog.json") continue
    const json = JSON.parse(text)
    for (const item of name === "registry.json" ? json.items : [json]) {
      for (const dependency of item.registryDependencies ?? []) {
        assert.ok(dependency.startsWith(fixedRoot) && dependency.endsWith(".json"), `${name}: ${dependency}`)
        assert.ok(names.has(dependency.slice(fixedRoot.length, -".json".length)), `${name}: ${dependency}`)
        internalCount++
      }
      for (const dependency of item.dependencies ?? []) {
        if (!dependency.startsWith("@base-ui/react@")) continue
        assert.equal(dependency, `@base-ui/react@${fixedRoot}${tarball}`)
        vendoredCount++
      }
    }
  }
  assert.ok(internalCount > 0)
  assert.ok(vendoredCount > 0)
})

test("the v0.1.4 notes match the manifest and name every item whose files differ from v0.1.3", async () => {
  const catalog = await readJson(version, "catalog.json")
  assert.equal(catalog.version, version)
  validateReleaseNotes(record.release, new Set(catalog.items.map((item) => item.name)))
  assert.equal(await readFile(join(releases, `${version}-release-notes.md`), "utf8"), renderReleaseNotes(version, record.release))
  for (const section of ["added", "improved", "fixed", "breaking", "migration", "security"]) {
    assert.equal(record.release[section].ja.length, record.release[section].en.length, `${section}: ja and en have a different number of lines`)
  }
  const previousFiles = manifest.versions["v0.1.3"].files
  const contents = (item) => item.files.map(({ target, content }) => [target, content])
  const changed = []
  for (const { name } of catalog.items) {
    const file = `${name}.json`
    const current = contents(await readJson(version, file))
    if (!previousFiles[file] || JSON.stringify(current) !== JSON.stringify(contents(await readJson("v0.1.3", file)))) changed.push(name)
  }
  assert.deepEqual(record.release.affectedItems, changed.sort())
})
