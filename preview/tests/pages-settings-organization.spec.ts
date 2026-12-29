import { expect, test, type Page } from "@playwright/test"

import type {} from "../src/ssr/focus-places-harness"
import { clickAccepted, revealOption } from "./helpers"
import { collectPageErrors } from "./page-errors"
import { control, HQ, openOrganization, openSettings } from "./pages-settings-helpers"

// Organization Settings（#/pages-organization-settings）の検品。
// 閲覧と変更の権限の分離、組織の情報（明示的な保存）、組織の標準とポリシー（即時保存）、ポリシーによる固定と継承、
// 権限の変更の間の保存を確かめる。

collectPageErrors(test)

const org = (page: Page) =>
  page.evaluate((ws) => {
    const data = window.__fdReference!.control.data()
    return { workspace: data.workspaces.find((w) => w.id === ws)!, policies: data.policies[ws], defaults: data.notificationDefaults[ws] ?? {} }
  }, HQ)

async function selectOption(page: Page, testId: string, option: string) {
  await page.getByTestId(testId).click()
  // 時刻の一覧は枠の中で scroll する。押す候補を、文書を動かさずに枠の中に表示する（helpers.ts の revealOption）
  const choice = page.getByRole("option", { name: option, exact: true })
  await revealOption(choice)
  await choice.click({ scroll: "none" })
}

test.describe("organization: viewing and editing", { tag: "@webkit" }, () => {
  test("an owner edits the basic information; the analytics context follows the saved values", async ({ page }) => {
    await openOrganization(page)
    // どの組織の設定かは、ナビゲーションのグループ（「組織の設定（本社営業部）」）で示し、対象の文を置かない
    await expect(page.getByText("組織の設定（本社営業部）")).toHaveCount(1)
    await expect(page.getByTestId("settings-scope")).toHaveCount(0)
    await page.getByTestId("org-name-input").fill("本社営業部（東日本）")
    await selectOption(page, "org-fiscal-year", "1月")
    await selectOption(page, "org-week-start", "日曜日")
    await page.getByTestId("basics-save").click()
    await expect(page.getByTestId("basics-status")).toHaveAttribute("data-state", "saved")
    const saved = await org(page)
    expect(saved.workspace.name).toBe("本社営業部（東日本）")
    expect(saved.workspace.fiscalYearStartMonth).toBe(1)
    expect(saved.workspace.weekStartsOn).toBe(0)
    // 集計の文脈（ダッシュボードと分析の期間の区切り）が、保存した値になる
    const context = await page.evaluate(() => window.__fdReference!.api.analytics.context({ userId: "usr_sato", workspaceId: "ws_hq" }))
    expect(context.fiscalYearStartMonth).toBe(1)
    expect(context.weekStartsOn).toBe(0)
    // カテゴリの一覧の組織の名前も、保存した名前になる
    await expect(page.getByText("組織の設定（本社営業部（東日本））")).toHaveCount(1)
  })

  test("invalid business hours are not sent", async ({ page }) => {
    await openOrganization(page)
    await selectOption(page, "org-hours-start", "19:00")
    await expect(page.getByTestId("org-hours-error")).toBeVisible()
    await page.getByTestId("basics-save").click()
    await expect(page.getByTestId("basics-blocked")).toHaveText("業務時間は、開始を終了より前の時刻にしてください。")
    expect(await control(page).requests("settings.organization.update")).toBe(0)
  })

  test("a member sees the values as text, without controls or the security policies", async ({ page, isMobile }) => {
    await openOrganization(page)
    await control(page).signInAs("usr_takahashi")
    await expect(page.getByTestId("basics-readonly")).toBeVisible()
    await expect(page.getByTestId("basics-readonly-reason")).toHaveText("組織の設定を変更する権限がありません。変更が必要な場合は、管理者に依頼してください。")
    await expect(page.getByTestId("basics-save")).toHaveCount(0)
    await expect(page.getByTestId("standard-defaultLanguage-value")).toHaveText("日本語")
    await expect(page.locator("[data-setting-section=policies]")).toHaveCount(0)
    await expect(page.getByTestId("org-notification-matrix-value-job.email")).toContainText("送る")
    await expect(page.getByRole("switch")).toHaveCount(0)
    // 設定の検索に、機密の設定を含めない
    if (isMobile) await page.locator("[data-slot=settings-back-link]").click()
    await page.getByTestId("settings-search-open").click()
    await page.getByTestId("settings-search-input").fill("MFA")
    await expect(page.getByText("一致する設定がありません")).toBeVisible()
  })

  test("a viewer cannot open the organization settings; the category is not listed", async ({ page }) => {
    await openOrganization(page)
    await control(page).signInAs("usr_tanaka")
    await expect(page.getByTestId("organization-forbidden")).toBeVisible()
    await expect(page.locator('[data-setting-category="organization"]')).toHaveCount(0)
    // 組織の設定の値は、取得していない
    expect(await control(page).requests("settings.organization.get")).toBe(1)
  })

  test("losing the edit permission while editing switches to read-only and says the input was not saved", async ({ page }) => {
    await openOrganization(page)
    await control(page).signInAs("usr_suzuki")
    const targetScope = page.locator('[data-testid="reference-page"][data-route="settings.organization"][data-scope="usr_suzuki@ws_hq"]')
    const nameInput = targetScope.getByTestId("org-name-input")
    await expect(nameInput).toBeVisible()
    await nameInput.fill("本社営業部（入力中）")
    await expect(targetScope.getByTestId("basics-discard")).toBeEnabled()
    await control(page).setMemberRole(HQ, "usr_suzuki", "rol_hq_member")
    await expect(page.getByTestId("organization-lost")).toContainText("保存していない変更は反映されていません")
    await expect(page.getByTestId("organization-lost")).toHaveAttribute("role", "alert")
    await expect(page.getByTestId("organization-lost")).toBeFocused()
    await expect(page.getByTestId("basics-readonly-reason")).toHaveCount(0)
    await expect(page.getByTestId("basics-readonly")).toBeVisible()
    expect((await org(page)).workspace.name).toBe("本社営業部")
  })

  test("while the latest permission is being confirmed, protected values are hidden and the input is kept", async ({ page }) => {
    await openOrganization(page)
    await page.getByTestId("org-name-input").fill("本社営業部（入力中）")
    await control(page).hold("access.get")
    // ほかのメンバーの認可の変更（認可の版が進む）
    await control(page).setMemberRole(HQ, "usr_takahashi", "rol_hq_viewer")
    await expect(page.getByTestId("organization-pending")).toBeVisible()
    await expect(page.getByTestId("organization-content")).toBeHidden()
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "access.get" })
    await expect(page.getByTestId("organization-pending")).toHaveCount(0)
    await expect(page.getByTestId("org-name-input")).toHaveValue("本社営業部（入力中）")
  })

  test("a save rejected for permission reloads the permission", async ({ page }) => {
    await openOrganization(page)
    const before = await control(page).requests("access.get")
    await control(page).failNext("settings.organization.update", "forbidden")
    await page.getByTestId("org-name-input").fill("本社営業部（変更）")
    await page.getByTestId("basics-save").click()
    await expect(page.getByTestId("basics-status")).toHaveAttribute("data-state", "forbidden")
    await expect.poll(() => control(page).requests("access.get")).toBeGreaterThan(before)
    await expect(page.getByTestId("org-name-input")).toHaveValue("本社営業部（変更）")
  })
})

