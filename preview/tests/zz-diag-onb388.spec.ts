import { expect, test, type Locator, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"

// 診断専用（task_23e4e1212343）。system-account-onboarding.spec.ts:388 の timeout の仕組みを確かめる。
// commit しない。対象の spec の手順（:389〜:395）を同じ順序で行い、Checklist の再取得（results）の応答の時刻だけを変える。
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

/** ページの中のポインターのイベントを記録する（main world、capture） */
async function recordEvents(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __diagEvents: string[] }
    w.__diagEvents = []
    const desc = (t: EventTarget | null) => {
      if (!(t instanceof Element)) return String(t)
      const li = t.closest("[data-task-id]")
      return `${t.tagName.toLowerCase()}${t.getAttribute("data-slot") ? `[slot=${t.getAttribute("data-slot")}]` : ""}${li ? `@${li.getAttribute("data-task-id")}` : ""}:${(t.textContent ?? "").trim().slice(0, 12)}`
    }
    for (const type of ["pointermove", "pointerdown", "mousedown", "pointerup", "mouseup", "click"])
      window.addEventListener(type, (e) => {
        const m = e as MouseEvent
        w.__diagEvents.push(`${performance.now().toFixed(1)} ${type} trusted=${e.isTrusted} at=(${m.clientX},${m.clientY}) target=${desc(e.target)}`)
      }, true)
  })
}

/** 指定の点で、Playwright の expectHitTarget と同じ elementsFromPoint の先頭を返す */
const hitAt = (page: Page, x: number, y: number) =>
  page.evaluate(([x, y]) => {
    const el = document.elementsFromPoint(x, y)[0]
    const btn = [...document.querySelectorAll('[data-task-id="invite-members"] button')][0]
    return { hit: el ? `${el.tagName.toLowerCase()}:${(el.textContent ?? "").trim().slice(0, 12)}` : null, insideButton: !!(btn && el && btn.contains(el)) }
  }, [x, y] as const)

test.describe("diag onboarding:388", () => {
  test("geometry: the invite button moves when the import task becomes done; a click at the old center", async ({ page }, info) => {
    await open(page)
    const demo = checklistDemo(page)
    await registerCustomer(demo, "株式会社みどり")
    await expect(item(demo, "first-customer")).toHaveAttribute("data-done", "true")
    await item(demo, "import-customers").getByRole("button", { name: "取り込みの画面へ" }).click()
    // 取り込みの後の Checklist の再取得（results）を保留する
    await server(page, (s) => (s.holdWhen = (r) => r.kind === "results"))
    await demo.getByRole("button", { name: "模擬の CSV ファイルを取り込む" }).click()
    await expect(demo.getByTestId("onb-import-result")).toHaveText("3 件を取り込みました。")
    await expect.poll(() => server(page, (s) => s.held.map((r) => r.kind).join(","))).toBe("results")
    const button = item(demo, "invite-members").getByRole("button", { name: "メンバーの画面へ" })
    const importRow = item(demo, "import-customers")
    const before = { button: await button.boundingBox(), importRow: await importRow.boundingBox(), scrollY: await page.evaluate(() => scrollY) }
    // Playwright の roundPoint と同じ丸め（小数第 2 位で切り捨て）
    const old = { x: Math.floor((before.button!.x + before.button!.width / 2) * 100) / 100, y: Math.floor((before.button!.y + before.button!.height / 2) * 100) / 100 }
    const hitBefore = await hitAt(page, old.x, old.y)
    await server(page, (s) => {
      s.holdWhen = null
      return s.releaseHeld()
    })
    await expect(importRow).toHaveAttribute("data-done", "true")
    const after = { button: await button.boundingBox(), importRow: await importRow.boundingBox(), scrollY: await page.evaluate(() => scrollY) }
    const hitAfter = await hitAt(page, old.x, old.y)
    await recordEvents(page)
    await page.mouse.click(old.x, old.y)
    let screen = "import"
    try {
      await expect(demo.getByTestId("onb-members")).toBeVisible({ timeout: 2000 })
      screen = "members"
    } catch {
      screen = (await demo.getByTestId("onb-import").count()) ? "import" : "other"
    }
    const events = await page.evaluate(() => (window as unknown as { __diagEvents: string[] }).__diagEvents)
    // 新しい配置のボタンの下端の前後で、elementsFromPoint の判定と実際のイベントの target を比べる
    const bottom = after.button!.y + after.button!.height
    const probes: { y: number; js: { hit: string | null; insideButton: boolean }; clickTarget: string | null; mousedownTarget: string | null }[] = []
    for (const d of [-0.5, -0.02, -0.0157, -0.0156, -0.01, -0.008, -0.0056, -0.004, -0.001, 0, 0.001, 0.01]) {
      const y = bottom + d
      const js = await hitAt(page, old.x, y)
      await recordEvents(page)
      await page.mouse.click(old.x, y)
      const ev = await page.evaluate(() => (window as unknown as { __diagEvents: string[] }).__diagEvents)
      const pick = (type: string) => ev.find((e) => e.includes(` ${type} `))?.replace(/^.* target=/, "") ?? null
      probes.push({ y, js, clickTarget: pick("click"), mousedownTarget: pick("mousedown") })
    }
    const result = { before, after, old, hitBefore, hitAfter, screenAfterMouseClickAtOldCenter: screen, events, bottom, probes }
    console.log(`DIAG-GEOMETRY ${info.project.name} ${JSON.stringify(result)}`)
    await info.attach("diag-geometry.json", { body: JSON.stringify(result, null, 2), contentType: "application/json" })
  })

  // results の応答の時刻を変えて、:395 のクリックと :396 の fill を元の spec と同じ形で行う。
  // fill の期限だけを短くし（5 s）、移らなかった回を timeout ではなく失敗として数える。
  for (const latency of (process.env.DIAG_RESULTS_LATENCIES ?? "").split(",").filter(Boolean).map(Number)) {
    test(`sweep: results latency ${latency} ms after the import`, async ({ page }, info) => {
      await open(page)
      const demo = checklistDemo(page)
      await registerCustomer(demo, "株式会社みどり")
      await item(demo, "import-customers").getByRole("button", { name: "取り込みの画面へ" }).click()
      await page.evaluate((l) => (document.documentElement.dataset.diagLatency = String(l)), latency)
      await server(page, (s) => (s.latency.results = Number(document.documentElement.dataset.diagLatency)))
      // 記録の準備は取り込みの前に行う（:394 と :395 の間に呼び出しを加えない）
      await recordEvents(page)
      await demo.getByRole("button", { name: "模擬の CSV ファイルを取り込む" }).click()
      await expect(demo.getByTestId("onb-import-result")).toHaveText("3 件を取り込みました。")
      await item(demo, "invite-members").getByRole("button", { name: "メンバーの画面へ" }).click()
      const ok = await demo.getByTestId("onb-invite-email").waitFor({ timeout: 5000 }).then(() => true, () => false)
      const events = await page.evaluate(() => (window as unknown as { __diagEvents: string[] }).__diagEvents)
      console.log(`DIAG-SWEEP ${info.project.name} latency=${latency} repeat=${info.repeatEachIndex} navigated=${ok} events=${JSON.stringify(events.filter((e) => !e.includes("pointermove")))}`)
      expect(ok, "メンバーの画面へ移った").toBe(true)
    })
  }
})
