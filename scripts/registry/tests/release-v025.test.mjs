import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { cp, mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createPageData } from "../../../site/scripts/page-data.mjs"
import { verifyPublication } from "../../quality/publication-gate.mjs"
import { verifySiteUpdateMetadata } from "../../quality/site-update-artifact.mjs"
import { verifySiteUpdate } from "../../quality/site-update-gate.mjs"
import { renderReleaseNotes, validateReleaseNotes } from "../release-notes.mjs"

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const releases = join(root, "registry/releases")
const manifest = JSON.parse(await readFile(join(releases, "manifest.json"), "utf8"))
const version = "v0.2.5"
const record = manifest.versions[version]
const archive = join(releases, version)
const tarball = "base-ui-react-1.9.0-flow.6036.1.tgz"
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const readJson = async (directory, name) => JSON.parse(await readFile(join(releases, directory, name), "utf8"))

// The archive reaches main before the release. Until the release commit, which changes only the manifest and the notes file, the
// record is a candidate, and the tests with inCandidate run. The other tests hold in both states, except the two with inRelease,
// which need the release record. Every other state fails in the inRelease tests.
const candidate = record.status === "candidate"
const inCandidate = { skip: !candidate && "v0.2.5 is not a candidate" }
const inRelease = { skip: candidate && "v0.2.5 is a candidate" }
const repository = "ISSEI51/flow-design"
const inTemporaryDirectory = async (run) => {
  const directory = await mkdtemp(join(tmpdir(), "release-v025-"))
  try { return await run(directory) } finally { await rm(directory, { recursive: true, force: true }) }
}

