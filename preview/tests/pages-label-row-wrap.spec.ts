import { expect, test, type Page } from "@playwright/test"

import { NAKAMURA, submitSignIn } from "./pages-authentication-helpers"
import { control as backend, openOrganization, openProfile } from "./pages-settings-helpers"
import { checkShortTextSizes, ENLARGED_TEXT_SIZES, expectShortVisible, fieldOf, setTextSize, sizeName, type TextSize } from "./rule-error-layout"

// Item 50（PR #112 の独立レビュー M1）：Registry のページのラベルの行の短い文は、文字を大きくしても省かれず、すべて見える。
// 以前は収まらない部分を省いた（truncate）。ブラウザーの文字の大きさを 20px にした 320px の幅で、招待のメールアドレスは「「@」の…」
// しか見えず、全文は sr-only で画面になかった。修正の後は、収まらない場合に短い文を次の行へ送る（FieldLabelRow、FieldStatus）。
// 既定の文字の大きさ（16px）の 1280px と 390px では、短い文はラベルと同じ行にあり、入力欄と下の操作は動かない（main と同じ配置）。
// 短い文を示すページごとに 1 つ以上の項目を確かめる：Record Create（customer-form.tsx：手で組んだ行から FieldStatus に移した会社名、
// メールアドレスの FieldLabelRow）、Member Management の招待、Initial Setup の組織名、Role Management のロールの名前、
// Multi-step Registration の開始日、Sign In（auth-page-parts.tsx。Sign Up と Account Recovery も同じ部品）。修正の前の main では、
// 開始日と Sign In のほかは 20px の 320px で失敗する（開始日と Sign In の短い文は、どの大きさでも収まる）。
// 画面の幅を変えるため、デスクトップの project（desktop、webkit）で確かめる。
// 既定の文字の大きさ（16px）では、短い文がラベルと同じ行に収まる（行の高さが変わらず、下の内容が動かない）ことを、1280px、390px、
// 320px で確かめる（PR #132 の独立レビュー M1）。Record Create と Record Edit の会社名の英語の文字数の短い文は、以前の
// 「80 characters or fewer」が Linux の CI のフォント（DejaVu Sans）の 320px で次の行へ送られ、下の内容が 23.25px 動いた。
// 英語の任意の項目のラベル（"Additional seats Optional"、"Description Optional"。PR #96）は、日本語の「任意」より 26〜31px 長い。
// 短い文（"Digits only"、"≤ 200 characters"）と同じ行に収まることを、英語でも確かめる。320px の 288px の行で、DejaVu Sans では
// ラベル、間隔 12px、短い文の合計が 265.5px と 280.6px（PR #96 の検証。macOS の文字では 247.8px と 261.0px）。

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
  /** 既定の文字の大きさで、ほかに確かめる幅（checkShortTextSizes の widths） */
  widths?: readonly number[]
}

const showDetails = async (page: Page) => page.getByTestId("record-create-show-details").click()
const REG = "#/pages-contract-registration?route=workflow.contract-registration&customerId=cus_0002"

