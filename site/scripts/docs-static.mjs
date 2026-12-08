/** Docs-only static body fragment. The Website owner composes it with the shared shell. */
import { readFileSync } from "node:fs"
const englishGuidance = JSON.parse(readFileSync("site/content/docs-guidance.en.json", "utf8"))
const agentSkillsCopy = JSON.parse(readFileSync("site/content/agent-skills.json", "utf8"))

function renderAgentSkills(locale, pages, url, escape) {
  const sections = agentSkillsCopy[locale]
  const anchors = sections.map((section) => `<li><a href="#${escape(section.id)}">${escape(section.title)}</a></li>`).join("")
  const body = sections.map((section) => `<section class="docs-section" id="${escape(section.id)}"><h2>${escape(section.title)}</h2>${section.paragraphs.map((paragraph) => `<p>${escape(paragraph)}</p>`).join("")}${section.bullets ? `<ul>${section.bullets.map((bullet) => `<li>${escape(bullet)}</li>`).join("")}</ul>` : ""}${section.code ? `<pre><code>${escape(section.code)}</code></pre>` : ""}${section.links ? `<ul>${section.links.map((link) => {
    const target = link.target ? pages.find((page) => page.id === link.target) : null
    if (link.target && !target) throw new Error(`Unknown Agent Skill link: ${link.target}`)
    const href = target ? url(locale, target) : link.href
    return `<li><a href="${escape(href)}"${link.href ? ' target="_blank" rel="noreferrer"' : ""}>${escape(link.label)}${link.href ? " ↗" : ""}</a></li>`
  }).join("")}</ul>` : ""}</section>`).join("")
  return `<article class="docs-general"><nav aria-label="${locale === "ja" ? "このページ" : "On this page"}"><ul>${anchors}</ul></nav>${body}</article>`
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

function renderChangelog(locale, escape) {
  const releases = releasedEntries()
  if (!releases.length) return `<section aria-labelledby="static-releases"><h2 id="static-releases">${locale === "ja" ? "正式リリース" : "Formal releases"}</h2><p>${escape(locale === "ja" ? "Registry & Gallery の正式なリリースはありません。" : "There are no formal Registry & Gallery releases.")}</p></section>`
  const fields = [["added", "追加", "Added"], ["improved", "改善", "Improved"], ["fixed", "修正", "Fixed"], ["breaking", "互換性のない変更", "Breaking changes"], ["migration", "移行方法", "Migration"], ["security", "安全性の修正", "Security"]]
  return releases.map((release) => `<section aria-labelledby="static-release-${escape(release.version)}"><h2 id="static-release-${escape(release.version)}">${escape(release.version)}</h2><time datetime="${escape(release.date)}">${escape(release.date)}</time>${fields.map(([key, ja, en]) => (release[key]?.[locale] ?? []).length ? `<h3>${locale === "ja" ? ja : en}</h3><ul>${release[key][locale].map((value) => `<li>${escape(value)}</li>`).join("")}</ul>` : "").join("")}${release.affectedItems?.length ? `<h3>${locale === "ja" ? "影響する Registry アイテム" : "Affected Registry items"}</h3><p>${escape(release.affectedItems.join(", "))}</p>` : ""}</section>`).join("")
}

export function renderDocsStatic(page, locale, pages, url, escape) {
  if (page.id === "changelog") return renderChangelog(locale, escape)
  if (page.id === "docs-agent-skills") return renderAgentSkills(locale, pages, url, escape)
  const themeBuilder = pages.find((candidate) => candidate.id === "theme-builder")
  const themeBuilderHref = themeBuilder ? escape(url(locale, themeBuilder)) : null
  if (page.id === "docs") {
    const themeBuilderEntry = themeBuilderHref ? `<nav aria-label="${locale === "ja" ? "導入と基礎" : "Start and foundation"}"><a href="${themeBuilderHref}">Theme Builder</a></nav>` : ""
    const agentSkills = pages.find((candidate) => candidate.id === "docs-agent-skills")
    const agentSkillsEntry = agentSkills ? `<nav aria-label="${locale === "ja" ? "Agent Skills" : "Agent Skills"}"><a href="${url(locale, agentSkills)}">Agent Skills</a></nav>` : ""
    return agentSkillsEntry + themeBuilderEntry + ["component", "pattern", "page"].map((group) => `<section aria-labelledby="static-${group}"><h2 id="static-${group}">${group === "component" ? "Components" : group === "pattern" ? "Patterns" : "Pages"}</h2><ul>${pages.filter((candidate) => candidate.docs?.layer === group).map((candidate) => `<li><a href="${url(locale, candidate)}">${escape(candidate[locale].heading)}</a></li>`).join("")}</ul></section>`).join("")
  }
  if (page.id === "docs-get-started") {
    const agentSkills = pages.find((candidate) => candidate.id === "docs-agent-skills")
    return agentSkills ? `<p><a href="${url(locale, agentSkills)}">Agent Skills →</a></p>` : ""
  }
  if (page.id === "docs-design-tokens" && themeBuilderHref) return `<p><a href="${themeBuilderHref}">${locale === "ja" ? "Theme Builder で試す ↗" : "Try Theme Builder ↗"}</a></p>`
  if (page.docs) {
    const guidance = locale === "en" ? (englishGuidance[page.source] ?? []).map((section, index) => `<section aria-labelledby="static-guide-${index}"><h2 id="static-guide-${index}">${escape(section.title)}</h2><p>${escape(section.text)}</p>${section.rows ? renderGuidelineRows(section.rows, escape) : ""}${section.example ? `<pre><code>${escape(section.example)}</code></pre>` : ""}</section>`).join("") : ""
    return `<section aria-labelledby="static-overview"><h2 id="static-overview">${locale === "ja" ? "利用判断" : "When to use"}</h2><p>${escape(page[locale].usage)}</p></section>${guidance}`
  }
  return ""
}
