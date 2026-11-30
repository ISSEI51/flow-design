import { expect, test, type Page } from "@playwright/test"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import type { ViteDevServer } from "vite"

import { collectPageErrors } from "./page-errors"
import { createSsrServer } from "./ssr-server"

collectPageErrors(test)

// Data Management の Registry の Page（Data List、Record Detail、Record Create、Record Edit）の SSR と Hydration の検品。
// pages-foundation-ssr.spec.ts と同じ仕組み。Node.js で固定の props の画面を HTML にし、ブラウザで Hydration して不一致がないことを確かめる。

let vite: ViteDevServer
let html = ""
const fixture = "/src/ssr/pages-data-management-fixture.tsx"

test.beforeAll(async ({}, workerInfo) => {
  vite = await createSsrServer("pages-data-management-ssr", workerInfo)
  const mod = (await vite.ssrLoadModule(fixture)) as typeof import("../src/ssr/pages-data-management-fixture")
  html = renderToString(createElement(mod.PagesDataManagementSsrFixture))
})

test.afterAll(async () => {
  await vite?.close()
})

async function openSsr(page: Page) {
  await page.route("**/ssr.html", async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace("<!--ssr-outlet-->", html).replace("/src/ssr/client.tsx", "/src/ssr/pages-data-management-client.tsx")
    await route.fulfill({ response: res, body })
  })
  await page.goto("/ssr.html")
  await page.waitForFunction(() => window.__ssrHydrated === true)
}

test.describe("SSR (Pages: Data Management)", { tag: "@webkit" }, () => {
  test("renders on the server without window or document, deterministically, without fetched data", async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined")
    expect(html).toContain('data-testid="data-list"')
    expect(html).toContain('data-testid="record-detail"')
    expect(html).toContain('data-testid="record-create"')
    expect(html).toContain('data-testid="record-edit"')
    // 取得は効果の中で行う。サーバーの HTML に、顧客の情報を含めない
    expect(html).not.toContain("検品用の顧客")
    const mod = (await vite.ssrLoadModule(fixture)) as typeof import("../src/ssr/pages-data-management-fixture")
    expect(renderToString(createElement(mod.PagesDataManagementSsrFixture))).toBe(html)
  })

  test("hydrates without mismatches and then fetches through the callbacks", async ({ page }) => {
    await openSsr(page)
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
    await expect(page.getByTestId("ssr-data-list").getByRole("button", { name: "検品用の顧客", exact: true })).toBeVisible()
    await expect(page.getByTestId("ssr-record-detail").getByTestId("record-detail-title")).toHaveText("検品用の顧客")
    await expect(page.getByTestId("ssr-record-edit").locator("#record-edit-name")).toHaveValue("検品用の顧客")
    // 空の組織：登録を促す（検索結果 0 件の「条件をリセット」とは別）。エクスポートは止める
    const empty = page.getByTestId("ssr-data-list-empty")
    await expect(empty.getByText("顧客はまだ登録されていません")).toBeVisible()
    await expect(empty.getByRole("button", { name: "条件をリセット" })).toHaveCount(0)
    await expect(empty.getByTestId("data-list-export")).toHaveAttribute("aria-disabled", "true")
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
  })
})
