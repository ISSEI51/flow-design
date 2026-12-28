import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"
import { actWhileRuleErrorAppears } from "./rule-error-layout"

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
    // 結果の文へ移す。「契約を登録する」へは移さない（利用者がまだ選んでいない。続けて押した Enter で、登録を送る）
    await expect(page.getByTestId("registration-check-status")).toBeFocused()
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    const ids = await page.evaluate(() => window.__fdReference!.control.requests("contracts.create").map((r) => r.operationId))
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
    expect((await contractsOf(page)).length).toBe(before + 1)
  })

  // 修正の前（v0.2.4 の候補 767427ac まで）は、フォーカスが「契約を登録する」へ移り、続けて押した Enter で、内容を確かめずに登録を送った
  for (const [answer, failure, target] of [["it was not registered", "network-before", "registration-check-status"], ["the server had rejected it", "network-after", "registration-check-alert"]] as const)
    test(`after the check answers that ${answer}, a second Enter does not send the registration; the focus is on the answer`, async ({ page }) => {
      await open(page)
      await toReview(page)
      // 応答の時間は、seed（繰り返しの番号 + 1）から作る 0〜200ms の乱数
      await page.evaluate((seed) => {
        let state = seed
        Object.defineProperty(window.__fdReference!.control.latency, "default", { get: () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32) * 200 })
      }, test.info().repeatEachIndex + 1)
      // 顧客が変わったため、サーバーは登録を断る。その応答も届かない
      if (failure === "network-after") await page.evaluate((id) => window.__fdReference!.control.updateCustomer(id, { name: "富士見印刷ホールディングス株式会社" }), CUSTOMER)
      await page.evaluate((mode) => window.__fdReference!.control.failNext("contracts.create", mode), failure)
      await page.getByTestId("registration-submit").focus()
      await page.keyboard.press("Enter")
      await expect(page.getByTestId("registration-check")).toBeVisible()
      await page.getByTestId("registration-check").focus()
      await page.keyboard.press("Enter")
      await expect(page.getByTestId(target)).toBeFocused()
      const sent = await page.evaluate(() => window.__fdReference!.control.requests("contracts.create").length)
      await page.keyboard.press("Enter")
      await page.keyboard.press("Space")
      await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
      expect(await page.evaluate(() => window.__fdReference!.control.requests("contracts.create").length)).toBe(sent)
      await expect(page.getByTestId(target)).toBeFocused()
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

  test("in English, the start date format error starts with a capital letter", async () => {
    // 開始日は type="date" の入力で、ブラウザは日付として正しくない値を空にする（HTML の値の正規化）。画面でこの文に届くのは、
    // 日付の入力に対応しないブラウザだけである。その文を、Page が使う訳（pageText）で確かめる。v0.1.1 は "date format is incorrect"（F1）
    const { pageText } = await import("@/pages/workflows/locale")
    expect(pageText("en", "日付の形式が正しくありません")).toBe("Date format is incorrect")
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

// Item 50：追加の席数と開始日の規則のエラーは、配置を変えずに示す。どちらも値を変えた時点で出る（席数は入力ごと、日付は値の確定ごと）。
// 以前はエラーの文が入力欄の下に入り、項目が高くなって、下の契約期間の選択肢、月額、次へが動いた。短い文はラベルの行の終わり、
// アイコンは入力欄の中、全文は入力欄の説明。席数の上限のエラーは、下の説明（上限）が規則を示すため、短い文を置かない
test.describe("Contract registration: seat and start-date rule errors do not move the controls below (item 50)", { tag: "@webkit" }, () => {
  const formatDay = (value: string, locale: "ja" | "en") => {
    const [y, m, d] = value.split("-")
    return locale === "en" ? `${m}/${d}/${y}` : `${y}/${m}/${d}`
  }
  const CASES = [
    { locale: "ja", field: "extraSeats", value: "1.5", below: "registration-termId-annual", short: () => "半角数字で入力", full: () => "追加の席数は 0 以上の整数で入力してください" },
    { locale: "ja", field: "extraSeats", value: "999", plan: "light", below: "registration-termId-annual", short: () => null, full: () => "ライトの追加の席数は 5 席までです。プランか席数を変えてください" },
    { locale: "ja", field: "startDate", value: "2020-01-01", below: "registration-next", short: (min: string, max: string) => `${formatDay(min, "ja")}〜${formatDay(max, "ja")}`, full: (min: string, max: string) => `開始日は ${formatDay(min, "ja")} から ${formatDay(max, "ja")} までの日付を入力してください` },
    { locale: "ja", field: "startDate", value: "", below: "registration-next", short: () => "入力してください", full: () => "開始日を入力してください" },
    { locale: "en", field: "extraSeats", value: "1.5", below: "registration-termId-annual", short: () => "Digits only", full: () => "Please enter the number of additional seats as an integer greater than or equal to 0." },
    { locale: "en", field: "startDate", value: "2020-01-01", below: "registration-next", short: (min: string, max: string) => `${formatDay(min, "en")}–${formatDay(max, "en")}`, full: (min: string, max: string) => `Enter a start date from ${formatDay(min, "en")} through ${formatDay(max, "en")}.` },
  ] as const
  for (const c of CASES) {
    const plan = "plan" in c ? c.plan : null
    test(`${c.locale}: ${c.field} = "${c.value}"${plan ? ` with the ${plan} plan` : ""}: the field keeps its height and ${c.below} stays`, async ({ page }) => {
      await page.goto(`/${c.locale === "en" ? "?locale=en" : ""}${BASE}?route=workflow.contract-registration&customerId=${CUSTOMER}`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await expect(page.getByTestId("registration-heading")).toBeVisible()
      if (plan) await page.getByTestId(`registration-planId-${plan}`).click()
      const control = page.locator(`#registration-${c.field}`)
      const min = (await page.locator("#registration-startDate").getAttribute("min"))!
      const max = (await page.locator("#registration-startDate").getAttribute("max"))!
      await actWhileRuleErrorAppears(page, control, page.getByTestId(c.below), () => control.fill(c.value), { short: c.short(min, max), full: c.full(min, max) })
    })
  }
})

// 次へに進めない状態で送信すると（入力欄での Enter。次へは Focusable Disabled で、押しても送信しない）、この手順の最初の問題の項目へ
// フォーカスを移す（focusFormControl）。プランと契約期間の id は Radio Group の中の要素（選択肢を並べる div）に付き、フォーカスを
// 受けない。以前はその要素に focus() を呼ぶだけで、フォーカスは移らなかった（PR #119 の差分のレビューの 4 の確認で見つけた、招待の
// ロールと同じ原因）。最初の選べる選択肢へ移る。開始日（日付の入力欄）は、その入力欄へ移る
test.describe("Enter on the terms step moves the focus to the first field that blocks it: radio groups and a date input", { tag: "@webkit" }, () => {
  test("the plan, then the term (first choices), then the start date", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("registration-heading")).toHaveText("契約の内容")
    const seats = page.getByTestId("registration-extraSeats")
    await seats.press("Enter")
    await expect(page.locator("#registration-planId").getByRole("radio").first()).toBeFocused()
    await page.getByTestId("registration-planId-standard").click()
    await seats.press("Enter")
    await expect(page.locator("#registration-termId").getByRole("radio").first()).toBeFocused()
    await page.getByTestId("registration-termId-annual").click()
    await page.getByTestId("registration-startDate").fill("")
    await seats.press("Enter")
    await expect(page.getByTestId("registration-startDate")).toBeFocused()
    await expect(page.getByTestId("registration-heading")).toHaveText("契約の内容")
  })

  // ページを開いた後でサーバーが選んだプランを提供しなくなると、登録でサーバーはプランの項目のエラーを返し、画面は契約の内容の手順へ
  // 戻る。プランは選ばれたまま、プランの項目が理由に残る。Enter での送信は、最初の選択肢ではなく選ばれているプランへフォーカスを移す
  // （PR #121 のレビューの L1。選ばれている選択肢を先に選ぶ処理を消すと、この試験は 4 つの project で失敗する）
  test("when the server rejects the chosen plan, Enter on the terms step moves the focus to the chosen plan, not the first one", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("registration-heading")).toHaveText("契約の内容")
    await fillTerms(page, { plan: "enterprise" })
    await page.getByTestId("registration-next").click()
    await expect(page.getByTestId("registration-review")).toBeVisible()
    await page.evaluate(() => {
      const d = window.__fdReference!.control.data()
      const i = d.plans.findIndex((p) => p.id === "enterprise")
      if (i < 0) throw new Error("the enterprise plan is missing from the fixture")
      d.plans.splice(i, 1)
    })
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("registration-heading")).toHaveText("契約の内容")
    await expect(page.getByTestId("registration-planId-error")).toBeVisible()
    const plans = page.locator("#registration-planId").getByRole("radio")
    const enterprise = page.getByTestId("registration-planId-enterprise")
    await expect(enterprise).toHaveAttribute("aria-checked", "true")
    // 選ばれているプランは最初の選択肢ではない（最初の選択肢へ移る処理と区別するための条件）
    await expect(plans.first()).not.toHaveAttribute("aria-checked", "true")
    await page.getByTestId("registration-extraSeats").press("Enter")
    await expect(enterprise).toBeFocused()
    await expect(page.getByTestId("registration-heading")).toHaveText("契約の内容")
  })
})
