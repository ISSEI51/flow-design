import { expect, test } from "@playwright/test"

import {
  classifyReferenceError,
  createReferenceBackend,
  DEMO_PASSWORD,
  DEMO_VERIFICATION_CODE,
  defaultCustomerListQuery,
  isDefiniteFailure,
  importFields,
  JOB_STEP_MS,
  parseCsv,
  RECENT_AUTH_WINDOW_MS,
  referenceScopeKey,
  ReferenceNetworkError,
  sampleImportCsv,
  ReferenceRequestError,
  SESSION_TTL_MS,
  toBulkItemResults,
  toFormSaveResult,
  toJobSnapshot,
  toPeriodContext,
  unwrap,
  unwrapBatch,
  WORKSPACE_HQ,
  WORKSPACE_KYUSHU,
  type CustomerValues,
  type ImportFieldId,
  type ImportRowInput,
  type ReferenceBackend,
  type RequestScope,
} from "../src/reference"
import { classifySaveError } from "../../registry/patterns/setting-save"
import { BulkRequestError } from "../../registry/patterns/bulk-selection"
import { autoMapColumns, createImportColumns, importOutcome, reconcileImportResult } from "../../registry/patterns/import-mapping"
import { toDateString } from "../../registry/lib/date"
import { parseCsv as formsWorkflowsParseCsv } from "../src/data/forms-workflows/import-data"

// Pages の共通の基盤（preview/src/reference）の、模擬のサービスの単体の検品。
// 認証、認可、スコープの隔離、操作の結果と集計の整合、競合、結果不明、冪等な再送信、保留と解放、取り込み、通知、設定を確かめる。
// ブラウザを使わず Node.js で実行する。応答の遅延は 0（タイマーを使わない）。時間は模擬の時計で進める。

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Node.js の単体の検品。desktop の project だけで実行する")
})

const sato: RequestScope = { userId: "usr_sato", workspaceId: WORKSPACE_HQ }
const satoKyushu: RequestScope = { userId: "usr_sato", workspaceId: WORKSPACE_KYUSHU }
const tanaka: RequestScope = { userId: "usr_tanaka", workspaceId: WORKSPACE_HQ }
const takahashi: RequestScope = { userId: "usr_takahashi", workspaceId: WORKSPACE_HQ }
const watanabe: RequestScope = { userId: "usr_watanabe", workspaceId: WORKSPACE_KYUSHU }
const november = { from: "2026-11-01", to: "2026-11-25" }

let opSeq = 0
const op = () => ({ operationId: `op_test_${++opSeq}` })
const as = (userId: string) => createReferenceBackend({ signedInAs: userId })
const values = (name: string, extra: Partial<CustomerValues> = {}): CustomerValues => ({ name, region: "kanto", ownerId: null, contactName: "", email: "", phone: "", note: "", ...extra })
const errorOf = async (p: Promise<unknown>) => p.then(() => { throw new Error("例外になるはずの要求が成功した") }, (e: unknown) => e)
const mrr = async (b: ReferenceBackend, scope: RequestScope) => (await b.api.analytics.values(scope, { metrics: ["mrr", "active-customers", "active-contracts"], range: november })).values

// ------------------------------------------------------------------ 認証
test.describe("authentication", () => {
  test("signs in with the demo password; the session lists memberships", async () => {
    const b = createReferenceBackend()
    expect(await b.api.auth.session()).toBeNull()
    const r = await b.api.auth.signIn({ email: " Hanako.Sato@example.com ", password: DEMO_PASSWORD })
    expect(r.status).toBe("signed-in")
    const session = await b.api.auth.session()
    expect(session).toMatchObject({ userId: "usr_sato", name: "佐藤 花子", needsSetup: false })
    expect(session!.memberships.map((m) => [m.workspaceId, m.roleName])).toEqual([[WORKSPACE_HQ, "所有者"], [WORKSPACE_KYUSHU, "閲覧者"]])
    expect(session!.expiresAt).toBe(b.clock.now() + SESSION_TTL_MS)
  })

  test("a wrong password and an unknown address get the same answer; repeated failures are limited for both", async () => {
    const b = createReferenceBackend()
    const wrong = await b.api.auth.signIn({ email: "hanako.sato@example.com", password: "wrong" })
    const unknown = await b.api.auth.signIn({ email: "nobody@example.com", password: "wrong" })
    expect(wrong).toEqual({ status: "invalid-credentials" })
    expect(unknown).toEqual(wrong)
    for (const email of ["hanako.sato@example.com", "nobody@example.com"]) {
      for (let i = 0; i < 4; i++) await b.api.auth.signIn({ email, password: "wrong" })
      const limited = await b.api.auth.signIn({ email, password: DEMO_PASSWORD })
      expect(limited.status, email).toBe("rate-limited")
    }
    // 制限の時間が過ぎたら、ログインできる（模擬の時計で進める）
    b.clock.advance(15 * 60_000)
    expect((await b.api.auth.signIn({ email: "hanako.sato@example.com", password: DEMO_PASSWORD })).status).toBe("signed-in")
  })

  test("multi-factor sign-in keeps the leading zero of the code and expires", async () => {
    const b = createReferenceBackend()
    const first = await b.api.auth.signIn({ email: "ichiro.suzuki@example.com", password: DEMO_PASSWORD })
    if (first.status !== "mfa-required") throw new Error(first.status)
    expect(await b.api.auth.session()).toBeNull()
    expect(DEMO_VERIFICATION_CODE).toBe("012345")
    // 先頭の 0 を失ったコード（数値に変換した値）は一致しない
    expect(await b.api.auth.verifyMfa({ challengeId: first.challengeId, code: "12345" })).toEqual({ status: "invalid-code", attemptsLeft: 4 })
    expect(await b.api.auth.resendMfa({ challengeId: first.challengeId })).toMatchObject({ status: "too-soon" })
    b.clock.advance(5 * 60_000)
    expect(await b.api.auth.verifyMfa({ challengeId: first.challengeId, code: DEMO_VERIFICATION_CODE })).toEqual({ status: "expired" })
    expect((await b.api.auth.resendMfa({ challengeId: first.challengeId })).status).toBe("sent")
    // 送り直しても、照合の失敗の回数は戻らない（残りは 3 回）
    expect(await b.api.auth.verifyMfa({ challengeId: first.challengeId, code: "000000" })).toEqual({ status: "invalid-code", attemptsLeft: 3 })
    expect((await b.api.auth.verifyMfa({ challengeId: first.challengeId, code: DEMO_VERIFICATION_CODE })).status).toBe("signed-in")
    expect((await b.api.auth.session())?.userId).toBe("usr_suzuki")
  })

  test("secrets are not kept in the request log", async () => {
    const b = createReferenceBackend()
    await b.api.auth.signIn({ email: "ichiro.suzuki@example.com", password: DEMO_PASSWORD })
    await b.api.auth.verifyMfa({ challengeId: "mfa-1", code: DEMO_VERIFICATION_CODE })
    await b.api.auth.resetPassword({ ticket: "recovery-x", newPassword: "another-pass-123" })
    const log = JSON.stringify(b.control.requests())
    expect(log).not.toContain(DEMO_PASSWORD)
    expect(log).not.toContain(DEMO_VERIFICATION_CODE)
    expect(log).not.toContain("another-pass-123")
    expect(log).not.toContain("recovery-x")
    expect(log).toContain("[redacted]")
  })

  test("sign-up sends a mock code and never reveals whether the address is registered", async () => {
    const b = createReferenceBackend()
    const input = { name: "新規 太郎", email: "taro.shinki@example.com", password: "new-password-2026", acceptTerms: true }
    const invalid = await b.api.auth.signUp({ ...input, password: "short", acceptTerms: false })
    expect(invalid).toMatchObject({ status: "invalid", fieldErrors: { password: expect.any(String), acceptTerms: expect.any(String) } })
    const fresh = await b.api.auth.signUp(input)
    const existing = await b.api.auth.signUp({ ...input, email: "hanako.sato@example.com" })
    expect(fresh.status).toBe("verification-sent")
    expect(existing.status).toBe("verification-sent")
    // 登録済みのメールアドレスでは、アカウントを作らず、パスワードも変えない
    expect((await b.api.auth.signIn({ email: "hanako.sato@example.com", password: DEMO_PASSWORD })).status).toBe("signed-in")
    await b.api.auth.signOut()
    // 確認の前は、ログインできない
    expect(await b.api.auth.signIn({ email: input.email, password: input.password })).toEqual({ status: "verification-required", email: input.email })
    const code = b.demo.lastMessage(input.email)!.code!
    expect((await b.api.auth.verifyEmail({ email: input.email, code: "000000" })).status).toBe("invalid-code")
    const verified = await b.api.auth.verifyEmail({ email: input.email, code })
    if (verified.status !== "signed-in") throw new Error(verified.status)
    // 新しく登録した利用者は、組織に所属していない（初回のセットアップが必要）
    expect(verified.session).toMatchObject({ needsSetup: true, memberships: [] })
  })

  test("an invited user joins the existing organization without verification or setup", async () => {
    const b = createReferenceBackend()
    const token = (id: string) => b.control.data().invitations.find((i) => i.id === id)!.token
    const [t1, t2, t3] = [token("inv_0001"), token("inv_0002"), token("inv_0003")]
    expect(await b.api.auth.invitation({ token: t1 })).toMatchObject({ status: "valid", workspaceName: "本社営業部", email: "yuki.kato@example.com", roleName: "メンバー" })
    expect(await b.api.auth.invitation({ token: t2 })).toEqual({ status: "expired" })
    expect(await b.api.auth.invitation({ token: t3 })).toEqual({ status: "revoked" })
    expect(await b.api.auth.invitation({ token: "unknown" })).toEqual({ status: "not-found" })
    // 招待の値は、招待の ID からは求められない（ID を知っていても、招待の内容を取得できない）
    expect(await b.api.auth.invitation({ token: "invite-inv_0001" })).toEqual({ status: "not-found" })
    expect(await b.api.auth.invitation({ token: "inv_0001" })).toEqual({ status: "not-found" })
    const base = { name: "加藤 優希", password: "invited-pass-2026", acceptTerms: true }
    expect(await b.api.auth.signUp({ ...base, email: "other@example.com", invitationToken: t1 })).toEqual({ status: "invitation-invalid", reason: "email-mismatch" })
    expect(await b.api.auth.signUp({ ...base, email: "ren.yoshida@example.com", invitationToken: t2 })).toEqual({ status: "invitation-invalid", reason: "expired" })
    const joined = await b.api.auth.signUp({ ...base, email: "yuki.kato@example.com", invitationToken: t1 })
    if (joined.status !== "signed-in") throw new Error(joined.status)
    expect(joined.session.needsSetup).toBe(false)
    expect(joined.session.memberships).toEqual([expect.objectContaining({ workspaceId: WORKSPACE_HQ, roleName: "メンバー", status: "active" })])
    expect(await b.api.auth.invitation({ token: t1 })).toEqual({ status: "accepted" })
    // 参加した組織の認可の版が進む（メンバーの一覧を表示している画面が取得し直す）
    expect(b.control.data().authzRevisions[WORKSPACE_HQ]).toBe(2)
  })

  test("recovery answers the same for any address; codes expire, are single use, and reset signs out", async () => {
    const b = as("usr_sato")
    expect(await b.api.auth.requestRecovery({ email: "nobody@example.com" })).toEqual({ status: "accepted" })
    expect(await b.api.auth.requestRecovery({ email: "hanako.sato@example.com" })).toEqual({ status: "accepted" })
    expect(b.demo.lastMessage("nobody@example.com")).toBeNull()
    const code = b.demo.lastMessage("hanako.sato@example.com")!.code!
    expect((await b.api.auth.verifyRecoveryCode({ email: "nobody@example.com", code })).status).toBe("invalid-code")
    expect((await b.api.auth.verifyRecoveryCode({ email: "hanako.sato@example.com", code: "999999" })).status).toBe("invalid-code")
    const ok = await b.api.auth.verifyRecoveryCode({ email: "hanako.sato@example.com", code })
    if (ok.status !== "valid") throw new Error(ok.status)
    // コードは 1 回だけ使える：照合に成功した後は、同じコードで別の ticket を発行できない
    expect(await b.api.auth.verifyRecoveryCode({ email: "hanako.sato@example.com", code })).toEqual({ status: "used" })
    expect(await b.api.auth.resetPassword({ ticket: ok.ticket, newPassword: "short" })).toMatchObject({ status: "invalid" })
    expect(await b.api.auth.resetPassword({ ticket: ok.ticket, newPassword: "renewed-pass-2026" })).toEqual({ status: "reset" })
    expect(await b.api.auth.session()).toBeNull()
    expect(await b.api.auth.verifyRecoveryCode({ email: "hanako.sato@example.com", code })).toEqual({ status: "used" })
    expect(await b.api.auth.resetPassword({ ticket: ok.ticket, newPassword: "renewed-pass-2027" })).toEqual({ status: "expired" })
    expect((await b.api.auth.signIn({ email: "hanako.sato@example.com", password: DEMO_PASSWORD })).status).toBe("invalid-credentials")
    expect((await b.api.auth.signIn({ email: "hanako.sato@example.com", password: "renewed-pass-2026" })).status).toBe("signed-in")
    // 期限が切れたコード
    b.clock.advance(60_000)
    await b.api.auth.requestRecovery({ email: "ken.takahashi@example.com" })
    const late = b.demo.lastMessage("ken.takahashi@example.com")!.code!
    b.clock.advance(15 * 60_000)
    expect(await b.api.auth.verifyRecoveryCode({ email: "ken.takahashi@example.com", code: late })).toEqual({ status: "expired" })
  })

  test("the session expires with the mock clock; later requests are refused and nothing is processed", async () => {
    const b = as("usr_sato")
    const before = b.control.data().customers.length
    b.clock.advance(SESSION_TTL_MS)
    const read = await errorOf(b.api.customers.list(sato, defaultCustomerListQuery))
    expect(read).toBeInstanceOf(ReferenceRequestError)
    expect(classifyReferenceError(read)).toBe("unauthenticated")
    const write = await b.api.customers.create(sato, values("期限切れの後の登録"), op())
    expect(write).toMatchObject({ outcome: "rejected", reason: "unauthenticated", code: "session-expired" })
    expect(b.control.data().customers.length).toBe(before)
    expect(await b.api.auth.session()).toBeNull()
  })

  test("a request that still names the previous user is refused after another user signs in", async () => {
    const b = as("usr_sato")
    // 別のタブで、別の利用者がログインした
    b.control.signInAs("usr_tanaka")
    const write = await b.api.customers.create(sato, values("古い画面からの登録"), op())
    expect(write).toMatchObject({ outcome: "rejected", reason: "unauthenticated", code: "session-user-mismatch" })
    expect(classifyReferenceError(await errorOf(b.api.customers.list(sato, defaultCustomerListQuery)))).toBe("unauthenticated")
    // 現在の利用者の要求は処理する
    expect((await b.api.customers.list(tanaka, defaultCustomerListQuery)).total).toBeGreaterThan(0)
  })

  test("sensitive operations need a recent password check; re-authentication keeps the session", async () => {
    const b = as("usr_sato")
    const token = b.control.session()!.token
    b.clock.advance(RECENT_AUTH_WINDOW_MS + 1)
    expect(await b.api.auth.changePassword({ userId: "usr_sato", newPassword: "changed-pass-2026" }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "reauthentication-required" })
    expect(await b.api.auth.reauthenticate({ userId: "usr_sato", password: "wrong" })).toEqual({ status: "invalid-credentials" })
    expect((await b.api.auth.reauthenticate({ userId: "usr_sato", password: DEMO_PASSWORD })).status).toBe("confirmed")
    expect(b.control.session()!.token).toBe(token)
    expect((await b.api.auth.changePassword({ userId: "usr_sato", newPassword: "changed-pass-2026" }, op())).outcome).toBe("succeeded")
    // 変更した本人に、セキュリティの通知が届く（無効にできない通知）
    const feed = await b.api.notifications.list(sato)
    expect(feed.items[0]).toMatchObject({ type: "security", title: "パスワードを変更しました", read: false })
  })
})

