import { join } from "node:path"

import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Analytics の Pages のスクリーンショット（preview/screenshots/<project>/pages-analytics-*.png。Git の管理外）。
// 範囲：Desktop 1280（既定）と 1440、幅 320px、Pixel 7、WebKit（デスクトップと iPhone 15）。
// 状態：初期の表示、表の表示、内訳の選択、読み込み中、領域の失敗、権限の不足、1 つの地域の組織、目標、明細と簡易の詳細、
// 区分の衝突。保存した画像は、目視で確かめる。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

/** 横にはみ出した要素（ページの横スクロールの原因）。ない場合は空 */
const overflowing = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth
    if (document.documentElement.scrollWidth <= width) return []
    return Array.from(document.querySelectorAll<HTMLElement>("body *"))
      .filter((el) => el.getBoundingClientRect().right > width + 0.5)
      .slice(0, 5)
      .map((el) => `${el.tagName}[${el.dataset.slot ?? el.dataset.testid ?? ""}] ${el.textContent?.slice(0, 40)}`)
  })

/** 新しい文書で開く（模擬のバックエンドを初期の状態にする。同じ文書のハッシュの変更にしない） */
async function fresh(page: Page, hash: string) {
  await page.goto("about:blank")
  await page.goto(`/${hash}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}

async function settle(page: Page, testId: string) {
  await expect(page.getByTestId(testId)).toHaveAttribute("data-status", "ready")
}

test.describe("screenshots", { tag: "@webkit" }, () => {
  test("capture the analytics pages", async ({ page, isMobile }, info) => {
    test.setTimeout(120_000)
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await page.emulateMedia({ reducedMotion: "reduce" })
    const shot = async (name: string) => {
      // グラフ（Recharts の ResponsiveContainer）は、縦のスクロールバーが出た後の幅に、大きさの監視で合わせ直す。合わせ終わるまで待つ
      await expect.poll(() => overflowing(page)).toEqual([])
      await page.screenshot({ path: `${dir}/pages-analytics-${name}.png`, fullPage: true })
    }
    const widths = async (name: string, ready: () => Promise<void>) => {
      if (isMobile) return
      const initial = page.viewportSize()!
      for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 900 })
        await ready()
        await shot(`${name}-${width}`)
      }
      await page.setViewportSize(initial)
    }

    // ---------------------------------------------------------------- Analysis Overview
    await fresh(page, "#/pages-analysis-overview")
    for (const id of ["overview-summary", "overview-trend", "overview-breakdown", "overview-details"]) await settle(page, id)
    await shot("overview")
    await widths("overview", () => settle(page, "overview-details"))
    // 内訳の選択と、推移の表
    await page.getByTestId("overview-breakdown-bars").getByRole("button", { name: /^スタンダードで推移と明細を絞り込む/ }).click()
    await page.getByTestId("overview-view").getByRole("radio", { name: "表" }).click()
    await settle(page, "overview-trend")
    await settle(page, "overview-details")
    await shot("overview-selected-table")
    // 読み込み中（集計の応答を保留して、期間を変える）と、領域の失敗
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.series"))
    await page.evaluate(() => window.__fdReference!.control.failNext("analytics.breakdown", "unavailable"))
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "先月", exact: true }).click({ scroll: "none" })
    await expect(page.getByTestId("overview-breakdown")).toHaveAttribute("data-status", "error")
    await expect(page.getByTestId("overview-trend").locator("[data-slot=analysis-region-stale][data-visible]")).toBeVisible()
    await shot("overview-loading-error")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.series")
      await c.release({})
    })
    // 1 つの地域だけの組織（九州支店）と、顧客の閲覧の権限がない利用者
    await fresh(page, "#/pages-analysis-overview")
    await settle(page, "overview-summary")
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_watanabe"))
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_watanabe@ws_kyushu")
    await settle(page, "overview-details")
    await shot("overview-kyushu")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.signInAs("usr_tanaka")
      c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
    })
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_tanaka@ws_hq")
    await expect(page.getByTestId("overview-details")).toContainText("明細を表示する権限がありません")
    await settle(page, "overview-breakdown")
    await shot("overview-no-details")

    // ---------------------------------------------------------------- Comparison Report
    await fresh(page, "#/pages-comparison-report?route=analytics.comparison&period=last-month&comparison=previous-month&target=1&metric=mrr")
    for (const id of ["comparison-summary", "comparison-series", "comparison-breakdown", "comparison-bridge"]) await settle(page, id)
    await shot("comparison")
    await widths("comparison", () => settle(page, "comparison-bridge"))
    // 公平でない比較（集計の途中の今月）
    await fresh(page, "#/pages-comparison-report?route=analytics.comparison&period=this-month&comparison=previous-month")
    await settle(page, "comparison-summary")
    await settle(page, "comparison-series")
    await shot("comparison-in-progress")

    // ---------------------------------------------------------------- Drill-down Detail
    await fresh(page, "#/pages-drill-down-detail?route=analytics.drill-down&metric=churned-mrr&from=2026-07-01&to=2026-09-30&dimension=plan&members=standard")
    await settle(page, "drill-results")
    await shot("drill-down")
    await widths("drill-down", () => settle(page, "drill-results"))
    const first = page.getByTestId("drill-table").locator("tbody tr").first()
    await first.getByRole("button").click()
    await expect(page.getByTestId("drill-sheet")).toHaveCSS("opacity", "1")
    await page.screenshot({ path: `${dir}/pages-analytics-drill-down-sheet.png` })
    await page.getByTestId("drill-sheet").getByRole("button", { name: "閉じる" }).click()
    await fresh(page, "#/pages-drill-down-detail?route=analytics.drill-down&metric=churned-customers&from=2026-07-01&to=2026-09-30&plans=light&dimension=plan&members=standard")
    await expect(page.getByTestId("drill-conflict")).toBeVisible()
    await shot("drill-down-conflict")
  })
})
