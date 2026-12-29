import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const version = "v0.3.0"
const scripts = ["archive.mjs", "publish-artifacts.mjs", "release-notes.mjs", "validate-artifact-set.mjs"]
const fixtureDir = join(root, "registry/dist/r/candidate")

function run(dir, script, ...args) {
  return spawnSync(process.execPath, [join(dir, "scripts/registry", script), ...args], { cwd: dir, encoding: "utf8" })
}

function hash(bytes) { return createHash("sha256").update(bytes).digest("hex") }
async function json(path) { return JSON.parse(await readFile(path, "utf8")) }
async function writeJson(path, value) { await writeFile(path, `${JSON.stringify(value, null, 2)}\n`) }

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "flow-registry-integrity-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const scriptDir = join(dir, "scripts/registry")
  const candidateDir = join(dir, "registry/dist/r/candidate")
  await mkdir(scriptDir, { recursive: true })
  await mkdir(candidateDir, { recursive: true })
  await mkdir(join(dir, "registry/releases"), { recursive: true })
  await mkdir(join(dir, "registry/metadata"), { recursive: true })
  await symlink(join(root, "node_modules"), join(dir, "node_modules"), "dir")
  for (const script of scripts) await cp(join(root, "scripts/registry", script), join(scriptDir, script))
  const catalog = await json(join(root, "registry/metadata/catalog.json"))
  catalog.version = version
  catalog.items = catalog.items.filter((item) => item.name === "foundation")
  const index = await json(join(fixtureDir, "registry.json"))
  index.items = index.items.filter((item) => item.name === "foundation")
  await writeJson(join(dir, "registry/dist/r/catalog.json"), catalog)
  await writeJson(join(dir, "registry/metadata/catalog.json"), catalog)
  await writeJson(join(candidateDir, "registry.json"), index)
  await cp(join(fixtureDir, "foundation.json"), join(candidateDir, "foundation.json"))
  await writeJson(join(dir, "registry/releases/manifest.json"), { latest: null, cli: null, versions: {} })
  return { dir, candidateDir, catalog, index }
}

async function releasedFixture(t) {
  const value = await fixture(t)
  const archive = run(value.dir, "archive.mjs", version)
  assert.equal(archive.status, 0, archive.stderr)
  const manifestPath = join(value.dir, "registry/releases/manifest.json")
  const manifest = await json(manifestPath)
  manifest.latest = version
  manifest.cli = "4.23.0"
  const empty = { ja: [], en: [] }
  manifest.versions[version].status = "released"
  manifest.versions[version].release = {
    date: "2026-12-03", affectedItems: ["foundation"],
    added: empty, improved: empty, fixed: empty, breaking: empty, migration: empty, security: empty,
  }
  await writeJson(manifestPath, manifest)
  const output = join(value.dir, "site/dist")
  const publish = run(value.dir, "publish-artifacts.mjs", output)
  assert.equal(publish.status, 0, publish.stderr)
  const publicFile = join(output, "r/foundation.json")
  const original = await readFile(publicFile)
  return { ...value, manifest, manifestPath, output, publicFile, original, archiveDir: join(value.dir, "registry/releases", version) }
}

test("archive accepts a complete candidate and preserves artifacts on invalid item sets", async (t) => {
  const valid = await fixture(t)
  assert.equal(run(valid.dir, "archive.mjs", version).status, 0)
  assert.deepEqual((await readdir(join(valid.dir, "registry/releases", version))).sort(), ["catalog.json", "foundation.json", "registry.json"])

  for (const corruption of ["missing", "unexpected", "catalog", "index", "item-name"]) {
    await t.test(corruption, async (inner) => {
      const value = await fixture(inner)
      const file = join(value.candidateDir, "foundation.json")
      if (corruption === "missing") await rm(file)
      if (corruption === "unexpected") {
        await cp(file, join(value.candidateDir, "bogus.json"))
        await rm(file)
      }
      if (corruption === "catalog") {
        value.catalog.items[0].name = "renamed"
        await writeJson(join(value.dir, "registry/dist/r/catalog.json"), value.catalog)
      }
      if (corruption === "index") {
        value.index.items[0].name = "renamed"
        await writeJson(join(value.candidateDir, "registry.json"), value.index)
      }
      if (corruption === "item-name") {
        const item = await json(file)
        item.name = "renamed"
        await writeJson(file, item)
      }
      const before = await readFile(join(value.dir, "registry/releases/manifest.json"))
      const result = run(value.dir, "archive.mjs", version)
      assert.notEqual(result.status, 0)
      assert.deepEqual(await readFile(join(value.dir, "registry/releases/manifest.json")), before)
      assert.deepEqual(await readdir(join(value.dir, "registry/releases")), ["manifest.json"])
    })
  }
})

