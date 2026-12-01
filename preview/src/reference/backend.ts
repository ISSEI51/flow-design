// Pages の共通の基盤：模擬のバックエンドの組み立て（プレビュー専用。Registry には含めない）。
// createReferenceBackend() は、独立した 1 つのインスタンス（データ、時計、通信、セッション）を作る。
// - 個別のプレビュー：ページごとに createReferenceBackend() を呼び、独立したインスタンスを使う（ほかのページの操作の影響を受けない）。
// - Reference Application：1 つのインスタンスを作り、すべてのページで共有する（顧客の登録が、一覧、指標、通知に反映される）。
// どちらも同じ生成器（fixture.ts）の同じ初期の状態から始まる。データは、ページのメモリの中だけに持つ
// （LocalStorage などに保存しない。再読み込みで初期の状態に戻る）。
//
// api：製品のコードが呼ぶ模擬の API。control：検証用の操作と検品が使うシナリオの制御（製品の UI から呼ばない）。

import type { JobState } from "@/patterns/system-status"

import { createMockClock, REFERENCE_INITIAL_TIME, type MockClock } from "./clock"
import { createAuthState, createCore, type ComponentHealth, type MockMessage, type OperationRecord, type ReferenceEvent, type ServiceComponent } from "./core"
import { createReferenceFixture, DEMO_PASSWORD, DEMO_VERIFICATION_CODE, demoAccounts, REFERENCE_SEED } from "./fixture"
import {
  type Customer,
  type CustomerId,
  type JobId,
  type MemberStatus,
  type NotificationType,
  type PermissionId,
  type PlanId,
  type ReferenceData,
  type RoleId,
  type TargetMetric,
  type TargetRef,
  type UserId,
  type WorkspaceId,
} from "./model"
import { createAdminService } from "./services/admin"
import { createAnalyticsService } from "./services/analytics"
import { createAccessService, createAuthService } from "./services/auth"
import { createCustomerService } from "./services/customers"
import { createJobService } from "./services/jobs"
import { createSettingsService } from "./services/settings"
import { createNotificationService, createOnboardingService, createOperationService, createSystemService } from "./services/workspace"
import { createTransport } from "./transport"

export type ReferenceBackendOptions = {
  /** 乱数の種。省略すると REFERENCE_SEED */
  seed?: number
  /** 応答の遅延（ms、実時間）。省略すると 0（タイマーを使わず、次のマイクロタスクで応答する） */
  latency?: number
  /** 模擬の時計の初期時点。省略すると REFERENCE_INITIAL_TIME */
  initialTime?: number
  /** 最初からログイン済みにする利用者（個別のプレビューで、ログインの操作を省くため） */
  signedInAs?: UserId
}

