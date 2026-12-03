import { fileURLToPath } from "node:url"
import { build } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

const result = await build({
  configFile: false,
  logLevel: "silent",
  root: fileURLToPath(new URL("../", import.meta.url)),
  plugins: [react(), tailwindcss()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  resolve: { alias: { "@": fileURLToPath(new URL("../../registry", import.meta.url)) } },
  build: { write: false, emptyOutDir: false, cssCodeSplit: false, minify: "oxc", lib: { entry: fileURLToPath(new URL("../src/preview-frame-app.tsx", import.meta.url)), name: "FlowDesignPreview", formats: ["iife"], fileName: () => "preview-frame-app.js" } },
})
const outputs = Array.isArray(result) ? result.flatMap((item) => item.output) : result.output
const frameJs = outputs.find((item) => item.type === "chunk")?.code
const frameCss = outputs.find((item) => item.type === "asset" && item.fileName.endsWith(".css"))?.source
if (!frameJs || !frameCss) throw new Error("Preview frame bundle is incomplete")
process.stdout.write(JSON.stringify({ frameJs, frameCss: String(frameCss) }))
