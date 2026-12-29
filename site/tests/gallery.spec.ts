import { expect, test, type Page } from "@playwright/test"
import { chooseOption } from "./choose-option"
import { mkdir } from "node:fs/promises"
import { fileURLToPath } from "node:url"

import { revealOption } from "./reveal-option"

const screenshotDir = fileURLToPath(new URL("../screenshots/", import.meta.url))

/** The part of the demo control in the preview (window.__fdReference) that these tests use. */
type DemoControl = {
  signInAs(userId: string): void
  failAlways(kind: string, mode: string | null): void
  setRolePermissions(roleId: string, permissions: string[]): void
  data(): { roles: { id: string; isOwner: boolean; permissions: string[] }[] }
}

test("Gallery filters 20 existing Pages and keeps the feature visible", async ({ page }) => {
  await page.goto("/flow-design/en/gallery/")
  await expect(page.getByRole("heading", { name: "Explore working screens." })).toBeVisible()
  await expect(page.getByRole("link", { name: /Explore the application/ })).toHaveAttribute("href", "/flow-design/en/gallery/reference-application/")
  await expect(page.locator(".gallery-feature img:visible")).toHaveAttribute("src", "/flow-design/images/reference-application-dashboard-en.png")
  await expect(page.locator(".gallery-card")).toHaveCount(20)
  await page.getByRole("button", { name: "Analytics" }).click()
  await expect(page.locator(".gallery-card")).toHaveCount(3)
  await expect(page.getByRole("heading", { name: "Analysis Overview" })).toBeVisible()
  await page.getByRole("button", { name: "All" }).click()
  await expect(page.locator(".gallery-card")).toHaveCount(20)
})

test("localized Gallery detail offers responsive and full screen controls", async ({ page }) => {
  await page.goto("/flow-design/ja/gallery/strategic-dashboard/")
  await expect(page.getByRole("heading", { name: "戦略ダッシュボード" })).toBeVisible()
  await page.getByRole("button", { name: "Mobile" }).click()
  await expect(page.locator(".gallery-stage-inner")).toHaveCSS("width", "390px")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  expect(await frame.locator("html").evaluate(() => innerWidth)).toBe(390)
  await chooseOption(page.locator(".gallery-toolbar-selects").getByLabel("テーマ"), "Dark")
  await expect(frame.locator("html")).toHaveClass(/dark/)
  await expect(frame.locator(".min-h-dvh").first()).not.toHaveCSS("background-color", "rgb(255, 255, 255)")
  await chooseOption(page.locator(".gallery-toolbar-selects").getByLabel("色"), "Blue")
  expect(await frame.locator("html").evaluate((element) => element.style.getPropertyValue("--primary"))).toBe("#1e40af")
  await page.getByRole("button", { name: "初期化" }).click()
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  await expect(page.locator(".gallery-toolbar-selects").getByLabel("色")).toHaveText("Neutral")
  await expect.poll(() => frame.locator("html").evaluate((element) => element.style.getPropertyValue("--primary"))).not.toBe("#1e40af")
  await page.getByRole("button", { name: "全画面" }).click()
  await expect(page.locator(".gallery-fullscreen")).toBeVisible()
  await expect(page).toHaveURL(/fullscreen=1/)
  await page.getByRole("button", { name: "閉じる" }).click()
  await expect(page).not.toHaveURL(/fullscreen=1/)
  const docsLink = page.getByRole("link", { name: /Docs で導入方法を見る/ })
  await expect(docsLink).toHaveAttribute("href", "/flow-design/ja/docs/pages/strategic-dashboard/")
  await docsLink.click()
  await expect(page).toHaveURL("/flow-design/ja/docs/pages/strategic-dashboard/")
  await expect(page.locator("html")).toHaveAttribute("lang", "ja")
  await expect(page.getByRole("heading", { name: "Strategic Dashboard", level: 1 })).toBeVisible()
  await expect(page.locator(".docs-heading > p:last-child")).toHaveText("経営の判断のために、事業の現在の状況、推移、増減の要因を、考える順に示す画面。")
})

