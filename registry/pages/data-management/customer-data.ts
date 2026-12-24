// Flow Design Pages / Data Management：4 つの Page（Data List、Record Detail、Record Create、Record Edit）が共有する型と、
// 表示と権限の判断の補助。資料は docs/web/pages/data-management.md を参照。
//
// - Page は、ここで定めた型のデータとコールバックを受け取る。データの取得、保存、移動、ルーター、冪等キーは製品の責務である。
// - 顧客（取引先の企業）と契約は、別のデータである。顧客の登録、変更、アーカイブは、契約と月額の集計を変えない。
//   契約から求める値（契約の状態、月額、契約数、プラン）は、契約を閲覧する権限がない利用者には null（確認できない）で受け取る。
//   null を、0 や「契約なし」と同じ表示にしない。
// - 地域、プラン、担当者の名前は、製品のデータ（選択肢）として受け取る。Page は、特定の製品の値を持たない。

import { decideAccess, isTemporaryRestriction, presentAction, resolveContentAccess, restrictionText, type AccessSnapshot, type ActionPresentation, type RestrictionKind } from "@/patterns/access-decision"
import { getMutationAvailability, type ConnectivityStatus } from "@/patterns/system-status"

// ---------------------------------------------------------------- データ
/** 契約の状態（契約から求めた値）。none：契約したことがない、active：契約中、ended：すべて解約済み */
export type CustomerStanding = "none" | "active" | "ended"
/** 記録の状態。契約の状態とは別 */
export type CustomerRecordStatus = "active" | "archived"

export type Option = { value: string; label: string }
/** 担当者の選択肢。閲覧を限った顧客の担当者にできるか（canViewRestricted）を持つ */
export type OwnerOption = Option & { canViewRestricted: boolean }

export type CustomerRecord = {
  id: string
  /** 会社名 */
  name: string
  /** 地域（選択肢の value） */
  region: string
  ownerId: string | null
  ownerName: string | null
  status: CustomerRecordStatus
  /** 閲覧を限った顧客 */
  restricted: boolean
  /** 契約から求めた値。契約を閲覧する権限がない場合は null（確認できない） */
  standing: CustomerStanding | null
  /** 今日の時点の月額の合計（円）。契約中でなければ 0。権限がない場合は null */
  mrr: number | null
  activeContracts: number | null
  planIds: string[] | null
  contactName: string
  email: string
  phone: string
  note: string
  createdAt: number
  updatedAt: number
  /** 記録の版。変更の要求に渡し、ほかの人の変更を検出する */
  version: number
}

export type CustomerFilters = {
  /** 記録の状態。既定は active（アーカイブ済みを含めない） */
  status: CustomerRecordStatus | "all"
  /** 空の配列は「すべて」 */
  standing: CustomerStanding[]
  regions: string[]
  /** 担当者。"unassigned" は担当者が未設定 */
  ownerIds: string[]
  planIds: string[]
}
export const defaultCustomerFilters: CustomerFilters = { status: "active", standing: [], regions: [], ownerIds: [], planIds: [] }
export const UNASSIGNED = "unassigned"

export type CustomerSortKey = "name" | "standing" | "mrr" | "region" | "owner" | "createdAt" | "updatedAt"

/** 一覧の 1 ページ。pageIndex は実際に返したページ（要求したページが最後のページより後の場合は、最後のページ） */
export type CustomerListPage = { rows: CustomerRecord[]; total: number; pageIndex: number; fetchedAt: number }

/** 登録と編集のフォームの値 */
export type CustomerValues = {
  name: string
  region: string
  ownerId: string | null
  contactName: string
  email: string
  phone: string
  note: string
}
export const emptyCustomerValues: CustomerValues = { name: "", region: "", ownerId: null, contactName: "", email: "", phone: "", note: "" }
export const valuesOfRecord = (r: CustomerRecord): CustomerValues => ({ name: r.name, region: r.region, ownerId: r.ownerId, contactName: r.contactName, email: r.email, phone: r.phone, note: r.note })

/** 契約（詳細の関連情報）。プランと期間の名前は製品が渡す */
export type ContractSummary = {
  id: string
  planLabel: string
  termLabel: string
  /** 今日の時点の月額（円） */
  fee: number
  /** scheduled：開始日が未来。ending：解約の予定がある（今日はまだ有効）。ended：解約済み */
  state: "scheduled" | "active" | "ending" | "ended"
  startDate: string
  endDate: string | null
}

export type CustomerDetail = {
  record: CustomerRecord
  /** 契約（新しい順）。契約を閲覧する権限がない場合は null（0 件と区別する） */
  contracts: ContractSummary[] | null
  fetchedAt: number
}

/** 業務の履歴の 1 件。発生した時点の値（要約、変更の前後、操作した人の名前）を持つ。現在の値で書き換えない */
export type ActivityItem = {
  id: string
  at: number
  actorName: string | null
  summary: string
  /** 変更の前後の値。日付は "YYYY-MM-DD" で渡す（Page が契約の表と同じ日付の形で示す）。null は未設定 */
  changes: { label: string; before: string | null; after: string | null }[]
}
export type ActivityPage = { items: ActivityItem[]; hasMore: boolean }

