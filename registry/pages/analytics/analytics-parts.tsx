"use client"

import * as React from "react"
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react"
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"

import { Button } from "@/components/ui/button"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, chartAnimation, chartStyles, type ChartConfig } from "@/components/ui/chart"
import { Checkbox } from "@/components/ui/checkbox"
import { DataTableAppliedFilters, type AppliedFilter } from "@/components/ui/data-table"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDate, fromDateString, type DateString } from "@/lib/date"
import { cn } from "@/lib/utils"
import { AnalysisPeriodFilter, ComparisonSelect } from "@/patterns/analysis-controls"
import { comparisonLabels, comparisonRange, describeRange, type ComparisonMode, type ComparisonRange, type PeriodContext, type RelativePeriodId } from "@/patterns/analysis-period"
import { useAnalysisQuery } from "@/patterns/analysis-query"
import type { BrowseDataStatus } from "@/patterns/browse-data"
import { useFilterDraft } from "@/patterns/browse-query"
import { captureAnalysisPosition, DrillDownLink, useAnalysisPositionRestore, type AnalysisPosition } from "@/patterns/drill-down"
import { formatMetricValue, type MetricFormat } from "@/patterns/metric-format"
import type { EvaluationDirection } from "@/patterns/comparison"
import { TableScrollArea } from "@/patterns/table-scroll-area"

// Flow Design Pages / Analytics：3 つの Page（Analysis Overview、Comparison Report、Drill-down Detail）が共有する部品と型。
// 定義は docs/web/pages/analytics.md を参照。
//
// - Page は、型付きのデータ、状態、コールバックだけを受け取る。取得、URL、ルーター、権限の判断は、製品が行う。
// - 指標の定義（名前、単位、種類、評価の方向）、絞り込みの項目と選択肢、明細の列は、製品のデータとして受け取る。
//   特定の製品の指標や値を、この層に持たない。
// - 期間、比較、集計単位は Registry の Analysis Filters（useAnalysisQuery）の値をそのまま受け取る。
//   期間、集計単位、比較、内訳の区分（グループ化）、指標の選択、表示の方式（グラフ・表）は、別の値として扱う。

// ---------------------------------------------------------------- 型

/** 絞り込みの値。空の配列は「制限なし」（Registry の scopeFilters の契約と同じ） */
type AnalyticsFilterValues = Record<string, string[]>

/** 分析の条件の hook（Registry の useAnalysisQuery）の戻り値 */
type AnalysisController<F extends AnalyticsFilterValues> = ReturnType<typeof useAnalysisQuery<F>>

/**
 * 指標の定義（製品のデータ）。
 * kind：point（時点の値。期間の最終日の値）、cumulative（期間の合計）、ratio（率。内訳を足し合わせない）。
 * 時点の指標は「同じ時点」と、累積の指標と率は分析の条件の比較の方式（同じ経過日数、暦の期間）で比べる
 */
type AnalyticsMetricSpec<M extends string = string> = {
  id: M
  label: string
  format: MetricFormat
  kind: "point" | "cumulative" | "ratio"
  direction: EvaluationDirection
  /** 指標の定義の文（見出しの近くと Drill-down の見出しに示す） */
  definition: string
  /** 明細の 1 行が表す対象（「契約」「顧客」）。明細の件数と、指標の母集団の違いを示すために使う */
  detailUnit: string
  /** 率の分母の名前（「期間の初日の前日の契約企業数」）と表記。率の指標だけ */
  baseLabel?: string
  baseFormat?: MetricFormat
}

type FilterOption = { value: string; label: string }

/**
 * 絞り込みの項目。primary：期間と比較の近くに置く、よく使う条件。more：「その他の条件」にまとめる条件。
 * disabledReason：選べない理由（データの範囲が 1 つの値だけなど）。指定すると、項目を無効にして理由を示す
 */
type AnalyticsFilterField<K extends string = string> = {
  key: K
  label: string
  options: FilterOption[]
  placement: "primary" | "more"
  disabledReason?: string | null
}

/**
 * 1 つの領域のデータの状態（Registry の useBrowseData の戻り値の一部）。
 * failure：製品が分類した失敗の内容。retry が false の失敗（権限の不足、不正な条件）には、再試行を置かない
 */
type RegionState<T> = {
  status: BrowseDataStatus
  data: T | undefined
  reload: () => void
  failure?: { title: string; description?: string; retry: boolean } | null
  /** 再取得の間に表示している、前の結果の条件 */
  staleLabel?: React.ReactNode
}

/** 実際に集計に使った期間と条件（製品の応答の値。要求した条件ではない） */
type AppliedConditions<F extends AnalyticsFilterValues> = { range: { from: DateString; to: DateString } | null; filters: F }

/** リンクの属性（製品のルーターの linkProps）。修飾キー付きのクリックは、ブラウザに任せる */
type LinkProps = { href: string; onClick: (event: React.MouseEvent<HTMLAnchorElement>) => void }

