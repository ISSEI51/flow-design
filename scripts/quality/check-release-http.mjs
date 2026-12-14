/** Compare an isolated or published HTTP distribution with the approved archive. */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { readFile, readdir } from "node:fs/promises"
import { extname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { sri, validateArtifactSet } from "../registry/validate-artifact-set.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const official = "https://issei51.github.io/flow-design"
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
// An npm tarball response must declare exactly one of these media types, without parameters:
// gzip (RFC 6713 and its legacy alias), gzip-compressed tar, or generic binary. Media types are case-insensitive.
// A missing, empty, parameterized, combined (repeated header), XML, JSON, HTML, text, or plain-tar value fails.
export const tarballMediaTypes = Object.freeze(["application/gzip", "application/x-gzip", "application/x-gtar", "application/x-compressed-tar", "application/octet-stream"])
const token = "[!#$%&'*+.^_`|~0-9A-Za-z-]+"
export function isTarballMediaType(value) {
  return typeof value === "string" && new RegExp(`^${token}/${token}$`).test(value) && tarballMediaTypes.includes(value.toLowerCase())
}

export function verifyDependencies(files, names, version = "v0.1.0") {
  const prefix = `${official}/r/${version}/`
  for (const [filename, item] of files) {
    const entries = filename === "registry.json" ? item.items : [item]
    for (const entry of entries) for (const dependency of entry.registryDependencies ?? []) {
      assert.ok(dependency.startsWith(prefix) && dependency.endsWith(".json"), `${filename}: dependency is not pinned to ${version}: ${dependency}`)
      assert.ok(names.has(dependency.slice(prefix.length, -5)), `${filename}: dependency is absent from catalog: ${dependency}`)
    }
  }
}

export async function verifyReleaseHttp({ baseUrl, publicRoot, manifest, request = fetch }) {
  const version = manifest.latest
  assert.match(version ?? "", /^v\d+\.\d+\.\d+$/, "Latest release version is required")
  assert.equal(manifest.versions?.[version]?.status, "released", `${version} must be released`)
  assert.match(manifest.cli ?? "", /^\d+\.\d+\.\d+$/, "Published CLI version is missing")
  const get = async (path) => {
    const url = `${baseUrl}${path}`
    const response = await request(url, { redirect: "error" })
    assert.equal(response.status, 200, `${path}: HTTP status`)
    assert.match(response.headers.get("content-type") ?? "", /^application\/json\b/, `${path}: JSON MIME`)
    assert.equal(response.url, url, `${path}: redirect or origin changed`)
    return Buffer.from(await response.arrayBuffer())
  }
  let latestCount = 0
  let fileCount = 0
  let packageCount = 0
  let itemCount = 0
  let selectedCatalog
  for (const [fixedVersion, record] of Object.entries(manifest.versions ?? {})) {
    assert.match(fixedVersion, /^v\d+\.\d+\.\d+$/, "Invalid fixed release version")
    assert.equal(record.status, "released", `${fixedVersion} must be released`)
    const names = Object.keys(record.files).sort()
    const expectedNames = [...(await readdir(join(publicRoot, "r", fixedVersion))).filter((name) => name.endsWith(".json"))].sort()
    assert.deepEqual(names, expectedNames, `${fixedVersion}: fixed-version file set differs from manifest`)
    const files = new Map()
    fileCount += names.length
    for (const name of names) {
      assert.match(name, /^[a-z0-9-]+\.json$/, "Unsafe archive filename")
      const fixed = await get(`/r/${fixedVersion}/${name}`)
      assert.equal(hash(fixed), record.files[name], `${fixedVersion}/${name}: manifest SHA-256`)
      assert.deepEqual(fixed, await readFile(join(publicRoot, "r", fixedVersion, name)), `${fixedVersion}/${name}: built artifact bytes`)
      if (name !== "catalog.json") files.set(name, JSON.parse(fixed.toString("utf8")))
      if (fixedVersion === version && name !== "catalog.json") {
        const latest = await get(`/r/${name}`)
        assert.deepEqual(latest, fixed, `${name}: latest differs from fixed version`)
        latestCount++
      }
    }
    const catalog = JSON.parse((await readFile(join(publicRoot, "r", fixedVersion, "catalog.json"))).toString("utf8"))
    if (fixedVersion === version) selectedCatalog = catalog
    itemCount += catalog.items.length
    const packages = Object.keys(record.packages ?? {}).sort()
    const builtPackages = (await readdir(join(publicRoot, "r", fixedVersion))).filter((name) => name.endsWith(".tgz")).sort()
    assert.deepEqual(packages, builtPackages, `${fixedVersion}: fixed-version npm tarballs differ from manifest`)
    validateArtifactSet(catalog, files, fixedVersion, packages)
    verifyDependencies(files, new Set(catalog.items.map((item) => item.name)), fixedVersion)
    // Referenced npm tarballs: HTTP 200 without redirect, allowed MIME, archived bytes, SHA-256 and SRI.
    for (const name of packages) {
      const path = `/r/${fixedVersion}/${name}`
      const url = `${baseUrl}${path}`
      const response = await request(url, { redirect: "error" })
      assert.equal(response.status, 200, `${path}: HTTP status`)
      assert.equal(response.url, url, `${path}: redirect or origin changed`)
      const type = response.headers.get("content-type")
      assert.ok(isTarballMediaType(type), `${path}: npm tarball MIME ${JSON.stringify(type)} is not one of ${tarballMediaTypes.join(", ")}`)
      const bytes = Buffer.from(await response.arrayBuffer())
      assert.equal(hash(bytes), record.packages[name].sha256, `${path}: manifest SHA-256`)
      assert.equal(sri(bytes), record.packages[name].integrity, `${path}: manifest SRI`)
      assert.deepEqual(bytes, await readFile(join(publicRoot, "r", fixedVersion, name)), `${path}: built artifact bytes`)
    }
    packageCount += packages.length
  }
  const catalogBytes = await get("/r/catalog.json")
  assert.deepEqual(catalogBytes, await readFile(join(publicRoot, "r/catalog.json")), "Latest catalog: built artifact bytes")
  const latestCatalog = JSON.parse(catalogBytes.toString("utf8"))
  assert.deepEqual({ ...latestCatalog, items: latestCatalog.items.map((item, index) => ({ ...item, install: selectedCatalog.items[index]?.install })) },
    selectedCatalog, "Latest catalog differs from selected fixed version")
  const changelogBytes = await get("/r/changelog.json")
  assert.deepEqual(changelogBytes, await readFile(join(publicRoot, "r/changelog.json")), "Latest changelog: built artifact bytes")
  const changelog = JSON.parse(changelogBytes.toString("utf8"))
  assert.equal(changelog.source, "registry/releases/manifest.json", "Changelog source")
  assert.deepEqual(changelog.releases, Object.entries(manifest.versions).map(([fixedVersion, record]) => ({ version: fixedVersion, ...record.release }))
    .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true })), "Changelog differs from manifest")
  for (const path of ["/r/candidate/button.json", ...Object.keys(manifest.versions).flatMap((fixedVersion) => [`/r/${fixedVersion}/missing-item.json`, `/r/${fixedVersion}/missing-package.tgz`])]) {
    const response = await request(`${baseUrl}${path}`, { redirect: "error" })
    assert.equal(response.status, 404, `${path}: missing item must return HTTP 404`)
  }
  return { version, cli: manifest.cli, items: itemCount, files: fileCount, checkedLatest: latestCount, packages: packageCount }
}