test.describe("organization: standards and policies", { tag: "@webkit" }, () => {
  test("strengthening a policy asks first; cancelling sends nothing; weakening does not ask", async ({ page }) => {
    await openOrganization(page)
    await page.getByTestId("policy-requireMfa").click()
    await expect(page.getByTestId("policy-confirm")).toBeVisible()
    await page.getByRole("button", { name: "キャンセル" }).click()
    expect(await control(page).requests("settings.policy.set")).toBe(0)
    await expect(page.getByTestId("policy-requireMfa")).not.toBeChecked()
    await page.getByTestId("policy-requireMfa").click()
    await page.getByTestId("policy-confirm-action").click()
    await expect(page.getByTestId("policy-requireMfa-status")).toHaveAttribute("data-state", "saved")
    expect((await org(page)).policies.values.requireMfa).toBe(true)
    // 緩める変更は確かめない（セキュリティのメールの必須は、最初はオン）
    await page.getByTestId("policy-enforceSecurityEmail").click()
    await expect(page.getByTestId("policy-confirm")).toHaveCount(0)
    await expect(page.getByTestId("policy-enforceSecurityEmail-status")).toHaveAttribute("data-state", "saved")
    expect((await org(page)).policies.values.enforceSecurityEmail).toBe(false)
  })

  test("the policy locks the security email standard; turning it off releases the lock and keeps the values", async ({ page }) => {
    await openOrganization(page)
    await expect(page.getByTestId("org-notification-matrix-lock-security.email")).toContainText("組織のポリシー")
    await expect(page.getByTestId("org-notification-matrix-switch-security.email")).toHaveAttribute("data-readonly", "")
    await page.getByTestId("policy-enforceSecurityEmail").click()
    await expect(page.getByTestId("policy-enforceSecurityEmail-status")).toHaveAttribute("data-state", "saved")
    await expect(page.getByTestId("org-notification-matrix-lock-security.email")).toHaveCount(0)
    // 必須の通知（製品）は、ポリシーにかかわらず固定のまま
    await expect(page.getByTestId("org-notification-matrix-lock-security.in-app")).toContainText("無効にできません")
  })

  test("each description is stated once: the save method and what changing the basics affects; labels are not explained", async ({ page }) => {
    await openOrganization(page)
    const standards = page.locator("[data-setting-section=standards]")
    // いつ使うか（個人の設定で選んでいない場合）は「標準」の名前で分かるため書かない。保存の方法だけを示す。
    // 通知の標準には説明の文を置かない（製品の標準から変えた項目は、行の注記で示す）
    await expect(standards.locator('[data-slot="section-description"]')).toHaveText("変更はすぐに保存されます。")
    await expect(standards).not.toContainText("メンバーが個人の設定で選んでいない場合に使います")
    await expect(page.locator("[data-setting-id=notification-defaults]")).not.toContainText("組織が決めていない項目は、製品の標準に従います。")
    await expect(standards).not.toContainText("メンバーが個人で変えていない通知に使います")
    // 変更の影響（集計の期間）は、対象の項目とともに節で 1 回だけ示す。項目ごとの用途の説明（タイムゾーン、業務時間）は置かない
    const basics = page.locator("[data-setting-section=basics]")
    await expect(basics).toContainText("タイムゾーン、週の始まり、会計年度を変更すると、ダッシュボードと分析の集計の期間が変わります。")
    await expect(basics).not.toContainText("通知を控える時間の判定にも使います。")
    await expect(basics).not.toContainText("業務の進み具合")
    await expect(basics).not.toContainText("区切り")
    // セキュリティのポリシーの項目には説明を添えない（全員に適用されることは節の説明で、有効にした結果は有効にするときの確認で示す）
    const policy = page.locator("[data-setting-section=policies]")
    // 全員に適用されることは、組織の設定であることと「個人の設定で変えられません」で分かるため書かない
    await expect(policy).toContainText("メンバーは個人の設定で変えられません。変更はすぐに保存されます。")
    await expect(policy).not.toContainText("すべてのメンバーに適用され")
    await expect(policy).not.toContainText("ログインのときに確認コードを入力します")
    await expect(policy).not.toContainText("個人の設定で止められなくなります")
  })
})

