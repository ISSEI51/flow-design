import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Data Management：Record Create と Record Edit の検品。
// 必須の項目と保存の可否、会社名の重複の非同期の確認（失敗と確かめ直し）、IME の変換中、利用者が選ぶ地域の補完、
// 結果が不明の照会（同じ冪等キー、再送信しない）、変更のない編集、最後の項目にフォーカスがあっても保存できること、
// ほかの人の変更（版の競合）、権限の喪失（入力を残す、閲覧の権限を失うと表示しない）、未保存の変更の確認、Sheet の構成例。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

async function open(page: Page, hash: string) {
  await page.goto(`/${hash}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}
const submit = (page: Page, prefix: string) => page.getByTestId(`${prefix}-submit`)
const disabled = (page: Page, prefix: string) => expect(submit(page, prefix)).toHaveAttribute("aria-disabled", "true")
const enabled = (page: Page, prefix: string) => expect(submit(page, prefix)).not.toHaveAttribute("aria-disabled", "true")
const requests = (page: Page, kind: string) => page.evaluate((k) => window.__fdReference!.control.requests(k).length, kind)
/**
 * 会社名の重複の確認（入力が止まってから 400ms 後に送る要求）が終わり、確認中の表示が消えるまで待つ。地域の一覧を開く前に使う。
 * 確認の間は、会社名の下に「同じ会社名の顧客がないかを確かめています」の行が出て、下の地域の欄と、開いている一覧の候補が動く。
 * 候補を押してから離すまでの間に動くと、離した位置が候補の外になり、地域が選ばれない（2026-12-14 のローカルの検品の
 * pages-data-management-flow.spec.ts の [webkit] で、地域が選ばれずに登録のボタンが使えないままになった）
 */
async function nameChecked(page: Page, prefix: string, name: string) {
  await expect
    .poll(() => page.evaluate((n) => window.__fdReference!.control.requests("customers.check-name").some((r) => r.key === n && r.settled), name))
    .toBe(true)
  await expect(page.getByTestId(`${prefix}-name-checking`)).toHaveCount(0)
}
/** 地域を選ぶ。会社名を入力した後は、先に nameChecked で確認が終わるのを待つ。選んだ地域がトリガーに表示されたことを確かめる */
async function chooseRegion(page: Page, prefix: string, label: string) {
  await page.locator(`#${prefix}-region`).click()
  await page.getByRole("option", { name: label }).click({ scroll: "none" })
  await expect(page.locator(`#${prefix}-region`)).toContainText(label)
}
/** イベントの処理と描画が終わるまで待つ（2 フレームと 1 つのタスク。固定の時間では待たない） */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))))
const existingName = (page: Page) => page.evaluate(() => window.__fdReference!.control.data().customers.find((c) => c.workspaceId === "ws_hq" && c.id !== "cus_0002")!.name)

