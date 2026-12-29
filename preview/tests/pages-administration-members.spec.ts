import { expect, test, type Locator, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { openedOverlay } from "./helpers"
import { collectPageErrors } from "./page-errors"
import { pressWhileRuleErrorAppears, tapWhileRuleErrorAppears } from "./rule-error-layout"

// Administration / Member Management の検品（#/pages-member-management）。
// 模擬のバックエンドは window.__fdReference から操作する。応答の順序は保留と解放、失敗は failNext で起こす（固定の時間で待たない）。
// 機能の検品は desktop の project で行う（mobile と 320px の表示は、別の検品で確かめる）。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
    // click が続かないタップの pointerup と、次の pointerdown の時刻（performance.now()）
    __fdPressTimes?: { up?: number; down?: number }
  }
}

const BASE = "#/pages-member-management"

async function open(page: Page, hash = BASE) {
  await page.goto(`/${hash}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("members-count")).toHaveText(/^\d+件$/)
}

const row = (page: Page, name: string) => page.getByTestId("members-list").getByRole("row").filter({ hasText: name })
const data = (page: Page) => page.evaluate(() => window.__fdReference!.control.data())

// 照会の応答を保留したまま実際のフレームを 1 回進める。その後、応答解放直後にも DOM commit より前の
// フレームを明示的に実行する。共有 requestAnimationFrame の「最初の呼び出し元」は判定に使わない。
async function releaseSheetCheckAfterEarlyFrames(page: Page) {
  await page.evaluate(async () => {
    const control = window.__fdReference!.control
    const notice = () => document.querySelector('[data-testid="members-sheet-notice"]')
    if (control.held().filter((h) => h.kind === "operations.status").length !== 1 || notice()) throw new Error("Status response must be held without a Sheet notice")
    await new Promise<void>((resolve, reject) => requestAnimationFrame(() => {
      if (notice()) reject(new Error("Sheet notice committed while the status response was held"))
      else resolve()
    }))
    if (control.held().filter((h) => h.kind === "operations.status").length !== 1) throw new Error("Status response was released before the held frame")

    const original = window.requestAnimationFrame
    let earlyFrames = 0
    window.requestAnimationFrame = (callback) => {
      // 応答後に予約されたフレームも、結果の DOM がまだない間は同期的に実行する。
      // 旧実装の一度だけの RAF フォーカスが commit より先に走る条件を作る。
      if (!notice() && earlyFrames < 16) {
        earlyFrames++
        callback(performance.now())
        return 0
      }
      return original.call(window, callback)
    }
    try {
      control.unhold("operations.status")
      const released = control.release({ kind: "operations.status" })
      await new Promise<void>((resolve, reject) => requestAnimationFrame(() => {
        if (notice()) reject(new Error("The explicit post-response frame ran after the Sheet notice commit"))
        else resolve()
      }))
      if (await released !== 1) throw new Error("Expected exactly one released status response")
    } finally {
      window.requestAnimationFrame = original
    }
  })
}

async function switchUser(page: Page, userId: string) {
  await page.evaluate((id) => window.__fdReference!.control.signInAs(id), userId)
}

// 検証用の操作のパネルで組織を切り替える（ほかの場所での切り替えを再現する）。モーダルの Dialog の表示中も切り替えるため、
// 開いていない details は evaluate で開き、選択は force で行う（Dialog の外の操作を、利用者の操作としてではなく再現する）
async function switchWorkspace(page: Page, workspaceId: string) {
  await page.getByTestId("reference-verify").evaluate((d) => ((d as HTMLDetailsElement).open = true))
  await page.getByTestId("reference-verify-workspace").selectOption(workspaceId, { force: true })
}

async function openRoleDialog(page: Page, name: string) {
  await row(page, name).getByRole("button", { name: `${name}の操作` }).click()
  await page.getByRole("menuitem", { name: "ロールを変更" }).click({ scroll: "none" })
  return page.getByTestId("members-role-dialog")
}

test.describe("member management", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "機能の検品は desktop で行う"))

  test("shows the organization, members and invitations with distinct states", async ({ page }) => {
    await open(page)
    await expect(page.getByRole("heading", { level: 1, name: "メンバー" })).toBeVisible()
    await expect(page.getByTestId("members-organization")).toHaveText("本社営業部")
    const d = await data(page)
    const members = d.members.filter((m) => m.workspaceId === "ws_hq").length
    const invitations = d.invitations.filter((i) => i.workspaceId === "ws_hq" && i.status === "pending").length
    await expect(page.getByTestId("members-count")).toHaveText(`${members + invitations}件`)
    await expect(row(page, "小林 直樹")).toContainText("利用停止")
    await expect(row(page, "yuki.kato@example.com")).toContainText("招待中")
    await expect(row(page, "ren.yoshida@example.com")).toContainText("期限切れ")
    // 取り消した招待は一覧に出さない。九州支店のメンバーは出さない
    await expect(page.getByTestId("members-list")).not.toContainText("mio.yamada@example.com")
    await expect(page.getByTestId("members-list")).not.toContainText("渡辺 さくら")
    // 自分の行には、ロールと所属を変える操作を置かない
    await expect(row(page, "佐藤 花子")).toContainText("（自分）")
    await expect(row(page, "佐藤 花子").getByRole("button", { name: /の操作$/ })).toHaveCount(0)
  })

  test("filters by state and role, keeps the search term out of the URL", async ({ page }) => {
    await open(page)
    await page.getByTestId("members-filter-status").click()
    await page.getByRole("option", { name: "招待中" }).click({ scroll: "none" })
    await expect(page.getByTestId("members-count")).toHaveText("1件")
    await expect(page).toHaveURL(/statuses=invited/)
    await page.getByTestId("members-clear").click()
    await page.getByTestId("members-filter-role").click()
    await page.getByRole("option", { name: "メンバー", exact: true }).click({ scroll: "none" })
    await expect(page.getByTestId("members-count")).toHaveText("3件")
    await expect(page).toHaveURL(/roleIds=rol_hq_member/)
    await page.getByTestId("members-clear").click()
    await page.getByTestId("members-search").fill("takahashi")
    await expect(page.getByTestId("members-count")).toHaveText("1件")
    await expect(row(page, "高橋 健")).toBeVisible()
    expect(page.url()).not.toContain("takahashi")
    // 0 件と未登録を区別する
    await page.getByTestId("members-search").fill("該当のない名前")
    await expect(page.getByText("条件に一致するメンバーはいません")).toBeVisible()
  })

  test("invites a member with validation and duplicate checks (mock invitation)", async ({ page }) => {
    await open(page)
    await page.getByTestId("members-invite").click()
    const dialog = page.getByTestId("members-invite-dialog")
    await expect(dialog).toContainText("模擬の招待のため、実際のメールは送りません")
    // 未入力の間は招待できない（理由をボタンの近くに示す。押せないボタンを押させない）
    await expect(dialog.getByTestId("members-invite-submit")).toHaveAttribute("aria-disabled", "true")
    await expect(dialog.getByTestId("members-invite-notice")).toContainText("2 項目")
    await dialog.getByTestId("members-invite-email").fill("not-an-email")
    await dialog.getByTestId("members-invite-email").blur()
    await expect(dialog.getByTestId("members-invite-email-error")).toContainText("メールアドレスの形式で入力してください")
    await dialog.getByTestId("members-invite-email").fill("hanako.sato@example.com")
    await dialog.getByTestId("members-invite-role-rol_hq_viewer").click()
    await dialog.getByTestId("members-invite-submit").click()
    await expect(dialog.getByTestId("members-invite-email-error")).toHaveText("このメールアドレスのメンバーがいます")
    await dialog.getByTestId("members-invite-email").fill("YUKI.KATO@example.com")
    await dialog.getByTestId("members-invite-submit").click()
    await expect(dialog.getByTestId("members-invite-email-error")).toHaveText("このメールアドレスは招待中です")
    await dialog.getByTestId("members-invite-email").fill("new.person@example.com")
    await dialog.getByTestId("members-invite-submit").click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText("new.person@example.comを招待しました")).toBeVisible()
    await expect(row(page, "new.person@example.com")).toContainText("招待中")
    const outbox = await page.evaluate(() => window.__fdReference!.control.outbox("new.person@example.com"))
    expect(outbox).toHaveLength(1)
    const events = (await data(page)).events.filter((e) => e.type === "member.invited" && e.summary.includes("new.person@example.com"))
    expect(events).toHaveLength(1)
  })

  test("changes a role after showing the change in operations, and reflects it to the member's access", async ({ page }) => {
    await open(page)
    const dialog = await openRoleDialog(page, "高橋 健")
    await expect(dialog.getByTestId("members-role-submit")).toBeDisabled()
    await dialog.getByTestId("members-role-option-rol_hq_viewer").click()
    await expect(dialog.getByTestId("members-role-changes-removed")).toContainText("顧客を登録")
    await expect(dialog.getByTestId("members-role-changes-removed")).toContainText("顧客を取り込む")
    await dialog.getByTestId("members-role-submit").click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText("高橋 健のロールを閲覧者に変更しました")).toBeVisible()
    await expect(row(page, "高橋 健")).toContainText("閲覧者")
    const d = await data(page)
    expect(d.events.filter((e) => e.type === "member.role-changed" && e.target?.label === "高橋 健")).toHaveLength(1)
    expect(d.notifications.some((n) => n.userId === "usr_takahashi" && n.title.includes("閲覧者"))).toBe(true)
    // 接続点：対象の利用者の次の要求から、変更後の権限になる（Data Management と Analytics の保護の検品に使える）
    const grants = await page.evaluate(async () => {
      const b = window.__fdReference!
      b.control.signInAs("usr_takahashi")
      return (await b.api.access.get({ userId: "usr_takahashi", workspaceId: "ws_hq" })).permissions
    })
    expect(grants).not.toContain("customers.create")
    expect(grants).toContain("customers.view")
  })

  test("requires re-authentication to grant the owner role", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.clearRecentAuthentication())
    const dialog = await openRoleDialog(page, "鈴木 一郎")
    await dialog.getByTestId("members-role-option-rol_hq_owner").click()
    await dialog.getByTestId("members-role-submit").click()
    const reauth = page.getByTestId("members-reauth")
    await expect(reauth).toBeVisible()
    // 再認証へ進むときに、ロールの変更の Dialog を閉じる（続きの結果を、モーダルの後ろに隠さない）
    await expect(dialog).toBeHidden()
    await reauth.getByTestId("members-reauth-input").fill("wrong-password")
    await reauth.getByTestId("members-reauth-submit").click()
    await expect(reauth.getByTestId("members-reauth-error")).toHaveText("パスワードが正しくありません")
    const password = await page.evaluate(() => window.__fdReference!.demo.password)
    await reauth.getByTestId("members-reauth-input").fill(password)
    await reauth.getByTestId("members-reauth-submit").click()
    await expect(reauth).toBeHidden()
    await expect(row(page, "鈴木 一郎")).toContainText("所有者")
  })

  test("the mock service rejects self change, escalation and losing the last owner regardless of the UI", async ({ page }) => {
    await open(page)
    const results = await page.evaluate(async () => {
      const b = window.__fdReference!
      const d = b.control.data()
      const mem = (u: string) => d.members.find((m) => m.userId === u && m.workspaceId === "ws_hq")!
      const hq = (u: string) => ({ userId: u, workspaceId: "ws_hq" })
      const self = await b.api.members.changeRole(hq("usr_sato"), { memberId: mem("usr_sato").id, roleId: "rol_hq_viewer", expectedVersion: mem("usr_sato").version }, { operationId: "t-self" })
      b.control.signInAs("usr_suzuki")
      const owner = await b.api.members.changeRole(hq("usr_suzuki"), { memberId: mem("usr_takahashi").id, roleId: "rol_hq_owner", expectedVersion: mem("usr_takahashi").version }, { operationId: "t-owner" })
      const last = await b.api.members.deactivate(hq("usr_suzuki"), { memberId: mem("usr_sato").id, expectedVersion: mem("usr_sato").version }, { operationId: "t-last" })
      // ほかの組織のメンバー（九州支店）は、見つからないものとして扱う
      const other = d.members.find((m) => m.workspaceId === "ws_kyushu")!
      const foreign = await b.api.members.deactivate(hq("usr_suzuki"), { memberId: other.id, expectedVersion: other.version }, { operationId: "t-foreign" })
      return [self, owner, last, foreign].map((r) => (r.outcome === "rejected" ? r.code : r.outcome))
    })
    expect(results).toEqual(["self-role-change", "owner-required", "last-owner", "member-not-found"])
  })

  test("an administrator cannot pick the owner role or roles with permissions they lack", async ({ page }) => {
    await open(page)
    await switchUser(page, "usr_suzuki")
    await expect(row(page, "鈴木 一郎")).toContainText("（自分）")
    const dialog = await openRoleDialog(page, "高橋 健")
    const owner = dialog.getByTestId("members-role-option-rol_hq_owner")
    await expect(owner).toContainText("所有者のロールは、所有者だけが付与できます")
    await expect(owner.getByRole("radio")).toBeDisabled()
  })

  test("removing from the organization keeps the account; revoking an invitation is a separate operation", async ({ page }) => {
    await open(page)
    await row(page, "小林 直樹").getByRole("button", { name: "小林 直樹の操作" }).click()
    await page.getByRole("menuitem", { name: "組織から除外" }).click({ scroll: "none" })
    const confirm = page.getByTestId("members-confirm")
    await expect(confirm).toContainText("アカウントは削除されません")
    await confirm.getByRole("button", { name: "組織から除外" }).click()
    await expect(confirm).toBeHidden()
    await expect(row(page, "小林 直樹")).toHaveCount(0)
    let d = await data(page)
    expect(d.users.some((u) => u.id === "usr_kobayashi")).toBe(true)
    expect(d.members.some((m) => m.userId === "usr_kobayashi")).toBe(false)
    expect(d.events.filter((e) => e.type === "member.removed" && e.target?.label === "小林 直樹")).toHaveLength(1)

    await row(page, "yuki.kato@example.com").getByRole("button", { name: "yuki.kato@example.comの操作" }).click()
    await page.getByRole("menuitem", { name: "招待を取り消す" }).click({ scroll: "none" })
    await expect(confirm).toContainText("招待のリンクは使えなくなります")
    await confirm.getByRole("button", { name: "招待を取り消す" }).click()
    await expect(row(page, "yuki.kato@example.com")).toHaveCount(0)
    d = await data(page)
    expect(d.invitations.find((i) => i.email === "yuki.kato@example.com")?.status).toBe("revoked")
    expect(d.events.filter((e) => e.type === "member.invitation-revoked")).toHaveLength(1)
  })

  test("an unknown result blocks other changes until checked, and is not sent twice", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.change-role", "network-after"))
    const dialog = await openRoleDialog(page, "高橋 健")
    await dialog.getByTestId("members-role-option-rol_hq_viewer").click()
    await dialog.getByTestId("members-role-submit").click()
    // 結果が不明：Dialog を閉じずに知らせ、もう一度変更するボタンを置かない
    await expect(dialog.getByTestId("members-role-unknown")).toContainText("ロールが変更されたかを確認できていません")
    await expect(dialog.getByTestId("members-role-submit")).toHaveCount(0)
    await expect(page.getByTestId("members-unknown")).toContainText("高橋 健のロールの変更が完了したかを確認できていません")
    // 結果が不明の間は、ほかの変更を始めない（理由を示す）
    await expect(page.getByTestId("members-invite")).toHaveAttribute("aria-disabled", "true")
    await expect(page.getByTestId("members").getByText("ロールの変更の状態を確認するまで、ほかの変更はできません").first()).toBeVisible()
    await dialog.getByTestId("members-role-check").click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId("members-notice")).toHaveText("高橋 健のロールの変更は完了していました。")
    await expect(row(page, "高橋 健")).toContainText("閲覧者")
    const changes = (await data(page)).events.filter((e) => e.type === "member.role-changed" && e.target?.label === "高橋 健")
    expect(changes).toHaveLength(1)
    // 認可の版が進む（開いているほかの画面は、この版の変化で権限を取得し直す）
    const revision = await page.evaluate(() => window.__fdReference!.control.data().authzRevisions.ws_hq)
    expect(revision).toBeGreaterThan(1)
    await expect(page.getByTestId("members-invite")).not.toHaveAttribute("aria-disabled", "true")
  })

  test("a request that did not arrive is sent again with the same operation id", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.deactivate", "network-before"))
    await row(page, "田中 美咲").getByRole("button", { name: "田中 美咲の操作" }).click()
    await page.getByRole("menuitem", { name: "利用を停止" }).click({ scroll: "none" })
    const confirm = page.getByTestId("members-confirm")
    await confirm.getByRole("button", { name: "利用を停止" }).click()
    await expect(confirm).toContainText("応答を受け取れませんでした")
    // 結果が不明の後は、実行のボタンを置かない（閉じるだけ）
    await expect(confirm.getByRole("button", { name: "利用を停止" })).toHaveCount(0)
    await confirm.getByRole("button", { name: "閉じる" }).click()
    await page.getByTestId("members-check").click()
    await expect(page.getByTestId("members-notice")).toHaveText("田中 美咲の利用の停止は行われていませんでした。もう一度実行できます。")
    await row(page, "田中 美咲").getByRole("button", { name: "田中 美咲の操作" }).click()
    await page.getByRole("menuitem", { name: "利用を停止" }).click({ scroll: "none" })
    await confirm.getByRole("button", { name: "利用を停止" }).click()
    await expect(row(page, "田中 美咲")).toContainText("利用停止")
    expect((await data(page)).events.filter((e) => e.type === "member.deactivated" && e.target?.label === "田中 美咲")).toHaveLength(1)
    const ids = await page.evaluate(() => window.__fdReference!.control.requests("members.deactivate").map((r) => r.operationId))
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
  })

  test("a version conflict is rejected and the list is fetched again", async ({ page }) => {
    await open(page)
    await row(page, "田中 美咲").getByRole("button", { name: "田中 美咲の操作" }).click()
    await page.getByRole("menuitem", { name: "利用を停止" }).click({ scroll: "none" })
    // 確認を表示している間に、ほかの管理者が同じメンバーを変更した
    await page.evaluate(() => window.__fdReference!.control.setMemberStatus("ws_hq", "usr_tanaka", "deactivated"))
    const confirm = page.getByTestId("members-confirm")
    await confirm.getByRole("button", { name: "利用を停止" }).click()
    // 確認は古い版を持つため閉じ、一覧の上に理由を示す。一覧は取得し直す
    await expect(confirm).toBeHidden()
    await expect(page.getByTestId("members-alert")).toContainText("ほかの場所で変更されていたため")
    await expect(row(page, "田中 美咲")).toContainText("利用停止")
    expect((await data(page)).events.filter((e) => e.type === "member.deactivated" && e.target?.label === "田中 美咲")).toHaveLength(0)
  })

  test("bulk role change fixes the targets and shows a partial result", async ({ page }) => {
    await open(page)
    await row(page, "高橋 健").getByRole("checkbox").check()
    await row(page, "田中 美咲").getByRole("checkbox").check()
    await page.getByTestId("members-bulk-role").click()
    await page.getByTestId("members-bulk-role-rol_hq_viewer").click({ scroll: "none" })
    const confirm = page.getByTestId("members-bulk-confirm")
    await expect(confirm.getByTestId("members-bulk-targets")).toContainText("高橋 健")
    await expect(confirm.getByTestId("members-bulk-targets")).toContainText("田中 美咲")
    // 確認の表示中に、ほかの管理者が田中 美咲を組織から除外した（対象は、選んだ時点の 2 人に固定している）
    await page.evaluate(async () => {
      const b = window.__fdReference!
      const m = b.control.data().members.find((x) => x.userId === "usr_tanaka" && x.workspaceId === "ws_hq")!
      await b.api.members.remove({ userId: "usr_sato", workspaceId: "ws_hq" }, { memberId: m.id, expectedVersion: m.version }, { operationId: "t-remove-tanaka" })
    })
    // 一覧が届くと、確認が示す内容（田中 美咲の今のロール）が変わる。確かめてから実行する
    await expect(confirm.getByTestId("members-bulk-targets")).toContainText("現在のロールを確認できない人から閲覧者（田中 美咲）")
    const run = confirm.getByRole("button", { name: "2人のロールを変更" })
    await expect(run).toBeDisabled()
    await confirm.getByRole("button", { name: "変更後の内容を確かめました" }).click()
    await run.click()
    const result = page.getByTestId("members-bulk-result")
    await expect(result).toContainText("田中 美咲")
    await expect(result).toContainText("メンバーが見つかりません")
    await expect(row(page, "高橋 健")).toContainText("閲覧者")
  })

  test("owners and the owner role are excluded from bulk changes", async ({ page }) => {
    await open(page)
    await switchUser(page, "usr_suzuki")
    await expect(row(page, "鈴木 一郎")).toContainText("（自分）")
    // 所有者のメンバーは、一括の対象に選べない（所有者でない人は選べる）
    await expect(row(page, "高橋 健").getByRole("checkbox")).toBeEnabled()
    await expect(row(page, "佐藤 花子").getByRole("checkbox")).toBeDisabled()
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato"))
    await expect(row(page, "佐藤 花子")).toContainText("（自分）")
    await row(page, "高橋 健").getByRole("checkbox").check()
    await page.getByTestId("members-bulk-role").click()
    // 所有者のロールは、一括では付与しない
    const owner = page.getByTestId("members-bulk-role-rol_hq_owner")
    await expect(owner).toContainText("1 人ずつ変更してください")
    await expect(owner).toHaveAttribute("aria-disabled", "true")
    // 模擬のサービスも、所有者が関わる一括の変更を、直近の再認証がなければ対象ごとに拒否する（実行しない）
    const codes = await page.evaluate(async () => {
      const b = window.__fdReference!
      b.control.clearRecentAuthentication()
      const m = b.control.data().members.find((x) => x.userId === "usr_takahashi" && x.workspaceId === "ws_hq")!
      const r = await b.api.members.bulkChangeRole({ userId: "usr_sato", workspaceId: "ws_hq" }, { memberIds: [m.id], roleId: "rol_hq_owner" }, { operationId: "t-bulk-owner" })
      return r.outcome === "batch" ? r.items.map((i) => i.code) : [r.outcome]
    })
    expect(codes).toEqual(["reauthentication-required"])
    expect((await data(page)).members.find((m) => m.userId === "usr_takahashi" && m.workspaceId === "ws_hq")?.roleId).toBe("rol_hq_member")
  })

  test("a member who becomes an owner after being selected is removed from the bulk selection", async ({ page }) => {
    await open(page)
    await row(page, "高橋 健").getByRole("checkbox").check()
    await row(page, "田中 美咲").getByRole("checkbox").check()
    // 選んだ後に、ほかの所有者が高橋 健を所有者にした（一覧は知らせで取得し直す）
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_takahashi", "rol_hq_owner"))
    await expect(row(page, "高橋 健")).toContainText("所有者")
    await expect(row(page, "高橋 健").getByRole("checkbox")).not.toBeChecked()
    await expect(row(page, "田中 美咲").getByRole("checkbox")).toBeChecked()
    await page.getByTestId("members-bulk-role").click()
    await page.getByTestId("members-bulk-role-rol_hq_member").click({ scroll: "none" })
    const targets = page.getByTestId("members-bulk-confirm").getByTestId("members-bulk-targets")
    await expect(targets).toContainText("田中 美咲")
    await expect(targets).not.toContainText("高橋 健")
  })

  test("retrying failed rows does not send members who became owners", async ({ page }) => {
    await open(page)
    // 要求の全体が拒否される（どの行も処理されていない。再試行できる）
    await page.evaluate(() => window.__fdReference!.control.failNext("members.bulk-change-role", "rejected"))
    await row(page, "高橋 健").getByRole("checkbox").check()
    await row(page, "田中 美咲").getByRole("checkbox").check()
    await page.getByTestId("members-bulk-role").click()
    await page.getByTestId("members-bulk-role-rol_hq_viewer").click({ scroll: "none" })
    await page.getByTestId("members-bulk-confirm").getByRole("button", { name: "2人のロールを変更" }).click()
    const result = page.getByTestId("members-bulk-result")
    await expect(result.getByRole("button", { name: /再試行/ })).toBeVisible()
    // その後、高橋 健が所有者になった
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_takahashi", "rol_hq_owner"))
    await expect(row(page, "高橋 健")).toContainText("所有者")
    await result.getByRole("button", { name: /再試行/ }).click()
    await expect(row(page, "田中 美咲")).toContainText("閲覧者")
    await expect(result).toContainText("所有者は、一括では変更しません")
    // 高橋 健は送らない（所有者のまま）
    expect((await data(page)).members.find((m) => m.userId === "usr_takahashi" && m.workspaceId === "ws_hq")?.roleId).toBe("rol_hq_owner")
    // 2 回目の要求は、田中 美咲だけを送る
    const sent = await page.evaluate(() => window.__fdReference!.control.requests("members.bulk-change-role").map((r) => JSON.stringify(r.payload ?? null)))
    expect(sent).toHaveLength(2)
    const d = await data(page)
    const takahashi = d.members.find((m) => m.userId === "usr_takahashi" && m.workspaceId === "ws_hq")!.id
    const tanaka = d.members.find((m) => m.userId === "usr_tanaka" && m.workspaceId === "ws_hq")!.id
    expect(sent[1]).toContain(tanaka)
    expect(sent[1]).not.toContain(takahashi)
    // 高橋 健は、再試行の対象に残らない（retryable: false）
    await expect(result.getByRole("button", { name: /再試行/ })).toHaveCount(0)
  })

  test("an unknown retry is checked with the members actually sent, not with the skipped owner", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.bulk-change-role", "rejected"))
    await row(page, "高橋 健").getByRole("checkbox").check()
    await row(page, "田中 美咲").getByRole("checkbox").check()
    await page.getByTestId("members-bulk-role").click()
    await page.getByTestId("members-bulk-role-rol_hq_viewer").click({ scroll: "none" })
    await page.getByTestId("members-bulk-confirm").getByRole("button", { name: "2人のロールを変更" }).click()
    const result = page.getByTestId("members-bulk-result")
    await expect(result.getByRole("button", { name: /再試行/ })).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_takahashi", "rol_hq_owner"))
    await expect(row(page, "高橋 健")).toContainText("所有者")
    // 再試行（田中 美咲だけを送る）の応答が届かない
    await page.evaluate(() => window.__fdReference!.control.failNext("members.bulk-change-role", "network-after"))
    await result.getByRole("button", { name: /再試行/ }).click()
    await expect(result.getByRole("button", { name: "状態を確認" })).toBeVisible()
    await result.getByRole("button", { name: "状態を確認" }).click()
    // 照会は送った人（田中 美咲）で行い、完了に移る。送らなかった高橋 健は「所有者は、一括では変更しません」のまま
    await expect(row(page, "田中 美咲")).toContainText("閲覧者")
    await expect(result).toContainText("所有者は、一括では変更しません")
    // 「状態を確認」は、同じ位置に止めて残す（ボタンを動かさない）
    await expect(result.getByRole("button", { name: "状態を確認" })).toHaveAttribute("aria-disabled", "true")
    // 押したボタンが使えなくなった。失敗（所有者）が残るため、結果の表示へフォーカスを移す
    await expect(page.getByTestId("members-bulk-result")).toBeFocused()
    expect((await data(page)).members.find((m) => m.userId === "usr_takahashi" && m.workspaceId === "ws_hq")?.roleId).toBe("rol_hq_owner")
  })

  test("demoting an owner one by one asks for re-authentication", async ({ page }) => {
    await open(page)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.setMemberRole("ws_hq", "usr_takahashi", "rol_hq_owner")
      c.clearRecentAuthentication()
    })
    await expect(row(page, "高橋 健")).toContainText("所有者")
    const dialog = await openRoleDialog(page, "高橋 健")
    await dialog.getByTestId("members-role-option-rol_hq_member").click()
    await dialog.getByTestId("members-role-submit").click()
    const reauth = page.getByTestId("members-reauth")
    await expect(reauth).toBeVisible()
    const password = await page.evaluate(() => window.__fdReference!.demo.password)
    await reauth.getByTestId("members-reauth-input").fill(password)
    await reauth.getByTestId("members-reauth-submit").click()
    await expect(row(page, "高橋 健")).toContainText("メンバー")
    await expect(row(page, "高橋 健")).not.toContainText("所有者")
  })

  test("A → B → A shows only the current organization and closes toasts from the previous one", async ({ page }) => {
    await open(page)
    const dialog = await openRoleDialog(page, "高橋 健")
    await dialog.getByTestId("members-role-option-rol_hq_viewer").click()
    await dialog.getByTestId("members-role-submit").click()
    const toast = page.getByText("高橋 健のロールを閲覧者に変更しました")
    await expect(toast).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.hold("members.list"))
    await switchWorkspace(page, "ws_kyushu")
    await expect(toast).toBeHidden()
    await expect(page.getByTestId("members-organization")).toHaveText("九州支店")
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.workspaceId === "ws_kyushu").length)).toBeGreaterThan(0)
    await switchWorkspace(page, "ws_hq")
    await expect(page.getByTestId("members-organization")).toHaveText("本社営業部")
    // 本社営業部の応答を先に、九州支店の応答を後に解放する（後から届いた前の組織の応答を表示しない）
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("members.list")
      await c.release({ workspaceId: "ws_hq" })
    })
    await expect(row(page, "高橋 健")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.release({ workspaceId: "ws_kyushu" }))
    await expect(row(page, "高橋 健")).toBeVisible()
    await expect(page.getByTestId("members-list")).not.toContainText("渡辺 さくら")
    await expect(page.getByTestId("members-list")).not.toContainText("山本 翔")
  })

  test("a viewer sees the list without management actions", async ({ page }) => {
    await open(page)
    await switchUser(page, "usr_tanaka")
    await expect(row(page, "田中 美咲")).toContainText("（自分）")
    await expect(page.getByTestId("members-invite")).toHaveCount(0)
    await expect(page.getByRole("button", { name: /の操作$/ })).toHaveCount(0)
    // 閲覧者はロールを閲覧できない（ロールの絞り込みと「できる操作を見る」を出さない）
    await expect(page.getByTestId("members-filter-role")).toHaveCount(0)
  })

  test("hides the protected list while re-checking permissions and removes actions after losing them", async ({ page }) => {
    await open(page)
    await switchUser(page, "usr_suzuki")
    await expect(page.getByTestId("members-invite")).toBeVisible()
    // 判定は製品の画面（data-testid="members"）に限る。検証用の操作のパネルは製品の画面の外にあり、利用者全員の氏名を <option> に持つ
    const product = page.getByTestId("members")
    const name = product.getByText("高橋 健", { exact: true })
    const email = product.getByText("ken.takahashi@example.com")
    // 行の操作のボタン。表示しているものだけを数える（非表示の領域の中に残っていても数えない）
    const visibleActions = product.getByRole("button", { name: /の操作$/, includeHidden: true }).filter({ visible: true })
    // 保護された一覧（氏名、メールアドレス、行の操作）を表示してから、権限の再確認を起こす。
    // 読み込み中の一覧ではなく、表示していた一覧を、再確認の間に隠すことを確かめる
    await expect(row(page, "高橋 健")).toBeVisible()
    await expect(name).toBeVisible()
    await expect(email).toBeVisible()
    await expect(visibleActions.first()).toBeVisible()
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("access.get")
      c.setMemberRole("ws_hq", "usr_suzuki", "rol_hq_viewer")
    })
    // 権限の応答を保留している（再確認が終わらない）。以下の判定は、解放するまでの間に行う
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.kind === "access.get").length)).toBeGreaterThan(0)
    await expect(page.getByTestId("members-access-pending")).toHaveText("最新の権限を確認しています")
    // 保護された内容（氏名、メールアドレス）と行の操作を表示しない
    await expect(name).toBeHidden()
    await expect(email).toBeHidden()
    await expect(visibleActions).toHaveCount(0)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.release()
      c.unhold("access.get")
    })
    await expect(page.getByTestId("members-list")).toBeVisible()
    await expect(page.getByTestId("members-invite")).toHaveCount(0)
    // 閲覧者として一覧を表示し、行の操作を出さない
    await expect(row(page, "高橋 健")).toBeVisible()
    await expect(visibleActions).toHaveCount(0)
  })

  test("opens the member given by a notification target and links to the role", async ({ page }) => {
    const d = await (async () => {
      await open(page)
      return data(page)
    })()
    const tanaka = d.members.find((m) => m.userId === "usr_tanaka" && m.workspaceId === "ws_hq")!
    await open(page, `${BASE}?route=admin.members&open=${tanaka.id}`)
    const sheet = page.getByTestId("members-sheet")
    await openedOverlay(sheet)
    await expect(sheet.getByRole("heading", { name: "田中 美咲" })).toBeVisible()
    await sheet.getByTestId("members-sheet-open-role").click()
    await expect(page.getByRole("heading", { level: 1, name: "ロール" })).toBeVisible()
    await expect(page.getByRole("heading", { level: 2, name: "閲覧者" })).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId("members-sheet").getByRole("heading", { name: "田中 美咲" })).toBeVisible()
  })

  test("an invitation toast from the previous organization is closed after switching", async ({ page }) => {
    await open(page)
    await page.getByTestId("members-invite").click()
    const dialog = page.getByTestId("members-invite-dialog")
    await dialog.getByTestId("members-invite-email").fill("toast.check@example.com")
    await dialog.getByTestId("members-invite-role-rol_hq_viewer").click()
    await dialog.getByTestId("members-invite-submit").click()
    const toast = page.getByText("toast.check@example.comを招待しました")
    await expect(toast).toBeVisible()
    await switchWorkspace(page, "ws_kyushu")
    await expect(toast).toBeHidden()
  })

  test("an unsaved invitation is protected when closing the dialog", async ({ page }) => {
    await open(page)
    await page.getByTestId("members-invite").click()
    const dialog = page.getByTestId("members-invite-dialog")
    await dialog.getByTestId("members-invite-email").fill("draft@example.com")
    await dialog.getByRole("button", { name: "キャンセル" }).click()
    const discard = page.getByTestId("members-invite-discard")
    await expect(discard).toBeVisible()
    await discard.getByRole("button", { name: "編集を続ける" }).click()
    await expect(dialog.getByTestId("members-invite-email")).toHaveValue("draft@example.com")
  })

  test("out-of-order list responses after permission changes show the latest result", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.hold("members.list"))
    // ほかの管理者が、続けて 2 回ロールを変更した（取得し直しの要求が 2 つ届く）
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_takahashi", "rol_hq_viewer"))
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().length)).toBeGreaterThan(0)
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_takahashi", "rol_hq_lead"))
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().length)).toBeGreaterThan(1)
    // 新しい要求の応答を先に、古い要求の応答を後に返す
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("members.list")
      const held = c.held()
      const last = held[held.length - 1]
      await c.release({ seq: last.seq })
    })
    await expect(row(page, "高橋 健")).toContainText("営業リーダー")
    await page.evaluate(() => window.__fdReference!.control.release())
    await expect(row(page, "高橋 健")).toContainText("営業リーダー")
  })

  test("a bulk change that did not arrive is resent with the same operation id after checking", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.bulk-change-role", "network-before"))
    await row(page, "高橋 健").getByRole("checkbox").check()
    await row(page, "田中 美咲").getByRole("checkbox").check()
    await page.getByTestId("members-bulk-role").click()
    await page.getByTestId("members-bulk-role-rol_hq_member").click({ scroll: "none" })
    await page.getByTestId("members-bulk-confirm").getByRole("button", { name: "2人のロールを変更" }).click()
    const result = page.getByTestId("members-bulk-result")
    await result.getByRole("button", { name: "状態を確認" }).click()
    // 届いていなかった：再試行できる失敗にする
    await expect(result).toContainText("届いていませんでした")
    await result.getByRole("button", { name: /再試行/ }).click()
    await expect(row(page, "田中 美咲")).toContainText("メンバー")
    const ids = await page.evaluate(() => window.__fdReference!.control.requests("members.bulk-change-role").map((r) => r.operationId))
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
  })

  test("a conflict from the sheet is shown inside the sheet as well, and not in another member's sheet", async ({ page }) => {
    await open(page)
    await row(page, "田中 美咲").getByRole("button", { name: "田中 美咲", exact: true }).click()
    await openedOverlay(page.getByTestId("members-sheet"))
    await page.getByTestId("members-sheet-deactivate").click()
    await page.evaluate(() => window.__fdReference!.control.setMemberStatus("ws_hq", "usr_tanaka", "deactivated"))
    await page.getByTestId("members-confirm").getByRole("button", { name: "利用を停止" }).click()
    await expect(page.getByTestId("members-sheet-status")).toContainText("ほかの場所で変更されていたため")
    await expect(page.getByTestId("members-alert")).toContainText("ほかの場所で変更されていたため")
    // 別のメンバーの Sheet には、この拒否の文を示さない
    await row(page, "高橋 健").getByRole("button", { name: "高橋 健", exact: true }).click()
    await expect(page.getByTestId("members-sheet").getByRole("heading", { name: "高橋 健" })).toBeVisible()
    await expect(page.getByTestId("members-sheet-status")).toHaveCount(0)
  })

  test("an unknown result is shown with the member's name in another member's sheet, and can be checked there", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.deactivate", "network-after"))
    await row(page, "田中 美咲").getByRole("button", { name: "田中 美咲の操作" }).click()
    await page.getByRole("menuitem", { name: "利用を停止" }).click({ scroll: "none" })
    await page.getByTestId("members-confirm").getByRole("button", { name: "利用を停止" }).click()
    await page.getByTestId("members-confirm").getByRole("button", { name: "閉じる" }).click()
    await row(page, "高橋 健").getByRole("button", { name: "高橋 健", exact: true }).click()
    await openedOverlay(page.getByTestId("members-sheet"))
    const status = page.getByTestId("members-sheet-status")
    await expect(status).toContainText("田中 美咲の利用の停止が完了したかを確認できていません")
    await expect(page.getByTestId("members-sheet-blocked-reason")).toContainText("田中 美咲の利用の停止の状態を確認するまで")
    await status.getByRole("button", { name: "状態を確認" }).click()
    await expect(page.getByTestId("members-notice")).toHaveText("田中 美咲の利用の停止は完了していました。")
    // 照会を押した Sheet の中にも結果を示し、なくなったボタンの代わりに、結果の文へフォーカスを移す
    await expect(page.getByTestId("members-sheet-notice")).toHaveText("田中 美咲の利用の停止は完了していました。")
    await expect(page.getByTestId("members-sheet-notice")).toBeFocused()
    await expect(page.getByTestId("members-sheet-deactivate")).not.toHaveAttribute("aria-disabled", "true")
  })

  test("a sheet status result focuses its committed notice after controlled precommit frames", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.deactivate", "network-after"))
    await row(page, "田中 美咲").getByRole("button", { name: "田中 美咲の操作" }).click()
    await page.getByRole("menuitem", { name: "利用を停止" }).click({ scroll: "none" })
    await page.getByTestId("members-confirm").getByRole("button", { name: "利用を停止" }).click()
    await page.getByTestId("members-confirm").getByRole("button", { name: "閉じる" }).click()
    await row(page, "高橋 健").getByRole("button", { name: "高橋 健", exact: true }).click()
    await openedOverlay(page.getByTestId("members-sheet"))
    await page.evaluate(() => window.__fdReference!.control.hold("operations.status", "before-respond"))
    await page.getByTestId("members-sheet-status").getByRole("button", { name: "状態を確認" }).click()
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.kind === "operations.status").length)).toBe(1)
    await releaseSheetCheckAfterEarlyFrames(page)
    const notice = page.getByTestId("members-sheet-notice")
    await expect(page.getByTestId("members-notice")).toHaveText("田中 美咲の利用の停止は完了していました。")
    await expect(notice).toHaveText("田中 美咲の利用の停止は完了していました。")
    await expect(notice).toBeFocused()
  })

  test("a sheet status result does not take focus from a control chosen while the check is pending", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.deactivate", "network-after"))
    await row(page, "田中 美咲").getByRole("button", { name: "田中 美咲の操作" }).click()
    await page.getByRole("menuitem", { name: "利用を停止" }).click({ scroll: "none" })
    await page.getByTestId("members-confirm").getByRole("button", { name: "利用を停止" }).click()
    await page.getByTestId("members-confirm").getByRole("button", { name: "閉じる" }).click()
    await row(page, "高橋 健").getByRole("button", { name: "高橋 健", exact: true }).click()
    await openedOverlay(page.getByTestId("members-sheet"))
    await page.evaluate(() => window.__fdReference!.control.hold("operations.status", "before-respond"))
    await page.getByTestId("members-sheet-status").getByRole("button", { name: "状態を確認" }).click()
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.kind === "operations.status").length)).toBe(1)
    const close = page.getByTestId("members-sheet").getByRole("button", { name: "閉じる" })
    await close.focus()
    await expect(close).toBeFocused()
    await releaseSheetCheckAfterEarlyFrames(page)
    await expect(page.getByTestId("members-notice")).toHaveText("田中 美咲の利用の停止は完了していました。")
    await expect(page.getByTestId("members-sheet-notice")).toHaveText("田中 美咲の利用の停止は完了していました。")
    await expect(close).toBeFocused()
  })

  test("a failed check from another member's sheet is shown in that sheet", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.remove", "network-after"))
    await row(page, "小林 直樹").getByRole("button", { name: "小林 直樹の操作" }).click()
    await page.getByRole("menuitem", { name: "組織から除外" }).click({ scroll: "none" })
    await page.getByTestId("members-confirm").getByRole("button", { name: "組織から除外" }).click()
    await page.getByTestId("members-confirm").getByRole("button", { name: "閉じる" }).click()
    await expect(page.getByTestId("members-unknown")).toContainText("小林 直樹を組織から除外する操作が完了したかを確認できていません")
    await page.evaluate(() => window.__fdReference!.control.failNext("operations.status", "network-before"))
    await row(page, "高橋 健").getByRole("button", { name: "高橋 健", exact: true }).click()
    await openedOverlay(page.getByTestId("members-sheet"))
    await page.getByTestId("members-sheet-status").getByRole("button", { name: "状態を確認" }).click()
    await expect(page.getByTestId("members-sheet-notice")).toHaveText("小林 直樹を組織から除外する操作の状態を確認できませんでした。時間をおいて、もう一度確認してください。")
    // 照会できなかったため、結果が不明のまま（もう一度照会できる）
    await expect(page.getByTestId("members-sheet-status").getByRole("button", { name: "状態を確認" })).toBeVisible()
  })

  test("a check result produced before opening a sheet is not shown in that sheet", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.deactivate", "network-after"))
    await row(page, "田中 美咲").getByRole("button", { name: "田中 美咲の操作" }).click()
    await page.getByRole("menuitem", { name: "利用を停止" }).click({ scroll: "none" })
    await page.getByTestId("members-confirm").getByRole("button", { name: "利用を停止" }).click()
    await page.getByTestId("members-confirm").getByRole("button", { name: "閉じる" }).click()
    // 一覧の上で照会する（Sheet は閉じている）
    await page.getByTestId("members-check").click()
    await expect(page.getByTestId("members-notice")).toHaveText("田中 美咲の利用の停止は完了していました。")
    // その後で開いた別のメンバーの Sheet には、古い照会の結果を示さない
    await row(page, "高橋 健").getByRole("button", { name: "高橋 健", exact: true }).click()
    await expect(page.getByTestId("members-sheet").getByRole("heading", { name: "高橋 健" })).toBeVisible()
    await expect(page.getByTestId("members-sheet-notice")).toHaveCount(0)
  })

  test("a check result stays in the open sheet while the list is fetched again after a failure", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.deactivate", "network-after"))
    await row(page, "田中 美咲").getByRole("button", { name: "田中 美咲の操作" }).click()
    await page.getByRole("menuitem", { name: "利用を停止" }).click({ scroll: "none" })
    await page.getByTestId("members-confirm").getByRole("button", { name: "利用を停止" }).click()
    await page.getByTestId("members-confirm").getByRole("button", { name: "閉じる" }).click()
    await row(page, "高橋 健").getByRole("button", { name: "高橋 健", exact: true }).click()
    await openedOverlay(page.getByTestId("members-sheet"))
    // 照会の後の一覧の取得し直しが失敗する（行が一時的になくなる）
    await page.evaluate(() => window.__fdReference!.control.failNext("members.list", "unavailable"))
    await page.getByTestId("members-sheet-status").getByRole("button", { name: "状態を確認" }).click()
    await expect(page.getByText("メンバーの一覧を取得できませんでした")).toBeVisible()
    // 止めたページ送りはフォーカスできるため、理由を説明にする
    await expect(page.getByRole("combobox", { name: "表示件数" })).toHaveAccessibleDescription("メンバーの一覧を取得できませんでした")
    await page.getByRole("button", { name: "再試行" }).click()
    // 行が戻っても、開いた後に出た照会の結果は Sheet に示したまま
    await expect(page.getByTestId("members-sheet").getByRole("heading", { name: "高橋 健" })).toBeVisible()
    await expect(page.getByTestId("members-sheet-notice")).toHaveText("田中 美咲の利用の停止は完了していました。")
  })

  test("offline blocks changes with a reason", async ({ page, context }) => {
    await open(page)
    // サービスに届かない（模擬）：ヘッダーと同じ「オフライン」を理由に、変更を止める
    await page.evaluate(() => window.__fdReference!.control.setConnection(false))
    await expect(page.getByTestId("members-invite")).toHaveAttribute("aria-disabled", "true")
    await expect(page.getByText("オフラインのため利用できません。接続が戻ると利用できます").first()).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.setConnection(true))
    await expect(page.getByTestId("members-invite")).not.toHaveAttribute("aria-disabled", "true")
    // ブラウザがオフライン：オフラインの理由を示す
    await context.setOffline(true)
    await expect(page.getByText("オフラインのため利用できません。接続が戻ると利用できます").first()).toBeVisible()
    await expect(page.getByTestId("members-invite")).toHaveAttribute("aria-disabled", "true")
    await context.setOffline(false)
  })

  test("moves the focus to the replacing control after deactivating from the sheet, and to the search after removing", async ({ page }) => {
    await open(page)
    await row(page, "田中 美咲").getByRole("button", { name: "田中 美咲", exact: true }).click()
    await openedOverlay(page.getByTestId("members-sheet"))
    await page.getByTestId("members-sheet-deactivate").click()
    await page.getByTestId("members-confirm").getByRole("button", { name: "利用を停止" }).click()
    await expect(page.getByTestId("members-sheet-reactivate")).toBeFocused()
    await page.getByTestId("members-sheet-remove").click()
    await page.getByTestId("members-confirm").getByRole("button", { name: "組織から除外" }).click()
    await expect(page.getByTestId("members-sheet")).toBeHidden()
    await expect(page.getByTestId("members-search")).toBeFocused()
    const d = await data(page)
    expect(d.events.filter((e) => e.type === "member.deactivated" && e.target?.label === "田中 美咲")).toHaveLength(1)
    expect(d.events.filter((e) => e.type === "member.removed" && e.target?.label === "田中 美咲")).toHaveLength(1)
  })

  test("a bulk change with an unknown result is checked with the server, not resent", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.bulk-change-role", "network-after"))
    await row(page, "高橋 健").getByRole("checkbox").check()
    await row(page, "田中 美咲").getByRole("checkbox").check()
    await page.getByTestId("members-bulk-role").click()
    await page.getByTestId("members-bulk-role-rol_hq_member").click({ scroll: "none" })
    await page.getByTestId("members-bulk-confirm").getByRole("button", { name: "2人のロールを変更" }).click()
    const result = page.getByTestId("members-bulk-result")
    await expect(result).toBeVisible()
    await result.getByRole("button", { name: "状態を確認" }).click()
    await expect(row(page, "田中 美咲")).toContainText("メンバー")
    // 照会の結果で、不明だった 2 件が完了になる（もう一度送らない）。すべて完了したため、結果の表示を閉じ、完了を知らせる
    await expect(result).toBeHidden()
    await expect(page.getByText("2人のロールをメンバーに変更しました")).toBeVisible()
    await expect(page.getByTestId("members-search")).toBeFocused()
    expect(await page.evaluate(() => window.__fdReference!.control.requests("members.bulk-change-role").length)).toBe(1)
    const changed = (await data(page)).events.filter((e) => e.type === "member.role-changed" && e.operationId !== "op_seed_role_1")
    expect(changed).toHaveLength(1)
  })

  test("a change started in A and answered after A → B → A shows no result in the new A", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.hold("members.reactivate"))
    await row(page, "小林 直樹").getByRole("button", { name: "小林 直樹の操作" }).click()
    await page.getByRole("menuitem", { name: "利用を再開" }).click({ scroll: "none" })
    await page.getByTestId("members-confirm").getByRole("button", { name: "利用を再開" }).click()
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().length)).toBe(1)
    await switchWorkspace(page, "ws_kyushu")
    await expect(page.getByTestId("members-organization")).toHaveText("九州支店")
    await switchWorkspace(page, "ws_hq")
    await expect(page.getByTestId("members-organization")).toHaveText("本社営業部")
    await expect(page.getByTestId("members-confirm")).toBeHidden()
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("members.reactivate")
      await c.release()
    })
    // サーバーでは処理された（一覧は、データの知らせで取得し直す）。前の画面の結果（Toast、結果の文）は示さない
    await expect(row(page, "小林 直樹")).toContainText("有効")
    await expect(page.getByText("小林 直樹の利用を再開しました")).toHaveCount(0)
    await expect(page.getByTestId("members-notice")).toHaveText("")
    expect((await data(page)).events.filter((e) => e.type === "member.reactivated")).toHaveLength(1)
  })

  test("out-of-order permission responses show the latest permissions", async ({ page }) => {
    await open(page)
    await switchUser(page, "usr_suzuki")
    await expect(page.getByTestId("members-invite")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.hold("access.get"))
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_suzuki", "rol_hq_viewer"))
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().length)).toBeGreaterThan(0)
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_suzuki", "rol_hq_admin"))
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().length)).toBeGreaterThan(1)
    // 新しい応答（管理者）を先に、古い応答（閲覧者）を後に返す
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("access.get")
      const held = c.held()
      await c.release({ seq: held[held.length - 1].seq })
      await c.release()
    })
    // useAccess は要求ごとの番号で古い応答を捨てる。古い応答を反映していれば、管理の操作が消える
    await expect(page.getByTestId("members-list")).toBeVisible()
    await expect(page.getByTestId("members-invite")).toBeVisible()
    await expect(page.getByRole("button", { name: "高橋 健の操作" })).toBeVisible()
    expect(await page.getByRole("button", { name: /の操作$/ }).count()).toBeGreaterThan(0)
  })
})

test.describe("member management layout", () => {
  test("fits 320px without page-level horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 })
    await open(page)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await row(page, "高橋 健").getByRole("button", { name: "高橋 健", exact: true }).click()
    await expect(page.getByTestId("members-sheet")).toBeVisible()
    const sheetOverflow = await page.getByTestId("members-sheet").evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(sheetOverflow).toBeLessThanOrEqual(0)
  })
})

// Item 50：招待のメールアドレスの規則のエラー（未入力、形式）は、配置を変えずに示す。Blur で出るため、ロールを押した mousedown の時点で
// 出る。以前はエラーの文が入力欄の下に入り、項目が高くなって、押しているロールの選択肢が動いた（離した位置で別のロールが選ばれるか、
// 何も選ばれない）。短い文はラベルの行の終わり、アイコンは入力欄の中、全文は入力欄の説明。
// 招待のダイアログのラベルの行は、320px で 240px（すべての形式の理由の短い文が収まることを、320px でも確かめる）
test.describe("invite: email rule errors that appear on blur do not move the pressed role (item 50)", { tag: "@webkit" }, () => {
  const CASES = [
    { locale: "ja", value: "name＠example.com", short: "「@」を半角に", full: "「＠」を半角の「@」にしてください" },
    { locale: "ja", value: "name@", short: "「@」の後を入力", full: "「@」の後を入力してください" },
    { locale: "ja", value: "@example.com", short: "「@」の前を入力", full: "「@」の前を入力してください" },
    { locale: "ja", value: "name", short: "「@」を入力", full: "メールアドレスの形式で入力してください（例：name@example.com）" },
    { locale: "ja", value: "na me@example.com", short: "空白なしで入力", full: "空白を取り除いてください" },
    { locale: "ja", value: "", short: "入力してください", full: "メールアドレスを入力してください" },
    { locale: "en", value: "name＠example.com", short: "Half-width \"@\"", full: "Please change \"@\" to half-width \"@\"" },
    { locale: "en", value: "name@", short: "Add a domain", full: "Please enter after \"@\"" },
    { locale: "en", value: "@example.com", short: "Add before \"@\"", full: "Please enter the part before \"@\"" },
    { locale: "en", value: "name", short: "Add \"@\"", full: "Enter a valid email address, such as name@example.com." },
    // 英語の全文は PR #96（item 47）の訳 "Remove the spaces"（english-copy.ts の「空白を取り除いてください」。v0.1.1 は "please remove white space"）
    { locale: "en", value: "na me@example.com", short: "Remove spaces", full: "Remove the spaces" },
  ] as const
  for (const c of CASES) {
    test(`${c.locale}: "${c.value}" shows ${c.short} while a role is pressed; the field keeps its height, the role stays and is chosen`, async ({ page }) => {
      await page.goto(`/${c.locale === "en" ? "?locale=en" : ""}${BASE}`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await page.getByTestId("members-invite").click()
      const dialog = page.getByTestId("members-invite-dialog")
      const control = dialog.getByTestId("members-invite-email")
      await control.fill("x")
      await control.fill(c.value)
      const role = dialog.getByTestId("members-invite-role-rol_hq_viewer")
      await pressWhileRuleErrorAppears(page, control, role, c)
      await expect(role.getByRole("radio")).toHaveAttribute("aria-checked", "true")
    })
  }

  // PR #119 のレビューの L1 と M1：キャンセルを押した時点（マウスは mousedown、タッチは指を離した後の互換の mousedown）に、メールアドレスの
  // 規則のエラーが現れ、本文の理由の文（SaveBlockerNotice、detail あり）が変わる。ダイアログが最大の高さより低い場合（393x1000。project の
  // 大きさでは最大の高さで、本文がスクロールするため、キャンセルは動かなかった）は、中央に置くダイアログが高さの変化の半分だけ動いた
  // （計測、fe9c6334、Blur だけ）：
  // - 日本語：要約の文が 1 行から 2 行（21px から 42px）。キャンセルが 10.5px 動いた。
  // - 英語：要約の文は 2 行から 1 行になるが、項目のボタンの行が 1 行から 2 行（40px から 84px。"(needs correction)" で Role が次の行へ
  //   移る）。キャンセルが 11.5px 動いた。要約の文だけを保つと、2 行の要約の文と 2 行の項目のボタンが重なって 22px 動く。
  // holdWhilePressed で、押している間とタップの後の click までは、要約の文と項目のボタンの見える文を押した時点の文に保つ
  const PRESS = [
    {
      locale: "ja",
      short: "「@」を入力",
      full: "メールアドレスの形式で入力してください（例：name@example.com）",
      after: "未入力の項目が 1 つ、修正が必要な項目が 1 つあります",
      email: { before: "メールアドレス （入力の途中）", after: "メールアドレス （修正が必要）" },
      role: { before: "ロール （未入力）" },
    },
    {
      locale: "en",
      short: "Add \"@\"",
      full: "Enter a valid email address, such as name@example.com.",
      after: "1 field incomplete; 1 field needs correction",
      email: { before: "email address (incomplete)", after: "email address (needs correction)" },
      role: { before: "Role (missing)" },
    },
  ] as const
  const pressFor = (locale: "ja" | "en") => PRESS.find((c) => c.locale === locale)!
  async function openInvite(page: Page, locale: "ja" | "en") {
    await page.setViewportSize({ width: 393, height: 1000 })
    await page.goto(`/${locale === "en" ? "?locale=en" : ""}${BASE}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await page.getByTestId("members-invite").click()
    const dialog = page.getByTestId("members-invite-dialog")
    await openedOverlay(dialog)
    const control = dialog.getByTestId("members-invite-email")
    await control.fill("x")
    await control.fill("name")
    const notice = dialog.getByTestId("members-invite-notice")
    return { dialog, control, notice, cancel: dialog.locator("[data-slot=dialog-footer] button:not([type=submit])") }
  }
  // CI の判定（scripts/quality/parallel-skip-source.mjs）が実行時の skip を確かめられるように、1 段の for...of で言語を直接並べ、
  // 期待する文は test の中で引く
  for (const locale of ["ja", "en"] as const) {
    test(`${locale}: a mouse press on Cancel at 393x1000 while the email error appears does not move Cancel, and reaches it`, async ({ page }) => {
      const c = pressFor(locale)
      const { control, cancel } = await openInvite(page, c.locale)
      await pressWhileRuleErrorAppears(page, control, cancel, c)
      // 変更があるので、変更の破棄の確認が開く
      await expect(page.getByRole("alertdialog")).toBeVisible()
    })

    test(`${locale}: a touch tap on Cancel at 20% of its height at 393x1000 while the email error appears reaches Cancel, and Cancel does not move`, async ({ page, isMobile }) => {
      test.skip(!isMobile, "touch taps need a touch project (mobile, webkit-mobile)")
      const c = pressFor(locale)
      const { control, cancel, notice } = await openInvite(page, c.locale)
      await tapWhileRuleErrorAppears(page, control, cancel, notice, 0.2)
      await expect(page.getByRole("alertdialog")).toBeVisible()
    })

    // 押している間（保持の間）は、項目のボタンの見える文（aria-hidden）だけを押した時点の文に保つ。ボタンの名前（sr-only）、要約の文の
    // 支援技術に伝える文は、すぐに今の文になる（1 回だけ読まれる）。保持で示しているだけの項目のボタンは、押されると今の状態で動く：
    // 今も理由の項目ならその項目へ移動し、理由でなくなった項目（保持の間にキーボードでロールを選んだ場合、メールアドレスを正しい値に
    // した場合）は何もしない（aria-disabled）
    test(`${locale}: during a press on Cancel, the detail buttons keep their visible text, their accessible names are current, and a stale button does nothing`, async ({ page }) => {
      const c = pressFor(locale)
      const { dialog, control, notice, cancel } = await openInvite(page, c.locale)
      const email = notice.locator("button[data-blocker=email]")
      const role = notice.locator("button[data-blocker=roleId]")
      await expect(email).toHaveAccessibleName(c.email.before)
      await expect(role).toHaveAccessibleName(c.role.before)
      const visibleOf = (button: typeof email) => button.locator(":scope > [aria-hidden=true]")
      const box = (await cancel.boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      try {
        await expect(control).toHaveAttribute("aria-invalid", "true")
        await expect(notice).toHaveAttribute("data-held", "")
        // 見える文は押した時点、名前は今の文
        await expect(visibleOf(email)).toHaveText(c.email.before.replace(/ (?=[（(])/, ""))
        await expect(email).toHaveAccessibleName(c.email.after)
        await expect(role).toHaveAccessibleName(c.role.before)
        await expect(notice.locator("p.sr-only").first()).toHaveText(c.after)
        // 今も理由の項目のボタン：キーボードで押すと、メールアドレスの入力欄へ移る
        await email.focus()
        await page.keyboard.press("Enter")
        await expect(control).toBeFocused()
        await expect(notice).toHaveAttribute("data-held", "")
        // 保持の間にキーボードでロールを選ぶ（ロールは理由でなくなる）。見える項目のボタンは押した時点のまま
        await dialog.getByTestId("members-invite-role-rol_hq_viewer").getByRole("radio").focus()
        await page.keyboard.press("Space")
        await expect(dialog.getByTestId("members-invite-role-rol_hq_viewer").getByRole("radio")).toHaveAttribute("aria-checked", "true")
        await expect(notice).toHaveAttribute("data-held", "")
        await expect(role).toHaveAttribute("aria-disabled", "true")
        await expect(role).toHaveAccessibleName(c.role.before)
        // 理由でなくなったロールの項目のボタンは、押しても何もしない（ロールの選択肢へ移らず、フォーカスはボタンに残る）
        await role.focus()
        await page.keyboard.press("Enter")
        await expect(role).toBeFocused()
        // 保持の間にメールアドレスを正しい値にする（メールアドレスも理由でなくなる）。理由でなくなった項目のボタンは、押しても何もしない：
        // 入力欄へ移らず、フォーカスはボタンに残る
        await control.fill("pr119.new@example.com")
        await expect(notice).toHaveAttribute("data-held", "")
        await expect(email).toHaveAttribute("aria-disabled", "true")
        await expect(email).toHaveAccessibleName(c.email.before)
        await email.focus()
        await page.keyboard.press("Enter")
        await expect(email).toBeFocused()
        await page.mouse.move(box.x + box.width / 2, box.y - 200)
      } finally {
        await page.mouse.up()
      }
      // 離した時点で保持が終わり、今の項目だけを示す（理由の項目はない）
      await expect(notice).not.toHaveAttribute("data-held", "")
      await expect(notice.locator("button[data-blocker]")).toHaveCount(0)
    })

    // PR #119 の差分のレビューの nit 1：click が続かないタップの後は、保持が上限の 1 秒まで残る。以前は次の押下の pointerdown で保持を
    // 終え、保持の間に文が変わっていると、その押下の下で文が変わった（英語では、メールアドレスの項目のボタンへのタップで、種類が
    // "(needs correction)" になって項目のボタンの行が変わり、click がロールの項目のボタンへ届いた。2 回のうち 2 回）。保持は、次の押下の
    // 終わり（タッチでは click）まで続く。click が続かないタップ（touchend の preventDefault）と、保持の間の文の変化（キャンセルの
    // pointerdown でのメールアドレスの Blur）は、どちらもページのスクリプトで起こす（実際の操作で両方が起きるかは確かめていない）
    test(`${locale}: after a tap on Cancel that gets no click, a tap on the email detail button reaches it and moves the focus to the email field`, async ({ page, isMobile }) => {
      test.skip(!isMobile, "touch taps need a touch project (mobile, webkit-mobile)")
      const c = pressFor(locale)
      const { control, notice, cancel } = await openInvite(page, c.locale)
      const email = notice.locator("button[data-blocker=email]")
      await expect(email).toHaveAccessibleName(c.email.before)
      await installNoClickTap(cancel)
      await tapCenter(page, cancel)
      await expect(control).toHaveAttribute("aria-invalid", "true")
      await expect(notice).toHaveAttribute("data-held", "")
      const box = await email.boundingBox()
      await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2)
      await expect(control).toBeFocused()
      // 次の押下は、最初のタップを離してから 1 秒の上限より前に始まった（保持が続いている間の押下を確かめた）
      expect(await pressGap(page)).toBeLessThan(1000)
      await expect(notice).not.toHaveAttribute("data-held", "")
      await expect(email).toHaveAccessibleName(c.email.after)
      await expect(page.getByRole("alertdialog")).toHaveCount(0)
    })

    // 上限の 1 秒は、次の押下の間は数えない（次の押下を離した時点から数え直す）。1 秒より長く押しても、押している間に文が変わらない
    test(`${locale}: after a tap on Cancel that gets no click, a press on the email detail button longer than 1 second reaches it`, async ({ page, isMobile, browserName }) => {
      test.skip(!isMobile || browserName !== "chromium", "touch presses of a set length use CDP touch events (mobile)")
      const c = pressFor(locale)
      const { control, notice, cancel } = await openInvite(page, c.locale)
      const email = notice.locator("button[data-blocker=email]")
      await installNoClickTap(cancel)
      await tapCenter(page, cancel)
      await expect(notice).toHaveAttribute("data-held", "")
      const box = (await email.boundingBox())!
      const cdp = await page.context().newCDPSession(page)
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] })
      // 最初のタップから 1 秒を過ぎるまで押し続ける（押している間も、見える文は保つ）
      await page.evaluate(() => new Promise((r) => setTimeout(r, 1200)))
      await expect(notice).toHaveAttribute("data-held", "")
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      await expect(control).toBeFocused()
      expect(await pressGap(page)).toBeLessThan(1000)
      await expect(notice).not.toHaveAttribute("data-held", "")
    })
  }
})

