import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { verifyDependencies, verifyReleaseHttp } from "./check-release-http.mjs"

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
  const source = join(process.cwd(), "registry/dist/r")
  const catalog = JSON.parse(await readFile(join(source, "catalog.json"), "utf8"))
  catalog.items = catalog.items.filter((item) => item.name === "foundation")
  const registry = JSON.parse(await readFile(join(source, "candidate/registry.json"), "utf8"))
  registry.items = registry.items.filter((item) => item.name === "foundation")
  const serialized = {
    "foundation.json": await readFile(join(source, "candidate/foundation.json")),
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
    const bytes = name === "catalog.json" ? serialized[name] : Buffer.from('{"releases":[]}\n')
    await writeFile(join(root, "r", name), bytes)
    responses.set(`${baseUrl}/r/${name}`, bytes)
  }
  const manifest = { latest: "v0.1.0", cli: "4.23.1", versions: { "v0.1.0": { status: "released", files: Object.fromEntries(Object.entries(serialized).map(([name, bytes]) => [name, digest(bytes)])) } } }
  assert.deepEqual(await verifyReleaseHttp({ baseUrl, publicRoot: root, manifest }), { version: "v0.1.0", cli: "4.23.1", items: 1, files: 3, checkedLatest: 2 })
  const latest = `${baseUrl}/r/foundation.json`
  responses.set(latest, Buffer.from("{}"))
  await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest }), /latest differs/)
  responses.set(latest, serialized["foundation.json"])
  const altered = { ...manifest, versions: { "v0.1.0": { ...manifest.versions["v0.1.0"], files: { ...manifest.versions["v0.1.0"].files, "foundation.json": "0".repeat(64) } } } }
  await assert.rejects(verifyReleaseHttp({ baseUrl, publicRoot: root, manifest: altered }), /manifest SHA-256/)
})

test("dependencies must resolve to the same fixed version and a known item", () => {
  const files = new Map([["button.json", { registryDependencies: ["https://issei51.github.io/flow-design/r/v0.1.0/foundation.json"] }]])
  verifyDependencies(files, new Set(["foundation", "button"]))
  files.get("button.json").registryDependencies = ["https://issei51.github.io/flow-design/r/foundation.json"]
  assert.throws(() => verifyDependencies(files, new Set(["foundation", "button"])), /not pinned/)
  files.get("button.json").registryDependencies = ["https://issei51.github.io/flow-design/r/v0.1.0/unknown.json"]
  assert.throws(() => verifyDependencies(files, new Set(["foundation", "button"])), /absent from catalog/)
})
