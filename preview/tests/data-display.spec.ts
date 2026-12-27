import { join } from "node:path"

import { expect, test, type CDPSession, type Locator, type Page } from "@playwright/test"

import { customers, queryCustomers, type CustomerQuery } from "../src/data/data-display/customers"
import { colorContrast, css, openedOverlay, sameColor, settledBox, token } from "./helpers"
import { collectPageErrors } from "./page-errors"

// ページで捕捉されなかった例外とコンソールのエラーがあれば、テストを失敗にする（page-errors.ts）。
collectPageErrors(test)

const pages = ["table", "data-table", "pagination", "chart", "dashboard"]

async function open(page: Page, id: string) {
  await page.goto(`/#/${id}`)
  await page.getByRole("heading", { level: 1 }).waitFor()
}

const box = async (l: Locator) => (await l.boundingBox())!

// Pagination の狭い並べ方（番号の代わりに「3 / 29」）になるべきかを、置かれた領域の幅と、番号の並びに必要な幅
// （ボタンの数 × 48px + 間 4px）から求め、実際の表示が一致することを確かめてから返す。
// ボタンの数：広い画面で最初・最後を含む並びは 11、狭い画面（640px 未満）の並びは 7。
async function expectPaginationMode(scope: Locator, isMobile: boolean) {
  const buttons = isMobile ? 7 : 11
  const width = (await box(scope.locator("[data-slot=pagination-controls]").first())).width
  const compact = width < buttons * 52 - 4
  const position = scope.locator("[data-slot=pagination-compact-position]").first()
  if (compact) await expect(position).toBeVisible()
  else await expect(position).toBeHidden()
  return compact
}

const baseQuery: CustomerQuery = { search: "", status: null, owner: null, regions: [], sort: null, pageIndex: 0, pageSize: 50 }
const total = (q: Partial<CustomerQuery>) => queryCustomers({ ...baseQuery, ...q }).total
const fmt = (n: number) => n.toLocaleString("ja-JP")

// ブランドカラーは App の要素に設定されるため、main から計算後の値を読む。
const tokenIn = (page: Page, name: string) =>
  page.locator("main").evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name)

// CSS の色（oklab()、color-mix() の結果を含む）を、canvas で塗って 0〜255 の RGB にする。
const rgbOf = (page: Page, color: string) =>
  page.evaluate((c) => {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!
    ctx.fillStyle = "#fff"
    ctx.fillRect(0, 0, 1, 1)
    ctx.fillStyle = c
    ctx.fillRect(0, 0, 1, 1)
    return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3))
  }, color)
// 2 つの色が、各チャンネル 1 以内で一致する
async function sameRgb(page: Page, a: string, b: string) {
  const [x, y] = [await rgbOf(page, a), await rgbOf(page, b)]
  return x.every((v, i) => Math.abs(v - y[i]) <= 1)
}

// 文字色と、行（セル）の面の色のコントラスト比
async function textContrast(page: Page, text: Locator, surface: Locator) {
  return colorContrast(page, await css(text, "color"), await css(surface, "background-color"))
}

// ---------------------------------------------------------------- 共通
test.describe("all data display pages", { tag: "@webkit" }, () => {
  for (const id of pages) {
    test(`${id}: names, no horizontal page scroll`, async ({ page }) => {
      await open(page, id)
      const main = page.locator("main")
      // 模擬のサーバーから受け取る表（data-table の「server」）は、読み込みが終わってから確かめる。読み込みの後に行と操作が増えるため、
      // 固定の待機の後に数えると、実行の速さによって数える途中で操作の数が変わる。状態の見本（読み込み中・再取得中）の表は、常に aria-busy のまま。
      for (const t of await main.getByTestId("server").locator("table").all()) await expect(t).not.toHaveAttribute("aria-busy", "true")
      await page.waitForTimeout(300)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      const roles = ["button", "checkbox", "combobox", "searchbox", "link", "separator", "radio"] as const
      const byRoles = (name?: RegExp) => roles.map((r) => main.getByRole(r, name ? { name } : {})).reduce((a, b) => a.or(b))
      // 表示していない操作（狭い画面で隠した列など）は除く。表示している操作の数と、そのうち名前（空白以外の文字）がある操作の数が
      // 一致することを確かめる（名前の判定は toHaveAccessibleName と同じ、Playwright の accessible name の計算）。
      // 操作を 1 つずつ確かめると、操作の数（data-table では 370 を超える）だけページ全体を探し直し、実行の速さによって制限時間を超える。
      const controls = byRoles().filter({ visible: true })
      const named = byRoles(/\S/).filter({ visible: true })
      const n = await controls.count()
      expect(n).toBeGreaterThan(0)
      if ((await named.count()) !== n) {
        // 名前のない操作を特定して、失敗の理由に示す
        for (let i = 0; i < n; i++) await expect(controls.nth(i)).toHaveAccessibleName(/\S/)
      }
      expect(await named.count()).toBe(n)
      // 表は横にスクロールしても、ページ全体は横にスクロールしない
      for (const t of await main.locator("[data-slot=table-container]").all()) {
        expect(await t.evaluate((el) => el.getBoundingClientRect().right <= window.innerWidth + 1)).toBe(true)
      }
    })
  }
})

