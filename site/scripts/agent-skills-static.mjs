import { readFileSync } from "node:fs"
import { inlineCode } from "./docs-static.mjs"
const agentSkillsCopy = JSON.parse(readFileSync("site/content/agent-skills.json", "utf8"))

export function renderAgentSkills(locale, pages, url, escape) {
  const sections = agentSkillsCopy[locale]
  const anchors = sections.map((section) => `<li><a href="#${escape(section.id)}">${escape(section.title)}</a></li>`).join("")
  const body = sections.map((section) => `<section class="docs-section" id="${escape(section.id)}"><h2>${escape(section.title)}</h2>${section.paragraphs.map((paragraph) => `<p>${inlineCode(escape(paragraph))}</p>`).join("")}${section.bullets ? `<ul>${section.bullets.map((bullet) => `<li>${inlineCode(escape(bullet))}</li>`).join("")}</ul>` : ""}${(section.blocks ?? []).map((block) => `<div><h3>${escape(block.caption)}</h3><pre><code>${escape(block.code)}</code></pre></div>`).join("")}${section.code ? `<pre><code>${escape(section.code)}</code></pre>` : ""}${section.links ? `<ul>${section.links.map((link) => {
    const target = link.target ? pages.find((page) => page.id === link.target) : null
    if (link.target && !target) throw new Error(`Unknown Agent Skill link: ${link.target}`)
    const href = target ? url(locale, target) : link.href
    return `<li><a href="${escape(href)}"${link.href ? ' target="_blank" rel="noreferrer"' : ""}>${escape(link.label)}${link.href ? '<span aria-hidden="true"> ↗</span>' : ""}</a></li>`
  }).join("")}</ul>` : ""}</section>`).join("")
  return `<article class="docs-general"><nav aria-label="${locale === "ja" ? "このページ" : "On this page"}"><ul>${anchors}</ul></nav>${body}</article>`
}