/**
 * 次のタップを、click が続かないタップにする（touchend の preventDefault）。押した時点（pointerdown）で、メールアドレスを Blur する。
 * このタップの pointerup と、その後の最初の pointerdown の時刻を記録する
 */
async function installNoClickTap(cancel: Locator) {
  await cancel.evaluate((b) => {
    const control = b.closest("[data-testid=members-invite-dialog]")!.querySelector<HTMLElement>("[data-testid=members-invite-email]")!
    const times: { up?: number; down?: number } = {}
    window.__fdPressTimes = times
    b.addEventListener("pointerdown", () => control.blur(), { once: true })
    b.addEventListener("touchend", (e) => e.preventDefault(), { once: true })
    b.addEventListener(
      "pointerup",
      () => {
        times.up = performance.now()
        window.addEventListener("pointerdown", () => (times.down = performance.now()), { capture: true, once: true })
      },
      { once: true }
    )
  })
}

/** click が続かないタップを離してから、次の押下までの時間（ミリ秒） */
const pressGap = (page: Page) => page.evaluate(() => window.__fdPressTimes!.down! - window.__fdPressTimes!.up!)

async function tapCenter(page: Page, target: Locator) {
  const box = (await target.boundingBox())!
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
}

// PR #119 の差分のレビューの 4：ロールの id は Radio Group の要素（role="radiogroup"）に付き、その要素はフォーカスを受けない。以前の
// focusFormControl はその要素に focus() を呼ぶだけで、ロールの項目のボタンと、ロールだけが足りない状態の Enter での送信では、
// フォーカスが移らなかった（5a94e20d から。v0.1.0 と v0.1.1 にもある）。選ばれているロール、なければ最初の選べるロールへ移る。
// 項目のボタンは、メールアドレスの入力の直後に押す（実際の順序）。押した時点の Blur で種類が「入力の途中」から「修正が必要」に
// 変わる。以前は項目のボタンの押下では文を保たず、英語では項目のボタンの行が変わって押したボタンが動き、押下が項目のボタンの一覧に
// 届いた（393x1000、4 つの project のすべて。holdWhilePressed は、理由の文の中のボタンの押下でも文を保つ）
test.describe("invite: the detail buttons and Enter move the focus to the field, including the role radio group", { tag: "@webkit" }, () => {
  /** user を渡すと、招待を開く前にその利用者に切り替える */
  async function openTyped(page: Page, locale: "ja" | "en", user?: string) {
    await page.setViewportSize({ width: 393, height: 1000 })
    await page.goto(`/${locale === "en" ? "?locale=en" : ""}${BASE}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    if (user) await switchUser(page, user)
    await page.getByTestId("members-invite").click()
    const dialog = page.getByTestId("members-invite-dialog")
    await openedOverlay(dialog)
    const control = dialog.getByTestId("members-invite-email")
    await control.fill("x")
    await control.fill("name")
    await expect(control).toBeFocused()
    await expect(control).not.toHaveAttribute("aria-invalid", "true")
    return { dialog, control, notice: dialog.getByTestId("members-invite-notice") }
  }
  /** 押す。タッチの project はタップ、ほかはマウス。どちらもボタンの中央 */
  async function pressCenter(page: Page, target: Locator, isMobile: boolean) {
    const box = (await target.boundingBox())!
    if (isMobile) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  const firstRole = (dialog: Locator) => dialog.getByRole("radiogroup").getByRole("radio", { disabled: false }).first()
  for (const locale of ["ja", "en"] as const) {
    test(`${locale}: right after typing the email, a press on the role detail button reaches it and moves the focus to the first role that can be chosen`, async ({ page, isMobile }) => {
      const { dialog, control, notice } = await openTyped(page, locale)
      await pressCenter(page, notice.locator("button[data-blocker=roleId]"), isMobile)
      await expect(firstRole(dialog)).toBeFocused()
      await expect(control).toHaveAttribute("aria-invalid", "true")
      await expect(notice).not.toHaveAttribute("data-held", "")
      // フォーカスが移った後は、もう一方の項目のボタンへも移れる
      await pressCenter(page, notice.locator("button[data-blocker=email]"), isMobile)
      await expect(control).toBeFocused()
    })

    test(`${locale}: right after typing the email, a press on the email detail button reaches it and moves the focus to the email field`, async ({ page, isMobile }) => {
      const { control, notice } = await openTyped(page, locale)
      await pressCenter(page, notice.locator("button[data-blocker=email]"), isMobile)
      await expect(control).toHaveAttribute("aria-invalid", "true")
      await expect(control).toBeFocused()
      await expect(notice).not.toHaveAttribute("data-held", "")
    })

    test(`${locale}: Enter in the email field with only the role missing moves the focus to the first role that can be chosen`, async ({ page }) => {
      const { dialog, control, notice } = await openTyped(page, locale)
      await control.fill("pr-e.focus@example.com")
      await expect(notice.locator("button[data-blocker]")).toHaveCount(1)
      await control.press("Enter")
      await expect(firstRole(dialog)).toBeFocused()
    })
  }

  // 管理者が開いた招待では、最初のロール（所有者）は無効で選べない。フォーカスは無効の選択肢を飛ばして、管理者のロールへ移る。
  // 所有者が開くと 5 つのロールがすべて選べるため、上の試験では無効の選択肢を除く処理を確かめられない（PR #121 のレビューの L1。
  // 除く処理を消すと、この試験は 4 つの project で失敗する）
  test("ja: as an administrator (the owner role cannot be chosen), the role detail button and Enter move the focus to the administrator role", async ({ page, isMobile }) => {
    const { dialog, control, notice } = await openTyped(page, "ja", "usr_suzuki")
    const radios = dialog.getByRole("radiogroup").getByRole("radio")
    await expect(radios.first()).toBeDisabled()
    await expect(dialog.getByTestId("members-invite-role-rol_hq_owner").getByRole("radio")).toBeDisabled()
    const admin = dialog.getByTestId("members-invite-role-rol_hq_admin").getByRole("radio")
    await pressCenter(page, notice.locator("button[data-blocker=roleId]"), isMobile)
    await expect(admin).toBeFocused()
    await control.fill("pr-f.admin@example.com")
    await expect(notice.locator("button[data-blocker]")).toHaveCount(1)
    await control.press("Enter")
    await expect(admin).toBeFocused()
  })
})

// ページを移ると、応答を待つ間に件数がなくなり、番号と「次へ」が外れて、フォーカスが「前へ」か body へ移っていた。
// 種付きのデータは 8 人のため、1 ページ（25 件）を超える人数を加えてから、その人たちを検索する
test.describe("ページを移ったときのフォーカス", { tag: "@webkit" }, () => {
  async function openMany(page: Page) {
    await open(page)
    await page.evaluate(() => {
      const d = window.__fdReference!.control.data()
      const member = d.members.find((m) => m.workspaceId === "ws_hq" && m.status === "active")!
      const user = d.users.find((u) => u.id === member.userId)!
      for (let i = 0; i < 60; i++) {
        const id = `usr_added_${i}` as typeof user.id
        d.users.push({ ...user, id, name: `追加 ${i}`, email: `added-${i}@example.com` })
        d.members.push({ ...member, id: `mem_added_${i}` as typeof member.id, userId: id })
      }
    })
    await page.getByTestId("members-search").fill("added-")
    await expect(page.getByTestId("members-count")).toHaveText("60件")
  }
  const pagination = (page: Page) => page.getByTestId("members-list").locator("[data-slot=pagination-controls]")
  const button = (page: Page, name: string) => pagination(page).getByRole("button", { name, exact: true })
  const position = (page: Page) => pagination(page).locator(":is([aria-current=page], [data-slot=pagination-compact-current]):visible")
  /** 応答を保留して押し、待つ間と、届いた後のフォーカスを確かめる */
  async function press(page: Page, name: string, range: RegExp, focused: () => Locator) {
    await button(page, name).focus()
    await page.evaluate(() => window.__fdReference!.control.hold("members.list"))
    await page.keyboard.press("Enter")
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests().some((r) => r.kind === "members.list" && !r.settled))).toBe(true)
    await expect(focused(), `${name}: while the page is loading`).toBeFocused()
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("members.list")
      await c.release({ kind: "members.list" })
    })
    await expect(pagination(page).locator("[data-slot=pagination-range]")).toContainText(range)
    await expect(page.getByTestId("members-list").locator("tbody tr[data-row-id]").first()).toBeVisible()
    await expect(focused(), `${name}: after the page arrives`).toBeFocused()
  }

  test("the pressed button keeps the focus; on the first and the last page, the current page takes it", async ({ page }) => {
    await openMany(page)
    await press(page, "次へ", /26–50 \/ 60/, () => button(page, "次へ"))
    await press(page, "次へ", /51–60 \/ 60/, () => position(page))
    await press(page, "前へ", /26–50 \/ 60/, () => button(page, "前へ"))
    await press(page, "前へ", /1–25 \/ 60/, () => position(page))
  })
})
