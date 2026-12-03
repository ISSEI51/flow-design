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
})
