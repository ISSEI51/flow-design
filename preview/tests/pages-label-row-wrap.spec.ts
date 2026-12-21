import { expect, test, type Locator, type Page } from "@playwright/test"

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

// ------------------------------------------------------------------ 結果が不明の英語の短い文（Item 50 の追補。PR #132 の差分のレビュー D1）
// 以前の「Unknown」は、何が不明かを示さなかった。保存の規則（実際の結果を確かめられない保存は「結果が不明」と示す）に合わせ、保存の結果を
// 確かめていないことを示す「Unverified」にする（日本語の「結果が不明」は変えない）。文を変えても、状態の場所の幅を広げない：「Unverified」は、
// 保存の後に現れうるほかの文（幅を決める見えない文）のいちばん長い幅を超えない。既定の文字の大きさでは、名前の行が最も狭い場合（480px の
// 選択の行で 168px）にも 1 行に収まり、省かれない。修正の前の main では「Unknown」が示され、文の確認で失敗する。幅の確認は、収まらない文の
// 変異（「Result unknown」は macOS と Linux のフォントで、「Unconfirmed」は Linux のフォントで 109.2px を超える）で確かめた
// 結果が不明は、項目ごとの結果（setKeyOutcome の unknown は複数の項目の保存だけ）ではなく、要求が届かなかった失敗（network-before）で起こす
type UnknownCase = Omit<StatusCase, "key" | "outcome"> & { kind: string }
const UNKNOWN_CASES: UnknownCase[] = [
  { name: "Organization, default display language (Select), unknown, en", open: openOrganizationEn, kind: "settings.policy.set", change: (p) => chooseOption(p, "standard-defaultLanguage", "English"), status: "standard-defaultLanguage-status", short: "Unverified" },
  { name: "Organization, security email policy (Switch), unknown, en", open: openOrganizationEn, kind: "settings.policy.set", change: (p) => p.getByTestId("policy-enforceSecurityEmail").click(), status: "policy-enforceSecurityEmail-status", short: "Unverified" },
]

test.describe("item 50 follow-up: the English unknown-result text says that the save result is unverified, and fits the status slot (SettingRow)", { tag: "@webkit" }, () => {
  test("every case is registered once", () => {
    expect(new Set(UNKNOWN_CASES.map((c) => c.name)).size).toBe(UNKNOWN_CASES.length)
    expect(UNKNOWN_CASES.length).toBe(2)
  })
  for (const name of ["Organization, default display language (Select), unknown, en", "Organization, security email policy (Switch), unknown, en"]) {
    test(`${name}: shows "Unverified"; at 16px text it is on one line, not cut, and not wider than the other texts a save can show`, async ({ page, isMobile }) => {
      test.skip(isMobile, "画面の幅を変えるため、デスクトップの project で確かめる")
      const c = UNKNOWN_CASES.find((x) => x.name === name)!
      await c.open(page)
      await backend(page).failNext(c.kind, "network-before")
      await c.change(page)
      const status = page.getByTestId(c.status)
      await expect(status).toHaveAttribute("data-state", "unknown")
      const slot = status.locator("[data-slot=setting-save-status-short]")
      await expect(slot.locator("[data-slot=setting-save-status-text]")).toHaveText(c.short)
      const text = slot.getByText(c.short, { exact: true })
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      for (const width of STATUS_WIDTHS) {
        const size = { width, height: 900, font: 16 }
        await setTextSize(page, size, status)
        const at = sizeName(size)
        await expectShortVisible(text, c.short, at)
        const m = await slot.evaluate((el, t) => {
          const visible = [...el.querySelectorAll<HTMLElement>("span")].find((x) => x.textContent === t && x.children.length === 0)!
          // 見えない文の、文字の幅（グリッドの列の幅に広げずに測る）
          const kept = [...el.querySelectorAll<HTMLElement>(":scope > span[data-text]")]
          const widths = kept.map((x) => {
            const saved = x.getAttribute("style")
            x.style.width = "max-content"
            const w = x.getBoundingClientRect().width
            if (saved === null) x.removeAttribute("style")
            else x.setAttribute("style", saved)
            return { text: x.dataset.text ?? "", w: Math.round(w * 100) / 100 }
          })
          const own = widths.filter((x) => x.text === t)
          const others = widths.filter((x) => x.text !== t)
          return {
            height: visible.getBoundingClientRect().height,
            lineHeight: parseFloat(getComputedStyle(visible).lineHeight),
            slot: Math.round(el.getBoundingClientRect().width * 100) / 100,
            own: own.map((x) => x.w),
            widestOther: Math.max(...others.map((x) => x.w)),
            widestOtherText: others.reduce((a, b) => (b.w > a.w ? b : a)).text,
            overflowing: kept.filter((x) => x.scrollWidth > x.clientWidth).map((x) => `${x.dataset.text} (${x.scrollWidth} > ${x.clientWidth})`),
          }
        }, c.short)
        expect(m.height, `"${c.short}" wraps at ${at} (${m.height}px, line ${m.lineHeight}px, slot ${m.slot}px)`).toBeLessThan(m.lineHeight * 1.5)
        expect(m.own, `the status keeps no width for "${c.short}" at ${at}`).toHaveLength(1)
        expect(m.own[0], `"${c.short}" is wider than the widest other text a save can show ("${m.widestOtherText}", ${m.widestOther}px) at ${at}: the status slot would widen`).toBeLessThanOrEqual(m.widestOther)
        expect(m.overflowing, `texts that a save can show do not fit on one line at ${at} (slot ${m.slot}px)`).toEqual([])
      }
    })
  }
})

