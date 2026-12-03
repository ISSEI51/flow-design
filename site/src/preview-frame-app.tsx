import { createRoot } from "react-dom/client"
import type { ComponentType } from "react"
import { ToastProvider, Toaster } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { catalog } from "../../preview/src/catalog"
import type { PreviewRequest } from "./preview-contract"
import type { Locale } from "./content"
import "../../preview/src/app.css"
import "./preview-frame.css"

const id = new URLSearchParams(location.hash.slice(1)).get("id")
const entry = catalog.find((item) => item.id === id && !item.hidden)
const mount = document.getElementById("preview-root")
if (!entry || !mount) throw new Error("Unknown preview item")
const root = createRoot(mount)
let revision = 0
let activeTokenNames: string[] = []

function render() {
  const Page = entry!.page as ComponentType<{ locale?: Locale }>
  root.render(<ToastProvider><TooltipProvider><div className="min-h-dvh bg-background text-foreground" key={revision}><Page locale={locale} /></div><Toaster /></TooltipProvider></ToastProvider>)
}

let locale: Locale = "ja"
function configure(request: PreviewRequest) {
  const html = document.documentElement
  for (const name of activeTokenNames) html.style.removeProperty(name)
  activeTokenNames = []
  html.lang = request.locale
  locale = request.locale
  html.classList.toggle("dark", request.theme === "dark")
  html.style.colorScheme = request.theme
  for (const [name, value] of Object.entries(request.type === "reset" ? {} : request.tokens ?? {})) {
    html.style.setProperty(name, value)
    activeTokenNames.push(name)
  }
  if (request.type === "reset") revision++
  render()
}

declare global { interface Window { __fdPreviewRender?: (request: PreviewRequest) => void } }
window.__fdPreviewRender = configure
render()
