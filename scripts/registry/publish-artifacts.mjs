/** Copy approved immutable releases into a static site artifact. Never includes the candidate. */
import { readFile, readdir, mkdir, writeFile, rm } from "node:fs/promises"
import { resolve, join } from "node:path"
import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import { validateReleaseNotes } from "./release-notes.mjs"
import { packageUrl, sha256, sri, validateArtifactSet } from "./validate-artifact-set.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const output = process.argv[2]
if (!output) throw new Error("Usage: node scripts/registry/publish-artifacts.mjs <site-dist-root>")
const target = join(resolve(output), "r")
const manifest = JSON.parse(await readFile(join(root, "registry/releases/manifest.json"), "utf8"))
if (manifest.latest !== null && manifest.versions[manifest.latest]?.status !== "released") throw new Error("latest does not refer to a released archive")
if (manifest.latest && !/^\d+\.\d+\.\d+$/.test(manifest.cli ?? "")) throw new Error("latest requires a CLI version verified during release review")
const candidateCatalog = JSON.parse(await readFile(join(root, "registry/metadata/catalog.json"), "utf8"))
const releaseBytes = new Map()
const releasePackages = new Map()
const releaseCatalogs = new Map()
const changelog = []
for (const [version, record] of Object.entries(manifest.versions)) {
  if (!/^v\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid release version ${version}`)
  if (record.status === "candidate") continue
  if (record.status !== "released") throw new Error(`${version}: unknown release status`)
  const files = new Map()
  const archive = join(root, "registry/releases", version)
  const actualNames = (await readdir(archive)).filter((name) => name.endsWith(".json")).sort()
  const recordedNames = Object.keys(record.files).sort()
  if (JSON.stringify(actualNames) !== JSON.stringify(recordedNames)) throw new Error(`${version}: archive JSON files differ from manifest`)
  for (const [name, expectedHash] of Object.entries(record.files)) {
    if (!/^[a-z0-9-]+\.json$/.test(name)) throw new Error(`Unsafe archive file ${name}`)
    const bytes = await readFile(join(archive, name))
    const hash = createHash("sha256").update(bytes).digest("hex")
    if (hash !== expectedHash) throw new Error(`Archived release changed: ${version}/${name}`)
    files.set(name, bytes)
  }
  // npm tarballs archived with this version: exact file set, SHA-256 and SRI from the manifest.
  const packages = new Map()
  const actualPackages = (await readdir(archive)).filter((name) => name.endsWith(".tgz")).sort()
  if (JSON.stringify(actualPackages) !== JSON.stringify(Object.keys(record.packages ?? {}).sort())) throw new Error(`${version}: archive npm tarballs differ from manifest`)
  for (const [name, expected] of Object.entries(record.packages ?? {})) {
    packageUrl(version, name)
    const bytes = await readFile(join(archive, name))
    if (sha256(bytes) !== expected.sha256 || sri(bytes) !== expected.integrity) throw new Error(`Archived npm tarball changed: ${version}/${name}`)
    packages.set(name, bytes)
  }
  const catalogBytes = files.get("catalog.json")
  if (!catalogBytes) throw new Error(`${version}: catalog snapshot is missing`)
  const catalog = JSON.parse(catalogBytes.toString("utf8"))
  const itemFiles = new Map([...files].filter(([name]) => name !== "catalog.json").map(([name, bytes]) => [name, JSON.parse(bytes.toString("utf8"))]))
  validateArtifactSet(catalog, itemFiles, version, [...packages.keys()])
  validateReleaseNotes(record.release, new Set(catalog.items.map((item) => item.name)))
  changelog.push({ version, ...record.release })
  releaseCatalogs.set(version, catalog)
  releaseBytes.set(version, files)
  releasePackages.set(version, packages)
}
await rm(target, { recursive: true, force: true })
await mkdir(target, { recursive: true })
for (const [version, files] of releaseBytes) {
  const directory = join(target, version)
  await mkdir(directory, { recursive: true })
  for (const [name, bytes] of files) await writeFile(join(directory, name), bytes)
  for (const [name, bytes] of releasePackages.get(version)) await writeFile(join(directory, name), bytes)
}
if (manifest.latest) {
  for (const [name, bytes] of releaseBytes.get(manifest.latest)) if (name !== "catalog.json") await writeFile(join(target, name), bytes)
}
const catalog = manifest.latest ? releaseCatalogs.get(manifest.latest) : candidateCatalog
if (manifest.latest) {
  const url = "https://issei51.github.io/flow-design/r"
  for (const item of catalog.items) {
    if (item.auxiliary) continue
    item.install = { command: `npx shadcn@${manifest.cli} add @flow-design/${item.name}`, namespace: `${url}/{name}.json`, url: `${url}/${item.name}.json`, version: manifest.latest }
  }
}
await writeFile(join(target, "catalog.json"), `${JSON.stringify(catalog, null, 2)}\n`)
changelog.sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }))
await writeFile(join(target, "changelog.json"), `${JSON.stringify({ source: "registry/releases/manifest.json", releases: changelog }, null, 2)}\n`)
console.log(`Copied ${releaseBytes.size} immutable versions; latest ${manifest.latest ?? "unset"}`)
