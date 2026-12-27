import { expect, test, type Page } from "@playwright/test"

import { clickAccepted, revealOption } from "./helpers"
import { collectPageErrors } from "./page-errors"
import { control, HQ, KYUSHU, openNotifications } from "./pages-settings-helpers"

// Notification Settings（#/pages-notification-settings）の検品。
// 種類 × チャネルの即時保存（連続した変更、部分的な結果、外部の変更、結果の不明）、固定（必須の通知、組織のポリシー）と
// 個人の設定と標準の区別、通知センターへの反映、まとめと控える時間（明示的な保存）、組織の A → B → A を確かめる。

collectPageErrors(test)

const cell = (page: Page, key: string, workspaceId = HQ) =>
  page.evaluate(
    async ([k, ws]) => {
      const n = await window.__fdReference!.api.settings.getNotifications({ userId: "usr_sato", workspaceId: ws })
      return n.channels.find((c) => c.key === k)!
    },
    [key, workspaceId] as const
  )
const sw = (page: Page, key: string) => page.getByTestId(`notification-matrix-switch-${key}`)

test.describe("notifications: types and channels", { tag: "@webkit" }, () => {
  test("a switch saves the personal value immediately and shows where the value comes from", async ({ page }) => {
    await openNotifications(page)
    // 個人の設定であることは、ナビゲーションのグループで示す。対象の文は、組織ごとに分かれること（どの組織の通知か）だけ
    await expect(page.getByTestId("settings-scope")).toHaveText("本社営業部での通知に適用されます。")
    // 佐藤 花子は、業務のプッシュ通知をオンにしている（標準はオフ）。値は Switch で示し、「あなたが選んだ設定です」の文を置かない（v0.1.2 から）
    await expect(sw(page, "business.push")).toBeChecked()
    await expect(page.getByTestId("notification-matrix-type-business")).not.toContainText("あなたが選んだ設定です")
    await sw(page, "system.email").click()
    await expect(page.getByTestId("notification-live")).toHaveText("システム：メールの設定を保存しました")
    const saved = await cell(page, "system.email")
    expect(saved.user).toBe(true)
    expect(saved.effective).toBe(true)
    await expect(sw(page, "system.email")).toBeChecked()
    await expect(page.getByTestId("notification-matrix-type-system")).not.toContainText("あなたが選んだ設定です")
  })

  test("mandatory and organization-enforced items cannot be changed; the personal value is kept", async ({ page }) => {
    await openNotifications(page)
    await expect(sw(page, "security.in-app")).toHaveAttribute("data-readonly", "")
    await expect(sw(page, "security.in-app")).toHaveAccessibleDescription(/無効にできません/)
    await expect(sw(page, "security.email")).toHaveAttribute("data-readonly", "")
    await expect(sw(page, "security.email")).toHaveAccessibleDescription(/組織のポリシー/)
    await sw(page, "security.email").click({ force: true })
    expect(await control(page).requests("settings.notifications.set")).toBe(0)
    // 組織がポリシーを外すと、保持していた個人の値が使われる
    await page.evaluate(async () => {
      const b = window.__fdReference!
      await b.api.settings.setPolicy({ userId: "usr_sato", workspaceId: "ws_hq" }, { key: "enforceSecurityEmail", value: false }, { operationId: "op-policy-off" })
    })
    await expect(sw(page, "security.email")).not.toHaveAttribute("data-readonly", "")
  })

  test("the in-app setting is reflected in the notification center (no notification is created when it is off)", async ({ page }) => {
    await openNotifications(page)
    const push = () =>
      page.evaluate(() => window.__fdReference!.control.pushNotification({ workspaceId: "ws_hq", userId: "usr_sato", title: "新しい機能", type: "product" }))
    // 佐藤 花子は、製品のお知らせのアプリ内をオフにしている
    expect(await push()).toBeNull()
    await sw(page, "product.in-app").click()
    await expect(page.getByTestId("notification-live")).toHaveText("製品のお知らせ：アプリ内の設定を保存しました")
    expect(await push()).not.toBeNull()
  })

  test("consecutive changes of one item are serialized and end with the last choice on the server", async ({ page }) => {
    await openNotifications(page)
    await control(page).hold("settings.notifications.set")
    await sw(page, "job.push").click()
    await expect.poll(() => control(page).held("settings.notifications.set")).toBe(1)
    await sw(page, "job.push").click()
    await sw(page, "job.push").click()
    expect(await control(page).held("settings.notifications.set")).toBe(1)
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "settings.notifications.set" })
    await expect(page.getByTestId("notification-live")).toHaveText("処理の完了：プッシュ通知の設定を保存しました")
    await expect(sw(page, "job.push")).toBeChecked()
    expect((await cell(page, "job.push")).effective).toBe(true)
  })

  test("a change made elsewhere is a conflict; verify shows the server value", async ({ page }) => {
    await openNotifications(page)
    await page.evaluate(async () => {
      await window.__fdReference!.api.settings.setNotificationChannel({ userId: "usr_sato", workspaceId: "ws_hq" }, { key: "job.email", value: false, ifMatch: 0 }, { operationId: "op-other-tab" })
    })
    // 画面は前の値（オン）を示している。オフにする要求は、古い版で送られ、競合になる
    await sw(page, "job.email").click()
    await expect(page.getByTestId("notification-matrix-status-job.email")).toHaveAttribute("data-state", "conflict")
    await clickAccepted(page.getByTestId("notification-matrix-status-job.email-verify"))
    await expect(sw(page, "job.email")).not.toBeChecked()
    await expect(page.getByTestId("notification-matrix-status-job.email")).toHaveCount(0)
  })

  test("a value changed elsewhere is shown after the next refetch", async ({ page }) => {
    await openNotifications(page)
    await page.evaluate(async () => {
      const api = window.__fdReference!.api.settings
      const scope = { userId: "usr_sato", workspaceId: "ws_hq" }
      await api.setNotificationChannel(scope, { key: "system.push", value: true, ifMatch: 0 }, { operationId: "op-other-tab-1" })
      // 組織の設定の変更は、業務データの変更の知らせを出す（画面が取得し直す）
      await api.setPolicy(scope, { key: "defaultLanguage", value: "en" }, { operationId: "op-other-tab-2" })
    })
    await expect(sw(page, "system.push")).toBeChecked()
  })

  test("returning to the standard is a single request for the changed items; a partial result is shown per item", async ({ page }) => {
    await openNotifications(page)
    await expect(page.getByTestId("notification-reset-plan")).toHaveText("あなたが選んだ 2 件を標準に戻します。")
    await control(page).setKeyOutcome("product.in-app", "failed")
    await page.getByTestId("notification-reset-button").click()
    await expect(page.getByTestId("notification-reset-status")).toHaveText("一部の項目を標準に戻せませんでした。各項目の状態を確かめてください。")
    expect(await control(page).requests("settings.notifications.set-many")).toBe(1)
    // 成功した項目は標準に戻り、失敗した項目は元の値に戻る
    expect((await cell(page, "business.push")).user).toBeUndefined()
    await expect(sw(page, "business.push")).not.toBeChecked()
    expect((await cell(page, "product.in-app")).user).toBe(false)
    await expect(sw(page, "product.in-app")).not.toBeChecked()
    await expect(page.getByTestId("notification-matrix-status-product.in-app")).toHaveAttribute("data-state", "failed")
    await expect(page.getByTestId("notification-reset-plan")).toHaveText("あなたが選んだ 1 件を標準に戻します。")
  })

  test("after returning everything to the standard, the focus stays on the button", async ({ page }) => {
    await openNotifications(page)
    await page.getByTestId("notification-reset-button").focus()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("notification-reset-status")).toHaveText("標準に戻しました。")
    await expect(page.getByTestId("notification-reset-plan")).toHaveText("すべての項目が標準の設定です。")
    await expect(page.getByTestId("notification-reset-button")).toBeFocused()
  })

  test("an unknown result is not reverted; verify fetches the server value", async ({ page }) => {
    await openNotifications(page)
    await control(page).failNext("settings.notifications.set", "network-after")
    await sw(page, "system.push").click()
    await expect(page.getByTestId("notification-matrix-status-system.push")).toHaveAttribute("data-state", "unknown")
    await expect(sw(page, "system.push")).toBeChecked()
    await clickAccepted(page.getByTestId("notification-matrix-status-system.push-verify"))
    await expect(page.getByTestId("notification-live")).toHaveText("システム：プッシュ通知の設定を保存しました")
    expect(await control(page).requests("settings.notifications.set")).toBe(1)
  })

  test("A → B → A: a save that finishes after switching organizations is not shown in the returned organization", async ({ page }) => {
    await openNotifications(page)
    await control(page).hold("settings.notifications.set")
    await sw(page, "system.email").click()
    await expect.poll(() => control(page).held("settings.notifications.set")).toBe(1)
    // ほかの場所での組織の切り替え（検証用の操作）。A → B → A
    await page.getByTestId("reference-verify").locator("summary").click()
    await page.getByTestId("reference-verify-workspace").selectOption(KYUSHU)
    await expect(page.getByTestId("settings-scope")).toContainText("九州支店")
    await page.getByTestId("reference-verify-workspace").selectOption(HQ)
    await expect(page.getByTestId("settings-scope")).toContainText("本社営業部")
    // 保存はサーバーで処理済み（応答だけを保留している）。戻った A は、取得し直したサーバーの値を示す
    await expect(sw(page, "system.email")).toBeChecked()
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "settings.notifications.set" })
    // 戻った A には、最初の A の保存の結果を示さない（取得し直した値だけを示す）
    await expect(page.getByTestId("notification-live")).toHaveText("")
    await expect(page.getByTestId("notification-matrix-status-system.email")).toHaveCount(0)
    expect((await cell(page, "system.email")).user).toBe(true)
    // 別の組織（B）の設定は変わらない
    expect((await cell(page, "system.email", KYUSHU)).user).toBeUndefined()
  })
})

