import { expect, test } from "@playwright/test"
// Proof only (never merged): many short-lived objects of different kinds while React renders the reference application.
test("gc stress", { tag: "@webkit" }, async ({ page }) => {
  test.setTimeout(400_000)
  await page.goto("/#/button")
  await page.locator("h1").first().waitFor()
  await page.evaluate(() => {
    const w = window as unknown as { keep: unknown[]; rounds: number }
    w.keep = []; w.rounds = 0
    const round = () => {
      const end = performance.now() + 8
      while (performance.now() < end) {
        const list: unknown[] = []
        for (let i = 0; i < 60; i++) {
          const o: Record<string, unknown> = { ["k" + (i % 17)]: i }
          o["x" + (w.rounds % 97)] = o
          const el = document.createElement("i")
          el.addEventListener("x", () => o)
          el.append(document.createTextNode("t"), document.createComment("c"))
          list.push(o, el, new Map([[o, el]]), new WeakMap([[o, el]]), new Set([o]), () => list, (function* () { yield o })(),
            new WeakRef(o), Promise.resolve(o).then((v) => v), new Error("e"), new Uint8Array(24), /a(b)c/.exec("abc"), new (class A { p = o })())
        }
        w.keep[w.rounds % 40] = list
      }
      w.rounds++
      setTimeout(round, 1)
    }
    round()
  })
  const pages = ["button", "notifications", "data-states", "metric-overview", "pages-data-list", "create-edit"]
  const end = Date.now() + 240_000
  let n = 0
  while (Date.now() < end) {
    await page.evaluate((h) => { location.hash = `#/${h}` }, pages[n++ % pages.length])
    await page.waitForTimeout(400)
    expect(await page.evaluate(() => (window as unknown as { rounds: number }).rounds)).toBeGreaterThan(0)
  }
  console.log(`STRESS changes ${n} rounds ${await page.evaluate(() => (window as unknown as { rounds: number }).rounds)}`)
})
