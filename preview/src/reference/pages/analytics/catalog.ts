import type { PagesCatalogEntry } from "../catalog-types"
import { AnalysisOverviewPreview, ComparisonReportPreview, DrillDownDetailPreview } from "./analytics-preview"

// Analytics の Reference Pages の個別のプレビューの一覧（担当：03-analytics）。
// このグループの担当だけが、このファイルと、このディレクトリのファイルを編集する（preview/src/catalog.ts は編集しない）。
// 個別のプレビューは、../../adapter の ReferencePreview に、Registry の Page（registry/pages/analytics/）を接続して作る。
// 対象：analysis-overview、comparison-report、drill-down-detail
export const analyticsPages: PagesCatalogEntry[] = [
  { id: "pages-analysis-overview", name: "Analysis Overview", page: AnalysisOverviewPreview, fullscreen: true },
  { id: "pages-comparison-report", name: "Comparison Report", page: ComparisonReportPreview, fullscreen: true },
  { id: "pages-drill-down-detail", name: "Drill-down Detail", page: DrillDownDetailPreview, fullscreen: true },
]
