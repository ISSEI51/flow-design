import { expect, test, type Page } from "@playwright/test"

import { serializeDestination } from "../src/reference"
import { collectPageErrors } from "./page-errors"
import { advance, DEMO_PASSWORD, expectRoute, lastCode, NAKAMURA, openAuth, requestCount, SATO, submitSignIn, SUZUKI, TANAKA } from "./pages-authentication-helpers"

// Authentication & Onboarding の、独立レビューで見つかった事項と、指示書の検証項目（権限の再取得の失敗、ブラウザの戻る・進む、
// paste、Checklist のスコープの変更）の検品。
collectPageErrors(test)

const nakamuraWorkspace = (page: Page) => page.evaluate(() => window.__fdReference!.control.data().members.find((m) => m.userId === "usr_nakamura")?.workspaceId ?? null)

async function createOrganization(page: Page, name: string) {
  await openAuth(page, "initial-setup")
  await submitSignIn(page, NAKAMURA)
  await page.getByTestId("initial-setup-name").fill(name)
  await page.getByTestId("initial-setup-next").click()
  await page.getByTestId("initial-setup-create").click()
  await expect(page.getByTestId("getting-started-checklist")).toBeVisible()
}

test.describe("focus and retained input when going back a step", () => {
  test("Sign In: back from multi-factor keeps the email and focuses it", { tag: "@webkit" }, async ({ page }) => {
    await openAuth(page, "sign-in")
    await submitSignIn(page, SUZUKI)
    await page.getByTestId("sign-in-mfa-back").click()
    await expect(page.getByTestId("sign-in-email")).toHaveValue(SUZUKI)
    await expect(page.getByTestId("sign-in-email")).toBeFocused()
    await expect(page.getByTestId("sign-in-password")).toHaveValue("")
  })

  test("Sign Up and Account Recovery: changing the email focuses the email field", async ({ page }) => {
    await openAuth(page, "sign-up")
    await page.getByTestId("sign-up-name").fill("戻る 太郎")
    await page.getByTestId("sign-up-email").fill("back@example.com")
    await page.getByTestId("sign-up-password").fill("new-pass-2026")
    await page.getByTestId("sign-up-terms").click()
    await page.getByTestId("sign-up-submit").click()
    await page.getByTestId("sign-up-change-email").click()
    await expect(page.getByTestId("sign-up-email")).toBeFocused()
    await expect(page.getByTestId("sign-up-email")).toHaveValue("back@example.com")
    await openAuth(page, "account-recovery")
    await page.getByTestId("recovery-email").fill(TANAKA)
    await page.getByTestId("recovery-submit").click()
    await page.getByTestId("recovery-change-email").click()
    await expect(page.getByTestId("recovery-email")).toBeFocused()
  })

  test("states that stop input move focus to the next action", async ({ page }) => {
    // 多要素認証：5 回目の誤りで、入力を止め、「ログインに戻る」へ（「あと 0 回」と示さない）
    await openAuth(page, "sign-in")
    await submitSignIn(page, SUZUKI)
    for (let i = 0; i < 5; i++) {
      await page.getByTestId("sign-in-mfa-code").fill("999999")
      await page.getByTestId("sign-in-mfa-submit").click()
      await expect.poll(() => requestCount(page, "auth.verify-mfa")).toBe(i + 1)
      await expect(page.getByTestId("sign-in-mfa-submit")).not.toHaveAttribute("data-loading", /.*/)
    }
    await expect(page.getByTestId("sign-in-mfa-error")).toContainText("確認コードの入力の上限に達しました")
    await expect(page.getByTestId("sign-in-mfa-error")).not.toContainText("あと 0 回")
    await expect(page.getByTestId("sign-in-mfa-restart")).toBeFocused()
    // 再設定：期限切れで、新しいコードの送信へ
    await openAuth(page, "account-recovery")
    await page.getByTestId("recovery-email").fill(TANAKA)
    await page.getByTestId("recovery-submit").click()
    await advance(page, 16 * 60_000)
    await page.getByTestId("recovery-code").fill((await lastCode(page, TANAKA))!)
    await page.getByTestId("recovery-verify").click()
    await expect(page.getByTestId("recovery-resend")).toBeFocused()
  })
})

