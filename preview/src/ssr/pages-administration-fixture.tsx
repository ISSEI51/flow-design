import { ToastProvider } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import type { AccessResult, AccessSnapshot } from "@/patterns/access"
import { UnsavedChangesProvider } from "@/patterns/unsaved-changes"
import { MemberManagement, type MemberPage } from "@/pages/administration/member-management"
import { RoleManagement } from "@/pages/administration/role-management"

import { checksCatalog, checksRoles, type ChecksPermission } from "../reference/pages/administration/checks-page"

// Administration の SSR と Hydration の検品用の画面。Registry の Page（Member Management、Role Management）を、固定の props で描画する。
// サーバーでは、一覧とロールを取得しない（効果の中で取得する）。最初の描画は、保護された情報（メンバーの名前、ロールの内容）を含まない。
// 日付は、組織のタイムゾーンで表示する（サーバーとブラウザで同じ結果になる）。データはすべて架空である。

const SCOPE = "ssr-user@ssr-org"
const all: ChecksPermission[] = ["docs.view", "docs.edit", "docs.publish", "people.view", "people.manage", "roles.view", "roles.manage"]
const snapshot: AccessSnapshot<ChecksPermission, string> = { status: "ready", grants: { scope: SCOPE, permissions: all, features: [] }, error: null, verified: true }
const access = { ...snapshot, scopeKey: SCOPE, reload: () => undefined, latest: () => snapshot } as AccessResult<ChecksPermission, string>
const page: MemberPage<string> = {
  rows: [
    { kind: "member", id: "m1", name: "架空 一郎", email: "ichiro@example.com", roleId: "r-admin", roleName: "管理者", status: "active", joinedAt: Date.UTC(2024, 3, 1, 0), isSelf: true, version: 1 },
    { kind: "member", id: "m2", name: "架空 花子", email: "hanako@example.com", roleId: "r-editor", roleName: "編集者", status: "active", joinedAt: Date.UTC(2025, 5, 2, 0), isSelf: false, version: 1 },
    { kind: "invitation", id: "i1", email: "guest@example.com", roleId: "r-viewer", roleName: "閲覧者", status: "invited", invitedAt: Date.UTC(2026, 10, 23, 1), expiresAt: Date.UTC(2026, 10, 30, 1), invitedByName: "架空 一郎", version: 1 },
  ],
  total: 3,
  pageIndex: 0,
}

export function PagesAdministrationSsrFixture() {
  return (
    <TooltipProvider>
      <ToastProvider>
        <UnsavedChangesProvider>
          <MemberManagement<ChecksPermission, string, string>
            organizationName="SSR の検品用の組織"
            access={access}
            permissions={{ view: "people.view", manage: "people.manage" }}
            scopeKey={SCOPE}
            dataScopeKey={`${SCOPE}#1`}
            timeZone="Asia/Tokyo"
            catalog={checksCatalog}
            roles={{ status: "ready", items: checksRoles.map((r) => ({ id: r.id, name: r.name, description: r.description, isOwner: r.isOwner, permissions: r.permissions })) }}
            fetchMembers={() => Promise.resolve(page)}
            fetchImpact={() => Promise.resolve({ ownedCustomers: 0, isLastOwner: false })}
            actions={{
              invite: () => new Promise(() => undefined),
              changeRole: () => new Promise(() => undefined),
              deactivate: () => new Promise(() => undefined),
              reactivate: () => new Promise(() => undefined),
              remove: () => new Promise(() => undefined),
              revokeInvitation: () => new Promise(() => undefined),
              resendInvitation: () => new Promise(() => undefined),
            }}
            onReauthenticate={() => Promise.resolve({ ok: true as const })}
            openId={null}
            onOpenChange={() => undefined}
            idPrefix="ssr-members"
          />
          <RoleManagement<ChecksPermission, string, string>
            organizationName="SSR の検品用の組織"
            access={access}
            permissions={{ view: "roles.view", manage: "roles.manage" }}
            scopeKey={SCOPE}
            dataScopeKey={`${SCOPE}#1`}
            catalog={checksCatalog}
            fetchRoles={() => Promise.resolve(checksRoles)}
            actions={{
              impact: () => new Promise(() => undefined),
              create: () => new Promise(() => undefined),
              update: () => new Promise(() => undefined),
              delete: () => new Promise(() => undefined),
            }}
            onReauthenticate={() => Promise.resolve({ ok: true as const })}
            selection={{ roleId: "r-editor", mode: "view" }}
            onSelectionChange={() => undefined}
            idPrefix="ssr-roles"
          />
        </UnsavedChangesProvider>
      </ToastProvider>
    </TooltipProvider>
  )
}
