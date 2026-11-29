// Pages の共通の基盤：認証、セッション、認可の取得の模擬（プレビュー専用。Registry には含めない）。
// 実際の認証基盤、メールの送信、外部の認証は使わない。確認コードと招待のリンクは、模擬の送信の記録（outbox）に残すだけである。
// 入力されたパスワードと確認コードは、要求の記録（transport の requests）に残さない（伏せる）。URL にも含めない。
//
// - アカウントの存在を、応答から区別できないようにする（ログインの失敗、登録、再設定の申請）。
// - セッションは、模擬の時計で 8 時間。期限、失効、別の利用者でのログインの後の要求は、認証の失効として拒否する。
// - 多要素認証は、ログインの流れの中の状態である（別の画面として数えない）。

import type { PasswordRequirement } from "@/patterns/auth-flow"

import { RECENT_AUTH_WINDOW_MS, Reject, type Core, type MockMessage, type MutationOptions, type RequestOptions, type RequestScope } from "../core"
import { DEMO_VERIFICATION_CODE, mockSecret, systemRolesFor } from "../fixture"
import {
  referenceScopeKey,
  type FeatureId,
  type InvitationStatus,
  type Invitation,
  type MemberStatus,
  type PermissionId,
  type RoleId,
  type UserId,
  type WeekStartsOn,
  type WorkspaceId,
  type WorkspacePlanId,
} from "../model"
import type { MutationResult } from "../results"

const MINUTE = 60_000
export const MFA_CODE_TTL_MS = 5 * MINUTE
export const EMAIL_CODE_TTL_MS = 15 * MINUTE
export const RECOVERY_TICKET_TTL_MS = 10 * MINUTE
export const RESEND_INTERVAL_MS = 30_000
export const SIGN_IN_FAILURE_LIMIT = 5
export const SIGN_IN_FAILURE_WINDOW_MS = 15 * MINUTE
export const CODE_ATTEMPT_LIMIT = 5

/** 新しいパスワードの要件（製品の方針の例）。ログインの入力には適用しない */
export const passwordPolicy: readonly PasswordRequirement[] = [
  { id: "length", label: "10 文字以上", test: (v) => v.length >= 10 },
  { id: "letter", label: "英字を含む", test: (v) => /[A-Za-z]/.test(v) },
  { id: "digit", label: "数字を含む", test: (v) => /\d/.test(v) },
]
const unmetRequirements = (password: string) => passwordPolicy.filter((r) => !r.test(password)).map((r) => r.id)

export const normalizeEmail = (email: string) => email.trim().toLowerCase()
const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

export type SessionMembership = { workspaceId: WorkspaceId; workspaceName: string; roleId: RoleId; roleName: string; status: MemberStatus; setupCompleted: boolean }

export type SessionInfo = {
  userId: UserId
  name: string
  email: string
  mfaEnabled: boolean
  expiresAt: number
  /** 所属している組織（無効化された所属を含む。status で区別する） */
  memberships: SessionMembership[]
  /** 利用できる組織がなく、初回のセットアップ（組織の作成）が必要 */
  needsSetup: boolean
}

export type SignInResult =
  | { status: "signed-in"; session: SessionInfo }
  | { status: "mfa-required"; challengeId: string; expiresAt: number }
  /** メールアドレスとパスワードの組が正しくない（どちらが誤りかを区別しない） */
  | { status: "invalid-credentials" }
  /** 登録は済んでいるが、メールアドレスの確認が済んでいない */
  | { status: "verification-required"; email: string }
  | { status: "rate-limited"; retryAt: number }

export type CodeResult = { status: "invalid-code"; attemptsLeft: number } | { status: "expired" } | { status: "rate-limited"; retryAt: number }
export type MfaResult = { status: "signed-in"; session: SessionInfo } | CodeResult
export type ResendResult = { status: "sent"; expiresAt: number } | { status: "too-soon"; retryAt: number } | { status: "expired" }

export type InvitationInfo =
  | { status: "valid"; workspaceId: WorkspaceId; workspaceName: string; email: string; roleName: string; expiresAt: number }
  | { status: Exclude<InvitationStatus, "pending"> | "not-found" }

