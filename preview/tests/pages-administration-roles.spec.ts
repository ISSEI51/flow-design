import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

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
    await dialog.getByRole("button", { name: "変更を保存" }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId("roles-notice")).toHaveText("ロール「営業リーダー」を保存しました。")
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
    await dialog.getByRole("button", { name: "変更を保存" }).click()
    await expect(dialog.getByTestId("roles-impact-members")).toHaveText("高橋 健")
    await expect(dialog).toContainText("表示している間に、対象か内容が変わりました")
    expect((await data(page)).events.filter((e) => e.type === "role.updated")).toHaveLength(0)
    await dialog.getByRole("button", { name: "変更後の内容を確かめました" }).click()
    await dialog.getByRole("button", { name: "変更を保存" }).click()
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
    await expect(page.getByRole("heading", { level: 2, name: "請求担当" })).toBeVisible()
    await expect(page.getByTestId("roles-list")).toContainText("請求担当")
    const created = (await data(page)).roles.find((r) => r.name === "請求担当")!
    expect(created.permissions).toEqual(["customers.view", "contracts.view"])
    await expect(page).toHaveURL(new RegExp(`roleId=${created.id}`))
  })

  test("deletes a role in use only after choosing where its members move", async ({ page }) => {
    await open(page, "roleId=rol_hq_lead")
    await page.getByTestId("roles-delete").click()
    const dialog = page.getByTestId("roles-delete-dialog")
    await expect(dialog).toContainText("1人のメンバーと 0件の招待で使われています")
    await expect(dialog.getByRole("button", { name: "削除" })).toHaveAttribute("aria-disabled", "true")
    await expect(dialog).toContainText("移行先のロールを選んでください")
    await dialog.getByTestId("roles-reassign").click()
    await page.getByRole("option", { name: "メンバー", exact: true }).click()
    await expect(dialog.getByTestId("roles-reassign-changes-removed")).toContainText("監査ログを閲覧")
    await dialog.getByRole("button", { name: "メンバーに移行して削除" }).click()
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
    await expect(page.getByTestId("roles-notice")).toHaveText("保存されていました。")
    expect((await data(page)).roles.find((r) => r.id === "rol_hq_lead")?.description).toBe("説明を変更しました")
    expect(await page.evaluate(() => window.__fdReference!.control.requests("roles.update").length)).toBe(1)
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
