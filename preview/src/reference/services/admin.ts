// Pages の共通の基盤：メンバー、招待、ロールの模擬のサービス（プレビュー専用。Registry には含めない）。
// ロールと権限の定義は、製品のデータである（Registry はロールの名前と権限の一覧を固定しない）。
// 権限の Matrix と UI での非表示は、認可の基盤ではない。次の規則は、UI の状態にかかわらず、ここで拒否する
// （製品では、バックエンドでの検証が必須である）。
//
// - ほかの組織のメンバー、ロール、招待は「見つかりません」として扱う。
// - 自分のロールは変更できない（self-role-change）。自分が持つロールの権限は変更できない（own-role）。
// - 所有者のロールの付与と解除は、所有者だけができる（owner-required）。重要な操作として、直近の再認証が必要。
// - 最後の所有者のロールの変更、無効化、所属の解除はできない（last-owner）。
// - 自分が持たない権限を含むロールを、付与・作成・変更できない（escalation）。所有者は除く。
// - 標準のロール（system）は変更・削除できない（system-role）。
// - 使用中のロールは、移行先（reassignTo）を指定した場合だけ削除できる（role-in-use）。
// - 権限の前提（閲覧なしで変更だけ、など）を満たさない組み合わせは保存できない（missing-requirements）。
// - 組織からの除外（remove）は、アカウントの削除ではない。利用者のアカウントと、ほかの組織の所属は残る。
// 認可が変わる処理は、組織の認可の版（authzRevision）を進め、変更された本人にセキュリティの通知を作る。

import { matchesSearch } from "@/lib/search"

import { Reject, type Authorized, type Core, type MutationOptions, type RequestOptions, type RequestScope } from "../core"
import { allPermissionIds, missingPermissionRequirements, permissionById, type Invitation, type InvitationId, type Member, type MemberId, type MemberStatus, type PermissionId, type Role, type RoleId, type UserId } from "../model"
import type { BatchResult, ItemResult, MutationResult } from "../results"
import { invitationToken } from "../fixture"
import { invitationStatus, normalizeEmail } from "./auth"

const DAY = 86_400_000
export const INVITATION_TTL_MS = 7 * DAY

export type MemberRow =
  | { kind: "member"; id: MemberId; userId: UserId; name: string; email: string; roleId: RoleId; roleName: string; roleKind?: Role["kind"]; isOwner: boolean; status: MemberStatus; joinedAt: number; isSelf: boolean; version: number }
  | { kind: "invitation"; id: InvitationId; email: string; roleId: RoleId; roleName: string; roleKind?: Role["kind"]; status: "invited" | "expired"; invitedAt: number; expiresAt: number; invitedByName: string; version: number }

export type MemberListStatus = "active" | "deactivated" | "invited" | "expired"
export type MemberListQuery = {
  search: string
  roleIds: RoleId[]
  statuses: MemberListStatus[]
  sort: { key: "name" | "role" | "status" | "joinedAt"; desc: boolean } | null
  page: { index: number; size: number }
}
export const defaultMemberListQuery: MemberListQuery = { search: "", roleIds: [], statuses: [], sort: null, page: { index: 0, size: 25 } }
export type MemberListPage = { rows: MemberRow[]; total: number; pageIndex: number; fetchedAt: number; authzRevision: number }

export type MemberImpact = {
  /**
   * この人が担当している顧客のうち、照会した利用者が閲覧できる顧客の件数（所属を解除すると、担当者が未設定になる）。
   * 閲覧できない顧客（閲覧を限った顧客）は数えない（件数の差から、存在が分からないようにする）
   */
  ownedCustomers: number
  /** この人が組織の最後の所有者か（ロールの変更、無効化、所属の解除ができない） */
  isLastOwner: boolean
}

export type RoleView = Role & {
  /** このロールのメンバーの人数（無効化されたメンバーを含む）と、招待中の人数 */
  memberCount: number
  pendingInvitations: number
  /** 要求した利用者が、このロールを持っているか（自分のロールは変更できない） */
  isOwnRole: boolean
}

export type RoleImpact = {
  roleId: RoleId
  /** 影響を受けるメンバー（有効なメンバーだけ。無効化されたメンバーは、再開したときに影響を受ける） */
  memberCount: number
  memberNames: string[]
  /**
   * 影響を受けるメンバーの集合を表すキー。件数が同じでも対象が変われば、値が変わる。
   * 変更の要求に expectedImpactKey として渡すと、確認した後で対象が変わった変更を拒否する
   */
  impactKey: string
  added: PermissionId[]
  removed: PermissionId[]
  /** 前提の権限が足りない組み合わせ（このままでは保存できない） */
  missingRequirements: { permission: PermissionId; missing: PermissionId[] }[]
}

