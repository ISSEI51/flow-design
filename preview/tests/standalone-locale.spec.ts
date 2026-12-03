import { expect, test } from "@playwright/test"

test("standalone preview uses the requested document language for pages and portals", async ({ page }) => {
  await page.goto("/?locale=en#/button")
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
  await expect(page.locator('[data-slot="toaster"]')).toHaveAttribute("aria-label", "Notifications")
  await page.goto("/?locale=ja#/button")
  await expect(page.locator("html")).toHaveAttribute("lang", "ja")
  await expect(page.locator('[data-slot="toaster"]')).toHaveAttribute("aria-label", "通知")
  await page.goto("/?locale=unexpected#/button")
  await expect(page.locator("html")).toHaveAttribute("lang", "ja")
})