const CASES: Case[] = [
  { name: "Record Create, company name (FieldStatus), ja", url: "/#/pages-record-create", control: "#record-create-name", value: "あ".repeat(81), status: "[data-testid=record-create-name-result]", short: "80 文字以内にしてください", below: "#record-create-region" },
  { name: "Record Create, company name (FieldStatus), en", url: "/?locale=en#/pages-record-create", control: "#record-create-name", value: "a".repeat(81), status: "[data-testid=record-create-name-result]", short: "≤ 80 characters", below: "#record-create-region", widths: [340, 360] },
  { name: "Record Edit, company name (FieldStatus), en", url: "/?locale=en#/pages-record-edit?route=data.edit&customerId=cus_0002", setup: async (p) => expect(p.locator("#record-edit-name")).not.toHaveValue(""), control: "#record-edit-name", value: "a".repeat(81), status: "[data-testid=record-edit-name-result]", short: "≤ 80 characters", below: "#record-edit-region", widths: [340, 360] },
  { name: "Record Create, email, ja", url: "/#/pages-record-create", setup: showDetails, control: "#record-create-email", value: "yamada", short: "例：you@example.com", below: "#record-create-phone" },
  { name: "Record Create, email, en", url: "/?locale=en#/pages-record-create", setup: showDetails, control: "#record-create-email", value: "yamada", short: "e.g. you@example.com", below: "#record-create-phone" },
  { name: "Member Management, invite email, ja", url: "/#/pages-member-management", setup: async (p) => p.getByTestId("members-invite").click(), control: "[data-testid=members-invite-dialog] [data-testid=members-invite-email]", value: "@example.com", short: "「@」の前を入力", below: "[data-testid=members-invite-dialog] [role=radio]" },
  { name: "Member Management, invite email, en", url: "/?locale=en#/pages-member-management", setup: async (p) => p.getByTestId("members-invite").click(), control: "[data-testid=members-invite-dialog] [data-testid=members-invite-email]", value: "@example.com", short: "Add before \"@\"", below: "[data-testid=members-invite-dialog] [role=radio]" },
  { name: "Initial Setup, organization name, en", url: "/?locale=en#/pages-initial-setup", setup: async (p) => submitSignIn(p, NAKAMURA), control: "[data-testid=initial-setup-name]", value: "a".repeat(61), short: "≤ 60 characters", below: "[data-testid=initial-setup-next]" },
  { name: "Role Management, role name, ja", url: "/#/pages-role-management", setup: async (p) => p.getByTestId("roles-create").click(), control: "#roles-editor-name", value: "あ".repeat(41), short: "40 文字以内にしてください", below: "#roles-editor-description" },
  { name: "Multi-step Registration, start date, ja", url: `/${REG}`, control: "#registration-startDate", value: "2020-01-01", change: true, short: "2026/10/25〜2027/11/26", below: "[data-testid=registration-fee]" },
  { name: "Sign In, email, ja", url: "/#/pages-sign-in", control: "[data-testid=sign-in-email]", value: "@example.com", short: "「@」の前を入力", below: "[data-testid=sign-in-password]" },
  { name: "Multi-step Registration, extra seats (optional mark), en", url: `/?locale=en${REG}`, control: "#registration-extraSeats", value: "1a", change: true, short: "Digits only", below: "[data-testid=registration-fee]" },
  { name: "Role Management, description (optional mark), en", url: "/?locale=en#/pages-role-management", setup: async (p) => p.getByTestId("roles-create").click(), control: "#roles-editor-description", value: "a".repeat(201), short: "≤ 200 characters", below: "[data-testid=roles-editor-save]" },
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
    expect(CASES.length).toBe(13)
  })
  for (const name of [
    "Record Create, company name (FieldStatus), ja",
    "Record Create, company name (FieldStatus), en",
    "Record Edit, company name (FieldStatus), en",
    "Record Create, email, ja",
    "Record Create, email, en",
    "Member Management, invite email, ja",
    "Member Management, invite email, en",
    "Initial Setup, organization name, en",
    "Role Management, role name, ja",
    "Multi-step Registration, start date, ja",
    "Sign In, email, ja",
    "Multi-step Registration, extra seats (optional mark), en",
    "Role Management, description (optional mark), en",
  ]) {
    test(`${name}: the short text is fully visible at 320px with 20px text and at 390px with 24px text; at 16px text the layout does not change`, async ({ page, isMobile }) => {
      test.skip(isMobile, "画面の幅を変えるため、デスクトップの project で確かめる")
      const c = caseNamed(name)
      await page.goto(c.url)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      if (c.setup) await c.setup(page)
      const control = page.locator(c.control)
      await control.waitFor()
      await checkShortTextSizes(page, { control, value: c.value, change: c.change, status: c.status, short: c.short, below: page.locator(c.below).first(), widths: c.widths })
    })
  }
})

