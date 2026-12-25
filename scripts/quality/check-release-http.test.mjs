import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { maxRepeatedFiles, repeatingRequest, tarballMediaTypes, verifyDependencies, verifyReleaseHttp } from "./check-release-http.mjs"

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

  // The next version as a candidate: the released versions are checked as before, and the candidate must not be public.
  const candidate = { status: "candidate", files: { "foundation.json": "0".repeat(64) }, packages: { "example-1.0.0.tgz": {} }, release: null }
  const check = (name, record) => verifyReleaseHttp({ baseUrl, publicRoot: root, manifest: { ...two, versions: { ...two.versions, [name]: record } } })
  const released = await verifyReleaseHttp({ baseUrl, publicRoot: root, manifest: two })
  assert.deepEqual(await check("v0.1.2", candidate), { ...released, notPublic: ["v0.1.2"] })
  for (const [path, body] of [["foundation.json", serialized["foundation.json"]], ["example-1.0.0.tgz", Buffer.from("x")]]) {
    responses.set(`${baseUrl}/r/v0.1.2/${path}`, body)
    await assert.rejects(check("v0.1.2", candidate), /a candidate must return HTTP 404/, path)
    responses.delete(`${baseUrl}/r/v0.1.2/${path}`)
  }
  await mkdir(join(root, "r/v0.1.2"))
  await assert.rejects(check("v0.1.2", candidate), /v0\.1\.2 is a candidate and must not be in the built files/)
  await rm(join(root, "r/v0.1.2"), { recursive: true })
  // An earlier or the latest version, a candidate with a release record, and every other status are not accepted.
  await assert.rejects(check("v0.1.0", candidate), /v0\.1\.0 must be released/)
  await assert.rejects(check("v0.1.1", candidate), /v0\.1\.1 must be released/)
  await assert.rejects(check("v0.1.2", { ...candidate, release: {} }), /v0\.1\.2 must be released/)
  await assert.rejects(check("v0.1.2", { ...candidate, status: "draft" }), /v0\.1\.2 must be released/)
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

