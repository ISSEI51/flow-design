import { expect, test, type Page } from "@playwright/test"

import { DEMO_PASSWORD } from "../src/reference"
import { brokenWords, expectOfflineWordInHeader, replaceText, openedOverlay, visibleText } from "./helpers"
import { collectPageErrors } from "./page-errors"
import { expectRoute, expectSidebarItems, hashOf, openAccountMenu, openApp, openAppAs, openFromSidebar, routeOf, signInWithForm } from "./pages-app-helpers"

// Reference Application（#/reference-app）：App Shell、Sidebar、通知センター、組織の切り替え、System Banner、ログアウト、
// セッションの失効。20 種類の Page は、個別のプレビューと同じ接続のまま、1 つの模擬のバックエンドを共有する。

collectPageErrors(test)

// ほかの管理者が、閲覧者（田中 美咲）のロールから顧客の閲覧の権限を外す（模擬のバックエンドの検証用の操作。画面の操作ではない）
async function removeViewerCustomersView(page: Page) {
  const viewerRole = await page.evaluate(() => window.__fdReference!.control.data().members.find((m) => m.userId === "usr_tanaka" && m.workspaceId === "ws_hq")!.roleId)
  await page.evaluate(
    ([roleId]) => {
      const c = window.__fdReference!.control
      const role = c.data().roles.find((r) => r.id === roleId)!
      c.setRolePermissions(role.id, role.permissions.filter((p) => p !== "customers.view"))
    },
    [viewerRole]
  )
}

test.describe("sign in and the first screen", () => {
  test("signing in opens home with the Getting Started checklist on top, and focus on the page heading", { tag: "@webkit" }, async ({ page }) => {
    await openApp(page)
    await expectRoute(page, "auth.sign-in")
    // 認証の画面は Minimal Shell（App Shell の Sidebar を出さない）
    await expect(page.getByTestId("app-shell")).toHaveCount(0)
    await signInWithForm(page, "usr_sato")
    await expectRoute(page, "dashboard.strategic")
    await expect(page.getByTestId("app-shell")).toBeVisible()
    await expect(page.getByRole("heading", { level: 1, name: "事業の状況" })).toBeVisible()
    // Checklist は、ホーム（最初の画面）の上部にだけ置く
    await expect(page.getByTestId("getting-started")).toBeVisible()
    const checklistBox = (await page.getByTestId("getting-started").boundingBox())!
    const headingBox = (await page.getByRole("heading", { level: 1, name: "事業の状況" }).boundingBox())!
    expect(checklistBox.y).toBeLessThan(headingBox.y)
    // ホームから離れると、Checklist は表示しない
    await openFromSidebar(page, "顧客")
    await expectRoute(page, "data.list")
    await expect(page.getByTestId("getting-started")).toHaveCount(0)
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
  })

  // 次の 3 つの test は、もとは 1 つだった（管理者の入口、閲覧者への切り替え、切り替えの後のロールの変更を 1 つの test で続けていた）。
  // 1 つの test では、CPU の負荷が高い環境で 30 秒の期限を超えた（手元の Apple M1、Chromium の mobile、workers 1、trace を記録、CDP で CPU を
  // 4 倍に遅くすると 5 回が 24.8–30.5 秒で、そのうち 1 回が期限を超えた。6 倍では 3 回とも超えた）ため、次の 3 つに分ける。
  // - 切り替えの test：管理者の入口、閲覧者への切り替え、切り替えの後の閲覧者の入口。
  // - ロールの変更の test：閲覧者で直接ログインし、変更の前の入口（顧客を含む）、変更の後の入口、権限なしの表示。
  // - 切り替えの後のロールの変更の test：もとの test と同じく、切り替えの後の閲覧者で、顧客を開いてからロールを変え、変更の後の入口と
  //   権限なしの表示を確かめる（切り替えの後の利用者でも、認可の変更に従うこと）。切り替えの後の 6 つの入口は、切り替えの test が確かめる。
  test("the sidebar shows only the entries the role can open, also after another user signs in", async ({ page }) => {
    await openAppAs(page, "usr_sato")
    await expectSidebarItems(page, ["ホーム", "業務の状況", "顧客", "分析", "取り込み", "メンバー", "ロール", "設定"])
    // 閲覧者（田中 美咲）：取り込みと管理の入口はない
    // 別の利用者がログインした場合は、前の利用者の画面を表示せず、最初の画面（ログイン）で、続けるかを選ぶ
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_tanaka"))
    await expectRoute(page, "auth.sign-in")
    await expect(page.getByTestId("app-shell")).toHaveCount(0)
    await page.getByRole("button", { name: "続ける" }).click()
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-user", "usr_tanaka")
    await expectSidebarItems(page, ["ホーム", "業務の状況", "顧客", "分析", "メンバー", "設定"])
  })

  test("the sidebar follows a role change, and the shown page states the missing permission", async ({ page }) => {
    await openAppAs(page, "usr_tanaka")
    await expectSidebarItems(page, ["ホーム", "業務の状況", "顧客", "分析", "メンバー", "設定"])
    // ほかの管理者が、閲覧者から顧客の閲覧の権限を外す：入口が消え、表示中の画面は権限なしを示す
    await openFromSidebar(page, "顧客")
    await expectRoute(page, "data.list")
    await removeViewerCustomersView(page)
    await expectSidebarItems(page, ["ホーム", "業務の状況", "分析", "メンバー", "設定"])
    await expect(page.getByTestId("data-list-forbidden").or(page.getByText("顧客を閲覧する権限がありません"))).toBeVisible()
  })

  test("the sidebar and the shown page follow a role change made after another user signs in", async ({ page }) => {
    await openAppAs(page, "usr_sato")
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_tanaka"))
    await expectRoute(page, "auth.sign-in")
    await expect(page.getByTestId("app-shell")).toHaveCount(0)
    await page.getByRole("button", { name: "続ける" }).click()
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-user", "usr_tanaka")
    await openFromSidebar(page, "顧客")
    await expectRoute(page, "data.list")
    await removeViewerCustomersView(page)
    await expectSidebarItems(page, ["ホーム", "業務の状況", "分析", "メンバー", "設定"])
    await expect(page.getByTestId("data-list-forbidden").or(page.getByText("顧客を閲覧する権限がありません"))).toBeVisible()
  })
})

