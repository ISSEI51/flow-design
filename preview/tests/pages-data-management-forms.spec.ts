import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { openedOverlay } from "./helpers"
import { collectPageErrors } from "./page-errors"
import { pressWhileRuleErrorAppears } from "./rule-error-layout"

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
/** 地域を選ぶ。選んだ地域がトリガーに表示されたことを確かめる（押せずに一覧が閉じた場合を、ここで失敗させる） */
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
    // 結果は、ラベルの行の短い文と入力欄の中のアイコンで示し、全文は読み上げの領域（入力欄の説明）で伝える（#66）
    await expect(page.getByTestId("record-create-name-result")).toHaveText("登録済みの会社名です")
    await expect(page.locator("#record-create-name")).toHaveAccessibleDescription(/同じ会社名の顧客が登録されています/)
    await disabled(page, "record-create")
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.check-name", "unavailable"))
    await page.locator("#record-create-name").fill("株式会社確認の失敗")
    await expect(page.getByTestId("record-create-name-result")).toHaveText("確かめられませんでした")
    await expect(page.locator("#record-create-name")).toHaveAccessibleDescription(/会社名を確かめられませんでした/)
    await disabled(page, "record-create")
    await page.getByRole("button", { name: "会社名をもう一度確かめる", exact: true }).click()
    await expect(page.getByTestId("record-create-name-result")).toHaveCount(0)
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
    await openedOverlay(sheet)
    await expect(sheet).toBeVisible()
    await sheet.locator("#record-create-sheet-name").fill("株式会社シート登録")
    await sheet.locator("#record-create-sheet-region").click()
    // 候補は scroll させずに押す。Playwright は押す操作をやり直すと、2 回目から 4 回目の試行で、候補が見えていても候補へ
    // scrollIntoView を実行する（block は順に end、center、start。その後も 4 回ごとに繰り返す）。
    // Sheet が scroll を止めていても、この呼び出しは背後の文書を動かし、文書の座標で置く候補の一覧も一緒に動く。一覧は次のフレームで
    // トリガーの下へ戻るため、押してから離すまでの間にフレームが入ると、離した位置が一覧の外になり、地域が選ばれずに一覧が閉じる
    // （Quality run 48795095397 の [mobile]）。当時は、一覧を開いている間に会社名の確認の表示が出て消え、候補が動いて、やり直しが
    // 起きた（#66 で、確認の表示は配置を変えなくなった）。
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

  // 項目のボタンは、その項目の操作部品へフォーカスを移す（focusFormControl）。地域の id は Select のトリガー（button）に付き、
  // そのトリガーへ移る
  test("the detail buttons move the focus to the region Select trigger and the company name input", { tag: "@webkit" }, async ({ page }) => {
    await open(page, "#/pages-record-create")
    const notice = page.locator("#record-create-notice")
    await notice.locator("button[data-blocker=region]").click()
    await expect(page.locator("#record-create-region")).toBeFocused()
    await notice.locator("button[data-blocker=name]").click()
    await expect(page.locator("#record-create-name")).toBeFocused()
  })
})