// ------------------------------------------------------------------ 設定の名前の行の配置（Item 50 の追補。PR #132 の差分のレビュー D2、PR #135 の独立レビュー M1、L2）
// 文字を大きくした画面（ルートの文字の大きさが 16px より大きい）：以前は、状態の場所が名前の行の 65% まで広がり、名前が 1 行に 2〜3 文字に
// なった（Organization の「セキュリティの通知をメールで必ず送る」は、320px・20px で、状態が現れると 2 行から 9 行になった）。修正の後は、
// 名前の横に収まらない状態を名前の下（次の行の先頭、0.25rem 下）へ移し（FieldLabelRow と同じく、名前を縮めない）、状態が現れても名前の
// 行数は変わらない。名前の下へ移した状態の場所は、中身の幅（名前の行の幅まで）。状態を示す前（状態の場所が空）は、空の場所だけが次の行へ
// 移らない（名前の行の高さは名前の高さのまま）。
// 既定の文字の大きさ（16px）：PR #132（88a95102）と同じ配置。状態は名前の横（行の終わり）にあり、状態の場所は名前の行の 65% まで、名前は
// 文字の幅か、行の残りの幅（状態を示す前は、行から列の間隔を引いた幅）。出荷している画面より狭い行（160、140px）でも同じ。
// 期待する値は、名前の文字の幅（max-content）と行の幅から決める（フォントによらない）。CI の判定を通った変異（PR #135 の独立レビュー L2：
// 名前の grow、max-w-max、行の justify-between、gap-y-1 を除く変異と、文字を大きくした画面でも状態の場所を 65% までにする変異）は、
// それぞれ、16px の名前の幅、状態の位置、名前の下の 0.25rem、名前の下の状態の場所の幅で失敗する
type NameWidthCase = StatusCase & {
  /** 文字を大きくした画面のどれかで、状態が名前の下へ移る（macOS と Linux のフォント、Chromium と WebKit で）。名前の下の位置、間隔、幅の確認を必ず通す */
  movesBelow: boolean
}
const NAME_WIDTH_CASES: NameWidthCase[] = [
  { name: "Organization, security email policy (Switch), conflict, ja", open: openOrganization, key: "enforceSecurityEmail", outcome: "conflict", change: (p) => p.getByTestId("policy-enforceSecurityEmail").click(), status: "policy-enforceSecurityEmail-status", short: "変更が競合", movesBelow: true },
  // macOS の WebKit では、確かめる大きさのどれでも名前の横に収まる
  { name: "Profile, list density (Select), conflict, ja", open: openProfile, key: "density", outcome: "conflict", change: (p) => chooseOption(p, "preference-density", "コンパクト"), status: "preference-density-status", short: "変更が競合", movesBelow: false },
  { name: "Organization, default display language (Select), failed, en", open: openOrganizationEn, key: "defaultLanguage", outcome: "failed", change: (p) => chooseOption(p, "standard-defaultLanguage", "English"), status: "standard-defaultLanguage-status", short: "Not saved", movesBelow: true },
]
/** 文字を大きくした画面：ENLARGED_TEXT_SIZES と、640px・32px（以前は名前が最も多くの行に折り返した大きさ） */
const NAME_WIDTH_ENLARGED: readonly TextSize[] = [...ENLARGED_TEXT_SIZES, { width: 640, height: 900, font: 32 }]
/** 16px で、行（setting-row）を狭める幅。出荷している画面の名前の行は 168px 以上のため、これより狭い名前の行になる（Switch の行では 100px と
 * 80px、Gallery の ActionStatus の行では 160px と 140px）。120px の行（Switch の行の名前の行 52px）では、状態の場所（34px）に 1 文字も
 * 入らず、PR #132 でも文がはみ出す。名前の行が 0.75rem ÷ 35%（16px で 34.29px）より狭いと、状態の場所（65%）と列の間隔が行に収まらず、
 * 状態は名前の下へ移る（PR #132 では、名前の幅が 0 になり、状態が行の終わりからはみ出した。100px と 80px の Switch の行。確かめない） */