// 英語の表示（サイトの Docs は ?locale=en で開く）。固定の理由は、固定の出所（製品の必須か、組織のポリシーか）と一致させる
test.describe("organization in English", { tag: "@webkit" }, () => {
  test("fixed notification defaults state their source; the impact of changing the basics is kept", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/pages-organization-settings")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("org-name-input")).toHaveValue("本社営業部")
    await expect(page.getByTestId("org-notification-matrix-lock-security.in-app")).toHaveText("In app: In-app security notifications cannot be turned off to protect your account")
    await expect(page.getByTestId("org-notification-matrix-lock-security.email")).toHaveText("Email: Organization policy requires security notifications by email")
    await expect(page.locator("[data-setting-id=notification-defaults]")).not.toContainText("Items the organization has not set follow the product defaults.")
    await expect(page.locator("[data-setting-section=basics]")).toContainText("Changing the time zone, week start, or fiscal year changes dashboard and analytics reporting periods.")
    await expect(page.locator("[data-setting-section=basics]")).not.toContainText("Also used for quiet hours.")
  })

  test("a member sees the business hours with an en dash (not 〜)", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/pages-organization-settings")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await control(page).signInAs("usr_takahashi")
    const hours = page.getByTestId("basics-readonly").locator("[data-setting-id=org-business-hours]")
    await expect(hours).toContainText(/\d{1,2}:\d{2}–\d{1,2}:\d{2}/)
    await expect(page.getByTestId("basics-readonly")).not.toContainText("〜")
  })

  test("changing an organization standard is saved per item and is inherited by members who did not choose", async ({ page, isMobile }) => {
    await openOrganization(page)
    await page.getByTestId("org-notification-matrix-switch-system.email").click()
    await expect(page.getByTestId("notification-defaults-live")).toHaveText("システム：メールの標準を保存しました")
    expect((await org(page)).defaults["system.email"]).toBe(true)
    await expect(page.getByTestId("org-notification-matrix-type-system")).toContainText("製品の標準から変えた項目：メール")
    // 個人の通知の設定は、組織の標準に従う（佐藤 花子は system.email を変えていない）
    if (isMobile) await page.locator("[data-slot=settings-back-link]").click()
    await page.locator('[data-setting-category="notifications"]').click()
    await expect(page.getByTestId("notification-matrix-switch-system.email")).toBeChecked()
    const effective = await page.evaluate(async () => {
      const n = await window.__fdReference!.api.settings.getNotifications({ userId: "usr_sato", workspaceId: "ws_hq" })
      return n.channels.find((c) => c.key === "system.email")!
    })
    expect(effective.user).toBeUndefined()
    expect(effective.organizationDefault).toBe(true)
    expect(effective.effective).toBe(true)
  })

  test("the standard language is saved immediately; a failure returns to the server value", async ({ page }) => {
    await openOrganization(page)
    await control(page).setKeyOutcome("defaultLanguage", "failed")
    await selectOption(page, "standard-defaultLanguage", "English")
    await expect(page.getByTestId("standard-defaultLanguage-status")).toHaveAttribute("data-state", "failed")
    await expect(page.getByTestId("standard-defaultLanguage")).toContainText("日本語")
    await selectOption(page, "standard-defaultLanguage", "English")
    await expect(page.getByTestId("standard-defaultLanguage-status")).toHaveAttribute("data-state", "saved")
    expect((await org(page)).policies.values.defaultLanguage).toBe("en")
  })

  test("an open policy confirmation closes while the latest permission is re-verified; nothing is sent", async ({ page }) => {
    await openSettings(page, "pages-organization-settings")
    await page.getByTestId("policy-requireMfa").click()
    await expect(page.getByTestId("policy-confirm")).toBeVisible()
    await control(page).hold("access.get")
    await control(page).setMemberRole(HQ, "usr_takahashi", "rol_hq_viewer")
    await expect(page.getByTestId("organization-content")).toBeHidden()
    await expect(page.getByTestId("policy-confirm")).toHaveCount(0)
    // フォーカスは、隠した Switch ではなく、確認中の文へ移る。確認の後に、その Switch へ戻る
    await expect(page.getByTestId("organization-pending")).toBeFocused()
    expect(await control(page).requests("settings.policy.set")).toBe(0)
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "access.get" })
    await expect(page.getByTestId("policy-requireMfa")).toBeFocused()
    await expect(page.getByTestId("policy-requireMfa")).not.toBeChecked()
    expect(await control(page).requests("settings.policy.set")).toBe(0)
  })

  test("a change made elsewhere in the same scope updates an idle switch without reloading the page", async ({ page }) => {
    await openOrganization(page)
    await page.getByTestId("org-name-input").fill("本社営業部（入力中）")
    // 同じ利用者のほかのタブでの変更（同じスコープ。データの変更の知らせで取得し直す）
    await page.evaluate(async () => {
      await window.__fdReference!.api.settings.setPolicy({ userId: "usr_sato", workspaceId: "ws_hq" }, { key: "enforceSecurityEmail", value: false }, { operationId: "op-other-tab" })
    })
    await expect(page.getByTestId("policy-enforceSecurityEmail")).not.toBeChecked()
    await expect(page.getByTestId("org-notification-matrix-lock-security.email")).toHaveCount(0)
    await page.evaluate(async () => {
      await window.__fdReference!.api.settings.setPolicy({ userId: "usr_sato", workspaceId: "ws_hq" }, { key: "defaultLanguage", value: "en" }, { operationId: "op-other-tab-2" })
    })
    await expect(page.getByTestId("standard-defaultLanguage")).toContainText("English")
    // 入力中のフォームは残る
    await expect(page.getByTestId("org-name-input")).toHaveValue("本社営業部（入力中）")
  })

  test("the focus returns to the field after the permission is re-verified", async ({ page }) => {
    await openOrganization(page)
    await page.getByTestId("org-name-input").fill("本社営業部（入力中）")
    await expect(page.getByTestId("org-name-input")).toBeFocused()
    await control(page).hold("access.get")
    await control(page).setMemberRole(HQ, "usr_takahashi", "rol_hq_viewer")
    await expect(page.getByTestId("organization-pending")).toBeFocused()
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "access.get" })
    await expect(page.getByTestId("org-name-input")).toBeFocused()
  })

  test("an open select list closes while the permission is re-verified", async ({ page }) => {
    await openOrganization(page)
    await page.getByTestId("standard-defaultLanguage").click()
    await expect(page.getByRole("option", { name: "English" })).toBeVisible()
    await control(page).hold("access.get")
    await control(page).setMemberRole(HQ, "usr_takahashi", "rol_hq_viewer")
    await expect(page.getByRole("option", { name: "English" })).toHaveCount(0)
    await expect(page.getByTestId("organization-pending")).toBeFocused()
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "access.get" })
    await expect(page.getByTestId("standard-defaultLanguage")).toBeFocused()
    expect(await control(page).requests("settings.policy.set")).toBe(0)
  })

  test("the focus returns to the same control when one setting has two controls", async ({ page }) => {
    await openOrganization(page)
    await page.getByTestId("org-hours-end").focus()
    await control(page).hold("access.get")
    await control(page).setMemberRole(HQ, "usr_takahashi", "rol_hq_viewer")
    await expect(page.getByTestId("organization-pending")).toBeFocused()
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "access.get" })
    await expect(page.getByTestId("org-hours-end")).toBeFocused()
  })

  test("an open list of the second control of a setting returns the focus to that control", async ({ page }) => {
    await openOrganization(page)
    await page.getByTestId("org-hours-end").click()
    await expect(page.getByRole("option", { name: "18:00", exact: true })).toBeVisible()
    await control(page).hold("access.get")
    await control(page).setMemberRole(HQ, "usr_takahashi", "rol_hq_viewer")
    await expect(page.getByTestId("organization-pending")).toBeFocused()
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "access.get" })
    await expect(page.getByTestId("org-hours-end")).toBeFocused()
  })

  test("a fetch started before a save does not overwrite the saved value", async ({ page }) => {
    await openOrganization(page)
    // 取得し直しを始める（ほかのタブの変更の知らせ）。応答だけを保留する（取得はサーバーで実行済み。保存の前の値）
    await control(page).hold("settings.organization.get")
    await page.evaluate(async () => {
      await window.__fdReference!.api.settings.setNotificationDefault({ userId: "usr_sato", workspaceId: "ws_hq" }, { key: "product.email", value: false, ifMatch: 0 }, { operationId: "op-other-tab" })
    })
    await expect.poll(() => control(page).held("settings.organization.get")).toBe(1)
    await page.getByTestId("policy-requireMfa").click()
    await page.getByTestId("policy-confirm-action").click()
    await expect(page.getByTestId("policy-requireMfa-status")).toHaveAttribute("data-state", "saved")
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "settings.organization.get" })
    // 古い取得（オフ）で、保存した値（オン）を上書きしない
    await expect(page.getByTestId("policy-requireMfa")).toBeChecked()
    expect((await org(page)).policies.values.requireMfa).toBe(true)
  })

  test("when the permission cannot be fetched, the reason and a retry are shown", async ({ page }) => {
    await openSettings(page, "pages-profile-settings")
    await expect(page.getByTestId("profile-name")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.failAlways("access.get", "network-before"))
    await page.evaluate(() => (location.hash = "#/pages-profile-settings?route=settings.organization"))
    await expect(page.getByTestId("organization-pending")).toContainText("権限を確認できませんでした")
    await expect(page.getByTestId("settings-loading")).toHaveCount(0)
    await page.evaluate(() => window.__fdReference!.control.failAlways("access.get", null))
    await page.getByTestId("organization-retry-access").click()
    await expect(page.getByTestId("org-name-input")).toHaveValue("本社営業部")
  })
})