test.describe("notifications: digest and quiet hours", { tag: "@webkit" }, () => {
  test("quiet hours show the time zone and the next-day boundary; the times are kept when turned off", async ({ page }) => {
    await openNotifications(page)
    // 使っていないことはチェックボックスの状態で示し、説明の文を置かない。保存した時刻は、時刻の選択に表示したまま残る
    await expect(page.getByTestId("schedule-quiet")).not.toBeChecked()
    await expect(page.getByTestId("schedule-quiet-summary")).toHaveCount(0)
    await expect(page.getByTestId("schedule-quiet")).not.toHaveAttribute("aria-describedby")
    await expect(page.getByTestId("schedule-quiet-start")).toContainText("22:00")
    await expect(page.getByText("時刻は保存したまま残ります。")).toHaveCount(0)
    await page.getByTestId("schedule-quiet").click()
    // タイムゾーンは節の説明で 1 回だけ示し、控える時間の文で繰り返さない
    await expect(page.locator("[data-setting-section=schedule]")).toContainText("時刻の判定には、組織のタイムゾーンを使います：日本（東京）")
    await expect(page.getByTestId("schedule-quiet-summary")).toHaveText("22:00〜翌日の 07:00 は、メールとプッシュ通知を送りません。アプリ内の通知と、セキュリティの通知は、この時間も届きます。")
    await expect(page.getByTestId("schedule-quiet")).toHaveAccessibleDescription(/22:00〜翌日の 07:00 は、メールとプッシュ通知を送りません。/)
    await expect(page.getByTestId("schedule-quiet-start")).toHaveAccessibleDescription(/22:00〜翌日の 07:00/)
    await page.getByTestId("schedule-digest").click()
    await page.getByTestId("schedule-save").click()
    await expect(page.getByTestId("schedule-status")).toHaveAttribute("data-state", "saved")
    const saved = await page.evaluate(async () => window.__fdReference!.api.settings.getNotifications({ userId: "usr_sato", workspaceId: "ws_hq" }))
    expect(saved.digest).toBe("daily")
    expect(saved.quietHours).toEqual({ enabled: true, start: "22:00", end: "07:00" })
    // 親をオフにしても、時刻は残る
    await page.getByTestId("schedule-quiet").click()
    await page.getByTestId("schedule-save").click()
    await expect(page.getByTestId("schedule-status")).toHaveAttribute("data-state", "saved")
    const off = await page.evaluate(async () => window.__fdReference!.api.settings.getNotifications({ userId: "usr_sato", workspaceId: "ws_hq" }))
    expect(off.quietHours).toEqual({ enabled: false, start: "22:00", end: "07:00" })
  })

  test("the same start and end time is not sent", async ({ page }) => {
    await openNotifications(page)
    await page.getByTestId("schedule-quiet").click()
    await page.getByTestId("schedule-quiet-end").click()
    // 時刻の一覧は枠の中で scroll する。押す候補を、文書を動かさずに枠の中に表示する（helpers.ts の revealOption）
    const tenPm = page.getByRole("option", { name: "22:00", exact: true })
    await revealOption(tenPm)
    await tenPm.click({ scroll: "none" })
    await expect(page.getByTestId("schedule-same-time")).toBeVisible()
    await page.getByTestId("schedule-save").click()
    await expect(page.getByTestId("schedule-blocked")).toHaveText("開始と終了を別の時刻にしてください。")
    await expect(page.getByTestId("schedule-same-time")).toHaveAttribute("role", "alert")
    await expect(page.getByTestId("schedule-quiet-end")).toHaveAttribute("aria-invalid", "true")
    expect(await control(page).requests("settings.notifications.schedule")).toBe(0)
    // 移動の確認の「保存して移動」でも送らない
    await page.evaluate(() => (location.hash = "#/pages-notification-settings?route=settings.profile"))
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("button", { name: "保存して移動" })).toHaveCount(0)
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    expect(await control(page).requests("settings.notifications.schedule")).toBe(0)
  })

  test("device permission is explained separately from the setting, and no note says that delivery is simulated", async ({ page }) => {
    await openNotifications(page)
    // 許可がないことと、端末の許可を変える場所（回復の方法）だけを示す。設定がオンのまま保存されていることと、どの通知が届かないかは、
    // 許可がないこととスイッチで分かるため書かない
    await expect(page.getByTestId("notification-device-permission")).toHaveText("この端末では、プッシュ通知が許可されていません。端末の許可は、ブラウザや OS の設定で変えます。")
    // 模擬の処理であることの注記は置かない（v0.1.2 から）。この画面は受け取り方を保存するだけで、メールを送る操作ではない。
    // 模擬であることは、枠の「検証用の操作（模擬のデータ。製品の画面ではありません）」と、メールを送る操作の画面が示す
    await expect(page.getByTestId("notification-delivery-note")).toHaveCount(0)
    await expect(page.locator("[data-setting-section=channels]")).not.toContainText("送信しません")
    await expect(page.getByText("検証用の操作（模擬のデータ。製品の画面ではありません）")).toBeVisible()
    // 保存の方式（この節は即時保存、次の節は明示的な保存）は示す。標準に従う項目と選んだ項目の違いは、行の表示と「標準に戻す」の件数で示す
    await expect(page.locator("[data-setting-section=channels]").locator("[data-slot=section-description]").first()).toHaveText("変更はすぐに保存されます。")
    await expect(page.locator("[data-setting-section=channels]")).not.toContainText("変えていない項目は、組織の標準")
    // 既読の扱いは、この画面の判断（通知を受け取るか）を変えないため示さない
    await expect(page.locator("[data-setting-section=channels]")).not.toContainText("既読")
  })

  test("the digest has no note; the time zone is stated once for the section", async ({ page }) => {
    await openNotifications(page)
    const schedule = page.locator("[data-setting-section=schedule]")
    await expect(schedule).toContainText("時刻の判定には、組織のタイムゾーンを使います：日本（東京）")
    // まとめる対象（メール）は設定の名前で示す。セキュリティの通知をまとめないことの補足は置かない
    // （誤読しても、まとめる設定を使わないだけで、安全でない操作にはならない）
    await expect(page.getByTestId("schedule-digest-note")).toHaveCount(0)
    await expect(page.getByTestId("schedule-digest")).not.toHaveAttribute("aria-describedby")
    await expect(schedule).not.toContainText("0:00 から 24:00")
    await expect(schedule).not.toContainText("まとめるのはメールの通知だけです")
  })
})

