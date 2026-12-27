import { expect, test, type Page } from "@playwright/test"

import { acceptsPointer, clickAccepted, expectMappingChosen, openedOverlay, revealOption } from "./helpers"
import { collectPageErrors } from "./page-errors"
import { contentReady, expectRoute, hashOf, openAccountMenu, openApp, openAppAs, openFromSidebar, signInWithForm } from "./pages-app-helpers"

// Reference Application（#/reference-app）：業務の流れの横断の検品。画面の間の移動、データの整合（登録が一覧、詳細、
// 指標、通知に反映される）、戻ったときの条件と位置の復元を、1 つの模擬のバックエンドで確かめる。
// 模擬の時計は実時間に合わせて進むため、page.clock.setFixedTime で Date.now を止める（ジョブは clock.advance で進める）。

collectPageErrors(test)

const FIXED_NOW = new Date("2026-11-25T10:00:00+09:00")
const JOB_STEP_MS = 2_000

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW)
})

const listReady = (page: Page) => expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
const mainScrollTop = (page: Page) => page.locator("[data-slot=app-shell-main]").evaluate((el) => el.scrollTop)
/** MRR（今日の時点）を、模擬の API から求める（画面の表示と比べる） */
const mrrToday = (page: Page, userId = "usr_sato", workspaceId = "ws_hq") =>
  page.evaluate(
    async ([u, w]) => {
      const b = window.__fdReference!
      const today = (await b.api.analytics.context({ userId: u, workspaceId: w })).today
      const r = await b.api.analytics.values({ userId: u, workspaceId: w }, { metrics: ["mrr"], range: { from: today, to: today } })
      return r.values.mrr as number
    },
    [userId, workspaceId]
  )
const shownMrr = (page: Page) => page.getByTestId("strategic-metric-mrr").locator("data").getAttribute("value").then(Number)

async function chooseRegion(page: Page, prefix: string, label: string) {
  await page.locator(`#${prefix}-region`).click()
  await page.getByRole("option", { name: label }).click({ scroll: "none" })
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await expect(page.locator(`#${prefix}-region`)).toContainText(label)
}

test.describe("onboarding", { tag: "@webkit" }, () => {
  test("a user without an organization signs in, creates one, and the home checklist counts the first customer registered from it", async ({ page }) => {
    await openApp(page)
    await signInWithForm(page, "usr_nakamura")
    await expectRoute(page, "auth.initial-setup")
    await page.getByTestId("initial-setup-name").fill("中村デザイン事務所")
    await page.getByTestId("initial-setup-next").click()
    await page.getByTestId("initial-setup-create").click()
    // 成功の画面を挟まずに、ホームへ。上部に、実際の作業の Checklist
    await expectRoute(page, "dashboard.strategic")
    const checklist = page.getByTestId("getting-started-checklist")
    await expect(checklist).toContainText("4 件中 0 件完了")
    await checklist.getByRole("button", { name: "顧客を登録" }).click()
    await expectRoute(page, "data.create")
    await chooseRegion(page, "record-create", "関東")
    await page.locator("#record-create-name").fill("最初のお客さま株式会社")
    await expect(page.getByTestId("record-create-submit")).not.toHaveAttribute("aria-disabled", "true")
    await page.getByTestId("record-create-submit").click()
    await expectRoute(page, "data.detail")
    await expect(page.getByTestId("record-detail-title")).toHaveText("最初のお客さま株式会社")
    // 顧客の登録だけでは、契約と MRR は変わらない
    await expect(page.getByTestId("record-detail-no-contracts")).toBeVisible()
    await openFromSidebar(page, "ホーム")
    await expect(page.getByTestId("getting-started-checklist")).toContainText("4 件中 1 件完了")
    await expect(page.getByTestId("strategic-metric-mrr")).toBeVisible()
    expect(await shownMrr(page)).toBe(0)
  })
})

