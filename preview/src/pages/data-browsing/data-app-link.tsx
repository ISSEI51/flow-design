import { useId, useState, type ReactNode } from "react"

import { usePreviewLocale } from "../../preview-locale"
import { AppLink } from "./doc-parts"

type FixedRoute = { id: "browsing-app" | "analysis-app"; page: "customers" | "business" | "retention" | "operations"; view?: "board" }
const fixedRoutes: Record<string, FixedRoute> = {
  "#/browsing-app?page=customers": { id: "browsing-app", page: "customers" },
  "#/browsing-app?page=customers&view=board": { id: "browsing-app", page: "customers", view: "board" },
  "#/analysis-app?page=business": { id: "analysis-app", page: "business" },
  "#/analysis-app?page=retention": { id: "analysis-app", page: "retention" },
  "#/analysis-app?page=operations": { id: "analysis-app", page: "operations" },
}

/** Standalone links retain their hash route; managed previews open fixed examples in place. */
export function DataAppLink({ href, children }: { href: string; children: ReactNode }) {
  const locale = usePreviewLocale()
  const regionId = useId()
  const [open, setOpen] = useState(false)
  const managed = typeof window !== "undefined" && window.location.pathname.endsWith("/preview-frame/")
  if (!managed) return <AppLink href={href}>{children}</AppLink>

  const route = fixedRoutes[href]
  if (!route) return null
  const embed = new URL("../preview-embed/", window.location.href)
  embed.searchParams.set("id", route.id)
  embed.searchParams.set("page", route.page)
  if (route.view) embed.searchParams.set("view", route.view)
  embed.searchParams.set("locale", locale)
  embed.searchParams.set("theme", document.documentElement.classList.contains("dark") ? "dark" : "light")

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <button type="button" aria-expanded={open} aria-controls={regionId} onClick={() => setOpen((value) => !value)} className="min-h-10 w-fit rounded-xs text-left text-ui underline underline-offset-4 outline-none focus-visible:focus-ring">
        {children} — {open ? (locale === "en" ? "Close example" : "例を閉じる") : (locale === "en" ? "Open example" : "例を開く")}
      </button>
      <div id={regionId} hidden={!open} className="min-w-0 overflow-hidden rounded-lg border border-border">
        {open && (
          <iframe
            src={embed.href}
            sandbox={route.id === "browsing-app" ? "allow-scripts allow-forms" : "allow-scripts"}
            loading="lazy"
            title={locale === "en" ? "Sales management demo" : "営業管理の検証画面"}
            className="h-[min(80dvh,52rem)] min-h-[32rem] w-full bg-background"
          />
        )}
      </div>
    </div>
  )
}
