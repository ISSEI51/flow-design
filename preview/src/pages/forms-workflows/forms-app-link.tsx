import { useId, useState, type ReactNode } from "react"
import { ExternalLink } from "lucide-react"

import { usePreviewLocale } from "../../preview-locale"
import { useFormsText } from "./forms-copy"

const allowedPages = new Set(["customers", "customer-new", "customer", "settings", "contract-new", "import"])

/** Keep standalone hash links; managed previews open a fixed, sandboxed embed in place. */
export function FormsAppLink({ href, children }: { href: string; children: ReactNode }) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const id = useId()
  const [open, setOpen] = useState(false)
  const managed = typeof window !== "undefined" && window.location.pathname.endsWith("/preview-frame/")
  if (!managed) return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-xs text-ui underline underline-offset-4 outline-none focus-visible:focus-ring">
      {children}<ExternalLink aria-hidden="true" className="size-4" /><span className="sr-only">{tr("新しいタブで開く")}</span>
    </a>
  )

  const params = new URLSearchParams(href.split("?")[1] ?? "")
  const page = params.get("page") ?? "customers"
  const record = params.get("id")
  if (!allowedPages.has(page) || (page === "customer" && record !== "cu-1")) return null
  const embed = new URL("../preview-embed/", window.location.href)
  embed.searchParams.set("id", "forms-app")
  embed.searchParams.set("page", page)
  if (page === "customer") embed.searchParams.set("record", "cu-1")
  embed.searchParams.set("locale", locale)
  embed.searchParams.set("theme", document.documentElement.classList.contains("dark") ? "dark" : "light")

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)} className="min-h-10 w-fit rounded-xs text-left text-ui underline underline-offset-4 outline-none focus-visible:focus-ring">
        {children} — {open ? tr("検証画面を閉じる") : tr("検証画面を開く")}
      </button>
      <div id={id} hidden={!open} className="min-w-0 overflow-hidden rounded-lg border border-border">
        {open && (
          <iframe
            src={embed.href}
            sandbox="allow-scripts allow-forms"
            loading="lazy"
            title={tr("営業管理の検証画面")}
            className="h-[min(80dvh,52rem)] min-h-[32rem] w-full bg-background"
          />
        )}
      </div>
    </div>
  )
}