test.describe("data management", { tag: "@webkit" }, () => {
  test("list → sheet → detail → edit → save → list restores the conditions, page, selection, focus and the App Shell scroll", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=data.list&regions=kanto")
    await listReady(page)
    // 最初の表示では、並べ替えの結果を読み上げない（開発の描画の StrictMode で effect が 2 回実行されても）
    await expect(page.locator("[data-slot=data-table-announcement]")).toHaveText("")
    await page.getByTestId("data-list-search").fill("株式会社")
    // 検索語が適用されるまで待つ（検索語を含む取得の要求が届く）
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests("customers.list").some((r) => r.key.includes("株式会社")))).toBe(true)
    await listReady(page)
    await page.getByRole("button", { name: "2ページ目", exact: true }).click()
    await expect.poll(() => hashOf(page)).toContain("page=1")
    await listReady(page)
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").first().click()
    // 選択の操作の領域（下部）と重ならない、画面の下の方の行（開くために App Shell の中をスクロールする）
    const row = page.locator("[data-slot=data-table] tbody tr[data-row-id]").nth(12)
    const id = (await row.getAttribute("data-row-id"))!
    const trigger = row.locator("[data-slot=data-table-row-trigger]")
    const name = (await trigger.textContent())!
    await trigger.scrollIntoViewIfNeeded()
    const scrollBefore = await mainScrollTop(page)
    expect(scrollBefore).toBeGreaterThan(0)
    await trigger.click()
    await openedOverlay(page.getByTestId("data-list-sheet"))
    await page.getByTestId("data-list-sheet-open").click()
    await expect(page.getByTestId("record-detail-title")).toHaveText(name)
    await page.getByTestId("record-detail-edit").click()
    await page.locator("#record-edit-note").fill("統合の検品で更新")
    await page.getByTestId("record-edit-submit").click()
    await expect(page.getByTestId("record-detail-basics")).toContainText("統合の検品で更新")
    await page.getByTestId("record-detail-breadcrumb").getByRole("link", { name: "顧客" }).click()
    await listReady(page)
    await expect(page.getByTestId("data-list-search")).toHaveValue("株式会社")
    expect(hashOf(page)).toContain("regions=kanto")
    expect(hashOf(page)).toContain("page=1")
    await expect(page.getByText("1件を選択中")).toBeVisible()
    await expect(page.locator(`[data-row-id="${id}"] [data-slot=data-table-row-trigger]`)).toBeFocused()
    // App Shell の中では、AppShellMain のスクロールの位置を復元する
    await expect.poll(async () => Math.abs((await mainScrollTop(page)) - scrollBefore)).toBeLessThan(48)
    // Sidebar から新しく開いた一覧は、条件を引き継がない
    await openFromSidebar(page, "顧客")
    await listReady(page)
    await expect(page.getByTestId("data-list-search")).toHaveValue("")
    expect(hashOf(page)).not.toContain("regions=kanto")
  })
})

test.describe("contracts and metrics", { tag: "@webkit" }, () => {
  test("registering a customer does not change MRR; a contract registered from the customer raises MRR on home and in analytics by the server's fee", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=dashboard.strategic")
    await expect(page.getByTestId("strategic-metric-mrr").locator("data")).toBeVisible()
    const before = await shownMrr(page)
    expect(before).toBe(await mrrToday(page))
    // 顧客を登録する（一覧の「顧客を登録」から）
    await openFromSidebar(page, "顧客")
    await listReady(page)
    await page.getByRole("button", { name: "顧客を登録" }).first().click()
    await expectRoute(page, "data.create")
    await chooseRegion(page, "record-create", "関東")
    await page.locator("#record-create-name").fill("株式会社統合検品")
    await page.getByTestId("record-create-submit").click()
    await expectRoute(page, "data.detail")
    const customerId = new URL(page.url()).hash.match(/customerId=([^&]+)/)![1]
    expect(await mrrToday(page)).toBe(before)
    // 詳細から契約を登録する（Multi-step Registration）
    await contentReady(page)
    await page.getByTestId("record-detail-register-contract").click()
    await expectRoute(page, "workflow.contract-registration")
    await expect(page.getByTestId("registration-heading")).toHaveText("契約の内容")
    await page.getByTestId("registration-planId-standard").click()
    await page.getByTestId("registration-extraSeats").fill("2")
    await page.getByTestId("registration-termId-annual").click()
    await page.getByTestId("registration-next").click()
    await expect(page.getByTestId("registration-review")).toBeVisible()
    await page.getByTestId("registration-submit").click()
    // 登録の後は、顧客の詳細の契約へ
    await expectRoute(page, "data.detail")
    await expect(page.getByTestId("record-detail-contract-table")).toBeVisible()
    const contract = await page.evaluate((cid) => {
      const d = window.__fdReference!.control.data()
      const k = d.contracts.find((x) => x.customerId === cid)!
      return { fee: k.segments[0].fee, startDate: k.startDate }
    }, customerId)
    const today = await page.evaluate(() => window.__fdReference!.api.analytics.context({ userId: "usr_sato", workspaceId: "ws_hq" }).then((c) => c.today))
    const expected = before + (contract.startDate <= today ? contract.fee : 0)
    expect(await mrrToday(page)).toBe(expected)
    // ホーム（Strategic Dashboard）と分析（Analysis Overview）が、同じ業務データから同じ値を示す
    await openFromSidebar(page, "ホーム")
    await expect.poll(() => shownMrr(page)).toBe(expected)
    await openFromSidebar(page, "分析")
    await expectRoute(page, "analytics.overview")
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
  })
})

