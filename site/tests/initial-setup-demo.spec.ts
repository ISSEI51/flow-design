import { expect, test } from "@playwright/test"

for (const view of [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 390, height: 844 }]) for (const locale of ["ja", "en"] as const) {
  test(`${locale} ${view.name}: Initial Setup opens the setup itself, also after Reset and after signing out`, { tag: "@webkit" }, async ({ page }) => {
    await page.setViewportSize(view)
    // Records every screen of the frame, so that a sign-in screen shown for a moment fails too.
    await page.addInitScript(() => {
      if (window.parent === window) return
      const target = window as unknown as { signInShown: boolean }
      target.signInShown = false
      new MutationObserver(() => { if (document.querySelector('[data-testid^="sign-in"]')) target.signInShown = true }).observe(document, { childList: true, subtree: true })
    })
    for (const path of ["gallery", "docs/pages"]) {
      await page.goto(`${locale}/${path}/initial-setup/`)
      await page.locator(".managed-preview").scrollIntoViewIfNeeded()
      await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
      const preview = page.frameLocator(".managed-preview iframe")
      const name = preview.getByTestId("initial-setup-name")
      await expect(name).toBeVisible()
      await name.fill("Example")
      await page.getByRole("button", { name: locale === "ja" ? "初期化" : "Reset", exact: true }).first().click()
      await expect(name).toHaveValue("")
      await expect(name).toBeVisible()
      const frame = page.frames().find((candidate) => candidate.url().includes("/flow-design/preview-frame/"))!
      expect(await frame.evaluate(() => (window as unknown as { signInShown: boolean }).signInShown)).toBe(false)
      // Signing out opens the sign-in. Reset opens the setup again, not the sign-in of a signed-in account.
      await preview.getByRole("button", { name: locale === "ja" ? "ログアウト" : /^(Log|Sign) out$/ }).click()
      await expect(preview.getByTestId("sign-in-email")).toBeVisible()
      await page.getByRole("button", { name: locale === "ja" ? "初期化" : "Reset", exact: true }).first().click()
      await expect(name).toBeVisible()
    }
  })
}
