import { expect, type Page } from "@playwright/test"

import { DEMO_PASSWORD, demoAccounts, type ReferenceBackend } from "../src/reference"
import { openedOverlay } from "./helpers"

// Reference Application（#/reference-app）の検品の共通の処理（spec ではない）。
// 模擬のバックエンドは、ページの中の window.__fdReference から操作する。応答の順序は保留と解放で決める（遅延を長くしない）。

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

export const emailOf = (userId: string) => demoAccounts.find((a) => a.userId === userId)!.email

/** 移動先の URL（hash）の route */
export const routeOf = (page: Page) => new URL(page.url()).hash.match(/[?&]route=([^&]+)/)?.[1] ?? null
export const hashOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash)
export const expectRoute = (page: Page, route: string) => expect.poll(() => routeOf(page)).toBe(route)

/** Reference Application を、新しい模擬のバックエンドで開く。query は、#/reference-app の後ろ（?route=… など） */
export async function openApp(page: Page, query = "") {
  // hash だけが異なる URL への goto は、文書を読み込み直さない。模擬のバックエンドを初期の状態から始めるため、先に離れる
  if (page.url() !== "about:blank") await page.goto("about:blank")
  await page.goto(`/#/reference-app${query}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}

/** ログインの画面で、メールアドレスとパスワードを入力して送信する */
export async function signInWithForm(page: Page, userId: string) {
  await page.getByTestId("sign-in-email").fill(emailOf(userId))
  await page.getByTestId("sign-in-password").fill(DEMO_PASSWORD)
  await page.getByTestId("sign-in-submit").click()
}

/**
 * 組織への所属が必要な画面を開き、検証用の操作で利用者を選んでログインする（ログインの画面を通さない検品の近道）。
 * 枠は、ログインの画面で置き換えていた元の移動先を表示する
 */
export async function openAppAs(page: Page, userId: string, query = "?route=dashboard.strategic") {
  await openApp(page, query)
  await page.evaluate((id) => window.__fdReference!.control.signInAs(id), userId)
  await expect(page.getByTestId("app-shell")).toBeVisible()
  await expect(page.getByTestId("app-shell")).toHaveAttribute("data-user", userId)
}

/**
 * 画面の内容がそろうまで待つ：読み込み中の領域と、応答を待つ要求がなく、main の高さとスクロールの位置が 10 フレーム続けて同じ。
 * 画面を移った直後に、main の下の方にある操作を押す前に使う。操作より下の内容でも、届いて main が低くなると、スクロールの位置の
 * 最大値が下がり、操作が動く。Playwright が押す位置を確かめた後に動くと、押した位置に操作がない（run 51993844091）
 */
export async function contentReady(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const main = document.querySelector("main")!
          const done = () => !main.querySelector("[data-status=loading], [data-slot=skeleton]") && window.__fdReference!.control.requests().every((r) => r.settled)
          const read = () => `${main.scrollTop} ${main.scrollHeight}`
          const first = read()
          if (!done()) return false
          for (let i = 0; i < 10; i++) {
            await new Promise((r) => requestAnimationFrame(r))
            if (!done() || read() !== first) return false
          }
          return true
        }),
      { timeout: 20_000 }
    )
    .toBe(true)
}

/** Sidebar の入口（モバイルでは、メニューを開いてから選ぶ） */
export async function openFromSidebar(page: Page, name: string) {
  const sidebar = page.getByTestId("app-sidebar")
  const mobile = (page.viewportSize()?.width ?? 1280) < 768
  if (mobile) await page.getByTestId("app-sidebar-trigger").click()
  if (mobile) await openedOverlay(page.locator("[data-slot=sidebar][data-mobile=true]"))
  await page.locator("[data-slot=sidebar]").getByRole("link", { name, exact: true }).click()
  if (mobile) await expect(page.locator("[data-slot=sidebar][data-mobile=true]")).toHaveCount(0)
  else await expect(sidebar).toBeVisible()
}

/**
 * Sidebar の入口の名前が、表示の順で names と同じになるまで待つ（数と順序も一致させる）。モバイルでは、メニュー（Sheet）を 1 回だけ開き、
 * 開いたまま一致を待ってから閉じる。メニューを開く操作と閉じる操作は、繰り返して確かめる部分に入れない（入れると、遅い環境では
 * 1 回の操作が確かめる期限を使い切り、値を 1 度しか比べられない）。モバイルの Sidebar は Sheet の中にだけあり、入口は開いている間だけ
 * 文書にあるため、開いたことは入口の一致で確かめる。閉じた後は、次の操作が閉じる途中の Sheet に当たらないように、Sheet がなくなるまで待つ。
 */
export async function expectSidebarItems(page: Page, names: string[]) {
  const mobile = (page.viewportSize()?.width ?? 1280) < 768
  if (mobile) await page.getByTestId("app-sidebar-trigger").click()
  await expect(page.locator("[data-slot=sidebar] a[data-slot=sidebar-menu-button]")).toHaveText(names)
  if (mobile) {
    await page.keyboard.press("Escape")
    await expect(page.locator("[data-slot=sidebar][data-mobile=true]")).toHaveCount(0)
  }
}

/** 横スクロールがない（文書と、AppShellMain） */
export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("[data-slot=app-shell-main]") ?? document.querySelector("main")
    return { doc: document.documentElement.scrollWidth - document.documentElement.clientWidth, main: main ? main.scrollWidth - main.clientWidth : 0 }
  })
  expect(overflow.doc).toBeLessThanOrEqual(0)
  expect(overflow.main).toBeLessThanOrEqual(0)
}

/** アカウントメニュー（Sidebar の下部）を開く。モバイルでは、先に Sidebar（Sheet）を開く */
export async function openAccountMenu(page: Page) {
  const mobile = (page.viewportSize()?.width ?? 1280) < 768
  if (mobile) await page.getByTestId("app-sidebar-trigger").click()
  if (mobile) await openedOverlay(page.locator("[data-slot=sidebar][data-mobile=true]"))
  await page.getByTestId("app-account-menu").click()
}
