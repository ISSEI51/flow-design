import { useRef, type ReactNode, type RefObject } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { fromDateString } from "@/lib/date"
import { decideAccess, resolveContentAccess, useAccess, type AccessResult } from "@/patterns/access"
import type { PeriodContext } from "@/patterns/analysis-period"
import { AccessState } from "@/patterns/access-state"
import { useBrowseData } from "@/patterns/browse-data"
import { DataRegionError } from "@/patterns/data-states"
import { PageHeader, PageHeaderContent, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import type { RegionState } from "@/pages/analytics/analytics-format"

import { referenceDataScopeKey, referenceScopeKey, toPeriodContext, type AnalysisContext, type PermissionId, type ReferenceBackend, type ReferenceGrants, type RequestScope } from "../.."
import { useAccessSignal, useDataSignal, useMockNow } from "../../adapter"
import { ContextDisplayFocus, useReloadOnWorkspaceDay, type ContextDisplay } from "../context-refresh"
import { failureOf, type DimensionChoices } from "./analytics-data"

// Analytics の個別のプレビューの、3 つの画面が共有する接続（プレビュー専用）。
// 1. 認可（useAccess）：スコープ（利用者と組織）ごとに取得し、認可の変更の知らせで取得し直す。
//    閲覧は resolveContentAccess（確認中は、保護された情報を表示しない）。
// 2. 集計の文脈（今日、タイムゾーン、週の始まり、会計年度、集計済みの時刻）と、絞り込みの選択肢（地域、担当者の区分）。
//    業務データの変更の知らせと、組織の日付の変化（模擬の時計。読み込んだ文脈のタイムゾーンの日付）で取得し直す。
//    文脈のスコープは利用者と組織（認可の版を含めない。権限の変更だけで画面を作り直さないため）。各領域の取得したデータのスコープには、
//    認可の版を含める。取得し直しに失敗したら、前の文脈と画面の内容を表示せず、最初の取得の失敗と同じ表示にする（再試行は URL の条件を保つ）。
// 3. 認可の再確認の間（verifying）は、画面を外さずに、各領域の値を表示しない（読み込み中として示す）。
//    再確認に失敗した場合（stale）は、「最新の権限を確認できませんでした」と「権限を再確認」を示す（permission-states.md）。

export type AnalyticsBase = {
  context: AnalysisContext
  period: PeriodContext
  dataStart: Date
  choices: DimensionChoices
}

export type AnalyticsAccess = AccessResult<PermissionId, string, ReferenceGrants>

/** 認可の確認の状態。pending：再確認の間。stale：再確認に失敗した。false：確認できている */
export type Verifying = false | "pending" | "stale"

export function useAnalyticsAccess(backend: ReferenceBackend, scope: RequestScope) {
  const scopeKey = referenceScopeKey(scope)
  const accessSignal = useAccessSignal(scope.workspaceId)
  const access = useAccess<PermissionId, string, ReferenceGrants>({ scopeKey, revision: accessSignal, fetcher: ({ signal }) => backend.api.access.get(scope, { signal }) })
  // 取得したデータのスコープ：認可の版を含める（認可が変わったら、前の認可で取得した値を表示しない）
  const dataScope = referenceDataScopeKey({ ...scope, authzRevision: access.grants?.revision ?? "unverified" })
  return { access, scopeKey, dataScope }
}

/** 実行の直前の判断と同じ規則で、表示の可否を求める（確認中は false） */
export const can = (access: AnalyticsAccess, permissions: PermissionId[]) => access.status === "ready" && access.verified && decideAccess(access, { permissions }).allowed

export function useAnalyticsBase(backend: ReferenceBackend, scope: RequestScope, access: AnalyticsAccess, enabled: boolean) {
  const dataSignal = useDataSignal(scope.workspaceId)
  const now = useMockNow()
  const base = useBrowseData<number, AnalyticsBase>({
    query: dataSignal,
    scopeKey: referenceScopeKey(scope),
    enabled: enabled && access.status !== "loading",
    // 取得し直し（業務データの変更、組織の日付の変化）に失敗したら、前の文脈を破棄する（Data States：条件が変わった後の取得の失敗では、
    // 前のデータを結果として表示しない）。各領域は文脈の dataVersion と今日で取得するため、前の文脈のまま、新しいデータを取得しない
    discardOnError: () => true,
    fetcher: async (_q, { signal }) => {
      const context = await backend.api.analytics.context(scope, { signal })
      const day = { from: context.today, to: context.today }
      const [regions, owners] = await Promise.all([
        backend.api.analytics.breakdown(scope, { metric: "active-contracts", dimension: "region", range: day }, { signal }),
        backend.api.analytics.breakdown(scope, { metric: "active-contracts", dimension: "owner", range: day }, { signal }),
      ])
      return {
        context,
        period: toPeriodContext(context),
        dataStart: fromDateString(context.dataStart)!,
        choices: { regions: regions.rows.map((r) => ({ value: r.key, label: r.label })), owners: owners.rows.map((r) => ({ value: r.key, label: r.label })) },
      }
    },
  })
  // 模擬の時計の変化では、組織の日付が変わったときだけ取得し直す（Strategic Dashboard と同じ。context-refresh.tsx）
  useReloadOnWorkspaceDay(base, base.data?.context, now)
  return base
}

/**
 * 画面の入口：認可と集計の文脈を確かめてから、画面の本体を描画する。
 * 確認中は、見出しだけを示す（保護された情報を表示しない）。閲覧の権限がない場合は、権限がないことを示す
 */
export function AnalyticsGate({
  backend,
  scope,
  title,
  permissions,
  forbiddenTitle,
  breadcrumb,
  locale = "ja",
  children,
}: {
  backend: ReferenceBackend
  scope: RequestScope
  title: string
  permissions: PermissionId[]
  /** 閲覧の権限がない場合の見出し（「明細を表示する権限がありません」など）。既定は分析の画面の文 */
  forbiddenTitle?: string
  /**
   * 画面の内容の h1 の上に置く Breadcrumb（Drill-down の、元の分析へ戻るリンク）。読み込み中、失敗、認可を確かめられない表示にも、
   * 内容と同じ位置に置く（h1 と戻るリンクの位置を、表示を置き換えても変えない。PR #139 のレビューの M1）
   */
  breadcrumb?: ReactNode
  locale?: "ja" | "en"
  children: (props: { base: AnalyticsBase; access: AnalyticsAccess; scopeKey: string; dataScope: string; verifying: Verifying }) => ReactNode
}) {
  const { access, scopeKey, dataScope } = useAnalyticsAccess(backend, scope)
  const content = resolveContentAccess(access, { view: permissions, feature: "analytics" })
  const allowed = content.mode === "edit" || content.mode === "read-only"
  const verifying: Verifying = access.status === "stale" ? "stale" : content.mode === "pending" ? "pending" : false
  const base = useAnalyticsBase(backend, scope, access, allowed || Boolean(verifying))
  const baseFailed = content.mode !== "hidden" && access.status !== "error" && base.status === "error"
  const display: ContextDisplay = content.mode === "hidden" ? "hidden" : access.status === "error" ? "access-error" : baseFailed ? "failure" : !base.data ? "pending" : access.status === "stale" ? "access-stale" : "content"
  // 表示を置き換えて、フォーカスのあった要素が外れたときに、フォーカスを次の表示の h1 へ移す（ContextDisplayFocus）
  const heading = useRef<HTMLHeadingElement>(null)
  if (content.mode === "hidden") {
    return (
      <ContextDisplayFocus display={display} heading={heading}>
        <PageLayout width="wide">
          <AccessState kind="forbidden" title={forbiddenTitle ?? (locale === "en" ? "You cannot view analytics" : "分析を表示する権限がありません")} data-testid="analytics-forbidden" />
        </PageLayout>
      </ContextDisplayFocus>
    )
  }
  if (access.status === "error") {
    return (
      <ContextDisplayFocus display={display} heading={heading}>
        <PageLayout width="wide">
          <GateHeading title={title} breadcrumb={breadcrumb} heading={heading} />
          <DataRegionError title={locale === "en" ? "Could not verify access" : "権限を確認できませんでした"} onRetry={access.reload} retryLabel={locale === "en" ? "Try again" : undefined} data-testid="analytics-access-error" />
        </PageLayout>
      </ContextDisplayFocus>
    )
  }
  // 最初の取得の失敗と、取得し直しの失敗（前の文脈は破棄している）。見出し（と Breadcrumb）は、内容を表示していたときと同じ位置に置く
  if (baseFailed) {
    const f = failureOf(base.error, locale === "en" ? "Could not load analysis conditions" : "集計の条件を取得できませんでした", locale)
    return (
      <ContextDisplayFocus display={display} heading={heading}>
        <PageLayout width="wide">
          <GateHeading title={title} breadcrumb={breadcrumb} heading={heading} />
          <DataRegionError
            title={f.title}
            // 画面の入口の失敗では、ほかの領域も表示していない（領域の失敗の既定の文を使わない）
            description={f.kind === "restricted" ? f.description : locale === "en" ? "Please try again later." : "時間をおいて、もう一度お試しください。"}
            onRetry={f.retry ? base.reload : undefined}
            retryLabel={locale === "en" ? "Try again" : undefined}
            variant={f.kind === "restricted" ? "warning" : "destructive"}
            data-testid="analytics-base-error"
          />
        </PageLayout>
      </ContextDisplayFocus>
    )
  }
  // 最初の認可の確認と、文脈の最初の取得の間は、見出しだけを示す
  if (!base.data) {
    return (
      <ContextDisplayFocus display={display} heading={heading}>
        <PageLayout width="wide" aria-busy="true" data-testid="analytics-pending">
          <GateHeading title={title} breadcrumb={breadcrumb} heading={heading} />
          <div className="flex flex-col gap-4" aria-hidden="true">
            <Skeleton className="h-10 w-full max-w-xl" />
            <Skeleton className="h-32 w-full" />
          </div>
          <span className="sr-only" role="status">
            {locale === "en" ? "Loading" : "読み込み中"}
          </span>
        </PageLayout>
      </ContextDisplayFocus>
    )
  }
  return (
    <ContextDisplayFocus display={display} heading={heading}>
      <>
        {/* 権限の再確認に失敗した（stale）：画面の構造は残し、各領域の値は表示しない。再確認の操作を示す */}
        {access.status === "stale" && (
          <div className="mx-auto w-full max-w-(--page-width-wide,90rem) px-4 pt-4 md:px-6" data-testid="analytics-access-stale">
            <DataRegionError
              variant="warning"
              title={locale === "en" ? "Could not verify current access" : "最新の権限を確認できませんでした"}
              description={locale === "en" ? "Metrics and details remain hidden until access is verified." : "確認できるまで、集計の値と明細を表示しません。"}
              onRetry={access.reload}
              retryLabel={locale === "en" ? "Verify access again" : "権限を再確認"}
            />
          </div>
        )}
        {children({ base: base.data, access, scopeKey, dataScope, verifying })}
      </>
    </ContextDisplayFocus>
  )
}

/**
 * 画面の内容以外の表示（読み込み中、失敗、認可を確かめられない）の見出し。Breadcrumb がある画面（Drill-down）は、内容と同じ構造
 * （PageHeader の中の Breadcrumb の行と h1）にして、h1 と Breadcrumb を内容と同じ位置に置く
 */
function GateHeading({ title, breadcrumb, heading }: { title: string; breadcrumb: ReactNode; heading: RefObject<HTMLHeadingElement | null> }) {
  if (!breadcrumb) {
    return (
      <h1 ref={heading} className="text-page-title">
        {title}
      </h1>
    )
  }
  return (
    <PageHeader>
      <div className="basis-full">{breadcrumb}</div>
      <PageHeaderContent>
        <PageHeaderTitle ref={heading}>{title}</PageHeaderTitle>
      </PageHeaderContent>
    </PageHeader>
  )
}

type BrowseLike<T> = { status: RegionState<T>["status"]; data: T | undefined; error: unknown; reload: () => void; isCurrent: boolean }

/**
 * useBrowseData の結果を、Page の領域の状態にする。
 * - verifying（認可の再確認の間）は、値を表示しない（読み込み中として示す）
 * - 失敗は、再試行できるかを分類する（権限の不足、不正な条件は、再試行を置かない）
 * - staleLabel は、表示中の結果の条件（再取得の間に示す）
 */
export function toRegion<T>(r: BrowseLike<T>, failureTitle: string, label: (data: T | undefined) => ReactNode, verifying: Verifying, locale: "ja" | "en" = "ja"): RegionState<T> {
  // 再確認に失敗した間は、読み込み中ではなく、確認できていないことを示す（再確認の操作は、画面の上部に置く）
  if (verifying === "stale") return { status: "error", data: undefined, reload: r.reload, failure: { title: locale === "en" ? "Hidden until access is verified" : "権限を確認できるまで、表示しません", retry: false, kind: "restricted" } }
  if (verifying) return { status: "loading", data: undefined, reload: r.reload }
  return {
    status: r.status,
    data: r.status === "error" ? undefined : r.data,
    reload: r.reload,
    failure: r.status === "error" ? failureOf(r.error, failureTitle, locale) : null,
    staleLabel: r.status === "refreshing" ? label(r.data) : undefined,
  }
}

/** 取得しない領域（権限がない、対象がない）の状態 */
export function staticRegion<T>(state: { kind: "error"; failure: NonNullable<RegionState<T>["failure"]> & { kind: "error" | "restricted" } } | { kind: "ready"; data: T }): RegionState<T> {
  return state.kind === "error" ? { status: "error", data: undefined, reload: () => {}, failure: state.failure } : { status: "ready", data: state.data, reload: () => {} }
}