test.describe("Record Edit", () => {
  const EDIT = "#/pages-record-edit?route=data.edit&customerId=cus_0002"
  const ready = (page: Page) => expect(page.locator("#record-edit-name")).not.toHaveValue("")

  test("in English, the reason an unchanged form cannot be saved is English; the save button is capitalized", async ({ page }) => {
    await open(page, `?locale=en${EDIT}`)
    await ready(page)
    await disabled(page, "record-edit")
    await expect(submit(page, "record-edit")).toHaveAccessibleDescription("No changes. Make a change and you can save")
    // ボタンの名前は、ほかの EN のボタン（"Create customer"、"Retry"）と同じく先頭を大文字にする
    await expect(submit(page, "record-edit")).toHaveText("Save")
    // 見出しは動詞が先（"富士見印刷株式会社edit" にしない）。節の見出しは先頭を大文字にする（"contacts and notes" にしない）
    await expect(page.getByTestId("record-edit-title")).toHaveText("Edit 富士見印刷株式会社")
    await expect(page.getByRole("group", { name: "Contacts and notes", exact: true })).toBeVisible()
  })

  test("in English, the Record Detail section heading is Status, not situation", async ({ page }) => {
    await open(page, "?locale=en#/pages-record-detail?route=data.detail&customerId=cus_0002")
    await expect(page.getByTestId("record-detail-contract-table")).toBeVisible()
    await expect(page.getByRole("heading", { name: "Status", exact: true })).toBeVisible()
    await expect(page.getByRole("heading", { name: "situation" })).toHaveCount(0)
    // 節の見出しと列の見出しは先頭を大文字にする（v0.1.1 は "contract" と "start date"。独立レビュー M1）
    await expect(page.getByRole("heading", { name: "Contracts", exact: true })).toBeVisible()
    await expect(page.getByRole("heading", { name: "contract", exact: true })).toHaveCount(0)
    const headers = page.getByTestId("record-detail-contract-table").getByRole("columnheader")
    await expect(headers.filter({ hasText: /^Start date$/ })).toHaveCount(1)
    // 月額は、同じ画面の "Monthly fee" と同じ語にする（v0.1.1 は "Monthly amount of contract"。F4）
    await expect(headers.filter({ hasText: /^Monthly fee$/ })).toHaveCount(1)
    await expect(page.getByTestId("record-detail")).not.toContainText("Monthly amount of contract")
    // 履歴の日付は、契約の表と同じ形（v0.1.1 は "2021-05-22" のまま。F4）
    const activity = page.getByTestId("record-detail-activity-list")
    await expect(activity).toContainText("Effective date of cancellation: 5/22/2021")
    await expect(activity).not.toContainText("2021-05-22")
  })

  test("in English, the not-found title of Record Detail and Record Edit is capitalized", async ({ page }) => {
    // v0.1.1 は "customer not found"（ほかの EN の見出しと同じく先頭を大文字にする。F1）
    await open(page, "?locale=en#/pages-record-detail?route=data.detail&customerId=cus_9999")
    await expect(page.getByTestId("record-detail-missing").getByRole("heading", { level: 2 })).toHaveText("Customer not found")
    // ハッシュだけが違う URL への goto は状態を保つため、いったん about:blank に移る
    await page.goto("about:blank")
    await open(page, "?locale=en#/pages-record-edit?route=data.edit&customerId=cus_9999")
    await expect(page.getByRole("heading", { name: "Customer not found", exact: true })).toBeVisible()
  })

  test("the Record Detail history shows a date value in the same form as the contract table", async ({ page }) => {
    await open(page, "#/pages-record-detail?route=data.detail&customerId=cus_0002")
    const activity = page.getByTestId("record-detail-activity-list")
    await expect(activity).toContainText("解約の発効日：2021/5/22")
    await expect(activity).not.toContainText("2021-05-22")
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

  // Item 50（残り 1）：最新の内容を取得できなかったことは、保存のボタンの近く（FormActions の notice）に示し、フォームを動かさない。
  // 以前はフォームの上に差し込み、会社名、担当者、保存のボタンが 164〜185px 下へ動いた（独立レビューの Remaining case 1。開いていた
  // 担当者の一覧も trigger とともに動き、押していた候補と別の候補が選ばれた）
  // 権限の変更は 2 通り：編集の権限を残す変更（取得し直しの失敗だけを示す）と、編集の権限を失う変更（独立レビューの手順。保存できない
  // 理由を、フォームの中と保存のボタンの近くにも示す。その文は会社名と担当者より下にある）
  test("a temporary failure right after an authorization change is shown near Save and does not move the form", { tag: "@webkit" }, async ({ page, isMobile }) => {
    for (const size of isMobile ? [null] : [{ width: 393, height: 852 }, { width: 1280, height: 900 }]) {
      for (const change of ["edit-kept", "edit-lost"] as const) {
        if (size) await page.setViewportSize(size)
        await page.goto("about:blank")
        await open(page, EDIT)
        await ready(page)
        const targets: Record<string, ReturnType<Page["locator"]>> = { name: page.locator("#record-edit-name"), owner: page.getByTestId("record-edit-owner") }
        if (change === "edit-kept") targets.save = page.getByTestId("record-edit-submit")
        const positions = async () => Object.fromEntries(await Promise.all(Object.entries(targets).map(async ([key, l]) => [key, (await l.boundingBox())!.y] as const)))
        const before = await positions()
        await page.evaluate(() => window.__fdReference!.control.failNext("customers.get", "unavailable"))
        if (change === "edit-kept") await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", ["customers.view", "customers.edit", "contracts.view"]))
        else await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_owner", ["customers.view", "contracts.view"]))
        await expect(page.getByTestId("record-edit-refresh-failed")).toBeVisible()
        await settle(page)
        const after = await positions()
        for (const key of Object.keys(targets)) expect(after[key], `${key} moved when the failure was shown (${change}, ${size ? size.width : "project"}px)`).toBeCloseTo(before[key], 0)
        await expect(page.locator("[data-slot=form-actions] [data-testid=record-edit-refresh-failed]")).toBeVisible()
        // 再試行のボタンと説明は残る
        await expect(page.getByTestId("record-edit-refresh-failed")).toContainText("入力した内容は残っています")
        await expect(page.getByTestId("record-edit-refresh-failed").getByRole("button", { name: "再試行" })).toBeVisible()
      }
    }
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

// #66：会社名の重複の確認が始まるときと終わるときに、開いている Select の一覧が動かないこと。押している間に確認の状態が
// 変わっても、押した候補が選ばれ、保存される（以前は確認中の文が会社名の下に出入りし、下の欄と一覧が約 29px 動いた。
// 一覧を開いてから 400ms（Base UI の SELECTED_DELAY）より後に離すと、離した位置の隣の候補が選ばれた）。
// - 会社名は、フォーカスを移さずに input の event で入れる。一覧を開いたまま、名前の最後の変更から 400ms 後に確認が始まる
//   状態を、操作の速さに依存せずに作る（利用者の操作では、名前を入力してから 400ms 以内に一覧を開いた場合にあたる）。
//   確認は入力の event の 400ms 後に始まるため、離す時点で、一覧は 400ms より長く開いている。
// - 確認の応答は保留し（hold）、押している間に解放して、確認の終わりを起こす。
// - タッチで押し続ける操作は、Chromium の CDP（Input.dispatchTouchEvent）だけで行える。WebKit はマウスで確かめる。
test.describe("the company-name check does not move an open Select list (#66)", () => {
  type Pointer = "mouse" | "touch"
  type Phase = "appears" | "disappears"
  const frames = (page: Page, count: number) =>
    page.evaluate((n) => new Promise<void>((resolve) => {
      let i = 0
      const step = () => (++i >= n ? resolve() : requestAnimationFrame(step))
      requestAnimationFrame(step)
    }), count)
  /** フォーカスを移さずに、利用者の入力と同じ input の event で会社名を変える（開いている一覧を閉じない） */
  const setNameWithoutFocus = (page: Page, prefix: string, value: string) =>
    page.evaluate(([id, v]) => {
      const input = document.getElementById(id) as HTMLInputElement
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v)
      input.dispatchEvent(new Event("input", { bubbles: true }))
    }, [`${prefix}-name`, value] as const)
  /** 確認の要求が届いた（確認中になった） */
  const checkStarted = (page: Page, name: string) =>
    expect.poll(() => page.evaluate((n) => window.__fdReference!.control.requests("customers.check-name").some((r) => r.key === n), name)).toBe(true)
  const releaseCheck = (page: Page) => page.evaluate(() => window.__fdReference!.control.release({ kind: "customers.check-name" }))
  /** 指定した会社名の確認の要求だけを解放する（ほかの保留中の要求を数えない） */
  const releaseCheckOf = (page: Page, name: string) => page.evaluate((key) => window.__fdReference!.control.release({ kind: "customers.check-name", key }), name)
  /** 結果が届いた確認の要求の数 */
  const settledChecks = (page: Page) => page.evaluate(() => window.__fdReference!.control.requests("customers.check-name").filter((r) => r.settled).length)
  /**
   * 一覧の開く動き（opacity と scale の transition。transform-origin は trigger の側）が終わるまで待つ。
   * 終わる前に測ると、一覧の上端は同じでも、候補の位置が scale の分だけ違う
   */
  const listOpened = async (page: Page) => {
    const popup = page.locator("[data-slot=select-content]")
    await expect(popup).not.toHaveAttribute("data-starting-style")
    await expect.poll(() => popup.evaluate((el) => el.getAnimations().length)).toBe(0)
  }
  /** 一覧（listbox）の中の候補だけを対象にする（Base UI の Select が置く、非表示のネイティブの option を含めない） */
  const listOption = (page: Page, name?: string) => page.getByRole("listbox").getByRole("option", name === undefined ? {} : { name, exact: true })
  const position = async (page: Page, option: string) => {
    const list = (await page.getByRole("listbox").boundingBox())!
    const item = (await listOption(page, option).boundingBox())!
    return { listY: list.y, x: item.x + item.width / 2, y: item.y + item.height / 2 }
  }
  async function press(page: Page, pointer: Pointer, x: number, y: number) {
    if (pointer === "mouse") {
      await page.mouse.move(x, y)
      await page.mouse.down()
      return () => page.mouse.up()
    }
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    return async () => void (await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }))
  }
  /** 押してから離すまでの間に、確認の状態を変える（phase）。一覧の位置が変わらないことを確かめて、離す */
  async function pressWhileTheCheckChanges(page: Page, { prefix, pointer, phase, option, name }: { prefix: string; pointer: Pointer; phase: Phase; option: string; name: string }) {
    const checking = page.getByTestId(`${prefix}-name-checking`)
    await listOpened(page)
    if (phase === "disappears") {
      await setNameWithoutFocus(page, prefix, name)
      await checkStarted(page, name)
      await expect(checking).toHaveCount(1)
      await frames(page, 2)
    }
    const before = await position(page, option)
    const release = await press(page, pointer, before.x, before.y)
    if (phase === "appears") {
      await setNameWithoutFocus(page, prefix, name)
      await checkStarted(page, name)
      await expect(checking).toHaveCount(1)
    } else {
      expect(await releaseCheckOf(page, name)).toBe(1)
      await expect(checking).toHaveCount(0)
    }
    await frames(page, 2)
    const after = await position(page, option)
    await release()
    expect(after.listY, `the list moved while the check ${phase}`).toBeCloseTo(before.listY, 0)
    expect(after.y, `the pressed option moved while the check ${phase}`).toBeCloseTo(before.y, 0)
  }

  const CREATE_CASES = [
    ["mouse", "appears"],
    ["mouse", "disappears"],
    ["touch", "appears"],
    ["touch", "disappears"],
  ] as const
  for (const [pointer, phase] of CREATE_CASES) {
    test(`Record Create (sheet): a ${pointer} press held on 中部 while the check ${phase} selects and saves 中部`, { tag: pointer === "mouse" ? "@webkit" : [] }, async ({ page, browserName, isMobile }) => {
      test.skip(pointer === "touch" && (browserName !== "chromium" || !isMobile), "タッチで押し続ける操作は、Chromium の CDP（タッチを使う端末の設定）だけで行えるため")
      const prefix = "record-create-sheet"
      const name = `株式会社一覧の位置${pointer}${phase}`
      await open(page, "#/pages-record-create-sheet")
      await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
      await page.getByTestId("data-list-create").click()
      const sheet = page.getByTestId("record-create-sheet")
      await openedOverlay(sheet)
      await expect(sheet).toBeVisible()
      await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
      await sheet.locator(`#${prefix}-region`).click()
      await expect(listOption(page, "中部")).toBeVisible()
      await pressWhileTheCheckChanges(page, { prefix, pointer, phase, option: "中部", name })
      await expect(sheet.locator(`#${prefix}-region`)).toHaveAttribute("aria-expanded", "false")
      await expect(sheet.locator(`#${prefix}-region`)).toContainText("中部")
      // 確認中の状態は、配置を変えずに支援技術へ伝わる（欄の名前は変えない）
      if (phase === "appears") {
        await expect(sheet.locator(`#${prefix}-name`)).toHaveAccessibleName("会社名")
        await expect(sheet.locator(`#${prefix}-name`)).toHaveAccessibleDescription(/同じ会社名の顧客がないかを確かめています/)
        expect(await releaseCheck(page)).toBe(1)
      }
      await expect(page.getByTestId(`${prefix}-name-checking`)).toHaveCount(0)
      await sheet.getByTestId(`${prefix}-submit`).click()
      await expect(page.getByTestId("record-detail-title")).toHaveText(name)
      expect(await page.evaluate((n) => window.__fdReference!.control.data().customers.find((c) => c.name === n)?.region, name)).toBe("chubu")
    })
  }

  // 確認の結果（重複、確かめられなかった）は、配置を変えずに示す：ラベルの行の末尾の短い文、入力欄の中のアイコン（重複）か
  // 確かめ直すボタン（確かめられなかった）、赤い枠（aria-invalid）。全文は読み上げの領域（入力欄の説明）で伝える。保存できるかは変えない
  const RESULTS = {
    ja: {
      name: "会社名",
      checking: "同じ会社名の顧客がないかを確かめています",
      duplicate: { short: "登録済みの会社名です", full: "同じ会社名の顧客が登録されています" },
      failed: { short: "確かめられませんでした", full: "会社名を確かめられませんでした。通信の状態を確認して、もう一度確かめてください" },
      recheck: "会社名をもう一度確かめる",
      invalidNotice: "1 項目に修正が必要です",
    },
    en: {
      name: "Company name",
      checking: "Checking to see if there are any customers with the same company name",
      duplicate: { short: "Already registered", full: "A customer with this company name already exists." },
      failed: { short: "Could not check", full: "Could not check the company name. Check your connection, then check again." },
      recheck: "Check the company name again",
      invalidNotice: "1 field needs correction",
    },
  } as const
  type Locale = keyof typeof RESULTS
  type Result = "duplicate" | "failed"
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  /** 結果を、配置を変えずに伝えていること（ラベルの行、入力欄の中、読み上げの領域と説明、aria-invalid）。入力欄の下に文を加えない */
  async function expectResultConveyed(page: Page, prefix: string, locale: Locale, result: Result) {
    const copy = RESULTS[locale]
    const input = page.locator(`#${prefix}-name`)
    await expect(input).toHaveAttribute("aria-invalid", "true")
    await expect(page.getByTestId(`${prefix}-name-result`)).toHaveText(copy[result].short)
    await expect(page.getByTestId(`${prefix}-name-check-status`)).toHaveText(copy[result].full)
    await expect(input).toHaveAccessibleDescription(new RegExp(escape(copy[result].full)))
    await expect(input).toHaveAccessibleName(copy.name)
    if (result === "duplicate") await expect(page.getByTestId(`${prefix}-name-result-icon`)).toBeVisible()
    else await expect(page.getByRole("button", { name: copy.recheck, exact: true })).toBeVisible()
    await expect(page.getByTestId(`${prefix}-name-error`)).toHaveCount(0)
  }
  /** 一覧を開いてから 400ms（Base UI の SELECTED_DELAY）より後に離す（離した位置の候補が選ばれる条件。利用者が候補を読んでから押す場合） */
  const afterSelectedDelay = async (page: Page, openedAt: number) => {
    const remaining = 450 - (Date.now() - openedAt)
    if (remaining > 0) await page.waitForTimeout(remaining)
  }
  const noticeText = (page: Page, prefix: string) => page.locator(`#${prefix}-notice`).innerText()

  for (const result of ["duplicate", "failed"] as const) {
    test(`Record Create: a ${result} result that arrives while 中部 is pressed does not move the list; 中部 is saved`, { tag: "@webkit" }, async ({ page }) => {
      const prefix = "record-create"
      await open(page, "#/pages-record-create")
      await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
      const name = result === "duplicate" ? await existingName(page) : "株式会社確認の失敗の位置"
      await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
      if (result === "failed") await page.evaluate(() => window.__fdReference!.control.failNext("customers.check-name", "unavailable"))
      // 利用者の操作：会社名を入力し、確かめている間に地域の一覧を開く（会社名から離れるため、結果を示す対象になる）
      await page.locator(`#${prefix}-name`).fill(name)
      await checkStarted(page, name)
      await page.locator(`#${prefix}-region`).click()
      await expect(listOption(page, "中部")).toBeVisible()
      const openedAt = Date.now()
      await listOpened(page)
      await frames(page, 2)
      const noticeBefore = await noticeText(page, prefix)
      const before = await position(page, "中部")
      const release = await press(page, "mouse", before.x, before.y)
      expect(await releaseCheck(page)).toBe(1)
      await expect(page.locator(`#${prefix}-name`)).toHaveAttribute("aria-invalid", "true")
      await frames(page, 2)
      const after = await position(page, "中部")
      expect(after.listY, `the list moved when the ${result} result arrived`).toBeCloseTo(before.listY, 0)
      expect(after.y, `the pressed option moved when the ${result} result arrived`).toBeCloseTo(before.y, 0)
      // 一覧が開いたまま：結果はすぐに伝わり、保存できない理由も結果が届いた時点で変わる
      await expectResultConveyed(page, prefix, "ja", result)
      await disabled(page, prefix)
      expect(await noticeText(page, prefix)).not.toBe(noticeBefore)
      await afterSelectedDelay(page, openedAt)
      await release()
      await expect(page.locator(`#${prefix}-region`)).toHaveAttribute("aria-expanded", "false")
      await expect(page.locator(`#${prefix}-region`)).toContainText("中部")
      // 結果を直して登録すると、押した候補（中部）が保存される
      await page.evaluate(() => window.__fdReference!.control.unhold("customers.check-name"))
      const saved = result === "duplicate" ? "株式会社重複の後の登録" : name
      if (result === "duplicate") await page.locator(`#${prefix}-name`).fill(saved)
      else await page.getByTestId(`${prefix}-name-recheck`).click()
      await expect(page.getByTestId(`${prefix}-name-result`)).toHaveCount(0)
      await enabled(page, prefix)
      await submit(page, prefix).click()
      await expect(page.getByTestId("record-detail-title")).toHaveText(saved)
      expect(await page.evaluate((n) => window.__fdReference!.control.data().customers.find((c) => c.name === n)?.region, saved)).toBe("chubu")
    })
  }

  for (const locale of ["ja", "en"] as const) {
    test(`Record Create (${locale}): no field moves while the name is checked, at a duplicate, at a failed check, or when the result clears`, { tag: "@webkit" }, async ({ page, isMobile }) => {
      // デスクトップの project では 4 つの幅で確かめる（ローカルで 1 幅あたり約 5 秒）
      test.setTimeout(120_000)
      const prefix = "record-create"
      const copy = RESULTS[locale]
      // 幅：モバイルの project はその端末の幅。デスクトップの project では、タブレットと狭い画面の幅も確かめる
      const widths = isMobile ? [null] : [null, 768, 390, 320]
      for (const width of widths) {
        if (width) await page.setViewportSize({ width, height: 900 })
        // 幅ごとに読み込み直す（hash だけの移動では、参照用の backend の要求の記録とフォームの値が残る）
        await page.goto("about:blank")
        await open(page, locale === "en" ? "?locale=en#/pages-record-create" : "#/pages-record-create")
        await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
        const fields = page.locator(`#${prefix}-form [data-slot=field]`)
        const layout = () => fields.evaluateAll((els) => els.map((el) => {
          const r = el.getBoundingClientRect()
          return { y: Math.round(r.top + window.scrollY), height: Math.round(r.height) }
        }))
        const label = page.locator(`#${prefix}-form [data-slot=field-label]`).first()
        const at = `${page.viewportSize()!.width}px`
        /** ラベルの行の短い文が、折り返さず、省略されず、ラベルに重ならない */
        const expectShortStatusFits = async () => {
          const fit = await page.getByTestId(`${prefix}-name-result`).evaluate((el, labelEl) => {
            const s = el.getBoundingClientRect()
            const l = (labelEl as Element).getBoundingClientRect()
            return { height: s.height, labelHeight: l.height, truncated: el.scrollWidth > el.clientWidth, overlap: s.left < l.right }
          }, await label.elementHandle())
          expect(fit.truncated, `the short status is truncated at ${at}`).toBe(false)
          expect(fit.overlap, `the short status overlaps the label at ${at}`).toBe(false)
          expect(fit.height, `the short status wraps at ${at}`).toBeLessThanOrEqual(fit.labelHeight + 0.5)
        }
        const idle = await layout()
        expect(idle.length).toBeGreaterThanOrEqual(3)
        const expectUnchanged = async (state: string) => expect(await layout(), `a field moved at ${state} (${at})`).toEqual(idle)

        await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
        const duplicate = await existingName(page)
        await page.locator(`#${prefix}-name`).fill(duplicate)
        await page.locator(`#${prefix}-name`).blur()
        await checkStarted(page, duplicate)
        await expect(page.getByTestId(`${prefix}-name-checking`)).toHaveCount(1)
        await expect(page.getByTestId(`${prefix}-name-check-status`)).toHaveText(copy.checking)
        await frames(page, 2)
        await expectUnchanged("checking")
        expect(await releaseCheck(page)).toBe(1)
        await expectResultConveyed(page, prefix, locale, "duplicate")
        await frames(page, 2)
        await expectUnchanged("a duplicate")
        await expectShortStatusFits()

        await page.evaluate(() => window.__fdReference!.control.failNext("customers.check-name", "unavailable"))
        const failedName = `${duplicate} 確認の失敗`
        await page.locator(`#${prefix}-name`).fill(failedName)
        await page.locator(`#${prefix}-name`).blur()
        await checkStarted(page, failedName)
        expect(await releaseCheck(page)).toBe(1)
        await expectResultConveyed(page, prefix, locale, "failed")
        await frames(page, 2)
        await expectUnchanged("a failed check")
        await expectShortStatusFits()

        // 確かめ直すと、確認中を経て結果が消える（使える会社名）
        await page.getByTestId(`${prefix}-name-recheck`).click()
        await expect(page.getByTestId(`${prefix}-name-checking`)).toHaveCount(1)
        await frames(page, 2)
        await expectUnchanged("checking again")
        expect(await releaseCheck(page)).toBe(1)
        await expect(page.getByTestId(`${prefix}-name-result`)).toHaveCount(0)
        await expect(page.locator(`#${prefix}-name`)).not.toHaveAttribute("aria-invalid", "true")
        await frames(page, 2)
        await expectUnchanged("the cleared result")
        await page.evaluate(() => window.__fdReference!.control.unhold("customers.check-name"))
      }
    })
  }

  test("Record Create: with the keyboard, a duplicate result is announced while the list is open and focus is not moved", { tag: "@webkit" }, async ({ page }) => {
    const prefix = "record-create"
    await open(page, "#/pages-record-create")
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    const name = await existingName(page)
    await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
    await page.locator(`#${prefix}-name`).fill(name)
    await checkStarted(page, name)
    // キーボードの利用者：地域の欄へ移り、矢印のキーで一覧を開く
    await page.locator(`#${prefix}-region`).focus()
    await page.keyboard.press("ArrowDown")
    await expect(page.getByRole("listbox")).toBeVisible()
    const focused = () => page.evaluate(() => {
      const a = document.activeElement
      return a ? { inList: !!a.closest("[data-slot=select-content]"), role: a.getAttribute("role"), text: a.textContent?.trim() ?? "" } : null
    })
    const focusBefore = await focused()
    expect(focusBefore?.inList).toBe(true)
    expect(await releaseCheck(page)).toBe(1)
    // 読み上げの領域（role="status"）が全文を伝える。フォーカスは一覧の中から動かない
    await expect(page.getByRole("status").filter({ hasText: RESULTS.ja.duplicate.full })).toHaveCount(1)
    await expectResultConveyed(page, prefix, "ja", "duplicate")
    expect(await focused()).toEqual(focusBefore)
    await page.keyboard.press("Escape")
    await expect(page.locator(`#${prefix}-region`)).toBeFocused()
    await expectResultConveyed(page, prefix, "ja", "duplicate")
  })

  test("Record Create: a duplicate still blocks saving with the same notice, and the save attempt moves focus to the company name", { tag: "@webkit" }, async ({ page }) => {
    const prefix = "record-create"
    await open(page, "#/pages-record-create")
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    await chooseRegion(page, prefix, "中部")
    const name = await existingName(page)
    await page.locator(`#${prefix}-name`).fill(name)
    await page.locator(`#${prefix}-name`).blur()
    await expectResultConveyed(page, prefix, "ja", "duplicate")
    await disabled(page, prefix)
    const notice = await noticeText(page, prefix)
    expect(notice).toContain(RESULTS.ja.invalidNotice)
    // 保存の試み（フォームの送信。ボタンの無効化だけに頼らない）：登録しない。最初の問題の項目（会社名）へフォーカスを移す
    await page.evaluate((id) => (document.getElementById(id) as HTMLFormElement).requestSubmit(), `${prefix}-form`)
    await settle(page)
    expect(await requests(page, "customers.create")).toBe(0)
    await disabled(page, prefix)
    await expect(page.locator(`#${prefix}-name`)).toBeFocused()
    expect(await noticeText(page, prefix)).toBe(notice)
    await expectResultConveyed(page, prefix, "ja", "duplicate")
  })

  test("Record Create: the retry button shows its name in a Tooltip; when the focused button disappears, focus moves to the company name; a pointer press leaves focus where it was", { tag: "@webkit" }, async ({ page, isMobile }) => {
    const prefix = "record-create"
    await open(page, "#/pages-record-create")
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    const input = page.locator(`#${prefix}-name`)
    const region = page.locator(`#${prefix}-region`)
    const recheck = page.getByRole("button", { name: RESULTS.ja.recheck, exact: true })
    const failNext = () => page.evaluate(() => window.__fdReference!.control.failNext("customers.check-name", "unavailable"))
    /** 確かめ直しは、400ms の待ちの後に要求する。n 件目の結果が届き、確かめられなかった結果を示すまで待つ */
    const failedAgain = async (n: number) => {
      await expect.poll(() => settledChecks(page)).toBe(n)
      await expectResultConveyed(page, prefix, "ja", "failed")
    }
    await failNext()
    await input.fill("株式会社確かめ直しの操作")
    await input.blur()
    await failedAgain(1)
    // アイコンだけのボタンの名前を、ポインターを重ねると Tooltip で示す（Tooltip はタッチでは開かないため、デスクトップの project だけ）
    if (!isMobile) {
      await recheck.hover()
      await expect(page.locator("[data-slot=tooltip-content][data-open]")).toHaveText(RESULTS.ja.recheck)
    }
    // 1. キーボード（Enter）で押す：フォーカスのあるボタンが消え、会社名の入力欄へフォーカスを移す
    await failNext()
    await recheck.focus()
    await page.keyboard.press("Enter")
    await expect(recheck).toHaveCount(0)
    await expect(input).toBeFocused()
    await failedAgain(2)
    // 2. フォーカスのあるボタンを、ポインターの操作で押す（iOS の VoiceOver やスイッチコントロールの操作と同じ。click の detail は 1）：
    // 消えたボタンから <body> に落とさず、会社名の入力欄へフォーカスを移す
    await failNext()
    await recheck.focus()
    await expect(recheck).toBeFocused()
    await recheck.click()
    await expect(recheck).toHaveCount(0)
    await expect(input).toBeFocused()
    await failedAgain(3)
    // 3. ボタンにフォーカスがある間に、押さずにボタンが消える（会社名の値が変わり、確認をやり直す）：会社名の入力欄へフォーカスを移す
    await failNext()
    await recheck.focus()
    await setNameWithoutFocus(page, prefix, "株式会社確かめ直しの操作 2")
    await expect(recheck).toHaveCount(0)
    await expect(input).toBeFocused()
    await failedAgain(4)
    // 4. ほかの要素（地域）にフォーカスがある状態で、ポインターで押す：ボタンにフォーカスが移らないため、フォーカスは地域に残る
    // （タッチの端末で、会社名の入力欄のソフトウェアキーボードを開かない）。確認は成功し、結果が消える
    await region.focus()
    await recheck.click()
    await expect.poll(() => settledChecks(page)).toBe(5)
    await expect(input).not.toHaveAttribute("aria-invalid", "true")
    await expect(recheck).toHaveCount(0)
    await expect(page.getByTestId(`${prefix}-name-result`)).toHaveCount(0)
    await expect(region).toBeFocused()
    expect(await requests(page, "customers.check-name")).toBe(5)
  })

  // Item 43（残り 3）：確認中は入力欄の中の Loading だけで示し、保存のボタンの近くに「会社名を確認しています」の行を出さない。
  // 以前は、保存できない理由がボタンの上にある狭い配置（FormActions が 32rem 未満。393px）で、確認の結果が届いてその行が消えると、
  // 保存のボタンが 21px 上へ動いた。ボタン（48px）の下側の 21px を押していた場合は、離した位置がボタンの外になり、保存されなかった
  // （独立レビュー：ボタンの高さの 85% の位置を押して 6 回のうち 6 回）
  for (const surface of ["create", "edit"] as const) {
    test(`Record ${surface === "create" ? "Create" : "Edit"}: at a narrow width, Save pressed near its lower edge while the company-name check ends stays in place and saves`, { tag: "@webkit" }, async ({ page, isMobile }) => {
      if (!isMobile) await page.setViewportSize({ width: 393, height: 852 })
      const prefix = `record-${surface}`
      if (surface === "create") {
        await open(page, "#/pages-record-create")
        await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
        await chooseRegion(page, prefix, "中部")
      } else {
        await open(page, "#/pages-record-edit?route=data.edit&customerId=cus_0002")
        await expect(page.locator(`#${prefix}-name`)).not.toHaveValue("")
        await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
        const loaded = await page.locator(`#${prefix}-name`).inputValue()
        await expect.poll(() => page.evaluate((n) => window.__fdReference!.control.requests("customers.check-name").some((r) => r.key === n && r.settled), loaded)).toBe(true)
      }
      const name = `株式会社保存の位置${surface}`
      await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
      await page.locator(`#${prefix}-name`).fill(name)
      await checkStarted(page, name)
      await expect(page.getByTestId(`${prefix}-name-checking`)).toHaveCount(1)
      const save = page.getByTestId(`${prefix}-submit`)
      await save.scrollIntoViewIfNeeded()
      await frames(page, 2)
      // この幅（FormActions が 32rem 未満、操作ボタンを固定しない）では、理由はボタンの下に置く（Item 50。以前はボタンの上）
      await expect(page.locator("[data-slot=form-actions] [data-anchor]")).toHaveAttribute("data-anchor", "start")
      const before = (await save.boundingBox())!
      const x = before.x + before.width / 2
      const y = before.y + before.height * 0.85
      expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("[data-slot=button]")?.getAttribute("data-testid") ?? null, [x, y] as const)).toBe(`${prefix}-submit`)
      await page.mouse.move(x, y)
      await page.mouse.down()
      expect(await releaseCheck(page)).toBe(1)
      await expect(page.getByTestId(`${prefix}-name-checking`)).toHaveCount(0)
      await frames(page, 2)
      const during = (await save.boundingBox())!
      await page.mouse.up()
      expect(during.y, "Save moved when the check ended").toBeCloseTo(before.y, 0)
      await expect(page.getByTestId("record-detail-title")).toHaveText(name)
      await page.evaluate(() => window.__fdReference!.control.unhold("customers.check-name"))
    })
  }

  // Item 50（残り 2）：保存できない理由（FormActions の notice）は、保存のボタンを押している間に変わっても、ボタンを動かさない。
  // 以前は次のとおり動き、押した操作が失われた（独立レビューの Remaining case 2 と Item 50 の計測。押す位置はボタンの高さの 85%）。
  // - FormActions が 32rem 未満の幅（393px と 412px）：理由がボタンの上にあり、重複の結果で 69px、確かめられなかった結果で 69〜90px、
  //   ボタンが下へ動いた。離した位置がボタンの外になり、click は form に届いた。
  // - 1280px：理由が 2 行になると、行の中で上下の中央にそろえていたボタンが 10.5px 動いた。操作ボタンが画面の下端に固定されている
  //   場合は、ボタンの下側を押した click が form に届いた（WebKit の Record Edit）。
  // 理由の置き場所は、理由の高さが変わる時点で、ボタンが動かないほうを選ぶ（form-layout.md）。押している間のボタンの位置と、click の
  // 届いた先を確かめる
  type SavePlacement = "project" | "narrow" | "row" | "row-pinned"
  /** 操作ボタンの行が、画面（スクロールの領域）の下端に固定されているか（sticky で、本来の位置から動いている） */
  const barPinned = (page: Page) =>
    page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>("[data-slot=form-actions]")!
      const shown = bar.getBoundingClientRect().top
      const previous = bar.style.position
      bar.style.position = "static"
      const natural = bar.getBoundingClientRect().top
      bar.style.position = previous
      return Math.abs(natural - shown) > 0.5
    })
  /** 操作ボタンの行を含むスクロールの領域を、先頭か末尾までスクロールする */
  const scrollFormTo = (page: Page, where: "top" | "end") =>
    page.evaluate((w) => {
      const bar = document.querySelector<HTMLElement>("[data-slot=form-actions]")!
      let container: Element = document.scrollingElement!
      for (let el = bar.parentElement; el; el = el.parentElement) {
        const o = getComputedStyle(el).overflowY
        if (o === "auto" || o === "scroll") {
          container = el
          break
        }
      }
      container.scrollTop = w === "top" ? 0 : container.scrollHeight
    }, where)
  /** click の届いた先（最も近い data-testid）を記録する */
  const recordClicks = (page: Page) =>
    page.evaluate(() => {
      const w = window as unknown as { __clicks: string[] }
      w.__clicks = []
      document.addEventListener("click", (e) => {
        const target = e.target as Element | null
        w.__clicks.push(target?.closest("[data-testid]")?.getAttribute("data-testid") ?? target?.tagName.toLowerCase() ?? "none")
      }, true)
    })
  const recordedClicks = (page: Page) => page.evaluate(() => (window as unknown as { __clicks: string[] }).__clicks)
  const testIdAt = (page: Page, x: number, y: number) =>
    page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("[data-testid]")?.getAttribute("data-testid") ?? null, [x, y] as const)
  for (const surface of ["create", "edit"] as const) {
    for (const result of ["duplicate", "failed"] as const) {
      test(`Record ${surface === "create" ? "Create" : "Edit"}: a ${result} result that arrives while Save is pressed near its lower edge does not move Save; the click reaches Save`, { tag: "@webkit" }, async ({ page, isMobile }) => {
        test.setTimeout(90_000)
        const prefix = `record-${surface}`
        // 端末の幅（mobile、webkit-mobile）。desktop と webkit では、32rem 未満の幅と、行の配置（固定していない、固定している）
        const placements: SavePlacement[] = isMobile ? ["project"] : ["narrow", "row", "row-pinned"]
        for (const placement of placements) {
          if (placement === "narrow") await page.setViewportSize({ width: 393, height: 852 })
          if (placement === "row") await page.setViewportSize({ width: 1280, height: 900 })
          // 高さを低くし、フォームの先頭を表示して、操作ボタンを画面の下端に固定する
          if (placement === "row-pinned") await page.setViewportSize({ width: 1280, height: 600 })
          await page.goto("about:blank")
          if (surface === "create") {
            await open(page, "#/pages-record-create")
            await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
            await chooseRegion(page, prefix, "中部")
          } else {
            await open(page, "#/pages-record-edit?route=data.edit&customerId=cus_0002")
            await expect(page.locator(`#${prefix}-name`)).not.toHaveValue("")
            await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
            const loaded = await page.locator(`#${prefix}-name`).inputValue()
            await expect.poll(() => page.evaluate((n) => window.__fdReference!.control.requests("customers.check-name").some((r) => r.key === n && r.settled), loaded)).toBe(true)
          }
          const name = result === "duplicate" ? await existingName(page) : `株式会社保存の位置の${placement}`
          if (result === "failed") await page.evaluate(() => window.__fdReference!.control.failNext("customers.check-name", "unavailable"))
          await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
          await page.locator(`#${prefix}-name`).fill(name)
          await checkStarted(page, name)
          const save = submit(page, prefix)
          if (placement === "row-pinned") await scrollFormTo(page, "top")
          else if (placement === "row") await scrollFormTo(page, "end")
          else await save.scrollIntoViewIfNeeded()
          await frames(page, 2)
          expect(await barPinned(page), `the action bar is ${placement === "row-pinned" ? "" : "not "}pinned to the bottom (${placement})`).toBe(placement === "row-pinned")
          await recordClicks(page)
          const before = (await save.boundingBox())!
          const x = before.x + before.width / 2
          const y = before.y + before.height * 0.85
          expect(await testIdAt(page, x, y)).toBe(`${prefix}-submit`)
          await page.mouse.move(x, y)
          await page.mouse.down()
          expect(await releaseCheck(page)).toBe(1)
          // 理由が、確認中（読み上げだけ）から、結果に応じた文（画面に見える。会社名の項目を挙げる）へ変わる
          await expect(page.locator(`#${prefix}-notice`)).toContainText(result === "duplicate" ? "会社名（" : "確かめられませんでした")
          await frames(page, 2)
          const during = (await save.boundingBox())!
          const under = await testIdAt(page, x, y)
          await page.mouse.up()
          await settle(page)
          expect(during.y, `Save moved when the ${result} result arrived (${placement})`).toBeCloseTo(before.y, 0)
          expect(under, `the point pressed is no longer on Save (${placement})`).toBe(`${prefix}-submit`)
          expect(await recordedClicks(page), `the click did not reach Save (${placement})`).toEqual([`${prefix}-submit`])
          // 保存できない状態は変わらない（Focusable Disabled のボタン。押しても保存の要求を送らない）
          await disabled(page, prefix)
          expect(await requests(page, surface === "create" ? "customers.create" : "customers.update")).toBe(0)
          await page.evaluate(() => window.__fdReference!.control.unhold("customers.check-name"))
        }
      })
    }
  }

  /** 会社名に値を直接入れる（入力欄へフォーカスを移さず、スクロールもしない） */
  const setNameDirectly = (page: Page, prefix: string, name: string) =>
    page.locator(`#${prefix}-name`).evaluate((el: HTMLInputElement, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value)
      el.dispatchEvent(new Event("input", { bubbles: true }))
    }, name)
  /**
   * 会社名の欄を scroll anchoring の対象から外す（overflow-anchor: none）。スクロールする前に呼ぶ：WebKit は overflow-anchor を anchor を
   * 選ぶときにだけ読み、選んだ anchor をスクロールの位置が変わるまで保つ。外した後にスクロールしたこと（scroll の event）を記録し、
   * pressSaveWhileTheNoticeChanges（shorter）が確かめる
   */
  const excludeNameFromScrollAnchoring = (page: Page, prefix: string) =>
    page.locator(`#${prefix}-name`).evaluate((el) => {
      el.closest<HTMLElement>("[data-slot=field]")!.style.setProperty("overflow-anchor", "none")
      const w = window as unknown as { __fdScrolledAfterNameExclusion?: boolean }
      w.__fdScrolledAfterNameExclusion = false
      window.addEventListener("scroll", () => (w.__fdScrolledAfterNameExclusion = true), { capture: true, passive: true })
    })
  /**
   * 保存のボタンを高さの 85% の位置で押している間に、理由の文の高さが変わる。
   * - shorter：未入力だった会社名に値が入り、確認中になる。理由は読み上げだけになり、画面の文（「あと 1 項目を入力すると登録できます」と
   *   項目へ移動するボタン）がなくなる。押している間に入力欄の値を変えるため（利用者は、保存のボタンを押している間に入力欄の値を
   *   変えられない）、呼ぶ側が、スクロールする前に excludeNameFromScrollAnchoring で会社名の欄を scroll anchoring の対象から外す。
   *   外さなかった版と、スクロールの後で外した版（5c3d39e）では、CI の WebKit（Linux、webkit-mobile、393×659）で、画面の上端で一部
   *   だけが見えている会社名の欄に値が入った後の描画で、スクロールの位置が 1px 戻り（213 から 212）、保存のボタンが 1px 下へ動いた
   *   （5 回中 5 回）。html に overflow-anchor: none を置くと 0px。スクロールの前に会社名の欄（またはすべての欄）を外すと 0px。理由の
   *   領域、理由の要素、操作の領域を外しても 1px。WebKit は、anchor がないときに選び、スクロールの位置が変わるまで保つ。
   *   overflow-anchor は選ぶときにだけ読む（ScrollAnchoringController.cpp）。スクロールの後の描画で会社名の欄の中が anchor に選ばれ、
   *   後から外しても残った。script から見える要素と文字列の位置は、どれも変わっていない（理由の要素の高さだけが変わった）ため、
   *   anchor は入力欄の中の、script から見えない部分と推測（branch diag/pr93-webkit-scroll、run 50059944675 と 50070574071）
   * - taller：呼ぶ側が、押す前に会社名を入れ、失敗させる確認を止めておく（地域は未入力。理由は「あと 1 項目」）。押している間に確認が
   *   失敗し、理由は「未入力の項目が 1 つあります。会社名を確かめられませんでした」と 2 つの項目へ移動するボタンに変わる。押している間に
   *   入力欄の値を変えない：値を変えた版では、Chromium（desktop、mobile）だけで、値を入れたフレームにスクロールの位置が 3px 戻り、
   *   保存のボタンを含むフォームの全体が下へ動いた（すべての要素を overflow-anchor: none にすると 0px。Chromium の scroll anchoring。
   *   会社名の入力欄は、このとき画面の上端で一部だけが見えている）
   * 押している間に保存のボタンが動かないこと、離した位置がボタンの上にあり、click がボタンに届くことを確かめる
   */
  const pressSaveWhileTheNoticeChanges = async (page: Page, prefix: string, change: "shorter" | "taller", at: string) => {
    const notice = page.locator(`#${prefix}-notice`)
    await expect(notice).toContainText("あと 1 項目")
    const save = submit(page, prefix)
    await recordClicks(page)
    const before = (await save.boundingBox())!
    const x = before.x + before.width / 2
    const y = before.y + before.height * 0.85
    expect(await testIdAt(page, x, y)).toBe(`${prefix}-submit`)
    if (change === "shorter") {
      const exclusion = await page.locator(`#${prefix}-name`).evaluate((el) => ({
        overflowAnchor: getComputedStyle(el.closest("[data-slot=field]")!).overflowAnchor,
        scrolledAfter: (window as unknown as { __fdScrolledAfterNameExclusion?: boolean }).__fdScrolledAfterNameExclusion ?? null,
      }))
      expect(exclusion, "the company-name field is excluded from scroll anchoring before the page is scrolled (excludeNameFromScrollAnchoring)").toEqual({
        overflowAnchor: "none",
        scrolledAfter: true,
      })
      await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
    }
    await page.mouse.move(x, y)
    await page.mouse.down()
    if (change === "shorter") {
      await setNameDirectly(page, prefix, "株式会社理由の高さの変化shorter")
      await expect(notice).not.toContainText("あと 1 項目")
    } else {
      expect(await releaseCheck(page)).toBe(1)
      await expect(notice).toContainText("会社名を確かめられませんでした")
    }
    await frames(page, 2)
    const during = (await save.boundingBox())!
    const under = await testIdAt(page, x, y)
    await page.mouse.up()
    await settle(page)
    expect(during.y, `Save moved when the notice changed (${at})`).toBeCloseTo(before.y, 0)
    expect(under, `the point pressed is no longer on Save (${at})`).toBe(`${prefix}-submit`)
    expect(await recordedClicks(page), `the click did not reach Save (${at})`).toEqual([`${prefix}-submit`])
    await page.evaluate(() => window.__fdReference!.control.unhold("customers.check-name"))
  }
  /** 地域の一覧が閉じ、ページのスクロールの固定（Base UI の data-base-ui-scroll-locked）が解けるまで待つ（この後でページをスクロールする） */
  const regionListClosed = async (page: Page) => {
    await expect(page.getByRole("listbox")).toHaveCount(0)
    await expect(page.locator("html")).not.toHaveAttribute("data-base-ui-scroll-locked")
  }
  /** スクロールの領域の、残りのスクロールの量（px） */
  const scrollRemaining = (page: Page) =>
    page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>("[data-slot=form-actions]")!
      let container = document.scrollingElement as HTMLElement
      for (let el = bar.parentElement; el; el = el.parentElement) {
        const o = getComputedStyle(el).overflowY
        if (o === "auto" || o === "scroll") {
          container = el
          break
        }
      }
      return container.scrollHeight - container.clientHeight - container.scrollTop
    })

  // Item 50（PR #93 のレビュー）：理由の置き方は、貼り付き方が変わったとき（スクロール）にも、ボタンを押していない間に合わせ直す。
  // 以前は文の高さが変わったときだけ決め直したため、貼り付いた状態で理由をボタンの上に置いた後、フォームの末尾までスクロールしてから
  // 理由の高さが変わると、保存のボタンが動いた。640px 以上の画面（操作ボタンを固定する）で、FormActions を 32rem より狭くする（Sheet
  // などの狭い領域。361px は 393px の画面の領域の幅）。理由は、押している間に高くなる（低くなる変化は、押している間は理由の領域を
  // 低くしないため、置き方に関係なくボタンは動かない。下のテスト）。フォームの後ろに内容を置き、スクロールの範囲の末尾から離れた位置で測る
  test("Record Create: after the pinned action bar is scrolled to its place at the end of the form, a notice change while Save is pressed does not move Save", { tag: "@webkit" }, async ({ page }) => {
    const prefix = "record-create"
    await page.setViewportSize({ width: 1280, height: 600 })
    await page.goto("about:blank")
    await open(page, "#/pages-record-create")
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    // 会社名を入れ、失敗させる確認を止めておく（押している間に結果を返す）。地域は未入力のままにする
    const name = "株式会社理由の高さの変化"
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.check-name", "unavailable"))
    await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
    await setNameDirectly(page, prefix, name)
    await checkStarted(page, name)
    await page.evaluate(() => {
      document.querySelector<HTMLElement>("[data-slot=form-actions]")!.style.width = "361px"
      const after = document.createElement("div")
      after.style.height = "800px"
      document.querySelector("#record-create-form")!.after(after)
    })
    await scrollFormTo(page, "top")
    await frames(page, 2)
    expect(await barPinned(page), "the action bar is pinned to the bottom").toBe(true)
    // 未入力の地域を挙げる理由（項目へ移動するボタンを含む）が、ボタンの上にある
    await expect(page.locator(`#${prefix}-notice`)).toContainText("あと 1 項目")
    await expect(page.locator("[data-slot=form-actions] [data-anchor]")).toHaveAttribute("data-anchor", "end")
    // 操作ボタンの行の本来の位置（固定しない場合）の下端が、画面の下端の 100px 上に来るまでスクロールする
    await page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>("[data-slot=form-actions]")!
      let container = document.scrollingElement as HTMLElement
      for (let el = bar.parentElement; el; el = el.parentElement) {
        const o = getComputedStyle(el).overflowY
        if (o === "auto" || o === "scroll") {
          container = el
          break
        }
      }
      const previous = bar.style.position
      bar.style.position = "static"
      const natural = bar.getBoundingClientRect().bottom
      bar.style.position = previous
      const viewBottom =
        container === document.scrollingElement ? document.documentElement.clientHeight : container.getBoundingClientRect().top + container.clientTop + container.clientHeight
      container.scrollTop += natural - (viewBottom - 100)
    })
    await frames(page, 2)
    expect(await barPinned(page), "the action bar is at its place at the end of the form").toBe(false)
    expect(await scrollRemaining(page), "the scroll position is far from the end of the scroll range").toBeGreaterThan(400)
    await pressSaveWhileTheNoticeChanges(page, prefix, "taller", "sticky, narrow")
  })

  // Item 50（PR #93 の検品）：スクロールの範囲の末尾まで見ている間に理由の領域が低くなると、ブラウザがスクロールの位置を範囲に合わせて
  // 戻し、領域より上のすべてが下へ動く。理由をボタンの下に置く配置では、保存のボタンが下へ動いた（PR #93 の最初の版の 393px と 412px。
  // 理由をボタンの上に置いていた main では、ボタンの上の文が低くなる分と戻る分が打ち消し合い、動かなかった）。押している間は、理由の
  // 領域を低くしない
  for (const placement of ["narrow", "sticky-narrow"] as const) {
    test(`Record Create: at the end of the scroll range, a notice that gets shorter while Save is pressed does not move Save (${placement})`, { tag: "@webkit" }, async ({ page, isMobile }) => {
      const prefix = "record-create"
      // narrow：端末の幅（mobile、webkit-mobile）か 393px（操作ボタンを固定しない）。sticky-narrow：1280×600 で、FormActions を 400px にする
      if (placement === "sticky-narrow") await page.setViewportSize({ width: 1280, height: 600 })
      else if (!isMobile) await page.setViewportSize({ width: 393, height: 852 })
      await page.goto("about:blank")
      await open(page, "#/pages-record-create")
      await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
      await chooseRegion(page, prefix, "中部")
      await regionListClosed(page)
      if (placement === "sticky-narrow") {
        await page.evaluate(() => {
          document.querySelector<HTMLElement>("[data-slot=form-actions]")!.style.width = "400px"
        })
      }
      await excludeNameFromScrollAnchoring(page, prefix)
      await scrollFormTo(page, "end")
      await frames(page, 2)
      expect(await barPinned(page), "the action bar is at its place at the end of the form").toBe(false)
      expect(await scrollRemaining(page), "the page is scrolled to the end of the scroll range").toBeLessThan(1)
      await pressSaveWhileTheNoticeChanges(page, prefix, "shorter", placement)
    })
  }

  // Item 50（PR #93 の独立レビュー L3、PR #115 の独立レビュー）：押している間に理由の領域を低くしない保持（inline の最小の高さ）は、
  // 押す前に領域の自身の高さで書いておき（押している間は書かない）、押した操作が終われば、押している間に文が短くなっていても、領域の
  // 自身の高さに合わせ直す（以前の高さの空きを残さない）。副ボタン（右ボタン）の押下は、押した操作として扱わない（文が短くなれば、すぐに
  // 合わせる）。PR #93 の以前の版は副ボタンでも保持を始め、pointerup が届かない場合（コンテキストメニュー）は、次の pointerup か
  // ウィンドウの blur まで、以前の理由の高さの空きが残った（合成の pointerdown で 1 秒後も 69px）。どのボタンも押していないポインターの
  // 移動、コンテキストメニュー、pointercancel、押している間にフォームが外れた（unmount）場合も、押した操作を終える。
  // 文の高さは、理由の領域に置いた 40px の要素で変える（FormActions は、描画されない文の変化も MutationObserver で受ける）
  test("Record Create: the notice height hold equals the area's own height outside a press, holds during a primary press, and leaves no space after each way a press ends", { tag: "@webkit" }, async ({ page }) => {
    const prefix = "record-create"
    await page.goto("about:blank")
    await open(page, "#/pages-record-create")
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    await expect(page.locator(`#${prefix}-notice`)).toContainText("あと")
    const slot = page.locator("[data-slot=form-actions-notice]")
    // inline の最小の高さと、領域の自身の高さ（inline の値を外して読み、戻す）
    const hold = () =>
      slot.evaluate((el: HTMLElement) => {
        const inline = el.style.minHeight
        el.style.minHeight = ""
        const own = el.getBoundingClientRect().height
        const floor = parseFloat(getComputedStyle(el).minHeight) || 0
        el.style.minHeight = inline
        return { inline, own: Math.round(own * 10) / 10, floor, height: Math.round(el.getBoundingClientRect().height * 10) / 10 }
      })
    // 領域の自身の高さに合っている：CSS の最小の高さより高ければ、その高さ。最小の高さにあれば、inline の値はない
    const fits = (h: { inline: string; own: number; floor: number }) => (h.own > h.floor + 0.5 ? Math.abs(parseFloat(h.inline) - h.own) < 0.5 : h.inline === "")
    const fitted = async () => {
      const h = await hold()
      return fits(h) ? "fits" : `inline ${h.inline || "none"}, own ${h.own}px`
    }
    const addBlock = () =>
      slot.evaluate((el: HTMLElement) => {
        const block = document.createElement("div")
        block.dataset.testBlock = ""
        block.style.height = "40px"
        el.appendChild(block)
      })
    const removeBlock = () => slot.evaluate((el: HTMLElement) => el.querySelector("[data-test-block]")?.remove())
    expect(await fitted(), "the hold does not equal the area's own height before any press").toBe("fits")
    await addBlock()
    await expect.poll(fitted, { message: "the hold did not follow a taller notice outside a press" }).toBe("fits")
    const save = submit(page, prefix)
    await save.scrollIntoViewIfNeeded()
    const box = (await save.boundingBox())!
    // 副ボタン：押した操作として扱わない。押している間に文が短くなれば、すぐに合わせる
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down({ button: "right" })
    await removeBlock()
    await frames(page, 2)
    expect(await fitted(), "the hold was kept during a secondary-button press").toBe("fits")
    await page.mouse.up({ button: "right" })
    const primaryDown = () => save.dispatchEvent("pointerdown", { button: 0, buttons: 1, pointerType: "mouse", isPrimary: true, bubbles: true })
    // 主ボタンの押下：押している間に文が短くなっても、領域は低くならず、style も書かない。終わった後に、領域の自身の高さに合わせる
    const pressAndShorten = async (path: string) => {
      await addBlock()
      await expect.poll(fitted, { message: `${path}: the hold did not follow a taller notice before the press` }).toBe("fits")
      const before = await hold()
      await primaryDown()
      await removeBlock()
      await frames(page, 2)
      const during = await hold()
      expect(during.inline, `${path}: the style changed during the press`).toBe(before.inline)
      expect(during.height, `${path}: the notice area got lower during the press`).toBeCloseTo(before.height, 0)
      expect(during.own, `${path}: the notice did not get shorter during the press`).toBeLessThan(before.own - 20)
    }
    // pointerup が届かなくても、どのボタンも押していないポインターの移動で終える
    await pressAndShorten("pointer move")
    await page.mouse.move(box.x + box.width / 2 + 4, box.y + box.height / 2)
    await expect.poll(fitted, { message: "space was left after a pointer move with no button pressed" }).toBe("fits")
    // コンテキストメニュー（macOS の control キーと主ボタン）：pointerup が届かなくても終える
    await pressAndShorten("context menu")
    await save.dispatchEvent("contextmenu", { button: 0, bubbles: true })
    await expect.poll(fitted, { message: "space was left after a context menu" }).toBe("fits")
    // pointercancel
    await pressAndShorten("pointercancel")
    await save.dispatchEvent("pointercancel", { pointerType: "mouse", isPrimary: true, bubbles: true })
    await expect.poll(fitted, { message: "space was left after pointercancel" }).toBe("fits")
    // 押している間にフォームが外れた（unmount）：外れた領域の inline の値も外す
    await pressAndShorten("unmount")
    const detached = await slot.elementHandle()
    await page.evaluate(() => (location.hash = "#/pages-data-list"))
    await expect(slot).toHaveCount(0)
    expect(await detached!.evaluate((el: HTMLElement) => el.style.minHeight), "the hold stayed on the unmounted notice area").toBe("")
  })

  /**
   * ResizeObserver の通知を、window.__fdResizeObserverDelay ms 後のタスクで渡す（0 の間はそのまま渡す）。幅を変えた後の描画の更新
   * （ResizeObserver の通知）が、テストの次の読み取りより後になった CI の順序を、どの環境でも作る（main 4f67be0c、pages-webkit）
   */
  const delayResizeObserver = (page: Page) =>
    page.addInitScript(() => {
      const Native = window.ResizeObserver
      const w = window as unknown as { __fdResizeObserverDelay: number }
      w.__fdResizeObserverDelay = 0
      window.ResizeObserver = class extends Native {
        constructor(callback: ResizeObserverCallback) {
          super((entries, observer) => {
            const delay = w.__fdResizeObserverDelay
            if (delay > 0) setTimeout(() => callback(entries, observer), delay)
            else callback(entries, observer)
          })
        }
      }
    })

  // PR #115 の独立レビュー：幅が変わって文の行の数が変わった後も、保持は領域の自身の高さに合う（大きさの変化の通知の中では書かず、
  // 次の描画の前に合わせ直す）。理由の領域に文を置き、狭くすると文の行が増え、広くすると減る（Record Create の理由の文は、1280px
  // と 240px で同じ 69px だった）。
  // 横に並べる配置と縦に積む配置の間の変化は、置き方が変わって FormActions が描き直され、描画の後の確認でも合わせ直す。そのため、縦に
  // 積む配置のまま幅だけを変える（360px と 240px）場合も確かめる。この場合は置き方が変わらず描き直されないため、合わせ直すのは
  // ResizeObserver の後の次の描画の前だけ（PR #115 の差分のレビュー L1。それを外した変異では、以前のこのテストは 8 回とも通った）
  async function widthChangeKeepsHold(page: Page, { text, resizeObserverDelay = 0 }: { text: string; resizeObserverDelay?: number }) {
    const prefix = "record-create"
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto("about:blank")
    await open(page, "#/pages-record-create")
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    await expect(page.locator(`#${prefix}-notice`)).toContainText("あと")
    const slot = page.locator("[data-slot=form-actions-notice]")
    const bar = page.locator("[data-slot=form-actions]")
    const state = () =>
      slot.evaluate((el: HTMLElement) => {
        const inline = el.style.minHeight
        el.style.minHeight = ""
        const own = el.getBoundingClientRect().height
        const floor = parseFloat(getComputedStyle(el).minHeight) || 0
        el.style.minHeight = inline
        const fits = own > floor + 0.5 ? Math.abs(parseFloat(inline) - own) < 0.5 : inline === ""
        return fits ? "fits" : `inline ${inline || "none"}, own ${Math.round(own * 10) / 10}px`
      })
    const ownHeight = () => slot.evaluate((el: HTMLElement) => el.getBoundingClientRect().height)
    // 置き方：揃える端（data-anchor）と、文がボタンより前か。stacked は CSS（@lg/form-actions）が縦に積む並び
    const arrangement = () =>
      bar.locator("[data-anchor]").evaluate((el) => ({
        anchor: el.getAttribute("data-anchor"),
        noticeFirst: el.firstElementChild?.getAttribute("data-slot") === "form-actions-notice",
        stacked: getComputedStyle(el).flexDirection === "column",
      }))
    // FormActions が今の幅と文を処理し終えるまで待つ（w を渡すと、先に幅を変える）。FormActions は大きさの変化を ResizeObserver の
    // 通知の中で確かめ（置き方を変えると React が描き直す）、保持は次の描画の前に合わせ直す。ここで作る ResizeObserver は FormActions
    // のものより後に作るため、同じ通知の中で後に呼ばれる。その後の 2 回の描画と 1 つのタスクで、合わせ直しと、置き方の変更の描画が終わる。
    // 以前は幅を変えた後、保持が合う（state）までだけ待った。CI の Linux の文字では、理由の領域の高さが横に並べる配置と 360px で
    // 同じ（189px）ため、すぐに合い、FormActions が 360px を処理する前に置き方を読んだ。横に並べる配置の置き方（文が先、上端）を
    // 360px の置き方として記録し、FormActions は 240px で初めて縦に積む配置への変化を処理して、画面の下に貼り付いているため下端に
    // 揃えた（end）。置き方が違うとして失敗した（main 4f67be0c、pages-webkit の webkit-mobile）
    const handled = (w?: string) =>
      bar.evaluate(
        (el: HTMLElement, v) =>
          new Promise<void>((resolve) => {
            if (v !== undefined) el.style.width = v
            const observer = new ResizeObserver(() => {
              observer.disconnect()
              requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)))
            })
            observer.observe(el)
          }),
        w
      )
    const width = (w: string) => handled(w)
    await slot.evaluate((el: HTMLElement, t) => {
      const long = document.createElement("p")
      long.dataset.testBlock = ""
      long.textContent = t
      el.appendChild(long)
    }, text)
    await expect.poll(state).toBe("fits")
    // 文を加えた後の処理（ResizeObserver の通知と、それが求めた次の描画の前の合わせ直し）を残さない。残ると、合わせ直しが次の幅の
    // 変化の後に動き、その幅を処理する（再現のテストで、通知を遅らせても置き方が先に変わった）
    await handled()
    const wide = await ownHeight()
    if (resizeObserverDelay > 0) await page.evaluate((d) => ((window as unknown as { __fdResizeObserverDelay: number }).__fdResizeObserverDelay = d), resizeObserverDelay)
    // 縦に積む配置へ（置き方が変わる）
    await width("360px")
    await expect.poll(state, { message: "the hold does not equal the area's own height after the bar became stacked" }).toBe("fits")
    const stacked = await ownHeight()
    const stackedArrangement = await arrangement()
    // 縦に積む配置の置き方（縦に積む配置で文がボタンより前なのは、下端に揃える場合だけ。useNoticeArrangement）
    expect(stackedArrangement.stacked, "the bar is not stacked at 360px").toBe(true)
    expect(stackedArrangement.noticeFirst, "the bar is stacked at 360px, but the notice and the buttons keep the side-by-side order").toBe(stackedArrangement.anchor === "end")
    // 縦に積む配置のまま狭くする（置き方は変わらない）
    await width("240px")
    await expect.poll(state, { message: "the hold does not equal the area's own height after the stacked bar got narrower" }).toBe("fits")
    expect(await arrangement(), "the arrangement changed between 360 and 240 px (the test needs the same arrangement)").toEqual(stackedArrangement)
    const narrow = await ownHeight()
    expect(narrow, "the notice did not get taller in the narrower bar").toBeGreaterThan(stacked + 10)
    // 縦に積む配置のまま広くする
    await width("360px")
    await expect.poll(state, { message: "space was left after the stacked bar got wider" }).toBe("fits")
    expect(await arrangement(), "the arrangement changed between 240 and 360 px (the test needs the same arrangement)").toEqual(stackedArrangement)
    expect(await ownHeight()).toBeCloseTo(stacked, 0)
    // 元の幅（横に並べる配置）へ
    await width("")
    await expect.poll(state, { message: "space was left after the bar got wider" }).toBe("fits")
    expect(await ownHeight()).toBeCloseTo(wide, 0)
    return { wide, stacked, narrow }
  }

  test("Record Create: after a width change, the notice height hold equals the area's own height", { tag: "@webkit" }, async ({ page }) => {
    await widthChangeKeepsHold(page, { text: "幅が変わると行の数が変わる、確かめるための長い文です。".repeat(4) })
  })

  // main 4f67be0c の pages-webkit（webkit-mobile）の失敗の再現：FormActions が幅の変化を処理する（ResizeObserver の通知）のが、
  // テストの次の読み取りより後になる順序を、通知を 500ms 遅らせて作る。文は、横に並べる配置と 360px で同じ 1 行（CI の Linux の文字で
  // 長い文が同じ 5 行だった状態。保持はすぐに合う）、240px で 2 行になる長さにする。幅を変えた後に FormActions の処理を待たない
  // 以前のテストは、360px の置き方として横に並べる配置の置き方を読み、失敗する
  test("Record Create: the width test reads the arrangement after FormActions has handled each width change, also when ResizeObserver notifications come late (main 4f67be0c pages-webkit)", { tag: "@webkit" }, async ({ page }) => {
    await delayResizeObserver(page)
    const { wide, stacked } = await widthChangeKeepsHold(page, { text: "行の数が変わる、確かめるための文です。", resizeObserverDelay: 500 })
    expect(stacked, "the scenario needs the same notice height at the full width and at 360px").toBeCloseTo(wide, 0)
  })

  // Item 50（PR #93 のレビュー）：横に並べるか縦に積むかは、CSS（@lg/form-actions の Container Query）が決めた並びで判断する。以前は
  // clientWidth（整数に丸めた幅）で判断し、511.6px の領域では、CSS は縦に積み、置き方は横に並べる配置として決めたため、理由がボタンの
  // 上に入り、保存のボタンが動いた
  test("Record Create: at a FormActions width just below 32rem (511.6px), a duplicate result while Save is pressed does not move Save", { tag: "@webkit" }, async ({ page }) => {
    const prefix = "record-create"
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto("about:blank")
    await open(page, "#/pages-record-create")
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    await chooseRegion(page, prefix, "中部")
    const name = await existingName(page)
    await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
    await page.locator(`#${prefix}-name`).fill(name)
    await checkStarted(page, name)
    const bar = page.locator("[data-slot=form-actions]")
    await bar.evaluate((el: HTMLElement) => {
      el.style.width = "511.6px"
    })
    await scrollFormTo(page, "end")
    await frames(page, 2)
    expect(await barPinned(page), "the action bar is not pinned").toBe(false)
    expect(await page.locator("[data-slot=form-actions-buttons]").evaluate((el) => getComputedStyle(el.parentElement!).flexDirection), "CSS stacks the notice and the buttons").toBe("column")
    const save = submit(page, prefix)
    await recordClicks(page)
    const before = (await save.boundingBox())!
    const x = before.x + before.width / 2
    const y = before.y + before.height * 0.85
    expect(await testIdAt(page, x, y)).toBe(`${prefix}-submit`)
    await page.mouse.move(x, y)
    await page.mouse.down()
    expect(await releaseCheck(page)).toBe(1)
    await expect(page.locator(`#${prefix}-notice`)).toContainText("会社名（")
    await frames(page, 2)
    const during = (await save.boundingBox())!
    const under = await testIdAt(page, x, y)
    await page.mouse.up()
    await settle(page)
    expect(during.y, "Save moved when the duplicate result arrived").toBeCloseTo(before.y, 0)
    expect(under, "the point pressed is no longer on Save").toBe(`${prefix}-submit`)
    expect(await recordedClicks(page), "the click did not reach Save").toEqual([`${prefix}-submit`])
    await page.evaluate(() => window.__fdReference!.control.unhold("customers.check-name"))
  })

  // Item 50（PR #93 の独立レビュー M2）：640px 以上の画面で FormActions を 32rem より狭くし（縦に積む配置で、画面の下に固定する
  // 操作ボタン）、ページをスクロールの範囲の末尾まで動かす（操作ボタンはフォームの末尾の位置にあり、貼り付いていない）。理由が、読み上げ
  // だけ（確認中。理由の領域の高さは 0）から画面に見える文（重複）に変わる間、保存のボタンを押している。以前は Chromium だけで、
  // スクロールの位置が文とボタンの間（0.75rem）と同じ量だけ進み（230 から 242）、保存のボタンが 12px（ルートの文字の大きさが 20px
  // では 15px）上へ動いて、click がフォームに届いた（独立レビューの D3、8 回のうち 8 回。WebKit は 0px）。タッチ操作の project
  // （mobile、webkit-mobile）では、文字の入力欄にフォーカスがある間は固定を解除する（static）。貼り付いていない点は同じ
  for (const surface of ["create", "edit"] as const) {
    for (const root of [16, 20]) {
      test(`Record ${surface === "create" ? "Create" : "Edit"}: a sticky stacked action bar scrolled to the end keeps Save in place when the notice becomes visible while Save is pressed (root ${root}px)`, { tag: "@webkit" }, async ({ page, isMobile }) => {
        const prefix = `record-${surface}`
        if (root !== 16) {
          await page.addInitScript((size) => {
            const sheet = new CSSStyleSheet()
            sheet.replaceSync(`html { font-size: ${size}px !important }`)
            document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
          }, root)
        }
        await page.setViewportSize({ width: 1280, height: 600 })
        await page.goto("about:blank")
        if (surface === "create") {
          await open(page, "#/pages-record-create")
          await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
          await chooseRegion(page, prefix, "中部")
          await regionListClosed(page)
        } else {
          await open(page, "#/pages-record-edit?route=data.edit&customerId=cus_0002")
          await expect(page.locator(`#${prefix}-name`)).not.toHaveValue("")
          await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
          const loaded = await page.locator(`#${prefix}-name`).inputValue()
          await expect.poll(() => page.evaluate((n) => window.__fdReference!.control.requests("customers.check-name").some((r) => r.key === n && r.settled), loaded)).toBe(true)
        }
        const name = await existingName(page)
        await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
        await page.locator(`#${prefix}-name`).fill(name)
        await checkStarted(page, name)
        await page.locator("[data-slot=form-actions]").evaluate((el: HTMLElement) => {
          el.style.width = "400px"
        })
        await scrollFormTo(page, "end")
        await frames(page, 3)
        const layout = await page.locator("[data-slot=form-actions]").evaluate((bar) => ({
          position: getComputedStyle(bar).position,
          direction: getComputedStyle(bar.querySelector("[data-slot=form-actions-buttons]")!.parentElement!).flexDirection,
          gap: getComputedStyle(bar.querySelector("[data-slot=form-actions-buttons]")!.parentElement!).rowGap,
          notice: bar.querySelector("[data-slot=form-actions-notice]")!.getBoundingClientRect().height,
        }))
        // 文が見えない間も、文の領域とボタンの間は 0.75rem（main と同じ。文が現れても間は変わらない）
        expect(layout, "the action bar in the stacked layout, with no visible notice text (checking)").toEqual({ position: isMobile ? "static" : "sticky", direction: "column", gap: `${0.75 * root}px`, notice: 0 })
        expect(await barPinned(page), "the action bar is at its place at the end of the form").toBe(false)
        expect(await scrollRemaining(page), "the page is scrolled to the end of the scroll range").toBeLessThan(1)
        const save = submit(page, prefix)
        await recordClicks(page)
        const before = (await save.boundingBox())!
        const x = before.x + before.width / 2
        const y = before.y + before.height * 0.85
        expect(await testIdAt(page, x, y)).toBe(`${prefix}-submit`)
        await page.mouse.move(x, y)
        await page.mouse.down()
        expect(await releaseCheck(page)).toBe(1)
        await expect(page.locator(`#${prefix}-notice`)).toContainText("会社名（")
        await frames(page, 2)
        const during = (await save.boundingBox())!
        const under = await testIdAt(page, x, y)
        await page.mouse.up()
        await settle(page)
        expect(during.y, "Save moved when the notice became visible").toBeCloseTo(before.y, 0)
        expect(under, "the point pressed is no longer on Save").toBe(`${prefix}-submit`)
        expect(await recordedClicks(page), "the click did not reach Save").toEqual([`${prefix}-submit`])
        await page.evaluate(() => window.__fdReference!.control.unhold("customers.check-name"))
      })
    }
  }

  // Item 50（PR #93 のレビュー）：縦に積む配置で理由とボタンの並びを変えるときは、要素を作り直さず、key で移す。以前は理由の要素を
  // 作り直し、32rem より狭い領域では、フォームを開くたびに理由（SaveBlockerNotice）が 2 回作られた
  test("Record Create: below 32rem, the save reasons are created once when the form opens", { tag: "@webkit" }, async ({ page, isMobile }) => {
    if (!isMobile) await page.setViewportSize({ width: 393, height: 852 })
    // 加えた要素と取り除いた要素（その中を含む）から、理由の要素（#record-create-notice）と form を集める
    await page.addInitScript(() => {
      const seen = { notice: [] as Element[], form: [] as Element[] }
      ;(window as unknown as { __created: typeof seen }).__created = seen
      const collect = (node: Node) => {
        if (!(node instanceof Element)) return
        for (const [key, selector] of [["notice", "#record-create-notice"], ["form", "#record-create-form"]] as const) {
          const found = [...(node.matches(selector) ? [node] : []), ...node.querySelectorAll(selector)]
          for (const el of found) if (!seen[key].includes(el)) seen[key].push(el)
        }
      }
      new MutationObserver((records) => {
        for (const r of records) {
          r.addedNodes.forEach(collect)
          r.removedNodes.forEach(collect)
        }
      }).observe(document, { childList: true, subtree: true })
    })
    await open(page, "#/pages-record-create")
    await expect(page.getByTestId("record-create-owner")).toBeEnabled()
    await expect(page.locator("#record-create-notice")).toContainText("あと")
    await expect(page.locator("[data-slot=form-actions] [data-anchor]")).toHaveAttribute("data-anchor", "start")
    const created = await page.evaluate(() => {
      const seen = (window as unknown as { __created: { notice: Element[]; form: Element[] } }).__created
      return { notice: seen.notice.length, form: seen.form.length }
    })
    expect(created.form, "the form was created more than once").toBe(1)
    expect(created.notice, "the save reasons were created more than once").toBe(1)
  })

  // Item 50（PR #93 のレビュー）：操作の領域の幅が 32rem をまたいでも、理由の中のボタン（項目へ移動）と保存のボタンのフォーカスを
  // 失わない。以前は理由の要素を作り直し、フォーカスが <body> に移った
  test("Record Create: focus on a button in the save reasons, or on Save, stays when the action bar crosses 32rem", { tag: "@webkit" }, async ({ page }) => {
    const prefix = "record-create"
    // フォームの全体が収まる高さ（操作ボタンは貼り付かない。理由はボタンの下に置く）
    await page.setViewportSize({ width: 1280, height: 1800 })
    await page.goto("about:blank")
    await open(page, "#/pages-record-create")
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    const bar = page.locator("[data-slot=form-actions]")
    const layout = page.locator("[data-slot=form-actions] [data-anchor]")
    const target = page.locator(`#${prefix}-notice button[data-blocker]`).first()
    await expect(target).toBeVisible()
    const blocker = await target.getAttribute("data-blocker")
    const width = async (w: string) => {
      await bar.evaluate((el: HTMLElement, value) => {
        el.style.width = value
      }, w)
      await frames(page, 2)
      expect(await barPinned(page), "the action bar is not pinned").toBe(false)
    }
    const focusedBlocker = () => page.evaluate(() => document.activeElement?.getAttribute("data-blocker") ?? document.activeElement?.tagName ?? null)
    await width("")
    // 横に並べる配置 → 縦に積む配置（項目へ移動するボタンにフォーカス）
    await target.focus()
    await width("400px")
    expect(await focusedBlocker(), "focus left the save reasons (row to stacked)").toBe(blocker)
    // 縦に積む配置で理由がボタンの下にある → 横に並べる配置
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await width("")
    await width("400px")
    await expect(layout).toHaveAttribute("data-anchor", "start")
    await target.focus()
    await width("")
    expect(await focusedBlocker(), "focus left the save reasons (stacked to row)").toBe(blocker)
    // 保存のボタン（縦に積む配置 → 横に並べる配置で、ボタンを DOM の中で移す）
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await width("400px")
    await expect(layout).toHaveAttribute("data-anchor", "start")
    await submit(page, prefix).focus()
    await width("")
    await expect(submit(page, prefix), "focus left Save (stacked to row)").toBeFocused()
  })

  // Item 50（O3）：会社名の重複は、結果が届いた時点で、フォーカスが会社名にあっても示す。保存できない理由は「修正が必要」と数える。
  // 以前は Blur まで示さず、理由は「会社名（入力の途中）」のままだった。保存のボタン（Focusable Disabled）を押しても Blur が起きないため、
  // 押した後も変わらなかった（独立レビューの O3）
  for (const surface of ["create", "edit"] as const) {
    test(`Record ${surface === "create" ? "Create" : "Edit"}: a duplicate found while the company name has focus is shown at once and counted as needing correction`, { tag: "@webkit" }, async ({ page }) => {
      const prefix = `record-${surface}`
      if (surface === "create") {
        await open(page, "#/pages-record-create")
        await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
        await chooseRegion(page, prefix, "中部")
      } else {
        await open(page, "#/pages-record-edit?route=data.edit&customerId=cus_0002")
        await expect(page.locator(`#${prefix}-name`)).not.toHaveValue("")
        await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
      }
      const input = page.locator(`#${prefix}-name`)
      const name = await existingName(page)
      await input.fill(name)
      await expect(input).toBeFocused()
      await expectResultConveyed(page, prefix, "ja", "duplicate")
      await expect(input).toBeFocused()
      await disabled(page, prefix)
      const notice = await noticeText(page, prefix)
      expect(notice).toContain(RESULTS.ja.invalidNotice)
      expect(notice).toMatch(/会社名\s*（修正が必要）/)
      expect(notice).not.toContain("入力の途中")
      // 保存のボタン（Focusable Disabled）を押しても、保存の要求は送らず、示している内容は変わらない。aria-disabled のボタンは
      // locator.click が押せるまで待つため、マウスで押す
      const save = submit(page, prefix)
      await save.scrollIntoViewIfNeeded()
      const box = (await save.boundingBox())!
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await settle(page)
      expect(await requests(page, surface === "create" ? "customers.create" : "customers.update")).toBe(0)
      expect(await noticeText(page, prefix)).toBe(notice)
      await expectResultConveyed(page, prefix, "ja", "duplicate")
    })
  }

  // WebKit は、フォーカスのある入力欄の余白（padding）が変わると、その入力欄が見えるようにページをスクロールする。Record Edit（393px）で
  // 保存のボタンを押している間に確認が終わると（余白が 44px から 16px へ）、ページが先頭へスクロールし、押しているボタンが 342px
  // （webkit-mobile では 535px）動いた（上のテストの WebKit の失敗。修正の前と後の両方）。フォーカスがある間は、確認中、確かめられ
  // なかった結果、問題のない結果で、余白を変えない
  test("the company-name input keeps its end padding while it has focus, through checking, a failed check and a valid result", { tag: "@webkit" }, async ({ page }) => {
    const prefix = "record-edit"
    await open(page, "#/pages-record-edit?route=data.edit&customerId=cus_0002")
    const input = page.locator(`#${prefix}-name`)
    await expect(input).not.toHaveValue("")
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    const loaded = await input.inputValue()
    await expect.poll(() => page.evaluate((n) => window.__fdReference!.control.requests("customers.check-name").some((r) => r.key === n && r.settled), loaded)).toBe(true)
    const padding = () => input.evaluate((el) => getComputedStyle(el).paddingInlineEnd)
    await input.focus()
    const focused = await padding()
    await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.check-name", "unavailable"))
    const first = `${loaded} 余白の確認`
    await input.fill(first)
    await checkStarted(page, first)
    await expect(page.getByTestId(`${prefix}-name-checking`)).toHaveCount(1)
    expect(await padding(), "the end padding changed when the check started").toBe(focused)
    expect(await releaseCheck(page)).toBe(1)
    await expect(page.getByTestId(`${prefix}-name-result`)).toHaveAttribute("data-result", "failed")
    await expect(input).toBeFocused()
    expect(await padding(), "the end padding changed at a failed check").toBe(focused)
    const second = `${loaded} 余白の確認 2`
    await input.fill(second)
    await checkStarted(page, second)
    await expect(page.getByTestId(`${prefix}-name-checking`)).toHaveCount(1)
    expect(await padding(), "the end padding changed when the check started again").toBe(focused)
    expect(await releaseCheck(page)).toBe(1)
    await expect(page.getByTestId(`${prefix}-name-checking`)).toHaveCount(0)
    await expect(page.getByTestId(`${prefix}-name-result`)).toHaveCount(0)
    await expect(input).toBeFocused()
    expect(await padding(), "the end padding changed at a valid result").toBe(focused)
    await page.evaluate(() => window.__fdReference!.control.unhold("customers.check-name"))
  })

  test("the checking state is conveyed only to assistive technology near Save; no line is drawn", { tag: "@webkit" }, async ({ page }) => {
    const prefix = "record-create"
    await open(page, "#/pages-record-create")
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    await chooseRegion(page, prefix, "中部")
    await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
    await page.locator(`#${prefix}-name`).fill("株式会社確認中の読み上げ")
    await checkStarted(page, "株式会社確認中の読み上げ")
    const notice = page.locator(`#${prefix}-notice`)
    // 保存のボタンの説明として読み上げる。画面に見える文はない
    await expect(notice).toHaveText("会社名を確認しています")
    expect(await notice.evaluate((el) => [...el.querySelectorAll("p")].filter((p) => p.getBoundingClientRect().height > 1).map((p) => p.textContent))).toEqual([])
    await expect(page.getByTestId(`${prefix}-submit`)).toHaveAccessibleDescription(/会社名を確認しています/)
    expect(await releaseCheck(page)).toBe(1)
    await expect(notice).toHaveText("")
  })

  test("Record Edit: a mouse press held on an owner while the check disappears selects and saves that owner", { tag: "@webkit" }, async ({ page }) => {
    const prefix = "record-edit"
    await open(page, "#/pages-record-edit?route=data.edit&customerId=cus_0002")
    await expect(page.locator(`#${prefix}-name`)).not.toHaveValue("")
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    await expect(page.getByTestId(`${prefix}-owner`)).not.toContainText("読み込み中")
    const loaded = await page.locator(`#${prefix}-name`).inputValue()
    const name = `${loaded} 一覧の位置`
    // 読み込んだ会社名の確認（入力が止まってから 400ms 後に始まる）が終わってから保留する（読み込みと確認を終えた画面で操作する）
    await expect.poll(() => page.evaluate((n) => window.__fdReference!.control.requests("customers.check-name").some((r) => r.key === n && r.settled), loaded)).toBe(true)
    await page.evaluate(() => window.__fdReference!.control.hold("customers.check-name"))
    await page.getByTestId(`${prefix}-owner`).click()
    const options = listOption(page)
    await expect(options.first()).toBeVisible()
    // 上と下に隣の候補がある候補を押す（動くと、隣の候補が選ばれる）
    expect(await options.count()).toBeGreaterThanOrEqual(3)
    const option = (await options.nth(1).textContent())!.trim()
    await pressWhileTheCheckChanges(page, { prefix, pointer: "mouse", phase: "disappears", option, name })
    await expect(page.getByTestId(`${prefix}-owner`)).toHaveAttribute("aria-expanded", "false")
    await expect(page.getByTestId(`${prefix}-owner`)).toContainText(option)
    await page.getByTestId(`${prefix}-submit`).click()
    await expect(page.getByTestId("record-detail-title")).toHaveText(name)
    const saved = await page.evaluate(() => {
      const data = window.__fdReference!.control.data()
      const ownerId = data.customers.find((c) => c.id === "cus_0002")!.ownerId
      return data.users.find((u) => u.id === ownerId)?.name ?? null
    })
    expect(saved).toBe(option)
  })
})