// ------------------------------------------------------------------ 認可とスコープ
test.describe("authorization and scope", () => {
  test("grants name the scope, the role, the plan features and the authorization revision", async () => {
    const b = as("usr_sato")
    const hq = await b.api.access.get(sato)
    expect(hq).toMatchObject({ scope: referenceScopeKey(sato), roleName: "所有者", isOwner: true, revision: 1 })
    expect(hq.scope).toBe("usr_sato@ws_hq")
    expect(hq.features).toContain("custom-roles")
    // 同じ利用者でも、組織ごとにロールと機能が異なる
    const kyushu = await b.api.access.get(satoKyushu)
    expect(kyushu).toMatchObject({ scope: "usr_sato@ws_kyushu", roleName: "閲覧者", isOwner: false })
    expect(kyushu.permissions).not.toContain("customers.edit")
    expect(kyushu.features).not.toContain("custom-roles")
  })

  test("the service refuses operations the role does not allow, whatever the screen shows", async () => {
    const b = as("usr_tanaka")
    const created = await b.api.customers.create(tanaka, values("閲覧者の登録"), op())
    expect(created).toMatchObject({ outcome: "rejected", reason: "forbidden", code: "missing-permission" })
    expect(classifyReferenceError(await errorOf(b.api.customers.export(tanaka, { ids: ["cus_0001"] })))).toBe("forbidden")
    // 閲覧の権限と、管理の権限は別：メンバーの閲覧はできるが、招待はできない
    expect((await b.api.members.impact(tanaka, "mem_0001")).isLastOwner).toBe(true)
    expect((await b.api.members.invite(tanaka, { email: "x@example.com", roleId: "rol_hq_member" }, op())).outcome).toBe("rejected")
  })

  test("a user cannot use an organization they do not belong to, and its existence is not revealed", async () => {
    const b = as("usr_tanaka")
    const foreign = { userId: "usr_tanaka", workspaceId: WORKSPACE_KYUSHU }
    const missing = { userId: "usr_tanaka", workspaceId: "ws_does_not_exist" }
    const a = (await errorOf(b.api.customers.list(foreign, defaultCustomerListQuery))) as ReferenceRequestError
    const c = (await errorOf(b.api.customers.list(missing, defaultCustomerListQuery))) as ReferenceRequestError
    expect([a.code, a.message, a.rule]).toEqual([c.code, c.message, c.rule])
    expect(a.code).toBe("forbidden")
    expect(classifyReferenceError(await errorOf(b.api.access.get(foreign)))).toBe("forbidden")
  })

  test("records of another organization are not found: lists, details, updates and aggregates never mix", async () => {
    const b = as("usr_sato")
    const kyushuCustomer = b.control.data().customers.find((c) => c.workspaceId === WORKSPACE_KYUSHU)!
    const hqCustomer = b.control.data().customers.find((c) => c.workspaceId === WORKSPACE_HQ && !c.restricted)!
    // 本社営業部のスコープで、九州支店の ID を指定する
    expect(await b.api.customers.get(sato, kyushuCustomer.id)).toBeNull()
    expect(await b.api.customers.update(sato, { id: kyushuCustomer.id, expectedVersion: kyushuCustomer.version, patch: { note: "x" } }, op())).toMatchObject({ outcome: "rejected", reason: "not-found" })
    expect(await b.api.contracts.create(sato, { customerId: kyushuCustomer.id, planId: "light", extraSeats: 0, term: "monthly", startDate: "2026-11-25" }, op())).toMatchObject({ outcome: "rejected", reason: "not-found" })
    expect(b.control.data().customers.find((c) => c.id === kyushuCustomer.id)!.note).toBe("")
    expect((await b.api.customers.states(sato, [kyushuCustomer.id, hqCustomer.id]))[kyushuCustomer.id]).toBeNull()
    // 一覧は、その組織の顧客だけ
    const all = { ...defaultCustomerListQuery, filters: { ...defaultCustomerListQuery.filters, status: "all" as const }, page: { index: 0, size: 200 } }
    const hqIds = (await b.api.customers.matchingIds(sato, all)).ids
    const kyushuIds = (await b.api.customers.matchingIds(satoKyushu, all)).ids
    expect(hqIds.filter((id) => kyushuIds.includes(id))).toEqual([])
    const data = b.control.data()
    expect(hqIds.every((id) => data.customers.find((c) => c.id === id)!.workspaceId === WORKSPACE_HQ)).toBe(true)
    expect(kyushuIds.every((id) => data.customers.find((c) => c.id === id)!.workspaceId === WORKSPACE_KYUSHU)).toBe(true)
    // 集計も、その組織の契約だけ
    const hqValues = await mrr(b, sato)
    const kyushuValues = await mrr(b, satoKyushu)
    expect(hqValues.mrr).not.toBe(kyushuValues.mrr)
    const detail = await b.api.analytics.details(satoKyushu, { metric: "mrr", range: november, page: { index: 0, size: 200 } })
    expect(detail.rows.every((r) => kyushuIds.includes(r.customerId))).toBe(true)
  })

  test("restricted customers are left out for users without the permission, in lists, details and drill-down rows", async () => {
    const b = as("usr_takahashi")
    const restricted = b.control.data().customers.filter((c) => c.workspaceId === WORKSPACE_HQ && c.restricted)
    expect(restricted.length).toBeGreaterThan(0)
    const target = restricted.find((c) => b.control.data().contracts.some((k) => k.customerId === c.id && k.endDate === null))!
    expect(await b.api.customers.get(takahashi, target.id)).toBeNull()
    expect((await b.api.customers.list(takahashi, { ...defaultCustomerListQuery, search: target.name })).total).toBe(0)
    // 名前の重複の確認は「使えない」とだけ返す（ほかの項目を返さない）
    expect(await b.api.customers.checkName(takahashi, { name: target.name })).toEqual({ available: false })
    const mine = await b.api.analytics.details(takahashi, { metric: "mrr", range: november, page: { index: 0, size: 200 }, search: target.name })
    expect(mine.rows).toEqual([])
    expect(mine.hiddenCount).toBeGreaterThan(0)
    // 集計値には含まれる（集計値の公開の範囲は、製品の方針）
    b.control.signInAs("usr_sato")
    const owner = await b.api.analytics.details(sato, { metric: "mrr", range: november, page: { index: 0, size: 200 }, search: target.name })
    expect(owner.rows.map((r) => r.customerId)).toContain(target.id)
    expect(owner.hiddenCount).toBe(0)
    expect(owner.value).toBe(mine.value)
    // 件数を返さない方針：閲覧できない明細の有無にかかわらず null
    b.control.setHiddenCountPolicy("hide")
    expect((await b.api.analytics.details(sato, { metric: "mrr", range: november })).hiddenCount).toBeNull()
  })

  test("an authorization change bumps the revision, takes effect on the next request and notifies the member", async () => {
    const b = as("usr_takahashi")
    const events: string[] = []
    b.subscribe((e) => events.push(e.type === "access" ? `access:${e.revision}` : e.type))
    expect((await b.api.customers.create(takahashi, values("権限の変更の前"), op())).outcome).toBe("succeeded")
    // ほかの管理者が、高橋のロールを閲覧者に変えた
    b.control.setMemberRole(WORKSPACE_HQ, "usr_takahashi", "rol_hq_viewer")
    expect(events).toContain("access:2")
    expect((await b.api.access.get(takahashi)).revision).toBe(2)
    expect(await b.api.customers.create(takahashi, values("権限の変更の後"), op())).toMatchObject({ outcome: "rejected", reason: "forbidden" })
    // データの版と認可の版は別：認可の変更の前後で、顧客の版は変わらない
    expect(b.control.data().customers.find((c) => c.name === "権限の変更の前")!.version).toBe(1)
    // 無効化されたメンバーは、組織を利用できない
    b.control.setMemberStatus(WORKSPACE_HQ, "usr_takahashi", "deactivated")
    expect(classifyReferenceError(await errorOf(b.api.customers.list(takahashi, defaultCustomerListQuery)))).toBe("forbidden")
  })

  test("a held request is judged by the authorization at the time the server executes it", async () => {
    const b = as("usr_takahashi")
    b.control.hold("customers.create", "before-execute")
    const pending = b.api.customers.create(takahashi, values("保留中に権限を失った登録"), op())
    b.control.setMemberRole(WORKSPACE_HQ, "usr_takahashi", "rol_hq_viewer")
    await b.control.release()
    expect(await pending).toMatchObject({ outcome: "rejected", reason: "forbidden" })
    expect(b.control.data().customers.some((c) => c.name === "保留中に権限を失った登録")).toBe(false)
  })
})

// ------------------------------------------------------------------ 操作の結果と集計の整合
test.describe("operations and aggregates stay consistent", () => {
  test("registering a customer does not change MRR; registering a contract does, everywhere", async () => {
    const b = as("usr_sato")
    const before = await mrr(b, sato)
    const created = unwrap(await b.api.customers.create(sato, values("株式会社検品テスト", { ownerId: "usr_takahashi" }), op()))
    expect(created).toMatchObject({ standing: "none", mrr: 0, activeContracts: 0, version: 1, source: "manual" })
    // 顧客の登録だけでは、MRR、契約企業数、契約数は変わらない
    expect(await mrr(b, sato)).toEqual(before)
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "検品テスト" })).rows.map((r) => r.id)).toEqual([created.id])

    const contract = unwrap(await b.api.contracts.create(sato, { customerId: created.id, planId: "standard", extraSeats: 2, term: "annual", startDate: "2026-11-25", expectedCustomerVersion: 1 }, op()))
    expect(contract).toMatchObject({ state: "active", fee: 79_800 + 2 * 8_000 })
    const after = await mrr(b, sato)
    expect(after.mrr).toBe(before.mrr! + contract.fee)
    expect(after["active-customers"]).toBe(before["active-customers"]! + 1)
    expect(after["active-contracts"]).toBe(before["active-contracts"]! + 1)
    // 一覧、詳細、明細、内訳が、同じ値を示す
    const row = (await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "検品テスト" })).rows[0]
    expect(row).toMatchObject({ standing: "active", mrr: contract.fee, activeContracts: 1, planIds: ["standard"] })
    const detail = await b.api.customers.get(sato, created.id)
    expect(detail!.contracts!.map((k) => k.id)).toEqual([contract.id])
    const rows = await b.api.analytics.details(sato, { metric: "new-contracts", range: { from: "2026-11-25", to: "2026-11-25" }, search: "検品テスト" })
    expect(rows.rows.map((r) => r.contractId)).toEqual([contract.id])
    const bridge = (await b.api.analytics.bridge(sato, { range: { from: "2026-11-25", to: "2026-11-25" } })).bridge
    expect(bridge.start! + bridge.added + bridge.transferIn + bridge.expansion - bridge.contraction - bridge.churn - bridge.transferOut).toBe(bridge.end)
    expect(bridge.end).toBe(after.mrr)
    const byPlan = await b.api.analytics.breakdown(sato, { metric: "mrr", dimension: "plan", range: november })
    expect(byPlan.rows.reduce((n, r) => n + (r.value ?? 0), 0)).toBe(after.mrr)
    expect(byPlan.total).toBe(after.mrr)
    // 九州支店の値は変わらない
    b.control.signInAs("usr_watanabe")
    expect(await mrr(b, watanabe)).toEqual(await mrr(as("usr_watanabe"), watanabe))
  })

  test("cancelling one of two contracts churns the contract but not the customer", async () => {
    const b = as("usr_sato")
    const data = b.control.data()
    const two = data.customers.find((c) => c.workspaceId === WORKSPACE_HQ && !c.restricted && data.contracts.filter((k) => k.customerId === c.id && k.endDate === null).length === 2)!
    const [first, second] = data.contracts.filter((k) => k.customerId === two.id && k.endDate === null)
    const day = { from: "2026-11-25", to: "2026-11-25" }
    const churn = async () => (await b.api.analytics.values(sato, { metrics: ["churned-contracts", "churned-customers", "active-customers"], range: day })).values
    const before = await churn()
    unwrap(await b.api.contracts.cancel(sato, { id: first.id, expectedVersion: first.version, endDate: "2026-11-25", reason: "検品" }, op()))
    const one = await churn()
    expect(one["churned-contracts"]).toBe(before["churned-contracts"]! + 1)
    expect(one["churned-customers"]).toBe(before["churned-customers"])
    expect(one["active-customers"]).toBe(before["active-customers"])
    unwrap(await b.api.contracts.cancel(sato, { id: second.id, expectedVersion: second.version, endDate: "2026-11-25", reason: "検品" }, op()))
    const both = await churn()
    expect(both["churned-contracts"]).toBe(before["churned-contracts"]! + 2)
    expect(both["churned-customers"]).toBe(before["churned-customers"]! + 1)
    expect(both["active-customers"]).toBe(before["active-customers"]! - 1)
    // 顧客の記録は残る（契約の状態だけが変わる）
    expect((await b.api.customers.get(sato, two.id))!.customer).toMatchObject({ status: "active", standing: "ended", mrr: 0 })
    // 解約済みの契約は、もう一度解約できない
    expect(await b.api.contracts.cancel(sato, { id: first.id, expectedVersion: first.version, endDate: "2026-11-25", reason: "" }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "contract-ended" })
  })

  test("the server computes the fee and validates the contract input at registration", async () => {
    const b = as("usr_sato")
    const c = unwrap(await b.api.customers.create(sato, values("株式会社検証の入力"), op()))
    const base = { customerId: c.id, planId: "light" as const, extraSeats: 0, term: "monthly" as const, startDate: "2026-11-25" }
    expect(await b.api.contracts.create(sato, { ...base, extraSeats: 99 }, op())).toMatchObject({ outcome: "rejected", reason: "invalid", fieldErrors: { extraSeats: expect.any(String) } })
    expect(await b.api.contracts.create(sato, { ...base, startDate: "2030-01-01" }, op())).toMatchObject({ outcome: "rejected", reason: "invalid", fieldErrors: { startDate: expect.any(String) } })
    expect(await b.api.contracts.create(sato, { ...base, expectedCustomerVersion: 7 }, op())).toMatchObject({ outcome: "rejected", reason: "conflict" })
    unwrap(await b.api.customers.archive(sato, { id: c.id, expectedVersion: 1 }, op()))
    expect(await b.api.contracts.create(sato, base, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "customer-archived" })
    expect(b.control.data().contracts.some((k) => k.customerId === c.id)).toBe(false)
  })

  test("a customer with contract records cannot be deleted; an empty one can, and archiving keeps aggregates", async () => {
    const b = as("usr_sato")
    const data = b.control.data()
    const withContract = data.customers.find((c) => c.workspaceId === WORKSPACE_HQ && !c.restricted && data.contracts.some((k) => k.customerId === c.id && k.endDate === null))!
    const impact = await b.api.customers.deletionImpact(sato, withContract.id)
    expect(impact).toMatchObject({ canDelete: false, canArchive: true })
    expect(impact.activeContracts).toBeGreaterThan(0)
    expect(await b.api.customers.delete(sato, { id: withContract.id, expectedVersion: withContract.version }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "has-contracts" })
    const before = await mrr(b, sato)
    unwrap(await b.api.customers.archive(sato, { id: withContract.id, expectedVersion: withContract.version }, op()))
    expect(await mrr(b, sato)).toEqual(before)
    // アーカイブ済みは、既定の一覧に出ない
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: withContract.name })).total).toBe(0)
    const empty = unwrap(await b.api.customers.create(sato, values("株式会社削除できる顧客"), op()))
    expect(unwrap(await b.api.customers.delete(sato, { id: empty.id, expectedVersion: 1 }, op()))).toEqual({ id: empty.id })
    expect(await b.api.customers.get(sato, empty.id)).toBeNull()
  })

  test("activity keeps the values of the time; later renames do not rewrite it", async () => {
    const b = as("usr_sato")
    const c = unwrap(await b.api.customers.create(sato, values("株式会社むかしの名前"), op()))
    b.clock.advance(60_000)
    const renamed = unwrap(await b.api.customers.update(sato, { id: c.id, expectedVersion: 1, patch: { name: "株式会社いまの名前", ownerId: "usr_takahashi" } }, op()))
    expect(renamed.version).toBe(2)
    const activity = await b.api.customers.activity(sato, c.id)
    expect(activity.items.map((e) => [e.type, e.target?.label, e.actorName])).toEqual([
      ["customer.updated", "株式会社いまの名前", "佐藤 花子"],
      ["customer.created", "株式会社むかしの名前", "佐藤 花子"],
    ])
    expect(activity.items[0].changes).toEqual([
      { field: "name", label: "会社名", before: "株式会社むかしの名前", after: "株式会社いまの名前" },
      { field: "ownerId", label: "担当者", before: null, after: "高橋 健" },
    ])
    expect(activity.items[0].at - activity.items[1].at).toBe(60_000)
    // 値が変わらない保存は、版も履歴も変えない
    const same = unwrap(await b.api.customers.update(sato, { id: c.id, expectedVersion: 2, patch: { name: "株式会社いまの名前" } }, op()))
    expect(same.version).toBe(2)
    expect((await b.api.customers.activity(sato, c.id)).items.length).toBe(2)
  })

  test("analytics responses carry the applied conditions, time zone, calendar settings and versions", async () => {
    const b = as("usr_sato")
    const filters = { regions: ["kanto" as const], plans: [], terms: [], ownerIds: [] }
    const r = await b.api.analytics.values(sato, { metrics: ["mrr"], range: november, filters })
    expect(r.meta).toEqual({
      workspaceId: WORKSPACE_HQ,
      timeZone: "Asia/Tokyo",
      weekStartsOn: 1,
      fiscalYearStartMonth: 4,
      dataStart: "2023-01-01",
      today: "2026-11-25",
      asOf: b.clock.now(),
      fetchedAt: b.clock.now(),
      range: november,
      filters,
      dataVersion: 1,
      authzRevision: 1,
    })
    // 集計の文脈から、Registry の PeriodContext を作れる
    const context = toPeriodContext(await b.api.analytics.context(sato))
    expect(toDateString(context.today)).toBe("2026-11-25")
    expect(context).toMatchObject({ timeZone: "Asia/Tokyo", weekStartsOn: 1, fiscalYearStartMonth: 4, asOf: b.clock.now() })
    // 不正な条件と期間は、黙って別の条件にせず、拒否する
    expect(classifyReferenceError(await errorOf(b.api.analytics.values(sato, { metrics: ["mrr"], range: { from: "2026-11-25", to: "2026-11-01" } })))).toBe("invalid")
    expect(classifyReferenceError(await errorOf(b.api.analytics.values(sato, { metrics: ["mrr"], range: november, filters: { ...filters, regions: ["mars" as never] } })))).toBe("invalid")
    // 未来を含む期間は、欠損（0 ではない）
    expect((await b.api.analytics.values(sato, { metrics: ["revenue", "mrr"], range: { from: "2026-11-01", to: "2026-11-30" } })).values).toEqual({ revenue: null, mrr: null })
    // 目標：設定のない期間は null
    expect((await b.api.analytics.targets(sato, { metric: "revenue", periods: ["2026-11", "2031-01"] })).targets).toEqual({ "2026-11": expect.any(Number), "2031-01": null })
  })

  test("advancing the clock to the next day moves today; settings changes move the aggregation context", async () => {
    const b = as("usr_sato")
    b.clock.advance(14 * 3_600_000)
    // 日本時間の 11 月 26 日 0:00。セッションは 8 時間で切れるため、ログインし直す
    b.control.signInAs("usr_sato")
    expect((await b.api.analytics.context(sato)).today).toBe("2026-11-26")
    expect((await b.api.analytics.values(sato, { metrics: ["mrr"], range: { from: "2026-11-26", to: "2026-11-26" } })).values.mrr).not.toBeNull()
    const org = await b.api.settings.getOrganization(sato)
    unwrap(await b.api.settings.updateOrganization(sato, { expectedVersion: org.version, values: { ...org.basics, fiscalYearStartMonth: 1, weekStartsOn: 0, timeZone: "America/New_York" } }, op()))
    const context = await b.api.analytics.context(sato)
    expect(context).toMatchObject({ fiscalYearStartMonth: 1, weekStartsOn: 0, timeZone: "America/New_York", today: "2026-11-25" })
  })

  test("business throughput and job counts are separate figures", async () => {
    const b = as("usr_sato")
    const before = await b.api.analytics.operations(sato)
    expect(before.dailyTarget).toBe(12)
    expect(before.summary.businessHoursElapsed).toBeCloseTo(1 / 9, 5)
    expect(before.jobs).toMatchObject({ running: 1, queued: 1, unknown: 1, partial: 1, succeeded: 1 })
    // 申込を 1 件処理する：業務の実績が 1 増え、ジョブの件数は変わらない
    const pending = (await b.api.applications.list(sato, { statuses: ["received", "in-review"] })).rows
    expect(pending.length).toBe(before.summary.pending)
    unwrap(await b.api.applications.decide(sato, { id: pending[0].id, expectedVersion: pending[0].version, decision: "approved" }, op()))
    const after = await b.api.analytics.operations(sato)
    expect(after.summary.processed).toBe(before.summary.processed + 1)
    expect(after.summary.pending).toBe(before.summary.pending - 1)
    expect(after.jobs).toEqual(before.jobs)
    expect(await b.api.applications.decide(sato, { id: pending[0].id, expectedVersion: pending[0].version + 1, decision: "rejected" }, op())).toMatchObject({ outcome: "rejected", code: "already-processed" })
    // 目標を設定していない組織：目標は欠損（0 ではない）
    b.control.signInAs("usr_watanabe")
    expect((await b.api.analytics.operations(watanabe)).dailyTarget).toBeNull()
    b.control.setTarget(WORKSPACE_KYUSHU, "applications-processed-daily", "daily", 0)
    expect((await b.api.analytics.operations(watanabe)).dailyTarget).toBe(0)
  })
})

