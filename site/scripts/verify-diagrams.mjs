import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import { resolve } from "node:path"

const japanese = /[\u3040-\u30ff\u3400-\u9fff、／〜（）]/

export async function verifyDiagrams(dist, pages) {
  const manifest = JSON.parse(await readFile("site/content/diagrams.json", "utf8"))
  const diagrams = manifest.diagrams
  assert.equal(diagrams.length, 134, "Diagram inventory changed; review the expected count")
  assert.equal(new Set(diagrams.map((diagram) => diagram.name)).size, diagrams.length)
  const diagramDir = resolve(dist, "diagrams")
  const outputs = await readdir(diagramDir)
  assert.equal(outputs.length, diagrams.length * 4, "Only four SVG variants per diagram may be published")
  for (const diagram of diagrams) {
    assert.ok(diagram.titleEn && diagram.altEn && !japanese.test(diagram.titleEn + diagram.altEn), `Missing English alternative text: ${diagram.name}`)
    assert.ok(diagram.sources.length > 0, `Unreferenced diagram: ${diagram.name}`)
    for (const reference of diagram.sources) await readFile(reference.path, "utf8")
    for (const locale of ["ja", "en"]) for (const theme of ["light", "dark"]) {
      const file = `${diagram.name}${locale === "en" ? "-en" : ""}-${theme}.svg`
      assert.ok(outputs.includes(file), `Missing public SVG: ${file}`)
      const svg = await readFile(resolve(diagramDir, file), "utf8")
      // The page reserves the figure's space with this size while the image loads.
      const [, width, height] = svg.match(/<svg\b[^>]* width="(\d+)px" height="(\d+)px"/) ?? []
      assert.deepEqual([Number(width), Number(height)], [locale === "en" ? diagram.widthEn : diagram.width, diagram.height], `Wrong size of ${file} in site/content/diagrams.json`)
      if (locale === "en") {
        const text = [...svg.matchAll(/<text\b[^>]*>(.*?)<\/text>/gs)].map((match) => match[1]).join(" ")
        assert.ok(!japanese.test(text), `Japanese text or punctuation in English SVG: ${file}`)
      }
    }
  }
  for (const page of pages) for (const locale of ["ja", "en"]) {
    const html = await readFile(resolve(dist, locale, page.path, "index.html"), "utf8")
    const expected = diagrams.filter((diagram) => diagram.sitePages.includes(page.id) && (
      page.docs || page.id === "docs" || page.id === "docs-design-tokens" ||
      (page.id === "philosophy" && ["journey", "principles", "wording", "layout", "visual-language", "process"].includes(diagram.name))
    ) || (page.id === "docs" && diagram.sitePlacement === "library"))
    for (const diagram of expected) for (const theme of ["light", "dark"]) {
      const url = `/flow-design/diagrams/${diagram.name}${locale === "en" ? "-en" : ""}-${theme}.svg`
      assert.ok(html.includes(url), `Missing ${locale} SSR figure ${url} on ${page.id}`)
    }
    const imagePaths = [...html.matchAll(/<img\b[^>]*\bsrc="([^"]*\/diagrams\/[^\"]+\.svg)"/g)].map((match) => match[1])
    for (const url of imagePaths) {
      assert.match(url, locale === "en" ? /-en-(?:light|dark)\.svg$/ : /(?<!-en)-(?:light|dark)\.svg$/, `Wrong-language diagram on ${locale}/${page.id}: ${url}`)
      assert.ok(outputs.includes(url.split("/").at(-1)), `Broken diagram URL: ${url}`)
    }
  }
  return diagrams.length
}
