import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { enginesForLane, measureRuntimeVersions } from "./measure-runtime-versions.mjs"

function packageFixture() {
  const repo = mkdtempSync(join(tmpdir(), "flow-runtime-versions-"))
  for (const [name, version] of [["vite", "8.3.8"], ["@playwright/test", "1.65.1"]]) {
    const dir = join(repo, "node_modules", name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "package.json"), JSON.stringify({ version }))
  }
  return repo
}

test("lane engine mapping rejects unknown lanes", () => {
  assert.deepEqual(enginesForLane("ssr"), ["chromium", "webkit"])
  for (const lane of ["pages-webkit-1", "pages-webkit-2", "pages-webkit-3"]) assert.deepEqual(enginesForLane(lane), ["webkit"])
  assert.deepEqual(enginesForLane("components-chromium"), ["chromium"])
  for (const lane of ["pages-chromium-1", "pages-chromium-2", "pages-chromium-3"]) assert.deepEqual(enginesForLane(lane), ["chromium"])
  assert.deepEqual(enginesForLane("patterns-chromium-desktop"), ["chromium"])
  assert.deepEqual(enginesForLane("patterns-chromium-mobile"), ["chromium"])
  for (const lane of ["patterns-chromium", "pages-chromium", "pages-chromium-4", "pages-webkit", "pages-webkit-4"]) assert.throws(() => enginesForLane(lane), /unknown lane/, lane)
  assert.throws(() => enginesForLane("unknown"), /unknown lane/)
})

test("measure only selected launched browsers and close them", async () => {
  const repo = packageFixture()
  const calls = []
  const browser = (engine, version) => ({ launch: async () => {
    calls.push(`launch:${engine}`)
    return { version: () => version, close: async () => calls.push(`close:${engine}`) }
  } })
  try {
    const result = await measureRuntimeVersions("pages-webkit-1", { repo,
      browsers: { chromium: browser("chromium", "wrong"), webkit: browser("webkit", "27.2") },
      now: () => new Date("2026-12-09T00:00:25.000Z") })
    assert.deepEqual(calls, ["launch:webkit", "close:webkit"])
    assert.deepEqual(result, { schemaVersion: 1, lane: "pages-webkit-1", measuredAt: "2026-12-09T00:00:25.000Z",
      packages: { vite: "8.3.8", "@playwright/test": "1.65.1" }, browserVersions: { webkit: "27.2" } })
    const ssr = await measureRuntimeVersions("ssr", { repo,
      browsers: { chromium: browser("chromium", "159.0.8154.6"), webkit: browser("webkit", "27.2") } })
    assert.deepEqual(ssr.browserVersions, { chromium: "159.0.8154.6", webkit: "27.2" })
    assert.deepEqual(calls.slice(-4), ["launch:chromium", "close:chromium", "launch:webkit", "close:webkit"])
    await assert.rejects(measureRuntimeVersions("ssr", { repo,
      browsers: { chromium: browser("chromium", "159.0.8154.6"), webkit: browser("webkit", "") } }), /reported no version/)
    assert.deepEqual(calls.slice(-4), ["launch:chromium", "close:chromium", "launch:webkit", "close:webkit"])
  } finally { rmSync(repo, { recursive: true, force: true }) }
})
