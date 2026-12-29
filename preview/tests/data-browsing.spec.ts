import { expect, test, type Locator, type Page } from "@playwright/test"

import type { HeldFilter } from "../src/data/data-browsing/company-server"
import { customers } from "../src/data/data-display/customers"
import { clickAccepted, openedOverlay, pressedInside, pressScrollTops, recordPress, settledBox } from "./helpers"
import { collectPageErrors } from "./page-errors"

// Patterns / Data Browsing（Search & Filter、List & Detail、Bulk Actions、View Switching、Data States）の検品。
// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
// 模擬のサーバーは window.__fdBrowseServer で設定する（応答の時間、失敗、件数の有無、一括操作の結果）。
collectPageErrors(test)

const fmt = (n: number) => n.toLocaleString("ja-JP")
const docPages = ["search-filter", "list-detail", "bulk-actions", "view-switching", "data-states"]
// 資料のページ（catalog の名前）と、検証画面の顧客の一覧の h1 の名前
const headings: Record<string, string> = {
  "search-filter": "Search & Filter",
  "list-detail": "List & Detail",
  "bulk-actions": "Bulk Actions",
  "view-switching": "View Switching",
  "data-states": "Data States",
  "browsing-app?page=customers": "顧客",
}
const box = async (l: Locator) => (await l.boundingBox())!
const tabKey = (page: Page) => (page.context().browser()?.browserType().name() === "webkit" ? "Alt+Tab" : "Tab")

type Server = NonNullable<Window["__fdBrowseServer"]>
const server = <T,>(page: Page, fn: (s: Server) => T) =>
  page.evaluate((src) => new Function("s", `return (${src})(s)`)(window.__fdBrowseServer), fn.toString()) as Promise<T>
const requests = (page: Page, kind: string) => server(page, (s) => s.requests).then((r) => r.filter((x) => x.kind === kind))
// 応答の保留と解放。順序が結果を決める検品は、応答の時間や操作の速さを前提にせず、テストの側で順序を決める。
// hold の間に受け付けた要求は、release まで応答しない（AbortSignal も無視する）。release は、応答を受け取った処理と描画が終わってから戻る。
type HoldKind = "list" | "detail" | "bulk"
const hold = (page: Page, kind: HoldKind, on = true) =>
  page.evaluate(([k, v]) => void (window.__fdBrowseServer!.hold[k] = v), [kind, on] as const)
const heldCount = (page: Page, filter: HeldFilter = {}) =>
  page.evaluate(
    (f) =>
      window.__fdBrowseServer!.held.filter(
        (h) => (f.kind === undefined || h.kind === f.kind) && (f.workspace === undefined || h.workspace === f.workspace) && (f.key === undefined || h.key === f.key)
      ).length,
    filter
  )
const release = (page: Page, filter: HeldFilter = {}) => page.evaluate((f) => window.__fdBrowseServer!.release(f), filter)
// 保留した応答を、失敗として返す（要求の時点の failNext では、StrictMode の 2 回目の要求を失敗させられないため）
const releaseFailed = (page: Page, filter: HeldFilter = {}) => page.evaluate((f) => window.__fdBrowseServer!.release(f, { fail: true }), filter)

const list = (page: Page) => page.getByTestId("app-list")
const rows = (page: Page) => list(page).locator("tbody tr[data-row-id]")
const count = (page: Page) => page.getByTestId("app-list-count")
const search = (page: Page) => page.getByTestId("app-list-search")
const sheet = (page: Page) => page.getByTestId("company-detail")
const pager = (page: Page) => list(page).getByRole("navigation", { name: "ページ送り" })
const main = (page: Page) => page.getByTestId("browsing-main")

async function openApp(page: Page, query = "", { fast = true } = {}) {
  await page.goto(`/#/browsing-app?page=customers${query}`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  if (fast) await server(page, (s) => Object.assign(s.latency, { list: 60, detail: 60, activity: 60, update: 60, bulk: 120 }))
  await expect(rows(page).first().or(list(page).locator("[data-slot=empty]"))).toBeVisible()
}

// 契約状況の条件を選ぶ。デスクトップは常に表示した Select（即時適用）、モバイルは Drawer の中（まとめて適用）。
async function selectStatus(page: Page, label: string) {
  if (page.viewportSize()!.width >= 768) {
    await page.getByTestId("app-list-status").click()
    await page.getByRole("option", { name: label, exact: true }).click({ scroll: "none" })
    return
  }
  await page.getByTestId("app-list-more").click()
  const drawer = page.getByTestId("app-list-filters")
  await openedOverlay(drawer)
  await drawer.getByRole("combobox", { name: "契約状況" }).click()
  await page.getByRole("option", { name: label, exact: true }).click({ scroll: "none" })
  await drawer.getByRole("button", { name: "適用する" }).click()
  await expect(drawer).toBeHidden()
}

const rowCheckbox = (page: Page, i: number) => rows(page).nth(i).getByRole("checkbox")

// 「起きないこと」の確認に使う。固定の時間を待たず、イベントの処理と描画（React の Scheduler の MessageChannel のタスク、
// 効果、次の 2 フレーム）が終わった後の状態を見る。
async function settle(page: Page) {
  for (let i = 0; i < 2; i++)
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const c = new MessageChannel()
          c.port1.onmessage = () => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          c.port2.postMessage(null)
        })
    )
}

