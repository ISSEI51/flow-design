import { expect, test, type Locator, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"

// 診断専用（task_ea4c4f561c05）。main に入れない。system-account-onboarding.spec.ts:388 の修正の前（before、b9f2682 の :389〜:396）と
// 後（after、5b309ff：:391 と :394 の後に data-done="true" を待つ）の手順を、取り込みの後の Checklist の取り直し（results）の
// 応答の時間だけを変えて実行する。クリックは Playwright の locator.click() のまま（点の計算と命中の確認は Playwright が行う）。
// 招待の入力欄の待ちを 5 s で打ち切り、画面が移らなかった回を失敗として数える（test の期限の 30 s を待たない）。
collectPageErrors(test)

type Server = NonNullable<Window["__fdSaOnboardingServer"]>
const server = <T,>(page: Page, fn: (s: Server) => T) =>
  page.evaluate((src) => new Function("s", `return (${src})(s)`)(window.__fdSaOnboardingServer), fn.toString()) as Promise<T>
const checklistDemo = (page: Page) => page.getByTestId("onb-checklist-demo")
const checklistIn = (root: Locator) => root.getByTestId("onb-checklist")
const item = (root: Locator, id: string) => checklistIn(root).locator(`[data-task-id="${id}"]`)

async function open(page: Page) {
  await page.goto("/#/onboarding")
  await expect(page.getByRole("heading", { level: 1, name: "Onboarding" })).toBeVisible()
  await server(page, (s) => {
    for (const k of Object.keys(s.latency) as (keyof typeof s.latency)[]) s.latency[k] = 40
  })
  await expect(checklistIn(checklistDemo(page))).toBeVisible()
}
async function registerCustomer(root: Locator, name: string) {
  await root.getByTestId("onb-create").click()
  const sheet = root.page().getByTestId("onb-create-sheet")
  await sheet.getByTestId("onb-create-name").fill(name)
  await sheet.getByRole("button", { name: /^(登録する|サンプルに追加)$/ }).click()
  await expect(sheet).toBeHidden()
}

const LATENCIES = (process.env.DIAG_RESULTS_LATENCIES ?? "").split(",").filter(Boolean).map(Number)

test.describe("diag onboarding:388 sweep (results latency after the import)", () => {
  for (const latency of LATENCIES) {
    for (const variant of ["before", "after"] as const) {
      test(`sweep ${variant} latency ${latency} ms`, async ({ page }, info) => {
        await open(page)
        const demo = checklistDemo(page)
        await registerCustomer(demo, "株式会社みどり")
        if (variant === "after") await expect(item(demo, "first-customer")).toHaveAttribute("data-done", "true")
        await item(demo, "import-customers").getByRole("button", { name: "取り込みの画面へ" }).click()
        // 取り込みの後の取り直しの応答の時間を変え、記録の準備をする（:394 と :395 の間に呼び出しを加えない）
        await page.evaluate((l) => {
          window.__fdSaOnboardingServer!.latency.results = l
          const w = window as unknown as { __diagPd: string[] }
          w.__diagPd = []
          window.addEventListener(
            "pointerdown",
            (e) => {
              if (!e.isTrusted || !(e.target instanceof Element)) return
              const row = e.target.closest("[data-task-id]")?.getAttribute("data-task-id")
              w.__diagPd.push(`(${e.clientX},${e.clientY}) ${e.target.tagName.toLowerCase()}${row ? `@${row}` : ""}:${(e.target.textContent ?? "").trim().slice(0, 12)}`)
            },
            true
          )
        }, latency)
        await demo.getByRole("button", { name: "模擬の CSV ファイルを取り込む" }).click()
        await expect(demo.getByTestId("onb-import-result")).toHaveText("3 件を取り込みました。")
        if (variant === "after") await expect(item(demo, "import-customers")).toHaveAttribute("data-done", "true")
        await item(demo, "invite-members").getByRole("button", { name: "メンバーの画面へ" }).click()
        const ok = await demo.getByTestId("onb-invite-email").waitFor({ timeout: 5000 }).then(() => true, () => false)
        const pd = await page.evaluate(() => (window as unknown as { __diagPd: string[] }).__diagPd.slice(-1)[0] ?? null)
        console.log(`DIAG-SWEEP ${info.project.name} variant=${variant} latency=${latency} repeat=${info.repeatEachIndex} navigated=${ok} pointerdown=${JSON.stringify(pd)}`)
        expect(ok, "メンバーの画面へ移った").toBe(true)
      })
    }
  }
})
