import { fileURLToPath } from "node:url"
import { build } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { previewPageInventory } from "./preview-page-inventory.mjs"

const bootstrap = fileURLToPath(new URL("../src/preview-frame-app.tsx", import.meta.url))
const legacy = fileURLToPath(new URL("../src/preview-frame-legacy.tsx", import.meta.url))
const root = fileURLToPath(new URL("../", import.meta.url))
const registry = fileURLToPath(new URL("../../registry", import.meta.url))
async function bundle(entry, plugin) {
  const result = await build({
    configFile: false, logLevel: "silent", root,
    plugins: [...(plugin ? [plugin] : []), react(), tailwindcss()],
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    resolve: { alias: { "@": registry } },
    build: { write: false, emptyOutDir: false, cssCodeSplit: false, minify: "oxc", lib: { entry, name: "FlowDesignPreview", formats: ["iife"], fileName: () => "preview-frame-app.js" } },
  })
  return Array.isArray(result) ? result.flatMap((item) => item.output) : result.output
}
const outputs = await bundle(legacy)
const frameJs = outputs.find((item) => item.type === "chunk")?.code
const frameCss = outputs.find((item) => item.type === "asset" && item.fileName.endsWith(".css"))?.source
if (!frameJs || !frameCss) throw new Error("Preview frame bundle is incomplete")
const pageJs = {}
for (const item of await previewPageInventory()) {
  const plugin = {
    name: "flow-design-preview-item-entry",
    resolveId(id) { if (id.endsWith("virtual:preview-item")) return "\0preview-item" },
    load(id) { if (id === "\0preview-item") return `import { ${item.imported} as Page } from ${JSON.stringify(item.path)}; import { mountPreview } from ${JSON.stringify(bootstrap)}; mountPreview(Page);` },
  }
  const itemOutputs = await bundle("virtual:preview-item", plugin)
  const code = itemOutputs.find((output) => output.type === "chunk")?.code
  if (!code) throw new Error(`Preview Page bundle missing: ${item.id}`)
  pageJs[item.id] = code
}
process.stdout.write(JSON.stringify({ frameJs, frameCss: String(frameCss), pageJs }))