export type SignUpInput = { name: string; email: string; password: string; acceptTerms: boolean; marketingOptIn?: boolean; invitationToken?: string }
export type SignUpResult =
  /** 確認コードを（模擬で）送った。登録済みのメールアドレスでも同じ応答を返す（存在を知らせない） */
  | { status: "verification-sent"; email: string; expiresAt: number }
  /** 招待から登録した（メールアドレスは招待で確認済み）。招待された組織に参加している */
  | { status: "signed-in"; session: SessionInfo }
  | { status: "invalid"; fieldErrors: Partial<Record<"name" | "email" | "password" | "acceptTerms", string>>; unmetRequirements: string[] }
  | { status: "invitation-invalid"; reason: Exclude<InvitationStatus, "pending"> | "not-found" | "email-mismatch" }

export type RecoveryCodeResult = { status: "valid"; ticket: string; expiresAt: number } | CodeResult | { status: "used" }
export type ResetPasswordResult = { status: "reset" } | { status: "invalid"; unmetRequirements: string[] } | { status: "expired" }
export type ReauthResult = { status: "confirmed"; validUntil: number } | { status: "invalid-credentials" } | { status: "rate-limited"; retryAt: number }

export type AccessGrant = {
  /** 応答が対象とするスコープ（referenceScopeKey）。useAccess が、要求したスコープと照合する */
  scope: string
  permissions: PermissionId[]
  features: FeatureId[]
  /** 組織の認可の版。変わったら、画面は権限を取得し直す */
  revision: number
  roleId: RoleId
  roleName: string
  isOwner: boolean
  workspace: { id: WorkspaceId; name: string; plan: WorkspacePlanId; timeZone: string; weekStartsOn: WeekStartsOn; fiscalYearStartMonth: number; setupCompleted: boolean }
}

export function invitationStatus(invitation: Pick<Invitation, "status" | "expiresAt">, now: number): InvitationStatus {
  return invitation.status === "pending" && now >= invitation.expiresAt ? "expired" : invitation.status
}

