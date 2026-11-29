import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Drill-down Detail（#/pages-drill-down-detail）のブラウザでの検品。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const base = "?route=analytics.drill-down&metric=churned-customers&from=2026-07-01&to=2026-09-30"

async function open(page: Page, query = base) {
  await page.goto(`/#/pages-drill-down-detail${query}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", /ready|error/)
}

const rowsOf = (page: Page) => page.getByTestId("drill-table").locator("tbody tr")

test.describe("Drill-down Detail", { tag: "@webkit" }, () => {
  test("the heading states the metric, actual period, filters, member, unit and time; the count matches the metric", async ({ page }) => {
    await open(page, `${base}&terms=annual&dimension=plan&members=standard`)
    await expect(page.getByRole("heading", { level: 1, name: "解約した企業の明細" })).toBeVisible()
    const conditions = page.getByTestId("drill-conditions")
    await expect(conditions).toContainText("期間：2026/07/01〜2026/09/30")
    await expect(conditions).toContainText("絞り込み：契約期間：1年契約")
    await expect(conditions).toContainText("選んだ区分：プラン スタンダード")
    await expect(conditions).toContainText("1 行は 1 つの顧客")
    await expect(conditions).toContainText("2026/11/25 10:00 時点の集計")
    const v = await page.evaluate(() =>
      window.__fdReference!.api.analytics.values({ userId: "usr_sato", workspaceId: "ws_hq" }, { metrics: ["churned-customers"], range: { from: "2026-07-01", to: "2026-09-30" }, filters: { regions: [], plans: ["standard"], terms: ["annual"], ownerIds: [] } })
    )
    await expect(page.getByTestId("drill-count")).toHaveText(`${v.values["churned-customers"]}件`)
  })

  test("a rate's details are its numerator; the population is explained", async ({ page }) => {
    await open(page, "?route=analytics.drill-down&metric=customer-churn-rate&from=2026-07-01&to=2026-09-30")
    await expect(page.getByTestId("drill-population")).toContainText("分母：期間の初日の前日の契約企業数")
    await expect(page.getByTestId("drill-population")).toContainText("明細は、率の分子にあたる顧客です")
  })

  test("a member outside the inherited filters is a conflict, not all rows; an unknown member is rejected without retry", async ({ page }) => {
    await open(page, `${base}&plans=light&dimension=plan&members=standard`)
    await expect(page.getByTestId("drill-conflict")).toBeVisible()
    await expect(page.getByTestId("drill-table")).toHaveCount(0)
    await open(page, `${base}&dimension=owner&members=usr_ghost`)
    await expect(page.getByTestId("drill-results")).toContainText("条件が正しくないため、集計できません")
    await expect(page.getByTestId("drill-results").getByRole("button", { name: "再試行" })).toHaveCount(0)
    // 元の分析へ戻る操作は残る
    await expect(page.getByTestId("drill-back")).toBeVisible()
  })

  test("sort, page and the open row are in the URL; the search term is not", async ({ page }) => {
    await open(page)
    await page.getByTestId("drill-table").getByRole("button", { name: "会社名" }).click()
    await expect(page).toHaveURL(/sort=customerName/)
    await expect(page.getByTestId("drill-table").locator("th").first()).toHaveAttribute("aria-sort", /ascending|descending/)
    const total = Number((await page.getByTestId("drill-count").textContent())!.replace(/\D/g, ""))
    await page.locator("[data-slot=pagination-link]", { hasText: /^2$/ }).click()
    await expect(page).toHaveURL(/page=1/)
    await expect(rowsOf(page)).toHaveCount(total - 25)
    // 検索は、入力が止まってから適用する（ボタンを押さない）。IME の変換中は適用しない（DataTableSearch）
    await page.getByTestId("drill-search").fill("株式会社")
    await expect(page.getByTestId("drill-population")).toContainText("検索に一致した明細")
    expect(page.url()).not.toContain(encodeURIComponent("株式会社"))
    // 検索で 1 ページ目に戻る
    await expect(page).not.toHaveURL(/page=1/)
  })

  test("opens a row in a sheet, goes to the customer, and comes back to the same search, page and row", async ({ page }) => {
    await open(page)
    await page.getByTestId("drill-search").fill("株式会社")
    await expect(page.getByTestId("drill-population")).toContainText("検索に一致した明細")
    const first = rowsOf(page).first()
    const name = (await first.locator("td").first().textContent())!
    await first.getByRole("button", { name: `${name}の詳細を開く` }).click()
    await expect(page).toHaveURL(/open=cus_/)
    const sheet = page.getByTestId("drill-sheet")
    await expect(sheet.getByRole("heading", { name })).toBeVisible()
    await sheet.getByTestId("drill-open-customer").click()
    // Data Management の顧客の詳細（このプレビューでは、接続していない移動先の検証用の表示）
    await expect(page.getByTestId("reference-unconnected")).toHaveAttribute("data-route", "data.detail")
    await page.goBack()
    await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("drill-search")).toHaveValue("株式会社")
    await expect(page).not.toHaveURL(/open=/)
    await expect(rowsOf(page).first().getByRole("button", { name: `${name}の詳細を開く` })).toBeFocused()
  })

  test("an open row that is no longer in the results says so, and closing returns focus to the table", async ({ page }) => {
    await open(page, `${base}&open=cus_9999`)
    const sheet = page.getByTestId("drill-sheet")
    await expect(sheet.getByTestId("drill-sheet-missing")).toBeVisible()
    await sheet.getByRole("button", { name: "閉じる" }).click()
    await expect(page).not.toHaveURL(/open=/)
    await expect(page.getByTestId("drill-results").getByRole("heading", { name: "顧客の一覧" }).locator("span")).toBeFocused()
  })

  test("when the open row is deleted by someone else, the sheet says so and closing returns focus to the table", async ({ page }) => {
    await open(page)
    const first = rowsOf(page).first()
    const name = (await first.locator("td").first().textContent())!
    await first.getByRole("button", { name: `${name}の詳細を開く` }).click()
    await expect(page.getByTestId("drill-sheet").getByRole("heading", { name })).toBeVisible()
    const id = new URL(page.url().replace("#/", "")).searchParams.get("open")!
    await page.evaluate((id) => window.__fdReference!.control.deleteCustomer(id), id)
    await expect(page.getByTestId("drill-sheet-missing")).toBeVisible()
    await page.getByTestId("drill-sheet").getByRole("button", { name: "閉じる" }).click()
    await expect(page.getByTestId("drill-results").getByRole("heading", { name: "顧客の一覧" }).locator("span")).toBeFocused()
  })

  test("a member without its dimension is rejected, not widened to all rows", async ({ page }) => {
    await open(page, `${base}&members=standard`)
    await expect(page.getByTestId("drill-results")).toContainText("条件が正しくないため、集計できません")
    await expect(page.getByTestId("drill-table")).toHaveCount(0)
  })

  test("a failure of the details keeps the way back; retry fetches again", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("analytics.details", "network-before"))
    await page.getByTestId("drill-table").getByRole("button", { name: "解約日" }).click()
    await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", "error")
    await expect(page.getByTestId("drill-back")).toBeVisible()
    await page.getByTestId("drill-results").getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", "ready")
  })
})
