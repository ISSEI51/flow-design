/** Prepare an immutable release archive after approval. This script is not run by CI or site builds. */
import { readFile, readdir, mkdir, writeFile } from "node:fs/promises"
import { resolve, join } from "node:path"
import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import { registryItemSchema, registrySchema } from "shadcn/schema"
import { packageReferences, sha256, validateArtifactSet, vendoredPackages } from "./validate-artifact-set.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const version = process.argv[2]
if (!/^v\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("Usage: node scripts/registry/archive.mjs <vX.Y.Z> [candidate-output-root]")
const input = resolve(process.argv[3] ?? join(root, "registry/dist"))
const candidate = join(input, "r/candidate")
const manifestPath = join(root, "registry/releases/manifest.json")
const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
if (manifest.versions[version]) throw new Error(`${version} is already archived and cannot be overwritten`)
const catalog = JSON.parse(await readFile(join(input, "r/catalog.json"), "utf8"))
if (catalog.version !== version) throw new Error(`Candidate version ${catalog.version} differs from ${version}`)
const files = (await readdir(candidate)).filter((name) => name.endsWith(".json"))
const candidateItems = new Map()
for (const file of files) candidateItems.set(file, JSON.parse(await readFile(join(candidate, file), "utf8")))
// npm tarballs referenced by fixed URL are archived with this version from vendor/ (SRI checked against package-lock.json).
const referenced = [...packageReferences(candidateItems, version)].sort()
const vendored = referenced.length ? await vendoredPackages(root) : new Map()
for (const file of referenced) if (!vendored.has(file)) throw new Error(`${file}: referenced npm tarball is not a vendored package in package-lock.json`)
validateArtifactSet(catalog, candidateItems, version, referenced)
const names = new Set(catalog.items.map((item) => item.name))
const archive = join(root, "registry/releases", version)
const hashes = {}
const prepared = new Map()
for (const file of files) {
  const item = candidateItems.get(file)
  const pinDependencies = (dependencies = []) => dependencies.map((dependency) => {
    const name = dependency.replace(/^@flow-design\//, "")
    if (!names.has(name) || dependency !== `@flow-design/${name}`) throw new Error(`${file}: invalid dependency ${dependency}`)
    return `https://issei51.github.io/flow-design/r/${version}/${name}.json`
  })
  if (file === "registry.json") for (const registryItem of item.items) registryItem.registryDependencies = pinDependencies(registryItem.registryDependencies)
  else item.registryDependencies = pinDependencies(item.registryDependencies)
  const parsed = file === "registry.json" ? registrySchema.safeParse(item) : registryItemSchema.safeParse(item)
  if (!parsed.success) throw new Error(`${file}: shadcn schema: ${parsed.error.message}`)
  const text = `${JSON.stringify(item, null, 2)}\n`
  prepared.set(file, text)
  hashes[file] = createHash("sha256").update(text).digest("hex")
}
const catalogText = `${JSON.stringify(catalog, null, 2)}\n`
prepared.set("catalog.json", catalogText)
hashes["catalog.json"] = createHash("sha256").update(catalogText).digest("hex")
await mkdir(archive, { recursive: false })
for (const [file, text] of prepared) await writeFile(join(archive, file), text, { flag: "wx" })
const packages = {}
for (const file of referenced) {
  const { bytes, integrity } = vendored.get(file)
  await writeFile(join(archive, file), bytes, { flag: "wx" })
  packages[file] = { sha256: sha256(bytes), integrity }
}
manifest.versions[version] = { status: "candidate", files: hashes, ...(referenced.length ? { packages } : {}), release: null }
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`Archived ${version}; latest remains ${manifest.latest ?? "unset"}. No public artifact was written.`)