// ------------------------------------------------------------------ 競合、結果不明、冪等な再送信
test.describe("conflicts, unknown results and idempotent retries", () => {
  test("a stale version is refused as a conflict and returns the current record", async () => {
    const b = as("usr_sato")
    const c = unwrap(await b.api.customers.create(sato, values("株式会社競合の検品"), op()))
    // ほかの利用者が変更した
    b.control.updateCustomer(c.id, { note: "ほかの利用者のメモ" })
    const result = await b.api.customers.update(sato, { id: c.id, expectedVersion: 1, patch: { note: "自分のメモ" } }, op())
    expect(result).toMatchObject({ outcome: "rejected", reason: "conflict", code: "version-mismatch", current: { note: "ほかの利用者のメモ", version: 2 } })
    expect(b.control.data().customers.find((x) => x.id === c.id)!.note).toBe("ほかの利用者のメモ")
    // フォームの hook の結果：入力を残す拒否（invalid の formError）。設定の hook の分類：conflict
    expect(toFormSaveResult(result)).toEqual({ status: "invalid", formError: expect.stringContaining("ほかの場所で変更") })
    expect(classifySaveError(await errorOf(Promise.resolve(result).then(unwrap)))).toBe("conflict")
    // 最新の版で保存し直すと、成功する
    expect(unwrap(await b.api.customers.update(sato, { id: c.id, expectedVersion: 2, patch: { note: "自分のメモ" } }, op()))).toMatchObject({ note: "自分のメモ", version: 3 })
  })

  test("a lost response is unknown, not a failure: the status query tells whether it was processed", async () => {
    const b = as("usr_sato")
    // 処理された後で、応答が届かなかった
    b.control.failNext("customers.create", "network-after")
    const first = op()
    const lost = await errorOf(b.api.customers.create(sato, values("株式会社応答が届かない"), first))
    expect(lost).toBeInstanceOf(ReferenceNetworkError)
    expect(classifyReferenceError(lost)).toBe("unknown")
    expect(isDefiniteFailure(lost)).toBe(false)
    expect(classifySaveError(lost)).toBe("unknown")
    const status = await b.api.operations.status(sato, first.operationId)
    expect(status).toMatchObject({ state: "applied", kind: "customers.create", result: { outcome: "succeeded", value: { name: "株式会社応答が届かない" } } })
    expect(b.control.data().customers.filter((c) => c.name === "株式会社応答が届かない").length).toBe(1)

    // 要求がサーバーに届かなかった：同じ例外だが、処理されていない
    b.control.failNext("customers.create", "network-before")
    const second = op()
    const dropped = await errorOf(b.api.customers.create(sato, values("株式会社要求が届かない"), second))
    expect(classifyReferenceError(dropped)).toBe("unknown")
    expect(await b.api.operations.status(sato, second.operationId)).toEqual({ state: "not-found" })
    expect(b.control.data().customers.some((c) => c.name === "株式会社要求が届かない")).toBe(false)
    expect(b.control.requests("customers.create").map((r) => [r.executed, r.failure])).toEqual([[true, "network-after"], [false, "network-before"]])
  })

  test("resending the same operation is not processed twice; a different request with the same ID is refused", async () => {
    const b = as("usr_sato")
    const id = op()
    b.control.failNext("customers.create", "network-after")
    await errorOf(b.api.customers.create(sato, values("株式会社再送信"), id))
    const again = await b.api.customers.create(sato, values("株式会社再送信"), id)
    expect(again).toMatchObject({ outcome: "succeeded", replayed: true, value: { name: "株式会社再送信" } })
    expect(b.control.data().customers.filter((c) => c.name === "株式会社再送信").length).toBe(1)
    expect(b.control.data().events.filter((e) => e.operationId === id.operationId).length).toBe(1)
    // 同じ ID を、別の内容の要求に使った場合は、処理せずに拒否する（前の結果を、別の要求の結果として返さない）
    const reused = await b.api.customers.create(sato, values("株式会社別の内容"), id)
    expect(reused).toMatchObject({ outcome: "rejected", reason: "invalid", code: "operation-id-reused" })
    expect(b.control.data().customers.some((c) => c.name === "株式会社別の内容")).toBe(false)
    expect(await b.api.operations.status(sato, id.operationId)).toMatchObject({ state: "applied" })
    // 拒否された要求は副作用がないため、同じ ID でも、直した内容で処理し直せる
    const retry = op()
    expect((await b.api.customers.create(sato, values(""), retry)).outcome).toBe("rejected")
    expect(await b.api.operations.status(sato, retry.operationId)).toMatchObject({ state: "rejected" })
    expect((await b.api.customers.create(sato, values("株式会社直した内容"), retry)).outcome).toBe("succeeded")
  })

  test("the status query needs the current session, scope and permission", async () => {
    const b = as("usr_takahashi")
    const id = op()
    unwrap(await b.api.customers.create(takahashi, values("株式会社照会の検品"), id))
    // ほかの組織のスコープ、ほかの利用者からは見つからない
    b.control.signInAs("usr_sato")
    expect(await b.api.operations.status(sato, id.operationId)).toEqual({ state: "not-found" })
    expect(await b.api.operations.status(satoKyushu, id.operationId)).toEqual({ state: "not-found" })
    // 権限を失った後は、結果を照会できない
    b.control.signInAs("usr_takahashi")
    b.control.setMemberRole(WORKSPACE_HQ, "usr_takahashi", "rol_hq_viewer")
    expect(classifyReferenceError(await errorOf(b.api.operations.status(takahashi, id.operationId)))).toBe("forbidden")
    b.control.expireSession()
    expect(classifyReferenceError(await errorOf(b.api.operations.status(takahashi, id.operationId)))).toBe("unauthenticated")
  })

  test("held responses ignore abort and return the data of the time they were executed", async () => {
    const b = as("usr_sato")
    const c = unwrap(await b.api.customers.create(sato, values("株式会社保留の検品"), op()))
    b.control.hold("customers.get")
    const controller = new AbortController()
    const old = b.api.customers.get(sato, c.id, { signal: controller.signal })
    controller.abort()
    b.control.unhold("customers.get")
    unwrap(await b.api.customers.update(sato, { id: c.id, expectedVersion: 1, patch: { note: "後から変更" } }, op()))
    expect(b.control.held()).toEqual([expect.objectContaining({ kind: "customers.get", key: c.id, stage: "before-respond" })])
    expect(await b.control.release({ kind: "customers.get" })).toBe(1)
    // 中止を無視して届いた応答は、実行した時点（変更の前）の内容
    expect((await old)!.customer).toMatchObject({ note: "", version: 1 })
    expect(b.control.requests("customers.get")[0]).toMatchObject({ aborted: true, executed: true })
    // 保留していない要求は、中止すると AbortError になる（サーバーでの処理は取り消されない）
    b.control.latency.default = 60_000
    const second = new AbortController()
    const write = b.api.customers.update(sato, { id: c.id, expectedVersion: 2, patch: { note: "中止した保存" } }, { ...op(), signal: second.signal })
    second.abort()
    expect(classifyReferenceError(await errorOf(write))).toBe("aborted")
    expect(b.control.data().customers.find((x) => x.id === c.id)!.note).toBe("中止した保存")
  })

  test("requests held before execution are processed in release order: the older one loses the version check", async () => {
    const b = as("usr_sato")
    const c = unwrap(await b.api.customers.create(sato, values("株式会社順序の検品"), op()))
    b.control.hold("customers.update", "before-execute")
    const first = b.api.customers.update(sato, { id: c.id, expectedVersion: 1, patch: { note: "先に送った保存" } }, op())
    const second = b.api.customers.update(sato, { id: c.id, expectedVersion: 1, patch: { note: "後に送った保存" } }, op())
    const [a, z] = b.control.held()
    // 後に送った要求が、先にサーバーで処理された
    await b.control.release({ seq: z.seq })
    await b.control.release({ seq: a.seq })
    expect(await second).toMatchObject({ outcome: "succeeded", value: { note: "後に送った保存", version: 2 } })
    expect(await first).toMatchObject({ outcome: "rejected", reason: "conflict" })
    expect(b.control.data().customers.find((x) => x.id === c.id)!.note).toBe("後に送った保存")
  })

  test("injected rejections, outages and offline are told apart", async () => {
    const b = as("usr_sato")
    for (const [mode, reason] of [["rejected", "failed"], ["conflict", "conflict"], ["forbidden", "forbidden"], ["invalid", "invalid"]] as const) {
      b.control.failNext("customers.create", mode)
      expect(await b.api.customers.create(sato, values(`株式会社${mode}`), op())).toMatchObject({ outcome: "rejected", reason })
      expect(b.control.data().customers.some((c) => c.name === `株式会社${mode}`)).toBe(false)
    }
    // 部分的な障害：分析だけが応答しない。顧客の一覧は使える
    b.control.setServiceHealth("analytics", "outage")
    expect(classifyReferenceError(await errorOf(mrr(b, sato)))).toBe("unavailable")
    expect((await b.api.customers.list(sato, defaultCustomerListQuery)).total).toBeGreaterThan(0)
    expect((await b.api.system.status()).components).toMatchObject({ analytics: "outage", customers: "operational" })
    b.control.setServiceHealth("analytics", "operational")
    expect((await mrr(b, sato)).mrr).toBeGreaterThan(0)
    // 応答しなかった変更の要求は、処理されたかを利用者の側から確かめられない失敗として扱う
    b.control.setServiceHealth("customers", "maintenance")
    const outage = (await errorOf(b.api.customers.create(sato, values("株式会社障害中"), op()))) as ReferenceRequestError
    expect([outage.status, outage.outcome, isDefiniteFailure(outage), classifySaveError(outage)]).toEqual([503, "unknown", false, "unknown"])
    // 検品用の記録では、処理していないことがわかる
    expect(b.control.requests("customers.create").at(-1)).toMatchObject({ executed: false, settled: true })
    b.control.setServiceHealth("customers", "operational")
    // オフライン：要求は届かず、疎通の確認も失敗する。復旧しても、送らなかった更新は送り直されない
    b.control.setConnection(false)
    expect(await errorOf(b.api.system.probe())).toBeInstanceOf(ReferenceNetworkError)
    expect(await errorOf(b.api.customers.create(sato, values("株式会社オフライン"), op()))).toBeInstanceOf(ReferenceNetworkError)
    b.control.setConnection(true)
    await b.api.system.probe()
    expect(b.control.data().customers.some((c) => c.name === "株式会社オフライン" || c.name === "株式会社障害中")).toBe(false)
  })

  test("bulk operations return a result per target; unknown targets are checked, not retried", async () => {
    const b = as("usr_sato")
    const ids = (await b.api.customers.list(sato, { ...defaultCustomerListQuery, page: { index: 0, size: 5 } })).rows.map((r) => r.id)
    b.control.customers.setItemOutcome(ids[1], "failed")
    b.control.customers.setItemOutcome(ids[2], "unknown")
    const result = await b.api.customers.bulk(sato, { ids: [...ids, "cus_9999"], action: { type: "archive" } }, op())
    if (result.outcome !== "batch") throw new Error(result.outcome)
    expect(result.summary).toBe("unknown")
    expect(result.items.map((i) => i.outcome)).toEqual(["succeeded", "failed", "unknown", "succeeded", "succeeded", "failed"])
    expect(result.items[5]).toMatchObject({ reason: "not-found", retryable: false })
    expect(toBulkItemResults(result)[1]).toEqual({ id: ids[1], outcome: "failed", message: expect.any(String), retryable: true })
    // 結果が不明の対象は、現在の状態を照会して確かめる（この例では、サーバーで処理されていた）
    const states = await b.api.customers.states(sato, ids)
    expect(ids.map((id) => states[id]?.status)).toEqual(["archived", "active", "archived", "archived", "archived"])
    // 失敗した対象だけを再実行する。成功済みの対象は、もう一度処理されない（履歴が増えない）
    const eventsBefore = b.control.data().events.length
    const retry = await b.api.customers.bulk(sato, { ids: [ids[1]], action: { type: "archive" } }, op())
    expect(retry).toMatchObject({ outcome: "batch", summary: "succeeded" })
    expect(b.control.data().events.length).toBe(eventsBefore + 1)
    // 要求の全体の拒否は、確定した失敗の例外にする
    b.control.signInAs("usr_tanaka")
    const refused = await b.api.customers.bulk(tanaka, { ids, action: { type: "restore" } }, op())
    expect(() => toBulkItemResults(refused)).toThrow(BulkRequestError)
  })
})

