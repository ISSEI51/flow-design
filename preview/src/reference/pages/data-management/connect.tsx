import { useEffect, useMemo, useRef, useState } from "react"

import { BulkRequestError } from "@/patterns/bulk-selection"
import { useAccess } from "@/patterns/access"
import { useBrowseData } from "@/patterns/browse-data"
import { FormSaveError } from "@/patterns/form-state"
import { useConnectivity } from "@/patterns/system-status-hooks"
import type { AccessInput, ActivityItem, ContractSummary, CustomerDetail as PageDetail, CustomerRecord, CustomerValues as PageValues, DataManagementPermissions, MutationOutcome, OwnerOption, UnknownResolution } from "@/pages/data-management/customer-data"
import { formatYen } from "@/pages/data-management/customer-data"
import type { DataListQuery, DataListSnapshot, ExportTarget } from "@/pages/data-management/data-list"
import type { TrailLink } from "@/pages/data-management/record-parts"
import { pageText } from "@/pages/data-management/locale"

import {
  createOperationId,
  destination,
  permissionById,
  planName,
  referenceDataScopeKey,
  referencePlans,
  referenceScopeKey,
  regionLabels,
  regions,
  ReferenceRequestError,
  REFERENCE_TIME_ZONE,
  termLabels,
  toBulkItemResults,
  type ContractView,
  type CustomerListQuery,
  type CustomerRow,
  type CustomerSortKey,
  type MutationResult,
  type PermissionId,
  type ReferenceBackend,
  type ReferenceDestination,
  type ReferenceGrants,
  type ReferenceRouteParams,
  type RequestScope,
} from "../.."
import { useAccessSignal, useDataSignal, type ReferencePageContext, type ReferenceRouter } from "../../adapter"

// Data Management の個別のプレビューの、模擬のバックエンドとルーターへの接続（製品側のコードの例。Registry には含めない）。
// Registry の Page（registry/pages/data-management/）に、型付きのデータとコールバックを渡す。
// - 認可：useAccess（認可の変更の知らせで取得し直す）。取得したデータのスコープには、認可の版を含める。
// - 接続：useConnectivity。疎通の確認は api.system.probe。端末のオンラインの状態（navigator.onLine に当たるもの）は、
//   検証用の操作の「オフライン」を写す（模擬の環境の値であり、製品の判断には使わない。サーバーへの要求は、別に確かめる）。
// - 変更の要求の冪等キー（operationId）は、ここで持つ。内容を決めた時点で 1 回作り、結果が不明の間と、照会で「届いていない」と
//   わかった同じ内容の再送信では、同じ値を使う。結果が確定したら捨てる（reference-contract.md の 6 章）。
// - 一覧の検索語は URL に入れない。条件と位置は、履歴の項目の記録（router.records）に持ち、戻ったときだけ復元する。

export const dataManagementPermissions: DataManagementPermissions = {
  view: "customers.view",
  create: "customers.create",
  edit: "customers.edit",
  archive: "customers.delete",
  export: "customers.export",
  viewContracts: "contracts.view",
  manageContracts: "contracts.manage",
}
const permissionLabel = (p: string) => permissionById.get(p as PermissionId)?.label ?? p
export const regionOptions = regions.map((r) => ({ value: r, label: regionLabels[r] }))
export const planOptions = referencePlans.map((p) => ({ value: p.id, label: p.name }))
export const timeZone = REFERENCE_TIME_ZONE

// ---------------------------------------------------------------- 共通の接続
export type Connected = {
  scope: RequestScope
  scopeKey: string
  dataScopeKey: string
  input: AccessInput
  refreshKey: number
  grants: ReferenceGrants | null
}

