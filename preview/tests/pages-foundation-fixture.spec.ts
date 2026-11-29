import { expect, test } from "@playwright/test"

import {
  addDays,
  startOfMonthAfter,
  allPermissionIds,
  buildDailySeries,
  createMockClock,
  createReferenceFixture,
  DAILY_RATE,
  dateStringIn,
  dayNumber,
  dayString,
  defaultMetricFilters,
  endOfMonth,
  metricCatalog,
  metricDetails,
  metricIds,
  metricValue,
  missingPermissionRequirements,
  mrrBridge,
  quoteFee,
  REFERENCE_INITIAL_TIME,
  REFERENCE_SEED,
  REFERENCE_TIME_ZONE,
  segmentOn,
  summarizeContractsByCustomer,
  WORKSPACE_HQ,
  WORKSPACE_KYUSHU,
  type MetricFilters,
  UNASSIGNED_OWNER,
  type ReferenceData,
  type WorkspaceId,
} from "../src/reference"
import { toDateString } from "@/lib/date"

import { accounts as analysisAccounts, DATA_START as ANALYSIS_DATA_START } from "../src/data/data-analysis/subscriptions"

// Pages の共通の基盤（preview/src/reference）の、fixture、時計、集計の業務ルールの単体の検品。
// ブラウザを使わず Node.js で実行する。同じ処理を繰り返さないよう、desktop の project だけで実行する。

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Node.js の単体の検品。desktop の project だけで実行する")
})

const TODAY = "2026-11-25"
const fixture = createReferenceFixture()
const inputOf = (data: ReferenceData, workspaceId: WorkspaceId) => ({
  workspace: data.workspaces.find((w) => w.id === workspaceId)!,
  customers: data.customers.filter((c) => c.workspaceId === workspaceId),
  contracts: data.contracts.filter((k) => k.workspaceId === workspaceId),
  dataStart: data.dataStart,
  today: TODAY,
})
const hq = inputOf(fixture, WORKSPACE_HQ)
const kyushu = inputOf(fixture, WORKSPACE_KYUSHU)
const november = { from: "2026-11-01", to: TODAY }
const october = { from: "2026-10-01", to: "2026-10-31" }

// ------------------------------------------------------------------ 時計と日付
test.describe("mock clock and dates", () => {
  test("the clock starts at the fixed initial time and only moves when advanced", () => {
    const clock = createMockClock()
    expect(clock.now()).toBe(REFERENCE_INITIAL_TIME)
    expect(new Date(clock.now()).toISOString()).toBe("2026-11-25T01:00:00.000Z")
    expect(dateStringIn(REFERENCE_TIME_ZONE, clock.now())).toBe(TODAY)
    clock.advance(0)
    expect(clock.now()).toBe(REFERENCE_INITIAL_TIME)
    expect(() => clock.advance(-1)).toThrow(RangeError)
    expect(() => clock.advanceTo(REFERENCE_INITIAL_TIME - 1)).toThrow(RangeError)
    expect(() => clock.advance(Number.NaN)).toThrow(RangeError)
  })

  test("scheduled work runs in due order when the clock is advanced, without real timers", () => {
    const clock = createMockClock()
    const order: string[] = []
    clock.schedule(() => order.push("b"), 2_000)
    clock.schedule(() => {
      order.push("a")
      // 実行した処理が登録した処理も、範囲の中なら実行する
      clock.schedule(() => order.push("a2"), 500)
    }, 1_000)
    const cancel = clock.schedule(() => order.push("cancelled"), 1_500)
    cancel()
    expect(clock.pending()).toBe(2)
    clock.advance(999)
    expect(order).toEqual([])
    clock.advance(1_001)
    expect(order).toEqual(["a", "a2", "b"])
    expect(clock.now()).toBe(REFERENCE_INITIAL_TIME + 2_000)
    expect(clock.pending()).toBe(0)
  })

  test("subscribers are told when time moves; reset returns to the initial time", () => {
    const clock = createMockClock()
    const seen: number[] = []
    const stop = clock.subscribe((now) => seen.push(now))
    clock.advance(60_000)
    stop()
    clock.advance(60_000)
    expect(seen).toEqual([REFERENCE_INITIAL_TIME + 60_000])
    clock.schedule(() => seen.push(-1), 10)
    clock.reset()
    expect(clock.now()).toBe(REFERENCE_INITIAL_TIME)
    expect(clock.pending()).toBe(0)
  })

  test("the date of an instant depends on the aggregation time zone, not on the browser", () => {
    // 日本時間の 11 月 25 日 0:30 は、UTC では 24 日 15:30
    const instant = Date.UTC(2026, 10, 24, 15, 30)
    expect(dateStringIn("Asia/Tokyo", instant)).toBe("2026-11-25")
    expect(dateStringIn("UTC", instant)).toBe("2026-11-24")
    expect(dateStringIn("America/New_York", instant)).toBe("2026-11-24")
    expect(() => dateStringIn("Not/AZone", instant)).toThrow(RangeError)
  })

  test("day arithmetic is calendar based and rejects invalid dates", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01")
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29")
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31")
    expect(dayString(dayNumber("2026-11-25"))).toBe("2026-11-25")
    expect(endOfMonth("2024-02-10")).toBe("2024-02-29")
    expect(endOfMonth("2026-02-10")).toBe("2026-02-28")
    expect(startOfMonthAfter("2026-11-25", 2)).toBe("2027-01-01")
    expect(startOfMonthAfter("2026-01-31", -1)).toBe("2025-12-01")
    expect(() => dayNumber("2026-02-30")).toThrow(RangeError)
    expect(() => dayNumber("2026-2-3")).toThrow(RangeError)
  })
})