// ------------------------------------------------------------------ 取り込みとジョブ
test.describe("imports and jobs", () => {
  const rows = [
    { row: 2, values: { name: "株式会社取り込みA", region: "関東", email: "a@example.com", ownerEmail: "ken.takahashi@example.com" } },
    { row: 3, values: { name: "株式会社取り込みB", region: "近畿" } },
    { row: 4, values: { name: "株式会社取り込みC", email: "c＠example" } },
    { row: 5, values: { name: "", region: "関東" } },
    { row: 6, values: { name: "株式会社取り込みA" } },
    { row: 7, values: { name: "株式会社取り込みD", region: "火星" } },
    { row: 8, values: { name: "株式会社取り込みE", ownerEmail: "sakura.watanabe@example.com" } },
    { row: 9, values: { name: "株式会社取り込みF", phone: "03-5550-0001" } },
  ]
  const options = { duplicates: "skip" as const, mode: "partial" as const, fileName: "test.csv" }

  test("validation reports errors and warnings per row and field without registering anything", async () => {
    const b = as("usr_sato")
    const existing = b.control.data().customers.find((c) => c.workspaceId === WORKSPACE_HQ && !c.restricted)!
    const before = b.control.data().customers.length
    const v = await b.api.imports.validate(sato, { rows: [...rows, { row: 10, values: { name: existing.name } }] })
    expect(v.counts).toEqual({ valid: 3, review: 1, error: 5 })
    expect(v.rows.map((r) => [r.row, r.state, r.issues.map((i) => `${i.field}:${i.code}`)])).toEqual([
      [2, "valid", []],
      [3, "valid", []],
      [4, "error", ["email:format"]],
      [5, "error", ["name:required"]],
      [6, "error", ["name:duplicate-in-file"]],
      [7, "error", ["region:unknown-value"]],
      // ほかの組織のメンバーは、担当者にできない
      [8, "error", ["ownerEmail:unknown-reference"]],
      [9, "valid", []],
      [10, "review", ["name:duplicate-name"]],
    ])
    expect(v.rows[8].duplicateOf).toBe(existing.id)
    expect(b.control.data().customers.length).toBe(before)
  })

  test("the sample CSV matches the fixture: columns map by stable keys, and rows validate as documented", async () => {
    const b = as("usr_sato")
    // サンプルは、引用符と、値の中の区切りを含まない。行と列に分けるだけで読める
    const [headers, ...lines] = sampleImportCsv.split("\n").map((line) => line.split(","))
    const columns = createImportColumns(headers, lines)
    const { mapping, ambiguous } = autoMapColumns(columns, importFields)
    // 同じ見出しの列（「メモ」が 2 つ）は、自動では対応付けない（利用者が選ぶ）。列は、位置から作った識別子で区別する
    expect(mapping).toEqual({ "col-0": "name", "col-1": "region", "col-2": "contactName", "col-3": "email", "col-4": "phone", "col-5": "ownerEmail", "col-6": null, "col-7": null })
    expect(ambiguous).toEqual(["col-6", "col-7"])
    const rows: ImportRowInput[] = lines.map((cells, i) => ({
      row: i + 2,
      values: Object.fromEntries(columns.flatMap((c) => (mapping[c.key] ? [[mapping[c.key] as ImportFieldId, cells[c.index] ?? ""]] : []))),
    }))
    // 先頭の 0 を保つ（電話番号を数値として読まない）
    expect(rows[0].values.phone).toBe("01632-960101")
    const v = await b.api.imports.validate(sato, { rows })
    expect(v.rows.map((r) => [r.row, r.state, r.issues.map((i) => `${i.field}:${i.code}`)])).toEqual([
      [2, "valid", []],
      [3, "valid", []],
      [4, "valid", []],
      [5, "valid", []],
      [6, "review", ["name:duplicate-name"]],
      [7, "error", ["email:format"]],
      [8, "valid", []],
      [9, "error", ["name:required"]],
      [10, "error", ["name:duplicate-in-file"]],
    ])
    // 6 行目は、種付きの顧客「株式会社青葉商事」と同じ会社名
    expect(b.control.data().customers.find((c) => c.id === v.rows[4].duplicateOf)).toMatchObject({ name: "株式会社青葉商事", workspaceId: WORKSPACE_HQ })
  })

  test("the job progresses with the mock clock; successful rows appear in the list, not in MRR, and a notification is created once", async () => {
    const b = as("usr_sato")
    const before = await mrr(b, sato)
    const target = rows.filter((r) => [2, 3, 4, 9].includes(r.row))
    const started = unwrap(await b.api.imports.start(sato, { rows: target, options }, op()))
    expect(started).toMatchObject({ state: "queued", total: 4, done: 0 })
    // 時計を進めるまで、何も登録されない
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "取り込み" })).total).toBe(0)
    b.clock.advance(JOB_STEP_MS)
    const detail = (await b.api.imports.get(sato, started.id))!
    expect(detail.job).toMatchObject({ state: "partial", done: 4, succeeded: 3, failed: 1 })
    expect(detail.result).toEqual({ created: 3, updated: 0, skipped: 0, failed: 1, unknown: 0, total: 4 })
    expect(detail.rows!.map((r) => [r.row, r.outcome])).toEqual([[2, "created"], [3, "created"], [4, "failed"], [9, "created"]])
    // Registry の照合：件数と行ごとの結果が、処理の対象と一致する
    const reconciled = reconcileImportResult({ total: 4, rows: [2, 3, 4, 9] }, { ...detail.result, rows: detail.rows })
    expect(reconciled.integrity.complete).toBe(true)
    expect(importOutcome(reconciled.result, reconciled.integrity)).toBe("partial")
    expect(toJobSnapshot(detail.job)).toEqual({ id: started.id, revision: detail.job.revision, state: "partial", progress: { done: 4, total: 4 }, counts: { succeeded: 3, failed: 1, total: 4 } })
    // 一覧に反映される。担当者と、先頭が 0 の電話番号も保たれる
    const list = await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "取り込み", sort: { key: "name", desc: false } })
    expect(list.rows.map((r) => [r.name, r.source, r.ownerName, r.phone, r.standing])).toEqual([
      ["株式会社取り込みA", "import", "高橋 健", "", "none"],
      ["株式会社取り込みB", "import", null, "", "none"],
      ["株式会社取り込みF", "import", null, "03-5550-0001", "none"],
    ])
    // 契約は登録しない：MRR は変わらない
    expect(await mrr(b, sato)).toEqual(before)
    // 開始した利用者に、処理の完了の通知が 1 件だけ届く。対象は、そのジョブ
    const feed = await b.api.notifications.list(sato)
    expect(feed.items.filter((n) => n.target?.kind === "job" && n.target.id === started.id)).toEqual([expect.objectContaining({ type: "job", title: "顧客の取り込みが一部失敗しました（成功 3 件、失敗 1 件）", read: false })])
    b.clock.advance(60_000)
    expect((await b.api.notifications.list(sato)).items.filter((n) => n.target?.kind === "job" && n.target.id === started.id).length).toBe(1)
    // Getting Started の作業は、実際の結果から完了になる
    expect((await b.api.onboarding.checklist(sato)).tasks.find((t) => t.id === "import-customers")).toMatchObject({ done: true, available: true })
  })

  test("duplicates are skipped by default; overwrite updates only the fields that have a value", async () => {
    const b = as("usr_sato")
    const c = unwrap(await b.api.customers.create(sato, values("株式会社上書きの検品", { phone: "03-5550-9999", email: "old@example.com", note: "元のメモ" }), op()))
    const input = [{ row: 2, values: { name: "株式会社上書きの検品", email: "new@example.com", phone: "", note: "" } }]
    const skipped = unwrap(await b.api.imports.start(sato, { rows: input, options }, op()))
    b.clock.advance(JOB_STEP_MS)
    expect((await b.api.imports.get(sato, skipped.id))!.rows).toEqual([{ row: 2, outcome: "skipped", reason: expect.any(String), customerId: c.id }])
    expect((await b.api.customers.get(sato, c.id))!.customer.email).toBe("old@example.com")
    const overwritten = unwrap(await b.api.imports.start(sato, { rows: input, options: { ...options, duplicates: "overwrite" } }, op()))
    b.clock.advance(JOB_STEP_MS)
    expect((await b.api.imports.get(sato, overwritten.id))!.rows).toEqual([{ row: 2, outcome: "updated", customerId: c.id }])
    // 空欄の項目は、既存の値を保つ
    expect((await b.api.customers.get(sato, c.id))!.customer).toMatchObject({ email: "new@example.com", phone: "03-5550-9999", note: "元のメモ", version: 2 })
  })

  test("atomic mode registers nothing when one row fails", async () => {
    const b = as("usr_sato")
    const target = rows.filter((r) => [2, 3, 4].includes(r.row))
    const job = unwrap(await b.api.imports.start(sato, { rows: target, options: { ...options, mode: "atomic" } }, op()))
    b.clock.advance(JOB_STEP_MS)
    const detail = (await b.api.imports.get(sato, job.id))!
    expect(detail.job).toMatchObject({ state: "failed", succeeded: 0, failed: 3 })
    expect(detail.mode).toBe("atomic")
    // 4 行目のエラー（ファイルを直す必要がある）のために止まった 2、3 行目も、再試行できない（一部の行だけを登録させない）
    expect(detail.rows!.map((r) => [r.row, r.outcome, r.retryable])).toEqual([[2, "failed", false], [3, "failed", false], [4, "failed", false]])
    expect(detail.retryableRows).toBe(0)
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "取り込み" })).total).toBe(0)
    // サーバーも、再処理を受け付けない
    expect(await b.api.imports.retryFailed(sato, { jobId: job.id }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "not-retryable" })
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "取り込み" })).total).toBe(0)
  })

  test("atomic mode: a job stopped only by a transient reason is retried as a whole, with the same mode, as a job named 再処理", async () => {
    const b = as("usr_sato")
    const target = rows.filter((r) => [2, 3, 9].includes(r.row))
    // 3 行目だけが、ほかの処理との重なり（一時的な理由）で登録できない
    b.control.imports.rowOutcomes.set(3, "failed")
    const job = unwrap(await b.api.imports.start(sato, { rows: target, options: { ...options, mode: "atomic" } }, op()))
    b.clock.advance(JOB_STEP_MS)
    const detail = (await b.api.imports.get(sato, job.id))!
    expect(detail.job).toMatchObject({ state: "failed", succeeded: 0, failed: 3 })
    expect(detail.mode).toBe("atomic")
    expect(detail.rows!.map((r) => [r.row, r.outcome, r.retryable])).toEqual([[2, "failed", true], [3, "failed", true], [9, "failed", true]])
    expect(detail.retryableRows).toBe(3)
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "取り込み" })).total).toBe(0)
    const retry = unwrap(await b.api.imports.retryFailed(sato, { jobId: job.id }, op()))
    expect(retry).toMatchObject({ title: `${detail.job.title}の再処理`, total: 3 })
    b.clock.advance(JOB_STEP_MS)
    const retried = (await b.api.imports.get(sato, retry.id))!
    expect(retried.mode).toBe("atomic")
    expect(retried.job).toMatchObject({ state: "succeeded", succeeded: 3, failed: 0 })
    expect(retried.rows!.map((r) => [r.row, r.outcome])).toEqual([[2, "created"], [3, "created"], [9, "created"]])
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "取り込み" })).total).toBe(3)
    // 元のジョブの行は、もう再試行できない（同じ行を二重に登録しない）
    expect((await b.api.imports.get(sato, job.id))!.retryableRows).toBe(0)
    expect(await b.api.imports.retryFailed(sato, { jobId: job.id }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "not-retryable" })
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "取り込み" })).total).toBe(3)
  })

  test("the result inquiry returns the mode; a missing retryable value means not retryable, and an atomic job with any non-retryable failure is refused", async () => {
    const b = as("usr_sato")
    const started = unwrap(await b.api.imports.start(sato, { rows: rows.filter((r) => r.row === 2), options }, op()))
    b.clock.advance(JOB_STEP_MS)
    expect((await b.api.imports.get(sato, started.id))!.mode).toBe("partial")
    expect((await b.api.imports.get(sato, "job_0001"))!.mode).toBe("partial")
    // 入力が残っていない取り込み（種付きの成功したジョブ）は、方式を返さない
    expect((await b.api.imports.get(sato, "job_0002"))!.mode).toBeNull()

    // 模擬の API が今は作らない記録（以前の版の記録：retryable の値がない行、atomic で行ごとに異なる値）を、検品だけが作る
    const seeded = b.control.data().jobs.find((j) => j.id === "job_0001")!
    const before = b.control.data().customers.length
    delete seeded.rows!.find((r) => r.row === 11)!.retryable
    const legacy = (await b.api.imports.get(sato, "job_0001"))!
    expect(legacy.rows!.filter((r) => r.outcome === "failed").map((r) => [r.row, r.retryable])).toEqual([[10, false], [11, undefined]])
    expect(legacy.retryableRows).toBe(0)
    expect(await b.api.imports.retryFailed(sato, { jobId: "job_0001" }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "not-retryable" })
    // atomic：再試行できない失敗が 1 行でもある場合は、再試行できる行があっても、一部の行だけを再処理しない
    seeded.rows!.find((r) => r.row === 11)!.retryable = true
    b.control.data().importInputs.job_0001.options.mode = "atomic"
    expect((await b.api.imports.get(sato, "job_0001"))!).toMatchObject({ mode: "atomic", retryableRows: 1 })
    expect(await b.api.imports.retryFailed(sato, { jobId: "job_0001" }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "atomic-partial-retry" })
    expect(b.control.data().customers.length).toBe(before)
    expect(b.control.data().jobs.filter((j) => j.title.endsWith("の再処理"))).toEqual([])
  })

  test("parseCsv is provided from the entry of the shared foundation, as the same function the Forms & Workflows preview uses", () => {
    expect(parseCsv).toBe(formsWorkflowsParseCsv)
    // 既存の規則：BOM と空の行を除く。引用符の中の , と "" を扱う。1 行目は見出し
    expect(parseCsv('\uFEFF会社名,メモ\r\n\r\n"株式会社A, 本社","""至急"""\n株式会社B,\n')).toEqual({
      headers: ["会社名", "メモ"],
      rows: [
        ["株式会社A, 本社", '"至急"'],
        ["株式会社B", ""],
      ],
    })
    expect(parseCsv("")).toEqual({ headers: [], rows: [] })
  })

  test("failed rows can be retried once from the retained input; succeeded and unknown rows are not processed again", async () => {
    const b = as("usr_sato")
    const target = rows.filter((r) => [2, 3, 9].includes(r.row))
    b.control.imports.rowOutcomes.set(3, "failed")
    b.control.imports.rowOutcomes.set(9, "unknown")
    const job = unwrap(await b.api.imports.start(sato, { rows: target, options }, op()))
    b.clock.advance(JOB_STEP_MS)
    const detail = (await b.api.imports.get(sato, job.id))!
    // 結果が不明の行を含むジョブは、成功として示さない
    expect(detail.job.state).toBe("unknown")
    expect(detail.rows!.map((r) => [r.row, r.outcome])).toEqual([[2, "created"], [3, "failed"], [9, "unknown"]])
    expect(detail.retryableRows).toBe(1)
    const reconciled = reconcileImportResult({ total: 3, rows: [2, 3, 9] }, { ...detail.result, rows: detail.rows })
    expect(importOutcome(reconciled.result, reconciled.integrity)).toBe("unknown")
    // 結果が不明の行は、サーバーでは登録されていた（一覧で確かめられる）。再試行の対象にはならない
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "取り込みF" })).total).toBe(1)
    const retry = unwrap(await b.api.imports.retryFailed(sato, { jobId: job.id }, op()))
    expect(retry.total).toBe(1)
    b.clock.advance(JOB_STEP_MS)
    expect((await b.api.imports.get(sato, retry.id))!.rows).toEqual([expect.objectContaining({ row: 3, outcome: "created" })])
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "取り込み" })).total).toBe(3)
    // 同じ行を、もう一度再試行できない
    expect(await b.api.imports.retryFailed(sato, { jobId: job.id }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "not-retryable" })
    // 種付きの「一部失敗」の取り込みも、再試行できる行だけを処理する
    const seeded = unwrap(await b.api.imports.retryFailed(sato, { jobId: "job_0001" }, op()))
    expect(seeded).toMatchObject({ title: "顧客の取り込み（customers-2026-11.csv）の再処理", total: 1 })
  })

  test("a cancel request is not a confirmed stop; processed rows stay", async () => {
    const b = as("usr_sato")
    const many = Array.from({ length: 12 }, (_, i) => ({ row: i + 2, values: { name: `株式会社キャンセル${i + 1}` } }))
    const job = unwrap(await b.api.imports.start(sato, { rows: many, options }, op()))
    b.clock.advance(JOB_STEP_MS)
    expect((await b.api.imports.get(sato, job.id))!.job).toMatchObject({ state: "running", done: 5 })
    expect((await b.api.imports.get(sato, job.id))!.result).toBeNull()
    const requested = unwrap(await b.api.jobs.cancel(sato, { jobId: job.id }, op()))
    expect(requested.state).toBe("cancel-requested")
    // 要求を受け付けただけで、まだ停止していない
    expect((await b.api.jobs.get(sato, job.id))!.state).toBe("cancel-requested")
    b.clock.advance(JOB_STEP_MS)
    const stopped = (await b.api.imports.get(sato, job.id))!
    expect(stopped.job).toMatchObject({ state: "cancelled", done: 5, total: 12 })
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "キャンセル" })).total).toBe(5)
    expect(await b.api.jobs.cancel(sato, { jobId: job.id }, op())).toMatchObject({ outcome: "rejected", code: "job-not-active" })
    // キャンセルできるのは、利用者が始めた取り込みだけ。始めた本人か、所有者が要求できる
    expect(await b.api.jobs.cancel(sato, { jobId: "job_0003" }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "job-not-cancellable" })
    const mine = unwrap(await b.api.imports.start(sato, { rows: [{ row: 2, values: { name: "株式会社ほかの人のジョブ" } }], options }, op()))
    b.control.signInAs("usr_takahashi")
    expect(await b.api.jobs.cancel(takahashi, { jobId: mine.id }, op())).toMatchObject({ outcome: "rejected", reason: "forbidden", code: "not-job-owner" })
    expect((await b.api.jobs.get(takahashi, mine.id))!.state).toBe("queued")
  })

  test("incomplete result responses are detected instead of being shown as success", async () => {
    const b = as("usr_sato")
    const job = unwrap(await b.api.imports.start(sato, { rows: rows.filter((r) => [2, 3].includes(r.row)), options }, op()))
    b.clock.advance(JOB_STEP_MS)
    b.control.imports.responseMode = "incomplete"
    const detail = (await b.api.imports.get(sato, job.id))!
    expect(detail.result).toEqual({ created: 2, total: 2 })
    expect(detail.rows).toBeNull()
    // 返さなかった件数を 0 とみなさない（Registry の照合で、結果が不明になる）
    const reconciled = reconcileImportResult({ total: 2 }, detail.result)
    expect(importOutcome(reconciled.result, reconciled.integrity)).toBe("unknown")
  })

  test("seeded jobs run with the clock; an unknown job stays unknown until it is checked", async () => {
    const b = as("usr_sato")
    const list = await b.api.jobs.list(sato)
    expect(list.jobs.map((j) => [j.id, j.kind, j.state])).toEqual([
      ["job_0004", "report", "queued"],
      ["job_0003", "billing-run", "running"],
      ["job_0005", "billing-run", "unknown"],
      ["job_0002", "import", "succeeded"],
      ["job_0001", "import", "partial"],
    ])
    b.clock.advance(JOB_STEP_MS)
    expect((await b.api.jobs.get(sato, "job_0003"))!).toMatchObject({ state: "running", done: 200 })
    expect((await b.api.jobs.get(sato, "job_0004"))!).toMatchObject({ state: "succeeded", done: 1 })
    b.clock.advance(JOB_STEP_MS * 5)
    expect((await b.api.jobs.get(sato, "job_0003"))!).toMatchObject({ state: "succeeded", done: 400 })
    // 結果が不明のジョブは、時間が経っても成功にも失敗にもならない
    expect((await b.api.jobs.get(sato, "job_0005"))!.state).toBe("unknown")
    b.control.setJobState("job_0005", "succeeded")
    expect((await b.api.jobs.get(sato, "job_0005"))!).toMatchObject({ state: "succeeded", done: 380 })
    // ほかの組織のジョブは見つからない
    expect(await b.api.jobs.get(sato, "job_0006")).toBeNull()
    expect(await b.api.imports.get(sato, "job_0006")).toBeNull()
  })
})

// ------------------------------------------------------------------ 通知と業務イベント
test.describe("notifications come from business events", () => {
  test("a successful operation notifies the owner once; a failed one creates no event and no notification", async () => {
    const b = as("usr_sato")
    const events = () => b.control.data().events.length
    const count = () => b.control.data().notifications.length
    const [e0, n0] = [events(), count()]
    // 失敗した登録：イベントも通知も作らない
    expect((await b.api.customers.create(sato, values("", { ownerId: "usr_takahashi" }), op())).outcome).toBe("rejected")
    b.control.failNext("customers.create", "network-before")
    await errorOf(b.api.customers.create(sato, values("株式会社届かない登録", { ownerId: "usr_takahashi" }), op()))
    expect([events(), count()]).toEqual([e0, n0])
    // 成功した登録：担当者に 1 件
    const id = op()
    const c = unwrap(await b.api.customers.create(sato, values("株式会社通知の検品", { ownerId: "usr_takahashi" }), id))
    expect([events(), count()]).toEqual([e0 + 1, n0 + 1])
    // 再送信しても、通知は増えない
    await b.api.customers.create(sato, values("株式会社通知の検品", { ownerId: "usr_takahashi" }), id)
    expect(count()).toBe(n0 + 1)
    // 自分が担当者の場合は、自分に通知しない
    unwrap(await b.api.customers.create(sato, values("株式会社自分が担当", { ownerId: "usr_sato" }), op()))
    expect(count()).toBe(n0 + 1)
    b.control.signInAs("usr_takahashi")
    const feed = await b.api.notifications.list(takahashi)
    expect(feed.items[0]).toMatchObject({ title: "株式会社通知の検品の担当者に設定されました", type: "business", read: false, target: { kind: "customer", id: c.id } })
    // 通知は、宛先の利用者と組織のものだけを返す
    expect(feed.items.every((n) => n.userId === "usr_takahashi" && n.workspaceId === WORKSPACE_HQ)).toBe(true)
  })

  test("read state is per user and separate from the business state; mark-all respects the cursor", async () => {
    const b = as("usr_sato")
    const feed = await b.api.notifications.list(sato)
    const unread = feed.items.filter((n) => !n.read)
    expect(feed.unreadCount).toBe(unread.length)
    expect(unread.length).toBeGreaterThan(1)
    // ほかの利用者の通知の ID を指定しても、更新されない
    const others = b.control.data().notifications.find((n) => n.userId === "usr_tanaka")!
    const update = await b.api.notifications.setRead(sato, { ids: [unread[0].id, others.id], read: true })
    expect(update).toEqual({ updated: [unread[0].id], count: 1, until: null, scope: "usr_sato@ws_hq" })
    expect(b.control.data().notifications.find((n) => n.id === others.id)!.read).toBe(others.read)
    // 一括既読の後に届いた通知は、既読にならない
    const until = feed.asOf!
    const late = b.control.pushNotification({ workspaceId: WORKSPACE_HQ, userId: "usr_sato", title: "後から届いた通知" })!
    const all = await b.api.notifications.markAllRead(sato, { until })
    expect(all).toMatchObject({ count: unread.length - 1, until, scope: "usr_sato@ws_hq" })
    const after = await b.api.notifications.list(sato)
    expect(after.unreadCount).toBe(1)
    expect(after.items.find((n) => !n.read)!.id).toBe(late)
    // 通知の既読は、対象の業務の状態を変えない（取り込みの失敗は、既読にしても失敗のまま）
    expect((await b.api.jobs.get(sato, "job_0001"))!.state).toBe("partial")
  })

  test("subscriptions deliver only to the subscribed user and organization, and stop when the session changes", async () => {
    const b = as("usr_sato")
    const received: string[] = []
    const stop = b.api.notifications.subscribe(sato, (n) => received.push(n.title))
    b.control.pushNotification({ workspaceId: WORKSPACE_HQ, userId: "usr_sato", title: "本社の通知" })
    b.control.pushNotification({ workspaceId: WORKSPACE_KYUSHU, userId: "usr_sato", title: "九州の通知" })
    b.control.pushNotification({ workspaceId: WORKSPACE_HQ, userId: "usr_tanaka", title: "田中の通知" })
    expect(received).toEqual(["本社の通知"])
    // 別の利用者がログインした後は、前の購読に届けない
    b.control.signInAs("usr_tanaka")
    b.control.pushNotification({ workspaceId: WORKSPACE_HQ, userId: "usr_sato", title: "切り替えの後の通知" })
    expect(received).toEqual(["本社の通知"])
    stop()
    // ログインしていない場合は、購読できない
    b.control.expireSession()
    expect(() => b.api.notifications.subscribe(sato, () => undefined)).toThrow()
  })

  test("a notification stays when its target is deleted; opening the target reports not found", async () => {
    const b = as("usr_sato")
    const c = unwrap(await b.api.customers.create(sato, values("株式会社削除される対象", { ownerId: "usr_takahashi" }), op()))
    b.control.deleteCustomer(c.id)
    b.control.signInAs("usr_takahashi")
    const n = (await b.api.notifications.list(takahashi)).items[0]
    expect(n.target).toEqual({ kind: "customer", id: c.id, label: "株式会社削除される対象" })
    expect(await b.api.customers.get(takahashi, c.id)).toBeNull()
  })

  test("notification settings resolve mandatory, enforced, personal, organization and product values", async () => {
    const b = as("usr_sato")
    const s = await b.api.settings.getNotifications(sato)
    const state = (key: string) => s.channels.find((c) => c.key === key)!
    // 無効にできない通知（製品）と、組織のポリシーによる強制
    expect(state("security.in-app")).toMatchObject({ enforced: true, enforcedBy: "product", effective: true })
    expect(state("security.email")).toMatchObject({ enforced: true, enforcedBy: "organization", effective: true })
    // 個人の値、組織の標準、製品の既定
    expect(state("business.push")).toMatchObject({ user: true, productDefault: false, effective: true, version: 2 })
    expect(state("job.email")).toMatchObject({ user: undefined, organizationDefault: true, productDefault: false, effective: true, version: 0 })
    expect(state("system.email")).toMatchObject({ user: undefined, organizationDefault: undefined, effective: false })
    expect(await b.api.settings.setNotificationChannel(sato, { key: "security.in-app", value: false }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "mandatory-notification" })
    expect(await b.api.settings.setNotificationChannel(sato, { key: "security.email", value: false }, op())).toMatchObject({ outcome: "rejected", code: "enforced-by-organization" })
    // アプリ内の処理の完了の通知を無効にすると、通知センターに届かなくなる
    unwrap(await b.api.settings.setNotificationChannel(sato, { key: "job.in-app", value: false, ifMatch: 0 }, op()))
    const before = (await b.api.notifications.list(sato)).items.length
    const job = unwrap(await b.api.imports.start(sato, { rows: [{ row: 2, values: { name: "株式会社通知なしの取り込み" } }], options: { duplicates: "skip", mode: "partial", fileName: "x.csv" } }, op()))
    b.clock.advance(JOB_STEP_MS)
    expect((await b.api.imports.get(sato, job.id))!.job.state).toBe("succeeded")
    expect((await b.api.notifications.list(sato)).items.length).toBe(before)
    // 個人の値を消すと、組織の標準か製品の既定に戻る
    expect(unwrap(await b.api.settings.setNotificationChannel(sato, { key: "job.in-app", value: null, ifMatch: 1 }, op()))).toMatchObject({ user: undefined, effective: true, version: 2 })
  })
})

