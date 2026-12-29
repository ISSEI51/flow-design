import { expect, test, type Locator, type Page } from "@playwright/test"
import { readFileSync } from "node:fs"

import { escapeCsvCell, exportFileName, exportScopeLabel, defaultExportScope } from "../../registry/patterns/export"
import { autoMapColumns, createImportColumns, getMappingIssues, importOutcome } from "../../registry/patterns/import-mapping"
import type { HeldFilter, HoldKind } from "../src/data/forms-workflows/server"
import { clickAccepted, closeToasts, coveredPoint, expectMappingChosen, openedOverlay, pressedOnTarget, recordPress, revealOption, settledFocusRect, toastsOver, toastsSettled } from "./helpers"
import { collectPageErrors } from "./page-errors"
import { actWhileRuleErrorAppears, pressWhileRuleErrorAppears, tapWhileRuleErrorAppears } from "./rule-error-layout"

// Patterns / Forms & Workflows（Form Layout、Create & Edit、Unsaved Changes、Confirmation、Multi-step Workflow、Import & Export）の検品。
// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
// 模擬のサーバーは window.__fdFormsServer で設定する（応答の時間、保存の結果、取り込みの結果）。
collectPageErrors(test)

const docPages = ["form-layout", "create-edit", "unsaved-changes", "confirmation", "multi-step", "import-export"]
// 資料のページ（catalog の名前）と、検証画面の各画面の h1 の名前
const headings: Record<string, string> = {
  "form-layout": "Form Layout",
  "create-edit": "Create & Edit",
  "unsaved-changes": "Unsaved Changes",
  confirmation: "Confirmation",
  "multi-step": "Multi-step Workflow",
  "import-export": "Import & Export",
  "forms-app?page=customer-new": "顧客を登録",
  "forms-app?page=settings": "設定",
  "forms-app?page=contract-new": "契約を登録",
  "forms-app?page=import": "顧客を取り込む",
  "forms-app?page=customers": "顧客",
}
const box = async (l: Locator) => (await l.boundingBox())!

type Server = NonNullable<Window["__fdFormsServer"]>
const server = <T,>(page: Page, fn: (s: Server) => T) =>
  page.evaluate((src) => new Function("s", `return (${src})(s)`)(window.__fdFormsServer), fn.toString()) as Promise<T>
const requests = (page: Page, kind: string) => server(page, (s) => s.requests).then((r) => r.filter((x) => x.kind === kind))
const fast = (page: Page) => server(page, (s) => Object.assign(s.latency, { save: 150, check: 120, autofill: 150, action: 120, import: 240, draft: 60 }))
// 応答の保留と解放（Data Browsing の検品と同じ方式）。順序が結果を決める検品は、応答の時間や操作の速さを前提にせず、テストの側で順序を決める。
// hold の間に受け付けた要求は、release まで応答しない（AbortSignal も無視する）。release は、応答を受け取った処理と描画が終わってから戻る。
const hold = (page: Page, kind: HoldKind, on = true) => page.evaluate(([k, v]) => void (window.__fdFormsServer!.hold[k] = v), [kind, on] as const)
const heldCount = (page: Page, filter: HeldFilter = {}) =>
  page.evaluate((f) => window.__fdFormsServer!.held.filter((h) => (f.kind === undefined || h.kind === f.kind) && (f.key === undefined || h.key === f.key)).length, filter)
const release = (page: Page, filter: HeldFilter = {}) => page.evaluate((f) => window.__fdFormsServer!.release(f), filter)

