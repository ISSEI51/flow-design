import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Data Management：画面の間の流れと、Record Detail の検品。
// 一覧 → 簡易の詳細 → 詳細 → 編集 → 保存 → 一覧（条件、ページ、選択、位置、フォーカスの復元。変更の反映）。
// 登録 → 詳細 → 一覧への反映（契約の集計は変わらない）。条件の外へ変わった対象。詳細の状態（契約、業務の履歴、部分的な失敗、
// 見つからない、削除の影響、アーカイブと取り消し、開いたときに示すセクション）。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const hashOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash)
async function open(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}
const rowNames = (page: Page) => page.locator("[data-slot=data-table-row-trigger]")
const listReady = (page: Page) => expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
const contracts = (page: Page) => page.evaluate(() => window.__fdReference!.control.data().contracts.length)
/** 本社営業部の、契約のない有効な顧客（閲覧を限っていない） */
const customerWithoutContracts = (page: Page) =>
  page.evaluate(() => {
    const d = window.__fdReference!.control.data()
    return d.customers.find((c) => c.workspaceId === "ws_hq" && c.status === "active" && !c.restricted && !d.contracts.some((k) => k.customerId === c.id))!
  })

test.describe("list → sheet → detail → edit → save → list", () => {
  test("conditions, page, selection, scroll and focus come back, and the saved value is in the list", { tag: "@webkit" }, async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"), "モバイルの流れは下のテスト")
    await open(page, "#/pages-data-list?route=data.list&regions=kanto&page=1")
    await listReady(page)
    await page.getByTestId("data-list-search").fill("株式会社")
    await expect.poll(() => hashOf(page)).not.toContain("page=1")
    await listReady(page)
    await page.getByRole("button", { name: "2ページ目", exact: true }).click()
    await listReady(page)
    await page.locator("[data-slot=data-table] tbody [role=checkbox]").first().click()
    const target = rowNames(page).nth(5)
    const name = (await target.textContent())!
    const id = (await page.locator("[data-slot=data-table] tbody tr[data-row-id]").nth(5).getAttribute("data-row-id"))!
    await target.scrollIntoViewIfNeeded()
    const scrollBefore = await page.evaluate(() => window.scrollY)
    await target.click()
    await page.getByTestId("data-list-sheet-open").click()
    await expect(page.getByTestId("record-detail-title")).toHaveText(name)
    await page.getByTestId("record-detail-edit").click()
    await expect(page.getByTestId("record-edit-title")).toContainText(name)
    await page.locator("#record-edit-note").fill("訪問の予定を確認済み")
    await page.getByTestId("record-edit-submit").click()
    // 保存の後は、元の画面（詳細）へ戻る
    await expect(page.getByTestId("record-detail-title")).toHaveText(name)
    await expect(page.getByTestId("record-detail-basics")).toContainText("訪問の予定を確認済み")
    await expect(page.getByTestId("record-detail-activity")).toContainText("メモを変更")
    // 詳細の「顧客」（一覧から開いた）：履歴を戻り、一覧の条件、ページ、選択、フォーカスを復元する
    await page.getByTestId("record-detail-breadcrumb").getByRole("link", { name: "顧客" }).click()
    await listReady(page)
    await expect(page.getByTestId("data-list-search")).toHaveValue("株式会社")
    expect(hashOf(page)).toContain("regions=kanto")
    expect(hashOf(page)).toContain("page=1")
    await expect(page.getByText("1件を選択中")).toBeVisible()
    await expect(page.locator(`[data-row-id="${id}"] [data-slot=data-table-row-trigger]`)).toBeFocused()
    // 縦のスクロールの位置も戻る（行の高さの範囲で一致する）
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThan(48)
    expect(await page.evaluate((cid) => window.__fdReference!.control.data().customers.find((c) => c.id === cid)!.note, id)).toBe("訪問の予定を確認済み")
  })

  test("a customer moved out of the conditions is gone from the list, and focus falls back safely", async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"), "デスクトップの配置の検品")
    await open(page, "#/pages-data-list?route=data.list&regions=kanto")
    await listReady(page)
    const id = (await page.locator("[data-slot=data-table] tbody tr[data-row-id]").first().getAttribute("data-row-id"))!
    await page.getByRole("button", { name: `${await rowNames(page).first().textContent()}の操作` }).click()
    await page.getByRole("menuitem", { name: "編集" }).click()
    // Record Edit は、読み込んだ会社名の重複を、受け取ってから 400ms 後に確かめる。確認の間は、会社名の下に確認中の行が出て、
    // 地域の欄と開いている一覧の候補が動く（候補を押してから離すまでの間に動くと、地域が選ばれない）。一覧を開く前に、確認が終わり、
    // 確認中の表示が消えるのを待つ
    await expect(page.locator("#record-edit-name")).not.toHaveValue("")
    const loaded = (await page.locator("#record-edit-name").inputValue()).trim()
    await expect
      .poll(() => page.evaluate((n) => window.__fdReference!.control.requests("customers.check-name").some((r) => r.key === n && r.settled), loaded))
      .toBe(true)
    await expect(page.getByTestId("record-edit-name-checking")).toHaveCount(0)
    await page.locator("#record-edit-region").click()
    await page.getByRole("option", { name: "近畿" }).click({ scroll: "none" })
    await expect(page.locator("#record-edit-region")).toContainText("近畿")
    await page.getByTestId("record-edit-submit").click()
    await listReady(page)
    await expect(page.locator(`[data-row-id="${id}"]`)).toHaveCount(0)
    // 開いた行がなくなった：同じ位置の行へフォーカスを移す（<body> に落とさない）
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-slot"))).toBe("data-table-row-trigger")
  })

  test("on mobile, the quick view opens full width and leads to the detail", { tag: "@webkit" }, async ({ page }, info) => {
    test.skip(!info.project.name.includes("mobile"), "モバイルの検品")
    await open(page, "#/pages-data-list")
    await listReady(page)
    await rowNames(page).first().click()
    const sheet = page.getByTestId("data-list-sheet")
    await expect(sheet).toBeVisible()
    const box = await sheet.boundingBox()
    expect(Math.round(box!.width)).toBe(page.viewportSize()!.width)
    await sheet.getByTestId("data-list-sheet-open").click()
    await expect(page.getByTestId("record-detail-status")).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  })
})