// ------------------------------------------------------------------ 設定の保存
test.describe("settings", () => {
  test("instant settings check the version: a late older request cannot overwrite a newer value", async () => {
    const b = as("usr_sato")
    const prefs = await b.api.settings.getPreferences({ userId: "usr_sato" })
    expect(prefs.versions.density).toBe(1)
    b.control.hold("settings.preferences.set", "before-execute")
    const older = b.api.settings.setPreference({ userId: "usr_sato", key: "density", value: "compact", ifMatch: 1 }, op())
    const newer = b.api.settings.setPreference({ userId: "usr_sato", key: "density", value: "standard", ifMatch: 1 }, op())
    const [first, second] = b.control.held()
    b.control.unhold("settings.preferences.set")
    await b.control.release({ seq: second.seq })
    await b.control.release({ seq: first.seq })
    expect(await newer).toMatchObject({ outcome: "succeeded", value: { key: "density", value: "standard", version: 2 } })
    const late = await older
    expect(late).toMatchObject({ outcome: "rejected", reason: "conflict", current: { value: "standard", version: 2 } })
    expect(classifySaveError(await errorOf(Promise.resolve(late).then(unwrap)))).toBe("conflict")
    expect((await b.api.settings.getPreferences({ userId: "usr_sato" })).values.density).toBe("standard")
    // 値の範囲の外は拒否する。ほかの利用者の設定は変えられない
    expect(await b.api.settings.setPreference({ userId: "usr_sato", key: "density", value: "huge" as never }, op())).toMatchObject({ outcome: "rejected", reason: "invalid" })
    expect(await b.api.settings.setPreference({ userId: "usr_tanaka", key: "density", value: "standard" }, op())).toMatchObject({ outcome: "rejected", reason: "unauthenticated" })
  })

  test("several settings saved together can partly fail; unknown items are checked, not resent", async () => {
    const b = as("usr_sato")
    b.control.settings.setKeyOutcome("business.email", "failed")
    b.control.settings.setKeyOutcome("job.push", "unknown")
    const result = await b.api.settings.setNotificationChannels(sato, {
      changes: [
        { key: "business.email", value: false },
        { key: "job.push", value: true },
        { key: "product.email", value: true },
        { key: "security.in-app", value: false },
      ],
    }, op())
    if (result.outcome !== "batch") throw new Error(result.outcome)
    expect(result.summary).toBe("unknown")
    expect(result.items.map((i) => [i.id, i.outcome, i.code ?? i.reason ?? null])).toEqual([
      ["business.email", "failed", "failed"],
      ["job.push", "unknown", null],
      ["product.email", "succeeded", null],
      ["security.in-app", "failed", "mandatory-notification"],
    ])
    const s = await b.api.settings.getNotifications(sato)
    expect(s.channels.find((c) => c.key === "product.email")).toMatchObject({ user: true, effective: true, version: 1 })
    expect(s.channels.find((c) => c.key === "business.email")).toMatchObject({ user: undefined, version: 0 })
  })

  test("organization settings separate view and edit permissions and record what changed", async () => {
    const b = as("usr_takahashi")
    const org = await b.api.settings.getOrganization(takahashi)
    expect(org.basics.name).toBe("本社営業部")
    expect(await b.api.settings.updateOrganization(takahashi, { expectedVersion: org.version, values: { ...org.basics, name: "変更" } }, op())).toMatchObject({ outcome: "rejected", reason: "forbidden" })
    expect(await b.api.settings.setPolicy(takahashi, { key: "requireMfa", value: true, ifMatch: 1 }, op())).toMatchObject({ outcome: "rejected", reason: "forbidden" })
    // 閲覧者は、組織の設定を閲覧できない
    b.control.signInAs("usr_tanaka")
    expect(classifyReferenceError(await errorOf(b.api.settings.getOrganization(tanaka)))).toBe("forbidden")
    b.control.signInAs("usr_sato")
    expect(await b.api.settings.updateOrganization(sato, { expectedVersion: org.version, values: { ...org.basics, name: " ", businessHours: { start: "18:00", end: "09:00" } } }, op())).toMatchObject({ outcome: "rejected", reason: "invalid", fieldErrors: { name: expect.any(String), businessHours: expect.any(String) } })
    const saved = unwrap(await b.api.settings.updateOrganization(sato, { expectedVersion: org.version, values: { ...org.basics, name: "本社営業本部" } }, op()))
    expect(saved).toMatchObject({ version: org.version + 1, basics: { name: "本社営業本部" } })
    expect(await b.api.settings.updateOrganization(sato, { expectedVersion: org.version, values: org.basics }, op())).toMatchObject({ outcome: "rejected", reason: "conflict" })
    // 組織の強制を外すと、個人の設定で無効にできる
    unwrap(await b.api.settings.setPolicy(sato, { key: "enforceSecurityEmail", value: false, ifMatch: 1 }, op()))
    expect(unwrap(await b.api.settings.setNotificationChannel(sato, { key: "security.email", value: false }, op()))).toMatchObject({ enforced: undefined, effective: false })
    expect(b.control.data().events.filter((e) => e.type === "settings.organization.updated").map((e) => e.summary)).toEqual(["組織の名前を変更", "セキュリティのメールの必須を変更"])
  })

  test("profile is saved explicitly with a version; personal and organization settings are separate units", async () => {
    const b = as("usr_sato")
    const profile = await b.api.settings.getProfile({ userId: "usr_sato" })
    expect(profile).toEqual({ userId: "usr_sato", name: "佐藤 花子", email: "hanako.sato@example.com", version: 1 })
    expect(await b.api.settings.updateProfile({ userId: "usr_sato", expectedVersion: 1, values: { name: "" } }, op())).toMatchObject({ outcome: "rejected", reason: "invalid", fieldErrors: { name: expect.any(String) } })
    const id = op()
    expect(unwrap(await b.api.settings.updateProfile({ userId: "usr_sato", expectedVersion: 1, values: { name: "佐藤 華子" } }, id))).toMatchObject({ name: "佐藤 華子", version: 2 })
    // 組織に属さない要求も、結果を照会できる
    expect(await b.api.operations.status({ userId: "usr_sato" }, id.operationId)).toMatchObject({ state: "applied", kind: "settings.profile.update" })
    // プロフィールの保存は、個人の表示の設定と組織の設定の版を変えない
    expect((await b.api.settings.getPreferences({ userId: "usr_sato" })).versions).toEqual({ language: 1, density: 1, startPage: 1 })
    expect((await b.api.settings.getOrganization(sato)).version).toBe(1)
    // 変更した氏名は、顧客の担当者の表示にも反映される（同じデータを参照する）
    const owned = (await b.api.customers.list(sato, { ...defaultCustomerListQuery, filters: { ...defaultCustomerListQuery.filters, ownerIds: ["usr_sato"] } })).rows[0]
    expect(owned.ownerName).toBe("佐藤 華子")
  })
})

// ------------------------------------------------------------------ メンバーとロール
test.describe("members and roles", () => {
  test("the member list shows members and open invitations with their real states", async () => {
    const b = as("usr_sato")
    const list = await b.api.members.list(sato, { search: "", roleIds: [], statuses: [], sort: null, page: { index: 0, size: 50 } })
    expect(list.rows.map((r) => (r.kind === "member" ? `${r.name}:${r.roleName}:${r.status}` : `${r.email}:${r.roleName}:${r.status}`))).toEqual([
      "佐藤 花子:所有者:active",
      "鈴木 一郎:管理者:active",
      "高橋 健:メンバー:active",
      "田中 美咲:閲覧者:active",
      "伊藤 大輔:営業リーダー:active",
      "小林 直樹:メンバー:deactivated",
      "yuki.kato@example.com:メンバー:invited",
      "ren.yoshida@example.com:閲覧者:expired",
    ])
    expect(list.rows[0]).toMatchObject({ isSelf: true, isOwner: true })
    // ほかの組織のメンバーは含まれない
    expect(list.rows.some((r) => r.kind === "member" && r.userId === "usr_watanabe")).toBe(false)
  })

  test("invitations reject duplicates and are mock only", async () => {
    const b = as("usr_sato")
    expect(await b.api.members.invite(sato, { email: "ken.takahashi@example.com", roleId: "rol_hq_member" }, op())).toMatchObject({ outcome: "rejected", code: "duplicate-member" })
    expect(await b.api.members.invite(sato, { email: "Yuki.Kato@example.com", roleId: "rol_hq_member" }, op())).toMatchObject({ outcome: "rejected", code: "duplicate-invitation" })
    expect(await b.api.members.invite(sato, { email: "not-an-address", roleId: "rol_hq_member" }, op())).toMatchObject({ outcome: "rejected", reason: "invalid" })
    // ほかの組織のロールは指定できない
    expect(await b.api.members.invite(sato, { email: "new@example.com", roleId: "rol_kyushu_member" }, op())).toMatchObject({ outcome: "rejected", reason: "not-found" })
    // 期限が切れた招待と同じメールアドレスは、招待し直せる
    const invited = unwrap(await b.api.members.invite(sato, { email: "ren.yoshida@example.com", roleId: "rol_hq_viewer" }, op()))
    expect(invited).toMatchObject({ kind: "invitation", status: "invited" })
    expect(b.control.outbox("ren.yoshida@example.com")).toEqual([expect.objectContaining({ kind: "invitation", token: expect.stringMatching(/^inv-[0-9a-f]{16}$/) })])
    // 取り消した招待は使えない
    unwrap(await b.api.members.revokeInvitation(sato, { id: invited.id, expectedVersion: invited.version }, op()))
    expect(await b.api.auth.invitation({ token: b.control.outbox("ren.yoshida@example.com")[0].token! })).toEqual({ status: "revoked" })
  })

  test("the service refuses self role changes, escalation, owner changes by non-owners and losing the last owner", async () => {
    const b = as("usr_suzuki")
    const suzuki = { userId: "usr_suzuki", workspaceId: WORKSPACE_HQ }
    const member = (userId: string) => b.control.data().members.find((m) => m.userId === userId && m.workspaceId === WORKSPACE_HQ)!
    // 自分のロールは変更できない
    expect(await b.api.members.changeRole(suzuki, { memberId: member("usr_suzuki").id, roleId: "rol_hq_owner", expectedVersion: 1 }, op())).toMatchObject({ outcome: "rejected", code: "self-role-change" })
    // 管理者（所有者ではない）は、所有者のロールを付与・解除できない
    expect(await b.api.members.changeRole(suzuki, { memberId: member("usr_takahashi").id, roleId: "rol_hq_owner", expectedVersion: 1 }, op())).toMatchObject({ outcome: "rejected", reason: "forbidden", code: "owner-required" })
    expect(await b.api.members.changeRole(suzuki, { memberId: member("usr_sato").id, roleId: "rol_hq_member", expectedVersion: 1 }, op())).toMatchObject({ outcome: "rejected", code: "last-owner" })
    expect(await b.api.members.deactivate(suzuki, { memberId: member("usr_sato").id, expectedVersion: 1 }, op())).toMatchObject({ outcome: "rejected", code: "last-owner" })
    expect(await b.api.members.remove(suzuki, { memberId: member("usr_sato").id, expectedVersion: 1 }, op())).toMatchObject({ outcome: "rejected", code: "last-owner" })
    // ほかの組織のメンバーは見つからない
    const foreign = b.control.data().members.find((m) => m.workspaceId === WORKSPACE_KYUSHU)!
    expect(await b.api.members.changeRole(suzuki, { memberId: foreign.id, roleId: "rol_hq_member", expectedVersion: 1 }, op())).toMatchObject({ outcome: "rejected", reason: "not-found" })
    // 営業リーダー（メンバーの管理の権限を与えた場合）は、自分が持たない権限を含むロールを付与できない
    b.control.setRolePermissions("rol_hq_lead", [...b.control.data().roles.find((r) => r.id === "rol_hq_lead")!.permissions, "members.manage"])
    b.control.signInAs("usr_ito")
    const ito = { userId: "usr_ito", workspaceId: WORKSPACE_HQ }
    expect(await b.api.members.changeRole(ito, { memberId: member("usr_tanaka").id, roleId: "rol_hq_admin", expectedVersion: 2 }, op())).toMatchObject({ outcome: "rejected", reason: "forbidden", code: "escalation" })
    expect(unwrap(await b.api.members.changeRole(ito, { memberId: member("usr_tanaka").id, roleId: "rol_hq_member", expectedVersion: 2 }, op()))).toMatchObject({ roleName: "メンバー", version: 3 })
    // 変更された本人に、セキュリティの通知が届く。組織の認可の版が進む
    b.control.signInAs("usr_tanaka")
    expect((await b.api.notifications.list(tanaka)).items[0]).toMatchObject({ type: "security", title: "あなたのロールがメンバーに変更されました" })
    expect((await b.api.access.get(tanaka)).revision).toBeGreaterThan(1)
    expect((await b.api.access.get(tanaka)).permissions).toContain("customers.create")
  })

  test("granting the owner role needs a recent password check; an owner can then be replaced", async () => {
    const b = as("usr_sato")
    const suzukiMember = b.control.data().members.find((m) => m.userId === "usr_suzuki" && m.workspaceId === WORKSPACE_HQ)!
    b.control.clearRecentAuthentication()
    expect(await b.api.members.changeRole(sato, { memberId: suzukiMember.id, roleId: "rol_hq_owner", expectedVersion: 1 }, op())).toMatchObject({ outcome: "rejected", code: "reauthentication-required" })
    await b.api.auth.reauthenticate({ userId: "usr_sato", password: DEMO_PASSWORD })
    expect(unwrap(await b.api.members.changeRole(sato, { memberId: suzukiMember.id, roleId: "rol_hq_owner", expectedVersion: 1 }, op()))).toMatchObject({ isOwner: true })
    // 所有者が 2 人になったため、鈴木は佐藤のロールを変更できる
    b.control.signInAs("usr_suzuki")
    const satoMember = b.control.data().members.find((m) => m.userId === "usr_sato" && m.workspaceId === WORKSPACE_HQ)!
    expect(unwrap(await b.api.members.changeRole({ userId: "usr_suzuki", workspaceId: WORKSPACE_HQ }, { memberId: satoMember.id, roleId: "rol_hq_admin", expectedVersion: 1 }, op()))).toMatchObject({ isOwner: false })
  })

  test("removing a member keeps the account and other memberships, and unassigns their customers", async () => {
    const b = as("usr_sato")
    const ito = b.control.data().members.find((m) => m.userId === "usr_ito" && m.workspaceId === WORKSPACE_HQ)!
    const impact = await b.api.members.impact(sato, ito.id)
    expect(impact.ownedCustomers).toBeGreaterThan(0)
    const removed = unwrap(await b.api.members.remove(sato, { memberId: ito.id, expectedVersion: ito.version }, op()))
    expect(removed.unassignedCustomers).toBe(impact.ownedCustomers)
    expect(b.control.data().customers.some((c) => c.workspaceId === WORKSPACE_HQ && c.ownerId === "usr_ito")).toBe(false)
    // アカウントと、九州支店の所属は残る
    expect(b.control.data().users.some((u) => u.id === "usr_ito")).toBe(true)
    b.control.signInAs("usr_ito")
    expect((await b.api.auth.session())!.memberships.map((m) => m.workspaceId)).toEqual([WORKSPACE_KYUSHU])
    expect(classifyReferenceError(await errorOf(b.api.customers.list({ userId: "usr_ito", workspaceId: WORKSPACE_HQ }, defaultCustomerListQuery)))).toBe("forbidden")
  })

  test("roles: system roles are read only, requirements are validated, and impact must still match when saving", async () => {
    const b = as("usr_sato")
    const list = (await b.api.roles.list(sato)).roles
    expect(list.map((r) => [r.name, r.kind, r.memberCount, r.pendingInvitations, r.isOwnRole])).toEqual([
      ["所有者", "system", 1, 0, true],
      ["管理者", "system", 1, 0, false],
      ["メンバー", "system", 2, 1, false],
      ["閲覧者", "system", 1, 0, false],
      ["営業リーダー", "custom", 1, 0, false],
    ])
    expect(await b.api.roles.update(sato, { roleId: "rol_hq_member", expectedVersion: 1, patch: { name: "変更" } }, op())).toMatchObject({ outcome: "rejected", code: "system-role" })
    // 閲覧なしで変更だけ、の組み合わせは保存できない
    expect(await b.api.roles.create(sato, { name: "不整合", description: "", permissions: ["customers.edit"] }, op())).toMatchObject({ outcome: "rejected", code: "missing-requirements" })
    expect(await b.api.roles.create(sato, { name: "営業リーダー", description: "", permissions: ["customers.view"] }, op())).toMatchObject({ outcome: "rejected", fieldErrors: { name: "同じ名前のロールがあります" } })
    const lead = list.find((r) => r.id === "rol_hq_lead")!
    const next = lead.permissions.filter((p) => p !== "customers.delete")
    const impact = await b.api.roles.impact(sato, { roleId: lead.id, permissions: next })
    expect(impact).toMatchObject({ memberCount: 1, memberNames: ["伊藤 大輔"], added: [], removed: ["customers.delete"], missingRequirements: [] })
    // 影響を確かめた後で、対象のメンバーが変わった（件数は同じ 1 人）
    b.control.setMemberRole(WORKSPACE_HQ, "usr_ito", "rol_hq_member")
    b.control.setMemberRole(WORKSPACE_HQ, "usr_takahashi", "rol_hq_lead")
    const stale = await b.api.roles.update(sato, { roleId: lead.id, expectedVersion: lead.version, expectedImpactKey: impact.impactKey, patch: { permissions: next } }, op())
    expect(stale).toMatchObject({ outcome: "rejected", reason: "conflict", code: "impact-changed", current: { memberCount: 1, memberNames: ["高橋 健"] } })
    const fresh = await b.api.roles.impact(sato, { roleId: lead.id, permissions: next })
    const revision = (await b.api.access.get(sato)).revision
    const saved = unwrap(await b.api.roles.update(sato, { roleId: lead.id, expectedVersion: lead.version, expectedImpactKey: fresh.impactKey, patch: { permissions: next } }, op()))
    expect(saved.permissions).not.toContain("customers.delete")
    expect((await b.api.access.get(sato)).revision).toBe(revision + 1)
    // 権限の変更は、対象のメンバーの次の要求から反映される
    b.control.signInAs("usr_takahashi")
    const c = b.control.data().customers.find((x) => x.workspaceId === WORKSPACE_HQ && !x.restricted)!
    expect(await b.api.customers.archive(takahashi, { id: c.id, expectedVersion: c.version }, op())).toMatchObject({ outcome: "rejected", reason: "forbidden" })
    expect((await b.api.notifications.list(takahashi)).items[0]).toMatchObject({ type: "security", title: "ロール「営業リーダー」の権限が変更されました" })
  })

  test("a role in use is deleted only with an explicit replacement; custom roles need the plan feature", async () => {
    const b = as("usr_sato")
    expect(await b.api.roles.delete(sato, { roleId: "rol_hq_lead", expectedVersion: 1 }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "role-in-use" })
    expect(await b.api.roles.delete(sato, { roleId: "rol_hq_member", expectedVersion: 1 }, op())).toMatchObject({ outcome: "rejected", code: "system-role" })
    const deleted = unwrap(await b.api.roles.delete(sato, { roleId: "rol_hq_lead", expectedVersion: 1, reassignTo: "rol_hq_member" }, op()))
    expect(deleted).toEqual({ id: "rol_hq_lead", reassignedMembers: 1 })
    expect(b.control.data().members.find((m) => m.userId === "usr_ito" && m.workspaceId === WORKSPACE_HQ)!.roleId).toBe("rol_hq_member")
    expect(await b.api.roles.get(sato, "rol_hq_lead")).toBeNull()
    // 九州支店の契約プランでは、ロールを作成できない（権限とは別の理由）
    b.control.signInAs("usr_watanabe")
    expect(await b.api.roles.create(watanabe, { name: "新しいロール", description: "", permissions: ["customers.view"] }, op())).toMatchObject({ outcome: "rejected", reason: "forbidden", code: "entitlement" })
  })
})

