import { expect, test, type Locator, type Page } from "@playwright/test"

import { revealOption } from "./helpers"
import { users } from "./patterns-integration-helpers"
import { checkShortTextSizes } from "./rule-error-layout"

// Item 50（PR #112 の独立レビュー M1）：Gallery の例のラベルの行の短い文は、文字を大きくしても省かれず、すべて見える。
// 以前は収まらない部分を省いた（truncate）。修正の後は、収まらない場合に短い文を次の行へ送る（FieldLabelRow、FieldStatus）。
// 既定の文字の大きさ（16px）の 1280px と 390px では、短い文はラベルと同じ行にあり、入力欄と下の操作は動かない（main と同じ配置）。
// 項目は、修正の前に省かれていた項目から選び、手で組んだ行から FieldStatus に移した行（顧客コード、郵便番号、住所、招待のメール
// アドレス、利用人数）を加えた。修正の前の main では、招待のメールアドレスと利用人数のほかは 20px の 320px で失敗する（顧客コードは
// 短い文を「例：C-0123」に変えたため、文の確認で失敗する。以前の文は 16px でも省かれていた）。
// 画面の幅を変えるため、デスクトップの project（desktop、webkit）で確かめる。
// 既定の文字の大きさ（16px）では、短い文がラベルと同じ行に収まる（行の高さが変わらず、下の内容が動かない）ことを、320px と、行が最も
// 狭くなる幅で確かめる（PR #132 の独立レビュー M1）。開始日と終了日の 2 列の行は、2 列に切り替わる幅（領域が 28rem。Create & Edit と
// Form Layout は 480px）で最も狭く（216px）、検証画面では Sidebar が現れる 768px でも狭い。修正の前は、終了日の「開始日以降にしてください」
// と「Start date or later」がその幅で次の行へ送られ、下の内容が 23.25px 動いた（新しい文は「開始日以降の日付」と「≥ start」）。住所の補完の
// 結果の英語の「Filled from the postal code」は 320px で同じく動いた（新しい文は「From postal code」）。

type Locale = "ja" | "en"
type Case = {
  name: string
  locale: Locale
  url: string
  setup?: (page: Page, locale: Locale) => Promise<void>
  control: string
  target?: string
  value: string
  change?: boolean
  status?: string
  short: string
  below: string
  /** 既定の文字の大きさで、ほかに確かめる幅（checkShortTextSizes の widths） */
  widths?: readonly number[]
}

