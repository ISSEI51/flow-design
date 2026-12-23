import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"
import { pressWhileRuleErrorAppears } from "./rule-error-layout"

// Administration / Role Management の検品（#/pages-role-management、#/pages-administration-checks）。
// 模擬のバックエンドは window.__fdReference から操作する。応答の順序と失敗は control で決める（固定の時間で待たない）。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const BASE = "#/pages-role-management"

async function open(page: Page, params = "") {
  await page.goto(`/${BASE}${params ? `?route=admin.roles&${params}` : ""}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("roles-list")).toContainText("ロール（")
}

const data = (page: Page) => page.evaluate(() => window.__fdReference!.control.data())
const cell = (page: Page, testId: string, permission: string) => page.getByTestId(testId).locator(`[data-permission="${permission}"]`)

test.describe("role management", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "機能の検品は desktop で行う"))

  test("shows what each role can actually do in a domain × operation matrix", async ({ page }) => {
    await open(page, "roleId=rol_hq_viewer")
    await expect(page.getByRole("heading", { level: 2, name: "閲覧者" })).toBeVisible()
    await expect(page.getByTestId("roles-role-kind")).toHaveText("標準のロール（変更できません）")
    const matrix = page.getByTestId("roles-matrix")
    await expect(matrix.getByRole("table", { name: "閲覧者のロールでできる操作" })).toBeVisible()
    await expect(matrix.getByRole("columnheader", { name: "閲覧" })).toBeVisible()
    await expect(matrix.getByRole("rowheader", { name: "顧客" })).toBeVisible()
    // 「できる」「できない」は文で読み上げる（記号は aria-hidden）
    await expect(cell(page, "roles-matrix", "customers.view")).toHaveAttribute("data-granted", "true")
    await expect(cell(page, "roles-matrix", "customers.view")).toContainText("できる")
    await expect(cell(page, "roles-matrix", "customers.create")).toHaveAttribute("data-granted", "false")
    await expect(cell(page, "roles-matrix", "customers.create")).toContainText("できない")
    // 存在しない組み合わせ（分析 × 削除など）には、選択肢を置かない
    const analyticsRow = page.getByTestId("roles-matrix").locator('[data-area="analytics"]')
    await expect(analyticsRow.locator('[data-action="delete"] [data-permission]')).toHaveCount(0)
    await expect(analyticsRow.locator('[data-action="delete"]')).toContainText("この操作はありません")
    // 標準のロールには、編集と削除を置かない
    await expect(page.getByTestId("roles-edit")).toHaveCount(0)
  })

  test("edits a custom role after confirming the impact, and reflects it to the affected member", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead")
    await page.getByTestId("roles-edit").click()
    await expect(page).toHaveURL(/mode=edit/)
    await page.getByTestId("roles-editor-perm-check-audit.view").click()
    await expect(page.getByTestId("roles-editor-changes")).toContainText("監査ログを閲覧")
    await page.getByTestId("roles-editor-save").click()
    const dialog = page.getByTestId("roles-impact-dialog")
    await expect(dialog.getByTestId("roles-impact-members")).toHaveText("伊藤 大輔")
    await expect(dialog.getByTestId("roles-impact-changes-removed")).toContainText("監査ログを閲覧")
    await dialog.getByRole("button", { name: "保存する" }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText("ロール「営業リーダー」を保存しました")).toBeVisible()
    await expect(page).not.toHaveURL(/mode=edit/)
    await expect(cell(page, "roles-matrix", "audit.view")).toHaveAttribute("data-granted", "false")
    const d = await data(page)
    expect(d.events.filter((e) => e.type === "role.updated")).toHaveLength(1)
    expect(d.notifications.some((n) => n.userId === "usr_ito" && n.title.includes("営業リーダー"))).toBe(true)
    const grants = await page.evaluate(async () => {
      const b = window.__fdReference!
      b.control.signInAs("usr_ito")
      return (await b.api.access.get({ userId: "usr_ito", workspaceId: "ws_hq" })).permissions
    })
    expect(grants).not.toContain("audit.view")
  })

  test("asks again when the affected members change, even if the count is the same", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead&mode=edit")
    await page.getByTestId("roles-editor-perm-check-audit.view").click()
    await page.getByTestId("roles-editor-save").click()
    const dialog = page.getByTestId("roles-impact-dialog")
    await expect(dialog.getByTestId("roles-impact-members")).toHaveText("伊藤 大輔")
    // 確認の表示中に、ほかの管理者が対象を入れ替えた（人数は 1 人のまま）
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.setMemberRole("ws_hq", "usr_ito", "rol_hq_member")
      c.setMemberRole("ws_hq", "usr_takahashi", "rol_hq_lead")
    })
    // 認可の版が進むと、影響を取得し直す。影響を受けるメンバーが変わったため、保存の前に確かめ直しを求める
    await expect(dialog.getByTestId("roles-impact-members")).toHaveText("高橋 健")
    await expect(dialog).toContainText("表示している間に、対象か内容が変わりました")
    await expect(dialog.getByRole("button", { name: "保存する" })).toBeDisabled()
    expect((await data(page)).events.filter((e) => e.type === "role.updated")).toHaveLength(0)
    await dialog.getByRole("button", { name: "変更後の内容を確かめました" }).click()
    await dialog.getByRole("button", { name: "保存する" }).click()
    await expect(dialog).toBeHidden()
    expect((await data(page)).events.filter((e) => e.type === "role.updated")).toHaveLength(1)
  })

  test("validates prerequisite permissions before saving", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead&mode=edit")
    await page.getByTestId("roles-editor-perm-check-customers.view").click()
    await expect(page.getByTestId("roles-editor-permissions-error")).toContainText("「顧客を閲覧」も選んでください（閲覧を限った顧客を閲覧、顧客を登録")
    await expect(page.getByTestId("roles-editor-save")).toHaveAttribute("aria-disabled", "true")
    // 前提の権限は、チェックボックスの説明として関連付ける
    const describedBy = await page.getByTestId("roles-editor-perm-check-customers.edit").getAttribute("aria-describedby")
    expect(describedBy).toContain("roles-editor-perm-requires-customers-edit")
    await page.getByTestId("roles-editor-perm-check-customers.view").click()
    await expect(page.getByTestId("roles-editor-permissions-error")).toHaveCount(0)
  })

  test("protects unsaved edits when switching roles", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead&mode=edit")
    await page.getByTestId("roles-editor-name").fill("営業リーダー（改）")
    await page.getByTestId("roles-item-rol_hq_member").click()
    const discard = page.getByRole("alertdialog")
    await expect(discard).toBeVisible()
    await discard.getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("roles-editor-name")).toHaveValue("営業リーダー（改）")
    await expect(page).toHaveURL(/roleId=rol_hq_lead/)
    await page.getByTestId("roles-item-rol_hq_member").click()
    await page.getByRole("alertdialog").getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByRole("heading", { level: 2, name: "メンバー" })).toBeVisible()
    await expect(page).toHaveURL(/roleId=rol_hq_member/)
  })

  test("creates a role and selects it", async ({ page }) => {
    await open(page)
    await page.getByTestId("roles-create").click()
    await expect(page.getByRole("heading", { level: 2, name: "ロールを作成" })).toBeVisible()
    await page.getByTestId("roles-editor-name").fill("請求担当")
    await page.getByTestId("roles-editor-perm-check-contracts.view").click()
    await expect(page.getByTestId("roles-editor-permissions-error")).toContainText("「顧客を閲覧」も選んでください（契約を閲覧に必要です）")
    await page.getByTestId("roles-editor-perm-check-customers.view").click()
    await page.getByTestId("roles-editor-save").click()
    const heading = page.getByTestId("roles-detail").getByRole("heading", { level: 2, name: "請求担当", exact: true })
    await expect(heading).toBeVisible()
    // 押した「登録する」は描画されなくなる。登録したロールの見出しへフォーカスを移す
    await expect(heading).toBeFocused()
    await expect(page.getByTestId("roles-list")).toContainText("請求担当")
    const created = (await data(page)).roles.find((r) => r.name === "請求担当")!
    expect(created.permissions).toEqual(["customers.view", "contracts.view"])
    await expect(page).toHaveURL(new RegExp(`roleId=${created.id}`))
    expect((await data(page)).events.filter((e) => e.type === "role.created" && e.target?.id === created.id)).toHaveLength(1)
  })

  test("deletes a role in use only after choosing where its members move", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead")
    await page.getByTestId("roles-delete").click()
    const dialog = page.getByTestId("roles-delete-dialog")
    await expect(dialog).toContainText("このロールは 1人のメンバーで使われています")
    await expect(dialog.getByRole("button", { name: "ロールを削除" })).toHaveAttribute("aria-disabled", "true")
    await expect(dialog).toContainText("移行先のロールを選んでください")
    await dialog.getByTestId("roles-reassign").click()
    await page.getByRole("option", { name: "メンバー", exact: true }).click({ scroll: "none" })
    await expect(dialog.getByTestId("roles-reassign-changes-removed")).toContainText("監査ログを閲覧")
    await dialog.getByRole("button", { name: "メンバーに移行してロールを削除" }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId("roles-list")).not.toContainText("営業リーダー")
    const d = await data(page)
    expect(d.members.find((m) => m.userId === "usr_ito" && m.workspaceId === "ws_hq")?.roleId).toBe("rol_hq_member")
    expect(d.events.filter((e) => e.type === "role.deleted")).toHaveLength(1)
  })

  test("own role is read-only and roles cannot be created on a plan without custom roles", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead")
    // 伊藤 大輔（営業リーダー）に、ロールを管理する権限を加える。自分が持つロールは変更できない
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      const lead = c.data().roles.find((r) => r.id === "rol_hq_lead")!
      c.setRolePermissions("rol_hq_lead", [...lead.permissions, "roles.manage"])
      c.signInAs("usr_ito")
    })
    // 別の利用者がログインすると、枠は最初の画面（ロールを選んでいない状態）に置き換える
    await page.getByTestId("roles-item-rol_hq_lead").click()
    await expect(page.getByTestId("roles-role-reason")).toHaveText("自分が持っているロールは変更できません。ほかの管理者に依頼してください。")
    await expect(page.getByTestId("roles-edit")).toHaveAttribute("aria-disabled", "true")
    // 九州支店（スタンダード）の所有者：ロールの作成は契約プランで利用できない
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_watanabe"))
    await expect(page.getByTestId("roles-organization")).toContainText("九州支店")
    await expect(page.getByTestId("roles-create")).toHaveAttribute("aria-disabled", "true")
    await expect(page.getByText("ロールの作成と変更は、現在の契約プランでは利用できません")).toBeVisible()
  })

  test("a member without role management sees roles read-only", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_takahashi"))
    await expect(page.getByTestId("roles-list")).toContainText("営業リーダー")
    await expect(page.getByTestId("roles-create")).toHaveCount(0)
    await page.getByTestId("roles-item-rol_hq_lead").click()
    await expect(page.getByTestId("roles-edit")).toHaveCount(0)
    await expect(page.getByTestId("roles-delete")).toHaveCount(0)
  })

  test("an unknown save result is checked before sending again", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead&mode=edit")
    await page.evaluate(() => window.__fdReference!.control.failNext("roles.update", "network-after"))
    await page.getByTestId("roles-editor-description").fill("説明を変更しました")
    await page.getByTestId("roles-editor-save").click()
    await expect(page.getByTestId("roles-editor-error")).toContainText("保存されたかを確認できていません")
    await expect(page.getByTestId("roles-editor-save")).toHaveAttribute("aria-disabled", "true")
    await page.getByTestId("roles-editor-check").click()
    await expect(page.getByText("保存されていました", { exact: true })).toBeVisible()
    expect((await data(page)).roles.find((r) => r.id === "rol_hq_lead")?.description).toBe("説明を変更しました")
    expect(await page.evaluate(() => window.__fdReference!.control.requests("roles.update").length)).toBe(1)
  })

  test("moves the focus to the heading of the view that replaced the pressed control", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead")
    await page.getByTestId("roles-edit").click()
    await expect(page.getByRole("heading", { level: 2, name: "ロール「営業リーダー」を編集" })).toBeFocused()
    await page.getByTestId("roles-editor-cancel").click()
    await expect(page.getByRole("heading", { level: 2, name: "営業リーダー" })).toBeFocused()
  })

  test("detects another administrator's change while editing instead of overwriting it", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead&mode=edit")
    await page.getByTestId("roles-editor-description").fill("自分の変更")
    // 編集の間に、ほかの管理者がこのロールの権限を変えた（版が進む）
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      const lead = c.data().roles.find((r) => r.id === "rol_hq_lead")!
      c.setRolePermissions("rol_hq_lead", lead.permissions.filter((p) => p !== "audit.view"))
    })
    await expect(page.getByTestId("roles-editor-stale")).toBeVisible()
    await page.getByTestId("roles-editor-save").click()
    await expect(page.getByTestId("roles-editor-error")).toContainText("ほかの場所で変更されていたため")
    let role = (await data(page)).roles.find((r) => r.id === "rol_hq_lead")!
    expect(role.permissions).not.toContain("audit.view")
    expect(role.description).not.toBe("自分の変更")
    // 最新の内容で編集し直す（ほかの人が外した権限は、外れたまま）
    await page.getByTestId("roles-editor-reload").click()
    await expect(page.getByTestId("roles-editor-perm-check-audit.view")).not.toBeChecked()
    await page.getByTestId("roles-editor-description").fill("自分の変更")
    await page.getByTestId("roles-editor-save").click()
    await expect(page.getByText("ロール「営業リーダー」を保存しました")).toBeVisible()
    role = (await data(page)).roles.find((r) => r.id === "rol_hq_lead")!
    expect(role.description).toBe("自分の変更")
    expect(role.permissions).not.toContain("audit.view")
  })

  test("A → B → A shows only the current organization's roles even if old responses arrive later", async ({ page }) => {
    await open(page)
    // 伊藤 大輔は、本社営業部（営業リーダー）と九州支店（メンバー）の両方でロールを閲覧できる
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_ito"))
    await expect(page.getByTestId("roles-list")).toContainText("営業リーダー")
    await page.evaluate(() => window.__fdReference!.control.hold("roles.list"))
    const panel = page.getByTestId("reference-verify")
    await panel.locator("summary").click()
    await page.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await expect(page.getByTestId("roles-organization")).toContainText("九州支店")
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.workspaceId === "ws_kyushu").length)).toBeGreaterThan(0)
    await page.getByTestId("reference-verify-workspace").selectOption("ws_hq")
    await expect(page.getByTestId("roles-organization")).toContainText("本社営業部")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("roles.list")
      await c.release({ workspaceId: "ws_hq" })
    })
    await expect(page.getByTestId("roles-list")).toContainText("営業リーダー")
    await page.evaluate(() => window.__fdReference!.control.release({ workspaceId: "ws_kyushu" }))
    await expect(page.getByTestId("roles-list")).toContainText("営業リーダー")
    await expect(page.getByTestId("roles-list")).toContainText("ロール（5）")
  })

  test("the mock service treats another organization's roles as not found", async ({ page }) => {
    await open(page)
    const codes = await page.evaluate(async () => {
      const b = window.__fdReference!
      const scope = { userId: "usr_sato", workspaceId: "ws_hq" }
      const other = b.control.data().roles.find((r) => r.workspaceId === "ws_kyushu")!
      const update = await b.api.roles.update(scope, { roleId: other.id, expectedVersion: other.version, patch: { name: "変更" } }, { operationId: "t-r1" })
      const remove = await b.api.roles.delete(scope, { roleId: other.id, expectedVersion: other.version }, { operationId: "t-r2" })
      const get = await b.api.roles.get(scope, other.id)
      return [update.outcome === "rejected" ? update.code : update.outcome, remove.outcome === "rejected" ? remove.code : remove.outcome, get]
    })
    expect(codes).toEqual(["role-not-found", "role-not-found", null])
  })

  test("fits 320px with the matrix grouped by business area", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 })
    await page.goto(`/${BASE}?route=admin.roles&roleId=rol_hq_lead`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("roles-matrix")).toHaveAttribute("data-layout", "stacked")
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await page.getByTestId("roles-edit").click()
    await expect(page.getByTestId("roles-editor-matrix")).toBeVisible()
    const editOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(editOverflow).toBeLessThanOrEqual(0)
    // 縦の一覧でも、キーボードで選べる
    await page.getByTestId("roles-editor-perm-check-audit.view").focus()
    await page.keyboard.press("Space")
    await expect(page.getByTestId("roles-editor-perm-check-audit.view")).not.toBeChecked()
  })

  test("an administrator cannot move members to a role they cannot grant when deleting", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead")
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_suzuki"))
    await page.getByTestId("roles-item-rol_hq_lead").click()
    await page.getByTestId("roles-delete").click()
    const dialog = page.getByTestId("roles-delete-dialog")
    await dialog.getByTestId("roles-reassign").click()
    const owner = page.getByRole("option", { name: /^所有者/ })
    await expect(owner).toContainText("所有者のロールは、所有者だけが付与できます")
    await expect(owner).toHaveAttribute("aria-disabled", "true")
  })

  test("hides role contents while re-checking permissions without losing the edit", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead&mode=edit")
    await page.getByTestId("roles-editor-name").fill("営業リーダー（改）")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("access.get")
      c.setMemberRole("ws_hq", "usr_takahashi", "rol_hq_viewer")
    })
    await expect(page.getByTestId("roles-access-pending")).toHaveText("最新の権限を確認しています")
    await expect(page.getByTestId("roles-editor")).toBeHidden()
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.release()
      c.unhold("access.get")
    })
    await expect(page.getByTestId("roles-editor")).toBeVisible()
    await expect(page.getByTestId("roles-editor-name")).toHaveValue("営業リーダー（改）")
  })
})

test.describe("role management on mobile and fixed data", () => {
  test("mobile shows the list, then the role grouped by business area", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "mobile の project で確かめる")
    await open(page)
    await expect(page.getByTestId("roles-detail")).toHaveCount(0)
    await page.getByTestId("roles-item-rol_hq_lead").click()
    const matrix = page.getByTestId("roles-matrix")
    await expect(matrix).toHaveAttribute("data-layout", "stacked")
    await expect(matrix.getByRole("heading", { name: "顧客" })).toBeVisible()
    await expect(matrix.locator('[data-permission="customers.delete"]')).toContainText("顧客をアーカイブ・削除：できる")
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await page.getByTestId("roles-back").click()
    await expect(page.getByTestId("roles-list")).toBeVisible()
  })

  test("shows inherited permissions with their source and keeps them out of the editable values", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop の project で確かめる")
    await page.goto("/#/pages-administration-checks?case=inherited")
    await expect(cell(page, "checks-roles-matrix", "docs.view")).toHaveAttribute("data-source", "inherited")
    await expect(cell(page, "checks-roles-matrix", "docs.view")).toContainText("閲覧者から継承")
    await expect(cell(page, "checks-roles-matrix", "docs.edit")).toHaveAttribute("data-source", "explicit")
    await page.getByTestId("checks-roles-edit").click()
    await expect(page.getByTestId("checks-roles-editor-perm-check-docs.view")).toBeDisabled()
    await expect(page.getByTestId("checks-roles-editor-perm-check-docs.edit")).toBeEnabled()
    await expect(page.getByTestId("checks-roles-editor")).toContainText("継承した権限は、継承元のロールで変更します。")
  })

  test("distinguishes permission loading, failure and data failure", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop の project で確かめる")
    await page.goto("/#/pages-administration-checks?case=access-loading")
    await expect(page.getByTestId("checks-members-access-pending")).toHaveText("権限を確認しています")
    await page.goto("/#/pages-administration-checks?case=access-stale")
    await page.reload()
    await expect(page.getByTestId("checks-members-access-error")).toContainText("最新の権限を確認できませんでした")
    await expect(page.getByTestId("checks-members-list")).toHaveCount(0)
    await page.goto("/#/pages-administration-checks?case=members-error")
    await page.reload()
    await expect(page.getByText("メンバーの一覧を取得できませんでした")).toBeVisible()
    await page.goto("/#/pages-administration-checks?case=members-empty")
    await page.reload()
    await expect(page.getByText("メンバーはまだいません")).toBeVisible()
    await page.goto("/#/pages-administration-checks?case=roles-error")
    await page.reload()
    await expect(page.getByTestId("checks-roles-error")).toContainText("ロールを取得できませんでした")
  })
})

// Item 50：ロールの名前と説明の規則のエラー（未入力、文字数、同じ名前）は、配置を変えずに示す。Blur で出るため、次の欄や権限を押した
// mousedown の時点で出る。以前はエラーの文が入力欄の下に入り、項目が高くなって、押している説明の欄やチェックボックスが動いた
// （離した位置が外れ、押した操作が失われる）。短い文はラベルの行の終わり、アイコンは入力欄の中、全文は入力欄の説明
test.describe("role editor: name and description rule errors that appear on blur do not move the pressed control (item 50)", { tag: "@webkit" }, () => {
  const CASES = [
    { locale: "ja", field: "name", value: "あ".repeat(41), press: "#roles-editor-description", short: "40 文字以内にしてください", full: "ロールの名前は 40 文字以内で入力してください" },
    { locale: "ja", field: "name", value: "", press: "#roles-editor-description", short: "入力してください", full: "ロールの名前を入力してください" },
    // 読み込んだ一覧と同じ名前。原因を示す（正しい直し方が、そのロールを使うことである場合がある）
    { locale: "ja", field: "name", value: "営業リーダー", press: "#roles-editor-description", short: "登録済みの名前です", full: "同じ名前のロールがあります" },
    { locale: "ja", field: "description", value: "あ".repeat(201), press: "[data-testid='roles-editor-perm-check-customers.view']", short: "200 文字以内にしてください", full: "説明は 200 文字以内で入力してください" },
    { locale: "en", field: "name", value: "a".repeat(41), press: "#roles-editor-description", short: "≤ 40 characters", full: "Please enter a role name of up to 40 characters" },
    { locale: "en", field: "description", value: "a".repeat(201), press: "[data-testid='roles-editor-perm-check-customers.view']", short: "≤ 200 characters", full: "Please enter a description of 200 characters or less" },
  ] as const
  for (const c of CASES) {
    test(`${c.locale}: the ${c.field} error (${c.short}) appears while the next control is pressed; the field keeps its height, the pressed control stays and receives the click`, async ({ page }) => {
      await page.goto(`/${c.locale === "en" ? "?locale=en" : ""}${BASE}`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await page.getByTestId("roles-create").click()
      const control = page.locator(`#roles-editor-${c.field}`)
      await control.fill("x")
      await control.fill(c.value)
      await pressWhileRuleErrorAppears(page, control, page.locator(c.press), c)
      if (c.field === "name") await expect(page.locator(c.press)).toBeFocused()
      else await expect(page.locator(c.press)).toHaveAttribute("aria-checked", "true")
    })
  }
})
