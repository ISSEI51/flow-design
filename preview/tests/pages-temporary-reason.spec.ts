import { expect, test, type Locator, type Page } from "@playwright/test"

import { openedOverlay } from "./helpers"
import { openAppAs } from "./pages-app-helpers"
import { collectPageErrors } from "./page-errors"

// item 70：接続や機能の状態が変わっても、操作の位置が変わらず、押している途中の押下が失われないこと。
//
// 方法：操作の上で pointerdown（マウス、タッチ）した後に、模擬のバックエンドの状態を変え、画面が新しい状態になるのを待ってから離す。
// - 状態に影響されない操作は、そのまま動く。
// - 止まった操作は、実行せずに、操作の近くの Popover（blocked-press-reason）で理由を示す。
// 状態が変わる前、変わった後、元に戻った後の、画面の中のすべての見える操作の位置を比べる。許すのは 1px 以下（小数の丸め）だけ。
//
// 修正の前（main の bda28f3a と PR #148）では、理由の行と障害の行が操作の上に加わり、次のように動いた
// （1440px と 390px。evidence: flow-design-evidence/item70-offline-reasons/base-move.jsonl）。
// - Operational Dashboard：オフラインで 138 / 246px、「ダッシュボードと分析」の停止で 513 / 925px、「申込」の停止で承認と却下がなくなる
// - Data List：オフラインで 74 / 116px。Record Detail：37 / 58px。Member Management：12 / 219px。Role Management：12 / 233px

collectPageErrors(test)

const MAIN = "[data-slot=app-shell-main]"
type Locale = "ja" | "en"
type Control = { setConnection(on: boolean): void; setServiceHealth(component: string, health: string): void }
const setState = (page: Page, component: string, on: boolean) =>
  page.evaluate(
    ([component, on]) => {
      const c = window.__fdReference!.control as unknown as Control
      if (component === "connection") c.setConnection(!on)
      else c.setServiceHealth(component, on ? "outage" : "operational")
    },
    [component, on] as const
  )

async function open(page: Page, locale: Locale, route: string) {
  // hash だけの移動は文書を読み込み直さないため、言語の指定を、最初の文書の URL に加える
  if (locale === "en") {
    await page.addInitScript(() => {
      if (location.pathname === "/" && !location.search) history.replaceState(null, "", `/?locale=en${location.hash}`)
    })
  }
  await openAppAs(page, "usr_sato", `?route=${route}`)
  await expect(page.locator(`${MAIN} h1`)).toBeVisible()
}

/**
 * Operational Dashboard を開く。処理が検品の途中で終わると、項目の内容が変わって下の操作が動く（状態の変化とは別の変化）。
 * そのため、見本の処理を先に終え、利用者が始めた、検品の間に終わらない長さの取り込みを 1 つ動かしておく
 */
async function openOperational(page: Page, locale: Locale) {
  await open(page, locale, "dashboard.strategic")
  const jobId = await page.evaluate(async () => {
    const { control, api } = window.__fdReference!
    for (const job of control.data().jobs.filter((j) => ["queued", "running", "cancel-requested"].includes(j.state))) control.setJobState(job.id, "succeeded")
    const before = new Set(control.data().jobs.map((j) => j.id))
    await api.imports.start(
      { userId: "usr_sato", workspaceId: "ws_hq" },
      { rows: Array.from({ length: 900 }, (_, i) => ({ row: i + 2, values: { name: `検品の会社 ${i}` } })), options: { duplicates: "skip", mode: "partial", fileName: "check.csv" } },
      { operationId: "op_temporary_reason" }
    )
    return control.data().jobs.find((j) => !before.has(j.id))!.id
  })
  await page.evaluate(() => { location.hash = "#/reference-app?route=dashboard.operational" })
  const job = page.locator(`[data-job-id="${jobId}"]`)
  await expect(job).toHaveAttribute("data-state", "running", { timeout: 15_000 })
  return job
}

