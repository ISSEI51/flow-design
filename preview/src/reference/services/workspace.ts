// Pages の共通の基盤：通知、初回のセットアップ、サービスの状態、要求の結果の照会の模擬（プレビュー専用。Registry には含めない）。

import type { ServiceStatusReport } from "@/patterns/system-status"
import type { NotificationPage } from "@/patterns/notification-feed"

import { Reject, type Authorized, type ComponentHealth, type Core, type MutationOptions, type RequestOptions, type RequestScope, type ServiceComponent } from "../core"
import { isValidTimeZone } from "@/patterns/analysis-time"
import { REFERENCE_TIME_ZONE, systemRolesFor } from "../fixture"
import { referenceScopeKey, type NotificationId, type NotificationView, type OperationId, type PermissionId, type UserId, type WorkspaceId } from "../model"
import { ReferenceNetworkError, type BatchResult, type MutationResult } from "../results"

// ---------------------------------------------------------------- 通知
/** 既読の更新の応答（Registry の ReadUpdateReport）。実際に更新した ID、件数、処理した範囲、スコープを返す */
export type ReadUpdate = { updated: NotificationId[]; count: number; until: number | null; scope: string }

export function createNotificationService(core: Core) {
  const data = () => core.state.data
  const own = (scope: RequestScope) => data().notifications.filter((n) => n.userId === scope.userId && n.workspaceId === scope.workspaceId)

  return {
    /**
     * 自分あての、この組織の通知（新しい順）。useNotificationFeed の fetcher に使う。
     * before に sequence を渡すと、それより古い通知を返す。asOf は、応答が反映している sequence の最大値
     */
    list(scope: RequestScope, input: { limit?: number; before?: number } = {}, options?: RequestOptions): Promise<NotificationPage<NotificationView>> {
      return core.query({ kind: "notifications.list", component: "notifications", key: JSON.stringify(input), payload: input, signal: options?.signal }, scope, {}, () => {
        const all = own(scope).sort((a, b) => b.sequence - a.sequence)
        const older = input.before === undefined ? all : all.filter((n) => n.sequence < input.before!)
        const limit = input.limit ?? 20
        return {
          // 宛先の現在の権限で、対象または内容を閲覧できない通知は、タイトルと対象を返さない（作った時点の判定に頼らない）
          items: older.slice(0, limit).map(core.notificationView),
          unreadCount: all.filter((n) => !n.read).length,
          hasMore: older.length > limit,
          asOf: all.length > 0 ? all[0].sequence : 0,
        }
      })
    },

    /** 既読・未読の更新。自分あての、この組織の通知だけを変える。実際に更新した ID を返す */
    setRead(scope: RequestScope, input: { ids: NotificationId[]; read: boolean }, options?: RequestOptions): Promise<ReadUpdate> {
      return core.query({ kind: "notifications.set-read", component: "notifications", key: `${input.read}:${input.ids.join(",")}`, payload: input, signal: options?.signal, mutation: true }, scope, {}, () => {
        const targets = own(scope).filter((n) => input.ids.includes(n.id))
        for (const n of targets) n.read = input.read
        return { updated: targets.map((n) => n.id), count: targets.length, until: null, scope: referenceScopeKey(scope) }
      })
    },

    /** 一括既読。until（sequence）までの未読だけを既読にする（開始した後に届いた通知を既読にしない） */
    markAllRead(scope: RequestScope, input: { until: number }, options?: RequestOptions): Promise<ReadUpdate> {
      return core.query({ kind: "notifications.read-all", component: "notifications", key: String(input.until), payload: input, signal: options?.signal, mutation: true }, scope, {}, () => {
        const targets = own(scope).filter((n) => !n.read && n.sequence <= input.until)
        for (const n of targets) n.read = true
        return { updated: targets.map((n) => n.id), count: targets.length, until: input.until, scope: referenceScopeKey(scope) }
      })
    },

    /**
     * 新着の通知の購読（リアルタイムの受信の模擬）。購読したセッションが有効な間、自分あての、この組織の通知だけが届く。
     * 届く通知の形は、取得と同じ（NotificationView）。
     * 戻り値を呼ぶと解除する。ログインしていない、所属していない場合は例外
     */
    subscribe(scope: RequestScope, listener: (notification: NotificationView) => void): () => void {
      let auth
      try {
        auth = core.authorize(scope)
      } catch (e) {
        if (e instanceof Reject) throw new Error(e.message)
        throw e
      }
      const entry = { token: auth.session.token, userId: scope.userId, workspaceId: scope.workspaceId, listener }
      core.state.subscriptions.add(entry)
      return () => void core.state.subscriptions.delete(entry)
    },
  }
}

// ---------------------------------------------------------------- 初回のセットアップと Getting Started
export type OnboardingTaskId = "first-customer" | "import-customers" | "first-contract" | "invite-members"

export type ChecklistState = {
  /** 作業の結果は、実際のデータから求める（画面の操作の記録ではない） */
  tasks: { id: OnboardingTaskId; title: string; permission: PermissionId; done: boolean; available: boolean }[]
  visibility: "expanded" | "collapsed" | "hidden"
  version: number
}

