import type { PreviewRequest } from "./preview-contract"

// The build inlines this script together with the shared protocol functions. No external module is fetched by the opaque-origin frame.
declare const previewChannel: "flow-design-preview"
declare const previewPath: "/flow-design/preview-frame/"
declare function isControlledPreviewUrl(href: string, origin: string): boolean
declare function isPreviewRequest(value: unknown): value is PreviewRequest

const physicalUrl = new URL(window.location.href)
const expectedParentOrigin = physicalUrl.origin
const parameters = new URLSearchParams(physicalUrl.hash.slice(1))
const id = parameters.get("id")
const generation = parameters.get("generation")
if (!isControlledPreviewUrl(physicalUrl.href, expectedParentOrigin) || physicalUrl.pathname !== previewPath || !id || !generation || window.parent === window) throw new Error("Invalid preview document")

const output = document.getElementById("preview-status")
window.addEventListener("message", (event) => {
  if (event.origin !== expectedParentOrigin || event.source !== window.parent || !isPreviewRequest(event.data)) return
  const request = event.data
  if (request.id !== id || request.generation !== generation) return
  const respond = () => {
    if (output) output.textContent = request.type === "reset" ? "Ready" : `${request.locale} / ${request.theme} / ${request.state ?? "default"}`
    window.parent.postMessage({ channel: previewChannel, version: 1, type: "applied", id, generation, requestId: request.requestId }, expectedParentOrigin)
  }
  // A controlled delayed state exercises stale-response handling without loading untrusted content.
  if (request.state === "delayed") window.setTimeout(respond, 180)
  else respond()
})
window.parent.postMessage({ channel: previewChannel, version: 1, type: "ready", id, generation }, expectedParentOrigin)