/**
 * 明細へ進む要求。実際に集計に使った期間と条件、選んだ内訳の区分（「その他」は実際の区分の集合）を渡す。
 * 製品が、明細の画面の移動先（URL）にする
 */
type DrillRequest<M extends string, F extends AnalyticsFilterValues, D extends string> = {
  metric: M
  range: { from: DateString; to: DateString }
  filters: F
  member: { dimension: D; keys: string[] } | null
}

/** 集計の時点。asOf：この時刻までの記録を集計した。fetchedAt：応答を受け取った時刻 */
type Freshness = { asOf: number; fetchedAt?: number | null; timeZone: string }

/**
 * 区間ごとの値（製品の応答）。区間は Registry の buildBuckets で作り、実際の開始日と終了日（両端を含む）を持つ。
 * status：in-progress は集計の途中の区間（今日を含む）。partial：期間の境界で切られ、区間の全体を含まない
 */
type SeriesPoint = {
  key: string
  label: string
  fullLabel: string
  from: DateString
  to: DateString
  status: "complete" | "in-progress" | "future" | "unknown"
  partial: boolean
  value: number | null
}

/**
 * 内訳の 1 つの区分（製品が Registry の groupOther でまとめた結果）。
 * other：「その他」。members は、実際に含まれる区分の値（明細へ進むときの条件）。value は、製品が元のデータから求めた値
 * （率と、重なりのある数は、区分の値を足し合わせない）。base は率の分母、baseline は比較期間の値
 */
type BreakdownGroup = { key: string; label: string; value: number | null; baseline?: number | null; base?: number | null; members: string[]; other: boolean }

/** 明細の表の列。sortKey を持つ列は、見出しで並べ替えられる */
type DetailColumn<R, S extends string = string> = {
  id: string
  header: string
  align?: "left" | "right"
  cell: (row: R) => React.ReactNode
  sortKey?: S
  /** 狭い画面で折り返さない（日付、金額） */
  nowrap?: boolean
}

// ---------------------------------------------------------------- 表記

const fmt = (value: number | null | undefined, format: MetricFormat) => formatMetricValue(value, format)?.text ?? "—"

/** 欠損（null）を「—」と区別して読み上げる値 */
function MissingValue({ label = "データなし" }: { label?: string }) {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}

function ValueText({ value, format }: { value: number | null | undefined; format: MetricFormat }) {
  const text = formatMetricValue(value, format)?.text
  return text === undefined ? <MissingValue /> : <span className="tabular-nums">{text}</span>
}

const dateText = (d: DateString) => formatDate(fromDateString(d))

/** 期間の文（2026/10/01〜2026/10/31）。1 日だけの期間は 1 つの日付 */
function rangeText(range: { from: DateString; to: DateString }) {
  return range.from === range.to ? dateText(range.from) : `${dateText(range.from)}〜${dateText(range.to)}`
}

/** 時刻の文（組織のタイムゾーン）。サーバーとブラウザで同じ結果になるよう、タイムゾーンを必ず指定する */
function instantText(ms: number, timeZone: string) {
  return new Intl.DateTimeFormat("ja-JP", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms)
}

/** 絞り込みの条件の文。制限のない項目は書かない。すべて制限なしなら null */
function filterText<F extends AnalyticsFilterValues>(filters: F, fields: readonly AnalyticsFilterField[]) {
  const parts = fields
    .filter((f) => (filters[f.key] ?? []).length > 0)
    .map((f) => `${f.label}：${(filters[f.key] ?? []).map((v) => f.options.find((o) => o.value === v)?.label ?? v).join("、")}`)
  return parts.length ? parts.join(" ・ ") : null
}

/** 表示中の結果の条件（再取得の間に示す staleLabel） */
function conditionsLabel<F extends AnalyticsFilterValues>(applied: AppliedConditions<F> | undefined, fields: readonly AnalyticsFilterField[], extra: (string | null | undefined)[] = []) {
  if (!applied?.range) return undefined
  return [rangeText(applied.range), filterText(applied.filters, fields) ?? "絞り込みなし", ...extra].filter(Boolean).join(" ・ ")
}

/**
 * 指標の種類に合わせた比較期間。時点の指標は「同じ時点」（期間の最終日どうし）、ほかの指標は分析の条件の比較期間。
 * 期間の途中を含む場合の公平さは、Registry の comparisonRange が判断する（fair と reason）
 */
function comparisonFor(kind: AnalyticsMetricSpec["kind"], analysis: Pick<AnalysisController<AnalyticsFilterValues>, "period" | "comparison" | "query">, context: PeriodContext): ComparisonRange {
  if (kind !== "point" || analysis.period.status !== "ready" || analysis.comparison.status === "none") return analysis.comparison
  const custom = analysis.query.comparisonCustom
  return comparisonRange({
    period: analysis.period,
    mode: analysis.query.comparison,
    custom: custom ? { from: fromDateString(custom.from)!, to: fromDateString(custom.to)! } : null,
    basis: "point-in-time",
    context,
  })
}

