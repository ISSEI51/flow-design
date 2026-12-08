import assert from "node:assert/strict"
import { test } from "node:test"
import { verifySiteUpdateMetadata } from "./site-update-artifact.mjs"

const url = "https://issei51.github.io/flow-design/r"
const manifest = { latest: "v0.1.0", cli: "4.23.1", versions: { "v0.1.0": {
  status: "released", release: { date: "2026-12-08" } } } }
const fixedCatalog = { version: "v0.1.0", items: [{ name: "button" }, { name: "foundation", auxiliary: true }] }
const latestCatalog = { version: "v0.1.0", items: [{ name: "button", install: {
  command: "npx shadcn@4.23.1 add @flow-design/button", namespace: `${url}/{name}.json`,
  url: `${url}/button.json`, version: "v0.1.0" } }, { name: "foundation", auxiliary: true }] }
const changelog = { source: "registry/releases/manifest.json", releases: [{ version: "v0.1.0", date: "2026-12-08" }] }
const verify = (changes = {}) => verifySiteUpdateMetadata({ manifest, fixedCatalog, latestCatalog, changelog, ...changes })

test("latest catalog retains fixed v0.1.0 installation URLs and changelog", () => {
  verify()
  assert.throws(() => verify({ latestCatalog: { ...latestCatalog, items: [{ ...latestCatalog.items[0],
    install: { ...latestCatalog.items[0].install, url: `${url}/v0.2.0/button.json` } }, latestCatalog.items[1]] } }),
  /install URLs/)
  assert.throws(() => verify({ latestCatalog: { ...latestCatalog, items: [{ ...latestCatalog.items[0],
    install: { ...latestCatalog.items[0].install, namespace: `${url}/v0.2.0/{name}.json` } }, latestCatalog.items[1]] } }),
  /install URLs/)
  assert.throws(() => verify({ changelog: { ...changelog, releases: [] } }), /changelog/)
  assert.throws(() => verify({ manifest: { ...manifest, versions: { ...manifest.versions, "v0.2.0": {} } } }))
})