test("publish retains existing output on invalid archived item sets", async (t) => {
  for (const corruption of ["missing", "unexpected", "catalog", "index", "item-name"]) {
    await t.test(corruption, async (inner) => {
      const value = await releasedFixture(inner)
      const file = join(value.archiveDir, "foundation.json")
      if (corruption === "missing") {
        await rm(file)
        delete value.manifest.versions[version].files["foundation.json"]
      }
      if (corruption === "unexpected") {
        const bytes = await readFile(file)
        await rm(file)
        await writeFile(join(value.archiveDir, "bogus.json"), bytes)
        delete value.manifest.versions[version].files["foundation.json"]
        value.manifest.versions[version].files["bogus.json"] = hash(bytes)
      }
      if (corruption === "catalog") {
        const path = join(value.archiveDir, "catalog.json")
        const catalog = await json(path)
        catalog.items[0].name = "renamed"
        await writeJson(path, catalog)
        value.manifest.versions[version].files["catalog.json"] = hash(await readFile(path))
      }
      if (corruption === "index") {
        const path = join(value.archiveDir, "registry.json")
        const index = await json(path)
        index.items[0].name = "renamed"
        await writeJson(path, index)
        value.manifest.versions[version].files["registry.json"] = hash(await readFile(path))
      }
      if (corruption === "item-name") {
        const item = await json(file)
        item.name = "renamed"
        await writeJson(file, item)
        value.manifest.versions[version].files["foundation.json"] = hash(await readFile(file))
      }
      await writeJson(value.manifestPath, value.manifest)
      const result = run(value.dir, "publish-artifacts.mjs", value.output)
      assert.notEqual(result.status, 0)
      assert.deepEqual(await readFile(value.publicFile), value.original)
      assert.deepEqual((await readdir(join(value.output, "r"))).sort(), ["catalog.json", "changelog.json", "foundation.json", "registry.json", version])
    })
  }
})

// npm tarballs referenced by fixed Registry URL: archive copies the vendored bytes, publish keeps the exact set.
const tarballName = "fake-pkg-1.0.0-flow.1.tgz"
const tarballUrl = `https://issei51.github.io/flow-design/r/${version}/${tarballName}`
const sri = (bytes) => `sha512-${createHash("sha512").update(bytes).digest("base64")}`

async function packageFixture(t, { lockIntegrity, dependency = `fake-pkg@${tarballUrl}`, dependencies = [dependency] } = {}) {
  const value = await fixture(t)
  const bytes = Buffer.from("fake tarball bytes\n")
  await mkdir(join(value.dir, "vendor/fake"), { recursive: true })
  await writeFile(join(value.dir, "vendor/fake", tarballName), bytes)
  await writeJson(join(value.dir, "package-lock.json"), { lockfileVersion: 3, packages: {
    "": { dependencies: { "fake-pkg": `file:vendor/fake/${tarballName}` } },
    "node_modules/fake-pkg": { version: "1.0.0", resolved: `file:vendor/fake/${tarballName}`, integrity: lockIntegrity ?? sri(bytes) },
  } })
  const itemPath = join(value.candidateDir, "foundation.json")
  const item = await json(itemPath)
  item.dependencies = dependencies
  await writeJson(itemPath, item)
  value.index.items[0].dependencies = dependencies
  await writeJson(join(value.candidateDir, "registry.json"), value.index)
  return { ...value, bytes }
}

test("archive copies a referenced vendored npm tarball and rejects unverifiable references", async (t) => {
  const valid = await packageFixture(t)
  const result = run(valid.dir, "archive.mjs", version)
  assert.equal(result.status, 0, result.stderr)
  const archived = await readFile(join(valid.dir, "registry/releases", version, tarballName))
  assert.deepEqual(archived, valid.bytes)
  const manifest = await json(join(valid.dir, "registry/releases/manifest.json"))
  assert.deepEqual(manifest.versions[version].packages, { [tarballName]: { sha256: hash(valid.bytes), integrity: sri(valid.bytes) } })

  const cases = {
    "lock-integrity": { lockIntegrity: sri(Buffer.from("other")) },
    "other-version": { dependency: `fake-pkg@https://issei51.github.io/flow-design/r/v0.2.0/${tarballName}` },
    "other-origin": { dependency: `fake-pkg@https://example.com/${tarballName}` },
    "not-vendored": { dependency: `fake-pkg@https://issei51.github.io/flow-design/r/${version}/missing-1.0.0.tgz` },
    "git-source": { dependency: "fake-pkg@git+https://example.com/fake.git" },
    "unnamed-url": { dependency: tarballUrl },
    "mixed-spec": { dependencies: [`fake-pkg@${tarballUrl}`, "fake-pkg@1.0.0"] },
  }
  for (const [name, options] of Object.entries(cases)) {
    await t.test(name, async (inner) => {
      const value = await packageFixture(inner, options)
      const before = await readFile(join(value.dir, "registry/releases/manifest.json"))
      const rejected = run(value.dir, "archive.mjs", version)
      assert.notEqual(rejected.status, 0)
      assert.deepEqual(await readFile(join(value.dir, "registry/releases/manifest.json")), before)
      assert.deepEqual(await readdir(join(value.dir, "registry/releases")), ["manifest.json"])
    })
  }
})

