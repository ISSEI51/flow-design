/**
 * Build or verify the vendored @base-ui/react 1.9.0 package with the upstream #6036 change.
 *
 *   node scripts/deps/base-ui-react-6036.mjs verify [--upstream <npm tarball>]
 *   node scripts/deps/base-ui-react-6036.mjs build --upstream <npm tarball>
 *
 * The input is the published npm tarball of @base-ui/react 1.9.0, checked against its npm SRI.
 * The change is mui/base-ui#6036 (merge commit bd3f1494): in the modal focus guards of
 * FloatingFocusManager, the rAF-deferred `enqueueFocus(...)` becomes a synchronous `?.focus()`.
 * It is applied to the two distributed files (ESM .mjs and CJS .js). Every other tar entry,
 * header field, and byte is copied unchanged, so the uncompressed tar is reproducible on any
 * platform. The committed .tgz is the canonical artifact; `verify` proves that its tar bytes are
 * identical to a rebuild from the npm tarball and that package.json, package-lock.json, and the
 * installed copy use exactly that artifact.
 */
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { crc32, deflateRawSync, gunzipSync } from "node:zlib"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const vendor = "vendor/base-ui-react"
const file = "base-ui-react-1.9.0-flow.6036.1.tgz"
const spec = `file:${vendor}/${file}`
const upstream = {
  name: "@base-ui/react",
  version: "1.9.0",
  tarball: "https://registry.npmjs.org/@base-ui/react/-/react-1.9.0.tgz",
  integrity: "sha512-S8CSYosASBKtpL8SWUfS78rFElfLijiCgA7oHOK22jCJ95FULsYyKwBNFOgudt0RA+/7yNc7F81bOvQnRgbBiQ==",
}
const change = {
  source: "https://github.com/mui/base-ui/pull/6036",
  commit: "bd3f1494d0e5f66a4775c166eb3c2cf016a77556",
  upstreamFile: "packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx",
}
const indent = " ".repeat(10)
const comment = `${indent}// enqueueFocus returns a rAF-cancel function we don't need here.\n`
const edits = new Map([
  ["package/floating-ui-react/components/FloatingFocusManager.mjs", [
    [`${comment}${indent}void enqueueFocus(els[els.length - 1]);\n`, `${indent}els[els.length - 1]?.focus();\n`],
    [`${comment}${indent}void enqueueFocus(getTabbableContent()[0]);\n`, `${indent}getTabbableContent()[0]?.focus();\n`],
  ]],
  ["package/floating-ui-react/components/FloatingFocusManager.js", [
    [`${comment}${indent}void (0, _enqueueFocus.enqueueFocus)(els[els.length - 1]);\n`, `${indent}els[els.length - 1]?.focus();\n`],
    [`${comment}${indent}void (0, _enqueueFocus.enqueueFocus)(getTabbableContent()[0]);\n`, `${indent}getTabbableContent()[0]?.focus();\n`],
  ]],
])

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const sri = (bytes) => `sha512-${createHash("sha512").update(bytes).digest("base64")}`
const text = (header, offset, length) => header.subarray(offset, offset + length).toString("latin1").replace(/\0.*$/s, "")

/** Parse an npm ustar archive of regular files. */
function entries(tar) {
  const list = []
  let offset = 0
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    const name = text(header, 0, 100)
    const prefix = text(header, 345, 155)
    const path = prefix ? `${prefix}/${name}` : name
    const type = header[156] === 0 ? "0" : String.fromCharCode(header[156])
    assert.equal(type, "0", `Unexpected tar entry type ${type}: ${path}`)
    assert.ok(path.startsWith("package/") && !path.split("/").includes(".."), `Unsafe tar path: ${path}`)
    const size = parseInt(text(header, 124, 12), 8)
    list.push({ path, header, body: tar.subarray(offset + 512, offset + 512 + size) })
    offset += 512 + size + ((512 - (size % 512)) % 512)
  }
  assert.ok(tar.subarray(offset).every((byte) => byte === 0), "Trailing tar bytes are not zero")
  return { list, length: tar.length }
}