test.describe("analysis", { tag: "@webkit" }, () => {
  test("home → analysis → comparison → drill-down → customer → back keeps the actual period, conditions and focus", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=dashboard.strategic&period=last-month")
    await expect(page.getByTestId("strategic-metric-mrr").locator("data")).toBeVisible()
    await page.getByRole("link", { name: "同じ条件で分析する" }).click()
    await expectRoute(page, "analytics.overview")
    expect(hashOf(page)).toContain("from=2026-10-01")
    expect(hashOf(page)).toContain("to=2026-10-31")
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    await page.getByTestId("overview-comparison-link").click()
    await expectRoute(page, "analytics.comparison")
    await expect(page.getByTestId("comparison-summary")).toHaveAttribute("data-status", "ready")
    const link = page.getByTestId("comparison-detail-table").locator("tr[data-row-key=churned-customers]").getByRole("link").first()
    await link.click()
    await expectRoute(page, "analytics.drill-down")
    expect(hashOf(page)).toContain("source=analytics.comparison")
    await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", "ready")
    const rows = page.getByTestId("drill-table").locator("tbody tr")
    const first = rows.first()
    const name = (await first.locator("td").first().textContent())!
    await first.getByRole("button", { name: `${name}の詳細を開く` }).click()
    await openedOverlay(page.getByTestId("drill-sheet"))
    await page.getByTestId("drill-sheet").getByTestId("drill-open-customer").click()
    // Reference Application では、実際の顧客の詳細へ移る
    await expectRoute(page, "data.detail")
    await expect(page.getByTestId("record-detail-title")).toHaveText(name)
    await page.goBack()
    await expectRoute(page, "analytics.drill-down")
    await expect(page.getByTestId("drill-results")).toHaveAttribute("data-status", "ready")
    await expect(rows.first().getByRole("button", { name: `${name}の詳細を開く` })).toBeFocused()
    await page.getByTestId("drill-back").click()
    await expectRoute(page, "analytics.comparison")
    await expect(page.getByTestId("comparison-summary")).toHaveAttribute("data-status", "ready")
    await expect(link).toBeFocused()
  })

  test("the drill-down count equals the metric shown on the analysis page", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=analytics.overview&period=last-month&metric=churned-customers")
    await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    const v = await page.evaluate(() =>
      window.__fdReference!.api.analytics.values({ userId: "usr_sato", workspaceId: "ws_hq" }, { metrics: ["churned-customers"], range: { from: "2026-10-01", to: "2026-10-31" } }).then((r) => r.values["churned-customers"])
    )
    await expect(page.getByTestId("overview-details-count")).toContainText(`顧客の明細 ${v}件`)
  })
})

