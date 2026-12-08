// Pages の共通の基盤：顧客と契約の模擬のサービス（プレビュー専用。Registry には含めない）。
// 顧客（Customer）と契約（Contract）は別の entity である。顧客の登録、変更、アーカイブは契約を変えない（MRR は変わらない）。
// 契約の登録、月額の変更、解約だけが、集計（MRR、契約企業数、解約）を変える。
//
// すべての要求で、セッション、所属、権限、対象の組織、版を確かめる（core.ts）。ほかの組織の ID と、
// 閲覧を限った顧客（権限がない場合）は、「見つかりません」として扱い、存在を知らせない。

import type { DateString } from "@/lib/date"
import { matchesSearch } from "@/lib/search"

import { Reject, type Authorized, type Core, type MutationOptions, type RequestOptions, type RequestScope } from "../core"
import { addDays, isDateString } from "../dates"
import { planName, quoteFee, yen } from "../fixture"
import { segmentOn, summarizeContractsByCustomer, type CustomerContractSummary } from "../metrics"
import {
  contractTerms,
  regionLabels,
  regions,
  termLabels,
  type BusinessEvent,
  type Contract,
  type ContractId,
  type ContractStanding,
  type ContractTerm,
  type Customer,
  type CustomerId,
  type CustomerStatus,
  type PlanId,
  type Region,
  type UserId,
} from "../model"
import type { BatchResult, ItemResult, MutationResult } from "../results"

// ---------------------------------------------------------------- 型
/**
 * 一覧と詳細の顧客。契約から求めた項目（standing、mrr、activeContracts、planIds）は、contracts.view の権限がない
 * 利用者には null（確認できない）で返す。0 や「契約なし」として返さない
 */
export type CustomerRow = Customer & {
  ownerName: string | null
  /** 契約の状態（今日の時点。契約から求めた値） */
  standing: ContractStanding | null
  /** 今日の時点の月額の合計（契約中でなければ 0） */
  mrr: number | null
  activeContracts: number | null
  planIds: PlanId[] | null
}

export type CustomerListFilters = {
  /** 記録の状態。既定は active（アーカイブ済みを含めない） */
  status: CustomerStatus | "all"
  /** 空の配列は「すべて」 */
  standing: ContractStanding[]
  regions: Region[]
  /** 担当者。"unassigned" は担当者が未設定 */
  ownerIds: (UserId | "unassigned")[]
  planIds: PlanId[]
}
export const defaultCustomerListFilters: CustomerListFilters = { status: "active", standing: [], regions: [], ownerIds: [], planIds: [] }

export type CustomerSortKey = "name" | "standing" | "mrr" | "region" | "owner" | "createdAt" | "updatedAt"
export type CustomerListQuery = {
  search: string
  filters: CustomerListFilters
  /** null は登録の順（ID の順） */
  sort: { key: CustomerSortKey; desc: boolean } | null
  page: { index: number; size: number }
}
export const defaultCustomerListQuery: CustomerListQuery = { search: "", filters: defaultCustomerListFilters, sort: null, page: { index: 0, size: 25 } }

export type CustomerListPage = {
  rows: CustomerRow[]
  /** 条件に一致する件数（閲覧できる顧客だけ） */
  total: number
  /** 実際に返したページ（要求したページが最後のページより後の場合は、最後のページ） */
  pageIndex: number
  offset: number
  /** 取得した時刻（模擬の時計）と、その時点の業務データの版 */
  fetchedAt: number
  dataVersion: number
}

export type ContractView = Contract & {
  /** 今日の時点の状態。scheduled：開始日が未来。ending：解約の予定がある（今日はまだ有効） */
  state: "scheduled" | "active" | "ending" | "ended"
  /** 今日の時点のプランと月額（有効でない場合は、最後の区間の値） */
  planId: PlanId
  fee: number
}

export type CustomerDetail = {
  customer: CustomerRow
  /** 契約（新しい順）。contracts.view の権限がない場合は null（0 件と区別する） */
  contracts: ContractView[] | null
  fetchedAt: number
}

export type CustomerValues = {
  name: string
  region: Region
  ownerId: UserId | null
  contactName: string
  email: string
  phone: string
  note: string
}

export type CustomerDeletionImpact = {
  /** 契約の記録の件数（解約済みを含む）と、契約中の件数。contracts.view の権限がない利用者には null（確認できない） */
  contracts: number | null
  activeContracts: number | null
  /** この顧客に結び付いた申込の件数（削除すると、申込の会社名だけが残る） */
  applications: number
  /**
   * 契約の記録がある顧客は削除できない（過去の集計が変わるため）。アーカイブはできる。
   * canDelete は、契約の権限にかかわらず返す（削除できるかどうかは、削除の操作の結果からも分かるため）。件数は返さない
   */
  canDelete: boolean
  canArchive: boolean
}

export type ActivityPage = { items: BusinessEvent[]; hasMore: boolean }

export type ContractInput = { customerId: CustomerId; planId: PlanId; extraSeats: number; term: ContractTerm; startDate: DateString; expectedCustomerVersion?: number }

