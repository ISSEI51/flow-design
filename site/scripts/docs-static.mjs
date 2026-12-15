/** Docs-only static body fragment. The Website owner composes it with the shared shell. */
import { readFileSync } from "node:fs"
const englishGuidance = JSON.parse(readFileSync("site/content/docs-guidance.en.json", "utf8"))
const diagramManifest = JSON.parse(readFileSync("site/content/diagrams.json", "utf8"))

export function renderDiagramsStatic(source, locale, escape, names = null) {
  return `<div class="docs-figures">${diagramManifest.diagrams.filter((diagram) => (source ? diagram.sources.some((entry) => entry.path === source) : true) && (!names || names.includes(diagram.name))).map((diagram) => {
    const reference = diagram.sources.find((entry) => entry.path === source) ?? diagram.sources[0]
    const stem = `/flow-design/diagrams/${diagram.name}${locale === "en" ? "-en" : ""}`
    const caption = locale === "ja" ? reference.captionJa : diagram.titleEn
    const alt = locale === "ja" ? reference.altJa || reference.captionJa : diagram.altEn
    return `<figure class="docs-diagram"><div class="docs-diagram-viewport" tabindex="0" role="region" aria-label="${escape(caption)}"><img class="diagram-light" src="${stem}-light.svg" alt="${escape(alt)}" width="${diagram.width}" height="${diagram.height}" loading="lazy" decoding="async"><img class="diagram-dark" src="${stem}-dark.svg" alt="${escape(alt)}" width="${diagram.width}" height="${diagram.height}" loading="lazy" decoding="async"></div><figcaption>${escape(caption)}</figcaption></figure>`
  }).join("")}</div>`
}

function renderDiagramLibrary(locale, escape) {
  const groups = [["foundation", "基礎", "Foundation"], ["components", "コンポーネント", "Components"], ["patterns", "パターン", "Patterns"], ["pages", "ページ", "Pages"]]
  return `<section class="docs-diagram-library" aria-labelledby="static-diagrams"><h2 id="static-diagrams">${locale === "ja" ? "その他の図" : "Additional diagrams"}</h2>${groups.map(([group, ja, en]) => {
    const names = diagramManifest.diagrams.filter((diagram) => diagram.sitePlacement === "library" && diagram.group === group).map((diagram) => diagram.name)
    return names.length ? `<details><summary>${locale === "ja" ? ja : en} (${names.length})</summary>${renderDiagramsStatic("", locale, escape, names)}</details>` : ""
  }).join("")}</section>`
}

function renderGuidelineRows(rows, escape) {
  const table = `<div class="docs-props docs-guidelines"><table><thead><tr><th scope="col">Avoid</th><th scope="col">Why</th><th scope="col">Use instead</th></tr></thead><tbody>${rows.map((row) => `<tr><th scope="row">${escape(row.avoid)}</th><td>${escape(row.reason)}</td><td>${escape(row.instead)}</td></tr>`).join("")}</tbody></table></div>`
  const cards = `<div class="docs-guideline-cards">${rows.map((row) => `<dl><dt>Avoid</dt><dd>${escape(row.avoid)}</dd><dt>Why</dt><dd>${escape(row.reason)}</dd><dt>Use instead</dt><dd>${escape(row.instead)}</dd></dl>`).join("")}</div>`
  return table + cards
}

function releasedEntries() {
  let manifest
  try { manifest = JSON.parse(readFileSync("registry/releases/manifest.json", "utf8")) }
  catch (error) { if (error?.code === "ENOENT") return []; throw error }
  return Object.entries(manifest.versions ?? {})
    .filter(([, entry]) => entry.status === "released" && entry.release)
    .map(([version, entry]) => ({ version, ...entry.release }))
    .sort((a, b) => {
      const left = a.version.slice(1).split(".").map(Number)
      const right = b.version.slice(1).split(".").map(Number)
      return right[0] - left[0] || right[1] - left[1] || right[2] - left[2]
    })
}

// The released CLI version, as in site/src/docs.tsx. The install steps are not rendered before the first release.
function releasedCli() {
  let manifest
  try { manifest = JSON.parse(readFileSync("registry/releases/manifest.json", "utf8")) }
  catch (error) { if (error?.code === "ENOENT") return null; throw error }
  return manifest.latest && manifest.cli ? manifest.cli : null
}

