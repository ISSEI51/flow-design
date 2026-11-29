import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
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
    await expect(page.getByTestId("harness-search")).toHaveValue("新しく開いた一覧")
    // 前の履歴の項目の記録は、上書きされていない
    await page.goBack()
    await expect(page.getByTestId("harness-search")).toHaveValue("青葉")
  })

  test("a new history entry gets a new screen instance; replacing the same entry keeps the instance and passes the new parameters", async ({ page }) => {
    await open(page)
    const list = page.getByTestId("harness-list")
    const first = await list.getAttribute("data-instance")
    // 同じ履歴の項目のままの条件の変更（replace）：画面を作り直さず、URL と params だけが変わる
    await page.getByTestId("harness-search").fill("東京")
    await page.getByTestId("harness-sync-url").click()
    await expect(list).toHaveAttribute("data-param-search", "東京")
    await expect(list).toHaveAttribute("data-arrival", "replace")
    await expect(list).toHaveAttribute("data-entry", "0")
    await expect(list).toHaveAttribute("data-instance", first!)
    expect(decodeURIComponent(hashOf(page))).toBe(`${BASE}?route=data.list&search=東京`)
    // 同じ route を新しい履歴の項目で開く：画面を作り直す（前の画面の状態を持ち越さない）
    await page.getByTestId("harness-open-list").click()
    await expect(list).toHaveAttribute("data-entry", "1")
    await expect(list).not.toHaveAttribute("data-instance", first!)
    await expect(page.getByTestId("harness-search")).toHaveValue("新しく開いた一覧")
    // 戻る：前の履歴の項目の URL の条件で、画面を作り直す
    await page.goBack()
    await expect(list).toHaveAttribute("data-entry", "0")
    await expect(list).toHaveAttribute("data-param-search", "東京")
    await expect(page.getByTestId("harness-search")).toHaveValue("東京")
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
    await page.evaluate((hash) => (window.location.hash = hash), `${BASE}?route=data.list&search=typed`.slice(1))
    await expect(page.getByTestId("harness-list")).toHaveAttribute("data-arrival", "push")
    await expect(page.getByTestId("harness-search")).toHaveValue("typed")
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

test.describe("session and scope protection", () => {
  test("another user signing in replaces the screen without asking and does not leave a page-leave prompt", async ({ page }) => {
    await openEdit(page)
    await page.getByTestId("harness-input").fill("佐藤の未保存の入力")
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_tanaka"))
    // 確認を出さずに、新しい利用者の画面に作り直す。前の利用者の入力を持ち越さない
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_tanaka@ws_hq")
    await expect(dialog(page)).toHaveCount(0)
    await expect(page.getByTestId("harness-input")).toHaveValue("")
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
  })

  test("losing the membership of the selected organization does not switch to another organization silently", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_hq")
    await page.evaluate(() => window.__fdReference!.control.setMemberStatus("ws_hq", "usr_sato", "deactivated"))
    const notice = page.getByTestId("reference-workspace-lost")
    await expect(notice.getByRole("heading", { level: 1 })).toHaveText("この組織を利用できなくなりました")
    await expect(page.getByTestId("reference-page")).toHaveCount(0)
    // 利用者が選んで切り替える
    await notice.getByRole("button", { name: "九州支店に切り替える" }).click()
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
  })

  test("a user without an organization is led to the setup destination with the reason", async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_nakamura"))
    await expect(page.getByTestId("reference-unconnected")).toHaveAttribute("data-route", "auth.initial-setup")
    await expect(page.getByTestId("reference-unconnected-reason")).toHaveText("組織に所属していないため、組織の作成の画面を移動先にしました。")
  })
})
