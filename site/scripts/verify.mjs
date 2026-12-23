import { readFile, access, readdir } from "node:fs/promises"
import { resolve } from "node:path"
import assert from "node:assert/strict"
import { gzipSync } from "node:zlib"
import { verifyRuntimeNotices } from "./verify-runtime-notices.mjs"
import { verifyBundleArtifacts } from "./verify-bundle-artifacts.mjs"
import { verifyDiagrams } from "./verify-diagrams.mjs"

const pages = JSON.parse(await readFile("site/content/pages.json", "utf8"))
const dist = resolve("site/dist")
const sitemap = await readFile(resolve(dist, "sitemap.xml"), "utf8")
const index = JSON.parse(await readFile(resolve(dist, "search-index.json"), "utf8"))
const galleryPages = pages.filter((page) => page.gallery)
const galleryImage = (item, locale) => `/flow-design/${locale === "en" && item.gallery.imageEn ? item.gallery.imageEn : `gallery-images/${item.gallery.previewId}.jpg`}`
assert.equal(galleryPages.length, 21, "Reference Application and 20 Pages must have gallery routes")
const catalogIds = new Set()
for (const group of ["app", "dashboard", "data-management", "analytics", "workflows", "settings", "authentication", "administration"]) {
  const catalog = await readFile(resolve("preview/src/reference/pages", group, "catalog.ts"), "utf8")
  for (const match of catalog.matchAll(/id:\s*["']([^"']+)["']/g)) catalogIds.add(match[1])
}
for (const item of galleryPages) {
  assert.ok(catalogIds.has(item.gallery.previewId), `Missing existing preview: ${item.gallery.previewId}`)
  assert.ok(item.path.startsWith("gallery/"), `Gallery route outside gallery: ${item.path}`)
  assert.ok(item.gallery.note?.ja && item.gallery.note?.en, `Missing localized design note: ${item.id}`)
  assert.ok(item.gallery.patternSources.every((source) => source.startsWith("docs/web/patterns/") && source.endsWith(".md")))
  for (const source of item.gallery.patternSources) await access(source)
  await access(resolve(dist, "gallery-images", `${item.gallery.previewId}.jpg`))
  if (item.gallery.imageEn) await access(resolve(dist, item.gallery.imageEn))
}
// React also writes an apostrophe in text as a reference; postbuild.mjs does not in the head.
const reactText = (value) => escapeHtml(value).replaceAll("'", "&#x27;")
const escapeHtml = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
assert.equal(new Set(pages.map((page) => page.id)).size, pages.length)
// The data in the pages is computed from the release archives; it must equal the Registry files that this site serves.
const servedCatalog = JSON.parse(await readFile(resolve(dist, "r/catalog.json"), "utf8"))
const servedChangelog = JSON.parse(await readFile(resolve(dist, "r/changelog.json"), "utf8"))
let checked = 0
for (const page of pages) {
  await access(page.source)
  for (const locale of ["ja", "en"]) {
    const copy = page[locale]
    assert.ok(copy.title && copy.description && copy.heading && copy.body)
    const path = `/flow-design/${locale}/${page.path ? `${page.path}/` : ""}`
    const html = await readFile(resolve(dist, locale, page.path, "index.html"), "utf8")
    assert.match(html, new RegExp(`<html lang="${locale}">`))
    assert.ok(html.includes(`<title>${escapeHtml(copy.title)}</title>`))
    assert.ok(html.includes(`rel="canonical" href="https://issei51.github.io${path}"`))
    assert.ok(html.includes('hreflang="ja"') && html.includes('hreflang="en"'))
    assert.ok(html.includes('property="og:title"') && html.includes('property="og:description"'))
    const heroHeading = html.match(/<h1([^>]*)>([\s\S]*?)<\/h1>/)
    assert.ok(heroHeading, `Missing static heading: ${page.id}/${locale}`)
    assert.equal(heroHeading[2].replace(/<[^>]*>/g, ""), reactText(copy.heading), `Static heading text differs: ${page.id}/${locale}`)
    if (heroHeading[2].includes("<span")) {
      assert.ok(heroHeading[1].includes(`aria-label="${reactText(copy.heading)}"`), `Segmented heading needs an accessible name: ${page.id}/${locale}`)
    }
    if (page.id === "gallery") {
      for (const item of galleryPages) assert.ok(html.includes(item.gallery.previewId === "reference-app" ? `/flow-design/images/reference-application-dashboard${locale === "en" ? "-en" : ""}.png` : galleryImage(item, locale)), `Missing static Gallery image: ${item.gallery.previewId}`)
    }
    if (page.gallery) assert.ok(html.includes(galleryImage(page, locale)), `Missing static detail image: ${page.gallery.previewId}`)
    assert.equal(sitemap.includes(`<loc>https://issei51.github.io${path}</loc>`), page.published)
    assert.equal(html.includes('<meta name="robots" content="noindex">'), !page.published)
    assert.ok(index.some((item) => item.href === path && item.locale === locale))
    const data = JSON.parse(html.match(/<script type="application\/json" id="page-data">([\s\S]*?)<\/script>/)[1])
    if (page.docs) {
      const item = servedCatalog.items.find((candidate) => candidate.auxiliary === false && candidate.document === page.source)
      assert.deepEqual(data.docs.item, item ? {
        targets: item.files.map((file) => file.target), registryDependencies: item.registryDependencies, npmDependencies: item.npmDependencies,
        install: item.install && { command: item.install.command, url: item.install.url, version: item.install.version },
      } : null, `Installation data differs from the served catalog: ${page.id}`)
    }
    if (page.id === "changelog") assert.deepEqual(data.releases, servedChangelog.releases.map((release) => Object.fromEntries(Object.entries(release).map(([key, value]) => [key, value?.[locale] ?? value]))), "Release history differs from the served changelog")
    for (const link of copy.links) {
      assert.ok((link.target && pages.some((p) => p.id === link.target)) || (link.external && link.external.startsWith("https://")))
    }
    checked++
  }
}
assert.ok(index.length > checked, "Repository documents were not indexed")
let headingsChecked = 0
async function verifyDocuments(dir) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, item.name)
    if (item.isDirectory()) { await verifyDocuments(path); continue }
    if (!item.name.endsWith(".md")) continue
    const markdown = await readFile(path, "utf8")
    const headings = [...markdown.matchAll(/^#{1,3} (.+)$/gm)].map((match) => match[1].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"))
    if (!headings.length) continue
    const relative = path.slice(resolve("docs").length + 1)
    const entry = index.find((candidate) => candidate.value === `source:${relative}`)
    assert.ok(entry, `Missing search entry: ${relative}`)
    assert.deepEqual([entry.label, ...entry.keywords], headings, `Truncated or changed headings: ${relative}`)
    headingsChecked += headings.length
  }
}
await verifyDocuments(resolve("docs/web"))
const frame = await readFile(resolve(dist, "preview-frame/index.html"), "utf8")
assert.ok(frame.includes('id="preview-status"') && frame.includes('name="robots" content="noindex"'))
assert.ok(!frame.includes("allow-same-origin") && !frame.includes('type="module"'))
const searchBytes = await readFile(resolve(dist, "search-index.json"))
const runtimePackages = await verifyRuntimeNotices(dist)
const codeFiles = await verifyBundleArtifacts(dist)
const diagramCount = await verifyDiagrams(dist, pages)
for (const source of ["LICENSE", "registry/THIRD_PARTY_NOTICES.md"]) {
  await access(resolve(dist, source))
  assert.deepEqual(await readFile(resolve(dist, source)), await readFile(resolve(source)), `Public license document differs from canonical source: ${source}`)
}
console.log(`site:verify passed: ${checked} localized HTML pages, ${diagramCount} bilingual diagrams, ${index.length} search entries, ${headingsChecked} Markdown headings, ${runtimePackages} runtime notices, ${codeFiles} JS/CSS files; index ${searchBytes.length} bytes, ${gzipSync(searchBytes).length} gzip bytes`)