test("the published check repeats only temporary failures, and accepts the same answers", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "flow-release-http-repeat-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, "r/v0.1.0"), { recursive: true })
  const source = join(process.cwd(), "registry/releases/v0.1.0")
  const names = ["button", "foundation", "support-lib-utils", "third-party-notices", "support-lib-tailwind-merge"].map((name) => `${name}.json`)
  const read = async (name) => JSON.parse(await readFile(join(source, name), "utf8"))
  const only = (value) => ({ ...value, items: value.items.filter((item) => names.includes(`${item.name}.json`)) })
  const catalog = only(await read("catalog.json"))
  const present = catalog.items.map((item) => `${item.name}.json`)
  const files = { "registry.json": Buffer.from(JSON.stringify(only(await read("registry.json")))), "catalog.json": Buffer.from(JSON.stringify(catalog)) }
  for (const name of present) files[name] = await readFile(join(source, name))
  const served = new Map([["/flow-design/r/changelog.json", Buffer.from('{"source":"registry/releases/manifest.json","releases":[{"version":"v0.1.0"}]}')]])
  for (const [name, bytes] of Object.entries(files)) for (const path of [`r/v0.1.0/${name}`, `r/${name}`]) served.set(`/flow-design/${path}`, bytes)
  // Button depends on this archived npm tarball.
  const tarball = "base-ui-react-1.9.0-flow.6036.1.tgz"
  const tarballPath = `/flow-design/r/v0.1.0/${tarball}`
  const released = JSON.parse(await readFile(join(process.cwd(), "registry/releases/manifest.json"), "utf8")).versions["v0.1.0"]
  served.set(tarballPath, await readFile(join(source, tarball)))
  for (const [path, bytes] of served) await writeFile(join(root, path.slice("/flow-design/".length)), bytes)
  const manifest = { latest: "v0.1.0", cli: "4.23.1", versions: { "v0.1.0": { status: "released", files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, digest(bytes)])), packages: { [tarball]: released.packages[tarball] } } } }

  // faults: path -> the answers before the right one; "always" repeats the last of them.
  let faults = {}
  const requests = new Map()
  const server = createServer((request, response) => {
    const count = requests.get(request.url) ?? 0
    requests.set(request.url, count + 1)
    const fault = faults[request.url]
    const answer = fault?.always ?? fault?.once?.[count]
    const json = { "Content-Type": request.url.endsWith(".tgz") ? "application/octet-stream" : "application/json" }
    if (answer === "break") { request.socket.destroy(); return }
    if (answer === "break in the body") { response.writeHead(200, { ...json, "Content-Length": 1000 }); response.write("{"); setTimeout(() => request.socket.destroy(), 20); return }
    if (answer === "redirect") { response.writeHead(302, { Location: "/elsewhere" }); response.end(); return }
    if (answer === "wrong bytes") { response.writeHead(200, json); response.end("{}"); return }
    if (answer === "wrong type") { response.writeHead(200, { "Content-Type": "text/html" }); response.end(served.get(request.url)); return }
    if (answer) { response.writeHead(answer); response.end(); return }
    const bytes = served.get(request.url)
    response.writeHead(bytes ? 200 : 404, json)
    response.end(bytes)
  })
  await new Promise((done) => server.listen(0, "127.0.0.1", done))
  t.after(() => new Promise((done) => server.close(done)))
  const baseUrl = `http://127.0.0.1:${server.address().port}/flow-design`
  const check = async (next, repeat = true) => {
    faults = next
    requests.clear()
    const log = []
    const repeating = repeatingRequest({ pauses: [1, 2, 3], log: (line) => log.push(line) })
    const outcome = await verifyReleaseHttp({ baseUrl, publicRoot: root, manifest, ...(repeat ? { request: repeating.request } : {}) }).then((result) => ({ result }), (error) => ({ error }))
    return { ...outcome, log, summary: repeating.summary() }
  }
  const path = "/flow-design/r/v0.1.0/foundation.json"
  const { result: usual, error: unusual } = await check({})
  assert.ifError(unusual)
  assert.ok(usual.files >= 5, "the fixture has more files than the limit")
  assert.deepEqual((await check({})).log, [])

  for (const [answer, text] of [[408, "HTTP 408"], [502, "HTTP 502"], [503, "HTTP 503"], [504, "HTTP 504"], ["break", "connection failed ("], ["break in the body", "connection failed ("]]) {
    const { result, log, summary } = await check({ [path]: { once: [answer] } })
    assert.deepEqual(result, usual, String(answer))
    assert.equal(log.length, 1, String(answer))
    assert.ok(log[0].startsWith(`temporary failure: ${path}: ${text}`) && log[0].endsWith("attempt 1 of 4"), log[0])
    assert.equal(summary, "repeated requests: 1 for 1 files")
    assert.equal(requests.get(path), 2)
  }
  const last = await check({ [path]: { once: [503, 502, 503] } })
  assert.deepEqual(last.result, usual)
  assert.equal(last.summary, "repeated requests: 3 for 1 files")
  assert.deepEqual((await check({ [tarballPath]: { once: [503] } })).result, usual)
  assert.match((await check({ [tarballPath]: { once: [503, "wrong bytes"] } })).error.message, /manifest SHA-256/)
  // A path that must be missing is checked in the same way.
  assert.deepEqual((await check({ "/flow-design/r/candidate/button.json": { once: [503] } })).result, usual)

  // The file still fails after the last attempt.
  const always = await check({ [path]: { always: 503 } })
  assert.match(always.error.message, /foundation\.json: HTTP status/)
  assert.equal(requests.get(path), 4)
  assert.equal(always.log.length, 4)
  const timeouts = await check({ [path]: { always: 408 } })
  assert.match(timeouts.error.message, /foundation\.json: HTTP status/)
  assert.equal(requests.get(path), 4)
  assert.deepEqual(timeouts.log, [1, 2, 3, 4].map((attempt) => `temporary failure: ${path}: HTTP 408, attempt ${attempt} of 4`))
  assert.ok((await check({ [path]: { always: "break" } })).error)
  assert.equal(requests.get(path), 4)
  // HTTP 408 is not accepted for a path that must answer 404: it is repeated, and only a 404 passes.
  const missing = "/flow-design/r/candidate/button.json"
  assert.match((await check({ [missing]: { always: 408 } })).error.message, /candidate\/button\.json: missing item must return HTTP 404/)
  assert.equal(requests.get(missing), 4)
  assert.deepEqual((await check({ [missing]: { once: [408] } })).result, usual)

  // Many files: the check stops at the first file above the limit.
  const failing = (count) => Object.fromEntries([...served.keys()].slice(0, count).map((name) => [name, { once: [503] }]))
  assert.deepEqual((await check(failing(maxRepeatedFiles))).result, usual)
  const many = await check(failing(served.size))
  assert.match(many.error.message, /more than 3 files needed a repeated request/)
  assert.equal(many.summary, "repeated requests: 3 for 4 files")

  // Everything else fails at once, also when the next answer would be right, and also as the answer to a repeat.
  for (const [answer, message] of [[404, /HTTP status/], [400, /HTTP status/], [403, /HTTP status/], [410, /HTTP status/], [500, /HTTP status/], [429, /HTTP status/], ["redirect", /fetch failed|redirect/], ["wrong bytes", /manifest SHA-256/], ["wrong type", /JSON MIME/]]) {
    const { error, log } = await check({ [path]: { once: [answer] } })
    assert.match(error?.message ?? "passed", message, String(answer))
    assert.equal(requests.get(path), 1, String(answer))
    assert.deepEqual(log, [], String(answer))
    assert.match((await check({ [path]: { once: [503, answer] } })).error?.message ?? "passed", message, `503, then ${answer}`)
    assert.equal(requests.get(path), 2, `503, then ${answer}`)
    assert.match((await check({ [path]: { once: [408, answer] } })).error?.message ?? "passed", message, `408, then ${answer}`)
    assert.equal(requests.get(path), 2, `408, then ${answer}`)
  }

  // Without repeatingRequest (the isolated mode), one temporary failure fails the check.
  assert.match((await check({ [path]: { once: [503] } }, false)).error.message, /HTTP status/)
  assert.equal(requests.get(path), 1)
})
