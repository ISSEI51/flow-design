import { useLayoutEffect, useMemo, useRef, useState } from "react"

import { useBrowseData } from "@/patterns/browse-data"
import { BulkRequestError } from "@/patterns/bulk-selection"
import type { ListPosition } from "@/patterns/list-detail"
import { MemberManagement, type MemberQuery, type MemberRoleOption, type RoleAssignability } from "@/pages/administration/member-management"
import { RoleManagement, type RoleItem } from "@/pages/administration/role-management"

import { destination, toBulkItemResults, type MemberListStatus, type PermissionId, type ReferenceRouteParams, type RequestScope, type RoleId, type RoleView } from "../.."
import type { ReferencePageContext, ReferenceRouteRenderers } from "../../adapter"
import { reauthenticateHint, referenceCatalog, useAdminAvailability, useAdminScope, useReauthenticate } from "./admin-connect"

// Administration の 2 つの route の接続（個別のプレビューの両方が使う。同じグループの画面どうしは接続する）。
// ほかのグループの route は接続しない（枠が、検証用の表示を示す）。

type MembersParams = ReferenceRouteParams["admin.members"]
const DEFAULT_SIZE = 25
const PAGE_SIZES = [25, 50, 100] as const

/** 個別のプレビューが接続する route */
export const administrationRoutes: ReferenceRouteRenderers = {
  "admin.members": (context) => context.scope && <MembersScreen {...context} scope={context.scope} />,
  "admin.roles": (context) => context.scope && <RolesScreen {...context} scope={context.scope} />,
}

const toRoleOption = (r: RoleView): MemberRoleOption<PermissionId, RoleId> => ({ id: r.id, name: r.name, description: r.description, isOwner: r.isOwner, permissions: r.permissions })

/** 検索語の記録（URL に入れない。戻る・進むのときだけ復元する） */
type MembersRecord = { search: string; position: ListPosition | null }

function MembersScreen({ params, backend, router, scope, session }: ReferencePageContext<"admin.members"> & { scope: RequestScope }) {
  const { scopeKey, dataScopeKey, access, dataSignal, run } = useAdminScope(backend, scope)
  const availability = useAdminAvailability(backend)
  const onReauthenticate = useReauthenticate(backend, scope)
  const grants = access.grants
  const canViewRoles = !!grants?.permissions.includes("roles.view")
  const roles = useBrowseData<number, RoleView[]>({
    query: dataSignal,
    scopeKey: dataScopeKey,
    enabled: access.status === "ready" && canViewRoles,
    fetcher: async (_q, { signal }) => (await backend.api.roles.list(scope, { signal })).roles,
  })
  const roleOptions = useMemo(() => (roles.data ?? []).map(toRoleOption), [roles.data])
  // 戻る・進むで来たときだけ、記録（検索語と位置）を復元する。最初の描画の値を保つ
  const [record] = useState(() => (router.entry.arrival === "pop" ? router.records.read<MembersRecord>("members", scopeKey) : null))
  const latestQuery = useRef<MemberQuery<RoleId> | null>(null)
  const latestOpen = useRef<string | null>(params.open ?? null)
  useLayoutEffect(() => {
    latestOpen.current = params.open ?? null
  }, [params.open])

  const toParams = (q: MemberQuery<RoleId>, open: string | null): MembersParams => ({
    ...(q.roleIds.length ? { roleIds: q.roleIds } : {}),
    ...(q.statuses.length ? { statuses: q.statuses as MemberListStatus[] } : {}),
    ...(q.sort ? { sort: q.sort.key, desc: q.sort.desc } : {}),
    ...(q.page.index > 0 ? { page: q.page.index } : {}),
    ...(q.page.size !== DEFAULT_SIZE ? { size: q.page.size } : {}),
    ...(open ? { open } : {}),
  })
  const sync = (q: MemberQuery<RoleId>, open: string | null) => {
    router.replaceParams(destination("admin.members", toParams(q, open)))
    router.records.write<MembersRecord>("members", scopeKey, { search: q.search, position: null })
  }

  const isOwner = grants?.isOwner === true
  const own = new Set(grants?.permissions ?? [])
  // 付与できるロール（共通の基盤の規則と同じ。最終の判断は模擬のサービスが行う）
  const canAssign = (role: MemberRoleOption<PermissionId, RoleId>): RoleAssignability => {
    if (role.isOwner && !isOwner) return { allowed: false, reason: "所有者のロールは、所有者だけが付与できます" }
    if (!isOwner && role.permissions.some((p) => !own.has(p))) return { allowed: false, reason: "自分が持っていない権限を含むため、付与できません" }
    return { allowed: true }
  }

  const organizationName = grants?.workspace.name ?? session?.memberships.find((m) => m.workspaceId === scope.workspaceId)?.workspaceName ?? ""
  const size = params.size && (PAGE_SIZES as readonly number[]).includes(params.size) ? params.size : DEFAULT_SIZE

  return (
    <MemberManagement<PermissionId, string, RoleId>
      organizationName={organizationName}
      access={access}
      permissions={{ view: "members.view", manage: "members.manage" }}
      scopeKey={scopeKey}
      dataScopeKey={dataScopeKey}
      timeZone={grants?.workspace.timeZone ?? "Asia/Tokyo"}
      catalog={referenceCatalog}
      roles={{ status: !canViewRoles ? "unavailable" : roles.isCurrent ? "ready" : roles.status === "error" ? "error" : "loading", items: roleOptions }}
      fetchMembers={(q, { signal }) => backend.api.members.list(scope, q, { signal })}
      fetchImpact={async (id, { signal }) => {
        const r = await backend.api.members.impact(scope, id, { signal })
        // 担当の顧客は、この製品（Flow Business）の業務の記録。除外したときの扱いは、模擬のサービスの業務ルール
        return { isLastOwner: r.isLastOwner, ownership: { label: "担当の顧客", count: r.ownedCustomers, onRemove: "担当者は未設定になります。" } }
      }}
      actions={{
        invite: (input) => run("members.invite", input, (operationId) => backend.api.members.invite(scope, input, { operationId })),
        changeRole: (input) => run("members.change-role", input, (operationId) => backend.api.members.changeRole(scope, input, { operationId })),
        bulkChangeRole: async (input, { signal }) => {
          // 対象ごとの結果（BatchResult）を、同じ operationId の規則で送る。要求の全体の結果が不明の場合は、すべての対象を不明にする
          const r = await run("members.bulk-change-role", input, (operationId) =>
            backend.api.members.bulkChangeRole(scope, input, { operationId, signal }).then((batch) => ({ outcome: "succeeded" as const, value: batch, replayed: false, operationId }))
          )
          if (r.outcome === "unknown") throw new BulkRequestError("応答を受け取れませんでした。変更されている場合があります。", "unknown")
          if (r.outcome === "rejected") throw new BulkRequestError(r.message, "failed")
          return toBulkItemResults(r.value)
        },
        deactivate: (input) => run("members.deactivate", input, (operationId) => backend.api.members.deactivate(scope, input, { operationId })),
        reactivate: (input) => run("members.reactivate", input, (operationId) => backend.api.members.reactivate(scope, input, { operationId })),
        remove: (input) => run("members.remove", input, (operationId) => backend.api.members.remove(scope, input, { operationId })),
        revokeInvitation: (input) => run("members.revoke-invitation", input, (operationId) => backend.api.members.revokeInvitation(scope, { id: input.invitationId, expectedVersion: input.expectedVersion }, { operationId })),
        resendInvitation: (input) => run("members.resend-invitation", input, (operationId) => backend.api.members.resendInvitation(scope, { id: input.invitationId, expectedVersion: input.expectedVersion }, { operationId })),
      }}
      canAssign={canAssign}
      onReauthenticate={onReauthenticate}
      reauthenticateHint={reauthenticateHint}
      invitationNotice="招待のリンクの期限は 7 日です。模擬の招待のため、実際のメールは送りません（招待のリンクは、検証用の送信の記録にだけ残ります）。"
      refreshToken={dataSignal}
      initialQuery={{
        search: record?.search ?? "",
        roleIds: params.roleIds ?? [],
        statuses: params.statuses ?? [],
        sort: params.sort ? { key: params.sort, desc: params.desc ?? false } : null,
        page: { index: params.page ?? 0, size },
      }}
      onQueryChange={(q) => {
        latestQuery.current = q
        sync(q, latestOpen.current)
      }}
      openId={params.open ?? null}
      onOpenChange={(id) => {
        latestOpen.current = id
        if (latestQuery.current) sync(latestQuery.current, id)
        else router.replaceParams(destination("admin.members", { ...params, open: id ?? undefined }))
      }}
      onOpenRole={(roleId, position) => {
        router.records.write<MembersRecord>("members", scopeKey, { search: latestQuery.current?.search ?? "", position })
        router.navigate(destination("admin.roles", { roleId }))
      }}
      initialPosition={record?.position ?? null}
      availability={availability}
      pageSizeOptions={PAGE_SIZES}
    />
  )
}

