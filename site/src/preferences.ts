import type { Locale } from "./content"

const languageKey = "flow-design-language"
const themeKey = "flow-design-theme"
const darkScheme = "(prefers-color-scheme: dark)"
export type SiteTheme = "light" | "dark"
export type ThemePreference = "system" | SiteTheme

function read(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value) } catch { /* Storage can be unavailable. */ }
}
export function browserLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const primary = language.toLowerCase().split("-")[0]
    if (primary === "ja" || primary === "en") return primary
  }
  return "en"
}
export function preferredLocale(pathname: string, languages: readonly string[] = navigator.languages): Locale {
  const explicit = pathname.match(/^\/flow-design\/(ja|en)(?:\/|$)/)?.[1]
  if (explicit === "ja" || explicit === "en") return explicit
  const saved = read(languageKey)
  return saved === "ja" || saved === "en" ? saved : browserLocale(languages)
}
export function saveLocale(locale: Locale): void { write(languageKey, locale) }
export function savedTheme(): ThemePreference {
  const saved = read(themeKey)
  return saved === "light" || saved === "dark" ? saved : "system"
}
export function saveTheme(theme: SiteTheme): void { write(themeKey, theme) }
export function systemTheme(): SiteTheme {
  return window.matchMedia(darkScheme).matches ? "dark" : "light"
}
export function subscribeSystemTheme(onChange: () => void): () => void {
  const media = window.matchMedia(darkScheme)
  media.addEventListener("change", onChange)
  return () => media.removeEventListener("change", onChange)
}
export function applyTheme(theme: SiteTheme): void {
  document.documentElement.classList.toggle("dark", theme === "dark")
  document.documentElement.style.colorScheme = theme
}