/** 郵便番号から住所を補完した結果の英語の短い文（forms-copy.ts の「郵便番号から入力しました」） */
const ADDRESS_FILLED_EN = "From postal code"
const at = (locale: Locale, hash: string) => `/${locale === "en" ? "?locale=en" : ""}#/${hash}`
const fast = async (page: Page) => {
  await page.waitForFunction(() => window.__fdFormsServer !== undefined)
  await page.evaluate(() => void Object.assign(window.__fdFormsServer!.latency, { save: 150, check: 120, autofill: 150, action: 120, import: 240, draft: 60 }))
}
async function choose(page: Page, trigger: Locator, label: string | RegExp) {
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await trigger.click()
  const option = page.getByRole("listbox").getByRole("option", { name: label, exact: typeof label === "string" })
  await revealOption(option)
  await option.click({ scroll: "none" })
  await expect(page.getByRole("listbox")).toHaveCount(0)
}
/** 契約の登録の、利用人数と開始日の手順まで進める */
async function contractTerms(page: Page, locale: Locale) {
  const en = locale === "en"
  await fast(page)
  await choose(page, page.locator("#ms-contractType"), en ? "New contract" : "新規の契約")
  await page.getByTestId("ms-next").click()
  await choose(page, page.locator("#ms-customerId"), /^C-0001 /)
  await page.getByTestId("ms-next").click()
  await expect(page.locator("#ms-seats")).toBeVisible()
}
async function piLogin(page: Page) {
  await page.waitForFunction(() => Boolean((window as unknown as { __fdPi?: unknown }).__fdPi))
  await page.evaluate((id) => (window as unknown as { __fdPi: { config: { setupDone: string[] } } }).__fdPi.config.setupDone.push(id), users.sato.id)
  const login = page.getByTestId("pi-login")
  await expect(login).toBeVisible()
  await login.locator("input[type=email]").fill(users.sato.email)
  await login.locator("input[type=password]").fill("flow-design")
  await page.getByTestId("login-submit").click()
  await expect(page.getByTestId("edit-form")).toBeVisible()
}
/** 開始日を入れてから（終了日が開始日より前のエラーを出すため） */
const withStart = (start: string, setup?: (page: Page, locale: Locale) => Promise<void>) => async (page: Page, locale: Locale) => {
  if (setup) await setup(page, locale)
  await page.locator(start).fill("2027-04-01")
}
/** 開始日と終了日の行が狭い幅（2 列に切り替わる 480px から、検証画面の Sidebar の横で狭い 768〜1024px まで） */
const END_WIDTHS = [480, 540, 600, 640, 700, 768, 800, 900, 1024] as const
/** 終了日が開始日より前の短い文（rule-shorts.ts の END_AFTER_START_SHORT） */
const endShort = (locale: Locale) => (locale === "en" ? "≥ start" : "開始日以降の日付")
const CASES: Case[] = [
  // Create & Edit の顧客のフォーム
  { name: "Create & Edit, customer phone, en", locale: "en", url: at("en", "create-edit"), setup: fast, control: "#ce-phone", value: "03 1234 5678", short: "e.g. 03-1234-5678", below: "#ce-zip" },
  { name: "Create & Edit, customer code (FieldStatus), ja", locale: "ja", url: at("ja", "create-edit"), setup: fast, control: "#ce-code", value: "x", status: "[data-testid=ce-code-result]", short: "例：C-0123", below: "#ce-email" },
  { name: "Create & Edit, postal code (FieldStatus), en", locale: "en", url: at("en", "create-edit"), setup: fast, control: "#ce-zip", value: "12", status: "[data-testid=ce-zip-rule]", short: "Enter 7 digits", below: "#ce-address" },
  { name: "Create & Edit, address lookup result (FieldStatus, muted), ja", locale: "ja", url: at("ja", "create-edit"), setup: fast, control: "#ce-zip", target: "#ce-address", value: "9999999", change: true, status: "[data-testid=ce-zip-result]", short: "住所が見つかりませんでした", below: "#ce-plan" },
  // 既定の文字の大きさで、行が最も狭い幅に収まる（PR #132 の独立レビュー M1）
  ...(["ja", "en"] as const).flatMap((locale): Case[] => [
    { name: `Create & Edit, end date, ${locale}`, locale, url: at(locale, "create-edit"), setup: withStart("#ce-start", fast), control: "#ce-end", value: "2027-03-01", change: true, short: endShort(locale), below: "#ce-note", widths: END_WIDTHS },
    { name: `Form Layout, end date, ${locale}`, locale, url: at(locale, "form-layout"), setup: withStart("#fl-start"), control: "#fl-end", value: "2027-03-01", change: true, short: endShort(locale), below: "#fl-limit", widths: END_WIDTHS },
    { name: `forms app new customer, end date, ${locale}`, locale, url: at(locale, "forms-app?page=customer-new"), setup: withStart("#new-start", fast), control: "#new-end", value: "2027-03-01", change: true, short: endShort(locale), below: "#new-note", widths: END_WIDTHS },
  ]),
  { name: "Create & Edit, address lookup filled (FieldStatus, muted), en", locale: "en", url: at("en", "create-edit"), setup: fast, control: "#ce-zip", target: "#ce-address", value: "5300001", change: true, status: "[data-testid=ce-zip-result]", short: ADDRESS_FILLED_EN, below: "#ce-plan", widths: [340, 360] },
  { name: "forms app new customer, address lookup filled (FieldStatus, muted), en", locale: "en", url: at("en", "forms-app?page=customer-new"), setup: fast, control: "#new-zip", target: "#new-address", value: "5300001", change: true, status: "[data-testid=new-zip-result]", short: ADDRESS_FILLED_EN, below: "#new-plan", widths: [340, 360] },
  // Create & Edit の招待のメールアドレス（手で組んだ行から移した FieldStatus）。担当者の追加の Dialog のメールアドレスは最後の項目で、
  // 下の操作（Dialog の footer）は、保存できない理由（SaveBlockerNotice）の文が変わると main でも動く（1280px で 29px。押している間は
  // 文を保つ）。そのため、Dialog の項目は Registry の Member Management の招待で確かめる（下の操作は Dialog の本文の中のロール）
  { name: "Create & Edit, invite email (FieldStatus), ja", locale: "ja", url: at("ja", "create-edit"), setup: fast, control: "#invite-email", value: "@example.com", status: "[data-testid=invite-email-result]", short: "「@」の前を入力", below: "[data-testid=invite-form] button[type=submit]" },
  // Form Layout の請求先
  { name: "Form Layout, recipient email, ja", locale: "ja", url: at("ja", "form-layout"), control: "#fl-email", value: "@example.com", short: "「@」の前を入力", below: "#fl-start" },
  // Multi-step Workflow の契約の登録
  { name: "Multi-step Workflow, seats (FieldStatus), ja", locale: "ja", url: at("ja", "multi-step"), setup: contractTerms, control: "#ms-seats", value: "0", status: "[data-testid=ms-seats-result]", short: "1〜999 の整数で入力", below: "#ms-start" },
  // 検証画面の設定
  { name: "forms app settings, recipient email, ja", locale: "ja", url: at("ja", "forms-app?page=settings"), setup: fast, control: "#settings-billing-email", value: "@example.com", short: "「@」の前を入力", below: "[data-testid=settings-billing-save]" },
  // Patterns Integration の顧客の編集
  { name: "Patterns Integration, customer phone, en", locale: "en", url: at("en", "patterns-integration?page=customer-edit&id=c02"), setup: piLogin, control: "#pi-edit-phone", value: "03 1234 5678", short: "e.g. 03-1234-5678", below: "#pi-edit-plan" },
]

