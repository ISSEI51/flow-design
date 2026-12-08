import { useEffect, useMemo, useState } from "react"

import { useAccess } from "@/patterns/access"
import { useConnectivity } from "@/patterns/system-status-hooks"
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

// Display labels for the reference catalog. IDs, actions and prerequisites remain the
// same values used by the mock permission service and by Registry Page callbacks.
const englishAreaLabels: Record<string, string> = {
  customers: "Customers",
  contracts: "Contracts",
  analytics: "Analytics",
  imports: "Imports",
  applications: "Applications",
  members: "Members",
  roles: "Roles",
  "settings.org": "Organization settings",
  audit: "Audit log",
}

const englishPermissionLabels: Record<PermissionId, string> = {
  "customers.view": "View customers",
  "customers.view-restricted": "View restricted customers",
  "customers.create": "Create customers",
  "customers.edit": "Edit customers",
  "customers.delete": "Archive and delete customers",
  "customers.export": "Export customers",
  "contracts.view": "View contracts",
  "contracts.manage": "Create, edit, and cancel contracts",
  "analytics.view": "View dashboard and analytics",
  "imports.run": "Import customers",
  "applications.view": "View applications",
  "applications.process": "Process applications",
  "members.view": "View members",
  "members.manage": "Invite and manage members",
  "roles.view": "View roles",
  "roles.manage": "Create, edit, and delete roles",
  "settings.org.view": "View organization settings",
  "settings.org.edit": "Change organization settings",
  "audit.view": "View audit log",
}

const englishActionLabels: Record<(typeof actionLabels)[number]["id"], string> = {
  view: "View",
  create: "Create",
  edit: "Edit",
  delete: "Delete",
  export: "Export",
  manage: "Manage",
}

const englishCatalog: PermissionCatalog<PermissionId> = {
  areas: permissionAreas.map((area) => {
    const label = englishAreaLabels[area.id]
    if (!label) throw new Error(`Missing English permission area label: ${area.id}`)
    return {
      ...area,
      label,
      permissions: area.permissions.map((permission) => ({ ...permission, label: englishPermissionLabels[permission.id] })),
    }
  }),
  actions: actionLabels.map((action) => ({ ...action, label: englishActionLabels[action.id] })),
}

export function referenceCatalogForLocale(locale: "ja" | "en" = "ja"): PermissionCatalog<PermissionId> {
  return locale === "en" ? englishCatalog : referenceCatalog
}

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
          // 処理されていた：そのときの応答の値（1 件の変更は succeeded の値、一括の変更は batch の結果）。現在の認可で返せない場合は null
          if (status.state === "applied") {
            const r = status.result
            return { state: "applied", value: r ? (r.outcome === "succeeded" ? (r.value as T) : r.outcome === "batch" ? (r as unknown as T) : null) : null }
          }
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
  // 要求の ID の記録は、利用者と組織ごとに 1 つ（枠の描画のたびに作り直さない。scope は描画ごとに新しいオブジェクトのため、ID で比べる）
  const { userId, workspaceId } = scope
  const run = useMemo(() => createOperationTracker(backend, { userId, workspaceId }), [backend, userId, workspaceId])
  return { scopeKey, dataScopeKey, access, dataSignal, run }
}

/**
 * 変更の操作を止める状態（接続、メンバーの機能の障害）。接続は Registry の useConnectivity（疎通の確認は system.probe）で管理し、
 * 確かめるまでは「確認していない」（unconfirmed）として扱う（変更を止める。表示中の内容は残す）。
 * サービスの状態の知らせを受けたら、疎通と機能の状態を確かめ直す
 */
export function useAdminAvailability(backend: ReferenceBackend) {
  const connectivity = useConnectivity({ probe: ({ signal }) => backend.api.system.probe({ signal }) })
  const [service, setService] = useState<"available" | "unavailable">("available")
  const check = connectivity.check
  const [checks, setChecks] = useState(0)
  useReferenceEvents((event) => {
    if (event.type === "system" || event.type === "reset") setChecks((n) => n + 1)
  })
  useEffect(() => {
    let current = true
    check()
    backend.api.system.status().then(
      (r) => {
        const h = r.components.members
        if (current) setService(h === "outage" || h === "maintenance" ? "unavailable" : "available")
      },
      () => undefined
    )
    return () => {
      current = false
    }
  }, [backend, check, checks])
  const status = connectivity.status
  return { connectivity: status === "online" ? ("online" as const) : status === "offline" ? ("offline" as const) : ("unconfirmed" as const), service }
}
