import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { transformWithOxc } from "vite"
import { execFile } from "node:child_process"
import { promisify } from "node:util"

const source = (name) => fileURLToPath(new URL(`../src/${name}`, import.meta.url))
const transpile = async (name) => (await transformWithOxc(await readFile(source(name), "utf8"), name)).code

/** The same protocol module and opaque-frame document are served by Vite dev and written into site/dist. */
export async function createPreviewArtifacts() {
  const protocolJs = await transpile("preview-contract.ts")
  const childJs = (await transpile("preview-child.ts")).replaceAll(/\bexport\s*\{\s*\};?/g, "")
  const embedJs = (await transpile("preview-embed.ts")).replaceAll(/\bexport\s*\{\s*\};?/g, "")
  const inlineProtocol = protocolJs.replaceAll(/\bexport\s+/g, "")
  // Build in a child process: Vite's React transform reads NODE_ENV globally, while the dev server must retain its own environment.
  const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(new URL("./build-preview-bundle.mjs", import.meta.url))], { env: { ...process.env, NODE_ENV: "production" }, maxBuffer: 128 * 1024 * 1024 })
  const { frameJs, frameCss, pageJs, runtimePackages } = JSON.parse(stdout)
  if (!frameJs || !frameCss || !pageJs || Object.keys(pageJs).length < 20) throw new Error("Preview frame bundle is incomplete")
  const frameHtml = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="form-action 'none'"><title>Flow Design preview</title><link rel="stylesheet" href="/flow-design/preview-frame-app.css" onerror="this.remove()"></head><body><output id="preview-status" aria-hidden="true">Ready</output><div id="preview-root"></div><script>\n${inlineProtocol}\nconst previewPageIds = new Set(${JSON.stringify(Object.keys(pageJs))});\n${childJs}\n</script></body></html>`
  const embedHtml = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="form-action 'none'"><title>Flow Design embedded example</title><link rel="stylesheet" href="/flow-design/preview-frame-app.css"></head><body><output id="preview-status" aria-hidden="true">Ready</output><div id="preview-root"></div><script>\n${embedJs}\n</script></body></html>`
  return { protocolJs, frameHtml, embedHtml, frameJs, frameCss: String(frameCss), pageJs, runtimePackages }
}
