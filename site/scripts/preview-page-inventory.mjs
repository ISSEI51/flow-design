import { readFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const pagesRoot = fileURLToPath(new URL("../../preview/src/reference/pages/", import.meta.url))

// Read the existing Reference Pages catalog. This inventory contains no copied item metadata.
export async function previewPageInventory() {
  const items = []
  const centralPath = resolve(pagesRoot, "catalog.ts")
  const central = await readFile(centralPath, "utf8")
  const catalogs = [...central.matchAll(/from\s+"(\.\/[^\"]+\/catalog)"/g)].map((match) => resolve(pagesRoot, `${match[1]}.ts`))
  if (catalogs.length < 9) throw new Error("Reference Pages group catalogs are missing")
  for (const catalogPath of catalogs) {
    const source = await readFile(catalogPath, "utf8")
    let parsed = 0
    const imports = new Map()
    for (const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)"/g)) {
      for (const name of match[1].split(",").map((item) => item.trim()).filter(Boolean)) {
        if (name.startsWith("type ")) continue
        const [imported, local = imported] = name.split(/\s+as\s+/)
        imports.set(local, { imported, path: resolve(dirname(catalogPath), match[2]) })
      }
    }
    for (const match of source.matchAll(/\{\s*id:\s*"([a-z0-9-]+)"[^{}]*?\bpage:\s*([A-Za-z][A-Za-z0-9]*)/g)) {
      parsed++
      const imported = imports.get(match[2])
      if (!imported) throw new Error(`Missing Page import for ${match[1]}`)
      const closing = source.indexOf("}", match.index)
      if (closing < 0) throw new Error(`Unclosed Reference Page entry: ${match[1]}`)
      if (!/\bhidden:\s*true\b/.test(source.slice(match.index, closing))) items.push({ id: match[1], ...imported })
    }
    if (parsed !== [...source.matchAll(/\{\s*id:\s*"[a-z0-9-]+"/g)].length) throw new Error(`Unsupported Reference Page catalog shape: ${catalogPath}`)
  }
  if (new Set(items.map((item) => item.id)).size !== items.length || items.length < 20) throw new Error("Reference Pages inventory is incomplete or duplicated")
  return items
}
