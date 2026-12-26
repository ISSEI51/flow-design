import { expect, test, type Locator, type Page } from "@playwright/test"

import { openedOverlay } from "./helpers"
import { openAppAs } from "./pages-app-helpers"
import { collectPageErrors } from "./page-errors"
import { hold, release, requests as piRequests, setConfig, users } from "./patterns-integration-helpers"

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
  // Reference App の枠が画面を inert にしている間は、操作は見えていても、押しても何も起きない（pages-access-recheck.spec.ts の open と同じ）
  await expect(page.locator("[data-layout-pending]")).toHaveCount(0)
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
const banner = (page: Page) => page.getByTestId("app-banner").locator("[data-slot=system-banner-item]")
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
    listChecking: "接続を確認しています。確認できるまで操作できません",
    adminChecking: "接続を確認しています。確認できるまで、この操作は行えません",
    adminService: "障害のため、この機能は一時的に利用できません",
  },
  en: {
    opsOffline: "Actions are unavailable while disconnected. Check the connection and try again.",
    opsApplications: "This action is unavailable because applications is not available.",
    opsJobs: "This action is unavailable because imports is not available.",
    listOffline: "Unavailable offline. Available again when the connection returns.",
    listChecking: "Checking the connection. Unavailable until confirmed.",
    adminChecking: "Checking the connection. Unavailable until confirmed",
    adminService: "This feature is temporarily unavailable because of a service issue",
  },
} as const

