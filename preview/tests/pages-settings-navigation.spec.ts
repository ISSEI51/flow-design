import { expect, test, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"
import { control, openOrganization, openProfile, openSettings } from "./pages-settings-helpers"

// Settings の Pages の間の移動：カテゴリの一覧、App Shell の入口（Sidebar の「設定」、アカウントメニュー）、未保存の変更の確認、
// 保存して移動、戻る、接続していない移動先、設定の検索、ログアウト、狭い領域の一覧と個別のページ、route の条件 item。

collectPageErrors(test)

const route = (page: Page) => page.getByTestId("reference-page").getAttribute("data-route")
const nav = (page: Page, id: string) => page.locator(`[data-setting-category="${id}"]`)

test.describe("settings navigation", { tag: "@webkit" }, () => {
  test("the category list moves between the three pages and marks the current one", async ({ page, isMobile }) => {
    test.skip(isMobile, "広い領域の一覧（狭い領域は別の検品）")
    await openProfile(page)
    await expect(nav(page, "profile")).toHaveAttribute("aria-current", "page")
    await nav(page, "notifications").click()
    await expect(page.getByTestId("notification-settings")).toBeVisible()
    expect(await route(page)).toBe("settings.notifications")
    await expect(nav(page, "notifications")).toHaveAttribute("aria-current", "page")
    expect(page.url()).toContain("route=settings.notifications")
    // 戻る
    await page.goBack()
    await expect(page.getByTestId("profile-settings")).toBeVisible()
  })

  test("the sidebar entry and the account menu reach the same settings", async ({ page, isMobile }) => {
    test.skip(isMobile, "Sidebar はデスクトップで確かめる")
    await openOrganization(page)
    await page.getByRole("link", { name: "設定", exact: true }).click()
    await expect(page.getByTestId("profile-settings")).toBeVisible()
    await page.getByTestId("settings-account-menu").click()
    await page.getByTestId("settings-menu-notifications").click({ scroll: "none" })
    await expect(page.getByTestId("notification-settings")).toBeVisible()
    await page.getByTestId("settings-account-menu").click()
    await page.getByTestId("settings-menu-profile").click({ scroll: "none" })
    await expect(page.getByTestId("profile-settings")).toBeVisible()
  })

  test("unsaved input is confirmed before moving; keep editing stays, save and leave saves then moves", async ({ page, isMobile }) => {
    await openProfile(page)
    await page.getByTestId("profile-name").fill("佐藤 花子（移動前）")
    if (isMobile) await page.locator("[data-slot=settings-back-link]").click()
    await nav(page, "notifications").click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("「氏名」の変更は保存されていません。")
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    expect(await route(page)).toBe("settings.profile")
    await expect(page.getByTestId("profile-name")).toHaveValue("佐藤 花子（移動前）")
    // iPhone の幅では、いま閉じた確認の「編集を続ける」と同じ位置に来る。人より速い押下は止まるため、キーボードで移動する
    await nav(page, "notifications").press("Enter")
    await dialog.getByRole("button", { name: "保存して移動" }).click()
    await expect(page.getByTestId("notification-settings")).toBeVisible()
    const name = await page.evaluate(() => window.__fdReference!.control.data().users.find((u) => u.id === "usr_sato")!.name)
    expect(name).toBe("佐藤 花子（移動前）")
  })

  test("browser back with unsaved input asks first", async ({ page }) => {
    await openProfile(page)
    await page.evaluate(() => (location.hash = "#/pages-profile-settings?route=settings.notifications"))
    await expect(page.getByTestId("notification-settings")).toBeVisible()
    await page.getByTestId("schedule-digest").click()
    await page.goBack()
    await expect(page.getByRole("alertdialog")).toContainText("「受け取る量の設定」の変更は保存されていません。")
    await page.getByRole("alertdialog").getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("profile-settings")).toBeVisible()
  })

  test("an unknown save result is named as unconfirmed, not as unsaved, and cannot be saved on leaving", async ({ page }) => {
    await openProfile(page)
    await control(page).failNext("settings.profile.update", "network-before")
    await page.getByTestId("profile-name").fill("佐藤 花子（不明）")
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "unknown")
    await page.evaluate(() => (location.hash = "#/pages-profile-settings?route=settings.notifications"))
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("保存されたかを確認できていません")
    await expect(dialog.getByRole("button", { name: "保存して移動" })).toHaveCount(0)
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
  })

  test("members and roles open the Administration destinations (not connected in this preview)", async ({ page, isMobile }) => {
    await openProfile(page)
    if (isMobile) await page.locator("[data-slot=settings-back-link]").click()
    await nav(page, "members").click()
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    await expect(page.getByTestId("reference-unconnected")).toHaveAttribute("data-route", "admin.members")
  })

  test("settings search moves to the item; items without permission are not offered", async ({ page, isMobile }) => {
    await openProfile(page)
    if (isMobile) await page.locator("[data-slot=settings-back-link]").click()
    await page.getByTestId("settings-search-open").click()
    await page.getByTestId("settings-search-input").fill("MFA")
    await page.getByRole("option", { name: /多要素認証を必須にする/ }).click({ scroll: "none" })
    await expect(page.getByTestId("organization-settings")).toBeVisible()
    await expect(page.getByTestId("policy-requireMfa")).toBeFocused()
    expect(page.url()).toContain("item=requireMfa")
    // 同じ Page の中の項目
    if (isMobile) await page.locator("[data-slot=settings-back-link]").click()
    await page.getByTestId("settings-search-open").click()
    await page.getByTestId("settings-search-input").fill("年度")
    await page.getByRole("option", { name: /会計年度の開始月/ }).click({ scroll: "none" })
    await expect(page.getByTestId("org-fiscal-year")).toBeFocused()
    // Escape で閉じたら、検索のボタンへ戻る
    if (isMobile) await page.locator("[data-slot=settings-back-link]").click()
    await page.getByTestId("settings-search-open").click()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("settings-search-open")).toBeFocused()
  })

  test("while the permission is re-verified, the search does not offer the security policies", async ({ page, isMobile }) => {
    await openOrganization(page)
    await control(page).hold("access.get")
    await control(page).setMemberRole("ws_hq", "usr_takahashi", "rol_hq_viewer")
    await expect(page.getByTestId("organization-pending")).toBeVisible()
    if (isMobile) await page.locator("[data-slot=settings-back-link]").click()
    await page.getByTestId("settings-search-open").click()
    await page.getByTestId("settings-search-input").fill("MFA")
    await expect(page.getByText("一致する設定がありません")).toBeVisible()
  })

  test("the route item focuses the setting when the page opens", async ({ page }) => {
    await openSettings(page, "pages-organization-settings", "?route=settings.organization&item=org-business-hours")
    await expect(page.getByTestId("org-hours-start")).toBeFocused()
  })

  test("signing out from the account menu confirms unsaved input and ends the session", async ({ page, isMobile }) => {
    test.skip(isMobile, "アカウントメニューは Sidebar の中（モバイルは Sheet）。デスクトップで確かめる")
    await openProfile(page)
    await page.getByTestId("profile-name").fill("佐藤 花子（ログアウト前）")
    await page.getByTestId("settings-account-menu").click()
    await page.getByTestId("settings-menu-sign-out").click({ scroll: "none" })
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.getByRole("alertdialog").getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("reference-unconnected")).toHaveAttribute("data-route", "auth.sign-in")
    await expect.poll(() => page.evaluate(async () => (await window.__fdReference!.api.auth.session()) === null)).toBe(true)
    const name = await page.evaluate(() => window.__fdReference!.control.data().users.find((u) => u.id === "usr_sato")!.name)
    expect(name).toBe("佐藤 花子")
  })
})

