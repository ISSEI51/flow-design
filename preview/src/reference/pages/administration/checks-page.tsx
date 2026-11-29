import { useMemo, useState } from "react"

import type { AccessResult, AccessSnapshot } from "@/patterns/access"
import { UnsavedChangesProvider } from "@/patterns/unsaved-changes"
import type { PermissionCatalog } from "@/pages/administration/administration-parts"
import { MemberManagement, type MemberPage } from "@/pages/administration/member-management"
import { RoleManagement, type RoleItem, type RoleSelection } from "@/pages/administration/role-management"

// Administration の検品用の画面（#/pages-administration-checks?case=…）。製品の画面ではない。
// 共通の基盤の模擬のデータにない状態（権限の継承）と、取得の状態（権限の確認中、確認の失敗、取得の失敗、0 件）を、
// Registry の Page に固定の型付きのデータを渡して確かめる。Page が特定の権限の ID に依存しないことも、ここで確かめる
// （共通の基盤とは別の権限の ID を使う）。データはすべて架空である。

export type ChecksPermission = P
type P = "docs.view" | "docs.edit" | "docs.publish" | "people.view" | "people.manage" | "roles.view" | "roles.manage"
type Case = "inherited" | "access-loading" | "access-stale" | "access-refreshing" | "members-error" | "members-empty" | "roles-error"

export const checksCatalog: PermissionCatalog<P> = {
  areas: [
    {
      id: "docs",
      label: "文書",
      permissions: [
        { id: "docs.view", action: "view", label: "文書を閲覧", requires: [] },
        { id: "docs.edit", action: "edit", label: "文書を編集", requires: ["docs.view"] },
        { id: "docs.publish", action: "manage", label: "文書を公開", requires: ["docs.edit"] },
      ],
    },
    {
      id: "people",
      label: "メンバー",
      permissions: [
        { id: "people.view", action: "view", label: "メンバーを閲覧", requires: [] },
        { id: "people.manage", action: "manage", label: "メンバーを管理", requires: ["people.view", "roles.view"] },
      ],
    },
    {
      id: "roles",
      label: "ロール",
      permissions: [
        { id: "roles.view", action: "view", label: "ロールを閲覧", requires: [] },
        { id: "roles.manage", action: "manage", label: "ロールを管理", requires: ["roles.view", "people.view"] },
      ],
    },
  ],
  actions: [
    { id: "view", label: "閲覧" },
    { id: "edit", label: "変更" },
    { id: "manage", label: "管理" },
  ],
}

const all: P[] = ["docs.view", "docs.edit", "docs.publish", "people.view", "people.manage", "roles.view", "roles.manage"]

// 継承のあるロールのモデル（例）：「編集者」は「閲覧者」の権限を継承し、文書の編集を明示的に持つ
export const checksRoles: RoleItem<P, string>[] = [
  { id: "r-admin", name: "管理者", description: "すべての操作ができます", kind: "system", isOwner: true, permissions: all, memberCount: 1, pendingInvitations: 0, isOwnRole: true, version: 1 },
  { id: "r-viewer", name: "閲覧者", description: "文書とメンバーを閲覧できます", kind: "custom", isOwner: false, permissions: ["docs.view", "people.view"], memberCount: 2, pendingInvitations: 0, isOwnRole: false, version: 1 },
  {
    id: "r-editor",
    name: "編集者",
    description: "閲覧者の権限を継承し、文書を編集できます",
    kind: "custom",
    isOwner: false,
    permissions: ["docs.view", "docs.edit", "people.view"],
    sources: { "docs.view": { source: "inherited", from: "閲覧者" }, "people.view": { source: "inherited", from: "閲覧者" }, "docs.edit": { source: "explicit" } },
    memberCount: 3,
    pendingInvitations: 1,
    isOwnRole: false,
    version: 4,
  },
]

const SCOPE = "checks-user@checks-org"

function snapshotFor(c: Case): AccessSnapshot<P, string> {
  const grants = { scope: SCOPE, permissions: all, features: [] as string[] }
  if (c === "access-loading") return { status: "loading", grants: null, error: null, verified: false }
  if (c === "access-stale") return { status: "stale", grants, error: new Error("権限を取得できませんでした"), verified: false }
  if (c === "access-refreshing") return { status: "refreshing", grants, error: null, verified: false }
  return { status: "ready", grants, error: null, verified: true }
}

const never = () => new Promise<never>(() => undefined)
const resolved = <T,>(value: T) => Promise.resolve(value)
const succeeded = () => Promise.resolve({ outcome: "succeeded" as const, value: { id: "r-editor" } })

export function AdministrationChecksPage() {
  const c = (new URLSearchParams(typeof location === "undefined" ? "" : location.hash.split("?")[1] ?? "").get("case") as Case | null) ?? "inherited"
  const snapshot = useMemo(() => snapshotFor(c), [c])
  const access = useMemo(() => ({ ...snapshot, scopeKey: SCOPE, reload: () => undefined, latest: () => snapshot }) as AccessResult<P, string>, [snapshot])
  const [selection, setSelection] = useState<RoleSelection<string>>({ roleId: "r-editor", mode: "view" })
  const membersPage: MemberPage<string> = { rows: [], total: 0, pageIndex: 0 }
  const reject = () => Promise.reject(new Error("取得できませんでした"))
  const showMembers = c === "members-error" || c === "members-empty" || c.startsWith("access-")
  return (
    <UnsavedChangesProvider>
      <div data-testid="admin-checks" data-case={c}>
        <p className="px-4 pt-4 text-caption text-muted-foreground md:px-6">検品用の画面（固定のデータ）：{c}</p>
        {showMembers && (
          <MemberManagement<P, string, string>
            organizationName="検品用の組織"
            access={access}
            permissions={{ view: "people.view", manage: "people.manage" }}
            scopeKey={SCOPE}
            dataScopeKey={`${SCOPE}#1`}
            timeZone="Asia/Tokyo"
            catalog={checksCatalog}
            roles={{ status: "ready", items: checksRoles.map((r) => ({ id: r.id, name: r.name, description: r.description, isOwner: r.isOwner, permissions: r.permissions })) }}
            fetchMembers={() => (c === "members-error" ? reject() : c === "members-empty" ? resolved(membersPage) : never())}
            fetchImpact={() => never()}
            actions={{ invite: never, changeRole: never, deactivate: never, reactivate: never, remove: never, revokeInvitation: never, resendInvitation: never }}
            onReauthenticate={() => resolved({ ok: true as const })}
            openId={null}
            onOpenChange={() => undefined}
            idPrefix="checks-members"
          />
        )}
        {!showMembers && (
          <RoleManagement<P, string, string>
            organizationName="検品用の組織"
            access={access}
            permissions={{ view: "roles.view", manage: "roles.manage" }}
            scopeKey={SCOPE}
            dataScopeKey={`${SCOPE}#1`}
            catalog={checksCatalog}
            fetchRoles={() => (c === "roles-error" ? reject() : resolved(checksRoles))}
            actions={{
              impact: ({ permissions }) => resolved({ memberCount: 3, memberNames: ["架空 一郎", "架空 二郎", "架空 三郎"], impactKey: `k:${permissions.join(",")}`, added: [], removed: [] }),
              create: succeeded,
              update: succeeded,
              delete: () => resolved({ outcome: "succeeded" as const, value: { reassignedMembers: 0 } }),
            }}
            onReauthenticate={() => resolved({ ok: true as const })}
            selection={selection}
            onSelectionChange={setSelection}
            idPrefix="checks-roles"
          />
        )}
      </div>
    </UnsavedChangesProvider>
  )
}