// Item 43（M2）：会社名の規則のエラー（未入力、長すぎる）は、会社名から離れた時（blur）に示す。別の操作を押した mousedown で
// blur が起きるため、以前はエラーの文が会社名の下に入り、押している地域の Select が約 29px 下へ動いた。離した位置が trigger の
// 外になり、開いた一覧が閉じて、何も選べなかった（16 回のうち 16 回）。エラーはラベルの行の終わりの短い文と入力欄の中のアイコンで示し、
// 全文は入力欄の説明（aria-describedby）で伝える。エラーは Select の状態に関係なく、blur の時に示す。
test.describe("a company-name rule error that appears on blur does not move the pressed control (item 43)", () => {
  type Pointer = "mouse" | "touch"
  const frames = (page: Page, count: number) =>
    page.evaluate((n) => new Promise<void>((resolve) => {
      let i = 0
      const step = () => (++i >= n ? resolve() : requestAnimationFrame(step))
      requestAnimationFrame(step)
    }), count)
  async function press(page: Page, pointer: Pointer, x: number, y: number) {
    if (pointer === "mouse") {
      await page.mouse.move(x, y)
      await page.mouse.down()
      return () => page.mouse.up()
    }
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    return async () => void (await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }))
  }
  const listOption = (page: Page, name: string) => page.getByRole("listbox").getByRole("option", { name, exact: true })
  const COPY = {
    empty: { short: "入力してください", full: "会社名を入力してください" },
    "too-long": { short: "80 文字以内にしてください", full: "会社名は 80 文字以内で入力してください" },
  } as const

  /** 会社名に規則のエラーがある状態で地域を押し、押している間（タッチでは離した後）に地域の trigger が動かないこと、選んだ地域が保存されることを確かめる */
  async function pressRegionWhileRuleErrorAppears(page: Page, surface: "create" | "edit", rule: keyof typeof COPY, pointer: Pointer) {
    const prefix = `record-${surface}`
    if (surface === "create") {
      await open(page, "#/pages-record-create")
      await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    } else {
      await open(page, "#/pages-record-edit?route=data.edit&customerId=cus_0002")
      await expect(page.locator(`#${prefix}-name`)).not.toHaveValue("")
      await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
      const loaded = await page.locator(`#${prefix}-name`).inputValue()
      await expect.poll(() => page.evaluate((n) => window.__fdReference!.control.requests("customers.check-name").some((r) => r.key === n && r.settled), loaded)).toBe(true)
    }
    const name = page.locator(`#${prefix}-name`)
    const region = page.locator(`#${prefix}-region`)
    const current = (await region.textContent())!.trim()
    const choice = current.includes("中部") ? "近畿" : "中部"
    // 利用者の操作：会社名を空にする（または長すぎる名前にする）。会社名にフォーカスがあるまま、地域を押す
    await name.fill("仮")
    await name.fill(rule === "empty" ? "" : "あ".repeat(81))
    await expect(name).toBeFocused()
    await expect(name).not.toHaveAttribute("aria-invalid", "true")
    await region.scrollIntoViewIfNeeded()
    await frames(page, 2)
    const before = (await region.boundingBox())!
    const release = await press(page, pointer, before.x + before.width / 2, before.y + before.height / 2)
    await frames(page, 2)
    if (pointer === "mouse") {
      // mousedown で blur が起きる。押している間にエラーを示す（一覧が閉じるまで待たない）。配置は変えない。
      // 新しい表示（ラベルの行の短い文）は、位置の確認の後に確かめる（修正の前の画面でも位置の確認まで進む。独立レビュー L3）
      await expect(name).toHaveAttribute("aria-invalid", "true")
      const during = (await region.boundingBox())!
      await release()
      expect(during.y, "the region trigger moved while it was pressed").toBeCloseTo(before.y, 0)
      expect(during.x).toBeCloseTo(before.x, 0)
    } else {
      // タッチでは、指を離した後のフォーカスの移動で blur が起き、一覧が開くのと同時にエラーを示す。開いた一覧は trigger に付いて動くため、
      // trigger が動くと、次に押す候補の位置が変わる（以前は 29px）
      await release()
      await expect(name).toHaveAttribute("aria-invalid", "true")
    }
    await frames(page, 2)
    const after = (await region.boundingBox())!
    expect(after.y, "the region trigger moved after the error appeared").toBeCloseTo(before.y, 0)
    expect(after.x).toBeCloseTo(before.x, 0)
    await expect(page.getByTestId(`${prefix}-name-result`)).toHaveText(COPY[rule].short)
    await expect(region).toHaveAttribute("aria-expanded", "true")
    // 一覧の候補は scroll させずに押す（verification-stability.md の規則 6）
    await listOption(page, choice).click({ scroll: "none" })
    await expect(region).toHaveAttribute("aria-expanded", "false")
    await expect(region).toContainText(choice)
    // エラーの全文は入力欄の説明で伝え、入力欄の下に文を加えない
    await expect(name).toHaveAccessibleDescription(new RegExp(COPY[rule].full))
    await expect(page.getByTestId(`${prefix}-name-error`)).toHaveText(COPY[rule].full)
    await expect(page.getByTestId(`${prefix}-name-error`)).toHaveClass(/sr-only/)
    // 会社名を直すと保存でき、選んだ地域が保存される
    const fixed = `株式会社規則のエラーの位置${surface}${rule}${pointer}`
    await name.fill(fixed)
    await expect(name).not.toHaveAttribute("aria-invalid", "true")
    await expect(page.getByTestId(`${prefix}-name-result`)).toHaveCount(0)
    await submit(page, prefix).click()
    await expect(page.getByTestId("record-detail-title")).toHaveText(fixed)
    const regionLabels: Record<string, string> = { 中部: "chubu", 近畿: "kinki" }
    expect(await page.evaluate((n) => window.__fdReference!.control.data().customers.find((c) => c.name === n)?.region, fixed)).toBe(regionLabels[choice])
  }

  // 実行時の skip は、CI の判定（scripts/quality/parallel-skip-source.mjs）が project から評価できる形に限る。タッチの検品だけを直接登録する
  const MOUSE_CASES = [
    ["create", "empty"],
    ["create", "too-long"],
    ["edit", "empty"],
  ] as const
  for (const [surface, rule] of MOUSE_CASES) {
    test(`Record ${surface === "create" ? "Create" : "Edit"}: a mouse press on the region while the ${rule} name error appears keeps the trigger in place; the list opens and the chosen region is saved`, { tag: "@webkit" }, async ({ page }) => {
      await pressRegionWhileRuleErrorAppears(page, surface, rule, "mouse")
    })
  }

  test("Record Create: a touch press on the region while the empty name error appears keeps the trigger in place; the list opens and the chosen region is saved", async ({ page, browserName, isMobile }) => {
    test.skip(browserName !== "chromium" || !isMobile, "タッチで押し続ける操作は、Chromium の CDP（タッチを使う端末の設定）だけで行えるため")
    await pressRegionWhileRuleErrorAppears(page, "create", "empty", "touch")
  })

  test("in English, the company-name rule errors are English; the short text and the full text name the rule", { tag: "@webkit" }, async ({ page }) => {
    await page.goto("/?locale=en#/pages-record-create")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    const prefix = "record-create"
    await expect(page.getByTestId(`${prefix}-owner`)).toBeEnabled()
    const name = page.locator(`#${prefix}-name`)
    await name.fill("x")
    await name.fill("")
    await name.blur()
    await expect(name).toHaveAttribute("aria-invalid", "true")
    await expect(page.getByTestId(`${prefix}-name-result`)).toHaveText("Required")
    await expect(page.getByTestId(`${prefix}-name-error`)).toHaveText("Enter a company name.")
    await expect(name).toHaveAccessibleDescription(/Enter a company name\./)
    await name.fill("a".repeat(81))
    await expect(page.getByTestId(`${prefix}-name-result`)).toHaveText("≤ 80 characters")
    await expect(page.getByTestId(`${prefix}-name-error`)).toHaveText("Company name must be 80 characters or fewer.")
    // 英語の画面に日本語を混ぜない
    for (const id of [`${prefix}-name-result`, `${prefix}-name-error`]) expect(await page.getByTestId(id).textContent()).not.toMatch(/[぀-ヿ一-鿿]/)
  })
})