// ------------------------------------------------------------------ 初回のセットアップと初期化
test.describe("onboarding and reset", () => {
  test("a user without an organization creates one and starts from empty data", async () => {
    const b = as("usr_nakamura")
    expect((await b.api.auth.session())!).toMatchObject({ needsSetup: true, memberships: [] })
    expect(await b.api.onboarding.createWorkspace({ userId: "usr_nakamura", name: " " }, op())).toMatchObject({ outcome: "rejected", reason: "invalid", fieldErrors: { name: expect.any(String) } })
    const { workspaceId } = unwrap(await b.api.onboarding.createWorkspace({ userId: "usr_nakamura", name: "中村商会" }, op()))
    const scope = { userId: "usr_nakamura", workspaceId }
    expect((await b.api.auth.session())!).toMatchObject({ needsSetup: false, memberships: [expect.objectContaining({ workspaceId, roleName: "所有者" })] })
    expect((await b.api.access.get(scope)).isOwner).toBe(true)
    // 空の状態：顧客 0 件、MRR 0、目標なし、原価率の設定なし
    expect((await b.api.customers.list(scope, defaultCustomerListQuery)).total).toBe(0)
    const v = (await b.api.analytics.values(scope, { metrics: ["mrr", "active-customers", "customer-churn-rate", "gross-margin"], range: november })).values
    expect(v).toEqual({ mrr: 0, "active-customers": 0, "customer-churn-rate": null, "gross-margin": null })
    expect((await b.api.analytics.targets(scope, { metric: "revenue", periods: ["2026-11"] })).targets["2026-11"]).toBeNull()
    // Getting Started：実際の作業の結果で完了になる。表示の状態は、完了とは別に保存する
    const checklist = await b.api.onboarding.checklist(scope)
    expect(checklist.tasks.map((t) => [t.id, t.done, t.available])).toEqual([["first-customer", false, true], ["import-customers", false, true], ["first-contract", false, true], ["invite-members", false, true]])
    unwrap(await b.api.customers.create(scope, values("最初の顧客"), op()))
    unwrap(await b.api.onboarding.setChecklistVisibility(scope, { visibility: "collapsed" }, op()))
    expect(await b.api.onboarding.checklist(scope)).toMatchObject({ visibility: "collapsed", tasks: expect.arrayContaining([expect.objectContaining({ id: "first-customer", done: true })]) })
    // 閲覧者は、権限のない作業を求められない
    b.control.signInAs("usr_tanaka")
    expect((await b.api.onboarding.checklist(tanaka)).tasks.map((t) => t.available)).toEqual([false, false, false, false])
  })

  test("instances are independent; reset restores the seeded state, the clock and the session", async () => {
    const a = as("usr_sato")
    const b = as("usr_sato")
    const initial = a.control.snapshot()
    unwrap(await a.api.customers.create(sato, values("株式会社A だけの顧客"), op()))
    a.clock.advance(3_600_000)
    a.control.hold("customers.list")
    a.control.failAlways("customers.get", "unavailable")
    a.control.setServiceHealth("analytics", "outage")
    // もう 1 つのインスタンスには影響しない
    expect(b.control.snapshot()).toEqual(initial)
    expect(b.clock.now()).not.toBe(a.clock.now())
    const events: string[] = []
    a.subscribe((e) => events.push(e.type))
    a.control.reset()
    expect(events).toContain("reset")
    expect(a.control.snapshot()).toEqual(initial)
    expect(a.clock.now()).toBe(b.clock.now())
    expect(a.control.held()).toEqual([])
    expect(a.control.requests()).toEqual([])
    // 最初にログイン済みにした利用者に戻る。失敗と障害の設定は解除される
    expect((await a.api.auth.session())?.userId).toBe("usr_sato")
    expect((await a.api.customers.get(sato, "cus_0001"))).not.toBeNull()
    expect((await mrr(a, sato)).mrr).toBe((await mrr(b, sato)).mrr)
  })
})

// ------------------------------------------------------------------ 独立したレビューの指摘の、再発の防止
test.describe("review regressions", () => {
  test("a refused resend never overwrites the record of a processed operation, so it cannot be applied twice", async () => {
    const b = as("usr_sato")
    const c = unwrap(await b.api.customers.create(sato, values("株式会社二重適用の検品"), op()))
    const input = { customerId: c.id, planId: "standard" as const, extraSeats: 0, term: "annual" as const, startDate: "2026-11-25" }
    const id = op()
    b.control.failNext("contracts.create", "network-after")
    await errorOf(b.api.contracts.create(sato, input, id))
    // セッションが切れた状態で再送信する：処理済みの操作を、確定した失敗（rejected。処理されていない）として答えない。
    // 確定した失敗として答えると、画面が新しい operationId で送り直し、同じ契約が 2 件できる
    b.control.expireSession()
    const expired = await errorOf(b.api.contracts.create(sato, input, id))
    expect(expired).toMatchObject({ code: "unverifiable", outcome: "unknown" })
    expect(isDefiniteFailure(expired)).toBe(false)
    // 処理されていない要求は、これまでどおり、確定した失敗として答える
    expect(await b.api.contracts.create(sato, input, op())).toMatchObject({ outcome: "rejected", reason: "unauthenticated" })
    b.control.signInAs("usr_sato")
    expect(await b.api.operations.status(sato, id.operationId)).toMatchObject({ state: "applied" })
    // 権限を失った状態での再送信も、記録を変えない。処理済みの操作を、確定した失敗（rejected。処理されていない）として答えない。
    // 結果を確認できないこと（unverifiable）を例外で返し、呼び出した側は、結果が不明の状態を保つ
    b.control.setMemberStatus(WORKSPACE_HQ, "usr_sato", "deactivated")
    const refused = await errorOf(b.api.contracts.create(sato, input, id))
    expect(refused).toMatchObject({ code: "unverifiable", outcome: "unknown" })
    expect(isDefiniteFailure(refused)).toBe(false)
    b.control.setMemberStatus(WORKSPACE_HQ, "usr_sato", "active")
    expect(await b.api.operations.status(sato, id.operationId)).toMatchObject({ state: "applied" })
    expect(await b.api.contracts.create(sato, input, id)).toMatchObject({ outcome: "succeeded", replayed: true })
    expect(b.control.data().contracts.filter((k) => k.customerId === c.id).length).toBe(1)
  })

  test("the same operation ID in another organization is refused, not answered with the other organization's result", async () => {
    const b = as("usr_ito")
    const hq = { userId: "usr_ito", workspaceId: WORKSPACE_HQ }
    const kyushu = { userId: "usr_ito", workspaceId: WORKSPACE_KYUSHU }
    const id = op()
    unwrap(await b.api.customers.create(hq, values("株式会社組織をまたぐ再送信"), id))
    const other = await b.api.customers.create(kyushu, values("株式会社組織をまたぐ再送信"), id)
    expect(other).toMatchObject({ outcome: "rejected", reason: "invalid", code: "operation-id-reused" })
    expect(b.control.data().customers.filter((c) => c.name === "株式会社組織をまたぐ再送信").map((c) => c.workspaceId)).toEqual([WORKSPACE_HQ])
    expect(await b.api.operations.status(hq, id.operationId)).toMatchObject({ state: "applied" })
    expect(await b.api.operations.status(kyushu, id.operationId)).toEqual({ state: "not-found" })
  })

  test("a stored result of an account-level operation is not returned to another signed-in user", async () => {
    const b = as("usr_sato")
    const id = op()
    unwrap(await b.api.settings.updateProfile({ userId: "usr_sato", expectedVersion: 1, values: { name: "佐藤 華子" } }, id))
    b.control.signInAs("usr_tanaka")
    // 別の利用者のセッションでは、前の結果（氏名、メールアドレス）を返さない。処理済みの操作を「処理されていない」とも答えない
    const replay = await errorOf(b.api.settings.updateProfile({ userId: "usr_sato", expectedVersion: 1, values: { name: "佐藤 華子" } }, id))
    expect(replay).toMatchObject({ code: "unverifiable", outcome: "unknown" })
    expect(JSON.stringify(replay)).not.toContain("hanako.sato@example.com")
    expect(JSON.stringify(replay)).not.toContain("佐藤")
    // 処理していない要求（別の operationId）は、確定した失敗（別の利用者のセッション）
    expect(await b.api.settings.updateProfile({ userId: "usr_sato", expectedVersion: 2, values: { name: "佐藤 花" } }, op())).toMatchObject({ outcome: "rejected", reason: "unauthenticated" })
  })

  test("an import cannot overwrite or reveal customers its starter cannot see, and overwriting needs the edit permission", async () => {
    const b = as("usr_takahashi")
    const data = b.control.data()
    const restricted = data.customers.find((c) => c.workspaceId === WORKSPACE_HQ && c.restricted)!
    const before = structuredClone(restricted)
    const rows = [{ row: 2, values: { name: restricted.name, phone: "03-0000-0000", note: "上書きの検品" } }]
    const overwrite = { duplicates: "overwrite" as const, mode: "partial" as const, fileName: "overwrite.csv" }
    expect((await b.api.imports.validate(takahashi, { rows })).rows[0].duplicateOf).toBeNull()
    const job = unwrap(await b.api.imports.start(takahashi, { rows, options: overwrite }, op()))
    b.clock.advance(JOB_STEP_MS)
    const detail = (await b.api.imports.get(takahashi, job.id))!
    expect(detail.rows).toEqual([{ row: 2, outcome: "failed", reason: "同じ会社名の顧客が登録されているため、登録できませんでした", retryable: false }])
    expect(JSON.stringify(detail)).not.toContain(restricted.id)
    expect(data.customers.find((c) => c.id === restricted.id)).toEqual(before)
    // 既定（登録しない）でも、閲覧できない顧客の ID は結果に含めない
    const skipped = unwrap(await b.api.imports.start(takahashi, { rows, options: { ...overwrite, duplicates: "skip" } }, op()))
    b.clock.advance(JOB_STEP_MS)
    expect((await b.api.imports.get(takahashi, skipped.id))!.rows).toEqual([{ row: 2, outcome: "skipped", reason: "同じ会社名の顧客が登録されています" }])
    // 上書きの取り込みは、顧客を編集する権限がなければ開始できない
    b.control.setRolePermissions("rol_hq_member", ["customers.view", "customers.create", "imports.run"])
    expect(await b.api.imports.start(takahashi, { rows: [{ row: 2, values: { name: "株式会社権限の検品" } }], options: overwrite }, op())).toMatchObject({ outcome: "rejected", reason: "forbidden" })
    // 開始の後に権限を失った取り込みは、残りの行を登録しない
    const late = unwrap(await b.api.imports.start(takahashi, { rows: [{ row: 2, values: { name: "株式会社開始の後に権限を失う" } }], options: { ...overwrite, duplicates: "skip" } }, op()))
    b.control.setRolePermissions("rol_hq_member", ["customers.view"])
    b.clock.advance(JOB_STEP_MS)
    expect(data.jobs.find((j) => j.id === late.id)).toMatchObject({ state: "failed", succeeded: 0 })
    expect(data.customers.some((c) => c.name === "株式会社開始の後に権限を失う")).toBe(false)
    // 所有者が閲覧できる顧客の ID を、閲覧できない利用者の照会には含めない
    b.control.setRolePermissions("rol_hq_member", ["customers.view", "customers.create", "customers.edit", "imports.run"])
    b.control.signInAs("usr_sato")
    const byOwner = unwrap(await b.api.imports.start(sato, { rows, options: overwrite }, op()))
    b.clock.advance(JOB_STEP_MS)
    expect((await b.api.imports.get(sato, byOwner.id))!.rows).toEqual([{ row: 2, outcome: "updated", customerId: restricted.id }])
    b.control.signInAs("usr_takahashi")
    expect((await b.api.imports.get(takahashi, byOwner.id))!.rows).toEqual([{ row: 2, outcome: "updated" }])
  })

  test("atomic mode: every reason that a retry does not resolve makes all rows non-retryable, with the reason on the row that has it", async () => {
    const b = as("usr_takahashi")
    const data = b.control.data()
    const restricted = data.customers.find((c) => c.workspaceId === WORKSPACE_HQ && c.restricted)!
    const before = structuredClone(restricted)
    const atomic = { duplicates: "overwrite" as const, mode: "atomic" as const, fileName: "atomic.csv" }
    const count = () => data.customers.length
    const initial = count()
    const reasons = async (scope: RequestScope, id: string) => (await b.api.imports.get(scope, id))!.rows!.map((r) => [r.row, r.outcome, r.reason, r.retryable])
    // (1) 上書きできない行（始めた利用者が閲覧できない顧客と同じ会社名）
    const hidden = unwrap(await b.api.imports.start(takahashi, { rows: [{ row: 2, values: { name: "株式会社atomicの検品A" } }, { row: 3, values: { name: restricted.name, note: "上書きの検品" } }], options: atomic }, op()))
    b.clock.advance(JOB_STEP_MS)
    expect(await reasons(takahashi, hidden.id)).toEqual([
      [2, "failed", "ほかの行を登録できなかったため、この行も登録しませんでした", false],
      [3, "failed", "同じ会社名の顧客が登録されているため、登録できませんでした", false],
    ])
    expect(await b.api.imports.retryFailed(takahashi, { jobId: hidden.id }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "not-retryable" })
    // (2) 開始の後に、始めた利用者が取り込む権限を失った
    const late = unwrap(await b.api.imports.start(takahashi, { rows: [{ row: 2, values: { name: "株式会社atomicの検品B" } }, { row: 3, values: { name: "株式会社atomicの検品C" } }], options: { ...atomic, duplicates: "skip" } }, op()))
    b.control.setRolePermissions("rol_hq_member", ["customers.view"])
    b.clock.advance(JOB_STEP_MS)
    expect(data.jobs.find((j) => j.id === late.id)!.rows!.map((r) => [r.row, r.outcome, r.reason, r.retryable])).toEqual([
      [2, "failed", "取り込む権限がなくなったため、登録しませんでした", false],
      [3, "failed", "取り込む権限がなくなったため、登録しませんでした", false],
    ])
    expect(count()).toBe(initial)
    expect(data.customers.find((c) => c.id === restricted.id)).toEqual(before)

    // (2b) 開始の後に、始めた利用者が顧客を編集する権限を失った（上書きの行だけに理由を示す）
    const visible = data.customers.find((c) => c.workspaceId === WORKSPACE_HQ && !c.restricted)!
    const visibleBefore = structuredClone(visible)
    b.control.setRolePermissions("rol_hq_member", ["customers.view", "customers.create", "customers.edit", "imports.run"])
    const noEdit = unwrap(await b.api.imports.start(takahashi, { rows: [{ row: 2, values: { name: "株式会社atomicの検品G" } }, { row: 3, values: { name: visible.name, note: "上書きの検品" } }], options: atomic }, op()))
    b.control.setRolePermissions("rol_hq_member", ["customers.view", "customers.create", "imports.run"])
    b.clock.advance(JOB_STEP_MS)
    expect(await reasons(takahashi, noEdit.id)).toEqual([
      [2, "failed", "ほかの行を登録できなかったため、この行も登録しませんでした", false],
      [3, "failed", "顧客を編集する権限がないため、更新しませんでした", false],
    ])
    expect(count()).toBe(initial)
    expect(data.customers.find((c) => c.id === visible.id)).toEqual(visibleBefore)

    // (3) 上書きで、担当者が既存の顧客を閲覧できない（閲覧を限った顧客。始めた利用者は閲覧できる）：partial の行の処理と同じ規則で、どの行も登録しない
    b.control.setRolePermissions("rol_hq_member", ["customers.view", "customers.create", "customers.edit", "imports.run"])
    b.control.signInAs("usr_sato")
    const owner = unwrap(await b.api.imports.start(sato, { rows: [{ row: 2, values: { name: "株式会社atomicの検品D" } }, { row: 3, values: { name: restricted.name, ownerEmail: "ken.takahashi@example.com" } }], options: atomic }, op()))
    b.clock.advance(JOB_STEP_MS)
    expect(await reasons(sato, owner.id)).toEqual([
      [2, "failed", "ほかの行を登録できなかったため、この行も登録しませんでした", false],
      [3, "failed", "この顧客を閲覧できないメンバーは、担当者にできません", false],
    ])
    expect((await b.api.imports.get(sato, owner.id))!.job).toMatchObject({ state: "failed", succeeded: 0, failed: 2 })
    expect(count()).toBe(initial)
    expect(data.customers.find((c) => c.id === restricted.id)).toEqual(before)

    // (4) 一時的な理由（結果が不明として応答する行の指定も含む）だけなら、すべての行を再試行できる。その行には、一時的な理由を示す
    b.control.imports.rowOutcomes.set(3, "unknown")
    const transient = unwrap(await b.api.imports.start(sato, { rows: [{ row: 2, values: { name: "株式会社atomicの検品E" } }, { row: 3, values: { name: "株式会社atomicの検品F" } }], options: atomic }, op()))
    b.clock.advance(JOB_STEP_MS)
    expect(await reasons(sato, transient.id)).toEqual([
      [2, "failed", "ほかの行を登録できなかったため、この行も登録しませんでした", true],
      [3, "failed", "ほかの処理と重なったため、登録できませんでした", true],
    ])
    expect(count()).toBe(initial)
  })

  test("the values of an import are part of its identity: the same operation ID with other values is refused", async () => {
    const b = as("usr_sato")
    const id = op()
    const options = { duplicates: "skip" as const, mode: "partial" as const, fileName: "identity.csv" }
    unwrap(await b.api.imports.start(sato, { rows: [{ row: 2, values: { name: "株式会社最初の値" } }], options }, id))
    expect(await b.api.imports.start(sato, { rows: [{ row: 2, values: { name: "株式会社別の値" } }], options }, id)).toMatchObject({ outcome: "rejected", code: "operation-id-reused" })
  })

  test("notifications are not created for recipients who cannot see the target", async () => {
    const b = as("usr_sato")
    const data = b.control.data()
    const restricted = data.customers.find((c) => c.workspaceId === WORKSPACE_HQ && c.restricted && c.status === "active")!
    const count = () => data.notifications.length
    const before = count()
    // 閲覧を限った顧客の担当者に、閲覧できないメンバーは設定できない（通知も作られない）
    const refused = await b.api.customers.update(sato, { id: restricted.id, expectedVersion: restricted.version, patch: { ownerId: "usr_takahashi" } }, op())
    expect(refused).toMatchObject({ outcome: "rejected", reason: "invalid", fieldErrors: { ownerId: "この顧客を閲覧できないメンバーは、担当者にできません" } })
    const bulk = await b.api.customers.bulk(sato, { ids: [restricted.id], action: { type: "assign-owner", ownerId: "usr_takahashi" } }, op())
    expect(bulk).toMatchObject({ outcome: "batch", summary: "failed" })
    expect(count()).toBe(before)
    expect((await b.api.customers.owners(sato)).map((o) => [o.id, o.canViewRestricted])).toEqual([["usr_sato", true], ["usr_suzuki", true], ["usr_takahashi", false], ["usr_tanaka", false], ["usr_ito", true]])
    // 担当者が、後から閲覧の権限を失った場合：その顧客の契約の通知を作らない
    const owned = data.customers.find((c) => c.workspaceId === WORKSPACE_HQ && c.restricted && c.status === "active" && c.ownerId === "usr_ito")!
    b.control.setRolePermissions("rol_hq_lead", data.roles.find((r) => r.id === "rol_hq_lead")!.permissions.filter((p) => p !== "customers.view-restricted"))
    unwrap(await b.api.contracts.create(sato, { customerId: owned.id, planId: "light", extraSeats: 0, term: "monthly", startDate: "2026-11-25" }, op()))
    expect(count()).toBe(before)
    // 契約の内容を含む通知は、契約を閲覧できない担当者には作らない
    const plain = unwrap(await b.api.customers.create(sato, values("株式会社契約の通知の検品", { ownerId: "usr_takahashi" }), op()))
    const afterCreate = count()
    b.control.setRolePermissions("rol_hq_member", ["customers.view", "customers.create", "customers.edit"])
    unwrap(await b.api.contracts.create(sato, { customerId: plain.id, planId: "light", extraSeats: 0, term: "monthly", startDate: "2026-11-25" }, op()))
    expect(count()).toBe(afterCreate)
    // 同じイベントと宛先の通知は、もう一度配信しても増えない
    const existing = data.notifications.find((n) => n.userId === "usr_takahashi" && n.target?.kind === "customer" && n.target.id === plain.id)!
    expect(b.control.redeliverNotification(existing.id)).toBeNull()
    expect(count()).toBe(afterCreate)
  })

  test("without the contract permission, rows, filters, sorting and activity do not expose contract data", async () => {
    const b = as("usr_tanaka")
    b.control.setRolePermissions("rol_hq_viewer", ["customers.view"])
    const data = b.control.data()
    const target = data.customers.find((c) => c.workspaceId === WORKSPACE_HQ && !c.restricted && c.status === "active" && data.contracts.some((k) => k.customerId === c.id && k.endDate !== null))!
    const row = (await b.api.customers.list(tanaka, { ...defaultCustomerListQuery, search: target.name })).rows.find((r) => r.id === target.id)!
    // 契約から求めた項目は、確認できない（null）。0 や「契約なし」ではない
    expect([row.standing, row.mrr, row.activeContracts, row.planIds]).toEqual([null, null, null, null])
    const detail = (await b.api.customers.get(tanaka, target.id))!
    expect(detail.contracts).toBeNull()
    expect(detail.customer.mrr).toBeNull()
    // 契約の状態とプランでの絞り込み、月額での並べ替えは、条件を外さずに拒否する
    const filters = defaultCustomerListQuery.filters
    expect(classifyReferenceError(await errorOf(b.api.customers.list(tanaka, { ...defaultCustomerListQuery, filters: { ...filters, standing: ["ended"] } })))).toBe("forbidden")
    expect(classifyReferenceError(await errorOf(b.api.customers.matchingIds(tanaka, { search: "", filters: { ...filters, planIds: ["light"] } })))).toBe("forbidden")
    expect(classifyReferenceError(await errorOf(b.api.customers.list(tanaka, { ...defaultCustomerListQuery, sort: { key: "mrr", desc: true } })))).toBe("forbidden")
    expect((await b.api.customers.list(tanaka, { ...defaultCustomerListQuery, sort: { key: "name", desc: false } })).total).toBeGreaterThan(0)
    // 業務の履歴から、契約のイベント（月額、プラン、解約の理由）を除く
    const activity = await b.api.customers.activity(tanaka, target.id, { limit: 50 })
    expect(activity.items.length).toBeGreaterThan(0)
    expect(activity.items.every((e) => e.target?.kind === "customer")).toBe(true)
    expect(JSON.stringify(activity)).not.toContain("月額")
    // 契約を閲覧できる利用者には、契約のイベントも返す
    b.control.signInAs("usr_sato")
    expect((await b.api.customers.activity(sato, target.id, { limit: 50 })).items.some((e) => e.target?.kind === "contract")).toBe(true)
  })

  test("a verification control on one job does not drop the pending rows of a running import", async () => {
    const b = as("usr_sato")
    const many = Array.from({ length: 12 }, (_, i) => ({ row: i + 2, values: { name: `株式会社途中の取り込み${i + 1}` } }))
    const job = unwrap(await b.api.imports.start(sato, { rows: many, options: { duplicates: "skip", mode: "partial", fileName: "pending.csv" } }, op()))
    b.clock.advance(JOB_STEP_MS)
    // 別のジョブの状態を、検証用の操作で変える
    b.control.setJobState("job_0005", "running")
    b.clock.advance(JOB_STEP_MS * 3)
    const detail = (await b.api.imports.get(sato, job.id))!
    expect(detail.job).toMatchObject({ state: "succeeded", done: 12, succeeded: 12 })
    expect(detail.rows!.length).toBe(12)
    expect((await b.api.customers.list(sato, { ...defaultCustomerListQuery, search: "途中の取り込み" })).total).toBe(12)
    expect((await b.api.notifications.list(sato)).items.filter((n) => n.target?.kind === "job" && n.target.id === job.id).length).toBe(1)
  })

  test("a member cannot join twice through a stale invitation; an expired invitation of a member is not resent", async () => {
    const b = as("usr_sato")
    const data = b.control.data()
    const stale = data.invitations.find((i) => i.id === "inv_0002")!
    // 期限が切れた招待と同じメールアドレスを、招待し直す。その招待で登録して参加する
    const fresh = unwrap(await b.api.members.invite(sato, { email: stale.email, roleId: "rol_hq_viewer" }, op()))
    const token = data.invitations.find((i) => i.id === fresh.id)!.token
    expect((await b.api.auth.signUp({ name: "吉田 蓮", email: stale.email, password: "invited-pass-2026", acceptTerms: true, invitationToken: token })).status).toBe("signed-in")
    const userId = data.users.find((u) => u.email === stale.email)!.id
    // 参加済みの人の、古い招待は送り直せない
    b.control.signInAs("usr_sato")
    expect(await b.api.members.resendInvitation(sato, { id: stale.id, expectedVersion: stale.version }, op())).toMatchObject({ outcome: "rejected", code: "duplicate-member" })
    // 期限を延ばされた古い招待があっても、参加済みの利用者は、もう一度参加できない
    stale.expiresAt = b.clock.now() + 86_400_000
    b.control.signInAs(userId)
    expect(await b.api.auth.acceptInvitation({ userId, token: stale.token }, op())).toMatchObject({ outcome: "rejected", code: "duplicate-member" })
    expect(data.members.filter((m) => m.userId === userId && m.workspaceId === WORKSPACE_HQ).length).toBe(1)
  })

  test("a recovery code issues one ticket; a reset invalidates every ticket of that address", async () => {
    const b = createReferenceBackend()
    const email = "ken.takahashi@example.com"
    await b.api.auth.requestRecovery({ email })
    const first = await b.api.auth.verifyRecoveryCode({ email, code: b.demo.lastMessage(email)!.code! })
    if (first.status !== "valid") throw new Error(first.status)
    // ticket は、それだけでパスワードを再設定できる値である。連番ではなく、推測できない値にする（同じ種からは、同じ値になる）
    expect(first.ticket).toMatch(/^rcv-[0-9a-f]{16}$/)
    const again = createReferenceBackend()
    await again.api.auth.requestRecovery({ email })
    expect(await again.api.auth.verifyRecoveryCode({ email, code: again.demo.lastMessage(email)!.code! })).toMatchObject({ ticket: first.ticket })
    expect(await b.api.auth.resetPassword({ ticket: "rcv-0000000000000001", newPassword: "guessed-ticket-2026" })).toEqual({ status: "expired" })
    // もう一度申請して、新しいコードで 2 枚目の ticket を発行すると、1 枚目は使えなくなる
    b.clock.advance(60_000)
    await b.api.auth.requestRecovery({ email })
    const second = await b.api.auth.verifyRecoveryCode({ email, code: b.demo.lastMessage(email)!.code! })
    if (second.status !== "valid") throw new Error(second.status)
    expect(await b.api.auth.resetPassword({ ticket: first.ticket, newPassword: "first-ticket-2026" })).toEqual({ status: "expired" })
    expect(await b.api.auth.resetPassword({ ticket: second.ticket, newPassword: "second-ticket-2026" })).toEqual({ status: "reset" })
    expect(await b.api.auth.resetPassword({ ticket: second.ticket, newPassword: "again-ticket-2026" })).toEqual({ status: "expired" })
    expect((await b.api.auth.signIn({ email, password: "second-ticket-2026" })).status).toBe("signed-in")
  })

  test("organization notification defaults check the version like other instant settings", async () => {
    const b = as("usr_sato")
    const org = await b.api.settings.getOrganization(sato)
    expect(org.notificationDefaultVersions).toEqual({ "job.email": 1 })
    b.control.hold("settings.notification-default.set", "before-execute")
    const older = b.api.settings.setNotificationDefault(sato, { key: "system.email", value: true, ifMatch: 0 }, op())
    const newer = b.api.settings.setNotificationDefault(sato, { key: "system.email", value: false, ifMatch: 0 }, op())
    const [first, second] = b.control.held()
    b.control.unhold("settings.notification-default.set")
    await b.control.release({ seq: second.seq })
    await b.control.release({ seq: first.seq })
    expect(await newer).toMatchObject({ outcome: "succeeded", value: { key: "system.email", value: false, version: 1 } })
    expect(await older).toMatchObject({ outcome: "rejected", reason: "conflict", current: { value: false, version: 1 } })
    expect((await b.api.settings.getOrganization(sato)).notificationDefaults["system.email"]).toBe(false)
    // 拒否された保存は、個人の設定の記録を作らない
    const keysBefore = Object.keys(b.control.data().notificationPreferences)
    b.control.signInAs("usr_suzuki")
    const suzuki = { userId: "usr_suzuki", workspaceId: WORKSPACE_HQ }
    expect((await b.api.settings.setNotificationChannel(suzuki, { key: "business.push", value: true, ifMatch: 5 }, op())).outcome).toBe("rejected")
    expect(Object.keys(b.control.data().notificationPreferences)).toEqual(keysBefore)
  })

  test("effective dates of contract changes cannot go back more than 31 days", async () => {
    const b = as("usr_sato")
    const data = b.control.data()
    const old = data.contracts.find((k) => k.workspaceId === WORKSPACE_HQ && k.endDate === null && k.startDate < "2025-01-01" && k.segments.length === 1 && !data.customers.find((c) => c.id === k.customerId)!.restricted)!
    const before = (await b.api.analytics.values(sato, { metrics: ["churned-contracts"], range: { from: "2024-06-01", to: "2024-06-30" } })).values
    expect(await b.api.contracts.cancel(sato, { id: old.id, expectedVersion: old.version, endDate: "2024-06-15", reason: "" }, op())).toMatchObject({ outcome: "rejected", reason: "invalid", fieldErrors: { endDate: expect.any(String) } })
    expect(await b.api.contracts.changePlan(sato, { id: old.id, expectedVersion: old.version, planId: "enterprise", extraSeats: 0, effectiveDate: "2024-06-15" }, op())).toMatchObject({ outcome: "rejected", reason: "invalid" })
    // 確定した月の集計は変わらない
    expect((await b.api.analytics.values(sato, { metrics: ["churned-contracts"], range: { from: "2024-06-01", to: "2024-06-30" } })).values).toEqual(before)
    expect((await b.api.contracts.cancel(sato, { id: old.id, expectedVersion: old.version, endDate: "2026-11-01", reason: "検品" }, op())).outcome).toBe("succeeded")
  })

  test("drill-down rows intersect the selected members with the conditions; an empty intersection is a conflict, not all rows", async () => {
    const b = as("usr_sato")
    const range = november
    const all = await b.api.analytics.details(sato, { metric: "mrr", range, page: { index: 0, size: 1 } })
    const light = await b.api.analytics.details(sato, { metric: "mrr", range, member: { dimension: "plan", keys: ["light"] }, page: { index: 0, size: 1 } })
    expect(light.conflict).toBe(false)
    expect(light.total).toBeLessThan(all.total)
    expect(light.meta.filters.plans).toEqual(["light"])
    // 「その他」は、実際の区分の集合を渡す。全体の条件との積集合が、明細の条件になる
    const others = await b.api.analytics.details(sato, { metric: "mrr", range, filters: { regions: [], plans: ["light", "standard"], terms: [], ownerIds: [] }, member: { dimension: "plan", keys: ["standard", "enterprise"] }, page: { index: 0, size: 1 } })
    expect(others.meta.filters.plans).toEqual(["standard"])
    // 重ならない場合：全件の明細にせず、対象なしとして応答する
    const conflict = await b.api.analytics.details(sato, { metric: "mrr", range, filters: { regions: [], plans: ["light"], terms: [], ownerIds: [] }, member: { dimension: "plan", keys: ["enterprise"] } })
    expect(conflict).toMatchObject({ conflict: true, rows: [], total: 0, value: null })
    // 担当者が未設定の顧客は、「未設定」の区分になり、内訳の合計が全体と一致する
    const top = (await b.api.customers.list(sato, { ...defaultCustomerListQuery, sort: { key: "mrr", desc: true }, page: { index: 0, size: 3 } })).rows
    expect(unwrapBatch(await b.api.customers.bulk(sato, { ids: top.map((r) => r.id), action: { type: "assign-owner", ownerId: null } }, op())).summary).toBe("succeeded")
    const byOwner = await b.api.analytics.breakdown(sato, { metric: "mrr", dimension: "owner", range })
    expect(byOwner.rows.at(-1)).toMatchObject({ key: "unassigned", label: "未設定" })
    expect(byOwner.rows.reduce((n, r) => n + (r.value ?? 0), 0)).toBe(byOwner.total)
    const unassigned = await b.api.analytics.details(sato, { metric: "mrr", range, member: { dimension: "owner", keys: ["unassigned"] }, page: { index: 0, size: 200 } })
    expect(unassigned.rows.every((r) => r.ownerId === null)).toBe(true)
    expect(unassigned.value).toBe(byOwner.rows.at(-1)!.value)
  })
})

