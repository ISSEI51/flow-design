/** Check latest install metadata for the selected immutable website distribution. */
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const url = "https://issei51.github.io/flow-design/r"

export function verifySiteUpdateMetadata({ manifest, fixedCatalog, latestCatalog, changelog }) {
  const version = manifest.latest
  const supported = ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4", "v0.2.5"]
  assert.ok(supported.includes(version))
  const published = supported.slice(0, supported.indexOf(version) + 1)
  assert.deepEqual(Object.keys(manifest.versions), published)
  for (const name of published) assert.equal(manifest.versions[name].status, "released")
  const expected = structuredClone(fixedCatalog)
  for (const item of expected.items) {
    if (item.auxiliary) continue
    item.install = { command: `npx shadcn@${manifest.cli} add @flow-design/${item.name}`,
      namespace: `${url}/{name}.json`, url: `${url}/${item.name}.json`, version }
  }
  assert.deepEqual(latestCatalog, expected, "Latest catalog install URLs differ from the fixed version")
  assert.deepEqual(changelog, { source: "registry/releases/manifest.json",
    releases: Object.entries(manifest.versions).map(([name, record]) => ({ version: name, ...record.release }))
      .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true })) },
  "Latest changelog differs from the published release")
}

async function run() {
  const publicRoot = resolve(process.argv[2] ?? join(root, "site/dist"))
  const parse = async (path) => JSON.parse(await readFile(path, "utf8"))
  const manifest = await parse(join(root, "registry/releases/manifest.json"))
  verifySiteUpdateMetadata({
    manifest,
    fixedCatalog: await parse(join(publicRoot, "r", manifest.latest, "catalog.json")),
    latestCatalog: await parse(join(publicRoot, "r", "catalog.json")),
    changelog: await parse(join(publicRoot, "r", "changelog.json")),
  })
  console.log(`Site update latest metadata passed: ${publicRoot}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run()
