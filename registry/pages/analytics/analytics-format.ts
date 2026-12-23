import type * as React from "react"

import { formatDate, fromDateString, todayIn, toDateString, type DateString } from "@/lib/date"
import { comparisonLabels, comparisonRange, describeRange, type ComparisonMode, type ComparisonRange, type PeriodContext } from "@/patterns/analysis-period"
import type { useAnalysisQuery } from "@/patterns/analysis-query"
import type { BrowseDataStatus } from "@/patterns/browse-data"
import type { EvaluationDirection } from "@/patterns/comparison"
import { formatMetricValue, type MetricFormat } from "@/patterns/metric-format"

// Flow Design Pages / Analytics：3 つの Page が共有する型と、表示の文字を作る関数（React の部品を含まない）。
// 部品は analytics-parts.tsx にある。定義は docs/web/pages/analytics.md を参照。
// このファイルは "use client" を宣言しない（サーバーの側でも、条件の文や比較期間を求められる）。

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
  /**
   * kind：error（取得の失敗。再試行できる場合がある）、restricted（権限の不足、不正な条件、対象がない。赤の表示にしない）
   */
  failure?: { title: string; description?: string; retry: boolean; kind?: "error" | "restricted" } | null
  /** 再取得の間に表示している、前の結果の条件 */
  staleLabel?: React.ReactNode
}

/**
 * 最新の権限の再確認に失敗した間（値と明細を表示できない）。onRetry：権限を再確認する。
 * 渡すと、すべての領域の代わりに、知らせを 1 つだけ示す（AccessUnverified）。見出しと条件は動かさない。
 * 渡している間、画面は、受け取った値を使わない（withheld）。それでも、製品は値を渡さない（保護された情報を、画面に送らない）
 */
type AccessUnverifiedState = { onRetry: () => void }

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

/** 集計の時点。asOf：この時刻までの記録を集計した（組織のタイムゾーンで示す） */
type Freshness = { asOf: number; timeZone: string }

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

/** 明細の表の列。sortKey を持つ列は、見出しで並べ替えられる（並べ替えは製品が行う） */
type DetailColumn<R, S extends string = string> = {
  id: string
  header: string
  align?: "left" | "right"
  cell: (row: R) => React.ReactNode
  sortKey?: S
  /** 並べ替えの初めの向きを降順にする（金額と日付）。文字の列は昇順から（Data Table の規則） */
  sortDescFirst?: boolean
  /** 狭い画面で折り返さない（日付、金額） */
  nowrap?: boolean
}

// ---------------------------------------------------------------- 表記

const fmt = (value: number | null | undefined, format: MetricFormat) => formatMetricValue(value, format)?.text ?? "—"

/**
 * 並べて示す 2 つの値（現在と比較期間）の表記をそろえる。片方だけ省略表記（「約489万円」と「897,000円」）にしない。
 * 割合と、表記を指定した書式は、そのまま
 */
function pairFormat(format: MetricFormat, ...values: (number | null | undefined)[]): MetricFormat {
  if (format.style === "ratio" || (format.notation && format.notation !== "auto")) return format
  const big = values.some((v) => typeof v === "number" && Math.abs(v) >= (format.compactFrom ?? 1_000_000))
  return { ...format, notation: big ? "compact" : "standard" }
}

const dateText = (d: DateString, locale: "ja" | "en" = "ja") => locale === "en" ? new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit" }).format(fromDateString(d)!) : formatDate(fromDateString(d))

/** 期間の文（2026/10/01〜2026/10/31）。1 日だけの期間は 1 つの日付 */
function rangeText(range: { from: DateString; to: DateString }, locale: "ja" | "en" = "ja") {
  return range.from === range.to ? dateText(range.from, locale) : `${dateText(range.from, locale)}${locale === "en" ? " – " : "〜"}${dateText(range.to, locale)}`
}

/** 時刻の文（組織のタイムゾーン）。サーバーとブラウザで同じ結果になるよう、タイムゾーンを必ず指定する */
function instantText(ms: number, timeZone: string, locale: "ja" | "en" = "ja") {
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "ja-JP", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms)
}

/**
 * 見出しに示す集計の時刻。表示中の結果の期間が、集計の時刻の日付（組織のタイムゾーン）まで続く場合だけ返す。
 * 集計の時刻より前に終わった期間の値は確定しており、時刻は判断を変えないため示さない（README 原則 04）。
 * 再取得の間や失敗で前の結果を示す場合の表示（AnalysisRegion の staleLabel）は、この判断の対象ではない。判定できない場合は示す
 */
