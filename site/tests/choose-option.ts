import type { Locator } from "@playwright/test"

/** Opens a select of the site (site/src/site-select.tsx) and presses the option with this name. */
export async function chooseOption(select: Locator, name: string) {
  await select.click()
  await select.page().getByRole("option", { name, exact: true }).click()
}
