"use client"

import * as React from "react"
import { createColumnHelper, useTable, type RowData } from "@tanstack/react-table"
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"

import { Button } from "@/components/ui/button"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, chartAnimation, chartStyles, type ChartConfig } from "@/components/ui/chart"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DataTable,
  DataTableAppliedFilters,
  DataTableColumnHeader,
  DataTableMessage,
  DataTablePagination,
  DataTableRowTrigger,
  dataTableDefaults,
  dataTableFeatures,
  type AppliedFilter,
  type DataTableFeatures,
  type DataTableStatus,
} from "@/components/ui/data-table"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableNoValue, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { AnalysisPeriodFilter, ComparisonSelect } from "@/patterns/analysis-controls"
import type { ComparisonMode, ComparisonRange, PeriodContext, RelativePeriodId } from "@/patterns/analysis-period"
import { useDelayedFlag } from "@/patterns/browse-data"
import { compareValues } from "@/patterns/comparison"
import { useFilterDraft } from "@/patterns/browse-query"
import { DataRegionError } from "@/patterns/data-states"
import { captureAnalysisPosition, DrillDownLink, useAnalysisPositionRestore, type AnalysisPosition } from "@/patterns/drill-down"
import { ComparisonValue } from "@/patterns/metric"
import { formatMetricValue, type MetricFormat } from "@/patterns/metric-format"
import { TableScrollArea } from "@/patterns/table-scroll-area"

import {
  axisText,
  baselineName,
  comparisonShort,
  filterText,
  fmt,
  instantText,
  niceTicks,
  pairFormat,
  rangeText,
  shownFreshness,
  unfairReason,
  type AccessUnverifiedState,
  type AnalysisController,
  type AnalyticsFilterField,
  type AnalyticsFilterValues,
  type AnalyticsMetricSpec,
  type AppliedConditions,
  type DetailColumn,
  type Freshness,
  type LinkProps,
} from "./analytics-format"

// Flow Design Pages / Analytics：3 つの Page（Analysis Overview、Comparison Report、Drill-down Detail）が共有する部品。
// 型と表示の文字の関数は analytics-format.ts にある。定義は docs/web/pages/analytics.md を参照。
//
// - Page は、型付きのデータ、状態、コールバックだけを受け取る。取得、URL、ルーター、権限の判断は、製品が行う。
// - 指標の定義（名前、単位、種類、評価の方向）、絞り込みの項目と選択肢、明細の列は、製品のデータとして受け取る。
//   特定の製品の指標や値を、この層に持たない。
// - 期間、比較、集計単位は Registry の Analysis Filters（useAnalysisQuery）の値をそのまま受け取る。
//   期間、集計単位、比較、内訳の区分（グループ化）、指標の選択、表示の方式（グラフ・表）は、別の値として扱う。

// ---------------------------------------------------------------- 値

/**
 * 比較できない場合の表示（表のセルと指標）。理由は比較の条件の近くに 1 回だけ示し、ここでは繰り返さない（unfairNote）
 */
function Incomparable({ label, baseline, locale = "ja", className, ...props }: Omit<React.ComponentProps<"span">, "children"> & { label: React.ReactNode; /** 比較期間の値（参考。何と比べようとしたかを示す） */ baseline?: React.ReactNode; locale?: "ja" | "en" }) {
  return (
    <span data-slot="incomparable" className={cn("inline-flex flex-wrap items-baseline gap-x-2 text-ui text-muted-foreground", className)} {...props}>
      {label}
      <span>{locale === "en" ? "Cannot compare" : "比較できません"}</span>
      {baseline && <span className="tabular-nums">{baseline}</span>}
    </span>
  )
}

/** 値。欠損（null）は「—」と、読み上げの「データなし」で示し、0 と区別する */
function ValueText({ value, format, missingLabel = "データなし" }: { value: number | null | undefined; format: MetricFormat; missingLabel?: string }) {
  const text = formatMetricValue(value, format)?.text
  return text === undefined ? <TableNoValue label={missingLabel} /> : <span className="tabular-nums">{text}</span>
}

// ---------------------------------------------------------------- 条件の表示

/**
 * 集計の条件と時点。Page Header の説明に置く。期間は実際に集計した期間、時刻は集計済みの時刻。
 * 期間をほかの場所で示す画面（Comparison Report）は、showRange を false にする（同じ情報を繰り返さない）。
 * 絞り込みは、制限がある場合だけ示す（条件の操作に「すべて」と見えているため、「絞り込みなし」と重ねない）。
 * 時刻は、期間が集計の時刻の日付まで続く場合だけ示す（shownFreshness）
 * 取得の前（applied がない間）は、requested（要求した条件）の文を見えない状態で置いた Skeleton を示す。
 * 同じ大きさの場所を先に確保し、取得の後に下の条件の操作を動かさない。
 * 最初の取得に失敗した場合（failed）は、Skeleton を残さず、要求した条件を文で示す（v0.1.2）。表示する結果がないため、
 * 結果の条件として読まれない語にする（「要求した条件：…」「集計の時刻：未取得」）。場所は要求した条件の文で確保したまま、見える文は
 * 1 行に収まる短い形にする（最初の値と件数：「要求した条件：ライト ほか 3 件」）。全文は支援技術に伝える。
 * 再取得の間は、200ms 後から文を見せない（「更新中」と同じ遅れ。短い再取得で、文を消して戻さない）
 */
