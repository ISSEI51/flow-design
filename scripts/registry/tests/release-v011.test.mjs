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
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")

test("v0.1.0 release record and all archived bytes remain fixed", async () => {
  const record = manifest.versions["v0.1.0"]
  assert.equal(record.status, "released")
  assert.equal(sha256(JSON.stringify(record)), "45ec1d5fd731d80e4e6dad3d1880fc4f898352a5e32ceb6dc71934aa558db661")
  assert.equal(Object.keys(record.files).length, 113)
  assert.equal(Object.keys(record.packages).length, 1)
  const archive = join(releases, "v0.1.0")
  assert.deepEqual((await readdir(archive)).sort(), [...Object.keys(record.files), ...Object.keys(record.packages)].sort())
  for (const [name, hash] of Object.entries(record.files)) {
    assert.equal(sha256(await readFile(join(archive, name))), hash, name)
  }
  for (const [name, packageRecord] of Object.entries(record.packages)) {
    const bytes = await readFile(join(archive, name))
    assert.equal(sha256(bytes), packageRecord.sha256, name)
    assert.equal(`sha512-${createHash("sha512").update(bytes).digest("base64")}`, packageRecord.integrity, name)
  }
})

test("v0.1.1 release record and archived bytes remain fixed and use only v0.1.1 URLs", async () => {
  const record = manifest.versions["v0.1.1"]
  assert.equal(record.status, "released")
  assert.equal(sha256(JSON.stringify(record)), "e21fa75b55897acfc457c9e68be43122099d32cbeb045852909700178575ec3a")
  assert.equal(Object.keys(record.files).length, 113)
  assert.deepEqual(Object.keys(record.packages), ["base-ui-react-1.9.0-flow.6036.1.tgz"])
  const archive = join(releases, "v0.1.1")
  assert.deepEqual((await readdir(archive)).sort(), [...Object.keys(record.files), ...Object.keys(record.packages)].sort())
  const catalog = JSON.parse(await readFile(join(archive, "catalog.json"), "utf8"))
  assert.equal(catalog.version, "v0.1.1")
  validateReleaseNotes(record.release, new Set(catalog.items.map((item) => item.name)))
  const notes = await readFile(join(releases, "v0.1.1-release-notes.md"), "utf8")
  assert.equal(notes, renderReleaseNotes("v0.1.1", record.release))
  const fixedRoot = "https://issei51.github.io/flow-design/r/v0.1.1/"
  let internalCount = 0
  let vendoredCount = 0
  for (const name of Object.keys(record.files)) {
    const bytes = await readFile(join(archive, name))
    assert.equal(sha256(bytes), record.files[name], name)
    if (name === "catalog.json") continue
    const json = JSON.parse(bytes)
    const items = name === "registry.json" ? json.items : [json]
    for (const item of items) {
      for (const dependency of item.registryDependencies ?? []) {
        assert.match(dependency, /^https:\/\/issei51\.github\.io\/flow-design\/r\/v0\.1\.1\/[a-z0-9-]+\.json$/)
        internalCount++
      }
      for (const dependency of item.dependencies ?? []) {
        if (!dependency.startsWith("@base-ui/react@")) continue
        assert.equal(dependency, `@base-ui/react@${fixedRoot}base-ui-react-1.9.0-flow.6036.1.tgz`)
        vendoredCount++
      }
    }
  }
  assert.ok(internalCount > 0)
  assert.ok(vendoredCount > 0)
  for (const [name, packageRecord] of Object.entries(record.packages)) {
    const bytes = await readFile(join(archive, name))
    assert.equal(sha256(bytes), packageRecord.sha256, name)
    assert.equal(`sha512-${createHash("sha512").update(bytes).digest("base64")}`, packageRecord.integrity, name)
  }
})