/** 認可、接続、データの変更の知らせを、Page の props にする */
export function useConnected(backend: ReferenceBackend, scope: RequestScope, locale: "ja" | "en" = "ja"): Connected {
  const scopeKey = referenceScopeKey(scope)
  const accessSignal = useAccessSignal(scope.workspaceId)
  const refreshKey = useDataSignal(scope.workspaceId)
  const access = useAccess<string, string, ReferenceGrants>({ scopeKey, revision: accessSignal, fetcher: ({ signal }) => backend.api.access.get(scope, { signal }) })
  const browserOnline = useMemo(
    () => ({ get: () => !backend.control.isOffline(), subscribe: (onChange: () => void) => backend.subscribe((e) => (e.type === "system" || e.type === "reset" ? onChange() : undefined)) }),
    [backend]
  )
  const connectivity = useConnectivity({ probe: ({ signal }) => backend.api.system.probe({ signal }), browserOnline })
  const dataScopeKey = referenceDataScopeKey({ ...scope, authzRevision: access.grants?.revision ?? "unverified" })
  const input: AccessInput = { access, permissions: dataManagementPermissions, permissionLabel: (permission) => pageText(locale, permissionLabel(permission)), connectivity: connectivity.status }
  return { scope, scopeKey, dataScopeKey, input, refreshKey, grants: access.grants ?? null }
}

/** 担当者の選択肢（この組織の有効なメンバーで、顧客を閲覧できる人） */
export function useOwnerOptions(backend: ReferenceBackend, c: Connected): { options: OwnerOption[] | null; failed: boolean } {
  const owners = useBrowseData({
    query: "owners",
    scopeKey: c.dataScopeKey,
    enabled: c.grants !== null,
    fetcher: (_q, { signal }) => backend.api.customers.owners(c.scope, { signal }),
  })
  return {
    options: owners.data ? owners.data.map((o) => ({ value: o.id, label: o.name, canViewRestricted: o.canViewRestricted })) : null,
    failed: owners.status === "error" && !owners.data,
  }
}

/** 前の内容を捨てる取得の失敗：サーバーが権限、認証、見つからないで拒否した。通信とサーバーの一時的な失敗では、前の内容を残す */
export const discardOnDefiniteFailure = (error: unknown) => error instanceof ReferenceRequestError && (error.code === "forbidden" || error.code === "unauthenticated" || error.code === "not-found")
/** 取得の失敗の理由（サーバーが処理せずに拒否した場合だけ、その文を示す） */
export const describeError = (error: unknown, locale: "ja" | "en" = "ja") => (error instanceof ReferenceRequestError && error.outcome === "failed" ? pageText(locale, error.message) : null)

// ---------------------------------------------------------------- 値の変換
export const toContractSummary = (k: ContractView, locale: "ja" | "en" = "ja"): ContractSummary => ({ id: k.id, planLabel: pageText(locale, planName(k.planId)), termLabel: pageText(locale, termLabels[k.term]), fee: k.fee, state: k.state, startDate: k.startDate, endDate: k.endDate })
export const toDetail = (d: { customer: CustomerRow; contracts: ContractView[] | null; fetchedAt: number }, locale: "ja" | "en" = "ja"): PageDetail => ({ record: d.customer, contracts: d.contracts?.map((contract) => toContractSummary(contract, locale)) ?? null, fetchedAt: d.fetchedAt })

/** 変更の結果を、Page の MutationOutcome にする。競合の current は、閲覧できる場合の、現在保存されている内容 */
export function toOutcome<T, U>(result: MutationResult<T>, map: (value: T) => U, locale: "ja" | "en" = "ja"): MutationOutcome<U> {
  if (result.outcome === "succeeded") return { status: "success", value: map(result.value) }
  if (result.reason === "conflict") return { status: "conflict", message: pageText(locale, result.message), current: (result.current as CustomerRow | undefined) ?? null }
  if (result.reason === "invalid" || result.reason === "precondition") return { status: "invalid", message: pageText(locale, result.message), fieldErrors: result.fieldErrors ? Object.fromEntries(Object.entries(result.fieldErrors).map(([key, message]) => [key, pageText(locale, String(message))])) as Partial<Record<keyof PageValues, string>> : undefined }
  return { status: "failed", message: pageText(locale, result.message) }
}

/** 1 件の変更（取り消せる操作、削除）。確定した失敗は FormSaveError（failed）、例外は結果が不明のまま投げる */
async function definite<T>(run: (operationId: string) => Promise<MutationResult<T>>, locale: "ja" | "en" = "ja"): Promise<T> {
  const result = await run(createOperationId())
  if (result.outcome === "rejected") throw new FormSaveError(pageText(locale, result.message), "failed")
  return result.value
}

