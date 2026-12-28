import { test, type Page } from "@playwright/test"
// Proof only (never merged): the reference application starts again and again beside a large live heap.
test.describe.configure({ mode: "parallel" })
test("app starts", { tag: "@webkit" }, async ({ browser }) => {
  const total = process.env.JSC_logGC ? 25_000 : 150_000
  test.setTimeout(total + 90_000)
  const routes = ["analytics.overview", "analytics.comparison", "data.list", "operations.dashboard", "analytics.drill-down&metric=churned-customers&from=2026-07-01&to=2026-09-30"]
  const end = Date.now() + total
  const n = { starts: 0, ready: 0, changes: 0, crashes: 0, errors: 0 }
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await context.addInitScript(() => {
    // live objects of several kinds: each full collection marks them while the application runs
    const live: unknown[] = []
    for (let i = 0; i < 150_000; i++) live.push({ i, next: live[i - 1], f: i % 4 ? i : () => i, m: i % 16 ? null : new Map([[i, {}]]), a: [i, {}] })
    ;(window as unknown as { live: unknown }).live = live
  })
  const open = async () => { const page = await context.newPage(); page.on("crash", () => { n.crashes++; console.log(`APP CRASH ${new Date().toISOString()}`) }); page.setDefaultTimeout(15_000); return page }
  let page: Page = await open()
  while (Date.now() < end) {
    n.starts++
    try {
      await page.goto(`/#/reference-app?route=${routes[n.starts % routes.length]}`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato" as never))
      await page.locator("main h1").first().waitFor()
      n.ready++
      for (let i = 1; i < 4; i++) {
        await page.evaluate(([route, value]) => {
          window.__fdReference!.control.setTarget("ws_hq" as never, "revenue", "2026-09", value as number)
          location.hash = `#/reference-app?route=${route}`
        }, [routes[(n.starts + i) % routes.length], n.starts * 10 + i] as const)
        await page.waitForTimeout(700)
        n.changes++
      }
      await page.goto("about:blank")
    } catch { n.errors++; await page.close().catch(() => {}); page = await open() }
  }
  console.log(`APP ${JSON.stringify(n)}`)
  await context.close()
})