const comparisonShortLabels: Record<ComparisonMode, string> = {
  none: "",
  "previous-period": "直前の期間比",
  "previous-month": "前月比",
  "previous-quarter": "前四半期比",
  "previous-year": "前年同期比",
  custom: "比較期間との差",
}

/** 比較の見出し（「前年同期比」）。比較しない場合は空 */
const comparisonShort = (mode: ComparisonMode) => comparisonShortLabels[mode]

/** 比較期間の文（「前年同期 2025/10/01〜2025/10/31」） */
function baselineText(range: ComparisonRange) {
  if (range.status !== "ready") return null
  return `${comparisonLabels[range.mode]} ${describeRange(range.range)}`
}

/** 比較期間の名前（「前年同期」）。比較しない、または比較期間を決められない場合は null */
const baselineName = (range: ComparisonRange) => (range.status === "ready" ? comparisonLabels[range.mode] : null)

/** 公平でない比較の理由。増減の代わりに示す */
const unfairReason = (range: ComparisonRange | undefined) => (range && range.status === "ready" && !range.fair ? range.reason : null)

// ---------------------------------------------------------------- 条件の表示

/**
 * 集計の条件と時点。Page Header の説明に置く。期間は実際に集計した期間、時刻は集計済みの時刻。
 * Breadcrumb（分析の階層）と同じ内容を繰り返さない
 */
function AppliedConditionsText<F extends AnalyticsFilterValues>({
  applied,
  fields,
  freshness,
  extra,
  className,
  ...props
}: React.ComponentProps<"p"> & { applied: AppliedConditions<F> | undefined; fields: readonly AnalyticsFilterField[]; freshness: Freshness | null; extra?: React.ReactNode }) {
  if (!applied?.range) return null
  return (
    <p className={cn("flex flex-wrap gap-x-4 gap-y-1 text-ui text-muted-foreground", className)} {...props}>
      <span className="tabular-nums">期間：{rangeText(applied.range)}</span>
      <span>{filterText(applied.filters, fields) ?? "絞り込みなし"}</span>
      {extra}
      {freshness && <span className="tabular-nums">{`${instantText(freshness.asOf, freshness.timeZone)} 時点の集計`}</span>}
    </p>
  )
}

/** 1 つの項目（または複数の項目）の絞り込みの Popover。開くたびに適用中の条件から始め、「適用」でまとめて反映する */
function FilterPopover<F extends AnalyticsFilterValues>({
  label,
  fields,
  value,
  onApply,
  testId,
}: {
  label: string
  fields: AnalyticsFilterField<keyof F & string>[]
  value: F
  onApply: (patch: Partial<F>) => void
  testId?: string
}) {
  const picked = React.useMemo(() => Object.fromEntries(fields.map((f) => [f.key, value[f.key] ?? []])) as Partial<F>, [fields, value])
  const empty = React.useMemo(() => Object.fromEntries(fields.map((f) => [f.key, [] as string[]])) as unknown as Partial<F>, [fields])
  const draft = useFilterDraft<Partial<F>>({ value: picked, defaultValue: empty, onApply })
  const count = fields.reduce((n, f) => n + (value[f.key] ?? []).length, 0)
  const single = fields.length === 1 ? fields[0] : null
  // 1 つの項目の Popover は、ボタンに選んだ値を示す（「すべて」「関東、近畿」）
  const summary = single
    ? (value[single.key] ?? []).length === 0
      ? "すべて"
      : (value[single.key] ?? []).map((v) => single.options.find((o) => o.value === v)?.label ?? v).join("、")
    : `${label}${count ? `（${count}）` : ""}`
  const disabledReason = single?.disabledReason ?? null
  const labelId = React.useId()
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid={testId}>
      {single ? (
        <span id={labelId} className="text-caption text-muted-foreground">
          {single.label}
        </span>
      ) : (
        // 期間と比較の欄と、ボタンの高さをそろえる（見出しの行の場所を空ける）
        <span className="text-caption text-transparent select-none" aria-hidden="true">
          .
        </span>
      )}
      <Popover open={draft.open} onOpenChange={draft.onOpenChange}>
        <PopoverTrigger
          render={
            <Button
              variant="secondary"
              size="sm"
              className="max-w-60 justify-start"
              disabled={Boolean(disabledReason)}
              aria-labelledby={single ? `${labelId} ${labelId}-value` : undefined}
              data-testid={testId ? `${testId}-trigger` : undefined}
            />
          }
        >
          <span id={`${labelId}-value`} className="truncate">
            {summary}
          </span>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72" data-testid={testId ? `${testId}-popover` : undefined}>
          <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
            {fields.map((f) => (
              <fieldset key={f.key} className="flex flex-col gap-1">
                <legend className="mb-1 text-ui font-semibold">{f.label}</legend>
                {f.options.map((o) => {
                  const list = (draft.draft[f.key] ?? []) as string[]
                  return (
                    <label key={o.value} className="flex min-h-10 cursor-pointer items-center gap-3 text-ui">
                      <Checkbox
                        checked={list.includes(o.value)}
                        onCheckedChange={(c) => draft.set((d) => ({ ...d, [f.key]: c ? [...((d[f.key] ?? []) as string[]), o.value] : ((d[f.key] ?? []) as string[]).filter((x) => x !== o.value) }))}
                      />
                      {o.label}
                    </label>
                  )
                })}
              </fieldset>
            ))}
          </div>
          <p className="text-caption text-muted-foreground">選ばない項目は、すべてを対象にします。</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => draft.onOpenChange(false)}>
              キャンセル
            </Button>
            <Button size="sm" onClick={draft.apply} disabled={!draft.dirty}>
              適用
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {disabledReason && <span className="text-caption text-muted-foreground">{disabledReason}</span>}
    </div>
  )
}

