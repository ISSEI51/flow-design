import { readFile, readdir, stat } from "node:fs/promises"
import { resolve, relative, sep } from "node:path"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"

const dist = resolve("site/dist")
const manifest = JSON.parse(await readFile("site/content/pages.json", "utf8"))
const requireRegistry = process.argv.includes("--registry")
const unclearedAvatarHashes = new Map([
  ["359cf01c26c793c5edca5edcae5dc3df6d1371fb87de3ced7216ad320b5eef4c", "preview/public/avatars/portrait.png"],
  ["15abca6e2ab18abf426912b32b647525b6325d8813e76edc70797f20c2955e46", "preview/public/avatars/landscape.png"],
])
const files = []
async function visit(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name)
    if (entry.isSymbolicLink()) throw new Error(`Symlink in public artifact: ${path}`)
    if (entry.isDirectory()) await visit(path)
    else if (entry.isFile()) files.push(path)
  }
}
await visit(dist)
const present = new Set(files.map((file) => relative(dist, file).split(sep).join("/")))
for (const path of present) {
  if (path.split("/").some((part) => part.startsWith(".")) && path !== ".nojekyll") throw new Error(`Unexpected hidden file in public artifact: ${path}`)
}
for (const page of manifest) for (const locale of ["ja", "en"]) {
  const path = `${locale}/${page.path ? `${page.path}/` : ""}index.html`
  assert.ok(present.has(path), `Missing direct-access page: ${path}`)
}
for (const path of ["index.html", "404.html", "search-index.json", "sitemap.xml", "preview-frame/index.html", "preview-contract.js"]) {
  assert.ok(present.has(path), `Missing site artifact: ${path}`)
}
const index = JSON.parse(await readFile(resolve(dist, "search-index.json"), "utf8"))
assert.ok(Array.isArray(index) && index.length > 0, "Empty search index")
for (const file of files.filter((path) => path.endsWith(".html"))) {
  const html = await readFile(file, "utf8")
  for (const match of html.matchAll(/(?:src|href)="(\/flow-design\/[^"?#]+)(?:[?#][^"]*)?"/g)) {
    const path = decodeURIComponent(match[1]).slice("/flow-design/".length)
    assert.ok(present.has(path) || present.has(`${path.replace(/\/$/, "")}/index.html`), `Missing local asset ${match[1]} in ${relative(dist, file)}`)
  }
}
if (requireRegistry) {
  const { sha256, sri, validateArtifactSet } = await import("../registry/validate-artifact-set.mjs")
  for (const path of present) assert.ok(!path.startsWith("r/candidate/"), `Candidate leaked into public artifact: ${path}`)
  for (const path of ["r/catalog.json", "r/changelog.json"]) assert.ok(present.has(path), `Missing Registry metadata: ${path}`)
  const catalog = JSON.parse(await readFile(resolve(dist, "r/catalog.json"), "utf8"))
  const changelog = JSON.parse(await readFile(resolve(dist, "r/changelog.json"), "utf8"))
  const release = JSON.parse(await readFile("registry/releases/manifest.json", "utf8"))
  assert.ok(Array.isArray(catalog.items) && catalog.items.length > 0, "Empty Registry catalog")
  assert.equal(changelog.source, "registry/releases/manifest.json")
  assert.ok(Array.isArray(changelog.releases), "Invalid Registry changelog")
  const published = Object.entries(release.versions).filter(([, record]) => record.status === "released")
  const expectedChangelog = published.map(([version, record]) => ({ version, ...record.release })).sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }))
  assert.deepEqual(changelog.releases, expectedChangelog, "Changelog differs from release manifest")
  const expected = new Set(["r/catalog.json", "r/changelog.json"])
  for (const [version, record] of published) {
    assert.match(version, /^v\d+\.\d+\.\d+$/)
    const snapshotPath = `r/${version}/catalog.json`
    assert.ok(present.has(snapshotPath), `Missing version catalog: ${snapshotPath}`)
    const snapshot = JSON.parse(await readFile(resolve(dist, snapshotPath), "utf8"))
    assert.equal(snapshot.version, version, `Wrong catalog version: ${snapshotPath}`)
    assert.ok(Array.isArray(snapshot.items) && snapshot.items.length > 0, `Empty version catalog: ${snapshotPath}`)
    const archivedItems = new Map()
    const latestItems = new Map()
    for (const [file, hash] of Object.entries(record.files)) {
      assert.match(file, /^[a-z0-9-]+\.json$/)
      const path = `r/${version}/${file}`
      expected.add(path)
      assert.ok(present.has(path), `Missing immutable item: ${path}`)
      const bytes = await readFile(resolve(dist, path))
      assert.equal(createHash("sha256").update(bytes).digest("hex"), hash, `Changed immutable item: ${path}`)
      if (file !== "catalog.json") archivedItems.set(file, JSON.parse(bytes))
      if (version === release.latest && file !== "catalog.json") {
        const latest = `r/${file}`
        expected.add(latest)
        assert.ok(present.has(latest), `Missing latest item: ${latest}`)
        const latestBytes = await readFile(resolve(dist, latest))
        assert.deepEqual(latestBytes, bytes, `Latest differs from ${version}: ${file}`)
        latestItems.set(file, JSON.parse(latestBytes))
      }
    }
    // npm tarballs archived with this version: only under r/<version>/, bytes equal to the archive, manifest SHA-256 and SRI.
    const packages = Object.keys(record.packages ?? {})
    for (const [file, archived] of Object.entries(record.packages ?? {})) {
      const path = `r/${version}/${file}`
      expected.add(path)
      assert.ok(present.has(path), `Missing archived npm tarball: ${path}`)
      const bytes = await readFile(resolve(dist, path))
      assert.equal(sha256(bytes), archived.sha256, `Changed archived npm tarball: ${path}`)
      assert.equal(sri(bytes), archived.integrity, `Changed archived npm tarball SRI: ${path}`)
      assert.deepEqual(bytes, await readFile(resolve("registry/releases", version, file)), `Archived npm tarball differs from the repository archive: ${path}`)
    }
    validateArtifactSet(snapshot, archivedItems, version, packages)
    if (version === release.latest) {
      assert.deepEqual({ ...catalog, items: catalog.items.map((item, index) => ({ ...item, install: snapshot.items[index]?.install })) }, snapshot, "Latest catalog differs from selected release snapshot")
      validateArtifactSet(catalog, latestItems, version, packages)
      for (let index = 0; index < snapshot.items.length; index++) {
        const item = catalog.items[index]
        if (!item.auxiliary) {
          assert.equal(item.install?.version, version)
          assert.equal(item.install?.url, `https://issei51.github.io/flow-design/r/${item.name}.json`)
          assert.equal(item.install?.namespace, "https://issei51.github.io/flow-design/r/{name}.json")
          assert.equal(item.install?.command, `npx shadcn@${release.cli} add @flow-design/${item.name}`)
        }
      }
    }
  }
  if (release.latest === null) assert.deepEqual(catalog, JSON.parse(await readFile("registry/metadata/catalog.json", "utf8")), "Unreleased catalog differs from generated metadata")
  assert.deepEqual(new Set([...present].filter((path) => path.startsWith("r/"))), expected, "Unexpected Registry public files")
}
const bytes = (await Promise.all(files.map(async (file) => (await stat(file)).size))).reduce((a, b) => a + b, 0)
const digest = createHash("sha256")
for (const file of [...files].sort()) {
  const path = relative(dist, file).split(sep).join("/")
  const contents = await readFile(file)
  const avatarSource = unclearedAvatarHashes.get(createHash("sha256").update(contents).digest("hex"))
  if (avatarSource) throw new Error(`Uncleared avatar content in public artifact: ${path} matches ${avatarSource}`)
  digest.update(path)
  digest.update("\0")
  digest.update(contents)
  digest.update("\0")
}
console.log(`Artifact check passed: ${files.length} files, ${bytes} bytes, sha256 ${digest.digest("hex")}, Registry ${requireRegistry ? "release-safe artifact checked" : "not checked"}`)
