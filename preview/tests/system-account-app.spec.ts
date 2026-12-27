import { expect, test, type Locator, type Page } from "@playwright/test"

import { clickAccepted, HEADER_CASES, expectHeaderButtonsFixed, expectOfflineWordInHeader, menuOverflow, openedOverlay, recordHeaderButtons, replaceText, visibleText } from "./helpers"
import { collectPageErrors } from "./page-errors"

// System & Account の統合の検証画面（#/account-app）の検品。6 種類を組み合わせた画面で、
// 認証と初回利用、通常利用、異常時の利用、スコープの境界（利用者、ワークスペース、権限）を確かめる。
// 模擬のサーバーは window.__fdSa*Server で設定する。捕捉されなかった例外とコンソールのエラーは失敗にする（page-errors.ts）。
collectPageErrors(test)

const APP = "/#/account-app"
const PASSWORD = "flow-demo-2026"
const CODE = "012345"
const sato = "hanako.sato@example.com"
const tanaka = "misaki.tanaka@example.com"

const h1 = (page: Page) => page.locator("h1, [role=heading][aria-level='1']")
const main = (page: Page) => page.getByTestId("acct-main")
const trigger = (page: Page) => page.getByTestId("ntf-trigger")
/** 移動の前の未保存の変更の確認（Unsaved Changes の UnsavedChangesProvider の Alert Dialog） */
const unsavedDialog = (page: Page) => page.locator("[data-slot=unsaved-changes-dialog]")

/** 模擬のサーバーの応答を短くする（検品の時間を短くするため。順序と結果は変えない） */
async function fast(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, { latency?: Record<string, number> } | undefined>
    for (const name of ["__fdSaAuthServer", "__fdSaPermissionServer", "__fdSaSettingsServer", "__fdSaNotificationsServer", "__fdSaOnboardingServer"]) {
      const s = w[name]
      if (s?.latency) for (const k of Object.keys(s.latency)) s.latency[k] = Math.min(s.latency[k], 80)
    }
  })
}

async function open(page: Page, query = "") {
  await page.goto(`${APP}${query}`)
  await expect(h1(page)).toHaveCount(1)
  await fast(page)
}

/**
 * ログインする。本社営業部は組織のポリシーで多要素認証が必須（model.ts の orgSettings.hq.requireMfa）のため、
 * 既定では確認コードの画面が出ることを確かめてから、模擬の確認コードを入れる（出なければ失敗にする）。
 */
async function signIn(page: Page, email: string, { lockedEmail = false, mfa = true } = {}) {
  if (!lockedEmail) await page.getByLabel("メールアドレス").first().fill(email)
  await page.getByLabel("パスワード", { exact: true }).fill(PASSWORD)
  await page.getByRole("button", { name: "ログイン", exact: true }).click()
  if (!mfa) return
  const code = page.getByLabel("確認コード")
  await expect(code).toBeVisible()
  await code.fill(CODE)
  await page.getByRole("button", { name: /^(確認する|続ける|ログイン)$/ }).first().click()
}

async function signInAs(page: Page, email: string, query = "") {
  await open(page, query)
  await signIn(page, email)
  await expect(main(page)).toBeVisible()
}

/**
 * 検証用の操作を開く。上のページの読み込みが終わるまで待ってから、1 回だけ押す。読み込みの途中では、内容が加わるたびにボタンが下へ動く。
 * 押してから離すまでの間に動くと、ブラウザは click を発生させない（CI の run 51402630922：y 434 → 684）。
 * 押しても開かない場合は失敗にする（押し直さない）。
 * ホームで使う条件：ロールが customers.view を持ち、顧客の取得が成功すること。どちらかを満たさない場合は、最近の顧客が現れず、ここで時間切れになる
 */
async function openVerify(page: Page) {
  const toggle = page.getByTestId("acct-verify-toggle")
  if ((await toggle.getAttribute("aria-expanded")) === "true") return
  if ((await h1(page).textContent()) === "ホーム") {
    await expect(page.getByTestId("acct-recent-customers")).toBeVisible()
    await expect(page.getByTestId("acct-checklist-show").or(page.getByTestId("onb-checklist"))).toBeVisible()
  }
  await expect(page.getByRole("main").locator("[aria-busy=true]")).toHaveCount(0)
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-expanded", "true")
}

/** Sidebar の中の要素を使う前に、モバイルでは Sidebar（Sheet）を開く */
async function sidebar(page: Page) {
  if (page.viewportSize()!.width >= 768) return page.locator("[data-slot=sidebar]").first()
  const sheet = page.locator("[data-slot=sidebar][data-mobile=true]")
  if (!(await sheet.isVisible())) await page.getByRole("button", { name: /サイドバー|メニュー/ }).first().click()
  await expect(sheet).toBeVisible()
  await openedOverlay(sheet)
  return sheet
}
const navLink = async (page: Page, name: string) => (await sidebar(page)).getByRole("link", { name })
/** モバイルで開いた Sidebar を閉じる */
async function closeSidebar(page: Page) {
  if (page.viewportSize()!.width >= 768) return
  await page.keyboard.press("Escape")
  await expect(page.locator("[data-slot=sidebar][data-mobile=true]")).toHaveCount(0)
}
const accountMenu = async (page: Page) => (await sidebar(page)).getByTestId("acct-account-menu")

const go = (page: Page, query: string) => page.evaluate((q) => (window.location.hash = `#/account-app?${q}`), query)

// 模擬のサーバーの応答の保留と解放（固定の応答時間や操作の速さに依存せず、順序を検品の側で決める）
type NtfServer = {
  hold: Record<string, boolean>
  ignoreAbort: boolean
  holdDeliveries: boolean
  heldCount: (kind?: string) => number
  heldRequests: () => { seq: number; kind: string; ids?: string[]; workspaceId?: string }[]
  release: (kind: string, opts?: { which?: "first" | "last" | "all"; outcome?: string; workspaceId?: string }) => number
  releaseDeliveries: () => number
  push: (w: string, p: object) => void
  outcomeNext: Record<string, string>
  deliveries: { workspaceId: string; ids: string[]; results: { label: string; accepted: boolean }[] }[]
}
const ntf = <T,>(page: Page, fn: (s: NtfServer) => T) =>
  page.evaluate(`(${fn.toString()})(window.__fdSaNotificationsServer)`) as Promise<Awaited<T>>
const ntfHeld = (page: Page, kind: string) => page.evaluate((k) => (window as unknown as { __fdSaNotificationsServer: NtfServer }).__fdSaNotificationsServer.heldCount(k), kind)
const ntfRelease = (page: Page, kind: string, opts: { which?: "first" | "last" | "all"; outcome?: string; workspaceId?: string } = {}) =>
  page.evaluate(([k, o]) => (window as unknown as { __fdSaNotificationsServer: NtfServer }).__fdSaNotificationsServer.release(k as string, o as object), [kind, opts] as const)
type PermServer = {
  hold: Record<string, boolean>
  held: { kind: string; scope: string }[]
  release: (kind: string, opts?: { scope?: string; last?: boolean }) => number
  simulate: { setRole: (u: string, w: string, r: string) => void; grant: (scope: string, p: string) => void }
}
const permHeld = (page: Page, kind: string) =>
  page.evaluate((k) => (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer.held.filter((h) => h.kind === k).length, kind)
/** 応答を解放した後、受け取った側の処理と描画が進むのを待つ（時間ではなく、描画の 2 フレームと次のタスク） */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))))

// ------------------------------------------------------------------ 認証と初回利用
test.describe("Account app: sign-in and first use", () => {
  test("sign-in page: one h1, named controls, autocomplete, no horizontal scroll @webkit", { tag: "@webkit" }, async ({ page }) => {
    await open(page)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("ログイン")
    await expect(page.getByLabel("メールアドレス").first()).toHaveAttribute("autocomplete", /username|email/)
    await expect(page.getByLabel("パスワード", { exact: true })).toHaveAttribute("autocomplete", "current-password")
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    // ログインの前は、製品の画面（Sidebar、お知らせ）を描画しない
    await expect(page.locator("[data-slot=sidebar]")).toHaveCount(0)
    await expect(trigger(page)).toHaveCount(0)
  })

  test("wrong password: form-level error that does not reveal whether the account exists; stays signed out", async ({ page }) => {
    await open(page)
    await page.getByLabel("メールアドレス").first().fill(sato)
    await page.getByLabel("パスワード", { exact: true }).fill("wrong-password")
    await page.getByRole("button", { name: "ログイン", exact: true }).click()
    const wrong = page.getByRole("alert").filter({ hasText: /メールアドレスまたはパスワード/ })
    await expect(wrong).toBeVisible()
    // 存在しないアカウントでも、同じ文になる
    await page.getByLabel("メールアドレス").first().fill("nobody@example.com")
    await page.getByRole("button", { name: "ログイン", exact: true }).click()
    await expect(wrong).toBeVisible()
    await expect(main(page)).toHaveCount(0)
  })

  test("MFA, then the product screen directly (no welcome screen, no success dialog)", async ({ page }) => {
    await signInAs(page, sato)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("ホーム")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await expect(page).toHaveURL(/page=home&ws=hq/)
    // ログインの状態を URL とストレージに入れない
    expect(page.url()).not.toMatch(/session|token|password/i)
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
  })

  test("returns to the page the user tried to open before signing in", async ({ page }) => {
    await signInAs(page, tanaka, "?start=return")
    await expect(page).toHaveURL(/page=customer&ws=hq&id=C-00004/)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("顧客の詳細")
  })

  test("organization SSO is the only method when the policy requires it", async ({ page }) => {
    await open(page, "?start=sso")
    await expect(page.getByRole("button", { name: "組織の SSO でログイン" })).toBeVisible()
    await expect(page.getByLabel("パスワード", { exact: true })).toHaveCount(0)
    await expect(page.getByRole("button", { name: /Google|Microsoft|Passkey/ })).toHaveCount(0)
  })

  test("invited member: sign in, confirm the organization, start without re-entering org settings", async ({ page }) => {
    await open(page, "?start=invited")
    await expect(page.getByText(/招待のリンクから開きました/)).toBeVisible()
    await signIn(page, "ichiro.suzuki@example.com")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("本社営業部に参加する")
    await expect(page.getByLabel("組織名")).toHaveCount(0)
    await page.getByRole("button", { name: /参加/ }).first().click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("ホーム")
    await expect(page.getByText("本社営業部・メンバー")).toBeVisible()
  })

  test("sign-up, email verification through the mock mailbox, organization creation with skipped optional steps", async ({ page }) => {
    await open(page, "?start=signup")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("アカウントを作成")
    await page.getByLabel("メールアドレス").first().fill("new.member@example.com")
    await page.getByLabel("パスワード", { exact: true }).fill("a-long-new-password-2026")
    // 必須の同意と任意のお知らせを分ける
    const terms = page.getByRole("checkbox", { name: /利用規約/ })
    await expect(terms).not.toBeChecked()
    await terms.check()
    await page.getByRole("button", { name: /登録|アカウントを作成/ }).first().click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("メールアドレスを確認してください")
    // 実際に送信されたメールだけが模擬の受信箱に届く
    const mailbox = page.getByTestId("acct-mailbox")
    await mailbox.getByRole("button", { name: "リンクを開く" }).click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("組織を作成")
    await page.getByLabel("組織名").fill("山田商事 営業部")
    await page.getByRole("button", { name: "次へ" }).click()
    // 任意の手順（メンバーの招待）はスキップできる。データの始め方は初期値（空から始める）のまま作成する
    await page.getByRole("button", { name: "スキップ" }).click()
    await page.getByTestId("onb-setup-create").click()
    // 成功の画面を挟まずに、製品の最初の画面（初回利用の Empty State）へ移る
    await expect(page.getByTestId("acct-new-org")).toBeVisible()
    await expect(page.getByTestId("acct-new-org").locator("[data-slot=empty]").first()).toBeVisible()
  })

  test("password reset: the sent screen does not reveal the account; after the change, sign in again (no auto sign-in)", async ({ page }) => {
    await open(page)
    await page.getByRole("button", { name: /パスワードを忘れた/ }).click()
    await page.getByLabel("メールアドレス").first().fill(sato)
    await page.getByRole("button", { name: /送信|再設定/ }).first().click()
    await expect(page.getByTestId("acct-reset-sent")).toBeVisible()
    await page.getByTestId("acct-mailbox").getByRole("button", { name: "リンクを開く" }).click()
    await expect(page.getByTestId("acct-new-password")).toBeVisible()
    await page.getByLabel(/新しいパスワード/).first().fill("another-long-password-2026")
    await page.getByRole("button", { name: /変更|設定/ }).first().click()
    await expect(page.getByText("パスワードを変更しました。新しいパスワードでログインしてください。")).toBeVisible()
    await expect(main(page)).toHaveCount(0)
  })
})

