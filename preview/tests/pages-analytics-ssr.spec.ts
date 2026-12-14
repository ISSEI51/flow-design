import { expect, test, type Page } from "@playwright/test"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import type { ViteDevServer } from "vite"
import { collectPageErrors } from "./page-errors"
import { createSsrServer } from "./ssr-server"

// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
collectPageErrors(test)

// Analytics の Pages の SSR と Hydration の検品。仕組みは pages-foundation-ssr.spec.ts と同じ。
// ファイルの名前は、test:ssr（"ssr"）と test:pages（"tests/pages-"）の両方に含まれるように付けている。

let vite: ViteDevServer
let html = ""

test.beforeAll(async ({}, workerInfo) => {
  vite = await createSsrServer("pages-analytics-ssr", workerInfo)
  const mod = (await vite.ssrLoadModule("/src/ssr/pages-analytics-fixture.tsx")) as typeof import("../src/ssr/pages-analytics-fixture")
  html = renderToString(createElement(mod.PagesAnalyticsSsrFixture))
})

test.afterAll(async () => {
  await vite?.close()
})

async function openSsr(page: Page) {
  await page.route("**/ssr.html", async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace("<!--ssr-outlet-->", html).replace("/src/ssr/client.tsx", "/src/ssr/pages-analytics-client.tsx")
    await route.fulfill({ response: res, body })
  })
  await page.goto("/ssr.html")
  await page.waitForFunction(() => window.__ssrHydrated === true)
}

test.describe("SSR (Pages analytics)", { tag: "@webkit" }, () => {
  test("renders the three Registry pages on the server deterministically; the preview frame renders no protected data", async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined")
    expect(html).toContain("解約の分析")
    expect(html).toContain("期間の比較")
    expect(html).toContain("解約した企業の明細")
    // 集計の時刻は、組織のタイムゾーンで示す（実行した環境のタイムゾーンに依存しない）。今日を含む期間の明細（Drill-down Detail）だけに示す
    expect(html).toContain("2026/11/25 10:00 時点の集計")
    expect(html.match(/時点の集計/g)).toHaveLength(1)
    // 閲覧できない明細の件数を示す
    expect(html).toContain("ほかに、閲覧の権限がない 2件があります")
    // 個別のプレビューの枠は、セッションを確かめるまで、保護された情報を描画しない
    expect(html).toContain('data-testid="reference-session-loading"')
    // 主要な指標の領域は、Registry の固定の画面の 1 つだけ（枠の中の画面は、セッションを確かめるまで描画しない）
    expect(html.match(/data-testid="overview-summary"/g)).toHaveLength(1)
    // 欠損（比較期間の値がない）を「データなし」と示す
    expect(html).toContain("データなし")
    const mod = (await vite.ssrLoadModule("/src/ssr/pages-analytics-fixture.tsx")) as typeof import("../src/ssr/pages-analytics-fixture")
    expect(renderToString(createElement(mod.PagesAnalyticsSsrFixture))).toBe(html)
  })

  test("the drill-down states a sum metric's value even when it equals the row count; a count metric does not repeat the count", async () => {
    const mod = (await vite.ssrLoadModule("/src/ssr/pages-analytics-fixture.tsx")) as typeof import("../src/ssr/pages-analytics-fixture")
    const render = (metric: "count" | "sales") => renderToString(createElement(mod.DrillPopulationFixture, { metric }))
    // 件数の指標（解約した企業 30社）で、明細も 30件：件数と同じ値を文で繰り返さない
    const count = render("count")
    expect(count).toContain('data-testid="drill-count"')
    expect(count).not.toContain('data-testid="drill-explanation"')
    // 金額の指標（売上 30円）で、明細が 30件：件数から値は分からないため、値を示す
    const sales = render("sales")
    expect(sales).toContain('data-testid="drill-explanation"')
    expect(sales).toMatch(/売上は 30\s?円です。/)
  })

  test("hydrates without mismatches; the preview frame connects after hydration", async ({ page }) => {
    await openSsr(page)
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
    await expect(page.getByTestId("ssr-analytics-pages").getByRole("heading", { level: 1, name: "解約の分析" })).toBeVisible()
    await expect(page.getByTestId("analysis-overview").nth(1).getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
  })
})