test.describe("import", { tag: "@webkit" }, () => {
  test.use({ timezoneId: "Asia/Tokyo" })
  test("data list → import → result → notification and the list show the imported customers; the operational dashboard links back to the result", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=data.list")
    await listReady(page)
    await page.getByRole("button", { name: "取り込む" }).first().click()
    await expectRoute(page, "workflow.import")
    await page.getByTestId("import-sample").click()
    await expect(page.getByTestId("import-file")).toContainText("9行を読み込みました")
    await page.getByTestId("import-next").click()
    for (const [column, label] of [["col-6", "メモ"], ["col-7", "取り込まない"]] as const) {
      await page.getByTestId(`mapping-${column}`).click()
      // 登録先の一覧は、狭い画面では枠の中で scroll する。押す候補を、文書を動かさずに枠の中に表示する（helpers.ts の revealOption）
      const option = page.getByRole("listbox").getByRole("option", { name: label, exact: true })
      await revealOption(option)
      await option.click({ scroll: "none" })
      await expect(page.getByRole("listbox")).toHaveCount(0)
      await expectMappingChosen(page, column, label)
    }
    await page.getByTestId("import-next").click()
    await expect(page.getByTestId("import-heading")).toHaveText("データの検証")
    await page.getByTestId("import-next").click()
    // 実行のボタンを押している間（pointerdown から click まで）、ボタンは動かず、理由の領域の style も、押す前の値から変わらない。
    // PR #93 の後の main では、FormActions が押した時点で理由の領域に今の高さを最小の高さとして書き（縦に積む配置で 0px、横に並べる
    // 配置で 48px）、webkit-mobile で pointerdown と mousedown の間に文書のスクロールの位置が 140 から 0 に変わって、ボタンが 140px
    // 下へ動き、離した位置がボタンの外になった（ジョブが始まらない。main aeed530b で 40 回のうち 8 回）。文書が 140px スクロールできる
    // のは、Preview が確かめるための領域（reference-verify）を App Shell の下に置くため。style は、FormActions の pointerdown の処理
    // （document の capture）の後（mousedown 以降）にも読む。押す前の値と比べる（理由がある領域では、保持は押す前に書いてある）
    const run = page.getByTestId("import-run")
    await expect(run).toBeEnabled()
    await acceptsPointer(run)
    await run.evaluate((button) => {
      const slot = button.closest("[data-slot=form-actions]")!.querySelector<HTMLElement>("[data-slot=form-actions-notice]")!
      const log: { type: string; top: number; minHeight: string; onRun: boolean }[] = []
      ;(window as unknown as { __runPress: typeof log }).__runPress = log
      for (const type of ["pointerdown", "mousedown", "pointerup", "click"])
        window.addEventListener(type, (e) => log.push({ type, top: button.getBoundingClientRect().top, minHeight: slot.style.minHeight, onRun: button.contains(e.target as Node) }), { capture: true, once: true })
    })
    const minHeightBefore = await run.evaluate((button) => button.closest("[data-slot=form-actions]")!.querySelector<HTMLElement>("[data-slot=form-actions-notice]")!.style.minHeight)
    await run.click()
    const press = await page.evaluate(() => (window as unknown as { __runPress: { type: string; top: number; minHeight: string; onRun: boolean }[] }).__runPress)
    expect(press.map((p) => p.type), "the events of the press on the run button").toEqual(["pointerdown", "mousedown", "pointerup", "click"])
    const moved = press.map((p) => `${p.type} ${Math.round((p.top - press[0].top) * 10) / 10}px`)
    expect(press.every((p) => Math.abs(p.top - press[0].top) < 0.5), `the run button moved while it was pressed (${moved.join(", ")})`).toBe(true)
    expect(press.map((p) => p.onRun), "the press ended outside the run button").toEqual([true, true, true, true])
    expect(press.map((p) => p.minHeight), "the style of the notice area changed while the run button was pressed").toEqual([minHeightBefore, minHeightBefore, minHeightBefore, minHeightBefore])
    await expect(page).toHaveURL(/jobId=job_\d+/)
    const jobId = new URL(page.url()).hash.match(/jobId=(job_\d+)/)![1]
    await page.evaluate((ms) => window.__fdReference!.clock.advance(ms), JOB_STEP_MS)
    await page.evaluate((ms) => window.__fdReference!.clock.advance(ms), JOB_STEP_MS)
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "success")
    // 始めた利用者への、処理の完了の通知。通知センターから、同じ結果を開ける
    await page.getByTestId("app-notifications-trigger").click()
    await expect(page.getByTestId("app-notifications").getByText(/顧客の取り込みが完了しました/)).toBeVisible()
    await page.keyboard.press("Escape")
    // 業務の状況（Operational Dashboard）の処理の一覧から、取り込みの結果へ
    await openFromSidebar(page, "業務の状況")
    await expectRoute(page, "dashboard.operational")
    const resultLink = page.locator(`a[href*="jobId=${jobId}"]`)
    await expect(resultLink).toBeVisible()
    await resultLink.click()
    await expectRoute(page, "workflow.import")
    expect(hashOf(page)).toContain(`jobId=${jobId}`)
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "success")
    // 一覧へ：取り込んだ顧客が一覧に反映される
    await page.getByTestId("import-open-list").click()
    await expectRoute(page, "data.list")
    await listReady(page)
    await page.getByTestId("data-list-search").fill("はるかぜ工房")
    await listReady(page)
    await expect(page.locator("[data-slot=data-table-row-trigger]", { hasText: "株式会社はるかぜ工房" })).toBeVisible()
  })

  // PR #115 の独立レビュー M1：理由の領域が CSS の最小の高さより高い場合（項目の対応付けの手順の「見出しから登録先を決められない列が
  // …」）も、押している間（pointerdown から click まで）は style を書かない。保持（最小の高さ）は押す前に書いてある。PR #115 の最初の
  // 版は、この場合に pointerdown で最小の高さを書き、webkit-mobile で文書のスクロールの位置が 140 から 0 に変わって、押した操作が
  // 140px 動いた（独立レビューで、項目の対応付けの手順の 36 回の押下のうち 24 回）。手順は独立レビューの docmax と同じ：ファイルの選択の
  // 手順で、文書と App Shell の本文をページのスクリプトで末尾までスクロールし（利用者のスクロールの代わり。Playwright の click の前の
  // スクロールに頼らない）、「次へ」をマウスで押す。項目の対応付けの手順で、「戻る」を本文の中で見える位置へスクロールし（本文の
  // スクロールだけ。文書は末尾のまま）、マウスで押す（click で前の手順へ戻る）。テストは、押す前に style も DOM も変えない（押す前の
  // style の変更は、この状態を解く。独立レビューの layout）。文書が 140px ほどスクロールできるのは、Preview が確かめるための領域
  // （reference-verify）を App Shell の下に置くため。3 回繰り返す。画面は webkit-mobile と同じ 393 × 659px にする（広い画面では、
  // 横に並べる配置で文が 2 行になり、領域が最小の高さ（ボタンの高さ）に収まる）
  test("a press while the notice area is taller than its minimum writes no style, and the pressed button does not move with the document scrolled to its end (PR #115 review M1)", async ({ page }) => {
    const twoFrames = () => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
    const pressAt = async (testId: string) => {
      const box = (await page.getByTestId(testId).boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.up()
    }
    await page.setViewportSize({ width: 393, height: 659 })
    await openAppAs(page, "usr_sato", "?route=data.list")
    await listReady(page)
    await page.getByRole("button", { name: "取り込む" }).first().click()
    await expectRoute(page, "workflow.import")
    await page.getByTestId("import-sample").click()
    await expect(page.getByTestId("import-file")).toContainText("9行を読み込みました")
    const heading = page.getByTestId("import-heading")
    const next = page.getByTestId("import-next")
    const back = page.getByTestId("import-back")
    type Press = { type: string; top: number; minHeight: string; onBack: boolean; docY: number }
    for (let round = 1; round <= 3; round++) {
      await expect(heading).toHaveText("ファイルの選択")
      await expect(next).toBeEnabled()
      const atNext = await next.evaluate(scrollToEndAtFirstStep)
      expect(atNext.docY, `round ${round}: the document is not scrolled at the first step`).toBeGreaterThan(0)
      expect(atNext.onNext, `round ${round}: the point to press is not on Next`).toBe(true)
      await twoFrames()
      await pressAt("import-next")
      await expect(heading).toHaveText("項目の対応付け")
      await expect(back).toBeEnabled()
      const setup = await back.evaluate(scrollBackIntoMain, { refocusHeading: false })
      await twoFrames()
      // 前提：文書がスクロールしている。理由の領域は、CSS の最小の高さより高い
      expect(setup.docY, `round ${round}: the document is not scrolled`).toBeGreaterThan(0)
      expect(setup.slotHeight, `round ${round}: the notice area is not taller than its minimum height (${setup.floor}px)`).toBeGreaterThan(setup.floor + 0.5)
      expect(setup.onBack, `round ${round}: the point to press is not on the back button`).toBe(true)
      const beforePress = await back.evaluate((button) => {
        const slot = button.closest("[data-slot=form-actions]")!.querySelector<HTMLElement>("[data-slot=form-actions-notice]")!
        const log: { type: string; top: number; minHeight: string; onBack: boolean; docY: number }[] = []
        ;(window as unknown as { __backPress: typeof log }).__backPress = log
        for (const type of ["pointerdown", "mousedown", "pointerup", "click"])
          window.addEventListener(type, (e) => log.push({ type, top: button.getBoundingClientRect().top, minHeight: slot.style.minHeight, onBack: button.contains(e.target as Node), docY: scrollY }), { capture: true, once: true })
        const main = document.querySelector<HTMLElement>("[data-slot=app-shell-main]")!
        const r = button.getBoundingClientRect()
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return { mainTop: main.scrollTop, docY: scrollY, onBack: !!hit && button.contains(hit) }
      })
      // 前提：準備のスクロールの後、押すまでに、本文の位置が変わらず、押す位置が「戻る」の上にある（main a3f1bd5b の CI では、本文が 0 に
      // 戻り、押す位置が「戻る」の外になった）。文書の位置は比べない：macOS の WebKit では、2 回目と 3 回目に、準備で本文をスクロールした
      // 10〜12ms 後に、スクリプトの呼び出しなしで文書の位置が 140 から 0 に変わることがある（main a3f1bd5b で 120 回のうち 4 回。Linux の
      // WebKit では 120 回のうち 0 回）。その回は、文書が末尾にない状態で「戻る」を押す（この変更の前から、その回で検品は失敗しない）
      expect({ mainTop: beforePress.mainTop, onBack: beforePress.onBack }, `round ${round}: App Shell main moved between the setup scroll and the press (document ${setup.docY} → ${beforePress.docY})`).toEqual({ mainTop: setup.mainTop, onBack: true })
      await pressAt("import-back")
      const press = await page.evaluate(() => (window as unknown as { __backPress: Press[] }).__backPress)
      const at = press.map((p) => `${p.type} top ${Math.round((p.top - press[0].top) * 10) / 10}px document ${Math.round(p.docY)}`).join(", ")
      expect(press.map((p) => p.type), `round ${round}: the events of the press on the back button`).toEqual(["pointerdown", "mousedown", "pointerup", "click"])
      expect(press.every((p) => Math.abs(p.top - press[0].top) < 0.5), `round ${round}: the back button moved while it was pressed (${at})`).toBe(true)
      expect(press.map((p) => p.onBack), `round ${round}: the press ended outside the back button`).toEqual([true, true, true, true])
      expect(press.map((p) => p.minHeight), `round ${round}: the style of the notice area changed while the back button was pressed`).toEqual([setup.minHeight, setup.minHeight, setup.minHeight, setup.minHeight])
      await expect(heading, `round ${round}: the click did not go back to the first step`).toHaveText("ファイルの選択")
    }
  })

  // 回帰（main a3f1bd5b の pages-webkit の [webkit]）：M1 のテストの「戻る」の準備のスクロールは、手順の見出しへのフォーカスの
  // スクロールが予約されたまま始まっても、その後に位置が変わらない。CI では、「次へ」で Step Flow が見出しにフォーカスした時の予約が、
  // 準備のスクロールの後まで残った。ここでは、準備の中で見出しにフォーカスし直して、同じ状態を作る。準備がタスクを待たずにスクロール
  // すると、WebKit（webkit、webkit-mobile）では予約のスクロールが本文を 0 に戻し、この検品は失敗する
  test("the setup scroll of the M1 test keeps its position when the step heading's focus scroll is still pending (main a3f1bd5b pages-webkit)", async ({ page }) => {
    const twoFrames = () => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
    await page.setViewportSize({ width: 393, height: 659 })
    await openAppAs(page, "usr_sato", "?route=data.list")
    await listReady(page)
    await page.getByRole("button", { name: "取り込む" }).first().click()
    await expectRoute(page, "workflow.import")
    await page.getByTestId("import-sample").click()
    await expect(page.getByTestId("import-file")).toContainText("9行を読み込みました")
    await page.getByTestId("import-next").click()
    await expect(page.getByTestId("import-heading")).toHaveText("項目の対応付け")
    const back = page.getByTestId("import-back")
    await expect(back).toBeEnabled()
    await page.evaluate(() => window.scrollTo(0, document.scrollingElement!.scrollHeight))
    const setup = await back.evaluate(scrollBackIntoMain, { refocusHeading: true })
    expect(setup.onBack, "the point to press is not on the back button right after the setup scroll").toBe(true)
    await twoFrames()
    await page.evaluate(() => new Promise((r) => setTimeout(r, 100)))
    const after = await back.evaluate((button) => {
      const main = document.querySelector<HTMLElement>("[data-slot=app-shell-main]")!
      const r = button.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return { mainTop: main.scrollTop, docY: scrollY, onBack: !!hit && button.contains(hit) }
    })
    // M1 のテストと同じく、本文の位置と押す位置を比べる（文書の位置は比べない）
    expect({ mainTop: after.mainTop, onBack: after.onBack }, `App Shell main moved after the setup scroll (document ${setup.docY} → ${after.docY})`).toEqual({ mainTop: setup.mainTop, onBack: true })
  })
})