/**
 * ページ全体の条件：期間、比較、よく使う絞り込み、その他の条件。
 * プリセットの期間はすぐに適用し、期間の指定は「この期間で集計」で適用する（AnalysisPeriodFilter）。
 * 比較の対象は利用者の選択を保ち、使えなくなった場合は理由を示す（ComparisonSelect。黙って別の比較にしない）。
 * 「その他の条件」の値は、解除できる Chip で示す（見えている条件は重ねて示さない）
 */
function AnalyticsConditions<F extends AnalyticsFilterValues>({
  analysis,
  context,
  presets,
  comparisonOptions,
  fields,
  min,
  extra,
}: {
  analysis: AnalysisController<F>
  context: PeriodContext
  presets: readonly RelativePeriodId[]
  comparisonOptions: readonly ComparisonMode[]
  fields: readonly AnalyticsFilterField<keyof F & string>[]
  /** 集計できる最初の日 */
  min?: Date
  /** 比較の近くに置く、この画面の条件（目標との比較など） */
  extra?: React.ReactNode
}) {
  const filters = analysis.query.filters
  const primary = fields.filter((f) => f.placement === "primary")
  const more = fields.filter((f) => f.placement === "more")
  const hidden: AppliedFilter[] = more.flatMap((f) =>
    (filters[f.key] ?? []).map((v) => ({
      id: `${f.key}-${v}`,
      label: f.label,
      value: f.options.find((o) => o.value === v)?.label ?? v,
      onRemove: () => analysis.setFilters((cur) => ({ ...cur, [f.key]: (cur[f.key] ?? []).filter((x) => x !== v) })),
    }))
  )
  const apply = (patch: Partial<F>) => analysis.setFilters((cur) => ({ ...cur, ...patch }))
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div role="group" aria-label="ページ全体の条件" className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-4" data-testid="analytics-conditions">
        <AnalysisPeriodFilter value={analysis.query.period} onValueChange={analysis.setPeriod} presets={presets} resolved={analysis.period} context={context} min={min} />
        <ComparisonSelect
          value={analysis.query.comparison}
          onValueChange={(m) => analysis.setComparison(m)}
          options={comparisonOptions}
          comparison={analysis.comparison}
          period={analysis.period}
          basis={analysis.comparisonBasis}
          context={context}
          customRange={analysis.query.comparisonCustom}
          onCustomRangeChange={(r) => analysis.setComparison("custom", r)}
          min={min}
        />
        {extra}
        {primary.map((f) => (
          <FilterPopover<F> key={f.key} label={f.label} fields={[f]} value={filters} onApply={apply} testId={`analytics-filter-${f.key}`} />
        ))}
        {more.length > 0 && <FilterPopover<F> label="その他の条件" fields={more} value={filters} onApply={apply} testId="analytics-filter-more" />}
      </div>
      {hidden.length > 0 && <DataTableAppliedFilters filters={hidden} onClearAll={() => analysis.setFilters((cur) => ({ ...cur, ...Object.fromEntries(more.map((f) => [f.key, []])) }))} />}
      {analysis.notice && (
        <p role="status" className="text-caption text-foreground" data-testid="analytics-notice">
          {analysis.notice}
        </p>
      )}
    </div>
  )
}