test.describe("notifications", () => {
  test("a new notification arrives in the center, opening it moves to the target and marks it read", { tag: "@webkit" }, async ({ page }) => {
    await openAppAs(page, "usr_sato")
    const trigger = page.getByTestId("app-notifications-trigger")
    const before = await page.evaluate(() => window.__fdReference!.control.data().notifications.filter((n) => n.userId === "usr_sato" && n.workspaceId === "ws_hq" && !n.read).length)
    const id = await page.evaluate(() =>
      window.__fdReference!.control.pushNotification({ workspaceId: "ws_hq", userId: "usr_sato", type: "business", title: "株式会社テスト通知の担当者になりました", target: { kind: "customer", id: "cus_0002", label: "顧客" } })
    )
    await expect(trigger).toHaveAccessibleName(new RegExp(`${before + 1}`))
    await trigger.click()
    const center = page.getByTestId("app-notifications")
    await openedOverlay(center)
    await expect(center).toBeVisible()
    await center.getByText("株式会社テスト通知の担当者になりました").click()
    await expectRoute(page, "data.detail")
    expect(hashOf(page)).toContain("customerId=cus_0002")
    await expect(page.getByTestId("record-detail-title")).toBeVisible()
    await expect.poll(() => page.evaluate((nid) => window.__fdReference!.control.data().notifications.find((n) => n.id === nid)!.read, id)).toBe(true)
    await expect(trigger).toHaveAccessibleName(new RegExp(`${before}`))
  })

  test("a notification for a deleted customer opens a safe not-found screen and stays in the center", async ({ page }) => {
    await openAppAs(page, "usr_sato")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.pushNotification({ workspaceId: "ws_hq", userId: "usr_sato", type: "business", title: "削除される顧客の通知", target: { kind: "customer", id: "cus_0003", label: "顧客" } })
      c.deleteCustomer("cus_0003")
    })
    await page.getByTestId("app-notifications-trigger").click()
    await openedOverlay(page.getByTestId("app-notifications"))
    await page.getByTestId("app-notifications").getByText("削除される顧客の通知").click()
    await expectRoute(page, "data.detail")
    await expect(page.getByTestId("record-detail-missing")).toBeVisible()
    // 一覧へ戻る操作がある
    await page.getByTestId("record-detail-missing-back").click()
    await expectRoute(page, "data.list")
    await page.getByTestId("app-notifications-trigger").click()
    await expect(page.getByTestId("app-notifications").getByText("削除される顧客の通知")).toBeVisible()
  })

  test("a notification follows the current permission: re-checking, revoked, restricted, restored and deleted targets do not expose the title", { tag: "@webkit" }, async ({ page }) => {
    // 閲覧者（田中 美咲）あての、閲覧を限っていない顧客の通知。顧客の名前を含む文を、画面と API の応答の両方で確かめる
    await openAppAs(page, "usr_tanaka", "?route=data.list")
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-access", "verified")
    const SECRET = "株式会社機密テストの担当者に設定されました"
    const unread = () => page.evaluate(() => window.__fdReference!.control.data().notifications.filter((n) => n.userId === "usr_tanaka" && n.workspaceId === "ws_hq" && !n.read).length)
    const before = await unread()
    const { id, customerId, roleId } = await page.evaluate((title) => {
      const c = window.__fdReference!.control
      const customer = c.data().customers.find((x) => x.workspaceId === "ws_hq" && !x.restricted && !c.data().contracts.some((k) => k.customerId === x.id))!
      const id = c.pushNotification({ workspaceId: "ws_hq", userId: "usr_tanaka", type: "business", title, target: { kind: "customer", id: customer.id, label: customer.name } })
      const roleId = c.data().members.find((m) => m.userId === "usr_tanaka" && m.workspaceId === "ws_hq")!.roleId
      return { id: id!, customerId: customer.id, roleId }
    }, SECRET)
    expect(id).toBeTruthy()
    // 新着が一覧に加わってから開く（開いている間の新着は保留される）
    await expect(page.getByTestId("app-notifications-trigger")).toHaveAccessibleName(new RegExp(`${before + 1}`))
    const center = page.getByTestId("app-notifications")
    const row = center.locator(`[data-row-id="${id}"]`)
    const apiTitle = () => page.evaluate((nid) => window.__fdReference!.api.notifications.list({ userId: "usr_tanaka", workspaceId: "ws_hq" }, { limit: 50 }).then((p) => p.items.find((n) => n.id === nid)!), id)
    // 本文（文字と、読み上げの名前）に機密の文がない。行は「閲覧できない内容のお知らせ」で、開けない
    const expectHidden = async () => {
      await expect(row).toContainText("閲覧できない内容のお知らせ")
      await expect(center).not.toContainText(SECRET)
      const names = await center.evaluate((el) => [...el.querySelectorAll("*")].flatMap((n) => [n.getAttribute("aria-label"), n.getAttribute("title")]).filter(Boolean).join("\n"))
      expect(names).not.toContain("機密テスト")
      await expect(row.getByRole("button", { name: /機密テスト/ })).toHaveCount(0)
    }
    const expectShown = async () => {
      await expect(row).toContainText(SECRET)
    }
    await page.getByTestId("app-notifications-trigger").click()
    await expect(center).toBeVisible()
    await expectShown()
    expect((await apiTitle()).title).toBe(SECRET)

    // 1. 認可の再確認中：権限の取得を保留して認可の版を進める。確認できるまで本文を示さない
    await page.evaluate(() => window.__fdReference!.control.hold("access.get"))
    await page.evaluate((rid) => {
      const c = window.__fdReference!.control
      c.setRolePermissions(rid, [...c.data().roles.find((r) => r.id === rid)!.permissions])
    }, roleId)
    await expect(page.getByTestId("app-shell")).not.toHaveAttribute("data-access", "verified")
    await expectHidden()
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("access.get")
      await c.release({ kind: "access.get" })
    })
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-access", "verified")
    await expectShown()

    // 2. 権限の失効：顧客の閲覧の権限を外す。サーバーも本文を返さない
    await page.evaluate((rid) => {
      const c = window.__fdReference!.control
      const role = c.data().roles.find((r) => r.id === rid)!
      c.setRolePermissions(rid, role.permissions.filter((p) => p !== "customers.view" && p !== "customers.view-restricted"))
    }, roleId)
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-access", "verified")
    await expectHidden()
    await page.screenshot({ path: test.info().outputPath("notifications-revoked.png"), fullPage: true })
    const revoked = await apiTitle()
    expect(revoked).toMatchObject({ withheld: true, title: "", target: null })
    expect(JSON.stringify(revoked)).not.toContain("機密テスト")

    // 3. 復権：権限を戻すと、取得し直した通知の本文を示す
    await page.evaluate((rid) => {
      const c = window.__fdReference!.control
      const role = c.data().roles.find((r) => r.id === rid)!
      c.setRolePermissions(rid, [...role.permissions, "customers.view"])
    }, roleId)
    await expectShown()
    expect((await apiTitle()).withheld).toBe(false)

    // 4. 閲覧の制限（認可の版は変わらない）：閲覧者は閲覧を限った顧客を閲覧できない。本文を伏せる
    await page.evaluate((cid) => window.__fdReference!.control.updateCustomer(cid, { restricted: true }), customerId)
    await expectHidden()
    expect((await apiTitle()).withheld).toBe(true)
    await page.evaluate((cid) => window.__fdReference!.control.updateCustomer(cid, { restricted: false }), customerId)
    await expectShown()

    // 5. 対象の削除：閲覧できた顧客の通知は残る（移動先が「見つかりません」を示す）。
    //    削除した時点で閲覧を限っていた顧客、削除の後に閲覧の権限を失った場合は、本文を伏せる
    await page.evaluate((cid) => window.__fdReference!.control.deleteCustomer(cid), customerId)
    await expectShown()
    await page.evaluate((rid) => {
      const c = window.__fdReference!.control
      const role = c.data().roles.find((r) => r.id === rid)!
      c.setRolePermissions(rid, role.permissions.filter((p) => p !== "customers.view"))
    }, roleId)
    await expectHidden()
    expect((await apiTitle()).withheld).toBe(true)
  })

  test("a notification for a customer restricted and then deleted stays hidden from a member without the restricted permission", async ({ page }) => {
    await openAppAs(page, "usr_tanaka", "?route=data.list")
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-access", "verified")
    const { id } = await page.evaluate(() => {
      const c = window.__fdReference!.control
      const customer = c.data().customers.find((x) => x.workspaceId === "ws_hq" && !x.restricted && !c.data().contracts.some((k) => k.customerId === x.id))!
      const id = c.pushNotification({ workspaceId: "ws_hq", userId: "usr_tanaka", type: "business", title: "削除前に制限した顧客の通知", target: { kind: "customer", id: customer.id, label: customer.name } })
      c.updateCustomer(customer.id, { restricted: true })
      c.deleteCustomer(customer.id)
      return { id: id! }
    })
    // 削除の知らせで取得し直した一覧を開く（新着の保留ではなく、取得の結果で確かめる）
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests("notifications.list").filter((r) => r.settled).length)).toBeGreaterThan(1)
    await page.getByTestId("app-notifications-trigger").click()
    const row = page.getByTestId("app-notifications").locator(`[data-row-id="${id}"]`)
    await expect(row).toContainText("閲覧できない内容のお知らせ")
    await expect(page.getByTestId("app-notifications")).not.toContainText("削除前に制限した顧客の通知")
    const item = await page.evaluate((nid) => window.__fdReference!.api.notifications.list({ userId: "usr_tanaka", workspaceId: "ws_hq" }, { limit: 50 }).then((p) => p.items.find((n) => n.id === nid)!), id)
    expect(item).toMatchObject({ withheld: true, title: "", target: null })
  })

  test("leaving an edit with unsaved changes from a notification asks first, and cancelling keeps the notification unread", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=data.edit&customerId=cus_0002")
    await expect(page.getByTestId("record-edit-title")).toBeVisible()
    await page.locator("#record-edit-note").fill("未保存のメモ")
    const id = await page.evaluate(() => window.__fdReference!.control.pushNotification({ workspaceId: "ws_hq", userId: "usr_sato", title: "お知らせの確認", target: { kind: "customer", id: "cus_0004", label: "顧客" } }))
    await page.getByTestId("app-notifications-trigger").click()
    await openedOverlay(page.getByTestId("app-notifications"))
    await page.getByTestId("app-notifications").getByText("お知らせの確認").click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    await expectRoute(page, "data.edit")
    await expect(page.locator("#record-edit-note")).toHaveValue("未保存のメモ")
    expect(await page.evaluate((nid) => window.__fdReference!.control.data().notifications.find((n) => n.id === nid)!.read, id)).toBe(false)
  })
})