test("the v0.2.5 candidate is not the latest version and has no release record and no notes", inCandidate, async () => {
  assert.equal(manifest.latest, "v0.2.4")
  assert.equal(manifest.cli, "4.23.1")
  assert.deepEqual(Object.keys(manifest.versions), ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4", version])
  assert.deepEqual(Object.keys(record).sort(), ["files", "packages", "release", "status"])
  assert.equal(record.release, null)
  assert.ok(!(await readdir(releases)).includes(`${version}-release-notes.md`))
})

test("the v0.2.5 candidate archive equals a new build from the sources of this checkout", inCandidate, async () => inTemporaryDirectory(async (directory) => {
  // build.mjs and archive.mjs write below their own root, so they run in a copy without the v0.2.5 archive and record.
  for (const path of ["package.json", "package-lock.json", "vendor", "docs/web", "scripts/registry"]) await cp(join(root, path), join(directory, path), { recursive: true })
  await cp(join(root, "registry"), join(directory, "registry"), { recursive: true,
    filter: (path) => ![join(root, "registry/dist"), releases, join(root, "registry/metadata")].includes(path) })
  await symlink(join(root, "node_modules"), join(directory, "node_modules"))
  const copy = join(directory, "registry/releases")
  const { [version]: _candidate, ...published } = manifest.versions
  await mkdir(copy)
  await writeFile(join(copy, "manifest.json"), `${JSON.stringify({ ...manifest, versions: published }, null, 2)}\n`)
  const run = (...args) => execFileSync(process.execPath, args, { cwd: directory, stdio: ["ignore", "ignore", "inherit"] })
  run("scripts/registry/build.mjs")
  run("scripts/registry/archive.mjs", version)
  assert.deepEqual((await readdir(join(copy, version))).sort(), (await readdir(archive)).sort())
  for (const name of await readdir(archive)) assert.ok((await readFile(join(copy, version, name))).equals(await readFile(join(archive, name))), `${name} differs from a new build`)
  assert.equal(await readFile(join(copy, "manifest.json"), "utf8"), await readFile(join(releases, "manifest.json"), "utf8"))
  assert.equal(await readFile(join(directory, "registry/metadata/catalog.json"), "utf8"), await readFile(join(root, "registry/metadata/catalog.json"), "utf8"))
}))

test("the site and the published files do not offer the v0.2.5 candidate", inCandidate, async () => {
  const pages = JSON.parse(await readFile(join(root, "site/content/pages.json"), "utf8"))
  const pageData = await createPageData(pages)
  let installs = 0
  for (const locale of ["ja", "en"]) for (const page of pages) {
    const data = await pageData(page, locale)
    if (page.id === "changelog") assert.deepEqual(data.releases.map((release) => release.version), ["v0.2.4", "v0.2.3", "v0.2.2", "v0.2.1", "v0.2.0", "v0.1.5", "v0.1.4", "v0.1.3", "v0.1.2", "v0.1.1", "v0.1.0"])
    if (!data.docs?.item) continue
    assert.equal(data.docs.item.install.version, "v0.2.4", page.id)
    installs++
  }
  assert.ok(installs > 0)
  await inTemporaryDirectory(async (directory) => {
    execFileSync(process.execPath, ["scripts/registry/publish-artifacts.mjs", directory], { cwd: root, stdio: ["ignore", "ignore", "inherit"] })
    const published = join(directory, "r")
    assert.deepEqual((await readdir(published)).filter((name) => !name.endsWith(".json")).sort(), ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4"])
    for (const name of await readdir(published)) if (name.endsWith(".json")) assert.ok(!(await readFile(join(published, name), "utf8")).includes(`/r/${version}/`), name)
    const catalog = JSON.parse(await readFile(join(published, "catalog.json"), "utf8"))
    assert.equal(catalog.version, "v0.2.4")
    assert.ok(catalog.items.every((item) => item.auxiliary || item.install.version === "v0.2.4"))
    const changelog = JSON.parse(await readFile(join(published, "changelog.json"), "utf8"))
    assert.deepEqual(changelog.releases.map((release) => release.version), ["v0.2.4", "v0.2.3", "v0.2.2", "v0.2.1", "v0.2.0", "v0.1.5", "v0.1.4", "v0.1.3", "v0.1.2", "v0.1.1", "v0.1.0"])
  })
})

test("the publication gate and the site update gate refuse the v0.2.5 candidate", inCandidate, async () => {
  const sha = "a".repeat(40)
  const env = { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: repository, GITHUB_REF: "refs/heads/main", GITHUB_SHA: sha, APPROVED_SHA: sha }
  // Both gates refuse the manifest before the first request.
  const get = async (path) => { throw new Error(`unexpected request ${path}`) }
  const publish = (selected, name = version) => verifyPublication({ env: { ...env, RELEASE_VERSION: name }, head: sha, manifest: selected, get })
  await assert.rejects(publish(manifest), /^Error: Registry latest must be v0\.2\.5$/)
  await assert.rejects(publish({ ...manifest, latest: version }), /^Error: v0\.2\.5 must be released in the manifest$/)
  const text = await readFile(join(releases, "manifest.json"), "utf8")
  for (const selected of [text, JSON.stringify({ ...manifest, latest: version })]) {
    await assert.rejects(verifySiteUpdate({ env, head: sha, tagCommit: sha, initialTagCommit: "48d9cdaaa0dd567de38aa4855a76e673c882f67d", historicalUnchanged: true,
      previous: {}, registryUnchanged: true, lockUnchanged: true, manifest: selected, taggedManifest: selected, get }), /Site update requires the published/)
  }
  // The input fits the manifest in everything except the candidate: the same input passes when only the status is another one, or without v0.2.5.
  const verifyMetadata = (selected) => verifySiteUpdateMetadata({ manifest: selected, fixedCatalog: { items: [] }, latestCatalog: { items: [] },
    changelog: { source: "registry/releases/manifest.json", releases: Object.entries(selected.versions).map(([name, { release }]) => ({ version: name, ...release })).reverse() } })
  assert.throws(() => verifyMetadata({ ...manifest, latest: version }), { code: "ERR_ASSERTION", actual: "candidate", expected: "released" })
  verifyMetadata({ ...manifest, latest: version, versions: { ...manifest.versions, [version]: { ...record, status: "released" } } })
  assert.throws(() => verifyMetadata(manifest), { code: "ERR_ASSERTION" })
  const { [version]: _candidate, ...published } = manifest.versions
  verifyMetadata({ ...manifest, versions: published })
})

test("v0.2.5 is the latest released version, after v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, v0.2.1, v0.2.2, v0.2.3, and v0.2.4", inRelease, () => {
  assert.equal(manifest.latest, version)
  assert.equal(manifest.cli, "4.23.1")
  assert.deepEqual(Object.keys(manifest.versions), ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4", version])
  assert.equal(record.status, "released")
})

test("the v0.2.5 archive contains exactly the recorded files with the recorded hashes", async () => {
  assert.equal(Object.keys(record.files).length, 121)
  assert.deepEqual(Object.keys(record.packages), [tarball])
  assert.deepEqual((await readdir(archive)).sort(), [...Object.keys(record.files), tarball].sort())
  for (const [name, hash] of Object.entries(record.files)) assert.equal(sha256(await readFile(join(archive, name))), hash, name)
  const bytes = await readFile(join(archive, tarball))
  assert.equal(sha256(bytes), record.packages[tarball].sha256)
  assert.equal(`sha512-${createHash("sha512").update(bytes).digest("base64")}`, record.packages[tarball].integrity)
  assert.equal((await readJson(version, "catalog.json")).version, version)
  // The vendored package is the one that every earlier version ships.
  assert.deepEqual(record.packages, manifest.versions["v0.2.4"].packages)
})

test("the v0.2.5 archive uses only v0.2.5 internal and vendored URLs", async () => {
  const fixedRoot = `https://issei51.github.io/flow-design/r/${version}/`
  const names = new Set((await readJson(version, "catalog.json")).items.map((item) => item.name))
  let internalCount = 0
  let vendoredCount = 0
  for (const name of Object.keys(record.files)) {
    const text = await readFile(join(archive, name), "utf8")
    assert.doesNotMatch(text, /flow-design\/r\/v0\.(?:1\.\d+|2\.[0-4])\//, `${name} refers to an earlier version`)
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

test("the v0.2.5 notes match the manifest and name every item whose files differ from v0.2.4", inRelease, async () => {
  const catalog = await readJson(version, "catalog.json")
  validateReleaseNotes(record.release, new Set(catalog.items.map((item) => item.name)))
  assert.equal(await readFile(join(releases, `${version}-release-notes.md`), "utf8"), renderReleaseNotes(version, record.release))
  for (const section of ["added", "improved", "fixed", "breaking", "migration", "security"]) {
    assert.equal(record.release[section].ja.length, record.release[section].en.length, `${section}: ja and en have a different number of lines`)
  }
  const previousFiles = manifest.versions["v0.2.4"].files
  const contents = (item) => item.files.map(({ target, content }) => [target, content])
  const changed = []
  for (const { name } of catalog.items) {
    const file = `${name}.json`
    const current = contents(await readJson(version, file))
    if (!previousFiles[file] || JSON.stringify(current) !== JSON.stringify(contents(await readJson("v0.2.4", file)))) changed.push(name)
  }
  assert.deepEqual(record.release.affectedItems, changed.sort())
})