test("the preview starts with glass, and the surface selector and reset keep to it", async ({ page }) => {
  await page.goto("/flow-design/ja/gallery/data-list/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  const surface = page.locator(".gallery-toolbar-selects").getByLabel("面")
  const search = frame.getByRole("searchbox").or(frame.getByRole("textbox")).first()
  await expect(search).toBeVisible()
  await expect(surface).toHaveText("ガラス")
  await expect(search).toHaveAttribute("data-surface", "glass")
  await search.fill("A")
  await chooseOption(surface, "標準")
  await expect(frame.locator("[data-surface]")).toHaveCount(0)
  await expect(search).toHaveValue("A")
  await chooseOption(surface, "ガラス")
  await expect(search).toHaveAttribute("data-surface", "glass")
  await expect(search).toHaveValue("A")
  await page.getByRole("button", { name: "初期化" }).click()
  await expect(search).toHaveValue("")
  await expect(surface).toHaveText("ガラス")
  await expect(search).toHaveAttribute("data-surface", "glass")
  await search.fill("A")
  await chooseOption(surface, "標準")
  await expect(frame.locator("[data-surface]")).toHaveCount(0)
  await page.getByRole("button", { name: "初期化" }).click()
  await expect(surface).toHaveText("ガラス")
  await expect(search).toHaveAttribute("data-surface", "glass")
  await expect(search).toHaveValue("")
})

// Every state that React writes into the frame, in order. The callback runs before the browser can paint that state.
const recordFrame = () => {
  if (location.pathname !== "/flow-design/preview-frame/") return
  const states: string[] = []
  Object.assign(window, { __states: states })
  new MutationObserver(() => {
    // A screen that still loads its data can have no control yet.
    const controls = [...document.querySelectorAll("#preview-root :is([data-slot=button], [data-slot=input], [data-slot=select-trigger])")]
    if (!controls.length) return
    const html = document.documentElement
    const state = `${html.lang} ${html.classList.contains("dark") ? "dark" : "light"} ${controls.some((control) => control.getAttribute("data-surface") === "glass") ? "glass" : "standard"}`
    if (states.at(-1) !== state) states.push(state)
  }).observe(document, { childList: true, subtree: true, attributes: true })
}

test("the first picture of a preview has its language, theme and surface", { tag: "@webkit" }, async ({ page }) => {
  await page.addInitScript(recordFrame)
  await page.emulateMedia({ colorScheme: "dark" })
  for (const [path, expected] of [
    ["en/gallery/data-list/", "en dark glass"], ["en/gallery/reference-application/", "en dark glass"], ["ja/gallery/sign-in/", "ja dark glass"],
    ["en/docs/components/select/", "en dark standard"],
  ]) {
    await page.goto(`/flow-design/${path}`)
    await page.locator(".managed-preview").first().scrollIntoViewIfNeeded()
    await expect(page.locator(".managed-preview").first()).toHaveAttribute("data-status", "ready")
    const frame = page.frameLocator(".managed-preview iframe").first()
    await expect(frame.locator("#preview-root :is([data-slot=button], [data-slot=input], [data-slot=select-trigger])").first()).toBeVisible()
    expect(await frame.locator("html").evaluate(() => (window as unknown as { __states: string[] }).__states), path).toEqual([expected])
  }
})

test("Theme Builder shows the standard surface, also after its reset", async ({ page }) => {
  await page.goto("/flow-design/en/theme-builder/")
  await page.locator(".managed-preview").scrollIntoViewIfNeeded()
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  for (const item of await page.locator(".tb-preview-controls select").first().locator("option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value))) {
    await page.locator(".tb-preview-controls select").first().selectOption(item)
    await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
    await expect(frame.locator("#preview-root button").first(), item).toBeAttached()
    await expect(frame.locator("[data-surface], [data-slot=glass-background]"), item).toHaveCount(0)
  }
  await page.locator(".managed-preview-actions").getByRole("button", { name: "Reset" }).click()
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  await expect(frame.locator("#preview-root button").first()).toBeAttached()
  await expect(frame.locator("[data-surface], [data-slot=glass-background]")).toHaveCount(0)
})

test("the Reference Application has the background behind its glass Sidebar and header", { tag: "@webkit" }, async ({ page }) => {
  await page.goto("/flow-design/ja/gallery/reference-application/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  const background = frame.locator("[data-slot=glass-background]")
  const sidebar = frame.getByTestId("app-sidebar")
  const surface = page.locator(".gallery-toolbar-selects").getByLabel("面")
  await frame.getByTestId("sign-in-email").fill("hanako.sato@example.com")
  await frame.getByTestId("sign-in-password").fill("flow-demo-2026")
  await frame.getByTestId("sign-in-submit").click()
  await sidebar.getByRole("link", { name: "顧客" }).click()
  await expect(frame.getByRole("heading", { name: "顧客", exact: true, level: 1 })).toBeVisible()
  await expect(background).toHaveCount(1)
  await expect(frame.locator("[data-slot=app-shell-header] [data-surface=glass], [data-slot=app-shell-header][data-surface=glass]").first()).toBeVisible()
  // It fills the whole application and takes no press.
  expect(await background.evaluate((element) => { const box = element.getBoundingClientRect(); return [box.x, box.y, box.width >= innerWidth, box.height >= innerHeight, getComputedStyle(element).pointerEvents] })).toEqual([0, 0, true, true, "none"])
  await chooseOption(surface, "標準")
  await expect(frame.locator("[data-surface], [data-slot=glass-background]")).toHaveCount(0)
  await expect(frame.getByRole("heading", { name: "顧客", exact: true, level: 1 })).toBeVisible()
  await chooseOption(surface, "ガラス")
  await expect(background).toHaveCount(1)
  await expect(frame.getByRole("heading", { name: "顧客", exact: true, level: 1 })).toBeVisible()
  await page.getByRole("button", { name: "初期化" }).click()
  await expect(frame.getByTestId("sign-in-submit")).toHaveAttribute("data-surface", "glass")
})

// The three settings screens have their own App Shell (preview/src/reference/pages/settings/settings-connect.tsx).
for (const [path, name] of [["profile-settings", "氏名"], ["organization-settings", "組織の名前"], ["notification-settings", null]] as const) {
  test(`${path}: a floating glass Sidebar from the first picture, and the present Sidebar with the standard surface`, { tag: "@webkit" }, async ({ page }) => {
    // The Sidebar in every state that React writes into the frame, before the browser can paint that state.
    await page.addInitScript(() => {
      if (location.pathname !== "/flow-design/preview-frame/") return
      const states: string[] = []
      Object.assign(window, { __sidebars: states })
      new MutationObserver(() => {
        const sidebar = document.querySelector<HTMLElement>("[data-slot=sidebar]")
        if (!sidebar) return
        const state = `${sidebar.dataset.variant} ${sidebar.querySelector("[data-surface=glass]") || sidebar.dataset.surface === "glass" ? "glass" : "opaque"}`
        if (states.at(-1) !== state) states.push(state)
      }).observe(document, { childList: true, subtree: true, attributes: true })
    })
    await page.goto(`/flow-design/ja/gallery/${path}/`)
    await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
    const frame = page.frameLocator(".managed-preview iframe")
    const surface = page.locator(".gallery-toolbar-selects").getByLabel("面")
    const sidebar = frame.locator("[data-slot=sidebar]")
    const background = frame.locator("[data-slot=glass-background]")
    const main = frame.getByTestId("settings-shell-main")
    const glass = async () => {
      await expect(sidebar).toHaveAttribute("data-variant", "floating")
      await expect(background).toHaveCount(1)
      await expect(frame.locator("[data-slot=app-shell-header] [data-surface=glass], [data-slot=app-shell-header][data-surface=glass]").first()).toBeVisible()
      // The name of the product stands once, and the page lies on an opaque surface with round corners.
      await expect(frame.getByText("Reference Application").filter({ visible: true })).toHaveCount(1)
      const page = await main.locator("[data-slot=page-layout]").evaluate((element) => { const style = getComputedStyle(element); return [style.backgroundColor === getComputedStyle(document.body).backgroundColor, parseFloat(style.borderTopLeftRadius) > 0] })
      expect(page).toEqual([true, true])
    }
    await expect(main.getByRole("heading", { name: "設定", exact: true, level: 1 })).toBeVisible()
    expect(await frame.locator("html").evaluate(() => (window as unknown as { __sidebars: string[] }).__sidebars)).toEqual(["floating glass"])
    await glass()

    // A changed input keeps its value while the surface changes.
    const field = name ? main.getByRole("textbox", { name, exact: true }) : main.getByRole("switch").and(main.locator(":not([data-disabled])")).first()
    await expect(field).toBeVisible()
    const read = () => name ? field.inputValue() : field.getAttribute("aria-checked")
    const initial = await read()
    if (name) await field.fill("変更した値"); else await field.click()
    await expect.poll(read).not.toBe(initial)
    const changed = await read()
    await chooseOption(surface, "標準")
    await expect(frame.locator("[data-surface], [data-slot=glass-background], [data-slot=sidebar][data-variant=floating]")).toHaveCount(0)
    await expect(sidebar).toBeVisible()
    expect(await read()).toBe(changed)
    await chooseOption(surface, "ガラス")
    await glass()
    expect(await read()).toBe(changed)

    await page.getByRole("button", { name: "初期化" }).click()
    await expect.poll(read).toBe(initial)
    await expect(surface).toHaveText("ガラス")
    await glass()
  })
}

test("a settings screen with a folded glass Sidebar shows the open Sidebar with the standard surface", async ({ page }) => {
  await page.goto("/flow-design/ja/gallery/profile-settings/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  const surface = page.locator(".gallery-toolbar-selects").getByLabel("面")
  const sidebar = frame.locator("[data-slot=sidebar]")
  const menu = frame.getByRole("button", { name: "メニュー", exact: true })
  await menu.click()
  await expect(sidebar).toHaveAttribute("data-collapsible", "icon")
  // The standard surface has no button that opens the Sidebar at this width.
  await chooseOption(surface, "標準")
  await expect(menu).toBeHidden()
  await expect(sidebar.getByRole("link", { name: "顧客" })).toBeInViewport({ ratio: 1 })
  await chooseOption(surface, "ガラス")
  await expect(sidebar).toHaveAttribute("data-collapsible", "icon")
})

test("the screens behind the settings and after the sign-in stand on the same glass shell", { tag: "@webkit" }, async ({ page }) => {
  const frame = page.frameLocator(".managed-preview iframe")
  const surface = page.locator(".gallery-toolbar-selects").getByLabel("面")
  const notice = frame.getByTestId("reference-unconnected")
  // The text of the notice lies on an opaque surface, not on the background.
  const opaque = () => notice.evaluate((element) => getComputedStyle(element.parentElement!).backgroundColor === getComputedStyle(document.body).backgroundColor)
  await page.goto("/flow-design/ja/gallery/profile-settings/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  await frame.locator("[data-slot=sidebar]").getByRole("link", { name: "顧客" }).click()
  await expect(notice).toBeVisible()
  await expect(frame.locator("[data-slot=sidebar]")).toHaveAttribute("data-variant", "floating")
  expect(await opaque()).toBe(true)

  await page.goto("/flow-design/ja/gallery/sign-in/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  await frame.getByTestId("sign-in-email").fill("hanako.sato@example.com")
  await frame.getByTestId("sign-in-password").fill("flow-demo-2026")
  await frame.getByTestId("sign-in-submit").click()
  await expect(notice).toBeVisible()
  await expect(frame.locator("[data-slot=app-shell-header]")).toHaveAttribute("data-surface", "glass")
  await expect(frame.locator("[data-slot=glass-background]")).toHaveCount(1)
  expect(await opaque()).toBe(true)
  await chooseOption(surface, "標準")
  await expect(frame.locator("[data-surface], [data-slot=glass-background]")).toHaveCount(0)
  await expect(notice).toBeVisible()
})

// Both stand above the page, on the background.
test("the checklist after the initial setup, and its error, lie on an opaque surface with glass", { tag: "@webkit" }, async ({ page }) => {
  const frame = page.frameLocator(".managed-preview iframe")
  await page.goto("/flow-design/ja/gallery/initial-setup/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  await frame.getByTestId("initial-setup-name").fill("中村デザイン事務所")
  await frame.getByTestId("initial-setup-next").click()
  await frame.getByTestId("initial-setup-create").click()
  const checklist = frame.getByTestId("getting-started-checklist")
  await expect(checklist).toBeVisible()
  const [checklistColour, pageColour] = await checklist.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(document.body).backgroundColor])
  await expect(frame.locator("[data-slot=glass-background]")).toHaveCount(1)
  expect(checklistColour).toBe(pageColour)

  // The error that replaces the checklist: the permissions change, and the request for the new ones fails.
  await checklist.evaluate(() => {
    const { control } = (window as unknown as { __fdReference: { control: DemoControl } }).__fdReference
    control.failAlways("access.get", "network-before")
    for (const role of control.data().roles) if (role.isOwner) control.setRolePermissions(role.id, [...role.permissions])
  })
  const error = frame.getByTestId("getting-started-error")
  await expect(error).toBeVisible()
  await expect(frame.locator("[data-slot=glass-background]")).toHaveCount(1)
  expect(await error.evaluate((element) => getComputedStyle(element.firstElementChild!).backgroundColor)).toBe(pageColour)
})

test("the notice that a different user signed in lies on an opaque surface with glass", { tag: "@webkit" }, async ({ page }) => {
  const frame = page.frameLocator(".managed-preview iframe")
  const notice = frame.getByTestId("reference-frame-status")
  const opaque = () => notice.evaluate((element) => getComputedStyle(element).backgroundColor === getComputedStyle(document.body).backgroundColor)
  await page.goto("/flow-design/ja/gallery/profile-settings/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  await expect(frame.getByRole("heading", { level: 1 })).toBeVisible()
  await notice.evaluate(() => (window as unknown as { __fdReference: { control: DemoControl } }).__fdReference.control.signInAs("usr_tanaka"))
  await expect(notice).toContainText("別の利用者がログインしたため")
  await expect(frame.locator("[data-slot=glass-background]")).toHaveCount(1)
  expect(await opaque()).toBe(true)
  await chooseOption(page.locator(".gallery-toolbar-selects").getByLabel("面"), "標準")
  await expect(frame.locator("[data-surface], [data-slot=glass-background]")).toHaveCount(0)
  await expect(notice).toContainText("別の利用者がログインしたため")
  expect(await opaque()).toBe(false)
})

for (const [name, feature] of [["more contrast", ["prefers-contrast", "more"]], ["reduced transparency", ["prefers-reduced-transparency", "reduce"]]] as const) {
  test(`${name}: the surface selector shows the standard surface from the first HTML and cannot be changed`, async ({ page }) => {
    const session = await page.context().newCDPSession(page)
    await session.send("Emulation.setEmulatedMedia", { features: [{ name: feature[0], value: feature[1] }] })
    let release = () => {}
    const held = new Promise<void>((done) => { release = done })
    await page.route("**/assets/*.js", async (route) => { await held; await route.continue() })
    for (const [locale, label, standard] of [["ja", "面", "標準"], ["en", "Surface", "Standard"]] as const) {
      await page.goto(`/flow-design/${locale}/gallery/data-list/`, { waitUntil: "commit" })
      const surface = page.locator(".gallery-toolbar-selects").getByLabel(label)
      const box = () => surface.evaluate((element) => { const { x, y, width, height } = element.getBoundingClientRect(); return [x, y, width, height, getComputedStyle(element).opacity] })
      if (locale === "ja") {
        await expect(page.locator(".footer")).toBeAttached()
        await expect(surface).toHaveText(standard)
        const before = await box()
        release()
        await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
        expect(await box()).toEqual(before)
      }
      await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
      await expect(surface).toHaveText(standard)
      await expect(surface).toBeDisabled()
      await expect(page.frameLocator(".managed-preview iframe").locator("#preview-root button").first()).toBeAttached()
      await expect(page.frameLocator(".managed-preview iframe").locator("[data-surface]")).toHaveCount(0)
    }
    // The setting of the system can change while the page is open.
    await session.send("Emulation.setEmulatedMedia", { features: [] })
    await expect(page.locator(".gallery-toolbar-selects").getByLabel("Surface")).toHaveText("Glass")
    await expect(page.locator(".gallery-toolbar-selects").getByLabel("Surface")).toBeEnabled()
    await expect(page.frameLocator(".managed-preview iframe").locator("[data-surface=glass]").first()).toBeAttached()
  })
}

test("a Gallery page links to the Docs page Glass", async ({ page }) => {
  for (const [locale, name] of [["ja", "Docs でガラスの使い方を見る"], ["en", "Read about glass in Docs"]] as const) {
    for (const path of ["data-list", "reference-application"]) {
      await page.goto(`/flow-design/${locale}/gallery/${path}/`)
      await expect(page.getByRole("link", { name })).toHaveAttribute("href", `/flow-design/${locale}/docs/glass/`)
    }
  }
})

test("the Glass page shows the preview and the usage", async ({ page }) => {
  for (const [locale, usage] of [["ja", "使い方"], ["en", "Usage"]] as const) {
    await page.goto(`/flow-design/${locale}/docs/glass/`)
    await expect(page.getByRole("heading", { level: 1, name: "Glass" })).toBeVisible()
    await expect(page.getByRole("heading", { level: 2, name: usage })).toBeVisible()
    await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
    await expect(page.frameLocator(".managed-preview iframe").locator("[data-surface=glass]").first()).toBeAttached()
  }
})

test("Gallery language selector remains on the same Page", async ({ page }) => {
  await page.goto("/flow-design/ja/gallery/data-list/")
  await chooseOption(page.getByRole("combobox", { name: "言語" }), "English")
  await expect(page).toHaveURL("/flow-design/en/gallery/data-list/")
  await expect(page.getByRole("heading", { name: "Data List" })).toBeVisible()
})

test("Reference Application keeps its session and route after signing in inside the managed frame", async ({ page }) => {
  await page.goto("/flow-design/ja/gallery/reference-application/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  await frame.getByTestId("sign-in-email").fill("hanako.sato@example.com")
  await frame.getByTestId("sign-in-password").fill("flow-demo-2026")
  await frame.getByTestId("sign-in-submit").click()
  await expect(frame.getByTestId("app-shell")).toBeVisible()
  await expect(frame.getByRole("heading", { name: "事業の状況" })).toBeVisible()
  await expect(frame.locator('[data-slot="analysis-period-select"]')).toContainText("今月")
  await expect(frame.getByTestId("strategic-plan-filter")).toContainText("すべてのプラン")
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "顧客" }).click()
  await expect(frame.getByRole("heading", { name: "顧客" })).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "取り込み" }).click()
  await expect(frame.getByRole("heading", { name: "顧客の取り込み", level: 1 })).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "分析" }).click()
  await expect(frame.getByRole("heading", { name: "解約の分析", level: 1 })).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "設定" }).click()
  await expect(frame.getByTestId("profile-settings")).toBeVisible()
  await expect(frame.getByRole("heading", { name: "設定", level: 1 })).toBeVisible()
  await expect(frame.getByRole("heading", { name: "氏名とメールアドレス" })).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "メンバー" }).click()
  await expect(frame.getByRole("heading", { name: "メンバー", level: 1 })).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "ロール" }).click()
  await expect(frame.getByRole("heading", { name: "ロール", level: 1 })).toBeVisible()
  const administrator = frame.getByTestId("roles-item-rol_hq_admin")
  await administrator.click()
  await expect(administrator).toHaveAttribute("aria-current", "true")
  const manageRoles = frame.getByTestId("roles-matrix").locator('[data-permission="roles.manage"]')
  await expect(manageRoles).toContainText("ロールを作成・変更・削除")
  await expect(manageRoles).toHaveAttribute("data-granted", "true")
  await expect(manageRoles.locator("span.sr-only")).toHaveText("：できる")
})

