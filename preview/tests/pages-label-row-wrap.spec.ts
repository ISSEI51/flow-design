import { expect, test, type Page } from "@playwright/test"

import { NAKAMURA, submitSignIn } from "./pages-authentication-helpers"
import { checkShortTextSizes } from "./rule-error-layout"

// Item 50（PR #112 の独立レビュー M1）：Registry のページのラベルの行の短い文は、文字を大きくしても省かれず、すべて見える。
// 以前は収まらない部分を省いた（truncate）。ブラウザーの文字の大きさを 20px にした 320px の幅で、招待のメールアドレスは「「@」の…」
// しか見えず、全文は sr-only で画面になかった。修正の後は、収まらない場合に短い文を次の行へ送る（FieldLabelRow、FieldStatus）。
// 既定の文字の大きさ（16px）の 1280px と 390px では、短い文はラベルと同じ行にあり、入力欄と下の操作は動かない（main と同じ配置）。
// 短い文を示すページごとに 1 つ以上の項目を確かめる：Record Create（customer-form.tsx：手で組んだ行から FieldStatus に移した会社名、
// メールアドレスの FieldLabelRow）、Member Management の招待、Initial Setup の組織名、Role Management のロールの名前、
// Multi-step Registration の開始日、Sign In（auth-page-parts.tsx。Sign Up と Account Recovery も同じ部品）。修正の前の main では、
// 開始日と Sign In のほかは 20px の 320px で失敗する（開始日と Sign In の短い文は、どの大きさでも収まる）。
// 画面の幅を変えるため、デスクトップの project（desktop、webkit）で確かめる。

type Case = {
  name: string
  url: string
  setup?: (page: Page) => Promise<void>
  control: string
  value: string
  change?: boolean
  status?: string
  short: string
  below: string
}

const showDetails = async (page: Page) => page.getByTestId("record-create-show-details").click()
const REG = "#/pages-contract-registration?route=workflow.contract-registration&customerId=cus_0002"

const CASES: Case[] = [
  { name: "Record Create, company name (FieldStatus), ja", url: "/#/pages-record-create", control: "#record-create-name", value: "あ".repeat(81), status: "[data-testid=record-create-name-result]", short: "80 文字以内にしてください", below: "#record-create-region" },
  { name: "Record Create, company name (FieldStatus), en", url: "/?locale=en#/pages-record-create", control: "#record-create-name", value: "a".repeat(81), status: "[data-testid=record-create-name-result]", short: "80 characters or fewer", below: "#record-create-region" },
  { name: "Record Create, email, ja", url: "/#/pages-record-create", setup: showDetails, control: "#record-create-email", value: "yamada", short: "例：you@example.com", below: "#record-create-phone" },
  { name: "Record Create, email, en", url: "/?locale=en#/pages-record-create", setup: showDetails, control: "#record-create-email", value: "yamada", short: "e.g. you@example.com", below: "#record-create-phone" },
  { name: "Member Management, invite email, ja", url: "/#/pages-member-management", setup: async (p) => p.getByTestId("members-invite").click(), control: "[data-testid=members-invite-dialog] [data-testid=members-invite-email]", value: "@example.com", short: "「@」の前を入力", below: "[data-testid=members-invite-dialog] [role=radio]" },
  { name: "Member Management, invite email, en", url: "/?locale=en#/pages-member-management", setup: async (p) => p.getByTestId("members-invite").click(), control: "[data-testid=members-invite-dialog] [data-testid=members-invite-email]", value: "@example.com", short: "Add before \"@\"", below: "[data-testid=members-invite-dialog] [role=radio]" },
  { name: "Initial Setup, organization name, en", url: "/?locale=en#/pages-initial-setup", setup: async (p) => submitSignIn(p, NAKAMURA), control: "[data-testid=initial-setup-name]", value: "a".repeat(61), short: "≤ 60 characters", below: "[data-testid=initial-setup-next]" },
  { name: "Role Management, role name, ja", url: "/#/pages-role-management", setup: async (p) => p.getByTestId("roles-create").click(), control: "#roles-editor-name", value: "あ".repeat(41), short: "40 文字以内にしてください", below: "#roles-editor-description" },
  { name: "Multi-step Registration, start date, ja", url: `/${REG}`, control: "#registration-startDate", value: "2020-01-01", change: true, short: "2026/10/25〜2027/11/26", below: "[data-testid=registration-fee]" },
  { name: "Sign In, email, ja", url: "/#/pages-sign-in", control: "[data-testid=sign-in-email]", value: "@example.com", short: "「@」の前を入力", below: "[data-testid=sign-in-password]" },
]

/** 名前の項目（CASES）。CI の判定（scripts/quality/parallel-skip-source.mjs）は、文字列の配列の for-of で登録したテストの skip だけを確かめられる */
const caseNamed = (name: string) => {
  const c = CASES.find((x) => x.name === name)
  if (!c) throw new Error(`no case named ${name}`)
  return c
}

test.describe("item 50: the short text of the label row is not cut when the text is enlarged (registry pages)", { tag: "@webkit" }, () => {
  test("every case is registered once", () => {
    expect(new Set(CASES.map((c) => c.name)).size).toBe(CASES.length)
    expect(CASES.length).toBe(10)
  })
  for (const name of [
    "Record Create, company name (FieldStatus), ja",
    "Record Create, company name (FieldStatus), en",
    "Record Create, email, ja",
    "Record Create, email, en",
    "Member Management, invite email, ja",
    "Member Management, invite email, en",
    "Initial Setup, organization name, en",
    "Role Management, role name, ja",
    "Multi-step Registration, start date, ja",
    "Sign In, email, ja",
  ]) {
    test(`${name}: the short text is fully visible at 320px with 20px text and at 390px with 24px text; at 16px text the layout does not change`, async ({ page, isMobile }) => {
      test.skip(isMobile, "画面の幅を変えるため、デスクトップの project で確かめる")
      const c = caseNamed(name)
      await page.goto(c.url)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      if (c.setup) await c.setup(page)
      const control = page.locator(c.control)
      await control.waitFor()
      await checkShortTextSizes(page, { control, value: c.value, change: c.change, status: c.status, short: c.short, below: page.locator(c.below).first() })
    })
  }
})