const onboardingTasks: { id: OnboardingTaskId; title: string; permission: PermissionId }[] = [
  { id: "first-customer", title: "最初の顧客を登録する", permission: "customers.create" },
  { id: "import-customers", title: "既存の顧客を取り込む", permission: "imports.run" },
  { id: "first-contract", title: "最初の契約を登録する", permission: "contracts.manage" },
  { id: "invite-members", title: "メンバーを招待する", permission: "members.manage" },
]

export function createOnboardingService(core: Core) {
  const data = () => core.state.data

  return {
    /**
     * 組織の作成（初回のセットアップ）。組織に所属していない利用者が、最初の組織を作る。
     * 標準のロールを作り、作成した利用者を所有者にする。顧客、契約、目標はない（空の状態から始まる）
     */
    createWorkspace(input: { userId: UserId; name: string; timeZone?: string; fiscalYearStartMonth?: number }, options: MutationOptions): Promise<MutationResult<{ workspaceId: WorkspaceId }>> {
      return core.publicMutate({ kind: "onboarding.create-workspace", component: "settings", key: input.userId, operationId: options.operationId, payload: input, signal: options.signal, userId: input.userId }, () => {
        const { user } = core.requireSession(input.userId)
        // 初回のセットアップは、有効な所属のない利用者だけができる（所属している利用者が、組織を重ねて作らない）
        if (data().members.some((m) => m.userId === user.id && m.status === "active")) {
          throw new Reject("precondition", "すでに組織に所属しているため、初回のセットアップはできません。", { code: "already-member" })
        }
        const name = input.name.trim()
        const timeZone = input.timeZone ?? REFERENCE_TIME_ZONE
        const fiscal = input.fiscalYearStartMonth ?? 4
        const errors: Record<string, string> = {}
        if (!name) errors.name = "組織の名前を入力してください"
        else if (name.length > 60) errors.name = "組織の名前は 60 文字以内で入力してください"
        if (!isValidTimeZone(timeZone)) errors.timeZone = "タイムゾーンを選んでください"
        if (!Number.isInteger(fiscal) || fiscal < 1 || fiscal > 12) errors.fiscalYearStartMonth = "会計年度の開始月を選んでください"
        if (Object.keys(errors).length > 0) throw new Reject("invalid", "入力した内容を保存できませんでした。", { code: "validation", fieldErrors: errors })
        const n = data().counters.workspace ?? 1
        const workspaceId = core.nextId("workspace", "ws")
        const t = core.now()
        data().workspaces.push({ id: workspaceId, name, plan: "standard", timeZone, weekStartsOn: 1, fiscalYearStartMonth: fiscal, businessHours: { start: "09:00", end: "18:00" }, costRates: {}, setupCompleted: true, createdAt: t, version: 1 })
        const roles = systemRolesFor(workspaceId, String(n).padStart(4, "0"), t)
        data().roles.push(...roles)
        data().members.push({ id: core.nextId("member", "mem"), workspaceId, userId: user.id, roleId: roles.find((r) => r.isOwner)!.id, status: "active", joinedAt: t, version: 1 })
        data().policies[workspaceId] = { values: { defaultLanguage: "ja", requireMfa: false, enforceSecurityEmail: false }, versions: { defaultLanguage: 1, requireMfa: 1, enforceSecurityEmail: 1 } }
        data().notificationDefaults[workspaceId] = {}
        data().notificationDefaultVersions[workspaceId] = {}
        data().authzRevisions[workspaceId] = 1
        data().dataVersions[workspaceId] = 1
        core.emit({ type: "access", workspaceId, revision: 1 })
        return { workspaceId }
      })
    },

    /** Getting Started の Checklist。完了は実際のデータから求め、権限のない作業は available を false にする */
    checklist(scope: RequestScope, options?: RequestOptions): Promise<ChecklistState> {
      return core.query({ kind: "onboarding.checklist", component: "settings", key: referenceScopeKey(scope), signal: options?.signal }, scope, {}, (auth) => {
        const ws = auth.workspace.id
        const done: Record<OnboardingTaskId, boolean> = {
          "first-customer": data().customers.some((c) => c.workspaceId === ws),
          "import-customers": data().jobs.some((j) => j.workspaceId === ws && j.kind === "import" && (j.state === "succeeded" || j.state === "partial")),
          "first-contract": data().contracts.some((k) => k.workspaceId === ws),
          "invite-members": data().members.filter((m) => m.workspaceId === ws).length > 1 || data().invitations.some((i) => i.workspaceId === ws),
        }
        const saved = data().checklists[referenceScopeKey(scope)]
        return {
          tasks: onboardingTasks.map((t) => ({ ...t, done: done[t.id], available: auth.role.permissions.includes(t.permission) })),
          visibility: saved?.visibility ?? "expanded",
          version: saved?.version ?? 0,
        }
      })
    },

    /** Checklist の表示の状態（展開、折りたたみ、非表示）の保存。作業の完了とは別に持つ */
    setChecklistVisibility(scope: RequestScope, input: { visibility: ChecklistState["visibility"] }, options: MutationOptions): Promise<MutationResult<{ visibility: ChecklistState["visibility"]; version: number }>> {
      return core.mutate({ kind: "onboarding.checklist-visibility", component: "settings", key: referenceScopeKey(scope), operationId: options.operationId, payload: input, signal: options.signal }, scope, {}, () => {
        if (!["expanded", "collapsed", "hidden"].includes(input.visibility)) throw new Reject("invalid", "この値は設定できません。", { code: "validation" })
        const key = referenceScopeKey(scope)
        const version = (data().checklists[key]?.version ?? 0) + 1
        data().checklists[key] = { visibility: input.visibility, version }
        return { visibility: input.visibility, version }
      })
    },
  }
}

