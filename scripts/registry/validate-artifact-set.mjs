import { registryItemSchema, registrySchema } from "shadcn/schema"

function sameNames(actual, expected, label) {
  if (actual.length !== new Set(actual).size || actual.length !== expected.length ||
      actual.some((name) => !expected.includes(name))) {
    throw new Error(`${label}: expected [${expected.join(", ")}], found [${actual.join(", ")}]`)
  }
}

/** Check the catalog, index, item names, and exact JSON file set before archiving or publishing. */
export function validateArtifactSet(catalog, files, version) {
  if (catalog.version !== version || !Array.isArray(catalog.items)) throw new Error(`${version}: invalid catalog`)
  const names = catalog.items.map((item) => item.name)
  if (names.some((name) => typeof name !== "string" || !/^[a-z0-9-]+$/.test(name))) throw new Error(`${version}: unsafe catalog item name`)
  sameNames(names, [...new Set(names)], `${version}: duplicate catalog item`)
  const expectedFiles = [...names.map((name) => `${name}.json`), "registry.json"].sort()
  sameNames([...files.keys()].sort(), expectedFiles, `${version}: JSON files differ from catalog`)

  const index = files.get("registry.json")
  const parsedIndex = registrySchema.safeParse(index)
  if (!parsedIndex.success) throw new Error(`${version}: registry.json shadcn schema: ${parsedIndex.error.message}`)
  sameNames(index.items.map((item) => item.name).sort(), [...names].sort(), `${version}: index items differ from catalog`)

  for (const name of names) {
    const item = files.get(`${name}.json`)
    const parsedItem = registryItemSchema.safeParse(item)
    if (!parsedItem.success) throw new Error(`${version}/${name}.json shadcn schema: ${parsedItem.error.message}`)
    if (item.name !== name) throw new Error(`${version}/${name}.json: item name is ${item.name}`)
  }
}