test.describe("settings navigation: narrow area", { tag: "@webkit" }, () => {
  test.use({ viewport: { width: 320, height: 720 } })

  test("the category list and the page are separate; focus moves to the heading and back to the link", async ({ page }) => {
    await openProfile(page)
    await expect(page.locator("[data-slot=settings-page]")).toHaveAttribute("data-view", "detail")
    await expect(nav(page, "profile")).toBeHidden()
    await page.locator("[data-slot=settings-back-link]").click()
    await expect(page.locator("[data-slot=settings-page]")).toHaveAttribute("data-view", "list")
    await expect(nav(page, "profile")).toBeFocused()
    await nav(page, "profile").click()
    await expect(page.locator("[data-settings-heading]")).toBeFocused()
    // 一覧から別のカテゴリへ移り、戻ると、一覧に戻る
    await page.locator("[data-slot=settings-back-link]").click()
    await nav(page, "notifications").click()
    await expect(page.getByTestId("notification-settings")).toBeVisible()
    await page.goBack()
    await expect(page.locator("[data-slot=settings-page]")).toHaveAttribute("data-view", "list")
    // 横にスクロールしない
    const overflow = await page.evaluate(() => {
      const main = document.querySelector<HTMLElement>("[data-testid=settings-shell-main]")!
      return main.scrollWidth - main.clientWidth
    })
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test("each page has no horizontal scroll at 320px", async ({ page }) => {
    for (const id of ["pages-profile-settings", "pages-organization-settings", "pages-notification-settings"] as const) {
      await openSettings(page, id)
      await expect(page.locator("[data-settings-heading]")).toBeVisible()
      await expect(page.getByTestId("settings-loading")).toHaveCount(0)
      const overflow = await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>("[data-testid=settings-shell-main]")!
        return Math.max(main.scrollWidth - main.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      })
      expect(overflow, id).toBeLessThanOrEqual(0)
    }
  })
})
