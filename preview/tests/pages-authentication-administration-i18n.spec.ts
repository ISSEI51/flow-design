import { expect, test, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"
import { DEMO_PASSWORD, NAKAMURA, SATO, submitSignIn } from "./pages-authentication-helpers"

collectPageErrors(test)

const japaneseText = /[\u3000-\u30ff\u3400-\u9fff\uff01-\uff60]/

async function open(page: Page, id: string, locale: "ja" | "en", route = "") {
  await page.goto(`/?locale=${locale}#/pages-${id}${route}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}

for (const locale of ["ja", "en"] as const) {
  const english = locale === "en"

  test(`${locale}: sign-in validation and successful navigation`, async ({ page }) => {
    await open(page, "sign-in", locale)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(english ? "Sign in" : "ログイン")
    await expect(page.getByRole("link", { name: english ? "Skip to main content" : "メインコンテンツへ移動" })).toHaveCount(1)
    // 登録へのリンクには、前置きの文を置かない（リンクの名前で分かる）
    await expect(page.getByTestId("sign-in-sign-up").locator("xpath=..")).toHaveText(english ? "Create an account" : "アカウントを作成")
    await page.getByTestId("sign-in-submit").click()
    await expect(page.getByTestId("sign-in-form")).toContainText(english ? "Please enter your email address" : "メールアドレスを入力してください")
    await expect(page.getByTestId("sign-in-email")).toBeFocused()
    await submitSignIn(page, SATO, DEMO_PASSWORD)
    await expect(page).toHaveURL(/route=dashboard\.strategic/)
  })

  test(`${locale}: sign-up validation and navigation to sign-in`, async ({ page }) => {
    await open(page, "sign-up", locale)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(english ? "Create an account" : "アカウントを作成")
    // ログインへのリンクには、前置きの文を置かない（リンクの名前で分かる）
    await expect(page.getByTestId("sign-up-sign-in").locator("xpath=..")).toHaveText(english ? "Sign in" : "ログイン")
    await page.getByTestId("sign-up-submit").click()
    await expect(page.getByTestId("sign-up-form")).toContainText(english ? "Please enter your name" : "氏名を入力してください")
    await page.getByTestId("sign-up-sign-in").click()
    await expect(page).toHaveURL(/route=auth\.sign-in/)
  })

  test(`${locale}: account recovery requests a code without revealing account existence`, async ({ page }) => {
    await open(page, "account-recovery", locale)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(english ? "Reset password" : "パスワードを再設定")
    await page.getByTestId("recovery-email").fill(SATO)
    await page.getByTestId("recovery-submit").click()
    await expect(page.getByTestId("recovery")).toHaveAttribute("data-step", "code")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(english ? "Enter verification code" : "確認コードを入力")
    await expect(page.getByTestId("recovery-code")).toBeVisible()
  })

  test(`${locale}: initial setup creates an organization with the same defaults`, async ({ page }) => {
    await open(page, "initial-setup", locale)
    await submitSignIn(page, NAKAMURA)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(english ? "Create organization" : "組織を作成")
    await page.getByTestId("initial-setup-name").fill("Example Studio")
    await page.getByTestId("initial-setup-next").click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(english ? "Region and fiscal year" : "地域と会計年度")
    // 既定値は入力欄に表示する。手順の説明の文では繰り返さない（README 原則 04）
    await expect(page.getByTestId("initial-setup-requirement")).toHaveText(english
      ? "This step is optional. You can change these later in organization settings."
      : "任意の手順です。あとで組織の設定で変更できます。")
    await expect(page.getByTestId("initial-setup")).toContainText(english ? "Japan time (Tokyo)" : "日本時間（東京）")
    await expect(page.getByTestId("initial-setup")).toContainText(english ? "April" : "4 月")
    await page.getByTestId("initial-setup-create").click()
    await expect(page).toHaveURL(/route=dashboard\.strategic/)
    const workspaces = await page.evaluate(() => window.__fdReference!.control.data().workspaces.filter((w) => w.name === "Example Studio"))
    expect(workspaces).toHaveLength(1)
    expect(workspaces[0]).toMatchObject({ timeZone: "Asia/Tokyo", fiscalYearStartMonth: 4 })
  })

  test(`${locale}: member filter and invite validation`, async ({ page }) => {
    await open(page, "member-management", locale)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(english ? "Members" : "メンバー")
    await page.getByTestId("members-filter-status").click()
    await page.getByRole("option", { name: english ? "Invited" : "招待中" }).click({ scroll: "none" })
    await expect(page.getByTestId("members-count")).toHaveText(english ? "1 member" : "1件")
    await expect(page).toHaveURL(/statuses=invited/)
    await page.evaluate(() => window.__fdReference!.control.setConnection(false))
    await expect(page.getByTestId("members-invite")).toHaveAttribute("aria-disabled", "true")
    await expect(page.getByText(english
      ? "Checking the connection. This action is unavailable until the check succeeds"
      : "接続を確認しています。確認できるまで、この操作は行えません").first()).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.setConnection(true))
    await expect(page.getByTestId("members-invite")).not.toHaveAttribute("aria-disabled", "true")
    await page.getByTestId("members-invite").click()
    await page.getByTestId("members-invite-email").fill("invalid")
    await page.getByTestId("members-invite-email").blur()
    await expect(page.getByTestId("members-invite-email-error")).toContainText(english ? "Enter a valid email address" : "メールアドレスの形式")
  })

  test(`${locale}: role detail retains permission states`, async ({ page }) => {
    await open(page, "role-management", locale, "?route=admin.roles&roleId=rol_hq_viewer")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(english ? "Roles" : "ロール")
    const matrix = page.getByTestId("roles-matrix")
    await expect(matrix.locator('[data-permission="customers.view"]')).toHaveAttribute("data-granted", "true")
    await expect(matrix.locator('[data-permission="customers.create"]')).toHaveAttribute("data-granted", "false")
    await expect(matrix).toContainText(english ? "Allowed" : "できる")
    await expect(matrix.locator('[data-permission="roles.manage"]')).toContainText(english ? "Create, edit, and delete roles" : "ロールを作成・変更・削除")
  })

  // 必須の項目の requiredMessage がない場合、form-state の既定の文（「〈label〉を入力してください」）が英語の画面にも出ていた
  // （以前は "email addressを入力してください"、"role nameを入力してください"。Item 50 PR B）。
  // 必須の項目が requiredMessage を持つことは、pages-foundation-registry.spec.ts の "page field rules" で全ページを確かめる
  test(`${locale}: the required error of the invite email is in the page language`, async ({ page }) => {
    await open(page, "member-management", locale)
    await page.getByTestId("members-invite").click()
    const email = page.getByTestId("members-invite-email")
    await email.fill("a")
    await email.fill("")
    await email.blur()
    const emailError = page.getByTestId("members-invite-email-error")
    await expect(emailError).toHaveText(english ? "Please enter your email address" : "メールアドレスを入力してください")
    if (english) expect(await emailError.textContent()).not.toMatch(japaneseText)
  })

  test(`${locale}: the required error of the role name is in the page language`, async ({ page }) => {
    await open(page, "role-management", locale)
    await page.getByTestId("roles-create").click()
    const name = page.getByTestId("roles-editor-name")
    await name.fill("a")
    await name.fill("")
    await name.blur()
    const nameError = page.locator("[data-slot=field]").filter({ has: name }).locator("[data-slot=field-error]")
    await expect(nameError).toHaveText(english ? "Please enter the role name" : "ロールの名前を入力してください")
    if (english) expect(await nameError.textContent()).not.toMatch(japaneseText)
  })
}

test("en: member deactivation and reactivation resolve unknown results without resending", async ({ page }) => {
  await open(page, "member-management", "en")
  const actions = page.getByRole("button", { name: "Actions for Misaki Tanaka" })
  for (const [kind, menu, result] of [
    ["deactivate", "members-menu-deactivate", "deactivation"],
    ["reactivate", "members-menu-reactivate", "reactivation"],
  ] as const) {
    await page.evaluate((operation) => window.__fdReference!.control.failNext(`members.${operation}`, "network-after"), kind)
    await actions.click()
    await page.getByTestId(menu).click({ scroll: "none" })
    await page.getByTestId("members-confirm").getByRole("button", { name: kind === "deactivate" ? "Deactivate" : "Reactivate", exact: true }).click()
    await expect(page.getByTestId("members-unknown")).toContainText(`Cannot confirm whether the ${result} of 田中 美咲 was completed`)
    await page.getByTestId("members-confirm").getByRole("button", { name: "Close" }).click()
    await page.getByTestId("members-check").click()
    await expect(page.getByTestId("members-notice")).toHaveText(`The ${result} of 田中 美咲 was completed.`)
    const requests = await page.evaluate((operation) => window.__fdReference!.control.requests(`members.${operation}`).length, kind)
    expect(requests).toBe(1)
  }
})

test("en: a custom role named like UI copy keeps its input in results and accessible names", async ({ page, isMobile }) => {
  await open(page, "role-management", "en")
  await page.getByTestId("roles-create").click()
  await page.getByTestId("roles-editor-name").fill("ロール")
  await page.getByTestId("roles-editor-description").fill("ロール")
  await page.getByTestId("roles-editor-perm-check-customers.view").click()
  await page.getByTestId("roles-editor-save").click()
  await expect(page.getByText('Role "ロール" has been registered')).toBeVisible()

  const created = await page.evaluate(() => window.__fdReference!.control.data().roles.find((role) => role.name === "ロール"))
  expect(created).toMatchObject({ name: "ロール", description: "ロール", kind: "custom", permissions: ["customers.view"] })
  await expect(page.locator("#roles-role-title")).toHaveText("ロール")
  await expect(page.getByTestId("roles-detail").locator('p[class*="max-w-"]')).toHaveText("ロール")
  const matrix = page.getByTestId("roles-matrix")
  if (isMobile) {
    await expect(matrix).toHaveAttribute("role", "group")
    await expect(matrix).toHaveAccessibleName("Permissions granted by ロール")
  } else {
    await expect(matrix.getByRole("table")).toHaveAccessibleName("Permissions granted by ロール")
  }
  if (isMobile) {
    await expect(page.getByTestId("roles-list")).toHaveCount(0)
    await page.getByTestId("roles-back").click()
    await expect(page.getByTestId("roles-list")).toBeVisible()
    await expect(page.getByTestId("roles-detail")).toHaveCount(0)
  }
  await expect(page.getByTestId(`roles-item-${created!.id}`)).toContainText("ロール")
  await expect(page.getByTestId("roles-item-rol_hq_admin")).toContainText("administrator")

  if (isMobile) await page.getByTestId(`roles-item-${created!.id}`).click()
  await page.getByTestId("roles-edit").click()
  await expect(page.getByTestId("roles-editor-name")).toHaveValue("ロール")
  await expect(page.getByTestId("roles-editor-description")).toHaveValue("ロール")
  const editorMatrix = page.getByTestId("roles-editor-matrix")
  if (isMobile) {
    await expect(editorMatrix).toHaveAttribute("role", "group")
    await expect(editorMatrix).toHaveAccessibleName("Permissions granted by ロール")
  } else {
    await expect(editorMatrix.getByRole("table")).toHaveAccessibleName("Permissions granted by ロール")
  }

  if (isMobile) {
    await page.getByTestId("roles-back").click()
    await expect(page.getByTestId("roles-list")).toBeVisible()
  }
  await page.getByTestId("roles-item-rol_hq_lead").click()
  await page.getByTestId("roles-delete").click()
  const dialog = page.getByTestId("roles-delete-dialog")
  await dialog.getByTestId("roles-reassign").click()
  await page.getByRole("option", { name: "ロール", exact: true }).click({ scroll: "none" })
  await expect(dialog.getByRole("button", { name: "Migrate to ロール and remove role" })).toBeVisible()
})
