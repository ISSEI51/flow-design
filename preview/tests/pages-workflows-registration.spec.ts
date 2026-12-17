import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Workflows：Multi-step Registration（契約の登録。#/pages-contract-registration）のブラウザでの検品。
// 模擬のバックエンドは window.__fdReference から操作する（応答の順序は、保留と解放で決める。固定の時間で待たない）。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const BASE = "#/pages-contract-registration"
const CUSTOMER = "cus_0002"

async function open(page: Page, customerId: string | null = CUSTOMER) {
  await page.goto(`/${BASE}?route=workflow.contract-registration${customerId ? `&customerId=${customerId}` : ""}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("registration-heading")).toBeVisible()
}

const customer = (page: Page, id = CUSTOMER) =>
  page.evaluate((cid) => {
    const c = window.__fdReference!.control.data().customers.find((x) => x.id === cid)!
    return { name: c.name, version: c.version, ownerId: c.ownerId }
  }, id)

const contractsOf = (page: Page, id = CUSTOMER) =>
  page.evaluate((cid) => window.__fdReference!.control.data().contracts.filter((k) => k.customerId === cid).map((k) => ({ id: k.id, fee: k.segments[0].fee, planId: k.segments[0].planId, term: k.term, startDate: k.startDate })), id)

/** 契約の内容の手順を埋める（プラン、追加の席数、契約期間） */
async function fillTerms(page: Page, { plan = "standard", seats = "2", term = "annual" } = {}) {
  await page.getByTestId(`registration-planId-${plan}`).click()
  await page.getByTestId("registration-extraSeats").fill(seats)
  await page.getByTestId(`registration-termId-${term}`).click()
}

async function toReview(page: Page) {
  await fillTerms(page)
  await page.getByTestId("registration-next").click()
  await expect(page.getByTestId("registration-review")).toBeVisible()
}

test.describe("multi-step registration", { tag: "@webkit" }, () => {
  test("opened from a customer: the customer step is complete, steps keep the input, the server quotes the fee, and the page moves to the customer's contracts", async ({ page }) => {
    await open(page)
    const before = await contractsOf(page)
    const { name } = await customer(page)
    // 顧客の詳細から開いた：顧客の手順は完了。契約の内容から始める。見出しの補足に顧客の名前
    await expect(page.getByTestId("registration-heading")).toHaveText("契約の内容")
    await expect(page.getByTestId("registration-customer-name")).toHaveText(name)
    // 次へは、必須の項目がそろうまで押せない（Focusable Disabled。理由は近くに示す）
    await expect(page.getByTestId("registration-next")).toHaveAttribute("aria-disabled", "true")
    await expect(page.getByTestId("registration-notice")).toContainText("次へ進めます")

    // プランの上限：ライトは 5 席まで。席数は消さずに理由を示し、プランを変えると確かめ直す
    await fillTerms(page, { plan: "light", seats: "8" })
    await expect(page.getByTestId("registration-extraSeats-error")).toHaveText("ライトの追加の席数は 5 席までです。プランか席数を変えてください")
    await expect(page.getByTestId("registration-next")).toHaveAttribute("aria-disabled", "true")
    await page.getByTestId("registration-planId-standard").click()
    await expect(page.getByTestId("registration-extraSeats-error")).toHaveCount(0)
    await expect(page.getByTestId("registration-extraSeats")).toHaveValue("8")
    // 月額の見積もり：スタンダード 79,800円 + 8 席 × 8,000円
    await expect(page.getByTestId("registration-fee")).toContainText("143,800円")

    // 戻っても入力は残る。顧客の手順へ移り、もう一度進む
    await page.getByTestId("registration-back").click()
    await expect(page.getByTestId("registration-heading")).toHaveText("顧客")
    await expect(page.getByTestId("registration-heading")).toBeFocused()
    await page.getByTestId("registration-next").click()
    await expect(page.getByTestId("registration-extraSeats")).toHaveValue("8")
    await page.getByTestId("registration-next").click()
    await expect(page.getByTestId("registration-review")).toContainText(name)
    await expect(page.getByTestId("registration-review")).toContainText("143,800円")

    // 確認から変更：契約の内容へ戻る（入力は残る）
    await page.getByRole("button", { name: "契約の内容を変更" }).click()
    await expect(page.getByTestId("registration-heading")).toHaveText("契約の内容")
    await page.getByTestId("registration-next").click()

    await page.getByTestId("registration-submit").click()
    // 登録の後：顧客の詳細の契約のタブ（この個別のプレビューでは、接続していない移動先の検証用の表示）
    await expect(page).toHaveURL(/route=data\.detail&customerId=cus_0002&tab=contracts/)
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    const after = await contractsOf(page)
    expect(after.length).toBe(before.length + 1)
    const created = after.find((k) => !before.some((b) => b.id === k.id))!
    // 月額はサーバーが決める（画面の見積もりと同じ）。開始日は、組織の今日
    expect(created).toMatchObject({ planId: "standard", term: "annual", fee: 143800, startDate: "2026-11-25" })
    // 履歴を置き換えた：戻る操作で、登録の終わった手続きに戻らない
    await page.goBack()
    await expect(page.getByTestId("registration-heading")).toHaveCount(0)
  })

  test("from scratch: search and choose a customer; the owner is notified; MRR and active contracts increase by the server's fee", async ({ page }) => {
    await open(page, null)
    await expect(page.getByTestId("registration-heading")).toHaveText("顧客")
    await expect(page.getByTestId("registration-next")).toHaveAttribute("aria-disabled", "true")
    const target = await customer(page)
    await page.getByTestId("registration-customer").click()
    await page.getByRole("combobox", { name: "顧客を検索" }).fill(target.name)
    await page.getByRole("option", { name: new RegExp(target.name) }).click({ scroll: "none" })
    await expect(page.getByTestId("registration-customer-detail")).toContainText("担当")
    await page.getByTestId("registration-next").click()
    await toReview(page)
    const notifications = () => page.evaluate((owner) => window.__fdReference!.control.data().notifications.filter((n) => n.userId === owner && n.title.includes("契約が登録されました")).length, target.ownerId)
    const before = await notifications()
    // 集計は、契約から計算する（画面が持つ値ではない）。登録の前後で、同じ集計の API から読む
    const metrics = () =>
      page.evaluate(async () => {
        const v = await window.__fdReference!.api.analytics.values({ userId: "usr_sato", workspaceId: "ws_hq" }, { metrics: ["mrr", "active-contracts"], range: { from: "2026-11-25", to: "2026-11-25" } })
        return { mrr: v.values.mrr as number, contracts: v.values["active-contracts"] as number }
      })
    const m0 = await metrics()
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    // 担当者（操作した本人ではない）に、業務の通知が 1 件届く
    expect(await notifications()).toBe(before + 1)
    // スタンダード + 追加の 2 席 = 79,800円 + 2 × 8,000円。開始日は今日のため、今日の MRR に入る
    expect(await metrics()).toEqual({ mrr: m0.mrr + 95800, contracts: m0.contracts + 1 })
  })

  test("a result that did not arrive is unknown: no resend until confirmed; confirming finds it registered and registers only once", async ({ page }) => {
    await open(page)
    const before = (await contractsOf(page)).length
    await toReview(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("contracts.create", "network-after"))
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("registration-unknown")).toBeVisible()
    // 結果が不明の間は、登録を送らない（ボタンは押せない。Enter でも送らない）
    await expect(page.getByTestId("registration-submit")).toHaveAttribute("aria-disabled", "true")
    await page.getByTestId("registration-submit").press("Enter")
    expect(await page.evaluate(() => window.__fdReference!.control.requests("contracts.create").length)).toBe(1)
    await page.getByTestId("registration-check").click()
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    expect((await contractsOf(page)).length).toBe(before + 1)
  })

  test("after an unknown result, values changed before confirming are not silently dropped when it turns out registered", async ({ page }) => {
    await open(page)
    await toReview(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("contracts.create", "network-after"))
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("registration-unknown")).toBeVisible()
    await page.getByRole("button", { name: "契約の内容を変更" }).click()
    await page.getByTestId("registration-extraSeats").fill("5")
    await page.getByTestId("registration-next").click()
    await page.getByTestId("registration-check").click()
    // 登録された内容（送信した時点の 2 席）を示し、自動では移らない
    const done = page.getByTestId("registration-registered-changed")
    await expect(done).toContainText("送信の後に変えた内容は、登録されていません")
    await expect(done).toContainText("2 席")
    await expect(done.getByRole("heading", { name: "契約は登録されていました" })).toBeFocused()
    await expect(page.getByTestId("reference-unconnected")).toHaveCount(0)
    expect(await page.evaluate(() => window.__fdReference!.control.requests("contracts.create").length)).toBe(1)
    // 登録した契約へ移る（未保存の変更の確認は出さない）
    await page.getByTestId("registration-open-registered").click()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
  })

  test("a request that never reached the server: confirming shows it was not registered, and the same content is sent again with the same operationId", async ({ page }) => {
    await open(page)
    const before = (await contractsOf(page)).length
    await toReview(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("contracts.create", "network-before"))
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("registration-unknown")).toBeVisible()
    await page.getByTestId("registration-check").click()
    await expect(page.getByTestId("registration-check-status")).toHaveText("登録されていませんでした。内容を確かめて、もう一度登録できます。")
    await expect(page.getByTestId("registration-submit")).toBeFocused()
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    const ids = await page.evaluate(() => window.__fdReference!.control.requests("contracts.create").map((r) => r.operationId))
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
    expect((await contractsOf(page)).length).toBe(before + 1)
  })

  test("pressing register twice while saving sends one request", async ({ page }) => {
    await open(page)
    await toReview(page)
    await page.evaluate(() => window.__fdReference!.control.hold("contracts.create"))
    await page.getByTestId("registration-submit").click()
    await page.getByTestId("registration-submit").click({ force: true })
    await page.getByTestId("registration-submit").press("Enter")
    expect(await page.evaluate(() => window.__fdReference!.control.requests("contracts.create").length)).toBe(1)
    // 登録の処理中は、手順を移れない
    await expect(page.getByTestId("registration-back")).toBeDisabled()
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("contracts.create")
      await c.release({ kind: "contracts.create" })
    })
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
  })

  test("the customer changed during the steps: the version check rejects, the review shows the latest customer, and registering again succeeds", async ({ page }) => {
    await open(page)
    await toReview(page)
    await page.evaluate((id) => window.__fdReference!.control.updateCustomer(id, { name: "富士見印刷ホールディングス株式会社" }), CUSTOMER)
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("registration-error")).toContainText("顧客の情報が更新されました")
    await expect(page.getByTestId("registration-review")).toContainText("富士見印刷ホールディングス株式会社")
    await expect(page.getByTestId("registration-customer-name")).toHaveText("富士見印刷ホールディングス株式会社")
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
  })

  test("an archived customer is rejected by the server: the page returns to the customer step with the reason", async ({ page }) => {
    await open(page)
    await toReview(page)
    await page.evaluate((id) => window.__fdReference!.control.updateCustomer(id, { status: "archived" }), CUSTOMER)
    await page.getByTestId("registration-submit").click()
    // 版が変わったため、まず最新の顧客で確かめ直す
    await expect(page.getByTestId("registration-error")).toContainText("顧客の情報が更新されました")
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("registration-heading")).toHaveText("顧客")
    await expect(page.getByTestId("registration-customer-error")).toHaveText("アーカイブ済みの顧客には、契約を登録できません。")
  })

  test("a customer that cannot be found starts at the customer step with a notice", async ({ page }) => {
    await open(page, "cus_9999")
    await expect(page.getByTestId("registration-heading")).toHaveText("顧客")
    await expect(page.getByTestId("registration-initial-missing")).toBeVisible()
  })

  test("in English, a start date that cannot be read shows a capitalized error", async ({ page }) => {
    await page.goto(`/?locale=en${BASE}?route=workflow.contract-registration&customerId=${CUSTOMER}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    const input = page.getByTestId("registration-startDate")
    await expect(input).toBeVisible()
    // 日付の入力に対応しないブラウザでは、type="date" は文字の入力になる。その状態を、type を変えて作る
    await input.evaluate((el) => ((el as HTMLInputElement).type = "text"))
    await input.fill("2026/11/31")
    await input.blur()
    // v0.1.1 は "date format is incorrect"（ほかの EN のエラーと同じく先頭を大文字にする。F1）
    await expect(page.getByTestId("registration-startDate-error")).toHaveText("Date format is incorrect")
  })

  test("unsaved input is protected; cancel asks first and keeps the input when the user stays", async ({ page }) => {
    await open(page)
    await fillTerms(page)
    await page.getByTestId("registration-cancel").click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("registration-extraSeats")).toHaveValue("2")
    await page.getByTestId("registration-cancel").click()
    await page.getByRole("alertdialog").getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("registration-heading")).toHaveCount(0)
  })

  test("while the permission is re-checked, register is stopped with a reason and nothing is sent; losing it hides the input; it coming back restores the input", async ({ page }) => {
    await open(page)
    await toReview(page)
    // 認可の再確認の間は、登録を止める（理由を示す）
    await page.evaluate(() => window.__fdReference!.control.hold("access.get"))
    await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_member", ["customers.view"]))
    await expect(page.getByTestId("registration-notice")).toContainText("権限を確認しています")
    await expect(page.getByTestId("registration-submit")).toHaveAttribute("aria-disabled", "true")
    await page.getByTestId("registration-submit").press("Enter")
    await page.getByTestId("registration-submit").click({ force: true })
    expect(await page.evaluate(() => window.__fdReference!.control.requests("contracts.create").length)).toBe(0)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("access.get")
      await c.release({ kind: "access.get" })
    })
    await expect(page.getByTestId("registration-submit")).not.toHaveAttribute("aria-disabled", "true")
    // 本人のロールを閲覧者に変える：画面は権限なしを示し、入力は隠すだけ
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_sato", "rol_hq_viewer"))
    await expect(page.getByTestId("registration-forbidden")).toBeVisible()
    await expect(page.getByTestId("registration-review")).toBeHidden()
    expect(await page.evaluate(() => window.__fdReference!.control.requests("contracts.create").length)).toBe(0)
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_sato", "rol_hq_owner"))
    await expect(page.getByTestId("registration-review")).toBeVisible()
    await expect(page.getByTestId("registration-review")).toContainText("1年契約")
  })

  test("switching the organization rebuilds the page: the previous input and customer are not carried over", async ({ page }) => {
    await open(page)
    await fillTerms(page)
    await page.getByTestId("reference-verify").locator("summary").click()
    await page.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    // 九州支店では、佐藤 花子は閲覧者（契約を登録できない）
    await expect(page.getByTestId("registration-forbidden")).toBeVisible()
    await expect(page.getByTestId("registration-customer-name")).toHaveCount(0)
    await page.getByTestId("reference-verify-workspace").selectOption("ws_hq")
    await expect(page.getByTestId("registration-heading")).toHaveText("契約の内容")
    await expect(page.getByTestId("registration-extraSeats")).toHaveValue("0")
  })

  test("while the permission is re-checked, the customer search is stopped with the reason", async ({ page }) => {
    await open(page, null)
    await page.evaluate(() => {
      const ctl = window.__fdReference!.control
      ctl.hold("access.get")
      ctl.setRolePermissions("rol_hq_viewer", ["customers.view"])
    })
    await expect(page.getByTestId("registration-search-restriction")).toHaveText("権限を確認しています。確認が終わると登録できます")
    await expect(page.getByTestId("registration-customer")).toBeDisabled()
    // 押しても検索の欄は開かない
    await page.getByTestId("registration-customer").click({ force: true })
    await expect(page.getByRole("combobox", { name: "顧客を検索" })).toHaveCount(0)
    expect(await page.evaluate(() => window.__fdReference!.control.requests("customers.list").length)).toBe(0)
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("access.get")
      await ctl.release({ kind: "access.get" })
    })
    await expect(page.getByTestId("registration-customer")).toBeEnabled()
  })

  test("when the permission re-check fails, the reason stays in the register button's description and only the check-again button sits outside it; on other steps the reason is shown next to that button", async ({ page }) => {
    await open(page)
    await toReview(page)
    await page.evaluate(() => {
      const ctl = window.__fdReference!.control
      ctl.failNext("access.get", "unavailable")
      ctl.setRolePermissions("rol_hq_viewer", ["customers.view"])
    })
    const retry = page.getByTestId("registration-access-retry")
    await expect(retry.getByRole("button", { name: "権限を確かめ直す" })).toBeVisible()
    await expect(page.getByTestId("registration-submit")).toHaveAttribute("aria-disabled", "true")
    // 理由は、押せない登録のボタンの説明（notice）にある。確かめ直すボタンは、説明の外にある
    await expect(page.getByTestId("registration-notice")).toContainText("権限を確認できませんでした。確かめ直すと登録できます")
    await expect(page.getByTestId("registration-notice")).not.toContainText("権限を確かめ直す")
    await expect(retry).not.toContainText("権限を確認できませんでした")
    // ほかの手順：理由は、確かめ直すボタンの横に示す（「次へ」の説明には入れない）
    await page.getByTestId("registration-back").click()
    await expect(retry).toContainText("権限を確認できませんでした。確かめ直すと登録できます")
    await expect(page.getByTestId("registration-notice")).not.toContainText("権限を確認できませんでした")
    await retry.getByRole("button", { name: "権限を確かめ直す" }).click()
    await expect(page.getByTestId("registration-heading")).toBeFocused()
    await page.getByTestId("registration-next").click()
    await expect(page.getByTestId("registration-submit")).not.toHaveAttribute("aria-disabled", "true")
  })

  test("an unknown result and a failed permission re-check together: the register button's description has both reasons", async ({ page }) => {
    await open(page)
    await toReview(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("contracts.create", "network-after"))
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("registration-unknown")).toBeVisible()
    await page.evaluate(() => {
      const ctl = window.__fdReference!.control
      ctl.failNext("access.get", "unavailable")
      ctl.setRolePermissions("rol_hq_viewer", ["customers.view"])
    })
    const notice = page.getByTestId("registration-notice")
    await expect(notice).toContainText("登録されたかを確認するまで、もう一度は登録できません")
    await expect(notice).toContainText("権限を確認できませんでした。確かめ直すと登録できます")
  })
})
