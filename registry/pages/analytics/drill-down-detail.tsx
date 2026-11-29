"use client"

import * as React from "react"
import { Search } from "lucide-react"

import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PaginationControls } from "@/components/ui/pagination"
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { DataRegionError } from "@/patterns/data-states"
import { AnalysisRegion } from "@/patterns/analysis-region"
import type { AnalysisPosition } from "@/patterns/drill-down"
import { getRecordNeighbors } from "@/patterns/list-detail"
import { MetricDefinition } from "@/patterns/metric"
import { PageHeader, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"

import {
  DetailTable,
  dateText,
  filterText,
  fmt,
  instantText,
  rangeText,
  regionError,
  useLeaveLink,
  usePageRestore,
  type AnalyticsFilterField,
  type AnalyticsFilterValues,
  type AnalyticsMetricSpec,
  type DetailColumn,
  type Freshness,
  type LinkProps,
  type RegionState,
} from "./analytics-parts"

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
}

type DrillDownDetailProps<R, S extends string, F extends AnalyticsFilterValues> = {
  metric: AnalyticsMetricSpec
  /** 実際に集計した期間と条件（引き継いだ値）。member は選んだ内訳の区分（「その他」は、含まれる区分をすべて示す） */
  conditions: { range: { from: string; to: string }; filters: F; member: { dimensionLabel: string; labels: string[] } | null }
  filterFields: readonly AnalyticsFilterField<keyof F & string>[]
  freshness: Freshness | null
  /** 条件についての注意（期間に、集計できる範囲の外の日が含まれるなど）。明細の前に示す */
  notice?: React.ReactNode
  /** 元の分析の画面（Breadcrumb の 1 つ上）。製品が、履歴に戻り先がある場合は戻る操作にする */
  back: (LinkProps & { label: string }) | null
  result: RegionState<DrillDownResult<R>>
  columns: readonly DetailColumn<R, S>[]
  rowKey: (row: R) => string
  rowName: (row: R) => string
  search: { value: string; onChange: (value: string) => void }
  sort: { key: S | null; desc: boolean; onChange: (key: S | null, desc: boolean) => void }
  page: { index: number; size: number; onChange: (index: number) => void; onSizeChange: (size: number, index: number) => void }
  /** 開いている明細（簡易の詳細）。製品が URL などに保持する */
  open: { key: string | null; onOpen: (key: string) => void; onClose: () => void }
  /** 簡易の詳細の内容と、業務の画面への移動（顧客の詳細、編集）。移動の直前に leave を通す */
  renderDetail: (row: R, leave: (link: LinkProps) => LinkProps) => React.ReactNode
  restore?: AnalysisPosition | null
  onRestored?: () => void
  onLeave?: (position: AnalysisPosition) => void
  scrollElement?: () => HTMLElement | null
}

