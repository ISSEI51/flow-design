import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react"
import { connectPreview, previewFormIds, previewPath, type PreviewOptions, type PreviewSurface, type PreviewTheme, type PreviewTokens } from "./preview-contract"
import { Button } from "@/components/ui/button"
import type { Locale } from "./content"
import { fileFailed } from "./site-files"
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
  surface?: PreviewSurface
  tokens?: PreviewTokens
  title?: string
  onStatus?: (status: ManagedPreviewStatus) => void
}

export const previewBrandTokens: Record<NonNullable<ManagedPreviewProps["brand"]>, PreviewTokens> = {
  neutral: {}, blue: { "--primary": "#1e40af", "--primary-foreground": "#ffffff" }, violet: { "--primary": "#6d28d9", "--primary-foreground": "#ffffff" },
}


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
  const [newVersion, setNewVersion] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const focusBeforeFullscreen = useRef<HTMLElement | null>(null)
  callback.current = props.onStatus
  const tokens = JSON.stringify({ ...previewBrandTokens[props.brand ?? "neutral"], ...props.tokens })
  options.current = { locale: props.locale, theme: props.theme, surface: props.surface, state: props.state, width: props.width, tokens: JSON.parse(tokens) as PreviewTokens }

  const update = (next: ManagedPreviewStatus) => { setStatus(next); callback.current?.(next) }
  const fail = () => { clearTimer(); update("error"); void fileFailed("file").then((failure) => setNewVersion(failure === "updated")) }
  const retry = () => setAttempt((value) => value + 1)
  const clearTimer = () => { if (timer.current) clearTimeout(timer.current); timer.current = null }
  const send = (type: "configure" | "reset") => {
    const current = connection.current
    if (!current?.isReady()) return
    clearTimer()
    update("loading")
    try { current.request(type, type === "reset" ? { ...options.current, tokens: undefined, state: undefined, surface: undefined } : options.current) }
    catch { update("error"); return }
    timer.current = setTimeout(() => update("error"), 15_000)
  }

  useImperativeHandle(ref, () => ({ reset: () => { if (connection.current?.isReady()) send("reset"); else if (status === "error") retry() } }))
  useEffect(() => {
    const target = wrapper.current
    if (!target) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setActive(true); observer.disconnect() }
    }, { rootMargin: "200px" })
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
    timer.current = setTimeout(fail, 15_000)
    // The frame reports "ready" before its load event. Without that report, a file of the preview is missing. WebKit has no load event
    // for a frame without an answer, so a preview that takes long also asks the server.
    const target = frame.current
    let checks: ReturnType<typeof setTimeout>[] = []
    const failUnlessReady = () => { if (!current.isReady() && connection.current === current) fail() }
    target.addEventListener("load", () => { checks.push(setTimeout(failUnlessReady, 2_000)) }, { once: true })
    checks.push(setTimeout(() => { if (!current.isReady()) fetch(previewPath, { method: "HEAD", cache: "no-store" }).catch(failUnlessReady) }, 3_000))
    return () => { clearTimer(); checks.forEach(clearTimeout); current.disconnect(); if (connection.current === current) connection.current = null }
  }, [active, props.id, attempt])
  useEffect(() => { if (connection.current?.isReady()) send("configure") }, [props.locale, props.theme, props.surface, props.state, props.width, tokens])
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
  const text = props.locale === "ja" ? { loading: "プレビューを読み込んでいます", error: "プレビューを表示できません", retry: "再読み込み", newVersion: "プレビューを表示するにはページを再読み込みしてください。入力や選択は失われる場合があります。", reload: "再読み込み", reset: "初期化", fullscreen: "全画面", exit: "全画面を終了" } : { loading: "Loading preview", error: "Preview unavailable", retry: "Reload preview", newVersion: "Reload the page to show the preview. What you entered here may be lost.", reload: "Reload", reset: "Reset", fullscreen: "Full screen", exit: "Exit full screen" }
  return <div className="managed-preview" ref={wrapper} data-status={status}>
    <div className="managed-preview-actions"><Button variant="outline" size="sm" className="rounded-full" onClick={() => send("reset")} disabled={status !== "ready"}>{text.reset}</Button><Button variant="outline" size="sm" className="rounded-full" onClick={toggleFullscreen}>{fullscreen ? text.exit : text.fullscreen}</Button></div>
    <div className="managed-preview-viewport">
      {active ? <iframe key={`${props.id}-${attempt}`} ref={frame} sandbox={previewFormIds.has(props.id) ? "allow-scripts allow-forms" : "allow-scripts"} loading="lazy" title={props.title ?? (props.locale === "ja" ? `${props.id} のプレビュー` : `${props.id} preview`)} style={{ width: props.width ?? "100%" }} /> : <div className="managed-preview-space" style={{ width: props.width ?? "100%" }} />}
      {active && status !== "ready" && <div className="managed-preview-status" role={status === "error" ? "alert" : "status"}>{status === "error" && newVersion ? <>{text.newVersion}<Button variant="outline" size="sm" className="rounded-full" onClick={() => window.flowFiles?.reload(false)}>{text.reload}</Button></> : <>{text[status]}{status === "error" && <Button variant="outline" size="sm" className="rounded-full" onClick={retry}>{text.retry}</Button>}</>}</div>}
    </div>
  </div>
})
