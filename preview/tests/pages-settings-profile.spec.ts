import { expect, test, type Locator, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"
import { control, HQ, KYUSHU, openProfile, profileLoaded } from "./pages-settings-helpers"
import { installReauthFailureProbe, saveReauthFailure } from "./reauth-failure-diagnostic"
import { classifyLateChangeFailure, installProfileStatusQueryProbe, isProfileStatusQueryTarget, isResentNotFoundTarget, LATE_CHANGE_FAILED_OFFSET, observeResentQueryPress, PROFILE_LATE_CHANGE_TITLE, PROFILE_RESENT_NOT_FOUND_TITLE, PROFILE_STATUS_QUERY_FILE, PROFILE_STATUS_QUERY_TITLE, RESENT_FINAL_FAILED_OFFSET, RESENT_NOT_FOUND_FAILED_OFFSET, RESENT_PENDING_REASONS, sanitizeProfileStatusQuery, saveProfileStatusQueryFailure, shouldSaveProfileStatusQuery, shouldSaveResentNotFound } from "./profile-status-query-diagnostic"

// Profile Settings（#/pages-profile-settings）の検品。保存の単位（氏名：明示的な保存、表示：項目ごとの即時保存、
// パスワード：1 回だけの操作）ごとに、成功、確定した失敗、結果の不明、競合、古い応答、複数の未保存の単位を確かめる。
// 応答の順序は、模擬のバックエンドの保留と解放で決める（固定の時間で待たない）。

collectPageErrors(test)

const user = (page: Page) => page.evaluate(() => window.__fdReference!.control.data().users.find((u) => u.id === "usr_sato")!)
const prefs = (page: Page) => page.evaluate(() => window.__fdReference!.control.data().preferences["usr_sato"])

/**
 * 切り替え先の組織と、切り替えた後の文脈の文（設定のカテゴリの一覧の、組織の設定のグループの名前）。
 * Page Header の補足（「佐藤 花子・本社営業部」）は置かない（対象はグループの名前で示す。Settings Pattern）
 */
const WORKSPACE_CONTEXT = { [KYUSHU]: "組織の設定（九州支店）", [HQ]: "組織の設定（本社営業部）" } as const

/**
 * ほかの場所での組織の切り替え（検証用の操作。確認を通さない）で、画面を作り直す。既定の切り替え先は九州支店。
 * パスワードの Dialog がモーダルのため、検証用の操作の選択を、ページの中から直接変える。
 * 作り直した画面のプロフィールと表示の設定の取得が終わるまで待つ。取得中の表示（Skeleton）は取得した内容より低く、
 * 取得が終わると、その下のパスワードの行が下へ動く。取得中に押すと、mousedown は照会のボタンに届き、
 * mouseup と click はボタンの外に届くことがあった（Linux の WebKit の CI。run 49234536157 など。照会は送られない）。
 * 画面を作り直す検品は、この関数を通す（取得の完了の待ちを、検品ごとに書き足さない）。
 * 取得中に押す検品だけは、取得を保留してから beginSwitchElsewhere を使う（保留の間は位置が変わらない）
 */
async function switchWorkspaceElsewhere(page: Page, options: { workspace?: keyof typeof WORKSPACE_CONTEXT; timeout?: number } = {}) {
  await beginSwitchElsewhere(page, options.workspace)
  await profileLoaded(page, { timeout: options.timeout })
}

/** 組織を切り替え、作り直した画面の文脈が示されるまで待つ。プロフィールと表示の設定の取得の完了は待たない */
async function beginSwitchElsewhere(page: Page, workspace: keyof typeof WORKSPACE_CONTEXT = KYUSHU) {
  await page.evaluate((id) => {
    const select = document.querySelector<HTMLSelectElement>("[data-testid=reference-verify-workspace]")!
    select.value = id
    select.dispatchEvent(new Event("change", { bubbles: true }))
  }, workspace)
  await expect(page.getByText(WORKSPACE_CONTEXT[workspace])).toHaveCount(1)
  await expect(page.getByTestId("password-dialog")).toHaveCount(0)
}

async function choose(page: Page, key: string, option: string) {
  await page.getByTestId(`preference-${key}`).click()
  await page.getByRole("option", { name: option, exact: true }).click({ scroll: "none" })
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

  // 結果が不明な全文は、不明の文と、保存できない理由の文をつなぐ。英語では文の間に空白を入れる
  // （以前は "…was saved.You cannot save again…"。PR #86 の独立レビューの N4）。日本語は「。」の後に空白を入れない
  for (const locale of ["en", "ja"] as const) {
    test(`${locale}: the full text of an unknown result separates its two sentences as the language does`, async ({ page }) => {
      await page.goto("about:blank")
      await page.goto(locale === "en" ? "/?locale=en#/pages-profile-settings" : "/#/pages-profile-settings")
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await profileLoaded(page)
      await control(page).failNext("settings.profile.update", "network-after")
      await page.getByTestId("profile-name").fill(locale === "en" ? "Hanako Sato (Sales)" : "佐藤 花子（営業）")
      await page.getByTestId("profile-save").click()
      const status = page.getByTestId("profile-status")
      await expect(status).toHaveAttribute("data-state", "unknown")
      await expect(status.getByRole("status")).toHaveText(locale === "en"
        ? "Could not confirm whether the change was saved. You cannot save again until the result is confirmed."
        : "保存できたかを確認できませんでした。確認するまで、もう一度保存できません。")
    })
  }

  // 移動の確認の文：未保存の単位（パスワードの変更）の文と、保存の結果が不明な単位（氏名）の文を続けて示す。英語の文の間には
  // 空白を入れ、日本語の「。」の後には入れない。以前は英語の文を空白なしでつなぎ、"…will be lost.Could not confirm…" だった
  // （PR #108 の独立レビューの P1。unsaved-changes.tsx）
  // 英語の文は、項目名を引用符で囲み、主語を changes にする（PR #112 の独立レビュー N6。以前は "Unsaved changes in Password change will be
  // lost. Could not confirm whether Name were saved."。数が合わず、項目名と文の区切りが分からなかった。reference-preview.tsx）
  for (const locale of ["en", "ja"] as const) {
    test(`${locale}: the leave confirmation joins the unsaved and the unknown sentences as the language does`, async ({ page }) => {
      await page.goto("about:blank")
      await page.goto(locale === "en" ? "/?locale=en#/pages-profile-settings" : "/#/pages-profile-settings")
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await profileLoaded(page)
      await control(page).failNext("settings.profile.update", "network-after")
      await page.getByTestId("profile-name").fill(locale === "en" ? "Hanako Sato (Moving)" : "佐藤 花子（異動）")
      await page.getByTestId("profile-save").click()
      await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "unknown")
      await page.getByTestId("password-open").click()
      await page.getByTestId("password-current").fill("abc")
      await page.getByTestId("password-new").fill("def")
      await page.evaluate(() => (location.hash = "#/pages-profile-settings?route=settings.notifications"))
      const dialog = page.getByRole("alertdialog")
      await expect(dialog).toBeVisible()
      await expect(dialog.locator("[data-slot=alert-dialog-description]")).toHaveText(locale === "en"
        ? "Changes to “Password change” have not been saved. Could not confirm whether changes to “Name” were saved. Check before leaving."
        : "「パスワードの変更」の変更は保存されていません。「氏名」は、保存されたかを確認できていません。移動する前に、保存されたかを確かめてください。")
    })
  }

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
  test("no description repeats what the labels say; the save method is kept", async ({ page }) => {
    await openProfile(page)
    const display = page.locator("[data-setting-id=language]").locator("..")
    // 個人の設定であることは、ナビゲーションのグループ（「個人の設定（佐藤 花子）」）で示し、対象の文と Page Header の補足を置かない
    await expect(page.getByText("個人の設定（佐藤 花子）")).toHaveCount(1)
    await expect(page.getByTestId("settings-scope")).toHaveCount(0)
    await expect(page.getByText("佐藤 花子・本社営業部")).toHaveCount(0)
    // 保存の方法は、明示的な保存（氏名）と即時保存（表示）が混在するため示す
    await expect(page.getByText("変更はすぐに保存されます。")).toBeVisible()
    // 表示言語、一覧の表示の密度、氏名、メールアドレス、パスワードは、ラベルと操作で分かるため説明を添えない
    await expect(display).not.toContainText("画面の言葉に使います")
    await expect(page.getByText("顧客やメンバーの一覧の行の高さです。")).toHaveCount(0)
    await expect(page.getByText("氏名は、ほかのメンバーに表示されます。")).toHaveCount(0)
    await expect(page.getByText("ログインと、メールでの通知に使います。")).toHaveCount(0)
    await expect(page.getByText("変更すると、セキュリティの通知が届きます。")).toHaveCount(0)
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

// Item 43：保存の結果（通信の後に届く）が、次の設定の一覧と押している候補を動かさない。押した候補が選ばれ、保存される。
// 以前は、結果の文（失敗、結果の不明、競合の全文と「保存されたかを確認」のボタン）が名前の下に入り、次の行が下へ動いた。
// 一覧は trigger に付いて動くため、離した位置の別の候補が選ばれた。状態は名前の行の終わりに短い文で示し、全文は読み上げの領域で伝える。
// - 応答は保留し（hold）、次の行の候補を押している間に解放する。一覧を開いてから 400ms（Base UI の SELECTED_DELAY）より後に離す。
// - タッチで押し続ける操作は、Chromium の CDP（Input.dispatchTouchEvent）だけで行える。WebKit はマウスで確かめる。
test.describe("profile: a save result does not move the next setting while its option is pressed (item 43)", { tag: "@webkit" }, () => {
  type Pointer = "mouse" | "touch"
  const frames = (page: Page, count: number) =>
    page.evaluate((n) => new Promise<void>((resolve) => {
      let i = 0
      const step = () => (++i >= n ? resolve() : requestAnimationFrame(step))
      requestAnimationFrame(step)
    }), count)
  const pointersOf = (browserName: string, isMobile: boolean): Pointer[] => (browserName === "chromium" && isMobile ? ["mouse", "touch"] : ["mouse"])
  /** 一覧の開く動き（opacity と scale の transition）が終わるまで待つ（終わる前に測ると、候補の位置が scale の分だけ違う） */
  const listOpened = async (page: Page) => {
    // 閉じた一覧も Base UI が描画したまま残す（data-open がない）。開いている一覧だけを対象にする
    const popup = page.locator("[data-slot=select-content][data-open]")
    await expect(popup).toBeVisible()
    await expect(popup).not.toHaveAttribute("data-starting-style")
    await expect.poll(() => popup.evaluate((el) => el.getAnimations().length)).toBe(0)
  }
  const listOption = (page: Page, name: string) => page.getByRole("listbox").getByRole("option", { name, exact: true })
  const position = async (page: Page, option: string) => {
    const list = (await page.getByRole("listbox").boundingBox())!
    const item = (await listOption(page, option).boundingBox())!
    return { listY: list.y, x: item.x + item.width / 2, y: item.y + item.height / 2 }
  }
  async function press(page: Page, pointer: Pointer, x: number, y: number) {
    if (pointer === "mouse") {
      await page.mouse.move(x, y)
      await page.mouse.down()
      return () => page.mouse.up()
    }
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    return async () => void (await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }))
  }
  /** 一覧を開き、候補を押し、押している間に保留した応答を解放して、結果が届くまで待つ。一覧と候補の位置が変わらないことを確かめて離す */
  async function pressWhileTheResultArrives(page: Page, { pointer, trigger, option, kind, status, settled }: { pointer: Pointer; trigger: string; option: string; kind: string; status: string; settled: string }) {
    await page.getByTestId(trigger).click()
    await listOpened(page)
    const openedAt = Date.now()
    const before = await position(page, option)
    const release = await press(page, pointer, before.x, before.y)
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind })
    await expect(page.getByTestId(status)).toHaveAttribute("data-state", settled)
    await frames(page, 2)
    const after = await position(page, option)
    const remaining = 450 - (Date.now() - openedAt)
    if (remaining > 0) await page.waitForTimeout(remaining)
    await release()
    expect(after.listY, `the list moved when the ${settled} result arrived`).toBeCloseTo(before.listY, 0)
    expect(after.y, `the pressed option moved when the ${settled} result arrived`).toBeCloseTo(before.y, 0)
    await expect(page.getByTestId(trigger)).toHaveAttribute("aria-expanded", "false")
    await expect(page.getByTestId(trigger)).toContainText(option)
  }

  // 即時保存の結果：一覧の表示の密度の保存中に、次の「ログインの後に開く画面」の候補を押す
  const INSTANT = [
    ["failed", "元の設定に戻しました"],
    ["forbidden", "変更する権限がないため、保存できませんでした。"],
    ["conflict", "ほかの場所で変更されていたため、保存しませんでした。"],
    ["unknown", "保存できたかを確認できませんでした。"],
  ] as const
  for (const [outcome, full] of INSTANT) {
    test(`instant save: a ${outcome} result of the density does not move the start-page list; the pressed start page is saved`, async ({ page, browserName, isMobile }) => {
      for (const pointer of pointersOf(browserName, isMobile)) {
        await openProfile(page)
        await control(page).hold("settings.preferences.set")
        if (outcome === "unknown") await control(page).failNext("settings.preferences.set", "network-after")
        else await control(page).setKeyOutcome("density", outcome)
        await choose(page, "density", "コンパクト")
        await expect.poll(() => control(page).held("settings.preferences.set")).toBe(1)
        await expect(page.getByTestId("preference-density-status")).toHaveAttribute("data-state", "saving")
        await pressWhileTheResultArrives(page, { pointer, trigger: "preference-startPage", option: "顧客の一覧", kind: "settings.preferences.set", status: "preference-density-status", settled: outcome })
        // 結果は名前の行の短い文と、読み上げの領域の全文で伝える
        await expect(page.getByTestId("preference-density-status").getByRole("status")).toContainText(full)
        await expect(page.getByTestId("preference-startPage-status")).toHaveAttribute("data-state", "saved")
        expect((await prefs(page)).values.startPage).toBe("data.list")
      }
    })
  }

  // 明示的な保存の結果：氏名の保存中に、下の「一覧の表示の密度」の候補を押す
  const FORM = [
    ["failed", "rejected", "入力した内容は残っています"],
    ["unknown", "network-after", "保存できたかを確認できませんでした。"],
  ] as const
  for (const [outcome, mode, full] of FORM) {
    test(`explicit save: a ${outcome} result of the name does not move the density list; the pressed density is saved`, async ({ page, browserName, isMobile }) => {
      for (const pointer of pointersOf(browserName, isMobile)) {
        await openProfile(page)
        await control(page).hold("settings.profile.update")
        await control(page).failNext("settings.profile.update", mode)
        await page.getByTestId("profile-name").fill("佐藤 花")
        await page.getByTestId("profile-save").click()
        await expect.poll(() => control(page).held("settings.profile.update")).toBe(1)
        await pressWhileTheResultArrives(page, { pointer, trigger: "preference-density", option: "コンパクト", kind: "settings.profile.update", status: "profile-status", settled: outcome })
        await expect(page.getByTestId("profile-status").getByRole("status")).toContainText(full)
        await expect(page.getByTestId("preference-density-status")).toHaveAttribute("data-state", "saved")
        expect((await prefs(page)).values.density).toBe("compact")
      }
    })
  }

  test("the short status sits at the end of the name line; the full text is in the status region; verify has a name and a Tooltip", async ({ page, isMobile }) => {
    await openProfile(page)
    await control(page).failNext("settings.preferences.set", "network-after")
    const row = page.locator("[data-setting-id=density]")
    const label = row.locator("[data-slot=setting-row-label]")
    const trigger = page.getByTestId("preference-density")
    // 行の中の位置と、行の高さ（選ぶ操作と確かめる操作は、操作を表示するためにアプリのスクロールの領域をスクロールすることがあるため、
    // 表示領域の位置では比べない。行の高さが変わらなければ、下の行も動かない）
    const inRow = async (l: Locator) => {
      const [b, r] = await Promise.all([l.boundingBox(), row.boundingBox()])
      return { x: b!.x - r!.x, y: b!.y - r!.y, width: b!.width, height: b!.height, rowHeight: r!.height }
    }
    const labelBefore = await inRow(label)
    const triggerBefore = await inRow(trigger)
    await choose(page, "density", "コンパクト")
    const status = page.getByTestId("preference-density-status")
    await expect(status).toHaveAttribute("data-state", "unknown")
    await expect(status.locator("[data-slot=setting-save-status-short]")).toHaveText("結果が不明")
    await expect(status.getByRole("status")).toContainText("保存できたかを確認できませんでした。")
    // 名前と操作の位置と大きさを変えない（状態は名前の行の終わりに置く）
    expect(await inRow(label)).toEqual(labelBefore)
    expect(await inRow(trigger)).toEqual(triggerBefore)
    const verify = status.getByRole("button", { name: "保存されたかを確認" })
    // アイコンだけのボタンの名前を、ポインターを重ねると Tooltip で示す（Tooltip はタッチでは開かないため、デスクトップの project だけ）
    if (!isMobile) {
      await verify.hover()
      await expect(page.locator("[data-slot=tooltip-content][data-open]")).toHaveText("保存されたかを確認")
    }
    await verify.click()
    await expect(status).not.toHaveAttribute("data-state", /unknown|verifying/)
    await expect(trigger).toContainText("コンパクト")
    expect(await inRow(label)).toEqual(labelBefore)
  })

  // 製品の理由（describeError。バリデーションの拒否）は、見える文で失わない。状態の場所に 1 行で収まらない理由は、原因の短い文
  // （「使えない値」）と、全文を開くボタン（Popover。キーボードとタッチで開ける）で示す。全文は操作の説明にもする。
  // 結果が届いても、Popover を開いても、下の行は動かない。
  // Popover は、製品の理由が見える文より多くを伝える場合だけ置く。参照用の backend は、項目の理由（fieldErrors）を具体的な理由として
  // 返す（failNext の reason）。全体の一般的な文（「入力した内容を受け付けられませんでした。」）は返さない（Item 43 の独立レビュー L2）
  const REASON = "この表示の密度は、組織の設定で使えなくなりました。"
  const NAME_REASON = "氏名に使えない文字が含まれています。"
  const popover = (page: Page) => page.locator("[data-slot=popover-content][data-open]")
  /** 行の高さと、次の行の位置（行からの距離）。アプリのスクロールの領域がスクロールしても変わらない値で比べる */
  const rowsBelow = (row: Locator, next: Locator) => async () => {
    const [r, n] = await Promise.all([row.boundingBox(), next.boundingBox()])
    return { height: r!.height, nextOffset: n!.y - r!.y, nextHeight: n!.height }
  }

  test("instant save: an invalid result with a long reason shows a short cause; the full reason opens from it by keyboard and describes the control; the rows below do not move", async ({ page }) => {
    await openProfile(page)
    await control(page).failNext("settings.preferences.set", "invalid", 1, REASON)
    const below = rowsBelow(page.locator("[data-setting-id=density]"), page.locator("[data-setting-id=startPage]"))
    const before = await below()
    await choose(page, "density", "コンパクト")
    const status = page.getByTestId("preference-density-status")
    await expect(status).toHaveAttribute("data-state", "invalid")
    const detail = status.locator("[data-slot=setting-save-status-detail]")
    await expect(detail).toHaveText("使えない値")
    await frames(page, 2)
    expect(await below(), "the rows below moved when the invalid result arrived").toEqual(before)
    const trigger = page.getByTestId("preference-density")
    // 表示はサーバーの値に戻る。全文は操作の説明（フォーカスした時に読み上げる）
    await expect(trigger).toContainText("標準")
    await expect(trigger).toHaveAccessibleDescription(new RegExp(REASON))
    // キーボード：操作から Shift+Tab で全文を開くボタンへ移り、Enter で開く。Escape で閉じ、フォーカスはボタンに戻る
    await trigger.focus()
    await page.keyboard.press("Shift+Tab")
    await expect(detail).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(popover(page)).toHaveText(REASON)
    await frames(page, 2)
    expect(await below(), "the rows below moved when the full reason opened").toEqual(before)
    await page.keyboard.press("Escape")
    await expect(popover(page)).toHaveCount(0)
    await expect(detail).toBeFocused()
  })

  test("instant save: the full reason of an invalid result opens with a tap (touch devices)", async ({ page, isMobile }) => {
    test.skip(!isMobile, "タップは、タッチの端末の project（mobile、webkit-mobile）だけで行える")
    await openProfile(page)
    await control(page).failNext("settings.preferences.set", "invalid", 1, REASON)
    const below = rowsBelow(page.locator("[data-setting-id=density]"), page.locator("[data-setting-id=startPage]"))
    const before = await below()
    await page.getByTestId("preference-density").tap()
    // 一覧の候補は scroll させずに押す（verification-stability.md の規則 6）
    await page.getByRole("option", { name: "コンパクト", exact: true }).tap({ scroll: "none" })
    const status = page.getByTestId("preference-density-status")
    await expect(status).toHaveAttribute("data-state", "invalid")
    const detail = status.locator("[data-slot=setting-save-status-detail]")
    await expect(detail).toHaveText("使えない値")
    await detail.tap()
    await expect(popover(page)).toHaveText(REASON)
    await frames(page, 2)
    expect(await below(), "the rows below moved").toEqual(before)
  })

  test("explicit save: an invalid result shows a short cause; the full reason opens from it by keyboard and describes the save button; the section below does not move", async ({ page }) => {
    await openProfile(page)
    await control(page).failNext("settings.profile.update", "invalid", 1, NAME_REASON)
    await page.getByTestId("profile-name").fill("佐藤 花")
    // 未保存の変更の状態（入力した時点で現れる）の後に測る
    await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", "dirty")
    const below = rowsBelow(page.getByTestId("profile-form"), page.locator("[data-setting-id=language]"))
    const before = await below()
    await page.getByTestId("profile-save").click()
    const status = page.getByTestId("profile-status")
    await expect(status).toHaveAttribute("data-state", "invalid")
    const detail = status.locator("[data-slot=setting-save-status-detail]")
    await expect(detail).toHaveText("使えない値")
    await frames(page, 2)
    expect(await below(), "the section below moved when the invalid result arrived").toEqual(before)
    // 入力した内容は残る。全文は、押した保存のボタンの説明
    await expect(page.getByTestId("profile-name")).toHaveValue("佐藤 花")
    await expect(page.getByTestId("profile-save")).toHaveAccessibleDescription(new RegExp(NAME_REASON))
    // キーボード：保存（と、押せる場合は変更の取り消し）の次に、全文を開くボタンがある
    await page.getByTestId("profile-save").focus()
    for (let i = 0; i < 2 && !(await detail.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab")
    await expect(detail).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(popover(page)).toHaveText(NAME_REASON)
    await frames(page, 2)
    expect(await below(), "the section below moved when the full reason opened").toEqual(before)
    await page.keyboard.press("Escape")
    await expect(detail).toBeFocused()
  })

  // 幅が変わり、製品の短い理由が状態の場所に収まらなくなる時に、収まらない理由を描画しない（Item 43 の独立レビュー N2）。
  // 以前は、省略された理由が 1 フレーム見えた。省かずに折り返すようにした後（Item 50）は、収まらない理由が 1 フレームでも描かれると、
  // 2 行になって名前の行が高くなる。ResizeObserver の通知の後（描画の前）の状態を、部品の後に作った ResizeObserver で読む（部品の観察は
  // 先に作られ、先に通知される）。
  // 状態の場所は、保存の後に現れうる既定の文のいちばん長い幅（「保存しました」、106px）になる。この画面では、240px 以上のどの画面の幅でも
  // 106px のまま変わらない（PR #132 の独立レビュー S1）。場所が狭くなるのは、利用する側が行を狭い領域に置いた場合のため、行の幅を変えて
  // 確かめる（画面の幅を変える場合と同じく、ResizeObserver が通知する）。名前に残る幅が下限より狭くなる行では、状態は名前の下へ移り、
  // 場所は名前の行の幅まで広がる（PR #132 の差分のレビュー D2。以前は名前の行の 65% までで、100px の行で理由が収まらなくなった）。
  // 場所が理由（「使用不可。」とアイコン）より狭くなるのは名前の行がそれより狭い場合のため、80px と 60px まで狭める
  test("instant save: when the row becomes narrower, a product reason that no longer fits is never drawn (not on two lines, not cut)", async ({ page }) => {
    await openProfile(page)
    const FITS = "使用不可。"
    await control(page).failNext("settings.preferences.set", "invalid", 1, FITS.slice(0, -1))
    await choose(page, "density", "コンパクト")
    const status = page.getByTestId("preference-density-status")
    await expect(status).toHaveAttribute("data-state", "invalid")
    // 広い幅では、製品の理由をそのまま示す（全文と同じため、Popover は置かない）
    await expect(status.locator("[data-slot=setting-save-status-short]")).toHaveText(FITS)
    await page.evaluate(() => {
      type Sample = { width: number; text: string; wrapped: boolean; cut: boolean }
      const w = window as unknown as { __fit: Sample[] }
      w.__fit = []
      const slot = document.querySelector("[data-testid=preference-density-status] [data-slot=setting-save-status-short]")!
      new ResizeObserver(() => {
        const span = slot.querySelector("[data-slot=setting-save-status-text]") as HTMLElement
        const row = document.querySelector<HTMLElement>("[data-setting-id=density]")!
        w.__fit.push({
          width: row.getBoundingClientRect().width,
          text: span.textContent ?? "",
          wrapped: span.getBoundingClientRect().height > parseFloat(getComputedStyle(span).lineHeight) * 1.5,
          cut: span.scrollWidth > span.clientWidth,
        })
      }).observe(slot)
    })
    for (const width of [320, 240, 180, 150, 120, 100, 80, 60, null]) {
      await page.locator("[data-setting-id=density]").evaluate((el, w) => void (el.style.width = w === null ? "" : `${w}px`), width)
      await frames(page, 4)
    }
    const samples = await page.evaluate(() => (window as unknown as { __fit: { width: number; text: string; wrapped: boolean; cut: boolean }[] }).__fit)
    // 狭い行では「使えない値」に変わった（切り替えを通った）。どの通知の後も、収まらない製品の理由はなく、省かれた文もない
    expect(samples.some((sample) => sample.text === "使えない値"), JSON.stringify(samples)).toBe(true)
    expect(samples.filter((sample) => sample.text === FITS && sample.wrapped), JSON.stringify(samples)).toEqual([])
    expect(samples.filter((sample) => sample.cut), JSON.stringify(samples)).toEqual([])
    await expect(status.locator("[data-slot=setting-save-status-short]")).toHaveText(FITS)
  })

  test("instant save: an invalid result with only a generic reason shows the short cause without a button; the control describes the default full text", async ({ page }) => {
    await openProfile(page)
    // 項目の理由のない拒否（参照用の backend の一般的な文「入力した内容を受け付けられませんでした。」だけ）
    await control(page).failNext("settings.preferences.set", "invalid")
    await choose(page, "density", "コンパクト")
    const status = page.getByTestId("preference-density-status")
    await expect(status).toHaveAttribute("data-state", "invalid")
    await expect(status.locator("[data-slot=setting-save-status-short]")).toHaveText("使えない値")
    // 一般的な文は、見える文より多くを伝えないため、全文を開くボタン（Popover）を置かない
    await expect(status.locator("[data-slot=setting-save-status-detail]")).toHaveCount(0)
    await expect(status.getByRole("status")).toHaveText("この値は保存できなかったため、元の設定に戻しました。")
    await expect(page.getByTestId("preference-density")).toHaveAccessibleDescription(/この値は保存できなかったため、元の設定に戻しました。/)
  })

  test("English: an invalid result shows an English short cause; without a product reason there is no button; the control describes the full text", async ({ page }) => {
    await page.goto("about:blank")
    await page.goto("/?locale=en#/pages-profile-settings")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("preference-density")).toBeVisible()
    await control(page).failNext("settings.preferences.set", "invalid")
    await choose(page, "density", "Compact")
    const status = page.getByTestId("preference-density-status")
    await expect(status).toHaveAttribute("data-state", "invalid")
    await expect(status.locator("[data-slot=setting-save-status-short]")).toHaveText("Invalid")
    await expect(status.locator("[data-slot=setting-save-status-detail]")).toHaveCount(0)
    await expect(page.getByTestId("preference-density")).toHaveAccessibleDescription(/This value could not be saved\. The previous setting was restored\./)
    expect(await status.locator("[data-slot=setting-save-status-short]").textContent()).not.toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/)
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
  // テストだけの診断（製品のコードには含まれない。Linux の webkit の PROFILE_LATE_CHANGE_TITLE と PROFILE_STATUS_QUERY_TITLE、Linux の webkit-mobile の PROFILE_STATUS_QUERY_TITLE と PROFILE_RESENT_NOT_FOUND_TITLE の test だけ。診断の module の注釈は、診断を加えた時点の行番号 :455・:478・:534 を使う。照会のボタンの押下・click・照会の発行と保留を記録し、想定外の結果の場合だけ保存する）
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
    // 戻った画面は、プロフィールと表示の設定を取得し直す。取得が終わるまで待ってから押す（switchWorkspaceElsewhere の注釈。課題 40）
    await profileLoaded(page)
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
    // 保留しない作り直しでは、切り替えの手順は取得が終わった後に戻る（戻った時点で、取得中の表示は残っていない。再試行しない読み取り）
    await switchWorkspaceElsewhere(page, { workspace: HQ })
    expect(await page.getByTestId("settings-loading").count()).toBe(0)
    await page.getByTestId("password-verify-row").click()
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
  })

  test("a status query started from the row while the rebuilt screen is loading is kept after the load", async ({ page }) => {
    await openProfile(page)
    const demo = await page.evaluate(() => window.__fdReference!.demo.password)
    await control(page).failNext("auth.change-password", "network-after")
    await fill(page, demo, "NewPassword2026")
    await page.getByTestId("password-submit").click()
    await expect(page.getByTestId("password-unknown")).toBeVisible()
    // 作り直した画面のプロフィールと表示の設定の応答を保留し、取得中の表示のまま照会のボタンを押す（保留の間、行の位置は変わらない）
    await control(page).hold("settings.profile.get")
    await control(page).hold("settings.preferences.get")
    await beginSwitchElsewhere(page)
    await expect(page.getByTestId("settings-loading")).toHaveCount(2)
    const before = await control(page).requests("operations.status")
    await page.getByTestId("password-verify-row").click()
    // 取得中に押した照会は、取得の完了を待たずに送る
    await expect.poll(() => control(page).requests("operations.status")).toBe(before + 1)
    await expect(page.getByTestId("settings-loading")).toHaveCount(2)
    await page.evaluate(() => window.__fdReference!.control.unhold())
    await control(page).release({ kind: "settings.profile.get" })
    await control(page).release({ kind: "settings.preferences.get" })
    await profileLoaded(page)
    // 取得が終わっても、取得中に始めた照会の結果を示す（照会を捨てない。送り直さない）
    await expect(page.getByTestId("password-status")).toHaveText("パスワードを変更しました")
    expect(await control(page).requests("operations.status")).toBe(before + 1)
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

// テストだけの診断（profile-status-query-diagnostic.ts）の検品（PR #64 のレビューの N4）。対象の選別、記録器の上限の後の扱い、
// 保存する値の選別を確かめる。製品の画面は使わず、照会のボタンだけの文書（page.route で返す）で記録器を動かす。
// 記録器の test（"the recorder …"）は、診断の対象と同じ WebKit を含むすべての project で実行する（PR #77 のレビューの R3）。
// 判定の関数の test は、この後の describe にある
test.describe("profile: test-only diagnostic of the status query", { tag: "@webkit" }, () => {

  const DIAGNOSTIC_URL = "http://profile-diagnostic.test/"
  // 製品の文書（preview/index.html）と同じ viewport の meta を持つ。ないと mobile の project は幅 980 の文書を縮小して表示し、押下の座標が
  // 指定した位置にならず、viewport の外の位置も作れない（PR #90 のレビューの R3-1）
  const BUTTON_PAGE = "<!doctype html><meta name=viewport content='width=device-width, initial-scale=1'><body style='margin:0'><div style='height:120px'></div>" +
    "<button data-testid=password-verify-row style='display:block;box-sizing:border-box;width:240px;height:80px;margin-left:40px;padding:0;border:0'>" +
    "<span data-testid=verify-label style='display:inline-block;width:80px;height:24px'>確認</span></button></body>"

  async function openDiagnosticPage(page: Page, body = BUTTON_PAGE) {
    await page.route(DIAGNOSTIC_URL, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body }))
    await page.goto(DIAGNOSTIC_URL)
  }

  // この describe の test が書く記録は合成の値である。中身は本物の記録と同じ kind と platform（CI では linux）を持つため、
  // test の出力先（CI の lane の artifact に入る test-results）に置かない（PR #77 のレビューの R4）。下の saved は一時ディレクトリに書き、読んだ後に消す
  test.afterEach(async ({}, info) => {
    const { readdir } = await import("node:fs/promises")
    const files = await readdir(info.outputDir).catch(() => [] as string[])
    expect(files.filter((name) => name.endsWith(".json")), info.outputDir).toEqual([])
  })

  /** saveProfileStatusQueryFailure を、想定外の結果（failed）として呼び、書いたファイルを読む。呼ぶたびに別の一時ディレクトリに書き、読んだ後に消す */
  async function saved(page: Page, over: { title: string; line: number; errors?: { stack?: string }[] }) {
    const { mkdtemp, readFile, rm } = await import("node:fs/promises")
    const { tmpdir } = await import("node:os")
    const { join } = await import("node:path")
    const dir = await mkdtemp(join(tmpdir(), "fd-profile-diagnostic-"))
    try {
      await saveProfileStatusQueryFailure(page, { outputPath: (...segments: string[]) => join(dir, ...segments), status: "failed", expectedStatus: "passed", errors: over.errors ?? [], line: over.line, title: over.title })
      return JSON.parse(await readFile(join(dir, PROFILE_STATUS_QUERY_FILE), "utf8"))
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  test("the recorder keeps the first 12 records, counts the rest, and names where the last press is after the save", async ({ page }) => {
    await installProfileStatusQueryProbe(page)
    await openDiagnosticPage(page)
    const button = page.getByTestId("password-verify-row")
    // 4 回の押下で 16 件（各 pointerdown、mouseup、click の capture と bubble）。上限 12 件の後の 4 件は数えるだけ
    for (let i = 0; i < 4; i++) await button.click({ position: { x: 4, y: 4 } })
    const context = { title: PROFILE_STATUS_QUERY_TITLE, line: 488 }
    const first = await saved(page, context)
    expect(first.version).toBe(2)
    expect(first.read).toMatchObject({ ok: true, reason: null })
    expect(first.added).toMatchObject({ present: true, armed: true, ignoredBeforeArmed: 0, droppedEntries: 4 })
    expect(first.added.entries.map((e: { seq: number }) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(first.added.entries.slice(0, 4).map((e: { type: string; phase: string }) => `${e.type}:${e.phase}`))
      .toEqual(["pointerdown:capture", "mouseup:capture", "click:capture", "click:bubble"])
    expect(first.added.entries[0]).toMatchObject({ inButton: true, trusted: true, finite: true, buttonPresent: true, clientX: 44, clientY: 124 })
    expect(first.added).not.toHaveProperty("tail")
    // 事後の観測は、捨てた記録を含む最後のイベント（16 件目）の座標で行う
    expect(first.added.postFailure).toMatchObject({ lastEventSeq: 16, lastEventPoint: { clientX: 44, clientY: 124 }, buttonRect: { x: 40, y: 120, width: 240, height: 80 }, pointKind: "button" })
    expect(first.added.final).toMatchObject({ buttonPresent: true })
    expect(first).not.toHaveProperty("classification")
    expect(JSON.stringify(first)).not.toContain(PROFILE_STATUS_QUERY_TITLE)

    // ボタンの中の要素を押した場合
    await page.getByTestId("verify-label").click()
    const descendant = await saved(page, context)
    expect(descendant.added.droppedEntries).toBe(8)
    expect(descendant.added.postFailure).toMatchObject({ lastEventSeq: 20, pointKind: "button-descendant" })

    // ボタンがあり、最後の押下の位置がボタンの外になった場合
    await button.evaluate((element) => { element.style.marginLeft = "400px" })
    expect((await saved(page, context)).added.postFailure).toMatchObject({ lastEventSeq: 20, pointKind: "outside-button" })

    // ボタンが文書にない場合は no-button（outside-button と分ける。PR #64 のレビューの N1）
    await button.evaluate((element) => element.remove())
    const removed = await saved(page, context)
    expect(removed.added.postFailure).toMatchObject({ lastEventSeq: 20, buttonRect: null, pointKind: "no-button" })
    expect(removed.added.final).toMatchObject({ buttonPresent: false })
  })

  test("the recorder marks a press outside the button, does no hit test before any event, and names a point outside the viewport non-element", async ({ page }) => {
    await installProfileStatusQueryProbe(page)
    await openDiagnosticPage(page)
    const context = { title: PROFILE_STATUS_QUERY_TITLE, line: 488 }
    // 押下の前：記録はなく、hit test もしない。pointKind は null で、non-element（結果が要素でない）と分ける（PR #77 のレビューの R2）
    const none = await saved(page, context)
    expect(none.added).toMatchObject({ present: true, armed: false, ignoredBeforeArmed: 0, droppedEntries: 0, entries: [] })
    expect(none.added.postFailure).toMatchObject({ lastEventSeq: null, lastEventPoint: null, pointKind: null })

    // ボタンの上の余白（ボタンの外の要素）の押下：4 件とも inButton は false
    await page.mouse.click(10, 10)
    const outside = await saved(page, context)
    expect(outside.added.entries.map((e: { type: string; phase: string; inButton: boolean }) => `${e.type}:${e.phase}:${e.inButton}`))
      .toEqual(["pointerdown:capture:false", "mouseup:capture:false", "click:capture:false", "click:bubble:false"])
    expect(outside.added.postFailure).toMatchObject({ lastEventSeq: 4, lastEventPoint: { clientX: 10, clientY: 10 }, pointKind: "outside-button" })

    // ボタンを押した後、viewport の高さを 100px にして、最後の押下の位置（y 124）を viewport の外にした場合：hit test の結果は要素でなく、non-element
    const button = page.getByTestId("password-verify-row")
    await button.click({ position: { x: 4, y: 4 } })
    await page.setViewportSize({ width: 320, height: 100 })
    const offscreen = await saved(page, context)
    expect(offscreen.added.postFailure).toMatchObject({ lastEventSeq: 8, lastEventPoint: { clientX: 44, clientY: 124 }, buttonRect: { x: 40, y: 120, width: 240, height: 80 }, pointKind: "non-element" })

    // ボタンもない場合も non-element。hit test の結果が要素でないことを、ボタンがないこと（no-button）より先に判定する（PR #77 のレビューの R1）
    await button.evaluate((element) => element.remove())
    const removed = await saved(page, context)
    expect(removed.added.postFailure).toMatchObject({ lastEventSeq: 8, buttonRect: null, pointKind: "non-element" })
    expect(removed.added.final).toMatchObject({ buttonPresent: false })
  })

  test("the recorder of the resent test counts presses before the button appears and keeps the last 8 records", async ({ page }) => {
    await installProfileStatusQueryProbe(page, true)
    await openDiagnosticPage(page, "<!doctype html><body style='margin:0;min-height:600px'></body>")
    // 照会のボタンが現れる前の押下は数えるだけ（2 回、8 件）
    for (let i = 0; i < 2; i++) await page.mouse.click(10, 10)
    await page.evaluate((html) => document.body.insertAdjacentHTML("beforeend", html), BUTTON_PAGE.replace(/^.*?<body[^>]*>|<\/body>$/g, ""))
    for (let i = 0; i < 4; i++) await page.getByTestId("password-verify-row").click()
    // PROFILE_RESENT_NOT_FOUND_TITLE の test の最後の断言（宣言の行 + RESENT_FINAL_FAILED_OFFSET）で失敗した場合だけ、tail を保存する
    const finalLine = 544 + RESENT_FINAL_FAILED_OFFSET
    const tail = await saved(page, { title: PROFILE_RESENT_NOT_FOUND_TITLE, line: 544, errors: [{ stack: `Error: x\n    at /w/preview/tests/pages-settings-profile.spec.ts:${finalLine}:7` }] })
    expect(tail.test).toMatchObject({ failedLine: finalLine, testLine: 544, offset: RESENT_FINAL_FAILED_OFFSET })
    expect(tail.added).toMatchObject({ armed: true, ignoredBeforeArmed: 8, droppedEntries: 4 })
    expect(tail.added.entries.map((e: { seq: number }) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(tail.added.tail.map((e: { seq: number }) => e.seq)).toEqual([9, 10, 11, 12, 13, 14, 15, 16])
    // PROFILE_RESENT_NOT_FOUND_TITLE の test の記録は、座標と事後の観測を持たない（version は 2 のまま。PR #64 のレビューの N2）
    expect(tail.version).toBe(2)
    expect(tail.added).not.toHaveProperty("postFailure")
    expect(tail.added.entries[0]).not.toHaveProperty("clientX")
    expect(tail).not.toHaveProperty("observation")
    // 別の行で失敗した場合は tail ではなく observation を保存する
    const other = await saved(page, { title: PROFILE_RESENT_NOT_FOUND_TITLE, line: 544, errors: [{ stack: "Error: x\n    at /w/preview/tests/pages-settings-profile.spec.ts:558:7" }] })
    expect(other.test.offset).toBe(14)
    expect(other.added).not.toHaveProperty("tail")
    expect(other.observation).toMatchObject({ result: "pending" })
  })
})

// 判定の関数の test。ページを使わないため、@webkit を付けない describe に置き、desktop の project だけで実行する（WebKit の lane に入らない。
// PR #90 のレビューの N1）
test.describe("profile: decision functions of the test-only diagnostic of the status query", () => {
  test("the targets are Linux WebKit and the exact titles of this file only", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "判定の関数だけを確かめるため、1 つの project で実行する")
    const { readFile } = await import("node:fs/promises")
    const source = await readFile(info.file, "utf8")
    for (const title of [PROFILE_STATUS_QUERY_TITLE, PROFILE_LATE_CHANGE_TITLE, PROFILE_RESENT_NOT_FOUND_TITLE]) {
      // 対象は題名の完全一致で選ぶ。題名を変えると診断が黙って止まるため、この spec に同じ題名の test が 1 件だけあることを確かめる
      expect(source.split(`test(${JSON.stringify(title)}, `).length - 1, title).toBe(1)
    }
    const at = (project: string, title: string) => ({ project: { name: project }, title })
    expect(isProfileStatusQueryTarget(at("webkit", PROFILE_STATUS_QUERY_TITLE), "linux")).toBe(true)
    expect(isProfileStatusQueryTarget(at("webkit", PROFILE_LATE_CHANGE_TITLE), "linux")).toBe(true)
    expect(isProfileStatusQueryTarget(at("webkit-mobile", PROFILE_STATUS_QUERY_TITLE), "linux")).toBe(true)
    expect(isProfileStatusQueryTarget(at("webkit-mobile", PROFILE_LATE_CHANGE_TITLE), "linux")).toBe(false)
    expect(isProfileStatusQueryTarget(at("webkit", PROFILE_RESENT_NOT_FOUND_TITLE), "linux")).toBe(false)
    expect(isProfileStatusQueryTarget(at("webkit", PROFILE_STATUS_QUERY_TITLE), "darwin")).toBe(false)
    expect(isProfileStatusQueryTarget(at("desktop", PROFILE_STATUS_QUERY_TITLE), "linux")).toBe(false)
    expect(isProfileStatusQueryTarget(at("webkit", `${PROFILE_STATUS_QUERY_TITLE} `), "linux")).toBe(false)
    expect(isResentNotFoundTarget(at("webkit-mobile", PROFILE_RESENT_NOT_FOUND_TITLE), "linux")).toBe(true)
    expect(isResentNotFoundTarget(at("webkit", PROFILE_RESENT_NOT_FOUND_TITLE), "linux")).toBe(false)
    expect(isResentNotFoundTarget(at("webkit-mobile", PROFILE_RESENT_NOT_FOUND_TITLE), "darwin")).toBe(false)
    // 保存は、対象で、結果が想定と違った場合だけ
    const result = (status: string, expectedStatus = "passed") => ({ ...at("webkit", PROFILE_STATUS_QUERY_TITLE), status, expectedStatus })
    expect(shouldSaveProfileStatusQuery(result("failed"), "linux")).toBe(true)
    expect(shouldSaveProfileStatusQuery(result("timedOut"), "linux")).toBe(true)
    expect(shouldSaveProfileStatusQuery(result("passed"), "linux")).toBe(false)
    expect(shouldSaveProfileStatusQuery(result("failed"), "darwin")).toBe(false)
    expect(shouldSaveResentNotFound({ ...at("webkit-mobile", PROFILE_RESENT_NOT_FOUND_TITLE), status: "failed", expectedStatus: "passed" }, "linux")).toBe(true)
    expect(shouldSaveResentNotFound({ ...at("webkit-mobile", PROFILE_RESENT_NOT_FOUND_TITLE), status: "passed", expectedStatus: "passed" }, "linux")).toBe(false)
  })

  test("the failed-line offsets point at the intended assertions of this file", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "判定の関数だけを確かめるため、1 つの project で実行する")
    // 判定は宣言の行からの差で行う。検品の行を足し引きしても差が対象の断言を指し続けることを、この spec の本文で確かめる（課題 40）
    const { readFile } = await import("node:fs/promises")
    const lines = (await readFile(info.file, "utf8")).split("\n")
    const declaration = (title: string) => lines.findIndex((line) => line.includes(`test(${JSON.stringify(title)}, `))
    const late = declaration(PROFILE_LATE_CHANGE_TITLE)
    const resent = declaration(PROFILE_RESENT_NOT_FOUND_TITLE)
    // 宣言が見つからない場合は、無関係な行を読まずに、その題名で失敗する
    expect(late, PROFILE_LATE_CHANGE_TITLE).toBeGreaterThanOrEqual(0)
    expect(resent, PROFILE_RESENT_NOT_FOUND_TITLE).toBeGreaterThanOrEqual(0)
    expect(lines[late + LATE_CHANGE_FAILED_OFFSET]).toContain(`getByTestId("password-status")).toHaveText("パスワードを変更しました")`)
    expect(lines[resent + RESENT_NOT_FOUND_FAILED_OFFSET]).toContain(`getByTestId("password-status")).toHaveText("パスワードは変更されていませんでした。もう一度変更できます。")`)
    // PROFILE_RESENT_NOT_FOUND_TITLE の test の最後の照会の断言は、その test の最後の行
    expect(lines[resent + RESENT_FINAL_FAILED_OFFSET]).toContain(`getByTestId("password-status")).toHaveText("パスワードを変更しました")`)
    expect(lines[resent + RESENT_FINAL_FAILED_OFFSET + 1]).toBe("  })")
  })

  test("the saved values are only known names and bounded numbers", ({}, info) => {
    test.skip(info.project.name !== "desktop", "判定の関数だけを確かめるため、1 つの project で実行する")
    const entry = { seq: 1, type: "pointerdown", phase: "capture", dt: 1.234, inButton: true, trusted: true, finite: true, buttonPresent: true, focus: "verify-button", category: "absent", buttonId: 1, statusId: null, statusQueries: null, heldStatus: null, clientX: 10.006, clientY: 20 }
    const post = { lastEventSeq: 3, sinceLastEventMs: 5, lastEventPoint: { clientX: 10, clientY: 20 }, buttonRect: null, pointKind: "no-button", scroll: { windowX: 0, windowY: 0, mainTop: null }, visualViewport: null }
    const sanitize = (added: Record<string, unknown>, platform = "linux") => sanitizeProfileStatusQuery({ addedPresent: true, added: { armed: true, ignored: 0, dropped: 0, entries: [entry], final: {}, document: { ms: 1, navigationType: "navigate" }, ...added } }, { title: PROFILE_STATUS_QUERY_TITLE, platform, status: "failed", expectedStatus: "passed" })
    expect(sanitize({ postFailure: post }).added.postFailure).toMatchObject({ observedAt: "after-event-during-failure-save", buttonRect: null, pointKind: "no-button" })
    // 知らない名前は null にする
    expect(sanitize({ postFailure: { ...post, pointKind: "elsewhere" } }).added.postFailure?.pointKind).toBeNull()
    for (const kind of ["button", "button-descendant", "outside-button", "non-element"]) expect(sanitize({ postFailure: { ...post, pointKind: kind } }).added.postFailure?.pointKind).toBe(kind)
    // hit test をしなかった場合（null）と、事後の観測そのものが失敗した場合（null）
    expect(sanitize({ postFailure: { ...post, pointKind: null } }).added.postFailure?.pointKind).toBeNull()
    expect(sanitize({ postFailure: null }).added.postFailure).toBeNull()
    // 事後の観測を持たない記録（PROFILE_RESENT_NOT_FOUND_TITLE の test）には key を作らない
    expect(sanitize({}).added).not.toHaveProperty("postFailure")
    // 上限を超えた entries は先頭の 12 件だけ。値の型と範囲が違うものは null
    const many = sanitize({ entries: Array.from({ length: 13 }, (_, i) => ({ ...entry, seq: i + 1 })) }).added.entries
    expect(many.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(many[0]).toMatchObject({ dt: 1.2, clientX: 10.01, clientY: 20 })
    const odd = sanitize({ entries: [{ ...entry, type: "pointerup", phase: "target", dt: -1, clientX: "10", clientY: Number.POSITIVE_INFINITY, focus: "input", seq: 1.5 }] }).added.entries[0]
    expect(odd).toMatchObject({ seq: null, type: null, phase: null, dt: null, clientX: null, clientY: null, focus: null })
    expect(sanitize({}, "aix").platform).toBe("other")
  })

  // 2 つの分類の関数を、CI の Linux の lane が保存した記録で確かめる（PR #90 のレビューの 5 章）。記録は artifact のファイルのままで、
  // run 48066685549 の "a late response of an earlier change …" [webkit]（当時の :465）と、run 48547963223 の
  // "an old 'not found' answer …" [webkit-mobile]（当時の :544）の profile-status-query-diagnostic.json である。
  // 記録の test.offset は保存した時点の行の差なので、現在の定数で置き換えて読む（spec の行が動いても、同じ断言での失敗として読む）
  async function ciRecord(file: string, name: string, offset: number) {
    const { readFile } = await import("node:fs/promises")
    const { dirname, join } = await import("node:path")
    const record = JSON.parse(await readFile(join(dirname(file), "profile-status-query-records", name), "utf8"))
    return { ...record, test: { ...record.test, offset } }
  }

  // 遅い応答の test の CI の記録（ci）と、その値を変えた 2 つの記録（clicked、queried）
  async function lateChangeRecords(file: string) {
    const { classification: stored, ...ci } = await ciRecord(file, "late-change-run-48066685549-webkit.json", LATE_CHANGE_FAILED_OFFSET)
    // 1. CI の記録の 3 か所を変える：離す操作と click の capture、bubble もボタンの中。click は届き、照会はない
    const clicked = structuredClone(ci)
    for (const e of clicked.added.entries.slice(1)) e.inButton = true
    // 2. 1 の記録の 6 か所を変える：click の bubble の時点と最後の読み取りで照会が 1 件、base の照会の件数が 1、
    //    変更の後の照会の要求が 1 件、最後の password-status は別の要素。最後の読み取り（added.final）と base.ui は同じ 1 回の読み取りなので、
    //    要素の連番は両方を変える（分類は base.ui を読まないため、この結果に要る最小の数は 5 か所。CI の記録からは 9 か所）
    const queried = structuredClone(clicked)
    queried.added.entries[3].statusQueries = 1
    queried.added.final.statusQueries = 1
    queried.added.final.statusId = 3
    queried.base.ui.statusId = 3
    queried.base.statusQueryCount = 1
    queried.base.requests.push({ seq: 13, kind: "operations.status", scope: "personal", executed: true, settled: true, aborted: false, failure: null, sameOperation: true })
    return { stored, ci, clicked, queried }
  }

  // 記録の複製に、変更を加えたもの（元の記録は変えない）
  function edited<T>(record: T, change: (r: T) => void): T {
    const r = structuredClone(record)
    change(r)
    return r
  }

  test("the late-change classifier gives the stored result for the CI record, and the other results for a few changed values", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "判定の関数だけを確かめるため、1 つの project で実行する")
    const { stored, ci, clicked, queried } = await lateChangeRecords(info.file)
    expect(stored).toEqual({ table: "late-change-observation", version: 1, result: "no-click-on-button", reason: "press-inside-click-outside" })
    expect(classifyLateChangeFailure(ci)).toEqual(stored)
    expect(classifyLateChangeFailure(clicked)).toEqual({ ...stored, result: "click-reached-no-query", reason: "status-element-same" })
    expect(classifyLateChangeFailure(queried)).toEqual({ ...stored, result: "query-sent-status-element-differs", reason: "replaced-after-click" })
    // 3 つの記録のそれぞれに矛盾を 1 つ加えると、名前を付けない（分類不能）
    const contradiction = (record: typeof ci, change: (r: typeof ci) => void) => classifyLateChangeFailure(edited(record, change))
    expect(contradiction(ci, (r) => { r.base.statusQueryCount = 1 })).toEqual({ ...stored, result: "unclassifiable", reason: "contradiction-query-without-click" })
    expect(contradiction(clicked, (r) => { r.base.statusQueryCount = 1 })).toEqual({ ...stored, result: "unclassifiable", reason: "contradiction-query-after-click" })
    expect(contradiction(queried, (r) => { r.added.final.statusId = 2; r.base.ui.statusId = 2 })).toEqual({ ...stored, result: "unclassifiable", reason: "contradiction-query-status-kept" })
    expect(contradiction(clicked, (r) => { r.added.entries[3].inButton = false })).toEqual({ ...stored, result: "unclassifiable", reason: "contradiction-click-target" })
    // 対象の断言でない行での失敗
    expect(classifyLateChangeFailure({ ...ci, test: { ...ci.test, offset: LATE_CHANGE_FAILED_OFFSET + 1 } })).toEqual({ ...stored, result: "unclassifiable", reason: "failed-elsewhere" })
  })

  test("the late-change classifier gives each named reason for an edited CI record", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "判定の関数だけを確かめるため、1 つの project で実行する")
    const { stored, ci, clicked, queried } = await lateChangeRecords(info.file)
    // click の記録（capture と bubble）を除く。押下と離す操作の記録だけが残る
    const noClick = (r: typeof ci) => { r.added.entries = r.added.entries.slice(0, 2) }
    // [内容, 元の記録, 変更, 結果, 理由]。上の test の 3 つの名前と合わせて、名前の付く結果の 9 つの理由のすべて
    const cases: [string, typeof ci, (r: typeof ci) => void, string, string][] = [
      ["押下はボタンの中、click の記録がない", ci, noClick, "no-click-on-button", "press-inside-no-click"],
      ["押下も click もボタンの外", ci, (r) => { r.added.entries[0].inButton = false }, "no-click-on-button", "press-and-click-outside"],
      ["押下はボタンの外、click の記録がない", ci, (r) => { noClick(r); r.added.entries[0].inButton = false }, "no-click-on-button", "press-outside-no-click"],
      ["click の capture と bubble の間に password-status が別の要素", clicked, (r) => { r.added.entries[3].statusId = 3; r.added.final.statusId = 3; r.base.ui.statusId = 3 }, "click-reached-no-query", "status-element-changed-within-click"],
      ["click の後に password-status が別の要素", clicked, (r) => { r.added.final.statusId = 3; r.base.ui.statusId = 3 }, "click-reached-no-query", "status-element-replaced-after-click"],
      ["照会があり、click の capture と bubble の間に password-status が別の要素", queried, (r) => { r.added.entries[3].statusId = 3 }, "query-sent-status-element-differs", "changed-within-click-order-unknown"],
    ]
    for (const [name, record, change, result, reason] of cases) expect({ name, value: classifyLateChangeFailure(edited(record, change)) }).toEqual({ name, value: { ...stored, result, reason } })
  })

  test("the late-change classifier names no result when one guard does not hold on an edited CI record", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "判定の関数だけを確かめるため、1 つの project で実行する")
    const { stored, ci, clicked, queried } = await lateChangeRecords(info.file)
    // [内容, 元の記録, 変更, 理由]。上の test の 5 つと合わせて、分類不能の 36 の理由のすべて。35 のうち 29 は、成り立たない確認が 1 つだけで
    // ある。残りの 6 は、後の確認も成り立たない（その確認を除くと、理由が次に変わる。PR #98 の差分のレビューの S3）：click の bubble の後に
    // 2 件目の照会（query-operation-mismatch）、照会のボタンの前の記録が 0 件と pointerdown の件数がない（press-count-mismatch）、mouseup の
    // 記録がないと click の bubble の記録がない（event-order-mismatch）、最後の照会の件数が少ない（query-count-mismatch）
    // その確認を除くと、多くの記録は名前の付く結果になる（たとえば、最後の画面が not-applied の記録が no-click-on-button。PR #98 の独立レビューの 2 と 4）
    const cases: [string, typeof ci, (r: typeof ci) => void, string][] = [
      // 最後の画面が、最初の不明の文でない（誤った結果の表示を含む。製品の側の失敗の証拠）
      ["最後の画面が not-applied", ci, (r) => { r.added.final.category = "not-applied"; r.base.ui.category = "not-applied" }, "final-not-initial-unknown"],
      ["click が届いた記録で、最後の画面が changed", clicked, (r) => { r.added.final.category = "changed"; r.base.ui.category = "changed" }, "final-not-initial-unknown"],
      // 手順の前提
      ["変更の要求が実行されていない", ci, (r) => { r.base.requests[1].executed = false }, "precondition-held-change-mismatch"],
      ["journal がない", ci, (r) => { r.base.journal = { state: "none", scopeMatches: null, userMatches: null, kindMatches: null } }, "precondition-journal-mismatch"],
      ["押下の時点で照会が 1 件", queried, (r) => { for (const e of r.added.entries.slice(0, 3)) e.statusQueries = 1 }, "precondition-query-before-click"],
      ["click の capture の時点で照会が 1 件", queried, (r) => { r.added.entries[2].statusQueries = 1 }, "precondition-query-before-click"],
      // 照会の記録
      ["最後と base の照会の件数が 2 で、照会の要求は 1 件", queried, (r) => { r.added.final.statusQueries = 2; r.base.statusQueryCount = 2 }, "query-count-mismatch"],
      ["click の bubble の後に 2 件目の照会", queried, (r) => { r.added.final.statusQueries = 2; r.base.statusQueryCount = 2; r.base.requests.push({ ...r.base.requests[2], seq: 14 }) }, "query-count-mismatch"],
      ["照会の要求が別の操作を指す", queried, (r) => { r.base.requests[2].sameOperation = false }, "query-operation-mismatch"],
      ["照会の要求の通し番号が、変更の要求より小さい", queried, (r) => { r.base.requests[2].seq = 10 }, "query-seq-not-after-change"],
      // 押した要素・離した要素と、click の対象が合わない
      ["押下はボタンの外、click は中", clicked, (r) => { r.added.entries[0].inButton = false }, "contradiction-press-outside-click-inside"],
      ["離す操作はボタンの外、click は中", clicked, (r) => { r.added.entries[1].inButton = false }, "contradiction-release-outside-click-inside"],
      ["押下と離す操作はボタンの中、click は外", ci, (r) => { r.added.entries[1].inButton = true }, "contradiction-press-release-inside-click-outside"],
      // 記録の欠落と連続性
      ["失敗が 2 件", ci, (r) => { r.test.errors = 2 }, "precondition-error-count"],
      ["ページの読み取りの失敗", ci, (r) => { r.read.ok = false }, "read-failed"],
      ["文書の再読み込み", ci, (r) => { r.added.document.navigationType = "reload" }, "document-replaced"],
      ["照会のボタンの前の記録が 0 件", ci, (r) => { r.added.ignoredBeforeArmed = 0 }, "document-replaced"],
      ["pointerdown が 4 件", ci, (r) => { r.base.pointerDownCount = 4 }, "press-count-mismatch"],
      ["mouseup の記録がない", ci, (r) => { r.added.entries.splice(1, 1) }, "mouseup-missing"],
      ["click の capture が mouseup の前", ci, (r) => { const [press, up, capture, bubble] = r.added.entries; r.added.entries = [press, capture, up, bubble] }, "event-order-mismatch"],
      ["最後の照会の件数が、click の bubble の時点より少ない", clicked, (r) => { r.added.entries[3].statusQueries = 1; r.base.statusQueryCount = 1 }, "query-count-decreased"],
      ["要求の一覧が上限の 20 件", ci, (r) => { r.base.requests = [...Array.from({ length: 18 }, (_, i) => ({ ...r.base.requests[0], seq: i + 1 })), ...r.base.requests] }, "requests-truncated"],
      ["捨てた記録が 1 件", ci, (r) => { r.added.droppedEntries = 1 }, "entries-dropped"],
      ["2 つ目の記録器がない", ci, (r) => { r.base.recorderPresent = false }, "recorder-missing"],
      ["照会のボタンの後の記録が始まっていない", ci, (r) => { r.added.armed = false }, "no-entry-after-button"],
      ["変更の要求が 2 件と数えた", ci, (r) => { r.base.changeCount = 2 }, "precondition-change-count"],
      ["pointerdown の件数がない", ci, (r) => { r.base.pointerDownCount = null }, "values-missing"],
      ["pointerdown の記録がない", ci, (r) => { r.added.entries.shift() }, "no-pointerdown"],
      ["pointerdown の前に mouseup の記録", ci, (r) => { const [press, up, ...rest] = r.added.entries; r.added.entries = [up, press, ...rest] }, "entries-before-press"],
      ["pointerdown の記録が 2 件", ci, (r) => { r.added.entries.push({ ...r.added.entries[0], seq: 5 }) }, "extra-press"],
      ["信頼されない event", ci, (r) => { r.added.entries[2].trusted = false }, "untrusted-event"],
      ["mouseup の記録が 2 件", ci, (r) => { r.added.entries.splice(2, 0, { ...r.added.entries[1] }) }, "multiple-mouseups"],
      ["click の capture の記録が 2 件", ci, (r) => { r.added.entries.push({ ...r.added.entries[2] }) }, "multiple-clicks"],
      ["click の capture の記録がない", ci, (r) => { r.added.entries.splice(2, 1) }, "click-capture-missing"],
      ["click の bubble の記録がない", ci, (r) => { r.added.entries.splice(3, 1) }, "bubble-missing"],
    ]
    for (const [name, record, change, reason] of cases) expect({ name, value: classifyLateChangeFailure(edited(record, change)) }).toEqual({ name, value: { ...stored, result: "unclassifiable", reason } })
  })

  // 再送の test の CI の記録（ci）と、recorded の条件をすべて満たすように値を変えた記録（recorded。CI の記録から 16 か所）。
  // recorded の値の各欄は、隣の記録の時点の欄と違う値にする。別の時点の値を読む誤りで、値が変わる（PR #98 の差分のレビューの S2）
  async function resentRecords(file: string) {
    const { observation: stored, ...ci } = await ciRecord(file, "resent-run-48547963223-webkit-mobile.json", RESENT_NOT_FOUND_FAILED_OFFSET)
    const recorded = structuredClone(ci)
    // 離す操作と click の capture、bubble もボタンの中
    for (const e of recorded.added.entries.slice(1)) e.inButton = true
    // 2 つ目の記録器（:410 の初期化スクリプト）に、照会のボタンを対象にした click の capture と bubble が 1 件ずつ。ボタンと
    // password-status は、押下の記録と同じ要素。ms は記録器が click の時点の performance.now() を残す値で、この記録では 5581
    // （文書の ms 10626 − 最後の読み取りの dt 5085 + click の dt 40。run 48056074109 の記録の 4100 と 4104 も同じ計算に合う）。
    // bubble の時点の画面は、照会を送った click の実際の記録（run 48056074109 の seq 4）と同じ verifying
    const event = (phase: string, ms: number, category: string) => ({ phase, ms, buttonId: 1, statusId: 2, category, connected: true, disabled: false, trusted: true })
    recorded.base.events = [event("verify-capture", 5581, "initial-unknown"), event("verify-bubble", 5581, "verifying")]
    // click の bubble の時点で照会が 2 件、画面は verifying（capture の時点と違う値にする）
    recorded.added.entries[3].statusQueries = 2
    recorded.added.entries[3].category = "verifying"
    // 最後の読み取りと base では照会が 3 件（bubble の時点と違う値にする）。要求の一覧にも 2 件目と 3 件目がある
    recorded.added.final.statusQueries = 3
    recorded.base.statusQueryCount = 3
    const query = (seq: number) => ({ seq, kind: "operations.status", scope: "personal", executed: true, settled: true, aborted: false, failure: null, sameOperation: true })
    recorded.base.requests.push(query(14), query(15))
    // 最後の読み取り（最後の読み取りと base.ui は同じ 1 回の読み取り）：ボタンと password-status は、どちらも押下の時点と別の要素で、
    // 画面は post-unknown（押下と bubble の時点と違う値にする）。要素の連番は初めて見た順に付き、1 回の読み取りはボタンを先に見る
    // （reauth-failure-diagnostic.ts の ui()）。押下の 1 と 2 の後に作り直された 2 つは、ボタンが 3、password-status が 4 になる
    recorded.added.final.buttonId = 3
    recorded.base.ui.buttonId = 3
    recorded.added.final.statusId = 4
    recorded.base.ui.statusId = 4
    recorded.added.final.category = "post-unknown"
    recorded.base.ui.category = "post-unknown"
    return { stored, ci, recorded }
  }
  type ResentRecord = Awaited<ReturnType<typeof resentRecords>>["recorded"]
  // CI の記録の、対象の断言でない行での失敗（CI の記録の test と、理由の一覧の test が使う）
  const failedElsewhere = (ci: ResentRecord) => ({ ...ci, test: { ...ci.test, offset: RESENT_NOT_FOUND_FAILED_OFFSET + 1 } })
  // [内容, 変更, 理由]。recorded の記録の条件を 1 つだけ崩すと、判定保留で、理由はその 1 つ（最後の行は、click がないため 3 つ）。
  // recorded の test と、理由の一覧の test が使う
  const recordedBreaks: [string, (r: ResentRecord) => void, string[]][] = [
    ["離す操作と click がボタンの外", (r) => { for (const e of r.added.entries.slice(1)) e.inButton = false }, ["different-target"]],
    ["test の結果が timedOut", (r) => { r.test.status = "timedOut" }, ["test-status"]],
    ["失敗が 2 件", (r) => { r.test.errors = 2 }, ["error-count"]],
    ["journal がある", (r) => { r.base.journal = { state: "applied", scopeMatches: true, userMatches: true, kindMatches: true } }, ["precondition-journal"]],
    ["照会 Q1 が実行されていない", (r) => { r.base.requests[2].executed = false }, ["q1-state"]],
    ["click の bubble の時点で保留が 0 件", (r) => { r.added.entries[3].heldStatus = 0 }, ["held-count-changed"]],
    ["click の capture はボタンの中、bubble は外", (r) => { r.added.entries[3].inButton = false }, ["target-contradiction"]],
    ["押下の時点の画面が post-unknown", (r) => { r.added.entries[0].category = "post-unknown" }, ["precondition-screen"]],
    ["click の capture の時点で照会が 2 件", (r) => { r.added.entries[2].statusQueries = 2 }, ["query-before-click"]],
    ["押下と離す操作がボタンの外で、click の記録がない", (r) => { r.added.entries = r.added.entries.slice(0, 2); for (const e of r.added.entries) e.inButton = false }, ["click-not-recorded", "different-target", "second-recorder-mismatch"]],
  ]

  test("the resent observation gives the stored result for the CI record", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "判定の関数だけを確かめるため、1 つの project で実行する")
    const { stored, ci } = await resentRecords(info.file)
    // 押下の記録はボタンの外（different-target）。2 つ目の記録器の記録がない（second-recorder-count）
    expect(stored).toEqual({ table: "resent-query-press", version: 2, result: "pending", reasons: ["different-target", "second-recorder-count"] })
    expect(observeResentQueryPress(ci)).toEqual(stored)
    // 対象の断言でない行での失敗も、理由に加わる
    expect(observeResentQueryPress(failedElsewhere(ci)).reasons).toEqual(["failed-elsewhere", ...stored.reasons])
  })

  test("the resent observation is recorded only when every condition holds", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "判定の関数だけを確かめるため、1 つの project で実行する")
    const { recorded } = await resentRecords(info.file)
    // 値は、各記録の時点の件数（bubble の時点は capture の時点と、最後は bubble の時点と違う）、画面の分類（押下、bubble、最後で
    // すべて違う）、要素の連番の比較（ボタンと password-status は最後に別の要素）
    const value = {
      table: "resent-query-press", version: 2, result: "recorded", reasons: [],
      queries: { atPress: 1, atRelease: 1, atClickCapture: 1, atClickBubble: 2, atEnd: 3 },
      held: { atPress: 1, atEnd: 1 },
      screen: { atPress: "initial-unknown", atClickBubble: "verifying", atEnd: "post-unknown" },
      elements: { button: "different", status: "different" },
    }
    expect(observeResentQueryPress(recorded)).toEqual(value)
    // 要素の比較のほかの向き（PR #105 のレビューの S1）。最後の読み取り（final と base.ui）だけを変えた写しで、ほかの値は同じ。
    // 最後の読み取りで、ボタンと password-status が押下の時点と同じ要素（連番 1 と 2）
    expect(observeResentQueryPress(edited(recorded, (r) => { r.added.final.buttonId = 1; r.base.ui.buttonId = 1; r.added.final.statusId = 2; r.base.ui.statusId = 2 })))
      .toEqual({ ...value, elements: { button: "same", status: "same" } })
    // 最後の読み取りでボタンがない（querySelector が null を返し、連番も null になる）。password-status は作り直された要素のまま
    expect(observeResentQueryPress(edited(recorded, (r) => { r.added.final.buttonPresent = false; r.added.final.buttonId = null; r.base.ui.buttonId = null })))
      .toEqual({ ...value, elements: { button: "absent-at-end", status: "different" } })
    for (const [name, change, reasons] of recordedBreaks) expect({ name, value: observeResentQueryPress(edited(recorded, change)) }).toEqual({ name, value: { table: "resent-query-press", version: 2, result: "pending", reasons } })
  })

  test("each remaining pending reason of the resent observation is reached by one break of the recorded copy", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "判定の関数だけを確かめるため、1 つの project で実行する")
    const { ci, recorded } = await resentRecords(info.file)
    const query = (seq: number) => ({ seq, kind: "operations.status", scope: "personal", executed: true, settled: true, aborted: false, failure: null, sameOperation: true })
    // [内容, 変更, 理由]。上の 2 つの test が届かない 37 の理由（PR #98 の差分のレビューの 3 と S1。変更はレビューの tools/witness-resent.mts）。
    // 31 は、理由がその 1 つだけで、その確認を除くと recorded になる（たとえば、別の操作を指す照会や、押下の間に作り直されたボタンの
    // 記録が、完全で矛盾のない観測として recorded になる）。残りの 6 は、その確認を除いても判定保留のままである。そのうち 5 つは後の
    // 確認も成り立たず、理由が 2 つになる。mouseup-missing は、押下、離す操作、click の capture と bubble がそろわないため判定保留になる
    const cases: [string, (r: typeof recorded) => void, string[]][] = [
      // テストの結果、読み取り、記録器
      ["ページの読み取りの失敗", (r) => { r.read.ok = false }, ["read-failed"]],
      ["2 つ目の記録器がない", (r) => { r.base.recorderPresent = false }, ["recorder-missing"]],
      ["文書の再読み込み", (r) => { r.added.document.navigationType = "reload" }, ["document-continuity-unknown"]],
      ["照会のボタンの前の記録の件数がない", (r) => { r.added.ignoredBeforeArmed = null }, ["count-values-missing"]],
      // 要求と保留の一覧
      ["要求の一覧が上限の 20 件", (r) => { for (let seq = 16; seq <= 30; seq++) r.base.requests.push(query(seq)); r.base.statusQueryCount = 18; r.added.final.statusQueries = 18 }, ["list-truncated"]],
      ["要求の範囲がない", (r) => { r.base.requests[3].scope = null }, ["request-values-missing"]],
      ["要求の通し番号が増える順でない", (r) => { const [a, b, q1, q2, q3] = r.base.requests; r.base.requests = [a, b, q2, q1, q3] }, ["request-order"]],
      // 変更の要求の前提（製品の側の証拠：変更の要求が実行された）
      ["変更の要求が実行された", (r) => { r.base.requests[1].executed = true }, ["precondition-change"]],
      // 照会 Q1 と保留の対応
      ["照会の要求が一覧に 2 件", (r) => { r.base.requests.pop() }, ["query-list-count"]],
      ["照会の要求が別の操作を指す", (r) => { r.base.requests[3].sameOperation = false }, ["query-operation-mismatch"]],
      ["保留がない", (r) => { r.base.held = [] }, ["held-count", "final-read-inconsistent"]],
      ["保留が実行の前", (r) => { r.base.held[0].stage = "before-execute" }, ["held-mismatch"]],
      ["保留の通し番号の要求がない", (r) => { r.base.held[0].seq = 99 }, ["q1-not-found"]],
      ["保留と要求の範囲が違う", (r) => { r.base.held[0].scope = "workspace" }, ["held-request-mismatch"]],
      ["Q1 より小さい通し番号の照会", (r) => { const [a, b, q1, q2, q3] = r.base.requests; a.seq = 9; b.seq = 10; q2.seq = 11; r.base.requests = [a, b, q2, q1, q3] }, ["q1-not-first-query"]],
      ["Q1 が変更の要求より前", (r) => { const [a, b, q1, q2, q3] = r.base.requests; b.seq = 16; r.base.requests = [a, q1, q2, q3, b] }, ["q1-not-after-change"]],
      // 同じ文書の押下の件数
      ["pointerdown が 5 件", (r) => { r.base.pointerDownCount = 5 }, ["pointerdown-count"]],
      ["照会のボタンの前の記録が 11 件", (r) => { r.added.ignoredBeforeArmed = 11 }, ["records-before-button"]],
      // 照会のボタンの押下の記録（ボタンがない、作り直されたボタンや password-status は、製品の側の証拠）
      ["照会のボタンの後の記録が始まっていない", (r) => { r.added.armed = false }, ["no-entry-after-button"]],
      ["捨てた記録が 1 件", (r) => { r.added.droppedEntries = 1 }, ["entries-dropped"]],
      ["mouseup の画面の分類がない", (r) => { r.added.entries[1].category = null }, ["entry-values-missing"]],
      ["最初の記録が mouseup", (r) => { const [p, u, c, b] = r.added.entries; p.dt = 40; r.added.entries = [u, p, c, b].map((e, i) => ({ ...e, seq: i + 1 })) }, ["first-entry-not-pointerdown", "event-order"]],
      ["pointerdown の記録が 2 件", (r) => { r.added.entries.push({ ...r.added.entries[0], seq: 5, dt: 40 }) }, ["multiple-presses", "query-count-decreased"]],
      ["mouseup の記録がない", (r) => { r.added.entries.splice(1, 1); r.added.entries.forEach((e: { seq: number }, i: number) => { e.seq = i + 1 }) }, ["mouseup-missing"]],
      ["click の capture の記録がない", (r) => { r.added.entries.splice(2, 1); r.added.entries.forEach((e: { seq: number }, i: number) => { e.seq = i + 1 }) }, ["click-capture-missing", "second-recorder-mismatch"]],
      ["click の bubble の記録がない", (r) => { r.added.entries.splice(3, 1) }, ["click-bubble-missing", "second-recorder-mismatch"]],
      ["click の後に mouseup の bubble", (r) => { r.added.entries.push({ ...r.added.entries[1], type: "mouseup", phase: "bubble", seq: 5, dt: 40, statusQueries: 2 }) }, ["extra-events"]],
      ["mouseup の相対時刻が click より後", (r) => { r.added.entries[1].dt = 50 }, ["event-order"]],
      ["信頼されない mouseup", (r) => { r.added.entries[1].trusted = false }, ["untrusted-event"]],
      ["押下の座標が有限でない", (r) => { r.added.entries[0].finite = false }, ["coordinates-not-finite"]],
      ["押下の時点でボタンがない", (r) => { r.added.entries[0].buttonPresent = false }, ["button-absent"]],
      // 作り直された要素の連番は、押下の 1 と 2 の次の 3
      ["click の bubble の時点で別のボタン", (r) => { r.added.entries[3].buttonId = 3; r.base.events[1].buttonId = 3 }, ["button-element-changed"]],
      ["click の bubble の時点で別の password-status", (r) => { r.added.entries[3].statusId = 3; r.base.events[1].statusId = 3 }, ["status-element-changed"]],
      // 各記録の時点の照会の件数
      ["押下の時点で照会が 0 件", (r) => { for (const e of r.added.entries.slice(0, 3)) e.statusQueries = 0 }, ["precondition-q1-at-press"]],
      ["最後の照会の件数が 1 件", (r) => { r.added.final.statusQueries = 1; r.base.statusQueryCount = 1; r.base.requests.splice(3) }, ["query-count-decreased"]],
      // 最後の読み取り（2 回の読み取りが合わない画面は、製品の側の証拠）
      ["最後の読み取りのボタンの有無がない", (r) => { r.added.final.buttonPresent = null }, ["final-values-missing"]],
      ["base の最後の画面が changed", (r) => { r.base.ui.category = "changed" }, ["final-read-inconsistent"]],
    ]
    for (const [name, change, reasons] of cases) expect({ name, value: observeResentQueryPress(edited(recorded, change)) }).toEqual({ name, value: { table: "resent-query-press", version: 2, result: "pending", reasons } })
    // 3 つの test で、判定保留の 50 の理由のすべてに届く。届く理由は、この test の cases と recordedBreaks（上の test）の理由と、
    // CI の記録の test の 2 つの記録（CI の記録と failedElsewhere）の理由から求める
    const reached = new Set([...cases, ...recordedBreaks].flatMap(([, , reasons]) => reasons))
    for (const record of [ci, failedElsewhere(ci)]) for (const reason of observeResentQueryPress(record).reasons) reached.add(reason)
    expect([...RESENT_PENDING_REASONS].filter((reason) => !reached.has(reason))).toEqual([])
  })
})
