import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App, type PageContent } from "./app"
import { routeFromPath, type PageId } from "./content"
import "./style.css"
import "./site-theme.css"

async function loadPageContent(id?: PageId): Promise<PageContent | undefined> {
  if (id === "gallery" || id?.startsWith("gallery-")) {
    const { GalleryIndex, GalleryDetail } = await import("./gallery")
    return id === "gallery" ? GalleryIndex : GalleryDetail
  }
  if (id === "docs" || id === "changelog" || id?.startsWith("docs-")) {
    return (await import("./docs")).default
  }
  if (id === "theme-builder") {
    return (await import("./theme-builder")).ThemeBuilder
  }
}

async function mount() {
  const route = routeFromPath(window.location.pathname)
  // Keep the prerendered content visible until the initial route can render.
  const PageContent = await loadPageContent(route?.page.id)
  createRoot(document.getElementById("root")!).render(
    <StrictMode><App route={route} PageContent={PageContent}/></StrictMode>,
  )
}

void mount().catch((error: unknown) => console.error("Unable to load the interactive page", error))
