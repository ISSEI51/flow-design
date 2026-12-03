import * as React from "react"

import { englishCopy } from "./english-copy"

export type PageLocale = "ja" | "en"

const japanese = /[\u3040-\u30ff\u3400-\u9fff]/
const attributes = ["aria-label", "aria-description", "aria-valuetext", "title", "placeholder", "alt"] as const
const portalSelector = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"], [data-slot="select-content"]'

const templates = Object.entries(englishCopy)
  .filter(([source]) => {
    if (!/__\d+__/.test(source)) return false
    const literal = source.replace(/__\d+__/g, "")
    return (literal.match(/[\u3040-\u30ff\u3400-\u9fff]/g)?.length ?? 0) >= 2 || /^__0__\s*[件人月分秒]$/.test(source)
  })
  .map(([source, translation]) => {
    const escaped = source.split(/(__\d+__)/).map((part) => /^__\d+__$/.test(part) ? "([\\s\\S]*?)" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    return { pattern: new RegExp(`^${escaped.join("")}$`), translation }
  })
  .sort((a, b) => b.pattern.source.length - a.pattern.source.length)

/**
 * Localizes the existing Registry Page tree, including text rendered by shared Patterns.
 * The observer covers asynchronous status, validation and notification updates.
 * Japanese remains the default and does not enter the translation path.
 */
export function PageLocaleBoundary({ locale = "ja", children }: { locale?: PageLocale; children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null)

  React.useLayoutEffect(() => {
    if (locale !== "en" || !root.current) return
    const element = root.current
    let queued = false
    const translate = (value: string): string => {
      if (!japanese.test(value)) return value
      const leading = value.match(/^\s*/)?.[0] ?? ""
      const trailing = value.match(/\s*$/)?.[0] ?? ""
      const source = value.trim().replace(/\s+/g, " ")
      const exact = englishCopy[source as keyof typeof englishCopy]
      if (exact) return `${leading}${exact}${trailing}`
      for (const { pattern, translation } of templates) {
        const match = source.match(pattern)
        if (!match) continue
        return `${leading}${translation.replace(/__(\d+)__/g, (_, index: string) => translate(match[Number(index) + 1] ?? ""))}${trailing}`
      }
      return value
    }
    const updateTree = (target: Element) => {
      const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT)
      let node: Node | null
      while ((node = walker.nextNode())) {
        const next = translate(node.textContent ?? "")
        if (node.textContent !== next) node.textContent = next
      }
      for (const child of [target, ...target.querySelectorAll("*")]) {
        for (const attribute of attributes) {
          const current = child.getAttribute(attribute)
          if (current === null) continue
          const next = translate(current)
          if (current !== next) child.setAttribute(attribute, next)
        }
      }
    }
    const update = () => {
      queued = false
      updateTree(element)
      for (const portal of document.querySelectorAll(portalSelector)) {
        if (!element.contains(portal) && !portal.parentElement?.closest(portalSelector)) updateTree(portal)
      }
    }
    const observer = new MutationObserver(() => {
      if (queued) return
      queued = true
      queueMicrotask(update)
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [...attributes] })
    update()
    return () => observer.disconnect()
  }, [locale])

  if (locale === "ja") return <>{children}</>
  return <div ref={root} lang="en" style={{ display: "contents" }}>{children}</div>
}