for (const locale of ["ja", "en"] as const) {
  const T = text[locale]
  test.describe(`一時的な理由（${locale}）`, { tag: "@webkit" }, () => {
    const isTouch = (project: string) => project === "mobile"

    test("Operational Dashboard：オフラインになっても、承認の位置は変わらず、押した承認の近くに理由を示す。押している間に戻っても実行せず、次の押下で承認する", async ({ page }, info) => {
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
        await unmoved("offline (during the press)")
      }, isTouch(info.project.name))
      // ヘッダーは、押している間は表示を変えない（System Banner）。離した後に示す
      await expect(banner(page)).toHaveAttribute("data-condition", "offline")
      await expect(popover(page)).toHaveText(T.opsOffline)
      await unmoved("offline")
      await describes(approve, T.opsOffline)
      // 実行中の取り込みのキャンセルも、外さずに同じ場所で止める
      await expect(cancel).toHaveAttribute("aria-disabled", "true")
      await describes(cancel, T.opsOffline)
      expect(await visibleLines(page, T.opsOffline)).toBe(0)
      // 接続の状態はヘッダーに示し、タイトルの右に繰り返さない
      await expect(page.locator("[data-testid=ops-connection]")).toHaveCount(0)
      // 回復：同じ要素が残る。止まっている間に押し始めた押下では実行せず、次の押下ですぐに実行する
      await page.keyboard.press("Escape")
      await expect(popover(page)).toHaveCount(0)
      const id = (await approve.getAttribute("data-testid"))!.replace("ops-approve-", "")
      await pressAcross(page, approve, async () => {
        await setState(page, "connection", false)
        await expect(approve).not.toHaveAttribute("aria-disabled", "true")
        await expect(page.getByTestId("operational-dashboard")).toHaveAttribute("data-connection", "online")
        await unmoved("reconnected")
      }, isTouch(info.project.name))
      expect(await requests(page, "applications.decide")).toBe(0)
      await approve.click()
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
      // 機能の問題と影響は、ヘッダーが示す。タイトルの右に、同じ問題を繰り返さない
      await expect(banner(page)).toHaveAttribute("data-condition", "partial-outage")
      await expect(page.locator("[data-part=system-state]")).toHaveCount(1)
      await expect(page.getByTestId("ops-service-state")).toBeHidden()
      expect(await page.locator("[data-part=system-state]").innerText()).not.toMatch(/機能の問題|service issue/)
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
      // 模擬の処理が途中で終わると、その行の高さが変わる（状態ではなくデータの変化）。先に終わらせる
      await page.evaluate(() => {
        const { control } = window.__fdReference!
        for (const job of control.data().jobs.filter((j) => ["queued", "running", "cancel-requested"].includes(j.state))) control.setJobState(job.id, "succeeded")
      })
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

// ---------------------------------------------------------------- 押し始めたときに止まっていた操作（検品の指摘 2）
/** 画面の中のフォーカスした操作で、key を押している間に change を行う */
async function keyAcross(page: Page, target: Locator, key: "Enter" | "Space", change: () => Promise<void>) {
  await target.focus()
  await page.keyboard.down(key)
  await change()
  // 押し続けた場合の繰り返しの keydown（Enter では、そのたびに click が届く）
  await page.keyboard.down(key)
  await page.keyboard.up(key)
}
const requests = (page: Page, kind: string) => page.evaluate((kind) => window.__fdReference!.control.requests(kind).length, kind)
const usable = (target: Locator) => expect(target).not.toHaveAttribute("aria-disabled", "true")
const stopped = (target: Locator) => expect(target).toHaveAttribute("aria-disabled", "true")

test.describe("止まっている操作の押下", { tag: "@webkit" }, () => {
  test("押している間に操作が押せるようになっても、実行しない（マウスかタッチ、Enter、Space）。次の押下は、すぐに実行する", async ({ page }, info) => {
    const touch = info.project.name === "mobile"
    await openOperational(page, "ja")
    const row = page.locator("[data-application-id]").first()
    const approve = row.locator("[data-testid^=ops-approve-]")
    const id = (await approve.getAttribute("data-testid"))!.replace("ops-approve-", "")
    await usable(approve)
    const recover = async () => {
      await setState(page, "connection", false)
      await usable(approve)
    }
    for (const press of [(change: () => Promise<void>) => pressAcross(page, approve, change, touch), (change: () => Promise<void>) => keyAcross(page, approve, "Enter", change), (change: () => Promise<void>) => keyAcross(page, approve, "Space", change)]) {
      await setState(page, "connection", true)
      await stopped(approve)
      await press(recover)
      await expect(popover(page)).toHaveCount(0)
      // 実行していれば、要求はこの時点で記録されている（押下の処理は同期で要求を送る）
      expect(await requests(page, "applications.decide")).toBe(0)
      await usable(approve)
    }
    if (touch) await approve.tap()
    else await approve.click()
    await expect(page.getByTestId(`ops-application-done-${id}`)).toBeVisible()
    expect(await requests(page, "applications.decide")).toBe(1)
  })

  test("取り消せない処理の確認でも、止まっている間に押し始めた実行は、回復しても実行しない。押せる間に押し始めて、離すときに止まっていれば、理由を示す", async ({ page }, info) => {
    const touch = info.project.name === "mobile"
    await openOperational(page, "ja")
    await page.locator("[data-testid^=ops-reject-]").first().click()
    const dialog = page.getByRole("alertdialog")
    await openedOverlay(dialog)
    const reject = dialog.getByRole("button", { name: "却下する" })
    await setState(page, "connection", true)
    await stopped(reject)
    await pressAcross(page, reject, async () => {
      await setState(page, "connection", false)
      await usable(reject)
    }, touch)
    await expect(dialog).toBeVisible()
    expect(await requests(page, "applications.decide")).toBe(0)
    await pressAcross(page, reject, async () => {
      await setState(page, "connection", true)
      await stopped(reject)
    }, touch)
    await expect(popover(page)).toHaveText(text.ja.opsOffline)
    expect(await requests(page, "applications.decide")).toBe(0)
    await setState(page, "connection", false)
    await usable(reject)
    await reject.click()
    await expect(dialog).toHaveCount(0)
    expect(await requests(page, "applications.decide")).toBe(1)
  })
})

// メニューの項目は keydown で実行する（押し続けた場合の繰り返しも同じ）。pressProps を渡していない Portal の中のメニューでも、
// MenuBlockedReason を置いたメニューは、止まっている間に押し始めた項目を実行しない
test.describe("止まっているメニューの項目の押下", { tag: "@webkit" }, () => {
  const menus = {
    "Member Management（招待を送り直す）": {
      route: "admin.members",
      guard: "members-invite",
      item: "members-menu-resend",
      kind: "members.resend-invitation",
      trigger: async (page: Page) => {
        const id = await page.evaluate(() => (window.__fdReference!.control.data() as unknown as { invitations: { id: string; workspaceId: string; status?: string; state?: string }[] }).invitations.find((i) => i.workspaceId === "ws_hq" && !/revoked|accepted/.test(i.state ?? i.status ?? ""))!.id)
        return page.getByTestId(`members-row-menu-${id}`)
      },
    },
    "Data List（アーカイブ）": { route: "data.list", guard: "data-list-create", item: "data-list-row-archive", kind: "customers.archive", trigger: async (page: Page) => page.getByTestId("data-list-row-menu").first() },
    "Record Detail（アーカイブ）": { route: "data.detail", guard: "record-detail-edit", item: "record-detail-archive", kind: "customers.archive", trigger: async (page: Page) => page.getByTestId("record-detail-more") },
  } as const
  for (const [name, { route, guard, item: itemId, kind, trigger: find }] of Object.entries(menus)) {
    test(`${name}：押している間に回復しても、実行しない（Enter と Space の押し続け、マウス）。次の押下は実行する`, async ({ page }) => {
      await openScreen(page, "ja", { route, control: `[data-testid=${guard}]` })
      const trigger = await find(page)
      const item = page.getByTestId(itemId)
      const sent = () => requests(page, kind)
      const openMenu = async () => {
        await trigger.scrollIntoViewIfNeeded()
        await trigger.click()
        await openedOverlay(page.getByRole("menu"))
      }
      const press = async (how: "Enter" | "Space" | "mouse") => {
        const recover = async () => {
          await setState(page, "connection", false)
          await usable(item)
        }
        if (how === "mouse") {
          const box = (await item.boundingBox())!
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
          await page.mouse.down()
          await recover()
          await page.mouse.up()
          return
        }
        await item.focus()
        await expect(item).toBeFocused()
        await page.keyboard.down(how)
        await recover()
        // 押し続けた場合の繰り返しの keydown
        for (let i = 0; i < 3; i++) await page.keyboard.down(how)
        await page.keyboard.up(how)
      }
      for (const how of ["Enter", "Space", "mouse"] as const) {
        // 開く前に止まった場合と、開いている間に止まった場合
        for (const when of ["before", "after"] as const) {
          if (when === "after") await openMenu()
          await setState(page, "connection", true)
          if (when === "before") {
            await stopped(page.getByTestId(guard))
            await openMenu()
          }
          await stopped(item)
          await expect(item).toHaveAccessibleDescription(/オフライン/)
          await press(how)
          expect(await sent(), `${how}, stopped ${when} opening`).toBe(0)
          // 実行していれば、メニューは閉じている
          await expect(item).toBeVisible()
          await page.keyboard.press("Escape")
          await expect(page.getByRole("menu")).toHaveCount(0)
        }
      }
      await openMenu()
      await item.focus()
      await page.keyboard.press("Enter")
      await expect.poll(sent).toBe(1)
    })

    test(`${name}：トリガーを押したまま項目へ動かして離す操作は、動かしたときに止まっていた項目を実行しない。押せた項目は実行する`, async ({ page }) => {
      await openScreen(page, "ja", { route, control: `[data-testid=${guard}]` })
      const trigger = await find(page)
      const item = page.getByTestId(itemId)
      const center = async (target: Locator) => {
        const box = (await target.boundingBox())!
        return [box.x + box.width / 2, box.y + box.height / 2] as const
      }
      const recover = async () => {
        await setState(page, "connection", false)
        await usable(item)
      }
      for (const reached of ["stopped", "usable"] as const) {
        await setState(page, "connection", true)
        await stopped(page.getByTestId(guard))
        await trigger.scrollIntoViewIfNeeded()
        await page.mouse.move(...(await center(trigger)))
        await page.mouse.down()
        await openedOverlay(page.getByRole("menu"))
        await stopped(item)
        // Base UI は、トリガーを押してから 200ms の後に、離した位置の項目を実行する
        await page.waitForTimeout(300)
        if (reached === "usable") await recover()
        await page.mouse.move(...(await center(item)), { steps: 5 })
        if (reached === "stopped") {
          await recover()
          // 止まっていた項目から少し動かしても、同じ押下では実行しない
          const [x, y] = await center(item)
          await page.mouse.move(x + 4, y)
        }
        await page.mouse.up()
        if (reached === "stopped") {
          // 次の押下（クリック）は、すぐに実行できる
          expect(await requests(page, kind)).toBe(0)
          if (await item.count()) await page.keyboard.press("Escape")
          await expect(page.getByRole("menu")).toHaveCount(0)
        } else await expect.poll(() => requests(page, kind)).toBe(1)
      }
    })

    test(`${name}：キーを離したことが届かなかった後も、回復した項目をマウスで押すと実行する`, async ({ page }) => {
      await openScreen(page, "ja", { route, control: `[data-testid=${guard}]` })
      const trigger = await find(page)
      const item = page.getByTestId(itemId)
      await setState(page, "connection", true)
      await stopped(page.getByTestId(guard))
      await trigger.scrollIntoViewIfNeeded()
      await trigger.click()
      await openedOverlay(page.getByRole("menu"))
      await item.focus()
      // キーを押したままウィンドウを替えた場合と同じように、keyup を画面に届けない
      await page.evaluate(() => window.addEventListener("keyup", (event) => event.stopImmediatePropagation(), { capture: true, once: true }))
      await page.keyboard.press("Enter")
      await setState(page, "connection", false)
      await usable(item)
      await item.click()
      await expect.poll(() => requests(page, kind)).toBe(1)
    })
  }
})

test("Data List：一覧を取得し直している間に止めた行のメニューの項目は、理由を示す", { tag: "@webkit" }, async ({ page }) => {
  await openScreen(page, "ja", { route: "data.list", control: "[data-testid=data-list-create]" })
  const trigger = page.getByTestId("data-list-row-menu").first()
  await expect(trigger).toBeVisible()
  await page.evaluate(() => window.__fdReference!.control.hold("customers.list"))
  await page.getByRole("columnheader").getByRole("button").first().click()
  await trigger.click()
  const menu = page.getByRole("menu")
  await openedOverlay(menu)
  const archive = page.getByTestId("data-list-row-archive")
  await stopped(archive)
  await expect(archive).toHaveAccessibleDescription("一覧を取得し直すまで操作できません")
  // 押せる項目（詳細を開く、編集）が残るため、止まっている操作の名前を示す
  await expect(menu.locator("[data-slot=menu-blocked-reason]")).toHaveText("アーカイブ：一覧を取得し直すまで操作できません")
  await expect(menu.getByRole("menuitem", { name: "編集" })).not.toHaveAttribute("aria-disabled", "true")
  await page.evaluate(async () => { const c = window.__fdReference!.control; c.unhold("customers.list"); await c.release({ kind: "customers.list" }) })
  // 並べ替えで行が替わると、メニューは行と一緒に閉じる。開き直すと、理由はなく、項目を押せる
  await expect(menu).toHaveCount(0)
  await trigger.click()
  await openedOverlay(menu)
  await usable(archive)
  await expect(menu.locator("[data-slot=menu-blocked-reason]")).toBeHidden()
  await expect(archive).not.toHaveAccessibleDescription(/取得し直す/)
})

// 開いている間に理由の文が変わり、必要な行の数が変わっても、項目が動かないこと。描画ごとの位置を記録し、途中だけの移動も見つける
test.describe("開いているメニューの理由が変わる", { tag: "@webkit" }, () => {
  /** メニューの項目の位置と、理由の行に見えている文を、描画ごとに記録する。返した関数は、それまでの結果を返す */
  const watchMenu = async (page: Page) => {
    await page.evaluate(() => {
      const w = window as unknown as { __fdMenu?: { moved: number; lines: string[] } }
      const menu = document.querySelector("[role=menu]")!
      const items = [...menu.querySelectorAll("[role=menuitem]")]
      const places = () => items.map((e) => e.getBoundingClientRect().y)
      const first = places()
      const record = (w.__fdMenu = { moved: 0, lines: [] as string[] })
      const visibleLine = () => {
        const walker = document.createTreeWalker(menu.querySelector("[data-slot=menu-blocked-reason]")!, NodeFilter.SHOW_TEXT)
        let text = ""
        while (walker.nextNode()) {
          const parent = walker.currentNode.parentElement!
          if (getComputedStyle(parent).visibility !== "hidden" && parent.getBoundingClientRect().width > 2) text += walker.currentNode.nodeValue
        }
        return text
      }
      const frame = () => {
        if (!menu.isConnected) return
        places().forEach((y, i) => (record.moved = Math.max(record.moved, Math.abs(y - first[i]))))
        const line = visibleLine()
        if (line !== record.lines.at(-1)) record.lines.push(line)
        requestAnimationFrame(frame)
      }
      frame()
    })
    return () =>
      page.evaluate(async () => {
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
        const { moved, lines } = (window as unknown as { __fdMenu: { moved: number; lines: string[] } }).__fdMenu
        return { moved, lines: [...lines] }
      })
  }
  // names は、理由の前に示す、止めた操作の名前（接続と機能の停止の理由のとき）。checking は、接続の確認中の理由
  const menus = {
    "Data List": { names: { ja: "編集、アーカイブ：", en: "Edit, Archive: " }, checking: "listChecking", route: "data.list", guard: "data-list-create", item: "data-list-row-archive", trigger: (page: Page) => page.getByTestId("data-list-row-menu").first() },
    "Record Detail": { names: { ja: "", en: "" }, checking: "listChecking", route: "data.detail", guard: "record-detail-edit", item: "record-detail-archive", trigger: (page: Page) => page.getByTestId("record-detail-more") },
    "Member Management": { names: { ja: "「詳細を表示」以外：", en: "All except “Show details”: " }, checking: "adminChecking", route: "admin.members", guard: "members-invite", item: "members-menu-remove", trigger: (page: Page) => page.locator("[data-testid^=members-row-menu-]").first() },
  } as const
  const unavailable = { ja: "いまは操作できません", en: "Unavailable now" } as const
  /** 一覧を取得し直している間に、Data List の行のメニューを開く。names は、接続の理由が示す、止めた操作の名前 */
  const openLoadingMenu = async (page: Page, locale: Locale) => {
    await openScreen(page, locale, { route: "data.list", control: "[data-testid=data-list-create]" })
    const trigger = page.getByTestId("data-list-row-menu").first()
    const archive = page.getByTestId("data-list-row-archive")
    await expect(trigger).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.hold("customers.list"))
    await page.getByRole("columnheader").getByRole("button").first().click()
    await trigger.click()
    await openedOverlay(page.getByRole("menu"))
    await stopped(archive)
    return { names: menus["Data List"].names[locale], archive }
  }
  const menuWidths = Array.from({ length: 120 }, (_, i) => 160 + i * 4)
  /**
   * 開いたときの文の高さに収まる、最初の候補を返す（どれも収まらない場合は空）。書体によって必要な行の数が違うため、期待する文は、画面の中で
   * 測って決める。width を渡すと、メニューの幅を変えてから測る
   */
  const fitting = (page: Page, widths: (number | null)[], candidates: string[]) =>
    page.evaluate(
      ({ widths, candidates }) => {
        const menu = document.querySelector<HTMLElement>("[role=menu]")!
        const line = menu.querySelector<HTMLElement>("[data-slot=menu-blocked-reason]")!
        // 理由が開いたときと同じ間は、見えている文が、開いたときの文
        const opening = line.querySelector<HTMLElement>(":scope > [aria-hidden=true]") ?? (line.firstElementChild as HTMLElement)
        return widths.map((width) => {
          if (width) for (const name of ["width", "min-width", "max-width"]) menu.style.setProperty(name, `${width}px`)
          const height = (text: string) => {
            const probe = document.createElement("span")
            probe.style.cssText = `position:absolute;visibility:hidden;width:${opening.getBoundingClientRect().width}px`
            probe.textContent = text
            line.append(probe)
            const { offsetHeight } = probe
            probe.remove()
            return offsetHeight
          }
          return { width, expected: candidates.find((text) => height(text) <= opening.offsetHeight) ?? "", height: line.offsetHeight }
        })
      },
      { widths, candidates },
    )
  /** 理由の行に見えている文 */
  const shownReason = (page: Page) =>
    page.locator("[data-slot=menu-blocked-reason]").evaluate((line) => [...line.children].find((e) => e.getAttribute("aria-hidden") !== "true" && !e.classList.contains("sr-only"))?.textContent ?? "")

  for (const locale of ["ja", "en"] as const) {
    for (const [name, { names, checking, route, guard, item: itemId, trigger: find }] of Object.entries(menus)) {
      test(`${name}（${locale}）：オフラインから、接続の確認を経て回復するまで、項目は動かず、終わった理由を見せない`, async ({ page }) => {
        await openScreen(page, locale, { route, control: `[data-testid=${guard}]` })
        await setState(page, "connection", true)
        await stopped(page.getByTestId(guard))
        await find(page).scrollIntoViewIfNeeded()
        await find(page).click()
        await openedOverlay(page.getByRole("menu"))
        await stopped(page.getByTestId(itemId))
        const full = `${names[locale]}${text[locale][checking]}`
        const [{ expected }] = await fitting(page, [null], [full, `${names[locale]}${unavailable[locale]}`])
        // 通常のメニューの幅では、短い文に替えず、理由の全文を見せる（訳を長くして全文が消えたら、ここで失敗する）
        expect(expected).toBe(full)
        const seenSoFar = await watchMenu(page)
        await setState(page, "connection", false)
        await usable(page.getByTestId(itemId))
        await expect(page.locator("[data-slot=menu-blocked-reason]")).toBeHidden()
        const { moved, lines } = await seenSoFar()
        expect(moved).toBeLessThanOrEqual(0.5)
        // オフライン → 接続の確認中 → なし。前の理由は、次の理由に替わった後に見えない
        expect(lines[0]).toMatch(locale === "en" ? /offline/ : /オフライン/)
        expect(lines.slice(1)).toContain(expected)
        expect(lines.slice(1).join()).not.toMatch(/offline|オフライン/)
      })
    }

    test(`Data List（${locale}）：開いたときより長い理由に変わっても、項目は動かず、説明は新しい理由の全文になる`, async ({ page }) => {
      const reload = locale === "en" ? /^Archive: .*retrieved again/ : /^アーカイブ：一覧を取得し直す/
      const { names, archive } = await openLoadingMenu(page, locale)
      const [{ expected }] = await fitting(page, [null], [`${names}${text[locale].listOffline}`, `${names}${unavailable[locale]}`])
      const seenSoFar = await watchMenu(page)
      await setState(page, "connection", true)
      await expect(archive).toHaveAccessibleDescription(text[locale].listOffline)
      await expect(page.getByRole("menuitem", { name: locale === "en" ? "Edit" : "編集" })).toHaveAccessibleDescription(text[locale].listOffline)
      const changed = await seenSoFar()
      expect(changed.moved).toBeLessThanOrEqual(0.5)
      // 新しい理由は、開いたときより長い。書体によっては、同じ行の数に収まる
      expect(expected).not.toBe("")
      expect(changed.lines.at(-1)).toBe(expected)
      // 開いたときの理由に戻れば、その文をもう一度見せる
      await setState(page, "connection", false)
      await expect(archive).toHaveAccessibleDescription(locale === "en" ? /retrieved again/ : /取得し直す/)
      const { moved, lines } = await seenSoFar()
      expect(moved).toBeLessThanOrEqual(0.5)
      expect(lines[0]).toMatch(reload)
      expect(lines.at(-1)).toMatch(reload)
    })

    test(`Data List（${locale}）：開いている間にメニューの幅か文字の大きさが変わると、収まる文を選び直す`, async ({ page }) => {
      const { names, archive } = await openLoadingMenu(page, locale)
      const full = `${names}${text[locale].listOffline}`
      const short = `${names}${unavailable[locale]}`
      await setState(page, "connection", true)
      await expect(archive).toHaveAccessibleDescription(text[locale].listOffline)
      const measure = (widths: (number | null)[]) => fitting(page, widths, [full, short])
      const all = await measure(menuWidths)
      const wide = all.find((e) => e.expected === full)!.width
      const narrow = all.find((e) => e.expected !== full)!.width
      for (const width of [wide, narrow, wide]) {
        // height は、文を選び直す前の行の高さ。前の文が収まらない間も、メニューの高さを変えない（変わると、メニューの位置の計算が遅れる）
        const [{ expected, height }] = await measure([width])
        await expect.poll(() => shownReason(page), `メニューの幅 ${width}px`).toBe(expected)
        expect(await page.locator("[data-slot=menu-blocked-reason]").evaluate((line) => (line as HTMLElement).offsetHeight)).toBe(height)
        await expect(archive).toHaveAccessibleDescription(text[locale].listOffline)
      }
      await page.locator("[role=menu]").evaluate((menu) => ["width", "min-width", "max-width"].forEach((name) => (menu as HTMLElement).style.removeProperty(name)))
      for (const size of [100, 150, 200, 100]) {
        await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), size)
        await expect.poll(async () => (await shownReason(page)) === (await measure([null]))[0].expected, `文字の大きさ ${size}%`).toBe(true)
        await expect(archive).toHaveAccessibleDescription(text[locale].listOffline)
      }
    })

    test(`Member Management（${locale}）：接続の確認中に開き、機能が停止しても、項目は動かず、説明は新しい理由の全文になる`, async ({ page }) => {
      const { names, route, guard, item, trigger } = menus["Member Management"]
      const service = locale === "en" ? "This feature is temporarily unavailable because of a service issue" : text.ja.adminService
      await openScreen(page, locale, { route, control: `[data-testid=${guard}]` })
      await setState(page, "connection", true)
      await stopped(page.getByTestId(guard))
      await page.evaluate(() => window.__fdReference!.control.hold("system.probe"))
      await setState(page, "connection", false)
      await expect(page.getByTestId(guard)).toHaveAccessibleDescription(locale === "en" ? /Checking/ : /接続を確認/)
      await trigger(page).scrollIntoViewIfNeeded()
      await trigger(page).click()
      await openedOverlay(page.getByRole("menu"))
      const [{ expected }] = await fitting(page, [null], [`${names[locale]}${service}`, `${names[locale]}${unavailable[locale]}`])
      const seenSoFar = await watchMenu(page)
      await setState(page, "members", true)
      await expect(page.getByTestId(item)).toHaveAccessibleDescription(service)
      const { moved, lines } = await seenSoFar()
      expect(moved).toBeLessThanOrEqual(0.5)
      expect(lines[0]).toMatch(locale === "en" ? /Checking/ : /接続を確認/)
      expect(expected).not.toBe("")
      expect(lines.at(-1)).toBe(expected)
    })
  }

  // 接続の確認中の文は収まり、オフラインの文は収まらない幅を使う（確認中の文で選び直しが起きると、前の選択が残らず、確かめられない）。
  // 英語は 2 つの文の長さが近く、その幅があるかが書体で変わるため、日本語だけで確かめる
  test("Data List：開いたときの理由に戻っている間に幅が変わった後、同じ理由がもう一度現れても、収まる文を選び直す", async ({ page }) => {
    const { names, archive } = await openLoadingMenu(page, "ja")
    const offline = `${names}${text.ja.listOffline}`
    const checking = `${names}${text.ja.listChecking}`
    await setState(page, "connection", true)
    await expect(archive).toHaveAccessibleDescription(text.ja.listOffline)
    const [forOffline, forChecking] = [await fitting(page, menuWidths, [offline]), await fitting(page, menuWidths, [checking])]
    const narrow = forOffline.find((e, i) => !e.expected && forChecking[i].expected)!.width!
    const wide = forOffline.find((e) => e.expected && e.width! > narrow)!.width!
    await fitting(page, [narrow], [])
    await expect.poll(() => shownReason(page)).toBe(`${names}${unavailable.ja}`)
    await setState(page, "connection", false)
    await expect(archive).toHaveAccessibleDescription(/取得し直す/)
    await page.locator("[role=menu]").evaluate((menu, width) => ["width", "min-width", "max-width"].forEach((name) => (menu as HTMLElement).style.setProperty(name, `${width}px`)), wide)
    await setState(page, "connection", true)
    await expect(archive).toHaveAccessibleDescription(text.ja.listOffline)
    await expect.poll(() => shownReason(page)).toBe(offline)
  })

  // CI の WebKit で起きた順序（run 51506081481）を作る：大きさの変化が知らされ、文を選び直す前に、メニューが狭くなる。狭い幅で選んだ後、
  // 次の描画の前に、元の幅へ戻る。大きさは最後に知らされたときと同じため、ブラウザは変化を知らせない
  test("Data List：文を選び直す間だけメニューが狭くなっても、元の幅に収まる文を示す", async ({ page }) => {
    const { names, archive } = await openLoadingMenu(page, "ja")
    const offline = `${names}${text.ja.listOffline}`
    const all = await fitting(page, menuWidths, [offline])
    const narrow = all.find((e) => !e.expected)!.width!
    const wide = all.filter((e) => e.expected && e.width! > narrow).map((e) => e.width!)
    await fitting(page, [wide[0]], [])
    // 部品の監視より先に作ると、知らせも先に届く。ここで予約した処理は、文を選び直す処理の前に行われる
    await page.evaluate((narrow) => {
      const w = window as unknown as { __fdNarrowOnce: number | null; __fdNarrowed: string[] }
      w.__fdNarrowOnce = null
      w.__fdNarrowed = []
      const menu = document.querySelector<HTMLElement>("[role=menu]")!
      const line = menu.querySelector<HTMLElement>("[data-slot=menu-blocked-reason]")!
      const resize = (width: number) => ["width", "min-width", "max-width"].forEach((name) => menu.style.setProperty(name, `${width}px`))
      const channel = new MessageChannel()
      channel.port1.onmessage = ({ data }) => {
        resize(data.width)
        if (data.width === narrow) channel.port2.postMessage({ width: data.back })
      }
      new ResizeObserver(() => {
        const back = w.__fdNarrowOnce
        w.__fdNarrowOnce = null
        if (back) channel.port2.postMessage({ width: narrow, back })
      }).observe(line)
      new MutationObserver(() => w.__fdNarrowed.push(menu.style.width)).observe(menu, { attributes: true, attributeFilter: ["style"] })
    }, narrow)
    await setState(page, "connection", true)
    await expect(archive).toHaveAccessibleDescription(text.ja.listOffline)
    await expect.poll(() => shownReason(page)).toBe(offline)
    for (let i = 0; i < 6; i++) {
      const width = wide[1 + (i % 2)]
      await page.evaluate((width) => {
        const w = window as unknown as { __fdNarrowOnce: number | null; __fdNarrowed: string[] }
        w.__fdNarrowed.length = 0
        w.__fdNarrowOnce = width
        for (const name of ["width", "min-width", "max-width"]) document.querySelector<HTMLElement>("[role=menu]")!.style.setProperty(name, `${width}px`)
      }, width)
      await expect.poll(() => page.evaluate(() => (window as unknown as { __fdNarrowed: string[] }).__fdNarrowed)).toEqual([`${width}px`, `${narrow}px`, `${width}px`])
      await expect.poll(() => shownReason(page), `${i + 1} 回目`).toBe(offline)
      // 次の描画の後も変わらない
      await page.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame) })
      expect(await shownReason(page)).toBe(offline)
    }
  })
})

