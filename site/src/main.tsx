import { createRoot, hydrateRoot } from "react-dom/client"
import { routeFromPath } from "./content"
import { loadPageContent, Site } from "./page-content"
import { loadPageData } from "./page-data"

async function mount() {
  const route = routeFromPath(window.location.pathname)
  // The first HTML stays as it is until React can render the same page; React then keeps its elements.
  const [PageContent, data] = await Promise.all([loadPageContent(route?.page), loadPageData(route)])
  const root = document.getElementById("root")!
  const site = <Site route={route} PageContent={PageContent} data={data}/>
  if (root.hasChildNodes()) hydrateRoot(root, site)
  else createRoot(root).render(site)
}

void mount().catch((error: unknown) => console.error("Unable to load the interactive page", error))
