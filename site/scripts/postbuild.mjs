import { readFile, writeFile, mkdir } from "node:fs/promises"
import { resolve, dirname } from "node:path"
import { gzipSync } from "node:zlib"
import { createPreviewArtifacts } from "./preview-artifacts.mjs"
import { renderDocsStatic } from "./docs-static.mjs"
import { writeDocsApi } from "./docs-api.mjs"
import { writeDocsGuidance } from "./docs-guidance.mjs"

const root = resolve("site")
const dist = resolve(root, "dist")
const pages = JSON.parse(await readFile(resolve(root, "content/pages.json"), "utf8"))
const englishGuidance = JSON.parse(await readFile(resolve(root, "content/docs-guidance.en.json"), "utf8"))
const shell = await readFile(resolve(dist, "index.html"), "utf8")
const origin = "https://issei51.github.io"
const base = "/flow-design/"
const escape = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
const url = (locale, page) => `${base}${locale}/${page.path ? `${page.path}/` : ""}`
const entries = []
const sitemap = []
let markdownHeadingCount = 0
for (const page of pages) {
  for (const locale of ["ja", "en"]) {
    const copy = page[locale]
    const canonical = `${origin}${url(locale, page)}`
    const other = locale === "ja" ? "en" : "ja"
    const head = `<title>${escape(copy.title)}</title><meta name="description" content="${escape(copy.description)}">${page.published ? "" : '<meta name="robots" content="noindex">'}<link rel="canonical" href="${canonical}"><link rel="alternate" hreflang="ja" href="${origin}${url("ja", page)}"><link rel="alternate" hreflang="en" href="${origin}${url("en", page)}"><link rel="alternate" hreflang="x-default" href="${origin}${url("en", page)}"><meta property="og:type" content="website"><meta property="og:title" content="${escape(copy.title)}"><meta property="og:description" content="${escape(copy.description)}"><meta property="og:url" content="${canonical}"><meta property="og:locale" content="${locale === "ja" ? "ja_JP" : "en_US"}"><meta property="og:locale:alternate" content="${other === "ja" ? "ja_JP" : "en_US"}">`
    const links = copy.links.map((link) => `<a href="${escape(link.target ? url(locale, pages.find((p) => p.id === link.target)) : link.external)}">${escape(link.label)}</a>`).join(" ")
    const docsExtra = renderDocsStatic(page, locale, pages, url, escape)
    const content = `<a class="skip-link" href="#main">${locale === "ja" ? "本文へ移動" : "Skip to content"}</a><header class="site-header"><div class="header-inner"><a class="wordmark" href="${url(locale, pages[0])}">Flow Design</a></div></header><main id="main" class="main"><div class="hero"><p class="eyebrow">${escape(copy.eyebrow)}<span class="eyebrow-rule"></span></p><h1>${escape(copy.heading)}</h1><p class="intro">${escape(copy.body)}</p><nav class="hero-links" aria-label="${locale === "ja" ? "関連ページ" : "Related pages"}">${links}</nav></div>${docsExtra}</main>`
    const themeBoot = `<script>try{const saved=localStorage.getItem('flow-design-theme');const dark=saved==='dark'||(saved!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',dark);document.documentElement.style.colorScheme=dark?'dark':'light'}catch{const dark=matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.classList.toggle('dark',dark);document.documentElement.style.colorScheme=dark?'dark':'light'}</script>`
    const html = shell.replace('<html lang="en">', `<html lang="${locale}">`).replace("<head>", `<head>${themeBoot}`).replace(/<title>Flow Design<\/title>/, head).replace('<div id="root"></div>', `<div id="root">${content}</div>`)
    const file = resolve(dist, locale, page.path, "index.html")
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, html)
    if (page.published) sitemap.push(`<url><loc>${canonical}</loc><xhtml:link rel="alternate" hreflang="ja" href="${origin}${url("ja", page)}"/><xhtml:link rel="alternate" hreflang="en" href="${origin}${url("en", page)}"/></url>`)
    if (!(locale === "ja" && (page.docs || page.id === "changelog" || page.id === "docs-get-started" || page.id === "docs-design-tokens" || page.id === "docs-registry"))) {
      const sections = page.docs && locale === "en" ? englishGuidance[page.source] ?? [] : []
      const guideKeywords = sections.flatMap((section) => [
        section.title,
        ...[...section.text.matchAll(/\b[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*\b/g)].map((match) => match[0]),
        ...(section.searchTerms ?? []),
      ])
      entries.push({ value: `${locale}:${page.id}`, label: copy.title, keywords: [copy.description, copy.heading, copy.body, ...(copy.usage ? [copy.usage] : []), ...new Set(guideKeywords)], href: url(locale, page), locale })
    }
  }
}
// Repository documents remain the source of search labels and headings. Their results link to source until routed documentation exists.
const glob = await import("node:fs/promises")
async function scan(dir) {
  for (const item of await glob.readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, item.name)
    if (item.isDirectory()) await scan(path)
    else if (item.name.endsWith(".md")) {
      const relative = path.slice(resolve("docs").length + 1)
      const markdown = await readFile(path, "utf8")
      const headings = [...markdown.matchAll(/^#{1,3} (.+)$/gm)].map((match) => match[1].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"))
      if (!headings.length) continue
      markdownHeadingCount += headings.length
      const document = `docs/${relative}`
      const routed = pages.find((candidate) => candidate.source === document && (candidate.docs || candidate.id === "changelog" || candidate.id === "docs-get-started" || candidate.id === "docs-design-tokens" || candidate.id === "docs-registry"))
      entries.push({ value: `source:${relative}`, label: headings[0], keywords: headings.slice(1), href: routed ? url("ja", routed) : `https://github.com/ISSEI51/flow-design/blob/main/docs/${relative}`, locale: "ja" })
    }
  }
}
await scan(resolve("docs/web"))
const indexedHeadingCount = entries.filter((entry) => entry.value.startsWith("source:")).reduce((sum, entry) => sum + 1 + entry.keywords.length, 0)
if (indexedHeadingCount !== markdownHeadingCount) throw new Error(`Search headings truncated: ${indexedHeadingCount}/${markdownHeadingCount}`)
const searchJson = JSON.stringify(entries)
await writeFile(resolve(dist, "search-index.json"), searchJson)
console.log(`search-index: ${entries.length} entries, ${markdownHeadingCount} Markdown headings, ${Buffer.byteLength(searchJson)} bytes, ${gzipSync(searchJson).byteLength} gzip bytes`)
const { protocolJs, frameHtml } = await createPreviewArtifacts()
await writeFile(resolve(dist, "preview-contract.js"), protocolJs)
const childDir = resolve(dist, "preview-frame")
await mkdir(childDir, { recursive: true })
await writeFile(resolve(childDir, "index.html"), frameHtml)
await writeFile(resolve(dist, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${sitemap.join("")}</urlset>`)
await writeFile(resolve(dist, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${origin}${base}sitemap.xml\n`)
await writeFile(resolve(dist, ".nojekyll"), "")
const docsApi = await writeDocsApi(pages, dist)
console.log(`docs-api: ${Object.keys(docsApi).length} item records, ${Object.values(docsApi).reduce((sum, entry) => sum + entry.props, 0)} declared props`)
console.log(`docs-guidance: ${await writeDocsGuidance(pages, dist)} English item records`)
const redirect = `<script>try{const saved=localStorage.getItem('flow-design-language');const languages=navigator.languages||[];const browser=languages.map(x=>x.split('-')[0].toLowerCase()).find(x=>x==='ja'||x==='en');location.replace('${base}'+(saved==='ja'||saved==='en'?saved:browser||'en')+'/')}catch{location.replace('${base}'+((navigator.languages||[]).map(x=>x.split('-')[0].toLowerCase()).find(x=>x==='ja'||x==='en')||'en')+'/')}</script><noscript><a href="${base}en/">English</a> · <a href="${base}ja/">日本語</a></noscript>`
await writeFile(resolve(dist, "index.html"), `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Flow Design</title><meta name="robots" content="noindex"></head><body>${redirect}</body></html>`)
