import { expect, test, type Locator, type Page } from "@playwright/test"

import { menuOverflow, menuTextCut, openedOverlay } from "./helpers"
import { openAppAs } from "./pages-app-helpers"
import { openProfile } from "./pages-settings-helpers"
import { collectPageErrors } from "./page-errors"

// item 75：最新の権限の確認に失敗した後の再確認、入力の保持、フォーカス。
//
// 方法：模擬のバックエンドで、権限の変更の知らせを送り、access.get を失敗、保留、成功させる。
// ?registry-only で、プレビューだけが持つ補助（ContextDisplayFocus）を使わず、Registry の画面だけの動作を確かめる。
// 修正の前（7c39977c）：顧客の 4 画面には再確認の操作がなく、サービスが戻っても回復しなかった。確認の間に外れた操作のフォーカスは body に残った

collectPageErrors(test)

type Locale = "ja" | "en"
const retryName = /^(権限を再確認|Verify access again)$/
const h1 = (page: Page) => page.locator("[data-testid=app-main] h1")

async function open(page: Page, route: string, locale: Locale = "ja") {
  await page.addInitScript((en) => {
    if (location.pathname === "/" && !location.search) history.replaceState(null, "", `/?registry-only${en ? "&locale=en" : ""}${location.hash}`)
  }, locale === "en")
  await openAppAs(page, "usr_sato", `?route=${route}`)
  await expect(h1(page)).toBeVisible()
  // Reference App の枠は、自分の権限の取得が終わるまで、ホームになりうる画面（顧客の一覧など）を inert にする（app-shell.tsx の LayoutPending）。
  // 画面の権限の取得が先に終わると、操作は見えていてもフォーカスを受けず、focus() は何もしない
  await expect(page.locator("[data-layout-pending]")).toHaveCount(0)
}
/** 権限の変更の知らせ（この利用者の権限は変わらない）を送り、最新の権限の取得を、serviceBack を呼ぶまで失敗させる */
const failAccess = (page: Page) =>
  page.evaluate(() => {
    const c = window.__fdReference!.control
    c.failAlways("access.get", "unavailable")
    c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
  })
/** 権限の変更の知らせを送り、最新の権限の取得を、releaseAccess を呼ぶまで保留する */
const holdAccess = (page: Page) =>
  page.evaluate(() => {
    const c = window.__fdReference!.control
    c.hold("access.get")
    c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
  })
const releaseAccess = (page: Page) =>
  page.evaluate(async () => {
    const c = window.__fdReference!.control
    c.unhold("access.get")
    await c.release({ kind: "access.get" })
  })
/** 利用者は何も押さない。次の権限の変更の知らせで、確認に成功する */
const recoverByItself = (page: Page) =>
  page.evaluate(() => {
    const c = window.__fdReference!.control
    c.failAlways("access.get", null)
    c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
  })
const serviceBack = (page: Page) => page.evaluate(() => window.__fdReference!.control.failAlways("access.get", null))
const accessRequests = (page: Page) => page.evaluate(() => window.__fdReference!.control.requests("access.get").length)
const pressWithKeyboard = async (page: Page, control: Locator) => {
  await control.focus()
  await expect(control).toBeFocused()
  await page.keyboard.press("Enter")
}
const box = (locator: Locator) => locator.evaluate((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10) })

const customer = "&customerId=cus_0002"
const screens = {
  "Data List": { route: "data.list", id: "data-list", content: "[data-testid=data-list-search]" },
  "Record Detail": { route: `data.detail${customer}`, id: "record-detail", content: "[data-testid=record-detail-edit]" },
  "Record Edit": { route: `data.edit${customer}`, id: "record-edit", content: "#record-edit-name" },
  "Member Management": { route: "admin.members", id: "members", content: "[data-testid=members-list] input" },
  "Role Management": { route: "admin.roles", id: "roles", content: "[data-testid^=roles-item-]" },
} as const