/** 名前の項目（CASES）。CI の判定（scripts/quality/parallel-skip-source.mjs）は、文字列の配列の for-of で登録したテストの skip だけを確かめられる */
const caseNamed = (name: string) => {
  const c = CASES.find((x) => x.name === name)
  if (!c) throw new Error(`no case named ${name}`)
  return c
}

test.describe("item 50: the short text of the label row is not cut when the text is enlarged (gallery examples)", { tag: "@webkit" }, () => {
  test("every case is registered once", () => {
    expect(new Set(CASES.map((c) => c.name)).size).toBe(CASES.length)
    expect(CASES.length).toBe(17)
  })
  for (const name of [
    "Create & Edit, customer phone, en",
    "Create & Edit, customer code (FieldStatus), ja",
    "Create & Edit, postal code (FieldStatus), en",
    "Create & Edit, address lookup result (FieldStatus, muted), ja",
    "Create & Edit, end date, ja",
    "Form Layout, end date, ja",
    "forms app new customer, end date, ja",
    "Create & Edit, end date, en",
    "Form Layout, end date, en",
    "forms app new customer, end date, en",
    "Create & Edit, address lookup filled (FieldStatus, muted), en",
    "forms app new customer, address lookup filled (FieldStatus, muted), en",
    "Create & Edit, invite email (FieldStatus), ja",
    "Form Layout, recipient email, ja",
    "Multi-step Workflow, seats (FieldStatus), ja",
    "forms app settings, recipient email, ja",
    "Patterns Integration, customer phone, en",
  ]) {
    test(`${name}: the short text is fully visible at 320px with 20px text and at 390px with 24px text; at 16px text the layout does not change`, async ({ page, isMobile }) => {
      test.skip(isMobile, "画面の幅を変えるため、デスクトップの project で確かめる")
      const c = caseNamed(name)
      await page.goto(c.url)
      await page.waitForLoadState("domcontentloaded")
      if (c.setup) await c.setup(page, c.locale)
      const control = page.locator(c.control)
      await expect(control).toBeVisible()
      await checkShortTextSizes(page, {
        control,
        target: c.target ? page.locator(c.target) : undefined,
        value: c.value,
        change: c.change,
        status: c.status,
        short: c.short,
        below: page.locator(c.below).first(),
        widths: c.widths,
      })
    })
  }
})
