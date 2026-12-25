import type { Locator } from "@playwright/test"

/**
 * Opens a select of the site (site/src/site-select.tsx) and presses the option with this name.
 * The press goes to the position of the option: locator.click() can scroll the page below the open list, which a press of a reader does not.
 */
export async function chooseOption(select: Locator, name: string) {
  const page = select.page()
  await select.click()
  const option = page.getByRole("option", { name, exact: true })
  await option.waitFor()
  const { x, y } = await option.evaluate(async (element) => {
    const middle = () => { const box = element.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 } }
    // The list opens with an animation. It is still when two frames show the option at the same position.
    for (let last = middle(), still = 0; still < 3;) {
      await new Promise((done) => requestAnimationFrame(done))
      const now = middle()
      still = now.x === last.x && now.y === last.y ? still + 1 : 0
      last = now
    }
    return middle()
  })
  await page.mouse.click(x, y)
  await option.waitFor({ state: "detached" })
}
