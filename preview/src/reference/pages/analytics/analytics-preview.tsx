import { destination, type ReferenceDestination } from "../.."
import { ReferencePreview, type ReferenceRouteRenderers } from "../../adapter"
import { ComparisonScreen } from "./comparison-screen"
import { DrillDownScreen } from "./drill-down-screen"
import { OverviewScreen } from "./overview-screen"

// Analytics の個別のプレビュー（プレビュー専用）。
// - 個別のプレビューは 3 つ（Analysis Overview、Comparison Report、Drill-down Detail）。どれも、同じグループの 3 つの route を接続し、
//   最初に開く画面だけが異なる。ほかのグループの route（顧客の詳細と編集、Strategic Dashboard）は、枠の検証用の表示になる
//   （未統合のほかの担当の Page を import しない）。
// - analyticsRoutes は、統合の接続点である（Reference Application が、自分の枠の routes に加える）。

/** Analytics の 3 つの route の描画（統合の接続点）。scope が null（組織に所属していない）の場合は、枠が別の移動先を示す */
export const analyticsRoutes: Pick<ReferenceRouteRenderers, "analytics.overview" | "analytics.comparison" | "analytics.drill-down"> = {
  "analytics.overview": (context) => context.scope && <OverviewScreen {...context} scope={context.scope} />,
  "analytics.comparison": (context) => context.scope && <ComparisonScreen {...context} scope={context.scope} />,
  "analytics.drill-down": (context) => context.scope && <DrillDownScreen {...context} scope={context.scope} />,
}

function AnalyticsPreview({ base, initial }: { base: string; initial: ReferenceDestination }) {
  return <ReferencePreview base={base} initial={initial} routes={analyticsRoutes} />
}

export function AnalysisOverviewPreview() {
  return <AnalyticsPreview base="pages-analysis-overview" initial={destination("analytics.overview")} />
}

export function ComparisonReportPreview() {
  return <AnalyticsPreview base="pages-comparison-report" initial={destination("analytics.comparison")} />
}

/** 明細は、指標と期間が必要である。最初に開く明細は、前四半期（2026 年度の第 2 四半期）の解約した企業 */
export function DrillDownDetailPreview() {
  return <AnalyticsPreview base="pages-drill-down-detail" initial={destination("analytics.drill-down", { metric: "churned-customers", from: "2026-07-01", to: "2026-09-30" })} />
}
