import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { registryItemSchema, registrySchema } from "shadcn/schema"

/** Absolute Registry URL; versioned files below it are immutable once released. */
export const registryUrl = "https://issei51.github.io/flow-design/r"
const packageFile = /^[a-z0-9][a-z0-9.-]*\.tgz$/
const vendoredSource = /^file:(vendor\/[a-z0-9-]+\/([a-z0-9][a-z0-9.-]*\.tgz))$/
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
export const sri = (bytes) => `sha512-${createHash("sha512").update(bytes).digest("base64")}`

function sameNames(actual, expected, label) {
  if (actual.length !== new Set(actual).size || actual.length !== expected.length ||
      actual.some((name) => !expected.includes(name))) {
    throw new Error(`${label}: expected [${expected.join(", ")}], found [${actual.join(", ")}]`)
  }
}

/** The fixed URL of an npm tarball archived with a Registry version. */
export function packageUrl(version, file) {
  if (!packageFile.test(file) || file.includes("..")) throw new Error(`Unsafe npm package file ${file}`)
  return `${registryUrl}/${version}/${file}`
}

/**
 * Tarball files that the npm dependencies of these Registry JSON files refer to. A dependency is
 * either `name@<registry version or range>` or `name@<packageUrl(version, file)>`; any other
 * source (another URL or version, file:, git, alias, or an unnamed URL) is rejected.
 */
export function packageReferences(files, version) {
  const names = new Set()
  const specs = new Map()
  for (const [filename, item] of files) {
    const entries = filename === "registry.json" ? item.items : [item]
    for (const entry of entries) for (const dependency of [...(entry.dependencies ?? []), ...(entry.devDependencies ?? [])]) {
      const [, name, spec] = /^(@[^/@\s]+\/[^/@\s]+|[^/@\s]+)(?:@(.+))?$/.exec(dependency) ?? []
      const source = /^[a-z][a-z0-9+.-]*:/i
      if (!name || source.test(dependency)) throw new Error(`${version}/${filename}: unnamed npm dependency source ${dependency}`)
      if (!specs.has(name)) specs.set(name, new Set())
      specs.get(name).add(spec ?? "")
      if (!spec || !source.test(spec)) continue
      const file = spec.startsWith(`${registryUrl}/${version}/`) ? spec.slice(`${registryUrl}/${version}/`.length) : ""
      if (!packageFile.test(file) || file.includes("..")) throw new Error(`${version}/${filename}: npm dependency is neither an npm registry version nor a tarball archived with ${version}: ${dependency}`)
      names.add(file)
    }
  }
  // shadcn keeps the first explicit spec of a package name, so a tarball must never be mixed with another spec of that name.
  for (const [name, set] of specs) {
    if (set.size > 1 && [...set].some((spec) => spec.startsWith(`${registryUrl}/`))) throw new Error(`${version}: ${name} has a Registry tarball and other specs: ${[...set].join(", ")}`)
  }
  return names
}

/** Tarballs that package-lock.json installs from vendor/, keyed by file name, with their SRI checked. */
export async function vendoredPackages(root) {
  const lock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"))
  const found = new Map()
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!entry.resolved?.startsWith("file:")) continue
    const match = vendoredSource.exec(entry.resolved)
    if (!match || !/^node_modules\/(?:@[^/]+\/)?[^/]+$/.test(path) || !entry.integrity) throw new Error(`Unsupported local npm package in package-lock.json: ${path} ${entry.resolved}`)
    if (found.has(match[2])) throw new Error(`Vendored npm package used twice: ${match[2]}`)
    const bytes = await readFile(join(root, match[1]))
    if (sri(bytes) !== entry.integrity) throw new Error(`${match[1]}: SRI differs from package-lock.json`)
    found.set(match[2], { name: path.slice("node_modules/".length), source: match[1], integrity: entry.integrity, sha256: sha256(bytes), bytes })
  }
  return found
}

/** Check the catalog, index, item names, exact JSON file set, and archived npm tarballs before archiving or publishing. */
export function validateArtifactSet(catalog, files, version, packages = []) {
  if (catalog.version !== version || !Array.isArray(catalog.items)) throw new Error(`${version}: invalid catalog`)
  const names = catalog.items.map((item) => item.name)
  if (names.some((name) => typeof name !== "string" || !/^[a-z0-9-]+$/.test(name))) throw new Error(`${version}: unsafe catalog item name`)
  sameNames(names, [...new Set(names)], `${version}: duplicate catalog item`)
  const expectedFiles = [...names.map((name) => `${name}.json`), "registry.json"].sort()
  sameNames([...files.keys()].sort(), expectedFiles, `${version}: JSON files differ from catalog`)

  const index = files.get("registry.json")
  const parsedIndex = registrySchema.safeParse(index)
  if (!parsedIndex.success) throw new Error(`${version}: registry.json shadcn schema: ${parsedIndex.error.message}`)
  sameNames(index.items.map((item) => item.name).sort(), [...names].sort(), `${version}: index items differ from catalog`)

  for (const name of names) {
    const item = files.get(`${name}.json`)
    const parsedItem = registryItemSchema.safeParse(item)
    if (!parsedItem.success) throw new Error(`${version}/${name}.json shadcn schema: ${parsedItem.error.message}`)
    if (item.name !== name) throw new Error(`${version}/${name}.json: item name is ${item.name}`)
  }
  sameNames([...packageReferences(files, version)].sort(), [...packages].sort(), `${version}: archived npm tarballs differ from item dependencies`)
}
