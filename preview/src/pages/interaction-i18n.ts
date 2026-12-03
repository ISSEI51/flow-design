import { useCallback } from "react"
import { usePreviewLocale } from "../preview-locale"
import { interactionTranslations } from "./interaction-translations"
import { interactionCompanyBases, interactionOverrides } from "./interaction-overrides"
import { interactionQuality } from "./interaction-quality"
import { interactionCommon } from "./interaction-common"

function formatEnglishValue(value: string): string | null {
  const date = (year: string, month: string, day: string) =>
    new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })
      .format(new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))))
  const range = value.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日〜(\d{4})年(\d{1,2})月(\d{1,2})日$/)
  if (range) return `${date(range[1], range[2], range[3])}–${date(range[4], range[5], range[6])}`
  const single = value.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/)
  if (single) return date(single[1], single[2], single[3])
  const isoDate = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (isoDate) return date(isoDate[1], isoDate[2], isoDate[3])
  const month = value.match(/^(\d{4})年(\d{1,2})月$/)
  if (month) return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(Date.UTC(Number(month[1]), Number(month[2]) - 1, 1)))
  const count = value.match(/^(\d[\d,]*) ?件$/)
  if (count) return `${count[1]} ${Number(count[1].replaceAll(",", "")) === 1 ? "item" : "items"}`
  const companies = value.match(/^(\d[\d,]*) 社$/)
  if (companies) return `${companies[1]} ${Number(companies[1].replaceAll(",", "")) === 1 ? "company" : "companies"}`
  const monthlyYen = value.match(/^(¥[\d,]+) \/ 月$/)
  if (monthlyYen) return `${monthlyYen[1]} / month`
  const yen = value.match(/^(\d[\d,]*)円$/)
  if (yen) return `¥${yen[1]}`
  const noteLimit = value.match(/^備考は (\d+) 文字以内で入力してください（現在 (\d+) 文字）$/)
  if (noteLimit) return `Enter no more than ${noteLimit[1]} characters in Notes (${noteLimit[2]} entered).`
  const characterLimit = value.match(/^(\d+) 文字以内で入力してください（現在 (\d+) 文字）$/)
  if (characterLimit) return `Enter no more than ${characterLimit[1]} characters (${characterLimit[2]} entered).`
  // The integration demo builds company names from a fixed mock-data name list.
  if (value.startsWith("株式会社")) {
    const baseName = interactionCompanyBases[value.slice("株式会社".length)]
    if (baseName) return `${baseName} Co., Ltd.`
  }
  if (value.endsWith("九州")) {
    const baseName = interactionCompanyBases[value.slice(0, -"九州".length)]
    if (baseName) return `${baseName} Kyushu`
  }
  return null
}

/** Translate a Preview-owned label while preserving the standalone Preview's Japanese default. */
export function useInteractionText() {
  const locale = usePreviewLocale()
  return useCallback(<T,>(value: T): T =>
    locale === "en" && typeof value === "string"
      ? (formatEnglishValue(value) ?? interactionCommon[value] ?? interactionQuality[value] ?? interactionOverrides[value] ?? interactionTranslations[value] ?? value) as T
      : value, [locale])
}