// ---------------------------------------------------------------- Table
test.describe("Table", { tag: "@webkit" }, () => {
  test("tokens: header, body, borders, background", async ({ page }) => {
    await open(page, "table")
    const t = page.getByTestId("table-lines")
    const th = t.locator("th").first()
    expect((await box(th)).height).toBe(40)
    expect(await css(th, "font-size")).toBe("12px")
    expect(await css(th, "font-weight")).toBe("500")
    expect(await css(th, "padding-left")).toBe("16px")
    expect(await css(th, "border-bottom-width")).toBe("1px")
    expect(sameColor(await css(th, "border-bottom-color"), await token(page, "--border"))).toBe(true)
    const td = t.locator("tbody td").first()
    expect(await css(td, "font-size")).toBe("14px")
    expect(await css(td, "padding-left")).toBe("16px")
    expect(await css(td, "padding-right")).toBe("16px")
    expect(sameColor(await css(td, "background-color"), await token(page, "--background"))).toBe(true)
    // 横線だけ：本文の下に 1px、縦の線はない
    expect(await css(td, "border-bottom-width")).toBe("1px")
    expect(sameColor(await css(td, "border-bottom-color"), await token(page, "--border"))).toBe(true)
    expect(await css(td, "border-left-width")).toBe("0px")
    expect(await css(td, "border-right-width")).toBe("0px")
    // 影なし、外枠なし
    const container = t.locator("xpath=..")
    expect(await css(container, "box-shadow")).toBe("none")
    expect(await css(container, "border-top-width")).toBe("0px")
  })

  test("striped: even rows muted, no body lines, header line kept", async ({ page }) => {
    await open(page, "table")
    const t = page.getByTestId("table-striped")
    const rows = t.locator("tbody tr")
    const odd = rows.nth(0).locator("td").first()
    const even = rows.nth(1).locator("td").first()
    expect(sameColor(await css(odd, "background-color"), await token(page, "--background"))).toBe(true)
    expect(sameColor(await css(even, "background-color"), await token(page, "--muted"))).toBe(true)
    expect(await css(odd, "border-bottom-width")).toBe("0px")
    expect(await css(t.locator("th").first(), "border-bottom-width")).toBe("1px")
    // 文字のコントラストは交互の背景色でも 4.5:1 以上
    expect(await textContrast(page, even, even)).toBeGreaterThanOrEqual(4.5)
    const id = rows.nth(1).locator("td").first()
    expect(await textContrast(page, id, id)).toBeGreaterThanOrEqual(4.5)
  })

  test("density: 36 / 48 / 64px minimum row heights", async ({ page }) => {
    await open(page, "table")
    const densities = [
      ["compact", 36],
      ["default", 48],
      ["comfortable", 64],
    ] as const
    // 元の viewport では文字が折り返してもよい。高さは各密度の下限を守る。
    for (const [d, h] of densities) {
      const row = page.getByTestId(`table-density-${d}`).locator("tbody tr").first()
      expect((await box(row)).height).toBeGreaterThanOrEqual(h)
      expect(await css(row.locator("td").first(), "font-size")).toBe("14px")
    }

    // 同じ表を、先頭の顧客名が 1 行に収まる幅で測る。最小高さ自体の退行を検出する。
    await page.setViewportSize({ width: 1280, height: 900 })
    for (const [d, h] of densities) {
      const row = page.getByTestId(`table-density-${d}`).locator("tbody tr").first()
      const firstCell = row.locator("td").first()
      const lines = await firstCell.evaluate((cell) => {
        const range = document.createRange()
        range.selectNodeContents(cell)
        return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size
      })
      expect(lines).toBe(1)
      expect(Math.round((await box(row)).height)).toBe(h)
      expect(await css(firstCell, "font-size")).toBe("14px")
    }
  })

  test("multi-line text grows the row, long text does not overflow", async ({ page }) => {
    await open(page, "table")
    const t = page.getByTestId("table-long")
    const row = t.locator("tbody tr").first()
    expect((await box(row)).height).toBeGreaterThan(48)
    for (const cell of await t.locator("td").all()) {
      expect(await cell.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    }
    // 省略した文字は title で完全な内容を示す
    const trunc = page.getByTestId("table-truncate").locator("[data-slot=table-truncate]").first()
    expect(await trunc.getAttribute("title")).toBe("医療法人社団 こもれび会 地域連携在宅医療推進センター")
    expect(await trunc.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  })

  test("bordered: 12px radius and 1px border", async ({ page }) => {
    await open(page, "table")
    const container = page.getByTestId("table-bordered").locator("xpath=..")
    expect(await css(container, "border-top-left-radius")).toBe("12px")
    expect(await css(container, "border-top-width")).toBe("1px")
    expect(sameColor(await css(container, "border-top-color"), await token(page, "--border"))).toBe(true)
    // 最後の行の線は外枠と重ねない
    const last = page.getByTestId("table-bordered").locator("tbody tr").last().locator("td").first()
    expect(await css(last, "border-bottom-width")).toBe("0px")
  })

  test("values: right aligned tabular numbers, missing differs from zero", async ({ page }) => {
    await open(page, "table")
    const amounts = page.getByTestId("table-amount")
    expect(await css(amounts.first(), "text-align")).toBe("right")
    expect(await css(amounts.first(), "font-variant-numeric")).toBe("tabular-nums")
    await expect(amounts.nth(2)).toHaveText("0円")
    await expect(amounts.nth(3)).toHaveText("−15,000円")
    // 欠損：画面は「—」、支援技術には「未定」
    await expect(amounts.nth(4).locator("[aria-hidden=true]")).toHaveText("—")
    await expect(amounts.nth(4).locator(".sr-only")).toHaveText("未定")
    // 右端がそろう
    const rights = await Promise.all((await amounts.all()).map(async (a) => Math.round((await box(a)).x + (await box(a)).width)))
    expect(new Set(rights).size).toBe(1)
  })

  test("row states: neutral ladder, selected over striped, active line, contrast", async ({ page, isMobile, browserName }) => {
    await open(page, "table")
    // 2 番目のセル（状態の名前）の面で比べる。1 番目は Checkbox のセル
    const cellOf = (r: Locator) => r.locator("td").nth(1)
    const bg = (r: Locator) => css(cellOf(r), "background-color")
    const settle = async () => {
      await page.mouse.move(0, 0)
      await page.waitForTimeout(250) // 背景色のトランジション（120ms）が終わるまで待つ
    }
    // 押せない行はホバーで変わらない
    const plain = page.getByTestId("table-lines").locator("tbody tr").first()
    const before = await css(plain.locator("td").first(), "background-color")
    if (!isMobile) {
      await plain.hover()
      expect(await css(plain.locator("td").first(), "background-color")).toBe(before)
    }
    const [normal, even, selected, active, selectedEven, selectedActive] = [0, 1, 2, 3, 4, 5].map((i) => page.getByTestId(`table-state-${i}`))
    await page.getByTestId("table-states").scrollIntoViewIfNeeded()
    await settle()
    const mix = (pct: number) => `color-mix(in srgb, var(--foreground) ${pct}%, var(--background))`
    const resolve = (value: string) =>
      page.evaluate((v) => {
        const el = document.createElement("div")
        el.style.background = v
        document.body.append(el)
        const c = getComputedStyle(el).backgroundColor
        el.remove()
        return c
      }, value)
    // 通常 < 交互の背景色 < ホバー < 選択中 < 選択中のホバー（すべてニュートラル）
    expect(await sameRgb(page, await bg(normal), await token(page, "--background"))).toBe(true)
    expect(await sameRgb(page, await bg(even), await token(page, "--muted"))).toBe(true)
    expect(await sameRgb(page, await bg(selected), await resolve(mix(12)))).toBe(true)
    // 選択中は交互の背景色より優先する。選択中と詳細を表示中を混同しない
    expect(await sameRgb(page, await bg(selectedEven), await bg(selected))).toBe(true)
    expect(await sameRgb(page, await bg(selectedActive), await bg(selected))).toBe(true)
    expect(await sameRgb(page, await bg(active), await bg(selected))).toBe(false)
    expect(await sameRgb(page, await bg(active), await resolve(mix(6)))).toBe(true)
    expect(await css(active.locator("td").first(), "box-shadow")).toContain("inset")
    expect(await css(selectedActive.locator("td").first(), "box-shadow")).toContain("inset")
    expect(await css(selected.locator("td").first(), "box-shadow")).toBe("none")
    if (!isMobile) {
      const hovered = async (row: Locator, pct: number) => {
        await row.hover()
        await expect.poll(async () => sameRgb(page, await bg(row), await resolve(mix(pct)))).toBe(true)
      }
      await hovered(normal, 6)
      await hovered(even, 6)
      await hovered(selected, 16)
      await settle()
    }
    // 文字と補足の文字は 4.5:1 以上（ホバー中も）
    const rows = [normal, even, selected, active, selectedEven, selectedActive]
    const checkText = async () => {
      for (const row of rows) for (const cell of (await row.locator("td").all()).slice(1)) expect(await textContrast(page, cell, cell)).toBeGreaterThanOrEqual(4.5)
    }
    await checkText()
    if (!isMobile) {
      for (const row of rows) {
        await row.hover()
        await page.waitForTimeout(200)
        for (const cell of (await row.locator("td").all()).slice(1)) expect(await textContrast(page, cell, cell)).toBeGreaterThanOrEqual(4.5)
        // 未選択の Checkbox の枠は、ホバー中の面でも 3:1 以上
        const box_ = row.getByRole("checkbox")
        if ((await box_.getAttribute("aria-checked")) === "false") {
          expect(await colorContrast(page, await css(box_, "border-top-color"), await css(row.locator("td").first(), "background-color"))).toBeGreaterThanOrEqual(3)
        }
      }
      await settle()
    }
    // 選択中の Checkbox の面は primary。キーボードのフォーカスは focus-ring で、選択中の面でも 3:1 以上
    expect(await sameRgb(page, await css(selected.getByRole("checkbox"), "background-color"), await token(page, "--primary"))).toBe(true)
    const link = selectedActive.getByRole("link")
    // WebKit は既定で Tab でリンクに移らないため、Option + Tab を使う
    const tab = browserName === "webkit" ? "Alt+Tab" : "Tab"
    await selectedActive.getByRole("checkbox").focus()
    await page.keyboard.press(tab)
    await expect(link).toBeFocused()
    expect(await css(link, "outline-style")).toBe("solid")
    expect(await css(link, "outline-width")).toBe("2px")
    expect(await colorContrast(page, await css(link, "outline-color"), await bg(selectedActive))).toBeGreaterThanOrEqual(3)
    // Checkbox で選択を切り替えると、面が変わる
    await normal.getByRole("checkbox").click()
    await settle()
    await expect(normal).toHaveAttribute("data-state", "selected")
    expect(await sameRgb(page, await bg(normal), await bg(selected))).toBe(true)
  })

  test("brand color: selected rows stay neutral; checkbox and active line follow --primary", async ({ page }) => {
    await open(page, "table")
    const row = page.getByTestId("table-state-5")
    const cell = row.locator("td").nth(1)
    const neutral = await css(cell, "background-color")
    for (const brand of ["青", "紫"]) {
      await page.getByRole("radio", { name: brand }).check()
      await page.waitForTimeout(200)
      expect(await sameRgb(page, await css(cell, "background-color"), neutral)).toBe(true)
      const primary = await tokenIn(page, "--primary")
      // 色の transition（120ms）が終わった色
      await expect.poll(async () => sameRgb(page, await css(row.getByRole("checkbox"), "background-color"), primary)).toBe(true)
      expect(await css(row.locator("td").first(), "box-shadow")).toContain("inset")
      for (const c of (await row.locator("td").all()).slice(1)) expect(await textContrast(page, c, c)).toBeGreaterThanOrEqual(4.5)
      // 選択中の Checkbox（primary の面）は、行の面に対して 3:1 以上
      expect(await colorContrast(page, primary, neutral)).toBeGreaterThanOrEqual(3)
    }
  })

  test("truncated text: only truncated cells get a toggle; full text by keyboard and touch", async ({ page, isMobile }) => {
    await open(page, "table")
    const t = page.getByTestId("table-truncate")
    const toggles = t.locator("[data-slot=table-truncate-toggle]")
    // 省略されたセルにだけボタンを置く（すべてのセルをフォーカスできるようにはしない）
    const truncated = await t.locator("[data-slot=table-truncate]").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length)
    expect(truncated).toBeGreaterThan(0)
    await expect(toggles).toHaveCount(truncated)
    const first = toggles.first()
    await expect(first).toHaveAttribute("aria-expanded", "false")
    await expect(first).toHaveAccessibleName("全文を表示")
    if (isMobile) await first.tap()
    else {
      await first.focus()
      await page.keyboard.press("Enter")
    }
    await expect(first).toHaveAttribute("aria-expanded", "true")
    const text = t.locator("[data-slot=table-truncate]").first()
    await expect(text).toHaveAttribute("data-expanded", "true")
    expect(await text.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
    await expect(text).toHaveText("医療法人社団 こもれび会 地域連携在宅医療推進センター")
    await first.click()
    await expect(first).toHaveAttribute("aria-expanded", "false")
  })
})

// ---------------------------------------------------------------- Data Table
const client = (page: Page) => page.getByTestId("client")
const bodyRows = (scope: Locator) => scope.locator("[data-slot=data-table] > tbody > tr[data-row-id]")
const count = (scope: Locator, id: string) => scope.getByTestId(`${id}-count`)

async function chooseFilter(page: Page, scope: Locator, testId: string, option: string) {
  await scope.getByTestId(testId).click()
  await page.getByRole("option", { name: option, exact: true }).click({ scroll: "none" })
}

test.describe("Data Table: client", { tag: "@webkit" }, () => {
  test("search and filters combine", async ({ page }) => {
    await open(page, "data-table")
    const c = client(page)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    await c.getByRole("searchbox", { name: "会社名で検索" }).fill("青葉")
    await expect(count(c, "client")).toHaveText(`${fmt(total({ search: "青葉" }))}件`)
    for (const row of (await bodyRows(c).all()).slice(0, 10)) await expect(row.locator("td").nth(1)).toContainText("青葉")
    await chooseFilter(page, c, "client-status", "契約中")
    await chooseFilter(page, c, "client-owner", "佐藤 美咲")
    await expect(count(c, "client")).toHaveText(`${fmt(total({ search: "青葉", status: "active", owner: "佐藤 美咲" }))}件`)
    // 個別に表示している Select の値は、適用中の条件として重複して並べない
    await expect(c.getByRole("group", { name: "適用中の条件" }).getByRole("button", { name: /契約状況/ })).toHaveCount(0)
    // その他の条件（地域）は解除できる形で示す
    // その他の条件は Popover の中に置く
    await c.getByRole("button", { name: /その他の条件/ }).click()
    const popover = page.locator("[data-slot=popover-content]")
    await openedOverlay(popover)
    await expect(popover.getByRole("heading", { name: "その他の条件" })).toBeVisible()
    await popover.getByRole("checkbox", { name: "関東" }).click()
    await page.keyboard.press("Escape")
    await expect(popover).toHaveCount(0)
    await expect(c.getByRole("button", { name: /その他の条件/ })).toBeFocused()
    await expect(c.getByRole("button", { name: /その他の条件/ })).toContainText("（1）")
    const chip = c.getByRole("button", { name: "地域：関東の条件を解除" })
    await expect(chip).toBeVisible()
    await expect(count(c, "client")).toHaveText(`${fmt(total({ search: "青葉", status: "active", owner: "佐藤 美咲", regions: ["関東"] }))}件`)
    await chip.click()
    await expect(chip).toHaveCount(0)
    // 解除したボタンが消えた後、フォーカスは「すべて解除」に移る
    await expect(c.getByRole("button", { name: "すべて解除" })).toBeFocused()
    await c.getByRole("button", { name: "すべて解除" }).click()
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    await expect(c.getByRole("searchbox", { name: "会社名で検索" })).toHaveValue("")
    await expect(c.getByTestId("client-status")).toContainText("契約状況：すべて")
  })

  test("no results is distinct from empty data", async ({ page }) => {
    await open(page, "data-table")
    const c = client(page)
    await c.getByRole("searchbox", { name: "会社名で検索" }).fill("該当しない会社名")
    await expect(c.locator("[data-slot=data-table-message][data-kind=no-results]")).toContainText("条件に一致する顧客はいません")
    await expect(count(c, "client")).toHaveText("0件")
    await c.getByRole("button", { name: "条件をすべて解除" }).click()
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
  })

  test("IME composition does not search until committed", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "CDP（Chromium のみ）で IME を再現するため")
    await open(page, "data-table")
    const c = client(page)
    const search = c.getByRole("searchbox", { name: "会社名で検索" })
    await search.focus()
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.imeSetComposition", { text: "あおば", selectionStart: 3, selectionEnd: 3 })
    await expect(search).toHaveValue("あおば")
    await page.waitForTimeout(200)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    await cdp.send("Input.insertText", { text: "青葉" })
    await expect(search).toHaveValue("青葉")
    await expect(count(c, "client")).toHaveText(`${fmt(total({ search: "青葉" }))}件`)
  })

  test("sort: desc first for amounts, then asc, then none; numbers not strings", async ({ page }) => {
    await open(page, "data-table")
    const c = client(page)
    const head = c.locator("th", { hasText: "月額" })
    const button = head.getByRole("button", { name: "月額" })
    const fees = async () =>
      (await bodyRows(c).locator("td:nth-child(6)").allTextContents()).map((t) => (t.includes("—") ? null : Number(t.replace(/[^\d-]/g, ""))))
    await expect(head).not.toHaveAttribute("aria-sort")
    await button.click()
    await expect(head).toHaveAttribute("aria-sort", "descending")
    const desc = (await fees()).filter((v): v is number => v !== null)
    expect(desc).toEqual([...desc].sort((a, b) => b - a))
    expect(desc[0]).toBe(Math.max(...customers.map((x) => x.monthlyFee ?? 0)))
    await expect(c.locator("[data-slot=data-table-announcement]").first()).toHaveText("月額で降順に並べ替えました")
    await button.click()
    await expect(head).toHaveAttribute("aria-sort", "ascending")
    const asc = (await fees()).filter((v): v is number => v !== null)
    expect(asc).toEqual([...asc].sort((a, b) => a - b))
    // キーボードでも操作できる
    await button.focus()
    await page.keyboard.press("Enter")
    await expect(head).not.toHaveAttribute("aria-sort")
    // 単一列のソート：Shift を押しても複数の列にならない
    await button.click()
    await c.locator("th", { hasText: "会社名" }).getByRole("button").click({ modifiers: ["Shift"] })
    await expect(c.locator("th[aria-sort]")).toHaveCount(1)
  })

  test("dates sort by date and missing values stay last", async ({ page, isMobile }) => {
    test.skip(isMobile, "狭い画面では更新日の列を初めから隠しているため")
    await open(page, "data-table")
    const c = client(page)
    await c.locator("th", { hasText: "更新日" }).getByRole("button").click()
    await c.getByRole("combobox", { name: "表示件数" }).click()
    await page.getByRole("option", { name: "100件" }).click({ scroll: "none" })
    const dates = (await bodyRows(c).locator("td:nth-child(8)").allTextContents()).filter((t) => !t.includes("—"))
    expect(dates).toEqual([...dates].sort())
    // 最後のページの末尾が欠損（未定）。100 件ずつでは 6 ページのため、最初と最後への移動は表示しない
    await expect(c.getByRole("button", { name: "最後のページ" })).toHaveCount(0)
    await c.getByRole("button", { name: "6ページ目", exact: true }).click()
    await expect(bodyRows(c).last().locator("td:nth-child(8)")).toContainText("未定")
  })

  // 最後のページは行が少なく、ページ送りが上へ動く。応答を待たずに変わる一覧では、フォーカスした現在のページをウィンドウの中に示す
  test("on the last and the first page, the focused current page is inside the window", async ({ page }) => {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 })
    await open(page, "data-table")
    const pagination = client(page).locator("[data-slot=pagination-controls]")
    const position = pagination.locator(":is([aria-current=page], [data-slot=pagination-compact-current]):visible")
    const button = (name: string) => pagination.getByRole("button", { name, exact: true })
    // 最後と最初のページへの移動のボタンがない並べ方では、番号を押す
    const edge = (name: string, number: string) => button(name).or(button(number)).filter({ visible: true }).first()
    const last = await pagination.locator("[data-slot=pagination-range]").innerText().then((t) => Math.ceil(Number(t.match(/\/\s*([\d,]+)/)![1].replace(",", "")) / 50))
    for (const [far, farNumber, back, forward] of [
      ["最後のページ", `${last}ページ目`, "前へ", "次へ"],
      ["最初のページ", "1ページ目", "次へ", "前へ"],
    ]) {
      await edge(far, farNumber).focus()
      await page.keyboard.press("Enter")
      await expect(button(forward)).toBeDisabled()
      await button(back).focus()
      await page.keyboard.press("Enter")
      await expect(button(forward)).toBeEnabled()
      // 押したボタンが使えなくなり、フォーカスは現在のページへ移る
      await button(forward).focus()
      await page.keyboard.press("Enter")
      await expect(button(forward)).toBeDisabled()
      await expect(position).toBeFocused()
      await expect(position, far).toBeInViewport({ ratio: 1 })
    }
  })

  // 行の選択の 2 つのテスト（並べ替え、ページ内の全選択）は、以前は 1 つのテストだった。
  // WebKit では click 1 回（pointer-guard の確認を含む）が CI で 1.6〜3.0 秒かかり、click 10 回とページの読み込み（7.6 秒）で
  // 30 秒の期限を超えた（run 48390005816）。並べ替えの区間と全選択の区間に分ける。断言と、その前の操作の順序は以前のまま。
  // 以前の 2 つの区間の間にあった「選択を解除」（1 件の選択を外す）は、2 つ目のテストでページを開くことで置き換えた
  test("selection by row id survives sorting; indeterminate", async ({ page }) => {
    await open(page, "data-table")
    const c = client(page)
    const first = bodyRows(c).first()
    const id = await first.getAttribute("data-row-id")
    await first.getByRole("checkbox").click()
    const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
    await expect(header).toHaveAttribute("aria-checked", "mixed")
    await expect(c.getByText("1件を選択中")).toBeVisible()
    // 並べ替えても、同じ ID の行が選択されたまま
    await c.locator("th", { hasText: "会社名" }).getByRole("button").click()
    await expect(c.locator("tr[data-state=selected]")).toHaveCount((await c.locator(`tr[data-row-id="${id}"]`).count()) ? 1 : 0)
    await c.locator("th", { hasText: "会社名" }).getByRole("button").click()
    await c.locator("th", { hasText: "会社名" }).getByRole("button").click()
    await expect(c.locator(`tr[data-row-id="${id}"]`)).toHaveAttribute("data-state", "selected")
    await expect(c.locator("tr[data-state=selected]")).toHaveCount(1)
  })

  test("page select all; all matching rows; selected rows on other pages are counted", async ({ page }) => {
    // 開いた直後の表は、選択がなく、並べ替えがなく、1 ページ目である（以前の 1 つのテストで、3 回目の並べ替えと
    // 「選択を解除」の後の状態と同じ）
    await open(page, "data-table")
    const c = client(page)
    const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
    // ページ内の全選択は 50 件。全データの選択は別の操作
    await header.click()
    await expect(header).toHaveAttribute("aria-checked", "true")
    await expect(c.getByText("50件を選択中")).toBeVisible()
    await c.getByRole("button", { name: `検索条件に一致する ${fmt(customers.length)}件をすべて選択` }).click()
    await expect(c.getByText(`${fmt(customers.length)}件を選択中`)).toBeVisible()
    // 次のページへ移ると、表示していない件数を示す
    await c.getByRole("button", { name: "選択を解除" }).click()
    await bodyRows(c).first().getByRole("checkbox").click()
    await c.getByRole("button", { name: "次へ" }).click()
    await expect(c.getByText("（表示していない 1件を含む）")).toBeVisible()
  })

  test("selection bar does not move the table", async ({ page }) => {
    await open(page, "data-table")
    const c = client(page)
    const table = c.locator("[data-slot=data-table]")
    // ページの先頭からの位置で比べる（操作でスクロールしても値が変わらない）
    const top = () => table.evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY))
    const y = await top()
    await bodyRows(c).first().getByRole("checkbox").click()
    await expect(c.getByText("1件を選択中")).toBeVisible()
    expect(await top()).toBe(y)
  })

  test("bulk delete asks for confirmation; async; focus moves to the row now in that place", async ({ page }) => {
    // 削除の応答を、処理中の表示を確かめ終えるまで返さないため、ページの時計を入れ替える（止めるまでは実時間で進む）。
    // 模擬の削除（deleteCustomers）は deleteLatency の setTimeout で応答し、保留と解放の操作を持たない
    await page.clock.install()
    await open(page, "data-table")
    const c = client(page)
    await page.evaluate(() => (window.__fdMockServer!.deleteLatency = 600))
    const next = (await bodyRows(c).nth(3).locator("td").nth(1).textContent())!.trim()
    await bodyRows(c).nth(1).getByRole("checkbox").click()
    await bodyRows(c).nth(2).getByRole("checkbox").click()
    // 一括操作は 1 件以上選んだときだけ表示する
    await expect(c.getByRole("region", { name: "選択した行の操作" })).toBeVisible()
    // 危険な一括操作は Alert Dialog で確かめる。キャンセルするとフォーカスは削除のボタンに戻る
    const del = c.getByRole("button", { name: "削除" })
    await del.click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toHaveAccessibleName("2件の顧客を削除しますか？")
    await dialog.getByRole("button", { name: "キャンセル" }).click()
    await expect(dialog).toHaveCount(0)
    await expect(del).toBeFocused()
    await expect(c.getByText("2件を選択中")).toBeVisible()
    // 実行：処理中はボタンを処理中にし、キャンセルを無効にする
    await del.click()
    const action = page.getByRole("alertdialog").getByRole("button", { name: "2件を削除する" })
    // 時計を止めてから押す。止めている間は削除の応答（600 ms の setTimeout）が返らないため、押してから判定までの時間に依らない。
    // pauseAt は、ページの時計の現在より前の時刻を受け付けない（例外になる）。操作の遅れより十分に先の時刻を指定する
    await page.clock.pauseAt(Date.now() + 10_000)
    await action.click()
    await expect(action).toHaveAttribute("aria-busy", "true")
    await expect(page.getByRole("alertdialog").getByRole("button", { name: "キャンセル" })).toBeDisabled()
    // 応答の前：まだ削除しておらず、確認のダイアログと選択を残している（判定が応答の前に行われたことを確かめる）
    expect(await page.evaluate(() => window.__fdMockServer!.deleted.size)).toBe(0)
    await expect(page.getByRole("alertdialog")).toBeVisible()
    // 閉じ始めた dialog は、退出のアニメーションの終了を確かめるまで（requestAnimationFrame を使う。時計を止めている間は実行されない）
    // data-closed のまま DOM に残り、opacity が 0 でも toBeVisible は通る。開いたままであることを data-open で確かめる
    await expect(page.getByRole("alertdialog")).toHaveAttribute("data-open")
    await expect(c.getByText("2件を選択中")).toBeVisible()
    // 止めた時計を 600 ms 進め、削除の応答を返す。応答の遅れ（deleteLatency）は、次の 3,000 ms の期限の外で過ぎる。
    // 応答を受けて閉じ始めた dialog は、時計を止めている間は退出の終了の確認（requestAnimationFrame）が実行されず、DOM に残る
    await page.clock.runFor(600)
    // 時計を再開し、退出の終了を確かめて dialog を DOM から外す処理を進める
    await page.clock.resume()
    await expect(page.getByRole("alertdialog")).toHaveCount(0, { timeout: 3000 })
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length - 2)}件`)
    await expect(page.locator("[data-slot=toast-title]", { hasText: "2件の顧客を削除しました" })).toBeVisible()
    await expect(c.getByRole("region", { name: "選択した行の操作" })).toHaveCount(0)
    // 削除した先頭の行の位置にある行（元の 4 行目）の会社名のボタンにフォーカスを移す
    const focused = c.locator("[data-slot=data-table-row-trigger]:focus")
    await expect(focused).toHaveText(next)
    await expect(bodyRows(c).nth(1).locator("[data-slot=data-table-row-trigger]")).toBeFocused()
  })

  test("bulk delete failure keeps the selection and returns focus to the delete button", async ({ page }) => {
    await open(page, "data-table")
    const c = client(page)
    await page.evaluate(() => {
      window.__fdMockServer!.deleteLatency = 100
      window.__fdMockServer!.failNextDelete = true
    })
    await bodyRows(c).nth(0).getByRole("checkbox").click()
    const del = c.getByRole("button", { name: "削除" })
    await del.click()
    await page.getByRole("alertdialog").getByRole("button", { name: "1件を削除する" }).click()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(page.locator("[data-slot=toast-title]", { hasText: "顧客を削除できませんでした" })).toBeVisible()
    await expect(c.getByText("1件を選択中")).toBeVisible()
    await expect(count(c, "client")).toHaveCount(0)
    await expect(del).toBeFocused()
  })

  test("bulk delete with the keyboard; deleting the last page and all data moves focus to what remains", async ({ page, isMobile }) => {
    await open(page, "data-table")
    const c = client(page)
    await page.evaluate(() => (window.__fdMockServer!.deleteLatency = 50))
    // 最後のページ（551〜580 件目）の行をすべて削除すると、存在する最後のページへ移る
    // ページ番号の並びが収まらない領域（Pagination の Container Query）では、「最後のページ」で移る。
    if (await expectPaginationMode(c, isMobile)) await c.getByRole("button", { name: "最後のページ" }).click()
    else await c.getByRole("button", { name: "12ページ目", exact: true }).click()
    await expect(c.locator("[data-slot=pagination-range]")).toContainText(`551–580 / ${fmt(customers.length)}件`)
    await c.getByRole("checkbox", { name: "このページの行をすべて選択" }).click()
    const del = c.getByRole("button", { name: "削除" })
    await del.focus()
    await page.keyboard.press("Enter")
    const dialog = page.getByRole("alertdialog")
    await expect(dialog.getByRole("button", { name: "キャンセル" })).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(dialog.getByRole("button", { name: "30件を削除する" })).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(dialog).toHaveCount(0)
    await expect(c.locator("[data-slot=pagination-range]")).toContainText("501–550 / 550件")
    await expect(bodyRows(c).first().locator("[data-slot=data-table-row-trigger]")).toBeFocused()
    // 検索条件に一致する全データを削除すると、空の状態の主要な操作にフォーカスを移す
    await c.getByRole("checkbox", { name: "このページの行をすべて選択" }).click()
    await c.getByRole("button", { name: "検索条件に一致する 550件をすべて選択" }).click()
    await del.click()
    await page.getByRole("alertdialog").getByRole("button", { name: "550件を削除する" }).click()
    await expect(c.locator("[data-slot=data-table-message][data-kind=empty]")).toBeVisible()
    await expect(c.getByRole("button", { name: "顧客を登録する" })).toBeFocused()
  })

  test("mobile: bulk actions keep accessible names; delete keeps its text", async ({ page, isMobile }) => {
    test.skip(!isMobile, "モバイルだけ")
    await open(page, "data-table")
    const c = client(page)
    await bodyRows(c).first().getByRole("checkbox").click()
    const bar = c.getByRole("region", { name: "選択した行の操作" })
    await expect(bar.getByRole("button", { name: "選択を解除" })).toBeVisible()
    await expect(bar.getByRole("button", { name: "メールを送信" })).toBeVisible()
    await expect(bar.getByRole("button", { name: "削除" })).toHaveText("削除")
    // 1 行に収まる
    const h = (await box(bar)).height
    expect(h).toBeLessThanOrEqual(56)
  })

  test("checkbox hit area stays inside its cell", async ({ page, isMobile }) => {
    await open(page, "data-table")
    const c = client(page)
    const cell = bodyRows(c).nth(1).locator("td").first()
    const b = await box(cell)
    // セルの端を押しても、その行だけが切り替わる。座標は操作の時点で求める（position）
    const at = (x: number, y: number) => (isMobile ? cell.tap({ position: { x, y } }) : cell.click({ position: { x, y } }))
    await at(3, 3)
    await expect(bodyRows(c).nth(1)).toHaveAttribute("data-state", "selected")
    await expect(c.locator("tr[data-state=selected]")).toHaveCount(1)
    await at(b.width - 3, b.height - 3)
    await expect(c.locator("tr[data-state=selected]")).toHaveCount(0)
    // 詳細は開かない
    await expect(page.getByTestId("customer-detail")).toHaveCount(0)
  })

  test("row click opens details; inner controls and text selection do not", async ({ page, isMobile }) => {
    await open(page, "data-table")
    const c = client(page)
    const row = bodyRows(c).nth(2)
    const company = (await row.locator("td").nth(1).textContent())!.trim()
    // 行の中の操作（Dropdown Menu）。メニューの項目は Portal に描かれる
    await row.getByRole("button", { name: `${company}の操作` }).click()
    await page.getByRole("menuitem", { name: "メールを作成" }).click({ scroll: "none" })
    await expect(page.getByText(`${company}宛てのメールを作成します`)).toBeVisible()
    await expect(page.getByTestId("customer-detail")).toHaveCount(0)
    // メニューが閉じ、フォーカスが操作のボタンに戻ってから次へ進む
    await expect(page.getByRole("menu")).toHaveCount(0)
    await expect(row.getByRole("button", { name: `${company}の操作` })).toBeFocused()
    // 文字の選択
    if (!isMobile) {
      const cell = row.locator("td").nth(3)
      await cell.evaluate((el) => {
        const r = document.createRange()
        r.selectNodeContents(el)
        getSelection()!.removeAllRanges()
        getSelection()!.addRange(r)
      })
      await cell.dispatchEvent("click", { button: 0 })
      await expect(page.getByTestId("customer-detail")).toHaveCount(0)
      await page.evaluate(() => getSelection()!.removeAllRanges())
    }
    // 行の空いている所を押すと開く
    await row.locator("td").nth(4).click()
    const detail = page.getByTestId("customer-detail")
    await openedOverlay(detail)
    await expect(detail).toBeVisible()
    await expect(page.getByRole("dialog", { name: company, exact: true })).toBeVisible()
    // 開くとフォーカスを Sheet に移す
    await expect.poll(() => detail.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    // 非モーダル：背景を暗くしない
    await expect(page.locator("[data-slot=sheet-overlay]")).toHaveCount(0)
    await expect(row).toHaveAttribute("data-active", "true")
    await expect(row).toHaveAttribute("aria-current", "true")
    // 非モーダル：開いたまま別の行を選べる。狭い画面では Sheet が画面の幅になるため、閉じてから選ぶ
    const other = bodyRows(c).nth(4)
    if (isMobile) {
      await detail.getByRole("button", { name: "詳細を閉じる" }).click()
      await expect(detail).toHaveCount(0)
    }
    // Sheet に重ならない左側の列を押す
    await other.locator("td").nth(2).click()
    await openedOverlay(detail)
    await expect(other).toHaveAttribute("data-active", "true")
    await expect(row).not.toHaveAttribute("data-active")
    // 閉じると、開いた行のボタンにフォーカスが戻る
    await detail.getByRole("button", { name: "詳細を閉じる" }).click()
    await expect(detail).toHaveCount(0)
    await expect(other.locator("[data-slot=data-table-row-trigger]")).toBeFocused()
  })

  test("keyboard opens details with the row trigger; Escape closes", async ({ page }) => {
    await open(page, "data-table")
    const c = client(page)
    const trigger = bodyRows(c).first().locator("[data-slot=data-table-row-trigger]")
    await trigger.focus()
    await expect(trigger).toHaveAttribute("aria-expanded", "false")
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("customer-detail")).toBeVisible()
    await expect(trigger).toHaveAttribute("aria-expanded", "true")
    await expect.poll(() => page.getByTestId("customer-detail").evaluate((el) => el.contains(document.activeElement))).toBe(true)
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("customer-detail")).toHaveCount(0)
    await expect(trigger).toBeFocused()
  })

  test("column visibility, order, width and pinning", async ({ page, isMobile }) => {
    await open(page, "data-table")
    const c = client(page)
    const headers = () => c.locator("[data-slot=data-table] thead th").allTextContents()
    const popover = page.locator("[data-slot=popover-content]")
    await c.getByRole("button", { name: /列の表示/ }).click()
    // 開く動き（拡大）が終わるまで待ってから、中を押す。動きの間に押すと、Playwright は "not stable" で押し直し、
    // 押し直すたびに文書を scroll する（Popover は文書の scroll を止めない）。scroll の後に Popover は位置を計算し直し、
    // 高さ（上限は --available-height）が変わると中の scroll が戻り、向きが変わると Popover ごと移って、ボタンが動き、
    // Playwright が測った位置の押下が外れる（PR #111 の CI の run 50172668755 [mobile]：押す位置は y = 24.37 で決まり、
    // ボタンはその後に約 82 へ動いた。手元では、測った後、押す前に止める再現（PR #114）で、mobile は中の scroll が戻って
    // ボタンが 59px 下へ動き、押下は見出しに当たった。desktop は高さが変わらず、向きが right から bottom に変わって 52px 動いた）
    await openedOverlay(popover)
    const options = page.getByRole("list", { name: "列の設定" })
    // 識別に必要な列は隠せない
    await expect(options.getByRole("checkbox", { name: /会社名/ })).toBeDisabled()
    await options.getByRole("checkbox", { name: "地域" }).click()
    expect(await headers()).not.toContain("地域")
    await options.getByRole("checkbox", { name: "地域" }).click()
    expect(await headers()).toContain("地域")
    // 並び替え（ボタン）。フォーカスは同じボタンに残る
    const before = await headers()
    const move = options.getByRole("button", { name: "担当者を右へ移動" })
    await move.click()
    const after = await headers()
    expect(after.indexOf("担当者")).toBe(before.indexOf("担当者") + 1)
    await expect(move).toBeFocused()
    // 列幅：キーボードで 16px ずつ（Popover を閉じてから操作する）
    await page.keyboard.press("Escape")
    const sep = c.getByRole("separator", { name: "会社名の列幅" })
    const th = c.locator("th", { hasText: "会社名" })
    const w = (await box(th)).width
    await sep.focus()
    await page.keyboard.press("ArrowRight")
    await expect.poll(async () => Math.round((await box(th)).width)).toBe(Math.round(w + 16))
    // Enter で列の定義の幅（260px）に戻す。狭い画面では初めの幅を 168px にしているため、戻すと 260px になる
    await page.keyboard.press("Enter")
    await expect.poll(async () => Math.round((await box(th)).width)).toBe(260)
    // 列幅：ドラッグ（マウス）
    if (!isMobile) {
      const s = await box(sep)
      await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
      await page.mouse.down()
      await page.mouse.move(s.x + s.width / 2 + 40, s.y + s.height / 2, { steps: 4 })
      await page.mouse.up()
      expect(Math.round((await box(th)).width)).toBeGreaterThan(Math.round(w + 20))
    }
    // 固定した列は横にスクロールしても位置が変わらない
    const scroller = c.locator("[data-slot=table-container]").first()
    const x0 = (await box(th)).x
    await scroller.evaluate((el) => (el.scrollLeft = 400))
    await page.waitForTimeout(100)
    expect(Math.round((await box(th)).x)).toBe(Math.round(x0))
    const firstName = bodyRows(c).first().locator("td").nth(1)
    expect(await css(firstName, "position")).toBe("sticky")
    // 固定を外す
    await c.getByRole("button", { name: /列の表示/ }).click()
    await openedOverlay(popover)
    await options.getByRole("button", { name: "会社名を左端に固定" }).click()
    await expect(options.getByRole("button", { name: "会社名を左端に固定" })).toHaveAttribute("aria-pressed", "false")
    expect(await css(firstName, "position")).not.toBe("sticky")
  })

  // 横にスクロールして固定した列の下に入った列の区切り（列幅の区切り、z-[2]）は、固定した列の見出しより下に描く。
  // 上に描くと、区切りが全選択のセルの押下を受け取る。main の push の run 50229050497 [webkit-mobile] では、
  // 全選択の押下を「担当者の列幅」が受け取り、Playwright が押し直した。
  test("a resize handle scrolled under the pinned columns does not receive presses on them", async ({ page, isMobile }) => {
    // 狭い画面の並び（会社名 168px、一部の列を隠す）で確かめる。どのプロジェクトでも同じ寸法になり、
    // 固定しない列の区切りが全選択のセルの下に入る位置まで横にスクロールできる
    await page.setViewportSize({ width: 393, height: 659 })
    await open(page, "data-table")
    const c = client(page)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
    await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await settledBox(header)
    const scroller = c.locator("[data-slot=table-container]").first()
    // 横のスクロールの位置を 2px ずつ変え、固定しない列の区切りと固定した列の見出しが重なる範囲の中央で、
    // いちばん上の要素がその見出しの中にあることを確かめる。全選択のセルの中に区切り全体が入る位置を 1 つ記録する
    const scan = await scroller.evaluate((el) => {
      const heads = [...el.querySelectorAll<HTMLElement>("thead th[data-pinned]")]
      const handles = [...el.querySelectorAll<HTMLElement>("thead th:not([data-pinned]) [data-slot=data-table-resize-handle]")]
      const covered: string[] = []
      let checked = 0
      let press: { scrollLeft: number; label: string } | null = null
      for (let s = 0; s <= el.scrollWidth - el.clientWidth; s += 2) {
        el.scrollLeft = s
        for (const th of heads) {
          const p = th.getBoundingClientRect()
          for (const h of handles) {
            const r = h.getBoundingClientRect()
            const left = Math.max(p.left, r.left)
            const right = Math.min(p.right, r.right)
            if (right - left < 2) continue
            checked++
            const hit = document.elementFromPoint((left + right) / 2, (r.top + r.bottom) / 2)
            if (hit?.closest("th") !== th) covered.push(`scrollLeft ${s}: ${h.getAttribute("aria-label")} over ${th.textContent || "select"}`)
            if (!press && th.querySelector("[role=checkbox]") && r.left >= p.left + 4 && r.right <= p.right - 4)
              press = { scrollLeft: s, label: h.getAttribute("aria-label")! }
          }
        }
      }
      el.scrollLeft = 0
      return { heads: heads.length, handles: handles.length, checked, covered, press }
    })
    expect(scan.heads).toBe(2)
    expect(scan.handles).toBeGreaterThan(0)
    expect(scan.checked).toBeGreaterThan(0)
    expect(scan.covered.length, scan.covered.slice(0, 5).join("\n")).toBe(0)
    // 区切りが全選択のセルの中にある位置で押すと、列幅ではなく全選択が切り替わる。
    // Playwright の押し直し（位置を変えるスクロール）を避けるため、座標で押す
    expect(scan.press).not.toBeNull()
    const { scrollLeft, label } = scan.press!
    await scroller.evaluate((el, s) => (el.scrollLeft = s), scrollLeft)
    const handle = c.getByRole("separator", { name: label })
    const h = await settledBox(handle)
    const width = (await handle.getAttribute("aria-valuenow"))!
    if (isMobile) await page.touchscreen.tap(h.x + h.width / 2, h.y + h.height / 2)
    else await page.mouse.click(h.x + h.width / 2, h.y + h.height / 2)
    await expect(header).toHaveAttribute("aria-checked", "true")
    await expect(c.getByText("50件を選択中")).toBeVisible()
    await expect(handle).toHaveAttribute("aria-valuenow", width)
  })

  // 横にスクロールした表で、キーボードでフォーカスした見出しの操作部品は、固定した列の下に隠れない（WCAG 2.2 の 2.4.11）。
  // 固定した列の見出しは列幅の区切りより上に描く。ブラウザーは、表の中の見えている範囲にある要素をフォーカスしてもスクロール
  // せず、範囲の外の要素は近い端にそろえる。固定した列の幅の scroll-padding がないと、その端は固定した列に覆われる。
  // PR #120 のレビュー：scroll-padding のない 75c25cda では、Tab で 1 個、Shift+Tab で 3 個の区切りが固定した列の下に隠れた。
  test("keyboard focus in the header is not hidden under the pinned columns", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await open(page, "data-table")
    const c = client(page)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
    await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await settledBox(header)
    const handles = await c.locator("thead [data-slot=data-table-resize-handle]").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")!))
    expect(handles.length).toBeGreaterThan(1)
    // フォーカスによるスクロールが止まってから（表の scrollLeft とフォーカスした要素の位置が 2 フレーム続けて同じ）、
    // フォーカスした要素が見出しの中にあるか、名前、中心でいちばん上の要素がその要素（の中）かを返す
    const focused = () =>
      c.locator("[data-slot=table-container]").first().evaluate(async (sc) => {
        const read = () => {
          const a = document.activeElement as HTMLElement | null
          const b = a?.getBoundingClientRect()
          return { a, b, key: `${sc.scrollLeft} ${b?.left} ${b?.top}` }
        }
        let prev = read().key
        for (let i = 0, same = 0; i < 60 && same < 2; i++) {
          await new Promise((r) => requestAnimationFrame(r))
          const cur = read().key
          same = cur === prev ? same + 1 : 0
          prev = cur
        }
        const { a, b } = read()
        if (!a || !b || !a.closest("thead") || !sc.contains(a)) return { inHeader: false, name: "", scrollLeft: sc.scrollLeft, visible: false }
        const hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2)
        return {
          inHeader: true,
          name: a.getAttribute("aria-label") ?? a.textContent?.trim() ?? a.tagName,
          scrollLeft: sc.scrollLeft,
          visible: hit === a || a.contains(hit),
        }
      })
    // 見出しの操作部品を Tab で順に進み、見出しを出たら Shift+Tab で全選択まで戻る。WebKit の Tab はボタンを飛ばすため、
    // 進む部品の数はブラウザーで異なる。どちらの向きでも、すべての区切りに止まることを確かめる
    const walk = async (key: "Tab" | "Shift+Tab") => {
      const seen: string[] = []
      const hidden: string[] = []
      for (let i = 0; i < 20; i++) {
        await page.keyboard.press(key)
        const s = await focused()
        if (!s.inHeader) break
        seen.push(s.name)
        if (!s.visible) hidden.push(`${s.name} at scrollLeft ${s.scrollLeft}`)
        if (s.name === "このページの行をすべて選択") break
      }
      return { seen, hidden }
    }
    await header.focus()
    const forward = await walk("Tab")
    expect(forward.seen).toEqual(expect.arrayContaining(handles))
    expect(forward.hidden).toEqual([])
    const backward = await walk("Shift+Tab")
    expect(backward.seen).toEqual(expect.arrayContaining(handles))
    expect(backward.seen.at(-1)).toBe("このページの行をすべて選択")
    expect(backward.hidden).toEqual([])
  })

  // Chromium は、一部が見えている要素をフォーカスしてもスクロールしない。固定した列の外に 1 px か 4 px だけ出た区切りに
  // Tab で移ると、scroll-padding と scroll-margin だけの版（b665f917）では、desktop と mobile で区切りの中心が固定した列の
  // 下に残った。DataTable が表を横にスクロールして、区切りの全体を固定した列の外に出す（keepRevealed）。ページは縦に動かない。
  test("keyboard focus on a control partly past the pinned columns scrolls it out from under them", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await open(page, "data-table")
    const c = client(page)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
    await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await settledBox(header)
    const scroller = c.locator("[data-slot=table-container]").first()
    const prev = c.getByRole("separator", { name: "会社名の列幅" })
    const target = c.getByRole("separator", { name: "契約状況の列幅" })
    for (const k of [1, 4]) {
      // 契約状況の列幅の inline-end が固定した列の端から k px 外に出る位置まで表をスクロールし、前の区切り（固定した列）から Tab で移る
      await prev.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
      expect(await placePastPinned(scroller, "契約状況の列幅", k)).toBe(k)
      const scrollY = await page.evaluate(() => window.scrollY)
      await page.keyboard.press("Tab")
      await expect(target).toBeFocused()
      const s = await settledFocus(scroller)
      expect(s, `k = ${k}`).toMatchObject({ topmost: true, pastPinned: true, insideEnd: true })
      expect(await page.evaluate(() => window.scrollY)).toBe(scrollY)
    }
  })

  // ポインターで押した要素は動かさない（押した位置から逃げない）。タップでは区切りにフォーカスが
  // 移らない（列幅の変更の touchend が既定の動作を止める）ため、どのプロジェクトでもマウスで押す。
  test("a pointer press on a control partly past the pinned columns does not scroll the table", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await open(page, "data-table")
    const c = client(page)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
    await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await settledBox(header)
    const scroller = c.locator("[data-slot=table-container]").first()
    const target = c.getByRole("separator", { name: "契約状況の列幅" })
    expect(await placePastPinned(scroller, "契約状況の列幅", 4)).toBe(4)
    const before = await scroller.evaluate((el) => el.scrollLeft)
    const width = await target.getAttribute("aria-valuenow")
    // 固定した列の外に出ている 4 px の中央を押す
    const point = await scroller.evaluate((sc) => {
      const pinned = [...sc.querySelectorAll("thead th[data-pinned=start]")].reduce((s, th) => s + th.getBoundingClientRect().width, 0)
      const r = sc.querySelector('thead [aria-label="契約状況の列幅"]')!.getBoundingClientRect()
      return { x: sc.getBoundingClientRect().left + pinned + 2, y: (r.top + r.bottom) / 2 }
    })
    await page.mouse.click(point.x, point.y)
    await expect(target).toBeFocused()
    await settledBox(target)
    expect(await scroller.evaluate((el) => el.scrollLeft)).toBe(before)
    await expect(target).toHaveAttribute("aria-valuenow", width!)
  })

  // フォーカスしたまま区切りが動いても、固定した列の下に隠れない。キーボードで列幅を変えると、フォーカスは区切りに残り、
  // フォーカスのイベントは起こらない。フォーカスのときだけ動かす版（b1930501）では、固定した列の外に 1 px 出た区切りに Tab で
  // 移ってから ← を押すと区切りが x −16..0、Shift+← で −64..−48 になり、4 つのブラウザーで固定した列の見出しの下に隠れた
  // （x は固定した列の端から）。64px 広げた区切りを Enter で元の幅に戻したときも同じ。DataTable は、表を描いた後に区切りの
  // 位置を前回と比べ、変わっていれば表を横にスクロールする（keepRevealed）。Shift+← は、最小の幅（80px）で止まる。
  // [押すキー, 先に Shift+→ で広げるか, 押した後の幅]
  for (const [key, widen, width] of [
    ["ArrowLeft", false, "112"],
    ["Shift+ArrowLeft", false, "80"],
    ["Enter", true, "128"],
  ] as const) {
    test(`keyboard resizing keeps the focused separator out from under the pinned columns: ${widen ? "Shift+ArrowRight, then " : ""}${key}`, async ({ page }) => {
      await page.setViewportSize({ width: 393, height: 659 })
      await open(page, "data-table")
      const c = client(page)
      await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
      const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
      await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
      await settledBox(header)
      const scroller = c.locator("[data-slot=table-container]").first()
      const prev = c.getByRole("separator", { name: "会社名の列幅" })
      const target = c.getByRole("separator", { name: "契約状況の列幅" })
      if (widen) {
        await target.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
        await page.keyboard.press("Shift+ArrowRight")
        await expect(target).toHaveAttribute("aria-valuenow", "192")
      }
      // 契約状況の列幅の inline-end が固定した列の端から 1 px 外に出る位置まで表をスクロールし、前の区切り（固定した列）から Tab で移る
      await prev.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
      expect(await placePastPinned(scroller, "契約状況の列幅", 1)).toBe(1)
      const scrollY = await page.evaluate(() => window.scrollY)
      await page.keyboard.press("Tab")
      await expect(target).toBeFocused()
      expect(await settledFocus(scroller), `${key}: after Tab`).toMatchObject({ topmost: true, pastPinned: true, insideEnd: true })
      await page.keyboard.press(key)
      await expect(target).toHaveAttribute("aria-valuenow", width)
      await expect(target).toBeFocused()
      expect(await settledFocus(scroller), `${key}`).toMatchObject({ topmost: true, pastPinned: true, insideEnd: true })
      expect(await page.evaluate(() => window.scrollY)).toBe(scrollY)
    })
  }

  // 右端に固定した列に向かって列幅を広げても、区切りは右端に固定した列の下に隠れない。デモの列の設定は左端への固定だけを
  // 切り替えるため、URL で操作の列（64px）を右端に固定する。固定しない列の見えている範囲は 65px になる。
  // 担当者の列幅の inline-end を右端に固定した列の端から 1 px 内側に置き、Tab で移ってから → を押す。b1930501 では、区切りが
  // 右端に固定した列の見出しの下に入った。
  test("keyboard resizing toward end-pinned columns keeps the focused separator out from under them", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await open(page, "data-table?pin-end=actions")
    const c = client(page)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
    await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await settledBox(header)
    const scroller = c.locator("[data-slot=table-container]").first()
    expect(await scroller.evaluate((sc) => sc.querySelectorAll("thead th[data-pinned=end]").length)).toBe(1)
    const prev = c.getByRole("separator", { name: "契約状況の列幅" })
    const target = c.getByRole("separator", { name: "担当者の列幅" })
    await prev.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    expect(await placeBeforeEndPinned(scroller, "担当者の列幅", 1)).toBe(1)
    const scrollY = await page.evaluate(() => window.scrollY)
    await page.keyboard.press("Tab")
    await expect(target).toBeFocused()
    expect(await settledFocus(scroller), "after Tab").toMatchObject({ topmost: true, pastPinned: true, insideEnd: true })
    await page.keyboard.press("ArrowRight")
    await expect(target).toHaveAttribute("aria-valuenow", "144")
    expect(await settledFocus(scroller), "ArrowRight").toMatchObject({ topmost: true, pastPinned: true, insideEnd: true })
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY)
  })

  // 列幅は、列の定義の minSize から maxSize の範囲で変わる。dataTableDefaults の defaultColumn が、列の定義にない値を 80px と 640px に
  // する。列の定義に minSize を書いた列（会社名 160px、選択 48px、行の操作 64px）は、その値を使う。defaultColumn のない版
  // （22a803a8）では TanStack Table の既定（20px と上限なし）が入り、Shift+← で契約状況が 128 → 64 → 20px になり、
  // Home と End は何もしなかった。ドラッグも同じ範囲で止まる。
  test("column widths stay between minSize (default 80px) and maxSize (default 640px) with keys and drag", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await open(page, "data-table")
    const c = client(page)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
    await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await settledBox(header)
    // 列の定義に minSize を書いた 80px より狭い列は、列の定義の幅のまま
    const heads = c.locator("thead th")
    expect(Math.round((await box(heads.first())).width)).toBe(48)
    expect(Math.round((await box(heads.last())).width)).toBe(64)
    const status = c.getByRole("separator", { name: "契約状況の列幅" })
    const company = c.getByRole("separator", { name: "会社名の列幅" })
    await expect(status).toHaveAttribute("aria-valuenow", "128")
    await expect(status).toHaveAttribute("aria-valuemin", "80")
    await expect(status).toHaveAttribute("aria-valuemax", "640")
    await expect(company).toHaveAttribute("aria-valuemin", "160")
    await expect(company).toHaveAttribute("aria-valuemax", "640")
    const statusHead = c.locator("thead th", { has: page.getByRole("separator", { name: "契約状況の列幅" }) })
    await status.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    // [押すキー, 押した後の幅]
    for (const [key, width] of [
      ["Shift+ArrowLeft", "80"],
      ["Shift+ArrowLeft", "80"],
      ["ArrowLeft", "80"],
      ["End", "640"],
      ["ArrowRight", "640"],
      ["Home", "80"],
      ["End", "640"],
      ["ArrowLeft", "624"],
    ] as const) {
      await page.keyboard.press(key)
      await expect(status, key).toHaveAttribute("aria-valuenow", width)
      await expect.poll(async () => Math.round((await box(statusHead)).width), key).toBe(Number(width))
    }
    await expect(status).toBeFocused()
    // ドラッグ（マウス）も同じ範囲で止まる。624px から右へ 40px 動かすと 640px。Enter で列の定義の幅（128px）に戻してから、
    // 左へ 80px 動かすと 80px。どちらも、キーで動かした区切り（表の見えている範囲にある）を押す。
    // 2 回のドラッグの間に文字の選択を解除しない。区切りの押下が文字の選択を始めない版より前（24dbfaa9）は、WebKit のドラッグが
    // 見出しの文字を選択し、Linux の WebKit（CI）では 2 回目のドラッグが 128 → 108px で止まった（run 50333151187）。
    // 選択とドラッグの関係は、次のテストが確かめる。
    const drag = async (dx: number) => {
      const s = await settledBox(status)
      await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
      await page.mouse.down()
      await page.mouse.move(s.x + s.width / 2 + dx, s.y + s.height / 2, { steps: 4 })
      await page.mouse.up()
    }
    await drag(40)
    await expect(status).toHaveAttribute("aria-valuenow", "640")
    await status.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await page.keyboard.press("Enter")
    await expect(status).toHaveAttribute("aria-valuenow", "128")
    await drag(-80)
    await expect(status).toHaveAttribute("aria-valuenow", "80")
    expect(Math.round((await box(statusHead)).width)).toBe(80)
    // 列の定義の minSize（会社名 160px）は、defaultColumn より優先する
    await company.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await page.keyboard.press("Home")
    await expect(company).toHaveAttribute("aria-valuenow", "160")
    await page.keyboard.press("End")
    await expect(company).toHaveAttribute("aria-valuenow", "640")
  })

  // 区切りをマウスで押してドラッグしても、文字を選択しない。区切りの mousedown は既定の動作を止め、フォーカスだけを移す（枠は
  // 出さない）。止めない版（24dbfaa9 まで。v0.1.0 から）では、WebKit がドラッグの間に見出しの文字を選択し（この幅では文字のない
  // 選択）、Linux の WebKit（CI の build）は、その選択の中で区切りを押した次のドラッグで、選択した文字のドラッグを始めた。
  // ページにポインターの移動と mouseup が届かず、2 回目のドラッグは 168 → 178px で止まり、data-resizing が残った
  // （PR #122 の delta review）。見出しの行全体を選択した状態から区切りを押した場合も、選択した文字をドラッグしない。
  // 区切りの外の見出しの文字は、これまでどおりマウスで選択できる。
  // device pixel ratio は、すべての project で 1 にする（project の既定は desktop 1、mobile 2.625、webkit 2、webkit-mobile 3）。
  // CI の WebKit の lane は画面フレームを含む trace を記録し、1280 × 800 の表を大きな device pixel ratio で描くと遅い。
  // 既定のままの版（043db34f）は、CI で webkit-mobile が 31.0 秒（run 50406762730。既定の時間の上限 30 秒を超えた）と
  // 44.5 秒（run 50413146615）かかった（webkit は 14.5 秒と 14.7 秒）。手元の Linux の WebKit（CI の build、同じ trace の
  // 設定）では、webkit-mobile が 57.2 秒、60.0 秒、61.9 秒（時間切れ）から 16.6–17.9 秒に、webkit が 32.8–41.6 秒から
  // 17.1–17.4 秒になった。device pixel ratio 1 でも、止めない版（24dbfaa9）は webkit と webkit-mobile（macOS と Linux）で
  // 最初のドラッグの選択の確認で失敗する。
  test.describe("device pixel ratio 1", () => {
    test.use({ deviceScaleFactor: 1 })
    test("a separator drag selects no text, and the next drag resizes the column, also from inside a selection", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 })
      await open(page, "data-table")
      const c = client(page)
      await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
      const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
      await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
      await settledBox(header)
      const status = c.getByRole("separator", { name: "契約状況の列幅" })
      await expect(status).toHaveAttribute("aria-valuenow", "128")
      const selection = () =>
        page.evaluate(() => {
          const s = document.getSelection()!
          return { collapsed: s.isCollapsed, text: s.toString() }
        })
      const drag = async (dx: number) => {
        const s = await settledBox(status)
        await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
        await page.mouse.down()
        await page.mouse.move(s.x + s.width / 2 + dx, s.y + s.height / 2, { steps: 4 })
        await page.mouse.up()
      }
      // 2 回続けて右へ 40px。[ドラッグの後の幅]
      for (const width of ["168", "208"]) {
        await drag(40)
        await expect(status, width).toHaveAttribute("aria-valuenow", width)
        await expect(status, width).not.toHaveAttribute("data-resizing")
        expect(await selection(), width).toEqual({ collapsed: true, text: "" })
        await expect(status, width).toBeFocused()
        expect(await status.evaluate((el) => el.matches(":focus-visible")), width).toBe(false)
        await expect(status, width).toHaveCSS("outline-style", "none")
      }
      // 見出しの行全体（区切りを含む）を選択してから、区切りを押して左へ 40px
      await c.locator("thead").first().evaluate((el) => {
        const r = document.createRange()
        r.selectNodeContents(el)
        getSelection()!.removeAllRanges()
        getSelection()!.addRange(r)
      })
      await drag(-40)
      await expect(status).toHaveAttribute("aria-valuenow", "168")
      await expect(status).not.toHaveAttribute("data-resizing")
      // 押した区切りにフォーカスが残り、続けてキーで幅を変えられる。キーを押すと、フォーカスの枠と区切りを表示する（ポインターを
      // 見出しの外へ動かしてから確かめる。見出しのホバーでも区切りを表示するため）。Chromium は、focusVisible: false で移した
      // フォーカスでは、キーを押しても :focus-visible に一致させない。e9f239d4 では、desktop と mobile で枠が出ず、desktop では
      // 区切りが opacity 0 のままだった（PR #126 の independent review の finding 1）
      const head = await box(c.locator("thead").first())
      await page.mouse.move(head.x + 8, head.y + head.height + 200)
      await expect(status).toHaveCSS("outline-style", "none")
      // 修飾キーだけの押下では、枠を出さない
      await page.keyboard.press("Shift")
      await expect(status).toHaveCSS("outline-style", "none")
      await page.keyboard.press("ArrowLeft")
      await expect(status).toHaveAttribute("aria-valuenow", "152")
      await expect(status).toHaveCSS("outline-style", "solid")
      await expect(status).toHaveCSS("opacity", "1")
      const press = async () => {
        const p = await settledBox(status)
        await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2)
        await page.mouse.down()
        await page.mouse.up()
        await expect(status).toBeFocused()
      }
      // もう一度マウスで押しても（動かさない）、フォーカスが離れるまで枠を残す（Tab で区切りに移したフォーカスを押したときと同じ。
      // WebKit は、:focus-visible に一致した区切りの押下では一致を保つ）。幅は変わらない
      await press()
      await expect(status).toHaveCSS("outline-style", "solid")
      await expect(status).toHaveAttribute("aria-valuenow", "152")
      // Tab でフォーカスを離してから押すと、枠を出さない（フォーカスが離れたときに data-keyboard を外す）
      await page.keyboard.press("Tab")
      await expect(status).not.toBeFocused()
      await press()
      await expect(status).toHaveCSS("outline-style", "none")
      await expect(status).toHaveAttribute("aria-valuenow", "152")
      // 区切りの外の見出しの文字の選択：契約状況の文字の先頭を押し、担当者の文字の中央まで動かす
      await page.evaluate(() => getSelection()!.removeAllRanges())
      const textBox = (name: string) =>
        c.locator("thead th", { hasText: name }).first().evaluate((th, n) => {
          const walker = document.createTreeWalker(th, NodeFilter.SHOW_TEXT)
          for (let t = walker.nextNode(); t; t = walker.nextNode()) {
            if (t.textContent!.trim() !== n) continue
            const r = document.createRange()
            r.selectNodeContents(t)
            const b = r.getBoundingClientRect()
            return { x: b.x, y: b.y, width: b.width, height: b.height }
          }
          throw new Error(`見出しの文字がない：${n}`)
        }, name)
      const from = await textBox("契約状況")
      const to = await textBox("担当者")
      await page.mouse.move(from.x + 1, from.y + from.height / 2)
      await page.mouse.down()
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 })
      await page.mouse.up()
      expect((await selection()).text.replace(/\s+/g, " ")).toMatch(/^契約状況 担/)
      await expect(status).toHaveAttribute("aria-valuenow", "152")
    })
  })

  // 右から左に書く表（dir="rtl"）の列幅の区切り。区切りは列の左端（inline-end）にあり、列を広げると左に動く。DataTable は、区切りを
  // 押したとき（mousedown、touchstart、keydown）に表の要素の計算済みの direction を読んで TanStack Table の columnResizeDirection を
  // 同じ向きにし、← → キーも同じ値で入れ替える。区切りは、キーとポインターの向きに動く。v0.1.0 から 7bdf6fa8 までは入れ替えず、
  // → キーと右へのドラッグで列が広がり、区切りは左に動いた（キーとポインターの向きと逆）。
  // ドラッグは 1280 × 800 で確かめる（区切りの左右に 40px 以上の余白がある。選択 48px と会社名 260px を右端（inline-start）に固定し、
  // 契約状況 128px が続く）。固定した列とキーボードのフォーカスは、狭い画面の並び（393 × 659。会社名 168px）で確かめる
  // （左から右に書く表の同じテストと同じ）。
  test.describe("right-to-left", () => {
    const openTable = async (page: Page, query: string, viewport = { width: 1280, height: 800 }) => {
      await page.setViewportSize(viewport)
      await open(page, `data-table${query}`)
      const c = client(page)
      await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
      const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
      await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
      await settledBox(header)
      return c
    }

    // device pixel ratio は 1 にする（1280 × 800 の表を大きな device pixel ratio で描くと、CI の WebKit の lane の trace で遅い。
    // 「a separator drag selects no text …」のテストの注釈）
    test.describe("device pixel ratio 1", () => {
      test.use({ deviceScaleFactor: 1 })

      // 区切りの始めの状態と、区切りの位置の確認。次の 2 つのテストが使う
      const openSeparator = async (page: Page) => {
        const c = await openTable(page, "?dir=rtl")
        const status = c.getByRole("separator", { name: "契約状況の列幅" })
        expect(await status.evaluate((el) => getComputedStyle(el.closest("table")!).direction)).toBe("rtl")
        await expect(status).toHaveAttribute("aria-valuenow", "128")
        // 区切りは列の左端にある
        const head = c.locator("thead th", { has: page.getByRole("separator", { name: "契約状況の列幅" }) })
        expect(Math.round((await settledBox(status)).x)).toBe(Math.round((await box(head)).x))
        const start = await separatorAt(status)
        // 幅が width のときの区切りの表の中の位置。列を広げると、区切りは同じ幅だけ左に動く
        const expectAt = async (width: string, message: string) => {
          await expect(status, message).toHaveAttribute("aria-valuenow", width)
          expect((await separatorAt(status)).inTable, message).toBe(start.inTable - (Number(width) - 128))
        }
        // マウスで dx だけドラッグする。離した後の幅は width で、区切りはポインターと同じだけ動く
        const dragTo = async (dx: number, width: string) => {
          const before = await separatorAt(status)
          await dragSeparator(page, status, dx)
          await expect(status, `drag ${dx}`).not.toHaveAttribute("data-resizing")
          await expectAt(width, `drag ${dx}`)
          expect((await separatorAt(status)).x - before.x, `drag ${dx}`).toBe(dx)
        }
        return { status, expectAt, dragTo }
      }

      // ドラッグでは区切りがポインターと同じだけ動き、キーでは区切りがキーの向きに動く。同じ幅になったときの区切りの位置は、
      // ドラッグとキーで同じ（区切りの表の中の位置 = 初めの位置 − 広げた幅）。これを 2 つのテストに分けて確かめる。1 つのテストでは、
      // CI の遅い runner で 30 秒の制限時間を超えた（run 51713230618 の mobile で 30.6 秒）。
      // 1 つ目：マウスのドラッグ -16px と 16px、タッチのドラッグ 40px、-56px、16px。タッチのドラッグは、CDP でタッチを送れる Chromium の
      // 指の端末（mobile）で確かめる。マウスのドラッグ 40px と -40px は 2 つ目で確かめる。
      test("mouse and touch drags move a separator with the pointer, and the same width puts it at the same place", async ({ page, browserName, isMobile }) => {
        const { status, expectAt, dragTo } = await openSeparator(page)
        // dragTo(ポインターの移動（px）, 離した後の幅)
        await dragTo(-16, "144")
        await dragTo(16, "128")
        // タッチ（表をスクロールしていない位置で押す）。マウスの押下で決めた向きが残っているため、タッチの押下が
        // 向きを決めることは、下のテスト（タッチのドラッグが最初の押下）で確かめる
        if (browserName === "chromium" && isMobile) {
          const cdp = await page.context().newCDPSession(page)
          for (const [dx, width] of [
            [40, "88"],
            [-56, "144"],
            [16, "128"],
          ] as const) {
            const before = await separatorAt(status)
            await touchDragSeparator(cdp, status, dx)
            await expect(status, `touch ${dx}`).not.toHaveAttribute("data-resizing")
            await expectAt(width, `touch ${dx}`)
            expect((await separatorAt(status)).x - before.x, `touch ${dx}`).toBe(dx)
          }
        }
        // 押した区切りにフォーカスが残る
        await expect(status).toBeFocused()
      })

      // 2 つ目：マウスのドラッグ 40px と -40px と、その後の 10 個のキー。フォーカスは、ドラッグの押下で区切りに移ったものを使う。
      test("after a drag, the arrow keys move a separator in their direction, and the same width puts it at the same place", async ({ page }) => {
        const { status, expectAt, dragTo } = await openSeparator(page)
        await dragTo(40, "88")
        await dragTo(-40, "128")
        // 押した区切りにフォーカスが残る。[キー, 押した後の幅]。← で広げ（区切りは左へ）、→ で狭める（区切りは右へ）
        await expect(status).toBeFocused()
        for (const [key, width] of [
          ["ArrowLeft", "144"],
          ["ArrowRight", "128"],
          ["Shift+ArrowLeft", "192"],
          ["Shift+ArrowRight", "128"],
          ["ArrowRight", "112"],
          ["ArrowLeft", "128"],
          ["Shift+ArrowRight", "80"],
          ["Home", "80"],
          ["End", "640"],
          ["Enter", "128"],
        ] as const) {
          await page.keyboard.press(key)
          await expectAt(width, key)
        }
      })

      // タッチの押下（touchstart）でも向きを決める。マウスでもキーでも区切りを押していない表で、最初の押下を指のドラッグにする。
      // 右へ 40px で狭まり、左へ 40px で戻る。区切りは指と同じだけ動く。
      test("a touch drag as the first press moves a separator with the finger", async ({ page, browserName, isMobile }) => {
        test.skip(!isMobile || browserName !== "chromium", "タッチのドラッグは Chromium の CDP で送る（タッチの画面の project だけ）")
        const c = await openTable(page, "?dir=rtl")
        const status = c.getByRole("separator", { name: "契約状況の列幅" })
        await expect(status).toHaveAttribute("aria-valuenow", "128")
        const cdp = await page.context().newCDPSession(page)
        // [指の移動（px）, 離した後の幅]
        for (const [dx, width] of [
          [40, "88"],
          [-40, "128"],
        ] as const) {
          const before = await separatorAt(status)
          await touchDragSeparator(cdp, status, dx)
          await expect(status, `touch ${dx}`).toHaveAttribute("aria-valuenow", width)
          await expect(status, `touch ${dx}`).not.toHaveAttribute("data-resizing")
          const after = await separatorAt(status)
          expect(after.x - before.x, `touch ${dx}`).toBe(dx)
          expect(after.inTable - before.inTable, `touch ${dx}`).toBe(dx)
        }
      })

      // 向きは押すたびに読む。表の外側の要素の dir を変えても DataTable は描き直さないが、次のキーとドラッグから新しい向きに従う。
      test("a direction change at run time applies from the next key press and drag", async ({ page }) => {
        const c = await openTable(page, "")
        const status = c.getByRole("separator", { name: "契約状況の列幅" })
        const setDir = (dir: string | null) =>
          status.evaluate((el, dir) => {
            const host = el.closest("[data-slot=table-container]")!.parentElement!
            if (dir) host.setAttribute("dir", dir)
            else host.removeAttribute("dir")
            return getComputedStyle(el.closest("table")!).direction
          }, dir)
        await status.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
        // [向き, → を押した後の幅, 右へ 40px ドラッグした後の幅]。区切りはどちらも右へ動く
        for (const [dir, key, drag] of [
          ["ltr", "144", "184"],
          ["rtl", "168", "128"],
          ["ltr", "144", "184"],
        ] as const) {
          expect(await setDir(dir === "rtl" ? "rtl" : null)).toBe(dir)
          let before = await separatorAt(status)
          await page.keyboard.press("ArrowRight")
          await expect(status, `${dir}: ArrowRight`).toHaveAttribute("aria-valuenow", key)
          let after = await separatorAt(status)
          expect(after.inTable - before.inTable, `${dir}: ArrowRight`).toBe(16)
          before = after
          await dragSeparator(page, status, 40)
          await expect(status, `${dir}: drag`).toHaveAttribute("aria-valuenow", drag)
          after = await separatorAt(status)
          expect(after.x - before.x, `${dir}: drag`).toBe(40)
          await expect(status).toBeFocused()
        }
      })

      // 製品が useTable に columnResizeDirection を渡したときは、DataTable は向きを決めず、キーもドラッグもその値に従う。
      // デモの URL の resize-direction=ltr は、右から左に書く表に "ltr" を渡す（v0.1.1 までと同じ動き。→ と右へのドラッグで広げ、
      // 区切りは左に動く）。キーとドラッグが同じ向きに幅を変えることを確かめる。
      test("an explicit columnResizeDirection is used for both the keys and the drag", async ({ page }) => {
        const c = await openTable(page, "?dir=rtl&resize-direction=ltr")
        const status = c.getByRole("separator", { name: "契約状況の列幅" })
        expect(await status.evaluate((el) => getComputedStyle(el.closest("table")!).direction)).toBe("rtl")
        const start = await separatorAt(status)
        await status.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
        await page.keyboard.press("ArrowRight")
        await expect(status).toHaveAttribute("aria-valuenow", "144")
        expect((await separatorAt(status)).inTable).toBe(start.inTable - 16)
        await dragSeparator(page, status, 40)
        await expect(status).toHaveAttribute("aria-valuenow", "184")
        expect((await separatorAt(status)).inTable).toBe(start.inTable - 56)
      })

      // 製品が値 undefined の columnResizeDirection を渡したときも、DataTable は向きを決めない（決めた値を useTable が描画のたびに
      // undefined に戻すため）。undefined は TanStack Table の既定の "ltr" として扱い、キーもドラッグも → と右へのドラッグで広げる。
      // デモの URL の resize-direction=undefined は、{ columnResizeDirection: undefined } を useTable に渡す。
      test("an explicit undefined columnResizeDirection is used as ltr for both the keys and the drag", async ({ page }) => {
        const c = await openTable(page, "?dir=rtl&resize-direction=undefined")
        const status = c.getByRole("separator", { name: "契約状況の列幅" })
        expect(await status.evaluate((el) => getComputedStyle(el.closest("table")!).direction)).toBe("rtl")
        const start = await separatorAt(status)
        await status.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
        await page.keyboard.press("ArrowRight")
        await expect(status).toHaveAttribute("aria-valuenow", "144")
        expect((await separatorAt(status)).inTable).toBe(start.inTable - 16)
        await dragSeparator(page, status, 40)
        await expect(status).toHaveAttribute("aria-valuenow", "184")
        expect((await separatorAt(status)).inTable).toBe(start.inTable - 56)
      })
    })

    // 右端（inline-start）に固定した列は、固定した列の幅を変えても、表をスクロールしても、右端に並んだまま。固定した列の位置
    // （inset-inline-start、右から測る）と、表の外側の要素の scroll-padding-inline-start は、変えた幅に従う。
    test("pinned columns stay at the right edge, and their offsets follow a resize of a pinned column", async ({ page }) => {
      const c = await openTable(page, "?dir=rtl", { width: 393, height: 659 })
      const scroller = c.locator("[data-slot=table-container]").first()
      // 見出しのセルの [右端, 左端]。表の外側の要素の見えている範囲の右端から左へ測る（px）
      const edges = () =>
        scroller.evaluate((sc) => {
          const right = sc.getBoundingClientRect().left + sc.clientLeft + sc.clientWidth
          const cell = (el: Element) => {
            const r = el.getBoundingClientRect()
            return [Math.round(right - r.right), Math.round(right - r.left)]
          }
          const heads = sc.querySelectorAll("thead th")
          const row = sc.querySelector("tbody tr")!.querySelectorAll("td")
          return { select: cell(heads[0]), company: cell(heads[1]), status: cell(heads[2]), companyCell: cell(row[1]) }
        })
      expect(await edges()).toEqual({ select: [0, 48], company: [48, 216], status: [216, 344], companyCell: [48, 216] })
      const company = c.getByRole("separator", { name: "会社名の列幅" })
      await company.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
      // ← で会社名を 16px 広げる。区切り（会社名の左端）と、続く契約状況の列が左に動く
      await page.keyboard.press("ArrowLeft")
      await expect(company).toHaveAttribute("aria-valuenow", "184")
      await expect.poll(edges).toEqual({ select: [0, 48], company: [48, 232], status: [232, 360], companyCell: [48, 232] })
      const heads = c.locator("thead th")
      expect(await css(heads.nth(0), "right")).toBe("0px")
      expect(await css(heads.nth(1), "right")).toBe("48px")
      expect(await css(scroller, "scroll-padding-inline-start")).toBe("232px")
      // 表を左端までスクロールしても、固定した列は右端に並んだまま。固定しない列は右へ動き、固定した列の下に入る
      const scrolled = await scroller.evaluate((sc) => {
        sc.scrollLeft = -sc.scrollWidth
        return sc.scrollLeft
      })
      expect(scrolled).toBeLessThan(-200)
      await expect.poll(async () => (await edges()).status[1]).toBeLessThan(232)
      const after = await edges()
      expect({ select: after.select, company: after.company, companyCell: after.companyCell }).toEqual({ select: [0, 48], company: [48, 232], companyCell: [48, 232] })
    })

    // キーボードで操作する区切りは、右端（inline-start）に固定した列の下に隠れない。契約状況の区切りの左端が、固定した列の端から
    // 1 px 外に出る位置まで表をスクロールし（区切りのほとんどが固定した列の下）、会社名の区切りから Tab で移ると、表がスクロールして
    // 全体が出る。→ で 16px 狭めると区切りは右（固定した列の方）へ動き、表を描いた後に同じように動かす（keepRevealed）。
    test("keyboard focus and ArrowRight keep a separator out from under the start-pinned columns", async ({ page }) => {
      const c = await openTable(page, "?dir=rtl", { width: 393, height: 659 })
      const scroller = c.locator("[data-slot=table-container]").first()
      const prev = c.getByRole("separator", { name: "会社名の列幅" })
      const target = c.getByRole("separator", { name: "契約状況の列幅" })
      await prev.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
      expect(await placePastPinnedRtl(scroller, "契約状況の列幅", 1)).toBe(1)
      const scrollY = await page.evaluate(() => window.scrollY)
      await page.keyboard.press("Tab")
      await expect(target).toBeFocused()
      expect(await settledFocusClear(scroller), "after Tab").toMatchObject({ topmost: true, clearOfPinned: true, inside: true })
      await page.keyboard.press("ArrowRight")
      await expect(target).toHaveAttribute("aria-valuenow", "112")
      expect(await settledFocusClear(scroller), "ArrowRight").toMatchObject({ topmost: true, clearOfPinned: true, inside: true })
      expect(await page.evaluate(() => window.scrollY)).toBe(scrollY)
    })

    // 左端（inline-end）に固定した列（URL で操作の列 64px を固定）に向かって ← で広げても、区切りはその列の下に隠れない。
    // 担当者の区切りの左端を、左端に固定した列の端から 1 px 内側に置き、契約状況の区切りから Tab で移ってから ← を押す。
    test("ArrowLeft toward end-pinned columns keeps a separator out from under them", async ({ page }) => {
      const c = await openTable(page, "?dir=rtl&pin-end=actions", { width: 393, height: 659 })
      const scroller = c.locator("[data-slot=table-container]").first()
      expect(await scroller.evaluate((sc) => sc.querySelectorAll("thead th[data-pinned=end]").length)).toBe(1)
      const prev = c.getByRole("separator", { name: "契約状況の列幅" })
      const target = c.getByRole("separator", { name: "担当者の列幅" })
      await prev.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
      expect(await placeBeforeEndPinnedRtl(scroller, "担当者の列幅", 1)).toBe(1)
      const scrollY = await page.evaluate(() => window.scrollY)
      await page.keyboard.press("Tab")
      await expect(target).toBeFocused()
      expect(await settledFocusClear(scroller), "after Tab").toMatchObject({ topmost: true, clearOfPinned: true, inside: true })
      await page.keyboard.press("ArrowLeft")
      await expect(target).toHaveAttribute("aria-valuenow", "144")
      expect(await settledFocusClear(scroller), "ArrowLeft").toMatchObject({ topmost: true, clearOfPinned: true, inside: true })
      expect(await page.evaluate(() => window.scrollY)).toBe(scrollY)
    })
  })

  // 列の設定（DataTableColumnOptions）の固定と移動のボタンの名前は、列が画面で動く向きを示す。名前から向き（左か右）を読み、
  // 押して、列の見出しが動いた向きと、固定した列が並んだ端と比べる。右から左に書く表（?dir=rtl。表の外側の要素に dir="rtl"）では、
  // 固定した列は右端に並び、列の順の前への移動は画面の右への移動になる。?dir=rtl では Popover は左から右のままで、向きは列幅の
  // 区切りと同じく表の要素から読む。1280 × 800、device pixel ratio 1（right-to-left のテストと同じ）。
  test.describe("column settings in the text direction", () => {
    test.use({ deviceScaleFactor: 1 })

    const words = {
      ja: { count: `${fmt(customers.length)}件`, list: "列の設定", company: "会社名", status: "契約状況", owner: "担当者" },
      en: { count: `${customers.length.toLocaleString("en-US")} items`, list: "Column settings", company: "Company", status: "Contract status", owner: "Owner" },
    }
    const openColumnSettings = async (page: Page, locale: "ja" | "en", query: string) => {
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto(`/${locale === "en" ? "?locale=en" : ""}#/data-table${query}`)
      await page.getByRole("heading", { level: 1 }).waitFor()
      const c = client(page)
      await expect(count(c, "client")).toHaveText(words[locale].count)
      await c.getByTestId("client-columns").click()
      await openedOverlay(page.locator("[data-slot=popover-content]"))
      return { c, options: page.getByRole("list", { name: words[locale].list }) }
    }
    // 列（見出しの文字が label）の見出しのセルの中心の x と、表の見えている範囲の左端と右端からの距離（px）
    const at = (c: Locator, label: string) =>
      c.locator("[data-slot=table-container]").first().evaluate((sc, label) => {
        const left = sc.getBoundingClientRect().left + sc.clientLeft
        const right = left + sc.clientWidth
        const r = [...sc.querySelectorAll("thead th")].find((th) => th.textContent?.includes(label))!.getBoundingClientRect()
        return { x: r.left + r.width / 2, fromLeft: Math.round(r.left - left), fromRight: Math.round(right - r.right) }
      }, label)
    // ボタンの名前が示す画面の向き。名前に向きがなければ null（英語の「Pin Owner」）
    const sideOf = (name: string | null) => {
      const m = name?.match(/(左|右)(?:へ移動|端に固定)$|\b(left|right)$/)
      return !m ? null : m[1] === "左" || m[2] === "left" ? "left" : "right"
    }

    const checkLabels = async (page: Page, locale: "ja" | "en", query: string, expected: { start: "left" | "right"; names: string[] }) => {
      const { c, options } = await openColumnSettings(page, locale, query)
      const { company, status, owner } = words[locale]
      const scroller = c.locator("[data-slot=table-container]").first()
      expect(await scroller.evaluate((sc) => getComputedStyle(sc.querySelector("table")!).direction)).toBe(expected.start === "left" ? "ltr" : "rtl")
      expect(await options.evaluate((el) => getComputedStyle(el).direction), "the settings are left to right").toBe("ltr")
      // 先頭の固定しない列（契約状況）は、固定した列（会社名）の側へは動かせない。押せないボタンの名前は、会社名のある側
      const blocked = options.getByRole("listitem").filter({ hasText: status }).getByRole("button", { disabled: true })
      await expect(blocked).toHaveCount(1)
      const companySide = (await at(c, company)).x < (await at(c, status)).x ? "left" : "right"
      expect(sideOf(await blocked.getAttribute("aria-label")), `${await blocked.getAttribute("aria-label")}: the pinned columns are on the ${companySide}`).toBe(companySide)
      // 移動：ボタンが示す向きに、列の見出しが動く。矢印も同じ向き
      const buttons = options.getByRole("listitem").filter({ hasText: owner }).getByRole("button")
      await expect(buttons).toHaveCount(3)
      const names = await buttons.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")))
      for (const i of [1, 2]) {
        const name = (await buttons.nth(i).getAttribute("aria-label"))!
        const side = sideOf(name)
        const x = (await at(c, owner)).x
        await buttons.nth(i).click()
        await expect.poll(async () => Math.sign((await at(c, owner)).x - x), `${name}: the column moves to the ${side}`).toBe(side === "left" ? -1 : 1)
        await expect(buttons.nth(i).locator(`svg.lucide-arrow-${side}`), `${name}: the arrow points to the ${side}`).toHaveCount(1)
      }
      // 固定：列は、ボタンが示す端（英語の名前には向きがないため、表の inline-start の端）に、選択と会社名の列に続いて並ぶ。
      // 表を左右の端までスクロールしても、その端からの距離は変わらない
      const pinName = (await buttons.nth(0).getAttribute("aria-label"))!
      const pinSide = sideOf(pinName) ?? expected.start
      await buttons.nth(0).click()
      await expect(buttons.nth(0)).toHaveAttribute("aria-pressed", "true")
      const pinnedWidth = await scroller.evaluate((sc) => {
        const heads = sc.querySelectorAll("thead th")
        return Math.round(heads[0].getBoundingClientRect().width + heads[1].getBoundingClientRect().width)
      })
      expect(await scroller.evaluate((sc) => sc.scrollWidth - sc.clientWidth), "the table scrolls").toBeGreaterThan(100)
      for (const scrollLeft of [0, 1e6, -1e6]) {
        await scroller.evaluate((sc, v) => (sc.scrollLeft = v), scrollLeft)
        await expect.poll(async () => (await at(c, owner))[pinSide === "left" ? "fromLeft" : "fromRight"], `${pinName}: pinned at the ${pinSide} edge (scrollLeft ${scrollLeft})`).toBe(pinnedWidth)
      }
      await buttons.nth(0).click()
      await expect(buttons.nth(0)).toHaveAttribute("aria-pressed", "false")
      expect(names).toEqual(expected.names)
    }

    test("left to right: each pin and move label names the side the column goes to on screen", async ({ page }) => {
      await checkLabels(page, "ja", "", { start: "left", names: ["担当者を左端に固定", "担当者を左へ移動", "担当者を右へ移動"] })
    })

    test("right to left: each pin and move label names the side the column goes to on screen", async ({ page }) => {
      await checkLabels(page, "ja", "?dir=rtl", { start: "right", names: ["担当者を右端に固定", "担当者を右へ移動", "担当者を左へ移動"] })
    })

    test("left to right, English labels: each move label names the side the column goes to on screen", async ({ page }) => {
      await checkLabels(page, "en", "", { start: "left", names: ["Pin Owner", "Move Owner left", "Move Owner right"] })
    })

    test("right to left, English labels: each move label names the side the column goes to on screen", async ({ page }) => {
      await checkLabels(page, "en", "?dir=rtl", { start: "right", names: ["Pin Owner", "Move Owner right", "Move Owner left"] })
    })

    // 開いている間に文書の向き（html の dir 属性）を変えると、表を描き直さなくても、ボタンの名前と矢印が新しい向きになる
    // （DataTableColumnOptions は文書の中の dir 属性の変更を監視する）。この場合は Popover も右から左になる。
    test("a direction change while the settings are open renames the buttons, and the names still match the movement", async ({ page }) => {
      const { c, options } = await openColumnSettings(page, "ja", "")
      const buttons = options.getByRole("listitem").filter({ hasText: "担当者" }).getByRole("button")
      const names = () => buttons.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")))
      expect(await names()).toEqual(["担当者を左端に固定", "担当者を左へ移動", "担当者を右へ移動"])
      await page.evaluate(() => (document.documentElement.dir = "rtl"))
      await expect.poll(names).toEqual(["担当者を右端に固定", "担当者を右へ移動", "担当者を左へ移動"])
      expect(await options.evaluate((el) => getComputedStyle(el).direction)).toBe("rtl")
      await expect(buttons.nth(1).locator("svg.lucide-arrow-right")).toHaveCount(1)
      const x = (await at(c, "担当者")).x
      await buttons.nth(1).click()
      await expect.poll(async () => Math.sign((await at(c, "担当者")).x - x), "担当者を右へ移動: the column moves to the right").toBe(1)
      await page.evaluate(() => document.documentElement.removeAttribute("dir"))
      await expect.poll(names).toEqual(["担当者を左端に固定", "担当者を左へ移動", "担当者を右へ移動"])
      await expect(buttons.nth(1).locator("svg.lucide-arrow-left")).toHaveCount(1)
    })
  })

  // 上限のない列（製品が dataTableDefaults.defaultColumn を含めずに defaultColumn を渡し、列に maxSize がないとき）では、End は
  // 幅を変えず、表を広げない。End で最大の幅にするだけの版（57a52d62）では、幅が Number.MAX_SAFE_INTEGER px になり、表が
  // ブラウザーの扱える最大の幅（33,554,432px）になった。← → と Home は、上限がなくても同じように動く。
  test("End leaves the width unchanged on a column without maxSize", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await open(page, "data-table?max-size=none")
    const c = client(page)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
    await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await settledBox(header)
    const status = c.getByRole("separator", { name: "契約状況の列幅" })
    const statusHead = c.locator("thead th", { has: page.getByRole("separator", { name: "契約状況の列幅" }) })
    const table = c.locator("[data-slot=table-container] table").first()
    // 前提: 列の定義の minSize（80px、URL の defaultColumn）はあり、maxSize はない（TanStack Table の既定の上限なし）
    await expect(status).toHaveAttribute("aria-valuenow", "128")
    await expect(status).toHaveAttribute("aria-valuemin", "80")
    await expect(status).toHaveAttribute("aria-valuemax", String(Number.MAX_SAFE_INTEGER))
    const tableWidth = async () => Math.round((await box(table)).width)
    const widthBefore = await tableWidth()
    await status.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    const scrollY = await page.evaluate(() => window.scrollY)
    await page.keyboard.press("End")
    await expect.poll(tableWidth, "table width after End").toBe(widthBefore)
    await expect(status).toHaveAttribute("aria-valuenow", "128")
    expect(Math.round((await box(statusHead)).width)).toBe(128)
    await expect(status).toBeFocused()
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY)
    // [押すキー, 押した後の幅]
    for (const [key, width] of [
      ["Shift+ArrowRight", "192"],
      ["End", "192"],
      ["Home", "80"],
      ["End", "80"],
    ] as const) {
      await page.keyboard.press(key)
      await expect(status, key).toHaveAttribute("aria-valuenow", width)
      await expect.poll(async () => Math.round((await box(statusHead)).width), key).toBe(Number(width))
    }
    await expect(status).toBeFocused()
  })

  // 右端に固定した列の手前の区切りで Home と End を押しても、表は左端までスクロールせず、区切りは固定した列の下に隠れない。
  // 区切りは Home で最小（80px）、End で最大（640px）の幅にし、キーの既定の動作を止める。Home と End を扱わない版（22a803a8）では、
  // WebKit が表を左端（scrollLeft 0）までスクロールし、区切りが右端に固定した列の見出しの下に入った（PR #120 の 3 回目のレビューの
  // 行列で、左右に固定した表で 32 件、右端だけに固定した表で 16 件）。Chromium ではページが縦にスクロールした。
  for (const [layout, key] of [
    ["pin-end=actions", "Home"],
    ["pin-end=actions", "End"],
    ["pin-start=&pin-end=actions", "Home"],
    ["pin-start=&pin-end=actions", "End"],
  ] as const) {
    test(`Home and End on a separator next to end-pinned columns resize without scrolling the table: ${layout}, ${key}`, async ({ page }) => {
      await page.setViewportSize({ width: 393, height: 659 })
      await open(page, `data-table?${layout}`)
      const c = client(page)
      await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
      const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
      await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
      await settledBox(header)
      const scroller = c.locator("[data-slot=table-container]").first()
      expect(await scroller.evaluate((sc) => sc.querySelectorAll("thead th[data-pinned=end]").length)).toBe(1)
      const prev = c.getByRole("separator", { name: "会社名の列幅" })
      const target = c.getByRole("separator", { name: "契約状況の列幅" })
      // 契約状況の列幅の inline-end を右端に固定した列の端から 1 px 内側に置き、前の区切りから Tab で移る
      await prev.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
      expect(await placeBeforeEndPinned(scroller, "契約状況の列幅", 1)).toBe(1)
      const scrollY = await page.evaluate(() => window.scrollY)
      await page.keyboard.press("Tab")
      await expect(target).toBeFocused()
      expect(await settledFocus(scroller), "after Tab").toMatchObject({ topmost: true, pastPinned: true, insideEnd: true })
      await page.keyboard.press(key)
      await expect(target).toBeFocused()
      expect(await settledFocus(scroller), key).toMatchObject({ topmost: true, pastPinned: true, insideEnd: true })
      expect(await page.evaluate(() => window.scrollY)).toBe(scrollY)
      await expect(target).toHaveAttribute("aria-valuenow", key === "Home" ? "80" : "640")
    })
  }

  // 表を描かずに表の外側の要素の幅だけが変わっても（ウィンドウの幅の変更）、キーボードでフォーカスした区切りは右端に固定した列の
  // 下に隠れない。表を描いたときだけ比べる版（22a803a8）では、右端に固定した列の 1 px 手前に置いた担当者の列幅に Tab で移ってから
  // ウィンドウの幅を 8、20、40 px 狭めると、区切りが右端に固定した列の下に入った（4 つのブラウザー）。DataTable は、キーボードで
  // 操作している要素を記録している間、表の外側の要素の大きさを監視する（ResizeObserver）。ユーザーがスクロールしただけでは動かさない。
  test("a keyboard-focused separator stays out from under end-pinned columns when the viewport narrows", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await open(page, "data-table?pin-end=actions")
    const c = client(page)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
    await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await settledBox(header)
    const scroller = c.locator("[data-slot=table-container]").first()
    expect(await scroller.evaluate((sc) => sc.querySelectorAll("thead th[data-pinned=end]").length)).toBe(1)
    const prev = c.getByRole("separator", { name: "契約状況の列幅" })
    const target = c.getByRole("separator", { name: "担当者の列幅" })
    await prev.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    expect(await placeBeforeEndPinned(scroller, "担当者の列幅", 1)).toBe(1)
    await page.keyboard.press("Tab")
    await expect(target).toBeFocused()
    expect(await settledFocus(scroller), "after Tab").toMatchObject({ topmost: true, pastPinned: true, insideEnd: true })
    const width = await target.getAttribute("aria-valuenow")
    for (const narrower of [8, 20, 40]) {
      await page.setViewportSize({ width: 393 - narrower, height: 659 })
      await settledFocus(scroller)
      // 狭めると表の上の内容が高くなり、WebKit（スクロールのアンカーがない）では見出しがウィンドウの下に出る。ページだけを
      // 縦にスクロールして区切りを画面の中央に戻す（表の横のスクロールは変えない）
      await target.evaluate((el) => {
        const r = el.getBoundingClientRect()
        window.scrollBy({ top: (r.top + r.bottom) / 2 - window.innerHeight / 2, behavior: "instant" })
      })
      expect(await settledFocus(scroller), `${narrower} px narrower`).toMatchObject({ topmost: true, pastPinned: true, insideEnd: true })
    }
    await expect(target).toBeFocused()
    await expect(target).toHaveAttribute("aria-valuenow", width!)
    // ユーザーが表をスクロールして区切りを左端に固定した列の下に入れても、戻さない
    const scrolled = await scroller.evaluate((sc) => {
      sc.scrollLeft += 60
      return sc.scrollLeft
    })
    expect(await settledFocus(scroller), "after the scroll by the user").toMatchObject({ pastPinned: false, scrollLeft: scrolled })
  })

  // スクリプトでフォーカスした要素では、表を動かさない。製品は、表の横の位置を戻してから focus({ preventScroll: true }) で
  // フォーカスを戻すことがある（registry/patterns/list-detail.ts）。キーボードで操作した後のスクリプトのフォーカスは
  // :focus-visible になるため、:focus-visible で判断した版（b1930501）では、表が 124 から 112 に動いた。
  test("script focus with preventScroll on a control partly past the pinned columns does not scroll the table", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await open(page, "data-table")
    const c = client(page)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    const header = c.getByRole("checkbox", { name: "このページの行をすべて選択" })
    await header.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await settledBox(header)
    const scroller = c.locator("[data-slot=table-container]").first()
    // キーボードで固定した列の区切りに移る（その後のスクリプトのフォーカスが :focus-visible になる）
    const prev = c.getByRole("separator", { name: "会社名の列幅" })
    const target = c.getByRole("separator", { name: "契約状況の列幅" })
    await prev.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await page.keyboard.press("Shift")
    expect(await placePastPinned(scroller, "契約状況の列幅", 4)).toBe(4)
    const before = await scroller.evaluate((el) => el.scrollLeft)
    await target.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await expect(target).toBeFocused()
    expect(await target.evaluate((el) => el.matches(":focus-visible"))).toBe(true)
    await settledBox(target)
    expect(await scroller.evaluate((el) => el.scrollLeft)).toBe(before)
  })

  // 固定した列の中の要素をキーボードでフォーカスしても、表は横にスクロールしない。固定した列は表の scroll-padding の範囲に
  // あるため、セルの中の要素に scroll-margin がないと、ブラウザーが表を左へスクロールする（行を Tab で進むたびに表が左右に動く）。
  // WebKit は余白を含む範囲を表の見えている範囲の中央に置くため、セルの中央からずれた要素では、ずれの分だけ表が動く（pinClass）。
  // scrollLeft 200 から行の選択の Checkbox に Tab で移ると、scroll-margin のない版（8bf2dcb8）では 4 つのブラウザーで 0、
  // 余白が表の幅（100cqw）だけの版（cb84f6a4）では WebKit で 116 になった。
  test("keyboard focus on a pinned row control does not scroll the table", async ({ page, browserName }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await open(page, "data-table")
    const c = client(page)
    await expect(count(c, "client")).toHaveText(`${fmt(customers.length)}件`)
    const rows = bodyRows(c)
    await rows.nth(3).evaluate((el) => el.scrollIntoView({ block: "center" }))
    await settledBox(rows.nth(3))
    const scroller = c.locator("[data-slot=table-container]").first()
    // 3 行目の行の操作のボタン（最後の列）を、スクロールせずにフォーカスする。表を途中まで横にスクロールしてから、
    // Tab で 4 行目の選択の Checkbox（左端に固定した列の中央）に移る。どのブラウザーでも動かない
    await rows.nth(2).getByRole("button", { name: /の操作$/ }).evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await scroller.evaluate((el) => (el.scrollLeft = 200))
    const checkbox = rows.nth(3).getByRole("checkbox")
    await page.keyboard.press("Tab")
    await expect(checkbox).toBeFocused()
    await settledBox(checkbox)
    expect(await scroller.evaluate((el) => el.scrollLeft)).toBe(200)
    // 次に、4 行目の会社名のボタン（左端に固定した列、左寄せ）に移る。WebKit の Tab は会社名のボタンに止まらないため、
    // Option + Tab を使う。Chromium は動かない。WebKit は、ボタンの中心とセルの中心の差を超えて動かない
    const trigger = rows.nth(3).locator("[data-slot=data-table-row-trigger]")
    await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab")
    await expect(trigger).toBeFocused()
    await settledBox(trigger)
    expect(await trigger.evaluate((el) => getComputedStyle(el.closest("td")!).position)).toBe("sticky")
    const moved = Math.abs((await scroller.evaluate((el) => el.scrollLeft)) - 200)
    if (browserName === "webkit") {
      const offset = await trigger.evaluate((el) => {
        const b = el.getBoundingClientRect()
        const cell = el.closest("td")!.getBoundingClientRect()
        return Math.abs((b.left + b.right) / 2 - (cell.left + cell.right) / 2)
      })
      expect(moved).toBeLessThanOrEqual(Math.ceil(offset) + 1)
    } else {
      expect(moved).toBe(0)
    }
  })

  test("pagination: range, page size, next", async ({ page, isMobile }) => {
    await open(page, "data-table")
    const c = client(page)
    const range = c.locator("[data-slot=pagination-range]")
    await expect(range).toContainText(`1–50 / ${fmt(customers.length)}件`)
    await c.getByRole("button", { name: "次へ" }).click()
    await expect(range).toContainText(`51–100 / ${fmt(customers.length)}件`)
    await expect(bodyRows(c)).toHaveCount(50)
    // ページ番号の並びが収まらない領域では、番号の代わりに現在の位置（2 / 12）を示す
    if (await expectPaginationMode(c, isMobile)) {
      await expect(c.locator("[data-slot=pagination-compact-position]")).toContainText("12ページ中 2ページ目")
    } else {
      await expect(c.getByRole("button", { name: "2ページ目", exact: true })).toHaveAttribute("aria-current", "page")
    }
    // 表示件数を 100 件にすると、51 件目を含む 1 ページ目に移る
    await c.getByRole("combobox", { name: "表示件数" }).click()
    await page.getByRole("option", { name: "100件" }).click({ scroll: "none" })
    await expect(range).toContainText(`1–100 / ${fmt(customers.length)}件`)
    // 絞り込むと最初のページに戻る
    await c.getByRole("button", { name: "次へ" }).click()
    await chooseFilter(page, c, "client-status", "休止中")
    await expect(range).toContainText(`1–${Math.min(100, total({ status: "paused" }))} / ${fmt(total({ status: "paused" }))}件`)
  })

  test("mobile: low priority columns hidden, operable rows >= 48px, table scrolls inside", async ({ page, isMobile }) => {
    test.skip(!isMobile, "モバイルだけ")
    await open(page, "data-table")
    const c = client(page)
    const headers = await c.locator("[data-slot=data-table] thead th").allTextContents()
    expect(headers).not.toContain("電話番号")
    expect(headers).not.toContain("利用者数")
    for (const r of (await bodyRows(c).all()).slice(0, 5)) expect((await box(r)).height).toBeGreaterThanOrEqual(48)
    const scroller = c.locator("[data-slot=table-container]").first()
    expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    // 幅を固定した列でも、文字がセルからはみ出さない
    for (const cell of await bodyRows(c).locator("td:nth-child(2)").all())
      expect(await cell.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    // 隠した列の情報は詳細で確認できる
    await bodyRows(c).first().locator("[data-slot=data-table-row-trigger]").click()
    await expect(page.getByTestId("customer-detail")).toContainText("電話番号")
    await expect(page.getByTestId("customer-detail")).toContainText("利用者数")
  })
})