// Item 43（独立レビュー R2）：ほかの場所の変更を取得し直して反映した（replace）後も、状態の場所を残す。以前は状態を消したため、
// 393px の幅では名前の折り返しが戻り、行の高さが 19.2〜38.5px 縮んだ（取得の応答の後に、下の行が動いた）
test.describe("organization: a refetch after a change elsewhere keeps the status in place (item 43)", { tag: "@webkit" }, () => {
  const COPY = {
    ja: { short: "最新を表示", full: "保存されている最新の設定を表示しています。" },
    en: { short: "Reloaded", full: "The latest saved setting is shown." },
  } as const
  const frames = (page: Page, count: number) =>
    page.evaluate((n) => new Promise<void>((resolve) => {
      let i = 0
      const step = () => (++i >= n ? resolve() : requestAnimationFrame(step))
      requestAnimationFrame(step)
    }), count)
  for (const locale of ["ja", "en"] as const) {
    test(`${locale}: the row height, the name and the switch do not change when a saved status is replaced by a refetched value`, async ({ page, isMobile }) => {
      const widths = isMobile ? [null] : [null, 393]
      for (const width of widths) {
        if (width) await page.setViewportSize({ width, height: 900 })
        await page.goto("about:blank")
        await page.goto(locale === "en" ? "/?locale=en#/pages-organization-settings" : "/#/pages-organization-settings")
        await page.waitForFunction(() => window.__fdReference !== undefined)
        const sw = page.getByTestId("policy-enforceSecurityEmail")
        const status = page.getByTestId("policy-enforceSecurityEmail-status")
        await expect(sw).toBeChecked()
        await sw.scrollIntoViewIfNeeded()
        const at = `${page.viewportSize()!.width}px`
        // この行はポリシーの節の最後の行で、ページの最後に近い。行が縮むと、ページの最後までスクロールしている場合は上の内容が動く
        // （独立レビュー M2）。そのため、画面の座標ではなく、行と名前の高さ、行の中の Switch の位置、前の行（多要素認証）からの
        // 位置で比べる。画面の座標は、上の通知の節のポリシーの文（ポリシーがオンの時に出る）でも変わる（WebKit。状態とは別）
        const geometry = () =>
          page.evaluate(() => {
            const rowEl = document.querySelector("[data-setting-id=enforceSecurityEmail]")!
            const row = rowEl.getBoundingClientRect()
            const previous = document.querySelector("[data-setting-id=requireMfa]")!.getBoundingClientRect()
            const label = rowEl.querySelector("[data-slot=setting-row-label]")!.getBoundingClientRect()
            const control = rowEl.querySelector("[data-testid=policy-enforceSecurityEmail]")!.getBoundingClientRect()
            return { rowH: row.height, labelH: label.height, controlInRow: control.y - row.y, fromPrevious: row.y - previous.y }
          })
        // 利用者の変更（ポリシーを弱める。確認なし）。最初に状態が現れる（ここで名前が折り返すことはある）
        await sw.click()
        await expect(status).toHaveAttribute("data-state", "saved")
        await frames(page, 2)
        const saved = await geometry()
        // ほかの場所（同じ利用者のほかのタブ）で元に戻す。画面は取得し直して反映する
        await page.evaluate(async () => {
          await window.__fdReference!.api.settings.setPolicy({ userId: "usr_sato", workspaceId: "ws_hq" }, { key: "enforceSecurityEmail", value: true }, { operationId: "op-item43-replace" })
        })
        await expect(sw).toBeChecked()
        await frames(page, 2)
        expect(await geometry(), `the row changed after the refetch at ${at}`).toEqual(saved)
        await expect(status).toHaveAttribute("data-state", "replaced")
        await expect(status.locator("[data-slot=setting-save-status-short]")).toHaveText(COPY[locale].short)
        await expect(status.getByRole("status")).toHaveText(COPY[locale].full)
        // 次の変更では、通常の状態に戻る
        await clickAccepted(sw)
        await expect(status).toHaveAttribute("data-state", "saved")
      }
    })
  }
})