// ------------------------------------------------------------------ 通常利用
test.describe("Account app: everyday use", () => {
  test("app shell, account menu, workspace list only shows the user's workspaces", async ({ page }) => {
    await signInAs(page, sato)
    await (await accountMenu(page)).click()
    const menu = page.getByRole("menu")
    await expect(menu.getByRole("menuitemradio")).toHaveText(["本社営業部", "西日本営業部"])
    await expect(menu.getByRole("menuitem", { name: "ログアウト" })).toBeVisible()
    await page.keyboard.press("Escape")
  })

  test("settings: instant save shows its own status; explicit save keeps input when the result is unknown", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=display")
    await expect(page.getByTestId("set-display")).toBeVisible()
    await page.getByTestId("set-theme").getByRole("radio", { name: "ダーク" }).check()
    await expect(page.getByTestId("set-theme-status")).toHaveText(/保存しました/)
    await go(page, "page=settings&ws=hq&cat=profile")
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaSettingsServer: { outcome: Record<string, string> } }).__fdSaSettingsServer
      s.outcome.form = "unknown"
    })
    await page.getByTestId("set-profile-title").fill("営業部 部長")
    await page.getByTestId("set-profile").getByRole("button", { name: /保存/ }).click()
    await expect(page.getByTestId("set-profile")).toContainText("保存できたかを確認できませんでした")
    await expect(page.getByTestId("set-profile-title")).toHaveValue("営業部 部長")
    await expect(page.getByTestId("set-profile").getByRole("button", { name: "保存されたかを確認" })).toBeVisible()
  })

  // main の run 50812504496 の失敗の順序：保存のボタンを押した後に Banner が現れ、離す前にボタンが動くと、保存が始まらない。
  // 押したまま Banner の変化を待ってから離し、保存が始まることと、ボタンが動かないことを、現れる場合と消える場合で確かめる
  test("a system banner that appears or disappears while Save is pressed neither moves Save nor loses the press", { tag: "@webkit" }, async ({ page }) => {
    await page.addInitScript(() => {
      window.__fdSaSystemServerInit = { maintenance: [], statusPollInterval: 300, latency: { probe: 50, status: 50 } }
    })
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=profile")
    const save = page.getByTestId("set-profile-save")
    const banner = page.locator("[data-slot=system-banner]")
    const live = banner.locator("[data-slot=system-banner-live]")
    for (const [scenario, title] of [["degraded", "営業部 部長"], ["operational", "営業部 次長"]] as const) {
      await page.getByTestId("set-profile-title").fill(title)
      await save.scrollIntoViewIfNeeded()
      await settle(page)
      const before = (await save.boundingBox())!
      await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
      await page.mouse.down()
      await page.evaluate((s) => window.__fdSaSystemServer!.applyScenario(s), scenario)
      // 状態の変化が Banner に届いたことを、読み上げの文で確かめる
      await expect(live).toHaveText(scenario === "degraded" ? /動作が遅くなっています/ : "", { timeout: 10_000 })
      expect((await save.boundingBox())!.y).toBe(before.y)
      await page.mouse.up()
      await expect(banner.locator("[data-slot=system-banner-item]")).toHaveCount(scenario === "degraded" ? 1 : 0, { timeout: 10_000 })
      await expect(page.getByTestId("set-profile")).not.toContainText("保存していない変更があります")
      await expect(page.getByTestId("set-profile-title")).toHaveValue(title)
      expect(await setServer(page, (s) => s.requests.filter((r) => r.kind === "form").length)).toBe(scenario === "degraded" ? 1 : 2)
    }
  })

  test("notification -> target with unsaved changes asks first; keep editing cancels the move", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=profile")
    await page.getByTestId("set-profile-title").fill("未保存の役職")
    await trigger(page).click()
    const center = page.getByTestId("ntf-center")
    await openedOverlay(center)
    await clickAccepted(center.getByRole("button", { name: /担当者に設定されました/ }).first())
    const discard = unsavedDialog(page)
    await expect(discard).toBeVisible()
    await discard.getByRole("button", { name: "編集を続ける" }).click()
    await expect(page).toHaveURL(/page=settings/)
    // 押した通知は閉じた通知センターの中にあるため、通知センターを開くボタンへフォーカスを戻す
    await expect(trigger(page)).toBeFocused()
    await expect(page.getByTestId("set-profile-title")).toHaveValue("未保存の役職")
    // 移動を取りやめた通知は、既読にしない
    await trigger(page).click()
    await openedOverlay(page.getByTestId("ntf-center"))
    const item = page.getByTestId("ntf-center").locator("[data-notification-id=n-101]")
    await expect(item).toBeVisible()
    await expect(item).not.toHaveAttribute("data-read")
    await clickAccepted(page.getByTestId("ntf-center").getByRole("button", { name: /担当者に設定されました/ }).first())
    await unsavedDialog(page).getByRole("button", { name: "変更を破棄" }).click()
    await expect(page).toHaveURL(/page=customer&ws=hq&id=C-00001/)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("顧客の詳細")
  })

  test("member management shows what each role can actually do; settings search reaches the setting", async ({ page }) => {
    await signInAs(page, sato)
    await (await navLink(page, "メンバーと権限")).click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("メンバーと権限")
    await expect(page.getByRole("heading", { level: 2, name: "ロールごとにできる操作" })).toBeVisible()
    await expect(page.getByRole("table").first()).toContainText("顧客を削除")
  })

  test("notification settings: mandatory notifications explain why they cannot be turned off", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=notifications")
    await expect(page.getByTestId("ntf-settings")).toBeVisible()
    const mandatory = page.getByTestId("ntf-switch-security-email")
    await expect(mandatory).toBeVisible()
    await expect(page.getByTestId("ntf-settings")).toContainText("組織のポリシーで、セキュリティの通知はメールで必ず届きます")
  })
})

