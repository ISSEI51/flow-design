import { expect, test } from "@playwright/test"

import { serializeDestination } from "../src/reference"
import { collectPageErrors } from "./page-errors"
import { advance, DEMO_PASSWORD, expectNoSecrets, expectRoute, NAKAMURA, openAuth, requestCount, SATO, submitSignIn, SUZUKI, TANAKA } from "./pages-authentication-helpers"
import { pressWhileRuleErrorAppears } from "./rule-error-layout"

// Sign In（#/pages-sign-in）の検品。Registry の SignInPage を、模擬のバックエンドに接続したプレビューで確かめる。
collectPageErrors(test)

test.describe("Sign In", () => {
  test("layout: one h1, 400px column, full-width primary button, autocomplete and no product introduction", { tag: "@webkit" }, async ({ page }) => {
    await openAuth(page, "sign-in")
    const layout = page.getByTestId("sign-in")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("ログイン")
    await expect(page.locator("main")).toHaveCount(1)
    await expect(page.getByTestId("sign-in-email")).toHaveAttribute("autocomplete", "username")
    await expect(page.getByTestId("sign-in-email")).toHaveAttribute("type", "email")
    await expect(page.getByTestId("sign-in-password")).toHaveAttribute("autocomplete", "current-password")
    await expect(page.getByTestId("sign-in-password")).not.toHaveAttribute("maxlength", /.*/)
    const column = await layout.locator('[data-slot="auth-layout-column"]').boundingBox()
    expect(column!.width).toBeLessThanOrEqual(400)
    const submit = await page.getByTestId("sign-in-submit").boundingBox()
    expect(Math.round(submit!.width)).toBe(Math.round(column!.width))
    // 製品の紹介（split の横の面）を置かない
    await expect(page.locator('[data-slot="auth-layout-aside"]')).toHaveCount(0)
    // デモの認証情報を示し、実際の認証情報を求めない
    await expect(page.getByTestId("auth-demo")).toContainText("実際のパスワードや認証情報を入力しないでください")
  })

  test("empty submit shows errors next to the fields, focuses the first one and sends no request", async ({ page }) => {
    await openAuth(page, "sign-in")
    await page.getByTestId("sign-in-submit").click()
    await expect(page.getByTestId("sign-in-email")).toBeFocused()
    await expect(page.getByTestId("sign-in-form")).toContainText("メールアドレスを入力してください")
    await expect(page.getByTestId("sign-in-form")).toContainText("パスワードを入力してください")
    expect(await requestCount(page, "auth.sign-in")).toBe(0)
  })

  test("the sign-in password is not checked against the new-password policy and is sent unchanged", async ({ page }) => {
    await openAuth(page, "sign-in")
    // 空白だけ、短いパスワードも送信する（ログインでは空かどうかだけを確かめる）
    await submitSignIn(page, SATO, " a ")
    await expect(page.getByTestId("sign-in-error")).toContainText("メールアドレスまたはパスワードが正しくありません")
    expect(await requestCount(page, "auth.sign-in")).toBe(1)
  })

  test("a wrong password and an unknown account show the same message without moving focus", async ({ page }) => {
    await openAuth(page, "sign-in")
    await submitSignIn(page, SATO, "wrong-password")
    const error = page.getByTestId("sign-in-error")
    await expect(error).toHaveAttribute("role", "alert")
    await expect(error).toContainText("メールアドレスまたはパスワードが正しくありません")
    const known = await error.innerText()
    await expect(page.getByTestId("sign-in-submit")).toBeFocused()
    await submitSignIn(page, "nobody@example.com", "wrong-password")
    await expect(error).toContainText("メールアドレスまたはパスワードが正しくありません")
    expect(await error.innerText()).toBe(known)
    // 次の行動（パスワードの再設定）は、フォームの中の操作で示す（Alert に同じ操作を重ねない）
    await expect(error.getByRole("button")).toHaveCount(0)
    await expect(page.getByTestId("sign-in-forgot")).toBeVisible()
  })

  test("network failure, service outage and rate limit are distinguished", async ({ page }) => {
    await openAuth(page, "sign-in")
    const error = page.getByTestId("sign-in-error")
    await page.evaluate(() => window.__fdReference!.control.failNext("auth.sign-in", "network-before"))
    await submitSignIn(page, SATO, "anything")
    await expect(error).toContainText("サーバーに接続できませんでした")
    await expect(error.locator('[data-kind="network"]')).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.setServiceHealth("auth", "outage"))
    await page.getByTestId("sign-in-submit").click()
    await expect(error.locator('[data-kind="service-unavailable"]')).toBeVisible()
    await expect(error).toContainText("入力した内容の誤りではありません")
    await page.evaluate(() => window.__fdReference!.control.setServiceHealth("auth", "operational"))
    // 5 回の失敗で、試行回数の制限（時間をおくことを示す）
    const before = await requestCount(page, "auth.sign-in")
    for (let i = 0; i < 5; i++) {
      await submitSignIn(page, TANAKA, `wrong-${i}`)
      await expect.poll(() => requestCount(page, "auth.sign-in")).toBe(before + i + 1)
      await expect(page.getByTestId("sign-in-submit")).not.toHaveAttribute("data-loading", /.*/)
      await expect(error).toContainText("正しくありません")
    }
    await submitSignIn(page, TANAKA, DEMO_PASSWORD)
    await expect(error.locator('[data-kind="rate-limited"]')).toBeVisible()
    await expect(error).toContainText("分ほど時間をおいてから")
  })

  test("pressing Enter repeatedly while the request is pending sends it once; success moves to the start page", async ({ page }) => {
    await openAuth(page, "sign-in")
    await page.evaluate(() => window.__fdReference!.control.hold("auth.sign-in"))
    await page.getByTestId("sign-in-email").fill(SATO)
    await page.getByTestId("sign-in-password").fill(DEMO_PASSWORD)
    await page.getByTestId("sign-in-password").press("Enter")
    await page.getByTestId("sign-in-password").press("Enter")
    // Loading 中のボタンは押せない表示（aria-disabled）。押下のイベントを直接送っても、要求を重ねない
    await page.getByTestId("sign-in-submit").dispatchEvent("click")
    await expect.poll(() => requestCount(page, "auth.sign-in")).toBe(1)
    await expect(page.getByTestId("sign-in-submit")).toHaveAttribute("aria-disabled", "true")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("auth.sign-in")
      await c.release({ kind: "auth.sign-in" })
    })
    // 成功の Dialog を出さず、既定の画面（個人の設定の最初に開く画面）へ移る
    await expectRoute(page, "dashboard.strategic")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    expect(await requestCount(page, "auth.sign-in")).toBe(1)
    await expectNoSecrets(page, [DEMO_PASSWORD])
  })

  test("returnTo is honored only for a destination the user can open now", async ({ page }) => {
    const toList = encodeURIComponent(serializeDestination({ route: "data.list", params: { status: "archived" } }))
    await openAuth(page, "sign-in", `?route=auth.sign-in&returnTo=${toList}`)
    await submitSignIn(page, SATO)
    await expectRoute(page, "data.list")
    expect(page.url()).toContain("status=archived")
    // 閲覧者（members.view はあるが、roles.view がない）に、ロールの画面の復帰先は使わない
    const toRoles = encodeURIComponent(serializeDestination({ route: "admin.roles", params: {} }))
    await openAuth(page, "sign-in", `?route=auth.sign-in&returnTo=${toRoles}`)
    await submitSignIn(page, TANAKA)
    await expectRoute(page, "dashboard.strategic")
    // 外部の URL は、復帰先として解釈しない
    await openAuth(page, "sign-in", `?route=auth.sign-in&returnTo=${encodeURIComponent("https://evil.example/")}`)
    await submitSignIn(page, SATO)
    await expectRoute(page, "dashboard.strategic")
    expect(page.url()).not.toContain("evil.example")
  })

  test("a user without an organization goes to Initial Setup", async ({ page }) => {
    await openAuth(page, "sign-in")
    await submitSignIn(page, NAKAMURA)
    await expectRoute(page, "auth.initial-setup")
    await expect(page.getByTestId("initial-setup")).toBeVisible()
  })

  test("multi-factor: one code field, leading zero kept, not signed in until verified, wrong code shows attempts", { tag: "@webkit" }, async ({ page }) => {
    await openAuth(page, "sign-in")
    await submitSignIn(page, SUZUKI)
    const mfa = page.getByTestId("sign-in-mfa")
    await expect(mfa).toBeVisible()
    await expect(page.getByTestId("sign-in-mfa-code")).toBeFocused()
    await expect(page.getByTestId("sign-in-mfa-code")).toHaveAttribute("autocomplete", "one-time-code")
    await expect(page.getByTestId("sign-in-mfa-code")).toHaveAttribute("inputmode", "numeric")
    await expect(mfa.locator("input")).toHaveCount(1)
    // 追加の確認の前は、ログインしていない
    expect(await page.evaluate(() => window.__fdReference!.api.auth.session())).toBeNull()
    // パスワードを、もう一度求めない
    await expect(page.getByTestId("sign-in-password")).toHaveCount(0)
    await page.getByTestId("sign-in-mfa-code").fill("12345")
    await page.getByTestId("sign-in-mfa-submit").click()
    await expect(mfa).toContainText("確認コードは 6 桁で入力してください（入力：5 桁）")
    expect(await requestCount(page, "auth.verify-mfa")).toBe(0)
    await page.getByTestId("sign-in-mfa-code").fill("000000")
    await page.getByTestId("sign-in-mfa-submit").click()
    await expect(page.getByTestId("sign-in-mfa-error")).toContainText("あと 4 回入力できます")
    // 先頭の 0 を保つ（全角の数字と区切りも、製品の指定で整える）
    await page.getByTestId("sign-in-mfa-code").fill("０１２ ３４５")
    await expect(page.getByTestId("sign-in-mfa-code")).toHaveValue("012345")
    await page.getByTestId("sign-in-mfa-submit").click()
    await expectRoute(page, "dashboard.strategic")
    await expectNoSecrets(page, [DEMO_PASSWORD, "012345"])
  })

  test("multi-factor: resend waits for the server interval; verify and resend are not run at the same time", async ({ page }) => {
    await openAuth(page, "sign-in")
    await submitSignIn(page, SUZUKI)
    await page.getByTestId("sign-in-mfa-resend").click()
    await expect(page.getByTestId("sign-in-mfa-resend-wait")).toHaveText("30 秒後に再送信できます")
    await expect(page.getByTestId("sign-in-mfa-resend")).toHaveAttribute("aria-disabled", "true")
    await advance(page, 31_000)
    await expect(page.getByTestId("sign-in-mfa-resend-wait")).toHaveText("")
    // 照合の応答を待つ間は、再送信できない（再送で世代が進むと、照合の結果を捨ててしまうため）
    await page.evaluate(() => window.__fdReference!.control.hold("auth.verify-mfa"))
    await page.getByTestId("sign-in-mfa-code").fill("999999")
    await page.getByTestId("sign-in-mfa-submit").click()
    await expect.poll(() => requestCount(page, "auth.verify-mfa")).toBe(1)
    await expect(page.getByTestId("sign-in-mfa-resend")).toHaveAttribute("aria-disabled", "true")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("auth.verify-mfa")
      await c.release({ kind: "auth.verify-mfa" })
    })
    await expect(page.getByTestId("sign-in-mfa-error")).toContainText("あと 4 回入力できます")
    // 再送信した後は、前のコードの誤りの表示を消し、新しいコードを入力できる
    await page.getByTestId("sign-in-mfa-resend").click()
    await expect(page.getByTestId("sign-in-mfa-status")).toHaveText("確認コードを送信しました。")
    await expect(page.getByTestId("sign-in-mfa-error")).toHaveText("")
    expect(await requestCount(page, "auth.resend-mfa")).toBe(2)
  })

  test("multi-factor: back to sign in returns to the credentials without the password", async ({ page }) => {
    await openAuth(page, "sign-in")
    await submitSignIn(page, SUZUKI)
    await page.getByTestId("sign-in-mfa-back").click()
    await expect(page.getByTestId("sign-in")).toHaveAttribute("data-step", "credentials")
    await expect(page.getByTestId("sign-in-password")).toHaveValue("")
  })

  test("status from the previous screen and the signed-in notice", async ({ page }) => {
    await openAuth(page, "sign-in", "?route=auth.sign-in&reason=reset")
    await expect(page.getByTestId("sign-in-status")).toHaveText("パスワードを再設定しました。新しいパスワードでログインしてください。")
    // この画面の操作によらずにログインした（別のタブなど）：自動で移らず、続けるか、別のアカウントにするかを示す
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato"))
    const notice = page.getByTestId("sign-in-signed-in")
    await expect(notice).toContainText("佐藤 花子")
    await expectRoute(page, "auth.sign-in")
    await notice.getByRole("button", { name: "別のアカウントでログイン" }).click()
    await expect(page.getByTestId("sign-in-form")).toBeVisible()
    expect(await page.evaluate(() => window.__fdReference!.api.auth.session())).toBeNull()
  })

  test("an unverified account can return to the email confirmation", async ({ page }) => {
    await openAuth(page, "sign-in")
    await page.evaluate(() =>
      window.__fdReference!.api.auth.signUp({ name: "確認 待ち", email: "pending@example.com", password: "pending-pass-1", acceptTerms: true })
    )
    await submitSignIn(page, "pending@example.com", "pending-pass-1")
    await expect(page.getByTestId("sign-in-error")).toContainText("メールアドレスの確認が済んでいません")
    await page.getByTestId("sign-in-resume-verification").click()
    await expectRoute(page, "auth.sign-up")
    await expect(page.getByTestId("sign-up")).toHaveAttribute("data-step", "verify")
    // メールアドレスは、URL に入れずに引き継ぐ
    expect(page.url()).not.toContain("pending")
  })
})

