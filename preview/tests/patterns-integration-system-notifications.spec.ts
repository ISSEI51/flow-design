import { expect, test, type Page } from "@playwright/test"

import { expectHeaderButtonsFixed, expectOfflineWordInHeader, HEADER_CASES, openedOverlay, recordHeaderButtons, replaceText, visibleText } from "./helpers"
import { collectPageErrors } from "./page-errors"
import { hold, listReady, openApp, pi, release, requests, setConfig, sidebarGo, users } from "./patterns-integration-helpers"

// Patterns の横断の検証画面：接続の状態、結果が不明な保存、部分障害、通知の設定、通知センター（15 章の 27〜33）。
// オフラインは Playwright の context.setOffline で再現する（ブラウザの online / offline のイベント）。
collectPageErrors(test)

const banner = (page: Page) => page.getByTestId("pi-banner")
const center = (page: Page) => page.getByTestId("notifications-center")
const editForm = (page: Page) => page.getByTestId("edit-form")

async function openCenter(page: Page) {
  await page.getByTestId("notifications-trigger").click()
  await expect(center(page)).toBeVisible()
  await expect(center(page).locator("[data-row-focus]").first()).toBeVisible()
  await openedOverlay(center(page))
}

test.describe("Patterns integration: system states, settings and notifications", () => {
  test("S27 offline restricts updates: the save is blocked with the offline reason, sends nothing and keeps the input @webkit", async ({ page, context }) => {
    await openApp(page, { route: "page=customer-edit&id=c01&from=detail" })
    await editForm(page).getByLabel("社内のメモ").fill("オフラインの入力")
    await context.setOffline(true)
    await expect.poll(() => visibleText(banner(page))).toContain("オフライン")
    await expect(page.getByTestId("edit-blocked")).toHaveText("オフラインのため利用できません。接続が戻ると利用できます")
    const submit = page.getByTestId("edit-submit")
    await expect(submit).toHaveAttribute("aria-disabled", "true")
    await expect(submit).toHaveAccessibleDescription(/オフラインのため利用できません/)
    await submit.click({ force: true })
    await editForm(page).getByLabel("顧客の名前").press("Enter")
    // 入力は残す（オフラインは認可の失効ではない）
    await expect(editForm(page).getByLabel("社内のメモ")).toHaveValue("オフラインの入力")
    expect(await requests(page, "save")).toHaveLength(0)
    await context.setOffline(false)
    await expect(banner(page)).toHaveAttribute("data-empty", "true")
    await expect(submit).not.toHaveAttribute("aria-disabled", "true")
  })

  test("the header shows the word for offline on narrow screens, with a long workspace name and with 200% text @webkit", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openApp(page, { route: "page=customers" })
    await listReady(page)
    await context.setOffline(true)
    await expect(banner(page).locator("[data-slot=system-banner-item]")).toHaveAttribute("data-condition", "offline")
    const workspace = page.getByTestId("workspace-switcher").locator("[data-slot=select-value]")
    await expectOfflineWordInHeader(page, banner(page), workspace)
    // 文字を 200% に拡大した場合も、ワークスペースの名前と、通知のボタンが見える
    expect((await visibleText(workspace)).length).toBeGreaterThanOrEqual(5)
    const bell = (await page.getByTestId("notifications-trigger").boundingBox())!
    expect(bell.x + bell.width).toBeLessThanOrEqual(390)
  })

  for (const size of HEADER_CASES)
    test(`the menu and notifications buttons keep one place when the unread count, a long workspace name and the banner arrive (${size.width ?? "project"} px, text ${size.text}) @webkit`, async ({ page, context }) => {
      await recordHeaderButtons(page, size)
      await openApp(page, { route: "page=customers", prepare: () => hold(page, "notifications") })
      const bell = page.getByTestId("notifications-trigger")
      await expect(bell).toHaveAttribute("aria-label", "お知らせ")
      await listReady(page)
      await hold(page, "notifications", false)
      await release(page, { kind: "notifications" })
      await expect(bell).toHaveAttribute("aria-label", /未読/)
      await expectHeaderButtonsFixed(page, "未読の件数が届いた後")
      await replaceText(page.getByTestId("workspace-switcher").locator("[data-slot=select-value]"), "東日本エンタープライズ営業本部 首都圏第一営業部")
      await expectHeaderButtonsFixed(page, "長い名前")
      await context.setOffline(true)
      await expect(banner(page).locator("[data-slot=system-banner-item]")).toHaveAttribute("data-condition", "offline")
      await expectHeaderButtonsFixed(page, "Banner が現れた後")
      await context.setOffline(false)
      await expect(banner(page)).toHaveAttribute("data-empty", "true")
      await expectHeaderButtonsFixed(page, "Banner が消えた後")
    })

  test("S28 after reconnecting, the list is fetched again but no update is re-run", async ({ page, context }) => {
    await openApp(page, { route: "page=customers" })
    await listReady(page)
    const before = (await requests(page, "list")).length
    await context.setOffline(true)
    await expect.poll(() => visibleText(banner(page))).toContain("オフライン")
    await expect(page.getByTestId("customers-export")).toHaveAttribute("aria-disabled", "true")
    await context.setOffline(false)
    await expect.poll(async () => (await requests(page, "list")).length).toBe(before + 1)
    await expect(banner(page)).toHaveAttribute("data-empty", "true")
    await expect(page.getByTestId("customers-export")).not.toHaveAttribute("aria-disabled", "true")
    expect(await requests(page, "save")).toHaveLength(0)
    expect(await requests(page, "bulk")).toHaveLength(0)
  })

  // 接続の確認中の理由は、利用者が何もしなくても現れて消える。見える行に置くと、下の操作が動き、押している途中の押下が失われる。
  for (const { screen, route, stopped, below } of [
    { screen: "list", route: "page=customers", stopped: "customers-export", below: "customers-bar" },
    { screen: "detail page", route: "page=customer&id=c01", stopped: "detail-edit", below: "detail-pause" },
    { screen: "edit form", route: "page=customer-edit&id=c01", stopped: "edit-submit", below: "edit-form" },
  ]) {
    test(`S28 the controls of the ${screen} stay in place while the connection is checked, and a press on a stopped control shows the reason @webkit`, async ({ page, context }) => {
      const reason = "接続を確認しています。確認できるまで、この操作は行えません"
      await openApp(page, { route })
      await expect(page.getByTestId(below)).toBeVisible()
      if (stopped === "customers-export") await listReady(page)
      if (stopped === "edit-submit") {
        const note = editForm(page).getByLabel("社内のメモ")
        await note.fill("接続の確認中の入力")
        // モバイルでは、入力欄にフォーカスがある間、保存の領域を画面の下に固定しない。欄を離れて、固定した状態で押す
        await note.blur()
      }
      await expect(page.getByTestId(stopped)).toHaveAttribute("aria-disabled", "false")
      await page.getByTestId(stopped).scrollIntoViewIfNeeded()
      await expect(page.getByTestId(stopped)).toBeInViewport({ ratio: 1 })
      const before = await page.getByTestId(below).boundingBox()
      await hold(page, "probe")
      await context.setOffline(true)
      await expect(page.getByTestId(stopped)).toHaveAttribute("aria-disabled", "true")
      await context.setOffline(false)
      await expect(page.getByTestId(stopped)).toHaveAccessibleDescription(new RegExp(reason))
      expect(await page.getByTestId(below).boundingBox(), "checking").toEqual(before)
      const box = (await page.getByTestId(stopped).boundingBox())!
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await expect(page.locator("[data-slot=blocked-press-reason]")).toHaveText(reason)
      expect(await page.getByTestId(below).boundingBox(), "pressed").toEqual(before)
      await hold(page, "probe", false)
      await release(page, { kind: "probe" })
      await expect(page.getByTestId(stopped)).toHaveAttribute("aria-disabled", "false")
      await expect(page.locator("[data-slot=blocked-press-reason]")).toHaveCount(0)
      expect(await page.getByTestId(below).boundingBox(), "checked").toEqual(before)
    })
  }

  test("S29 a save with an unknown result is not re-sent on reconnect and is resolved by 保存されたかを確認 @webkit", async ({ page, context }) => {
    await openApp(page, { route: "page=customer-edit&id=c01&from=detail" })
    await setConfig(page, { saveMode: "unknown" })
    await editForm(page).getByLabel("社内のメモ").fill("結果が不明の保存")
    await page.getByTestId("edit-submit").click()
    const error = page.getByTestId("edit-form-error")
    await expect(error).toContainText("保存されたかを確かめられていません")
    await expect(page.getByTestId("edit-submit")).toHaveAttribute("aria-disabled", "true")
    await context.setOffline(true)
    await expect.poll(() => visibleText(banner(page))).toContain("オフライン")
    await context.setOffline(false)
    await expect(banner(page)).toHaveAttribute("data-empty", "true")
    expect(await requests(page, "save")).toHaveLength(1)
    await error.getByRole("button", { name: "保存されたかを確認" }).click()
    await expect(page.locator("[data-slot=toast]").filter({ hasText: "保存されていたことを確かめました" })).toBeVisible()
    await expect(editForm(page)).toHaveAttribute("data-status", "succeeded")
    await expect(editForm(page)).not.toHaveAttribute("data-dirty", "true")
    expect(await requests(page, "save")).toHaveLength(1)
    expect(await requests(page, "lookup")).toHaveLength(1)
  })

  test("S29 an unknown save that was not applied returns to an unsaved state without re-sending", async ({ page }) => {
    await openApp(page, { route: "page=customer-edit&id=c01&from=detail" })
    await setConfig(page, { saveMode: "unknown", unknownApplied: false })
    await editForm(page).getByLabel("社内のメモ").fill("保存されていない入力")
    await page.getByTestId("edit-submit").click()
    await page.getByTestId("edit-form-error").getByRole("button", { name: "保存されたかを確認" }).click()
    await expect(editForm(page)).toHaveAttribute("data-status", "idle")
    await expect(editForm(page)).toHaveAttribute("data-dirty", "true")
    await expect(editForm(page).getByLabel("社内のメモ")).toHaveValue("保存されていない入力")
    expect(await requests(page, "save")).toHaveLength(1)
  })

  test("S30 a partial outage of the analysis keeps the customer list and editing usable", async ({ page }) => {
    await openApp(page)
    await pi(page, "setService", "analysis", "outage")
    await page.getByTestId("analysis-region").click()
    await page.getByRole("option", { name: "大阪", exact: true }).click({ scroll: "none" })
    await expect(page.getByTestId("analysis-metrics").getByRole("alert")).toContainText("主要な指標を取得できませんでした")
    await expect(banner(page)).toContainText("分析を表示できません")
    await sidebarGo(page, "顧客")
    await listReady(page)
    await page.getByRole("row").filter({ hasText: "株式会社アオバ商事" }).getByRole("button", { name: "株式会社アオバ商事", exact: true }).click()
    await openedOverlay(page.getByTestId("customer-sheet"))
    await page.getByTestId("customer-sheet").getByRole("button", { name: "編集" }).click()
    await editForm(page).getByLabel("社内のメモ").fill("障害中の保存")
    await page.getByTestId("edit-submit").click()
    await expect(page).toHaveURL(/page=customers&restore=1/)
    expect((await pi<{ note: string }>(page, "customer", "hq", "c01")).note).toBe("障害中の保存")
  })

  test("S31 a notification setting is saved per item; a failed save is reverted and an unknown result is locked until verified", async ({ page }) => {
    await openApp(page, { route: "page=settings" })
    const digest = page.getByTestId("setting-digest")
    await expect(digest).not.toBeChecked()
    await digest.click()
    const row = page.locator("[data-setting-id=digest]")
    await expect(row).toContainText("保存しました")
    expect(await page.evaluate(() => (window as unknown as { __fdPi: { config: { settings: Record<string, { digest: boolean }> } } }).__fdPi.config.settings["u-sato"].digest)).toBe(true)

    await setConfig(page, { settingsMode: "failed" })
    const email = page.getByTestId("setting-email")
    await expect(email).toBeChecked()
    await email.click()
    await expect(page.locator("[data-setting-id=email]")).toContainText("保存できなかったため、元の設定に戻しました。")
    await expect(email).toBeChecked()

    await setConfig(page, { settingsMode: "unknown" })
    const contract = page.getByTestId("setting-contract")
    await contract.click()
    const contractRow = page.locator("[data-setting-id=contract]")
    await expect(contractRow).toContainText("保存できたかを確認できませんでした。")
    await expect(contract).toHaveAttribute("aria-readonly", "true")
    await setConfig(page, { settingsMode: "success" })
    await contractRow.getByRole("button", { name: "保存されたかを確認" }).click()
    await expect(contract).not.toBeChecked()
    await expect(contract).not.toHaveAttribute("aria-readonly", "true")
  })

  // Item 50 の追補（PR #132 の差分のレビュー D1）：英語の画面の、結果が不明の見える短い文は、保存の結果を確かめていないことを示す
  // 「Unverified」（以前の「Unknown」は、何が不明かを示さなかった）
  test("S31 en: the visible text of an unknown save result is Unverified", async ({ page }) => {
    // 英語の画面で開くため、openApp と同じ手順を locale 付きの URL で行う（ログインの欄はラベルではなく型で探す）
    await page.goto("/?locale=en#/patterns-integration?page=settings")
    await page.waitForFunction(() => Boolean((window as unknown as { __fdPi?: unknown }).__fdPi))
    await page.evaluate((id) => (window as unknown as { __fdPi: { config: { setupDone: string[] } } }).__fdPi.config.setupDone.push(id), users.sato.id)
    const login = page.getByTestId("pi-login")
    await expect(login).toBeVisible()
    await login.locator("input[type=email]").fill(users.sato.email)
    await login.locator("input[type=password]").fill("flow-design")
    await page.getByTestId("login-submit").click()
    const contract = page.getByTestId("setting-contract")
    await expect(contract).toBeVisible()
    await setConfig(page, { settingsMode: "unknown" })
    await contract.click()
    const status = page.locator("[data-setting-id=contract] [data-slot=setting-save-status]")
    await expect(status).toHaveAttribute("data-state", "unknown")
    await expect(status.locator("[data-slot=setting-save-status-text]")).toHaveText("Unverified")
  })

  test("S32 new notifications arriving while the center is open are held without moving focus or scroll @webkit", async ({ page }) => {
    await openApp(page)
    await openCenter(page)
    const filterUnread = center(page).getByRole("button", { name: "未読", exact: true })
    await filterUnread.focus()
    const scroller = center(page).locator("[data-slot=sheet-body]")
    const scrollBefore = await scroller.evaluate((el) => el.scrollTop)
    const items = center(page).locator("[data-row-focus]")
    const countBefore = await items.count()
    await pi(page, "pushNotification", "hq", users.sato.id, "株式会社ウミネコ運輸から問い合わせがありました", "c03")
    const show = center(page).getByRole("button", { name: "新着 1 件を表示" })
    await expect(show).toBeVisible()
    await expect(items).toHaveCount(countBefore)
    await expect(filterUnread).toBeFocused()
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(scrollBefore)
    await show.click()
    await expect(items.filter({ hasText: "株式会社ウミネコ運輸から問い合わせがありました" })).toBeVisible()
  })

  test("S33 mark-all-read uses the range fixed at the start: a new arrival and an item set unread during the request stay unread", async ({ page }) => {
    await openApp(page)
    await openCenter(page)
    await hold(page, "read")
    await center(page).getByRole("button", { name: /既読にする$/ }).filter({ hasText: /すべて既読にする|件を既読にする/ }).click()
    await expect.poll(async () => (await requests(page, "read")).map((r) => r.payload)).toEqual([{ ids: ["n1", "n2"], read: true }])
    await pi(page, "pushNotification", "hq", users.sato.id, "一括既読の後に届いたお知らせ", "c03")
    // 既読だった n3 を、一括既読の実行中に未読に戻す
    await hold(page, "read", false)
    await center(page).getByRole("button", { name: "「株式会社エニシ建設から問い合わせがありました」を未読に戻す" }).click()
    await expect.poll(async () => (await requests(page, "read")).length).toBe(2)
    await release(page, { kind: "read" })
    await center(page).getByRole("button", { name: "新着 1 件を表示" }).click()
    const unread = () =>
      page.evaluate(() =>
        (window as unknown as { __fdPi: { config: { notifications: { id: string; title: string; read: boolean; userId: string; ws: string }[] } } }).__fdPi.config.notifications
          .filter((n) => n.userId === "u-sato" && n.ws === "hq" && !n.read)
          .map((n) => n.title)
          .sort()
      )
    await expect.poll(async () => (await requests(page, "read")).every((r) => r.settled)).toBe(true)
    await expect.poll(unread).toEqual(["一括既読の後に届いたお知らせ", "株式会社エニシ建設から問い合わせがありました"].sort())
    await page.keyboard.press("Escape")
    await expect(center(page)).toBeHidden()
    await expect(page.getByTestId("notifications-trigger")).toHaveAccessibleName("お知らせ、未読 2 件")
  })
})