// ---------------------------------------------------------------- Data Table: server
const server = (page: Page) => page.getByTestId("server")
// 偽の時計を進めた後、React の描画（MessageChannel で予定する。偽の時計の対象ではない）を 2 回分待つ
const flush = async (page: Page) => {
  for (let i = 0; i < 2; i++)
    await page.evaluate(() => new Promise<void>((resolve) => {
      const channel = new MessageChannel()
      channel.port1.onmessage = () => resolve()
      channel.port2.postMessage(null)
    }))
}

test.describe("Data Table: server", { tag: "@webkit" }, () => {
  test("loading, then rows; stale responses do not overwrite", async ({ page }) => {
    // 旧検索（応答を遅くする）と、入力を続けた新検索（応答を早くする）。2つの件数が同じだと、旧検索の応答で上書きされても
    // 件数の表示が変わらず、下の後着の断言で検出できない。そのため、fixture から計算した件数が異なることを先に確かめる
    const older = "青"
    const newer = "青葉システムズ"
    expect(total({ search: newer })).not.toBe(total({ search: older }))
    // 初回の応答（模擬のサーバーの setTimeout、400〜799ms）を、読み込み中の行の表示を確かめるまで止める。
    // ページを開く前に止める（page.clock は context の初期化スクリプトで、新しい文書でも止めた状態にする）。
    const t0 = Date.now()
    await page.clock.install({ time: t0 })
    await page.clock.pauseAt(Date.now() + 1000)
    await open(page, "data-table")
    const s = server(page)
    await expect(s.locator("[data-slot=data-table-loading-row]").first()).toBeVisible()
    // ここから偽の時計は実時間で進む。止めていた初回の応答は、ここから遅延の時間の後に届く
    await page.clock.resume()
    await expect(count(s, "server")).toHaveText(`${fmt(customers.length)}件`)
    // 旧検索の応答を遅く、新検索の応答を早くする
    await page.evaluate((slow) => {
      window.__fdMockServer!.latency = (q) => (q.search === slow ? 1500 : 60)
      window.__fdMockServer!.requests.length = 0
    }, older)
    // 入力の間隔（製品の debounce は 300ms）と、旧検索の応答の期限は、偽の時計で決める。旧検索の要求を送ったことを、次の入力の前に確かめる
    // （遅い環境では、実時間の 450ms の間に debounce が発火せず、旧検索を送らないまま次の入力を処理していた）。
    // 止める時刻は、ページの Date.now() から求めない（読んでから pauseAt の処理までの間も時計が実時間で進み、止める時刻を過ぎると
    // Cannot fast-forward to the past で失敗する）。入れた時刻 t0 から test の期限（30 秒）より後の固定の時刻で止める
    await page.clock.pauseAt(t0 + 60_000)
    const sentSearches = () => page.evaluate(() => window.__fdMockServer!.requests.map((q) => q.search))
    const lastSearch = async () => (await sentSearches()).slice(-1)[0]
    const search = s.getByRole("searchbox", { name: "会社名で検索" })
    await search.fill(older)
    await flush(page)
    await page.clock.runFor(450)
    await expect.poll(sentSearches).toContain(older)
    await search.fill(newer)
    await flush(page)
    // 新検索の debounce（300ms）の後に要求を送り、その応答（60ms）を返す
    await page.clock.runFor(300)
    await expect.poll(lastSearch).toBe(newer)
    await page.clock.runFor(60)
    await expect(count(s, "server")).toHaveText(`${fmt(total({ search: newer }))}件`)
    // 旧検索の要求の応答の期限（要求から 1500ms）を過ぎるまで進める
    await page.clock.runFor(1600)
    await flush(page)
    // 遅れて届いた旧検索の応答で上書きされない
    await expect(count(s, "server")).toHaveText(`${fmt(total({ search: newer }))}件`)
    const searches = await page.evaluate(() => window.__fdMockServer!.requests.map((q) => q.search))
    expect(searches).toContain(older)
    expect(searches[searches.length - 1]).toBe(newer)
  })

  test("search is debounced", async ({ page }) => {
    const t0 = Date.now()
    await page.clock.install({ time: t0 })
    await open(page, "data-table")
    const s = server(page)
    await expect(count(s, "server")).toHaveText(`${fmt(customers.length)}件`)
    // 入力の間隔は実時間ではなく、製品の 300ms より短い偽時計の時間で決める。
    // 止める時刻は、ページの Date.now() から求めない（読んでから pauseAt の処理までの間も時計が実時間で進み、止める時刻を過ぎると
    // Cannot fast-forward to the past で失敗する）。入れた時刻 t0 から test の期限（30 秒）より後の固定の時刻で止める
    await page.clock.pauseAt(t0 + 60_000)
    await page.evaluate(() => {
      window.__fdMockServer!.latency = () => 30
      window.__fdMockServer!.requests.length = 0
    })
    const search = s.getByRole("searchbox", { name: "会社名で検索" })
    const searches = () => page.evaluate(() => window.__fdMockServer!.requests.map((q) => q.search).filter((q) => q.length > 0))
    const flush = async () => {
      for (let i = 0; i < 2; i++)
        await page.evaluate(() => new Promise<void>((resolve) => {
          const channel = new MessageChannel()
          channel.port1.onmessage = () => resolve()
          channel.port2.postMessage(null)
        }))
    }
    for (const [index, letter] of [..."Lumen"].entries()) {
      const prefix = "Lumen".slice(0, index + 1)
      await search.pressSequentially(letter)
      await expect(search).toHaveValue(prefix)
      await flush()
      expect(await searches()).toHaveLength(0)
      if (prefix !== "Lumen") {
        await page.clock.runFor(100)
        await flush()
        expect(await searches()).toHaveLength(0)
      }
    }
    // 最終入力から 299ms までは送らず、300ms で最終検索だけを送る。
    await page.clock.runFor(299)
    await flush()
    expect(await searches()).toHaveLength(0)
    await page.clock.runFor(1)
    await flush()
    await expect.poll(searches).toEqual(["Lumen"])
    await page.clock.runFor(30)
    await flush()
    await expect(count(s, "server")).toHaveText(`${fmt(total({ search: "Lumen" }))}件`)
    expect(await searches()).toEqual(["Lumen"])
  })

  test("error is not shown as zero; retry; refreshing keeps rows", async ({ page }) => {
    await open(page, "data-table")
    const s = server(page)
    await expect(count(s, "server")).toHaveText(`${fmt(customers.length)}件`)
    await page.evaluate(() => (window.__fdMockServer!.latency = () => 60))
    await s.getByTestId("server-fail").click()
    await expect(s.getByRole("alert")).toContainText("顧客の一覧を取得できませんでした")
    await expect(count(s, "server")).toHaveText("件数を取得できませんでした")
    await expect(s.locator("[data-slot=data-table-message][data-kind=no-results], [data-slot=data-table-message][data-kind=empty]")).toHaveCount(0)
    await s.getByRole("button", { name: "再試行" }).click()
    await expect(count(s, "server")).toHaveText(`${fmt(customers.length)}件`)
    // 再取得中は表示中のデータを残す
    await page.evaluate(() => (window.__fdMockServer!.latency = () => 1200))
    await s.getByTestId("server-reload").click()
    await expect(s.locator("[data-slot=data-table-refreshing]")).toBeVisible()
    await expect(bodyRows(s)).toHaveCount(50)
    await expect(s.locator("[data-slot=data-table]")).toHaveAttribute("aria-busy", "true")
    await expect(s.locator("[data-slot=data-table-refreshing]")).toHaveCount(0, { timeout: 3000 })
  })

  test("server sort and page; all-matching selection does not select unloaded rows", async ({ page }) => {
    await open(page, "data-table")
    const s = server(page)
    await expect(count(s, "server")).toHaveText(`${fmt(customers.length)}件`)
    await page.evaluate(() => (window.__fdMockServer!.latency = () => 40))
    await s.locator("th", { hasText: "月額" }).getByRole("button").click()
    await expect(s.locator("th", { hasText: "月額" })).toHaveAttribute("aria-sort", "descending")
    await expect(s.locator("[data-slot=data-table-refreshing]")).toHaveCount(0)
    const expected = queryCustomers({ ...baseQuery, sort: { id: "monthlyFee", desc: true } }).rows[0].company
    await expect(bodyRows(s).first().locator("td").nth(1)).toHaveText(expected)
    await s.getByRole("button", { name: "次へ" }).click()
    await expect(s.locator("[data-slot=pagination-range]")).toContainText(`51–100 / ${fmt(customers.length)}件`)
    // 再取得中は前のページの行が残るため、取得の完了を待ってから選ぶ
    await expect(s.locator("[data-slot=data-table-refreshing]")).toHaveCount(0)
    await expect(bodyRows(s).first().locator("td").nth(1)).toHaveText(
      queryCustomers({ ...baseQuery, sort: { id: "monthlyFee", desc: true }, pageIndex: 1 }).rows[0].company
    )
    // ページ内の全選択は表示中の 50 件だけ
    await s.getByRole("checkbox", { name: "このページの行をすべて選択" }).click()
    await expect(s.getByText("50件を選択中")).toBeVisible()
    await s.getByRole("button", { name: `検索条件に一致する ${fmt(customers.length)}件をすべて選択` }).click()
    await expect(s.getByText(`検索条件に一致する ${fmt(customers.length)}件をすべて選択中`)).toBeVisible()
    // 条件を変えると、「全データを選択中」は解除される
    await chooseFilter(page, s, "server-status", "試用中")
    await expect(s.getByText(/すべて選択中/)).toHaveCount(0)
  })
})

