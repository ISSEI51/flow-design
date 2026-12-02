import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { transformWithOxc } from "vite"

const source = (name) => fileURLToPath(new URL(`../src/${name}`, import.meta.url))
const transpile = async (name) => (await transformWithOxc(await readFile(source(name), "utf8"), name)).code

/** The same protocol module and opaque-frame document are served by Vite dev and written into site/dist. */
export async function createPreviewArtifacts() {
  const protocolJs = await transpile("preview-contract.ts")
  const childJs = (await transpile("preview-child.ts")).replaceAll(/\bexport\s*\{\s*\};?/g, "")
  const inlineProtocol = protocolJs.replaceAll(/\bexport\s+/g, "")
  const frameHtml = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Flow Design preview connection</title><style>body{font:14px system-ui;margin:1rem;color:#202020;background:#fff}</style></head><body><output id="preview-status">Ready</output><script>\n${inlineProtocol}\n${childJs}\n</script></body></html>`
  return { protocolJs, frameHtml }
}
