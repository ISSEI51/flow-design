import { renderToString } from "react-dom/server"
import type { Locale, SitePage } from "./content"
import { recordEarlyActions, setBrowserValues } from "./hydration"
import { loadPageContent, Site } from "./page-content"
import { pageDataElement, type PageData } from "./page-data"
import { recoverFiles } from "./site-files"
import { philosophySearchEntries } from "./website-content"

export { philosophySearchEntries }
/** The scripts in the head of every page. search: the files of the search, which the browser loads when the reader opens it. */
export const headScript = (search: string[]) => `${setBrowserValues}${recordEarlyActions};(${recoverFiles})(${JSON.stringify(search)})`

/** The content of #root, and the page data that the browser needs to render the same tree. */
export async function renderFirstHtml(page: SitePage, locale: Locale, data: PageData) {
  const PageContent = await loadPageContent(page)
  // React puts preload links for images before the content; the browser finds the images without them.
  const content = renderToString(<Site route={{ locale, page }} PageContent={PageContent} data={data}/>).replace(/^(?:<link rel="preload" as="image"[^>]*>)+/, "")
  return { content, dataElement: pageDataElement(data) }
}
