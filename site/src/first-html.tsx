import { renderToString } from "react-dom/server"
import type { Locale, SitePage } from "./content"
import { recordEarlyActions, setBrowserValues } from "./hydration"
import { loadPageContent, Site } from "./page-content"
import { pageDataElement, type PageData } from "./page-data"
import { philosophySearchEntries } from "./website-content"

export { philosophySearchEntries }
/** The scripts in the head of every page. */
export const headScript = setBrowserValues + recordEarlyActions

/** The content of #root, and the page data that the browser needs to render the same tree. */
export async function renderFirstHtml(page: SitePage, locale: Locale, data: PageData) {
  const PageContent = await loadPageContent(page)
  // React puts preload links for images before the content; the browser finds the images without them.
  const content = renderToString(<Site route={{ locale, page }} PageContent={PageContent} data={data}/>).replace(/^(?:<link rel="preload" as="image"[^>]*>)+/, "")
  return { content, dataElement: pageDataElement(data) }
}
