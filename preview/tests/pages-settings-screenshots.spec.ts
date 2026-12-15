import { join } from "node:path"

import { expect, test } from "@playwright/test"

import { collectPageErrors } from "./page-errors"
import { control, notificationsLoaded, openNotifications, openOrganization, openProfile, openSettings, profileLoaded, shotFull } from "./pages-settings-helpers"

// Settings の Pages のスクリーンショット。保存した画像は、目視で確かめる（preview/screenshots/<project>/。Git の管理外）。
// 範囲：Desktop 1280（既定）と 1440、幅 320px、Pixel 7、WebKit（デスクトップと iPhone 15）。
// 状態：初期の表示、狭い領域のカテゴリの一覧、閲覧だけの組織の設定、権限のない利用者、結果が不明、保存の失敗、
// 未保存の変更の確認、パスワードの変更、設定の検索、ポリシーの確認。

collectPageErrors(test)

test.describe("screenshots", { tag: "@webkit" }, () => {
  // 幅（project の既定、1440、320）ごとに test を分ける（1 つの test で 9 回撮ると、遅い環境で 30 秒の期限に近づくため）。
  // 各画面は openSettings で文書を読み込み直してから撮るため、前の幅の撮影に依存しない。
  // モバイルの project は、分ける前と同じく端末の幅だけで撮る。
  for (const width of [null, 1440, 320] as const) {
    test(`capture the three settings pages (${width ? `${width}px` : "project viewport"})`, async ({ page, isMobile }, info) => {
      test.skip(isMobile && width !== null, "モバイルの project は、端末の幅だけで撮る")
      const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
      const suffix = width ? `-${width}` : ""
      const shot = (name: string) => shotFull(page, `${dir}/pages-settings-${name}${suffix}.png`)
      await page.emulateMedia({ reducedMotion: "reduce" })

      const initial = page.viewportSize()!
      if (width) await page.setViewportSize({ width, height: 900 })
      await openProfile(page)
      await shot("profile")
      await openOrganization(page)
      await shot("organization")
      await openNotifications(page)
      await shot("notifications")
      if (width) await page.setViewportSize(initial)
    })
  }

  test("capture states", async ({ page, isMobile }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    const shot = (name: string) => shotFull(page, `${dir}/pages-settings-${name}.png`)
    await page.emulateMedia({ reducedMotion: "reduce" })
    // ページの読み込み（openSettings。500 件を超えるモジュールを読み込み直す）は、模擬のバックエンドの状態（失敗の予約、利用者、
    // 保存した値）を初めの状態に戻す必要がある区間の前だけで行う。直前の区間がバックエンドの状態を変えていない場合は、
    // 同じ文書の中でカテゴリを移り、読み込んだときと同じ取得の終わりを待つ（撮る画面は、読み込み直した場合と同じ）
    const category = (id: string) => page.locator(`[data-setting-category="${id}"]`)
    const backLink = page.locator("[data-slot=settings-back-link]")

    // 狭い領域：カテゴリの一覧
    if (isMobile) {
      await openProfile(page)
      await backLink.click()
      await expect(page.locator("[data-slot=settings-page]")).toHaveAttribute("data-view", "list")
      await shot("list")
    }

    // 即時保存の結果が不明と、明示的な保存の失敗
    // モバイルは、カテゴリの一覧からプロフィールへ移る（一覧を撮る区間は、バックエンドの状態を変えていない）
    if (isMobile) {
      await category("profile").click()
      await profileLoaded(page)
    } else {
      await openProfile(page)
    }
    await control(page).failNext("settings.preferences.set", "network-after")
    await page.getByTestId("preference-density").click()
    await page.getByRole("option", { name: "コンパクト" }).click({ scroll: "none" })
    await expect(page.getByTestId("preference-density-status")).toHaveAttribute("data-state", "unknown")
    await control(page).failNext("settings.profile.update", "rejected")
    await page.getByTestId("profile-name").fill("佐藤 花")
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "failed")
    await shot("profile-states")

    // パスワードの変更
    await page.getByTestId("password-open").click()
    await expect(page.getByTestId("password-dialog")).toBeVisible()
    await page.getByTestId("password-new").fill("short")
    await expect(page.getByTestId("password-dialog")).toHaveCSS("opacity", "1")
    await page.screenshot({ path: `${dir}/pages-settings-password.png` })

    // 閲覧だけ（メンバー）と、権限のない利用者（閲覧者）
    await openOrganization(page)
    await control(page).signInAs("usr_takahashi")
    await expect(page.getByTestId("basics-readonly")).toBeVisible()
    await shot("organization-readonly")
    await control(page).signInAs("usr_tanaka")
    await expect(page.getByTestId("organization-forbidden")).toBeVisible()
    await shot("organization-forbidden")

    // ポリシーを強める変更の確認
    await openOrganization(page)
    await page.getByTestId("policy-requireMfa").click()
    await expect(page.getByTestId("policy-confirm")).toHaveCSS("opacity", "1")
    await page.screenshot({ path: `${dir}/pages-settings-policy-confirm.png` })
    await page.getByRole("button", { name: "キャンセル" }).click()
    // 閉じる動きが終わってから入力する（閉じている間は、内容の外の操作が inert になる）
    await expect(page.getByTestId("policy-confirm")).toHaveCount(0)

    // 未保存の変更の確認（組織の情報を変えて、通知の設定へ移る）
    await page.getByTestId("org-name-input").fill("本社営業部（変更中）")
    await expect(page.getByTestId("basics-status")).toHaveAttribute("data-state", "dirty")
    if (isMobile) {
      await page.locator("[data-slot=settings-back-link]").click()
    }
    await page.locator('[data-setting-category="notifications"]').click()
    await expect(page.getByRole("alertdialog")).toHaveCSS("opacity", "1")
    await page.screenshot({ path: `${dir}/pages-settings-unsaved.png` })
    await page.getByRole("button", { name: "変更を破棄" }).click()

    // 通知の設定：固定と個人の設定、保存の失敗
    // 破棄すると、選んだ通知の設定へ移る。組織を開いてからの変更（ポリシー、組織の名前）は、保存せずに取り消したため、
    // バックエンドの状態は組織を開いたときのまま
    await notificationsLoaded(page)
    await control(page).setKeyOutcome("job.email", "failed")
    await page.getByTestId("notification-matrix-switch-job.email").click()
    await expect(page.getByTestId("notification-matrix-status-job.email")).toHaveAttribute("data-state", "failed")
    await shot("notifications-states")

    // 設定の検索
    // プロフィールへ移る（通知の設定の失敗の予約と失敗の結果は、プロフィールの取得と表示に関係しない）
    if (isMobile) await backLink.click()
    await category("profile").click()
    await profileLoaded(page)
    if (isMobile) await backLink.click()
    await page.getByTestId("settings-search-open").click()
    await page.getByTestId("settings-search-input").fill("通知")
    await expect(page.getByTestId("settings-search-dialog")).toHaveCSS("opacity", "1")
    await page.screenshot({ path: `${dir}/pages-settings-search.png` })
  })
})

test.describe("smoke", () => {
  test("each preview opens its page", async ({ page }) => {
    for (const id of ["pages-profile-settings", "pages-organization-settings", "pages-notification-settings"] as const) {
      await openSettings(page, id)
      await expect(page.getByRole("heading", { level: 1, name: "設定" })).toBeVisible()
    }
  })
})