export function createReferenceBackend(options: ReferenceBackendOptions = {}) {
  const seed = options.seed ?? REFERENCE_SEED
  const clock: MockClock = createMockClock(options.initialTime ?? REFERENCE_INITIAL_TIME)
  const transport = createTransport({ latency: options.latency ?? 0 })
  const core = createCore({ data: createReferenceFixture({ seed }), clock, transport })

  const customerService = createCustomerService(core)
  const jobService = createJobService(core)
  const settingsService = createSettingsService(core)
  const { control: settingsControl, ...settings } = settingsService

  const api = {
    auth: createAuthService(core),
    access: createAccessService(core),
    customers: customerService.customers,
    contracts: customerService.contracts,
    analytics: createAnalyticsService(core),
    imports: jobService.imports,
    jobs: jobService.jobs,
    applications: jobService.applications,
    ...createAdminService(core),
    settings,
    notifications: createNotificationService(core),
    onboarding: createOnboardingService(core),
    system: createSystemService(core),
    operations: createOperationService(core),
  }

  const data = () => core.state.data
  const requireUser = (userId: UserId) => {
    if (!core.userOf(userId)) throw new RangeError(`不明な利用者です（${userId}）`)
  }

  function start() {
    jobService.resume()
    if (options.signedInAs) {
      requireUser(options.signedInAs)
      core.startSession(options.signedInAs)
    }
  }

  // 接続の切り替えは setConnection（画面へ知らせる）だけを公開する。transport の setOffline は公開しない
  const { setOffline: _setOffline, ...transportControl } = transport.control
  const control = {
    ...transportControl,

    /** 初期の状態に戻す（データ、時計、セッション、要求の記録、失敗と保留の設定）。検証用の UI と検品だけが呼ぶ */
    reset() {
      transport.control.unhold()
      transport.control.dropHeld()
      transport.control.clearRequests()
      transport.control.setOffline(false)
      clock.reset()
      core.state.data = createReferenceFixture({ seed })
      core.state.auth = createAuthState()
      core.state.session = null
      core.state.operations.clear()
      core.state.operationSecrets.clear()
      core.state.subscriptions.clear()
      core.state.seriesCaches.clear()
      core.state.health = {}
      core.state.hiddenCountPolicy = "show"
      transport.control.clearFailures()
      customerService.control.reset()
      settingsControl.reset()
      jobService.reset()
      core.emit({ type: "reset" })
      start()
    },

    // ------------------------------------------------------------ セッション
    /** パスワードを確かめずに、その利用者でログイン済みにする（別のタブで別の利用者がログインした状態の再現にも使う） */
    signInAs(userId: UserId) {
      requireUser(userId)
      core.startSession(userId)
    },
    /** セッションを失効させる（次の要求は、認証の失効として拒否される） */
    expireSession() {
      core.endSession("expired")
    },
    /** 直近の再認証の記録を消す（重要な操作の前の再認証が、もう一度必要になる） */
    clearRecentAuthentication() {
      if (core.state.session) core.state.session.recentAuthAt = Number.NEGATIVE_INFINITY
    },

    // ------------------------------------------------------------ 認可（ほかの管理者による変更）
    setMemberRole(workspaceId: WorkspaceId, userId: UserId, roleId: RoleId) {
      const member = core.memberOf(userId, workspaceId)
      const role = data().roles.find((r) => r.id === roleId && r.workspaceId === workspaceId)
      if (!member || !role) throw new RangeError("メンバーかロールが見つかりません")
      member.roleId = roleId
      member.version += 1
      core.bumpAuthz(workspaceId)
      core.bumpData(workspaceId, "member", [member.id], "external")
    },
    setMemberStatus(workspaceId: WorkspaceId, userId: UserId, status: MemberStatus) {
      const member = core.memberOf(userId, workspaceId)
      if (!member) throw new RangeError("メンバーが見つかりません")
      member.status = status
      member.version += 1
      core.bumpAuthz(workspaceId)
      core.bumpData(workspaceId, "member", [member.id], "external")
    },
    setRolePermissions(roleId: RoleId, permissions: PermissionId[]) {
      const role = data().roles.find((r) => r.id === roleId)
      if (!role) throw new RangeError("ロールが見つかりません")
      role.permissions = [...permissions]
      role.version += 1
      role.updatedAt = core.now()
      core.bumpAuthz(role.workspaceId)
      core.bumpData(role.workspaceId, "role", [role.id], "external")
    },

    // ------------------------------------------------------------ 業務データ（ほかの利用者による変更）
    /** 顧客を直接変える。版を進める（表示中の画面の保存は、競合になる） */
    updateCustomer(id: CustomerId, patch: Partial<Pick<Customer, "name" | "region" | "ownerId" | "status" | "contactName" | "email" | "phone" | "note" | "restricted">>) {
      const c = data().customers.find((x) => x.id === id)
      if (!c) throw new RangeError("顧客が見つかりません")
      Object.assign(c, patch)
      c.version += 1
      c.updatedAt = core.now()
      core.bumpData(c.workspaceId, "customer", [c.id], "external")
    },
    /** 顧客を直接削除する（契約も削除する。通知や履歴の対象が、後からなくなった状態の再現） */
    deleteCustomer(id: CustomerId) {
      const c = data().customers.find((x) => x.id === id)
      if (!c) throw new RangeError("顧客が見つかりません")
      core.removeCustomer(c)
      data().contracts = data().contracts.filter((k) => k.customerId !== id)
      for (const a of data().applications) if (a.customerId === id) a.customerId = null
      core.bumpData(c.workspaceId, "customer", [id], "external")
    },
    /** 目標を設定する。null は、目標を消す（欠損にする）。0 は「0 を目標にする」設定 */
    setTarget(workspaceId: WorkspaceId, metric: TargetMetric, period: string, value: number | null) {
      data().targets = data().targets.filter((t) => !(t.workspaceId === workspaceId && t.metric === metric && t.period === period))
      if (value !== null) data().targets.push({ workspaceId, metric, period, value })
      core.bumpData(workspaceId, "target", [`${metric}:${period}`], "external")
    },
    /** 組織の原価率を設定する。undefined は、そのプランの設定を消す（粗利が欠損になる） */
    setCostRate(workspaceId: WorkspaceId, planId: PlanId, rate: number | undefined) {
      const w = core.workspaceOf(workspaceId)
      if (!w) throw new RangeError("組織が見つかりません")
      if (rate === undefined) delete w.costRates[planId]
      else w.costRates[planId] = rate
      core.bumpData(workspaceId, "workspace", [workspaceId], "external")
    },
    /** 新しい申込を受け付ける（業務の処理の対象が増える） */
    receiveApplications(workspaceId: WorkspaceId, companies: string[]) {
      const ids = companies.map((companyName) => {
        const id = core.nextId("application", "app")
        data().applications.push({ id, workspaceId, companyName, customerId: null, planId: "standard", status: "received", assigneeId: null, receivedAt: core.now(), processedAt: null, version: 1 })
        return id
      })
      core.bumpData(workspaceId, "application", ids, "external")
      return ids
    },
    /**
     * 既存の通知と同じイベントと宛先で、もう一度通知を作ろうとする（イベントの再配信の再現）。同じ組の通知は 1 件だけのため、
     * 作られない（null を返す）
     */
    redeliverNotification(notificationId: string) {
      const n = data().notifications.find((x) => x.id === notificationId)
      if (!n) throw new RangeError("通知が見つかりません")
      return core.notify({ eventId: n.eventId, workspaceId: n.workspaceId, userId: n.userId, type: n.type, title: n.title, target: n.target, requires: n.requires })?.id ?? null
    },
    /** 通知を直接作り、購読中の画面へ届ける（お知らせ、または対象のある通知）。作らなかった場合は null */
    pushNotification(input: { workspaceId: WorkspaceId; userId: UserId; title: string; type?: NotificationType; target?: TargetRef | null; requires?: PermissionId[] }) {
      const n = data().counters.announcement ?? 1
      data().counters.announcement = n + 1
      return core.notify({ eventId: `ann_${String(n).padStart(4, "0")}`, workspaceId: input.workspaceId, userId: input.userId, type: input.type ?? "system", title: input.title, target: input.target ?? null, requires: input.requires })?.id ?? null
    },

    // ------------------------------------------------------------ ジョブ
    /** ジョブの状態を直接変える（結果が不明のジョブの、照会の後の状態の再現など） */
    setJobState(jobId: JobId, state: JobState) {
      const job = data().jobs.find((j) => j.id === jobId)
      if (!job) throw new RangeError("ジョブが見つかりません")
      job.state = state
      job.revision += 1
      job.updatedAt = core.now()
      const finished = state !== "queued" && state !== "running" && state !== "cancel-requested" && state !== "unknown"
      job.finishedAt = finished ? core.now() : null
      if (state === "succeeded") {
        job.done = job.total
        job.succeeded = job.total - job.failed
      }
      core.bumpData(job.workspaceId, "job", [job.id], "external")
      core.emit({ type: "job", workspaceId: job.workspaceId })
      if (!finished && state !== "unknown") jobService.resume()
    },
    /** 取り込みの検証用の設定（行ごとの結果、結果が不明の行の実際の処理、応答の完全性） */
    imports: jobService.control,
    /** 一括操作の検証用の設定（対象ごとの結果） */
    customers: customerService.control,
    /** 設定の保存の検証用の設定（項目ごとの結果） */
    settings: settingsControl,

    // ------------------------------------------------------------ サービスの状態
    /** 機能ごとのサービスの状態。outage と maintenance の間、その機能の要求は応答しない（503） */
    setServiceHealth(component: ServiceComponent, health: ComponentHealth) {
      if (health === "operational") delete core.state.health[component]
      else core.state.health[component] = health
      core.emit({ type: "system" })
    },
    /** 機能の現在のサービスの状態 */
    health: (component: ServiceComponent): ComponentHealth => core.healthOf(component),
    /** オフラインと復旧。transport の setOffline に加えて、画面へ知らせる */
    setConnection(online: boolean) {
      transport.control.setOffline(!online)
      core.emit({ type: "system" })
    },
    /** 閲覧できない明細の件数を、応答に含めるか */
    setHiddenCountPolicy(policy: "show" | "hide") {
      core.state.hiddenCountPolicy = policy
    },

    // ------------------------------------------------------------ 参照（検品用）
    /** 現在のデータ（複製）。画面の表示には使わない（認可を確かめないため） */
    snapshot: (): ReferenceData => structuredClone(data()),
    /** 現在のデータ（そのもの）。検品が、値を直接読むために使う。書き換えない */
    data,
    operations: (): OperationRecord[] => [...core.state.operations.values()].map((o) => structuredClone(o)),
    /** 模擬の送信の記録（確認コード、招待のリンク）。実際のメールは送っていない */
    outbox: (email?: string): MockMessage[] => core.state.auth.outbox.filter((m) => email === undefined || m.to === email.trim().toLowerCase()).map((m) => ({ ...m })),
    session: () => (core.currentSession() ? { ...core.currentSession()! } : null),
  }

  start()

  return {
    seed,
    clock,
    api,
    control,
    /** データ、認可、セッション、ジョブ、サービスの状態の変更の知らせ。内容は含めない（知らせを受けたら、取得し直す） */
    subscribe: (listener: (event: ReferenceEvent) => void) => core.subscribe(listener),
    /** 検証用の表示に使う値（模擬であることを画面に明記する） */
    demo: {
      accounts: demoAccounts,
      password: DEMO_PASSWORD,
      verificationCode: DEMO_VERIFICATION_CODE,
      /** そのメールアドレスあての、最後の模擬の送信（確認コードなど） */
      lastMessage: (email: string): MockMessage | null => {
        const list = core.state.auth.outbox.filter((m) => m.to === email.trim().toLowerCase())
        return list.length > 0 ? { ...list[list.length - 1] } : null
      },
    },
  }
}

export type ReferenceBackend = ReturnType<typeof createReferenceBackend>
export type ReferenceApi = ReferenceBackend["api"]
export type ReferenceControl = ReferenceBackend["control"]
