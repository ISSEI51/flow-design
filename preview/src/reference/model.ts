// Pages の共通の基盤：業務モデルの型（プレビュー専用。Registry には含めない）。
// 20 種類の Reference Pages の個別のプレビューと、Reference Application（仮称 Flow Business）が、同じ型を使う。
// 会社名、人名、金額、件数はすべて架空である。実在の人物・組織とは関係がない。
//
// 用語
// - 組織（Workspace）：データと認可の境界。顧客、契約、メンバー、ロール、設定、通知は、1 つの組織に属する。
//   画面の文言では「組織」と書く（System & Account のプレビューの「ワークスペース（組織）」と同じ対応）。
// - 利用者（User）：アカウント。複数の組織に所属できる。組織ごとにロールを持つ（Membership）。
// - 顧客（Customer）：取引先の企業。契約（Contract）とは別の entity で、ライフサイクルも別である。
//   顧客を登録しただけでは、契約は増えない（MRR は変わらない）。
// - 契約（Contract）：顧客が申し込んだプランと月額。1 つの顧客が複数の契約を持てる。解約しても顧客の記録は残る。
//
// 版（version）と認可の版（authzRevision）は別のものである。
// - version：1 つの記録（顧客、契約、ロール、設定の項目など）が変わるたびに 1 増える。変更の要求は expectedVersion を渡し、
//   一致しなければ競合（conflict）として拒否される。
// - authzRevision：組織の認可（メンバーのロール、ロールの権限、所属の状態）が変わるたびに 1 増える。
//   画面は、この値が変わったら権限を取得し直す（useAccess の revision）。データの版とは連動しない。

import type { DateString } from "@/lib/date"
import type { JobState } from "@/patterns/system-status"

// ---------------------------------------------------------------- ID
// ID は種類ごとの接頭辞と連番で、種付きの生成でも実行時の登録でも同じ規則で採番する（毎回同じ結果になる）。
export type WorkspaceId = string
export type UserId = string
export type MemberId = string
export type RoleId = string
export type InvitationId = string
export type CustomerId = string
export type ContractId = string
export type ApplicationId = string
export type JobId = string
export type NotificationId = string
export type EventId = string
export type OperationId = string

// ---------------------------------------------------------------- 契約プラン（製品が顧客に提供するプラン）
export type PlanId = "light" | "standard" | "enterprise"
export type ContractTerm = "monthly" | "annual" | "multi-year"
export type Region = "hokkaido-tohoku" | "kanto" | "chubu" | "kinki" | "chugoku-shikoku" | "kyushu-okinawa"

export type Plan = {
  id: PlanId
  name: string
  /** 基本の月額（円） */
  baseFee: number
  /** 追加の席の 1 席あたりの月額（円） */
  seatFee: number
  /** 追加できる席数の上限（この値を含む） */
  maxExtraSeats: number
}

// ---------------------------------------------------------------- 権限（製品のデータ。Registry はロールと権限を固定しない）
export type PermissionId =
  | "customers.view"
  | "customers.view-restricted"
  | "customers.create"
  | "customers.edit"
  | "customers.delete"
  | "customers.export"
  | "contracts.view"
  | "contracts.manage"
  | "analytics.view"
  | "imports.run"
  | "applications.view"
  | "applications.process"
  | "members.view"
  | "members.manage"
  | "roles.view"
  | "roles.manage"
  | "settings.org.view"
  | "settings.org.edit"
  | "audit.view"

export type PermissionAction = "view" | "create" | "edit" | "delete" | "export" | "manage"

export type PermissionDefinition = {
  id: PermissionId
  action: PermissionAction
  label: string
  /** この権限の前提となる権限（閲覧なしで変更だけを持つ組み合わせを、模擬のサービスが拒否する） */
  requires: PermissionId[]
}

export type PermissionArea = { id: string; label: string; permissions: PermissionDefinition[] }

/** 組織の契約プランで利用できる機能（Entitlement）。認可（ロールの権限）とは別に管理する */
export type FeatureId = "customers" | "analytics" | "import" | "export" | "custom-roles" | "audit"
export type WorkspacePlanId = "standard" | "business"

// ---------------------------------------------------------------- 組織、利用者、所属、ロール
export type WeekStartsOn = 0 | 1 | 2 | 3 | 4 | 5 | 6