// Item 43（独立レビュー L1）：保存の直前の権限の確認で送らなかった変更の文は、利用者が見る時点（確認が終わった後）で正しい。
// 確認中は内容を隠す（inert）ため、利用者の操作でこの状態は起きにくい。最新の権限の取得し直し（access.reload）と、値の変更が
// 同じ task で起きた場合を、React の props から呼んで再現する（検品のための操作。製品の UI からは呼ばない）
test.describe("organization: a change not sent while permissions were being checked (item 43)", { tag: "@webkit" }, () => {
  const COPY = {
    ja: {
      short: "未送信",
      full: "最新の権限を確認していたため、この変更は送っていません。元の設定に戻しました。もう一度変更してください。",
      lost: "あなたのロールが変更されたため、組織の設定を変更できなくなりました。直前の変更と、保存していない変更は反映されていません。",
    },
    en: {
      short: "Not sent",
      full: "This change was not sent because your permissions were being checked. The previous setting was restored. Change it again.",
      lost: "Your role changed, so you can no longer edit organization settings. Your last change and any unsaved changes were not applied.",
    },
  } as const
  /** 標準の言語の Select の props（onValueChange、items、value）と、権限の access を React の fiber から探し、同じ task で reload と変更を行う */
  const reloadAndChange = (page: Page, options: { removeEdit: boolean }) =>
    page.getByTestId("standard-defaultLanguage").evaluate((el, { removeEdit }) => {
      type Fiber = { return: Fiber | null; memoizedProps: Record<string, unknown> | null }
      const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"))!
      let f = (el as unknown as Record<string, Fiber>)[key] as Fiber | null
      let onValueChange: ((v: string) => void) | null = null
      let next: string | null = null
      let access: { reload: () => void; latest: () => unknown } | null = null
      while (f) {
        const p = f.memoizedProps ?? {}
        if (!onValueChange && typeof p.onValueChange === "function" && Array.isArray(p.items)) {
          onValueChange = p.onValueChange as (v: string) => void
          next = (p.items as { value: string }[]).find((i) => i.value !== p.value)!.value
        }
        const a = p.access as { reload?: unknown; latest?: unknown } | undefined
        if (!access && a && typeof a.reload === "function" && typeof a.latest === "function") access = a as { reload: () => void; latest: () => unknown }
        f = f.return
      }
      if (!onValueChange || !access || next === null) throw new Error("the Select props or the access were not found")
      if (removeEdit) {
        const c = window.__fdReference!.control
        const d = c.data()
        const roleId = d.members.find((m) => m.userId === "usr_sato" && m.workspaceId === "ws_hq")!.roleId
        const role = d.roles.find((r) => r.id === roleId)!
        c.setRolePermissions(role.id, role.permissions.filter((p) => p !== "settings.org.edit"))
      }
      access.reload()
      onValueChange(next)
      return next
    }, options)

  for (const locale of ["ja", "en"] as const) {
    test(`${locale}: after the check, the status says the change was not sent and what to do; the full text opens from it`, async ({ page }) => {
      await page.goto("about:blank")
      await page.goto(locale === "en" ? "/?locale=en#/pages-organization-settings" : "/#/pages-organization-settings")
      await page.waitForFunction(() => window.__fdReference !== undefined)
      const trigger = page.getByTestId("standard-defaultLanguage")
      await expect(trigger).toBeVisible()
      const before = (await trigger.textContent())?.trim()
      await control(page).hold("access.get")
      await reloadAndChange(page, { removeEdit: false })
      // 確認中は内容を隠し、何も送らない
      await expect(page.getByTestId("organization-pending")).toBeVisible()
      await expect.poll(() => control(page).held("access.get")).toBeGreaterThan(0)
      await page.evaluate(() => window.__fdReference!.control.unhold())
      await control(page).release({ kind: "access.get" })
      await expect(page.getByTestId("organization-pending")).toHaveCount(0)
      expect(await control(page).requests("settings.policy.set")).toBe(0)
      // 確認の後：値は元のまま。短い文は送らなかったこと、全文は次にすること
      await expect(trigger).toHaveText(before!)
      const status = page.getByTestId("standard-defaultLanguage-status")
      await expect(status).toHaveAttribute("data-state", "failed")
      const detail = status.locator("[data-slot=setting-save-status-detail]")
      await expect(detail).toHaveText(COPY[locale].short)
      await expect(status.getByRole("status")).toHaveText(COPY[locale].full)
      await expect(trigger).toHaveAccessibleDescription(new RegExp(COPY[locale].full.replace(/[.]/g, "\\.")))
      await detail.click()
      await expect(page.locator("[data-slot=popover-content][data-open]")).toHaveText(COPY[locale].full)
    })

    test(`${locale}: when the check ends without the edit permission, the role-changed alert says the last change was not applied`, async ({ page }) => {
      await page.goto("about:blank")
      await page.goto(locale === "en" ? "/?locale=en#/pages-organization-settings" : "/#/pages-organization-settings")
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await expect(page.getByTestId("standard-defaultLanguage")).toBeVisible()
      await reloadAndChange(page, { removeEdit: true })
      // 内容は閲覧だけに変わり、項目の状態は見えない。権限の知らせが、直前の変更を反映していないことを伝える
      await expect(page.getByTestId("organization-lost")).toHaveText(COPY[locale].lost)
      await expect(page.getByTestId("standard-defaultLanguage")).toHaveCount(0)
      await expect(page.getByTestId("standard-defaultLanguage-value")).toBeVisible()
      expect(await control(page).requests("settings.policy.set")).toBe(0)
    })
  }
})

