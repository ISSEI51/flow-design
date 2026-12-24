import { expect, test, type Locator, type Page } from "@playwright/test"

import { formatMetricValue } from "@/patterns/metric-format"

import type { ReferenceBackend } from "../src/reference"
import { saveReadyFailure, type ReadyFailure } from "./analytics-ready-failure-probe"
import { expectVisuallyHidden } from "./helpers"
import { countIntlCalls, intlCallsAtReady } from "./intl-calls"
import { collectPageErrors } from "./page-errors"
import { contentFromHeading, contentOffset, directPosition, expectRefetchKeepsPosition, expectSamePosition, lineCount, staleText, waitForStaleLine } from "./refetch-layout"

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

let failedReady: ReadyFailure | null = null
test.afterEach(async () => {
  const failure = failedReady
  failedReady = null
  await saveReadyFailure(failure)
})

// The marked calls record only a failed initial ready assertion in the non-shipping copy.
async function open(page: Page, query = "", { recordReadyFailure }: { recordReadyFailure?: ReadyFailure["caseKey"] } = {}) {
  await page.goto(`/#/pages-analysis-overview${query}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  const ready = expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
  if (!recordReadyFailure || process.platform !== "linux" || test.info().project.name !== "webkit") return ready
  try {
    await ready
  } catch (error) {
    failedReady = { page, caseKey: recordReadyFailure, failedAt: performance.now() }
    throw error
  }
}

const metricValue = (page: Page, id: string) => page.getByTestId(`overview-metric-${id}`).locator("[data-slot=metric-value]")

async function values(page: Page, metrics: string[], r = range, filters: object = all, workspaceId = "ws_hq") {
  return page.evaluate(
    ({ metrics, r, filters, workspaceId }) => window.__fdReference!.api.analytics.values({ userId: "usr_sato", workspaceId }, { metrics: metrics as never, range: r, filters: filters as never }).then((x) => x.values as Record<string, number | null>),
    { metrics, r, filters, workspaceId }
  )
}

// 検証用の操作の details を開く。押す前に、推移、内訳、明細の読み込みが終わるのを待つ（主要な指標は、保留している場合があるため待たない）。
// 読み込み中の表示は読み込んだ内容と高さが違い、押している間に読み込みが終わると details が動き、mouseup と click が details に届かない（課題 40 と同じ）。
async function openVerify(page: Page, options: { timeout?: number } = {}) {
  const panel = page.getByTestId("reference-verify")
  if (!(await panel.evaluate((el) => (el as HTMLDetailsElement).open))) {
    for (const region of ["overview-trend", "overview-breakdown", "overview-details"]) await expect(page.getByTestId(region)).toHaveAttribute("data-status", "ready", options)
    await panel.locator("summary").click()
  }
  await expect(panel).toHaveAttribute("open", "")
  return panel
}

test.describe("Analysis Overview", { tag: "@webkit" }, () => {
  test("shows the key metrics, the actual period and the time of aggregation from the same data", async ({ page }) => {
    await open(page)
    await expect(page.getByRole("heading", { level: 1, name: "解約の分析" })).toBeVisible()
    // 期間は、ページの条件（期間の選択の下）に 1 回だけ示し、見出しでは繰り返さない。
    // 見出しの文は、絞り込みと集計の途中の時刻だけ。絞り込みがなく、集計の時刻より前に終わった期間では置かない
    await expect(page.locator("[data-slot=analysis-period-applied]")).toHaveText("2026/07/01〜2026/09/30")
    await expect(page.getByTestId("overview-applied")).toHaveCount(0)
    await expect(page.getByText("期間：2026/07/01〜2026/09/30")).toHaveCount(0)
    const v = await values(page, ["customer-churn-rate", "churned-customers", "churned-mrr", "mrr"])
    await expect(metricValue(page, "churned-customers")).toContainText(formatMetricValue(v["churned-customers"], { unit: "社" })!.text)
    await expect(metricValue(page, "customer-churn-rate")).toContainText(formatMetricValue(v["customer-churn-rate"], { style: "ratio", maximumFractionDigits: 1, minimumFractionDigits: 1 })!.text)
    // 前年同期と比べる（率は pt で示す）
    await expect(page.getByTestId("overview-comparison-customer-churn-rate")).toContainText("pt")
    // 時点の指標（MRR）は、同じ時点（比較期間の最終日）と比べる。比較の日が比較期間の最終日と同じ場合は、
    // 比較の条件（比較期間）で分かるため、指標ごとには「比較：…時点」を示さない（Comparison Report と同じ規則）
    await expect(page.locator("[data-slot=comparison-range]")).toContainText("2025/09/30")
    await expect(page.getByTestId("overview-comparison-mrr")).toBeVisible()
    await expect(page.getByTestId("overview-metric-mrr")).not.toContainText("比較：")
    // 明細の件数は、指標の「解約した企業」と同じ集計から求める
    await expect(page.getByTestId("overview-details")).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("overview-details-count")).toContainText(`顧客の明細 ${v["churned-customers"]}件`)
    await expect(page.getByTestId("overview-details-count")).toContainText("解約日の新しい順に 5件を表示")
    // 指標ごとの明細へのリンクは、指標の名前で区別できる
    await expect(page.getByRole("link", { name: /^解約率の\s*明細を見る/ })).toBeVisible()
    // 推移のグラフの読み方（指標の定義、線の種類）は、グラフの説明として支援技術に伝え、見える文にしない
    const chart = page.getByTestId("overview-trend-content-chart")
    await expect(chart).toHaveAccessibleName("解約率の推移")
    await expect(chart).toHaveAccessibleDescription(/解約/)
    await expectVisuallyHidden(page.locator(`[id="${(await chart.getAttribute("aria-describedby"))!.split(" ")[0]}"]`))
    // 週別の最初と最後の週は、期間の境界で切られる（07/01〜07/05、09/28〜09/30）。線の上で区別できないため、見える文で示す
    const partial = page.getByTestId("overview-trend").locator("[data-slot=trend-partial-note]")
    await expect(partial).toBeVisible()
    await expect(partial).toHaveText("期間の境界で切られた区間は、期間の一部だけの値です。")
    await expect(chart).toHaveAccessibleDescription(/期間の境界で切られた区間は、期間の一部だけの値です。$/)
  })

  test("while the summary is refetched for another comparison, MRR states the comparison date of the shown value", async ({ page }) => {
    await open(page)
    const mrr = page.getByTestId("overview-metric-mrr")
    const range = page.locator("[data-slot=comparison-range]")
    await expect(range).toContainText("2025/09/30")
    await expect(mrr).not.toContainText("比較：")
    // 主要な指標の取得を止めた間に、比較を変える：条件の下の比較期間は新しい期間になり、MRR は前の結果（2025/09/30 と比べた値）のまま。
    // 表示中の値の比較の日が、条件の下の比較期間の最終日と異なるため、比較の日を示す
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await page.locator("[data-slot=comparison-select]").getByRole("combobox").click()
    await page.getByRole("option", { name: "前四半期", exact: true }).click({ scroll: "none" })
    await expect(range).toContainText("2026/06/30")
    await expect(mrr).toContainText("比較：2025/09/30時点")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({})
    })
    // 表示中の値が、選んだ比較の結果になった：比較の日は条件の下の比較期間の最終日と同じため、示さない
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    await expect(mrr).not.toContainText("比較：")
  })

  test("keeps period, granularity, comparison, dimension, metric and view separate in the URL", async ({ page }) => {
    await open(page)
    await page.getByTestId("overview-dimension").click()
    await page.getByRole("option", { name: "地域" }).click({ scroll: "none" })
    await expect(page).toHaveURL(/dimension=region/)
    await page.getByTestId("overview-view").getByRole("radio", { name: "表" }).click()
    await expect(page).toHaveURL(/view=table/)
    await expect(page.getByTestId("overview-trend-content-table")).toBeVisible()
    await page.getByTestId("overview-metric").click()
    await page.getByRole("option", { name: "MRR" }).click({ scroll: "none" })
    await expect(page).toHaveURL(/metric=mrr/)
    await expect(page).toHaveURL(/period=last-quarter/)
    await expect(page).toHaveURL(/comparison=previous-year/)
    await expect(page.getByRole("heading", { level: 2, name: "MRRの推移" })).toBeVisible()
    // 期間のプリセットは、すぐに適用する
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "先月", exact: true }).click({ scroll: "none" })
    await expect(page).toHaveURL(/period=last-month/)
    await expect(page.locator("[data-slot=analysis-period-applied]")).toHaveText("2026/10/01〜2026/10/31")
    // 今日を含む期間は、値が集計の途中のため、集計の時刻を示す（組織のタイムゾーンで示す）
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "今月", exact: true }).click({ scroll: "none" })
    await expect(page).toHaveURL(/period=this-month/)
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("overview-applied")).toContainText("2026/11/25 10:00 時点の集計")
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "先月", exact: true }).click({ scroll: "none" })
    await expect(page).toHaveURL(/period=last-month/)
    await expect(page.getByTestId("overview-applied")).toHaveCount(0)
    // 再読み込みで同じ条件を復元する
    await page.reload()
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    await expect(page.locator("[data-slot=analysis-period-applied]")).toHaveText("2026/10/01〜2026/10/31")
    await expect(page.getByRole("heading", { level: 2, name: "MRRの推移" })).toBeVisible()
  })

  test("the breakdown selection filters the trend and details, not the key metrics or the breakdown itself", async ({ page }) => {
    await open(page)
    const before = await metricValue(page, "churned-customers").textContent()
    const bars = page.getByTestId("overview-breakdown-bars")
    // 区分を選べることと、選ぶと何が起きるかは、棒のボタンの表示と名前で示し、常時の説明の文を置かない（Issue #50）
    await expect(page.getByTestId("overview-breakdown")).not.toContainText("区分を選ぶと")
    await expect(bars.getByRole("button", { name: /^スタンダードで推移と明細を絞り込む/ })).toHaveAttribute("aria-pressed", "false")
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
    // 推移（表の表示）の値は、選んだプランで絞った系列の値
    await page.getByTestId("overview-view").getByRole("radio", { name: "表" }).click()
    const rows = page.getByTestId("overview-trend-content-table").locator("tbody tr")
    const first = await rows.first().getAttribute("data-row-key")
    const series = await page.evaluate(
      (key) =>
        window.__fdReference!.api.analytics.series(
          { userId: "usr_sato", workspaceId: "ws_hq" },
          { metric: "customer-churn-rate", buckets: [{ key: key!, from: "2026-07-01", to: "2026-07-05" }], filters: { regions: [], plans: ["standard"], terms: [], ownerIds: [] } }
        ),
      first
    )
    // 最初の週は、期間の境界で切られた区間（2026/07/01〜07/05）
    expect(first).toBe("2026-07-01")
    await expect(rows.first().locator("td").nth(1)).toHaveText(formatMetricValue(series.points[0].value, { style: "ratio", maximumFractionDigits: 1, minimumFractionDigits: 1 })?.text ?? "—データなし")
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
    await expect(page.getByTestId("drill-conditions")).toContainText("選んだ区分：プラン スタンダード")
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
    await expect(page.getByTestId("drill-conditions")).toContainText(/選んだ区分：地域 .+、/)
    // 「その他」の明細の件数は、含まれる地域の集合で集計した解約した企業の数
    const members = new URL(page.url().replace("#/", "")).searchParams.get("members")!.split(",")
    const v = await values(page, ["churned-customers"], range, { ...all, regions: members })
    await expect(page.getByTestId("drill-count")).toHaveText(`${v["churned-customers"]}件`)
  })

  test("A → B → A: delayed responses from earlier visits never replace the latest values", async ({ page }) => {
    await open(page, "", { recordReadyFailure: "overview-163" })
    const mrr = metricValue(page, "mrr")
    const before = await mrr.textContent()
    // 九州支店の期待値（保留を始める前に求める）
    const kyushu = await values(page, ["mrr"], { from: "2026-10-01", to: "2026-10-31" }, all, "ws_kyushu")
    // A（本社）の取得を保留したまま、B（九州支店）へ切り替え、本社のデータを変えてから A へ戻る
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "先月", exact: true }).click({ scroll: "none" })
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.workspaceId === "ws_hq").length)).toBeGreaterThan(0)
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    // 本社の保留した応答を先に解放しても、九州支店の画面には九州支店の値だけを示す
    await page.evaluate(() => window.__fdReference!.control.release({ workspaceId: "ws_hq" }))
    // 九州支店の要求は、文脈の取得の後に順に送られるため、届いたものから解放する
    await expect
      .poll(async () => {
        await page.evaluate(() => window.__fdReference!.control.release({ workspaceId: "ws_kyushu" }))
        return page.getByTestId("overview-summary").getAttribute("data-status")
      })
      .toBe("ready")
    await expect(mrr).toContainText(formatMetricValue(kyushu.mrr, { style: "currency", unit: "円" })!.text)
    // ほかの利用者が、本社の MRR の大きい顧客を削除する（契約も消える）
    const removed = await page.evaluate(async () => {
      const b = window.__fdReference!
      const rows = await b.api.analytics.details({ userId: "usr_sato", workspaceId: "ws_hq" }, { metric: "mrr", range: { from: "2026-10-31", to: "2026-10-31" }, sort: { key: "amount", desc: true }, page: { index: 0, size: 1 } })
      b.control.deleteCustomer(rows.rows[0].customerId)
      return rows.rows[0].customerId
    })
    expect(removed).toMatch(/^cus_/)
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_hq")
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_hq")
    // 古い応答（データを変える前の値）を、新しい応答より後に解放する
    const held = await page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.workspaceId === "ws_hq").map((h) => h.seq))
    await page.evaluate(async (seqs) => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      for (const seq of [...seqs].reverse()) await c.release({ seq })
      await c.release({})
    }, held)
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    const latest = await values(page, ["mrr"], { from: "2026-10-01", to: "2026-10-31" })
    await expect(mrr).toContainText(formatMetricValue(latest.mrr, { style: "currency", unit: "円" })!.text)
    await expect(mrr).not.toHaveText(before!)
  })

  test("the verification controls are opened only after the regions the test does not hold have loaded", async ({ page }) => {
    await open(page)
    // 上の A → B → A と同じ時点：主要な指標の取得を保留し、期間を変える。ここでは明細の取得も保留する（応答は自然には届かない）
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("analytics.values")
      c.hold("analytics.details")
    })
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "先月", exact: true }).click({ scroll: "none" })
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.kind === "analytics.details").length)).toBeGreaterThan(0)
    // 明細の読み込み中は押さない
    await expect(openVerify(page, { timeout: 1000 })).rejects.toThrow(/overview-details/)
    await expect(page.getByTestId("reference-verify")).not.toHaveAttribute("open", "")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.details")
      await c.release({ kind: "analytics.details" })
    })
    const panel = await openVerify(page)
    await expect(panel.getByTestId("reference-verify-workspace")).toBeVisible()
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({ kind: "analytics.values" })
    })
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
  })

  test("independent regions fail independently; the retry fetches again", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("analytics.breakdown", "unavailable"))
    // 失敗を起こしてから、取得し直す（期間を変える）
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "先月", exact: true }).click({ scroll: "none" })
    await expect(page.getByTestId("overview-breakdown")).toHaveAttribute("data-status", "error")
    await expect(page.getByTestId("overview-breakdown")).toContainText("分析のサービスが応答していません")
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    await page.getByTestId("overview-breakdown").getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("overview-breakdown")).toHaveAttribute("data-status", "ready")
  })

  test("permissions: hidden rows are counted for a viewer, and without customer access there are no details or drill links", async ({ page }) => {
    await open(page, "", { recordReadyFailure: "overview-224" })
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
    // 権限の制限は、取得の失敗（赤）として示さない
    await expect(page.getByTestId("overview-details").locator("[data-slot=data-region-error]")).toHaveAttribute("data-variant", "warning")
    await expect(page.getByTestId("overview-summary").getByRole("link", { name: /明細を見る/ })).toHaveCount(0)
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    // 分析の閲覧の権限も失うと、画面を表示しない
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_viewer", ["customers.view"]))
    await expect(page.getByTestId("analytics-forbidden")).toBeVisible()
    await expect(page.getByTestId("overview-summary")).toHaveCount(0)
  })

  test("conditions removed from the URL are announced, not silently widened; the comparison basis stays in the URL", async ({ page }) => {
    await open(page, "?route=analytics.overview&period=last-month&comparison=previous-month&basis=elapsed-days&ownerIds=usr_ghost")
    await expect(page.getByTestId("analytics-notice")).toContainText("この組織のデータにない条件（担当者）を外しました。")
    // 外した値は URL にも残さない（共有した URL、組織の切り替えで、もう一度適用しない）
    await expect(page).not.toHaveURL(/ownerIds=/)
    await expect(page.getByTestId("analytics-conditions")).toContainText("同じ経過日数")
    // 条件を変えても、比較の方式を URL から落とさない
    await page.getByTestId("overview-dimension").click()
    await page.getByRole("option", { name: "地域" }).click({ scroll: "none" })
    // 条件を変えたことを先に確かめる（basis は選ぶ前から URL にあるため、それだけでは選んだかどうかを区別できない）
    await expect(page).toHaveURL(/dimension=region/)
    await expect(page).toHaveURL(/basis=elapsed-days/)
    await expect(page.getByTestId("analytics-conditions")).toContainText("同じ経過日数")
  })

  test("an in-progress period explains once why changes are not shown, and the out-of-range period is called out", async ({ page }) => {
    await open(page, "?route=analytics.overview&period=this-month&comparison=previous-month")
    // 理由は、比較の選択の下に 1 回だけ示す。表示中の結果が選んだ比較の結果である間は、主要な指標の注記で繰り返さない（Issue #50）
    const conditionsUnfair = page.getByTestId("analytics-conditions").locator("[data-slot=comparison-unfair]")
    await expect(conditionsUnfair).toHaveText("増減は示しません（今日は集計の途中）")
    expect(await lineCount(conditionsUnfair)).toBe(1)
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("overview-unfair")).toHaveCount(0)
    // 指標ごとには理由を繰り返さない
    await expect(page.getByTestId("overview-comparison-churned-customers")).toContainText("比較できません（前月")
    await expect(page.getByTestId("overview-comparison-mrr")).toContainText("比較できません（前月")
    await expect(page.getByTestId("overview-comparison-churned-customers")).not.toContainText("%")
    await expect(page.getByTestId("overview-summary")).not.toContainText("渡す")
    // 主要な指標の取得を止めた間に、確定した月（先月）へ変える：選択の下の比較は公平で、理由がない。
    // 表示中の結果（今月、集計の途中）の理由を、更新中の表示に添える（画面から表示中の結果の理由がなくならない）。
    // 注記の行を足さない：主要な指標の内容の位置は動かない（状態は配置を変えずに示す）
    const summary = page.getByTestId("overview-summary")
    const offset = await contentOffset(summary)
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await page.locator("[data-slot=analysis-period-select]").click()
    await page.getByRole("option", { name: "先月", exact: true }).click({ scroll: "none" })
    await expect(conditionsUnfair).toHaveCount(0)
    // 選択を変えた時点の位置（選択の下の理由は、この時点でなくなる）。再取得の間と、結果が届いた後は、ここから動かない
    await expect(summary).toHaveAttribute("data-status", "refreshing")
    const started = await contentFromHeading(summary)
    await waitForStaleLine(summary)
    await expect(staleText(summary)).toHaveText("表示中：2026/11/01〜2026/11/25 ・ 絞り込みなし ・ 増減は示しません（今日は集計の途中）")
    await expect(page.getByTestId("overview-unfair")).toHaveCount(0)
    // 更新中の表示は、どの幅でも見出しの右の 1 行に収まる（表示中の結果の条件は、「更新中」の Popover と読み上げで示す。item 45）。狭い画面でも位置を確かめる
    expectSamePosition(await contentOffset(summary), offset, "the key metrics under their heading")
    expectSamePosition(await contentFromHeading(summary), started, "the key metrics while the stale line is shown")
    await expect(page.getByTestId("overview-summary").locator("[data-slot=comparison-value]")).toHaveCount(0)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({})
    })
    // 確定した月どうしは公平に比べられる：注記を示さない
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("overview-unfair")).toHaveCount(0)
    // 結果が届いても、見出しと内容の位置は戻らない（行を足して、消す動きがない）
    expectSamePosition(await contentOffset(summary), offset, "the key metrics under their heading after the result")
    expectSamePosition(await contentFromHeading(summary), started, "the key metrics when the result arrives")
    await open(page, "?route=analytics.overview&from=2022-12-01&to=2023-01-31&comparison=none")
    await expect(page.getByTestId("overview-out-of-range")).toBeVisible()
    await expect(metricValue(page, "churned-customers")).toContainText("データなし")
  })

  for (const locale of ["ja", "en"] as const) {
    test(`a refetch from a result compared with a custom period of another length: the stale line gives the short reason and nothing below moves at 1440, 1280 and phone widths (${locale})`, async ({ page, isMobile }) => {
      const en = locale === "en"
      // 先月（31 日間）を、期間を指定した 9/1〜9/30（30 日間）と比べる：日数が異なるため、期間の合計と率は比べない（独立したレビューの M1、unfairCustom）。
      // 今月（集計の途中）と 9/1〜9/30 を比べた新しい結果は、領域の注記に自身の行を持つ。結果が届いた後の位置は、
      // その条件を直接開いた場合の位置と比べる（更新中の表示が出ている間は、条件を変えた時点の位置と比べる）
      const summary = page.getByTestId("overview-summary")
      // 広い画面（1440px と 1280px）と、狭い画面（mobile の Project の幅。390px 前後）で確かめる
      for (const width of isMobile ? [page.viewportSize()!.width] : [1440, 1280]) {
        if (!isMobile) await page.setViewportSize({ width, height: 900 })
        const result = await directPosition(page, summary, `/${en ? "?locale=en" : ""}#/pages-analysis-overview?route=analytics.overview&period=this-month&comparison=custom&compareFrom=2026-09-01&compareTo=2026-09-30`)
        await page.goto("about:blank")
        await page.goto(`/${en ? "?locale=en" : ""}#/pages-analysis-overview?route=analytics.overview&period=last-month&comparison=custom&compareFrom=2026-09-01&compareTo=2026-09-30`)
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
            ? "Showing: 10/01/2026 – 10/31/2026 · No filters · No change shown for totals and rates (different lengths)"
            : "表示中：2026/10/01〜2026/10/31 ・ 絞り込みなし ・ 期間の合計と率の増減は示しません（日数が異なる）",
          `the key metrics at ${width}px`,
          result
        )
      }
    })
  }

  // 推移のグラフの説明（支援技術に伝える文）：指標の定義の文と線の読み方の文の間に、英語では空白を入れる。以前は
  // "….The period containing today is still being aggregated …" とつながっていた（analytics-parts.tsx の TrendChart）
  test("English: the trend chart description separates its sentences with a space", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/pages-analysis-overview?route=analytics.overview&period=this-month&comparison=previous-month")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    const chart = page.getByTestId("overview-trend-content-chart")
    await expect(chart).toHaveAccessibleDescription(/\. The period containing today is still being aggregated \(dashed line and hollow point\)\./)
    const description = await chart.evaluate((el) => document.getElementById(el.getAttribute("aria-describedby")!.split(" ")[0])!.textContent!)
    expect(description, "two sentences are joined without a space").not.toMatch(/[a-z)][.!?][A-Z]/)
  })

  test("English: the unfair reason is stated once, and the breakdown chip has English names", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/pages-analysis-overview?route=analytics.overview&period=this-month&comparison=previous-month")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    // 理由は比較の選択の下に 1 回だけ。主要な指標の注記で繰り返さない
    await expect(page.getByTestId("analytics-conditions").locator("[data-slot=comparison-unfair]")).toHaveCount(1)
    await expect(page.getByTestId("overview-unfair")).toHaveCount(0)
    // 内訳の選択の Chip：まとまりの名前と解除のボタンの名前は英語（日本語の既定の名前を使わない）
    await page.getByTestId("overview-breakdown-bars").getByRole("button", { name: /^Filter trend and details to Standard/ }).click()
    const chips = page.getByTestId("overview-breakdown").getByRole("group", { name: "Applied filters" })
    await expect(chips.getByRole("button", { name: /^Remove .+: Standard filter$/ })).toBeVisible()
    // Chip の文字の区切りは、英語では ": "（全角のコロン「：」を使わない）
    await expect(chips.getByRole("button", { name: /^Remove .+: Standard filter$/ })).toHaveText(/^[^：]+: Standard$/)
    await expect(page.getByTestId("overview-breakdown").getByRole("group", { name: "適用中の条件" })).toHaveCount(0)
    // 指標の選択は 1 行に収める（"Customer churn / rate" と折り返さない）。幅は最も長い選択肢に合わせる
    const metricValue = page.getByTestId("overview-metric").locator("[data-slot=select-value]")
    if ((await metricValue.innerText()) !== "Customer churn rate") {
      await page.getByTestId("overview-metric").click()
      await page.getByRole("option", { name: "Customer churn rate", exact: true }).click({ scroll: "none" })
    }
    await expect(metricValue).toHaveText("Customer churn rate")
    for (const width of [1440, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      expect(await lineCount(metricValue), `${width}px`).toBe(1)
    }
  })

  test("English: the breakdown detail separates the comparison value and the base with \" · \", not the Japanese middle dot", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/pages-analysis-overview?route=analytics.overview&metric=customer-churn-rate")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("overview-breakdown")).toHaveAttribute("data-status", "ready")
    // v0.1.1 は "Same period last year 2.0% ・ Base 50"（日本語の「・」。独立レビュー S1）
    const detail = page.getByTestId("overview-breakdown-bars").locator("li [id$=-detail]").first()
    await expect(detail).toHaveText(/^.+ \d.* · Base \d.*$/)
    await expect(page.getByTestId("overview-breakdown-bars")).not.toContainText("・")
  })

  test("the legend marks the in-progress interval with the same dotted pattern as its line, not as a solid bar (N2)", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/#/pages-analysis-overview?route=analytics.overview&period=this-month&comparison=previous-month")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    const item = page.locator("[data-slot=chart-legend] li").filter({ hasText: "集計の途中の区間" })
    await expect(item).toBeVisible()
    // グラフの点線（集計の途中の区間）の間隔
    const line = page.locator('path.recharts-line-curve[stroke="var(--color-partialLine)"]')
    await expect(line).toHaveAttribute("stroke-dasharray", "2 3")
    // 凡例の印は、同じ間隔の線（CSS の破線の枠は、幅 12px では実線と同じに見えた）
    await expect(item.locator("[data-slot=chart-indicator] line")).toHaveAttribute("stroke-dasharray", "2 3")
    expect((await item.locator("[data-slot=chart-indicator]").boundingBox())!.width).toBeGreaterThanOrEqual(16)
    // 現在の期間の線の印は、実線のまま（破線の印にしない）
    await expect(page.locator("[data-slot=chart-legend] li").filter({ hasText: "現在の期間" }).locator("[data-slot=chart-indicator]")).toHaveAttribute("data-kind", "line")
  })

  test("keyboard: the breakdown selection works with Space; removing it returns focus to the row; scroll is restored after drilling down", async ({ page }) => {
    await open(page, "", { recordReadyFailure: "overview-277" })
    const bar = page.getByTestId("overview-breakdown-bars").getByRole("button", { name: /^スタンダードで推移と明細を絞り込む/ })
    await bar.focus()
    await page.keyboard.press("Space")
    await expect(bar).toHaveAttribute("aria-pressed", "true")
    await page.getByTestId("overview-breakdown").getByRole("button", { name: /解除/ }).first().click()
    await expect(bar).toHaveAttribute("aria-pressed", "false")
    await expect(bar).toBeFocused()
    // 明細へ進み、戻ると、スクロールの位置を戻す
    const link = page.getByTestId("overview-details-all")
    await link.scrollIntoViewIfNeeded()
    const y = await page.evaluate(() => window.scrollY)
    expect(y).toBeGreaterThan(200)
    await link.click()
    await expect(page.getByTestId("drill-down-detail")).toBeVisible()
    await page.goBack()
    await expect(link).toBeFocused()
    // 先頭に戻さず、押したリンクが表示領域の中に見える位置に戻す（グラフの高さが後から決まるため、数 px の差は許す）
    await expect(link).toBeInViewport()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200)
  })

  test("while permissions are being re-checked, values are hidden without claiming a missing permission; a failed re-check offers to retry", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("overview-details")).toHaveAttribute("data-status", "ready")
    await page.evaluate(() => window.__fdReference!.control.hold("access.get"))
    // 関係のない権限の変更（認可の版が進む）
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_viewer", ["analytics.view", "customers.view"]))
    await expect(page.getByTestId("overview-details")).toHaveAttribute("data-status", "loading")
    await expect(page.getByTestId("overview-details")).not.toContainText("権限がありません")
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "loading")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("access.get")
      await c.release({ kind: "access.get" })
    })
    await expect(page.getByTestId("overview-details")).toHaveAttribute("data-status", "ready")
    // 再確認の応答が届かない（サービスの障害）
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failNext("access.get", "unavailable")
      c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
    })
    await expect(page.getByTestId("analytics-access-stale")).toBeVisible()
    // 読み込み中ではなく、確認できていないことを示す（値は表示しない）。理由は、領域の代わりに 1 か所だけ示す
    await expect(page.getByTestId("analytics-access-stale")).toContainText("確認できるまで、集計の値と明細を表示しません。")
    await expect(page.locator("main [role=alert]")).toHaveCount(1)
    await expect(page.locator("main [data-slot=analysis-region]")).toHaveCount(0)
    await expect(page.locator("main [data-slot=metric]")).toHaveCount(0)
    await page.getByTestId("analytics-access-stale").getByRole("button", { name: "権限を再確認" }).click()
    await expect(page.getByTestId("analytics-access-stale")).toHaveCount(0)
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
  })

  test("the entry of the page shows a restriction as a warning; unverified permissions hide the selected owner's name", async ({ page }) => {
    await open(page, "?route=analytics.overview&dimension=owner")
    await expect(page.getByTestId("overview-breakdown")).toHaveAttribute("data-status", "ready")
    await page.getByTestId("overview-breakdown-bars").getByRole("button").first().click()
    const note = page.getByTestId("overview-trend").locator("[data-slot=analysis-scope-note]")
    await expect(note).toContainText("担当者：")
    const owner = /担当者：(.+?)（内訳で選択）/.exec((await note.textContent())!)![1]
    await expect(page.locator("main")).toContainText(owner)
    // 権限の再確認に失敗した（stale）：選んだ区分の名前（氏名）を示さない
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failNext("access.get", "unavailable")
      c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
    })
    await expect(page.getByTestId("analytics-access-stale")).toBeVisible()
    await expect(note).toHaveCount(0)
    await expect(page.locator("main")).not.toContainText(owner)
    // 画面の入口（集計の文脈）の取得が権限の不足で失敗した場合は、赤ではなく注意として示す
    await page.evaluate(() => window.__fdReference!.control.hold("access.get"))
    await page.getByTestId("analytics-access-stale").getByRole("button", { name: "権限を再確認" }).click()
    await expect(page.getByTestId("analytics-access-stale")).toHaveCount(0)
    // stale の表示は再確認が始まった時点で消える。現在の画面の取得が終わってから、
    // 次の組織だけに analytics.context の失敗を指定し、検証パネルを操作する。
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "loading")
    await page.evaluate(async () => {
      const control = window.__fdReference!.control
      control.unhold("access.get")
      await control.release({ kind: "access.get" })
    })
    await test.step("the current overview has recovered", async () => {
      for (const region of ["summary", "trend", "breakdown", "details"]) {
        await expect(page.getByTestId(`overview-${region}`)).toHaveAttribute("data-status", "ready")
      }
    })
    await page.evaluate(() => window.__fdReference!.control.failAlways("analytics.context", "forbidden"))
    const panel = await test.step("open the verification panel", async () => {
      const result = await openVerify(page)
      await expect(result).toHaveAttribute("open", "")
      return result
    })
    const workspace = panel.getByTestId("reference-verify-workspace")
    await test.step("the workspace selector is available", async () => {
      await expect(workspace).toBeVisible()
      await expect(workspace).toBeEnabled()
      await expect(workspace).toHaveValue("ws_hq")
    })
    await test.step("switch the workspace through its change event", async () => {
      await workspace.evaluate((select) => {
        select.addEventListener("change", (event) => {
          document.documentElement.dataset.analyticsWorkspaceChange = (event.target as HTMLSelectElement).value
        }, { once: true })
      })
      await workspace.selectOption("ws_kyushu")
      await expect(page.locator("html")).toHaveAttribute("data-analytics-workspace-change", "ws_kyushu")
      await expect(workspace).toHaveValue("ws_kyushu")
      await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    })
    await test.step("the destination shows the permission warning", async () => {
      await expect(page.getByTestId("analytics-base-error")).toBeVisible()
      await expect(page.getByTestId("analytics-base-error")).toHaveAttribute("data-variant", "warning")
      await expect(page.getByTestId("analytics-base-error").getByRole("button", { name: "再試行" })).toHaveCount(0)
    })
  })

  // 初期表示の計算量を、時間ではなく回数で検品する（回数は CI の host の速さに依存しない。intl-calls.ts を参照）。
  // summary が ready になるまでの、Intl.DateTimeFormat を作った回数と formatToParts を呼んだ回数
  // （dev server、StrictMode。2026-12-10 の計測。現在の回数は desktop、mobile、webkit、webkit-mobile と、TZ=UTC の desktop と webkit で同じ。
  // 修正の一部を戻した場合の回数は desktop で計測）：
  //   - 現在：85 個、1,629 回
  //   - 集計単位の候補（availableGranularities）を描画のたびに区間を作って数え直していた時：4,650 個、35,895 回
  //   - 候補の結果を覚えない場合：85 個、2,475 回。区間を作って数える場合：191 個、4,971 回。
  //     タイムゾーンの検査の結果を覚えない場合：271 個、1,629 回
  // 上限は、現在の回数より大きく、上の 4 つの場合のどれもが超える値にした。
  // 上限を超えた場合は、上限を上げる前に、描画のたびに日付の計算をし直す処理が加わっていないかを確かめる。
  test("the initial load is counted, not timed: Intl.DateTimeFormat objects and formatToParts calls until ready", async ({ page }) => {
    await countIntlCalls(page, "[data-testid=overview-summary]")
    await open(page)
    const calls = await intlCallsAtReady(page)
    test.info().annotations.push({ type: "intl-calls", description: JSON.stringify(calls) })
    expect(calls, "summary が ready になった時点の回数を記録できていない").not.toBeNull()
    expect.soft(calls!.dateTimeFormats, "Intl.DateTimeFormat を作った回数").toBeLessThanOrEqual(150)
    expect.soft(calls!.formatToParts, "formatToParts を呼んだ回数").toBeLessThanOrEqual(2_000)
  })
})