export type Workspace = {
  id: WorkspaceId
  name: string
  /** 組織がこの製品を利用する契約プラン（利用できる機能を決める） */
  plan: WorkspacePlanId
  /** 集計と日付の境界に使うタイムゾーン（IANA の名前） */
  timeZone: string
  weekStartsOn: WeekStartsOn
  /** 会計年度の開始月（1〜12） */
  fiscalYearStartMonth: number
  /** 業務時間（集計のタイムゾーンの "HH:MM"）。業務の進捗の時間の経過の計算に使う */
  businessHours: { start: string; end: string }
  /**
   * プランごとの原価率（売上に対する原価。0〜1）。粗利の計算の根拠。設定のないプランがある組織では、
   * そのプランを含む粗利と粗利率は欠損（null）になる（0 として計算しない）
   */
  costRates: Partial<Record<PlanId, number>>
  /** 初回のセットアップ（組織の必須の設定）が済んでいるか */
  setupCompleted: boolean
  createdAt: number
  version: number
}

export type UserStatus = "active" | "pending-verification"

export type User = {
  id: UserId
  name: string
  email: string
  status: UserStatus
  /** 多要素認証を設定しているか（模擬） */
  mfaEnabled: boolean
  createdAt: number
  /** プロフィール（氏名など）の版 */
  version: number
}

export type MemberStatus = "active" | "deactivated"

export type Member = {
  id: MemberId
  workspaceId: WorkspaceId
  userId: UserId
  roleId: RoleId
  status: MemberStatus
  joinedAt: number
  version: number
}

export type RoleKind = "system" | "custom"

export type Role = {
  id: RoleId
  workspaceId: WorkspaceId
  name: string
  description: string
  /** system：読み取り専用の標準のロール。custom：組織が作り、変更できるロール */
  kind: RoleKind
  /** 所有者のロール。最後の所有者は、ロールの変更・無効化・所属の解除ができない */
  isOwner: boolean
  permissions: PermissionId[]
  createdAt: number
  updatedAt: number
  version: number
}

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired"

export type Invitation = {
  id: InvitationId
  workspaceId: WorkspaceId
  email: string
  roleId: RoleId
  /** 保存している状態。期限切れ（expired）は、expiresAt と現在の時刻から求める（invitationStatus） */
  status: Exclude<InvitationStatus, "expired">
  invitedBy: UserId
  createdAt: number
  expiresAt: number
  /**
   * 模擬の招待のリンクに含める値。推測できない値で、招待を受け取った人だけが知る（招待された本人であることの確認に使う）。
   * 利用者が入力する秘密ではない。ID から求められる値にしない
   */
  token: string
  version: number
}

// ---------------------------------------------------------------- 顧客と契約
export type CustomerStatus = "active" | "archived"

export type Customer = {
  id: CustomerId
  workspaceId: WorkspaceId
  /** 会社名 */
  name: string
  region: Region
  /** 担当者（組織のメンバーの利用者）。未設定は null */
  ownerId: UserId | null
  /** 記録の状態。契約の状態とは別（契約中かは契約から求める） */
  status: CustomerStatus
  /** 連絡先（架空） */
  contactName: string
  email: string
  phone: string
  note: string
  /** 閲覧を限った顧客。customers.view-restricted の権限がなければ、一覧、詳細、明細に含めない */
  restricted: boolean
  source: "seed" | "manual" | "import"
  createdAt: number
  updatedAt: number
  version: number
}

/** 月額の区間。from の日から、次の区間の from の前日（または契約の終了）まで有効 */
export type FeeSegment = { from: DateString; planId: PlanId; extraSeats: number; fee: number }

export type Contract = {
  id: ContractId
  workspaceId: WorkspaceId
  customerId: CustomerId
  term: ContractTerm
  /** 契約の開始日（この日から有効） */
  startDate: DateString
  /** 解約の発効日（この日から無効）。契約中は null。未来の日付は、解約の予定 */
  endDate: DateString | null
  cancelReason: string | null
  /** 月額の変更の履歴。古い順。最初の区間の from は startDate */
  segments: FeeSegment[]
  createdAt: number
  updatedAt: number
  version: number
}

/** 顧客の契約の状態（契約から求める値。保存しない）。none：契約したことがない、active：契約中、ended：すべて解約済み */
export type ContractStanding = "none" | "active" | "ended"

// ---------------------------------------------------------------- 申込（業務の処理の対象）とジョブ（システムの処理）
export type ApplicationStatus = "received" | "in-review" | "approved" | "rejected"

