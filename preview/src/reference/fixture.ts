// Pages の共通の基盤：種付きの fixture の生成（プレビュー専用。Registry には含めない）。
// 架空の組織、利用者、メンバー、ロール、顧客、契約、申込、ジョブ、目標、通知、業務イベント、設定を、1 つの乱数の種から
// 決まった手順で作り、互いに関連付ける。同じ種からは、毎回同じデータを返す（createReferenceFixture を 2 回呼んだ結果は一致する）。
//
// 契約の記録は、Data Analysis の検証画面の生成器（preview/src/data/data-analysis/subscriptions.ts の generateAccounts）を使う。
// 生成器の 1 件の記録（企業と契約が 1 対 1）を、顧客 1 件と契約 1 件に分け、さらに次の記録を加える。
// - 追加の契約（1 つの顧客が複数の契約を持つ。契約数と契約企業数が一致しない）
// - 解約の後の再契約（解約した企業が、再び契約企業になる）
// - 契約のない顧客（登録しただけの見込みの顧客。MRR に含まれない）
// 顧客は 1 つの組織だけに属する：地域が九州・沖縄の顧客は「九州支店」、それ以外は「本社営業部」に属する。
//
// 既定の種（REFERENCE_SEED）と基準日は Data Analysis の検証画面と同じで、同じ会社名と契約の記録になる。

import { fromDateString, makeDate, toDateString, type DateString } from "@/lib/date"

import { ANALYSIS_SEED, BASE_FEE, COST_RATE, SEAT_FEE, generateAccounts, planLabels, type Account } from "../data/data-analysis/subscriptions"
import { REFERENCE_INITIAL_TIME } from "./clock"
import { addDays, startOfMonthAfter, dateStringIn, dayNumber, diffDays, endOfMonth, monthKey } from "./dates"
import { buildDailySeries, metricValue } from "./metrics"
import {
  allPermissionIds,
  permissionAreas,
  type Application,
  type BusinessEvent,
  type Contract,
  type Customer,
  type FeeSegment,
  type ImportRowRecord,
  type Invitation,
  type Job,
  type Member,
  type NotificationRecord,
  type PermissionId,
  type Plan,
  type PlanId,
  type ReferenceData,
  type Role,
  type Target,
  type TargetRef,
  type User,
  type UserId,
  type Workspace,
  type WorkspaceId,
} from "./model"

/** 集計の対象の最初の日（生成器の DATA_START と同じ暦の日）。Date ではなく年月日で持つ（実行の環境の TZ に依存しない） */
const DATA_START_YMD = { year: 2023, month: 1, day: 1 } as const

export const REFERENCE_SEED = ANALYSIS_SEED
export const REFERENCE_TIME_ZONE = "Asia/Tokyo"

/** 模擬のログインに使うパスワード。画面に示してよい（実際の認証情報ではない） */
export const DEMO_PASSWORD = "flow-demo-2026"
/** 模擬の確認コード（多要素認証、メールアドレスの確認、再設定）。先頭の 0 を含む（数値に変換すると失われることの検品） */
export const DEMO_VERIFICATION_CODE = "012345"

export const WORKSPACE_HQ: WorkspaceId = "ws_hq"
export const WORKSPACE_KYUSHU: WorkspaceId = "ws_kyushu"

const HOUR = 3_600_000
const MINUTE = 60_000
const DAY = 86_400_000

// 種付きの組織のタイムゾーンは日本時間（夏時間がない）。日付と時刻から、エポックからのミリ秒を直接求める。
const jst = (day: DateString, hour: number, minute = 0) => dayNumber(day) * DAY - 9 * HOUR + hour * HOUR + minute * MINUTE

