import { join } from "node:path"

import { expect, test, type Locator, type Page } from "@playwright/test"

import { JOB_STEP_MS, type ReferenceBackend } from "../src/reference"
import { OperationalDashboardDiagnostics } from "./operational-dashboard-diagnostics"
import { clickAccepted, openedOverlay } from "./helpers"
import { collectPageErrors } from "./page-errors"

// Operational Dashboard（#/pages-operational-dashboard）の検品。
// 件数は、模擬のバックエンドのデータ（control.data()）から検品の側で数え直して照合する。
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

const BASE = "#/pages-operational-dashboard"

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

/** 要素にフォーカスを移し、キーで押す（ポインターの位置に依存しない） */
async function activate(page: Page, target: Locator, key = "Enter") {
  // 無効（処理中を含む）の間に押したキーは捨てられる。有効になるまで待ってから押す（click の操作の前の確認と同じ）
  await expect(target).toBeEnabled()
  await target.focus()
  await expect(target).toBeFocused()
  await page.keyboard.press(key)
}

const metricValue = (page: Page, testId: string) => page.getByTestId(testId).locator("data").first()
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

type Control = ReferenceBackend["control"]
/** 模擬のバックエンドを、ページの中で操作する */
const control = (page: Page, run: (c: Control) => unknown) => page.evaluate(`(${run})(window.__fdReference.control)`)
const applicationStatus = (page: Page, id: string) => page.evaluate((id) => window.__fdReference!.control.data().applications.find((a) => a.id === id)!.status, id)
const requests = (page: Page, kind: string) => page.evaluate((kind) => window.__fdReference!.control.requests(kind).length, kind)
const settled = async (page: Page) => {
  await expect(page.locator("main [data-status=loading], main [data-slot=skeleton]")).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests().every((r) => r.settled))).toBe(true)
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
}

/**
 * 機能の状態の取得だけが最初に失敗した画面を開く。応答の時間は、seed から作る 0〜200ms の乱数にする（seed は、繰り返しの番号 + 1）。
 * 失敗は、最初の要求の前に設定する（window.__fdReference に代入された時点）
 */
async function openWithoutStatus(page: Page) {
  await page.addInitScript((seed) => {
    let state = seed
    const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
    Object.defineProperty(window, "__fdReference", {
      configurable: true,
      set(backend: ReferenceBackend) {
        Object.defineProperty(window, "__fdReference", { configurable: true, writable: true, value: backend })
        Object.defineProperty(backend.control.latency, "default", { get: () => random() * 200 })
        backend.control.failAlways("system.status", "unavailable")
      },
    })
  }, test.info().repeatEachIndex + 1)
  await open(page)
  await expect(page.getByTestId("ops-issues").getByRole("alert")).toContainText("機能の状態を取得できませんでした")
  await settled(page)
}

/**
 * 機能の状態を取得し直して、成功させる。取得の間、下の領域の内容は外れる（focused も文書から外れ、フォーカスを失う）。
 * meanwhile は、内容が外れている間の出来事。取得に成功した後の再取得では、内容は外れない。続けてもう一度外す場合は、fails で失敗のままにする
 */
async function statusAnswers(page: Page, focused: Locator, meanwhile?: () => Promise<void>, fails = false) {
  const before = (await focused.elementHandle())!
  await focused.focus()
  await expect(focused).toBeFocused()
  if (meanwhile) await control(page, (c) => c.hold("system.status"))
  if (!fails) await control(page, (c) => c.failAlways("system.status", null))
  await control(page, (c) => c.setServiceHealth("imports", "operational"))
  await expect.poll(() => before.evaluate((e) => e.isConnected)).toBe(false)
  if (meanwhile) {
    await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true)
    await meanwhile()
    await control(page, async (c) => {
      c.unhold("system.status")
      await c.release({ kind: "system.status" })
    })
  }
  await expect(page.getByTestId("ops-issues").getByRole("alert")).toHaveCount(fails ? 1 : 0)
  await settled(page)
}

const onBody = (page: Page) => page.evaluate(() => document.activeElement === document.body)

/** 詳細へのリンクがない、最初の申込。「承認」が行の最初の操作になる */
async function firstApproval(page: Page) {
  const id = (await page.getByTestId("ops-queue-list").locator("li:not(:has(a))").first().getAttribute("data-application-id"))!
  return { id, status: await applicationStatus(page, id), approve: page.getByTestId(`ops-approve-${id}`) }
}

async function expectNotDecided(page: Page, id: string, status: string) {
  expect(await requests(page, "applications.decide")).toBe(0)
  expect(await applicationStatus(page, id)).toBe(status)
}

/** 見出しの行の右の、何もない場所を押す（タッチの project では指、ほかはマウス）。フォーカスは body へ移る */
async function pressEmptyPlace(page: Page) {
  const heading = page.locator("main h1")
  await heading.scrollIntoViewIfNeeded()
  const box = (await heading.boundingBox())!
  const [x, y] = [box.x + box.width - 2, box.y + box.height / 2]
  if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  await expect.poll(() => onBody(page)).toBe(true)
}

/** 取り込みの処理 job_0001 を、開いている利用者が始めた、state の処理にする */
async function ownImport(page: Page, state: "unknown" | "running") {
  await page.evaluate((state) => {
    const c = window.__fdReference!.control
    c.data().jobs.find((j) => j.id === "job_0001")!.startedBy = "usr_sato"
    c.setJobState("job_0001", state)
  }, state)
  await expect(page.locator('[data-job-id="job_0001"]')).toHaveAttribute("data-state", state)
  await settled(page)
}

