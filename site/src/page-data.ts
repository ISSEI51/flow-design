import { createContext, useContext } from "react"
import type { Locale, PageId, SitePage } from "./content"

export type GuideSection = { title: string; text: string; example?: string; rows?: { avoid: string; reason: string; instead: string }[] }
export type DocsData = {
  item: null | { targets: string[]; registryDependencies: string[]; npmDependencies: string[]; install: null | { command: string; url: string; version: string } }
  references: PageId[]
  api: { files: string[]; symbols: string[]; props: { name: string; signature: string }[]; defaults: { symbol: string; name: string; expression: string }[] }
  lead: string[]
  headings: string[]
  guide: GuideSection[]
}
export type Release = {
  version: string; date: string; added: string[]; improved: string[]; fixed: string[]
  breaking: string[]; migration: string[]; security: string[]; affectedItems: string[]
}
/** Computed by site/scripts/page-data.mjs when the site is built. */
export type PageData = { docs?: DocsData; releases?: Release[] }

const PageDataContext = createContext<PageData>({})
export const PageDataProvider = PageDataContext.Provider
export const usePageData = () => useContext(PageDataContext)

const elementId = "page-data"
/** The element that postbuild.mjs puts after the first HTML. "<" is escaped so that no text can end the element. */
export const pageDataElement = (data: PageData) => `<script type="application/json" id="${elementId}">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>`

/** True on the built site: the browser showed the page before React started. */
export const firstHtmlShown = () => document.getElementById(elementId) !== null

export async function loadPageData(route: { locale: Locale; page: SitePage } | null): Promise<PageData> {
  const element = document.getElementById(elementId)
  if (element) return JSON.parse(element.textContent!) as PageData
  // Only the development server serves pages without the first HTML and its data.
  if (!import.meta.env.DEV || !route) return {}
  const response = await fetch(`${import.meta.env.BASE_URL}page-data/${route.locale}/${route.page.id}.json`)
  if (!response.ok) throw new Error(`Page data unavailable: ${response.status}`)
  return await response.json() as PageData
}
