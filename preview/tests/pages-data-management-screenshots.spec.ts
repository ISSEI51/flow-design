import { join } from "node:path"

import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Data Management のスクリーンショット（preview/screenshots/<project>/pages-data-management-*.png。Git の管理外）。
// 範囲：Desktop 1280（既定）と 1440、幅 320px、Pixel 7、WebKit（デスクトップと iPhone 15）。
// 状態：一覧、簡易の詳細、選択と一括操作、条件、空、取得の失敗、詳細、登録（初期、エラー、結果不明）、編集（競合、権限）、閲覧者。
// 保存した画像は、目視で確かめる。撮影だけで完了にしない。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

async function open(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}
const listReady = (page: Page) => expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")

test.describe("screenshots", { tag: "@webkit" }, () => {
  test("capture the list", async ({ page, isMobile }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await page.emulateMedia({ reducedMotion: "reduce" })
    const shot = (name: string, fullPage = true) => page.screenshot({ path: `${dir}/pages-data-management-${name}.png`, fullPage })
    await open(page, "#/pages-data-list")
    await listReady(page)
    await shot("list")
    if (!isMobile) {
      const initial = page.viewportSize()!
      for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 900 })
        await listReady(page)
        await shot(`list-${width}`)
      }
      await page.setViewportSize(initial)
    }
    await page.locator("[data-slot=data-table-row-trigger]").first().click()
    await expect(page.getByTestId("data-list-sheet")).toHaveCSS("opacity", "1")
    await shot("list-sheet", false)
    await page.getByRole("button", { name: "詳細を閉じる" }).click()
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").nth(0).click()
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").nth(2).click()
    await shot("list-selection", false)
    if (isMobile) {
      await page.getByTestId("data-list-filters-open").click()
      await expect(page.getByTestId("data-list-filters")).toBeVisible()
      await shot("list-filters", false)
    } else {
      await page.getByTestId("data-list-more").click()
      await shot("list-more", false)
      await page.keyboard.press("Escape")
    }
  })

  test("capture empty, failure and viewer states", async ({ page }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await page.emulateMedia({ reducedMotion: "reduce" })
    const shot = (name: string) => page.screenshot({ path: `${dir}/pages-data-management-${name}.png`, fullPage: true })
    await open(page, "#/pages-data-list")
    await listReady(page)
    await page.getByTestId("data-list-search").fill("該当しない会社名")
    await expect(page.getByText("条件に一致する顧客はありません")).toBeVisible()
    await shot("list-no-results")
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.list", "unavailable"))
    await page.getByTestId("data-list-search").fill("株式会社")
    await expect(page.getByText("顧客の一覧を取得できませんでした")).toBeVisible()
    await shot("list-error")
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_tanaka"))
    await listReady(page)
    await shot("list-viewer")
  })

  test("capture the detail and the forms", async ({ page }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await page.emulateMedia({ reducedMotion: "reduce" })
    const shot = (name: string, fullPage = true) => page.screenshot({ path: `${dir}/pages-data-management-${name}.png`, fullPage })
    await open(page, "#/pages-record-detail?route=data.detail&customerId=cus_0002")
    await expect(page.getByTestId("record-detail-contract-table")).toBeVisible()
    await expect(page.getByTestId("record-detail-activity-list")).toBeVisible()
    await shot("detail")
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click({ scroll: "none" })
    await expect(page.getByRole("alertdialog")).toHaveCSS("opacity", "1")
    await expect(page.getByRole("alertdialog")).toContainText("削除できません")
    await shot("detail-delete", false)
    await page.keyboard.press("Escape")

    await open(page, "#/pages-record-create")
    await expect(page.locator("#record-create-name")).toBeVisible()
    await expect(page.getByTestId("record-create-owner")).toBeEnabled()
    await expect(page.getByTestId("record-create-owner")).not.toContainText("読み込み中")
    await shot("create")
    await page.locator("#record-create-name").fill(await page.evaluate(() => window.__fdReference!.control.data().customers[3].name))
    await page.locator("#record-create-name").blur()
    await expect(page.getByTestId("record-create-name-result")).toBeVisible()
    await page.getByTestId("record-create-show-details").click()
    await page.locator("#record-create-email").fill("yamada@")
    await page.locator("#record-create-email").blur()
    await shot("create-errors")
    await page.locator("#record-create-name").fill("株式会社撮影用")
    await page.locator("#record-create-email").fill("")
    // 会社名の重複の確認（入力が止まってから 400ms 後に始まる）が終わるのを待ってから、地域を選ぶ（撮影する状態をそろえる）。
    // 以前は、確認中に会社名の下へ 1 行の表示が出て地域の欄が動き、開いた一覧が閉じることがあった（run 48426530062 の
    // webkit-mobile と run 48263142177 の webkit）。#66 の修正の後は、確認中と結果の表示は配置を変えない
    await expect
      .poll(() => page.evaluate(() => window.__fdReference!.control.requests("customers.check-name").some((r) => r.key === "株式会社撮影用" && r.settled)))
      .toBe(true)
    await expect(page.getByTestId("record-create-name-checking")).toHaveCount(0)
    await page.locator("#record-create-region").click()
    await page.getByRole("option", { name: "関東" }).click({ scroll: "none" })
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.create", "network-after"))
    await page.getByTestId("record-create-submit").click()
    await expect(page.getByTestId("record-create-error")).toBeVisible()
    await shot("create-unknown")

    await open(page, "#/pages-record-edit?route=data.edit&customerId=cus_0002")
    await expect(page.locator("#record-edit-name")).not.toHaveValue("")
    await expect(page.getByTestId("record-edit-owner")).toBeEnabled()
    await expect(page.getByTestId("record-edit-owner")).not.toContainText("読み込み中")
    await shot("edit")
    await page.locator("#record-edit-contactName").fill("入力した氏名")
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { contactName: "ほかの人の氏名", phone: "03-0000-0000" }))
    await expect(page.getByTestId("record-edit-conflict")).toBeVisible()
    await shot("edit-conflict")
    await page.getByTestId("record-edit-keep-mine").click()
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", ["customers.view", "contracts.view"]))
    await expect(page.getByTestId("record-edit-blocked")).toBeVisible()
    await shot("edit-no-permission")
  })
})
