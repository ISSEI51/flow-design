import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { GlassProvider } from "@/glass/glass"

import { App } from "./app"
import { surfaceParts } from "./preview-surface"
import { PreviewLocaleProvider, type PreviewLocale } from "./preview-locale"
import "./app.css"

const parts = surfaceParts(window.location.search)
const locale: PreviewLocale = new URLSearchParams(window.location.search).get("locale") === "en" ? "en" : "ja"
document.documentElement.lang = locale

const app = <App locale={locale} />

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PreviewLocaleProvider locale={locale}>
      {parts ? <GlassProvider parts={parts}>{app}</GlassProvider> : app}
    </PreviewLocaleProvider>
  </StrictMode>
)
