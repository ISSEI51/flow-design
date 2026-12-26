import type { Locale } from "./content"

export const previewChannel = "flow-design-preview"
export const previewPath = "/flow-design/preview-frame/"
export type PreviewTheme = "light" | "dark"
export type PreviewSurface = "solid" | "glass"
export type PreviewSignal = { channel: typeof previewChannel; version: 1; type: "ready"; id: string; generation: string }
export type PreviewTokens = Partial<Record<PreviewTokenName, string>>
export type PreviewRequest = { channel: typeof previewChannel; version: 1; type: "configure" | "reset"; id: string; generation: string; requestId: string; locale: Locale; theme: PreviewTheme; surface?: PreviewSurface; state?: string; width?: number; tokens?: PreviewTokens }
export type PreviewResponse = { channel: typeof previewChannel; version: 1; type: "applied" | "error"; id: string; generation: string; requestId: string; message?: string }
export type PreviewOptions = Pick<PreviewRequest, "locale" | "theme" | "surface" | "state" | "width" | "tokens">

// Catalog IDs whose controlled demos contain native forms handled by React.
export const previewFormIds = new Set([
  "button", "customer-form", "combobox", "date-picker", "multi-select", "report-filter", "app", "sidebar", "tabs", "dialog", "drawer", "sheet",
  // App Shell embeds the controlled structure-app login and customer forms; sandbox restrictions inherit into nested frames.
  "app-shell", "structure-app", "browsing-app", "form-layout", "create-edit", "unsaved-changes", "confirmation", "multi-step", "import-export", "forms-app",
  // These public Data Browsing docs embed the controlled browsing-app form routes.
  "search-filter", "list-detail", "bulk-actions", "view-switching", "data-states",
  "authentication", "settings", "onboarding", "permission-states", "system-states", "account-app",
  // The Data Management previews share routes: list and detail can navigate to create/edit forms.
  "reference-app", "pages-data-list", "pages-record-detail", "pages-record-create", "pages-record-edit", "pages-record-create-sheet", "pages-contract-registration",
  "pages-profile-settings", "pages-organization-settings", "pages-notification-settings",
  "pages-sign-in", "pages-sign-up", "pages-account-recovery", "pages-initial-setup",
  "pages-member-management", "pages-role-management",
])

// These names come from registry/foundation/theme.css. Values are data, never arbitrary CSS.
export const previewColorTokens = [
  "--fd-neutral-0", "--fd-neutral-100", "--fd-neutral-200", "--fd-neutral-400", "--fd-neutral-500", "--fd-neutral-800", "--fd-neutral-900",
  "--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground", "--primary", "--primary-foreground", "--secondary", "--secondary-foreground", "--muted", "--muted-foreground", "--accent", "--accent-foreground", "--border", "--border-strong", "--input", "--ring", "--destructive", "--destructive-foreground", "--success", "--success-foreground", "--warning", "--warning-foreground", "--info", "--info-foreground", "--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5", "--sidebar", "--sidebar-foreground", "--sidebar-primary", "--sidebar-primary-foreground", "--sidebar-accent", "--sidebar-accent-foreground", "--sidebar-border", "--sidebar-ring",
] as const
export const previewRadiusTokens = ["--fd-radius-xs", "--fd-radius-sm", "--fd-radius-md", "--fd-radius-lg", "--fd-radius-xl", "--fd-radius-2xl", "--radius"] as const
export const previewFontChoices = ["ui-sans-serif, system-ui, sans-serif, \"Apple Color Emoji\", \"Segoe UI Emoji\", \"Segoe UI Symbol\", \"Noto Color Emoji\"", "ui-sans-serif, system-ui, sans-serif", "Arial, sans-serif", "Georgia, serif", "ui-monospace, monospace"] as const
export type PreviewTokenName = typeof previewColorTokens[number] | typeof previewRadiusTokens[number] | "--fd-font-sans"
const colorKeys = new Set<string>(previewColorTokens)
const radiusKeys = new Set<string>(previewRadiusTokens)
export function isPreviewTokens(value: unknown): value is PreviewTokens {
  const item = record(value)
  if (!item) return false
  const entries = Object.entries(item)
  return entries.length <= 64 && entries.every(([key, entry]) =>
    (colorKeys.has(key) && typeof entry === "string" && /^#[0-9a-fA-F]{6}$/.test(entry)) ||
    (radiusKeys.has(key) && typeof entry === "string" && /^(?:0|[01](?:\.\d{1,3})?|2(?:\.0{1,3})?)rem$/.test(entry)) ||
    (key === "--fd-font-sans" && previewFontChoices.includes(entry as typeof previewFontChoices[number]))
  )
}

const token = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9-]{1,128}$/.test(value)
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null
const envelope = (item: Record<string, unknown>) => item.channel === previewChannel && item.version === 1 && token(item.id) && token(item.generation)
const isPreviewSandbox = (frame: HTMLIFrameElement, id: string) => frame.getAttribute("sandbox") === "allow-scripts" || (previewFormIds.has(id) && frame.getAttribute("sandbox") === "allow-scripts allow-forms")

