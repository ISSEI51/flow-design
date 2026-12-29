"use client"

import * as React from "react"
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts"

import {
  ChartContainer,
  ChartDataTable,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  chartAnimation,
  chartStyles,
  type ChartConfig,
} from "@/components/ui/chart"
import type { BrowseDataStatus } from "@/patterns/browse-data"
import { DrillDownLink } from "@/patterns/drill-down"
import { formatMetricValue, type MetricFormat } from "@/patterns/metric-format"
import { cn } from "@/lib/utils"

// Flow Design Pages / Dashboard の共通の部品（Strategic Dashboard と Operational Dashboard が使う）。
// Registry の Page の一部であり、製品にコピーして使う。データの取得、移動、模擬のデータは含まない。
//
// - DashboardRegionData：領域ごとの取得の状態（useBrowseData の結果から、製品が作る）。領域ごとに読み込み、再取得、失敗を示す。
// - DashboardLink：移動先。href と onClick を、製品のルーターが作る（Page は特定のルーターに依存しない）。
// - DashboardTrendChart：推移の折れ線（今回の期間、比較の期間）。途中の区間を点線で示し、数値の表を添える。
// - DashboardDailyBars：日ごとの件数の棒（直近の数日）。数値の表を添える。
// - DashboardBreakdownList：内訳の横棒。行を押して、同じ画面のほかの領域を絞り込める（Cross-filtering）。詳細へのリンクは別の要素。
//
// Data Analysis の検証画面（preview/src/pages/data-analysis/analysis-parts.tsx）の部品と同じ規則で作っている。
// Registry の Page は preview を import できないため、Page に必要な部分だけを、製品のデータの型に依存しない形で持つ。

/** 領域のデータの状態。status は useBrowseData の status、refreshFailed は同じ条件の再取得の失敗（前の結果を表示している） */
type DashboardRegionData<T> = {
  status: BrowseDataStatus
  data: T | undefined
  refreshFailed?: boolean
  /** 再取得の間に表示している前の結果の条件（AnalysisRegion の staleLabel）。表示中の結果の集計に実際に使った条件から作る */
  staleLabel?: string | null
  /** この領域だけを取得し直す */
  onRetry?: () => void
}

/** 移動先。製品のルーターが href と onClick を作る（onClick は、移動の前に位置を記録する場合などに使う） */
type DashboardLink = { href: string; onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void }

/** ラベル付きの移動先。linkLabel は、移動のリンクの名前（label が事項の文の場合。同じ名前のリンクを並べないために、対象を含める） */
type DashboardAction = { id: string; label: string; description?: string; link: DashboardLink; linkLabel?: string }

/**
 * 領域の取得の失敗の表示（AnalysisRegion の error）。前の結果がある再取得の失敗は warning にして、前の結果を残す
 * （AnalysisRegion が、見出しの右の確保した場所に「更新失敗」を示し、文と再試行を Popover に置く。内容は動かない）。
 * 取得の失敗には説明の文を置かない。見出しが何を取得できなかったかを示し、再試行のボタンは失敗した領域の中にあり、ほかの領域は画面に見えている
 * （v0.1.1 までは「ほかの領域は表示しています。この領域だけを取得し直せます。」を示していた）
 */
function regionErrorOf<T>(region: DashboardRegionData<T>, name: string, locale: "ja" | "en" = "ja") {
  if (region.status === "error") {
    return { title: locale === "en" ? `Could not load ${name}` : `${name}を取得できませんでした`, onRetry: region.onRetry }
  }
  if (region.refreshFailed) {
    return { title: locale === "en" ? `Could not refresh ${name}` : `${name}を更新できませんでした`, description: locale === "en" ? "Previously loaded results are shown." : "前に取得した結果を表示しています。", onRetry: region.onRetry, variant: "warning" as const }
  }
  return null
}

