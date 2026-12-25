/** Measure the installed packages and browser executables used by one lane. */
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

export function enginesForLane(lane) {
  if (lane === "ssr") return ["chromium", "webkit"]
  if (/^patterns-chromium-(desktop|mobile)$/.test(lane) || /^pages-chromium-[123]$/.test(lane) || lane === "components-chromium") return ["chromium"]
  if (/^(patterns|components)-webkit$/.test(lane) || /^pages-webkit-[123]$/.test(lane)) return ["webkit"]
  throw new Error(`unknown lane ${lane}`)
}

export async function measureRuntimeVersions(lane, { browsers, repo = process.cwd(), now = () => new Date() } = {}) {
  const engines = enginesForLane(lane)
  browsers ??= await import("@playwright/test")
  const packages = Object.fromEntries(["vite", "@playwright/test"].map((name) =>
    [name, JSON.parse(readFileSync(resolve(repo, "node_modules", name, "package.json"), "utf8")).version]))
  const browserVersions = {}
  for (const engine of engines) {
    const browser = await browsers[engine].launch()
    try { browserVersions[engine] = browser.version() }
    finally { await browser.close() }
    if (typeof browserVersions[engine] !== "string" || !browserVersions[engine]) throw new Error(`${engine} reported no version`)
  }
  return { schemaVersion: 1, lane, measuredAt: now().toISOString(), packages, browserVersions }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4) throw new Error("usage: measure-runtime-versions.mjs <output-json> <lane-id>")
  const evidence = await measureRuntimeVersions(process.argv[3])
  writeFileSync(process.argv[2], JSON.stringify(evidence) + "\n", { flag: "wx" })
}
