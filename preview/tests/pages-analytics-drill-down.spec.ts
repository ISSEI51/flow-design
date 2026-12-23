import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { openedOverlay } from "./helpers"
import { collectPageErrors } from "./page-errors"

// Drill-down Detail（#/pages-drill-down-detail）のブラウザでの検品。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const base = "?route=analytics.drill-down&metric=churned-customers&from=2026-07-01&to=2026-09-30"

/**
 * 時計を入れる（ページを開く前）。止めるまでは、入れた時刻から実時間で進む。戻り値は入れた時刻。
 * 検索の待ち時間は、操作の速さに依存しないよう、時計を止めて runFor で進める。止める時刻は、ページの Date.now() から求めない
 * （読んでから pauseAt の処理までの間も時計が実時間で進み、止める時刻を過ぎると clock.pauseAt が Cannot fast-forward to the past で
 * 失敗する）。入れた時刻から test の期限（30 秒）より後の固定の時刻（pausePoint）で止める。止めるときに、その時刻までに予定された
 * タイマーは実行される
 */
async function installClock(page: Page) {
  const t0 = Date.now()
  await page.clock.install({ time: t0 })
  return t0
}
/**
 * n 回目に止める時刻（入れた時刻 t0 から n × 60 秒）。止めた後に runFor で進めた時間と、resume の後に実時間で進んだ時間を足しても、
 * test の期限（30 秒）の間は次の時刻に届かない
 */
const pausePoint = (t0: number, n: number) => t0 + n * 60_000

async function open(page: Page, query = base) {
  await page.goto(`/#/pages-drill-down-detail${query}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", /ready|error/)
}

test("in English, the list heading starts with a capital letter (Customer list, not customer list)", async ({ page }) => {
  await page.goto(`/?locale=en#/pages-drill-down-detail${base}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", "ready")
  await expect(page.getByRole("heading", { name: "Customer list", exact: true })).toBeVisible()
  await expect(page.getByRole("heading", { name: "customer list", exact: true })).toHaveCount(0)
})

const rowsOf = (page: Page) => page.getByTestId("drill-table").locator("tbody tr")