// ------------------------------------------------------------------ 資料のページ
test.describe("Data Browsing pages", { tag: "@webkit" }, () => {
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
      // 比較の見本は操作の対象にしない（inert）
      for (const mock of await page.locator("figure [inert]").all()) expect(await mock.evaluate((el) => (el as HTMLElement).inert)).toBe(true)
    })
  }

  test("320px and 2560px: pages and the app do not scroll horizontally", async ({ page, isMobile }) => {
    test.skip(isMobile, "画面の幅を変えて確かめる")
    for (const width of [320, 2560]) {
      await page.setViewportSize({ width, height: 900 })
      for (const id of [...docPages, "browsing-app?page=customers"]) {
        // 2 ページ目以降は hash だけの移動で、goto は新しいページの描画を待たずに終わる。前のページを測らないよう、
        // そのページの h1 を名前で待つ
        await page.goto(`/#/${id}`)
        await expect(page.getByRole("heading", { level: 1, name: headings[id], exact: true })).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${id} at ${width}`).toBe(true)
      }
    }
  })
})

// ------------------------------------------------------------------ Search & Filter
test.describe("Search & Filter", () => {
  test("debounce: a burst of typing sends one request with the final text", async ({ page }) => {
    await openApp(page)
    const before = (await requests(page, "list")).length
    await search(page).pressSequentially("Northwind", { delay: 40 })
    await expect(count(page)).toHaveText(/件$/)
    await expect.poll(async () => (await requests(page, "list")).length).toBe(before + 1)
    const last = (await requests(page, "list")).at(-1)!
    expect(JSON.parse(last.key).search).toBe("Northwind")
    await expect(rows(page).first()).toContainText("Northwind")
  })

  test("IME: no search while composing; the committed text is searched", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "CDP（Chromium のみ）で IME を再現するため")
    // 変換中に検索の遅延（300ms）が過ぎても要求しないことを、時計を進めて確かめる（固定の時間を待たない）
    await page.clock.install()
    await openApp(page)
    const before = (await requests(page, "list")).length
    await search(page).focus()
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.imeSetComposition", { text: "あおば", selectionStart: 3, selectionEnd: 3 })
    await page.clock.runFor(600)
    await settle(page)
    expect((await requests(page, "list")).length).toBe(before)
    await cdp.send("Input.insertText", { text: "青葉" })
    await expect.poll(async () => (await requests(page, "list")).map((r) => JSON.parse(r.key).search)).toContain("青葉")
    expect((await requests(page, "list")).map((r) => JSON.parse(r.key).search)).not.toContain("あおば")
  })

  test("input value vs applied search, and a stale response does not overwrite the newer result", async ({ page }) => {
    const clockStart = new Date("2026-11-02T09:00:00+09:00").getTime()
    await page.clock.install({ time: clockStart })
    await page.goto("/#/search-filter")
    const demo = page.getByTestId("sf-search-state")
    const input = page.getByTestId("sf-search-input")
    await expect(input).toBeVisible()
    await expect(demo.getByTestId("sf-result")).toContainText("「」の結果")
    await page.clock.pauseAt(clockStart + 60_000)
    // 「朝」（1 文字：応答 1500ms）を適用させてから、「朝日」（2 文字：応答 150ms）に変える。
    // 模擬の要求は中止に従わないため、古い「朝」の応答も後から届く。届いても表示しないこと（要求ごとの番号の判定）を確かめる。
    await page.evaluate(() => ((window as unknown as { __fdStaleResponses: string[] }).__fdStaleResponses = []))
    await input.fill("朝")
    await expect(demo.getByTestId("sf-applied-value")).toHaveText("（空）")
    await expect(demo.getByTestId("sf-input-value")).toHaveText("朝")
    await page.clock.runFor(299)
    await expect(demo.getByTestId("sf-applied-value")).toHaveText("（空）")
    await page.clock.runFor(1)
    await expect(demo.getByTestId("sf-applied-value")).toHaveText("朝")
    await page.clock.resume()
    await input.fill("朝日")
    await expect(demo.getByTestId("sf-result")).toContainText("「朝日」の結果")
    await expect.poll(() => page.evaluate(() => (window as unknown as { __fdStaleResponses: string[] }).__fdStaleResponses)).toContain("朝")
    const responses = await page.evaluate(() => (window as unknown as { __fdStaleResponses: string[] }).__fdStaleResponses)
    expect(responses.indexOf("朝")).toBeGreaterThan(responses.indexOf("朝日"))
    await expect(demo.getByTestId("sf-result")).toContainText("「朝日」の結果")
    // クライアント側の軽い検索は待たない
    await demo.getByRole("radio", { name: /クライアント側/ }).check()
    await input.fill("青葉")
    await expect(demo.getByTestId("sf-applied-value")).toHaveText("青葉", { timeout: 250 })
  })

  test("immediate filters reset to page 1 and sync to the URL (without the search text)", async ({ page }) => {
    await openApp(page)
    await pager(page).getByRole("button", { name: "次へ" }).click()
    await expect(page).toHaveURL(/p=2/)
    await search(page).fill("株式会社")
    await selectStatus(page, "契約中")
    await expect(page).toHaveURL(/status=active/)
    await expect(page).not.toHaveURL(/p=2/)
    expect(page.url()).not.toContain(encodeURIComponent("株式会社"))
    await expect(pager(page).locator("[aria-current=page]")).toHaveText("1")
    await expect(rows(page).first().locator("td").nth(2)).toContainText("契約中")
  })

  test("batch filters: Escape discards the draft; apply reflects it; chips show only hidden conditions", async ({ page, isMobile }) => {
    test.skip(isMobile, "デスクトップの Sheet（モバイルは Drawer で別に確かめる）")
    await openApp(page)
    const more = page.getByTestId("app-list-more")
    await more.click()
    const filters = page.getByTestId("app-list-filters")
    await openedOverlay(filters)
    await filters.getByRole("checkbox", { name: "関東" }).click()
    await page.keyboard.press("Escape")
    await expect(filters).toBeHidden()
    await expect(page.getByTestId("app-list-applied")).toHaveCount(0)
    await more.click()
    await openedOverlay(filters)
    await expect(filters.getByRole("checkbox", { name: "関東" })).not.toBeChecked()
    await filters.getByRole("checkbox", { name: "関東" }).click()
    await filters.getByRole("checkbox", { name: "近畿" }).click()
    await page.getByTestId("app-list-apply").click()
    await expect(more).toHaveText(/その他の条件（2）/)
    const applied = page.getByTestId("app-list-applied")
    await expect(applied.getByRole("button", { name: "地域：関東の条件を解除" })).toBeVisible()
    // 常時表示している条件は Chip に重複させない
    await selectStatus(page, "契約中")
    await expect(applied.getByRole("button", { name: /契約状況/ })).toHaveCount(0)
    // 個別の解除
    await applied.getByRole("button", { name: "地域：関東の条件を解除" }).click()
    await expect(applied.getByRole("button", { name: "地域：近畿の条件を解除" })).toBeVisible()
    await expect(applied.getByRole("button", { name: /関東/ })).toHaveCount(0)
    await expect(page).toHaveURL(/regions=%E8%BF%91%E7%95%BF/)
  })

  test("clear all: the label tells whether the search text is included; focus moves to the search box", async ({ page }) => {
    await openApp(page)
    await search(page).fill("株式会社")
    const clear = page.getByTestId("app-list-clear")
    await expect(clear).toHaveText("検索語と条件をすべて解除")
    await clear.click()
    await expect(search(page)).toHaveValue("")
    await expect(search(page)).toBeFocused()
    await expect(page.getByTestId("app-list-applied")).toHaveCount(0)
    await expect(count(page)).toHaveText(`${fmt(customers.length)}件`)
  })

  test("count: exact total, unknown total (no invented number), and stale count while refreshing", async ({ page }) => {
    await openApp(page)
    await expect(count(page)).toHaveText(`${fmt(customers.length)}件`)
    await server(page, (s) => {
      s.countMode = "unknown"
      s.hold.list = true
    })
    await selectStatus(page, "契約中")
    // 再取得中の件数は、新しい条件の結果と区別する（応答を保留している間に確かめる）
    await expect(count(page)).toHaveAttribute("data-stale", "true")
    await expect(page.getByTestId("app-list-announce")).toHaveText("")
    await expect.poll(() => heldCount(page, { kind: "list" })).toBeGreaterThan(0)
    await hold(page, "list", false)
    await release(page, { kind: "list" })
    await expect(count(page)).toHaveText("1〜20件目を表示中")
    await expect(count(page)).not.toHaveAttribute("data-stale")
    await expect(pager(page)).not.toContainText("/")
  })

  test("failure and retry", async ({ page }) => {
    await openApp(page)
    await server(page, (s) => (s.failNext.list = true))
    await selectStatus(page, "休止中")
    await expect(list(page).getByRole("alert")).toContainText("顧客の一覧を取得できませんでした")
    await expect(count(page)).toHaveText("件数を取得できませんでした")
    await list(page).getByRole("button", { name: "再試行" }).click()
    await expect(rows(page).first()).toContainText("休止中")
  })

  test("mobile: conditions are in a Drawer with apply", async ({ page, isMobile }) => {
    test.skip(!isMobile, "モバイルの表示")
    await openApp(page)
    await expect(page.getByTestId("app-list-status")).toHaveCount(0)
    await page.getByTestId("app-list-more").click()
    const drawer = page.getByTestId("app-list-filters")
    await openedOverlay(drawer)
    await expect(drawer).toBeVisible()
    await expect(drawer.getByText("契約状況", { exact: true })).toBeVisible()
    await drawer.getByRole("checkbox", { name: "九州・沖縄" }).click()
    await drawer.getByRole("button", { name: "適用する" }).click()
    await expect(page.getByTestId("app-list-more")).toHaveText(/条件（1）/)
    await expect(page.getByRole("button", { name: "地域：九州・沖縄の条件を解除" })).toBeVisible()
  })
})

// ------------------------------------------------------------------ List & Detail
test.describe("List & Detail", () => {
  test("row click opens the detail; checkbox, phone link, row menu and text selection do not", async ({ page, isMobile }) => {
    await openApp(page)
    // tel: のリンクの移動だけを止める（DataTable の判定より後の、window のバブリングで止める）
    await page.evaluate(() =>
      window.addEventListener("click", (e) => {
        if ((e.target as Element).closest?.("a[href^='tel:']")) e.preventDefault()
      })
    )
    await rowCheckbox(page, 1).click()
    await expect(sheet(page)).toBeHidden()
    if (!isMobile) {
      await rows(page).nth(1).getByRole("link").click()
      await expect(sheet(page)).toBeHidden()
    }
    await rows(page).nth(1).getByRole("button", { name: /の操作$/ }).click()
    await expect(page.getByRole("menuitem", { name: "顧客IDをコピー" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(sheet(page)).toBeHidden()
    if (!isMobile) {
      // 文字の選択（同じセルの中でドラッグ）
      const cell = rows(page).nth(2).locator("td").nth(3)
      const b = await box(cell)
      await page.mouse.move(b.x + 4, b.y + b.height / 2)
      await page.mouse.down()
      await page.mouse.move(b.x + b.width - 4, b.y + b.height / 2, { steps: 5 })
      await page.mouse.up()
      await expect(sheet(page)).toBeHidden()
    }
    await rows(page).nth(3).locator("td").nth(2).click()
    await expect(sheet(page)).toBeVisible()
    await expect(page.getByTestId("company-detail-title")).toHaveText(customers[3].company)
    await expect(rows(page).nth(3)).toHaveAttribute("aria-current", "true")
  })

  test("keyboard: open from the name button, close with Escape, focus returns", async ({ page, isMobile }) => {
    test.skip(isMobile, "ハードウェアキーボードの操作")
    await openApp(page)
    const trigger = rows(page).nth(0).getByRole("button", { name: customers[0].company, exact: true })
    await trigger.focus()
    await page.keyboard.press("Enter")
    await expect(sheet(page)).toBeVisible()
    await expect(page.getByTestId("company-detail-body")).toHaveAttribute("data-detail-id", customers[0].id)
    await page.keyboard.press("Escape")
    await expect(sheet(page)).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test("non-modal sheet: switch rows directly; a slow earlier detail never replaces the current one", async ({ page, isMobile }) => {
    test.skip(isMobile, "モバイルの Sheet は画面の幅で一覧を覆う")
    await openApp(page)
    // 先に開いた C-00001 の詳細の応答を、後で開いた C-00002 の応答より後に返す（順序はテストの側で決める）
    await hold(page, "detail")
    await rows(page).nth(0).getByRole("button", { name: customers[0].company, exact: true }).click()
    await openedOverlay(sheet(page))
    await expect.poll(() => heldCount(page, { kind: "detail", key: "C-00001" })).toBeGreaterThan(0)
    await rows(page).nth(1).getByRole("button", { name: customers[1].company, exact: true }).click()
    await expect(page.getByTestId("company-detail-title")).toHaveText(customers[1].company)
    await expect.poll(() => heldCount(page, { kind: "detail", key: "C-00002" })).toBeGreaterThan(0)
    expect(await release(page, { kind: "detail", key: "C-00002" })).toBeGreaterThan(0)
    await expect(page.getByTestId("company-detail-body")).toHaveAttribute("data-detail-id", "C-00002")
    // 古い C-00001 の応答が後から届いても、表示中の C-00002 を置き換えない
    await hold(page, "detail", false)
    expect(await release(page, { kind: "detail", key: "C-00001" })).toBeGreaterThan(0)
    await expect(page.getByTestId("company-detail-title")).toHaveText(customers[1].company)
    await expect(page.getByTestId("company-detail-body")).toHaveAttribute("data-detail-id", "C-00002")
    // 背景は暗くしない（非モーダル）
    await expect(page.locator("[data-slot=sheet-overlay]")).toHaveCount(0)
    // 前後の移動は一覧の順。表示中のページの外は無効
    await sheet(page).getByRole("button", { name: "次の顧客" }).click()
    await expect(page.getByTestId("company-detail-title")).toHaveText(customers[2].company)
    await rows(page).nth(19).getByRole("button", { name: customers[19].company, exact: true }).click()
    await expect(sheet(page).getByRole("button", { name: "次の顧客" })).toBeDisabled()
    await expect(sheet(page)).toContainText("580件中 20件目")
  })

  test("modal edit: unsaved changes ask to discard; save failure stays in the sheet; success updates", async ({ page }) => {
    await openApp(page)
    await rows(page).nth(0).getByRole("button", { name: customers[0].company, exact: true }).click()
    await openedOverlay(sheet(page))
    await expect(page.getByTestId("company-detail-body")).toHaveAttribute("data-detail-id", "C-00001")
    await sheet(page).getByRole("button", { name: "編集" }).click()
    const edit = page.getByTestId("company-edit")
    await openedOverlay(edit)
    await expect(edit).toBeVisible()
    await expect(page.locator("[data-slot=sheet-overlay]")).toBeVisible()
    await edit.getByTestId("company-edit-note").fill("検品のメモ")
    await page.keyboard.press("Escape")
    const discard = page.getByTestId("company-edit-discard")
    await expect(discard).toBeVisible()
    await discard.getByRole("button", { name: "編集を続ける" }).click()
    await expect(edit).toBeVisible()
    await server(page, (s) => (s.failNext.update = true))
    await edit.getByRole("button", { name: "保存する" }).click()
    await expect(page.getByTestId("company-edit-error")).toContainText("保存できませんでした")
    await expect(edit.getByTestId("company-edit-note")).toHaveValue("検品のメモ")
    await edit.getByRole("button", { name: "保存する" }).click()
    await expect(edit).toBeHidden()
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "保存しました" })).toBeVisible()
    await expect(sheet(page)).toContainText("検品のメモ")
  })

  test("detail page and back: conditions, page, scroll and focus are restored (link and browser back)", async ({ page, isMobile }) => {
    await openApp(page)
    await selectStatus(page, "契約中")
    await pager(page).getByRole("button", { name: "次へ" }).click()
    await expect(page).toHaveURL(/p=2/)
    await expect(pager(page).locator("[aria-current=page]")).toHaveText("2")
    await search(page).fill("")
    const target = rows(page).nth(8)
    const name = (await target.locator("[data-slot=data-table-row-trigger]").textContent())!.trim()
    await main(page).evaluate((el) => el.scrollTo({ top: 360 }))
    await expect.poll(() => main(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(300)
    const scrolled = await main(page).evaluate((el) => el.scrollTop)
    await target.getByRole("button", { name: /の操作$/ }).click()
    await page.getByRole("menuitem", { name: "詳細ページを開く" }).click({ scroll: "none" })
    await expect(page.getByTestId("company-page")).toBeVisible()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name)
    // Breadcrumb で戻る（一覧から開いたため、履歴を戻る）
    await page.getByTestId("company-page-back").click()
    await expect(pager(page).locator("[aria-current=page]")).toHaveText("2")
    await expect(page).toHaveURL(/status=active/)
    await expect(page.getByRole("button", { name, exact: true })).toBeFocused()
    expect(Math.abs((await main(page).evaluate((el) => el.scrollTop)) - scrolled)).toBeLessThan(80)
    // ブラウザの進む・戻る
    await page.goForward()
    await expect(page.getByTestId("company-page")).toBeVisible()
    await page.goBack()
    await expect(page.getByRole("button", { name, exact: true })).toBeFocused()
    void isMobile
  })

  test("when the row was deleted, focus moves to the row at the same position", async ({ page }) => {
    await openApp(page)
    const target = rows(page).nth(4)
    await target.getByRole("button", { name: /の操作$/ }).click()
    await page.getByRole("menuitem", { name: "詳細ページを開く" }).click({ scroll: "none" })
    await expect(page.getByTestId("company-page")).toBeVisible()
    await server(page, (s) => s.remove("hq", "C-00005"))
    await page.goBack()
    await expect(page.getByRole("button", { name: customers[5].company, exact: true })).toBeFocused()
    await expect(rows(page).nth(4)).toHaveAttribute("data-row-id", "C-00006")
  })

  test("detail page: a partial failure shows the rest and retries only that section", async ({ page }) => {
    await openApp(page)
    await server(page, (s) => (s.activityAlwaysFails = true))
    await page.goto("/#/browsing-app?page=customer&id=C-00002")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(customers[1].company)
    const error = page.getByTestId("company-activity-error")
    await expect(error).toBeVisible()
    await expect(error).toHaveAttribute("role", "alert")
    await expect(page.getByRole("heading", { name: "契約" })).toBeVisible()
    await server(page, (s) => (s.activityAlwaysFails = false))
    await error.getByRole("button", { name: "再試行" }).click()
    await expect(error).toBeHidden()
    await expect(page.getByTestId("company-activity").locator("li").first()).toBeVisible()
  })

  test("horizontal scroll cues: only toward hidden content, gone at the edge, follow the width", async ({ page }) => {
    await page.goto("/#/list-detail")
    const demo = page.getByTestId("ld-scroll-demo")
    const area = demo.locator("[data-slot=table-scroll-area]")
    const container = demo.locator("[data-slot=table-container]")
    await expect(area).toHaveAttribute("data-scroll-end", "true")
    await expect(area).not.toHaveAttribute("data-scroll-start")
    const cues = area.locator("[data-slot=table-scroll-cue]")
    expect(await cues.first().evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none")
    // スクロールバーは隠さない
    expect(await container.evaluate((el) => getComputedStyle(el).overflowX)).toBe("auto")
    await container.evaluate((el) => el.scrollTo({ left: el.scrollWidth }))
    await expect(area).toHaveAttribute("data-scroll-start", "true")
    await expect(area).not.toHaveAttribute("data-scroll-end")
    await page.getByRole("radio", { name: "640px" }).check()
    await page.getByRole("radio", { name: "幅いっぱい" }).check()
    // 手がかりの有無は、実際に横にスクロールできるかと一致する（幅いっぱいでは、デスクトップは収まり、モバイルは収まらない）
    await expect(demo).toHaveCSS("width", /px$/)
    const canScroll = await container.evaluate((el) => el.scrollLeft < el.scrollWidth - el.clientWidth - 1)
    await expect.poll(async () => (await area.getAttribute("data-scroll-end")) === "true").toBe(canScroll)
  })

  test("pinned name column stays while scrolling; the start cue sits at its edge; follows the sidebar", async ({ page, isMobile }) => {
    if (!isMobile) await page.setViewportSize({ width: 900, height: 900 })
    await openApp(page)
    const container = list(page).locator("[data-slot=table-container]")
    const area = list(page).locator("[data-slot=table-scroll-area]")
    await expect(list(page).locator("th[data-pinned=start]")).toHaveCount(2)
    const name = rows(page).nth(0).locator("td").nth(1)
    const before = await box(name)
    await container.evaluate((el) => el.scrollTo({ left: 200 }))
    await expect(area).toHaveAttribute("data-scroll-start", "true")
    expect(Math.abs((await box(name)).x - before.x)).toBeLessThan(1)
    const startCue = area.locator('[data-edge="start"]')
    expect(Math.abs((await box(startCue)).x - (before.x + before.width))).toBeLessThan(2)
    if (!isMobile) {
      const width = (await box(container)).width
      await page.getByTestId("sidebar-collapse").click()
      await expect.poll(async () => (await box(container)).width).toBeGreaterThan(width + 100)
      // 幅が変わった後も、手がかりは実際にスクロールできる方向と一致する
      await expect
        .poll(async () => (await area.getAttribute("data-scroll-end")) === "true")
        .toBe(await container.evaluate((el) => el.scrollLeft < el.scrollWidth - el.clientWidth - 1))
    }
  })
})

// ------------------------------------------------------------------ Bulk Actions
test.describe("Bulk Actions", () => {
  test("page selection, indeterminate, and selection across pages by ID", async ({ page }) => {
    await openApp(page)
    const header = list(page).getByRole("checkbox", { name: "このページの行をすべて選択" })
    await rowCheckbox(page, 0).click()
    await expect(header).toHaveAttribute("aria-checked", "mixed")
    await rowCheckbox(page, 1).click()
    await pager(page).getByRole("button", { name: "次へ" }).click()
    await expect(rows(page).first()).toHaveAttribute("data-row-id", "C-00021")
    await rowCheckbox(page, 0).click()
    const bar = list(page).locator("[data-slot=data-table-selection-bar]")
    await expect(bar).toContainText("3件を選択中")
    await expect(bar).toContainText("表示していない 2件を含む")
    // 条件を変えても、ID で選んだ行は残る
    await search(page).fill("株式会社")
    await expect(bar).toContainText("3件を選択中")
  })

  test("select all matching is a separate action, exclusions are counted, a condition change clears it with a notice", async ({ page }) => {
    await openApp(page)
    await list(page).getByRole("checkbox", { name: "このページの行をすべて選択" }).click()
    const bar = list(page).locator("[data-slot=data-table-selection-bar]")
    await expect(bar).toContainText("20件を選択中")
    await bar.getByRole("button", { name: `検索条件に一致する ${fmt(customers.length)}件をすべて選択` }).click()
    await expect(bar).toContainText(`検索条件に一致する ${fmt(customers.length)}件をすべて選択中`)
    await rowCheckbox(page, 0).click()
    await expect(bar).toContainText(`検索条件に一致する ${fmt(customers.length)}件のうち ${fmt(customers.length - 1)}件を選択中`)
    // 次のページの行も選ばれている
    await pager(page).getByRole("button", { name: "次へ" }).click()
    await expect(rowCheckbox(page, 0)).toBeChecked()
    await search(page).fill("株式会社")
    await expect(page.getByTestId("app-list-selection-notice")).toHaveText("検索条件を変更したため、検索結果全件の選択を解除しました")
    await expect(bar).toHaveCount(0)
  })

  test("detail viewing and bulk selection are independent", async ({ page, isMobile }) => {
    test.skip(isMobile, "モバイルの Sheet は一覧を覆う")
    await openApp(page)
    await rows(page).nth(0).getByRole("button", { name: customers[0].company, exact: true }).click()
    await rowCheckbox(page, 1).click()
    await expect(rows(page).nth(0)).toHaveAttribute("data-active", "true")
    await expect(rows(page).nth(0)).not.toHaveAttribute("data-state", "selected")
    await expect(rows(page).nth(1)).toHaveAttribute("data-state", "selected")
    await expect(rows(page).nth(1)).not.toHaveAttribute("data-active")
  })

  async function runOwnerChange(page: Page, owner = "田中 翔") {
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: owner }).click({ scroll: "none" })
  }

  test("all succeeded: selection cleared, result kept, undo offered; no double execution", async ({ page }) => {
    await openApp(page)
    await hold(page, "bulk")
    await rowCheckbox(page, 0).click()
    await rowCheckbox(page, 1).click()
    await runOwnerChange(page)
    // 実行中は操作のボタンを置かない（二重実行を防ぐ）。最後の応答を保留している間に確かめる
    await expect(list(page).locator("[data-slot=bulk-run-status]")).toBeVisible()
    await expect(page.getByTestId("app-list-bulk-owner")).toHaveCount(0)
    await expect(list(page).getByRole("progressbar")).toBeVisible()
    await expect.poll(() => heldCount(page, { kind: "bulk" })).toBe(1)
    await hold(page, "bulk", false)
    expect(await release(page, { kind: "bulk" })).toBe(1)
    // すべて完了：選択を解除し、Toast で知らせる（結果の Alert は出さない）。押したボタンが消えても、フォーカスは <body> に落ちない
    const toast = page.locator("[data-slot=toast]").filter({ hasText: "2件の担当者の変更が完了しました" })
    await expect(toast).toBeVisible()
    await expect(list(page).locator("[data-slot=bulk-result]")).toHaveCount(0)
    await expect(list(page).locator("[data-slot=data-table-selection-bar]")).toHaveCount(0)
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)
    expect((await requests(page, "bulk")).length).toBe(1)
    expect(await server(page, (s) => s.processed)).toEqual(["C-00001", "C-00002"])
    await expect(rows(page).nth(0).locator("td").nth(3)).toHaveText("田中 翔")
    // 元に戻す（一括操作と同じ実行の仕組みで、結果を確かめる）
    await clickAccepted(toast.getByRole("button", { name: "元に戻す" }))
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "担当者の変更の取り消しが完了しました" })).toBeVisible()
    await expect(rows(page).nth(0).locator("td").nth(3)).toHaveText(customers[0].owner)
  })

  test("the target is fixed when the run starts, even if selection and conditions change", async ({ page }) => {
    await openApp(page)
    await hold(page, "bulk")
    for (const i of [0, 1, 2]) await rowCheckbox(page, i).click()
    await runOwnerChange(page)
    await expect(list(page).locator("[data-slot=bulk-run-status]")).toBeVisible()
    // 実行中（応答を保留している間）に、選択と条件を変える
    await list(page).getByRole("button", { name: "選択を解除" }).click()
    await search(page).fill("株式会社")
    await expect.poll(() => heldCount(page, { kind: "bulk" })).toBe(1)
    expect(await release(page, { kind: "bulk" })).toBe(1)
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "3件の担当者の変更が完了しました" })).toBeVisible()
    expect(await server(page, (s) => s.processed)).toEqual(["C-00001", "C-00002", "C-00003"])
  })

  test("partial failure: failed rows stay selected, retry only the retryable failures", async ({ page }) => {
    await openApp(page)
    await server(page, (s) => (s.bulkMode = "partial"))
    for (let i = 0; i < 9; i++) await rowCheckbox(page, i).click()
    await runOwnerChange(page)
    const result = list(page).locator("[data-slot=bulk-result]")
    await expect(result).toContainText("9件のうち、6件の担当者の変更が完了しました")
    await expect(result).toHaveAttribute("role", "alert")
    await expect(result.locator("[data-slot=bulk-result-failed] li")).toHaveCount(3)
    await expect(result).toContainText("権限がありません")
    const bar = list(page).locator("[data-slot=data-table-selection-bar]")
    await expect(bar).toContainText("3件を選択中")
    await result.getByRole("button", { name: "失敗した 2件を再試行" }).click()
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "2件の担当者の変更が完了しました" })).toBeVisible()
    const last = JSON.parse((await requests(page, "bulk")).at(-1)!.key)
    expect(last).toMatchObject({ kind: "ids", ids: ["C-00003", "C-00006"] })
    // 成功した行は重複して実行しない
    const processed = await server(page, (s) => s.processed)
    expect(new Set(processed).size).toBe(processed.length)
    await expect(bar).toContainText("1件を選択中")
  })

  test("all failed keeps the selection; unknown results are not retried", async ({ page }) => {
    await openApp(page)
    await server(page, (s) => (s.bulkMode = "fail"))
    await rowCheckbox(page, 0).click()
    await rowCheckbox(page, 1).click()
    await runOwnerChange(page)
    const result = list(page).locator("[data-slot=bulk-result]")
    await expect(result).toContainText("2件の担当者の変更がすべて失敗しました")
    await expect(list(page).locator("[data-slot=data-table-selection-bar]")).toContainText("2件を選択中")
    await result.getByRole("button", { name: "結果を閉じる" }).click()
    await list(page).getByRole("button", { name: "選択を解除" }).click()

    await server(page, (s) => (s.bulkMode = "unknown"))
    for (const i of [4, 5, 6, 7]) await rowCheckbox(page, i).click()
    await runOwnerChange(page)
    await expect(result).toContainText("結果が不明")
    await expect(result.locator("[data-slot=bulk-result-unknown]")).toBeVisible()
    await expect(result.getByRole("button", { name: /再試行/ })).toHaveCount(0)
    await expect(result.getByRole("button", { name: "状態を確認" })).toBeVisible()
    await expect(list(page).locator("[data-slot=data-table-selection-bar]")).toHaveCount(0)
  })

  test("delete: Alert Dialog shows the target, count and irreversibility", async ({ page }) => {
    await openApp(page)
    await rowCheckbox(page, 0).click()
    await rowCheckbox(page, 1).click()
    await page.getByTestId("app-list-bulk-more").click()
    await page.getByRole("menuitem", { name: "削除" }).click({ scroll: "none" })
    const dialog = page.getByTestId("app-list-confirm-delete")
    await expect(dialog.getByRole("heading")).toHaveText("2件の顧客を削除しますか？")
    await expect(dialog).toContainText(customers[0].company)
    await expect(dialog).toContainText("元に戻せません")
    await dialog.getByRole("button", { name: "2件を削除する" }).click()
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "2件の削除が完了しました" })).toBeVisible()
    await expect(rows(page).first()).toHaveAttribute("data-row-id", "C-00003")
    await expect(page.locator(":focus")).not.toHaveCount(0)
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)
  })

  // 件数と ID が同じでも、示している名前が変わったら、確かめ直す
  test("delete: the name of a customer changes while confirming; an equal name that arrives again is not a change", { tag: "@webkit" }, async ({ page }) => {
    await openApp(page)
    await rowCheckbox(page, 0).click()
    await rowCheckbox(page, 1).click()
    await page.getByTestId("app-list-bulk-more").click()
    await page.getByRole("menuitem", { name: "削除" }).click({ scroll: "none" })
    const dialog = page.getByTestId("app-list-confirm-delete")
    const run = dialog.getByRole("button", { name: "2件を削除する" })
    await expect(run).toBeEnabled()
    // Dialog の後ろにある検品用の操作で、同じ条件で取得し直す
    const refetch = async () => {
      const before = (await requests(page, "list")).length
      await page.getByTestId("browsing-refetch").evaluate((e: HTMLElement) => e.click())
      await expect.poll(async () => (await requests(page, "list")).length).toBe(before + 1)
      await expect(list(page).locator("[data-slot=data-table] [aria-busy=true]")).toHaveCount(0)
    }
    await refetch()
    await expect(run).toBeEnabled()
    await expect(dialog.locator("[data-slot=confirm-action-changed]")).toHaveCount(0)
    await page.evaluate(async (path) => {
      const { companiesOf } = (await import(path)) as typeof import("../src/data/data-browsing/company-server")
      const [first] = companiesOf("hq")
      companiesOf("hq")[0] = { ...first, company: "変更後の会社" }
    }, "/src/data/data-browsing/company-server.ts")
    await refetch()
    await expect(dialog).toContainText("変更後の会社")
    await expect(run).toBeDisabled()
    await dialog.getByRole("button", { name: "変更後の内容を確かめました" }).click()
    await expect(run).toBeEnabled()
  })

  test("mobile: the bulk bar sits at the bottom with the safe area and hides neither rows nor pagination", async ({ page, isMobile }) => {
    test.skip(!isMobile, "モバイルの表示")
    await openApp(page)
    await rowCheckbox(page, 0).click()
    const bar = page.getByTestId("app-list-bottom-bar")
    await expect(bar).toBeVisible()
    const vh = page.viewportSize()!.height
    expect((await box(bar)).y + (await box(bar)).height).toBeLessThanOrEqual(vh + 1)
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--toast-offset-bottom"))).toMatch(/px$/)
    await main(page).evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
    // 固定の待機ではなく、末尾まで移動したことを確かめてから測る
    await expect.poll(() => main(page).evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop <= 1)).toBe(true)
    const p = await box(pager(page))
    expect(p.y + p.height).toBeLessThanOrEqual((await box(bar)).y + 1)
    // 状態の行には件数を残す
    await expect(count(page)).toBeVisible()
  })
})

// ------------------------------------------------------------------ View Switching
test.describe("View Switching", () => {
  const views = (page: Page) => page.getByRole("radiogroup", { name: "表示形式" })

  test("switch between table, kanban and calendar; search and selection are kept", async ({ page }) => {
    await openApp(page)
    await search(page).fill("株式会社")
    await expect(count(page)).not.toHaveText(`${fmt(customers.length)}件`)
    await rowCheckbox(page, 0).click()
    await views(page).getByRole("radio", { name: "カンバン" }).click()
    await expect(page.getByTestId("app-list-board")).toBeVisible()
    await expect(page).toHaveURL(/view=board/)
    await expect(search(page)).toHaveValue("株式会社")
    await expect(page.getByTestId("app-list-selection-kept")).toContainText("1件を選択中。一括操作は表で行えます。")
    const boardReq = (await requests(page, "list")).at(-1)!
    expect(boardReq.key).toContain("株式会社")
    await views(page).getByRole("radio", { name: "カレンダー" }).click()
    await expect(page.getByTestId("app-list-calendar")).toBeVisible()
    await page.getByTestId("app-list-selection-kept").getByRole("button", { name: "表に切り替える" }).click()
    await expect(list(page).locator("[data-slot=data-table-selection-bar]")).toContainText("1件を選択中")
    // 表示形式の切り替えはデータを変更しない
    expect((await requests(page, "update")).length + (await requests(page, "bulk")).length).toBe(0)
  })

  test("placement: directly above the data area, aligned to its right edge", async ({ page }) => {
    await openApp(page)
    const sw = await box(views(page))
    const area = await box(list(page).locator("[data-slot=table-scroll-area]"))
    expect(sw.y + sw.height).toBeLessThanOrEqual(area.y)
    expect(area.y - (sw.y + sw.height)).toBeLessThan(40)
    expect(Math.abs(sw.x + sw.width - (area.x + area.width))).toBeLessThan(2)
    // Page Header の操作の領域には置かない
    await expect(page.locator("[data-slot=page-header] [data-slot=view-switcher]")).toHaveCount(0)
  })

  test("view-specific state: table page and calendar month come back", async ({ page }) => {
    await openApp(page)
    await pager(page).getByRole("button", { name: "次へ" }).click()
    await views(page).getByRole("radio", { name: "カレンダー" }).click()
    await page.getByRole("button", { name: "次の月" }).click()
    await expect(page.getByRole("heading", { name: "2027年1月" })).toBeVisible()
    await views(page).getByRole("radio", { name: "表" }).click()
    await expect(pager(page).locator("[aria-current=page]")).toHaveText("2")
    await views(page).getByRole("radio", { name: "カレンダー" }).click()
    await expect(page.getByRole("heading", { name: "2027年1月" })).toBeVisible()
    await expect(page.getByTestId("app-list-calendar-range")).toContainText("表示期間の中だけ")
  })

  test("keyboard and names: one Tab stop, arrow keys select, checked state, icon-only names", async ({ page, isMobile }) => {
    test.skip(isMobile, "ハードウェアキーボードの操作")
    await page.goto("/#/view-switching")
    const group = page.getByRole("radiogroup", { name: "表示形式（ラベルあり）" })
    const table = group.getByRole("radio", { name: "表" })
    await table.focus()
    await page.keyboard.press("ArrowRight")
    await expect(group.getByRole("radio", { name: "カンバン" })).toBeFocused()
    await expect(group.getByRole("radio", { name: "カンバン" })).toHaveAttribute("aria-checked", "true")
    await page.keyboard.press("End")
    await expect(group.getByRole("radio", { name: "カレンダー" })).toBeChecked()
    await page.keyboard.press(tabKey(page))
    // 次の Tab は、同じグループの別の選択肢ではなく、次のグループへ移る
    await expect(page.getByRole("radiogroup", { name: "表示形式（アイコンだけ）" }).getByRole("radio", { name: "カレンダー" })).toBeFocused()
    const iconOnly = page.getByRole("radiogroup", { name: "表示形式（アイコンだけ）" })
    for (const n of ["表", "カンバン", "カレンダー"]) await expect(iconOnly.getByRole("radio", { name: n })).toHaveCount(1)
    await iconOnly.getByRole("radio", { name: "表" }).hover()
    await expect(page.locator("[data-slot=tooltip-content][data-open]")).toHaveText("表")
  })

  test("five views: per-view state (page, group, month) and the active record are kept", async ({ page }) => {
    await page.goto("/#/view-switching")
    const demo = page.getByTestId("vs-five")
    await demo.locator("tbody tr").nth(1).locator("td").nth(2).click()
    await expect(page.getByTestId("vs-five-active")).toContainText("選択中のレコード")
    const active = await page.getByTestId("vs-five-active").textContent()
    const trigger = demo.getByRole("button", { name: /表示形式/ })
    // 表示形式を切り替える。メニューは開いている間 document の scroll を止めるため、項目は scroll せずに押す（Issue #67）。
    // 押せずにメニューが開いたまま、または前の表示形式のままの場合を、ここで失敗させる（選択中のレコードは、切り替えなくても同じ）
    const switchTo = async (name: string) => {
      await trigger.click()
      const item = page.getByRole("menuitemradio", { name })
      await recordPress(item)
      await item.click({ scroll: "none" })
      // 押した位置と離した位置が項目の上にあり、押す間に文書が動いていない（Quality run 49335842650 の [mobile] では、
      // Playwright の scroll が文書の scrollTop を 1417 → 1198 → 1323 と動かし、メニューがトリガーの下と上を移って、カンバンを選べなかった）
      expect(await pressedInside(page)).toEqual([true, true])
      const [before, ...during] = (await pressScrollTops(page))!
      expect(during).toEqual([before, before])
      await expect(page.getByRole("menu", { name: "表示形式" })).toHaveCount(0)
      await expect(trigger).toHaveText(`表示形式：${name}`)
    }
    for (const name of ["リスト", "カード", "カンバン", "カレンダー", "表"]) {
      await switchTo(name)
      await expect(page.getByTestId("vs-five-active")).toHaveText(active!)
    }
    await switchTo("カンバン")
    await page.getByTestId("vs-group").click()
    await page.getByRole("option", { name: "担当者" }).click({ scroll: "none" })
    await expect(page.getByTestId("vs-group")).toHaveText(/担当者/)
    await switchTo("リスト")
    await switchTo("カンバン")
    await expect(page.getByTestId("vs-group")).toHaveText(/担当者/)
  })

  test("brand color does not paint the selected view; mobile uses icon-only and wraps", async ({ page, isMobile }) => {
    await page.goto("/#/view-switching")
    const selected = page.getByRole("radiogroup", { name: "表示形式（ラベルあり）" }).getByRole("radio", { checked: true })
    const before = await selected.evaluate((el) => getComputedStyle(el).backgroundColor)
    await page.getByRole("radio", { name: "紫" }).check()
    expect(await selected.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(before)
    if (isMobile) {
      await openApp(page)
      const radios = page.getByRole("radiogroup", { name: "表示形式" }).getByRole("radio")
      await expect(radios.first()).toHaveAccessibleName("表")
      await expect(radios.first().locator("span:not([aria-hidden])")).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    }
  })
})

// ------------------------------------------------------------------ Data States
test.describe("Data States", () => {
  test("first load: skeleton rows match the page size, appear only after 200ms, aria-busy", async ({ page }) => {
    await page.goto("/#/browsing-app?page=customers")
    await server(page, (s) => (s.hold.list = true))
    await page.getByTestId("browsing-controls").getByRole("button", { name: "一覧を作り直す" }).click()
    const reveal = list(page).locator("[data-slot=loading-reveal]")
    await expect(reveal).toHaveAttribute("data-loading", "true")
    await expect(list(page).locator("[data-slot=data-table-loading-row]")).toHaveCount(20)
    await expect(list(page).locator("table")).toHaveAttribute("aria-busy", "true")
    await expect(reveal).toHaveAttribute("data-revealed", "true")
    expect(await list(page).locator("[data-slot=data-table-loading-row] [data-slot=skeleton]").first().evaluate((el) => getComputedStyle(el).visibility)).toBe("visible")
    const loadingHeight = (await box(reveal)).height
    await hold(page, "list", false)
    expect(await release(page, { kind: "list" })).toBeGreaterThan(0)
    await expect(rows(page).first()).toBeVisible()
    const loadedHeight = (await box(reveal)).height
    // レイアウトシフト：読み込みの前後で領域の高さを大きく変えない
    expect(Math.abs(loadedHeight - loadingHeight) / loadedHeight).toBeLessThan(0.25)
  })

  test("a load under 200ms never shows the skeleton", async ({ page }) => {
    // 応答（100ms）と表示の開始（200ms）の順序を、時計を進めて確かめる（固定の時間を待たない）
    await page.clock.install()
    await page.goto("/#/data-states")
    const demo = page.getByTestId("ds-states")
    await expect(demo.getByTestId("ds-state-name")).toContainText("取得成功")
    await page.evaluate(() => {
      ;(window as unknown as { __revealed: boolean }).__revealed = false
      const el = document.querySelector("[data-testid=ds-region]")!
      new MutationObserver(() => {
        if (el.hasAttribute("data-revealed")) (window as unknown as { __revealed: boolean }).__revealed = true
      }).observe(el, { attributes: true })
    })
    await demo.getByRole("radio", { name: "短い（100ms）" }).check()
    await page.clock.runFor(300)
    await settle(page)
    await expect(demo.getByTestId("ds-state-name")).toContainText("取得成功")
    expect(await page.evaluate(() => (window as unknown as { __revealed: boolean }).__revealed)).toBe(false)
  })

  test("refreshing keeps rows, locks dependent operations immediately; announce only the settled count", async ({ page }) => {
    await openApp(page)
    await rowCheckbox(page, 0).click()
    await hold(page, "list")
    await selectStatus(page, "契約中")
    // 再取得の応答を保留している間に確かめる
    await expect(rows(page).first()).toBeVisible()
    await expect(list(page).locator("table")).toHaveAttribute("aria-busy", "true")
    await expect(rowCheckbox(page, 1)).toBeDisabled()
    await expect(list(page).locator("[data-slot=data-table-selection-disabled]")).toBeVisible()
    await expect(list(page).locator("[data-slot=data-refresh-indicator]")).toHaveAttribute("data-visible", "true")
    await expect(page.getByTestId("app-list-announce")).toHaveText("")
    await hold(page, "list", false)
    expect(await release(page, { kind: "list" })).toBeGreaterThan(0)
    await expect(rowCheckbox(page, 1)).toBeEnabled()
    await expect(list(page).locator("[data-slot=data-refresh-indicator]")).not.toHaveAttribute("data-visible")
  })

  test("refresh failure keeps the previous data and is distinguished from success", async ({ page }) => {
    await page.goto("/#/data-states")
    const demo = page.getByTestId("ds-states")
    await demo.getByRole("radio", { name: "再取得に失敗" }).check()
    await expect(demo.getByTestId("ds-state-name")).toContainText("取得成功")
    await demo.getByRole("button", { name: "最新の情報に更新" }).click()
    await expect(demo.getByTestId("ds-refresh-error")).toBeVisible()
    await expect(demo.getByTestId("ds-state-name")).toContainText("再取得の失敗")
    await expect(demo.locator("tbody tr[data-row-id]")).toHaveCount(6)
  })

  test("empty vs no results vs error vs forbidden", async ({ page }) => {
    await openApp(page, "&ws=new")
    const empty = list(page).locator("[data-slot=empty]")
    await expect(empty).toHaveAttribute("data-status", "empty")
    await expect(empty).toContainText("顧客はまだ登録されていません")
    // Page Header の「顧客を登録」と重複させない
    await expect(empty.getByRole("button")).toHaveCount(0)
    await page.goto("/#/browsing-app?page=customers")
    await search(page).fill("存在しない会社")
    await expect(list(page).locator("[data-slot=empty]")).toHaveAttribute("data-status", "no-results")
    await expect(list(page).locator("[data-slot=empty]").getByRole("button", { name: "検索語と条件をすべて解除" })).toBeVisible()
    await page.goto("/#/data-states")
    const demo = page.getByTestId("ds-states")
    await demo.getByRole("radio", { name: "権限がない" }).check()
    await expect(demo.getByRole("alert")).toContainText("権限がありません")
    await expect(demo.getByRole("alert").getByRole("button")).toHaveCount(0)
    await demo.getByRole("radio", { name: "取得失敗" }).check()
    await expect(demo.getByRole("alert").getByRole("button", { name: "再試行" })).toBeVisible()
  })

  test("partial failure and missing values: 0 is 0, missing is not 0", async ({ page }) => {
    await page.goto("/#/data-states")
    const partial = page.getByTestId("ds-partial")
    await expect(page.getByTestId("ds-sales-error")).toBeVisible()
    await expect(page.getByTestId("ds-sales")).toContainText("取得できません")
    await expect(partial).toContainText("328件")
    await expect(partial).toContainText("0円")
    await page.getByTestId("ds-sales-error").getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("ds-sales")).toContainText("4,820万円")
    const missing = page.getByTestId("ds-missing")
    await expect(missing.locator("tr", { hasText: "実際の 0" }).locator("td").nth(1)).toHaveText("0円")
    await expect(missing.locator("tr", { hasText: "未登録" }).locator("td").nth(1)).toHaveText("—未登録")
    await expect(missing.locator("tr", { hasText: "取得できない" }).locator("td").nth(1)).toHaveText("取得できません")
    await expect(missing.locator("tr", { hasText: "取得中" }).locator("[data-state=loading]")).toBeVisible()
  })

  test("real progress and cancel", async ({ page }) => {
    await page.goto("/#/data-states")
    const demo = page.getByTestId("ds-long")
    await demo.getByRole("button", { name: "580件の CSV を作成する" }).click()
    const bar = demo.getByRole("progressbar")
    await expect.poll(async () => Number(await bar.getAttribute("aria-valuenow"))).toBeGreaterThan(0)
    await demo.getByRole("button", { name: "作成を中止" }).click()
    await expect(demo.getByRole("status")).toContainText("中止しました")
  })

  test("account / workspace switch discards old data immediately", async ({ page }) => {
    await page.goto("/#/data-states")
    const list_ = page.getByTestId("ds-account-list")
    await expect(list_).toHaveAttribute("data-status", "ready")
    await page.getByTestId("ds-account-select").click()
    await page.getByRole("option", { name: "株式会社サンプル（九州支店）" }).click({ scroll: "none" })
    await expect(list_).toHaveAttribute("data-status", "loading")
    await expect(list_).not.toContainText("（四国）")
    await expect(list_).toContainText("九州・沖縄")

    await openApp(page)
    await rowCheckbox(page, 0).click()
    await hold(page, "list")
    await page.getByTestId("browsing-workspace").click()
    await page.getByRole("option", { name: "九州支店" }).click({ scroll: "none" })
    // 九州支店の応答を保留している間に、前のワークスペースの行と選択が残らないことを確かめる
    await expect.poll(() => heldCount(page, { kind: "list", workspace: "kyushu" })).toBeGreaterThan(0)
    await expect(rows(page)).toHaveCount(0)
    await expect(list(page).locator("[data-slot=data-table-selection-bar]")).toHaveCount(0)
    await hold(page, "list", false)
    await release(page, { kind: "list" })
    await expect(rows(page).first()).toHaveAttribute("data-row-id", /^K-/)
  })

  test("reduced motion: skeleton and refresh spinner do not animate", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    // 資料のページの見本は、固定の時間（最初の取得 600ms、「長い」3 秒）で応答する。最初の取得が終わる前に「長い」を選ぶと
    // 最初の読み込み（Skeleton）になり、終わった後では再取得（前のデータを残す）になる。操作の速さに依存しないよう、時計を止めて進める。
    const t0 = new Date("2026-11-02T09:00:00+09:00").getTime()
    await page.clock.install({ time: t0 })
    await page.clock.pauseAt(t0 + 1000)
    await page.goto("/#/data-states")
    const missing = page.getByTestId("ds-missing")
    const sk = missing.locator("[data-slot=skeleton]")
    expect(await sk.evaluate((el) => getComputedStyle(el).animationName)).toBe("none")
    await page.getByTestId("ds-states").getByRole("radio", { name: "長い（3 秒）" }).check()
    // 読み込みの表示は 200ms の後に出る。3 秒の応答の前まで進める
    await page.clock.runFor(400)
    const loadingSkeleton = page.getByTestId("ds-states").locator("[data-slot=data-table-loading-row] [data-slot=skeleton]").first()
    expect(await loadingSkeleton.evaluate((el) => getComputedStyle(el).animationName)).toBe("none")
    await page.clock.resume()
    // 再取得中の Spinner（DataRefreshIndicator）も回転しない
    await openApp(page)
    await hold(page, "list")
    await search(page).fill("株式会社")
    const spinner = list(page).locator("[data-slot=data-refresh-indicator] svg")
    await expect(list(page).locator("[data-slot=data-refresh-indicator]")).toHaveAttribute("data-visible", "true")
    expect(await spinner.evaluate((el) => getComputedStyle(el).animationName)).toBe("none")
    await hold(page, "list", false)
    await release(page, { kind: "list" })
  })
})

// ------------------------------------------------------------------ 独立したレビューの指摘の検品
test.describe("Review follow-ups", () => {
  test("switching the workspace during a run discards the run and its result; no selection is carried over", async ({ page }) => {
    await openApp(page)
    await server(page, (s) => {
      s.hold.bulk = true
      s.bulkMode = "partial"
    })
    for (let i = 0; i < 6; i++) await rowCheckbox(page, i).click()
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
    await expect(list(page).locator("[data-slot=bulk-run-status]")).toBeVisible()
    await expect.poll(() => heldCount(page, { kind: "bulk", workspace: "hq" })).toBe(1)
    await page.getByTestId("browsing-workspace").click()
    await page.getByRole("option", { name: "九州支店" }).click({ scroll: "none" })
    await expect(rows(page).first()).toHaveAttribute("data-row-id", /^K-/)
    // 本社営業部の実行の応答（部分的な失敗）を、切り替えの後で返す
    expect(await release(page, { kind: "bulk" })).toBe(1)
    await expect(list(page).locator("[data-slot=bulk-result]")).toHaveCount(0)
    await expect(list(page).locator("[data-slot=data-table-selection-bar]")).toHaveCount(0)
  })

  test("deleting every row of the last page moves back a page instead of showing an empty state", async ({ page }) => {
    await openApp(page, "&p=29")
    await expect(rows(page).first()).toHaveAttribute("data-row-id", "C-00561")
    await list(page).getByRole("checkbox", { name: "このページの行をすべて選択" }).click()
    await page.getByTestId("app-list-bulk-more").click()
    await page.getByRole("menuitem", { name: "削除" }).click({ scroll: "none" })
    await page.getByTestId("app-list-confirm-delete").getByRole("button", { name: /を削除する$/ }).click()
    await expect(rows(page).first()).toHaveAttribute("data-row-id", "C-00541")
    await expect(page).toHaveURL(/p=28/)
    await expect(rows(page)).toHaveCount(20)
    await expect(list(page).locator("[data-slot=empty]")).toHaveCount(0)
  })

  test("a rejected request for all matching rows keeps the selection and can run again", async ({ page }) => {
    await openApp(page)
    await list(page).getByRole("checkbox", { name: "このページの行をすべて選択" }).click()
    const bar = list(page).locator("[data-slot=data-table-selection-bar]")
    await bar.getByRole("button", { name: /をすべて選択$/ }).click()
    await server(page, (s) => (s.bulkMode = "request-fail"))
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
    const result = list(page).locator("[data-slot=bulk-result]")
    await expect(result).toContainText("担当者の変更を実行できませんでした")
    await expect(bar).toContainText(`検索条件に一致する ${fmt(customers.length)}件をすべて選択中`)
    await server(page, (s) => (s.bulkMode = "success"))
    await result.getByRole("button", { name: "もう一度実行" }).click()
    await expect(page.locator("[data-slot=toast]").filter({ hasText: `${fmt(customers.length)}件の担当者の変更が完了しました` })).toBeVisible()
    expect(await server(page, (s) => s.processed.length)).toBe(customers.length)
  })

  test("all matching with an unknown total: no invented count; a lost connection is not retried", async ({ page }) => {
    await openApp(page)
    await server(page, (s) => (s.countMode = "unknown"))
    await selectStatus(page, "試用中")
    await expect(count(page)).toHaveText("1〜20件目を表示中")
    await list(page).getByRole("checkbox", { name: "このページの行をすべて選択" }).click()
    const bar = list(page).locator("[data-slot=data-table-selection-bar]")
    await bar.getByRole("button", { name: "検索条件に一致するすべてのデータを選択" }).click()
    await expect(bar).toContainText("検索条件に一致するすべてのデータを選択中")
    await expect(bar).not.toContainText(/\d+件をすべて選択中/)
    await server(page, (s) => (s.bulkMode = "request-unknown"))
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
    const result = list(page).locator("[data-slot=bulk-result]")
    await expect(result).toContainText("担当者の変更の結果を確認できませんでした")
    await expect(result.getByRole("button", { name: /再試行|もう一度実行/ })).toHaveCount(0)
    await expect(result.getByRole("button", { name: "状態を確認" })).toBeVisible()
    await expect(bar).toHaveCount(0)
  })
})

// ------------------------------------------------------------------ v0.1 の最終調整の検品
// ほかのワークスペースの行（K- または C-）が、1 回の描画でも表示されたかを記録する。
async function watchRowPrefixes(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __fdSeenRows: string[] }
    w.__fdSeenRows = []
    const record = () => {
      for (const el of document.querySelectorAll<HTMLElement>("[data-testid=app-list] [data-row-id]")) w.__fdSeenRows.push(el.dataset.rowId!)
    }
    new MutationObserver(record).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-row-id"] })
  })
}
const seenRows = (page: Page) => page.evaluate(() => (window as unknown as { __fdSeenRows: string[] }).__fdSeenRows)

async function switchWorkspace(page: Page, name: string) {
  await page.getByTestId("browsing-workspace").click()
  await page.getByRole("option", { name }).click({ scroll: "none" })
}

test.describe("v0.1: scope boundaries and races", () => {
  test("A → B → A quickly: rows of the other workspace never appear, and the latest scope wins", async ({ page }) => {
    await openApp(page)
    await hold(page, "list")
    await switchWorkspace(page, "九州支店")
    await expect.poll(() => heldCount(page, { kind: "list", workspace: "kyushu" })).toBe(1)
    await expect(rows(page)).toHaveCount(0)
    await watchRowPrefixes(page)
    await switchWorkspace(page, "本社営業部")
    // 本社営業部の応答を先に返し、九州支店の要求の応答（AbortSignal を無視したもの）を後から返す
    await release(page, { kind: "list", workspace: "hq" })
    await hold(page, "list", false)
    await expect(rows(page).first()).toHaveAttribute("data-row-id", "C-00001")
    expect(await release(page, { kind: "list", workspace: "kyushu" })).toBe(1)
    // 九州支店の要求の応答が後から届いても、本社営業部の一覧を上書きしない
    expect((await seenRows(page)).filter((id) => id.startsWith("K-"))).toEqual([])
    await expect(rows(page).first()).toHaveAttribute("data-row-id", "C-00001")
  })

  test("switching the workspace while the table is not shown (enabled: false) does not show the old workspace's rows", async ({ page }) => {
    await openApp(page)
    await page.getByRole("radiogroup", { name: "表示形式" }).getByRole("radio", { name: "カンバン" }).click()
    const board = page.getByTestId("app-list-board")
    await expect(board).toBeVisible()
    // ワークスペースの選択欄（browsing-controls）はカンバンの下にあり、カンバンの最初の読み込みが終わると高さが変わって下へ動く。
    // 一覧を開いた後に動くと、一覧は画面の外の選択欄に合わせて置かれ、scroll しない click は候補に届かない（run 49390208020）。
    // 読み込みが終わるのを待ってから一覧を開く（verification-stability.md の規則 8）
    await expect(board).not.toHaveAttribute("aria-busy")
    await server(page, (s) => (s.latency.list = 600))
    await switchWorkspace(page, "九州支店")
    await watchRowPrefixes(page)
    await page.getByRole("radiogroup", { name: "表示形式" }).getByRole("radio", { name: "表" }).click()
    await expect(rows(page).first()).toHaveAttribute("data-row-id", /^K-/, { timeout: 4000 })
    expect((await seenRows(page)).filter((id) => id.startsWith("C-"))).toEqual([])
  })

  test("a run started in A and finished after A → B → A does not change state or show a toast", async ({ page }) => {
    // 順序はテストの側で決める（応答の時間や操作の速さを前提にしない）：
    // 1. A で一括操作を開始 2. 要求の開始を確認 3. 応答を保留 4. B へ切り替え 5. A へ戻る 6. 最初の A の応答を解放 7. 現在の状態が変わらないことを確認
    await openApp(page)
    await hold(page, "bulk")
    await rowCheckbox(page, 0).click()
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
    await expect.poll(() => heldCount(page, { kind: "bulk", workspace: "hq" })).toBe(1)
    expect((await requests(page, "bulk")).map((r) => r.workspace)).toEqual(["hq"])
    await expect(list(page).locator("[data-slot=bulk-run-status]")).toBeVisible()
    await switchWorkspace(page, "九州支店")
    await expect(rows(page).first()).toHaveAttribute("data-row-id", /^K-/)
    await switchWorkspace(page, "本社営業部")
    await expect(rows(page).first()).toHaveAttribute("data-row-id", "C-00001")
    await expect(list(page).locator("[data-slot=bulk-run-status]")).toHaveCount(0)
    // 最初の A の応答は、AbortSignal を無視して成功の結果を返す（サーバーでは処理が終わっている）
    expect(await release(page, { kind: "bulk" })).toBe(1)
    expect(await server(page, (s) => s.processed)).toEqual(["C-00001"])
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "完了しました" })).toHaveCount(0)
    await expect(list(page).locator("[data-slot=bulk-result]")).toHaveCount(0)
    await expect(list(page).locator("[data-slot=bulk-run-status]")).toHaveCount(0)
    await expect(list(page).locator("[data-slot=data-table-selection-bar]")).toHaveCount(0)
    // 対照：現在の A で始めた実行の応答は、同じ保留と解放で反映される（古い応答だけが無視されたことを示す）
    await rowCheckbox(page, 1).click()
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
    await expect.poll(() => heldCount(page, { kind: "bulk", workspace: "hq" })).toBe(1)
    expect(await release(page, { kind: "bulk" })).toBe(1)
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "1件の担当者の変更が完了しました" })).toBeVisible()
  })

  test("unmounting the list during a run: the late result does not show a toast or a result", async ({ page }) => {
    await openApp(page)
    await hold(page, "bulk")
    await rowCheckbox(page, 0).click()
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
    await expect(list(page).locator("[data-slot=bulk-run-status]")).toBeVisible()
    await expect.poll(() => heldCount(page, { kind: "bulk" })).toBe(1)
    await page.evaluate(() => (window.location.hash = "#/browsing-app?page=deals"))
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("商談")
    // 一覧を外した後で、実行の応答（成功）を返す
    expect(await release(page, { kind: "bulk" })).toBe(1)
    expect(await server(page, (s) => s.processed)).toEqual(["C-00001"])
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0)
  })

  test("same-condition refresh failure: rows stay visible, but dependent operations are blocked with the reason; the page is kept", async ({ page }) => {
    await openApp(page)
    await pager(page).getByRole("button", { name: "次へ" }).click()
    await expect(page).toHaveURL(/p=2/)
    await rowCheckbox(page, 0).click()
    await server(page, (s) => (s.failNext.list = true))
    await page.getByTestId("browsing-refetch").click()
    await expect(page.getByTestId("app-list-refresh-error")).toBeVisible()
    // 同じ条件の再取得では、現在のページを維持する
    await expect(page).toHaveURL(/p=2/)
    await expect(rows(page).first()).toHaveAttribute("data-row-id", "C-00021")
    await expect(rowCheckbox(page, 1)).toBeDisabled()
    await expect(rows(page).nth(1).getByRole("button", { name: /の操作$/ })).toBeDisabled()
    await expect(list(page).locator("[data-slot=data-table-selection-disabled]")).toHaveText("再取得するまで操作できません")
    await expect(page.getByTestId("app-list-bulk-owner")).toBeDisabled()
    // 削除を含むその他の一括操作も無効
    await expect(page.getByTestId("app-list-bulk-more")).toBeDisabled()
    await page.getByTestId("app-list-refresh-error").getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("app-list-refresh-error")).toBeHidden()
    await expect(rowCheckbox(page, 1)).toBeEnabled()
    await expect(page).toHaveURL(/p=2/)
  })
})

test.describe("v0.1: bulk result integrity and fixed targets", () => {
  test("missing, duplicated and unexpected results: not reported as all succeeded; the user is asked to check", async ({ page }) => {
    await openApp(page)
    await server(page, (s) => (s.bulkMode = "incomplete"))
    for (const i of [0, 1, 2]) await rowCheckbox(page, i).click()
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
    const result = list(page).locator("[data-slot=bulk-result]")
    await expect(result).toBeVisible()
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "完了しました" })).toHaveCount(0)
    const integrity = result.locator("[data-slot=bulk-result-integrity]")
    await expect(integrity).toContainText("重ねて 1件")
    // 対象ではない行は、名前（ID）を示し、変更された可能性を伝える
    await expect(integrity).toContainText("対象ではない行の結果を 1件受け取りました（X-99999）")
    await expect(integrity).toContainText("変更された可能性があります")
    // 結果が返らなかった行は、結果が不明な行の説明の中で 1 回だけ示す
    await expect(result.locator("[data-slot=bulk-result-unknown]")).toContainText("うち 1件は、結果が返されませんでした")
    await expect(result.getByText("「状態を確認」で確かめてから、必要な行だけをもう一度操作してください。")).toHaveCount(1)
    // 完了は 2 件（重複と対象外を数えない）、返らなかった 1 件は結果が不明
    await expect(result).toContainText("完了2件")
    await expect(result).toContainText("結果が不明1件")
    await expect(result.getByRole("button", { name: "状態を確認" })).toBeVisible()
    await expect(result.getByRole("button", { name: /再試行/ })).toHaveCount(0)
  })

  test("a result does not change a selection the user changed during the run", async ({ page }) => {
    await openApp(page)
    await server(page, (s) => {
      s.bulkMode = "partial"
      s.hold.bulk = true
    })
    for (const i of [2, 3]) await rowCheckbox(page, i).click()
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
    await expect(list(page).locator("[data-slot=bulk-run-status]")).toBeVisible()
    // 実行中（応答を保留している間）に選択を変える
    await list(page).getByRole("button", { name: "選択を解除" }).click()
    await rowCheckbox(page, 7).click()
    await expect(rowCheckbox(page, 7)).toBeChecked()
    await expect.poll(() => heldCount(page, { kind: "bulk" })).toBe(1)
    await hold(page, "bulk", false)
    expect(await release(page, { kind: "bulk" })).toBe(1)
    await expect(list(page).locator("[data-slot=bulk-result]")).toContainText("2件のうち、1件の担当者の変更が完了しました")
    // 失敗した C-00003 を新しい選択に戻さない。利用者が選んだ C-00008 だけが選択中
    await expect(rowCheckbox(page, 2)).not.toBeChecked()
    await expect(rowCheckbox(page, 7)).toBeChecked()
    await expect(list(page).locator("[data-slot=data-table-selection-bar]")).toContainText("1件を選択中")
    // 再試行は、実行したときの対象と操作の内容（担当者：田中 翔）で行う
    await list(page).locator("[data-slot=bulk-result]").getByRole("button", { name: "失敗した 1件を再試行" }).click()
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "1件の担当者の変更が完了しました" })).toBeVisible()
    const last = JSON.parse((await requests(page, "bulk")).at(-1)!.key)
    expect(last).toMatchObject({ kind: "ids", ids: ["C-00003"] })
    await expect(rows(page).nth(2).locator("td").nth(3)).toHaveText("田中 翔")
  })

  test("the query of an all-matching run is fixed when it starts", async ({ page }) => {
    await openApp(page)
    await selectStatus(page, "休止中")
    await list(page).getByRole("checkbox", { name: "このページの行をすべて選択" }).click()
    await list(page).locator("[data-slot=data-table-selection-bar]").getByRole("button", { name: /をすべて選択$/ }).click()
    await hold(page, "bulk")
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
    await expect(list(page).locator("[data-slot=bulk-run-status]")).toBeVisible()
    // 実行中（応答を保留している間）に条件を変える
    await selectStatus(page, "契約中")
    await expect.poll(() => heldCount(page, { kind: "bulk" })).toBe(1)
    expect(await release(page, { kind: "bulk" })).toBe(1)
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "の担当者の変更が完了しました" })).toBeVisible()
    const target = JSON.parse((await requests(page, "bulk")).at(-1)!.key)
    expect(target.kind).toBe("query")
    expect(target.query.filters.status).toBe("paused")
    const paused = customers.filter((c) => c.status === "paused").map((c) => c.id)
    expect((await server(page, (s) => s.processed)).sort()).toEqual(paused.sort())
  })
})

test.describe("v0.1: layout", () => {
  test("kanban: horizontal cues only toward hidden columns, gone at the edge; cards stay clickable", async ({ page, isMobile }) => {
    if (!isMobile) await page.setViewportSize({ width: 900, height: 900 })
    await openApp(page)
    await page.getByRole("radiogroup", { name: "表示形式" }).getByRole("radio", { name: "カンバン" }).click()
    const area = page.getByTestId("app-list-board-scroll")
    const scroller = area.locator("[data-slot=horizontal-scroll-container]")
    await expect(page.getByTestId("app-list-board-trial").locator("[data-row-id]").first()).toBeVisible()
    await expect(area).toHaveAttribute("data-scroll-end", "true")
    await expect(area).not.toHaveAttribute("data-scroll-start")
    expect(await area.locator("[data-slot=table-scroll-cue]").first().evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none")
    expect(await scroller.evaluate((el) => getComputedStyle(el).overflowX)).toBe("auto")
    await scroller.evaluate((el) => el.scrollTo({ left: el.scrollWidth }))
    await expect(area).toHaveAttribute("data-scroll-start", "true")
    await expect(area).not.toHaveAttribute("data-scroll-end")
    // 影の下のカードも押せる（右端の列の最初のカード）
    await page.getByTestId("app-list-board-cancelled").locator("[data-row-id] button").first().click()
    await expect(page.getByTestId("company-detail")).toBeVisible()
  })

  test("date range in the filter sheet: start and end inputs have the same width; wide areas keep one row", async ({ page, isMobile }) => {
    test.skip(isMobile, "デスクトップの Sheet（狭い領域）と、資料のページ（広い領域）を比べる")
    await openApp(page)
    await page.getByTestId("app-list-more").click()
    const sheet = page.getByTestId("app-list-filters")
    await expect(sheet.locator("[data-slot=date-range-from]")).toBeVisible()
    // Sheet の開く動きが終わってから測る
    await settledBox(sheet)
    const from = await box(sheet.locator("[data-slot=date-range-from]"))
    const to = await box(sheet.locator("[data-slot=date-range-to]"))
    expect(Math.abs(from.width - to.width)).toBeLessThan(1)
    expect(Math.abs(from.x - to.x)).toBeLessThan(1)
    // hash だけの移動で、goto は資料のページの描画を待たずに終わる。前の画面の Sheet の中の期間の入力（同じ data-slot）を
    // 測らないよう、資料のページの h1 を名前で待つ
    await page.goto("/#/date-picker")
    await page.getByRole("heading", { level: 1, name: "Date Picker", exact: true }).waitFor()
    const picker = page.locator("[data-slot=date-range-picker]").first()
    const a = await box(picker.locator("[data-slot=date-range-from]"))
    const b = await box(picker.locator("[data-slot=date-range-to]"))
    expect(Math.abs(a.y - b.y)).toBeLessThan(1)
    expect(Math.abs(a.width - b.width)).toBeLessThan(1)
    await expect(picker.getByText("〜")).toBeVisible()
  })

  test("320px product screen: pagination fits inside the content, keeps every operation and 48px targets", async ({ page, isMobile }) => {
    test.skip(!isMobile, "指で操作する端末の 48px で確かめる")
    await page.setViewportSize({ width: 320, height: 800 })
    await openApp(page)
    const content = await box(page.locator("[data-slot=page-layout-content]"))
    const nav = pager(page)
    const n = await box(nav)
    expect(n.x + n.width).toBeLessThanOrEqual(content.x + content.width + 1)
    for (const name of ["最初のページ", "前へ", "次へ", "最後のページ"]) {
      const b = nav.getByRole("button", { name })
      await expect(b).toBeVisible()
      expect((await box(b)).height).toBeGreaterThanOrEqual(48)
    }
    await expect(nav.locator("[data-slot=pagination-compact-position]")).toContainText("29ページ中 1ページ目")
    await nav.getByRole("button", { name: "最後のページ" }).click()
    await expect(nav.locator("[data-slot=pagination-compact-position]")).toContainText("29ページ中 29ページ目")
    await expect(nav.getByRole("button", { name: "次へ" })).toBeDisabled()
    // 一覧の表示範囲の文字と表示件数も、領域の中に収まる
    const controls = await box(list(page).locator("[data-slot=pagination-controls]"))
    expect(controls.x + controls.width).toBeLessThanOrEqual(content.x + content.width + 1)
  })
})

test.describe("v0.1: re-review follow-ups", () => {
  test("undo after switching the workspace does not run against the new workspace", async ({ page }) => {
    await openApp(page)
    await rowCheckbox(page, 0).click()
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
    const toast = page.locator("[data-slot=toast]").filter({ hasText: "1件の担当者の変更が完了しました" })
    await expect(toast).toBeVisible()
    const before = (await requests(page, "bulk")).length
    await switchWorkspace(page, "九州支店")
    await expect(rows(page).first()).toHaveAttribute("data-row-id", /^K-/)
    await toast.getByRole("button", { name: "元に戻す" }).click()
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "別のワークスペースに切り替えたため、元に戻せません" })).toBeVisible()
    expect((await requests(page, "bulk")).length).toBe(before)
  })

  test("a rejected request for selected IDs: all failed, no integrity warning and no status check prompt", async ({ page }) => {
    await openApp(page)
    await server(page, (s) => (s.bulkMode = "request-fail"))
    await rowCheckbox(page, 0).click()
    await rowCheckbox(page, 1).click()
    await page.getByTestId("app-list-bulk-owner").click()
    await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
    const result = list(page).locator("[data-slot=bulk-result]")
    await expect(result).toContainText("2件の担当者の変更がすべて失敗しました")
    await expect(result.locator("[data-slot=bulk-result-integrity]")).toHaveCount(0)
    await expect(result.getByRole("button", { name: "状態を確認" })).toHaveCount(0)
    await expect(result.getByRole("button", { name: "失敗した 2件を再試行" })).toBeVisible()
    await expect(list(page).locator("[data-slot=data-table-selection-bar]")).toContainText("2件を選択中")
  })
})

// ------------------------------------------------------------------ 横断の検品（Patterns Integration Review）の指摘の検品
// Sidebar の項目を押す。モバイルは、Header のボタンで Sidebar（Sheet）を開いてから押す。
async function sidebarLink(page: Page, name: string) {
  if (page.viewportSize()!.width < 768) await page.locator("[data-slot=sidebar-trigger]").first().click()
  if (page.viewportSize()!.width < 768) await openedOverlay(page.locator("[data-slot=sidebar][data-mobile=true]"))
  await page.locator("[data-slot=sidebar]").getByRole("link", { name, exact: true }).click()
}
// 行の操作のメニューから、詳細ページを開く
async function openDetailPage(page: Page, row: Locator) {
  await row.getByRole("button", { name: /の操作$/ }).click()
  await page.getByRole("menuitem", { name: "詳細ページを開く" }).click({ scroll: "none" })
  await expect(page.getByTestId("company-page")).toBeVisible()
}

test.describe("Integration review: list restore and scope", () => {
  test("a record of another workspace is not restored: switch the workspace, leave, and go back", async ({ page }) => {
    await openApp(page)
    await openDetailPage(page, rows(page).nth(2))
    await page.goBack()
    await expect(rows(page).first()).toHaveAttribute("data-row-id", "C-00001")
    // 同じ履歴の項目のまま、ワークスペースを切り替える（履歴の項目のキーは変わらない）
    await switchWorkspace(page, "九州支店")
    await expect(rows(page).first()).toHaveAttribute("data-row-id", /^K-/)
    await expect(page).toHaveURL(/ws=kyushu/)
    await sidebarLink(page, "ホーム")
    await expect(page).toHaveURL(/page=home/)
    // 戻った後の一覧の取得を保留し、さらに失敗させる。保留の間も、失敗の後も、本社（HQ）の行と件数を表示しない
    await hold(page, "list")
    await page.goBack()
    await expect(page).toHaveURL(/page=customers&ws=kyushu/)
    await expect.poll(() => heldCount(page, { kind: "list", workspace: "kyushu" })).toBeGreaterThan(0)
    await expect(list(page).locator("tbody tr[data-row-id^='C-']")).toHaveCount(0)
    await expect(count(page)).toHaveText("読み込み中")
    await hold(page, "list", false)
    expect(await releaseFailed(page, { kind: "list" })).toBeGreaterThan(0)
    await expect(list(page).getByText("顧客の一覧を取得できませんでした")).toBeVisible()
    await expect(list(page).locator("tbody tr[data-row-id^='C-']")).toHaveCount(0)
    await expect(count(page)).toHaveText("件数を取得できませんでした")
  })

  test("the record keeps the fetch time and the selection (IDs only) of the same workspace", async ({ page }) => {
    await openApp(page)
    await rowCheckbox(page, 1).click()
    await rowCheckbox(page, 3).click()
    await openDetailPage(page, rows(page).nth(2))
    // 戻った後の同じ条件の再取得に失敗させる。記録した取得の時刻（HH:MM）を示し、「前回」としない
    await hold(page, "list")
    await page.goBack()
    await expect.poll(() => heldCount(page, { kind: "list" })).toBeGreaterThan(0)
    await hold(page, "list", false)
    expect(await releaseFailed(page, { kind: "list" })).toBeGreaterThan(0)
    await expect(page.getByTestId("app-list-refresh-error")).toContainText(/\d{2}:\d{2}の時点の内容を表示しています/)
    await expect(list(page).locator("[data-slot=data-table-selection-bar]")).toContainText("2件を選択中")
    await expect(rowCheckbox(page, 1)).toHaveAttribute("aria-checked", "true")
    await expect(rowCheckbox(page, 3)).toHaveAttribute("aria-checked", "true")
  })

  test("the sidebar opens the list fresh even when the list is shown; back restores each entry separately", async ({ page }) => {
    await openApp(page)
    await selectStatus(page, "契約中")
    await expect(page).toHaveURL(/status=active/)
    // URL は条件を適用した時点で変わる。件数は取得が終わってから変わるため、変わるのを待ってから読む
    await expect(count(page)).not.toHaveText(`${fmt(customers.length)}件`)
    const filtered = (await count(page).textContent())!
    await sidebarLink(page, "顧客")
    // 条件を持ち越さない新しい一覧（URL と表示の条件が一致する）
    await expect(page).not.toHaveURL(/status=/)
    await expect(count(page)).toHaveText(`${fmt(customers.length)}件`)
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
    // 新しい一覧で 2 ページ目から詳細を開き、戻る：この一覧の位置を復元する（前の一覧の記録を上書きしない）
    await pager(page).getByRole("button", { name: "次へ" }).click()
    await expect(page).toHaveURL(/p=2/)
    await expect(pager(page).locator("[aria-current=page]")).toHaveText("2")
    const name = (await rows(page).nth(1).locator("[data-slot=data-table-row-trigger]").textContent())!.trim()
    await openDetailPage(page, rows(page).nth(1))
    await page.goBack()
    await expect(pager(page).locator("[aria-current=page]")).toHaveText("2")
    await expect(page).not.toHaveURL(/status=/)
    await expect(page.getByRole("button", { name, exact: true })).toBeFocused()
    // さらに戻る：最初の一覧（契約中の条件）
    await page.goBack()
    await expect(page).toHaveURL(/status=active/)
    await expect(count(page)).toHaveText(filtered)
  })

  test("restoring never takes the focus or the scroll from a search box the user started using", async ({ page }) => {
    await openApp(page)
    await main(page).evaluate((el) => el.scrollTo({ top: 500 }))
    await expect.poll(() => main(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(400)
    const scrolled = await main(page).evaluate((el) => el.scrollTop)
    await openDetailPage(page, rows(page).nth(10))
    // 戻った後の取得し直しを保留する。保持していたデータを表示している間に、スクロールの位置だけを先に戻す
    await hold(page, "list")
    await page.goBack()
    await expect(rows(page).first()).toBeVisible()
    await expect.poll(() => heldCount(page, { kind: "list" })).toBeGreaterThan(0)
    await expect.poll(() => main(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(scrolled - 80)
    // 取得の途中で、利用者が検索欄を押す（スクロールの位置も変わる）。その後に同じ条件の結果が届いても、位置とフォーカスを戻さない
    await search(page).click()
    await expect(search(page)).toBeFocused()
    const userScroll = await main(page).evaluate((el) => el.scrollTop)
    await hold(page, "list", false)
    expect(await release(page, { kind: "list" })).toBeGreaterThan(0)
    await expect(list(page).locator("table")).not.toHaveAttribute("aria-busy", "true")
    await settle(page)
    await expect(search(page)).toBeFocused()
    expect(await main(page).evaluate((el) => el.scrollTop)).toBe(userScroll)
    await page.keyboard.type("Northwind")
    await expect(search(page)).toHaveValue("Northwind")
    await expect(search(page)).toBeFocused()
  })
})

test.describe("Integration review: count row layout", { tag: "@webkit" }, () => {
  // 幅ごとに test を分ける（1 つの test で 4 つの幅の文書を読み込むと、遅い環境で 30 秒の期限を超えるため）。
  // 各 test は、その幅で文書を読み込む（前の幅の選択と失敗の表示を残さない。読み込んだときの幅で決まる状態も、幅ごとに確かめる）
  for (const width of [1024, 1100, 1280, 1440]) {
    test(`selecting rows, selecting the page and a refresh failure do not change the row height or move the table (${width}px)`, async ({ page, isMobile }) => {
      test.skip(isMobile, "一括操作のバーを件数の行に置く幅で確かめる（モバイルは画面の下）")
      await page.setViewportSize({ width, height: 900 })
      await page.goto("about:blank")
      await openApp(page)
      const statusRow = page.getByTestId("app-list-status-row")
      const table = list(page).locator("[data-slot=table-scroll-area]")
      // 件数の行と表の位置は、同じ時点で並行に測る（それぞれが 2 フレーム続けて変わらなくなるまで待つ）
      const boxes = () => Promise.all([settledBox(statusRow), settledBox(table)])
      const [row0, table0] = await boxes()
      const base = { row: row0.height, top: table0.y }
      const same = async (label: string) => {
        const [row, area] = await boxes()
        expect(row.height, `${label} at ${width}`).toBe(base.row)
        expect(area.y, `${label} at ${width}`).toBe(base.top)
      }
      await rowCheckbox(page, 0).click()
      await expect(list(page).locator("[data-slot=data-table-selection-bar]")).toContainText("1件を選択中")
      await same("one row selected")
      await list(page).locator("thead").getByRole("checkbox").click()
      await expect(list(page).getByRole("button", { name: /件をすべて選択$/ })).toBeVisible()
      await same("page selected")
      // 表示形式の切り替えは、データ領域の直上・右端のまま
      const [sw, area] = await Promise.all([box(page.getByRole("radiogroup", { name: "表示形式" })), box(table)])
      expect(area.y - (sw.y + sw.height)).toBeGreaterThanOrEqual(0)
      expect(area.y - (sw.y + sw.height)).toBeLessThan(40)
      expect(Math.abs(sw.x + sw.width - (area.x + area.width))).toBeLessThan(2)
      // 同じ条件の再取得の失敗：警告を一覧の上に示す（その分は下がる）。件数の行の高さは変わらない
      await list(page).locator("thead").getByRole("checkbox").click()
      await rowCheckbox(page, 0).click()
      await server(page, (s) => (s.failNext.list = true))
      await page.getByTestId("browsing-refetch").click()
      await expect(page.getByTestId("app-list-refresh-error")).toBeVisible()
      await expect(list(page).locator("[data-slot=data-table-selection-disabled]")).toBeVisible()
      expect((await settledBox(statusRow)).height, `refresh failure at ${width}`).toBe(base.row)
    })
  }
})

test.describe("Integration review: browse data", () => {
  test("reload() is refreshing from the render that requested it (never ready with operations allowed)", async ({ page }) => {
    await page.goto("/#/data-states")
    const demo = page.getByTestId("ds-states")
    await expect(demo.getByTestId("ds-state-name")).toContainText("取得成功")
    await page.evaluate(() => (window.__fdBrowseCommits = []))
    await demo.getByRole("button", { name: "最新の情報に更新" }).click()
    await expect(demo.getByTestId("ds-state-name")).toContainText("再取得中")
    await expect(demo.getByTestId("ds-state-name")).toContainText("取得成功")
    const commits = await page.evaluate(() => window.__fdBrowseCommits!)
    // 押した後の最初の commit から refreshing（操作を受け付けない）。最後に ready に戻る
    expect(commits[0]).toEqual(expect.objectContaining({ status: "refreshing", canOperate: false }))
    const firstReady = commits.findIndex((c) => c.status === "ready")
    expect(firstReady).toBeGreaterThan(0)
    expect(commits.slice(0, firstReady).every((c) => !c.canOperate)).toBe(true)
    expect(commits.at(-1)).toEqual(expect.objectContaining({ status: "ready", canOperate: true }))
  })

  test("discardOnError: losing permission on a same-condition refresh discards the previous rows", async ({ page }) => {
    await page.goto("/#/data-states")
    const demo = page.getByTestId("ds-states")
    await demo.getByRole("radio", { name: "再取得で権限を失う" }).check()
    await expect(demo.getByTestId("ds-state-name")).toContainText("取得成功")
    await expect(demo.locator("tbody tr[data-row-id]")).toHaveCount(6)
    await demo.getByRole("button", { name: "最新の情報に更新" }).click()
    await expect(demo.getByTestId("ds-state-name")).toContainText("取得失敗")
    await expect(demo.getByText("この一覧を表示する権限がありません")).toBeVisible()
    await expect(demo.locator("tbody tr[data-row-id]")).toHaveCount(0)
    await expect(demo.getByTestId("ds-refresh-error")).toHaveCount(0)
    // 比較：通常の通信の失敗では、前の内容を残す（refreshFailed）
    await demo.getByRole("radio", { name: "再取得に失敗" }).check()
    await expect(demo.getByTestId("ds-state-name")).toContainText("取得成功")
    await demo.getByRole("button", { name: "最新の情報に更新" }).click()
    await expect(demo.getByTestId("ds-refresh-error")).toBeVisible()
    await expect(demo.locator("tbody tr[data-row-id]")).toHaveCount(6)
  })

  test("kanban and calendar show a same-condition refresh failure with the time of the shown data", async ({ page }) => {
    await openApp(page)
    for (const [name, id] of [["カンバン", "app-list-board"], ["カレンダー", "app-list-calendar"]] as const) {
      await page.getByRole("radiogroup", { name: "表示形式" }).getByRole("radio", { name }).click()
      const view = page.getByTestId(id)
      await expect(view).not.toHaveAttribute("aria-busy", "true")
      await server(page, (s) => (s.failNext.list = true))
      await page.getByTestId("browsing-refetch").click()
      await expect(page.getByTestId(`${id}-refresh-error`)).toContainText(/\d{2}:\d{2}の時点の内容を表示しています/)
      await page.getByTestId(`${id}-refresh-error`).getByRole("button", { name: "再試行" }).click()
      await expect(page.getByTestId(`${id}-refresh-error`)).toHaveCount(0)
    }
  })
})