test.describe("Record Create", () => {
  test("starts from the minimum, shows why it cannot be saved yet, and enables saving as soon as the values are valid", { tag: "@webkit" }, async ({ page }) => {
    await open(page, "#/pages-record-create")
    await disabled(page, "record-create")
    await expect(page.getByTestId("record-create-name-error")).toHaveCount(0)
    await expect(page.getByText("あと 2 項目を入力すると登録できます")).toBeVisible()
    // 連絡先とメモは、必要なときに開く
    await expect(page.locator("#record-create-email")).toHaveCount(0)
    await page.getByTestId("record-create-show-details").click()
    await expect(page.locator("#record-create-contactName")).toBeFocused()
    await chooseRegion(page, "record-create", "近畿")
    // 最後の入力欄にフォーカスがあるまま（Blur しない）、正しい値になった時点で登録できる
    await page.locator("#record-create-name").fill("株式会社フォーカス確認")
    await enabled(page, "record-create")
    await expect(page.locator("#record-create-name")).toBeFocused()
  })

  test("a duplicate company name is found while typing; a failed check blocks saving until checked again", async ({ page }) => {
    await open(page, "#/pages-record-create")
    const name = await existingName(page)
    await chooseRegion(page, "record-create", "関東")
    await page.locator("#record-create-name").fill(name)
    await page.locator("#record-create-name").blur()
    await expect(page.getByTestId("record-create-name-error")).toContainText("同じ会社名の顧客が登録されています")
    await disabled(page, "record-create")
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.check-name", "unavailable"))
    await page.locator("#record-create-name").fill("株式会社確認の失敗")
    await expect(page.getByTestId("record-create-name-check-failed")).toBeVisible()
    await disabled(page, "record-create")
    await page.getByTestId("record-create-name-recheck").click()
    await expect(page.getByTestId("record-create-name-check-failed")).toHaveCount(0)
    await enabled(page, "record-create")
  })

  test("IME composition neither validates nor submits until committed", async ({ page, browserName, isMobile }) => {
    test.skip(browserName !== "chromium" || isMobile, "CDP（Chromium のみ）で IME を再現するため")
    await open(page, "#/pages-record-create")
    await chooseRegion(page, "record-create", "関東")
    const name = page.locator("#record-create-name")
    await name.focus()
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.imeSetComposition", { text: "かぶしき", selectionStart: 4, selectionEnd: 4 })
    await disabled(page, "record-create")
    await page.keyboard.press("Enter")
    await settle(page)
    expect(await requests(page, "customers.create")).toBe(0)
    await cdp.send("Input.insertText", { text: "株式会社変換確定" })
    await expect(name).toHaveValue("株式会社変換確定")
    await enabled(page, "record-create")
  })

  test("the region is suggested from the phone number and applied only when chosen", async ({ page }) => {
    await open(page, "#/pages-record-create")
    await chooseRegion(page, "record-create", "関東")
    await page.getByTestId("record-create-show-details").click()
    await page.locator("#record-create-phone").fill("06-1234-5678")
    await expect(page.getByTestId("record-create-region-suggestion")).toContainText("近畿")
    // 入力済みの地域を、黙って上書きしない
    await expect(page.locator("#record-create-region")).toContainText("関東")
    await page.getByTestId("record-create-region-apply").click()
    await expect(page.locator("#record-create-region")).toContainText("近畿")
    await expect(page.getByTestId("record-create-region-suggestion")).toHaveCount(0)
  })

  test("an unknown result is not sent again; checking with the same operation finds the customer", async ({ page }) => {
    await open(page, "#/pages-record-create")
    await page.locator("#record-create-name").fill("株式会社結果不明")
    await nameChecked(page, "record-create", "株式会社結果不明")
    await chooseRegion(page, "record-create", "関東")
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.create", "network-after"))
    await submit(page, "record-create").click()
    await expect(page.getByTestId("record-create-error")).toContainText("登録されたかを確かめられていません")
    await disabled(page, "record-create")
    await page.locator("#record-create-name").press("Enter")
    await settle(page)
    expect(await requests(page, "customers.create")).toBe(1)
    await page.getByTestId("record-create-check").click()
    await expect(page.getByTestId("record-detail-title")).toHaveText("株式会社結果不明")
    expect(await page.evaluate(() => window.__fdReference!.control.data().customers.filter((c) => c.name === "株式会社結果不明").length)).toBe(1)
  })

  test("a request that never arrived can be sent again with the same content", async ({ page }) => {
    await open(page, "#/pages-record-create")
    await page.locator("#record-create-name").fill("株式会社届かない要求")
    await nameChecked(page, "record-create", "株式会社届かない要求")
    await chooseRegion(page, "record-create", "関東")
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.create", "network-before"))
    await submit(page, "record-create").click()
    await page.getByTestId("record-create-check").click()
    await expect(page.getByTestId("record-create-status")).toContainText("もう一度登録できます")
    await submit(page, "record-create").click()
    await expect(page.getByTestId("record-detail-title")).toHaveText("株式会社届かない要求")
    const ops = await page.evaluate(() => window.__fdReference!.control.requests("customers.create").map((r) => (r as unknown as { operationId?: string }).operationId))
    expect(new Set(ops).size).toBe(1)
  })

  test("leaving with input asks first; offline stops registering with the reason", async ({ page }) => {
    await open(page, "#/pages-record-create")
    await page.locator("#record-create-name").fill("株式会社未保存")
    await page.getByTestId("record-create-cancel").click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.getByRole("alertdialog").getByRole("button", { name: /キャンセル|編集を続ける|戻る/ }).first().click()
    await expect(page.locator("#record-create-name")).toHaveValue("株式会社未保存")
    await nameChecked(page, "record-create", "株式会社未保存")
    await chooseRegion(page, "record-create", "関東")
    await page.evaluate(() => window.__fdReference!.control.setConnection(false))
    await expect(page.getByTestId("record-create-blocked")).toContainText("オフライン")
    await disabled(page, "record-create")
    await page.evaluate(() => window.__fdReference!.control.setConnection(true))
    await enabled(page, "record-create")
  })

  test("the sheet layout registers from the list and opens the new detail", async ({ page }) => {
    await open(page, "#/pages-record-create-sheet")
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    await page.getByTestId("data-list-create").click()
    const sheet = page.getByTestId("record-create-sheet")
    await expect(sheet).toBeVisible()
    await sheet.locator("#record-create-sheet-name").fill("株式会社シート登録")
    await nameChecked(page, "record-create-sheet", "株式会社シート登録")
    await sheet.locator("#record-create-sheet-region").click()
    // 候補は scroll させずに押す。Playwright は押す操作をやり直す 4 回目に、候補へ scrollIntoView({ block: "start" }) を実行する。
    // Sheet が scroll を止めていても、この呼び出しは背後の文書を動かし、文書の座標で置く候補の一覧も一緒に動く。一覧は次のフレームで
    // トリガーの下へ戻るため、押してから離すまでの間にフレームが入ると、離した位置が一覧の外になり、地域が選ばれずに一覧が閉じる
    // （Quality run 48795095397 の [mobile]）。一覧を開いている間に会社名の確認の表示が出て消え、候補が動くと、やり直しが起きる。
    // 確認の表示による動きは、押してから離すまでの間に起きても地域が選ばれないため、一覧を開く前に確認の終わりを待つ（nameChecked）。
    await page.getByRole("option", { name: "中部" }).click({ scroll: "none" })
    await expect(sheet.locator("#record-create-sheet-region")).toContainText("中部")
    // 候補を選ぶ操作で、Sheet の背後の文書は動かない
    expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0)
    // 入力がある状態のキャンセル：閉じる前に確かめる（入力を黙って捨てない）
    await sheet.getByTestId("record-create-sheet-cancel").click()
    await expect(page.getByRole("alertdialog")).toContainText("変更を破棄しますか？")
    await page.getByRole("alertdialog").getByRole("button", { name: "編集を続ける" }).click()
    await expect(sheet.locator("#record-create-sheet-name")).toHaveValue("株式会社シート登録")
    await sheet.getByTestId("record-create-sheet-submit").click()
    await expect(page.getByTestId("record-detail-title")).toHaveText("株式会社シート登録")
  })

  test("losing the permission while typing keeps the input and says why it cannot be registered", async ({ page }) => {
    await open(page, "#/pages-record-create")
    await page.locator("#record-create-name").fill("株式会社権限の喪失")
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", ["customers.view", "contracts.view"]))
    await expect(page.getByTestId("record-create-blocked")).toContainText("顧客を登録")
    await expect(page.locator("#record-create-name")).toHaveValue("株式会社権限の喪失")
    await expect(page.getByTestId("record-create-forbidden")).toHaveCount(0)
  })

  test("in English, the reason it cannot be registered and the field states are English", async ({ page }) => {
    await open(page, "?locale=en#/pages-record-create")
    await disabled(page, "record-create")
    await expect(page.getByText("Complete 2 fields and you can register the customer")).toBeVisible()
    await expect(page.locator("[data-slot=save-blocker-notice]")).not.toContainText(/[぀-ヿ一-鿿]/)
    await expect(submit(page, "record-create")).not.toHaveAccessibleDescription(/[぀-ヿ一-鿿]/)
  })
})