// 行の幅より長い短い文（実際の短い文は、どの大きさでも行の幅より短い）。FieldStatus は、その文の中で折り返し、省かない
// （[overflow-wrap:anywhere]。区切りのない英字の列も折り返す）。FieldLabelRow が折り返しても FieldStatus が truncate のままでは、
// 行の幅を超える文は省かれる。実際の短い文だけの検品では、この誤りを見つけられなかった（PR #132 の独立レビュー N2、変異 M7）。
// 表示した短い文の要素の文字を、長い文に置き換えて確かめる（部品の class はそのまま）
test.describe("item 50: a short text longer than the whole label row wraps inside itself (synthetic)", { tag: "@webkit" }, () => {
  // 日本語（文字の間で折り返せる）と、区切りのない英字の列（overflow-wrap: anywhere でだけ折り返せる）
  const LONG = { "Japanese, 80 characters": "あいうえおかきくけこ".repeat(8), "Latin without spaces, 80 characters": "W".repeat(80) } as const
  for (const kind of ["Japanese, 80 characters", "Latin without spaces, 80 characters"] as const) {
    test(`${kind}: fully visible, below the label, at 1280px and 320px`, async ({ page, isMobile }) => {
      test.skip(isMobile, "画面の幅を変えるため、デスクトップの project で確かめる")
      const text = LONG[kind]
      await page.goto("/#/pages-record-create")
      await page.waitForFunction(() => window.__fdReference !== undefined)
      const name = page.locator("#record-create-name")
      await name.fill("x")
      await name.fill("")
      await name.blur()
      const status = page.getByTestId("record-create-name-result")
      await expect(status).toHaveText("入力してください")
      await status.evaluate((el, t) => void (el.textContent = t), text)
      const label = fieldOf(name).locator("[data-slot=field-label]").first()
      for (const size of [{ width: 1280, height: 900, font: 16 }, { width: 320, height: 800, font: 16 }] satisfies TextSize[]) {
        await setTextSize(page, size, name)
        const at = sizeName(size)
        // 行の幅を超えるため、次の行の先頭へ送られ、その中で複数の行に折り返す
        const [s, l] = [(await status.boundingBox())!, (await label.boundingBox())!]
        expect(s.y, `the long short text is not below the label at ${at}`).toBeGreaterThanOrEqual(l.y + l.height - 0.5)
        expect(s.height, `the long short text does not wrap at ${at}`).toBeGreaterThan(l.height * 1.5)
        await expectShortVisible(status, text, at)
      }
    })
  }
})

// ------------------------------------------------------------------ 設定の保存の状態（SettingRow と SettingSaveStatus。PR #132 の独立レビュー S1）
// 設定の名前の行の終わりの短い文（保存の結果）は、以前は状態の場所（名前の行の半分まで）に収まらない部分を省いた（truncate。Item 43 で
// 追加し、v0.1.1 にはない）。16px の 320px でも、Profile の「一覧の表示の密度」の「保存できませんでした」と「ほかの場所で変更済み」は、
// 122px の場所に 139〜140px の文で、一部しか見えなかった。英語の「Changed elsewhere」（150px）は Organization の Switch の行で 390px と
// 360px、「標準の表示言語」の行の日本語の失敗の文は 768px（100px の場所）で、同じく省かれていた。
// 修正の後は、省かずに折り返す。既定の文字の大きさでは 1 行に収まるように、v0.1.2 で加えた短い文を短くし、状態の場所を名前の行の 65% まで
// にした。名前の行が最も狭いのは、選択の項目が名前の横に並ぶ幅の下限（480px）で 168px。いちばん長い文は v0.1.1 からの「保存しました」（106px）。
// 16px では、示した短い文が省かれず 1 行にあることと、保存の後に現れうるほかの文（状態の場所の幅を決める、見えない文）も 1 行に収まることを
// 確かめる。文字を大きくした画面では、短い文が省かれずにすべて見える（折り返してよい）
type StatusCase = {
  name: string
  open: (page: Page) => Promise<void>
  key: string
  outcome: "failed" | "conflict"
  /** 保存の結果を起こす操作 */
  change: (page: Page) => Promise<void>
  status: string
  short: string
}