function DrillDownDetail<R, S extends string, F extends AnalyticsFilterValues>({
  metric,
  conditions,
  filterFields,
  freshness,
  notice,
  back,
  result,
  columns,
  rowKey,
  rowName,
  search,
  sort,
  page,
  open,
  renderDetail,
  restore,
  onRestored,
  onLeave,
  scrollElement,
}: DrillDownDetailProps<R, S, F>) {
  const root = React.useRef<HTMLDivElement>(null)
  const tableTitle = React.useRef<HTMLHeadingElement>(null)
  const leaveLink = useLeaveLink({ root, onLeave, scrollElement })
  usePageRestore({ restore, ready: result.status === "ready" || result.status === "error", root, scrollElement, onRestored })

  // 簡易の詳細から業務の画面へ進む場合は、操作元を表の行のボタンにする（戻ったときに、その行へフォーカスを戻す）
  const leaveFromSheet = (key: string) => (link: LinkProps): LinkProps => leaveLink(link, () => root.current?.querySelector(`[data-drill-origin="row:${CSS.escape(key)}"]`) ?? null)


  const data = result.data
  const rows = data?.rows ?? []
  const openRow = open.key ? (rows.find((r) => rowKey(r) === open.key) ?? null) : null
  const neighbors = getRecordNeighbors({ ids: rows.map(rowKey), activeId: open.key, offset: (data?.pageIndex ?? 0) * page.size, total: data?.total ?? null })
  const filters = filterText(conditions.filters, filterFields)
  const member = conditions.member ? `${conditions.member.dimensionLabel}：${conditions.member.labels.join("、")}` : null

  const [draft, setDraft] = React.useState(search.value)
  const [seen, setSeen] = React.useState(search.value)
  if (seen !== search.value) {
    setSeen(search.value)
    setDraft(search.value)
  }
  const searchId = React.useId()

  // 閉じた後のフォーカス：開いた行のボタン。行がない場合（条件や検索に一致しなくなった、URL から開いた）は、表の見出し
  const lastOpen = React.useRef<string | null>(null)
  React.useLayoutEffect(() => {
    if (open.key !== null) lastOpen.current = open.key
  }, [open.key])
  const finalFocus = () => {
    const key = lastOpen.current
    const row = key ? root.current?.querySelector<HTMLElement>(`[data-drill-origin="row:${CSS.escape(key)}"]`) : null
    return row ?? tableTitle.current ?? true
  }


  return (
    <PageLayout width="wide" data-testid="drill-down-detail">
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
                    <BreadcrumbPage>{metric.label}の明細</BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
            </div>
          )}
          <PageHeaderContent>
            <div className="flex items-center gap-1">
              <PageHeaderTitle>{metric.label}の明細</PageHeaderTitle>
              <MetricDefinition label={metric.label}>
                <p>{metric.definition}。</p>
              </MetricDefinition>
            </div>
            <PageHeaderDescription className="flex flex-col gap-1" data-testid="drill-conditions">
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                <span className="tabular-nums">期間：{rangeText(conditions.range)}</span>
                <span>{filters ?? "絞り込みなし"}</span>
                {member && <span className="font-medium text-foreground">{member}</span>}
              </span>
              <span className="flex flex-wrap gap-x-4 gap-y-1 text-caption">
                <span>1 行は 1 つの{metric.detailUnit}</span>
                {freshness && <span className="tabular-nums">{`${instantText(freshness.asOf, freshness.timeZone)} 時点の集計`}</span>}
              </span>
            </PageHeaderDescription>
          </PageHeaderContent>
        </PageHeader>

        {notice}
        <AnalysisRegion
          title={<span ref={tableTitle} tabIndex={-1} className="outline-none">{metric.detailUnit}の一覧</span>}
          status={result.status}
          staleLabel={result.staleLabel}
          error={regionError(result, "明細を取得できませんでした")}
          data-testid="drill-results"
        >
          {data?.conflict ? (
            <DataRegionError
              variant="warning"
              title="選んだ区分は、分析の条件と重なりません"
              description="対象がないため、明細はありません。条件を外して、すべての明細を表示することはしません。分析の画面で、条件か区分を選び直してください。"
              data-testid="drill-conflict"
            />
          ) : (
            data && (
              <div className="flex min-w-0 flex-col gap-4">
                <Population metric={metric} data={data} range={conditions.range} searching={search.value !== ""} />
                <form
                  role="search"
                  className="flex max-w-xl flex-wrap items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    search.onChange(draft.trim())
                  }}
                >
                  <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-1">
                    <label htmlFor={searchId} className="text-caption text-muted-foreground">
                      会社名で検索
                    </label>
                    <Input id={searchId} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="会社名" data-testid="drill-search" />
                  </div>
                  <Button type="submit" variant="secondary" className="h-control">
                    <Search aria-hidden="true" />
                    検索
                  </Button>
                  {search.value && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-control"
                      onClick={() => {
                        setDraft("")
                        search.onChange("")
                      }}
                    >
                      検索を解除
                    </Button>
                  )}
                </form>
                {rows.length === 0 ? (
                  <p className="text-ui text-muted-foreground" data-testid="drill-empty">
                    {search.value ? `「${search.value}」に一致する明細はありません。` : "この条件で表示できる明細はありません。"}
                  </p>
                ) : (
                  <>
                    <DetailTable
                      rows={rows}
                      columns={columns}
                      rowKey={rowKey}
                      caption={`${metric.label}の明細`}
                      onOpen={(r) => open.onOpen(rowKey(r))}
                      openLabel={(r) => `${rowName(r)}の詳細を開く`}
                      activeKey={open.key}
                      sort={sort}
                      testId="drill-table"
                    />
                    <PaginationControls
                      page={data.pageIndex + 1}
                      pageSize={page.size}
                      totalCount={data.total}
                      onPageChange={(p) => page.onChange(p - 1)}
                      onPageSizeChange={(size, p) => page.onSizeChange(size, p - 1)}
                      pageSizeOptions={[25, 50, 100]}
                      disabled={result.status !== "ready"}
                    />
                  </>
                )}
              </div>
            )
          )}
        </AnalysisRegion>
      </div>

      <Sheet mode="view" open={open.key !== null && data !== undefined} onOpenChange={(o) => !o && open.onClose()}>
        <SheetContent size="default" finalFocus={finalFocus} data-testid="drill-sheet">
          <SheetHeader>
            <SheetTitle>{openRow ? rowName(openRow) : "明細が見つかりません"}</SheetTitle>
            <SheetDescription>{openRow && neighbors.position !== null ? `${metric.label}の明細の ${neighbors.position} / ${neighbors.total ?? rows.length} 件目` : `${metric.label}の明細`}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            {openRow ? (
              renderDetail(openRow, leaveFromSheet(rowKey(openRow)))
            ) : (
              <p className="text-ui text-muted-foreground" data-testid="drill-sheet-missing">
                この明細は、表示中の結果にありません。条件や検索に一致しなくなったか、削除された可能性があります。
              </p>
            )}
          </SheetBody>
          {openRow && (
            <SheetFooter className="justify-start gap-2">
              <Button variant="outline" size="sm" disabled={!neighbors.previousId} onClick={() => neighbors.previousId && open.onOpen(neighbors.previousId)}>
                前の明細
              </Button>
              <Button variant="outline" size="sm" disabled={!neighbors.nextId} onClick={() => neighbors.nextId && open.onOpen(neighbors.nextId)}>
                次の明細
              </Button>
            </SheetFooter>
          )}
        </SheetContent>
      </Sheet>
    </PageLayout>
  )
}