test.describe("Data Table: states", { tag: "@webkit" }, () => {
  test("each state has its own message and next action", async ({ page }) => {
    await open(page, "data-table")
    await expect(page.getByTestId("state-loading").locator("[data-slot=data-table-loading-row]")).toHaveCount(3)
    await expect(page.getByTestId("state-loading").locator("[data-slot=data-table]")).toHaveAttribute("aria-busy", "true")
    await expect(page.getByTestId("state-empty")).toContainText("顧客はまだ登録されていません")
    await expect(page.getByTestId("state-empty").getByRole("button", { name: "顧客を登録する" })).toBeVisible()
    await expect(page.getByTestId("state-no-results").getByRole("button", { name: "条件をすべて解除" })).toBeVisible()
    await expect(page.getByTestId("state-error").getByRole("alert")).toContainText("取得できませんでした")
    await expect(page.getByTestId("state-error").getByRole("button", { name: "再試行" })).toBeVisible()
    await expect(page.getByTestId("state-refreshing").locator("tbody tr[data-row-id]")).toHaveCount(3)
    await expect(page.getByTestId("state-refreshing").getByText("更新中").first()).toBeVisible()
    // 状態の表示は Advanced の Empty。取得失敗だけを role="alert" で知らせる
    for (const [id, status] of [["empty", "empty"], ["no-results", "no-results"], ["error", "error"]] as const) {
      const empty = page.getByTestId(`state-${id}`).locator("[data-slot=empty]")
      await expect(empty).toHaveAttribute("data-status", status)
      if (status === "error") await expect(empty).toHaveAttribute("role", "alert")
      else expect(await empty.getAttribute("role")).toBeNull()
      // 表を横にスクロールしても、表示中の幅の中央に置く
      const table = page.getByTestId(`state-${id}`).locator("[data-slot=table-container]")
      const [eb, tb] = [await box(empty), await box(table)]
      expect(Math.abs(eb.x + eb.width / 2 - (tb.x + tb.width / 2))).toBeLessThan(2)
    }
    // 取得失敗と再取得中は、0 件の表示にしない
    await expect(page.getByTestId("state-error").locator("[data-slot=data-table-message][data-kind=error]")).toHaveCount(1)
    await expect(page.getByTestId("state-error").locator("[data-kind=empty], [data-kind=no-results]")).toHaveCount(0)
    await expect(page.getByTestId("state-refreshing").locator("[data-slot=data-table-message]")).toHaveCount(0)
    // 初回の読み込みと再取得中は、選択の操作を受け付けない（表の locked）
    await expect(page.getByTestId("state-refreshing").locator("[data-slot=data-table]")).toHaveAttribute("aria-busy", "true")
  })
})