// PR #115 の独立レビュー M1 のテストの準備（ページのスクリプトによるスクロール）。WebKit は、focus()（preventScroll なし）で
// フォーカスした要素を見える位置へ移すスクロールを、focus() の中では行わない。0 秒のタイマーで予約し、タイマーが動いた時点の
// フォーカスとレイアウトに対して行う（中央へ寄せる。WebCore の LocalFrameView::scheduleScrollToFocusedElement）。scrollTop の
// 代入は、この予約を取り消さない。手順を移ると Step Flow が手順の見出しにフォーカスを移すため、予約が残っている間に本文を
// スクロールすると、その後で予約のスクロールが見出しを中央へ寄せ、本文の位置は 0 に戻る。main a3f1bd5b の CI（pages-webkit の
// [webkit]、run 50353783778）では、3 回目の「戻る」の準備の後にこれが起き、「戻る」が画面の外へ出て、4 つのイベントのすべてが
// ボタンの外になった。利用者のスクロールは、予約のスクロールの後に起きる。そこで準備は、スクロールの前にページのタスクを 1 つ待つ
// （setTimeout 0）。WebKit では、setTimeout のタイマーも予約のタイマーも同じタイマーの列（WebCore の ThreadTimers）に入り、
// 発火の時刻と登録の順に動く。後から登録した setTimeout 0 は、予約のスクロールの後に動く

