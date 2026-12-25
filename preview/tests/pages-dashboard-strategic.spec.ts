import { join } from "node:path"

import { expect, test, type Locator, type Page } from "@playwright/test"

import { formatMetricValue } from "@/patterns/metric-format"

import type { ReferenceBackend } from "../src/reference"
import { expectVisuallyHidden, openedOverlay } from "./helpers"
import { collectPageErrors } from "./page-errors"
import { contentFromHeading, contentOffset, expectRefetchKeepsPosition, expectSamePosition, lineCount, staleText, waitForStaleLine } from "./refetch-layout"

// Strategic Dashboard（#/pages-strategic-dashboard）の検品。
// 指標の値は、模擬のバックエンドのデータ（control.data()）から、検品の側で計算し直して照合する（画面の固定の値と比べない）。
// 応答の順序は control.hold と release、時間は clock.advance で決める（固定の時間の待機を書かない）。

collectPageErrors(test)

/** 「更新失敗」の Popover が開き終わるまで待って返す */
const openedDialog = async (dialog: Locator) => {
  await openedOverlay(dialog)
  return dialog
}

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const BASE = "#/pages-strategic-dashboard"

async function open(page: Page, query = "") {
  // 同じ文書の中の hash の変更にしない（毎回、新しい模擬のバックエンドで始める）
  await page.goto("about:blank")
  await page.goto(`/${BASE}${query ? `?${query}` : ""}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("strategic-dashboard")).toBeVisible()
  await expect(page.getByTestId("strategic-metric-mrr").locator("data")).toBeVisible()
}

async function openVerify(page: Page) {
  const panel = page.getByTestId("reference-verify")
  if (!(await panel.evaluate((el) => (el as HTMLDetailsElement).open))) await panel.locator("summary").click()
  return panel
}

/** 模擬のデータから求めた、その日の MRR と契約企業数（集計の業務ルール：契約は startDate から有効、endDate から無効） */
const pointValues = (page: Page, workspaceId: string, day: string, plan?: string) =>
  page.evaluate(
    ([ws, d, p]) => {
      const data = window.__fdReference!.control.data()
      const fees = data.contracts
        .filter((k) => k.workspaceId === ws && k.startDate <= d && (k.endDate === null || k.endDate > d))
        .map((k) => ({ k, seg: k.segments.filter((s) => s.from <= d).at(-1)! }))
        .filter((x) => !p || x.seg.planId === p)
      return { mrr: fees.reduce((n, x) => n + x.seg.fee, 0), customers: new Set(fees.map((x) => x.k.customerId)).size }
    },
    [workspaceId, day, plan ?? null] as const
  )

/**
 * Select の選択肢をキーボードで選ぶ（ポインターの位置に依存しない。WebKit の座標が NaN のポインターのイベントで、
 * 選択肢の一覧が閉じることがある環境の事象を避ける）。ArrowDown で開き、選んでいる選択肢から目的の選択肢まで移動して Enter
 */
async function choose(page: Page, trigger: Locator, name: string) {
  await trigger.focus()
  await page.keyboard.press("ArrowDown")
  const options = page.getByRole("listbox").getByRole("option")
  await expect(options.first()).toBeVisible()
  // キーを送る前に、フォーカスが一覧の中に移ったことを確かめる（一覧を開いた直後の再描画と競合させない）
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[role="listbox"]')))).toBe(true)
  const names = (await options.allTextContents()).map((t) => t.trim())
  const target = names.indexOf(name)
  expect(target, `選択肢「${name}」がありません（${names.join("、")}）`).toBeGreaterThanOrEqual(0)
  // 無効の選択肢は、キーボードの移動で飛ばされる。目的の選択肢が強調されるまで、1 つずつ移動して確かめる
  const highlighted = () => options.evaluateAll((els) => els.findIndex((e) => e.hasAttribute("data-highlighted")))
  for (let i = 0; i <= names.length; i++) {
    const current = await highlighted()
    if (current === target) break
    await page.keyboard.press(current < target ? "ArrowDown" : "ArrowUp")
    await expect.poll(highlighted).not.toBe(current)
  }
  await expect(options.nth(target)).toHaveAttribute("data-highlighted", "")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await expect(trigger).toContainText(name)
}

const dataValue = (page: Page, testId: string) => page.getByTestId(testId).locator("data").first()
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

test.describe("Strategic Dashboard", { tag: "@webkit" }, () => {
  test("shows KPIs computed from the shared data, with the aggregation time and the conditions in the URL", async ({ page }) => {
    await open(page)
    const v = await pointValues(page, "ws_hq", "2026-11-25")
    expect(v.mrr).toBe(97_430_000)
    await expect(dataValue(page, "strategic-metric-mrr")).toHaveAttribute("value", String(v.mrr))
    await expect(dataValue(page, "strategic-metric-active-customers")).toHaveAttribute("value", String(v.customers))
    await expect(page.getByTestId("strategic-as-of")).toHaveText("2026/11/25 10:00 時点の集計")
    // 主要な指標は 5 個。中心の指標（MRR）だけを大きく示す
    await expect(page.locator('[data-testid^="strategic-metric-"][data-slot="metric"]')).toHaveCount(5)
    await expect(page.getByTestId("strategic-metric-mrr")).toHaveAttribute("data-size", "hero")
    await expect(page.getByTestId("strategic-metric-customer-churn-rate")).toHaveAttribute("data-size", "secondary")
    // 今日は集計の途中：比較が公平でないため、増減を示さない（Registry の comparisonRange の判定のまま）。
    // 理由は比較の条件の下に 1 回だけ示す。主要な指標の領域には注記を置かず（増減率のない比較の値で分かる）、指標ごとには比較の値だけを示す。
    // 比較できない間は、増減率を示さない（誤った増減率を出さない）
    await expect(page.getByTestId("strategic-comparison-note")).toHaveCount(0)
    await expect(page.getByTestId("strategic-overview")).not.toContainText("前月比の増減は示していません")
    await expect(page.getByTestId("strategic-overview")).not.toContainText("増減は示しません")
    await expect(page.getByTestId("strategic-overview").locator('[data-slot="comparison-value"]')).toHaveCount(0)
    await expect(page.getByTestId("strategic-mrr-comparison")).toBeVisible()
    // 理由は短い 1 行（全文「今日のデータは集計の途中のため、比較期間の確定した値と公平に比べられません」は、比較の欄の幅で 2 行に折り返した。v0.1.2 から）
    await expect(page.getByTestId("strategic-conditions").locator('[data-slot="comparison-unfair"]')).toHaveText("増減は示しません（今日は集計の途中）")
    expect(await lineCount(page.getByTestId("strategic-conditions").locator('[data-slot="comparison-unfair"]'))).toBe(1)
    // 理由は 1 か所だけ（全文は、どこにも示さない）
    await expect(page.getByTestId("strategic-dashboard").getByText("増減は示しません（今日は集計の途中）")).toHaveCount(1)
    await expect(page.getByTestId("strategic-dashboard").getByText(/集計の途中のため/)).toHaveCount(0)
    // 金額は税抜き（維持）。模擬のデータであることは、ほかの Pages と同じく検証用の操作で示す
    await expect(page.getByTestId("strategic-as-of").locator("..")).toHaveText("2026/11/25 10:00 時点の集計。金額は税抜き。")
    await expect(page.getByTestId("reference-verify").locator("summary")).toContainText("模擬のデータ")
    // 推移の説明は、期間と区間だけ（集計の途中と比較の系列は、凡例と数値の表で示す）。日別の MRR は「区間の最終日」を示さない。
    // 期間と区間は条件の選択に見えているため、説明は支援技術にだけ伝え、見える文にしない
    const chart = page.getByTestId("strategic-trend-chart").locator("[aria-describedby]").first()
    await expect(chart).toHaveAccessibleDescription("2026/11/01〜2026/11/25の日ごとの値。")
    const chartDescription = (await chart.getAttribute("aria-describedby"))!.split(" ")[0]
    await expectVisuallyHidden(page.locator(`[id="${chartDescription}"]`))
    const legend = page.getByTestId("strategic-trend-chart").locator("[data-slot=chart-legend]")
    await expect(legend).toContainText("集計の途中")
    // 凡例の印は、系列の線と同じ間隔の線（集計の途中は点線 "2 3"、比較期間は破線 "4 4"）。CSS の破線の枠は、幅 12px では実線に見えた（N2）
    const chartRoot = page.getByTestId("strategic-trend-chart")
    await expect(chartRoot.locator('path.recharts-line-curve[stroke="var(--color-partial)"]')).toHaveAttribute("stroke-dasharray", "2 3")
    await expect(legend.locator("li").filter({ hasText: "集計の途中" }).locator("[data-slot=chart-indicator] line")).toHaveAttribute("stroke-dasharray", "2 3")
    await expect(chartRoot.locator('path.recharts-line-curve[stroke="var(--color-baseline)"]')).toHaveAttribute("stroke-dasharray", "4 4")
    await expect(legend.locator("li").filter({ hasText: "前月" }).locator("[data-slot=chart-indicator] line")).toHaveAttribute("stroke-dasharray", "4 4")
    // 次の操作は、リンクの名前で行き先を示す（言い換えの説明を添えない）
    const actions = page.getByTestId("strategic-actions")
    await expect(actions.getByRole("link")).toHaveText(["同じ条件で分析する", "期間を比べる", "契約中の顧客の一覧"])
    await expect(actions.locator("li p")).toHaveCount(0)
    await expect(page.getByTestId("strategic-mrr-comparison")).toContainText("10/25時点")
    await expect(page.getByTestId("strategic-overview")).not.toContainText("比較できません")
    // KPI は、サービスの集計の値と一致する（解約率は企業の単位、粗利率、売上）
    const api = await page.evaluate(async () => {
      const r = await window.__fdReference!.api.analytics.values({ userId: "usr_sato", workspaceId: "ws_hq" }, { metrics: ["customer-churn-rate", "gross-margin", "revenue"], range: { from: "2026-11-01", to: "2026-11-25" } })
      return r.values
    })
    await expect(dataValue(page, "strategic-metric-customer-churn-rate")).toHaveAttribute("value", String(api["customer-churn-rate"]))
    await expect(dataValue(page, "strategic-metric-gross-margin")).toHaveAttribute("value", String(api["gross-margin"]))
    await expect(dataValue(page, "strategic-metric-revenue")).toHaveAttribute("value", String(api.revenue))
    // 集計の単位に、時間別はない（提供していない）
    await page.getByRole("combobox", { name: "集計単位" }).focus()
    await page.keyboard.press("ArrowDown")
    await expect(page.getByRole("option", { name: "日別" })).toBeVisible()
    await expect(page.getByRole("option", { name: "時間別" })).toHaveCount(0)
    await page.keyboard.press("Escape")
    // 最初の表示の URL を、移動先の条件にする
    await expect(page).toHaveURL(/route=dashboard\.strategic/)
  })

  test("changing the period updates the URL and the values; complete months are compared", async ({ page }) => {
    await open(page)
    await choose(page, page.getByRole("combobox", { name: "期間" }), "先月")
    await expect(page).toHaveURL(/period=last-month/)
    const oct = await pointValues(page, "ws_hq", "2026-10-31")
    await expect(dataValue(page, "strategic-metric-mrr")).toHaveAttribute("value", String(oct.mrr))
    // 確定した暦月どうし（10 月と 9 月）は、公平な比較として増減を示す
    await expect(page.getByTestId("strategic-mrr-comparison")).not.toContainText("比較できません")
    await expect(page.getByTestId("strategic-mrr-comparison")).toContainText("9/30時点")
    // 先月の目標：月末の MRR の目標は、期間の経過を示さない（時点の指標）。累積の売上の目標は、経過を示す
    const mrr = page.getByTestId("strategic-metric-mrr")
    await expect(mrr.locator('[data-slot="metric-target"]')).toContainText("10月末の目標")
    await expect(mrr.locator('[data-slot="metric-target-elapsed"]')).toHaveCount(0)
    // 再読み込みで、同じ条件に戻る
    await page.reload()
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByRole("combobox", { name: "期間" })).toContainText("先月")
    await expect(dataValue(page, "strategic-metric-mrr")).toHaveAttribute("value", String(oct.mrr))
  })

  test("targets: a point target is not compared with elapsed days; 0 and missing targets are distinguished", async ({ page }) => {
    await open(page)
    const mrr = page.getByTestId("strategic-metric-mrr")
    await expect(mrr.locator('[data-slot="metric-target"]')).toContainText("11月末の目標")
    await expect(mrr.locator('[data-slot="metric-target-elapsed"]')).toHaveCount(0)
    // 累積の売上と、期間の率（解約率の上限）は、期間の経過を別の文で示す。今日が集計の途中であること（「・今日は途中」）は添えない：
    // 期間の選択の「（途中の期間）」と、比較の理由が示す。添えると、1440px の画面で最後の 1 文字（「中」）だけが次の行に折り返した（独立したレビューの R2）
    for (const id of ["strategic-metric-revenue", "strategic-metric-customer-churn-rate"]) {
      const elapsed = page.getByTestId(id).locator('[data-slot="metric-target-elapsed"]')
      await expect(elapsed).toHaveText("期間の経過 25 / 30日（83.3%）")
      expect(await lineCount(elapsed), id).toBe(1)
    }
    await expect(page.locator("[data-slot=analysis-period-applied]").first()).toContainText("（途中の期間）")
    // 目標 0 は「0 を目標にする」設定（欠損ではない）
    await page.evaluate(() => window.__fdReference!.control.setTarget("ws_hq", "mrr", "2026-11", 0))
    await expect(mrr.locator('[data-slot="metric-target"]')).toContainText("11月末の目標 0円")
    await expect(mrr.locator('[data-slot="metric-target"]')).not.toContainText("設定されていません")
    // 欠損：ほかの月には目標があるが、この月にはない
    await page.evaluate(() => window.__fdReference!.control.setTarget("ws_hq", "mrr", "2026-11", null))
    await expect(mrr.locator('[data-slot="metric-target"]')).toHaveText("目標が設定されていません")
    // 九州支店は、MRR と解約率の目標を使っていない：目標の表示を置かない。粗利率は原価率がないため算出できない（0% にしない）
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    const ky = await pointValues(page, "ws_kyushu", "2026-11-25")
    await expect(dataValue(page, "strategic-metric-mrr")).toHaveAttribute("value", String(ky.mrr))
    await expect(mrr.locator('[data-slot="metric-target"]')).toHaveCount(0)
    await expect(page.getByTestId("strategic-metric-customer-churn-rate").locator('[data-slot="metric-target"]')).toHaveCount(0)
    await expect(page.getByTestId("strategic-metric-revenue").locator('[data-slot="metric-target"]')).toHaveCount(1)
    await expect(page.getByTestId("strategic-metric-gross-margin").locator('[data-slot="metric-value"]')).toHaveText("算出できません")
  })

  test("MRR bridge: start + changes = end, plan rows add up to the total, and the end equals the MRR KPI", async ({ page }) => {
    await open(page)
    const total = page.getByTestId("strategic-bridge-total")
    await expect(total.locator('tr[data-row-key="end"]')).toContainText("97,430,000円")
    const amount = async (key: string) => {
      const text = (await total.locator(`tr[data-row-key="${key}"] td`).nth(1).innerText()).replace(/[,円+]/g, "").replace("−", "-")
      return Number(text)
    }
    const [start, added, expansion, contraction, churn, end] = await Promise.all(["start", "added", "expansion", "contraction", "churn", "end"].map(amount))
    expect(start + added + expansion + contraction + churn).toBe(end)
    // サーバーの増減の内訳とも一致する（期首の前日と期末の MRR）
    const before = await pointValues(page, "ws_hq", "2026-10-31")
    expect(start).toBe(before.mrr)
    await expect(page.getByTestId("strategic-bridge-gap")).toHaveCount(0)
    await expect(page.getByTestId("strategic-bridge-rows-mismatch")).toHaveCount(0)
    await expect(page.getByTestId("strategic-bridge-rows").locator("tbody tr")).toHaveCount(3)
    // 期首と期末の日は表の行で示す。増減の求め方は行の名前から分かるため、既定では説明を置かない。行の合計の一致は、照合できた場合だけ読み上げる
    await expect(total.locator('tr[data-row-key="start"]')).toContainText("期首（10/31）")
    await expect(page.getByTestId("strategic-bridge")).not.toContainText("顧客ごとに、期首と期末の月額を比べています。")
    await expect(page.getByTestId("strategic-bridge")).not.toContainText("（期首）から")
    await expect(page.getByTestId("strategic-bridge-rows").locator("caption")).toHaveText("プランごとのMRR の増減。行の合計は全体と一致します")
    // プランごとの行の期末は、データから求めたプランの MRR と一致する（Page の照合に頼らない）
    for (const plan of ["light", "standard", "enterprise"]) {
      const v = await pointValues(page, "ws_hq", "2026-11-25", plan)
      await expect(page.getByTestId("strategic-bridge-rows").locator(`tr[data-row-key="${plan}"] td`).last()).toHaveText(`${v.mrr.toLocaleString("ja-JP")}円`)
    }
    // プランで絞ると、移入と移出を示す。行と合計は、引き続き一致する
    await choose(page, page.getByTestId("strategic-plan-filter"), "スタンダード")
    await expect(page).toHaveURL(/plans=standard/)
    await expect(total.locator('tr[data-row-key="transferIn"]')).toBeVisible()
    await expect(page.getByTestId("strategic-bridge-gap")).toHaveCount(0)
    const standard = await pointValues(page, "ws_hq", "2026-11-25", "standard")
    await expect(total.locator('tr[data-row-key="end"]')).toContainText(`${standard.mrr.toLocaleString("ja-JP")}円`)
    await expect(dataValue(page, "strategic-metric-mrr")).toHaveAttribute("value", String(standard.mrr))
    // 絞り込んでいる間は、組織の全体の目標と比べない
    await expect(page.getByTestId("strategic-metric-mrr").locator('[data-slot="metric-target"]')).toHaveCount(0)
    await expect(page.getByTestId("strategic-overview")).toContainText("スタンダードの契約だけを集計しています")
  })

  test("drill-down passes the applied period and conditions; churned companies and contracts are different metrics; back restores focus", async ({ page }) => {
    await open(page)
    await choose(page, page.getByTestId("strategic-region-filter"), "関東")
    await expect(page).toHaveURL(/regions=kanto/)
    await expect(page.getByTestId("strategic-overview")).toContainText("関東の契約だけを集計しています")
    const churn = page.getByTestId("strategic-metric-customer-churn-rate").getByRole("link", { name: "解約した企業を見る" })
    // 解約率（企業）の明細は、解約した企業（churned-customers）。解約した契約（churned-contracts）ではない
    await expect(churn).toHaveAttribute("href", /metric=churned-customers/)
    await expect(churn).toHaveAttribute("href", /from=2026-11-01&to=2026-11-25/)
    await expect(churn).toHaveAttribute("href", /regions=kanto/)
    await expect(churn).toHaveAttribute("href", /source=dashboard\.strategic/)
    await churn.click()
    await expect(page).toHaveURL(/route=analytics\.drill-down/)
    // ほかの担当の画面は、まだ接続していない（検証用の表示）
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId("strategic-dashboard")).toBeVisible()
    await expect(page.getByRole("combobox", { name: "地域" })).toContainText("関東")
    await expect(page.getByTestId("strategic-metric-customer-churn-rate").getByRole("link", { name: "解約した企業を見る" })).toBeFocused()
  })

  test("cross-filtering keeps the overall KPIs and states the filter on the linked regions; the selection survives a round trip", async ({ page }) => {
    await open(page)
    const mrrBefore = await dataValue(page, "strategic-metric-mrr").getAttribute("value")
    const planList = page.getByTestId("strategic-breakdown-plan-list")
    // 選ぶと何が起きるかは、行のボタンの説明として支援技術にだけ伝え、見える文にしない（Issue #50）。ボタンの名前は、見えている区分の名前と値。
    // 主要な指標が全体の値のままであることと解除の操作は、選択中だけ示す（下の注記と Chip）
    await expectVisuallyHidden(page.getByTestId("strategic-breakdown-hint"))
    await expect(page.getByTestId("strategic-breakdown-hint")).toHaveText("行を選ぶと、推移ともう一方の内訳を絞り込みます。")
    await expect(page.getByText("行を選ぶと、推移ともう一方の内訳を絞り込みます", { exact: false })).toHaveCount(1)
    await expect(page.getByTestId("strategic-breakdowns")).not.toContainText("もう一度選ぶと解除します")
    await expect(page.getByTestId("strategic-breakdowns")).not.toContainText("主要な指標")
    // 合計は、照合して一致した場合は値だけを示す
    await expect(page.getByTestId("strategic-breakdown-plan-total")).toHaveText(/^合計 約[\d,]+万円$/)
    const standard = planList.locator('li[data-key="standard"] button')
    await expect(standard).toHaveAccessibleName(/スタンダード.*円/)
    await expect(standard).toHaveAccessibleDescription("行を選ぶと、推移ともう一方の内訳を絞り込みます。")
    await standard.click()
    await expect(standard).toHaveAttribute("aria-pressed", "true")
    const region = page.getByTestId("strategic-breakdown-region")
    // 主要な指標が全体の値であることは、絞り込んだ最初の領域（推移）にだけ示す（2 つの注記で繰り返さない）
    await expect(page.getByTestId("strategic-trend").getByTestId("strategic-cross-filter-note")).toHaveText("プラン「スタンダード」で絞り込んでいます（主要な指標は全体の値です）")
    await expect(region.getByTestId("strategic-cross-filter-note")).toHaveText("プラン「スタンダード」で絞り込んでいます")
    await expect(page.getByTestId("strategic-breakdown-plan").getByTestId("strategic-cross-filter-note")).toHaveCount(0)
    // 地域別の MRR の合計は、スタンダードの MRR と一致する。主要な指標は変わらない
    const standardText = await planList.locator('li[data-key="standard"] [data-slot="breakdown-value"]').innerText()
    await expect(page.getByTestId("strategic-breakdown-region-total")).toContainText(`合計 ${standardText}`)
    await expect(dataValue(page, "strategic-metric-mrr")).toHaveAttribute("value", mrrBefore!)
    // KPI の明細へ移って戻ると、選択も復元する
    await page.getByTestId("strategic-metric-mrr").getByRole("link", { name: "MRR の明細を見る" }).click()
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    await page.goBack()
    await expect(region.getByTestId("strategic-cross-filter-note")).toBeVisible()
    await expect(standard).toHaveAttribute("aria-pressed", "true")
    // 解除は Chip。解除した後は、選択元の行へフォーカスを戻す
    await region.getByRole("button", { name: "選択中のプラン：スタンダードの条件を解除" }).click()
    await expect(page.getByTestId("strategic-cross-filter-note")).toHaveCount(0)
    await expect(standard).toBeFocused()
    await expect(standard).toHaveAttribute("aria-pressed", "false")
  })

  test("comparison and granularity: none shows no change, previous year compares the same point, granularity keeps the other regions and the selection", async ({ page }) => {
    await open(page, "route=dashboard.strategic&period=last-month&comparison=previous-month")
    await choose(page, page.getByRole("combobox", { name: "比較" }), "前年同期")
    await expect(page).toHaveURL(/comparison=previous-year/)
    const now = await pointValues(page, "ws_hq", "2026-10-31")
    const lastYear = await pointValues(page, "ws_hq", "2025-10-31")
    const mrr = page.getByTestId("strategic-mrr-comparison")
    await expect(mrr).toContainText("前年同期比")
    await expect(mrr).toContainText("10/31時点")
    await expect(mrr).toContainText(`${Math.abs(((now.mrr - lastYear.mrr) / lastYear.mrr) * 100).toFixed(1)}%`)
    // 比較しない：増減を示さない
    await choose(page, page.getByRole("combobox", { name: "比較" }), "比較しない")
    await expect(page.getByTestId("strategic-mrr-comparison")).toHaveCount(0)
    // 集計の単位は推移だけの条件：ほかの領域を取得し直さず、Cross-filtering の選択も保つ
    await page.getByTestId("strategic-breakdown-plan-list").locator('li[data-key="standard"] button').click()
    await expect(page.getByTestId("strategic-trend").getByTestId("strategic-cross-filter-note")).toBeVisible()
    const requests = () => page.evaluate(() => window.__fdReference!.control.requests().filter((r) => r.kind === "analytics.values" || r.kind === "analytics.bridge" || r.kind === "analytics.breakdown").length)
    // 絞り込みで推移を取得し直している間に、集計の単位を選ばない（領域の再描画と競合させない）
    await expect(page.getByTestId("strategic-trend")).not.toHaveAttribute("aria-busy", "true")
    await expect(page.getByTestId("strategic-breakdown-region")).not.toHaveAttribute("aria-busy", "true")
    const before = await requests()
    await choose(page, page.getByRole("combobox", { name: "集計単位" }), "週別")
    await expect(page).toHaveURL(/granularity=week/)
    await expect(page.getByTestId("strategic-trend").getByTestId("strategic-cross-filter-note")).toBeVisible()
    await expect(page.getByTestId("strategic-trend")).not.toHaveAttribute("aria-busy", "true")
    expect(await requests()).toBe(before)
  })

  test("the churn rate counts companies, not contracts; the trend values match the data", async ({ page }) => {
    await open(page, "route=dashboard.strategic&period=last-month&comparison=none")
    // 10 月：9/30 に有効な契約を持つ企業と、10 月に有効な契約が 1 件以上から 0 件になった企業を、データから数える
    const counted = await page.evaluate(() => {
      const data = window.__fdReference!.control.data()
      const ks = data.contracts.filter((k) => k.workspaceId === "ws_hq")
      const activeOn = (d: string) => new Set(ks.filter((k) => k.startDate <= d && (k.endDate === null || k.endDate > d)).map((k) => k.customerId))
      const prev = (d: string) => {
        const x = new Date(`${d}T00:00:00Z`)
        x.setUTCDate(x.getUTCDate() - 1)
        return x.toISOString().slice(0, 10)
      }
      let churnedCustomers = 0
      for (let day = 1; day <= 31; day++) {
        const d = `2026-10-${String(day).padStart(2, "0")}`
        const before = activeOn(prev(d))
        const after = activeOn(d)
        for (const c of before) if (!after.has(c)) churnedCustomers++
      }
      const churnedContracts = ks.filter((k) => k.endDate !== null && k.endDate >= "2026-10-01" && k.endDate <= "2026-10-31").length
      return { start: activeOn("2026-09-30").size, churnedCustomers, churnedContracts }
    })
    await expect(dataValue(page, "strategic-metric-customer-churn-rate")).toHaveAttribute("value", String(counted.churnedCustomers / counted.start))
    // 推移（日別）の表：10/31 の MRR は、データから求めた値と一致する
    const trend = page.getByTestId("strategic-trend")
    await trend.getByText("数値を表で見る").click()
    const oct31 = await pointValues(page, "ws_hq", "2026-10-31")
    const row = trend.locator("table tbody tr").filter({ hasText: "2026/10/31" })
    await expect(row.locator("td").nth(2)).toHaveText(formatMetricValue(oct31.mrr, { style: "currency", unit: "円" })!.text)
  })

  test("switching the metric updates the trend, the breakdowns and the URL; attention appears only for real decisions", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("strategic-attention")).toHaveCount(0)
    await choose(page, page.getByTestId("strategic-trend-metric"), "解約率")
    await expect(page).toHaveURL(/metric=customer-churn-rate/)
    await expect(page.getByTestId("strategic-trend").getByRole("heading", { level: 2 })).toHaveText("解約率の推移")
    await expect(page.getByTestId("strategic-breakdown-plan").getByRole("heading")).toHaveText("プラン別の解約率")
    // 解約率は足し合わせられない
    await expect(page.getByTestId("strategic-breakdown-plan-total")).toContainText("足し合わせられません")
    // 解約率の上限を、現在の値より低くする：確認が必要な事項に出る
    await page.evaluate(() => window.__fdReference!.control.setTarget("ws_hq", "customer-churn-rate-limit", "2026-11", 0.001))
    const attention = page.getByTestId("strategic-attention")
    await expect(attention).toContainText("解約率が11月の上限（0.1%）を超えています")
    await expect(attention.getByRole("link", { name: "解約した企業を見る" })).toHaveAttribute("href", /metric=churned-customers/)
  })

  test("a failed refresh keeps the previous values with a warning; other regions keep working", async ({ page }) => {
    await open(page)
    const before = await dataValue(page, "strategic-metric-mrr").getAttribute("value")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failNext("analytics.values", "unavailable", 1)
      c.updateCustomer("cus_0002", { note: "取得し直しのきっかけ" })
    })
    await expect(page.getByTestId("strategic-overview").getByRole("alert")).toContainText("主要な指標を更新できませんでした")
    await expect(dataValue(page, "strategic-metric-mrr")).toHaveAttribute("value", before!)
    await expect(page.getByTestId("strategic-bridge").getByRole("alert")).toHaveCount(0)
    await page.getByTestId("strategic-overview").getByRole("button", { name: "更新失敗" }).click()
    await (await openedDialog(page.getByRole("dialog"))).getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("strategic-overview").getByRole("alert")).toHaveCount(0)
  })

  // item 62：前の結果を残す再取得の失敗。領域の内容と、下の領域を動かさない。修正の前は、132px の知らせが領域の内容の上に入り、下のすべてが 156px 動いた。
  // すべての領域（主要な指標、推移、増減、内訳）を同時に失敗させ、320px から 1440px の幅で、ページのすべての見出し、内容、操作の位置を比べる
  for (const locale of ["ja", "en"] as const)
    test(`${locale}: a failed refresh of every region moves nothing at any width`, async ({ page }, info) => {
      const en = locale === "en"
      const widths = info.project.name.endsWith("mobile") ? [320, 390] : [768, 1024, 1280, 1440]
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 })
        await page.goto("about:blank")
        await page.goto(`/${en ? "?locale=en" : ""}${BASE}`)
        await page.waitForFunction(() => window.__fdReference !== undefined)
        const regions = ["strategic-overview", "strategic-trend", "strategic-bridge", "strategic-breakdown-plan", "strategic-breakdown-region"]
        for (const id of regions) await expect(page.getByTestId(id)).toHaveAttribute("data-status", "ready")
        const boxes = () =>
          page.getByTestId("strategic-dashboard").evaluate((root) =>
            [...root.querySelectorAll("h1, h2, h3, button, a[href], table, [data-region-content], [data-slot=metric], [data-slot=analysis-region]")]
              .filter((el) => !el.closest("[data-slot=analysis-region-refresh], [role=alert]"))
              .map((el) => {
                const r = el.getBoundingClientRect()
                return `${el.tagName} ${el.getAttribute("data-testid") ?? el.textContent!.trim().slice(0, 20)} ${[r.x, r.y + window.scrollY, r.width, r.height].map(Math.round).join(",")}`
              })
          )
        await page.evaluate(() => document.fonts.ready.then(() => undefined))
        await expect.poll(async () => JSON.stringify(await boxes()) === JSON.stringify(await boxes())).toBe(true)
        const before = await boxes()
        await page.evaluate(() => {
          const c = window.__fdReference!.control
          for (const kind of ["analytics.values", "analytics.series", "analytics.bridge", "analytics.breakdown"]) c.failAlways(kind, "unavailable")
          c.updateCustomer("cus_0002", { note: "取得し直しのきっかけ" })
        })
        for (const id of regions) await expect(page.getByTestId(id).getByRole("alert")).toHaveCount(1)
        // 位置を先に比べる（修正の前の実装でも、ここまで進み、動いた位置で失敗する）
        expect(await boxes(), `${width}px`).toEqual(before)
        for (const id of regions) await expect(page.getByTestId(id).getByRole("button", { name: en ? "Not updated" : "更新失敗" })).toBeVisible()
      }
    })

  // 失敗の文は読み上げ、領域の説明にもする。Popover で文と再試行を示す。Escape で「更新失敗」へ戻る。再試行の後は領域の見出しへフォーカスを移す
  test("the failed refresh is announced, explained in a popover and retried by keyboard; focus then moves to the heading of the region", async ({ page }) => {
    await open(page)
    const region = page.getByTestId("strategic-trend")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failNext("analytics.series", "unavailable", 1)
      c.updateCustomer("cus_0002", { note: "取得し直しのきっかけ" })
    })
    const alert = region.getByRole("alert")
    const text = "推移を更新できませんでした前に取得した結果を表示しています。"
    await expect(alert).toHaveText(text)
    await expect(region).toHaveAccessibleDescription(/推移を更新できませんでした.*前に取得した結果を表示しています。/)
    const trigger = region.getByRole("button", { name: "更新失敗" })
    await expect(trigger).toHaveAccessibleDescription(/推移を更新できませんでした.*前に取得した結果を表示しています。/)
    await trigger.focus()
    await page.keyboard.press("Enter")
    const detail = await openedDialog(page.getByRole("dialog", { name: "推移を更新できませんでした" }))
    await expect(detail).toContainText("前に取得した結果を表示しています。")
    await page.keyboard.press("Escape")
    await expect(detail).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await page.keyboard.press("Enter")
    const retry = (await openedDialog(page.getByRole("dialog"))).getByRole("button", { name: "再試行" })
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.series"))
    await retry.focus()
    await page.keyboard.press("Enter")
    await expect(region).toHaveAttribute("data-status", "refreshing")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await expect(trigger).toHaveCount(0)
    await expect(region.locator("[data-slot=section-title]")).toBeFocused()
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.series")
      await c.release({})
    })
    await expect(region).toHaveAttribute("data-status", "ready")
    await expect(alert).toHaveCount(0)
    await expect(region.locator("[data-slot=section-title]")).toBeFocused()
  })

  // 再試行が、Popover が閉じ終わる前にもう一度失敗した。次の再試行がある「更新失敗」へフォーカスを戻す（body に落とさない）
  // フォーカスの移動先は、閉じる動きが終わったときに決まる。遅い環境でも、必ずその前に失敗が届くよう、閉じる動きを 2 秒に延ばす
  test("after a retry that fails again at once, focus is on the failure label, from which the next retry is reached", async ({ page }) => {
    await open(page)
    const region = page.getByTestId("strategic-trend")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failAlways("analytics.series", "unavailable")
      c.updateCustomer("cus_0002", { note: "取得し直しのきっかけ" })
    })
    const trigger = region.getByRole("button", { name: "更新失敗" })
    for (let i = 0; i < 2; i++) {
      if (i === 0) await trigger.focus()
      await page.keyboard.press("Enter")
      const retry = (await openedDialog(page.getByRole("dialog"))).getByRole("button", { name: "再試行" })
      await retry.focus()
      await page.evaluate(() => {
        window.__fdReference!.control.clearRequests()
        document.documentElement.style.setProperty("--duration-normal", "2s")
      })
      await page.keyboard.press("Enter")
      await expect(page.locator("[data-slot=analysis-region-refresh-failed-detail]")).toHaveCount(0, { timeout: 10_000 })
      await page.evaluate(() => document.documentElement.style.removeProperty("--duration-normal"))
      // 再試行の要求が届き、もう一度失敗した
      expect(await page.evaluate(() => window.__fdReference!.control.requests().filter((r) => r.kind === "analytics.series").length)).toBeGreaterThan(0)
      await expect(trigger).toBeVisible()
      await expect(trigger).toBeFocused()
    }
  })

  // 「更新失敗」にフォーカスがある間に、別の知らせで取得し直して成功した。見えなくなる「更新失敗」に残さず、領域の見出しへ移す
  test("when the region is refreshed by another change while the failure has focus, focus moves to the heading of the region", async ({ page }) => {
    await open(page)
    const region = page.getByTestId("strategic-trend")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failNext("analytics.series", "unavailable", 1)
      c.updateCustomer("cus_0002", { note: "取得し直しのきっかけ" })
    })
    const trigger = region.getByRole("button", { name: "更新失敗" })
    await trigger.focus()
    await expect(trigger).toBeFocused()
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { note: "もう一度" }))
    await expect(trigger).toHaveCount(0)
    await expect(region.locator("[data-slot=section-title]")).toBeFocused()
  })

  test("while refetching, the shown result keeps its own conditions (stale label and drill-down)", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await choose(page, page.getByTestId("strategic-region-filter"), "関東")
    const overview = page.getByTestId("strategic-overview")
    await expect(overview).toHaveAttribute("aria-busy", "true")
    // 表示している結果の条件（前の条件）を示す
    await expect(overview.locator('[data-slot="analysis-region-stale"]')).toContainText("表示中：2026/11/01〜2026/11/25の結果（前の条件）")
    // 明細へのリンクは、表示している結果の条件（地域なし）で作る
    const link = page.getByTestId("strategic-metric-mrr").getByRole("link", { name: "MRR の明細を見る" })
    await expect(link).not.toHaveAttribute("href", /regions=/)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({})
    })
    await expect(link).toHaveAttribute("href", /regions=kanto/)
  })

  test("the aggregation time follows the data; A → B → A does not show stale responses", async ({ page }) => {
    await open(page)
    const panel = await openVerify(page)
    const held = (ws: string) => page.evaluate((w) => window.__fdReference!.control.held().filter((h) => h.workspaceId === w && h.kind === "analytics.values").length, ws)
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { note: "A の取得し直し" }))
    await expect.poll(() => held("ws_hq")).toBeGreaterThan(0)
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await expect.poll(() => held("ws_kyushu")).toBeGreaterThan(0)
    // 九州支店の応答が届くまで、本社営業部の値を表示しない
    await expect(page.getByTestId("strategic-metric-mrr")).toHaveCount(0)
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_hq")
    await expect.poll(() => held("ws_hq")).toBeGreaterThan(1)
    // 古い応答（最初の A と B）を先に解放する。この時点では、まだ最後の A の応答が届いていない（値を表示しない）
    const seqs = await page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.kind === "analytics.values").map((h) => ({ seq: h.seq, ws: h.workspaceId })))
    const lastHq = Math.max(...seqs.filter((h) => h.ws === "ws_hq").map((h) => h.seq))
    await page.evaluate(async (last) => {
      const c = window.__fdReference!.control
      for (const h of c.held().filter((x) => x.kind === "analytics.values" && x.seq !== last)) await c.release({ seq: h.seq })
    }, lastHq)
    await expect(page.getByTestId("strategic-metric-mrr").locator("data")).toHaveCount(0)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({})
    })
    const hq = await pointValues(page, "ws_hq", "2026-11-25")
    await expect(dataValue(page, "strategic-metric-mrr")).toHaveAttribute("value", String(hq.mrr))
    await expect(page.getByTestId("strategic-as-of")).toHaveText("2026/11/25 10:00 時点の集計")
    // 時間が進み、データが変わると、集計の時刻が変わる
    await page.evaluate(() => {
      const r = window.__fdReference!
      r.clock.advance(60 * 60 * 1000)
      r.control.updateCustomer("cus_0002", { note: "1 時間後の変更" })
    })
    await expect(page.getByTestId("strategic-as-of")).toHaveText("2026/11/25 11:00 時点の集計")
  })

  test("without the analytics permission, the page shows no protected values", async ({ page }) => {
    await open(page)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.setRolePermissions("rol_hq_viewer", ["customers.view", "contracts.view", "applications.view", "members.view"])
      c.signInAs("usr_tanaka")
    })
    await expect(page.getByTestId("strategic-forbidden")).toBeVisible()
    await expect(page.getByTestId("strategic-metric-mrr")).toHaveCount(0)
    await expect(page.locator("body")).not.toContainText("97,430,000")
  })

  test("an unfair comparison states its reason once; while the shown result uses another comparison, the stale line states its reason and nothing below moves", async ({ page }) => {
    await open(page)
    const note = page.getByTestId("strategic-comparison-note")
    const overview = page.getByTestId("strategic-overview")
    const unfair = page.getByTestId("strategic-conditions").locator('[data-slot="comparison-unfair"]')
    // 理由を条件の下に示している間は、主要な指標の注記を置かない（Issue #50）
    await expect(unfair).toHaveCount(1)
    await expect(note).toHaveCount(0)
    await expect(overview).toHaveAttribute("data-status", "ready")
    const offset = await contentOffset(overview)
    // 主要な指標の取得を止めた間に、確定した月（先月）へ変える：選んだ比較は公平で、条件の下に理由がない。
    // 表示中の結果（今月、比較できない）の理由を、更新中の表示に添える（画面から理由がなくならない）。
    // 注記の行を足さない：主要な指標の内容の位置は動かない（状態は配置を変えずに示す）
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await choose(page, page.getByRole("combobox", { name: "期間" }), "先月")
    await expect(overview).toHaveAttribute("aria-busy", "true")
    await expect(unfair).toHaveCount(0)
    // 選択を変えた時点の位置（条件の下の理由は、この時点でなくなる）。再取得の間と、結果が届いた後は、ここから動かない
    await expect(overview).toHaveAttribute("data-status", "refreshing")
    const started = await contentFromHeading(overview)
    await waitForStaleLine(overview)
    // 理由は Comparison Report、Analysis Overview と同じ短い形（比較の名前「前月比」を繰り返さない）
    await expect(staleText(overview)).toHaveText("表示中：2026/11/01〜2026/11/25の結果（前の条件）・増減は示しません（今日は集計の途中）")
    await expect(note).toHaveCount(0)
    // 更新中の表示は、どの幅でも見出しの右の 1 行に収まる（表示中の結果の条件は、「更新中」の Popover と読み上げで示す。item 45）。狭い画面でも位置を確かめる
    expectSamePosition(await contentOffset(overview), offset, "the key metrics under their heading")
    expectSamePosition(await contentFromHeading(overview), started, "the key metrics while the stale line is shown")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({})
    })
    // 確定した月どうしは比較できるため、注記を示さない。増減を示す
    await expect(note).toHaveCount(0)
    await expect(page.getByTestId("strategic-mrr-comparison")).toContainText("9/30時点")
    // 結果が届いても、見出しと内容の位置は戻らない（行を足して、消す動きがない）
    await expect(overview).toHaveAttribute("data-status", "ready")
    expectSamePosition(await contentOffset(overview), offset, "the key metrics under their heading after the result")
    expectSamePosition(await contentFromHeading(overview), started, "the key metrics when the result arrives")
    await expect(page.getByTestId("strategic-mrr-comparison")).toHaveAttribute("data-slot", "comparison-value")
    await expect(page.getByTestId("strategic-mrr-comparison")).toHaveAttribute("data-change", /^(increase|decrease|unchanged)$/)
  })

  test("while the shown result is for another comparison, the stale line keeps that result's reason even if the conditions show a different reason", async ({ page }) => {
    await open(page)
    const note = page.getByTestId("strategic-comparison-note")
    const cmp = page.getByTestId("strategic-conditions").locator("[data-slot=comparison-select]")
    const unfair = cmp.locator('[data-slot="comparison-unfair"]')
    await expect(unfair).toHaveText("増減は示しません（今日は集計の途中）")
    await expect(note).toHaveCount(0)
    // 主要な指標の取得を止めた間に、日数の異なる比較期間を指定する：条件の下の理由（日数が異なる）は、
    // 表示中の結果（前月と比べた今月、今日は集計の途中）の理由と異なる。表示中の結果の理由を注記に残す
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await cmp.getByRole("combobox").click()
    await page.getByRole("option", { name: "期間を指定", exact: true }).click({ scroll: "none" })
    await cmp.getByLabel("比較の開始日").fill("2026/09/01")
    await cmp.getByLabel("比較の開始日").press("Enter")
    await cmp.getByLabel("比較の終了日").fill("2026/09/30")
    await cmp.getByLabel("比較の終了日").press("Enter")
    await cmp.getByRole("button", { name: "この期間と比較" }).click()
    await expect(unfair).toContainText("比較期間と分析の対象の日数が異なります")
    await expect(page.getByTestId("strategic-overview")).toHaveAttribute("aria-busy", "true")
    // 表示中の結果の理由は、更新中の表示に添える（注記の行を足さない）
    await waitForStaleLine(page.getByTestId("strategic-overview"))
    await expect(page.getByTestId("strategic-comparison-stale")).toHaveText("増減は示しません（今日は集計の途中）")
    await expect(note).toHaveCount(0)
    // 比較できない間は、増減率を示さない
    await expect(page.getByTestId("strategic-overview").locator('[data-slot="comparison-value"]')).toHaveCount(0)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({})
    })
    // 表示中の結果が、選んだ比較の結果になった：前月比の注記はなくなる
    await expect(page.getByTestId("strategic-overview")).not.toHaveAttribute("aria-busy", "true")
    await expect(page.getByTestId("strategic-overview")).not.toContainText("増減は示しません")
  })

  for (const locale of ["ja", "en"] as const) {
    test(`a refetch from a result compared with a custom period of another length keeps the key metrics in place at 1440, 1280 and phone widths (${locale})`, async ({ page, isMobile }) => {
      const en = locale === "en"
      // 先月（31 日間）を、期間を指定した 9/1〜9/30（30 日間）と比べる（独立したレビューの M1、unfairCustom）。取得を止めた間に今月へ変える
      // 広い画面（1440px と 1280px）と、狭い画面（mobile の Project の幅。390px 前後）で確かめる
      for (const width of isMobile ? [page.viewportSize()!.width] : [1440, 1280]) {
        if (!isMobile) await page.setViewportSize({ width, height: 900 })
        await page.goto("about:blank")
        await page.goto(`/${en ? "?locale=en" : ""}${BASE}?route=dashboard.strategic&period=last-month&comparison=custom&compareFrom=2026-09-01&compareTo=2026-09-30`)
        await page.waitForFunction(() => window.__fdReference !== undefined)
        await expect(page.getByTestId("strategic-metric-mrr").locator("data")).toBeVisible()
        await expectRefetchKeepsPosition(
          page,
          page.getByTestId("strategic-overview"),
          () => choose(page, page.getByRole("combobox", { name: en ? "Period" : "期間" }), en ? "This month" : "今月"),
          en ? "Showing: Results for 10/01/2026 – 10/31/2026 (previous filters)" : "表示中：2026/10/01〜2026/10/31の結果（前の条件）",
          `the key metrics at ${width}px`
        )
      }
    })

    test(`after a failed load for new conditions, the key metrics show the error without a note about values that are not shown (${locale})`, async ({ page }) => {
      const en = locale === "en"
      await page.goto("about:blank")
      await page.goto(`/${en ? "?locale=en" : ""}${BASE}`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      const overview = page.getByTestId("strategic-overview")
      await expect(overview).toHaveAttribute("data-status", "ready")
      const note = page.getByTestId("strategic-comparison-note")
      await expect(note).toHaveCount(0)
      // 確定した月（先月）への取得が失敗した：領域は失敗の表示（error）だけで、指標の値を示さない。
      // 値を示していないため、前の結果（今日は集計の途中）についての注記「増減は示しません（今日は集計の途中）。」を置かない（独立したレビューの N1）
      await page.evaluate(() => window.__fdReference!.control.failAlways("analytics.values", "unavailable"))
      await choose(page, page.getByRole("combobox", { name: en ? "Period" : "期間" }), en ? "Last month" : "先月")
      await expect(overview.getByRole("alert")).toBeVisible()
      await expect(overview.getByTestId("strategic-metric-mrr")).toHaveCount(0)
      await expect(note).toHaveCount(0)
      await expect(overview).not.toContainText(en ? "No change shown" : "増減は示しません")
    })

    test(`a failed load names the region that failed, without a fixed sentence about the other regions; retry keeps its name (${locale})`, async ({ page }) => {
      const en = locale === "en"
      await page.goto("about:blank")
      await page.goto(`/${en ? "?locale=en" : ""}${BASE}`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      const overview = page.getByTestId("strategic-overview")
      await expect(overview).toHaveAttribute("data-status", "ready")
      await page.evaluate(() => window.__fdReference!.control.failAlways("analytics.values", "unavailable"))
      await choose(page, page.getByRole("combobox", { name: en ? "Period" : "期間" }), en ? "Last month" : "先月")
      const alert = overview.getByRole("alert")
      await expect(alert).toBeVisible()
      // 見出しが何を取得できなかったかを示す。v0.1.1 の説明の文（「ほかの領域は表示しています。この領域だけを取得し直せます。」）は置かない（独立レビュー F6）
      await expect(alert).toContainText(en ? "Could not load Key metrics" : "主要な指標を取得できませんでした")
      await expect(overview).not.toContainText(en ? "Other sections remain available" : "ほかの領域は表示しています")
      await expect(overview).not.toContainText(en ? "You can retry this section" : "この領域だけを取得し直せます")
      await expect(overview.getByRole("button", { name: en ? "Try again" : "再試行", exact: true })).toBeVisible()
      // ほかの領域（推移）は、失敗の表示にならない
      await expect(page.getByTestId("strategic-trend").getByRole("alert")).toHaveCount(0)
    })
  }

  test("the trend description states the last day of each interval only for point metrics on intervals longer than a day", async ({ page }) => {
    const description = (p: Page) => p.getByTestId("strategic-trend-chart").locator("[aria-describedby]").first()
    await open(page, "route=dashboard.strategic&granularity=week")
    await expect(description(page)).toHaveAccessibleDescription("2026/11/01〜2026/11/25の週ごとの値。各区間の最終日の値。")
    // 累積の指標（売上）は、区間の合計のため示さない
    await open(page, "route=dashboard.strategic&granularity=week&metric=revenue")
    await expect(description(page)).toHaveAccessibleDescription("2026/11/01〜2026/11/25の週ごとの値。")
  })

  test("English shows the same conditions: one unfair reason, tax, the trend interval rule and the row selection hint", async ({ page }) => {
    const openEn = async (query = "") => {
      await page.goto("about:blank")
      await page.goto(`/?locale=en${BASE}${query ? `?${query}` : ""}`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await expect(page.getByTestId("strategic-metric-mrr").locator("data")).toBeVisible()
    }
    await openEn()
    await expect(page.getByTestId("strategic-as-of").locator("..")).toHaveText("Data as of 11/25/2026 10:00. Amounts exclude tax.")
    // 期間の経過に " · Today in progress" を添えない（独立したレビューの R2）
    await expect(page.getByTestId("strategic-metric-revenue").locator('[data-slot="metric-target-elapsed"]')).toHaveText("Period elapsed 25 / 30 days (83.3%)")
    // 目標と上限の名前は、目標と値だけ（" compared with" を添えない）。値は名前と同じ行に収まる（"Nov limit 1.5% compared with / 1.0pt remaining" と折り返さない）
    for (const [id, label, value] of [
      ["mrr", /^Nov target ~?¥[\d.]+M$/, /^\d+\.\d%$/],
      ["revenue", /^Nov target ~?¥[\d.]+M$/, /^\d+\.\d%$/],
      ["customer-churn-rate", /^Nov limit [\d.]+%$/, /^[\d.]+pt (remaining|above)$/],
    ] as const) {
      const target = page.getByTestId(`strategic-metric-${id}`).locator('[data-slot="metric-target"]')
      await expect(target.locator('[data-slot="progress-label"]'), id).toHaveText(label)
      await expect(target.locator('[data-slot="progress-value"]'), id).toHaveText(value)
      const labelBox = (await target.locator('[data-slot="progress-label"]').boundingBox())!
      const valueBox = (await target.locator('[data-slot="progress-value"]').boundingBox())!
      expect(Math.abs(labelBox.y - valueBox.y), `${id}: the value is on the label's line`).toBeLessThan(4)
    }
    await expect(page.getByTestId("strategic-comparison-note")).toHaveCount(0)
    await expect(page.getByTestId("strategic-conditions").locator('[data-slot="comparison-unfair"]')).toHaveText("No change shown (today in progress)")
    expect(await lineCount(page.getByTestId("strategic-conditions").locator('[data-slot="comparison-unfair"]'))).toBe(1)
    await expect(page.getByTestId("strategic-trend-chart").locator("[aria-describedby]").first()).toHaveAccessibleDescription("Values by day for 11/01/2026 – 11/25/2026.")
    // 推移の凡例の比較期間は、英語では en ダッシュ（「〜」を使わない）
    await expect(page.getByTestId("strategic-trend-chart").locator("[data-slot=chart-legend]")).toContainText("10/01/2026 – 10/25/2026")
    await expect(page.getByTestId("strategic-trend-chart").locator("[data-slot=chart-legend]")).not.toContainText("〜")
    await expectVisuallyHidden(page.getByTestId("strategic-breakdown-hint"))
    await expect(page.getByTestId("strategic-breakdown-hint")).toHaveText("Select a row to filter the trend and other breakdown.")
    await expect(page.getByTestId("strategic-breakdown-plan-list").locator('li[data-key="standard"] button')).toHaveAccessibleDescription("Select a row to filter the trend and other breakdown.")
    await expect(page.getByTestId("strategic-breakdowns")).not.toContainText("Select it again to clear")
    await expect(page.getByTestId("strategic-breakdown-plan-total")).toHaveText(/^Total ~¥[\d.]+M$/)
    await expect(page.getByTestId("strategic-actions").locator("li p")).toHaveCount(0)
    await expect(page.getByTestId("strategic-bridge")).not.toContainText("Compares monthly values per customer")
    await expect(page.getByTestId("strategic-bridge")).not.toContainText("Changes from")
    // 選択中は、主要な指標が全体の値であることを示す
    await page.getByTestId("strategic-breakdown-plan-list").locator('li[data-key="standard"] button').click()
    await expect(page.getByTestId("strategic-trend").getByTestId("strategic-cross-filter-note")).toHaveText("Filtered by plan: Standard. Key metrics remain totals.")
    await expect(page.getByTestId("strategic-breakdown-region").getByTestId("strategic-cross-filter-note")).toHaveText("Filtered by plan: Standard.")
    // 解除の Chip の名前と、まとまりの名前も英語
    await expect(page.getByRole("group", { name: "Applied filters" }).getByRole("button", { name: "Remove Selected plan: Standard filter" })).toBeVisible()
    // Chip の文字の区切りは、英語では ": "（全角のコロン「：」を使わない）
    await expect(page.getByRole("group", { name: "Applied filters" }).getByRole("button", { name: "Remove Selected plan: Standard filter" })).toHaveText("Selected plan: Standard")
    // 再取得の間の表示と、前の結果の条件の接頭辞も英語（Pattern の既定の日本語を示さない）
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await choose(page, page.getByRole("combobox", { name: "Period" }), "Last month")
    await expect(page.getByTestId("strategic-overview")).toHaveAttribute("aria-busy", "true")
    await expect(page.getByTestId("strategic-overview")).toContainText("Refreshing")
    await expect(page.getByTestId("strategic-overview")).toContainText("Showing: ")
    await expect(page.getByTestId("strategic-overview")).not.toContainText("更新中")
    await expect(page.getByTestId("strategic-overview")).not.toContainText("表示中：")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({})
    })
    await expect(page.getByTestId("strategic-overview")).not.toHaveAttribute("aria-busy", "true")
    await openEn("route=dashboard.strategic&granularity=week")
    await expect(page.getByTestId("strategic-trend-chart").locator("[aria-describedby]").first()).toHaveAccessibleDescription("Values by week for 11/01/2026 – 11/25/2026. Each value is from the last day of its interval.")
  })

  test("English: while the shown result is for another comparison, the stale line states its reason and nothing below moves", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto(`/?locale=en${BASE}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    const overview = page.getByTestId("strategic-overview")
    await expect(overview).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("strategic-comparison-note")).toHaveCount(0)
    const offset = await contentOffset(overview)
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await choose(page, page.getByRole("combobox", { name: "Period" }), "Last month")
    await waitForStaleLine(overview)
    await expect(page.getByTestId("strategic-comparison-stale")).toHaveText("No change shown (today in progress)")
    // 範囲の区切りは、期間の選択と同じ " – "（「〜」を使わない）
    await expect(staleText(overview)).toHaveText("Showing: Results for 11/01/2026 – 11/25/2026 (previous filters) · No change shown (today in progress)")
    await expect(page.getByTestId("strategic-comparison-note")).toHaveCount(0)
    expectSamePosition(await contentOffset(overview), offset, "the key metrics under their heading")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({})
    })
    await expect(overview).not.toHaveAttribute("aria-busy", "true")
    await expect(page.getByTestId("strategic-comparison-stale")).toHaveCount(0)
  })

  test("fits the width on narrow screens (no horizontal page scroll)", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await open(page)
    expect(await noHorizontalScroll(page)).toBe(true)
  })
})

/** 開発者向けの案内の語。理由の単体の検品と、画面の検品で同じ一覧を使う */
const developerWords = /渡す|渡して|asOf|basis|context|timeZone|elapsed|instant|製品|集計済みの時刻を/

// 比較の理由（comparisonRange の reason と note）は、利用者に表示する文である。製品の開発者向けの案内（渡す値、方式の名前）を含めない
// （Registry の analysis-period.ts。Pages v0.1 の Dashboard で、比較の選択の下に開発者向けの括弧書きが表示されていたため外した）
test.describe("comparison reasons shown to users", { tag: "@webkit" }, () => {
  test("no developer guidance in reasons and notes", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "Node.js の単体の検品（desktop だけで実行）")
    const { comparisonRange, resolvePeriod, zonedStartOfDay } = await import("@/patterns/analysis-period")
    const { makeDate } = await import("@/lib/date")
    const today = makeDate(2026, 11, 25)!
    const contexts = [
      { today, weekStartsOn: 1 as const, fiscalYearStartMonth: 4, timeZone: "Asia/Tokyo" },
      { today, weekStartsOn: 1 as const, fiscalYearStartMonth: 4, timeZone: "Asia/Tokyo", asOf: zonedStartOfDay("2026-11-25", "Asia/Tokyo") + 10 * 3600_000 },
      { today, weekStartsOn: 1 as const, fiscalYearStartMonth: 4 },
    ]
    const texts: string[] = []
    const reasons: string[] = []
    // 通らない分岐を減らす：指定した比較期間（custom）、営業日（business-days）、経過時間 0、昨日までの集計
    contexts.push({ today, weekStartsOn: 1 as const, fiscalYearStartMonth: 4, timeZone: "Asia/Tokyo", asOf: zonedStartOfDay("2026-11-25", "Asia/Tokyo") - 3600_000 })
    contexts.push({ today, weekStartsOn: 1 as const, fiscalYearStartMonth: 4, timeZone: "Asia/Tokyo", asOf: zonedStartOfDay("2026-11-01", "Asia/Tokyo") })
    const businessCalendar = { isBusinessDay: (d: Date) => d.getDay() !== 0 && d.getDay() !== 6 }
    for (const context of contexts) {
      for (const id of ["this-month", "last-month", "yesterday"] as const) {
        const period = resolvePeriod({ kind: "relative", id }, context)
        if (period.status !== "ready") continue
        for (const custom of [
          { from: makeDate(2026, 9, 1)!, to: makeDate(2026, 9, 30)! },
          { from: makeDate(2026, 10, 1)!, to: makeDate(2026, 10, 28)! },
        ]) {
          const r = comparisonRange({ period, mode: "custom", custom, context })
          if (r.status === "ready") texts.push(...[r.reason, r.note].filter((t): t is string => Boolean(t)))
          if (r.status === "ready" && r.reason) reasons.push(r.reason)
        }
        const b = comparisonRange({ period, mode: "previous-month", basis: "business-days", context, businessCalendar })
        if (b.status === "ready") texts.push(...[b.reason, b.note].filter((t): t is string => Boolean(t)))
        if (b.status === "ready" && b.reason) reasons.push(b.reason)
      }
    }
    for (const context of contexts) {
      for (const id of ["today", "this-week", "this-month", "last-month", "this-quarter", "this-fiscal-year", "last-7-days"] as const) {
        const period = resolvePeriod({ kind: "relative", id }, context)
        if (period.status !== "ready") continue
        for (const mode of ["previous-period", "previous-month", "previous-quarter", "previous-year"] as const) {
          for (const basis of ["calendar", "elapsed-days", "elapsed-time", "weekday", "point-in-time"] as const) {
            const r = comparisonRange({ period, mode, basis, context })
            if (r.status === "ready") texts.push(...[r.reason, r.note].filter((t): t is string => Boolean(t)))
            if (r.status === "ready" && r.reason) reasons.push(r.reason)
          }
        }
      }
    }
    // 今日を含む比較の理由が、実際に含まれている（検品が空の集合を確かめていない）
    expect(texts.some((t) => t.startsWith("今日のデータは集計の途中"))).toBe(true)
    expect(texts.some((t) => t.startsWith("分析の対象の終わりまで集計が済んでいない"))).toBe(true)
    // 追加した分岐を、実際に通っている
    expect(texts.some((t) => t.startsWith("比較期間と分析の対象の日数"))).toBe(true)
    expect(texts.some((t) => t.includes("同じ営業日数"))).toBe(true)
    expect(texts.some((t) => t.startsWith("集計済みの時刻が分析の対象の始まり以前"))).toBe(true)
    expect(texts.filter((t) => developerWords.test(t))).toEqual([])
    // どの理由にも、更新中の表示と注記に使う短い語句がある（英語の全文は、1280px の画面で見出しの右の 1 行に収まらない。独立したレビューの M1）
    const { unfairReasonShort } = await import("@/pages/analytics/analytics-format")
    expect(new Set(reasons).size).toBeGreaterThanOrEqual(5)
    for (const reason of new Set(reasons)) {
      expect(unfairReasonShort(reason, "en"), reason).not.toBe("periods not aligned")
      expect(unfairReasonShort(reason, "en").length, reason).toBeLessThanOrEqual(34)
      expect(unfairReasonShort(reason, "ja"), reason).not.toBe(reason)
      expect(unfairReasonShort(reason, "ja").length, reason).toBeLessThanOrEqual(10)
    }
  })

  test("the comparison control does not show developer guidance", async ({ page }) => {
    await open(page)
    // 既定の条件（今月、前月）。比較できない理由を、利用者の言葉で示す
    const conditions = page.getByTestId("strategic-conditions")
    await expect(conditions).toContainText("増減は示しません（今日は集計の途中）")
    // 単体の検品と同じ語の一覧で、画面の文を確かめる
    // 表示していない文（aria-describedby で参照する説明など）も含めて確かめる
    await expect(conditions).not.toContainText(developerWords)
  })
})

// item 60 のフォローアップの 2（PR #138 の独立したレビューの M1、L1、L2）：Reference Application の Strategic Dashboard の集計の文脈。
// Analysis Overview（pages-analytics-overview.spec.ts）と同じ規則（preview/src/reference/pages/context-refresh.tsx）：組織の日付が変わったときと、
// 組織の設定が変わったときに文脈を取得し直す。日付は、読み込んだ文脈のタイムゾーンで求める。取得し直しに失敗したら、前の文脈と内容を表示せず、
// 最初の取得の失敗と同じ表示（見出し、DataRegionError、再試行）にする。業務データのほかの変更では文脈を取得し直さない（各領域が取得し直す）
test.describe("Reference Application: the analysis context of Strategic Dashboard", { tag: "@webkit" }, () => {
  const route = "dashboard.strategic&period=this-month&comparison=previous-month"
  // 模擬の時計を、検品が advance で進めるときだけ進める（Date.now を止める）
  const stopRealTime = (page: Page) => page.clock.setFixedTime(new Date("2026-11-25T10:00:00+09:00"))
  const openApp = async (page: Page) => {
    await page.goto("about:blank")
    await page.goto(`/#/reference-app?route=${route}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato" as never))
    await expect(page.getByTestId("strategic-dashboard")).toBeVisible({ timeout: 10_000 })
    // ホームになり得る画面は、利用開始の準備の状態が決まるまで操作できない（inert）。フォーカスを置く前に、終わるまで待つ
    await expect(page.locator("[data-layout-pending]")).toHaveCount(0)
    await settle(page)
  }
  const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const settle = (page: Page) => expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests().every((r) => r.settled)), { timeout: 10_000 }).toBe(true)
  const contextRequests = (page: Page) => page.evaluate(() => window.__fdReference!.control.requests().filter((r) => r.kind === "analytics.context").map((r) => `${r.kind}${r.aborted ? ":aborted" : ""}`))
  const clearRequests = (page: Page) => page.evaluate(() => window.__fdReference!.control.clearRequests())
  const appliedPeriod = (page: Page) => page.locator("main [data-slot=analysis-period-applied]")
  const h1Box = (page: Page) => page.locator("main h1").evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y } })
  /** 模擬の時計を at まで進める。セッション（8 時間）が切れないよう、先に 6.5 時間進めて、同じ利用者でログインし直す */
  const advanceLate = async (page: Page, at: string) => {
    await page.evaluate(() => {
      const b = window.__fdReference!
      b.clock.advance(6.5 * 3_600_000)
      b.control.signInAs("usr_sato" as never)
    })
    await expect(page.getByTestId("strategic-dashboard")).toBeVisible()
    await settle(page)
    await page.evaluate((t) => window.__fdReference!.clock.advanceTo(t), Date.parse(at))
    await settle(page)
    await expect(page.getByTestId("strategic-dashboard")).toBeVisible()
  }
  const changeTimeZone = (page: Page, failContext: boolean) =>
    page.evaluate(async (fail) => {
      const b = window.__fdReference!
      const scope = { userId: "usr_sato", workspaceId: "ws_hq" } as never
      const org = await b.api.settings.getOrganization(scope)
      if (fail) b.control.failNext("analytics.context", "network-before")
      const r = await b.api.settings.updateOrganization(scope, { expectedVersion: org.version, values: { ...org.basics, timeZone: "Pacific/Honolulu" } }, { operationId: "op_item60_followup_strategic_tz" as never })
      return r.outcome
    }, failContext)

  // L1：0 時の前の 1 秒は要求せず、0 時を越えた後に 1 回だけ要求して、11/26 の期間を示す
  test("when the workspace day changes, one request for the analysis context moves the page to the new day", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page)
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/25（途中の期間）")
    await advanceLate(page, "2026-11-25T23:59:59+09:00")
    await clearRequests(page)
    for (let i = 0; i < 2; i++) {
      await page.evaluate(() => window.__fdReference!.clock.advance(250))
      await frames(page)
    }
    expect(await contextRequests(page)).toEqual([])
    await page.evaluate(() => window.__fdReference!.clock.advance(1_000))
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/26（途中の期間）")
    await settle(page)
    expect(await contextRequests(page)).toEqual(["analytics.context"])
  })

  // M1：0 時の文脈の取得し直しに失敗した。前の日の値を残さず、失敗の表示にする。見出しは同じ位置に置き、内容の中にあったフォーカスは見出しへ移す。
  // 再試行で新しい日の期間を示す。修正の前は、11/25 の表示のまま、知らせも再試行もなかった
  test("when the request for the analysis context at midnight fails, the page shows the failure with a retry, keeps the heading in place and moves focus from the removed content to it", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page)
    await advanceLate(page, "2026-11-25T23:59:59+09:00")
    const heading = await h1Box(page)
    const inside = page.getByTestId("strategic-plan-filter")
    await inside.focus()
    await expect(inside).toBeFocused()
    await page.evaluate(() => {
      const b = window.__fdReference!
      b.control.failNext("analytics.context", "network-before")
      b.clock.advance(1_500)
    })
    const failure = page.getByTestId("strategic-loading").locator("[data-slot=data-region-error]")
    await expect(failure).toBeVisible({ timeout: 10_000 })
    await expect(failure).toHaveAttribute("role", "alert")
    await expect(failure).toContainText("集計の情報を取得できませんでした")
    await expect(page.getByTestId("strategic-dashboard")).toHaveCount(0)
    await expect(page.locator("main h1")).toHaveText("事業の状況")
    await expect(page.locator("main h1")).toBeFocused()
    expect(await h1Box(page)).toEqual(heading)
    await failure.getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("strategic-dashboard")).toBeVisible({ timeout: 10_000 })
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/26（途中の期間）")
    expect(page.url()).toContain("period=this-month")
  })

  // M1 と L2：ほかのセッションが組織のタイムゾーンを変えた後の、文脈の取得し直しに失敗した（業務データのほかの変更では、文脈を取得し直さない）。
  // 失敗の表示にし、フォーカスが内容の外（Header の Sidebar のボタン）にある場合は動かさない。再試行で、新しいタイムゾーンの日付（11/24）を示す。
  // 修正の前は、タイムゾーンの変更で文脈を取得し直さず、東京の日付（11/25）のままだった
  test("when fetching the analysis context again after another session changes the time zone fails, the page shows the failure with a retry and leaves focus outside the content alone", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page)
    const outside = page.getByTestId("app-sidebar-trigger")
    await outside.focus()
    await expect(outside).toBeFocused()
    expect(await changeTimeZone(page, true)).toBe("succeeded")
    const failure = page.getByTestId("strategic-loading").locator("[data-slot=data-region-error]")
    await expect(failure).toBeVisible({ timeout: 10_000 })
    await expect(failure).toHaveAttribute("role", "alert")
    await expect(page.getByTestId("strategic-dashboard")).toHaveCount(0)
    await expect(outside).toBeFocused()
    await failure.getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("strategic-dashboard")).toBeVisible({ timeout: 10_000 })
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/24（途中の期間）")
  })

  // L2：ほかのセッションが、組織のタイムゾーンを東京からホノルルに変えた（日本時間 11/25 10:00 は、ホノルルの 11/24 15:00）。
  // 画面は文脈を取得し直して 11/24 を示し、ホノルルの 0 時（日本時間 19:00）に、文脈を 1 回だけ取得し直して 11/25 を示す
  test("after another session changes the workspace time zone, the page follows the day of the new time zone", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page)
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/25（途中の期間）")
    expect(await changeTimeZone(page, false)).toBe("succeeded")
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/24（途中の期間）")
    await advanceLate(page, "2026-11-25T18:59:59+09:00")
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/24（途中の期間）")
    await clearRequests(page)
    await page.evaluate(() => window.__fdReference!.clock.advance(1_500))
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/25（途中の期間）")
    await settle(page)
    expect(await contextRequests(page)).toEqual(["analytics.context"])
  })

  // ---------------------------------------------------------------- PR #139 の独立したレビューの M2、L2
  const failureOf = (page: Page) => page.getByTestId("strategic-loading").locator("[data-slot=data-region-error]")
  const releaseContext = (page: Page) =>
    page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.context")
      await c.release({ kind: "analytics.context" })
    })
  /** 内容の中（プランの絞り込み）にフォーカスを置いて、タイムゾーンの変更の後の文脈の取得し直しを失敗させる。フォーカスは失敗の表示の h1 に移る */
  const failStrategic = async (page: Page) => {
    await stopRealTime(page)
    await openApp(page)
    const inside = page.getByTestId("strategic-plan-filter")
    await inside.focus()
    await expect(inside).toBeFocused()
    expect(await changeTimeZone(page, true)).toBe("succeeded")
    const failure = failureOf(page)
    await expect(failure).toBeVisible({ timeout: 10_000 })
    await expect(page.locator("main h1")).toBeFocused()
    return failure
  }
  /** 失敗の表示の再試行をキーボードで押す。文脈の要求は保留する（読み込み中の表示を確かめるため）。fail は、その要求を失敗させる */
  const retryWithKeyboard = async (page: Page, failure: Locator, fail: boolean) => {
    await page.evaluate((fail) => {
      const c = window.__fdReference!.control
      c.hold("analytics.context")
      if (fail) c.failNext("analytics.context", "network-before")
    }, fail)
    const retry = failure.getByRole("button", { name: "再試行" })
    await retry.focus()
    await expect(retry).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("strategic-loading")).toHaveAttribute("aria-busy", "true")
  }

  // M2（a）：取得し直しの失敗の後、再試行を押すと、押したボタンは読み込み中の表示で外れる。フォーカスを読み込み中の表示の h1 に移し、
  // 内容を表示したら、内容の h1 に移す。修正の前は、どちらも body に残った
  test("after a retry of the failed refresh, focus moves from the removed retry button to the heading, then to the heading of the loaded page", async ({ page }) => {
    const failure = await failStrategic(page)
    await retryWithKeyboard(page, failure, false)
    await expect(page.locator("main h1")).toBeFocused()
    await releaseContext(page)
    await expect(page.getByTestId("strategic-dashboard")).toBeVisible({ timeout: 10_000 })
    await settle(page)
    await frames(page)
    await expect(page.getByTestId("strategic-dashboard").locator("h1")).toBeFocused()
  })

  // M2（b）：再試行も失敗した。フォーカスは h1 に残る。修正の前は body に残った
  test("when the retry fails again, focus stays on the heading", async ({ page }) => {
    const failure = await failStrategic(page)
    await retryWithKeyboard(page, failure, true)
    await expect(page.locator("main h1")).toBeFocused()
    await releaseContext(page)
    await expect(failure).toBeVisible({ timeout: 10_000 })
    await frames(page)
    await expect(page.locator("main h1")).toBeFocused()
  })

  // M2（c）：失敗の表示の h1 にフォーカスを移した後、組織の設定の変更の知らせ（原価率）で取得し直して、内容を表示した。フォーカスを内容の h1 に移す。
  // 修正の前は、外れた h1 から body に移った
  test("when a change of the workspace settings loads the page again after the failed refresh, focus moves from the heading of the failure to the heading of the page", async ({ page }) => {
    await failStrategic(page)
    await page.evaluate(() => window.__fdReference!.control.setCostRate("ws_hq" as never, "standard", 0.31))
    await expect(page.getByTestId("strategic-dashboard")).toBeVisible({ timeout: 10_000 })
    await settle(page)
    await frames(page)
    await expect(page.getByTestId("strategic-dashboard").locator("h1")).toBeFocused()
  })

  // item 62：最初の読み込みの失敗の再試行。修正の前は、フォーカスは body に残った
  test("after a retry of the failed first load, focus moves to the heading, then to the heading of the loaded page", async ({ page }) => {
    await stopRealTime(page)
    await page.goto("about:blank")
    await page.goto(`/#/reference-app?route=${route}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failNext("analytics.context", "network-before")
      c.signInAs("usr_sato" as never)
    })
    const failure = failureOf(page)
    await expect(failure).toBeVisible({ timeout: 10_000 })
    // openApp と同じく、画面を操作できるようになるまで待つ
    await expect(page.locator("[data-layout-pending]")).toHaveCount(0)
    await retryWithKeyboard(page, failure, false)
    await expect(page.locator("main h1")).toBeFocused()
    await releaseContext(page)
    await expect(page.getByTestId("strategic-dashboard")).toBeVisible({ timeout: 10_000 })
    await settle(page)
    await frames(page)
    await expect(page.getByTestId("strategic-dashboard").locator("h1")).toBeFocused()
  })

  // L2：組織の設定ではない業務データの変更（目標）では、各領域を取得し直し、文脈は取得し直さない。組織の設定の変更（原価率）では、文脈を 1 回取得し直す。
  // 業務データのすべての変更で文脈を取得し直す実装では、目標の変更でも文脈を要求する
  test("a data change other than the workspace settings reloads the regions without a request for the analysis context", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page)
    await clearRequests(page)
    await page.evaluate(() => window.__fdReference!.control.setTarget("ws_hq" as never, "revenue", "2026-09", 1))
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests().length)).toBeGreaterThan(0)
    await settle(page)
    expect(await contextRequests(page)).toEqual([])
    await clearRequests(page)
    await page.evaluate(() => window.__fdReference!.control.setCostRate("ws_hq" as never, "standard", 0.31))
    await expect.poll(() => contextRequests(page)).toEqual(["analytics.context"])
    await settle(page)
    expect(await contextRequests(page)).toEqual(["analytics.context"])
  })
})

// 保存した画像は、目視で確かめる（preview/screenshots/。Git の管理外）
test.describe("screenshots", { tag: "@webkit" }, () => {
  test("strategic dashboard", async ({ page }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    // グラフの描画の動きを止め（Recharts は動きを減らす設定で動かない）、すべての領域の表示が終わってから撮る
    await page.emulateMedia({ reducedMotion: "reduce" })
    const regions = ["strategic-trend", "strategic-bridge", "strategic-breakdown-plan", "strategic-breakdown-region"]
    const shot = async (name: string) => {
      for (const id of regions) await expect(page.getByTestId(id)).not.toHaveAttribute("aria-busy", "true")
      return page.screenshot({ path: `${dir}/pages-dashboard-${name}.png`, fullPage: true })
    }
    const desktop = info.project.name === "desktop" || info.project.name === "webkit"
    for (const width of desktop ? [1440, 1280] : [0]) {
      if (width) await page.setViewportSize({ width, height: 900 })
      await open(page)
      await shot(`strategic${width ? `-${width}` : ""}`)
    }
    if (info.project.name === "desktop") {
      await page.setViewportSize({ width: 320, height: 800 })
      await open(page)
      await shot("strategic-320")
      await page.setViewportSize({ width: 1440, height: 900 })
      await open(page, "route=dashboard.strategic&period=last-month&comparison=previous-month&plans=standard")
      await shot("strategic-filtered")
    }
  })
})
