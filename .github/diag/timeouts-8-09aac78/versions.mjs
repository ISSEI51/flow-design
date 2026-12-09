#!/usr/bin/env node
// 一時的な診断（task_8e6d618e85b2、非出荷）。実際に起動したブラウザーの版と実行ファイルの場所、導入済みのパッケージの版、
// Node の版を記録する。scripts/verify/measure-runtime-versions.mjs と同じく browser.version() で測る
// （lane の ID を受け取らないため、別に置いた）。
// 使い方: node versions.mjs <output-json> <engine...>（engine は chromium か webkit）
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

const [out, ...engines] = process.argv.slice(2)
if (!out || !engines.length || engines.some((e) => e !== "chromium" && e !== "webkit")) {
  process.stderr.write("usage: node versions.mjs <output-json> <chromium|webkit>...\n")
  process.exit(2)
}
const pkg = (name) => {
  try { return JSON.parse(readFileSync(resolve("node_modules", name, "package.json"), "utf8")).version } catch { return null }
}
const browsers = await import("@playwright/test")
const result = {
  schemaVersion: 1,
  measuredAt: new Date().toISOString(),
  node: process.version,
  platform: `${process.platform} ${process.arch}`,
  packages: Object.fromEntries(["@playwright/test", "playwright", "playwright-core", "vite"].map((n) => [n, pkg(n)])),
  browsers: {},
}
for (const engine of engines) {
  const type = browsers[engine]
  const browser = await type.launch()
  try {
    result.browsers[engine] = { version: browser.version(), executablePath: type.executablePath() }
  } finally {
    await browser.close()
  }
  if (!result.browsers[engine].version) throw new Error(`${engine} reported no version`)
}
writeFileSync(out, JSON.stringify(result, null, 1) + "\n", { flag: "wx" })
process.stdout.write(`VERSIONS node=${result.node} @playwright/test=${result.packages["@playwright/test"]} ${engines.map((e) => `${e}=${result.browsers[e].version}`).join(" ")}\n`)