test("Reference Application keeps the signed-in session after the Gallery frame leaves the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 })
  await page.goto("/flow-design/ja/gallery/reference-application/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  await frame.getByTestId("sign-in-email").fill("hanako.sato@example.com")
  await frame.getByTestId("sign-in-password").fill("flow-demo-2026")
  await frame.getByTestId("sign-in-submit").click()
  await expect(frame.getByTestId("app-shell")).toBeVisible()
  await page.evaluate(() => {
    const spacer = document.createElement("div")
    spacer.style.height = "2000px"
    document.body.append(spacer)
  })
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect.poll(() => page.locator(".gallery-stage").evaluate((element) => element.getBoundingClientRect().bottom < 0)).toBe(true)
  await expect(page.locator(".managed-preview iframe")).toHaveCount(1)
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(frame.getByTestId("app-shell")).toBeVisible()
  await expect(frame.getByRole("heading", { name: "事業の状況" })).toBeVisible()
})

test("English Reference Application uses the same signed-in dashboard and localized controls", async ({ page }) => {
  await page.goto("/flow-design/en/gallery/reference-application/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  await frame.getByTestId("sign-in-email").fill("hanako.sato@example.com")
  await frame.getByTestId("sign-in-password").fill("flow-demo-2026")
  await frame.getByTestId("sign-in-submit").click()
  await expect(frame.getByTestId("app-shell")).toBeVisible()
  await expect(frame.getByRole("heading", { name: "Business overview" })).toBeVisible()
  await expect(frame.getByRole("link", { name: "Skip to main content", includeHidden: true })).toHaveCount(1)
  await expect(frame.getByRole("heading", { name: "Getting started" })).toBeVisible()
  const customersLink = frame.getByTestId("app-sidebar").getByRole("link", { name: "Customers", exact: true })
  await expect(customersLink).toBeVisible()
  await expect(frame.getByRole("heading", { name: "Key metrics" })).toBeVisible()
  await expect(frame.getByText("MRR (monthly recurring revenue)")).toBeVisible()
  await expect(frame.getByTestId("strategic-metric-mrr")).toContainText("¥")
  // 達成・超過の状態の文は画面に置かず、読み上げの値（aria-valuetext）にだけ含める（v0.1.2 から）
  await expect(frame.getByTestId("strategic-metric-mrr").getByRole("progressbar")).toHaveAttribute("aria-valuetext", /, Target exceeded$/)
  await expect(frame.getByTestId("strategic-metric-mrr")).not.toContainText("Target exceeded")
  await expect(frame.locator('[data-slot="analysis-period-applied"]')).toContainText(/\d{2}\/\d{2}\/\d{4} – /)
  await expect(frame.locator('[data-slot="comparison-range"]')).toContainText("same elapsed days")
  // 公平に比べられない理由は、比較の選択の下に短い 1 行で示す（v0.1.2 から。v0.1.1 までは 2 行に折り返す全文）
  await expect(frame.locator('[data-slot="comparison-range"]')).toContainText("No change shown (today in progress)")
  await expect(frame.locator('[data-slot="analysis-period-select"]')).toContainText("This month")
  await frame.locator('[data-slot="analysis-period-select"]').click()
  await expect(frame.getByRole("option", { name: "Last month" })).toBeVisible()
  // Options in the preview frame are shown with revealOption and pressed without scrolling (Issue #67; rule 6)
  await revealOption(frame.getByRole("option", { name: "Last month" }))
  await frame.getByRole("option", { name: "Last month" }).click({ scroll: "none" })
  await expect(frame.locator('[data-slot="analysis-period-select"]')).toContainText("Last month")
  await frame.getByTestId("strategic-plan-filter").click()
  await expect(frame.getByRole("option", { name: "Standard" })).toBeVisible()
  await revealOption(frame.getByRole("option", { name: "Standard" }))
  await frame.getByRole("option", { name: "Standard" }).click({ scroll: "none" })
  await expect(frame.getByTestId("strategic-plan-filter")).toContainText("Standard")
  await customersLink.click()
  await expect(frame.getByRole("heading", { name: "Customers", exact: true })).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "Import" }).click()
  await expect(frame.getByRole("heading", { name: "Import customers", level: 1 })).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "Analytics" }).click()
  await expect(frame.getByRole("heading", { name: "Churn analysis", level: 1 })).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "Settings" }).click()
  await expect(frame.getByTestId("profile-settings")).toBeVisible()
  await expect(frame.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible()
  await expect(frame.getByRole("heading", { name: "Name and email address" })).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "Members" }).click()
  await expect(frame.getByRole("heading", { name: "Members", level: 1 })).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "Roles" }).click()
  await expect(frame.getByRole("heading", { name: "Roles", level: 1 })).toBeVisible()
  const administrator = frame.getByTestId("roles-item-rol_hq_admin")
  await administrator.click()
  await expect(administrator).toHaveAttribute("aria-current", "true")
  const matrix = frame.getByTestId("roles-matrix")
  for (const [permission, label] of [["roles.manage", "Create, edit, and delete roles"], ["customers.view", "View customers"]] as const) {
    const cell = matrix.locator(`[data-permission="${permission}"]`)
    await expect(cell).toContainText(label)
    await expect(cell).toHaveAttribute("data-granted", "true")
    await expect(cell.locator("span.sr-only")).toHaveText(": Allowed")
  }
})