test.describe("verify and resend are not run at the same time", () => {
  test("multi-factor: while the code is being verified, resend sends nothing", async ({ page }) => {
    await openAuth(page, "sign-in")
    await submitSignIn(page, SUZUKI)
    await advance(page, 31_000)
    await page.evaluate(() => window.__fdReference!.control.hold("auth.verify-mfa"))
    await page.getByTestId("sign-in-mfa-code").fill("012345")
    await page.getByTestId("sign-in-mfa-submit").click()
    await expect.poll(() => requestCount(page, "auth.verify-mfa")).toBe(1)
    await page.getByTestId("sign-in-mfa-resend").dispatchEvent("click")
    expect(await requestCount(page, "auth.resend-mfa")).toBe(0)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("auth.verify-mfa")
      await c.release({ kind: "auth.verify-mfa" })
    })
    // 照合の成功を捨てない
    await expectRoute(page, "dashboard.strategic")
  })
})

test.describe("paste and autocomplete", () => {
  test("paste is not cancelled; pasted codes with separators are normalized", { tag: "@webkit" }, async ({ page }) => {
    await openAuth(page, "sign-in")
    const notCancelled = async (testId: string, text: string) =>
      page.getByTestId(testId).evaluate((el, value) => {
        const data = new DataTransfer()
        data.setData("text/plain", value)
        return el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
      }, text)
    expect(await notCancelled("sign-in-email", SUZUKI)).toBe(true)
    expect(await notCancelled("sign-in-password", DEMO_PASSWORD)).toBe(true)
    await page.getByTestId("sign-in-email").focus()
    await page.keyboard.insertText(SUZUKI)
    await page.getByTestId("sign-in-password").focus()
    await page.keyboard.insertText(DEMO_PASSWORD)
    await page.getByTestId("sign-in-submit").click()
    await expect(page.getByTestId("sign-in-mfa-code")).toBeFocused()
    expect(await notCancelled("sign-in-mfa-code", "012-345")).toBe(true)
    // 貼り付けと同じく、まとめて入力された値（区切りを含む）を整える
    await page.keyboard.insertText("012-345")
    await expect(page.getByTestId("sign-in-mfa-code")).toHaveValue("012345")
    await expect(page.getByTestId("sign-in-mfa-code")).not.toHaveAttribute("maxlength", /.*/)
  })
})

test.describe("permission re-fetch failure", () => {
  test("sign-in: when the current permissions cannot be fetched, returnTo is not used", async ({ page }) => {
    const toList = encodeURIComponent(serializeDestination({ route: "data.list", params: {} }))
    await openAuth(page, "sign-in", `?route=auth.sign-in&returnTo=${toList}`)
    await page.evaluate(() => window.__fdReference!.control.failNext("access.get", "network-before"))
    await submitSignIn(page, SATO)
    await expectRoute(page, "dashboard.strategic")
  })

  test("checklist: an access failure is shown with a retry, not hidden", async ({ page }) => {
    await createOrganization(page, "認可の再取得の組織")
    await page.evaluate(() => window.__fdReference!.control.failAlways("access.get", "network-before"))
    // 認可の変更の知らせで、取得し直す（失敗する）
    const ws = await nakamuraWorkspace(page)
    await page.evaluate((w) => {
      const c = window.__fdReference!.control
      const role = c.data().roles.find((r) => r.workspaceId === w && r.isOwner)!
      c.setRolePermissions(role.id, [...role.permissions])
    }, ws)
    await expect(page.getByTestId("getting-started-error")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.failAlways("access.get", null))
    await page.getByTestId("getting-started-error").getByRole("button").click()
    await expect(page.getByTestId("getting-started-checklist")).toBeVisible()
  })
})