test.describe("workspace switching", () => {
  test("A → B → A shows only the selected workspace's data and notifications", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=data.list")
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    const hqFirst = await page.locator("[data-slot=data-table-row-trigger]").first().textContent()
    // 九州支店の取得を保留してから切り替える。保留の間、本社の行を残して表示しない
    await page.evaluate(() => window.__fdReference!.control.hold("customers.list"))
    await openAccountMenu(page)
    await page.getByTestId("app-workspace-ws_kyushu").click({ scroll: "none" })
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-workspace", "ws_kyushu")
    await expect(page.locator("[data-slot=data-table-row-trigger]", { hasText: hqFirst! })).toHaveCount(0)
    // 九州支店から本社へ戻る（A → B → A）。九州支店の遅れた応答は、本社の画面に反映しない
    await openAccountMenu(page)
    await page.getByTestId("app-workspace-ws_hq").click({ scroll: "none" })
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-workspace", "ws_hq")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.unhold("customers.list")
      c.release({ workspaceId: "ws_kyushu" })
      c.release({ workspaceId: "ws_hq" })
    })
    await expect(page.locator("[data-fetch-status]")).toHaveAttribute("data-fetch-status", "ready")
    const regions = await page.locator("[data-slot=data-table] tbody tr[data-row-id]").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-row-id")))
    const kyushuIds = await page.evaluate(() => window.__fdReference!.control.data().customers.filter((c) => c.workspaceId === "ws_kyushu").map((c) => c.id))
    expect(regions.filter((id) => kyushuIds.includes(id!))).toEqual([])
    // 通知も組織ごと：九州支店の通知は、本社の通知センターに出ない
    await page.evaluate(() => window.__fdReference!.control.pushNotification({ workspaceId: "ws_kyushu", userId: "usr_sato", title: "九州支店だけのお知らせ" }))
    await page.getByTestId("app-notifications-trigger").click()
    await expect(page.getByTestId("app-notifications")).toBeVisible()
    await expect(page.getByTestId("app-notifications").getByText("九州支店だけのお知らせ")).toHaveCount(0)
  })

  test("switching the workspace with unsaved changes asks first, and cancelling keeps the input and the workspace", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=data.edit&customerId=cus_0002")
    await expect(page.getByTestId("record-edit-title")).toBeVisible()
    await page.locator("#record-edit-note").fill("切り替えの前のメモ")
    await openAccountMenu(page)
    await page.getByTestId("app-workspace-ws_kyushu").click({ scroll: "none" })
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "編集を続ける" }).click()
    await expect(page.getByTestId("app-shell")).toHaveAttribute("data-workspace", "ws_hq")
    await expect(page.locator("#record-edit-note")).toHaveValue("切り替えの前のメモ")
    // メニューの選択の表示も元に戻る
    await openAccountMenu(page)
    await expect(page.getByTestId("app-workspace-ws_hq")).toHaveAttribute("aria-checked", "true")
  })
})

