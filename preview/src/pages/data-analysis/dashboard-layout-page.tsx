import { useState } from "react"
import { DataAppLink as AppLink } from "../data-browsing/data-app-link"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { AnalysisRegion } from "./analysis-region"
import { useBrowseData } from "@/patterns/browse-data"
import { Metric, MetricGroup } from "./analysis-metric"
import { PageColumns } from "@/patterns/page-layout"

import { request, analysisServer } from "../../data/data-analysis/analysis-server"
import { activeOn, ANALYSIS_TODAY, churnRateIn, defaultAnalysisFilters, mrrBridge, operatingProfitIn, regions } from "../../data/data-analysis/subscriptions"
import { Compare, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { Bullets, S, Schematic } from "../app-structure/parts"
import { DemoFrame, Mock, Rules } from "../data-browsing/doc-parts"
import { DiffBarChart, analysisRegionLabel, countFormat, ratioFormat, yenFormat } from "./analysis-parts"
import { loadable } from "./business-dashboard"
import { cn } from "@/lib/utils"
import { usePreviewLocale } from "../../preview-locale"

// Patterns / Data Analysis / Dashboard Layout の資料のページ。

const types = [
  {
    id: "business",
    name: "Strategic Dashboard",
    purpose: "経営・意思決定。現在の状況と推移を厚くする",
    order: ["主要な指標と目標", "推移（全幅）", "増減の要因（メイン＋補足）", "収益性（Chart＋Table）", "期間の比較", "次にすること"],
  },
  {
    id: "retention",
    name: "Analytical Dashboard",
    purpose: "分析・原因の究明。内訳と明細を厚くする",
    order: ["解約の状況", "推移と集計単位", "内訳（均等な 2 列、同じ軸）", "明細の表", "業務画面への移動"],
  },
  {
    id: "operations",
    name: "Operational Dashboard",
    purpose: "業務・リアルタイムの監視。対応が必要な情報を先頭に置く",
    order: ["対応が必要なアラート", "現在の状態", "サービスごとの状態", "個別の処理の進捗"],
  },
]

function TypesDemo() {
  const __previewLocale = usePreviewLocale()
  const english = {
    business: { purpose: "Strategic decisions: emphasize current performance and trends", order: ["Key metrics and targets", "Full-width trend", "Drivers of change", "Profitability (chart and table)", "Period comparison", "Next actions"] },
    retention: { purpose: "Analysis: emphasize breakdowns and details", order: ["Churn status", "Trend and aggregation unit", "Two aligned breakdowns", "Detail table", "Navigate to operations"] },
    operations: { purpose: "Operational monitoring: show issues requiring action first", order: ["Alerts requiring action", "Current status", "Status by service", "Individual job progress"] },
  } as const
  return (
    <div className="grid gap-10 @container/page sm:grid-cols-3 sm:gap-8" data-testid="dl-types">
      {types.map((t) => (
        <div key={t.id} className="flex min-w-0 flex-col gap-3">
          <h3 className="text-heading">{t.name}</h3>
          <p className="text-ui text-muted-foreground">{__previewLocale === "en" ? english[t.id as keyof typeof english].purpose : t.purpose}</p>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-ui">
            {( __previewLocale === "en" ? english[t.id as keyof typeof english].order : t.order).map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ol>
          <AppLink href={`#/analysis-app?page=${t.id}`}>{__previewLocale === "en" ? "Open in the verification screen" : "検証画面で開く"}</AppLink>
        </div>
      ))}
    </div>
  )
}

function LayoutsDemo() {
  const __previewLocale = usePreviewLocale()
  const box = (className?: string) => <div className={cn("rounded-sm bg-muted", className)} />
  const items: [string, string, React.ReactNode][] = [
    ["全幅", "長い期間の推移、列の多い表", <div className="flex flex-1 flex-col gap-2 p-3">{box("h-full")}</div>],
    ["均等な複数の列", "同じ重要度の情報の比較。高さ、軸、単位をそろえる", <div className="grid flex-1 grid-cols-2 gap-2 p-3">{box()}{box()}</div>],
    ["メイン＋補足", "主要なグラフと、その内訳や件数", <div className="grid flex-1 grid-cols-[2fr_1fr] gap-2 p-3">{box()}<div className="flex flex-col gap-2"><div className={S.line} /><div className={cn(S.line, "w-2/3")} /></div></div>],
    ["Chart＋Table", "傾向から具体的なデータへ進む", <div className="flex flex-1 flex-col gap-2 p-3">{box("h-12")}<div className={S.line} /><div className={S.line} /><div className={cn(S.line, "w-3/4")} /></div>],
  ]
  const english = [
    ["Full width", "Long trends and tables with many columns"],
    ["Equal columns", "Compare equally important data with aligned height, axes, and units"],
    ["Main and supporting", "A primary chart with its breakdown or counts"],
    ["Chart and table", "Move from trends to specific records"],
  ] as const
  return (
    <div className="grid gap-6 sm:grid-cols-2" data-testid="dl-layouts">
      {items.map(([name, use, schema], index) => (
        <div key={name} className="flex min-w-0 flex-col gap-2">
          <Schematic label={__previewLocale === "en" ? `${english[index][0]} layout` : `${name}の構成`}>{schema}</Schematic>
          <p className="text-ui font-medium">{__previewLocale === "en" ? english[index][0] : name}</p>
          <p className="text-caption text-muted-foreground">{__previewLocale === "en" ? english[index][1] : use}</p>
        </div>
      ))}
    </div>
  )
}

// 独立した領域：個別に読み込み、失敗し、再取得する。
function RegionsDemo() {
  const __previewLocale = usePreviewLocale()
  const [failA, setFailA] = useState(false)
  const [token, setToken] = useState(0)
  const range = { from: new Date(ANALYSIS_TODAY.getFullYear(), ANALYSIS_TODAY.getMonth(), 1), to: ANALYSIS_TODAY }
  const a = useBrowseData({
    query: `a:${token}`,
    fetcher: (k, { signal }) => {
      if (failA) analysisServer.failNext.overview = true
      return request("overview", k, () => activeOn(ANALYSIS_TODAY, defaultAnalysisFilters), { signal })
    },
  })
  const b = useBrowseData({
    query: `b:${token}`,
    fetcher: (k, { signal }) => request("retention", k, () => churnRateIn(range, defaultAnalysisFilters), { signal }),
  })
  return (
    <DemoFrame testId="dl-regions">
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-3 text-ui">
          <label className="flex min-h-10 cursor-pointer items-center gap-2">
            <input type="checkbox" checked={failA} onChange={(e) => setFailA(e.target.checked)} className="size-4 accent-[var(--primary)]" data-testid="dl-fail-a" />{__previewLocale === "en" ? "Cause the retrieval of the number of contracted companies to fail" : "契約企業数の取得を失敗させる"}</label>
          <Button variant="outline" size="xs" onClick={() => setToken((n) => n + 1)} data-testid="dl-reload">{__previewLocale === "en" ? "Re-retrieve both" : "両方を取得し直す"}</Button>
        </div>
        <PageColumns layout="equal">
          <AnalysisRegion
            title={__previewLocale === "en" ? "Number of contracted companies" : "契約企業数"}
            level={3}
            status={a.status}
            error={a.status === "error" ? { title: "契約企業数を取得できませんでした", description: "解約率は表示しています。", onRetry: () => { setFailA(false); a.reload() } } : null}
            data-testid="dl-region-a"
          >
            <MetricGroup>
              <Metric size="secondary" label={__previewLocale === "en" ? "As of November 25, 2026" : "2026/11/25時点"} value={loadable(a.status, a.data)} format={countFormat("社")} />
            </MetricGroup>
          </AnalysisRegion>
          <AnalysisRegion title={__previewLocale === "en" ? "This month's cancellation rate" : "今月の解約率"} level={3} status={b.status} data-testid="dl-region-b">
            <MetricGroup>
              <Metric size="secondary" label={__previewLocale === "en" ? "Interim results (25 days)" : "途中経過（25日間）"} value={loadable(b.status, b.data)} format={ratioFormat} />
            </MetricGroup>
          </AnalysisRegion>
        </PageColumns>
      </div>
    </DemoFrame>
  )
}

// タブと折りたたみの中のグラフ。Tabs と Accordion は既定で非表示の内容も DOM に残す（keepMounted）。
// 非表示の間は大きさが 0 になるため、Chart は大きさを測れるまで描かず、表示されたときに親の幅で描く。
function HiddenChartsDemo() {
  const __previewLocale = usePreviewLocale()
  const range = { from: new Date(ANALYSIS_TODAY.getFullYear(), ANALYSIS_TODAY.getMonth(), 1), to: ANALYSIS_TODAY }
  const b = mrrBridge(range, defaultAnalysisFilters)
  const bridge = [
    { key: "added", label: __previewLocale === "en" ? "New contracts" : "新規の契約", value: b.added },
    { key: "expansion", label: __previewLocale === "en" ? "Expansion" : "増額", value: b.expansion },
    { key: "contraction", label: __previewLocale === "en" ? "Contraction" : "減額", value: -b.contraction },
    { key: "churn", label: __previewLocale === "en" ? "Churn" : "解約", value: -b.churn },
  ]
  const profit = regions.map((r) => ({ key: r, label: analysisRegionLabel(r, __previewLocale), value: operatingProfitIn(range, { ...defaultAnalysisFilters, regions: [r] }) }))
  return (
    <DemoFrame testId="dl-hidden-charts">
      <div className="flex flex-col gap-8">
        <Tabs defaultValue="bridge">
          <TabsList>
            <TabsTrigger value="bridge">{__previewLocale === "en" ? "Breakdown of MRR fluctuations" : "MRR の増減の内訳"}</TabsTrigger>
            <TabsTrigger value="profit">{__previewLocale === "en" ? "Operating profit by region" : "地域別の営業利益"}</TabsTrigger>
          </TabsList>
          <TabsContent value="bridge" data-testid="dl-tab-bridge">
            <DiffBarChart items={bridge} format={yenFormat} title={__previewLocale === "en" ? "Breakdown of this month's MRR increase/decrease" : "今月の MRR の増減の内訳"} testId="dl-tab-bridge-chart" />
          </TabsContent>
          <TabsContent value="profit" data-testid="dl-tab-profit">
            <DiffBarChart items={profit} format={yenFormat} title={__previewLocale === "en" ? "Operating profit by region this month" : "今月の地域別の営業利益"} testId="dl-tab-profit-chart" />
          </TabsContent>
        </Tabs>
        <Accordion>
          <AccordionItem value="profit">
            <AccordionTrigger>{__previewLocale === "en" ? "Operating profit by region (collapsible)" : "地域別の営業利益（折りたたみ）"}</AccordionTrigger>
            <AccordionContent>
              <DiffBarChart items={profit} format={yenFormat} title={__previewLocale === "en" ? "Operating profit by region for this month (collapsible)" : "今月の地域別の営業利益（折りたたみ）"} testId="dl-accordion-chart" />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>
    </DemoFrame>
  )
}

export function DashboardLayoutPage() {
  const __previewLocale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / Data Analysis"
        name="Dashboard Layout"
        lead={__previewLocale === "en" ? "Arrange the analysis screens in the order that users think (current situation → change → factors → specific data → next action). Do not make all areas mandatory, but change the areas to focus on depending on the objective." : "分析の画面を、利用者が考える順（現在の状況 → 変化 → 要因 → 具体的なデータ → 次の行動）に並べる。すべての領域を必須にせず、目的に応じて厚くする領域を変える。"}
      />

      <Section title={__previewLocale === "en" ? "Three types" : "3 つの型"} lead={__previewLocale === "en" ? "Use them as criteria for design decisions rather than as fixed templates." : "固定のテンプレートではなく、設計の判断の基準として使う。"}>
        <TypesDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Placement of Charts and Tables" : "Chart と Table の配置"} lead={__previewLocale === "en" ? "Choose based on the relationship between the information. Do not use multiple columns solely to fill the screen." : "情報の関係から選ぶ。画面を埋めるためだけに複数の列にしない。"}>
        <LayoutsDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Independent areas" : "独立した領域"} lead={__previewLocale === "en" ? "Load, re-retrieve, and indicate errors for each area. Do not hide other areas due to partial failures. Metrics that need to be compared (values at the same point in time) should be collected in a single retrieval." : "領域ごとに読み込み、再取得、エラーを示す。一部の失敗で、ほかの領域を隠さない。比べる必要のある指標（同じ時点の値）は、1 回の取得でそろえる。"}>
        <RegionsDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Graphs in tabs and accordions" : "タブと折りたたみの中のグラフ"} lead={__previewLocale === "en" ? "Tabs and Accordions leave hidden content in the DOM. For graphs that are hidden, do not render them but reserve space for them, and when they are displayed, render them with the width of their parent." : "Tabs と Accordion は、非表示の内容も DOM に残す。非表示の間のグラフは描かずに場所だけを確保し、表示したときに親の幅で描く。"}>
        <HiddenChartsDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Criteria for decision-making" : "判断基準"}>
        <Rules
          rows={[
            [(__previewLocale === "en" ? "Maximum width and margin" : "最大幅と余白"), (__previewLocale === "en" ? "Page Layout Wide (up to 1440px). Desktop 24px, mobile 16px. 24px between charts arranged, 48px between sections, 64-96px between chapters of large analysis. A large number of column monitoring tables should not have a maximum width" : "Page Layout の Wide（最大 1440px）。余白はデスクトップ 24px、モバイル 16px。並べたグラフの間は 24px、セクションの間は 48px、大きな分析の章の間は 64〜96px。列の多い監視の表は最大幅を設けなくてよい")],
            [(__previewLocale === "en" ? "Separation" : "区切り"), (__previewLocale === "en" ? "Consider whitespace, type hierarchy, a thin divider, a background, then a card. Do not put every chart or metric in a card, and do not nest cards." : "余白 → 文字の強弱 → 細い線 → 背景 → Card の順に検討する。グラフや指標を機械的に Card で囲まない。Card を入れ子にしない")],
            [(__previewLocale === "en" ? "Chart Height" : "グラフの高さ"), (__previewLocale === "en" ? "Auxiliary chart 96-160px, standard 240-320px, major chart 320-480px, and axis characters, legends, and data quantity" : "補助のグラフ 96〜160px、標準 240〜320px、主要なグラフ 320〜480px を目安にし、軸の文字、凡例、データの量で決める")],
            [(__previewLocale === "en" ? "Operation position" : "操作の位置"), (__previewLocale === "en" ? "Place page-wide filters below the Page Header. Put chart-specific aggregation and display controls beside that chart’s heading." : "ページ全体の条件は Page Header の直下。グラフだけの集計単位や表示形式は、そのグラフの見出しの右")],
            [(__previewLocale === "en" ? "First View" : "最初の表示"), (__previewLocale === "en" ? "The purpose of the page, the main indicator, the duration of the analysis, and the important abnormalities are explained first. Do not aim to fit the entire screen. Don't create a nested scroll area" : "ページの目的、主要な指標、分析の対象の期間、重要な異常を先に置く。全体を 1 画面に収めることを目標にしない。入れ子のスクロールの領域を作らない")],
            [(__previewLocale === "en" ? "Refresh" : "再取得"), (__previewLocale === "en" ? "When keeping the previous result, label it as updating and show the conditions that produced it. Skip the indicator for refreshes under 200 ms. Do not present stale results as if they matched the new conditions." : "前の結果を残す場合は、内容を薄くせずに、「更新中」と表示中の結果の条件を文字で示す（200ms 未満の再取得では示さない）。古い結果を現在の条件の結果と誤認させない")],
            [(__previewLocale === "en" ? "Real-time Updates" : "リアルタイムの更新"), (__previewLocale === "en" ? "Update values in place without changing row order, focus, or scroll position. Show the number of new items and insert them when the user requests it. Let users pause automatic updates." : "値をその場で書き換え、行の順序、フォーカス、スクロールの位置を変えない。新しい項目は件数を示し、利用者が押したときに表示する。自動の更新を止められるようにする")],
            [(__previewLocale === "en" ? "Customization" : "カスタマイズ"), (__previewLocale === "en" ? "The product makes a reasonable shape composition. Consider only if the purpose is different for each user and return to the standard configuration" : "製品が合理的な初期の構成を作る。並べ替えなどは、利用者ごとに目的が異なる場合だけ検討し、標準の構成に戻せるようにする")],
            [(__previewLocale === "en" ? "Mobile" : "モバイル"), (__previewLocale === "en" ? "Use one column while preserving the reading order. Keep charts large enough to read, and confine horizontal scrolling to the table area." : "考える順を保ったまま 1 列にする。グラフを読めない大きさまで縮めない。表の横スクロールは表の領域の中だけ")],
          ]}
        />
      </Section>

      <Section title={__previewLocale === "en" ? "Accessibility" : "アクセシビリティ"}>
        <Bullets
          items={[
            (__previewLocale === "en" ? "Each area has a heading (h2, h3) and can be moved from the list of headings." : "各領域は見出し（h2、h3）を持ち、見出しの一覧から移動できる。"),
            (__previewLocale === "en" ? "Set aria-busy while a region loads or refreshes. Put an error with role=\"alert\" inside the affected region." : "読み込み中と再取得中の領域に aria-busy を付ける。領域のエラーは role=\"alert\" で、失敗した領域の中に示す。"),
            (__previewLocale === "en" ? "The graph should have the name of the purpose and make sure that the same number is checked in the table." : "グラフには目的の名前を付け、同じ数値を表で確かめられるようにする（「数値を表で見る」）。"),
            (__previewLocale === "en" ? "Not read every time you update real-time. The number of new alerts is shown by the name of the button." : "リアルタイムの更新のたびに読み上げない。新しいアラートの件数はボタンの名前で示す。"),
          ]}
        />
      </Section>

      <Section title={__previewLocale === "en" ? "Use/Avoid" : "使う・避ける"}>
        <Compare
          bad={
            <Mock label={__previewLocale === "en" ? "Example of a dashboard with cards of the same size arranged in 3 columns and 2 rows" : "同じ大きさのカードを 3 列 2 行に並べたダッシュボードの例"}>
              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="h-12 rounded-md border border-border" />
                ))}
              </div>
            </Mock>
          }
          badNote={__previewLocale === "en" ? "There is no logical order, so it's unclear where to start reading." : "考える順がなく、どこから読めばよいかわからない。"}
          good={
            <Mock label={__previewLocale === "en" ? "Example of a dashboard arranged in the order of key indicators, full-width trends, breakdowns, and tables" : "主要な指標、全幅の推移、内訳と表の順に並べたダッシュボードの例"}>
              <div className="flex gap-4">
                <span className="h-6 w-20 rounded-sm bg-muted-foreground/40" />
                <span className="h-4 w-12 self-end rounded-sm bg-border" />
                <span className="h-4 w-12 self-end rounded-sm bg-border" />
              </div>
              <div className="h-12 rounded-sm bg-muted" />
              <div className="grid grid-cols-[2fr_1fr] gap-2">
                <div className="h-8 rounded-sm bg-muted" />
                <div className="h-8 rounded-sm bg-muted/60" />
              </div>
            </Mock>
          }
          goodNote={__previewLocale === "en" ? "The importance is indicated by size and position, in the order of current status → trends → breakdown." : "現在の状況 → 推移 → 内訳の順に、重要度を大きさと位置で示す。"}
        />
      </Section>
    </article>
  )
}