/** AnalysisRegion の再取得の表示と再試行の名前。英語の画面で、Pattern の既定の日本語（「更新中」「表示中：」「再試行」）を示さない */
const regionLabelsOf = (locale: "ja" | "en" = "ja") => (locale === "en" ? { stalePrefix: "Showing: ", refreshLabel: "Refreshing", refreshFailedLabel: "Not updated", retryLabel: "Try again", retryWaitLabel: "You can retry after the sections above load" } : {})

/** 操作の名前の属性。同じ項目の中で重ならない名前を付ける（"approve"、"reject"、"cancel" など） */
const ITEM_ACTION = "data-item-action"

/**
 * 項目の中の、操作の代わりのフォーカスの移動先：結果の文（[data-focus-target]）、なければ項目の名前（[data-item-title]、
 * JobStatusItem の [data-slot=job-name]）。
 * 項目の最初の操作へは移さない（利用者が選んでいない操作が、次の Enter で実行される）
 */
const itemTextOf = (item: Element | null | undefined) =>
  item?.querySelector<HTMLElement>("[data-focus-target]") ?? item?.querySelector<HTMLElement>("[data-item-title], [data-slot=job-name]") ?? null

/** 操作でない要素（文、見出し）にも、フォーカスを移せるようにする */
function focusable(target: HTMLElement | null) {
  if (target && !target.matches("button, a[href]") && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1")
  return target
}

/**
 * 一覧の項目の中でフォーカスのあった操作が消えた（結果の文に置き換わった、項目が一覧から外れた、領域が読み込み中に替わった）ときに、
 * フォーカスを body に落とさない。
 * - 項目は attr の属性（data-application-id など）、操作は data-item-action の名前で区別する。最後にフォーカスがあった項目と操作を覚える。
 * - 描画の後に、フォーカスが body にある場合だけ、同じ項目の同じ名前の操作へ移す（領域の内容が戻った場合）。
 *   その操作がなければ、同じ項目の結果の文、項目の名前の順に探し、項目がなくなった場合は、一覧を含む領域の見出しへ移す。
 *   ほかの操作へは移さない（却下から承認へ移すと、次の Enter が、確認なしで承認を実行する）。
 * - 利用者が一覧の外へフォーカスを移すか、一覧の外を押したら（マウス、タッチ、ペン）、覚えた操作を捨てる（フォーカスを取り戻さない）。
 *   領域の内容が外れている間は、一覧の要素に blur が届かないため、文書で受け取る。移った先の要素が次の描画の前に消えても捨てるように、
 *   描画の後ではなく、フォーカスが移った時点で判断する。別の文書（iframe、object、shadow root の中の iframe）へ移った場合は、この文書に
 *   focusin も pointerdown も届かないため、ウィンドウの blur で受け取る。その時に文書のフォーカスが一覧の中か body にあれば、捨てない
 *   （ほかのアプリケーションやタブへ切り替えた）。
 * - 一覧の操作にフォーカスがある間の、一覧の外の押下では捨てない（指でのスクロールと、スクロールバーの押下は、フォーカスを動かさない）。
 *   フォーカスを外す押下は、onBlur が扱う。指を置いている間に一覧の内容が外れた場合は、指を離した後の mousedown で受け取る。
 */
function useFocusKeeper<T extends HTMLElement>(attr: string) {
  const ref = React.useRef<T>(null)
  const last = React.useRef<{ id: string; action: string | null } | null>(null)
  const handlers = {
    onFocus: (event: React.FocusEvent) => {
      const from = event.target as HTMLElement
      const id = from.closest(`[${attr}]`)?.getAttribute(attr)
      last.current = id ? { id, action: from.getAttribute(ITEM_ACTION) } : null
    },
    onBlur: (event: React.FocusEvent) => {
      if (event.relatedTarget) return
      // 移る先がない：利用者が何もない場所を押した（捨てる）か、ほかのアプリケーションへ切り替えた（フォーカスは操作に残る。覚えたままにする）。
      // 次の描画を待つと、その前に一覧が読み込みに替わったときに、押したことを区別できない。描画で要素がなくなったときは、React は onBlur を呼ばない
      if ((event.target as HTMLElement).isConnected && document.activeElement === document.body) last.current = null
    },
  }
  React.useEffect(() => {
    const forgetOutside = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) last.current = null
    }
    const forgetPressed = (event: Event) => {
      if (!ref.current?.contains(document.activeElement)) forgetOutside(event)
    }
    const forgetInFrame = () => {
      const active = document.activeElement
      if (active && active !== document.body && !ref.current?.contains(active)) last.current = null
    }
    document.addEventListener("focusin", forgetOutside, true)
    document.addEventListener("pointerdown", forgetPressed, true)
    document.addEventListener("mousedown", forgetPressed, true)
    window.addEventListener("blur", forgetInFrame)
    return () => {
      document.removeEventListener("focusin", forgetOutside, true)
      document.removeEventListener("pointerdown", forgetPressed, true)
      document.removeEventListener("mousedown", forgetPressed, true)
      window.removeEventListener("blur", forgetInFrame)
    }
  }, [])
  React.useEffect(() => {
    const container = ref.current
    if (!last.current || !container) return
    const active = document.activeElement
    if (active && active !== document.body) return
    const { id, action } = last.current
    const item = container.querySelector<HTMLElement>(`[${attr}="${CSS.escape(id)}"]`)
    const target =
      (action && item?.querySelector<HTMLElement>(`[${ITEM_ACTION}="${CSS.escape(action)}"]:not([disabled])`)) ||
      itemTextOf(item) ||
      container.closest("section")?.querySelector<HTMLElement>("[data-slot=section-title], h2, h3") ||
      null
    focusable(target)?.focus({ preventScroll: true })
  })
  return { ref, handlers }
}

