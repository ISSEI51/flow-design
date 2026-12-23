import { resolve } from "node:path"
import { createServer } from "vite"

// Render the page that the client hydrates. Middleware mode transforms TSX
// without opening an HTTP listener; the caller closes the loader after all pages.
export async function createWebsiteStaticRenderer() {
  const loader = await createServer({
    configFile: resolve("site/vite.config.ts"),
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  try {
    const { renderFirstHtml, headScript, philosophySearchEntries } = await loader.ssrLoadModule("/src/first-html.tsx")
    return {
      headScript,
      render: renderFirstHtml,
      searchEntries(id, locale) {
        return id === "philosophy" ? philosophySearchEntries(locale) : []
      },
      close: () => loader.close(),
    }
  } catch (error) {
    await loader.close()
    throw error
  }
}
