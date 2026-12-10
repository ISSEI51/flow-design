import { expect, test, type Page } from "@playwright/test"

import { formatMetricValue } from "@/patterns/metric-format"

import type { ReferenceBackend } from "../src/reference"
import { saveReadyFailure, type ReadyFailure } from "./analytics-ready-failure-probe"
import { countIntlCalls, intlCallsAtReady } from "./intl-calls"
import { collectPageErrors } from "./page-errors"

// Comparison Report（#/pages-comparison-report）のブラウザでの検品。値は、模擬のバックエンドの応答と照合する。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const all = { regions: [], plans: [], terms: [], ownerIds: [] }
const october = { from: "2026-10-01", to: "2026-10-31" }
const september = { from: "2026-09-01", to: "2026-09-30" }
const yen = { style: "currency" as const, unit: "円" }

let failedReady: ReadyFailure | null = null
test.afterEach(async () => {
  const failure = failedReady
  failedReady = null
  await saveReadyFailure(failure)
})

async function open(page: Page, query = "", recordReadyFailure = false) {
  await page.goto(`/#/pages-comparison-report${query}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  const ready = expect(page.getByTestId("comparison-summary")).toHaveAttribute("data-status", "ready")
  if (!recordReadyFailure || process.platform !== "linux" || test.info().project.name !== "webkit") return ready
  try {
    await ready
  } catch (error) {
    failedReady = { page, caseKey: "comparison-73", failedAt: performance.now() }
    throw error
  }
}

async function values(page: Page, metrics: string[], r: { from: string; to: string }, workspaceId = "ws_hq") {
  return page.evaluate(
    ({ metrics, r, workspaceId, all }) => window.__fdReference!.api.analytics.values({ userId: "usr_sato", workspaceId }, { metrics: metrics as never, range: r, filters: all as never }).then((x) => x.values as Record<string, number | null>),
    { metrics, r, workspaceId, all }
  )
}

test.describe("Comparison Report", { tag: "@webkit" }, () => {
  test("states the actual current and comparison periods first, and compares each metric with a fair basis", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("comparison-periods")).toContainText("現在 2026/10/01〜2026/10/31 と 前月 2026/09/01〜2026/09/30")
    // 月の全体どうしの比較では、比較の方式（暦の期間）と、時点の指標の比較の日（上の 2 つの期間の最終日）を重ねて書かない
    await expect(page.getByTestId("comparison-periods")).not.toContainText("比較の方式")
    await expect(page.getByTestId("comparison-periods")).not.toContainText("時点の指標は")
    // 比較の選択の下は比較期間だけ。月ごとの日数の違い（31 日間と 30 日間）は判断を変えないため書き添えない
    await expect(page.locator("[data-slot=comparison-range]")).toHaveText("2026/09/01〜2026/09/30")
    // 絞り込みがなく、確定した過去の期間では、条件と集計の時刻の行を示さない
    await expect(page.getByTestId("comparison-applied")).toHaveCount(0)
    const cur = await values(page, ["revenue", "mrr"], october)
    const base = await values(page, ["revenue"], september)
    const pointBase = await values(page, ["mrr"], { from: "2026-09-30", to: "2026-09-30" })
    const table = page.getByTestId("comparison-detail-table")
    await expect(table.locator("tr[data-row-key=revenue]")).toContainText(formatMetricValue(cur.revenue, yen)!.text)
    await expect(table.locator("tr[data-row-key=revenue]")).toContainText(formatMetricValue(base.revenue, yen)!.text)
    await expect(table.locator("tr[data-row-key=mrr]")).toContainText(formatMetricValue(pointBase.mrr, yen)!.text)
    // 時点の指標は、同じ時点（2 つの期間の最終日）と比べる。2 つの日は詳細表の同じ行で確かめられる
    await expect(table.locator("tr[data-row-key=mrr]")).toContainText("時点の値（2026/10/31）")
    await expect(table.locator("tr[data-row-key=mrr]")).toContainText("2026/09/30")
    await expect(table.locator("tr[data-row-key=active-customers]")).toContainText("時点の値（2026/10/31）")
    // 率の差は pt
    await expect(page.getByTestId("comparison-diff-customer-churn-rate")).toContainText("pt")
  })

  test("an in-progress period is not compared as a change; an unavailable comparison is kept with its reason", async ({ page }) => {
    await open(page, "?route=analytics.comparison&period=this-month&comparison=previous-month")
    // 今日を含む期間は、集計の途中の値と比較期間の確定した値を比べることになる。増減の代わりに理由を示す
    // 増減を示さず、比較期間の値だけを参考に示す
    await expect(page.getByTestId("comparison-key-revenue")).toContainText("比較できません")
    await expect(page.getByTestId("comparison-key-revenue")).not.toContainText("%")
    // 詳しい理由は 1 回だけ示す（開発者向けの文を示さない）。時点の指標も比べられないため、「時点の指標は〜を比べます」と示さない
    await expect(page.getByTestId("comparison-unfair")).toHaveText("今日のデータは集計の途中のため、どの指標も、比較期間との増減を示しません。")
    await expect(page.getByTestId("comparison-periods")).not.toContainText("時点の指標は")
    // 途中の期間では、値の意味を変える条件を残す：比較の方式（同じ経過日数）と、集計の時刻
    await expect(page.getByTestId("comparison-periods")).toContainText("比較の方式：同じ経過日数")
    await expect(page.getByTestId("comparison-applied")).toHaveText("2026/11/25 10:00 時点の集計")
    await expect(page.getByTestId("comparison-summary").getByText("今日のデータは集計の途中のため")).toHaveCount(0)
    for (const id of ["comparison-summary", "comparison-table", "comparison-periods"]) await expect(page.getByTestId(id)).not.toContainText("渡す")
    // 比較期間が重なる比較（過去 90 日間の前月）は、黙って別の比較に変えない
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "過去12か月（先月まで）", exact: true }).click()
    await expect(page).toHaveURL(/comparison=previous-month/)
    await expect(page.getByTestId("analytics-conditions")).toContainText("前月")
    await expect(page.getByTestId("comparison-periods")).not.toContainText("と 前月")
  })

  test("choosing another period keeps the shown result's header until the new result is ready, so the period selector does not move while its list closes", async ({ page }) => {
    // 再取得の間（summary が refreshing）は、見出しに表示中の結果の条件（集計の時刻を含む）を示し続け、ready で新しい結果に変える。
    // 見出しの高さが選択の直後に変わると、期間の Select のトリガーが、一覧が閉じる動きの途中に動く
    // （Linux の WebKit で、ResizeObserver の通知の持ち越しの報告になった順序）。
    await open(page, "?route=analytics.comparison&period=this-month&comparison=previous-month")
    await expect(page.getByTestId("comparison-applied")).toHaveText("2026/11/25 10:00 時点の集計")
    // summary の data-status の変化ごとと、refreshing の間の描画の更新ごとに、トリガーの位置と集計の時刻の行を記録する
    await page.evaluate(() => {
      type Entry = { at: string; status: string; y: number; applied: string | null }
      const w = window as unknown as { __header: Entry[] }
      w.__header = []
      const summary = document.querySelector("[data-testid=comparison-summary]")!
      // トリガーの位置は、画面の最上部（comparison-report）からの距離で比べる（スクロールでは変わらず、見出しの高さで変わる）
      const root = document.querySelector("[data-testid=comparison-report]")!
      const record = (at: string) => {
        const trigger = document.querySelector("[data-slot=analysis-period-select]")!
        w.__header.push({
          at,
          status: summary.getAttribute("data-status") ?? "",
          y: Math.round((trigger.getBoundingClientRect().y - root.getBoundingClientRect().y) * 10) / 10,
          applied: document.querySelector("[data-testid=comparison-applied]")?.textContent ?? null,
        })
      }
      record("start")
      new MutationObserver(() => {
        record("status")
        if (summary.getAttribute("data-status") !== "refreshing") return
        const frame = () => {
          if (summary.getAttribute("data-status") !== "refreshing") return
          record("frame")
          requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }).observe(summary, { attributes: true, attributeFilter: ["data-status"] })
    })
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "過去12か月（先月まで）", exact: true }).click()
    await expect(page).toHaveURL(/period=last-12-months/)
    type Entry = { at: string; status: string; y: number; applied: string | null }
    const records = () => page.evaluate(() => (window as unknown as { __header: Entry[] }).__header)
    await expect.poll(async () => (await records()).filter((r) => r.at === "status").map((r) => r.status)).toEqual(["refreshing", "ready"])
    const all = await records()
    test.info().annotations.push({ type: "header-records", description: JSON.stringify(all) })
    const [start] = all
    const refreshing = all.filter((r) => r.status === "refreshing")
    expect(refreshing.length).toBeGreaterThan(0)
    for (const r of refreshing) {
      expect(r.y, `the period selector moved while the result was refreshing (${r.at})`).toBe(start.y)
      expect(r.applied).toBe("2026/11/25 10:00 時点の集計")
    }
    // ready で新しい結果の条件に変わる：先月までの期間は確定しており、集計の時刻を示さない
    const ready = all[all.length - 1]
    expect(ready.status).toBe("ready")
    expect(ready.applied).toBeNull()
    await expect(page.getByTestId("comparison-applied")).toHaveCount(0)
  })

  test("targets: only for a whole month; missing is not zero; a zero target is compared", async ({ page }) => {
    await open(page, "?route=analytics.comparison&period=last-quarter&comparison=previous-quarter", true)
    const target = page.getByTestId("comparison-target")
    await expect(target.getByRole("switch")).toBeDisabled()
    await expect(target).toContainText("期間に 1 か月の全体を選ぶと、目標と比べられます")
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "先月", exact: true }).click()
    await target.getByRole("switch").click()
    await expect(page).toHaveURL(/target=1/)
    await expect(page.getByTestId("comparison-summary")).toHaveAttribute("data-status", "ready")
    const targets = await page.evaluate(() => window.__fdReference!.api.analytics.targets({ userId: "usr_sato", workspaceId: "ws_hq" }, { metric: "revenue", periods: ["2026-10"] }))
    await expect(page.getByTestId("comparison-target-revenue")).toHaveText(formatMetricValue(targets.targets["2026-10"], yen)!.text)
    await expect(page.getByTestId("comparison-target-active-customers")).toContainText("目標の設定がない指標")
    // 目標 0 は「0 を目標にする」設定（欠損とは別）
    await page.evaluate(() => window.__fdReference!.control.setTarget("ws_hq", "revenue", "2026-10", 0))
    await expect(page.getByTestId("comparison-target-revenue")).toHaveText("0円")
    // 設定のない月は「目標が未設定」（0 として扱わない）
    await page.evaluate(() => window.__fdReference!.control.setTarget("ws_hq", "revenue", "2026-10", null))
    await expect(page.getByTestId("comparison-target-revenue")).toHaveText("未設定")
    // 絞り込んだ値は、組織の全体の目標と比べない
    await page.getByTestId("analytics-filter-plans-trigger").click()
    await page.getByTestId("analytics-filter-plans-popover").getByRole("checkbox").first().click()
    await page.getByTestId("analytics-filter-plans-popover").getByRole("button", { name: "適用する" }).click()
    await expect(target.getByRole("switch")).toBeDisabled()
    await expect(target).toContainText("目標は組織の全体の値です")
    await expect(page.getByTestId("comparison-target-revenue")).toHaveCount(0)
  })

  test("a region that is not in this workspace is removed from the URL and does not come back after switching workspaces", async ({ page }) => {
    await open(page, "?route=analytics.comparison&period=last-month&comparison=previous-month&regions=kyushu-okinawa")
    await expect(page.getByTestId("analytics-notice")).toContainText("九州・沖縄")
    await expect(page).not.toHaveURL(/regions=/)
    const panel = page.getByTestId("reference-verify")
    if (!(await panel.evaluate((el) => (el as HTMLDetailsElement).open))) await panel.locator("summary").click()
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await expect(page.getByTestId("comparison-summary")).toHaveAttribute("data-status", "ready")
    // 外した地域は戻らない（絞り込みの条件を示す行がない。確定した過去の期間のため、集計の時刻も示さない）
    await expect(page.getByTestId("comparison-applied")).toHaveCount(0)
    await expect(page).not.toHaveURL(/regions=/)
  })

  test("the MRR change bridge adds up from the start to the end of the period", async ({ page }) => {
    await open(page, "?route=analytics.comparison&period=last-month&comparison=previous-month&metric=mrr")
    await expect(page.getByTestId("comparison-bridge")).toHaveAttribute("data-status", "ready")
    const end = await values(page, ["mrr"], october)
    await expect(page.getByTestId("comparison-bridge-table")).toContainText(formatMetricValue(end.mrr, { ...yen, notation: "standard" })!.text)
    await expect(page.getByTestId("comparison-bridge-table").locator("tr[data-row-key]")).toHaveCount(4)
    // 期首と、符号付きの項目の和が、期末と一致する
    const b = await page.evaluate(() => window.__fdReference!.api.analytics.bridge({ userId: "usr_sato", workspaceId: "ws_hq" }, { range: { from: "2026-10-01", to: "2026-10-31" } }).then((x) => x.bridge))
    expect(b.start! + b.added + b.expansion - b.contraction - b.churn).toBe(b.end)
    const num = (t: string | null) => Number(t!.replace(/[^0-9]/g, "")) * (t!.includes("−") ? -1 : 1)
    const cells = await page.getByTestId("comparison-bridge-table").locator("tbody tr td:nth-child(2)").allTextContents()
    expect(cells.slice(0, -1).reduce((s, t) => s + num(t), 0)).toBe(num(cells[cells.length - 1]))
  })

  test("drills down from the comparison period's own dates, then returns", async ({ page }) => {
    await open(page)
    await page.getByTestId("comparison-detail-table").locator("tr[data-row-key=churned-customers]").getByRole("link", { name: "前月" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "解約した企業の明細" })).toBeVisible()
    await expect(page).toHaveURL(/from=2026-09-01&to=2026-09-30/)
    await expect(page).toHaveURL(/source=analytics\.comparison/)
    const base = await values(page, ["churned-customers"], september)
    await expect(page.getByTestId("drill-count")).toHaveText(`${base["churned-customers"]}件`)
    await page.getByTestId("drill-back").click()
    await expect(page.getByTestId("comparison-summary")).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("comparison-detail-table").locator("tr[data-row-key=churned-customers]").getByRole("link", { name: "前月" })).toBeFocused()
  })

  // 初期表示の計算量を、時間ではなく回数で検品する（回数は CI の host の速さに依存しない。intl-calls.ts を参照）。
  // summary が ready になるまでの、Intl.DateTimeFormat を作った回数と formatToParts を呼んだ回数
  // （dev server、StrictMode。2026-12-10 の計測。現在の回数は desktop、mobile、webkit、webkit-mobile と、TZ=UTC の desktop と webkit で同じ。
  // 修正の一部を戻した場合の回数は desktop で計測）：
  //   - 現在：217 個、4,628 回
  //   - 集計単位の候補（availableGranularities）を描画のたびに区間を作って数え直していた時：2,220 個、16,655 回
  //   - 区間を作って数える場合：253 個、5,801 回。タイムゾーンの検査の結果を覚えない場合：701 個、4,628 回
  //   - 候補の結果を覚えない場合（217 個、4,925 回）は、この上限では検出しない（overview の同じ検品で検出する）
  // 上限を超えた場合は、上限を上げる前に、描画のたびに日付の計算をし直す処理が加わっていないかを確かめる。
  test("the initial load is counted, not timed: Intl.DateTimeFormat objects and formatToParts calls until ready", async ({ page }) => {
    await countIntlCalls(page, "[data-testid=comparison-summary]")
    await open(page)
    const calls = await intlCallsAtReady(page)
    test.info().annotations.push({ type: "intl-calls", description: JSON.stringify(calls) })
    expect(calls, "summary が ready になった時点の回数を記録できていない").not.toBeNull()
    expect.soft(calls!.dateTimeFormats, "Intl.DateTimeFormat を作った回数").toBeLessThanOrEqual(350)
    expect.soft(calls!.formatToParts, "formatToParts を呼んだ回数").toBeLessThanOrEqual(5_500)
  })
})
