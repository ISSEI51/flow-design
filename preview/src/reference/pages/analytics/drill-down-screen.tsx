import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { DrillDownLink, type AnalysisPosition } from "@/patterns/drill-down"
import { useBrowseData } from "@/patterns/browse-data"
import { DataRegionError } from "@/patterns/data-states"
import { DrillDownDetail, type DrillDownResult } from "@/pages/analytics/drill-down-detail"
import { TableNoValue } from "@/components/ui/table"
import { conditionsLabel, dateText, fmt, rangeText, type LinkProps } from "@/pages/analytics/analytics-format"

import { destination, metricCatalog, planName, referencePlans, regionLabels, termLabels, type ContractTerm, type MetricDetailPage, type PlanId, type Region, type RequestScope } from "../.."
import { getContentScrollElement, type ReferencePageContext } from "../../adapter"
import { accessUnverifiedOf, AnalyticsGate, can, staticRegion, toRegion, type AnalyticsAccess, type AnalyticsBase, type Verifying } from "./analytics-base"
import { dimensionsFor, filterFields, filtersFromDrill, metricSpec, planLabel, regionLabel } from "./analytics-data"
import { detailColumnsFor, hasAmount, type DetailSortKey } from "./detail-columns"

// Drill-down Detail の個別のプレビューの画面（プレビュー専用）。
// - 明細の条件（指標、期間、絞り込み、選んだ区分）は route の条件のまま、模擬のサーバーに渡す（不正な条件は 422 で拒否される）
// - 並び順、ページ、開いている明細は route の条件（replaceParams）。検索語は URL に入れず、履歴の項目の記録（router.records）に持つ
// - 顧客の詳細と編集（Data Management）へ進む前に、開いている明細を閉じ、位置と検索語を記録する。戻ったとき（pop）だけ復元する
// - 元の分析へは router.back（アプリの中から開いた場合は履歴を戻り、条件と位置を復元する。直接開いた場合は、同じ条件の分析の画面）

type Row = MetricDetailPage["rows"][number]
type Record_ = { position: AnalysisPosition | null; search: string }
const RECORD = "analytics-drill-down"
const sourceTitles = { "analytics.overview": "解約の分析", "analytics.comparison": "期間の比較", "dashboard.strategic": "事業の状況" } as const

export function DrillDownScreen({ params, backend, router, scope, locale = "ja" }: ReferencePageContext<"analytics.drill-down"> & { scope: RequestScope; locale?: "ja" | "en" }) {
  const title = locale === "en" ? `${metricSpec(params.metric, locale).label} details` : `${metricCatalog[params.metric].label}の明細`
  // 元の分析へ戻るリンクは、route の条件だけで決まる。読み込み中と失敗の表示にも、内容と同じ位置に置く（AnalyticsGate の breadcrumb）
  const back = drillBack(params, router, locale)
  return (
    <AnalyticsGate
      backend={backend}
      scope={scope}
      title={title}
      permissions={["analytics.view", "customers.view"]}
      forbiddenTitle={locale === "en" ? "You cannot view these details" : "明細を表示する権限がありません"}
      breadcrumb={<BackBreadcrumb back={back} title={title} />}
      locale={locale}
    >
      {(gate) => <DrillDownLoaded {...gate} params={params} backend={backend} router={router} scope={scope} locale={locale} back={back} />}
    </AnalyticsGate>
  )
}

type Back = { label: string; href: string; onClick: (e: React.MouseEvent<HTMLAnchorElement>) => void }

// 元の分析の画面：アプリの中から開いた場合は履歴を戻る。直接開いた場合は、同じ期間（固定の日付）と条件の画面へ移る
function drillBack(params: ReferencePageContext<"analytics.drill-down">["params"], router: ReferencePageContext<"analytics.drill-down">["router"], locale: "ja" | "en"): Back {
  const filters = filtersFromDrill(params)
  const source = params.source ?? "analytics.overview"
  const fallback =
    source === "dashboard.strategic"
      ? destination("dashboard.strategic", { from: params.from, to: params.to, ...pick(filters), metric: params.metric })
      : destination(source, { from: params.from, to: params.to, ...pick(filters), metric: params.metric, ...(params.dimension ? { dimension: params.dimension } : {}) })
  return {
    label: locale === "en" ? ({ "analytics.overview": "Churn analysis", "analytics.comparison": "Period comparison", "dashboard.strategic": "Business overview" } as const)[source] : sourceTitles[source],
    href: router.href(fallback),
    onClick: (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      router.back(fallback)
    },
  }
}