test.describe("checklist scope", () => {
  test("a role change re-derives the checklist from the same results (no member invitation for a member)", async ({ page }) => {
    await createOrganization(page, "ロール変更の組織")
    await expect(page.getByTestId("getting-started-checklist")).toContainText("4 件中 0 件完了")
    const ws = await nakamuraWorkspace(page)
    await page.evaluate((w) => {
      const c = window.__fdReference!.control
      const member = c.data().roles.find((r) => r.workspaceId === w && !r.isOwner && r.permissions.includes("customers.create") && !r.permissions.includes("members.manage"))!
      c.setMemberRole(w!, "usr_nakamura", member.id)
    }, ws)
    await expect(page.getByTestId("getting-started-checklist")).toContainText("3 件中 0 件完了")
    await expect(page.getByTestId("getting-started-checklist")).not.toContainText("メンバーを招待する")
  })
})

test.describe("browser back and forward", () => {
  test("between the authentication pages; back from Initial Setup with input asks before leaving", async ({ page }) => {
    await openAuth(page, "sign-in")
    await page.getByTestId("sign-in-sign-up").click()
    await expectRoute(page, "auth.sign-up")
    await page.goBack()
    await expectRoute(page, "auth.sign-in")
    await expect(page.getByTestId("sign-in-form")).toBeVisible()
    await page.goForward()
    await expect(page.getByTestId("sign-up-form")).toBeVisible()
    // Initial Setup：入力がある状態の戻る操作は、確かめてから移動する（ログインの画面を新しい履歴の項目で開き、ログインする。
    // ログインは、その履歴の項目を Initial Setup に置き換える。戻る先は、Sign Up）
    await page.getByTestId("sign-up-sign-in").click()
    await expectRoute(page, "auth.sign-in")
    await submitSignIn(page, NAKAMURA)
    await expectRoute(page, "auth.initial-setup")
    await page.getByTestId("initial-setup-name").fill("戻る操作の組織")
    await page.goBack()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.getByRole("alertdialog").getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("initial-setup-name")).toHaveValue("戻る操作の組織")
  })
})

test.describe("Initial Setup draft and operation", () => {
  test("discarded input is not restored the next time", async ({ page }) => {
    await openAuth(page, "initial-setup")
    await submitSignIn(page, NAKAMURA)
    await page.getByTestId("initial-setup-name").fill("破棄する組織")
    await page.getByTestId("initial-setup-sign-out").click()
    await page.getByRole("alertdialog").getByRole("button", { name: "変更を破棄" }).click()
    await expectRoute(page, "auth.sign-in")
    // hash の代入は同じ文書の中の移動で、新しい履歴の項目の画面の描画を待たない。移動の前の画面も同じログインの画面
    // （同じ test id）なので、前の画面に入力しないよう、枠が新しい履歴の項目（data-entry が 1 つ進む）を描画するまで待つ
    const entry = Number(await page.getByTestId("reference-page").getAttribute("data-entry"))
    await page.evaluate(() => {
      location.hash = "#/pages-initial-setup?route=auth.initial-setup"
    })
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-entry", String(entry + 1))
    await submitSignIn(page, NAKAMURA)
    await expect(page.getByTestId("initial-setup-name")).toHaveValue("")
    await expect(page.getByTestId("initial-setup-restored")).toHaveCount(0)
  })

  test("after a not-arrived query, changed content is sent with a new operation", async ({ page }) => {
    await openAuth(page, "initial-setup")
    await submitSignIn(page, NAKAMURA)
    await page.getByTestId("initial-setup-name").fill("最初の名前")
    await page.getByTestId("initial-setup-next").click()
    await page.evaluate(() => window.__fdReference!.control.failNext("onboarding.create-workspace", "network-before"))
    await page.getByTestId("initial-setup-create").click()
    await page.getByTestId("initial-setup-confirm").click()
    await expect(page.getByTestId("initial-setup-not-applied")).toBeVisible()
    await page.getByTestId("initial-setup-back").click()
    await page.getByTestId("initial-setup-name").fill("変えた名前")
    await page.getByTestId("initial-setup-next").click()
    await page.getByTestId("initial-setup-create").click()
    await expectRoute(page, "dashboard.strategic")
    const ops = await page.evaluate(() => window.__fdReference!.control.requests("onboarding.create-workspace").map((r) => r.operationId))
    expect(ops).toHaveLength(2)
    expect(ops[0]).not.toBe(ops[1])
  })
})

