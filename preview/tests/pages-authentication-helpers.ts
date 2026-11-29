import { expect, type Page } from "@playwright/test"

import { DEMO_PASSWORD as PASSWORD, demoAccounts, type ReferenceBackend } from "../src/reference"

// Authentication & Onboarding の検品の共通の処理（spec ではない）。
// 模擬のバックエンドは、ページの中の window.__fdReference から操作する（応答の順序は、保留と解放で決める。時間は clock.advance）。

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

// 値を書き写さず、fixture から読む（fixture を変えたときに、検品の前提がずれないようにする）
const emailOf = (userId: string) => demoAccounts.find((a) => a.userId === userId)!.email
export const DEMO_PASSWORD = PASSWORD
export const SATO = emailOf("usr_sato")
export const SUZUKI = emailOf("usr_suzuki")
export const TANAKA = emailOf("usr_tanaka")
export const NAKAMURA = emailOf("usr_nakamura")
export const WATANABE = emailOf("usr_watanabe")

export type AuthPreview = "sign-in" | "sign-up" | "account-recovery" | "initial-setup"

/** 個別のプレビューを開く。query は、#/pages-<preview> の後ろ（?route=… など） */
export async function openAuth(page: Page, preview: AuthPreview, query = "") {
  // hash だけが異なる URL への goto は、文書を読み込み直さない。模擬のバックエンドを初期の状態から始めるため、先に離れる
  if (page.url() !== "about:blank") await page.goto("about:blank")
  await page.goto(`/#/pages-${preview}${query}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}

/** 移動先の URL（hash）の route */
export const routeOf = (page: Page) => new URL(page.url()).hash.match(/[?&]route=([^&]+)/)?.[1] ?? null

export async function expectRoute(page: Page, route: string) {
  await expect.poll(() => routeOf(page)).toBe(route)
}

/** ログインの画面で、メールアドレスとパスワードを入力して送信する */
export async function submitSignIn(page: Page, email: string, password = DEMO_PASSWORD, testId = "sign-in") {
  await page.getByTestId(`${testId}-email`).fill(email)
  await page.getByTestId(`${testId}-password`).fill(password)
  await page.getByTestId(`${testId}-submit`).click()
}

/** 要求の記録の件数（control.requests） */
export const requestCount = (page: Page, kind: string) => page.evaluate((k) => window.__fdReference!.control.requests(k).length, kind)

/** 模擬の送信の記録の、最後の確認コード */
export const lastCode = (page: Page, email: string) => page.evaluate((e) => window.__fdReference!.demo.lastMessage(e)?.code ?? null, email)

/** 模擬の時計を進める */
export const advance = (page: Page, ms: number) => page.evaluate((n) => window.__fdReference!.clock.advance(n), ms)

/** 横スクロールがない（ページ全体と、Minimal Shell の main の両方） */
export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => {
    const main = document.querySelector("main")
    return {
      doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      main: main ? main.scrollWidth - main.clientWidth : 0,
    }
  })
  expect(overflow.doc).toBeLessThanOrEqual(0)
  expect(overflow.main).toBeLessThanOrEqual(0)
}

/** パスワードと確認コードが、ストレージ、URL、履歴の状態に残っていない */
export async function expectNoSecrets(page: Page, secrets: string[]) {
  const found = await page.evaluate((values) => {
    const stores: string[] = [location.href, JSON.stringify(history.state ?? null)]
    for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) stores.push(`${s.key(i)}=${s.getItem(s.key(i)!)}`)
    stores.push(document.cookie)
    return values.filter((v) => stores.some((x) => x.includes(v)))
  }, secrets)
  expect(found).toEqual([])
}
