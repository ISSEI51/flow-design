/** Docs-only static body fragment. The Website owner composes it with the shared shell. */
export function renderDocsStatic(page, locale, pages, url, escape) {
  if (page.id === "docs") {
    return ["component", "pattern", "page"].map((group) => `<section aria-labelledby="static-${group}"><h2 id="static-${group}">${group === "component" ? "Components" : group === "pattern" ? "Patterns" : "Pages"}</h2><ul>${pages.filter((candidate) => candidate.docs?.layer === group).map((candidate) => `<li><a href="${url(locale, candidate)}">${escape(candidate[locale].heading)}</a></li>`).join("")}</ul></section>`).join("")
  }
  if (page.docs) {
    return `<section aria-labelledby="static-overview"><h2 id="static-overview">Overview</h2><p>${escape(page[locale].body)}</p><p>${locale === "ja" ? "設計仕様、公開 API、導入条件は確定済みの資料と検品済み Registry カタログで確認します。" : "Review the design specification, public API, and validated Registry catalog before integration."}</p></section>`
  }
  return ""
}