/** 明細の件数と、指標の母集団の違い */
function Population<R>({ metric, data, range, searching }: { metric: AnalyticsMetricSpec; data: DrillDownResult<R>; range: { from: string; to: string }; searching: boolean }) {
  const value = fmt(data.value, metric.format)
  const explanation =
    metric.kind === "ratio"
      ? `${metric.label}は ${value}${metric.baseLabel ? `（分母：${metric.baseLabel} ${fmt(data.base, metric.baseFormat ?? {})}）` : ""}。明細は、率の分子にあたる${metric.detailUnit}です。`
      : metric.kind === "point"
        ? `${metric.label}は、期間の最終日（${dateText(range.to)}）の値 ${value}です。明細は、その日に該当する${metric.detailUnit}です。`
        : `${metric.label}は ${value}です。明細は、期間に該当する${metric.detailUnit}です。`
  return (
    <div className="flex flex-col gap-1" data-testid="drill-population">
      <p className="text-body">
        <span className="font-semibold tabular-nums" data-testid="drill-count">
          {data.total.toLocaleString("ja-JP")}件
        </span>
        {searching && <span className="text-muted-foreground">（検索に一致した明細）</span>}
      </p>
      <p className="text-ui text-muted-foreground">{explanation}</p>
      {data.hiddenCount !== null && data.hiddenCount > 0 && (
        <p className="text-ui text-muted-foreground" data-testid="drill-hidden">
          {`ほかに、閲覧の権限がない ${data.hiddenCount.toLocaleString("ja-JP")}件があります。集計の値には含まれますが、明細には表示しません。`}
        </p>
      )}
      {data.hiddenCount === null && (
        <p className="text-ui text-muted-foreground" data-testid="drill-concealed">
          閲覧の権限がある明細だけを表示しています。集計の値と件数が一致しない場合があります。
        </p>
      )}
    </div>
  )
}

export { DrillDownDetail }
export type { DrillDownDetailProps, DrillDownResult }