// ---------------------------------------------------------------- Data Table: selection and density
test.describe("Data Table: row action button", { tag: "@webkit" }, () => {
  // 行の操作の列（64px）は、セルの左右の余白を除くと 32px。ボタンは余白に重ねて、マウスでは 40px、指では 48px を保つ
  // （Button に max-w-full を付けると、どちらも幅 32px になる）
  test("the icon button keeps its size in the 64px column: 40px with a mouse, 48px with touch", async ({ page, isMobile }) => {
    await open(page, "data-table")
    const button = page.locator("[data-slot=data-table] tbody tr").first().getByRole("button", { name: /の操作$/ })
    await button.scrollIntoViewIfNeeded()
    const sizes = await button.evaluate((e) => {
      const [box, cell] = [e.getBoundingClientRect(), e.closest("td")!.getBoundingClientRect()]
      return { width: box.width, height: box.height, column: cell.width, inside: box.left >= cell.left && box.right <= cell.right }
    })
    const size = isMobile ? 48 : 40
    expect(sizes).toEqual({ width: size, height: size, column: 64, inside: true })
  })
})

test.describe("Data Table: checkbox hit areas by density", { tag: "@webkit" }, () => {
  for (const [density, min] of [
    ["compact", 36],
    ["default", 48],
    ["comfortable", 64],
  ] as const) {
    test(`${density}: cell-wide target, no overlap, header, indeterminate, disabled, row click`, async ({ page, isMobile }) => {
      await open(page, "data-table")
      // 上にある「サーバー側の処理を模擬」の表は、0.4〜0.8 秒後に初回の取得を終え、読み込み中の行（ページサイズの 50 行）が取得した行に変わる。
      // 押している間にその表の高さが変わると、スクロールの位置の補正が起き、WebKit は mouseup と click を <html> へ送る。
      // ページの初回の読み込みが終わってから操作する
      const server = page.getByTestId("server").locator("[data-slot=data-table]")
      await expect(server.locator("[data-slot=data-table-loading-row]")).toHaveCount(0)
      await expect(server).not.toHaveAttribute("aria-busy", "true")
      const t = page.getByTestId(`density-${density}`)
      await t.scrollIntoViewIfNeeded()
      // スクロールが終わり、位置が定まってから座標を測る
      await settledBox(t)
      const rows = bodyRows(t)
      const state = page.getByTestId(`density-${density}-state`)
      // 行の最小の高さ。指で操作する端末では、選択できる行を 48px 以上にする
      const h0 = (await box(rows.first())).height
      expect(Math.round(h0)).toBe(isMobile ? Math.max(min, 48) : min)
      const header = t.getByRole("checkbox", { name: "このページの行をすべて選択" })
      if (isMobile) expect((await box(header.locator("xpath=.."))).height).toBeGreaterThanOrEqual(48)
      const cell = rows.nth(1).locator("td").first()
      const b = await box(cell)
      const press = (target: Locator, x: number, y: number) => (isMobile ? target.tap({ position: { x, y } }) : target.click({ position: { x, y } }))
      // セルの四隅を押しても、その行だけが切り替わる（隣の行と重ならない）
      await press(cell, 2, 2)
      await expect(rows.nth(1)).toHaveAttribute("data-state", "selected")
      await expect(t.locator("tr[data-state=selected]")).toHaveCount(1)
      await expect(header).toHaveAttribute("aria-checked", "mixed")
      await press(cell, b.width - 2, b.height - 2)
      await expect(t.locator("tr[data-state=selected]")).toHaveCount(0)
      await press(rows.nth(2).locator("td").first(), 2, 2)
      await expect(rows.nth(2)).toHaveAttribute("data-state", "selected")
      await expect(rows.nth(1)).not.toHaveAttribute("data-state", "selected")
      await expect(state).toContainText("詳細：なし")
      // 隣の列（会社名のセル）を押すと、選択ではなく詳細を開く。
      // マウスでは境界のすぐ右（3px）で確かめる。タッチでは、ブラウザが押した位置を近くの操作要素へ補正するため、セルの中央で確かめる
      const company = (await rows.nth(1).locator("td").nth(1).textContent())!.trim()
      const companyCell = rows.nth(1).locator("td").nth(1)
      const cb = await box(companyCell)
      await press(companyCell, isMobile ? cb.width - 8 : 3, isMobile ? cb.height / 2 : 3)
      await expect(state).toContainText(`詳細：${company}`)
      await expect(t.locator("tr[data-state=selected]")).toHaveCount(1)
      // 選択できない行（4 行目）：押しても切り替わらず、詳細も開かない
      const disabled = rows.nth(3)
      await expect(disabled.getByRole("checkbox")).toBeDisabled()
      await press(disabled.locator("td").first(), b.width / 2, 4)
      await expect(disabled).not.toHaveAttribute("data-state", "selected")
      await expect(state).toContainText(`詳細：${company}`)
      // ヘッダーの全選択：選択できる行だけを選び、すべて選ぶと checked
      await header.click()
      await expect(t.locator("tr[data-state=selected]")).toHaveCount(5)
      await expect(header).toHaveAttribute("aria-checked", "true")
      await header.click()
      await expect(t.locator("tr[data-state=selected]")).toHaveCount(0)
      // 固定した列：横にスクロールしても、押したセルの行が切り替わる
      await t.locator("[data-slot=table-container]").evaluate((el) => (el.scrollLeft = 200))
      await settledBox(rows.nth(4).locator("td").first())
      await press(rows.nth(4).locator("td").first(), 2, b.height / 2)
      await expect(rows.nth(4)).toHaveAttribute("data-state", "selected")
      await expect(t.locator("tr[data-state=selected]")).toHaveCount(1)
    })
  }
})