test.describe("Record Edit", () => {
  const EDIT = "#/pages-record-edit?route=data.edit&customerId=cus_0002"
  const ready = (page: Page) => expect(page.locator("#record-edit-name")).not.toHaveValue("")

  test("in English, the reason an unchanged form cannot be saved is English", async ({ page }) => {
    await open(page, `?locale=en${EDIT}`)
    await ready(page)
    await disabled(page, "record-edit")
    await expect(submit(page, "record-edit")).toHaveAccessibleDescription("No changes. Make a change and you can save")
  })

  test("no change cannot be saved; reverting a change disables saving again", { tag: "@webkit" }, async ({ page }) => {
    await open(page, EDIT)
    await ready(page)
    await disabled(page, "record-edit")
    await expect(submit(page, "record-edit")).toHaveAccessibleDescription(/変更がありません/)
    const original = await page.locator("#record-edit-contactName").inputValue()
    await page.locator("#record-edit-contactName").fill("担当 交代")
    await enabled(page, "record-edit")
    await page.locator("#record-edit-contactName").fill(original)
    await disabled(page, "record-edit")
  })

  test("a change by someone else is detected by the version; saved and entered values are shown apart and nothing is overwritten silently", async ({ page }) => {
    await open(page, EDIT)
    await ready(page)
    await page.locator("#record-edit-contactName").fill("入力した氏名")
    // 保存の前に、ほかの人が同じ項目を変える
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { contactName: "ほかの人の氏名", phone: "03-0000-0000" }))
    const conflict = page.getByTestId("record-edit-conflict")
    await expect(conflict).toBeVisible()
    await expect(page.getByTestId("record-edit-conflict-diff")).toContainText("ほかの人の氏名")
    await expect(page.getByTestId("record-edit-conflict-diff")).toContainText("入力した氏名")
    // ほかの人だけが変えた項目（電話番号）は、保存されている値を示し、入力した値としては扱わない
    await expect(page.getByTestId("record-edit-conflict-diff")).toContainText("03-0000-0000")
    await expect(page.getByTestId("record-edit-conflict-diff")).toContainText("変更していません")
    await expect(page.getByTestId("record-edit-conflict")).toContainText("電話番号は、ほかの人の変更を残します")
    await disabled(page, "record-edit")
    await expect(page.locator("#record-edit-contactName")).toHaveValue("入力した氏名")
    await page.getByTestId("record-edit-keep-mine").click()
    await enabled(page, "record-edit")
    await submit(page, "record-edit").click()
    await expect(page.getByTestId("record-detail-title")).toBeVisible()
    expect(await page.evaluate(() => window.__fdReference!.control.data().customers.find((c) => c.id === "cus_0002")!.contactName)).toBe("入力した氏名")
    // 利用者が変えていない項目（電話番号）は、ほかの人の変更を残す（古い値で上書きしない）
    expect(await page.evaluate(() => window.__fdReference!.control.data().customers.find((c) => c.id === "cus_0002")!.phone)).toBe("03-0000-0000")
  })

  test("a conflict returned by the server keeps the input and can go back to the saved values", async ({ page }) => {
    await open(page, EDIT)
    await ready(page)
    await page.locator("#record-edit-note").fill("競合の確認")
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.update", "conflict"))
    await submit(page, "record-edit").click()
    await expect(page.getByTestId("record-edit-conflict")).toBeVisible()
    await expect(page.locator("#record-edit-note")).toHaveValue("競合の確認")
    await page.getByTestId("record-edit-load-latest").click()
    await page.getByTestId("record-edit-use-theirs").click()
    await expect(page.locator("#record-edit-note")).toHaveValue("")
    await disabled(page, "record-edit")
  })

  test("a failed reload of the latest values does not stay loading; the conflict fits a 320px screen", async ({ page }, info) => {
    test.skip(info.project.name.includes("mobile"), "幅を 320px に変えて確かめる（デスクトップの project）")
    await page.setViewportSize({ width: 320, height: 800 })
    await open(page, EDIT)
    await ready(page)
    await page.locator("#record-edit-note").fill("読み込みの失敗")
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.update", "conflict"))
    await submit(page, "record-edit").click()
    await expect(page.getByTestId("record-edit-conflict")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.get", "unavailable"))
    await page.getByTestId("record-edit-load-latest").click()
    await expect(page.getByTestId("record-edit-load-latest-failed")).toBeVisible()
    await expect(page.getByTestId("record-edit-load-latest")).not.toHaveAttribute("aria-busy", "true")
    await page.getByTestId("record-edit-load-latest").click()
    await expect(page.getByTestId("record-edit-use-theirs")).toBeVisible()
    await expect(page.locator("#record-edit-note")).toHaveValue("読み込みの失敗")
    // 320px でも、競合の表示と操作が画面の外へはみ出さない
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  })

  test("a refusal by the server removes the form and the customer's values", async ({ page }) => {
    await open(page, "#/pages-record-edit?route=data.edit&customerId=cus_0077")
    await ready(page)
    const name = await page.locator("#record-edit-name").inputValue()
    await page.locator("#record-edit-note").fill("拒否の前の入力")
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.get", "forbidden"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0077", { phone: "03-1111-2222" }))
    await expect(page.getByTestId("record-edit-refused")).toBeVisible()
    await expect(page.locator("#record-edit-note")).toHaveCount(0)
    await expect(page.getByText(name)).toHaveCount(0)
    await expect(page.getByTestId("record-edit-refused")).toContainText("入力した内容は保存されていません")
    // フォーカスは、知らせの見出しへ移る（入力欄にあったフォーカスを <body> に落とさない）
    await expect(page.getByTestId("record-edit-refused").getByRole("heading", { name: "この顧客を表示できません" })).toBeFocused()
    // 外したフォームの未保存の変更の確認は残らない（移動しても確認を出さない）
    await page.getByTestId("record-edit-refused").getByText("顧客の一覧へ").click()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(page.getByTestId("data-list")).toBeVisible()
  })

  test("a refusal without any input does not mention the input", async ({ page }) => {
    await open(page, "#/pages-record-edit?route=data.edit&customerId=cus_0077")
    await ready(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.get", "forbidden"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0077", { note: "入力なし" }))
    await expect(page.getByTestId("record-edit-refused")).toBeVisible()
    await expect(page.getByTestId("record-edit-refused")).not.toContainText("入力した内容")
  })

  test("after a refusal, refetching does not show the first values again until a fetch succeeds", async ({ page }) => {
    await open(page, "#/pages-record-edit?route=data.edit&customerId=cus_0077")
    await ready(page)
    const name = await page.locator("#record-edit-name").inputValue()
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.get", "forbidden"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0077", { note: "拒否" }))
    await expect(page.getByTestId("record-edit-refused")).toBeVisible()
    // 取得し直しを保留している間（読み込み中）も、最初の内容でフォームを作り直さない
    await page.evaluate(() => window.__fdReference!.control.hold("customers.get"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { note: "別の顧客の変更" }))
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().length)).toBeGreaterThan(0)
    await expect(page.getByTestId("record-edit-refused")).toBeVisible()
    await expect(page.locator("#record-edit-name")).toHaveCount(0)
    await expect(page.getByText(name)).toHaveCount(0)
    await page.evaluate(() => window.__fdReference!.control.unhold("customers.get"))
    await page.evaluate(() => window.__fdReference!.control.release({}))
    await expect(page.getByTestId("record-edit-refused")).toBeVisible()
  })

  test("a temporary failure right after an authorization change keeps the input and offers a retry", async ({ page }) => {
    await open(page, EDIT)
    await ready(page)
    await page.locator("#record-edit-note").fill("一時的な失敗の前の入力")
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.get", "unavailable"))
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", ["customers.view", "contracts.view"]))
    await expect(page.getByTestId("record-edit-refresh-failed")).toBeVisible()
    await expect(page.getByTestId("record-edit-refused")).toHaveCount(0)
    await expect(page.locator("#record-edit-note")).toHaveValue("一時的な失敗の前の入力")
    await expect(page.getByTestId("record-edit-blocked")).toContainText("顧客を編集")
  })

  test("a refusal while the result of a save is unknown does not claim that nothing was saved", async ({ page }) => {
    await open(page, EDIT)
    await ready(page)
    await page.locator("#record-edit-note").fill("結果不明の後の拒否")
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.update", "network-after"))
    await submit(page, "record-edit").click()
    await expect(page.getByTestId("record-edit-check")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.get", "forbidden"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0077", { note: "別の変更" }))
    await expect(page.getByTestId("record-edit-refused")).toContainText("保存されたかを確かめられていません")
    await expect(page.getByTestId("record-edit-refused")).not.toContainText("入力した内容は保存されていません")
    // その後に認可の確認が入っても（閲覧の権限は同じ）、外した時点の文を保つ。フォームも作らない
    const permissions = await page.evaluate(() => window.__fdReference!.control.data().roles.find((r) => r.id === "rol_hq_owner")!.permissions)
    await page.evaluate((p) => window.__fdReference!.control.setRolePermissions("rol_hq_owner", p), permissions)
    await expect(page.getByTestId("record-edit-refused")).toContainText("保存されたかを確かめられていません")
    await expect(page.locator("#record-edit-note")).toHaveCount(0)
    // 閲覧できるようになったら、最新の内容で作り直し、保存の結果を内容で確かめるよう知らせる
    await page.evaluate(() => window.__fdReference!.control.failAlways("customers.get", null))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0077", { note: "回復の確認" }))
    await expect(page.getByTestId("record-edit-recovered")).toBeVisible()
    await expect(page.locator("#record-edit-note")).toHaveValue("結果不明の後の拒否")
  })

  test("an unknown save is checked before saving again", async ({ page }) => {
    await open(page, EDIT)
    await ready(page)
    await page.locator("#record-edit-note").fill("結果不明の保存")
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.update", "network-after"))
    await submit(page, "record-edit").click()
    await expect(page.getByTestId("record-edit-error-message")).toContainText("保存されたかを確かめられていません")
    await disabled(page, "record-edit")
    await page.getByTestId("record-edit-check").click()
    await expect(page.getByTestId("record-detail-title")).toBeVisible()
    expect(await requests(page, "customers.update")).toBe(1)
  })

  test("losing the edit permission keeps the input and stops saving; losing the view permission removes the form", async ({ page }) => {
    await open(page, EDIT)
    await ready(page)
    await page.locator("#record-edit-note").fill("権限の確認")
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", ["customers.view", "contracts.view"]))
    await expect(page.getByTestId("record-edit-blocked")).toContainText("顧客を編集")
    await disabled(page, "record-edit")
    await expect(page.locator("#record-edit-note")).toHaveValue("権限の確認")
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", []))
    await expect(page.getByTestId("record-edit-forbidden")).toBeVisible()
    await expect(page.locator("#record-edit-note")).toHaveCount(0)
  })

  test("the browser back button asks before discarding the input", async ({ page }) => {
    await open(page, "#/pages-record-detail?route=data.detail&customerId=cus_0002")
    await page.getByTestId("record-detail-edit").click()
    await ready(page)
    await page.locator("#record-edit-note").fill("戻る前の入力")
    await page.goBack()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.getByRole("alertdialog").getByRole("button", { name: /変更を破棄/ }).click()
    await expect(page.getByTestId("record-detail-title")).toBeVisible()
  })
})