test.describe("権限の再確認", { tag: "@webkit" }, () => {
  // 取得は自動ではやり直さない（useAccess は、知らせか reload でだけ取得する）。画面の「権限を再確認」で回復する。
  // 押したボタンは外れるため、フォーカスを見出しへ移す
  for (const [name, s] of Object.entries(screens))
    test(`${name}: the reader can verify access again after a failure, also when the retry fails, and the focus goes to the heading`, async ({ page }) => {
      await open(page, s.route)
      const content = page.locator(s.content).first()
      await expect(content).toBeVisible()
      await failAccess(page)
      const error = page.getByTestId(`${s.id}-access-error`)
      await expect(error).toBeVisible()
      await expect(content).toBeHidden()
      const retry = error.getByRole("button", { name: retryName })
      await pressWithKeyboard(page, retry)
      await expect(h1(page)).toBeFocused()
      await expect(error).toBeVisible()
      await expect(h1(page)).toBeFocused()
      const requests = await accessRequests(page)
      await serviceBack(page)
      await page.waitForTimeout(1000)
      expect(await accessRequests(page), "no request without the retry").toBe(requests)
      await expect(error).toBeVisible()
      // 支援技術の実行に相当する。ログインの後は main にフォーカスがあり、押したボタンはフォーカスを受けない
      await page.locator("main").evaluate((main) => main.focus({ preventScroll: true }))
      await retry.evaluate((button) => (button as HTMLButtonElement).click())
      await expect(error).toHaveCount(0)
      await expect(content).toBeVisible()
      await expect(h1(page)).toBeFocused()
    })

  test("Record Edit: the input is kept by the failure, the failed retry and the success", async ({ page }) => {
    await open(page, screens["Record Edit"].route)
    const name = page.locator("#record-edit-name")
    await name.fill("株式会社入力の保持")
    await failAccess(page)
    const error = page.getByTestId("record-edit-access-error")
    await expect(name).toHaveCount(0)
    // 入力欄が見えないため、入力が残っていることを示す
    await expect(error).toContainText("入力した内容は残っています。")
    await error.getByRole("button", { name: retryName }).click()
    await expect(error).toBeVisible()
    await serviceBack(page)
    await error.getByRole("button", { name: retryName }).click()
    await expect(name).toHaveValue("株式会社入力の保持")
    await expect(page.getByTestId("record-edit-submit")).not.toHaveAttribute("aria-disabled", "true")
  })

  // 状態の表示は、題名と入力欄の間の余白に重ねる。幅と言語によらず、入力欄とボタンを動かさない。
  // 修正の前は、ja の 320px と en の 320、390px で題名の次の行に折り返し、18px 下へ動いた
  for (const locale of ["ja", "en"] as const)
    test(`Record Create（${locale}）: the reader can verify access again beside the title; the input is kept and nothing moves`, async ({ page }) => {
      await open(page, "data.create", locale)
      const name = page.locator("#record-create-name")
      const submit = page.getByTestId("record-create-submit")
      await name.fill("株式会社入力の保持")
      await expect(submit).toBeVisible()
      const width = page.viewportSize()!.width
      for (const w of width < 768 ? [320, 390] : [1024, 1440]) {
        await page.setViewportSize({ width: w, height: 844 })
        const places = async () => ({ h1: await box(h1(page)), name: await box(name), submit: await box(submit) })
        let before = await places()
        await expect.poll(async () => { const last = before; before = await places(); return JSON.stringify(before) === JSON.stringify(last) }).toBe(true)
        await failAccess(page)
        const state = page.getByTestId("record-create-access-unconfirmed")
        await expect(state).toBeVisible()
        expect(await places(), `${w}px: failed`).toEqual(before)
        const label = await box(page.locator("[data-testid=record-create-form] label").first())
        const place = await box(state)
        expect(place[1] + place[3], `${w}px: above the first label`).toBeLessThanOrEqual(label[1])
        expect(place[0] + place[2]).toBeLessThanOrEqual(w)
        const retry = page.getByTestId("record-create-access-retry")
        // 再確認も失敗：入力は残り、表示が戻る
        await pressWithKeyboard(page, state)
        await retry.press("Enter")
        await expect(retry).toHaveCount(0)
        await expect(h1(page)).toBeFocused()
        await expect(state).toBeVisible()
        await expect(name).toHaveValue("株式会社入力の保持")
        await serviceBack(page)
        await state.click()
        await openedOverlay(page.locator("[data-slot=popover-content]"))
        await retry.click()
        await expect(state).toHaveCount(0)
        await expect(name).toHaveValue("株式会社入力の保持")
        expect(await places(), `${w}px: verified again`).toEqual(before)
      }
      // 必須の地域を選ぶと、登録できる（権限の理由で止まっていない）
      await page.locator("#record-create-region").click()
      await page.getByRole("listbox").getByRole("option").first().click()
      await expect(submit).not.toHaveAttribute("aria-disabled", "true")
    })

  test("Record Create in a Sheet: the reader can verify access again; the input is kept, nothing moves and the focus goes to the title of the Sheet", async ({ page }) => {
    await page.goto("/#/pages-record-create-sheet")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await page.getByTestId("data-list-create").click()
    const sheet = page.getByTestId("record-create-sheet")
    await openedOverlay(sheet)
    const name = page.locator("#record-create-sheet-name")
    await name.fill("株式会社入力の保持")
    let before = await box(name)
    await expect.poll(async () => { const last = before; before = await box(name); return JSON.stringify(before) === JSON.stringify(last) }).toBe(true)
    await failAccess(page)
    const state = page.getByTestId("record-create-access-unconfirmed")
    await expect(state).toBeVisible()
    expect(await box(name)).toEqual(before)
    await serviceBack(page)
    await pressWithKeyboard(page, state)
    await page.getByTestId("record-create-access-retry").press("Enter")
    await expect(state).toHaveCount(0)
    await expect(sheet.locator("[data-slot=sheet-title]")).toBeFocused()
    await expect(name).toHaveValue("株式会社入力の保持")
    expect(await box(name)).toEqual(before)
  })
})