// 権限の確認の間に、フォーカスのあった操作がなくなる。参照の製品では作れないため、preview/src/ssr/focus-places-harness.tsx の props を変えて作る。
// 修正の前（v0.2.4 の候補 767427ac まで）は、同じ項目の Switch へ移り、続けて押したキーで、設定を保存した
test.describe("organization: the focused control is gone after the permission check", { tag: "@webkit" }, () => {
  async function openHarness(page: Page) {
    await page.route("**/ssr.html*", async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, body: (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/focus-places-harness.tsx") })
    })
    // 応答の時間は、seed（繰り返しの番号 + 1）から作る 0〜200ms の乱数
    await page.addInitScript((seed) => void (window.__focusPlacesSeed = seed), test.info().repeatEachIndex + 1)
    await page.goto("/ssr.html#organization")
    await expect(page.getByTestId("policy-strict")).toBeVisible()
  }
  type Next = Parameters<NonNullable<(typeof window)["__focusPlaces"]["organization"]>>[0]
  /** props を変え、描画と、その後の effect が終わるまで待つ */
  const set = (page: Page, next: Next) =>
    page.evaluate(async (next) => {
      window.__focusPlaces.organization!(next)
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r))
    }, next)
  const settings = [
    ["a policy", "strict", "policy-strict", "2 段階認証を必須にする"],
    ["a cell of the notification defaults", "business.email", "org-notification-matrix-switch-business.email", "業務"],
  ] as const
  /** 保存を断られた理由の全文を開くボタンに、フォーカスを置く。そのボタンは、取得した値の版が進むとなくなる */
  async function focusReason(page: Page, id: string, control: string) {
    await page.getByTestId(control).focus()
    await page.keyboard.press("Space")
    const reason = page.locator(`[data-setting-id="${id}"] [data-slot=setting-save-status-detail]`)
    await expect(reason).toBeVisible()
    await reason.focus()
    await expect(reason).toBeFocused()
    await set(page, { checking: true })
    await expect(page.getByTestId("organization-pending")).toBeFocused()
    return reason
  }
  const runs = (page: Page) => page.evaluate(() => window.__focusPlaces.runs.length)

  for (const [name, id, control, label] of settings) {
    test(`${name}: the focus goes to the name of the setting, and a key changes nothing`, async ({ page }) => {
      await openHarness(page)
      const reason = await focusReason(page, id, control)
      await set(page, { version: 2 })
      await set(page, { checking: false })
      await expect(page.getByTestId(control)).toBeVisible()
      await expect(reason).toHaveCount(0)
      const target = page.getByText(label, { exact: true })
      await expect(target).toBeFocused()
      const before = await runs(page)
      await page.keyboard.press("Space")
      await page.keyboard.press("Enter")
      await set(page, {})
      expect(await runs(page)).toBe(before)
      await expect(page.getByTestId(control)).toBeChecked()
    })

    test(`${name}: if the button still exists, the focus returns to it`, async ({ page }) => {
      await openHarness(page)
      const reason = await focusReason(page, id, control)
      await set(page, { checking: false })
      await expect(reason).toBeFocused()
    })

    test(`${name}: if the settings load again during the check, the focus goes to the heading of the page`, async ({ page }) => {
      await openHarness(page)
      await focusReason(page, id, control)
      await set(page, { loading: true })
      const heading = page.locator("[data-settings-heading]")
      await expect(heading).toBeFocused()
      await set(page, { loading: false, checking: false })
      await expect(page.getByTestId(control)).toBeVisible()
      await expect(heading).toBeFocused()
    })
  }

  test("a confirmation that the check closed: the focus returns to the switch that opened it, and nothing is saved", async ({ page }) => {
    await openHarness(page)
    const control = page.getByTestId("policy-session")
    await control.focus()
    await page.keyboard.press("Space")
    await expect(page.getByTestId("policy-confirm").getByRole("button", { name: "キャンセル" })).toBeFocused()
    await set(page, { checking: true })
    await expect(page.getByTestId("policy-confirm")).toHaveCount(0)
    await expect(page.getByTestId("organization-pending")).toBeFocused()
    await set(page, { checking: false })
    await expect(control).toBeFocused()
    await expect(control).not.toBeChecked()
    expect(await runs(page)).toBe(0)
  })
})