function shownFreshness(range: { to: DateString } | null | undefined, freshness: Freshness | null): Freshness | null {
  if (!freshness || !range) return freshness
  try {
    return range.to >= toDateString(todayIn(freshness.timeZone, new Date(freshness.asOf))) ? freshness : null
  } catch {
    return freshness
  }
}

/**
 * 最初の結果が届く前に、集計の時刻の文（「… 時点の集計」）の場所を確保するための時刻。要求した期間が今日を含む場合だけ返す
 * （結果が届くと、shownFreshness が時刻を示す）。時刻の文は Skeleton の中で見えず、値は示さない。
 * 文字数は時刻によらない（instantText は 2 桁の表記、画面は tabular-nums）。
 * 時刻は、今日の日付の 0:00（UTC+14）。どのタイムゾーンでも日付は今日か前日になり、shownFreshness の判断で外れない
 */
function pendingFreshness(range: { from: DateString; to: DateString } | null | undefined, context: Pick<PeriodContext, "today" | "timeZone">): Freshness | null {
  if (!includesToday(range, context)) return null
  const t = context.today
  return { asOf: Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) - 14 * 60 * 60 * 1000, timeZone: context.timeZone ?? "UTC" }
}

/** 絞り込みの条件の文。制限のない項目は書かない。すべて制限なしなら null */
function filterText<F extends AnalyticsFilterValues>(filters: F, fields: readonly AnalyticsFilterField[], locale: "ja" | "en" = "ja") {
  const parts = fields
    .filter((f) => (filters[f.key] ?? []).length > 0)
    .map((f) => `${f.label}${locale === "en" ? ": " : "："}${(filters[f.key] ?? []).map((v) => f.options.find((o) => o.value === v)?.label ?? v).join(locale === "en" ? ", " : "、")}`)
  return parts.length ? parts.join(locale === "en" ? " · " : " ・ ") : null
}

/** 表示中の結果の条件（再取得の間に示す staleLabel） */
function conditionsLabel<F extends AnalyticsFilterValues>(applied: AppliedConditions<F> | undefined, fields: readonly AnalyticsFilterField[], extra: (string | null | undefined)[] = [], locale: "ja" | "en" = "ja") {
  if (!applied?.range) return undefined
  return [rangeText(applied.range, locale), filterText(applied.filters, fields, locale) ?? (locale === "en" ? "No filters" : "絞り込みなし"), ...extra].filter(Boolean).join(locale === "en" ? " · " : " ・ ")
}

// ---------------------------------------------------------------- 比較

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
  "previous-period": "直前の期間との差",
  "previous-month": "前月との差",
  "previous-quarter": "前四半期との差",
  "previous-year": "前年同期との差",
  custom: "比較期間との差",
}
const englishComparisonShortLabels: Record<ComparisonMode, string> = { none: "", "previous-period": "vs. previous period", "previous-month": "vs. previous month", "previous-quarter": "vs. previous quarter", "previous-year": "vs. last year", custom: "vs. comparison period" }
const englishBaselineNames: Record<ComparisonMode, string> = { none: "", "previous-period": "Previous period", "previous-month": "Previous month", "previous-quarter": "Previous quarter", "previous-year": "Same period last year", custom: "Comparison period" }

/** 比較の見出し（「前年同期との差」）。比較しない場合は空。3 つの画面で同じ言葉を使う */
const comparisonShort = (mode: ComparisonMode, locale: "ja" | "en" = "ja") => locale === "en" ? englishComparisonShortLabels[mode] : comparisonShortLabels[mode]

/** 比較期間の文（「前年同期 2025/10/01〜2025/10/31」） */
function baselineText(range: ComparisonRange) {
  if (range.status !== "ready") return null
  return `${comparisonLabels[range.mode]} ${describeRange(range.range)}`
}

/** 比較期間の名前（「前年同期」）。比較しない、または比較期間を決められない場合は null */
const baselineName = (range: ComparisonRange, locale: "ja" | "en" = "ja") => (range.status === "ready" ? locale === "en" ? englishBaselineNames[range.mode] : comparisonLabels[range.mode] : null)

/** 公平でない比較かどうか（増減の代わりに理由を示す） */
const unfairReason = (range: ComparisonRange | undefined) => (range && range.status === "ready" && !range.fair ? range.reason : null)

