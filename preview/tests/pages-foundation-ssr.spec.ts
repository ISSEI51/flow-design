import { expect, test, type Page } from "@playwright/test"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import type { ViteDevServer } from "vite"
import { collectPageErrors } from "./page-errors"
import { createSsrServer } from "./ssr-server"

// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
collectPageErrors(test)

// Pages の共通の基盤の SSR と Hydration の検品。仕組みは ssr-system-account.spec.ts と同じ。
// 1. Node.js（window、document、navigator がない環境）で preview/src/ssr/pages-foundation-fixture.tsx を HTML にする
// 2. ブラウザで、その HTML を preview/ssr.html の #root に入れて Hydration し、不一致のエラーがないことを確かめる
// ファイルの名前は、test:ssr（"ssr"）と test:pages（"tests/pages-"）の両方に含まれるように付けている。
// 各グループの Pages の SSR の検品は、このファイルを写して追加する（pages-<group>-ssr.spec.ts）。

let vite: ViteDevServer
let html = ""

test.beforeAll(async ({}, workerInfo) => {
  vite = await createSsrServer("pages-foundation-ssr", workerInfo)
  const mod = (await vite.ssrLoadModule("/src/ssr/pages-foundation-fixture.tsx")) as typeof import("../src/ssr/pages-foundation-fixture")
  html = renderToString(createElement(mod.PagesFoundationSsrFixture))
})

test.afterAll(async () => {
  await vite?.close()
})

async function openSsr(page: Page) {
  await page.route("**/ssr.html", async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace("<!--ssr-outlet-->", html).replace("/src/ssr/client.tsx", "/src/ssr/pages-foundation-client.tsx")
    await route.fulfill({ response: res, body })
  })
  await page.goto("/ssr.html")
  await page.waitForFunction(() => window.__ssrHydrated === true)
}

test.describe("SSR (Pages foundation)", { tag: "@webkit" }, () => {
  test("renders on the server without window or document, deterministically, without protected data", async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined")
    expect(typeof (globalThis as { document?: unknown }).document).toBe("undefined")
    // サーバーでは、セッションを確かめていない。保護された情報（組織の名前、集計の値）を描画しない
    expect(html).toContain('data-testid="reference-session-loading"')
    expect(html).toContain('data-testid="reference-verify"')
    expect(html).not.toContain("時点")
    expect(html).not.toContain("円")
    expect(html).not.toContain('data-testid="foundation-mrr"')
    // 模擬の時計の時刻は、サーバーとブラウザで同じ（実行した日時に依存しない）
    expect(html).toContain("2026/11/25 10:00:00")
    const mod = (await vite.ssrLoadModule("/src/ssr/pages-foundation-fixture.tsx")) as typeof import("../src/ssr/pages-foundation-fixture")
    expect(renderToString(createElement(mod.PagesFoundationSsrFixture))).toBe(html)
  })

  test("hydrates without mismatches; the preview frame connects to the mock backend after hydration", async ({ page }) => {
    await openSsr(page)
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
    await expect(page.getByRole("heading", { level: 1, name: "Pages の共通の基盤" })).toBeVisible()
    await expect(page.getByTestId("foundation-context")).toHaveText("本社営業部、2026/11/25時点")
    // 既定の種の、本社営業部の MRR（資料の表の値）
    await expect(page.getByTestId("foundation-mrr")).toHaveText("97,430,000円")
    await expect(page.getByTestId("foundation-routes").locator("tbody tr")).toHaveCount(20)
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
  })
})