test("publish copies archived npm tarballs only to the fixed version and rejects a changed tarball set", async (t) => {
  async function released(inner) {
    const value = await packageFixture(inner)
    assert.equal(run(value.dir, "archive.mjs", version).status, 0)
    const manifestPath = join(value.dir, "registry/releases/manifest.json")
    const manifest = await json(manifestPath)
    const empty = { ja: [], en: [] }
    Object.assign(manifest, { latest: version, cli: "4.23.1" })
    Object.assign(manifest.versions[version], { status: "released", release: { date: "2026-12-03", affectedItems: ["foundation"], added: empty, improved: empty, fixed: empty, breaking: empty, migration: empty, security: empty } })
    await writeJson(manifestPath, manifest)
    const output = join(value.dir, "site/dist")
    const publish = run(value.dir, "publish-artifacts.mjs", output)
    assert.equal(publish.status, 0, publish.stderr)
    return { ...value, manifest, manifestPath, output, archiveDir: join(value.dir, "registry/releases", version) }
  }
  const valid = await released(t)
  assert.deepEqual(await readFile(join(valid.output, "r", version, tarballName)), valid.bytes)
  assert.deepEqual((await readdir(join(valid.output, "r"))).sort(), ["catalog.json", "changelog.json", "foundation.json", "registry.json", version])

  for (const corruption of ["missing", "unexpected", "changed-byte", "manifest-hash", "unreferenced"]) {
    await t.test(corruption, async (inner) => {
      const value = await released(inner)
      const file = join(value.archiveDir, tarballName)
      const record = value.manifest.versions[version]
      if (corruption === "missing") await rm(file)
      if (corruption === "unexpected") await writeFile(join(value.archiveDir, "extra-1.0.0.tgz"), "extra\n")
      if (corruption === "changed-byte") await writeFile(file, "fake tarball bytez\n")
      if (corruption === "manifest-hash") record.packages[tarballName].sha256 = "0".repeat(64)
      if (corruption === "unreferenced") {
        await writeFile(join(value.archiveDir, "extra-1.0.0.tgz"), "extra\n")
        record.packages["extra-1.0.0.tgz"] = { sha256: hash(Buffer.from("extra\n")), integrity: sri(Buffer.from("extra\n")) }
      }
      await writeJson(value.manifestPath, value.manifest)
      const before = await readFile(join(value.output, "r", version, tarballName))
      const result = run(value.dir, "publish-artifacts.mjs", value.output)
      assert.notEqual(result.status, 0)
      assert.deepEqual(await readFile(join(value.output, "r", version, tarballName)), before)
    })
  }
})

// Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす。React の部品が描画する <button> の要素に、tabIndex の指定があることを確かめる
// （docs/web/components/README.md の「実装の基準」）。Tab の対象にしない要素は、tabIndex={-1} と書く。
// Base UI の部品のボタンは、Base UI が tabindex を付ける。例外は Tooltip のトリガー。
const buttonsWithGivenTabIndex = {
  "calendar-day": "DayPicker が、選べる 1 日だけに 0、ほかの日に -1 を渡す",
  "setting-save-status-detail": "PopoverTrigger の render。Base UI が付ける",
}

/** source[start] の「<」から始まるタグの終わりまで。文字列、コメント、{} の中の「>」では終わらない */
function openingTag(source, start) {
  let own = ""
  const inside = []
  for (let i = start; i < source.length; i++) {
    const c = source[i]
    const top = inside.at(-1)
    if (top === '"' || top === "'" || top === "`") {
      if (c === "\\") i++
      else if (c === top) inside.pop()
      else if (top === "`" && c === "$" && source[i + 1] === "{") { inside.push("{"); i++ }
      continue
    }
    if (source.startsWith("//", i)) { i = source.indexOf("\n", i); continue }
    if (source.startsWith("/*", i)) { i = source.indexOf("*/", i) + 1; continue }
    if (c === '"' || c === "'" || c === "`" || c === "{") inside.push(c)
    else if (c === "}") inside.pop()
    else if (c === ">" && !inside.length) return { own, text: source.slice(start, i + 1) }
    else if (!inside.length) own += c
  }
  throw new Error(`the tag has no end: ${source.slice(start, start + 80)}`)
}

