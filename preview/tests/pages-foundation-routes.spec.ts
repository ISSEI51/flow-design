import { expect, test } from "@playwright/test"

import {
  decideRoute,
  destination,
  destinationForTarget,
  destinationIdentity,
  pageGroupLabels,
  parseDestination,
  parseHref,
  parseReturnTo,
  referenceGranularities,
  referenceRouteIds,
  referenceRoutes,
  RETURN_TO_MAX_LENGTH,
  routeParamNames,
  sameDestination,
  serializeDestination,
  signInDestination,
  startDestination,
  toHref,
  toReferenceGranularity,
  allPermissionIds,
  type ReferenceDestination,
  type ReferenceRouteId,
} from "../src/reference"

// Pages の共通の基盤（preview/src/reference/routes.ts）の、画面の移動の契約の単体の検品。
// ブラウザを使わず Node.js で実行する。desktop の project だけで実行する。

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Node.js の単体の検品。desktop の project だけで実行する")
})

const grant = (permissions: string[], features: string[] = ["customers", "analytics", "import", "export", "custom-roles", "audit"]) => ({ permissions, features })

test.describe("route contract", () => {
  test("the 20 initial pages have stable route IDs in 7 groups", () => {
    expect(referenceRouteIds).toEqual([
      "dashboard.strategic",
      "dashboard.operational",
      "data.list",
      "data.detail",
      "data.create",
      "data.edit",
      "analytics.overview",
      "analytics.comparison",
      "analytics.drill-down",
      "workflow.contract-registration",
      "workflow.import",
      "settings.profile",
      "settings.organization",
      "settings.notifications",
      "auth.sign-in",
      "auth.sign-up",
      "auth.recovery",
      "auth.initial-setup",
      "admin.members",
      "admin.roles",
    ])
    const byGroup: Record<string, number> = {}
    for (const id of referenceRouteIds) {
      const r = referenceRoutes[id]
      expect(r.id).toBe(id)
      byGroup[r.group] = (byGroup[r.group] ?? 0) + 1
      // 必要な権限は、定義された権限だけ
      for (const p of r.permissions) expect(allPermissionIds).toContain(p)
      // Registry の実装のファイルは、グループのディレクトリの下
      expect(r.registry.startsWith(`${r.group}/`)).toBe(true)
    }
    expect(byGroup).toEqual({ dashboard: 2, "data-management": 4, analytics: 3, workflows: 2, settings: 3, authentication: 4, administration: 2 })
    expect(Object.keys(pageGroupLabels)).toEqual(Object.keys(byGroup))
    expect(new Set(referenceRouteIds.map((id) => referenceRoutes[id].page)).size).toBe(20)
    expect(new Set(referenceRouteIds.map((id) => referenceRoutes[id].registry)).size).toBe(20)
  })

  test("routes before and after authentication are separated", () => {
    const access = (a: string) => referenceRouteIds.filter((id) => referenceRoutes[id].access === a)
    expect(access("public")).toEqual(["auth.sign-in", "auth.sign-up", "auth.recovery"])
    expect(access("session")).toEqual(["auth.initial-setup"])
    expect(access("workspace").length).toBe(16)
    for (const id of referenceRouteIds) expect(referenceRoutes[id].shell).toBe(referenceRoutes[id].group === "authentication" ? "minimal" : "app")
  })

  test("no route parameter can carry a secret entered by the user", () => {
    for (const id of referenceRouteIds) {
      for (const name of routeParamNames(id)) expect(name, `${id}.${name}`).not.toMatch(/password|secret|code|token|ticket|credential/i)
    }
  })

  test("no route parameter carries a search term (it can match names, email addresses and phone numbers)", () => {
    // 確定した Patterns の規則：個人情報を含みうる値を、URL に入れない（data-browsing.md、search-and-filter.md）。
    // 検索語は、履歴の項目ごとの記録（router.records）に持つ
    for (const id of referenceRouteIds) {
      for (const name of routeParamNames(id)) expect(name, `${id}.${name}`).not.toMatch(/search|query|keyword|term$|^q$/i)
    }
    expect(parseDestination("route=data.list&search=sato%40example.com&status=all")).toEqual({ route: "data.list", params: { status: "all" } })
    expect(parseDestination("route=admin.members&search=%E4%BD%90%E8%97%A4")).toEqual({ route: "admin.members", params: {} })
    const withSearch = { route: "data.list", params: { search: "sato@example.com", status: "all" } } as unknown as ReferenceDestination
    expect(serializeDestination(withSearch)).toBe("route=data.list&status=all")
    // ログインの後の復帰先にも、検索語は入らない
    expect(signInDestination(withSearch)).toEqual({ route: "auth.sign-in", params: { returnTo: "route=data.list&status=all" } })
  })

  test("destinations round-trip through the URL; only defined parameters are written", () => {
    const cases: ReferenceDestination[] = [
      destination("dashboard.strategic"),
      destination("dashboard.strategic", { period: "this-month", comparison: "previous-year", regions: ["kanto", "kinki"], metric: "mrr" }),
      // 比較の方式、目標、内訳の区分、表示の方式は、期間・比較の対象・指標とは別の条件として渡す
      destination("analytics.comparison", { from: "2026-10-01", to: "2026-10-31", comparison: "previous-month", basis: "calendar", target: true, dimension: "plan", view: "table", metric: "revenue", ownerIds: ["usr_sato", "unassigned"] }),
      destination("data.list", { status: "all", standing: ["active", "ended"], ownerIds: ["usr_sato", "unassigned"], sort: "mrr", desc: true, page: 3, size: 50, open: "cus_0012" }),
      destination("data.detail", { customerId: "cus_0001", tab: "contracts" }),
      destination("data.edit", { customerId: "cus_0001" }),
      destination("analytics.drill-down", { metric: "churned-contracts", from: "2026-10-01", to: "2026-10-31", plans: ["light"], dimension: "plan", members: ["light", "standard"], source: "analytics.comparison" }),
      destination("workflow.contract-registration", { customerId: "cus_0100" }),
      destination("workflow.import", { jobId: "job_0001" }),
      destination("auth.sign-up", { invitation: "inv-0123456789abcdef" }),
      destination("admin.roles", { roleId: "rol_hq_lead", mode: "edit" }),
      destination("admin.members", { statuses: ["invited", "expired"], open: "mem_0003" }),
      // 一覧と明細の表の、並び順、ページ、開いている項目
      destination("admin.members", { roleIds: ["rol_hq_member"], sort: "joinedAt", desc: true, page: 2, size: 50 }),
      destination("analytics.drill-down", { metric: "mrr", from: "2026-10-01", to: "2026-10-31", sort: "amount", desc: true, page: 1, size: 100, open: "cus_0012" }),
      destination("settings.notifications", { item: "business.email" }),
    ]
    for (const dest of cases) {
      const text = serializeDestination(dest)
      expect(parseDestination(text), text).toEqual(dest)
      expect(parseHref("reference-app", toHref("reference-app", dest))).toEqual(dest)
      expect(sameDestination(dest, parseDestination(text))).toBe(true)
    }
    // 定義にない項目は書き出さない
    const extra = { route: "data.detail", params: { customerId: "cus_0001", password: "secret", note: "x" } } as unknown as ReferenceDestination
    expect(serializeDestination(extra)).toBe("route=data.detail&customerId=cus_0001")
    expect(toHref("pages-data-list", destination("data.list", { desc: false, page: 0 }))).toBe("#/pages-data-list?route=data.list&page=0")
  })

  test("parsing drops undefined parameters and invalid values, and refuses incomplete or unknown destinations", () => {
    expect(parseDestination("route=data.list&status=deleted&page=-1&size=5000&desc=yes&regions=kanto,mars&unknown=1&sort=name")).toEqual({ route: "data.list", params: { regions: ["kanto"], sort: "name" } })
    expect(parseDestination("route=analytics.drill-down&metric=mrr&from=2026-02-30&to=2026-10-31")).toBeNull()
    expect(parseDestination("route=analytics.drill-down&metric=profit&from=2026-10-01&to=2026-10-31")).toBeNull()
    expect(parseDestination("route=data.detail")).toBeNull()
    expect(parseDestination("route=data.detail&customerId=")).toBeNull()
    expect(parseDestination("route=admin.billing")).toBeNull()
    expect(parseDestination("route=constructor")).toBeNull()
    expect(parseDestination("customerId=cus_0001")).toBeNull()
    expect(parseDestination(`route=data.list&open=${"a".repeat(500)}`)).toEqual({ route: "data.list", params: {} })
    expect(parseDestination("route=data.list&open=a%00b")).toEqual({ route: "data.list", params: {} })
    // 別のプレビューのページのハッシュは、移動先として解釈しない
    expect(parseHref("reference-app", "#/pages-data-list?route=data.list")).toBeNull()
    expect(parseHref("reference-app", "#/reference-app")).toBeNull()
  })

  test("sort keys of the routes are the sort keys of the mock services; other values are not written or read", () => {
    // 模擬の API の並び順のキー（MemberListQuery、MetricDetailQuery）と同じ値だけを受け付ける
    for (const key of ["name", "role", "status", "joinedAt"] as const) {
      expect(parseDestination(serializeDestination(destination("admin.members", { sort: key })))).toEqual(destination("admin.members", { sort: key }))
    }
    for (const key of ["customerName", "amount", "date"] as const) {
      const dest = destination("analytics.drill-down", { metric: "mrr", from: "2026-10-01", to: "2026-10-31", sort: key })
      expect(parseDestination(serializeDestination(dest))).toEqual(dest)
    }
    expect(parseDestination("route=admin.members&sort=email&page=100001&size=0&desc=1")).toEqual({ route: "admin.members", params: { desc: true } })
    const bad = { route: "admin.members", params: { sort: "email", page: 100_001, size: 0 } } as unknown as ReferenceDestination
    expect(serializeDestination(bad)).toBe("route=admin.members")
    expect(parseDestination("route=analytics.drill-down&metric=mrr&from=2026-10-01&to=2026-10-31&sort=name&search=sato")).toEqual({ route: "analytics.drill-down", params: { metric: "mrr", from: "2026-10-01", to: "2026-10-31" } })
  })

  test("list values are written without duplicates, so a destination survives the URL unchanged", () => {
    const dest = destination("data.list", { regions: ["kanto", "kanto", "kinki"], ownerIds: ["usr_sato", "usr_sato"] })
    expect(serializeDestination(dest)).toBe("route=data.list&regions=kanto%2Ckinki&ownerIds=usr_sato")
    expect(parseDestination(serializeDestination(dest))).toEqual(destination("data.list", { regions: ["kanto", "kinki"], ownerIds: ["usr_sato"] }))
    // 区切りの文字を含む値は、一覧の値にできない（書き出さない）
    expect(serializeDestination(destination("analytics.drill-down", { metric: "mrr", from: "2026-10-01", to: "2026-10-31", members: ["usr_sato", "a,b"] }))).toBe("route=analytics.drill-down&metric=mrr&from=2026-10-01&to=2026-10-31&members=usr_sato")
  })

  test("the identity of a destination is its required parameters", () => {
    // 対象（必須の項目）が同じ移動先は、同じ画面の条件の変更。異なる移動先は、別の画面
    expect(destinationIdentity(destination("data.list", { status: "all" }))).toBe("")
    expect(destinationIdentity(destination("data.detail", { customerId: "cus_0002", tab: "contracts" }))).toBe("customerId=cus_0002")
    expect(destinationIdentity(destination("data.detail", { customerId: "cus_0002" }))).toBe(destinationIdentity(destination("data.detail", { customerId: "cus_0002", tab: "activity" })))
    expect(destinationIdentity(destination("data.edit", { customerId: "cus_0003" }))).not.toBe(destinationIdentity(destination("data.edit", { customerId: "cus_0002" })))
    expect(destinationIdentity(destination("analytics.drill-down", { metric: "mrr", from: "2026-10-01", to: "2026-10-31", sort: "amount" }))).toBe("metric=mrr&from=2026-10-01&to=2026-10-31")
    expect(destinationIdentity(destination("admin.roles", { roleId: "rol_hq_member", mode: "edit" }))).toBe("")
  })

  test("a granularity chosen by the registry is mapped to one the mock services offer", () => {
    expect(toReferenceGranularity("hour")).toBe("day")
    for (const g of referenceGranularities) expect(toReferenceGranularity(g)).toBe(g)
  })

  test("only values the parser accepts are written to the URL", () => {
    // 列挙値、日付、整数の範囲、長さを、書き出すときにも確かめる（解釈するときに捨てる値を、URL に残さない）
    const bad = { route: "data.list", params: { status: "deleted", page: -1, size: 5000, sort: "password", open: "a".repeat(500) } } as unknown as ReferenceDestination
    expect(serializeDestination(bad)).toBe("route=data.list")
    const badDates = { route: "analytics.overview", params: { from: "2026-02-30", to: "tomorrow", period: "forever", granularity: "minute" } } as unknown as ReferenceDestination
    expect(serializeDestination(badDates)).toBe("route=analytics.overview")
  })

  test("analysis parameters use the values of the registry; hourly granularity is not offered", () => {
    // 期間、比較、比較の方式は、Registry の定義の値だけを受け付ける
    expect(parseDestination("route=analytics.overview&period=this-fiscal-year&comparison=previous-year&basis=elapsed-days&granularity=week")).toEqual({
      route: "analytics.overview",
      params: { period: "this-fiscal-year", comparison: "previous-year", basis: "elapsed-days", granularity: "week" },
    })
    expect(parseDestination("route=analytics.overview&period=next-century&comparison=last-decade&basis=guess")).toEqual({ route: "analytics.overview", params: {} })
    // 模擬の集計は日ごとのデータから計算する。時間別は提供していない（URL の値としても受け付けない）
    expect(referenceGranularities).toEqual(["day", "week", "month", "quarter", "year"])
    expect(parseDestination("route=analytics.overview&granularity=hour")).toEqual({ route: "analytics.overview", params: {} })
  })

  test("a return destination survives the URL; one that is too long is left out instead of being cut", () => {
    // すべての条件を指定した移動先（値の長さの上限 400 文字を超える）
    const full = destination("analytics.comparison", {
      period: "this-fiscal-year",
      from: "2026-04-01",
      to: "2026-11-25",
      comparison: "custom",
      compareFrom: "2025-04-01",
      compareTo: "2025-11-25",
      basis: "elapsed-days",
      target: true,
      granularity: "month",
      dimension: "owner",
      view: "table",
      regions: ["hokkaido-tohoku", "kanto", "chubu", "kinki", "chugoku-shikoku", "kyushu-okinawa"],
      plans: ["light", "standard", "enterprise"],
      terms: ["monthly", "annual", "multi-year"],
      ownerIds: ["usr_sato", "usr_suzuki", "usr_takahashi", "usr_tanaka", "usr_ito", "unassigned"],
      metric: "customer-churn-rate",
    })
    const serialized = serializeDestination(full)
    expect(serialized.length).toBeGreaterThan(400)
    expect(serialized.length).toBeLessThanOrEqual(RETURN_TO_MAX_LENGTH)
    const signIn = signInDestination(full, "expired")
    const viaUrl = parseHref("reference-app", toHref("reference-app", signIn))
    expect(viaUrl).toEqual(signIn)
    expect(parseReturnTo(viaUrl?.route === "auth.sign-in" ? viaUrl.params.returnTo : null)).toEqual(full)
    // 上限を超える復帰先は、途中で切らずに、付けない（ログインの後は、既定の画面へ移る）
    // （日本語の値は、URL では 1 文字が 9 文字になる）
    const tooLong = destination("analytics.drill-down", { metric: "mrr", from: "2026-10-01", to: "2026-10-31", members: ["あ".repeat(150)] })
    expect(serializeDestination(tooLong).length).toBeGreaterThan(RETURN_TO_MAX_LENGTH)
    expect(signInDestination(tooLong, "expired")).toEqual({ route: "auth.sign-in", params: { reason: "expired" } })
  })

  test("the return destination accepts only signed-in destinations of this contract", () => {
    const detail = destination("data.detail", { customerId: "cus_0001" })
    const signIn = signInDestination(detail, "expired")
    expect(signIn).toEqual({ route: "auth.sign-in", params: { returnTo: "route=data.detail&customerId=cus_0001", reason: "expired" } })
    expect(parseReturnTo(signIn.route === "auth.sign-in" ? signIn.params.returnTo : null)).toEqual(detail)
    // 往復しても、復帰先は変わらない
    const parsed = parseDestination(serializeDestination(signIn))!
    expect(parseReturnTo(parsed.route === "auth.sign-in" ? parsed.params.returnTo : null)).toEqual(detail)
    // 認証の前の画面、初回のセットアップ、外部の URL、解釈できない値は、復帰先にしない
    for (const raw of [
      "route=auth.sign-in",
      "route=auth.sign-up&invitation=x",
      "route=auth.initial-setup",
      "https://example.com/",
      "//example.com",
      "javascript:alert(1)",
      "/reference-app?route=data.list",
      "route=data.detail",
      "",
      null,
      undefined,
      "a".repeat(2000),
    ]) {
      expect(parseReturnTo(raw), String(raw).slice(0, 40)).toBeNull()
    }
    // 認証の前の画面からログインの画面へ移る場合は、復帰先を付けない
    expect(signInDestination(destination("auth.recovery"))).toEqual({ route: "auth.sign-in", params: {} })
    expect(signInDestination(null, "signed-out")).toEqual({ route: "auth.sign-in", params: { reason: "signed-out" } })
  })

  test("route decisions follow the session, the membership, the permissions and the plan features", () => {
    const viewer = grant(["customers.view", "contracts.view", "analytics.view", "applications.view", "members.view"])
    const signedOut = { signedIn: false, hasWorkspace: false, grant: null }
    expect(decideRoute("auth.sign-in", signedOut)).toEqual({ allowed: true })
    expect(decideRoute("data.list", signedOut)).toEqual({ allowed: false, reason: "unauthenticated", missing: [] })
    expect(decideRoute("auth.initial-setup", signedOut)).toEqual({ allowed: false, reason: "unauthenticated", missing: [] })
    // ログイン済みで、組織に所属していない
    const noWorkspace = { signedIn: true, hasWorkspace: false, grant: null }
    expect(decideRoute("auth.initial-setup", noWorkspace)).toEqual({ allowed: true })
    expect(decideRoute("data.list", noWorkspace)).toEqual({ allowed: false, reason: "no-workspace", missing: [] })
    const state = { signedIn: true, hasWorkspace: true, grant: viewer }
    expect(decideRoute("data.list", state)).toEqual({ allowed: true })
    expect(decideRoute("data.create", state)).toEqual({ allowed: false, reason: "forbidden", missing: ["customers.create"] })
    expect(decideRoute("admin.roles", state)).toEqual({ allowed: false, reason: "forbidden", missing: ["roles.view"] })
    expect(decideRoute("settings.profile", state)).toEqual({ allowed: true })
    // 契約プランの機能がない場合は、権限とは別の理由
    expect(decideRoute("workflow.import", { ...state, grant: grant(["imports.run"], ["customers"]) })).toEqual({ allowed: false, reason: "entitlement", missing: [] })
    // 権限が未確定の間は、権限不足と判定しない（確認中の表示は、useAccess の状態で決める）
    expect(decideRoute("admin.roles", { ...state, grant: null })).toEqual({ allowed: true })
  })

  test("targets of notifications and events map to destinations", () => {
    const map = (target: Parameters<typeof destinationForTarget>[0]) => serializeDestination(destinationForTarget(target))
    expect(map({ kind: "customer", id: "cus_0001", label: "x" })).toBe("route=data.detail&customerId=cus_0001")
    expect(map({ kind: "contract", id: "con_0001", customerId: "cus_0001", label: "x" })).toBe("route=data.detail&customerId=cus_0001&tab=contracts")
    // 取り込みのジョブは取り込みの結果、ほかのジョブは業務の状況の画面で、そのジョブを示す
    expect(map({ kind: "job", id: "job_0001", label: "x", jobKind: "import" })).toBe("route=workflow.import&jobId=job_0001")
    expect(map({ kind: "job", id: "job_0003", label: "x", jobKind: "billing-run" })).toBe("route=dashboard.operational&jobId=job_0003")
    expect(map({ kind: "role", id: "rol_hq_lead", label: "x" })).toBe("route=admin.roles&roleId=rol_hq_lead")
    expect(map({ kind: "member", id: "mem_0001", label: "x" })).toBe("route=admin.members&open=mem_0001")
    expect(map({ kind: "application", id: "app_0001", label: "x" })).toBe("route=dashboard.operational")
    expect(map({ kind: "settings", id: "organization", label: "x" })).toBe("route=settings.organization")
    expect(startDestination()).toEqual({ route: "dashboard.strategic", params: {} })
    expect(startDestination("data.list")).toEqual({ route: "data.list", params: {} })
    // 既定の画面は、すべて認証の後の画面
    for (const id of ["dashboard.strategic", "dashboard.operational", "data.list"] as ReferenceRouteId[]) expect(referenceRoutes[id].access).toBe("workspace")
  })
})