// 押した操作、開いていた Popover、閉じる途中の Dialog が、確認の始めか終わりに外れる場合
test.describe("外れた操作の後のフォーカス", { tag: "@webkit" }, () => {
  /** 動きと、続くフォーカスの戻し（microtask、次の描画）が終わった後も、フォーカスが見出しにある */
  const staysOnHeading = async (page: Page) => {
    await expect(h1(page)).toBeFocused()
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests().every((r) => r.settled))).toBe(true)
    await page.waitForTimeout(400)
    await expect(h1(page)).toBeFocused()
  }
  const chooseRegion = async (page: Page) => {
    const region = page.locator("#record-create-region")
    await region.click()
    await page.getByRole("listbox").getByRole("option").nth(1).click()
    await expect(page.getByRole("listbox")).toHaveCount(0)
    await expect(region).toBeFocused()
  }

  // 修正の前は、地域の Select へ移り、次の下矢印キーが一覧を開いた
  for (const input of ["mouse", "keyboard"] as const)
    test(`Record Create（${input}）: after the retry the focus is on the heading, also when the region Select was used before`, async ({ page }) => {
      await open(page, "data.create")
      await chooseRegion(page)
      await failAccess(page)
      const state = page.getByTestId("record-create-access-unconfirmed")
      const retry = page.getByTestId("record-create-access-retry")
      await expect(state).toBeVisible()
      await serviceBack(page)
      if (input === "mouse") {
        await state.click()
        await openedOverlay(page.locator("[data-slot=popover-content]"))
        await retry.click()
      } else {
        await pressWithKeyboard(page, state)
        await expect(retry).toBeFocused()
        await page.keyboard.press("Enter")
      }
      await expect(state).toHaveCount(0)
      await staysOnHeading(page)
      await page.keyboard.press("ArrowDown")
      await expect(page.getByRole("listbox")).toHaveCount(0)
    })

  test("Record Create: Escape gives the focus back to the state, and a press on an input keeps the focus in the input", async ({ page }) => {
    await open(page, "data.create")
    await page.getByRole("button", { name: "連絡先とメモを入力" }).click()
    const email = page.locator("#record-create-email")
    await expect(email).toBeVisible()
    await chooseRegion(page)
    await failAccess(page)
    const state = page.getByTestId("record-create-access-unconfirmed")
    const popover = page.locator("[data-slot=popover-content]")
    await pressWithKeyboard(page, state)
    await openedOverlay(popover)
    await page.keyboard.press("Escape")
    await expect(popover).toHaveCount(0)
    await expect(state).toBeFocused()
    await pressWithKeyboard(page, state)
    await openedOverlay(popover)
    await email.click()
    await expect(popover).toHaveCount(0)
    await expect(email).toBeFocused()
  })

  // 修正の前は、フォームが外れた後に body に残った
  test("Record Create: when the retry finds that the permission was removed, the focus is on the heading", async ({ page }) => {
    await open(page, "data.create")
    await chooseRegion(page)
    await failAccess(page)
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", ["analytics.view"]))
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests().every((r) => r.settled))).toBe(true)
    await serviceBack(page)
    await pressWithKeyboard(page, page.getByTestId("record-create-access-unconfirmed"))
    await page.getByTestId("record-create-access-retry").press("Enter")
    await expect(page.getByTestId("record-create-forbidden")).toBeVisible()
    await staysOnHeading(page)
  })

  // 何も押していない場合。修正の前は、body に残った
  test("Record Create: when the permission to view is removed while an input has the focus, the focus is on the heading", async ({ page }) => {
    await open(page, "data.create")
    const name = page.locator("#record-create-name")
    await name.fill("検証")
    await expect(name).toBeFocused()
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", ["analytics.view"]))
    await expect(page.getByTestId("record-create-forbidden")).toBeVisible()
    await staysOnHeading(page)
  })

  test("Record Create: when the permission to view is removed and no control has the focus, the focus is not moved", async ({ page }) => {
    await open(page, "data.create")
    await expect(page.locator("#record-create-name")).toBeVisible()
    await page.evaluate(() => {
      ;(document.activeElement as HTMLElement | null)?.blur()
      window.__fdReference!.control.setRolePermissions("rol_hq_owner", ["analytics.view"])
    })
    await expect(page.getByTestId("record-create-forbidden")).toBeVisible()
    await page.waitForTimeout(400)
    await expect(h1(page)).not.toBeFocused()
  })

  // 修正の前は、確認が始まると、閉じる途中の Dialog の戻し先（その他の操作）が外れ、body に残った
  test("Record Detail: when the check starts while the delete dialog is closing, the focus is on the heading", async ({ page }) => {
    await open(page, screens["Record Detail"].route)
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click()
    const dialog = page.locator("[role=alertdialog], [role=dialog]")
    await openedOverlay(dialog)
    // Escape と、権限の変更の知らせの間に、時間を置かない
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("access.get")
      document.addEventListener("keyup", () => c.setRolePermissions("rol_hq_viewer", ["analytics.view"]), { once: true })
    })
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    await expect(h1(page)).toBeFocused()
    await releaseAccess(page)
    await expect(page.getByTestId("record-detail-edit")).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(false)
  })

  // 遅い端末の代わりに、閉じる動きを 1.2 秒にする。閉じた時点から固定の時間（300 ms）で判断していたときは、body に残った
  test("Record Detail: when the check starts late in a slow closing of the delete dialog, the focus is on the heading", async ({ page }) => {
    await open(page, screens["Record Detail"].route)
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click()
    const dialog = page.locator("[data-slot=alert-dialog-content]")
    await openedOverlay(dialog)
    await page.addStyleTag({ content: "[data-slot=alert-dialog-content], [data-slot=alert-dialog-overlay] { transition-duration: 1.2s !important }" })
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      const w = window as unknown as { __dialogAtCheck?: boolean }
      c.hold("access.get")
      document.addEventListener("keyup", () => setTimeout(() => {
        w.__dialogAtCheck = document.querySelector("[data-slot=alert-dialog-content]") !== null
        c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
      }, 600), { once: true })
    })
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    expect(await page.evaluate(() => (window as unknown as { __dialogAtCheck?: boolean }).__dialogAtCheck)).toBe(true)
    await expect(h1(page)).toBeFocused()
    await releaseAccess(page)
    await expect(page.getByTestId("record-detail-edit")).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(false)
  })

  // 修正の前は、閉じた後の 1 秒の間に確認が始まると、読んでいるだけの利用者（フォーカスは body）も見出しへ移し、位置が先頭に戻った
  test("Record Detail: a check that starts after the delete dialog has closed keeps the place of a reader without a focused control", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 })
    await open(page, screens["Record Detail"].route)
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click()
    const dialog = page.locator("[role=alertdialog], [role=dialog]")
    await openedOverlay(dialog)
    // 確認が文書から外れ、フォーカスが元の部品へ戻った後に、フォーカスを外し、スクロールし、権限の確認を始める。
    // 閉じる動きにかかる時間は端末の速さで変わるため、固定の時間を待たない
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("access.get")
      const w = window as unknown as { __placeN2?: number }
      // 製品（record-detail.tsx の deleteClosing）は、確認が外れた描画から数えて 3 回目の描画まで、フォーカスが戻る途中とみなす。
      // それが終わったことは画面に現れないため、条件がそろった後に 3 回の描画を待つ
      let left = 3
      const start = () => {
        const active = document.activeElement
        if (document.querySelector("[data-slot=alert-dialog-content]") || !active || active === document.body) left = 3
        else if (left-- === 0) {
          ;(active as HTMLElement).blur()
          const main = document.querySelector("[data-testid=app-main]")!
          main.scrollTop = 150
          w.__placeN2 = main.scrollTop
          c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
          return
        }
        requestAnimationFrame(start)
      }
      document.addEventListener("keyup", () => requestAnimationFrame(start), { once: true })
    })
    await page.keyboard.press("Escape")
    await expect.poll(() => page.evaluate(() => (window as unknown as { __placeN2?: number }).__placeN2)).toBe(150)
    await expect(page.getByTestId("record-detail-edit")).toHaveCount(0)
    await releaseAccess(page)
    await expect(page.getByTestId("record-detail-edit")).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests().every((r) => r.settled))).toBe(true)
    await page.waitForTimeout(400)
    expect(await page.evaluate(() => [document.activeElement === document.body, Math.round(document.querySelector("[data-testid=app-main]")!.scrollTop)])).toEqual([true, 150])
  })

  // 画面を開いた時点の確認に失敗した場合
  for (const [name, s] of Object.entries(screens))
    test(`${name}: when the first check fails, the reader can verify access again and the focus goes to the heading`, async ({ page }) => {
      await open(page, "dashboard.strategic")
      await page.evaluate(() => window.__fdReference!.control.failAlways("access.get", "unavailable"))
      await page.evaluate((route) => { location.hash = `#/reference-app?route=${route}` }, s.route)
      const error = page.getByTestId(`${s.id}-access-error`)
      await expect(error).toBeVisible()
      await expect(page.locator(s.content).first()).toBeHidden()
      await serviceBack(page)
      await pressWithKeyboard(page, error.getByRole("button", { name: retryName }))
      await expect(page.locator(s.content).first()).toBeVisible()
      await staysOnHeading(page)
    })
})

