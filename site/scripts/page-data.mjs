// The data that a page needs besides pages.json, computed when the site is built. postbuild.mjs renders the first HTML with it
// and puts the same record in the page, so that the client starts from what is already shown and requests nothing.
// The development server (site/vite.config.ts) returns the same record.
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { docsApi } from "./docs-api.mjs"

const readJson = async (path) => JSON.parse(await readFile(path, "utf8"))
const registryUrl = "https://issei51.github.io/flow-design/r"
const plainText = (markdown) => markdown.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")

function sourceLead(markdown) {
  const firstSection = markdown.split(/^## /m)[1]?.split(/^## /m)[0] ?? ""
  return firstSection.split("\n").slice(1).map((line) => line.trim())
    .filter((line) => line && !/^(#|\||<|```|!)/.test(line))
    .map((line) => plainText(line.replace(/^- /, "")).replace(/[`*]/g, ""))
    .filter((line) => line.length > 20).slice(0, 3)
}

const sourceHeadings = (markdown) => markdown.split("\n").filter((line) => /^##? /.test(line)).slice(1, 22).map((line) => plainText(line.replace(/^#+ /, "")))

// Items of the other layers whose name occurs in the source document.
function sourceReferences(markdown, page, pages) {
  return pages.filter((candidate) => {
    if (!candidate.docs || candidate.id === page.id || candidate.docs.layer === page.docs.layer) return false
    const name = candidate.en.heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    return new RegExp(`(^|[^A-Za-z0-9])${name}(?=$|[^A-Za-z0-9])`).test(markdown)
  }).map((candidate) => candidate.id)
}

export async function createPageData(pages) {
  const guidance = await readJson("site/content/docs-guidance.en.json")
  const manifest = existsSync("registry/releases/manifest.json") ? await readJson("registry/releases/manifest.json") : { latest: null, versions: {} }
  // As in scripts/registry/publish-artifacts.mjs: the catalog of the latest release, or the source catalog before the first release.
  const catalogPath = manifest.latest ? `registry/releases/${manifest.latest}/catalog.json` : "registry/metadata/catalog.json"
  const catalog = existsSync(catalogPath) ? await readJson(catalogPath) : { items: [] }
  const releases = Object.entries(manifest.versions).filter(([, entry]) => entry.status === "released")
    .map(([version, entry]) => ({ version, ...entry.release }))
    .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }))

  function registryItem(page) {
    const item = catalog.items.find((candidate) => candidate.auxiliary === false && candidate.document === page.source)
    if (!item) return null
    return {
      targets: item.files.map((file) => file.target),
      registryDependencies: item.registryDependencies,
      npmDependencies: item.npmDependencies,
      install: manifest.latest ? { command: `npx shadcn@${manifest.cli} add @flow-design/${item.name}`, url: `${registryUrl}/${item.name}.json`, version: manifest.latest } : null,
    }
  }

  return async function pageData(page, locale) {
    if (page.id === "changelog") {
      const text = (changes) => changes?.[locale] ?? []
      return { releases: releases.map((release) => ({
        version: release.version, date: release.date, added: text(release.added), improved: text(release.improved), fixed: text(release.fixed),
        breaking: text(release.breaking), migration: text(release.migration), security: text(release.security), affectedItems: release.affectedItems ?? [],
      })) }
    }
    if (!page.docs) return {}
    if (!/^docs\/web\/(?:components|patterns|pages)\/[a-z0-9-]+\.md$/.test(page.source)) throw new Error(`Invalid Docs detail source: ${page.source}`)
    const markdown = await readFile(page.source, "utf8")
    const api = await docsApi(page)
    return { docs: {
      item: registryItem(page),
      references: sourceReferences(markdown, page, pages),
      api: {
        files: api.files,
        symbols: api.symbols.map(({ name }) => name),
        props: api.props.map(({ name, signature }) => ({ name, signature })),
        defaults: api.defaults.map(({ symbol, name, expression }) => ({ symbol, name, expression })),
      },
      ...(locale === "ja"
        ? { lead: sourceLead(markdown), headings: sourceHeadings(markdown), guide: [] }
        : { lead: [], headings: [], guide: (guidance[page.source] ?? []).map(({ title, text, example, rows }) => ({ title, text, example, rows })) }),
    } }
  }
}
