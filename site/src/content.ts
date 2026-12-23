import rawPages from "../content/pages.json"

export type Locale = "ja" | "en"
export type PageId = "home" | "philosophy" | "docs" | "gallery" | "theme-builder" | "changelog" | `gallery-${string}` | `docs-${string}`
export type DocLayer = "component" | "pattern" | "page"
export type Link = { label: string; target?: PageId; external?: string }
export type InstallStep = { text: string; code: string }
export type Translation = {
  title: string; description: string; eyebrow: string; heading: string; body: string; usage?: string; links: Link[]; steps?: InstallStep[]
}
export type SitePage = {
  id: PageId; path: string; source: string; published: boolean; ja: Translation; en: Translation
  gallery?: { previewId: string; imageEn?: string; category: GalleryCategory; patternSources: string[]; note: Record<Locale, string> }
  docs?: { layer: DocLayer; slug: string; previewId: string; group: string }
  /** Other names of the page that a visitor may search for, such as the Japanese name of a page titled in English. */
  searchTerms?: Partial<Record<Locale, string[]>>
}
export type GalleryCategory = "reference-application" | "dashboard" | "data-management" | "analytics" | "workflows" | "settings" | "authentication" | "administration"
export const pages = rawPages as SitePage[]
export const galleryPages = pages.filter((page) => page.gallery)
export const base = "/flow-design/"
export const siteOrigin = "https://issei51.github.io"
export function pageUrl(locale: Locale, id: PageId): string {
  const page = pages.find((candidate) => candidate.id === id)
  if (!page) throw new Error(`Unknown page: ${id}`)
  return `${base}${locale}/${page.path ? `${page.path}/` : ""}`
}
export function routeFromPath(pathname: string): { locale: Locale; page: SitePage } | null {
  const match = pathname.match(/^\/flow-design\/(ja|en)\/(.*)$/)
  if (!match) return null
  const page = pages.find((candidate) => (candidate.path ? `${candidate.path}/` : "") === match[2])
  return page ? { locale: match[1] as Locale, page } : null
}