test.describe("invitation acceptance", () => {
  async function invite(page: Page) {
    return page.evaluate(async (email) => {
      const b = window.__fdReference!
      b.control.signInAs("usr_sato")
      await b.api.members.invite({ userId: "usr_sato", workspaceId: "ws_hq" }, { email, roleId: "rol_hq_member" }, { operationId: "op-invite-recheck" as never })
      b.control.signInAs("usr_nakamura")
      return b.control.data().invitations.find((i) => i.email === email && i.status === "pending")!.token
    }, NAKAMURA)
  }

  test("an already-used invitation offers to continue and moves focus there", async ({ page }) => {
    await openAuth(page, "sign-up")
    const token = await invite(page)
    await page.evaluate((t) => {
      location.hash = `#/pages-sign-up?route=auth.sign-up&invitation=${t}`
    }, token)
    await expect(page.getByTestId("sign-up-accept")).toBeVisible()
    // 別のタブで、すでに参加している
    await page.evaluate((t) => window.__fdReference!.api.auth.acceptInvitation({ userId: "usr_nakamura", token: t }, { operationId: "op-accept-elsewhere" as never }), token)
    await page.getByTestId("sign-up-accept-submit").click()
    await expect(page.getByTestId("sign-up-accept-rejected")).toHaveAttribute("data-reason", /accepted|already-member/)
    await expect(page.getByTestId("sign-up-accept-continue")).toBeFocused()
    await page.getByTestId("sign-up-accept-continue").click()
    await expectRoute(page, "dashboard.strategic")
  })

  test("a failed query keeps the focused button and is announced in an always-present region", async ({ page }) => {
    await openAuth(page, "sign-up")
    const token = await invite(page)
    await page.evaluate((t) => {
      location.hash = `#/pages-sign-up?route=auth.sign-up&invitation=${t}`
    }, token)
    await page.evaluate(() => window.__fdReference!.control.failNext("auth.accept-invitation", "network-after"))
    await page.getByTestId("sign-up-accept-submit").click()
    await expect(page.getByTestId("sign-up-accept-unknown")).toBeVisible()
    const region = page.getByTestId("sign-up-accept").locator('[data-slot="auth-blur-announcer"]')
    await page.evaluate(() => window.__fdReference!.control.failNext("operations.status", "network-before"))
    await page.getByTestId("sign-up-accept-confirm").click()
    await expect(region).toHaveText("参加できたかを確認できませんでした。通信の状態を確かめて、もう一度確認してください。")
    // 押したボタンを作り直さない（フォーカスを失わない）
    await expect(page.getByTestId("sign-up-accept-confirm")).toBeFocused()
    await page.getByTestId("sign-up-accept-confirm").click()
    await expectRoute(page, "dashboard.strategic")
  })

  test("resuming verification from Sign In does not claim that a message was just sent", async ({ page }) => {
    await openAuth(page, "sign-in")
    await page.evaluate(() => window.__fdReference!.api.auth.signUp({ name: "確認 待ち", email: "resume@example.com", password: "pending-pass-1", acceptTerms: true }))
    await submitSignIn(page, "resume@example.com", "pending-pass-1")
    await page.getByTestId("sign-in-resume-verification").click()
    const header = page.getByTestId("sign-up").locator('[data-slot="auth-layout-header"]')
    await expect(header).toContainText("に届いた確認コードを入力してください")
    await expect(header).not.toContainText("送信しました")
    await expect(page.getByTestId("sign-up-code")).toHaveAccessibleDescription(/に届いた確認コード/)
  })
})