test.describe("create → detail → list", () => {
  test("registering a customer opens its detail, appears in the list, and does not change contracts", { tag: "@webkit" }, async ({ page }) => {
    await open(page, "#/pages-data-list")
    await listReady(page)
    const before = await contracts(page)
    await page.getByTestId("data-list-create").click()
    await page.locator("#record-create-name").fill("株式会社テスト登録")
    // 会社名の重複の確認（入力が止まってから 400ms 後に送る）の間は、会社名の下に確認中の行が出て、地域の欄と開いている一覧の候補が
    // 動く。候補を押してから離すまでの間に動くと、地域が選ばれない（2026-12-14 のローカルの検品の [webkit]）。一覧を開く前に、
    // 確認が終わり、確認中の表示が消えるのを待つ
    await expect
      .poll(() => page.evaluate(() => window.__fdReference!.control.requests("customers.check-name").some((r) => r.key === "株式会社テスト登録" && r.settled)))
      .toBe(true)
    await expect(page.getByTestId("record-create-name-checking")).toHaveCount(0)
    await page.locator("#record-create-region").click()
    await page.getByRole("option", { name: "関東" }).click({ scroll: "none" })
    await expect(page.locator("#record-create-region")).toContainText("関東")
    await expect(page.getByTestId("record-create-submit")).not.toHaveAttribute("aria-disabled", "true")
    await page.getByTestId("record-create-submit").click()
    await expect(page.getByTestId("record-detail-title")).toHaveText("株式会社テスト登録")
    await expect(page.getByTestId("record-detail-no-contracts")).toBeVisible()
    await expect(page.getByTestId("record-detail-status")).toContainText("契約なし")
    // 登録の画面は履歴に残さない（replace）。詳細の「顧客」は、一覧へ戻る
    await page.getByTestId("record-detail-breadcrumb").getByRole("link", { name: "顧客" }).click()
    await listReady(page)
    await expect(page.getByTestId("data-list-count")).toHaveText("938件")
    expect(await contracts(page)).toBe(before)
  })
})