/** 内容の表示以外の Breadcrumb。DrillDownDetail（registry/pages/analytics/drill-down-detail.tsx）の Breadcrumb と同じ構造と文 */
function BackBreadcrumb({ back, title }: { back: Back; title: string }) {
  return (
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink href={back.href} onClick={back.onClick} data-testid="drill-back">
            {back.label}
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>{title}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}

function DrillDownLoaded({
  params,
  backend,
  router,
  scope,
  base,
  access,
  scopeKey,
  dataScope,
  verifying,
  locale,
  back,
}: Pick<ReferencePageContext<"analytics.drill-down">, "params" | "backend" | "router"> & { scope: RequestScope; base: AnalyticsBase; access: AnalyticsAccess; scopeKey: string; dataScope: string; verifying: Verifying; locale: "ja" | "en"; back: Back }) {
  const en = locale === "en"
  const [record] = useState(() => (router.entry.arrival === "pop" ? router.records.read<Record_>(RECORD, scopeKey) : null))
  // 検索：入力の値（searchInput）と、取得に使う値（search）を分ける。入力が 300ms 止まったら適用する（search-and-filter.md）
  const [searchInput, setSearchInput] = useState(record?.search ?? "")
  const [search, setSearch] = useState(record?.search ?? "")
  // 待ち時間の後に使う条件は、その時点の最新の値にする（入力から適用までの間に、利用者が変えた並べ替え、ページ、開いている明細を
  // 入力した時点の条件で上書きしない）
  const latestParams = useRef(params)
  useLayoutEffect(() => {
    latestParams.current = params
  })
  useEffect(() => {
    if (searchInput === search) return
    const timer = setTimeout(() => {
      setSearch(searchInput)
      const current = latestParams.current
      if (current.page) router.replaceParams(destination("analytics.drill-down", { ...current, page: undefined }))
    }, 300)
    return () => clearTimeout(timer)
    // 入力の値が変わったときだけ、待ち時間を数え直す（取得の状態の変化などの描画では数え直さない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput, search])
  const fields = useMemo(() => filterFields(base.choices, verifying, locale), [base.choices, verifying, locale])
  const columns = useMemo(() => detailColumnsFor(params.metric, locale), [params.metric, locale])
  const spec = metricSpec(params.metric, locale)
  const filters = filtersFromDrill(params)
  const range = { from: params.from, to: params.to }
  const member = params.dimension && params.members?.length ? { dimension: params.dimension, keys: params.members } : null
  // 区分の名前（dimension）と区分の値（members）の片方だけがある URL は、不正な条件として扱う（区分なしの全件にしない）
  const memberBroken = Boolean(params.dimension) !== Boolean(params.members?.length)
  const size = params.size ?? 25
  const sortKey: DetailSortKey | null = params.sort ?? null
  const desc = params.desc ?? false
  const replace = (patch: Partial<typeof params>) => router.replaceParams(destination("analytics.drill-down", { ...params, ...patch }))

  const key = JSON.stringify([params.metric, range, filters, member, search, sortKey, desc, params.page ?? 0, size, base.context.dataVersion])
  const result = useBrowseData<string, DrillDownResult<Row> & { asOf: number; filters: typeof filters }>({
    query: key,
    scopeKey: dataScope,
    enabled: !memberBroken,
    fetcher: async (_k, { signal }) => {
      const res = await backend.api.analytics.details(
        scope,
        { metric: params.metric, range, filters, ...(member ? { member } : {}), search, sort: sortKey ? { key: sortKey, desc } : null, page: { index: params.page ?? 0, size } },
        { signal }
      )
      return { rows: res.rows, total: res.total, pageIndex: res.pageIndex, hiddenCount: res.hiddenCount, value: res.value, base: res.base, conflict: res.conflict, asOf: res.meta.asOf, search, size, filters }
    },
  })

  // 選んだ区分の名前（「その他」から進んだ場合は、含まれる区分をすべて示す）
  const memberLabel = (k: string) => {
    if (!member) return k
    if (member.dimension === "plan") return referencePlans.some((p) => p.id === k) ? en ? planLabel(k as PlanId, locale) : planName(k as PlanId) : k
    if (member.dimension === "term") return en ? ({ monthly: "Monthly", annual: "1 year", "multi-year": "3 years" } as Record<string, string>)[k] ?? k : termLabels[k as ContractTerm] ?? k
    if (member.dimension === "region") return en ? regionLabel(k as Region, locale) : regionLabels[k as Region] ?? k
    return base.choices.owners.find((o) => o.value === k)?.label ?? k
  }

  const today = base.context.today
  const outside = range.from < base.context.dataStart || range.to > today
  const canEdit = can(access, ["customers.edit"])
  const data = result.data

  // 業務の画面へ進むリンク：開いている明細を閉じてから移る（戻ったときに、表の行へフォーカスを戻す）
  const businessLink = (dest: Parameters<typeof router.linkProps>[0]): LinkProps => {
    const l = router.linkProps(dest)
    return {
      href: l.href,
      onClick: (e) => {
        if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) replace({ open: undefined })
        l.onClick(e)
      },
    }
  }

  return (
    <DrillDownDetail<Row, DetailSortKey, typeof filters>
      locale={locale}
      scrollElement={getContentScrollElement}
      metric={spec}
      // 認可を確認できていない間は、区分の名前（担当者の氏名を含む）を示さない
      conditions={{ range, filters, member: member ? { dimensionLabel: dimensionsFor(locale).find((d) => d.value === member.dimension)!.label, labels: verifying ? [verifying === "stale" ? en ? "(access not verified)" : "（権限を確認できていません）" : en ? "(verifying access)" : "（権限を確認しています）"] : member.keys.map(memberLabel) } : null }}
      filterFields={fields}
      freshness={!verifying && result.isCurrent && data ? { asOf: data.asOf, timeZone: base.context.timeZone } : null}
      // 期間が今日を含む場合に、最初の結果が届く前から集計の時刻の文の場所を確保する
      context={base.period}
      notice={
        outside ? (
          <DataRegionError
            variant="warning"
            title={en ? "The period includes dates outside the available data" : "期間に、集計できる範囲の外の日が含まれます"}
            description={en ? `Data is available for ${rangeText({ from: base.context.dataStart, to: today }, locale)}. Totals and rates outside this range show as no data, not zero.` : `集計できるのは ${rangeText({ from: base.context.dataStart, to: today })} です。範囲の外を含む期間の合計と率は「—」（データなし）と示し、0 として数えません。`}
            data-testid="drill-out-of-range"
          />
        ) : null
      }
      back={back}
      result={
        memberBroken
          ? staticRegion<DrillDownResult<Row>>({ kind: "error", failure: { title: en ? "Invalid conditions" : "条件が正しくないため、集計できません", description: en ? "The selected segment is incomplete. Open details again from the analysis page." : "選んだ区分の指定が不完全です。分析の画面から開き直してください。", retry: false, kind: "restricted" } })
          : // 表示中の結果の条件（取得に使った検索語）
            toRegion(result, en ? "Could not load details" : "明細を取得できませんでした", (d) => conditionsLabel(d ? { range, filters: d.filters } : undefined, fields, d?.search ? [en ? `Search: ${d.search}` : `検索：${d.search}`] : [], locale), verifying, locale)
      }
      columns={columns}
      rowKey={(r) => r.key}
      rowName={(r) => r.customerName}
      search={{ value: searchInput, onChange: setSearchInput, label: en ? "Search companies" : "会社名で検索", placeholder: en ? "Search companies" : "会社名で検索" }}
      sort={{ key: sortKey, desc, onChange: (k, d) => replace({ sort: k ?? undefined, desc: k ? d : undefined, page: undefined }) }}
      page={{ index: params.page ?? 0, size, sizeOptions: [25, 50, 100], onChange: (i, s) => replace({ page: i || undefined, size: s === 25 ? undefined : s }) }}
      open={{ key: params.open ?? null, onOpen: (k) => replace({ open: k }), onClose: () => replace({ open: undefined }) }}
      renderDetail={(row, leave) => {
        const detail = leave(businessLink(destination("data.detail", { customerId: row.customerId })))
        const edit = canEdit ? leave(businessLink(destination("data.edit", { customerId: row.customerId }))) : null
        return (
          <div className="flex flex-col gap-6">
            <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-3 text-ui" data-testid="drill-sheet-fields">
              <dt className="text-muted-foreground">{en ? "Plan" : "プラン"}</dt>
              <dd>{row.planId ? en ? planLabel(row.planId, locale) : planName(row.planId) : spec.detailUnit === (en ? "customer" : "顧客") ? en ? "Multiple contracts" : "複数の契約" : <TableNoValue label={en ? "No data" : "データなし"} />}</dd>
              <dt className="text-muted-foreground">{en ? "Contract term" : "契約期間"}</dt>
              <dd>{row.term ? en ? ({ monthly: "Monthly", annual: "1 year", "multi-year": "3 years" } as const)[row.term] : termLabels[row.term] : spec.detailUnit === (en ? "customer" : "顧客") ? en ? "Multiple contracts" : "複数の契約" : <TableNoValue label={en ? "No data" : "データなし"} />}</dd>
              <dt className="text-muted-foreground">{en ? "Region" : "地域"}</dt>
              <dd>{en ? regionLabel(row.region, locale) : regionLabels[row.region]}</dd>
              <dt className="text-muted-foreground">{en ? "Owner" : "担当者"}</dt>
              <dd>{row.ownerName ?? (en ? "Unassigned" : "未設定")}</dd>
              {hasAmount(params.metric) && (
                <>
                  <dt className="text-muted-foreground">{columns.find((c) => c.id === "amount")!.header}</dt>
                  <dd className="tabular-nums">{fmt(row.amount, en ? { style: "currency", currency: "JPY", locale: "en-US", notation: "standard" } : { style: "currency", unit: "円", notation: "standard" })}</dd>
                </>
              )}
              <dt className="text-muted-foreground">{columns.find((c) => c.id === "date")!.header}</dt>
              <dd className="tabular-nums">{row.date ? dateText(row.date, locale) : <TableNoValue label={en ? "No data" : "データなし"} />}</dd>
            </dl>
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              <DrillDownLink origin={`sheet-detail:${row.key}`} href={detail.href} onClick={detail.onClick} data-testid="drill-open-customer">
                {en ? "Open customer details" : "顧客の詳細を開く"}
              </DrillDownLink>
              {edit && (
                <DrillDownLink origin={`sheet-edit:${row.key}`} href={edit.href} onClick={edit.onClick} data-testid="drill-edit-customer">
                  {en ? "Edit customer" : "顧客を編集する"}
                </DrillDownLink>
              )}
            </div>
          </div>
        )
      }}
      accessUnverified={accessUnverifiedOf(access)}
      accessChecking={verifying === "pending"}
      restore={record?.position ?? null}
      onLeave={(position) => router.records.write<Record_>(RECORD, scopeKey, { position, search: searchInput })}
    />
  )
}

const pick = (f: ReturnType<typeof filtersFromDrill>) => ({
  ...(f.regions.length ? { regions: f.regions } : {}),
  ...(f.plans.length ? { plans: f.plans } : {}),
  ...(f.terms.length ? { terms: f.terms } : {}),
  ...(f.ownerIds.length ? { ownerIds: f.ownerIds } : {}),
})
