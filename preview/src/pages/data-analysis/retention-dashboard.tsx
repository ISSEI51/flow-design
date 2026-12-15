import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react"
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"

import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, chartAnimation, chartStyles, type ChartConfig } from "@/components/ui/chart"
import { Checkbox } from "@/components/ui/checkbox"
import { DataTableAppliedFilters, type AppliedFilter } from "@/components/ui/data-table"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDate, fromDateString, toDateString } from "@/lib/date"
import { TableScrollArea } from "@/patterns/table-scroll-area"
import { useAppShell } from "@/patterns/app-shell"
import { AnalysisPeriodFilter, ComparisonSelect } from "@/patterns/analysis-controls"
import { GranularitySelect } from "./analysis-controls-locale"
import { describeRange, type ComparisonRange, type DayRange } from "@/patterns/analysis-period"
import { scopeFilters, useCrossFilter, type CrossFilterSelection } from "@/patterns/analysis-query"
import { useAnalysisQuery } from "./analysis-query-locale"
import { AnalysisRegion, AnalysisScopeNote } from "./analysis-region"
import { useFilterDraft } from "@/patterns/browse-query"
import { useBrowseData } from "@/patterns/browse-data"
import { compareValues } from "@/patterns/comparison"
import { DataRegionError } from "@/patterns/data-states"
import { DrillDownLink, captureAnalysisPosition, useAnalysisPositionRestore, type AnalysisPosition } from "@/patterns/drill-down"
import { getRecordNeighbors } from "@/patterns/list-detail"
import { ComparisonValue, Metric, MetricDefinition, MetricGroup, Sparkline } from "./analysis-metric"
import { PageColumns, PageLayout } from "@/patterns/page-layout"
import { PageHeader, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { Section, SectionHeader, SectionHeading, SectionStack, SectionTitle } from "@/patterns/section-layout"

import {
  accountDetail,
  churnByPlan,
  churnByTerm,
  churnTrend,
  churnedAccountList,
  retentionSummary,
  withScope,
  type AccountDetail,
  type ChurnedListRow,
} from "../../data/data-analysis/analysis-model"
import { AnalysisRequestError, request } from "../../data/data-analysis/analysis-server"
import {
  ANALYSIS_TODAY,
  DATA_START,
  defaultAnalysisFilters,
  inDataRange,
  plans,
  regionLabels,
  termLabels,
  terms,
  type AnalysisFilters,
  type Plan,
  type Term,
} from "../../data/data-analysis/subscriptions"
import { BreakdownBars, ChartDetails, analysisPlanLabel, analysisRegionLabel, analysisTermLabel, countFormat, fmt, ratioFormat, ready, yenFormat , localizedMetricFormat} from "./analysis-parts"
import { scopeOf, staleLabelOf, useAnalysisData, useSession, type ShownConditions } from "./analysis-session"
import { APP, appHref, paramsFromQuery, queryFromParams, replaceHash, singleRegionQuery, type Route } from "./analysis-route"
import { OutOfScopeNotice, RegionNotice, RegionSelect, analysisContextFor, unfairReason, localizedBaselineShort, localizedComparisonShort, loadable, workspaceRegionReason } from "./business-dashboard"
import { usePreviewLocale } from "../../preview-locale"
import { englishAppliedFilterLabels } from "../data-display/table-control-labels"

// Analytical Dashboard（分析・原因の究明）の例：顧客維持の分析。
// 考える順：解約の状況（指標）→ 推移 → プラン別・契約期間別の内訳（Cross-filtering）→ 解約した企業 → 企業の詳細 → 業務画面。
//
// 製品（この画面）の責務として行うこと
// - URL への同期：期間、比較、集計単位、地域、契約期間（history.replaceState）。
// - 分析の画面の記録（履歴の項目ごと）：Cross-filtering の選択、表の並び順とページ、解約の理由の条件、スクロールの位置と操作元。
//   Drill-down のリンクを押したときに記録し、戻る（ブラウザの戻る、Breadcrumb の 1 つ上）で復元する。データは取得し直す。

type Snapshot = {
  /** Cross-filtering の選択と、そのときの resetKey（全体条件とスコープ）。同じ resetKey の場合だけ復元する */
  cross: { selection: CrossFilterSelection | null; resetKey?: string } | null
  sort: "end" | "fee"
  page: number
  reason: string | null
  position: AnalysisPosition
}

const snapshots = new Map<string, Snapshot>()
let keySeq = 0
type HistoryState = { fdAnalysisKey?: string; fdParentKey?: string }
const historyState = () => (window.history.state ?? {}) as HistoryState

export function isRestoring(route: Route) {
  if (route.page !== "retention" && route.page !== "retention-accounts") return false
  const key = historyState().fdAnalysisKey
  return Boolean(key && snapshots.has(key))
}

/** この履歴の項目の記録のキー。ない場合は効果の中で付ける（描画中は書き込まない） */
function useHistoryKey() {
  const [key] = useState(() => historyState().fdAnalysisKey ?? `analysis-${++keySeq}-${Date.now()}`)
  useEffect(() => {
    if (historyState().fdAnalysisKey !== key) window.history.replaceState({ ...historyState(), fdAnalysisKey: key }, "")
  }, [key])
  return key
}

/** Drill-down のリンクを押したときに、記録を保存し、移動先の履歴の項目に戻り先を記録する */
function useDrillCapture(key: string, snapshot: () => Omit<Snapshot, "position">, rootRef: React.RefObject<HTMLElement | null>) {
  const { mainRef } = useAppShell()
  return (e: MouseEvent) => {
    const link = (e.target as Element).closest<HTMLAnchorElement>("a[data-drill-origin]")
    if (!link || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    snapshots.set(key, { ...snapshot(), position: captureAnalysisPosition({ scrollElement: mainRef.current, origin: link, root: rootRef.current }) })
    e.preventDefault()
    window.location.hash = link.getAttribute("href")!.replace(/^#/, "")
    window.history.replaceState({ fdParentKey: key }, "")
  }
}

const reasons = ["利用頻度が低い", "予算の削減", "他社の製品に移行", "事業の縮小", "機能が不足している", "担当者の異動"]
const englishReasons: Record<string, string> = {
  "利用頻度が低い": "Low usage", "予算の削減": "Budget reduction", "他社の製品に移行": "Moved to another product",
  "事業の縮小": "Business downsizing", "機能が不足している": "Missing features", "担当者の異動": "Contact reassigned",
}
const PAGE_SIZE = 10

const toKey = (d: Date) => toDateString(d)
const periodParams = (range: DayRange) => ({ from: toKey(range.from), to: toKey(range.to) })

function baseRange(c: ComparisonRange) {
  return c.status === "ready" ? c.range : null
}

// 凡例の印の間隔（dash）は、下の Line の strokeDasharray と同じにする（印が線と同じ見た目になる）
const trendConfig = {
  ratePct: { label: "解約率（確定した区間）", color: "var(--chart-1)", indicator: "line" },
  partialPct: { label: "途中の区間", color: "var(--chart-1)", indicator: "dashed", dash: "2 3" },
  previousYearPct: { label: "前年", color: "var(--border-strong)", indicator: "dashed", dash: "4 4" },
} satisfies ChartConfig

const pct = (v: number) => `${(v * 100).toFixed(1)}%`

// ---------------------------------------------------------------- 分析の画面
export function RetentionDashboard({ route }: { route: Route }) {
  const __previewLocale = usePreviewLocale()
  const historyKey = useHistoryKey()
  const restore = snapshots.get(historyKey) ?? null
  const { session } = useSession()
  const scope = scopeOf(session)
  const context = useMemo(() => analysisContextFor(session.timeZone), [session.timeZone])
  // URL の地域が複数の場合は、この画面で選べる 1 つにし、知らせる（画面に示す条件と、集計の条件を同じにする）
  const restored = useMemo(() => singleRegionQuery(queryFromParams(route.params), __previewLocale), [__previewLocale]) // eslint-disable-line react-hooks/exhaustive-deps
  const a = useAnalysisQuery<AnalysisFilters>({
    locale: __previewLocale,
    defaultQuery: { period: { kind: "relative", id: "last-12-months" }, comparison: "previous-year", filters: defaultAnalysisFilters },
    initialQuery: restored.query,
    context,
    // 解約率は日単位の契約の状態から集計するため、時間の粒度を提供しない（製品が指標ごとに選ぶ）
    allowedGranularities: ["day", "week", "month", "quarter", "year"],
    onQueryChange: (q) => replaceHash(`${APP}?${paramsFromQuery("retention", q).toString()}`),
  })
  // 使わなかった地域を URL に残さない
  useEffect(() => {
    if (restored.notice) replaceHash(`${APP}?${paramsFromQuery("retention", a.query).toString()}`)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const period = a.period
  const range = period.status === "ready" ? period.range : null
  const base = baseRange(a.comparison)
  // ワークスペース（データのスコープ）の条件は、サーバーが加える（画面の絞り込みで外せない）。画面の条件との積集合で、
  // 重ならない場合（九州支店で地域「関東」）は取得しない。ready の filters が、実際に集計に使う条件である
  const wsScoped = withScope(session.workspace, a.query.filters)
  const outOfScope = wsScoped.status !== "ready"
  const filters = wsScoped.status === "ready" ? wsScoped.filters : a.query.filters
  // 全体条件かスコープが変わったら、Cross-filtering の選択を解除する。戻ったときも、同じ条件とスコープの場合だけ復元する。
  const cross = useCrossFilter({ resetKey: JSON.stringify([scope, a.key]), initialSelection: restore?.cross ?? null })
  const [sort, setSort] = useState<"end" | "fee">(restore?.sort ?? "end")
  const [page, setPage] = useState(restore?.page ?? 0)
  const [reason, setReason] = useState<string | null>(restore?.reason ?? null)
  const key = outOfScope ? null : a.key
  // 取得の結果に含める、実際に集計に使った条件（再取得の間の staleLabel に使う）
  const condOf = (f: AnalysisFilters, extra?: Partial<ShownConditions>): ShownConditions => ({ range, filters: f, timeZone: session.timeZone, ...extra })

  // 取得の結果に、集計に使った比較の条件を含める（再取得の間は、見出しと公平さを表示中の結果の条件で示す）
  const summary = useAnalysisData("retention", key, () => ({ ...retentionSummary({ range: range!, base, filters }), cmp: a.comparison, cond: condOf(filters) }), scope)
  const trendKey = key === null ? null : `${key}:${a.granularity}`
  const trend = useAnalysisData("trend", trendKey, () => ({ rows: churnTrend({ range: range!, granularity: a.granularity, filters, context }), cond: condOf(filters, { granularity: a.granularity }) }), scope)
  const byPlan = useAnalysisData("breakdown", key, () => ({ rows: churnByPlan({ range: range!, base, filters }), cond: condOf(filters) }), scope)
  // Cross-filtering：プラン別の内訳で選んだプランを、契約期間別の内訳と企業の一覧に適用する（選択元のプラン別の内訳と、指標には適用しない）。
  // 適用する領域ごとに forRegion で選択を取り出す（targets に含めない領域には適用しない）
  const scopeFor = (sel: CrossFilterSelection | null) => (sel ? scopeFilters(filters, { plans: [sel.value as Plan] }) : ({ status: "ready", filters, narrowed: [] } as const))
  const noTargetText = __previewLocale === "en" ? "The selected plan does not overlap with the page filters, so there are no results." : "選んだプランは、ページ全体の条件と重ならないため、対象がありません。"
  const planSel = cross.forRegion("by-term")
  const scoped = scopeFor(planSel)
  // 全体条件と重ならない場合（conflict）は、対象がない。条件を外して全件を取得しない。
  const scopedFilters = scoped.status === "ready" ? scoped.filters : null
  const scopedKey = key !== null && scopedFilters ? JSON.stringify([key, scopedFilters]) : null
  const byTerm = useAnalysisData("breakdown", scopedKey, () => ({ rows: churnByTerm({ range: range!, base, filters: scopedFilters! }), cond: condOf(scopedFilters!) }), scope)
  const listSel = cross.forRegion("accounts")
  const listScoped = scopeFor(listSel)
  const listFilters = listScoped.status === "ready" ? listScoped.filters : null
  const listKey = key !== null && listFilters ? JSON.stringify([key, listFilters, reason, session.role, session.hiddenCountPolicy]) : null
  const list = useAnalysisData(
    "accounts",
    listKey,
    () => ({
      ...churnedAccountList({ range: range!, filters: listFilters!, role: session.role, reason, hiddenCountPolicy: session.hiddenCountPolicy }),
      cond: condOf(listFilters!, { extra: reason ? [__previewLocale === "en" ? `Churn reason: ${englishReasons[reason] ?? reason}` : `解約の理由：${reason}`] : [] }),
    }),
    scope
  )
  const stale = (d: Parameters<typeof staleLabelOf>[0]) => staleLabelOf(d, session, __previewLocale)
  const noTarget = scoped.status !== "ready" ? noTargetText : null
  const listNoTarget = listScoped.status !== "ready" ? noTargetText : null

  // 条件が変わったら一覧の 1 ページ目に戻す。前回の条件と比べて判断する（復元した最初の描画と、StrictMode の effect の再実行では戻さない）。
  const prevListCondition = useRef(JSON.stringify([listKey, sort]))
  useEffect(() => {
    const next = JSON.stringify([listKey, sort])
    if (prevListCondition.current === next) return
    prevListCondition.current = next
    setPage(0)
  }, [listKey, sort])

  const rootRef = useRef<HTMLDivElement>(null)
  const { mainRef } = useAppShell()
  const allReady = [summary, trend, byPlan, byTerm, list].every((d) => d.status === "ready")
  useAnalysisPositionRestore({
    position: restore?.position ?? null,
    ready: allReady,
    root: rootRef,
    scrollElement: mainRef,
    fallbackFocus: () => rootRef.current?.querySelector("h1") ?? null,
    onRestored: () => snapshots.delete(historyKey),
  })
  const onClickCapture = useDrillCapture(historyKey, () => ({ cross: cross.snapshot, sort, page, reason }), rootRef)

  // その他の条件（契約期間）：まとめて適用する。開くたびに適用中の条件から始め、閉じると破棄する。
  const draft = useFilterDraft({ value: { terms: filters.terms }, defaultValue: { terms: [] as Term[] }, onApply: (v) => a.setFilters({ terms: v.terms }) })
  const hidden: AppliedFilter[] = filters.terms.map((t) => ({
    id: `term-${t}`,
    label: __previewLocale === "en" ? "Contract period" : "契約期間",
    value: analysisTermLabel(t, __previewLocale),
    onRemove: () => a.setFilters({ terms: filters.terms.filter((x) => x !== t) }),
  }))

  const s = summary.data
  const st = summary.status
  const shownCmp = s?.cmp ?? a.comparison
  const cmpReady = shownCmp.status === "ready" && a.comparison.status === "ready"
  const cmpLabel = shownCmp.status === "ready" ? localizedComparisonShort(shownCmp.mode, __previewLocale) : ""
  const baseLabel = shownCmp.status === "ready" ? localizedBaselineShort(shownCmp.mode, __previewLocale) : ""
  const cv = (pair: { current: number | null; baseline: number | null } | undefined, kind: "amount" | "ratio" = "amount") =>
    st === "error"
      ? compareValues({ current: { status: "unavailable" }, baseline: undefined })
      : !pair || st === "loading" || st === "idle"
        ? compareValues({ current: { status: "loading" }, baseline: undefined })
        : compareValues({ current: ready(pair.current), baseline: cmpReady ? ready(pair.baseline) : undefined, kind, incomparableReason: unfairReason(shownCmp) })

  // 内訳の 2 つのグラフは同じ軸（解約率の最大値）で描く
  const axisMax = Math.max(...(byPlan.data?.rows ?? []).map((r) => r.rate ?? 0), ...(byTerm.data?.rows ?? []).map((r) => r.rate ?? 0), 0)
  // Drill-down の URL。全体条件を引き継ぎ、期間は固定の日付にする（相対期間は、開いた日と戻った日で変わるため）。
  // Drill-down で加える条件は dplan、dterm に分け、全体条件（term）と区別する。
  const drillHref = ({ dplan, dterm, period: p }: { dplan?: string; dterm?: string; period?: { from: string; to: string } }) => {
    const q = paramsFromQuery("retention-accounts", a.query)
    q.delete("period")
    const r = p ?? (range ? periodParams(range) : null)
    if (r) {
      q.set("from", r.from)
      q.set("to", r.to)
    }
    if (dplan) q.set("dplan", dplan)
    if (dterm) q.set("dterm", dterm)
    return `${APP}?${q.toString()}`
  }

  const rows = useMemo(() => {
    const r = [...(list.data?.rows ?? [])]
    return sort === "fee" ? r.sort((x, y) => y.fee - x.fee || x.id.localeCompare(y.id)) : r
  }, [list.data, sort])

  return (
    <PageLayout width="wide" data-testid="analysis-retention">
      <div ref={rootRef} onClickCapture={onClickCapture} className="flex min-w-0 flex-col gap-8">
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>{__previewLocale === "en" ? "Customer retention analysis" : "顧客維持の分析"}</PageHeaderTitle>
            <PageHeaderDescription>{__previewLocale === "en" ? "fictitious data. Churn rate = Number of contracts canceled during the period ÷ Number of contracts under contract the day before the first day of the period." : "架空のデータ。解約率 = 期間に解約した件数 ÷ 期間の初日の前日に契約中だった件数。"}</PageHeaderDescription>
          </PageHeaderContent>
        </PageHeader>

        <div className="flex min-w-0 flex-col gap-3">
          <div role="group" aria-label={__previewLocale === "en" ? "Conditions for the entire page" : "ページ全体の条件"} className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-4" data-testid="analysis-global-filters">
            <AnalysisPeriodFilter
              locale={__previewLocale === "en" ? "en-US" : "ja-JP"}
              label={__previewLocale === "en" ? "Period" : undefined}
              value={a.query.period}
              onValueChange={a.setPeriod}
              presets={["last-12-months", "this-fiscal-year", "last-fiscal-year", "last-90-days", "last-month"]}
              resolved={period}
              context={context}
              min={DATA_START}
            />
            <ComparisonSelect
              locale={__previewLocale === "en" ? "en-US" : "ja-JP"}
              label={__previewLocale === "en" ? "Compare with" : undefined}
              value={a.query.comparison}
              onValueChange={(m) => a.setComparison(m)}
              options={["previous-year", "previous-month", "previous-period", "custom", "none"]}
              comparison={a.comparison}
              period={period}
              customRange={a.query.comparisonCustom}
              onCustomRangeChange={(r) => a.setComparison("custom", r)}
              context={context}
              min={DATA_START}
            />
            <RegionSelect value={filters.regions} onChange={(regions) => a.setFilters({ regions })} disabledReason={workspaceRegionReason(session.workspace, __previewLocale)} />
            <div className="flex flex-col gap-1">
              <span className="text-caption text-transparent select-none" aria-hidden="true">
                .
              </span>
              <Popover open={draft.open} onOpenChange={draft.onOpenChange}>
                <PopoverTrigger render={<Button variant="secondary" size="sm" data-testid="retention-more" />}>{__previewLocale === "en" ? "Other criteria" : "その他の条件"}{filters.terms.length ? (__previewLocale === "en" ? ` (${filters.terms.length})` : `（${filters.terms.length}）`) : ""}
                </PopoverTrigger>
                <PopoverContent align="start" className="w-72" data-testid="retention-more-popover">
                  <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-ui font-semibold">{__previewLocale === "en" ? "Contract period" : "契約期間"}</legend>
                    {terms.map((t) => (
                      <label key={t} className="flex min-h-10 cursor-pointer items-center gap-3 text-ui">
                        <Checkbox
                          checked={draft.draft.terms.includes(t)}
                          onCheckedChange={(c) => draft.set((d) => ({ terms: c ? [...d.terms, t] : d.terms.filter((x) => x !== t) }))}
                        />
                        {analysisTermLabel(t, __previewLocale)}
                      </label>
                    ))}
                  </fieldset>
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => draft.onOpenChange(false)}>{__previewLocale === "en" ? "Cancel" : "キャンセル"}</Button>
                    <Button size="sm" onClick={draft.apply} disabled={!draft.dirty}>{__previewLocale === "en" ? "Apply" : "適用する"}</Button>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>
          {/* 隠れている条件（その他の条件）だけを Chip で示す。見えている期間と地域は重複して示さない */}
          {hidden.length > 0 && <DataTableAppliedFilters filters={hidden} onClearAll={() => a.setFilters({ terms: [] })} labels={__previewLocale === "en" ? englishAppliedFilterLabels : undefined} />}
          <RegionNotice notice={restored.notice} />
        </div>

        {range && !inDataRange(range) && (
          <DataRegionError
            variant="warning"
            title={__previewLocale === "en" ? "The period includes days outside the scope of the aggregation" : "期間に、集計の対象の範囲の外の日が含まれます"}
            description={__previewLocale === "en" ? `Data can be aggregated from ${DATA_START.toLocaleDateString("en-US")} through ${ANALYSIS_TODAY.toLocaleDateString("en-US")}. Values for periods outside this range are shown as “No data” and are not counted as zero.` : `集計できるのは ${formatDate(DATA_START)}〜${formatDate(ANALYSIS_TODAY)} です。範囲の外を含む期間の値は「データなし」と示し、0 として数えません。`}
            data-testid="retention-out-of-range"
          />
        )}
        {outOfScope ? (
          <OutOfScopeNotice filters={a.query.filters} onClear={() => a.setFilters({ regions: [] })} />
        ) : (
        <SectionStack spacing="section">
          <AnalysisRegion title={__previewLocale === "en" ? "Cancellation status" : "解約の状況"} status={st} staleLabel={stale(summary)} error={st === "error" ? { title: "解約の状況を取得できませんでした", description: "ほかの領域は表示しています。", onRetry: summary.reload } : null} data-testid="retention-summary">
            <MetricGroup>
              <Metric
                label={__previewLocale === "en" ? "Cancellation rate" : "解約率"}
                value={loadable(st, s?.churnRate.current)}
                format={ratioFormat}
                definition={
                  <MetricDefinition label={__previewLocale === "en" ? "Cancellation rate" : "解約率"}>
                    <p>{__previewLocale === "en" ? `Companies churned in the period ÷ companies under contract the day before the period began (${fmt(s?.activeAtStart, localizedMetricFormat(countFormat("件"), "en"))}). Companies that joined during the period are excluded from the denominator.` : `期間に解約した件数 ÷ 期間の初日の前日に契約中だった件数（${fmt(s?.activeAtStart, countFormat("件"))}）。期間の途中に契約した企業は分母に含めない。`}</p>
                  </MetricDefinition>
                }
                comparison={cmpReady && <ComparisonValue result={cv(s?.churnRate, "ratio")} label={cmpLabel} baseline={`${baseLabel} ${fmt(s?.churnRate.baseline, localizedMetricFormat(ratioFormat, __previewLocale))}`} direction="decrease" kind="ratio" format={ratioFormat} data-testid="retention-rate-comparison" />}
                data-testid="retention-rate"
              />
              <Metric
                label={__previewLocale === "en" ? "Companies that canceled their contracts" : "解約した企業"}
                value={loadable(st, s?.churned.current)}
                format={countFormat("社")}
                comparison={cmpReady && <ComparisonValue result={cv(s?.churned)} label={cmpLabel} baseline={`${baseLabel} ${fmt(s?.churned.baseline, localizedMetricFormat(countFormat("社"), __previewLocale))}`} direction="decrease" format={countFormat("社")} show="difference" />}
                action={range && <DrillDownLink origin="metric-churned" href={drillHref({})}>{__previewLocale === "en" ? "See list of companies" : "企業の一覧を見る"}</DrillDownLink>}
                data-testid="retention-churned"
              />
              <Metric
                label={__previewLocale === "en" ? "Total monthly amount canceled" : "解約した月額の合計"}
                value={loadable(st, s?.churnMrr.current)}
                format={yenFormat}
                comparison={cmpReady && <ComparisonValue result={cv(s?.churnMrr)} label={cmpLabel} baseline={`${baseLabel} ${fmt(s?.churnMrr.baseline, localizedMetricFormat(yenFormat, __previewLocale))}`} direction="decrease" format={yenFormat} />}
              />
            </MetricGroup>
          </AnalysisRegion>

          <AnalysisRegion
            title={__previewLocale === "en" ? "Churn rate trends" : "解約率の推移"}
            divider
            status={trend.status}
            staleLabel={stale(trend)}
            error={trend.status === "error" ? { title: "解約率の推移を取得できませんでした", onRetry: trend.reload } : null}
            actions={<GranularitySelect locale={__previewLocale === "en" ? "en-US" : "ja-JP"} label={__previewLocale === "en" ? "Aggregation unit" : undefined} value={a.granularity} onValueChange={a.setGranularity} options={a.granularities} shown={["day", "week", "month", "quarter", "year"]} />}
            conditions={
              a.notice ? (
                <p role="status" className="text-caption text-foreground" data-testid="granularity-notice">
                  {a.notice}
                </p>
              ) : null
            }
            data-testid="retention-trend"
          >
            {trend.data && <ChurnTrend rows={trend.data.rows} drill={(row, series) => drillHref({ period: series === "current" ? { from: row.from, to: row.to } : { from: row.pyFrom, to: row.pyTo } })} />}
          </AnalysisRegion>

          <Section divider data-testid="retention-breakdown">
            <SectionHeader>
              <SectionHeading>
                <SectionTitle>{__previewLocale === "en" ? "Breakdown of plans and contract periods" : "プランと契約期間の内訳"}</SectionTitle>
                <p className="text-caption text-muted-foreground">{__previewLocale === "en" ? "Once you select a plan, the breakdown by contract period and the list of companies will be filtered by that plan. The two graphs are plotted on the same axis." : "プランを選ぶと、契約期間別の内訳と企業の一覧をそのプランで絞り込みます。2 つのグラフは同じ軸で描いています。"}</p>
              </SectionHeading>
            </SectionHeader>
            {cross.selection && (
              <div className="flex flex-wrap items-center gap-3" data-testid="cross-filter-state">
                <DataTableAppliedFilters
                  labels={__previewLocale === "en" ? englishAppliedFilterLabels : undefined}
                  filters={[{ id: "cross", label: __previewLocale === "en" ? "Selected plan" : "選択中のプラン", value: cross.selection.label, onRemove: cross.clear }]}
                />
                <span className="text-caption text-muted-foreground">{__previewLocale === "en" ? "It is applied to the breakdown by contract period and the list of companies that have canceled their contracts." : "契約期間別の内訳と、解約した企業の一覧に適用しています。"}</span>
              </div>
            )}
            <PageColumns layout="equal">
              <AnalysisRegion
                title={__previewLocale === "en" ? "Churn rate by plan" : "プラン別の解約率"}
                level={3}
                status={byPlan.status}
                staleLabel={stale(byPlan)}
                error={byPlan.status === "error" ? { title: "プラン別の内訳を取得できませんでした", onRetry: byPlan.reload } : null}
                data-testid="retention-by-plan"
              >
                {byPlan.data && (
                  <BreakdownBars
                    testId="by-plan"
                    items={byPlan.data.rows.map((r) => ({ key: r.key, label: analysisPlanLabel(r.key, __previewLocale), value: r.rate, detail: __previewLocale === "en" ? `${fmt(r.churned, localizedMetricFormat(countFormat("社"), __previewLocale))} churned (${fmt(r.base, localizedMetricFormat(countFormat("社"), __previewLocale))} at start)` : `${fmt(r.churned, localizedMetricFormat(countFormat("社"), __previewLocale))}が解約（期首 ${fmt(r.base, localizedMetricFormat(countFormat("社"), __previewLocale))}）` }))}
                    format={ratioFormat}
                    max={axisMax}
                    selected={cross.selection?.source === "by-plan" && cross.selection.field === "plan" ? cross.selection.value : null}
                    // 適用する領域を選ぶ（契約期間別の内訳と企業の一覧）。主要な指標とプラン別の内訳（選択元）には適用しない
                    onSelect={(item) => cross.toggle({ source: "by-plan", field: "plan", value: item.key, label: item.label, targets: ["by-term", "accounts"] })}
                    selectLabel={(item) => __previewLocale === "en" ? `Filter by ${item.label} (churn rate ${fmt(item.value, localizedMetricFormat(ratioFormat, __previewLocale))})` : `${item.label}で絞り込む（解約率 ${fmt(item.value, localizedMetricFormat(ratioFormat, __previewLocale))}）`}
                    drillHref={(item) => drillHref({ dplan: item.key })}
                    drillLabel={(item) => __previewLocale === "en" ? `View breakdown for ${item.label}` : `${item.label}の内訳を見る`}
                  />
                )}
              </AnalysisRegion>
              <AnalysisRegion
                title={__previewLocale === "en" ? "Churn rate by contract period" : "契約期間別の解約率"}
                level={3}
                status={noTarget ? "ready" : byTerm.status}
                staleLabel={stale(byTerm)}
                conditions={planSel ? <AnalysisScopeNote>{__previewLocale === "en" ? `Plan: ${planSel.label} (selected from the plan breakdown)` : `プラン：${planSel.label}（プラン別の内訳で選択）`}</AnalysisScopeNote> : null}
                error={byTerm.status === "error" ? { title: "契約期間別の内訳を取得できませんでした", onRetry: byTerm.reload } : null}
                data-testid="retention-by-term"
              >
                {noTarget ? (
                  <p className="text-ui text-muted-foreground">{noTarget}</p>
                ) : byTerm.data && (
                  <BreakdownBars
                    testId="by-term"
                    items={byTerm.data.rows.map((r) => ({ key: r.key, label: analysisTermLabel(r.key, __previewLocale), value: r.rate, detail: __previewLocale === "en" ? `${fmt(r.churned, localizedMetricFormat(countFormat("社"), __previewLocale))} churned (${fmt(r.base, localizedMetricFormat(countFormat("社"), __previewLocale))} at start)` : `${fmt(r.churned, localizedMetricFormat(countFormat("社"), __previewLocale))}が解約（期首 ${fmt(r.base, localizedMetricFormat(countFormat("社"), __previewLocale))}）` }))}
                    format={ratioFormat}
                    max={axisMax}
                    drillHref={(item) => drillHref({ dplan: planSel?.value, dterm: item.key })}
                    drillLabel={(item) => __previewLocale === "en" ? `View companies for ${item.label}` : `${item.label}の企業を見る`}
                  />
                )}
              </AnalysisRegion>
            </PageColumns>
          </Section>

          <AnalysisRegion
            title={__previewLocale === "en" ? "Companies that canceled their contracts" : "解約した企業"}
            divider
            status={listNoTarget ? "ready" : list.status}
            staleLabel={stale(list)}
            error={list.status === "error" ? { title: "解約した企業の一覧を取得できませんでした", onRetry: list.reload } : null}
            conditions={
              <>
                {listSel && <AnalysisScopeNote>{__previewLocale === "en" ? `Plan: ${listSel.label} (selected from the plan breakdown)` : `プラン：${listSel.label}（プラン別の内訳で選択）`}</AnalysisScopeNote>}
                {reason && <AnalysisScopeNote>{__previewLocale === "en" ? `Churn reason: ${englishReasons[reason] ?? reason} (filter for this list only)` : `解約の理由：${reason}（この一覧だけの条件）`}</AnalysisScopeNote>}
              </>
            }
            actions={
              <>
                <ListSelect label={__previewLocale === "en" ? "Reason for cancellation" : "解約の理由"} value={reason ?? "all"} items={[{ value: "all", label: __previewLocale === "en" ? "All reasons" : "すべての理由" }, ...reasons.map((r) => ({ value: r, label: __previewLocale === "en" ? englishReasons[r] : r }))]} onChange={(v) => setReason(v === "all" ? null : v)} testId="retention-reason" />
                <ListSelect label={__previewLocale === "en" ? "Sort order" : "並び順"} value={sort} items={[{ value: "end", label: __previewLocale === "en" ? "Newest cancellation date" : "解約日の新しい順" }, { value: "fee", label: __previewLocale === "en" ? "Highest monthly fee" : "月額の大きい順" }]} onChange={(v) => setSort(v as "end" | "fee")} testId="retention-sort" />
              </>
            }
            data-testid="retention-accounts"
          >
            {listNoTarget ? (
              <p className="text-ui text-muted-foreground" data-testid="retention-no-target">
                {listNoTarget}
              </p>
            ) : (
              list.data && (list.data.outOfRange ? <OutOfRangeNote /> : <AccountList rows={rows} total={list.data.total} hidden={list.data.hidden} concealed={list.data.concealed} page={page} onPage={setPage} />)
            )}
          </AnalysisRegion>

          <AnalysisRegion title={__previewLocale === "en" ? "Next steps" : "次にすること"} divider data-testid="retention-actions">
            {range && (
              <DrillDownLink
                origin="action-work"
                href={appHref("work", { ...periodParams(range), ...(listFilters?.plans.length ? { plan: listFilters.plans.join(",") } : {}), ...(filters.regions.length ? { region: filters.regions.join(",") } : {}), ...(filters.terms.length ? { term: filters.terms.join(",") } : {}), ...(reason ? { reason } : {}) })}
              >{__previewLocale === "en" ? "Open the canceled company with this condition on the customer's business screen" : "この条件の解約した企業を、顧客の業務画面で開く"}</DrillDownLink>
            )}
          </AnalysisRegion>
        </SectionStack>
        )}
      </div>
    </PageLayout>
  )
}

/** 期間がデータの範囲の外を含む場合。0 件と区別する */
export function OutOfRangeNote() {
  const __previewLocale = usePreviewLocale()
  return (
    <p className="text-ui text-muted-foreground" data-testid="out-of-range">
      {__previewLocale === "en" ? `The selected period includes dates outside the available range (${DATA_START.toLocaleDateString("en-US")}–${ANALYSIS_TODAY.toLocaleDateString("en-US")}). Choose a period within this range.` : `期間に、集計の対象の範囲（${formatDate(DATA_START)}〜${formatDate(ANALYSIS_TODAY)}）の外の日が含まれるため、集計できません。期間を範囲の中に変えてください。`}
    </p>
  )
}

function ListSelect({ label, value, items, onChange, testId }: { label: string; value: string; items: { value: string; label: string }[]; onChange: (v: string) => void; testId?: string }) {
  const id = `list-select-${testId}`
  return (
    <div className="flex flex-col gap-1">
      <span id={id} className="text-caption text-muted-foreground">
        {label}
      </span>
      <Select items={items} value={value} onValueChange={(v) => onChange(String(v))}>
        <SelectTrigger aria-labelledby={id} size="sm" className="w-44 max-w-full text-ui" data-testid={testId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((it) => (
            <SelectItem key={it.value} value={it.value}>
              {it.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

type TrendPoint = ReturnType<typeof churnTrend>[number]

function ChurnTrend({ rows, drill }: { rows: TrendPoint[]; drill: (row: TrendPoint, series: "current" | "baseline") => string }) {
  const __previewLocale = usePreviewLocale()
  const fullLabel = (row: TrendPoint) => {
    const from = fromDateString(row.from)
    const to = fromDateString(row.to)
    return __previewLocale === "en" && from && to ? describeRange({ from, to }, "en-US").replace("〜", " – ") : row.fullLabel
  }
  const config = __previewLocale === "en" ? {
    ratePct: { ...trendConfig.ratePct, label: "Churn rate (complete intervals)" },
    partialPct: { ...trendConfig.partialPct, label: "Current interval" },
    previousYearPct: { ...trendConfig.previousYearPct, label: "Previous year" },
  } : trendConfig
  // 途中の区間（今日を含み、区間の単位が続いている区間）は、確定した区間と同じ線で描かない（日数が少なく、値が低く見える）。
  // 直前の確定した区間と途中の区間の 2 点を、点線の別の系列にする。
  const progressIndex = rows.findIndex((r) => r.open)
  const data = rows.map((r, i) => {
    const pct = r.rate === null ? null : r.rate * 100
    return {
      ...r,
      label: __previewLocale === "en" ? fromDateString(r.from)?.toLocaleDateString("en-US", { month: "short", day: "numeric" }) ?? r.label : r.label,
      ratePct: r.open ? null : pct,
      partialPct: progressIndex >= 0 && (i === progressIndex || i === progressIndex - 1) ? pct : null,
      previousYearPct: r.previousYear === null ? null : r.previousYear * 100,
    }
  })
  // 目盛りは 0.5% 刻み（大きい場合は 1% 刻み）の値を明示する。tickCount に任せると、文字の丸めと実際の位置がずれる。
  const peak = Math.max(0, ...data.flatMap((d) => [d.ratePct ?? 0, d.partialPct ?? 0, d.previousYearPct ?? 0]))
  const step = peak > 4 ? 1 : 0.5
  const top = Math.max(step, Math.ceil(peak / step) * step)
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="retention-trend-chart">
      <p id="retention-trend-desc" className="text-caption text-muted-foreground">{__previewLocale === "en" ? "Churn rate for each section. The previous year is the value for the same section one year ago (gray dashed line). The denominator is the number of contracts on the day before the first day of the section. The interval including today is the intermediate value (dotted line)." : "区間ごとの解約率。前年は同じ区間の 1 年前の値（灰色の破線）。区間の初日の前日の契約中の件数が分母。今日を含む区間は途中の値（点線）。"}</p>
      <ChartContainer config={config} aria-label={__previewLocale === "en" ? "Churn rate trends" : "解約率の推移"} aria-describedby="retention-trend-desc" className="aspect-auto h-64 w-full">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...chartStyles.grid} />
          <XAxis dataKey="label" {...chartStyles.axis} interval="preserveStartEnd" minTickGap={12} />
          <YAxis {...chartStyles.axis} width={48} tickFormatter={(v: number) => `${v.toFixed(1)}%`} domain={[0, top]} ticks={ticks} />
          <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => {
            const row = p?.[0]?.payload as TrendPoint | undefined
            return row ? fullLabel(row) : ""
          }} valueFormatter={(v) => `${v.toFixed(1)}%`} />} />
          <ChartLegend content={<ChartLegendContent />} />
          <Line dataKey="previousYearPct" stroke="var(--color-previousYearPct)" {...chartStyles.forecastLine} strokeDasharray="4 4" {...chartAnimation} />
          <Line dataKey="ratePct" stroke="var(--color-ratePct)" {...chartStyles.line} {...chartAnimation} />
          <Line dataKey="partialPct" stroke="var(--color-partialPct)" {...chartStyles.line} strokeDasharray="2 3" dot={{ r: 3, fill: "var(--background)", strokeWidth: 2 }} {...chartAnimation} />
        </LineChart>
      </ChartContainer>
      <ChartDetails label={__previewLocale === "en" ? "See the numbers in a table (proceed to companies by section)" : "数値を表で見る（区間ごとの企業へ進む）"}>
        <Table density="compact" data-testid="retention-trend-table">
          <TableCaption className="sr-only">{__previewLocale === "en" ? "Churn rate trends" : "解約率の推移"}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{__previewLocale === "en" ? "Section" : "区間"}</TableHead>
              <TableHead align="right">{__previewLocale === "en" ? "Cancellation rate" : "解約率"}</TableHead>
              <TableHead align="right">{__previewLocale === "en" ? "previous year" : "前年"}</TableHead>
              <TableHead>{__previewLocale === "en" ? "company" : "企業"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              return (
                <TableRow key={r.key}>
                  <TableCell>
                    {fullLabel(r)}
                    {r.open ? <span className="text-caption text-muted-foreground">{__previewLocale === "en" ? "(Intermediate section)" : "（途中の区間）"}</span> : r.partial && <span className="text-caption text-muted-foreground">{__previewLocale === "en" ? "(Part of the period)" : "（期間の一部）"}</span>}
                  </TableCell>
                  <TableCell align="right" className="tabular-nums">
                    {r.rate === null ? "—" : pct(r.rate)}
                  </TableCell>
                  <TableCell align="right" className="tabular-nums text-muted-foreground">
                    {r.previousYear === null ? "—" : pct(r.previousYear)}
                  </TableCell>
                  <TableCell>
                    <span className="flex flex-wrap gap-x-4">
                      <DrillDownLink origin={`trend:${r.key}`} href={drill(r, "current")} showIcon={false} className="text-caption">
                        {fullLabel(r)}
                      </DrillDownLink>
                      {r.previousYear !== null && (
                        <DrillDownLink origin={`trend-py:${r.key}`} href={drill(r, "baseline")} showIcon={false} className="text-caption text-muted-foreground">
                          {__previewLocale === "en" ? `Previous year (${fromDateString(r.pyFrom)?.toLocaleDateString("en-US", { month: "short", year: "numeric" }) ?? r.previousYearLabel})` : `前年（${r.previousYearLabel}）`}
                        </DrillDownLink>
                      )}
                    </span>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </ChartDetails>
    </div>
  )
}

// ---------------------------------------------------------------- 企業の一覧と、詳細の Sheet
function CountLine({ total, shown, hidden, concealed, testId }: { total: number | null; shown: number; hidden: number | null; concealed: boolean; testId: string }) {
  const __previewLocale = usePreviewLocale()
  // 閲覧できない明細の件数を公開しない設定（concealed）では、件数を示さず、表示できる明細だけであることを示す。
  if (concealed) {
    return (
      <p className="text-ui tabular-nums" data-testid={testId}>{__previewLocale === "en" ? `${shown} companies visible` : `表示できる ${shown}社`}
        <span className="text-muted-foreground" data-testid="retention-concealed">{__previewLocale === "en" ? "(Only the business partners that you have permission to view are displayed. The number may not match the total number.)" : "（閲覧の権限がある取引先だけを表示しています。集計の件数と一致しない場合があります）"}</span>
      </p>
    )
  }
  return (
    <p className="text-ui tabular-nums" data-testid={testId}>
      {__previewLocale === "en" ? `${total} companies` : `${total}社`}
      {hidden !== null && hidden > 0 && (
        <span className="text-muted-foreground" data-testid="retention-hidden">{__previewLocale === "en" ? ` (${shown} visible; ${hidden} cannot be viewed with your permissions)` : `（表示できるのは ${shown}社。${hidden}社は閲覧の権限がない取引先です）`}</span>
      )}
    </p>
  )
}

function AccountList({
  rows,
  total,
  hidden,
  concealed,
  page,
  onPage,
}: {
  rows: ChurnedListRow[]
  total: number | null
  hidden: number | null
  concealed: boolean
  page: number
  onPage: (p: number) => void
}) {
  const __previewLocale = usePreviewLocale()
  const [activeId, setActiveId] = useState<string | null>(null)
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  const shown = rows.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE)
  const neighbors = getRecordNeighbors({ ids: rows.map((r) => r.id), activeId, total: rows.length })
  const open = (id: string | null) => {
    setActiveId(id)
    if (id) {
      const i = rows.findIndex((r) => r.id === id)
      if (i >= 0 && Math.floor(i / PAGE_SIZE) !== current) onPage(Math.floor(i / PAGE_SIZE))
    }
  }
  if (total === 0 || (concealed && rows.length === 0)) return <p className="text-ui text-muted-foreground">{__previewLocale === "en" ? "There are no canceled companies that can be displayed with this condition." : "この条件で表示できる解約した企業はありません。"}</p>
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <CountLine total={total} shown={rows.length} hidden={hidden} concealed={concealed} testId="retention-list-count" />
      <TableScrollArea className="max-w-full" data-testid="retention-table" data-scroll-key="retention-table">
        <Table>
          <TableCaption className="sr-only">{__previewLocale === "en" ? "Companies that canceled their contracts" : "解約した企業"}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{__previewLocale === "en" ? "Company name" : "会社名"}</TableHead>
              <TableHead>{__previewLocale === "en" ? "plan" : "プラン"}</TableHead>
              <TableHead>{__previewLocale === "en" ? "Contract period" : "契約期間"}</TableHead>
              <TableHead>{__previewLocale === "en" ? "Region" : "地域"}</TableHead>
              <TableHead align="right">{__previewLocale === "en" ? "Monthly amount at time of cancellation" : "解約時の月額"}</TableHead>
              <TableHead>{__previewLocale === "en" ? "Cancellation date" : "解約日"}</TableHead>
              <TableHead>{__previewLocale === "en" ? "reason" : "理由"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((r) => (
              <TableRow key={r.id} data-row-id={r.id} data-active={activeId === r.id || undefined}>
                <TableCell>
                  <button
                    type="button"
                    data-drill-origin={`row:${r.id}`}
                    aria-haspopup="dialog"
                    onClick={() => open(r.id)}
                    className="rounded-xs text-left font-medium underline decoration-border-strong underline-offset-4 outline-none hover:decoration-foreground focus-visible:focus-ring"
                  >
                    {r.name}
                  </button>
                </TableCell>
                <TableCell>{analysisPlanLabel(r.plan, __previewLocale)}</TableCell>
                <TableCell className="whitespace-nowrap">{analysisTermLabel(r.term, __previewLocale)}</TableCell>
                <TableCell className="whitespace-nowrap">{analysisRegionLabel(r.region, __previewLocale)}</TableCell>
                <TableCell align="right" className="whitespace-nowrap tabular-nums">
                  {fmt(r.fee, localizedMetricFormat({ ...yenFormat, notation: "standard" }, __previewLocale))}
                </TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">{__previewLocale === "en" ? fromDateString(r.end)?.toLocaleDateString("en-US") ?? "—" : formatDate(fromDateString(r.end))}</TableCell>
                <TableCell>{__previewLocale === "en" ? englishReasons[r.reason] ?? r.reason : r.reason}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableScrollArea>
      {pages > 1 && (
        <nav aria-label={__previewLocale === "en" ? "List page" : "一覧のページ"} className="flex flex-wrap items-center gap-3 text-ui">
          <Button variant="outline" size="sm" disabled={current === 0} onClick={() => onPage(current - 1)}>{__previewLocale === "en" ? `Previous ${PAGE_SIZE} companies` : `前の ${PAGE_SIZE} 社`}
          </Button>
          <span className="tabular-nums" data-testid="retention-page">
            {current + 1} / {pages}{__previewLocale === "en" ? " page" : " ページ"}</span>
          <Button variant="outline" size="sm" disabled={current >= pages - 1} onClick={() => onPage(current + 1)}>{__previewLocale === "en" ? `Next ${PAGE_SIZE} companies` : `次の ${PAGE_SIZE} 社`}
          </Button>
        </nav>
      )}
      <AccountSheet id={activeId} onClose={() => setActiveId(null)} neighbors={neighbors} onMove={open} />
    </div>
  )
}

function useAccount(id: string | null) {
  const { session } = useSession()
  const scope = scopeOf(session)
  return useBrowseData({
    query: id ?? "",
    enabled: id !== null,
    scopeKey: scope,
    // 別の企業に切り替えたら、前の企業の詳細を残さない（現在の企業の情報として表示しない）
    keepPreviousData: false,
    fetcher: (key, { signal }) => request("account", key, () => accountDetail(key, session.role, session.workspace, session.forbiddenDetail), { signal, scope }),
  })
}

function AccountSummary({ account }: { account: AccountDetail }) {
  const __previewLocale = usePreviewLocale()
  const seg = account.segments[account.segments.length - 1]
  return (
    <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-3 text-ui">
      <dt className="text-muted-foreground">{__previewLocale === "en" ? "Region" : "地域"}</dt>
      <dd>{analysisRegionLabel(account.region, __previewLocale)}</dd>
      <dt className="text-muted-foreground">{__previewLocale === "en" ? "plan" : "プラン"}</dt>
      <dd>{analysisPlanLabel(seg.plan, __previewLocale)}</dd>
      <dt className="text-muted-foreground">{__previewLocale === "en" ? "Contract period" : "契約期間"}</dt>
      <dd>{analysisTermLabel(account.term, __previewLocale)}</dd>
      <dt className="text-muted-foreground">{__previewLocale === "en" ? "Start of contract" : "契約の開始"}</dt>
      <dd className="tabular-nums">{__previewLocale === "en" ? fromDateString(account.start)?.toLocaleDateString("en-US") ?? "—" : formatDate(fromDateString(account.start))}</dd>
      <dt className="text-muted-foreground">{__previewLocale === "en" ? "Cancellation date" : "解約日"}</dt>
      <dd className="tabular-nums">{account.end ? (__previewLocale === "en" ? fromDateString(account.end)?.toLocaleDateString("en-US") ?? "—" : formatDate(fromDateString(account.end))) : (__previewLocale === "en" ? "Active" : "契約中")}</dd>
      <dt className="text-muted-foreground">{__previewLocale === "en" ? "Reason for cancellation" : "解約の理由"}</dt>
      <dd>{account.churnReason ? (__previewLocale === "en" ? englishReasons[account.churnReason] ?? account.churnReason : account.churnReason) : "—"}</dd>
      <dt className="text-muted-foreground">{__previewLocale === "en" ? "Contact person" : "担当者"}</dt>
      <dd>{account.owner}</dd>
      <dt className="text-muted-foreground">{__previewLocale === "en" ? "Monthly change" : "月額の推移"}</dt>
      <dd>
        <Sparkline data={account.history} minPoints={2} label={__previewLocale === "en" ? `Monthly amount over the last 12 months. Last value: ${fmt(account.history.filter((v) => v !== null).at(-1), localizedMetricFormat(yenFormat, __previewLocale))}` : `最後の 12 か月の月額。最後は ${fmt(account.history.filter((v) => v !== null).at(-1), localizedMetricFormat(yenFormat, __previewLocale))}`} />
      </dd>
    </dl>
  )
}

/**
 * 企業が見つからない場合の文。権限不足を不存在と同じに扱う方針（forbiddenDetail: "not-found"）では、本当に存在しない場合と
 * 権限がない場合を同じ文にし、表示の違いから存在を推測できないようにする（Permission States）
 */
export function accountNotFoundText(forbiddenDetail: "forbidden" | "not-found", locale: "ja" | "en" = "ja") {
  if (locale === "en") return forbiddenDetail === "not-found"
    ? "This company was not found. The same message appears if it was deleted or you do not have permission to view it."
    : "This company was not found. It may have been deleted or the URL may be incorrect."
  return forbiddenDetail === "not-found"
    ? "この企業は見つかりません。削除された場合や、表示する権限がない場合も、このように表示されます。"
    : "この企業は見つかりません。削除されたか、URL が正しくない可能性があります。"
}

function AccountError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const __previewLocale = usePreviewLocale()
  if (error instanceof AnalysisRequestError && error.kind === "forbidden") {
    // 権限不足は再試行で解決しない。再試行を置かず、次にすべきことを示す。
    return <DataRegionError title={__previewLocale === "en" ? "You are not authorized to view details for this company" : "この企業の詳細を表示する権限がありません"} description={__previewLocale === "en" ? "Included in the tally. If you need more information, please ask your administrator for viewing permission." : "集計には含まれています。詳細が必要な場合は、管理者に閲覧の権限を依頼してください。"} />
  }
  return <DataRegionError title={__previewLocale === "en" ? "Could not retrieve company details" : "企業の詳細を取得できませんでした"} description={__previewLocale === "en" ? "Lists and totals are displayed as is." : "一覧と集計はそのまま表示しています。"} onRetry={onRetry} />
}

function AccountSheet({ id, onClose, neighbors, onMove }: { id: string | null; onClose: () => void; neighbors: ReturnType<typeof getRecordNeighbors>; onMove: (id: string) => void }) {
  const __previewLocale = usePreviewLocale()
  const account = useAccount(id)
  const { session } = useSession()
  const d = account.isCurrent ? account.data : null
  return (
    <Sheet mode="view" open={id !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent size="default" data-testid="account-sheet" aria-busy={account.status === "loading" || undefined}>
        <SheetHeader>
          <SheetTitle>{d?.name ?? (account.status === "error" ? (__previewLocale === "en" ? "Company details" : "企業の詳細") : (__previewLocale === "en" ? "Loading" : "読み込み中"))}</SheetTitle>
          <SheetDescription>
            {neighbors.position !== null ? (__previewLocale === "en" ? `Churned company ${neighbors.position} of ${neighbors.total}` : `解約した企業の ${neighbors.position} / ${neighbors.total} 件目`) : (__previewLocale === "en" ? "Churned companies" : "解約した企業")}
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          {account.status === "error" ? (
            <AccountError error={account.error} onRetry={account.reload} />
          ) : d ? (
            <AccountSummary account={d} />
          ) : account.isCurrent && d === null ? (
            <p className="text-ui text-muted-foreground">{accountNotFoundText(session.forbiddenDetail, __previewLocale)}</p>
          ) : (
            <div className="flex flex-col gap-3" aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i} data-slot="skeleton" className="block h-4 w-2/3 rounded-sm bg-border motion-safe:animate-pulse" />
              ))}
            </div>
          )}
        </SheetBody>
        <SheetFooter className="justify-between">
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={!neighbors.previousId} onClick={() => neighbors.previousId && onMove(neighbors.previousId)}>{__previewLocale === "en" ? "previous company" : "前の企業"}</Button>
            <Button variant="outline" size="sm" disabled={!neighbors.nextId} onClick={() => neighbors.nextId && onMove(neighbors.nextId)}>{__previewLocale === "en" ? "next company" : "次の企業"}</Button>
          </div>
          {id && (
            <DrillDownLink origin={`row:${id}`} href={appHref("account", { id })} className="text-ui" data-testid="account-sheet-page">{__previewLocale === "en" ? "Open the details page" : "詳細ページを開く"}</DrillDownLink>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

// ---------------------------------------------------------------- Drill-down の画面（企業の一覧）
type DrillContext = {
  range: DayRange | null
  plan: Plan | null
  term: Term | null
  /** ページ全体の条件（分析の画面から引き継いだ条件に、ワークスペースの条件を加えた、実際に集計に使う条件） */
  global: AnalysisFilters
  /** 引き継いだ条件がワークスペースの外（九州支店で地域「関東」）。取得しない */
  outOfScope: boolean
  /** 全体条件に Drill-down の条件を加えた結果。重ならない場合は conflict */
  scoped: ReturnType<typeof scopeFilters<AnalysisFilters>>
}

function drillContext(route: Route, workspace = "hq"): DrillContext {
  const q = queryFromParams(route.params)
  const plan = route.params.get("dplan")
  const term = route.params.get("dterm")
  const period = q.period
  const from = period?.kind === "absolute" ? fromDateString(period.from) : null
  const to = period?.kind === "absolute" ? fromDateString(period.to) : null
  // ワークスペースの条件と、引き継いだ条件の積集合。重ならない場合は、引き継いだ条件を示し、取得しない
  const requested = { ...defaultAnalysisFilters, ...q.filters }
  const ws = withScope(workspace, requested)
  const global = ws.status === "ready" ? ws.filters : requested
  const p = plan && (plans as string[]).includes(plan) ? (plan as Plan) : null
  const t = term && (terms as string[]).includes(term) ? (term as Term) : null
  return {
    range: from && to ? { from, to } : null,
    plan: p,
    term: t,
    global,
    outOfScope: ws.status !== "ready",
    // 選んだ対象の条件を、全体条件に加える（全体条件を黙って上書きしない）
    scoped: ws.status === "ready" ? scopeFilters(global, { plans: p ? [p] : [], terms: t ? [t] : [] }) : ws,
  }
}

/** 分析の階層の Breadcrumb。1 つ上の階層で、履歴に戻り先がある場合は、履歴を戻る（条件と位置を復元する） */
export function AnalysisBreadcrumb({ items }: { items: { label: string; href?: string }[] }) {
  const locale = usePreviewLocale()
  const parentKey = historyState().fdParentKey
  return (
    <Breadcrumb aria-label={locale === "en" ? "Breadcrumb" : "パンくずリスト"}>
      <BreadcrumbList>
        {items.map((it, i) => (
          <span key={i} className="contents">
            {i > 0 && <BreadcrumbSeparator />}
            <BreadcrumbItem>
              {it.href ? (
                <BreadcrumbLink
                  href={it.href}
                  onClick={(e) => {
                    if (i === items.length - 2 && parentKey && snapshots.has(parentKey) && e.button === 0 && !e.metaKey && !e.ctrlKey) {
                      e.preventDefault()
                      window.history.back()
                    }
                  }}
                >
                  {it.label}
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{it.label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          </span>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  )
}

export function drillCrumbs(route: Route, last?: string, locale: "ja" | "en" = "ja") {
  const c = drillContext(route)
  const base = new URLSearchParams(route.params)
  const href = (page: string, drop: string[]) => {
    const p = new URLSearchParams(base)
    p.set("page", page)
    for (const k of drop) p.delete(k)
    p.delete("id")
    return `${APP}?${p.toString()}`
  }
  const items: { label: string; href?: string }[] = [{ label: locale === "en" ? "Retention analysis" : "顧客維持の分析", href: href("retention", ["dplan", "dterm"]) }]
  if (c.plan) items.push({ label: analysisPlanLabel(c.plan, locale), href: c.term || last ? href("retention-accounts", ["dterm"]) : undefined })
  if (c.term) items.push({ label: analysisTermLabel(c.term, locale), href: last ? href("retention-accounts", []) : undefined })
  if (!c.plan && !c.term) items.push({ label: locale === "en" ? "Churned companies" : "解約した企業", href: last ? href("retention-accounts", []) : undefined })
  if (last) items.push({ label: last })
  return items
}

export function RetentionAccountsPage({ route }: { route: Route }) {
  const __previewLocale = usePreviewLocale()
  const historyKey = useHistoryKey()
  const restore = snapshots.get(historyKey) ?? null
  const { session } = useSession()
  const scope = scopeOf(session)
  const c = drillContext(route, session.workspace)
  // 全体条件と Drill-down の条件が重ならない（conflict）、未知の条件（invalid）の場合は取得しない（全件を取得しない）
  const filters = c.scoped.status === "ready" ? c.scoped.filters : null
  const conflict = c.scoped.status !== "ready"
  const key = c.range && filters ? JSON.stringify([toKey(c.range.from), toKey(c.range.to), filters, session.role, session.hiddenCountPolicy]) : null
  const list = useAnalysisData("accounts", key, () => churnedAccountList({ range: c.range!, filters: filters!, role: session.role, hiddenCountPolicy: session.hiddenCountPolicy }), scope)
  const byTerm = useAnalysisData("breakdown", key !== null && c.plan !== null && c.term === null ? key : null, () => churnByTerm({ range: c.range!, base: null, filters: filters! }), scope)
  const [page, setPage] = useState(restore?.page ?? 0)
  const rootRef = useRef<HTMLDivElement>(null)
  const { mainRef } = useAppShell()
  useAnalysisPositionRestore({
    position: restore?.position ?? null,
    ready: list.status === "ready" && (byTerm.status === "ready" || byTerm.status === "idle"),
    root: rootRef,
    scrollElement: mainRef,
    fallbackFocus: () => rootRef.current?.querySelector("h1") ?? null,
    onRestored: () => snapshots.delete(historyKey),
  })
  const onClickCapture = useDrillCapture(historyKey, () => ({ cross: null, sort: "end", page, reason: null }), rootRef)
  const title = [c.plan && analysisPlanLabel(c.plan, __previewLocale), c.term && analysisTermLabel(c.term, __previewLocale)].filter(Boolean).join(__previewLocale === "en" ? " · " : "・")
  const nextParams = (extra: Record<string, string>) => Object.fromEntries([...new URLSearchParams(route.params).entries(), ...Object.entries(extra)].filter(([k]) => k !== "page"))

  return (
    <PageLayout width="wide" data-testid="analysis-retention-accounts">
      <div ref={rootRef} onClickCapture={onClickCapture} className="flex min-w-0 flex-col gap-8">
        <PageHeader>
          <div className="basis-full">
            <AnalysisBreadcrumb items={drillCrumbs(route, undefined, __previewLocale)} />
          </div>
          <PageHeaderContent>
            <PageHeaderTitle>{__previewLocale === "en" ? (title ? `Churned companies: ${title}` : "Churned companies") : (title ? `${title}の解約` : "解約した企業")}</PageHeaderTitle>
            {/* Breadcrumb は分析の階層、ここは集計の条件。同じ情報を繰り返さない */}
            <PageHeaderDescription data-testid="drill-conditions">
              {__previewLocale === "en" ? "Period: " : "期間："}{c.range ? describeRange(c.range, __previewLocale === "en" ? "en-US" : "ja-JP") : "—"}
              {__previewLocale === "en" ? (c.global.regions.length ? ` · Regions: ${c.global.regions.map((r) => analysisRegionLabel(r, __previewLocale)).join(", ")}` : " · All regions") : (c.global.regions.length ? ` ・ 地域：${c.global.regions.map((r) => regionLabels[r]).join("、")}` : " ・ すべての地域")}
              {!c.term && c.global.terms.length ? (__previewLocale === "en" ? ` · Contract periods: ${c.global.terms.map((t) => analysisTermLabel(t, __previewLocale)).join(", ")}` : ` ・ 契約期間：${c.global.terms.map((t) => termLabels[t]).join("、")}`) : ""}
            </PageHeaderDescription>
          </PageHeaderContent>
        </PageHeader>
        {c.range === null ? (
          <DataRegionError title={__previewLocale === "en" ? "I don't know the period" : "期間がわかりません"} description={__previewLocale === "en" ? "Please reopen from the analysis screen." : "分析の画面から開き直してください。"} />
        ) : c.outOfScope ? (
          <DataRegionError
            variant="warning"
            title={__previewLocale === "en" ? "There are no targets in this workspace" : "このワークスペースでは対象がありません"}
            description={__previewLocale === "en" ? `The inherited regions (${c.global.regions.map((r) => analysisRegionLabel(r, __previewLocale)).join(", ")}) are not included in this workspace’s data. The filters remain in effect.` : `引き継いだ地域（${c.global.regions.map((r) => regionLabels[r]).join("、")}）は、このワークスペースのデータに含まれません。条件を外して表示することはしません。`}
            data-testid="drill-out-of-scope"
          />
        ) : conflict ? (
          <DataRegionError
            variant="warning"
            title={__previewLocale === "en" ? "There are no companies that match the conditions on the entire page." : "ページ全体の条件と重なる企業がありません"}
            description={__previewLocale === "en" ? `The selected target (${title}) is not included in the analysis filters (contract periods: ${c.global.terms.map((t) => analysisTermLabel(t, __previewLocale)).join(", ")}). The filters remain in effect.` : `選んだ対象（${title}）が、分析の画面の条件（契約期間：${c.global.terms.map((t) => termLabels[t]).join("、")}）に含まれていません。条件を外して表示することはしません。`}
            data-testid="drill-conflict"
          />
        ) : (
          <SectionStack spacing="section">
            {c.plan && !c.term && (
              <AnalysisRegion title={__previewLocale === "en" ? "Churn rate by contract period" : "契約期間別の解約率"} status={byTerm.status} error={byTerm.status === "error" ? { title: "契約期間別の内訳を取得できませんでした", onRetry: byTerm.reload } : null} data-testid="drill-by-term">
                {byTerm.data && (
                  <BreakdownBars
                    testId="drill-term"
                    items={byTerm.data.map((r) => ({ key: r.key, label: analysisTermLabel(r.key, __previewLocale), value: r.rate, detail: __previewLocale === "en" ? `${fmt(r.churned, localizedMetricFormat(countFormat("社"), __previewLocale))} churned` : `${fmt(r.churned, localizedMetricFormat(countFormat("社"), __previewLocale))}が解約` }))}
                    format={ratioFormat}
                    drillHref={(item) => appHref("retention-accounts", nextParams({ dterm: item.key }))}
                    drillLabel={(item) => __previewLocale === "en" ? `View companies for ${item.label}` : `${item.label}の企業を見る`}
                  />
                )}
              </AnalysisRegion>
            )}
            <AnalysisRegion title={__previewLocale === "en" ? "Companies that canceled their contracts" : "解約した企業"} divider={Boolean(c.plan && !c.term)} status={list.status} error={list.status === "error" ? { title: "企業の一覧を取得できませんでした", onRetry: list.reload } : null} data-testid="drill-accounts">
              {list.data && (list.data.outOfRange ? <OutOfRangeNote /> : <DrillAccountTable rows={list.data.rows} total={list.data.total} hidden={list.data.hidden} concealed={list.data.concealed} page={page} onPage={setPage} route={route} />)}
            </AnalysisRegion>
          </SectionStack>
        )}
      </div>
    </PageLayout>
  )
}

function DrillAccountTable({
  rows,
  total,
  hidden,
  concealed,
  page,
  onPage,
  route,
}: {
  rows: ChurnedListRow[]
  total: number | null
  hidden: number | null
  concealed: boolean
  page: number
  onPage: (p: number) => void
  route: Route
}) {
  const __previewLocale = usePreviewLocale()
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  const shown = rows.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE)
  if (total === 0 || (concealed && rows.length === 0)) return <p className="text-ui text-muted-foreground">{__previewLocale === "en" ? "There are no canceled companies that can be displayed with this condition." : "この条件で表示できる解約した企業はありません。"}</p>
  const ctx = Object.fromEntries([...route.params.entries()].filter(([k]) => k !== "page"))
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <CountLine total={total} shown={rows.length} hidden={hidden} concealed={concealed} testId="drill-count" />
      <TableScrollArea className="max-w-full" data-scroll-key="drill-table">
        <Table>
          <TableCaption className="sr-only">{__previewLocale === "en" ? "Companies that canceled their contracts" : "解約した企業"}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{__previewLocale === "en" ? "Company name" : "会社名"}</TableHead>
              <TableHead>{__previewLocale === "en" ? "plan" : "プラン"}</TableHead>
              <TableHead>{__previewLocale === "en" ? "Contract period" : "契約期間"}</TableHead>
              <TableHead align="right">{__previewLocale === "en" ? "Monthly amount at time of cancellation" : "解約時の月額"}</TableHead>
              <TableHead>{__previewLocale === "en" ? "Cancellation date" : "解約日"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((r) => (
              <TableRow key={r.id} data-row-id={r.id}>
                <TableCell>
                  <DrillDownLink origin={`row:${r.id}`} href={appHref("account", { ...ctx, id: r.id })} showIcon={false}>
                    {r.name}
                  </DrillDownLink>
                </TableCell>
                <TableCell>{analysisPlanLabel(r.plan, __previewLocale)}</TableCell>
                <TableCell className="whitespace-nowrap">{analysisTermLabel(r.term, __previewLocale)}</TableCell>
                <TableCell align="right" className="whitespace-nowrap tabular-nums">
                  {fmt(r.fee, localizedMetricFormat({ ...yenFormat, notation: "standard" }, __previewLocale))}
                </TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">{__previewLocale === "en" ? fromDateString(r.end)?.toLocaleDateString("en-US") ?? "—" : formatDate(fromDateString(r.end))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableScrollArea>
      {pages > 1 && (
        <nav aria-label={__previewLocale === "en" ? "List page" : "一覧のページ"} className="flex flex-wrap items-center gap-3 text-ui">
          <Button variant="outline" size="sm" disabled={current === 0} onClick={() => onPage(current - 1)}>{__previewLocale === "en" ? `Previous ${PAGE_SIZE} companies` : `前の ${PAGE_SIZE} 社`}
          </Button>
          <span className="tabular-nums">
            {current + 1} / {pages}{__previewLocale === "en" ? " page" : " ページ"}</span>
          <Button variant="outline" size="sm" disabled={current >= pages - 1} onClick={() => onPage(current + 1)}>{__previewLocale === "en" ? `Next ${PAGE_SIZE} companies` : `次の ${PAGE_SIZE} 社`}
          </Button>
        </nav>
      )}
    </div>
  )
}

export { AccountError, AccountSummary, useAccount, drillContext }
