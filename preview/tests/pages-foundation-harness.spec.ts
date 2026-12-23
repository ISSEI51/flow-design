import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { openedOverlay } from "./helpers"
import { collectPageErrors } from "./page-errors"

// Pages の共通の基盤の、個別のプレビューの枠（ReferencePreview）とルーター（useReferenceRouter）の検品。
// 検品用の画面（#/pages-foundation-harness。route を接続した最小の例）で、後続の担当が使う経路を確かめる。
//   route の描画、URL の置き換え、移動の確認、戻る・進むの取り消しと再開、一覧の記録とスコープ、
//   利用者と組織の切り替え、セッションを失ったときの保護

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const BASE = "#/pages-foundation-harness"
const hashOf = (page: Page) => new URL(page.url()).hash

async function open(page: Page, hash = BASE) {
  await page.goto(`/${hash}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}

async function openEdit(page: Page) {
  await open(page)
  await page.getByTestId("harness-open-edit").click()
  await expect(page.getByTestId("harness-edit")).toBeVisible()
}

const dialog = (page: Page) => page.getByRole("alertdialog")

test.describe("preview frame and router", { tag: "@webkit" }, () => {
  test("opens the initial destination, writes it to the URL, and renders the connected route inside main", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("harness-list")).toBeVisible()
    // URL に移動先がない場合は、initial の URL に置き換える（履歴の項目は増やさない）
    expect(hashOf(page)).toBe(`${BASE}?route=data.list`)
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-route", "data.list")
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_hq")
    await expect(page.getByRole("main").getByTestId("harness-list")).toBeVisible()
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-arrival", "initial")
  })

  test("a destination in the URL is opened directly with its parameters", async ({ page }) => {
    await open(page, `${BASE}?route=data.detail&customerId=cus_0042`)
    await expect(page.getByTestId("harness-detail")).toHaveAttribute("data-customer", "cus_0042")
    // 直接開いた画面からの「戻る」は、一覧へ移動する（履歴を戻らない）
    await page.getByTestId("harness-back").click()
    await expect(page.getByTestId("harness-list")).toBeVisible()
    expect(hashOf(page)).toBe(`${BASE}?route=data.list`)
  })
})

test.describe("list records and arrival", () => {
  test("the record is restored only when coming back, not when the list is opened anew", async ({ page }) => {
    await open(page)
    await page.getByTestId("harness-search").fill("青葉")
    await page.getByTestId("harness-open-detail").click()
    await expect(page.getByTestId("harness-detail")).toBeVisible()
    // 戻る（アプリの中から開いた画面は、履歴を 1 つ戻る）：条件を復元する
    await page.getByTestId("harness-back").click()
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-arrival", "pop")
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-restored", "yes")
    await expect(page.getByTestId("harness-search")).toHaveValue("青葉")
    // ブラウザの進む・戻るでも、同じ履歴の項目の記録を復元する
    await page.goForward()
    await expect(page.getByTestId("harness-detail")).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId("harness-search")).toHaveValue("青葉")
    // 一覧を新しく開く（リンク）：新しい履歴の項目になり、前の記録を持ち越さない
    await page.getByTestId("harness-open-detail").click()
    await page.goBack()
    await page.getByTestId("harness-open-list").click()
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-arrival", "push")
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-restored", "no")
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-param-status", "archived")
    await expect(page.getByTestId("harness-search")).toHaveValue("")
    // 前の履歴の項目の記録は、上書きされていない
    await page.goBack()
    await expect(page.getByTestId("harness-search")).toHaveValue("青葉")
    // 検索語は、URL に書き出していない（履歴の項目の記録にだけ持つ）
    expect(decodeURIComponent(hashOf(page))).not.toContain("青葉")
  })

  test("a new history entry gets a new screen instance; replacing the parameters keeps the instance", async ({ page }) => {
    await open(page)
    const list = page.getByTestId("harness-list")
    const first = await list.getAttribute("data-instance")
    // 同じ履歴の項目のままの条件の変更（replaceParams）：画面を作り直さず、URL と params だけが変わる
    await page.getByTestId("harness-search").fill("東京")
    await page.getByTestId("harness-sync-url").click()
    await expect(list).toHaveAttribute("data-param-status", "all")
    // 来た経路（arrival）は、同じ画面の間は変わらない
    await expect(list).toHaveAttribute("data-arrival", "initial")
    await expect(list).toHaveAttribute("data-entry", "0")
    await expect(list).toHaveAttribute("data-instance", first!)
    await expect(page.getByTestId("harness-search")).toHaveValue("東京")
    expect(hashOf(page)).toBe(`${BASE}?route=data.list&status=all`)
    // 同じ route を新しい履歴の項目で開く：画面を作り直す（前の画面の状態を持ち越さない）
    await page.getByTestId("harness-open-list").click()
    await expect(list).toHaveAttribute("data-entry", "1")
    await expect(list).not.toHaveAttribute("data-instance", first!)
    await expect(list).toHaveAttribute("data-param-status", "archived")
    await expect(page.getByTestId("harness-search")).toHaveValue("")
    // 戻る：前の履歴の項目の URL の条件と、離れる直前の記録で、画面を作り直す
    await page.goBack()
    await expect(list).toHaveAttribute("data-entry", "0")
    await expect(list).toHaveAttribute("data-param-status", "all")
    await expect(page.getByTestId("harness-search")).toHaveValue("東京")
  })

  test("the layout outside the screen is kept while the screen is rebuilt for each history entry", async ({ page }) => {
    await open(page)
    const layout = page.getByTestId("harness-layout")
    const instance = await layout.getAttribute("data-instance")
    await expect(layout).toHaveAttribute("data-route", "data.list")
    await page.getByTestId("harness-open-edit").click()
    await expect(page.getByTestId("harness-edit")).toBeVisible()
    await expect(layout).toHaveAttribute("data-route", "data.edit")
    await page.goBack()
    await expect(page.getByTestId("harness-list")).toBeVisible()
    await page.getByTestId("harness-open-list").click()
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-entry", "1")
    // 画面は 3 回作り直されたが、外側の画面は同じまま
    await expect(layout).toHaveAttribute("data-instance", instance!)
    await expect(layout.getByRole("main")).toHaveCount(1)
  })

  // 進む方向の履歴の項目は、新しい項目を作るとブラウザが捨てる。同じ位置の新しい項目に、捨てた項目の記録を復元しない
  for (const how of ["a link", "a URL typed by the user"] as const) {
    test(`the record of a discarded forward entry is not restored into a new entry at the same position (opened by ${how})`, async ({ page }) => {
      await open(page)
      const list = page.getByTestId("harness-list")
      // 位置 0 と位置 1 の一覧に、それぞれ記録を作る
      await page.getByTestId("harness-search").fill("位置 0")
      await page.getByTestId("harness-open-list").click()
      await expect(list).toHaveAttribute("data-entry", "1")
      await page.getByTestId("harness-search").fill("古い位置 1")
      await page.getByTestId("harness-open-detail").click()
      await expect(page.getByTestId("harness-detail")).toBeVisible()
      await page.goBack()
      await expect(page.getByTestId("harness-search")).toHaveValue("古い位置 1")
      await page.goBack()
      await expect(page.getByTestId("harness-search")).toHaveValue("位置 0")
      // 位置 0 から、新しい位置 1 の項目を作る（古い位置 1 と位置 2 の項目は捨てられる）
      if (how === "a link") await page.getByTestId("harness-open-list").click()
      else await page.evaluate((hash) => (window.location.hash = hash), `${BASE}?route=data.list&status=archived`.slice(1))
      await expect(list).toHaveAttribute("data-entry", "1")
      await expect(list).toHaveAttribute("data-arrival", "push")
      await expect(page.getByTestId("harness-search")).toHaveValue("")
      // 新しい位置 1 の項目から、記録を書かずに離れて、戻る
      await page.getByTestId("harness-open-edit").click()
      await expect(page.getByTestId("harness-edit")).toBeVisible()
      await page.goBack()
      await expect(list).toHaveAttribute("data-entry", "1")
      await expect(list).toHaveAttribute("data-arrival", "pop")
      // 捨てた項目の記録（「古い位置 1」）を、復元していない
      await expect(list).toHaveAttribute("data-restored", "no")
      await expect(page.getByTestId("harness-search")).toHaveValue("")
    })
  }

  test("replacing a parameter keeps the screen; replacing the target rebuilds it in the same history entry", async ({ page }) => {
    await open(page, `${BASE}?route=data.detail&customerId=cus_0002`)
    const detail = page.getByTestId("harness-detail")
    const instance = await detail.getAttribute("data-instance")
    // 表示の状態（tab）：同じ画面のまま
    await page.getByTestId("harness-detail-tab").click()
    await expect(detail).toHaveAttribute("data-param-tab", "contracts")
    await expect(detail).toHaveAttribute("data-instance", instance!)
    expect(hashOf(page)).toBe(`${BASE}?route=data.detail&customerId=cus_0002&tab=contracts`)
    // 対象（customerId）：別の画面。同じ履歴の項目のまま、画面を作り直す（前の顧客の状態を持ち越さない）
    await page.getByTestId("harness-detail-other").click()
    await expect(detail).toHaveAttribute("data-customer", "cus_0003")
    await expect(detail).not.toHaveAttribute("data-instance", instance!)
    await expect(detail).toHaveAttribute("data-param-tab", "")
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-entry", "0")
    expect(hashOf(page)).toBe(`${BASE}?route=data.detail&customerId=cus_0003`)
  })

  test("after moving to another screen, the page is scrolled to the top and the focus is on the content", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 })
    await open(page)
    const bottom = page.getByTestId("harness-open-edit-bottom")
    await bottom.focus()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200)
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("harness-edit")).toBeVisible()
    // 新しい画面は、先頭から表示する（前の画面のスクロールの位置を持ち越さない）。フォーカスは、内容の先頭
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    await expect(page.getByRole("main")).toBeFocused()
    await expect(page.getByRole("heading", { level: 1, name: "検品用の編集" })).toBeInViewport()
    // フォーカスが main から離れると、main は Tab の対象にも、クリックでのフォーカスの対象にも残らない
    await page.keyboard.press("Tab")
    await expect(page.getByTestId("harness-input")).toBeFocused()
    await expect(page.getByRole("main")).not.toHaveAttribute("tabindex")
    // 戻る：枠は、スクロールもフォーカスも動かさない（ブラウザが位置を戻す。位置とフォーカスの復元は、画面が行う）
    await page.goBack()
    await expect(page.getByTestId("harness-list")).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200)
    await expect(page.getByRole("main")).not.toBeFocused()
  })

  test("replacing parameters of the shown screen moves neither the scroll position nor the focus", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 })
    await open(page)
    // 一覧（縦に長い画面）の下の端までスクロールし、そこにフォーカスを置いた状態で、条件を URL に反映する
    const bottom = page.getByTestId("harness-open-edit-bottom")
    await bottom.focus()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200)
    const at = await page.evaluate(() => window.scrollY)
    await page.getByTestId("harness-sync-url").dispatchEvent("click")
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-param-status", "all")
    await expect(bottom).toBeFocused()
    expect(await page.evaluate(() => window.scrollY)).toBe(at)
  })

  test("closing an overlay that stayed open across a move does not scroll the page or take the focus", { tag: "@webkit" }, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 })
    await open(page)
    // layout の Popover（通知センターの代わり）の中のリンクで移動する。Popover は開いたまま
    await page.getByTestId("harness-menu").click()
    // Popover が開き終わってから押す。待つのは Popover（data-starting-style と開く動き（拡大）は Popover にあり、中のリンクには
    // ない）。開く途中に押すと、Playwright は "not stable" で 3 回押し直し、4 回目にリンクを画面の上端へ scroll してから押す
    // （320×480 で文書が 77px scroll した。2026-12-18 の手元の記録）
    await openedOverlay(page.locator("[data-slot=popover-content]"))
    await page.getByTestId("harness-menu-list").click()
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-entry", "1")
    await expect(page.getByTestId("harness-menu-list")).toBeVisible()
    // 利用者が、新しい画面をスクロールしてから、Popover を閉じる
    await page.evaluate(() => window.scrollTo(0, 300))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300)
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("harness-menu-list")).toHaveCount(0)
    // 閉じたことで、ページを先頭へ戻さない。フォーカスは、Popover を開いたボタンへ戻る（枠は奪わない）
    await expect(page.getByTestId("harness-menu")).toBeFocused()
    expect(await page.evaluate(() => window.scrollY)).toBe(300)
  })

  test("an operation in the verification panel does not scroll the page away from the panel", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 })
    await open(page)
    // 画面の内容が加わると summary が下へ動く（840px）。押してから離すまでの間に動くと、click が届かないため、内容を待ってから 1 回だけ押す
    await expect(page.getByTestId("harness-list")).toBeVisible()
    await page.getByTestId("reference-verify").locator("summary").click()
    await expect(page.getByTestId("reference-verify")).toHaveAttribute("open", "")
    const select = page.getByTestId("reference-verify-workspace")
    await select.scrollIntoViewIfNeeded()
    await select.focus()
    const before = await page.evaluate(() => window.scrollY)
    expect(before).toBeGreaterThan(200)
    // 組織を切り替える（内容は作り直される）。パネルを操作しているため、ページを先頭へ動かさない。フォーカスも奪わない
    await select.selectOption("ws_kyushu")
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await expect(select).toBeFocused()
    await expect(select).toBeInViewport()
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200)
  })

  test("a record written in another scope is not restored", async ({ page }) => {
    await open(page)
    await page.getByTestId("harness-search").fill("本社の条件")
    await page.getByTestId("harness-open-detail").click()
    await expect(page.getByTestId("harness-detail")).toBeVisible()
    // 詳細を表示している間に、同じ履歴の項目のまま、別の組織に切り替わる
    await page.getByTestId("reference-verify").locator("summary").click()
    await page.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await page.goBack()
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-arrival", "pop")
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-restored", "no")
    await expect(page.getByTestId("harness-search")).toHaveValue("")
  })

  test("a hash typed by the user is a new entry: it is opened anew and going back still works", async ({ page }) => {
    await open(page)
    await page.getByTestId("harness-search").fill("書き換えの前")
    await page.getByTestId("harness-open-detail").click()
    await expect(page.getByTestId("harness-detail")).toBeVisible()
    // 利用者が URL を書き換えた（履歴の項目に、位置の印がない）
    await page.evaluate((hash) => (window.location.hash = hash), `${BASE}?route=data.list&status=archived`.slice(1))
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-arrival", "push")
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-param-status", "archived")
    await expect(page.getByTestId("harness-search")).toHaveValue("")
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-entry", "2")
    // 戻る・進むの位置がずれない
    await page.goBack()
    await expect(page.getByTestId("harness-detail")).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId("harness-search")).toHaveValue("書き換えの前")
  })
})

test.describe("unsaved changes", () => {
  test("a link asks before leaving; staying keeps the screen, the URL and the input", async ({ page }) => {
    await openEdit(page)
    await page.getByTestId("harness-input").fill("未保存の入力")
    await page.getByTestId("harness-to-list").click()
    await expect(dialog(page)).toBeVisible()
    // 確認の間は、画面も URL も変わらない
    expect(hashOf(page)).toBe(`${BASE}?route=data.edit&customerId=cus_0002`)
    await dialog(page).getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("harness-edit")).toBeVisible()
    await expect(page.getByTestId("harness-input")).toHaveValue("未保存の入力")
    // 破棄して移動する
    await page.getByTestId("harness-to-list").click()
    await dialog(page).getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("harness-list")).toBeVisible()
    expect(hashOf(page)).toBe(`${BASE}?route=data.list`)
    // 確認のダイアログが閉じた後、フォーカスを body に残さない（押したリンクも、ダイアログのボタンも、なくなっている）
    await expect(dialog(page)).toHaveCount(0)
    await expect(page.getByRole("main")).toBeFocused()
  })

  test("browser back is undone until the user decides, then resumed", async ({ page }) => {
    await openEdit(page)
    // 入力の直後に戻る（未保存の変更の有無を、イベントの時点の登録で判断していること）
    await page.getByTestId("harness-input").fill("未保存の入力")
    await page.goBack()
    await expect(dialog(page)).toBeVisible()
    // 元の履歴の項目に戻してから確かめる：URL と画面は、編集のまま
    await expect.poll(() => hashOf(page)).toBe(`${BASE}?route=data.edit&customerId=cus_0002`)
    await expect(page.getByTestId("harness-edit")).toBeVisible()
    await dialog(page).getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("harness-input")).toHaveValue("未保存の入力")
    // もう一度戻り、破棄を選ぶと、改めて移動する
    await page.goBack()
    await dialog(page).getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("harness-list")).toBeVisible()
    await expect.poll(() => hashOf(page)).toBe(`${BASE}?route=data.list`)
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-arrival", "pop")
  })

  test("without unsaved changes, links and browser back move at once", async ({ page }) => {
    await openEdit(page)
    await page.goBack()
    await expect(page.getByTestId("harness-list")).toBeVisible()
    await expect(dialog(page)).toHaveCount(0)
  })

  test("switching the organization from the screen asks first; cancelling keeps the organization and the input", async ({ page }) => {
    await openEdit(page)
    await page.getByTestId("harness-input").fill("未保存の入力")
    await page.getByTestId("harness-switch-workspace").click()
    await expect(dialog(page)).toBeVisible()
    await dialog(page).getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_hq")
    await expect(page.getByTestId("harness-edit")).toHaveAttribute("data-switch-cancelled", "yes")
    await expect(page.getByTestId("harness-input")).toHaveValue("未保存の入力")
    // 破棄を選ぶと切り替わり、画面は新しいスコープで作り直される（前の入力を持ち越さない）
    await page.getByTestId("harness-switch-workspace").click()
    await dialog(page).getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await expect(page.getByTestId("harness-input")).toHaveValue("")
    // 確認を通った切り替えの後も、フォーカスを body に残さない
    await expect(dialog(page)).toHaveCount(0)
    await expect(page.getByRole("main")).toBeFocused()
  })

  test("an organization change from elsewhere cancels a pending confirmation instead of moving to the old destination", async ({ page }) => {
    await openEdit(page)
    await page.getByTestId("harness-input").fill("未保存の入力")
    await page.getByTestId("harness-to-list").click()
    await expect(dialog(page)).toBeVisible()
    // 確認の表示中に、別のタブでの切り替えに相当する変更が起きる（検証用の操作の切り替えは、確認を通さない）
    await page.evaluate(() => {
      const select = document.querySelector<HTMLSelectElement>("[data-testid=reference-verify-workspace]")!
      select.value = "ws_kyushu"
      select.dispatchEvent(new Event("change", { bubbles: true }))
    })
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await expect(dialog(page)).toHaveCount(0)
    // 前の組織で求めた移動（一覧へ）は行われない。編集の画面が、新しいスコープで作り直されている
    await expect(page.getByTestId("harness-edit")).toBeVisible()
    expect(hashOf(page)).toBe(`${BASE}?route=data.edit&customerId=cus_0002`)
    await expect(page.getByTestId("harness-input")).toHaveValue("")
  })
})

test.describe("parameters and unsaved changes", () => {
  test("replacing the parameters of the shown screen does not ask and keeps the input; leaving still asks", async ({ page }) => {
    await open(page)
    await page.getByTestId("harness-open-role").click()
    const role = page.getByTestId("harness-role")
    const instance = await role.getAttribute("data-instance")
    await page.getByTestId("harness-role-input").fill("未保存のロール")
    // 表示の状態（mode）を URL に反映する：画面を離れないため、確かめない。画面を作り直さない
    await page.getByTestId("harness-role-edit").click()
    await expect(role).toHaveAttribute("data-param-mode", "edit")
    await expect(dialog(page)).toHaveCount(0)
    expect(hashOf(page)).toBe(`${BASE}?route=admin.roles&roleId=rol_hq_member&mode=edit`)
    await expect(role).toHaveAttribute("data-instance", instance!)
    await expect(page.getByTestId("harness-role-input")).toHaveValue("未保存のロール")
    // 画面を離れる操作は、これまでどおり確かめる
    await page.goBack()
    await expect(dialog(page)).toBeVisible()
    await dialog(page).getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("harness-role-input")).toHaveValue("未保存のロール")
  })
})

test.describe("session and scope protection", () => {
  test("another user signing in does not see the destination the previous user had open", async ({ page }) => {
    await openEdit(page)
    await page.getByTestId("harness-input").fill("佐藤の未保存の入力")
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_tanaka"))
    // 確認を出さずに、前の利用者が開いていた移動先（編集）を外し、新しい利用者の最初の画面にする
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_tanaka@ws_hq")
    await expect(page.getByTestId("harness-list")).toBeVisible()
    await expect(page.getByTestId("harness-edit")).toHaveCount(0)
    await expect(dialog(page)).toHaveCount(0)
    await expect.poll(() => hashOf(page)).toBe(`${BASE}?route=data.list`)
    // 何が起きたかを、知らせる（検証用の表示）。次の移動で消える
    await expect(page.getByTestId("reference-frame-status")).toHaveText("検証用の表示：別の利用者がログインしたため、最初の画面を表示しました。")
    await page.getByTestId("harness-open-detail").click()
    await expect(page.getByTestId("harness-detail")).toBeVisible()
    await expect(page.getByTestId("reference-frame-status")).toHaveText("")
    await page.goBack()
    await expect(page.getByTestId("harness-list")).toBeVisible()
    // 未保存の変更の確認（beforeunload）は残らない
    let prompted = false
    page.once("dialog", async (d) => {
      prompted = true
      await d.accept()
    })
    await page.reload()
    await page.waitForFunction(() => window.__fdReference !== undefined)
    expect(prompted).toBe(false)
  })

  test("while the session is being checked, the protected screen is not rendered", async ({ page }) => {
    await openEdit(page)
    await page.getByTestId("harness-input").fill("保護された入力")
    // セッションの確認の応答を保留してから、別の利用者に切り替える
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("auth.session")
      c.signInAs("usr_tanaka")
    })
    await expect(page.getByTestId("reference-session-loading")).toBeVisible()
    await expect(page.getByTestId("harness-edit")).toHaveCount(0)
    await expect(page.getByRole("main")).not.toContainText("検品用の編集")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("auth.session")
      await c.release({ kind: "auth.session" })
    })
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_tanaka@ws_hq")
    await expect(page.getByTestId("harness-list")).toBeVisible()
  })

  test("losing the session shows the re-authentication screen; the same user returns to the same destination", async ({ page }) => {
    await openEdit(page)
    await page.getByTestId("harness-input").fill("期限切れの前の入力")
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    const reauth = page.getByTestId("harness-reauth")
    await expect(reauth).toBeVisible()
    await expect(reauth).toHaveAttribute("data-route", "data.edit")
    await expect(reauth).toContainText("佐藤 花子さんのログインの有効期限が切れました。")
    // 保護された画面は描画しない。確認も出さない
    await expect(page.getByTestId("harness-edit")).toHaveCount(0)
    await expect(dialog(page)).toHaveCount(0)
    await page.getByTestId("harness-reauth-submit").click()
    await expect(page.getByTestId("harness-edit")).toBeVisible()
    expect(hashOf(page)).toBe(`${BASE}?route=data.edit&customerId=cus_0002`)
    // 押したボタンはなくなる。フォーカスを、内容の先頭（main）へ移す（body に残さない）
    await expect(page.getByRole("main")).toBeFocused()
  })

  test("after the session is lost, a different user who signs in gets the first screen, not the previous destination", async ({ page }) => {
    await openEdit(page)
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    await expect(page.getByTestId("harness-reauth")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_tanaka"))
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_tanaka@ws_hq")
    await expect(page.getByTestId("harness-list")).toBeVisible()
    await expect(page.getByTestId("harness-edit")).toHaveCount(0)
    await expect.poll(() => hashOf(page)).toBe(`${BASE}?route=data.list`)
  })

  test("signing out is not treated as an expired session: no re-authentication screen and no return destination", async ({ page }) => {
    await openEdit(page)
    await page.evaluate(() => window.__fdReference!.api.auth.signOut())
    // 利用者が自分でログアウトした：再認証の画面（有効期限が切れました）を出さない。ログインの画面の移動先へ移る。
    // 復帰先を付けず、URL にも、前の画面の移動先を残さない
    const signIn = page.getByTestId("harness-sign-in")
    await expect(signIn).toHaveAttribute("data-reason", "signed-out")
    await expect(signIn).toHaveAttribute("data-return-to", "")
    await expect(signIn).toHaveAttribute("data-replaced-from", "")
    await expect.poll(() => hashOf(page)).toBe(`${BASE}?route=auth.sign-in&reason=signed-out`)
    await expect(page.getByTestId("harness-reauth")).toHaveCount(0)
    await expect(page.getByTestId("harness-edit")).toHaveCount(0)
    // 同じ利用者がログインしても、前の画面（編集）には戻らない（ログインの後の移動は、ログインの画面が決める）
    await page.getByTestId("harness-sign-in-submit").click()
    await expect(signIn).toHaveAttribute("data-signed-in", "yes")
    await expect(page.getByTestId("harness-edit")).toHaveCount(0)
    expect(hashOf(page)).toBe(`${BASE}?route=auth.sign-in&reason=signed-out`)
    // ログアウトの後に、保護された URL を開いた場合は、ログインしていない状態として、復帰先つきで置き換える
    await page.evaluate(() => window.__fdReference!.api.auth.signOut())
    await expect(signIn).toHaveAttribute("data-signed-in", "no")
    await page.evaluate((hash) => (window.location.hash = hash), `${BASE}?route=data.detail&customerId=cus_0002`.slice(1))
    await expect(signIn).toHaveAttribute("data-replaced-from", "data.detail")
    await expect(signIn).toHaveAttribute("data-return-to", "route=data.detail&customerId=cus_0002")
    await expect(signIn).toHaveAttribute("data-reason", "")
    // 失効の場合は、再認証の画面
    await page.getByTestId("harness-sign-in-submit").click()
    await expect(page.getByTestId("harness-detail")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    await expect(page.getByTestId("harness-reauth")).toBeVisible()
  })

  test("a sign-out started by the user asks about unsaved changes first, then shows the sign-in screen", async ({ page }) => {
    await openEdit(page)
    await page.getByTestId("harness-input").fill("未保存の入力")
    await page.getByTestId("harness-sign-out").click()
    // 未保存の変更を確かめる。やめた場合は、ログアウトしない
    await expect(dialog(page)).toBeVisible()
    await dialog(page).getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("harness-input")).toHaveValue("未保存の入力")
    expect(await page.evaluate(() => window.__fdReference!.control.session() !== null)).toBe(true)
    // 破棄を選ぶと、ログインの画面へ移動してから、ログアウトする
    await page.getByTestId("harness-sign-out").click()
    await dialog(page).getByRole("button", { name: "変更を破棄" }).click()
    const signIn = page.getByTestId("harness-sign-in")
    await expect(signIn).toHaveAttribute("data-signed-in", "no")
    await expect(signIn).toHaveAttribute("data-reason", "signed-out")
    await expect(signIn).toHaveAttribute("data-replaced-from", "")
    expect(hashOf(page)).toBe(`${BASE}?route=auth.sign-in&reason=signed-out`)
    await expect(page.getByTestId("harness-reauth")).toHaveCount(0)
  })

  test("the session expiring on the mock clock removes the protected screen without another request", async ({ page }) => {
    await openEdit(page)
    await page.evaluate(() => window.__fdReference!.clock.advance(8 * 3_600_000))
    await expect(page.getByTestId("harness-reauth")).toBeVisible()
    await expect(page.getByTestId("harness-edit")).toHaveCount(0)
  })

  test("losing the membership of the selected organization does not switch to another organization silently", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_hq")
    await page.evaluate(() => window.__fdReference!.control.setMemberStatus("ws_hq", "usr_sato", "deactivated"))
    const notice = page.getByTestId("reference-workspace-lost")
    await expect(notice.getByRole("heading", { level: 1 })).toHaveText("この組織を利用できなくなりました")
    await expect(page.getByTestId("reference-page")).toHaveCount(0)
    // 検証用の操作の組織の選択は、選んでいない状態を示す（ほかの組織を選んでいるように表示しない）
    await page.getByTestId("reference-verify").locator("summary").click()
    await expect(page.getByTestId("reference-verify-workspace")).toHaveValue("")
    await expect(page.getByTestId("reference-verify-workspace").locator("option:checked")).toHaveText("選んでいません")
    // 利用者が選んで切り替える。押したボタンはなくなるため、フォーカスを内容の先頭（main）へ移す
    await notice.getByRole("button", { name: "九州支店に切り替える" }).click()
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await expect(page.getByRole("main")).toBeFocused()
    await expect(page.getByTestId("reference-verify-workspace")).toHaveValue("ws_kyushu")
  })

  test("losing every membership leads to the setup destination instead of a notice without a next step", async ({ page }) => {
    await open(page)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.setMemberStatus("ws_hq", "usr_sato", "deactivated")
      c.setMemberStatus("ws_kyushu", "usr_sato", "deactivated")
    })
    await expect(page.getByTestId("harness-setup")).toBeVisible()
    await expect(page.getByTestId("harness-setup")).toHaveAttribute("data-replaced-from", "data.list")
    await expect(page.getByTestId("reference-workspace-lost")).toHaveCount(0)
    await expect(page.getByTestId("reference-frame-status")).toHaveText("検証用の表示：利用できる組織がなくなりました（所属が解除されたか、利用が停止されています）。")
  })

  test("a user without an organization gets the setup screen in place of the destination, then the destination after the setup", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_nakamura"))
    const setup = page.getByTestId("harness-setup")
    // 枠が、要求された移動先（一覧）の代わりに表示している。URL は、一覧のまま
    await expect(setup).toHaveAttribute("data-replaced-from", "data.list")
    expect(hashOf(page)).toBe(`${BASE}?route=data.list`)
    await page.getByTestId("harness-setup-create").click()
    // 組織の作成が終わると、枠が元の移動先を表示する（画面は、自分で移動しない）
    await expect(page.getByTestId("harness-list")).toBeVisible()
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_nakamura@ws_0003")
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-entry", "0")
  })

  test("a setup screen shown in place of a destination can move to the setup destination to continue after creating the organization", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_nakamura"))
    const setup = page.getByTestId("harness-setup")
    await expect(setup).toHaveAttribute("data-replaced-from", "data.list")
    const instance = await setup.getAttribute("data-instance")
    // 初回のセットアップの移動先へ移る：同じ画面のまま、URL の移動先になる
    await page.getByTestId("harness-setup-stay").click()
    await expect(setup).toHaveAttribute("data-replaced-from", "")
    await expect(setup).toHaveAttribute("data-instance", instance!)
    // 押したボタンはなくなる。画面が、続ける工程の見出しへフォーカスを移す
    await expect(page.getByRole("heading", { level: 1, name: "検品用の初回のセットアップ" })).toBeFocused()
    expect(hashOf(page)).toBe(`${BASE}?route=auth.initial-setup`)
    // 組織を作成しても、画面は外れない（後の工程を続けられる）
    await page.getByTestId("harness-setup-create").click()
    await expect(setup).toHaveAttribute("data-workspace", "ws_0003")
    await expect(setup).toHaveAttribute("data-instance", instance!)
  })

  test("screens before authentication and the setup screen are not rebuilt when the user signs in or creates the organization", async ({ page }) => {
    // 認証の前の画面（public）：セッションを失っても、ログインしても、同じ画面のまま
    await open(page, `${BASE}?route=auth.sign-in`)
    const signIn = page.getByTestId("harness-sign-in")
    const first = await signIn.getAttribute("data-instance")
    await expect(signIn).toHaveAttribute("data-replaced-from", "")
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    await expect(signIn).toHaveAttribute("data-signed-in", "no")
    await page.getByTestId("harness-sign-in-submit").click()
    await expect(signIn).toHaveAttribute("data-signed-in", "yes")
    await expect(signIn).toHaveAttribute("data-instance", first!)
    // 別の利用者がログインしても、認証の前の画面は外さない（ログインの画面が、成功の後の処理と復帰先への移動を続ける）
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_nakamura"))
    await expect(page.getByTestId("reference-verify-user")).toHaveValue("usr_nakamura")
    await expect(signIn).toHaveAttribute("data-instance", first!)
    expect(hashOf(page)).toBe(`${BASE}?route=auth.sign-in`)
    // 初回のセットアップ（session）：組織を作成しても、同じ画面のまま（後の工程を続けられる）
    await page.evaluate((hash) => (window.location.hash = hash), `${BASE}?route=auth.initial-setup`.slice(1))
    const setup = page.getByTestId("harness-setup")
    await expect(setup).toHaveAttribute("data-replaced-from", "")
    const instance = await setup.getAttribute("data-instance")
    await expect(setup).toHaveAttribute("data-workspace", "")
    await page.getByTestId("harness-setup-create").click()
    await expect(setup).toHaveAttribute("data-workspace", "ws_0003")
    await expect(setup).toHaveAttribute("data-instance", instance!)
    expect(hashOf(page)).toBe(`${BASE}?route=auth.initial-setup`)
  })
})