// ------------------------------------------------------------------ 種付きの再現性
test.describe("seeded fixture", () => {
  test("the fixture does not depend on the time zone of the runtime, even when it changes after the modules are loaded", () => {
    // 同じワーカーで先に実行した検品が process.env.TZ を変えた場合も、fixture（集計の対象の最初の日を含む）は変わらない。
    // 以前は、読み込みの時点の TZ で作った Date を文字列にしていたため、TZ を UTC にすると dataStart が 2022-12-31 になった
    const original = process.env.TZ
    const base = createReferenceFixture()
    expect(base.dataStart).toBe("2023-01-01")
    // 生成器（Data Analysis の検証画面）の DATA_START と同じ暦の日（読み込みの時点の TZ のまま比べる）
    expect(base.dataStart).toBe(toDateString(ANALYSIS_DATA_START))
    try {
      // 東西の端（UTC−12、UTC+14）を含める。読み込みの時点の TZ がどこでも、前の日・次の日へのずれを検出できる
      for (const tz of ["UTC", "Etc/GMT+12", "America/Los_Angeles", "Pacific/Kiritimati", "Asia/Kolkata", "Asia/Tokyo"]) {
        process.env.TZ = tz
        const data = createReferenceFixture()
        expect(data.dataStart, tz).toBe("2023-01-01")
        expect(data, tz).toEqual(base)
      }
    } finally {
      if (original === undefined) delete process.env.TZ
      else process.env.TZ = original
    }
  })

  test("the same seed always produces the same data, and instances do not share state", () => {
    const again = createReferenceFixture()
    expect(again).toEqual(fixture)
    expect(createReferenceFixture({ seed: REFERENCE_SEED })).toEqual(fixture)
    // 別のインスタンスを書き換えても、ほかのインスタンスは変わらない
    again.customers[0].name = "変更した名前"
    again.contracts.length = 0
    expect(fixture.customers[0].name).not.toBe("変更した名前")
    expect(fixture.contracts.length).toBeGreaterThan(0)
    expect(createReferenceFixture()).toEqual(fixture)
  })

  test("a different seed produces different data with the same structure", () => {
    const other = createReferenceFixture({ seed: 7 })
    expect(other.seed).toBe(7)
    expect(other.customers.map((c) => c.name)).not.toEqual(fixture.customers.map((c) => c.name))
    expect(createReferenceFixture({ seed: 7 })).toEqual(other)
    // 種を変えても、組織、利用者、ロール、基準の時刻は同じ
    expect(other.workspaces.map((w) => w.id)).toEqual(fixture.workspaces.map((w) => w.id))
    expect(other.users.map((u) => u.id)).toEqual(fixture.users.map((u) => u.id))
    expect(other.roles.map((r) => r.id)).toEqual(fixture.roles.map((r) => r.id))
  })

  test("the data is plain and serializable", () => {
    expect(JSON.parse(JSON.stringify(fixture))).toEqual(fixture)
    expect(structuredClone(fixture)).toEqual(fixture)
  })

  test("the default seed reuses the Data Analysis contract records, split into customers and contracts", () => {
    // 生成器の 1 件の記録が、顧客 1 件と契約 1 件になる（同じ会社名、開始日、月額）
    for (const [i, a] of analysisAccounts.entries()) {
      const c = fixture.customers[i]
      const k = fixture.contracts[i]
      expect(c.name).toBe(a.name)
      expect(k.customerId).toBe(c.id)
      expect(k.startDate).toBe(a.start)
      expect(k.endDate).toBe(a.end)
      expect(k.segments.map((s) => s.fee)).toEqual(a.segments.map((s) => s.fee))
      expect(c.workspaceId).toBe(a.region === "kyushu-okinawa" ? WORKSPACE_KYUSHU : WORKSPACE_HQ)
    }
    expect(fixture.customers.length).toBeGreaterThan(analysisAccounts.length)
    expect(fixture.contracts.length).toBeGreaterThan(analysisAccounts.length)
  })

  test("there are enough records for lists with several pages in both organizations", () => {
    const count = (ws: WorkspaceId) => fixture.customers.filter((c) => c.workspaceId === ws && c.status === "active").length
    expect(count(WORKSPACE_HQ)).toBeGreaterThan(500)
    expect(count(WORKSPACE_KYUSHU)).toBeGreaterThan(50)
  })
})