// 短い確認に成功した場合：確認の間はフォーカスを見出しに置き（body に落とさない）、内容が戻ったら、同じ操作へ戻す
const controls = {
  "Data List": { ...screens["Data List"], control: "[data-testid=data-list-search]" },
  "Record Detail": { ...screens["Record Detail"], control: "[data-testid=record-detail-edit]" },
  "Record Edit": { ...screens["Record Edit"], control: "#record-edit-name" },
  "Member Management": { ...screens["Member Management"], control: "[data-testid=members-list] tbody button" },
  "Member Management, search": { ...screens["Member Management"], control: "[data-testid=members-search]" },
  "Data List, row": { ...screens["Data List"], control: "[data-testid=app-main] tbody tr a, [data-testid=app-main] tbody tr button" },
  "Role Management": { ...screens["Role Management"], control: "[data-testid^=roles-item-]" },
} as const

test.describe("確認の間のフォーカス", { tag: "@webkit" }, () => {
  for (const [name, s] of Object.entries(controls))
    test(`${name}: a short check that succeeds gives the focus back to the same control`, async ({ page }) => {
      await open(page, s.route)
      const control = page.locator(s.control).last()
      await expect(control).toBeVisible()
      await expect(page.locator("[data-testid=app-main] [data-slot=skeleton]")).toHaveCount(0)
      const text = await control.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent)
      await control.focus()
      await expect(control).toBeFocused()
      await holdAccess(page)
      await expect(h1(page)).toBeFocused()
      await releaseAccess(page)
      await expect(control).toBeFocused({ timeout: 10_000 })
      // 確認の後の取得し直しの間に無効になり、フォーカスを失うことがない
      await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests().every((r) => r.settled))).toBe(true)
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      await expect(control).toBeFocused()
      expect(await page.evaluate(() => document.activeElement!.getAttribute("aria-label") ?? document.activeElement!.textContent)).toBe(text)
      await expect(control).toBeInViewport()
    })

  // 操作にフォーカスがない場合（読んでいるだけ）も、縦と、表の横の位置が戻る。
  // 修正の前の Record Detail は、内容が外れると自分で見出しへフォーカスを移し、利用者の操作と区別できず、位置が先頭に戻った
  for (const name of ["Data List", "Record Detail", "Member Management"] as const)
    test(`${name}: a short check that succeeds gives back the place in the page and in its table when no control has the focus`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 600 })
      await open(page, screens[name].route)
      const table = page.locator("[data-testid=app-main] [data-slot=table-container]").first()
      await expect(table.locator("tbody tr").first()).toBeVisible()
      await expect(page.locator("[data-testid=app-main] [data-slot=skeleton]")).toHaveCount(0)
      const place = () => page.evaluate(() => ["[data-testid=app-main]", "[data-testid=app-main] [data-slot=table-container]"].map((s) => { const e = document.querySelector(s)!; return [Math.round(e.scrollTop), Math.round(e.scrollLeft)] }))
      await page.evaluate(() => {
        ;(document.activeElement as HTMLElement | null)?.blur()
        document.querySelector("[data-testid=app-main]")!.scrollTop = 150
        document.querySelector("[data-testid=app-main] [data-slot=table-container]")!.scrollLeft = 40
      })
      const before = await place()
      expect(before).toEqual([[150, 0], [0, 40]])
      await holdAccess(page)
      await expect(page.locator(screens[name].content).first()).toBeHidden()
      await releaseAccess(page)
      await expect(table.locator("tbody tr").first()).toBeVisible()
      await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests().every((r) => r.settled))).toBe(true)
      await expect(page.locator("[data-testid=app-main] [data-slot=skeleton]")).toHaveCount(0)
      await expect.poll(place).toEqual(before)
    })

  // 業務の履歴は、詳細が届いた後に取得する。修正の前（v0.1.4 から v0.2.4）：詳細が届いた時点で「内容の表示が終わった」と数え、
  // 履歴の読み込みの短い表示に合わせた位置のまま、記録を消した（1440px で 193px、390px で 129px ずれた）。履歴の中の操作のフォーカスは h1 に残った
  const openHistory = async (page: Page, route: string = screens["Record Detail"].route) => {
    await page.setViewportSize({ width: page.viewportSize()!.width < 768 ? 390 : 1440, height: 600 })
    await open(page, route)
    await expect(page.getByTestId("record-detail-activity-item").first()).toBeVisible()
    await expect(page.locator("[data-testid=app-main] [data-slot=skeleton]")).toHaveCount(0)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  }
  const topOf = (page: Page, id: string) => page.getByTestId(id).evaluate((e) => Math.round(e.getBoundingClientRect().top))
  /** 確認を始めて成功させ、詳細だけを表示し、履歴の応答を保留した状態で止める */
  const checkWithoutHistory = async (page: Page, during?: (page: Page) => Promise<unknown>) => {
    await holdAccess(page)
    await expect(page.getByTestId("record-detail-activity")).toHaveCount(0)
    if (during) {
      await twoFrames(page)
      await during(page)
    }
    await page.evaluate(() => window.__fdReference!.control.hold("customers.activity"))
    await releaseAccess(page)
    await expect(page.getByTestId("record-detail-edit")).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().map((r) => r.kind))).toEqual(["customers.activity"])
    await page.evaluate(() => window.__fdReference!.control.settle())
  }
  /** 利用者の操作の監視は、次の描画から始まる */
  const twoFrames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
  const historyAnswers = async (page: Page) => {
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("customers.activity")
      await c.release({ kind: "customers.activity" })
    })
    await expect(page.getByTestId("record-detail-activity-item").first()).toBeVisible()
    await expect(page.locator("[data-testid=app-main] [data-slot=skeleton]")).toHaveCount(0)
  }
  for (const order of ["after the reader sees the details", "together with the details"] as const)
    test(`Record Detail: a short check that succeeds gives back the place in the history when the history answers ${order}`, async ({ page }) => {
      await openHistory(page)
      await page.getByTestId("app-main").evaluate((e) => (e.scrollTop = e.scrollHeight))
      const before = await topOf(page, "record-detail-activity")
      if (order === "after the reader sees the details") {
        await checkWithoutHistory(page)
        await historyAnswers(page)
      } else {
        await holdAccess(page)
        await expect(page.getByTestId("record-detail-activity")).toHaveCount(0)
        await releaseAccess(page)
        await expect(page.getByTestId("record-detail-activity-item").first()).toBeVisible()
      }
      await expect.poll(async () => Math.abs((await topOf(page, "record-detail-activity")) - before)).toBeLessThanOrEqual(1)
    })

  test("Record Detail: a short check that succeeds gives the focus back to a control in the history", async ({ page }) => {
    // cus_0077 は、業務の履歴が 9 件ある（1 回に 5 件を示すため、「さらに表示」がある）
    await openHistory(page, "data.detail&customerId=cus_0077")
    const more = page.getByTestId("record-detail-activity-more")
    await more.focus()
    await checkWithoutHistory(page)
    await expect(h1(page)).toBeFocused()
    // 見つからない操作を探す数回の描画より長く待つ
    await page.evaluate(async () => { for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(r)) })
    await historyAnswers(page)
    await expect(more).toBeFocused()
  })

  test("Record Detail: the place in the details and the focus return before the history answers, and the page does not move after the reader scrolls", async ({ page }) => {
    await openHistory(page)
    const main = page.getByTestId("app-main")
    const edit = page.getByTestId("record-detail-edit")
    await edit.focus()
    await main.evaluate((e) => (e.scrollTop = 120))
    const before = await topOf(page, "record-detail-basics")
    await checkWithoutHistory(page)
    await expect(edit).toBeFocused()
    await expect.poll(async () => Math.abs((await topOf(page, "record-detail-basics")) - before)).toBeLessThanOrEqual(1)
    await main.evaluate((e) => {
      e.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true }))
      e.scrollTop = 20
    })
    await historyAnswers(page)
    await page.evaluate(() => window.__fdReference!.control.settle())
    // WebKit は、取り消さない wheel の既定の動作でも少し動くことがある。前の場所（120）へ戻らないことを確かめる
    expect(await main.evaluate((e) => e.scrollTop)).toBeLessThan(70)
    await expect(edit).toBeFocused()
  })

  test("Record Detail: a second check while the history loads keeps the first place in the history", async ({ page }) => {
    await openHistory(page)
    await page.getByTestId("app-main").evaluate((e) => (e.scrollTop = e.scrollHeight))
    const before = await topOf(page, "record-detail-activity")
    await checkWithoutHistory(page)
    // 履歴の読み込みの短い表示では、同じ場所を示せない。この位置を、読んでいた場所として記録しない
    expect(Math.abs((await topOf(page, "record-detail-activity")) - before)).toBeGreaterThan(50)
    await holdAccess(page)
    await expect(page.getByTestId("record-detail-activity")).toHaveCount(0)
    await releaseAccess(page)
    await expect(page.getByTestId("record-detail-edit")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.settle())
    await historyAnswers(page)
    await expect.poll(async () => Math.abs((await topOf(page, "record-detail-activity")) - before)).toBeLessThanOrEqual(1)
  })

  test("Record Detail: the place in the history returns when the focus was on a control outside the visible part", async ({ page }) => {
    await openHistory(page)
    const edit = page.getByTestId("record-detail-edit")
    await edit.focus()
    await page.getByTestId("app-main").evaluate((e) => (e.scrollTop = e.scrollHeight))
    const before = await topOf(page, "record-detail-activity")
    await checkWithoutHistory(page)
    // 画面が戻したフォーカスは、利用者の操作として扱わない
    await expect(edit).toBeFocused()
    await historyAnswers(page)
    await expect.poll(async () => Math.abs((await topOf(page, "record-detail-activity")) - before)).toBeLessThanOrEqual(1)
    await expect(edit).toBeFocused()
  })

  // 履歴を待つ間に利用者が操作した場合は、位置も、フォーカスも動かさない（フォーカスは、見えていない「さらに表示」へ移さない）
  const actions = {
    wheel: (page: Page) => page.getByTestId("app-main").evaluate((e) => void e.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true }))),
    touch: (page: Page) => page.getByTestId("app-main").evaluate((e) => void e.dispatchEvent(new Event("touchmove", { bubbles: true }))),
    key: (page: Page) => page.keyboard.press("Shift"),
    // ポインターやキーのイベントを送らない実行（支援技術など）
    "click without pointer events": (page: Page) => h1(page).evaluate((e) => (e as HTMLElement).click()),
  }
  for (const [name, act] of Object.entries(actions))
    test(`Record Detail: after a ${name} while the history loads, neither the page nor the focus moves`, async ({ page }) => {
      await openHistory(page, "data.detail&customerId=cus_0077")
      const main = page.getByTestId("app-main")
      const more = page.getByTestId("record-detail-activity-more")
      await more.focus()
      await main.evaluate((e) => (e.scrollTop = e.scrollHeight))
      await checkWithoutHistory(page)
      await expect(h1(page)).toBeFocused()
      await twoFrames(page)
      // 読み込みの表示が履歴に替わるとき、WebKit は、応答の時刻によって、自分のスクロールアンカーで動くことがある（v0.2.4 でも同じ）。
      // 画面が動かしたかどうかだけを確かめるため、止める
      const at = await main.evaluate((e) => {
        e.style.setProperty("overflow-anchor", "none")
        return e.scrollTop
      })
      // スクロールしない（スクロールは、イベントがなくても操作として扱うため、ここではイベントの監視だけを確かめる）
      await act(page)
      await historyAnswers(page)
      await page.evaluate(() => window.__fdReference!.control.settle())
      await expect(more).toBeAttached()
      // 前の場所は、100px 以上離れている。WebKit は、取り消さない wheel の既定の動作でも少し動くことがある
      expect(Math.abs((await main.evaluate((e) => e.scrollTop)) - at)).toBeLessThan(50)
      await expect(h1(page)).toBeFocused()
    })

  // 内容を表示した直後の操作。この間は、フォーカスの移動だけを数えない（製品と画面が、フォーカスを戻すため）
  for (const type of ["wheel", "keydown", "pointerdown"] as const)
    test(`Record Detail: after a ${type} in the first frame that shows the details, neither the page nor the focus moves when the history answers`, async ({ page }) => {
      await openHistory(page, "data.detail&customerId=cus_0077")
      const main = page.getByTestId("app-main")
      const more = page.getByTestId("record-detail-activity-more")
      await more.focus()
      await main.evaluate((e) => (e.scrollTop = e.scrollHeight))
      await page.evaluate((type) => {
        let hidden = false
        const seen = new MutationObserver(() => {
          const shown = document.querySelector("[data-testid=record-detail-edit]") !== null
          hidden ||= !shown
          if (!hidden || !shown) return
          seen.disconnect()
          const area = document.querySelector("[data-testid=app-main]")!
          const init = { bubbles: true }
          area.dispatchEvent(type === "wheel" ? new WheelEvent(type, init) : type === "keydown" ? new KeyboardEvent(type, { ...init, key: "PageUp" }) : new PointerEvent(type, init))
          area.scrollTop = 20
          area.setAttribute("data-test-acted", "")
        })
        seen.observe(document.body, { childList: true, subtree: true })
      }, type)
      await checkWithoutHistory(page)
      await expect(main).toHaveAttribute("data-test-acted", "")
      await historyAnswers(page)
      await page.evaluate(() => window.__fdReference!.control.settle())
      await expect(more).toBeAttached()
      expect(await main.evaluate((e) => e.scrollTop)).toBeLessThan(70)
      await expect(more).not.toBeFocused()
    })

  // イベントを伴わないスクロール（支援技術、ページ内の検索など）。高さが同じ描画で変わっても、変化の分より大きい移動は、利用者の操作とする
  for (const height of [0, 100])
    test(`Record Detail: after a scroll without other events${height ? " in the frame in which the height changes" : ""} while the history loads, neither the page nor the focus moves`, async ({ page }) => {
      await openHistory(page, "data.detail&customerId=cus_0077")
      const main = page.getByTestId("app-main")
      const more = page.getByTestId("record-detail-activity-more")
      await more.focus()
      await main.evaluate((e) => (e.scrollTop = e.scrollHeight))
      await checkWithoutHistory(page)
      for (let i = 0; i < 5; i++) await twoFrames(page)
      await h1(page).evaluate((e, height) => {
        if (height) document.querySelector("[data-testid=record-detail]")!.appendChild(document.createElement("div")).style.cssText = `flex:none;height:${height}px`
        e.scrollIntoView({ behavior: "instant" })
      }, height)
      await twoFrames(page)
      const at = await main.evaluate((e) => e.scrollTop)
      await historyAnswers(page)
      await page.evaluate(() => window.__fdReference!.control.settle())
      await expect(more).toBeAttached()
      expect(Math.abs((await main.evaluate((e) => e.scrollTop)) - at)).toBeLessThanOrEqual(1)
      await expect(h1(page)).toBeFocused()
    })

  test("Record Detail: after a table scrolls sideways without other events while the history loads, it stays there", async ({ page }) => {
    await openHistory(page)
    // 契約の表が横にスクロールする幅にする
    await page.setViewportSize({ width: 390, height: 600 })
    const table = page.getByTestId("record-detail").locator("[data-slot=table-container]").first()
    const left = () => table.evaluate((e) => Math.round(e.scrollLeft))
    await table.evaluate((e) => (e.scrollLeft = 100))
    expect(await left()).toBe(100)
    await checkWithoutHistory(page)
    await expect.poll(left).toBe(100)
    for (let i = 0; i < 5; i++) await twoFrames(page)
    await table.evaluate((e) => (e.scrollLeft = 30))
    await twoFrames(page)
    await historyAnswers(page)
    await page.evaluate(() => window.__fdReference!.control.settle())
    expect(await left()).toBe(30)
  })

  // 回転の後、WebKit が位置を合わせる移動は、高さの変化で説明できない（利用者の操作として数えると、webkit-mobile で 400px ずれる）
  const rotate = async (page: Page, times: number) => {
    const { width, height } = page.viewportSize()!
    for (let i = 1; i <= times; i++) {
      await page.setViewportSize(i % 2 ? { width: height, height: width } : { width, height })
      for (let n = 0; n < 4; n++) await twoFrames(page)
    }
  }
  const readHistory = async (page: Page) => {
    await openHistory(page, "data.detail&customerId=cus_0077")
    await page.setViewportSize({ width: 390, height: 600 })
    const more = page.getByTestId("record-detail-activity-more")
    await more.focus()
    await page.getByTestId("app-main").evaluate((e) => (e.scrollTop = e.scrollHeight))
    await twoFrames(page)
    return { more, before: await topOf(page, "record-detail-activity") }
  }
  for (const times of [1, 2])
    test(`Record Detail: the place in the history and the focus return when the phone is rotated ${times === 1 ? "once" : "and rotated back"} while the history loads`, async ({ page }) => {
      const { more, before } = await readHistory(page)
      await checkWithoutHistory(page)
      for (let i = 0; i < 5; i++) await twoFrames(page)
      await rotate(page, times)
      await historyAnswers(page)
      await expect(more).toBeFocused()
      await expect.poll(async () => Math.abs((await topOf(page, "record-detail-activity")) - before)).toBeLessThanOrEqual(1)
    })

  test("Record Detail: a wheel just after a change of the window size counts as an action of the reader", async ({ page }) => {
    const { more } = await readHistory(page)
    await checkWithoutHistory(page)
    for (let i = 0; i < 5; i++) await twoFrames(page)
    await page.evaluate(() => {
      window.addEventListener("resize", () => requestAnimationFrame(() => document.querySelector("[data-testid=app-main]")!.dispatchEvent(new WheelEvent("wheel", { bubbles: true }))), { once: true })
    })
    await rotate(page, 1)
    await historyAnswers(page)
    await page.evaluate(() => window.__fdReference!.control.settle())
    await expect(more).toBeAttached()
    await expect(h1(page)).toBeFocused()
  })

  test("Record Detail: the place, the table and the focus return when the product scrolls its areas smoothly", async ({ page }) => {
    await openHistory(page, "data.detail&customerId=cus_0077")
    await page.setViewportSize({ width: 390, height: 600 })
    await page.addStyleTag({ content: "[data-testid=app-main], [data-slot=table-container] { scroll-behavior: smooth !important }" })
    const table = page.getByTestId("record-detail").locator("[data-slot=table-container]").first()
    const more = page.getByTestId("record-detail-activity-more")
    await more.evaluate((e) => e.focus({ preventScroll: true }))
    await table.evaluate((e) => e.scrollTo({ left: 100, behavior: "instant" }))
    await page.getByTestId("app-main").evaluate((e) => e.scrollTo({ top: e.scrollHeight, behavior: "instant" }))
    await twoFrames(page)
    const before = await topOf(page, "record-detail-activity")
    await checkWithoutHistory(page)
    // 滑らかなスクロールが続く時間より長く待つ
    for (let i = 0; i < 30; i++) await twoFrames(page)
    await historyAnswers(page)
    await expect(more).toBeFocused()
    await expect.poll(async () => Math.abs((await topOf(page, "record-detail-activity")) - before)).toBeLessThanOrEqual(1)
    expect(await table.evaluate((e) => Math.round(e.scrollLeft))).toBe(100)
  })

  // 内容を表示した描画で、次の確認が始まる。始めるのを待っていた監視が残ると、画面が戻したフォーカスを、利用者の操作として数える
  test("Record Detail: the place in the history and the focus return when a second check starts in the frame that shows the details", async ({ page }) => {
    await openHistory(page)
    const edit = page.getByTestId("record-detail-edit")
    await edit.focus()
    await page.getByTestId("app-main").evaluate((e) => (e.scrollTop = e.scrollHeight))
    const before = await topOf(page, "record-detail-activity")
    await holdAccess(page)
    await expect(page.getByTestId("record-detail-activity")).toHaveCount(0)
    await twoFrames(page)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("customers.activity")
      const shown = new MutationObserver(() => {
        if (!document.querySelector("[data-testid=record-detail-edit]")) return
        shown.disconnect()
        c.hold("access.get")
        c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
        document.body.setAttribute("data-test-second", "")
      })
      shown.observe(document.body, { childList: true, subtree: true })
    })
    await releaseAccess(page)
    await expect(page.locator("body")).toHaveAttribute("data-test-second", "")
    await expect(page.getByTestId("record-detail-activity")).toHaveCount(0)
    for (let i = 0; i < 3; i++) await twoFrames(page)
    await releaseAccess(page)
    await expect(edit).toBeFocused()
    for (let i = 0; i < 5; i++) await twoFrames(page)
    await historyAnswers(page)
    await expect.poll(async () => Math.abs((await topOf(page, "record-detail-activity")) - before)).toBeLessThanOrEqual(1)
    await expect(edit).toBeFocused()
  })

  test("Record Detail: a change of the height and a scroll of another area while the history loads do not count as an action of the reader", async ({ page }) => {
    await openHistory(page, "data.detail&customerId=cus_0077")
    const main = page.getByTestId("app-main")
    const more = page.getByTestId("record-detail-activity-more")
    await more.focus()
    await main.evaluate((e) => (e.scrollTop = e.scrollHeight))
    const before = await topOf(page, "record-detail-activity")
    await checkWithoutHistory(page)
    for (let i = 0; i < 5; i++) await twoFrames(page)
    // 読んでいる場所より上が高くなる（位置を合わせるのは、ブラウザ）。同時に、画面の中の別の領域がスクロールする
    await page.getByTestId("record-detail").evaluate((root) => {
      const area = document.createElement("div")
      area.style.cssText = "flex:none;height:100px;overflow:auto"
      area.innerHTML = '<div style="height:1000px"></div>'
      root.prepend(area)
      area.scrollTop = 500
    })
    for (let i = 0; i < 3; i++) await twoFrames(page)
    await historyAnswers(page)
    await expect.poll(async () => Math.abs((await topOf(page, "record-detail-activity")) - before)).toBeLessThanOrEqual(1)
    await expect(more).toBeFocused()
  })

  test("Record Detail: after a wheel during the check, the focus does not move to the history when it answers later", async ({ page }) => {
    await openHistory(page, "data.detail&customerId=cus_0077")
    const more = page.getByTestId("record-detail-activity-more")
    await more.focus()
    await checkWithoutHistory(page, actions.wheel)
    await expect(h1(page)).toBeFocused()
    // 見つからない操作を探す数回の描画より長く待つ
    for (let i = 0; i < 5; i++) await twoFrames(page)
    await historyAnswers(page)
    await expect(more).toBeAttached()
    await twoFrames(page)
    await expect(h1(page)).toBeFocused()
  })

  test("Record Detail: after a press on retry in the history, the focus is on the title of the history", async ({ page }) => {
    await openHistory(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.activity", "unavailable"))
    await holdAccess(page)
    await expect(page.getByTestId("record-detail-activity")).toHaveCount(0)
    await releaseAccess(page)
    const retry = page.getByTestId("record-detail-activity-error").getByRole("button")
    await retry.focus()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("record-detail-activity-item").first()).toBeVisible()
    await expect(page.getByTestId("record-detail-activity").locator("[data-slot=section-title]")).toBeFocused()
  })

  test("Record Detail: a scroll of another area between a change of the height and the movement that follows it does not count as an action of the reader", async ({ page }) => {
    await openHistory(page, "data.detail&customerId=cus_0077")
    const main = page.getByTestId("app-main")
    const more = page.getByTestId("record-detail-activity-more")
    await more.focus()
    await main.evaluate((e) => (e.scrollTop = e.scrollHeight))
    const before = await topOf(page, "record-detail-activity")
    await checkWithoutHistory(page)
    for (let i = 0; i < 5; i++) await twoFrames(page)
    // ブラウザの代わりに、テストが、後の描画で位置を合わせる（WebKit で、この順序になることがある）
    await main.evaluate((e) => e.style.setProperty("overflow-anchor", "none"))
    await page.getByTestId("record-detail").evaluate((root) => {
      const area = document.createElement("div")
      area.style.cssText = "flex:none;height:100px;overflow:auto"
      area.innerHTML = '<div style="height:1000px"></div>'
      root.prepend(area)
      area.scrollTop = 500
    })
    for (let i = 0; i < 3; i++) await twoFrames(page)
    await main.evaluate((e) => (e.scrollTop += 100))
    for (let i = 0; i < 3; i++) await twoFrames(page)
    await historyAnswers(page)
    await expect(more).toBeFocused()
    await expect.poll(async () => Math.abs((await topOf(page, "record-detail-activity")) - before)).toBeLessThanOrEqual(1)
  })

  test("Record Edit: the cursor returns to its place in the input", async ({ page }) => {
    await open(page, screens["Record Edit"].route)
    const name = page.locator("#record-edit-name")
    await name.fill("株式会社入力の保持")
    await name.evaluate((e) => (e as HTMLInputElement).setSelectionRange(3, 5))
    await holdAccess(page)
    await expect(h1(page)).toBeFocused()
    await releaseAccess(page)
    await expect(name).toBeFocused()
    expect(await name.evaluate((e) => [(e as HTMLInputElement).selectionStart, (e as HTMLInputElement).selectionEnd])).toEqual([3, 5])
  })

  test("Data List: a control that the reader chose during the check keeps the focus", async ({ page }) => {
    await open(page, "data.list")
    const search = page.getByTestId("data-list-search")
    await search.focus()
    await expect(search).toBeFocused()
    await holdAccess(page)
    await expect(h1(page)).toBeFocused()
    const bell = page.locator('[data-slot=app-shell-header] button[aria-label^="お知らせ"]')
    await bell.focus()
    await releaseAccess(page)
    await expect(search).toBeVisible()
    await page.waitForTimeout(300)
    await expect(bell).toBeFocused()
  })

  test("Data List: after a failed check the focus stays on the heading when the content returns by itself", async ({ page }) => {
    await open(page, "data.list")
    const search = page.getByTestId("data-list-search")
    await search.focus()
    await expect(search).toBeFocused()
    await failAccess(page)
    await expect(page.getByTestId("data-list-access-error")).toBeVisible()
    await expect(h1(page)).toBeFocused()
    await recoverByItself(page)
    await expect(search).toBeVisible()
    await page.waitForTimeout(300)
    await expect(h1(page)).toBeFocused()
  })
})

