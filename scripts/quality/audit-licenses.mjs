import { readFile, access } from "node:fs/promises"

const root = JSON.parse(await readFile("package.json", "utf8"))
const lock = JSON.parse(await readFile("package-lock.json", "utf8"))
const direct = Object.keys({ ...root.dependencies, ...root.devDependencies })
const inventory = []
let notInstalled = 0
for (const path of Object.keys(lock.packages)) {
  if (!path.startsWith("node_modules/")) continue
  try { await access(`${path}/package.json`) } catch { notInstalled++; continue }
  const pkg = JSON.parse(await readFile(`${path}/package.json`, "utf8"))
  if (!pkg.license || typeof pkg.license !== "string") throw new Error(`Missing license declaration: ${path}`)
  inventory.push({ path, name: pkg.name, version: pkg.version, license: pkg.license })
}
inventory.sort((a, b) => a.name.localeCompare(b.name))
const counts = Object.fromEntries([...new Set(inventory.map((item) => item.license))].sort().map((license) => [license, inventory.filter((item) => item.license === license).length]))
const selected = inventory.filter((item) => direct.includes(item.name))
if (selected.length !== direct.length) throw new Error(`Direct package inventory incomplete: ${selected.length}/${direct.length}`)
console.log(JSON.stringify({ installed: inventory.length, notInstalled, counts, direct: selected, special: inventory.filter((item) => !["MIT", "ISC", "Apache-2.0", "BSD-3-Clause", "BSD-2-Clause", "0BSD"].includes(item.license)) }, null, 2))