/** 行のコメントと、複数行のコメントの中の <button> は数えない。同じ行の前で閉じたコメントと、行の途中の「*」（乗算）の後は数える */
const inComment = (source, at) => /(^|[\s{])\/\/|^\s*\*|\/\*(?!.*\*\/)/.test(source.slice(source.lastIndexOf("\n", at) + 1, at))

function buttonsWithoutTabIndex(source) {
  const found = []
  const used = []
  const line = (at) => source.slice(0, at).split("\n").length
  for (const match of source.matchAll(/<(button|TooltipPrimitive\.Trigger)(?=[\s/>])/g)) {
    if (inComment(source, match.index)) continue
    const tag = openingTag(source, match.index)
    const slot = /data-slot="([^"]+)"/.exec(tag.text)?.[1]
    if (match[1] === "button" && Object.hasOwn(buttonsWithGivenTabIndex, slot ?? "")) used.push(slot)
    // Tooltip のトリガーは、render がない場合だけボタンを描画するため、条件の中で指定する
    else if (!(match[1] === "button" ? /\stabIndex\s*=/.test(tag.own) : /tabIndex/.test(tag.text))) found.push(line(match.index))
  }
  // useRender の既定の要素が button の部品。呼び出しの props は、次の defaultTagName より前にある
  const parts = source.split(/defaultTagName:\s*"/)
  let at = parts[0].length
  for (const part of parts.slice(1)) {
    if (part.startsWith('button"') && !/buttonTabStop\(|tabIndex/.test(part.slice(0, part.search(/\n {4}render[,:]/)))) found.push(line(at))
    at += part.length + 17
  }
  return { found, used }
}

test("the check of tabIndex reads the opening tag of a button", () => {
  const count = (source) => buttonsWithoutTabIndex(source).found.length
  assert.equal(count('<button type="button" onClick={() => a > b}>x</button>'), 1)
  assert.equal(count('<button type="button" onClick={() => a > b} tabIndex={0}>x</button>'), 0)
  assert.equal(count("<button tabIndex={-1} aria-hidden>x</button>"), 0)
  assert.equal(count("<button\n  // don't use tabIndex={0} here >\n  className={cn(`a ${b ? \"}\" : 'c'}`)}\n>x</button>"), 1)
  assert.equal(count("<button data-x=\"tabIndex=\" onClick={() => ({ tabIndex: 0 })} />"), 1)
  assert.equal(count("<button><i tabIndex={0} /></button>"), 1)
  assert.equal(count("// 既定で <button> を描画する\n * <button>\n<Button>x</Button>"), 0)
  assert.equal(count('{/* 説明 */}<button type="button">x</button>'), 1)
  assert.equal(count("{/* 説明 */}<button tabIndex={0}>x</button>"), 0)
  assert.equal(count("const a = b * c; return <button>x</button>"), 1)
  assert.equal(count("{/* <button> */}\n{/* 説明 */ /* <button> */}\n/** <button> */\nreturn x // <button>\n{/* 1 行目 <button>\n    * <button> */}"), 0)
  assert.equal(count("useRender({\n    defaultTagName: \"button\",\n    props: {},\n    render,\n  })\n  tabIndex"), 1)
  assert.equal(count("useRender({\n    defaultTagName: \"button\",\n    props: { ...buttonTabStop(render) },\n    render,\n  })"), 0)
  assert.equal(count("<TooltipPrimitive.Trigger {...props} />"), 1)
})

test("every button of the registry says whether Tab stops at it", async () => {
  const missing = []
  const used = new Set()
  let files = 0
  for (const dir of ["components", "foundation", "glass", "hooks", "lib", "pages", "patterns"])
    for (const name of await readdir(join(root, "registry", dir), { recursive: true })) {
      if (!name.endsWith(".tsx")) continue
      files++
      const result = buttonsWithoutTabIndex(await readFile(join(root, "registry", dir, name), "utf8"))
      for (const slot of result.used) used.add(slot)
      for (const line of result.found) missing.push(`registry/${dir}/${name}:${line}`)
    }
  assert.ok(files > 50, `${files} files`)
  assert.deepEqual(missing, [], "add tabIndex={0}, or tabIndex={-1} if Tab must not stop at the button")
  assert.deepEqual([...used].sort(), Object.keys(buttonsWithGivenTabIndex).sort(), "remove an exception that no button uses")
})
