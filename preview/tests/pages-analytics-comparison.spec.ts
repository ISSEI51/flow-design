import { expect, test, type Page } from "@playwright/test"

import { formatMetricValue } from "@/patterns/metric-format"

import type { ReferenceBackend } from "../src/reference"
import { saveReadyFailure, type ReadyFailure } from "./analytics-ready-failure-probe"
import { openedOverlay, settledScrollTop } from "./helpers"
import { countIntlCalls, intlCallsAtReady } from "./intl-calls"
import { collectPageErrors } from "./page-errors"
import { contentFromHeading, contentOffset, directPosition, expectRefetchKeepsPosition, expectSamePosition, lineCount, staleText, waitForStaleLine } from "./refetch-layout"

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
  test("states the actual current and comparison periods once, and compares each metric with a fair basis", async ({ page }) => {
    await open(page)
    // 現在と比較の期間は、期間と比較の選択の下に 1 回だけ示す。表示中のデータの期間が選択と同じ間は、見出しで繰り返さない。
    // 月の全体どうしの比較では、比較の方式（暦の期間）と、時点の指標の比較の日（2 つの期間の最終日）も書かない
    await expect(page.locator("[data-slot=analysis-period-applied]")).toHaveText("2026/10/01〜2026/10/31")
    // 比較の選択の下は比較期間だけ。月ごとの日数の違い（31 日間と 30 日間）は判断を変えないため書き添えない
    await expect(page.locator("[data-slot=comparison-range]")).toHaveText("2026/09/01〜2026/09/30")
    await expect(page.getByTestId("comparison-summary")).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("comparison-periods")).toHaveCount(0)
    await expect(page.getByText("現在 2026/10/01〜2026/10/31")).toHaveCount(0)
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
    // 主要な差の指標には、時点の値であることを繰り返さない（詳細表の指標の列で示す）
    await expect(page.getByTestId("comparison-metric-mrr")).not.toContainText("時点の値")
    // 率の差は pt
    await expect(page.getByTestId("comparison-diff-customer-churn-rate")).toContainText("pt")
  })

  test("while the summary is refetched for other periods, the stale line states the comparison period of the shown values; the header does not grow", async ({ page }) => {
    await open(page)
    const summary = page.getByTestId("comparison-summary")
    await expect(summary).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("comparison-periods")).toHaveCount(0)
    // 主要な差の取得を止めた間に、期間を変える：選択の下は新しい期間、値は前の期間のまま。
    // 表示中の値の期間は更新中の表示の先頭にあり、比較期間をその後に添える。見出しに行を足さない（期間を繰り返さない）
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "今月", exact: true }).click({ scroll: "none" })
    await expect(page.locator("[data-slot=analysis-period-applied]")).toContainText("2026/11/01〜2026/11/25")
    await waitForStaleLine(summary)
    await expect(staleText(summary)).toHaveText("表示中：2026/10/01〜2026/10/31 ・ 絞り込みなし ・ 前月 2026/09/01〜2026/09/30")
    await expect(staleText(page.getByTestId("comparison-table"))).toHaveText("表示中：2026/10/01〜2026/10/31 ・ 絞り込みなし ・ 前月 2026/09/01〜2026/09/30")
    await expect(page.getByTestId("comparison-periods")).toHaveCount(0)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({})
    })
    await expect(summary).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("comparison-periods")).toHaveCount(0)
  })

  test("an in-progress period is not compared as a change; an unavailable comparison is kept with its reason", async ({ page }) => {
    await open(page, "?route=analytics.comparison&period=this-month&comparison=previous-month")
    // 今日を含む期間は、集計の途中の値と比較期間の確定した値を比べることになる。増減の代わりに理由を示す
    // 増減を示さず、比較期間の値だけを参考に示す
    await expect(page.getByTestId("comparison-key-revenue")).toContainText("比較できません")
    await expect(page.getByTestId("comparison-key-revenue")).not.toContainText("%")
    // 指標の選択の幅は最小 192px。日本語の選択肢（「解約率」など）は短いが、その幅には縮めない（6fff871 では、最小の幅の割合が
    // 解決できず、日本語の Trigger が選択肢の幅まで縮んだ）。広い画面で確かめ、元の画面の幅に戻す
    const viewport = page.viewportSize()!
    await page.setViewportSize({ width: 1280, height: 900 })
    expect(Math.round((await page.getByTestId("comparison-metric").boundingBox())!.width), "the Japanese trigger at 1280px").toBeGreaterThanOrEqual(192)
    await page.setViewportSize(viewport)
    // 詳しい理由と比較の方式（同じ経過日数）は、期間と比較の選択の下に 1 回だけ示す（開発者向けの文を示さない）。
    // 表示中の値が選んだ期間と比較の結果である間は、見出しで繰り返さない（Issue #50。strategic-dashboard と同じ規則）
    const conditions = page.getByTestId("analytics-conditions")
    // 理由は短い 1 行（全文「今日のデータは集計の途中のため、比較期間の確定した値と公平に比べられません」は 2 行に折り返した。v0.1.2 から）
    await expect(conditions.locator("[data-slot=comparison-unfair]")).toHaveText("増減は示しません（今日は集計の途中）")
    expect(await lineCount(conditions.locator("[data-slot=comparison-unfair]"))).toBe(1)
    await expect(conditions.locator("[data-slot=comparison-range]")).toContainText("（同じ経過日数）")
    await expect(page.getByTestId("comparison-unfair")).toHaveCount(0)
    await expect(page.getByTestId("comparison-periods")).toHaveCount(0)
    // 途中の期間では、値の意味を変える集計の時刻を残す
    await expect(page.getByTestId("comparison-applied")).toHaveText("2026/11/25 10:00 時点の集計")
    // 推移：比較できない区間の数と理由の文を置かない（集計の途中の区間は凡例と点線で、指標は「比較できません」で分かる。区間ごとの理由は表の表示）
    await expect(page.getByTestId("comparison-series-content")).toBeVisible()
    await expect(page.getByTestId("comparison-series-note")).toHaveCount(0)
    await expect(page.getByTestId("comparison-series")).not.toContainText("区間は比較できません")
    // 目標：集計の途中の月とは比べない。理由は 1 文で、1 行に収める（最後の文字だけが次の行に折り返さない）
    const targetReason = page.getByTestId("comparison-target").locator("[id$=-reason]")
    await expect(targetReason).toHaveText("終わった月を選ぶと、目標と比べられます。")
    expect(await lineCount(targetReason)).toBe(1)
    await expect(page.getByTestId("comparison-summary").getByText("今日のデータは集計の途中のため")).toHaveCount(0)
    for (const id of ["comparison-summary", "comparison-table", "analytics-conditions"]) await expect(page.getByTestId(id)).not.toContainText("渡す")
    // 比較期間が重なる比較（過去 90 日間の前月）は、黙って別の比較に変えない
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "過去12か月（先月まで）", exact: true }).click({ scroll: "none" })
    await expect(page).toHaveURL(/comparison=previous-month/)
    await expect(page.getByTestId("analytics-conditions")).toContainText("前月")
    await expect(page.getByTestId("comparison-periods-shown").filter({ hasText: "と 前月" })).toHaveCount(0)
    // 英語：理由は選択の下に 1 回だけ。比較できない区間の文は数に合わせた単数形で、表の表示の案内を書かない
    await page.goto("about:blank")
    await page.goto("/?locale=en#/pages-comparison-report?route=analytics.comparison&period=this-month&comparison=previous-month")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("comparison-summary")).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("analytics-conditions").locator("[data-slot=comparison-unfair]")).toHaveCount(1)
    await expect(page.getByTestId("comparison-unfair")).toHaveCount(0)
    await expect(page.getByTestId("comparison-periods")).toHaveCount(0)
    await expect(page.getByTestId("comparison-series-content")).toBeVisible()
    await expect(page.getByTestId("comparison-series-note")).toHaveCount(0)
    await expect(page.getByTestId("comparison-series")).not.toContainText("cannot be compared")
    const targetReasonEn = page.getByTestId("comparison-target").locator("[id$=-reason]")
    await expect(targetReasonEn).toHaveText("Select a completed month to compare.")
    expect(await lineCount(targetReasonEn)).toBe(1)
    // 詳細の表の比較期間は、英語では en ダッシュ（「10/01/2026〜10/25/2026」の「〜」を使わない）
    await expect(page.getByTestId("comparison-detail-table")).toContainText("10/01/2026 – 10/25/2026")
    await expect(page.getByTestId("comparison-detail-table")).not.toContainText("〜")
    // 指標の選択は 1 行に収める（"Customer churn / rate" と折り返さない）。幅は最も長い選択肢に合わせる
    const metricValue = page.getByTestId("comparison-metric").locator("[data-slot=select-value]")
    if ((await metricValue.innerText()) !== "Customer churn rate") {
      await page.getByTestId("comparison-metric").click()
      await page.getByRole("option", { name: "Customer churn rate", exact: true }).click({ scroll: "none" })
    }
    await expect(metricValue).toHaveText("Customer churn rate")
    for (const width of [1440, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      expect(await lineCount(metricValue), `${width}px`).toBe(1)
    }
    // 最小の幅（192px）は、領域がそれより狭い場合は領域の幅まで縮む（Trigger の min-w-48 では、160px の領域から 32px はみ出した）
    const trigger = page.getByTestId("comparison-metric")
    await trigger.evaluate((el) => { (el.parentElement as HTMLElement).style.width = "160px" })
    expect(Math.round((await trigger.boundingBox())!.width), "the trigger in a 160px region").toBeLessThanOrEqual(160)
  })

  for (const locale of ["ja", "en"] as const) {
    test(`while the shown values are for another period, the stale line shows their comparison period, method and reason, and nothing below moves (${locale})`, async ({ page }) => {
      const en = locale === "en"
      if (en) {
        await page.goto("about:blank")
        await page.goto("/?locale=en#/pages-comparison-report?route=analytics.comparison&period=this-month&comparison=previous-month")
        await page.waitForFunction(() => window.__fdReference !== undefined)
      } else {
        await open(page, "?route=analytics.comparison&period=this-month&comparison=previous-month")
      }
      const summary = page.getByTestId("comparison-summary")
      const conditions = page.getByTestId("analytics-conditions")
      await expect(summary).toHaveAttribute("data-status", "ready")
      const conditionsUnfair = conditions.locator("[data-slot=comparison-unfair]")
      await expect(conditionsUnfair).toHaveCount(1)
      await expect(page.getByTestId("comparison-periods")).toHaveCount(0)
      const offset = await contentOffset(summary)
      // 主要な差の取得を止めた間に、確定した月（先月）へ変える：選択の下の比較は公平で、理由も方式（暦の期間）もない。
      // 表示中の値（今月、集計の途中）の比較期間、比較の方式、理由を、更新中の表示に添える（画面から表示中の値の理由がなくならない）。
      // 見出しには行を足さない：期間と比較の選択と、主要な差の内容の位置は動かない（状態は配置を変えずに示す）
      await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
      await page.locator("[data-slot=analysis-period-select]").click()
      await page.getByRole("option", { name: en ? "Last month" : "先月", exact: true }).click({ scroll: "none" })
      await expect(page.locator("[data-slot=analysis-period-applied]")).toContainText(en ? "10/01/2026 – 10/31/2026" : "2026/10/01〜2026/10/31")
      await expect(conditionsUnfair).toHaveCount(0)
      // 選択を変えた時点の位置。ページの見出しの下の行（「…時点」）と選択の下の理由は、選択に合わせてこの時点で変わる。
      // 再取得の間と、結果が届いた後は、ここから動かない
      await expect(summary).toHaveAttribute("data-status", "refreshing")
      const started = await contentFromHeading(summary)
      await waitForStaleLine(summary)
      await expect(staleText(summary)).toHaveText(
        en
          ? "Showing: 11/01/2026 – 11/25/2026 · No filters · vs. 10/01/2026 – 10/25/2026 (same elapsed days) · No change shown (today in progress)"
          : "表示中：2026/11/01〜2026/11/25 ・ 絞り込みなし ・ 前月 2026/10/01〜2026/10/25（同じ経過日数） ・ 増減は示しません（今日は集計の途中）"
      )
      // 範囲の区切りは、選択と同じ（英語は " – "。「〜」を使わない）
      if (en) await expect(staleText(summary)).not.toContainText("〜")
      await expect(page.getByTestId("comparison-periods")).toHaveCount(0)
      await expect(page.getByTestId("comparison-unfair")).toHaveCount(0)
      // 更新中の表示は、どの幅でも見出しの右の 1 行に収まる（表示中の結果の条件は、「更新中」の Popover と読み上げで示す。item 45）。狭い画面でも位置を確かめる
      expectSamePosition(await contentOffset(summary), offset, "the key differences under their heading")
      expectSamePosition(await contentFromHeading(summary), started, "the key differences while the stale line is shown")
      // 比較できない間は、増減率を示さない
      await expect(summary.locator("[data-slot=comparison-value]")).toHaveCount(0)
      await page.evaluate(async () => {
        const c = window.__fdReference!.control
        c.unhold("analytics.values")
        await c.release({})
      })
      // 表示中の値が、選んだ期間の結果（確定した月どうし、暦の期間）になった：見出しに期間、方式、理由を示さない
      await expect(summary).toHaveAttribute("data-status", "ready")
      await expect(page.getByTestId("comparison-periods")).toHaveCount(0)
      await expect(summary.locator("[data-slot=analysis-region-stale]")).not.toHaveAttribute("data-visible")
      // 結果が届いても、見出しと内容の位置は戻らない（行を足して、消す動きがない）
      expectSamePosition(await contentOffset(summary), offset, "the key differences under their heading after the result")
      expectSamePosition(await contentFromHeading(summary), started, "the key differences when the result arrives")
    })
  }

  for (const locale of ["ja", "en"] as const) {
    test(`a refetch from a result compared with a custom period of another length: the stale line gives the short reason and nothing below moves at 1440, 1280 and phone widths (${locale})`, async ({ page, isMobile }) => {
      const en = locale === "en"
      // 先月（31 日間）を、期間を指定した 9/1〜9/30（30 日間）と比べる：日数が異なるため、期間の合計と率は比べない（独立したレビューの M1、unfairCustom）。
      // 取得を止めた間に今月へ変えると、表示中の結果の理由を更新中の表示の文（「更新中」の Popover と読み上げ）に添える。英語も短い形にする。
      // 文を見出しの右に並べていた間は、1280px の英語の "(different number of days)" の文が CI（Linux の Chromium、DejaVu Sans）で
      // 見出しの下に折り返し、内容が 30px 下がった（run 50043214610。macOS の文字では収まる）。v0.1.2 から文は見出しの行に並べない（item 45）。
      // 今月（集計の途中）と 9/1〜9/30 を比べた新しい結果は、見出しに自身の行（比較の文）を持つ。結果が届いた後の位置は、
      // その条件を直接開いた場合の位置と比べる（更新中の表示が出ている間は、条件を変えた時点の位置と比べる）
      const summary = page.getByTestId("comparison-summary")
      // 広い画面（1440px と 1280px）と、狭い画面（mobile の Project の幅。390px 前後）で確かめる
      for (const width of isMobile ? [page.viewportSize()!.width] : [1440, 1280]) {
        if (!isMobile) await page.setViewportSize({ width, height: 900 })
        const result = await directPosition(page, summary, `/${en ? "?locale=en" : ""}#/pages-comparison-report?route=analytics.comparison&period=this-month&comparison=custom&compareFrom=2026-09-01&compareTo=2026-09-30`)
        await page.goto("about:blank")
        await page.goto(`/${en ? "?locale=en" : ""}#/pages-comparison-report?route=analytics.comparison&period=last-month&comparison=custom&compareFrom=2026-09-01&compareTo=2026-09-30`)
        await page.waitForFunction(() => window.__fdReference !== undefined)
        await expect(summary).toHaveAttribute("data-status", "ready")
        await expect(page.getByTestId("analytics-conditions").locator("[data-slot=comparison-unfair]")).toContainText(en ? "have different lengths" : "日数が異なります")
        await expectRefetchKeepsPosition(
          page,
          summary,
          async () => {
            await page.locator("[data-slot=analysis-period-select]").click()
            await page.getByRole("option", { name: en ? "This month" : "今月", exact: true }).click({ scroll: "none" })
          },
          en
            ? "Showing: 10/01/2026 – 10/31/2026 · No filters · vs. 09/01/2026 – 09/30/2026 · No change shown for totals and rates (different lengths)"
            : "表示中：2026/10/01〜2026/10/31 ・ 絞り込みなし ・ 期間を指定 2026/09/01〜2026/09/30 ・ 期間の合計と率の増減は示しません（日数が異なる）",
          `the key differences at ${width}px`,
          result
        )
      }
    })
  }

  // 再取得に失敗した後の文（Comparison Report の見出しの comparison-unfair、Analysis Overview の領域の注記 overview-unfair）。
  // Reference Application の Analytics の Page は、取得に失敗すると表示中の結果を示さない（analytics-base.tsx の toRegion が data を外す）ため、
  // 画面ではこの文に届かない。結果を残して失敗を示す製品で示す文を、2 つの Page が使う unfairNote で確かめる。
  // 更新中の表示（staleUnfairNote）と、Strategic Dashboard の失敗の後の注記（pages-dashboard-strategic.spec.ts で画面を確かめている）と同じ短い形
  test("the note after a failed refetch uses the stale line's short form (Comparison Report and Analysis Overview)", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "Node.js の単体の検品（desktop だけで実行）")
    const { comparisonRange, resolvePeriod } = await import("@/patterns/analysis-period")
    const { makeDate } = await import("@/lib/date")
    const { staleUnfairNote, unfairNote, unfairReason } = await import("@/pages/analytics/analytics-format")
    const context = { today: makeDate(2026, 11, 25)!, weekStartsOn: 1 as const, fiscalYearStartMonth: 4, timeZone: "Asia/Tokyo" }
    const thisMonth = resolvePeriod({ kind: "relative", id: "this-month" }, context)
    const lastMonth = resolvePeriod({ kind: "relative", id: "last-month" }, context)
    if (thisMonth.status !== "ready" || lastMonth.status !== "ready") throw new Error("the periods must resolve")
    // 今月（集計の途中）を前月と比べた結果：累積の指標と時点の指標の両方が、今日の集計の途中のため公平でない
    const inProgress = comparisonRange({ period: thisMonth, mode: "previous-month", context })
    expect(unfairReason(inProgress)).toMatch(/^今日のデータは集計の途中/)
    const today = { cumulative: inProgress, point: inProgress }
    expect(unfairNote(today, true, "ja")).toBe("増減は示しません（今日は集計の途中）。")
    expect(unfairNote(today, true, "en")).toBe("No change shown (today in progress).")
    expect(staleUnfairNote(today, true, "ja")).toBe("増減は示しません（今日は集計の途中）")
    expect(staleUnfairNote(today, true, "en")).toBe("No change shown (today in progress)")
    // 先月（31 日間）を 9/1〜9/30（30 日間）と比べた結果：期間の合計と率だけが、日数が異なるため公平でない（独立したレビューの M1）
    const custom = comparisonRange({ period: lastMonth, mode: "custom", custom: { from: makeDate(2026, 9, 1)!, to: makeDate(2026, 9, 30)! }, context })
    expect(unfairReason(custom)).toMatch(/^比較期間と分析の対象の日数が異なります/)
    const days = { cumulative: custom, point: { status: "none" as const } }
    expect(unfairNote(days, false, "ja")).toBe("期間の合計と率の増減は示しません（日数が異なる）。")
    expect(unfairNote(days, false, "en")).toBe("No change shown for totals and rates (different lengths).")
    expect(staleUnfairNote(days, false, "en")).toBe("No change shown for totals and rates (different lengths)")
  })

  test("targets: only for a whole month; missing is not zero; a zero target is compared", async ({ page }) => {
    await open(page, "?route=analytics.comparison&period=last-quarter&comparison=previous-quarter", true)
    const target = page.getByTestId("comparison-target")
    await expect(target.getByRole("switch")).toBeDisabled()
    await expect(target).toContainText("期間に 1 か月の全体を選ぶと、目標と比べられます")
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "先月", exact: true }).click({ scroll: "none" })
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
    await openedOverlay(page.getByTestId("analytics-filter-plans-popover"))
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

  // 絞り込みの Popover は、中の一覧（max-h-[60vh]）でスクロールする。一覧が端に達した後のホイールを、文書に続けない
  // （一覧の overscroll-contain）。Popup にはスクロールする範囲がなく、WebKit は範囲がない要素の overscroll-behavior を扱わない
  // ため、Popup の指定だけでは、WebKit で文書がスクロールした（1280×500 で 98 → 1178。docs/web/components/popover.md）。
  test("a wheel over the filter list in a Popover does not scroll the page", async ({ page, isMobile }) => {
    test.skip(isMobile, "ホイールは desktop の画面で送る（Playwright は mobile WebKit でホイールを送れない）")
    // 一覧がスクロールする高さ（60vh = 300px）
    await page.setViewportSize({ width: 1280, height: 500 })
    await open(page)
    const trigger = page.getByTestId("analytics-filter-more-trigger")
    await trigger.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 16))
    await trigger.click()
    const popup = page.getByTestId("analytics-filter-more-popover")
    await openedOverlay(popup)
    const list = popup.locator("[data-slot=analytics-filter-fields]")
    const scrollRange = (el: Element) => el.scrollHeight - el.clientHeight
    expect(await popup.evaluate(scrollRange)).toBe(0)
    const range = await list.evaluate(scrollRange)
    expect(range).toBeGreaterThan(40)
    const html = page.locator("html")
    const before = await settledScrollTop(html)
    // 文書は、ホイールの 1 回分（120px）より長く下へスクロールできる（続けば、検品が見落とさない）
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(before + 120)
    const b = (await list.boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, 120)
      await page.waitForTimeout(80)
    }
    // 文書は動かず、一覧は端までスクロールする（ホイールが一覧に届いた）
    expect(await settledScrollTop(html)).toBe(before)
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(range - 1)
  })
})