export type RoleValues = { name: string; description: string; permissions: PermissionId[] }

export function createAdminService(core: Core) {
  const data = () => core.state.data

  const rolesIn = (workspaceId: string) => data().roles.filter((r) => r.workspaceId === workspaceId)
  const membersIn = (workspaceId: string) => data().members.filter((m) => m.workspaceId === workspaceId)
  const activeOwners = (workspaceId: string) => membersIn(workspaceId).filter((m) => m.status === "active" && core.roleOf(m)?.isOwner)
  const isLastOwner = (m: Member) => !!core.roleOf(m)?.isOwner && m.status === "active" && activeOwners(m.workspaceId).length === 1

  function findRole(auth: Authorized, roleId: RoleId): Role {
    const role = data().roles.find((r) => r.id === roleId && r.workspaceId === auth.workspace.id)
    if (!role) throw new Reject("not-found", "ロールが見つかりません。", { code: "role-not-found" })
    return role
  }
  function findMember(auth: Authorized, memberId: MemberId): Member {
    const member = data().members.find((m) => m.id === memberId && m.workspaceId === auth.workspace.id)
    if (!member) throw new Reject("not-found", "メンバーが見つかりません。", { code: "member-not-found" })
    return member
  }

  /** 自分が持たない権限を含むロールを、付与・作成・変更できない（所有者を除く） */
  function checkEscalation(auth: Authorized, permissions: readonly PermissionId[]) {
    if (auth.role.isOwner) return
    if (permissions.some((p) => !auth.role.permissions.includes(p))) {
      throw new Reject("forbidden", "自分が持っていない権限を含むロールは、設定できません。", { code: "escalation" })
    }
  }

  /** 所有者のロールの付与と解除は、所有者だけができる。直近の再認証が必要 */
  function checkOwnerChange(auth: Authorized, from: Role | undefined, to: Role) {
    if (!from?.isOwner && !to.isOwner) return
    if (!auth.role.isOwner) throw new Reject("forbidden", "所有者のロールを変更できるのは、所有者だけです。", { code: "owner-required" })
    core.authorize({ userId: auth.user.id, workspaceId: auth.workspace.id }, { recentAuth: true })
  }

  /** 所有者のメンバーの無効化と所属の解除は、所有者だけができる。直近の再認証が必要 */
  function checkOwnerTarget(auth: Authorized, member: Member) {
    const role = core.roleOf(member)
    if (role?.isOwner) checkOwnerChange(auth, role, role)
  }

  const memberRow = (auth: Authorized, m: Member): MemberRow => {
    const user = core.userOf(m.userId)
    const role = core.roleOf(m)
    return { kind: "member", id: m.id, userId: m.userId, name: user?.name ?? "", email: user?.email ?? "", roleId: m.roleId, roleName: role?.name ?? "", roleKind: role?.kind, isOwner: !!role?.isOwner, status: m.status, joinedAt: m.joinedAt, isSelf: m.userId === auth.user.id, version: m.version }
  }
  const invitationRow = (i: Invitation): MemberRow | null => {
    const status = invitationStatus(i, core.now())
    if (status !== "pending" && status !== "expired") return null
    const role = data().roles.find((r) => r.id === i.roleId)
    return { kind: "invitation", id: i.id, email: i.email, roleId: i.roleId, roleName: role?.name ?? "", roleKind: role?.kind, status: status === "pending" ? "invited" : "expired", invitedAt: i.createdAt, expiresAt: i.expiresAt, invitedByName: core.userOf(i.invitedBy)?.name ?? "", version: i.version }
  }

  const roleView = (auth: Authorized, role: Role): RoleView => ({
    ...role,
    permissions: [...role.permissions],
    memberCount: membersIn(role.workspaceId).filter((m) => m.roleId === role.id).length,
    pendingInvitations: data().invitations.filter((i) => i.roleId === role.id && invitationStatus(i, core.now()) === "pending").length,
    isOwnRole: auth.role.id === role.id,
  })

  function impactOf(role: Role, permissions: readonly PermissionId[]): RoleImpact {
    const affected = membersIn(role.workspaceId)
      .filter((m) => m.roleId === role.id && m.status === "active")
      .sort((a, b) => a.id.localeCompare(b.id))
    return {
      roleId: role.id,
      memberCount: affected.length,
      memberNames: affected.map((m) => core.userOf(m.userId)?.name ?? ""),
      impactKey: `${role.id}:${role.version}:${affected.map((m) => m.id).join(",")}`,
      added: permissions.filter((p) => !role.permissions.includes(p)),
      removed: role.permissions.filter((p) => !permissions.includes(p)),
      missingRequirements: missingPermissionRequirements(permissions),
    }
  }

  function validateRoleValues(auth: Authorized, values: Partial<RoleValues>, exceptId: RoleId | null) {
    const errors: Record<string, string> = {}
    if (values.name !== undefined) {
      const name = values.name.trim()
      if (!name) errors.name = "ロールの名前を入力してください"
      else if (name.length > 40) errors.name = "ロールの名前は 40 文字以内で入力してください"
      else if (rolesIn(auth.workspace.id).some((r) => r.id !== exceptId && r.name === name)) errors.name = "同じ名前のロールがあります"
    }
    if (values.permissions !== undefined) {
      if (values.permissions.some((p) => !permissionById.has(p))) errors.permissions = "存在しない権限が含まれています"
      else if (missingPermissionRequirements(values.permissions).length > 0) errors.permissions = "前提となる権限が足りない組み合わせがあります"
    }
    if (Object.keys(errors).length > 0) {
      throw new Reject("invalid", "入力した内容を保存できませんでした。", { code: errors.permissions?.startsWith("前提") ? "missing-requirements" : "validation", fieldErrors: errors })
    }
  }

  const labelOf = (p: PermissionId) => permissionById.get(p)?.label ?? p

  function notifyRoleChange(eventId: string, workspaceId: string, userId: UserId, actorId: UserId, title: string) {
    if (userId !== actorId) core.notify({ eventId, workspaceId, userId, type: "security", title, target: { kind: "settings", id: "profile", label: "プロフィール" } })
  }

  function changeMemberRole(auth: Authorized, member: Member, role: Role, operationId: string) {
    if (member.userId === auth.user.id) throw new Reject("precondition", "自分のロールは変更できません。ほかの管理者に依頼してください。", { code: "self-role-change" })
    const from = core.roleOf(member)
    if (from?.id === role.id) return
    if (isLastOwner(member)) throw new Reject("precondition", "組織には所有者が 1 人以上必要です。先に、ほかのメンバーを所有者にしてください。", { code: "last-owner" })
    checkOwnerChange(auth, from, role)
    checkEscalation(auth, role.permissions)
    member.roleId = role.id
    member.version += 1
    const name = core.userOf(member.userId)?.name ?? ""
    const event = core.recordEvent({
      workspaceId: member.workspaceId,
      type: "member.role-changed",
      actorId: auth.user.id,
      target: { kind: "member", id: member.id, label: name },
      summary: `${name}のロールを${from?.name ?? "（なし）"}から${role.name}に変更`,
      changes: [{ field: "roleId", label: "ロール", before: from?.name ?? null, after: role.name }],
      operationId,
    })
    notifyRoleChange(event.id, member.workspaceId, member.userId, auth.user.id, `あなたのロールが${role.name}に変更されました`)
  }

  const members = {
    list(scope: RequestScope, query: MemberListQuery, options?: RequestOptions): Promise<MemberListPage> {
      return core.query({ kind: "members.list", component: "members", key: JSON.stringify(query), payload: query, signal: options?.signal }, scope, { permissions: ["members.view"] }, (auth) => {
        const all: MemberRow[] = [
          ...membersIn(auth.workspace.id).map((m) => memberRow(auth, m)),
          ...data()
            .invitations.filter((i) => i.workspaceId === auth.workspace.id)
            .map(invitationRow)
            .filter((r): r is MemberRow => r !== null),
        ].filter(
          (r) =>
            (!query.roleIds.length || query.roleIds.includes(r.roleId)) &&
            (!query.statuses.length || query.statuses.includes(r.status)) &&
            matchesSearch(r.kind === "member" ? [r.name, r.email] : [r.email], query.search)
        )
        const sort = query.sort
        const nameOf = (r: MemberRow) => (r.kind === "member" ? r.name : r.email)
        const timeOf = (r: MemberRow) => (r.kind === "member" ? r.joinedAt : r.invitedAt)
        if (sort) {
          const dir = sort.desc ? -1 : 1
          all.sort((a, b) => {
            const d = sort.key === "name" ? nameOf(a).localeCompare(nameOf(b), "ja") : sort.key === "role" ? a.roleName.localeCompare(b.roleName, "ja") : sort.key === "status" ? a.status.localeCompare(b.status) : timeOf(a) - timeOf(b)
            return d * dir || a.id.localeCompare(b.id)
          })
        }
        if (!Number.isInteger(query.page.size) || query.page.size < 1 || query.page.size > 200) throw new Reject("invalid", "ページの指定が正しくありません。", { code: "invalid-page" })
        const pageIndex = Math.min(Math.max(0, query.page.index), Math.max(0, Math.ceil(all.length / query.page.size) - 1))
        return { rows: all.slice(pageIndex * query.page.size, (pageIndex + 1) * query.page.size), total: all.length, pageIndex, fetchedAt: core.now(), authzRevision: data().authzRevisions[auth.workspace.id] }
      })
    },

    impact(scope: RequestScope, memberId: MemberId, options?: RequestOptions): Promise<MemberImpact> {
      return core.query({ kind: "members.impact", component: "members", key: memberId, signal: options?.signal }, scope, { permissions: ["members.view"] }, (auth) => {
        const m = findMember(auth, memberId)
        const owned = data().customers.filter((c) => c.workspaceId === auth.workspace.id && c.ownerId === m.userId && core.canViewCustomer(auth.user.id, auth.workspace.id, c))
        return { ownedCustomers: owned.length, isLastOwner: isLastOwner(m) }
      })
    },

    /** 招待（模擬）。実際のメールは送らない。招待のリンクの値は、模擬の送信の記録に残る */
    invite(scope: RequestScope, input: { email: string; roleId: RoleId }, options: MutationOptions): Promise<MutationResult<MemberRow>> {
      return core.mutate({ kind: "members.invite", component: "members", key: normalizeEmail(input.email), operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["members.manage"] }, (auth) => {
        const email = normalizeEmail(input.email)
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Reject("invalid", "メールアドレスの形式が正しくありません。", { code: "validation", fieldErrors: { email: "メールアドレスの形式が正しくありません" } })
        const role = findRole(auth, input.roleId)
        const user = data().users.find((u) => u.email === email)
        if (user && core.memberOf(user.id, auth.workspace.id)) throw new Reject("invalid", "このメールアドレスのメンバーがいます。", { code: "duplicate-member", fieldErrors: { email: "このメールアドレスのメンバーがいます" } })
        if (data().invitations.some((i) => i.workspaceId === auth.workspace.id && i.email === email && invitationStatus(i, core.now()) === "pending")) {
          throw new Reject("invalid", "このメールアドレスは招待中です。", { code: "duplicate-invitation", fieldErrors: { email: "このメールアドレスは招待中です" } })
        }
        checkOwnerChange(auth, undefined, role)
        checkEscalation(auth, role.permissions)
        const t = core.now()
        const number = data().counters.invitation ?? 1
        const id = core.nextId("invitation", "inv")
        const inv: Invitation = { id, workspaceId: auth.workspace.id, email, roleId: role.id, status: "pending", invitedBy: auth.user.id, createdAt: t, expiresAt: t + INVITATION_TTL_MS, token: invitationToken(data().seed, number), version: 1 }
        data().invitations.push(inv)
        core.state.auth.outbox.push({ to: email, kind: "invitation", token: inv.token, at: t, expiresAt: inv.expiresAt })
        core.recordEvent({ workspaceId: inv.workspaceId, type: "member.invited", actorId: auth.user.id, target: null, summary: `${email}を${role.name}として招待`, operationId: options.operationId })
        core.bumpData(inv.workspaceId, "invitation", [inv.id])
        return invitationRow(inv)!
      })
    },

    /** 招待の取り消し。参加済みのメンバーの所属の解除（remove）とは別の操作 */
    revokeInvitation(scope: RequestScope, input: { id: InvitationId; expectedVersion: number }, options: MutationOptions): Promise<MutationResult<{ id: InvitationId }>> {
      return core.mutate({ kind: "members.revoke-invitation", component: "members", key: input.id, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["members.manage"] }, (auth) => {
        const inv = data().invitations.find((i) => i.id === input.id && i.workspaceId === auth.workspace.id)
        if (!inv) throw new Reject("not-found", "招待が見つかりません。", { code: "invitation-not-found" })
        core.checkVersion(inv, input.expectedVersion)
        if (inv.status === "accepted") throw new Reject("precondition", "この招待は、すでに受け入れられています。", { code: "invitation-accepted" })
        if (inv.status !== "revoked") {
          inv.status = "revoked"
          inv.version += 1
          core.recordEvent({ workspaceId: inv.workspaceId, type: "member.invitation-revoked", actorId: auth.user.id, target: null, summary: `${inv.email}の招待を取り消し`, operationId: options.operationId })
          core.bumpData(inv.workspaceId, "invitation", [inv.id])
        }
        return { id: inv.id }
      })
    },

    /** 招待の送り直し（期限を延ばす）。期限が切れた招待にも使える */
    resendInvitation(scope: RequestScope, input: { id: InvitationId; expectedVersion: number }, options: MutationOptions): Promise<MutationResult<MemberRow>> {
      return core.mutate({ kind: "members.resend-invitation", component: "members", key: input.id, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["members.manage"] }, (auth) => {
        const inv = data().invitations.find((i) => i.id === input.id && i.workspaceId === auth.workspace.id)
        if (!inv) throw new Reject("not-found", "招待が見つかりません。", { code: "invitation-not-found" })
        core.checkVersion(inv, input.expectedVersion)
        if (inv.status !== "pending") throw new Reject("precondition", "この招待は送り直せません。", { code: `invitation-${inv.status}` })
        // 期限が切れた招待を送り直す場合：その間に参加した人、招待し直した人と重ならないことを確かめる
        const user = data().users.find((u) => u.email === inv.email)
        if (user && core.memberOf(user.id, auth.workspace.id)) throw new Reject("precondition", "このメールアドレスのメンバーがいます。", { code: "duplicate-member" })
        if (data().invitations.some((i) => i.id !== inv.id && i.workspaceId === inv.workspaceId && i.email === inv.email && invitationStatus(i, core.now()) === "pending")) {
          throw new Reject("precondition", "このメールアドレスは、別の招待で招待中です。", { code: "duplicate-invitation" })
        }
        inv.expiresAt = core.now() + INVITATION_TTL_MS
        inv.version += 1
        core.state.auth.outbox.push({ to: inv.email, kind: "invitation", token: inv.token, at: core.now(), expiresAt: inv.expiresAt })
        core.bumpData(inv.workspaceId, "invitation", [inv.id])
        return invitationRow(inv)!
      })
    },

    changeRole(scope: RequestScope, input: { memberId: MemberId; roleId: RoleId; expectedVersion: number }, options: MutationOptions): Promise<MutationResult<MemberRow>> {
      return core.mutate({ kind: "members.change-role", component: "members", key: input.memberId, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["members.manage"] }, (auth) => {
        const member = findMember(auth, input.memberId)
        core.checkVersion(member, input.expectedVersion, memberRow(auth, member))
        const before = member.roleId
        changeMemberRole(auth, member, findRole(auth, input.roleId), options.operationId)
        if (member.roleId !== before) {
          core.bumpAuthz(auth.workspace.id)
          core.bumpData(auth.workspace.id, "member", [member.id])
        }
        return memberRow(auth, member)
      })
    },

    /** 複数のメンバーのロールの変更。対象ごとの結果を返す（1 人の拒否で、ほかの人の変更を止めない） */
    bulkChangeRole(scope: RequestScope, input: { memberIds: MemberId[]; roleId: RoleId }, options: MutationOptions): Promise<BatchResult> {
      return core.mutateBatch({ kind: "members.bulk-change-role", component: "members", key: input.roleId, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["members.manage"] }, (auth) => {
        const role = findRole(auth, input.roleId)
        const changed: MemberId[] = []
        const items = input.memberIds.map((id): ItemResult => {
          const member = data().members.find((m) => m.id === id && m.workspaceId === auth.workspace.id)
          if (!member) return { id, outcome: "failed", reason: "not-found", message: "メンバーが見つかりません", retryable: false }
          try {
            const before = member.roleId
            changeMemberRole(auth, member, role, options.operationId)
            if (member.roleId !== before) changed.push(id)
            return { id, outcome: "succeeded" }
          } catch (e) {
            if (!(e instanceof Reject)) throw e
            return { id, outcome: "failed", reason: e.reason, code: e.extra.code, message: e.message, retryable: false }
          }
        })
        if (changed.length > 0) {
          core.bumpAuthz(auth.workspace.id)
          core.bumpData(auth.workspace.id, "member", changed)
        }
        return items
      })
    },

    deactivate: (scope: RequestScope, input: { memberId: MemberId; expectedVersion: number }, options: MutationOptions) => setMemberStatus("members.deactivate", scope, input, "deactivated", options),
    reactivate: (scope: RequestScope, input: { memberId: MemberId; expectedVersion: number }, options: MutationOptions) => setMemberStatus("members.reactivate", scope, input, "active", options),

    /** 組織からの除外。アカウントは削除しない。この人が担当していた顧客は、担当者が未設定になる */
    remove(scope: RequestScope, input: { memberId: MemberId; expectedVersion: number }, options: MutationOptions): Promise<MutationResult<{ id: MemberId; unassignedCustomers: number }>> {
      return core.mutate({ kind: "members.remove", component: "members", key: input.memberId, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["members.manage"] }, (auth) => {
        const member = findMember(auth, input.memberId)
        core.checkVersion(member, input.expectedVersion, memberRow(auth, member))
        if (member.userId === auth.user.id) throw new Reject("precondition", "自分の所属は、この画面から解除できません。", { code: "self-removal" })
        if (isLastOwner(member)) throw new Reject("precondition", "組織には所有者が 1 人以上必要です。", { code: "last-owner" })
        checkOwnerTarget(auth, member)
        const name = core.userOf(member.userId)?.name ?? ""
        data().members = data().members.filter((m) => m.id !== member.id)
        const owned = data().customers.filter((c) => c.workspaceId === auth.workspace.id && c.ownerId === member.userId)
        for (const c of owned) {
          c.ownerId = null
          c.version += 1
          c.updatedAt = core.now()
        }
        // 件数は、応答にも業務イベントにも、閲覧を限った顧客を含む値を出さない（件数の差から、存在が分からないようにする）。
        // 応答の件数は、操作した利用者が閲覧できる顧客だけを数える（members.impact と同じ）。処理は、すべての担当の顧客に行う
        const visible = owned.filter((c) => core.canViewCustomer(auth.user.id, auth.workspace.id, c))
        // 業務イベントの文と、データの知らせは、担当の顧客の有無で変えない（閲覧を限った顧客だけを担当していた場合に、
        // 文や知らせの違いから、その顧客の存在が分からないようにする）
        core.recordEvent({ workspaceId: auth.workspace.id, type: "member.removed", actorId: auth.user.id, target: { kind: "member", id: member.id, label: name }, summary: `${name}を組織から除外（担当の顧客がある場合は、担当者を未設定に変更）`, operationId: options.operationId })
        core.bumpAuthz(auth.workspace.id)
        core.bumpData(auth.workspace.id, "member", [member.id])
        core.bumpData(auth.workspace.id, "customer", owned.map((c) => c.id))
        return { id: member.id, unassignedCustomers: visible.length }
      })
    },
  }

  function setMemberStatus(kind: string, scope: RequestScope, input: { memberId: MemberId; expectedVersion: number }, status: MemberStatus, options: MutationOptions): Promise<MutationResult<MemberRow>> {
    return core.mutate({ kind, component: "members", key: input.memberId, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["members.manage"] }, (auth) => {
      const member = findMember(auth, input.memberId)
      core.checkVersion(member, input.expectedVersion, memberRow(auth, member))
      if (member.userId === auth.user.id) throw new Reject("precondition", "自分の利用は、この画面から停止できません。", { code: "self-deactivation" })
      if (status === "deactivated" && isLastOwner(member)) throw new Reject("precondition", "組織には所有者が 1 人以上必要です。", { code: "last-owner" })
      checkOwnerTarget(auth, member)
      if (member.status !== status) {
        member.status = status
        member.version += 1
        const name = core.userOf(member.userId)?.name ?? ""
        core.recordEvent({ workspaceId: member.workspaceId, type: status === "deactivated" ? "member.deactivated" : "member.reactivated", actorId: auth.user.id, target: { kind: "member", id: member.id, label: name }, summary: status === "deactivated" ? `${name}の利用を停止` : `${name}の利用を再開`, operationId: options.operationId })
        core.bumpAuthz(member.workspaceId)
        core.bumpData(member.workspaceId, "member", [member.id])
      }
      return memberRow(auth, member)
    })
  }

  const roles = {
    list(scope: RequestScope, options?: RequestOptions): Promise<{ roles: RoleView[]; fetchedAt: number; authzRevision: number }> {
      return core.query({ kind: "roles.list", component: "members", key: "roles", signal: options?.signal }, scope, { permissions: ["roles.view"] }, (auth) => ({
        roles: rolesIn(auth.workspace.id).map((r) => roleView(auth, r)),
        fetchedAt: core.now(),
        authzRevision: data().authzRevisions[auth.workspace.id],
      }))
    },

    get(scope: RequestScope, roleId: RoleId, options?: RequestOptions): Promise<RoleView | null> {
      return core.query({ kind: "roles.get", component: "members", key: roleId, signal: options?.signal }, scope, { permissions: ["roles.view"] }, (auth) => {
        const role = data().roles.find((r) => r.id === roleId && r.workspaceId === auth.workspace.id)
        return role ? roleView(auth, role) : null
      })
    },

    /** 権限を変えた場合の影響（影響を受けるメンバー、増える権限、減る権限）。保存はしない */
    impact(scope: RequestScope, input: { roleId: RoleId; permissions: PermissionId[] }, options?: RequestOptions): Promise<RoleImpact> {
      return core.query({ kind: "roles.impact", component: "members", key: input.roleId, payload: input, signal: options?.signal }, scope, { permissions: ["roles.view", "members.view"] }, (auth) => impactOf(findRole(auth, input.roleId), input.permissions))
    },

    create(scope: RequestScope, values: RoleValues, options: MutationOptions): Promise<MutationResult<RoleView>> {
      return core.mutate({ kind: "roles.create", component: "members", key: "new", operationId: options.operationId, payload: values, signal: options.signal }, scope, { permissions: ["roles.manage"], feature: "custom-roles" }, (auth) => {
        validateRoleValues(auth, values, null)
        checkEscalation(auth, values.permissions)
        const t = core.now()
        const role: Role = { id: core.nextId("role", "rol_custom"), workspaceId: auth.workspace.id, name: values.name.trim(), description: values.description.trim(), kind: "custom", isOwner: false, permissions: allPermissionIds.filter((p) => values.permissions.includes(p)), createdAt: t, updatedAt: t, version: 1 }
        data().roles.push(role)
        core.recordEvent({ workspaceId: role.workspaceId, type: "role.created", actorId: auth.user.id, target: { kind: "role", id: role.id, label: role.name }, summary: `ロール「${role.name}」を作成`, operationId: options.operationId })
        core.bumpData(role.workspaceId, "role", [role.id])
        return roleView(auth, role)
      })
    },

    /**
     * ロールの変更。expectedImpactKey を渡すと、影響を確認した後で、影響を受けるメンバーが変わった変更を拒否する
     * （競合。件数が同じでも、対象が変われば拒否する）
     */
    update(scope: RequestScope, input: { roleId: RoleId; expectedVersion: number; expectedImpactKey?: string; patch: Partial<RoleValues> }, options: MutationOptions): Promise<MutationResult<RoleView>> {
      return core.mutate({ kind: "roles.update", component: "members", key: input.roleId, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["roles.manage"], feature: "custom-roles" }, (auth) => {
        const role = findRole(auth, input.roleId)
        core.checkVersion(role, input.expectedVersion, roleView(auth, role))
        if (role.kind === "system") throw new Reject("precondition", "標準のロールは変更できません。", { code: "system-role" })
        if (role.id === auth.role.id) throw new Reject("precondition", "自分が持っているロールは変更できません。ほかの管理者に依頼してください。", { code: "own-role" })
        validateRoleValues(auth, input.patch, role.id)
        const permissions = input.patch.permissions
        if (permissions) {
          const impact = impactOf(role, permissions)
          if (input.expectedImpactKey !== undefined && input.expectedImpactKey !== impact.impactKey) {
            throw new Reject("conflict", "影響を受けるメンバーが変わりました。もう一度、影響を確かめてください。", { code: "impact-changed", current: impact })
          }
          checkEscalation(auth, impact.added)
        }
        const changes: { field: string; label: string; before: string | null; after: string | null }[] = []
        if (input.patch.name !== undefined && input.patch.name.trim() !== role.name) {
          changes.push({ field: "name", label: "名前", before: role.name, after: input.patch.name.trim() })
          role.name = input.patch.name.trim()
        }
        if (input.patch.description !== undefined && input.patch.description.trim() !== role.description) {
          changes.push({ field: "description", label: "説明", before: role.description, after: input.patch.description.trim() })
          role.description = input.patch.description.trim()
        }
        let permissionsChanged = false
        if (permissions) {
          const impact = impactOf(role, permissions)
          if (impact.added.length > 0 || impact.removed.length > 0) {
            permissionsChanged = true
            if (impact.added.length > 0) changes.push({ field: "permissions.added", label: "追加した権限", before: null, after: impact.added.map(labelOf).join("、") })
            if (impact.removed.length > 0) changes.push({ field: "permissions.removed", label: "削除した権限", before: impact.removed.map(labelOf).join("、"), after: null })
            role.permissions = allPermissionIds.filter((p) => permissions.includes(p))
          }
        }
        if (changes.length > 0) {
          role.version += 1
          role.updatedAt = core.now()
          const event = core.recordEvent({ workspaceId: role.workspaceId, type: "role.updated", actorId: auth.user.id, target: { kind: "role", id: role.id, label: role.name }, summary: `ロール「${role.name}」を変更`, changes, operationId: options.operationId })
          if (permissionsChanged) {
            for (const m of membersIn(role.workspaceId).filter((x) => x.roleId === role.id && x.status === "active")) {
              notifyRoleChange(event.id, role.workspaceId, m.userId, auth.user.id, `ロール「${role.name}」の権限が変更されました`)
            }
            core.bumpAuthz(role.workspaceId)
          }
          core.bumpData(role.workspaceId, "role", [role.id])
        }
        return roleView(auth, role)
      })
    },

    /** ロールの削除。使用中のロールは、移行先（reassignTo）を指定した場合だけ削除できる */
    delete(scope: RequestScope, input: { roleId: RoleId; expectedVersion: number; reassignTo?: RoleId }, options: MutationOptions): Promise<MutationResult<{ id: RoleId; reassignedMembers: number }>> {
      return core.mutate({ kind: "roles.delete", component: "members", key: input.roleId, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["roles.manage"], feature: "custom-roles" }, (auth) => {
        const role = findRole(auth, input.roleId)
        core.checkVersion(role, input.expectedVersion, roleView(auth, role))
        if (role.kind === "system") throw new Reject("precondition", "標準のロールは削除できません。", { code: "system-role" })
        if (role.id === auth.role.id) throw new Reject("precondition", "自分が持っているロールは削除できません。", { code: "own-role" })
        const holders = membersIn(role.workspaceId).filter((m) => m.roleId === role.id)
        const invited = data().invitations.filter((i) => i.roleId === role.id && i.status === "pending")
        if (holders.length + invited.length > 0) {
          if (input.reassignTo === undefined) {
            throw new Reject("precondition", `このロールは ${holders.length + invited.length} 人が使っています。削除する前に、移行先のロールを選んでください。`, { code: "role-in-use" })
          }
          const next = findRole(auth, input.reassignTo)
          if (next.id === role.id) throw new Reject("invalid", "移行先には、別のロールを選んでください。", { code: "validation" })
          checkOwnerChange(auth, role, next)
          checkEscalation(auth, next.permissions)
          for (const m of holders) {
            m.roleId = next.id
            m.version += 1
          }
          for (const i of invited) {
            i.roleId = next.id
            i.version += 1
          }
        }
        data().roles = data().roles.filter((r) => r.id !== role.id)
        const event = core.recordEvent({ workspaceId: role.workspaceId, type: "role.deleted", actorId: auth.user.id, target: { kind: "role", id: role.id, label: role.name }, summary: `ロール「${role.name}」を削除${holders.length > 0 ? `（${holders.length} 人を別のロールに移行）` : ""}`, operationId: options.operationId })
        if (holders.length > 0) {
          const next = data().roles.find((r) => r.id === input.reassignTo)!
          for (const m of holders.filter((x) => x.status === "active")) notifyRoleChange(event.id, role.workspaceId, m.userId, auth.user.id, `あなたのロールが${next.name}に変更されました`)
          core.bumpAuthz(role.workspaceId)
          core.bumpData(role.workspaceId, "member", holders.map((m) => m.id))
        }
        core.bumpData(role.workspaceId, "role", [role.id])
        return { id: role.id, reassignedMembers: holders.length }
      })
    },
  }

  return { members, roles }
}