// item 60 のフォローアップ（PR #137 の独立したレビューの 3）：Reference Application の分析の画面（Analysis Overview、Comparison Report、
// Drill-down Detail が共有する AnalyticsGate）の、集計の文脈（analytics.context の後に analytics.breakdown を 2 回）の取得。
// 修正の前は、取得の条件に模擬の時計の現在の時刻を含めていた。Reference Application の時計は 250ms ごとに実時間に合わせて進むため、
// そのたびに取得中の要求を取り消して取得し直した（何もしていない画面でも要求が続き、応答か描画が遅い環境では読み込み中の表示のまま止まった）。
// 修正の後は、Strategic Dashboard と同じく、組織の日付が変わったときと、業務データが変わったときだけ取得し直す。
test.describe("Reference Application: the analysis context of the analytics screens", { tag: "@webkit" }, () => {
  const screens = [
    { name: "Analysis Overview", route: "analytics.overview", id: "analysis-overview" },
    { name: "Comparison Report", route: "analytics.comparison", id: "comparison-report" },
    { name: "Drill-down Detail", route: "analytics.drill-down&metric=churned-customers&from=2026-07-01&to=2026-09-30", id: "drill-down-detail" },
  ] as const
  // 模擬の時計を、検品が advance で進めるときだけ進める（Date.now を止め、時計が実時間に合わせて進まないようにする。pages-app-flows.spec.ts と同じ）
  const stopRealTime = (page: Page) => page.clock.setFixedTime(new Date("2026-11-25T10:00:00+09:00"))
  const openApp = async (page: Page, route: string, beforeSignIn?: () => Promise<unknown>, search = "") => {
    await page.goto(`/${search}#/reference-app?route=${route}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await beforeSignIn?.()
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato" as never))
  }
  const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  /** 模擬の時計を、同じ日の中で 250ms ずつ count 回進める（Reference Application の時計が実時間に合わせて進む間隔と同じ）。進めるたびに描画を待つ */
  const tick = async (page: Page, count: number) => {
    for (let i = 0; i < count; i++) {
      await page.evaluate(() => window.__fdReference!.clock.advance(250))
      await frames(page)
    }
  }
  const contextRequests = (page: Page) =>
    page.evaluate(() => window.__fdReference!.control.requests().filter((r) => r.kind === "analytics.context" || r.kind === "analytics.breakdown").map((r) => `${r.kind}${r.aborted ? ":aborted" : ""}`))

  for (const s of screens)
    test(`${s.name}: while the page is idle, the clock moving within the day sends no request for the analysis context`, async ({ page }) => {
      await stopRealTime(page)
      await openApp(page, s.route)
      await expect(page.getByTestId(s.id)).toBeVisible()
      await page.evaluate(() => window.__fdReference!.control.clearRequests())
      // 2 秒分（8 回）。修正の前は、進めるたびに文脈を取得し直した
      await tick(page, 8)
      expect(await contextRequests(page)).toEqual([])
      await expect(page.getByTestId(s.id)).toBeVisible()
    })

  test("Analysis Overview: the clock moving during the first load does not cancel it: one request for the analysis context loads the page", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, "analytics.overview", () => page.evaluate(() => window.__fdReference!.control.hold("analytics.context")))
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().map((h) => h.kind))).toEqual(["analytics.context"])
    await expect(page.getByTestId("analytics-pending")).toBeVisible()
    await tick(page, 4)
    // 修正の前は、進めるたびに保留中の要求を取り消し、新しい要求を送った
    expect(await contextRequests(page)).toEqual(["analytics.context"])
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.context")
      await c.release({ kind: "analytics.context" })
    })
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    // 文脈の要求は 1 回だけ（読み込んだ後の内訳の要求には、Analysis Overview の内訳の領域の取得も含まれるため、文脈の要求だけを数える）
    expect((await contextRequests(page)).filter((r) => r.startsWith("analytics.context"))).toEqual(["analytics.context"])
  })

  // 応答の遅い環境：文脈と内訳の応答をそれぞれ 300ms にする（1 回の取得は 600ms で、時計が進む間隔 250ms より長い）。時計は実時間に合わせて進める。
  // 修正の前は、取得を終える前に時計が進んで取り消され、読み込み中の表示のまま止まった（レビューでは 15 秒の間、表示されなかった）
  for (const s of screens)
    test(`${s.name}: with 300 ms responses, the first load completes with one request for the analysis context`, async ({ page }) => {
      await openApp(page, s.route, () =>
        page.evaluate(() => {
          const latency = window.__fdReference!.control.latency
          latency["analytics.context"] = 300
          latency["analytics.breakdown"] = 300
        })
      )
      await expect(page.getByTestId(s.id)).toBeVisible({ timeout: 10_000 })
      expect((await contextRequests(page)).filter((r) => r.startsWith("analytics.context"))).toEqual(["analytics.context"])
    })

  // ほかの場所での業務データの変更は、時計の変化と関係なく、表示に届く（業務データの変更の知らせで、文脈と各領域を取得し直す）。
  // 時計は実時間に合わせて進める（Reference Application の通常の状態）
  test("Analysis Overview: a customer deleted elsewhere changes the shown MRR, with one new request for the analysis context", async ({ page }) => {
    await openApp(page, "analytics.overview&period=last-month&comparison=previous-month")
    const summary = page.getByTestId("overview-summary")
    await expect(summary).toHaveAttribute("data-status", "ready", { timeout: 10_000 })
    const october = { from: "2026-10-01", to: "2026-10-31" }
    const mrr = metricValue(page, "mrr")
    const before = await values(page, ["mrr"], october)
    await expect(mrr).toContainText(formatMetricValue(before.mrr, { style: "currency", unit: "円" })!.text)
    await page.evaluate(() => window.__fdReference!.control.clearRequests())
    // ほかの利用者が、本社の MRR の大きい顧客を削除する（契約も消える）
    await page.evaluate(async () => {
      const b = window.__fdReference!
      const rows = await b.api.analytics.details({ userId: "usr_sato", workspaceId: "ws_hq" }, { metric: "mrr", range: { from: "2026-10-31", to: "2026-10-31" }, sort: { key: "amount", desc: true }, page: { index: 0, size: 1 } })
      b.control.deleteCustomer(rows.rows[0].customerId)
    })
    const after = await values(page, ["mrr"], october)
    expect(after.mrr).not.toBe(before.mrr)
    await expect(mrr).toContainText(formatMetricValue(after.mrr, { style: "currency", unit: "円" })!.text, { timeout: 10_000 })
    await expect(summary).toHaveAttribute("data-status", "ready")
    expect((await contextRequests(page)).filter((r) => r.startsWith("analytics.context"))).toEqual(["analytics.context"])
  })

  // ---------------------------------------------------------------- item 60 のフォローアップの 2（PR #138 の独立したレビューの M1、L1、L2）
  // 組織の日付が変わったとき（L1）、ほかのセッションが組織のタイムゾーンを変えたとき（L2）、取得し直しに失敗したとき（M1）

  /** すべての要求の応答が届くまで待つ */
  const settle = (page: Page) => expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests().every((r) => r.settled)), { timeout: 10_000 }).toBe(true)
  const contextOnly = async (page: Page) => (await contextRequests(page)).filter((r) => r.startsWith("analytics.context"))
  /**
   * 模擬の時計を at（時刻）まで進める。セッション（8 時間）が切れないよう、先に 6.5 時間進めて、同じ利用者でログインし直す
   * （セッションを新しくする）。日本時間 10:00 に始めた場合、6.5 時間後は同じ日の 16:30 である
   */
  const advanceLate = async (page: Page, at: string, id: string) => {
    await page.evaluate(() => {
      const b = window.__fdReference!
      b.clock.advance(6.5 * 3_600_000)
      b.control.signInAs("usr_sato" as never)
    })
    await expect(page.getByTestId(id)).toBeVisible()
    await settle(page)
    await page.evaluate((t) => window.__fdReference!.clock.advanceTo(t), Date.parse(at))
    await settle(page)
    await expect(page.getByTestId(id)).toBeVisible()
  }
  const appliedPeriod = (page: Page) => page.locator("main [data-slot=analysis-period-applied]")
  const h1Box = (page: Page) => page.locator("main h1").evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y } })

  // L1：時計を止め、日本時間 23:59:59 から 0 時を越える。0 時の前の 1 秒は要求せず、0 時を越えた後に 1 回だけ要求して、11/26 の期間を示す。
  // 日付を求めない実装（取得し直さない）と、日付を UTC で求める実装（日本時間の 0 時は UTC の 15 時で、日付が変わらない）では失敗する
  test("Analysis Overview: when the workspace day changes, one request for the analysis context moves the page to the new day", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, "analytics.overview&period=this-month&comparison=previous-month")
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/25（途中の期間）")
    await advanceLate(page, "2026-11-25T23:59:59+09:00", "analysis-overview")
    await page.evaluate(() => window.__fdReference!.control.clearRequests())
    await tick(page, 2)
    expect(await contextRequests(page)).toEqual([])
    await page.evaluate(() => window.__fdReference!.clock.advance(1_000))
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/26（途中の期間）")
    await settle(page)
    expect(await contextOnly(page)).toEqual(["analytics.context"])
    await page.evaluate(() => window.__fdReference!.control.clearRequests())
    await tick(page, 4)
    await settle(page)
    expect(await contextRequests(page)).toEqual([])
  })

  // M1：業務データの変更の後の、文脈の取得し直しに失敗した。前の値を残さず、最初の取得の失敗と同じ表示（見出し、DataRegionError、再試行）にする。
  // 見出しは同じ位置に置き、内容の中にあったフォーカスは見出しへ移す。再試行は URL の条件を保ち、変更の後の値を示す。
  // 修正の前は、要求を送り直さず、知らせも再試行もないまま、変更の前の値を示し続けた
  test("Analysis Overview: when fetching the analysis context again after a data change fails, the page shows the failure with a retry, keeps the heading in place and moves focus from the removed content to it", async ({ page }) => {
    await openApp(page, "analytics.overview&period=last-month&comparison=previous-month")
    const summary = page.getByTestId("overview-summary")
    await expect(summary).toHaveAttribute("data-status", "ready", { timeout: 10_000 })
    const october = { from: "2026-10-01", to: "2026-10-31" }
    const before = await values(page, ["mrr"], october)
    await expect(metricValue(page, "mrr")).toContainText(formatMetricValue(before.mrr, { style: "currency", unit: "円" })!.text)
    const heading = await h1Box(page)
    // 内容の中の操作（指標の選択）にフォーカスを置く
    const inside = page.getByTestId("overview-metric")
    await inside.focus()
    await expect(inside).toBeFocused()
    await page.evaluate(async () => {
      const b = window.__fdReference!
      const rows = await b.api.analytics.details({ userId: "usr_sato", workspaceId: "ws_hq" }, { metric: "mrr", range: { from: "2026-10-31", to: "2026-10-31" }, sort: { key: "amount", desc: true }, page: { index: 0, size: 1 } })
      b.control.failNext("analytics.context", "network-before")
      b.control.deleteCustomer(rows.rows[0].customerId)
    })
    const failure = page.getByTestId("analytics-base-error")
    await expect(failure).toBeVisible({ timeout: 10_000 })
    await expect(failure).toHaveAttribute("role", "alert")
    await expect(failure).toContainText("集計の条件を取得できませんでした")
    await expect(page.getByTestId("analysis-overview")).toHaveCount(0)
    await expect(page.locator("main h1")).toHaveText("解約の分析")
    await expect(page.locator("main h1")).toBeFocused()
    expect(await h1Box(page)).toEqual(heading)
    const after = await values(page, ["mrr"], october)
    expect(after.mrr).not.toBe(before.mrr)
    await failure.getByRole("button", { name: "再試行" }).click()
    await expect(summary).toHaveAttribute("data-status", "ready", { timeout: 10_000 })
    await expect(metricValue(page, "mrr")).toContainText(formatMetricValue(after.mrr, { style: "currency", unit: "円" })!.text)
    expect(page.url()).toContain("period=last-month")
    expect(page.url()).toContain("comparison=previous-month")
  })

  // M1：0 時の文脈の取得し直しに失敗した。前の日の値を残さず、失敗の表示にする。フォーカスが内容の外（Header の Sidebar のボタン）にある場合は動かさない。
  // 再試行で新しい日の期間を示す。修正の前は、11/25 の表示のまま、知らせも再試行もなかった
  test("Analysis Overview: when the request for the analysis context at midnight fails, the page shows the failure with a retry and leaves focus outside the content alone", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, "analytics.overview&period=this-month&comparison=previous-month")
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await advanceLate(page, "2026-11-25T23:59:59+09:00", "analysis-overview")
    const outside = page.getByTestId("app-sidebar-trigger")
    await outside.focus()
    await expect(outside).toBeFocused()
    await page.evaluate(() => {
      const b = window.__fdReference!
      b.control.failNext("analytics.context", "network-before")
      b.clock.advance(1_500)
    })
    const failure = page.getByTestId("analytics-base-error")
    await expect(failure).toBeVisible({ timeout: 10_000 })
    await expect(failure).toHaveAttribute("role", "alert")
    await expect(page.getByTestId("analysis-overview")).toHaveCount(0)
    await expect(outside).toBeFocused()
    await failure.getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("analysis-overview")).toBeVisible({ timeout: 10_000 })
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/26（途中の期間）")
  })

  // L2：ほかのセッションが、組織のタイムゾーンを東京からホノルルに変えた（日本時間 11/25 10:00 は、ホノルルの 11/24 15:00）。
  // 画面は業務データの変更の知らせで文脈を取得し直して 11/24 を示し、ホノルルの 0 時（日本時間 19:00）に、文脈を 1 回だけ取得し直して 11/25 を示す。
  // 修正の前は、日付を認可の情報の古いタイムゾーン（東京）で求めたため、ホノルルの 0 時に取得し直さず、11/24 のままだった
  test("Analysis Overview: after another session changes the workspace time zone, the page follows the day of the new time zone", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, "analytics.overview&period=this-month&comparison=previous-month")
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/25（途中の期間）")
    expect(
      await page.evaluate(async () => {
        const b = window.__fdReference!
        const scope = { userId: "usr_sato", workspaceId: "ws_hq" } as never
        const org = await b.api.settings.getOrganization(scope)
        const r = await b.api.settings.updateOrganization(scope, { expectedVersion: org.version, values: { ...org.basics, timeZone: "Pacific/Honolulu" } }, { operationId: "op_item60_followup_tz" as never })
        return r.outcome
      })
    ).toBe("succeeded")
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/24（途中の期間）")
    await advanceLate(page, "2026-11-25T18:59:59+09:00", "analysis-overview")
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/24（途中の期間）")
    await page.evaluate(() => window.__fdReference!.control.clearRequests())
    await page.evaluate(() => window.__fdReference!.clock.advance(1_500))
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/25（途中の期間）")
    await settle(page)
    expect(await contextOnly(page)).toEqual(["analytics.context"])
  })

  // ---------------------------------------------------------------- PR #139 の独立したレビューの M1、M2、L1、L2
  const OVERVIEW = "analytics.overview&period=this-month&comparison=previous-month"
  const DRILL = "analytics.drill-down&metric=churned-customers&from=2026-07-01&to=2026-09-30"
  const boxOf = (locator: Locator) => locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })
  /** 業務データの変更の知らせ（目標の変更）を送る。fail は、その後の文脈の取得を 1 回失敗させる */
  const changeData = (page: Page, value: number, fail: boolean) =>
    page.evaluate(
      ([value, fail]) => {
        const c = window.__fdReference!.control
        if (fail) c.failNext("analytics.context", "network-before")
        c.setTarget("ws_hq" as never, "revenue", "2026-09", value)
      },
      [value, fail] as const
    )
  const releaseContext = (page: Page) =>
    page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.context")
      await c.release({ kind: "analytics.context" })
    })
  const bodyFocused = (page: Page) => page.evaluate(() => document.activeElement === null || document.activeElement === document.body)
  /** Analysis Overview の内容の中（指標の選択）にフォーカスを置いて、業務データの変更の後の文脈の取得し直しを失敗させる。フォーカスは失敗の表示の h1 に移る */
  const failOverview = async (page: Page) => {
    await stopRealTime(page)
    await openApp(page, OVERVIEW)
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await settle(page)
    const inside = page.getByTestId("overview-metric")
    await inside.focus()
    await expect(inside).toBeFocused()
    await changeData(page, 1, true)
    const failure = page.getByTestId("analytics-base-error")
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
    await expect(page.getByTestId("analytics-pending")).toBeVisible()
  }

  // M1：Drill-down の失敗の表示にも、元の分析へ戻るリンク（Breadcrumb）を、内容と同じ位置に置く。h1 も同じ位置に置き、リンクで元の分析へ戻れる。
  // 修正の前は、失敗の表示に Breadcrumb の行がなく、戻るリンクが消えて、h1 が 48px 上に移った（1280px で 136 → 88、モバイルで 128 → 80）
  test("Drill-down Detail: when fetching the analysis context again fails, the link back and the heading stay where they were, and the link leads back", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, DRILL)
    await expect(page.getByTestId("drill-down-detail")).toBeVisible()
    await settle(page)
    const back = page.locator("main").getByTestId("drill-back")
    const before = { h1: await h1Box(page), back: await boxOf(back), href: await back.getAttribute("href") }
    await changeData(page, 1, true)
    await expect(page.getByTestId("analytics-base-error")).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId("drill-down-detail")).toHaveCount(0)
    await expect(page.locator("main h1")).toHaveText("解約した企業の明細")
    await expect(back).toHaveText("解約の分析")
    expect({ h1: await h1Box(page), back: await boxOf(back), href: await back.getAttribute("href") }).toEqual(before)
    await back.click()
    await expect(page.getByTestId("analysis-overview")).toBeVisible({ timeout: 10_000 })
  })

  // M1：Drill-down の最初の読み込みの間も、戻るリンクと h1 を、読み込んだ後と同じ位置に置く（読み込みの終わりに h1 が動かない）。
  // 修正の前は、読み込み中の表示に Breadcrumb の行がなく、読み込みの終わりに h1 が 48px 下に移った
  test("Drill-down Detail: during the first load, the link back and the heading are where the loaded page shows them", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, DRILL, () => page.evaluate(() => window.__fdReference!.control.hold("analytics.context")))
    await expect(page.getByTestId("analytics-pending")).toBeVisible()
    const back = page.locator("main").getByTestId("drill-back")
    await expect(back).toBeVisible()
    const pending = { h1: await h1Box(page), back: await boxOf(back), href: await back.getAttribute("href") }
    await releaseContext(page)
    await expect(page.getByTestId("drill-down-detail")).toBeVisible()
    expect({ h1: await h1Box(page), back: await boxOf(back), href: await back.getAttribute("href") }).toEqual(pending)
  })

  // M1：Comparison Report の失敗の表示も、h1 を内容と同じ位置に置く（Analysis Overview は、上の業務データの変更の検品が確かめる）
  test("Comparison Report: when fetching the analysis context again fails, the heading stays where it was", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, "analytics.comparison&period=this-month&comparison=previous-month")
    await expect(page.getByTestId("comparison-report")).toBeVisible()
    await settle(page)
    const heading = await h1Box(page)
    await changeData(page, 1, true)
    await expect(page.getByTestId("analytics-base-error")).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId("comparison-report")).toHaveCount(0)
    await expect(page.locator("main h1")).toHaveText("期間の比較")
    expect(await h1Box(page)).toEqual(heading)
  })

  // M2（a）：取得し直しの失敗の後、再試行を押すと、押したボタンは読み込み中の表示で外れる。フォーカスを読み込み中の表示の h1 に移し、
  // 内容を表示したら、内容の h1 に移す。修正の前は、どちらも body に残った
  test("Analysis Overview: after a retry of the failed refresh, focus moves from the removed retry button to the heading, then to the heading of the loaded page", async ({ page }) => {
    const failure = await failOverview(page)
    await retryWithKeyboard(page, failure, false)
    await expect(page.locator("main h1")).toBeFocused()
    await releaseContext(page)
    await expect(page.getByTestId("analysis-overview")).toBeVisible({ timeout: 10_000 })
    await settle(page)
    await frames(page)
    await expect(page.getByTestId("analysis-overview").locator("h1")).toBeFocused()
  })

  // M2（b）：再試行も失敗した。フォーカスは h1 に残る（読み込み中の表示から失敗の表示へ、h1 は置き換えない）。修正の前は body に残った
  test("Analysis Overview: when the retry fails again, focus stays on the heading", async ({ page }) => {
    const failure = await failOverview(page)
    await retryWithKeyboard(page, failure, true)
    await expect(page.locator("main h1")).toBeFocused()
    await releaseContext(page)
    await expect(failure).toBeVisible({ timeout: 10_000 })
    await frames(page)
    await expect(page.locator("main h1")).toBeFocused()
  })

  // M2（c）：失敗の表示の h1 にフォーカスを移した後、業務データの変更の知らせで取得し直して、内容を表示した。フォーカスを内容の h1 に移す。
  // 修正の前は、外れた h1 から body に移った
  test("Analysis Overview: when a data change loads the page again after the failed refresh, focus moves from the heading of the failure to the heading of the page", async ({ page }) => {
    await failOverview(page)
    await changeData(page, 2, false)
    await expect(page.getByTestId("analysis-overview")).toBeVisible({ timeout: 10_000 })
    await settle(page)
    await frames(page)
    await expect(page.getByTestId("analysis-overview").locator("h1")).toBeFocused()
  })

  // L2：利用者がフォーカスを外した（body）後に、取得し直しに失敗した。フォーカスは移さない（h1 へ移すのは、外れた内容の中にフォーカスがあった場合だけ）
  test("Analysis Overview: when focus has been taken off the content (body) and the refresh fails, focus stays on body", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, OVERVIEW)
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await settle(page)
    const inside = page.getByTestId("overview-metric")
    await inside.focus()
    await expect(inside).toBeFocused()
    await inside.blur()
    await frames(page)
    expect(await bodyFocused(page)).toBe(true)
    await changeData(page, 1, true)
    await expect(page.getByTestId("analytics-base-error")).toBeVisible({ timeout: 10_000 })
    await frames(page)
    expect(await bodyFocused(page)).toBe(true)
  })

  // L2：失敗の表示の h1 へフォーカスを移すとき、スクロールしない。画面の高さを 200px にして、内容を下端までスクロールしてから失敗させる。
  // 失敗の表示は main より高く（1280px で 288px、main は 136px）、内容を外すとスクロールの位置は失敗の表示の下端に合わせられ、h1 は見える範囲の上にある。
  // スクロールする実装（preventScroll なし）では、h1 が見える範囲に入る
  test("Analysis Overview: moving focus to the heading of the failure does not scroll it into view", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit は、内容を失敗の表示に置き換えると、フォーカスの位置によらず main のスクロールの位置を 0 にする（h1 が見える範囲に入り、スクロールしないことを確かめられない）")
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 200 })
    await stopRealTime(page)
    await openApp(page, OVERVIEW)
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await settle(page)
    const inside = page.getByTestId("overview-metric")
    await inside.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await expect(inside).toBeFocused()
    await page.locator("main").evaluate((main) => (main.scrollTop = main.scrollHeight))
    await changeData(page, 1, true)
    await expect(page.getByTestId("analytics-base-error")).toBeAttached({ timeout: 10_000 })
    await frames(page)
    await expect(page.locator("main h1")).toBeFocused()
    const position = await page.locator("main").evaluate((main) => {
      const h1 = main.querySelector("h1")!.getBoundingClientRect()
      return { scrollTop: main.scrollTop, h1Bottom: h1.bottom - main.getBoundingClientRect().top }
    })
    expect(position.scrollTop).toBeGreaterThan(0)
    expect(position.h1Bottom).toBeLessThanOrEqual(0)
  })

  // L2：0 時の後の文脈の応答の今日が、前の日のまま（サーバーの日付の切り替えが遅れた）。同じタイムゾーンの同じ日付への取得し直しは 1 回だけにする。
  // 1 回に限らない実装では、応答のたびに取得し直しを繰り返す
  test("Analysis Overview: when the analysis context answered after midnight still has the previous day, the page requests it only once", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, OVERVIEW)
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await advanceLate(page, "2026-11-25T23:59:59+09:00", "analysis-overview")
    await page.evaluate(() => {
      const api = window.__fdReference!.api.analytics
      const context = api.context
      api.context = async (...args: Parameters<typeof context>) => ({ ...(await context(...args)), today: "2026-11-25" })
    })
    await page.evaluate(() => window.__fdReference!.control.clearRequests())
    await page.evaluate(() => window.__fdReference!.clock.advance(1_500))
    await expect.poll(() => contextOnly(page)).toEqual(["analytics.context"])
    await settle(page)
    await tick(page, 4)
    await settle(page)
    expect(await contextOnly(page)).toEqual(["analytics.context"])
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/25（途中の期間）")
  })

  // L1：東京の 0 時に 11/26 を取得した後、ほかのセッションがタイムゾーンをホノルルに変えた（画面は 11/25 に戻る）。
  // ホノルルの 0 時（日本時間 11/26 19:00）に、文脈を 1 回取得し直して 11/26 を示す。
  // 修正の前は、取得し直した日付だけを記録していたため、11/26 は取得済みとして扱い、要求せずに 11/25 のままだった
  test("Analysis Overview: after the page has moved to the new day in Tokyo and another session changes the time zone to Honolulu, the page moves to the new day again at Honolulu midnight", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, OVERVIEW)
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await advanceLate(page, "2026-11-25T23:59:59+09:00", "analysis-overview")
    await page.evaluate(() => window.__fdReference!.clock.advance(1_500))
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/26（途中の期間）")
    await settle(page)
    expect(
      await page.evaluate(async () => {
        const b = window.__fdReference!
        const scope = { userId: "usr_sato", workspaceId: "ws_hq" } as never
        const org = await b.api.settings.getOrganization(scope)
        const r = await b.api.settings.updateOrganization(scope, { expectedVersion: org.version, values: { ...org.basics, timeZone: "Pacific/Honolulu" } }, { operationId: "op_pr139_l1_tz" as never })
        return r.outcome
      })
    ).toBe("succeeded")
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/25（途中の期間）")
    await settle(page)
    // セッション（8 時間）が切れないよう、ログインし直してから進める
    for (const at of ["2026-11-26T07:00:00+09:00", "2026-11-26T14:00:00+09:00", "2026-11-26T18:59:59+09:00"]) {
      await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato" as never))
      await expect(page.getByTestId("analysis-overview")).toBeVisible()
      await settle(page)
      await page.evaluate((t) => window.__fdReference!.clock.advanceTo(t), Date.parse(at))
      await settle(page)
    }
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/25（途中の期間）")
    await page.evaluate(() => window.__fdReference!.control.clearRequests())
    await page.evaluate(() => window.__fdReference!.clock.advance(1_500))
    await expect(appliedPeriod(page)).toHaveText("2026/11/01〜2026/11/26（途中の期間）")
    await settle(page)
    expect(await contextOnly(page)).toEqual(["analytics.context"])
  })

  // ---------------------------------------------------------------- item 62：再試行の後のフォーカスと、PR #139 の差分のレビューの D-L1〜D-L3
  /** 要求を 1 回だけ失敗させて画面を開く（ログインする前に設定する） */
  /** kind の取得を、recover を呼ぶまで失敗させる（1 回だけの失敗は、アプリの枠の認可の取得や、置き換えられた最初の要求で使われることがある） */
  const failUntilRecovered = (page: Page, kind: string) =>
    page.evaluate((kind) => window.__fdReference!.control.failAlways(kind, "network-before"), kind)
  const recover = (page: Page, kind: string) => page.evaluate((kind) => window.__fdReference!.control.failAlways(kind, null), kind)
  const openFailing = async (page: Page, route: string, kind: string) => {
    await stopRealTime(page)
    await openApp(page, route, () => failUntilRecovered(page, kind))
  }
  const release = (page: Page, kind: string) =>
    page.evaluate(async (kind) => {
      const c = window.__fdReference!.control
      c.unhold(kind)
      await c.release({ kind })
    }, kind)
  const pressRetry = async (page: Page, within: Locator, name = "再試行") => {
    const retry = within.getByRole("button", { name })
    await retry.focus()
    await expect(retry).toBeFocused()
    await page.keyboard.press("Enter")
  }

  // 最初の読み込みの失敗の再試行。修正の前は、押したボタンが読み込み中の表示で外れ、フォーカスは body に残った
  test("Analysis Overview: after a retry of the failed first load, focus moves to the heading, also when the retry fails and when the page is loaded", async ({ page }) => {
    await openFailing(page, OVERVIEW, "analytics.context")
    const failure = page.getByTestId("analytics-base-error")
    await expect(failure).toBeVisible({ timeout: 10_000 })
    await recover(page, "analytics.context")
    await retryWithKeyboard(page, failure, true)
    await expect(page.locator("main h1")).toBeFocused()
    await releaseContext(page)
    await expect(failure).toBeVisible({ timeout: 10_000 })
    await frames(page)
    await expect(page.locator("main h1")).toBeFocused()
    await retryWithKeyboard(page, failure, false)
    await releaseContext(page)
    await expect(page.getByTestId("analysis-overview")).toBeVisible({ timeout: 10_000 })
    await settle(page)
    await frames(page)
    await expect(page.getByTestId("analysis-overview").locator("h1")).toBeFocused()
  })

  // D-L1：認可を確かめられない表示にも、戻るリンクと h1 を、内容と同じ位置に置く。再試行の後のフォーカスは、h1 に移す
  test("Drill-down Detail: when access cannot be verified, the link back and the heading are where the loaded page shows them, and a retry moves focus to the heading", async ({ page }) => {
    await openFailing(page, DRILL, "access.get")
    const failure = page.getByTestId("analytics-access-error")
    await expect(failure).toBeVisible({ timeout: 10_000 })
    const back = page.locator("main").getByTestId("drill-back")
    await expect(back).toHaveText("解約の分析")
    const failed = { h1: await h1Box(page), back: await boxOf(back), href: await back.getAttribute("href") }
    await recover(page, "access.get")
    await pressRetry(page, failure)
    await expect(page.getByTestId("drill-down-detail")).toBeVisible({ timeout: 10_000 })
    await settle(page)
    await frames(page)
    await expect(page.locator("main h1")).toBeFocused()
    expect({ h1: await h1Box(page), back: await boxOf(back), href: await back.getAttribute("href") }).toEqual(failed)
  })

  // 「最新の権限を確認できませんでした」の「権限を再確認」。押すと知らせが外れる
  test("Analysis Overview: after access is verified again from the notice, focus moves to the heading", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, OVERVIEW)
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await settle(page)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failNext("access.get", "unavailable")
      c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
    })
    const notice = page.getByTestId("analytics-access-stale")
    await expect(notice).toBeVisible()
    await pressRetry(page, notice, "権限を再確認")
    await expect(notice).toHaveCount(0)
    await frames(page)
    await expect(page.locator("main h1")).toBeFocused()
  })

  // ---------------------------------------------------------------- item 69：最新の権限の再確認に失敗した知らせは、隠した値の場所に 1 つだけ示す
  const COMPARISON = "analytics.comparison&period=this-month&comparison=previous-month"
  const accessScreens = [
    { name: "Analysis Overview", route: OVERVIEW, id: "analysis-overview", region: "overview-summary" },
    { name: "Comparison Report", route: COMPARISON, id: "comparison-report", region: "comparison-summary" },
    { name: "Drill-down Detail", route: DRILL, id: "drill-down-detail", region: "drill-results" },
  ] as const
  /** 権限の変更の知らせを送り、最新の権限の取得を、recover を呼ぶまで失敗させる */
  const failAccess = (page: Page) =>
    page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failAlways("access.get", "unavailable")
      c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
    })
  /**
   * 見出しと、領域の外の操作と期間の文の位置（知らせと領域の中を除く）。集計の時刻の文は、値を隠すと「集計の時刻：未取得」に変わるため含めない
   * （その行の高さが変われば、下の操作の位置で分かる）
   */
  const outsidePositions = (page: Page) =>
    page.locator("main").evaluate((main) => {
      const round = (n: number) => Math.round(n * 10) / 10
      const items = [...main.querySelectorAll("h1, a, button, input, [role=combobox], [data-slot=analysis-period-applied]")].filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 1 && r.height > 1 && !el.closest("[data-slot=analysis-region], [data-testid=analytics-access-stale], [data-testid=reference-verify]")
      })
      return items.map((el) => {
        const r = el.getBoundingClientRect()
        return `${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent!.trim()} ${round(r.x)},${round(r.y)} ${round(r.width)}x${round(r.height)}`
      })
    })
  /**
   * main のスクロールの位置と、見出しと操作の位置が、5 フレーム続けて同じになるまで待つ。操作の直後に位置を読むと、動いている途中の値になる
   * 場合がある（CI の Linux の Chromium で、矢印のキーの後に、数フレームの間スクロールが続いた）
   */
  const still = async (page: Page) => {
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const read = () => JSON.stringify([document.querySelector("main")!.scrollTop, ...[...document.querySelectorAll("main, main h1, main button, main input, main [role=combobox]")].map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })])
          const first = read()
          for (let i = 0; i < 5; i++) {
            await new Promise((r) => requestAnimationFrame(r))
            if (read() !== first) return false
          }
          return true
        })
      )
      .toBe(true)
  }
  /**
   * 画面の幅を変え、新しい幅の配置が終わるまで待つ。768px（48rem）以上では、固定の Sidebar が左に現れて main が狭くなる。CSS の
   * 幅の条件はすぐに反映されるが、Sidebar は matchMedia の change（JavaScript）で現れるため、遅れる場合がある（CI の Linux の WebKit で、
   * 幅を変えて 104ms 後に、Sidebar がなかった）。Sidebar の有無が幅と一致し、位置が動かなくなったことを確かめる
   */
  const resize = async (page: Page, width: number, height: number) => {
    await page.setViewportSize({ width, height })
    const sidebar = page.locator("[data-slot=sidebar]:not([data-mobile=true])")
    if (width >= 768) await expect(sidebar).toBeVisible()
    else await expect(sidebar).toHaveCount(0)
    await still(page)
  }
  const topOf = (locator: Locator) => locator.evaluate((el) => Math.round(el.getBoundingClientRect().top * 10) / 10)

  for (const s of accessScreens)
    test(`${s.name}: when access cannot be verified again, one notice takes the place of the hidden values, and the heading and the conditions do not move`, async ({ page }) => {
      await stopRealTime(page)
      await openApp(page, s.route)
      await expect(page.getByTestId(s.id)).toBeVisible()
      const notice = page.getByTestId("analytics-access-stale")
      for (const width of [390, 1440]) {
        await resize(page, width, 900)
        await settle(page)
        await expect(page.getByTestId(s.region)).toHaveAttribute("data-status", "ready")
        await still(page)
        const before = await outsidePositions(page)
        expect(before.length).toBeGreaterThan(2)
        const place = await topOf(page.getByTestId(s.region))
        // 失敗までに main に加わった role="alert" を数える（読み上げは 1 回）
        await page.evaluate(() => {
          const w = window as never as { __alerts: string[]; __alertObserver: MutationObserver }
          w.__alerts = []
          w.__alertObserver?.disconnect()
          w.__alertObserver = new MutationObserver((records) => {
            for (const r of records) for (const n of r.addedNodes) if (n instanceof Element) for (const a of [n, ...n.querySelectorAll("*")]) if (a.getAttribute("role") === "alert") w.__alerts.push(a.textContent!)
          })
          w.__alertObserver.observe(document.querySelector("main")!, { childList: true, subtree: true })
        })
        await failAccess(page)
        await expect(notice).toBeVisible({ timeout: 10_000 })
        await still(page)
        expect(await outsidePositions(page), `${width}px`).toEqual(before)
        expect(await topOf(notice), `${width}px: the notice is where the first region was`).toBe(place)
        expect(await page.evaluate(() => (window as never as { __alerts: string[] }).__alerts)).toHaveLength(1)
        // 値と明細は隠したまま
        await expect(page.locator("main").locator("[data-slot=analysis-region], [data-slot=metric], table")).toHaveCount(0)
        await recover(page, "access.get")
        await notice.getByRole("button", { name: "権限を再確認" }).click()
        await expect(notice).toHaveCount(0)
        await expect(page.getByTestId(s.region)).toHaveAttribute("data-status", "ready", { timeout: 10_000 })
        await settle(page)
        await still(page)
        expect(await outsidePositions(page), `${width}px, verified`).toEqual(before)
      }
    })

  for (const s of accessScreens)
    test(`${s.name}: focus stays on the heading while access is verified again, also when that fails again`, async ({ page }) => {
      await stopRealTime(page)
      await openApp(page, s.route)
      await expect(page.getByTestId(s.id)).toBeVisible()
      await settle(page)
      await failAccess(page)
      const notice = page.getByTestId("analytics-access-stale")
      const h1 = page.locator("main h1")
      await expect(notice).toBeVisible({ timeout: 10_000 })
      await page.evaluate(() => window.__fdReference!.control.hold("access.get"))
      await pressRetry(page, notice, "権限を再確認")
      await expect(notice).toHaveCount(0)
      await expect(h1).toBeFocused()
      await release(page, "access.get")
      await expect(notice).toBeVisible({ timeout: 10_000 })
      await expect(page.locator("main [role=alert]")).toHaveCount(1)
      await frames(page)
      await expect(h1).toBeFocused()
      await recover(page, "access.get")
      await pressRetry(page, notice, "権限を再確認")
      await expect(page.getByTestId(s.region)).toHaveAttribute("data-status", "ready", { timeout: 10_000 })
      await frames(page)
      await expect(h1).toBeFocused()
    })

  test("Analysis Overview: when a region has failed and access cannot be verified, only the access notice is shown; the failure of the region returns after access is verified", async ({ page }) => {
    await openFailing(page, OVERVIEW, "analytics.series")
    const trend = page.getByTestId("overview-trend")
    await expect(trend.getByRole("alert")).toContainText("推移を取得できませんでした", { timeout: 10_000 })
    await settle(page)
    await still(page)
    const heading = await h1Box(page)
    const alerts = page.locator("main [role=alert]")
    const notice = page.getByTestId("analytics-access-stale")
    await failAccess(page)
    await expect(notice).toBeVisible({ timeout: 10_000 })
    await expect(alerts).toHaveCount(1)
    await still(page)
    expect(await h1Box(page)).toEqual(heading)
    await recover(page, "access.get")
    await pressRetry(page, notice, "権限を再確認")
    await expect(trend.getByRole("alert")).toContainText("推移を取得できませんでした", { timeout: 10_000 })
    await expect(alerts).toHaveCount(1)
    await expect(notice).toHaveCount(0)
    await still(page)
    expect(await h1Box(page)).toEqual(heading)
  })

  // 簡易の詳細を開いている間の失敗。閉じると、戻り先の行も一覧の見出しもない。修正の途中の実装（戻り先を指定しない）では body に残る
  test("Drill-down Detail: closing the open detail while access cannot be verified moves focus to the heading", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, DRILL)
    await expect(page.getByTestId("drill-down-detail")).toBeVisible()
    await settle(page)
    const row = page.getByTestId("drill-results").locator("[data-drill-origin]").first()
    await row.focus()
    await page.keyboard.press("Enter")
    const sheet = page.getByTestId("drill-sheet")
    await expect(sheet).toBeVisible()
    await failAccess(page)
    await expect(sheet.getByTestId("drill-sheet-unavailable")).toHaveText("権限を確認できるまで、表示しません", { timeout: 10_000 })
    await expect(page.getByTestId("analytics-access-stale")).toBeAttached()
    await page.keyboard.press("Escape")
    await expect(sheet).toHaveCount(0)
    await frames(page)
    await expect(page.locator("main h1")).toBeFocused()
  })

  /** 利用者は何も押さない。次の権限の変更の知らせで、再確認に成功する */
  const recoverByItself = async (page: Page, region: string) => {
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failAlways("access.get", null)
      c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
    })
    await expect(page.getByTestId("analytics-access-stale")).toHaveCount(0)
    await expect(page.getByTestId(region)).toHaveAttribute("data-status", "ready", { timeout: 10_000 })
    await settle(page)
    await still(page)
  }
  const mainTop = (page: Page) => page.locator("main").evaluate((main) => main.scrollTop)
  /** 見出しを上端より past px 上に置ける（下に十分な内容がある）最後の領域まで、main をスクロールする（領域の途中を見ている）。その領域の番号を返す */
  const readRegion = async (page: Page, past: number) => {
    const index = await page.locator("main").evaluate((main, past) => {
      const start = main.getBoundingClientRect().top
      const wanted = [...main.querySelectorAll("[data-slot=analysis-region]")].map((r) => main.scrollTop + r.getBoundingClientRect().top - start + past)
      const index = wanted.filter((top) => top <= main.scrollHeight - main.clientHeight).length - 1
      main.scrollTop = wanted[index]
      return index
    }, past)
    await still(page)
    return index
  }
  /** 領域の、main の見える範囲の上端からの距離 */
  const regionTop = (page: Page, index: number) =>
    page.locator("main").evaluate((main, index) => Math.round(main.querySelectorAll("[data-slot=analysis-region]")[index].getBoundingClientRect().top - main.getBoundingClientRect().top), index)

  // 修正の前（知らせだけを示した実装）は、画面の上端（0px）に戻った。知らせを示している間に幅が変わり、上の領域の高さが変わっても、同じ場所を見せる
  for (const s of accessScreens)
    test(`${s.name}: when access is verified again without an action of the reader, the reader sees the same place as before`, async ({ page }) => {
      await stopRealTime(page)
      await openApp(page, s.route)
      await expect(page.getByTestId(s.id)).toBeVisible()
      for (const [width, later] of [[390, 390], [1280, 1280], [1280, 1000]] as const) {
        await resize(page, width, 600)
        await settle(page)
        const index = await readRegion(page, 60)
        const before = await regionTop(page, index)
        expect(before, `${width}px: the reader is inside a region`).toBeLessThan(0)
        const scrolled = await mainTop(page)
        expect(scrolled).toBeGreaterThan(200)
        await failAccess(page)
        await expect(page.getByTestId("analytics-access-stale")).toBeVisible({ timeout: 10_000 })
        await still(page)
        expect(await mainTop(page), "the page with the notice is shorter").toBeLessThan(scrolled)
        await resize(page, later, 600)
        await recoverByItself(page, s.region)
        await expect.poll(async () => Math.abs((await regionTop(page, index)) - before), `${width}px to ${later}px`).toBeLessThanOrEqual(1)
      }
    })

  test("Drill-down Detail: when the list is shorter after access is verified again, the reader sees the heading of the list, not another place", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, DRILL)
    await expect(page.getByTestId("drill-down-detail")).toBeVisible()
    await resize(page, 390, 360)
    await settle(page)
    expect(await readRegion(page, 900)).toBe(0)
    await failAccess(page)
    await expect(page.getByTestId("analytics-access-stale")).toBeVisible({ timeout: 10_000 })
    // 閲覧できる明細が 3 件に減った
    await page.evaluate(() => {
      const analytics = window.__fdReference!.api.analytics
      const details = analytics.details
      analytics.details = async (...args) => {
        const result = await details(...args)
        return { ...result, rows: result.rows.slice(0, 3), total: 3 }
      }
    })
    await recoverByItself(page, "drill-results")
    await expect(page.getByTestId("drill-count")).toHaveText("3件")
    await expect.poll(async () => Math.abs(await regionTop(page, 0))).toBeLessThanOrEqual(1)
  })

  // 知らせの後に利用者が操作した場合は、内容が戻っても、ページを動かさない
  for (const action of ["scrolls", "moves the focus", "changes a condition", "verifies access again"] as const)
    test(`Analysis Overview: when the reader ${action} while the notice is shown, the page does not move when the values return`, async ({ page }) => {
      await stopRealTime(page)
      await openApp(page, OVERVIEW)
      await expect(page.getByTestId("analysis-overview")).toBeVisible()
      // 再確認の操作：押す前の位置と比べる（押した後に読むと、戻る動きが先に終わった場合に、動いた後の位置どうしを比べる）。
      // 知らせを示すと、ページ全体が収まる高さ（位置は 0px）にし、押すことによるスクロールを含めない
      await resize(page, 390, action === "verifies access again" ? 800 : 600)
      await settle(page)
      await readRegion(page, 60)
      expect(await mainTop(page)).toBeGreaterThan(200)
      await failAccess(page)
      const notice = page.getByTestId("analytics-access-stale")
      await expect(notice).toBeVisible({ timeout: 10_000 })
      await still(page)
      const pressedAt = await mainTop(page)
      if (action === "verifies access again") expect(pressedAt).toBe(0)
      const period = page.getByTestId("analytics-conditions").getByRole("combobox").first()
      if (action === "scrolls") {
        // キーは利用者の操作として届ける。ブラウザ自身のスクロールは止める（始まる時刻と有無が環境で異なる）。位置は次の行で決める
        await page.evaluate(() => document.addEventListener("keydown", (event) => event.preventDefault(), { once: true }))
        await page.keyboard.press("ArrowUp")
        await page.locator("main").evaluate((main) => main.scrollTo({ top: 20 }))
      }
      if (action === "moves the focus") await period.focus()
      if (action === "changes a condition") {
        await period.click()
        await page.getByRole("listbox").getByRole("option").nth(3).click()
        await expect(page.getByRole("listbox")).toHaveCount(0)
        await expect(period).toBeFocused()
      }
      if (action === "verifies access again") {
        await recover(page, "access.get")
        await pressRetry(page, notice, "権限を再確認")
        await expect(notice).toHaveCount(0)
      }
      await still(page)
      const top = action === "verifies access again" ? pressedAt : await mainTop(page)
      if (action === "verifies access again") {
        await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready", { timeout: 10_000 })
        await settle(page)
      } else await recoverByItself(page, "overview-summary")
      await still(page)
      expect(Math.abs((await mainTop(page)) - top)).toBeLessThanOrEqual(1)
      if (action === "moves the focus") await expect(period).toBeFocused()
      if (action === "verifies access again") await expect(page.locator("main h1")).toBeFocused()
    })

  // 確認の間も領域に残る操作（製品が加えた操作の代わりに、領域へボタンを加える）にフォーカスがあり、知らせがそれを外す場合。
  // 修正の前は、画面が h1 へ移したフォーカスを利用者の操作として扱い、位置を捨てた（0px に戻った）
  test("Analysis Overview: the place is kept when the notice removes the focused element and the page moves the focus to the heading", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, OVERVIEW, undefined, "?registry-only")
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await resize(page, 390, 600)
    await settle(page)
    const index = await readRegion(page, 60)
    await page.getByTestId("overview-summary").evaluate((region) => {
      const button = document.createElement("button")
      button.dataset.testid = "kept-control"
      button.textContent = "Kept"
      region.append(button)
      button.focus({ preventScroll: true })
    })
    await still(page)
    const before = await regionTop(page, index)
    await page.evaluate(() => window.__fdReference!.control.hold("access.get", "before-execute"))
    await failAccess(page)
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "loading")
    await frames(page)
    await expect(page.getByTestId("kept-control")).toBeFocused()
    await release(page, "access.get")
    await expect(page.getByTestId("analytics-access-stale")).toBeVisible({ timeout: 10_000 })
    await expect(page.locator("main h1")).toBeFocused()
    await frames(page)
    await recoverByItself(page, "overview-summary")
    await expect.poll(async () => Math.abs((await regionTop(page, index)) - before)).toBeLessThanOrEqual(1)
    await expect(page.locator("main h1")).toBeFocused()
  })

  /** Registry だけの Analysis Overview を開き、最新の権限の再確認を失敗させて、知らせを返す */
  const failedOverview = async (page: Page) => {
    await stopRealTime(page)
    await openApp(page, OVERVIEW, undefined, "?registry-only")
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await settle(page)
    await failAccess(page)
    const notice = page.getByTestId("analytics-access-stale")
    await expect(notice).toBeVisible({ timeout: 10_000 })
    return notice
  }

  // ポインター、キー、フォーカスのイベントを送らずに実行した再確認（支援技術や拡張機能の実行に相当する）。
  // 修正の前は、フォーカスが body に残り、ページが前の位置へ動いた
  // main：ログインの画面から開くと、枠が main へフォーカスを移す（CI の WebKit では、ログインの画面が描画された後にログインした）。
  // 修正の前は、フォーカスが main に残った
  for (const focused of ["body", "main"] as const)
    test(`Analysis Overview: a retry that is activated without pointer, key or focus events moves the focus from ${focused} to the heading and does not move the page`, async ({ page }) => {
      await stopRealTime(page)
      await openApp(page, OVERVIEW, () => expect(page.getByTestId("sign-in")).toBeVisible(), "?registry-only")
      await expect(page.getByTestId("analysis-overview")).toBeVisible()
      await expect(page.locator("main")).toBeFocused()
      // 知らせを示すと、ページ全体が収まる高さ（位置は 0px）。スクロールの範囲が残る高さでは、入力のイベントがない場合に、Chromium の
      // スクロールアンカーが自分で前の位置へ戻す（overflow-anchor: none では動かない）ため、画面の処理を確かめられない
      await resize(page, 390, 800)
      await settle(page)
      if (focused === "body") await page.locator("main").evaluate((main) => main.blur())
      await readRegion(page, 60)
      await failAccess(page)
      const notice = page.getByTestId("analytics-access-stale")
      await expect(notice).toBeVisible({ timeout: 10_000 })
      await still(page)
      const top = await mainTop(page)
      expect(top).toBe(0)
      await expect(page.locator(focused)).toBeFocused()
      await recover(page, "access.get")
      await notice.getByRole("button", { name: "権限を再確認" }).evaluate((button) => (button as HTMLButtonElement).click())
      await expect(notice).toHaveCount(0)
      await expect(page.locator("main h1")).toBeFocused()
      await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready", { timeout: 10_000 })
      await settle(page)
      await still(page)
      expect(Math.abs((await mainTop(page)) - top)).toBeLessThanOrEqual(1)
      await expect(page.locator("main h1")).toBeFocused()
    })

  test("Analysis Overview: a retry that is pressed with the pointer moves the focus to the heading", async ({ page }) => {
    const notice = await failedOverview(page)
    await recover(page, "access.get")
    await page.locator("main").evaluate((main) => main.focus({ preventScroll: true }))
    await notice.getByRole("button", { name: "権限を再確認" }).click()
    await expect(notice).toHaveCount(0)
    await expect(page.locator("main h1")).toBeFocused()
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready", { timeout: 10_000 })
    await expect(page.locator("main h1")).toBeFocused()
  })

  // 押した後、結果の前に利用者がフォーカスを移した場合は、動かさない。before：知らせが外れる前（押した処理と同じ処理の中）、after：確認の間
  for (const [name, when, target] of [
    ["a condition before the notice is removed", "before", "[data-testid=analytics-conditions] [role=combobox]"],
    ["another element around the notice before the notice is removed", "before", "[data-testid=analysis-overview]"],
    ["a condition while access is verified", "after", "[data-testid=analytics-conditions] [role=combobox]"],
  ] as const)
    test(`Analysis Overview: the focus stays where the reader moves it after the retry: ${name}`, async ({ page }) => {
      const notice = await failedOverview(page)
      await page.locator("main").evaluate((main) => main.focus({ preventScroll: true }))
      await page.evaluate(() => {
        const c = window.__fdReference!.control
        c.failAlways("access.get", null)
        c.hold("access.get")
      })
      const element = page.locator(target).first()
      await notice.getByRole("button", { name: "権限を再確認" }).evaluate((button, target) => {
        ;(button as HTMLButtonElement).click()
        if (!target) return
        if (!button.isConnected) throw new Error("the notice was already removed")
        const next = document.querySelector<HTMLElement>(target)!
        if (!next.hasAttribute("tabindex")) next.tabIndex = -1
        next.focus({ preventScroll: true })
      }, when === "before" ? target : null)
      await expect(notice).toHaveCount(0)
      if (when === "after") {
        await expect(page.locator("main h1")).toBeFocused()
        await element.focus()
      }
      await frames(page)
      await expect(element).toBeFocused()
      await release(page, "access.get")
      await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready", { timeout: 10_000 })
      await settle(page)
      await frames(page)
      await expect(element).toBeFocused()
    })

  // 知らせの文を押しても、フォーカスを見出しへ移さない。次の再確認で知らせが外れ、もう一度示された後も同じ
  test("Analysis Overview: a press on the text of the notice does not move the focus to the heading", async ({ page }) => {
    const notice = await failedOverview(page)
    await page.locator("main").evaluate((main) => main.focus({ preventScroll: true }))
    await notice.getByText("確認できるまで、集計の値と明細を表示しません。").click()
    await frames(page)
    await expect(page.locator("main h1")).not.toBeFocused()
    // 次の再確認も失敗する
    await failAccess(page)
    await settle(page)
    await still(page)
    await expect(notice).toBeVisible()
    await expect(page.locator("main h1")).not.toBeFocused()
  })

  // プレビューの補助（ContextDisplayFocus）を使わない場合（?registry-only）。修正の前は、フォーカスが body に残った
  for (const s of accessScreens)
    test(`${s.name}: with only the Registry items, focus moves to the heading after access is verified again`, async ({ page }) => {
      await stopRealTime(page)
      await openApp(page, s.route, undefined, "?registry-only")
      await expect(page.getByTestId(s.id)).toBeVisible()
      await settle(page)
      await failAccess(page)
      const notice = page.getByTestId("analytics-access-stale")
      await expect(notice).toBeVisible({ timeout: 10_000 })
      await recover(page, "access.get")
      await pressRetry(page, notice, "権限を再確認")
      await expect(notice).toHaveCount(0)
      await expect(page.getByTestId(s.region)).toHaveAttribute("data-status", "ready", { timeout: 10_000 })
      await frames(page)
      await expect(page.locator("main h1")).toBeFocused()
    })

  // 製品が、確認できていない値を渡し続けた場合（?registry-only）も、画面のどこにも値を示さない。
  // 修正の前は、集計の時刻、開いている明細の Sheet（会社名、担当者、日付など）、選んだ区分の名前が残った
  for (const s of accessScreens)
    test(`${s.name}: while access cannot be verified, no value is shown, also when the product still passes the values`, async ({ page }) => {
      const drill = s.id === "drill-down-detail"
      await stopRealTime(page)
      await openApp(page, drill ? "analytics.drill-down&metric=churned-customers&from=2026-01-01&to=2026-11-25&dimension=region&members=kanto" : s.route, undefined, "?registry-only")
      await expect(page.getByTestId(s.id)).toBeVisible()
      await settle(page)
      await expect(page.locator("main")).toContainText("時点の集計")
      if (drill) {
        await expect(page.getByTestId("drill-conditions")).toContainText("関東")
        await page.getByTestId("drill-results").locator("[data-drill-origin]").first().click()
        await expect(page.getByTestId("drill-sheet-fields")).toBeVisible()
      }
      // 領域と Sheet の中だけにある、数字を含む文字、行の名前、Sheet の項目、リンクの先
      const values = await page.evaluate(() => {
        const inside = [...document.querySelectorAll("[data-slot=analysis-region], [data-testid=drill-sheet]")]
        const found = new Set<string>()
        for (const root of inside) {
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
          while (walker.nextNode()) {
            const text = walker.currentNode.textContent!.trim()
            if (text.length >= 3 && (/\d/.test(text) || walker.currentNode.parentElement!.closest("[data-drill-origin], dd"))) found.add(text)
          }
          for (const a of root.querySelectorAll("a[href]")) found.add(a.getAttribute("href")!)
        }
        const copy = document.body.cloneNode(true) as HTMLElement
        copy.querySelectorAll("[data-slot=analysis-region], [data-testid=drill-sheet], script, style").forEach((e) => e.remove())
        const outside = copy.outerHTML
        const escape = (t: string) => { const e = document.createElement("p"); e.textContent = t; return e.innerHTML }
        return [...found].filter((t) => !outside.includes(escape(t)))
      })
      expect(values.length).toBeGreaterThan(8)
      await failAccess(page)
      await expect(page.getByTestId("analytics-access-stale")).toBeAttached({ timeout: 10_000 })
      await frames(page)
      const left = await page.evaluate((values) => {
        const texts = [document.title]
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) if (!walker.currentNode.parentElement!.closest("script, style")) texts.push(walker.currentNode.textContent!)
        for (const el of document.body.querySelectorAll("*")) for (const a of el.attributes) if (a.name !== "class" && a.name !== "style" && a.name !== "d") texts.push(a.value)
        return values.filter((v) => texts.some((t) => t.includes(v)))
      }, values)
      expect(left).toEqual([])
      // 場所を確保するための、見えない文（集計の文脈から作る）を除き、見える文だけを確かめる
      await expect(page.locator("main")).not.toContainText("時点の集計", { useInnerText: true })
      if (drill) {
        await expect(page.getByTestId("drill-conditions")).toContainText("（権限を確認できていません）")
        await expect(page.getByTestId("drill-conditions")).not.toContainText("関東")
        await expect(page.getByTestId("drill-sheet")).toBeVisible()
        await expect(page.getByTestId("drill-sheet-unavailable")).toHaveText("権限を確認できるまで、表示しません")
      }
    })

  // 1 つの領域の再試行。押したボタンは、領域の読み込み中の表示で外れる。フォーカスを領域の見出しへ移し、もう一度失敗しても、読み込んだ後も、見出しに残す。
  // 修正の前は、body に残った
  test("Analysis Overview: after a retry of one failed region, focus moves to the heading of that region", async ({ page }) => {
    await openFailing(page, OVERVIEW, "analytics.series")
    const trend = page.getByTestId("overview-trend")
    const heading = trend.locator("[data-slot=section-title]")
    await expect(trend.getByRole("alert")).toContainText("推移を取得できませんでした", { timeout: 10_000 })
    await settle(page)
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.series"))
    await pressRetry(page, trend)
    await expect(trend).toHaveAttribute("data-status", "loading")
    await expect(heading).toBeFocused()
    await release(page, "analytics.series")
    await expect(trend.getByRole("alert")).toBeVisible()
    await frames(page)
    await expect(heading).toBeFocused()
    await recover(page, "analytics.series")
    await pressRetry(page, trend)
    await expect(trend).toHaveAttribute("data-status", "ready")
    await frames(page)
    await expect(heading).toBeFocused()
    // 見出しから次の操作へ進める（ページの先頭に戻らない）
    await page.keyboard.press("Tab")
    expect(await trend.evaluate((el) => el.contains(document.activeElement))).toBe(true)
  })

  // 再試行を押した後に、利用者がフォーカスをほかへ移した。領域の読み込みが終わっても、取り戻さない
  test("Analysis Overview: when the user moves focus elsewhere while the retried region loads, focus stays there", async ({ page }) => {
    await openFailing(page, OVERVIEW, "analytics.series")
    const trend = page.getByTestId("overview-trend")
    await expect(trend.getByRole("alert")).toBeVisible({ timeout: 10_000 })
    await settle(page)
    await recover(page, "analytics.series")
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.series"))
    await pressRetry(page, trend)
    await expect(trend).toHaveAttribute("data-status", "loading")
    const outside = page.getByTestId("app-sidebar-trigger")
    await outside.focus()
    await release(page, "analytics.series")
    await expect(trend).toHaveAttribute("data-status", "ready")
    await frames(page)
    await expect(outside).toBeFocused()
  })

  // D-L2：フォーカスのあった要素が先に取り除かれ、ブラウザがフォーカスを body に移した後に、取得し直しに失敗した。body のままにする。
  // 修正の前は、WebKit だけが h1 に移した（要素を取り除いても focusout を送らないため、外れた要素を記録したままだった）
  test("Analysis Overview: when the focused element was removed before the refresh fails, focus stays on body", async ({ page }) => {
    await stopRealTime(page)
    await openApp(page, OVERVIEW)
    await expect(page.getByTestId("analysis-overview")).toBeVisible()
    await settle(page)
    await page.evaluate(() => {
      const button = document.createElement("button")
      button.textContent = "removed"
      document.body.append(button)
      button.focus()
      if (document.activeElement !== button) throw new Error("the button did not take focus")
      button.remove()
    })
    await frames(page)
    expect(await bodyFocused(page)).toBe(true)
    await changeData(page, 1, true)
    await expect(page.getByTestId("analytics-base-error")).toBeVisible({ timeout: 10_000 })
    await frames(page)
    expect(await bodyFocused(page)).toBe(true)
  })

  // D-L3：h1 へフォーカスを移すときにスクロールしないことを、WebKit でも確かめる（上の検品は、WebKit が内容の置き換えでスクロールの位置を 0 にするため使えない）。
  // 画面の高さを 260px にし、失敗の表示を下端までスクロールしてから、再試行を押す。読み込み中の表示も main より高く、位置は 0 にならない。
  // スクロールする実装（preventScroll なし）では、位置が 0 になる
  test("Drill-down Detail: moving focus to the heading after a retry does not scroll the page", async ({ page }) => {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 260 })
    await stopRealTime(page)
    await openApp(page, DRILL)
    await expect(page.getByTestId("drill-down-detail")).toBeVisible()
    await settle(page)
    await changeData(page, 1, true)
    const failure = page.getByTestId("analytics-base-error")
    await expect(failure).toBeAttached({ timeout: 10_000 })
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.context"))
    const retry = failure.getByRole("button", { name: "再試行" })
    await retry.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    const main = page.locator("main")
    await main.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await frames(page)
    expect(await main.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("analytics-pending")).toBeAttached()
    await frames(page)
    await expect(page.locator("main h1")).toBeFocused()
    expect(await main.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  })
})