// 文字の大きさ 200%（スマートフォンの幅）で、ページが横にスクロールしない。広い表は、自分の範囲の中で横にスクロールする。
// 修正の前：再確認のボタン（DataRegionError）が 43〜201px、ページ送りと表示件数が 81〜190px、main の右の外に出た
test.describe("200% の文字", { tag: "@webkit" }, () => {
  const routes = {
    ...Object.fromEntries(Object.entries(screens).map(([name, s]) => [name, s.route])),
    "Record Create": "data.create",
    "Analysis Overview": "analytics.overview&period=this-month&comparison=previous-month",
    "Comparison Report": "analytics.comparison&period=this-month&comparison=previous-month",
    "Drill-down Detail": "analytics.drill-down&metric=churned-customers&from=2026-07-01&to=2026-09-30",
  }
  for (const [name, route] of Object.entries(routes))
    test(`${name}: with 200 % text the page does not scroll sideways, also while access cannot be verified`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await open(page, route, "en")
      await expect(page.locator("[data-testid=app-main] [data-slot=skeleton]")).toHaveCount(0)
      await page.evaluate(() => { document.documentElement.style.fontSize = "200%" })
      const main = page.getByTestId("app-main")
      // 幅を変えた後、部品が置き方を測り直して落ち着いた値を読む（直後の 0 を合格にしない）
      const overflow = () =>
        main.evaluate(async (e) => {
          let last = -1
          for (let same = 0; same < 10; ) {
            const now = e.scrollWidth - e.clientWidth
            same = now === last ? same + 1 : 0
            last = now
            await new Promise((r) => setTimeout(r, 30))
          }
          return last
        })
      for (const state of ["verified", "failed"]) {
        if (state === "failed") {
          await failAccess(page)
          await expect(name === "Record Create" ? page.getByTestId("record-create-access-unconfirmed") : main.getByRole("button", { name: retryName })).toBeVisible()
        }
        for (const width of [390, 320]) {
          await page.setViewportSize({ width, height: 844 })
          expect(await overflow(), `${state}, ${width}px`).toBe(0)
        }
      }
    })

  // 修正の前：最小の幅（15rem）が 480px になり、390px の画面でメニューの右の 98px が外に出た。
  // 最小の幅を直した後：メールアドレスの終わりが、Reference App の 768px で 34px、320px で 22px 切れた
  for (const [name, openPage, trigger] of [
    ["Reference App", (page: Page) => open(page, screens["Data List"].route), "app-account-menu"],
    ["Settings", openProfile, "settings-account-menu"],
  ] as const)
    for (const width of [320, 390, 768])
      test(`${name}: with 200 % text the account menu stays inside a ${width} px window and shows the whole text`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await openPage(page)
        await page.evaluate(() => { document.documentElement.style.fontSize = "200%" })
        // Sidebar の幅は rem で、文字の大きさを変えると動きながら広がる。その途中でメニューを開くと、使える幅が変わり続け、ブラウザが
        // ResizeObserver の通知の持ち越しを報告する（768px。修正の前のメニューも同じ）。動きが終わってから開く
        await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished)))
        if (width < 768) {
          await page.locator("[data-slot=sidebar-trigger]").first().click()
          await openedOverlay(page.locator("[data-slot=sidebar][data-mobile=true]"))
        }
        await page.getByTestId(trigger).click()
        const menu = page.locator("[data-slot=dropdown-menu-content]")
        await openedOverlay(menu)
        expect(await menuTextCut(menu)).toBe(0)
        expect(await menuOverflow(menu)).toEqual({ left: 0, right: 0, inside: 0 })
      })
})