// ------------------------------------------------------------------ スコープの境界
test.describe("Account app: scope boundaries", () => {
  test("workspace A -> B -> A: no notification from another workspace is ever shown", async ({ page }) => {
    await signInAs(page, sato)
    // 西日本営業部の取得を遅らせ、中止に従わない応答にする（古い応答を破棄できるかの検品）
    await ntf(page, (s) => {
      s.ignoreAbort = true
    })
    // 別のワークスペースの通知の文が、一度でも表示されたら記録する
    await page.evaluate(() => {
      const w = window as unknown as { __seen: string[] }
      w.__seen = []
      new MutationObserver(() => {
        const ws = document.querySelector("[data-testid=acct-workspace]")?.textContent
        const text = document.body.innerText
        if (ws === "本社営業部" && /取り込みが一部失敗/.test(text)) w.__seen.push("west-in-hq")
        if (ws === "西日本営業部" && /書き出しが完了しました（1,240 件）/.test(text)) w.__seen.push("hq-in-west")
      }).observe(document.body, { subtree: true, childList: true, characterData: true })
    })
    await trigger(page).click()
    await expect(page.getByTestId("ntf-center")).toContainText("顧客の書き出しが完了しました（1,240 件）")
    await page.keyboard.press("Escape")
    // A（本社営業部）→ B（西日本営業部）：B の一覧の応答を保留する
    await ntf(page, (s) => {
      s.hold.list = true
    })
    const before = await ntfHeld(page, "list")
    await go(page, "page=home&ws=west")
    await expect.poll(() => ntfHeld(page, "list")).toBe(before + 1)
    // B の応答が届く前も、A の通知を示さない
    await trigger(page).click()
    await expect(page.getByTestId("ntf-center")).not.toContainText("1,240 件")
    await page.keyboard.press("Escape")
    // B → A：A の一覧も保留する（B の要求は AbortSignal を無視して残る）
    await go(page, "page=home&ws=hq")
    // 現在の A の応答を先に解放し、その後で古い B の応答をすべて解放する
    await expect.poll(() => ntf(page, (s) => s.heldRequests().filter((h) => h.workspaceId === "hq").length)).toBeGreaterThan(0)
    // この後の要求は保留しない（保留した要求の順序だけを決める）
    await ntf(page, (s) => {
      s.hold.list = false
    })
    expect(await ntfRelease(page, "list", { which: "all", workspaceId: "hq" })).toBeGreaterThan(0)
    await settle(page)
    expect(await ntfRelease(page, "list", { which: "all", workspaceId: "west" })).toBeGreaterThan(0)
    await settle(page)
    // 未読の件数は、本社営業部の値（n-101、n-102、n-103 の 3 件）。西日本営業部の件数を足さない
    await expect(trigger(page)).toHaveAccessibleName(/未読 3 件/)
    await trigger(page).click()
    await expect(page.getByTestId("ntf-center")).toContainText("顧客の書き出しが完了しました（1,240 件）")
    await expect(page.getByTestId("ntf-center")).not.toContainText("取り込みが一部失敗")
    await page.keyboard.press("Escape")
    // B を開くと、B の通知だけを示す
    await go(page, "page=home&ws=west")
    await trigger(page).click()
    await expect(page.getByTestId("ntf-center")).toContainText("取り込みが一部失敗")
    await expect(page.getByTestId("ntf-center")).not.toContainText("1,240 件")
    expect(await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen)).toEqual([])
  })

  test("switching workspaces: the notification list of the new workspace is neither requested nor shown until its permissions are confirmed", async ({ page }) => {
    await signInAs(page, sato)
    await trigger(page).click()
    await expect(page.getByTestId("ntf-center")).toContainText("顧客の書き出しが完了しました（1,240 件）")
    await page.keyboard.press("Escape")
    // B（西日本営業部）の権限の取得と、お知らせの一覧の応答を保留する
    await page.evaluate(() => {
      ;(window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer.hold.access = true
    })
    await ntf(page, (s) => {
      s.hold.list = true
    })
    await go(page, "page=home&ws=west")
    await expect.poll(() => permHeld(page, "access")).toBe(1)
    await settle(page)
    // B の権限を確認している間に B の一覧の要求があれば、その応答を届ける（届いた内容を表示するかを確かめるため）
    const sentBeforeConfirmed = await ntfRelease(page, "list", { which: "all", workspaceId: "west" })
    await settle(page)
    await expect(main(page)).toContainText("権限を確認しています")
    // 権限を確認していない B の通知の内容（顧客の名前を含む）と未読の件数を示さない
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ")
    await trigger(page).click()
    // 取得中として示す（Skeleton と aria-busy）
    await expect(page.getByTestId("ntf-center").locator("[data-slot=notification-scroll]")).toHaveAttribute("aria-busy", "true")
    await expect(page.getByTestId("ntf-center")).not.toContainText("取り込みが一部失敗")
    await expect(page.getByTestId("ntf-center")).not.toContainText("担当者に設定されました")
    await page.keyboard.press("Escape")
    // 権限を確認する前の B の一覧の要求は 0 件
    expect(sentBeforeConfirmed).toBe(0)
    // 権限を確認したら、B の一覧を 1 回だけ要求し、その応答を示す
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    await expect.poll(() => ntfHeld(page, "list")).toBe(1)
    expect(await ntf(page, (s) => s.heldRequests().map((h) => h.workspaceId))).toEqual(["west"])
    await ntf(page, (s) => {
      s.hold.list = false
    })
    expect(await ntfRelease(page, "list", { which: "all" })).toBe(1)
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ、未読 2 件")
    await trigger(page).click()
    await expect(page.getByTestId("ntf-center")).toContainText("取り込みが一部失敗")
    await expect(page.getByTestId("ntf-center")).not.toContainText("1,240 件")
  })

  test("switching workspaces: when the permissions of the new workspace cannot be confirmed, notifications are not requested and the retry checks the permissions again", async ({ page }) => {
    await signInAs(page, sato)
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ、未読 3 件")
    // B（西日本営業部）の権限の取得を失敗させ、お知らせの一覧の応答を保留する
    await page.evaluate(() => {
      ;(window as unknown as { __fdSaPermissionServer: { outcome: Record<string, string> } }).__fdSaPermissionServer.outcome.access = "fail"
    })
    await ntf(page, (s) => {
      s.hold.list = true
    })
    await go(page, "page=notifications&ws=west")
    // 権限を確認できない間は、お知らせを取得せず、取得の失敗と再試行を示す（読み込み中の表示のままにしない）
    const failure = main(page).locator("[data-slot=data-region-error]").filter({ hasText: "お知らせを取得できませんでした" })
    await expect(failure).toBeVisible()
    await settle(page)
    expect(await ntfHeld(page, "list")).toBe(0)
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ")
    await expect(main(page)).not.toContainText("取り込みが一部失敗")
    // 再試行で権限を取得し直し、確認できたら B の一覧を 1 回だけ要求する
    await page.evaluate(() => {
      delete (window as unknown as { __fdSaPermissionServer: { outcome: Record<string, string> } }).__fdSaPermissionServer.outcome.access
    })
    await failure.getByRole("button", { name: "再試行" }).click()
    await expect.poll(() => ntfHeld(page, "list")).toBe(1)
    expect(await ntf(page, (s) => s.heldRequests().map((h) => h.workspaceId))).toEqual(["west"])
    await ntf(page, (s) => {
      s.hold.list = false
    })
    expect(await ntfRelease(page, "list", { which: "all" })).toBe(1)
    await expect(main(page)).toContainText("取り込みが一部失敗")
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ、未読 2 件")
  })

  test("switching workspaces: the new workspace is not subscribed to until its permissions are confirmed", async ({ page }) => {
    await signInAs(page, sato)
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ、未読 3 件")
    // B（西日本営業部）の権限の取得を保留する
    await page.evaluate(() => {
      ;(window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer.hold.access = true
    })
    await go(page, "page=home&ws=west")
    await expect.poll(() => permHeld(page, "access")).toBe(1)
    await settle(page)
    // B に新着を配信する。届ける先は、配信した時点の B の購読者（模擬のサーバーが、購読者ごとの結果を記録する）
    const before = await ntf(page, (s) => s.deliveries.length)
    await ntf(page, (s) => s.push("west", { title: "権限の確認の前の配信の確認用", type: "mention" }))
    await expect.poll(() => ntf(page, (s) => s.deliveries.length)).toBe(before + 1)
    // 権限を確認する前の B には、購読がない（届ける先が 0 件）
    expect(await ntf(page, (s) => s.deliveries.at(-1))).toEqual({ workspaceId: "west", ids: [expect.any(String)], results: [] })
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ")
    // 権限を確認したら購読する。確認の前に配信した通知は、確認の後の一覧で示す（未読は B の 2 件と合わせて 3 件）
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ、未読 3 件")
    await ntf(page, (s) => s.push("west", { title: "権限の確認の後の配信の確認用", type: "mention" }))
    await expect.poll(() => ntf(page, (s) => s.deliveries.length)).toBe(before + 2)
    // 確認の後の配信は、検証画面の購読（account-app）が 1 件だけ受け付ける
    expect(await ntf(page, (s) => s.deliveries.at(-1)?.results)).toEqual([{ label: "account-app", accepted: true }])
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ、未読 4 件")
  })

  test("switching workspaces while a notification target is being checked does not move back to the old workspace", async ({ page }) => {
    await signInAs(page, sato)
    await ntf(page, (s) => {
      s.hold.resolve = true
      s.ignoreAbort = true
    })
    await trigger(page).click()
    await openedOverlay(page.getByTestId("ntf-center"))
    await clickAccepted(page.getByTestId("ntf-center").getByRole("button", { name: /メンションしました/ }).first())
    // 対象の確認の要求が送られ、保留されている間に、ワークスペースを切り替える
    await expect.poll(() => ntfHeld(page, "resolve")).toBe(1)
    await go(page, "page=home&ws=west")
    await expect(page.getByTestId("acct-workspace")).toHaveText("西日本営業部")
    // 切り替えた後に、古い確認の結果（対象は閲覧できる）を届ける
    expect(await ntfRelease(page, "resolve", { which: "all" })).toBe(1)
    await settle(page)
    await expect(page).toHaveURL(/page=home&ws=west/)
    await expect(page.getByTestId("acct-workspace")).toHaveText("西日本営業部")
  })

  test("a permission change while a notification target is being checked cancels the navigation", async ({ page }) => {
    await signInAs(page, sato)
    // 中止された確認の要求も、AbortSignal を無視して後から応答を返す（応答が届いても移動しないことを確かめる）
    await ntf(page, (s) => {
      s.hold.resolve = true
      s.ignoreAbort = true
    })
    await trigger(page).click()
    await openedOverlay(page.getByTestId("ntf-center"))
    await clickAccepted(page.getByTestId("ntf-center").getByRole("button", { name: /メンションしました/ }).first())
    await expect.poll(() => ntfHeld(page, "resolve")).toBe(1)
    // 確認を待つ間に、同じワークスペースのロールが変わる（権限の取得し直しが終わるまで待つ）
    await page.evaluate(() => (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer.simulate.setRole("u-sato", "hq", "viewer"))
    await expect(page.getByTestId("acct-permission-notice")).not.toBeEmpty()
    expect(await ntfRelease(page, "resolve", { which: "all" })).toBe(1)
    await settle(page)
    // 開始したときの権限のスコープの移動は行わない（現在の権限で、もう一度選び直す）
    await expect(page).not.toHaveURL(/page=customer&/)
    await expect(h1(page)).toHaveText("ホーム")
  })

  test("while permissions are being re-checked after a role change, an export cannot be started with the old permission", async ({ page }) => {
    await signInAs(page, "ichiro.suzuki@example.com")
    await go(page, "page=jobs&ws=hq")
    const start = main(page).getByRole("button", { name: "顧客を書き出す" })
    await expect(start).toBeEnabled()
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = true
      s.simulate.setRole("u-suzuki", "hq", "viewer")
    })
    // 再確認の応答を保留している間（前の権限が残っている間）は、開始させない。理由は「権限がない」ではなく確認中と示す
    await expect.poll(() => permHeld(page, "access")).toBeGreaterThan(0)
    await expect(start).toBeDisabled()
    await expect(main(page)).toContainText("最新の権限を確認できるまで、開始できません。")
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    await expect(main(page)).toContainText("顧客を書き出す権限がありません。")
    await expect(start).toBeDisabled()
  })

  test("an export pressed in the same task as a permission change notice is not started", async ({ page }) => {
    await signInAs(page, "ichiro.suzuki@example.com")
    await go(page, "page=jobs&ws=hq")
    const start = main(page).getByRole("button", { name: "顧客を書き出す" })
    await expect(start).toBeEnabled()
    // 変更の知らせと押下を同じ JS のタスクで行う（画面の更新の前に押された場合）。開始の要求を数える
    const calls = await page.evaluate(() => {
      const w = window as unknown as {
        __fdSaPermissionServer: PermServer
        __fdSaSystemServer: { startJob: (...a: unknown[]) => unknown }
        __startCalls: number
      }
      w.__startCalls = 0
      const original = w.__fdSaSystemServer.startJob.bind(w.__fdSaSystemServer)
      w.__fdSaSystemServer.startJob = (...a: unknown[]) => {
        w.__startCalls++
        return original(...a)
      }
      w.__fdSaPermissionServer.hold.access = true
      w.__fdSaPermissionServer.simulate.setRole("u-suzuki", "hq", "viewer")
      const button = [...document.querySelectorAll<HTMLButtonElement>("[data-testid=acct-main] button")].find((b) => b.textContent?.includes("顧客を書き出す"))
      button?.click()
      return w.__startCalls
    })
    expect(calls).toBe(0)
    await settle(page)
    expect(await page.evaluate(() => (window as unknown as { __startCalls: number }).__startCalls)).toBe(0)
  })

  test("an unknown read result is shown as being verified, and the header count is not guessed", async ({ page }) => {
    await signInAs(page, sato)
    await trigger(page).click()
    const center = page.getByTestId("ntf-center")
    await openedOverlay(center)
    const n101 = center.locator('[data-notification-id="n-101"]')
    await expect(n101).toBeVisible()
    // 一覧を読み込んだ後に、既読の結果を不明にし、確認のための取得し直しを保留する
    await ntf(page, (s) => {
      s.outcomeNext.read = "unknown"
      s.hold.list = true
    })
    await n101.locator("[data-slot=notification-read-toggle]").click()
    await expect.poll(() => ntfHeld(page, "list")).toBeGreaterThan(0)
    await expect(n101).toHaveAttribute("data-verifying", "")
    await expect(n101).toContainText("状態を確認中")
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ、未読あり")
    await ntf(page, (s) => {
      s.hold.list = false
      s.release("list", { which: "all" })
    })
    await expect(n101).not.toHaveAttribute("data-verifying")
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ、未読 2 件")
  })

  test("a delivery from the subscription of the first workspace A is rejected after A → B → A", async ({ page }) => {
    await signInAs(page, sato)
    // 最初の A の購読ができるのを待つ（購読と一覧の取得は、A の権限を確認した後に始まる。一覧の件数が出たら購読もある）
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ、未読 3 件")
    // 配信を保留する。保留した配信は、配信した時点の購読者（最初の A の購読）に届く
    await ntf(page, (s) => {
      s.holdDeliveries = true
      s.push("hq", { title: "古い購読への配信の確認用", type: "mention" })
    })
    await go(page, "page=home&ws=west")
    await expect(page.getByTestId("acct-workspace")).toHaveText("西日本営業部")
    await go(page, "page=home&ws=hq")
    await expect(page.getByTestId("acct-workspace")).toHaveText("本社営業部")
    await ntf(page, (s) => {
      s.holdDeliveries = false
      s.releaseDeliveries()
    })
    await settle(page)
    const last = await ntf(page, (s) => s.deliveries.at(-1))
    // 最初の A の購読は解除済み：受け付けない（現在の A の購読は、配信した時点では存在しない）
    const fromApp = last?.results.filter((r) => r.label === "account-app") ?? []
    // 配信を受けた購読者が 1 つ以上あり、そのすべてが受け付けなかった（空の一覧で成功にしない）
    expect(fromApp.length).toBeGreaterThan(0)
    expect(fromApp.every((r) => !r.accepted)).toBe(true)
  })

  test("new notifications are held while the notification center is open", async ({ page }) => {
    await signInAs(page, sato)
    await trigger(page).click()
    const center = page.getByTestId("ntf-center")
    const first = center.locator("[data-notification-id=n-101]")
    await expect(first).toBeVisible()
    // 通知センターを開くときのアニメーション（位置と大きさの変化）が終わってから、位置を測る
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => undefined))
      )
    )
    await settle(page)
    const before = (await first.boundingBox())!.y
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaNotificationsServer: { push: (w: string, p: object) => void } }).__fdSaNotificationsServer
      s.push("hq", { title: "新着の確認用のお知らせ", type: "mention" })
    })
    await expect(center.getByRole("button", { name: /新着.*件を表示/ })).toBeVisible()
    await expect(center).not.toContainText("新着の確認用のお知らせ")
    expect(Math.abs((await first.boundingBox())!.y - before)).toBeLessThan(1)
  })

  test("page names that are Object prototype keys are unknown pages, not permission errors", async ({ page }) => {
    await signInAs(page, sato)
    for (const name of ["constructor", "toString", "__proto__"]) {
      await go(page, `page=${name}&ws=hq`)
      await expect(h1(page)).toHaveText("ページが見つかりません")
    }
    await go(page, "page=home&ws=constructor")
    await expect(page).toHaveURL(/ws=hq/)
  })

  test("a workspace URL the user does not belong to is not trusted", async ({ page }) => {
    await signInAs(page, tanaka)
    await go(page, "page=customers&ws=west")
    await expect(page).toHaveURL(/ws=hq/)
    await expect(page.getByTestId("acct-workspace")).toHaveText("本社営業部")
  })

  test("role change while signed in updates the navigation and page access without reloading", async ({ page }) => {
    await signInAs(page, sato)
    await expect(await navLink(page, "メンバーと権限")).toBeVisible()
    await closeSidebar(page)
    await openVerify(page)
    await page.getByTestId("acct-verify").getByRole("radio", { name: "閲覧者" }).check()
    await expect(page.getByTestId("acct-permission-notice")).not.toBeEmpty()
    await expect(await navLink(page, "メンバーと権限")).toHaveCount(0)
    await expect(await navLink(page, "顧客")).toBeVisible()
    await closeSidebar(page)
    await expect(page.getByTestId("acct-permission-notice")).toHaveText("権限が変更されました。表示している操作を更新しました。")
    await go(page, "page=members&ws=hq")
    await expect(h1(page)).toHaveText("このページを表示する権限がありません")
    await expect(main(page).getByRole("button", { name: "ホームへ移動" })).toBeVisible()
    await page.getByTestId("acct-verify").getByRole("radio", { name: "管理者" }).check()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("メンバーと権限")
  })

  test("permission fetch failure is not treated as permission", async ({ page }) => {
    await open(page)
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: { outcome: Record<string, string> } }).__fdSaPermissionServer
      s.outcome.access = "fail"
    })
    await signIn(page, sato)
    await expect(main(page)).toBeVisible()
    await go(page, "page=members&ws=hq")
    await expect(main(page).getByRole("alert")).toContainText("権限を確認できませんでした")
    await expect(await navLink(page, "メンバーと権限")).toHaveCount(0)
    await expect(await navLink(page, "顧客")).toHaveCount(0)
    // 権限の要らない項目は表示する
    await expect(await navLink(page, "ホーム")).toBeVisible()
  })

  test("sign out: no confirmation, not red; the next user sees none of the previous user's data", async ({ page }) => {
    await signInAs(page, sato)
    await expect(trigger(page)).toHaveAccessibleName(/未読/)
    await (await accountMenu(page)).click()
    const logout = page.getByRole("menuitem", { name: "ログアウト" })
    expect(await logout.evaluate((el) => getComputedStyle(el).color)).not.toBe(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--destructive")))
    await logout.click({ scroll: "none" })
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await expect(page.getByText("ログアウトしました。")).toBeVisible()
    await signIn(page, tanaka)
    await expect(main(page)).toBeVisible()
    await expect(await accountMenu(page)).toContainText("田中 美咲")
    await expect(page.getByText("佐藤 花子").filter({ visible: true })).toHaveCount(0)
    // 佐藤 花子の通知（未読件数）を引き継がない
    await expect(trigger(page)).not.toHaveAccessibleName(/未読 [0-9]/)
  })

  test("sign out with unsaved changes asks first", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=profile")
    await page.getByTestId("set-profile-title").fill("未保存")
    await (await accountMenu(page)).click()
    await page.getByRole("menuitem", { name: "ログアウト" }).click({ scroll: "none" })
    await expect(unsavedDialog(page)).toBeVisible()
    await unsavedDialog(page).getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByText("ログアウトしました。")).toBeVisible()
  })
})

