import { useState } from "react"
import { DataAppLink as AppLink } from "../data-browsing/data-app-link"

import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TableScrollArea } from "@/patterns/table-scroll-area"
import { comparisonRange, describeRange, resolvePeriod, type AnalysisPeriod } from "@/patterns/analysis-period"
import { scopeFilters } from "@/patterns/analysis-query"
import { drillPeriodFor, groupOther } from "@/patterns/drill-down"

import { churnByRegion } from "../../data/data-analysis/analysis-model"
import { churnRateIn, defaultAnalysisFilters, planLabels, termLabels, type AnalysisFilters, type Plan, type Region, type Term } from "../../data/data-analysis/subscriptions"
import { Compare, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { Bullets } from "../app-structure/parts"
import { DemoControls, DemoFrame, Mock, Radio, Rules } from "../data-browsing/doc-parts"
import { analysisPlanLabel, analysisRegionLabel, analysisTermLabel, countFormat, fmt, ratioFormat , localizedMetricFormat} from "./analysis-parts"
import { analysisContext, analysisContextFor } from "./business-dashboard"
import { usePreviewLocale } from "../../preview-locale"

// Patterns / Data Analysis / Drill-down の資料のページ。

// ---------------------------------------------------------------- 階層と条件の引き継ぎ
function HierarchyDemo() {
  const __previewLocale = usePreviewLocale()
  const [plan, setPlan] = useState<Plan | null>("standard")
  const [term, setTerm] = useState<Term | null>(null)
  const [globalTerm, setGlobalTerm] = useState<Term | null>(null)
  const global: AnalysisFilters = { ...defaultAnalysisFilters, regions: ["kanto"], terms: globalTerm ? [globalTerm] : [] }
  const scoped = scopeFilters(global, { plans: plan ? [plan] : [], terms: term ? [term] : [] })
  const levels = [__previewLocale === "en" ? "Retention analysis" : "顧客維持の分析", plan && (__previewLocale === "en" ? "Standard" : planLabels[plan]), term && (__previewLocale === "en" ? (term === "monthly" ? "Monthly contract" : term === "annual" ? "One-year contract" : "Three-year contract") : termLabels[term]), __previewLocale === "en" ? "Company list" : "企業の一覧"].filter(Boolean) as string[]
  return (
    <DemoFrame testId="dd-hierarchy">
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          <DemoControls legend={__previewLocale === "en" ? "Overall conditions: Contract period" : "全体の条件：契約期間"}>
            <Radio name="dd-global-term" checked={globalTerm === null} onChange={() => setGlobalTerm(null)}>{__previewLocale === "en" ? "All" : "すべて"}</Radio>
            <Radio name="dd-global-term" checked={globalTerm === "annual"} onChange={() => setGlobalTerm("annual")}>{__previewLocale === "en" ? "1-year contract" : "1年契約"}</Radio>
          </DemoControls>
          <DemoControls legend={__previewLocale === "en" ? "Selected plan" : "選んだプラン"}>
            <Radio name="dd-plan" checked={plan === null} onChange={() => setPlan(null)}>{__previewLocale === "en" ? "Do not select (omit hierarchy)" : "選ばない（階層を省略）"}</Radio>
            <Radio name="dd-plan" checked={plan === "standard"} onChange={() => setPlan("standard")}>{__previewLocale === "en" ? "Standard" : "スタンダード"}</Radio>
          </DemoControls>
          <DemoControls legend={__previewLocale === "en" ? "Selected contract period" : "選んだ契約期間"}>
            <Radio name="dd-term" checked={term === null} onChange={() => setTerm(null)}>{__previewLocale === "en" ? "Do not select" : "選ばない"}</Radio>
            <Radio name="dd-term" checked={term === "monthly"} onChange={() => setTerm("monthly")}>{__previewLocale === "en" ? "Monthly contract" : "月契約"}</Radio>
          </DemoControls>
        </div>
        <Breadcrumb aria-label={__previewLocale === "en" ? "Breadcrumb" : "パンくずリスト"}>
          <BreadcrumbList>
            {levels.map((l, i) => (
              <span key={l} className="contents">
                {i > 0 && <BreadcrumbSeparator />}
                <BreadcrumbItem>
                  <BreadcrumbPage className={i === levels.length - 1 ? undefined : "font-normal text-muted-foreground"}>{l}</BreadcrumbPage>
                </BreadcrumbItem>
              </span>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
        <p className="text-ui" data-testid="dd-conditions">
          {scoped.status !== "ready" ? (
            <span className="text-destructive">{__previewLocale === "en" ? `The selected item is outside the global contract-term filter (${analysisTermLabel(globalTerm!, __previewLocale)}). Keep the filter and show that no item matches.` : `選んだ対象が全体の条件（契約期間：${termLabels[globalTerm!]}）に含まれません。条件を上書きせず、対象がないことを示す。`}</span>
          ) : (
            <>{__previewLocale === "en" ? "Aggregation criteria: Region Kanto" : "集計の条件：地域 関東"}{scoped.filters.plans.length > 0 && (__previewLocale === "en" ? ` · Plans: ${scoped.filters.plans.map((p) => analysisPlanLabel(p, __previewLocale)).join(", ")}` : ` ・ プラン ${scoped.filters.plans.map((p) => planLabels[p]).join("、")}`)}
              {scoped.filters.terms.length > 0 && (__previewLocale === "en" ? ` · Contract periods: ${scoped.filters.terms.map((t) => analysisTermLabel(t, __previewLocale)).join(", ")}` : ` ・ 契約期間 ${scoped.filters.terms.map((t) => termLabels[t]).join("、")}`)}
            </>
          )}
        </p>
        <p className="text-caption text-muted-foreground">{__previewLocale === "en" ? "The breadcrumb shows the hierarchy of the analysis, and the statement of the aggregation conditions shows the current filters. If you want to view the details from the beginning, you can skip the intermediate levels and open them directly." : "Breadcrumb は分析の階層、集計の条件の文は現在の絞り込みを示す。最初から明細を見たい場合は、途中の階層を省略して開いてよい。"}</p>
      </div>
    </DemoFrame>
  )
}

// ---------------------------------------------------------------- 比較期間の系列から進む
function SeriesDemo() {
  const __previewLocale = usePreviewLocale()
  const [series, setSeries] = useState<"current" | "baseline">("current")
  const period: AnalysisPeriod = { kind: "relative", id: "this-month" }
  const current = resolvePeriod(period, analysisContext)
  const comparison = current.status === "ready" ? comparisonRange({ period: current, mode: "previous-year", context: analysisContextFor("Asia/Tokyo") }) : ({ status: "none" } as const)
  const next = drillPeriodFor(series, { period, comparison, current })
  return (
    <DemoFrame testId="dd-series">
      <div className="flex flex-col gap-4">
        <DemoControls legend={__previewLocale === "en" ? "Series of data points selected" : "押したデータ点の系列"}>
          <Radio name="dd-series" checked={series === "current"} onChange={() => setSeries("current")}>{__previewLocale === "en" ? "This month (solid line)" : "今月（実線）"}</Radio>
          <Radio name="dd-series" checked={series === "baseline"} onChange={() => setSeries("baseline")}>{__previewLocale === "en" ? "Same period last year (dashed line)" : "前年同期（破線）"}</Radio>
        </DemoControls>
        <p className="text-ui" data-testid="dd-series-period">
          {__previewLocale === "en" ? "Period carried into details: " : "詳細に引き継ぐ期間："}{next && next.kind === "absolute" ? (__previewLocale === "en" ? `${new Date(`${next.from}T00:00:00`).toLocaleDateString("en-US")}–${new Date(`${next.to}T00:00:00`).toLocaleDateString("en-US")}` : `${next.from.replaceAll("-", "/")}〜${next.to.replaceAll("-", "/")}`) : "—"}
          <span className="text-muted-foreground">{__previewLocale === "en" ? "(Fixed date. Does not carry over \"this month\" of relative period)" : "（固定の日付。相対期間の「今月」を引き継がない）"}</span>
        </p>
      </div>
    </DemoFrame>
  )
}

// ---------------------------------------------------------------- 「その他」
function OtherDemo() {
  const __previewLocale = usePreviewLocale()
  const range = { from: new Date(2025, 10, 1), to: new Date(2026, 9, 31) }
  const rows = churnByRegion({ range, filters: defaultAnalysisFilters })
  // 件数は加算できる（sum）。解約率は加算できないため、「その他」の地域の契約から再集計する（解約した件数 ÷ 期首の件数）
  const byCount = groupOther(rows, { limit: 3, key: (r) => r.key, label: (r) => analysisRegionLabel(r.key, __previewLocale), value: (r) => r.churned, aggregate: "sum", otherLabel: __previewLocale === "en" ? "Other" : "その他" })
  const otherRegions = (byCount.groups.find((g) => g.kind === "other") as { members: string[] } | undefined)?.members ?? []
  const otherRate = otherRegions.length ? churnRateIn(range, { ...defaultAnalysisFilters, regions: otherRegions as Region[] }) : null
  const rateOf = (g: (typeof byCount.groups)[number]) => (g.kind === "other" ? otherRate : (g.item.rate ?? null))
  const groups = byCount.groups
  return (
    <div className="min-w-0 max-w-full" data-testid="dd-other">
      <TableScrollArea>
      <Table>
        <TableCaption>{__previewLocale === "en" ? `Companies that churned by region (${describeRange(range, "en-US")}). Top three regions and Other. The Other count is a sum; its churn rate is recalculated from included contracts.` : `地域別の解約した企業（${describeRange(range, "ja-JP")}）。上位 3 地域と「その他」。「その他」の件数は合計、解約率は含まれる地域の契約から再集計した値（地域の解約率の合計ではない）`}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{__previewLocale === "en" ? "Region" : "地域"}</TableHead>
            <TableHead align="right">{__previewLocale === "en" ? "Companies that canceled their contracts" : "解約した企業"}</TableHead>
            <TableHead align="right">{__previewLocale === "en" ? "Cancellation rate" : "解約率"}</TableHead>
            <TableHead>{__previewLocale === "en" ? "Detailed transfer conditions" : "詳細に引き継ぐ条件"}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map((g) => (
            <TableRow key={g.key}>
              <TableCell>{g.label}</TableCell>
              <TableCell align="right" className="tabular-nums">
                {fmt(g.value, localizedMetricFormat(countFormat("社"), __previewLocale))}
              </TableCell>
              <TableCell align="right" className="tabular-nums" data-testid={g.kind === "other" ? "dd-other-rate" : undefined}>
                {fmt(rateOf(g), localizedMetricFormat(ratioFormat, __previewLocale))}
              </TableCell>
              <TableCell className="text-muted-foreground" data-testid={g.kind === "other" ? "dd-other-members" : undefined}>
                {__previewLocale === "en" ? `Regions: ${g.kind === "other" ? g.members.map((m) => analysisRegionLabel(m as Region, __previewLocale)).join(", ") : g.label}` : `地域：${g.kind === "other" ? g.members.map((m) => analysisRegionLabel(m as Region, __previewLocale)).join("、") : g.label}`}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table></TableScrollArea>
    </div>
  )
}

export function DrillDownPage() {
  const __previewLocale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / Data Analysis"
        name="Drill-down"
        lead={__previewLocale === "en" ? "Depending on the user's questions, proceed from the overall to the breakdown, details, individual details, and then return to the original analysis. Inherit the conditions of the selected target in addition to the original conditions, and restore the conditions and position when you return." : "利用者の疑問に沿って、全体から内訳、明細、個別の詳細へ進み、元の分析に戻る。選んだ対象の条件を元の条件に加えて引き継ぎ、戻ったときに条件と位置を復元する。"}
      />

      <Section title={__previewLocale === "en" ? "Inheritance of hierarchy and conditions" : "階層と条件の引き継ぎ"} lead={__previewLocale === "en" ? "Keep the original analysis conditions (period, narrowing down, comparison) and add the selected target conditions. If the conditions do not overlap, do not overwrite unconditionally." : "元の分析の条件（期間、絞り込み、比較）を保ち、選んだ対象の条件を加える。条件が重ならない場合は、無条件に上書きしない。"}>
        <HierarchyDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Proceed from the comparison period series" : "比較期間の系列から進む"} lead={__previewLocale === "en" ? "When proceeding from a data point on the side of the comparison period, the period of that series is inherited without being mistaken for the current period." : "比較期間の側のデータ点から進む場合は、現在の期間と誤認させず、その系列の期間を引き継ぐ。"}>
        <SeriesDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Proceed from \"Other\"" : "「その他」から進む"} lead={__previewLocale === "en" ? "Narrow down your search based on the actual categories included, rather than the displayed characters (“Other”)." : "表示の文字（「その他」）ではなく、実際に含まれる分類で絞り込む。"}>
        <OtherDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Display method" : "表示の方法"}>
        <Rules
          rows={[
            [(__previewLocale === "en" ? "Same screen" : "同じ画面"), (__previewLocale === "en" ? "Simple breakdown and related data (Breakdown area, table line deployment)" : "簡単な内訳や関連するデータ（Breakdown の領域、表の行の展開）")],
            [(__previewLocale === "en" ? "Non-modal Sheet" : "非モーダルの Sheet"), (__previewLocale === "en" ? "Check the details while looking at the original analysis. Move before and after matches the order of the original list" : "元の分析を見ながら詳細を確かめる（検証画面の解約した企業の行）。前後の移動は、元の一覧の並び順と一致させる")],
            [(__previewLocale === "en" ? "Other pages" : "別のページ"), (__previewLocale === "en" ? "Use a full detail analysis for plan, contract term, and company views. Show the hierarchy with breadcrumbs." : "本格的な詳細の分析（プラン別、契約期間別、企業の詳細）。Breadcrumb で階層を示す")],
            ["Popover", (__previewLocale === "en" ? "Short supplement (indices definition). Make complex analysis screens inside Popover" : "短い補足（指標の定義）。複雑な分析の画面を Popover の中に作らない")],
            [(__previewLocale === "en" ? "Mobile" : "モバイル"), (__previewLocale === "en" ? "Sheet or another page on all screens. Split View cannot be put on a narrow screen. Avoid touch operations that only rely on small data points" : "全画面の Sheet か別のページ。狭い画面に Split View を無理に収めない。小さなデータ点だけに頼るタッチの操作を避ける")],
          ]}
        />
      </Section>

      <Section title={__previewLocale === "en" ? "Criteria for decision-making" : "判断基準"}>
        <Rules
          rows={[
            [(__previewLocale === "en" ? "Start operation" : "開始の操作"), (__previewLocale === "en" ? "KPI, chart number table, and table line. marking, before , in the form of letters and links. Don't add icons to all chart elements. Not only hover operation" : "KPI、グラフの数値の表、表の行から進めるようにする。押せることを、押す前に文字とリンクの形で示す。すべてのグラフの要素にアイコンを付けない。ホバーだけの操作にしない")],
            [(__previewLocale === "en" ? "Cross-filtering" : "Cross-filtering との区別"), (__previewLocale === "en" ? "Cross-filtering changes the target of the same screen, and D。-down proceeds to the specific screen. Do not run both in one click (in the validation screen, select the stick and link to another element)" : "Cross-filtering は同じ画面の対象を変え、Drill-down は具体的な画面へ進む。1 回のクリックで両方を実行しない（検証画面では、棒の選択とリンクを別の要素にしている）")],
            [(__previewLocale === "en" ? "Home" : "戻る"), (__previewLocale === "en" ? "Restore the duration of the analysis, overall and individual conditions, comparison, aggregation unit, chart setting, table order and page, selection, scroll position, and focus on the operator. Data should be updated. If there is no operating source, focus on close heading" : "分析の対象の期間、全体・個別の条件、比較、集計単位、グラフの設定、表の並び順とページ、選択、スクロールの位置、操作元へのフォーカスを復元する。データは最新を取得し直してよい。操作元がない場合は、近い見出しにフォーカスする")],
            [(__previewLocale === "en" ? "ation" : "連続した確認"), (__previewLocale === "en" ? "Do not display the details of the previous target if the selected target is switched quickly (useBrowseData keepPreviousData: false)" : "選んだ対象が素早く切り替わった場合に、前の対象の詳細を表示しない（useBrowseData の keepPreviousData: false）")],
            [(__previewLocale === "en" ? "Consistency between totals and details" : "集計と明細の整合"), (__previewLocale === "en" ? "Period, narrowing down, counting, index definition, unit and population. No number of companies and number of contracts. The ratio and average may not be reproduced in the sum of the statement" : "期間、絞り込み、集計の時点、指標の定義、単位、母集団をそろえる。企業の数と契約の数を混同しない。割合や平均は、明細の合計で再現できない場合がある")],
            [(__previewLocale === "en" ? "Permissions" : "権限"), (__previewLocale === "en" ? "Separate the permissions to view aggregates and statements. Don’t hide unauthorised statements to clients (except for servers and only counts). Shows why the number is different from the aggregation" : "集計と明細の閲覧の権限を分ける。権限のない明細をクライアントに渡して隠す方式にしない（サーバーが除き、件数だけを返す）。件数が集計と異なる理由を示す")],
            [(__previewLocale === "en" ? "Move to Business Screen" : "業務画面への移動"), (__previewLocale === "en" ? "Move to the business screen by inheriting the conditions of the analysis. Do not add editing functions to the analysis screen. Unrelied on the inherited condition as the subject of operation rights and bulk processing (check backend)" : "分析の対象の条件を引き継いで業務画面へ移る。分析の画面に編集の機能を加えない。引き継いだ条件を、操作の権限や一括の処理の対象として信頼しない（バックエンドが確かめる）")],
          ]}
        />
      </Section>

      <Section title={__previewLocale === "en" ? "Accessibility" : "アクセシビリティ"}>
        <Bullets
          items={[
            (__previewLocale === "en" ? "Links (a). Button (aria-haspopup=\"dialog\")." : "詳細へ進む要素はリンク（a）。Sheet を開く要素はボタン（aria-haspopup=\"dialog\"）。"),
            (__previewLocale === "en" ? "If it is difficult to operate on a graph, click the link in the table of numbers to the same detail. (See the number in the table.)" : "グラフの上の操作が難しい場合は、数値の表のリンクから同じ詳細へ進める（「数値を表で見る」）。"),
            (__previewLocale === "en" ? "Back to focus on the link or button of the operator. \"H1 Focus\" of AppShellMain stops while restoring." : "戻ったときは、操作元のリンクやボタンにフォーカスを戻す。AppShellMain の「h1 へフォーカス」は、復元する間は止める。"),
            (__previewLocale === "en" ? "In the Sheet, show the target name and its position in the list (for example, 12 of 84)." : "Sheet には、対象の名前と一覧の中の位置（「12 / 84 件目」）を示す。"),
          ]}
        />
        <div className="mt-6">
          <AppLink href="#/analysis-app?page=retention">{__previewLocale === "en" ? "On the validation screen (Customer Retention Analysis), go to details and return" : "検証画面（顧客維持の分析）で、詳細へ進んで戻る"}</AppLink>
        </div>
      </Section>

      <Section title={__previewLocale === "en" ? "Use/Avoid" : "使う・避ける"}>
        <Compare
          bad={
            <Mock label={__previewLocale === "en" ? "Example of narrowing down the same screen and moving to another page by pressing the bar" : "棒を押すと、同じ画面を絞り込み、さらに別のページへ移動する例"}>
              <div className="flex items-end gap-2">
                <span className="h-10 w-6 rounded-sm bg-chart-1" />
                <span className="h-6 w-6 rounded-sm bg-border" />
                <span className="h-8 w-6 rounded-sm bg-border" />
              </div>
              <span className="text-caption text-muted-foreground">{__previewLocale === "en" ? "Press the bar → Narrow down + move to the list of companies" : "棒を押す → 絞り込み ＋ 企業の一覧へ移動"}</span>
            </Mock>
          }
          badNote={__previewLocale === "en" ? "Users who just want to narrow down their search are unintentionally moved to another screen." : "絞り込みたいだけの利用者が、意図せず別の画面に移動する。"}
          good={
            <Mock label={__previewLocale === "en" ? "Example of narrowing down by selecting a bar and proceeding to a list of companies using another link" : "棒の選択で絞り込み、別のリンクで企業の一覧へ進む例"}>
              <div className="flex items-end gap-2">
                <span className="h-10 w-6 rounded-sm bg-chart-1" />
                <span className="h-6 w-6 rounded-sm bg-border" />
                <span className="h-8 w-6 rounded-sm bg-border" />
              </div>
              <span className="text-caption underline underline-offset-4">{__previewLocale === "en" ? "View standard breakdown ›" : "スタンダードの内訳を見る ›"}</span>
            </Mock>
          }
          goodNote={__previewLocale === "en" ? "Make selection (narrowing down) and movement (drill-down) separate operations." : "選択（絞り込み）と移動（Drill-down）を別の操作にする。"}
        />
      </Section>
    </article>
  )
}
