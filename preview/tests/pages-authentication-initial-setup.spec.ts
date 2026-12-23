import { expect, test, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"
import { DEMO_PASSWORD, expectRoute, NAKAMURA, openAuth, requestCount, SATO, submitSignIn, WATANABE } from "./pages-authentication-helpers"
import { actWhileRuleErrorAppears } from "./rule-error-layout"

// Initial Setup（#/pages-initial-setup）と、Getting Started の Checklist（作成の後の利用画面の上部）の検品。
collectPageErrors(test)

/** 組織に所属していない利用者（中村 葵）でログインし、Initial Setup を開く */
async function openSetup(page: Page, query = "") {
  await openAuth(page, "initial-setup", query)
  await submitSignIn(page, NAKAMURA)
  await expect(page.getByTestId("initial-setup")).toBeVisible()
}

const workspacesOf = (page: Page) =>
  page.evaluate(() => {
    const d = window.__fdReference!.control.data()
    return d.members.filter((m) => m.userId === "usr_nakamura").map((m) => d.workspaces.find((w) => w.id === m.workspaceId)!)
  })

test.describe("Initial Setup", () => {
  test("the required step cannot be skipped; Enter shows the error and focuses the field", { tag: "@webkit" }, async ({ page }) => {
    await openSetup(page)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("組織を作成")
    // 必須の手順は、次へを押せない理由で分かるため「必須の手順です。」を置かない（任意の手順だけ、変えずに進めてよいことを示す）
    await expect(page.getByTestId("initial-setup-requirement")).toHaveCount(0)
    await expect(page.getByTestId("initial-setup")).not.toContainText("必須の手順です")
    const next = page.getByTestId("initial-setup-next")
    await expect(next).toHaveAttribute("aria-disabled", "true")
    await expect(next).toHaveAccessibleDescription("あと 1 項目を入力すると次へ進めます")
    await page.getByTestId("initial-setup-name").press("Enter")
    await expect(page.getByTestId("initial-setup")).toContainText("組織名を入力してください")
    await expect(page.getByTestId("initial-setup-name")).toBeFocused()
    await expect(page.getByTestId("initial-setup")).toHaveAttribute("data-step", "organization")
    // 最大 640px
    const box = await page.getByTestId("initial-setup").boundingBox()
    expect(box!.width).toBeLessThanOrEqual(640)
  })

  test("the optional step has reasonable defaults; back keeps the input; creating goes straight to the product with the checklist", async ({ page }) => {
    await openSetup(page)
    await page.getByTestId("initial-setup-name").fill("中村デザイン事務所")
    await page.getByTestId("initial-setup-next").click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("地域と会計年度")
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
    await expect(page.getByTestId("initial-setup-requirement")).toHaveAttribute("data-required", "false")
    await expect(page.getByTestId("initial-setup-time-zone")).toHaveText("日本時間（東京）")
    await expect(page.getByTestId("initial-setup-fiscal-month")).toHaveText("4 月")
    // タイムゾーンと会計年度の開始月は、ラベルで分かるため説明を添えない
    await expect(page.getByTestId("initial-setup")).not.toContainText("日付の区切りと、集計の「今日」の基準になります。")
    await expect(page.getByTestId("initial-setup")).not.toContainText("年度と四半期の集計に使います。")
    await page.getByTestId("initial-setup-back").click()
    await expect(page.getByTestId("initial-setup-name")).toHaveValue("中村デザイン事務所")
    // 組織名には説明を置かない（会社名と部署名のどちらでもよく、あとで変えられるため、入力する内容と結果を変えない）
    await expect(page.getByTestId("initial-setup").locator("[data-slot=field-description]")).toHaveCount(0)
    await expect(page.getByTestId("initial-setup")).not.toContainText("会社名や部署名など")
    await page.getByTestId("initial-setup-next").click()
    await page.getByTestId("initial-setup-create").click()
    // 成功の画面を挟まずに、利用画面へ。上部に、実際の作業の Checklist（組織を作った所有者：4 件）
    await expectRoute(page, "dashboard.strategic")
    const checklist = page.getByTestId("getting-started-checklist")
    await expect(checklist).toContainText("4 件中 0 件完了")
    const created = await workspacesOf(page)
    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({ name: "中村デザイン事務所", timeZone: "Asia/Tokyo", fiscalYearStartMonth: 4 })
  })

  test("the checklist follows the actual data; hiding is not completing and can be undone", async ({ page }) => {
    await openSetup(page)
    await page.getByTestId("initial-setup-name").fill("検品の組織")
    await page.getByTestId("initial-setup-next").click()
    await page.getByTestId("initial-setup-create").click()
    const checklist = page.getByTestId("getting-started-checklist")
    await expect(checklist).toContainText("4 件中 0 件完了")
    // 作業のボタンは、作業の画面へ移るだけで、完了にしない
    await checklist.getByRole("button", { name: "顧客を登録" }).click()
    await expectRoute(page, "data.create")
    await expect(checklist).toContainText("4 件中 0 件完了")
    // 実際に顧客を登録すると、完了になり、読み上げる
    await page.evaluate(async () => {
      const b = window.__fdReference!
      const ws = b.control.data().members.find((m) => m.userId === "usr_nakamura")!.workspaceId
      await b.api.customers.create({ userId: "usr_nakamura", workspaceId: ws }, { name: "最初の顧客", region: "kanto", ownerId: null, contactName: "", email: "", phone: "", note: "" }, { operationId: "op-first-customer" as never })
    })
    await expect(checklist).toContainText("4 件中 1 件完了")
    await expect(checklist.locator('[role="status"]')).toHaveText("「最初の顧客を登録する」が完了しました。4 件中 1 件が完了しています")
    // 非表示：完了ではない。再表示の入口（画面の上部）へフォーカスを移す
    await checklist.getByRole("button", { name: "非表示にする" }).click()
    await expect(checklist).toHaveCount(0)
    const reopen = page.getByTestId("getting-started-reopen")
    await expect(reopen).toContainText("1/4")
    await expect(reopen).toBeFocused()
    const saved = await page.evaluate(async () => {
      const b = window.__fdReference!
      const ws = b.control.data().members.find((m) => m.userId === "usr_nakamura")!.workspaceId
      return b.api.onboarding.checklist({ userId: "usr_nakamura", workspaceId: ws })
    })
    expect(saved.visibility).toBe("hidden")
    expect(saved.tasks.filter((t) => t.done).map((t) => t.id)).toEqual(["first-customer"])
    await reopen.click()
    await expect(page.getByTestId("getting-started-checklist")).toBeFocused()
  })

  test("double submit sends one create request; an unknown result is confirmed by query, not resent", async ({ page }) => {
    await openSetup(page)
    await page.getByTestId("initial-setup-name").fill("結果不明の組織")
    await page.getByTestId("initial-setup-next").click()
    await page.evaluate(() => window.__fdReference!.control.failNext("onboarding.create-workspace", "network-after"))
    await page.getByTestId("initial-setup-create").click()
    await page.getByTestId("initial-setup-create").dispatchEvent("click")
    await expect(page.getByTestId("initial-setup-unknown")).toBeVisible()
    await expect(page.getByTestId("initial-setup-create")).toHaveAttribute("aria-disabled", "true")
    expect(await requestCount(page, "onboarding.create-workspace")).toBe(1)
    // 移動しようとすると、結果が不明であることを確かめる
    await page.getByTestId("initial-setup-sign-out").click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.getByRole("alertdialog").getByRole("button", { name: /続ける/ }).click()
    await page.getByTestId("initial-setup-confirm").click()
    await expectRoute(page, "dashboard.strategic")
    expect(await requestCount(page, "onboarding.create-workspace")).toBe(1)
    expect(await workspacesOf(page)).toHaveLength(1)
  })

  test("a request that did not arrive is resent with the same operation after the query", async ({ page }) => {
    await openSetup(page)
    await page.getByTestId("initial-setup-name").fill("届かなかった組織")
    await page.getByTestId("initial-setup-next").click()
    await page.evaluate(() => window.__fdReference!.control.failNext("onboarding.create-workspace", "network-before"))
    await page.getByTestId("initial-setup-create").click()
    await page.getByTestId("initial-setup-confirm").click()
    await expect(page.getByTestId("initial-setup-not-applied")).toContainText("組織は作成されていませんでした")
    await page.getByTestId("initial-setup-create").click()
    await expectRoute(page, "dashboard.strategic")
    const ops = await page.evaluate(() => window.__fdReference!.control.requests("onboarding.create-workspace").map((r) => (r.payload as { name: string }).name))
    expect(ops).toEqual(["届かなかった組織", "届かなかった組織"])
    expect(await workspacesOf(page)).toHaveLength(1)
  })

  test("session expiry hides the form; the same user gets the input back, another user does not", async ({ page }) => {
    await openSetup(page)
    await page.getByTestId("initial-setup-name").fill("途中の組織")
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    await expect(page.getByTestId("reauth")).toBeVisible()
    await expect(page.getByTestId("initial-setup")).toHaveCount(0)
    await expect(page.getByTestId("reauth-email")).toHaveValue(NAKAMURA)
    await page.getByTestId("reauth-password").fill(DEMO_PASSWORD)
    await page.getByTestId("reauth-submit").click()
    await expect(page.getByTestId("initial-setup-name")).toHaveValue("途中の組織")
    await expect(page.getByTestId("initial-setup-restored")).toHaveText("入力していた内容を復元しました。")
    // 別の利用者：前の利用者の入力を表示しない
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    await page.getByTestId("reauth-switch-account").click()
    await submitSignIn(page, WATANABE, DEMO_PASSWORD, "reauth")
    await expect(page.getByText("途中の組織")).toHaveCount(0)
  })

  test("a session expiring during an unknown create: after re-authentication the result is queried, not resent", async ({ page }) => {
    await openSetup(page)
    await page.getByTestId("initial-setup-name").fill("再認証の組織")
    await page.getByTestId("initial-setup-next").click()
    await page.evaluate(() => window.__fdReference!.control.failNext("onboarding.create-workspace", "network-after"))
    await page.getByTestId("initial-setup-create").click()
    await expect(page.getByTestId("initial-setup-unknown")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    await page.getByTestId("reauth-password").fill(DEMO_PASSWORD)
    await page.getByTestId("reauth-submit").click()
    // 作成されていた：照会で確かめ、入力を復元せずに利用画面へ
    await expectRoute(page, "dashboard.strategic")
    expect(await requestCount(page, "onboarding.create-workspace")).toBe(1)
    expect(await workspacesOf(page)).toHaveLength(1)
  })

  test("opened in place of a workspace page: after creating, the frame shows the original page", async ({ page }) => {
    await openAuth(page, "initial-setup", "?route=data.list")
    await expect(page.getByTestId("sign-in")).toBeVisible()
    await submitSignIn(page, NAKAMURA)
    await expect(page.getByTestId("initial-setup")).toBeVisible()
    await page.getByTestId("initial-setup-name").fill("置き換えの組織")
    await page.getByTestId("initial-setup-next").click()
    await page.getByTestId("initial-setup-create").click()
    await expect(page.getByTestId("reference-unconnected")).toHaveAttribute("data-route", "data.list")
    await expectRoute(page, "data.list")
  })

  test("a user who already belongs to an organization is not asked to create one", async ({ page }) => {
    // URL の移動先が Initial Setup のまま、組織に所属している利用者がログインした（枠が、置き換えていた Initial Setup を表示する）
    await openAuth(page, "initial-setup")
    await submitSignIn(page, SATO)
    await expect(page.getByTestId("initial-setup-member")).toBeVisible()
    await expectRoute(page, "auth.initial-setup")
    await expect(page.getByTestId("initial-setup")).toHaveCount(0)
    await page.getByTestId("initial-setup-member-continue").click()
    await expectRoute(page, "dashboard.strategic")
  })
})

// Item 50：組織名の規則のエラー（未入力、文字数）は、配置を変えずに示す。組織名から離れた時（Blur）に出る。次へは、組織名に誤りがある間は
// Focusable Disabled のため、押しても Blur は起きない（Tab や、ほかの場所を押した時に出る）。以前はエラーの文が入力欄の下に入り、
// 項目が高くなって、次へが動いた。短い文はラベルの行の終わり、アイコンは入力欄の中、全文は入力欄の説明
test.describe("Initial Setup: organization-name rule errors that appear on blur do not move 次へ (item 50)", { tag: "@webkit" }, () => {
  const CASES = [
    { locale: "ja", rule: "too-long", value: "あ".repeat(61), short: "60 文字以内にしてください", full: "組織名は 60 文字以内で入力してください（入力：61 文字）" },
    { locale: "ja", rule: "required", value: "", short: "入力してください", full: "組織名を入力してください" },
    { locale: "en", rule: "too-long", value: "a".repeat(61), short: "≤ 60 characters", full: "Please enter the organization name within 60 characters (input: 61 characters)" },
  ] as const
  for (const c of CASES) {
    test(`${c.locale}: the ${c.rule} error keeps the field height and 次へ in place`, async ({ page }) => {
      await page.goto(`/${c.locale === "en" ? "?locale=en" : ""}#/pages-initial-setup`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await submitSignIn(page, NAKAMURA)
      const control = page.getByTestId("initial-setup-name")
      await control.fill("x")
      await control.fill(c.value)
      await actWhileRuleErrorAppears(page, control, page.getByTestId("initial-setup-next"), () => control.blur(), c)
    })
  }
})