test.describe("second review", () => {
  test("multi-factor: a verify response that arrives after going back is not applied", async ({ page }) => {
    await openAuth(page, "sign-in")
    await submitSignIn(page, SUZUKI)
    await page.evaluate(() => window.__fdReference!.control.hold("auth.verify-mfa"))
    await page.getByTestId("sign-in-mfa-code").fill("999999")
    await page.getByTestId("sign-in-mfa-submit").click()
    await expect.poll(() => requestCount(page, "auth.verify-mfa")).toBe(1)
    await page.getByTestId("sign-in-mfa-back").click()
    await expect(page.getByTestId("sign-in")).toHaveAttribute("data-step", "credentials")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("auth.verify-mfa")
      await c.release({ kind: "auth.verify-mfa" })
    })
    // 前の確認の結果（誤り）を、ログインの画面に出さない。画面も移らない
    await expect(page.getByTestId("sign-in")).toHaveAttribute("data-step", "credentials")
    await expect(page.getByTestId("sign-in-error")).toHaveText("")
    await expectRoute(page, "auth.sign-in")
  })

  test("email verification: no attempts left stops input and moves focus to resend", async ({ page }) => {
    await openAuth(page, "sign-up")
    await page.getByTestId("sign-up-name").fill("上限 太郎")
    await page.getByTestId("sign-up-email").fill("limit@example.com")
    await page.getByTestId("sign-up-password").fill("new-pass-2026")
    await page.getByTestId("sign-up-terms").click()
    await page.getByTestId("sign-up-submit").click()
    for (let i = 0; i < 5; i++) {
      await page.getByTestId("sign-up-code").fill("999999")
      await page.getByTestId("sign-up-verify").click()
      await expect.poll(() => requestCount(page, "auth.verify-email")).toBe(i + 1)
      await expect(page.getByTestId("sign-up-verify")).not.toHaveAttribute("data-loading", /.*/)
    }
    await expect(page.getByTestId("sign-up-error")).toContainText("確認コードの入力の上限に達しました")
    await expect(page.getByTestId("sign-up-code")).toBeDisabled()
    await expect(page.getByTestId("sign-up-resend")).toBeFocused()
  })

  test("Initial Setup: a not-arrived query result is announced in an always-present live region", async ({ page }) => {
    await openAuth(page, "initial-setup")
    await submitSignIn(page, NAKAMURA)
    await page.getByTestId("initial-setup-name").fill("読み上げの組織")
    await page.getByTestId("initial-setup-next").click()
    const region = page.getByTestId("initial-setup").locator('[data-slot="auth-blur-announcer"]')
    await expect(region).toHaveAttribute("aria-live", "polite")
    await expect(region).toHaveText("")
    await page.evaluate(() => window.__fdReference!.control.failNext("onboarding.create-workspace", "network-before"))
    await page.getByTestId("initial-setup-create").click()
    await page.getByTestId("initial-setup-confirm").click()
    await expect(region).toHaveText("組織は作成されていませんでした。入力した内容で、もう一度作成できます。")
  })
})

