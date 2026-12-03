"use client"

import * as React from "react"

function isMac() {
  if (typeof navigator === "undefined") return false
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform
  return /mac|iphone|ipad/i.test(platform)
}

export function commandShortcutLabel(key = "k") {
  return isMac() ? `⌘${key.toUpperCase()}` : `Ctrl+${key.toUpperCase()}`
}

const noopSubscribe = () => () => {}
export function useCommandShortcutLabel(key = "k") {
  return React.useSyncExternalStore(noopSubscribe, () => commandShortcutLabel(key), () => null)
}

type Registration = { key: string; handler: React.RefObject<() => void>; allowInEditable: boolean }
const registrations: Registration[] = []
let listening = false

function otherOverlayOpen() {
  return !!document.querySelector('[role="dialog"][data-open]:not([data-slot="command-dialog"]), [role="alertdialog"][data-open]')
}

function onShortcutKeyDown(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229 || e.repeat || e.defaultPrevented || e.shiftKey || e.altKey) return
  const mac = isMac()
  if (mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey) return
  const target = [...registrations].reverse().find((r) => r.key === e.key.toLowerCase())
  if (!target) return
  const el = e.target instanceof HTMLElement ? e.target : null
  if (el?.isContentEditable && !target.allowInEditable) return
  const commandOpen = !!document.querySelector('[data-slot="command-dialog"][data-open]')
  if (!commandOpen && otherOverlayOpen()) return
  e.preventDefault()
  target.handler.current()
}

/** Cmd+K on macOS, Ctrl+K elsewhere. The last registration for a key wins. */
export function useCommandShortcut(onTrigger: () => void, { key = "k", enabled = true, allowInEditable = false }: { key?: string; enabled?: boolean; allowInEditable?: boolean } = {}) {
  const handler = React.useRef(onTrigger)
  handler.current = onTrigger
  React.useEffect(() => {
    if (!enabled) return
    const registration: Registration = { key: key.toLowerCase(), handler, allowInEditable }
    registrations.push(registration)
    if (!listening) { document.addEventListener("keydown", onShortcutKeyDown); listening = true }
    return () => {
      registrations.splice(registrations.indexOf(registration), 1)
      if (registrations.length === 0) { document.removeEventListener("keydown", onShortcutKeyDown); listening = false }
    }
  }, [key, enabled, allowInEditable])
}
