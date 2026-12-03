import { readFile } from "node:fs/promises"

const root = JSON.parse(await readFile("package.json", "utf8"))
const direct = Object.keys({ ...root.dependencies, ...root.devDependencies })
const inventory = []
for (const name of direct) {
  const file = new URL(`../../node_modules/${name}/package.json`, import.meta.url)
  const pkg = JSON.parse(await readFile(file, "utf8"))
  if (!pkg.license || typeof pkg.license !== "string") throw new Error(`Missing license declaration: ${name}`)
  inventory.push({ name, version: pkg.version, license: pkg.license })
}
inventory.sort((a, b) => a.name.localeCompare(b.name))
console.log(JSON.stringify(inventory, null, 2))
