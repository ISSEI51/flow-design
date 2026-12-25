import { StrictMode } from "react"
import { GlassProvider } from "@/glass/glass"
import { App, type PageContent } from "./app"
import type { Locale, SitePage } from "./content"
import { PageDataProvider, type PageData } from "./page-data"
import "./style.css"
import "./site-theme.css"

export type Route = { locale: Locale; page: SitePage } | null

// site/scripts/postbuild.mjs links the CSS of these modules in the first HTML; keep firstHtmlModules there equal to these imports.
export async function loadPageContent(page?: SitePage): Promise<PageContent | undefined> {
  if (!page) return
  if (page.gallery || page.id === "gallery") {
    const { GalleryIndex, GalleryDetail } = await import("./gallery")
    return page.gallery ? GalleryDetail : GalleryIndex
  }
  if (page.id === "docs" || page.id === "changelog" || page.id.startsWith("docs-")) {
    const docs = await import("./docs")
    await docs.loadComponentPreview(page)
    return docs.default
  }
  if (page.id === "theme-builder") return (await import("./theme-builder")).ThemeBuilder
}

/** The whole page. The build renders it to the first HTML, and the browser hydrates the same tree. */
export function Site({ route, PageContent, data }: { route: Route; PageContent?: PageContent; data: PageData }) {
  return <StrictMode><GlassProvider><PageDataProvider value={data}><App route={route} PageContent={PageContent}/></PageDataProvider></GlassProvider></StrictMode>
}