function AppliedConditionsText<F extends AnalyticsFilterValues>({
  applied,
  requested,
  failed = false,
  refreshing = false,
  fields,
  freshness,
  pendingFreshness = null,
  showRange = true,
  locale = "ja",
  className,
  ...props
}: React.ComponentProps<"p"> & {
  applied: AppliedConditions<F> | undefined
  /** 要求した条件。applied がない間（最初の取得の前）に、同じ大きさの Skeleton を示すために使う */
  requested?: AppliedConditions<F>
  /** applied の取得に失敗し、表示する結果がない。読み込み中の表示（Skeleton）をやめ、要求した条件を、結果の条件と読まれない文で示す */
  failed?: boolean
  /**
   * 再取得の間（表示中の結果は、前の取得の結果）。200ms 後から、文を見せずに、要求した条件で大きさを決めた場所を残す。
   * 表示中の結果の条件は、領域の「更新中」（staleLabel）で示す。集計の時刻は結果と一緒に届き、製品は再取得の間に前の結果の時刻を
   * 渡さない場合がある。文の行を消すと、下の操作が動き、結果が届いた後に戻る。
   * 200ms までは、再取得の前に示した文を示す（要求した条件の文と同じ形の場合だけ。形が異なると、200ms 後に行の大きさが変わるため）
   */
  refreshing?: boolean
  fields: readonly AnalyticsFilterField[]
  freshness: Freshness | null
  /**
   * applied がない間（最初の取得の前）に、集計の時刻の文の大きさを決める時刻（pendingFreshness）。要求した期間が今日を含む場合に渡す。
   * 集計の時刻（freshness）は結果と一緒に届くため、渡さないと、結果が届いた後に時刻の文が加わり、下の操作が動く
   */
  pendingFreshness?: Freshness | null
  showRange?: boolean
  locale?: "ja" | "en"
}) {
  const en = locale === "en"
  // 再取得の前に示した文（結果の条件と時刻）。製品が再取得の間に時刻を渡さない場合も、200ms までは同じ文を示す
  const [lastShown, setLastShown] = React.useState<{ applied: AppliedConditions<F>; freshness: Freshness | null } | null>(null)
  if (!refreshing && applied?.range && (lastShown?.applied !== applied || lastShown?.freshness !== freshness)) setLastShown({ applied, freshness })
  const hideWhileRefreshing = useDelayedFlag(refreshing, 200)
  // 同じ <p> を更新する。入れ子の部品として返すと、再取得が始まるたびに <p> を作り直す。WebKit は、その行の高さと間隔（26px）だけ、
  // 読んでいた場所を動かすことがある（item 76）
  let kept = false
  if (refreshing && !hideWhileRefreshing && lastShown && requested?.range) {
    const shape = (c: AppliedConditions<F>, time: Freshness | null) => [showRange ? rangeText(c.range!, locale).length : 0, filterText(c.filters, fields, locale), Boolean(shownFreshness(c.range, time))].join("|")
    if (shape(lastShown.applied, lastShown.freshness) === shape(requested, pendingFreshness)) {
      kept = true
      applied = lastShown.applied
      freshness = lastShown.freshness
    }
  }
  if (!applied?.range || (refreshing && !kept)) {
    const expected = refreshing ? pendingFreshness : (freshness ?? pendingFreshness)
    // 文がない場合は、Skeleton も置かない（空の要素で、並びの間隔を増やさない）
    if (!requested?.range || !(showRange || filterText(requested.filters, fields, locale) || shownFreshness(requested.range, expected))) return null
    // 見えない文には、テストの識別子を付けない（取得の後の文と区別する）
    const { "data-testid": _testId, ...rest } = props as typeof props & { "data-testid"?: string }
    const placeholder = <AppliedConditionsText applied={requested} fields={fields} freshness={expected} showRange={showRange} locale={locale} className={className} {...rest} />
    if (refreshing) {
      return (
        <div aria-hidden="true" className="invisible w-fit max-w-full" data-testid={_testId ? `${_testId}-refreshing` : undefined}>
          {placeholder}
        </div>
      )
    }
    if (failed) {
      // 要求した条件を、1 行に収まる短い形で示す（最初の値と、ほかの値の件数：「要求した条件：ライト ほか 3 件」）。
      // 全文（すべての値と「集計の時刻：未取得」）は、支援技術に伝える。見える短い文は、読み上げで繰り返さない（aria-hidden）。
      // 場所の大きさは、見えない文（要求した条件の結果として求めた文。最初の読み込みの間の Skeleton と同じ）で決め、文はその上に重ねる。
      // 文がある場合、場所は 1 行以上の高さと、行の幅を持つため、1 行の文は収まる。最初の値が行の幅より長い場合は、値だけを
      // 省略記号で切る（「ほか N 件」は切らない）。絞り込みがない場合は、結果の時刻がないことだけを示す（「集計の時刻：未取得」）
      const filters = filterText(requested.filters, fields, locale)
      const range = showRange ? `${en ? "Period: " : "期間："}${rangeText(requested.range, locale)}` : null
      const values = fields.flatMap((f) => (requested.filters[f.key] ?? []).map((v) => f.options.find((o) => o.value === v)?.label ?? v))
      const first = range ?? values[0] ?? null
      const rest = range ? values.length : Math.max(0, values.length - 1)
      const time = shownFreshness(requested.range, expected)
      const prefix = en ? "Requested: " : "要求した条件："
      const timeText = en ? "Data time: not loaded" : "集計の時刻：未取得"
      const full = [first !== null ? `${prefix}${[range, filters].filter(Boolean).join(en ? " · " : "　")}` : null, time ? timeText : null].filter(Boolean).join(en ? ". " : "　")
      return (
        <div className="relative min-w-0" data-testid={_testId ? `${_testId}-failed` : undefined}>
          <div aria-hidden="true" className="invisible w-fit max-w-full">
            {placeholder}
          </div>
          <p className={cn("absolute inset-0 flex min-w-0 items-start whitespace-nowrap text-ui text-muted-foreground", className)} data-slot="applied-conditions-unloaded">
            <span aria-hidden="true" className="flex min-w-0" data-slot="applied-conditions-unloaded-short">
              {first !== null ? (
                <>
                  <span className="shrink-0">{prefix}</span>
                  <span className="min-w-0 truncate">{first}</span>
                  {rest > 0 && <span className="shrink-0">{en ? ` and ${rest} more` : ` ほか ${rest} 件`}</span>}
                </>
              ) : (
                <span className="min-w-0 truncate">{timeText}</span>
              )}
            </span>
            <span className="sr-only" data-slot="applied-conditions-unloaded-full">
              {full}
            </span>
          </p>
        </div>
      )
    }
    return (
      <Skeleton className="w-fit max-w-full rounded-sm" data-testid={_testId ? `${_testId}-pending` : undefined}>
        {placeholder}
      </Skeleton>
    )
  }
  const filters = filterText(applied.filters, fields, locale)
  const time = shownFreshness(applied.range, freshness)
  if (!showRange && !filters && !time) return null
  return (
    <p className={cn("flex flex-wrap gap-x-4 gap-y-1 text-ui text-muted-foreground", className)} {...props}>
      {showRange && <span className="tabular-nums">{en ? "Period: " : "期間："}{rangeText(applied.range, locale)}</span>}
      {filters && <span>{filters}</span>}
      {time && <span className="tabular-nums">{en ? `Data as of ${instantText(time.asOf, time.timeZone, locale)}` : `${instantText(time.asOf, time.timeZone)} 時点の集計`}</span>}
    </p>
  )
}