// ---------------------------------------------------------------- 理由の Popover（検品の指摘 3 と 6）
test.describe("理由の Popover", { tag: "@webkit" }, () => {
  test("別の Popover を開いたまま、止めた操作を押しても、1 回目の押下で理由を示し、フォーカスは押した操作にある", async ({ page }) => {
    await openOperational(page, "ja")
    const approves = page.locator("[data-testid^=ops-approve-]")
    await usable(approves.first())
    await setState(page, "applications", true)
    await stopped(approves.first())
    const other = page.locator("[data-slot=system-banner-details]")
    for (const [trigger, detail] of [
      [page.getByTestId("app-banner").getByRole("button"), other],
      [page.getByTestId("ops-queue").locator("[data-slot=analysis-region-refresh-failed]").getByRole("button"), page.locator("[data-slot=analysis-region-refresh-failed-detail]")],
    ] as const) {
      await trigger.click()
      await openedOverlay(detail)
      // 開いた Popover が重ならない、画面の中の操作を選ぶ
      const index = await approves.evaluateAll((all) => all.findIndex((e) => {
        const box = e.getBoundingClientRect()
        const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        return at !== null && e.contains(at)
      }))
      const approve = index < 0 ? approves.last() : approves.nth(index)
      if (index < 0) await approve.scrollIntoViewIfNeeded()
      await approve.click({ force: true })
      await expect(popover(page)).toHaveText(text.ja.opsApplications)
      // 閉じた Popover がフォーカスを戻し終えた後も、理由とフォーカスが残る
      await expect(detail).toHaveCount(0)
      // （閉じる動きの間は、閉じた理由もまだ DOM にある。動きが終わるまで待ってから確かめる）
      await page.waitForTimeout(400)
      await expect(popover(page)).toHaveText(text.ja.opsApplications, { timeout: 500 })
      await expect(approve).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(popover(page)).toHaveCount(0)
    }
  })

  test("理由は、押せる要素のない短い説明として示す（Dialog にしない）。同じ操作をもう一度押しても、閉じず、読み上げを繰り返さない", async ({ page }) => {
    await open(page, "ja", "data.list")
    const create = page.getByTestId("data-list-create")
    await setState(page, "connection", true)
    await stopped(create)
    await create.click({ force: true })
    // 名前は、中の文。Dialog ではない
    await expect(page.getByRole("tooltip", { name: text.ja.listOffline })).toBeVisible()
    await expect(page.getByRole("dialog")).toHaveCount(0)
    const live = page.locator("[role=status]", { hasText: text.ja.listOffline })
    await expect(live).toHaveCount(1)
    await live.evaluate((e) => {
      const w = window as unknown as { __fdLive: string[] }
      w.__fdLive = []
      new MutationObserver(() => w.__fdLive.push(e.textContent ?? "")).observe(e, { childList: true, characterData: true, subtree: true })
    })
    await create.click({ force: true })
    await create.dblclick({ force: true })
    await expect(popover(page)).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __fdLive: string[] }).__fdLive)).toEqual([])
    await page.keyboard.press("Escape")
    await expect(popover(page)).toHaveCount(0)
  })
})

