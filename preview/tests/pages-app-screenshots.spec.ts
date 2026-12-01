import { join } from "node:path"

import { expect, test, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"
import { openApp, openAppAs } from "./pages-app-helpers"

// Reference Application のスクリーンショット。保存した画像は、目視で確かめる（preview/screenshots/<project>/。Git の管理外）。
// 範囲：Desktop 1280（既定）と 1440、幅 320px、Pixel 7、WebKit（デスクトップと iPhone 15）。
// 20 種類の Page を、App Shell の中（認証の画面は Minimal Shell）で撮る。状態：通知センター、System Banner（オフライン）、
// 権限のない画面、見つからない顧客。

collectPageErrors(test)

const FIXED_NOW = new Date("2026-11-25T10:00:00+09:00")

/** App Shell の内容（AppShellMain の中のスクロール）を含めて、全体を撮る */
async function shotFull(page: Page, path: string) {
  const size = page.viewportSize()!
  const height = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("[data-slot=app-shell-main]")
    const header = document.querySelector<HTMLElement>("[data-slot=app-shell-header]")
    const banner = document.querySelector<HTMLElement>("[data-slot=system-banner]")
    if (!main) return document.documentElement.scrollHeight
    return Math.ceil(main.scrollHeight + (header?.getBoundingClientRect().height ?? 0) + (banner?.getBoundingClientRect().height ?? 0))
  })
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) })
  await page.screenshot({ path, fullPage: false })
  await page.setViewportSize(size)
}

/** 画面の取得が終わるまで待つ（権限の確認が終わり、読み込み中の表示が残っていない） */
async function settled(page: Page) {
  // App Shell の権限の確認が終わる（Sidebar の入口は、確認した権限で決まる）
  await expect(page.getByTestId("app-shell")).toHaveAttribute("data-access", "verified", { timeout: 15_000 })
  await expect(page.getByText(/権限を確認しています/)).toHaveCount(0, { timeout: 15_000 })
  await expect(page.locator("[aria-busy=true], [data-slot=skeleton], [data-fetch-status=loading]")).toHaveCount(0, { timeout: 15_000 })
}

const workspaceRoutes: [string, string][] = [
  ["home", "?route=dashboard.strategic"],
  ["operational", "?route=dashboard.operational"],
  ["data-list", "?route=data.list"],
  ["record-detail", "?route=data.detail&customerId=cus_0002"],
  ["record-create", "?route=data.create"],
  ["record-edit", "?route=data.edit&customerId=cus_0002"],
  ["analysis-overview", "?route=analytics.overview"],
  ["comparison", "?route=analytics.comparison"],
  ["drill-down", "?route=analytics.drill-down&metric=churned-customers&from=2026-10-01&to=2026-10-31"],
  ["contract-registration", "?route=workflow.contract-registration&customerId=cus_0002"],
  ["import", "?route=workflow.import"],
  ["profile", "?route=settings.profile"],
  ["organization", "?route=settings.organization"],
  ["notification-settings", "?route=settings.notifications"],
  ["members", "?route=admin.members"],
  ["roles", "?route=admin.roles"],
]

test.describe("screenshots", { tag: "@webkit" }, () => {
  test.setTimeout(180_000)
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_NOW)
    await page.emulateMedia({ reducedMotion: "reduce" })
  })

  test("capture the 20 pages in the reference application", async ({ page, isMobile }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    const widths = isMobile ? [null] : [null, 1440, 320]
    const initial = page.viewportSize()!
    for (const width of widths) {
      if (width) await page.setViewportSize({ width, height: 900 })
      const suffix = width ? `-${width}` : ""
      // 認証の画面（Minimal Shell）
      for (const [name, query] of [["sign-in", "?route=auth.sign-in"], ["sign-up", "?route=auth.sign-up"], ["recovery", "?route=auth.recovery"]] as const) {
        await openApp(page, query)
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
        await shotFull(page, `${dir}/pages-app-${name}${suffix}.png`)
      }
      await openApp(page, "?route=auth.initial-setup")
      await page.evaluate(() => window.__fdReference!.control.signInAs("usr_nakamura"))
      await expect(page.getByTestId("initial-setup")).toBeVisible()
      await shotFull(page, `${dir}/pages-app-initial-setup${suffix}.png`)
      // 組織への所属が必要な画面（App Shell）
      for (const [name, query] of workspaceRoutes) {
        await openAppAs(page, "usr_sato", query)
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
        await settled(page)
        await shotFull(page, `${dir}/pages-app-${name}${suffix}.png`)
      }
    }
    await page.setViewportSize(initial)
  })

  test("capture the shell states", async ({ page }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await openAppAs(page, "usr_sato", "?route=data.list")
    await settled(page)
    // 通知センター
    await page.evaluate(() => window.__fdReference!.control.pushNotification({ workspaceId: "ws_hq", userId: "usr_sato", type: "business", title: "株式会社青葉商事の担当者になりました", target: { kind: "customer", id: "cus_0073", label: "顧客" } }))
    await page.getByTestId("app-notifications-trigger").click()
    await expect(page.getByTestId("app-notifications")).toBeVisible()
    await page.screenshot({ path: `${dir}/pages-app-notifications.png` })
    await page.keyboard.press("Escape")
    // System Banner（オフライン）
    await page.evaluate(() => window.__fdReference!.control.setConnection(false))
    await expect(page.getByTestId("app-banner")).toBeVisible()
    await page.screenshot({ path: `${dir}/pages-app-offline.png` })
    await page.evaluate(() => window.__fdReference!.control.setConnection(true))
    // 見つからない顧客、権限のない画面（閲覧者の取り込み）
    await openAppAs(page, "usr_sato", "?route=data.detail&customerId=cus_9999")
    await expect(page.getByTestId("record-detail-missing")).toBeVisible()
    await page.screenshot({ path: `${dir}/pages-app-missing.png` })
    await openApp(page, "?route=workflow.import")
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_tanaka"))
    await expect(page.getByTestId("app-shell")).toBeVisible()
    await settled(page)
    await page.screenshot({ path: `${dir}/pages-app-forbidden.png` })
    // モバイルの Sidebar（Sheet）
    if ((page.viewportSize()?.width ?? 1280) < 768) {
      await page.getByTestId("app-sidebar-trigger").click()
      await expect(page.locator("[data-slot=sidebar][data-mobile=true]")).toBeVisible()
      await page.screenshot({ path: `${dir}/pages-app-sidebar.png` })
    }
  })
})
