import { expect, test, type Page } from "@playwright/test"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import type { ViteDevServer } from "vite"
import { collectPageErrors } from "./page-errors"
import { createSsrServer } from "./ssr-server"

collectPageErrors(test)

// Settings の Pages の SSR と Hydration の検品。仕組みは pages-foundation-ssr.spec.ts と同じ。
// 1. Node.js（window、document、navigator がない環境）で preview/src/ssr/pages-settings-fixture.tsx を HTML にする
// 2. ブラウザで、その HTML を preview/ssr.html の #root に入れて Hydration し、不一致のエラーがないことを確かめる

let vite: ViteDevServer
let html = ""

test.beforeAll(async ({}, workerInfo) => {
  vite = await createSsrServer("pages-settings-ssr", workerInfo)
  const mod = (await vite.ssrLoadModule("/src/ssr/pages-settings-fixture.tsx")) as typeof import("../src/ssr/pages-settings-fixture")
  html = renderToString(createElement(mod.PagesSettingsSsrFixture))
})

test.afterAll(async () => {
  await vite?.close()
})

async function openSsr(page: Page) {
  await page.route("**/ssr.html", async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace("<!--ssr-outlet-->", html).replace("/src/ssr/client.tsx", "/src/ssr/pages-settings-client.tsx")
    await route.fulfill({ response: res, body })
  })
  await page.goto("/ssr.html")
  await page.waitForFunction(() => window.__ssrHydrated === true)
}

test.describe("SSR (Settings pages)", { tag: "@webkit" }, () => {
  test("renders on the server without window or document, deterministically", async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined")
    expect(html).toContain('data-testid="profile-settings"')
    expect(html).toContain('data-testid="organization-settings"')
    expect(html).toContain('data-testid="notification-settings"')
    // 読み込み中の表示と、取得した値
    expect(html).toContain('data-testid="settings-loading"')
    expect(html).toContain("検品 太郎")
    // 閲覧だけの組織の設定：値を文字で示し、ポリシーを示さない
    expect(html).toContain('data-testid="basics-readonly"')
    expect(html).not.toContain("厳しいポリシー")
    // 通知を控える時間の日付の境界。タイムゾーンは節の説明で 1 回だけ示し、控える時間の文で繰り返さない
    expect(html).toContain("時刻の判定には、組織のタイムゾーンを使います：日本（東京）")
    expect(html).toContain("22:00〜翌日の 07:00 は、通知を控えます。")
    expect(html).not.toContain("日本（東京） の 22:00")
    const mod = (await vite.ssrLoadModule("/src/ssr/pages-settings-fixture.tsx")) as typeof import("../src/ssr/pages-settings-fixture")
    expect(renderToString(createElement(mod.PagesSettingsSsrFixture))).toBe(html)
  })

  test("hydrates without mismatches", async ({ page }) => {
    await openSsr(page)
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
    await expect(page.getByTestId("ssr-settings-profile").getByTestId("profile-name")).toHaveValue("検品 太郎")
    await expect(page.getByTestId("ssr-settings-notifications").getByTestId("notification-matrix-switch-business.push")).toBeChecked()
    expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
  })
})
