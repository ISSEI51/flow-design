import { expect, test } from "@playwright/test"

test("Gallery filters 20 existing Pages and keeps the feature visible", async ({ page }) => {
  await page.goto("/flow-design/en/gallery/")
  await expect(page.getByRole("heading", { name: "Explore working screens." })).toBeVisible()
  await expect(page.getByRole("link", { name: /Explore the application/ })).toHaveAttribute("href", "/flow-design/en/gallery/flow-business/")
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
  await page.getByRole("button", { name: "全画面" }).click()
  await expect(page.locator(".gallery-fullscreen")).toBeVisible()
  await expect(page).toHaveURL(/fullscreen=1/)
  await page.getByRole("button", { name: "閉じる" }).click()
  await expect(page).not.toHaveURL(/fullscreen=1/)
  await expect(page.getByRole("link", { name: /Docsで導入方法を見る/ })).toHaveAttribute("href", "/flow-design/ja/docs/")
})

test("Gallery language selector remains on the same Page", async ({ page }) => {
  await page.goto("/flow-design/ja/gallery/data-list/")
  await page.getByRole("combobox", { name: "言語" }).selectOption("en")
  await expect(page).toHaveURL("/flow-design/en/gallery/data-list/")
  await expect(page.getByRole("heading", { name: "Data List" })).toBeVisible()
})

test("Flow Business keeps its session and route after signing in inside the managed frame", async ({ page }) => {
  await page.goto("/flow-design/ja/gallery/flow-business/")
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frameLocator(".managed-preview iframe")
  await frame.getByTestId("sign-in-email").fill("hanako.sato@example.com")
  await frame.getByTestId("sign-in-password").fill("flow-demo-2026")
  await frame.getByTestId("sign-in-submit").click()
  await expect(frame.getByTestId("app-shell")).toBeVisible()
  await expect(frame.getByRole("heading", { name: "事業の状況" })).toBeVisible()
})
