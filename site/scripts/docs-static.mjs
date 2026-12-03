/** Docs-only static body fragment. The Website owner composes it with the shared shell. */
export function renderDocsStatic(page, locale, pages, url, escape) {
  if (page.id === "docs") {
    return ["component", "pattern", "page"].map((group) => `<section aria-labelledby="static-${group}"><h2 id="static-${group}">${group === "component" ? "Components" : group === "pattern" ? "Patterns" : "Pages"}</h2><ul>${pages.filter((candidate) => candidate.docs?.layer === group).map((candidate) => `<li><a href="${url(locale, candidate)}">${escape(candidate[locale].heading)}</a></li>`).join("")}</ul></section>`).join("")
  }
  if (page.docs) {
    return `<section aria-labelledby="static-overview"><h2 id="static-overview">${locale === "ja" ? "利用判断" : "When to use"}</h2><p>${escape(page[locale].usage)}</p></section>`
  }
  return ""
}
