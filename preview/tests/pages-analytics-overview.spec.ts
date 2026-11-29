import { expect, test, type Page } from "@playwright/test"

import { formatMetricValue } from "@/patterns/metric-format"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Analysis Overview（#/pages-analysis-overview）のブラウザでの検品。
// 値は、画面に固定せず、模擬のバックエンドの応答（同じ期間と条件）と照合する。応答の順序は、保留と解放で決める。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const range = { from: "2026-07-01", to: "2026-09-30" }
const all = { regions: [], plans: [], terms: [], ownerIds: [] }

async function open(page: Page, query = "") {
  await page.goto(`/#/pages-analysis-overview${query}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
}

const metricValue = (page: Page, id: string) => page.getByTestId(`overview-metric-${id}`).locator("[data-slot=metric-value]")

async function values(page: Page, metrics: string[], r = range, filters: object = all, workspaceId = "ws_hq") {
  return page.evaluate(
    ({ metrics, r, filters, workspaceId }) => window.__fdReference!.api.analytics.values({ userId: "usr_sato", workspaceId }, { metrics: metrics as never, range: r, filters: filters as never }).then((x) => x.values as Record<string, number | null>),
    { metrics, r, filters, workspaceId }
  )
}

async function openVerify(page: Page) {
  const panel = page.getByTestId("reference-verify")
  if (!(await panel.evaluate((el) => (el as HTMLDetailsElement).open))) await panel.locator("summary").click()
  return panel
}

test.describe("Analysis Overview", { tag: "@webkit" }, () => {
  test("shows the key metrics, the actual period and the time of aggregation from the same data", async ({ page }) => {
    await open(page)
    await expect(page.getByRole("heading", { level: 1, name: "解約の分析" })).toBeVisible()
    await expect(page.getByTestId("overview-applied")).toContainText("期間：2026/07/01〜2026/09/30")
    await expect(page.getByTestId("overview-applied")).toContainText("2026/11/25 10:00 時点の集計")
    const v = await values(page, ["customer-churn-rate", "churned-customers", "churned-mrr", "mrr"])
    await expect(metricValue(page, "churned-customers")).toContainText(formatMetricValue(v["churned-customers"], { unit: "社" })!.text)
    await expect(metricValue(page, "customer-churn-rate")).toContainText(formatMetricValue(v["customer-churn-rate"], { style: "ratio", maximumFractionDigits: 1, minimumFractionDigits: 1 })!.text)
    // 前年同期と比べる（率は pt で示す）
    await expect(page.getByTestId("overview-comparison-customer-churn-rate")).toContainText("pt")
    // 時点の指標（MRR）は、同じ時点（比較期間の最終日）と比べる
    await expect(page.getByTestId("overview-metric-mrr")).toContainText("比較：2025/09/30時点")
    // 明細の件数は、指標の「解約した企業」と同じ集計から求める
    await expect(page.getByTestId("overview-details")).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("overview-details-count")).toContainText(`顧客の明細 ${v["churned-customers"]}件`)
  })

  test("keeps period, granularity, comparison, dimension, metric and view separate in the URL", async ({ page }) => {
    await open(page)
    await page.getByTestId("overview-dimension").click()
    await page.getByRole("option", { name: "地域" }).click()
    await expect(page).toHaveURL(/dimension=region/)
    await page.getByTestId("overview-view").getByRole("radio", { name: "表" }).click()
    await expect(page).toHaveURL(/view=table/)
    await expect(page.getByTestId("overview-trend-content-table")).toBeVisible()
    await page.getByTestId("overview-metric").click()
    await page.getByRole("option", { name: "MRR" }).click()
    await expect(page).toHaveURL(/metric=mrr/)
    await expect(page).toHaveURL(/period=last-quarter/)
    await expect(page).toHaveURL(/comparison=previous-year/)
    await expect(page.getByRole("heading", { level: 2, name: "MRRの推移" })).toBeVisible()
    // 期間のプリセットは、すぐに適用する
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "先月", exact: true }).click()
    await expect(page).toHaveURL(/period=last-month/)
    await expect(page.getByTestId("overview-applied")).toContainText("期間：2026/10/01〜2026/10/31")
    // 再読み込みで同じ条件を復元する
    await page.reload()
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("overview-applied")).toContainText("期間：2026/10/01〜2026/10/31")
    await expect(page.getByRole("heading", { level: 2, name: "MRRの推移" })).toBeVisible()
  })

  test("the breakdown selection filters the trend and details, not the key metrics or the breakdown itself", async ({ page }) => {
    await open(page)
    const before = await metricValue(page, "churned-customers").textContent()
    const bars = page.getByTestId("overview-breakdown-bars")
    await bars.getByRole("button", { name: /^スタンダードで推移と明細を絞り込む/ }).click()
    await expect(bars.getByRole("button", { name: /^スタンダードで推移と明細を絞り込む/ })).toHaveAttribute("aria-pressed", "true")
    // 選択元の内訳は、ほかの区分を消さない
    await expect(bars.locator("li")).toHaveCount(3)
    await expect(page.getByTestId("overview-trend").locator("[data-slot=analysis-scope-note]")).toContainText("プラン：スタンダード（内訳で選択）")
    await expect(page.getByTestId("overview-details").locator("[data-slot=analysis-scope-note]")).toContainText("プラン：スタンダード")
    await expect(page.getByTestId("overview-summary")).toContainText("内訳の選択は、主要な指標には適用していません")
    await expect(metricValue(page, "churned-customers")).toHaveText(before!)
    // 明細は、選んだプランの解約した企業
    await expect(page.getByTestId("overview-details")).toHaveAttribute("data-status", "ready")
    const standard = await values(page, ["churned-customers"], range, { ...all, plans: ["standard"] })
    await expect(page.getByTestId("overview-details-count")).toContainText(`顧客の明細 ${standard["churned-customers"]}件`)
    // 選択を解除する
    await page.getByTestId("overview-breakdown").getByRole("button", { name: /解除/ }).first().click()
    await expect(page.getByTestId("overview-trend").locator("[data-slot=analysis-scope-note]")).toHaveCount(0)
  })

  test("drills down with the actual conditions and the member set, then returns to the origin with the selection restored", async ({ page }) => {
    await open(page)
    await page.getByTestId("overview-breakdown-bars").getByRole("button", { name: /^エンタープライズで推移と明細を絞り込む/ }).click()
    await page.getByRole("link", { name: "スタンダードの明細" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "解約率の明細" })).toBeVisible()
    await expect(page).toHaveURL(/route=analytics\.drill-down/)
    await expect(page).toHaveURL(/from=2026-07-01&to=2026-09-30/)
    await expect(page).toHaveURL(/dimension=plan&members=standard/)
    await expect(page.getByTestId("drill-conditions")).toContainText("プラン：スタンダード")
    const standard = await values(page, ["churned-customers"], range, { ...all, plans: ["standard"] })
    await expect(page.getByTestId("drill-count")).toHaveText(`${standard["churned-customers"]}件`)
    // 元の分析へ戻る：内訳の選択と、押したリンクへのフォーカスを戻す
    await page.getByTestId("drill-back").click()
    await expect(page.getByTestId("overview-breakdown")).toHaveAttribute("data-status", "ready")
    await expect(page.getByRole("link", { name: "スタンダードの明細" })).toBeFocused()
    await expect(page.getByTestId("overview-breakdown-bars").getByRole("button", { name: /^エンタープライズで推移と明細を絞り込む/ })).toHaveAttribute("aria-pressed", "true")
  })

  test("the 'other' group drills down with its actual members", async ({ page }) => {
    await open(page, "?route=analytics.overview&dimension=region")
    await expect(page.getByTestId("overview-breakdown")).toHaveAttribute("data-status", "ready")
    const other = page.getByTestId("overview-breakdown-bars").locator("li[data-key=__other]")
    await expect(other).toContainText(/その他（\d+区分）/)
    // 「その他」は複数の区分の集合のため、内訳の選択にしない
    await expect(other.getByRole("button")).toHaveCount(0)
    await other.getByRole("link", { name: "その他の明細" }).click()
    await expect(page).toHaveURL(/dimension=region&members=[^&]+%2C/)
    await expect(page.getByTestId("drill-conditions")).toContainText(/地域：.+、/)
    // 「その他」の明細の件数は、含まれる地域の集合で集計した解約した企業の数
    const members = new URL(page.url().replace("#/", "")).searchParams.get("members")!.split(",")
    const v = await values(page, ["churned-customers"], range, { ...all, regions: members })
    await expect(page.getByTestId("drill-count")).toHaveText(`${v["churned-customers"]}件`)
  })

  test("A → B → A: a delayed response for the previous workspace is not shown", async ({ page }) => {
    await open(page)
    const hq = await metricValue(page, "churned-customers").textContent()
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    // 前の組織（本社）の保留した応答を解放しても、九州支店の画面に本社の値を示さない
    await page.evaluate(() => window.__fdReference!.control.release({ workspaceId: "ws_hq" }))
    await expect(page.getByTestId("overview-summary")).not.toHaveAttribute("data-status", "ready")
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_hq")
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_hq")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({})
    })
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    await expect(metricValue(page, "churned-customers")).toHaveText(hq!)
  })

  test("independent regions fail independently; the retry fetches again", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("analytics.breakdown", "unavailable"))
    // 失敗を起こしてから、取得し直す（期間を変える）
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "先月", exact: true }).click()
    await expect(page.getByTestId("overview-breakdown")).toHaveAttribute("data-status", "error")
    await expect(page.getByTestId("overview-breakdown")).toContainText("分析のサービスが応答していません")
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    await page.getByTestId("overview-breakdown").getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("overview-breakdown")).toHaveAttribute("data-status", "ready")
  })

  test("permissions: hidden rows are counted for a viewer, and without customer access there are no details or drill links", async ({ page }) => {
    await open(page)
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-user").selectOption("usr_tanaka")
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_tanaka@ws_hq")
    await expect(page.getByTestId("overview-details")).toHaveAttribute("data-status", "ready")
    // 閲覧者は、閲覧を限った顧客の明細を見られない。集計の値には含まれる
    await expect(page.getByTestId("overview-details-hidden")).toBeVisible()
    // 製品の方針で件数を示さない場合
    await page.evaluate(() => window.__fdReference!.control.setHiddenCountPolicy("hide"))
    await page.getByTestId("overview-details").getByRole("link", { name: "すべての明細を見る" }).click()
    await expect(page.getByTestId("drill-concealed")).toBeVisible()
    await expect(page.getByTestId("drill-hidden")).toHaveCount(0)
    await page.goBack()
    // 顧客の閲覧の権限を失う（ほかの管理者による変更）
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_viewer", ["analytics.view"]))
    await expect(page.getByTestId("overview-details")).toContainText("明細を表示する権限がありません")
    await expect(page.getByTestId("overview-summary").getByRole("link", { name: "明細を見る" })).toHaveCount(0)
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    // 分析の閲覧の権限も失うと、画面を表示しない
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_viewer", ["customers.view"]))
    await expect(page.getByTestId("analytics-forbidden")).toBeVisible()
    await expect(page.getByTestId("overview-summary")).toHaveCount(0)
  })
})
