import { readFile, access } from "node:fs/promises"
import { resolve } from "node:path"
import assert from "node:assert/strict"

const pages = JSON.parse(await readFile("site/content/pages.json", "utf8"))
const dist = resolve("site/dist")
const sitemap = await readFile(resolve(dist, "sitemap.xml"), "utf8")
const index = JSON.parse(await readFile(resolve(dist, "search-index.json"), "utf8"))
assert.equal(new Set(pages.map((page) => page.id)).size, pages.length)
let checked = 0
for (const page of pages) {
  await access(page.source)
  for (const locale of ["ja", "en"]) {
    const copy = page[locale]
    assert.ok(copy.title && copy.description && copy.heading && copy.body)
    const path = `/flow-design/${locale}/${page.path ? `${page.path}/` : ""}`
    const html = await readFile(resolve(dist, locale, page.path, "index.html"), "utf8")
    assert.match(html, new RegExp(`<html lang="${locale}">`))
    assert.ok(html.includes(`<title>${copy.title}</title>`))
    assert.ok(html.includes(`rel="canonical" href="https://issei51.github.io${path}"`))
    assert.ok(html.includes('hreflang="ja"') && html.includes('hreflang="en"'))
    assert.ok(html.includes('property="og:title"') && html.includes('property="og:description"'))
    assert.ok(html.includes(`<h1>${copy.heading}</h1>`))
    assert.equal(sitemap.includes(`<loc>https://issei51.github.io${path}</loc>`), page.published)
    assert.equal(html.includes('<meta name="robots" content="noindex">'), !page.published)
    assert.ok(index.some((item) => item.href === path && item.locale === locale))
    for (const link of copy.links) {
      assert.ok((link.target && pages.some((p) => p.id === link.target)) || (link.external && link.external.startsWith("https://")))
    }
    checked++
  }
}
assert.ok(index.length > checked, "Repository documents were not indexed")
console.log(`site:verify passed: ${checked} localized HTML pages, ${index.length} search entries`)
