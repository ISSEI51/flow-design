import type { Locale } from "./content"

export type PreviewTheme = "light" | "dark"
export type PreviewRequest = { channel: "flow-design-preview"; version: 1; id: string; type: "configure" | "reset"; locale: Locale; theme: PreviewTheme; state?: string; width?: number }
export type PreviewResponse = { channel: "flow-design-preview"; version: 1; id: string; type: "ready" | "error"; message?: string }

export function isPreviewResponse(value: unknown): value is PreviewResponse {
  if (!value || typeof value !== "object") return false
  const item = value as Record<string, unknown>
  return item.channel === "flow-design-preview" && item.version === 1 && typeof item.id === "string" && item.id.length > 0 && item.id.length <= 128 && (item.type === "ready" || item.type === "error") && (item.message === undefined || (typeof item.message === "string" && item.message.length <= 500))
}
export function isPreviewRequest(value: unknown): value is PreviewRequest {
  if (!value || typeof value !== "object") return false
  const item = value as Record<string, unknown>
  return item.channel === "flow-design-preview" && item.version === 1 && typeof item.id === "string" && item.id.length > 0 && item.id.length <= 128 && (item.type === "configure" || item.type === "reset") && (item.locale === "ja" || item.locale === "en") && (item.theme === "light" || item.theme === "dark") && (item.state === undefined || (typeof item.state === "string" && item.state.length <= 128)) && (item.width === undefined || (typeof item.width === "number" && Number.isInteger(item.width) && item.width >= 320 && item.width <= 2560))
}
export function sendPreview(frame: HTMLIFrameElement, origin: string, request: PreviewRequest): void {
  if (new URL(frame.src).origin !== origin || !isPreviewRequest(request) || !frame.contentWindow) throw new Error("Invalid preview target or request")
  frame.contentWindow.postMessage(request, origin)
}
export function receivePreview(event: MessageEvent, frame: HTMLIFrameElement, origin: string, id: string): PreviewResponse | null {
  return event.origin === origin && event.source === frame.contentWindow && isPreviewResponse(event.data) && event.data.id === id ? event.data : null
}
