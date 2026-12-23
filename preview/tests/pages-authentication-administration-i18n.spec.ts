import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"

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
    // 項目の名前は、英語では大文字で始める（v0.1.1 は "password"。独立レビュー M2）
    await expect(page.getByLabel(english ? "Password" : "パスワード", { exact: true })).toBeVisible()
    await expect(page.getByTestId("sign-in-form").locator("[data-slot=field-label]").filter({ hasText: /^password$/ })).toHaveCount(0)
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
    // 操作の名前は動詞の "Log out"（v0.1.1 は名詞の "Logout"。F5）
    await expect(page.getByTestId("initial-setup-sign-out")).toHaveText(english ? "Log out" : "ログアウト")
    await page.getByTestId("initial-setup-name").fill("Example Studio")
    await page.getByTestId("initial-setup-next").click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(english ? "Region and fiscal year" : "地域と会計年度")
    // 既定値は入力欄に表示する。手順の説明の文では繰り返さない（README 原則 04）
    await expect(page.getByTestId("initial-setup-requirement")).toHaveText(english
      ? "This step is optional. You can change these later in organization settings."
      : "任意の手順です。あとで組織の設定で変更できます。")
    await expect(page.getByTestId("initial-setup")).toContainText(english ? "Japan time (Tokyo)" : "日本時間（東京）")
    // 項目の名前は、英語では大文字で始める（v0.1.1 までは "time zone"）
    await expect(page.getByTestId("initial-setup").locator("[data-slot=field-label]").first()).toHaveText(english ? "Time zone" : "タイムゾーン")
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
    if (english) {
      // 英語の名前は、先頭を大文字にする（"all roles"、"invite members"、"valid"、"owner" にしない）。自分は "(you)"、招待の期限は "Expires"
      await expect(page.getByTestId("members-invite")).toHaveText("Invite members")
      await expect(page.getByTestId("members-filter-status")).toHaveText("All statuses")
      await expect(page.getByRole("columnheader", { name: "Name" })).toBeVisible()
      const table = page.getByRole("table")
      await expect(table).toContainText("Hanako Sato (you)")
      await expect(table.getByRole("row").filter({ hasText: "Hanako Sato" })).toContainText("Owner")
      await expect(table.getByRole("row").filter({ hasText: "Hanako Sato" })).toContainText("Active")
      await expect(table.getByRole("row").filter({ hasText: "Ichiro Suzuki" })).toContainText("Administrator")
      await expect(table.getByRole("row").filter({ hasText: "Misaki Tanaka" })).toContainText("Viewer")
      await expect(table.getByRole("row").filter({ hasText: "Naoki Kobayashi" })).toContainText("Deactivated")
      await expect(table.getByRole("row").filter({ hasText: "yuki.kato@example.com" })).toContainText("Expires 11/30/2026")
      for (const text of ["all roles", "all states", "invite members", "valid", "owner", "administrator", "viewer", "(myself)", "Suspension of use", "deadline"]) {
        await expect(page.getByTestId("members")).not.toContainText(text)
      }
    }
    await page.getByTestId("members-filter-status").click()
    await page.getByRole("option", { name: english ? "Invited" : "招待中" }).click({ scroll: "none" })
    await expect(page.getByTestId("members-count")).toHaveText(english ? "1 member" : "1件")
    await expect(page).toHaveURL(/statuses=invited/)
    await page.evaluate(() => window.__fdReference!.control.setConnection(false))
    await expect(page.getByTestId("members-invite")).toHaveAttribute("aria-disabled", "true")
    await expect(page.getByText(english
      ? "This action is unavailable offline. It will be available when the connection returns"
      : "オフラインのため利用できません。接続が戻ると利用できます").first()).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.setConnection(true))
    await expect(page.getByTestId("members-invite")).not.toHaveAttribute("aria-disabled", "true")
    await page.getByTestId("members-invite").click()
    await page.getByTestId("members-invite-email").fill("invalid")
    await page.getByTestId("members-invite-email").blur()
    await expect(page.getByTestId("members-invite-email-error")).toContainText(english ? "Enter a valid email address" : "メールアドレスの形式")
  })

  test(`${locale}: role detail retains permission states`, async ({ page, isMobile }) => {
    await open(page, "role-management", locale, "?route=admin.roles&roleId=rol_hq_viewer")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(english ? "Roles" : "ロール")
    if (english) {
      // 件数は 1 件だけ単数形（"1 members" にしない）。見出しは複数形の "Members"、標準のロールの名前は先頭を大文字にする
      await expect(page.getByTestId("roles-role-usage")).toContainText("Members")
      await expect(page.getByTestId("roles-role-usage")).toContainText("1 member")
      await expect(page.getByTestId("roles-role-usage")).not.toContainText(/\b1 (members|invitations)\b/)
    }
    const matrix = page.getByTestId("roles-matrix")
    await expect(matrix.locator('[data-permission="customers.view"]')).toHaveAttribute("data-granted", "true")
    await expect(matrix.locator('[data-permission="customers.create"]')).toHaveAttribute("data-granted", "false")
    await expect(matrix).toContainText(english ? "Allowed" : "できる")
    await expect(matrix.locator('[data-permission="roles.manage"]')).toContainText(english ? "Create, edit, and delete roles" : "ロールを作成・変更・削除")
    if (english) {
      // 一覧の件数と名前。狭い画面では、詳細を開いている間は一覧がないため、一覧へ戻って確かめる
      if (isMobile) await page.getByTestId("roles-back").click()
      await expect(page.getByTestId("roles-item-rol_hq_viewer")).toHaveText(/^Viewer\s*Standard · 1 member$/)
      await expect(page.getByTestId("roles-item-rol_hq_owner")).toContainText("Owner")
      await expect(page.getByTestId("roles-create")).toHaveText("Create role")
    }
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

test("en: the role actions and the role name field start with a capital letter (Change role, Delete role, Role name)", async ({ page }) => {
  // 操作と項目の名前は、英語では大文字で始める。"Create role" と "Invite members" の隣に、"change role"、"delete role"、"role name" が並んだ（v0.1.1 まで）
  await open(page, "member-management", "en")
  await page.getByRole("button", { name: "Actions for Misaki Tanaka" }).click()
  await expect(page.getByTestId("members-menu-role")).toHaveText("Change role")
  // 使っているメンバーがいるロール。移行先を選ぶまでは、実行のボタンは "Delete role"
  await open(page, "role-management", "en", "?route=admin.roles&roleId=rol_hq_lead")
  await page.getByTestId("roles-delete").click()
  await expect(page.getByTestId("roles-delete-dialog").getByRole("button", { name: "Delete role", exact: true })).toBeVisible()
  await open(page, "role-management", "en", "?route=admin.roles")
  await page.getByTestId("roles-create").click()
  await expect(page.locator('label[for="roles-editor-name"]')).toHaveText("Role name")
})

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
  await expect(page.getByTestId("roles-item-rol_hq_admin")).toContainText("Administrator")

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

// エラーと「見つからない」の見出しは、ほかの EN の文と同じく先頭を大文字にする（v0.1.1 は "member not found"、"role not found"、"remove the spaces"。F1）
test("en: not-found titles and the email space error start with a capital letter", async ({ page }) => {
  await open(page, "sign-in", "en")
  await page.getByTestId("sign-in-email").fill("sa to@example.com")
  await page.getByTestId("sign-in-submit").click()
  await expect(page.getByTestId("sign-in-form")).toContainText("Remove the spaces")

  // ハッシュだけが違う URL への goto は状態を保つため、いったん about:blank に移る
  await page.goto("about:blank")
  await open(page, "member-management", "en", "?route=admin.members&open=mem_missing")
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Member not found", exact: true })).toBeVisible()

  await page.goto("about:blank")
  await open(page, "role-management", "en", "?route=admin.roles&roleId=rol_missing")
  await expect(page.getByRole("heading", { level: 2, name: "Role not found", exact: true })).toBeVisible()
})

/** registry/pages の各ファイルの FieldOptionalMark（JSX の要素）の数（"ファイル: 数"。数が 0 のファイルは含めない） */
function optionalMarkUses() {
  const root = fileURLToPath(new URL("../../", import.meta.url))
  const uses: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (/\.tsx?$/.test(entry.name)) {
        const count = readFileSync(path, "utf8").match(/<FieldOptionalMark\b/g)?.length ?? 0
        if (count > 0) uses.push(`${relative(root, path).split("\\").join("/")}: ${count}`)
      }
    }
  }
  walk(join(root, "registry/pages"))
  return uses.sort()
}