/** 1 つの項目（または複数の項目）の絞り込みの Popover。開くたびに適用中の条件から始め、「適用する」でまとめて反映する */
function FilterPopover<F extends AnalyticsFilterValues>({
  label,
  fields,
  value,
  onApply,
  testId,
  locale = "ja",
}: {
  label: string
  fields: AnalyticsFilterField<keyof F & string>[]
  value: F
  onApply: (patch: Partial<F>) => void
  testId?: string
  locale?: "ja" | "en"
}) {
  const en = locale === "en"
  const picked = React.useMemo(() => Object.fromEntries(fields.map((f) => [f.key, value[f.key] ?? []])) as Partial<F>, [fields, value])
  const empty = React.useMemo(() => Object.fromEntries(fields.map((f) => [f.key, [] as string[]])) as unknown as Partial<F>, [fields])
  const draft = useFilterDraft<Partial<F>>({ value: picked, defaultValue: empty, onApply })
  const count = fields.reduce((n, f) => n + (value[f.key] ?? []).length, 0)
  const single = fields.length === 1 ? fields[0] : null
  // 1 つの項目の Popover は、ボタンに選んだ値を示す（「すべて」「関東、近畿」）
  const summary = single
    ? (value[single.key] ?? []).length === 0
      ? en ? "All" : "すべて"
      : (value[single.key] ?? []).map((v) => single.options.find((o) => o.value === v)?.label ?? v).join(en ? ", " : "、")
    : `${label}${count ? en ? ` (${count})` : `（${count}）` : ""}`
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
              className="max-w-60 justify-start self-start"
              disabled={Boolean(disabledReason)}
              // 無効にしても、キーボードと支援技術で理由を確かめられるようにする
              focusableWhenDisabled={Boolean(disabledReason)}
              aria-labelledby={single ? `${labelId} ${labelId}-value` : undefined}
              aria-describedby={disabledReason ? `${labelId}-reason` : undefined}
              data-slot={single ? "analytics-filter-trigger" : "analytics-filter-more-trigger"}
              data-testid={testId ? `${testId}-trigger` : undefined}
            />
          }
        >
          <span id={`${labelId}-value`} className="truncate">
            {summary}
          </span>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72" data-testid={testId ? `${testId}-popover` : undefined}>
          {/* 一覧が端に達した後のホイールとタッチのスクロールを、文書に続けない（overscroll-contain）。Popover の Popup には
              スクロールする範囲がなく、WebKit は範囲がない要素の overscroll-behavior を扱わないため、Popup の指定だけでは
              文書がスクロールする（docs/web/components/popover.md） */}
          <div data-slot="analytics-filter-fields" className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto overscroll-contain">
            {fields.map((f) => (
              <fieldset key={f.key} className="flex flex-col gap-1">
                <legend className="mb-1 text-ui font-semibold">{f.label}</legend>
                {f.disabledReason && <p className="text-caption text-muted-foreground">{f.disabledReason}</p>}
                {!f.disabledReason && f.options.map((o) => {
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
          <p className="text-caption text-muted-foreground">{en ? "Items left unselected include all values." : "選ばない項目は、すべてを対象にします。"}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => draft.onOpenChange(false)}>
              {en ? "Cancel" : "キャンセル"}
            </Button>
            <Button size="sm" onClick={draft.apply} disabled={!draft.dirty}>
              {en ? "Apply" : "適用する"}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {disabledReason && (
        <span id={`${labelId}-reason`} className="max-w-60 text-caption text-muted-foreground">
          {disabledReason}
        </span>
      )}
    </div>
  )
}

/**
 * ページ全体の条件：期間、比較、よく使う絞り込み、その他の条件。
 * プリセットの期間はすぐに適用し、期間の指定は「この期間で集計」で適用する（AnalysisPeriodFilter）。
 * 比較の対象は利用者の選択を保ち、使えなくなった場合は理由を示す（ComparisonSelect。黙って別の比較にしない）。
 * 「その他の条件」の値は、解除できる Chip で示す（見えている条件は重ねて示さない）。
 * notice：製品が URL などから条件を読み取ったときに、外した値の知らせ（黙って条件を変えない）
 */
function AnalyticsConditions<F extends AnalyticsFilterValues>({
  analysis,
  context,
  presets,
  comparisonOptions,
  fields,
  min,
  extra,
  notice,
  locale = "ja",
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
  notice?: string | null
  locale?: "ja" | "en"
}) {
  const en = locale === "en"
  const root = React.useRef<HTMLDivElement>(null)
  const filters = analysis.query.filters
  const primary = fields.filter((f) => f.placement === "primary")
  const more = fields.filter((f) => f.placement === "more")
  // 最後の Chip を解除すると、Chip の一覧がなくなる。フォーカスを「その他の条件」のボタンへ移す（body に残さない）
  const refocusMore = () =>
    requestAnimationFrame(() => {
      const active = document.activeElement
      if (active && active !== document.body && active.isConnected) return
      root.current?.querySelector<HTMLElement>('[data-slot="analytics-filter-more-trigger"]')?.focus()
    })
  const hidden: AppliedFilter[] = more.flatMap((f) =>
    (filters[f.key] ?? []).map((v) => ({
      id: `${f.key}-${v}`,
      label: f.label,
      value: f.options.find((o) => o.value === v)?.label ?? v,
      onRemove: () => {
        analysis.setFilters((cur) => ({ ...cur, [f.key]: (cur[f.key] ?? []).filter((x) => x !== v) }))
        refocusMore()
      },
    }))
  )
  const apply = (patch: Partial<F>) => analysis.setFilters((cur) => ({ ...cur, ...patch }))
  const notices = [notice, analysis.notice].filter(Boolean)
  return (
    <div ref={root} className="flex min-w-0 flex-col gap-3">
      <div role="group" aria-label={en ? "Page conditions" : "ページ全体の条件"} className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-4" data-testid="analytics-conditions">
        <AnalysisPeriodFilter value={analysis.query.period} onValueChange={analysis.setPeriod} presets={presets} resolved={analysis.period} context={context} min={min} locale={en ? "en-US" : undefined} />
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
          locale={en ? "en-US" : undefined}
        />
        {extra}
        {primary.map((f) => (
          <FilterPopover<F> key={f.key} label={f.label} fields={[f]} value={filters} onApply={apply} testId={`analytics-filter-${f.key}`} locale={locale} />
        ))}
        {more.length > 0 && <FilterPopover<F> label={en ? "More filters" : "その他の条件"} fields={more} value={filters} onApply={apply} testId="analytics-filter-more" locale={locale} />}
      </div>
      {hidden.length > 0 && (
        <DataTableAppliedFilters
          filters={hidden}
          labels={en ? { group: "Applied filters", separator: ": ", remove: (label, value) => `Remove ${label}: ${value} filter`, clearAll: "Clear all" } : undefined}
          onClearAll={() => {
            analysis.setFilters((cur) => ({ ...cur, ...Object.fromEntries(more.map((f) => [f.key, []])) }))
            refocusMore()
          }}
        />
      )}
      {/* 知らせの領域は、あらかじめ置いておく（後から加えた role="status" は、読み上げられない場合がある） */}
      <p role="status" className={cn("text-caption text-foreground", notices.length === 0 && "sr-only")} data-testid="analytics-notice">
        {notices.map((n) => (n!.endsWith(en ? "." : "。") ? n : `${n}${en ? "." : "。"}`)).join(en ? " " : "")}
      </p>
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
        {/* 領域の最小の幅（192px）を決める、高さのない見えない要素。領域が狭い場合は、領域の幅まで縮む（max-w-full）。Trigger に
            min-w-48 を置くと、192px より狭い領域からはみ出した。Trigger に min-w-[min(12rem,100%)] を置くと、幅が内容で決まる領域では
            割合が解決できず、日本語の短い選択肢（「解約率」）の幅まで縮んだ。Trigger は領域の幅に広がる */}
        <span aria-hidden="true" data-slot="region-select-min-width" className="block h-0 w-48 max-w-full" />
      </span>
      <Select items={options as { value: V; label: string }[]} value={value} onValueChange={(v) => onChange(v as V)}>
        {/* 幅は、最も長い選択肢に合わせる（最小 192px は、上の見えない要素が決める）。固定の幅 w-48 では、英語の "Customer churn rate"
            が 2 行に折り返した（P4）。選択肢の名前を見えない要素として重ね（grid の同じ区画）、幅だけを決める。狭い領域では縮み、値は
            折り返す（overflow-hidden の要素は、最小の幅に寄与しない） */}
        <SelectTrigger aria-labelledby={id} size="sm" className={cn("w-auto max-w-full text-ui", className)} data-testid={testId}>
          <span className="grid min-w-0 flex-1">
            <SelectValue className="col-start-1 row-start-1" />
            {options.map((o) => (
              <span key={o.value} aria-hidden="true" data-slot="region-select-sizer" className="invisible col-start-1 row-start-1 h-0 overflow-hidden whitespace-nowrap">
                {o.label}
              </span>
            ))}
          </span>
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

// ---------------------------------------------------------------- 離れる前の記録と、戻ったときの復元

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
        // 新しいタブで開く操作（修飾キー、中ボタン）は、この画面を離れないため、位置を記録しない
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          link.onClick(event)
          return
        }
        const scroller = scrollRef.current?.() ?? (event.currentTarget.ownerDocument.scrollingElement as HTMLElement | null)
        leaveRef.current?.(captureAnalysisPosition({ scrollElement: scroller, origin: origin?.() ?? event.currentTarget, root: root.current }))
        link.onClick(event)
      },
    }),
    [root]
  )
}