export type Application = {
  id: ApplicationId
  workspaceId: WorkspaceId
  /** 申込の会社名（既存の顧客の場合は customerId も持つ） */
  companyName: string
  customerId: CustomerId | null
  planId: PlanId
  status: ApplicationStatus
  assigneeId: UserId | null
  receivedAt: number
  /** 承認か却下を記録した時刻。未処理は null */
  processedAt: number | null
  version: number
}

export type JobKind = "import" | "billing-run" | "report"

export type ImportFieldId = "name" | "region" | "contactName" | "email" | "phone" | "ownerEmail" | "note"
/** 取り込む 1 行。row は元のファイルの行番号（見出しの行を 1 とする）。値は、列の対応付けの後の、項目ごとの文字列 */
export type ImportRowInput = { row: number; values: Partial<Record<ImportFieldId, string>> }
/** duplicates：会社名が同じ既存の顧客の扱い。mode：partial は行ごとに登録、atomic は 1 行でも失敗すれば登録しない */
export type ImportOptions = { duplicates: "skip" | "overwrite"; mode: "partial" | "atomic"; fileName: string }

export type ImportRowOutcome = "created" | "updated" | "skipped" | "failed" | "unknown"

export type ImportRowRecord = { row: number; outcome: ImportRowOutcome; reason?: string; customerId?: CustomerId; retryable?: boolean }

export type Job = {
  id: JobId
  workspaceId: WorkspaceId
  kind: JobKind
  title: string
  state: JobState
  /** ジョブの状態の版。状態を変えるたびに増やす（JobSnapshot の revision） */
  revision: number
  /** 処理の対象の件数と、処理を終えた件数 */
  total: number
  done: number
  succeeded: number
  failed: number
  startedBy: UserId | null
  /** この処理を始めた要求の ID（結果の照会に使う） */
  operationId: OperationId | null
  createdAt: number
  updatedAt: number
  finishedAt: number | null
  /** 取り込みの行ごとの結果（取り込みのジョブだけ） */
  rows?: ImportRowRecord[]
}

// ---------------------------------------------------------------- 目標
export type TargetMetric = "revenue" | "mrr" | "customer-churn-rate-limit" | "applications-processed-daily"

export type Target = {
  workspaceId: WorkspaceId
  metric: TargetMetric
  /** 月の目標は "YYYY-MM"。日ごとの目標（applications-processed-daily）は "daily" */
  period: string
  /** 目標の値。設定していない場合は記録そのものがない（欠損）。0 は「0 を目標にする」設定であり、欠損とは別 */
  value: number
}

// ---------------------------------------------------------------- 通知と業務イベント
/** 通知の種類：業務、処理完了、セキュリティ、システム、製品情報 */
export type NotificationType = "business" | "job" | "security" | "system" | "product"
export type NotificationChannel = "in-app" | "email" | "push"

export type TargetRef =
  | { kind: "customer"; id: CustomerId; label: string }
  | { kind: "contract"; id: ContractId; customerId: CustomerId; label: string }
  | { kind: "job"; id: JobId; label: string; jobKind: JobKind }
  | { kind: "member"; id: MemberId; label: string }
  | { kind: "role"; id: RoleId; label: string }
  | { kind: "application"; id: ApplicationId; label: string }
  | { kind: "settings"; id: "profile" | "organization" | "notifications"; label: string }

export type NotificationRecord = {
  id: NotificationId
  /** 通知を生成した業務イベントの ID。同じイベントと宛先の組からは、通知を 1 件しか作らない */
  eventId: EventId
  workspaceId: WorkspaceId
  /** 宛先の利用者 */
  userId: UserId
  type: NotificationType
  title: string
  /** 通知から移動する対象。対象が削除されても通知は残る（移動先で「見つかりません」を安全に示す） */
  target: TargetRef | null
  createdAt: number
  /** 閲覧の状態。業務の対応の状態（申込の処理など）とは別に持つ */
  read: boolean
  /** サーバーが通知を受け付けた順の番号（一括既読のカーソル） */
  sequence: number
  groupKey: string | null
  /**
   * 通知の内容を知るために必要な権限（契約の内容を含む通知の contracts.view など）。作るときだけでなく、取得するたびに、
   * 宛先の現在の権限と、対象の現在の閲覧の可否で確かめる
   */
  requires: PermissionId[]
}

/**
 * 通知の取得と購読の応答。宛先が、現在の権限で対象または内容を閲覧できない通知は、タイトル、対象、集約のキーを返さない
 * （withheld）。作った後の権限の失効、対象の閲覧の制限、対象の削除を、取得するたびに反映する
 */
