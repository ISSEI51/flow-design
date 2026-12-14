import { useMemo, useRef } from "react"

import {
  MultiStepRegistration,
  type ContractRegistrationCheck,
  type ContractRegistrationInput,
  type ContractRegistrationResult,
  type RegistrationAccess,
  type RegistrationCustomer,
  type RegistrationInitialCustomer,
} from "@/pages/workflows/multi-step-registration"
import { decideAccess, restrictionText, useAccess } from "@/patterns/access"
import { useBrowseData } from "@/patterns/browse-data"
import { stableKey } from "@/patterns/form-state"
import { pageText } from "@/pages/workflows/locale"

import {
  addDays,
  contractTerms,
  createOperationId,
  dateStringIn,
  defaultCustomerListFilters,
  defaultCustomerListQuery,
  destination,
  permissionById,
  quoteFee,
  referenceDataScopeKey,
  referencePlans,
  referenceScopeKey,
  regionLabels,
  termLabels,
  type ContractTerm,
  type ContractView,
  type CustomerRow,
  type PermissionId,
  type PlanId,
  type ReferenceGrants,
  type RequestScope,
} from "../.."
import { ReferencePreview, useAccessSignal, useMockNow, type ReferencePageContext } from "../../adapter"

// Multi-step Registration の個別のプレビュー（#/pages-contract-registration）と、Reference Application への接続点。
// Registry の Page（registry/pages/workflows/multi-step-registration.tsx）に、模擬のバックエンドとルーターを対応させる。
// - 認可：useAccess。画面は contracts.manage がある場合だけ使える。送信の直前に decideAccess(access.latest(), …) で確かめ直す
// - 顧客：顧客の詳細から開いた場合（customerId）は、その顧客を選んでおく。検索は customers.list（有効な顧客だけ）
// - 月額：quoteFee（見積もり）。登録の時点の月額は、サーバーが quoteFee で決める
// - 登録：contracts.create（expectedCustomerVersion で、手続きの途中の顧客の変更を検出する）。operationId は要求の内容ごとに 1 つ作り、
//   結果が不明の場合は、照会（operations.status）が終わるまで保持する。照会が not-found で、内容が同じ場合だけ、同じ operationId で送り直す
// - 登録の後：顧客の詳細の契約のタブへ移る（data.detail。この個別のプレビューでは接続していないため、検証用の表示になる）

export function ContractRegistrationPreview({ locale = "ja" }: { locale?: "ja" | "en" }) {
  return (
    <ReferencePreview
      base="pages-contract-registration"
      locale={locale}
      initial={destination("workflow.contract-registration")}
      routes={{
        "workflow.contract-registration": (context) => context.scope && <ContractRegistrationScreen {...context} scope={context.scope} locale={locale} />,
      }}
    />
  )
}

const permissionLabel = (p: string) => permissionById.get(p as PermissionId)?.label ?? p
const REQUIRED: PermissionId[] = ["contracts.manage"]

const toCustomer = (row: Pick<CustomerRow, "id" | "name" | "region" | "ownerName" | "version">, locale: "ja" | "en" = "ja"): RegistrationCustomer => ({
  id: row.id,
  name: row.name,
  detail: locale === "en" ? `${pageText(locale, regionLabels[row.region])} · Owner: ${row.ownerName ?? "Unassigned"}` : `${regionLabels[row.region]}・担当 ${row.ownerName ?? "未設定"}`,
  version: row.version,
})

const plans = referencePlans.map((p) => ({ id: p.id, name: p.name, maxExtraSeats: p.maxExtraSeats }))
const terms = contractTerms.map((t) => ({ id: t, label: termLabels[t] }))
const quote = (planId: string, extraSeats: number) => (referencePlans.some((p) => p.id === planId) ? quoteFee(planId as PlanId, extraSeats) : null)

/** 照会で「届いていない」とわかった要求を、同じ内容で送り直すために保持する（内容の指紋と operationId） */
type Pending = { operationId: string; key: string }