/** ファイルの選択の手順：本文と文書を末尾までスクロールし、「次へ」を押す位置がボタンの上かを返す */
async function scrollToEndAtFirstStep(button: HTMLElement | SVGElement) {
  await new Promise<void>((r) => setTimeout(r, 0))
  const main = document.querySelector<HTMLElement>("[data-slot=app-shell-main]")!
  main.scrollTop = main.scrollHeight
  window.scrollTo(0, document.scrollingElement!.scrollHeight)
  const r = button.getBoundingClientRect()
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  return { docY: scrollY, onNext: !!hit && button.contains(hit) }
}

/**
 * 項目の対応付けの手順：「戻る」の上端が 250px になるように、本文だけをスクロールする（文書は末尾のまま）。ほかは読むだけ。
 * refocusHeading は回帰テストだけが使う（見出しにフォーカスし直し、フォーカスのスクロールが予約された状態から始める）
 */
async function scrollBackIntoMain(button: HTMLElement | SVGElement, { refocusHeading }: { refocusHeading: boolean }) {
  if (refocusHeading) {
    const heading = document.querySelector<HTMLElement>("[data-testid=import-heading]")!
    heading.blur()
    heading.focus()
  }
  await new Promise<void>((r) => setTimeout(r, 0))
  const main = document.querySelector<HTMLElement>("[data-slot=app-shell-main]")!
  main.scrollTop += Math.round(button.getBoundingClientRect().top - 250)
  const r = button.getBoundingClientRect()
  const bar = button.closest("[data-slot=form-actions]")!
  const slot = bar.querySelector<HTMLElement>("[data-slot=form-actions-notice]")!
  const buttons = bar.querySelector<HTMLElement>("[data-slot=form-actions-buttons]")!
  // CSS の最小の高さ：縦に積む配置では 0、横に並べる配置ではボタンの高さ
  const row = getComputedStyle(buttons.parentElement!).flexDirection.startsWith("row")
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  return { mainTop: main.scrollTop, docY: scrollY, floor: row ? buttons.getBoundingClientRect().height : 0, slotHeight: slot.getBoundingClientRect().height, minHeight: slot.style.minHeight, onBack: !!hit && button.contains(hit) }
}