export type NotificationView = Omit<NotificationRecord, "title" | "target" | "groupKey"> &
  ({ withheld: false; title: string; target: TargetRef | null; groupKey: string | null } | { withheld: true; title: ""; target: null; groupKey: null })

/** 削除した顧客の、閲覧の可否の判定に必要な値だけを残す記録（名前は残さない）。削除の後に、通知の内容を表示してよいかを確かめる */
export type DeletedCustomer = { id: CustomerId; workspaceId: WorkspaceId; restricted: boolean }

export type BusinessEventType =
  | "customer.created"
  | "customer.updated"
  | "customer.archived"
  | "customer.restored"
  | "customer.deleted"
  | "contract.created"
  | "contract.plan-changed"
  | "contract.cancelled"
  | "application.processed"
  | "import.completed"
  | "member.invited"
  | "member.invitation-revoked"
  | "member.joined"
  | "member.role-changed"
  | "member.deactivated"
  | "member.reactivated"
  | "member.removed"
  | "role.created"
  | "role.updated"
  | "role.deleted"
  | "settings.organization.updated"
  | "security.password-changed"

/**
 * 業務イベント（監査と Activity の記録）。技術的なログではない。
 * summary と changes は、発生した時点の値を保存する。対象の名前が後から変わっても、書き換えない。
 */
export type BusinessEvent = {
  id: EventId
  workspaceId: WorkspaceId
  type: BusinessEventType
  /** 操作した利用者。システムの処理（ジョブなど）は null */
  actorId: UserId | null
  /** 発生した時点の操作者の名前 */
  actorName: string
  at: number
  /** 発生した時点の対象（名前を含む） */
  target: TargetRef | null
  /** 発生した時点の内容（「プランをスタンダードからエンタープライズに変更」など） */
  summary: string
  /** 変更の前後の値（発生した時点の値） */
  changes: { field: string; label: string; before: string | null; after: string | null }[]
  /** このイベントを生じた要求の ID */
  operationId: OperationId | null
}

// ---------------------------------------------------------------- 設定
export type Language = "ja" | "en"

/** 個人の表示の設定（アカウント単位。即時保存の項目）。項目ごとに版を持つ */
export type UserPreferences = {
  language: Language
  /** 一覧の表示の密度 */
  density: "standard" | "compact"
  /** ログインの後に最初に開く画面 */
  startPage: "dashboard.strategic" | "dashboard.operational" | "data.list"
}

/** 組織のポリシー（組織単位。即時保存の項目）。項目ごとに版を持つ */
export type OrganizationPolicies = {
  /** 組織の標準の表示言語（個人の設定がない場合に使う） */
  defaultLanguage: Language
  /** 多要素認証を必須にする */
  requireMfa: boolean
  /** セキュリティの通知のメールを必須にする（個人の設定で無効にできない） */
  enforceSecurityEmail: boolean
}

export type NotificationSettingKey = `${NotificationType}.${NotificationChannel}`

/** 通知の配信の設定（利用者 × 組織）。値がない項目は、組織の標準か製品の既定を使う */
export type NotificationPreferences = {
  channels: Partial<Record<NotificationSettingKey, boolean>>
  digest: "off" | "daily"
  quietHours: { enabled: boolean; start: string; end: string }
}

// ---------------------------------------------------------------- 模擬のデータの全体
export type Credential = { password: string; failedAttempts: number[] }

/**
 * 模擬のサービスが持つデータの全体（1 つのインスタンスの状態）。プレーンなオブジェクトと配列だけで構成する
 * （structuredClone で複製でき、種付きの生成の結果を deepEqual で比べられる）。
 */