/**
 * 最新の権限の再確認に失敗した間の知らせ。隠した値の場所（領域の並び）に、領域の代わりに 1 つだけ置く。
 * 画面の上部に加えると、見出しと条件が下へ動く。領域ごとに示すと、同じ理由を何度も読み上げる。
 * ダッシュボード、一覧、メンバー、ロールの画面と同じく、隠した内容の場所に理由と再確認の操作を示す
 */
function AccessUnverified({ onRetry, locale = "ja" }: AccessUnverifiedState & { locale?: "ja" | "en" }) {
  const en = locale === "en"
  return (
    <DataRegionError
      title={en ? "Could not verify current access" : "最新の権限を確認できませんでした"}
      description={en ? "Metrics and details remain hidden until access is verified." : "確認できるまで、集計の値と明細を表示しません。"}
      onRetry={onRetry}
      retryLabel={en ? "Verify access again" : "権限を再確認"}
      data-testid="analytics-access-stale"
    />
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
 * 明細の表（Registry の Data Table）。並べ替えとページ送りは製品が行う（サーバーの並び順とページ。manual）。
 * - onOpen を渡すと、最初の列（名前）を、簡易の詳細を開くボタン（DataTableRowTrigger）にする。行を押しても開く。
 *   ボタンには data-drill-origin を付け、戻ったときのフォーカスの復元に使う
 * - sort を渡すと、sortKey を持つ列の見出しで並べ替える（DataTableColumnHeader。aria-sort と読み上げ）
 * - page を渡すと、ページ送りと表示件数を置く（DataTablePagination）
 */
function DetailTable<R extends RowData, S extends string>({
  rows,
  columns,
  rowKey,
  caption,
  status = "ready",
  onOpen,
  openLabel,
  activeKey,
  sort,
  page,
  empty,
  noResults,
  noResultsAction,
  filtered = false,
  testId,
  locale = "ja",
}: {
  rows: readonly R[]
  columns: readonly DetailColumn<R, S>[]
  rowKey: (row: R) => string
  caption: string
  status?: DataTableStatus
  onOpen?: (row: R) => void
  /** 開くボタンのアクセシブルな名前（「〇〇の詳細を開く」）。省略すると、セルの文字 */
  openLabel?: (row: R) => string
  activeKey?: string | null
  sort?: { key: S | null; desc: boolean; onChange: (key: S | null, desc: boolean) => void }
  page?: { index: number; size: number; total: number; sizeOptions: readonly number[]; onChange: (index: number, size: number) => void }
  /** 0 件のときの文（Data Table の DataTableMessage）。filtered が true（検索などの適用中）なら noResults */
  empty?: string
  noResults?: string
  /** 0 件のときの次の操作（「検索をクリア」など） */
  noResultsAction?: React.ReactNode
  filtered?: boolean
  testId?: string
  locale?: "ja" | "en"
}) {
  const helper = React.useMemo(() => createColumnHelper<DataTableFeatures, R>(), [])
  const sortable = Boolean(sort)
  const opens = Boolean(onOpen)
  const openLabelRef = React.useRef(openLabel)
  React.useLayoutEffect(() => {
    openLabelRef.current = openLabel
  })
  const tableColumns = React.useMemo(
    () =>
      helper.columns(
        columns.map((c, i) =>
          // 値は製品が並べ替えるため、列の値（accessor）は使わない。並べ替えの見出しを出すために accessor の列にする
          helper.accessor(() => null, {
            id: c.sortKey ?? c.id,
            header: ({ column }) => (sortable && c.sortKey ? <DataTableColumnHeader column={column} title={c.header} /> : c.header),
            cell: ({ row }) =>
              i === 0 && opens ? (
                <DataTableRowTrigger row={row} data-drill-origin={`row:${row.id}`} aria-label={openLabelRef.current?.(row.original)}>
                  {c.cell(row.original)}
                </DataTableRowTrigger>
              ) : (
                c.cell(row.original)
              ),
            enableSorting: sortable && Boolean(c.sortKey),
            sortDescFirst: Boolean(c.sortDescFirst),
            meta: { label: c.header, align: c.align, cellClassName: cn(c.nowrap && "whitespace-nowrap", c.align === "right" && "tabular-nums", i === 0 && "min-w-40") },
          })
        )
      ),
    [helper, columns, sortable, opens]
  )
  const table = useTable({
    ...dataTableDefaults,
    features: dataTableFeatures,
    columns: tableColumns,
    data: rows as R[],
    getRowId: (row) => rowKey(row),
    state: {
      sorting: sort?.key ? [{ id: sort.key, desc: sort.desc }] : [],
      pagination: { pageIndex: page?.index ?? 0, pageSize: page?.size ?? Math.max(1, rows.length) },
    },
    onSortingChange: (updater) => {
      if (!sort) return
      const current = sort.key ? [{ id: sort.key, desc: sort.desc }] : []
      const next = typeof updater === "function" ? updater(current) : updater
      sort.onChange((next[0]?.id as S | undefined) ?? null, next[0]?.desc ?? false)
    },
    onPaginationChange: (updater) => {
      if (!page) return
      const current = { pageIndex: page.index, pageSize: page.size }
      const next = typeof updater === "function" ? updater(current) : updater
      page.onChange(next.pageIndex, next.pageSize)
    },
    manualSorting: true,
    manualPagination: true,
    rowCount: page?.total ?? rows.length,
    autoResetPageIndex: false,
  })
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid={testId}>
      <TableScrollArea className="max-w-full" data-scroll-key={testId ?? "detail-table"}>
        <DataTable
          table={table}
          status={status}
          announcementLabels={locale === "en" ? {
            loading: "Loading details", refreshing: "Refreshing details", sortCleared: "Sorting cleared",
            sorted: (column, direction) => `Sorted by ${column}, ${direction === "asc" ? "ascending" : "descending"}`,
            resize: (column) => `${column} column width`,
          } : undefined}
          caption={caption}
          onRowOpen={onOpen ? (row) => onOpen(row.original) : undefined}
          activeRowId={activeKey ?? null}
          filtered={filtered}
          empty={<DataTableMessage title={empty ?? (locale === "en" ? "No details available for these conditions" : "この条件で表示できる明細はありません")} />}
          noResults={<DataTableMessage title={noResults ?? (locale === "en" ? "No matching details" : "条件に一致する明細はありません")} action={noResultsAction} />}
        />
      </TableScrollArea>
      {page && <DataTablePagination table={table} pageSizeOptions={page.sizeOptions} disabled={status !== "ready"} unit={locale === "en" ? " items" : undefined} aria-label={locale === "en" ? "Details pagination" : undefined} labels={locale === "en" ? {
        pageSize: "Items per page", previous: "Previous", next: "Next", first: "First page", last: "Last page",
        page: (number) => `Page ${number}`, compactPage: (number, count) => `Page ${number} of ${count}`,
        range: (from, to, total) => total === 0 ? { text: "0 items", label: "No items" } : ({ text: total === undefined ? `${from.toLocaleString("en-US")}–${to.toLocaleString("en-US")} items` : `${from.toLocaleString("en-US")}–${to.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} items`, label: total === undefined ? `Items ${from.toLocaleString("en-US")} to ${to.toLocaleString("en-US")}` : `Items ${from.toLocaleString("en-US")} to ${to.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}` }),
      } : undefined} />}
    </div>
  )
}

// ---------------------------------------------------------------- 内訳の横棒

type BreakdownBarItem = {
  key: string
  label: string
  value: number | null
  /** 補足（「前年同期 2.1% ・ 分母 380社」） */
  detail?: string
  /** 明細へ進むリンク。権限がない場合は null */
  drill?: LinkProps | null
  drillLabel?: string
  /** false：選べない区分（「その他」は複数の区分の集合のため、Cross-filtering の選択にしない） */
  selectable?: boolean
}

/**
 * 内訳の横棒。棒は HTML で描き、値を文字で示す（グラフの代替の表を別に持たない）。
 * - すべての行の棒の全長を同じにする（明細へのリンクは棒の下の行に置き、棒の長さを変えない）
 * - onSelect を渡すと、行を選んで同じ画面のほかの領域を絞り込む（Cross-filtering。aria-pressed）。選択元の内訳は消さない。
 *   選べない間（再取得中、区分の切り替えの直後）は selectDisabled にする。押しても何もしないが、フォーカスは残す（aria-disabled。
 *   ネイティブの disabled にすると、ブラウザがフォーカスを外し、再取得が終わっても戻らない）
 * - 明細へ進むリンクは、選択のボタンとは別の要素にする（1 回の操作で両方を実行しない）
 * - 値がない行は「データなし」と示し、0 の棒と区別する
 */
function BreakdownBars({
  items,
  format,
  selected,
  onSelect,
  selectLabel,
  selectDisabled = false,
  max,
  testId,
  locale = "ja",
}: {
  items: BreakdownBarItem[]
  format: MetricFormat
  selected?: string | null
  onSelect?: (item: BreakdownBarItem) => void
  selectLabel?: (item: BreakdownBarItem) => string
  selectDisabled?: boolean
  max?: number
  testId?: string
  locale?: "ja" | "en"
}) {
  const baseId = React.useId()
  const top = max ?? Math.max(...items.map((i) => Math.abs(i.value ?? 0)), 0)
  return (
    // 棒の長さを読み取れるよう、名前と値の距離を広げすぎない（最大の幅）
    <ul data-slot="breakdown-bars" className="flex max-w-3xl flex-col gap-2" data-testid={testId}>
      {items.map((item, index) => {
        const pct = item.value === null || top <= 0 ? 0 : Math.max(0, (Math.abs(item.value) / top) * 100)
        const isSelected = selected === item.key
        const dim = selected != null && !isSelected
        const detailId = `${baseId}-${index}-detail`
        const bar = (
          <span className="flex w-full min-w-0 flex-col gap-1">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-ui font-medium [word-break:auto-phrase]">{item.label}</span>
              <span className="shrink-0 text-ui tabular-nums">{item.value === null ? <span className="text-muted-foreground">{locale === "en" ? "No data" : "データなし"}</span> : fmt(item.value, format)}</span>
            </span>
            <span aria-hidden="true" className="block h-2 w-full rounded-full bg-muted">
              <span className={cn("block h-full rounded-full transition-[background-color] duration-(--duration-fast)", dim ? "bg-border-strong" : "bg-chart-1")} style={{ width: `${pct}%` }} />
            </span>
            {item.detail && (
              <span id={detailId} className="text-caption text-muted-foreground tabular-nums">
                {item.detail}
              </span>
            )}
          </span>
        )
        return (
          <li key={item.key} data-key={item.key} className="flex min-w-0 flex-col gap-1">
            {onSelect && item.selectable !== false ? (
              <button
                type="button"
                // Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={selectLabel?.(item)}
                aria-describedby={item.detail ? detailId : undefined}
                aria-disabled={selectDisabled || undefined}
                onClick={() => !selectDisabled && onSelect(item)}
                className={cn(
                  "-mx-2 flex min-w-0 cursor-pointer rounded-md px-2 py-2 text-left outline-none transition-[background-color] duration-(--duration-fast)",
                  "hover:bg-muted focus-visible:focus-ring aria-pressed:bg-accent aria-disabled:cursor-default aria-disabled:hover:bg-transparent"
                )}
              >
                {bar}
              </button>
            ) : (
              <div className="flex min-w-0 py-2">{bar}</div>
            )}
            {item.drill && (
              <DrillDownLink origin={`${testId ?? "breakdown"}:${item.key}`} href={item.drill.href} onClick={item.drill.onClick} className="self-start text-caption">
                {item.drillLabel ?? (locale === "en" ? "View details" : "明細を見る")}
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
  // 凡例の印の間隔（dash）は、下の Line の strokeDasharray と同じ（印が線と同じ見た目になる）
  partialLine: { label: "集計の途中の区間", color: "var(--chart-1)", indicator: "dashed", dash: "2 3" },
  baselineLine: { label: "比較期間", color: "var(--border-strong)", indicator: "dashed", dash: "4 4" },
  // 予測（Pattern では chart-3 の破線）と区別する色
  target: { label: "目標", color: "var(--chart-4)", indicator: "dashed", dash: "6 4" },
} satisfies ChartConfig
const englishBucketReasons: Record<string, string> = {
  "現在の期間に対応する区間がありません": "No matching interval in the current period",
  "比較期間に対応する区間がありません": "No matching interval in the comparison period",
  "まだ始まっていない区間です": "This interval has not started",
  "集計済みの時刻がわからない区間です": "The aggregation time is unknown for this interval",
  "集計の途中の区間です": "This interval is still being aggregated",
  "比較期間の区間が確定していません": "The comparison interval is not complete",
  "区間の長さが異なります": "The intervals have different lengths",
}

/** 集計の途中の区間の点（白抜き。Period Comparison の「途中経過」の印）。途中の区間だけに描く */
function InProgressDot(props: { cx?: number; cy?: number; payload?: { status?: string }; index?: number }) {
  const { cx, cy, payload, index } = props
  if (payload?.status !== "in-progress" || typeof cx !== "number" || typeof cy !== "number") return <g key={`dot-${index}`} />
  return <circle key={`dot-${index}`} cx={cx} cy={cy} r={3} fill="var(--background)" stroke="var(--color-partialLine)" strokeWidth={2} />
}

/**
 * 区間ごとの推移。現在の期間は実線、集計の途中の区間は点線と白抜きの点、比較期間は灰色の破線、目標は紫の破線とラベル
 * （線の種類、凡例、ラベル、表で区別する）。期間の境界で切られた区間（期間の一部）は、Tooltip と表で示す。
 * description は指標の定義など、グラフと表に共通の文。線の読み方の文は、グラフの表示で、該当する線がある場合だけ加える。
 * view が table の場合は、同じ値の表を示す（グラフの代替。比べられない区間の理由と、区間ごとの明細へのリンクを含む）
 */
function TrendChart({
  rows,
  format,
  title,
  description,
  view,
  target,
  baselineName,
  zeroBased,
  testId,
  locale = "ja",
}: {
  rows: TrendRow[]
  format: MetricFormat
  title: string
  /** グラフの読み方（線の種類の意味、分母の定義）。グラフの表示では aria-describedby にし、見える文にしない。表の表示では、表の上に示す */
  description?: React.ReactNode
  view: "chart" | "table"
  /** 目標の値（1 つの値の場合だけ。区間ごとの目標は表に示す） */
  target?: { value: number; label: string } | null
  /** 比較の系列の名前（「前年同期」） */
  baselineName?: string | null
  /** 縦軸を 0 から始める（率と件数）。false：値の範囲に合わせる（時点の金額など、0 からでは変化が見えない指標） */
  zeroBased: boolean
  testId?: string
  locale?: "ja" | "en"
}) {
  const en = locale === "en"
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
  const hasPartial = rows.some((r) => r.partial)
  const lineNotes = [
    progressIndex >= 0 ? en ? "The period containing today is still being aggregated (dashed line and hollow point)." : "今日を含む区間は、集計の途中の値です（点線と白抜きの点）。" : "",
    // 色の名前は書かない（テーマで変わる）。線の種類とラベルで示す
    target ? en ? `The horizontal dashed line marks ${target.label} (${fmt(target.value, format)}).` : `横の破線とラベルは${target.label}（${fmt(target.value, format)}）です。` : "",
  ]
    .filter(Boolean)
    // 英語の文の間には空白を入れる（以前は "…(dashed line and hollow point).The horizontal…" だった）
    .join(en ? " " : "")
  // 期間の境界で切られた区間は、確定した区間と同じ線で描くため、グラフの上では区別できない（Tooltip と表でだけ分かる）。
  // 件数や合計の指標では、値の低い区間が実際の減少に見えるため、ある場合は見える文で示す
  // どの区間かは、Tooltip と表の「（期間の一部）」で分かるため、文では繰り返さない
  const partialNote = hasPartial ? (en ? "Periods cut by the selected range contain partial values." : "期間の境界で切られた区間は、期間の一部だけの値です。") : ""
  const partialId = `${descId}-partial`
  const describedBy = [description || lineNotes ? descId : null, partialNote ? partialId : null].filter(Boolean).join(" ") || undefined
  const config: ChartConfig = {
    currentLine: { ...trendConfig.currentLine, label: en ? "Current period" : trendConfig.currentLine.label },
    ...(progressIndex >= 0 ? { partialLine: { ...trendConfig.partialLine, label: en ? "In-progress period" : trendConfig.partialLine.label } } : {}),
    ...(hasBaseline ? { baselineLine: { ...trendConfig.baselineLine, label: baselineName ?? (en ? "Comparison period" : trendConfig.baselineLine.label) } } : {}),
    ...(target ? { target: { ...trendConfig.target, label: target.label } } : {}),
  }
  // 系列が 1 つだけの場合は、凡例を置かない（見出しで分かる）
  const legend = progressIndex >= 0 || hasBaseline
  const values = data.flatMap((d) => [d.current, d.baselineLine, target?.value ?? null]).filter((v): v is number => typeof v === "number")
  const lo = values.length ? Math.min(...values) : 0
  const hi = values.length ? Math.max(...values) : 1
  const ticks = zeroBased || lo <= 0 ? niceTicks(Math.min(0, lo), Math.max(0, hi)) : niceTicks(lo, hi)
  // 縦軸の幅は、目盛りの文字の長さから決める（文字を切らない）
  // 全角の文字（万、円、%）は 12px、半角の文字は 7.5px として数える（目盛りの文字は 12px）
  const textWidth = (t: string) => [...t].reduce((w, c) => w + (c.charCodeAt(0) > 0x2e7f ? 12 : 7.5), 0)
  const axisWidth = Math.min(128, Math.max(40, 16 + Math.max(...ticks.map((t) => textWidth(axisText(t, format))))))
  if (view === "table") {
    return (
      <div className="flex min-w-0 flex-col gap-3" data-testid={testId}>
        {(description || target) && (
          <p id={descId} className="text-caption text-muted-foreground">
            {description}
            {target ? en ? `${target.label}: ${fmt(target.value, format)}.` : `${target.label}：${fmt(target.value, format)}。` : ""}
          </p>
        )}
        <TableScrollArea className="max-w-full" data-scroll-key={testId ?? "trend-table"}>
          <Table density="compact" data-testid={testId ? `${testId}-table` : undefined}>
            <TableCaption className="sr-only">{title}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{en ? "Period" : "区間"}</TableHead>
                <TableHead align="right">{en ? "Value" : "値"}</TableHead>
                {hasBaseline && <TableHead align="right">{baselineName ?? (en ? "Comparison period" : "比較期間")}</TableHead>}
                <TableHead>{en ? "Details" : "明細"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.key} data-row-key={r.key}>
                  <TableCell className="whitespace-nowrap">
                    {r.fullLabel}
                    {r.status === "in-progress" ? <span className="text-caption text-muted-foreground">{en ? " (in progress)" : "（集計の途中）"}</span> : r.partial ? <span className="text-caption text-muted-foreground">{en ? " (partial period)" : "（期間の一部）"}</span> : null}
                  </TableCell>
                  <TableCell align="right" className="whitespace-nowrap">
                    <ValueText value={r.current} format={format} missingLabel={en ? "No data" : undefined} />
                  </TableCell>
                  {hasBaseline && (
                    <TableCell align="right" className="text-muted-foreground">
                      {r.baseline === undefined ? null : <ValueText value={r.baseline} format={format} missingLabel={en ? "No data" : undefined} />}
                      {r.baselineLabel && <span className="block text-caption whitespace-nowrap">{r.baselineLabel}</span>}
                      {r.comparable === false && r.reason && <span className="block text-caption">{en ? "Cannot compare: " : "比較できません："}{en ? englishBucketReasons[r.reason] ?? "These intervals cannot be compared" : r.reason}</span>}
                    </TableCell>
                  )}
                  <TableCell>
                    <span className="flex flex-wrap gap-x-4 gap-y-1">
                      {r.drill && (
                        <DrillDownLink origin={`trend:${r.key}`} href={r.drill.href} onClick={r.drill.onClick} showIcon={false} className="text-caption">
                          <span className="sr-only">{en ? `${r.fullLabel} ` : `${r.fullLabel}の`}</span>{en ? "Details" : "明細"}
                        </DrillDownLink>
                      )}
                      {r.drillBaseline && (
                        <DrillDownLink origin={`trend-baseline:${r.key}`} href={r.drillBaseline.href} onClick={r.drillBaseline.onClick} showIcon={false} className="text-caption text-muted-foreground">
                          {baselineName ?? (en ? "Comparison period" : "比較期間")}{en ? " details" : "の明細"}<span className="sr-only">{en ? ` (${r.baselineLabel})` : `（${r.baselineLabel}）`}</span>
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
      {/* グラフの読み方（指標の定義、線の種類、目標の線）は、グラフの説明として支援技術に伝え、見える文にしない。
          見える画面では、線の種類を凡例とラベルで示す。指標の定義は、表の表示で表の上に示す。
          期間の一部の区間は、グラフの上で区別できないため、ある場合だけ見える文で示す */}
      {(description || lineNotes) && (
        <p id={descId} className="sr-only">
          {description}
          {/* 英語の文の間の空白（以前は、指標の定義の文と線の読み方の文が "….The period containing today…" とつながっていた） */}
          {en && description && lineNotes ? " " : null}
          {lineNotes}
        </p>
      )}
      {partialNote && (
        <p id={partialId} className="text-caption text-muted-foreground" data-slot="trend-partial-note">
          {partialNote}
        </p>
      )}
      <ChartContainer config={config} aria-label={title} aria-describedby={describedBy} className="aspect-auto h-64 w-full" data-testid={testId ? `${testId}-chart` : undefined}>
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...chartStyles.grid} />
          <XAxis dataKey="label" {...chartStyles.axis} interval="preserveStartEnd" minTickGap={12} />
          <YAxis {...chartStyles.axis} width={axisWidth} tickFormatter={(v: number) => axisText(v, format)} domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} allowDataOverflow={false} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, p) => {
                  const row = p?.[0]?.payload as TrendRow | undefined
                  if (!row) return ""
                  return `${row.fullLabel}${row.status === "in-progress" ? en ? " (in progress)" : "（集計の途中）" : row.partial ? en ? " (partial period)" : "（期間の一部）" : ""}`
                }}
                valueFormatter={(v) => fmt(v, format)}
              />
            }
          />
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
          {progressIndex >= 0 && <Line dataKey="partialLine" stroke="var(--color-partialLine)" {...chartStyles.line} strokeDasharray="2 3" dot={<InProgressDot />} {...chartAnimation} />}
        </LineChart>
      </ChartContainer>
    </div>
  )
}

// 型と表示の関数は analytics-format.ts から import する（"use client" のないファイル。サーバーの側でも使える）
/**
 * 読み込み中の、指標の比較の行の場所。読み込みの後と同じ部品（ComparisonValue：矢印、増減と評価の文字、評価の印、比較期間の名前と値。
 * 公平に比べられない比較期間では Incomparable）を、要求で決まる部分（指標の比較期間、指標の向き、率か量か、書式）で作り、
 * 見えない状態で置く（v0.1.2）。値は代わりの値（今の値 2、比較期間の値 1。率は 2% と 1%）。
 * Skeleton を flex にして、部品を Metric の列の中と同じ配置（flex の子）にする（1 行の高さは、文字の行の高さより高い）。
 * 値の幅による折り返しは、読み込みの前に分からない（dashboard-layout.md の例外）
 */
function ComparisonPlaceholder({ spec, comparison, locale = "ja" }: { spec: AnalyticsMetricSpec; comparison: Extract<ComparisonRange, { status: "ready" }>; locale?: "ja" | "en" }) {
  const en = locale === "en"
  const ratio = spec.format.style === "ratio"
  const current = ratio ? 0.02 : 2
  const baseline = ratio ? 0.01 : 1
  const format = pairFormat(spec.format, current, baseline)
  const name = baselineName(comparison, locale) ?? ""
  const label = comparisonShort(comparison.mode, locale)
  return (
    <Skeleton className="flex w-fit max-w-full rounded-sm" data-slot="metric-comparison-pending">
      {unfairReason(comparison) ? (
        <Incomparable label={label} baseline={en ? `(${name} ${fmt(baseline, format)})` : `（${name} ${fmt(baseline, format)}）`} locale={locale} />
      ) : (
        <ComparisonValue
          result={compareValues({ current: { status: "ready", value: current }, baseline: { status: "ready", value: baseline }, kind: ratio ? "ratio" : "amount" })}
          label={label}
          baseline={`${name} ${fmt(baseline, format)}`}
          direction={spec.direction}
          kind={ratio ? "ratio" : "amount"}
          format={format}
          show={ratio ? "points" : "auto"}
        />
      )}
    </Skeleton>
  )
}

export { AccessUnverified, AnalyticsConditions, AppliedConditionsText, BreakdownBars, ComparisonPlaceholder, DetailTable, FilterPopover, Incomparable, RegionSelect, TrendChart, ValueText, useLeaveLink, usePageRestore }
export type { BreakdownBarItem, TrendRow }
