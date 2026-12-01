import { expect, type Page } from "@playwright/test"

import { DEMO_PASSWORD, demoAccounts, type ReferenceBackend } from "../src/reference"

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

/** Sidebar の入口（モバイルでは、メニューを開いてから選ぶ） */
export async function openFromSidebar(page: Page, name: string) {
  const sidebar = page.getByTestId("app-sidebar")
  const mobile = (page.viewportSize()?.width ?? 1280) < 768
  if (mobile) await page.getByTestId("app-sidebar-trigger").click()
  await page.locator("[data-slot=sidebar]").getByRole("link", { name, exact: true }).click()
  if (mobile) await expect(page.locator("[data-slot=sidebar][data-mobile=true]")).toHaveCount(0)
  else await expect(sidebar).toBeVisible()
}

/** Sidebar の入口の名前（表示の順） */
export async function sidebarItems(page: Page) {
  const mobile = (page.viewportSize()?.width ?? 1280) < 768
  if (mobile) await page.getByTestId("app-sidebar-trigger").click()
  const names = await page.locator("[data-slot=sidebar] a[data-slot=sidebar-menu-button]").allTextContents()
  if (mobile) await page.keyboard.press("Escape")
  return names.map((n) => n.trim())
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
  await page.getByTestId("app-account-menu").click()
}
