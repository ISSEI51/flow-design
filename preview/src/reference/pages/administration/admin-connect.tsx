import { useEffect, useMemo, useRef, useState } from "react"

import { useAccess } from "@/patterns/access"
import type { AdminCheckResult, AdminResult, PermissionCatalog, ReauthenticateHandler } from "@/pages/administration/administration-parts"

import {
  classifyReferenceError,
  createOperationId,
  DEMO_PASSWORD,
  isDefiniteFailure,
  permissionAreas,
  referenceDataScopeKey,
  referenceScopeKey,
  type FeatureId,
  type MutationResult,
  type PermissionId,
  type ReferenceBackend,
  type ReferenceGrants,
  type RequestScope,
} from "../.."
import { useAccessSignal, useDataSignal, useReferenceEvents } from "../../adapter"

// Administration の個別のプレビューの接続（プレビュー専用。Registry の Page には含めない）。
// 模擬のバックエンド（backend.api）を、Registry の Page の props（型付きのデータとコールバック）に対応させる。
// - 冪等性：変更の要求は、内容（種類と入力）ごとに operationId を 1 つ作り、結果が確定するまで同じ値を使う。
//   結果が不明の要求は、operations.status で照会する。照会が not-found（届いていない）の場合だけ、同じ operationId で送り直せる。
// - 権限の Matrix の定義（業務の領域 × 操作）は、共通の基盤の permissionAreas（製品のデータ）から作る。

/** Matrix の列（操作の種類）の名前。共通の基盤の PermissionAction に対応する */
export const actionLabels = [
  { id: "view", label: "閲覧" },
  { id: "create", label: "登録" },
  { id: "edit", label: "変更" },
  { id: "delete", label: "削除" },
  { id: "export", label: "出力" },
  { id: "manage", label: "管理" },
] as const

export const referenceCatalog: PermissionCatalog<PermissionId> = { areas: permissionAreas, actions: actionLabels }

/** 模擬であることの表示（検証用の環境の補足） */
export const reauthenticateHint = `模擬の環境です。検証用の利用者のパスワードは「${DEMO_PASSWORD}」です。`

/** 模擬の変更の結果を、Registry の Page が受け取る形（AdminResult）にする */
export function toAdminResult<T>(result: MutationResult<T>): AdminResult<T> {
  if (result.outcome === "succeeded") return { outcome: "succeeded", value: result.value }
  const reason = result.code === "reauthentication-required" ? "reauthentication" : result.reason === "unauthenticated" ? "failed" : result.reason
  return { outcome: "rejected", reason, message: result.message, code: result.code ?? undefined, fieldErrors: result.fieldErrors as Record<string, string> | undefined }
}

/**
 * 変更の要求の送信と、結果が不明の場合の照会。スコープ（利用者と組織）ごとに作る。
 * 同じ内容の要求は、結果が確定するまで、同じ operationId を使う（照会で not-found の後の送り直しを含む）
 */
export function createOperationTracker(backend: ReferenceBackend, scope: RequestScope) {
  const pending = new Map<string, string>()
  return async function run<T>(kind: string, input: unknown, send: (operationId: string) => Promise<MutationResult<T>>): Promise<AdminResult<T>> {
    const key = `${kind}:${JSON.stringify(input)}`
    const operationId = pending.get(key) ?? createOperationId()
    pending.set(key, operationId)
    try {
      const result = await send(operationId)
      // 結果が確定した（成功、確定した失敗）。次の要求は、別の要求
      pending.delete(key)
      return toAdminResult(result)
    } catch (error) {
      if (isDefiniteFailure(error)) {
        pending.delete(key)
        return { outcome: "rejected", reason: classifyReferenceError(error) === "forbidden" ? "forbidden" : "failed", message: error instanceof Error ? error.message : "処理できませんでした。" }
      }
      // 応答が届かなかった（中止を含む）：処理されなかったと断定しない。照会するまで、同じ operationId を保持する
      return {
        outcome: "unknown",
        check: async (): Promise<AdminCheckResult<T>> => {
          const status = await backend.api.operations.status(scope, operationId)
          if (status.state !== "not-found") pending.delete(key)
          if (status.state === "applied") return { state: "applied", value: status.result && status.result.outcome === "succeeded" ? (status.result.value as T) : null }
          if (status.state === "rejected") return { state: "rejected", message: status.result && status.result.outcome === "rejected" ? status.result.message : "" }
          return { state: "not-found" }
        },
      }
    }
  }
}

/** 再認証（模擬）。パスワードは要求の記録に残らない（共通の基盤の契約） */
export function useReauthenticate(backend: ReferenceBackend, scope: RequestScope): ReauthenticateHandler {
  return async (password) => {
    const r = await backend.api.auth.reauthenticate({ userId: scope.userId, password })
    if (r.status === "confirmed") return { ok: true }
    if (r.status === "rate-limited") return { ok: false, message: "試行の回数が上限に達しました。時間をおいて、もう一度お試しください。" }
    return { ok: false, message: "パスワードが正しくありません" }
  }
}

/** 画面のスコープ、認可、データの知らせ */
export function useAdminScope(backend: ReferenceBackend, scope: RequestScope) {
  const scopeKey = referenceScopeKey(scope)
  const accessSignal = useAccessSignal(scope.workspaceId)
  const dataSignal = useDataSignal(scope.workspaceId)
  const access = useAccess<PermissionId, FeatureId, ReferenceGrants>({ scopeKey, revision: accessSignal, fetcher: ({ signal }) => backend.api.access.get(scope, { signal }) })
  const dataScopeKey = referenceDataScopeKey({ ...scope, authzRevision: access.grants?.revision ?? "unverified" })
  const run = useMemo(() => createOperationTracker(backend, scope), [backend, scope])
  return { scopeKey, dataScopeKey, access, dataSignal, run }
}

/**
 * 変更の操作を止める状態（接続、メンバーの機能の障害）。サービスの状態の知らせを受けて、system.status で確かめる。
 * 接続を確かめられない場合はオフラインとして扱う（変更を止める。表示中の内容は残す）
 */
export function useAdminAvailability(backend: ReferenceBackend) {
  const [state, setState] = useState<{ connectivity: "online" | "offline"; service: "available" | "unavailable" }>({ connectivity: "online", service: "available" })
  const seq = useRef(0)
  const refresh = () => {
    const n = ++seq.current
    // 接続は疎通の確認（probe）で、機能の障害は system.status で確かめる
    void Promise.allSettled([backend.api.system.probe(), backend.api.system.status()]).then(([probe, status]) => {
      if (n !== seq.current) return
      const h = status.status === "fulfilled" ? status.value.components.members : "operational"
      setState({ connectivity: probe.status === "fulfilled" ? "online" : "offline", service: h === "outage" || h === "maintenance" ? "unavailable" : "available" })
    })
  }
  useReferenceEvents((event) => {
    if (event.type === "system" || event.type === "reset") refresh()
  })
  useEffect(() => () => void seq.current++, [])
  return state
}