export type ReferenceData = {
  /** 生成に使った乱数の種 */
  seed: number
  /** 集計の対象の最初の日 */
  dataStart: DateString
  plans: Plan[]
  permissionAreas: PermissionArea[]
  workspaces: Workspace[]
  users: User[]
  members: Member[]
  roles: Role[]
  invitations: Invitation[]
  customers: Customer[]
  contracts: Contract[]
  applications: Application[]
  jobs: Job[]
  /** 取り込みのジョブの、行の入力と設定（失敗した行の再試行に使う。サーバーが保持する） */
  importInputs: Record<JobId, { rows: ImportRowInput[]; options: ImportOptions }>
  targets: Target[]
  notifications: NotificationRecord[]
  /** 削除した顧客（閲覧の可否の判定だけに使う） */
  deletedCustomers: DeletedCustomer[]
  events: BusinessEvent[]
  /** 個人の表示の設定（利用者ごと）と、項目ごとの版 */
  preferences: Record<UserId, { values: UserPreferences; versions: Record<keyof UserPreferences, number> }>
  /** 組織のポリシー（組織ごと）と、項目ごとの版 */
  policies: Record<WorkspaceId, { values: OrganizationPolicies; versions: Record<keyof OrganizationPolicies, number> }>
  /** 組織の標準の通知の設定（組織ごと）と、項目ごとの版（保存していない項目は 0） */
  notificationDefaults: Record<WorkspaceId, Partial<Record<NotificationSettingKey, boolean>>>
  notificationDefaultVersions: Record<WorkspaceId, Partial<Record<NotificationSettingKey, number>>>
  /** 個人の通知の設定（`${userId}@${workspaceId}` ごと）と、項目ごとの版 */
  notificationPreferences: Record<string, { values: NotificationPreferences; versions: Record<string, number> }>
  /** Getting Started の Checklist の表示の状態（`${userId}@${workspaceId}` ごと） */
  checklists: Record<string, { visibility: "expanded" | "collapsed" | "hidden"; version: number }>
  /** 組織ごとの認可の版 */
  authzRevisions: Record<WorkspaceId, number>
  /** 組織ごとの業務データの版（顧客、契約、申込、ジョブのどれかが変わるたびに増える） */
  dataVersions: Record<WorkspaceId, number>
  /** 模擬の認証情報（メールアドレスごと）。実際の認証情報ではない */
  credentials: Record<string, Credential>
  /** 次に採番する番号（種類ごと） */
  counters: Record<string, number>
}

// ---------------------------------------------------------------- ラベル（画面の文言に使える既定の表記）
export const regionLabels: Record<Region, string> = {
  "hokkaido-tohoku": "北海道・東北",
  kanto: "関東",
  chubu: "中部",
  kinki: "近畿",
  "chugoku-shikoku": "中国・四国",
  "kyushu-okinawa": "九州・沖縄",
}
export const regions = Object.keys(regionLabels) as Region[]

export const termLabels: Record<ContractTerm, string> = { monthly: "月契約", annual: "1年契約", "multi-year": "3年契約" }
export const contractTerms = Object.keys(termLabels) as ContractTerm[]

export const contractStandingLabels: Record<ContractStanding, string> = { none: "契約なし", active: "契約中", ended: "解約済み" }
export const customerStatusLabels: Record<CustomerStatus, string> = { active: "有効", archived: "アーカイブ済み" }
export const applicationStatusLabels: Record<ApplicationStatus, string> = { received: "受付", "in-review": "確認中", approved: "承認", rejected: "却下" }
export const jobKindLabels: Record<JobKind, string> = { import: "顧客の取り込み", "billing-run": "請求データの作成", report: "月次レポートの作成" }

export const notificationTypeLabels: Record<NotificationType, string> = {
  business: "業務",
  job: "処理の完了",
  security: "セキュリティ",
  system: "システム",
  product: "製品のお知らせ",
}
export const notificationTypes = Object.keys(notificationTypeLabels) as NotificationType[]
export const notificationChannelLabels: Record<NotificationChannel, string> = { "in-app": "アプリ内", email: "メール", push: "プッシュ通知" }
export const notificationChannels = Object.keys(notificationChannelLabels) as NotificationChannel[]

export const workspacePlanFeatures: Record<WorkspacePlanId, { name: string; features: FeatureId[] }> = {
  standard: { name: "スタンダード", features: ["customers", "analytics", "import", "export"] },
  business: { name: "ビジネス", features: ["customers", "analytics", "import", "export", "custom-roles", "audit"] },
}

/** 製品の既定の通知の設定。組織の標準と個人の設定がない場合に使う */
export const productNotificationDefaults: Record<NotificationSettingKey, boolean> = {
  "business.in-app": true,
  "business.email": true,
  "business.push": false,
  "job.in-app": true,
  "job.email": false,
  "job.push": false,
  "security.in-app": true,
  "security.email": true,
  "security.push": false,
  "system.in-app": true,
  "system.email": false,
  "system.push": false,
  "product.in-app": true,
  "product.email": false,
  "product.push": false,
}

/** 無効にできない通知（製品の必須の通知）と、その理由 */
export const mandatoryNotifications: { key: NotificationSettingKey; reason: string }[] = [
  { key: "security.in-app", reason: "アカウントを保護するため、アプリ内のセキュリティの通知は無効にできません" },
]