test("English Reference Application keeps a custom role name through its managed route", async ({ page }) => {
  await page.goto("/flow-design/en/gallery/reference-application/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  await frame.getByTestId("sign-in-email").fill("hanako.sato@example.com")
  await frame.getByTestId("sign-in-password").fill("flow-demo-2026")
  await frame.getByTestId("sign-in-submit").click()
  await expect(frame.getByTestId("app-shell")).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "Roles" }).click()
  await expect(frame.getByRole("heading", { name: "Roles", level: 1 })).toBeVisible()
  await frame.getByTestId("roles-create").click()
  await frame.getByTestId("roles-editor-name").fill("ロール")
  await frame.getByTestId("roles-editor-description").fill("ロール")
  await frame.getByTestId("roles-editor-perm-check-customers.view").click()
  await frame.getByTestId("roles-editor-save").click()
  await expect(frame.getByText('Role "ロール" has been registered')).toBeVisible()
  await expect(frame.getByTestId("roles-detail").locator('p[class*="max-w-"]')).toHaveText("ロール")
  await expect(frame.getByTestId("roles-matrix").getByRole("table")).toHaveAccessibleName("Permissions granted by ロール")
  // 標準のロールの名前は、英語では大文字で始める（v0.1.1 までは "administrator"）
  await expect(frame.getByTestId("roles-item-rol_hq_admin")).toContainText("Administrator")
})