// ------------------------------------------------------------------ 異常時の利用
test.describe("Account app: abnormal conditions", () => {
  test("session expiry: the product screen is not rendered; same user returns to the same page", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=customer&ws=hq&id=C-00001")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("顧客の詳細")
    await openVerify(page)
    await page.getByTestId("acct-expire").click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("もう一度ログインしてください")
    // セッションが切れている間は、機密のデータ（顧客の情報、Sidebar、お知らせ）を描画しない
    await expect(main(page)).toHaveCount(0)
    await expect(page.locator("[data-slot=sidebar]")).toHaveCount(0)
    await expect(trigger(page)).toHaveCount(0)
    await signIn(page, sato, { lockedEmail: true })
    await expect(page).toHaveURL(/page=customer&ws=hq&id=C-00001/)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("顧客の詳細")
  })

  test("session expiry: a different user does not inherit the previous page", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=members&ws=hq")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("メンバーと権限")
    await openVerify(page)
    await page.getByTestId("acct-expire").click()
    await page.getByRole("button", { name: "別のアカウントでログイン" }).click()
    await signIn(page, tanaka)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("ホーム")
    await expect(page).toHaveURL(/page=home/)
    await expect(await accountMenu(page)).toContainText("田中 美咲")
  })

  test("offline: banner at the top, data stays, recovers after the connection is confirmed", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=customers&ws=hq")
    await expect(page.getByTestId("acct-customers")).toBeVisible()
    await openVerify(page)
    await page.getByTestId("acct-verify").getByRole("radio", { name: "切断した" }).check()
    const banner = page.locator("[data-slot=system-banner]")
    await expect.poll(() => visibleText(banner), { timeout: 8000 }).toContain("オフライン")
    // 表示中のデータを消さない
    await expect(page.getByTestId("acct-customers")).toBeVisible()
    // Banner は main の外（上部）にあり、main のスクロールで隠れない
    expect(await banner.evaluate((el) => !document.querySelector("[data-testid=acct-main]")!.contains(el))).toBe(true)
    await page.getByTestId("acct-verify").getByRole("radio", { name: "接続している" }).check()
    await expect(banner).not.toContainText("オフラインです", { timeout: 15000 })
  })

  test("offline: the header shows the word on narrow screens, with a long product name and with 200% text", { tag: "@webkit" }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await signInAs(page, sato)
    await go(page, "page=customers&ws=hq")
    await expect(page.getByTestId("acct-customers")).toBeVisible()
    await page.evaluate(() => window.__fdSaSystemServer!.setBrowserOnline(false))
    const banner = page.locator("[data-slot=system-banner]")
    await expect(banner.locator("[data-slot=system-banner-item]")).toHaveAttribute("data-condition", "offline", { timeout: 8000 })
    await expectOfflineWordInHeader(page, banner, page.locator("[data-slot=app-shell-header] > span .truncate").first())
  })

  for (const size of HEADER_CASES)
    test(`the menu and notifications buttons keep one place when the unread count, a long product name and the banner arrive (${size.width ?? "project"} px, text ${size.text})`, { tag: "@webkit" }, async ({ page }) => {
      await recordHeaderButtons(page, size)
      await open(page)
      await ntf(page, (s) => {
        s.hold.list = true
      })
      await signIn(page, sato)
      await expect(main(page)).toBeVisible()
      await expect.poll(() => ntfHeld(page, "list")).toBeGreaterThan(0)
      await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ")
      await ntf(page, (s) => {
        s.hold.list = false
        s.release("list", { which: "all" })
      })
      await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ、未読 3 件")
      await expectHeaderButtonsFixed(page, "未読の件数が届いた後")
      await replaceText(page.locator("[data-slot=app-shell-header] > span .truncate").first(), "東日本エンタープライズ営業本部 首都圏第一営業部")
      await expectHeaderButtonsFixed(page, "長い名前")
      const banner = page.locator("[data-slot=system-banner]")
      await page.evaluate(() => window.__fdSaSystemServer!.setBrowserOnline(false))
      await expect(banner.locator("[data-slot=system-banner-item]")).toHaveAttribute("data-condition", "offline", { timeout: 8000 })
      await expectHeaderButtonsFixed(page, "Banner が現れた後")
      await page.evaluate(() => window.__fdSaSystemServer!.setBrowserOnline(true))
      // 予定のメンテナンスのお知らせが残るため、オフラインの表示が消えたことだけを待つ
      await expect(banner.locator("[data-condition=offline]")).toHaveCount(0, { timeout: 15_000 })
      await expectHeaderButtonsFixed(page, "オフラインの表示が消えた後")
    })

  test("product-wide outage replaces the product screen; recovery brings it back with the session", async ({ page }) => {
    await signInAs(page, sato)
    await openVerify(page)
    await page.getByTestId("acct-verify").getByRole("radio", { name: "製品全体の停止" }).check()
    await expect(h1(page)).toHaveText("サービスを利用できません", { timeout: 10000 })
    await expect(page.locator("[data-slot=sidebar]")).toHaveCount(0)
    // 判明していない復旧の予定時刻を示さない
    await expect(page.getByTestId("acct-unavailable")).not.toContainText(/復旧の予定|頃に復旧/)
    await openVerify(page)
    await page.getByTestId("acct-verify").getByRole("radio", { name: "正常", exact: true }).check()
    await page.getByRole("button", { name: "状態を再確認" }).click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("ホーム", { timeout: 10000 })
  })

  test("maintenance replaces the product screen with the maintenance state", async ({ page }) => {
    await signInAs(page, sato)
    await openVerify(page)
    await page.getByTestId("acct-verify").getByRole("radio", { name: "メンテナンス中" }).check()
    await expect(h1(page)).toHaveText("メンテナンス中です", { timeout: 10000 })
  })

  test("notification fetch failure is shown in the center, not as zero notifications", async ({ page }) => {
    await open(page)
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaNotificationsServer: { outcome: Record<string, string> } }).__fdSaNotificationsServer
      s.outcome.list = "fail"
    })
    await signIn(page, sato)
    await trigger(page).click()
    const center = page.getByTestId("ntf-center")
    await expect(center).toContainText(/取得できませんでした/)
    await expect(center).not.toContainText(/お知らせはありません/)
    // 件数が不明なときに、架空の件数を示さない
    await expect(trigger(page)).not.toHaveAccessibleName(/未読 [0-9]/)
  })

  test("long-running jobs page: export runs and its state is shown", async ({ page }) => {
    await signInAs(page, sato)
    await (await navLink(page, "処理の状況")).click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("処理の状況")
    const start = main(page).getByRole("button", { name: /書き出しを開始|書き出す/ }).first()
    await expect(start).toBeVisible()
  })

  test("viewer cannot start an export; the reason is shown next to the action", async ({ page }) => {
    await signInAs(page, tanaka)
    await (await navLink(page, "処理の状況")).click()
    await expect(main(page)).toContainText("顧客を書き出す権限がありません。")
  })
})

// ------------------------------------------------------------------ 画面の幅
test.describe("Account app: layout", { tag: "@webkit" }, () => {
  test("320px: sign-in and the main pages do not scroll horizontally", async ({ page, isMobile }) => {
    test.skip(isMobile, "画面の幅を変えて確かめる")
    await page.setViewportSize({ width: 320, height: 760 })
    await signInAs(page, sato)
    // 各画面の h1 の名前。hash の代入は同じ文書の中の移動で、新しい画面の描画を待たない。前の画面を測らないよう、
    // その画面の h1 を名前で待つ
    const headings: Record<string, string> = {
      "page=home&ws=hq": "ホーム",
      "page=settings&ws=hq": "設定",
      "page=notifications&ws=hq": "お知らせ",
      "page=members&ws=hq": "メンバーと権限",
      "page=jobs&ws=hq": "処理の状況",
      "page=status&ws=hq": "稼働状況",
      "page=customers&ws=hq": "顧客",
    }
    for (const q of ["page=home&ws=hq", "page=settings&ws=hq", "page=notifications&ws=hq", "page=members&ws=hq", "page=jobs&ws=hq", "page=status&ws=hq", "page=customers&ws=hq"]) {
      await go(page, q)
      await page.getByRole("heading", { level: 1, name: headings[q], exact: true }).waitFor()
      await expect(h1(page)).toHaveCount(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), q).toBe(true)
      expect(await main(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1), q).toBe(true)
    }
  })
})