const NARROW_ROW_WIDTHS = [160, 140] as const

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number }
type LineGeometry = {
  root: number
  rtl: boolean
  lineHeight: number
  line: Box
  name: Box
  /** 状態がない場合の名前（状態の場所を配置から外して測る） */
  alone: Box
  /** 名前の文字の幅（max-content） */
  nameMax: number
  slot: Box | null
  /** 状態の場所の、幅の上限のない幅（中身の max-content） */
  slotNatural: number
  /** 見える状態の文が省かれる（はみ出す）か、状態の場所が名前の行の外へはみ出す */
  cut: boolean
}

/** 名前の行（setting-row-label-line）の配置。名前の文字の幅、状態がない場合の名前、状態の場所の上限のない幅は、同じ evaluate の中で style を変えて測り、描画の前に戻す */
const lineGeometry = (line: Locator): Promise<LineGeometry> =>
  line.evaluate((el) => {
    const box = (r: DOMRect) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height })
    const label = el.querySelector<HTMLElement>(":scope > [data-slot=setting-row-label]")!
    const slot = el.querySelector<HTMLElement>(":scope > [data-slot=setting-row-status]")
    const withStyle = <T,>(node: HTMLElement, style: Record<string, string>, read: () => T): T => {
      const saved = node.getAttribute("style")
      for (const [k, v] of Object.entries(style)) node.style.setProperty(k, v)
      const value = read()
      if (saved === null) node.removeAttribute("style")
      else node.setAttribute("style", saved)
      return value
    }
    const name = box(label.getBoundingClientRect())
    const s = slot ? box(slot.getBoundingClientRect()) : null
    const nameMax = withStyle(label, { width: "max-content", "max-width": "none", "flex-basis": "auto", "flex-grow": "0", "flex-shrink": "0" }, () => label.getBoundingClientRect().width)
    const alone = slot ? withStyle(slot, { display: "none" }, () => box(label.getBoundingClientRect())) : name
    const slotNatural = slot ? withStyle(slot, { "max-width": "none" }, () => slot.getBoundingClientRect().width) : 0
    // 見える文：ActionStatus の文（p）と SettingSaveStatus の短い文。読み上げだけの文（sr-only）は除く
    const texts = slot ? [...slot.querySelectorAll<HTMLElement>("p, [data-slot=setting-save-status-text]")].filter((t) => !t.classList.contains("sr-only")) : []
    return {
      root: parseFloat(getComputedStyle(document.documentElement).fontSize),
      rtl: getComputedStyle(el).direction === "rtl",
      lineHeight: parseFloat(getComputedStyle(label).lineHeight),
      line: box(el.getBoundingClientRect()),
      name,
      alone,
      nameMax,
      slot: s,
      slotNatural,
      cut: texts.some((t) => t.scrollWidth > t.clientWidth + 0.5) || (s !== null && s.right > el.getBoundingClientRect().right + 0.5),
    }
  })