async function isolatedServer(publicRoot) {
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname
    const tarball = /^\/flow-design\/r\/v\d+\.\d+\.\d+\/[a-z0-9][a-z0-9.-]*\.tgz$/.test(pathname)
    if (!pathname.startsWith("/flow-design/") || !(tarball || /^\/flow-design\/r\/[a-z0-9/.-]+\.json$/.test(pathname)) || pathname.includes("..")) {
      response.writeHead(404); response.end(); return
    }
    const file = resolve(publicRoot, pathname.slice("/flow-design/".length))
    if (!file.startsWith(`${resolve(publicRoot)}${sep}`) || extname(file) !== (tarball ? ".tgz" : ".json")) { response.writeHead(404); response.end(); return }
    try {
      const bytes = await readFile(file)
      response.writeHead(200, { "Content-Type": tarball ? "application/octet-stream" : "application/json; charset=utf-8", "Cache-Control": "no-store" })
      response.end(bytes)
    } catch { response.writeHead(404); response.end() }
  })
  await new Promise((done) => server.listen(0, "127.0.0.1", done))
  return server
}

async function run() {
  const mode = process.argv[2]
  if (mode !== "isolated" && mode !== "published") throw new Error("Usage: node scripts/quality/check-release-http.mjs <isolated|published> [site-dist-root]")
  const publicRoot = resolve(process.argv[3] ?? join(root, "site/dist"))
  const manifest = JSON.parse(await readFile(join(root, "registry/releases/manifest.json"), "utf8"))
  let server
  try {
    if (mode === "isolated") server = await isolatedServer(publicRoot)
    const baseUrl = mode === "isolated" ? `http://127.0.0.1:${server.address().port}/flow-design` : official
    const result = await verifyReleaseHttp({ baseUrl, publicRoot, manifest })
    console.log(`${mode} release HTTP passed: ${JSON.stringify(result)} at ${baseUrl}`)
  } finally {
    if (server) await new Promise((done) => server.close(done))
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run()