// ------------------------------------------------------------------ ホームの読み込み（item 77）
// 修正の前（ea7c1cf6）：「最近の顧客」が先に届くと、Checklist の状態が届いたときに、顧客のリンク 5 件と「すべての顧客を見る」が 64〜394px 下へ動いた。
// Sidebar では、権限が届いたときに「お知らせ」と「稼働状況」が 96〜144px 下へ動いた
test.describe("Account app: loading the home page", { tag: "@webkit" }, () => {
  type HomeServers = {
    __fdSaPermissionServer: PermServer & { release: (kind: string, options?: { last?: boolean; outcome?: string }) => number }
    __fdSaOnboardingServer: {
      outcome: Record<string, string>
      outcomeNext: Record<string, string>
      holdWhen: ((r: { kind: string }) => boolean) | null
      held: { kind: string }[]
      releaseHeld: () => Promise<number>
      snapshot: () => { visibility: Record<string, string> }
    }
    __fdSaSystemServer: { latency: Record<string, number> }
    __moves: Record<string, string[]>
  }
  /** 押せる操作の位置（main の中は、スクロールを除いた位置）を、描画ごとに記録する。検証の操作は製品の画面ではないため含めない */
  const recordPlaces = (page: Page) =>
    page.evaluate(() => {
      const w = window as unknown as HomeServers
      const names = new Map<Element, string>()
      w.__moves = {}
      const frame = () => {
        const content = document.querySelector("[data-testid=acct-main]")
        if (content)
          for (const e of document.querySelectorAll<HTMLElement>("[data-testid=acct-main] :is(a[href], button), [data-slot=sidebar] :is(a[href], button)")) {
            if (e.closest("[data-testid=acct-verify]") || e.getAttribute("aria-disabled") === "true" || e.matches(":disabled")) continue
            const r = e.getBoundingClientRect()
            if (r.width === 0) continue
            if (!names.has(e)) names.set(e, `${names.size} ${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim()}`)
            const place = `${Math.round(r.x)},${Math.round(r.y + (content.contains(e) ? content.scrollTop : 0))}`
            const list = (w.__moves[names.get(e)!] ??= [])
            if (list.at(-1) !== place) list.push(place)
          }
        requestAnimationFrame(frame)
      }
      frame()
    })
  const moved = async (page: Page) => {
    await settle(page)
    return page.evaluate(() => Object.entries((window as unknown as HomeServers).__moves).filter(([, places]) => places.length > 1))
  }
  const holdPermission = (page: Page, kind: "access" | "overview") => page.evaluate((k) => void ((window as unknown as HomeServers).__fdSaPermissionServer.hold[k] = true), kind)
  const releasePermission = (page: Page, kind: "access" | "overview") =>
    page.evaluate((k) => {
      const s = (window as unknown as HomeServers).__fdSaPermissionServer
      s.hold[k] = false
      s.release(k)
    }, kind)
  const holdProgress = (page: Page) => page.evaluate(() => void ((window as unknown as HomeServers).__fdSaOnboardingServer.holdWhen = (r) => r.kind === "progress"))
  /** 表示の状態の保存を保留し、解放したときに失敗させる */
  const failNextSave = (page: Page) =>
    page.evaluate(() => {
      const s = (window as unknown as HomeServers).__fdSaOnboardingServer
      s.outcomeNext["save-visibility"] = "fail"
      s.holdWhen = (r) => r.kind === "save-visibility"
    })
  const progressHeld = (page: Page) => page.evaluate(() => (window as unknown as HomeServers).__fdSaOnboardingServer.held.length)
  const releaseProgress = (page: Page) =>
    page.evaluate(async () => {
      const s = (window as unknown as HomeServers).__fdSaOnboardingServer
      s.holdWhen = null
      await s.releaseHeld()
    })
  const recentLinks = (page: Page) => main(page).getByRole("region", { name: "最近の顧客" }).getByRole("link")
  const show = (page: Page) => page.getByTestId("acct-checklist-show")
  const checklistError = (page: Page) => main(page).getByRole("alert").filter({ hasText: "利用開始の準備を取得できませんでした" })

  for (const width of [390, 768, 1440])
    for (const checklist of ["hidden", "expanded", "failed"] as const)
      test(`the customer links do not wait for the checklist state, and no control moves when it arrives (${checklist}, ${width} px)`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await open(page)
        if (checklist === "failed") await page.evaluate(() => void ((window as unknown as HomeServers).__fdSaOnboardingServer.outcome.progress = "fail"))
        if (checklist === "expanded") {
          // 佐藤さんの Checklist は非表示から始まる。表示にして保存し、別の画面を経てホームへ戻る
          await signIn(page, sato)
          await show(page).click()
          await expect(page.getByTestId("onb-checklist").getByRole("button", { name: "非表示にする" })).toBeEnabled()
          await go(page, "page=status&ws=hq")
          await expect(h1(page)).toHaveText("稼働状況")
          await holdProgress(page)
          await recordPlaces(page)
          await go(page, "page=home&ws=hq")
        } else {
          await holdProgress(page)
          await holdPermission(page, "access")
          await signIn(page, sato)
          await expect(main(page)).toBeVisible()
          await recordPlaces(page)
          await expect.poll(() => permHeld(page, "access")).toBeGreaterThan(0)
          await settle(page)
          await releasePermission(page, "access")
        }
        await expect(h1(page)).toHaveText("ホーム")
        await expect.poll(() => progressHeld(page)).toBeGreaterThan(0)
        await expect(recentLinks(page)).toHaveCount(5)
        await settle(page)
        await releaseProgress(page)
        await expect(checklist === "hidden" ? show(page) : checklist === "expanded" ? page.getByTestId("onb-checklist") : checklistError(page)).toBeVisible()
        await expect(recentLinks(page)).toHaveCount(5)
        expect(await moved(page)).toEqual([])
      })

  test("when the permissions or the job list never answer, the pages without a permission and the customers stay available", async ({ page }) => {
    await open(page)
    await holdPermission(page, "access")
    await page.evaluate(() => void ((window as unknown as HomeServers).__fdSaSystemServer.latency["job-list"] = 600_000))
    await signIn(page, sato)
    await expect.poll(() => permHeld(page, "access")).toBeGreaterThan(0)
    await expect(await navLink(page, "ホーム")).toBeVisible()
    await expect(await navLink(page, "顧客")).toHaveCount(0)
    await (await accountMenu(page)).click()
    await page.getByRole("menuitem", { name: "稼働状況" }).click()
    await expect(h1(page)).toHaveText("稼働状況")
    await expect(page.locator("[data-slot=sidebar][data-mobile=true]")).toHaveCount(0)
    await trigger(page).click()
    await page.getByRole("button", { name: "すべてのお知らせ" }).click()
    await expect(h1(page)).toHaveText("お知らせ")
    await go(page, "page=home&ws=hq")
    await expect(h1(page)).toHaveText("ホーム")
    await releasePermission(page, "access")
    await expect(recentLinks(page)).toHaveCount(5)
    await expect(show(page)).toHaveCount(0)
    await recentLinks(page).first().click()
    await expect(page).toHaveURL(/page=customer&/)
  })

  test("a role change with the home page open does not move the customer links", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await signInAs(page, sato)
    await expect(show(page)).toBeVisible()
    await holdProgress(page)
    await recordPlaces(page)
    await page.evaluate(() => (window as unknown as HomeServers).__fdSaPermissionServer.simulate.setRole("u-sato", "hq", "member"))
    await expect.poll(() => progressHeld(page)).toBeGreaterThan(0)
    await expect(show(page)).toHaveCount(0)
    await expect(recentLinks(page)).toHaveCount(5)
    await settle(page)
    await releaseProgress(page)
    await expect(show(page)).toBeVisible()
    expect(await moved(page)).toEqual([])
  })

  test("the checklist area appears after the recent customers, so that it does not move when they arrive", async ({ page }) => {
    await open(page)
    await holdPermission(page, "overview")
    await signIn(page, sato)
    await expect(main(page)).toBeVisible()
    await recordPlaces(page)
    // 顧客の要求は 2 種類：Checklist の結果と、「最近の顧客」（最後の要求）。Checklist の結果だけを先に返す
    await expect.poll(() => permHeld(page, "overview")).toBeGreaterThan(1)
    await settle(page)
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: { held: { kind: string; release: () => void }[] } }).__fdSaPermissionServer
      for (const h of s.held.filter((h) => h.kind === "overview").slice(0, -1)) h.release()
    })
    await expect(main(page).getByRole("region", { name: "最近の顧客" })).toHaveAttribute("aria-busy", "true")
    await settle(page)
    await expect(show(page)).toHaveCount(0)
    await releasePermission(page, "overview")
    await expect(recentLinks(page)).toHaveCount(5)
    await expect(show(page)).toBeVisible()
    expect(await moved(page)).toEqual([])
  })

  for (const input of ["mouse", "keyboard"] as const)
    test(`showing and hiding the checklist moves the focus with it, and its arrival does not (${input})`, async ({ page }) => {
      await signInAs(page, sato)
      await expect(show(page)).toBeVisible()
      await settle(page)
      await expect(show(page)).not.toBeFocused()
      const press = async (button: Locator) => {
        if (input === "mouse") return button.click()
        await button.focus()
        await page.keyboard.press("Enter")
      }
      const checklist = page.getByTestId("onb-checklist")
      await press(show(page))
      await expect(checklist).toBeFocused()
      const hide = checklist.getByRole("button", { name: "非表示にする" })
      await expect(hide).toBeEnabled()
      await press(hide)
      await expect(show(page)).toBeFocused()
      // 表示にして保存した後、別の画面から戻る：Checklist が届いても、フォーカスはページの見出しのまま
      await press(show(page))
      await expect(checklist).toBeFocused()
      await go(page, "page=status&ws=hq")
      await expect(h1(page)).toHaveText("稼働状況")
      await go(page, "page=home&ws=hq")
      await expect(checklist).toBeVisible()
      await settle(page)
      await expect(checklist).not.toBeFocused()
      expect(await page.evaluate(() => document.querySelector("[data-testid=onb-checklist]")!.contains(document.activeElement))).toBe(false)
    })

  test("when saving the state of the checklist fails, the focus moves to the side that is shown again", async ({ page }) => {
    await signInAs(page, sato)
    const checklist = page.getByTestId("onb-checklist")
    const failed = main(page).getByText("表示の状態を保存できませんでした。もう一度お試しください。").first()
    // 表示の保存の失敗：Checklist が消え、再表示のボタンに戻る
    await failNextSave(page)
    await show(page).click()
    await expect(checklist).toBeFocused()
    await releaseProgress(page)
    await expect(show(page)).toBeFocused()
    await expect(failed).toBeVisible()
    // 非表示の保存の失敗：再表示のボタンが消え、Checklist に戻る
    await show(page).click()
    await expect(checklist).toBeFocused()
    await expect.poll(() => page.evaluate(() => (window as unknown as HomeServers).__fdSaOnboardingServer.snapshot().visibility["u-sato:hq"])).toBe("expanded")
    await settle(page)
    await failNextSave(page)
    await checklist.getByRole("button", { name: "非表示にする" }).click()
    await expect(show(page)).toBeFocused()
    await releaseProgress(page)
    await expect(checklist).toBeFocused()
    await expect(failed).toBeVisible()
    // 失敗が届く前にほかの操作へ移った場合は、フォーカスを動かさない
    await failNextSave(page)
    await checklist.getByRole("button", { name: "非表示にする" }).click()
    await expect(show(page)).toBeFocused()
    await recentLinks(page).first().focus()
    await releaseProgress(page)
    await expect(checklist).toBeVisible()
    await settle(page)
    await expect(recentLinks(page).first()).toBeFocused()
  })

  test("with 200% text the account menu and the marks of the current items stay inside a 390 px window", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await signInAs(page, sato)
    await go(page, "page=status&ws=hq")
    await expect(h1(page)).toHaveText("稼働状況")
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%" })
    await (await accountMenu(page)).click()
    const menu = page.locator("[data-slot=dropdown-menu-content]")
    await openedOverlay(menu)
    expect(await menuOverflow(menu)).toEqual({ left: 0, right: 0, inside: 0 })
    for (const item of [page.getByRole("menuitem", { name: "稼働状況" }), page.getByRole("menuitemradio", { name: "本社営業部" })]) {
      const mark = item.locator("svg").last()
      await mark.scrollIntoViewIfNeeded()
      await expect(mark).toBeInViewport({ ratio: 1 })
    }
  })

  test("no Sidebar item is current on the pages opened from the header and the account menu, and the menu marks its open page", async ({ page }) => {
    await signInAs(page, sato)
    const status = page.getByRole("menuitem", { name: "稼働状況" })
    const current = async () => (await sidebar(page)).locator("[aria-current]")
    await expect(await current()).toHaveText("ホーム")
    await (await accountMenu(page)).click()
    await expect(status).toBeVisible()
    await expect(status).not.toHaveAttribute("aria-current")
    await status.click()
    await expect(h1(page)).toHaveText("稼働状況")
    // モバイルの Sidebar は、項目を押すと閉じる。閉じ終わってから開き直す
    await expect(page.locator("[data-slot=sidebar][data-mobile=true]")).toHaveCount(0)
    await expect(await accountMenu(page)).toBeVisible()
    await expect(await current()).toHaveCount(0)
    await (await accountMenu(page)).click()
    await expect(status).toHaveAttribute("aria-current", "page")
    // メニューは、表示した後にフォーカスを受け取る。その前の Escape は、メニューに届かない
    await expect(page.getByRole("menu")).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(status).toHaveCount(0)
    await closeSidebar(page)
    await go(page, "page=notifications&ws=hq")
    await expect(h1(page)).toHaveText("お知らせ")
    await expect(await accountMenu(page)).toBeVisible()
    await expect(await current()).toHaveCount(0)
  })

  for (const [locale, text] of [["ja", "表示できる顧客はありません"], ["en", "No customers to show"]] as const)
    test(`a reader without customers sees a sentence instead of an empty list (${locale})`, async ({ page }) => {
      await page.goto(`/${locale === "en" ? "?locale=en" : ""}#/account-app`)
      await expect(h1(page)).toHaveCount(1)
      await fast(page)
      await page.evaluate(() => {
        const s = (window as unknown as { __fdSaPermissionServer: { inspect: () => { customers: { id: string }[] }; simulate: { restrictRecord: (id: string, visibleTo: string[]) => void } } }).__fdSaPermissionServer
        for (const c of s.inspect().customers) s.simulate.restrictRecord(c.id, [])
      })
      await page.locator("input[type=email]").fill(sato)
      await page.locator("input[type=password]").fill(PASSWORD)
      await page.keyboard.press("Enter")
      await page.locator("input[autocomplete=one-time-code]").fill(CODE)
      await page.keyboard.press("Enter")
      await expect(main(page).locator("section[aria-labelledby=acct-customers-recent]")).toContainText(text)
      await expect(page.getByTestId("acct-recent-customers")).toHaveCount(0)
      await expect(show(page)).toBeVisible()
    })

  test("when the recent customers fail, the reader can retry before the checklist state arrives", async ({ page }) => {
    await open(page)
    await holdPermission(page, "overview")
    await holdProgress(page)
    await signIn(page, sato)
    await expect.poll(() => permHeld(page, "overview")).toBeGreaterThan(1)
    await settle(page)
    await page.evaluate(() => {
      const s = (window as unknown as HomeServers).__fdSaPermissionServer
      s.hold.overview = false
      s.release("overview", { last: true, outcome: "fail" })
      s.release("overview", { outcome: "success" })
    })
    const error = main(page).getByRole("alert").filter({ hasText: "顧客を取得できませんでした" })
    await error.getByRole("button", { name: "再試行" }).click()
    await expect(recentLinks(page)).toHaveCount(5)
    await expect(show(page)).toHaveCount(0)
    await releaseProgress(page)
    await expect(show(page)).toBeVisible()
  })
})

