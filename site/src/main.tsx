import { createRoot, hydrateRoot } from "react-dom/client"
import { routeFromPath } from "./content"
import { loadPageContent, Site } from "./page-content"
import { loadPageData } from "./page-data"

/** Components measure the page when they start, so its CSS must be there. The load event ends the wait also when a file failed.
 * A request that never ends also holds the load event, so the wait has a limit. It starts when this script runs. In 10 seconds a slow
 * mobile connection (400 kbit/s) loads 500 KB, several times all CSS of a page, so only a request that hangs reaches the limit. */
async function stylesheetsLoaded() {
  const pending = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter((link) => !link.sheet)
  if (!pending.length || document.readyState === "complete") return
  const settled = (link: HTMLLinkElement) => new Promise((done) => { link.onload = link.onerror = done })
  await Promise.race([Promise.all(pending.map(settled)), new Promise((done) => window.addEventListener("load", done, { once: true })), new Promise((done) => setTimeout(done, 10_000))])
}

async function mount() {
  // The script is async, so it can start before the browser has read the whole first HTML.
  if (document.readyState === "loading") await new Promise((done) => document.addEventListener("DOMContentLoaded", done, { once: true }))
  const route = routeFromPath(window.location.pathname)
  // The first HTML stays as it is until React can render the same page; React then keeps its elements.
  const [PageContent, data] = await Promise.all([loadPageContent(route?.page), loadPageData(route), stylesheetsLoaded()])
  window.flowFiles?.started()
  const root = document.getElementById("root")!
  const site = <Site route={route} PageContent={PageContent} data={data}/>
  // Without a route (for example a URL that ends in index.html), App only goes to Home, so its content differs from the first HTML.
  if (route && root.hasChildNodes()) hydrateRoot(root, site)
  else createRoot(root).render(site)
}

void mount().catch((error: unknown) => { console.error("Unable to load the interactive page", error); void window.flowFiles?.startFailed() })