/** 表示中の結果の期間が、今日を含むか（集計の途中か）。表示中のデータの期間で判断する（再取得の間も、表示している値と一致させる） */
const includesToday = (range: { from: DateString; to: DateString } | null | undefined, context: Pick<PeriodContext, "today">) => Boolean(range && range.to >= toDateString(context.today))

/**
 * 期間と比較の選択（AnalysisPeriodFilter と ComparisonSelect）が、表示中の結果と同じものを示しているか。
 * 選択の下には、選んだ期間、比較期間、比較の方式（暦の期間以外。期間の指定を除く）、公平でない理由を示している。
 * 示している間は、見出しや領域の注記で繰り返さない（理由と方式は画面に 1 回。strategic-dashboard.tsx と同じ規則）。
 * 再取得の間や再取得に失敗した間は、表示中の結果は前の条件の結果である。期間・比較期間・方式・理由のどれかが選択と異なる場合は、
 * 表示中の結果のものを示す（表示中の値の条件が、画面からなくならない）。
 * - periods：表示中の結果の期間と比較期間（累積の指標と率）が、選択の下と同じ
 * - basis：さらに、比較の方式が同じで、選択の下に方式を示している
 * - reason：さらに、累積の指標と率の比較が同じ理由で公平でなく、選択の下にその理由を示している。
 *   時点の指標の比較に別の理由がある場合は false（選択の下には、時点の指標の理由がない）
 */
function shownBySelection(
  shown: { range: { from: DateString; to: DateString }; cumulative: ComparisonRange; point?: ComparisonRange },
  selected: { period: AnalysisController<AnalyticsFilterValues>["period"]; comparison: ComparisonRange }
) {
  const sel = selected.comparison
  const cmp = shown.cumulative
  const periods =
    selected.period.status === "ready" &&
    toDateString(selected.period.range.from) === shown.range.from &&
    toDateString(selected.period.range.to) === shown.range.to &&
    (cmp.status === "ready"
      ? sel.status === "ready" && toDateString(sel.range.from) === toDateString(cmp.range.from) && toDateString(sel.range.to) === toDateString(cmp.range.to)
      : cmp.status === sel.status)
  const sameBasis = periods && cmp.status === "ready" && sel.status === "ready" && sel.basis === cmp.basis
  const basis = sameBasis && sel.status === "ready" && sel.mode !== "custom"
  const point = unfairReason(shown.point)
  const reason = sameBasis && sel.status === "ready" && cmp.status === "ready" && !sel.fair && Boolean(sel.reason) && !cmp.fair && cmp.reason === sel.reason && (point === null || point === cmp.reason)
  return { periods, basis, reason }
}

/**
 * 表示中の結果を選んでいた間（再取得の前）に、選択の下に示していたもの。shownBySelection の、選択が表示中の結果と同じ場合。
 * 再取得の間は、見出しと領域の注記をこの値で決め、再取得の前と同じ内容に保つ（行を足さず、下の内容の位置を変えない）
 */
function steadyBySelection(shown: { cumulative: ComparisonRange; point?: ComparisonRange }) {
  const cmp = shown.cumulative
  const basis = cmp.status === "ready" && cmp.mode !== "custom"
  const point = unfairReason(shown.point)
  const reason = cmp.status === "ready" && !cmp.fair && Boolean(cmp.reason) && (point === null || point === cmp.reason)
  return { periods: true, basis, reason }
}

/**
 * 表示中の結果の比較（比較期間、比較の方式、公平でない理由）を、画面のどこに示すか。
 * - header：見出しと領域の注記で、選択の下に示しているものとして扱う値（shownBySelection の戻り値と同じ形）。
 *   再取得の間（refreshing）は、再取得の前と同じ（steadyBySelection）。見出しと注記に行を足さない
 * - stale：再取得の間に、選択の下にも見出しにもないため、更新中の表示（AnalysisRegion の staleLabel）に添えるもの。
 *   期間は staleLabel の先頭にあるため、比較期間だけを添える（期間を繰り返さない）
 * 再取得に失敗した間は、従来どおり見出しと注記に示す（失敗の表示で配置が変わり、更新中の表示がないため）
 */
function shownComparisonPlacement(
  shown: { range: { from: DateString; to: DateString }; cumulative: ComparisonRange; point?: ComparisonRange },
  selected: { period: AnalysisController<AnalyticsFilterValues>["period"]; comparison: ComparisonRange },
  refreshing: boolean
) {
  const actual = shownBySelection(shown, selected)
  if (!refreshing) return { header: actual, stale: { periods: false, basis: false, reason: false } }
  const steady = steadyBySelection(shown)
  return { header: steady, stale: { periods: !actual.periods, basis: !actual.basis && steady.basis, reason: !actual.reason && steady.reason } }
}