const r2 = (n: number) => Math.round(n * 100) / 100
const describeGeometry = (g: LineGeometry) =>
  `line ${r2(g.line.width)}px; name ${r2(g.name.width)}px × ${Math.round(g.name.height / g.lineHeight)} lines (text ${r2(g.nameMax)}px; ${Math.round(g.alone.height / g.lineHeight)} lines without the status); ` +
  (g.slot ? `status slot ${r2(g.slot.width)}px (content ${r2(g.slotNatural)}px) at x ${r2(g.slot.left - g.line.left)}, y ${r2(g.slot.top - g.line.top)}` : "no status slot")

/** 16px：状態は名前の横（行の終わり）、状態の場所は名前の行の 65% まで、名前は文字の幅か行の残りの幅、重ならない、文は省かれない */
function expectDefaultSizeLine(g: LineGeometry, at: string) {
  const where = describeGeometry(g)
  const gap = 0.75 * g.root
  const s = g.slot!
  expect(Math.abs(s.top - g.name.top), `the status is not beside the name at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
  expect(Math.abs(g.rtl ? s.left - g.line.left : s.right - g.line.right), `the status is not at the end of the name line at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
  expect(s.width, `the status slot is wider than 65% of the name line at ${at}: ${where}`).toBeLessThanOrEqual(0.65 * g.line.width + 0.5)
  expect(Math.abs(g.name.width - Math.min(g.nameMax, g.line.width - gap - s.width)), `the name is neither as wide as its text nor as wide as the rest of the line at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
  expect(g.rtl ? g.name.left - s.right : s.left - g.name.right, `the status is closer to the name than the column gap at ${at}: ${where}`).toBeGreaterThanOrEqual(gap - 0.5)
  expect(g.cut, `the status text is cut or leaves the name line at ${at}: ${where}`).toBe(false)
}

test.describe("item 50 follow-up: the name line of a setting (SettingRow): at 16px the status stays at the end of the name line (slot up to 65% of the line, the name as wide as its text or the rest of the line, also in rows narrower than shipped ones); at enlarged text sizes the status never narrows the name (it moves 0.25rem below the name, as wide as its content up to the line)", { tag: "@webkit" }, () => {
  test("every case is registered once", () => {
    expect(new Set(NAME_WIDTH_CASES.map((c) => c.name)).size).toBe(NAME_WIDTH_CASES.length)
    expect(NAME_WIDTH_CASES.length).toBe(3)
  })
  for (const name of [
    "Organization, security email policy (Switch), conflict, ja",
    "Profile, list density (Select), conflict, ja",
    "Organization, default display language (Select), failed, en",
  ]) {
    test(`${name}: before any status the name is as wide as its text or the line at every size; at 16px (6 widths, rows of 160 and 140px) the status is at the end of the name line within 65% of it; at 320px/20px, 390px/24px and 640px/32px the name keeps its lines, the status is below the name exactly when it does not fit beside the name text, and a status below the name starts the next line 0.25rem below it at its content width`, async ({ page, isMobile }) => {
      test.skip(isMobile, "画面の幅を変えるため、デスクトップの project で確かめる")
      const c = NAME_WIDTH_CASES.find((x) => x.name === name)!
      await c.open(page)
      const status = page.getByTestId(c.status)
      await expect(status).toHaveAttribute("data-state", "idle")
      const line = status.locator("xpath=ancestor::*[@data-slot='setting-row-label-line'][1]")
      const row = status.locator("xpath=ancestor::*[@data-slot='setting-row'][1]")
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      // 状態を示す前：名前は文字の幅か、行から列の間隔を引いた幅。名前の行の高さは名前の高さ（空の状態の場所が、名前の下の行へ移らない）
      const defaultSizes: TextSize[] = STATUS_WIDTHS.map((width) => ({ width, height: 900, font: 16 }))
      for (const size of [...defaultSizes, ...NAME_WIDTH_ENLARGED]) {
        await setTextSize(page, size, status)
        const at = sizeName(size)
        const g = await lineGeometry(line)
        const where = describeGeometry(g)
        expect(g.line.height, `before any status, the name line is taller than the name at ${at} (the empty status slot took a line of its own): ${where}`).toBeCloseTo(g.name.height, 1)
        expect(Math.abs(g.name.width - Math.min(g.nameMax, g.line.width - 0.75 * g.root)), `before any status, the name is neither as wide as its text nor as wide as the line minus the column gap at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
      }
      await setTextSize(page, { width: 1280, height: 900, font: 16 }, status)
      await backend(page).setKeyOutcome(c.key, c.outcome)
      await c.change(page)
      await expect(status).toHaveAttribute("data-state", c.outcome)
      const text = status.locator("[data-slot=setting-save-status-short]").getByText(c.short, { exact: true })
      for (const size of defaultSizes) {
        await setTextSize(page, size, status)
        await expectShortVisible(text, c.short, sizeName(size))
        expectDefaultSizeLine(await lineGeometry(line), sizeName(size))
      }
      // 出荷している画面より狭い名前の行（利用する側が行を狭い領域に置いた場合）：16px では PR #132 と同じく、状態は名前の横
      await setTextSize(page, { width: 1280, height: 900, font: 16 }, status)
      for (const width of NARROW_ROW_WIDTHS) {
        await row.evaluate((el, w) => void (el.style.width = `${w}px`), width)
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        expectDefaultSizeLine(await lineGeometry(line), `1280px, 16px text, a ${width}px row`)
      }
      await row.evaluate((el) => el.style.removeProperty("width"))
      let below = 0
      for (const size of NAME_WIDTH_ENLARGED) {
        await setTextSize(page, size, status)
        const at = sizeName(size)
        await expectShortVisible(text, c.short, at)
        const g = await lineGeometry(line)
        const where = describeGeometry(g)
        const s = g.slot!
        expect(g.name.height, `the status makes the name wrap at ${at}: ${where}`).toBeLessThanOrEqual(g.alone.height + 0.5)
        expect(g.cut, `the status text is cut or leaves the name line at ${at}: ${where}`).toBe(false)
        // 名前の横に、名前の文字の幅のまま収まらない場合（文字の幅 + 列の間隔 + 状態の場所 > 行の幅）だけ、名前の下へ移る
        const need = g.nameMax + 0.75 * g.root + Math.min(g.slotNatural, g.line.width)
        const beside = Math.abs(s.top - g.name.top) <= 0.5
        if (need > g.line.width + 0.5) expect(beside, `the status stays beside the name although the name text, the column gap and the status need ${r2(need)}px at ${at}: ${where}`).toBe(false)
        if (need < g.line.width - 0.5) expect(beside, `the status is not beside the name although the name text, the column gap and the status need only ${r2(need)}px at ${at}: ${where}`).toBe(true)
        if (beside) {
          // 名前の横：行の終わりにあり、名前に重ならない
          expect(Math.abs(g.rtl ? s.left - g.line.left : s.right - g.line.right), `the status is beside the name but not at the end of the name line at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
          expect(g.rtl ? g.name.left - s.right : s.left - g.name.right, `the status is closer to the name than the column gap at ${at}: ${where}`).toBeGreaterThanOrEqual(0.75 * g.root - 0.5)
          continue
        }
        // 名前の下：次の行の先頭、名前の 0.25rem 下、中身の幅（名前の行の幅まで）
        below++
        expect(Math.abs(g.rtl ? s.right - g.line.right : s.left - g.line.left), `the status below the name does not start the next line at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
        expect(Math.abs(s.top - g.name.bottom - 0.25 * g.root), `the status below the name is not 0.25rem below it at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
        expect(Math.abs(s.width - Math.min(g.slotNatural, g.line.width)), `the status slot below the name is narrower than its content and the line at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
      }
      if (c.movesBelow) expect(below, "the status is below the name at none of the enlarged sizes").toBeGreaterThan(0)
    })
  }
})

