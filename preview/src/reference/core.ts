// Pages の共通の基盤：模擬のサービスの中核（プレビュー専用。Registry には含めない）。
// 1 つのインスタンスのデータ（ReferenceData）、模擬の時計、通信の模擬、セッション、要求の記録を持ち、
// 各サービス（services/*.ts）に、認証・認可・スコープの検証、冪等な変更、業務イベントと通知の生成を提供する。
//
// 要求ごとの検証（UI での非表示や無効化は、ここでの検証の代わりにならない）
// 1. セッション：有効なセッションがあること。要求のスコープの userId が、セッションの利用者と一致すること
//    （別のタブで別の利用者がログインし直した後の、古い画面からの要求を処理しない）。
// 2. 組織：要求のスコープの workspaceId に、その利用者が有効なメンバーとして所属していること。
// 3. 権限：その時点のロールが、操作に必要な権限を持つこと。契約プランの機能が必要な操作は、機能があること。
// 4. 対象：対象の記録が、要求の組織に属すること（ほかの組織の ID は「見つかりません」として扱い、存在を知らせない）。
// 5. 版：変更の要求の expectedVersion が、記録の現在の版と一致すること（一致しなければ競合）。
// 検証は、処理を実行する時点のデータで行う（保留した要求は、解放して実行した時点の権限と版で判定する）。

import type { DateString } from "@/lib/date"

import type { MockClock } from "./clock"
import { dateStringIn } from "./dates"
import { createSeriesCache, type MetricsInput } from "./metrics"
import {
  mandatoryNotifications,
  productNotificationDefaults,
  workspacePlanFeatures,
  type BusinessEvent,
  type BusinessEventType,
  type Customer,
  type FeatureId,
  type Member,
  type NotificationRecord,
  type NotificationSettingKey,
  type NotificationType,
  type NotificationView,
  type OperationId,
  type PermissionId,
  type ReferenceData,
  type Role,
  type TargetRef,
  type User,
  type UserId,
  type Workspace,
  type WorkspaceId,
} from "./model"
import { ReferenceRequestError, type BatchResult, type ItemResult, type MutationResult, type Rejection, type RejectionReason, summarizeItems } from "./results"
import type { FailureMode, Transport } from "./transport"

// ---------------------------------------------------------------- 型
/** 要求のスコープ：操作を始めた時点の利用者と組織。模擬のサービスが、セッションと所属に照合する */
export type RequestScope = { userId: UserId; workspaceId: WorkspaceId }

export type RequestOptions = { signal?: AbortSignal }

/** 変更の要求に付ける ID（冪等キー）。同じ内容の再送信には同じ値を、内容を変えた要求には新しい値を使う */
export type MutationOptions = RequestOptions & { operationId: OperationId }

export type Session = {
  token: string
  userId: UserId
  createdAt: number
  expiresAt: number
  /** 直近にパスワードを確かめた時刻（重要な操作の前の再認証）。ログインの時刻を含む */
  recentAuthAt: number
}

/** 模擬の送信の記録（実際のメールは送らない）。確認コードと招待のリンクを、検証用の表示と検品が読む */
export type MockMessage = {
  to: string
  kind: "mfa-code" | "email-verification" | "recovery-code" | "invitation" | "already-registered"
  /** 確認コード（mfa-code、email-verification、recovery-code） */
  code?: string
  /** 招待のリンクに含める値（invitation） */
  token?: string
  at: number
  expiresAt: number | null
}

/** 認証の途中の状態（多要素認証、メールアドレスの確認、再設定）。データの種付きの生成には含めない */
export type AuthState = {
  challenges: Record<string, { userId: UserId; code: string; expiresAt: number; attempts: number; sentAt: number }>
  /** code が null の記録は、登録済みのメールアドレスでの登録の申請（照合は常に失敗する。登録の有無を、応答から区別できないようにする） */
  verifications: Record<string, { code: string | null; expiresAt: number; sentAt: number; attempts: number }>
  recoveries: Record<string, { code: string | null; expiresAt: number; sentAt: number; attempts: number; used: boolean }>
  tickets: Record<string, { email: string; expiresAt: number }>
  /** 登録されていないメールアドレスへのログインの失敗の記録（登録の有無で応答を変えないため、同じ制限をかける） */
  failures: Record<string, number[]>
  outbox: MockMessage[]
  seq: number
}

export const createAuthState = (): AuthState => ({ challenges: {}, verifications: {}, recoveries: {}, tickets: {}, failures: {}, outbox: [], seq: 0 })

export type ServiceComponent = "auth" | "customers" | "analytics" | "imports" | "applications" | "members" | "settings" | "notifications"
export type ComponentHealth = "operational" | "degraded" | "partial-outage" | "outage" | "maintenance" | "recovering"