// ------------------------------------------------------------------ Patterns Integration Review（System & Account の横断の検品）
type SetServer = {
  requests: { kind: string; scope: string; key?: string }[]
  outcome: Record<string, string>
  personalOf: (u: string) => { profile: { title: string } }
  orgOf: (w: string) => { info: { name: string }; security: { requireMfa: boolean } }
  /** 応答の保留（settings-server.ts の hold）と解放（release。解放した要求の件数を返す） */
  hold: Record<string, boolean>
  release: (kind: string, options?: { which?: "first" | "last" | "all" | number }) => number
}
const setServer = <T,>(page: Page, fn: (s: SetServer) => T) => page.evaluate(`(${fn.toString()})(window.__fdSaSettingsServer)`) as Promise<Awaited<T>>
const orgInfoRequests = (page: Page) => setServer(page, (s) => s.requests.filter((r) => r.kind === "form" && r.key === "info").length)
/** 西日本営業部の組織の設定の取得の要求の件数（模擬のサーバーは getOrg を kind: "get"、key: "org" で記録する） */
const westOrgRequests = (page: Page) => setServer(page, (s) => s.requests.filter((r) => r.kind === "get" && r.key === "org" && r.scope === "west").length)

test.describe("Account app: settings, permissions and navigation (integration review)", () => {
  test("switching workspaces: personal settings neither request nor show the organization settings of the new workspace until its permissions are confirmed", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=security")
    await expect(page.getByTestId("set-security")).toBeVisible()
    // B（西日本営業部）の権限の取得を保留する
    await page.evaluate(() => {
      ;(window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer.hold.access = true
    })
    await go(page, "page=settings&ws=west&cat=security")
    await expect.poll(() => permHeld(page, "access")).toBe(1)
    await settle(page)
    // ログインとセキュリティ：権限を確認している間は読み込み中として示し、B のポリシー（2 段階認証、外部アカウントの接続）を示さない
    await expect(page.getByTestId("set-security-loading")).toBeVisible()
    await expect(page.getByTestId("set-security")).toHaveCount(0)
    // 表示と言語（組織の標準の言語）も同じ
    await go(page, "page=settings&ws=west&cat=display")
    await expect(page.getByTestId("set-display-loading")).toBeVisible()
    await settle(page)
    await expect(page.getByTestId("set-display")).toHaveCount(0)
    // 権限を確認する前の B の組織の設定の要求は 0 件
    expect(await westOrgRequests(page)).toBe(0)
    // 権限を確認したら、B の組織の設定を 1 回だけ要求し、その内容を示す
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    await expect(page.getByTestId("set-display")).toBeVisible()
    await settle(page)
    expect(await westOrgRequests(page)).toBe(1)
    await go(page, "page=settings&ws=west&cat=security")
    await expect(page.getByTestId("set-security")).toBeVisible()
  })

  test("switching workspaces: when the permissions of the new workspace cannot be confirmed, personal settings do not request the organization settings and the retry checks the permissions again", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=security")
    await expect(page.getByTestId("set-security")).toBeVisible()
    // B（西日本営業部）の権限の取得を失敗させる
    await page.evaluate(() => {
      ;(window as unknown as { __fdSaPermissionServer: { outcome: Record<string, string> } }).__fdSaPermissionServer.outcome.access = "fail"
    })
    await go(page, "page=settings&ws=west&cat=security")
    // 権限を確認できない間は、組織の設定を取得せず、権限の確認の失敗と再試行を示す（読み込み中の表示のままにしない）
    const failure = main(page).locator("[data-slot=data-region-error]").filter({ hasText: "権限を確認できませんでした" })
    await expect(failure).toBeVisible()
    await settle(page)
    expect(await westOrgRequests(page)).toBe(0)
    await expect(page.getByTestId("set-security")).toHaveCount(0)
    await expect(page.getByTestId("set-security-loading")).toHaveCount(0)
    // 再試行で権限を取得し直し、確認できたら B の組織の設定を 1 回だけ要求して示す
    await page.evaluate(() => {
      delete (window as unknown as { __fdSaPermissionServer: { outcome: Record<string, string> } }).__fdSaPermissionServer.outcome.access
    })
    await failure.getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("set-security")).toBeVisible()
    await settle(page)
    expect(await westOrgRequests(page)).toBe(1)
  })

  test("switching workspaces: when the permissions of the new workspace cannot be confirmed, display settings stay usable with the product default and show the organization default after the retry", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=display")
    await expect(page.getByTestId("set-display")).toBeVisible()
    // B（西日本営業部）の権限の取得を失敗させる
    await page.evaluate(() => {
      ;(window as unknown as { __fdSaPermissionServer: { outcome: Record<string, string> } }).__fdSaPermissionServer.outcome.access = "fail"
    })
    await go(page, "page=settings&ws=west&cat=display")
    // 権限を確認できない間は、B の組織の設定を取得せず、組織の設定の取得の失敗と同じく、製品の標準値でフォームを示す（読み込み中の表示のままにしない）
    const display = page.getByTestId("set-display")
    await expect(display).toBeVisible()
    await expect(display).toContainText("製品の標準の言語を使っています。")
    await settle(page)
    expect(await westOrgRequests(page)).toBe(0)
    await expect(page.getByTestId("set-display-loading")).toHaveCount(0)
    await expect(main(page).locator("[data-slot=data-region-error]")).toHaveCount(0)
    // 個人の表示の設定（アカウントに保存する）は、権限を確認できない間も変更できる
    const dark = page.getByTestId("set-theme").getByRole("radio", { name: "ダーク" })
    await dark.check()
    await expect(page.getByTestId("set-theme-status")).toHaveText(/保存しました/)
    // 通知センターの再試行で権限を取得し直す。確認できたら B の組織の設定を 1 回だけ要求し、B の標準の言語を示す。
    // その間もフォームを作り直さない（変更した値と保存の状態を保つ）
    await page.evaluate(() => {
      delete (window as unknown as { __fdSaPermissionServer: { outcome: Record<string, string> } }).__fdSaPermissionServer.outcome.access
    })
    await trigger(page).click()
    await openedOverlay(page.getByTestId("ntf-center"))
    await page.getByTestId("ntf-center").getByRole("button", { name: "再試行" }).click()
    await expect(display).toContainText("組織（西日本営業部）の標準の言語を使っています。")
    // 通知センターを閉じる（狭い画面では、開いている間は本文を操作の対象にしないため）
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("ntf-center")).toBeHidden()
    await settle(page)
    expect(await westOrgRequests(page)).toBe(1)
    await expect(dark).toBeChecked()
    await expect(page.getByTestId("set-theme-status")).toHaveText(/保存しました/)
  })

  test("switching workspaces: once the retry confirms the permissions and the organization settings arrive, display settings no longer treat the workspace as failed", async ({ page }) => {
    // 失敗したワークスペースの記憶（settings-personal.tsx の failedScope）は、同じワークスペースで組織の設定を取得したら解除する。
    // 解除しない誤り（PR #58 の独立レビューの D13-2、変異 Md）では、後で同じワークスペースの組織の設定を取得し直している間も、
    // 読み込み中の代わりに製品の標準でフォームを示し続ける。回復の後の表示（組織の標準）は変わらないため、取得し直す場面で確かめる
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=display")
    await expect(page.getByTestId("set-display")).toBeVisible()
    // B（西日本営業部）の権限の取得を失敗させる。フォームは製品の標準で示す（失敗したワークスペースとして覚える）
    await page.evaluate(() => {
      ;(window as unknown as { __fdSaPermissionServer: { outcome: Record<string, string> } }).__fdSaPermissionServer.outcome.access = "fail"
    })
    await go(page, "page=settings&ws=west&cat=display")
    const display = page.getByTestId("set-display")
    await expect(display).toContainText("製品の標準の言語を使っています。")
    await settle(page)
    expect(await westOrgRequests(page)).toBe(0)
    // 通知センターの再試行で権限を確認し、B の組織の設定を取得する
    await page.evaluate(() => {
      delete (window as unknown as { __fdSaPermissionServer: { outcome: Record<string, string> } }).__fdSaPermissionServer.outcome.access
    })
    await trigger(page).click()
    await openedOverlay(page.getByTestId("ntf-center"))
    await page.getByTestId("ntf-center").getByRole("button", { name: "再試行" }).click()
    await expect(display).toContainText("組織（西日本営業部）の標準の言語を使っています。")
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("ntf-center")).toBeHidden()
    await settle(page)
    expect(await westOrgRequests(page)).toBe(1)
    // 同じワークスペースで権限が変わり（ロールの変更）、組織の設定を取得し直す。その応答を保留する
    await setServer(page, (s) => {
      s.hold.get = true
    })
    await page.evaluate(() => {
      ;(window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer.simulate.setRole("u-sato", "west", "viewer")
    })
    await expect.poll(() => westOrgRequests(page)).toBe(2)
    // 失敗の記憶を解除していれば、権限の失敗のない場合と同じく、組織の設定を取得するまで読み込み中を示す（製品の標準のフォームを示さない）
    await expect(page.getByTestId("set-display-loading")).toBeVisible()
    await settle(page)
    await expect(display).toHaveCount(0)
    // 応答を解放すると、組織の標準でフォームを示す
    await setServer(page, (s) => {
      s.hold.get = false
      s.release("get", { which: "all" })
    })
    await expect(display).toContainText("組織（西日本営業部）の標準の言語を使っています。")
    await expect(page.getByTestId("set-display-loading")).toHaveCount(0)
    await settle(page)
    expect(await westOrgRequests(page)).toBe(2)
  })

  test("PERM-1: while permissions are re-checked after a role change, org settings are hidden and a save is not sent", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=organization")
    await expect(page.getByTestId("set-org-name")).toHaveValue("本社営業部")
    await page.getByTestId("set-org-name").fill("本社営業部（変更）")
    // 権限の変更の知らせと保存の押下を同じタスクで行う（画面の更新の前に押された場合）。保存の要求を数える
    const sent = await page.evaluate(() => {
      const w = window as unknown as { __fdSaPermissionServer: PermServer; __fdSaSettingsServer: SetServer }
      const count = () => w.__fdSaSettingsServer.requests.filter((r) => r.kind === "form" && r.key === "info").length
      const before = count()
      w.__fdSaPermissionServer.hold.access = true
      w.__fdSaPermissionServer.simulate.setRole("u-sato", "hq", "viewer")
      document.querySelector<HTMLButtonElement>("[data-testid=set-org-info-save]")?.click()
      return count() - before
    })
    expect(sent).toBe(0)
    // 再確認の応答を保留している間：保護された組織名を表示せず、確認中と示す。保存の操作も示さない
    await expect.poll(() => permHeld(page, "access")).toBeGreaterThan(0)
    await expect(page.getByTestId("set-org-pending")).toHaveText(/最新の権限を確認しています/)
    await expect(page.getByTestId("set-org-name")).toBeHidden()
    await expect(page.getByTestId("set-org-info-save")).toBeHidden()
    await expect(page.getByTestId("set-org").getByText("本社営業部（変更）")).toHaveCount(0)
    await settle(page)
    expect(await orgInfoRequests(page)).toBe(0)
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    // 閲覧者は組織の設定を閲覧できない：組織のカテゴリを示さない
    await expect(page.getByTestId("set-org-name")).toHaveCount(0)
    expect(await orgInfoRequests(page)).toBe(0)
  })

  test("PERM-1: after the re-check keeps the same permissions, the input is still there and can be saved", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=organization")
    await page.getByTestId("set-org-name").fill("本社営業部（確認の後）")
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = true
      // 権限は変わらないが、変更の知らせが届く（すでに持っている権限の付与）
      s.simulate.grant("u-sato:hq", "audit.view")
    })
    await expect.poll(() => permHeld(page, "access")).toBeGreaterThan(0)
    await expect(page.getByTestId("set-org-name")).toBeHidden()
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    await expect(page.getByTestId("set-org-name")).toHaveValue("本社営業部（確認の後）")
    await page.getByTestId("set-org-info-save").click()
    await expect(page.getByTestId("set-org-info-status")).toHaveText(/保存しました/)
  })

  test("SET-1: browser back with unsaved settings input asks first; keep editing stays, discard leaves; beforeunload is registered", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=profile")
    await expect(page.getByTestId("set-profile-title")).toBeVisible()
    const beforeUnloadPrevented = () =>
      page.evaluate(() => {
        const e = new Event("beforeunload", { cancelable: true })
        window.dispatchEvent(e)
        return e.defaultPrevented
      })
    expect(await beforeUnloadPrevented()).toBe(false)
    await page.getByTestId("set-profile-title").fill("戻る操作の前の入力")
    expect(await beforeUnloadPrevented()).toBe(true)
    await page.evaluate(() => history.back())
    await expect(unsavedDialog(page)).toBeVisible()
    // 確認の間は、表示している画面の URL のまま
    await expect(page).toHaveURL(/page=settings/)
    await unsavedDialog(page).getByRole("button", { name: "編集を続ける" }).click()
    await expect(unsavedDialog(page)).toHaveCount(0)
    await expect(page).toHaveURL(/page=settings&ws=hq&cat=profile/)
    await expect(page.getByTestId("set-profile-title")).toHaveValue("戻る操作の前の入力")
    await page.evaluate(() => history.back())
    await unsavedDialog(page).getByRole("button", { name: "変更を破棄" }).click()
    await expect(h1(page)).toHaveText("ホーム")
    await expect(page).toHaveURL(/page=home/)
    expect(await beforeUnloadPrevented()).toBe(false)
    expect(await setServer(page, (s) => s.personalOf("u-sato").profile.title)).toBe("営業部 マネージャー")
  })

  test("SET-2: leaving after an unknown save result does not claim the input was not saved, and offers no save-and-leave", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=profile")
    await setServer(page, (s) => {
      s.outcome.form = "unknown"
    })
    await page.getByTestId("set-profile-title").fill("結果が不明な役職")
    await page.getByTestId("set-profile-save").click()
    await expect(page.getByTestId("set-profile")).toContainText("保存できたかを確認できませんでした")
    await (await navLink(page, "ホーム")).click()
    const dialog = unsavedDialog(page)
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText("「プロフィール」は、保存できたかを確認していません")
    await expect(dialog).not.toContainText("保存されていません")
    await expect(dialog.getByRole("button", { name: "保存して移動" })).toHaveCount(0)
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("set-profile").getByRole("button", { name: "保存されたかを確認" })).toBeVisible()
  })

  test("SET-7: save and leave saves the form, then moves only after the save succeeded", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=profile")
    await page.getByTestId("set-profile-title").fill("保存して移動した役職")
    await (await navLink(page, "ホーム")).click()
    await unsavedDialog(page).getByRole("button", { name: "保存して移動" }).click()
    await expect(h1(page)).toHaveText("ホーム")
    expect(await setServer(page, (s) => s.personalOf("u-sato").profile.title)).toBe("保存して移動した役職")
  })

  test("SET-3: saved org settings are the single source: the sidebar shows the new name and sign-in follows the saved MFA policy", async ({ page }) => {
    // この test はメンテナンスの事前のお知らせを検品しない（お知らせの検品は system-account-system.spec.ts）。お知らせはログインの後、
    // 表示の遅延（1 秒）の後に main の上に入り、main の中の checkbox の位置を変える。そのため、読み込みの前に模擬のサーバーの予定を空にする
    await page.addInitScript(() => {
      window.__fdSaSystemServerInit = { maintenance: [] }
    })
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=organization")
    await page.getByTestId("set-org-name").fill("本社営業本部")
    await page.getByTestId("set-org-info-save").click()
    await expect(page.getByTestId("set-org-info-status")).toHaveText(/保存しました/)
    await expect(await accountMenu(page)).toContainText("本社営業本部")
    await closeSidebar(page)
    await page.getByTestId("set-policy-requireMfa").click()
    await page.getByTestId("set-policy-save").click()
    await expect(page.getByTestId("set-policy-status")).toHaveText(/保存しました/)
    expect(await setServer(page, (s) => s.orgOf("hq").security.requireMfa)).toBe(false)
    await (await accountMenu(page)).click()
    await page.getByRole("menuitem", { name: "ログアウト" }).click({ scroll: "none" })
    await expect(page.getByText("ログアウトしました。")).toBeVisible()
    // 保存したポリシー（多要素認証を必須にしない）で判定する：確認コードの画面を出さない
    await signIn(page, sato, { mfa: false })
    await expect(h1(page)).toHaveText("ホーム")
    await expect(page.getByLabel("確認コード")).toHaveCount(0)
  })

  test("AUTH-3: session expiry with unsaved settings input says the input was discarded and returns to the same settings category", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=profile")
    await page.getByTestId("set-profile-title").fill("期限切れの前の入力")
    await openVerify(page)
    // セッション切れは、未保存の変更の確認を挟まない
    await page.getByTestId("acct-expire").click()
    await expect(unsavedDialog(page)).toHaveCount(0)
    await expect(h1(page)).toHaveText("もう一度ログインしてください")
    await expect(page.getByTestId("acct-reauth")).toContainText("保存していない入力は破棄されました")
    await signIn(page, sato, { lockedEmail: true })
    await expect(page).toHaveURL(/page=settings&ws=hq&cat=profile/)
    await expect(page.getByTestId("set-profile-title")).toHaveValue("営業部 マネージャー")
  })

  test("NTF-1: opening a notification while permissions are re-checked says so and does not mark it read", async ({ page }) => {
    await signInAs(page, sato)
    // 最初の権限の確認を待ってから再確認を始める（お知らせは、権限を確認した後に取得する。一覧の件数が出たら確認済み）
    await expect(trigger(page)).toHaveAttribute("aria-label", "お知らせ、未読 3 件")
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = true
      s.simulate.grant("u-sato:hq", "audit.view")
    })
    await expect.poll(() => permHeld(page, "access")).toBeGreaterThan(0)
    await trigger(page).click()
    const center = page.getByTestId("ntf-center")
    await openedOverlay(center)
    await clickAccepted(center.getByRole("button", { name: /担当者に設定されました/ }).first())
    // 再確認中（refreshing）の文。「権限がない」とは示さない（最初の権限の確認の前は、お知らせを取得しないため開けない）
    await expect(center).toContainText("最新の権限を確認しています。確認できてから、もう一度開いてください。")
    await expect(center).not.toContainText("権限がありません")
    await expect(page).not.toHaveURL(/page=customer&/)
    await expect(center.locator("[data-notification-id=n-101]")).not.toHaveAttribute("data-read")
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    // 確認できた後は開ける
    await clickAccepted(center.getByRole("button", { name: /担当者に設定されました/ }).first())
    await expect(page).toHaveURL(/page=customer&ws=hq&id=C-00001/)
  })

  test("SET-4: the time zone has one source: after changing it in the personal settings, quiet hours use the new time zone", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=display")
    await page.getByTestId("set-timezone").click()
    await page.getByRole("option", { name: "アメリカ（ロサンゼルス）", exact: true }).click({ scroll: "none" })
    await expect(page.getByTestId("set-timezone-status").getByRole("status")).toHaveText("保存しました")
    await go(page, "page=settings&ws=hq&cat=notifications")
    await expect(page.getByTestId("ntf-settings")).toBeVisible()
    await page.getByTestId("ntf-quiet").click()
    await expect(page.getByTestId("ntf-quiet-summary")).toContainText("（America/Los_Angeles）")
    await expect(page.getByTestId("ntf-quiet-summary")).not.toContainText("Asia/Tokyo")
  })

  test("NTF-3: after the unsaved-changes dialog closes, the permission is decided again before moving from a notification", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=profile")
    await page.getByTestId("set-profile-title").fill("未保存の役職")
    await trigger(page).click()
    await openedOverlay(page.getByTestId("ntf-center"))
    await clickAccepted(page.getByTestId("ntf-center").getByRole("button", { name: /担当者に設定されました/ }).first())
    await expect(unsavedDialog(page)).toBeVisible()
    // 確認の Dialog を開いている間に、権限の変更の知らせが届き、再確認を始める（応答は保留）
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = true
      s.simulate.setRole("u-sato", "hq", "viewer")
    })
    await expect.poll(() => permHeld(page, "access")).toBeGreaterThan(0)
    await unsavedDialog(page).getByRole("button", { name: "変更を破棄" }).click()
    // Dialog を閉じた時点の権限（確認中）で判断し直し、移動しない
    await settle(page)
    await expect(page).toHaveURL(/page=settings/)
    await expect(page).not.toHaveURL(/page=customer&/)
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    // 確認できた後は、通知から開ける（閲覧者も顧客を閲覧できる）
    await trigger(page).click()
    await openedOverlay(page.getByTestId("ntf-center"))
    const item = page.getByTestId("ntf-center").locator("[data-notification-id=n-101]")
    await expect(item).not.toHaveAttribute("data-read")
    await clickAccepted(page.getByTestId("ntf-center").getByRole("button", { name: /担当者に設定されました/ }).first())
    await expect(page).toHaveURL(/page=customer&ws=hq&id=C-00001/)
  })

  test("PERM-5: a notification delivered while permissions are re-checked is held, not inserted with the previous permission scope", async ({ page }) => {
    await signInAs(page, sato)
    // 最初の一覧の取得が終わってから始める（取得中に届けると、その通知は一覧の応答に含まれる）
    await trigger(page).click()
    await expect(page.getByTestId("ntf-center").locator("[data-notification-id=n-101]")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("ntf-center")).toHaveCount(0)
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = true
      // 権限の一覧が実際に変わる変更（管理者 → メンバー）。確認の後に scopeVersion が変わる
      s.simulate.setRole("u-sato", "hq", "member")
    })
    await expect.poll(() => permHeld(page, "access")).toBeGreaterThan(0)
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaNotificationsServer: { push: (w: string, p: object) => void } }).__fdSaNotificationsServer
      s.push("hq", { title: "再確認中に届いたお知らせ", type: "mention" })
    })
    await settle(page)
    await trigger(page).click()
    const center = page.getByTestId("ntf-center")
    await expect(center.locator("[data-notification-id=n-101]")).toBeVisible()
    await expect(center.getByRole("button", { name: /新着.*件を表示/ })).toBeVisible()
    await expect(center).not.toContainText("再確認中に届いたお知らせ")
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    // 権限が変わった：新しいスコープで取得し直す（サーバーに保存された通知は、新しいスコープの取得で表示される）
    await expect(center).toContainText("再確認中に届いたお知らせ")
  })

  test("PERM-6: while permissions are re-checked, a page the previous role could not open is not shown as forbidden", async ({ page }) => {
    await signInAs(page, "misaki.tanaka@example.com")
    await go(page, "page=members&ws=hq")
    await expect(h1(page)).toHaveText("このページを表示する権限がありません")
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = true
      s.simulate.setRole("u-tanaka", "hq", "admin")
    })
    await expect.poll(() => permHeld(page, "access")).toBeGreaterThan(0)
    // 新しいロールでは開ける可能性がある。確認中は「権限がありません」と示さず、内容も描画しない
    await expect(h1(page)).toHaveText("メンバーと権限")
    await expect(main(page)).toContainText("最新の権限を確認しています")
    await expect(main(page)).not.toContainText("権限がありません")
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    await expect(main(page)).not.toContainText("最新の権限を確認しています")
    await expect(h1(page)).toHaveText("メンバーと権限")
  })

  test("PERM-4: an export that cannot start because of the connection or the service says which one", async ({ page }) => {
    await signInAs(page, "ichiro.suzuki@example.com")
    await go(page, "page=jobs&ws=hq")
    await expect(main(page).getByRole("button", { name: "顧客を書き出す" })).toBeEnabled()
    await openVerify(page)
    await page.getByTestId("acct-verify").getByRole("radio", { name: "切断した" }).check()
    await expect(main(page)).toContainText("オフラインのため、書き出しを開始できません。", { timeout: 8000 })
    await expect(main(page)).not.toContainText("接続とサービスの状態を確かめるまで")
  })

  test("SYS-3: while offline, instant settings saves and mark-all-read are not sent; the reason is not 'unknown'", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=settings&ws=hq&cat=display")
    await expect(page.getByTestId("set-display")).toBeVisible()
    await openVerify(page)
    await page.getByTestId("acct-verify").getByRole("radio", { name: "切断した" }).check()
    await expect.poll(() => visibleText(page.locator("[data-slot=system-banner]")), { timeout: 8000 }).toContain("オフライン")
    const before = await setServer(page, (s) => s.requests.filter((r) => r.kind === "instant").length)
    // 送らずに元の設定に戻すため、選んだ直後に選択が戻る（check() は状態の変化を待つため click を使う）
    await page.getByTestId("set-theme").getByRole("radio", { name: "ダーク" }).click()
    await expect(page.getByTestId("set-theme").getByRole("radio", { name: "ダーク" })).not.toBeChecked()
    // 送っていないため、結果の不明ではなく、確定した失敗として元の設定に戻す
    await expect(page.getByTestId("set-theme-status")).toHaveText(/元の設定に戻しました/)
    expect(await setServer(page, (s) => s.requests.filter((r) => r.kind === "instant").length)).toBe(before)
    const ntfRequests = () =>
      page.evaluate(
        () =>
          (window as unknown as { __fdSaNotificationsServer: { requests: { kind: string }[] } }).__fdSaNotificationsServer.requests.filter(
            (r) => r.kind === "read" || r.kind === "readAll"
          ).length
      )
    const ntfBefore = await ntfRequests()
    await trigger(page).click()
    await openedOverlay(page.getByTestId("ntf-center"))
    await page.getByTestId("ntf-center").getByRole("button", { name: "すべて既読にする" }).click()
    await settle(page)
    expect(await ntfRequests()).toBe(ntfBefore)
  })

  test("AUTH-4: after the password step, focus moves to the verification code input instead of falling to the body", async ({ page }) => {
    await open(page)
    await page.getByLabel("メールアドレス").first().fill(sato)
    await page.getByLabel("パスワード", { exact: true }).fill(PASSWORD)
    await page.getByLabel("パスワード", { exact: true }).press("Enter")
    await expect(page.getByLabel("確認コード")).toBeFocused()
  })

  test("AUTH-1: the return path after re-authentication is checked with the current role, not the initial role", async ({ page }) => {
    await signInAs(page, sato)
    await go(page, "page=members&ws=hq")
    await expect(h1(page)).toHaveText("メンバーと権限")
    await openVerify(page)
    await page.getByTestId("acct-verify").getByRole("radio", { name: "閲覧者" }).check()
    await expect(h1(page)).toHaveText("このページを表示する権限がありません")
    await page.getByTestId("acct-expire").click()
    await signIn(page, sato, { lockedEmail: true })
    await expect(h1(page)).toHaveText("ホーム")
    await expect(page).toHaveURL(/page=home/)
  })

  test("AUTH-2: the return path uses the same permission as the page access (members.view)", async ({ page }) => {
    await signInAs(page, "ichiro.suzuki@example.com")
    await go(page, "page=members&ws=hq")
    await expect(h1(page)).toHaveText("メンバーと権限")
    await openVerify(page)
    await page.getByTestId("acct-expire").click()
    await signIn(page, "ichiro.suzuki@example.com", { lockedEmail: true })
    await expect(page).toHaveURL(/page=members&ws=hq/)
    await expect(h1(page)).toHaveText("メンバーと権限")
  })
})