const seq = (prefix: string, n: number, width = 4) => `${prefix}_${String(n).padStart(width, "0")}`
export const yen = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}円`

function createRandom(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------- 契約プラン
export const referencePlans: Plan[] = [
  { id: "light", name: planLabels.light, baseFee: BASE_FEE.light, seatFee: SEAT_FEE.light[0], maxExtraSeats: 5 },
  { id: "standard", name: planLabels.standard, baseFee: BASE_FEE.standard, seatFee: SEAT_FEE.standard[0], maxExtraSeats: 12 },
  { id: "enterprise", name: planLabels.enterprise, baseFee: BASE_FEE.enterprise, seatFee: SEAT_FEE.enterprise[0], maxExtraSeats: 30 },
]
const planById = new Map(referencePlans.map((p) => [p.id, p]))
export const planName = (id: PlanId) => planById.get(id)!.name

/** プランと追加の席数から月額を求める（契約の登録の見積もりと、登録の検証の両方が使う） */
export function quoteFee(planId: PlanId, extraSeats: number): number {
  const plan = planById.get(planId)
  if (!plan) throw new RangeError(`quoteFee: 不明なプランです（${planId}）`)
  return plan.baseFee + extraSeats * plan.seatFee
}

// ---------------------------------------------------------------- 利用者とロール
const people: { id: UserId; name: string; email: string; mfa?: boolean }[] = [
  { id: "usr_sato", name: "佐藤 花子", email: "hanako.sato@example.com" },
  { id: "usr_suzuki", name: "鈴木 一郎", email: "ichiro.suzuki@example.com", mfa: true },
  { id: "usr_takahashi", name: "高橋 健", email: "ken.takahashi@example.com" },
  { id: "usr_tanaka", name: "田中 美咲", email: "misaki.tanaka@example.com" },
  { id: "usr_ito", name: "伊藤 大輔", email: "daisuke.ito@example.com" },
  { id: "usr_watanabe", name: "渡辺 さくら", email: "sakura.watanabe@example.com" },
  { id: "usr_yamamoto", name: "山本 翔", email: "sho.yamamoto@example.com" },
  { id: "usr_kobayashi", name: "小林 直樹", email: "naoki.kobayashi@example.com" },
  // 組織に所属していない利用者（登録を終え、初回のセットアップが済んでいない）
  { id: "usr_nakamura", name: "中村 葵", email: "aoi.nakamura@example.com" },
]

/**
 * 検証用の利用者（模擬のログインに使える）。パスワードはすべて DEMO_PASSWORD。
 * role は、種付きの時点の、既定の組織でのロール（画面の説明に使う。認可の判断には使わない）
 */
export const demoAccounts = [
  { userId: "usr_sato", email: "hanako.sato@example.com", name: "佐藤 花子", note: "本社営業部の所有者、九州支店の閲覧者" },
  { userId: "usr_suzuki", email: "ichiro.suzuki@example.com", name: "鈴木 一郎", note: "本社営業部の管理者。多要素認証あり" },
  { userId: "usr_takahashi", email: "ken.takahashi@example.com", name: "高橋 健", note: "本社営業部のメンバー" },
  { userId: "usr_tanaka", email: "misaki.tanaka@example.com", name: "田中 美咲", note: "本社営業部の閲覧者" },
  { userId: "usr_ito", email: "daisuke.ito@example.com", name: "伊藤 大輔", note: "本社営業部の営業リーダー、九州支店のメンバー" },
  { userId: "usr_watanabe", email: "sakura.watanabe@example.com", name: "渡辺 さくら", note: "九州支店の所有者" },
  { userId: "usr_nakamura", email: "aoi.nakamura@example.com", name: "中村 葵", note: "組織に所属していない（初回のセットアップが必要）" },
] as const

const memberPermissions: PermissionId[] = [
  "customers.view",
  "customers.create",
  "customers.edit",
  "customers.export",
  "contracts.view",
  "contracts.manage",
  "analytics.view",
  "imports.run",
  "applications.view",
  "applications.process",
  "members.view",
  "roles.view",
  "settings.org.view",
]
const viewerPermissions: PermissionId[] = ["customers.view", "contracts.view", "analytics.view", "applications.view", "members.view"]

/** 新しい組織に作る標準のロール（読み取り専用）。組織を作る処理（初回のセットアップ）も使う */
export function systemRolesFor(workspaceId: WorkspaceId, key: string, at: number): Role[] {
  const role = (suffix: string, name: string, description: string, permissions: PermissionId[], isOwner = false): Role => ({
    id: `rol_${key}_${suffix}`,
    workspaceId,
    name,
    description,
    kind: "system",
    isOwner,
    permissions: [...permissions],
    createdAt: at,
    updatedAt: at,
    version: 1,
  })
  return [
    role("owner", "所有者", "すべての操作ができます。組織に 1 人以上必要です", allPermissionIds, true),
    role("admin", "管理者", "メンバー、ロール、組織の設定を管理できます", allPermissionIds),
    role("member", "メンバー", "顧客と契約の登録・変更、取り込み、申込の処理ができます", memberPermissions),
    role("viewer", "閲覧者", "顧客、契約、分析を閲覧できます", viewerPermissions),
  ]
}

// ---------------------------------------------------------------- 顧客の連絡先と、契約のない顧客の名前
const FAMILY = ["青木", "石井", "上田", "遠藤", "岡田", "加藤", "木村", "工藤", "小池", "斎藤", "坂本", "清水", "杉山", "関", "田村", "千葉", "土屋", "中島", "西村", "野口"]
const GIVEN = ["陽子", "誠", "真由美", "拓也", "恵", "修", "彩", "浩二", "直子", "剛", "優子", "学"]
const PROSPECT_A = ["あかつき", "いぶき", "うしお", "えにし", "おおぞら", "かがやき", "きずな", "くるみ", "こだま", "さざなみ", "しらゆき", "すばる", "せせらぎ", "そよかぜ", "たいよう", "つばさ", "ときわ", "なごみ", "のぞみ", "はるか", "ひかり", "ふたば", "ほまれ", "まほろば", "みのり", "むさし", "やまと", "ゆうなぎ", "わかば"]
const PROSPECT_B = ["企画", "デザイン", "ロジスティクス", "ファーム", "テクノ", "トレーディング", "ラボ", "ワークス"]
const REGION_AREA: Record<string, string> = { "hokkaido-tohoku": "011", kanto: "03", chubu: "052", kinki: "06", "chugoku-shikoku": "082", "kyushu-okinawa": "092" }
const HQ_REGIONS = ["kanto", "kinki", "chubu", "hokkaido-tohoku", "chugoku-shikoku"] as const

// 生成器の担当者の名前（OWNERS の順）を、組織のメンバーに対応付ける。
const GENERATOR_OWNERS = ["佐藤 花子", "鈴木 一郎", "高橋 健", "田中 美咲", "伊藤 大輔", "渡辺 さくら"]
const STAFF: Record<WorkspaceId, UserId[]> = {
  [WORKSPACE_HQ]: ["usr_sato", "usr_suzuki", "usr_takahashi", "usr_ito"],
  [WORKSPACE_KYUSHU]: ["usr_watanabe", "usr_yamamoto", "usr_ito"],
}
// 閲覧を限った顧客の担当者にできるメンバー（customers.view-restricted を持つロールのメンバー）。
// 閲覧できない顧客の担当者にはしない（担当者への通知で、閲覧できない顧客の名前を知らせないため）
const RESTRICTED_STAFF: Record<WorkspaceId, UserId[]> = {
  [WORKSPACE_HQ]: ["usr_sato", "usr_suzuki", "usr_ito"],
  [WORKSPACE_KYUSHU]: ["usr_watanabe"],
}

/**
 * 模擬の、持っていることが資格になる値（招待のリンクの値、パスワードの再設定の手続きの値）。
 * 乱数の種と番号から決まる（毎回同じ）が、連番の ID からは求められない
 */
export function mockSecret(prefix: string, seed: number, n: number): string {
  const rand = createRandom((seed ^ Math.imul(n + 1, 0x85ebca6b)) >>> 0)
  return `${prefix}-${Array.from({ length: 4 }, () => Math.floor(rand() * 0x10000).toString(16).padStart(4, "0")).join("")}`
}

/** 模擬の招待のリンクの値 */
export const invitationToken = (seed: number, n: number): string => mockSecret("inv", seed, n)

export type FixtureOptions = {
  /** 乱数の種。省略すると REFERENCE_SEED（Data Analysis の検証画面と同じ契約の記録） */
  seed?: number
}

/**
 * 種付きの初期のデータを作る。呼ぶたびに、独立した新しいオブジェクトを返す（ほかのインスタンスと状態を共有しない）。
 * 基準の時刻は REFERENCE_INITIAL_TIME（2026 年 11 月 25 日 10:00、日本時間）で、種を変えても同じである。
 */
export function createReferenceFixture({ seed = REFERENCE_SEED }: FixtureOptions = {}): ReferenceData {
  const now = REFERENCE_INITIAL_TIME
  const today = dateStringIn(REFERENCE_TIME_ZONE, now)
  // 集計の対象の最初の日。生成器の DATA_START（2023 年 1 月 1 日のローカル時刻の 0 時の Date）を、読み込みの時点の TZ で作った
  // Date のまま文字列にすると、その後に実行の環境の TZ が変わった場合（同じワーカーで TZ を変える検品など）に、前の日になる。
  // 日付だけの値は、TZ に依存しない形で作る（生成器の DATA_START と同じ暦の日）
  const dataStart = toDateString(makeDate(DATA_START_YMD.year, DATA_START_YMD.month, DATA_START_YMD.day)!)
  const rand = createRandom((seed ^ 0x9e3779b9) >>> 0)
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rand() * list.length)]
  const accounts: Account[] = generateAccounts({ seed, today: fromDateString(today)! })
  const userName = new Map(people.map((p) => [p.id, p.name]))

  // ------------------------------------------------------------ 組織
  const workspaces: Workspace[] = [
    {
      id: WORKSPACE_HQ,
      name: "本社営業部",
      plan: "business",
      timeZone: REFERENCE_TIME_ZONE,
      weekStartsOn: 1,
      fiscalYearStartMonth: 4,
      businessHours: { start: "09:00", end: "18:00" },
      costRates: { ...COST_RATE },
      setupCompleted: true,
      createdAt: jst("2022-04-01", 9),
      version: 1,
    },
    {
      id: WORKSPACE_KYUSHU,
      name: "九州支店",
      plan: "standard",
      timeZone: REFERENCE_TIME_ZONE,
      weekStartsOn: 1,
      fiscalYearStartMonth: 4,
      businessHours: { start: "09:00", end: "18:00" },
      // 原価率を設定していない組織の例。粗利と粗利率は欠損（null）になる
      costRates: {},
      setupCompleted: true,
      createdAt: jst("2024-04-01", 9),
      version: 1,
    },
  ]

  // ------------------------------------------------------------ 利用者、ロール、メンバー、招待
  const users: User[] = people.map((p) => ({ id: p.id, name: p.name, email: p.email, status: "active", mfaEnabled: p.mfa === true, createdAt: jst("2022-04-01", 9), version: 1 }))
  const roles: Role[] = [
    ...systemRolesFor(WORKSPACE_HQ, "hq", jst("2022-04-01", 9)),
    {
      id: "rol_hq_lead",
      workspaceId: WORKSPACE_HQ,
      name: "営業リーダー",
      description: "メンバーの操作に加えて、閲覧を限った顧客の閲覧、顧客のアーカイブと削除、操作の記録の閲覧ができます",
      kind: "custom",
      isOwner: false,
      permissions: [...memberPermissions, "customers.view-restricted", "customers.delete", "audit.view"],
      createdAt: jst("2025-06-02", 11),
      updatedAt: jst("2025-06-02", 11),
      version: 1,
    },
    ...systemRolesFor(WORKSPACE_KYUSHU, "kyushu", jst("2024-04-01", 9)),
  ]
  const membership: [WorkspaceId, UserId, string, Member["status"], DateString][] = [
    [WORKSPACE_HQ, "usr_sato", "rol_hq_owner", "active", "2022-04-01"],
    [WORKSPACE_HQ, "usr_suzuki", "rol_hq_admin", "active", "2022-04-04"],
    [WORKSPACE_HQ, "usr_takahashi", "rol_hq_member", "active", "2022-10-03"],
    [WORKSPACE_HQ, "usr_tanaka", "rol_hq_viewer", "active", "2023-04-03"],
    [WORKSPACE_HQ, "usr_ito", "rol_hq_lead", "active", "2023-04-03"],
    [WORKSPACE_HQ, "usr_kobayashi", "rol_hq_member", "deactivated", "2023-10-02"],
    [WORKSPACE_KYUSHU, "usr_watanabe", "rol_kyushu_owner", "active", "2024-04-01"],
    [WORKSPACE_KYUSHU, "usr_yamamoto", "rol_kyushu_member", "active", "2024-04-08"],
    [WORKSPACE_KYUSHU, "usr_ito", "rol_kyushu_member", "active", "2024-10-01"],
    [WORKSPACE_KYUSHU, "usr_sato", "rol_kyushu_viewer", "active", "2024-10-01"],
  ]
  const members: Member[] = membership.map(([workspaceId, userId, roleId, status, joined], i) => ({
    id: seq("mem", i + 1),
    workspaceId,
    userId,
    roleId,
    status,
    joinedAt: jst(joined, 9),
    version: 1,
  }))
  const invite = (n: number, workspaceId: WorkspaceId, email: string, roleId: string, status: Invitation["status"], invitedBy: UserId, daysAgo: number): Invitation => {
    const createdAt = now - daysAgo * DAY
    return { id: seq("inv", n), workspaceId, email, roleId, status, invitedBy, createdAt, expiresAt: createdAt + 7 * DAY, token: invitationToken(seed, n), version: 1 }
  }
  const invitations: Invitation[] = [
    invite(1, WORKSPACE_HQ, "yuki.kato@example.com", "rol_hq_member", "pending", "usr_sato", 2),
    // 期限が切れた招待（状態は pending のままで、期限から expired と判定する）
    invite(2, WORKSPACE_HQ, "ren.yoshida@example.com", "rol_hq_viewer", "pending", "usr_suzuki", 20),
    invite(3, WORKSPACE_HQ, "mio.yamada@example.com", "rol_hq_member", "revoked", "usr_suzuki", 12),
    invite(4, WORKSPACE_KYUSHU, "kai.matsumoto@example.com", "rol_kyushu_member", "pending", "usr_watanabe", 1),
  ]

  // ------------------------------------------------------------ 顧客と契約（生成器の記録から）
  const customers: Customer[] = []
  const contracts: Contract[] = []
  const usedNames = new Set(accounts.map((a) => a.name))
  const toSegments = (list: Account["segments"]): FeeSegment[] =>
    list.map((s) => ({ from: s.from, planId: s.plan, fee: s.fee, extraSeats: Math.round((s.fee - BASE_FEE[s.plan]) / SEAT_FEE[s.plan][0]) }))
  const contact = (n: number, region: string) => ({
    contactName: `${FAMILY[n % FAMILY.length]} ${GIVEN[(n * 7) % GIVEN.length]}`,
    email: `info@c${String(n).padStart(4, "0")}.example.com`,
    phone: `${REGION_AREA[region]}-5550-${String(1000 + ((n * 37) % 9000)).padStart(4, "0")}`,
  })
  accounts.forEach((a, i) => {
    const n = i + 1
    const workspaceId = a.region === "kyushu-okinawa" ? WORKSPACE_KYUSHU : WORKSPACE_HQ
    const staff = (a.restricted ? RESTRICTED_STAFF : STAFF)[workspaceId]
    const ownerId = staff[Math.max(0, GENERATOR_OWNERS.indexOf(a.owner)) % staff.length]
    const last = a.end ?? a.segments[a.segments.length - 1].from
    customers.push({
      id: seq("cus", n),
      workspaceId,
      name: a.name,
      region: a.region,
      ownerId,
      status: "active",
      ...contact(n, a.region),
      note: "",
      restricted: a.restricted,
      source: "seed",
      createdAt: jst(a.start, 8, 30),
      updatedAt: jst(last, 9),
      version: 1,
    })
    contracts.push({
      id: seq("con", n),
      workspaceId,
      customerId: seq("cus", n),
      term: a.term,
      startDate: a.start,
      endDate: a.end,
      cancelReason: a.churnReason,
      segments: toSegments(a.segments),
      createdAt: jst(a.start, 9),
      updatedAt: jst(last, 9),
      version: 1,
    })
  })

  // 追加の契約と再契約（顧客と契約のライフサイクルを分ける）
  let contractNo = accounts.length
  accounts.forEach((a, i) => {
    const customer = customers[i]
    if (a.end === null && i % 9 === 4) {
      // 契約中の顧客の、追加の契約（ライト、月契約）。一部は解約済み（契約は解約したが、企業は契約中のまま）
      const start = addDays(a.start, 90 + Math.floor(rand() * 310))
      const extraSeats = Math.floor(rand() * 3)
      const ends = rand() < 0.3
      const end = ends ? addDays(start, 120 + Math.floor(rand() * 380)) : null
      if (start <= today && (end === null || end <= today)) {
        contracts.push({
          id: seq("con", ++contractNo),
          workspaceId: customer.workspaceId,
          customerId: customer.id,
          term: "monthly",
          startDate: start,
          endDate: end,
          cancelReason: end ? "追加の契約が不要になった" : null,
          segments: [{ from: start, planId: "light", extraSeats, fee: quoteFee("light", extraSeats) }],
          createdAt: jst(start, 9),
          updatedAt: jst(end ?? start, 9),
          version: 1,
        })
      }
    }
    if (a.end !== null && i % 11 === 3) {
      // 解約の後の再契約（解約した企業が、再び契約企業になる）
      const start = addDays(a.end, 60 + Math.floor(rand() * 180))
      if (start <= today) {
        const planId = a.segments[a.segments.length - 1].plan
        contracts.push({
          id: seq("con", ++contractNo),
          workspaceId: customer.workspaceId,
          customerId: customer.id,
          term: "annual",
          startDate: start,
          endDate: null,
          cancelReason: null,
          segments: [{ from: start, planId, extraSeats: 0, fee: quoteFee(planId, 0) }],
          createdAt: jst(start, 9),
          updatedAt: jst(start, 9),
          version: 1,
        })
        customer.updatedAt = Math.max(customer.updatedAt, jst(start, 9))
      }
    }
    // 2024 年より前に解約し、再契約していない顧客の一部は、アーカイブ済み（過去の集計には含まれる）
    if (a.end !== null && a.end < "2024-01-01" && i % 11 !== 3 && rand() < 0.3) customer.status = "archived"
  })

  // 契約のない顧客（登録しただけ）。最後の 20 件（本社）と 6 件（九州）は、種付きの取り込みのジョブで登録した顧客
  const prospectName = () => {
    for (;;) {
      const name = `株式会社${pick(PROSPECT_A)}${pick(PROSPECT_B)}`
      if (!usedNames.has(name)) {
        usedNames.add(name)
        return name
      }
    }
  }
  let customerNo = accounts.length
  const addProspect = (workspaceId: WorkspaceId, createdAt: number, source: Customer["source"]) => {
    const n = ++customerNo
    const region = workspaceId === WORKSPACE_KYUSHU ? "kyushu-okinawa" : pick(HQ_REGIONS)
    const staff = STAFF[workspaceId]
    const c: Customer = {
      id: seq("cus", n),
      workspaceId,
      name: prospectName(),
      region,
      ownerId: rand() < 0.2 ? null : staff[n % staff.length],
      status: "active",
      ...contact(n, region),
      note: "",
      restricted: false,
      source,
      createdAt,
      updatedAt: createdAt,
      version: 1,
    }
    customers.push(c)
    return c
  }
  for (let i = 0; i < 16; i++) addProspect(WORKSPACE_HQ, jst(addDays(today, -(100 - i * 6)), 11, (i * 7) % 60), "manual")
  for (let i = 0; i < 2; i++) addProspect(WORKSPACE_KYUSHU, jst(addDays(today, -(40 - i * 15)), 14, 10), "manual")
  const partialImportAt = jst(addDays(today, -2), 11, 5)
  const fullImportAt = jst(addDays(today, -1), 16, 20)
  const kyushuImportAt = jst(addDays(today, -3), 13, 40)
  const partialImported = Array.from({ length: 8 }, () => addProspect(WORKSPACE_HQ, partialImportAt, "import"))
  const fullImported = Array.from({ length: 12 }, () => addProspect(WORKSPACE_HQ, fullImportAt, "import"))
  const kyushuImported = Array.from({ length: 6 }, () => addProspect(WORKSPACE_KYUSHU, kyushuImportAt, "import"))

  // ------------------------------------------------------------ ジョブ
  const createdRows = (list: Customer[], firstRow = 2): ImportRowRecord[] => list.map((c, i) => ({ row: firstRow + i, outcome: "created", customerId: c.id }))
  const jobs: Job[] = [
    {
      id: seq("job", 1),
      workspaceId: WORKSPACE_HQ,
      kind: "import",
      title: "顧客の取り込み（customers-2026-11.csv）",
      state: "partial",
      revision: 4,
      total: 10,
      done: 10,
      succeeded: 8,
      failed: 2,
      startedBy: "usr_ito",
      operationId: "op_seed_import_1",
      createdAt: partialImportAt - 2 * MINUTE,
      updatedAt: partialImportAt,
      finishedAt: partialImportAt,
      rows: [
        ...createdRows(partialImported),
        { row: 10, outcome: "failed", reason: "メールアドレスの形式が正しくありません", retryable: false },
        { row: 11, outcome: "failed", reason: "ほかの処理と重なったため、登録できませんでした", retryable: true },
      ],
    },
    {
      id: seq("job", 2),
      workspaceId: WORKSPACE_HQ,
      kind: "import",
      title: "顧客の取り込み（leads-expo.csv）",
      state: "succeeded",
      revision: 3,
      total: 12,
      done: 12,
      succeeded: 12,
      failed: 0,
      startedBy: "usr_takahashi",
      operationId: "op_seed_import_2",
      createdAt: fullImportAt - 2 * MINUTE,
      updatedAt: fullImportAt,
      finishedAt: fullImportAt,
      rows: createdRows(fullImported),
    },
    // 処理中のジョブ。模擬の時計が進むと、進捗が進む（backend.ts の jobs）
    { id: seq("job", 3), workspaceId: WORKSPACE_HQ, kind: "billing-run", title: "12 月分の請求データの作成", state: "running", revision: 5, total: 400, done: 160, succeeded: 160, failed: 0, startedBy: null, operationId: null, createdAt: now - 20 * MINUTE, updatedAt: now - MINUTE, finishedAt: null },
    { id: seq("job", 4), workspaceId: WORKSPACE_HQ, kind: "report", title: "11 月の月次レポートの作成", state: "queued", revision: 1, total: 1, done: 0, succeeded: 0, failed: 0, startedBy: "usr_suzuki", operationId: "op_seed_report_1", createdAt: now - 5 * MINUTE, updatedAt: now - 5 * MINUTE, finishedAt: null },
    // 結果を確認できていないジョブ（失敗ではない）。照会するまで、再実行しない
    { id: seq("job", 5), workspaceId: WORKSPACE_HQ, kind: "billing-run", title: "11 月分の請求データの再作成", state: "unknown", revision: 3, total: 380, done: 212, succeeded: 212, failed: 0, startedBy: "usr_suzuki", operationId: "op_seed_billing_1", createdAt: jst(addDays(today, -1), 19, 0), updatedAt: jst(addDays(today, -1), 19, 30), finishedAt: null },
    {
      id: seq("job", 6),
      workspaceId: WORKSPACE_KYUSHU,
      kind: "import",
      title: "顧客の取り込み（kyushu-leads.csv）",
      state: "succeeded",
      revision: 3,
      total: 6,
      done: 6,
      succeeded: 6,
      failed: 0,
      startedBy: "usr_yamamoto",
      operationId: "op_seed_import_3",
      createdAt: kyushuImportAt - MINUTE,
      updatedAt: kyushuImportAt,
      finishedAt: kyushuImportAt,
      rows: createdRows(kyushuImported),
    },
  ]

  // ------------------------------------------------------------ 申込
  const applications: Application[] = []
  const prospects = customers.filter((c) => c.source !== "seed")
  const addApplications = (workspaceId: WorkspaceId, daysBack: number, perDay: () => number, todayCount: number) => {
    const staff = STAFF[workspaceId]
    const pool = prospects.filter((c) => c.workspaceId === workspaceId)
    for (let back = daysBack; back >= 0; back--) {
      const day = addDays(today, -back)
      const count = back === 0 ? todayCount : perDay()
      // 受け付けた時刻の順に作る。今日の分は、現在の時刻（10:00）より前
      const times = Array.from({ length: count }, () => (back === 0 ? jst(day, 9, Math.floor(rand() * 55)) : jst(day, 9, Math.floor(rand() * 540)))).sort((x, y) => x - y)
      times.forEach((receivedAt, i) => {
        const n = applications.length + 1
        const linked = rand() < 0.35 && pool.length > 0 ? pool[n % pool.length] : null
        // 2 日以上前はすべて処理済み。昨日は最後の 4 件、今日は最後の 3 件が未処理
        const open = back === 0 ? i >= count - 3 : back === 1 ? i >= count - 4 : false
        const inReview = open && i % 2 === 0
        const processedAt = open ? null : Math.min(now - 2 * MINUTE, receivedAt + (20 + Math.floor(rand() * 160)) * MINUTE)
        applications.push({
          id: seq("app", n),
          workspaceId,
          companyName: linked ? linked.name : prospectName(),
          customerId: linked ? linked.id : null,
          planId: pick(["light", "light", "standard", "standard", "enterprise"] as const),
          status: open ? (inReview ? "in-review" : "received") : rand() < 0.8 ? "approved" : "rejected",
          assigneeId: open && !inReview ? null : staff[n % staff.length],
          receivedAt,
          processedAt,
          version: 1,
        })
      })
    }
  }
  addApplications(WORKSPACE_HQ, 6, () => 9 + Math.floor(rand() * 4), 6)
  addApplications(WORKSPACE_KYUSHU, 3, () => 2 + Math.floor(rand() * 2), 4)

  // ------------------------------------------------------------ 業務イベント（契約の履歴と、種付きの操作）
  type Draft = Omit<BusinessEvent, "id">
  const drafts: Draft[] = []
  const customerById = new Map(customers.map((c) => [c.id, c]))
  const actorOf = (userId: UserId | null) => ({ actorId: userId, actorName: userId ? (userName.get(userId) ?? "") : "システム" })
  const customerRef = (c: Customer): TargetRef => ({ kind: "customer", id: c.id, label: c.name })
  const contractRef = (k: Contract, c: Customer): TargetRef => ({ kind: "contract", id: k.id, customerId: c.id, label: c.name })
  for (const c of customers) {
    if (c.source === "import") continue
    drafts.push({ workspaceId: c.workspaceId, type: "customer.created", ...actorOf(c.ownerId), at: c.createdAt, target: customerRef(c), summary: "顧客を登録", changes: [], operationId: null })
  }
  // 直近の契約の登録と解約のうち 1 件ずつは、担当者ではない管理者（鈴木）が操作した（担当者への通知の例）
  const hqRecent = contracts.filter((k) => k.workspaceId === WORKSPACE_HQ && customerById.get(k.customerId)!.ownerId !== "usr_suzuki")
  const recentCreated = [...hqRecent].filter((k) => diffDays(k.startDate, today) <= 10 && k.startDate < today).sort((x, y) => y.startDate.localeCompare(x.startDate) || x.id.localeCompare(y.id))[0]
  const recentCancelled = [...hqRecent].filter((k) => k.endDate !== null && diffDays(k.endDate, today) <= 14 && k.endDate < today).sort((x, y) => y.endDate!.localeCompare(x.endDate!) || x.id.localeCompare(y.id))[0]
  for (const k of contracts) {
    const c = customerById.get(k.customerId)!
    const first = k.segments[0]
    const byAdmin = (target: Contract | undefined) => (target?.id === k.id ? "usr_suzuki" : c.ownerId)
    drafts.push({
      workspaceId: k.workspaceId,
      type: "contract.created",
      ...actorOf(byAdmin(recentCreated)),
      at: k.createdAt,
      target: contractRef(k, c),
      summary: `${planName(first.planId)}（月額 ${yen(first.fee)}）の契約を登録`,
      changes: [{ field: "fee", label: "月額", before: null, after: yen(first.fee) }],
      operationId: null,
    })
    for (let i = 1; i < k.segments.length; i++) {
      const prev = k.segments[i - 1]
      const next = k.segments[i]
      const planChanged = prev.planId !== next.planId
      drafts.push({
        workspaceId: k.workspaceId,
        type: "contract.plan-changed",
        ...actorOf(c.ownerId),
        at: jst(next.from, 9),
        target: contractRef(k, c),
        summary: planChanged ? `プランを${planName(prev.planId)}から${planName(next.planId)}に変更` : `月額を ${yen(prev.fee)} から ${yen(next.fee)} に変更`,
        changes: [
          ...(planChanged ? [{ field: "planId", label: "プラン", before: planName(prev.planId), after: planName(next.planId) }] : []),
          { field: "fee", label: "月額", before: yen(prev.fee), after: yen(next.fee) },
        ],
        operationId: null,
      })
    }
    if (k.endDate !== null && k.endDate <= today) {
      drafts.push({
        workspaceId: k.workspaceId,
        type: "contract.cancelled",
        ...actorOf(byAdmin(recentCancelled)),
        at: jst(k.endDate, 9),
        target: contractRef(k, c),
        summary: `契約を解約（理由：${k.cancelReason ?? "未記入"}）`,
        changes: [{ field: "endDate", label: "解約の発効日", before: null, after: k.endDate }],
        operationId: null,
      })
    }
  }
  // 担当者の変更（鈴木が、高橋の担当の顧客を佐藤の担当に変えた）
  const reassigned = customers.find((c) => c.workspaceId === WORKSPACE_HQ && c.ownerId === "usr_sato" && c.status === "active" && !c.restricted && contracts.some((k) => k.customerId === c.id && k.endDate === null))
  if (reassigned) {
    const at = jst(addDays(today, -1), 15, 10)
    reassigned.updatedAt = at
    reassigned.version = 2
    drafts.push({
      workspaceId: WORKSPACE_HQ,
      type: "customer.updated",
      ...actorOf("usr_suzuki"),
      at,
      target: customerRef(reassigned),
      summary: "担当者を高橋 健から佐藤 花子に変更",
      changes: [{ field: "ownerId", label: "担当者", before: "高橋 健", after: "佐藤 花子" }],
      operationId: "op_seed_reassign_1",
    })
  }
  const jobRef = (j: Job): TargetRef => ({ kind: "job", id: j.id, label: j.title, jobKind: j.kind })
  for (const j of jobs) {
    if (j.kind !== "import" || j.finishedAt === null) continue
    drafts.push({
      workspaceId: j.workspaceId,
      type: "import.completed",
      ...actorOf(null),
      at: j.finishedAt,
      target: jobRef(j),
      summary: j.failed > 0 ? `顧客の取り込みが一部失敗（成功 ${j.succeeded} 件、失敗 ${j.failed} 件）` : `顧客の取り込みが完了（${j.succeeded} 件）`,
      changes: [],
      operationId: j.operationId,
    })
  }
  const tanaka = members.find((m) => m.userId === "usr_tanaka" && m.workspaceId === WORKSPACE_HQ)!
  drafts.push({
    workspaceId: WORKSPACE_HQ,
    type: "member.role-changed",
    ...actorOf("usr_sato"),
    at: jst(addDays(today, -9), 13, 30),
    target: { kind: "member", id: tanaka.id, label: "田中 美咲" },
    summary: "田中 美咲のロールをメンバーから閲覧者に変更",
    changes: [{ field: "roleId", label: "ロール", before: "メンバー", after: "閲覧者" }],
    operationId: "op_seed_role_1",
  })
  tanaka.version = 2
  drafts.sort((x, y) => x.at - y.at || x.type.localeCompare(y.type) || (x.target?.id ?? "").localeCompare(y.target?.id ?? ""))
  const events: BusinessEvent[] = drafts.map((d, i) => ({ id: seq("evt", i + 1, 6), ...d }))

  // ------------------------------------------------------------ 通知（業務イベントから）
  const notifications: NotificationRecord[] = []
  const notify = (eventId: string, workspaceId: WorkspaceId, userId: UserId, type: NotificationRecord["type"], title: string, target: TargetRef | null, createdAt: number, requires: PermissionId[] = []) => {
    if (notifications.some((n) => n.eventId === eventId && n.userId === userId && n.workspaceId === workspaceId)) return
    notifications.push({ id: "", eventId, workspaceId, userId, type, title, target, createdAt, read: now - createdAt > 2 * DAY, sequence: 0, groupKey: null, requires })
  }
  for (const e of events) {
    if (e.type === "import.completed" && e.target?.kind === "job") {
      const job = jobs.find((j) => j.id === e.target!.id)!
      const title = job.failed > 0 ? `顧客の取り込みが一部失敗しました（成功 ${job.succeeded} 件、失敗 ${job.failed} 件）` : `顧客の取り込みが完了しました（${job.succeeded} 件）`
      if (job.startedBy) notify(e.id, e.workspaceId, job.startedBy, "job", title, e.target, e.at)
    } else if (e.type === "customer.updated" && e.target?.kind === "customer" && e.changes.some((c) => c.field === "ownerId")) {
      const c = customerById.get(e.target.id)!
      if (c.ownerId && c.ownerId !== e.actorId) notify(e.id, e.workspaceId, c.ownerId, "business", `${c.name}の担当者に設定されました`, e.target, e.at)
    } else if ((e.type === "contract.created" || e.type === "contract.cancelled") && e.target?.kind === "contract" && e.actorId === "usr_suzuki") {
      const c = customerById.get(e.target.customerId)!
      if (c.ownerId && c.ownerId !== e.actorId) {
        notify(e.id, e.workspaceId, c.ownerId, "business", e.type === "contract.created" ? `${c.name}の契約が登録されました` : `${c.name}の契約が解約されました`, { kind: "customer", id: c.id, label: c.name }, e.at, ["contracts.view"])
      }
    } else if (e.type === "member.role-changed" && e.target?.kind === "member") {
      notify(e.id, e.workspaceId, "usr_tanaka", "security", "あなたのロールが閲覧者に変更されました", { kind: "settings", id: "profile", label: "プロフィール" }, e.at)
    }
  }
  // 製品のお知らせとシステムのお知らせ（業務イベントではない。eventId は ann_ で始まるお知らせの ID）
  for (const m of members.filter((x) => x.status === "active")) {
    if (m.workspaceId === WORKSPACE_HQ) notify("ann_0001", m.workspaceId, m.userId, "product", "取り込みの結果を CSV で書き出せるようになりました", null, jst(addDays(today, -3), 10))
    notify("ann_0002", m.workspaceId, m.userId, "system", "12 月 6 日（日）2:00〜4:00 にメンテナンスを行います", null, jst(addDays(today, -1), 12))
  }
  notifications.sort((x, y) => x.createdAt - y.createdAt || x.eventId.localeCompare(y.eventId) || x.userId.localeCompare(y.userId) || x.workspaceId.localeCompare(y.workspaceId))
  notifications.forEach((n, i) => {
    n.id = seq("ntf", i + 1, 6)
    n.sequence = i + 1
  })

  // ------------------------------------------------------------ 目標（種付きの時点のデータから決めた、固定の設定値）
  const targets: Target[] = []
  const seriesOf = (workspaceId: WorkspaceId) =>
    buildDailySeries({
      workspace: workspaces.find((w) => w.id === workspaceId)!,
      customers: customers.filter((c) => c.workspaceId === workspaceId),
      contracts: contracts.filter((k) => k.workspaceId === workspaceId),
      dataStart,
      today,
    })
  const revenueTargets = (workspaceId: WorkspaceId, firstMonth: DateString, lastMonth: DateString) => {
    const series = seriesOf(workspaceId)
    for (let m = firstMonth; m <= lastMonth; m = startOfMonthAfter(m, 1)) {
      const prev = startOfMonthAfter(m, -12)
      const revenue = metricValue(series, "revenue", { from: prev, to: endOfMonth(prev) })
      // 前年の同じ月の売上の 1.27 倍を、10 万円の単位で切り上げた値（架空の設定）。前年の売上がない月は、目標を設定しない
      if (revenue !== null && revenue > 0) targets.push({ workspaceId, metric: "revenue", period: monthKey(m), value: Math.ceil((revenue * 1.27) / 100_000) * 100_000 })
    }
  }
  revenueTargets(WORKSPACE_HQ, "2024-01-01", "2026-11-01")
  // 九州支店は、2026 年度（4 月〜）から売上の目標を設定した。それより前の月の目標はない（欠損）
  revenueTargets(WORKSPACE_KYUSHU, "2026-04-01", "2026-11-01")
  const hqSeries = seriesOf(WORKSPACE_HQ)
  const fiscalBase = metricValue(hqSeries, "mrr", { from: "2026-03-31", to: "2026-03-31" })
  for (let k = 1; k <= 12; k++) {
    const month = startOfMonthAfter("2026-03-01", k)
    if (fiscalBase !== null) targets.push({ workspaceId: WORKSPACE_HQ, metric: "mrr", period: monthKey(month), value: Math.ceil((fiscalBase * (1 + 0.012 * k)) / 100_000) * 100_000 })
    targets.push({ workspaceId: WORKSPACE_HQ, metric: "customer-churn-rate-limit", period: monthKey(month), value: 0.015 })
  }
  targets.push({ workspaceId: WORKSPACE_HQ, metric: "applications-processed-daily", period: "daily", value: 12 })

  // ------------------------------------------------------------ 設定
  const preferences: ReferenceData["preferences"] = {}
  for (const u of users) {
    preferences[u.id] = {
      values: { language: "ja", density: u.id === "usr_tanaka" ? "compact" : "standard", startPage: "dashboard.strategic" },
      versions: { language: 1, density: 1, startPage: 1 },
    }
  }
  const policies: ReferenceData["policies"] = {
    [WORKSPACE_HQ]: { values: { defaultLanguage: "ja", requireMfa: false, enforceSecurityEmail: true }, versions: { defaultLanguage: 1, requireMfa: 1, enforceSecurityEmail: 1 } },
    [WORKSPACE_KYUSHU]: { values: { defaultLanguage: "ja", requireMfa: false, enforceSecurityEmail: false }, versions: { defaultLanguage: 1, requireMfa: 1, enforceSecurityEmail: 1 } },
  }
  const notificationPreferences: ReferenceData["notificationPreferences"] = {
    [`usr_sato@${WORKSPACE_HQ}`]: {
      values: { channels: { "business.push": true, "product.in-app": false }, digest: "off", quietHours: { enabled: false, start: "22:00", end: "07:00" } },
      versions: { "business.push": 2, "product.in-app": 2 },
    },
  }

  const credentials: ReferenceData["credentials"] = {}
  for (const u of users) credentials[u.email] = { password: DEMO_PASSWORD, failedAttempts: [] }

  return {
    seed,
    dataStart,
    plans: referencePlans.map((p) => ({ ...p })),
    permissionAreas: structuredClone(permissionAreas),
    workspaces,
    users,
    members,
    roles,
    invitations,
    customers,
    contracts,
    applications,
    jobs,
    // 種付きの「一部失敗」の取り込みの、失敗した 2 行の入力（11 行目は再試行できる）
    importInputs: {
      [seq("job", 1)]: {
        rows: [
          { row: 10, values: { name: "株式会社ひまわり商会", region: "関東", email: "info＠himawari" } },
          { row: 11, values: { name: "株式会社こはる製作所", region: "近畿", contactName: "森 大地", email: "info@koharu.example.com" } },
        ],
        options: { duplicates: "skip", mode: "partial", fileName: "customers-2026-11.csv" },
      },
    },
    targets,
    notifications,
    deletedCustomers: [],
    events,
    preferences,
    policies,
    // 本社営業部は、処理の完了の通知をメールでも送ることを組織の標準にしている（製品の既定は「送らない」）
    notificationDefaults: { [WORKSPACE_HQ]: { "job.email": true }, [WORKSPACE_KYUSHU]: {} },
    notificationDefaultVersions: { [WORKSPACE_HQ]: { "job.email": 1 }, [WORKSPACE_KYUSHU]: {} },
    notificationPreferences,
    checklists: {},
    authzRevisions: { [WORKSPACE_HQ]: 1, [WORKSPACE_KYUSHU]: 1 },
    dataVersions: { [WORKSPACE_HQ]: 1, [WORKSPACE_KYUSHU]: 1 },
    credentials,
    counters: {
      workspace: 3,
      user: users.length + 1,
      member: members.length + 1,
      role: 1,
      invitation: invitations.length + 1,
      customer: customerNo + 1,
      contract: contractNo + 1,
      application: applications.length + 1,
      job: jobs.length + 1,
      notification: notifications.length + 1,
      event: events.length + 1,
      announcement: 3,
    },
  }
}