const chooseOption = async (page: Page, trigger: string, option: string) => {
  await page.getByTestId(trigger).click()
  await page.getByRole("option", { name: option, exact: true }).click({ scroll: "none" })
}
const openOrganizationEn = async (page: Page) => {
  await page.goto("about:blank")
  await page.goto("/?locale=en#/pages-organization-settings")
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("org-name-input")).toHaveValue("本社営業部")
}

const STATUS_CASES: StatusCase[] = [
  { name: "Profile, list density (Select), conflict, ja", open: openProfile, key: "density", outcome: "conflict", change: (p) => chooseOption(p, "preference-density", "コンパクト"), status: "preference-density-status", short: "変更が競合" },
  { name: "Organization, default display language (Select), failed, ja", open: openOrganization, key: "defaultLanguage", outcome: "failed", change: (p) => chooseOption(p, "standard-defaultLanguage", "English"), status: "standard-defaultLanguage-status", short: "保存に失敗" },
  { name: "Organization, default display language (Select), failed, en", open: openOrganizationEn, key: "defaultLanguage", outcome: "failed", change: (p) => chooseOption(p, "standard-defaultLanguage", "English"), status: "standard-defaultLanguage-status", short: "Not saved" },
  { name: "Organization, security email policy (Switch), conflict, en", open: openOrganizationEn, key: "enforceSecurityEmail", outcome: "conflict", change: (p) => p.getByTestId("policy-enforceSecurityEmail").click(), status: "policy-enforceSecurityEmail-status", short: "Conflict" },
]
/** 既定の文字の大きさで確かめる幅：1280px、検証画面の Sidebar が現れる 768px、選択の項目が名前の横に並ぶ幅の下限 480px、390px〜320px */
const STATUS_WIDTHS = [1280, 768, 480, 390, 360, 320] as const