// ---------------------------------------------------------------- 続く理由とメニュー（検品の指摘 4 と 5）
/** 自分のロールから、メンバーの管理の権限を外す（ほかの管理者による変更）。閲覧の権限は残る */
const loseManage = (page: Page) =>
  page.evaluate(() => {
    const { control } = window.__fdReference!
    const data = control.data()
    const role = data.roles.find((r) => r.id === data.members.find((m) => m.userId === "usr_sato" && m.workspaceId === "ws_hq")!.roleId)!
    control.setRolePermissions(role.id, role.permissions.filter((p) => p !== "members.manage"))
  })

for (const locale of ["ja", "en"] as const) {
  test.describe(`Member Management の理由（${locale}）`, { tag: "@webkit" }, () => {
    const permission = locale === "en" ? /requires the following permission/ : /権限が必要です/
    const openRowMenu = async (page: Page) => {
      const trigger = page.locator("[data-testid^=members-row-menu-]").first()
      await trigger.scrollIntoViewIfNeeded()
      await trigger.click()
      const menu = page.getByRole("menu")
      await openedOverlay(menu)
      return menu
    }

    test("確認と Dialog を開いている間に権限がなくなった場合は、理由を見える文で示す", async ({ page }) => {
      await open(page, locale, "admin.members")
      for (const [openIt, dialog, submit] of [
        [async () => (await openRowMenu(page)).getByTestId("members-menu-deactivate").click(), page.getByTestId("members-confirm"), page.getByTestId("members-confirm").getByRole("button").last()],
        [async () => (await openRowMenu(page)).getByTestId("members-menu-role").click(), page.getByTestId("members-role-dialog"), page.getByTestId("members-role-submit")],
        [() => page.getByTestId("members-invite").click(), page.getByRole("dialog"), page.getByTestId("members-invite-submit")],
      ] as const) {
        const before = await page.evaluate(() => { const d = window.__fdReference!.control.data(); const role = d.roles.find((r) => r.id === d.members.find((m) => m.userId === "usr_sato" && m.workspaceId === "ws_hq")!.roleId)!; return { id: role.id, permissions: [...role.permissions] } })
        await openIt()
        await openedOverlay(dialog)
        await loseManage(page)
        await stopped(submit)
        await expect(submit).toHaveAccessibleDescription(permission)
        const reason = dialog.getByText(permission).last()
        await expect(reason).toBeVisible()
        // 読み上げ用の文（1px）ではなく、読める大きさの文
        expect((await reason.boundingBox())!.width).toBeGreaterThan(40)
        await expect(reason).toBeInViewport()
        // 操作の横に並べない（狭い幅では、文が細くなり、ボタンが縦に伸びる）
        const [text, button] = [(await reason.boundingBox())!, (await submit.boundingBox())!]
        expect(text.y + text.height).toBeLessThanOrEqual(button.y + 1)
        await page.evaluate(({ id, permissions }) => window.__fdReference!.control.setRolePermissions(id, permissions), before)
        await expect(submit).not.toHaveAccessibleDescription(permission)
        await page.keyboard.press("Escape")
        await expect(dialog).toHaveCount(0)
        await expect(page.locator("[data-testid^=members-row-menu-]").first()).toBeVisible()
      }
    })

    test("行のメニューの止まった項目は、理由を説明に持ち、メニューの中に 1 回だけ見せる。開いている間に状態が変わっても、項目は動かない", async ({ page }) => {
      await open(page, locale, "admin.members")
      await expect(page.locator("[data-testid^=members-row-menu-]").first()).toBeVisible()
      const reason = locale === "en" ? /offline/i : /オフライン/
      await setState(page, "connection", true)
      await stopped(page.getByTestId("members-invite"))
      let menu = await openRowMenu(page)
      const items = menu.locator("[role=menuitem][aria-disabled=true]")
      await expect(items.first()).toBeVisible()
      const count = await items.count()
      expect(count).toBeGreaterThan(1)
      for (let i = 0; i < count; i++) await expect(items.nth(i)).toHaveAccessibleDescription(reason)
      const line = menu.getByText(reason)
      await expect(line).toHaveCount(1)
      await expect(line).toBeVisible()
      // 「詳細を表示」は押せるため、止まっているのがどの項目かを示す
      await expect(menu.locator("[data-slot=menu-blocked-reason]")).toHaveText(locale === "en" ? /^All except “Show details”: / : /^「詳細を表示」以外：/)
      expect((await line.boundingBox())!.width).toBeGreaterThan(40)
      const places = () => menu.getByRole("menuitem").evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().y)))
      const before = await places()
      await setState(page, "connection", false)
      await expect(menu.locator("[role=menuitem][aria-disabled=true]")).toHaveCount(0)
      expect(await places()).toEqual(before)
      await page.keyboard.press("Escape")
      await expect(menu).toHaveCount(0)
      // 開いた後に止まった場合：項目を動かさず、説明だけを加える（状態は、ヘッダーに見える）
      menu = await openRowMenu(page)
      const free = await places()
      await setState(page, "connection", true)
      await expect(items.first()).toHaveAccessibleDescription(reason)
      expect(await places()).toEqual(free)
      await expect(page.getByTestId("app-banner").locator("[data-slot=system-banner-item]")).toHaveAttribute("data-condition", "offline")
    })
  })
}

