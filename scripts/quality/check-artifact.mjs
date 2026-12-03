import { readFile, readdir, stat } from "node:fs/promises"
import { resolve, relative, sep } from "node:path"
import assert from "node:assert/strict"

const dist = resolve("site/dist")
const manifest = JSON.parse(await readFile("site/content/pages.json", "utf8"))
const requireRegistry = process.argv.includes("--registry")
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
  if (/(^|\/)avatars\/(portrait|landscape)\.png$/.test(path)) throw new Error(`Uncleared avatar in public artifact: ${path}`)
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
  const names = present.has("r/registry.json") ? JSON.parse(await readFile(resolve(dist, "r/registry.json"), "utf8")).items?.map((item) => item.name) : null
  assert.ok(Array.isArray(names) && names.length > 0, "Missing Registry index or items")
  for (const name of names) {
    assert.match(name, /^[a-z0-9][a-z0-9-]*$/)
    for (const path of [`r/${name}.json`, `r/v0.1.0/${name}.json`]) {
      assert.ok(present.has(path), `Missing Registry item: ${path}`)
      const item = JSON.parse(await readFile(resolve(dist, path), "utf8"))
      assert.equal(item.name, name, `Registry item name mismatch: ${path}`)
    }
  }
}
const bytes = (await Promise.all(files.map(async (file) => (await stat(file)).size))).reduce((a, b) => a + b, 0)
console.log(`Artifact check passed: ${files.length} files, ${bytes} bytes, Registry ${requireRegistry ? "required" : "not required in this phase"}`)
