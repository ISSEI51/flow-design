import { readFile, writeFile, mkdir } from "node:fs/promises"
import { resolve } from "node:path"

export async function writeDocsGuidance(pages, dist) {
  const guidance = JSON.parse(await readFile("site/content/docs-guidance.en.json", "utf8"))
  const dir = resolve(dist, "docs-guide")
  await mkdir(dir, { recursive: true })
  let count = 0
  for (const page of pages.filter((entry) => entry.docs)) {
    const sections = guidance[page.source]
    if (!Array.isArray(sections) || sections.length < 4) throw new Error(`Missing English guidance for ${page.source}`)
    await writeFile(resolve(dir, `${page.id}.json`), JSON.stringify(sections))
    count += 1
  }
  return count
}
