import { fileURLToPath } from "node:url"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig, type Plugin } from "vite"
import { createPreviewArtifacts } from "./scripts/preview-artifacts.mjs"

function previewArtifactsInDev(): Plugin {
  let artifacts: ReturnType<typeof createPreviewArtifacts> | null = null
  return {
    name: "flow-design-preview-artifacts-dev",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const path = request.url ?? ""
        const frame = path === "/flow-design/preview-frame/"
        const embed = path === "/flow-design/preview-embed/" || path.startsWith("/flow-design/preview-embed/?")
        const contract = path === "/flow-design/preview-contract.js"
        const frameJs = path === "/flow-design/preview-frame-app.js"
        const frameCss = path === "/flow-design/preview-frame-app.css"
        const pageJs = /^\/flow-design\/preview-pages\/([a-z0-9-]+)\.js$/.exec(path)?.[1]
        if (!frame && !embed && !contract && !frameJs && !frameCss && !pageJs) return next()
        if (request.method !== "GET" && request.method !== "HEAD") { response.statusCode = 405; response.end(); return }
        try {
          artifacts ??= createPreviewArtifacts()
          const files = await artifacts
          if (pageJs && !Object.hasOwn(files.pageJs, pageJs)) { response.statusCode = 404; response.end(); return }
          response.statusCode = 200
          response.setHeader("Content-Type", frame || embed ? "text/html; charset=utf-8" : frameCss ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8")
          response.setHeader("Cache-Control", "no-store")
          response.end(request.method === "HEAD" ? undefined : frame ? files.frameHtml : embed ? files.embedHtml : contract ? files.protocolJs : frameCss ? files.frameCss : pageJs ? files.pageJs[pageJs] : files.frameJs)
        } catch (error) { next(error) }
      })
    },
  }
}

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "/flow-design/",
  plugins: [react(), tailwindcss(), previewArtifactsInDev()],
  resolve: { alias: { "@": fileURLToPath(new URL("../registry", import.meta.url)) } },
  server: { host: "127.0.0.1", port: Number(process.env.SITE_PORT ?? 5198), strictPort: true },
})