/** 削除とアーカイブの影響。契約の件数は、契約を閲覧する権限がない場合は null */
export type DeletionImpact = { contracts: number | null; activeContracts: number | null; applications: number; canDelete: boolean; canArchive: boolean }

/**
 * 変更の要求の結果（確定したもの）。結果がわからない場合（応答が届かない、時間切れ）は、製品のコールバックが例外を投げる。
 * conflict：ほかの人が先に変更した。current は、閲覧できる場合の、現在保存されている内容
 */
export type MutationOutcome<T> =
  | { status: "success"; value: T }
  | { status: "invalid"; message: string; fieldErrors?: Partial<Record<keyof CustomerValues, string>> }
  | { status: "conflict"; message: string; current: CustomerRecord | null }
  | { status: "failed"; message: string }

/**
 * 結果がわからない要求の照会の結果。applied：処理されていた（value は、現在の権限で示せない場合 null）。
 * rejected：処理されていなかった（拒否されていた）。not-received：届いていない（同じ内容をもう一度送れる）
 */
export type UnknownResolution<T> = { state: "applied"; value: T | null } | { state: "rejected"; message: string } | { state: "not-received" }

// ---------------------------------------------------------------- 表示
export const standingLabels: Record<CustomerStanding, string> = { active: "契約中", ended: "解約済み", none: "契約なし" }
export const statusLabels: Record<CustomerRecordStatus, string> = { active: "有効", archived: "アーカイブ済み" }
/** 権限がなく確認できない値（0 や「契約なし」と区別する） */
export const UNAVAILABLE = "確認できません"

const yenFormat = new Intl.NumberFormat("ja-JP")
export const formatYen = (n: number, locale: "ja" | "en" = "ja") => locale === "en" ? new Intl.NumberFormat("en-US", { style: "currency", currency: "JPY", maximumFractionDigits: 0 }).format(n) : `${yenFormat.format(n)}円`
export const formatCount = (n: number, locale: "ja" | "en" = "ja") => (locale === "en" ? new Intl.NumberFormat("en-US") : yenFormat).format(n)
export const labelOf = (options: readonly Option[], value: string | null | undefined) => (value ? (options.find((o) => o.value === value)?.label ?? value) : "")

/** 日時の表示。タイムゾーンは製品が渡す（組織のタイムゾーン）。省略した場合は利用者の環境 */
export function formatDateTime(epochMs: number, timeZone?: string, withTime = true, locale: "ja" | "en" = "ja") {
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "ja-JP", { timeZone, year: "numeric", month: "numeric", day: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) }).format(epochMs)
}
/** "YYYY-MM-DD" の表示（日時の表示と同じ形。例：2026/11/25） */
export function formatDateString(date: string, locale: "ja" | "en" = "ja") {
  const [y, m, d] = date.split("-").map(Number)
  return locale === "en" ? `${m}/${d}/${y}` : `${y}/${m}/${d}`
}

// ---------------------------------------------------------------- 権限
/** 操作の名前と、製品の権限の ID の対応。Page は権限の ID を持たない（製品が渡す） */
export type DataManagementPermissions = {
  view: string
  create: string
  edit: string
  /** アーカイブ、アーカイブの解除、削除 */
  archive: string
  export: string
  /** 契約を閲覧する（契約から求めた値と、契約の一覧） */
  viewContracts: string
  /** 契約を登録する（詳細から契約の登録へ移る入口） */
  manageContracts?: string
}

/** 認可の入力。access は Registry の useAccess の戻り値（latest を持つ） */
export type AccessInput = {
  /** Display language; existing integrations continue to default to Japanese. */
  locale?: "ja" | "en"
  access: AccessSnapshot<string, string> & {
    latest: () => AccessSnapshot<string, string>
    /** 権限を取得し直す（useAccess の reload）。渡すと、権限を確認できない間、「権限を再確認」を示す */
    reload?: () => void
  }
  permissions: DataManagementPermissions
  /** 権限の ID の表示名（理由の文に使う） */
  permissionLabel: (permission: string) => string
  /** 接続の状態（Registry の useConnectivity）。省略した場合は online。変更の操作だけを止める（閲覧は止めない） */
  connectivity?: ConnectivityStatus
}

export type ActionName = Exclude<keyof DataManagementPermissions, "view" | "viewContracts">
export type Permit = { allowed: boolean; reason: string | null; presentation: ActionPresentation<string, string> }

const connectivityText = {
  offline: "オフラインのため操作できません。接続が戻ると操作できます",
  connecting: "接続を確認しています。確認できるまで操作できません",
  unconfirmed: "接続を確認しています。確認できるまで操作できません",
  outage: "障害のため、いまは操作できません",
  maintenance: "メンテナンス中のため、いまは操作できません",
} as const