// ------------------------------------------------------------------ 参照整合性
test.describe("referential integrity", () => {
  const ids = <T extends { id: string }>(list: T[]) => new Set(list.map((x) => x.id))
  const workspaceIds = ids(fixture.workspaces)
  const userIds = ids(fixture.users)
  const customerById = new Map(fixture.customers.map((c) => [c.id, c]))
  const contractById = new Map(fixture.contracts.map((k) => [k.id, k]))
  const roleById = new Map(fixture.roles.map((r) => [r.id, r]))
  const memberOf = (userId: string, workspaceId: string) => fixture.members.find((m) => m.userId === userId && m.workspaceId === workspaceId)

  test("IDs are unique and stable", () => {
    for (const list of [fixture.workspaces, fixture.users, fixture.members, fixture.roles, fixture.invitations, fixture.customers, fixture.contracts, fixture.applications, fixture.jobs, fixture.notifications, fixture.events]) {
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length)
    }
    expect(fixture.customers[0].id).toBe("cus_0001")
    expect(fixture.contracts[0].id).toBe("con_0001")
    expect(fixture.events[0].id).toBe("evt_000001")
    // 次に採番する番号は、種付きの最後の番号の次
    expect(fixture.counters.customer).toBe(fixture.customers.length + 1)
    expect(fixture.counters.contract).toBe(fixture.contracts.length + 1)
    expect(fixture.counters.event).toBe(fixture.events.length + 1)
    expect(fixture.counters.notification).toBe(fixture.notifications.length + 1)
  })

  test("every record belongs to one organization and refers only to records of that organization", () => {
    for (const c of fixture.customers) {
      expect(workspaceIds.has(c.workspaceId)).toBe(true)
      // 担当者は、その組織のメンバー
      if (c.ownerId !== null) expect(memberOf(c.ownerId, c.workspaceId), `${c.id} owner`).toBeTruthy()
      expect(c.region === "kyushu-okinawa" ? WORKSPACE_KYUSHU : WORKSPACE_HQ).toBe(c.workspaceId)
    }
    for (const k of fixture.contracts) {
      const c = customerById.get(k.customerId)
      expect(c, `${k.id} customer`).toBeTruthy()
      expect(k.workspaceId).toBe(c!.workspaceId)
    }
    for (const m of fixture.members) {
      expect(userIds.has(m.userId)).toBe(true)
      expect(roleById.get(m.roleId)?.workspaceId).toBe(m.workspaceId)
    }
    for (const i of fixture.invitations) {
      expect(roleById.get(i.roleId)?.workspaceId).toBe(i.workspaceId)
      expect(memberOf(i.invitedBy, i.workspaceId)).toBeTruthy()
    }
    for (const a of fixture.applications) {
      if (a.customerId !== null) expect(customerById.get(a.customerId)?.workspaceId).toBe(a.workspaceId)
      if (a.assigneeId !== null) expect(memberOf(a.assigneeId, a.workspaceId)).toBeTruthy()
      expect(a.processedAt === null).toBe(a.status === "received" || a.status === "in-review")
      if (a.processedAt !== null) expect(a.processedAt).toBeGreaterThanOrEqual(a.receivedAt)
    }
    for (const t of fixture.targets) expect(workspaceIds.has(t.workspaceId)).toBe(true)
  })

  test("contracts have consistent periods, segments and fees", () => {
    for (const k of fixture.contracts) {
      expect(k.segments.length).toBeGreaterThan(0)
      expect(k.segments[0].from).toBe(k.startDate)
      if (k.endDate !== null) expect(k.endDate > k.segments[k.segments.length - 1].from).toBe(true)
      for (let i = 0; i < k.segments.length; i++) {
        const s = k.segments[i]
        if (i > 0) expect(s.from > k.segments[i - 1].from).toBe(true)
        expect(Number.isInteger(s.extraSeats) && s.extraSeats >= 0).toBe(true)
        // 月額は、プランと追加の席数から決まる
        expect(s.fee).toBe(quoteFee(s.planId, s.extraSeats))
      }
    }
  })

  test("roles only hold defined permissions that satisfy their prerequisites; each organization has an active owner", () => {
    for (const r of fixture.roles) {
      for (const p of r.permissions) expect(allPermissionIds).toContain(p)
      expect(missingPermissionRequirements(r.permissions), r.id).toEqual([])
    }
    for (const w of fixture.workspaces) {
      const owners = fixture.members.filter((m) => m.workspaceId === w.id && m.status === "active" && roleById.get(m.roleId)?.isOwner)
      expect(owners.length, w.id).toBeGreaterThan(0)
    }
    // ロールは例であり、標準のロールと、組織が作ったロールの両方がある
    expect(fixture.roles.some((r) => r.kind === "custom")).toBe(true)
  })

  test("jobs, notifications and events refer to existing records at the time they were created", () => {
    const eventIds = ids(fixture.events)
    for (const j of fixture.jobs) {
      if (j.startedBy !== null) expect(memberOf(j.startedBy, j.workspaceId)).toBeTruthy()
      for (const row of j.rows ?? []) {
        if (row.customerId) {
          const c = customerById.get(row.customerId)
          expect(c?.workspaceId).toBe(j.workspaceId)
          expect(c?.source).toBe("import")
        }
      }
      // 件数の整合：処理した件数 = 成功 + 失敗（結果不明のジョブを除く）
      if (j.state !== "unknown") expect(j.succeeded + j.failed).toBe(j.done)
      expect(j.done).toBeLessThanOrEqual(j.total)
    }
    // 取り込みで登録した顧客は、どれかの取り込みのジョブの行に対応する
    const importedByJobs = new Set(fixture.jobs.flatMap((j) => (j.rows ?? []).map((r) => r.customerId)))
    for (const c of fixture.customers.filter((x) => x.source === "import")) expect(importedByJobs.has(c.id), c.id).toBe(true)

    const seenPairs = new Set<string>()
    for (const n of fixture.notifications) {
      expect(memberOf(n.userId, n.workspaceId), `${n.id} recipient`).toBeTruthy()
      // 業務イベントから作った通知は、そのイベントが存在する。お知らせ（ann_）は業務イベントではない
      if (n.eventId.startsWith("evt_")) expect(eventIds.has(n.eventId), n.id).toBe(true)
      else expect(n.eventId).toMatch(/^ann_\d{4}$/)
      // 同じイベントと宛先の組の通知は 1 件だけ
      const pair = `${n.eventId}:${n.userId}:${n.workspaceId}`
      expect(seenPairs.has(pair)).toBe(false)
      seenPairs.add(pair)
      if (n.target?.kind === "customer") expect(customerById.get(n.target.id)?.workspaceId).toBe(n.workspaceId)
    }
    expect(fixture.notifications.map((n) => n.sequence)).toEqual(fixture.notifications.map((_, i) => i + 1))

    for (const e of fixture.events) {
      if (e.actorId !== null) expect(userIds.has(e.actorId)).toBe(true)
      if (e.target?.kind === "customer") expect(customerById.get(e.target.id)?.workspaceId).toBe(e.workspaceId)
      if (e.target?.kind === "contract") {
        expect(contractById.get(e.target.id)?.workspaceId).toBe(e.workspaceId)
        expect(contractById.get(e.target.id)?.customerId).toBe(e.target.customerId)
      }
    }
    // 業務イベントは発生した順
    for (let i = 1; i < fixture.events.length; i++) expect(fixture.events[i].at).toBeGreaterThanOrEqual(fixture.events[i - 1].at)
    // 未来の記録はない
    for (const e of fixture.events) expect(e.at).toBeLessThanOrEqual(REFERENCE_INITIAL_TIME)
    for (const n of fixture.notifications) expect(n.createdAt).toBeLessThanOrEqual(REFERENCE_INITIAL_TIME)
  })

  test("the owner of a restricted customer can view it; invitation values are not derived from IDs", () => {
    // 閲覧を限った顧客の担当者は、その顧客を閲覧できるロール（customers.view-restricted）のメンバー
    const restricted = fixture.customers.filter((c) => c.restricted)
    expect(restricted.length).toBeGreaterThan(10)
    for (const c of restricted) {
      const member = memberOf(c.ownerId!, c.workspaceId)!
      expect(roleById.get(member.roleId)!.permissions, c.id).toContain("customers.view-restricted")
    }
    // 招待のリンクの値は、推測できない（ID を含まない）。種が同じなら同じ値になる
    for (const i of fixture.invitations) {
      expect(i.token).toMatch(/^inv-[0-9a-f]{16}$/)
      expect(i.token).not.toContain(i.id)
    }
    expect(new Set(fixture.invitations.map((i) => i.token)).size).toBe(fixture.invitations.length)
    expect(createReferenceFixture().invitations.map((i) => i.token)).toEqual(fixture.invitations.map((i) => i.token))
  })

  test("the documented initial figures of the default seed", () => {
    // docs/web/pages/reference-contract.md の「fixture の制約」の表の値。生成の規則を変えた場合は、資料も直す
    const figures = (ws: WorkspaceId) => {
      const customers = fixture.customers.filter((c) => c.workspaceId === ws)
      const contracts = fixture.contracts.filter((k) => k.workspaceId === ws)
      const s = buildDailySeries(inputOf(fixture, ws))
      const today = { from: TODAY, to: TODAY }
      return {
        customers: customers.length,
        archived: customers.filter((c) => c.status === "archived").length,
        restricted: customers.filter((c) => c.restricted).length,
        withoutContract: customers.filter((c) => !contracts.some((k) => k.customerId === c.id)).length,
        imported: customers.filter((c) => c.source === "import").length,
        contracts: contracts.length,
        activeCustomers: metricValue(s, "active-customers", today),
        activeContracts: metricValue(s, "active-contracts", today),
        mrr: metricValue(s, "mrr", today),
        applications: fixture.applications.filter((a) => a.workspaceId === ws).length,
        pending: fixture.applications.filter((a) => a.workspaceId === ws && a.processedAt === null).length,
        jobs: fixture.jobs.filter((j) => j.workspaceId === ws).map((j) => j.state),
      }
    }
    // 表の、そのほかの行：複数の契約を持つ顧客、取り込みで登録した契約のない顧客、組織の契約プラン、原価率、目標
    const settings = (ws: WorkspaceId) => {
      const customers = fixture.customers.filter((c) => c.workspaceId === ws)
      const contracts = fixture.contracts.filter((k) => k.workspaceId === ws)
      const workspace = fixture.workspaces.find((w) => w.id === ws)!
      const targets = fixture.targets.filter((t) => t.workspaceId === ws)
      const months = (metric: string) => targets.filter((t) => t.metric === metric).map((t) => t.period).sort()
      return {
        multiContract: customers.filter((c) => contracts.filter((k) => k.customerId === c.id).length > 1).length,
        importedWithoutContract: customers.filter((c) => c.source === "import" && !contracts.some((k) => k.customerId === c.id)).length,
        plan: workspace.plan,
        costRatePlans: Object.keys(workspace.costRates).sort(),
        targetMetrics: [...new Set(targets.map((t) => t.metric))].sort(),
        revenueTargetFrom: months("revenue")[0] ?? null,
        mrrTargetMonths: [months("mrr")[0] ?? null, months("mrr").at(-1) ?? null, months("mrr").length],
        dailyTarget: targets.find((t) => t.metric === "applications-processed-daily")?.value ?? null,
      }
    }
    expect(settings(WORKSPACE_HQ)).toEqual({
      multiContract: 80,
      importedWithoutContract: 20,
      plan: "business",
      costRatePlans: ["enterprise", "light", "standard"],
      targetMetrics: ["applications-processed-daily", "customer-churn-rate-limit", "mrr", "revenue"],
      revenueTargetFrom: "2024-01",
      // 2026 年度（2026 年 4 月〜2027 年 3 月）
      mrrTargetMonths: ["2026-04", "2027-03", 12],
      dailyTarget: 12,
    })
    expect(settings(WORKSPACE_KYUSHU)).toEqual({ multiContract: 5, importedWithoutContract: 6, plan: "standard", costRatePlans: [], targetMetrics: ["revenue"], revenueTargetFrom: "2026-04", mrrTargetMonths: [null, null, 0], dailyTarget: null })
    expect(figures(WORKSPACE_HQ)).toEqual({ customers: 961, archived: 24, restricted: 59, withoutContract: 36, imported: 20, contracts: 1005, activeCustomers: 618, activeContracts: 660, mrr: 97_430_000, applications: 68, pending: 7, jobs: ["partial", "succeeded", "running", "queued", "unknown"] })
    expect(figures(WORKSPACE_KYUSHU)).toEqual({ customers: 69, archived: 0, restricted: 3, withoutContract: 8, imported: 6, contracts: 66, activeCustomers: 52, activeContracts: 54, mrr: 7_288_600, applications: 10, pending: 5, jobs: ["succeeded"] })
  })

  test("settings, credentials and versions exist for every user and organization", () => {
    for (const u of fixture.users) {
      expect(fixture.preferences[u.id]).toBeTruthy()
      expect(fixture.credentials[u.email]).toBeTruthy()
    }
    for (const w of fixture.workspaces) {
      expect(fixture.policies[w.id]).toBeTruthy()
      expect(fixture.authzRevisions[w.id]).toBe(1)
      expect(fixture.dataVersions[w.id]).toBe(1)
    }
  })
})

