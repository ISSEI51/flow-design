import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Pages の共通の基盤の、個別のプレビューの枠（ReferencePreview）と、Registry の App Shell の接続の検品。
// 検品用の画面（#/pages-foundation-shell）は、Reference Application と同じ構成である：
//   layout が AppShell と AppShellMain（pageKey）で内容を囲み、main は AppShellMain が持つ（枠の main は false）。
//   認証の画面は、layout が囲まず、画面が MinimalShell（自分の main）を使う。
// 移動の後のフォーカスとスクロールを、枠と App Shell が重ねて行わないことを確かめる。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const BASE = "#/pages-foundation-shell"

async function open(page: Page, hash = BASE) {
  await page.goto(`/${hash}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}

const activeTag = (page: Page) => page.evaluate(() => document.activeElement?.tagName ?? "")
/** 描画の後の処理（AppShellMain は、フォーカスを requestAnimationFrame の後に移す）が終わるのを待つ */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name })

test.describe("frame with the App Shell as layout", { tag: "@webkit" }, () => {
  test("the first display moves no focus; main exists once and belongs to the App Shell", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("shell-list")).toBeVisible()
    await expect(page.getByRole("main")).toHaveCount(1)
    await expect(page.getByTestId("shell-main")).toHaveAttribute("data-slot", "app-shell-main")
    // 最初の表示では、フォーカスを動かさない（セッションの確認の前後で、移動として扱わない）。
    // AppShellMain がフォーカスを移す時期（次の描画の後）まで待ってから確かめる
    await settle(page)
    await settle(page)
    expect(await activeTag(page)).toBe("BODY")
  })

  test("after a move inside the App Shell, the App Shell focuses the heading and the frame does not take the focus", async ({ page }) => {
    await open(page)
    await page.getByTestId("shell-open-detail").focus()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("shell-detail")).toBeVisible()
    // AppShellMain が、見出しへフォーカスを移す。枠は、内容を囲む要素へフォーカスを移さない
    await expect(heading(page, "検品用の詳細（App Shell）")).toBeFocused()
    // 戻る：AppShellMain の設定に従う（この検品用の画面は既定のまま）。枠は動かさない
    await page.goBack()
    await expect(page.getByTestId("shell-list")).toBeVisible()
    await expect(page.getByRole("main")).toHaveCount(1)
  })
})

test.describe("frame with the App Shell as layout: session and shells", { tag: "@webkit" }, () => {
  test("resetting the data from the verification panel keeps the focus on the panel", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("shell-list")).toBeVisible()
    await page.getByTestId("reference-verify").locator("summary").click()
    const reset = page.getByTestId("reference-verify-reset")
    await reset.focus()
    await page.keyboard.press("Enter")
    // セッションを確かめ直す間も、layout の pageKey は変わらない（同じ内容に戻るため、移動として扱わない）
    await page.waitForFunction(() => window.__fdReference!.control.requests("auth.session").length > 0)
    await expect(page.getByTestId("shell-list")).toBeVisible()
    await settle(page)
    await settle(page)
    await expect(reset).toBeFocused()
  })

  test("moving from a Minimal Shell screen into the App Shell puts the focus on the new main, not on the body", async ({ page }) => {
    await open(page)
    await page.getByTestId("shell-open-sign-in").focus()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("main")).toHaveAttribute("data-slot", "minimal-shell-main")
    // App Shell の画面へ移る：AppShellMain は、ここで新しく作られる（最初の表示）ため、フォーカスを動かさない。
    // 押したリンクはなくなる。枠が、新しい main へフォーカスを移す
    await page.getByTestId("shell-sign-in-to-list").focus()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("shell-list")).toBeVisible()
    await expect(page.getByTestId("shell-main")).toBeFocused()
    // その後の App Shell の中の移動は、AppShellMain が、見出しへ移す
    await page.getByTestId("shell-open-detail").focus()
    await page.keyboard.press("Enter")
    await expect(heading(page, "検品用の詳細（App Shell）")).toBeFocused()
  })

  test("after re-authentication the App Shell screen comes back with the focus on its main", async ({ page }) => {
    await open(page, `${BASE}?route=data.detail&customerId=cus_0002`)
    await expect(page.getByTestId("shell-detail")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    // セッションを失った：ログインの画面（Minimal Shell）を、要求された移動先の代わりに表示する
    await expect(page.getByTestId("shell-sign-in")).toBeVisible()
    await expect(page.getByRole("main")).toHaveAttribute("data-slot", "minimal-shell-main")
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato"))
    await expect(page.getByTestId("shell-detail")).toBeVisible()
    await expect(page.getByTestId("shell-main")).toBeFocused()
  })

  test("after a confirmed move inside the App Shell, the focus is inside the new screen, never left on the body", async ({ page, browserName }) => {
    await open(page, `${BASE}?route=data.edit&customerId=cus_0002`)
    await page.getByTestId("shell-input").fill("未保存の入力")
    const dialog = page.getByRole("alertdialog")
    // 1 回目：マウスでリンクを押して確認を開き、編集を続ける
    await page.getByTestId("shell-to-list").click()
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    await expect(dialog).toHaveCount(0)
    // 2 回目：キーボードでリンクを押し、変更を破棄する
    await page.getByTestId("shell-to-list").focus()
    await page.keyboard.press("Enter")
    await dialog.getByRole("button", { name: "変更を破棄" }).focus()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("shell-list")).toBeVisible()
    await expect(dialog).toHaveCount(0)
    await settle(page)
    await settle(page)
    // フォーカスは、新しい画面の中にある（body に残らない）
    const inside = () => page.evaluate(() => {
      const active = document.activeElement
      return !!active && active !== document.body && active.closest('[data-testid="shell-main"]') !== null
    })
    await expect.poll(inside).toBe(true)
    // Chromium では、AppShellMain が見出しへ移す。WebKit では、閉じたダイアログ（Base UI）が、続いている main の中の
    // 最初の操作できる要素へフォーカスを戻す場合があり、その場合、AppShellMain は見出しへ移さない（既知の挙動。
    // docs/web/pages/reference-contract.md の 18 章）
    if (browserName === "chromium") await expect(heading(page, "検品用の一覧（App Shell）")).toBeFocused()
  })

  test("the layout never receives the previous user's destination together with another user's session", async ({ page }) => {
    await open(page, `${BASE}?route=data.detail&customerId=cus_0002`)
    await expect(page.getByTestId("shell-detail")).toBeVisible()
    await page.evaluate(() => {
      window.__fdShellLayout!.length = 0
      window.__fdReference!.control.signInAs("usr_suzuki")
    })
    // 別の利用者には、最初の画面（一覧）を表示する
    await expect(page.getByTestId("shell-list")).toBeVisible()
    const received = await page.evaluate(() => window.__fdShellLayout!.map((r) => `${r.user ?? "-"}:${r.route ?? "-"}`))
    expect(received.length).toBeGreaterThan(0)
    // 前の利用者（佐藤）が開いていた詳細を、鈴木の session と一緒に受け取っていない
    expect(received).not.toContain("usr_suzuki:data.detail")
    expect(received.at(-1)).toBe("usr_suzuki:data.list")
  })
})

test.describe("frame with the App Shell as layout: other paths", () => {
  test("after a move confirmed in the unsaved-changes dialog, the focus is not left on the body", async ({ page }) => {
    await open(page)
    await page.getByTestId("shell-open-edit").click()
    await expect(heading(page, "検品用の編集（App Shell）")).toBeFocused()
    await page.getByTestId("shell-input").fill("未保存の入力")
    await page.getByTestId("shell-to-list").click()
    const dialog = page.getByRole("alertdialog")
    await dialog.getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("shell-list")).toBeVisible()
    await expect(dialog).toHaveCount(0)
    await expect(heading(page, "検品用の一覧（App Shell）")).toBeFocused()
  })

  test("a screen with its own main (Minimal Shell) gets the focus on that main from the frame", async ({ page }) => {
    await open(page)
    await page.getByTestId("shell-open-sign-in").focus()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("shell-sign-in")).toBeVisible()
    // 認証の画面は、layout が App Shell で囲まない。main は、画面の MinimalShell が持つ
    await expect(page.getByRole("main")).toHaveCount(1)
    await expect(page.getByRole("main")).toHaveAttribute("data-slot", "minimal-shell-main")
    await expect(page.getByRole("main")).toBeFocused()
    // App Shell の中へ戻る移動：AppShellMain は、ここで新しく作られる（最初の表示）ため、フォーカスを動かさない。
    // 枠が、新しく作られた main へフォーカスを移す
    await page.getByTestId("shell-sign-in-to-list").click()
    await expect(page.getByTestId("shell-list")).toBeVisible()
    await expect(page.getByTestId("shell-main")).toBeFocused()
  })
})