/** 見える操作の位置を記録する。返した関数は、同じ要素が残り、同じ位置にあることを確かめる */
async function keepPositions(page: Page) {
  const read = () =>
    page.evaluate((main) => {
      const w = window as unknown as { __fdControls?: { element: Element; x: number; y: number; name: string }[] }
      const roots = [...document.querySelectorAll(`${main}, [role=dialog]:not([data-slot=blocked-press-reason])`)]
      const box = (e: Element) => {
        // 位置は、本文の scroll の量を除いて比べる（操作を押す前に、テストが本文を scroll するため）
        const scroller = e.closest(main)
        const r = e.getBoundingClientRect()
        return { x: r.x + window.scrollX + (scroller?.scrollLeft ?? 0), y: r.y + window.scrollY + (scroller?.scrollTop ?? 0), shown: r.width >= 2 && r.height >= 2 && getComputedStyle(e).visibility !== "hidden" }
      }
      if (!w.__fdControls) {
        w.__fdControls = roots
          .flatMap((r) => [...r.querySelectorAll("button, a[href], input, [role=combobox], [role=switch], [role=checkbox]")])
          .filter((e) => box(e).shown)
          .map((element) => ({ element, x: box(element).x, y: box(element).y, name: (element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40) }))
        return { count: w.__fdControls.length, moved: [] as string[] }
      }
      const moved = w.__fdControls.flatMap(({ element, x, y, name }) => {
        if (!element.isConnected) return [`${name}: removed`]
        const now = box(element)
        return Math.abs(now.x - x) > 1 || Math.abs(now.y - y) > 1 ? [`${name}: ${Math.round(now.x - x)}, ${Math.round(now.y - y)}`] : []
      })
      return { count: w.__fdControls.length, moved }
    }, MAIN)
  await page.evaluate(() => delete (window as unknown as { __fdControls?: unknown }).__fdControls)
  expect((await read()).count).toBeGreaterThan(2)
  return async (when: string) => expect((await read()).moved, when).toEqual([])
}

/** target を押し、離す前に change を行う。mobile は、指を置いてから離すまでの間に行う（タッチの合成ができる Chromium だけ） */
async function pressAcross(page: Page, target: Locator, change: () => Promise<void>, touch: boolean) {
  await target.scrollIntoViewIfNeeded()
  const box = (await target.boundingBox())!
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  if (touch) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] })
    await change()
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    return
  }
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await change()
  await page.mouse.up()
}