// ------------------------------------------------------------------ 顧客と契約のライフサイクル
test.describe("customers and contracts are separate", () => {
  test("some customers have no contract, several contracts, or a contract again after churn", () => {
    const byCustomer = new Map<string, number>()
    for (const k of fixture.contracts) byCustomer.set(k.customerId, (byCustomer.get(k.customerId) ?? 0) + 1)
    const withoutContract = fixture.customers.filter((c) => !byCustomer.has(c.id))
    const withSeveral = fixture.customers.filter((c) => (byCustomer.get(c.id) ?? 0) > 1)
    expect(withoutContract.length).toBeGreaterThan(20)
    expect(withSeveral.length).toBeGreaterThan(20)
    const summary = summarizeContractsByCustomer(fixture.contracts, TODAY)
    // 契約のない顧客は、契約の状態を持たない（none）。月額に含まれない
    for (const c of withoutContract) expect(summary.get(c.id)).toBeUndefined()
    // 解約の後で再契約した顧客：解約済みの契約と、契約中の契約の両方を持つ
    const recontracted = withSeveral.filter((c) => {
      const list = fixture.contracts.filter((k) => k.customerId === c.id)
      return list.some((k) => k.endDate !== null && k.endDate <= TODAY) && list.some((k) => k.endDate === null && list.some((x) => x.endDate !== null && x.endDate <= k.startDate))
    })
    expect(recontracted.length).toBeGreaterThan(5)
    for (const c of recontracted) expect(summary.get(c.id)?.standing).toBe("active")
  })

  test("the number of contracts and the number of contracted customers differ", () => {
    const s = buildDailySeries(hq)
    const contracts = metricValue(s, "active-contracts", november)!
    const customers = metricValue(s, "active-customers", november)!
    expect(contracts).toBeGreaterThan(customers)
    // 契約企業数は、契約中の契約を持つ顧客を数えた値と一致する
    const summary = summarizeContractsByCustomer(hq.contracts, TODAY)
    expect(customers).toBe([...summary.values()].filter((x) => x.standing === "active").length)
    expect(contracts).toBe([...summary.values()].reduce((n, x) => n + x.activeContracts, 0))
    expect(metricValue(s, "mrr", november)).toBe([...summary.values()].reduce((n, x) => n + x.mrr, 0))
  })

  test("a churned contract is not always a churned customer", () => {
    const s = buildDailySeries(hq)
    const all = { from: fixture.dataStart, to: TODAY }
    const churnedContracts = metricValue(s, "churned-contracts", all)!
    const churnedCustomers = metricValue(s, "churned-customers", all)!
    // 追加の契約だけを解約した顧客は、解約した企業に数えない
    expect(churnedContracts).toBeGreaterThan(churnedCustomers)
    expect(churnedCustomers).toBeGreaterThan(0)
  })
})

