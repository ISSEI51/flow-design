import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"

const dist = fileURLToPath(new URL("../dist/", import.meta.url))

test("documented development server serves the same preview artifacts with correct MIME", async ({ request }) => {
  const frame = await request.get("preview-frame/")
  expect(frame.status()).toBe(200)
  expect(frame.headers()["content-type"]).toMatch(/^text\/html/)
  expect(await frame.text()).toBe(await readFile(`${dist}/preview-frame/index.html`, "utf8"))
  const contract = await request.get("preview-contract.js")
  expect(contract.status()).toBe(200)
  expect(contract.headers()["content-type"]).toMatch(/^text\/javascript/)
  expect(await contract.text()).toBe(await readFile(`${dist}/preview-contract.js`, "utf8"))
  const bundle = await request.get("preview-frame-app.js")
  expect(bundle.status()).toBe(200)
  expect(bundle.headers()["content-type"]).toMatch(/^text\/javascript/)
  expect(await bundle.text()).toBe(await readFile(`${dist}/preview-frame-app.js`, "utf8"))
  const css = await request.get("preview-frame-app.css")
  expect(css.status()).toBe(200)
  expect(css.headers()["content-type"]).toMatch(/^text\/css/)
  expect(await css.text()).toBe(await readFile(`${dist}/preview-frame-app.css`, "utf8"))
})

test("direct Registry preview keeps its theme scoped and updates the code example", async ({ page }) => {
  await page.goto("en/")
  await page.addScriptTag({ type: "module", url: "/flow-design/tests/preview-harness.tsx" })
  await page.evaluate(() => window.__mountComponentPreview?.({ id: "button", locale: "en", theme: "dark", tokens: { "--primary": "#123456" } }))
  const preview = page.locator("#component-preview-test")
  await expect(preview.locator('[data-slot="button"]')).toBeVisible()
  const host = preview.locator(".component-preview-shadow")
  await expect(host).toHaveClass(/dark/)
  expect(await host.evaluate((element) => getComputedStyle(element).getPropertyValue("--primary").trim())).toBe("#123456")
  expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(false)
  await preview.getByLabel("Variant").selectOption("secondary")
  await preview.getByRole("tab", { name: "Code" }).click()
  await expect(preview.locator("pre")).toContainText('variant="secondary"')
  await preview.getByRole("tab", { name: "Preview" }).click()
  await preview.getByRole("button", { name: "Reset" }).click()
  await preview.getByRole("tab", { name: "Code" }).click()
  await expect(preview.locator("pre")).not.toContainText('variant="secondary"')
})
