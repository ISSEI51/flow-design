"use client"

import * as React from "react"

import { englishCopy } from "./english-copy"

export type PageLocale = "ja" | "en"

const LocaleContext = React.createContext<PageLocale>("ja")
const japanese = /[\u3040-\u30ff\u3400-\u9fff]/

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

/** Pure text selection. The Registry Page and its Portal descendants share a React locale context. */
export function translatePageText(locale: PageLocale, value: string): string {
  if (locale === "ja" || !japanese.test(value)) return value
  const leading = value.match(/^\s*/)?.[0] ?? ""
  const trailing = value.match(/\s*$/)?.[0] ?? ""
  const source = value.trim().replace(/\s+/g, " ")
  const exact = englishCopy[source]
  if (exact !== undefined) return `${leading}${exact}${trailing}`
  for (const { pattern, translation } of templates) {
    const match = source.match(pattern)
    if (!match) continue
    return `${leading}${translation.replace(/__(\d+)__/g, (_, index: string) => translatePageText(locale, match[Number(index) + 1] ?? ""))}${trailing}`
  }
  return value
}

export function PageLocaleBoundary({ locale = "ja", children }: { locale?: PageLocale; children: React.ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
}

export function usePageLocale(): PageLocale {
  return React.useContext(LocaleContext)
}

/** Localize rendered string values while preserving element identity and non-text values. */
export function usePageText() {
  const locale = React.useContext(LocaleContext)
  return React.useCallback(<T,>(value: T): T => {
    if (typeof value === "string") return translatePageText(locale, value) as T
    if (Array.isArray(value)) return value.map((item) => typeof item === "string" ? translatePageText(locale, item) : item) as T
    return value
  }, [locale])
}
