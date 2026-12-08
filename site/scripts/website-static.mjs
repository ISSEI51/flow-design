import { resolve } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"

// Render the same Website views used by the client. Middleware mode transforms TSX
// without opening an HTTP listener; the caller closes the loader after all pages.
export async function createWebsiteStaticRenderer() {
  const loader = await createServer({
    configFile: resolve("site/vite.config.ts"),
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  try {
    const { HomeContent, PhilosophyContent, philosophySearchEntries } = await loader.ssrLoadModule("/src/website-content.tsx")
    const views = { home: HomeContent, philosophy: PhilosophyContent }
    return {
      render(id, locale) {
        const View = views[id]
        return View ? renderToStaticMarkup(createElement(View, { locale })) : ""
      },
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
