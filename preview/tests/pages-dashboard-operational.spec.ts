import { join } from "node:path"

import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Operational Dashboard（#/pages-operational-dashboard）の検品。
// 件数は、模擬のバックエンドのデータ（control.data()）から検品の側で数え直して照合する。
// 応答の順序は control.hold と release、時間は clock.advance で決める（固定の時間の待機を書かない）。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const BASE = "#/pages-operational-dashboard"
const JOB_STEP_MS = 2_000

async function open(page: Page, query = "") {
  await page.goto("about:blank")
  await page.goto(`/${BASE}${query ? `?${query}` : ""}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("operational-dashboard")).toBeVisible()
  await expect(page.getByTestId("ops-queue-list").or(page.getByTestId("ops-queue-empty"))).toBeVisible()
  await expect(page.getByTestId("ops-job-list")).toBeVisible()
}

async function openVerify(page: Page) {
  const panel = page.getByTestId("reference-verify")
  if (!(await panel.evaluate((el) => (el as HTMLDetailsElement).open))) await panel.locator("summary").click()
  return panel
}

const counts = (page: Page, workspaceId: string) =>
  page.evaluate((ws) => {
    const data = window.__fdReference!.control.data()
    const apps = data.applications.filter((a) => a.workspaceId === ws)
    const jobs = data.jobs.filter((j) => j.workspaceId === ws)
    return {
      pending: apps.filter((a) => a.status === "received" || a.status === "in-review").length,
      running: jobs.filter((j) => j.state === "running" || j.state === "cancel-requested").length,
      queued: jobs.filter((j) => j.state === "queued").length,
      needsReview: jobs.filter((j) => j.state === "unknown" || j.state === "failed" || j.state === "partial").length,
      pendingIds: apps.filter((a) => a.status === "received" || a.status === "in-review").map((a) => a.id),
    }
  }, workspaceId)

const metricValue = (page: Page, testId: string) => page.getByTestId(testId).locator("data").first()
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

test.describe("Operational Dashboard", { tag: "@webkit" }, () => {
  test("puts issues first: an unknown result before a partial failure; business results and job counts are separate", async ({ page }) => {
    await open(page)
    const issues = page.getByTestId("ops-issue-list").locator("li")
    await expect(issues).toHaveCount(2)
    await expect(issues.nth(0)).toHaveAttribute("data-severity", "critical")
    await expect(issues.nth(0)).toContainText("11 月分の請求データの再作成の結果を確認できません")
    await expect(issues.nth(1)).toHaveAttribute("data-severity", "warning")
    await expect(issues.nth(1)).toContainText("一部が失敗しました")
    // 結果が不明は、失敗と示さない
    await expect(issues.nth(0)).not.toContainText("失敗")
    // 正常な機能は一覧にしない
    await expect(page.getByTestId("ops-issues")).not.toContainText("正常")
    const c = await counts(page, "ws_hq")
    await expect(metricValue(page, "ops-pending")).toHaveAttribute("value", String(c.pending))
    const jobs = page.getByTestId("ops-job-counts")
    await expect(jobs).toContainText("申込の処理の実績には含めません")
    await expect(jobs.locator("data").nth(0)).toHaveAttribute("value", String(c.running))
    await expect(jobs.locator("data").nth(1)).toHaveAttribute("value", String(c.queued))
    await expect(jobs.locator("data").nth(2)).toHaveAttribute("value", String(c.needsReview))
    // 目標、実際の進捗、業務時間の経過を、別の文で示す。比例の目安は、仮定であることを明記する
    await expect(page.getByTestId("ops-processed").locator('[data-slot="metric-target"]')).toContainText("1 日の目標 12件")
    await expect(page.getByTestId("ops-business-hours")).toContainText("業務時間の経過")
    await expect(page.getByTestId("ops-pace")).toContainText("仮定であり、目標ではありません")
    // DOM の順：対応が必要な事項 → 今日の処理 → 処理を待っている申込 → 処理の状況
    const order = await page.locator('[data-testid="ops-issues"], [data-testid="ops-workload"], [data-testid="ops-queue"], [data-testid="ops-jobs"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))
    expect(order).toEqual(["ops-issues", "ops-workload", "ops-queue", "ops-jobs"])
  })

  test("an unconfirmed connection is not shown as normal; offline is an issue and blocks processing", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto(`/${BASE}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    // 九州支店（対応が必要な事項がない組織）で、疎通の確認を保留する
    await page.evaluate(() => window.__fdReference!.control.hold("system.probe"))
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await expect(page.getByTestId("ops-job-list")).toBeVisible()
    await expect(page.getByTestId("ops-connection")).toContainText("接続を確認しています")
    await expect(page.getByTestId("ops-unverified")).toBeVisible()
    await expect(page.getByTestId("ops-no-issues")).toHaveCount(0)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("system.probe")
      await c.release({})
    })
    await expect(page.getByTestId("ops-no-issues")).toHaveText("対応が必要な事項はありません。")
    await expect(page.getByTestId("ops-connection")).toHaveCount(0)
    // 接続を失う：重大な事項として先頭に示し、処理の操作を止める（佐藤は、九州支店では閲覧者のため、本社営業部で確かめる）
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_hq")
    await expect(page.getByTestId("ops-queue-list").getByRole("button", { name: "承認" }).first()).toBeEnabled()
    await page.evaluate(() => window.__fdReference!.control.setConnection(false))
    await expect(page.getByTestId("ops-issue-list").locator("li").first()).toContainText("サービスに接続できません")
    await expect(page.getByTestId("ops-connection")).toContainText("接続できません")
    const approve = page.getByTestId("ops-queue-list").getByRole("button", { name: "承認" }).first()
    await expect(approve).toBeDisabled()
    await page.evaluate(() => window.__fdReference!.control.setConnection(true))
    await expect(page.getByTestId("ops-issue-list")).not.toContainText("サービスに接続できません")
    await expect(approve).toBeEnabled()
  })

  test("a partial outage affects only its region; other regions keep working", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.setServiceHealth("applications", "outage"))
    await expect(page.getByTestId("ops-issue-list")).toContainText("申込：停止中")
    await expect(page.getByTestId("ops-queue").getByTestId("ops-region-unavailable")).toBeVisible()
    await expect(page.getByTestId("ops-queue-list")).toHaveCount(0)
    await expect(page.getByTestId("ops-job-list")).toBeVisible()
    await expect(page.getByTestId("ops-workload").getByTestId("ops-pending")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.setServiceHealth("applications", "operational"))
    await expect(page.getByTestId("ops-queue-list")).toBeVisible()
  })

  test("an unknown job is queried, not re-run; the result is shown after the server confirms it", async ({ page }) => {
    await open(page)
    const item = page.locator('[data-job-id="job_0005"]')
    await expect(item).toHaveAttribute("data-state", "unknown")
    await expect(item).toContainText("処理を確認できた件数 212 / 380件（残りの結果は不明）")
    await item.getByRole("button", { name: "結果を照会" }).click()
    await expect(item).toContainText("10:00 に照会しました。まだ結果を確認できません。")
    const kinds = await page.evaluate(() => window.__fdReference!.control.requests().map((r) => r.kind))
    expect(kinds).toContain("jobs.get")
    expect(kinds.filter((k) => k.startsWith("imports.start") || k.startsWith("imports.retry"))).toEqual([])
    await page.evaluate(() => window.__fdReference!.control.setJobState("job_0005", "succeeded"))
    await item.getByRole("button", { name: "結果を照会" }).click()
    await expect(item).toHaveAttribute("data-state", "succeeded")
    await expect(page.getByTestId("ops-issue-list").locator("li")).toHaveCount(1)
  })

  test("new jobs are held; a cancel request is not shown as stopped until the server stops the job", async ({ page }) => {
    await open(page)
    await page.evaluate(() =>
      window.__fdReference!.api.imports.start(
        { userId: "usr_sato", workspaceId: "ws_hq" },
        { rows: Array.from({ length: 20 }, (_, i) => ({ row: i + 2, values: { name: `検品の会社 ${i}` } })), options: { duplicates: "skip", mode: "partial", fileName: "check.csv" } },
        { operationId: "op_test_import" }
      )
    )
    // 新しい処理は、一覧へすぐに差し込まない
    const show = page.getByTestId("ops-show-new-jobs")
    await expect(show).toHaveText("新しい処理を表示（1件）")
    await expect(page.getByTestId("ops-job-list").locator("li[data-job-id]")).toHaveCount(5)
    await show.click()
    await expect(page.getByTestId("ops-job-list").locator("li[data-job-id]")).toHaveCount(6)
    const item = page.getByTestId("ops-job-list").locator("li[data-job-id]").first()
    await expect(item).toContainText("顧客の取り込み（check.csv）")
    // 押したボタンがなくなるため、加えた項目の操作へフォーカスを移す
    await expect(item.locator(":focus")).toHaveCount(1)
    await item.getByRole("button", { name: "キャンセル" }).click()
    await expect(item).toHaveAttribute("data-state", "cancel-requested")
    await expect(item).toContainText("キャンセルを要求しました")
    await expect(item).not.toContainText("キャンセルしました")
    await page.evaluate((ms) => window.__fdReference!.clock.advance(ms), JOB_STEP_MS)
    await expect(item).toHaveAttribute("data-state", "cancelled")
  })

  test("new applications are held and the reading position and focus stay; processing and an unknown result are queried", async ({ page }) => {
    await open(page)
    const list = page.getByTestId("ops-queue-list")
    const before = await counts(page, "ws_hq")
    await expect(list.locator("li")).toHaveCount(before.pending)
    const first = list.getByRole("button", { name: "承認" }).first()
    await first.focus()
    await page.evaluate(() => window.__fdReference!.control.receiveApplications("ws_hq", ["株式会社けんぴん"]))
    await expect(page.getByTestId("ops-show-new-applications")).toHaveText("新しい申込を表示（1件）")
    await expect(list.locator("li")).toHaveCount(before.pending)
    await expect(first).toBeFocused()
    // 業務の件数は、その場で書き換える
    await expect(metricValue(page, "ops-pending")).toHaveAttribute("value", String(before.pending + 1))
    await page.getByTestId("ops-show-new-applications").click()
    await expect(list.locator("li")).toHaveCount(before.pending + 1)
    await expect(list.locator("li").last()).toContainText("株式会社けんぴん")
    await expect(list.locator("li").last().getByRole("button", { name: "承認" })).toBeFocused()

    // 承認：結果が確定したら、行に結果を示す（行を消さない）。処理した件数が増える
    const id = before.pendingIds[0]
    const processedBefore = Number(await metricValue(page, "ops-processed").getAttribute("value"))
    await page.getByTestId(`ops-approve-${id}`).click()
    await expect(page.getByTestId(`ops-application-done-${id}`)).toHaveText("承認しました")
    await expect(metricValue(page, "ops-processed")).toHaveAttribute("value", String(processedBefore + 1))

    // 結果が不明：再実行せず、同じ operationId で照会する（自動の更新を止め、取得し直した結果で分かる前に照会する）
    await page.getByTestId("ops-auto").click()
    const id2 = before.pendingIds[1]
    await page.evaluate(() => window.__fdReference!.control.failNext("applications.decide", "network-after", 1))
    await page.getByTestId(`ops-approve-${id2}`).click()
    await expect(page.getByTestId(`ops-application-unknown-${id2}`)).toBeVisible()
    await expect(page.getByTestId(`ops-approve-${id2}`)).toHaveCount(0)
    await page.getByTestId(`ops-application-check-${id2}`).click()
    await expect(page.getByTestId(`ops-application-done-${id2}`)).toHaveText("承認しました")
    const decides = await page.evaluate(() => window.__fdReference!.control.requests().filter((r) => r.kind === "applications.decide").length)
    expect(decides).toBe(2)

    // 却下は取り消せないため、確認の後に実行する
    const id3 = before.pendingIds[2]
    await page.getByTestId(`ops-reject-${id3}`).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("却下した申込は、元に戻せません。")
    await expect(dialog.getByRole("button", { name: "キャンセル" })).toBeFocused()
    await dialog.getByRole("button", { name: "却下する" }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId(`ops-application-done-${id3}`)).toHaveText("却下しました")
  })

  test("a viewer cannot process applications; the reason is shown next to the actions", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_tanaka"))
    await expect(page.getByTestId("ops-queue-list")).toBeVisible()
    const approve = page.getByTestId("ops-queue-list").getByRole("button", { name: "承認" }).first()
    await expect(approve).toBeDisabled()
    await expect(page.getByTestId("ops-queue").locator('[data-slot="restriction-reason"]')).toBeVisible()
    // 取り込みを始めていない利用者には、キャンセルの操作を置かない
    await expect(page.getByTestId("ops-job-list").getByRole("button", { name: "キャンセル" })).toHaveCount(0)
  })

  test("A → B → A shows only the current organization; a job from a notification is highlighted or reported missing", async ({ page }) => {
    await open(page, "route=dashboard.operational&jobId=job_0005")
    await expect(page.locator('[data-job-id="job_0005"]')).toHaveAttribute("data-focused", "true")
    const panel = await openVerify(page)
    await page.evaluate(() => window.__fdReference!.control.hold("applications.list"))
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_hq")
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("applications.list")
      await c.release({ workspaceId: "ws_hq" })
      await c.release({ workspaceId: "ws_kyushu" })
    })
    const ky = await counts(page, "ws_kyushu")
    await expect(page.getByTestId("ops-queue-list").locator("li")).toHaveCount(ky.pending)
    const onlyHq = await page.evaluate(() => {
      const apps = window.__fdReference!.control.data().applications
      const ky = new Set(apps.filter((a) => a.workspaceId === "ws_kyushu").map((a) => a.companyName))
      return apps.filter((a) => a.workspaceId === "ws_hq" && !ky.has(a.companyName)).map((a) => a.companyName)
    })
    const shown = await page.getByTestId("ops-queue-list").innerText()
    for (const n of onlyHq) expect(shown).not.toContain(n)
    // 九州支店には job_0005 がない：見つからないことを示す
    await expect(page.getByTestId("ops-focus-missing")).toBeVisible()
  })

  test("fits the width on narrow screens (no horizontal page scroll)", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await open(page)
    expect(await noHorizontalScroll(page)).toBe(true)
  })
})

// 保存した画像は、目視で確かめる（preview/screenshots/。Git の管理外）
test.describe("screenshots", { tag: "@webkit" }, () => {
  test("operational dashboard", async ({ page }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    const shot = async (name: string) => page.screenshot({ path: `${dir}/pages-dashboard-${name}.png`, fullPage: true })
    const desktop = info.project.name === "desktop" || info.project.name === "webkit"
    for (const width of desktop ? [1440, 1280] : [0]) {
      if (width) await page.setViewportSize({ width, height: 900 })
      await open(page)
      await shot(`operational${width ? `-${width}` : ""}`)
    }
    if (info.project.name === "desktop") {
      await page.setViewportSize({ width: 320, height: 800 })
      await open(page)
      await shot("operational-320")
      await page.setViewportSize({ width: 1440, height: 900 })
      await open(page)
      await page.evaluate(() => {
        const c = window.__fdReference!.control
        c.setServiceHealth("applications", "outage")
        c.setConnection(false)
      })
      await expect(page.getByTestId("ops-issue-list")).toContainText("サービスに接続できません")
      await shot("operational-outage")
    }
  })
})
