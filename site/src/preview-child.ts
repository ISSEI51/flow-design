import type { PreviewRequest } from "./preview-contract"

// The build inlines this script together with the shared protocol functions. No external module is fetched by the opaque-origin frame.
declare const previewChannel: "flow-design-preview"
declare const previewPath: "/flow-design/preview-frame/"
declare const previewPageIds: Set<string>
declare function isControlledPreviewUrl(href: string, origin: string): boolean
declare function isPreviewRequest(value: unknown): value is PreviewRequest

const physicalUrl = new URL(window.location.href)
const expectedParentOrigin = physicalUrl.origin
const parameters = new URLSearchParams(physicalUrl.hash.slice(1))
const id = parameters.get("id")
const generation = parameters.get("generation")
if (!isControlledPreviewUrl(physicalUrl.href, expectedParentOrigin) || physicalUrl.pathname !== previewPath || !id || !generation || window.parent === window) throw new Error("Invalid preview document")

const output = document.getElementById("preview-status")
// The controlled demos handle submit with React. Prevent any native navigation even if a handler fails.
document.addEventListener("submit", (event) => event.preventDefault(), { capture: true })
const appScript = document.createElement("script")
appScript.id = "preview-app"
appScript.src = previewPageIds.has(id) ? `/flow-design/preview-pages/${id}.js` : "/flow-design/preview-frame-app.js"
appScript.addEventListener("load", () => {
  if (typeof window.__fdPreviewRender !== "function") { if (output) output.textContent = "Preview unavailable"; return }
  window.parent.postMessage({ channel: previewChannel, version: 1, type: "ready", id, generation }, expectedParentOrigin)
})
appScript.addEventListener("error", () => { if (output) output.textContent = "Preview unavailable" })
// Without its CSS the preview would show a wrong screen. The page around the frame then reports that the preview is missing.
if (document.querySelector<HTMLLinkElement>("link[rel=stylesheet]")?.sheet) document.head.append(appScript)
else if (output) output.textContent = "Preview unavailable"
let latestRequestId: string | null = null
let delayedResponse: number | null = null
window.addEventListener("message", (event) => {
  if (event.origin !== expectedParentOrigin || event.source !== window.parent || !isPreviewRequest(event.data)) return
  const request = event.data
  if (request.id !== id || request.generation !== generation) return
  latestRequestId = request.requestId
  if (delayedResponse !== null) window.clearTimeout(delayedResponse)
  delayedResponse = null
  const respond = () => {
    if (latestRequestId !== request.requestId) return
    try {
      if (typeof window.__fdPreviewRender !== "function") throw new Error("Preview unavailable")
      window.__fdPreviewRender(request)
      if (output) output.textContent = request.type === "reset" ? "Ready" : `${request.locale} / ${request.theme} / ${request.state ?? "default"}`
      window.parent.postMessage({ channel: previewChannel, version: 1, type: "applied", id, generation, requestId: request.requestId }, expectedParentOrigin)
    } catch {
      if (output) output.textContent = "Preview unavailable"
      window.parent.postMessage({ channel: previewChannel, version: 1, type: "error", id, generation, requestId: request.requestId, message: "Preview unavailable" }, expectedParentOrigin)
    }
  }
  // A controlled delayed state exercises stale-response handling without loading untrusted content.
  if (request.state === "delayed") delayedResponse = window.setTimeout(respond, 180)
  else respond()
})