test.describe("system states and session", () => {
  test("offline and a service outage are shown once in the System Banner", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=data.list")
    await page.evaluate(() => window.__fdReference!.control.setServiceHealth("analytics", "outage"))
    const banner = page.getByTestId("app-banner")
    await expect(banner).toContainText("ダッシュボードと分析を利用できません")
    await page.evaluate(() => window.__fdReference!.control.setConnection(false))
    await expect(banner).toContainText("オフラインです")
    await expect.poll(() => visibleText(banner)).toContain("オフライン")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.setConnection(true)
      c.setServiceHealth("analytics", "operational")
    })
    await expect(banner).toHaveAttribute("data-empty", "true", { timeout: 15_000 })
  })

  test("the header shows the word for offline on narrow screens, with a long workspace name and with 200% text", { tag: "@webkit" }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openAppAs(page, "usr_sato", "?route=data.list")
    await page.evaluate(() => window.__fdReference!.control.setConnection(false))
    const banner = page.getByTestId("app-banner")
    await expect(banner.locator("[data-slot=system-banner-item]")).toHaveAttribute("data-condition", "offline")
    await expectOfflineWordInHeader(page, banner, page.getByTestId("app-header-workspace"))
  })

  for (const locale of ["ja", "en"] as const)
    test(`the header shows "checking the connection" in words that are not broken, with a long workspace name and with 200% text (${locale})`, { tag: "@webkit" }, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      if (locale === "en") {
        await page.addInitScript(() => {
          if (location.pathname === "/" && !location.search) history.replaceState(null, "", `/?locale=en${location.hash}`)
        })
      }
      await openAppAs(page, "usr_sato", "?route=data.list")
      await expect(page.getByTestId("data-list-create")).toBeVisible()
      await page.evaluate(() => {
        window.__fdReference!.control.hold("system.probe")
        window.__fdReference!.control.setConnection(false)
      })
      const banner = page.getByTestId("app-banner")
      const shown = banner.locator("[data-slot=system-banner-item]")
      await expect(shown).toHaveAttribute("data-condition", "offline")
      await page.evaluate(() => window.__fdReference!.control.setConnection(true))
      await expect(shown).toHaveAttribute("data-condition", "connecting")
      await replaceText(page.getByTestId("app-header-workspace"), "東日本エンタープライズ営業本部 首都圏第一営業部")
      for (const [width, size] of [[390, "100%"], [320, "100%"], [390, "200%"]] as const) {
        await page.setViewportSize({ width, height: 844 })
        await page.evaluate((size) => (document.documentElement.style.fontSize = size), size)
        await expect.poll(() => visibleText(shown), `${width}px, ${size}`).toMatch(locale === "en" ? /^(Checkingconnection|Onlinecheck)$/ : /^接続確認中$/)
        expect(await brokenWords(banner), `${width}px, ${size}`).toEqual([])
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      }
    })

  test("signing out with unsaved changes asks first, then shows the sign-in screen without the previous page", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=data.edit&customerId=cus_0002")
    await page.locator("#record-edit-note").fill("ログアウトの前のメモ")
    await openAccountMenu(page)
    await page.getByTestId("app-menu-sign-out").click({ scroll: "none" })
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "変更を破棄" }).click()
    await expectRoute(page, "auth.sign-in")
    await expect(page.getByTestId("app-shell")).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => window.__fdReference!.api.auth.session())).toBeNull()
    expect(hashOf(page)).not.toContain("returnTo")
  })

  test("an expired session shows re-authentication, and the same user returns to the same screen", async ({ page }) => {
    await openAppAs(page, "usr_sato", "?route=analytics.overview")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    await expect(page.getByTestId("app-shell")).toHaveCount(0)
    await expect(page.getByRole("heading", { name: "もう一度ログイン" })).toBeVisible()
    await page.getByTestId("reauth-password").fill(DEMO_PASSWORD)
    await page.getByTestId("reauth-submit").click()
    await expect(page.getByTestId("app-shell")).toBeVisible()
    expect(routeOf(page)).toBe("analytics.overview")
  })
})