/** Apply the #6036 edits; return the rebuilt tar and the before/after hashes of the edited files. */
export function rebuild(upstreamTgz) {
  assert.equal(sri(upstreamTgz), upstream.integrity, "Upstream tarball differs from npm @base-ui/react@1.9.0")
  const source = gunzipSync(upstreamTgz)
  const { list, length } = entries(source)
  const parts = []
  const changed = {}
  for (const entry of list) {
    let body = entry.body
    const header = Buffer.from(entry.header)
    const replacements = edits.get(entry.path)
    if (replacements) {
      let content = body.toString("utf8")
      for (const [from, to] of replacements) {
        const count = content.split(from).length - 1
        assert.equal(count, 1, `${entry.path}: expected one occurrence of ${JSON.stringify(from)}, found ${count}`)
        content = content.replace(from, to)
      }
      const after = Buffer.from(content, "utf8")
      changed[entry.path] = { before: sha256(body), after: sha256(after) }
      body = after
      header.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124, 12, "latin1")
      header.fill(0x20, 148, 156)
      let sum = 0
      for (const byte of header) sum += byte
      header.write(`${sum.toString(8).padStart(7, "0")}\0`, 148, 8, "latin1")
    }
    parts.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512))
  }
  assert.deepEqual(Object.keys(changed).sort(), [...edits.keys()].sort(), "Not every edited file was found")
  const used = parts.reduce((total, part) => total + part.length, 0)
  const tar = Buffer.concat([...parts, Buffer.alloc(length - used)])
  return { source, tar, list, changed }
}

/** gzip with a fixed header (no name, mtime 0, OS unknown) so only the deflate stream depends on zlib. */
function gzip(tar) {
  const head = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0x00, 0xff])
  const tail = Buffer.alloc(8)
  tail.writeUInt32LE(crc32(tar) >>> 0, 0)
  tail.writeUInt32LE(tar.length % 2 ** 32, 4)
  return Buffer.concat([head, deflateRawSync(tar, { level: 9 }), tail])
}