// ---------------------------------------------------------------- Data Table: server refreshing locks
test.describe("Data Table: server refreshing locks the actions", { tag: "@webkit" }, () => {
  const ready = async (s: Locator) => expect(s.locator("[data-slot=data-table-refreshing]")).toHaveCount(0, { timeout: 5000 })
  // 再取得中に受け付けない操作の 3 つの断言。断言を並行に実行できるよう、開始した断言（Promise）の配列を返す。
  // 使うのは、偽の時計を止めている間（模擬のサーバーの応答が進まず、表示が変わらない間）だけ。その間は、断言の順序で結果が変わらない
  const lockChecks = (s: Locator, locked: boolean) => {
    const check = (l: Locator) => (locked ? expect(l).toBeDisabled() : expect(l).toBeEnabled())
    return [
      check(s.getByRole("checkbox", { name: "このページの行をすべて選択" })),
      check(bodyRows(s).first().getByRole("checkbox")),
      check(bodyRows(s).first().getByRole("button", { name: /の操作$/ })),
    ]
  }
  // 閲覧は残す：会社名のボタンで詳細を開ける。再取得の前から成り立つため、再取得中の確認では、操作を受け付けないことを確かめた後に行う
  const browsable = (s: Locator) => expect(bodyRows(s).first().locator("[data-slot=data-table-row-trigger]")).toBeEnabled()

  // ページの移動、並べ替え、絞り込みと検索の 3 つの区間は、3 つのテストで確かめる（1 つのテストでは、操作の合計が遅い環境で 30 秒の期限を
  // 超え、速い環境でも 25〜27 秒だった）。どのテストも、偽の時計を入れてから一覧を開き、最初のページの 2 行を選んで始める（openWithTwoSelected）。
  // 並べ替えのテストと、絞り込みと検索のテストは、分ける前のテストでその区間を始めたときの状態（2 ページ目の表示、「月額」の昇順）を、
  // 応答（50ms）を実時間で待つ操作で作ってから始める。
  // 各区間では、模擬のサーバーの応答（setTimeout）を返す時刻を偽の時計で決める。
  // 時計はページを開く前に入れる（止めるまでは実時間で進むため、読み込みと行の選択の区間は実時間のまま）
  // 止める時刻は、ページの Date.now() から求めない（読んでから pauseAt の処理までの間も時計が実時間で進み、止める時刻を過ぎると
  // Cannot fast-forward to the past で失敗する）。入れた時刻 t0 から test の期限（30 秒）より後の固定の時刻で止める。
  // ページの移動は t0 + 60 秒、並べ替えは t0 + 120 秒、絞り込みは t0 + 180 秒（分ける前のテストと同じ時刻）。各区間で runFor で進める時間
  // （1.2 秒、1.75 秒）と、resume の後に実時間で進む時間（test の期限以下）を足しても、次の時刻に届かない。止めるときに、その時刻までに
  // 予定されたタイマーは実行される
  async function openWithTwoSelected(page: Page) {
    const t0 = Date.now()
    await page.clock.install({ time: t0 })
    await open(page, "data-table")
    const s = server(page)
    await expect(count(s, "server")).toHaveText(`${fmt(customers.length)}件`)
    await page.evaluate(() => (window.__fdMockServer!.latency = () => 50))
    await bodyRows(s).nth(0).getByRole("checkbox").click()
    await bodyRows(s).nth(1).getByRole("checkbox").click()
    const bar = s.getByRole("region", { name: "選択した行の操作" })
    await expect(bar).toContainText("2件を選択中")
    return { t0, s, bar }
  }

  test("page change: the actions on the shown rows are locked until the response; selection kept by id", async ({ page }) => {
    const { t0, s, bar } = await openWithTwoSelected(page)
    // ページの移動：再取得の間は、表示中の古い行に対する操作を受け付けない
    // 再取得の応答（1200ms）も、再取得中の断言を終えてから偽の時計で進める
    // （遅い環境では、「次へ」の押下から「削除」の断言の開始までが 1200ms を超え、応答が先に表示されて操作が有効に戻っていた）。
    await page.evaluate(() => (window.__fdMockServer!.latency = () => 1200))
    const sentBeforeNext = await page.evaluate(() => window.__fdMockServer!.requests.length)
    await page.clock.pauseAt(t0 + 60_000)
    await s.getByRole("button", { name: "次へ" }).click()
    await expect
      .poll(() => page.evaluate((from) => window.__fdMockServer!.requests.slice(from).map((q) => q.pageIndex), sentBeforeNext))
      .toEqual([1])
    // 時計を止めている間の断言は、互いに独立しているため並行に実行する（各断言の条件と期限は変えない）。
    // 再取得の前から成り立つ断言（閲覧、選択の解除）は、再取得中の状態を確かめた後に行う
    const lockedWhileRefreshing = async () => {
      await expect(s.locator("[data-slot=data-table-refreshing]")).toBeVisible()
      await Promise.all([
        ...lockChecks(s, true),
        expect(bar.getByRole("button", { name: "削除" })).toBeDisabled(),
        expect(bar).toContainText("更新が終わるまで操作できません"),
      ])
      await Promise.all([
        browsable(s),
        // 選択の解除は、表示中の行に依存しないため押せる
        expect(bar.getByRole("button", { name: "選択を解除" })).toBeEnabled(),
      ])
    }
    await lockedWhileRefreshing()
    // 応答の時刻の 1ms 前でも、操作を受け付けない
    await page.clock.runFor(1199)
    await flush(page)
    await lockedWhileRefreshing()
    // 再取得の応答（1200ms）を返す
    await page.clock.runFor(1)
    await ready(s)
    await Promise.all([
      ...lockChecks(s, false),
      browsable(s),
      expect(bar.getByRole("button", { name: "削除" })).toBeEnabled(),
      // 選択済みの ID は残る（表示していないページの 2 件）
      expect(bar).toContainText("2件を選択中（表示していない 2件を含む）"),
    ])
  })

  test("sort changes: reversed responses; the response for the latest sort unlocks the actions and is not overwritten", async ({ page }) => {
    const { t0, s, bar } = await openWithTwoSelected(page)
    // 開始の状態：ページの移動の後（2 ページ目を表示し、1 ページ目で選んだ 2 行を選んだまま）
    const sentBeforeNext = await page.evaluate(() => window.__fdMockServer!.requests.length)
    await s.getByRole("button", { name: "次へ" }).click()
    await expect
      .poll(() => page.evaluate((from) => window.__fdMockServer!.requests.slice(from).map((q) => q.pageIndex), sentBeforeNext))
      .toEqual([1])
    await ready(s)
    await expect(bar).toContainText("2件を選択中（表示していない 2件を含む）")
    // 並べ替え：応答の順序が逆転しても、最新の条件の応答で操作を戻す
    // 1 回目の要求（降順）を 1.5 秒、2 回目（昇順）を 0.2 秒で返す。
    // 時計を止め、応答を返す時刻をここで決める。実時間の 200ms の間に 3 つの断言を終える前提にしない
    // （遅い環境では、2 回目の応答が 3 つ目の断言より先に表示され、操作が有効に戻っていた）。
    await page.clock.pauseAt(t0 + 120_000)
    const sent = await page.evaluate(() => window.__fdMockServer!.requests.length)
    const sorts = () => page.evaluate((from) => window.__fdMockServer!.requests.slice(from).map((q) => q.sort), sent)
    const desc = { id: "monthlyFee", desc: true }
    const asc = { id: "monthlyFee", desc: false }
    await page.evaluate(() => {
      let i = 0
      window.__fdMockServer!.latency = () => (i++ === 0 ? 1500 : 200)
    })
    await s.locator("th", { hasText: "月額" }).getByRole("button").click()
    await expect.poll(sorts).toEqual([desc])
    await page.clock.runFor(50)
    await s.locator("th", { hasText: "月額" }).getByRole("button").click()
    await expect.poll(sorts).toEqual([desc, asc])
    // 2 回目の応答を返す前：表示は「次へ」の後の行のまま、再取得中の操作を受け付けない
    const pageTwoFirst = queryCustomers({ ...baseQuery, pageIndex: 1 }).rows[0].company
    await Promise.all([expect(bodyRows(s).first().locator("td").nth(1)).toHaveText(pageTwoFirst), ...lockChecks(s, true)])
    await browsable(s)
    // 2 回目の応答（200ms）を返す
    await page.clock.runFor(200)
    await ready(s)
    const ascFirst = queryCustomers({ ...baseQuery, sort: { id: "monthlyFee", desc: false } }).rows[0].company
    await Promise.all([
      expect(s.locator("th", { hasText: "月額" })).toHaveAttribute("aria-sort", "ascending"),
      ...lockChecks(s, false),
      browsable(s),
      expect(bodyRows(s).first().locator("td").nth(1)).toHaveText(ascFirst),
    ])
    // 1 回目の要求の応答の期限（1 回目の押下から 1500ms）を過ぎるまで進める
    await page.clock.runFor(1500)
    await flush(page)
    // 遅れて届いた降順の応答で上書きしない
    await Promise.all([expect(bodyRows(s).first().locator("td").nth(1)).toHaveText(ascFirst), ...lockChecks(s, false), browsable(s)])
  })

  test("filter and search changes: the actions on the shown rows are locked until the response; selection kept by id", async ({ page }) => {
    const { t0, s, bar } = await openWithTwoSelected(page)
    // 開始の状態：並べ替えの後（「月額」の昇順の 1 ページ目、最初に選んだ 2 行を選んだまま）
    const sentBeforeSort = await page.evaluate(() => window.__fdMockServer!.requests.length)
    const sorts = () => page.evaluate((from) => window.__fdMockServer!.requests.slice(from).map((q) => q.sort), sentBeforeSort)
    await s.locator("th", { hasText: "月額" }).getByRole("button").click()
    await expect.poll(sorts).toEqual([{ id: "monthlyFee", desc: true }])
    await ready(s)
    await s.locator("th", { hasText: "月額" }).getByRole("button").click()
    await expect.poll(sorts).toEqual([{ id: "monthlyFee", desc: true }, { id: "monthlyFee", desc: false }])
    await expect(s.locator("th", { hasText: "月額" })).toHaveAttribute("aria-sort", "ascending")
    const ascFirst = queryCustomers({ ...baseQuery, sort: { id: "monthlyFee", desc: false } }).rows[0].company
    await expect(bodyRows(s).first().locator("td").nth(1)).toHaveText(ascFirst)
    await ready(s)
    // 絞り込みと検索：条件が変わっても、選択済みの ID は残る
    // 絞り込みの応答（400ms）と検索の応答（400ms）も、再取得中の断言を終えてから偽の時計で進める
    // （遅い環境では、絞り込みの応答が 2 つ目や 3 つ目の断言より先に表示され、操作が有効に戻っていた）。
    // 検索の debounce（300ms）は、再取得中の断言の前に偽の時計で進める。
    await page.evaluate(() => (window.__fdMockServer!.latency = () => 400))
    const lastQuery = () =>
      page.evaluate(() => {
        const q = window.__fdMockServer!.requests[window.__fdMockServer!.requests.length - 1]
        return { status: q.status, search: q.search }
      })
    // chooseFilter と同じ操作を、Select を開いた後、選ぶ前に時計を止めて行う（止める時刻までに予定された timer は実行される）
    await s.getByTestId("server-status").click()
    const active = page.getByRole("option", { name: "契約中", exact: true })
    await expect(active).toBeVisible()
    await page.clock.pauseAt(t0 + 180_000)
    await active.click({ scroll: "none" })
    await expect.poll(lastQuery).toEqual({ status: "active", search: "" })
    // 絞り込みの応答を返す前：表示は並べ替えの後の行のまま、再取得中の操作を受け付けない
    await Promise.all([expect(bodyRows(s).first().locator("td").nth(1)).toHaveText(ascFirst), ...lockChecks(s, true)])
    await browsable(s)
    // 絞り込みの応答（400ms）を返す
    await page.clock.runFor(400)
    await ready(s)
    await s.getByRole("searchbox", { name: "会社名で検索" }).fill("株式会社")
    // debounce（300ms）を進め、新しい検索語の要求が送られたことを確かめてから、再取得中の断言を行う。
    // debounce の前の再取得（入力でページの指定を作り直すため、旧の検索語で送る）が起きることは、合格の条件にしない
    await flush(page)
    await page.clock.runFor(300)
    await expect.poll(lastQuery).toEqual({ status: "active", search: "株式会社" })
    // 検索の応答を返す前：表示は絞り込みの結果のまま、再取得中の操作を受け付けない
    await expect(s.locator("[data-slot=data-table-refreshing]")).toBeVisible({ timeout: 2000 })
    await Promise.all([expect(s.locator("[data-slot=pagination-range]")).toContainText(`/ ${fmt(total({ status: "active" }))}件`), ...lockChecks(s, true)])
    await browsable(s)
    // 検索の応答（400ms）を返す
    await page.clock.runFor(400)
    await ready(s)
    await Promise.all([...lockChecks(s, false), browsable(s), expect(bar).toContainText("2件を選択中"), expect(count(s, "server")).toHaveCount(0)])
  })

  test("failure keeps the selection; select-all-matching is not offered while refreshing", async ({ page }) => {
    // 再取得の区間では、模擬のサーバーの応答（setTimeout、1000ms）を返す時刻を偽の時計で決める。
    // 遅い環境では、「最新の情報に更新」の押下から 2 つ目の無効の断言の最初の評価までが 1000ms を超え、応答が先に表示されて
    // 操作が有効に戻っていた（run 48390005816 の webkit）。
    // 時計はページを開く前に入れる（止めるまでは実時間で進むため、読み込みと全選択の区間は実時間のまま）。
    // 止める時刻は、ページの Date.now() から求めない。入れた時刻 t0 から test の期限（30 秒）より後の固定の時刻（t0 + 60 秒）で止める
    // （止めるときに、その時刻までに予定されたタイマーは実行される）
    const t0 = Date.now()
    await page.clock.install({ time: t0 })
    await open(page, "data-table")
    const s = server(page)
    await expect(count(s, "server")).toHaveText(`${fmt(customers.length)}件`)
    await page.evaluate(() => (window.__fdMockServer!.latency = () => 50))
    await s.getByRole("checkbox", { name: "このページの行をすべて選択" }).click()
    const bar = s.getByRole("region", { name: "選択した行の操作" })
    const selectAll = bar.getByRole("button", { name: `検索条件に一致する ${fmt(customers.length)}件をすべて選択` })
    await expect(selectAll).toBeEnabled()
    // 再取得中：全データの選択と一括操作を無効にする
    // 再取得の応答（1000ms）は、再取得中の断言を終えてから偽の時計で進める
    await page.evaluate(() => (window.__fdMockServer!.latency = () => 1000))
    await page.clock.pauseAt(t0 + 60_000)
    await s.getByTestId("server-reload").click()
    await expect(s.locator("[data-slot=data-table-refreshing]")).toBeVisible()
    await expect(selectAll).toBeDisabled()
    await expect(s.getByRole("checkbox", { name: "このページの行をすべて選択" })).toBeDisabled()
    // 再取得の応答（1000ms）を返す
    await page.clock.runFor(1000)
    await ready(s)
    await expect(selectAll).toBeEnabled()
    // ここからは、偽の時計を実時間で進める（取得失敗と再試行の応答は 50ms。断言は応答の後の状態だけを確かめる）
    await page.clock.resume()
    // 取得失敗：表を 0 件にせず、一括操作を無効にし、選択を残す
    await page.evaluate(() => (window.__fdMockServer!.latency = () => 50))
    await s.getByTestId("server-fail").click()
    await expect(s.locator("[data-slot=data-table-message][data-kind=error]")).toBeVisible()
    await expect(bar).toContainText("50件を選択中")
    await expect(bar.getByRole("button", { name: "削除" })).toBeDisabled()
    await s.getByRole("button", { name: "再試行" }).click()
    await ready(s)
    await expect(bar.getByRole("button", { name: "削除" })).toBeEnabled()
    await expect(bar).toContainText("50件を選択中")
    await expect(s.getByRole("checkbox", { name: "このページの行をすべて選択" })).toHaveAttribute("aria-checked", "true")
  })
})