// ---------------------------------------------------------------- サービスの状態と接続
export const serviceComponents: ServiceComponent[] = ["auth", "customers", "analytics", "imports", "applications", "members", "settings", "notifications"]
export const serviceComponentLabels: Record<ServiceComponent, string> = {
  auth: "ログイン",
  customers: "顧客と契約",
  analytics: "ダッシュボードと分析",
  imports: "取り込みと長時間の処理",
  applications: "申込",
  members: "メンバーとロール",
  settings: "設定",
  notifications: "通知",
}

export function createSystemService(core: Core) {
  return {
    /** サービスの状態（機能ごと）。ログインしていなくても取得できる。Registry の ServiceStatusReport の ready の形 */
    status(options?: RequestOptions): Promise<Extract<ServiceStatusReport<ServiceComponent>, { status: "ready" }>> {
      return core.transport.perform({ kind: "system.status", workspaceId: null, userId: null, key: "status", mutation: false, signal: options?.signal }, () => ({
        status: "ready" as const,
        components: Object.fromEntries(serviceComponents.map((c) => [c, core.healthOf(c)])) as Record<ServiceComponent, ComponentHealth>,
        checkedAt: core.now(),
      }))
    },

    /** 疎通の確認（useConnectivity の probe）。オフラインの間は、応答が届かない例外になる */
    probe(options?: RequestOptions): Promise<void> {
      return core.transport.perform({ kind: "system.probe", workspaceId: null, userId: null, key: "probe", mutation: false, signal: options?.signal }, () => {
        if (core.transport.control.isOffline()) throw new ReferenceNetworkError()
      })
    },
  }
}

// ---------------------------------------------------------------- 要求の結果の照会
export type OperationStatus =
  /**
   * 処理された。result は、そのときの応答。null は、処理されているが、現在の認可では、そのときの応答を返せない場合
   * （処理の後に、利用者の権限が変わった。応答が含む顧客を、閲覧できなくなった）。画面は、現在の認可で取得し直す
   */
  | { state: "applied"; kind: string; at: number; result: MutationResult<unknown> | BatchResult | null }
  /** サーバーが処理せずに拒否した。result が null になる条件は、applied と同じ */
  | { state: "rejected"; kind: string; at: number; result: MutationResult<unknown> | BatchResult | null }
  /** サーバーは、この ID の要求を受け付けていない（処理されていない。同じ operationId でもう一度送ってよい） */
  | { state: "not-found" }

export function createOperationService(core: Core) {
  return {
    /**
     * 結果が不明の変更の要求の照会。現在のセッションと、処理に必要だった権限で応答する（権限を失った場合は 403）。
     * 自分が送った要求だけを照会できる（ほかの利用者と、ほかの組織の要求は not-found）。
     * workspaceId を省略した場合は、組織に属さない要求（プロフィール、個人の設定、組織の作成）を照会する
     */
    status(scope: { userId: UserId; workspaceId?: WorkspaceId }, operationId: OperationId, options?: RequestOptions): Promise<OperationStatus> {
      const read = (auth: Authorized | null): OperationStatus => {
        const record = core.state.operations.get(operationId)
        if (!record || record.userId !== scope.userId || record.workspaceId !== (scope.workspaceId ?? null)) return { state: "not-found" }
        return { state: record.status, kind: record.kind, at: record.at, result: core.resultVisible(record, auth) ? record.result : null }
      }
      if (scope.workspaceId === undefined) {
        return core.publicQuery({ kind: "operations.status", component: "auth", key: operationId, signal: options?.signal }, () => {
          core.requireSession(scope.userId)
          return read(null)
        })
      }
      const workspaceId = scope.workspaceId
      return core.query({ kind: "operations.status", component: "auth", key: operationId, signal: options?.signal }, { userId: scope.userId, workspaceId }, {}, (auth) => {
        const record = core.state.operations.get(operationId)
        if (record && record.userId === scope.userId && record.workspaceId === workspaceId && record.permissions.some((p) => !auth.role.permissions.includes(p))) {
          throw new Reject("forbidden", "この操作の結果を確認する権限がありません。", { code: "missing-permission" })
        }
        return read(auth)
      })
    },
  }
}
