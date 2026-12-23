import { expect, test, type Page } from "@playwright/test"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import type { ViteDevServer } from "vite"
import { collectPageErrors } from "./page-errors"
import { createSsrServer } from "./ssr-server"

collectPageErrors(test)

// Authentication & Onboarding の SSR と Hydration の検品（pages-foundation-ssr.spec.ts と同じ仕組み）。
// 1. Node.js（window、document がない環境）で preview/src/ssr/pages-authentication-fixture.tsx の各 Page を HTML にする
// 2. ブラウザで、その HTML を Hydration し、不一致のエラーがないことを確かめる
// ファイルの名前は、test:ssr（"ssr"）と test:pages（"tests/pages-"）の両方に含まれるように付けている。

type Fixture = typeof import("../src/ssr/pages-authentication-fixture")
let vite: ViteDevServer
let mod: Fixture
const html = new Map<string, string>()

test.beforeAll(async ({}, workerInfo) => {
  vite = await createSsrServer("pages-authentication-ssr", workerInfo)
  mod = (await vite.ssrLoadModule("/src/ssr/pages-authentication-fixture.tsx")) as Fixture
  for (const page of mod.authSsrPages) html.set(page, renderToString(createElement(mod.PagesAuthenticationSsrFixture, { page })))
})

test.afterAll(async () => {
  await vite?.close()
})

async function openSsr(page: Page, name: string) {
  await page.route("**/ssr.html*", async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace("<!--ssr-outlet-->", html.get(name)!).replace("/src/ssr/client.tsx", "/src/ssr/pages-authentication-client.tsx")
    await route.fulfill({ response: res, body })
  })
  await page.goto(`/ssr.html?page=${name}`)
  await page.waitForFunction(() => window.__ssrHydrated === true)
}

const headings: Record<string, string> = {
  "sign-in": "ログイン",
  "sign-up": "アカウントを作成",
  "sign-up-invited": "検品の組織に参加",
  "account-recovery": "パスワードを再設定",
  "initial-setup": "組織を作成",
  // 再開した値の場面は、2 つ目の手順（地域と会計年度）から始まる
  "initial-setup-restored-empty": "地域と会計年度",
  "initial-setup-restored-empty-en": "Region and fiscal year",
}

test.describe("SSR (Authentication & Onboarding)", { tag: "@webkit" }, () => {
  test("renders every page on the server without window or document, deterministically", async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined")
    expect(typeof (globalThis as { document?: unknown }).document).toBe("undefined")
    for (const page of mod.authSsrPages) {
      const h = html.get(page)!
      expect(h).toContain(headings[page])
      expect(h).toContain("<main")
      expect(renderToString(createElement(mod.PagesAuthenticationSsrFixture, { page }))).toBe(h)
    }
    // 入力欄の autocomplete は、サーバーの描画にも含まれる（パスワードマネージャーと自動入力）
    expect(html.get("sign-in")).toMatch(/autocomplete="current-password"/i)
  })

  for (const name of Object.keys(headings)) {
    test(`hydrates ${name} without mismatches`, async ({ page }) => {
      await openSsr(page, name)
      expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
      await expect(page.getByRole("heading", { level: 1, name: headings[name] })).toBeVisible()
      await expect(page.locator("main")).toHaveCount(1)
      expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
    })
  }

  // 再開した値で選択の項目が空の場合の必須の文（Item 50 PR B の requiredMessage。PR #108 の独立レビューの N7）。
  // requiredMessage がないと、form-state の既定の文（「タイムゾーンを入力してください」、英語は "Enter the time zone."）になる
  const restoredEmpty = {
    "initial-setup-restored-empty": ["タイムゾーンを選んでください", "会計年度の開始月を選んでください"],
    "initial-setup-restored-empty-en": ["Please select a time zone", "Please select the fiscal year start month"],
  } as const
  for (const [name, texts] of Object.entries(restoredEmpty)) {
    test(`${name}: the empty time zone and fiscal year start month show their required texts`, async ({ page }) => {
      await openSsr(page, name)
      await expect(page.locator("main [data-slot=field-error]")).toHaveText([...texts])
      expect(await page.evaluate(() => window.__ssrErrors)).toEqual([])
    })
  }
})