// ---------------------------------------------------------------- Pagination
test.describe("Pagination", { tag: "@webkit" }, () => {
  const nav = (page: Page, id: string) => page.getByTestId(id).getByRole("navigation", { name: "ページ送り" })

  // 幅が足りない場合は、ボタンの文言を折り返して 1 行に保つ。ボタンを次の行へ送るのは、領域が 18rem 未満の場合だけ
  // （常に折り返すと、指で操作する端末の 768px で 2 行になり、高さが 60px から 100px に変わる）
  test("the buttons stay in one row with 100 % text", async ({ page }) => {
    await page.goto("/?locale=en#/bulk-actions")
    const list = page.locator("[data-slot=pagination-content]").first()
    await expect(list.getByRole("button", { name: "Next page" })).toBeVisible()
    for (const width of [320, 390, 640, 768, 1024]) {
      await page.setViewportSize({ width, height: 900 })
      // 幅を変えた後、番号の並びが画面の幅に合わせて変わり、落ち着いた値を読む（直後の値を合格にしない）
      const spread = await list.evaluate(async (e) => {
        let last = ""
        let centers: number[] = []
        for (let same = 0; same < 10; ) {
          const boxes = [...e.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0)
          centers = boxes.map((r) => r.top + r.height / 2)
          const now = JSON.stringify(boxes)
          same = now === last ? same + 1 : 0
          last = now
          await new Promise((r) => setTimeout(r, 30))
        }
        return Math.max(...centers) - Math.min(...centers)
      })
      expect(spread, `${width}px`).toBeLessThanOrEqual(1)
    }
  })

  test("tokens: 40px controls (48px on touch), current page is primary", async ({ page, isMobile }) => {
    await open(page, "pagination")
    const n = nav(page, "pagination-few")
    const current = n.getByRole("button", { name: "1ページ目", exact: true })
    await expect(current).toHaveAttribute("aria-current", "page")
    const size = isMobile ? 48 : 40
    expect((await box(current)).height).toBe(size)
    expect((await box(n.getByRole("button", { name: "2ページ目", exact: true }))).width).toBeGreaterThanOrEqual(size)
    expect(sameColor(await css(current, "background-color"), await token(page, "--primary"))).toBe(true)
    // 最初のページでは前へが無効
    await expect(n.getByRole("button", { name: "前へ" })).toBeDisabled()
    await n.getByRole("button", { name: "3ページ目", exact: true }).click()
    await expect(page.getByTestId("pagination-few-state")).toHaveText("page=3 pageSize=50")
    await expect(n.getByRole("button", { name: "3ページ目", exact: true })).toHaveAttribute("aria-current", "page")
  })

  test("many pages: ellipsis and a constant number of items", async ({ page, isMobile }) => {
    await open(page, "pagination")
    const n = nav(page, "pagination-many")
    const compact = n.locator("[data-slot=pagination-compact-position]")
    if (await expectPaginationMode(page.getByTestId("pagination-many"), isMobile)) {
      // 移動しても、表示する項目の数は変わらない（ボタンの位置が動かない）
      const visibleItems = n.locator("li:visible")
      const compactLen = await visibleItems.count()
      // ページ番号の並び（7 項目、48px）が置かれた領域に収まらない：番号の代わりに位置を示し、最初・最後と前後の移動を置く
      await expect(compact).toContainText("116ページ中")
      for (const name of ["最初のページ", "前へ", "次へ", "最後のページ"]) {
        const b = n.getByRole("button", { name })
        await expect(b).toBeVisible()
        expect((await box(b)).height).toBeGreaterThanOrEqual(48)
      }
      // 並びは領域の中に収まる
      const area = await box(page.getByTestId("pagination-many"))
      const navBox = await box(n)
      expect(navBox.x + navBox.width).toBeLessThanOrEqual(area.x + area.width + 1)
      await n.getByRole("button", { name: "次へ" }).click()
      expect(await visibleItems.count()).toBe(compactLen)
      // キーボードで「最後のページ」を押す（押したボタンが無効になった後のフォーカスを確かめる）
      await n.getByRole("button", { name: "最後のページ" }).focus()
      await page.keyboard.press("Enter")
      await expect(page.getByTestId("pagination-many-state")).toHaveText("page=116 pageSize=50")
      await expect(compact).toContainText("116ページ中 116ページ目")
      expect(await visibleItems.count()).toBe(compactLen)
      // 最後のページに着いて押したボタンが無効になったら、フォーカスは位置の表示へ移る（「最初のページ」へは移さない）
      await expect(n.locator("[data-slot=pagination-compact-current]")).toBeFocused()
      await expect(n.getByRole("button", { name: "次へ" })).toBeDisabled()
      await expect(n.getByRole("button", { name: "最後のページ" })).toBeDisabled()
      return
    }
    const items = n.locator("li:visible")
    const len = await items.count()
    await expect(n.locator("[data-slot=pagination-ellipsis]")).toHaveCount(2)
    // 狭い画面では前後のページを省く（並びは 5 項目）
    for (const target of isMobile ? ["1ページ目", "2ページ目", "3ページ目"] : ["19ページ目", "18ページ目", "1ページ目"]) {
      await n.getByRole("button", { name: target, exact: true }).click()
      expect(await items.count()).toBe(len)
    }
    if (!isMobile) {
      await n.getByRole("button", { name: "最後のページ" }).click()
      await expect(page.getByTestId("pagination-many-state")).toHaveText("page=116 pageSize=50")
      await expect(n.getByRole("button", { name: "次へ" })).toBeDisabled()
      await expect(n.getByRole("button", { name: "最後のページ" })).toBeDisabled()
    }
  })

  test("last page and page size change keep the first item", async ({ page }) => {
    await open(page, "pagination")
    const last = page.getByTestId("pagination-last")
    await expect(last.locator("[data-slot=pagination-range]")).toContainText("551–580 / 580件")
    await expect(last.getByRole("button", { name: "次へ" })).toBeDisabled()
    await last.getByRole("combobox", { name: "表示件数" }).click()
    await page.getByRole("option", { name: "25件" }).click({ scroll: "none" })
    await expect(page.getByTestId("pagination-last-state")).toHaveText("page=23 pageSize=25")
    await expect(last.locator("[data-slot=pagination-range]")).toContainText("551–575 / 580件")
  })

  test("total shrinks to an existing page; zero", async ({ page }) => {
    await open(page, "pagination")
    const s = page.getByTestId("pagination-shrink")
    await s.getByTestId("pagination-shrink-130").click()
    await expect(page.getByTestId("pagination-shrink-state")).toHaveText("page=3")
    await expect(s.locator("[data-slot=pagination-range]")).toContainText("101–130 / 130件")
    await s.getByTestId("pagination-shrink-0").click()
    await expect(s.locator("[data-slot=pagination-range]")).toContainText("0件")
    await expect(s.getByRole("button", { name: "前へ" })).toBeDisabled()
    await expect(s.getByRole("button", { name: "次へ" })).toBeDisabled()
    await expect(s.getByRole("button", { name: /ページ目/ })).toHaveCount(0)
    const zero = page.getByTestId("pagination-zero")
    await expect(zero.locator("[data-slot=pagination-range]")).toContainText("0件")
  })

  test("unknown total and cursor do not show guessed values", async ({ page }) => {
    await open(page, "pagination")
    const u = page.getByTestId("pagination-unknown")
    await expect(u.locator("[data-slot=pagination-range]")).toContainText("1–50件目")
    await expect(u.locator("[data-slot=pagination-range]")).not.toContainText("/")
    await expect(u.getByRole("button", { name: /ページ目/ })).toHaveCount(0)
    await expect(u.getByRole("button", { name: "最後のページ" })).toHaveCount(0)
    await u.getByRole("button", { name: "次へ" }).click()
    await expect(u.locator("[data-slot=pagination-range]")).toContainText("51–100件目")
    const c = page.getByTestId("pagination-cursor")
    await expect(c.getByRole("button", { name: "前へ" })).toBeDisabled()
    await expect(c.locator("[data-slot=pagination-range]")).toHaveText("25件を表示中")
    await c.getByRole("button", { name: "次へ" }).click()
    await expect(page.getByTestId("pagination-cursor-state")).toHaveText(`先頭：${customers[25].id}`)
    await c.getByRole("button", { name: "前へ" }).click()
    await expect(page.getByTestId("pagination-cursor-state")).toHaveText(`先頭：${customers[0].id}`)
  })

  test("one page, disabled, and focus kept after moving", async ({ page, isMobile }) => {
    await open(page, "pagination")
    // 1 ページだけ
    const single = page.getByTestId("pagination-single")
    await expect(single.locator("[data-slot=pagination-range]")).toContainText("1–30 / 30件")
    await expect(single.getByRole("button", { name: /ページ目/ })).toHaveCount(1)
    await expect(single.getByRole("button", { name: "前へ" })).toBeDisabled()
    await expect(single.getByRole("button", { name: "次へ" })).toBeDisabled()
    // 処理中：移動と表示件数を受け付けない。現在のページは示したまま
    const busy = page.getByTestId("pagination-disabled")
    // ページ番号の並びが収まらない領域では、番号の代わりに現在の位置を示す
    if (await expectPaginationMode(busy, isMobile)) {
      await expect(busy.locator("[data-slot=pagination-compact-position]")).toContainText("ページ中 3ページ目")
    } else {
      await expect(busy.getByRole("button", { name: "3ページ目", exact: true })).toHaveAttribute("aria-current", "page")
    }
    for (const b of await busy.getByRole("button").all()) {
      if ((await b.getAttribute("aria-current")) !== "page") await expect(b).toBeDisabled()
    }
    await expect(busy.getByRole("combobox", { name: "表示件数" })).toBeDisabled()
    // 最後のページに着いて「次へ」が無効になっても、フォーカスは現在のページのボタンに残る
    const few = nav(page, "pagination-few")
    const next = few.getByRole("button", { name: "次へ" })
    await next.focus()
    for (let i = 0; i < 3; i++) await page.keyboard.press("Enter")
    await expect(page.getByTestId("pagination-few-state")).toHaveText("page=4 pageSize=50")
    await expect(next).toBeDisabled()
    await expect(few.getByRole("button", { name: "4ページ目", exact: true })).toBeFocused()
    // ページ番号で移動した後も、押したボタンにフォーカスが残る
    await few.getByRole("button", { name: "2ページ目", exact: true }).click()
    await expect(few.getByRole("button", { name: "2ページ目", exact: true })).toBeFocused()
    // カーソル：最初に戻って「前へ」が無効になったら、「次へ」へ移す
    const cursor = page.getByTestId("pagination-cursor")
    await cursor.getByRole("button", { name: "次へ" }).click()
    const prev = cursor.getByRole("button", { name: "前へ" })
    await prev.focus()
    await page.keyboard.press("Enter")
    await expect(prev).toBeDisabled()
    await expect(cursor.getByRole("button", { name: "次へ" })).toBeFocused()
    if (isMobile) for (const b of await few.getByRole("button").all()) expect((await box(b)).height).toBeGreaterThanOrEqual(48)
  })

  test("links render <a> with aria-current", async ({ page }) => {
    await open(page, "pagination")
    const n = page.getByTestId("pagination-links")
    await expect(n.getByRole("link", { name: "2ページ目", exact: true })).toHaveAttribute("aria-current", "page")
    await expect(n.getByRole("link", { name: "1ページ目", exact: true })).toHaveAttribute("href", "?page=1")
    await expect(n.getByRole("link", { name: "前へ" })).toBeVisible()
  })

  test("brand color: current page keeps contrast", async ({ page }) => {
    await open(page, "pagination")
    for (const brand of ["青", "紫"]) {
      await page.getByRole("radio", { name: brand }).check()
      const current = nav(page, "pagination-few").getByRole("button", { name: "1ページ目", exact: true })
      const primary = await tokenIn(page, "--primary")
      await expect.poll(async () => sameColor(await css(current, "background-color"), primary)).toBe(true)
      expect(await textContrast(page, current, current)).toBeGreaterThanOrEqual(4.5)
    }
  })
})

// ---------------------------------------------------------------- Chart
const bars = (l: Locator) => l.locator(".recharts-bar-rectangle path")

async function zeroY(chart: Locator) {
  // 縦軸の 0 の目盛りの位置。Recharts 3.10 は目盛りの文字を .recharts-yAxis-tick-labels に描く
  return chart.locator(".recharts-yAxis-tick-labels text").evaluateAll((texts) => {
    for (const t of texts) if (t.textContent?.trim() === "0") return Number(t.getAttribute("y"))
    return null
  })
}