test.describe("third review", () => {
  test("Initial Setup: after a not-arrived query, focus moves to the create button", async ({ page }) => {
    await openAuth(page, "initial-setup")
    await submitSignIn(page, NAKAMURA)
    await page.getByTestId("initial-setup-name").fill("フォーカスの組織")
    await page.getByTestId("initial-setup-next").click()
    await page.evaluate(() => window.__fdReference!.control.failNext("onboarding.create-workspace", "network-before"))
    await page.getByTestId("initial-setup-create").click()
    await page.getByTestId("initial-setup-confirm").click()
    await expect(page.getByTestId("initial-setup-not-applied")).toBeVisible()
    await expect(page.getByTestId("initial-setup-create")).toBeFocused()
  })

  test("Initial Setup: an unresolved restore keeps the retry button and announces each failure", async ({ page }) => {
    await openAuth(page, "initial-setup")
    await submitSignIn(page, NAKAMURA)
    await page.getByTestId("initial-setup-name").fill("照会できない組織")
    await page.getByTestId("initial-setup-next").click()
    // 届かなかった作成（組織はまだない）。照会もできない間は、入力を表示せず、照会をやり直す
    await page.evaluate(() => window.__fdReference!.control.failNext("onboarding.create-workspace", "network-before"))
    await page.getByTestId("initial-setup-create").click()
    await expect(page.getByTestId("initial-setup-unknown")).toBeVisible()
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.expireSession()
      c.failAlways("operations.status", "network-before")
    })
    await page.getByTestId("reauth-password").fill(DEMO_PASSWORD)
    await page.getByTestId("reauth-submit").click()
    const screen = page.getByTestId("initial-setup-unresolved")
    await expect(screen).toBeVisible()
    // 入力を表示しない
    await expect(page.getByTestId("initial-setup-name")).toHaveCount(0)
    await page.getByTestId("initial-setup-unresolved-retry").click()
    await expect(screen.locator('[data-slot="auth-blur-announcer"]')).toHaveText("前回の作成の結果を、もう一度確認できませんでした。通信の状態を確かめて、もう一度確認してください。")
    await expect(page.getByTestId("initial-setup-unresolved-retry")).toBeFocused()
    await page.evaluate(() => window.__fdReference!.control.failAlways("operations.status", null))
    await page.getByTestId("initial-setup-unresolved-retry").click()
    // 届いていなかった：入力を戻し、同じ内容で作成できる（作成し直す前に、結果を確かめた）
    await expect(page.getByTestId("initial-setup-restored")).toContainText("前回の作成は届いていませんでした")
    await expect(page.getByTestId("initial-setup-name")).toHaveCount(0)
    expect(await requestCount(page, "onboarding.create-workspace")).toBe(1)
  })

  test("Sign In: the rate-limit message does not change while it is shown", async ({ page }) => {
    await openAuth(page, "sign-in")
    for (let i = 0; i < 5; i++) {
      await submitSignIn(page, TANAKA, `wrong-${i}`)
      await expect.poll(() => requestCount(page, "auth.sign-in")).toBe(i + 1)
      await expect(page.getByTestId("sign-in-submit")).not.toHaveAttribute("data-loading", /.*/)
    }
    await submitSignIn(page, TANAKA, DEMO_PASSWORD)
    const error = page.getByTestId("sign-in-error")
    await expect(error.locator('[data-kind="rate-limited"]')).toBeVisible()
    const shown = await error.innerText()
    await advance(page, 5 * 60_000)
    expect(await error.innerText()).toBe(shown)
  })

  test("Sign In: an expired multi-factor code stops input until a new code is sent", async ({ page }) => {
    await openAuth(page, "sign-in")
    await submitSignIn(page, SUZUKI)
    await advance(page, 6 * 60_000)
    await page.getByTestId("sign-in-mfa-code").fill("012345")
    await page.getByTestId("sign-in-mfa-submit").click()
    await expect(page.getByTestId("sign-in-mfa-error")).toContainText("確認コードの有効期限が切れました")
    await expect(page.getByTestId("sign-in-mfa-code")).toBeDisabled()
    await expect(page.getByTestId("sign-in-mfa-resend")).toBeFocused()
    await page.getByTestId("sign-in-mfa-resend").click()
    await expect(page.getByTestId("sign-in-mfa-code")).toBeEnabled()
    await page.getByTestId("sign-in-mfa-code").fill("012345")
    await page.getByTestId("sign-in-mfa-submit").click()
    await expectRoute(page, "dashboard.strategic")
  })
})

