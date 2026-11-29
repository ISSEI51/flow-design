// Pages の共通の基盤：要求の結果の型と例外（プレビュー専用。Registry には含めない）。
// React と "@/..." を import しない。Registry の hook の結果の型への変換は pattern-adapters.ts にある。
//
// 結果の分類（docs/web/patterns/forms-and-workflows.md の「保存と実行の結果の分類（hook の横断）」に対応する）
//
// | 事象 | 模擬のサービスの表し方 |
// | --- | --- |
// | 成功 | 戻り値 { outcome: "succeeded", value }。replayed が true の場合は、同じ operationId の前の要求の結果（処理はしていない） |
// | 確定した失敗 | 戻り値 { outcome: "rejected", reason }。処理されていないことが確か。reason で、入力の拒否（invalid）、権限不足（forbidden）、競合（conflict）、対象なし（not-found）、認証の失効（unauthenticated）、業務の規則による拒否（precondition）、サーバーの拒否（failed）を分ける |
// | 部分的な結果 | 戻り値 { outcome: "batch", summary, items }。対象ごとの結果を持つ |
// | 結果が不明 | 例外。応答が届かなかった（ReferenceNetworkError）、サービスが応答しなかった（ReferenceRequestError の unavailable）、待機を中止した（AbortError）。サーバーで処理されたかはわからない |
//
// 例外を受け取った変更の要求は、処理されなかったと断定しない。operations.status（同じ operationId）で照会するまで、再実行しない。
// 取得の要求（一覧、詳細、集計）は、確定した失敗も例外（ReferenceRequestError）で返す。

import type { OperationId } from "./model"

export type RejectionReason = "invalid" | "forbidden" | "conflict" | "not-found" | "unauthenticated" | "precondition" | "failed"

/** 確定した失敗。サーバーは処理していない */
export type Rejection = {
  outcome: "rejected"
  operationId: OperationId | null
  reason: RejectionReason
  /**
   * 拒否した規則の識別子（機械で読む値）。例：duplicate-name、has-contracts、last-owner、self-role-change、role-in-use、
   * system-role、reauthentication-required、entitlement、operation-id-reused、session-user-mismatch
   */
  code: string | null
  /** 利用者に示せる文 */
  message: string
  /** 入力の拒否の、項目ごとの文 */
  fieldErrors?: Record<string, string>
  /** 競合の場合の、現在保存されている値と版（閲覧の権限がある場合だけ） */
  current?: unknown
}

export type Succeeded<T> = {
  outcome: "succeeded"
  operationId: OperationId | null
  value: T
  /** 同じ operationId の要求を前に処理していて、その結果を返した（今回は処理していない） */
  replayed: boolean
}

/** 1 つの対象の変更の結果 */
export type MutationResult<T> = Succeeded<T> | Rejection

export type ItemResult = {
  id: string
  /** unknown：この対象が処理されたかを確かめられなかった（再実行の対象にしない。照会する） */
  outcome: "succeeded" | "failed" | "unknown"
  reason?: RejectionReason
  code?: string
  message?: string
  /** false の失敗は、再試行しても解決しない（権限不足、対象なしなど） */
  retryable?: boolean
}

export type BatchSummary = "succeeded" | "partial" | "failed" | "unknown"

/** 複数の対象の変更の結果（一括操作、複数の設定の保存） */
export type BatchResult =
  | {
      outcome: "batch"
      operationId: OperationId | null
      /** succeeded：すべて成功。partial：成功と失敗が混在。failed：すべて失敗。unknown：結果が不明の対象を含む */
      summary: BatchSummary
      items: ItemResult[]
      replayed: boolean
    }
  | Rejection

export function summarizeItems(items: readonly ItemResult[]): BatchSummary {
  if (items.some((i) => i.outcome === "unknown")) return "unknown"
  const ok = items.filter((i) => i.outcome === "succeeded").length
  if (ok === items.length) return "succeeded"
  return ok === 0 ? "failed" : "partial"
}

/** 要求の時点で内容が決まった拒否を、型で絞り込む */
export const isRejected = (r: { outcome: string }): r is Rejection => r.outcome === "rejected"

/**
 * unverifiable：前に処理した要求の再送信に、現在のセッションと認可では、そのときの結果を返せない
 * （セッションを失った、別の利用者のセッション、権限を失った、権限が変わった、閲覧の範囲が変わった）。
 * 処理されていないという意味ではない（outcome は unknown）。その operationId の要求が処理済みであることだけを示し、
 * 送り直した内容が処理されたことは示さない。画面は、結果が不明の状態を保ち、ログインし直して照会するか、取得し直す
 */
