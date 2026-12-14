import { expect, test, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"
import { control, HQ, KYUSHU, openProfile, profileLoaded } from "./pages-settings-helpers"
import { installReauthFailureProbe, saveReauthFailure } from "./reauth-failure-diagnostic"
import { installProfileStatusQueryProbe, isProfileStatusQueryTarget, isResentNotFoundTarget, saveProfileStatusQueryFailure, shouldSaveProfileStatusQuery, shouldSaveResentNotFound } from "./profile-status-query-diagnostic"

// Profile Settings（#/pages-profile-settings）の検品。保存の単位（氏名：明示的な保存、表示：項目ごとの即時保存、
// パスワード：1 回だけの操作）ごとに、成功、確定した失敗、結果の不明、競合、古い応答、複数の未保存の単位を確かめる。
// 応答の順序は、模擬のバックエンドの保留と解放で決める（固定の時間で待たない）。

collectPageErrors(test)

const user = (page: Page) => page.evaluate(() => window.__fdReference!.control.data().users.find((u) => u.id === "usr_sato")!)
const prefs = (page: Page) => page.evaluate(() => window.__fdReference!.control.data().preferences["usr_sato"])

/** 切り替え先の組織と、切り替えた後の文脈の文（利用者と組織の名前） */
const WORKSPACE_CONTEXT = { [KYUSHU]: "佐藤 花子・九州支店", [HQ]: "佐藤 花子・本社営業部" } as const

/**
 * ほかの場所での組織の切り替え（検証用の操作。確認を通さない）で、画面を作り直す。既定の切り替え先は九州支店。
 * パスワードの Dialog がモーダルのため、検証用の操作の選択を、ページの中から直接変える。
 * 作り直した画面のプロフィールと表示の設定の取得が終わるまで待つ。取得中の表示（Skeleton）は取得した内容より低く、
 * 取得が終わると、その下のパスワードの行が下へ動く。取得中に押すと、mousedown は照会のボタンに届き、
 * mouseup と click はボタンの外に届くことがあった（Linux の WebKit の CI。run 49234536157 など。照会は送られない）。
 * 画面を作り直す検品は、この関数を通す（取得の完了の待ちを、検品ごとに書き足さない）
 */
async function switchWorkspaceElsewhere(page: Page, options: { workspace?: keyof typeof WORKSPACE_CONTEXT; timeout?: number } = {}) {
  const workspace = options.workspace ?? KYUSHU
  await page.evaluate((id) => {
    const select = document.querySelector<HTMLSelectElement>("[data-testid=reference-verify-workspace]")!
    select.value = id
    select.dispatchEvent(new Event("change", { bubbles: true }))
  }, workspace)
  await expect(page.getByText(WORKSPACE_CONTEXT[workspace])).toBeVisible()
  await expect(page.getByTestId("password-dialog")).toHaveCount(0)
  await profileLoaded(page, { timeout: options.timeout })
}

async function choose(page: Page, key: string, option: string) {
  await page.getByTestId(`preference-${key}`).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}

test.describe("profile: explicit save of the name", { tag: "@webkit" }, () => {
  test("saves only when changed, shows the unsaved state, and normalizes the value", async ({ page }) => {
    await openProfile(page)
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-blocked")).toHaveText("変更がないため、保存していません。")
    expect(await control(page).requests("settings.profile.update")).toBe(0)

    await page.getByTestId("profile-name").fill("  佐藤 はなこ  ")
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "dirty")
    await expect(page.getByTestId("profile-blocked")).toHaveText("")
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "saved")
    // サーバーが前後の空白を取り除いた値を表示する
    await expect(page.getByTestId("profile-name")).toHaveValue("佐藤 はなこ")
    expect((await user(page)).name).toBe("佐藤 はなこ")
    expect((await user(page)).version).toBe(2)
  })

  test("a definite failure keeps the input; a retry saves it", async ({ page }) => {
    await openProfile(page)
    await control(page).failNext("settings.profile.update", "rejected")
    await page.getByTestId("profile-name").fill("佐藤 花")
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "failed")
    await expect(page.getByTestId("profile-status")).toContainText("入力した内容は残っています")
    await expect(page.getByTestId("profile-name")).toHaveValue("佐藤 花")
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "saved")
    expect((await user(page)).name).toBe("佐藤 花")
  })

  test("server validation is shown as invalid and keeps the input", async ({ page }) => {
    await openProfile(page)
    await page.getByTestId("profile-name").fill("   ")
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "invalid")
    await expect(page.getByTestId("profile-status")).toContainText("氏名を入力してください。")
    expect((await user(page)).name).toBe("佐藤 花子")
  })

  test("a name longer than the limit is not sent", async ({ page }) => {
    await openProfile(page)
    await page.getByTestId("profile-name").fill("あ".repeat(51))
    await expect(page.getByText("氏名は 50 文字以内で入力してください（51 文字）")).toBeVisible()
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-blocked")).toHaveText("氏名は 50 文字以内で入力してください。")
    expect(await control(page).requests("settings.profile.update")).toBe(0)
  })

  test("an unknown result blocks another save and discard until verified", async ({ page }) => {
    await openProfile(page)
    // サーバーでは処理されたが、応答が届かない
    await control(page).failNext("settings.profile.update", "network-after")
    await page.getByTestId("profile-name").fill("佐藤 花子（営業）")
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "unknown")
    await expect(page.getByTestId("profile-discard")).toBeDisabled()
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-blocked")).toContainText("前の保存の結果を確認するまで")
    expect(await control(page).requests("settings.profile.update")).toBe(1)
    await page.getByTestId("profile-status").getByRole("button", { name: "保存されたかを確認" }).click()
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "saved")
    expect(await control(page).requests("settings.profile.update")).toBe(1)
  })

  test("a change made elsewhere is a conflict; verify shows the server value and keeps the input", async ({ page }) => {
    await openProfile(page)
    // ほかの場所（別のタブ）での変更
    await page.evaluate(async () => {
      const b = window.__fdReference!
      await b.api.settings.updateProfile({ userId: "usr_sato", expectedVersion: 1, values: { name: "佐藤 花子（別のタブ）" } }, { operationId: "op-other-tab" })
    })
    await page.getByTestId("profile-name").fill("佐藤 はな")
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "conflict")
    await page.getByTestId("profile-status").getByRole("button", { name: "保存されたかを確認" }).click()
    await expect(page.getByTestId("profile-status")).toContainText("保存されていませんでした。入力した内容は残っています。")
    await expect(page.getByTestId("profile-name")).toHaveValue("佐藤 はな")
    // 確認の後は、新しい版で保存できる
    await page.getByTestId("profile-save").click()
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "saved")
    expect((await user(page)).name).toBe("佐藤 はな")
  })
})