// As in site/src/docs.tsx, backticks in step text mark code.
const inlineCode = (html) => html.replace(/`([^`]+)`/g, "<code>$1</code>")

function renderInstallSteps(page, locale, escape) {
  const cli = releasedCli()
  const steps = page[locale].steps
  if (!steps?.length) return ""
  const body = cli
    ? `<ol class="docs-steps">${steps.map((step) => `<li><p>${inlineCode(escape(step.text))}</p><pre><code>${escape(step.code.replaceAll("{cli}", cli))}</code></pre></li>`).join("")}</ol>`
    : `<p>${locale === "ja" ? "導入手順は、Registry の版を公開してから表示します。" : "The install steps appear after a Registry version is released."}</p>`
  return `<section aria-labelledby="static-install"><h2 id="static-install">${locale === "ja" ? "導入する" : "Install"}</h2>${body}</section>`
}

function renderChangelog(locale, escape) {
  const releases = releasedEntries()
  if (!releases.length) return `<section aria-labelledby="static-releases"><h2 id="static-releases">${locale === "ja" ? "正式リリース" : "Formal releases"}</h2><p>${escape(locale === "ja" ? "Registry & Gallery の正式なリリースはありません。" : "There are no formal Registry & Gallery releases.")}</p></section>`
  const fields = [["added", "追加", "Added"], ["improved", "改善", "Improved"], ["fixed", "修正", "Fixed"], ["breaking", "互換性のない変更", "Breaking changes"], ["migration", "移行方法", "Migration"], ["security", "安全性の修正", "Security"]]
  return releases.map((release) => `<section aria-labelledby="static-release-${escape(release.version)}"><h2 id="static-release-${escape(release.version)}">${escape(release.version)}</h2><time datetime="${escape(release.date)}">${escape(release.date)}</time>${fields.map(([key, ja, en]) => (release[key]?.[locale] ?? []).length ? `<h3>${locale === "ja" ? ja : en}</h3><ul>${release[key][locale].map((value) => `<li>${escape(value)}</li>`).join("")}</ul>` : "").join("")}${release.affectedItems?.length ? `<h3>${locale === "ja" ? "影響する Registry アイテム" : "Affected Registry items"}</h3><p>${escape(release.affectedItems.join(", "))}</p>` : ""}</section>`).join("")
}

import { renderAgentSkills } from "./agent-skills-static.mjs"

export function renderDocsStatic(page, locale, pages, url, escape) {
  if (page.id === "changelog") return renderChangelog(locale, escape)
  if (page.id === "docs-agent-skills") return renderAgentSkills(locale, pages, url, escape)
  if (page.id === "docs-get-started") {
    // Same order as GeneralPage in site/src/docs.tsx: the install steps, then the Agent Skills link.
    const agentSkills = pages.find((candidate) => candidate.id === "docs-agent-skills")
    return renderInstallSteps(page, locale, escape) + (agentSkills ? `<p><a href="${url(locale, agentSkills)}">Agent Skills →</a></p>` : "")
  }
  const themeBuilder = pages.find((candidate) => candidate.id === "theme-builder")
  const themeBuilderHref = themeBuilder ? escape(url(locale, themeBuilder)) : null
  if (page.id === "docs") {
    const entryIds = ["docs-get-started", "docs-design-tokens", "docs-registry", "changelog"]
    const foundationLinks = entryIds.map((id) => {
      const entry = pages.find((candidate) => candidate.id === id)
      return entry ? `<a href="${escape(url(locale, entry))}">${escape(entry[locale].heading)}</a>` : ""
    }).join("")
    const foundation = `<nav id="foundation" aria-label="${locale === "ja" ? "導入と基礎" : "Start and foundation"}">${foundationLinks}${themeBuilderHref ? `<a href="${themeBuilderHref}">Theme Builder</a>` : ""}</nav>`
    return foundation + ["component", "pattern", "page"].map((group) => `<section id="${group}s" aria-labelledby="static-${group}"><h2 id="static-${group}">${group === "component" ? "Components" : group === "pattern" ? "Patterns" : "Pages"}</h2><ul>${pages.filter((candidate) => candidate.docs?.layer === group).map((candidate) => `<li><a href="${url(locale, candidate)}">${escape(candidate[locale].heading)}</a></li>`).join("")}</ul></section>`).join("") + renderDiagramsStatic("docs/web/stack.md", locale, escape) + renderDiagramLibrary(locale, escape)
  }
  if (page.id === "docs-design-tokens" && themeBuilderHref) return `<p><a href="${themeBuilderHref}">${locale === "ja" ? "Theme Builder で試す →" : "Try Theme Builder →"}</a></p>${renderDiagramsStatic(page.source, locale, escape)}`
  if (page.docs) {
    const guidance = locale === "en" ? (englishGuidance[page.source] ?? []).map((section, index) => `<section aria-labelledby="static-guide-${index}"><h2 id="static-guide-${index}">${escape(section.title)}</h2><p>${escape(section.text)}</p>${section.rows ? renderGuidelineRows(section.rows, escape) : ""}${section.example ? `<pre><code>${escape(section.example)}</code></pre>` : ""}</section>`).join("") : ""
    return `<section aria-labelledby="static-overview"><h2 id="static-overview">${locale === "ja" ? "利用判断" : "When to use"}</h2><p>${escape(page[locale].usage)}</p></section>${guidance}${renderDiagramsStatic(page.source, locale, escape)}`
  }
  return ""
}
