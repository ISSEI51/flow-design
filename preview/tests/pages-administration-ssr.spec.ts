import { expect, test, type Page } from "@playwright/test"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import type { ViteDevServer } from "vite"
import { collectPageErrors } from "./page-errors"
import { createSsrServer } from "./ssr-server"

// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
collectPageErrors(test)

// Administration（Member Management、Role Management）の Registry の Page の SSR と Hydration の検品。
// 仕組みは pages-foundation-ssr.spec.ts と同じ。
// 1. Node.js（window、document、navigator がない環境）で preview/src/ssr/pages-administration-fixture.tsx を HTML にする
// 2. ブラウザで、その HTML を preview/ssr.html の #root に入れて Hydration し、不一致のエラーがないことを確かめる

let vite: ViteDevServer
let html = ""

test.beforeAll(async ({}, workerInfo) => {
  vite = await createSsrServer("pages-administration-ssr", workerInfo)
  const mod = (await vite.ssrLoadModule("/src/ssr/pages-administration-fixture.tsx")) as typeof import("../src/ssr/pages-administration-fixture")
  html = renderToString(createElement(mod.PagesAdministrationSsrFixture))
})

test.afterAll(async () => {
  await vite?.close()
})

async function openSsr(page: Page) {
  await page.route("**/ssr.html", async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace("<!--ssr-outlet-->", html).replace("/src/ssr/client.tsx", "/src/ssr/pages-administration-client.tsx")
    await route.fulfill({ response: res, body })
  })
  await page.goto("/ssr.html")
  await page.waitForFunction(() => window.__ssrHydrated === true)
}

test.describe("SSR (Pages administration)", { tag: "@webkit" }, () => {
  test("renders on the server without window or document, deterministically, without protected data", async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined")
    expect(typeof (globalThis as { document?: unknown }).document).toBe("undefined")
    // 画面の構造（見出し、管理する組織の名前、操作）は描画する。見出しの補足は組織の名前だけ（一覧の内容を言い換えない）
    expect(html).toMatch(/data-testid="[\w-]*members-organization"[^>]*>SSR の検品用の組織</)
    expect(html).toContain("メンバーを招待")
    expect(html).toMatch(/data-testid="[\w-]*roles-organization"[^>]*>SSR の検品用の組織</)
    expect(html).not.toContain("のメンバーと招待")
    expect(html).not.toContain("ロールごとにできる操作")
    // 一覧とロールの内容は、サーバーでは取得しない（保護された情報を含めない）
    expect(html).not.toContain("架空 花子")
    expect(html).not.toContain("guest@example.com")
    expect(html).not.toContain("閲覧者から継承")
    const mod = (await vite.ssrLoadModule("/src/ssr/pages-administration-fixture.tsx")) as typeof import("../src/ssr/pages-administration-fixture")
    expect(renderToString(createElement(mod.PagesAdministrationSsrFixture))).toBe(html)
  })

  test("hydrates without mismatches and loads the list and roles after hydration", async ({ page }) => {
    await openSsr(page)
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
    await expect(page.getByRole("heading", { level: 1, name: "メンバー" })).toBeVisible()
    await expect(page.getByTestId("ssr-members-count")).toHaveText("3件")
    await expect(page.getByTestId("ssr-members-list")).toContainText("架空 花子")
    await expect(page.getByTestId("ssr-members-list")).toContainText("編集者")
    // 選んだロールの詳細を示す（狭い画面では詳細だけを示すため、一覧ではなく詳細の見出しで確かめる）
    await expect(page.getByRole("heading", { level: 2, name: "編集者" })).toBeVisible()
    await expect(page.getByTestId("ssr-roles-matrix").locator('[data-permission="docs.view"]').first()).toContainText("閲覧者から継承")
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
  })
})
