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
    expect(CASES.length).toBe(11)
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

// ------------------------------------------------------------------ 文字を大きくした画面の、設定の名前の幅（Item 50 の追補。PR #132 の差分のレビュー D2）
// 以前は、状態の場所が名前の行の 65% まで広がり、文字を大きくした画面では名前が 1 行に 2〜3 文字になった（Organization の
// 「セキュリティの通知をメールで必ず送る」は、320px・20px で、状態が現れると 2 行から 9 行になった）。修正の後は、名前に残る幅が下限より
// 狭くなる場合に、状態を名前の下へ移す（FieldLabelRow と同じく、名前を縮めない）。文字を大きくした画面（ルートの文字の大きさが 16px より
// 大きい）の下限は名前の幅そのもので、状態が現れても名前の行数は変わらない。既定の文字の大きさ（16px）では、main と同じく、状態は名前の
// 行の終わりにある（確かめるどの幅でも）。状態を示す前（状態の場所が空）は、文字を大きくした画面でも空の場所だけが次の行へ移らない
// （名前の行の高さは名前の高さのまま。下限を状態の有無で分けない実装では、名前の下に行の間隔が空いた）
const NAME_WIDTH_CASES: StatusCase[] = [
  { name: "Organization, security email policy (Switch), conflict, ja", open: openOrganization, key: "enforceSecurityEmail", outcome: "conflict", change: (p) => p.getByTestId("policy-enforceSecurityEmail").click(), status: "policy-enforceSecurityEmail-status", short: "変更が競合" },
  { name: "Profile, list density (Select), conflict, ja", open: openProfile, key: "density", outcome: "conflict", change: (p) => chooseOption(p, "preference-density", "コンパクト"), status: "preference-density-status", short: "変更が競合" },
  { name: "Organization, default display language (Select), failed, en", open: openOrganizationEn, key: "defaultLanguage", outcome: "failed", change: (p) => chooseOption(p, "standard-defaultLanguage", "English"), status: "standard-defaultLanguage-status", short: "Not saved" },
]
/** 文字を大きくした画面：ENLARGED_TEXT_SIZES と、640px・32px（以前は名前が最も多くの行に折り返した大きさ） */
const NAME_WIDTH_ENLARGED: readonly TextSize[] = [...ENLARGED_TEXT_SIZES, { width: 640, height: 900, font: 32 }]

test.describe("item 50 follow-up: at enlarged text sizes the status never narrows the setting name (it moves below the name); at 16px it stays at the end of the name line (SettingRow)", { tag: "@webkit" }, () => {
  test("every case is registered once", () => {
    expect(new Set(NAME_WIDTH_CASES.map((c) => c.name)).size).toBe(NAME_WIDTH_CASES.length)
    expect(NAME_WIDTH_CASES.length).toBe(3)
  })
  for (const name of [
    "Organization, security email policy (Switch), conflict, ja",
    "Profile, list density (Select), conflict, ja",
    "Organization, default display language (Select), failed, en",
  ]) {
    test(`${name}: at 320px/20px, 390px/24px and 640px/32px the name keeps its lines; at 16px the status is at the end of the name line`, async ({ page, isMobile }) => {
      test.skip(isMobile, "画面の幅を変えるため、デスクトップの project で確かめる")
      const c = NAME_WIDTH_CASES.find((x) => x.name === name)!
      await c.open(page)
      const status = page.getByTestId(c.status)
      await expect(status).toHaveAttribute("data-state", "idle")
      const line = status.locator("xpath=ancestor::*[@data-slot='setting-row-label-line'][1]")
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      // 状態を示す前：名前の行の高さは名前の高さ（空の状態の場所が、名前の下の行へ移らない）
      for (const size of NAME_WIDTH_ENLARGED) {
        await setTextSize(page, size, status)
        const idle = await line.evaluate((el) => {
          const label = el.querySelector<HTMLElement>(":scope > [data-slot=setting-row-label]")!
          return { line: Math.round(el.getBoundingClientRect().height * 100) / 100, name: Math.round(label.getBoundingClientRect().height * 100) / 100 }
        })
        expect(idle.line, `before any status, the name line is taller than the name at ${sizeName(size)} (the empty status slot took a line of its own)`).toBeCloseTo(idle.name, 1)
      }
      await setTextSize(page, { width: 1280, height: 900, font: 16 }, status)
      await backend(page).setKeyOutcome(c.key, c.outcome)
      await c.change(page)
      await expect(status).toHaveAttribute("data-state", c.outcome)
      const text = status.locator("[data-slot=setting-save-status-short]").getByText(c.short, { exact: true })
      const sizes: TextSize[] = [...STATUS_WIDTHS.map((width) => ({ width, height: 900, font: 16 })), ...NAME_WIDTH_ENLARGED]
      for (const size of sizes) {
        await setTextSize(page, size, status)
        const at = sizeName(size)
        await expectShortVisible(text, c.short, at)
        // 名前と状態の場所の位置。状態がない場合の名前は、状態の場所を配置から外して、同じ evaluate の中で測る（描画の前に戻す）
        const m = await line.evaluate((el) => {
          const label = el.querySelector<HTMLElement>(":scope > [data-slot=setting-row-label]")!
          const slot = el.querySelector<HTMLElement>(":scope > [data-slot=setting-row-status]")!
          const l = label.getBoundingClientRect()
          const s = slot.getBoundingClientRect()
          slot.style.display = "none"
          const alone = label.getBoundingClientRect()
          slot.style.removeProperty("display")
          const rtl = getComputedStyle(el).direction === "rtl"
          const r2 = (n: number) => Math.round(n * 100) / 100
          return {
            lineHeight: parseFloat(getComputedStyle(label).lineHeight),
            name: { w: r2(l.width), h: r2(l.height) },
            alone: { w: r2(alone.width), h: r2(alone.height) },
            slot: r2(s.width),
            beside: Math.abs(s.top - l.top) <= 0.5,
            below: s.top >= l.bottom - 0.5,
            overlap: rtl ? s.right > l.left + 0.5 : s.left < l.right - 0.5,
          }
        })
        const lines = (h: number) => Math.round(h / m.lineHeight)
        const where = `name ${m.name.w}px × ${lines(m.name.h)} lines (${m.alone.w}px × ${lines(m.alone.h)} lines without the status), status slot ${m.slot}px`
        if (size.font === 16) {
          expect(m.beside, `the status is not at the end of the name line at ${at}: ${where}`).toBe(true)
          expect(m.overlap, `the status overlaps the name at ${at}: ${where}`).toBe(false)
          continue
        }
        expect(m.name.h, `the status makes the name wrap at ${at}: ${where}`).toBeLessThanOrEqual(m.alone.h + 0.5)
        expect(m.beside || m.below, `the status is neither at the end of the name line nor below the name at ${at}: ${where}`).toBe(true)
        if (m.beside) expect(m.overlap, `the status overlaps the name at ${at}: ${where}`).toBe(false)
      }
    })
  }
})