/**
 * 冪等キーを持つ変更（登録、編集）。同じ内容（key）の再送信は、結果が確定するまで同じ operationId を使う。
 * 結果が不明の後は、confirm で同じ operationId を照会する（applied と rejected で確定、not-found は同じ内容をもう一度送れる）
 */
export function useOperation<T>(backend: ReferenceBackend, scope: RequestScope, locale: "ja" | "en" = "ja") {
  const pending = useRef<{ id: string; key: string } | null>(null)
  return {
    async send(key: string, run: (operationId: string) => Promise<MutationResult<T>>): Promise<MutationResult<T>> {
      const id = pending.current?.key === key ? pending.current.id : createOperationId()
      pending.current = { id, key }
      // 応答が届かなかった場合の例外は、そのまま投げる（Page が結果不明として扱う）。operationId は保持する
      const result = await run(id)
      pending.current = null
      return result
    },
    async confirm<U>(map: (value: T) => U): Promise<UnknownResolution<U>> {
      const p = pending.current
      if (!p) return { state: "not-received" }
      const status = await backend.api.operations.status(scope, p.id)
      // not-found：届いていない。同じ内容を、同じ operationId でもう一度送れる（pending を保つ）
      if (status.state === "not-found") return { state: "not-received" }
      pending.current = null
      if (status.state === "rejected") return { state: "rejected", message: status.result && status.result.outcome === "rejected" ? pageText(locale, status.result.message) : "" }
      const r = status.result
      return { state: "applied", value: r && r.outcome === "succeeded" ? map(r.value as T) : null }
    },
  }
}

// ---------------------------------------------------------------- 一覧
type ListParams = ReferenceRouteParams["data.list"]
const sortKeys: CustomerSortKey[] = ["name", "standing", "mrr", "region", "owner", "createdAt", "updatedAt"]
const sortIdOf: Record<string, CustomerSortKey> = { name: "name", standing: "standing", mrr: "mrr", region: "region", owner: "owner", createdAt: "createdAt", updatedAt: "updatedAt" }

/** URL の条件と、記録した検索語から、一覧の条件を作る */
export function queryFromParams(params: ListParams, search: string): DataListQuery {
  return {
    search,
    filters: { status: params.status ?? "active", standing: params.standing ?? [], regions: params.regions ?? [], ownerIds: params.ownerIds ?? [], planIds: params.plans ?? [] },
    sorting: params.sort ? [{ id: params.sort, desc: params.desc ?? false }] : [],
    pagination: { pageIndex: params.page ?? 0, pageSize: params.size ?? 25 },
  }
}
/** 一覧の条件を、URL の条件にする（検索語は含めない） */
export function paramsFromQuery(q: DataListQuery, open: string | null): ListParams {
  const s = q.sorting[0]
  const sort = s && sortKeys.includes(s.id as CustomerSortKey) ? (s.id as CustomerSortKey) : undefined
  const f = q.filters
  return {
    ...(f.status !== "active" ? { status: f.status } : {}),
    ...(f.standing.length ? { standing: f.standing } : {}),
    ...(f.regions.length ? { regions: f.regions as ListParams["regions"] } : {}),
    ...(f.ownerIds.length ? { ownerIds: f.ownerIds } : {}),
    ...(f.planIds.length ? { plans: f.planIds as ListParams["plans"] } : {}),
    ...(sort ? { sort, ...(s.desc ? { desc: true } : {}) } : {}),
    ...(q.pagination.pageIndex > 0 ? { page: q.pagination.pageIndex } : {}),
    ...(q.pagination.pageSize !== 25 ? { size: q.pagination.pageSize } : {}),
    ...(open ? { open } : {}),
  }
}
export function toListQuery(q: DataListQuery): CustomerListQuery {
  const s = q.sorting[0]
  const key = s ? sortIdOf[s.id] : undefined
  return {
    search: q.search,
    filters: { status: q.filters.status, standing: q.filters.standing, regions: q.filters.regions as CustomerListQuery["filters"]["regions"], ownerIds: q.filters.ownerIds, planIds: q.filters.planIds as CustomerListQuery["filters"]["planIds"] },
    sort: key ? { key, desc: s.desc } : null,
    page: { index: q.pagination.pageIndex, size: q.pagination.pageSize },
  }
}