// ---------------------------------------------------------------- 状態と、押さなくても見える場所（検品の指摘 1）
// docs/web/patterns/permission-states.md の「状態を示す場所」の表と同じ組み合わせ。操作を止める状態のそれぞれを、各画面で作り、
// 何も押さずに、状態を示す文か記号が画面の中に見えることを確かめる。画面か状態を加えたら、表とここの両方に加える。

type Screen = {
  route: string
  /** 一時的な理由で止まる操作。状態によって画面の内容ごと外れる場合がある */
  control: string
  component: string
  /** 権限を確かめている間に見えるもの */
  checking: string
  /** 権限を確かめられなかったときに見えるもの */
  failed: string
  /** 時間のかかる処理：始める操作、要求の種類、処理中と結果が不明の間に見えるもの */
  work: { start: (page: Page) => Promise<void>; kind: string; busy: string; unknown: string }
}
const chooseRegion = async (page: Page) => {
  await page.locator("#record-create-region").click()
  await page.getByRole("option", { name: "関東" }).click()
}
const screens: Record<string, Screen> = {
  "Operational Dashboard": {
    route: "dashboard.operational",
    control: "[data-testid^=ops-approve-]",
    component: "applications",
    checking: "[data-testid=ops-access-state]",
    failed: "[data-testid=ops-access-error]",
    work: { start: (page) => page.locator("[data-testid^=ops-approve-]").first().click(), kind: "applications.decide", busy: "[data-testid^=ops-approve-][aria-busy=true]", unknown: "[data-testid^=ops-application-unknown-]" },
  },
  "Data List": {
    route: "data.list",
    control: "[data-testid=data-list-create]",
    component: "customers",
    checking: "[data-testid=data-list-access-pending]",
    failed: "[data-testid=data-list-access-pending]",
    work: {
      start: async (page) => {
        await page.locator("tbody [role=checkbox]").first().click()
        await page.getByTestId("data-list-bulk-archive").click()
        await page.getByTestId("data-list-bulk-confirm").getByRole("button").last().click()
      },
      kind: "customers.bulk",
      busy: "[data-slot=bulk-run-status]",
      unknown: "[data-testid=data-list-bulk-result]",
    },
  },
  "Record Detail": {
    route: "data.detail",
    control: "[data-testid=record-detail-edit]",
    component: "customers",
    checking: "[data-testid=record-detail-access-pending]",
    failed: "[data-testid=record-detail-access-pending]",
    work: {
      start: async (page) => {
        await page.getByTestId("record-detail-more").click()
        await page.getByTestId("record-detail-delete").click()
        await page.getByTestId("record-detail-delete-confirm").getByRole("button", { name: "顧客を削除" }).click()
      },
      kind: "customers.delete",
      busy: "[data-testid=record-detail-delete-confirm] button[aria-busy=true]",
      unknown: "[data-testid=record-detail-delete-unknown]",
    },
  },
  "Record Create": {
    route: "data.create",
    control: "[data-testid=record-create-submit]",
    component: "customers",
    checking: "[data-testid=record-create-submit][aria-busy=true]",
    failed: "[data-testid=record-create-access-unconfirmed]",
    work: {
      start: async (page) => {
        await chooseRegion(page)
        await page.locator("#record-create-name").fill("株式会社状態の確認")
        await page.getByTestId("record-create-submit").click()
      },
      kind: "customers.create",
      busy: "[data-testid=record-create-submit][aria-busy=true]",
      unknown: "[data-testid=record-create-error]",
    },
  },
  "Record Edit": {
    route: "data.edit",
    control: "[data-testid=record-edit-submit]",
    component: "customers",
    checking: "[data-testid=record-edit-access-pending]",
    failed: "[data-testid=record-edit-access-pending]",
    work: {
      start: async (page) => {
        await page.locator("#record-edit-name").fill("株式会社状態の確認")
        await page.getByTestId("record-edit-submit").click()
      },
      kind: "customers.update",
      busy: "[data-testid=record-edit-submit][aria-busy=true]",
      unknown: "[data-testid=record-edit-error-message]",
    },
  },
  "Member Management": {
    route: "admin.members",
    control: "[data-testid=members-invite]",
    component: "members",
    checking: "[data-testid=members-access-pending]",
    failed: "[data-testid=members-access-error]",
    work: {
      start: async (page) => {
        await page.locator("[data-testid^=members-row-menu-]").first().click()
        await page.getByTestId("members-menu-deactivate").click()
        await page.getByTestId("members-confirm").getByRole("button", { name: "利用を停止" }).click()
      },
      kind: "members.deactivate",
      busy: "[data-testid=members-confirm] button[aria-busy=true]",
      unknown: "[data-testid=members-unknown]",
    },
  },
  "Role Management": {
    route: "admin.roles&roleId=rol_hq_lead",
    control: "[data-testid=roles-edit]",
    component: "members",
    checking: "[data-testid=roles-access-pending]",
    failed: "[data-testid=roles-access-error]",
    work: {
      start: async (page) => {
        await page.getByTestId("roles-edit").click()
        await page.getByTestId("roles-editor-perm-check-audit.view").click()
        await page.getByTestId("roles-editor-save").click()
        await page.getByTestId("roles-impact-dialog").getByRole("button", { name: "保存する" }).click()
      },
      kind: "roles.update",
      busy: "[data-testid=roles-impact-dialog] button[aria-busy=true]",
      unknown: "[data-testid=roles-editor-error]",
    },
  },
}

