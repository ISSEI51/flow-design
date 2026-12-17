import { readFile, writeFile, mkdir, unlink, copyFile } from "node:fs/promises"
import { resolve, dirname } from "node:path"
import { gzipSync } from "node:zlib"
import { createHash } from "node:crypto"
import { createPreviewArtifacts } from "./preview-artifacts.mjs"
import { galleryStatic } from "./gallery-static.mjs"
import { createWebsiteStaticRenderer } from "./website-static.mjs"
import { renderDocsStatic } from "./docs-static.mjs"
import { writeDocsApi } from "./docs-api.mjs"
import { writeDocsGuidance } from "./docs-guidance.mjs"
import { writeRuntimeNotices } from "./runtime-notices.mjs"

const root = resolve("site")
const dist = resolve(root, "dist")
const pages = JSON.parse(await readFile(resolve(root, "content/pages.json"), "utf8"))
const englishGuidance = JSON.parse(await readFile(resolve(root, "content/docs-guidance.en.json"), "utf8"))
const shell = await readFile(resolve(dist, "index.html"), "utf8")
const origin = "https://issei51.github.io"
const base = "/flow-design/"
const escape = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
const url = (locale, page) => `${base}${locale}/${page.path ? `${page.path}/` : ""}`
const navState = (page, id) => page.id === id ? ' aria-current="page"' : ((id === "docs" && (page.id.startsWith("docs-") || page.id === "changelog")) || (id === "gallery" && page.id.startsWith("gallery-"))) ? ' aria-current="location"' : ""
const githubLink = (locale) => `<a class="github-nav-link" href="https://github.com/ISSEI51/flow-design" target="_blank" rel="noreferrer"><span class="github-mark" aria-hidden="true"><img class="github-mark-light" src="${base}brand/GitHub_Invertocat_Black.svg" width="18" height="18" alt=""><img class="github-mark-dark" src="${base}brand/GitHub_Invertocat_White.svg" width="18" height="18" alt=""></span>GitHub<span class="sr-only"> (${locale === "ja" ? "新しいタブ" : "new tab"})</span></a>`
const heroLines = {
  home: { ja: ["画面ではなく、", "目的からゴールまでを", "デザインする。"], en: ["Design the journey, ", "not just the interface."] },
  philosophy: { ja: ["考えなくても", "わかる。"] },
  gallery: { ja: ["完成した画面を", "体験する。"] },
  "theme-builder": { ja: ["製品らしさを、", "確かな基準から。"] },
}
const entries = []
const sitemap = []
let markdownHeadingCount = 0
const websiteStatic = await createWebsiteStaticRenderer()
try {
for (const page of pages) {
  for (const locale of ["ja", "en"]) {
    const copy = page[locale]
    const canonical = `${origin}${url(locale, page)}`
    const other = locale === "ja" ? "en" : "ja"
    const head = `<title>${escape(copy.title)}</title><meta name="description" content="${escape(copy.description)}">${page.published ? "" : '<meta name="robots" content="noindex">'}<link rel="canonical" href="${canonical}"><link rel="alternate" hreflang="ja" href="${origin}${url("ja", page)}"><link rel="alternate" hreflang="en" href="${origin}${url("en", page)}"><link rel="alternate" hreflang="x-default" href="${origin}${url("en", page)}"><meta property="og:type" content="website"><meta property="og:title" content="${escape(copy.title)}"><meta property="og:description" content="${escape(copy.description)}"><meta property="og:url" content="${canonical}"><meta property="og:locale" content="${locale === "ja" ? "ja_JP" : "en_US"}"><meta property="og:locale:alternate" content="${other === "ja" ? "ja_JP" : "en_US"}">`
    const links = copy.links.map((link) => `<a href="${escape(link.target ? url(locale, pages.find((p) => p.id === link.target)) : link.external)}">${escape(link.label)}<span aria-hidden="true">${link.target ? "→" : "↗"}</span></a>`).join(" ")
    // As in site/src/gallery.tsx and site/src/docs.tsx, a single Gallery Page and the Changelog show no body: it only repeats the headings.
    const intro = (page.gallery && page.gallery.previewId !== "reference-app") || page.id === "changelog" ? "" : `<p class="intro">${escape(copy.body)}</p>`
    const staticBody = galleryStatic(page, locale, pages, base, url, escape) + renderDocsStatic(page, locale, pages, url, escape) + websiteStatic.render(page.id, locale)
    const heroClass = page.id === "theme-builder" ? "hero hero-builder"
      : ["home", "docs", "philosophy"].includes(page.id) ? `hero hero-${page.id}` : "hero"
    const eyebrow = page.id === "home" ? "" : `<p class="eyebrow">${escape(copy.eyebrow)}<span class="eyebrow-rule"></span></p>`
    const heading = heroLines[page.id]?.[locale]?.map((line) => `<span class="hero-line">${escape(line)}</span>`).join("") ?? escape(copy.heading)
    const headingLabel = heroLines[page.id]?.[locale] ? ` aria-label="${escape(copy.heading)}"` : ""
    const headerNav = ["philosophy", "docs", "gallery"].map((id) => `<a href="${url(locale, pages.find((p) => p.id === id))}"${navState(page, id)}>${id === "philosophy" ? "Philosophy" : id === "docs" ? "Docs" : "Gallery"}</a>`).join("")
    const content = `<a class="skip-link" href="#main">${locale === "ja" ? "本文へ移動" : "Skip to content"}</a><header class="site-header"><div class="header-inner"><a class="wordmark" href="${url(locale, pages[0])}"${page.id === "home" ? ' aria-current="page"' : ""}>Flow Design</a><nav class="desktop-nav" aria-label="${locale === "ja" ? "メインナビゲーション" : "Main navigation"}">${headerNav}${githubLink(locale)}</nav></div><noscript><nav id="mobile-nav" class="mobile-nav" aria-label="${locale === "ja" ? "モバイルナビゲーション" : "Mobile navigation"}">${headerNav}${githubLink(locale)}</nav></noscript></header><main id="main" class="main"><div class="${heroClass}">${eyebrow}<h1${headingLabel}>${heading}</h1>${intro}<nav class="hero-links" aria-label="${locale === "ja" ? "関連ページ" : "Related pages"}">${links}</nav></div>${staticBody}</main>`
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
    entries.push(...websiteStatic.searchEntries(page.id, locale).map((entry) => ({ value: entry.value, label: entry.label, keywords: entry.keywords, href: `${url(locale, page)}#${entry.anchor}`, locale })))
  }
}
} finally {
  await websiteStatic.close()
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
      entries.push({ value: `source:${relative}`, label: headings[0], keywords: headings.slice(1), ...(routed?.searchTerms?.ja?.length ? { searchTerms: routed.searchTerms.ja } : {}), href: routed ? url("ja", routed) : `https://github.com/ISSEI51/flow-design/blob/main/docs/${relative}`, locale: "ja" })
    }
  }
}
await scan(resolve("docs/web"))
const indexedHeadingCount = entries.filter((entry) => entry.value.startsWith("source:")).reduce((sum, entry) => sum + 1 + entry.keywords.length, 0)
if (indexedHeadingCount !== markdownHeadingCount) throw new Error(`Search headings truncated: ${indexedHeadingCount}/${markdownHeadingCount}`)
const searchJson = JSON.stringify(entries)
await writeFile(resolve(dist, "search-index.json"), searchJson)
console.log(`search-index: ${entries.length} entries, ${markdownHeadingCount} Markdown headings, ${Buffer.byteLength(searchJson)} bytes, ${gzipSync(searchJson).byteLength} gzip bytes`)
const { protocolJs, frameHtml, embedHtml, frameJs, frameCss, pageJs, runtimePackages } = await createPreviewArtifacts()
await writeFile(resolve(dist, "preview-contract.js"), protocolJs)
await writeFile(resolve(dist, "preview-frame-app.js"), frameJs)
await writeFile(resolve(dist, "preview-frame-app.css"), frameCss)
const pageDir = resolve(dist, "preview-pages")
await mkdir(pageDir, { recursive: true })
for (const [id, code] of Object.entries(pageJs)) await writeFile(resolve(pageDir, `${id}.js`), code)
const siteRuntimePackages = JSON.parse(await readFile(resolve(dist, ".site-runtime-packages.json"), "utf8"))
await writeFile(resolve(dist, "bundle-runtime-packages.json"), `${JSON.stringify({ siteJs: siteRuntimePackages, previewJs: runtimePackages }, null, 2)}\n`)
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const siteBundleFiles = JSON.parse(await readFile(resolve(dist, ".site-bundle-files.json"), "utf8"))
const previewBundleFiles = [
  ["preview-contract.js", protocolJs],
  ["preview-frame-app.js", frameJs],
  ["preview-frame-app.css", frameCss],
  ...Object.entries(pageJs).map(([id, code]) => [`preview-pages/${id}.js`, code]),
].map(([path, content]) => ({ path, sha256: sha256(content) }))
const runtimeMeasurement = await readFile(resolve(dist, "bundle-runtime-packages.json"))
const bundleFiles = [...siteBundleFiles, ...previewBundleFiles, { path: "bundle-runtime-packages.json", sha256: sha256(runtimeMeasurement) }].sort((a, b) => a.path.localeCompare(b.path))
await writeFile(resolve(dist, "bundle-artifacts.json"), `${JSON.stringify({ files: bundleFiles }, null, 2)}\n`)
await unlink(resolve(dist, ".site-bundle-files.json"))
const noticeEntries = await writeRuntimeNotices(dist, [...siteRuntimePackages, ...runtimePackages])
await unlink(resolve(dist, ".site-runtime-packages.json"))
console.log(`runtime-notices: ${noticeEntries.length} bundled npm packages including Tailwind and shadcn CSS`)
await copyFile(resolve("LICENSE"), resolve(dist, "LICENSE"))
await mkdir(resolve(dist, "registry"), { recursive: true })
await copyFile(resolve("registry/THIRD_PARTY_NOTICES.md"), resolve(dist, "registry/THIRD_PARTY_NOTICES.md"))
const childDir = resolve(dist, "preview-frame")
await mkdir(childDir, { recursive: true })
await writeFile(resolve(childDir, "index.html"), frameHtml)
const embedDir = resolve(dist, "preview-embed")
await mkdir(embedDir, { recursive: true })
await writeFile(resolve(embedDir, "index.html"), embedHtml)
await writeFile(resolve(dist, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${sitemap.join("")}</urlset>`)
await writeFile(resolve(dist, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${origin}${base}sitemap.xml\n`)
await writeFile(resolve(dist, ".nojekyll"), "")
const docsApi = await writeDocsApi(pages, dist)
console.log(`docs-api: ${Object.keys(docsApi).length} item records, ${Object.values(docsApi).reduce((sum, entry) => sum + entry.props, 0)} declared props`)
console.log(`docs-guidance: ${await writeDocsGuidance(pages, dist)} English item records`)
const redirect = `<script>try{const saved=localStorage.getItem('flow-design-language');const languages=navigator.languages||[];const browser=languages.map(x=>x.split('-')[0].toLowerCase()).find(x=>x==='ja'||x==='en');location.replace('${base}'+(saved==='ja'||saved==='en'?saved:browser||'en')+'/')}catch{location.replace('${base}'+((navigator.languages||[]).map(x=>x.split('-')[0].toLowerCase()).find(x=>x==='ja'||x==='en')||'en')+'/')}</script><noscript><a href="${base}en/">English</a> · <a href="${base}ja/">日本語</a></noscript>`
await writeFile(resolve(dist, "index.html"), `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Flow Design</title><meta name="robots" content="noindex"></head><body>${redirect}</body></html>`)
