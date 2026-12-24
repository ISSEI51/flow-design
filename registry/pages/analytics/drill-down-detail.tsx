"use client"

import * as React from "react"
import type { RowData } from "@tanstack/react-table"

import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { DataTableSearch } from "@/components/ui/data-table"
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useDelayedFlag } from "@/patterns/browse-data"
import { DataRegionError, LoadingReveal } from "@/patterns/data-states"
import { Skeleton } from "@/components/ui/skeleton"
import { AnalysisRegion } from "@/patterns/analysis-region"
import type { PeriodContext } from "@/patterns/analysis-period"
import type { AnalysisPosition } from "@/patterns/drill-down"
import { getRecordNeighbors, RecheckReturn } from "@/patterns/list-detail"
import { MetricDefinition } from "@/patterns/metric"
import { PageHeader, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"

import { AccessUnverified, DetailTable, useLeaveLink, usePageRestore } from "./analytics-parts"
import { dateText, filterText, fmt, instantText, pendingFreshness, rangeText, regionError, shownFreshness, withheld, type AccessUnverifiedState, type AnalyticsFilterField, type AnalyticsFilterValues, type AnalyticsMetricSpec, type DetailColumn, type Freshness, type LinkProps, type RegionState } from "./analytics-format"

// Flow Design Pages / Analytics / Drill-down Detail（指標の明細）
// 分析で選んだ指標、期間、条件、区分の明細を確かめ、業務の画面（顧客の詳細と編集）へ進む。定義は docs/web/pages/drill-down-detail.md。
//
// - 見出しに、元の指標、実際の期間、絞り込み、選んだ区分、単位、定義、集計の時点を示す（Breadcrumb は分析の階層だけ）。
// - 引き継いだ条件と選んだ区分が重ならない場合は、全件の明細にせず、対象がないことを示す（conflict）。
// - 明細の件数と、指標の母集団の違いを示す（率は分子の明細、時点の指標は最終日の明細）。閲覧の権限がない明細は、
//   製品の方針で件数を示すか、件数を示さずに「権限がある明細だけ」と示す（hiddenCount が null）。
// - 表は、検索、並べ替え、ページ送り、簡易の詳細（非モーダルの Sheet。狭い画面では画面の幅）を持つ。
//   検索、並べ替え、ページ、開いている明細は、製品が保持し、戻ったときに復元する。
// - 開いている明細が見つからない場合（条件から外れた、削除された）は、Sheet に「見つかりません」を示し、閉じたら表の見出しへ戻す。
// - 明細の取得の失敗は、この画面の中で示し、元の分析へ戻る操作を残す。

type DrillDownResult<R> = {
  rows: R[]
  /** 閲覧できる明細の件数（検索の後） */
  total: number
  pageIndex: number
  /** 閲覧の権限がないために含めなかった件数。製品の方針で公開しない場合は null */
  hiddenCount: number | null
  /** 同じ期間と条件の指標の値と、率の分母 */
  value: number | null
  base: number | null
  /** 引き継いだ条件と選んだ区分が重ならない（対象がない） */
  conflict: boolean
  /** この結果の取得に使った検索語と、1 ページの件数（入力中の検索語、要求中の件数と区別する） */
  search: string
  size: number
}

type DrillDownDetailProps<R extends RowData, S extends string, F extends AnalyticsFilterValues> = {
  locale?: "ja" | "en"
  metric: AnalyticsMetricSpec
  /** 実際に集計した期間と条件（引き継いだ値）。member は選んだ内訳の区分（「その他」は、含まれる区分をすべて示す） */
  conditions: { range: { from: string; to: string }; filters: F; member: { dimensionLabel: string; labels: string[] } | null }
  filterFields: readonly AnalyticsFilterField<keyof F & string>[]
  freshness: Freshness | null
  /**
   * 今日の日付と集計のタイムゾーン（分析の画面と同じ PeriodContext）。渡すと、期間が今日を含む場合に、最初の結果が届く前から
   * 集計の時刻の文の場所を確保する（結果と一緒に届く時刻の文で、下の検索欄を動かさない）。渡さない場合は、結果が届いてから文を加える
   */
  context?: Pick<PeriodContext, "today" | "timeZone">
  /** 条件についての注意（期間に、集計できる範囲の外の日が含まれるなど）。明細の前に示す */
  notice?: React.ReactNode
  /** 元の分析の画面（Breadcrumb の 1 つ上）。製品が、履歴に戻り先がある場合は戻る操作にする */
  back: (LinkProps & { label: string }) | null
  result: RegionState<DrillDownResult<R>>
  columns: readonly DetailColumn<R, S>[]
  rowKey: (row: R) => string
  rowName: (row: R) => string
  /**
   * 検索。label と placeholder は、検索の対象に合わせて製品が決める（「会社名で検索」）。
   * onChange は入力のたびに呼ばれる（IME の変換中は呼ばない。DataTableSearch）。取得までの待ち時間は製品が決める
   */
  search: { value: string; onChange: (value: string) => void; label: string; placeholder: string }
  sort: { key: S | null; desc: boolean; onChange: (key: S | null, desc: boolean) => void }
  page: { index: number; size: number; sizeOptions: readonly number[]; onChange: (index: number, size: number) => void }
  /** 開いている明細（簡易の詳細）。製品が URL などに保持する */
  open: { key: string | null; onOpen: (key: string) => void; onClose: () => void }
  /** 簡易の詳細の内容と、業務の画面への移動（顧客の詳細、編集）。移動の直前に leave を通す */
  renderDetail: (row: R, leave: (link: LinkProps) => LinkProps) => React.ReactNode
  /**
   * 最新の権限の再確認に失敗した間に渡す。明細の領域の代わりに、理由と再確認の操作を示す（見出しと検索欄は動かさない）。
   * 渡している間は、result に値があっても使わない（開いている簡易の詳細と、選んだ区分の名前を含む）
   */
  accessUnverified?: AccessUnverifiedState | null
  /** 最新の認可を確認している間（領域を読み込み中にしている）。確認の間に外れた操作のフォーカスを、成功した後に戻すために使う */
  accessChecking?: boolean
  restore?: AnalysisPosition | null
  onRestored?: () => void
  onLeave?: (position: AnalysisPosition) => void
  scrollElement?: () => HTMLElement | null
}

/** 英語の見出しの先頭の語（"customer" → "Customer"）。明細の単位（detailUnit）は文の途中にも入るため、小文字のまま渡される */
const sentenceStart = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

function DrillDownDetail<R extends RowData, S extends string, F extends AnalyticsFilterValues>({
  metric,
  conditions,
  filterFields,
  freshness: resultFreshness,
  context,
  notice,
  back,
  result: resultState,
  columns,
  rowKey,
  rowName,
  search,
  sort,
  page,
  open,
  renderDetail,
  accessUnverified,
  accessChecking = false,
  restore,
  onRestored,
  onLeave,
  scrollElement,
  locale = "ja",
}: DrillDownDetailProps<R, S, F>) {
  const en = locale === "en"
  // 最新の権限を確認できない間は、製品が値を渡していても使わない（表、簡易の詳細、件数、前後の明細、集計の時刻）
  const result = withheld(resultState, accessUnverified, locale)
  const freshness = accessUnverified ? null : resultFreshness
  const root = React.useRef<HTMLDivElement>(null)
  const tableTitle = React.useRef<HTMLHeadingElement>(null)
  const leaveLink = useLeaveLink({ root, onLeave, scrollElement })
  usePageRestore({ restore, ready: !accessUnverified && (result.status === "ready" || result.status === "error"), root, scrollElement, onRestored })

  // 簡易の詳細から業務の画面へ進む場合は、操作元を表の行のボタンにする（戻ったときに、その行へフォーカスを戻す）
  const leaveFromSheet = (key: string) => (link: LinkProps): LinkProps => leaveLink(link, () => root.current?.querySelector(`[data-drill-origin="row:${CSS.escape(key)}"]`) ?? null)

  const data = result.data
  const rows = data?.rows ?? []
  const openRow = open.key ? (rows.find((r) => rowKey(r) === open.key) ?? null) : null
  const neighbors = getRecordNeighbors({ ids: rows.map(rowKey), activeId: open.key, offset: (data?.pageIndex ?? 0) * (data?.size ?? page.size), total: data?.total ?? null })
  const filters = filterText(conditions.filters, filterFields, locale)
  // 集計の時刻は、期間が集計の時刻の日付まで続く場合だけ示す
  // 再取得の間は、200ms 後から表示中の結果の時刻を示さない（表示中の結果の条件は、領域の「更新中」で示す）。
  // 200ms までは、再取得の前に示した時刻を示す（「更新中」と同じ遅れ。短い再取得で、時刻の文を消して戻さない。v0.1.2）。
  // 製品は再取得の間に前の結果の時刻を渡さない場合があるため、再取得の前に受け取った時刻を覚えておく
  const refreshing = result.status === "refreshing"
  const [lastFreshness, setLastFreshness] = React.useState(freshness)
  if (!refreshing && lastFreshness !== freshness) setLastFreshness(freshness)
  const hideTime = useDelayedFlag(refreshing, 200)
  // 最初の結果が届く前（と、最初の取得に失敗した後）と再取得の間に、集計の時刻の文の場所を確保する。最初の読み込みの間は同じ大きさの Skeleton、
  // 再取得の間は文を見せずに場所だけを残す（結果が届くと、新しい時刻の文が同じ場所に戻る）。
  // 失敗の後は、結果の時刻がないことを文で示す（「集計の時刻：未取得」。結果の時刻として読まれない語。v0.1.2）
  const pendingTime = (!data || refreshing) && context ? shownFreshness(conditions.range, pendingFreshness(conditions.range, context)) : null
  const heldTime = refreshing && !hideTime && pendingTime ? shownFreshness(conditions.range, lastFreshness) : null
  const time = refreshing ? heldTime : shownFreshness(conditions.range, freshness)
  // 区分の名前は、内訳の結果の値（担当者の氏名を含む）のため、権限を確認できない間は示さない
  const memberNames = accessUnverified ? (en ? "(access not verified)" : "（権限を確認できていません）") : conditions.member?.labels.join(en ? ", " : "、")
  const member = conditions.member ? `${conditions.member.dimensionLabel} ${memberNames}` : null


  // 閉じた後のフォーカス：開いた行のボタン。行がない場合（条件や検索に一致しなくなった、URL から開いた）は、表の見出し。
  // 権限を確認できず、表の見出しもない間は、ページの見出し（body に残さない）
  const lastOpen = React.useRef<string | null>(null)
  React.useLayoutEffect(() => {
    if (open.key !== null) lastOpen.current = open.key
  }, [open.key])
  // 開いている明細の内容が外れたとき（認可の再確認、取得の失敗）、その中にあったフォーカスを、Sheet の見出しへ移す
  // （body に残さない。利用者が Sheet の外へ移したフォーカスは動かさない）
  const sheetTitle = React.useRef<HTMLHeadingElement>(null)
  const hasRow = openRow !== null
  React.useEffect(() => {
    if (hasRow || open.key === null) return
    const active = document.activeElement
    if (active && active !== document.body && active.isConnected) return
    sheetTitle.current?.focus()
  }, [hasRow, open.key])
  const clearSearch = () => {
    search.onChange("")
    requestAnimationFrame(() => root.current?.querySelector<HTMLInputElement>('[data-slot="drill-search"] input')?.focus())
  }
  const finalFocus = () => {
    const key = lastOpen.current
    const row = key ? root.current?.querySelector<HTMLElement>(`[data-drill-origin="row:${CSS.escape(key)}"]`) : null
    if (row ?? tableTitle.current) return row ?? tableTitle.current
    const heading = root.current?.querySelector<HTMLElement>("h1")
    if (heading && !heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1")
    return heading ?? true
  }

  return (
    <PageLayout width="wide" data-testid="drill-down-detail">
      <RecheckReturn
        unverified={Boolean(accessUnverified)}
        checking={accessChecking}
        hidden={Boolean(accessUnverified) || accessChecking || result.status === "loading"}
        conditions={JSON.stringify([metric.id, conditions.range, conditions.filters, search.value, sort.key, sort.desc, page.index, page.size])}
        root={root}
        scrollElement={scrollElement}
      />
      <div ref={root} className="flex min-w-0 flex-col gap-8">
        <PageHeader>
          {back && (
            <div className="basis-full">
              <Breadcrumb>
                <BreadcrumbList>
                  <BreadcrumbItem>
                    <BreadcrumbLink href={back.href} onClick={back.onClick} data-testid="drill-back">
                      {back.label}
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    <BreadcrumbPage>{en ? `${metric.label} details` : `${metric.label}の明細`}</BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
            </div>
          )}
          <PageHeaderContent>
            <div className="flex items-center gap-1">
              <PageHeaderTitle>{en ? `${metric.label} details` : `${metric.label}の明細`}</PageHeaderTitle>
              <MetricDefinition label={metric.label} locale={locale}>
                <p>{metric.definition}{en ? "." : "。"}</p>
              </MetricDefinition>
            </div>
            {/* 条件の文と集計の時刻の文。集計の時刻の文は、読み込み中に Skeleton で場所を確保するため、説明（p）の外の段落にする */}
            <div className="flex flex-col gap-1" data-testid="drill-conditions">
              <PageHeaderDescription className="flex flex-wrap gap-x-4 gap-y-1">
                <span className="tabular-nums">{en ? "Period: " : "期間："}{rangeText(conditions.range, locale)}</span>
                {/* 分析の画面の絞り込みと、内訳で選んだ区分を分けて示す */}
                {filters && <span>{en ? `Filters (${filters})` : `絞り込み（${filters}）`}</span>}
                {member && <span className="font-medium text-foreground">{en ? "Selected segment: " : "選んだ区分："}{member}</span>}
              </PageHeaderDescription>
              {/* 1 行が何にあたるかは、一覧の見出し（「顧客の一覧」）で分かるため、見出しの下では繰り返さない */}
              {time ? (
                <FreshnessText time={time} locale={locale} />
              ) : pendingTime && refreshing ? (
                <div aria-hidden="true" className="invisible w-fit max-w-full" data-testid="drill-freshness-refreshing">
                  <FreshnessText time={pendingTime} locale={locale} />
                </div>
              ) : pendingTime && result.status === "error" ? (
                // 見えない時刻の文と同じ格子に重ね、場所の大きさを最初の読み込みの間と同じに保つ（下の検索欄を動かさない）
                <div className="grid w-fit max-w-full" data-testid="drill-freshness-failed">
                  <div aria-hidden="true" className="invisible col-start-1 row-start-1 min-w-0">
                    <FreshnessText time={pendingTime} locale={locale} />
                  </div>
                  <p className="col-start-1 row-start-1 min-w-0 text-caption text-muted-foreground">{en ? "Data time: not loaded" : "集計の時刻：未取得"}</p>
                </div>
              ) : pendingTime ? (
                <Skeleton className="w-fit max-w-full rounded-sm" data-testid="drill-freshness-pending">
                  <FreshnessText time={pendingTime} locale={locale} />
                </Skeleton>
              ) : null}
            </div>
          </PageHeaderContent>
        </PageHeader>

        {notice}
        {/* 検索欄は、明細の領域の外に置く（取得の失敗、認可の再確認の間も、入力とフォーカスを失わない）。対象がない場合は置かない */}
        {!data?.conflict && (
          <div role="search" aria-label={en ? "Search details" : "明細の検索"} className="max-w-xl" data-slot="drill-search">
            <DataTableSearch value={search.value} onValueChange={search.onChange} label={search.label} placeholder={search.placeholder} data-testid="drill-search" />
          </div>
        )}
        {accessUnverified ? (
          <AccessUnverified {...accessUnverified} locale={locale} />
        ) : (
          <AnalysisRegion
            title={<span ref={tableTitle} tabIndex={-1} className="outline-none">{en ? `${sentenceStart(metric.detailUnit)} list` : `${metric.detailUnit}の一覧`}</span>}
            status={result.status}
            staleLabel={result.staleLabel}
            stalePrefix={en ? "Showing: " : undefined}
            refreshLabel={en ? "Refreshing" : undefined}
            refreshFailedLabel={en ? "Not updated" : undefined}
            retryLabel={en ? "Try again" : undefined}
            error={regionError(result, en ? "Could not load details" : "明細を取得できませんでした", locale)}
            data-testid="drill-results"
          >
            <div className="flex min-w-0 flex-col gap-4">
              {data?.conflict ? (
                <DataRegionError variant="warning" title={en ? "The selected segment does not overlap the analysis filters" : "選んだ区分は、分析の絞り込みと重なりません"} description={en ? "No details match. Change the filters or segment on the analysis page." : "対象がないため、明細はありません。分析の画面で、絞り込みか区分を選び直してください。"} data-testid="drill-conflict" />
              ) : (
                data && (
                  <>
                    <Population metric={metric} data={data} range={conditions.range} locale={locale} />
                    <DetailTable
                      rows={rows}
                      columns={columns}
                      rowKey={rowKey}
                      caption={en ? `${metric.label} details` : `${metric.label}の明細`}
                      status={result.status === "refreshing" ? "refreshing" : "ready"}
                      onOpen={(r) => open.onOpen(rowKey(r))}
                      openLabel={(r) => en ? `Open ${rowName(r)} details` : `${rowName(r)}の詳細を開く`}
                      activeKey={open.key}
                      sort={sort}
                      // 表示中の結果の件数とページ（要求した件数と混ぜない）
                      page={{ index: data.pageIndex, size: data.size, total: data.total, sizeOptions: page.sizeOptions, onChange: page.onChange }}
                      filtered={data.search !== ""}
                      empty={en ? "No details available for these conditions" : "この条件で表示できる明細はありません"}
                      noResults={en ? `No details match “${data.search}”` : `「${data.search}」に一致する明細はありません`}
                      locale={locale}
                      noResultsAction={
                        <Button variant="outline" size="sm" onClick={clearSearch}>
                          {en ? "Clear search" : "検索をクリア"}
                        </Button>
                      }
                      testId="drill-table"
                    />
                  </>
                )
              )}
            </div>
          </AnalysisRegion>
        )}
      </div>

      {/* 開いている明細は、取得の間（認可の再確認を含む）も開いたままにする（閉じて開き直すと、フォーカスが移る） */}
      <Sheet mode="view" open={open.key !== null} onOpenChange={(o) => !o && open.onClose()}>
        <SheetContent size="default" finalFocus={finalFocus} data-testid="drill-sheet">
          <SheetHeader>
            <SheetTitle ref={sheetTitle} tabIndex={-1} className="outline-none">
              {openRow ? rowName(openRow) : data ? en ? "Detail not found" : "明細が見つかりません" : result.status === "error" ? en ? "Could not display detail" : "明細を表示できません" : en ? "Loading" : "読み込み中"}
            </SheetTitle>
            <SheetDescription>{openRow && neighbors.position !== null ? en ? `${metric.label} detail ${neighbors.position} of ${neighbors.total ?? rows.length}` : `${metric.label}の明細の ${neighbors.position} / ${neighbors.total ?? rows.length} 件目` : en ? `${metric.label} details` : `${metric.label}の明細`}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            {openRow ? (
              renderDetail(openRow, leaveFromSheet(rowKey(openRow)))
            ) : !data && result.status === "error" ? (
              // 取得の失敗と、権限を確認できない場合：理由を示す（読み込み中と示し続けない。再試行は、明細の領域にある）
              <p className="text-ui text-muted-foreground" data-testid="drill-sheet-unavailable">
                {result.failure?.title ?? (en ? "Could not load details" : "明細を取得できませんでした")}
              </p>
            ) : !data ? (
              <LoadingReveal loading data-testid="drill-sheet-loading">
                <div className="flex flex-col gap-3" aria-hidden="true">
                  {Array.from({ length: 5 }, (_, i) => (
                    <Skeleton key={i} className="h-4 w-2/3" />
                  ))}
                </div>
              </LoadingReveal>
            ) : (
              <p className="text-ui text-muted-foreground" data-testid="drill-sheet-missing">
                {en ? "This detail is not in the current results. It may no longer match the filters or search, or may have been deleted." : "この明細は、表示中の結果にありません。条件や検索に一致しなくなったか、削除された可能性があります。"}
              </p>
            )}
          </SheetBody>
          {openRow && (
            <SheetFooter className="justify-start gap-2">
              <Button variant="outline" size="sm" disabled={!neighbors.previousId} onClick={() => neighbors.previousId && open.onOpen(neighbors.previousId)}>
                {en ? "Previous detail" : "前の明細"}
              </Button>
              <Button variant="outline" size="sm" disabled={!neighbors.nextId} onClick={() => neighbors.nextId && open.onOpen(neighbors.nextId)}>
                {en ? "Next detail" : "次の明細"}
              </Button>
            </SheetFooter>
          )}
        </SheetContent>
      </Sheet>
    </PageLayout>
  )
}

/**
 * 明細の件数と、指標の母集団の違い。
 * 期間の合計の指標では、明細が期間に該当するものであることを、ヘッダーの期間と一覧の見出しで示すため、繰り返さない。
 * 件数の指標（通貨でも率でもない数）の値は、件数と異なる場合（検索で絞った、件数と値が一致しない）だけ示す（同じ場合は、件数と同じ値を文で繰り返さない）。
 * 金額などの合計の指標は、値が件数と同じ数でも示す（件数から値は分からない）。
 * 率（分子にあたるもの）と時点（期間の最終日に該当するもの）は、明細の範囲が期間と異なるため示す。
 */
function Population<R>({ metric, data, range, locale = "ja" }: { metric: AnalyticsMetricSpec; data: DrillDownResult<R>; range: { from: string; to: string }; locale?: "ja" | "en" }) {
  const en = locale === "en"
  const value = fmt(data.value, metric.format)
  const explanation =
    en ? metric.kind === "ratio" ? `${metric.label} is ${value}${metric.baseLabel ? ` (base: ${metric.baseLabel} ${fmt(data.base, metric.baseFormat ?? {})})` : ""}. Details represent the ${metric.detailUnit}s in the numerator.` : metric.kind === "point" ? `${metric.label} is ${value} on the final day of the period (${dateText(range.to, locale)}). Details represent matching ${metric.detailUnit}s on that day.` : `${metric.label}: ${value}.` :
    metric.kind === "ratio"
      ? `${metric.label}は ${value}${metric.baseLabel ? `（分母：${metric.baseLabel} ${fmt(data.base, metric.baseFormat ?? {})}）` : ""}。明細は、率の分子にあたる${metric.detailUnit}です。`
      : metric.kind === "point"
        ? `${metric.label}は、期間の最終日（${dateText(range.to)}）の値 ${value}です。明細は、その日に該当する${metric.detailUnit}です。`
        : `${metric.label}は ${value}です。`
  const countMetric = metric.format.style === undefined || metric.format.style === "number"
  const showExplanation = metric.kind !== "cumulative" || !countMetric || Boolean(data.search) || data.value !== data.total
  return (
    <div className="flex flex-col gap-1" data-testid="drill-population">
      <p className="text-body">
        {/* 検索とページ送りの後に、件数を読み上げる */}
        <span className="font-semibold tabular-nums" aria-live="polite" data-testid="drill-count">
          {en ? `${data.total.toLocaleString("en-US")} results` : `${data.total.toLocaleString("ja-JP")}件`}
        </span>
        {data.search && <span className="text-muted-foreground">{en ? ` (matching “${data.search}”)` : `（「${data.search}」に一致した明細）`}</span>}
      </p>
      {showExplanation && <p className="text-ui text-muted-foreground" data-testid="drill-explanation">{explanation}</p>}
      {data.hiddenCount !== null && data.hiddenCount > 0 && (
        <p className="text-ui text-muted-foreground" data-testid="drill-hidden">
          {en ? `${data.hiddenCount.toLocaleString("en-US")} more items are hidden because you lack access. They are included in the aggregate but not shown in details.` : `ほかに、閲覧の権限がない ${data.hiddenCount.toLocaleString("ja-JP")}件があります。集計の値には含まれますが、明細には表示しません。`}
        </p>
      )}
      {data.hiddenCount === null && (
        <p className="text-ui text-muted-foreground" data-testid="drill-concealed">
          {en ? "Only details you can view are shown. The count may differ from the aggregate." : "閲覧の権限がある明細だけを表示しています。集計の値と件数が一致しない場合があります。"}
        </p>
      )}
    </div>
  )
}

/** 集計の時刻の文（「… 時点の集計」）。見出しの説明（PageHeaderDescription）と同じ色と幅 */
function FreshnessText({ time, locale = "ja" }: { time: Freshness; locale?: "ja" | "en" }) {
  return (
    <p className="max-w-[40rem] text-caption text-muted-foreground tabular-nums">
      {locale === "en" ? `Data as of ${instantText(time.asOf, time.timeZone, locale)}` : `${instantText(time.asOf, time.timeZone)} 時点の集計`}
    </p>
  )
}

export { DrillDownDetail }

export type { DrillDownDetailProps, DrillDownResult }
