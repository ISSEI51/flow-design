import { expect, test, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"
import { advance, DEMO_PASSWORD, expectNoSecrets, expectRoute, lastCode, NAKAMURA, openAuth, requestCount, SATO } from "./pages-authentication-helpers"

// Sign Up（#/pages-sign-up）の検品。新規の登録（メールアドレスの確認 → Initial Setup）と、招待からの参加（既存の組織。Initial Setup を通らない）。
collectPageErrors(test)

const PASSWORD = "new-pass-2026"

async function fillForm(page: Page, values: { name?: string; email?: string; password?: string; terms?: boolean }) {
  if (values.name !== undefined) await page.getByTestId("sign-up-name").fill(values.name)
  if (values.email !== undefined) await page.getByTestId("sign-up-email").fill(values.email)
  if (values.password !== undefined) await page.getByTestId("sign-up-password").fill(values.password)
  if (values.terms) await page.getByTestId("sign-up-terms").click()
}

/** 招待のリンクの値（模擬）を、fixture のデータから読む（値を組み立てない） */
const invitationToken = (page: Page, email: string) =>
  page.evaluate((e) => window.__fdReference!.control.data().invitations.find((i) => i.email === e && i.status === "pending")!.token, email)

test.describe("Sign Up", () => {
  test("asks only what is needed; requirements are shown before input; terms and marketing are separate", { tag: "@webkit" }, async ({ page }) => {
    await openAuth(page, "sign-up")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("アカウントを作成")
    await expect(page.getByTestId("sign-up-name")).toHaveAttribute("autocomplete", "name")
    await expect(page.getByTestId("sign-up-email")).toHaveAttribute("autocomplete", "username")
    await expect(page.getByTestId("sign-up-password")).toHaveAttribute("autocomplete", "new-password")
    // 再入力の欄は置かない
    await expect(page.locator('input[type="password"]')).toHaveCount(1)
    // 要件は、入力の前から示し、入力欄の説明として関連付ける
    await expect(page.getByTestId("sign-up-password-requirements").locator("li")).toHaveCount(3)
    await expect(page.getByTestId("sign-up-password")).toHaveAccessibleDescription(/10 文字以上\s*（未達成）/)
    await page.getByTestId("sign-up-password").fill("abc")
    await expect(page.getByTestId("sign-up-password")).toHaveAccessibleDescription(/英字を含む\s*（達成）/)
    // お知らせの受け取りは任意で、初期は未選択。利用規約への同意は必須
    await expect(page.getByTestId("sign-up-marketing")).toHaveAttribute("aria-checked", "false")
    await expect(page.getByTestId("sign-up-terms")).toHaveAttribute("aria-checked", "false")
  })

  test("validates on submit: focuses the first problem and sends no request", async ({ page }) => {
    await openAuth(page, "sign-up")
    await page.getByTestId("sign-up-submit").click()
    await expect(page.getByTestId("sign-up-name")).toBeFocused()
    const form = page.getByTestId("sign-up-form")
    await expect(form).toContainText("氏名を入力してください")
    await expect(form).toContainText("メールアドレスを入力してください")
    await expect(form).toContainText("パスワードを入力してください")
    await expect(form).toContainText("利用規約への同意が必要です")
    await fillForm(page, { name: "山田 太郎", email: "taro@example.com", password: "short" })
    await page.getByTestId("sign-up-submit").click()
    await expect(page.getByTestId("sign-up-password")).toBeFocused()
    await expect(form).toContainText("パスワードの要件を満たしていません")
    expect(await requestCount(page, "auth.sign-up")).toBe(0)
  })

  test("new account: same confirmation for a registered address; verify with the mock code goes to Initial Setup", async ({ page }) => {
    await openAuth(page, "sign-up")
    // 登録済みのメールアドレス：未登録と同じ画面と文（確認コードは送らない。登録済みのお知らせだけ）
    await fillForm(page, { name: "佐藤 花子", email: SATO, password: PASSWORD, terms: true })
    await page.getByTestId("sign-up-submit").click()
    const verify = page.getByTestId("sign-up")
    await expect(verify).toHaveAttribute("data-step", "verify")
    const registeredText = (await verify.locator('[data-slot="auth-layout-header"]').innerText()).replace(SATO, "<email>")
    expect(await page.evaluate((e) => window.__fdReference!.demo.lastMessage(e)?.kind, SATO)).toBe("already-registered")
    await page.getByTestId("sign-up-change-email").click()
    await expect(verify).toHaveAttribute("data-step", "form")
    // パスワードは残さない（メモリに必要以上に持たない）
    await expect(page.getByTestId("sign-up-password")).toHaveValue("")
    const email = "taro.yamada@example.com"
    await fillForm(page, { email, password: PASSWORD })
    await page.getByTestId("sign-up-submit").click()
    await expect(verify).toHaveAttribute("data-step", "verify")
    expect((await verify.locator('[data-slot="auth-layout-header"]').innerText()).replace(email, "<email>")).toBe(registeredText)
    await expect(page.getByTestId("sign-up-code-hint")).toHaveText("6 桁の数字です。コードの有効期限は 15 分です。")
    await expect(page.getByTestId("sign-up-code")).toBeFocused()
    const code = await lastCode(page, email)
    expect(code).toMatch(/^\d{6}$/)
    await expect(page.getByTestId("auth-demo-code")).toHaveText(code!)
    await page.getByTestId("sign-up-code").fill(code!)
    await page.getByTestId("sign-up-verify").click()
    // 組織に所属していない：Initial Setup へ（既存の組織の設定を求めない）
    await expectRoute(page, "auth.initial-setup")
    await expect(page.getByTestId("initial-setup")).toBeVisible()
    await expectNoSecrets(page, [PASSWORD, code!])
  })

  test("verification: resend waits for the interval, the old code stops working, expiry is reported", async ({ page }) => {
    await openAuth(page, "sign-up")
    const email = "resend@example.com"
    await fillForm(page, { name: "再送 太郎", email, password: PASSWORD, terms: true })
    await page.getByTestId("sign-up-submit").click()
    const first = await lastCode(page, email)
    await page.getByTestId("sign-up-resend").click()
    await expect(page.getByTestId("sign-up-resend-wait")).toHaveText("30 秒後に再送信できます")
    await advance(page, 31_000)
    await page.getByTestId("sign-up-resend").click()
    await expect(page.getByTestId("sign-up-status")).toHaveText("新しい確認コードを送信しました。前のコードは使えません。")
    const second = await lastCode(page, email)
    expect(second).not.toBe(first)
    await page.getByTestId("sign-up-code").fill(first!)
    await page.getByTestId("sign-up-verify").click()
    await expect(page.getByTestId("sign-up-error")).toContainText("確認コードが正しくありません")
    // 期限切れ（15 分）
    await advance(page, 16 * 60_000)
    await page.getByTestId("sign-up-code").fill(second!)
    await page.getByTestId("sign-up-verify").click()
    await expect(page.getByTestId("sign-up-error")).toContainText("確認コードの有効期限が切れました")
  })

  test("a resend failure is not reported as sent", async ({ page }) => {
    await openAuth(page, "sign-up")
    const email = "fail@example.com"
    await fillForm(page, { name: "送信 失敗", email, password: PASSWORD, terms: true })
    await page.getByTestId("sign-up-submit").click()
    await advance(page, 31_000)
    await page.evaluate(() => window.__fdReference!.control.failNext("auth.resend-verification", "network-before"))
    await page.getByTestId("sign-up-resend").click()
    // 応答が届かなかった：送信できなかったとも、送信済みとも断定しない
    await expect(page.getByTestId("sign-up-error")).toContainText("メールを送信できたかを確認できませんでした")
    await expect(page.getByTestId("sign-up-status")).toHaveText("")
    await expect(page.getByTestId("sign-up-resend")).toBeVisible()
  })

  test("invitation: email is fixed, joining skips Initial Setup and lands in the existing organization", { tag: "@webkit" }, async ({ page }) => {
    await openAuth(page, "sign-up")
    const token = await invitationToken(page, "yuki.kato@example.com")
    await openAuth(page, "sign-up", `?route=auth.sign-up&invitation=${token}`)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("本社営業部に参加")
    await expect(page.getByTestId("sign-up-email")).toHaveValue("yuki.kato@example.com")
    await expect(page.getByTestId("sign-up-email")).toHaveAttribute("readonly", "")
    await fillForm(page, { name: "加藤 由紀", password: PASSWORD, terms: true })
    await page.getByTestId("sign-up-submit").click()
    await expectRoute(page, "dashboard.strategic")
    const session = await page.evaluate(() => window.__fdReference!.api.auth.session())
    expect(session?.needsSetup).toBe(false)
    expect(session?.memberships.map((m) => m.workspaceId)).toEqual(["ws_hq"])
    // 確認のメールを送らない（招待のリンクの値で確認済み）
    expect(await page.evaluate(() => window.__fdReference!.control.outbox("yuki.kato@example.com").length)).toBe(0)
  })

  test("invitation problems are explained with the next step", async ({ page }) => {
    await openAuth(page, "sign-up")
    const expired = await invitationToken(page, "ren.yoshida@example.com")
    await openAuth(page, "sign-up", `?route=auth.sign-up&invitation=${expired}`)
    await expect(page.getByTestId("sign-up")).toHaveAttribute("data-reason", "expired")
    await expect(page.getByTestId("sign-up")).toContainText("招待の有効期限が切れています")
    await page.getByTestId("sign-up-without-invitation").click()
    await expect(page.getByTestId("sign-up")).toHaveAttribute("data-step", "form")
    await openAuth(page, "sign-up", "?route=auth.sign-up&invitation=inv-0000000000000000")
    await expect(page.getByTestId("sign-up")).toHaveAttribute("data-reason", "not-found")
    // 招待の内容を確かめられない（通信の失敗）：もう一度確かめる操作
    // （StrictMode の開発の描画では効果が 2 回走るため、1 回だけの失敗ではなく、解除するまで失敗させる）
    await page.evaluate(() => window.__fdReference!.control.failAlways("auth.invitation", "network-before"))
    await openAuthKeep(page, `?route=auth.sign-up&invitation=${expired}`)
    await expect(page.getByTestId("sign-up-invitation-error")).toContainText("招待の内容を確認できませんでした")
    await page.evaluate(() => window.__fdReference!.control.failAlways("auth.invitation", null))
    await page.getByTestId("sign-up-invitation-error").getByRole("button", { name: "もう一度確認" }).click()
    await expect(page.getByTestId("sign-up")).toHaveAttribute("data-reason", "expired")
  })

  test("a signed-in user accepts an invitation; an unknown result is confirmed, not resent", async ({ page }) => {
    await openAuth(page, "sign-up")
    // 所有者が、組織に所属していない利用者（中村 葵）を招待する
    const token = await page.evaluate(async (email) => {
      const b = window.__fdReference!
      b.control.signInAs("usr_sato")
      await b.api.members.invite({ userId: "usr_sato", workspaceId: "ws_hq" }, { email, roleId: "rol_hq_member" }, { operationId: "op-invite-nakamura" })
      b.control.signInAs("usr_nakamura")
      return b.control.data().invitations.find((i) => i.email === email && i.status === "pending")!.token
    }, NAKAMURA)
    await openAuthKeep(page, `?route=auth.sign-up&invitation=${token}`)
    const accept = page.getByTestId("sign-up-accept")
    await expect(accept).toContainText("中村 葵")
    await page.evaluate(() => window.__fdReference!.control.failNext("auth.accept-invitation", "network-after"))
    await page.getByTestId("sign-up-accept-submit").click()
    await expect(page.getByTestId("sign-up-accept-unknown")).toBeVisible()
    // 結果が不明の間は、参加の操作を繰り返させない
    await expect(page.getByTestId("sign-up-accept-submit")).toHaveAttribute("aria-disabled", "true")
    expect(await requestCount(page, "auth.accept-invitation")).toBe(1)
    await page.getByTestId("sign-up-accept-confirm").click()
    await expectRoute(page, "dashboard.strategic")
    expect(await requestCount(page, "auth.accept-invitation")).toBe(1)
    const members = await page.evaluate(() => window.__fdReference!.control.data().members.filter((m) => m.userId === "usr_nakamura"))
    expect(members).toHaveLength(1)
  })

  test("a signed-in user opening the page without an invitation can continue or switch account", async ({ page }) => {
    await openAuth(page, "sign-up")
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato"))
    await expect(page.getByTestId("sign-up-signed-in")).toContainText("佐藤 花子")
    await page.getByTestId("sign-up-signed-in-continue").click()
    await expectRoute(page, "dashboard.strategic")
    await expectNoSecrets(page, [DEMO_PASSWORD])
  })
})

/** 同じ文書のまま（模擬のバックエンドの状態を保ったまま）、移動先を変える */
async function openAuthKeep(page: Page, query: string) {
  await page.evaluate((q) => {
    location.hash = `#/pages-sign-up${q}`
  }, query)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}
