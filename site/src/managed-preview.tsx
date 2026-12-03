import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react"
import { connectPreview, type PreviewOptions, type PreviewTheme, type PreviewTokens } from "./preview-contract"
import type { Locale } from "./content"
import "./managed-preview.css"

export type ManagedPreviewStatus = "loading" | "ready" | "error"
export type ManagedPreviewHandle = { reset: () => void }
export type ManagedPreviewProps = {
  id: string
  locale: Locale
  theme: PreviewTheme
  width?: number
  state?: string
  brand?: "neutral" | "blue" | "violet"
  tokens?: PreviewTokens
  title?: string
  onStatus?: (status: ManagedPreviewStatus) => void
}

export const previewBrandTokens: Record<NonNullable<ManagedPreviewProps["brand"]>, PreviewTokens> = {
  neutral: {}, blue: { "--primary": "#1e40af", "--primary-foreground": "#ffffff" }, violet: { "--primary": "#6d28d9", "--primary-foreground": "#ffffff" },
}

// These catalog demos contain native forms whose React submit handlers need sandbox permission.
// The child still prevents native navigation and enforces form-action 'none'.
const formPreviewIds = new Set([
  "button", "customer-form", "combobox", "date-picker", "multi-select", "report-filter", "app", "sidebar", "tabs", "dialog", "drawer", "sheet",
  "structure-app", "browsing-app", "form-layout", "create-edit", "unsaved-changes", "confirmation", "multi-step", "forms-app", "forms-checks",
  "authentication", "settings", "onboarding", "permission-states", "system-states", "account-app", "patterns-integration",
  "reference-app", "pages-record-create", "pages-record-edit", "pages-record-create-sheet", "pages-contract-registration",
  "pages-profile-settings", "pages-organization-settings", "pages-notification-settings",
  "pages-sign-in", "pages-sign-up", "pages-account-recovery", "pages-initial-setup",
  "pages-member-management", "pages-role-management",
])

export const ManagedPreview = forwardRef<ManagedPreviewHandle, ManagedPreviewProps>(function ManagedPreview(props, ref) {
  const wrapper = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const connection = useRef<ReturnType<typeof connectPreview> | null>(null)
  const options = useRef<PreviewOptions>({ locale: props.locale, theme: props.theme })
  const callback = useRef(props.onStatus)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [active, setActive] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<ManagedPreviewStatus>("loading")
  const [fullscreen, setFullscreen] = useState(false)
  const focusBeforeFullscreen = useRef<HTMLElement | null>(null)
  callback.current = props.onStatus
  const tokens = JSON.stringify({ ...previewBrandTokens[props.brand ?? "neutral"], ...props.tokens })
  options.current = { locale: props.locale, theme: props.theme, state: props.state, width: props.width, tokens: JSON.parse(tokens) as PreviewTokens }

  const update = (next: ManagedPreviewStatus) => { setStatus(next); callback.current?.(next) }
  const clearTimer = () => { if (timer.current) clearTimeout(timer.current); timer.current = null }
  const send = (type: "configure" | "reset") => {
    const current = connection.current
    if (!current?.isReady()) return
    clearTimer()
    update("loading")
    try { current.request(type, type === "reset" ? { ...options.current, tokens: undefined, state: undefined } : options.current) }
    catch { update("error"); return }
    timer.current = setTimeout(() => update("error"), 15_000)
  }

  useImperativeHandle(ref, () => ({ reset: () => send("reset") }))
  useEffect(() => {
    const target = wrapper.current
    if (!target) return
    const observer = new IntersectionObserver(([entry]) => setActive(entry.isIntersecting), { rootMargin: "200px" })
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!active || !frame.current) return
    update("loading")
    const current = connectPreview(frame.current, props.id, () => send("configure"), (response) => {
      clearTimer(); update(response.type === "applied" ? "ready" : "error")
    })
    connection.current = current
    timer.current = setTimeout(() => update("error"), 15_000)
    return () => { clearTimer(); current.disconnect(); if (connection.current === current) connection.current = null }
  }, [active, props.id, attempt])
  useEffect(() => { if (connection.current?.isReady()) send("configure") }, [props.locale, props.theme, props.state, props.width, tokens])
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) { setFullscreen(false); focusBeforeFullscreen.current?.focus() } }
    document.addEventListener("fullscreenchange", onChange)
    return () => document.removeEventListener("fullscreenchange", onChange)
  }, [])
  const toggleFullscreen = async () => {
    if (document.fullscreenElement === wrapper.current) { await document.exitFullscreen(); return }
    focusBeforeFullscreen.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    await wrapper.current?.requestFullscreen()
    setFullscreen(true)
  }
  const text = props.locale === "ja" ? { loading: "プレビューを読み込んでいます", error: "プレビューを表示できません", retry: "再読み込み", reset: "初期化", fullscreen: "全画面", exit: "全画面を終了" } : { loading: "Loading preview", error: "Preview unavailable", retry: "Reload preview", reset: "Reset", fullscreen: "Full screen", exit: "Exit full screen" }
  return <div className="managed-preview" ref={wrapper} data-status={status}>
    <div className="managed-preview-actions"><button type="button" onClick={() => send("reset")} disabled={status !== "ready"}>{text.reset}</button><button type="button" onClick={toggleFullscreen}>{fullscreen ? text.exit : text.fullscreen}</button></div>
    <div className="managed-preview-viewport">
      {active && <iframe key={`${props.id}-${attempt}`} ref={frame} sandbox={formPreviewIds.has(props.id) ? "allow-scripts allow-forms" : "allow-scripts"} loading="lazy" title={props.title ?? `${props.id} preview`} style={{ width: props.width ?? "100%" }} />}
      {active && status !== "ready" && <div className="managed-preview-status" role={status === "error" ? "alert" : "status"}>{text[status]}{status === "error" && <button type="button" onClick={() => setAttempt((value) => value + 1)}>{text.retry}</button>}</div>}
    </div>
  </div>
})
