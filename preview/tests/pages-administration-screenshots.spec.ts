import { join } from "node:path"

import { expect, test, type Page, type TestInfo } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { animationsDone } from "./helpers"
import { collectPageErrors } from "./page-errors"

// Administration のスクリーンショット（preview/screenshots/<project>/pages-administration-*.png。Git の管理外）。
// 撮影だけで完了とせず、保存した画像を目視で確かめる（不要なカード、説明文、情報の優先順位、余白、文字の強弱、色の意味、
// 横スクロール、Overlay の重なり、フォーカス）。幅：project の既定（Desktop 1280、Pixel 7、iPhone 15）に加えて、1440 と 320。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const widths = (info: TestInfo) => (info.project.name.includes("mobile") ? [{ name: "", width: 0 }, { name: "-320", width: 320 }] : [{ name: "", width: 0 }, { name: "-1440", width: 1440 }])

async function shooter(page: Page, info: TestInfo) {
  const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
  return (name: string, full = true) => page.screenshot({ path: `${dir}/pages-administration-${name}.png`, fullPage: full })
}

async function ready(page: Page, hash: string, testId: string) {
  // 毎回、新しい文書として開く（同じ文書の中の hash の変更にしない。模擬のデータを初期の状態から始める）
  await page.goto("about:blank")
  await page.goto(`/${hash}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId(testId)).toBeVisible()
}

test.describe("screenshots", { tag: "@webkit" }, () => {
  test("member management", async ({ page }, info) => {
    const shot = await shooter(page, info)
    for (const w of widths(info)) {
      if (w.width) await page.setViewportSize({ width: w.width, height: 900 })
      await ready(page, "#/pages-member-management", "members-list")
      await expect(page.getByTestId("members-count")).toHaveText(/件$/)
      await shot(`members-list${w.name}`)
      const row = page.getByTestId("members-list").getByRole("row").filter({ hasText: "高橋 健" })
      await row.getByRole("button", { name: "高橋 健", exact: true }).click()
      await expect(page.getByTestId("members-sheet-owned")).toHaveText(/件$/)
      await animationsDone(page.getByTestId("members-sheet"))
      await shot(`members-sheet${w.name}`, false)
      await page.getByTestId("members-sheet-role").click()
      await page.getByTestId("members-role-option-rol_hq_viewer").click()
      await expect(page.getByTestId("members-role-impact")).toBeVisible()
      await animationsDone(page.getByTestId("members-role-dialog"))
      await shot(`members-role-dialog${w.name}`, false)
      await page.getByTestId("members-role-dialog").getByRole("button", { name: "キャンセル" }).click()
      await page.keyboard.press("Escape")
      // Sheet が閉じ終わるまで待つ（閉じる途中の Sheet が、右上の操作に重なる）
      await expect(page.getByTestId("members-sheet")).toBeHidden()
      await page.getByTestId("members-invite").click()
      await expect(page.getByTestId("members-invite-dialog")).toBeVisible()
      await animationsDone(page.getByTestId("members-invite-dialog"))
      await shot(`members-invite${w.name}`, false)
    }
  })

  test("member management states", async ({ page }, info) => {
    const shot = await shooter(page, info)
    await ready(page, "#/pages-member-management", "members-list")
    // 結果が不明
    await page.evaluate(() => window.__fdReference!.control.failNext("members.reactivate", "network-after"))
    const row = page.getByTestId("members-list").getByRole("row").filter({ hasText: "小林 直樹" })
    await row.getByRole("button", { name: "小林 直樹の操作" }).click()
    await page.getByRole("menuitem", { name: "利用を再開" }).click({ scroll: "none" })
    await page.getByTestId("members-confirm").getByRole("button", { name: "利用を再開" }).click()
    await page.getByTestId("members-confirm").getByRole("button", { name: "閉じる" }).click()
    await expect(page.getByTestId("members-confirm")).toBeHidden()
    await expect(page.getByTestId("members-unknown")).toBeVisible()
    await shot("members-unknown")
    // 閲覧だけの利用者
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_tanaka"))
    await expect(page.getByTestId("members-list")).toBeVisible()
    await expect(page.getByTestId("members-count")).toHaveText(/件$/)
    await shot("members-read-only")
  })

  test("role management", async ({ page }, info) => {
    const shot = await shooter(page, info)
    for (const w of widths(info)) {
      if (w.width) await page.setViewportSize({ width: w.width, height: 900 })
      await ready(page, "#/pages-role-management?route=admin.roles&roleId=rol_hq_lead", "roles-matrix")
      await shot(`roles-detail${w.name}`)
      await page.getByTestId("roles-edit").click()
      await page.getByTestId("roles-editor-perm-check-audit.view").click()
      await page.getByTestId("roles-editor-perm-check-customers.view").click()
      await expect(page.getByTestId("roles-editor-permissions-error")).toBeVisible()
      await shot(`roles-editor${w.name}`)
      await page.getByTestId("roles-editor-perm-check-customers.view").click()
      await page.getByTestId("roles-editor-save").click()
      await expect(page.getByTestId("roles-impact-members")).toBeVisible()
      await animationsDone(page.getByTestId("roles-impact-dialog"))
      await shot(`roles-impact${w.name}`, false)
      await page.getByTestId("roles-impact-dialog").getByRole("button", { name: "キャンセル" }).click()
      // 編集をやめる（未保存の変更を破棄する）
      await page.getByTestId("roles-editor-cancel").click()
      await page.getByRole("alertdialog").getByRole("button", { name: "変更を破棄" }).click()
      await expect(page.getByTestId("roles-matrix")).toBeVisible()
    }
    // 契約プランでロールを作れない組織（九州支店）
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_watanabe"))
    await expect(page.getByTestId("roles-organization")).toContainText("九州支店")
    await expect(page.getByTestId("roles-create")).toHaveAttribute("aria-disabled", "true")
    await expect(page.getByTestId("roles-list")).toBeVisible()
    await expect(page.getByTestId("roles-list").getByRole("button", { name: /^所有者/ })).toBeVisible()
    await expect(page.getByTestId("roles-list").locator("[aria-busy=true]")).toHaveCount(0)
    await shot("roles-entitlement")
  })

  test("inherited permissions (fixed data)", async ({ page }, info) => {
    const shot = await shooter(page, info)
    await page.goto("/#/pages-administration-checks?case=inherited")
    await expect(page.getByTestId("checks-roles-matrix")).toBeVisible()
    await shot("roles-inherited")
  })
})
