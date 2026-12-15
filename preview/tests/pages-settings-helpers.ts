import { expect, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"

// Settings の Pages の検品で共通に使う操作（pages-settings-*.spec.ts）。
// 模擬のバックエンドは、ページの中の window.__fdReference から操作する（応答の順序は、保留と解放で決める）。

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

export const HQ = "ws_hq"
export const KYUSHU = "ws_kyushu"

export type SettingsPageId = "pages-profile-settings" | "pages-organization-settings" | "pages-notification-settings"

/** 個別のプレビューを開く。hash を渡すと、その移動先から開く */
export async function openSettings(page: Page, id: SettingsPageId, query = "") {
  // 同じ URL の hash だけを変えても、ページは読み込み直されない（模擬のバックエンドが前の状態のまま残る）。毎回、新しく読み込む
  if (page.url() !== "about:blank") await page.goto("about:blank")
  await page.goto(`/#/${id}${query}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}

/** プロフィールの画面を開き、取得が終わるまで待つ */
export async function openProfile(page: Page) {
  await openSettings(page, "pages-profile-settings")
  await profileLoaded(page)
}

/**
 * プロフィールの画面の取得が終わるまで待つ（同じ文書の中でカテゴリを移った後と、画面を作り直した後にも使う）。
 * timeout は、取得を保留した間に待ち続けることを確かめる検品だけが渡す（既定は expect の既定の期限）
 */
export async function profileLoaded(page: Page, options: { timeout?: number } = {}) {
  await expect(page.getByTestId("profile-name")).toHaveValue("佐藤 花子", options)
  await expect(page.getByTestId("preference-language")).toBeVisible(options)
}

export async function openOrganization(page: Page) {
  await openSettings(page, "pages-organization-settings")
  await expect(page.getByTestId("org-name-input")).toHaveValue("本社営業部")
}

export async function openNotifications(page: Page) {
  await openSettings(page, "pages-notification-settings")
  await notificationsLoaded(page)
}

/** 通知の設定の画面の取得が終わるまで待つ（同じ文書の中でカテゴリを移った後にも使う） */
export async function notificationsLoaded(page: Page) {
  await expect(page.getByTestId("notification-matrix-switch-business.email")).toBeVisible()
}

/** 模擬のバックエンドを操作する（検品用。製品の UI からは呼ばない） */
export const control = (page: Page) => ({
  hold: (kind: string, stage: "before-respond" | "before-execute" = "before-respond") =>
    page.evaluate(([k, s]) => window.__fdReference!.control.hold(k, s as "before-respond"), [kind, stage] as const),
  release: (filter: Record<string, unknown> = {}) => page.evaluate((f) => window.__fdReference!.control.release(f as never), filter),
  held: (kind?: string) => page.evaluate((k) => window.__fdReference!.control.held().filter((h) => !k || h.kind === k).length, kind),
  /** reason：invalid の項目の理由（サーバーの fieldErrors。具体的な理由のある拒否） */
  failNext: (kind: string, mode: string, times = 1, reason?: string) =>
    page.evaluate(([k, m, t, r]) => window.__fdReference!.control.failNext(k as string, m as never, t as number, r ?? undefined), [kind, mode, times, reason ?? null] as const),
  requests: (kind: string) => page.evaluate((k) => window.__fdReference!.control.requests(k).length, kind),
  setKeyOutcome: (key: string, outcome: "failed" | "forbidden" | "conflict" | "unknown" | null) =>
    page.evaluate(([k, o]) => window.__fdReference!.control.settings.setKeyOutcome(k as string, o as never), [key, outcome] as const),
  setMemberRole: (workspaceId: string, userId: string, roleId: string) =>
    page.evaluate(([w, u, r]) => window.__fdReference!.control.setMemberRole(w, u, r), [workspaceId, userId, roleId] as const),
  signInAs: (userId: string) => page.evaluate((u) => window.__fdReference!.control.signInAs(u), userId),
})

/** App Shell の main がスクロールの領域のため、内容の全体を撮るときは、表示領域の高さを内容に合わせる */
export async function shotFull(page: Page, path: string) {
  const size = page.viewportSize()!
  const height = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("[data-testid=settings-shell-main]")
    const header = document.querySelector<HTMLElement>("[data-slot=app-shell-header], header")
    return Math.ceil((main?.scrollHeight ?? document.documentElement.scrollHeight) + (header?.getBoundingClientRect().height ?? 0))
  })
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) })
  await page.screenshot({ path, fullPage: true })
  await page.setViewportSize(size)
}
