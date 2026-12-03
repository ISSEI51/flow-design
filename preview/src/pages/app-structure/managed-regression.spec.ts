import { expect, test, type Page } from "@playwright/test"

type MountWindow = Window & { __mountManagedPreview?: (props: { id: string; locale: "ja" | "en"; theme: "light" }) => void }

async function mountManaged(page: Page, id: string, locale: "ja" | "en" = "en") {
  await page.goto("tests/preview-harness.html")
  await expect.poll(() => page.evaluate(() => !!(window as MountWindow).__mountManagedPreview)).toBe(true)
  await page.evaluate(({ itemId, language }) => (window as MountWindow).__mountManagedPreview?.({ id: itemId, locale: language, theme: "light" }), { itemId: id, language: locale })
  const host = page.locator("#managed-preview-test")
  await host.scrollIntoViewIfNeeded()
  await expect(host.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  return host
}

test("managed App Shell keeps form permissions, routes, and parent full screen", async ({ page }) => {
  const host = await mountManaged(page, "app-shell")
  await expect(host.locator("iframe").first()).toHaveAttribute("sandbox", "allow-scripts allow-forms")
  const outer = page.frameLocator("#managed-preview-test > .managed-preview iframe")
  const shell = outer.getByTestId("shell-frame")
  const nested = shell.frameLocator("iframe")
  await expect(shell.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts allow-forms")
  await expect(nested.getByTestId("screen-customers")).toBeVisible()
  await expect(outer.getByRole("link", { name: /Open full screen/ })).toHaveCount(0)

  await host.getByRole("button", { name: "Full screen" }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.classList.contains("managed-preview"))).toBe(true)
  await host.getByRole("button", { name: "Exit full screen" }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull()

  await outer.getByRole("radio", { name: "Minimal Shell" }).check()
  await expect(shell.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts allow-forms")
  await expect(nested.getByTestId("screen-login")).toBeVisible()
  await expect(nested.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute("content", /form-action 'none'/)
  await nested.getByRole("button", { name: "Sign in" }).click()
  await expect(nested.getByTestId("screen-dashboard")).toBeVisible()

  await outer.getByRole("radio", { name: "Bottom Navigation" }).check()
  await expect(shell.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts")
  await expect(nested.getByTestId("bottom-nav")).toBeVisible()
  await nested.getByTestId("bottom-nav").getByRole("link", { name: "My account" }).click()
  await expect(nested.getByRole("heading", { level: 1, name: "My account" })).toBeVisible()
  await expect.poll(() => nested.locator("body").evaluate(() => window.location.hash)).toBe("#/shell-examples?type=bottom&page=account")
})

test("managed Japanese App Shell keeps customer and login form routes", async ({ page }) => {
  const host = await mountManaged(page, "app-shell", "ja")
  await expect(host.locator("iframe").first()).toHaveAttribute("sandbox", "allow-scripts allow-forms")
  const outer = page.frameLocator("#managed-preview-test > .managed-preview iframe")
  const shell = outer.getByTestId("shell-frame")
  const nested = shell.frameLocator("iframe")
  await expect(shell.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts allow-forms")
  await expect(nested.getByTestId("screen-customers")).toBeVisible()
  await expect(nested.getByRole("heading", { level: 1, name: "顧客" })).toBeVisible()

  await nested.getByTestId("screen-customers").getByRole("link", { name: "顧客を登録" }).click()
  await expect(nested.getByTestId("screen-customer-new")).toBeVisible()
  await nested.getByRole("button", { name: "登録する" }).click()
  await expect(nested.getByText("会社名を入力してください")).toBeVisible()
  await nested.locator('input[name="company"]').fill("検証用顧客株式会社")
  await nested.getByRole("button", { name: "登録する" }).click()
  await expect(nested.getByTestId("screen-customers")).toBeVisible()
  await nested.getByTestId("customers-table").getByRole("link").first().click()
  await expect(nested.getByTestId("screen-customer")).toBeVisible()

  await outer.getByRole("radio", { name: "Minimal Shell" }).check()
  await expect(nested.getByTestId("screen-login")).toBeVisible()
  await nested.getByRole("button", { name: "ログイン" }).click()
  await expect(nested.getByTestId("screen-dashboard")).toBeVisible()
  await expect(nested.getByRole("heading", { level: 1, name: "ホーム" })).toBeVisible()
})

test("managed Page Layout keeps its nested route and 390px width", async ({ page }) => {
  const host = await mountManaged(page, "page-layout")
  await expect(host.locator("iframe").first()).toHaveAttribute("sandbox", "allow-scripts")
  const outer = page.frameLocator("#managed-preview-test > .managed-preview iframe")
  const layout = outer.getByTestId("layout-frame")
  const nested = layout.frameLocator("iframe")
  await expect(layout.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts")
  await expect(nested.getByRole("heading", { level: 1, name: "Standard" })).toBeVisible()
  await nested.getByRole("navigation", { name: "Width and alignment" }).getByRole("link", { name: "Focused" }).click()
  await nested.getByRole("navigation", { name: "Width and alignment" }).getByRole("link", { name: "Center" }).click()
  await expect(nested.getByRole("heading", { level: 1, name: "Focused" })).toBeVisible()
  await expect.poll(() => nested.locator("body").evaluate(() => window.location.hash)).toBe("#/shell-examples?type=layout&width=focused&align=center")
  await layout.getByRole("radio", { name: "Mobile (390px)" }).check()
  expect((await layout.locator("iframe").boundingBox())?.width).toBeLessThanOrEqual(390)
})

test("standalone Preview keeps its hash route and full-screen link", async ({ page }) => {
  await page.goto("http://127.0.0.1:5174/#/app-shell")
  const shell = page.getByTestId("shell-frame")
  await expect(shell.locator("iframe")).toHaveAttribute("src", "#/structure-app?page=customers")
  expect(await shell.locator("iframe").getAttribute("sandbox")).toBeNull()
  await expect(shell.getByRole("link", { name: /全画面で開く/ })).toBeVisible()
  await page.getByRole("radio", { name: "Bottom Navigation" }).check()
  const nested = shell.frameLocator("iframe")
  await expect(shell.locator("iframe")).toHaveAttribute("src", "#/shell-examples?type=bottom")
  expect(await shell.locator("iframe").getAttribute("sandbox")).toBeNull()
  await nested.getByTestId("bottom-nav").getByRole("link", { name: "マイページ" }).click()
  await expect(nested.getByRole("heading", { level: 1, name: "マイページ" })).toBeVisible()
  await expect.poll(() => nested.locator("body").evaluate(() => window.location.hash)).toBe("#/shell-examples?type=bottom&page=account")
})
