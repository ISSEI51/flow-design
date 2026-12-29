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

test("v0.1.1 latest catalog and changelog select the released archive", () => {
  const next = { ...manifest, latest: "v0.1.1", versions: { ...manifest.versions,
    "v0.1.1": { status: "released", release: { date: "2026-12-09" } } } }
  const catalog = { ...fixedCatalog, version: "v0.1.1" }
  const latest = { ...latestCatalog, version: "v0.1.1", items: [
    { ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.1.1" } },
    latestCatalog.items[1],
  ] }
  const history = { ...changelog, releases: [
    { version: "v0.1.1", date: "2026-12-09" }, changelog.releases[0],
  ] }
  verify({ manifest: next, fixedCatalog: catalog, latestCatalog: latest, changelog: history })
  assert.throws(() => verify({ manifest: next, fixedCatalog: catalog, latestCatalog: latest,
    changelog: { ...history, releases: history.releases.slice(0, 1) } }), /changelog/)
  assert.throws(() => verify({ manifest: next, fixedCatalog: catalog,
    latestCatalog: { ...latest, items: [{ ...latest.items[0], install: {
      ...latest.items[0].install, version: "v0.1.0" } }, latest.items[1]] }, changelog: history }), /install URLs/)
})

test("v0.1.2 latest catalog and changelog select the released archive after v0.1.0 and v0.1.1", () => {
  const versions = { ...manifest.versions, "v0.1.1": { status: "released", release: { date: "2026-12-14" } },
    "v0.1.2": { status: "released", release: { date: "2026-12-23" } } }
  const selected = { ...manifest, latest: "v0.1.2", versions }
  const catalog = { ...fixedCatalog, version: "v0.1.2" }
  const latest = { ...latestCatalog, version: "v0.1.2", items: [
    { ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.1.2" } },
    latestCatalog.items[1],
  ] }
  const history = { ...changelog, releases: [
    { version: "v0.1.2", date: "2026-12-23" }, { version: "v0.1.1", date: "2026-12-14" }, changelog.releases[0],
  ] }
  const input = { manifest: selected, fixedCatalog: catalog, latestCatalog: latest, changelog: history }
  verify(input)
  assert.throws(() => verify({ ...input, changelog: { ...history, releases: history.releases.filter(({ version }) => version !== "v0.1.1") } }), /changelog/)
  const { "v0.1.1": _omitted, ...withoutPrevious } = versions
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: withoutPrevious } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, "v0.1.1": { ...versions["v0.1.1"], status: "candidate" } } } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, "v0.1.3": versions["v0.1.2"] } } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, latest: "v0.1.3" } }))
})

test("v0.1.3 latest catalog and changelog select the released archive after the three earlier versions", () => {
  const versions = { ...manifest.versions, "v0.1.1": { status: "released", release: { date: "2026-12-14" } },
    "v0.1.2": { status: "released", release: { date: "2026-12-23" } }, "v0.1.3": { status: "released", release: { date: "2026-12-24" } } }
  const selected = { ...manifest, latest: "v0.1.3", versions }
  const latest = { ...latestCatalog, version: "v0.1.3", items: [
    { ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.1.3" } },
    latestCatalog.items[1],
  ] }
  const history = { ...changelog, releases: [{ version: "v0.1.3", date: "2026-12-24" }, { version: "v0.1.2", date: "2026-12-23" },
    { version: "v0.1.1", date: "2026-12-14" }, changelog.releases[0]] }
  const input = { manifest: selected, fixedCatalog: { ...fixedCatalog, version: "v0.1.3" }, latestCatalog: latest, changelog: history }
  verify(input)
  assert.throws(() => verify({ ...input, latestCatalog: { ...latest, items: [latestCatalog.items[0], latest.items[1]] } }), /install URLs/)
  for (const name of ["v0.1.1", "v0.1.2"]) {
    assert.throws(() => verify({ ...input, changelog: { ...history, releases: history.releases.filter(({ version }) => version !== name) } }), /changelog/)
    const { [name]: _omitted, ...rest } = versions
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: rest } }))
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, [name]: { ...versions[name], status: "candidate" } } } }))
  }
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, "v0.1.4": versions["v0.1.3"] } } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, latest: "v0.1.4", versions: { ...versions, "v0.1.4": versions["v0.1.3"] } } }))
})