// 修正の前（v0.2.4 の候補 6a90a639 まで）は、内容が戻ると、フォーカスが同じ項目の最初の操作へ移った。申込の行では「却下」から「承認」へ移り、
// 続けて Enter を押すと、確認なしで承認した
test.describe("内容が戻った後のフォーカス", { tag: "@webkit" }, () => {
  test("after the service status answers, the focus is on Reject again, and Enter opens the confirmation instead of approving", async ({ page }) => {
    await openWithoutStatus(page)
    const row = page.getByTestId("ops-queue-list").locator("li:not(:has(a))").first()
    const id = (await row.getAttribute("data-application-id"))!
    const reject = page.getByTestId(`ops-reject-${id}`)
    const status = await applicationStatus(page, id)
    await statusAnswers(page, reject)
    await expect(reject).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("alertdialog")).toContainText("却下した申込は、元に戻せません。")
    expect(await requests(page, "applications.decide")).toBe(0)
    expect(await applicationStatus(page, id)).toBe(status)
  })

  // 申込の行の操作は、詳細へのリンク、承認、却下の順。処理の行の操作は、状態を確認、結果へのリンク、キャンセルの順。
  // 「詳細へのリンク」だけは行の最初の操作のため、修正の前も同じ操作へ戻った。ほかは、最初の操作へ移った
  const controls = [
    { name: "Approve of an application with a link", job: null, control: (page: Page) => page.getByTestId("ops-queue-list").locator("li:has(a)").first().getByRole("button", { name: "承認" }) },
    { name: "the check of a job with an unknown result", job: "unknown", control: (page: Page) => page.locator('[data-job-id="job_0001"]').getByRole("button", { name: "状態を確認" }) },
    { name: "the link of an application", job: null, control: (page: Page) => page.getByTestId("ops-queue-list").locator("li:has(a)").first().getByRole("link") },
    { name: "Reject of an application with a link", job: null, control: (page: Page) => page.getByTestId("ops-queue-list").locator("li:has(a)").first().getByRole("button", { name: "却下" }) },
    { name: "the link of a job with an unknown result", job: "unknown", control: (page: Page) => page.locator('[data-job-id="job_0001"]').getByRole("link") },
    { name: "Cancel of a running job", job: "running", control: (page: Page) => page.locator('[data-job-id="job_0001"]').getByRole("button", { name: "キャンセル" }) },
  ] as const
  for (const { name, job, control: locate } of controls)
    test(`after the service status answers, the focus is on ${name} again`, async ({ page }) => {
      await openWithoutStatus(page)
      if (job) await ownImport(page, job)
      await statusAnswers(page, locate(page))
      await expect(locate(page)).toBeFocused()
    })

  test("when the control is gone after the content returns, the focus is on the name of the item, and Enter changes nothing", async ({ page }) => {
    await openWithoutStatus(page)
    const row = page.getByTestId("ops-queue-list").locator("li:has(a)").first()
    const id = (await row.getAttribute("data-application-id"))!
    const application = page.getByTestId("ops-queue-list").locator(`li[data-application-id="${id}"]`)
    const status = await applicationStatus(page, id)
    // 顧客が削除された申込には、詳細へのリンクがない。残る操作は、承認と却下
    await statusAnswers(page, application.getByRole("link"), async () => {
      await page.evaluate((id) => {
        const c = window.__fdReference!.control
        c.deleteCustomer(c.data().applications.find((a) => a.id === id)!.customerId!)
      }, id)
    })
    await expect(application.getByRole("link")).toHaveCount(0)
    await expect(application.locator("[data-item-title]")).toBeFocused()
    await page.keyboard.press("Enter")
    await settled(page)
    expect(await requests(page, "applications.decide")).toBe(0)
    expect(await applicationStatus(page, id)).toBe(status)
  })

  test("when the state of a job changes while the content is away, the focus is on the name of the job, and Enter changes nothing", async ({ page }) => {
    await openWithoutStatus(page)
    const job = page.locator('[data-job-id="job_0001"]')
    await ownImport(page, "unknown")
    const check = job.getByRole("button", { name: "状態を確認" })
    // 「状態を確認」の代わりに、結果へのリンクとキャンセルが残る
    await statusAnswers(page, check, async () => {
      await control(page, (c) => c.setJobState("job_0001", "running"))
    })
    await expect(job.getByRole("button", { name: "キャンセル" })).toBeVisible()
    await expect(check).toHaveCount(0)
    await expect(job.locator("[data-slot=job-name]")).toBeFocused()
    const url = page.url()
    await page.keyboard.press("Enter")
    await settled(page)
    expect(await requests(page, "jobs.cancel")).toBe(0)
    expect(page.url()).toBe(url)
  })

  test("when another user processed the application while the content is away, the focus is on the result", async ({ page }) => {
    await openWithoutStatus(page)
    const id = (await page.getByTestId("ops-queue-list").locator("li:not(:has(a))").first().getAttribute("data-application-id"))!
    await statusAnswers(page, page.getByTestId(`ops-reject-${id}`), async () => {
      await page.evaluate((id) => {
        const c = window.__fdReference!.control
        c.data().applications.find((a) => a.id === id)!.status = "approved"
        c.receiveApplications("ws_hq", ["株式会社けんぴん"])
      }, id)
    })
    await expect(page.getByTestId(`ops-application-done-${id}`)).toBeFocused()
  })

  test("a control that the reader chooses while the content is away keeps the focus", async ({ page }) => {
    await openWithoutStatus(page)
    const reject = page.getByTestId("ops-queue-list").getByRole("button", { name: "却下" }).first()
    await statusAnswers(page, reject, () => page.getByTestId("ops-auto").focus())
    await expect(reject).toBeVisible()
    await expect(page.getByTestId("ops-auto")).toBeFocused()
  })

  test("after the service status answers, the focus is on the check of an application with an unknown result again", async ({ page }) => {
    await openWithoutStatus(page)
    const row = page.getByTestId("ops-queue-list").locator("li:has(a)").first()
    const id = (await row.getAttribute("data-application-id"))!
    await control(page, (c) => c.failNext("applications.decide", "network-before", 1))
    await activate(page, page.getByTestId(`ops-approve-${id}`))
    const check = page.getByTestId(`ops-application-check-${id}`)
    await expect(check).toBeVisible()
    await settled(page)
    await statusAnswers(page, check)
    await expect(check).toBeFocused()
  })

  // 一覧の外へ移ったか、一覧の外を押した利用者は、「承認」を選んでいない。修正の前（3ec85f71 まで）は、一覧が外れている間に離れても、
  // 一覧が「承認」を覚えたままで、フォーカスが body にある次の描画で「承認」へ移り、続くキーで、確認なしで承認した
  test("a reader who left while the content was away and then chose the link of a job is not taken to Approve when the status loads again", async ({ page }) => {
    await openWithoutStatus(page)
    const { id, status, approve } = await firstApproval(page)
    await statusAnswers(page, approve, () => page.getByTestId("ops-auto").focus(), true)
    await expect(page.getByTestId("ops-auto")).toBeFocused()
    const link = page.locator("[data-job-id]").getByRole("link").first()
    await statusAnswers(page, link)
    await expect(link).toBeFocused()
    await page.keyboard.press("Enter")
    await settled(page)
    await expectNotDecided(page, id, status)
  })

  test("a reader who left while the content was away and then pressed an empty place is not taken to Approve by new data", async ({ page }) => {
    await openWithoutStatus(page)
    const { id, status, approve } = await firstApproval(page)
    await statusAnswers(page, approve, () => page.getByTestId("ops-auto").focus())
    await pressEmptyPlace(page)
    await control(page, (c) => c.receiveApplications("ws_hq", ["株式会社けんぴん"]))
    await expect(page.getByTestId("ops-show-new-applications")).toBeVisible()
    await settled(page)
    await expect.poll(() => onBody(page)).toBe(true)
    await page.keyboard.press("Space")
    await settled(page)
    await expectNotDecided(page, id, status)
  })

  test("a reader who pressed an empty place while the content was away is not taken to Approve when it returns", async ({ page }) => {
    await openWithoutStatus(page)
    const { id, status, approve } = await firstApproval(page)
    await statusAnswers(page, approve, () => pressEmptyPlace(page))
    await expect(approve).toBeVisible()
    expect(await onBody(page)).toBe(true)
    await page.keyboard.press("Space")
    await settled(page)
    await expectNotDecided(page, id, status)
  })

  // 移った先の要素も消えると、一覧が戻るときのフォーカスは body にある。描画の後にフォーカスの場所を見るだけでは、離れたことが分からない
  test("a reader who left for a control that also disappeared is not taken to Approve when the content returns", async ({ page }) => {
    await openWithoutStatus(page)
    const { id, status, approve } = await firstApproval(page)
    await statusAnswers(page, approve, () =>
      // 製品がこの画面の外に置く、消える操作（通知の「閉じる」など）の代わり
      page.evaluate(() => {
        const button = document.createElement("button")
        document.body.append(button)
        button.focus()
        if (document.activeElement !== button) throw new Error("the button did not get the focus")
        button.remove()
      })
    )
    await expect(approve).toBeVisible()
    expect(await onBody(page)).toBe(true)
    await page.keyboard.press("Enter")
    await settled(page)
    await expectNotDecided(page, id, status)
  })

  // 一覧が戻る前に押し始めたキーは、押し続けても、戻った操作を実行しない（PressOrigin）。離した後に押し直すと、利用者が選んだ操作を実行する
  for (const key of ["Enter", "Space"])
    test(`${key} held since before the content returned does not approve; a new press does`, async ({ page }) => {
      await openWithoutStatus(page)
      const { id, status, approve } = await firstApproval(page)
      await statusAnswers(page, approve, () => page.keyboard.down(key))
      await expect(approve).toBeFocused()
      for (let i = 0; i < 5; i++) await page.keyboard.down(key)
      await page.keyboard.up(key)
      await settled(page)
      await expectNotDecided(page, id, status)
      await expect(approve).toBeFocused()
      await page.keyboard.press(key)
      await expect.poll(() => applicationStatus(page, id)).toBe("approved")
    })

  test("after a check of the permissions and a late service status, the focus is on Reject again", async ({ page }) => {
    await openWithoutStatus(page)
    const id = (await page.getByTestId("ops-queue-list").locator("li:not(:has(a))").first().getAttribute("data-application-id"))!
    const reject = page.getByTestId(`ops-reject-${id}`)
    const before = (await reject.elementHandle())!
    await reject.focus()
    await control(page, (c) => c.setRolePermissions("rol_hq_viewer", ["analytics.view"]))
    await expect.poll(() => before.evaluate((e) => e.isConnected)).toBe(false)
    await expect(page.getByTestId("ops-issues").getByRole("alert")).toBeVisible()
    await settled(page)
    // 確認の後は、RecheckReturn が戻す（修正の前も同じ）
    await expect(reject).toBeFocused()
    // その後に機能の状態が届くと、useFocusKeeper が戻す
    await statusAnswers(page, reject)
    await expect(reject).toBeFocused()
    expect(await requests(page, "applications.decide")).toBe(0)
  })
})