test.describe("settings and permissions", { tag: "@webkit" }, () => {
  test("turning off in-app business notifications in Notification Settings stops them in the notification center; turning them on again delivers them", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=settings.notifications")
    const push = (title: string) =>
      page.evaluate((t) => window.__fdReference!.control.pushNotification({ workspaceId: "ws_hq", userId: "usr_sato", type: "business", title: t, target: { kind: "customer", id: "cus_0005", label: "顧客" } }), title)
    const toggle = page.getByTestId("notification-matrix-switch-business.in-app")
    await expect(toggle).toBeChecked()
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await expect(page.getByTestId("notification-live")).toContainText("保存しました")
    // 配信しない種類の通知は作られない（通知センターにも届かない）
    expect(await push("止めている間の業務の通知")).toBeNull()
    await toggle.click()
    await expect(toggle).toBeChecked()
    await expect(page.getByTestId("notification-live")).toContainText("保存しました")
    expect(await push("戻した後の業務の通知")).not.toBeNull()
    await page.getByTestId("app-notifications-trigger").click()
    const center = page.getByTestId("app-notifications")
    await expect(center.getByText("戻した後の業務の通知")).toBeVisible()
    await expect(center.getByText("止めている間の業務の通知")).toHaveCount(0)
  })

  test("removing the edit permission while editing protects the form and keeps the input", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=data.list")
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_takahashi"))
    await page.getByRole("button", { name: "続ける" }).click()
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-user", "usr_takahashi")
    await page.goto("/#/reference-app?route=data.edit&customerId=cus_0002")
    await expect(page.getByTestId("record-edit-title")).toBeVisible()
    await page.locator("#record-edit-note").fill("権限の変更の前のメモ")
    const roleId = await page.evaluate(() => window.__fdReference!.control.data().members.find((m) => m.userId === "usr_takahashi" && m.workspaceId === "ws_hq")!.roleId)
    await page.evaluate((rid) => {
      const c = window.__fdReference!.control
      const role = c.data().roles.find((r) => r.id === rid)!
      c.setRolePermissions(rid, role.permissions.filter((p) => p !== "customers.edit"))
    }, roleId)
    await expect(page.getByTestId("record-edit-submit")).toHaveAttribute("aria-disabled", "true")
    await expect(page.locator("#record-edit-note")).toHaveValue("権限の変更の前のメモ")
  })
})

