import { createRoot, hydrateRoot } from "react-dom/client"
import { routeFromPath } from "./content"
import { loadPageContent, Site } from "./page-content"
import { loadPageData } from "./page-data"

async function mount() {
  // The script is async, so it can start before the browser has read the whole first HTML.
  if (document.readyState === "loading") await new Promise((done) => document.addEventListener("DOMContentLoaded", done, { once: true }))
  const route = routeFromPath(window.location.pathname)
  // The first HTML stays as it is until React can render the same page; React then keeps its elements.
  const [PageContent, data] = await Promise.all([loadPageContent(route?.page), loadPageData(route)])
  const root = document.getElementById("root")!
  const site = <Site route={route} PageContent={PageContent} data={data}/>
  // Without a route (for example a URL that ends in index.html), App only goes to Home, so its content differs from the first HTML.
  if (route && root.hasChildNodes()) hydrateRoot(root, site)
  else createRoot(root).render(site)
}

void mount().catch((error: unknown) => console.error("Unable to load the interactive page", error))
