// This document is used only by fixed public examples nested inside a managed preview.
// The outer managed iframe retains the separate postMessage protocol and sandbox.
const query = new URLSearchParams(window.location.search)
const allowedKeys = new Set(["id", "locale", "theme", "page", "record", "type", "width", "align", "view"])
const uniqueKeys = [...query.keys()].every((key) => allowedKeys.has(key) && query.getAll(key).length === 1)
const id = query.get("id")
const locale = query.get("locale")
const theme = query.get("theme")
const page = query.get("page")
const record = query.get("record")
const type = query.get("type")
const width = query.get("width")
const align = query.get("align")
const view = query.get("view")

const inSet = (value: string | null, values: string[]) => value === null || values.includes(value)
const structurePages = ["customers", "login"]
const headerPages = ["reservations", "customers", "staff"]
const hybridPages = ["leads", "customers", "deals", "quotes", "contracts", "renewals", "cancellations", "invoices", "payments", "sales-report", "contract-report", "settings"]
const bottomPages = ["home", "explore", "bookings", "account"]
const layoutWidths = ["full", "wide", "standard", "focused", "compact"]
const structureRoute = id === "structure-app" && !record && !type && !width && !align && !view && inSet(page, structurePages)
const shellRoute = id === "shell-examples" && !record && !view && (
  (type === "header" && inSet(page, headerPages) && !width && !align) ||
  (type === "hybrid" && inSet(page, hybridPages) && !width && !align) ||
  (type === "bottom" && inSet(page, bottomPages) && !width && !align) ||
  (type === "minimal" && !page && !width && !align) ||
  (type === "layout" && !page && inSet(width, layoutWidths) && inSet(align, ["start", "center"]))
)
const formsPages = ["customers", "customer-new", "customer", "settings", "contract-new", "import"]
const formsRoute = id === "forms-app" && formsPages.includes(page ?? "") && !type && !width && !align && !view && (page === "customer" ? record === "cu-1" : !record)
const browsingRoute = id === "browsing-app" && page === "customers" && !record && !type && !width && !align && (view === null || view === "board")
const analysisRoute = id === "analysis-app" && (page === "business" || page === "retention" || page === "operations") && !record && !type && !width && !align && !view
// The Sidebar docs show the business app example at 390px and open it in place from the managed frame.
const appRoute = id === "app" && (page === "home" || page === "customers") && !record && !type && !width && !align && !view
const valid = uniqueKeys && (locale === "ja" || locale === "en") && (theme === "light" || theme === "dark") && (structureRoute || shellRoute || formsRoute || browsingRoute || analysisRoute || appRoute)
const output = document.getElementById("preview-status")
// The controlled demos handle submit with React. Prevent native navigation if a handler fails.
document.addEventListener("submit", (event) => event.preventDefault(), { capture: true })
const showError = () => {
  if (!output) return
  output.textContent = locale === "ja" ? "プレビューを表示できません" : "Preview unavailable"
  output.removeAttribute("aria-hidden")
  output.setAttribute("role", "alert")
  output.setAttribute("data-error", "true")
}

if (!valid) {
  showError()
} else {
  // These existing app routers read the hash on first render. Only validated
  // fixed page/view values become a route; later in-app hash navigation remains theirs.
  if (browsingRoute) window.location.hash = `#/browsing-app?page=customers${view === "board" ? "&view=board" : ""}`
  if (analysisRoute) window.location.hash = `#/analysis-app?page=${page}`
  if (appRoute) window.location.hash = `#/app?page=${page}`
  // The script is a fixed artifact generated from the existing public catalog; no query value becomes a URL.
  const app = document.createElement("script")
  app.src = "/flow-design/preview-frame-app.js"
  app.addEventListener("load", () => {
    if (typeof window.__fdPreviewRender !== "function") {
      showError()
      return
    }
    window.__fdPreviewRender({ channel: "flow-design-preview", version: 1, type: "configure", id: id!, generation: "embed", requestId: "initial", locale: locale as "ja" | "en", theme: theme as "light" | "dark" })
  })
  app.addEventListener("error", showError)
  document.head.append(app)
}