function RolesScreen({ params, backend, router, scope, session }: ReferencePageContext<"admin.roles"> & { scope: RequestScope }) {
  const { scopeKey, dataScopeKey, access, dataSignal, run } = useAdminScope(backend, scope)
  const availability = useAdminAvailability(backend)
  const onReauthenticate = useReauthenticate(backend, scope)
  const grants = access.grants
  const organizationName = grants?.workspace.name ?? session?.memberships.find((m) => m.workspaceId === scope.workspaceId)?.workspaceName ?? ""
  return (
    <RoleManagement<PermissionId, string, RoleId>
      organizationName={organizationName}
      access={access}
      permissions={{ view: "roles.view", manage: "roles.manage", feature: "custom-roles" }}
      scopeKey={scopeKey}
      dataScopeKey={dataScopeKey}
      catalog={referenceCatalog}
      fetchRoles={async ({ signal }) => (await backend.api.roles.list(scope, { signal })).roles.map((r): RoleItem<PermissionId, RoleId> => ({ ...r }))}
      actions={{
        impact: (input, { signal }) => backend.api.roles.impact(scope, input, { signal }),
        create: (values) => run("roles.create", values, (operationId) => backend.api.roles.create(scope, values, { operationId })),
        update: (input) => run("roles.update", input, (operationId) => backend.api.roles.update(scope, input, { operationId })),
        delete: (input) => run("roles.delete", input, (operationId) => backend.api.roles.delete(scope, input, { operationId })),
      }}
      onReauthenticate={onReauthenticate}
      reauthenticateHint={reauthenticateHint}
      refreshToken={dataSignal}
      selection={{ roleId: params.roleId ?? null, mode: params.mode ?? "view" }}
      onSelectionChange={(next) =>
        router.replaceParams(destination("admin.roles", { ...(next.roleId ? { roleId: next.roleId } : {}), ...(next.mode !== "view" ? { mode: next.mode } : {}) }))
      }
      onOpenMembers={(roleId) => router.navigate(destination("admin.members", { roleIds: [roleId] }))}
      availability={availability}
    />
  )
}
