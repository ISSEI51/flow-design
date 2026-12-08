/** Check the latest install metadata used by the fixed v0.1.0 website distribution. */
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const version = "v0.1.0"
const url = "https://issei51.github.io/flow-design/r"

export function verifySiteUpdateMetadata({ manifest, fixedCatalog, latestCatalog, changelog }) {
  assert.equal(manifest.latest, version)
  assert.deepEqual(Object.keys(manifest.versions), [version])
  assert.equal(manifest.versions[version].status, "released")
  const expected = structuredClone(fixedCatalog)
  for (const item of expected.items) {
    if (item.auxiliary) continue
    item.install = { command: `npx shadcn@${manifest.cli} add @flow-design/${item.name}`,
      namespace: `${url}/{name}.json`, url: `${url}/${item.name}.json`, version }
  }
  assert.deepEqual(latestCatalog, expected, "Latest catalog install URLs differ from the fixed version")
  assert.deepEqual(changelog, { source: "registry/releases/manifest.json",
    releases: [{ version, ...manifest.versions[version].release }] }, "Latest changelog differs from the published release")
}

async function run() {
  const publicRoot = resolve(process.argv[2] ?? join(root, "site/dist"))
  const parse = async (path) => JSON.parse(await readFile(path, "utf8"))
  verifySiteUpdateMetadata({
    manifest: await parse(join(root, "registry/releases/manifest.json")),
    fixedCatalog: await parse(join(publicRoot, "r", version, "catalog.json")),
    latestCatalog: await parse(join(publicRoot, "r", "catalog.json")),
    changelog: await parse(join(publicRoot, "r", "changelog.json")),
  })
  console.log(`Site update latest metadata passed: ${publicRoot}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run()