// ------------------------------------------------------------------ SettingSaveStatus 以外の状態（Gallery の ActionStatus。PR #135 の独立レビュー M1）
// Gallery の「ログインとセキュリティ」のパスワードと Google の行は、状態の場所に ActionStatus（見える文と「状態を確認」のボタン。幅を決める
// 見えない文はない）を置く。文は状態の場所より長く、16px では PR #132 と同じく、状態の場所（名前の行の 65% まで）の中で折り返し、状態は
// 名前の横にある。8fc569a5 は状態の場所の上限を名前の行の幅にし、16px で状態を名前の下へ移した（macOS のフォントで 528 件中 376 件の配置が
// 変わった）。結果が不明の状態（実際の模擬のサーバーの応答）を、16px の 6 つの幅と、出荷している画面より狭い行（160、140px。名前の下限を
// 16px でも 3.25 文字分にすると、名前の行が約 164px より狭い場合に状態が名前の下へ移る）と、文字を大きくした画面で確かめる。文字を大きく
// した画面では、SettingSaveStatus 以外の中身の名前の下限は、名前の行の 35% から列の間隔を引いた幅と 3.25 文字分の広い方（名前の文字の幅まで）
// で、名前の下限 + 列の間隔 + 状態の場所が行に収まらない場合だけ、状態は名前の下へ移る。英語の画面の文も日本語のまま（locale.tsx に英語の
// 文がない。PR #135 の独立レビュー R4、この PR の範囲の外）で、名前は英語になる
type GalleryServer = NonNullable<Window["__fdSaSettingsServer"]>
const galleryServer = <T,>(page: Page, fn: (s: GalleryServer) => T) =>
  page.evaluate((src) => new Function("s", `return (${src})(s)`)(window.__fdSaSettingsServer), fn.toString()) as Promise<T>

