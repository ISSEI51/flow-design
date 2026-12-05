import { fileURLToPath } from "node:url"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { resolve } from "node:path"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig, type Plugin } from "vite"
import { createPreviewArtifacts } from "./scripts/preview-artifacts.mjs"
import { packageNameFromModule } from "./scripts/runtime-notices.mjs"

function docsDetailSources(): Plugin {
  const manifest = fileURLToPath(new URL("./content/pages.json", import.meta.url))
  const docsView = fileURLToPath(new URL("./src/docs.tsx", import.meta.url))
  const repository = fileURLToPath(new URL("../", import.meta.url))
  const marker = "const sourceModules = __DOCS_DETAIL_SOURCES__"
  return {
    name: "flow-design-docs-detail-sources",
    enforce: "pre",
    transform(code, id) {
      if (id.split("?", 1)[0] !== docsView) return
      this.addWatchFile(manifest)
      if (!code.includes(marker)) throw new Error("Docs source glob marker is missing")
      const pages = JSON.parse(readFileSync(manifest, "utf8")) as { docs?: unknown; source: string }[]
      const sources = [...new Set(pages.filter((page) => page.docs).map((page) => page.source))].sort()
      if (!sources.length) throw new Error("Docs detail sources are missing from the page manifest")
      for (const source of sources) {
        if (!/^docs\/web\/(?:components|patterns|pages)\/[a-z0-9-]+\.md$/.test(source) || !existsSync(resolve(repository, source))) {
          throw new Error(`Invalid Docs detail source: ${source}`)
        }
      }
      const patterns = sources.map((source) => `../../${source}`)
      return code.replace(marker, `const sourceModules = import.meta.glob(${JSON.stringify(patterns)}, { query: "?raw", import: "default" })`)
    },
  }
}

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

function runtimePackages(): Plugin {
  return {
    name: "flow-design-site-runtime-packages",
    generateBundle(_options, bundle) {
      const packages = new Set<string>()
      for (const item of Object.values(bundle)) if (item.type === "chunk") {
        for (const [id, module] of Object.entries(item.modules)) {
          if (module.renderedLength > 0) {
            const name = packageNameFromModule(id)
            if (name) packages.add(name)
          }
        }
      }
      this.emitFile({ type: "asset", fileName: ".site-runtime-packages.json", source: JSON.stringify([...packages].sort()) })
    },
    writeBundle(options, bundle) {
      if (!options.dir) throw new Error("Site bundle output directory is missing")
      const files = Object.values(bundle).filter((item) => /\.(?:js|css)$/.test(item.fileName)).map((item) => ({
        path: item.fileName,
        sha256: createHash("sha256").update(readFileSync(resolve(options.dir!, item.fileName))).digest("hex"),
      })).sort((a, b) => a.path.localeCompare(b.path))
      writeFileSync(resolve(options.dir, ".site-bundle-files.json"), JSON.stringify(files))
    },
  }
}

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "/flow-design/",
  plugins: [docsDetailSources(), react(), tailwindcss(), runtimePackages(), previewArtifactsInDev()],
  resolve: { alias: { "@": fileURLToPath(new URL("../registry", import.meta.url)) } },
  server: { host: "127.0.0.1", port: Number(process.env.SITE_PORT ?? 5198), strictPort: true },
})