test.describe("item 50: the settings save status is never cut; at 16px text it stays on one line down to 320px (SettingRow)", { tag: "@webkit" }, () => {
  test("every case is registered once", () => {
    expect(new Set(STATUS_CASES.map((c) => c.name)).size).toBe(STATUS_CASES.length)
    expect(STATUS_CASES.length).toBe(4)
  })
  for (const name of [
    "Profile, list density (Select), conflict, ja",
    "Organization, default display language (Select), failed, ja",
    "Organization, default display language (Select), failed, en",
    "Organization, security email policy (Switch), conflict, en",
  ]) {
    test(`${name}: the short text is fully visible and on one line at 16px text; fully visible at 320px/20px and 390px/24px`, async ({ page, isMobile }) => {
      test.skip(isMobile, "画面の幅を変えるため、デスクトップの project で確かめる")
      const c = STATUS_CASES.find((x) => x.name === name)!
      await c.open(page)
      await backend(page).setKeyOutcome(c.key, c.outcome)
      await c.change(page)
      const status = page.getByTestId(c.status)
      await expect(status).toHaveAttribute("data-state", c.outcome)
      // 見える短い文（状態の場所の、見えない文は CSS の生成内容のため、DOM の文字列で探すと見える文だけが当たる）
      const slot = status.locator("[data-slot=setting-save-status-short]")
      const text = slot.getByText(c.short, { exact: true })
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      const sizes: TextSize[] = [...STATUS_WIDTHS.map((width) => ({ width, height: 900, font: 16 })), ...ENLARGED_TEXT_SIZES]
      for (const size of sizes) {
        await setTextSize(page, size, status)
        const at = sizeName(size)
        await expectShortVisible(text, c.short, at)
        if (size.font !== 16) continue
        const m = await slot.evaluate((el, t) => {
          const visible = [...el.querySelectorAll<HTMLElement>("span")].find((x) => x.textContent === t && x.children.length === 0)!
          const lineHeight = parseFloat(getComputedStyle(visible).lineHeight)
          // 保存の後に現れうる文（幅を決める、見えない文）。収まらない文は、場所の外へはみ出す（scrollWidth が clientWidth を超える）
          const kept = [...el.querySelectorAll<HTMLElement>(":scope > span[data-text]")]
          return {
            height: visible.getBoundingClientRect().height,
            lineHeight,
            slot: Math.round(el.getBoundingClientRect().width * 100) / 100,
            overflowing: kept.filter((x) => x.scrollWidth > x.clientWidth).map((x) => `${x.dataset.text} (${x.scrollWidth} > ${x.clientWidth})`),
            kept: kept.length,
          }
        }, c.short)
        expect(m.height, `the short text "${c.short}" wraps at ${at} (${m.height}px, line ${m.lineHeight}px, slot ${m.slot}px)`).toBeLessThan(m.lineHeight * 1.5)
        expect(m.kept, `the status keeps no width at ${at}`).toBeGreaterThan(0)
        expect(m.overflowing, `texts that a save can show do not fit on one line at ${at} (slot ${m.slot}px)`).toEqual([])
      }
    })
  }

  // 状態の場所より長い文（合成。利用する側が texts で長い文を渡した場合など）。この画面の既定の文は、確かめたどの大きさでも状態の場所に
  // 収まるため、実際の文だけでは、見える文に truncate が残っても見つけられない（変異 S1-trunc は上の 4 項目をすべて通った）。
  // 見える文の要素の文字を長い文に置き換え、省かれずに状態の場所の中で折り返すことを確かめる
  const LONG_STATUS = { "Japanese, 40 characters": "あいうえおかきくけこ".repeat(4), "Latin without spaces, 40 characters": "W".repeat(40) } as const
  for (const kind of ["Japanese, 40 characters", "Latin without spaces, 40 characters"] as const) {
    test(`a status text longer than its slot (${kind}, synthetic) wraps inside the slot and is fully visible at 1280px and 320px`, async ({ page, isMobile }) => {
      test.skip(isMobile, "画面の幅を変えるため、デスクトップの project で確かめる")
      const text = LONG_STATUS[kind]
      await openProfile(page)
      await backend(page).setKeyOutcome("density", "conflict")
      await chooseOption(page, "preference-density", "コンパクト")
      const status = page.getByTestId("preference-density-status")
      await expect(status).toHaveAttribute("data-state", "conflict")
      const slot = status.locator("[data-slot=setting-save-status-short]")
      // 見える文の要素：状態の場所の中で、子の要素がなく文字を持つ span（幅を決める見えない文は、CSS の生成内容で文字を持たない）
      const replaced = await slot.evaluate((el, t) => {
        const spans = [...el.querySelectorAll("span")].filter((x) => x.children.length === 0 && (x.textContent ?? "") !== "")
        if (spans.length !== 1) return spans.length
        spans[0].textContent = t
        return 1
      }, text)
      expect(replaced, "the status shows exactly one visible text element").toBe(1)
      const visible = slot.getByText(text, { exact: true })
      for (const size of [{ width: 1280, height: 900, font: 16 }, { width: 320, height: 800, font: 16 }] satisfies TextSize[]) {
        await setTextSize(page, size, status)
        const at = sizeName(size)
        await expectShortVisible(visible, text, at)
        const m = await visible.evaluate((el) => {
          const slotBox = el.closest("[data-slot=setting-save-status-short]")!.getBoundingClientRect()
          const box = el.getBoundingClientRect()
          return { height: box.height, lineHeight: parseFloat(getComputedStyle(el).lineHeight), right: box.right, slotRight: slotBox.right, slotLeft: slotBox.left, left: box.left }
        })
        expect(m.height, `the long status text does not wrap at ${at}`).toBeGreaterThan(m.lineHeight * 1.5)
        expect(m.left, `the long status text starts outside its slot at ${at}`).toBeGreaterThanOrEqual(m.slotLeft - 0.5)
        expect(m.right, `the long status text ends outside its slot at ${at}`).toBeLessThanOrEqual(m.slotRight + 0.5)
      }
    })
  }
})
