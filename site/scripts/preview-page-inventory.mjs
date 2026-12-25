import { readFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const previewRoot = fileURLToPath(new URL("../../preview/src/", import.meta.url))
const pagesRoot = resolve(previewRoot, "reference/pages")

async function catalogEntries(catalogPath, mainCatalog = false) {
  const source = await readFile(catalogPath, "utf8")
  const entries = mainCatalog ? source.slice(source.indexOf("export const catalog:")) : source
  const imports = new Map()
  for (const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)"/g)) {
    for (const name of match[1].split(",").map((item) => item.trim()).filter(Boolean)) {
      if (name.startsWith("type ")) continue
      const [imported, local = imported] = name.split(/\s+as\s+/)
      imports.set(local, { imported, path: resolve(dirname(catalogPath), match[2]) })
    }
  }
  const items = []
  let parsed = 0
  for (const match of entries.matchAll(/\{\s*id:\s*"([a-z0-9-]+)"[^{}]*?\bpage:\s*([A-Za-z][A-Za-z0-9]*)/g)) {
    parsed++
    const imported = imports.get(match[2])
    if (!imported) throw new Error(`Missing Preview import for ${match[1]}`)
    const closing = entries.indexOf("}", match.index)
    if (closing < 0) throw new Error(`Unclosed Preview entry: ${match[1]}`)
    const entry = entries.slice(match.index, closing)
    if (!/\bhidden:\s*true\b/.test(entry)) items.push({ id: match[1], ...imported, fullscreen: /\bfullscreen:\s*true\b/.test(entry) })
  }
  if (parsed !== [...entries.matchAll(/\{\s*id:\s*"[a-z0-9-]+"/g)].length) throw new Error(`Unsupported Preview catalog shape: ${catalogPath}`)
  return items
}

// These inventories are derived from the two existing catalogs; no item mapping is maintained here.
export async function previewLegacyInventory() {
  const items = await catalogEntries(resolve(previewRoot, "catalog.ts"), true)
  if (items.length < 60 || new Set(items.map((item) => item.id)).size !== items.length) throw new Error("Component/Pattern inventory is incomplete or duplicated")
  return items
}

export async function previewPageInventory() {
  const centralPath = resolve(pagesRoot, "catalog.ts")
  const central = await readFile(centralPath, "utf8")
  const catalogs = [...central.matchAll(/from\s+"(\.\/[^\"]+\/catalog)"/g)].map((match) => resolve(pagesRoot, `${match[1]}.ts`))
  if (catalogs.length < 9) throw new Error("Reference Pages group catalogs are missing")
  const items = (await Promise.all(catalogs.map((path) => catalogEntries(path)))).flat()
  if (new Set(items.map((item) => item.id)).size !== items.length || items.length < 20) throw new Error("Reference Pages inventory is incomplete or duplicated")
  return items
}