/** Production is the existing GitHub Pages project host. Loopback ports are limited to local development and tests. */
export function isTrustedSiteOrigin(origin: string): boolean {
  return origin === "https://issei51.github.io" || /^http:\/\/127\.0\.0\.1:(5198|5199|5200)$/.test(origin)
}
export function isControlledPreviewUrl(href: string, parentOrigin: string): boolean {
  try {
    const url = new URL(href)
    const hash = new URLSearchParams(url.hash.slice(1))
    return isTrustedSiteOrigin(parentOrigin) && url.origin === parentOrigin && url.pathname === previewPath && !url.search && hash.size === 2 && token(hash.get("id")) && token(hash.get("generation"))
  } catch { return false }
}
export function isPreviewSignal(value: unknown): value is PreviewSignal {
  const item = record(value)
  return !!item && envelope(item) && item.type === "ready"
}
export function isPreviewRequest(value: unknown): value is PreviewRequest {
  const item = record(value)
  return !!item && envelope(item) && token(item.requestId) && (item.type === "configure" || item.type === "reset") && (item.locale === "ja" || item.locale === "en") && (item.theme === "light" || item.theme === "dark") && (item.surface === undefined || item.surface === "solid" || item.surface === "glass") && (item.state === undefined || (typeof item.state === "string" && item.state.length <= 128)) && (item.width === undefined || (typeof item.width === "number" && Number.isInteger(item.width) && item.width >= 320 && item.width <= 2560)) && (item.tokens === undefined || isPreviewTokens(item.tokens))
}
export function isPreviewResponse(value: unknown): value is PreviewResponse {
  const item = record(value)
  return !!item && envelope(item) && token(item.requestId) && (item.type === "applied" || item.type === "error") && (item.message === undefined || (typeof item.message === "string" && item.message.length <= 500))
}

/** Opaque-origin frames report event.origin as "null"; source, URL, generation, and request ID provide the remaining checks. */
export function receivePreview(event: MessageEvent, frame: HTMLIFrameElement, expectedHref: string, id: string, generation: string, requestId: string): PreviewResponse | null {
  return frame.isConnected && isPreviewSandbox(frame, id) && frame.src === expectedHref && isControlledPreviewUrl(expectedHref, window.location.origin) && event.origin === "null" && event.source === frame.contentWindow && isPreviewResponse(event.data) && event.data.id === id && event.data.generation === generation && event.data.requestId === requestId ? event.data : null
}

export function connectPreview(frame: HTMLIFrameElement, id: string, onReady: () => void, onResponse: (response: PreviewResponse) => void) {
  const parentOrigin = window.location.origin
  if (!isTrustedSiteOrigin(parentOrigin) || !token(id) || !isPreviewSandbox(frame, id)) throw new Error("Invalid preview host or sandbox")
  let generation = crypto.randomUUID()
  let requestId: string | null = null
  let ready = false
  let connected = true
  let loadPhase: "initial" | "connected" | "blank" | "reconnecting" = "initial"
  let expectedHref = ""
  const setSource = () => {
    const url = new URL(previewPath, parentOrigin)
    url.hash = new URLSearchParams({ id, generation }).toString()
    expectedHref = url.href
    frame.src = expectedHref
  }
  const onLoad = () => {
    if (!connected || !frame.isConnected) return
    if (loadPhase === "initial" || loadPhase === "reconnecting") { loadPhase = "connected"; return }
    if (loadPhase === "blank") { loadPhase = "reconnecting"; setSource(); return }
    generation = crypto.randomUUID(); requestId = null; ready = false
    loadPhase = "blank"
    frame.src = "about:blank"
  }
  const onMessage = (event: MessageEvent) => {
    if (!connected || !frame.isConnected || !isPreviewSandbox(frame, id) || frame.src !== expectedHref || event.origin !== "null" || event.source !== frame.contentWindow) return
    if (isPreviewSignal(event.data) && event.data.id === id && event.data.generation === generation) {
      ready = true
      onReady()
      // The frame shows nothing before its first request. A caller that sends none at the ready signal gets the default picture. The answer
      // to it is not reported, because the caller did not ask.
      if (connected && ready && !requestId) post({ channel: previewChannel, version: 1, type: "reset", id, generation, requestId: crypto.randomUUID(), locale: "ja", theme: "light" })
      return
    }
    if (!ready || !requestId) return
    const response = receivePreview(event, frame, expectedHref, id, generation, requestId)
    if (response) onResponse(response)
  }
  frame.addEventListener("load", onLoad)
  window.addEventListener("message", onMessage)
  setSource()
  const observer = new MutationObserver((changes) => {
    if (!frame.isConnected) { disconnect(); return }
    if (changes.some((change) => change.target === frame && change.type === "attributes" && change.attributeName === "src")) { ready = false; requestId = null }
  })
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] })
  function disconnect() {
    if (!connected) return
    connected = false; ready = false; requestId = null
    frame.removeEventListener("load", onLoad)
    window.removeEventListener("message", onMessage)
    observer.disconnect()
  }
  function post(next: PreviewRequest) {
    // An opaque origin cannot be named as targetOrigin. No confidential data or untrusted URL is allowed in this channel.
    frame.contentWindow?.postMessage(next, "*")
  }
  function request(type: PreviewRequest["type"], options: PreviewOptions): string {
    if (!connected || !ready || !frame.isConnected || !isPreviewSandbox(frame, id) || frame.src !== expectedHref || !frame.contentWindow) throw new Error("Preview is not connected")
    const next: PreviewRequest = { channel: previewChannel, version: 1, type, id, generation, requestId: crypto.randomUUID(), ...options }
    if (!isPreviewRequest(next)) throw new Error("Invalid preview request")
    requestId = next.requestId
    post(next)
    return requestId
  }
  return { request, disconnect, isReady: () => ready, currentRequestId: () => requestId, generation: () => generation }
}