/**
 * 公平でない比較の短い理由。「増減は示しません（…）」/ "No change shown (…)" の括弧の中の語句。
 * reason は comparisonRange の reason（利用者に示す文）。比較の選択の下（ComparisonSelect）には、選んだ比較の理由の全文を示している。
 * 表示中の結果の理由を選択の下で確かめられない間（更新中の表示、再取得に失敗した後の注記）と、Strategic Dashboard の指標ごとの理由に使う。
 * 3 つの Page（Comparison Report、Analysis Overview、Strategic Dashboard）で、同じ状態には同じ語を使う。
 * 語句は短くし、読む量を減らす。英語は、選択の下の全文と同じ語にする（日数が異なる理由は、"… have different lengths." と同じ
 * "different lengths"）。
 * 更新中の表示の文（AnalysisRegion の staleLabel）は、v0.1.2 から見出しの行に並べず、「更新中」を押して開く Popover と、領域の
 * aria-describedby で示す（item 45）。文の長さで見出しの行は折り返さないため、語句を幅に合わせる必要はない。
 * それより前の配置（見出しの右に文を並べる）では、1280px の Comparison Report の「主要な差」で、見出しの右の 952px より長い文が
 * 見出しの下に折り返し、内容が 30px 下がった（Linux の Chromium、DejaVu Sans 12px。CI の run 49397553410 と 50043214610）。
 * 語句を短くしても、絞り込みを加えた文は 952px を超えることがあった（独立したレビューの P1）
 */
function unfairReasonShort(reason: string, locale: "ja" | "en" = "ja") {
  const ja = locale !== "en"
  if (reason.startsWith("今日のデータは集計の途中") || reason.startsWith("今日は集計の途中")) return ja ? "今日は集計の途中" : "today in progress"
  if (reason.startsWith("比較期間と分析の対象の日数が異なります") || /^比較先は \d+ 日間しかありません/.test(reason)) return ja ? "日数が異なる" : "different lengths"
  if (/^比較先の営業日が \d+ 日しかありません/.test(reason)) return ja ? "営業日の数が異なる" : "different number of business days"
  if (reason === "比較先の期間が、同じ経過時間より短くなります") return ja ? "比較期間が短い" : "comparison period too short"
  if (reason.startsWith("集計済みの時刻が分析の対象の始まり以前")) return ja ? "比べる経過時間がない" : "no elapsed time to compare"
  if (reason === "途中の期間を、比較期間の全体と比べています") return ja ? "期間の途中" : "period in progress"
  if (reason.startsWith("分析の対象の終わりまで集計が済んでいない")) return ja ? "集計が済んでいない" : "aggregation not finished"
  // 製品が渡した、ほかの理由。日本語はそのまま示す
  return ja ? reason : "periods not aligned"
}

/**
 * 表示中の結果の公平でない比較を示す、短い文（「増減は示しません（今日は集計の途中）」/ "No change shown (today in progress)"）。
 * 指標の値には「比較できません」だけを示している。「増減なし」（変化がない）と読める文にしない。
 * cumulative：期間の合計と率の比較期間、point：時点の指標の比較期間。片方だけが公平でない場合は、どちらの指標かを先頭に示す。
 * 今日を含む期間（inProgress）は、集計の途中の値と、比較期間の確定した値を比べることになる（理由は「今日は集計の途中」）。
 * 更新中の表示（staleLabel）に添える。再取得に失敗した後の見出しと注記は、文の終わりの句点をつけた unfairNote を使う
 */
function staleUnfairNote(ranges: { cumulative: ComparisonRange; point: ComparisonRange }, inProgress: boolean, locale: "ja" | "en" = "ja") {
  const c = unfairReason(ranges.cumulative)
  const p = unfairReason(ranges.point)
  if (!c && !p) return null
  const en = locale === "en"
  const short = (value: string) => unfairReasonShort(inProgress ? "今日は集計の途中" : value, locale)
  // 英語は日本語と同じ語順の意味（「期間の合計と率の増減は示しません」→ "No change shown for totals and rates"）。
  // 文を示す場所と長さは unfairReasonShort の説明を参照
  const phrase = (what: string | null, value: string) => (en ? `No change shown${what ? ` for ${what}` : ""} (${short(value)})` : `${what ?? ""}増減は示しません（${short(value)}）`)
  if (c && p && short(c) === short(p)) return phrase(null, c)
  return [c && phrase(en ? "totals and rates" : "期間の合計と率の", c), p && phrase(en ? "point-in-time metrics" : "時点の指標の", p)].filter(Boolean).join(en ? " · " : " ・ ")
}