/** 何も押さずに、状態を示すものが画面の中に見える（読み上げ用の 1px の文と、画面の外の表示は数えない） */
const seen = async (page: Page, selector: string, when: string) => {
  const place = page.locator(selector).first()
  await expect(place, when).toBeVisible()
  await expect(place, when).toBeInViewport()
  const box = (await place.boundingBox())!
  expect(Math.min(box.width, box.height), when).toBeGreaterThan(8)
}
const header = "[data-testid=app-banner] [data-slot=system-banner-item]"

async function openScreen(page: Page, locale: Locale, screen: Pick<Screen, "route" | "control">) {
  await open(page, locale, "data.list")
  await expect(page.getByTestId("data-list-create")).toBeVisible()
  // 契約のない顧客（削除できる）
  const id = await page.evaluate(() => {
    const data = window.__fdReference!.control.data()
    return data.customers.find((c) => c.workspaceId === "ws_hq" && c.status === "active" && !data.contracts.some((k) => k.customerId === c.id) && !data.applications.some((a) => (a as unknown as { customerId?: string }).customerId === c.id))!.id
  })
  if (screen.route !== "data.list") await page.evaluate((hash) => { location.hash = hash }, `#/reference-app?route=${screen.route}${/detail|edit/.test(screen.route) ? `&customerId=${id}` : ""}`)
  await expect(page.locator(screen.control).first()).toBeVisible()
}
/** 認可の変更の知らせを送る（権限は変えない）。画面は、最新の権限を確かめ直す */
const recheckAccess = (page: Page) =>
  page.evaluate(() => {
    const { control } = window.__fdReference!
    const data = control.data()
    const member = data.members.find((m) => m.userId === "usr_sato" && m.workspaceId === "ws_hq")!
    control.setMemberRole("ws_hq", "usr_sato", member.roleId)
  })