/** 領域の操作の Select（指標、内訳の区分）。見出しの右に置く */
function RegionSelect<V extends string>({ label, value, options, onChange, testId, className }: { label: string; value: V; options: readonly { value: V; label: string }[]; onChange: (v: V) => void; testId?: string; className?: string }) {
  const id = React.useId()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span id={id} className="text-caption text-muted-foreground">
        {label}
      </span>
      <Select items={options as { value: V; label: string }[]} value={value} onValueChange={(v) => onChange(v as V)}>
        <SelectTrigger aria-labelledby={id} size="sm" className={cn("w-48 max-w-full text-ui", className)} data-testid={testId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

// ---------------------------------------------------------------- 離れる前の記録

/**
 * 明細へ進むリンクの属性。押した直前に、スクロールの位置と操作元（data-drill-origin）を記録し、onLeave に渡してから移動する。
 * scrollElement：縦にスクロールする要素（App Shell の中なら AppShellMain の要素）。省略すると文書
 */
function useLeaveLink({ root, onLeave, scrollElement }: { root: React.RefObject<HTMLElement | null>; onLeave?: (position: AnalysisPosition) => void; scrollElement?: () => HTMLElement | null }) {
  const leaveRef = React.useRef(onLeave)
  const scrollRef = React.useRef(scrollElement)
  React.useLayoutEffect(() => {
    leaveRef.current = onLeave
    scrollRef.current = scrollElement
  })
  return React.useCallback(
    /** origin：戻ったときにフォーカスを戻す要素（省略すると、押したリンク） */
    (link: LinkProps, origin?: () => Element | null): LinkProps => ({
      href: link.href,
      onClick: (event) => {
        const scroller = scrollRef.current?.() ?? (event.currentTarget.ownerDocument.scrollingElement as HTMLElement | null)
        leaveRef.current?.(captureAnalysisPosition({ scrollElement: scroller, origin: origin?.() ?? event.currentTarget, root: root.current }))
        link.onClick(event)
      },
    }),
    [root]
  )
}

/**
 * 戻ったときの位置の復元（Registry の useAnalysisPositionRestore）。restore は、製品が戻る操作のときだけ渡す記録。
 * ready：すべての領域の表示が終わった。操作元がない場合は、領域の見出し、それもない場合は h1 へフォーカスする
 */
function usePageRestore({ restore, ready, root, scrollElement, onRestored }: { restore: AnalysisPosition | null | undefined; ready: boolean; root: React.RefObject<HTMLElement | null>; scrollElement?: () => HTMLElement | null; onRestored?: () => void }) {
  const scroller = React.useRef<HTMLElement | null>(null)
  React.useLayoutEffect(() => {
    scroller.current = scrollElement?.() ?? (document.scrollingElement as HTMLElement | null)
  })
  useAnalysisPositionRestore({
    position: restore ?? null,
    ready,
    root,
    scrollElement: scroller,
    fallbackFocus: () => root.current?.querySelector<HTMLElement>("h1") ?? null,
    onRestored,
  })
}

// ---------------------------------------------------------------- 明細の表

/**
 * 明細の表。最初の列（名前）は、onOpen を渡すと、簡易の詳細（Sheet）を開くボタンにする（data-drill-origin で、戻ったときの
 * フォーカスの復元に使う）。sort を渡すと、sortKey を持つ列の見出しで並べ替える（並べ替えは製品が行う。サーバーの並び順）
 */
function DetailTable<R, S extends string>({
  rows,
  columns,
  rowKey,
  caption,
  onOpen,
  openLabel,
  activeKey,
  sort,
  testId,
}: {
  rows: readonly R[]
  columns: readonly DetailColumn<R, S>[]
  rowKey: (row: R) => string
  caption: string
  onOpen?: (row: R) => void
  /** 開くボタンのアクセシブルな名前（「〇〇の詳細を開く」）。省略すると、セルの文字 */
  openLabel?: (row: R) => string
  activeKey?: string | null
  sort?: { key: S | null; desc: boolean; onChange: (key: S | null, desc: boolean) => void }
  testId?: string
}) {
  const [first, ...rest] = columns
  const header = (c: DetailColumn<R, S>) => {
    if (!sort || !c.sortKey) return c.header
    const on = sort.key === c.sortKey
    const Icon = on ? (sort.desc ? ArrowDown : ArrowUp) : ChevronsUpDown
    return (
      <button
        type="button"
        data-sorted={on || undefined}
        // 押すたびに、昇順 → 降順 → 解除（Data Table の並べ替えのボタンと同じ順）
        onClick={() => (on ? (sort.desc ? sort.onChange(null, false) : sort.onChange(c.sortKey!, true)) : sort.onChange(c.sortKey!, false))}
        className={cn(
          "-mx-2 inline-flex min-h-8 items-center gap-1 rounded-sm px-2 text-caption font-medium whitespace-nowrap text-muted-foreground",
          "transition-[color,background-color] duration-(--duration-fast) ease-standard outline-none hover:bg-accent hover:text-accent-foreground focus-visible:focus-ring data-sorted:text-foreground",
          c.align === "right" && "flex-row-reverse"
        )}
      >
        {c.header}
        <Icon aria-hidden="true" className="size-4" />
      </button>
    )
  }
  const ariaSort = (c: DetailColumn<R, S>) => (sort && c.sortKey && sort.key === c.sortKey ? (sort.desc ? "descending" : "ascending") : undefined)
  return (
    <TableScrollArea className="max-w-full" data-scroll-key={testId ?? "detail-table"} data-testid={testId}>
      <Table>
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead key={c.id} align={c.align ?? "left"} aria-sort={ariaSort(c)}>
                {header(c)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const key = rowKey(r)
            return (
              <TableRow key={key} data-row-id={key} data-active={activeKey === key || undefined}>
                <TableCell className="min-w-40">
                  {onOpen ? (
                    <button
                      type="button"
                      data-drill-origin={`row:${key}`}
                      aria-haspopup="dialog"
                      aria-label={openLabel?.(r)}
                      onClick={() => onOpen(r)}
                      className="rounded-xs text-left font-medium underline decoration-border-strong underline-offset-4 outline-none hover:decoration-foreground focus-visible:focus-ring"
                    >
                      {first.cell(r)}
                    </button>
                  ) : (
                    <span className="font-medium">{first.cell(r)}</span>
                  )}
                </TableCell>
                {rest.map((c) => (
                  <TableCell key={c.id} align={c.align ?? "left"} className={cn(c.nowrap && "whitespace-nowrap", c.align === "right" && "tabular-nums")}>
                    {c.cell(r)}
                  </TableCell>
                ))}
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </TableScrollArea>
  )
}

// ---------------------------------------------------------------- 内訳の横棒

type BreakdownBarItem = {
  key: string
  label: string
  value: number | null
  /** 補足（「12社が解約（期首 380社）」「前年同期 2.1%」） */
  detail?: React.ReactNode
  /** 明細へ進むリンク。権限がない場合は null */
  drill?: LinkProps | null
  drillLabel?: string
  /** false：選べない区分（「その他」は複数の区分の集合のため、Cross-filtering の選択にしない） */
  selectable?: boolean
}

/**
 * 内訳の横棒。棒は HTML で描き、値を文字で示す（グラフの代替の表を別に持たない）。
 * - onSelect を渡すと、行を選んで同じ画面のほかの領域を絞り込む（Cross-filtering。aria-pressed）。選択元の内訳は消さない
 * - 明細へ進むリンクは、選択のボタンとは別の要素にする（1 回の操作で両方を実行しない）
 * - 値がない行は「データなし」と示し、0 の棒と区別する
 */
function BreakdownBars({
  items,
  format,
  selected,
  onSelect,
  selectLabel,
  max,
  testId,
}: {
  items: BreakdownBarItem[]
  format: MetricFormat
  selected?: string | null
  onSelect?: (item: BreakdownBarItem) => void
  selectLabel?: (item: BreakdownBarItem) => string
  max?: number
  testId?: string
}) {
  const top = max ?? Math.max(...items.map((i) => Math.abs(i.value ?? 0)), 0)
  return (
    <ul className="flex flex-col gap-1" data-testid={testId}>
      {items.map((item) => {
        const pct = item.value === null || top <= 0 ? 0 : Math.max(0, (Math.abs(item.value) / top) * 100)
        const isSelected = selected === item.key
        const dim = selected != null && !isSelected
        const bar = (
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-ui font-medium [word-break:auto-phrase]">{item.label}</span>
              <span className="shrink-0 text-ui tabular-nums">{item.value === null ? <span className="text-muted-foreground">データなし</span> : fmt(item.value, format)}</span>
            </span>
            <span aria-hidden="true" className="block h-2 w-full rounded-full bg-muted">
              <span className={cn("block h-full rounded-full transition-[background-color] duration-(--duration-fast)", dim ? "bg-border-strong" : "bg-chart-1")} style={{ width: `${pct}%` }} />
            </span>
            {item.detail && <span className="text-caption text-muted-foreground tabular-nums">{item.detail}</span>}
          </span>
        )
        return (
          <li key={item.key} data-key={item.key} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            {onSelect && item.selectable !== false ? (
              <button
                type="button"
                aria-pressed={isSelected}
                aria-label={selectLabel?.(item)}
                onClick={() => onSelect(item)}
                className={cn(
                  "-mx-2 flex min-w-0 flex-[1_1_16rem] cursor-pointer rounded-md px-2 py-2 text-left outline-none transition-[background-color] duration-(--duration-fast)",
                  "hover:bg-muted focus-visible:focus-ring aria-pressed:bg-accent"
                )}
              >
                {bar}
              </button>
            ) : (
              <div className="flex min-w-0 flex-[1_1_16rem] py-2">{bar}</div>
            )}
            {item.drill && (
              <DrillDownLink origin={`${testId ?? "breakdown"}:${item.key}`} href={item.drill.href} onClick={item.drill.onClick} className="text-caption">
                {item.drillLabel ?? "明細を見る"}
              </DrillDownLink>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// ---------------------------------------------------------------- 推移のグラフ

type TrendRow = {
  key: string
  /** 軸の短い名前（「10月」）と、表と Tooltip の長い名前（「2026年10月」） */
  label: string
  fullLabel: string
  current: number | null
  /** in-progress：集計の途中の区間（今日を含む）。partial：期間の境界で切られ、区間の全体を含まない */
  status: "complete" | "in-progress" | "future" | "unknown"
  partial: boolean
  /** 比較の系列の値と区間の名前。比べてよいか（comparable）と、比べられない理由 */
  baseline?: number | null
  baselineLabel?: string | null
  comparable?: boolean
  reason?: string | null
  /** 区間の明細へ進むリンク（現在の系列、比較の系列）。権限がない場合は null */
  drill?: LinkProps | null
  drillBaseline?: LinkProps | null
}

// 設定のキーは、グラフの系列の dataKey と同じにする（凡例と Tooltip が、このキーで名前を引く）
const trendConfig = {
  currentLine: { label: "現在の期間", color: "var(--chart-1)", indicator: "line" },
  partialLine: { label: "集計の途中の区間", color: "var(--chart-1)", indicator: "dashed" },
  baselineLine: { label: "比較期間", color: "var(--border-strong)", indicator: "dashed" },
  target: { label: "目標", color: "var(--chart-3)", indicator: "dashed" },
} satisfies ChartConfig

/** 軸の目盛りの文字。割合はパーセント、円は万円、件数はそのまま */
function axisText(v: number, format: MetricFormat) {
  // 割合は小数第 2 位まで（0.25% と 0.3% のような目盛りを、同じ文字に丸めない）
  if (format.style === "ratio") return `${Number((v * 100).toFixed(2))}%`
  const yen = format.style === "currency" || format.unit === "円"
  if (yen && Math.abs(v) >= 100_000_000) return `${Number((v / 100_000_000).toFixed(2))}億`
  if (yen && Math.abs(v) >= 10_000) return `${Math.round(v / 10_000).toLocaleString("ja-JP")}万`
  return v.toLocaleString("ja-JP")
}

/**
 * 区間ごとの推移。現在の期間は実線、集計の途中の区間は点線、比較期間は灰色の破線、目標は橙の破線（線の種類と凡例と表で区別する）。
 * view が table の場合は、同じ値の表を示す（グラフの代替。区間ごとの明細へ進むリンクを含む）
 */
function TrendChart({
  rows,
  format,
  title,
  description,
  view,
  target,
  baselineName,
  testId,
}: {
  rows: TrendRow[]
  format: MetricFormat
  title: string
  /** グラフの読み方（線の種類の意味、分母の定義）。グラフの aria-describedby にする */
  description?: React.ReactNode
  view: "chart" | "table"
  /** 目標の値（1 つの値の場合だけ。区間ごとの目標は表に示す） */
  target?: { value: number; label: string } | null
  /** 比較の系列の名前（「前年同期」） */
  baselineName?: string | null
  testId?: string
}) {
  const descId = React.useId()
  const hasBaseline = rows.some((r) => r.baseline !== undefined)
  const progressIndex = rows.findIndex((r) => r.status === "in-progress")
  const data = rows.map((r, i) => ({
    ...r,
    // 集計の途中の区間は、確定した区間と同じ線で描かない（日数が少なく、値が低く見える）。直前の区間と途中の区間を点線の別の系列にする
    currentLine: r.status === "in-progress" || r.status === "future" ? null : r.current,
    partialLine: progressIndex >= 0 && (i === progressIndex || i === progressIndex - 1) ? r.current : null,
    baselineLine: r.baseline ?? null,
  }))
  const config: ChartConfig = {
    currentLine: trendConfig.currentLine,
    ...(progressIndex >= 0 ? { partialLine: trendConfig.partialLine } : {}),
    ...(hasBaseline ? { baselineLine: { ...trendConfig.baselineLine, label: baselineName ?? trendConfig.baselineLine.label } } : {}),
    ...(target ? { target: { ...trendConfig.target, label: target.label } } : {}),
  }
  // 系列が 1 つだけの場合は、凡例を置かない（見出しで分かる）
  const legend = progressIndex >= 0 || hasBaseline
  // 縦軸：率と件数は 0 から。金額の時点の値（MRR など）は、0 からにすると変化が見えないため、値の範囲に合わせる（軸の目盛りで示す）
  const values = data.flatMap((d) => [d.current, d.baselineLine, target?.value ?? null]).filter((v): v is number => typeof v === "number")
  const fromZero = !(format.style === "currency" || format.unit === "円") || values.some((v) => v <= 0)
  const domain: [number | "auto", number | "auto"] = fromZero ? [Math.min(0, ...values), values.length && Math.max(...values) > 0 ? "auto" : 1] : ["auto", "auto"]
  if (view === "table") {
    return (
      <div className="flex min-w-0 flex-col gap-3" data-testid={testId}>
        {description && (
          <p id={descId} className="text-caption text-muted-foreground">
            {description}
          </p>
        )}
        <TableScrollArea className="max-w-full" data-scroll-key={testId ?? "trend-table"}>
          <Table density="compact" data-testid={testId ? `${testId}-table` : undefined}>
            <TableCaption className="sr-only">{title}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>区間</TableHead>
                <TableHead align="right">値</TableHead>
                {hasBaseline && <TableHead align="right">{baselineName ?? "比較期間"}</TableHead>}
                <TableHead>明細</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.key} data-row-key={r.key}>
                  <TableCell className="whitespace-nowrap">
                    {r.fullLabel}
                    {r.status === "in-progress" ? <span className="text-caption text-muted-foreground">（集計の途中）</span> : r.partial ? <span className="text-caption text-muted-foreground">（期間の一部）</span> : null}
                  </TableCell>
                  <TableCell align="right" className="whitespace-nowrap">
                    <ValueText value={r.current} format={format} />
                  </TableCell>
                  {hasBaseline && (
                    <TableCell align="right" className="whitespace-nowrap text-muted-foreground">
                      {r.baseline === undefined ? null : <ValueText value={r.baseline} format={format} />}
                      {r.baselineLabel && <span className="block text-caption">{r.baselineLabel}</span>}
                    </TableCell>
                  )}
                  <TableCell>
                    <span className="flex flex-wrap gap-x-4 gap-y-1">
                      {r.drill && (
                        <DrillDownLink origin={`trend:${r.key}`} href={r.drill.href} onClick={r.drill.onClick} showIcon={false} className="text-caption">
                          {r.fullLabel}の明細
                        </DrillDownLink>
                      )}
                      {r.drillBaseline && (
                        <DrillDownLink origin={`trend-baseline:${r.key}`} href={r.drillBaseline.href} onClick={r.drillBaseline.onClick} showIcon={false} className="text-caption text-muted-foreground">
                          {r.baselineLabel ?? "比較期間"}の明細
                        </DrillDownLink>
                      )}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableScrollArea>
      </div>
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid={testId}>
      {description && (
        <p id={descId} className="text-caption text-muted-foreground">
          {description}
        </p>
      )}
      <ChartContainer config={config} aria-label={title} aria-describedby={description ? descId : undefined} className="aspect-auto h-64 w-full" data-testid={testId ? `${testId}-chart` : undefined}>
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...chartStyles.grid} />
          <XAxis dataKey="label" {...chartStyles.axis} interval="preserveStartEnd" minTickGap={12} />
          <YAxis {...chartStyles.axis} width={64} tickFormatter={(v: number) => axisText(v, format)} domain={domain} />
          <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => (p?.[0]?.payload as TrendRow | undefined)?.fullLabel ?? ""} valueFormatter={(v) => fmt(v, format)} />} />
          {legend && <ChartLegend content={<ChartLegendContent />} />}
          {target && (
            <ReferenceLine
              y={target.value}
              stroke="var(--color-target)"
              strokeDasharray="6 4"
              strokeWidth={1.5}
              label={{ value: target.label, position: "insideTopRight", fill: "var(--muted-foreground)", fontSize: 12 }}
            />
          )}
          {hasBaseline && <Line dataKey="baselineLine" stroke="var(--color-baselineLine)" {...chartStyles.forecastLine} strokeDasharray="4 4" {...chartAnimation} />}
          <Line dataKey="currentLine" stroke="var(--color-currentLine)" {...chartStyles.line} {...chartAnimation} />
          {progressIndex >= 0 && <Line dataKey="partialLine" stroke="var(--color-partialLine)" {...chartStyles.line} strokeDasharray="2 3" dot={{ r: 3, fill: "var(--background)", strokeWidth: 2 }} {...chartAnimation} />}
        </LineChart>
      </ChartContainer>
    </div>
  )
}

// ---------------------------------------------------------------- 領域の失敗

/** 領域の失敗の表示（AnalysisRegion の error）。再試行できない失敗には、再試行を置かない */
function regionError(state: Pick<RegionState<unknown>, "status" | "failure" | "reload">, fallback: string) {
  if (state.status !== "error") return null
  const f = state.failure
  return { title: f?.title ?? fallback, description: f?.description ?? "ほかの領域は表示しています。", onRetry: f && !f.retry ? undefined : state.reload }
}

export {
  AnalyticsConditions,
  AppliedConditionsText,
  BreakdownBars,
  DetailTable,
  FilterPopover,
  MissingValue,
  RegionSelect,
  TrendChart,
  ValueText,
  baselineName,
  baselineText,
  comparisonFor,
  comparisonShort,
  conditionsLabel,
  dateText,
  filterText,
  fmt,
  instantText,
  rangeText,
  regionError,
  unfairReason,
  useLeaveLink,
  usePageRestore,
}
export type {
  AnalysisController,
  AnalyticsFilterField,
  AnalyticsFilterValues,
  AnalyticsMetricSpec,
  AppliedConditions,
  BreakdownBarItem,
  BreakdownGroup,
  DetailColumn,
  DrillRequest,
  FilterOption,
  Freshness,
  LinkProps,
  RegionState,
  SeriesPoint,
  TrendRow,
}
