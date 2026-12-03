/** Generate a GitHub Release body from the same record as the static changelog. */
import { readFile } from "node:fs/promises"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { validateReleaseNotes, renderReleaseNotes } from "./release-notes.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const version = process.argv[2]
const manifest = JSON.parse(await readFile(join(root, "registry/releases/manifest.json"), "utf8"))
const catalog = JSON.parse(await readFile(join(root, "registry/metadata/catalog.json"), "utf8"))
const record = manifest.versions[version]
if (!record) throw new Error(`Unknown release ${version}`)
validateReleaseNotes(record.release, new Set(catalog.items.map((item) => item.name)))
process.stdout.write(renderReleaseNotes(version, record.release))