test.describe("Record Detail", () => {
  test("opening with tab=contracts moves to the contracts section", async ({ page }) => {
    await open(page, "#/pages-record-detail?route=data.detail&customerId=cus_0002&tab=contracts")
    await expect(page.getByTestId("record-detail-contract-table")).toBeVisible()
    await expect(page.getByTestId("record-detail-contracts").getByRole("heading", { name: "契約" })).toBeFocused()
  })

  test("activity fails alone; the rest of the detail stays", async ({ page }) => {
    await open(page, "#/pages-record-detail?route=data.detail&customerId=cus_0002")
    await expect(page.getByTestId("record-detail-activity-list")).toBeVisible()
    // 業務の履歴だけが失敗する：「さらに表示」（新しい条件）の取得の失敗は、その領域だけで示す
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.activity", "unavailable"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { note: "部分的な失敗の確認" }))
    await expect(page.getByTestId("record-detail-basics")).toContainText("部分的な失敗の確認")
    await expect(page.getByTestId("record-detail-activity")).toContainText("最新の履歴を取得できませんでした")
    await expect(page.getByTestId("record-detail-status")).toBeVisible()
    await expect(page.getByTestId("record-detail-contract-table")).toBeVisible()
  })

  test("a temporary failure keeps the detail with the time it was fetched; activity fails alone on first load and on more", async ({ page }) => {
    await open(page, "#/pages-record-detail?route=data.detail&customerId=cus_0002")
    await expect(page.getByTestId("record-detail-activity-list")).toBeVisible()
    const name = (await page.getByTestId("record-detail-title").textContent())!
    // 通信の一時的な失敗：前の内容と取得した時刻を示し、画面の全体をエラーに置き換えない
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.get", "unavailable"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { note: "一時的な失敗" }))
    await expect(page.getByText("最新の情報を取得できませんでした")).toBeVisible()
    await expect(page.getByTestId("record-detail-title")).toHaveText(name)
    await expect(page.getByTestId("record-detail-basics")).toBeVisible()
    // 初回の取得で業務の履歴だけが失敗する：ほかのセクションは表示する
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.activity", "unavailable"))
    await page.getByTestId("record-detail-breadcrumb").getByRole("link", { name: "顧客" }).click()
    await page.locator("[data-slot=data-table-row-trigger]").nth(3).click()
    await page.getByTestId("data-list-sheet-open").click()
    await expect(page.getByTestId("record-detail-activity-error")).toBeVisible()
    await expect(page.getByTestId("record-detail-basics")).toBeVisible()
  })

  test("a failed 'show more' keeps the loaded items and retries from the same button", async ({ page }) => {
    // cus_0077 は、業務の履歴が 9 件ある（1 回に 5 件を示す）
    await open(page, "#/pages-record-detail?route=data.detail&customerId=cus_0077")
    await expect(page.getByTestId("record-detail-activity-item")).toHaveCount(5)
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.activity", "unavailable"))
    const more = page.getByTestId("record-detail-activity-more")
    await more.focus()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("record-detail-activity-more-error")).toBeVisible()
    await expect(page.getByTestId("record-detail-activity-item")).toHaveCount(5)
    // 押したボタンは残り、フォーカスを <body> に落とさない
    await expect(more).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("record-detail-activity-item")).toHaveCount(9)
    await expect(page.getByTestId("record-detail-activity-more-error")).toHaveCount(0)
    // 契約の登録の履歴は、月額を変更の行（記録の changes）で 1 回だけ示し、要約では繰り返さない
    const created = page.getByTestId("record-detail-activity-item").filter({ hasText: "の契約を登録" }).first()
    await expect(created.locator("p").first()).not.toContainText("月額")
    await expect(created.locator("li")).toHaveCount(1)
    await expect(created.locator("li")).toHaveText(/^月額：[\d,]+円$/)
  })

  test("a refusal by the server removes the detail and its name, even before the authorization is reloaded", async ({ page }) => {
    await open(page, "#/pages-record-detail?route=data.detail&customerId=cus_0077")
    await expect(page.getByTestId("record-detail-basics")).toContainText("地域")
    const name = (await page.getByTestId("record-detail-title").textContent())!
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.get", "forbidden"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0077", { note: "拒否" }))
    await expect(page.getByTestId("record-detail-error")).toBeVisible()
    await expect(page.getByText(name)).toHaveCount(0)
  })

  test("a customer deleted elsewhere shows not found, without its name", async ({ page }) => {
    await open(page, "#/pages-record-detail?route=data.detail&customerId=cus_0002")
    await expect(page.getByTestId("record-detail-title")).not.toHaveText("顧客の詳細")
    const c = await customerWithoutContracts(page)
    await open(page, `#/pages-record-detail?route=data.detail&customerId=${c.id}`)
    await expect(page.getByTestId("record-detail-title")).toHaveText(c.name)
    await page.evaluate((id) => window.__fdReference!.control.deleteCustomer(id), c.id)
    await expect(page.getByTestId("record-detail-missing")).toBeVisible()
    await expect(page.getByTestId("record-detail-title")).toHaveText("顧客の詳細")
    await page.getByTestId("record-detail-missing-back").click()
    await expect(page.getByTestId("data-list")).toBeVisible()
  })

  test("a customer with contracts cannot be deleted; archive is offered and can be undone", async ({ page }) => {
    await open(page, "#/pages-record-detail?route=data.detail&customerId=cus_0002")
    await expect(page.getByTestId("record-detail-contract-table")).toBeVisible()
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("この顧客は削除できません")
    // 押せない削除のボタンを並べず、代わりの操作だけを置く
    await expect(dialog.getByRole("button", { name: "顧客を削除" })).toHaveCount(0)
    await dialog.getByTestId("record-detail-delete-archive-instead").click()
    await expect(page.getByText(/をアーカイブしました/)).toBeVisible()
    await expect(page.getByTestId("record-detail-status")).toContainText("アーカイブ済み")
    await page.getByRole("button", { name: "元に戻す" }).click()
    await expect(page.getByTestId("record-detail-status")).not.toContainText("アーカイブ済み")
    expect(await page.evaluate(() => window.__fdReference!.control.data().customers.find((c) => c.id === "cus_0002")!.status)).toBe("active")
  })

  test("the deletion impact is fetched again each time the confirmation opens", async ({ page }) => {
    await open(page, "#/pages-data-list")
    const c = await customerWithoutContracts(page)
    await open(page, `#/pages-record-detail?route=data.detail&customerId=${c.id}`)
    await expect(page.getByTestId("record-detail-title")).toHaveText(c.name)
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click()
    await expect(page.getByRole("alertdialog")).toContainText("元に戻せません")
    await page.getByRole("alertdialog").getByRole("button", { name: "キャンセル" }).click()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    // 2 回目：影響の取得を保留している間は、前回の影響で確認を開かない
    await page.evaluate(() => window.__fdReference!.control.hold("customers.deletion-impact"))
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click()
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().length)).toBeGreaterThan(0)
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await page.evaluate(() => window.__fdReference!.control.unhold("customers.deletion-impact"))
    await page.evaluate(() => window.__fdReference!.control.release({}))
    await expect(page.getByRole("alertdialog")).toContainText("元に戻せません")
    expect(await page.evaluate(() => window.__fdReference!.control.requests("customers.deletion-impact").length)).toBe(2)
  })

  test("deleting shows the impact, cannot be undone, and returns to the list", async ({ page }) => {
    await open(page, "#/pages-data-list")
    const c = await customerWithoutContracts(page)
    await open(page, `#/pages-record-detail?route=data.detail&customerId=${c.id}`)
    await expect(page.getByTestId("record-detail-title")).toHaveText(c.name)
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("元に戻せません")
    await dialog.getByRole("button", { name: "顧客を削除" }).click()
    await expect(page.getByTestId("data-list")).toBeVisible()
    expect(await page.evaluate((id) => window.__fdReference!.control.data().customers.some((x) => x.id === id), c.id)).toBe(false)
  })

  test("a delete with an unknown result is checked, not repeated", async ({ page }) => {
    await open(page, "#/pages-data-list")
    const c = await customerWithoutContracts(page)
    await open(page, `#/pages-record-detail?route=data.detail&customerId=${c.id}`)
    await expect(page.getByTestId("record-detail-title")).toHaveText(c.name)
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.delete", "network-after"))
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click()
    await page.getByRole("alertdialog").getByRole("button", { name: "顧客を削除" }).click()
    // 結果が不明：もう一度削除させない。処理されていた（データの変更の知らせで取得し直す）ため、顧客は見つからない
    await expect(page.getByTestId("record-detail-missing")).toBeVisible()
    expect(await page.evaluate(() => window.__fdReference!.control.requests("customers.delete").length)).toBe(1)
  })

  test("a delete that never arrived is checked with the same operation, and can be done again", async ({ page }) => {
    await open(page, "#/pages-data-list")
    const c = await customerWithoutContracts(page)
    await open(page, `#/pages-record-detail?route=data.detail&customerId=${c.id}`)
    await expect(page.getByTestId("record-detail-title")).toHaveText(c.name)
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.delete", "network-before"))
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click()
    await page.getByRole("alertdialog").getByRole("button", { name: "顧客を削除" }).click()
    await expect(page.getByTestId("record-detail-delete-unknown")).toBeVisible()
    // 確かめるまで、削除もアーカイブもできない
    await page.getByTestId("record-detail-more").click()
    await expect(page.getByTestId("record-detail-delete")).toHaveAttribute("aria-disabled", "true")
    await page.keyboard.press("Escape")
    await page.getByTestId("record-detail-delete-check").click()
    await expect(page.getByTestId("record-detail-delete-status")).toContainText("削除されていませんでした")
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click()
    await page.getByRole("alertdialog").getByRole("button", { name: "顧客を削除" }).click()
    await expect(page.getByTestId("data-list")).toBeVisible()
    // 2 回の送信は、同じ operationId（届いていない要求の再送信）
    const ops = await page.evaluate(() => window.__fdReference!.control.requests("customers.delete").map((r) => r.operationId))
    expect(ops).toHaveLength(2)
    expect(new Set(ops).size).toBe(1)
  })

  test("when the detail is discarded while the delete confirmation is open, the focus moves to the page title", async ({ page }) => {
    await open(page, "#/pages-data-list")
    const c = await customerWithoutContracts(page)
    await open(page, `#/pages-record-detail?route=data.detail&customerId=${c.id}`)
    await expect(page.getByTestId("record-detail-title")).toHaveText(c.name)
    await page.getByTestId("record-detail-more").click()
    await page.getByTestId("record-detail-delete").click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.get", "forbidden"))
    await page.evaluate((id) => window.__fdReference!.control.updateCustomer(id, { note: "拒否" }), c.id)
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(page.getByTestId("record-detail-title")).toBeFocused()
  })

  test("while the authorization is rechecked, the name is hidden; without permission nothing is shown", async ({ page }) => {
    await open(page, "#/pages-record-detail?route=data.detail&customerId=cus_0002")
    await expect(page.getByTestId("record-detail-basics")).toContainText("地域")
    const name = (await page.getByTestId("record-detail-title").textContent())!
    await page.evaluate(() => window.__fdReference!.control.hold("access.get"))
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", []))
    await expect(page.getByTestId("record-detail-access-pending")).toBeVisible()
    await expect(page.getByText(name)).toHaveCount(0)
    await page.evaluate(() => window.__fdReference!.control.unhold("access.get"))
    await page.evaluate(() => window.__fdReference!.control.release({}))
    await expect(page.getByTestId("record-detail-forbidden")).toBeVisible()
    await expect(page.getByText(name)).toHaveCount(0)
  })
})