/**
 * 比較の条件の近くに 1 回だけ示す、表示中の結果の公平でない理由（staleUnfairNote と同じ文に句点をつける）。表と指標には理由を繰り返さない。
 * 比較の選択の下に表示中の結果と同じ理由を示していない場合（再取得に失敗した後など）だけ示す
 */
function unfairNote(ranges: { cumulative: ComparisonRange; point: ComparisonRange }, inProgress: boolean, locale: "ja" | "en" = "ja") {
  const text = staleUnfairNote(ranges, inProgress, locale)
  return text === null ? null : `${text}${locale === "en" ? "." : "。"}`
}

/**
 * 最新の権限を確認できない間（unverified）の、領域の状態。製品が値を渡していても、値のない状態に置き換える。
 * 画面は、受け取った状態を、最初にこの関数に通す（領域の外で値を使う場所。簡易の詳細、見出しの文、リンク、復元も、値を読めない）
 */
function withheld<T>(state: RegionState<T>, unverified: AccessUnverifiedState | null | undefined, locale: "ja" | "en" = "ja"): RegionState<T> {
  if (!unverified) return state
  return { status: "error", data: undefined, reload: state.reload, failure: { title: locale === "en" ? "Hidden until access is verified" : "権限を確認できるまで、表示しません", retry: false, kind: "restricted" } }
}

/**
 * 領域の失敗の表示（AnalysisRegion の error）。再試行できない失敗には、再試行を置かない。
 * 権限の不足、不正な条件、対象がない（restricted）は、赤の表示にしない（warning。permission-states.md）
 */
function regionError(state: Pick<RegionState<unknown>, "status" | "failure" | "reload">, fallback: string, locale: "ja" | "en" = "ja") {
  if (state.status !== "error") return null
  const f = state.failure
  return {
    title: f?.title ?? fallback,
    // 製品が失敗の内容を渡した場合は、その説明だけを示す（決まった文で補わない）
    description: f ? f.description : locale === "en" ? "Other sections remain available." : "ほかの領域は表示しています。",
    onRetry: f && !f.retry ? undefined : state.reload,
    variant: f?.kind === "restricted" ? ("warning" as const) : ("destructive" as const),
  }
}

// ---------------------------------------------------------------- グラフの軸

/** 1、2、2.5、5 の倍数の、切りのよい目盛り（count 個前後）。lo と hi を含む */
function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1]
  if (hi === lo) hi = lo === 0 ? 1 : lo + Math.abs(lo) * 0.1
  const raw = (hi - lo) / Math.max(1, count - 1)
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow
  const start = Math.floor(lo / step) * step
  const ticks: number[] = []
  for (let v = start; v <= hi + step * 1e-9; v += step) ticks.push(Number(v.toPrecision(12)))
  if (ticks[ticks.length - 1] < hi) ticks.push(Number((ticks[ticks.length - 1] + step).toPrecision(12)))
  return ticks
}

/** 軸の目盛りの文字。指標の書式（ロケール、単位、通貨）で、省略表記にする。割合は小数第 2 位まで */
function axisText(v: number, format: MetricFormat) {
  if (format.style === "ratio") return formatMetricValue(v, { ...format, minimumFractionDigits: 0, maximumFractionDigits: 2 })?.text ?? ""
  return formatMetricValue(v, { ...format, notation: "compact", approximateLabel: "" })?.text ?? ""
}

export {
  axisText,
  baselineName,
  baselineText,
  comparisonFor,
  comparisonShort,
  conditionsLabel,
  dateText,
  filterText,
  fmt,
  includesToday,
  instantText,
  niceTicks,
  pairFormat,
  pendingFreshness,
  rangeText,
  regionError,
  shownBySelection,
  shownComparisonPlacement,
  shownFreshness,
  staleUnfairNote,
  steadyBySelection,
  unfairNote,
  unfairReason,
  unfairReasonShort,
  withheld,
}
export type {
  AccessUnverifiedState,
  AnalysisController,
  AnalyticsFilterField,
  AnalyticsFilterValues,
  AnalyticsMetricSpec,
  AppliedConditions,
  BreakdownGroup,
  DetailColumn,
  DrillRequest,
  FilterOption,
  Freshness,
  LinkProps,
  RegionState,
  SeriesPoint,
}
