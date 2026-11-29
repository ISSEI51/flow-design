import { join } from "node:path"

import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Pages の共通の基盤の、ブラウザでの検品。検証画面（#/pages-foundation）で、個別のプレビューの枠（ReferencePreview）、
// ルーター、スコープの切り替え、検証用の操作、模擬のバックエンドの接続を確かめる。
// 模擬のバックエンドは、ページの中の window.__fdReference から操作する（応答の順序は、保留と解放で決める）。

// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const HQ = "ws_hq"
const KYUSHU = "ws_kyushu"

async function open(page: Page, hash = "#/pages-foundation") {
  await page.goto(`/${hash}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}

async function openHome(page: Page) {
  await open(page)
  await expect(page.getByRole("heading", { level: 1, name: "Pages の共通の基盤" })).toBeVisible()
  await expect(page.getByTestId("foundation-mrr")).not.toHaveText("")
}

/**
 * 模擬のバックエンドのデータから求めた、組織の値（画面の表示と照合する）。
 * restricted：閲覧を限った顧客を、顧客の件数に含めるか（customers.view-restricted の権限がある利用者だけが、一覧で閲覧できる）。
 * 集計値（契約企業数、契約数、MRR）は、権限にかかわらず、閲覧を限った顧客の契約を含む
 */
const expected = (page: Page, workspaceId: string, restricted = true) =>
  page.evaluate(
    ([ws, includeRestricted]) => {
      const data = window.__fdReference!.control.data()
      const today = "2026-11-25"
      const active = data.contracts.filter((k) => k.workspaceId === ws && k.startDate <= today && (k.endDate === null || k.endDate > today))
      const fee = (k: (typeof active)[number]) => k.segments.filter((s) => s.from <= today).at(-1)!.fee
      return {
        customers: data.customers.filter((c) => c.workspaceId === ws && c.status === "active" && (includeRestricted || !c.restricted)).length,
        activeCustomers: new Set(active.map((k) => k.customerId)).size,
        activeContracts: active.length,
        mrr: active.reduce((n, k) => n + fee(k), 0),
      }
    },
    [workspaceId, restricted] as const
  )

const count = (n: number, unit: string) => `${n.toLocaleString("ja-JP")}${unit}`

async function expectSummary(page: Page, workspaceId: string, restricted = true) {
  const v = await expected(page, workspaceId, restricted)
  await expect(page.getByTestId("foundation-customers")).toHaveText(count(v.customers, "件"))
  await expect(page.getByTestId("foundation-active-customers")).toHaveText(count(v.activeCustomers, "社"))
  await expect(page.getByTestId("foundation-active-contracts")).toHaveText(count(v.activeContracts, "件"))
  await expect(page.getByTestId("foundation-mrr")).toHaveText(count(v.mrr, "円"))
  return v
}

async function openVerify(page: Page) {
  const panel = page.getByTestId("reference-verify")
  if (!(await panel.evaluate((el) => (el as HTMLDetailsElement).open))) await panel.locator("summary").click()
  return panel
}

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

test.describe("foundation verification screen", { tag: "@webkit" }, () => {
  test("shows the shared data of the signed-in organization, computed from the mock backend", async ({ page }) => {
    await openHome(page)
    await expect(page.getByTestId("foundation-context")).toHaveText("本社営業部、2026-11-25 の時点")
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_sato@ws_hq")
    const v = await expectSummary(page, HQ)
    // 契約数と契約企業数は別の値（1 つの顧客が複数の契約を持つ）
    expect(v.activeContracts).toBeGreaterThan(v.activeCustomers)
    expect(await noHorizontalScroll(page)).toBe(true)
  })

  test("lists the 20 destinations; the catalog has a Pages group", async ({ page }) => {
    await openHome(page)
    const rows = page.getByTestId("foundation-routes").locator("tbody tr")
    await expect(rows).toHaveCount(20)
    await expect(rows.first()).toHaveAttribute("data-route", "dashboard.strategic")
    await expect(rows.last()).toHaveAttribute("data-route", "admin.roles")
    // プレビューの一覧（ほかのページの上部）に、Pages の分類とリンクがある
    await page.goto("/#/button")
    await expect(page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "共通の基盤の検証画面" })).toHaveAttribute("href", "#/pages-foundation")
  })
})

test.describe("shared data stays consistent", () => {
  test("registering a customer does not change MRR; registering a contract does", async ({ page }) => {
    await openHome(page)
    const before = await expectSummary(page, HQ)
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-notice")).toHaveText("検証用の顧客 1を登録しました。契約がないため、MRR は変わりません。")
    await expect(page.getByTestId("foundation-customers")).toHaveText(count(before.customers + 1, "件"))
    await expect(page.getByTestId("foundation-mrr")).toHaveText(count(before.mrr, "円"))
    await expect(page.getByTestId("foundation-active-customers")).toHaveText(count(before.activeCustomers, "社"))
    await page.getByTestId("foundation-create-contract").click()
    await expect(page.getByTestId("foundation-notice")).toHaveText("検証用の顧客 1の契約（スタンダード、月額 79,800円）を登録しました。")
    await expect(page.getByTestId("foundation-mrr")).toHaveText(count(before.mrr + 79_800, "円"))
    await expect(page.getByTestId("foundation-active-customers")).toHaveText(count(before.activeCustomers + 1, "社"))
    await expect(page.getByTestId("foundation-active-contracts")).toHaveText(count(before.activeContracts + 1, "件"))
    // 画面の値は、模擬のバックエンドのデータから求めた値と一致する
    await expectSummary(page, HQ)
  })

  test("the service refuses an operation the role does not allow and nothing is registered", async ({ page }) => {
    await openHome(page)
    const before = await expected(page, HQ)
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-user").selectOption("usr_tanaka")
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_tanaka@ws_hq")
    await expect(page.getByTestId("foundation-mrr")).not.toHaveText("")
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-notice")).toHaveText("この操作の権限がありません。")
    await expect(page.getByTestId("foundation-notice")).toHaveAttribute("role", "alert")
    expect((await expected(page, HQ)).customers).toBe(before.customers)
  })

  test("a lost response is reported as unknown, not as a failure, and is not resent", async ({ page }) => {
    await openHome(page)
    const before = await expected(page, HQ)
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.create", "network-after"))
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-notice")).toHaveText("結果を確認できませんでした。一覧で、登録されたかを確かめてください。")
    // サーバーでは処理されていた。要求は 1 回だけ（自動で送り直していない）
    expect((await expected(page, HQ)).customers).toBe(before.customers + 1)
    expect(await page.evaluate(() => window.__fdReference!.control.requests("customers.create").length)).toBe(1)
    await expect(page.getByTestId("foundation-customers")).toHaveText(count(before.customers + 1, "件"))
  })
})

test.describe("scope changes", () => {
  test("switching the organization shows only that organization's data", async ({ page }) => {
    await openHome(page)
    const hq = await expectSummary(page, HQ)
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-workspace").selectOption(KYUSHU)
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await expect(page.getByTestId("foundation-context")).toHaveText("九州支店、2026-11-25 の時点")
    // 佐藤は、九州支店では閲覧者：閲覧を限った顧客は、顧客の件数に含まれない（集計値には含まれる）
    const kyushu = await expectSummary(page, KYUSHU, false)
    expect((await expected(page, KYUSHU)).customers).toBeGreaterThan(kyushu.customers)
    expect(kyushu.mrr).not.toBe(hq.mrr)
    expect(kyushu.customers).toBeLessThan(hq.customers)
  })

  test("A → B → A: late responses of earlier scopes are not shown", async ({ page }) => {
    await openHome(page)
    const hq = await expected(page, HQ)
    const panel = await openVerify(page)
    // 集計の応答を保留してから、本社 → 九州 → 本社と切り替える
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await panel.getByTestId("reference-verify-workspace").selectOption(KYUSHU)
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.workspaceId === "ws_kyushu").length)).toBe(1)
    await panel.getByTestId("reference-verify-workspace").selectOption(HQ)
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_sato@ws_hq")
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.workspaceId === "ws_hq").length)).toBe(1)
    // 取得中は、前のスコープの値を表示しない
    await expect(page.getByTestId("foundation-mrr")).toHaveText("")
    // 九州支店の応答を先に、本社営業部の応答を後に解放する
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({ workspaceId: "ws_kyushu" })
    })
    await expect(page.getByTestId("foundation-mrr")).toHaveText("")
    await page.evaluate(() => window.__fdReference!.control.release({ workspaceId: "ws_hq" }))
    await expect(page.getByTestId("foundation-mrr")).toHaveText(count(hq.mrr, "円"))
    await expect(page.getByTestId("foundation-context")).toHaveText("本社営業部、2026-11-25 の時点")
  })

  test("losing the session hides the data at once; signing in again shows it", async ({ page }) => {
    await openHome(page)
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-expire").click()
    await expect(page.getByTestId("foundation-signed-out")).toContainText("ログインしていません。")
    await expect(page.getByTestId("foundation-data")).toHaveCount(0)
    // 前の利用者の組織の名前と値を、画面に残さない（検証用の操作の選択肢を除く）
    await expect(page.getByTestId("reference-home")).not.toContainText("本社営業部")
    await expect(page.getByTestId("reference-home")).not.toContainText("円")
    await panel.getByTestId("reference-verify-user").selectOption("usr_watanabe")
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_watanabe@ws_kyushu")
    await expectSummary(page, KYUSHU)
    // 組織に所属していない利用者
    await panel.getByTestId("reference-verify-user").selectOption("usr_nakamura")
    await expect(page.getByTestId("foundation-signed-out")).toContainText("この利用者は、組織に所属していません。")
  })

  test("an authorization change by another administrator is picked up without a reload", async ({ page }) => {
    await openHome(page)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.signInAs("usr_takahashi")
    })
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_takahashi@ws_hq")
    await expect(page.getByTestId("foundation-mrr")).not.toHaveText("")
    // ほかの管理者が、分析の閲覧の権限のないロールに変えた：集計は、新しい認可で取得し直して拒否される
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.setRolePermissions("rol_hq_member", ["customers.view"])
    })
    await expect(page.getByTestId("foundation-error")).toBeVisible()
    await expect(page.getByTestId("foundation-mrr")).toHaveCount(0)
  })
})

test.describe("typed destinations and the router", () => {
  test("an unconnected destination is shown as a verification notice with its route and conditions", async ({ page }) => {
    await openHome(page)
    await page.getByTestId("foundation-routes").getByRole("link", { name: "Drill-down Detail" }).click()
    const notice = page.getByTestId("reference-unconnected")
    await expect(notice).toHaveAttribute("data-route", "analytics.drill-down")
    await expect(notice.getByRole("heading", { level: 1 })).toHaveText("「明細」へ移動します")
    await expect(notice.getByRole("heading", { level: 1 })).toBeFocused()
    await expect(notice).toContainText("Drill-down Detail（analytics.drill-down）")
    await expect(page.getByTestId("reference-unconnected-params")).toHaveText("metricchurned-contractsfrom2026-10-01to2026-10-31planslightsourceanalytics.overview")
    expect(new URL(page.url()).hash).toBe("#/pages-foundation?route=analytics.drill-down&metric=churned-contracts&from=2026-10-01&to=2026-10-31&plans=light&source=analytics.overview")
    // 前の画面に戻る
    await page.getByTestId("reference-unconnected-back").click()
    await expect(page.getByRole("heading", { level: 1, name: "Pages の共通の基盤" })).toBeVisible()
    expect(new URL(page.url()).hash).toBe("#/pages-foundation")
    // ブラウザの進む・戻る
    await page.goForward()
    await expect(notice).toHaveAttribute("data-route", "analytics.drill-down")
    await page.goBack()
    await expect(page.getByTestId("foundation-routes")).toBeVisible()
  })

  test("a destination opened directly is parsed from the URL; unknown values are dropped", async ({ page }) => {
    await open(page, "#/pages-foundation?route=data.detail&customerId=cus_0042&tab=contracts&password=secret")
    const notice = page.getByTestId("reference-unconnected")
    await expect(notice).toHaveAttribute("data-route", "data.detail")
    await expect(page.getByTestId("reference-unconnected-params")).toHaveText("customerIdcus_0042tabcontracts")
    await expect(notice).not.toContainText("secret")
    // 直接開いた画面からの「前の画面に戻る」は、このプレビューの最初の画面へ移動する
    await page.getByTestId("reference-unconnected-back").click()
    await expect(page.getByRole("heading", { level: 1, name: "Pages の共通の基盤" })).toBeVisible()
  })

  test("a URL that is not a defined destination is reported, not silently replaced", async ({ page }) => {
    await open(page, "#/pages-foundation?route=data.detail")
    await expect(page.getByTestId("reference-invalid-destination")).toBeVisible()
    await expect(page.getByTestId("reference-invalid-destination").getByRole("heading", { level: 1 })).toHaveText("移動先を解釈できません")
    await page.getByRole("button", { name: "最初の画面を開く" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Pages の共通の基盤" })).toBeVisible()
  })

  test("a signed-in destination opened without a session leads to the sign-in destination with a return target", async ({ page }) => {
    await open(page, "#/pages-foundation?route=data.edit&customerId=cus_0001")
    await expect(page.getByTestId("reference-unconnected")).toHaveAttribute("data-route", "data.edit")
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    const notice = page.getByTestId("reference-unconnected")
    await expect(notice).toHaveAttribute("data-route", "auth.sign-in")
    await expect(page.getByTestId("reference-unconnected-params")).toHaveText("returnToroute=data.edit&customerId=cus_0001reasonexpired")
    // ログインし直すと、元の移動先に戻る
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato"))
    await expect(page.getByTestId("reference-unconnected")).toHaveAttribute("data-route", "data.edit")
  })
})

test.describe("verification controls", () => {
  test("the mock clock is fixed and moves only when advanced", async ({ page }) => {
    await openHome(page)
    const panel = await openVerify(page)
    await expect(panel.getByTestId("reference-verify-now")).toHaveText("2026/11/25 10:00:00（日本時間）")
    await panel.getByTestId("reference-verify-minute").click()
    await expect(panel.getByTestId("reference-verify-now")).toHaveText("2026/11/25 10:01:00（日本時間）")
    // 実時間が経っても、進まない
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await expect(panel.getByTestId("reference-verify-now")).toHaveText("2026/11/25 10:01:00（日本時間）")
  })

  test("a partial outage fails only that feature and recovers after a retry", async ({ page }) => {
    await openHome(page)
    const hq = await expected(page, HQ)
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-component").selectOption("analytics")
    await panel.getByTestId("reference-verify-health").selectOption("outage")
    // 取得し直すきっかけ（顧客の登録）：顧客の登録は成功し、集計の取得だけが失敗する
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-notice")).toContainText("検証用の顧客 1を登録しました。")
    await expect(page.getByTestId("foundation-error")).toBeVisible()
    await panel.getByTestId("reference-verify-health").selectOption("operational")
    await page.getByTestId("foundation-error").getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("foundation-customers")).toHaveText(count(hq.customers + 1, "件"))
  })

  test("offline: the request is not delivered and nothing is registered; reset restores the seeded data", async ({ page }) => {
    await openHome(page)
    const before = await expectSummary(page, HQ)
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-customers")).toHaveText(count(before.customers + 1, "件"))
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-offline").check()
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-notice")).toHaveText("結果を確認できませんでした。一覧で、登録されたかを確かめてください。")
    expect((await expected(page, HQ)).customers).toBe(before.customers + 1)
    await panel.getByTestId("reference-verify-offline").uncheck()
    await panel.getByTestId("reference-verify-reset").click()
    await expectSummary(page, HQ)
    await expect(page.getByTestId("foundation-customers")).toHaveText(count(before.customers, "件"))
    await expect(panel.getByTestId("reference-verify-offline")).not.toBeChecked()
  })
})

test.describe("layout", () => {
  test("no horizontal page scroll at 320px; the route table scrolls inside its own area", async ({ page, isMobile }) => {
    test.skip(isMobile, "幅 320px の検品は、desktop の project で viewport を変えて行う")
    await page.setViewportSize({ width: 320, height: 700 })
    await openHome(page)
    expect(await noHorizontalScroll(page)).toBe(true)
    await openVerify(page)
    expect(await noHorizontalScroll(page)).toBe(true)
    await page.getByTestId("foundation-routes").getByRole("link", { name: "Record Detail" }).click()
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    expect(await noHorizontalScroll(page)).toBe(true)
  })
})

// ------------------------------------------------------------------ スクリーンショット
test.describe("screenshots", () => {
  test("capture", async ({ page, isMobile }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await page.emulateMedia({ reducedMotion: "reduce" })
    const shot = async (name: string) => page.screenshot({ path: `${dir}/pages-foundation-${name}.png`, fullPage: true })
    await openHome(page)
    await shot("home")
    await openVerify(page)
    await shot("verify-open")
    await page.getByTestId("foundation-routes").getByRole("link", { name: "Drill-down Detail" }).click()
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    await shot("unconnected")
    if (isMobile) return
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await openHome(page)
      await shot(`home-${width}`)
    }
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    await expect(page.getByTestId("foundation-signed-out")).toBeVisible()
    await shot("signed-out-320")
  })
})
