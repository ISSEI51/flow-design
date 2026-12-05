import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { App } from "./app"
import { PreviewLocaleProvider, type PreviewLocale } from "./preview-locale"
import "./app.css"

const locale: PreviewLocale = new URLSearchParams(window.location.search).get("locale") === "en" ? "en" : "ja"
document.documentElement.lang = locale

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PreviewLocaleProvider locale={locale}>
      <App locale={locale} />
    </PreviewLocaleProvider>
  </StrictMode>
)