// ------------------------------------------------------------------ 2 回目の独立したレビューの指摘の、再発の防止
test.describe("second review regressions", () => {
  test("the deletion impact does not return contract counts without the permission to view contracts", async () => {
    const b = as("usr_tanaka")
    const data = b.control.data()
    const customer = data.customers.find((c) => c.workspaceId === WORKSPACE_HQ && !c.restricted && c.status === "active" && data.contracts.some((k) => k.customerId === c.id && k.endDate === null))!
    expect(await b.api.customers.deletionImpact(tanaka, customer.id)).toMatchObject({ contracts: expect.any(Number), activeContracts: expect.any(Number), canDelete: false })
    // 契約を閲覧する権限を外す
    b.control.setRolePermissions("rol_hq_viewer", ["customers.view"])
    expect(await b.api.customers.deletionImpact(tanaka, customer.id)).toMatchObject({ contracts: null, activeContracts: null, canDelete: false })
    expect((await b.api.customers.get(tanaka, customer.id))?.customer).toMatchObject({ mrr: null, activeContracts: null })
  })

  test("a stored result is not shown after the caller's permissions changed, and an applied operation is not answered as rejected", async () => {
    const b = as("usr_takahashi")
    const data = b.control.data()
    const target = data.customers.find((c) => c.workspaceId === WORKSPACE_HQ && !c.restricted && c.status === "active" && data.contracts.some((k) => k.customerId === c.id && k.endDate === null))!
    const version = target.version
    const input = { id: target.id, expectedVersion: version, patch: { note: "権限の変更の前" } }
    const id = op()
    b.control.failNext("customers.update", "network-after")
    await errorOf(b.api.customers.update(takahashi, input, id))
    // 認可が変わる前：照会は、そのときの応答（契約から求めた値を含む）を返す
    expect(await b.api.operations.status(takahashi, id.operationId)).toMatchObject({ state: "applied", result: { outcome: "succeeded", value: { id: target.id, mrr: expect.any(Number) } } })
    // 契約を閲覧する権限を失う（顧客を編集する権限は残る）
    const role = data.roles.find((r) => r.id === "rol_hq_member")!
    b.control.setRolePermissions("rol_hq_member", role.permissions.filter((p) => !p.startsWith("contracts.") && p !== "analytics.view"))
    expect((await b.api.customers.get(takahashi, target.id))?.customer.mrr).toBeNull()
    // 照会：処理されたことは返すが、そのときの応答の値は返さない
    expect(await b.api.operations.status(takahashi, id.operationId)).toEqual({ state: "applied", kind: "customers.update", at: expect.any(Number), result: null })
    // 再送信：前の値を返さない。処理されていないとも答えない（結果は不明のまま）
    const resent = await errorOf(b.api.customers.update(takahashi, input, id))
    expect(resent).toBeInstanceOf(ReferenceRequestError)
    expect(resent).toMatchObject({ code: "unverifiable", outcome: "unknown" })
    expect(isDefiniteFailure(resent)).toBe(false)
    expect(classifySaveError(resent)).toBe("unknown")
    // 処理は 1 回だけ
    expect(target.version).toBe(version + 1)

    // 操作の権限そのものを失った場合も、再送信を rejected（処理されていない）にしない。照会は 403
    b.control.setMemberRole(WORKSPACE_HQ, "usr_takahashi", "rol_hq_viewer")
    expect(await errorOf(b.api.customers.update(takahashi, input, id))).toMatchObject({ code: "unverifiable" })
    expect(await errorOf(b.api.operations.status(takahashi, id.operationId))).toMatchObject({ code: "forbidden", status: 403 })
    // 処理されていない要求は、これまでどおり、確定した失敗として答える
    expect(await b.api.customers.update(takahashi, { ...input, expectedVersion: version + 1 }, op())).toMatchObject({ outcome: "rejected", reason: "forbidden" })
  })

  test("a stored result that contains a customer the caller can no longer view is not shown", async () => {
    const b = as("usr_takahashi")
    const data = b.control.data()
    const target = data.customers.find((c) => c.workspaceId === WORKSPACE_HQ && !c.restricted && c.status === "active")!
    const input = { id: target.id, expectedVersion: target.version, patch: { note: "閲覧の範囲の変更の前" } }
    const id = op()
    expect(unwrap(await b.api.customers.update(takahashi, input, id)).name).toBe(target.name)
    expect(await b.api.customers.update(takahashi, input, id)).toMatchObject({ outcome: "succeeded", replayed: true })
    // 処理の後に、閲覧を限った顧客になる（高橋は、閲覧を限った顧客を閲覧できない）
    b.control.updateCustomer(target.id, { restricted: true })
    expect(await b.api.customers.get(takahashi, target.id)).toBeNull()
    expect(await b.api.operations.status(takahashi, id.operationId)).toMatchObject({ state: "applied", result: null })
    expect(await errorOf(b.api.customers.update(takahashi, input, id))).toMatchObject({ code: "unverifiable" })
    expect(JSON.stringify(await b.api.operations.status(takahashi, id.operationId))).not.toContain(target.name)
  })

  test("verification attempts are counted the same way whether or not the address is registered", async () => {
    const b = createReferenceBackend()
    // パスワードの再設定：登録済みのメールアドレスと、登録のないメールアドレス
    await b.api.auth.requestRecovery({ email: "ken.takahashi@example.com" })
    await b.api.auth.requestRecovery({ email: "nobody@example.com" })
    const registered = await b.api.auth.verifyRecoveryCode({ email: "ken.takahashi@example.com", code: "000000" })
    expect(registered).toEqual({ status: "invalid-code", attemptsLeft: 4 })
    expect(await b.api.auth.verifyRecoveryCode({ email: "nobody@example.com", code: "000000" })).toEqual(registered)
    // 登録：登録済みのメールアドレスと、新しいメールアドレス
    const input = { name: "検品の利用者", password: "long-enough-pass-2026", acceptTerms: true }
    expect(await b.api.auth.signUp({ ...input, email: "hanako.sato@example.com" })).toMatchObject({ status: "verification-sent" })
    expect(await b.api.auth.signUp({ ...input, email: "new.person@example.com" })).toMatchObject({ status: "verification-sent" })
    const existing = await b.api.auth.verifyEmail({ email: "hanako.sato@example.com", code: "000000" })
    expect(existing).toEqual({ status: "invalid-code", attemptsLeft: 4 })
    expect(await b.api.auth.verifyEmail({ email: "new.person@example.com", code: "000000" })).toEqual(existing)
    // 登録済みのメールアドレスには、確認コードを発行しない（送り直しても同じ）。確認の手続きで、ログインできない
    b.clock.advance(60_000)
    expect(await b.api.auth.resendVerification({ email: "hanako.sato@example.com" })).toMatchObject({ status: "sent" })
    expect(await b.api.auth.resendVerification({ email: "new.person@example.com" })).toMatchObject({ status: "sent" })
    expect(b.control.outbox("hanako.sato@example.com").map((m) => m.kind)).toEqual(["already-registered", "already-registered"])
    expect(b.control.outbox("new.person@example.com").map((m) => m.kind)).toEqual(["email-verification", "email-verification"])
    for (const message of b.control.outbox("new.person@example.com")) {
      expect((await b.api.auth.verifyEmail({ email: "hanako.sato@example.com", code: message.code! })).status).toBe("invalid-code")
    }
    expect(await b.api.auth.session()).toBeNull()
    expect(b.control.data().credentials["hanako.sato@example.com"].password).toBe(DEMO_PASSWORD)
  })

  test("a password change and an invitation acceptance can be resent with the same operation ID", async () => {
    const b = as("usr_sato")
    const changes = () => b.control.data().events.filter((e) => e.type === "security.password-changed").length
    const notices = () => b.control.data().notifications.filter((n) => n.title === "パスワードを変更しました").length
    const id = op()
    b.control.failNext("auth.change-password", "network-after")
    await errorOf(b.api.auth.changePassword({ userId: "usr_sato", newPassword: "changed-pass-2026" }, id))
    // 佐藤は 2 つの組織に所属している：組織ごとに 1 件
    expect([changes(), notices()]).toEqual([2, 2])
    expect(await b.api.operations.status({ userId: "usr_sato" }, id.operationId)).toMatchObject({ state: "applied", kind: "auth.change-password" })
    expect(await b.api.auth.changePassword({ userId: "usr_sato", newPassword: "changed-pass-2026" }, id)).toMatchObject({ outcome: "succeeded", replayed: true })
    expect([changes(), notices()]).toEqual([2, 2])
    // 処理の記録と、要求の記録に、パスワードを残さない
    expect(JSON.stringify(b.control.operations())).not.toContain("changed-pass-2026")
    expect(JSON.stringify(b.control.requests())).not.toContain("changed-pass-2026")

    // 招待の受け入れ：受け入れた後の再送信を、「利用できない招待」として拒否しない
    const c = as("usr_watanabe")
    unwrap(await c.api.members.invite(watanabe, { email: "ken.takahashi@example.com", roleId: "rol_kyushu_member" }, op()))
    const token = c.control.data().invitations.at(-1)!.token
    c.control.signInAs("usr_takahashi")
    const accept = op()
    c.control.failNext("auth.accept-invitation", "network-after")
    await errorOf(c.api.auth.acceptInvitation({ userId: "usr_takahashi", token }, accept))
    expect(await c.api.auth.acceptInvitation({ userId: "usr_takahashi", token }, accept)).toMatchObject({ outcome: "succeeded", replayed: true, value: { workspaceId: WORKSPACE_KYUSHU } })
    expect(c.control.data().members.filter((m) => m.userId === "usr_takahashi" && m.workspaceId === WORKSPACE_KYUSHU).length).toBe(1)
    expect(JSON.stringify(c.control.operations())).not.toContain(token)
    // 別の要求（新しい operationId）は、受け入れ済みとして拒否する
    expect(await c.api.auth.acceptInvitation({ userId: "usr_takahashi", token }, op())).toMatchObject({ outcome: "rejected", reason: "precondition" })
  })

  test("the session expiry is announced when the mock clock reaches it, without a request", async () => {
    const b = as("usr_sato")
    const reasons: string[] = []
    b.subscribe((e) => {
      if (e.type === "session") reasons.push(e.reason)
    })
    b.clock.advance(SESSION_TTL_MS - 1)
    expect(reasons).toEqual([])
    b.clock.advance(1)
    expect(reasons).toEqual(["expired"])
    expect(await b.api.auth.session()).toBeNull()
    // 新しいセッションは、前のセッションの期限では失効しない
    b.control.signInAs("usr_sato")
    b.clock.advance(SESSION_TTL_MS - 1)
    expect(await b.api.auth.session()).not.toBeNull()
  })

  test("an import does not assign an owner who cannot view customers", async () => {
    const b = as("usr_sato")
    const row = { row: 2, values: { name: "株式会社担当者の検品", ownerEmail: "misaki.tanaka@example.com" } }
    expect((await b.api.imports.validate(sato, { rows: [row] })).rows[0].state).toBe("valid")
    // 田中のロールから、顧客を閲覧する権限を外す
    b.control.setRolePermissions("rol_hq_viewer", ["analytics.view"])
    const checked = (await b.api.imports.validate(sato, { rows: [row] })).rows[0]
    expect(checked.state).toBe("error")
    expect(checked.issues.map((i) => `${i.field}:${i.code}`)).toEqual(["ownerEmail:unknown-reference"])
    // 登録と編集と同じ規則
    expect(await b.api.customers.create(sato, values("株式会社担当者の検品 2", { ownerId: "usr_tanaka" }), op())).toMatchObject({ outcome: "rejected", reason: "invalid" })
  })

  test("the member impact counts only the customers the caller can view", async () => {
    const b = as("usr_tanaka")
    const data = b.control.data()
    const ito = data.members.find((m) => m.userId === "usr_ito" && m.workspaceId === WORKSPACE_HQ)!
    const owned = data.customers.filter((c) => c.workspaceId === WORKSPACE_HQ && c.ownerId === "usr_ito")
    const visible = owned.filter((c) => !c.restricted)
    expect(owned.length).toBeGreaterThan(visible.length)
    // 田中は、閲覧を限った顧客を閲覧できない：その件数を含めない（差から、存在が分からない）
    expect((await b.api.members.impact(tanaka, ito.id)).ownedCustomers).toBe(visible.length)
    b.control.signInAs("usr_sato")
    expect((await b.api.members.impact(sato, ito.id)).ownedCustomers).toBe(owned.length)
  })

  test("only a user without an organization can run the initial setup", async () => {
    const b = as("usr_takahashi")
    expect(await b.api.onboarding.createWorkspace({ userId: "usr_takahashi", name: "二つ目の組織" }, op())).toMatchObject({ outcome: "rejected", reason: "precondition", code: "already-member" })
    expect(b.control.data().workspaces.length).toBe(2)
  })

  test("hourly buckets are refused instead of answering every hour with the value of the day", async () => {
    const b = as("usr_sato")
    const day = "2026-11-24"
    const daily = await b.api.analytics.series(sato, { metric: "revenue", buckets: [{ key: day, from: day, to: day }] })
    expect(daily.points[0].value).toBeGreaterThan(0)
    // 時間別の区間は、from と to が同じ日になる（Registry の buildBuckets の "hour"）
    const hourly = Array.from({ length: 24 }, (_, h) => ({ key: `${day}T${String(h).padStart(2, "0")}`, from: day, to: day }))
    expect(await errorOf(b.api.analytics.series(sato, { metric: "revenue", buckets: hourly }))).toMatchObject({ code: "invalid", status: 422, rule: "invalid-buckets" })
    // 重なる区間と、日付の順でない区間も拒否する
    expect(await errorOf(b.api.analytics.series(sato, { metric: "mrr", buckets: [{ key: "a", from: "2026-11-01", to: "2026-11-10" }, { key: "b", from: "2026-11-10", to: "2026-11-20" }] }))).toMatchObject({ rule: "invalid-buckets" })
    expect(await errorOf(b.api.analytics.series(sato, { metric: "mrr", buckets: [{ key: "b", from: "2026-11-11", to: "2026-11-20" }, { key: "a", from: "2026-11-01", to: "2026-11-10" }] }))).toMatchObject({ rule: "invalid-buckets" })
    // 週、月の区間は、これまでどおり
    const weekly = await b.api.analytics.series(sato, { metric: "mrr", buckets: [{ key: "w1", from: "2026-11-02", to: "2026-11-08" }, { key: "w2", from: "2026-11-09", to: "2026-11-15" }] })
    expect(weekly.points.map((p) => p.key)).toEqual(["w1", "w2"])
  })
})

