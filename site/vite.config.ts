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
        const contract = path === "/flow-design/preview-contract.js"
        const frameJs = path === "/flow-design/preview-frame-app.js"
        const frameCss = path === "/flow-design/preview-frame-app.css"
        if (!frame && !contract && !frameJs && !frameCss) return next()
        if (request.method !== "GET" && request.method !== "HEAD") { response.statusCode = 405; response.end(); return }
        try {
          artifacts ??= createPreviewArtifacts()
          const files = await artifacts
          response.statusCode = 200
          response.setHeader("Content-Type", frame ? "text/html; charset=utf-8" : frameCss ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8")
          response.setHeader("Cache-Control", "no-store")
          response.end(request.method === "HEAD" ? undefined : frame ? files.frameHtml : contract ? files.protocolJs : frameCss ? files.frameCss : files.frameJs)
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