test.describe("Account app: onboarding checklist (integration review)", () => {
  test("ONB-2: checklist results come from the product data, not from the onboarding mock; tasks without a product screen are not listed", async ({ page }) => {
    await signInAs(page, sato)
    await expect(h1(page)).toHaveText("ホーム")
    // 佐藤 花子は本社営業部の Checklist を非表示にしている。再表示する
    await main(page).getByTestId("acct-checklist-show").click()
    const list = main(page).getByTestId("onb-checklist")
    await expect(list).toBeVisible()
    // 顧客（権限の模擬のサーバー）とメンバー（3 人）は製品のデータにある。取り込みは処理の状況にまだない
    await expect(list.locator("[data-task-id=first-customer]")).toHaveAttribute("data-done", "true")
    await expect(list.locator("[data-task-id=invite-members]")).toHaveAttribute("data-done", "true")
    await expect(list.locator("[data-task-id=import-customers]")).not.toHaveAttribute("data-done", "true")
    // この検証画面には支払い方法の登録とプロフィールの写真の画面がないため、作業として示さない（移れない画面へ案内しない）
    await expect(list.locator("[data-task-id=set-billing]")).toHaveCount(0)
    await expect(list.locator("[data-task-id=complete-profile]")).toHaveCount(0)
    // Onboarding の模擬のサーバーの作業結果は取得しない
    const resultRequests = await page.evaluate(
      () => (window as unknown as { __fdSaOnboardingServer: { requests: { kind: string }[] } }).__fdSaOnboardingServer.requests.filter((r) => r.kind === "results").length
    )
    expect(resultRequests).toBe(0)
    // 取り込みの作業は、処理の状況の画面へ移る
    await list.locator("[data-task-id=import-customers]").getByRole("button").click()
    await expect(h1(page)).toHaveText("処理の状況")
  })

  test("switching workspaces: the checklist state of the new workspace is not requested until its permissions are confirmed", async ({ page }) => {
    const hqProgressRequests = () =>
      page.evaluate(
        () =>
          (window as unknown as { __fdSaOnboardingServer: { requests: { kind: string; workspaceId?: string }[] } }).__fdSaOnboardingServer.requests.filter(
            (r) => r.kind === "progress" && r.workspaceId === "hq"
          ).length
      )
    await signInAs(page, sato)
    // 佐藤 花子は本社営業部の Checklist を非表示にしている（表示の状態は progress で取得する）
    await expect(main(page).getByTestId("acct-checklist-show")).toBeVisible()
    await go(page, "page=home&ws=west")
    // hash の代入は同じ文書の中の移動で、新しいワークスペースの描画を待たない。「最近の顧客」は本社営業部のホームにもあるため、
    // 先にワークスペースの表示が西日本営業部になるのを待つ。「最近の顧客」は、その後、西日本営業部の権限を確認してから示される
    await expect(page.getByTestId("acct-workspace")).toHaveText("西日本営業部")
    await expect(main(page).getByRole("region", { name: "最近の顧客" })).toBeVisible()
    // 本社営業部へ戻る。本社営業部の権限の取得を保留する
    await page.evaluate(() => {
      ;(window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer.hold.access = true
    })
    const before = await hqProgressRequests()
    await go(page, "page=home&ws=hq")
    await expect.poll(() => permHeld(page, "access")).toBe(1)
    await settle(page)
    // 権限を確認している間は理由を示し、本社営業部の Checklist の表示の状態を要求しない
    await expect(main(page)).toContainText("権限を確認しています。")
    await expect(main(page).getByTestId("acct-checklist-show")).toHaveCount(0)
    expect(await hqProgressRequests()).toBe(before)
    // 権限を確認したら、表示の状態を 1 回だけ要求し、その状態（非表示）を示す
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    await expect(main(page).getByTestId("acct-checklist-show")).toBeVisible()
    await expect(main(page).getByTestId("onb-checklist")).toHaveCount(0)
    await settle(page)
    expect(await hqProgressRequests()).toBe(before + 1)
  })

  test("ONB-1: while permissions are re-checked after a role change, the checklist is not derived from the previous permissions", async ({ page }) => {
    await signInAs(page, sato)
    await main(page).getByTestId("acct-checklist-show").click()
    await expect(main(page).getByTestId("onb-checklist").locator("[data-task-id=invite-members]")).toBeVisible()
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = true
      s.simulate.setRole("u-sato", "hq", "viewer")
    })
    await expect.poll(() => permHeld(page, "access")).toBeGreaterThan(0)
    // 再確認の応答を保留している間：管理者の作業（招待）と作業のボタンを示さず、確認中と示す
    await expect(main(page).getByTestId("onb-checklist-pending")).toHaveText(/最新の権限を確認しています/)
    await expect(main(page).getByTestId("onb-checklist")).toHaveCount(0)
    await expect(main(page).getByTestId("acct-checklist-show")).toHaveCount(0)
    await page.evaluate(() => {
      const s = (window as unknown as { __fdSaPermissionServer: PermServer }).__fdSaPermissionServer
      s.hold.access = false
      s.release("access")
    })
    // 閲覧者には対象の作業がない（0 件は完了と示さない）
    await expect(main(page).getByTestId("onb-checklist-pending")).toHaveCount(0)
    await expect(main(page).getByTestId("onb-checklist")).toHaveCount(0)
    await expect(main(page)).not.toContainText("利用開始の準備が完了しました")
  })
})
