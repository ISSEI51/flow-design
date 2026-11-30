import { expect, test, type Page } from "@playwright/test"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import type { ViteDevServer } from "vite"
import { collectPageErrors } from "./page-errors"
import { createSsrServer } from "./ssr-server"

// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
collectPageErrors(test)

// Workflows の Pages（Multi-step Registration、Import）の SSR と Hydration の検品。仕組みは pages-foundation-ssr.spec.ts と同じ。
// ファイルの名前は、test:ssr（"ssr"）と test:pages（"tests/pages-"）の両方に含まれるように付けている。

let vite: ViteDevServer
let html = ""

test.beforeAll(async ({}, workerInfo) => {
  vite = await createSsrServer("pages-workflows-ssr", workerInfo)
  const mod = (await vite.ssrLoadModule("/src/ssr/pages-workflows-fixture.tsx")) as typeof import("../src/ssr/pages-workflows-fixture")
  html = renderToString(createElement(mod.PagesWorkflowsSsrFixture))
})

test.afterAll(async () => {
  await vite?.close()
})

async function openSsr(page: Page) {
  await page.route("**/ssr.html", async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace("<!--ssr-outlet-->", html).replace("/src/ssr/client.tsx", "/src/ssr/pages-workflows-client.tsx")
    await route.fulfill({ response: res, body })
  })
  await page.goto("/ssr.html")
  await page.waitForFunction(() => window.__ssrHydrated === true)
}

test.describe("SSR (Pages workflows)", { tag: "@webkit" }, () => {
  test("renders on the server without window or document, deterministically", async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined")
    expect(typeof (globalThis as { document?: unknown }).document).toBe("undefined")
    expect(html).toContain("契約の登録")
    expect(html).toContain("顧客の取り込み")
    // 顧客の詳細から開いた状態：契約の内容の手順から始める
    expect(html).toContain('data-step="terms"')
    expect(html).toContain('data-step="file"')
    const mod = (await vite.ssrLoadModule("/src/ssr/pages-workflows-fixture.tsx")) as typeof import("../src/ssr/pages-workflows-fixture")
    expect(renderToString(createElement(mod.PagesWorkflowsSsrFixture))).toBe(html)
  })

  test("hydrates without mismatches; the steps work after hydration and the final submit runs once", async ({ page }) => {
    await openSsr(page)
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
    await expect(page.getByRole("heading", { level: 1, name: "契約の登録" })).toBeVisible()
    await page.getByTestId("registration-planId-pro").click()
    await page.getByTestId("registration-termId-annual").click()
    await expect(page.getByTestId("registration-fee")).toContainText("30,000円")
    await page.getByTestId("registration-next").click()
    await expect(page.getByTestId("registration-review")).toContainText("株式会社サンプル")
    await page.getByTestId("registration-submit").click()
    await page.getByTestId("registration-submit").click({ force: true })
    await expect(page.getByTestId("registration-registered")).toHaveText("契約を登録しました")
    expect(await page.evaluate(() => window.__workflowsSsr?.submitted)).toBe(1)
    await expect(page.getByRole("heading", { level: 1, name: "顧客の取り込み" })).toBeVisible()
    await expect(page.getByTestId("import-next")).toHaveAttribute("aria-disabled", "true")
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
  })
})