export function createAuthService(core: Core) {
  const data = () => core.state.data
  const auth = () => core.state.auth

  const send = (message: Omit<MockMessage, "at">) => auth().outbox.push({ ...message, at: core.now() })
  // 模擬の確認コード。発行のたびに変わる 6 桁（先頭の 0 を含みうる）。多要素認証のコードは、画面に示せる固定の値
  const issueCode = () => String((++auth().seq * 104_729 + 12_345) % 1_000_000).padStart(6, "0")

  function sessionInfo(userId: UserId): SessionInfo {
    const user = core.userOf(userId)!
    const memberships: SessionMembership[] = data()
      .members.filter((m) => m.userId === userId)
      .map((m) => {
        const w = core.workspaceOf(m.workspaceId)!
        return { workspaceId: w.id, workspaceName: w.name, roleId: m.roleId, roleName: core.roleOf(m)?.name ?? "", status: m.status, setupCompleted: w.setupCompleted }
      })
    return {
      userId,
      name: user.name,
      email: user.email,
      mfaEnabled: user.mfaEnabled,
      expiresAt: core.state.session?.expiresAt ?? core.now(),
      memberships,
      needsSetup: !memberships.some((m) => m.status === "active" && m.setupCompleted),
    }
  }

  // ログインの失敗の回数の制限。登録の有無にかかわらず、同じ規則でかける
  function failures(email: string): number[] {
    const list = data().credentials[email]?.failedAttempts ?? (auth().failures[email] ??= [])
    const recent = list.filter((t) => core.now() - t < SIGN_IN_FAILURE_WINDOW_MS)
    list.length = 0
    list.push(...recent)
    return list
  }
  const limited = (email: string) => {
    const list = failures(email)
    return list.length >= SIGN_IN_FAILURE_LIMIT ? { status: "rate-limited" as const, retryAt: list[0] + SIGN_IN_FAILURE_WINDOW_MS } : null
  }

  function checkCode(entry: { code: string | null; expiresAt: number; attempts: number } | undefined, code: string): CodeResult | null {
    // 申請のないメールアドレス：照合するコードがない
    if (!entry) return { status: "invalid-code", attemptsLeft: 0 }
    if (core.now() >= entry.expiresAt) return { status: "expired" }
    if (entry.attempts >= CODE_ATTEMPT_LIMIT) return { status: "rate-limited", retryAt: entry.expiresAt }
    // 入力されたコードを、意味を変えずに照合する（数値に変換しない。先頭の 0 を保つ）。
    // コードを発行していない記録（code が null。登録のないメールアドレスの再設定、登録済みのメールアドレスの登録）は、
    // 常に不一致として、発行した場合と同じ規則で回数を数える（応答から、登録の有無を区別できないようにする）
    if (entry.code === null || code !== entry.code) {
      entry.attempts += 1
      return { status: "invalid-code", attemptsLeft: Math.max(0, CODE_ATTEMPT_LIMIT - entry.attempts) }
    }
    return null
  }

  const call = <T,>(kind: string, key: string, payload: unknown, options: RequestOptions | undefined, fn: () => T) =>
    core.publicQuery({ kind, component: "auth", key, payload, signal: options?.signal, mutation: true }, fn)

  return {
    /** 現在のセッション。ログインしていない、期限が切れた場合は null */
    session(options?: RequestOptions): Promise<SessionInfo | null> {
      return core.publicQuery({ kind: "auth.session", component: "auth", key: "session", signal: options?.signal }, () => {
        const s = core.currentSession()
        return s ? sessionInfo(s.userId) : null
      })
    },

    signIn(input: { email: string; password: string }, options?: RequestOptions): Promise<SignInResult> {
      const email = normalizeEmail(input.email)
      return call("auth.sign-in", email, input, options, (): SignInResult => {
        const limit = limited(email)
        if (limit) return limit
        const user = data().users.find((u) => u.email === email)
        const credential = data().credentials[email]
        if (!user || !credential || credential.password !== input.password) {
          failures(email).push(core.now())
          return { status: "invalid-credentials" }
        }
        failures(email).length = 0
        if (user.status === "pending-verification") return { status: "verification-required", email }
        if (user.mfaEnabled) {
          const challengeId = `mfa-${++auth().seq}`
          const expiresAt = core.now() + MFA_CODE_TTL_MS
          auth().challenges[challengeId] = { userId: user.id, code: DEMO_VERIFICATION_CODE, expiresAt, attempts: 0, sentAt: core.now() }
          send({ to: email, kind: "mfa-code", code: DEMO_VERIFICATION_CODE, expiresAt })
          return { status: "mfa-required", challengeId, expiresAt }
        }
        core.startSession(user.id)
        return { status: "signed-in", session: sessionInfo(user.id) }
      })
    },

    verifyMfa(input: { challengeId: string; code: string }, options?: RequestOptions): Promise<MfaResult> {
      return call("auth.verify-mfa", input.challengeId, input, options, (): MfaResult => {
        const challenge = auth().challenges[input.challengeId]
        const problem = checkCode(challenge, input.code)
        if (problem) return problem
        delete auth().challenges[input.challengeId]
        core.startSession(challenge.userId)
        return { status: "signed-in", session: sessionInfo(challenge.userId) }
      })
    },

    resendMfa(input: { challengeId: string }, options?: RequestOptions): Promise<ResendResult> {
      return call("auth.resend-mfa", input.challengeId, input, options, (): ResendResult => {
        const challenge = auth().challenges[input.challengeId]
        if (!challenge) return { status: "expired" }
        if (core.now() - challenge.sentAt < RESEND_INTERVAL_MS) return { status: "too-soon", retryAt: challenge.sentAt + RESEND_INTERVAL_MS }
        // 送り直しても、照合の失敗の回数は戻さない（送り直しで、試行の制限を回避できないようにする）
        challenge.sentAt = core.now()
        challenge.expiresAt = core.now() + MFA_CODE_TTL_MS
        send({ to: core.userOf(challenge.userId)!.email, kind: "mfa-code", code: challenge.code, expiresAt: challenge.expiresAt })
        return { status: "sent", expiresAt: challenge.expiresAt }
      })
    },

    signOut(options?: RequestOptions): Promise<{ status: "signed-out" }> {
      return call("auth.sign-out", "session", undefined, options, () => {
        core.endSession("signed-out")
        return { status: "signed-out" as const }
      })
    },

    /** 重要な操作の前に、同じ利用者のパスワードを確かめる（セッションは変えない。未保存の入力を捨てる理由にならない） */
    reauthenticate(input: { userId: UserId; password: string }, options?: RequestOptions): Promise<ReauthResult> {
      return call("auth.reauthenticate", input.userId, input, options, (): ReauthResult => {
        const { session, user } = core.requireSession(input.userId)
        const limit = limited(user.email)
        if (limit) return limit
        if (data().credentials[user.email]?.password !== input.password) {
          failures(user.email).push(core.now())
          return { status: "invalid-credentials" }
        }
        session.recentAuthAt = core.now()
        return { status: "confirmed", validUntil: session.recentAuthAt + RECENT_AUTH_WINDOW_MS }
      })
    },

    /**
     * パスワードの変更。直近の再認証が必要（reauthentication-required で拒否する）。
     * operationId で、結果が不明の後の再送信を、処理し直さずに扱う（業務イベントと通知を重ねて作らない）。operations.status で照会できる。
     * 記録する要求の内容（処理の記録、要求の記録）に、パスワードを含めない。同じ operationId で別のパスワードを送った場合は、
     * 記録に残さない照合用の値（secret）で見分け、operation-id-reused で拒否する（前の変更の結果を、成功として返さない）
     */
    changePassword(input: { userId: UserId; newPassword: string }, options: MutationOptions): Promise<MutationResult<{ changedAt: number }>> {
      return core.publicMutate({ kind: "auth.change-password", component: "auth", key: input.userId, operationId: options.operationId, payload: { userId: input.userId }, secret: input.newPassword, signal: options.signal, userId: input.userId }, () => {
        const { session, user } = core.requireSession(input.userId)
        if (core.now() - session.recentAuthAt > RECENT_AUTH_WINDOW_MS) {
          throw new Reject("precondition", "この操作の前に、パスワードをもう一度確かめる必要があります。", { code: "reauthentication-required" })
        }
        const unmet = unmetRequirements(input.newPassword)
        if (unmet.length > 0) throw new Reject("invalid", "パスワードの要件を満たしていません。", { code: "password-policy", fieldErrors: { newPassword: "パスワードの要件を満たしていません" } })
        data().credentials[user.email].password = input.newPassword
        // 所属しているすべての組織で、セキュリティの通知を作る（アプリ内のセキュリティの通知は無効にできない）
        for (const m of data().members.filter((x) => x.userId === user.id && x.status === "active")) {
          const event = core.recordEvent({ workspaceId: m.workspaceId, type: "security.password-changed", actorId: user.id, target: { kind: "settings", id: "profile", label: "プロフィール" }, summary: "パスワードを変更" })
          core.notify({ eventId: event.id, workspaceId: m.workspaceId, userId: user.id, type: "security", title: "パスワードを変更しました", target: event.target })
        }
        return { changedAt: core.now() }
      })
    },

    /** 招待の内容（招待のリンクを開いた画面が使う）。ログインしていなくても取得できる */
    invitation(input: { token: string }, options?: RequestOptions): Promise<InvitationInfo> {
      return core.publicQuery({ kind: "auth.invitation", component: "auth", key: "invitation", payload: input, signal: options?.signal }, (): InvitationInfo => {
        const inv = data().invitations.find((i) => i.token === input.token)
        if (!inv) return { status: "not-found" }
        const status = invitationStatus(inv, core.now())
        if (status !== "pending") return { status }
        const workspace = core.workspaceOf(inv.workspaceId)!
        return { status: "valid", workspaceId: workspace.id, workspaceName: workspace.name, email: inv.email, roleName: data().roles.find((r) => r.id === inv.roleId)?.name ?? "", expiresAt: inv.expiresAt }
      })
    },

    signUp(input: SignUpInput, options?: RequestOptions): Promise<SignUpResult> {
      const email = normalizeEmail(input.email)
      return call("auth.sign-up", email, input, options, (): SignUpResult => {
        const fieldErrors: Partial<Record<"name" | "email" | "password" | "acceptTerms", string>> = {}
        if (!input.name.trim()) fieldErrors.name = "氏名を入力してください"
        if (!validEmail(email)) fieldErrors.email = "メールアドレスの形式が正しくありません"
        const unmet = unmetRequirements(input.password)
        if (unmet.length > 0) fieldErrors.password = "パスワードの要件を満たしていません"
        if (!input.acceptTerms) fieldErrors.acceptTerms = "利用規約への同意が必要です"
        if (Object.keys(fieldErrors).length > 0) return { status: "invalid", fieldErrors, unmetRequirements: unmet }

        const existing = data().users.find((u) => u.email === email)
        if (input.invitationToken !== undefined) {
          const inv = data().invitations.find((i) => i.token === input.invitationToken)
          if (!inv) return { status: "invitation-invalid", reason: "not-found" }
          const status = invitationStatus(inv, core.now())
          if (status !== "pending") return { status: "invitation-invalid", reason: status }
          if (inv.email !== email || existing) return { status: "invitation-invalid", reason: "email-mismatch" }
          const userId = core.nextId("user", "usr")
          data().users.push({ id: userId, name: input.name.trim(), email, status: "active", mfaEnabled: false, createdAt: core.now(), version: 1 })
          data().credentials[email] = { password: input.password, failedAttempts: [] }
          data().preferences[userId] = { values: { language: data().policies[inv.workspaceId]?.values.defaultLanguage ?? "ja", density: "standard", startPage: "dashboard.strategic" }, versions: { language: 1, density: 1, startPage: 1 } }
          joinByInvitation(inv, userId)
          core.startSession(userId)
          return { status: "signed-in", session: sessionInfo(userId) }
        }

        const expiresAt = core.now() + EMAIL_CODE_TTL_MS
        if (existing && existing.status === "active") {
          // 登録済み：新しいアカウントを作らない。応答は、登録していない場合と同じにする。
          // 確認コードは発行しない（code が null の記録。照合は常に失敗し、回数は同じ規則で数える）
          auth().verifications[email] = { code: null, expiresAt, sentAt: core.now(), attempts: 0 }
          send({ to: email, kind: "already-registered", expiresAt: null })
          return { status: "verification-sent", email, expiresAt }
        }
        if (!existing) {
          const userId = core.nextId("user", "usr")
          data().users.push({ id: userId, name: input.name.trim(), email, status: "pending-verification", mfaEnabled: false, createdAt: core.now(), version: 1 })
          data().preferences[userId] = { values: { language: "ja", density: "standard", startPage: "dashboard.strategic" }, versions: { language: 1, density: 1, startPage: 1 } }
        } else {
          // 確認を待っているアカウントの登録のやり直し：最後に登録した氏名とパスワードを使い、新しい確認コードを発行する。
          // 確認コードを受け取れる人（メールアドレスの持ち主）が最後に設定した値で有効になる。前の確認コードは使えなくなる
          existing.name = input.name.trim()
        }
        data().credentials[email] = { password: input.password, failedAttempts: [] }
        const code = issueCode()
        auth().verifications[email] = { code, expiresAt, sentAt: core.now(), attempts: 0 }
        send({ to: email, kind: "email-verification", code, expiresAt })
        return { status: "verification-sent", email, expiresAt }
      })
    },

    verifyEmail(input: { email: string; code: string }, options?: RequestOptions): Promise<MfaResult> {
      const email = normalizeEmail(input.email)
      return call("auth.verify-email", email, input, options, (): MfaResult => {
        const problem = checkCode(auth().verifications[email], input.code)
        if (problem) return problem
        // 確認できるのは、確認を待っているアカウントだけ（コードを発行した記録は、確認待ちのアカウントにだけある）
        const user = data().users.find((u) => u.email === email && u.status === "pending-verification")
        if (!user) return { status: "invalid-code", attemptsLeft: 0 }
        delete auth().verifications[email]
        user.status = "active"
        core.startSession(user.id)
        return { status: "signed-in", session: sessionInfo(user.id) }
      })
    },

    resendVerification(input: { email: string }, options?: RequestOptions): Promise<ResendResult> {
      const email = normalizeEmail(input.email)
      return call("auth.resend-verification", email, input, options, (): ResendResult => {
        const entry = auth().verifications[email]
        // 確認を待っていないメールアドレスでも、同じ応答を返す（存在を知らせない）
        if (!entry) return { status: "sent", expiresAt: core.now() + EMAIL_CODE_TTL_MS }
        if (core.now() - entry.sentAt < RESEND_INTERVAL_MS) return { status: "too-soon", retryAt: entry.sentAt + RESEND_INTERVAL_MS }
        // 新しいコードを発行する。照合の失敗の回数は、コードごとに数える（新しいコードでは 0 から数える）。
        // 多要素認証の再送（resendMfa）は、同じコードを送り直すため、回数を戻さない
        const decoy = entry.code === null
        if (!decoy) entry.code = issueCode()
        entry.sentAt = core.now()
        entry.expiresAt = core.now() + EMAIL_CODE_TTL_MS
        entry.attempts = 0
        // 登録済みのメールアドレス（コードを発行していない記録）には、コードを送らない
        if (entry.code !== null) send({ to: email, kind: "email-verification", code: entry.code, expiresAt: entry.expiresAt })
        else send({ to: email, kind: "already-registered", expiresAt: null })
        return { status: "sent", expiresAt: entry.expiresAt }
      })
    },

    /**
     * ログイン済みの利用者が、自分のメールアドレスあての招待を受ける。
     * operationId で、結果が不明の後の再送信を、処理し直さずに扱う（受け入れた後の再送信を、「利用できない招待」として拒否しない）。
     * 記録する要求の内容に、招待のリンクの値を含めない（招待の ID を、要求の対象として記録する）
     */
    acceptInvitation(input: { userId: UserId; token: string }, options: MutationOptions): Promise<MutationResult<{ workspaceId: WorkspaceId }>> {
      const target = data().invitations.find((i) => i.token === input.token)?.id ?? "unknown"
      return core.publicMutate({ kind: "auth.accept-invitation", component: "auth", key: target, operationId: options.operationId, payload: { userId: input.userId }, signal: options.signal, userId: input.userId }, () => {
        const { user } = core.requireSession(input.userId)
        const inv = data().invitations.find((i) => i.token === input.token)
        if (!inv || inv.email !== user.email) throw new Reject("not-found", "招待が見つかりません。", { code: "invitation-not-found" })
        const status = invitationStatus(inv, core.now())
        if (status !== "pending") throw new Reject("precondition", "この招待は利用できません。", { code: `invitation-${status}` })
        // すでに所属している利用者は、もう一度参加できない（所属を重ねて作らない）
        if (core.memberOf(user.id, inv.workspaceId)) throw new Reject("precondition", "すでに、この組織に所属しています。", { code: "duplicate-member" })
        joinByInvitation(inv, user.id)
        return { workspaceId: inv.workspaceId }
      })
    },

    /** 再設定の申請。登録の有無にかかわらず、同じ応答を返す */
    requestRecovery(input: { email: string }, options?: RequestOptions): Promise<{ status: "accepted" } | { status: "too-soon"; retryAt: number }> {
      const email = normalizeEmail(input.email)
      return call("auth.request-recovery", email, input, options, () => {
        const prev = auth().recoveries[email]
        if (prev && core.now() - prev.sentAt < RESEND_INTERVAL_MS) return { status: "too-soon" as const, retryAt: prev.sentAt + RESEND_INTERVAL_MS }
        const registered = data().users.some((u) => u.email === email && u.status === "active")
        const expiresAt = core.now() + EMAIL_CODE_TTL_MS
        // 登録していないメールアドレスでは、コードを発行しない（code は null。照合は常に失敗する）
        const code = registered ? issueCode() : null
        auth().recoveries[email] = { code, expiresAt, sentAt: core.now(), attempts: 0, used: false }
        if (code) send({ to: email, kind: "recovery-code", code, expiresAt })
        return { status: "accepted" as const }
      })
    },

    verifyRecoveryCode(input: { email: string; code: string }, options?: RequestOptions): Promise<RecoveryCodeResult> {
      const email = normalizeEmail(input.email)
      return call("auth.verify-recovery", email, input, options, (): RecoveryCodeResult => {
        const entry = auth().recoveries[email]
        if (entry?.used) return { status: "used" }
        const problem = checkCode(entry, input.code)
        if (problem) return problem
        // コードは 1 回だけ使える。照合に成功した時点で使用済みにし、そのメールアドレスの前の ticket を無効にする
        entry.used = true
        for (const key of Object.keys(auth().tickets)) if (auth().tickets[key].email === email) delete auth().tickets[key]
        // 手続きの値は、それだけでパスワードを再設定できる。連番にしない（推測できない値にする）
        const ticket = mockSecret("rcv", data().seed ^ 0x9e3779b9, ++auth().seq)
        const expiresAt = core.now() + RECOVERY_TICKET_TTL_MS
        auth().tickets[ticket] = { email, expiresAt }
        return { status: "valid", ticket, expiresAt }
      })
    },

    resetPassword(input: { ticket: string; newPassword: string }, options?: RequestOptions): Promise<ResetPasswordResult> {
      return call("auth.reset-password", "recovery", input, options, (): ResetPasswordResult => {
        const ticket = auth().tickets[input.ticket]
        if (!ticket || core.now() >= ticket.expiresAt) return { status: "expired" }
        const unmet = unmetRequirements(input.newPassword)
        if (unmet.length > 0) return { status: "invalid", unmetRequirements: unmet }
        // 再設定の後は、そのメールアドレスの ticket をすべて無効にする
        for (const key of Object.keys(auth().tickets)) if (auth().tickets[key].email === ticket.email) delete auth().tickets[key]
        const recovery = auth().recoveries[ticket.email]
        if (recovery) recovery.used = true
        const credential = data().credentials[ticket.email]
        if (credential) {
          credential.password = input.newPassword
          credential.failedAttempts = []
        }
        // 再設定の後は、ログインし直す（そのアカウントのセッションを失効させる）
        const user = data().users.find((u) => u.email === ticket.email)
        if (user && core.state.session?.userId === user.id) core.endSession("revoked")
        return { status: "reset" }
      })
    },
  }

  function joinByInvitation(inv: Invitation, userId: UserId) {
    inv.status = "accepted"
    inv.version += 1
    const member = { id: core.nextId("member", "mem"), workspaceId: inv.workspaceId, userId, roleId: inv.roleId, status: "active" as const, joinedAt: core.now(), version: 1 }
    data().members.push(member)
    const name = core.userOf(userId)?.name ?? ""
    core.recordEvent({ workspaceId: inv.workspaceId, type: "member.joined", actorId: userId, target: { kind: "member", id: member.id, label: name }, summary: `${name}が招待から参加` })
    core.bumpAuthz(inv.workspaceId)
    core.bumpData(inv.workspaceId, "member", [member.id])
  }
}

export function createAccessService(core: Core) {
  return {
    /**
     * 現在の認可（権限、契約プランの機能、認可の版）。useAccess の fetcher に使う。
     * 応答の scope は referenceScopeKey(scope) と一致する。所属していない組織は 403。
     */
    get(scope: RequestScope, options?: RequestOptions): Promise<AccessGrant> {
      return core.query({ kind: "access.get", component: "auth", key: referenceScopeKey(scope), signal: options?.signal }, scope, {}, (a): AccessGrant => ({
        scope: referenceScopeKey(scope),
        permissions: [...a.role.permissions],
        features: [...core.featuresOf(a.workspace)],
        revision: core.state.data.authzRevisions[a.workspace.id] ?? 0,
        roleId: a.role.id,
        roleName: a.role.name,
        isOwner: a.role.isOwner,
        workspace: {
          id: a.workspace.id,
          name: a.workspace.name,
          plan: a.workspace.plan,
          timeZone: a.workspace.timeZone,
          weekStartsOn: a.workspace.weekStartsOn,
          fiscalYearStartMonth: a.workspace.fiscalYearStartMonth,
          setupCompleted: a.workspace.setupCompleted,
        },
      }))
    },
  }
}

export { systemRolesFor }