// ------------------------------------------------------------------ 3 回目の独立したレビューの指摘の、再発の防止
test.describe("third review regressions", () => {
  test("a password change resent with the same operation ID and another password is refused, not answered as a success", async () => {
    const b = as("usr_sato")
    const id = op()
    b.control.failNext("auth.change-password", "network-after")
    await errorOf(b.api.auth.changePassword({ userId: "usr_sato", newPassword: "first-pass-2026" }, id))
    expect(b.control.data().credentials["hanako.sato@example.com"].password).toBe("first-pass-2026")
    // 同じ operationId で、別のパスワード：前の変更の結果を、成功として返さない
    const other = await b.api.auth.changePassword({ userId: "usr_sato", newPassword: "second-pass-2026" }, id)
    expect(other).toMatchObject({ outcome: "rejected", reason: "invalid", code: "operation-id-reused" })
    expect(b.control.data().credentials["hanako.sato@example.com"].password).toBe("first-pass-2026")
    // 同じパスワードの再送信は、前の結果を返す。記録は、処理済みのまま
    expect(await b.api.auth.changePassword({ userId: "usr_sato", newPassword: "first-pass-2026" }, id)).toMatchObject({ outcome: "succeeded", replayed: true })
    expect(await b.api.operations.status({ userId: "usr_sato" }, id.operationId)).toMatchObject({ state: "applied" })
    // 照合用の値は、処理の記録と要求の記録に出ない
    const records = JSON.stringify([b.control.operations(), b.control.requests()])
    expect(records).not.toContain("first-pass-2026")
    expect(records).not.toContain("second-pass-2026")
    // 新しい operationId では、別のパスワードに変更できる
    expect(await b.api.auth.changePassword({ userId: "usr_sato", newPassword: "second-pass-2026" }, op())).toMatchObject({ outcome: "succeeded", replayed: false })
    // 初期化で、照合用の値も消える（前の operationId を、新しい要求に使える）
    b.control.reset()
    b.control.signInAs("usr_sato")
    expect(await b.api.auth.changePassword({ userId: "usr_sato", newPassword: "third-pass-2026" }, id)).toMatchObject({ outcome: "succeeded", replayed: false })
  })

  test("an applied account-level operation resent after the session expired is not answered as rejected", async () => {
    const b = as("usr_nakamura")
    const id = op()
    b.control.failNext("onboarding.create-workspace", "network-after")
    await errorOf(b.api.onboarding.createWorkspace({ userId: "usr_nakamura", name: "中村商会" }, id))
    b.control.expireSession()
    expect(await errorOf(b.api.onboarding.createWorkspace({ userId: "usr_nakamura", name: "中村商会" }, id))).toMatchObject({ code: "unverifiable", outcome: "unknown" })
    // ログインし直して照会する：処理されていた。同じ operationId の再送信は、前の結果を返す
    b.control.signInAs("usr_nakamura")
    expect(await b.api.operations.status({ userId: "usr_nakamura" }, id.operationId)).toMatchObject({ state: "applied" })
    expect(await b.api.onboarding.createWorkspace({ userId: "usr_nakamura", name: "中村商会" }, id)).toMatchObject({ outcome: "succeeded", replayed: true })
    expect(b.control.data().workspaces.length).toBe(3)
  })

  test("removing a member reports only the customers the caller can view, in the response and in the event", async () => {
    const b = as("usr_tanaka")
    const data = b.control.data()
    const ito = data.members.find((m) => m.userId === "usr_ito" && m.workspaceId === WORKSPACE_HQ)!
    const owned = data.customers.filter((c) => c.workspaceId === WORKSPACE_HQ && c.ownerId === "usr_ito")
    const visible = owned.filter((c) => !c.restricted).length
    expect(owned.length).toBeGreaterThan(visible)
    // 田中（閲覧を限った顧客を閲覧できない）に、メンバーを管理する権限を付ける
    const viewer = data.roles.find((r) => r.id === "rol_hq_viewer")!
    b.control.setRolePermissions("rol_hq_viewer", [...viewer.permissions, "members.manage"])
    const impact = await b.api.members.impact(tanaka, ito.id)
    const removed = unwrap(await b.api.members.remove(tanaka, { memberId: ito.id, expectedVersion: ito.version }, op()))
    expect(impact.ownedCustomers).toBe(visible)
    expect(removed.unassignedCustomers).toBe(visible)
    // 処理は、閲覧を限った顧客を含む、すべての担当の顧客に行う
    expect(b.control.data().customers.some((c) => c.workspaceId === WORKSPACE_HQ && c.ownerId === "usr_ito")).toBe(false)
    // 業務イベントの文に、件数を含めない
    const event = b.control.data().events.find((e) => e.type === "member.removed")!
    expect(event.summary).not.toMatch(/\d+ ?件/)
  })

  test("data change events do not carry record IDs", async () => {
    const b = as("usr_sato")
    const events: unknown[] = []
    b.subscribe((e) => {
      if (e.type === "data") events.push(e)
    })
    const restricted = b.control.data().customers.find((c) => c.workspaceId === WORKSPACE_HQ && c.restricted)!
    unwrap(await b.api.customers.update(sato, { id: restricted.id, expectedVersion: restricted.version, patch: { note: "知らせの検品" } }, op()))
    expect(events.length).toBeGreaterThan(0)
    expect(JSON.stringify(events)).not.toContain(restricted.id)
    expect(events[0]).toEqual({ type: "data", workspaceId: WORKSPACE_HQ, entity: "customer", origin: "request" })
  })

  test("after the session was lost, a resend with another password is unverifiable; the applied status says only that the first request was processed", async () => {
    const b = as("usr_sato")
    const id = op()
    b.control.failNext("auth.change-password", "network-after")
    await errorOf(b.api.auth.changePassword({ userId: "usr_sato", newPassword: "first-pass-2026" }, id))
    b.control.expireSession()
    // セッションを失っている間は、内容（パスワード）が同じかどうかを答えない（どちらも unverifiable）
    for (const newPassword of ["first-pass-2026", "second-pass-2026"]) {
      const error = await errorOf(b.api.auth.changePassword({ userId: "usr_sato", newPassword }, id))
      expect(error).toMatchObject({ code: "unverifiable", outcome: "unknown" })
      expect((error as Error).message).not.toContain("pass-2026")
    }
    // ログインし直した後の照会の applied は、その operationId の要求（最初のパスワード）が処理されたことだけを示す。
    // 別のパスワードで送り直した要求は、処理されていない。内容を変えた要求には、新しい operationId を使う
    b.control.signInAs("usr_sato")
    expect(await b.api.operations.status({ userId: "usr_sato" }, id.operationId)).toMatchObject({ state: "applied" })
    expect(b.control.data().credentials["hanako.sato@example.com"].password).toBe("first-pass-2026")
    expect(await b.api.auth.changePassword({ userId: "usr_sato", newPassword: "second-pass-2026" }, id)).toMatchObject({ outcome: "rejected", code: "operation-id-reused" })
    expect(await b.api.auth.changePassword({ userId: "usr_sato", newPassword: "second-pass-2026" }, op())).toMatchObject({ outcome: "succeeded", replayed: false })
    expect(b.control.data().credentials["hanako.sato@example.com"].password).toBe("second-pass-2026")
  })

  test("removing a member leaves the same event text and the same notices whether or not the member owned restricted customers", async () => {
    // 伊藤が、閲覧を限った顧客だけを担当している場合と、顧客を担当していない場合を比べる
    const run = async (keep: "restricted-only" | "none") => {
      const b = as("usr_tanaka")
      const data = b.control.data()
      const viewer = data.roles.find((r) => r.id === "rol_hq_viewer")!
      b.control.setRolePermissions("rol_hq_viewer", [...viewer.permissions, "members.manage"])
      for (const c of data.customers.filter((x) => x.workspaceId === WORKSPACE_HQ && x.ownerId === "usr_ito")) {
        if (keep === "none" || !c.restricted) b.control.updateCustomer(c.id, { ownerId: null })
      }
      const owned = b.control.data().customers.filter((c) => c.workspaceId === WORKSPACE_HQ && c.ownerId === "usr_ito")
      const ito = b.control.data().members.find((m) => m.userId === "usr_ito" && m.workspaceId === WORKSPACE_HQ)!
      const notices: string[] = []
      b.subscribe((e) => {
        if (e.type === "data") notices.push(e.entity)
      })
      const version = b.control.data().dataVersions[WORKSPACE_HQ]
      const impact = await b.api.members.impact(tanaka, ito.id)
      const removed = unwrap(await b.api.members.remove(tanaka, { memberId: ito.id, expectedVersion: ito.version }, op()))
      const event = b.control.data().events.find((e) => e.type === "member.removed")!
      return { owned: owned.length, impact: impact.ownedCustomers, removed: removed.unassignedCustomers, summary: event.summary, notices, versions: b.control.data().dataVersions[WORKSPACE_HQ] - version }
    }
    const restrictedOnly = await run("restricted-only")
    const none = await run("none")
    expect(restrictedOnly.owned).toBeGreaterThan(0)
    expect(none.owned).toBe(0)
    // 田中（閲覧を限った顧客を閲覧できない）に見えるものは、どちらの場合も同じ
    expect({ ...restrictedOnly, owned: 0 }).toEqual(none)
    expect(none).toMatchObject({ impact: 0, removed: 0, notices: ["member", "customer"], versions: 2 })
  })

  test("notification and job events carry no record IDs either", async () => {
    const b = as("usr_sato")
    const events: unknown[] = []
    b.subscribe((e) => {
      if (e.type === "notification" || e.type === "job") events.push(e)
    })
    // 取り込みを始めて、終わらせる：ジョブの知らせと、開始した利用者への通知の知らせが出る
    const job = unwrap(await b.api.imports.start(sato, { rows: [{ row: 2, values: { name: "株式会社知らせの検品" } }], options: { duplicates: "skip", mode: "partial", fileName: "events.csv" } }, op()))
    b.clock.advance(JOB_STEP_MS * 3)
    expect((await b.api.imports.get(sato, job.id))?.job.state).toBe("succeeded")
    const kinds = new Set(events.map((e) => (e as { type: string }).type))
    expect([...kinds].sort()).toEqual(["job", "notification"])
    for (const event of events) {
      expect(event).toEqual({ type: (event as { type: string }).type, workspaceId: WORKSPACE_HQ })
    }
    expect(JSON.stringify(events)).not.toContain(job.id)
  })
})
