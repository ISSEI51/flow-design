// 一時的な診断（非出荷）。Node、Playwright、起動したブラウザの版と、runner の CPU とメモリを記録する。
// 使い方: node versions.mjs <evidence-dir>   （<evidence-dir>/versions.json に書く。版の確認は記録だけで、失敗にしない）
import { readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import { join } from "node:path"
import { chromium, webkit } from "@playwright/test"

const out = process.argv[2]
const pkg = (name) => JSON.parse(readFileSync(join("node_modules", name, "package.json"), "utf8")).version
const record = {
  measuredAt: new Date().toISOString(),
  node: process.version,
  packages: { "@playwright/test": pkg("@playwright/test"), playwright: pkg("playwright"), "playwright-core": pkg("playwright-core"), vite: pkg("vite") },
  launched: {},
  cpuModel: os.cpus()[0]?.model ?? null,
  cpus: os.cpus().length,
  availableParallelism: os.availableParallelism?.() ?? null,
  totalMemoryMiB: Math.round(os.totalmem() / 1048576),
  freeMemoryMiB: Math.round(os.freemem() / 1048576),
  osVersion: os.version?.() ?? null,
  runner: { imageOS: process.env.ImageOS ?? null, imageVersion: process.env.ImageVersion ?? null, name: process.env.RUNNER_NAME ?? null },
}
for (const [name, engine] of [["chromium", chromium], ["webkit", webkit]]) {
  try {
    const browser = await engine.launch()
    try { record.launched[name] = browser.version() } finally { await browser.close() }
  } catch (error) {
    record.launched[name] = `launch failed: ${String(error?.message ?? error).split("\n")[0]}`
  }
}
writeFileSync(join(out, "versions.json"), JSON.stringify(record, null, 2) + "\n")
console.log(JSON.stringify(record))
