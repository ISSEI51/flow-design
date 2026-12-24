import { readFileSync } from "node:fs"

import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { openedOverlay, pressedInside, recordPress } from "./helpers"
import { collectPageErrors } from "./page-errors"

// Data Management：Data List（#/pages-data-list）の検品。
// 条件とページ、URL と検索語、絞り込みの表示、簡易の詳細の連続した切り替え、列と行の高さ、選択（ページと全件、表示していない選択）、
// 一括操作（成功、一部失敗、結果不明の照会）、書き出しの対象、取得の失敗、範囲の外のページ、権限、組織の切り替え（A → B → A）。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const BASE = "#/pages-data-list"
const hashOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash)

async function open(page: Page, hash = BASE) {
  await page.goto(`/${hash}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("data-list-count")).toHaveText(/件$/)
}
const rowNames = (page: Page) => page.locator("[data-slot=data-table-row-trigger]")
const sheet = (page: Page) => page.getByTestId("data-list-sheet")
const customer = (page: Page, id: string) => page.evaluate((cid) => window.__fdReference!.control.data().customers.find((c) => c.id === cid) ?? null, id)
async function openVerification(page: Page) {
  const panel = page.getByTestId("reference-verify")
  if (!(await panel.evaluate((el) => (el as HTMLDetailsElement).open))) await panel.locator("summary").click()
}

test.describe("Data List: conditions, URL and pages", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile"), "デスクトップの配置の検品（モバイルは下の describe）"))

  test("shows the first page of 937 active customers, pages through the URL, and clamps a page beyond the last", { tag: "@webkit" }, async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("data-list-count")).toHaveText("937件")
    await expect(rowNames(page)).toHaveCount(25)
    await page.getByRole("button", { name: "2ページ目", exact: true }).click()
    await expect.poll(() => hashOf(page)).toContain("page=1")
    // 要求したページが最後のページより後：サーバーが返した最後のページへ移る（未登録や 0 件と混同しない）
    await open(page, `${BASE}?route=data.list&page=99`)
    await expect.poll(() => hashOf(page)).toContain("page=37")
    await expect(rowNames(page)).toHaveCount(12)
  })

  test("moving pages with the keyboard keeps the focus on the current page button", { tag: "@webkit" }, async ({ page }) => {
    await open(page)
    const second = page.getByRole("button", { name: "2ページ目", exact: true })
    await second.focus()
    await page.keyboard.press("Enter")
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    await expect(page.locator('[data-slot=pagination] [aria-current="page"]')).toBeFocused()
    await expect(page.locator('[data-slot=pagination] [aria-current="page"]')).toHaveAccessibleName("2ページ目")
  })

  test("opening the URL with `open` shows the quick view; a page beyond the last does not move the focus", async ({ page }) => {
    await open(page, "#/pages-data-list?route=data.list&open=cus_0002")
    await expect(sheet(page)).toBeVisible()
    expect(hashOf(page)).toContain("open=cus_0002")
    await open(page, "#/pages-data-list?route=data.list&page=99")
    await expect.poll(() => hashOf(page)).toContain("page=37")
    // 利用者が操作していない補正では、フォーカスをページ番号へ移さない
    expect(await page.evaluate(() => document.activeElement?.closest("[data-slot=pagination]") === null)).toBe(true)
  })

  test("pressing the current page and then a correction by others does not move the focus", async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"), "ページ番号の並びの検品（デスクトップ）")
    await open(page, "#/pages-data-list?route=data.list&page=37")
    await page.getByRole("button", { name: "38ページ目", exact: true }).click()
    await page.locator("body").click({ position: { x: 5, y: 5 } })
    const ids = await page.evaluate(() => window.__fdReference!.control.data().customers.filter((c) => c.workspaceId === "ws_hq" && c.status === "active").slice(0, 40).map((c) => c.id))
    await page.evaluate((list) => list.forEach((id) => window.__fdReference!.control.deleteCustomer(id)), ids)
    await expect.poll(() => hashOf(page)).toContain("page=35")
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    expect(await page.evaluate(() => document.activeElement?.closest("[data-slot=pagination]") === null)).toBe(true)
  })

  test("choosing the same page size again and then a correction by others does not move the focus", async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"), "ページ番号の並びの検品（デスクトップ）")
    await open(page, "#/pages-data-list?route=data.list&page=37")
    await page.getByRole("combobox", { name: "表示件数" }).click()
    // 選んである件数をもう一度選んでも、表示は変わらない。押した位置と離した位置が、その時点の候補の枠の中にあったことを
    // 確かめる（位置がずれて押せなかった場合と区別する。helpers.ts の recordPress）
    const same = page.getByRole("option", { name: "25件" })
    await expect(same).toHaveAttribute("aria-selected", "true")
    await recordPress(same)
    await same.click({ scroll: "none" })
    expect(await pressedInside(page)).toEqual([true, true])
    await page.locator("body").click({ position: { x: 5, y: 5 } })
    const ids = await page.evaluate(() => window.__fdReference!.control.data().customers.filter((c) => c.workspaceId === "ws_hq" && c.status === "active").slice(0, 40).map((c) => c.id))
    await page.evaluate((list) => list.forEach((id) => window.__fdReference!.control.deleteCustomer(id)), ids)
    await expect.poll(() => hashOf(page)).toContain("page=35")
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    expect(await page.evaluate(() => document.activeElement?.closest("[data-slot=pagination]") === null)).toBe(true)
  })

  test("while results for new conditions load, the previous total is not shown", async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"), "デスクトップの配置の検品")
    await open(page, "#/pages-data-list?route=data.list&page=3")
    await page.evaluate(() => window.__fdReference!.control.hold("customers.list"))
    await page.getByTestId("data-list-search").fill("富士見")
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "refreshing")
    await expect(page.getByTestId("data-list-pagination")).not.toContainText("937")
    await page.evaluate(() => window.__fdReference!.control.unhold("customers.list"))
    await page.evaluate(() => window.__fdReference!.control.release({}))
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
  })

  test("search resets the page, stays out of the URL, and the page size keeps the first visible row", async ({ page }) => {
    await open(page, `${BASE}?route=data.list&page=3`)
    const firstOnPage4 = await rowNames(page).first().textContent()
    // ページの件数の変更：表示していた先頭の行を含むページへ移る（keep-position）
    await page.getByRole("combobox", { name: "表示件数" }).click()
    await page.getByRole("option", { name: "50件" }).click({ scroll: "none" })
    await expect.poll(() => hashOf(page)).toContain("size=50")
    await expect.poll(() => hashOf(page)).toContain("page=1")
    await expect(rowNames(page).filter({ hasText: firstOnPage4! })).toHaveCount(1)
    // 検索：1 ページ目に戻り、検索語は URL に入れない
    await page.getByTestId("data-list-search").fill("株式会社緑川")
    await expect(page.getByTestId("data-list-count")).not.toHaveText("937件")
    expect(hashOf(page)).not.toContain("page=")
    expect(hashOf(page)).not.toContain("緑川")
    await expect(rowNames(page).first()).toContainText("緑川")
  })

  test("a visible filter is not repeated as a chip; hidden conditions are chips that can be removed", { tag: "@webkit" }, async ({ page }) => {
    await open(page)
    await page.getByTestId("data-list-filter-standing").click()
    await page.getByRole("option", { name: "契約中", exact: true }).click({ scroll: "none" })
    await expect.poll(() => hashOf(page)).toContain("standing=active")
    await expect(page.locator("[data-slot=data-table-applied-filters]")).toHaveCount(0)
    // Select の一覧の開閉の動きと、外側の Overlay の開閉の動きを重ねない（利用者の操作の順序。
    // 重なると ResizeObserver の通知の持ち越しが記録される。docs/web/components/overlays.md の「7. 検品」→「ページの例外の記録」）
    await expect(page.getByRole("listbox")).toBeHidden()
    await page.getByTestId("data-list-more").click()
    await openedOverlay(page.locator("[data-slot=popover-content]"))
    await page.getByRole("checkbox", { name: "九州・沖縄" }).click()
    // 単一選択（表示する顧客）は Select（Popover の中でも、選んだ後に Popover を閉じない）
    await page.getByTestId("data-list-filter-status").click()
    await page.getByRole("option", { name: "すべて" }).click({ scroll: "none" })
    await expect(page.getByRole("listbox")).toBeHidden()
    await expect(page.getByTestId("data-list-more-apply")).toBeVisible()
    await page.getByTestId("data-list-more-apply").click()
    await expect.poll(() => hashOf(page)).toContain("status=all")
    await expect.poll(() => hashOf(page)).toContain("regions=kyushu-okinawa")
    const chip = page.getByRole("button", { name: /地域：九州・沖縄/ })
    await expect(chip).toBeVisible()
    // 隠れた条件は、地域と表示する顧客の 2 つ
    await expect(page.getByTestId("data-list-more")).toContainText("（2）")
    await chip.click()
    await expect.poll(() => hashOf(page)).not.toContain("regions=")
  })

  test("a failed fetch shows the reason and retries; a failed refresh keeps the rows but stops operations", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.list", "unavailable", 1))
    await page.getByRole("button", { name: "2ページ目", exact: true }).click()
    await expect(page.getByText("顧客の一覧を取得できませんでした")).toBeVisible()
    // 止めたページ送りはフォーカスできるため、理由を説明にする
    await expect(page.getByRole("combobox", { name: "表示件数" })).toHaveAccessibleDescription("顧客の一覧を取得できませんでした")
    await page.getByRole("button", { name: "再試行" }).click()
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    // 押した「再試行」は消えるため、フォーカスを検索欄へ移す（<body> に落とさない）
    await expect(page.getByTestId("data-list-search")).toBeFocused()
    await expect(rowNames(page)).toHaveCount(25)
    // 同じ条件の取得し直しの失敗：行を残し、変更の操作を止める
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.list", "unavailable", 1))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { note: "外部の変更" }))
    await expect(page.getByTestId("data-list-refresh-failed")).toBeVisible()
    await expect(page.getByRole("combobox", { name: "表示件数" })).toHaveAccessibleDescription("最新の一覧を取得できませんでした")
    await expect(rowNames(page)).toHaveCount(25)
    await expect(page.locator("[data-slot=data-table] [role=checkbox]").first()).toBeDisabled()
    await page.getByTestId("data-list-refresh-failed").getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("data-list-refresh-failed")).toHaveCount(0)
  })

  test("columns can be shown or hidden and the row height changes", async ({ page }) => {
    await open(page)
    await page.getByTestId("data-list-view-options").click()
    await openedOverlay(page.locator("[data-slot=popover-content]"))
    await page.getByRole("checkbox", { name: "担当者" }).click()
    await page.getByRole("checkbox", { name: "メールアドレス" }).click()
    await page.getByTestId("data-list-density").click()
    await page.getByRole("option", { name: "狭い" }).click({ scroll: "none" })
    await expect(page.getByRole("listbox")).toBeHidden()
    await page.keyboard.press("Escape")
    const header = page.locator("[data-slot=data-table] thead")
    await expect(header).not.toContainText("担当者")
    await expect(header).toContainText("メールアドレス")
    await expect(page.locator("[data-slot=table-container]").first()).toHaveAttribute("data-density", "compact")
  })

  // 英語の列の固定のボタンの名前は、列を固定する画面の端を示す（DataTableColumnOptions が labels.pin に端を渡す）。文書を右から左に
  // すると（html の dir 属性）、名前は「to the right」になり、列は表の右端に並ぶ。左から右の名前は v0.1.1 と同じ。
  test("in English, the pin button names the edge the column is pinned to, also in a right-to-left document", { tag: "@webkit" }, async ({ page }) => {
    await page.goto("/?locale=en#/pages-data-list")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(rowNames(page).first()).toBeVisible()
    const popover = page.locator("[data-slot=popover-content]")
    const pin = page.getByRole("list", { name: "Column options" }).getByRole("listitem").filter({ hasText: "Owner" }).getByRole("button")
    await page.getByTestId("data-list-view-options").click()
    await openedOverlay(popover)
    await expect(pin).toHaveAccessibleName("Pin Owner to the left")
    await page.keyboard.press("Escape")
    await expect(popover).toBeHidden()
    await page.evaluate(() => (document.documentElement.dir = "rtl"))
    await page.getByTestId("data-list-view-options").click()
    await openedOverlay(popover)
    await expect(pin).toHaveAccessibleName("Pin Owner to the right")
    await pin.click()
    await expect(pin).toHaveAttribute("aria-pressed", "true")
    await page.keyboard.press("Escape")
    await expect(popover).toBeHidden()
    // 担当者の見出しのセルの、表の見えている範囲の右端からの距離（px）。表を左右の端までスクロールしても 0
    const scroller = page.locator("[data-slot=table-container]").first()
    for (const scrollLeft of [0, -1e6]) {
      await scroller.evaluate((sc, v) => (sc.scrollLeft = v), scrollLeft)
      await expect
        .poll(() =>
          scroller.evaluate((sc) => {
            const right = sc.getBoundingClientRect().left + sc.clientLeft + sc.clientWidth
            const th = [...sc.querySelectorAll("thead th")].find((el) => el.textContent?.includes("Owner"))!
            return Math.round(right - th.getBoundingClientRect().right)
          }),
          `Owner pinned at the right edge (scrollLeft ${scrollLeft})`
        )
        .toBe(0)
    }
  })
})

test.describe("Data List: states", () => {
  test("no results offers a reset and clears the search", async ({ page }) => {
    await open(page)
    await page.getByTestId("data-list-search").fill("該当しない会社名ZZZ")
    await expect(page.getByText("条件に一致する顧客はありません")).toBeVisible()
    await page.getByRole("button", { name: "条件をリセット" }).click()
    await expect(page.getByTestId("data-list-count")).toHaveText("937件")
    await expect(page.getByTestId("data-list-search")).toHaveValue("")
  })

  test("offline keeps the list readable and stops changes and export with the reason", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.setConnection(false))
    // 理由は、表の上に行を加えず、止めた操作の説明にする（押したときの表示は pages-temporary-reason.spec.ts で確かめる）
    for (const id of ["data-list-create", "data-list-export"]) {
      await expect(page.getByTestId(id)).toHaveAttribute("aria-disabled", "true")
      await expect(page.getByTestId(id)).toHaveAccessibleDescription(/オフラインのため操作できません/)
    }
    await expect(page.getByTestId("data-list-restrictions")).toHaveCount(0)
    await expect(rowNames(page)).toHaveCount(25)
    await page.evaluate(() => window.__fdReference!.control.setConnection(true))
    await expect(page.getByTestId("data-list-create")).not.toHaveAttribute("aria-disabled", "true")
  })
})

test.describe("Data List: conditions that cannot be shown directly", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile"), "デスクトップの配置の検品"))

  test("without the contract permission, a contract condition from the URL is a chip, and the server's reason is shown", async ({ page }) => {
    await open(page, "#/pages-data-list?route=data.list&standing=active")
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", ["customers.view", "customers.create", "customers.edit"]))
    await expect(page.getByRole("button", { name: /契約の状態：契約中/ })).toBeVisible()
    await expect(page.getByText("契約の状態とプランで絞り込む権限がありません。")).toBeVisible()
    await page.getByRole("button", { name: /契約の状態：契約中/ }).click()
    // 条件を外すと取得できる（この権限では、閲覧を限った顧客 59 件を含めない）
    await expect(page.getByTestId("data-list-count")).toHaveText("878件")
  })

  test("an owner that is not among the options is not shown as an ID", async ({ page }) => {
    await open(page, "#/pages-data-list?route=data.list&ownerIds=usr_unknown")
    await expect(page.getByTestId("data-list-filter-owner")).toContainText("担当者：選べない値")
    await expect(page.getByTestId("data-list-filter-owner")).not.toContainText("usr_unknown")
  })
})

test.describe("Data List: quick view", () => {
  test("the non-modal sheet switches between rows without closing and keeps `open` in the URL", { tag: "@webkit" }, async ({ page }) => {
    await open(page)
    await rowNames(page).nth(1).click()
    await openedOverlay(sheet(page))
    await expect(sheet(page)).toBeVisible()
    const second = await rowNames(page).nth(1).textContent()
    await expect(sheet(page).getByRole("heading", { level: 2 })).toHaveText(second!)
    await expect.poll(() => hashOf(page)).toMatch(/open=cus_/)
    // 非モーダル：Sheet を開いたまま、別の行を選べる（狭い画面は全幅の Sheet のため、閉じてから選ぶ）
    const third = (await rowNames(page).nth(2).textContent())!
    if (page.viewportSize()!.width >= 768) await rowNames(page).nth(2).click()
    else {
      await sheet(page).getByRole("button", { name: "詳細を閉じる" }).click()
      // 閉じる動きが終わってから、次の行を押す（全幅の Sheet が、閉じる間は行を覆う）
      await expect(sheet(page)).toHaveCount(0)
      await rowNames(page).nth(2).click()
      await openedOverlay(sheet(page))
    }
    await expect(sheet(page).getByRole("heading", { level: 2 })).toHaveText(third)
    await sheet(page).getByRole("button", { name: "詳細を閉じる" }).click()
    await expect(sheet(page)).toHaveCount(0)
    await expect.poll(() => hashOf(page)).not.toContain("open=")
    // 閉じた後は、開いた行のボタンにフォーカスを戻す
    await expect(rowNames(page).nth(2)).toBeFocused()
  })
})

test.describe("Data List: searching with the quick view open", () => {
  test("typing in the search keeps the focus and the input, and the sheet stays while its row remains", async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"), "全幅の Sheet のため、モバイルでは Sheet を開いたまま検索欄を使わない")
    await open(page)
    const first = rowNames(page).first()
    const name = (await first.textContent())!
    await first.click()
    await expect(sheet(page)).toBeVisible()
    const search = page.getByTestId("data-list-search")
    await search.click()
    await search.pressSequentially(name.slice(0, 4))
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    await search.pressSequentially("ZZZ")
    // フォーカスは検索欄に残り、続けた入力も失われない
    await expect(search).toBeFocused()
    await expect(search).toHaveValue(`${name.slice(0, 4)}ZZZ`)
    // 結果に残らなくなった行の Sheet は閉じる。閉じてもフォーカスは検索欄に残る
    await expect(sheet(page)).toHaveCount(0)
    await expect(search).toBeFocused()
  })
})

test.describe("Data List: selection and bulk actions", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile"), "デスクトップの配置の検品"))

  test("selection on another page is shown as not visible, and select-all distinguishes the page from all results", async ({ page }) => {
    await open(page)
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").nth(0).click()
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").nth(1).click()
    await expect(page.getByText("2件を選択中")).toBeVisible()
    await page.getByRole("button", { name: "2ページ目", exact: true }).click()
    await expect(page.getByText("（表示していない 2件を含む）")).toBeVisible()
    // ページの全件の選択と、検索結果の全件の選択を区別する
    await page.getByRole("checkbox", { name: /このページ/ }).click()
    await expect(page.getByText("27件を選択中")).toBeVisible()
    await page.getByRole("button", { name: "検索条件に一致する 937件をすべて選択" }).click()
    await expect(page.getByText("検索条件に一致する 937件をすべて選択中")).toBeVisible()
    // 全件の選択の間は、選んだ行の書き出しはできない（全件へ暗黙に広げない）
    await expect(page.getByTestId("data-list-export-selected")).toHaveAttribute("aria-disabled", "true")
    // 条件を変えると、全件の選択を解除して知らせる
    await page.getByTestId("data-list-search").fill("株式会社")
    await expect(page.getByTestId("data-list-selection-notice")).toBeVisible()
  })

  test("bulk archive confirms the fixed targets, archives them, and keeps the contract metrics", async ({ page }) => {
    await open(page)
    const names = [(await rowNames(page).nth(0).textContent())!, (await rowNames(page).nth(1).textContent())!]
    const mrr = () =>
      page.evaluate(async () => {
        const r = window.__fdReference!
        const today = (await r.api.analytics.context({ userId: "usr_sato", workspaceId: "ws_hq" })).today
        return (await r.api.analytics.values({ userId: "usr_sato", workspaceId: "ws_hq" }, { metrics: ["mrr", "active-customers"], range: { from: today, to: today } })).values
      })
    const mrrBefore = await mrr()
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").nth(0).click()
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").nth(1).click()
    await page.getByTestId("data-list-bulk-archive").click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("2件の顧客をアーカイブしますか？")
    await expect(dialog.getByTestId("data-list-bulk-targets")).toContainText(names[0])
    await dialog.getByRole("button", { name: "2件をアーカイブ" }).click()
    await expect(page.getByText("2件の顧客のアーカイブが完了しました")).toBeVisible()
    await expect(page.getByTestId("data-list-count")).toHaveText("935件")
    await expect(rowNames(page).filter({ hasText: names[0] })).toHaveCount(0)
    // 顧客のアーカイブは、契約を変えない
    expect(await mrr()).toEqual(mrrBefore)
  })

  test("a partial failure stays above the list; an unknown result is checked, not re-run", async ({ page }) => {
    await open(page)
    const ids = await page.locator("[data-slot=data-table] tbody tr[data-row-id]").evaluateAll((rows) => rows.slice(0, 3).map((r) => r.getAttribute("data-row-id")!))
    await page.evaluate(([a, b]) => {
      window.__fdReference!.control.customers.setItemOutcome(a, "failed")
      window.__fdReference!.control.customers.setItemOutcome(b, "unknown")
    }, ids)
    for (let i = 0; i < 3; i++) await page.locator("[data-slot=data-table] tbody [role=checkbox]").nth(i).click()
    await page.getByTestId("data-list-bulk-archive").click()
    await page.getByRole("alertdialog").getByRole("button", { name: "3件をアーカイブ" }).click()
    const result = page.getByTestId("data-list-bulk-result")
    await expect(result).toBeVisible()
    await expect(result).toContainText("1件")
    // 結果が不明な行は再実行せず、現在の状態を照会する（模擬のサービスは、処理していた）
    const bulkRequests = () => page.evaluate(() => window.__fdReference!.control.requests("customers.bulk").length)
    const before = await bulkRequests()
    await result.getByRole("button", { name: "状態を確認" }).click()
    await expect(page.getByTestId("data-list-bulk-checked")).toContainText("1件は変更されていました")
    expect(await bulkRequests()).toBe(before)
    expect((await customer(page, ids[1]))!.status).toBe("archived")
    // 確定した失敗だけを再試行する
    await result.getByRole("button", { name: /再試行/ }).click()
    await expect.poll(async () => (await customer(page, ids[0]))!.status).toBe("archived")
  })

  test("bulk owner change sends the chosen owner to the fixed targets", { tag: "@webkit" }, async ({ page }) => {
    await open(page)
    const id = await page.locator("[data-slot=data-table] tbody tr[data-row-id]").first().getAttribute("data-row-id")
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").first().click()
    await page.getByTestId("data-list-bulk-owner").click()
    const dialog = page.getByRole("alertdialog")
    // 選ぶまで実行できない（既定で「未設定にする」にしない）
    await expect(dialog.getByRole("button", { name: "1件の担当者を変更" })).toHaveAttribute("aria-disabled", "true")
    // 単一選択は Select。確認の Dialog が開き終わってから開き、一覧が閉じてから実行する（利用者の操作の順序。
    // 動きが重なると ResizeObserver の通知の持ち越しが記録される。docs/web/components/overlays.md の「7. 検品」→「ページの例外の記録」）
    await openedOverlay(dialog)
    await expect(dialog.getByRole("combobox", { name: "新しい担当者" })).toBeVisible()
    await page.getByTestId("data-list-bulk-owner-choice").click()
    await page.getByRole("option", { name: "高橋 健" }).click({ scroll: "none" })
    await expect(page.getByRole("listbox")).toBeHidden()
    // 選んだ後も確認の Dialog は閉じない
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "1件の担当者を高橋 健に変更" }).click()
    await expect(page.getByText("1件の顧客の担当者の変更が完了しました")).toBeVisible()
    expect((await customer(page, id!))!.ownerId).toBe("usr_takahashi")
  })

  test("the owner Select works by keyboard, closes in two steps, starts unselected again, and can unassign", { tag: "@webkit" }, async ({ page }) => {
    await open(page)
    const id = await page.locator("[data-slot=data-table] tbody tr[data-row-id]").first().getAttribute("data-row-id")
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").first().click()
    const dialog = page.getByRole("alertdialog")
    const choice = dialog.getByRole("combobox", { name: "新しい担当者" })
    await page.getByTestId("data-list-bulk-owner").click()
    await openedOverlay(dialog)
    await expect(choice).toContainText("担当者を選ぶ")
    // キーボードで選ぶ。1 回目の Escape は一覧だけを閉じ、2 回目で確認を閉じる
    await choice.focus()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("listbox")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("listbox")).toBeHidden()
    await expect(dialog).toBeVisible()
    await expect(choice).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    // 開き直すと、未選択から始まる（前に選びかけた値で実行しない）
    await page.getByTestId("data-list-bulk-owner").click()
    await openedOverlay(dialog)
    await expect(choice).toContainText("担当者を選ぶ")
    await expect(dialog.getByRole("button", { name: "1件の担当者を変更" })).toHaveAttribute("aria-disabled", "true")
    await choice.click()
    await page.getByRole("option", { name: "未設定にする" }).click({ scroll: "none" })
    await expect(page.getByRole("listbox")).toBeHidden()
    await dialog.getByRole("button", { name: "1件の担当者を未設定にする" }).click()
    await expect(page.getByText("1件の顧客の担当者の変更が完了しました")).toBeVisible()
    expect((await customer(page, id!))!.ownerId).toBeNull()
  })

  // 組織を切り替えて戻し、担当者の候補を取得し直す
  async function refetchOwners(page: Page) {
    await openVerification(page)
    await page.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await page.getByTestId("reference-verify-workspace").selectOption("ws_hq")
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
  }

  test("while the owner candidates load the Select is disabled with the reason, and it becomes usable when they arrive", { tag: "@webkit" }, async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.hold("customers.owners"))
    await refetchOwners(page)
    const id = await page.locator("[data-slot=data-table] tbody tr[data-row-id]").first().getAttribute("data-row-id")
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").first().click()
    await page.getByTestId("data-list-bulk-owner").click()
    const dialog = page.getByRole("alertdialog")
    await openedOverlay(dialog)
    const choice = dialog.getByRole("combobox", { name: "新しい担当者" })
    const run = dialog.getByRole("button", { name: /^1件の担当者を/ })
    await expect(choice).toBeDisabled()
    // 理由は確認の Alert だけに示す（同じ文を 2 回並べない）
    await expect(dialog.getByText("担当者の候補を取得しています。取得が終わるまで選べません")).toHaveCount(1)
    await expect(dialog.getByTestId("data-list-bulk-owner-note")).toHaveCount(0)
    await expect(run).toHaveAttribute("aria-disabled", "true")
    await expect(run).toHaveAccessibleDescription(/担当者の候補を取得しています/)
    // 開いたまま取得が終わると、選べるようになる
    await page.evaluate(() => window.__fdReference!.control.unhold("customers.owners"))
    await page.evaluate(() => window.__fdReference!.control.release({ kind: "customers.owners" }))
    await expect(choice).toBeEnabled()
    await expect(run).toHaveAccessibleDescription(/新しい担当者を選んでください/)
    await choice.click()
    await page.getByRole("option", { name: "佐藤 花子" }).click({ scroll: "none" })
    await expect(page.getByRole("listbox")).toBeHidden()
    await dialog.getByRole("button", { name: "1件の担当者を佐藤 花子に変更" }).click()
    await expect(page.getByText("1件の顧客の担当者の変更が完了しました")).toBeVisible()
    expect((await customer(page, id!))!.ownerId).toBe("usr_sato")
  })

  test("after the owner candidates fail, only unassigning is offered with the reason and it can be run", { tag: "@webkit" }, async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.owners", "unavailable"))
    await refetchOwners(page)
    await expect(page.getByTestId("data-list-filter-owner")).toBeVisible()
    const id = await page.locator("[data-slot=data-table] tbody tr[data-row-id]").first().getAttribute("data-row-id")
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").first().click()
    await page.getByTestId("data-list-bulk-owner").click()
    const dialog = page.getByRole("alertdialog")
    await openedOverlay(dialog)
    const choice = dialog.getByRole("combobox", { name: "新しい担当者" })
    await expect(dialog.getByTestId("data-list-bulk-owner-note")).toHaveText("担当者の候補を取得できませんでした。選べるのは「未設定にする」だけです")
    await expect(choice).toHaveAccessibleDescription(/担当者の候補を取得できませんでした/)
    await expect(choice).toBeEnabled()
    await choice.click()
    await expect(page.getByRole("option")).toHaveText(["未設定にする"])
    await page.getByRole("option", { name: "未設定にする" }).click({ scroll: "none" })
    await expect(page.getByRole("listbox")).toBeHidden()
    await dialog.getByRole("button", { name: "1件の担当者を未設定にする" }).click()
    await expect(page.getByText("1件の顧客の担当者の変更が完了しました")).toBeVisible()
    expect((await customer(page, id!))!.ownerId).toBeNull()
  })
})

test.describe("Data List: export", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name.includes("mobile"), "デスクトップの配置の検品"))

  const csv = async (page: Page, trigger: () => Promise<void>) => {
    const download = page.waitForEvent("download")
    await trigger()
    const d = await download
    return { name: d.suggestedFilename(), lines: readFileSync((await d.path())!, "utf8").replace(/^﻿/, "").trim().split("\r\n") }
  }

  test("selected rows are exported without widening to the results; results follow the applied conditions", async ({ page }) => {
    await open(page)
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").nth(0).click()
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").nth(3).click()
    const selected = await csv(page, () => page.getByTestId("data-list-export-selected").click())
    expect(selected.name).toMatch(/^顧客_選んだ行_\d{8}-\d{4}\.csv$/)
    expect(selected.lines).toHaveLength(3)
    expect(selected.lines[0]).toBe("会社名,契約の状態,月額（円）,担当者,地域")
    // 表示していないページの選択も、選んだ行として書き出す（選んだ行だけ）
    await page.getByRole("button", { name: "2ページ目", exact: true }).click()
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").nth(1).click()
    await expect(page.getByText("（表示していない 2件を含む）")).toBeVisible()
    const across = await csv(page, () => page.getByTestId("data-list-export-selected").click())
    expect(across.lines).toHaveLength(4)
    await page.getByRole("button", { name: "選択を解除" }).click()
    await page.getByTestId("data-list-filter-standing").click()
    await page.getByRole("option", { name: "契約なし", exact: true }).click({ scroll: "none" })
    await expect(page.getByTestId("data-list-count")).not.toHaveText("937件")
    const total = Number((await page.getByTestId("data-list-count").textContent())!.replace(/[^0-9]/g, ""))
    await page.getByTestId("data-list-export").click()
    const results = await csv(page, () => page.getByTestId("data-list-export-results").click({ scroll: "none" }))
    expect(results.lines).toHaveLength(total + 1)
    expect(results.lines.slice(1).every((l) => l.split(",")[1] === "契約なし")).toBe(true)
  })

  test("exporting personal data asks first", async ({ page }) => {
    await open(page)
    await page.getByTestId("data-list-view-options").click()
    await openedOverlay(page.locator("[data-slot=popover-content]"))
    await page.getByRole("checkbox", { name: "メールアドレス" }).click()
    await page.keyboard.press("Escape")
    await page.getByTestId("data-list-export").click()
    await page.getByTestId("data-list-export-page").click({ scroll: "none" })
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("個人情報を含む表示中のページ（25件）をダウンロードしますか？")
    await expect(dialog).toContainText("「メールアドレス」を含みます")
    const download = page.waitForEvent("download")
    await dialog.getByRole("button", { name: "ダウンロード" }).click()
    const lines = readFileSync((await (await download).path())!, "utf8").trim().split("\r\n")
    expect(lines[0]).toContain("メールアドレス")
    expect(lines).toHaveLength(26)
  })
})

test.describe("Data List: authorization and scope", () => {
  test("a viewer sees the list, but creating and changing are disabled with the reason", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_tanaka"))
    // 閲覧を限った顧客（59 件）は、権限のない利用者の一覧に含めない
    await expect(page.getByTestId("data-list-count")).toHaveText("878件")
    await expect(page.getByTestId("data-list-create")).toHaveAttribute("aria-disabled", "true")
    await expect(page.getByTestId("data-list-restrictions")).toContainText("あなたの権限では、顧客の登録、エクスポート、編集、アーカイブと削除はできません")
    // 一括操作がどれもできない利用者には、行の選択を置かない
    await expect(page.locator("[data-slot=data-table] [role=checkbox]")).toHaveCount(0)
  })

  test("a refusal by the server removes the rows even before the authorization is reloaded", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.list", "forbidden"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0077", { note: "拒否" }))
    await expect(page.getByTestId("data-list-forbidden")).toBeVisible()
    await expect(rowNames(page)).toHaveCount(0)
    // 取得できるようになると、一覧に戻る
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.list", null))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0077", { note: "回復" }))
    await expect(rowNames(page)).toHaveCount(25)
  })

  test("losing the contract permission while sorting by a contract column shows a recoverable error, not a refusal", async ({ page }) => {
    await open(page, "#/pages-data-list?route=data.list&sort=mrr&desc=true")
    const all = await page.evaluate(() => window.__fdReference!.control.data().roles.find((r) => r.id === "rol_hq_owner")!.permissions.filter((p) => p !== "contracts.view" && p !== "contracts.manage" && p !== "analytics.view"))
    await page.evaluate((p) => window.__fdReference!.control.setRolePermissions("rol_hq_owner", p), all)
    await expect(page.getByText("顧客の一覧を取得できませんでした")).toBeVisible()
    await expect(page.getByTestId("data-list-forbidden")).toHaveCount(0)
    await page.getByRole("button", { name: "条件をリセット" }).click()
    await expect(rowNames(page)).toHaveCount(25)
    expect(decodeURIComponent(new URL(page.url()).hash)).not.toContain("sort=")
  })

  test("a refusal closes an open confirmation, and recovering does not reopen it", async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"), "デスクトップの配置の検品")
    await open(page)
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").first().click()
    await page.getByTestId("data-list-bulk-archive").click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.list", "forbidden"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0077", { note: "拒否" }))
    await expect(page.getByTestId("data-list-forbidden")).toBeVisible()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(page.getByTestId("data-list-forbidden").getByRole("heading")).toBeFocused()
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.list", null))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0077", { note: "回復" }))
    await expect(rowNames(page)).toHaveCount(25)
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
  })

  test("a refusal under conditions closes the open confirmation and keeps the conditions recoverable", async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"), "デスクトップの配置の検品")
    await open(page, "#/pages-data-list?route=data.list&regions=hokkaido-tohoku")
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").first().click()
    await page.getByTestId("data-list-bulk-archive").click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.list", "forbidden"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0077", { note: "拒否" }))
    await expect(page.getByText("顧客の一覧を取得できませんでした")).toBeVisible()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.list", null))
    await page.getByRole("button", { name: "条件をリセット" }).click()
    await expect(page.getByTestId("data-list-search")).toBeFocused()
    await expect(rowNames(page)).toHaveCount(25)
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
  })

  test("losing the view permission removes the rows instead of showing stale data", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", []))
    await expect(page.getByTestId("data-list-forbidden")).toBeVisible()
    await expect(rowNames(page)).toHaveCount(0)
  })

  test("switching the organization A → B → A never shows rows of another organization", async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"), "検証用の操作の配置はデスクトップで確かめる")
    await open(page)
    const hqFirst = await rowNames(page).first().textContent()
    await page.evaluate(() => window.__fdReference!.control.hold("customers.list"))
    await openVerification(page)
    await page.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await page.getByTestId("reference-verify-workspace").selectOption("ws_hq")
    // 前の組織の取得の応答を解放しても、現在の画面には反映しない
    await page.evaluate(() => window.__fdReference!.control.release({ workspaceId: "ws_kyushu" }))
    await page.evaluate(() => window.__fdReference!.control.unhold("customers.list"))
    await page.evaluate(() => window.__fdReference!.control.release({}))
    await expect(page.getByTestId("data-list-count")).toHaveText("937件")
    await expect(rowNames(page).first()).toHaveText(hqFirst!)
    const kyushuIds = await page.evaluate(() => window.__fdReference!.control.data().customers.filter((c) => c.workspaceId === "ws_kyushu").map((c) => c.id))
    const shown = await page.locator("[data-slot=data-table] tbody tr[data-row-id]").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-row-id")))
    expect(shown.filter((id) => kyushuIds.includes(id!))).toEqual([])
  })
})

test.describe("Data List: mobile", () => {
  test.beforeEach(({}, info) => test.skip(!info.project.name.includes("mobile"), "モバイルの配置の検品"))

  test("conditions move into a drawer, and all applied conditions are chips", { tag: "@webkit" }, async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("data-list-filter-standing")).toHaveCount(0)
    await page.getByTestId("data-list-filters-open").click()
    const drawer = page.getByTestId("data-list-filters")
    // Drawer が下から開き終わってから押す。開く途中に押すと、Playwright の確認（安定）が通った後でも Drawer が動いていて、
    // チェックボックスが切り替わらないことがある（PR #103 の CI、run 50087522701 の [webkit-mobile]）。
    await openedOverlay(drawer)
    await drawer.getByRole("checkbox", { name: "契約中" }).click()
    await drawer.getByTestId("data-list-filters-apply").click()
    await expect(drawer).toHaveCount(0)
    await expect.poll(() => hashOf(page)).toContain("standing=active")
    await expect(page.getByTestId("data-list-count")).toHaveText("618件")
    await expect(page.getByRole("button", { name: /契約の状態：契約中/ })).toBeVisible()
    await expect(page.getByTestId("data-list-filters-open")).toContainText("（1）")
    // 一括操作は失わない
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    const first = page.locator("[data-slot=data-table] tbody [role=checkbox]").first()
    await first.click()
    await expect(first).toBeChecked()
    // 一括操作のバーは、選択中だけ画面の下に固定する（選択で表を動かさない）
    await expect(page.getByTestId("data-list-mobile-bar").getByTestId("data-list-bulk-archive")).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  })

  test("a single choice in the drawer is a Select that keeps the drawer open until applied", { tag: "@webkit" }, async ({ page }) => {
    await open(page)
    await page.getByTestId("data-list-filters-open").click()
    const drawer = page.getByTestId("data-list-filters")
    await openedOverlay(drawer)
    await drawer.getByTestId("data-list-filter-status").click()
    await page.getByRole("option", { name: "すべて" }).click({ scroll: "none" })
    await expect(page.getByRole("listbox")).toBeHidden()
    await expect(drawer).toBeVisible()
    await expect(drawer.getByTestId("data-list-filter-status")).toContainText("すべて")
    expect(hashOf(page)).not.toContain("status=")
    await drawer.getByTestId("data-list-filters-apply").click()
    await expect(drawer).toHaveCount(0)
    await expect.poll(() => hashOf(page)).toContain("status=all")
  })
})
