import { createRoot } from "react-dom/client"
import type { ComponentType } from "react"
import { ToastProvider, Toaster } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { PreviewLocaleProvider } from "../../preview/src/preview-locale"
import type { PreviewRequest } from "./preview-contract"
import type { Locale } from "./content"
import "../../preview/src/app.css"
import "./preview-frame.css"

export function mountPreview(Page: ComponentType<{ locale?: Locale }>) {
  const mount = document.getElementById("preview-root")
  if (!mount) throw new Error("Missing preview root")
  const root = createRoot(mount)
  let revision = 0
  let activeTokenNames: string[] = []
  let locale: Locale = "ja"
  const render = () => root.render(<PreviewLocaleProvider key={locale} locale={locale}><ToastProvider key={revision}><TooltipProvider><div className="min-h-dvh bg-background text-foreground"><Page locale={locale} /></div><Toaster aria-label={locale === "en" ? "Notifications" : undefined} closeLabel={locale === "en" ? "Close notification" : undefined} /></TooltipProvider></ToastProvider></PreviewLocaleProvider>)
  window.__fdPreviewRender = (request: PreviewRequest) => {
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
  render()
}

declare global { interface Window { __fdPreviewRender?: (request: PreviewRequest) => void } }
