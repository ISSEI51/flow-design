import { readFile, readdir } from "node:fs/promises"
import { resolve, join } from "node:path"
import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import { registryItemSchema, registrySchema } from "shadcn/schema"
import { packageReferences, packageUrl, vendoredPackages } from "./validate-artifact-set.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const output = resolve(process.argv[2] ?? join(root, "registry/dist"))
const directory = join(output, "r/candidate")
const catalog = JSON.parse(await readFile(join(output, "r/catalog.json"), "utf8"))
const committedCatalog = JSON.parse(await readFile(join(root, "registry/metadata/catalog.json"), "utf8"))
if (JSON.stringify(catalog) !== JSON.stringify(committedCatalog)) throw new Error("Public catalog differs from Registry catalog")
const items = catalog.items
if (items.filter((item) => !item.auxiliary && item.layer === "component").length !== 39) throw new Error("Component count is not 39")
if (items.filter((item) => !item.auxiliary && item.layer === "pattern").length !== 27) throw new Error("Pattern count is not 27")
if (items.filter((item) => !item.auxiliary && item.layer === "page").length !== 20) throw new Error("Page count is not 20")
if (items.filter((item) => !item.auxiliary && item.layer === "foundation").map((item) => item.name).sort().join() !== "foundation,glass") throw new Error("The public Foundation items are not foundation and glass")
const needsGlass = items.filter((item) => item.registryDependencies.includes("glass"))
if (needsGlass.length) throw new Error(`The optional item glass is required by ${needsGlass.map((item) => item.name).join(", ")}`)
const byName = new Map(items.map((item) => [item.name, item]))
if (byName.size !== items.length) throw new Error("Duplicate item names")
const targets = new Map()
const paths = new Map()
const notice = await readFile(join(root, "registry/THIRD_PARTY_NOTICES.md"), "utf8")
const noticeHash = createHash("sha256").update(notice).digest("hex")
const noticeName = "third-party-notices"
function closure(name, found = new Set()) {
  for (const dependency of byName.get(name)?.registryDependencies ?? []) {
    if (!byName.has(dependency)) throw new Error(`${name}: missing dependency ${dependency}`)
    if (found.has(dependency)) continue
    found.add(dependency)
    closure(dependency, found)
  }
  return found
}
const builtItems = new Map()
for (const item of items) {
  const json = JSON.parse(await readFile(join(directory, `${item.name}.json`), "utf8"))
  builtItems.set(`${item.name}.json`, json)
  const result = registryItemSchema.safeParse(json)
  if (!result.success) throw new Error(`${item.name}: shadcn schema: ${result.error.message}`)
  if (json.name !== item.name || json.files.length !== item.files.length) throw new Error(`${item.name}: catalog and item disagree`)
  const expectedDependencies = item.registryDependencies.map((name) => `@flow-design/${name}`)
  if (JSON.stringify(json.registryDependencies) !== JSON.stringify(expectedDependencies)) throw new Error(`${item.name}: dependency list differs from catalog`)
  if (JSON.stringify(json.dependencies) !== JSON.stringify(item.npmDependencies)) throw new Error(`${item.name}: npm list differs from catalog`)
  if (item.name !== "foundation" && !closure(item.name).has("foundation")) throw new Error(`${item.name}: Foundation is missing`)
  for (let index = 0; index < json.files.length; index++) {
    const file = json.files[index]
    const metadata = item.files[index]
    if (file.path !== metadata.path || file.target !== metadata.target || file.type !== metadata.type) throw new Error(`${item.name}: file metadata mismatch`)
    if (file.type !== "registry:file" || !file.target.startsWith("src/flow-design/") || file.target.includes("..")) throw new Error(`${item.name}: unsafe target ${file.target}`)
    if (targets.has(file.target)) throw new Error(`Target collision: ${file.target}`)
    if (paths.has(file.path)) throw new Error(`Source file duplicated: ${file.path}`)
    targets.set(file.target, item.name)
    paths.set(file.path, item.name)
    if (file.path === "registry/THIRD_PARTY_NOTICES.md" && createHash("sha256").update(file.content).digest("hex") !== noticeHash) throw new Error("Third-party notice content changed")
    if (/\b(?:from|import)\s*[('"`]*@\//.test(file.content)) throw new Error(`${item.name}: unresolved project alias in ${file.path}`)
    if (file.path.startsWith("preview/") || file.path.startsWith("site/")) throw new Error(`${item.name}: non-product file`)
  }
  if (item.files.some((file) => file.path.startsWith("registry/components/ui/") || file.path === "registry/lib/utils.ts" || file.path === "registry/hooks/use-mobile.ts") && !closure(item.name).has(noticeName)) throw new Error(`${item.name}: third-party notice is missing`)
}
if (!paths.has("registry/THIRD_PARTY_NOTICES.md")) throw new Error("Third-party notice is not distributed")
const builtNames = (await readdir(directory)).sort()
const expectedNames = [...items.map((item) => `${item.name}.json`), "registry.json"].sort()
if (JSON.stringify(builtNames) !== JSON.stringify(expectedNames)) throw new Error("Generated item set differs from catalog")
const registry = JSON.parse(await readFile(join(directory, "registry.json"), "utf8"))
const parsedRegistry = registrySchema.safeParse(registry)
if (!parsedRegistry.success) throw new Error(`shadcn registry schema: ${parsedRegistry.error.message}`)
if (registry.items.length !== items.length) throw new Error("Registry index item count differs")
// A vendored npm package (package-lock.json `file:vendor/...`) must be referenced only by its fixed tarball URL,
// so that items never mix it with the npm registry version of the same name.
builtItems.set("registry.json", registry)
const vendored = await vendoredPackages(root)
for (const file of packageReferences(builtItems, catalog.version)) if (!vendored.has(file)) throw new Error(`Referenced npm tarball is not vendored: ${file}`)
const vendoredUses = new Map()
for (const [file, { name }] of vendored) {
  const expected = `${name}@${packageUrl(catalog.version, file)}`
  for (const [filename, json] of builtItems) for (const entry of filename === "registry.json" ? json.items : [json]) {
    for (const dependency of entry.dependencies ?? []) {
      if (dependency !== name && !dependency.startsWith(`${name}@`)) continue
      if (dependency !== expected) throw new Error(`${filename}: ${dependency} must be ${expected}`)
      if (filename !== "registry.json") vendoredUses.set(name, (vendoredUses.get(name) ?? 0) + 1)
    }
  }
}
// Select と Combobox（Multi Select を含む）のメニューの基準（anchor）の関数は、select.tsx と combobox.tsx に同じ内容で置く
// （どちらの Registry item も、もう一方に依存しないため。docs/web/components/select.md の 5 章）。2 つが同じことを確かめる。
async function menuAnchorHelpers(file) {
  const source = await readFile(join(root, file), "utf8")
  const start = source.indexOf("// ---- メニューの基準（anchor）。")
  const last = source.indexOf("\nfunction layoutWidth(", start)
  const end = source.indexOf("\n}\n", last)
  if (start < 0 || last < 0 || end < 0) throw new Error(`${file}: the menu anchor helpers were not found`)
  return source.slice(start, end + 3)
}
const menuAnchorFiles = ["registry/components/ui/select.tsx", "registry/components/ui/combobox.tsx"]
const [selectAnchor, comboboxAnchor] = await Promise.all(menuAnchorFiles.map(menuAnchorHelpers))
if (selectAnchor !== comboboxAnchor) throw new Error(`The menu anchor helpers differ between ${menuAnchorFiles.join(" and ")}`)
const vendoredSummary = [...vendoredUses].map(([name, count]) => `${name} by ${count} items`).join(", ") || "none"
console.log(`Verified ${items.length} shadcn items, ${paths.size} unique files and targets; 39 Components, 27 Patterns, 20 Pages; notice SHA-256 ${noticeHash}; vendored npm tarballs: ${vendoredSummary}; menu anchor helpers identical (${selectAnchor.split("\n").length} lines)`)