for (const [name, screen] of Object.entries(screens)) {
  for (const locale of ["ja", "en"] as const) {
    test(`${name}（${locale}）：接続、機能の停止、権限の確認の状態が、何も押さなくても画面に見える`, { tag: "@webkit" }, async ({ page }) => {
      await openScreen(page, locale, screen)
      const control = page.locator(screen.control).first()
      // オフライン
      await setState(page, "connection", true)
      await stopped(control)
      await expect(banner(page)).toHaveAttribute("data-condition", "offline")
      await seen(page, header, "offline")
      // 接続の確認中：端末はつながったが、サービスの応答をまだ受け取っていない
      await page.evaluate(() => window.__fdReference!.control.hold("system.probe"))
      await setState(page, "connection", false)
      await expect(banner(page)).toHaveAttribute("data-condition", "connecting")
      await expect(banner(page)).toHaveAccessibleName(locale === "en" ? /Checking the connection/ : /接続を確認しています/)
      await stopped(control)
      // 表示が続く（消えた問題を残している間だけの表示ではない）
      await page.waitForTimeout(2500)
      await seen(page, header, "connecting")
      await stopped(control)
      await page.evaluate(async () => { const c = window.__fdReference!.control; c.unhold("system.probe"); await c.release({ kind: "system.probe" }) })
      await expect(page.locator(header)).toHaveCount(0)
      // 機能の停止
      await setState(page, screen.component, true)
      await expect(banner(page)).toHaveAttribute("data-condition", "partial-outage")
      await seen(page, header, "outage")
      await setState(page, screen.component, false)
      await expect(page.locator(header)).toHaveCount(0)
      // 権限の確認中と、確認の失敗
      await page.evaluate(() => window.__fdReference!.control.hold("access.get"))
      await recheckAccess(page)
      await seen(page, screen.checking, "checking permissions")
      await page.evaluate(async () => { const c = window.__fdReference!.control; c.unhold("access.get"); c.failAlways("access.get", "network-before"); await c.release({ kind: "access.get" }) })
      await recheckAccess(page)
      await seen(page, screen.failed, "permissions not confirmed")
    })
  }

  test(`${name}：処理中と、結果が不明の状態が、何も押さなくても画面に見える`, { tag: "@webkit" }, async ({ page }) => {
    await openScreen(page, "ja", screen)
    await usable(page.locator(screen.control).first()).catch(() => undefined)
    const { start, kind, busy, unknown } = screen.work
    await page.evaluate((kind) => { const c = window.__fdReference!.control; c.failNext(kind, "network-before"); c.hold(kind) }, kind)
    await start(page)
    await seen(page, busy, "in progress")
    await page.evaluate(async (kind) => { const c = window.__fdReference!.control; c.unhold(kind); await c.release({ kind }) }, kind)
    // 確認の Dialog は、結果が不明であることを示して開いたまま残る。閉じた後は、画面に残る
    const dialogUnknown = page.locator("[data-slot=confirm-action-unknown]")
    await expect(dialogUnknown.or(page.locator(unknown)).first()).toBeVisible()
    if (await dialogUnknown.count()) {
      await seen(page, "[data-slot=confirm-action-unknown]", "unknown (dialog)")
      await page.getByRole("alertdialog").getByRole("button", { name: "閉じる" }).click()
    }
    await seen(page, unknown, "unknown")
  })
}

test("Operational Dashboard：接続が戻った後の権限の確認の間は、タイトルの右に示し、処理の操作を止めたままにする", { tag: "@webkit" }, async ({ page }) => {
  await openOperational(page, "ja")
  const approve = page.locator("[data-testid^=ops-approve-]").first()
  await usable(approve)
  await setState(page, "connection", true)
  await stopped(approve)
  await page.evaluate(() => window.__fdReference!.control.hold("access.get"))
  await setState(page, "connection", false)
  await expect(page.locator(header)).toHaveCount(0)
  await seen(page, "[data-testid=ops-access-state]", "checking permissions after recovery")
  await expect(page.getByTestId("ops-access-state")).toHaveText("権限を確認中")
  await stopped(approve)
  await describes(approve, "権限を確認しています")
  await page.evaluate(async () => { const c = window.__fdReference!.control; c.unhold("access.get"); await c.release({ kind: "access.get" }) })
  await usable(approve)
  await expect(page.getByTestId("ops-access-state")).toHaveCount(0)
})

test("サービスに届かない場合は、ヘッダーの詳細から再接続を試せる。ページの理由は、ヘッダーと食い違わない", { tag: "@webkit" }, async ({ page }) => {
  // 時計は、画面を開く前に置き換える。install は、Date を 0 から始まる時計に替えてから、現在の時刻を設定する（2 回の要求）。画面を開いた後では、
  // 模擬の時計の 250ms ごとの処理が、その間に 0 を読むことがあり、次の回で約 57 年進んで、ログインの期限が切れる（CI の run 51535371515）
  await page.clock.install()
  await open(page, "ja", "admin.members")
  const invite = page.getByTestId("members-invite")
  await usable(invite)
  await setState(page, "connection", true)
  // オフラインの間は、ページも「オフライン」と示す（「接続を確認しています」と示さない）
  await describes(invite, "オフラインのため利用できません")
  await expect(invite).not.toHaveAccessibleDescription(/接続を確認しています/)
  await page.evaluate(() => window.__fdReference!.control.failAlways("system.probe", "network-before"))
  await setState(page, "connection", false)
  // 自動の確認が上限に達するまで進める（間隔は 2、4、8、16 秒）
  await expect(async () => {
    await page.clock.runFor(5000)
    await expect(banner(page)).toHaveAccessibleName(/サービスに接続できません/, { timeout: 100 })
  }).toPass({ timeout: 20_000 })
  await banner(page).click()
  const retry = page.getByTestId("app-reconnect")
  await expect(retry).toBeVisible()
  await page.evaluate(() => window.__fdReference!.control.failAlways("system.probe", null))
  await retry.click()
  await page.clock.runFor(1000)
  await usable(invite)
})