test.describe("unknown results across screens", { tag: "@webkit" }, () => {
  for (const automatic of [true, false]) {
    test(`a still-sending approval remains unavailable after a round trip and a not-found status (${automatic ? "automatic refresh" : "manual check"})`, async ({ page }, info) => {
      await openAppAs(page, "usr_sato", "?route=dashboard.operational")
      const approve = page.locator("[data-testid^=ops-approve-]").first()
      await expect(approve).toBeEnabled()
      const id = (await approve.getAttribute("data-testid"))!.slice("ops-approve-".length)
      await page.evaluate(() => window.__fdReference!.control.hold("applications.decide", "before-execute"))
      await approve.click()
      await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().length)).toBe(1)
      const [original] = await page.evaluate(() => window.__fdReference!.control.requests("applications.decide").map((r) => r.operationId))
      await openFromSidebar(page, "顧客")
      await openFromSidebar(page, "業務の状況")
      // 戻った画面の自動更新を明示して、完了イベントによる再取得と利用者の照会を別々に確かめる。
      const auto = page.getByTestId("ops-auto")
      await expect(auto).toBeChecked()
      if (!automatic) {
        // 準備の操作。狭い幅では、直前に押したサイドバーの項目と同じ位置に来る。人より速い押下は止まるため、キーボードで切り替える
        await auto.press("Space")
        await expect(auto).not.toBeChecked()
      }
      const check = page.getByTestId(`ops-application-check-${id}`)
      await check.click()
      await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests("operations.status").at(-1)?.settled)).toBe(true)
      await expect(page.getByTestId(`ops-application-unknown-${id}`)).toBeVisible()
      await expect(page.getByText("処理されていませんでした。もう一度処理できます。")).toHaveCount(0)
      await expect(page.getByTestId(`ops-approve-${id}`)).toHaveCount(0)
      await expect(page.getByTestId(`ops-reject-${id}`)).toHaveCount(0)
      expect(await page.evaluate(() => window.__fdReference!.control.requests("operations.status").map((r) => r.key))).toEqual([original])
      expect(await page.evaluate(() => window.__fdReference!.control.requests("applications.decide").map((r) => ({ executed: r.executed, settled: r.settled })))).toEqual([{ executed: false, settled: false }])
      await page.screenshot({ path: info.outputPath("approval-still-sending.png") })
      await page.evaluate(async () => {
        const c = window.__fdReference!.control
        c.unhold("applications.decide")
        await c.release({})
      })
      if (!automatic) {
        // 自動更新を止めた場合だけ、完了後も残る確認ボタンを利用者が押す。
        await expect(check).toBeVisible()
        await expect(check).toBeEnabled()
        await check.click()
      }
      // 自動更新なら完了イベントから再取得した結果を示す。消えた確認ボタンを追いかけない。
      await expect(page.getByTestId(`ops-application-done-${id}`)).toHaveText("承認しました")
      await expect(check).toHaveCount(0)
      await expect(page.getByTestId(`ops-approve-${id}`)).toHaveCount(0)
      await expect(page.getByTestId(`ops-reject-${id}`)).toHaveCount(0)
      await expect(page.getByTestId(`ops-application-unknown-${id}`)).toHaveCount(0)
      expect(await page.evaluate((appId) => window.__fdReference!.control.data().applications.find((a) => a.id === appId)!.status, id)).toBe("approved")
      expect(await page.evaluate(() => window.__fdReference!.control.requests("applications.decide").map((r) => r.operationId))).toEqual([original])
    })
  }

  // 結果が不明の承認の追跡は、2 つのテストで確かめる（1 つのテストでは、画面の移動、組織の切り替え、利用者の切り替えの
  // 操作の合計が 30 秒の期限に近かった）。どちらも、新しい模擬のバックエンドで結果が不明の承認を作り（unknownApproval）、
  // それぞれの往復の後に、元の operationId での照会と、同じ operationId での処理し直しを確かめる（checkAndApproveAgain）。

  /** 業務の状況の画面（佐藤、本社）で、最初の申込の承認を送り、要求が届かずに結果が不明になった状態を作る */
  async function unknownApproval(page: Page) {
    await openAppAs(page, "usr_sato", "?route=dashboard.operational")
    const approve = page.locator("[data-testid^=ops-approve-]").first()
    await expect(approve).toBeEnabled()
    const id = (await approve.getAttribute("data-testid"))!.slice("ops-approve-".length)
    // 要求が届かない（処理されていない）。画面は結果が不明として扱う
    await page.evaluate(() => window.__fdReference!.control.failNext("applications.decide", "network-before", 1))
    await approve.click()
    const unknown = page.getByTestId(`ops-application-unknown-${id}`)
    await expect(unknown).toBeVisible()
    const decideOps = () => page.evaluate(() => window.__fdReference!.control.requests("applications.decide").map((r) => r.operationId))
    const statusOps = () => page.evaluate(() => window.__fdReference!.control.requests("operations.status").map((r) => r.key))
    const [original] = await decideOps()
    expect(original).toBeTruthy()
    return { id, unknown, decideOps, statusOps, original }
  }

  /** 照会は元の operationId で行い、届いていなければ同じ operationId で処理し直す（結果が不明を示した業務の状況の画面で、照会の前に呼ぶ） */
  async function checkAndApproveAgain(page: Page, { id, decideOps, statusOps, original }: Awaited<ReturnType<typeof unknownApproval>>) {
    expect(await statusOps()).toEqual([])
    await page.getByTestId(`ops-application-check-${id}`).click()
    await expect(page.getByTestId(`ops-application-notice-${id}`)).toHaveText("処理されていませんでした。もう一度処理できます。")
    expect(await statusOps()).toEqual([original])
    await clickAccepted(page.getByTestId(`ops-approve-${id}`))
    await expect(page.getByTestId(`ops-application-done-${id}`)).toHaveText("承認しました")
    expect(await decideOps()).toEqual([original, original])
    const status = await page.evaluate((appId) => window.__fdReference!.control.data().applications.find((a) => a.id === appId)!.status, id)
    expect(status).toBe("approved")
  }

  test("an approval with an unknown result stays blocked after leaving and returning and after switching to another workspace and back, is not shown in the other workspace, and is checked with the original operation ID", { tag: "@webkit" }, async ({ page }) => {
    const approval = await unknownApproval(page)
    const { id, unknown, decideOps, original } = approval

    // 画面を離れて戻る：結果が不明のまま示し、処理の操作を置かない（照会するまで、もう一度処理させない）
    await openFromSidebar(page, "顧客")
    await expectRoute(page, "data.list")
    await openFromSidebar(page, "業務の状況")
    await expectRoute(page, "dashboard.operational")
    await expect(unknown).toBeVisible()
    await expect(page.getByTestId(`ops-approve-${id}`)).toHaveCount(0)
    await expect(page.getByTestId(`ops-reject-${id}`)).toHaveCount(0)
    expect(await decideOps()).toEqual([original])
    await page.screenshot({ path: test.info().outputPath("approval-unknown-return.png"), fullPage: true })

    // A → B → A：別の組織には示さない。戻ると、同じ要求を追跡している
    await openAccountMenu(page)
    await page.getByTestId("app-workspace-ws_kyushu").click({ scroll: "none" })
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-workspace", "ws_kyushu")
    await expect(page.locator("[data-testid^=ops-application-unknown-]")).toHaveCount(0)
    await openAccountMenu(page)
    await page.getByTestId("app-workspace-ws_hq").click({ scroll: "none" })
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-workspace", "ws_hq")
    await expect(unknown).toBeVisible()
    await expect(page.getByTestId(`ops-approve-${id}`)).toHaveCount(0)

    // 組織を往復した後も、元の operationId で照会し、同じ operationId で処理し直す
    await checkAndApproveAgain(page, approval)
  })

  test("an approval with an unknown result is not shown to another user, and after the user returns it is still blocked and is checked with the original operation ID", { tag: "@webkit" }, async ({ page }) => {
    const approval = await unknownApproval(page)
    const { unknown } = approval

    // 別の利用者：前の利用者の要求を示さない
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_tanaka"))
    await page.getByRole("button", { name: "続ける" }).click()
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-user", "usr_tanaka")
    await openFromSidebar(page, "業務の状況")
    await expectRoute(page, "dashboard.operational")
    await expect(page.getByTestId("ops-queue-list")).toBeVisible()
    await expect(page.locator("[data-testid^=ops-application-unknown-]")).toHaveCount(0)

    // 同じ利用者に戻ると、同じ要求を追跡している。照会は元の operationId で行い、届いていなければ同じ operationId で処理し直す
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato"))
    await page.getByRole("button", { name: "続ける" }).click()
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-user", "usr_sato")
    await openFromSidebar(page, "業務の状況")
    await expect(unknown).toBeVisible()
    await checkAndApproveAgain(page, approval)
  })
})
