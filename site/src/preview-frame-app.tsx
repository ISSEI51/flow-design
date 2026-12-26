import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import type { ComponentType } from "react"
import { ToastProvider, Toaster } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { GlassProvider } from "@/glass/glass"
import { PreviewLocaleProvider } from "../../preview/src/preview-locale"
import type { PreviewRequest } from "./preview-contract"
import type { Locale } from "./content"
import "../../preview/src/app.css"
import "./preview-frame.css"

/** fullscreen is the field of the preview catalogs (preview/src/catalog.ts): the item shows a whole application screen, which reaches the
 * frame. Every other item gets the page margin of Page Layout. The margin lies inside the frame, so the frame, and with it the media
 * queries of the item, keeps the selected width. */
export function mountPreview(Page: ComponentType<{ locale?: Locale }>, fullscreen: boolean) {
  const mount = document.getElementById("preview-root")
  if (!mount) throw new Error("Missing preview root")
  const root = createRoot(mount)
  let revision = 0
  let activeTokenNames: string[] = []
  let locale: Locale = "ja"
  // Without glass the provider stays with no groups, so switching the surface keeps the state of the page.
  let glass = false
  let rendered = false
  const render = () => root.render(<PreviewLocaleProvider key={locale} locale={locale}><GlassProvider parts={glass ? undefined : []}><ToastProvider key={revision}><TooltipProvider><div className={`min-h-dvh bg-background text-foreground${fullscreen ? "" : " p-4 md:p-6"}`}><Page locale={locale} /></div><Toaster aria-label={locale === "en" ? "Notifications" : undefined} closeLabel={locale === "en" ? "Close notification" : undefined} /></TooltipProvider></ToastProvider></GlassProvider></PreviewLocaleProvider>)
  window.__fdPreviewRender = (request: PreviewRequest) => {
    const html = document.documentElement
    for (const name of activeTokenNames) html.style.removeProperty(name)
    activeTokenNames = []
    html.lang = request.locale
    locale = request.locale
    glass = request.surface === "glass"
    html.classList.toggle("dark", request.theme === "dark")
    html.style.colorScheme = request.theme
    for (const [name, value] of Object.entries(request.type === "reset" ? {} : request.tokens ?? {})) {
      html.style.setProperty(name, value)
      activeTokenNames.push(name)
    }
    if (request.type === "reset") revision++
    // The frame stays empty until the first request, so its first picture has the language, theme and surface of that request. That
    // picture is complete before the frame answers, because the page around it then removes its loading message.
    if (rendered) render()
    else { rendered = true; flushSync(render) }
  }
}

declare global { interface Window { __fdPreviewRender?: (request: PreviewRequest) => void } }