const formatText = (value: number | null | undefined, format: MetricFormat) => formatMetricValue(value, format)?.text ?? "—"

/** 軸の目盛り。金額と件数は省略表記、率は % */
const axisText = (value: number, format: MetricFormat) => formatMetricValue(value, { ...format, notation: format.style === "ratio" ? undefined : "compact" })?.text ?? ""

/** 数値の表。グラフの近くに置き、Tooltip を使えない人も数値を確かめられるようにする */
function ChartDetails({ children, label = "数値を表で見る" }: { children: React.ReactNode; label?: string }) {
  return (
    <details className="group text-ui">
      <summary className="inline-flex min-h-10 cursor-pointer items-center rounded-xs text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:focus-ring">
        {label}
      </summary>
      <div className="mt-3 max-w-full overflow-x-auto">{children}</div>
    </details>
  )
}

// ---------------------------------------------------------------- 推移の折れ線

type DashboardTrendPoint = {
  key: string
  /** 軸の短い名前（「11/3」「11月」） */
  label: string
  /** Tooltip と表の名前（「2026/11/03」「2026年11月」） */
  fullLabel: string
  value: number | null
  /** 比較の期間の、同じ位置の区間の値。比較しない場合や、対応する区間がない場合は null */
  baseline: number | null
  /** 集計の途中の区間（今日を含む） */
  inProgress: boolean
}

/**
 * 推移の折れ線。確定した区間は実線、途中の区間は点線、比較の期間は灰色の破線で示す。
 * 欠損（null）は線を途切れさせる（0 として描かない）。グラフの名前と説明を関連付け、数値の表を添える。
 */