async function openApp(page: Page, query: string) {
  await page.goto(`/#/forms-app?${query}`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await fast(page)
}

// Select で選ぶ。前の Select の一覧が閉じ終わる（閉じる動きの間は DOM に残る）のを待ってから、次を開く。
async function choose(page: Page, trigger: Locator, label: string | RegExp) {
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await trigger.click()
  // 一覧は、狭い画面では枠の中で scroll する。押す候補を、文書を動かさずに枠の中に表示する（helpers.ts の revealOption）
  const option = page.getByRole("listbox").getByRole("option", { name: label, exact: typeof label === "string" })
  await revealOption(option)
  await option.click({ scroll: "none" })
  await expect(page.getByRole("listbox")).toHaveCount(0)
}

// 顧客の登録のフォームを、保存できる状態まで入力する（最後の項目を除く）
async function fillCustomer(page: Page, prefix: string, { skip }: { skip?: string } = {}) {
  const f = (name: string) => page.locator(`#${prefix}-${name}`)
  if (skip !== "company") await f("company").fill("株式会社テスト")
  await f("lastName").fill("山田")
  await f("firstName").fill("太郎")
  if (skip !== "code") await f("code").fill("C-0900")
  if (skip !== "email") await f("email").fill("yamada@example.com")
  if (skip !== "plan") await choose(page, page.getByTestId(`${prefix}-plan`), /^ライト/)
  if (skip !== "start") await f("start").fill("2026-12-01")
}

const submitOf = (page: Page, prefix: string) => page.getByTestId(`${prefix}-submit`)
const disabled = (l: Locator) => expect(l).toHaveAttribute("aria-disabled", "true")
const enabled = (l: Locator) => expect(l).not.toHaveAttribute("aria-disabled", "true")

// ------------------------------------------------------------------ 資料のページ
test.describe("Forms & Workflows pages", { tag: "@webkit" }, () => {
  for (const id of docPages) {
    test(`${id}: one h1, named controls, no horizontal page scroll`, async ({ page }) => {
      await page.goto(`/#/${id}`)
      await expect(page.locator("h1")).toHaveCount(1)
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      const controls = page.locator("main").first().getByRole("button").or(page.locator("main").first().getByRole("link"))
      const n = await controls.count()
      expect(n).toBeGreaterThan(0)
      for (let i = 0; i < n; i++) {
        const c = controls.nth(i)
        if (await c.isVisible()) await expect(c).toHaveAccessibleName(/\S/)
      }
      for (const mock of await page.locator("figure [inert]").all()) expect(await mock.evaluate((el) => (el as HTMLElement).inert)).toBe(true)
    })
  }

  test("320px and 2560px: pages and the app do not scroll horizontally", async ({ page, isMobile }) => {
    test.skip(isMobile, "画面の幅を変えて確かめる")
    for (const width of [320, 2560]) {
      await page.setViewportSize({ width, height: 900 })
      for (const id of [...docPages, "forms-app?page=customer-new", "forms-app?page=settings", "forms-app?page=contract-new", "forms-app?page=import", "forms-app?page=customers"]) {
        // 2 ページ目以降は hash だけの移動で、goto は新しいページの描画を待たずに終わる。前のページを測らないよう、
        // そのページの h1 を名前で待つ
        await page.goto(`/#/${id}`)
        await expect(page.getByRole("heading", { level: 1, name: headings[id], exact: true })).toBeVisible()
        // 名前で待つと、2 つ目の h1 があっても待ちが終わる。以前の、どの h1 にも一致する待ちと同じく、h1 が 1 つだけであることを確かめる
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${id} at ${width}`).toBe(true)
      }
    }
  })
})

// ------------------------------------------------------------------ Form Layout
test.describe("Form Layout", { tag: "@webkit" }, () => {
  test("one column; related fields share a row on wide areas and stack in DOM order on narrow ones", async ({ page, isMobile }) => {
    await page.goto("/#/form-layout")
    const last = page.locator("#fl-lastName")
    const first = page.locator("#fl-firstName")
    const email = page.locator("#fl-email")
    const [l, f, e] = [await box(last), await box(first), await box(email)]
    if (isMobile) {
      // 390px の画面では、資料の枠の中の領域が 28rem より狭く、1 列になる
      expect(f.y).toBeGreaterThan(l.y + l.height)
    } else {
      expect(Math.abs(l.y - f.y)).toBeLessThan(1)
      expect(f.x).toBeGreaterThan(l.x + l.width)
      // 関係のない項目は 1 列（幅いっぱい）
      expect(e.width).toBeGreaterThan(l.width * 1.8)
    }
    // DOM の順序とフォーカスの順序が、視覚の順序と同じ
    await last.focus()
    await page.keyboard.press("Tab")
    await expect(first).toBeFocused()
  })

  test("labels above inputs with 8px; 16px between fields; legend for required fields", async ({ page }) => {
    await page.goto("/#/form-layout")
    const form = page.getByTestId("fl-form")
    await expect(form.getByText("「任意」と書かれていない項目は必須です。")).toBeVisible()
    const label = form.locator("label", { hasText: /^送付先のメールアドレス$/ })
    const input = page.locator("#fl-email")
    const [lb, ib] = [await box(label), await box(input)]
    expect(Math.round(ib.y - (lb.y + lb.height))).toBe(8)
    // 必須の項目は required（支援技術に伝わる）、任意の項目は「任意」の文字
    await expect(input).toHaveAttribute("required", "")
    await expect(form.locator("label", { hasText: "終了日" })).toContainText("任意")
    const gap = await page.evaluate(() => getComputedStyle(document.querySelector("[data-testid=fl-form] [data-slot=field-group]")!).rowGap)
    expect(gap).toBe("16px")
  })

  test("conditional fields: hidden values are kept, not validated and not submitted", async ({ page }) => {
    await page.goto("/#/form-layout")
    await page.locator("#fl-lastName").fill("山田")
    await page.locator("#fl-firstName").fill("太郎")
    await page.locator("#fl-start").fill("2026-12-01")
    await page.locator("#fl-email").fill("keiri@example.com")
    // 郵送に切り替え、郵便番号に誤った値を入れる
    await choose(page, page.getByTestId("fl-delivery"), "郵送")
    await expect(page.locator("#fl-email")).toHaveCount(0)
    await page.locator("#fl-zip").fill("12")
    await page.locator("#fl-zip").blur()
    await expect(page.getByText("郵便番号は 7 桁の数字で入力してください")).toBeVisible()
    await disabled(page.getByTestId("fl-submit"))
    // メールに戻すと、入力したメールアドレスが残り、非表示の郵便番号のエラーで保存を妨げない
    await choose(page, page.getByTestId("fl-delivery"), "メール")
    await expect(page.locator("#fl-email")).toHaveValue("keiri@example.com")
    await enabled(page.getByTestId("fl-submit"))
    await page.getByTestId("fl-submit").click()
    const sent = page.getByTestId("fl-sent")
    await expect(sent.locator("[data-key=email]")).toHaveText("keiri@example.com")
    await expect(sent.locator("[data-key=zip]")).toHaveCount(0)
    await expect(sent.locator("[data-key=address]")).toHaveCount(0)
  })
})

// ------------------------------------------------------------------ Create & Edit
test.describe("Create & Edit: validation and the save button", { tag: "@webkit" }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/#/create-edit")
    await fast(page)
  })

  test("untouched fields show no errors; the save button is disabled with the reason nearby", async ({ page }) => {
    const form = page.getByTestId("ce-form")
    await expect(form.locator("[data-slot=field-error]")).toHaveCount(0)
    const submit = submitOf(page, "ce")
    await disabled(submit)
    await expect(page.getByTestId("ce-save-notice")).toContainText("あと 7 項目を入力すると保存できます")
    // 理由は保存ボタンの説明（aria-describedby）になる
    await expect(submit).toHaveAttribute("aria-describedby", "ce-save-notice")
    // 押せない状態でもフォーカスでき、理由を読める
    await submit.focus()
    await expect(submit).toBeFocused()
    // フォーカスが通り過ぎただけでは、エラーを出さない
    await page.locator("#ce-company").focus()
    await page.keyboard.press("Tab")
    await expect(form.locator("[data-slot=field-error]")).toHaveCount(0)
  })

  test("an incomplete value is not an error while typing; blur shows it; fixing removes it while typing", async ({ page }) => {
    const email = page.locator("#ce-email")
    await email.pressSequentially("yamada@")
    await expect(page.getByTestId("ce-email-error")).toHaveCount(0)
    await email.blur()
    await expect(page.getByTestId("ce-email-error")).toContainText("「@」の後にドメイン名")
    await expect(email).toHaveAttribute("aria-invalid", "true")
    await email.focus()
    await email.pressSequentially("example.com")
    await expect(page.getByTestId("ce-email-error")).toHaveCount(0)
    // 必須の項目を空にして離れると、必須のエラー
    await page.locator("#ce-company").fill("仮")
    await page.locator("#ce-company").fill("")
    await page.locator("#ce-company").blur()
    await expect(page.getByTestId("ce-company-error")).toHaveText("会社名を入力してください")
  })

  test("becomes enabled when the last field becomes valid, without leaving it", async ({ page }) => {
    await fillCustomer(page, "ce", { skip: "email" })
    const submit = submitOf(page, "ce")
    await expect(page.getByTestId("ce-code-status")).toHaveText("このコードは使えます")
    await disabled(submit)
    const email = page.locator("#ce-email")
    await email.pressSequentially("yamada@example.com")
    await expect(email).toBeFocused()
    await enabled(submit)
    await expect(page.getByTestId("ce-save-notice")).toHaveText("")
  })

  test("async duplicate check: disabled while checking; stale responses are ignored", async ({ page }) => {
    await fillCustomer(page, "ce", { skip: "code" })
    await hold(page, "check")
    const code = page.locator("#ce-code")
    const submit = submitOf(page, "ce")
    await code.fill("C-0001")
    // 入力が止まってから（400ms）確かめ始める。結果が届くまで保存できない（応答を保留している間に確かめる）
    await expect.poll(() => heldCount(page, { kind: "check", key: "C-0001" })).toBe(1)
    // 確認中は入力欄の中に示し、項目の説明の文は変えない（下の要素を動かさない。#66、Item 43）。文は読み上げの領域で伝える
    await expect(page.getByTestId("ce-code-checking")).toBeVisible()
    await expect(page.getByTestId("ce-code-status")).toHaveText("登録済みのコードと重ならないかを確かめています")
    await expect(page.locator("#ce-code")).toHaveAccessibleDescription(/登録済みのコードと重ならないかを確かめています/)
    await expect(page.getByTestId("ce-code-hint")).toHaveText("C-0123 の形。ほかの顧客と同じコードは使えません")
    await disabled(submit)
    // 確認の途中で値を変える。古い値（C-0001）の結果を使わない
    await code.fill("C-0098")
    await expect.poll(() => heldCount(page, { kind: "check", key: "C-0098" })).toBe(1)
    await hold(page, "check", false)
    expect(await release(page, { kind: "check", key: "C-0098" })).toBe(1)
    await expect(page.getByTestId("ce-code-status")).toHaveText("このコードは使えます")
    // 古い C-0001（登録済み）の応答が後から届いても、エラーにしない
    expect(await release(page, { kind: "check", key: "C-0001" })).toBe(1)
    await expect(page.getByTestId("ce-code-status")).toHaveText("このコードは使えます")
    await expect(page.getByTestId("ce-code-error")).toHaveCount(0)
    await enabled(submit)
    // 登録済みのコードは、入力を終えるとエラーになる（ラベルの行の短い文と入力欄の中のアイコン。全文は読み上げの領域）
    await code.fill("C-0002")
    await code.blur()
    await expect(page.getByTestId("ce-code-result")).toHaveText("登録済みのコードです", { timeout: 5000 })
    await expect(page.getByTestId("ce-code-result-icon")).toBeVisible()
    await expect(page.getByTestId("ce-code-status")).toHaveText("顧客コード「C-0002」は登録済みです。別のコードを入力してください")
    await expect(code).toHaveAttribute("aria-invalid", "true")
    await expect(page.getByTestId("ce-code-error")).toHaveCount(0)
    await disabled(submit)
    expect((await requests(page, "check-code")).map((r) => (r.payload as { code: string }).code)).toContain("C-0001")
  })

  test("IME composition is not validated and blocks saving until committed", async ({ page, browserName, isMobile }) => {
    test.skip(browserName !== "chromium" || isMobile, "CDP（Chromium のみ）で IME を再現するため")
    await fillCustomer(page, "ce", { skip: "company" })
    await expect(page.getByTestId("ce-code-status")).toHaveText("このコードは使えます")
    const company = page.locator("#ce-company")
    await company.focus()
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.imeSetComposition", { text: "やまだ", selectionStart: 3, selectionEnd: 3 })
    await expect(company).toHaveValue("やまだ")
    // 変換中は保存できず、理由を画面には示さない（確定していないため）。
    // 支援技術には、Focusable Disabled の保存ボタンの説明として、変換中であることだけを伝える（D5。説明を空にしない）
    await disabled(submitOf(page, "ce"))
    await expect(page.getByTestId("ce-save-notice").locator(":scope > :not(.sr-only)")).toHaveCount(0)
    await expect(page.getByTestId("ce-save-notice")).toHaveText("文字を変換しています。確定すると、入力した値を確かめます")
    await expect(submitOf(page, "ce")).toHaveAccessibleDescription("文字を変換しています。確定すると、入力した値を確かめます")
    await cdp.send("Input.insertText", { text: "山田商事" })
    await expect(company).toHaveValue("山田商事")
    await enabled(submitOf(page, "ce"))
    await expect(page.getByTestId("ce-company-error")).toHaveCount(0)
  })

  test("Enter on an invalid form does not save; errors appear and focus moves to the first problem", async ({ page }) => {
    await page.locator("#ce-lastName").fill("山田")
    await page.locator("#ce-lastName").press("Enter")
    await expect(page.getByTestId("ce-company-error")).toBeVisible()
    await expect(page.locator("#ce-company")).toBeFocused()
    expect(await requests(page, "create-customer")).toHaveLength(0)
  })

  test("requestSubmit on an invalid form does not save; errors appear", async ({ page }) => {
    await page.locator("#ce-lastName").fill("山田")
    await page.evaluate(() => (document.querySelector("[data-testid=ce-form]") as HTMLFormElement).requestSubmit())
    await expect(page.getByTestId("ce-company-error")).toBeVisible()
    await expect(page.locator("#ce-company")).toBeFocused()
    expect(await requests(page, "create-customer")).toHaveLength(0)
  })

  test("Enter on a valid form saves once; Enter during IME-free typing in the textarea does not submit", async ({ page }) => {
    await fillCustomer(page, "ce")
    await expect(page.getByTestId("ce-code-status")).toHaveText("このコードは使えます")
    await page.locator("#ce-note").press("Enter")
    await page.waitForTimeout(300)
    expect(await requests(page, "create-customer")).toHaveLength(0)
    await page.locator("#ce-email").press("Enter")
    await expect.poll(async () => (await requests(page, "create-customer")).length).toBe(1)
  })

  test("unknown result, then editing: checking uses the submitted values and keeps the later edit unsaved", async ({ page }) => {
    await fillCustomer(page, "ce")
    await server(page, (s) => (s.saveMode = "unknown"))
    await submitOf(page, "ce").click()
    const error = page.getByTestId("ce-form-error")
    await expect(error).toBeVisible()
    await page.locator("#ce-email").fill("edited@example.com")
    await error.getByRole("button", { name: "登録されたかを確認" }).click()
    await expect(page.getByTestId("ce-form")).toHaveAttribute("data-dirty")
    await expect(page.locator("#ce-email")).toHaveValue("edited@example.com")
  })

  test("blocker buttons move focus to the field when few remain", async ({ page }) => {
    await fillCustomer(page, "ce", { skip: "plan" })
    const notice = page.getByTestId("ce-save-notice")
    await expect(notice).toContainText("あと 1 項目")
    await notice.getByRole("button", { name: /契約プラン/ }).click()
    await expect(page.getByTestId("ce-plan")).toBeFocused()
  })

  test("double submit sends one request; failure keeps the input; server-side errors show on the field", async ({ page }) => {
    await fillCustomer(page, "ce")
    const submit = submitOf(page, "ce")
    await enabled(submit)
    await server(page, (s) => (s.saveMode = "fail"))
    // 保存の応答を保留する。保存中の表示は応答を返すまで続くため、応答の時間（150 ms）や、操作から判定までの時間に依らずに確かめられる
    await hold(page, "save")
    await submit.dblclick()
    // 2 回目のクリックでは送らない：保留している要求は 1 件だけ
    await expect.poll(() => heldCount(page, { kind: "save", key: "create-customer" })).toBe(1)
    await expect(submit).toHaveAttribute("data-loading")
    expect(await requests(page, "create-customer")).toHaveLength(1)
    // 失敗の応答を返す
    await hold(page, "save", false)
    expect(await release(page, { kind: "save", key: "create-customer" })).toBe(1)
    await expect(submit).not.toHaveAttribute("data-loading")
    await expect(page.getByTestId("ce-form-error")).toContainText("入力した内容は残っています")
    expect(await requests(page, "create-customer")).toHaveLength(1)
    await expect(page.locator("#ce-company")).toHaveValue("株式会社テスト")
    // サーバー側の検証（同じメールアドレスの顧客）：該当する項目にすぐ示し、値を変えるまで保存できない
    await server(page, (s) => (s.saveMode = "invalid"))
    await submit.click()
    await expect(page.getByTestId("ce-email-error")).toContainText("ほかの顧客が使っています")
    await disabled(submit)
    await page.locator("#ce-email").fill("yamada2@example.com")
    await expect(page.getByTestId("ce-email-error")).toHaveCount(0)
    await enabled(submit)
  })

  test("unknown result: no blind retry; checking finds the saved record", async ({ page }) => {
    await fillCustomer(page, "ce")
    await server(page, (s) => (s.saveMode = "unknown"))
    await submitOf(page, "ce").click()
    const error = page.getByTestId("ce-form-error")
    await expect(error).toContainText("保存されたかを確かめられていません")
    await disabled(submitOf(page, "ce"))
    // Enter による送信でも、確かめる前に再実行しない
    await page.locator("#ce-company").press("Enter")
    await page.waitForTimeout(300)
    expect(await requests(page, "create-customer")).toHaveLength(1)
    await error.getByRole("button", { name: "登録されたかを確認" }).click()
    await expect(page.getByRole("status").filter({ hasText: "株式会社テストを登録しました" }).or(page.locator("[data-slot=toast]", { hasText: "株式会社テストを登録しました" })).first()).toBeVisible()
  })

  test("instant save reverts on failure; autosave distinguishes unsaved, saving, saved and failed", async ({ page }) => {
    await server(page, (s) => (s.instantMode = "fail"))
    const sw = page.getByTestId("instant-ce-notify").getByRole("switch")
    await expect(sw).toBeChecked()
    await sw.click()
    await expect(page.getByTestId("instant-ce-notify")).toContainText("元の設定に戻しました")
    await expect(sw).toBeChecked()
    await server(page, (s) => (s.instantMode = "success"))
    await sw.click()
    await expect(page.getByTestId("instant-ce-notify")).toContainText("オフにしました")
    await expect(sw).not.toBeChecked()

    await hold(page, "save")
    const memo = page.getByTestId("autosave-memo")
    const status = page.getByTestId("autosave-status")
    await memo.fill("更新の確認は第 2 営業日")
    await expect(status).toHaveAttribute("data-status", "unsaved")
    // 保存の応答を保留している間は、保存中を示す
    await expect.poll(() => heldCount(page, { kind: "save", key: "setting-memo" })).toBe(1)
    await expect(status).toHaveAttribute("data-status", "saving")
    await hold(page, "save", false)
    expect(await release(page, { kind: "save", key: "setting-memo" })).toBe(1)
    await expect(status).toHaveAttribute("data-status", "saved")
    await server(page, (s) => (s.autosaveMode = "fail"))
    await memo.fill("失敗させる")
    await expect(status).toHaveAttribute("data-status", "failed", { timeout: 4000 })
    await server(page, (s) => (s.autosaveMode = "success"))
    await page.getByRole("button", { name: "もう一度保存" }).click()
    await expect(status).toHaveAttribute("data-status", "saved")
  })

  test("dialog create: discard confirmation on Escape, closes without confirmation after saving", async ({ page }) => {
    await page.getByTestId("member-open").click()
    const dialog = page.getByTestId("member-dialog")
    await page.locator("#member-name").fill("田中")
    await page.keyboard.press("Escape")
    const discard = page.getByTestId("member-discard")
    await expect(discard).toBeVisible()
    await expect(discard.getByRole("button", { name: "編集を続ける" })).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(discard).toBeHidden()
    await expect(page.locator("#member-name")).toHaveValue("田中")
    await page.locator("#member-email").fill("tanaka@example.com")
    await page.getByTestId("member-submit").click()
    await expect(dialog).toBeHidden()
    await expect(page.locator("[data-slot=toast]", { hasText: "田中さんを担当者に追加しました" })).toBeVisible()
  })
})

// H1：asyncFailure "allow" の例。入力中の確認ができなくても保存でき、保存の時にサーバーが同じ確認を行う
test.describe("Create & Edit: asyncFailure allow", { tag: "@webkit" }, () => {
  test("checking is shown inside the field; the form below does not move and the state reaches assistive technology (#66)", async ({ page }) => {
    await page.goto("/#/create-edit")
    await fast(page)
    const demo = page.getByTestId("invite-demo")
    // 応答しない確認：期限（3000ms）まで確認中が続く
    await page.getByRole("group", { name: "入力中の確認（模擬のサーバー）" }).getByRole("radio", { name: "応答しない" }).check()
    const submit = demo.getByTestId("invite-submit")
    const notice = demo.locator("#invite-notice")
    await expect(notice).toContainText("あと 1 項目を入力すると招待できます")
    await demo.locator("#invite-email").fill("checking@example.com")
    // 入力と同じ描画で、項目は確認待ち（pending。確認中として扱う）になり、未入力の理由が消える。確認中は画面に行を出さない
    // （支援技術にだけ伝える。Item 43 の残り 3）。ボタンの上に理由を置く狭い幅では、ボタンは利用者の入力そのものと同時に動く
    // （以前は確認中の行が同じ高さで入れ替わり、確認が終わった時に動いた）。確認が始まる時（要求を送る時）と確認中の間は動かない
    await expect(notice).toHaveText("メールアドレスを確認しています")
    expect(await notice.evaluate((el) => [...el.querySelectorAll("p")].filter((p) => p.getBoundingClientRect().height > 1).length), "a visible line in the notice while checking").toBe(0)
    const before = (await submit.boundingBox())!.y
    // 確認が始まった（validateAsync を呼んだ）後、描画が終わってから位置を測る
    await expect.poll(async () => (await requests(page, "check-invited-email")).length).toBeGreaterThan(0)
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
    const during = (await submit.boundingBox())!.y
    expect(during, "the invite button moved while the email was being checked").toBeCloseTo(before, 0)
    await expect(demo.getByTestId("invite-email-checking")).toBeVisible()
    await expect(demo.getByTestId("invite-email-check-status")).toHaveText("招待済みかを確かめています")
    await expect(demo.locator("#invite-email")).toHaveAccessibleName("メールアドレス")
  })

  test("a failed check does not block inviting; the server rejects a duplicate on save; the message does not ask to check again", async ({ page }) => {
    await page.goto("/#/create-edit")
    await fast(page)
    const demo = page.getByTestId("invite-demo")
    const checkMode = page.getByRole("group", { name: "入力中の確認（模擬のサーバー）" })
    await checkMode.getByRole("radio", { name: "通信の失敗" }).check()
    await demo.locator("#invite-email").fill("yamada@example.com")
    // 確かめられなかったことは、入力欄の中の短い文で示し、全文は読み上げの領域で伝える（下の招待のボタンを動かさない。Item 43）
    await expect(demo.getByTestId("invite-email-result")).toHaveText("招待するときに確認")
    const unverified = demo.getByTestId("invite-email-check-status")
    await expect(unverified).toHaveText("メールアドレスをいまは確かめられませんでした。保存するときに確かめます")
    await expect(unverified).not.toContainText("もう一度確かめてください")
    await expect(demo.locator("#invite-email")).toHaveAccessibleDescription(/保存するときに確かめます/)
    const submit = demo.getByTestId("invite-submit")
    await enabled(submit)
    await submit.click()
    // 保存の時に、サーバーが招待済みかを確かめて拒否する
    await expect(demo.locator("[data-slot=field-error]")).toContainText("yamada@example.com はすでに招待しています")
    expect((await requests(page, "invite-member")).length).toBe(1)
    // 確認できる状態に戻すと、招待済みでないアドレスは招待できる
    await checkMode.getByRole("radio", { name: "成功" }).check()
    await demo.locator("#invite-email").fill("tanaka@example.com")
    await enabled(submit)
    await submit.click()
    await expect(page.locator("[data-slot=toast]", { hasText: "tanaka@example.com に招待を送りました" })).toBeVisible()
  })
})

// Item 43：非同期の状態（顧客コードの確認の結果、郵便番号からの住所の補完、招待のメールアドレスの確認の結果）が届いても、
// 開いている一覧と押している候補、押しているボタンが動かない。押した候補が選ばれて保存され、押したボタンの操作が行われる。
// 以前は結果の文が入力欄の下に出入りし、下のプランの Select と一覧、「招待する」が動いた。
// - 顧客コードの確認の応答は保留し（hold）、押している間に解放する。住所の補完と招待の確認は、応答の時間を長くして押している間に届ける。
// - 一覧を開いてから 400ms（Base UI の SELECTED_DELAY）より後に離す。
// - タッチで押し続ける操作は、Chromium の CDP（Input.dispatchTouchEvent）だけで行える。WebKit はマウスで確かめる。
test.describe("Create & Edit: async states do not move a pressed control (item 43)", { tag: "@webkit" }, () => {
  type Pointer = "mouse" | "touch"
  const frames = (page: Page, count: number) =>
    page.evaluate((n) => new Promise<void>((resolve) => {
      let i = 0
      const step = () => (++i >= n ? resolve() : requestAnimationFrame(step))
      requestAnimationFrame(step)
    }), count)
  const pointersOf = (browserName: string, isMobile: boolean): Pointer[] => (browserName === "chromium" && isMobile ? ["mouse", "touch"] : ["mouse"])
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
  const listOpened = async (page: Page) => {
    // 閉じた一覧も Base UI が描画したまま残す（data-open がない）。開いている一覧だけを対象にする
    const popup = page.locator("[data-slot=select-content][data-open]")
    await expect(popup).toBeVisible()
    await expect(popup).not.toHaveAttribute("data-starting-style")
    await expect.poll(() => popup.evaluate((el) => el.getAnimations().length)).toBe(0)
  }
  const STANDARD = /^スタンダード/
  const position = async (page: Page) => {
    const list = (await page.getByRole("listbox").boundingBox())!
    const item = (await page.getByRole("listbox").getByRole("option", { name: STANDARD }).boundingBox())!
    return { listY: list.y, x: item.x + item.width / 2, y: item.y + item.height / 2 }
  }
  /** プランの一覧を開いてスタンダードを押し、押している間に arrive（結果を届ける）を行う。一覧と候補が動かないことを確かめて離す */
  async function pressPlanWhile(page: Page, pointer: Pointer, arrive: () => Promise<void>, what: string) {
    const trigger = page.getByTestId("ce-plan")
    await trigger.click()
    await listOpened(page)
    const openedAt = Date.now()
    const before = await position(page)
    const release = await press(page, pointer, before.x, before.y)
    await arrive()
    await frames(page, 2)
    const after = await position(page)
    const remaining = 450 - (Date.now() - openedAt)
    if (remaining > 0) await page.waitForTimeout(remaining)
    await release()
    expect(after.listY, `the plan list moved when ${what}`).toBeCloseTo(before.listY, 0)
    expect(after.y, `the pressed plan moved when ${what}`).toBeCloseTo(before.y, 0)
    await expect(trigger).toHaveAttribute("aria-expanded", "false")
    await expect(trigger).toContainText(STANDARD)
  }
  /** 保存し、送ったプランがスタンダードであること */
  async function savedPlan(page: Page) {
    await enabled(submitOf(page, "ce"))
    await submitOf(page, "ce").click()
    await expect(page.locator("[data-slot=toast]", { hasText: "株式会社テストを登録しました" })).toBeVisible()
    const sent = await requests(page, "create-customer")
    return (sent.at(-1)!.payload as { values: { plan?: string } }).values.plan
  }

  const CODE = [
    ["valid", "C-0098", "使えます"],
    ["duplicate", "C-0002", "登録済みのコードです"],
    ["failed", "C-0097", "確かめられませんでした"],
  ] as const
  for (const [result, code, short] of CODE) {
    test(`customer code: a ${result} result that arrives while a plan is pressed does not move the list; the pressed plan is saved`, async ({ page, browserName, isMobile }) => {
      for (const pointer of pointersOf(browserName, isMobile)) {
        await page.goto("about:blank")
        await page.goto("/#/create-edit")
        await fast(page)
        await fillCustomer(page, "ce", { skip: "plan" })
        await expect(page.getByTestId("ce-code-status")).toHaveText("このコードは使えます")
        await hold(page, "check")
        if (result === "failed") await server(page, (s) => (s.checkMode = "fail"))
        await page.locator("#ce-code").fill(code)
        await expect.poll(() => heldCount(page, { kind: "check", key: code })).toBe(1)
        await expect(page.getByTestId("ce-code-checking")).toBeVisible()
        // 結果が届いたこと（確認中の Loading が消える）を待ってから位置を測る。新しい表示（ラベルの行の短い文）は、位置の確認の後に
        // 確かめる（修正の前の画面でも、位置の確認まで進み、動いたことで失敗する。独立レビュー L3）
        await pressPlanWhile(page, pointer, async () => {
          await hold(page, "check", false)
          expect(await release(page, { kind: "check", key: code })).toBe(1)
          await expect(page.getByTestId("ce-code-checking")).toHaveCount(0)
        }, `the ${result} result arrived`)
        await expect(page.getByTestId("ce-code-result")).toHaveText(short)
        // 保存できるコードに直して保存する（登録済み、確かめられなかった場合）
        if (result !== "valid") {
          await server(page, (s) => (s.checkMode = "success"))
          await page.locator("#ce-code").fill("C-0901")
          await expect(page.getByTestId("ce-code-result")).toHaveText("使えます")
        }
        expect(await savedPlan(page)).toBe("standard")
      }
    })
  }

  for (const [result, zip, short] of [["filled", "5300001", "郵便番号から入力しました"], ["none", "5999999", "住所が見つかりませんでした"]] as const) {
    test(`postal code: the lookup result (${result}) that arrives while a plan is pressed does not move the list; the pressed plan is saved`, async ({ page, browserName, isMobile }) => {
      for (const pointer of pointersOf(browserName, isMobile)) {
        await page.goto("about:blank")
        await page.goto("/#/create-edit")
        await fast(page)
        await fillCustomer(page, "ce", { skip: "plan" })
        await expect(page.getByTestId("ce-code-status")).toHaveText("このコードは使えます")
        await server(page, (s) => (s.latency.autofill = 2500))
        await page.locator("#ce-zip").fill(zip)
        await expect.poll(async () => (await requests(page, "lookup-zip")).length).toBeGreaterThan(0)
        // 探している状態（読み上げの領域の文は修正の前からある）。入力欄の中の Loading は同じ描画で現れるため、待たずに読む。
        // 新しい表示は、位置の確認の後に確かめる（修正の前の画面でも、位置の確認まで進む。独立レビュー L3）
        await expect(page.getByTestId("ce-zip-status")).toHaveText("郵便番号から住所を探しています")
        const loadingShown = await page.getByTestId("ce-zip-loading").isVisible()
        await pressPlanWhile(page, pointer, async () => {
          await expect(page.getByTestId("ce-zip-status")).not.toHaveText("郵便番号から住所を探しています", { timeout: 10_000 })
        }, `the postal-code lookup ended (${result})`)
        expect(loadingShown, "the Loading inside the address input while the lookup runs").toBe(true)
        await expect(page.getByTestId("ce-zip-result")).toHaveText(short)
        expect(await savedPlan(page)).toBe("standard")
      }
    })
  }

  // 住所を探している間に住所の入力欄へフォーカスを移しても、探し終わったときに末尾の余白を変えない（WebKit は、フォーカスのある
  // 入力欄の余白が変わると、その入力欄へスクロールする。forms.md）
  test("postal code: an address input that has focus keeps its end padding when the lookup ends", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/#/create-edit")
    await fast(page)
    await server(page, (s) => (s.latency.autofill = 2500))
    await page.locator("#ce-zip").fill("1000001")
    await expect(page.getByTestId("ce-zip-loading")).toBeVisible()
    const address = page.locator("#ce-address")
    await address.focus()
    const padding = () => address.evaluate((el) => getComputedStyle(el).paddingInlineEnd)
    const loading = await padding()
    await expect(page.getByTestId("ce-zip-loading")).toHaveCount(0, { timeout: 10_000 })
    await expect(address).toBeFocused()
    expect(await padding(), "the end padding changed when the lookup ended").toBe(loading)
  })

  /**
   * 招待する を、画面に入れてから押す（画面の外の位置を押すと、ボタンではなく html を押す。独立レビュー M3）。
   * 押す位置はボタンの高さの 85%（下の端の近く。ボタンが 21px 上へ動くと、離す位置がボタンの外になる）。押す位置がボタンであることを確かめる
   */
  async function pressInvite(page: Page, pointer: Pointer) {
    const button = page.getByTestId("invite-demo").getByTestId("invite-submit")
    await button.scrollIntoViewIfNeeded()
    await frames(page, 2)
    const before = (await button.boundingBox())!
    const x = before.x + before.width / 2
    const y = before.y + before.height * 0.85
    expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("[data-testid=invite-submit]") !== null, [x, y] as const), "the press point is on 招待する").toBe(true)
    return { before, release: await press(page, pointer, x, y) }
  }

  // 招待の確認の結果は入力欄の中に示し、メールアドレスの項目の高さを変えない（以前は入力欄の下に 1 行が入り、押している 招待する が
  // 29px 下へ動いて、招待が送られなかった）。確認中は入力欄の中の Loading だけで示し、ボタンの近くの「保存できない理由」
  // （SaveBlockerNotice）に行を出さない。以前は、理由がボタンの上にある配置（FormActions の @lg 未満、393px）で、確認中の 1 行が
  // 消えるとボタンが 21px 上へ動き、ボタンの下側を押していた操作が失われた（Item 43 の残り 3）。どちらの配置でもボタンは動かない
  test("invite email: a check that ends while 招待する is pressed near its lower edge does not move the field or the button; the invite is sent", async ({ page, browserName, isMobile }) => {
    for (const pointer of pointersOf(browserName, isMobile)) {
      await page.goto("about:blank")
      await page.goto("/#/create-edit")
      await fast(page)
      const demo = page.getByTestId("invite-demo")
      // 確かめられない確認（招待は止めない）。押している間に、確認が終わる
      await page.getByRole("group", { name: "入力中の確認（模擬のサーバー）" }).getByRole("radio", { name: "通信の失敗" }).check()
      await server(page, (s) => (s.latency.check = 2500))
      const button = demo.getByTestId("invite-submit")
      const email = `press-${pointer}@example.com`
      await demo.locator("#invite-email").fill(email)
      await expect.poll(async () => (await requests(page, "check-invited-email")).length).toBeGreaterThan(0)
      await expect(demo.getByTestId("invite-email-checking")).toBeVisible()
      const field = demo.locator("[data-slot=field]", { has: page.locator("#invite-email") })
      const { before, release } = await pressInvite(page, pointer)
      const fieldBefore = (await field.boundingBox())!
      // 確認が終わる（Loading が消える。修正の前からある要素）のを待ってから測る。新しい表示は、位置の確認の後に確かめる（独立レビュー L3）
      await expect(demo.getByTestId("invite-email-checking")).toHaveCount(0, { timeout: 10_000 })
      await frames(page, 2)
      const during = (await button.boundingBox())!
      const fieldDuring = (await field.boundingBox())!
      await release()
      expect(during.y, "the invite button moved when the check ended").toBeCloseTo(before.y, 0)
      expect(during.x).toBeCloseTo(before.x, 0)
      expect(fieldDuring.height, "the email field changed its height when the check ended").toBeCloseTo(fieldBefore.height, 0)
      expect(fieldDuring.y).toBeCloseTo(fieldBefore.y, 0)
      await expect(page.locator("[data-slot=toast]", { hasText: `${email} に招待を送りました` })).toBeVisible()
      expect((await requests(page, "invite-member")).map((r) => (r.payload as { email: string }).email)).toContain(email)
      await expect(demo.getByTestId("invite-email-result")).toHaveCount(0)
    }
  })

  // 招待のメールアドレスの規則のエラー（形式）は、Blur で出る（招待する を押した mousedown。タッチでは離した後）。ラベルの行の末尾に
  // 直し方の短い文（誤りの種類ごと。ここでは「@」の後に「.」がない）で示し、全文（例を含む）は入力欄の説明にする。短い文は、以前は
  // 例（「例：you@example.com」）で、全文の例（yamada@example.com）と違っていた（Item 50 PR D。Registry の招待と同じ短い文）。
  // 以前は入力欄の下に 1 行が入り、メールアドレスの項目が 29px 高くなって、押している 招待する が動いた。招待する は押せない間も押せる状態（aria-disabled）のため、押すと Blur が起き、
  // 送信の処理が理由を示して入力欄へフォーカスを移す。以前は disabled（focusableWhenDisabled）で pointerdown が止められ、押しても
  // エラーが出なかった（独立レビュー M3）
  const FORMAT = {
    ja: { short: "「@」の後を確認", full: "メールアドレスの形式が正しくありません（例：yamada@example.com）", notice: "1 項目に修正が必要です" },
    en: { short: "Fix the domain", full: "Enter a valid email address, such as yamada@example.com.", notice: "1 field needs correction" },
  } as const
  for (const locale of ["ja", "en"] as const) {
    test(`invite email (${locale}): pressing 招待する with an invalid address shows the format error without moving the field or the button; focus returns to the address; nothing is sent`, async ({ page, browserName, isMobile }) => {
      for (const pointer of pointersOf(browserName, isMobile)) {
        await page.goto("about:blank")
        await page.goto(locale === "en" ? "/?locale=en#/create-edit" : "/#/create-edit")
        await fast(page)
        const demo = page.getByTestId("invite-demo")
        const input = demo.locator("#invite-email")
        const button = demo.getByTestId("invite-submit")
        await input.fill(`press-${pointer}@example`)
        await expect(input).toBeFocused()
        await expect(input).not.toHaveAttribute("aria-invalid", "true")
        // 招待できない間も押せる状態のまま、押せないことを aria-disabled で伝える
        await expect(button).toHaveAttribute("aria-disabled", "true")
        // Base UI の disabled（data-disabled）は pointerdown を取り消すため、押しても Blur が起きない。使わない
        await expect(button).not.toHaveAttribute("data-disabled")
        const field = demo.locator("[data-slot=field]", { has: page.locator("#invite-email") })
        const { before, release } = await pressInvite(page, pointer)
        const fieldBefore = (await field.boundingBox())!
        const scrollBefore = await page.evaluate(() => window.scrollY)
        if (pointer === "mouse") {
          // マウスでは、押した時点（mousedown）で Blur が起き、エラーが出る
          await expect(input).toHaveAttribute("aria-invalid", "true")
          await frames(page, 2)
          const during = (await button.boundingBox())!
          const fieldDuring = (await field.boundingBox())!
          await release()
          expect(during.y, "the invite button moved while it was pressed").toBeCloseTo(before.y, 0)
          expect(fieldDuring.height, "the email field grew when the format error appeared").toBeCloseTo(fieldBefore.height, 0)
        } else {
          // タッチでは、離した後に Blur が起きる
          await release()
          await expect(input).toHaveAttribute("aria-invalid", "true")
        }
        await frames(page, 2)
        // 押した操作が終わった後、送信の処理は入力欄へフォーカスを移し、入力欄を画面の中央へスクロールする（focusFormControl）。
        // そのため、離した後はページの中の位置（文書の座標）で比べる。押している間は、上で画面の座標で比べている
        const scrollAfter = await page.evaluate(() => window.scrollY)
        const after = (await button.boundingBox())!
        const fieldAfter = (await field.boundingBox())!
        expect(after.y + scrollAfter, "the invite button moved in the page when the format error appeared").toBeCloseTo(before.y + scrollBefore, 0)
        expect(fieldAfter.height, "the email field grew when the format error appeared").toBeCloseTo(fieldBefore.height, 0)
        expect(fieldAfter.y + scrollAfter).toBeCloseTo(fieldBefore.y + scrollBefore, 0)
        // 押した操作は、送らずに理由を示し、入力欄へフォーカスを移す
        await expect(input).toBeFocused()
        await expect(demo.locator("#invite-notice")).toHaveText(FORMAT[locale].notice)
        expect(await requests(page, "invite-member")).toHaveLength(0)
        // 短い文（直し方）はラベルの行の末尾に 1 行で収まり（省略しない）、全文は入力欄の説明。英語の画面に日本語の文を混ぜない。
        // 入力欄の中には、エラーのアイコンだけを置く（Item 50 F1。以前は入力欄の中に文を置き、その幅の分だけ入力の文字の幅が減った）
        const result = demo.getByTestId("invite-email-result")
        await expect(result).toHaveText(FORMAT[locale].short)
        const fitOf = (el: HTMLElement) => {
          const r = el.getBoundingClientRect()
          const label = el.parentElement!.querySelector("[data-slot=field-label]")!.getBoundingClientRect()
          const i = el.closest("[data-slot=field]")!.querySelector("input")!.getBoundingClientRect()
          return {
            labelRow: Math.abs(r.top + r.height / 2 - (label.top + label.height / 2)) <= 1 && r.right <= i.right + 0.5 && r.bottom <= i.top,
            oneLine: r.height <= parseFloat(getComputedStyle(el).lineHeight) + 0.5,
            whole: el.scrollWidth <= el.clientWidth + 0.5,
          }
        }
        expect(await result.evaluate(fitOf), "the short format text fits at the end of the label row on one line").toEqual({ labelRow: true, oneLine: true, whole: true })
        // 320px の幅でも、短い文は 1 行に収まり、省かれない（PR #93 の独立レビュー M1。英語の以前の文「Format: name@example.com」は、
        // 320px で 187px が要り、使える幅は 184px だった）。モバイルの project は、その端末の幅（393px、412px）で上で確かめている
        if (!isMobile) {
          const size = page.viewportSize()!
          await page.setViewportSize({ width: 320, height: 800 })
          await frames(page, 2)
          await expect(result).toHaveText(FORMAT[locale].short)
          expect(await result.evaluate(fitOf), "the short format text fits at the end of the label row on one line at 320 px").toEqual({ labelRow: true, oneLine: true, whole: true })
          await page.setViewportSize(size)
          await frames(page, 2)
        }
        await expect(demo.getByTestId("invite-email-result-icon")).toBeVisible()
        await expect(input).toHaveAccessibleDescription(new RegExp(FORMAT[locale].full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
        if (locale === "en") expect(await input.evaluate((el) => (el.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" "))).not.toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/)
      }
    })
  }

  // 英語の画面の招待の確認の結果（確かめられなかった）は、招待の時に確かめることを文で示す（独立レビュー N3）
  test("English: an invite email that could not be checked says it is checked when you invite", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/create-edit")
    await fast(page)
    await server(page, (s) => (s.checkMode = "fail"))
    const demo = page.getByTestId("invite-demo")
    await demo.locator("#invite-email").fill("unverified@example.com")
    await expect(demo.getByTestId("invite-email-result")).toHaveText("Checked when you invite")
    expect(await demo.getByTestId("invite-email-result").evaluate((el) => el.scrollWidth <= el.clientWidth + 0.5)).toBe(true)
  })

  // 英語の画面の未入力のエラー（顧客コード、会社名、メールアドレス）は、英語の文にする（独立レビュー L4、N3）。文の形は form-state の
  // 既定の文（locale を渡したフォーム）と同じ "Enter the {label}."（PR #108 のレビュー L3。以前は "Enter a customer code" と
  // "Enter the name." が同じページに並んだ）
  test("English: the required errors of the customer code, the company name and the email are English sentences", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/create-edit")
    await fast(page)
    for (const [id, full] of [["#ce-code", "Enter the customer code."], ["#ce-company", "Enter the company name."], ["#ce-email", "Enter the email address."]] as const) {
      const input = page.locator(id)
      await input.fill("x")
      await input.fill("")
      await input.blur()
      await expect(input).toHaveAttribute("aria-invalid", "true")
      await expect(input).toHaveAccessibleDescription(new RegExp(full))
      expect(await input.evaluate((el) => (el.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" "))).not.toMatch(/[぀-ヿ一-鿿]/)
    }
  })

  // PR #108 のレビュー L3：Preview のフォームの英語の未入力のエラーは 1 つの書き方にする。動詞（Enter、Select）で始まり、項目名に冠詞か
  // 所有格（the、a、an、your、at least one）を付け、句点で終える（例："Enter the company name."、"Select a plan."）。以前は
  // "Enter the invoice recipient" と "Enter the name." のように句点の有無が混ざり、Tabs の例は "Enter the invoice recipient"、
  // Patterns Integration のログインは "Enter your password" だった。訳の辞書の「〜を入力してください」「〜を選択してください」「〜を選んでください」の項目と、
  // localizedCopy の日本語と英語の組をすべて確かめる（ほかの辞書が優先して表示に使われない項目も含む。後から使われたときに書き方が戻らないようにする）
  test("English: every required text in the Preview translations is a sentence with an article and a period (PR #108 review L3)", () => {
    const files = [
      "../src/pages/interaction-translations.ts",
      "../src/pages/interaction-quality.ts",
      "../src/pages/interaction-overrides.ts",
      "../src/pages/forms-workflows/forms-copy.ts",
      "../src/pages/system-account/locale.tsx",
      "../src/pages/app-structure/structure-screens.tsx",
    ]
    // 「確認のため、…」（確認の入力）や「」を入力してください」（文の一部）は未入力のエラーではないので、読点、句点、括弧を含むキーは除く。
    // 「〜を 1 つ以上選んでください」も含める（PR #119 のレビューの N1。以前の形は、を の直後に動詞が続くキーだけを拾った）
    const entry = /"([^"」「、。]+を(?: ?1 つ以上)?(?:(?:入力|選択)して|選んで)ください)"(?::\s*|,\s*)"((?:[^"\\]|\\.)*)"/g
    const style = /^(?:Enter|Select) (?:the|a|an|your|at least one) [^.]+\.$/
    const found: string[] = []
    const bad: string[] = []
    for (const file of files) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8")
      for (const [, ja, en] of source.matchAll(entry)) {
        found.push(`${file}: ${ja}`)
        if (!style.test(en)) bad.push(`${file}: ${ja} → ${en}`)
      }
    }
    // 空の照合（パスや正規表現の誤り）で通らないように、既知の項目が含まれることを確かめる
    expect(found).toEqual(expect.arrayContaining([
      "../src/pages/interaction-quality.ts: 請求書の送付先を入力してください",
      "../src/pages/forms-workflows/forms-copy.ts: 顧客コードを入力してください",
      "../src/pages/app-structure/structure-screens.tsx: 会社名を入力してください",
      "../src/pages/interaction-quality.ts: 請求書の送付方法を 1 つ以上選んでください",
    ]))
    expect(found.length).toBeGreaterThan(20)
    expect(bad).toEqual([])
  })

  // PR #119 のレビューの N3：Forms & Workflows のフォームの英語の形式のエラー（入力欄の説明の全文）は、未入力のエラーと同じく句点で
  // 終える（例："Enter digits and hyphens, such as 03-1234-5678."）。以前は句点がなかった。ラベルの行の末尾の短い文（"Enter 7 digits"、
  // "Add \"@\""）は文ではないので、句点を付けない（対象にしない）。日本語の文が「（例：…）」で終わるエラーと、例のない 2 つのエラーを確かめる
  test("English: every format error in the Forms & Workflows copy ends with a period (PR #119 review N3)", () => {
    const source = readFileSync(new URL("../src/pages/forms-workflows/forms-copy.ts", import.meta.url), "utf8")
    const entries = new Map([...source.matchAll(/^\s*"((?:[^"\\]|\\.)*)":\s*"((?:[^"\\]|\\.)*)",?$/gm)].map(([, ja, en]) => [ja, en]))
    const withExample = [...entries.keys()].filter((ja) => /（例：[^）]+）$/.test(ja))
    const checked = [...withExample, "終了日は開始日と同じか、後の日付にしてください", "利用人数は 1〜999 の整数で入力してください"]
    // 空の照合で通らないように、既知のエラーが含まれることを確かめる
    expect(withExample).toEqual(expect.arrayContaining(["電話番号は数字とハイフンで入力してください（例：03-1234-5678）", "郵便番号は 7 桁の数字で入力してください（例：100-0001）"]))
    expect(withExample.length).toBeGreaterThanOrEqual(7)
    const bad = checked.filter((ja) => !/^[A-Z].*[^.]\.$/.test(entries.get(ja) ?? "")).map((ja) => `${ja} → ${entries.get(ja)}`)
    expect(bad).toEqual([])
  })

  // Item 50（独立レビューの残り 4）：郵便番号の形のエラーは、ラベルの行の末尾の短い文と入力欄の中のアイコンで示し、入力欄の下の説明を
  // 入れ替えない。全文は入力欄の説明（sr-only の FieldError）。以前は説明がエラーの文に変わって行の数が変わり（393px の日本語で 1 行から
  // 2 行）、押している契約のプランの Select が 21px 動いた（一覧は開いたまま）。Blur は、プランの Select を押した時点（mousedown）で起きる
  for (const locale of ["ja", "en"] as const) {
    test(`${locale}: a postal-code format error that appears when the plan Select is pressed does not move the Select`, async ({ page, isMobile }) => {
      const FULL = { ja: "郵便番号は 7 桁の数字で入力してください（例：100-0001）", en: "Enter a seven-digit postal code, such as 100-0001." }[locale]
      const SHORT = { ja: "7 桁の数字で入力", en: "Enter 7 digits" }[locale]
      for (const size of isMobile ? [null] : [{ width: 393, height: 852 }, { width: 1280, height: 900 }]) {
        if (size) await page.setViewportSize(size)
        await page.goto("about:blank")
        await page.goto(locale === "en" ? "/?locale=en#/create-edit" : "/#/create-edit")
        await fast(page)
        const zip = page.locator("#ce-zip")
        await zip.fill("12")
        await expect(zip).toBeFocused()
        const trigger = page.getByTestId("ce-plan")
        await trigger.scrollIntoViewIfNeeded()
        await frames(page, 2)
        const before = (await trigger.boundingBox())!
        await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
        await page.mouse.down()
        await expect(zip).toHaveAttribute("aria-invalid", "true")
        await frames(page, 2)
        const during = (await trigger.boundingBox())!
        await page.mouse.up()
        expect(during.y, `the plan Select moved when the postal-code error appeared (${size ? size.width : "project"}px)`).toBeCloseTo(before.y, 0)
        // エラーは、短い文（ラベルの行に 1 行で収まる）、入力欄の中のアイコン、入力欄の説明（全文）で伝える。補完の説明は残す
        const rule = page.getByTestId("ce-zip-rule")
        await expect(rule).toHaveText(SHORT)
        expect(await rule.evaluate((el) => el.scrollWidth <= el.clientWidth + 0.5), "the short text is cut off").toBe(true)
        await expect(page.getByTestId("ce-zip-rule-icon")).toBeVisible()
        await expect(zip).toHaveAccessibleDescription(new RegExp(FULL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
        await expect(page.getByTestId("ce-zip-error")).toHaveClass(/sr-only/)
        // 一覧が開き終わってから閉じる。開く前に Escape を押すと、その後に開いて残る
        await openedOverlay(page.locator("[data-slot=select-content][data-open]"))
        await page.keyboard.press("Escape")
        await expect(page.locator("[data-slot=select-content][data-open]")).toHaveCount(0)
      }
    })
  }

  // Item 50（F1）：招待のメールアドレスの入力欄は、フォーカスがある間、確認中と結果（招待済み、確かめられなかった、問題なし）で末尾の
  // 余白を変えない（入力欄の中にはアイコンだけを置き、短い文はラベルの行に置く）。以前は短い文の幅に合わせて余白を変え（日本語で最大
  // 200px、英語で最大 211px）、その分だけ入力できる文字の幅が減った。WebKit は、フォーカスのある入力欄の余白が変わると、その入力欄が
  // 見えるようにページをスクロールした（独立レビュー F1）。入力欄が画面の外にある状態で結果が届いても、ページはスクロールしない
  test("invite email: the end padding stays while the input has focus, through checking and each result; the page does not scroll to the input", async ({ page }) => {
    await page.goto("/#/create-edit")
    await fast(page)
    const demo = page.getByTestId("invite-demo")
    const input = demo.locator("#invite-email")
    const padding = () => input.evaluate((el) => getComputedStyle(el).paddingInlineEnd)
    /** フォーカスを残したまま、入力欄を画面の外へスクロールする */
    const scrollAway = () =>
      page.evaluate(() => {
        const el = document.getElementById("invite-email")!
        window.scrollTo(0, 0)
        if (el.getBoundingClientRect().top > innerHeight) return true
        window.scrollTo(0, window.scrollY + el.getBoundingClientRect().bottom + 40)
        return el.getBoundingClientRect().bottom < 0
      })
    for (const [email, mode, kind] of [["unverified@example.com", "fail", "unverified"], ["yamada@example.com", "success", "duplicate"], ["new.person@example.com", "success", null]] as const) {
      await server(page, (s) => (s.latency.check = 2500))
      if (mode === "fail") await server(page, (s) => (s.checkMode = "fail"))
      else await server(page, (s) => (s.checkMode = "success"))
      await input.fill(email)
      await expect(input).toBeFocused()
      await expect(demo.getByTestId("invite-email-checking")).toBeVisible()
      const checking = await padding()
      expect(await scrollAway(), "the input could not be scrolled out of view").toBe(true)
      await expect(input).toBeFocused()
      const scrollY = await page.evaluate(() => window.scrollY)
      await expect(demo.getByTestId("invite-email-checking")).toHaveCount(0, { timeout: 10_000 })
      if (kind) await expect(demo.getByTestId("invite-email-result")).toHaveAttribute("data-result", kind)
      else await expect(demo.getByTestId("invite-email-result")).toHaveCount(0)
      await frames(page, 2)
      expect(await padding(), `the end padding changed when the ${kind ?? "valid"} result arrived`).toBe(checking)
      expect(await page.evaluate(() => window.scrollY), `the page scrolled when the ${kind ?? "valid"} result arrived`).toBe(scrollY)
      await expect(input).toBeFocused()
    }
  })

  // requiredMessage のない必須の項目は、form-state の既定の文を使う。英語の画面では、英語の既定の文（locale: "en"）にする。
  // 以前は、英語の項目名を入れた日本語の文（"Nameを入力してください"）をページの翻訳が "Enter name" に組み立て直していた（Item 50 PR B）
  test("English: a required field without its own message shows the English default sentence", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/create-edit")
    await fast(page)
    await page.getByTestId("member-open").click()
    for (const [id, full] of [["#member-name", "Enter the name."], ["#member-email", "Enter the email address."]] as const) {
      const input = page.locator(id)
      await input.fill("x")
      await input.fill("")
      await input.blur()
      await expect(page.getByTestId("member-dialog").locator("[data-slot=field]").filter({ has: input }).locator("[data-slot=field-error]")).toHaveText(full)
    }
  })
})

test.describe("Create & Edit in the app", () => {
  test("create: navigates to the created detail with focus on its heading", async ({ page }) => {
    await openApp(page, "page=customer-new")
    await fillCustomer(page, "new")
    await submitOf(page, "new").click()
    await expect(page.getByTestId("forms-customer")).toBeVisible()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("株式会社テスト")
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
    await expect(page.locator("[data-slot=toast]", { hasText: "株式会社テストを登録しました" })).toBeVisible()
    // 保存した後の移動では、未保存の確認を出さない
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
  })

  test("register and next: clears the form and focuses the first field", async ({ page }) => {
    await openApp(page, "page=customer-new")
    await fillCustomer(page, "new")
    await page.getByRole("button", { name: "登録して次へ" }).click()
    await expect(page.locator("#new-company")).toHaveValue("")
    await expect(page.getByTestId("new-kind")).toBeFocused()
    await expect(page.getByTestId("forms-customer-new")).toBeVisible()
  })

  test("edit from the list returns to the list; edits during saving stay unsaved", async ({ page }) => {
    await openApp(page, "page=customer-edit&id=cu-2&from=detail")
    await hold(page, "save")
    await page.locator("#edit-phone").fill("06-9999-0000")
    await submitOf(page, "edit").click()
    // 保存中（応答を保留している間）に別の項目を変える
    await expect.poll(() => heldCount(page, { kind: "save", key: "update-customer" })).toBe(1)
    await page.locator("#edit-note").fill("保存中の変更")
    await expect(page.locator("#edit-note")).toHaveValue("保存中の変更")
    await hold(page, "save", false)
    expect(await release(page, { kind: "save", key: "update-customer" })).toBe(1)
    // 詳細から開いた編集は、詳細に戻るが、保存中に変えた内容が残るため確認が出る
    // 保存中に変えた内容が残るため、保存の後に移動せず、未保存であることを示す（移動の確認で破棄させない）
    await expect(page.getByTestId("customer-edit-form")).toContainText("保存中に変えた内容は、まだ保存していません")
    await expect(page.getByTestId("forms-customer-edit")).toBeVisible()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(page.locator("#edit-note")).toHaveValue("保存中の変更")
    expect((await requests(page, "update-customer"))[0].payload).toMatchObject({ values: { phone: "06-9999-0000" } })
  })

  test("sticky actions do not hide the focused field", async ({ page }) => {
    await openApp(page, "page=customer-new")
    const actions = page.getByTestId("customer-new-form").locator("[data-slot=form-actions]")
    await expect(actions).toHaveAttribute("data-sticky")
    for (const id of ["#new-email", "#new-zip", "#new-address", "#new-note"]) {
      await page.locator(id).focus()
      await expect(page.locator(id)).toBeFocused()
      await page.waitForTimeout(100)
      // WebKit は、フォーカスを移した後のフレームでスクロールする
      const field = await settledFocusRect(page)
      const bar = await box(actions)
      const typing = await actions.getAttribute("data-typing")
      if (typing === null) expect(field.bottom, id).toBeLessThanOrEqual(bar.y + 1)
    }
  })

  // 通知（Toast）の表示中は、固定した操作ボタンの高さと、スクロールの領域の通知の並びの分の余白（--toast-scroll-padding。
  // AppShellMain は main に、foundation は <html> に設定する）の大きい方を、スクロールの領域の scroll-padding-bottom に使う。
  // ここでは、AppShellMain と Toaster が書き換えないスタイルシートで、スクロールの領域に値を与えて、FormActions の組み合わせ
  // だけを確かめる（余白の値の検品は、Confirmation と App Shell）。
  test("sticky actions: scroll-padding-bottom is the larger of the bar and the toast stack height", async ({ page, isMobile }) => {
    test.skip(isMobile, "操作ボタンを固定するのは 640px 以上")
    await openApp(page, "page=customer-new")
    const actions = page.getByTestId("customer-new-form").locator("[data-slot=form-actions]")
    await expect(actions).toHaveAttribute("data-sticky")
    const padding = () =>
      actions.evaluate((el) => {
        let container: Element = document.scrollingElement ?? document.documentElement
        for (let p = el.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p).overflowY
          if (o === "auto" || o === "scroll") {
            container = p
            break
          }
        }
        container.setAttribute("data-test-scroll-container", "")
        return parseFloat(getComputedStyle(container).scrollPaddingBottom)
      })
    const bar = Math.ceil((await box(actions)).height) + 16
    await expect.poll(padding).toBe(bar)
    const style = await page.addStyleTag({ content: "[data-test-scroll-container] { --toast-scroll-padding: 400px; }" })
    await expect.poll(padding).toBe(400)
    await style.evaluate((el) => (el as Element).remove())
    await expect.poll(padding).toBe(bar)
  })

  test("mobile: sticky actions are not fixed on narrow screens; buttons wrap without breaking their labels", async ({ page, isMobile }) => {
    test.skip(!isMobile, "狭い画面（640px 未満）だけ")
    await openApp(page, "page=customer-new")
    const actions = page.getByTestId("customer-new-form").locator("[data-slot=form-actions]")
    expect(await actions.evaluate((el) => getComputedStyle(el).position)).toBe("static")
    for (const b of await actions.getByRole("button").all()) {
      const h = (await box(b)).height
      expect(h, await b.innerText()).toBeLessThan(56)
    }
  })

  test("touch devices at tablet width: fixed actions are released while typing", async ({ page, isMobile }) => {
    test.skip(!isMobile, "タッチ操作の端末（pointer: coarse）だけ")
    await page.setViewportSize({ width: 800, height: 1000 })
    await openApp(page, "page=customer-new")
    const actions = page.getByTestId("customer-new-form").locator("[data-slot=form-actions]")
    expect(await actions.evaluate((el) => getComputedStyle(el).position)).toBe("sticky")
    await page.locator("#new-company").focus()
    await expect(actions).toHaveAttribute("data-typing")
    expect(await actions.evaluate((el) => getComputedStyle(el).position)).toBe("static")
    await page.locator("#new-company").blur()
    await expect(actions).not.toHaveAttribute("data-typing")
    expect(await actions.evaluate((el) => getComputedStyle(el).position)).toBe("sticky")
  })

  test("detail: sheet edit uses the sheet's own discard confirmation; inline note saves near the field", async ({ page }) => {
    await openApp(page, "page=customer&id=cu-1")
    await page.getByTestId("contact-edit").click()
    const sheet = page.getByTestId("contact-sheet")
    await openedOverlay(sheet)
    await page.locator("#contact-email").fill("new@example.com")
    // 外側のクリックでは閉じない
    await page.mouse.click(10, 10)
    await expect(sheet).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("contact-discard")).toBeVisible()
    // 確認は 1 つだけ（ページの移動の確認と二重にならない）
    await expect(page.getByRole("alertdialog")).toHaveCount(1)
    await page.getByTestId("contact-discard").getByRole("button", { name: "編集を続ける" }).click()
    // 閉じるボタンでも、破棄を確かめる
    await sheet.getByRole("button", { name: "連絡先の変更を閉じる" }).click()
    await expect(page.getByTestId("contact-discard")).toBeVisible()
    await page.getByTestId("contact-discard").getByRole("button", { name: "編集を続ける" }).click()
    await sheet.getByRole("button", { name: "保存する" }).click()
    await expect(sheet).toBeHidden()
    await expect(page.getByTestId("detail-email")).toHaveText("new@example.com")

    await page.getByTestId("inline-note-edit").click()
    await page.getByTestId("inline-note-input").fill("毎月の訪問")
    await page.getByRole("button", { name: "メモを保存" }).click()
    await expect(page.getByTestId("inline-note-value")).toHaveText("毎月の訪問")
    await expect(page.getByTestId("inline-note-edit")).toBeFocused()
  })
})

// ------------------------------------------------------------------ Unsaved Changes
test.describe("Unsaved Changes", { tag: "@webkit" }, () => {
  const sidebarLink = (page: Page, name: string) => page.locator("[data-slot=sidebar]").getByRole("link", { name, exact: true })

  async function goSidebar(page: Page, name: string, isMobile: boolean) {
    if (isMobile) await page.getByRole("button", { name: "メニュー" }).first().click()
    if (isMobile) await openedOverlay(page.locator("[data-slot=sidebar][data-mobile=true]"))
    await sidebarLink(page, name).click()
  }

  test("focus only, or changing and reverting, does not ask", async ({ page, isMobile }) => {
    await openApp(page, "page=settings")
    const name = page.locator("#settings-company-name")
    await name.focus()
    await name.fill("株式会社フロー（仮）")
    await expect(page.getByTestId("settings-company")).toHaveAttribute("data-dirty")
    await name.fill("株式会社フロー")
    await expect(page.getByTestId("settings-company")).not.toHaveAttribute("data-dirty")
    await goSidebar(page, "顧客", isMobile)
    await expect(page.getByTestId("forms-customers")).toBeVisible()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
  })

  test("sidebar navigation asks; keep editing (initial focus and Escape) stays; discard moves without asking again", async ({ page, isMobile }) => {
    await openApp(page, "page=settings")
    await page.locator("#settings-billing-recipient").fill("経理部")
    await goSidebar(page, "顧客", isMobile)
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("「請求先」の変更は保存されていません")
    await expect(dialog.getByRole("button", { name: "編集を続ける" })).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId("forms-settings")).toBeVisible()
    await expect(page.locator("#settings-billing-recipient")).toHaveValue("経理部")
    await goSidebar(page, "顧客", isMobile)
    await dialog.getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("forms-customers")).toBeVisible()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    // 破棄したフォームの登録は残らない（次の移動で確かめない）
    await goSidebar(page, "設定", isMobile)
    await expect(page.getByTestId("forms-settings")).toBeVisible()
    await expect(page.locator("#settings-billing-recipient")).toHaveValue("株式会社フロー 経理部")
    await goSidebar(page, "顧客", isMobile)
    await expect(page.getByTestId("forms-customers")).toBeVisible()
  })

  // 英語の移動の確認の文は、保存の単位の名前を引用符で囲み、結果が不明な単位の文の主語を changes にする（PR #112 の独立レビュー N6。
  // 以前は "Changes to Company information have not been saved. Could not confirm whether Team note were saved."。数が合わず、
  // 名前と文の区切りが分からなかった。forms-app.tsx の UnsavedChangesProvider の英語の文）
  test("English: the leave confirmation quotes the unit names, and the unknown sentence is about changes to the unit (PR #112 review N6)", async ({ page, isMobile }) => {
    await page.goto("/?locale=en#/forms-app?page=settings")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    await fast(page)
    // チームのメモ：自動保存の結果が不明
    await server(page, (s) => (s.autosaveMode = "unknown"))
    await page.getByTestId("autosave-memo").fill("Check renewals on the second business day")
    await expect(page.getByTestId("autosave-status")).toHaveAttribute("data-status", "unknown", { timeout: 4000 })
    // 会社の情報：保存していない変更
    await page.locator("#settings-company-name").fill("Flow Inc. (draft)")
    await expect(page.getByTestId("settings-company")).toHaveAttribute("data-dirty")
    if (isMobile) await page.locator("[data-slot=sidebar-trigger]").first().click()
    if (isMobile) await openedOverlay(page.locator("[data-slot=sidebar][data-mobile=true]"))
    await sidebarLink(page, "Customers").click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await expect(dialog.locator("[data-slot=alert-dialog-description]")).toHaveText(
      "Changes to “Company information” have not been saved. Could not confirm whether changes to “Team note” were saved. Check before leaving.",
    )
  })

  test("multiple forms: saving one keeps the other unsaved; save and move saves all, failure stays", async ({ page, isMobile }) => {
    await openApp(page, "page=settings")
    await page.locator("#settings-company-name").fill("株式会社フロー2")
    await page.locator("#settings-billing-recipient").fill("経理部2")
    await page.getByTestId("settings-company-save").click()
    await expect(page.getByTestId("settings-company")).not.toHaveAttribute("data-dirty")
    await expect(page.getByTestId("settings-billing")).toHaveAttribute("data-dirty")
    await goSidebar(page, "顧客", isMobile)
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("「請求先」の変更")
    await expect(dialog).not.toContainText("会社の情報")
    // 保存に失敗したら移動しない
    await server(page, (s) => (s.saveMode = "fail"))
    await dialog.getByRole("button", { name: "保存して移動" }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId("forms-settings")).toBeVisible()
    await expect(page.locator("#settings-billing-recipient")).toHaveValue("経理部2")
    await server(page, (s) => (s.saveMode = "success"))
    await goSidebar(page, "顧客", isMobile)
    await dialog.getByRole("button", { name: "保存して移動" }).click()
    await expect(page.getByTestId("forms-customers")).toBeVisible()
    expect((await requests(page, "settings-billing")).length).toBe(2)
  })

  test("save and move can be stopped while saving; the form keeps its input", async ({ page, isMobile }) => {
    await openApp(page, "page=settings")
    await hold(page, "save")
    await page.locator("#settings-company-name").fill("移動をやめる")
    await goSidebar(page, "顧客", isMobile)
    const dialog = page.getByRole("alertdialog")
    await dialog.getByRole("button", { name: "保存して移動" }).click()
    // 保存中（応答を保留している間）に、移動をやめる
    await expect.poll(() => heldCount(page, { kind: "save", key: "settings-company" })).toBe(1)
    await dialog.getByRole("button", { name: "移動をやめる" }).click()
    await expect(dialog).toBeHidden()
    // 移動をやめた後で、保存の応答（成功）を返す
    await hold(page, "save", false)
    expect(await release(page, { kind: "save", key: "settings-company" })).toBe(1)
    expect(await server(page, (s) => s.settled.filter((k) => k === "settings-company").length)).toBe(1)
    await expect(page.getByTestId("forms-settings")).toBeVisible()
    await expect(page.getByTestId("settings-company")).not.toHaveAttribute("data-dirty")
  })

  test("edit with an unknown result: checking finds that the values were not saved and allows saving again", async ({ page }) => {
    await openApp(page, "page=customer-edit&id=cu-1&from=list")
    await page.locator("#edit-phone").fill("03-0000-9999")
    await server(page, (s) => (s.saveMode = "unknown"))
    await submitOf(page, "edit").click()
    const error = page.getByTestId("edit-form-error")
    await expect(error).toBeVisible()
    await error.getByRole("button", { name: "保存されたかを確認" }).click()
    await expect(error).toBeHidden()
    await enabled(submitOf(page, "edit"))
    await expect(page.getByTestId("forms-customer-edit")).toBeVisible()
  })

  // D5：結果が不明の間の Focusable Disabled の保存ボタンは、支援技術から理由を確かめられる。押しても保存しない
  test("edit with an unknown result: the focusable disabled save button is described by the reason and does not save", async ({ page, isMobile }) => {
    await openApp(page, "page=customer-edit&id=cu-1&from=list")
    await page.locator("#edit-phone").fill("03-0000-9999")
    await server(page, (s) => (s.saveMode = "unknown"))
    await submitOf(page, "edit").click()
    await expect(page.getByTestId("edit-form-error")).toBeVisible()
    const submit = submitOf(page, "edit")
    await disabled(submit)
    await expect(submit).toHaveAccessibleDescription("保存されたかを確かめると保存できます")
    await expect(page.getByTestId("edit-save-notice")).toHaveText("保存されたかを確かめると保存できます")
    const sent = (await requests(page, "update-customer")).length
    await submit.click({ force: true })
    if (!isMobile) {
      await submit.focus()
      await expect(submit).toBeFocused()
      await page.keyboard.press("Enter")
      await page.keyboard.press("Space")
    }
    await page.locator("#edit-phone").press("Enter")
    // 押せない保存ボタンの操作と Enter では、保存の要求を送らない（requestSubmit も handleSubmit が止める）
    await page.evaluate(() => (document.querySelector("[data-testid=customer-edit-form] form, form[data-testid=customer-edit-form]") as HTMLFormElement | null)?.requestSubmit())
    expect((await requests(page, "update-customer")).length).toBe(sent)
    await disabled(submit)
  })

  test("edit whose response was lost after the server saved: checking confirms every sent field and returns without a dialog", async ({ page }) => {
    await openApp(page, "page=customer-edit&id=cu-1&from=list")
    await page.locator("#edit-phone").fill("03-0000-9999")
    await page.locator("#edit-note").fill("保存の確認")
    await server(page, (s) => (s.saveMode = "throw"))
    await submitOf(page, "edit").click()
    const error = page.getByTestId("edit-form-error")
    await expect(error).toContainText("保存されたかを確かめられていません")
    await error.getByRole("button", { name: "保存されたかを確認" }).click()
    await expect(page.getByTestId("forms-customers")).toBeVisible()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(page.locator("[data-slot=toast]", { hasText: "を保存しました" })).toBeVisible()
  })

  test("save and move is offered only when every unsaved form can be saved", async ({ page, isMobile }) => {
    await openApp(page, "page=settings")
    await page.locator("#settings-billing-email").fill("keiri@")
    await goSidebar(page, "顧客", isMobile)
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("button", { name: "保存して移動" })).toHaveCount(0)
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
  })

  test("browser back and forward ask; cancel keeps the URL and page; discard completes the move", async ({ page }) => {
    await openApp(page, "page=customers")
    await page.getByTestId("customers-new").click()
    await expect(page.getByTestId("forms-customer-new")).toBeVisible()
    const url = page.url()
    await page.locator("#new-company").fill("戻る前の入力")
    await page.evaluate(() => history.back())
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await expect.poll(() => page.url()).toBe(url)
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    await page.waitForTimeout(200)
    expect(page.url()).toBe(url)
    await expect(page.locator("#new-company")).toHaveValue("戻る前の入力")
    await page.evaluate(() => history.back())
    await dialog.getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("forms-customers")).toBeVisible()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    // 進むは、未保存の変更がなければ確かめない
    await page.evaluate(() => history.forward())
    await expect(page.getByTestId("forms-customer-new")).toBeVisible()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
  })

  test("consecutive requests while confirming keep only the latest", async ({ page, isMobile }) => {
    await openApp(page, "page=customers")
    await page.getByTestId("customers-new").click()
    await page.locator("#new-company").fill("入力")
    await goSidebar(page, "設定", isMobile)
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    // 確認中に、ブラウザの戻るで別の移動を求める
    await page.evaluate(() => history.back())
    await page.waitForTimeout(300)
    await expect(page.getByRole("alertdialog")).toHaveCount(1)
    await dialog.getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("forms-customers")).toBeVisible()
  })

  test("navigation during saving waits for the save, then moves", async ({ page, isMobile }) => {
    await openApp(page, "page=settings")
    await hold(page, "save")
    await page.locator("#settings-company-name").fill("保存中に移動")
    await page.getByTestId("settings-company-save").click()
    await expect.poll(() => heldCount(page, { kind: "save", key: "settings-company" })).toBe(1)
    // 保存中（応答を保留している間）に移動を求める
    await goSidebar(page, "顧客", isMobile)
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("保存しています")
    await expect(dialog.getByRole("button", { name: "移動をやめる" })).toBeVisible()
    await expect(page.getByTestId("forms-settings")).toBeVisible()
    // 保存が終わると移動する
    await hold(page, "save", false)
    expect(await release(page, { kind: "save", key: "settings-company" })).toBe(1)
    await expect(page.getByTestId("forms-customers")).toBeVisible()
  })

  test("beforeunload is registered only while there are unsaved changes", async ({ page }) => {
    await openApp(page, "page=settings")
    const prevented = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))
    expect(await prevented()).toBe(false)
    await page.locator("#settings-company-name").fill("変更")
    expect(await prevented()).toBe(true)
    await page.getByTestId("settings-company-save").click()
    await expect(page.getByTestId("settings-company")).not.toHaveAttribute("data-dirty")
    expect(await prevented()).toBe(false)
  })

  test("doc page: two independent forms, tabs inside the form do not ask, drawer asks on Escape", async ({ page }) => {
    await page.goto("/#/unsaved-changes")
    await fast(page)
    const app = page.getByTestId("uc-app")
    await page.locator("#uc-name-input").fill("佐藤")
    await app.getByRole("tab", { name: "補足" }).click()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await app.getByRole("button", { name: "一覧" }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("「表示名」の変更")
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("uc-log")).toContainText("「一覧」への移動を取りやめました")
    // 狭い幅では、いま閉じた確認の「編集を続ける」と同じ位置に来る。人より速い押下は止まるため、キーボードで保存する
    await page.getByTestId("uc-name-save").press("Enter")
    await expect(page.getByTestId("uc-name")).not.toHaveAttribute("data-dirty")
    await app.getByRole("button", { name: "一覧" }).click()
    await expect(app).toHaveAttribute("data-page", "list")

    await page.getByTestId("uc-drawer-open").click()
    await page.getByTestId("uc-drawer-note").fill("メモ")
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("uc-drawer-discard")).toBeVisible()
    await page.getByTestId("uc-drawer-discard").getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("uc-drawer")).toBeHidden()
  })

  // D2：確認の表示中にワークスペースが変わったら、確認を閉じる。「変更を破棄」で前のワークスペースの移動先へ移動させない
  test("a workspace change while the confirmation is shown closes it without moving to the old workspace", async ({ page, isMobile }) => {
    await openApp(page, "page=customer-edit&id=cu-1&from=list")
    await page.locator("#edit-phone").fill("03-0000-9999")
    await goSidebar(page, "契約", isMobile)
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    // 別のタブでのワークスペースの切り替え（モーダルの背後のボタンのため、DOM から押す）
    await page.evaluate(() => (document.querySelector("[data-testid=external-ws-kyushu]") as HTMLButtonElement).click())
    await expect(page.getByTestId("forms-main")).toHaveAttribute("data-ws", "kyushu")
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId("forms-customers")).toBeVisible()
    expect(new URLSearchParams(page.url().split("?")[1]).get("ws")).toBe("kyushu")
    expect(new URLSearchParams(page.url().split("?")[1]).get("page")).toBe("customers")
  })

  // D3：認可の失効では、未保存の変更を確かめずに移動し、beforeunload も出さない。利用者の操作によるログアウトは確かめる
  test("authorization loss moves without asking and removes beforeunload; a normal sign-out still asks", async ({ page, isMobile }) => {
    await openApp(page, "page=customer-edit&id=cu-1&from=list")
    await page.locator("#edit-phone").click()
    await page.keyboard.type("1")
    if (isMobile) await page.getByRole("button", { name: "メニュー" }).first().click()
    if (isMobile) await openedOverlay(page.locator("[data-slot=sidebar][data-mobile=true]"))
    await page.locator("[data-slot=sidebar]").getByRole("button", { name: /佐藤/ }).click()
    await page.getByRole("menuitem", { name: "ログアウト" }).click({ scroll: "none" })
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId("forms-customer-edit")).toBeVisible()

    // サーバーが 401 を返した場合の処理を再現する（狭い画面では Sidebar の Sheet が残るため、DOM から押す）
    await page.evaluate(() => (document.querySelector("[data-testid=session-expired]") as HTMLButtonElement).click())
    await expect(page.getByTestId("forms-signed-out")).toBeVisible()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    const dialogs: string[] = []
    page.on("dialog", (d) => {
      dialogs.push(d.type())
      void d.dismiss()
    })
    await page.close({ runBeforeUnload: true })
    await expect.poll(() => page.isClosed()).toBe(true)
    expect(dialogs).toEqual([])
  })
})

// ------------------------------------------------------------------ Confirmation
test.describe("Confirmation", { tag: "@webkit" }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/#/confirmation")
    await fast(page)
  })

  test("confirm dialog: safe initial focus, Enter cancels, Escape cancels, outside click does not close", async ({ page }) => {
    await page.getByTestId("confirm-send-open").click()
    const dialog = page.getByTestId("confirm-send")
    await expect(dialog).toContainText("3件の請求書を送信しますか？")
    await expect(dialog.getByRole("button", { name: "キャンセル" })).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(dialog).toBeHidden()
    await page.getByTestId("confirm-send-open").click()
    await page.mouse.click(5, 5)
    await expect(dialog).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(page.locator("[data-slot=toast]", { hasText: "送信しました" })).toHaveCount(0)
  })

  test("normal and destructive variants; failure keeps the dialog and allows retry", async ({ page }) => {
    await page.getByTestId("confirm-delete-open").click()
    const del = page.getByTestId("confirm-delete")
    await expect(del).toHaveAttribute("data-variant", "destructive")
    await expect(del.getByRole("button", { name: "担当者を削除" })).toHaveAttribute("data-slot", "alert-dialog-action")
    await page.keyboard.press("Escape")
    await server(page, (s) => (s.actionMode = "fail"))
    await page.getByTestId("confirm-send-open").click()
    const send = page.getByTestId("confirm-send")
    await expect(send).toHaveAttribute("data-variant", "default")
    await send.getByRole("button", { name: "3件を送信" }).click()
    await expect(send.locator("[data-slot=confirm-action-error]")).toContainText("もう一度送信できます")
    await server(page, (s) => (s.actionMode = "success"))
    await send.getByRole("button", { name: "もう一度送信" }).click()
    await expect(send).toBeHidden()
    await expect(page.locator("[data-slot=toast]", { hasText: "3件の請求書を送信しました" })).toBeVisible()
  })

  test("type-to-confirm: disabled until the name matches; Enter in the field does nothing", async ({ page }) => {
    await page.getByTestId("confirm-workspace-open").click()
    const dialog = page.getByTestId("confirm-workspace")
    const input = dialog.getByRole("textbox")
    await expect(input).toBeFocused()
    const run = dialog.getByRole("button", { name: "ワークスペースを削除" })
    await expect(run).toBeDisabled()
    await input.fill("九州")
    await expect(dialog).toContainText("入力した文字が一致していません")
    await input.press("Enter")
    await expect(dialog).toBeVisible()
    await input.fill("九州支店")
    await expect(run).toBeEnabled()
    await input.press("Enter")
    await expect(dialog).toBeVisible()
    await run.click()
    await expect(dialog).toBeHidden()
  })

  // 2 件をアーカイブし、1 件目だけを Toast から元に戻し、2 件目の取り消しを失敗させる（失敗の通知が表示されるまで）
  async function undoOneAndFailTheOther(page: Page) {
    const ex = page.getByTestId("undo-example")
    const toasts = page.locator("[data-slot=toast]")
    await ex.getByRole("button", { name: "アーカイブ" }).nth(0).click()
    await expect(toasts.filter({ hasText: "「見積もりの送付」をアーカイブしました" })).toBeVisible()
    await ex.getByRole("button", { name: "アーカイブ" }).nth(0).click()
    await expect(toasts.filter({ hasText: "「見積もりの送付」をアーカイブしました" })).toBeVisible()
    await expect(toasts.filter({ hasText: "「契約書の確認」をアーカイブしました" })).toBeVisible()
    // 1 つ目の操作だけを取り消す
    await clickAccepted(toasts.filter({ hasText: "「見積もりの送付」をアーカイブしました" }).getByRole("button", { name: "元に戻す" }))
    await expect(toasts.filter({ hasText: "「見積もりの送付」を元に戻しました" })).toBeVisible()
    await expect(ex.locator("li", { hasText: "見積もりの送付" }).first()).toBeVisible()
    await expect(ex).toContainText("アーカイブ済み")
    await server(page, (s) => (s.undoMode = "fail"))
    await clickAccepted(toasts.filter({ hasText: "「契約書の確認」をアーカイブしました" }).getByRole("button", { name: "元に戻す" }))
    await expect(toasts.filter({ hasText: "元に戻せませんでした" })).toBeVisible()
    return { ex, restore: ex.getByRole("button", { name: "元に戻す" }) }
  }

  // アーカイブの前の一覧（「アーカイブ」のボタンがある一覧）の項目
  const mainItem = (ex: Locator, name: string) => ex.locator(":scope > ul > li", { hasText: name })

  test("undo: each toast undoes its own action; undo failure is reported; the archived list remains", async ({ page }) => {
    const { ex, restore } = await undoOneAndFailTheOther(page)
    await expect(mainItem(ex, "契約書の確認")).toHaveCount(0)
    // Toast が消えても、アーカイブ済みの一覧から戻せる。
    // 狭い画面では Toast の並びがアーカイブ済みの一覧を覆うため、利用者と同じく、通知を閉じてから押す（次の test を参照）
    await closeToasts(page)
    await restore.click()
    await expect(ex).not.toContainText("アーカイブ済み")
    // 戻した項目は、アーカイブの前の一覧に戻る
    await expect(mainItem(ex, "契約書の確認")).toHaveCount(1)
    await expect(mainItem(ex, "契約書の確認").getByRole("button", { name: "アーカイブ" })).toBeVisible()
  })

  // 回帰の検品（item 36。PR #95 の CI、run 49471997887 の [webkit-mobile]）。CI（Linux の WebKit、393×659）では、アーカイブ済みの
  // 一覧の「元に戻す」の中央（y 464.8）が、成功の通知（下端 461）と失敗の通知（上端 469）の間の 8px のすき間にあり、ボタンの残りは
  // 2 つの通知に覆われていた。失敗の通知の表示の直後（成功の通知が上へ動く動きの終わりの間）に押し、ボタンの click は発生しなかった。
  // trace では、押す間に通知の data-expanded（ポインターの出入りで付け外しされる）が外れて付き直した。ポインターが押す間に通知に
  // 入ったと推測しているが、イベントごとの対象は記録になく、ローカルでは再現していない。
  // この test は、通知に覆われていた位置を page.mouse で押す（Playwright の確認とスクロールを通さず、利用者が見えている位置を
  // 押すのと同じ）。この test から閉じる手順（closeToasts）を除くと、押下が通知に届き（pressedOnTarget が [false, false]）、戻らない。
  // PR #97 までの test は restore.click() で押していた。Playwright の locator の操作は、止まった通知の重なりを見つけるとスクロールして
  // やり直すため、閉じる手順がなくても通ることがある。
  test("undo at 393×659: the toasts cover the archived list until they are closed; a press where a toast was reaches the button", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    const { ex, restore } = await undoOneAndFailTheOther(page)
    // 製品の配置（この test の前提）：通知の並びが動き終わった後も、アーカイブ済みの一覧の「元に戻す」の一部を覆う。
    // 製品が重ならない配置に変わった場合は、この test を見直す
    await toastsSettled(page)
    expect(await toastsOver(restore)).toBeGreaterThan(0)
    const covered = await coveredPoint(restore)
    expect(covered, "通知に覆われた「元に戻す」の位置").not.toBeNull()
    const origin = (await restore.boundingBox())!
    const offset = { x: covered!.x - origin.x, y: covered!.y - origin.y }
    await closeToasts(page)
    // 閉じる前に通知が覆っていた位置（ボタンの枠の中の同じ位置）を押す
    const b = (await restore.boundingBox())!
    await recordPress(restore)
    await page.mouse.click(b.x + offset.x, b.y + offset.y)
    expect(await pressedOnTarget(page)).toEqual([true, true])
    await expect(ex).not.toContainText("アーカイブ済み")
    await expect(mainItem(ex, "契約書の確認")).toHaveCount(1)
  })

  // 通知の表示中に、キーボードでフォーカスを移した要素が通知の並びの下に隠れない（WCAG 2.2 の 2.4.11。independent review の
  // 指摘 1）。Toaster が通知の並びの高さを --toast-stack-height に設定し（40rem 未満の画面）、foundation が文書の
  // scroll-padding-bottom に使う。
  // 修正の前は、フォーカスを移しても文書はスクロールせず、ボタンは通知の下に残った（WebKit では 27 か所のどこも見えなかった）。
  test("undo at 393×659: keyboard focus on the archived list's 元に戻す is scrolled above the toasts without a layout change", async ({ page, browserName }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    const { ex, restore } = await undoOneAndFailTheOther(page)
    await toastsSettled(page)
    // 前提：フォーカスを移す前は、通知の並びが「元に戻す」を覆う
    expect(await toastsOver(restore)).toBeGreaterThan(0)
    const layout = () => restore.evaluate((el) => ({ top: Math.round(el.getBoundingClientRect().top + window.scrollY), height: document.documentElement.scrollHeight }))
    const before = await layout()
    // 直前の操作（アーカイブの前の一覧の最後のボタン）にスクロールせずにフォーカスを置き、Tab で「元に戻す」へ移る
    await ex.getByRole("button", { name: "アーカイブ" }).last().evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    // WebKit は、Tab だけではボタンへ移らない（Safari の既定）
    await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab")
    await expect(restore).toBeFocused()
    // フォーカスの移動と同時にスクロールする。通知を 2 件表示したまま、通知はボタンに重ならない
    // （待たずに確かめる。待つと、修正の前でも、成功の通知が閉じてから重ならなくなる）
    await expect(page.locator("[data-slot=toast]")).toHaveCount(2)
    expect(await toastsOver(restore)).toBe(0)
    expect((await restore.boundingBox())!.y).toBeGreaterThanOrEqual(0)
    // 配置は変わらない（文書の中の位置と、文書の高さが同じ。変わったのはスクロールの位置だけ）
    expect(await layout()).toEqual(before)
    // 通知を表示している間の --toast-stack-height は、画面の下端から最も上の通知の上端までの高さ + 8px
    const stack = await page.evaluate(() => {
      const tops = [...document.querySelectorAll("[data-slot=toast]")].map((t) => t.getBoundingClientRect().top)
      return {
        expected: document.documentElement.clientHeight - Math.min(...tops) + 8,
        value: parseFloat(document.documentElement.style.getPropertyValue("--toast-stack-height")),
        padding: parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom),
      }
    })
    // 値は切り上げた px。通知の高さは整数の offsetHeight で数えるため、実際の位置との差は 1.5px 未満
    expect(Math.abs(stack.value - stack.expected)).toBeLessThan(1.5)
    expect(stack.padding).toBe(stack.value)
    // Enter で戻せる
    await page.keyboard.press("Enter")
    await expect(ex).not.toContainText("アーカイブ済み")
    await expect(mainItem(ex, "契約書の確認")).toHaveCount(1)
    // 通知がなくなると、--toast-stack-height を外し、scroll-padding-bottom は 0 に戻る
    await closeToasts(page)
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--toast-stack-height"))).toBe("")
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingBottom)).toBe("0px")
  })

  test("undo expires with its window: the toast closes and undo is no longer offered", async ({ page }) => {
    await page.clock.install()
    await page.goto("/#/confirmation")
    await fast(page)
    const ex = page.getByTestId("undo-example")
    await ex.getByRole("button", { name: "アーカイブ" }).first().click()
    await page.clock.runFor(500)
    const toast = page.locator("[data-slot=toast]", { hasText: "アーカイブしました" })
    await expect(toast).toBeVisible()
    await page.clock.runFor(8600)
    await expect(toast).toHaveCount(0)
    await expect(ex).toContainText("アーカイブ済み")
  })

  test("bulk delete in the app (Data Table and the selection bar): a target change needs explicit re-confirmation; the dialog closes at start; one request", async ({ page }) => {
    await openApp(page, "page=customers")
    await page.evaluate(() => (window.__fdFormsChangeWhileConfirm = true))
    const rows = page.getByTestId("forms-customers").locator("tbody tr[data-row-id]")
    await expect(rows).toHaveCount(5)
    for (const i of [0, 1, 2]) await rows.nth(i).getByRole("checkbox").click()
    await page.getByTestId("customers-delete-selected").click()
    const dialog = page.getByTestId("customers-delete-dialog")
    await expect(dialog).toContainText("3件の顧客を削除しますか？")
    // 確認の表示中に、選んだ行の 1 件が選択から外れる：変わったことを示し、確かめるまで実行できない
    await expect(dialog.locator("[data-slot=confirm-action-changed]")).toBeVisible({ timeout: 4000 })
    await expect(dialog).toContainText("2件の顧客を削除しますか？")
    const run = dialog.getByRole("button", { name: "2件を削除" })
    await expect(run).toBeDisabled()
    await dialog.getByRole("button", { name: "変更後の内容を確かめました" }).click()
    await run.click()
    // 一括の操作は、実行を始めた時点で確認を閉じ、進捗と結果を一覧の上に示す
    await expect(dialog).toBeHidden()
    await expect(page.locator("[data-slot=toast]", { hasText: "2件の顧客を削除しました" })).toBeVisible()
    const reqs = await requests(page, "delete")
    expect(reqs).toHaveLength(1)
    expect(reqs[0].payload).toMatchObject({ ids: ["cu-2", "cu-3"], ws: "hq" })
  })

})

// ------------------------------------------------------------------ Multi-step Workflow
test.describe("Multi-step Workflow", { tag: "@webkit" }, () => {
  const next = (page: Page) => page.getByTestId("ms-next")
  const heading = (page: Page) => page.getByTestId("ms-heading")

  async function toTerms(page: Page) {
    await choose(page, page.locator("#ms-contractType"), "新規の契約")
    await next(page).click()
    await choose(page, page.locator("#ms-customerId"), /株式会社山田商事/)
    await next(page).click()
    await expect(heading(page)).toHaveText("契約の内容")
  }

  test.beforeEach(async ({ page }) => {
    await page.goto("/#/multi-step")
    await fast(page)
  })

  test("unknown total before the branch; next disabled until complete; heading focus after moving", async ({ page, isMobile }) => {
    const stepper = page.getByTestId("ms-stepper")
    if (isMobile) await expect(stepper.locator("[data-slot=stepper-narrow]")).toContainText("ステップ 1")
    await expect(stepper).toContainText("この後の手順は、選んだ内容で決まります")
    await expect(stepper).not.toContainText("/ ")
    await disabled(next(page))
    await expect(page.getByTestId("ms-notice")).toContainText("次へ進めます")
    await choose(page, page.locator("#ms-contractType"), "新規の契約")
    await enabled(next(page))
    if (isMobile) await expect(stepper.locator("[data-slot=stepper-narrow]")).toContainText("ステップ 1 / 5")
    await next(page).click()
    await expect(heading(page)).toHaveText("顧客")
    await expect(heading(page)).toBeFocused()
    if (isMobile) {
      // 狭い領域の簡易の表示は、番号と総数だけを示す（直後の見出しと同じ名前を重ねない。currentLabel="hidden"）
      const current = stepper.locator("[data-slot=stepper-narrow] [data-slot=stepper-current]")
      await expect(current.locator(":scope > span:not(.sr-only)")).toHaveText(["ステップ 2 / 5"])
      // D11：一覧を閉じている間も、支援技術には現在のステップの名前を伝える（aria-current の要素が隠れるため）
      await expect(current.locator(":scope > .sr-only")).toHaveText("（現在のステップ：顧客）")
      await expect(current).toHaveText("ステップ 2 / 5（現在のステップ：顧客）")
    } else await expect(stepper.locator("[data-slot=stepper-wide] li[aria-current=step]")).toContainText("顧客")
  })

  test("back keeps values; completed steps are direct links, unreached ones are not", async ({ page, isMobile }) => {
    test.skip(isMobile, "横型の Stepper で確かめる（モバイルは簡易の表示）")
    await toTerms(page)
    await page.locator("#ms-seats").fill("12")
    await page.getByTestId("ms-back").click()
    await expect(heading(page)).toHaveText("顧客")
    const stepper = page.getByTestId("ms-stepper")
    await stepper.getByRole("button", { name: /契約の種類/ }).click()
    await expect(heading(page)).toHaveText("契約の種類")
    // 未到達のステップ（支払い）はボタンではない
    await expect(stepper.getByRole("button", { name: /支払い/ })).toHaveCount(0)
    await stepper.getByRole("button", { name: /契約の内容/ }).click()
    await expect(heading(page)).toHaveText("契約の内容")
    await expect(page.locator("#ms-seats")).toHaveValue("12")
  })

  test("a change in an earlier step marks only the dependent step for review", async ({ page, isMobile }) => {
    test.skip(isMobile, "横型の Stepper で確かめる")
    await toTerms(page)
    await choose(page, page.locator("#ms-plan"), /^ライト/)
    await page.locator("#ms-seats").fill("5")
    await page.locator("#ms-start").fill("2026-12-01")
    await next(page).click()
    await choose(page, page.locator("#ms-payment"), "クレジットカード")
    await page.locator("#ms-cardHolder").fill("YAMADA TARO")
    await next(page).click()
    await expect(heading(page)).toHaveText("確認")
    await page.getByRole("button", { name: "契約の内容を変更" }).click()
    await choose(page, page.locator("#ms-plan"), /^エンタープライズ/)
    const stepper = page.getByTestId("ms-stepper").locator("[data-slot=stepper-wide]")
    await expect(stepper.locator("li[data-status=needs-review]")).toContainText("支払い")
    await expect(stepper.locator("li[data-status=needs-review]")).toContainText("要確認")
    // 無関係な入力は残る
    await expect(page.locator("#ms-seats")).toHaveValue("5")
    // 要確認のステップを飛ばして、確認へは移れない
    await expect(stepper.getByRole("button", { name: /^確認/ })).toHaveCount(0)
    await next(page).click()
    await expect(page.getByTestId("ms-payment-error")).toContainText("請求書での支払いだけです")
  })

  test("branching: renewal has no payment step; review edits return to the step; submit fails then succeeds once", async ({ page }) => {
    await choose(page, page.locator("#ms-contractType"), "契約の更新")
    await next(page).click()
    await expect(heading(page)).toHaveText("更新する契約")
    await choose(page, page.locator("#ms-renewalOf"), /K-1001/)
    await next(page).click()
    await choose(page, page.locator("#ms-plan"), /^スタンダード/)
    await page.locator("#ms-seats").fill("20")
    await page.locator("#ms-start").fill("2027-04-01")
    await next(page).click()
    await expect(heading(page)).toHaveText("確認")
    const review = page.getByTestId("ms-review")
    await expect(review).not.toContainText("支払い")
    await expect(review).toContainText("20 人")
    await server(page, (s) => (s.saveMode = "fail"))
    await page.getByTestId("ms-submit").click()
    await expect(page.getByRole("alert").filter({ hasText: "契約を登録できませんでした" })).toBeVisible()
    await expect(review).toContainText("20 人")
    await server(page, (s) => (s.saveMode = "success"))
    await page.getByTestId("ms-submit").dblclick()
    await expect(page.getByTestId("ms-done")).toBeVisible()
    expect(await requests(page, "submit-contract")).toHaveLength(2)
    const payload = (await requests(page, "submit-contract"))[1].payload as Record<string, unknown>
    expect(payload).not.toHaveProperty("payment")
    expect(payload).not.toHaveProperty("customerId")
  })

  test("leaving mid-way asks in the app; the draft can be saved first", async ({ page, isMobile }) => {
    await openApp(page, "page=contract-new")
    await choose(page, page.locator("#contract-contractType"), "新規の契約")
    if (isMobile) await page.getByRole("button", { name: "メニュー" }).first().click()
    if (isMobile) await openedOverlay(page.locator("[data-slot=sidebar][data-mobile=true]"))
    await page.locator("[data-slot=sidebar]").getByRole("link", { name: "顧客", exact: true }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("「契約の登録」の変更は保存されていません")
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    await page.getByRole("button", { name: "下書きを保存" }).click()
    await expect(page.getByText(/に下書きを保存しました/)).toBeVisible()
    if (isMobile) await page.getByRole("button", { name: "メニュー" }).first().click()
    if (isMobile) await openedOverlay(page.locator("[data-slot=sidebar][data-mobile=true]"))
    await page.locator("[data-slot=sidebar]").getByRole("link", { name: "顧客", exact: true }).click()
    await expect(page.getByTestId("forms-customers")).toBeVisible()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
  })

  // Item 43：確認中は入力欄の中の Loading で示し、次へ の近く（SaveBlockerNotice）に行を出さない（結果が届いて行が消えると、
  // 理由がボタンの上にある狭い配置でボタンが動くため）。「利用人数を確認しています」は支援技術にだけ伝える
  test("while the seats are checked, a Loading is shown inside the input and no checking line is drawn near Next; the end padding stays while the input has focus", async ({ page }) => {
    await toTerms(page)
    await choose(page, page.locator("#ms-plan"), /^ライト/)
    await server(page, (s) => (s.latency.check = 2500))
    const seats = page.locator("#ms-seats")
    await seats.fill("8")
    await expect(page.getByTestId("ms-seats-checking")).toBeVisible()
    const drawn = () => page.getByTestId("ms-notice").evaluate((el) => [...el.querySelectorAll("p")].filter((p) => p.getBoundingClientRect().height > 1 && /確認しています/.test(p.textContent ?? "")).length)
    expect(await drawn()).toBe(0)
    await expect(seats).toBeFocused()
    const padding = () => seats.evaluate((el) => getComputedStyle(el).paddingInlineEnd)
    const checking = await padding()
    await expect(page.getByTestId("ms-seats-checking")).toHaveCount(0, { timeout: 10_000 })
    // フォーカスがある間は、確認が終わっても末尾の余白を変えない（WebKit は、フォーカスのある入力欄の余白が変わると、その入力欄へ
    // スクロールする。forms.md）
    await expect(seats).toBeFocused()
    expect(await padding(), "the end padding changed when the check ended").toBe(checking)
  })

  test("a failed seats check blocks the step and can be checked again", async ({ page }) => {
    await toTerms(page)
    await server(page, (s) => (s.checkMode = "fail"))
    await choose(page, page.locator("#ms-plan"), /^ライト/)
    await page.locator("#ms-seats").fill("8")
    await expect(page.getByTestId("ms-seats-result")).toHaveText("確かめられませんでした")
    await expect(page.getByTestId("ms-notice")).toContainText("利用人数を確かめられませんでした")
    await expect(next(page)).toHaveAttribute("aria-disabled", "true")
    await server(page, (s) => (s.checkMode = "success"))
    // 確かめ直すボタンは、入力欄の中の、アイコンだけのボタン（名前は aria-label）。キーボードで押すと消え（確認中）、フォーカスは
    // 利用人数の入力欄へ移る（<body> に落とさない）
    const recheck = page.getByTestId("ms-seats-recheck")
    await expect(recheck).toHaveAccessibleName("利用人数をもう一度確かめる")
    await recheck.focus()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("ms-seats-result")).toHaveCount(0)
    await expect(recheck).toHaveCount(0)
    await expect(page.locator("#ms-seats")).toBeFocused()
    await expect(page.getByTestId("ms-notice")).not.toContainText("確かめられませんでした")
  })

  // Item 50（O2）：利用人数の確認中と、確かめられなかったことは、場所を取らない読み上げの領域（role="status"、常に置き、文だけを変える）で
  // 伝える。以前は、確認中を伝える領域がなく（入力欄の中の Loading だけ）、確かめられなかった文は、表示と同時に挿入する role="status" で、
  // 読み上げられない場合があった（独立レビューの O2）
  test("the seats check is announced by a status region that is always present: checking, then could not check", async ({ page }) => {
    await toTerms(page)
    await choose(page, page.locator("#ms-plan"), /^ライト/)
    const region = page.getByTestId("ms-seats-check-status")
    await expect(region).toHaveAttribute("role", "status")
    await expect(region).toHaveText("")
    expect(await region.evaluate((el) => el.getBoundingClientRect().height <= 1), "the status region takes space").toBe(true)
    await server(page, (s) => (s.latency.check = 2500))
    await server(page, (s) => (s.checkMode = "fail"))
    const seats = page.locator("#ms-seats")
    await seats.fill("8")
    await expect(page.getByTestId("ms-seats-checking")).toBeVisible()
    await expect(region).toHaveText("利用人数を確かめています")
    await expect(seats).toHaveAccessibleDescription(/利用人数を確かめています/)
    await expect(region).toHaveText(/^利用人数を確かめられませんでした。/, { timeout: 10_000 })
    // 画面に見える短い文は、2 つ目の読み上げの領域にしない（同じ内容を 2 回読み上げない）
    await expect(page.getByTestId("ms-seats-result")).toHaveText("確かめられませんでした")
    await expect(page.getByTestId("ms-seats-result")).toHaveAttribute("aria-hidden", "true")
    await expect(page.getByTestId("ms-seats-result")).not.toHaveAttribute("role", "status")
  })

  // Item 50：利用人数の確認の結果（確かめられなかった、プランの上限を超える）と入力の規則のエラーは、ラベルの行の末尾の短い文と入力欄の中の
  // アイコンで示し、入力欄の下に文を出し入れしない。以前は入力欄の下に 1〜2 行が入り、下の開始日の入力欄と「次へ」が 393px で 50px、
  // 1280px で 29px 動いた（確かめられなかった場合は結果が届いた時点。上限を超える場合は、以前は Blur の時点で、form-state の変更の後は
  // 結果が届いた時点）。規則のエラーは、開始日を押した時点（mousedown の Blur）で現れる。確かめられなかった場合の確かめ直すボタンは、
  // 入力欄の中の末尾に置く（PR #93 のレビュー。以前は入力欄の右に加え、320px では次の行に送られた）
  test("the seats check results and rule errors do not move the start date or Next; they are shown in the label row and the input", async ({ page, isMobile }) => {
    test.setTimeout(120_000)
    for (const size of isMobile ? [null] : [{ width: 320, height: 640 }, { width: 393, height: 852 }, { width: 1280, height: 900 }]) {
      if (size) await page.setViewportSize(size)
      for (const [value, mode, kind, full] of [
        ["8", "fail", "failed", /^利用人数を確かめられませんでした。/],
        ["12", "success", "limit", /ライト（月額 9,800円）の利用人数は 10 人までです/],
        ["0", "success", "format", /利用人数は 1〜999 の整数で入力してください/],
      ] as const) {
        await page.goto("about:blank")
        await page.goto("/#/multi-step")
        await fast(page)
        await toTerms(page)
        await choose(page, page.locator("#ms-plan"), /^ライト/)
        await server(page, (s) => (s.latency.check = 1500))
        if (mode === "fail") await server(page, (s) => (s.checkMode = "fail"))
        const seats = page.locator("#ms-seats")
        const start = page.locator("#ms-start")
        await seats.fill(value)
        if (kind !== "format") await expect(page.getByTestId("ms-seats-checking")).toBeVisible()
        await start.scrollIntoViewIfNeeded()
        const before = { start: (await start.boundingBox())!.y, next: (await next(page).boundingBox())!.y }
        if (kind === "format") {
          // 開始日を押す（mousedown で利用人数から離れ、規則のエラーが現れる）。押している間の位置を測る
          const box = (await start.boundingBox())!
          await page.mouse.move(box.x + 24, box.y + box.height / 2)
          await page.mouse.down()
          await expect(seats).toHaveAttribute("aria-invalid", "true")
        } else {
          await expect(page.getByTestId("ms-seats-checking")).toHaveCount(0, { timeout: 10_000 })
          await expect(seats).toBeFocused()
        }
        await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
        const after = { start: (await start.boundingBox())!.y, next: (await next(page).boundingBox())!.y }
        if (kind === "format") await page.mouse.up()
        const at = `${kind}, ${size ? size.width : "project"}px`
        expect(after.start, `the start date moved (${at})`).toBeCloseTo(before.start, 0)
        expect(after.next, `Next moved (${at})`).toBeCloseTo(before.next, 0)
        // 短い文（ラベルの行に 1 行で収まる）、入力欄の中のアイコン（上限と規則のエラー）、全文（入力欄の説明）
        const short = page.getByTestId("ms-seats-result")
        await expect(short).toHaveAttribute("data-result", kind)
        expect(await short.evaluate((el) => el.scrollWidth <= el.clientWidth + 0.5), `the short text is cut off (${at})`).toBe(true)
        if (kind === "failed") {
          // 確かめ直すボタンは、入力欄の中にある
          const [button, input] = [(await page.getByTestId("ms-seats-recheck").boundingBox())!, (await seats.boundingBox())!]
          expect(
            button.x >= input.x - 0.5 && button.x + button.width <= input.x + input.width + 0.5 && button.y >= input.y - 0.5 && button.y + button.height <= input.y + input.height + 0.5,
            `the recheck button is outside the input (${at})`
          ).toBe(true)
        } else await expect(page.getByTestId("ms-seats-result-icon")).toBeVisible()
        await expect(seats).toHaveAttribute("aria-invalid", "true")
        await expect(seats).toHaveAccessibleDescription(full)
      }
    }
  })

  // 確かめられなかった場合の文は、form-state が locale の言語で作る（Item 50 PR B）。以前の英語の画面は、英語の項目名を入れた
  // 日本語の文をページの翻訳が組み立て直し、"Could not check Number of users right now. Check your connection and try again." だった
  test("English: a failed seats check is described in an English sentence", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/multi-step")
    await fast(page)
    await server(page, (s) => (s.checkMode = "fail"))
    await choose(page, page.locator("#ms-contractType"), "New contract")
    await next(page).click()
    await choose(page, page.locator("#ms-customerId"), /^C-0001 /)
    await next(page).click()
    await expect(heading(page)).toHaveText("Contract details")
    await choose(page, page.locator("#ms-plan"), /^Light/)
    await page.locator("#ms-seats").fill("8")
    await expect(page.locator("#ms-seats")).toHaveAccessibleDescription(/Could not check the number of users\. Check your connection, then check again\./)
  })

  // 次への近くの理由の文（SaveBlockerNotice）も、英語では項目名を文の途中の形にする（先頭だけが大文字の名前を小文字にし、the を付ける）。
  // 以前は "Could not check Number of users" だった（PR #108 の独立レビューの P2。form-layout.tsx）
  test("English: the reason near Next names the field that could not be checked mid-sentence", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/multi-step")
    await fast(page)
    await server(page, (s) => (s.checkMode = "fail"))
    await choose(page, page.locator("#ms-contractType"), "New contract")
    await next(page).click()
    await choose(page, page.locator("#ms-customerId"), /^C-0001 /)
    await next(page).click()
    await expect(heading(page)).toHaveText("Contract details")
    await choose(page, page.locator("#ms-plan"), /^Light/)
    await page.locator("#ms-seats").fill("8")
    // 確かめられなかった結果が届くまで待つ（結果は利用人数の入力欄の説明になる。上のテスト）
    await expect(page.locator("#ms-seats")).toHaveAccessibleDescription(/Could not check the number of users\./)
    // ms-notice は SaveBlockerNotice。最初の段落が理由の文（項目へ移動するボタンは、ラベルのまま）。この手順には、ほかに入力を終えて
    // いない項目が 1 つある（"1 field incomplete"）ため、確かめられなかった項目は 2 つ目の文になる
    const notice = page.getByTestId("ms-notice").locator(":scope > p").first()
    await expect(notice).toHaveText("1 field incomplete. Could not check the number of users")
  })

  test("draft: resume restores values and steps and re-validates against current options", async ({ page }) => {
    await page.getByTestId("ms-seed-draft").click()
    const draft = page.getByTestId("ms-draft")
    await expect(draft).toContainText("保存した下書きがあります")
    await draft.getByRole("button", { name: "下書きから再開" }).click()
    await expect(heading(page)).toHaveText("契約の内容")
    await expect(page.locator("#ms-seats")).toHaveValue("12")
    await expect(page.getByTestId("ms-plan-error")).toContainText("提供を終了しました")
    await disabled(next(page))
    // ライトの上限（10 人）を超えるため、プランに依存する利用人数の確認がエラーになる
    await choose(page, page.locator("#ms-plan"), /^ライト/)
    await disabled(next(page))
    await choose(page, page.locator("#ms-plan"), /^スタンダード/)
    await enabled(next(page))
  })
})

// ------------------------------------------------------------------ Import & Export
test.describe("Import & Export", () => {
  const ie = (page: Page) => page.getByTestId("ie")

  async function loadSample(page: Page) {
    await page.getByTestId("ie-sample").click()
    await expect(ie(page)).toContainText("選択済み（まだ読み込んでいません）")
    await page.getByTestId("ie-load").click()
    await expect(page.getByTestId("ie-heading")).toHaveText("項目の対応付け", { timeout: 5000 })
  }

  async function resolveMapping(page: Page) {
    // 同じ見出しの 2 つの列（電話番号）は曖昧なため、利用者が選ぶ
    await choose(page, page.getByTestId("mapping-col-2"), "電話番号")
    await expectMappingChosen(page, "col-2", "電話番号")
    await choose(page, page.getByTestId("mapping-col-3"), "取り込まない")
    await expectMappingChosen(page, "col-3", "取り込まない")
  }

  test.beforeEach(async ({ page }) => {
    await page.goto("/#/import-export")
    await fast(page)
  })

  test("file selection does not start the import; wrong type is rejected", async ({ page }) => {
    await page.locator("[data-testid=ie] input[type=file]").setInputFiles({ name: "memo.txt", mimeType: "text/plain", buffer: Buffer.from("a") })
    await expect(ie(page).getByRole("alert")).toContainText("このファイルは選べません")
    await page.getByTestId("ie-sample").click()
    await expect(page.getByTestId("ie-heading")).toHaveText("ファイルの選択")
  })

  test("mapping: auto by header and alias, ambiguous duplicates need a choice, duplicate mapping and missing required are detected", async ({ page }) => {
    await loadSample(page)
    await expect(page.getByTestId("mapping-col-0")).toHaveText("顧客コード（必須）")
    await expect(page.getByTestId("mapping-col-4")).toHaveText("担当者")
    await expect(page.getByTestId("mapping-col-5")).toHaveText("取り込まない")
    await expect(page.getByTestId("ie-ambiguous")).toContainText("2 つあります")
    await disabled(page.getByTestId("ie-next"))
    await choose(page, page.getByTestId("mapping-col-2"), "電話番号")
    await choose(page, page.getByTestId("mapping-col-3"), "電話番号")
    await expect(ie(page).locator("[data-column=col-3] [data-slot=field-error]")).toContainText("2 つの列を対応付けています")
    await disabled(page.getByTestId("ie-next"))
    await choose(page, page.getByTestId("mapping-col-3"), "取り込まない")
    await choose(page, page.getByTestId("mapping-col-1"), "取り込まない")
    await expect(page.getByTestId("ie-notice")).toContainText("必須の項目「会社名」に、列を対応付けてください")
    await choose(page, page.getByTestId("mapping-col-1"), "会社名（必須）")
    await enabled(page.getByTestId("ie-next"))
  })

  test("validation: row numbers, categories, filter and preview range; changing the file invalidates later steps", async ({ page, isMobile }) => {
    await loadSample(page)
    await resolveMapping(page)
    await page.getByTestId("ie-next").click()
    await page.getByTestId("ie-validate").click()
    const summary = ie(page).locator("[data-slot=import-validation-summary]")
    await expect(summary.locator("[data-state=valid] dd")).toHaveText("35件")
    await expect(summary.locator("[data-state=review] dd")).toHaveText("2件")
    await expect(summary.locator("[data-state=error] dd")).toHaveText("3件")
    const table = ie(page).locator("[data-slot=import-issue-table]")
    await expect(table.locator("tr[data-row='6'][data-state=error]")).toContainText("会社名が空です")
    await expect(table.locator("tr[data-state=review]")).toHaveCount(0)
    await summary.getByRole("button", { name: /すべて/ }).click()
    await expect(table.locator("tr[data-row='4'][data-state=review]")).toContainText("登録済みの顧客")
    await expect(page.getByTestId("ie-issue-range")).toContainText("5 件をすべて表示しています")
    // ファイルを選び直すと、対応付けと検証は使わない
    if (!isMobile) {
      await page.getByTestId("ie-stepper").locator("[data-slot=stepper-wide]").getByRole("button", { name: /ファイルの選択/ }).click()
      await page.getByTestId("ie-sample").click()
      await page.getByTestId("ie-load").click()
      await expect(page.getByTestId("ie-heading")).toHaveText("項目の対応付け", { timeout: 5000 })
      await expect(page.getByTestId("mapping-col-2")).toHaveText("取り込まない")
      // 新しいファイルの対応付けが終わるまで、検証のステップへは移れない（前のファイルの検証の結果は使わない）
      const wide = page.getByTestId("ie-stepper").locator("[data-slot=stepper-wide]")
      await expect(wide.getByRole("button", { name: /データの検証/ })).toHaveCount(0)
      await resolveMapping(page)
      await page.getByTestId("ie-next").click()
      await expect(page.getByTestId("ie-validate")).toBeVisible()
      await expect(ie(page)).toContainText("40 行のすべてを、登録できるかどうか確かめます")
      await expect(ie(page).locator("[data-slot=import-validation-summary]")).toHaveCount(0)
    }
  })

  test("counts before running, partial result totals, retry only failed rows; all-or-nothing blocks", async ({ page }) => {
    await loadSample(page)
    await resolveMapping(page)
    await page.getByTestId("ie-next").click()
    await page.getByTestId("ie-validate").click()
    await choose(page, page.getByTestId("ie-partial"), "すべての行が正常な場合だけ取り込む")
    await page.getByTestId("ie-next").click()
    await expect(page.getByTestId("ie-confirm")).toContainText("エラーの行があるため取り込めません")
    await expect(page.getByTestId("ie-run")).toBeDisabled()
    await page.getByRole("button", { name: "戻る" }).click()
    await choose(page, page.getByTestId("ie-partial"), "正常な行だけを取り込む")
    await choose(page, page.getByTestId("ie-policy"), "登録済みの顧客を更新する")
    await expect(ie(page).getByText("空欄の項目で、登録済みの値を消す")).toBeVisible()
    await page.getByTestId("ie-next").click()
    const confirm = page.getByTestId("ie-confirm")
    await expect(confirm).toContainText("新規に登録35件")
    await expect(confirm).toContainText("更新2件（空欄の項目は値を残す）")
    await expect(confirm).toContainText("取り込まない（エラー）3件")
    await expect(page.getByTestId("ie-run")).toHaveText("37件を取り込む（エラーの 3件を除く）")
    await page.getByTestId("ie-run").click()
    const result = ie(page).locator("[data-slot=import-result]")
    await expect(result).toHaveAttribute("data-outcome", "partial", { timeout: 5000 })
    await expect(result).toContainText("処理の対象37件")
    await expect(result).toContainText("失敗3件")
    await clickAccepted(result.getByRole("button", { name: "失敗した 3件だけを再処理" }))
    await expect(result).toHaveAttribute("data-outcome", "success", { timeout: 5000 })
    await expect(result).toContainText("処理の対象37件")
  })

  for (const [mode, outcome] of [
    ["success", "success"],
    ["fail", "failed"],
  ] as const) {
    test(`import outcome: ${mode}`, async ({ page }) => {
      await page.evaluate((m) => (window.__fdFormsServer!.importMode = m), mode)
      await loadSample(page)
      await resolveMapping(page)
      await page.getByTestId("ie-next").click()
      await page.getByTestId("ie-validate").click()
      await page.getByTestId("ie-next").click()
      await page.getByTestId("ie-run").click()
      const result = ie(page).locator("[data-slot=import-result]")
      await expect(result).toHaveAttribute("data-outcome", outcome, { timeout: 5000 })
      await expect(result).toContainText("処理の対象37件")
      if (outcome === "failed") await expect(result).toContainText("失敗37件")
      else await expect(result).toContainText("新規登録35件")
    })
  }

  test("retry that ends unknown: the status check marks only the rows without a result", async ({ page }) => {
    await loadSample(page)
    await resolveMapping(page)
    await page.getByTestId("ie-next").click()
    await page.getByTestId("ie-validate").click()
    await page.getByTestId("ie-next").click()
    await page.getByTestId("ie-run").click()
    const result = ie(page).locator("[data-slot=import-result]")
    await expect(result).toHaveAttribute("data-outcome", "partial", { timeout: 5000 })
    await server(page, (s) => (s.importMode = "unknown"))
    await clickAccepted(result.getByRole("button", { name: "失敗した 3件だけを再処理" }))
    await expect(result).toHaveAttribute("data-outcome", "unknown", { timeout: 5000 })
    await clickAccepted(result.getByRole("button", { name: "状態を確認" }))
    await expect(result.getByRole("button", { name: /だけを再処理/ })).toBeVisible({ timeout: 5000 })
    // 結果が不明だった行（再処理の対象の 12、24、30 行目のうち、通信が切れた後の行）だけが失敗になる
    const failed = await ie(page).getByRole("list", { name: "失敗した行" }).locator("li").allInnerTexts()
    for (const line of failed) expect(line).toMatch(/^(12|24|30) 行目/)
  })

  // D7：状態の確認で対象のすべての行の結果が確定したら、件数で判定する。応答の矛盾は一覧に残し、確定した失敗だけを再処理できる
  test("inconsistent response: after the status check the counts decide the outcome, the inconsistencies stay listed, only confirmed failures are retried", async ({ page }) => {
    await server(page, (s) => (s.importMode = "inconsistent"))
    await loadSample(page)
    await resolveMapping(page)
    await page.getByTestId("ie-next").click()
    await page.getByTestId("ie-validate").click()
    await page.getByTestId("ie-next").click()
    await page.getByTestId("ie-run").click()
    const result = ie(page).locator("[data-slot=import-result]")
    await expect(result).toHaveAttribute("data-outcome", "unknown", { timeout: 5000 })
    await expect(result).toContainText("処理の途中で結果を受け取れなかった行があり")
    await expect(result.getByRole("button", { name: /再処理/ })).toHaveCount(0)
    await expect(ie(page).getByRole("button", { name: "顧客の一覧へ" })).toHaveCount(0)
    await clickAccepted(result.getByRole("button", { name: "状態を確認" }))
    await expect(result).toHaveAttribute("data-outcome", "partial", { timeout: 5000 })
    await expect(result).toHaveAttribute("data-complete", "false")
    await expect(result).toContainText("処理の対象37件")
    await expect(result).toContainText("失敗1件")
    await expect(result).not.toContainText(/結果が不明\d+件/)
    await expect(result).not.toContainText("結果の件数の合計が、処理の対象の件数と一致しません")
    await expect(result.locator("[data-slot=import-integrity]")).toContainText("取り込みの対象ではない 1行の結果が返されました")
    await expect(result).toContainText("処理の対象のすべての行の結果は確定しています")
    await expect(result.getByRole("button", { name: "状態を確認" })).toHaveCount(0)
    await expect(ie(page).getByRole("button", { name: "顧客の一覧へ" })).toBeVisible()
    // 確定した失敗（1 行）だけを再処理する
    await server(page, (s) => (s.importMode = "success"))
    const before = (await requests(page, "run-import")).length
    await clickAccepted(result.getByRole("button", { name: "失敗した 1件だけを再処理" }))
    await expect(result).toHaveAttribute("data-outcome", "success", { timeout: 5000 })
    const runs = await requests(page, "run-import")
    expect(runs.length).toBe(before + 1)
    expect((runs.at(-1)!.payload as { rows: number[] }).rows).toHaveLength(1)
    // 応答の矛盾は残るため、成功の形（success の色、role="status"）では示さない
    await expect(result).toHaveAttribute("data-complete", "false")
    await expect(result).toHaveAttribute("data-variant", "warning")
    await expect(result).toHaveAttribute("role", "alert")
  })

  test("unknown result offers a status check, not a retry", async ({ page }) => {
    await server(page, (s) => (s.importMode = "unknown"))
    await loadSample(page)
    await resolveMapping(page)
    await page.getByTestId("ie-next").click()
    await page.getByTestId("ie-validate").click()
    await page.getByTestId("ie-next").click()
    await page.getByTestId("ie-run").click()
    const result = ie(page).locator("[data-slot=import-result]")
    await expect(result).toHaveAttribute("data-outcome", "unknown", { timeout: 5000 })
    await expect(result.getByRole("button", { name: /再処理/ })).toHaveCount(0)
    await clickAccepted(result.getByRole("button", { name: "状態を確認" }))
    await expect(result).toHaveAttribute("data-outcome", /partial|failed/, { timeout: 5000 })
    await expect(result.getByRole("button", { name: /だけを再処理/ })).toBeVisible()
  })

  test("an exception without a response: every row is unknown; the status check keeps registered rows out of the retry", async ({ page }) => {
    await server(page, (s) => (s.importMode = "throw"))
    await loadSample(page)
    await resolveMapping(page)
    await page.getByTestId("ie-next").click()
    await page.getByTestId("ie-validate").click()
    await page.getByTestId("ie-next").click()
    await page.getByTestId("ie-run").click()
    const result = ie(page).locator("[data-slot=import-result]")
    await expect(result).toHaveAttribute("data-outcome", "unknown", { timeout: 5000 })
    await expect(result.getByRole("button", { name: /再処理/ })).toHaveCount(0)
    await server(page, (s) => (s.importMode = "success"))
    await clickAccepted(result.getByRole("button", { name: "状態を確認" }))
    // サーバーで登録されていた前半の行は成功、登録されていなかった行だけが再処理の対象になる
    await expect(result).toHaveAttribute("data-outcome", "partial", { timeout: 5000 })
    await expect(result).toContainText(/新規登録\d+件/)
    const retry = result.getByRole("button", { name: /だけを再処理/ })
    await expect(retry).toBeVisible()
    const label = (await retry.textContent()) ?? ""
    const failedCount = Number(label.match(/(\d+)件/)?.[1])
    expect(failedCount).toBeGreaterThan(0)
    expect(failedCount).toBeLessThan(37)
    await clickAccepted(retry)
    await expect(result).toHaveAttribute("data-outcome", "success", { timeout: 5000 })
    // 再処理の要求には、登録済みの行を含めない
    const runs = await requests(page, "run-import")
    expect((runs.at(-1)!.payload as { rows: number[] }).rows).toHaveLength(failedCount)
  })

  test("export: defaults by origin, unknown counts, visible columns, file name and download", async ({ page, isMobile }) => {
    test.skip(isMobile, "ダウンロードはデスクトップで確かめる")
    await page.getByTestId("ie-export-selection").click()
    const dialog = page.getByTestId("export-dialog")
    await expect(page.getByTestId("export-scope")).toHaveText("選んだ行（2件）")
    await page.keyboard.press("Escape")
    await page.getByTestId("ie-export-settings").click()
    await expect(page.getByTestId("export-scope")).toHaveText(/^すべてのデータ/)
    await page.keyboard.press("Escape")
    await page.getByRole("radio", { name: "件数がわからない（大量のデータ）" }).check()
    await page.getByTestId("ie-export-table").click()
    await expect(page.getByTestId("export-scope")).toHaveText("検索結果のすべて")
    const columns = page.getByTestId("export-columns")
    await expect(columns.getByRole("checkbox", { name: "顧客コード" })).toBeChecked()
    await expect(columns.getByRole("checkbox", { name: "プラン" })).not.toBeChecked()
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-run").click()])
    expect(download.suggestedFilename()).toMatch(/^顧客_検索結果_\d{8}-\d{4}\.csv$/)
    const text = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"))
    expect(text.startsWith("﻿顧客コード,名前,メールアドレス")).toBe(true)
    await expect(dialog).toBeHidden()
  })
})

// ------------------------------------------------------------------ 関数（Node で確かめる）
test.describe("pure helpers", () => {
  test("escapeCsvCell, exportFileName, exportScopeLabel, defaultExportScope", () => {
    expect(escapeCsvCell("=SUM(A1)")).toBe("'=SUM(A1)")
    expect(escapeCsvCell("@cmd")).toBe("'@cmd")
    expect(escapeCsvCell(-120)).toBe("-120")
    expect(escapeCsvCell("-120")).toBe("'-120")
    expect(escapeCsvCell('a,"b"')).toBe('"a,""b"""')
    expect(escapeCsvCell("03-1234-5678")).toBe("03-1234-5678")
    expect(escapeCsvCell(null)).toBe("")
    expect(exportFileName({ kind: "顧客", scope: "検索結果", date: new Date(2026, 10, 26, 15, 30), extension: ".csv" })).toBe("顧客_検索結果_20261126-1530.csv")
    expect(exportScopeLabel("results", 580)).toBe("検索結果のすべて（580件）")
    expect(exportScopeLabel("results", null)).toBe("検索結果のすべて")
    expect(defaultExportScope("selection-bar", { selectedCount: 3 })).toBe("selected")
    expect(defaultExportScope("table")).toBe("results")
    expect(defaultExportScope("settings")).toBe("all")
  })

  test("importOutcome: success, partial, failed, unknown and totals that do not add up", () => {
    const base = { created: 0, updated: 0, skipped: 0, failed: 0, unknown: 0, total: 10 }
    expect(importOutcome({ ...base, created: 8, skipped: 2 })).toBe("success")
    expect(importOutcome({ ...base, created: 7, failed: 3 })).toBe("partial")
    expect(importOutcome({ ...base, failed: 10 })).toBe("failed")
    expect(importOutcome({ ...base, created: 5, unknown: 5 })).toBe("unknown")
    expect(importOutcome({ ...base, created: 9 })).toBe("unknown")
  })

  test("autoMapColumns and getMappingIssues: stable keys, aliases, ambiguity, duplicates, missing required", () => {
    const fields = [
      { id: "code", label: "顧客コード", required: true },
      { id: "phone", label: "電話番号", aliases: ["TEL"] },
      { id: "company", label: "会社名", required: true },
    ]
    const cols = createImportColumns(["顧客 コード", "電話番号", "電話番号", "ＴＥＬ"], [["C-1", "03", "090", "080"]])
    expect(cols.map((c) => c.key)).toEqual(["col-0", "col-1", "col-2", "col-3"])
    const { mapping, ambiguous } = autoMapColumns(cols, fields)
    expect(mapping["col-0"]).toBe("code")
    expect(ambiguous).toEqual(["col-1", "col-2", "col-3"])
    const issues = getMappingIssues({ "col-0": "code", "col-1": "phone", "col-2": "phone" }, fields)
    expect(issues.missingRequired.map((f) => f.id)).toEqual(["company"])
    expect(issues.duplicates[0].columns).toEqual(["col-1", "col-2"])
  })
})

// ------------------------------------------------------------------ 共通
test.describe("Common", { tag: "@webkit" }, () => {
  test("brand color paints the stepper and primary buttons, not the status colors", async ({ page }) => {
    await page.goto("/#/multi-step")
    await page.getByRole("radio", { name: "青" }).check()
    const marker = page.locator("[data-slot=stepper]").nth(1).locator("li[data-status=complete] [data-slot=stepper-marker]").first()
    await expect.poll(() => marker.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(30, 64, 175)")
    const review = page.locator("[data-slot=stepper]").nth(1).locator("li[data-status=needs-review] [data-slot=stepper-marker]").first()
    expect(await review.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("rgb(30, 64, 175)")
  })

  test("reduced motion: the save flow still works", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto("/#/create-edit")
    await fast(page)
    await fillCustomer(page, "ce")
    await enabled(submitOf(page, "ce"))
  })

  test("keyboard: save button reachable by Tab even when disabled, and the reason is its description", async ({ page, isMobile, browserName }) => {
    test.skip(isMobile, "ハードウェアキーボードの操作")
    await page.goto("/#/form-layout")
    await page.locator("#fl-limit").focus()
    const tab = browserName === "webkit" ? "Alt+Tab" : "Tab"
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press(tab)
      if (await page.getByTestId("fl-submit").evaluate((el) => el === document.activeElement)) break
    }
    await expect(page.getByTestId("fl-submit")).toBeFocused()
    await expect(page.getByTestId("fl-submit")).toHaveAccessibleDescription(/項目を入力すると保存できます/)
  })
})

// ------------------------------------------------------------------ Item 50 PR D：規則のエラーで押している操作を動かさない
// 規則のエラー（未入力、形式、範囲、文字数）は、Blur で出る（別の欄を押した mousedown の時点。日付は値を変えた時点）。以前はエラーの文が
// 入力欄の下に入り、項目が高くなって、下の欄とボタンが動いた（押している欄が動くと、離した位置が外れて押した操作が失われる）。
// 修正の後は、短い文をラベルの行の終わり、アイコンを入力欄の中に示し、全文は入力欄の説明（sr-only の FieldError）で伝える。
// press：次の欄を押してエラーを出す（押している欄が動かず、click が届くことを確かめる）。
// below：押せない操作（押せない間の保存のボタンは pointerdown を止め、Blur が起きない）や日付の場合は、Blur か値の変更でエラーを出し、
// 下の操作が動かないことを確かめる
type RuleCase = {
  locale: "ja" | "en"
  field: string
  /** エラーを出す前に入れる値（日付の終了日の前の開始日など） */
  before?: [string, string][]
  value: string
  press?: string
  below?: string
  /** 値を入れた時点でエラーが出る（日付） */
  commit?: boolean
  short: string | null
  full: string
}
const REQUIRED = { ja: "入力してください", en: "Required" } as const
const ruleCaseName = (c: RuleCase) => `${c.locale}: ${c.field} "${c.value.length > 20 ? `${c.value.slice(0, 3)}…×${c.value.length}` : c.value}"${c.press ? ` while ${c.press} is pressed` : ` keeps ${c.below} in place`}`
const urlIn = (locale: "ja" | "en", hash: string) => `/${locale === "en" ? "?locale=en" : ""}#/${hash}`

/** 1 つの規則のエラーを出し、配置と表示を確かめる。root：入力欄を探す範囲（Dialog、Sheet） */
async function checkRuleCase(page: Page, c: RuleCase, root: Locator | Page = page) {
  for (const [selector, value] of c.before ?? []) await root.locator(selector).fill(value)
  const control = root.locator(c.field)
  if (c.commit) {
    await actWhileRuleErrorAppears(page, control, root.locator(c.below!), () => control.fill(c.value), c)
    return
  }
  // 空の値は、いったん文字を入れてから消す（入力の後に空にした状態）
  if (c.value === "") await control.fill("x")
  await control.fill(c.value)
  await expect(control).toBeFocused()
  if (c.press) await pressWhileRuleErrorAppears(page, control, root.locator(c.press), c)
  else await actWhileRuleErrorAppears(page, control, root.locator(c.below!), () => control.blur(), c)
}

test.describe("item 50 PR D: rule errors that appear on blur do not move the pressed control", { tag: "@webkit" }, () => {
  // Create & Edit の顧客のフォーム（検証画面の顧客の登録と編集と同じ部品）
  const CUSTOMER: RuleCase[] = (["ja", "en"] as const).flatMap((locale) => {
    const t = <T,>(ja: T, en: T) => (locale === "en" ? en : ja)
    const emailFull = t("メールアドレスの形式が正しくありません。「@」の後にドメイン名を入力してください（例：yamada@example.com）", "Enter a valid email address with a domain after @, such as yamada@example.com.")
    return [
      { locale, field: "#ce-company", value: "", press: "#ce-lastName", short: REQUIRED[locale], full: t("会社名を入力してください", "Enter the company name.") },
      { locale, field: "#ce-lastName", value: "", press: "#ce-firstName", short: REQUIRED[locale], full: t("姓を入力してください", "Enter the last name.") },
      { locale, field: "#ce-firstName", value: "", press: "#ce-code", short: REQUIRED[locale], full: t("名を入力してください", "Enter the first name.") },
      { locale, field: "#ce-email", value: "", press: "#ce-phone", short: REQUIRED[locale], full: t("メールアドレスを入力してください", "Enter the email address.") },
      { locale, field: "#ce-email", value: "yamada", press: "#ce-phone", short: t("「@」を入力", "Add \"@\""), full: emailFull },
      { locale, field: "#ce-email", value: "yamada@example", press: "#ce-phone", short: t("「@」の後を確認", "Fix the domain"), full: emailFull },
      { locale, field: "#ce-phone", value: "03 1234 5678", press: "#ce-zip", short: t("例：03-1234-5678", "e.g. 03-1234-5678"), full: t("電話番号は数字とハイフンで入力してください（例：03-1234-5678）", "Enter digits and hyphens, such as 03-1234-5678.") },
      { locale, field: "#ce-start", before: [["#ce-start", "2027-04-01"]], value: "", commit: true, below: "#ce-note", short: REQUIRED[locale], full: t("契約の開始日を入力してください", "Enter the contract start date.") },
      { locale, field: "#ce-end", before: [["#ce-start", "2027-04-01"]], value: "2027-03-01", commit: true, below: "#ce-note", short: t("開始日以降の日付", "≥ start"), full: t("終了日は開始日と同じか、後の日付にしてください", "End date must be on or after the start date.") },
      // 備考は、入力欄の下の文字数（「201 / 200文字」）が上限を示すため、短い文を置かない。次は保存のボタン（押せない間は Blur が起きない）
      { locale, field: "#ce-note", value: "あ".repeat(201), below: "[data-testid=ce-submit]", short: null, full: t("備考は 200 文字以内で入力してください（現在 201 文字）", "Enter no more than 200 characters (currently 201).") },
    ]
  })
  for (const c of CUSTOMER) {
    test(`Create & Edit, customer: ${ruleCaseName(c)}`, async ({ page }) => {
      await page.goto(urlIn(c.locale, "create-edit"))
      await fast(page)
      await checkRuleCase(page, c)
      if (c.field === "#ce-note") await expect(page.getByTestId("ce-note-count")).toHaveText("201 / 200" + (c.locale === "en" ? " characters" : "文字"))
    })
  }

  // Create & Edit の担当者の追加（Dialog）。メールアドレスの次はキャンセル（未保存の入力があるため、破棄の確認が開く）
  const MEMBER: RuleCase[] = (["ja", "en"] as const).flatMap((locale) => {
    const t = <T,>(ja: T, en: T) => (locale === "en" ? en : ja)
    return [
      { locale, field: "#member-name", value: "", press: "#member-email", short: REQUIRED[locale], full: t("名前を入力してください", "Enter the name.") },
      { locale, field: "#member-email", value: "yamada", press: "[data-testid=member-dialog] [data-slot=dialog-footer] button:not([type=submit])", short: t("「@」を入力", "Add \"@\""), full: t("メールアドレスの形式が正しくありません（例：yamada@example.com）", "Enter a valid email address, such as yamada@example.com.") },
    ]
  })
  for (const c of MEMBER) {
    test(`Create & Edit, add member: ${ruleCaseName(c)}`, async ({ page }) => {
      await page.goto(urlIn(c.locale, "create-edit"))
      await fast(page)
      await page.getByTestId("member-open").click()
      const dialog = page.getByTestId("member-dialog")
      await openedOverlay(dialog)
      await checkRuleCase(page, c)
      if (c.field === "#member-email") await expect(page.getByTestId("member-discard")).toBeVisible()
    })
  }

  // Form Layout の請求先
  const BILLING: RuleCase[] = (["ja", "en"] as const).flatMap((locale) => {
    const t = <T,>(ja: T, en: T) => (locale === "en" ? en : ja)
    const emailFull = t("メールアドレスの形式が正しくありません（例：keiri@example.com）", "Enter a valid email address, such as keiri@example.com.")
    return [
      { locale, field: "#fl-lastName", value: "", press: "#fl-firstName", short: REQUIRED[locale], full: t("姓を入力してください", "Enter the last name.") },
      { locale, field: "#fl-firstName", value: "", press: "#fl-email", short: REQUIRED[locale], full: t("名を入力してください", "Enter the first name.") },
      { locale, field: "#fl-email", value: "", press: "#fl-limit", short: REQUIRED[locale], full: t("送付先のメールアドレスを入力してください", "Enter the recipient email.") },
      { locale, field: "#fl-email", value: "keiri", press: "#fl-limit", short: t("「@」を入力", "Add \"@\""), full: emailFull },
      { locale, field: "#fl-email", value: "@example.com", press: "#fl-limit", short: t("「@」の前を入力", "Add before \"@\""), full: emailFull },
      { locale, field: "#fl-email", value: "keiri＠example.com", press: "#fl-limit", short: t("「@」を半角に", "Half-width \"@\""), full: emailFull },
      { locale, field: "#fl-email", value: "keiri@", press: "#fl-limit", short: t("「@」の後を入力", "Add a domain"), full: emailFull },
      { locale, field: "#fl-email", value: "keiri@@example.com", press: "#fl-limit", short: t("「@」を 1 つに", "Use one \"@\""), full: emailFull },
      { locale, field: "#fl-email", value: "kei ri@example.com", press: "#fl-limit", short: t("空白なしで入力", "Remove spaces"), full: emailFull },
      { locale, field: "#fl-zip", value: "12", press: "#fl-address", short: t("7 桁の数字で入力", "Enter 7 digits"), full: t("郵便番号は 7 桁の数字で入力してください（例：100-0001）", "Enter a seven-digit postal code, such as 100-0001.") },
      { locale, field: "#fl-address", value: "", press: "#fl-limit", short: REQUIRED[locale], full: t("住所を入力してください", "Enter the address.") },
      { locale, field: "#fl-start", before: [["#fl-start", "2027-04-01"]], value: "", commit: true, below: "#fl-limit", short: REQUIRED[locale], full: t("開始日を入力してください", "Enter the start date.") },
      { locale, field: "#fl-end", before: [["#fl-start", "2027-04-01"]], value: "2027-03-01", commit: true, below: "#fl-limit", short: t("開始日以降の日付", "≥ start"), full: t("終了日は開始日と同じか、後の日付にしてください", "End date must be on or after the start date.") },
      // 上限の金額の次は通貨の Select と登録のボタン（押せない間は Blur が起きない）。Blur で出し、登録のボタンが動かないことを確かめる
      { locale, field: "#fl-limit", value: "5万", below: "[data-testid=fl-submit]", short: t("半角数字で入力", "Digits only"), full: t("金額は半角の数字で入力してください（例：50000）", "Enter the amount in digits, such as 50000.") },
    ]
  })
  for (const c of BILLING) {
    test(`Form Layout, billing: ${ruleCaseName(c)}`, async ({ page }) => {
      await page.goto(urlIn(c.locale, "form-layout"))
      await expect(page.getByTestId("fl-form")).toBeVisible()
      if (c.field === "#fl-zip" || c.field === "#fl-address") await choose(page, page.getByTestId("fl-delivery"), c.locale === "en" ? "Postal mail" : "郵送")
      await checkRuleCase(page, c)
    })
  }

  // Multi-step Workflow の契約の登録（開始日、請求書の送付先、カードの名義）。次へは押せない間は Blur が起きないため、Blur で出す
  const CONTRACT: (RuleCase & { payment?: "invoice" | "card" })[] = (["ja", "en"] as const).flatMap((locale) => {
    const t = <T,>(ja: T, en: T) => (locale === "en" ? en : ja)
    return [
      { locale, field: "#ms-start", before: [["#ms-start", "2027-04-01"]], value: "", commit: true, below: "[data-testid=ms-next]", short: REQUIRED[locale], full: t("開始日を入力してください", "Enter the start date.") },
      { locale, payment: "invoice" as const, field: "#ms-billingEmail", value: "keiri", below: "[data-testid=ms-next]", short: t("「@」を入力", "Add \"@\""), full: t("メールアドレスの形式が正しくありません（例：keiri@example.com）", "Enter a valid email address, such as keiri@example.com.") },
      { locale, payment: "invoice" as const, field: "#ms-billingEmail", value: "", below: "[data-testid=ms-next]", short: REQUIRED[locale], full: t("請求書の送付先を入力してください", "Enter the invoice recipient.") },
      { locale, payment: "card" as const, field: "#ms-cardHolder", value: "", below: "[data-testid=ms-next]", short: REQUIRED[locale], full: t("カードの名義を入力してください", "Enter the name on card.") },
    ]
  })
  for (const c of CONTRACT) {
    test(`Multi-step Workflow, contract: ${ruleCaseName(c)}${c.payment ? ` (${c.payment})` : ""}`, async ({ page }) => {
      const en = c.locale === "en"
      await page.goto(urlIn(c.locale, "multi-step"))
      await fast(page)
      await choose(page, page.locator("#ms-contractType"), en ? "New contract" : "新規の契約")
      await page.getByTestId("ms-next").click()
      await choose(page, page.locator("#ms-customerId"), /^C-0001 /)
      await page.getByTestId("ms-next").click()
      await expect(page.locator("#ms-start")).toBeVisible()
      if (c.payment) {
        await choose(page, page.locator("#ms-plan"), en ? /^Light/ : /^ライト/)
        await page.locator("#ms-seats").fill("5")
        await page.locator("#ms-start").fill("2027-04-01")
        await expect(page.getByTestId("ms-next")).not.toHaveAttribute("aria-disabled", "true")
        await page.getByTestId("ms-next").click()
        await choose(page, page.locator("#ms-payment"), c.payment === "card" ? (en ? "Credit card" : "クレジットカード") : en ? "Invoice (bank transfer)" : "請求書（銀行振込）")
      }
      await checkRuleCase(page, c)
    })
  }

  // Unsaved Changes の例（表示名、所属）
  const SMALL: RuleCase[] = (["ja", "en"] as const).flatMap((locale) => {
    const t = <T,>(ja: T, en: T) => (locale === "en" ? en : ja)
    return [
      { locale, field: "#uc-name-input", value: "", press: "#uc-team-input", short: REQUIRED[locale], full: t("表示名を入力してください", "Enter the display name.") },
      { locale, field: "#uc-team-input", value: "", below: "[data-testid=uc-team-save]", short: REQUIRED[locale], full: t("所属を入力してください", "Enter the team.") },
    ]
  })
  for (const c of SMALL) {
    test(`Unsaved Changes, small forms: ${ruleCaseName(c)}`, async ({ page }) => {
      await page.goto(urlIn(c.locale, "unsaved-changes"))
      await fast(page)
      await checkRuleCase(page, c)
    })
  }

  // 検証画面の連絡先の変更（Sheet）と設定。電話番号の次はキャンセル（未保存の入力があるため、破棄の確認が開く）
  const APP: (RuleCase & { query: string })[] = (["ja", "en"] as const).flatMap((locale) => {
    const t = <T,>(ja: T, en: T) => (locale === "en" ? en : ja)
    const phoneFull = t("電話番号は数字とハイフンで入力してください（例：03-1234-5678）", "Enter digits and hyphens, such as 03-1234-5678.")
    const phoneShort = t("例：03-1234-5678", "e.g. 03-1234-5678")
    return [
      { locale, query: "page=customer&id=cu-1", field: "#contact-email", value: "yamada", press: "#contact-phone", short: t("「@」を入力", "Add \"@\""), full: t("メールアドレスの形式が正しくありません（例：yamada@example.com）", "Enter a valid email address, such as yamada@example.com.") },
      { locale, query: "page=customer&id=cu-1", field: "#contact-email", value: "", press: "#contact-phone", short: REQUIRED[locale], full: t("メールアドレスを入力してください", "Enter the email address.") },
      { locale, query: "page=customer&id=cu-1", field: "#contact-phone", value: "03 1234 5678", press: "[data-testid=contact-sheet] [data-slot=sheet-footer] button:not([type=submit])", short: phoneShort, full: phoneFull },
      { locale, query: "page=settings", field: "#settings-company-name", value: "", press: "#settings-company-phone", short: REQUIRED[locale], full: t("会社名を入力してください", "Enter the company name.") },
      { locale, query: "page=settings", field: "#settings-company-phone", value: "03 1234 5678", press: "#settings-billing-recipient", short: phoneShort, full: phoneFull },
      { locale, query: "page=settings", field: "#settings-billing-recipient", value: "", press: "#settings-billing-email", short: REQUIRED[locale], full: t("宛名を入力してください", "Enter the billing contact.") },
      { locale, query: "page=settings", field: "#settings-billing-email", value: "keiri@example", below: "[data-testid=settings-billing-save]", short: t("「@」の後を確認", "Fix the domain"), full: t("メールアドレスの形式が正しくありません（例：keiri@example.com）", "Enter a valid email address, such as keiri@example.com.") },
    ]
  })
  for (const c of APP) {
    test(`forms app, ${c.query}: ${ruleCaseName(c)}`, async ({ page }) => {
      await page.goto(urlIn(c.locale, `forms-app?${c.query}`))
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
      await fast(page)
      if (c.field.startsWith("#contact-")) {
        await page.getByTestId("contact-edit").click()
        await openedOverlay(page.getByTestId("contact-sheet"))
      }
      await checkRuleCase(page, c)
      if (c.field === "#contact-phone") await expect(page.getByTestId("contact-discard")).toBeVisible()
    })
  }
})

// Item 50 PR D：Dialog と Sheet の下端の理由の文（SaveBlockerNotice の holdWhilePressed）。下端のボタンを主ボタンで押している間は、
// 見えている文だけを押した時点の文に保つ。項目のエラー（短い文、アイコン、入力欄の説明）、保存ボタンの説明（支援技術に伝える文）、
// 保存ボタンを押せるかは、Blur の時点で変わる。保持は pointerup、pointercancel、lostpointercapture の早いもので終わり、click を待たない。
// キーボードの操作は保たない（PR D の調整役の条件）
test.describe("item 50 PR D: a footer notice keeps only its visible text while a footer button is pressed (holdWhilePressed)", { tag: "@webkit" }, () => {
  type Overlay = {
    name: string
    open: (page: Page, locale: "ja" | "en") => Promise<void>
    root: string
    control: string
    value: string
    notice: string
    labelRow: string
    text: Record<"ja" | "en", { before: string; after: string; short: string; full: string }>
  }
  const OVERLAYS: Overlay[] = [
    {
      name: "Create & Edit, add member Dialog",
      open: async (page, locale) => {
        await page.goto(urlIn(locale, "create-edit"))
        await fast(page)
        await page.getByTestId("member-open").click()
      },
      root: "[data-testid=member-dialog]",
      control: "#member-email",
      value: "yamada",
      notice: "#member-notice",
      labelRow: "[data-testid=member-email-label-row]",
      text: {
        ja: { before: "あと 2 項目を入力すると保存できます", after: "未入力の項目が 1 つ、修正が必要な項目が 1 つあります", short: "「@」を入力", full: "メールアドレスの形式が正しくありません（例：yamada@example.com）" },
        en: { before: "Complete 2 fields and you can save", after: "1 field incomplete; 1 field needs correction", short: "Add \"@\"", full: "Enter a valid email address, such as yamada@example.com." },
      },
    },
    {
      name: "forms app, contact Sheet",
      open: async (page, locale) => {
        await page.goto(urlIn(locale, "forms-app?page=customer&id=cu-1"))
        await fast(page)
        await page.getByTestId("contact-edit").click()
      },
      root: "[data-testid=contact-sheet]",
      control: "#contact-phone",
      value: "03 1234 5678",
      notice: "#contact-notice",
      labelRow: "[data-testid=contact-phone-label-row]",
      text: {
        ja: { before: "あと 1 項目を入力すると保存できます", after: "1 項目に修正が必要です", short: "例：03-1234-5678", full: "電話番号は数字とハイフンで入力してください（例：03-1234-5678）" },
        en: { before: "Complete 1 field and you can save", after: "1 field needs correction", short: "e.g. 03-1234-5678", full: "Enter digits and hyphens, such as 03-1234-5678." },
      },
    },
  ]
  const overlayNamed = (name: string) => OVERLAYS.find((o) => o.name === name)!
  async function prepare(page: Page, o: Overlay, locale: "ja" | "en") {
    await o.open(page, locale)
    const root = page.locator(o.root)
    await openedOverlay(root)
    const control = root.locator(o.control)
    await control.fill(o.value)
    await expect(control).toBeFocused()
    const notice = root.locator(o.notice)
    const visible = notice.locator("p[aria-hidden=true]")
    await expect(visible).toHaveText(o.text[locale].before)
    const footer = root.locator("[data-slot=dialog-footer], [data-slot=sheet-footer]")
    return {
      root,
      control,
      notice,
      visible,
      spoken: notice.locator("p.sr-only").first(),
      cancel: footer.locator("button:not([type=submit])"),
      submit: footer.locator("button[type=submit]"),
    }
  }
  const visibleText = (notice: Locator) => notice.evaluate((el) => el.querySelector("p[aria-hidden=true]")?.textContent ?? null)

  for (const o of OVERLAYS) {
    for (const locale of ["ja", "en"] as const) {
      test(`${o.name}, ${locale}: only the visible notice is kept during a press on Cancel; released outside Cancel, the new text shows at once`, async ({ page }) => {
        const t = o.text[locale]
        const { root, control, notice, visible, spoken, cancel, submit } = await prepare(page, o, locale)
        const box = (await cancel.boundingBox())!
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        try {
          // 項目のエラーは保たない（Blur の時点で、短い文、アイコン、入力欄の説明の全文が現れる）
          await expect(control).toHaveAttribute("aria-invalid", "true")
          await expect(root.locator(`${o.labelRow} [data-slot=field-status]`)).toHaveText(t.short)
          await expect(root.locator("[data-slot=field-control-icon]")).toBeVisible()
          await expect(control).toHaveAccessibleDescription(new RegExp(t.full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
          // 保存ボタンの説明（支援技術に伝える文）と、押せないことは保たない
          await expect(spoken).toHaveText(t.after)
          await expect(submit).toHaveAccessibleDescription(t.after)
          await expect(submit).toHaveAttribute("aria-disabled", "true")
          // 見えている文だけを保つ
          await expect(notice).toHaveAttribute("data-held", "")
          expect(await visibleText(notice)).toBe(t.before)
          // ボタンの外へ動かしてから離す（click は届かない）
          await page.mouse.move(box.x + box.width / 2, box.y - 120)
        } finally {
          await page.mouse.up()
        }
        // pointerup の時点で保持が終わり、今の文を示す（待たずに読む）
        expect(await visibleText(notice)).toBe(t.after)
        await expect(notice).not.toHaveAttribute("data-held", "")
        await expect(visible).toHaveText(t.after)
        // キャンセルは押されていない（変更の破棄の確認は開かず、面は開いたまま）
        await expect(root).toBeVisible()
        await expect(page.getByRole("alertdialog")).toHaveCount(0)
      })
    }
  }

  for (const locale of ["ja", "en"] as const) {
    const o = OVERLAYS[0]
    test(`${o.name}, ${locale}: a pointercancel during the press shows the new text at once`, async ({ page }) => {
      const t = o.text[locale]
      const { control, notice, cancel } = await prepare(page, o, locale)
      const box = (await cancel.boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      try {
        await expect(control).toHaveAttribute("aria-invalid", "true")
        await expect(notice).toHaveAttribute("data-held", "")
        expect(await visibleText(notice)).toBe(t.before)
        // 押下の取り消し（スクロールの開始など）。主ボタンは押したまま
        await cancel.dispatchEvent("pointercancel", { bubbles: true, isPrimary: true, pointerId: 1, pointerType: "mouse" })
        expect(await visibleText(notice)).toBe(t.after)
        await expect(notice).not.toHaveAttribute("data-held", "")
        await page.mouse.move(box.x + box.width / 2, box.y - 120)
      } finally {
        await page.mouse.up()
      }
    })

    // キーボードで保たないことは、この確認では失敗にならない（Space の押下で保つように変えても通る。PR #119 のレビューの L2）。Tab で
    // ボタンへ移った時点で入力欄の Blur が起き、Space を押す前に文が変わるため、Space を押している間に保つ文の変化がない。キーボードで
    // 保たないことは、保持を pointerdown だけで始めるコードで守る
    test(`${o.name}, ${locale}: a keyboard press is not held (Tab to Cancel shows the new text, Space on Cancel does not hold it)`, async ({ page }) => {
      const t = o.text[locale]
      const { control, notice, cancel } = await prepare(page, o, locale)
      await page.keyboard.press("Tab")
      await expect(cancel).toBeFocused()
      await expect(control).toHaveAttribute("aria-invalid", "true")
      expect(await visibleText(notice)).toBe(t.after)
      await page.keyboard.down("Space")
      try {
        await expect(notice).not.toHaveAttribute("data-held", "")
        expect(await visibleText(notice)).toBe(t.after)
      } finally {
        await page.keyboard.up("Space")
      }
    })

    // 押した時点では DOM に何も書かない（WebKit は押している間の DOM の変更の後のレイアウトで、文書のスクロール位置を変えることが
    // ある。PR #115 のレビュー）。文の変わらない押下では、離すまで理由の文の要素は変わらない
    test(`${o.name}, ${locale}: a press that does not change the text writes nothing into the notice`, async ({ page }) => {
      const t = o.text[locale]
      const { root, control, notice, cancel } = await prepare(page, o, locale)
      // 押す前に Blur を済ませる（エラーと今の文を出す）。押下で Blur は起きない
      await control.blur()
      await expect(control).toHaveAttribute("aria-invalid", "true")
      await expect(notice.locator("p[aria-hidden=true]")).toHaveText(t.after)
      await notice.evaluate((el) => {
        const w = window as unknown as { noticeMutations: string[] }
        w.noticeMutations = []
        new MutationObserver((records) => {
          for (const r of records) w.noticeMutations.push(r.type === "attributes" ? `attribute ${r.attributeName}` : r.type)
        }).observe(el, { attributes: true, childList: true, subtree: true, characterData: true })
      })
      const mutations = () =>
        page.evaluate(() => new Promise<string[]>((resolve) => setTimeout(() => resolve((window as unknown as { noticeMutations: string[] }).noticeMutations), 100)))
      const box = (await cancel.boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      try {
        expect(await mutations()).toEqual([])
        await page.mouse.move(box.x + box.width / 2, box.y - 120)
      } finally {
        await page.mouse.up()
      }
      expect(await mutations()).toEqual([])
      expect(await visibleText(notice)).toBe(t.after)
      await expect(root).toBeVisible()
      await expect(page.getByRole("alertdialog")).toHaveCount(0)
    })
  }

  // PR #119 のレビューの L2：マウスの保持は pointerup で終わる（click を待たない）。window の mouseup の捕捉で見えている文を読む。
  // pointerup で終えると、React は pointerup の後のマイクロタスクで描画し、mouseup の時点で新しい文を示している。click で終える場合は、
  // mouseup の時点でまだ押した時点の文を示す（以前の確認は、キャンセルの外で離したため、共通の祖先に届く click で終える変異でも通った）
  for (const o of OVERLAYS) {
    for (const locale of ["ja", "en"] as const) {
      test(`${o.name}, ${locale}: a mouse press on Cancel ends the hold at pointerup; the new text shows at mouseup, and the press reaches Cancel`, async ({ page }) => {
        const t = o.text[locale]
        const { control, notice, cancel } = await prepare(page, o, locale)
        await notice.evaluate((n) => {
          const w = window as unknown as { __fdAtMouseUp?: { text: string | null; held: boolean }[] }
          w.__fdAtMouseUp = []
          window.addEventListener("mouseup", () => w.__fdAtMouseUp!.push({ text: n.querySelector("p[aria-hidden=true]")?.textContent ?? null, held: n.hasAttribute("data-held") }), true)
        })
        const box = (await cancel.boundingBox())!
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        try {
          await expect(control).toHaveAttribute("aria-invalid", "true")
          await expect(notice).toHaveAttribute("data-held", "")
          expect(await visibleText(notice)).toBe(t.before)
        } finally {
          await page.mouse.up()
        }
        expect(await page.evaluate(() => (window as unknown as { __fdAtMouseUp: unknown[] }).__fdAtMouseUp)).toEqual([{ text: t.after, held: false }])
        // キャンセルに click が届く（変更があるので、変更の破棄の確認が開く）
        await expect(page.getByRole("alertdialog")).toBeVisible()
      })
    }
  }

  // PR #119 のレビューの M1：640px 未満では、Dialog と Sheet の下端は子をボタンの行に均等の幅で並べる（*:flex-1）。以前は理由の文が
  // ボタンの行に入り、ボタンが文の高さまで伸びた（エラーがなくても 63〜126px）。理由の文は 1 行を占め、ボタンは自身の高さのまま。
  // 見える文がない間は、理由の文は行を作らない（空の行と行の間隔を残さない）。デスクトップの project は幅を 412px にする
  for (const o of OVERLAYS) {
    for (const locale of ["ja", "en"] as const) {
      test(`${o.name}, ${locale}: below 640px the notice takes its own row above the buttons, and the buttons keep their own height`, async ({ page, isMobile }) => {
        if (!isMobile) await page.setViewportSize({ width: 412, height: 839 })
        const t = o.text[locale]
        await o.open(page, locale)
        const root = page.locator(o.root)
        await openedOverlay(root)
        const visible = root.locator(`${o.notice} p[aria-hidden=true]`)
        const geometry = () =>
          root.evaluate((r, sel) => {
            const box = (el: Element) => el.getBoundingClientRect()
            const footer = r.querySelector("[data-slot=dialog-footer], [data-slot=sheet-footer]")!
            const n = r.querySelector(sel)!
            const c = footer.querySelector("button:not([type=submit])")!
            const s = footer.querySelector("button[type=submit]")!
            return {
              footerContentTop: box(footer).top + parseFloat(getComputedStyle(footer).borderTopWidth) + parseFloat(getComputedStyle(footer).paddingTop),
              notice: { bottom: box(n).bottom, position: getComputedStyle(n).position },
              cancel: { top: box(c).top, height: box(c).height, minHeight: parseFloat(getComputedStyle(c).minHeight) },
              submit: { top: box(s).top, height: box(s).height },
            }
          }, o.notice)
        // 見える文がない間（Sheet は変更がない状態）は、理由の文は行を作らない。ボタンの行が下端の内容の先頭に来る
        // （Dialog は登録のフォームで、開いた時点から未入力の項目の文がある）
        if (o.root === "[data-testid=contact-sheet]") {
          await expect(visible).toHaveCount(0)
          const empty = await geometry()
          expect(empty.notice.position, "an empty notice takes a row in the footer").toBe("absolute")
          expect(empty.cancel.top, "an empty notice leaves an empty row and a gap above the buttons").toBeCloseTo(empty.footerContentTop, 0)
          expect(empty.cancel.height).toBeCloseTo(empty.cancel.minHeight, 0)
        }
        await root.locator(o.control).fill(o.value)
        await expect(visible).toHaveText(t.before)
        for (const state of ["before", "after"] as const) {
          if (state === "after") {
            await root.locator(o.control).blur()
            await expect(visible).toHaveText(t.after)
          }
          const g = await geometry()
          expect(g.notice.position).toBe("static")
          expect(g.notice.bottom, `the notice shares the row with the buttons (${state} the blur)`).toBeLessThanOrEqual(g.cancel.top + 0.5)
          expect(g.submit.top).toBe(g.cancel.top)
          expect(g.cancel.height, `Cancel is stretched to the height of the notice (${state} the blur)`).toBeCloseTo(g.cancel.minHeight, 0)
          expect(g.submit.height).toBeCloseTo(g.cancel.minHeight, 0)
        }
      })
    }
  }

  // PR #119 のレビューの M1：タッチのタップ（タッチの project）。Blur は pointerup と touchend の後の互換の mousedown で起き、click の前に
  // 理由の文が変わる。以前は保持が pointerup で終わっていたため保たず（36 回のタップで 0 回）、Sheet ではボタンの高さが変わって
  // キャンセルの上端が 15〜36px 動き、高さの 20% の位置のタップが失われた。Dialog ではキャンセルが高くなった（84px から 105px）。
  // 保持はタップの後の click まで続き、click の捕捉で終わる（click の後すぐに新しい文を示す。上限の時間を待たない）
  // CI の判定（scripts/quality/parallel-skip-source.mjs）が実行時の skip を確かめられるように、1 段の for...of で、項目名と言語の組を
  // 直接並べる（オブジェクトの配列や 2 段のループでは、test の名前と skip の条件を確かめられない）
  for (const [name, locale] of [
    ["Create & Edit, add member Dialog", "ja"],
    ["Create & Edit, add member Dialog", "en"],
    ["forms app, contact Sheet", "ja"],
    ["forms app, contact Sheet", "en"],
  ] as const) {
    test(`${name}, ${locale}: a touch tap on Cancel at 20% of its height while the rule error appears reaches Cancel, and Cancel does not move`, async ({ page, isMobile }) => {
      test.skip(!isMobile, "touch taps need a touch project (mobile, webkit-mobile)")
      const o = overlayNamed(name)
      const t = o.text[locale]
      const { control, notice, cancel, spoken } = await prepare(page, o, locale)
      const records = await tapWhileRuleErrorAppears(page, control, cancel, notice, 0.2)
      // 互換の mousedown（Blur）から mouseup まで、見えている文は押した時点の文
      const at = (type: string) => records.find((r) => r.type === type)!
      expect([at("mousedown").text, at("mouseup").text, at("mouseup").held]).toEqual([t.before, t.before, true])
      // 支援技術に伝える文は、すぐに変わっている
      await expect(spoken).toHaveText(t.after)
      // click の捕捉で保持が終わる（タップが終わった直後に、新しい文を示している）
      expect(await visibleText(notice)).toBe(t.after)
      await expect(notice).not.toHaveAttribute("data-held", "")
      await expect(page.getByRole("alertdialog")).toBeVisible()
    })
  }

  // タッチのタップの後に click が続かない場合（長押しや、タップの取り消し）は、離してから 1 秒で保持を終える。1 秒より前に次の押下が
  // 始まれば、保持はその押下の終わり（タッチでは click）まで続く。click を止めるため、この確認だけで、キャンセルの touchend を
  // preventDefault する（互換のマウスのイベントと click が送られない）。Blur は互換の mousedown で起きなくなるため、キャンセルの pointerdown で入力欄の Blur を起こす。
  // 保っていることは touchend の捕捉で読み（タップの後の確認の時間に左右されない）、離した時刻（pointerup）と保持の終わりの時刻
  // （data-held が外れた時刻）を記録する
  async function tapWithoutClick(page: Page, o: Overlay, locale: "ja" | "en") {
    const t = o.text[locale]
    const prepared = await prepare(page, o, locale)
    const { control, cancel } = prepared
    await cancel.evaluate((el, sel) => {
      const input = document.querySelector<HTMLElement>(sel)!
      const n = el.closest("[data-slot=dialog-content], [data-slot=sheet-content]")!.querySelector("[data-slot=save-blocker-notice]")!
      el.addEventListener("pointerdown", () => input.blur())
      el.addEventListener("touchend", (e) => e.preventDefault())
      const w = window as unknown as { __fdClicks?: number; __fdUpAt?: number; __fdAtTouchEnd?: { text: string | null; held: boolean }; __fdHeldEndAt?: number }
      w.__fdClicks = 0
      window.addEventListener("click", () => void (w.__fdClicks = (w.__fdClicks ?? 0) + 1), true)
      window.addEventListener("pointerup", () => void (w.__fdUpAt = performance.now()), { capture: true, once: true })
      window.addEventListener("touchend", () => void (w.__fdAtTouchEnd = { text: n.querySelector("p[aria-hidden=true]")?.textContent ?? null, held: n.hasAttribute("data-held") }), { capture: true, once: true })
      new MutationObserver((_, observer) => {
        if (n.hasAttribute("data-held") || w.__fdAtTouchEnd === undefined) return
        w.__fdHeldEndAt = performance.now()
        observer.disconnect()
      }).observe(n, { attributes: true, attributeFilter: ["data-held"] })
    }, o.control)
    const box = (await cancel.boundingBox())!
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await expect(control).toHaveAttribute("aria-invalid", "true")
    expect(await page.evaluate(() => (window as unknown as { __fdAtTouchEnd: unknown }).__fdAtTouchEnd)).toEqual({ text: t.before, held: true })
    return prepared
  }
  const clicks = (page: Page) => page.evaluate(() => (window as unknown as { __fdClicks: number }).__fdClicks)

  for (const locale of ["ja", "en"] as const) {
    test(`Create & Edit, add member Dialog, ${locale}: a touch tap that no click follows ends the hold 1 s after the release`, async ({ page, isMobile }) => {
      test.skip(!isMobile, "touch taps need a touch project (mobile, webkit-mobile)")
      const o = overlayNamed("Create & Edit, add member Dialog")
      const { notice } = await tapWithoutClick(page, o, locale)
      await expect(notice).not.toHaveAttribute("data-held", "", { timeout: 3000 })
      expect(await visibleText(notice)).toBe(o.text[locale].after)
      // 1 秒より前には終えない（click を 300〜350ms 遅らせるブラウザーでも、click の前に終えない）。上限は、遅い環境の描画の遅れを含める
      const { upAt, endAt } = await page.evaluate(() => {
        const w = window as unknown as { __fdUpAt: number; __fdHeldEndAt: number }
        return { upAt: w.__fdUpAt, endAt: w.__fdHeldEndAt }
      })
      expect(endAt - upAt, "the hold ended this many ms after the release").toBeGreaterThanOrEqual(990)
      expect(endAt - upAt, "the hold ended this many ms after the release").toBeLessThan(2500)
      expect(await clicks(page)).toBe(0)
      await expect(page.getByRole("alertdialog")).toHaveCount(0)
    })

    // 次の押下（面の見出しへのタップ）が 1 秒より前に始まると、保持はその押下の click まで続く。以前は次の pointerdown で保持を終え、
    // その押下の下で文が変わった（PR #119 の差分のレビュー：英語の招待の Dialog で、メールアドレスの項目のボタンへのタップが、ロールの
    // 項目のボタンへ届いた）。見出しの pointerup の捕捉で見えている文と保持を読み、保持の終わりの時刻を、見出しの pointerup の時刻と
    // 比べる（その押下の click で終わる。その押下を離した時点から数え直す 1 秒の上限で終わったのではない）
    test(`Create & Edit, add member Dialog, ${locale}: after a touch tap that no click follows, the hold continues through the next tap and ends at its click`, async ({ page, isMobile }) => {
      test.skip(!isMobile, "touch taps need a touch project (mobile, webkit-mobile)")
      const o = overlayNamed("Create & Edit, add member Dialog")
      const { root, notice } = await tapWithoutClick(page, o, locale)
      await notice.evaluate((n) => {
        const w = window as unknown as { __fdAtNextUp?: { text: string | null; held: boolean; at: number }[] }
        w.__fdAtNextUp = []
        window.addEventListener(
          "pointerup",
          () => w.__fdAtNextUp!.push({ text: n.querySelector("p[aria-hidden=true]")?.textContent ?? null, held: n.hasAttribute("data-held"), at: performance.now() }),
          { capture: true, once: true }
        )
      })
      const title = (await root.locator("[data-slot=dialog-title], [data-slot=sheet-title]").boundingBox())!
      await page.touchscreen.tap(title.x + 8, title.y + title.height / 2)
      await expect(notice).not.toHaveAttribute("data-held", "")
      expect(await visibleText(notice)).toBe(o.text[locale].after)
      const { upAt, nextUp, endAt } = await page.evaluate(() => {
        const w = window as unknown as { __fdUpAt: number; __fdAtNextUp: { text: string | null; held: boolean; at: number }[]; __fdHeldEndAt: number }
        return { upAt: w.__fdUpAt, nextUp: w.__fdAtNextUp, endAt: w.__fdHeldEndAt }
      })
      // 次の押下は、最初のタップを離してから 1 秒より前に始まった。その pointerup の時点では、押した時点の文を保っている
      expect(nextUp.map(({ text, held }) => ({ text, held }))).toEqual([{ text: o.text[locale].before, held: true }])
      expect(nextUp[0].at - upAt, "the next tap was released this many ms after the first release").toBeLessThan(1000)
      expect(endAt - nextUp[0].at, "the hold ended this many ms after the next release").toBeGreaterThanOrEqual(0)
      expect(endAt - nextUp[0].at, "the hold ended this many ms after the next release").toBeLessThan(990)
      expect(await clicks(page)).toBe(1)
      await expect(page.getByRole("alertdialog")).toHaveCount(0)
    })
  }
})
