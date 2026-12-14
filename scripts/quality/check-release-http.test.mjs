import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { tarballMediaTypes, verifyDependencies, verifyReleaseHttp } from "./check-release-http.mjs"

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex")

test("isolated release HTTP requires fixed hashes, identical latest, JSON MIME and real 404", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "flow-release-http-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const versionRoot = join(root, "r/v0.1.0")
  await mkdir(versionRoot, { recursive: true })
  const responses = new Map()
  const server = createServer((request, response) => {
    const bytes = responses.get(`http://127.0.0.1:${server.address().port}${request.url}`)
    if (!bytes) { response.writeHead(404); response.end(); return }
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" })
    response.end(bytes)
  })
  await new Promise((done) => server.listen(0, "127.0.0.1", done))
  t.after(() => new Promise((done) => server.close(done)))
  const baseUrl = `http://127.0.0.1:${server.address().port}/flow-design`
  // Keep this historical release fixture independent of the current candidate's version.
  const source = join(process.cwd(), "registry/releases/v0.1.0")
  const catalog = JSON.parse(await readFile(join(source, "catalog.json"), "utf8"))
  catalog.items = catalog.items.filter((item) => item.name === "foundation")
  const registry = JSON.parse(await readFile(join(source, "registry.json"), "utf8"))
  registry.items = registry.items.filter((item) => item.name === "foundation")
  const serialized = {
    "foundation.json": await readFile(join(source, "foundation.json")),
    "registry.json": Buffer.from(`${JSON.stringify(registry, null, 2)}\n`),
    "catalog.json": Buffer.from(`${JSON.stringify(catalog, null, 2)}\n`),
  }
  for (const [name, bytes] of Object.entries(serialized)) {
    await writeFile(join(versionRoot, name), bytes)
    responses.set(`${baseUrl}/r/v0.1.0/${name}`, bytes)
    if (name !== "catalog.json") {
      await writeFile(join(root, "r", name), bytes)
      responses.set(`${baseUrl}/r/${name}`, bytes)
    }
  }
  for (const name of ["catalog.json", "changelog.json"]) {
    const bytes = name === "catalog.json" ? serialized[name] : Buffer.from('{"source":"registry/releases/manifest.json","releases":[{"version":"v0.1.0"}]}\n')
    await writeFile(join(root, "r", name), bytes)
    responses.set(`${baseUrl}/r/${name}`, bytes)
  }
  const manifest = { latest: "v0.1.0", cli: "4.23.1", versions: { "v0.1.0": { status: "released", files: Object.fromEntries(Object.entries(serialized).map(([name, bytes]) => [name, digest(bytes)])) } } }
  assert.deepEqual(await verifyReleaseHttp({ baseUrl, publicRoot: root, manifest }), { version: "v0.1.0", cli: "4.23.1", items: 1, files: 3, checkedLatest: 2, packages: 0 })
  const latest = `${baseUrl}/r/foundation.json`
  responses.set(latest, Buffer.from("{}"))
  await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest }), /latest differs/)
  responses.set(latest, serialized["foundation.json"])
  const altered = { ...manifest, versions: { "v0.1.0": { ...manifest.versions["v0.1.0"], files: { ...manifest.versions["v0.1.0"].files, "foundation.json": "0".repeat(64) } } } }
  await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest: altered }), /manifest SHA-256/)

  const nextRoot = join(root, "r/v0.1.1")
  await mkdir(nextRoot)
  const nextFiles = { ...serialized, "catalog.json": Buffer.from(`${JSON.stringify({ ...catalog, version: "v0.1.1" }, null, 2)}\n`) }
  for (const [name, bytes] of Object.entries(nextFiles)) {
    await writeFile(join(nextRoot, name), bytes)
    responses.set(`${baseUrl}/r/v0.1.1/${name}`, bytes)
    if (name !== "catalog.json") {
      await writeFile(join(root, "r", name), bytes)
      responses.set(`${baseUrl}/r/${name}`, bytes)
    }
  }
  await writeFile(join(root, "r/catalog.json"), nextFiles["catalog.json"])
  responses.set(`${baseUrl}/r/catalog.json`, nextFiles["catalog.json"])
  const two = { ...manifest, latest: "v0.1.1", versions: { ...manifest.versions,
    "v0.1.1": { status: "released", files: Object.fromEntries(Object.entries(nextFiles).map(([name, bytes]) => [name, digest(bytes)])) } } }
  const changelog = Buffer.from('{"source":"registry/releases/manifest.json","releases":[{"version":"v0.1.1"},{"version":"v0.1.0"}]}\n')
  await writeFile(join(root, "r/changelog.json"), changelog)
  responses.set(`${baseUrl}/r/changelog.json`, changelog)
  assert.equal((await verifyReleaseHttp({ baseUrl, publicRoot: root, manifest: two })).files, 6)
  responses.set(`${baseUrl}/r/v0.1.0/foundation.json`, Buffer.from("{}"))
  await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest: two }), /manifest SHA-256/)
})