/** 一覧の記録（履歴の項目ごと）。検索語と、一覧から離れる直前の位置、選択、表示の設定、取得したデータ */
export type ListRecord = { search: string; snapshot: DataListSnapshot }
export const LIST_RECORD = "data-list"

/** 一覧から開いた画面の印（詳細と編集の「顧客」の Breadcrumb で、一覧へ戻る操作を、ブラウザの戻ると同じにする） */
let openedFromList: { base: string; index: number } | null = null
export const markOpenedFromList = (router: ReferenceRouter) => void (openedFromList = { base: router.base, index: router.entry.index })
const FROM_LIST = "data-from-list"
/** この画面が一覧から開かれたか。最初の描画で判定し、履歴の項目に記録する（戻る・進むで、もう一度来た場合も同じ判定にする） */
export function useCameFromList(router: ReferenceRouter, scopeKey: string) {
  // 最初の描画で判定する（描画の中では読むだけ）。記録は commit の後に書く
  const [from] = useState(() => {
    if (router.entry.arrival === "pop") return router.records.read<boolean>(FROM_LIST, scopeKey) ?? false
    const mark = openedFromList
    return mark !== null && mark.base === router.base && router.entry.from === mark.index
  })
  useEffect(() => {
    router.records.write(FROM_LIST, scopeKey, from)
  }, [router, scopeKey, from])
  return from
}

/** 一覧へのリンク。一覧から開いた画面は履歴を戻り（条件と位置を復元する）、そうでなければ新しい一覧を開く */
export function listLink(router: ReferenceRouter, fromList: boolean, locale: "ja" | "en" = "ja"): TrailLink {
  const list = destination("data.list")
  const link = router.linkProps(list)
  return {
    label: pageText(locale, "顧客"),
    href: link.href,
    onClick: (event) => {
      if (!fromList) return link.onClick(event)
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
      event.preventDefault()
      router.back(list)
    },
  }
}

// 書き出しの対象を、模擬の API の形にする
export const toExportTarget = (t: ExportTarget) => (t.kind === "ids" ? { ids: t.ids } : (() => { const q = toListQuery({ search: t.search, filters: t.filters, sorting: t.sorting, pagination: { pageIndex: 0, pageSize: 25 } }); return { search: q.search, filters: q.filters, sort: q.sort } })())

/** 一括操作。要求の全体の拒否は BulkRequestError（failed）。応答が届かない場合は例外（結果が不明） */
export async function runBulk(backend: ReferenceBackend, scope: RequestScope, ids: string[], action: Parameters<ReferenceBackend["api"]["customers"]["bulk"]>[1]["action"], signal: AbortSignal, locale: "ja" | "en" = "ja") {
  try {
    return toBulkItemResults(await backend.api.customers.bulk(scope, { ids, action }, { operationId: createOperationId(), signal }))
  } catch (e) {
    if (e instanceof BulkRequestError) throw e
    throw new BulkRequestError(pageText(locale, "結果を受け取れませんでした。処理されている場合があります。"), "unknown")
  }
}

export const archiveCustomer = (backend: ReferenceBackend, scope: RequestScope, r: Pick<CustomerRecord, "id" | "version">, locale: "ja" | "en" = "ja") => definite((operationId) => backend.api.customers.archive(scope, { id: r.id, expectedVersion: r.version }, { operationId }), locale).then((c) => ({ id: c.id, version: c.version }))
export const restoreCustomer = (backend: ReferenceBackend, scope: RequestScope, r: Pick<CustomerRecord, "id" | "version">, locale: "ja" | "en" = "ja") => definite((operationId) => backend.api.customers.restore(scope, { id: r.id, expectedVersion: r.version }, { operationId }), locale).then((c) => ({ id: c.id, version: c.version }))

const planValues = new Set(["ライト", "スタンダード", "エンタープライズ"])
const fixtureCancelReasons = new Set(["追加の契約が不要になった", "担当者の異動", "予算の削減", "機能が不足している", "事業の縮小", "他社の製品に移行", "利用頻度が低い", "未記入"])