async function readUpstream(path) {
  if (path) return readFileSync(resolve(path))
  const response = await fetch(upstream.tarball)
  assert.equal(response.status, 200, `${upstream.tarball}: HTTP ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

function sourceDiff(source, rebuilt) {
  const dir = mkdtempSync(join(tmpdir(), "flow-base-ui-6036-"))
  try {
    const sections = []
    for (const path of [...edits.keys()].sort()) {
      const before = join(dir, "before")
      const after = join(dir, "after")
      writeFileSync(before, entries(source).list.find((entry) => entry.path === path).body)
      writeFileSync(after, entries(rebuilt).list.find((entry) => entry.path === path).body)
      try {
        execFileSync("diff", ["-u", "--label", `a/${path}`, "--label", `b/${path}`, before, after], { encoding: "utf8" })
        throw new Error(`${path}: no difference`)
      } catch (error) {
        if (error.status !== 1) throw error
        sections.push(error.stdout)
      }
    }
    return sections.join("")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function build(upstreamPath) {
  const upstreamTgz = await readUpstream(upstreamPath)
  const { source, tar, list, changed } = rebuild(upstreamTgz)
  const tgz = gzip(tar)
  const license = list.find((entry) => entry.path === "package/LICENSE")
  const provenance = {
    package: upstream.name,
    version: upstream.version,
    file,
    upstream: { ...upstream, sha256: sha256(upstreamTgz), tarSha256: sha256(source), entries: list.length, license: "MIT", licenseSha256: sha256(license.body) },
    change: { ...change, files: changed, diff: "6036-dist.diff" },
    output: { tarSha256: sha256(tar), entries: list.length, sha256: sha256(tgz), integrity: sri(tgz) },
    builder: "scripts/deps/base-ui-react-6036.mjs",
  }
  writeFileSync(join(root, vendor, file), tgz)
  writeFileSync(join(root, vendor, "6036-dist.diff"), sourceDiff(source, tar))
  writeFileSync(join(root, vendor, "provenance.json"), `${JSON.stringify(provenance, null, 2)}\n`)
  console.log(`Built ${vendor}/${file}: ${JSON.stringify(provenance.output)}`)
}

async function verify(upstreamPath) {
  const provenance = JSON.parse(readFileSync(join(root, vendor, "provenance.json"), "utf8"))
  assert.equal(provenance.file, file)
  assert.deepEqual({ ...provenance.change, files: undefined, diff: undefined }, { ...change, files: undefined, diff: undefined }, "Recorded upstream change differs")
  const upstreamTgz = await readUpstream(upstreamPath)
  assert.equal(sha256(upstreamTgz), provenance.upstream.sha256, "Upstream tarball SHA-256 differs from provenance")
  const { source, tar, list, changed } = rebuild(upstreamTgz)
  assert.equal(sha256(source), provenance.upstream.tarSha256, "Upstream tar SHA-256 differs from provenance")
  assert.deepEqual(changed, provenance.change.files, "Edited file hashes differ from provenance")
  assert.equal(sha256(tar), provenance.output.tarSha256, "Rebuilt tar differs from provenance")

  const committed = readFileSync(join(root, vendor, file))
  assert.equal(sha256(committed), provenance.output.sha256, "Committed tarball SHA-256 differs from provenance")
  assert.equal(sri(committed), provenance.output.integrity, "Committed tarball SRI differs from provenance")
  const committedTar = gunzipSync(committed)
  assert.ok(committedTar.equals(tar), "Committed tarball content differs from the rebuild from npm")
  const original = new Map(list.map((entry) => [entry.path, entry]))
  const shipped = entries(committedTar).list
  assert.deepEqual(shipped.map((entry) => entry.path), list.map((entry) => entry.path), "Committed tar entry order differs from npm")
  const differing = shipped.filter((entry) => {
    const before = original.get(entry.path)
    return !before.body.equals(entry.body) || !before.header.subarray(0, 124).equals(entry.header.subarray(0, 124)) || !before.header.subarray(136, 148).equals(entry.header.subarray(136, 148)) || !before.header.subarray(156).equals(entry.header.subarray(156))
  }).map((entry) => entry.path)
  assert.deepEqual(differing.sort(), [...edits.keys()].sort(), "Files other than the two FloatingFocusManager builds changed")
  assert.equal(readFileSync(join(root, vendor, "6036-dist.diff"), "utf8"), sourceDiff(source, tar), "Recorded diff differs from the rebuild")

  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
  assert.equal(pkg.dependencies[upstream.name], spec, "package.json does not use the vendored tarball")
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"))
  assert.equal(lock.packages[""].dependencies[upstream.name], spec, "package-lock root does not use the vendored tarball")
  const locked = lock.packages[`node_modules/${upstream.name}`]
  assert.deepEqual([locked?.version, locked?.resolved, locked?.integrity], [upstream.version, spec, provenance.output.integrity], "package-lock entry differs from the vendored tarball")
  assert.deepEqual(Object.keys(lock.packages).filter((path) => path.endsWith(`node_modules/${upstream.name}`)), [`node_modules/${upstream.name}`], "More than one @base-ui/react is locked")
  let installed = "not installed"
  try {
    for (const [path, hashes] of Object.entries(provenance.change.files)) {
      const bytes = readFileSync(join(root, "node_modules", upstream.name, path.slice("package/".length)))
      assert.equal(sha256(bytes), hashes.after, `Installed ${path} is not the patched build`)
    }
    installed = "patched"
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }
  console.log(`Verified ${vendor}/${file}: npm ${upstream.name}@${upstream.version} + #6036 (${change.commit.slice(0, 8)}), tar ${provenance.output.tarSha256}, ${provenance.output.integrity}, 2 files changed of ${list.length}; installed copy ${installed}`)
}

const [command, flag, value] = process.argv.slice(2)
const upstreamPath = flag === "--upstream" ? value : undefined
if (command === "build" && upstreamPath) await build(upstreamPath)
else if (command === "verify") await verify(upstreamPath)
else throw new Error("Usage: node scripts/deps/base-ui-react-6036.mjs <verify [--upstream <tgz>] | build --upstream <tgz>>")
