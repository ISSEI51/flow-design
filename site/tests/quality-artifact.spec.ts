import { expect, test } from "@playwright/test"

test("built artifact serves JSON and the static not-found page", async ({ request }) => {
  const search = await request.get("/flow-design/search-index.json")
  expect(search.ok()).toBeTruthy()
  expect(search.headers()["content-type"]).toMatch(/^application\/json\b/)
  const data = await search.json()
  expect(Array.isArray(data)).toBeTruthy()
  expect(data.length).toBeGreaterThan(0)

  const notFound = await request.get("/flow-design/404.html")
  expect(notFound.ok()).toBeTruthy()
  const html = await notFound.text()
  expect(html).toContain("Page not found")
  expect(html).toContain('name="robots" content="noindex"')
  expect(html).toContain('href="/flow-design/en/"')
})