test.describe("profile: instant save of the display preferences", { tag: "@webkit" }, () => {
  test("descriptions only add what the label does not say; the save method and the scope are kept", async ({ page }) => {
    await openProfile(page)
    const display = page.locator("[data-setting-id=language]").locator("..")
    await expect(page.getByTestId("settings-scope")).toHaveText("対象：佐藤 花子さん（個人の設定。あなたのアカウントだけに適用されます。すべての組織で共通です）")
    await expect(page.getByText("変更はすぐに保存されます。")).toBeVisible()
    // 表示言語はラベルで用途が分かる。一覧の表示の密度は、影響する一覧を示す
    await expect(display).not.toContainText("画面の言葉に使います")
    await expect(page.getByText("顧客やメンバーの一覧の行の高さです。")).toBeVisible()
  })

  test("saves one item at a time; the result is announced and shown near the item", async ({ page }) => {
    await openProfile(page)
    await choose(page, "density", "コンパクト")
    await expect(page.getByTestId("preference-density-status")).toHaveAttribute("data-state", "saved")
    await expect(page.getByTestId("preferences-live")).toHaveText("一覧の表示の密度を保存しました")
    expect((await prefs(page)).values.density).toBe("compact")
    expect(await control(page).requests("settings.preferences.set")).toBe(1)
    expect(await control(page).requests("settings.profile.update")).toBe(0)
  })

  test("consecutive changes of the same item are serialized; the last choice is the server value", async ({ page }) => {
    await openProfile(page)
    await control(page).hold("settings.preferences.set")
    await choose(page, "startPage", "業務の状況")
    await expect.poll(() => control(page).held("settings.preferences.set")).toBe(1)
    await choose(page, "startPage", "顧客の一覧")
    // 版の照合：前の要求の結果を待つ間は、次の要求を送らない
    expect(await control(page).held("settings.preferences.set")).toBe(1)
    await control(page).release({ kind: "settings.preferences.set" })
    await expect.poll(() => control(page).held("settings.preferences.set")).toBe(1)
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "settings.preferences.set" })
    await expect(page.getByTestId("preference-startPage-status")).toHaveAttribute("data-state", "saved")
    await expect(page.getByTestId("preference-startPage")).toContainText("顧客の一覧")
    expect((await prefs(page)).values.startPage).toBe("data.list")
  })

  test("a definite failure returns to the server value", async ({ page }) => {
    await openProfile(page)
    await control(page).setKeyOutcome("density", "failed")
    await choose(page, "density", "コンパクト")
    await expect(page.getByTestId("preference-density-status")).toHaveAttribute("data-state", "failed")
    await expect(page.getByTestId("preference-density-status")).toContainText("元の設定に戻しました")
    await expect(page.getByTestId("preference-density")).toContainText("標準")
  })

  test("an unknown result is not reverted and is verified by fetching; other items and units stay usable", async ({ page }) => {
    await openProfile(page)
    await control(page).failNext("settings.preferences.set", "network-before")
    await choose(page, "language", "English")
    await expect(page.getByTestId("preference-language-status")).toHaveAttribute("data-state", "unknown")
    // 戻さない（サーバーで保存されている場合がある）
    await expect(page.getByTestId("preference-language")).toContainText("English")
    await choose(page, "density", "コンパクト")
    await expect(page.getByTestId("preference-density-status")).toHaveAttribute("data-state", "saved")
    await page.getByTestId("preference-language-status").getByRole("button", { name: "保存されたかを確認" }).click()
    await expect(page.getByTestId("preference-language-status")).toContainText("保存されていませんでした")
    await expect(page.getByTestId("preference-language")).toContainText("日本語")
  })

  test("after an unknown result that was applied, the next change is checked by version and reported as a conflict", async ({ page }) => {
    await openProfile(page)
    // サーバーでは保存されたが、応答が届かない。次の変更は、最後に確認できた版で送られ、サーバーが競合として拒否する
    await control(page).failNext("settings.preferences.set", "network-after")
    await choose(page, "density", "コンパクト")
    await expect(page.getByTestId("preference-density-status")).toHaveAttribute("data-state", "unknown")
    await choose(page, "density", "標準")
    await expect(page.getByTestId("preference-density-status")).toHaveAttribute("data-state", "conflict")
    expect((await prefs(page)).values.density).toBe("compact")
    await page.getByTestId("preference-density-status").getByRole("button", { name: "保存されたかを確認" }).click()
    await expect(page.getByTestId("preference-density")).toContainText("コンパクト")
  })

  test("a preference changed elsewhere is shown after the next refetch", async ({ page }) => {
    await openProfile(page)
    await page.evaluate(async () => {
      const api = window.__fdReference!.api.settings
      await api.setPreference({ userId: "usr_sato", key: "density", value: "compact", ifMatch: 1 }, { operationId: "op-other-tab-1" })
      // 氏名の変更は、業務データの変更の知らせを出す（画面が取得し直す）
      await api.updateProfile({ userId: "usr_sato", expectedVersion: 1, values: { name: "佐藤 花子" + "（別のタブ）" } }, { operationId: "op-other-tab-2" })
    })
    await expect(page.getByTestId("preference-density")).toContainText("コンパクト")
    // 明示的な保存のフォームは、取得し直した値で入力を置き換えない（保存のときに、版の照合で競合として示す）
    await expect(page.getByTestId("profile-name")).toHaveValue("佐藤 花子")
  })

  test("saving one unit keeps the unsaved input of another unit", async ({ page }) => {
    await openProfile(page)
    await page.getByTestId("profile-name").fill("佐藤 花子（入力中）")
    await choose(page, "density", "コンパクト")
    await expect(page.getByTestId("preference-density-status")).toHaveAttribute("data-state", "saved")
    await expect(page.getByTestId("profile-name")).toHaveValue("佐藤 花子（入力中）")
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "dirty")
  })
})

