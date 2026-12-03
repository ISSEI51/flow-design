import { usePreviewLocale } from "../../preview-locale"

/** Local copy for the legacy Pattern demos. Japanese remains the standalone default. */
export function usePatternCopy() {
  const locale = usePreviewLocale()
  return (japanese: string, english: string) => locale === "en" ? english : japanese
}