test("v0.1.4 latest catalog and changelog select the released archive after the four earlier versions", () => {
  const dates = { "v0.1.1": "2026-12-14", "v0.1.2": "2026-12-23", "v0.1.3": "2026-12-24", "v0.1.4": "2099-01-01" }
  const versions = { ...manifest.versions, ...Object.fromEntries(Object.entries(dates).map(([name, date]) => [name, { status: "released", release: { date } }])) }
  const selected = { ...manifest, latest: "v0.1.4", versions }
  const latest = { ...latestCatalog, version: "v0.1.4", items: [
    { ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.1.4" } },
    latestCatalog.items[1],
  ] }
  const history = { ...changelog, releases: [...Object.entries(dates).reverse().map(([version, date]) => ({ version, date })), changelog.releases[0]] }
  const input = { manifest: selected, fixedCatalog: { ...fixedCatalog, version: "v0.1.4" }, latestCatalog: latest, changelog: history }
  verify(input)
  assert.throws(() => verify({ ...input, latestCatalog: { ...latest, items: [latestCatalog.items[0], latest.items[1]] } }), /install URLs/)
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3"]) {
    assert.throws(() => verify({ ...input, changelog: { ...history, releases: history.releases.filter(({ version }) => version !== name) } }), /changelog/)
    const { [name]: _omitted, ...rest } = versions
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: rest } }))
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, [name]: { ...versions[name], status: "candidate" } } } }))
  }
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, "v0.1.5": versions["v0.1.4"] } } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, latest: "v0.1.5", versions: { ...versions, "v0.1.5": versions["v0.1.4"] } } }))
})

test("v0.1.5 latest catalog and changelog select the released archive after the five earlier versions", () => {
  const dates = { "v0.1.1": "2026-12-14", "v0.1.2": "2026-12-23", "v0.1.3": "2026-12-24", "v0.1.4": "2026-12-25", "v0.1.5": "2099-01-01" }
  const versions = { ...manifest.versions, ...Object.fromEntries(Object.entries(dates).map(([name, date]) => [name, { status: "released", release: { date } }])) }
  const selected = { ...manifest, latest: "v0.1.5", versions }
  const latest = { ...latestCatalog, version: "v0.1.5", items: [
    { ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.1.5" } },
    latestCatalog.items[1],
  ] }
  const history = { ...changelog, releases: [...Object.entries(dates).reverse().map(([version, date]) => ({ version, date })), changelog.releases[0]] }
  const input = { manifest: selected, fixedCatalog: { ...fixedCatalog, version: "v0.1.5" }, latestCatalog: latest, changelog: history }
  verify(input)
  assert.throws(() => verify({ ...input, latestCatalog: { ...latest, items: [latestCatalog.items[0], latest.items[1]] } }), /install URLs/)
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4"]) {
    assert.throws(() => verify({ ...input, changelog: { ...history, releases: history.releases.filter(({ version }) => version !== name) } }), /changelog/)
    const { [name]: _omitted, ...rest } = versions
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: rest } }))
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, [name]: { ...versions[name], status: "candidate" } } } }))
  }
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, "v0.1.6": versions["v0.1.5"] } } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, latest: "v0.1.6", versions: { ...versions, "v0.1.6": versions["v0.1.5"] } } }))
})

test("v0.2.0 latest catalog and changelog select the released archive after the six earlier versions", () => {
  const dates = { "v0.1.1": "2026-12-14", "v0.1.2": "2026-12-23", "v0.1.3": "2026-12-24", "v0.1.4": "2026-12-25", "v0.1.5": "2026-12-25", "v0.2.0": "2099-01-01" }
  const versions = { ...manifest.versions, ...Object.fromEntries(Object.entries(dates).map(([name, date]) => [name, { status: "released", release: { date } }])) }
  const selected = { ...manifest, latest: "v0.2.0", versions }
  const latest = { ...latestCatalog, version: "v0.2.0", items: [
    { ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.2.0" } },
    latestCatalog.items[1],
  ] }
  const history = { ...changelog, releases: [...Object.entries(dates).reverse().map(([version, date]) => ({ version, date })), changelog.releases[0]] }
  const input = { manifest: selected, fixedCatalog: { ...fixedCatalog, version: "v0.2.0" }, latestCatalog: latest, changelog: history }
  verify(input)
  assert.throws(() => verify({ ...input, latestCatalog: { ...latest, items: [latestCatalog.items[0], latest.items[1]] } }), /install URLs/)
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5"]) {
    assert.throws(() => verify({ ...input, changelog: { ...history, releases: history.releases.filter(({ version }) => version !== name) } }), /changelog/)
    const { [name]: _omitted, ...rest } = versions
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: rest } }))
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, [name]: { ...versions[name], status: "candidate" } } } }))
  }
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, "v0.2.6": versions["v0.2.0"] } } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, latest: "v0.2.6", versions: { ...versions, "v0.2.6": versions["v0.2.0"] } } }))
})