function DashboardTrendChart({
  title,
  description,
  points,
  format,
  currentLabel,
  baselineLabel,
  locale = "ja",
  height = 320,
  testId,
}: {
  /** グラフの目的の名前（読み上げ） */
  title: string
  /** 何を示すグラフか（期間、区間、途中の区間の扱い）。グラフの説明（aria-describedby）として支援技術に伝え、見える文にはしない */
  description: string
  points: readonly DashboardTrendPoint[]
  format: MetricFormat
  currentLabel: string
  /** 比較の系列の名前。null の場合は比較の系列を描かない */
  baselineLabel: string | null
  locale?: "ja" | "en"
  /** 主要なグラフは 320〜480px（Dashboard Layout） */
  height?: number
  testId?: string
}) {
  const titleId = React.useId()
  const descId = React.useId()
  // 途中の区間は、直前の確定した区間から点線でつなぐ。途中の区間がない（確定した期間）場合は、凡例にも示さない
  const firstPartial = points.findIndex((p) => p.inProgress)
  const config = {
    confirmed: { label: currentLabel, color: "var(--chart-1)", indicator: "line" },
    ...(firstPartial >= 0 ? { partial: { label: locale === "en" ? "In progress" : "集計の途中", color: "var(--chart-1)", indicator: "dashed", dash: "2 3" } } : {}),
    ...(baselineLabel ? { baseline: { label: baselineLabel, color: "var(--border-strong)", indicator: "dashed", dash: "4 4" } } : {}),
  } satisfies ChartConfig
  // 描画のたびに配列を作り直さない（同じ値で、グラフの線の描き直しの動きを繰り返さない）
  const rows = React.useMemo(
    () =>
      points.map((p, i) => ({
        key: p.key,
        label: p.label,
        fullLabel: p.fullLabel,
        confirmed: p.inProgress ? null : p.value,
        partial: firstPartial >= 0 && (i === firstPartial || i === firstPartial - 1) ? p.value : null,
        baseline: baselineLabel ? p.baseline : null,
      })),
    [points, firstPartial, baselineLabel]
  )
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid={testId}>
      <p id={titleId} className="sr-only">
        {title}
      </p>
      {/* 期間と区間は、ページの条件と集計単位の選択に見えているため、見える文にしない。グラフの説明として支援技術に伝える */}
      <p id={descId} className="sr-only">
        {description}
      </p>
      <ChartContainer config={config} aria-labelledby={titleId} aria-describedby={descId} className="aspect-auto w-full" style={{ height }}>
        <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...chartStyles.grid} />
          <XAxis dataKey="label" {...chartStyles.axis} interval="preserveStartEnd" minTickGap={16} />
          <YAxis {...chartStyles.axis} width={72} tickFormatter={(v: number) => axisText(v, format)} domain={["auto", "auto"]} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => (payload?.[0]?.payload as { fullLabel?: string } | undefined)?.fullLabel ?? ""}
                valueFormatter={(v) => formatText(v as number, format)}
              />
            }
          />
          <ChartLegend content={<ChartLegendContent />} />
          {baselineLabel && <Line dataKey="baseline" stroke="var(--color-baseline)" {...chartStyles.forecastLine} strokeDasharray="4 4" connectNulls={false} {...chartAnimation} />}
          <Line dataKey="confirmed" stroke="var(--color-confirmed)" {...chartStyles.line} connectNulls={false} {...chartAnimation} />
          {firstPartial >= 0 && <Line dataKey="partial" stroke="var(--color-partial)" {...chartStyles.line} strokeDasharray="2 3" dot={{ r: 3, fill: "var(--background)", strokeWidth: 2 }} connectNulls={false} {...chartAnimation} />}
        </ComposedChart>
      </ChartContainer>
      <ChartDetails label={locale === "en" ? "View values as a table" : undefined}>
        <ChartDataTable
          caption={title}
          data={points.map((p) => ({ period: p.fullLabel, state: p.inProgress ? (locale === "en" ? "In progress" : "集計の途中") : (locale === "en" ? "Final" : "確定"), value: p.value, baseline: p.baseline }))}
          columns={[
            { key: "period", label: locale === "en" ? "Period" : "区間" },
            { key: "state", label: locale === "en" ? "Status" : "状態" },
            { key: "value", label: currentLabel, numeric: true, format: (v) => formatText(v as number, format) },
            ...(baselineLabel ? [{ key: "baseline" as const, label: baselineLabel, numeric: true, format: (v: unknown) => formatText(v as number, format) }] : []),
          ]}
        />
      </ChartDetails>
    </div>
  )
}

