import { fileURLToPath } from "node:url"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { resolve } from "node:path"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig, type Plugin } from "vite"
import { createPageData } from "./scripts/page-data.mjs"
import { createPreviewArtifacts } from "./scripts/preview-artifacts.mjs"
import { packageNameFromModule } from "./scripts/runtime-notices.mjs"

// The first HTML exists only in the built site. The development server returns the page data that it would contain.
function pageDataInDev(): Plugin {
  return {
    name: "flow-design-page-data-dev",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const match = /^\/flow-design\/page-data\/(ja|en)\/([a-z0-9-]+)\.json$/.exec((request.url ?? "").split("?", 1)[0])
        if (!match) return next()
        try {
          const pages = JSON.parse(readFileSync(fileURLToPath(new URL("./content/pages.json", import.meta.url)), "utf8")) as { id: string }[]
          const page = pages.find((candidate) => candidate.id === match[2])
          if (!page) { response.statusCode = 404; response.end(); return }
          response.setHeader("Content-Type", "application/json")
          response.setHeader("Cache-Control", "no-store")
          response.end(JSON.stringify(await (await createPageData(pages))(page, match[1])))
        } catch (error) { next(error) }
      })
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

function diagramAssets(): Plugin {
  const repository = fileURLToPath(new URL("../", import.meta.url))
  const manifest = resolve(repository, "site/content/diagrams.json")
  const directory = resolve(repository, "docs/diagrams")
  const names = () => (JSON.parse(readFileSync(manifest, "utf8")) as { diagrams: { name: string }[] }).diagrams.map((diagram) => diagram.name)
  const files = () => names().flatMap((name) => ["", "-en"].flatMap((language) => ["light", "dark"].map((theme) => `${name}${language}-${theme}.svg`)))
  return {
    name: "flow-design-diagram-assets",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const match = /^\/flow-design\/diagrams\/([a-z0-9-]+\.svg)$/.exec((request.url ?? "").split("?", 1)[0])
        if (!match) return next()
        if (request.method !== "GET" && request.method !== "HEAD") { response.statusCode = 405; response.end(); return }
        if (!files().includes(match[1])) { response.statusCode = 404; response.end(); return }
        const path = resolve(directory, match[1])
        if (!existsSync(path)) { response.statusCode = 404; response.end(); return }
        response.statusCode = 200
        response.setHeader("Content-Type", "image/svg+xml")
        response.end(request.method === "HEAD" ? undefined : readFileSync(path))
      })
    },
    generateBundle() {
      this.addWatchFile(manifest)
      for (const file of files()) {
        const path = resolve(directory, file)
        if (!existsSync(path)) throw new Error(`Missing diagram asset: ${path}`)
        this.emitFile({ type: "asset", fileName: `diagrams/${file}`, source: readFileSync(path) })
      }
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
  plugins: [pageDataInDev(), diagramAssets(), react(), tailwindcss(), runtimePackages(), previewArtifactsInDev()],
  build: { manifest: ".site-manifest.json" },
  resolve: { alias: { "@": fileURLToPath(new URL("../registry", import.meta.url)) } },
  server: { host: "127.0.0.1", port: Number(process.env.SITE_PORT ?? 5198), strictPort: true },
})
