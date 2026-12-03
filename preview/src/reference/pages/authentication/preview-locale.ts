/** Explicit locale from the managed preview wins. The query permits isolated Page review. */
export function previewLocale(locale?: "ja" | "en"): "ja" | "en" {
  if (locale) return locale
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("locale") === "en") return "en"
  return "ja"
}
