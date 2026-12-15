import { expect, test, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"
import { advance, DEMO_PASSWORD, expectNoSecrets, expectRoute, lastCode, openAuth, requestCount, submitSignIn, TANAKA } from "./pages-authentication-helpers"

// Account Recovery（#/pages-account-recovery）の検品。申請 → 一般化した案内と確認コード → 新しいパスワード → ログインの画面。
collectPageErrors(test)

const NEW_PASSWORD = "renewed-pass-2026"

async function request(page: Page, email: string) {
  await page.getByTestId("recovery-email").fill(email)
  await page.getByTestId("recovery-submit").click()
  await expect(page.getByTestId("recovery")).toHaveAttribute("data-step", "code")
}

async function enterCode(page: Page, code: string) {
  await page.getByTestId("recovery-code").fill(code)
  await page.getByTestId("recovery-verify").click()
}

test.describe("Account Recovery", () => {
  test("the confirmation does not reveal whether the account exists", { tag: "@webkit" }, async ({ page }) => {
    await openAuth(page, "account-recovery")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("パスワードを再設定")
    await expect(page.getByTestId("recovery-email")).toHaveAttribute("autocomplete", "email")
    // 入力する値と送られるものは、メールアドレスの欄と「確認コードを送信」のボタンで分かるため、説明の文を置かない
    await expect(page.getByTestId("recovery").locator('[data-slot="auth-layout-description"]')).toHaveCount(0)
    await expect(page.getByTestId("recovery-submit")).toHaveText("確認コードを送信")
    await request(page, TANAKA)
    const header = page.getByTestId("recovery").locator('[data-slot="auth-layout-header"]')
    const known = (await header.innerText()).replace(TANAKA, "<email>")
    await page.getByTestId("recovery-change-email").click()
    await request(page, "nobody@example.com")
    expect((await header.innerText()).replace("nobody@example.com", "<email>")).toBe(known)
    expect(known).toContain("がアカウントに登録されている場合は、確認コードを送信しました")
    // 登録のないメールアドレスには、何も送らない（模擬の送信の記録）
    expect(await page.evaluate(() => window.__fdReference!.control.outbox("nobody@example.com").length)).toBe(0)
    // 登録のないメールアドレスのコードの照合も、同じ規則で失敗する
    await enterCode(page, "123456")
    await expect(page.getByTestId("recovery-error")).toContainText("あと 4 回入力できます")
  })

  test("valid code → new password with a read-only username → sign in again with the new password", async ({ page }) => {
    await openAuth(page, "account-recovery")
    await request(page, TANAKA)
    const code = await lastCode(page, TANAKA)
    expect(code).toMatch(/^\d{6}$/)
    await enterCode(page, code!)
    await expect(page.getByTestId("recovery")).toHaveAttribute("data-step", "password")
    await expect(page.getByTestId("recovery-username")).toHaveValue(TANAKA)
    await expect(page.getByTestId("recovery-username")).toHaveAttribute("autocomplete", "username")
    await expect(page.getByTestId("recovery-username")).toHaveAttribute("readonly", "")
    await expect(page.getByTestId("recovery-password")).toHaveAttribute("autocomplete", "new-password")
    await page.getByTestId("recovery-password").fill("short")
    await page.getByTestId("recovery-reset").click()
    await expect(page.getByTestId("recovery")).toContainText("パスワードの要件を満たしていません")
    expect(await requestCount(page, "auth.reset-password")).toBe(0)
    await page.getByTestId("recovery-password").fill(NEW_PASSWORD)
    await page.getByTestId("recovery-reset").click()
    // 自動でログインせず、ログインの画面で知らせる（成功の Dialog を出さない）
    await expectRoute(page, "auth.sign-in")
    await expect(page.getByTestId("sign-in-status")).toHaveText("パスワードを再設定しました。新しいパスワードでログインしてください。")
    await expect(page.getByTestId("sign-in-email")).toHaveValue(TANAKA)
    expect(await page.evaluate(() => window.__fdReference!.api.auth.session())).toBeNull()
    await submitSignIn(page, TANAKA, DEMO_PASSWORD)
    await expect(page.getByTestId("sign-in-error")).toContainText("メールアドレスまたはパスワードが正しくありません")
    await submitSignIn(page, TANAKA, NEW_PASSWORD)
    await expectRoute(page, "dashboard.strategic")
    // 手続きの値、確認コード、パスワードを、URL、履歴、ストレージに残さない
    await expectNoSecrets(page, [NEW_PASSWORD, code!, "rcv-"])
  })

  test("expired, used and rate-limited codes are distinguished and offer a new code", async ({ page }) => {
    await openAuth(page, "account-recovery")
    await request(page, TANAKA)
    const first = await lastCode(page, TANAKA)
    // 期限切れ
    await advance(page, 16 * 60_000)
    await enterCode(page, first!)
    await expect(page.getByTestId("recovery-error")).toContainText("確認コードの有効期限が切れました")
    await expect(page.getByTestId("recovery-code")).toBeDisabled()
    await page.getByTestId("recovery-error").getByRole("button", { name: "新しいコードを送信" }).click()
    await expect(page.getByTestId("recovery-status")).toHaveText("新しい確認コードを送信しました。前のコードは使えません。")
    const second = await lastCode(page, TANAKA)
    expect(second).not.toBe(first)
    // 使用済み：別の画面（別のタブ）で同じコードを使った
    await page.evaluate(([email, code]) => window.__fdReference!.api.auth.verifyRecoveryCode({ email, code }), [TANAKA, second!] as const)
    await enterCode(page, second!)
    await expect(page.getByTestId("recovery-error")).toContainText("この確認コードは、すでに使われています")
    // 入力の上限
    await advance(page, 31_000)
    await page.getByTestId("recovery-error").getByRole("button", { name: "新しいコードを送信" }).click()
    await expect(page.getByTestId("recovery-code")).toBeEnabled()
    for (let i = 0; i < 5; i++) {
      await enterCode(page, "000000")
      await expect(page.getByTestId("recovery-verify")).not.toHaveAttribute("data-loading", /.*/)
    }
    await expect(page.getByTestId("recovery-error")).toContainText("確認コードの入力の上限に達しました")
  })

  for (const mode of ["network-before", "network-after"] as const) {
    test(`a request whose response did not arrive (${mode}) is reported as unconfirmed, not as sent or not sent`, async ({ page }) => {
      await openAuth(page, "account-recovery")
      await page.evaluate((m) => window.__fdReference!.control.failNext("auth.request-recovery", m), mode)
      await page.getByTestId("recovery-email").fill(TANAKA)
      await page.getByTestId("recovery-submit").click()
      // 応答が届かなかった：送信したとも、送信していないとも断定しない（network-after では、サーバーは送信している）
      await expect(page.getByTestId("recovery-error")).toContainText("確認コードを送信できたかを確認できませんでした")
      await expect(page.getByTestId("recovery")).toHaveAttribute("data-step", "request")
      expect(await page.evaluate((e) => window.__fdReference!.control.outbox(e).length, TANAKA)).toBe(mode === "network-after" ? 1 : 0)
    })
  }

  test("an unknown reset result is not shown as success", async ({ page }) => {
    await openAuth(page, "account-recovery")
    await request(page, TANAKA)
    await enterCode(page, (await lastCode(page, TANAKA))!)
    await page.evaluate(() => window.__fdReference!.control.failNext("auth.reset-password", "network-after"))
    await page.getByTestId("recovery-password").fill(NEW_PASSWORD)
    await page.getByTestId("recovery-reset").click()
    await expect(page.getByTestId("recovery-unknown")).toContainText("パスワードを変更できたかを確認できませんでした")
    await expectRoute(page, "auth.recovery")
    // 送り直すと、手続きは使用済み（パスワードは変更されていた）
    await page.getByTestId("recovery-reset").click()
    await expect(page.getByTestId("recovery-error")).toContainText("すでに使われたか、有効期限が切れています")
    await page.getByTestId("recovery-error").getByRole("button", { name: "最初からやり直す" }).click()
    await expect(page.getByTestId("recovery")).toHaveAttribute("data-step", "request")
  })
})