export type ReferenceEvent =
  /** セッションが変わった（ログイン、ログアウト、期限切れ、別の利用者への切り替え） */
  | { type: "session"; reason: "signed-in" | "signed-out" | "expired" | "revoked"; userId: UserId | null }
  /** 組織の認可が変わった。画面は権限を取得し直す（内容は、access.get で取得する） */
  | { type: "access"; workspaceId: WorkspaceId; revision: number }
  /** 業務データが変わった。origin が request は利用者の要求、external はほかの利用者の変更、job はジョブの処理 */
  /** 業務データが変わった。変わった記録の ID は含めない（閲覧できない記録の ID を、知らせから読み取れないようにする） */
  | { type: "data"; workspaceId: WorkspaceId; entity: DataEntity; origin: "request" | "external" | "job" }
  /** 通知が作られた（内容は含めない。notifications.subscribe か notifications.list で受け取る） */
  /** 通知が作られた。宛先と通知の ID は含めない（内容は、api.notifications.subscribe で、宛先のセッションにだけ届く） */
  | { type: "notification"; workspaceId: WorkspaceId }
  /** ジョブの状態が変わった。ジョブの ID は含めない（ジョブを閲覧できない利用者の画面にも届くため） */
  | { type: "job"; workspaceId: WorkspaceId }
  /** サービスの状態、接続の状態が変わった */
  | { type: "system" }
  /** データを初期の状態に戻した（検証用の操作） */
  | { type: "reset" }

export type DataEntity = "customer" | "contract" | "application" | "job" | "member" | "role" | "invitation" | "settings" | "target" | "workspace" | "profile"

export type OperationRecord = {
  id: OperationId
  kind: string
  workspaceId: WorkspaceId | null
  userId: UserId
  /** 要求の内容の指紋。同じ operationId で内容の異なる要求を、再送信として扱わない */
  fingerprint: string
  /** 照会にも必要な権限（処理に必要だった権限） */
  permissions: PermissionId[]
  /**
   * 処理した時点の、利用者の権限の一覧（組織に属さない要求は null）。応答の値は、この権限で作っている。
   * 照会と再送信は、現在の権限が同じ場合だけ、そのときの応答の値を返す
   */
  viewer: string | null
  status: "applied" | "rejected"
  result: MutationResult<unknown> | BatchResult
  at: number
}

/** 認証と所属を確かめた結果 */
export type Authorized = { session: Session; user: User; workspace: Workspace; member: Member; role: Role }

/** 処理の中で、確定した失敗として応答するための例外（サービスの中だけで使う） */
export class Reject extends Error {
  constructor(
    readonly reason: RejectionReason,
    message: string,
    readonly extra: { code?: string; fieldErrors?: Record<string, string>; current?: unknown } = {}
  ) {
    super(message)
  }
}

export const SESSION_TTL_MS = 8 * 3_600_000
/** 重要な操作（組織の所有者の変更、パスワードの変更など）の前に、パスワードを確かめてから有効な時間 */
export const RECENT_AUTH_WINDOW_MS = 10 * 60_000

type Guard = { permissions?: readonly PermissionId[]; feature?: FeatureId; recentAuth?: boolean }

const clone = <T,>(v: T): T => (v === undefined || v === null ? v : structuredClone(v))