test.describe("Chart", { tag: "@webkit" }, () => {
  test("six chart types render with accessible names", async ({ page }) => {
    await open(page, "chart")
    for (const id of ["chart-line", "chart-bar", "chart-area", "chart-donut", "chart-stacked", "chart-scatter"]) {
      const fig = page.getByTestId(id).getByRole("figure")
      await expect(fig).toHaveAccessibleName(/\S/)
      await expect(fig.locator("svg.recharts-surface").first()).toBeVisible()
      // フォーカスを受け取る svg にも名前がある
      const svg = fig.locator("svg[role=application]").first()
      await expect(svg).toHaveAccessibleName(/\S/)
    }
  })

  test("tokens: transparent, 12px axis, 2px line, horizontal grid only, no shadow", async ({ page }) => {
    await open(page, "chart")
    const fig = page.getByTestId("chart-line").locator("[data-slot=chart]")
    expect(await css(fig, "background-color")).toBe("rgba(0, 0, 0, 0)")
    expect(await css(fig, "box-shadow")).toBe("none")
    expect(await css(fig, "border-top-width")).toBe("0px")
    const tick = fig.locator(".recharts-cartesian-axis-tick-value").first()
    expect(await css(tick, "font-size")).toBe("12px")
    expect(sameColor(await css(tick, "fill"), await token(page, "--muted-foreground"))).toBe(true)
    expect(await fig.locator(".recharts-line-curve").first().getAttribute("stroke-width")).toBe("2")
    await expect(fig.locator(".recharts-cartesian-grid-vertical line")).toHaveCount(0)
    expect(await fig.locator(".recharts-cartesian-grid-horizontal line").count()).toBeGreaterThan(0)
    const grid = fig.locator(".recharts-cartesian-grid-horizontal line").first()
    expect(sameColor(await css(grid, "stroke"), await token(page, "--border"))).toBe(true)
  })

  test("bars: zero baseline, heights match data, 4px radius", async ({ page, isMobile }) => {
    test.skip(isMobile, "狭い画面では横向きの棒グラフにするため、別のテストで確認する")
    await open(page, "chart")
    const chart = page.getByTestId("chart-bar")
    await page.waitForTimeout(600)
    const rects = bars(chart)
    await expect(rects).toHaveCount(8)
    const z = await zeroY(chart)
    expect(z).not.toBeNull()
    const geo = await rects.evaluateAll((els) => els.map((e) => ({ y: Number(e.getAttribute("y")), h: Number(e.getAttribute("height")) })))
    for (const g of geo) expect(Math.abs(g.y + g.h - z!)).toBeLessThan(1.5)
    // 関東（96）と北海道（18）の高さの比が値の比と一致する
    expect(geo[2].h / geo[0].h).toBeCloseTo(96 / 18, 1)
    expect(await rects.first().getAttribute("d")).toContain("A 4,4")
  })

  test("negative values extend below zero, zero values have no bar", async ({ page, isMobile }) => {
    test.skip(isMobile, "狭い画面では横向きの棒グラフにするため、別のテストで確認する")
    await open(page, "chart")
    const chart = page.getByTestId("chart-bar-negative")
    await page.waitForTimeout(600)
    const z = (await zeroY(chart))!
    // 負の値の棒は高さが負の値で描かれるため、上端と下端に直して比べる
    const geo = await bars(chart).evaluateAll((els) =>
      els.map((e) => {
        const y = Number(e.getAttribute("y"))
        const h = Number(e.getAttribute("height"))
        return { top: Math.min(y, y + h), bottom: Math.max(y, y + h) }
      })
    )
    // 0 の値（中国）は棒を描かない。それ以外の棒は、どれも 0 の線から伸びる
    expect(geo).toHaveLength(7)
    for (const g of geo) expect(Math.min(Math.abs(g.top - z), Math.abs(g.bottom - z))).toBeLessThan(1.5)
    // 北海道 -4：0 の線より下。関東 +21：0 の線より上
    expect(geo[0].top).toBeGreaterThanOrEqual(z - 1)
    expect(geo[2].bottom).toBeLessThanOrEqual(z + 1)
    // 値の比と長さの比が一致する（関東 21 / 近畿 -9）
    expect((geo[2].bottom - geo[2].top) / (geo[4].bottom - geo[4].top)).toBeCloseTo(21 / 9, 1)
    // 増減の向きで色を変えない
    const fills = await bars(chart).evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute("fill")))])
    expect(fills).toHaveLength(1)
  })

  test("narrow screens: horizontal bars, labels do not overlap, bars start at zero", async ({ page, isMobile }) => {
    test.skip(!isMobile, "狭い画面だけ")
    await open(page, "chart")
    await page.waitForTimeout(600)
    for (const id of ["chart-bar", "chart-bar-negative"]) {
      const chart = page.getByTestId(id)
      const labels = chart.locator(".recharts-yAxis-tick-labels text")
      await expect(labels).toHaveCount(8)
      const boxes = await labels.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((b) => ({ top: b.top, bottom: b.bottom })))
      boxes.sort((a, b) => a.top - b.top)
      for (let i = 1; i < boxes.length; i++) expect(boxes[i].top).toBeGreaterThanOrEqual(boxes[i - 1].bottom - 0.5)
      // 棒は 0 の位置から横に伸びる
      const zero = await chart.locator(".recharts-xAxis-tick-labels text").evaluateAll((els) => {
        for (const t of els) if (t.textContent?.trim() === "0") return Number(t.getAttribute("x"))
        return null
      })
      expect(zero).not.toBeNull()
      const geo = await bars(chart).evaluateAll((els) =>
        els.map((e) => {
          const x = Number(e.getAttribute("x"))
          const w = Number(e.getAttribute("width"))
          return { left: Math.min(x, x + w), right: Math.max(x, x + w) }
        })
      )
      for (const g of geo) expect(Math.min(Math.abs(g.left - zero!), Math.abs(g.right - zero!))).toBeLessThan(1.5)
    }
  })

  test("missing values break the line; forecast is dashed", async ({ page }) => {
    await open(page, "chart")
    const chart = page.getByTestId("chart-line")
    await page.waitForTimeout(600)
    const curves = chart.locator(".recharts-line-curve")
    const actual = await curves.nth(0).getAttribute("d")
    // 2026 年 6 月で途切れる：パスが 2 つの線分（M が 2 回）
    expect(actual!.match(/M/g)).toHaveLength(2)
    await expect(curves.nth(1)).toHaveAttribute("stroke-dasharray", "6 4")
    // 数値の表では欠損を 0 にしない
    await chart.getByText("数値を表で見る").click()
    const row = chart.locator("[data-slot=chart-data-table] tbody tr", { hasText: "2026/06" })
    await expect(row.locator("td").nth(1)).toContainText("データなし")
  })

  test("highlight uses primary and neutral; brand palette override", async ({ page }) => {
    await open(page, "chart")
    const chart = page.getByTestId("chart-bar-highlight")
    // 毎回現在の棒を取得する。ブランド変更時に Recharts が path を置き換える。
    const currentBar = (scope: Locator, index: number) =>
      bars(scope).evaluateAll((els, index) => {
        const path = els[index]
        const connected = path?.isConnected === true
        return {
          fills: els.map((el) => el.getAttribute("fill")),
          connected,
          fill: connected ? getComputedStyle(path).getPropertyValue("fill") : "",
          primary: getComputedStyle(document.querySelector("main")!).getPropertyValue("--primary").trim(),
          violetSelected: document.querySelector<HTMLInputElement>('input[name="brand"][value="violet"]')?.checked === true,
          paletteSelected: document.querySelector<HTMLInputElement>('input[name="chart-palette"][value="brand"]')?.checked === true,
        }
      }, index)
    await page.waitForTimeout(400)
    const fills = await bars(chart).evaluateAll((els) => els.map((e) => e.getAttribute("fill")))
    expect(fills.filter((f) => f === "var(--primary)")).toHaveLength(1)
    expect(fills.filter((f) => f === "var(--border-strong)")).toHaveLength(7)
    // ブランドカラーの変更が強調の色に反映される
    await page.getByRole("radio", { name: "紫" }).check()
    await expect.poll(async () => {
      const state = await currentBar(chart, 2)
      return state.fills.length === 8 && state.fills.filter((f) => f === "var(--primary)").length === 1 &&
        state.fills.filter((f) => f === "var(--border-strong)").length === 7 &&
        state.connected && state.violetSelected && state.primary === "#6d28d9" && state.fill !== "" &&
        sameColor(state.fill, state.primary)
    }).toBe(true)
    // グラフの色の上書き
    const singleChart = page.getByTestId("chart-bar")
    let before = ""
    await expect.poll(async () => {
      const state = await currentBar(singleChart, 0)
      before = state.fill
      return state.fills.length === 8 && state.connected && state.violetSelected && state.primary === "#6d28d9" && before !== ""
    }).toBe(true)
    await page.getByTestId("chart-palette-brand").check()
    await expect.poll(async () => {
      const state = await currentBar(singleChart, 0)
      return state.fills.length === 8 && state.connected && state.violetSelected && state.paletteSelected &&
        state.primary === "#6d28d9" && state.fill !== "" && state.fill !== before && sameColor(state.fill, state.primary)
    }).toBe(true)
  })

  test("donut: proportions, legend values, total", async ({ page }) => {
    await open(page, "chart")
    const chart = page.getByTestId("chart-donut")
    await page.waitForTimeout(600)
    await expect(chart.locator(".recharts-pie-sector")).toHaveCount(3)
    await expect(chart.getByRole("list", { name: "凡例" })).toContainText("スタンダード268件46.2%")
    await expect(chart.locator("text tspan").first()).toHaveText("580")
  })

  test("zero vs missing, empty data, invalid composition", async ({ page }) => {
    await open(page, "chart")
    const zm = page.getByTestId("chart-zero-missing")
    const cats = zm.locator("[data-slot=chart-category]")
    await expect(cats).toHaveCount(5)
    await expect(zm.locator('[data-slot=chart-category][data-value="0"]')).toContainText("0件")
    await expect(zm.locator('[data-slot=chart-category][data-value="missing"]')).toContainText("データなし")
    // 0 と欠損は棒を描かない。表では 0 と「データなし」を区別する
    await page.waitForTimeout(500)
    await expect(bars(zm)).toHaveCount(3)
    await zm.getByText("数値を表で見る").click()
    const table = zm.locator("[data-slot=chart-data-table] tbody")
    await expect(table.locator("tr", { hasText: "東北" }).locator("td").nth(1)).toHaveText("0")
    await expect(table.locator("tr", { hasText: "中部" }).locator("td").nth(1)).toContainText("データなし")
    // 空のデータ：軸だけのグラフを描かず、Empty で示す
    const empty = page.getByTestId("chart-empty")
    await expect(empty.locator("[data-slot=empty]")).toHaveAttribute("data-status", "empty")
    await expect(empty.locator("svg.recharts-surface")).toHaveCount(0)
    // 構成比に使えない値：Donut を描かず、理由を示す
    const invalid = page.getByTestId("chart-invalid-composition")
    await expect(invalid.locator("[data-slot=empty]")).toHaveAttribute("data-status", "error")
    await expect(invalid).toContainText("負の値があります")
    await expect(invalid.locator(".recharts-pie-sector")).toHaveCount(0)
  })

  test("legend follows series order; tooltip indicators match series colors", async ({ page, isMobile }) => {
    await open(page, "chart")
    const multi = page.getByTestId("chart-line-multi")
    await expect(multi.locator("[data-slot=chart-legend] li")).toHaveText(["ベーシック", "スタンダード", "エンタープライズ"])
    await expect(page.getByTestId("chart-stacked").locator("[data-slot=chart-legend] li")).toHaveText(["契約中", "試用中", "休止中"])
    test.skip(isMobile, "ホバーはデスクトップで確かめる（タッチは別のテスト）")
    await multi.scrollIntoViewIfNeeded()
    await page.waitForTimeout(500)
    const svg = multi.locator("svg[role=application]")
    const b = await box(svg)
    await page.mouse.move(b.x + b.width * 0.6, b.y + b.height / 2)
    const tip = multi.locator("[data-slot=chart-tooltip]")
    await expect(tip).toBeVisible()
    // 破線の印は SVG の線で描く（v0.1.2 から）。色は、線の印は線の stroke、ほかの印は枠の色から読む
    const indicators = await tip.locator("[data-slot=chart-indicator]").evaluateAll((els) => els.map((e) => {
      const line = e.querySelector("line")
      return line ? getComputedStyle(line).stroke : getComputedStyle(e).borderTopColor
    }))
    const strokes = await multi.locator(".recharts-line-curve").evaluateAll((els) => els.map((e) => getComputedStyle(e).stroke))
    expect(indicators).toHaveLength(3)
    for (let i = 0; i < 3; i++) expect(await sameRgb(page, indicators[i], strokes[i])).toBe(true)
  })

  test("the solid and dashed legend markers have the same width", async ({ page }) => {
    await open(page, "chart")
    const legend = page.getByTestId("chart-line").locator("[data-slot=chart-legend]")
    const width = (kind: string) => legend.locator(`[data-slot=chart-indicator][data-kind=${kind}]`).evaluate((e) => e.getBoundingClientRect().width)
    await expect(legend.locator("[data-slot=chart-indicator]")).toHaveCount(2)
    // 実線の印は 12px、破線の印は 16px で、凡例の文字の位置がそろわなかった（v0.1.1。独立レビューの指摘）
    expect(await width("line")).toBe(16)
    expect(await width("dashed")).toBe(16)
  })

  test("hidden area and width changes: the chart follows its container", async ({ page, isMobile }) => {
    await open(page, "chart")
    const hidden = page.getByTestId("chart-hidden")
    await hidden.locator("summary").first().click()
    const fig = page.getByTestId("chart-hidden-line").locator("[data-slot=chart]")
    await expect(fig.locator("svg.recharts-surface")).toBeVisible()
    await expect.poll(async () => Math.round((await box(fig.locator("svg.recharts-surface").first())).width)).toBe(Math.round((await box(fig)).width))
    test.skip(isMobile, "幅の変更はデスクトップの表示で確かめる")
    const line = page.getByTestId("chart-line").locator("[data-slot=chart]")
    const wide = (await box(line)).width
    await page.setViewportSize({ width: 700, height: 900 })
    await expect.poll(async () => Math.round((await box(line.locator("svg.recharts-surface").first())).width)).toBe(Math.round((await box(line)).width))
    expect((await box(line)).width).toBeLessThan(wide)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })

  test("tooltip: hover, keyboard, touch", async ({ page, isMobile }) => {
    await open(page, "chart")
    const chart = page.getByTestId("chart-bar")
    const svg = chart.locator("svg[role=application]")
    const tooltip = chart.locator("[data-slot=chart-tooltip]")
    await page.waitForTimeout(600)
    await bars(chart).nth(2).scrollIntoViewIfNeeded()
    const b = await box(bars(chart).nth(2))
    if (isMobile) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
    else await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await expect(tooltip).toContainText("関東")
    await expect(tooltip).toContainText("96件")
    // Tooltip の面は Popover と同じ
    expect(await css(tooltip, "box-shadow")).not.toBe("none")
    expect(await css(tooltip, "border-top-left-radius")).toBe("12px")
    if (!isMobile) {
      await page.mouse.move(0, 0)
      await svg.focus()
      await page.keyboard.press("ArrowRight")
      await expect(tooltip).toBeVisible()
      const first = await tooltip.textContent()
      await page.keyboard.press("ArrowRight")
      await expect.poll(() => tooltip.textContent()).not.toBe(first)
      // フォーカスの表示
      expect(await css(svg, "outline-style")).toBe("solid")
    }
  })

  test("responsive: charts fit their container, axis labels are not clipped", async ({ page }) => {
    await open(page, "chart")
    await page.waitForTimeout(500)
    for (const fig of await page.locator("[data-testid=chart-gallery] [data-slot=chart]").all()) {
      const container = await box(fig)
      const svg = await box(fig.locator("svg.recharts-surface").first())
      expect(svg.width).toBeLessThanOrEqual(container.width + 1)
      for (const t of await fig.locator(".recharts-yAxis .recharts-cartesian-axis-tick-value").all()) {
        const tb = await box(t)
        expect(tb.x).toBeGreaterThanOrEqual(container.x - 1)
      }
    }
  })

  test("reduced motion: bars are drawn without animation", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" })
    const page = await context.newPage()
    await page.goto("/#/chart")
    const chart = page.getByTestId("chart-bar")
    await bars(chart).first().waitFor()
    const h1 = await bars(chart).nth(2).getAttribute("height")
    await page.waitForTimeout(400)
    expect(await bars(chart).nth(2).getAttribute("height")).toBe(h1)
    await context.close()
  })
})

// ---------------------------------------------------------------- Dashboard
test.describe("Dashboard", { tag: "@webkit" }, () => {
  test("metrics, charts and table compose without cards", async ({ page }) => {
    await open(page, "dashboard")
    const d = page.getByTestId("dashboard")
    await expect(d.getByRole("figure")).toHaveCount(2)
    await expect(d.locator("[data-slot=data-table]")).toBeVisible()
    // カード（影や角丸の枠）で囲まない
    for (const el of await d.locator("section, dl").all()) {
      expect(await css(el, "box-shadow")).toBe("none")
      expect(await css(el, "border-top-left-radius")).toBe("0px")
    }
    // 更新日の昇順
    const dates = await d.locator("tbody tr td:nth-child(5)").allTextContents()
    expect(dates).toEqual([...dates].sort())
  })
})

// ---------------------------------------------------------------- screenshots
// 撮影のまとまりごとに test を分ける（1 つの test に全部を入れると、遅い環境で 30 秒の期限に近づくため）。
// 各 test は、最初の open で新しい文書を読み込む。分ける前も、各まとまりの最初の open で別のページへ移るため、ページの部品の状態は引き継いでいなかった。
// 引き継いでいたのはスクロールの位置である（hash だけの移動では、スクロールの位置を戻さない）。全体の撮影（fullPage）と要素の撮影は、
// 写る範囲がスクロールの位置に依存しない。ただし Data Table の 2 枚（sheet、columns）は表示領域だけを撮るため、写る範囲が、
// 直前の Table の部分の撮影で決まったスクロールの位置に依存する。そのため、この 2 つのまとまりは同じ test に残す。
// 全体の撮影も、ページごとに test を分ける。5 ページを 1 つの test で続けて撮ると、CPU の使用率が高い CI の lane で、5 ページ目の撮影の
// 途中に 30 秒の期限を超えた（run 48604521668 の mobile）。分ける前は、2 ページ目以降を hash だけの移動で同じ文書の中で開いていた。
// 分けた後の撮影の test は、各ページを新しい文書で開き、test の中でページを離れない。
// そのため、同じ文書の中でページを移るときのエラー（前のページの unmount、次のページの mount）は、撮影をしない別の test で確かめる
// （page-errors.ts が、捕捉されない例外とコンソールのエラーで失敗にする）。その test は、分ける前と同じ順序で 5 ページを同じ文書の中で開き、
// 各ページに、分ける前と同じ時間だけとどまる。とどまる時間を短くすると、表示の後に遅れて動く処理（timer など）が unmount の前に動かない。
// 分ける前と違う点：撮影の後にページを離れる順序（撮影が起こす resize の後の unmount）は、どの test も行わない。
const settleMs = (id: string) => (id === "data-table" ? 1500 : 800)
// 各ページの h1 の名前（catalog の名前。ダッシュボードの例は、ページの見出し）
const headings: Record<string, string> = { table: "Table", "data-table": "Data Table", pagination: "Pagination", chart: "Chart", dashboard: "営業の状況" }

test.describe("screenshots", () => {
  for (const id of pages) {
    test(`pages: full page capture: ${id}`, async ({ page }, info) => {
      const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
      await open(page, id)
      await page.waitForTimeout(settleMs(id))
      await page.screenshot({ path: `${dir}/${id}.png`, fullPage: true })
    })
  }

  test("pages: open the 5 pages one after another in one document", async ({ page }) => {
    for (const id of pages) {
      // 2 ページ目以降は hash だけの移動（同じ文書の中の移動）で、goto は新しいページの描画を待たずに終わる。open の h1 の待ちは
      // どのページの h1 にも一致するため、前のページの h1 で終わりうる。その場合、新しいページにとどまる時間が短くなり、
      // 新しいページが mount されないまま次のページへ移ることもある。そのページの h1 を名前で待ってから、とどまる。
      await page.goto(`/#/${id}`)
      await page.getByRole("heading", { level: 1, name: headings[id], exact: true }).waitFor()
      await page.waitForTimeout(settleMs(id))
    }
  })

  test("pages: table sections, then the data table while operating", async ({ page }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await open(page, "table")
    await page.locator("section", { hasText: "横線と交互の背景色" }).first().screenshot({ path: `${dir}/table-lines-vs-striped.png` })
    await page.locator("section", { hasText: "列と行の数" }).first().screenshot({ path: `${dir}/table-compare.png` })
    await page.locator("section", { hasText: "情報密度" }).first().screenshot({ path: `${dir}/table-density.png` })
    await page.locator("section", { hasText: "行の状態" }).first().screenshot({ path: `${dir}/table-states.png` })
    // Data Table の操作中の画面
    await open(page, "data-table")
    const c = client(page)
    await c.getByRole("button", { name: /その他の条件/ }).click()
    await openedOverlay(page.locator("[data-slot=popover-content]"))
    await page.locator("[data-slot=popover-content]").getByRole("checkbox", { name: "関東" }).click()
    await page.keyboard.press("Escape")
    await c.locator("th", { hasText: "月額" }).getByRole("button").click()
    await bodyRows(c).nth(1).getByRole("checkbox").click()
    await bodyRows(c).nth(2).getByRole("checkbox").click()
    await page.mouse.move(0, 0)
    await c.screenshot({ path: `${dir}/data-table-operation.png` })
    await bodyRows(c).nth(4).locator("td").nth(3).click()
    await page.getByTestId("customer-detail").waitFor()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${dir}/data-table-sheet.png` })
    await page.keyboard.press("Escape")
    await c.getByRole("button", { name: /列の表示/ }).click()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${dir}/data-table-columns.png` })
    await page.keyboard.press("Escape")
    await page.getByTestId("state-loading").locator("xpath=..").screenshot({ path: `${dir}/data-table-states.png` })
  })

  test("pages: chart sections", async ({ page }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await open(page, "chart")
    await page.waitForTimeout(800)
    await page.getByTestId("chart-gallery").screenshot({ path: `${dir}/chart-gallery.png` })
    await page.locator("section", { hasText: "誤解を生まない表現" }).first().screenshot({ path: `${dir}/chart-good-bad.png` })
  })

  test("pages: pagination", async ({ page }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await open(page, "pagination")
    // 全体の撮影（pagination.png）と別の file に書く
    await page.locator("article").screenshot({ path: `${dir}/pagination-article.png` })
  })
})

// 見出しの要素の inline-end が、左端に固定した列の端から k px 外に出る位置まで表をスクロールする。外に出た幅（px）を返す。
const placePastPinned = (scroller: Locator, label: string, k: number) =>
  scroller.evaluate(
    (sc, { label, k }) => {
      const pinned = [...sc.querySelectorAll("thead th[data-pinned=start]")].reduce((s, th) => s + th.getBoundingClientRect().width, 0)
      const el = sc.querySelector(`thead [aria-label="${label}"]`)!
      sc.scrollLeft = 0
      const left = sc.getBoundingClientRect().left
      sc.scrollLeft = el.getBoundingClientRect().right - left - (pinned + k)
      return Math.round(el.getBoundingClientRect().right - left - pinned)
    },
    { label, k }
  )

// 見出しの要素の inline-end が、右端に固定した列の端から k px 内側に来る位置まで表をスクロールする。内側の幅（px）を返す。
const placeBeforeEndPinned = (scroller: Locator, label: string, k: number) =>
  scroller.evaluate(
    (sc, { label, k }) => {
      const pinned = [...sc.querySelectorAll("thead th[data-pinned=end]")].reduce((s, th) => s + th.getBoundingClientRect().width, 0)
      const el = sc.querySelector(`thead [aria-label="${label}"]`)!
      const end = () => sc.getBoundingClientRect().left + sc.clientLeft + sc.clientWidth - pinned
      sc.scrollLeft = 0
      sc.scrollLeft = el.getBoundingClientRect().right - (end() - k)
      return Math.round(end() - el.getBoundingClientRect().right)
    },
    { label, k }
  )

// フォーカスによるスクロールが止まってから（scrollLeft とフォーカスした要素の位置が 2 フレーム続けて同じ）、フォーカスした要素が
// 中心でいちばん上の要素か、全体が左端に固定した列より後ろにあるか、全体が表の見えている範囲の終わり（右端に固定した列が
// あればその端）より前にあるかを返す
const settledFocus = (scroller: Locator) =>
  scroller.evaluate(async (sc) => {
    const read = () => {
      const b = document.activeElement!.getBoundingClientRect()
      return { b, key: `${sc.scrollLeft} ${b.left} ${b.top}` }
    }
    let prev = read().key
    for (let i = 0, same = 0; i < 60 && same < 2; i++) {
      await new Promise((r) => requestAnimationFrame(r))
      const cur = read().key
      same = cur === prev ? same + 1 : 0
      prev = cur
    }
    const a = document.activeElement!
    const { b } = read()
    const box = sc.getBoundingClientRect()
    const width = (side: string) => [...sc.querySelectorAll(`thead th[data-pinned=${side}]`)].reduce((s, th) => s + th.getBoundingClientRect().width, 0)
    const hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2)
    return {
      topmost: hit === a || a.contains(hit),
      pastPinned: b.left - box.left >= width("start") - 0.5,
      insideEnd: b.right - box.left <= sc.clientLeft + sc.clientWidth - width("end") + 0.5,
      scrollLeft: sc.scrollLeft,
    }
  })

// 右から左に書く表（dir="rtl"）の列幅の区切りのテスト（Data Table: client の right-to-left）で使う。

// 区切りをマウスで押し、横に dx px 動かして離す（4 回に分けて動かす）
async function dragSeparator(page: Page, separator: Locator, dx: number) {
  const s = await settledBox(separator)
  await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
  await page.mouse.down()
  await page.mouse.move(s.x + s.width / 2 + dx, s.y + s.height / 2, { steps: 4 })
  await page.mouse.up()
}

// 区切りを指で押し、横に dx px 動かして離す（Chromium の CDP。4 回に分けて動かす）。TanStack Table は touchstart の x を整数に
// 丸めるため、整数の座標で送る。
async function touchDragSeparator(cdp: CDPSession, separator: Locator, dx: number) {
  const s = await settledBox(separator)
  const x = Math.round(s.x + s.width / 2)
  const y = Math.round(s.y + s.height / 2)
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
  for (let i = 1; i <= 4; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 4, y }] })
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
}

// 区切りの中心の x（画面の座標）と、表の中の x（inTable。表の inline-start の端から測る。右から左に書く表では表の右端から
// 測るため負の値になる。どちらも右が正）。inTable は表のスクロールでは変わらない。位置が 2 フレーム続けて同じになってから測る。
async function separatorAt(separator: Locator) {
  const b = await settledBox(separator)
  return separator.evaluate((el, x) => {
    const table = el.closest("table")!
    const t = table.getBoundingClientRect()
    return { x: Math.round(x), inTable: Math.round(x - (getComputedStyle(table).direction === "rtl" ? t.right : t.left)) }
  }, b.x + b.width / 2)
}

// 右から左に書く表で、見出しの要素の inline-end（左端）が、inline-start（右端）に固定した列の端から k px 外（左）に出る位置まで
// 表をスクロールする。外に出た幅（px）を返す。
const placePastPinnedRtl = (scroller: Locator, label: string, k: number) =>
  scroller.evaluate(
    (sc, { label, k }) => {
      const pinned = [...sc.querySelectorAll("thead th[data-pinned=start]")].reduce((s, th) => s + th.getBoundingClientRect().width, 0)
      const el = sc.querySelector(`thead [aria-label="${label}"]`)!
      const edge = () => sc.getBoundingClientRect().left + sc.clientLeft + sc.clientWidth - pinned
      sc.scrollLeft = 0
      // scrollLeft を増やすと内容は左に動く（右から左に書く要素では 0 が右端で、左へは負の値）
      sc.scrollLeft = el.getBoundingClientRect().left - (edge() - k)
      return Math.round(edge() - el.getBoundingClientRect().left)
    },
    { label, k }
  )

// 右から左に書く表で、見出しの要素の inline-end（左端）が、inline-end（左端）に固定した列の端から k px 内側（右）に来る位置まで
// 表をスクロールする。内側の幅（px）を返す。
const placeBeforeEndPinnedRtl = (scroller: Locator, label: string, k: number) =>
  scroller.evaluate(
    (sc, { label, k }) => {
      const pinned = [...sc.querySelectorAll("thead th[data-pinned=end]")].reduce((s, th) => s + th.getBoundingClientRect().width, 0)
      const el = sc.querySelector(`thead [aria-label="${label}"]`)!
      const edge = () => sc.getBoundingClientRect().left + sc.clientLeft + pinned
      sc.scrollLeft = 0
      sc.scrollLeft = el.getBoundingClientRect().left - (edge() + k)
      return Math.round(el.getBoundingClientRect().left - edge())
    },
    { label, k }
  )

// settledFocus の向きによらない版。フォーカスによるスクロールが止まってから、フォーカスした要素が中心でいちばん上の要素か、
// 固定した列（左右どちらの端でも）の見出しのセルと重ならないか、全体が表の見えている範囲にあるかを返す。
const settledFocusClear = (scroller: Locator) =>
  scroller.evaluate(async (sc) => {
    const read = () => {
      const b = document.activeElement!.getBoundingClientRect()
      return { b, key: `${sc.scrollLeft} ${b.left} ${b.top}` }
    }
    let prev = read().key
    for (let i = 0, same = 0; i < 60 && same < 2; i++) {
      await new Promise((r) => requestAnimationFrame(r))
      const cur = read().key
      same = cur === prev ? same + 1 : 0
      prev = cur
    }
    const a = document.activeElement!
    const { b } = read()
    const box = sc.getBoundingClientRect()
    const left = box.left + sc.clientLeft
    const hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2)
    const pinned = [...sc.querySelectorAll("thead th[data-pinned]")].map((th) => th.getBoundingClientRect())
    return {
      topmost: hit === a || a.contains(hit),
      clearOfPinned: pinned.every((r) => b.right <= r.left + 0.5 || b.left >= r.right - 0.5),
      inside: b.left >= left - 0.5 && b.right <= left + sc.clientWidth + 0.5,
      scrollLeft: sc.scrollLeft,
    }
  })