test("v0.2.1 latest catalog and changelog select the released archive after the seven earlier versions", () => {
  const dates = { "v0.1.1": "2026-12-14", "v0.1.2": "2026-12-23", "v0.1.3": "2026-12-24", "v0.1.4": "2026-12-25", "v0.1.5": "2026-12-25", "v0.2.0": "2026-12-25", "v0.2.1": "2099-01-01" }
  const versions = { ...manifest.versions, ...Object.fromEntries(Object.entries(dates).map(([name, date]) => [name, { status: "released", release: { date } }])) }
  const selected = { ...manifest, latest: "v0.2.1", versions }
  const latest = { ...latestCatalog, version: "v0.2.1", items: [
    { ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.2.1" } },
    latestCatalog.items[1],
  ] }
  const history = { ...changelog, releases: [...Object.entries(dates).reverse().map(([version, date]) => ({ version, date })), changelog.releases[0]] }
  const input = { manifest: selected, fixedCatalog: { ...fixedCatalog, version: "v0.2.1" }, latestCatalog: latest, changelog: history }
  verify(input)
  assert.throws(() => verify({ ...input, latestCatalog: { ...latest, items: [latestCatalog.items[0], latest.items[1]] } }), /install URLs/)
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0"]) {
    assert.throws(() => verify({ ...input, changelog: { ...history, releases: history.releases.filter(({ version }) => version !== name) } }), /changelog/)
    const { [name]: _omitted, ...rest } = versions
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: rest } }))
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, [name]: { ...versions[name], status: "candidate" } } } }))
  }
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, "v0.2.6": versions["v0.2.1"] } } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, latest: "v0.2.6", versions: { ...versions, "v0.2.6": versions["v0.2.1"] } } }))
})

test("v0.2.2 latest catalog and changelog select the released archive after the eight earlier versions", () => {
  const dates = { "v0.1.1": "2026-12-14", "v0.1.2": "2026-12-23", "v0.1.3": "2026-12-24", "v0.1.4": "2026-12-25", "v0.1.5": "2026-12-25", "v0.2.0": "2026-12-25", "v0.2.1": "2026-12-27", "v0.2.2": "2099-01-01" }
  const versions = { ...manifest.versions, ...Object.fromEntries(Object.entries(dates).map(([name, date]) => [name, { status: "released", release: { date } }])) }
  const selected = { ...manifest, latest: "v0.2.2", versions }
  const latest = { ...latestCatalog, version: "v0.2.2", items: [
    { ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.2.2" } },
    latestCatalog.items[1],
  ] }
  const history = { ...changelog, releases: [...Object.entries(dates).reverse().map(([version, date]) => ({ version, date })), changelog.releases[0]] }
  const input = { manifest: selected, fixedCatalog: { ...fixedCatalog, version: "v0.2.2" }, latestCatalog: latest, changelog: history }
  verify(input)
  assert.throws(() => verify({ ...input, latestCatalog: { ...latest, items: [latestCatalog.items[0], latest.items[1]] } }), /install URLs/)
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1"]) {
    assert.throws(() => verify({ ...input, changelog: { ...history, releases: history.releases.filter(({ version }) => version !== name) } }), /changelog/)
    const { [name]: _omitted, ...rest } = versions
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: rest } }))
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, [name]: { ...versions[name], status: "candidate" } } } }))
  }
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, "v0.2.6": versions["v0.2.2"] } } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, latest: "v0.2.6", versions: { ...versions, "v0.2.6": versions["v0.2.2"] } } }))
})

test("v0.2.3 latest catalog and changelog select the released archive after the nine earlier versions", () => {
  const dates = { "v0.1.1": "2026-12-14", "v0.1.2": "2026-12-23", "v0.1.3": "2026-12-24", "v0.1.4": "2026-12-25", "v0.1.5": "2026-12-25", "v0.2.0": "2026-12-25", "v0.2.1": "2026-12-27", "v0.2.2": "2026-12-27", "v0.2.3": "2099-01-01" }
  const versions = { ...manifest.versions, ...Object.fromEntries(Object.entries(dates).map(([name, date]) => [name, { status: "released", release: { date } }])) }
  const selected = { ...manifest, latest: "v0.2.3", versions }
  const latest = { ...latestCatalog, version: "v0.2.3", items: [
    { ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.2.3" } },
    latestCatalog.items[1],
  ] }
  const history = { ...changelog, releases: [...Object.entries(dates).reverse().map(([version, date]) => ({ version, date })), changelog.releases[0]] }
  const input = { manifest: selected, fixedCatalog: { ...fixedCatalog, version: "v0.2.3" }, latestCatalog: latest, changelog: history }
  verify(input)
  assert.throws(() => verify({ ...input, latestCatalog: { ...latest, items: [latestCatalog.items[0], latest.items[1]] } }), /install URLs/)
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2"]) {
    assert.throws(() => verify({ ...input, changelog: { ...history, releases: history.releases.filter(({ version }) => version !== name) } }), /changelog/)
    const { [name]: _omitted, ...rest } = versions
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: rest } }))
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, [name]: { ...versions[name], status: "candidate" } } } }))
  }
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, "v0.2.6": versions["v0.2.3"] } } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, latest: "v0.2.6", versions: { ...versions, "v0.2.6": versions["v0.2.3"] } } }))
})