export type CustomerBulkAction = { type: "archive" } | { type: "restore" } | { type: "assign-owner"; ownerId: UserId | null }

const fieldLabels: Record<keyof CustomerValues, string> = { name: "会社名", region: "地域", ownerId: "担当者", contactName: "連絡先の氏名", email: "メールアドレス", phone: "電話番号", note: "メモ" }
const normalizeName = (name: string) => name.normalize("NFKC").replace(/\s+/g, "").toLowerCase()
const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

export function createCustomerService(core: Core) {
  const data = () => core.state.data
  /** 検証用：一括操作で、対象ごとに起こす結果（1 回だけ）。unknown は、処理したかを unknownApplied で決める */
  const itemOutcomes = new Map<string, "failed" | "unknown">()
  const settings = { unknownApplied: true }

  const canSee = (auth: Authorized, c: Customer) => c.workspaceId === auth.workspace.id && (!c.restricted || core.can(auth, "customers.view-restricted"))
  const summaries = (auth: Authorized) =>
    core.can(auth, "contracts.view") ? summarizeContractsByCustomer(data().contracts.filter((k) => k.workspaceId === auth.workspace.id), core.todayIn(auth.workspace.id)) : null
  const none: CustomerContractSummary = { standing: "none", mrr: 0, activeContracts: 0, planIds: [] }
  // 契約から求めた項目は、contracts.view の権限がある場合だけ返す（summary が null の場合は、確認できない）
  const toRow = (c: Customer, summary: Map<CustomerId, CustomerContractSummary> | null): CustomerRow => {
    const ownerName = core.userOf(c.ownerId)?.name ?? null
    if (!summary) return { ...c, ownerName, standing: null, mrr: null, activeContracts: null, planIds: null }
    const s = summary.get(c.id) ?? none
    return { ...c, ownerName, standing: s.standing, mrr: s.mrr, activeContracts: s.activeContracts, planIds: [...s.planIds] }
  }

  function findVisible(auth: Authorized, id: CustomerId): Customer {
    const c = data().customers.find((x) => x.id === id)
    if (!c || !canSee(auth, c)) throw new Reject("not-found", "顧客が見つかりません。削除されたか、表示する権限がありません。", { code: "customer-not-found" })
    return c
  }

  function filterRows(auth: Authorized, search: string, filters: CustomerListFilters): CustomerRow[] {
    const summary = summaries(auth)
    // 契約の状態とプランでの絞り込みは、契約から求めた値を使う。contracts.view がない利用者の要求は、
    // 条件を黙って外さずに拒否する（絞り込みの結果から、契約の情報を推測させない）
    if (!summary && (filters.standing.length > 0 || filters.planIds.length > 0)) {
      throw new Reject("forbidden", "契約の状態とプランで絞り込む権限がありません。", { code: "missing-permission" })
    }
    return data()
      .customers.filter((c) => canSee(auth, c))
      .map((c) => toRow(c, summary))
      .filter(
        (r) =>
          (filters.status === "all" || r.status === filters.status) &&
          (!filters.standing.length || (r.standing !== null && filters.standing.includes(r.standing))) &&
          (!filters.regions.length || filters.regions.includes(r.region)) &&
          (!filters.ownerIds.length || filters.ownerIds.includes(r.ownerId ?? "unassigned")) &&
          (!filters.planIds.length || (r.planIds !== null && r.planIds.some((p) => filters.planIds.includes(p)))) &&
          matchesSearch([r.name, r.contactName, r.email], search)
      )
  }

  function sortRows(rows: CustomerRow[], sort: CustomerListQuery["sort"], auth: Authorized) {
    if (!sort) return rows
    if ((sort.key === "mrr" || sort.key === "standing") && !core.can(auth, "contracts.view")) {
      throw new Reject("forbidden", "契約の状態と月額で並べ替える権限がありません。", { code: "missing-permission" })
    }
    const dir = sort.desc ? -1 : 1
    const text = (a: string, b: string) => a.localeCompare(b, "ja")
    const compare: Record<CustomerSortKey, (a: CustomerRow, b: CustomerRow) => number> = {
      name: (a, b) => text(a.name, b.name),
      standing: (a, b) => text(a.standing ?? "", b.standing ?? ""),
      mrr: (a, b) => (a.mrr ?? 0) - (b.mrr ?? 0),
      region: (a, b) => regions.indexOf(a.region) - regions.indexOf(b.region),
      owner: (a, b) => text(a.ownerName ?? "", b.ownerName ?? ""),
      createdAt: (a, b) => a.createdAt - b.createdAt,
      updatedAt: (a, b) => a.updatedAt - b.updatedAt,
    }
    // 同じ値の行の順を毎回同じにする（ID の順）
    return [...rows].sort((a, b) => compare[sort.key](a, b) * dir || a.id.localeCompare(b.id))
  }

  function validateQuery(q: CustomerListQuery) {
    if (!Number.isInteger(q.page.index) || q.page.index < 0 || !Number.isInteger(q.page.size) || q.page.size < 1 || q.page.size > 200) {
      throw new Reject("invalid", "ページの指定が正しくありません。", { code: "invalid-page" })
    }
  }

  /** 担当者にできるか：組織の有効なメンバーで、その顧客を閲覧できること（閲覧できない顧客の担当者にしない） */
  function ownerProblem(auth: Authorized, ownerId: UserId, restricted: boolean): string | null {
    const m = core.memberOf(ownerId, auth.workspace.id)
    if (!m || m.status !== "active") return "担当者は、この組織の有効なメンバーから選んでください"
    if (!core.canViewCustomer(ownerId, auth.workspace.id, { workspaceId: auth.workspace.id, restricted })) return "この顧客を閲覧できないメンバーは、担当者にできません"
    return null
  }

  /** 入力の検証。問題があれば Reject（invalid）。会社名の重複は、同じ組織の中で確かめる */
  function validateValues(auth: Authorized, values: Partial<CustomerValues>, exceptId: CustomerId | null, restricted = false) {
    const errors: Record<string, string> = {}
    if (values.name !== undefined) {
      const name = values.name.trim()
      if (!name) errors.name = "会社名を入力してください"
      else if (name.length > 80) errors.name = "会社名は 80 文字以内で入力してください"
      else if (data().customers.some((c) => c.workspaceId === auth.workspace.id && c.id !== exceptId && normalizeName(c.name) === normalizeName(name))) errors.name = "同じ会社名の顧客が登録されています"
    }
    if (values.region !== undefined && !regions.includes(values.region)) errors.region = "地域を選んでください"
    if (values.email !== undefined && values.email.trim() !== "" && !validEmail(values.email.trim())) errors.email = "メールアドレスの形式が正しくありません"
    if (values.ownerId !== undefined && values.ownerId !== null) {
      const problem = ownerProblem(auth, values.ownerId, restricted)
      if (problem) errors.ownerId = problem
    }
    if (values.note !== undefined && values.note.length > 2000) errors.note = "メモは 2,000 文字以内で入力してください"
    if (Object.keys(errors).length > 0) {
      throw new Reject("invalid", "入力した内容を保存できませんでした。", { code: errors.name?.startsWith("同じ会社名") ? "duplicate-name" : "validation", fieldErrors: errors })
    }
  }

  const display = (field: keyof CustomerValues, value: unknown): string | null => {
    if (value === null || value === undefined || value === "") return null
    if (field === "region") return regionLabels[value as Region]
    if (field === "ownerId") return core.userOf(value as UserId)?.name ?? null
    return String(value)
  }

  function notifyOwner(event: BusinessEvent, c: Customer, actorId: UserId) {
    if (c.ownerId && c.ownerId !== actorId) {
      core.notify({ eventId: event.id, workspaceId: c.workspaceId, userId: c.ownerId, type: "business", title: `${c.name}の担当者に設定されました`, target: { kind: "customer", id: c.id, label: c.name } })
    }
  }

  // ------------------------------------------------------------ 契約
  function toContractView(k: Contract, today: DateString): ContractView {
    const seg = segmentOn(k, today) ?? k.segments[k.segments.length - 1]
    const state: ContractView["state"] = k.startDate > today ? "scheduled" : k.endDate !== null && k.endDate <= today ? "ended" : k.endDate !== null ? "ending" : "active"
    return { ...k, state, planId: seg.planId, fee: seg.fee }
  }

  function contractsOf(auth: Authorized, customerId: CustomerId): ContractView[] {
    const today = core.todayIn(auth.workspace.id)
    return data()
      .contracts.filter((k) => k.workspaceId === auth.workspace.id && k.customerId === customerId)
      .map((k) => toContractView(k, today))
      .sort((a, b) => b.startDate.localeCompare(a.startDate) || b.id.localeCompare(a.id))
  }

  function findContract(auth: Authorized, id: ContractId): { contract: Contract; customer: Customer } {
    const contract = data().contracts.find((k) => k.id === id && k.workspaceId === auth.workspace.id)
    const customer = contract ? data().customers.find((c) => c.id === contract.customerId) : undefined
    if (!contract || !customer || !canSee(auth, customer)) throw new Reject("not-found", "契約が見つかりません。", { code: "contract-not-found" })
    return { contract, customer }
  }

  function validatePlan(planId: PlanId, extraSeats: number) {
    const plan = data().plans.find((p) => p.id === planId)
    if (!plan) throw new Reject("invalid", "プランを選んでください。", { code: "validation", fieldErrors: { planId: "プランを選んでください" } })
    if (!Number.isInteger(extraSeats) || extraSeats < 0 || extraSeats > plan.maxExtraSeats) {
      throw new Reject("invalid", "追加の席数が正しくありません。", { code: "validation", fieldErrors: { extraSeats: `追加の席数は 0〜${plan.maxExtraSeats} の整数で入力してください` } })
    }
    return plan
  }

  const customers = {
    list(scope: RequestScope, query: CustomerListQuery, options?: RequestOptions): Promise<CustomerListPage> {
      return core.query({ kind: "customers.list", component: "customers", key: JSON.stringify(query), payload: query, signal: options?.signal }, scope, { permissions: ["customers.view"] }, (auth) => {
        validateQuery(query)
        const all = sortRows(filterRows(auth, query.search, query.filters), query.sort, auth)
        const lastPage = Math.max(0, Math.ceil(all.length / query.page.size) - 1)
        const pageIndex = Math.min(query.page.index, lastPage)
        const offset = pageIndex * query.page.size
        return { rows: all.slice(offset, offset + query.page.size), total: all.length, pageIndex, offset, fetchedAt: core.now(), dataVersion: data().dataVersions[auth.workspace.id] }
      })
    },

    /** 条件に一致するすべての ID（全件の選択の対象を、実行の前に固定するために使う） */
    matchingIds(scope: RequestScope, query: Pick<CustomerListQuery, "search" | "filters">, options?: RequestOptions): Promise<{ ids: CustomerId[]; total: number; fetchedAt: number }> {
      return core.query({ kind: "customers.matching-ids", component: "customers", key: JSON.stringify(query), payload: query, signal: options?.signal }, scope, { permissions: ["customers.view"] }, (auth) => {
        const ids = filterRows(auth, query.search, query.filters).map((r) => r.id)
        return { ids, total: ids.length, fetchedAt: core.now() }
      })
    },

    /** 詳細。存在しない、ほかの組織の、または閲覧できない顧客は null */
    get(scope: RequestScope, id: CustomerId, options?: RequestOptions): Promise<CustomerDetail | null> {
      return core.query({ kind: "customers.get", component: "customers", key: id, signal: options?.signal }, scope, { permissions: ["customers.view"] }, (auth) => {
        const c = data().customers.find((x) => x.id === id)
        if (!c || !canSee(auth, c)) return null
        return { customer: toRow(c, summaries(auth)), contracts: core.can(auth, "contracts.view") ? contractsOf(auth, id) : null, fetchedAt: core.now() }
      })
    },

    /** 複数の顧客の現在の状態（結果が不明の一括操作の照会に使う）。閲覧できない、存在しない ID は null */
    states(scope: RequestScope, ids: CustomerId[], options?: RequestOptions): Promise<Record<CustomerId, { status: CustomerStatus; ownerId: UserId | null; version: number } | null>> {
      return core.query({ kind: "customers.states", component: "customers", key: ids.join(","), payload: ids, signal: options?.signal }, scope, { permissions: ["customers.view"] }, (auth) =>
        Object.fromEntries(
          ids.map((id) => {
            const c = data().customers.find((x) => x.id === id)
            return [id, c && canSee(auth, c) ? { status: c.status, ownerId: c.ownerId, version: c.version } : null]
          })
        )
      )
    },

    /** 会社名の重複の確認（登録と編集のフォームの非同期の検証） */
    checkName(scope: RequestScope, input: { name: string; exceptId?: CustomerId }, options?: RequestOptions): Promise<{ available: boolean }> {
      return core.query({ kind: "customers.check-name", component: "customers", key: input.name, payload: input, signal: options?.signal }, scope, { permissions: ["customers.view"] }, (auth) => ({
        // 閲覧できない顧客との重複も「使えない」と返す（名前だけの確認で、ほかの項目は返さない）
        available: !data().customers.some((c) => c.workspaceId === auth.workspace.id && c.id !== input.exceptId && normalizeName(c.name) === normalizeName(input.name)),
      }))
    },

    /**
     * 担当者に選べるメンバー（この組織の有効なメンバーで、顧客を閲覧できる人）。
     * canViewRestricted が false のメンバーは、閲覧を限った顧客の担当者にできない
     */
    owners(scope: RequestScope, options?: RequestOptions): Promise<{ id: UserId; name: string; canViewRestricted: boolean }[]> {
      return core.query({ kind: "customers.owners", component: "customers", key: "owners", signal: options?.signal }, scope, { permissions: ["customers.view"] }, (auth) =>
        data()
          .members.filter((m) => m.workspaceId === auth.workspace.id && m.status === "active" && core.canViewCustomer(m.userId, auth.workspace.id, { workspaceId: auth.workspace.id, restricted: false }))
          .map((m) => ({ id: m.userId, name: core.userOf(m.userId)?.name ?? "", canViewRestricted: core.canViewCustomer(m.userId, auth.workspace.id, { workspaceId: auth.workspace.id, restricted: true }) }))
      )
    },

    /** 業務の履歴（顧客と、その契約の業務イベント）。新しい順。発生した時点の値を返す */
    activity(scope: RequestScope, id: CustomerId, page: { limit?: number; before?: string } = {}, options?: RequestOptions): Promise<ActivityPage> {
      return core.query({ kind: "customers.activity", component: "customers", key: id, payload: page, signal: options?.signal }, scope, { permissions: ["customers.view"] }, (auth) => {
        findVisible(auth, id)
        const limit = page.limit ?? 20
        // 契約の業務イベント（月額、プラン、解約の理由を含む）は、contracts.view の権限がある場合だけ返す
        const withContracts = core.can(auth, "contracts.view")
        const all = data()
          .events.filter((e) => e.workspaceId === auth.workspace.id && ((e.target?.kind === "customer" && e.target.id === id) || (withContracts && e.target?.kind === "contract" && e.target.customerId === id)))
          .sort((a, b) => b.at - a.at || b.id.localeCompare(a.id))
        const start = page.before ? all.findIndex((e) => e.id === page.before) + 1 : 0
        return { items: all.slice(start, start + limit), hasMore: all.length > start + limit }
      })
    },

    create(scope: RequestScope, values: CustomerValues, options: MutationOptions): Promise<MutationResult<CustomerRow>> {
      return core.mutate({ kind: "customers.create", component: "customers", key: "new", operationId: options.operationId, payload: values, signal: options.signal }, scope, { permissions: ["customers.create"] }, (auth) => {
        validateValues(auth, values, null)
        const t = core.now()
        const c: Customer = {
          id: core.nextId("customer", "cus"),
          workspaceId: auth.workspace.id,
          name: values.name.trim(),
          region: values.region,
          ownerId: values.ownerId,
          status: "active",
          contactName: values.contactName.trim(),
          email: values.email.trim(),
          phone: values.phone.trim(),
          note: values.note,
          restricted: false,
          source: "manual",
          createdAt: t,
          updatedAt: t,
          version: 1,
        }
        data().customers.push(c)
        const event = core.recordEvent({ workspaceId: c.workspaceId, type: "customer.created", actorId: auth.user.id, target: { kind: "customer", id: c.id, label: c.name }, summary: "顧客を登録", operationId: options.operationId })
        notifyOwner(event, c, auth.user.id)
        core.bumpData(c.workspaceId, "customer", [c.id])
        return toRow(c, summaries(auth))
      })
    },

    update(scope: RequestScope, input: { id: CustomerId; expectedVersion: number; patch: Partial<CustomerValues> }, options: MutationOptions): Promise<MutationResult<CustomerRow>> {
      return core.mutate({ kind: "customers.update", component: "customers", key: input.id, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["customers.edit"] }, (auth) => {
        const c = findVisible(auth, input.id)
        core.checkVersion(c, input.expectedVersion, toRow(c, summaries(auth)))
        validateValues(auth, input.patch, c.id, c.restricted)
        const changes: BusinessEvent["changes"] = []
        const ownerBefore = c.ownerId
        for (const field of Object.keys(fieldLabels) as (keyof CustomerValues)[]) {
          const next = input.patch[field]
          if (next === undefined) continue
          const value = typeof next === "string" && field !== "note" ? next.trim() : next
          if (c[field] === value) continue
          changes.push({ field, label: fieldLabels[field], before: display(field, c[field]), after: display(field, value) })
          ;(c as Record<string, unknown>)[field] = value
        }
        // 値が変わらない保存も、版を進めない（変更なしの保存を競合の原因にしない）
        if (changes.length > 0) {
          c.version += 1
          c.updatedAt = core.now()
          const event = core.recordEvent({ workspaceId: c.workspaceId, type: "customer.updated", actorId: auth.user.id, target: { kind: "customer", id: c.id, label: c.name }, summary: `${changes.map((x) => x.label).join("、")}を変更`, changes, operationId: options.operationId })
          if (c.ownerId !== ownerBefore) notifyOwner(event, c, auth.user.id)
          core.bumpData(c.workspaceId, "customer", [c.id])
        }
        return toRow(c, summaries(auth))
      })
    },

    /** 削除とアーカイブの影響（確認の表示に使う） */
    deletionImpact(scope: RequestScope, id: CustomerId, options?: RequestOptions): Promise<CustomerDeletionImpact> {
      return core.query({ kind: "customers.deletion-impact", component: "customers", key: id, signal: options?.signal }, scope, { permissions: ["customers.view"] }, (auth) => {
        const c = findVisible(auth, id)
        const contracts = contractsOf(auth, id)
        // 契約の件数は、contracts.view の権限がある場合だけ返す（一覧と詳細の、契約から求めた項目と同じ）
        const withContracts = core.can(auth, "contracts.view")
        return {
          contracts: withContracts ? contracts.length : null,
          activeContracts: withContracts ? contracts.filter((k) => k.state === "active" || k.state === "ending").length : null,
          applications: data().applications.filter((a) => a.customerId === id).length,
          canDelete: contracts.length === 0,
          canArchive: c.status === "active",
        }
      })
    },

    archive: (scope: RequestScope, input: { id: CustomerId; expectedVersion: number }, options: MutationOptions) => setStatus("customers.archive", scope, input, "archived", options),
    restore: (scope: RequestScope, input: { id: CustomerId; expectedVersion: number }, options: MutationOptions) => setStatus("customers.restore", scope, input, "active", options),

    /** 削除。契約の記録がある顧客は削除できない（過去の集計が変わるため）。取り消せない */
    delete(scope: RequestScope, input: { id: CustomerId; expectedVersion: number }, options: MutationOptions): Promise<MutationResult<{ id: CustomerId }>> {
      return core.mutate({ kind: "customers.delete", component: "customers", key: input.id, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["customers.delete"] }, (auth) => {
        const c = findVisible(auth, input.id)
        core.checkVersion(c, input.expectedVersion, toRow(c, summaries(auth)))
        if (data().contracts.some((k) => k.customerId === c.id)) {
          throw new Reject("precondition", "契約の記録がある顧客は削除できません。一覧に表示しない場合は、アーカイブしてください。", { code: "has-contracts" })
        }
        core.removeCustomer(c)
        for (const a of data().applications) if (a.customerId === c.id) a.customerId = null
        core.recordEvent({ workspaceId: c.workspaceId, type: "customer.deleted", actorId: auth.user.id, target: { kind: "customer", id: c.id, label: c.name }, summary: "顧客を削除", operationId: options.operationId })
        core.bumpData(c.workspaceId, "customer", [c.id])
        return { id: c.id }
      })
    },

    /**
     * 一括操作。対象の ID は、実行の前に画面が固定したものを渡す（検索条件を渡して、サーバーで対象を決め直さない）。
     * 対象ごとの結果を返す。成功した対象を、再実行でもう一度処理しない（同じ状態への変更は成功として扱う）。
     */
    bulk(scope: RequestScope, input: { ids: CustomerId[]; action: CustomerBulkAction }, options: MutationOptions): Promise<BatchResult> {
      const permission = input.action.type === "assign-owner" ? "customers.edit" : "customers.delete"
      return core.mutateBatch({ kind: "customers.bulk", component: "customers", key: input.action.type, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: [permission] }, (auth) => {
        const action = input.action
        if (action.type === "assign-owner" && action.ownerId !== null) {
          const problem = ownerProblem(auth, action.ownerId, false)
          if (problem) throw new Reject("invalid", `${problem}。`, { code: "validation" })
        }
        const changed: CustomerId[] = []
        const apply = (c: Customer) => {
          if (action.type === "assign-owner") {
            if (c.ownerId === action.ownerId) return
            const before = display("ownerId", c.ownerId)
            c.ownerId = action.ownerId
            const event = core.recordEvent({ workspaceId: c.workspaceId, type: "customer.updated", actorId: auth.user.id, target: { kind: "customer", id: c.id, label: c.name }, summary: "担当者を変更", changes: [{ field: "ownerId", label: "担当者", before, after: display("ownerId", c.ownerId) }], operationId: options.operationId })
            notifyOwner(event, c, auth.user.id)
          } else {
            const next: CustomerStatus = action.type === "archive" ? "archived" : "active"
            if (c.status === next) return
            c.status = next
            core.recordEvent({ workspaceId: c.workspaceId, type: next === "archived" ? "customer.archived" : "customer.restored", actorId: auth.user.id, target: { kind: "customer", id: c.id, label: c.name }, summary: next === "archived" ? "顧客をアーカイブ" : "顧客のアーカイブを解除", operationId: options.operationId })
          }
          c.version += 1
          c.updatedAt = core.now()
          changed.push(c.id)
        }
        const items = input.ids.map((id): ItemResult => {
          const c = data().customers.find((x) => x.id === id)
          if (!c || !canSee(auth, c)) return { id, outcome: "failed", reason: "not-found", message: "顧客が見つかりません", retryable: false }
          if (action.type === "assign-owner" && action.ownerId !== null) {
            const problem = ownerProblem(auth, action.ownerId, c.restricted)
            if (problem) return { id, outcome: "failed", reason: "invalid", message: problem, retryable: false }
          }
          const forced = itemOutcomes.get(id)
          if (forced) itemOutcomes.delete(id)
          if (forced === "failed") return { id, outcome: "failed", reason: "failed", message: "ほかの処理と重なったため、変更できませんでした", retryable: true }
          if (forced === "unknown") {
            if (settings.unknownApplied) apply(c)
            return { id, outcome: "unknown", message: "結果を受け取れませんでした" }
          }
          apply(c)
          return { id, outcome: "succeeded" }
        })
        if (changed.length > 0) core.bumpData(auth.workspace.id, "customer", changed)
        return items
      })
    },

    /** 書き出しの対象の行。選んだ ID か、検索条件のどちらかを渡す（選択の書き出しを、暗黙に全件へ広げない） */
    export(scope: RequestScope, target: { ids: CustomerId[] } | Pick<CustomerListQuery, "search" | "filters" | "sort">, options?: RequestOptions): Promise<{ rows: CustomerRow[]; exportedAt: number }> {
      return core.query({ kind: "customers.export", component: "customers", key: JSON.stringify(target), payload: target, signal: options?.signal }, scope, { permissions: ["customers.export"], feature: "export" }, (auth) => {
        const summary = summaries(auth)
        const rows =
          "ids" in target
            ? data()
                .customers.filter((c) => target.ids.includes(c.id) && canSee(auth, c))
                .map((c) => toRow(c, summary))
            : sortRows(filterRows(auth, target.search, target.filters), target.sort, auth)
        return { rows, exportedAt: core.now() }
      })
    },
  }

  function setStatus(kind: string, scope: RequestScope, input: { id: CustomerId; expectedVersion: number }, status: CustomerStatus, options: MutationOptions): Promise<MutationResult<CustomerRow>> {
    return core.mutate({ kind, component: "customers", key: input.id, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["customers.delete"] }, (auth) => {
      const c = findVisible(auth, input.id)
      core.checkVersion(c, input.expectedVersion, toRow(c, summaries(auth)))
      if (c.status !== status) {
        c.status = status
        c.version += 1
        c.updatedAt = core.now()
        core.recordEvent({ workspaceId: c.workspaceId, type: status === "archived" ? "customer.archived" : "customer.restored", actorId: auth.user.id, target: { kind: "customer", id: c.id, label: c.name }, summary: status === "archived" ? "顧客をアーカイブ" : "顧客のアーカイブを解除", operationId: options.operationId })
        core.bumpData(c.workspaceId, "customer", [c.id])
      }
      return toRow(c, summaries(auth))
    })
  }

  const contracts = {
    list(scope: RequestScope, input: { customerId: CustomerId }, options?: RequestOptions): Promise<ContractView[]> {
      return core.query({ kind: "contracts.list", component: "customers", key: input.customerId, signal: options?.signal }, scope, { permissions: ["contracts.view"] }, (auth) => {
        findVisible(auth, input.customerId)
        return contractsOf(auth, input.customerId)
      })
    },

    /**
     * 契約の登録。登録の直前に、顧客（存在、状態、版）、プラン、月額、開始日、権限を、サーバーが確かめ直す。
     * 月額は、サーバーがプランと追加の席数から求める（画面が送った金額を使わない）。
     */
    create(scope: RequestScope, input: ContractInput, options: MutationOptions): Promise<MutationResult<ContractView>> {
      return core.mutate({ kind: "contracts.create", component: "customers", key: input.customerId, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["contracts.manage"] }, (auth) => {
        const c = findVisible(auth, input.customerId)
        if (input.expectedCustomerVersion !== undefined) core.checkVersion(c, input.expectedCustomerVersion, toRow(c, summaries(auth)))
        if (c.status !== "active") throw new Reject("precondition", "アーカイブ済みの顧客には、契約を登録できません。", { code: "customer-archived" })
        validatePlan(input.planId, input.extraSeats)
        if (!contractTerms.includes(input.term)) throw new Reject("invalid", "契約期間を選んでください。", { code: "validation", fieldErrors: { term: "契約期間を選んでください" } })
        const today = core.todayIn(auth.workspace.id)
        if (!isDateString(input.startDate) || input.startDate < addDays(today, -31) || input.startDate > addDays(today, 366)) {
          throw new Reject("invalid", "開始日が正しくありません。", { code: "validation", fieldErrors: { startDate: "開始日は、31 日前から 1 年後までの日付を入力してください" } })
        }
        const t = core.now()
        const fee = quoteFee(input.planId, input.extraSeats)
        const k: Contract = {
          id: core.nextId("contract", "con"),
          workspaceId: auth.workspace.id,
          customerId: c.id,
          term: input.term,
          startDate: input.startDate,
          endDate: null,
          cancelReason: null,
          segments: [{ from: input.startDate, planId: input.planId, extraSeats: input.extraSeats, fee }],
          createdAt: t,
          updatedAt: t,
          version: 1,
        }
        data().contracts.push(k)
        const event = core.recordEvent({
          workspaceId: k.workspaceId,
          type: "contract.created",
          actorId: auth.user.id,
          target: { kind: "contract", id: k.id, customerId: c.id, label: c.name },
          // 月額は変更の行（changes）で示すため、要約では繰り返さない（README 原則 04。changes は記録のデータで、表示のために変えない）
          summary: `${planName(input.planId)}（${termLabels[input.term]}）の契約を登録`,
          changes: [{ field: "fee", label: "月額", before: null, after: yen(fee) }],
          operationId: options.operationId,
        })
        if (c.ownerId && c.ownerId !== auth.user.id) {
          core.notify({ eventId: event.id, workspaceId: c.workspaceId, userId: c.ownerId, type: "business", title: `${c.name}の契約が登録されました`, target: { kind: "customer", id: c.id, label: c.name }, requires: ["contracts.view"] })
        }
        core.bumpData(k.workspaceId, "contract", [k.id])
        return toContractView(k, today)
      })
    },

    /** プランと席数の変更（月額の変更）。effectiveDate の日から新しい月額になる */
    changePlan(scope: RequestScope, input: { id: ContractId; expectedVersion: number; planId: PlanId; extraSeats: number; effectiveDate: DateString }, options: MutationOptions): Promise<MutationResult<ContractView>> {
      return core.mutate({ kind: "contracts.change-plan", component: "customers", key: input.id, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["contracts.manage"] }, (auth) => {
        const { contract: k, customer: c } = findContract(auth, input.id)
        const today = core.todayIn(auth.workspace.id)
        core.checkVersion(k, input.expectedVersion, toContractView(k, today))
        if (k.endDate !== null) throw new Reject("precondition", "解約した契約は変更できません。", { code: "contract-ended" })
        validatePlan(input.planId, input.extraSeats)
        const last = k.segments[k.segments.length - 1]
        // 31 日より前の日付には遡れない（契約の登録と同じ規則。確定した月の集計を、後から変えない）
        if (!isDateString(input.effectiveDate) || input.effectiveDate <= last.from || input.effectiveDate < addDays(today, -31) || input.effectiveDate > addDays(today, 366)) {
          throw new Reject("invalid", "変更日が正しくありません。", { code: "validation", fieldErrors: { effectiveDate: "変更日は、前の変更より後で、31 日前から 1 年後までの日付を入力してください" } })
        }
        const fee = quoteFee(input.planId, input.extraSeats)
        if (last.planId === input.planId && last.fee === fee) throw new Reject("invalid", "プランと席数が変わっていません。", { code: "unchanged" })
        k.segments.push({ from: input.effectiveDate, planId: input.planId, extraSeats: input.extraSeats, fee })
        k.version += 1
        k.updatedAt = core.now()
        const planChanged = last.planId !== input.planId
        core.recordEvent({
          workspaceId: k.workspaceId,
          type: "contract.plan-changed",
          actorId: auth.user.id,
          target: { kind: "contract", id: k.id, customerId: c.id, label: c.name },
          summary: planChanged ? `プランを${planName(last.planId)}から${planName(input.planId)}に変更` : `月額を ${yen(last.fee)} から ${yen(fee)} に変更`,
          changes: [...(planChanged ? [{ field: "planId", label: "プラン", before: planName(last.planId), after: planName(input.planId) }] : []), { field: "fee", label: "月額", before: yen(last.fee), after: yen(fee) }],
          operationId: options.operationId,
        })
        core.bumpData(k.workspaceId, "contract", [k.id])
        return toContractView(k, today)
      })
    },

    /** 解約。endDate の日から無効になる（未来の日付は、解約の予定）。顧客の記録は残る */
    cancel(scope: RequestScope, input: { id: ContractId; expectedVersion: number; endDate: DateString; reason: string }, options: MutationOptions): Promise<MutationResult<ContractView>> {
      return core.mutate({ kind: "contracts.cancel", component: "customers", key: input.id, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["contracts.manage"] }, (auth) => {
        const { contract: k, customer: c } = findContract(auth, input.id)
        const today = core.todayIn(auth.workspace.id)
        core.checkVersion(k, input.expectedVersion, toContractView(k, today))
        if (k.endDate !== null) throw new Reject("precondition", "この契約は、すでに解約されています。", { code: "contract-ended" })
        const last = k.segments[k.segments.length - 1]
        if (!isDateString(input.endDate) || input.endDate <= last.from || input.endDate < addDays(today, -31) || input.endDate > addDays(today, 366)) {
          throw new Reject("invalid", "解約の発効日が正しくありません。", { code: "validation", fieldErrors: { endDate: "解約の発効日は、契約の開始と最後の変更より後で、31 日前から 1 年後までの日付を入力してください" } })
        }
        k.endDate = input.endDate
        k.cancelReason = input.reason.trim() || null
        k.version += 1
        k.updatedAt = core.now()
        const event = core.recordEvent({
          workspaceId: k.workspaceId,
          type: "contract.cancelled",
          actorId: auth.user.id,
          target: { kind: "contract", id: k.id, customerId: c.id, label: c.name },
          summary: `契約を解約（理由：${k.cancelReason ?? "未記入"}）`,
          changes: [{ field: "endDate", label: "解約の発効日", before: null, after: input.endDate }],
          operationId: options.operationId,
        })
        if (c.ownerId && c.ownerId !== auth.user.id) {
          core.notify({ eventId: event.id, workspaceId: c.workspaceId, userId: c.ownerId, type: "business", title: `${c.name}の契約が解約されました`, target: { kind: "customer", id: c.id, label: c.name }, requires: ["contracts.view"] })
        }
        core.bumpData(k.workspaceId, "contract", [k.id])
        return toContractView(k, today)
      })
    },
  }

  return {
    customers,
    contracts,
    /** 検証用の操作（シナリオの制御） */
    control: {
      /** 一括操作で、その ID の次の処理の結果を決める（1 回だけ）。unknown は、処理したかを unknownApplied で決める */
      setItemOutcome(id: CustomerId, outcome: "failed" | "unknown" | null) {
        if (outcome === null) itemOutcomes.delete(id)
        else itemOutcomes.set(id, outcome)
      },
      settings,
      reset() {
        itemOutcomes.clear()
        settings.unknownApplied = true
      },
    },
  }
}