test.describe("profile: password change", { tag: "@webkit" }, () => {
  test.beforeEach(async ({ page }, info) => {
    if (info.project.name === "webkit" && info.title === "rebuilding the screen during re-authentication still starts from the status query") {
      await installReauthFailureProbe(page)
    }
  })
  test.afterEach(async ({ page }, info) => {
    if (info.project.name === "webkit" && info.title === "rebuilding the screen during re-authentication still starts from the status query" && info.status !== info.expectedStatus) {
      await saveReauthFailure(page, info)
    }
  })
  // テストだけの診断（製品のコードには含まれない。:455 と :478 の Linux の webkit と、:478 と :534 の Linux の webkit-mobile だけ。照会のボタンの押下・click・照会の発行と保留を記録し、想定外の結果の場合だけ保存する）
  test.beforeEach(async ({ page }, info) => {
    if (isProfileStatusQueryTarget(info) || isResentNotFoundTarget(info)) await installProfileStatusQueryProbe(page, isResentNotFoundTarget(info))
  })
  test.afterEach(async ({ page }, info) => {
    if (shouldSaveProfileStatusQuery(info) || shouldSaveResentNotFound(info)) await saveProfileStatusQueryFailure(page, info)
  })

  async function fill(page: Page, current: string, next: string) {
    await page.getByTestId("password-open").click()
    await page.getByTestId("password-current").fill(current)
    await page.getByTestId("password-new").fill(next)
  }

  test("checks the current password and the requirements, then changes it and creates a security notification", async ({ page }) => {
    await openProfile(page)
    const before = await page.evaluate(() => window.__fdReference!.control.data().notifications.filter((n) => n.userId === "usr_sato" && n.type === "security").length)
    await fill(page, "wrong-password", "short")
    await page.getByTestId("password-submit").click()
    await expect(page.getByText(/新しいパスワードの要件を満たしていません/)).toBeVisible()
    expect(await control(page).requests("auth.change-password")).toBe(0)
    await page.getByTestId("password-new").fill("NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByText("現在のパスワードが正しくありません")).toBeVisible()
    expect(await control(page).requests("auth.change-password")).toBe(0)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await page.getByTestId("password-current").fill(demo)
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-dialog")).toBeHidden()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
    // フォーカスは、開いたボタンに戻る
    await expect(page.getByTestId("password-open")).toBeFocused()
    const after = await page.evaluate(() => window.__fdReference!.control.data().notifications.filter((n) => n.userId === "usr_sato" && n.type === "security").length)
    expect(after).toBeGreaterThan(before)
    // 要求の記録に、パスワードを残さない
    const recorded = await page.evaluate(() => JSON.stringify(window.__fdReference!.control.requests()))
    expect(recorded).not.toContain("NewPassword2026")
  })

  test("an unknown result is verified with the same operation, never resent; the button is not offered while unknown", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await control(page).failNext("auth.change-password", "network-after")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-unknown")).toBeVisible()
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-blocked")).toContainText("前の変更の結果を確認するまで")
    expect(await control(page).requests("auth.change-password")).toBe(1)
    // 閉じても、結果が不明な間は「パスワードを変更」を置かず、照会の操作を置く
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("password-dialog")).toBeHidden()
    await expect(page.getByTestId("password-open")).toHaveCount(0)
    await expect(page.getByTestId("password-status")).toContainText("確認できませんでした")
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
    expect(await control(page).requests("auth.change-password")).toBe(1)
  })

  test("a request that did not arrive can be sent again with the same operation id", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await control(page).failNext("auth.change-password", "network-before")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-unknown")).toBeVisible()
    await page.getByTestId("password-verify").click()
    await expect(page.getByTestId("password-error")).toContainText("変更されていませんでした。もう一度変更できます。")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
    const ops = await page.evaluate(() => window.__fdReference!.control.requests("auth.change-password").map((r) => r.operationId))
    expect(ops).toHaveLength(2)
    expect(ops[0]).toBe(ops[1])
  })

  test("after closing the dialog, verifying from the row shows that the password was not changed", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await control(page).failNext("auth.change-password", "network-before")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-unknown")).toBeVisible()
    await page.keyboard.press("Escape")
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードは変更されていませんでした。もう一度変更できます。")
    await expect(page.getByTestId("password-open")).toBeVisible()
  })

  test("an unknown password change is confirmed before leaving and is still unknown after returning", async ({ page, isMobile }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await control(page).failNext("auth.change-password", "network-after")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-unknown")).toBeVisible()
    await page.keyboard.press("Escape")
    if (isMobile) await page.locator("[data-slot=settings-back-link]").click()
    await page.locator('[data-setting-category="notifications"]').click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("「パスワードの変更」は、保存されたかを確認できていません")
    await expect(dialog.getByRole("button", { name: "保存して移動" })).toHaveCount(0)
    await dialog.getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("notification-settings")).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId("profile-settings")).toBeVisible()
    // 狭い領域では、一覧から移ったため、戻ると一覧を示す
    if (isMobile) await page.locator('[data-setting-category="profile"]').click()
    // 照会の前に、新しい変更を送らせない（同じ operationId で照会する）
    await expect(page.getByTestId("password-open")).toHaveCount(0)
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
    expect(await control(page).requests("auth.change-password")).toBe(1)
  })

  test("leaving while the change is being sent waits for the response", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await control(page).hold("auth.change-password")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect.poll(() => control(page).held("auth.change-password")).toBe(1)
    await page.evaluate(() => (location.hash = "#/pages-profile-settings?route=settings.notifications"))
    await expect(page.getByRole("alertdialog")).toContainText("保存しています")
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "auth.change-password" })
    await expect(page.getByTestId("notification-settings")).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId("password-open")).toBeVisible()
    await expect(page.getByTestId("password-verify-row")).toHaveCount(0)
  })

  test("leaving while the change is being sent, a definite failure switches to the confirmation instead of leaving", async ({ page }) => {
    await openProfile(page)
    await control(page).hold("auth.reauthenticate")
    await fill(page, "wrong-password", "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect.poll(() => control(page).held("auth.reauthenticate")).toBe(1)
    await page.evaluate(() => (location.hash = "#/pages-profile-settings?route=settings.notifications"))
    await expect(page.getByRole("alertdialog")).toContainText("保存しています")
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "auth.reauthenticate" })
    // 失敗を知らせずに移動しない。確認に切り替わり、編集を続けると、誤りの表示と入力が残る
    const dialog = page.getByRole("alertdialog")
    await expect(dialog.getByRole("button", { name: "編集を続ける" })).toBeVisible()
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("profile-settings")).toBeVisible()
    await expect(page.getByText("現在のパスワードが正しくありません")).toBeVisible()
    await expect(page.getByTestId("password-new")).toHaveValue("NewPassword2026")
  })

  test("a navigation request while the discard confirmation is open shows only one confirmation", async ({ page }) => {
    await openProfile(page)
    await fill(page, "abc", "def")
    await page.getByTestId("password-cancel").click()
    await expect(page.getByRole("alertdialog")).toHaveCount(1)
    await page.evaluate(() => (location.hash = "#/pages-profile-settings?route=settings.notifications"))
    await expect(page.getByRole("alertdialog")).toContainText("「パスワードの変更」の変更は保存されていません")
    await expect(page.getByRole("alertdialog")).toHaveCount(1)
    await page.getByRole("alertdialog").getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("password-current")).toHaveValue("abc")
  })

  test("a status query while the original request has not been executed does not report 'not changed'", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    // 変更の要求を、サーバーで実行する前に保留する（届いていない状態）
    await control(page).hold("auth.change-password", "before-execute")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect.poll(() => control(page).held("auth.change-password")).toBe(1)
    await switchWorkspaceElsewhere(page)
    // 作り直した画面は、送っている要求の結果を確かめる操作から始める
    await page.getByTestId("password-verify-row").click()
    // 照会の結果が出るまで待つ（確認中の文が消える）
    await expect(page.getByTestId("password-status")).not.toHaveText(/確認しています|^$/)
    // 要求はまだ実行されていない。「変更されていませんでした」とは示さない（結果は不明のまま）
    await expect(page.getByTestId("password-status")).not.toContainText("変更されていませんでした")
    await expect(page.getByTestId("password-verify-row")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "auth.change-password" })
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
    expect(await control(page).requests("auth.change-password")).toBe(1)
  })

  test("a status query while the response is still held shows a change that was already processed", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    // サーバーでは処理し、応答だけを保留する
    await control(page).hold("auth.change-password", "before-respond")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect.poll(() => control(page).held("auth.change-password")).toBe(1)
    await switchWorkspaceElsewhere(page)
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
    expect(await control(page).requests("auth.change-password")).toBe(1)
  })

  test("rebuilding the screen during re-authentication still starts from the status query", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await control(page).hold("auth.reauthenticate", "before-execute")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect.poll(() => control(page).held("auth.reauthenticate")).toBe(1)
    await switchWorkspaceElsewhere(page)
    // 作り直した画面は、送っている変更を知らずに新しい変更を受け付けない
    await expect(page.getByTestId("password-open")).toHaveCount(0)
    await expect(page.getByTestId("password-verify-row")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "auth.reauthenticate" })
    await expect.poll(() => control(page).requests("auth.change-password")).toBe(1)
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
  })

  test("a change that was not sent (re-authentication failed) is not reported as changed after an earlier success", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
    // 2 回目：現在のパスワードを誤り、再認証を保留する。その間に画面を作り直す
    await control(page).hold("auth.reauthenticate", "before-execute")
    await fill(page, "wrong-password", "OtherPassword2027")
    await page.getByTestId("password-submit").click()
    await expect.poll(() => control(page).held("auth.reauthenticate")).toBe(1)
    await switchWorkspaceElsewhere(page)
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "auth.reauthenticate" })
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードは変更されていませんでした。もう一度変更できます。")
    expect(await control(page).requests("auth.change-password")).toBe(1)
  })

  test("a late response of an earlier change does not overwrite the record of a newer change", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await control(page).hold("auth.change-password", "before-respond")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect.poll(() => control(page).held("auth.change-password")).toBe(1)
    await switchWorkspaceElsewhere(page)
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
    // 新しい変更は、届かずに結果が不明になる
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).failNext("auth.change-password", "network-before")
    await fill(page, "NewPassword2026", "OtherPassword2027")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-unknown")).toBeVisible()
    await page.keyboard.press("Escape")
    // 前の変更の応答が、遅れて届く
    await control(page).release({ kind: "auth.change-password" })
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードは変更されていませんでした。もう一度変更できます。")
  })

  test("a status query sent before the change is executed is not reported as 'not changed' even if the change finishes first", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await control(page).hold("auth.change-password", "before-execute")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect.poll(() => control(page).held("auth.change-password")).toBe(1)
    await switchWorkspaceElsewhere(page)
    // 照会は、変更の実行の前にサーバーで処理され（届いていない）、その応答だけを保留する
    await control(page).hold("operations.status", "before-respond")
    await page.getByTestId("password-verify-row").click()
    await expect.poll(() => control(page).held("operations.status")).toBe(1)
    // 変更が実行されて応答が届き、その後に照会の応答が届く
    await control(page).release({ kind: "auth.change-password" })
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "operations.status" })
    await expect(page.getByTestId("password-status")).not.toHaveText(/確認しています|^$/)
    await expect(page.getByTestId("password-status")).not.toContainText("変更されていませんでした")
    // もう一度照会すると、変更されていたことがわかる
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
  })

  test("a change that failed re-authentication does not make a rebuilt screen wait for a status query", async ({ page }) => {
    await openProfile(page)
    await fill(page, "wrong-password", "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByText("現在のパスワードが正しくありません")).toBeVisible()
    await page.getByTestId("password-cancel").click()
    await page.getByRole("alertdialog").getByRole("button", { name: "変更を破棄" }).click()
    await switchWorkspaceElsewhere(page)
    await expect(page.getByTestId("password-open")).toBeVisible()
    await expect(page.getByTestId("password-verify-row")).toHaveCount(0)
  })

  test("a status query answered after the screen is rebuilt does not hide the result from the rebuilt screen", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    // サーバーは変更を適用し、応答が届かない
    await control(page).failNext("auth.change-password", "network-after")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-unknown")).toBeVisible()
    // 照会の応答を保留したまま、画面を作り直す
    await control(page).hold("operations.status", "before-respond")
    await page.getByTestId("password-verify").click()
    await expect.poll(() => control(page).held("operations.status")).toBe(1)
    await switchWorkspaceElsewhere(page)
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "operations.status" })
    // 作り直した画面は、サーバーに照会して、変更されていたことを示す
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
    expect(await control(page).requests("operations.status")).toBe(2)
  })

  test("switching the workspace elsewhere returns only after the rebuilt screen has loaded the sections above the password row", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await control(page).failNext("auth.change-password", "network-after")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-unknown")).toBeVisible()
    // 作り直した画面のプロフィールと表示の設定の応答を保留する（保留の間、2 つのまとまりは取得中の表示のまま）
    await control(page).hold("settings.profile.get")
    await control(page).hold("settings.preferences.get")
    // 取得が終わるまで、切り替えの手順は戻らない。保留を解くまで終わらない取得を待ち、期限で失敗する
    // （取得を待たずに戻ると、照会のボタンを、取得の完了で動く前の位置で押すことになる）
    await expect(switchWorkspaceElsewhere(page, { timeout: 1000 })).rejects.toThrow(/profile-name/)
    await expect(page.getByTestId("settings-loading")).toHaveCount(2)
    await expect(page.getByTestId("password-verify-row")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "settings.profile.get" })
    await control(page).release({ kind: "settings.preferences.get" })
    await profileLoaded(page)
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
  })

  test("an old 'not found' answer does not mark a resent change as not found", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await control(page).failNext("auth.change-password", "network-before")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-unknown")).toBeVisible()
    // 照会 Q1 の応答を保留し、画面を作り直して、作り直した画面で照会する（届いていない）
    await control(page).hold("operations.status", "before-respond")
    await page.getByTestId("password-verify").click()
    await expect.poll(() => control(page).held("operations.status")).toBe(1)
    await switchWorkspaceElsewhere(page)
    await page.evaluate(() => window.__fdReference!.control.unhold("operations.status"))
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードは変更されていませんでした。もう一度変更できます。")
    // 同じ内容で送り直す。サーバーは適用し、応答が届かない
    await control(page).failNext("auth.change-password", "network-after")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-unknown")).toBeVisible()
    await page.keyboard.press("Escape")
    // 古い Q1 の応答（届いていない）が届いても、送り直した変更の記録は変わらない
    await control(page).release({ kind: "operations.status" })
    await switchWorkspaceElsewhere(page, { workspace: HQ })
    await expect(page.getByTestId("password-open")).toHaveCount(0)
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
  })

  test("closing with input asks before discarding; the passwords are cleared", async ({ page }) => {
    await openProfile(page)
    await fill(page, "abc", "def")
    await page.getByTestId("password-cancel").click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("password-dialog")).toBeHidden()
    await page.getByTestId("password-open").click()
    await expect(page.getByTestId("password-current")).toHaveValue("")
    await expect(page.getByTestId("password-new")).toHaveValue("")
  })
})