// Item 50：連絡先とメモの規則のエラー（形式、文字数）も、会社名と同じく配置を変えずに示す。Blur で出るため、別の欄を押した
// mousedown の時点で出る。以前はエラーの文が入力欄の下に入り、項目が約 28px 高くなって、押している次の欄が動いた
// （離した位置が外れ、押した操作が失われる）。短い文はラベルの行の終わり、アイコンは入力欄の中、全文は入力欄の説明。
// メモは最後の項目で、次はフォームの操作の帯のキャンセル。帯の保存できない理由の文（SaveBlockerNotice）は、エラーが現れると文が変わる
// が、押している間は帯の高さを保つ（PR #93 の FormActions）ため、キャンセルは動かない。メモのエラーはキャンセルを押して出し、
// キャンセルに click が届くこと（未保存の入力の確認が開く）を確かめる（PR #112 の独立レビュー N2。以前は上の電話番号を押していた）。
test.describe("Record Create: contact and note rule errors that appear on blur do not move the pressed control (item 50)", { tag: "@webkit" }, () => {
  const CASES = [
    { locale: "ja", field: "email", value: "yamada", press: "#record-create-phone", short: "例：you@example.com", full: "メールアドレスの形式が正しくありません（例：you@example.com）" },
    { locale: "ja", field: "phone", value: "03 1234 5678", press: "#record-create-note", short: "例：03-1234-5678", full: "電話番号は、数字とハイフンで入力してください（例：03-1234-5678）" },
    { locale: "ja", field: "note", value: "あ".repeat(2001), press: "[data-testid=record-create-cancel]", short: "2,000 文字以内にしてください", full: "メモは 2,000 文字以内で入力してください" },
    { locale: "en", field: "email", value: "yamada", press: "#record-create-phone", short: "e.g. you@example.com", full: "Enter a valid email address, such as you@example.com." },
    // 電話番号のラベルの行は 256px（640px 以上）。英語のラベルと短い文が、Linux の CI のフォントでも収まる幅
    { locale: "en", field: "phone", value: "03 1234 5678", press: "#record-create-note", short: "e.g. 03-1234-5678", full: "Use digits and hyphens, such as 03-1234-5678." },
    { locale: "en", field: "note", value: "a".repeat(2001), press: "[data-testid=record-create-cancel]", short: "2,000 characters or fewer", full: "Notes must be 2,000 characters or fewer." },
  ] as const
  for (const c of CASES) {
    test(`${c.locale}: the ${c.field} error appears while ${c.press} is pressed; the field keeps its height, the pressed control stays and receives the click`, async ({ page }) => {
      await open(page, `${c.locale === "en" ? "?locale=en" : ""}#/pages-record-create`)
      await page.getByTestId("record-create-show-details").click()
      const control = page.locator(`#record-create-${c.field}`)
      await control.fill(c.value)
      await pressWhileRuleErrorAppears(page, control, page.locator(c.press), c)
      // キャンセルは、未保存の入力があるため、移動の前に確認を開く。ほかの欄は、押した欄にフォーカスが移る
      if (c.field === "note") await expect(page.getByRole("alertdialog")).toBeVisible()
      else await expect(page.locator(c.press)).toBeFocused()
    })
  }

  // 右から左の文書でも、電話番号（type="tel"）のエラーのアイコンは入力欄の末尾の余白に置き、番号の先頭の数字に重ねない。
  // Chromium は、右から左の文書でも type="tel" の入力欄を左から右で表示する（末尾の余白は右）。以前は FieldControl の囲みが右から左の
  // ままで、囲みの末尾（end-4）のアイコンが左に移り、先頭の数字に重なった（PR #112 の独立レビュー N1）
  test("right-to-left document: the phone error icon sits in the end padding of the phone input, not over the digits", async ({ page }) => {
    await open(page, "?locale=en#/pages-record-create")
    await page.getByTestId("record-create-show-details").click()
    await page.evaluate(() => (document.documentElement.dir = "rtl"))
    const phone = page.locator("#record-create-phone")
    await phone.fill("03 1234 5678")
    await phone.blur()
    await expect(phone).toHaveAttribute("aria-invalid", "true")
    const icon = page.locator("[data-slot=field]", { has: phone }).locator("[data-slot=field-control-icon]")
    await expect(icon).toBeVisible()
    const input = await phone.evaluate((el) => {
      const style = getComputedStyle(el)
      const box = el.getBoundingClientRect()
      return { direction: style.direction, left: box.left, right: box.right, paddingLeft: parseFloat(style.paddingLeft), paddingRight: parseFloat(style.paddingRight) }
    })
    const i = (await icon.boundingBox())!
    // 末尾の余白は、左から右の入力欄では右、右から左の入力欄では左
    if (input.direction === "ltr") expect(i.x, `the icon is outside the right padding (direction ltr, padding ${input.paddingRight}px)`).toBeGreaterThanOrEqual(input.right - input.paddingRight - 0.5)
    else expect(i.x + i.width, `the icon is outside the left padding (direction rtl, padding ${input.paddingLeft}px)`).toBeLessThanOrEqual(input.left + input.paddingLeft + 0.5)
  })
})
