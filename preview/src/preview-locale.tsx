import { createContext, useContext, type ReactNode } from "react"

export type PreviewLocale = "ja" | "en"

const PreviewLocaleContext = createContext<PreviewLocale>("ja")

/** Optional locale for existing Preview demos. The standalone preview keeps Japanese by default. */
export function PreviewLocaleProvider({ locale, children }: { locale: PreviewLocale; children: ReactNode }) {
  return <PreviewLocaleContext.Provider value={locale}>{children}</PreviewLocaleContext.Provider>
}

export function usePreviewLocale(): PreviewLocale {
  return useContext(PreviewLocaleContext)
}