/** 支援技術が読む説明。Playwright の toHaveAccessibleDescription は、重なった空白を含めて比べるため、文の一部で確かめる */
const describes = (target: Locator, reason: string) => expect(target).toHaveAccessibleDescription(new RegExp(reason.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
/** 領域や操作が、新しい状態を反映するまで待つ。止まって残る場合と、外れる場合（修正の前）のどちらでも進み、続く位置の比較で判定する */
const reacted = (kept: () => Promise<boolean>, replaced: () => Promise<boolean>) => expect.poll(async () => (await kept()) || (await replaced())).toBe(true)
const popover = (page: Page) => page.locator("[data-slot=blocked-press-reason]")
/** 理由の文が、見える行になっていない（読み上げ用の文と、押したときの Popover だけ） */
const visibleLines = (page: Page, reason: string) =>
  page.locator(MAIN).evaluate(
    (main, reason) =>
      [...main.querySelectorAll("p, span, div")].filter((e) => e.childElementCount === 0 && e.textContent?.includes(reason) && e.getBoundingClientRect().width > 2).length,
    reason
  )

const text = {
  ja: {
    opsOffline: "接続できないため、処理できません。接続を確かめてから、もう一度操作してください。",
    opsApplications: "申込を利用できないため、操作できません。",
    opsJobs: "取り込みと長時間の処理を利用できないため、操作できません。",
    listOffline: "オフラインのため操作できません。接続が戻ると操作できます",
    adminService: "障害のため、この機能は一時的に利用できません",
    disconnected: "接続できません",
    issues: "機能の問題 1件",
  },
  en: {
    opsOffline: "Actions are unavailable while disconnected. Check the connection and try again.",
    opsApplications: "This action is unavailable because applications is not available.",
    opsJobs: "This action is unavailable because imports is not available.",
    listOffline: "This action is unavailable offline. It will be available when the connection returns.",
    adminService: "This feature is temporarily unavailable because of a service issue",
    disconnected: "Disconnected",
    issues: "1 service issue",
  },
} as const

for (const locale of ["ja", "en"] as const) {
  const T = text[locale]
  test.describe(`一時的な理由（${locale}）`, { tag: "@webkit" }, () => {
    const isTouch = (project: string) => project === "mobile"

    test("Operational Dashboard：オフラインになっても、承認の位置は変わらず、押した承認の近くに理由を示す。戻った後は承認できる", async ({ page }, info) => {
      const job = await openOperational(page, locale)
      const approve = page.locator("[data-testid^=ops-approve-]").first()
      await expect(approve).toBeEnabled()
      const cancel = job.getByRole("button", { name: locale === "en" ? "Cancel" : "キャンセル", exact: true })
      await expect(cancel).toBeEnabled()
      await expect(page.getByTestId("ops-workload")).toHaveAttribute("data-status", "ready")
      await approve.scrollIntoViewIfNeeded()
      const unmoved = await keepPositions(page)
      await pressAcross(page, approve, async () => {
        await setState(page, "connection", true)
        await expect(approve).toHaveAttribute("aria-disabled", "true")
        await expect(page.getByTestId("ops-connection")).toContainText(T.disconnected)
        await unmoved("offline (during the press)")
      }, isTouch(info.project.name))
      await expect(popover(page)).toHaveText(T.opsOffline)
      await unmoved("offline")
      await describes(approve, T.opsOffline)
      // 実行中の取り込みのキャンセルも、外さずに同じ場所で止める
      await expect(cancel).toHaveAttribute("aria-disabled", "true")
      await describes(cancel, T.opsOffline)
      expect(await visibleLines(page, T.opsOffline)).toBe(0)
      // 回復：同じ要素が残り、押している途中に回復しても、押下は失われない
      await page.keyboard.press("Escape")
      await expect(popover(page)).toHaveCount(0)
      const id = (await approve.getAttribute("data-testid"))!.replace("ops-approve-", "")
      await pressAcross(page, approve, async () => {
        await setState(page, "connection", false)
        await expect(approve).not.toHaveAttribute("aria-disabled", "true")
        await expect(page.getByTestId("operational-dashboard")).toHaveAttribute("data-connection", "online")
        await unmoved("reconnected")
      }, isTouch(info.project.name))
      await expect(page.getByTestId(`ops-application-done-${id}`)).toBeVisible()
    })

    test("Operational Dashboard：分析の停止の間も前の結果を残し、承認の位置を変えない。押している途中の承認は、そのまま実行する", async ({ page }, info) => {
      await openOperational(page, locale)
      const approve = page.locator("[data-testid^=ops-approve-]").first()
      await expect(approve).toBeEnabled()
      const processed = page.getByTestId("ops-processed")
      await expect(processed).toBeVisible()
      await approve.scrollIntoViewIfNeeded()
      const unmoved = await keepPositions(page)
      const id = (await approve.getAttribute("data-testid"))!.replace("ops-approve-", "")
      const failed = page.getByTestId("ops-workload").locator("[data-slot=analysis-region-refresh-failed]")
      await pressAcross(page, approve, async () => {
        await setState(page, "analytics", true)
        await reacted(async () => (await failed.getAttribute("data-visible", { timeout: 1000 }).catch(() => null)) === "true", async () => !(await processed.isVisible()))
        await unmoved("outage")
      }, isTouch(info.project.name))
      await expect(page.getByTestId(`ops-application-done-${id}`)).toBeVisible()
      // 前の結果は、いつの結果かと、更新していないことを添えて残す
      await expect(processed).toBeVisible()
      await failed.getByRole("button").click()
      await expect(page.locator("[data-slot=analysis-region-refresh-failed-detail]")).toContainText(locale === "en" ? "Previously loaded results are shown (Results as of" : "時点の結果を表示しています。")
      await page.keyboard.press("Escape")
      await expect(page.locator("[data-slot=analysis-region-refresh-failed-detail]")).toHaveCount(0)
      // 機能の問題は、ページのタイトルの右の確保した場所で示し、影響を Popover に置く
      const state = page.getByTestId("ops-service-state")
      await expect(state).toHaveText(T.issues)
      await state.click()
      await expect(page.getByTestId("ops-service-issues").getByRole("listitem")).toHaveCount(1)
      // 開いたまま回復したら、閉じて、フォーカスをページのタイトルへ移す
      await setState(page, "analytics", false)
      await expect(page.getByTestId("ops-state-detail")).toHaveCount(0)
      await expect(page.locator(`${MAIN} h1`)).toBeFocused()
      await expect(state).toBeHidden()
    })

    test("Operational Dashboard：申込と取り込みの停止は、その領域の操作だけを同じ位置で止め、押すと理由を示す", async ({ page }, info) => {
      await openOperational(page, locale)
      const approve = page.locator("[data-testid^=ops-approve-]").first()
      const check = page.locator("[data-testid^=ops-issue-check-]").first()
      await expect(approve).toBeEnabled()
      const unmoved = await keepPositions(page)
      for (const [component, target, other, reason] of [["applications", approve, check, T.opsApplications], ["imports", check, approve, T.opsJobs]] as const) {
        await pressAcross(page, target, async () => {
          await setState(page, component, true)
          await reacted(async () => (await target.count()) === 1 && (await target.getAttribute("aria-disabled")) === "true", async () => (await target.count()) === 0)
          await unmoved(`${component} (during the press)`)
        }, isTouch(info.project.name))
        await expect(popover(page)).toHaveText(reason)
        await describes(target, reason)
        await expect(other).not.toHaveAttribute("aria-disabled", "true")
        await unmoved(component)
        // 操作が押せるようになったら、理由を閉じる
        await setState(page, component, false)
        await expect(popover(page)).toHaveCount(0)
        await expect(target).not.toHaveAttribute("aria-disabled", "true")
        await unmoved(`${component} restored`)
      }
    })

    test("Operational Dashboard：開く前から停止していた領域は、回復しても、押すまで内容に替えない", async ({ page }) => {
      await open(page, locale, "dashboard.strategic")
      await setState(page, "analytics", true)
      await page.evaluate(() => { location.hash = "#/reference-app?route=dashboard.operational" })
      const notice = page.getByTestId("ops-region-unavailable")
      await expect(notice).toBeVisible()
      await expect(page.locator("[data-testid^=ops-approve-]").first()).toBeEnabled()
      const show = notice.getByRole("button")
      const processed = page.getByTestId("ops-processed")
      // 回復したときに、下の操作（承認など）の位置は変わらない
      const unmoved = await keepPositions(page)
      await setState(page, "analytics", false)
      await reacted(async () => (await show.count()) === 1 && (await show.isEnabled()), () => processed.isVisible())
      await unmoved("restored before a press")
      await setState(page, "analytics", true)
      await expect(show).toHaveAttribute("aria-disabled", "true")
      await show.click({ force: true })
      await expect(popover(page)).toHaveText(locale === "en" ? "Today's activity cannot be shown because analytics is not available." : "ダッシュボードと分析を利用できないため、表示できません。")
      await setState(page, "analytics", false)
      await expect(show).toBeEnabled()
      await unmoved("restored")
      await show.click()
      await expect(page.getByTestId("ops-processed")).toBeVisible()
      await expect(page.getByTestId("ops-workload").locator("[data-slot=section-title]")).toBeFocused()
    })

    test("Data List：オフラインになっても、絞り込みの押下は失われない。止めた登録は、押したときに、画面の言語で理由を示す", async ({ page }, info) => {
      await open(page, locale, "data.list")
      const create = page.getByTestId("data-list-create")
      await expect(create).toBeEnabled()
      await expect(page.locator("[data-slot=data-table-row-trigger]").first()).toBeVisible()
      const sheetTrigger = page.locator("[data-slot=data-table-row-trigger]").first()
      const unmoved = await keepPositions(page)
      await pressAcross(page, sheetTrigger, async () => {
        await setState(page, "connection", true)
        await expect(create).toHaveAttribute("aria-disabled", "true")
        await unmoved("offline")
      }, isTouch(info.project.name))
      const edit = page.getByTestId("data-list-sheet-edit")
      const sheet = page.locator("[data-slot=sheet-content]")
      await openedOverlay(sheet)
      await describes(edit, T.listOffline)
      await edit.click({ force: true })
      await expect(popover(page)).toHaveText(T.listOffline)
      await page.keyboard.press("Escape")
      await expect(popover(page)).toHaveCount(0)
      await page.keyboard.press("Escape")
      await expect(sheet).toHaveCount(0)
      await expect(sheetTrigger).toBeFocused()
      await create.click({ force: true })
      await expect(popover(page)).toHaveText(T.listOffline)
      await describes(create, T.listOffline)
      // 英語の画面に、日本語の理由を示さない（修正の前は、理由の文だけが翻訳を通っていなかった）
      if (locale === "en") expect(await page.locator("[data-temporary-reason], [data-slot=blocked-press-reason]").allInnerTexts()).not.toContainEqual(expect.stringMatching(/[ぁ-んァ-ヶ一-龠]/))
      expect(await visibleLines(page, T.listOffline)).toBe(0)
      await setState(page, "connection", false)
      await expect(create).toBeEnabled()
      await expect(popover(page)).toHaveCount(0)
      await unmoved("reconnected")
    })

    test("Record Detail：オフラインになっても、契約の登録の位置は変わらず、押すと理由を示す", async ({ page }, info) => {
      await open(page, locale, "data.list")
      const id = await page.evaluate(() => {
        const data = window.__fdReference!.control.data()
        const workspace = data.members.find((m) => m.userId === "usr_sato")!.workspaceId
        return data.customers.find((c) => c.workspaceId === workspace && c.status !== "archived")!.id
      })
      await page.evaluate((id) => { location.hash = `#/reference-app?route=data.detail&customerId=${id}` }, id)
      const contract = page.getByRole("button", { name: locale === "en" ? "Register contract" : "契約を登録" })
      await expect(contract).toBeEnabled()
      const unmoved = await keepPositions(page)
      await pressAcross(page, contract, async () => {
        await setState(page, "connection", true)
        await expect(contract).toHaveAttribute("aria-disabled", "true")
      }, isTouch(info.project.name))
      await unmoved("offline")
      await expect(popover(page)).toHaveText(T.listOffline)
      await describes(contract, T.listOffline)
      await setState(page, "connection", false)
      await expect(contract).toBeEnabled()
      await unmoved("reconnected")
    })

    for (const route of ["admin.members", "admin.roles"] as const) {
      test(`${route}：機能の停止とオフラインで、ほかの操作の位置は変わらない。止めた操作は、マウスと Enter で理由を示す`, async ({ page }, info) => {
        await open(page, locale, route)
        const blocked = page.getByRole("button", route === "admin.members" ? { name: locale === "en" ? "Invite member" : "メンバーを招待" } : { name: locale === "en" ? "Create role" : "ロールを作成" })
        await expect(blocked).toBeEnabled()
        const other = page.locator(`${MAIN} [role=combobox], ${MAIN} [data-slot=permission-matrix] button, ${MAIN} a[href], ${MAIN} button:not([data-testid$=-invite]):not([data-testid$=-create])`).first()
        await expect(other).toBeVisible()
        const unmoved = await keepPositions(page)
        for (const component of ["members", "connection"]) {
          await pressAcross(page, blocked, async () => {
            await setState(page, component, true)
            await expect(blocked).toHaveAttribute("aria-disabled", "true")
          }, isTouch(info.project.name))
          await unmoved(component)
          await expect(popover(page)).toBeVisible()
          const reason = (await popover(page).innerText()).trim()
          if (component === "members") expect(reason).toBe(T.adminService)
          await describes(blocked, reason)
          expect(await visibleLines(page, reason)).toBe(0)
          await page.keyboard.press("Escape")
          await expect(popover(page)).toHaveCount(0)
          // キーボード：止めた操作にフォーカスを置いたまま、Enter と Space で理由を示す。フォーカスは動かさない
          for (const key of ["Enter", "Space"]) {
            await blocked.focus()
            await page.keyboard.press(key)
            await expect(popover(page)).toBeVisible()
            await expect(blocked).toBeFocused()
            await page.keyboard.press("Escape")
            await expect(popover(page)).toHaveCount(0)
            await expect(blocked).toBeFocused()
          }
          await setState(page, component, false)
          await expect(blocked).toBeEnabled()
          await unmoved(`${component} restored`)
        }
      })
    }

    test("Member Management：招待の Dialog を開いたままオフラインになっても、キャンセルの位置は変わらず、招待を押すと理由を示す", async ({ page }) => {
      await open(page, locale, "admin.members")
      await page.getByTestId("members-invite").click()
      const submit = page.getByTestId("members-invite-submit")
      await openedOverlay(page.getByRole("dialog"))
      await page.getByRole("dialog").getByRole("textbox").first().fill("new.member@example.com")
      const unmoved = await keepPositions(page)
      await setState(page, "connection", true)
      await expect(submit).toHaveAccessibleDescription(locale === "en" ? /connection|offline/i : /接続|オフライン/)
      await unmoved("offline")
      await submit.click({ force: true })
      await expect(popover(page)).toBeVisible()
      // 理由の Popover を Escape で閉じても、Dialog と入力は残る
      await page.keyboard.press("Escape")
      await expect(popover(page)).toHaveCount(0)
      await expect(page.getByRole("alertdialog")).toHaveCount(0)
      await expect(page.getByRole("dialog").getByRole("textbox").first()).toHaveValue("new.member@example.com")
      // Tab で別の操作へ移ったときも閉じる
      await submit.focus()
      await page.keyboard.press("Enter")
      await expect(popover(page)).toBeVisible()
      await page.keyboard.press("Shift+Tab")
      await expect(submit).not.toBeFocused()
      await expect(popover(page)).toHaveCount(0)
      await setState(page, "connection", false)
      await unmoved("reconnected")
    })
  })
}