test.describe("fourth and fifth review", () => {
  test("Account Recovery: a lost resend response restores the code input and focuses it", async ({ page }) => {
    await openAuth(page, "account-recovery")
    await page.getByTestId("recovery-email").fill(TANAKA)
    await page.getByTestId("recovery-submit").click()
    await advance(page, 16 * 60_000)
    await page.getByTestId("recovery-code").fill((await lastCode(page, TANAKA))!)
    await page.getByTestId("recovery-verify").click()
    await expect(page.getByTestId("recovery-code")).toBeDisabled()
    // 応答の後に通信が切れた：サーバーは新しいコードを送っている。届いたコードを入力できる
    await page.evaluate(() => window.__fdReference!.control.failNext("auth.request-recovery", "network-after"))
    await page.getByTestId("recovery-resend").press("Enter")
    await expect(page.getByTestId("recovery-error")).toContainText("確認コードを送信できたかを確認できませんでした")
    await expect(page.getByTestId("recovery-code")).toBeEnabled()
    await expect(page.getByTestId("recovery-code")).toBeFocused()
    await page.getByTestId("recovery-code").fill((await lastCode(page, TANAKA))!)
    await page.getByTestId("recovery-verify").click()
    await expect(page.getByTestId("recovery")).toHaveAttribute("data-step", "password")
  })

  test("Initial Setup: a query result on the first step moves focus to the step heading", async ({ page }) => {
    await openAuth(page, "initial-setup")
    await submitSignIn(page, NAKAMURA)
    await page.getByTestId("initial-setup-name").fill("見出しの組織")
    await page.getByTestId("initial-setup-next").click()
    await page.evaluate(() => window.__fdReference!.control.failNext("onboarding.create-workspace", "network-before"))
    await page.getByTestId("initial-setup-create").click()
    await expect(page.getByTestId("initial-setup-unknown")).toBeVisible()
    await page.getByTestId("initial-setup-back").click()
    await expect(page.getByTestId("initial-setup")).toHaveAttribute("data-step", "organization")
    await page.getByTestId("initial-setup-confirm").click()
    await expect(page.getByTestId("initial-setup-not-applied")).toBeVisible()
    await expect(page.getByTestId("initial-setup-title")).toBeFocused()
  })
})

test.describe("checklist visibility while saving (Registry GettingStartedChecklist disabled)", () => {
  test("saving and an unknown result lock the visibility controls; the result is confirmed, not resent", { tag: "@webkit" }, async ({ page }) => {
    await createOrganization(page, "保存中の組織")
    const checklist = page.getByTestId("getting-started-checklist")
    // 保存中：表示の状態の変更を受け付けない。理由を説明として示す。作業の画面への移動は止めない
    await page.evaluate(() => window.__fdReference!.control.hold("onboarding.checklist-visibility"))
    await checklist.getByRole("button", { name: "折りたたむ" }).click()
    const hide = checklist.getByRole("button", { name: "非表示にする" })
    await expect(hide).toHaveAttribute("aria-disabled", "true")
    await expect(hide).toHaveAccessibleDescription("表示の状態を保存しています。")
    await expect(checklist.getByRole("button", { name: "作業を表示" })).toBeFocused()
    await hide.dispatchEvent("click")
    expect(await requestCount(page, "onboarding.checklist-visibility")).toBe(1)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("onboarding.checklist-visibility")
      await c.release({ kind: "onboarding.checklist-visibility" })
    })
    await expect(hide).not.toHaveAttribute("aria-disabled", /.*/)
    // 結果が不明：確認するまで変えられない。確認は照会で行い、保存を送り直さない
    await page.evaluate(() => window.__fdReference!.control.failNext("onboarding.checklist-visibility", "network-after"))
    await hide.click()
    const reopen = page.getByTestId("getting-started-reopen")
    await expect(page.getByTestId("getting-started-message")).toContainText("表示の状態を保存できたかを確認できませんでした")
    await expect(reopen).toHaveAttribute("aria-disabled", "true")
    // 無効の理由を、再表示の入口の説明として関連付ける（マウスを乗せない利用者にも伝える）
    await expect(reopen).toHaveAccessibleDescription(/確認するまで、表示を変えられません/)
    await page.getByTestId("getting-started-check").click()
    await expect(page.getByTestId("getting-started-message")).toHaveCount(0)
    await expect(reopen).not.toHaveAttribute("aria-disabled", /.*/)
    expect(await requestCount(page, "onboarding.checklist-visibility")).toBe(2)
    await reopen.click()
    await expect(page.getByTestId("getting-started-checklist")).toBeVisible()
  })
})