// ------------------------------------------------------------------ 集計の業務ルール
test.describe("metrics are computed from the same contract records", () => {
  const filterSets: MetricFilters[] = [
    defaultMetricFilters,
    { ...defaultMetricFilters, plans: ["standard"] },
    { ...defaultMetricFilters, regions: ["kanto", "kinki"], terms: ["annual"] },
    { ...defaultMetricFilters, ownerIds: ["usr_sato"] },
  ]

  test("MRR is the sum of the fees of the contracts that are active that day", () => {
    for (const day of ["2023-01-01", "2024-06-30", TODAY]) {
      let expected = 0
      let contracts = 0
      for (const k of hq.contracts) {
        const seg = segmentOn(k, day)
        if (seg) {
          expected += seg.fee
          contracts += 1
        }
      }
      const s = buildDailySeries(hq)
      expect(metricValue(s, "mrr", { from: day, to: day })).toBe(expected)
      expect(metricValue(s, "active-contracts", { from: day, to: day })).toBe(contracts)
    }
  })

  test("period revenue is the daily MRR pro-rated at 12/365, not a count of months", () => {
    const s = buildDailySeries(hq)
    let expected = 0
    for (let d = dayNumber(october.from); d <= dayNumber(october.to); d++) {
      const day = dayString(d)
      for (const k of hq.contracts) expected += (segmentOn(k, day)?.fee ?? 0) * DAILY_RATE
    }
    expect(metricValue(s, "revenue", october)).toBeCloseTo(expected, 4)
    // 売上は、明細（契約ごとの期間の売上）の合計と一致する
    const rows = metricDetails(hq, "revenue", october)!
    expect(rows.reduce((n, r) => n + (r.amount ?? 0), 0)).toBeCloseTo(expected, 4)
  })

  test("the MRR bridge reconciles: start + new + transfers in + expansion − contraction − churn − transfers out = end", () => {
    for (const filters of filterSets) {
      for (const range of [october, november, { from: "2026-04-01", to: TODAY }]) {
        const b = mrrBridge(hq, range, filters)
        const s = buildDailySeries(hq, filters)
        expect(b.start).toBe(metricValue(s, "mrr", { from: addDays(range.from, -1), to: addDays(range.from, -1) }))
        expect(b.end).toBe(metricValue(s, "mrr", range))
        expect(b.start! + b.added + b.transferIn + b.expansion - b.contraction - b.churn - b.transferOut).toBe(b.end)
        // プランの条件がない場合は、プランの変更による出入りはない
        if (filters.plans.length === 0) expect([b.transferIn, b.transferOut]).toEqual([0, 0])
      }
    }
  })

  test("a plan change is not counted as churn of one plan and a new customer of another", () => {
    // 2026 年度の途中までの期間。プランを変えた顧客を含む
    const range = { from: "2025-04-01", to: TODAY }
    const total = mrrBridge(hq, range)
    const byPlan = (["light", "standard", "enterprise"] as const).map((p) => mrrBridge(hq, range, { ...defaultMetricFilters, plans: [p] }))
    const sum = (key: "added" | "churn" | "transferIn" | "transferOut" | "start" | "end") => byPlan.reduce((n, b) => n + (b[key] ?? 0), 0)
    // プランごとの新規と解約の合計は、全体の新規と解約と一致する
    expect(sum("added")).toBe(total.added)
    expect(sum("churn")).toBe(total.churn)
    expect(sum("start")).toBe(total.start)
    expect(sum("end")).toBe(total.end)
    // プランの変更は、入った月額と出た月額に分けて数える（この期間には、プランの変更がある）
    expect(sum("transferIn")).toBeGreaterThan(0)
    expect(sum("transferOut")).toBeGreaterThan(0)
  })

  test("the owner breakdown includes customers without an owner, so it adds up to the total", () => {
    const withoutOwner = { ...hq, customers: hq.customers.map((c, i) => (i % 50 === 0 ? { ...c, ownerId: null } : c)) }
    const owners = [...new Set(withoutOwner.customers.map((c) => c.ownerId ?? UNASSIGNED_OWNER))]
    expect(owners).toContain(UNASSIGNED_OWNER)
    const parts = owners.map((o) => metricValue(buildDailySeries(withoutOwner, { ...defaultMetricFilters, ownerIds: [o] }), "mrr", november)!)
    expect(parts.reduce((a, b) => a + b, 0)).toBe(metricValue(buildDailySeries(withoutOwner), "mrr", november))
    expect(metricValue(buildDailySeries(withoutOwner, { ...defaultMetricFilters, ownerIds: [UNASSIGNED_OWNER] }), "mrr", november)).toBeGreaterThan(0)
  })

  test("the plan breakdown of MRR and of contract counts adds up to the total", () => {
    const total = buildDailySeries(hq)
    for (const metric of ["mrr", "active-contracts", "new-contracts", "churned-contracts", "churned-mrr"] as const) {
      const parts = (["light", "standard", "enterprise"] as const).map((p) => metricValue(buildDailySeries(hq, { ...defaultMetricFilters, plans: [p] }), metric, october)!)
      expect(parts.reduce((a, b) => a + b, 0), metric).toBe(metricValue(total, metric, october))
      expect(metricCatalog[metric].additive).toBe(true)
    }
    // 率と、重なりのある数は、内訳の合計が全体と一致しない指標として定義している
    for (const metric of ["customer-churn-rate", "contract-churn-rate", "gross-margin", "active-customers"] as const) expect(metricCatalog[metric].additive).toBe(false)
  })

  test("detail rows match the metric for every metric and filter set", () => {
    for (const filters of filterSets) {
      const s = buildDailySeries(hq, filters)
      for (const metric of metricIds) {
        const rows = metricDetails(hq, metric, october, filters)!
        const value = metricValue(s, metric, october)
        const sum = rows.reduce((n, r) => n + (r.amount ?? 0), 0)
        if (metric === "contract-churn-rate") expect(rows.length).toBe(metricValue(s, "churned-contracts", october))
        else if (metric === "customer-churn-rate") expect(rows.length).toBe(metricValue(s, "churned-customers", october))
        else if (metric === "gross-margin") expect(sum).toBeCloseTo(metricValue(s, "gross-profit", october)!, 4)
        else expect(sum, `${metric} ${JSON.stringify(filters)}`).toBeCloseTo(value!, 4)
      }
    }
  })

  test("churn rates use the count on the day before the period as the base; a zero base gives no value", () => {
    const s = buildDailySeries(hq)
    const before = { from: "2026-09-30", to: "2026-09-30" }
    expect(metricValue(s, "customer-churn-rate", october)).toBe(metricValue(s, "churned-customers", october)! / metricValue(s, "active-customers", before)!)
    expect(metricValue(s, "contract-churn-rate", october)).toBe(metricValue(s, "churned-contracts", october)! / metricValue(s, "active-contracts", before)!)
    // 条件に一致する契約がない場合：分母が 0 のため、率は算出できない（0% にしない）
    const none = buildDailySeries(kyushu, { ...defaultMetricFilters, regions: ["kanto"] })
    expect(metricValue(none, "active-customers", october)).toBe(0)
    expect(metricValue(none, "customer-churn-rate", october)).toBeNull()
    expect(metricValue(none, "contract-churn-rate", october)).toBeNull()
  })

  test("values outside the data range are missing, not zero", () => {
    const s = buildDailySeries(hq)
    const tomorrow = addDays(TODAY, 1)
    const beforeStart = addDays(fixture.dataStart, -1)
    for (const metric of metricIds) {
      expect(metricValue(s, metric, { from: "2026-11-01", to: tomorrow }), metric).toBeNull()
      expect(metricValue(s, metric, { from: beforeStart, to: beforeStart }), metric).toBeNull()
    }
    // 累積の指標は、期間の一部でも範囲の外なら算出しない
    expect(metricValue(s, "revenue", { from: beforeStart, to: "2023-01-31" })).toBeNull()
    // 解約率は、期間の初日の前日（分母の日）が範囲の外なら算出しない
    expect(metricValue(s, "customer-churn-rate", { from: fixture.dataStart, to: "2023-01-31" })).toBeNull()
    expect(metricDetails(hq, "revenue", { from: "2026-11-01", to: tomorrow })).toBeNull()
    expect(mrrBridge(hq, { from: "2026-11-01", to: tomorrow })).toMatchObject({ start: null, end: null })
  })

  test("gross profit needs the cost rate of every plan in the period; otherwise it is missing", () => {
    const s = buildDailySeries(hq)
    const revenue = metricValue(s, "revenue", october)!
    const profit = metricValue(s, "gross-profit", october)!
    expect(profit).toBeGreaterThan(0)
    expect(profit).toBeLessThan(revenue)
    expect(metricValue(s, "gross-margin", october)).toBeCloseTo(profit / revenue, 10)
    // 九州支店は原価率を設定していない：売上はあるが、粗利と粗利率は欠損
    const k = buildDailySeries(kyushu)
    expect(metricValue(k, "revenue", october)).toBeGreaterThan(0)
    expect(metricValue(k, "gross-profit", october)).toBeNull()
    expect(metricValue(k, "gross-margin", october)).toBeNull()
    // 一部のプランだけ設定がない場合も、そのプランの売上を含む粗利は欠損。設定のあるプランだけに絞ると算出できる
    const partial = { ...hq, workspace: { costRates: { light: 0.36, standard: 0.28 } } }
    expect(metricValue(buildDailySeries(partial), "gross-profit", october)).toBeNull()
    expect(metricValue(buildDailySeries(partial, { ...defaultMetricFilters, plans: ["light", "standard"] }), "gross-profit", october)).toBeGreaterThan(0)
  })

  test("organizations never share records: each total comes only from its own customers", () => {
    const hqMrr = metricValue(buildDailySeries(hq), "mrr", november)!
    const kyushuMrr = metricValue(buildDailySeries(kyushu), "mrr", november)!
    const all = metricValue(buildDailySeries({ ...hq, customers: fixture.customers, contracts: fixture.contracts }), "mrr", november)!
    expect(hqMrr + kyushuMrr).toBe(all)
    expect(kyushuMrr).toBeGreaterThan(0)
    // 九州支店の明細に、本社営業部の顧客は含まれない
    const hqCustomers = new Set(hq.customers.map((c) => c.id))
    for (const r of metricDetails(kyushu, "mrr", november)!) expect(hqCustomers.has(r.customerId)).toBe(false)
  })

  test("targets are fixed settings; months without a target are missing, not zero", () => {
    const target = (ws: WorkspaceId, metric: string, period: string) => fixture.targets.find((t) => t.workspaceId === ws && t.metric === metric && t.period === period)
    expect(target(WORKSPACE_HQ, "revenue", "2026-10")!.value % 100_000).toBe(0)
    expect(target(WORKSPACE_HQ, "revenue", "2026-10")!.value).toBeGreaterThan(metricValue(buildDailySeries(hq), "revenue", { from: "2025-10-01", to: "2025-10-31" })!)
    expect(target(WORKSPACE_HQ, "mrr", "2026-11")).toBeTruthy()
    expect(target(WORKSPACE_HQ, "customer-churn-rate-limit", "2026-11")!.value).toBe(0.015)
    expect(target(WORKSPACE_HQ, "applications-processed-daily", "daily")!.value).toBe(12)
    // 九州支店：2026 年 4 月より前の売上の目標と、ほかの目標は設定していない
    expect(target(WORKSPACE_KYUSHU, "revenue", "2026-10")).toBeTruthy()
    expect(target(WORKSPACE_KYUSHU, "revenue", "2026-03")).toBeUndefined()
    expect(target(WORKSPACE_KYUSHU, "mrr", "2026-11")).toBeUndefined()
    expect(target(WORKSPACE_KYUSHU, "applications-processed-daily", "daily")).toBeUndefined()
  })
})