// ---------------------------------------------------------------- 日ごとの件数の棒

type DashboardDailyCount = { key: string; label: string; fullLabel: string; values: Record<string, number | null>; inProgress: boolean }

/**
 * 日ごとの件数の棒（直近の数日の推移）。系列ごとに色を分け、凡例と数値の表を添える。
 * 集計の途中の日（今日）は、表の状態の列で示す（棒の高さで途中の値を完了した日と同じに見せない）。
 * 取得し直すたびに値が変わる画面で使うため、棒を伸ばす動きを付けない（更新のたびに動かさない）。
 */
function DashboardDailyBars({
  title,
  description,
  days,
  series,
  unit,
  locale = "ja",
  height = 200,
  testId,
}: {
  title: string
  description: string
  days: readonly DashboardDailyCount[]
  series: readonly { key: string; label: string }[]
  unit: string
  locale?: "ja" | "en"
  height?: number
  testId?: string
}) {
  const titleId = React.useId()
  const descId = React.useId()
  const colors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)"]
  const config = Object.fromEntries(series.map((s, i) => [s.key, { label: s.label, color: colors[i % colors.length] }])) satisfies ChartConfig
  const rows = days.map((d) => ({ label: d.label, fullLabel: d.fullLabel, ...d.values }))
  const fmt = (v: unknown) => (typeof v === "number" ? `${v.toLocaleString(locale === "en" ? "en-US" : "ja-JP")}${locale === "en" ? ` ${unit}` : unit}` : "—")
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid={testId}>
      {/* グラフの名前を見える文で示す（系列の名前は凡例にあるが、何の件数かは名前だけが示す）。説明は、状態を示す場合だけ置く */}
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <span id={titleId} className="text-ui font-medium [word-break:auto-phrase]" data-slot="daily-bars-title">
          {title}
        </span>
        {description && (
          <span id={descId} className="text-caption text-muted-foreground [word-break:auto-phrase]" data-slot="daily-bars-description">
            {description}
          </span>
        )}
      </p>
      <ChartContainer config={config} aria-labelledby={titleId} aria-describedby={description ? descId : undefined} className="aspect-auto w-full" style={{ height }}>
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...chartStyles.grid} />
          <XAxis dataKey="label" {...chartStyles.axis} />
          <YAxis {...chartStyles.axis} width={40} allowDecimals={false} />
          <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, payload) => (payload?.[0]?.payload as { fullLabel?: string } | undefined)?.fullLabel ?? ""} valueFormatter={(v) => fmt(v)} />} />
          <ChartLegend content={<ChartLegendContent />} />
          {series.map((s) => (
            <Bar key={s.key} dataKey={s.key} fill={`var(--color-${s.key})`} radius={chartStyles.barRadius} isAnimationActive={false} />
          ))}
        </BarChart>
      </ChartContainer>
      <ChartDetails label={locale === "en" ? "View values as a table" : undefined}>
        <ChartDataTable<Record<string, unknown>>
          caption={title}
          data={days.map((d) => ({ day: d.fullLabel, state: d.inProgress ? (locale === "en" ? "In progress" : "集計の途中") : (locale === "en" ? "Final" : "確定"), ...d.values }))}
          columns={[
            { key: "day", label: locale === "en" ? "Day" : "日" },
            { key: "state", label: locale === "en" ? "Status" : "状態" },
            ...series.map((s) => ({ key: s.key, label: s.label, numeric: true, format: (v: unknown) => fmt(v) })),
          ]}
        />
      </ChartDetails>
    </div>
  )
}

// ---------------------------------------------------------------- 内訳の横棒