const activityValue = (value: string | null, fieldLabel: string, locale: "ja" | "en") => {
  if (value === null || locale === "ja") return value
  const yen = fieldLabel === "月額" ? /^([\d,]+)円$/.exec(value) : null
  if (yen) return formatYen(Number(yen[1].replaceAll(",", "")), locale)
  return fieldLabel === "プラン" && planValues.has(value) ? pageText(locale, value) : value
}

const activitySummary = (summary: string, locale: "ja" | "en", fixture: boolean) => {
  if (locale === "ja") return summary
  const label = (value: string) => pageText(locale, value)
  const price = (value: string) => activityValue(value, "月額", locale)
  let match: RegExpExecArray | null
  // 月額は変更の行で示すため、要約は「プラン（契約期間）の契約を登録」（契約期間は、模擬の初期データにはない）
  if ((match = /^(.+?)(?:（(.+)）)?の契約を登録$/.exec(summary))) {
    const plan = label(match[1])
    return `Registered ${/^[AEIOU]/i.test(plan) ? "an" : "a"} ${plan} contract${match[2] ? ` (term: ${label(match[2])})` : ""}.`
  }
  if ((match = /^プランを(.+)から(.+)に変更$/.exec(summary))) return `Changed the plan from ${label(match[1])} to ${label(match[2])}.`
  if ((match = /^月額を ([\d,]+円) から ([\d,]+円) に変更$/.exec(summary))) return `Changed the monthly fee from ${price(match[1])} to ${price(match[2])}.`
  if ((match = /^担当者を(.+)から(.+)に変更$/.exec(summary))) return `Changed the owner from ${match[1]} to ${match[2]}.`
  if ((match = /^契約を解約（理由：(.+)）$/.exec(summary))) return `Canceled the contract. Reason: ${fixture && fixtureCancelReasons.has(match[1]) ? label(match[1]) : match[1]}.`
  if (summary === "顧客を登録") return "Created the customer."
  if (summary === "顧客を削除") return "Deleted the customer."
  if (summary === "顧客をアーカイブ") return "Archived the customer."
  if (summary === "顧客のアーカイブを解除") return "Restored the customer."
  if ((match = /^(.+)を変更$/.exec(summary))) return `Changed ${match[1].split("、").map(label).join(", ")}.`
  return summary
}

export const toActivity = (e: { id: string; at: number; actorName: string; summary: string; operationId: string | null; changes: { label: string; before: string | null; after: string | null }[] }, locale: "ja" | "en" = "ja"): ActivityItem => ({ id: e.id, at: e.at, actorName: e.actorName || null, summary: activitySummary(e.summary, locale, e.operationId === null), changes: e.changes.map((c) => ({ label: pageText(locale, c.label), before: activityValue(c.before, c.label, locale), after: activityValue(c.after, c.label, locale) })) })

/**
 * 電話番号の市外局番から地域を推定する（製品の規則の例。架空のデータのための簡単な対応）。携帯電話と IP 電話の番号は推定しない。
 * 推定した地域は、利用者が選んだときだけフォームに反映する
 */
export function suggestRegionFromPhone(phone: string): string | null {
  const digits = phone.replace(/[^0-9]/g, "")
  if (/^0[5-9]0/.test(digits)) return null
  const table: [RegExp, string][] = [
    [/^0(11|22|17|18|19)/, "hokkaido-tohoku"],
    [/^0(3|4[2-9])/, "kanto"],
    [/^0(52|54|25|26|76)/, "chubu"],
    [/^0(6|7[2-9])/, "kinki"],
    [/^0(8[2-9])/, "chugoku-shikoku"],
    [/^0(9[2-9])/, "kyushu-okinawa"],
  ]
  return table.find(([re]) => re.test(digits))?.[1] ?? null
}

export type Screen<K extends "data.list" | "data.detail" | "data.create" | "data.edit"> = ReferencePageContext<K> & { scope: RequestScope; locale?: "ja" | "en" }
export const go = (router: ReferenceRouter, d: ReferenceDestination, options?: { replace?: boolean }) => router.navigate(d, options)