/** Reference Application（08）からも、この画面をそのまま接続できる（route の描画に渡す） */
export function ContractRegistrationScreen({ params, backend, router, scope, locale = "ja" }: ReferencePageContext<"workflow.contract-registration"> & { scope: RequestScope; locale?: "ja" | "en" }) {
  const scopeKey = referenceScopeKey(scope)
  const accessSignal = useAccessSignal(scope.workspaceId)
  const access = useAccess<string, string, ReferenceGrants>({ scopeKey, revision: accessSignal, fetcher: ({ signal }) => backend.api.access.get(scope, { signal }) })
  const allowed = access.grants !== null && decideAccess({ status: "ready", grants: access.grants, error: null }, { permissions: REQUIRED }).allowed

  // 顧客の詳細から開いた場合の顧客。取得したデータのスコープに、認可の版を含める
  const customerId = params.customerId ?? null
  const initial = useBrowseData<string | null, CustomerRow | null>({
    query: customerId,
    scopeKey: referenceDataScopeKey({ ...scope, authzRevision: access.grants?.revision ?? "unverified" }),
    enabled: customerId !== null && allowed,
    keepPreviousData: false,
    fetcher: async (id, { signal }) => (id ? ((await backend.api.customers.get(scope, id, { signal }))?.customer ?? null) : null),
  })
  const initialCustomer: RegistrationInitialCustomer =
    customerId === null
      ? { status: "none" }
      : initial.status === "error"
        ? { status: "error", onRetry: initial.reload }
        : initial.status === "ready" || initial.status === "refreshing"
          ? initial.data
            ? { status: "ready", customer: toCustomer(initial.data, locale) }
            : { status: "not-found" }
          : { status: "loading" }

  const pageAccess: RegistrationAccess =
    access.status === "loading"
      ? { status: "checking" }
      : access.status === "error"
        ? { status: "error", onRetry: access.reload }
        : !allowed
          ? { status: "forbidden" }
          : {
              status: "granted",
              restriction: access.status === "ready" ? null : pageText(locale, access.status === "stale" ? "権限を確認できませんでした。確かめ直すと登録できます" : "権限を確認しています。確認が終わると登録できます"),
              onRetry: access.status === "stale" ? access.reload : undefined,
            }

  // 開始日の範囲：組織のタイムゾーンの今日から、31 日前から 1 年後まで（サーバーの規則と同じ。最終の判断はサーバー）
  const now = useMockNow()
  const timeZone = access.grants?.workspace.timeZone ?? null
  const today = timeZone ? dateStringIn(timeZone, now) : null
  const startDateRange = useMemo(() => (today ? { min: addDays(today, -31), max: addDays(today, 366) } : { min: "", max: "" }), [today])

  const pending = useRef<Pending | null>(null)

  const searchCustomers = async (query: string, signal: AbortSignal) => {
    const page = await backend.api.customers.list(
      scope,
      { ...defaultCustomerListQuery, search: query, filters: { ...defaultCustomerListFilters, status: "active" }, page: { index: 0, size: 20 } },
      { signal }
    )
    return page.rows.map((row) => toCustomer(row, locale))
  }

  const onSubmit = async (input: ContractRegistrationInput): Promise<ContractRegistrationResult> => {
    // 送信の直前に、最新の認可で確かめる。許可されない場合は、要求を送らない
    const decision = decideAccess(access.latest(), { permissions: REQUIRED })
    if (!decision.allowed) return { status: "failed", formError: pageText(locale, `${restrictionText(decision.reason, { permission: permissionLabel })}。`) }
    // 照会で届いていなかった要求と同じ内容なら、同じ operationId で送り直す。それ以外は、新しい要求
    const key = stableKey(input)
    const operationId = pending.current?.key === key ? pending.current.operationId : createOperationId()
    pending.current = { operationId, key }
    const result = await backend.api.contracts.create(
      scope,
      { customerId: input.customer.id, planId: input.planId as PlanId, extraSeats: input.extraSeats, term: input.termId as ContractTerm, startDate: input.startDate, expectedCustomerVersion: input.customer.version },
      { operationId }
    )
    // ここに来るのは、結果が確定した場合だけ（例外は、結果が不明として Page が扱う。operationId は保持したまま）
    pending.current = null
    if (result.outcome === "succeeded") return { status: "success", contractId: result.value.id }
    switch (result.reason) {
      case "conflict":
        return {
          status: "invalid",
          formError: pageText(locale, "顧客の情報が更新されました。内容を確かめて、もう一度登録してください。"),
          customer: result.current ? toCustomer(result.current as CustomerRow, locale) : undefined,
        }
      case "invalid": {
        const f = result.fieldErrors ?? {}
        const fieldErrors = { planId: f.planId && pageText(locale, f.planId), extraSeats: f.extraSeats && pageText(locale, f.extraSeats), termId: f.term && pageText(locale, f.term), startDate: f.startDate && pageText(locale, f.startDate) }
        const any = Object.values(fieldErrors).some(Boolean)
        return { status: "invalid", fieldErrors, formError: any ? undefined : pageText(locale, result.message) }
      }
      case "precondition":
        return { status: "invalid", fieldErrors: { customer: pageText(locale, result.message) } }
      case "not-found":
        return { status: "invalid", fieldErrors: { customer: pageText(locale, "この顧客は見つかりません。別の顧客を選んでください") } }
      case "forbidden":
        // 権限が変わった：取得し直す（表示は、取得した結果で変わる）
        access.reload()
        return { status: "failed", formError: pageText(locale, result.message) }
      default:
        return { status: "failed", formError: pageText(locale, result.message) }
    }
  }

  const onCheckUnknown = async (): Promise<ContractRegistrationCheck> => {
    const target = pending.current
    // 照会する要求がない：「登録されていない」と答えない（結果が不明のまま残す）
    if (!target) throw new Error("no pending request")
    const status = await backend.api.operations.status(scope, target.operationId)
    // 届いていない：同じ内容を、同じ operationId で送り直せる（pending を残す）
    if (status.state === "not-found") return { state: "not-registered" }
    pending.current = null
    if (status.state === "rejected") return { state: "rejected", message: status.result && "outcome" in status.result && status.result.outcome === "rejected" ? pageText(locale, status.result.message) : "" }
    // 登録されていた。現在の権限で、そのときの応答を返せない場合は、契約の ID は確かめられない
    const value = status.result && "outcome" in status.result && status.result.outcome === "succeeded" ? (status.result.value as ContractView) : null
    return { state: "registered", contractId: value?.id ?? null }
  }

  return (
    <MultiStepRegistration
      locale={locale}
      access={pageAccess}
      initialCustomer={initialCustomer}
      searchCustomers={searchCustomers}
      plans={plans.map((plan) => ({ ...plan, name: pageText(locale, plan.name) }))}
      terms={terms.map((term) => ({ ...term, label: pageText(locale, term.label) }))}
      quote={quote}
      formatFee={(fee) => locale === "en" ? new Intl.NumberFormat("en-US", { style: "currency", currency: "JPY", maximumFractionDigits: 0 }).format(fee) : `${new Intl.NumberFormat("ja-JP").format(fee)}円`}
      startDateRange={startDateRange}
      defaultStartDate={today ?? undefined}
      onSubmit={onSubmit}
      onCheckUnknown={onCheckUnknown}
      // 登録した契約は、顧客の詳細の契約のタブで確かめる。戻る操作で、登録の終わった手続きに戻らない（履歴を置き換える）
      onRegistered={({ customer }) => router.navigate(destination("data.detail", { customerId: customer.id, tab: "contracts" }), { replace: true })}
      onCancel={() => router.back(customerId ? destination("data.detail", { customerId }) : destination("data.list"))}
    />
  )
}