// 英語の表示（サイトの Docs は ?locale=en で開く）。固定の理由は、固定の出所（製品の必須か、組織のポリシーか）と一致させる
test.describe("notifications in English", { tag: "@webkit" }, () => {
  test("fixed items state who requires them: the product for account protection, or the organization policy", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/pages-notification-settings")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("notification-matrix-switch-business.email")).toBeVisible()
    const productReason = "In-app security notifications cannot be turned off to protect your account"
    await expect(page.getByTestId("notification-matrix-lock-security.in-app")).toHaveText(`In app: ${productReason}`)
    await expect(page.getByTestId("notification-matrix-lock-security.email")).toHaveText("Email: Organization policy requires security notifications by email")
    const inApp = sw(page, "security.in-app")
    await expect(inApp).toHaveAccessibleName("Security: In app")
    await expect(inApp).toHaveAccessibleDescription(`In app: ${productReason}`)
    await expect(sw(page, "security.email")).toHaveAccessibleDescription(/Organization policy/)
    await expect(page.getByTestId("settings-scope")).toHaveText("Applies to notifications in 本社営業部.")
    await expect(page.locator("[data-setting-section=channels]").locator("[data-slot=section-description]").first()).toHaveText("Changes are saved immediately.")
    await expect(page.getByTestId("schedule-digest-note")).toHaveCount(0)
    await expect(page.locator("[data-setting-section=channels]")).not.toContainText("read")
    // 組織がポリシーを外すと、組織のポリシーの理由はなくなる。製品の必須の理由は残る
    await page.evaluate(async () => {
      await window.__fdReference!.api.settings.setPolicy({ userId: "usr_sato", workspaceId: "ws_hq" }, { key: "enforceSecurityEmail", value: false }, { operationId: "op-policy-off-en" })
    })
    await expect(page.getByTestId("notification-matrix-lock-security.email")).toHaveCount(0)
    await expect(page.getByTestId("notification-matrix-lock-security.in-app")).toHaveText(`In app: ${productReason}`)
  })

  test("the quiet hours summary is one sentence with the times; no capital letter follows a comma", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/pages-notification-settings")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("schedule-quiet")).not.toBeChecked()
    await page.getByTestId("schedule-quiet").click()
    // v0.1.1 は "From 22:00 to the next day at 07:00, Email and push notifications are paused. …"（カンマの後が大文字。F2）
    const summary = "Email and push notifications are paused from 22:00 to 07:00 the next day. In-app and security notifications still arrive during this time."
    await expect(page.getByTestId("schedule-quiet-summary")).toHaveText(summary)
    await expect(page.getByTestId("schedule-quiet-summary")).not.toContainText(/, [A-Z]/)
    await expect(page.getByTestId("schedule-quiet")).toHaveAccessibleDescription(summary)
  })
})