export type RequestErrorCode = "unauthenticated" | "forbidden" | "not-found" | "conflict" | "invalid" | "unavailable" | "unverifiable" | "failed"

const statusOf: Record<RequestErrorCode, number | undefined> = {
  unauthenticated: 401,
  forbidden: 403,
  "not-found": 404,
  conflict: 409,
  invalid: 422,
  unavailable: 503,
  unverifiable: undefined,
  failed: undefined,
}

/**
 * サーバーが応答した失敗。status、code、outcome は、Settings の classifySaveError（registry/patterns/setting-save.ts）が
 * そのまま分類できる値にしている（403 → forbidden、409 → conflict、422 → invalid、503 → 結果が不明）。
 * unavailable（503）は、サーバーで処理されたかを利用者の側から確かめられない失敗として扱う。
 */
export class ReferenceRequestError extends Error {
  readonly code: RequestErrorCode
  readonly status: number | undefined
  /** failed：処理されていないことが確か。unknown：処理されたかがわからない */
  readonly outcome: "failed" | "unknown"
  /** 拒否した規則の識別子（Rejection の code） */
  readonly rule: string | null
  readonly fieldErrors?: Record<string, string>
  readonly current?: unknown
  constructor(code: RequestErrorCode, message: string, extra: { rule?: string | null; fieldErrors?: Record<string, string>; current?: unknown } = {}) {
    super(message)
    this.name = "ReferenceRequestError"
    this.code = code
    this.status = statusOf[code]
    this.outcome = code === "unavailable" || code === "unverifiable" ? "unknown" : "failed"
    this.rule = extra.rule ?? null
    if (extra.fieldErrors) this.fieldErrors = extra.fieldErrors
    if (extra.current !== undefined) this.current = extra.current
  }
}

/** 応答が届かなかった（通信の切断、オフライン）。サーバーで処理されたかはわからない */
export class ReferenceNetworkError extends Error {
  constructor(message = "通信に失敗しました") {
    super(message)
    this.name = "NetworkError"
  }
}

const errorCodeOf: Record<RejectionReason, RequestErrorCode> = {
  invalid: "invalid",
  precondition: "invalid",
  forbidden: "forbidden",
  conflict: "conflict",
  "not-found": "not-found",
  unauthenticated: "unauthenticated",
  failed: "failed",
}

/** 確定した失敗を、例外にする */
export function rejectionError(r: Rejection): ReferenceRequestError {
  return new ReferenceRequestError(errorCodeOf[r.reason], r.message, { rule: r.code, fieldErrors: r.fieldErrors, current: r.current })
}

/**
 * 成功の値を取り出す。確定した失敗は ReferenceRequestError を投げる。
 * 例外で結果を受け取る hook（useInstantSettings、useSettingsForm、useInstantSave、useBulkAction）の save に使う。
 */
export function unwrap<T>(result: MutationResult<T>): T {
  if (result.outcome === "rejected") throw rejectionError(result)
  return result.value
}

export type ErrorClass = "aborted" | "unknown" | RequestErrorCode

/**
 * 例外の分類。
 * - aborted：クライアントが待つのを中止した（サーバーで処理されたかは不明）
 * - unknown：応答が届かなかった、または分類できない例外（処理されたかは不明）
 * - unavailable：サービスが応答しなかった（処理されたかは不明として扱う）
 * - それ以外：サーバーが処理せずに応答した（確定した失敗）
 */
export function classifyReferenceError(error: unknown): ErrorClass {
  if (error && typeof error === "object" && (error as { name?: unknown }).name === "AbortError") return "aborted"
  if (error instanceof ReferenceRequestError) return error.code
  return "unknown"
}

/** 例外が、サーバーで処理されなかったことを示すか（確定した失敗か）。false の場合は、照会するまで再実行しない */
export function isDefiniteFailure(error: unknown): boolean {
  const c = classifyReferenceError(error)
  return c !== "aborted" && c !== "unknown" && c !== "unavailable" && c !== "unverifiable"
}

let operationSeq = 0

/**
 * 変更の要求に付ける ID（冪等キー）を作る。要求の内容を決めた時点で 1 回作り、同じ内容の再送信（結果が不明の後の再実行）には
 * 同じ値を使う。内容を変えた要求には、新しい値を作る。業務の時刻ではないため、模擬の時計を使わない
 */
export function createOperationId(prefix = "op"): string {
  const random = typeof globalThis.crypto?.randomUUID === "function" ? globalThis.crypto.randomUUID() : `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`
  return `${prefix}_${++operationSeq}_${random}`
}