// 任意の項目の表示（FieldOptionalMark）は、英語ではすべて "Optional"（Preview のフォームと同じ）。FieldOptionalMark の既定は日本語の
// 「任意」なので、Pages は英語の文字を渡す（以前は、契約の登録の「追加の席数」とロールの編集の「説明」に、英語でも「任意」が出ていた。
// ロールの編集の「説明」は "explanation"）。registry/pages の FieldOptionalMark をすべて数え、この試験が開く場所と一致することも確かめる
// （FieldOptionalMark を使う場所を増やしたら、この試験で開く場所も増やす）
test("en: every optional mark in Pages reads \"Optional\" (contract registration, role editor)", async ({ page }) => {
  expect(optionalMarkUses(), "FieldOptionalMark in registry/pages (each must be opened below)").toEqual([
    "registry/pages/administration/role-management.tsx: 1",
    "registry/pages/workflows/multi-step-registration.tsx: 1",
  ])

  // 契約の登録（顧客から開くと、契約の内容の手順から始まる）：追加の席数
  await page.goto("/?locale=en#/pages-contract-registration?route=workflow.contract-registration&customerId=cus_0002")
  await page.waitForFunction(() => window.__fdReference !== undefined)
  const registration = page.getByTestId("registration")
  await expect(page.getByTestId("registration-heading")).toBeVisible()
  const seatsLabel = registration.locator("[data-slot=field-label]").filter({ has: page.locator("[data-slot=field-optional]") })
  await expect(seatsLabel).toHaveCount(1)
  await expect(seatsLabel).toHaveText("Additional seats Optional")
  await expect(seatsLabel.locator("[data-slot=field-optional]")).toHaveText("Optional")
  await expect(page.getByTestId("registration-extraSeats")).toHaveAccessibleName("Additional seats Optional")
  await expect(registration).not.toContainText("任意")

  // ロールの編集（作成）：説明。見出しの下の文は、示している表示（"Optional"）を引用する
  await page.goto("about:blank")
  await open(page, "role-management", "en")
  await page.getByTestId("roles-create").click()
  const editor = page.getByTestId("roles-editor")
  await expect(editor).toBeVisible()
  await expect(editor).toContainText('Items not marked "Optional" are required.')
  const descriptionLabel = editor.locator("[data-slot=field-label]").filter({ has: page.locator("[data-slot=field-optional]") })
  await expect(descriptionLabel).toHaveCount(1)
  await expect(descriptionLabel).toHaveText("Description Optional")
  await expect(descriptionLabel.locator("[data-slot=field-optional]")).toHaveText("Optional")
  await expect(page.getByTestId("roles-editor-description")).toHaveAccessibleName("Description Optional")
  await expect(editor).not.toContainText("任意")
  await expect(editor).not.toContainText(/explanation/i)
})