test.describe("Drill-down Detail", { tag: "@webkit" }, () => {
  test("the heading states the metric, actual period, filters, member, unit and time; the count matches the metric", async ({ page }) => {
    await open(page, `${base}&terms=annual&dimension=plan&members=standard`)
    await expect(page.getByRole("heading", { level: 1, name: "解約した企業の明細" })).toBeVisible()
    const conditions = page.getByTestId("drill-conditions")
    await expect(conditions).toContainText("期間：2026/07/01〜2026/09/30")
    await expect(conditions).toContainText("絞り込み（契約期間：1年契約）")
    await expect(conditions).toContainText("選んだ区分：プラン スタンダード")
    // 1 行が何にあたるかは、一覧の見出しで分かるため、条件の下では繰り返さない
    await expect(conditions).not.toContainText("1 行は 1 つの")
    // 集計の時刻より前に終わった期間（7〜9 月）の明細には、集計の時刻を示さない
    await expect(conditions).not.toContainText("時点の集計")
    const v = await page.evaluate(() =>
      window.__fdReference!.api.analytics.values({ userId: "usr_sato", workspaceId: "ws_hq" }, { metrics: ["churned-customers"], range: { from: "2026-07-01", to: "2026-09-30" }, filters: { regions: [], plans: ["standard"], terms: ["annual"], ownerIds: [] } })
    )
    await expect(page.getByTestId("drill-count")).toHaveText(`${v.values["churned-customers"]}件`)
    // 期間の合計の指標で、指標の値が件数と同じ場合は、件数と同じ値を文で繰り返さない
    await expect(page.getByTestId("drill-explanation")).toHaveCount(0)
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
    const header = (name: string) => page.getByTestId("drill-table").getByRole("button", { name })
    // 文字の列は昇順から、日付と金額は降順から（Data Table の規則）
    await header("会社名").click()
    await expect(page).toHaveURL(/sort=customerName/)
    await expect(page.getByRole("columnheader", { name: "会社名" })).toHaveAttribute("aria-sort", "ascending")
    await header("解約日").click()
    await expect(page).toHaveURL(/sort=date&desc=1/)
    await expect(page.getByRole("columnheader", { name: "解約日" })).toHaveAttribute("aria-sort", "descending")
    const total = Number((await page.getByTestId("drill-count").textContent())!.replace(/\D/g, ""))
    await page.locator("[data-slot=pagination-link]", { hasText: /^2$/ }).click()
    await expect(page).toHaveURL(/page=1/)
    await expect(rowsOf(page)).toHaveCount(total - 25)
    // 検索は、入力が止まってから適用する（ボタンを押さない）。件数は、適用した語の結果
    await page.getByTestId("drill-search").fill("物産")
    await expect(page.getByTestId("drill-population")).toContainText("「物産」に一致した明細")
    const expected = await page.evaluate(() =>
      window.__fdReference!.api.analytics.details({ userId: "usr_sato", workspaceId: "ws_hq" }, { metric: "churned-customers", range: { from: "2026-07-01", to: "2026-09-30" }, search: "物産" }).then((r) => r.total)
    )
    expect(expected).toBeGreaterThan(0)
    expect(expected).toBeLessThan(total)
    await expect(page.getByTestId("drill-count")).toHaveText(`${expected}件`)
    expect(page.url()).not.toContain(encodeURIComponent("物産"))
    // 検索で 1 ページ目に戻る
    await expect(page).not.toHaveURL(/page=1/)
  })

  test("IME composition does not search until the text is committed, even after the wait", async ({ page }) => {
    // 検索の待ち時間（300ms）を、実時間で待たずに進める（Playwright の時計）
    const t0 = await installClock(page)
    await open(page)
    await page.clock.pauseAt(pausePoint(t0, 1))
    const input = page.getByTestId("drill-search")
    await input.focus()
    await page.evaluate(() => document.querySelector('[data-testid="drill-search"]')!.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })))
    await page.keyboard.insertText("ぶ")
    // 変換中の文字（「ぶ」）は、待ち時間を過ぎても適用しない
    await page.clock.runFor(1000)
    const during = await page.evaluate(() => window.__fdReference!.control.requests("analytics.details").map((r) => JSON.stringify(r)))
    expect(during.some((r) => r.includes("ぶ"))).toBe(false)
    await input.selectText()
    await page.keyboard.insertText("物")
    await page.evaluate(() => document.querySelector('[data-testid="drill-search"]')!.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "物" })))
    await page.clock.runFor(1000)
    await page.clock.resume()
    await expect(page.getByTestId("drill-population")).toContainText("「物」に一致した明細")
    const searched = await page.evaluate(() => window.__fdReference!.control.requests("analytics.details").map((r) => JSON.stringify(r)))
    expect(searched.some((r) => r.includes("ぶ"))).toBe(false)
    expect(searched.some((r) => r.includes("物"))).toBe(true)
  })

  test("sorting or opening a row while the search is waiting is not undone when the search is applied", async ({ page }) => {
    const t0 = await installClock(page)
    // 2 ページ目から始める（検索を適用すると、1 ページ目に戻すために URL の条件を書き直す。そのときに、待ち時間の間の操作を消さない）
    // 並べ替え：入力から 300ms の間（時計を止めている）に並べ替え、その後で検索を適用する
    await open(page, `${base}&page=1`)
    await page.clock.pauseAt(pausePoint(t0, 1))
    await page.getByTestId("drill-search").fill("株")
    await page.getByTestId("drill-table").getByRole("button", { name: "会社名" }).click()
    await expect(page).toHaveURL(/sort=customerName/)
    await page.clock.runFor(1000)
    await page.clock.resume()
    await expect(page.getByTestId("drill-population")).toContainText("「株」に一致した明細")
    await expect(page).toHaveURL(/sort=customerName/)
    // 明細を開く：待ち時間の間に開いた明細は、検索を適用しても閉じない
    // この goto は hash だけの移動で、新しい URL の画面の描画を待たずに終わる。open の待ち（data-status）は前の URL の画面
    // （並べ替えと検索の後）で成り立つため、2 ページ目（page=1）を表示したことを、現在のページのリンク「2」で待つ
    await open(page, `${base}&page=1`)
    await expect(page.locator("[data-slot=pagination-link][aria-current=page]", { hasText: /^2$/ })).toBeVisible()
    await page.clock.pauseAt(pausePoint(t0, 2))
    await page.getByTestId("drill-search").fill("株")
    await rowsOf(page).first().getByRole("button").click()
    await expect(page).toHaveURL(/open=cus_/)
    await page.clock.runFor(1000)
    await page.clock.resume()
    await expect(page.getByTestId("drill-population")).toContainText("「株」に一致した明細")
    await expect(page).toHaveURL(/open=cus_/)
    await expect(page).not.toHaveURL(/page=1/)
  })

  test("applying the search returns to the first page", async ({ page }) => {
    const t0 = await installClock(page)
    await open(page, `${base}&page=1`)
    await page.clock.pauseAt(pausePoint(t0, 1))
    await page.getByTestId("drill-search").fill("株")
    await expect(page).toHaveURL(/page=1/)
    await page.clock.runFor(1000)
    await page.clock.resume()
    await expect(page.getByTestId("drill-population")).toContainText("「株」に一致した明細")
    await expect(page).not.toHaveURL(/page=1/)
  })

  test("re-checking permissions keeps the search field and the open sheet; focus inside the sheet moves to its title", async ({ page }) => {
    await open(page)
    await page.getByTestId("drill-search").fill("株")
    await expect(page.getByTestId("drill-population")).toContainText("「株」に一致した明細")
    const first = rowsOf(page).first()
    const name = (await first.locator("td").first().textContent())!
    await first.getByRole("button", { name: `${name}の詳細を開く` }).click()
    const sheet = page.getByTestId("drill-sheet")
    await expect(sheet.getByRole("heading", { name })).toBeVisible()
    await sheet.getByTestId("drill-open-customer").focus()
    await page.evaluate(() => window.__fdReference!.control.hold("access.get"))
    // ほかのロールの変更（認可の版が進む）
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_viewer", ["analytics.view", "customers.view"]))
    await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", "loading")
    // Sheet は開いたまま。内容が外れたため、フォーカスは Sheet の見出しへ移る（body に残さない）
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole("heading", { name: "読み込み中" })).toBeFocused()
    await expect(page.getByTestId("drill-search")).toHaveValue("株")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("access.get")
      await c.release({ kind: "access.get" })
    })
    await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", "ready")
    await expect(sheet.getByRole("heading", { name })).toBeVisible()
    // 確認の後に、フォーカスを勝手に動かさない（見出しのまま）
    await expect(sheet.getByRole("heading", { name })).toBeFocused()
  })

  test("a failed fetch keeps the search field and its focus; the open sheet says it cannot show the row", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failAlways("analytics.details", "unavailable"))
    await page.getByTestId("drill-search").fill("株")
    await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", "error")
    await expect(page.getByTestId("drill-search")).toBeFocused()
    await expect(page.getByTestId("drill-search")).toHaveValue("株")
    // 開いている明細：取得に失敗したら、読み込み中と示し続けず、表示できないことを示す
    // （失敗を解除して、同じ検索語で再試行してから、検索語を消す）
    await page.evaluate(() => window.__fdReference!.control.clearFailures())
    await page.getByTestId("drill-results").getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", "ready")
    await page.getByTestId("drill-search").fill("")
    await expect(page.getByTestId("drill-population")).not.toContainText("に一致した明細")
    const first = rowsOf(page).first()
    const name = (await first.locator("td").first().textContent())!
    await first.getByRole("button", { name: `${name}の詳細を開く` }).click()
    await expect(page.getByTestId("drill-sheet").getByRole("heading", { name })).toBeVisible()
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failAlways("analytics.details", "unavailable")
      // ほかの利用者の変更（業務データの版が進み、取得し直す）
      c.setTarget("ws_hq", "revenue", "2026-09", 1)
    })
    await expect(page.getByTestId("drill-sheet-unavailable")).toBeVisible()
    await expect(page.getByTestId("drill-sheet").getByRole("heading", { name: "明細を表示できません" })).toBeVisible()
  })

  test("opens a row in a sheet, goes to the customer, and comes back to the same search, page and row", async ({ page }) => {
    await open(page)
    await page.getByTestId("drill-search").fill("株式会社")
    await expect(page.getByTestId("drill-population")).toContainText("「株式会社」に一致した明細")
    const first = rowsOf(page).first()
    const name = (await first.locator("td").first().textContent())!
    await first.getByRole("button", { name: `${name}の詳細を開く` }).click()
    await expect(page).toHaveURL(/open=cus_/)
    const sheet = page.getByTestId("drill-sheet")
    await openedOverlay(sheet)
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
    await openedOverlay(sheet)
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
    await openedOverlay(page.getByTestId("drill-sheet"))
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
    // 不正な条件は、取得の失敗（赤）ではなく、注意として示す
    await expect(page.getByTestId("drill-results").locator("[data-slot=data-region-error]")).toHaveAttribute("data-variant", "warning")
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