test.describe("item 50 follow-up: a status other than SettingSaveStatus (Gallery ActionStatus, password and Google with an unknown result) keeps the PR #132 layout at 16px (SettingRow)", { tag: "@webkit" }, () => {
  for (const locale of ["ja", "en"] as const) {
    test(`${locale}: at 16px (6 widths, rows of 160 and 140px) the status is at the end of the name line within 65% of it and the name is as wide as its text or the rest of the line; at 320px/20px, 390px/24px and 640px/32px the status is below the name exactly when the name minimum (35% of the line minus 0.75rem, at least 3.25em, at most the name text), the column gap and the status do not fit in the line, a status below the name starts the next line 0.25rem below it at its content width, and the text is not cut`, async ({ page, isMobile }) => {
      test.skip(isMobile, "画面の幅を変えるため、デスクトップの project で確かめる")
      await page.goto(locale === "en" ? "/?locale=en#/settings" : "/#/settings")
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings")
      await galleryServer(page, (s) => {
        s.reset()
        Object.assign(s.latency, { get: 30, instant: 80, form: 80, members: 30, invite: 80, action: 80 })
      })
      const area = page.getByTestId("set-demo-area")
      await area.locator('[data-setting-category="security"]').click()
      await expect(area.getByTestId("set-security")).toBeVisible()
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      // Google の接続の解除と、パスワードの変更を、結果が不明にする
      await galleryServer(page, (s) => (s.outcomeQueue.action = ["unknown"]))
      await area.getByTestId("set-google").click()
      await expect(area.getByTestId("set-google-status")).toHaveAttribute("data-state", "unknown")
      await expect(area.getByTestId("set-google-status").getByRole("status")).toHaveText("接続の解除できたかを確認できませんでした。")
      await galleryServer(page, (s) => (s.outcomeQueue.action = ["unknown"]))
      await area.getByTestId("set-password-open").click()
      await page.getByTestId("set-password-current").fill("flow-demo-2026")
      await page.getByTestId("set-password-new").fill("new-demo-password-2026")
      await page.getByTestId("set-password-submit").click()
      await expect(page.getByTestId("set-password-dialog")).toBeHidden()
      await expect(area.getByTestId("set-password-status")).toHaveAttribute("data-state", "unknown")
      await expect(area.getByTestId("set-password-status").getByRole("status")).toHaveText("パスワードを変更できたかを確認できませんでした。")
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.())
      let below = 0
      for (const id of ["password", "google"] as const) {
        const status = area.getByTestId(`set-${id}-status`)
        const line = status.locator("xpath=ancestor::*[@data-slot='setting-row-label-line'][1]")
        const row = status.locator("xpath=ancestor::*[@data-slot='setting-row'][1]")
        for (const width of STATUS_WIDTHS) {
          const size = { width, height: 900, font: 16 }
          await setTextSize(page, size, status)
          expectDefaultSizeLine(await lineGeometry(line), `${sizeName(size)} (${id})`)
        }
        // 出荷している画面より狭い名前の行：16px では PR #132 と同じく、状態は名前の横
        await setTextSize(page, { width: 1280, height: 900, font: 16 }, status)
        for (const width of NARROW_ROW_WIDTHS) {
          await row.evaluate((el, w) => void (el.style.width = `${w}px`), width)
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
          expectDefaultSizeLine(await lineGeometry(line), `1280px, 16px text, a ${width}px row (${id})`)
        }
        await row.evaluate((el) => el.style.removeProperty("width"))
        for (const size of NAME_WIDTH_ENLARGED) {
          await setTextSize(page, size, status)
          const at = `${sizeName(size)} (${id})`
          const g = await lineGeometry(line)
          const where = describeGeometry(g)
          const s = g.slot!
          const gap = 0.75 * g.root
          expect(g.cut, `the status text is cut or leaves the name line at ${at}: ${where}`).toBe(false)
          // 名前の下限（名前の行の 35% − 列の間隔と 3.25em の広い方、名前の文字の幅まで）+ 列の間隔 + 状態の場所が行に収まらない場合だけ、名前の下
          const em = await line.locator(":scope > [data-slot=setting-row-label]").evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
          const minimum = Math.min(g.nameMax, Math.max(3.25 * em, 0.35 * g.line.width - gap))
          const need = minimum + gap + Math.min(g.slotNatural, g.line.width)
          const beside = Math.abs(s.top - g.name.top) <= 0.5
          if (need > g.line.width + 0.5) expect(beside, `the status stays beside the name although the name minimum (${r2(minimum)}px), the column gap and the status need ${r2(need)}px at ${at}: ${where}`).toBe(false)
          if (need < g.line.width - 0.5) expect(beside, `the status is not beside the name although the name minimum (${r2(minimum)}px), the column gap and the status need only ${r2(need)}px at ${at}: ${where}`).toBe(true)
          if (beside) {
            expect(Math.abs(g.rtl ? s.left - g.line.left : s.right - g.line.right), `the status is beside the name but not at the end of the name line at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
            expect(Math.abs(g.name.width - Math.min(g.nameMax, g.line.width - gap - s.width)), `the name beside the status is neither as wide as its text nor as wide as the rest of the line at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
            continue
          }
          below++
          expect(Math.abs(g.rtl ? s.right - g.line.right : s.left - g.line.left), `the status below the name does not start the next line at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
          expect(Math.abs(s.top - g.name.bottom - 0.25 * g.root), `the status below the name is not 0.25rem below it at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
          expect(Math.abs(s.width - Math.min(g.slotNatural, g.line.width)), `the status slot below the name is narrower than its content and the line at ${at}: ${where}`).toBeLessThanOrEqual(0.5)
        }
        await setTextSize(page, { width: 1280, height: 900, font: 16 }, status)
      }
      // 結果が不明の長い文は、文字を大きくした 3 つの大きさのすべてで、名前の下限と並んで行に収まらない（probe：macOS と Linux のフォント、
      // Chromium と WebKit、日本語と英語、2 つの行で 48 件すべて名前の下）
      expect(below, "the status is below the name at none of the enlarged sizes").toBeGreaterThan(0)
    })
  }
})