test("v0.2.4 latest catalog and changelog select the released archive after the ten earlier versions", () => {
  const dates = { "v0.1.1": "2026-12-14", "v0.1.2": "2026-12-23", "v0.1.3": "2026-12-24", "v0.1.4": "2026-12-25", "v0.1.5": "2026-12-25", "v0.2.0": "2026-12-25", "v0.2.1": "2026-12-27", "v0.2.2": "2026-12-27", "v0.2.3": "2026-12-27", "v0.2.4": "2099-01-01" }
  const versions = { ...manifest.versions, ...Object.fromEntries(Object.entries(dates).map(([name, date]) => [name, { status: "released", release: { date } }])) }
  const selected = { ...manifest, latest: "v0.2.4", versions }
  const latest = { ...latestCatalog, version: "v0.2.4", items: [
    { ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.2.4" } },
    latestCatalog.items[1],
  ] }
  const history = { ...changelog, releases: [...Object.entries(dates).reverse().map(([version, date]) => ({ version, date })), changelog.releases[0]] }
  const input = { manifest: selected, fixedCatalog: { ...fixedCatalog, version: "v0.2.4" }, latestCatalog: latest, changelog: history }
  verify(input)
  assert.throws(() => verify({ ...input, latestCatalog: { ...latest, items: [latestCatalog.items[0], latest.items[1]] } }), /install URLs/)
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3"]) {
    assert.throws(() => verify({ ...input, changelog: { ...history, releases: history.releases.filter(({ version }) => version !== name) } }), /changelog/)
    const { [name]: _omitted, ...rest } = versions
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: rest } }))
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, [name]: { ...versions[name], status: "candidate" } } } }))
  }
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, "v0.2.6": versions["v0.2.4"] } } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, latest: "v0.2.6", versions: { ...versions, "v0.2.6": versions["v0.2.4"] } } }))
})

test("v0.2.5 latest catalog and changelog select the released archive after the eleven earlier versions", () => {
  const dates = { "v0.1.1": "2026-12-14", "v0.1.2": "2026-12-23", "v0.1.3": "2026-12-24", "v0.1.4": "2026-12-25", "v0.1.5": "2026-12-25", "v0.2.0": "2026-12-25", "v0.2.1": "2026-12-27", "v0.2.2": "2026-12-27", "v0.2.3": "2026-12-27", "v0.2.4": "2026-12-29", "v0.2.5": "2099-01-01" }
  const versions = { ...manifest.versions, ...Object.fromEntries(Object.entries(dates).map(([name, date]) => [name, { status: "released", release: { date } }])) }
  const selected = { ...manifest, latest: "v0.2.5", versions }
  const latest = { ...latestCatalog, version: "v0.2.5", items: [
    { ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.2.5" } },
    latestCatalog.items[1],
  ] }
  const history = { ...changelog, releases: [...Object.entries(dates).reverse().map(([version, date]) => ({ version, date })), changelog.releases[0]] }
  const input = { manifest: selected, fixedCatalog: { ...fixedCatalog, version: "v0.2.5" }, latestCatalog: latest, changelog: history }
  verify(input)
  assert.throws(() => verify({ ...input, latestCatalog: { ...latest, items: [latestCatalog.items[0], latest.items[1]] } }), /install URLs/)
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4"]) {
    assert.throws(() => verify({ ...input, changelog: { ...history, releases: history.releases.filter(({ version }) => version !== name) } }), /changelog/)
    const { [name]: _omitted, ...rest } = versions
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: rest } }))
    assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, [name]: { ...versions[name], status: "candidate" } } } }))
  }
  assert.throws(() => verify({ ...input, manifest: { ...selected, versions: { ...versions, "v0.2.6": versions["v0.2.5"] } } }))
  assert.throws(() => verify({ ...input, manifest: { ...selected, latest: "v0.2.6", versions: { ...versions, "v0.2.6": versions["v0.2.5"] } } }))
})
