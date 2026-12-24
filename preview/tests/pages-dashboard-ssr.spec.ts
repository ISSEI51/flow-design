import { expect, test, type Page } from "@playwright/test"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import type { ViteDevServer } from "vite"
import { collectPageErrors } from "./page-errors"
import { createSsrServer } from "./ssr-server"

// Dashboard の Registry の Page の SSR と Hydration の検品。仕組みは pages-foundation-ssr.spec.ts と同じ。
// 1. Node.js（window、document、navigator がない環境）で preview/src/ssr/pages-dashboard-fixture.tsx を HTML にする
// 2. ブラウザで、その HTML を preview/ssr.html の #root に入れて Hydration し、不一致のエラーがないことを確かめる

collectPageErrors(test)

let vite: ViteDevServer
let html = ""

test.beforeAll(async ({}, workerInfo) => {
  vite = await createSsrServer("pages-dashboard-ssr", workerInfo)
  const mod = (await vite.ssrLoadModule("/src/ssr/pages-dashboard-fixture.tsx")) as typeof import("../src/ssr/pages-dashboard-fixture")
  html = renderToString(createElement(mod.PagesDashboardSsrFixture))
})

test.afterAll(async () => {
  await vite?.close()
})

async function openSsr(page: Page) {
  await page.route("**/ssr.html", async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace("<!--ssr-outlet-->", html).replace("/src/ssr/client.tsx", "/src/ssr/pages-dashboard-client.tsx")
    await route.fulfill({ response: res, body })
  })
  await page.goto("/ssr.html")
  await page.waitForFunction(() => window.__ssrHydrated === true)
}

test.describe("SSR (Pages dashboard)", { tag: "@webkit" }, () => {
  test("renders on the server without window or document, deterministically", async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined")
    expect(typeof (globalThis as { document?: unknown }).document).toBe("undefined")
    // 最初の読み込みの状態は、値を含まない（読み込み中）。接続を確認していない状態を、正常と示さない
    expect(html).toContain('data-testid="strategic-dashboard"')
    expect(html).toContain('data-testid="operational-dashboard"')
    expect(html).toContain("接続を確認しています")
    expect(html).not.toContain("対応が必要な事項はありません")
    // 取得済みの状態は、渡した値だけを描画する
    expect(html).toContain("2026/11/25 10:00 時点の集計")
    const mod = (await vite.ssrLoadModule("/src/ssr/pages-dashboard-fixture.tsx")) as typeof import("../src/ssr/pages-dashboard-fixture")
    expect(renderToString(createElement(mod.PagesDashboardSsrFixture))).toBe(html)
  })

  test("hydrates without mismatches", async ({ page }) => {
    await openSsr(page)
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
    await expect(page.getByTestId("ssr-strategic-ready").getByTestId("strategic-metric-mrr").locator("data")).toHaveAttribute("value", "1000")
    await expect(page.getByTestId("ssr-strategic-ready").getByTestId("strategic-bridge-gap")).toHaveCount(0)
    await expect(page.getByTestId("ssr-operational-loading").getByTestId("ops-unverified")).toBeVisible()
    // 取得済みの状態：対応が必要な事項（結果が不明の処理。機能の停止は題名の右に示す）、件数、処理の対象、システムの処理
    const ready = page.getByTestId("ssr-operational-ready")
    await expect(ready.getByTestId("ops-issue-list").locator("li")).toHaveCount(1)
    await expect(ready.getByTestId("ops-service-state")).toHaveText("機能の問題 1件")
    await expect(ready.getByTestId("ops-processed").locator("data")).toHaveAttribute("value", "3")
    await expect(ready.getByTestId("ops-show-new-applications")).toHaveText("新着 1件を表示")
    await expect(ready.locator('[data-job-id="j1"]')).toHaveAttribute("data-state", "unknown")
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
  })
})