test("English dashboard explains invalid comparison and date input in English", async ({ page }) => {
  await page.goto("/flow-design/en/gallery/strategic-dashboard/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  await expect(frame.getByRole("heading", { name: "Business overview" })).toBeVisible()
  await frame.locator('[data-slot="comparison-select"] [role="combobox"]').click()
  // The frame extends past the page viewport; revealOption scrolls the page, not the frame's document (Issue #67; rule 6)
  await revealOption(frame.getByRole("option", { name: "Custom range" }))
  await frame.getByRole("option", { name: "Custom range" }).click({ scroll: "none" })
  await expect(frame.locator('[data-slot="comparison-unavailable"]')).toHaveText("Select a comparison period.")
  const periodTrigger = frame.locator('[data-slot="analysis-period-select"]')
  await periodTrigger.click()
  await expect(periodTrigger).toHaveAttribute("aria-expanded", "true")
  const periodListId = await periodTrigger.getAttribute("aria-controls")
  expect(periodListId).toBeTruthy()
  const customPeriod = frame.locator(`[id="${periodListId}"]`).getByRole("option", { name: "Custom range" })
  await revealOption(customPeriod)
  await customPeriod.click({ scroll: "none" })
  await expect(frame.getByRole("button", { name: "Choose a period from the calendar" })).toBeVisible()
  await frame.getByRole("textbox", { name: "Start date" }).fill("02/30/2026")
  await frame.getByRole("textbox", { name: "Start date" }).press("Tab")
  await expect(frame.locator('[data-slot="analysis-period-filter"]')).toContainText("This date does not exist")
})

test("English Reference Application localizes operations and notification controls", async ({ page }) => {
  await page.goto("/flow-design/en/gallery/reference-application/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  await frame.getByTestId("sign-in-email").fill("hanako.sato@example.com")
  await frame.getByTestId("sign-in-password").fill("flow-demo-2026")
  await frame.getByTestId("sign-in-submit").click()
  await expect(frame.getByRole("heading", { name: "Business overview" })).toBeVisible()
  await frame.getByTestId("app-sidebar").getByRole("link", { name: "Operations" }).click()
  await expect(frame.getByRole("heading", { name: "Operations", exact: true })).toBeVisible()
  await expect(frame.getByTestId("ops-issues")).toContainText("Needs attention")
  await expect(frame.getByTestId("ops-job-counts")).toContainText("System jobs")
  await expect(frame.getByTestId("ops-job-list")).toContainText("Result unknown")
  await expect(frame.getByTestId("ops-refresh")).toHaveText("Refresh")
  await frame.getByTestId("app-notifications-trigger").click()
  await expect(frame.getByRole("heading", { name: "Notifications" })).toBeVisible()
  await expect(frame.getByRole("button", { name: "Unread", exact: true })).toBeVisible()
  await expect(frame.getByText("Import results can now be exported as CSV")).toBeVisible()
  await expect(frame.getByTestId("app-notifications-settings")).toHaveText("Notification settings")
  await expect(frame.getByTestId("reference-verify").locator("summary")).toContainText("Verification controls")
})

test("Gallery reset clears only the current demo input", async ({ page }) => {
  await page.goto("/flow-design/ja/gallery/sign-in/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  await frame.getByTestId("sign-in-email").fill("hanako.sato@example.com")
  await page.getByRole("button", { name: "初期化" }).click()
  await expect(frame.getByTestId("sign-in-email")).toHaveValue("")
  await expect(page).toHaveURL(/\/ja\/gallery\/sign-in\/$/)
})

test("Gallery representative views remain usable at desktop and mobile widths", async ({ page }) => {
  await mkdir(screenshotDir, { recursive: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/flow-design/en/gallery/")
  await expect(page.locator(".gallery-card")).toHaveCount(20)
  await page.screenshot({ path: `${screenshotDir}/gallery-en-light-1440.png`, fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/flow-design/ja/gallery/")
  await page.getByRole("button", { name: "ダークモード", pressed: false }).click()
  await expect(page.locator("html")).toHaveClass(/dark/)
  await page.screenshot({ path: `${screenshotDir}/gallery-ja-dark-390.png`, fullPage: true })
  await page.setViewportSize({ width: 320, height: 740 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.goto("/flow-design/ja/gallery/data-list/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  await expect(page.locator(".gallery-stage-inner")).toHaveCSS("width", "320px")
  await expect(page.frameLocator(".managed-preview iframe").getByRole("button", { name: "顧客を登録" })).toBeVisible()
  await expect(page.frameLocator(".managed-preview iframe").getByText(/最新の権限を確かめています/)).toHaveCount(0)
  await page.screenshot({ path: `${screenshotDir}/gallery-detail-ja-dark-320.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("Gallery detail applies a real tablet viewport at 1280 and narrow desktop widths", async ({ page }) => {
  await mkdir(screenshotDir, { recursive: true })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/flow-design/en/gallery/operational-dashboard/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  await expect(frame.getByRole("heading", { name: "Operations", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Tablet" }).click()
  await expect(page.locator(".gallery-stage-inner")).toHaveCSS("width", "768px")
  expect(await frame.locator("html").evaluate(() => innerWidth)).toBe(768)
  await chooseOption(page.locator(".gallery-toolbar-selects").getByLabel("Theme"), "Dark")
  await expect(frame.locator("html")).toHaveClass(/dark/)
  await page.screenshot({ path: `${screenshotDir}/gallery-operations-en-dark-tablet-1280.png`, fullPage: true })
  await page.setViewportSize({ width: 900, height: 900 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(frame.getByRole("heading", { name: "Operations", exact: true })).toBeVisible()
})

// The stage, the iframe box, and the iframe viewport are measured separately: the viewport keeps the selected width,
// and the iframe box is that viewport scaled to the stage unless the user chooses actual size.
const stageGeometry = (page: Page) => page.evaluate(() => {
  const stage = document.querySelector<HTMLElement>(".gallery-stage")!
  const iframe = document.querySelector<HTMLIFrameElement>(".managed-preview iframe")!
  const stageBox = stage.getBoundingClientRect()
  const frameBox = iframe.getBoundingClientRect()
  return {
    stageLeft: stageBox.left + stage.clientLeft, stageRight: stageBox.left + stage.clientLeft + stage.clientWidth, stageHeight: stage.clientHeight,
    frameLeft: frameBox.left, frameRight: frameBox.right, frameWidth: frameBox.width, frameHeight: frameBox.height,
    stageScrollX: stage.scrollWidth - stage.clientWidth, pageScrollX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }
})
const frameViewport = (page: Page) => page.frameLocator(".managed-preview iframe").locator("html").evaluate(() => ({ width: innerWidth, height: innerHeight }))

test("Gallery Desktop keeps a 1440 px viewport, fits it in the stage, and scrolls by keyboard at actual size", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto("/flow-design/en/gallery/strategic-dashboard/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const viewport = await frameViewport(page)
  expect(viewport.width).toBe(1440)
  let box = await stageGeometry(page)
  expect(box.frameLeft).toBeGreaterThanOrEqual(box.stageLeft - 0.5)
  expect(box.frameRight).toBeLessThanOrEqual(box.stageRight + 0.5)
  expect(box.frameHeight).toBeLessThanOrEqual(box.stageHeight + 0.5)
  expect(box.stageScrollX).toBe(0)
  expect(box.pageScrollX).toBe(0)
  const percent = Math.floor(box.frameWidth / 1440 * 100)
  expect(percent).toBeLessThan(100)
  await expect(page.locator(".gallery-viewport-size")).toHaveText(`1440 × ${viewport.height} px · ${percent}%`)
  await expect(page.locator(".gallery-status")).toHaveText("")

  const zoom = page.getByRole("button", { name: "Actual size" })
  await expect(zoom).toHaveAttribute("aria-pressed", "false")
  await zoom.click()
  await expect(zoom).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator(".gallery-viewport-size")).toHaveText(/^1440 × \d+ px · 100%$/)
  await expect(page.locator(".gallery-status")).toHaveText("Scroll sideways to see the right side. With a keyboard, focus the screen area and use the Left and Right Arrow keys, Home, or End.")
  box = await stageGeometry(page)
  expect(box.frameWidth).toBe(1440)
  expect(box.stageScrollX).toBeGreaterThan(0)
  expect(box.pageScrollX).toBe(0)
  expect((await frameViewport(page)).width).toBe(1440)
  const stage = page.getByRole("region", { name: "Interactive screen" })
  await page.getByRole("button", { name: "Fullscreen" }).focus()
  await page.keyboard.press("Tab")
  await expect(stage).toBeFocused()
  const scrollLeft = () => stage.evaluate((element) => element.scrollLeft)
  await page.keyboard.press("ArrowRight")
  await expect.poll(scrollLeft).toBe(40)
  await page.keyboard.press("End")
  await expect.poll(scrollLeft).toBe(box.stageScrollX)
  await page.keyboard.press("ArrowLeft")
  await expect.poll(scrollLeft).toBe(box.stageScrollX - 40)
  await page.keyboard.press("Home")
  await expect.poll(scrollLeft).toBe(0)

  await page.getByRole("button", { name: "Tablet" }).click()
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  expect((await frameViewport(page)).width).toBe(768)
  box = await stageGeometry(page)
  expect(box.frameWidth).toBe(768)
  expect(box.stageScrollX).toBe(0)
  await expect(zoom).toHaveAttribute("aria-disabled", "true")
  await expect(stage).not.toHaveAttribute("tabindex")
  await expect(page.locator(".gallery-status")).toHaveText("")
})

test("Gallery Mobile is interactive at 100% on 320 and 390 px windows and Desktop fits there", async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto("/flow-design/ja/gallery/data-list/")
    await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
    await expect(page.getByRole("button", { name: "Mobile" })).toHaveAttribute("aria-pressed", "true")
    expect((await frameViewport(page)).width).toBe(width)
    let box = await stageGeometry(page)
    expect(box.frameWidth).toBe(width)
    expect(box.frameLeft).toBeGreaterThanOrEqual(0)
    expect(box.frameRight).toBeLessThanOrEqual(width)
    expect(box.stageScrollX).toBe(0)
    expect(box.pageScrollX).toBe(0)
    await expect(page.frameLocator(".managed-preview iframe").getByRole("button", { name: "顧客を登録" })).toBeVisible()
    await page.getByRole("button", { name: "Desktop" }).click()
    await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
    expect((await frameViewport(page)).width).toBe(1440)
    box = await stageGeometry(page)
    expect(box.frameWidth).toBeCloseTo(width, 0)
    expect(box.frameRight).toBeLessThanOrEqual(width + 0.5)
    expect(box.stageScrollX).toBe(0)
    expect(box.pageScrollX).toBe(0)
    await expect(page.locator(".gallery-status")).toHaveText("")
  }
})

test("Gallery full screen shows Desktop at 100% on a 1440 px window and returns focus on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/flow-design/en/gallery/reference-application/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  await page.getByRole("button", { name: "Fullscreen" }).focus()
  await page.keyboard.press("Enter")
  await expect(page.locator(".gallery-fullscreen")).toBeVisible()
  await expect(page).toHaveURL(/fullscreen=1/)
  const exit = page.getByRole("button", { name: "Exit" })
  await expect(exit).toBeFocused()
  // ResizeObserver updates the frame after full screen changes the stage and its status row.
  await expect.poll(async () => {
    const [box, viewport] = await Promise.all([stageGeometry(page), frameViewport(page)])
    return {
      frameWidth: box.frameWidth,
      viewportWidth: viewport.width,
      viewportHeightDifference: viewport.height - Math.floor(box.frameHeight),
      fillsStageHeight: box.stageHeight > 700 && Math.abs(box.frameHeight - box.stageHeight) <= 1,
      stageScrollX: box.stageScrollX,
    }
  }).toEqual({ frameWidth: 1440, viewportWidth: 1440, viewportHeightDifference: 0, fillsStageHeight: true, stageScrollX: 0 })
  await page.keyboard.press("Escape")
  await expect(page.locator(".gallery-fullscreen")).toHaveCount(0)
  await expect(page).not.toHaveURL(/fullscreen=1/)
  await expect(page.getByRole("button", { name: "Fullscreen" })).toBeFocused()
})