test("dependencies must resolve to the same fixed version and a known item", () => {
  const files = new Map([["button.json", { registryDependencies: ["https://issei51.github.io/flow-design/r/v0.1.0/foundation.json"] }]])
  verifyDependencies(files, new Set(["foundation", "button"]))
  files.get("button.json").registryDependencies = ["https://issei51.github.io/flow-design/r/foundation.json"]
  assert.throws(() => verifyDependencies(files, new Set(["foundation", "button"])), /not pinned/)
  files.get("button.json").registryDependencies = ["https://issei51.github.io/flow-design/r/v0.1.0/unknown.json"]
  assert.throws(() => verifyDependencies(files, new Set(["foundation", "button"])), /absent from catalog/)
})

test("an archived npm tarball must be served once, without redirect, with an allowed tarball MIME, with the manifest bytes", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "flow-release-http-package-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const versionRoot = join(root, "r/v0.1.0")
  await mkdir(versionRoot, { recursive: true })
  const responses = new Map()
  const types = new Map()
  const redirects = new Set()
  const server = createServer((request, response) => {
    const url = `http://127.0.0.1:${server.address().port}${request.url}`
    if (redirects.has(url)) { response.writeHead(302, { Location: `${url}?moved` }); response.end(); return }
    const bytes = responses.get(url)
    if (!bytes) { response.writeHead(404); response.end(); return }
    // A null type sends no Content-Type header; an array sends the header once per value.
    const type = types.has(url) ? types.get(url) : "application/json; charset=utf-8"
    response.writeHead(200, type === null ? {} : { "Content-Type": type })
    response.end(bytes)
  })
  await new Promise((done) => server.listen(0, "127.0.0.1", done))
  t.after(() => new Promise((done) => server.close(done)))
  const baseUrl = `http://127.0.0.1:${server.address().port}/flow-design`
  const tarball = "fake-pkg-1.0.0-flow.1.tgz"
  const tarballBytes = Buffer.from("fake tarball bytes\n")
  const dependency = `fake-pkg@https://issei51.github.io/flow-design/r/v0.1.0/${tarball}`
  const source = join(process.cwd(), "registry/releases/v0.1.0")
  const catalog = JSON.parse(await readFile(join(source, "catalog.json"), "utf8"))
  catalog.items = catalog.items.filter((item) => item.name === "foundation")
  const registry = JSON.parse(await readFile(join(source, "registry.json"), "utf8"))
  registry.items = registry.items.filter((item) => item.name === "foundation").map((item) => ({ ...item, dependencies: [dependency] }))
  const foundation = { ...JSON.parse(await readFile(join(source, "foundation.json"), "utf8")), dependencies: [dependency] }
  const serialized = {
    "foundation.json": Buffer.from(`${JSON.stringify(foundation, null, 2)}\n`),
    "registry.json": Buffer.from(`${JSON.stringify(registry, null, 2)}\n`),
    "catalog.json": Buffer.from(`${JSON.stringify(catalog, null, 2)}\n`),
  }
  for (const [name, bytes] of Object.entries(serialized)) {
    await writeFile(join(versionRoot, name), bytes)
    responses.set(`${baseUrl}/r/v0.1.0/${name}`, bytes)
    if (name !== "catalog.json") {
      await writeFile(join(root, "r", name), bytes)
      responses.set(`${baseUrl}/r/${name}`, bytes)
    }
  }
  for (const name of ["catalog.json", "changelog.json"]) {
    const bytes = name === "catalog.json" ? serialized[name] : Buffer.from('{"source":"registry/releases/manifest.json","releases":[{"version":"v0.1.0"}]}\n')
    await writeFile(join(root, "r", name), bytes)
    responses.set(`${baseUrl}/r/${name}`, bytes)
  }
  const tarballUrl = `${baseUrl}/r/v0.1.0/${tarball}`
  await writeFile(join(versionRoot, tarball), tarballBytes)
  responses.set(tarballUrl, tarballBytes)
  types.set(tarballUrl, "application/octet-stream")
  const packageRecord = { sha256: digest(tarballBytes), integrity: `sha512-${createHash("sha512").update(tarballBytes).digest("base64")}` }
  const manifest = { latest: "v0.1.0", cli: "4.23.1", versions: { "v0.1.0": { status: "released", files: Object.fromEntries(Object.entries(serialized).map(([name, bytes]) => [name, digest(bytes)])), packages: { [tarball]: packageRecord } } } }
  assert.deepEqual(await verifyReleaseHttp({ baseUrl, publicRoot: root, manifest }), { version: "v0.1.0", cli: "4.23.1", items: 1, files: 3, checkedLatest: 2, packages: 1 })

  responses.set(tarballUrl, Buffer.from("fake tarball bytez\n"))
  await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest }), /manifest SHA-256/)
  responses.set(tarballUrl, tarballBytes)
  types.set(tarballUrl, "text/html; charset=utf-8")
  await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest }), /npm tarball MIME/)
  // Accepted: gzip, its legacy alias, gzip-compressed tar, and generic binary, in any letter case.
  for (const type of [...tarballMediaTypes, "Application/GZIP", "APPLICATION/OCTET-STREAM"]) {
    types.set(tarballUrl, type)
    assert.equal((await verifyReleaseHttp({ baseUrl, publicRoot: root, manifest })).packages, 1, type)
  }
  // Rejected: XML, JSON, HTML, text, plain tar, near-miss names, parameters, a repeated header, and an empty or missing header.
  for (const type of [
    "application/xml", "text/xml", "application/rss+xml", "application/json", "application/vnd.npm.install-v1+json", "text/html",
    "text/plain", "application/x-tar", "application/gzipx", "application/x-gzip-compressed", "application/", "gzip",
    "application/gzip; charset=utf-8", "application/octet-stream;", ["application/octet-stream", "text/html"], ["application/gzip", "application/gzip"], "", null,
  ]) {
    types.set(tarballUrl, type)
    await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest }), /npm tarball MIME/, JSON.stringify(type))
  }
  types.set(tarballUrl, "application/octet-stream")
  redirects.add(tarballUrl)
  await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest }), /fetch failed|redirect/)
  redirects.delete(tarballUrl)
  responses.delete(tarballUrl)
  await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest }), /HTTP status/)
  responses.set(tarballUrl, tarballBytes)
  const unreferenced = { ...manifest, versions: { "v0.1.0": { ...manifest.versions["v0.1.0"], packages: { ...manifest.versions["v0.1.0"].packages, "extra-1.0.0.tgz": packageRecord } } } }
  await writeFile(join(versionRoot, "extra-1.0.0.tgz"), tarballBytes)
  await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest: unreferenced }), /archived npm tarballs differ/)
  await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest }), /npm tarballs differ from manifest/)
  await rm(join(versionRoot, "extra-1.0.0.tgz"))
  assert.equal((await verifyReleaseHttp({ baseUrl, publicRoot: root, manifest })).packages, 1)
})