/** 操作の可否と理由の文。権限（decideAccess）と接続（getMutationAvailability）を合わせて判断する。表示のための判断であり、実行の直前に permitLatest で確かめ直す */
export function permitOf(input: AccessInput, action: ActionName, snapshot: AccessSnapshot<string, string> = input.access): Permit {
  const permission = input.permissions[action]
  // 製品が権限を対応させていない操作（契約の登録の入口など）は、置かない
  if (!permission) return { allowed: false, reason: null, presentation: { mode: "hidden", reason: { kind: "authorization", missing: [] } } }
  const decision = decideAccess(snapshot, { permissions: [permission] })
  const presentation = presentAction(decision, { relevance: "task" })
  if (!decision.allowed) return { allowed: false, reason: restrictionText(decision.reason, { permission: input.permissionLabel }), presentation }
  // 接続を確かめる前（unknown）は止めない。サーバーが要求ごとに確かめ、届かなかった要求は結果が不明として扱う
  const m = getMutationAvailability({ connectivity: input.connectivity ?? "online", unconfirmed: "allow" })
  if (!m.allowed) {
    const reason = m.reason === "outage" || m.reason === "maintenance" ? ({ kind: "service" } as const) : ({ kind: "connectivity" } as const)
    return { allowed: false, reason: connectivityText[m.reason], presentation: { mode: "disabled", reason } }
  }
  return { allowed: true, reason: null, presentation }
}

/**
 * 権限の確認中（最初の確認と、確認し直している間）だけの理由か。確認が終わると消えるため、見える行に置かず、
 * 操作の aria-describedby から読める読み上げ用の文として置く（消えたときに、下の操作を動かさない）
 */
export const transientReason = (permit: Permit) => !permit.allowed && permit.presentation.reason?.kind === "unresolved" && (permit.presentation.reason.status === "loading" || permit.presentation.reason.status === "refreshing")

/**
 * 一時的な理由か（接続、機能の停止、権限の確認中と確認の失敗）。利用者が何もしなくても現れて消えるため、見える行に置かず、
 * 操作の説明と、押したときの Popover で示す（blocked-press.tsx。下の操作を動かさない）
 */
export const temporaryReason = (permit: Permit) => !permit.allowed && isTemporaryRestriction(permit.presentation.reason?.kind)

/** 止めた理由の種類（許可されている場合は null）。BlockedReason と ConfirmActionDialog の blockedReasonKind に渡す */
export const restrictionKindOf = (permit: Permit): RestrictionKind | null => (permit.allowed ? null : (permit.presentation.reason?.kind ?? null))

/** メニューの中に 1 つだけ示す、一時的な理由の文（MenuBlockedReason）。続く理由は、画面の見える行にあるため、繰り返さない */
export const menuReasonOf = (...permits: Permit[]): string | null => [...new Set(permits.filter((p) => p.presentation.mode !== "hidden" && temporaryReason(p)).map((p) => p.reason))].filter(Boolean).join(" ") || null

/** 理由の文を画面の言語にする（permitOf と permitLatest の文は日本語）。画面に示す理由は、必ずこの関数を通す */
export const localizePermit = (permit: Permit, text: (source: string) => string): Permit => (permit.reason ? { ...permit, reason: text(permit.reason) } : permit)

/** 実行の直前に、最新の認可（access.latest()）と接続で確かめる。イベントの処理の中で呼ぶ */
export const permitLatest = (input: AccessInput, action: ActionName) => permitOf(input, action, input.access.latest())

/**
 * 保護された内容（顧客の名前、連絡先）を表示してよいか。認可の確認中（再確認を含む）は pending（表示しない）。
 * denied は、閲覧の権限がない
 */
export function viewAccessOf(snapshot: AccessSnapshot<string, string>, permissions: DataManagementPermissions): "allowed" | "pending" | "denied" {
  const content = resolveContentAccess(snapshot, { view: [permissions.view], sensitivity: "protected", whileUnverified: "hide" })
  return content.mode === "pending" ? "pending" : content.mode === "hidden" ? "denied" : "allowed"
}

/**
 * 取得し直しの失敗のうち、前の内容を捨てる失敗の既定の判定：HTTP の 401、403、404（例外の status）。
 * 通信の一時的な失敗とサーバーの一時的な障害では、前の内容を残す。製品の例外の形が異なる場合は、discardOnError を渡す
 */
export function defaultDiscardOnError(error: unknown) {
  const status = error && typeof error === "object" ? (error as { status?: unknown }).status : undefined
  return status === 401 || status === 403 || status === 404
}

/** 操作できない理由の文を、重ねずに並べる（同じ文を 1 回だけ示し、各操作から aria-describedby で参照する） */
export function uniqueReasons(...reasons: (string | null | undefined)[]) {
  return [...new Set(reasons.filter((r): r is string => Boolean(r)))]
}