/** 権限の一覧（業務の領域 × 操作）。存在する組み合わせだけを定義する */
export const permissionAreas: PermissionArea[] = [
  {
    id: "customers",
    label: "顧客",
    permissions: [
      { id: "customers.view", action: "view", label: "顧客を閲覧", requires: [] },
      { id: "customers.view-restricted", action: "view", label: "閲覧を限った顧客を閲覧", requires: ["customers.view"] },
      { id: "customers.create", action: "create", label: "顧客を登録", requires: ["customers.view"] },
      { id: "customers.edit", action: "edit", label: "顧客を編集", requires: ["customers.view"] },
      { id: "customers.delete", action: "delete", label: "顧客をアーカイブ・削除", requires: ["customers.view", "customers.edit"] },
      { id: "customers.export", action: "export", label: "顧客を書き出す", requires: ["customers.view"] },
    ],
  },
  {
    id: "contracts",
    label: "契約",
    permissions: [
      { id: "contracts.view", action: "view", label: "契約を閲覧", requires: ["customers.view"] },
      { id: "contracts.manage", action: "manage", label: "契約を登録・変更・解約", requires: ["contracts.view"] },
    ],
  },
  {
    id: "analytics",
    label: "分析",
    permissions: [{ id: "analytics.view", action: "view", label: "ダッシュボードと分析を閲覧", requires: ["contracts.view"] }],
  },
  {
    id: "imports",
    label: "取り込み",
    permissions: [{ id: "imports.run", action: "create", label: "顧客を取り込む", requires: ["customers.create", "customers.edit"] }],
  },
  {
    id: "applications",
    label: "申込",
    permissions: [
      { id: "applications.view", action: "view", label: "申込を閲覧", requires: [] },
      { id: "applications.process", action: "edit", label: "申込を処理", requires: ["applications.view"] },
    ],
  },
  {
    id: "members",
    label: "メンバー",
    permissions: [
      { id: "members.view", action: "view", label: "メンバーを閲覧", requires: [] },
      { id: "members.manage", action: "manage", label: "メンバーを招待・変更", requires: ["members.view", "roles.view"] },
    ],
  },
  {
    id: "roles",
    label: "ロール",
    permissions: [
      { id: "roles.view", action: "view", label: "ロールを閲覧", requires: [] },
      { id: "roles.manage", action: "manage", label: "ロールを作成・変更・削除", requires: ["roles.view", "members.view"] },
    ],
  },
  {
    id: "settings.org",
    label: "組織の設定",
    permissions: [
      { id: "settings.org.view", action: "view", label: "組織の設定を閲覧", requires: [] },
      { id: "settings.org.edit", action: "edit", label: "組織の設定を変更", requires: ["settings.org.view"] },
    ],
  },
  {
    id: "audit",
    label: "監査ログ",
    permissions: [{ id: "audit.view", action: "view", label: "監査ログを閲覧", requires: [] }],
  },
]

export const allPermissionIds: PermissionId[] = permissionAreas.flatMap((a) => a.permissions.map((p) => p.id))
export const permissionById = new Map(permissionAreas.flatMap((a) => a.permissions).map((p) => [p.id, p]))

/** 権限の集合の、前提の不足（requires を満たさない権限と、足りない権限） */
export function missingPermissionRequirements(permissions: readonly PermissionId[]): { permission: PermissionId; missing: PermissionId[] }[] {
  const set = new Set(permissions)
  return permissions
    .map((p) => ({ permission: p, missing: (permissionById.get(p)?.requires ?? []).filter((r) => !set.has(r)) }))
    .filter((x) => x.missing.length > 0)
}

// ---------------------------------------------------------------- スコープのキー
/**
 * 画面のスコープ（利用者と組織）。useAccess、useScopeGuard、フォームの scopeKey、画面の key に使う。
 * 認可の範囲を含めない（権限の変更だけで、関係のない未保存の変更を失わないため）。
 */
export const referenceScopeKey = (scope: { userId: UserId; workspaceId: WorkspaceId }) => `${scope.userId}@${scope.workspaceId}`

/**
 * 取得したデータのスコープ（利用者、組織、認可の版）。useBrowseData と useNotificationFeed の scopeKey、
 * 一覧の記録（initialData.scope）に使う。認可が変わったら、前の認可で取得したデータを表示しない。
 */
export const referenceDataScopeKey = (scope: { userId: UserId; workspaceId: WorkspaceId; authzRevision: number | string }) =>
  `${scope.userId}@${scope.workspaceId}#${scope.authzRevision}`
