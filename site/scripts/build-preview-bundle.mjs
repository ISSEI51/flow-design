import { fileURLToPath } from "node:url"
import { build } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { previewLegacyInventory, previewPageInventory } from "./preview-page-inventory.mjs"
import { packageNameFromModule } from "./runtime-notices.mjs"

const bootstrap = fileURLToPath(new URL("../src/preview-frame-app.tsx", import.meta.url))
const root = fileURLToPath(new URL("../", import.meta.url))
const registry = fileURLToPath(new URL("../../registry", import.meta.url))
const runtimeModules = new Set()
async function bundle(entry, plugin) {
  const result = await build({
    configFile: false, logLevel: "silent", root,
    plugins: [...(plugin ? [plugin] : []), react(), tailwindcss()],
    define: { "process.env.NODE_ENV": JSON.stringify("production"), __FD_PUBLIC_SITE_PREVIEW__: "true" },
    resolve: { alias: { "@": registry } },
    build: { write: false, emptyOutDir: false, cssCodeSplit: false, minify: "oxc", lib: { entry, name: "FlowDesignPreview", formats: ["iife"], fileName: () => "preview-frame-app.js" } },
  })
  const output = Array.isArray(result) ? result.flatMap((item) => item.output) : result.output
  for (const item of output) if (item.type === "chunk") {
    for (const [id, module] of Object.entries(item.modules)) if (module.renderedLength > 0) runtimeModules.add(id)
  }
  return output
}
const legacyItems = await previewLegacyInventory()
const legacyImports = legacyItems.map((item, index) => `import { ${item.imported} as Preview${index} } from ${JSON.stringify(item.path)};`).join("\n")
const legacyMap = legacyItems.map((item, index) => `[${JSON.stringify(item.id)}, [Preview${index}, ${item.fullscreen}]]`).join(",")
const legacyCode = `${legacyImports}\nimport { mountPreview } from ${JSON.stringify(bootstrap)}; const id = location.pathname === "/flow-design/preview-embed/" ? new URLSearchParams(location.search).get("id") : new URLSearchParams(location.hash.slice(1)).get("id"); const item = new Map([${legacyMap}]).get(id); if (!item) throw new Error("Unknown preview item"); mountPreview(...item);`
const virtualEntry = (code) => ({
  name: "flow-design-preview-item-entry",
  resolveId(id) { if (id.endsWith("virtual:preview-item")) return "\0preview-item" },
  load(id) { if (id === "\0preview-item") return code },
})
const outputs = await bundle("virtual:preview-item", virtualEntry(legacyCode))
const frameJs = outputs.find((item) => item.type === "chunk")?.code
const frameCss = outputs.find((item) => item.type === "asset" && item.fileName.endsWith(".css"))?.source
if (!frameJs || !frameCss) throw new Error("Preview frame bundle is incomplete")
// Previews that open in another state on this site than in the Preview app.
const siteDemos = { "pages-initial-setup": { imported: "InitialSetupDemo", path: fileURLToPath(new URL("../src/initial-setup-demo.tsx", import.meta.url)) } }
const pageJs = {}
for (const page of await previewPageInventory()) {
  const item = { ...page, ...siteDemos[page.id] }
  const entryCode = `import { ${item.imported} as Page } from ${JSON.stringify(item.path)}; import { mountPreview } from ${JSON.stringify(bootstrap)}; mountPreview(Page, ${item.fullscreen});`
  const itemOutputs = await bundle("virtual:preview-item", virtualEntry(entryCode))
  const code = itemOutputs.find((output) => output.type === "chunk")?.code
  if (!code) throw new Error(`Preview Page bundle missing: ${item.id}`)
  pageJs[item.id] = code
}
process.stdout.write(JSON.stringify({ frameJs, frameCss: String(frameCss), pageJs, runtimePackages: [...new Set([...runtimeModules].map(packageNameFromModule).filter(Boolean))].sort() }))