// ---------------------------------------------------------------- 中核
export function createCore({ data, clock, transport }: { data: ReferenceData; clock: MockClock; transport: Transport }) {
  const listeners = new Set<(event: ReferenceEvent) => void>()
  const state = {
    data,
    session: null as Session | null,
    tokenSeq: 0,
    operations: new Map<OperationId, OperationRecord>(),
    /**
     * 記録に残さない内容（パスワードなど）の、再送信の照合用の値。operationId ごとに持つ。
     * 処理の記録（operations）と要求の記録には含めない（control.operations()、control.requests() に出ない）
     */
    operationSecrets: new Map<OperationId, string>(),
    health: {} as Partial<Record<ServiceComponent, ComponentHealth>>,
    /** 通知の購読（利用者と組織ごと） */
    subscriptions: new Set<{ token: string; userId: UserId; workspaceId: WorkspaceId; listener: (n: NotificationView) => void }>(),
    seriesCaches: new Map<string, ReturnType<typeof createSeriesCache>>(),
    /** 閲覧できない明細の件数を、応答に含めるか（製品の情報公開の方針の例） */
    hiddenCountPolicy: "show" as "show" | "hide",
    auth: createAuthState(),
  }

  const emit = (event: ReferenceEvent) => {
    for (const l of [...listeners]) l(event)
  }

  const now = () => clock.now()
  const workspaceOf = (id: WorkspaceId) => state.data.workspaces.find((w) => w.id === id)
  const userOf = (id: UserId | null) => (id === null ? undefined : state.data.users.find((u) => u.id === id))
  const todayIn = (workspaceId: WorkspaceId): DateString => dateStringIn(workspaceOf(workspaceId)?.timeZone ?? "UTC", now())

  function nextId(kind: string, prefix: string, width = 4) {
    const n = state.data.counters[kind] ?? 1
    state.data.counters[kind] = n + 1
    return `${prefix}_${String(n).padStart(width, "0")}`
  }

  // ------------------------------------------------------------ セッションと認可
  function currentSession(): Session | null {
    const s = state.session
    if (!s) return null
    if (now() >= s.expiresAt) {
      state.session = null
      emit({ type: "session", reason: "expired", userId: s.userId })
      return null
    }
    return s
  }

  function startSession(userId: UserId): Session {
    const t = now()
    const session: Session = { token: `session-${++state.tokenSeq}`, userId, createdAt: t, expiresAt: t + SESSION_TTL_MS, recentAuthAt: t }
    state.session = session
    // 期限に達した時点で、要求がなくても、失効を知らせる（模擬の時計を進めただけで、保護された画面が残らないようにする）
    clock.schedule(() => {
      if (state.session === session) currentSession()
    }, SESSION_TTL_MS)
    emit({ type: "session", reason: "signed-in", userId })
    return session
  }

  function endSession(reason: "signed-out" | "expired" | "revoked") {
    const s = state.session
    if (!s) return
    state.session = null
    emit({ type: "session", reason, userId: s.userId })
  }

  /** セッションと、要求の利用者の一致を確かめる。確かめられない場合は Reject（unauthenticated） */
  function requireSession(userId: UserId): { session: Session; user: User } {
    const session = currentSession()
    if (!session) throw new Reject("unauthenticated", "ログインの有効期限が切れました。もう一度ログインしてください。", { code: "session-expired" })
    if (session.userId !== userId) throw new Reject("unauthenticated", "別のアカウントでログインしています。もう一度ログインしてください。", { code: "session-user-mismatch" })
    const user = userOf(userId)
    if (!user || user.status !== "active") throw new Reject("unauthenticated", "このアカウントは利用できません。", { code: "account-unavailable" })
    return { session, user }
  }

  const roleOf = (member: Member) => state.data.roles.find((r) => r.id === member.roleId && r.workspaceId === member.workspaceId)
  const memberOf = (userId: UserId, workspaceId: WorkspaceId) => state.data.members.find((m) => m.userId === userId && m.workspaceId === workspaceId)
  const featuresOf = (workspace: Workspace): FeatureId[] => workspacePlanFeatures[workspace.plan].features

  /** セッション、所属、権限、契約プランの機能、直近の再認証を確かめる */
  function authorize(scope: RequestScope, guard: Guard = {}): Authorized {
    const { session, user } = requireSession(scope.userId)
    const workspace = workspaceOf(scope.workspaceId)
    const member = workspace ? memberOf(scope.userId, scope.workspaceId) : undefined
    const role = member ? roleOf(member) : undefined
    // 所属していない組織は、存在を知らせない（権限がない場合と同じ応答にする）
    if (!workspace || !member || member.status !== "active" || !role) throw new Reject("forbidden", "この組織を利用する権限がありません。", { code: "not-a-member" })
    const missing = (guard.permissions ?? []).filter((p) => !role.permissions.includes(p))
    if (missing.length > 0) throw new Reject("forbidden", "この操作の権限がありません。", { code: "missing-permission" })
    if (guard.feature && !featuresOf(workspace).includes(guard.feature)) throw new Reject("forbidden", "この組織の契約プランでは利用できません。", { code: "entitlement" })
    if (guard.recentAuth && now() - session.recentAuthAt > RECENT_AUTH_WINDOW_MS) {
      throw new Reject("precondition", "この操作の前に、パスワードをもう一度確かめる必要があります。", { code: "reauthentication-required" })
    }
    return { session, user, workspace, member, role }
  }

  const can = (auth: Authorized, permission: PermissionId) => auth.role.permissions.includes(permission)

  // ------------------------------------------------------------ サービスの状態
  const healthOf = (component: ServiceComponent): ComponentHealth => state.health[component] ?? "operational"
  const unavailable = (component: ServiceComponent) => healthOf(component) === "outage" || healthOf(component) === "maintenance"

  // ------------------------------------------------------------ 要求の処理
  const toRejection = (operationId: OperationId | null, e: Reject): Rejection => ({
    outcome: "rejected",
    operationId,
    reason: e.reason,
    code: e.extra.code ?? null,
    message: e.message,
    ...(e.extra.fieldErrors ? { fieldErrors: e.extra.fieldErrors } : {}),
    ...(e.extra.current !== undefined ? { current: clone(e.extra.current) } : {}),
  })

  const toRequestError = (e: Reject) =>
    new ReferenceRequestError(e.reason === "precondition" ? "invalid" : e.reason, e.message, { rule: e.extra.code ?? null, fieldErrors: e.extra.fieldErrors, current: clone(e.extra.current) })

  /** 注入した失敗。reason は invalid の項目の理由（fieldErrors）。指定しない invalid は、項目の理由のない一般的な拒否 */
  const injectedReject = (mode: FailureMode | null, reason?: string): Reject | null => {
    switch (mode) {
      case "rejected":
        return new Reject("failed", "サーバーで問題が起きたため、処理できませんでした。", { code: "server-rejected" })
      case "conflict":
        return new Reject("conflict", "ほかの場所で変更されていたため、処理しませんでした。", { code: "version-mismatch" })
      case "forbidden":
        return new Reject("forbidden", "この操作の権限がありません。", { code: "missing-permission" })
      case "invalid":
        return new Reject("invalid", "入力した内容を受け付けられませんでした。", { code: "validation", ...(reason === undefined ? {} : { fieldErrors: { value: reason } }) })
      default:
        return null
    }
  }

  type QueryMeta = { kind: string; component: ServiceComponent; key: string; payload?: unknown; signal?: AbortSignal; /** 状態を変える要求か（記録用） */ mutation?: boolean }

  /**
   * 取得の要求。確定した失敗（認証の失効、権限不足、対象なし）は ReferenceRequestError で返す。
   * read が返した値は、実行した時点の複製を応答にする（後からのデータの変更が、前の応答に影響しない）。
   */
  function query<T>(meta: QueryMeta, scope: RequestScope, guard: Guard, read: (auth: Authorized) => T): Promise<T> {
    return transport.perform({ kind: meta.kind, workspaceId: scope.workspaceId, userId: scope.userId, key: meta.key, mutation: meta.mutation ?? false, payload: meta.payload, signal: meta.signal }, (injected, reason) => {
      if (unavailable(meta.component)) throw new ReferenceRequestError("unavailable", "サービスが応答しませんでした")
      try {
        const forced = injectedReject(injected, reason)
        if (forced) throw forced
        return clone(read(authorize(scope, guard)))
      } catch (e) {
        if (e instanceof Reject) throw toRequestError(e)
        throw e
      }
    })
  }

  /** 組織に属さない要求（認証、セッションの確認、公開の情報）。scope がない。結果の型は、サービスごとに決める */
  function publicQuery<T>(meta: QueryMeta, read: () => T): Promise<T> {
    return transport.perform({ kind: meta.kind, workspaceId: null, userId: state.session?.userId ?? null, key: meta.key, mutation: meta.mutation ?? false, payload: meta.payload, signal: meta.signal }, (injected, reason) => {
      if (unavailable(meta.component)) throw new ReferenceRequestError("unavailable", "サービスが応答しませんでした")
      try {
        const forced = injectedReject(injected, reason)
        if (forced) throw forced
        return clone(read())
      } catch (e) {
        if (e instanceof Reject) throw toRequestError(e)
        throw e
      }
    })
  }

  type MutationMeta = QueryMeta & { operationId: OperationId }

  /** 利用者の権限の一覧（応答の値を作るときの、閲覧の範囲） */
  const viewerOf = (auth: Authorized) => [...auth.role.permissions].sort().join(",")

  /**
   * 記録した応答の値を、現在の認可で返してよいか。次の場合は返さない（処理した時点の値を、閲覧できなくなった利用者に示さない）。
   * - 利用者の権限が、処理した時点と異なる（契約から求めた値などを、権限を失った後に返さない）
   * - 応答が含む顧客を、現在は閲覧できない（処理の後に、閲覧を限った顧客になった）
   * 削除された顧客は、対象にしない（現在のデータにない）。組織に属さない要求（本人の設定）は、常に返す
   */
  function resultVisible(record: OperationRecord, auth: Authorized | null): boolean {
    if (record.workspaceId === null || record.viewer === null) return true
    if (!auth || viewerOf(auth) !== record.viewer) return false
    const ids = new Set<string>()
    const walk = (v: unknown) => {
      if (typeof v === "string") {
        if (/^cus_\d+$/.test(v)) ids.add(v)
      } else if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v === "object") Object.values(v).forEach(walk)
    }
    walk(record.result)
    for (const id of ids) {
      const customer = state.data.customers.find((c) => c.id === id && c.workspaceId === record.workspaceId)
      if (customer && !canViewCustomer(record.userId, record.workspaceId, customer)) return false
    }
    return true
  }

  const unverifiable = () => new ReferenceRequestError("unverifiable", "この操作は処理されていますが、現在のログインの状態と権限では、結果を確認できません。", { rule: "applied-result-unavailable" })

  function recordOperation(meta: MutationMeta, scope: { userId: UserId; workspaceId: WorkspaceId | null }, fingerprint: string, guard: Guard, result: MutationResult<unknown> | BatchResult, auth: Authorized | null = null) {
    // 処理済み（applied）の記録は、後から届いた拒否（セッションの失効、権限の変更の後の再送信など）で上書きしない。
    // 上書きすると、照会が「処理されていない」と答え、次の再送信で同じ処理がもう一度適用される
    if (state.operations.get(meta.operationId)?.status === "applied") return
    state.operations.set(meta.operationId, {
      id: meta.operationId,
      kind: meta.kind,
      workspaceId: scope.workspaceId,
      userId: scope.userId,
      fingerprint,
      permissions: [...(guard.permissions ?? [])],
      viewer: auth ? viewerOf(auth) : null,
      status: result.outcome === "rejected" ? "rejected" : "applied",
      result: clone(result),
      at: now(),
    })
  }

  /**
   * 前に処理した同じ operationId の要求があれば、その結果を返す（処理し直さない）。
   * 拒否した要求は副作用がないため、同じ operationId でも処理し直す。内容の異なる要求は、再送信として扱わずに拒否する。
   */
  function replay(meta: MutationMeta, scope: { userId: UserId; workspaceId: WorkspaceId | null }, fingerprint: string, auth: Authorized | null = null): MutationResult<unknown> | BatchResult | null {
    const prev = state.operations.get(meta.operationId)
    if (!prev || prev.status !== "applied") return null
    // 利用者、組織、種類、内容のどれかが異なる要求は、再送信ではない（別の組織で処理した結果を、成功として返さない）
    if (prev.kind !== meta.kind || prev.userId !== scope.userId || prev.workspaceId !== scope.workspaceId || prev.fingerprint !== fingerprint) {
      throw new Reject("invalid", "同じ要求の ID が、別の内容の要求に使われています。", { code: "operation-id-reused" })
    }
    // 処理した時点の応答を、現在の認可で返せない場合は、値を返さない。処理されていないとも答えない（例外。結果は不明のまま）
    if (!resultVisible(prev, auth)) throw unverifiable()
    return { ...clone(prev.result), replayed: true } as MutationResult<unknown> | BatchResult
  }

  /** 同じ内容の要求を、前に処理しているか */
  function appliedBefore(meta: MutationMeta, scope: { userId: UserId; workspaceId: WorkspaceId | null }, fingerprint: string): boolean {
    const prev = state.operations.get(meta.operationId)
    return !!prev && prev.status === "applied" && prev.kind === meta.kind && prev.userId === scope.userId && prev.workspaceId === scope.workspaceId && prev.fingerprint === fingerprint
  }

  /** 認証か認可の失敗（セッションの失効、別の利用者のセッション、権限の喪失） */
  const deniedAccess = (e: unknown): e is Reject => e instanceof Reject && (e.reason === "forbidden" || e.reason === "unauthenticated")

  /**
   * 変更の要求の認可。処理済みの要求の再送信で、セッションか権限を失っている場合は、確定した失敗（rejected。処理されて
   * いない）として答えない。その操作は処理されているため、結果を確認できないこと（unverifiable）を、例外で返す。
   * 確定した失敗として答えると、画面が新しい operationId で送り直し、同じ処理が 2 回行われる
   */
  function authorizeMutation(meta: MutationMeta, scope: RequestScope, guard: Guard, fingerprint: string): Authorized {
    try {
      return authorize(scope, guard)
    } catch (e) {
      if (deniedAccess(e) && appliedBefore(meta, scope, fingerprint)) throw unverifiable()
      throw e
    }
  }

  const fingerprintOf = (meta: MutationMeta) => JSON.stringify([meta.kind, meta.key, meta.payload ?? null])

  /**
   * 1 つの対象の変更の要求。apply は、検証の後でデータを変え、応答の値を返す。確定した失敗は Reject を投げる
   * （apply は、Reject を投げる前にデータを変えない）。結果は operationId ごとに記録し、operations.status で照会できる。
   */
  function mutate<T>(meta: MutationMeta, scope: RequestScope, guard: Guard, apply: (auth: Authorized) => T): Promise<MutationResult<T>> {
    return transport.perform(
      { kind: meta.kind, workspaceId: scope.workspaceId, userId: scope.userId, key: meta.key, operationId: meta.operationId, mutation: true, payload: meta.payload, signal: meta.signal },
      (injected, reason): MutationResult<T> => {
        if (unavailable(meta.component)) throw new ReferenceRequestError("unavailable", "サービスが応答しませんでした")
        const fingerprint = fingerprintOf(meta)
        let result: MutationResult<T>
        let auth: Authorized | null = null
        try {
          auth = authorizeMutation(meta, scope, guard, fingerprint)
          const prev = replay(meta, scope, fingerprint, auth)
          if (prev) return prev as MutationResult<T>
          const forced = injectedReject(injected, reason)
          if (forced) throw forced
          result = { outcome: "succeeded", operationId: meta.operationId, value: clone(apply(auth)), replayed: false }
        } catch (e) {
          if (!(e instanceof Reject)) throw e
          result = toRejection(meta.operationId, e)
          // 別の内容の要求への ID の使い回しは、前に処理した要求の記録を上書きしない
          if (e.extra.code === "operation-id-reused") return result
        }
        recordOperation(meta, scope, fingerprint, guard, result, auth)
        return clone(result)
      }
    )
  }

  /** 複数の対象の変更の要求。apply は、対象ごとの結果を返す（1 件の失敗で、ほかの対象の処理をやめない） */
  function mutateBatch(meta: MutationMeta, scope: RequestScope, guard: Guard, apply: (auth: Authorized) => ItemResult[]): Promise<BatchResult> {
    return transport.perform(
      { kind: meta.kind, workspaceId: scope.workspaceId, userId: scope.userId, key: meta.key, operationId: meta.operationId, mutation: true, payload: meta.payload, signal: meta.signal },
      (injected, reason): BatchResult => {
        if (unavailable(meta.component)) throw new ReferenceRequestError("unavailable", "サービスが応答しませんでした")
        const fingerprint = fingerprintOf(meta)
        let result: BatchResult
        let auth: Authorized | null = null
        try {
          auth = authorizeMutation(meta, scope, guard, fingerprint)
          const prev = replay(meta, scope, fingerprint, auth)
          if (prev) return prev as BatchResult
          const forced = injectedReject(injected, reason)
          if (forced) throw forced
          const items = apply(auth)
          result = { outcome: "batch", operationId: meta.operationId, summary: summarizeItems(items), items, replayed: false }
        } catch (e) {
          if (!(e instanceof Reject)) throw e
          result = toRejection(meta.operationId, e)
          // 別の内容の要求への ID の使い回しは、前に処理した要求の記録を上書きしない
          if (e.extra.code === "operation-id-reused") return result
        }
        recordOperation(meta, scope, fingerprint, guard, result, auth)
        return clone(result)
      }
    )
  }

  /**
   * 組織に属さない変更（認証、登録、組織の作成）。セッションを使う場合は、apply の中で requireSession を呼ぶ。
   * operationId を渡した場合だけ、結果を記録する。
   */
  function publicMutate<T>(
    meta: QueryMeta & {
      operationId?: OperationId
      userId?: UserId | null
      /**
       * 要求の内容のうち、記録に残さない値（パスワードなど）。同じ operationId の再送信で、この値が異なる場合は、
       * 別の内容の要求として拒否する（前の結果を、別の内容の要求の成功として返さない）
       */
      secret?: string
    },
    apply: () => T
  ): Promise<MutationResult<T>> {
    const operationId = meta.operationId ?? null
    return transport.perform(
      { kind: meta.kind, workspaceId: null, userId: meta.userId ?? state.session?.userId ?? null, key: meta.key, operationId, mutation: true, payload: meta.payload, signal: meta.signal },
      (injected, reason): MutationResult<T> => {
        if (unavailable(meta.component)) throw new ReferenceRequestError("unavailable", "サービスが応答しませんでした")
        const fingerprint = JSON.stringify([meta.kind, meta.key, meta.payload ?? null])
        let result: MutationResult<T>
        try {
          if (operationId && meta.userId) {
            const own = { userId: meta.userId, workspaceId: null }
            // 前の結果を返す前に、現在のセッションが、その利用者のものであることを確かめる。
            // 処理済みの要求の再送信は、セッションを失っていても、確定した失敗として答えない
            try {
              requireSession(meta.userId)
            } catch (e) {
              if (deniedAccess(e) && appliedBefore({ ...meta, operationId }, own, fingerprint)) throw unverifiable()
              throw e
            }
            // 記録に残さない内容が異なる再送信は、別の内容の要求である
            if (meta.secret !== undefined && appliedBefore({ ...meta, operationId }, own, fingerprint) && state.operationSecrets.get(operationId) !== meta.secret) {
              throw new Reject("invalid", "同じ要求の ID が、別の内容の要求に使われています。", { code: "operation-id-reused" })
            }
            const prev = replay({ ...meta, operationId }, own, fingerprint)
            if (prev) return prev as MutationResult<T>
          }
          const forced = injectedReject(injected, reason)
          if (forced) throw forced
          result = { outcome: "succeeded", operationId, value: clone(apply()), replayed: false }
          if (operationId && meta.userId && meta.secret !== undefined) state.operationSecrets.set(operationId, meta.secret)
        } catch (e) {
          if (!(e instanceof Reject)) throw e
          result = toRejection(operationId, e)
          if (e.extra.code === "operation-id-reused") return result
        }
        if (operationId && meta.userId) recordOperation({ ...meta, operationId }, { userId: meta.userId, workspaceId: null }, fingerprint, {}, result)
        return clone(result)
      }
    )
  }

  // ------------------------------------------------------------ 版の照合
  /** 記録の版を確かめる。一致しなければ競合（現在の値を、閲覧できる場合だけ応答に含める） */
  function checkVersion(current: { version: number }, expected: number, visible: unknown = undefined) {
    if (!Number.isInteger(expected)) throw new Reject("invalid", "版の指定が正しくありません。", { code: "version-required" })
    if (current.version !== expected) {
      throw new Reject("conflict", "ほかの場所で変更されていたため、保存しませんでした。最新の内容を確かめてください。", { code: "version-mismatch", current: visible })
    }
  }

  // ------------------------------------------------------------ データの版、認可の版
  /**
   * 業務データの版を進め、変更を知らせる。ids は、変わった記録（呼び出す側の記録として受け取る。知らせには含めない。
   * 知らせは、すべての購読に届くため、閲覧できない記録の ID を含めない）
   */
  function bumpData(workspaceId: WorkspaceId, entity: DataEntity, _ids: string[], origin: "request" | "external" | "job" = "request") {
    state.data.dataVersions[workspaceId] = (state.data.dataVersions[workspaceId] ?? 0) + 1
    state.seriesCaches.clear()
    emit({ type: "data", workspaceId, entity, origin })
  }

  function bumpAuthz(workspaceId: WorkspaceId) {
    const revision = (state.data.authzRevisions[workspaceId] ?? 0) + 1
    state.data.authzRevisions[workspaceId] = revision
    emit({ type: "access", workspaceId, revision })
  }

  // ------------------------------------------------------------ 集計
  /** 組織の集計の入力（その組織の顧客と契約だけ）と、条件ごとの系列。データの版と今日が変わったら作り直す */
  function metricsFor(workspaceId: WorkspaceId) {
    const workspace = workspaceOf(workspaceId)!
    const today = todayIn(workspaceId)
    const key = `${workspaceId}:${state.data.dataVersions[workspaceId]}:${today}:${JSON.stringify(workspace.costRates)}`
    const input: MetricsInput = {
      workspace,
      customers: state.data.customers.filter((c) => c.workspaceId === workspaceId),
      contracts: state.data.contracts.filter((k) => k.workspaceId === workspaceId),
      dataStart: state.data.dataStart,
      today,
    }
    let series = state.seriesCaches.get(key)
    if (!series) {
      series = createSeriesCache(input)
      state.seriesCaches.set(key, series)
    }
    return { input, series, today }
  }

  // ------------------------------------------------------------ 業務イベントと通知
  /** 通知の配信の設定の、実際に適用される値（必須 → 組織の強制 → 個人 → 組織の標準 → 製品の既定） */
  function effectiveChannel(userId: UserId, workspaceId: WorkspaceId, key: NotificationSettingKey): boolean {
    if (mandatoryNotifications.some((m) => m.key === key)) return true
    if (key === "security.email" && state.data.policies[workspaceId]?.values.enforceSecurityEmail) return true
    const personal = state.data.notificationPreferences[`${userId}@${workspaceId}`]?.values.channels[key]
    if (personal !== undefined) return personal
    const org = state.data.notificationDefaults[workspaceId]?.[key]
    return org ?? productNotificationDefaults[key]
  }

  /**
   * 業務イベントを記録する。処理が成功した後にだけ呼ぶ（失敗した処理のイベントと通知を作らない）。
   * summary と changes は、この時点の値を保存する。
   */
  function recordEvent(input: {
    workspaceId: WorkspaceId
    type: BusinessEventType
    actorId: UserId | null
    target: TargetRef | null
    summary: string
    changes?: BusinessEvent["changes"]
    operationId?: OperationId | null
  }): BusinessEvent {
    const event: BusinessEvent = {
      id: nextId("event", "evt", 6),
      workspaceId: input.workspaceId,
      type: input.type,
      actorId: input.actorId,
      actorName: input.actorId ? (userOf(input.actorId)?.name ?? "") : "システム",
      at: now(),
      target: clone(input.target),
      summary: input.summary,
      changes: clone(input.changes ?? []),
      operationId: input.operationId ?? null,
    }
    state.data.events.push(event)
    return event
  }

  /** 利用者が、その組織で、顧客を閲覧できるか（閲覧を限った顧客は、customers.view-restricted が必要） */
  function canViewCustomer(userId: UserId, workspaceId: WorkspaceId, customer: { workspaceId: WorkspaceId; restricted: boolean }): boolean {
    const member = memberOf(userId, workspaceId)
    const role = member && member.status === "active" ? roleOf(member) : undefined
    if (!role || customer.workspaceId !== workspaceId || !role.permissions.includes("customers.view")) return false
    return !customer.restricted || role.permissions.includes("customers.view-restricted")
  }

  /**
   * 利用者が、通知の対象を、現在の権限で閲覧できるか。対象が顧客と契約の場合は、その顧客を閲覧できること。
   * 削除した顧客は、削除した時点の閲覧の制限（DeletedCustomer）で判定する（名前は残っていないため、移動先は「見つかりません」を示す）。
   * どちらの記録もない顧客は、判定できないため閲覧できないとする
   */
  function canViewTarget(userId: UserId, workspaceId: WorkspaceId, target: TargetRef | null, requires: readonly PermissionId[]): boolean {
    const member = memberOf(userId, workspaceId)
    const role = member && member.status === "active" ? roleOf(member) : undefined
    if (!role || requires.some((p) => !role.permissions.includes(p))) return false
    if (!target) return true
    if (target.kind === "job") return role.permissions.includes(target.jobKind === "import" ? "imports.run" : "analytics.view") && state.data.jobs.some((j) => j.id === target.id && j.workspaceId === workspaceId)
    if (target.kind === "member") return role.permissions.includes("members.view") && state.data.members.some((m) => m.id === target.id && m.workspaceId === workspaceId)
    if (target.kind === "role") return role.permissions.includes("roles.view") && state.data.roles.some((r) => r.id === target.id && r.workspaceId === workspaceId)
    if (target.kind === "application") return role.permissions.includes("applications.view") && state.data.applications.some((a) => a.id === target.id && a.workspaceId === workspaceId)
    if (target.kind === "settings") return target.id !== "organization" || role.permissions.includes("settings.org.view")
    const customerId = target.kind === "customer" ? target.id : target.customerId
    const customer = state.data.customers.find((c) => c.id === customerId) ?? state.data.deletedCustomers.find((c) => c.id === customerId)
    if (!customer || !canViewCustomer(userId, workspaceId, customer)) return false
    return target.kind === "customer" || role.permissions.includes("contracts.view")
  }

  /**
   * 通知の応答の形。宛先が、現在の権限で対象または内容を閲覧できない場合は、タイトル、対象、集約のキーを返さない。
   * 取得（notifications.list）と購読の両方で使う（作った時点の判定だけでは、後の権限の失効、閲覧の制限、削除を反映できない）
   */
  function notificationView(n: NotificationRecord): NotificationView {
    const { title, target, groupKey, ...rest } = clone(n)
    if (canViewTarget(n.userId, n.workspaceId, n.target, n.requires)) return { ...rest, withheld: false, title, target, groupKey }
    return { ...rest, withheld: true, title: "", target: null, groupKey: null }
  }

  /** 顧客を削除する。閲覧の可否の判定に必要な値（組織、閲覧の制限）だけを残す */
  function removeCustomer(customer: Customer) {
    state.data.customers = state.data.customers.filter((c) => c.id !== customer.id)
    state.data.deletedCustomers = [...state.data.deletedCustomers.filter((c) => c.id !== customer.id), { id: customer.id, workspaceId: customer.workspaceId, restricted: customer.restricted }]
  }

  /**
   * 通知を作る。同じイベントと宛先の組からは 1 件だけ作る（重複を防ぐ）。宛先が組織の有効なメンバーでない場合、
   * 宛先が対象を閲覧できない場合、宛先のアプリ内の配信が無効な場合は作らない。作った通知は、購読している画面へ届ける。
   */
  function notify(input: {
    eventId: string
    workspaceId: WorkspaceId
    userId: UserId
    type: NotificationType
    title: string
    target: TargetRef | null
    groupKey?: string | null
    /** 通知の内容を知るために必要な権限（契約の内容を含む通知の contracts.view など）。宛先が持たない場合は作らない */
    requires?: readonly PermissionId[]
  }): NotificationRecord | null {
    const member = memberOf(input.userId, input.workspaceId)
    if (!member || member.status !== "active") return null
    // 宛先が対象を閲覧できない場合は、通知を作らない（通知の文と対象の名前から、閲覧できない情報を知らせない）
    if (!canViewTarget(input.userId, input.workspaceId, input.target, input.requires ?? [])) return null
    if (state.data.notifications.some((n) => n.eventId === input.eventId && n.userId === input.userId && n.workspaceId === input.workspaceId)) return null
    if (!effectiveChannel(input.userId, input.workspaceId, `${input.type}.in-app`)) return null
    const n = state.data.counters.notification ?? 1
    const record: NotificationRecord = {
      id: nextId("notification", "ntf", 6),
      eventId: input.eventId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      type: input.type,
      title: input.title,
      target: clone(input.target),
      createdAt: now(),
      read: false,
      sequence: n,
      groupKey: input.groupKey ?? null,
      requires: [...(input.requires ?? [])],
    }
    state.data.notifications.push(record)
    emit({ type: "notification", workspaceId: record.workspaceId })
    for (const sub of [...state.subscriptions]) {
      // 購読したセッションが有効な間だけ届ける（ログアウト、別の利用者への切り替えの後は届けない）
      if (sub.userId !== record.userId || sub.workspaceId !== record.workspaceId) continue
      if (state.session?.token !== sub.token) continue
      sub.listener(notificationView(record))
    }
    return record
  }

  return {
    state,
    clock,
    transport,
    now,
    todayIn,
    nextId,
    emit,
    subscribe(listener: (event: ReferenceEvent) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    currentSession,
    startSession,
    endSession,
    requireSession,
    authorize,
    can,
    workspaceOf,
    userOf,
    memberOf,
    roleOf,
    featuresOf,
    healthOf,
    query,
    publicQuery,
    mutate,
    mutateBatch,
    publicMutate,
    checkVersion,
    bumpData,
    bumpAuthz,
    metricsFor,
    effectiveChannel,
    canViewCustomer,
    notificationView,
    removeCustomer,
    resultVisible,
    recordEvent,
    notify,
    clone,
  }
}

export type Core = ReturnType<typeof createCore>
