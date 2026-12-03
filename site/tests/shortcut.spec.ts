import { expect, test } from "@playwright/test"

for (const platform of [{ name: "macOS", value: "MacIntel", label: "⌘K", key: "Meta+k" }, { name: "Windows/Linux", value: "Win32", label: "Ctrl+K", key: "Control+k" }]) {
  test(`${platform.name} shortcut label matches the key handler`, async ({ page }) => {
    await page.addInitScript((value) => {
      Object.defineProperty(navigator, "platform", { configurable: true, value })
      Object.defineProperty(navigator, "userAgentData", { configurable: true, value: { platform: value } })
    }, platform.value)
    await page.goto("en/")
    await expect(page.locator(".search-trigger kbd")).toHaveText(platform.label)
    await page.keyboard.press(platform.key)
    await expect(page.getByRole("combobox", { name: "Search documentation" })).toBeFocused()
  })
}