test.describe("Operational Dashboard", { tag: "@webkit" }, () => {
  test("puts issues first: an unknown result before a partial failure; business results and job counts are separate", async ({ page }) => {
    await open(page)
    const issues = page.getByTestId("ops-issue-list").locator("li")
    await expect(issues).toHaveCount(2)
    await expect(issues.nth(0)).toHaveAttribute("data-severity", "critical")
    await expect(issues.nth(0)).toContainText("11 月分の請求データの再作成の結果を確認できません")
    // 説明は、もう一度実行してよいかだけ（結果が分からないことは題名で示し、繰り返さない）
    await expect(issues.nth(0)).toContainText("もう一度実行せずに、状態を確認してください。")
    await expect(issues.nth(0)).not.toContainText("処理が終わったかどうかが分かりません")
    await expect(issues.nth(1)).toHaveAttribute("data-severity", "warning")
    await expect(issues.nth(1)).toContainText("一部が失敗しました")
    // 結果が不明は、失敗と示さない
    await expect(issues.nth(0)).not.toContainText("失敗")
    // 正常な機能は一覧にしない
    await expect(page.getByTestId("ops-issues")).not.toContainText("正常")
    const c = await counts(page, "ws_hq")
    await expect(metricValue(page, "ops-pending")).toHaveAttribute("value", String(c.pending))
    const jobs = page.getByTestId("ops-job-counts")
    // システムの処理は、見出しで申込の処理の実績と分ける。説明の文と「確認が必要」の内訳の文は置かない
    await expect(jobs.getByRole("heading", { level: 3, name: "システムの処理" })).toBeVisible()
    await expect(jobs).not.toContainText("申込の処理の実績には含めません")
    await expect(jobs).not.toContainText("失敗、一部の失敗、結果を確認できない処理")
    await expect(jobs.locator("data").nth(0)).toHaveAttribute("value", String(c.running))
    await expect(jobs.locator("data").nth(1)).toHaveAttribute("value", String(c.queued))
    await expect(jobs.locator("data").nth(2)).toHaveAttribute("value", String(c.needsReview))
    // 目標、実際の進捗、業務時間の経過を、別の文で示す。経過に比例すると仮定した目安の件数は示さない（目標に対する割合と経過の割合から分かる）
    await expect(page.getByTestId("ops-processed").locator('[data-slot="metric-target"]')).toContainText("1 日の目標 12件")
    await expect(page.getByTestId("ops-business-hours")).toHaveText(/^業務時間（.+）の経過：\d+%$/)
    await expect(page.getByTestId("ops-pace")).toHaveCount(0)
    // 集計の時刻は、ヘッダーの更新の時刻で 1 回だけ示す（領域の説明と業務時間の経過の文で繰り返さない）
    await expect(page.getByTestId("ops-updated")).toContainText("10:00")
    await expect(page.getByTestId("ops-workload")).not.toContainText("11/25（今日）、10:00時点")
    await expect(page.getByTestId("ops-business-hours")).not.toContainText("時点")
    // 直近の日ごとの件数：何の件数かをグラフの名前で示し、系列は凡例で示す。説明は、集計の途中の日がある場合だけ
    const daily = page.getByTestId("ops-daily")
    await expect(daily.locator('[data-slot="daily-bars-title"]')).toHaveText("直近 7 日の申込の件数")
    await expect(daily.locator('[data-slot="daily-bars-description"]')).toHaveText("今日は集計の途中です。")
    await expect(daily).not.toContainText("日ごとに、受け付けた件数と処理した件数を示します")
    // 模擬のデータであることは、ほかの Pages と同じく検証用の操作で示す。ヘッダーで見出しを言い換えない
    await expect(page.getByTestId("operational-dashboard").locator('[data-slot="page-header-description"]')).toHaveCount(0)
    await expect(page.getByTestId("reference-verify").locator("summary")).toContainText("模擬のデータ")
    // DOM の順：対応が必要な事項 → 今日の処理 → 処理を待っている申込 → 処理の状況
    const order = await page.locator('[data-testid="ops-issues"], [data-testid="ops-workload"], [data-testid="ops-queue"], [data-testid="ops-jobs"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))
    expect(order).toEqual(["ops-issues", "ops-workload", "ops-queue", "ops-jobs"])
  })

  test.describe("connection diagnostics", () => {
    const recorders = new WeakMap<object, OperationalDashboardDiagnostics>()

    test.afterEach(async ({}, info) => {
      await recorders.get(info)?.finish(info)
    })

    test("an unconfirmed connection is not shown as normal; offline is an issue and blocks processing", async ({ page, context }, info) => {
      const diagnostics = new OperationalDashboardDiagnostics(page, context)
      recorders.set(info, diagnostics)
      await diagnostics.start()
      const step = diagnostics.step.bind(diagnostics)
      await step("open blank page", () => page.goto("about:blank"))
      await step("open Operational Dashboard", () => page.goto(`/${BASE}`))
      await step("wait for reference backend", () => page.waitForFunction(() => window.__fdReference !== undefined))
      await step("observe connection and probe state", () => diagnostics.observe())
      // 本社営業部の最初の描画と、最初の疎通の確認が終わってから、九州支店の確認を保留し、検証用の操作を押す。
      // 描画の途中に押すと、押してから離すまでの間に配置が変わり、離す位置が summary の外になって開かない（WebKit で発生）。
      // 接続の表示（ops-connection）がないことは、描画の前にも成り立つため、確認が終わった根拠にしない。
      // - 描画：4 つの領域（AnalysisRegion）の data-status が ready（取得を終えて内容を描画した）
      // - 疎通の確認：data-connection が online（接続を確認できた）。この画面の online は、
      //   疎通の確認（system.probe）の成功でだけ決まる（製品の要求の成功では online にしない）
      // - 要求の記録：疎通の確認の要求がすべて完了している（保留の前に送られ、後から完了して配置を変える確認が残っていない）
      await step("wait for initial dashboard", async () => {
        for (const region of ["ops-issues", "ops-workload", "ops-queue", "ops-jobs"]) await expect(page.getByTestId(region)).toHaveAttribute("data-status", "ready")
        await expect(page.getByTestId("operational-dashboard")).toHaveAttribute("data-connection", "online")
      })
      await step("wait for initial probe settled", () =>
        expect
          .poll(() =>
            page.evaluate(() => {
              const probes = window.__fdReference!.control.requests("system.probe")
              return probes.length > 0 && probes.every((p) => p.settled)
            })
          )
          .toBe(true)
      )
      // 九州支店（対応が必要な事項がない組織）で、疎通の確認を保留する
      await step("hold system.probe", () => page.evaluate(() => window.__fdReference!.control.hold("system.probe")))
      const panel = await step("open verification panel", () => openVerify(page))
      await step("select workspace ws_kyushu", () => panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu"))
      await step("wait for job list", () => expect(page.getByTestId("ops-job-list")).toBeVisible())
      await step("expect connection checking", () => expect(page.getByTestId("ops-connection")).toHaveText("接続を確認中"))
      await step("expect unverified indicator", () => expect(page.getByTestId("ops-unverified")).toBeVisible())
      await step("expect no empty issues state", () => expect(page.getByTestId("ops-no-issues")).toHaveCount(0))
      await step("unhold and release system.probe", () => page.evaluate(async () => {
        const c = window.__fdReference!.control
        c.unhold("system.probe")
        await c.release({})
      }))
      await step("expect no issues after probe", () => expect(page.getByTestId("ops-no-issues")).toHaveText("対応が必要な事項はありません。"))
      await step("expect connection indicator absent", () => expect(page.getByTestId("ops-connection")).toHaveCount(0))
      // 接続を失う：題名の右の確保した場所に示し（一覧に行を加えない）、処理の操作を止める（佐藤は、九州支店では閲覧者のため、本社営業部で確かめる）
      await step("select workspace ws_hq", () => panel.getByTestId("reference-verify-workspace").selectOption("ws_hq"))
      await step("expect approval enabled before offline", () => expect(page.getByTestId("ops-queue-list").getByRole("button", { name: "承認" }).first()).toBeEnabled())
      await step("request offline connection", () => page.evaluate(() => window.__fdReference!.control.setConnection(false)))
      await step("expect offline connection indicator", () => expect(page.getByTestId("ops-connection")).toHaveText("接続できません"))
      await step("expect connection absent from the issue list", () => expect(page.getByTestId("ops-issue-list")).not.toContainText("サービスに接続できません"))
      await step("open connection detail", () => page.getByTestId("ops-connection").click())
      await step("expect connection detail and retry", async () => {
        await expect(page.getByTestId("ops-state-detail")).toContainText("サービスに接続できません")
        await expect(page.getByTestId("ops-state-detail")).toContainText("接続を確認するまで、処理の操作はできません。")
        await expect(page.getByTestId("ops-state-detail").getByRole("button", { name: "再接続を試す" })).toBeEnabled()
      })
      await step("expect offline reason association", () => expect(page.getByTestId("ops-issue-check-job_0005")).toHaveAccessibleDescription("接続できないため、処理できません。接続を確かめてから、もう一度操作してください。"))
      const approve = page.getByTestId("ops-queue-list").getByRole("button", { name: "承認" }).first()
      await step("expect approval disabled offline", () => expect(approve).toBeDisabled())
      await step("request online connection", () => page.evaluate(() => window.__fdReference!.control.setConnection(true)))
      await step("expect connection detail closed", () => expect(page.getByTestId("ops-state-detail")).toHaveCount(0))
      await step("expect connection state absent", () => expect(page.getByTestId("ops-connection")).toHaveCount(0))
      await step("expect approval enabled after online", () => expect(approve).toBeEnabled())
    })
  })

  test("a partial outage affects only its region; other regions keep working", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.setServiceHealth("applications", "outage"))
    // 機能の問題は、題名の右の確保した場所に示し、影響を Popover に置く（一覧に行を加えない）
    await expect(page.getByTestId("ops-service-state")).toHaveText("機能の問題 1件")
    await page.getByTestId("ops-service-state").click()
    await expect(page.getByTestId("ops-service-issues")).toContainText("申込：停止中")
    await page.keyboard.press("Escape")
    // 前に取得した申込は残し、現在の一覧ではないことを見出しの右に示し、処理を止める
    const queue = page.getByTestId("ops-queue")
    const approve = page.getByTestId("ops-queue-list").getByRole("button", { name: "承認" }).first()
    await expect(queue.locator("[data-slot=analysis-region-refresh-failed]")).toHaveText("更新停止")
    await expect(queue.getByRole("alert")).toContainText("申込を利用できないため、処理を待っている申込を更新していません")
    await expect(approve).toHaveAttribute("aria-disabled", "true")
    await expect(approve).toHaveAccessibleDescription("申込を利用できないため、操作できません。")
    await expect(page.getByTestId("ops-job-list")).toBeVisible()
    await expect(page.getByTestId("ops-job-check-job_0005")).toBeEnabled()
    await expect(page.getByTestId("ops-workload").getByTestId("ops-pending")).toBeVisible()
    // 影響を開いたまま回復したら、閉じて、フォーカスをページのタイトルへ移す
    await page.getByTestId("ops-service-state").click()
    await expect(page.getByTestId("ops-service-issues").getByRole("listitem")).toHaveCount(1)
    await page.evaluate(() => window.__fdReference!.control.setServiceHealth("applications", "operational"))
    await expect(page.getByTestId("ops-state-detail")).toHaveCount(0)
    await expect(page.getByTestId("operational-dashboard").locator("h1")).toBeFocused()
    await expect(page.getByTestId("ops-service-state")).toBeHidden()
    await expect(approve).toBeEnabled()
    await expect(queue.locator("[data-slot=analysis-region-refresh-failed]")).toBeHidden()
  })

  test("an unknown job is queried, not re-run; the result is shown after the server confirms it", async ({ page }) => {
    await open(page)
    const item = page.locator('[data-job-id="job_0005"]')
    await expect(item).toHaveAttribute("data-state", "unknown")
    await expect(item).toContainText("処理を確認できた件数 212 / 380件（残りの結果は不明）")
    await item.getByRole("button", { name: "状態を確認" }).click()
    await expect(item).toContainText("10:00 に確認しました。まだ結果を確認できません。")
    const kinds = await page.evaluate(() => window.__fdReference!.control.requests().map((r) => r.kind))
    expect(kinds).toContain("jobs.get")
    expect(kinds.filter((k) => k.startsWith("imports.start") || k.startsWith("imports.retry"))).toEqual([])
    // 自動の更新を止めてから、サーバーの状態を変える（取得し直した結果ではなく、状態の確認で分かることを確かめる）
    await page.getByTestId("ops-auto").click()
    await page.evaluate(() => window.__fdReference!.control.setJobState("job_0005", "succeeded"))
    await expect(item).toHaveAttribute("data-state", "unknown")
    await item.getByRole("button", { name: "状態を確認" }).click()
    await expect(item).toHaveAttribute("data-state", "succeeded")
    // 状態が変わった後に、前の確認の文を残さない
    await expect(item).not.toContainText("まだ結果を確認できません")
    await expect(page.getByTestId("ops-issue-list").locator("li")).toHaveCount(1)
  })

  test("new jobs are held; a cancel request is not shown as stopped until the server stops the job", async ({ page }) => {
    await open(page)
    const firstJob = page.locator("[data-job-id]").first()
    await firstJob.scrollIntoViewIfNeeded()
    const before = await firstJob.boundingBox()
    await page.evaluate(() =>
      window.__fdReference!.api.imports.start(
        { userId: "usr_sato", workspaceId: "ws_hq" },
        { rows: Array.from({ length: 20 }, (_, i) => ({ row: i + 2, values: { name: `検品の会社 ${i}` } })), options: { duplicates: "skip", mode: "partial", fileName: "check.csv" } },
        { operationId: "op_test_import" }
      )
    )
    // 新しい処理は、一覧へすぐに差し込まない（一覧の先頭に入る処理でも、表示中の項目の位置は動かない）
    const show = page.getByTestId("ops-show-new-jobs")
    await expect(show).toHaveText("新着 1件を表示")
    await expect(page.getByTestId("ops-live")).toHaveText("新しいシステムの処理が 1件あります")
    await expect(page.getByTestId("ops-job-list").locator("li[data-job-id]")).toHaveCount(5)
    // 新しい処理の知らせによる取得し直しが終わった後に比べる（取得の間の「更新中」の表示は、Analysis Region の仕様で、狭い画面では行が増える）
    for (const id of ["ops-workload", "ops-queue", "ops-jobs"]) await expect(page.getByTestId(id)).not.toHaveAttribute("aria-busy", "true")
    // 縦の位置を比べる（描画の端数の差は 1px まで許す）
    expect(Math.abs((await firstJob.boundingBox())!.y - before!.y)).toBeLessThanOrEqual(1)
    await show.click()
    await expect(page.getByTestId("ops-job-list").locator("li[data-job-id]")).toHaveCount(6)
    const item = page.getByTestId("ops-job-list").locator("li[data-job-id]").first()
    await expect(item).toContainText("顧客の取り込み（check.csv）")
    // 押したボタンがなくなるため、加えた項目の操作へフォーカスを移す
    await expect(item).toBeFocused()
    // キャンセルの要求が届かなかった（結果が不明）：処理が続いているため、もう一度キャンセルできる（同じ要求として送り直す）
    await page.evaluate(() => window.__fdReference!.control.failNext("jobs.cancel", "network-before", 1))
    await clickAccepted(item.getByRole("button", { name: "キャンセル" }))
    await expect(item).toContainText("キャンセルの要求が届いたかを確認できません")
    await expect(item).toHaveAttribute("data-state", "queued")
    await clickAccepted(item.getByRole("button", { name: "キャンセル" }))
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
    await first.scrollIntoViewIfNeeded()
    await first.focus()
    const scrollBefore = await page.evaluate(() => window.scrollY)
    await page.evaluate(() => window.__fdReference!.control.receiveApplications("ws_hq", ["株式会社けんぴん"]))
    await expect(page.getByTestId("ops-show-new-applications")).toHaveText("新着 1件を表示")
    await expect(list.locator("li")).toHaveCount(before.pending)
    await expect(first).toBeFocused()
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore)
    // 業務の件数は、その場で書き換える
    await expect(metricValue(page, "ops-pending")).toHaveAttribute("value", String(before.pending + 1))
    await page.getByTestId("ops-show-new-applications").click()
    await expect(list.locator("li")).toHaveCount(before.pending + 1)
    await expect(list.locator("li").last()).toContainText("株式会社けんぴん")
    // 加えた行の名前へフォーカスを移す（取り消せない処理のボタンに、読む前にフォーカスを置かない）
    await expect(list.locator("li").last().locator("[data-item-title]")).toBeFocused()

    // 承認：結果が確定したら、行に結果を示す（行を消さない）。処理した件数が増える
    const id = before.pendingIds[0]
    const processedBefore = Number(await metricValue(page, "ops-processed").getAttribute("value"))
    await clickAccepted(page.getByTestId(`ops-approve-${id}`))
    await expect(page.getByTestId(`ops-application-done-${id}`)).toHaveText("承認しました")
    // 押したボタンの代わりに、結果へフォーカスを移す。結果は読み上げの領域で伝える
    await expect(page.getByTestId(`ops-application-done-${id}`)).toBeFocused()
    await expect(page.getByTestId("ops-live")).toContainText("承認しました")
    await expect(metricValue(page, "ops-processed")).toHaveAttribute("value", String(processedBefore + 1))

    // 結果が不明：再実行せず、同じ operationId で照会する（自動の更新を止め、取得し直した結果で分かる前に照会する）
    await page.getByTestId("ops-auto").click()
    const id2 = before.pendingIds[1]
    await page.evaluate(() => window.__fdReference!.control.failNext("applications.decide", "network-after", 1))
    await clickAccepted(page.getByTestId(`ops-approve-${id2}`))
    await expect(page.getByTestId(`ops-application-unknown-${id2}`)).toBeVisible()
    await expect(page.getByTestId(`ops-approve-${id2}`)).toHaveCount(0)
    // この画面で送った処理の結果が不明：対応が必要な事項の先頭（重大）にも示す
    await expect(page.getByTestId("ops-issue-list").locator(`li[data-issue-id="item:${id2}"]`)).toHaveAttribute("data-severity", "critical")
    await clickAccepted(page.getByTestId(`ops-application-check-${id2}`))
    await expect(page.getByTestId(`ops-application-done-${id2}`)).toHaveText("承認しました")
    const decides = await page.evaluate(() => window.__fdReference!.control.requests().filter((r) => r.kind === "applications.decide").length)
    expect(decides).toBe(2)

    // 却下は取り消せないため、確認の後に実行する。確認をやめた場合は、押した却下のボタンへフォーカスを戻す
    const id3 = before.pendingIds[2]
    await clickAccepted(page.getByTestId(`ops-reject-${id3}`))
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("却下した申込は、元に戻せません。")
    await expect(dialog.getByRole("button", { name: "キャンセル" })).toBeFocused()
    await dialog.getByRole("button", { name: "キャンセル" }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId(`ops-reject-${id3}`)).toBeFocused()
    await clickAccepted(page.getByTestId(`ops-reject-${id3}`))
    await dialog.getByRole("button", { name: "却下する" }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId(`ops-application-done-${id3}`)).toHaveText("却下しました")
    // 確認を閉じた後は、押した却下のボタンの代わりに、同じ行の結果へフォーカスを移す
    await expect(page.getByTestId(`ops-application-done-${id3}`)).toBeFocused()
  })

  test("a rejection whose request did not arrive can be checked and rejected again", async ({ page }) => {
    await open(page)
    const id = (await counts(page, "ws_hq")).pendingIds[0]
    // 届かなかった（処理されていない）要求：結果は不明として扱い、状態を確認するまで、もう一度送らない
    await page.evaluate(() => window.__fdReference!.control.failNext("applications.decide", "network-before", 1))
    await clickAccepted(page.getByTestId(`ops-reject-${id}`))
    const dialog = page.getByRole("alertdialog")
    await dialog.getByRole("button", { name: "却下する" }).click()
    await expect(dialog).toContainText("処理されたかを確認できません")
    await dialog.getByRole("button", { name: "閉じる" }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId(`ops-application-unknown-${id}`)).toBeVisible()
    await expect(page.getByTestId(`ops-reject-${id}`)).toHaveCount(0)
    // 確認すると、処理されていなかったことが分かる。知らせを示し、処理の操作を戻す
    await clickAccepted(page.getByTestId(`ops-application-check-${id}`))
    await expect(page.getByTestId(`ops-application-notice-${id}`)).toHaveText("処理されていませんでした。もう一度処理できます。")
    await expect(page.getByTestId(`ops-application-notice-${id}`)).toBeFocused()
    // もう一度却下できる（前の確認の状態を持ち越さない）
    await clickAccepted(page.getByTestId(`ops-reject-${id}`))
    await expect(dialog.getByRole("button", { name: "却下する" })).toBeVisible()
    await dialog.getByRole("button", { name: "却下する" }).click()
    await expect(page.getByTestId(`ops-application-done-${id}`)).toHaveText("却下しました")
  })

  test("when the last issue is resolved, focus moves to the region heading instead of the page body", async ({ page }) => {
    await open(page)
    await page.getByTestId("ops-auto").click()
    // 一部が失敗した取り込みを、事項の対象から外す（自動の更新を止めているため、表示は変わらない）
    await page.evaluate(() => window.__fdReference!.control.setJobState("job_0001", "cancelled"))
    await page.getByTestId("ops-refresh").click()
    await expect(page.getByTestId("ops-issue-list").locator("li")).toHaveCount(1)
    await page.evaluate(() => window.__fdReference!.control.setJobState("job_0005", "succeeded"))
    const check = page.getByTestId("ops-issue-check-job_0005")
    await check.click()
    await expect(page.getByTestId("ops-no-issues")).toBeVisible()
    await expect(page.getByTestId("ops-issues").getByRole("heading", { level: 2 })).toBeFocused()
  })

  test("while the connection is not confirmed, processing is blocked with the reason as the description of the actions", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("ops-queue-list").getByRole("button", { name: "承認" }).first()).toBeEnabled()
    // 疎通の確認を保留し、確かめ直させる（組織を切り替えて戻ると、接続先が変わり、確認をやり直す）
    await page.evaluate(() => window.__fdReference!.control.hold("system.probe"))
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_hq")
    await expect(page.getByTestId("ops-connection")).toHaveText("接続を確認中")
    const approve = page.getByTestId("ops-queue-list").getByRole("button", { name: "承認" }).first()
    await expect(approve).toHaveAttribute("aria-disabled", "true")
    // 理由は、見える行にせず、止めた操作の説明にする（押したときの表示は pages-temporary-reason.spec.ts で確かめる）
    const reason = "接続を確認しています。確認できるまで、処理できません。"
    await expect(approve).toHaveAccessibleDescription(reason)
    const jobCheck = page.getByTestId("ops-job-list").getByRole("button", { name: /状態を確認/ })
    await expect(jobCheck).toHaveAccessibleDescription(reason)
    await expect(jobCheck).toHaveAttribute("aria-disabled", "true")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("system.probe")
      await c.release({})
    })
    await expect(approve).toBeEnabled()
    await expect(page.getByTestId("ops-block-reason")).toHaveCount(0)
  })

  test("when the job list cannot be fetched, the page does not claim that nothing needs attention", async ({ page }) => {
    await open(page)
    const panel = await openVerify(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("jobs.list", "unavailable", 1))
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await expect(page.getByTestId("ops-issues").getByRole("alert")).toContainText("システムの処理の状況を取得できませんでした")
    await expect(page.getByTestId("ops-unverified")).toBeVisible()
    await expect(page.getByTestId("ops-no-issues")).toHaveCount(0)
    await page.getByTestId("ops-issues").getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("ops-no-issues")).toBeVisible()
  })

  test("a held new job whose result becomes unknown is listed as an issue before it is shown", async ({ page }) => {
    await open(page)
    const job = await page.evaluate(async () => {
      const r = await window.__fdReference!.api.imports.start(
        { userId: "usr_sato", workspaceId: "ws_hq" },
        { rows: [{ row: 2, values: { name: "検品の会社" } }], options: { duplicates: "skip", mode: "partial", fileName: "held.csv" } },
        { operationId: "op_test_held" }
      )
      return r.outcome === "succeeded" ? r.value.id : null
    })
    expect(job).not.toBeNull()
    await expect(page.getByTestId("ops-show-new-jobs")).toBeVisible()
    await page.evaluate((id) => window.__fdReference!.control.setJobState(id, "unknown"), job!)
    const issue = page.getByTestId("ops-issue-list").locator(`li[data-issue-id="job:${job}"]`)
    await expect(issue).toHaveAttribute("data-severity", "critical")
    await clickAccepted(issue.getByRole("button", { name: "一覧に加えて確かめる" }))
    await expect(page.locator(`[data-job-id="${job}"]`)).toHaveAttribute("data-state", "unknown")
  })

  test("a job outside the newest 50 is checked from the issues, added to the list, and updated on every check", async ({ page }) => {
    await open(page)
    // この検品は、ポインターではなくキーボードで操作する（処理を 50 件作った後の長い画面で、WebKit で押す位置の要素の判定が
    // 失敗したことがある。座標が NaN のポインターのイベントと同時だったため、環境の事象と推定している。再現はしていない）
    // 新しい処理を 50 件作り、結果が不明の job_0005 を、一覧（新しい順の 50 件）の外に出す
    await page.evaluate(async () => {
      const r = window.__fdReference!
      for (let i = 0; i < 50; i++) {
        await r.api.imports.start({ userId: "usr_sato", workspaceId: "ws_hq" }, { rows: [{ row: 2, values: { name: `検品の会社 ${i}` } }], options: { duplicates: "skip", mode: "partial", fileName: `bulk-${i}.csv` } }, { operationId: `op_test_bulk_${i}` })
      }
    })
    await activate(page, page.getByTestId("ops-refresh"))
    await expect(page.getByTestId("ops-show-new-jobs")).toHaveText("新着 50件を表示")
    // 一覧の外でも、対応が必要な事項に含める
    const issue = page.getByTestId("ops-issue-list").locator('li[data-issue-id="job:job_0005"]')
    await expect(issue).toHaveAttribute("data-severity", "critical")
    await activate(page, page.getByTestId("ops-auto"), " ")
    await expect(page.getByTestId("ops-auto")).not.toBeChecked()
    // 事項の「状態を確認」：一覧に加え、結果の場所を示す
    await activate(page, issue.getByRole("button", { name: /状態を確認/ }))
    const item = page.locator('[data-job-id="job_0005"]')
    await expect(item).toContainText("10:00 に確認しました。まだ結果を確認できません。")
    await expect(issue).toContainText("確認の結果は、システムの処理の状況に示しています")
    // 1 回目の確認に伴う一覧の取得し直しが終わってから、サーバーの状態を変える（取得し直しが変更の後の状態を取得すると、2 回目の確認の前に表示が変わり、確認のボタンがなくなる）
    await expect(page.getByTestId("ops-jobs")).not.toHaveAttribute("aria-busy", "true")
    // 2 回目の確認：その場で最新の状態に更新する（自動の更新を止めていても）
    await page.evaluate(() => window.__fdReference!.control.setJobState("job_0005", "cancelled"))
    await activate(page, item.getByRole("button", { name: /状態を確認/ }))
    await expect(item).toHaveAttribute("data-state", "cancelled")
    await expect(issue).toHaveCount(0)
    // 一覧の外の処理の取得が 1 件失敗しても、一覧の全体の更新を失敗にしない
    const failedGets = () => page.evaluate(() => window.__fdReference!.control.requests("jobs.get").length)
    const before = await failedGets()
    await page.evaluate(() => window.__fdReference!.control.failNext("jobs.get", "unavailable", 1))
    await activate(page, page.getByTestId("ops-refresh"))
    // 一覧の外の処理の取得の要求が、実際に送られた（失敗を起こす設定が使われた）
    await expect.poll(failedGets).toBeGreaterThan(before)
    await expect(page.getByTestId("ops-jobs")).not.toHaveAttribute("aria-busy", "true")
    await expect(page.getByTestId("ops-jobs").getByRole("alert")).toHaveCount(0)
    await expect(item).toHaveAttribute("data-state", "cancelled")
  })

  test("a job outside the newest 50 keeps the newer state from a refresh when a later refresh cannot get it", async ({ page }) => {
    await open(page)
    // 前提は 374 行の検品と同じ：新しい処理を 50 件作り、結果が不明の job_0005 を、一覧（新しい順の 50 件）の外に出す
    await page.evaluate(async () => {
      const r = window.__fdReference!
      for (let i = 0; i < 50; i++) {
        await r.api.imports.start({ userId: "usr_sato", workspaceId: "ws_hq" }, { rows: [{ row: 2, values: { name: `検品の会社 ${i}` } }], options: { duplicates: "skip", mode: "partial", fileName: `bulk-${i}.csv` } }, { operationId: `op_test_bulk_${i}` })
      }
    })
    await activate(page, page.getByTestId("ops-refresh"))
    await expect(page.getByTestId("ops-show-new-jobs")).toHaveText("新着 50件を表示")
    const issue = page.getByTestId("ops-issue-list").locator('li[data-issue-id="job:job_0005"]')
    await expect(issue).toHaveAttribute("data-severity", "critical")
    // 自動の更新を止める（状態の変更の知らせでは取得し直さない。取得し直すのは「最新の情報に更新」だけ）
    await activate(page, page.getByTestId("ops-auto"), " ")
    await expect(page.getByTestId("ops-auto")).not.toBeChecked()
    // 事項の「状態を確認」で一覧に加える（確かめた時点の状態は、結果が不明）
    await activate(page, issue.getByRole("button", { name: /状態を確認/ }))
    const item = page.locator('[data-job-id="job_0005"]')
    await expect(item).toContainText("10:00 に確認しました。まだ結果を確認できません。")
    await expect(page.getByTestId("ops-jobs")).not.toHaveAttribute("aria-busy", "true")
    const check = item.getByRole("button", { name: /状態を確認/ })
    await expect(check).toHaveCount(1)
    // 処理の一覧と状態の取得の要求の記録のうち、境界の番号より後に受け付けたもの
    const lastSeq = () => page.evaluate(() => window.__fdReference!.control.requests().at(-1)?.seq ?? 0)
    const jobRequestsAfter = (boundary: number) =>
      page.evaluate(
        (b) =>
          window.__fdReference!.control
            .requests()
            .filter((r) => r.seq > b && (r.kind === "jobs.list" || r.kind === "jobs.get"))
            .map(({ seq, kind, key, executed, settled, aborted, failure }) => ({ seq, kind, key, executed, settled, aborted, failure })),
        boundary
      )

    // 1. 利用者の確認ではなく、取得し直しだけで、新しい状態（cancelled）を示す
    await page.evaluate(() => window.__fdReference!.control.setJobState("job_0005", "cancelled"))
    const beforeRefresh = await lastSeq()
    await activate(page, page.getByTestId("ops-refresh"))
    await expect(item).toHaveAttribute("data-state", "cancelled")
    await expect(check).toHaveCount(0)
    await expect(issue).toHaveCount(0)
    await expect(page.getByTestId("ops-jobs")).not.toHaveAttribute("aria-busy", "true")
    // 状態の変更の後の要求は、取得し直しの一覧の 2 件と、一覧の外の job_0005 の 1 件だけ（状態の確認の要求はない）。いずれも成功した
    const refreshed = await jobRequestsAfter(beforeRefresh)
    expect(refreshed.filter((r) => r.kind === "jobs.list")).toHaveLength(2)
    expect(refreshed.filter((r) => r.kind === "jobs.get").map((r) => r.key)).toEqual(["job_0005"])
    for (const r of refreshed) expect(r).toMatchObject({ executed: true, settled: true, aborted: false, failure: null })

    // 2. 次の更新では、一覧の取得は成功し、一覧の外の job_0005 の取得だけが失敗する
    const beforeFailure = await lastSeq()
    await page.evaluate(() => window.__fdReference!.control.failNext("jobs.get", "unavailable", 1))
    await activate(page, page.getByTestId("ops-refresh"))
    await expect.poll(async () => (await jobRequestsAfter(beforeFailure)).filter((r) => r.settled).length).toBe(3)
    await expect(page.getByTestId("ops-jobs")).not.toHaveAttribute("aria-busy", "true")
    const failed = await jobRequestsAfter(beforeFailure)
    const lists = failed.filter((r) => r.kind === "jobs.list")
    expect(lists).toHaveLength(2)
    for (const r of lists) expect(r).toMatchObject({ executed: true, settled: true, aborted: false, failure: null })
    expect(failed.filter((r) => r.kind === "jobs.get")).toEqual([expect.objectContaining({ key: "job_0005", executed: false, settled: true, aborted: false, failure: "unavailable" })])
    // 一覧の全体の更新は失敗にしない（alert を示さない）
    await expect(page.getByTestId("ops-jobs").getByRole("alert")).toHaveCount(0)

    // 3. 取得できなかった処理は、この画面で取得した最新の状態（cancelled）のまま示す。
    //    確かめた時点の状態（結果が不明）、確認の文、「状態を確認」、対応が必要な事項に戻さない
    await expect(item).toHaveAttribute("data-state", "cancelled")
    await expect(check).toHaveCount(0)
    await expect(item).not.toContainText("まだ結果を確認できません")
    await expect(issue).toHaveCount(0)
  })

  test("a daily target of 0 and a missing target are different; a failed refresh keeps the previous values", async ({ page }) => {
    await open(page)
    const processed = page.getByTestId("ops-processed")
    await page.evaluate(() => window.__fdReference!.control.setTarget("ws_hq", "applications-processed-daily", "daily", 0))
    await expect(processed.locator('[data-slot="metric-target"]')).toContainText("1 日の目標 0件")
    await expect(page.getByTestId("ops-pace")).toHaveCount(0)
    await page.evaluate(() => window.__fdReference!.control.setTarget("ws_hq", "applications-processed-daily", "daily", null))
    await expect(processed).toContainText("1 日の目標は設定されていません")
    await expect(processed.locator('[data-slot="metric-target"]')).toHaveCount(0)
    // 同じ条件の取得し直しの失敗：前の値を残し、更新できなかったことを示す
    const pending = await metricValue(page, "ops-pending").getAttribute("value")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failNext("analytics.operations", "unavailable", 1)
      c.receiveApplications("ws_hq", ["株式会社さいしゅとく"])
    })
    await expect(page.getByTestId("ops-workload").getByRole("alert")).toContainText("今日の状況を更新できませんでした")
    await expect(metricValue(page, "ops-pending")).toHaveAttribute("value", pending!)
  })

  // item 62：前の結果を残す再取得の失敗は、どの領域でも、見出しの右の確保した場所に示す。修正の前は、知らせが内容の上に入り、下のすべてが動いた
  test("a failed refresh of the regions moves nothing; a retry moves focus to the heading of the region", async ({ page }) => {
    await open(page)
    await page.getByTestId("ops-auto").focus()
    await page.keyboard.press("Space")
    const regions = ["ops-issues", "ops-workload", "ops-queue", "ops-jobs"]
    for (const id of regions) await expect(page.getByTestId(id)).toHaveAttribute("data-status", "ready")
    const boxes = () =>
      page.getByTestId("operational-dashboard").evaluate((root) =>
        [...root.querySelectorAll("section h2, section h3, section button, section a[href], section li, [data-region-content]")]
          .filter((el) => !el.closest("[data-slot=analysis-region-refresh], [role=alert]"))
          .map((el) => {
            const r = el.getBoundingClientRect()
            return `${el.tagName} ${el.textContent!.trim().slice(0, 20)} ${[r.x, r.y + window.scrollY, r.width, r.height].map(Math.round).join(",")}`
          })
      )
    await expect.poll(async () => JSON.stringify(await boxes()) === JSON.stringify(await boxes())).toBe(true)
    const before = await boxes()
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      for (const kind of ["analytics.operations", "applications.list", "jobs.list", "system.status"]) c.failAlways(kind, "unavailable")
    })
    await activate(page, page.getByTestId("ops-refresh"))
    for (const id of regions) await expect(page.getByTestId(id).getByRole("alert")).toHaveCount(1)
    await expect(page.getByTestId("ops-issues").getByRole("alert")).toContainText("機能の状態とシステムの処理の状況を取得できませんでした")
    // 位置を先に比べる（修正の前の実装でも、ここまで進み、動いた位置で失敗する）
    expect(await boxes()).toEqual(before)
    for (const id of regions) await expect(page.getByTestId(id).getByRole("button", { name: "更新失敗" })).toBeVisible()
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      for (const kind of ["analytics.operations", "applications.list", "jobs.list", "system.status"]) c.failAlways(kind, null)
    })
    await activate(page, page.getByTestId("ops-queue").getByRole("button", { name: "更新失敗" }))
    await activate(page, (await openedDialog(page.getByRole("dialog"))).getByRole("button", { name: "再試行" }))
    await expect(page.getByTestId("ops-queue").getByRole("alert")).toHaveCount(0)
    await expect(page.getByTestId("ops-queue").locator("[data-slot=section-title]")).toBeFocused()
  })

  /** 「対応が必要な事項」の見出しの右の 2 つの表示（重なる場所にあるため、同時に見せない） */
  const issuesRefresh = (page: Page) => {
    const region = page.getByTestId("ops-issues")
    return {
      region,
      refreshing: region.locator("[data-slot=analysis-region-stale] [data-slot=data-refresh-indicator]"),
      failed: region.locator("[data-slot=analysis-region-refresh-failed-trigger]"),
      alert: region.getByRole("alert"),
    }
  }
  const releaseStatus = (page: Page) =>
    page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("system.status")
      await c.release({ kind: "system.status" })
    })

  // 領域の状態は機能の状態の取得から、失敗はシステムの処理の取得からも決まる。片方が失敗し、もう片方がまだ取得中の場合に、2 つの表示を重ねない
  test("while the service status is still loading, a failed job request shows only the refresh; the failure appears when the refresh ends", async ({ page }) => {
    await open(page)
    await page.getByTestId("ops-auto").focus()
    await page.keyboard.press("Space")
    const { region, refreshing, failed, alert } = issuesRefresh(page)
    await expect(region).toHaveAttribute("data-status", "ready")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failAlways("jobs.list", "unavailable")
      c.hold("system.status")
    })
    await activate(page, page.getByTestId("ops-refresh"))
    await expect(page.getByTestId("ops-jobs").getByRole("button", { name: "更新失敗" })).toBeVisible()
    await expect(region).toHaveAttribute("data-status", "refreshing")
    await expect(refreshing).toBeVisible()
    await expect(failed).toBeHidden()
    await expect(alert).toHaveCount(0)
    await releaseStatus(page)
    await expect(failed).toBeVisible()
    await expect(refreshing).toBeHidden()
    await expect(alert).toHaveCount(1)
  })

  // 失敗を残したまま再取得が始まる（機能の状態だけを取得し直す知らせ）。失敗の Popover を閉じ、「更新中」だけを示す。同じ失敗の文は置き直さない（もう一度読み上げない）
  test("when a refresh starts while the failure remains, the popover closes, only the refresh is shown and the same failure is not announced again", async ({ page }) => {
    await open(page)
    await page.getByTestId("ops-auto").focus()
    await page.keyboard.press("Space")
    const { region, refreshing, failed, alert } = issuesRefresh(page)
    await expect(region).toHaveAttribute("data-status", "ready")
    await page.evaluate(() => window.__fdReference!.control.failAlways("jobs.list", "unavailable"))
    await activate(page, page.getByTestId("ops-refresh"))
    await expect(failed).toBeVisible()
    await activate(page, failed)
    await openedDialog(page.getByRole("dialog"))
    const text = await alert.textContent()
    // 文の要素が置き直されず、中身も書き換わらないことを確かめる
    await alert.evaluate((el) => {
      const w = window as unknown as { __alert: Element; __changes: number }
      w.__alert = el
      w.__changes = 0
      new MutationObserver((records) => (w.__changes += records.length)).observe(el, { childList: true, characterData: true, subtree: true })
    })
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("system.status")
      c.setServiceHealth("imports", "operational")
    })
    await expect(region).toHaveAttribute("data-status", "refreshing")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await expect(refreshing).toBeVisible()
    await expect(failed).toBeHidden()
    await expect(region.locator("[data-slot=section-title]")).toBeFocused()
    await releaseStatus(page)
    await expect(failed).toBeVisible()
    await expect(refreshing).toBeHidden()
    await expect(alert).toHaveText(text!)
    expect(await alert.evaluate((el) => {
      const w = window as unknown as { __alert: Element; __changes: number }
      return { same: w.__alert === el, changes: w.__changes }
    })).toEqual({ same: true, changes: 0 })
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
    // 申込の一覧は、切り替えた組織の認可を確認した後に送る。切り替えるたびに、その組織の要求が保留されるまで待つ（待たずに保留をやめると、
    // 遅い環境では、九州支店の要求がその後に送られて保留されず、九州支店の一覧がすぐに現れる。CI run 51308658462、[webkit-mobile]）
    const heldFor = (workspaceId: string) =>
      page.evaluate((ws) => window.__fdReference!.control.held().filter((h) => h.kind === "applications.list" && h.workspaceId === ws).length, workspaceId)
    for (const workspaceId of ["ws_kyushu", "ws_hq", "ws_kyushu"]) {
      const before = await heldFor(workspaceId)
      await panel.getByTestId("reference-verify-workspace").selectOption(workspaceId)
      await expect.poll(() => heldFor(workspaceId)).toBeGreaterThan(before)
    }
    // 古い本社営業部の応答だけを先に解放する。この時点では、九州支店の一覧はまだ届いていない（本社営業部の申込を表示しない）
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("applications.list")
      await c.release({ workspaceId: "ws_hq" })
    })
    await expect(page.getByTestId("ops-queue-list")).toHaveCount(0)
    await page.evaluate(() => window.__fdReference!.control.release({ workspaceId: "ws_kyushu" }))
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

  test("the received time of an application does not repeat the status word", async ({ page }) => {
    await open(page)
    // 状態の「受付」と、日時の語を重ねない（v0.1.1 は「受付・2026/11/25 09:00 受付・…」。独立レビュー F3）
    const caption = page.getByTestId("ops-queue-list").locator("[data-application-id]").first().locator("p").nth(1)
    await expect(caption).toHaveText(/^(受付|確認中)・\d{4}\/\d{1,2}\/\d{1,2} \d{2}:\d{2} 申込・.+$/)
    await expect(page.getByTestId("ops-queue-list")).not.toContainText(/受付・[^・]*受付/)
  })

  test("fits the width on narrow screens (no horizontal page scroll)", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await open(page)
    expect(await noHorizontalScroll(page)).toBe(true)
  })
})