// Item 50：メールアドレスの形式の誤り（EmailField。ログイン、登録、再設定の申請で共有する）は、配置を変えずに示す。Blur で出るため、
// 次の欄やボタンを押した mousedown の時点で出る。以前は誤りの文が入力欄の下に入り、項目が高くなって、押しているパスワードの欄や送信の
// ボタンが動いた（離した位置が外れ、押した操作が失われる）。短い文はラベルの行の終わり、アイコンは入力欄の中、全文は入力欄の説明
test.describe("EmailField: format errors that appear on blur do not move the pressed control (item 50)", { tag: "@webkit" }, () => {
  const CASES = [
    { locale: "ja", preview: "sign-in", testId: "sign-in", value: "name＠example.com", press: "sign-in-password", short: "「@」を半角に", full: "全角の「＠」を、半角の「@」にしてください" },
    { locale: "ja", preview: "sign-up", testId: "sign-up", value: "name@", press: "sign-up-password", short: "「@」の後を入力", full: "「@」の後にドメイン名を入力してください（例：example.com）" },
    { locale: "ja", preview: "account-recovery", testId: "recovery", value: "na me@example.com", press: "recovery-submit", short: "空白なしで入力", full: "空白を取り除いてください" },
    { locale: "en", preview: "sign-in", testId: "sign-in", value: "name＠example.com", press: "sign-in-password", short: "Half-width \"@\"", full: "Please change full-width \"@\" to half-width \"@\"" },
  ] as const
  for (const c of CASES) {
    test(`${c.locale}: ${c.preview}: "${c.value}" shows ${c.short} while ${c.press} is pressed; the field keeps its height, the pressed control stays and receives the click`, async ({ page }) => {
      await page.goto(`/${c.locale === "en" ? "?locale=en" : ""}#/pages-${c.preview}`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      const control = page.getByTestId(`${c.testId}-email`)
      await control.fill("x")
      await control.fill(c.value)
      await pressWhileRuleErrorAppears(page, control, page.getByTestId(c.press), c)
      if (c.press.endsWith("-password")) await expect(page.getByTestId(c.press)).toBeFocused()
      // 送信のボタンは、形式の誤りがあるため送らない（申請の要求は 0 件）
      else expect(await requestCount(page, "auth.request-recovery")).toBe(0)
    })
  }
})