// ---------------------------------------------------------------- Patterns の横断の検証画面
// 模擬のサーバー（window.__fdPi）と枠が、Reference App と違う。ヘッダーの状態と、操作の理由は、同じ接続の状態を使う
test.describe("Patterns の横断の検証画面", { tag: "@webkit" }, () => {
  const piBanner = (page: Page) => page.getByTestId("pi-banner").locator("[data-slot=system-banner-item]")
  const piText = {
    ja: { offline: "オフラインのため利用できません。接続が戻ると利用できます", checking: "接続を確認しています。確認できるまで、この操作は行えません", title: "接続を確認しています", failed: "一覧を取得し直すまで、エクスポートできません" },
    en: { offline: "Unavailable while offline. Reconnect to use this feature.", checking: "Checking the connection. This action is unavailable until the check finishes.", title: "Checking the connection", failed: "Export is unavailable until the list is loaded again." },
  } as const
  const screens = [
    { name: "顧客の一覧", route: "page=customers", stopped: "customers-export" },
    { name: "顧客の詳細", route: "page=customer&id=c01", stopped: "detail-edit" },
    { name: "顧客の編集", route: "page=customer-edit&id=c01", stopped: "edit-submit" },
    { name: "通知の設定", route: "page=settings", stopped: "setting-email" },
  ] as const
  /** ログインして画面を開く。helpers の openApp は日本語の名前で欄を探すため、型で探す */
  const openPi = async (page: Page, locale: Locale, route: string, prepare?: () => Promise<unknown>) => {
    await page.goto(`/${locale === "en" ? "?locale=en" : ""}#/patterns-integration?${route}`)
    await page.waitForFunction(() => Boolean((window as unknown as { __fdPi?: unknown }).__fdPi))
    await prepare?.()
    await page.evaluate((id) => (window as unknown as { __fdPi: { config: { setupDone: string[] } } }).__fdPi.config.setupDone.push(id), users.sato.id)
    const login = page.getByTestId("pi-login")
    await login.locator("input[type=email]").fill(users.sato.email)
    await login.locator("input[type=password]").fill("flow-design")
    await page.getByTestId("login-submit").click()
    await expect(page.getByTestId("pi-app")).toBeVisible()
  }
  /** 一覧の行が表示された（helpers の listReady は、日本語の金額で待つ） */
  const listReady = (page: Page) => expect(page.getByTestId("pi-customers").locator("[data-slot=data-table-row-trigger]").first()).toBeVisible()
  const box = async (target: Locator) => (await target.boundingBox())!

  for (const locale of ["ja", "en"] as const)
    for (const { name, route, stopped: id } of screens)
      test(`${name}（${locale}）：接続の確認が続く間、ヘッダーが確認中と示す。操作の理由と同じ時に替わり、操作は動かない`, async ({ page, context }) => {
        const T = piText[locale]
        await openPi(page, locale, route)
        const control = page.getByTestId(id)
        if (id === "customers-export") await listReady(page)
        if (id === "edit-submit") {
          // 入力があるときだけ保存できる。モバイルでは、欄にフォーカスがある間、保存の領域を固定しないため、欄を離れる
          const note = page.getByTestId("edit-form").locator("textarea").first()
          await note.fill("検品の入力")
          await note.blur()
        }
        await usable(control)
        await expect(page.getByTestId("notifications-trigger")).toBeVisible()
        const place = await box(control)
        await hold(page, "probe")
        await context.setOffline(true)
        await stopped(control)
        await describes(control, T.offline)
        await expect(piBanner(page)).toHaveAttribute("data-condition", "offline")
        expect(await box(control), "offline").toEqual(place)
        // 描画ごとに、操作の理由とヘッダーの組を記録する。理由が「確認中」の間に、ヘッダーが「オフライン」か空になることがない
        await page.evaluate(
          ([id, checking]) => {
            const w = window as unknown as { __fdPairs: string[] }
            w.__fdPairs = []
            const read = () => {
              const control = document.querySelector(`[data-testid=${id}]`)
              const reason = (control?.getAttribute("aria-describedby") ?? "").split(" ").map((x) => document.getElementById(x)?.textContent ?? "").join(" ")
              const head = document.querySelector("[data-testid=pi-banner] [data-slot=system-banner-item]")?.getAttribute("data-condition") ?? "none"
              const pair = `${reason.includes(checking) ? "checking" : "other"}/${head}`
              if (w.__fdPairs.at(-1) !== pair) w.__fdPairs.push(pair)
              requestAnimationFrame(read)
            }
            read()
          },
          [id, T.checking] as const
        )
        await context.setOffline(false)
        await describes(control, T.checking)
        await expect(piBanner(page)).toHaveAttribute("data-condition", "connecting")
        await expect(page.getByTestId("pi-banner")).toContainText(T.title)
        // 切断の表示が消えるまでの時間（2 秒）より長く続いても、残る
        await page.waitForTimeout(2500)
        await expect(piBanner(page)).toHaveAttribute("data-condition", "connecting")
        expect(await page.evaluate(() => (window as unknown as { __fdPairs: string[] }).__fdPairs)).toEqual(["other/offline", "checking/connecting"])
        expect(await box(control), "checking").toEqual(place)
        await hold(page, "probe", false)
        await release(page, { kind: "probe" })
        await usable(control)
        await expect(page.getByTestId("pi-banner")).toHaveAttribute("data-empty", "true")
        expect(await box(control), "online").toEqual(place)
      })

  test("最初の接続の確認が 1 秒より長く続く場合も、ヘッダーが確認中と示す", async ({ page }) => {
    await openPi(page, "ja", "page=customers", () => hold(page, "probe"))
    await describes(page.getByTestId("customers-export"), piText.ja.checking)
    await expect(piBanner(page)).toHaveAttribute("data-condition", "connecting")
    await hold(page, "probe", false)
    await release(page, { kind: "probe" })
    await usable(page.getByTestId("customers-export"))
    await expect(page.getByTestId("pi-banner")).toHaveAttribute("data-empty", "true")
  })

  test("通知の設定：Switch を押している間に切断しても、Switch は動かず、理由を示して変更しない。止まっている間に押し始めた Switch は、回復しても変更しない", async ({ page, context }, info) => {
    const touch = info.project.name === "mobile"
    await openPi(page, "ja", "page=settings")
    const email = page.getByTestId("setting-email")
    await expect(email).toBeChecked()
    await usable(email)
    const sent = async () => (await piRequests(page, "settings")).length
    const before = await sent()
    const place = await box(email)
    const offline = async () => {
      await context.setOffline(true)
      await stopped(email)
      expect(await box(email), "offline (during the press)").toEqual(place)
    }
    const online = async () => {
      await context.setOffline(false)
      await usable(email)
    }
    await pressAcross(page, email, offline, touch)
    await expect(popover(page)).toHaveText(piText.ja.offline)
    expect(await visibleLines(page, piText.ja.offline)).toBe(0)
    for (const key of ["Enter", "Space"]) {
      await page.keyboard.press("Escape")
      await expect(popover(page)).toHaveCount(0)
      await email.focus()
      await page.keyboard.press(key)
      await expect(popover(page)).toHaveText(piText.ja.offline)
      await expect(email).toBeFocused()
    }
    // 補足の説明も残る
    await expect(email).toHaveAccessibleDescription(/登録したメールアドレスにも送ります/)
    await pressAcross(page, email, online, touch)
    await expect(popover(page)).toHaveCount(0)
    await expect(email).toBeChecked()
    expect(await sent()).toBe(before)
    if (touch) await email.tap()
    else await email.click()
    await expect(email).not.toBeChecked()
    await expect.poll(sent).toBe(before + 1)
  })

  for (const locale of ["ja", "en"] as const)
    test(`顧客の一覧（${locale}）：取得し直しに失敗した後は、エクスポートできない理由を見える行に示す。切断が重なっても行は残り、取得できると消える`, async ({ page, context }) => {
      const T = piText[locale]
      await openPi(page, locale, "page=customers")
      await listReady(page)
      const control = page.getByTestId("customers-export")
      const line = page.getByTestId("export-load-failed")
      await usable(control)
      const place = await box(control)
      await setConfig(page, { listMode: "failed" })
      await context.setOffline(true)
      await stopped(control)
      await expect(line).toHaveCount(0)
      await context.setOffline(false)
      await expect(line).toHaveText(T.failed)
      await expect(line).toBeVisible()
      await stopped(control)
      await describes(control, T.failed)
      // 取得は終わっている：読み込みの表示を残さず、取得中の理由も示さない
      await expect(control).not.toHaveAttribute("aria-busy", "true")
      expect(await box(control)).toEqual(place)
      const top = await box(line)
      await context.setOffline(true)
      await describes(control, T.offline)
      expect(await box(line), "offline").toEqual(top)
      await setConfig(page, { listMode: "success" })
      await context.setOffline(false)
      await usable(control)
      await expect(line).toHaveCount(0)
      expect(await box(control)).toEqual(place)
    })
})