type DashboardBreakdownItem = {
  key: string
  label: string
  value: number | null
  /** 補足（構成比、件数など） */
  detail?: string
  /** この区分の明細へ進む */
  link?: DashboardLink & { label: string }
}

/**
 * 内訳の横棒。棒は HTML で描き、行を選択のボタン（aria-pressed）にする（キーボードとタッチで選べる）。
 * - 選んだ行は色で、選ばない行は灰色で示す。選択元の内訳は消さない（Cross-filtering は選択元に適用しない）。
 * - 詳細へ進むリンクは、選択のボタンとは別の要素にする（1 回の操作で両方を実行しない）。
 * - 値がない行は「データなし」と示し、0 の棒と区別する。負の値は棒を描かない（数値で示す）。
 */
function DashboardBreakdownList({
  items,
  format,
  selected,
  onSelect,
  hintId,
  testId,
  locale = "ja",
}: {
  items: readonly DashboardBreakdownItem[]
  format: MetricFormat
  selected?: string | null
  /** 指定すると、行を選んで同じ画面のほかの領域を絞り込める */
  onSelect?: (item: DashboardBreakdownItem) => void
  /**
   * 選ぶと何が起きるかの説明（見える文）の id。選択のボタンの aria-describedby にする。
   * ボタンの名前は、見えている区分の名前と値のまま（aria-label で値を読み上げから消さない）
   */
  hintId?: string
  testId?: string
  locale?: "ja" | "en"
}) {
  const top = Math.max(0, ...items.map((i) => i.value ?? 0))
  return (
    <ul className="flex flex-col gap-1" data-testid={testId}>
      {items.map((item) => {
        const pct = item.value === null || top <= 0 || item.value <= 0 ? 0 : (item.value / top) * 100
        const isSelected = selected === item.key
        const dim = selected != null && !isSelected
        const bar = (
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-ui font-medium [word-break:auto-phrase]">{item.label}</span>
              <span className="shrink-0 text-ui tabular-nums" data-slot="breakdown-value">
                {item.value === null ? <span className="text-muted-foreground">{locale === "en" ? "No data" : "データなし"}</span> : formatText(item.value, format)}
              </span>
            </span>
            <span aria-hidden="true" className="block h-2 w-full rounded-full bg-muted">
              <span className={cn("block h-full rounded-full transition-[background-color] duration-(--duration-fast)", dim ? "bg-border-strong" : "bg-chart-1")} style={{ width: `${pct}%` }} />
            </span>
            {item.detail && <span className="text-caption text-muted-foreground tabular-nums">{item.detail}</span>}
          </span>
        )
        return (
          <li key={item.key} data-key={item.key} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            {onSelect ? (
              <button
                type="button"
                // Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす
                tabIndex={0}
                aria-pressed={isSelected}
                aria-describedby={hintId}
                onClick={() => onSelect(item)}
                className={cn(
                  "-mx-2 flex min-h-12 min-w-0 flex-[1_1_16rem] cursor-pointer rounded-md px-2 py-2 text-left outline-none transition-[background-color] duration-(--duration-fast)",
                  "hover:bg-muted focus-visible:focus-ring aria-pressed:bg-accent"
                )}
              >
                {bar}
              </button>
            ) : (
              <div className="flex min-w-0 flex-[1_1_16rem] py-2">{bar}</div>
            )}
            {item.link && (
              <DrillDownLink origin={`${testId ?? "breakdown"}:${item.key}`} href={item.link.href} onClick={item.link.onClick} className="text-caption">
                {item.link.label}
              </DrillDownLink>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export { ChartDetails, DashboardBreakdownList, DashboardDailyBars, DashboardTrendChart, focusable, formatText, itemTextOf, regionErrorOf, regionLabelsOf, useFocusKeeper }
export type { DashboardAction, DashboardBreakdownItem, DashboardDailyCount, DashboardLink, DashboardRegionData, DashboardTrendPoint }