// 保存した画像は、目視で確かめる（preview/screenshots/。Git の管理外）
// 英語の表示（サイトの Docs は ?locale=en で開く）。日本語と同じ判断の情報を、同じ条件で示す
test.describe("Operational Dashboard in English", { tag: "@webkit" }, () => {
  test("shows the same workload facts without repeating the aggregation time; no estimate is shown", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto(`/?locale=en${BASE}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("operational-dashboard")).toBeVisible()
    await expect(page.getByTestId("ops-job-list")).toBeVisible()
    await expect(page.getByTestId("ops-updated")).toContainText("10:00")
    await expect(page.getByTestId("ops-workload")).not.toContainText("as of 10:00")
    await expect(page.getByTestId("ops-processed")).toContainText("Applications processed today")
    await expect(page.getByTestId("ops-processed").locator('[data-slot="metric-target"]')).toContainText("Daily target 12")
    await expect(page.getByTestId("ops-business-hours")).not.toContainText("as of")
    await expect(page.getByTestId("ops-business-hours")).toHaveText(/^Business hours \(.+\) elapsed: \d+%$/)
    // 英語の時刻の範囲は en ダッシュ（「09:00〜18:00」の「〜」を使わない）
    await expect(page.getByTestId("ops-business-hours")).toHaveText(/\(\d{1,2}:\d{2}–\d{1,2}:\d{2}\)/)
    await expect(page.getByTestId("ops-pace")).toHaveCount(0)
    const daily = page.getByTestId("ops-daily")
    await expect(daily.locator('[data-slot="daily-bars-title"]')).toHaveText("Applications in the last 7 days")
    await expect(daily.locator('[data-slot="daily-bars-description"]')).toHaveText("Today is still in progress.")
    await expect(page.getByTestId("operational-dashboard").locator('[data-slot="page-header-description"]')).toHaveCount(0)
    // 結果が不明の処理は、再実行の代わりに状態の確認を示す（英語でも維持）。結果が分からないことは題名で示し、説明で繰り返さない
    const unknown = page.getByTestId("ops-issue-list").locator("li").first()
    await expect(unknown).toContainText("Cannot confirm the result of")
    await expect(unknown).toContainText("Check its status before trying again.")
    await expect(unknown).not.toContainText("It is unknown whether the job finished.")
  })

  test("separators are English; the submitted time does not repeat the status word", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto(`/?locale=en${BASE}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    // 日本語の「・」「：」を英語の文に混ぜない（v0.1.1 は "Critical・…"、"Received・Received 11/25/2026 09:00・…"。独立レビュー S1、F3）
    const issues = page.getByTestId("ops-issue-list")
    await expect(issues.locator("li").first()).toBeVisible()
    await expect(issues.locator("li").first().locator("span[aria-hidden=true]")).toHaveText("·")
    await expect(issues).not.toContainText(/[・：]/)
    const queue = page.getByTestId("ops-queue-list")
    const caption = queue.locator("[data-application-id]").first().locator("p").nth(1)
    await expect(caption).toHaveText(/^(Received|In review) · Submitted \d{1,2}\/\d{1,2}\/\d{4} \d{2}:\d{2} · .+$/)
    await expect(queue).not.toContainText("・")
    await expect(queue).not.toContainText(/Received\s*[·・]\s*Received/)
  })

  test("the assignee's name in an application line stays on one line on narrow screens (ja, en)", async ({ page }) => {
    // 行の説明は、部分（状態、日時、プラン、担当者）の間で折り返す。PR #96 の 646351f は、英語の 390px で
    // "… · Assigned to 伊" / "藤 大輔" と名前の途中で改行した（独立したレビューの N4）。日本語も 320px で、名前「伊藤 大輔」が 2 行になった。
    // すべての言語と幅を確かめてから、名前の途中で改行した行をまとめて示す
    const broken: string[] = []
    for (const [locale, prefix] of [["ja", "担当 "], ["en", "Assigned to "]] as const) {
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 900 })
        await page.goto("about:blank")
        await page.goto(`/${locale === "en" ? "?locale=en" : ""}${BASE}`)
        await page.waitForFunction(() => window.__fdReference !== undefined)
        // 行の説明は、行の 2 つ目の段落（1 つ目は会社名。separators の検品と同じ選び方）
        const captions = page.getByTestId("ops-queue-list").locator("[data-application-id] > div > p:nth-of-type(2)")
        await expect(captions.first()).toBeVisible()
        // 名前の文字ごとの矩形を、上端でまとめる（上端の差が文字の高さの半分より小さい矩形は同じ行）
        const names = await captions.evaluateAll((els, prefix) => els.flatMap((el) => {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent ?? ""
            const at = text.indexOf(prefix)
            if (at < 0) continue
            const start = at + prefix.length
            const name = text.slice(start).replace(/\s*[·・]$/, "")
            const tops: { top: number; height: number }[] = []
            for (let i = start; i < start + name.length; i++) {
              if (text[i] === " ") continue
              const range = document.createRange()
              range.setStart(node, i)
              range.setEnd(node, i + 1)
              const rect = range.getBoundingClientRect()
              tops.push({ top: rect.top, height: rect.height })
            }
            tops.sort((a, b) => a.top - b.top)
            let lines = 0
            let last = -Infinity
            for (const t of tops) {
              if (t.top - last >= t.height / 2) lines += 1
              last = t.top
            }
            return [{ name, lines }]
          }
          return []
        }), prefix)
        expect(names.length, `${locale} ${width}px: captions with an assignee`).toBeGreaterThan(0)
        for (const n of names) if (n.lines !== 1) broken.push(`${locale} ${width}px: ${n.name} on ${n.lines} lines`)
        expect(await noHorizontalScroll(page), `${locale} ${width}px: no horizontal page scroll`).toBe(true)
      }
    }
    expect(broken, "names broken across lines").toEqual([])
  })

  test("a region that could not be fetched offers retry with an English name", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto(`/?locale=en${BASE}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("ops-job-list")).toBeVisible()
    const panel = await openVerify(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("jobs.list", "unavailable", 1))
    await panel.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    const issues = page.getByTestId("ops-issues")
    await expect(issues.getByRole("alert")).toBeVisible()
    // 再試行のボタンは英語の名前（Analysis Region の既定の「再試行」を使わない）
    await expect(issues.getByRole("button", { name: "再試行" })).toHaveCount(0)
    await issues.getByRole("button", { name: "Try again" }).click()
    await expect(page.getByTestId("ops-no-issues")).toBeVisible()
  })
})

test.describe("screenshots", { tag: "@webkit" }, () => {
  test("operational dashboard", async ({ page }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    // グラフの描画の動きを止め（Recharts は動きを減らす設定で動かない）、すべての領域の表示が終わってから撮る
    await page.emulateMedia({ reducedMotion: "reduce" })
    const regions = ["ops-workload", "ops-queue", "ops-jobs"]
    const shot = async (name: string, settle = true) => {
      // 切断の間は、取得し直しの要求が終わらない（前の結果を表示したまま再取得中になる）ため、待たずに撮る
      if (settle) for (const id of regions) await expect(page.getByTestId(id)).not.toHaveAttribute("aria-busy", "true")
      return page.screenshot({ path: `${dir}/pages-dashboard-${name}.png`, fullPage: true })
    }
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
      // 部分的な障害（申込の機能だけが停止）と、切断を、別の画像にする
      await page.evaluate(() => window.__fdReference!.control.setServiceHealth("applications", "outage"))
      await expect(page.getByTestId("ops-queue").locator("[data-slot=analysis-region-refresh-failed]")).toBeVisible()
      await shot("operational-outage")
      await page.evaluate(() => {
        const c = window.__fdReference!.control
        c.setServiceHealth("applications", "operational")
        c.setConnection(false)
      })
      await expect(page.getByTestId("ops-connection")).toHaveText("接続できません")
      await shot("operational-offline", false)
    }
  })
})

// 参照の製品では、行だけが消える状態と、却下の確認の間に行が消える状態を作れない。preview/src/ssr/dashboard-focus-harness.tsx を
// StrictMode で描画し、props を直接変える
test.describe("一覧と却下の確認のフォーカス", { tag: "@webkit" }, () => {
  type HarnessState = Parameters<(typeof window)["__dashboardFocus"]["set"]>[0]

  async function openHarness(page: Page) {
    await page.route("**/ssr.html*", async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, body: (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/dashboard-focus-harness.tsx") })
    })
    await page.goto("/ssr.html")
    await expect(page.getByTestId("ops-queue-list")).toBeVisible()
  }

  /** props を変え、描画と、その後の effect が終わるまで待つ */
  const set = (page: Page, state: HarnessState) =>
    page.evaluate(async (state) => {
      window.__dashboardFocus.set(state)
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    }, state)
  const runs = (page: Page) => page.evaluate(() => window.__dashboardFocus.runs)

  /** フォーカスを置いた操作を外し、フォーカスが body に落ちたことを確かめてから、内容を戻す */
  async function goesAndReturns(page: Page, target: Locator, state: HarnessState = {}) {
    await target.focus()
    await expect(target).toBeFocused()
    await set(page, { away: true })
    await expect(target).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true)
    await set(page, { ...state, away: false })
  }

  const issue = (page: Page, id: string) => page.locator(`[data-issue-id="${id}"]`)
  const application = (page: Page, id: string) => page.locator(`[data-application-id="${id}"]`)
  const controls: [string, (page: Page) => Locator, string][] = [
    ["the check of an application", (page) => application(page, "a2").getByRole("button"), "check a2"],
    ["the check of a job", (page) => page.locator('[data-job-id="j1"]').getByRole("button"), "check j1"],
    ["Approve", (page) => application(page, "a1").getByRole("button", { name: "承認" }), "approve a1"],
  ]
  for (const [name, locate, run] of controls)
    test(`${name} has the focus again after the content returns, and Enter runs only this control`, async ({ page }) => {
      await openHarness(page)
      await goesAndReturns(page, locate(page))
      await expect(locate(page)).toBeFocused()
      await page.keyboard.press("Enter")
      await expect.poll(() => runs(page)).toEqual([run])
    })

  // 対応が必要な事項の一覧は、読み込みの間も残る。行だけが消えるため、フォーカスはその時点で見出しへ移り、行が戻っても見出しに残る
  const issues: [string, (page: Page) => Locator][] = [
    ["the check of an application", (page) => issue(page, "item:a2").getByRole("button")],
    ["the check of a job", (page) => issue(page, "job:j1").getByRole("button")],
    ["the link of a job", (page) => issue(page, "job:j2").getByRole("link")],
    ["the control that adds a job to the list", (page) => issue(page, "job:j3").getByRole("button")],
  ]
  for (const [name, locate] of issues)
    test(`when ${name} in the issues goes and returns, the focus stays on the heading of the region, and Enter runs nothing`, async ({ page }) => {
      await openHarness(page)
      const heading = page.getByTestId("ops-issues").locator("[data-slot=section-title]")
      await locate(page).focus()
      await set(page, { away: true })
      await expect(heading).toBeFocused()
      await set(page, { away: false })
      await expect(locate(page)).toBeVisible()
      await expect(heading).toBeFocused()
      await page.keyboard.press("Enter")
      expect(await runs(page)).toEqual([])
    })

  test("when the application is gone after the content returns, the focus is on the heading of the region, and Enter runs nothing", async ({ page }) => {
    await openHarness(page)
    await goesAndReturns(page, application(page, "a1").getByRole("button", { name: "承認" }), { rows: [{ id: "a3" }] })
    await expect(page.getByTestId("ops-queue").locator("[data-slot=section-title]")).toBeFocused()
    await page.keyboard.press("Enter")
    expect(await runs(page)).toEqual([])
  })

  // 申込が一覧から外れて、フォーカスが見出しへ移った後、利用者がほかの一覧の操作を選ぶ。修正の前（3ec85f71 まで）は、申込の一覧が「承認」を
  // 覚えたままで、申込が戻った後に内容がもう一度外れると、「承認」へ移った
  test("after the application left and came back, a reader who chose the link of a job is not taken to Approve", async ({ page }) => {
    await openHarness(page)
    const approve = application(page, "a1").getByRole("button", { name: "承認" })
    await approve.focus()
    await set(page, { rows: [{ id: "a3" }] })
    await expect(page.getByTestId("ops-queue").locator("[data-slot=section-title]")).toBeFocused()
    const link = page.locator('[data-job-id="j2"]').getByRole("link")
    await link.focus()
    await set(page, { rows: [{ id: "a1" }] })
    await expect(approve).toBeVisible()
    await goesAndReturns(page, link)
    await expect(link).toBeFocused()
    await page.keyboard.press("Enter")
    await expect.poll(() => runs(page)).toEqual(["open j2"])
  })

  // 却下の確認をやめる前に、行が変わる。フォーカスは、却下のボタン、行の結果、行の名前、領域の見出しの順に移り、行のほかの操作（詳細へのリンク、承認、
  // 状態を確認）へは移らない
  const closed: [string, HarnessState, (page: Page) => Locator][] = [
    ["Reject, if the row did not change", {}, (page) => application(page, "a1").getByRole("button", { name: "却下" })],
    ["the result, if the application was processed", { rows: [{ id: "a1", processedLabel: "承認しました" }] }, (page) => page.getByTestId("ops-application-done-a1")],
    ["the message, if the result is unknown", { rows: [{ id: "a1", operation: { state: "unknown", message: "結果を確認できません。" } }] }, (page) => page.getByTestId("ops-application-unknown-a1")],
    ["the heading of the region, if the application is gone", { rows: [{ id: "a3" }] }, (page) => page.getByTestId("ops-queue").locator("[data-slot=section-title]")],
  ]
  for (const [name, state, locate] of closed)
    test(`closing the confirmation of Reject moves the focus to ${name}`, async ({ page }) => {
      await openHarness(page)
      await application(page, "a1").getByRole("button", { name: "却下" }).focus()
      await page.keyboard.press("Enter")
      const dialog = page.getByRole("alertdialog")
      await expect(dialog.getByRole("button", { name: "キャンセル" })).toBeFocused()
      await set(page, state)
      await page.keyboard.press("Escape")
      await expect(dialog).toHaveCount(0)
      await expect(locate(page)).toBeFocused()
      expect(await runs(page)).toEqual([])
    })

  // iframe（チャットの画面など）へ移っても、文書には focusin も pointerdown も届かない。修正の前（iframe は 767427ac まで、shadow root の中の
  // iframe は 8560c7c0 まで）は、iframe がなくなった後の描画で「承認」へ移り、続くキーで、確認なしで承認した
  for (const [name, inShadowRoot] of [["a frame", false], ["a frame inside a shadow root", true]] as const)
    for (const away of [true, false])
      test(`a reader who went into ${name} ${away ? "while the content was away" : "from the list"} is not taken to Approve after the frame is removed`, async ({ page }) => {
        await openHarness(page)
        const approve = application(page, "a1").getByRole("button", { name: "承認" })
        await page.evaluate(async (inShadowRoot) => {
          const chat = document.createElement("div")
          chat.id = "chat"
          chat.style.cssText = "position:fixed;top:0;left:0;z-index:100"
          document.body.append(chat)
          const frame = document.createElement("iframe")
          frame.srcdoc = "<input aria-label=chat>"
          frame.style.cssText = "width:200px;height:60px"
          const loaded = new Promise((r) => frame.addEventListener("load", r))
          ;(inShadowRoot ? chat.attachShadow({ mode: "open" }) : chat).append(frame)
          await loaded
        }, inShadowRoot)
        await approve.focus()
        await expect(approve).toBeFocused()
        if (away) await set(page, { away: true })
        await page.frameLocator("iframe").getByLabel("chat").click()
        await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe(inShadowRoot ? "DIV" : "IFRAME")
        // 利用者は、次の描画より長く iframe の中にいる
        await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
        await page.evaluate(() => document.querySelector("#chat")!.remove())
        await set(page, { away: false })
        await expect(approve).toBeVisible()
        // もう一度描画しても移らない
        await set(page, {})
        expect(await onBody(page)).toBe(true)
        await page.keyboard.press("Enter")
        await page.keyboard.press("Space")
        expect(await runs(page)).toEqual([])
      })

  /** 画面の右下に、何もない場所を置く。keepsFocus：押してもフォーカスを動かさない（スクロールバー、既定の動作を止める操作と同じ） */
  const addPlace = (page: Page, keepsFocus = false) =>
    page.evaluate((keepsFocus) => {
      const place = document.createElement("div")
      place.id = "place"
      place.style.cssText = "position:fixed;right:0;bottom:0;width:60px;height:40px;z-index:100"
      if (keepsFocus) place.addEventListener("mousedown", (event) => event.preventDefault())
      document.body.append(place)
    }, keepsFocus)
  const pressPlace = async (page: Page) => {
    const box = (await page.locator("#place").boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }

  // 何もない場所を押した利用者を、一覧が戻った後に「承認」へ連れ戻さない。修正の前（8560c7c0 まで）は、押したことを次の描画で判断したため、
  // その前に一覧が読み込みに替わると、「承認」へ移った
  test("a reader who pressed an empty place is not taken back to Approve, even if the list loads before the next frame", async ({ page }) => {
    await openHarness(page)
    await addPlace(page)
    const approve = application(page, "a1").getByRole("button", { name: "承認" })
    await approve.focus()
    await expect(approve).toBeFocused()
    // focusout の間の更新は、React がその処理の直後（次の描画の前）に反映する
    await page.evaluate(() => window.addEventListener("focusout", () => window.__dashboardFocus.set({ away: true }), { once: true }))
    await pressPlace(page)
    await expect(approve).toHaveCount(0)
    await set(page, { away: false })
    await expect(approve).toBeVisible()
    expect(await onBody(page)).toBe(true)
    await page.keyboard.press("Enter")
    expect(await runs(page)).toEqual([])
  })

  // 指を置いた時は「承認」にフォーカスがあり、指を離す前に一覧が読み込みに替わる。mousedown は、指を離した後に届く
  test("a reader whose finger was on an empty place when the list went away is not taken back to Approve", async ({ page }) => {
    await openHarness(page)
    await addPlace(page)
    const approve = application(page, "a1").getByRole("button", { name: "承認" })
    await approve.focus()
    await expect(approve).toBeFocused()
    const send = (types: string[]) =>
      page.locator("#place").evaluate((element, types) => {
        for (const type of types) element.dispatchEvent(type.startsWith("pointer") ? new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 7, pointerType: "touch" }) : new MouseEvent(type, { bubbles: true }))
      }, types)
    await send(["pointerdown"])
    await set(page, { away: true })
    await expect(approve).toHaveCount(0)
    await send(["pointerup", "mousedown", "mouseup", "click"])
    await set(page, { away: false })
    await expect(approve).toBeVisible()
    expect(await onBody(page)).toBe(true)
    await page.keyboard.press("Enter")
    expect(await runs(page)).toEqual([])
  })

  // ほかのアプリケーションやタブへ切り替えると、操作に focusout（移る先はない）、ウィンドウに blur が届くが、文書のフォーカスは操作に残る。
  // Playwright の画面は、常にフォーカスがあるものとして動くため、イベントを送る
  for (const during of [true, false])
    test(`a reader who used another program and came back has the focus on Approve again after the list loaded ${during ? "in the meantime" : "later"}`, async ({ page }) => {
      await openHarness(page)
      const approve = application(page, "a1").getByRole("button", { name: "承認" })
      const load = async () => {
        await set(page, { away: true })
        await expect(approve).toHaveCount(0)
        await set(page, { away: false })
      }
      await approve.focus()
      await expect(approve).toBeFocused()
      await approve.evaluate((element) => {
        element.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
        window.dispatchEvent(new Event("blur"))
      })
      await set(page, {})
      if (during) await load()
      await page.evaluate(() => {
        window.dispatchEvent(new Event("focus"))
        document.activeElement!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }))
      })
      if (!during) await load()
      await expect(approve).toBeFocused()
    })

  // 応答を待つ間に、指で画面をスクロールした。フォーカスは動かない。修正の前（767427ac だけ）は、一覧が操作を捨て、フォーカスが body に落ちた
  const waiting: [string, (page: Page) => Locator, HarnessState, string][] = [
    ["Approve", (page) => application(page, "a1").getByRole("button", { name: "承認" }), { rows: [{ id: "a1", processedLabel: "承認しました" }] }, "ops-application-done-a1"],
    ["the check", (page) => application(page, "a2").getByRole("button", { name: "状態を確認" }), { rows: [{ id: "a2", operation: { state: "notice", message: "処理されていませんでした。" } }] }, "ops-application-notice-a2"],
  ]
  for (const [name, locate, answered, result] of waiting)
    test(`after ${name}, a finger that scrolls outside the list does not lose the focus: it goes to the result`, async ({ page }) => {
      await openHarness(page)
      const control = locate(page)
      await control.focus()
      await page.keyboard.press("Enter")
      // スクロールになった指の押下：pointerdown の後に pointercancel が届き、mousedown は届かない（フォーカスは動かない）
      await page.getByTestId("ops-queue").locator("[data-slot=section-title]").evaluate((element) => {
        for (const type of ["pointerdown", "pointercancel"]) element.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 7, pointerType: "touch" }))
      })
      await expect(control).toBeFocused()
      await set(page, answered)
      await expect(page.getByTestId(result)).toBeFocused()
    })

  test("after Approve, a press outside the list that does not move the focus does not lose it: it goes to the result", async ({ page }) => {
    await openHarness(page)
    await addPlace(page, true)
    const approve = application(page, "a1").getByRole("button", { name: "承認" })
    await approve.focus()
    await page.keyboard.press("Enter")
    await pressPlace(page)
    await expect(approve).toBeFocused()
    await set(page, { rows: [{ id: "a1", processedLabel: "承認しました" }] })
    await expect(page.getByTestId("ops-application-done-a1")).toBeFocused()
  })

  // 却下の確認を開いている間に、上の領域がもう一度読み込みになった。一覧は見えない状態で文書に残り、フォーカスを受け取れない
  for (const how of ["cancelled", "confirmed"] as const)
    test(`Reject is ${how} while the list is covered by the loading of a region above: the focus goes to the heading of the region`, async ({ page }) => {
      await openHarness(page)
      await application(page, "a1").getByRole("button", { name: "却下" }).focus()
      await page.keyboard.press("Enter")
      const dialog = page.getByRole("alertdialog")
      await expect(dialog.getByRole("button", { name: "キャンセル" })).toBeFocused()
      await set(page, { covered: true })
      await expect(application(page, "a1").locator("xpath=ancestor::*[@inert]")).not.toHaveCount(0)
      if (how === "cancelled") await page.keyboard.press("Escape")
      else {
        await page.keyboard.press("Tab")
        await page.keyboard.press("Enter")
      }
      await expect(dialog).toHaveCount(0)
      await expect(page.getByTestId("ops-queue").locator("[data-slot=section-title]")).toBeFocused()
      expect(await runs(page)).toEqual(how === "cancelled" ? [] : ["reject a1"])
    })

  test("when the last application leaves the list, the focus goes to the heading of the region", async ({ page }) => {
    await openHarness(page)
    await set(page, { rows: [{ id: "a1" }] })
    await application(page, "a1").getByRole("button", { name: "承認" }).focus()
    await set(page, { rows: [] })
    await expect(page.getByTestId("ops-queue-empty")).toBeVisible()
    await expect(page.getByTestId("ops-queue").locator("[data-slot=section-title]")).toBeFocused()
    await page.keyboard.press("Enter")
    expect(await runs(page)).toEqual([])
  })

  test("adding a job to the list from the issues moves the focus to the text of the issue; a second Enter does not check the job", async ({ page }) => {
    await openHarness(page)
    await issue(page, "job:j3").getByRole("button", { name: "一覧に加えて確かめる" }).focus()
    await page.keyboard.press("Enter")
    await expect(issue(page, "job:j3").getByRole("button", { name: "処理 j3の状態を確認" })).toBeVisible()
    await expect(issue(page, "job:j3").locator("[data-focus-target]")).toBeFocused()
    await page.keyboard.press("Enter")
    await set(page, {})
    expect(await runs(page)).toEqual(["add"])
  })
})
