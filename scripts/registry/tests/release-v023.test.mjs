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
const version = "v0.2.3"
const record = manifest.versions[version]
const archive = join(releases, version)
const tarball = "base-ui-react-1.9.0-flow.6036.1.tgz"
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const readJson = async (directory, name) => JSON.parse(await readFile(join(releases, directory, name), "utf8"))

test("the v0.2.3 release record remains fixed", () => {
  assert.equal(record.status, "released")
  assert.equal(sha256(JSON.stringify(record)), "278be96f1cd62b4a701779f99ff2cf43db5db976152f436797195e784360763f")
})

test("the v0.2.3 archive contains exactly the recorded files with the recorded hashes", async () => {
  assert.equal(Object.keys(record.files).length, 121)
  assert.deepEqual(Object.keys(record.packages), [tarball])
  assert.deepEqual((await readdir(archive)).sort(), [...Object.keys(record.files), tarball].sort())
  for (const [name, hash] of Object.entries(record.files)) assert.equal(sha256(await readFile(join(archive, name))), hash, name)
  const bytes = await readFile(join(archive, tarball))
  assert.equal(sha256(bytes), record.packages[tarball].sha256)
  assert.equal(`sha512-${createHash("sha512").update(bytes).digest("base64")}`, record.packages[tarball].integrity)
  assert.equal((await readJson(version, "catalog.json")).version, version)
  // The vendored package is the one that every earlier version ships.
  assert.deepEqual(record.packages, manifest.versions["v0.2.2"].packages)
})

test("the v0.2.3 archive uses only v0.2.3 internal and vendored URLs", async () => {
  const fixedRoot = `https://issei51.github.io/flow-design/r/${version}/`
  const names = new Set((await readJson(version, "catalog.json")).items.map((item) => item.name))
  let internalCount = 0
  let vendoredCount = 0
  for (const name of Object.keys(record.files)) {
    const text = await readFile(join(archive, name), "utf8")
    assert.doesNotMatch(text, /flow-design\/r\/v0\.(?:1\.\d+|2\.[0-2])\//, `${name} refers to an earlier version`)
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

test("the v0.2.3 notes match the manifest and name every item whose files differ from v0.2.2", async () => {
  const catalog = await readJson(version, "catalog.json")
  validateReleaseNotes(record.release, new Set(catalog.items.map((item) => item.name)))
  assert.equal(await readFile(join(releases, `${version}-release-notes.md`), "utf8"), renderReleaseNotes(version, record.release))
  for (const section of ["added", "improved", "fixed", "breaking", "migration", "security"]) {
    assert.equal(record.release[section].ja.length, record.release[section].en.length, `${section}: ja and en have a different number of lines`)
  }
  const previousFiles = manifest.versions["v0.2.2"].files
  const contents = (item) => item.files.map(({ target, content }) => [target, content])
  const changed = []
  for (const { name } of catalog.items) {
    const file = `${name}.json`
    const current = contents(await readJson(version, file))
    if (!previousFiles[file] || JSON.stringify(current) !== JSON.stringify(contents(await readJson("v0.2.2", file)))) changed.push(name)
  }
  assert.deepEqual(record.release.affectedItems, changed.sort())
})
