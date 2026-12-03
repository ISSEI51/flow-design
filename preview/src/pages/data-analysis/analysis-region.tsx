import type { ComponentProps, ComponentType, ReactNode } from "react"
import { AnalysisRegion as RegistryAnalysisRegion } from "@/patterns/analysis-region"
import { usePreviewLocale } from "../../preview-locale"

export { AnalysisScopeNote } from "@/patterns/analysis-region"

type RegionProps = ComponentProps<typeof RegistryAnalysisRegion>
type LocalizedRegionProps = RegionProps & {
  stalePrefix?: string
  refreshLabel?: ReactNode
  retryLabel?: string
}

const LocalizedRegistryRegion = RegistryAnalysisRegion as ComponentType<LocalizedRegionProps>
const errorSubjects: Record<string, string> = {
  "契約企業数": "the contracted-company count", "主要な指標": "the primary metrics",
  "MRR の推移": "the MRR trend", "MRR の増減の内訳": "the MRR change breakdown",
  "地域別の営業利益": "operating income by region", "期間の比較": "the period comparison",
  "口座振替の処理状況": "the bank-transfer processing status", "解約の状況": "churn status",
  "解約率の推移": "the churn-rate trend", "プラン別の内訳": "the breakdown by plan",
  "契約期間別の内訳": "the breakdown by contract term", "解約した企業の一覧": "the list of churned companies",
  "企業の一覧": "the company list",
}
const englishError = (value: ReactNode) => {
  if (typeof value !== "string") return value
  const subject = value.match(/^(.+)を取得できませんでした$/)?.[1]
  if (subject) return `Could not retrieve ${errorSubjects[subject] ?? subject}.`
  if (value === "ほかの領域は表示しています。") return "Other regions remain available."
  if (value === "解約率は表示しています。") return "The churn rate remains visible."
  if (value === "ほかの領域は表示しています。この領域だけを再取得できます。") return "Other regions remain available. You can retry this region alone."
  return value
}

export function AnalysisRegion(props: RegionProps) {
  const locale = usePreviewLocale()
  if (locale === "ja") return <RegistryAnalysisRegion {...props} />
  const error = props.error ? { ...props.error, title: englishError(props.error.title), description: englishError(props.error.description) } : props.error
  return <LocalizedRegistryRegion {...props} error={error} stalePrefix="Showing: " refreshLabel="Refreshing" retryLabel="Retry" />
}
