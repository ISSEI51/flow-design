import { expect, test, type Page } from "@playwright/test"

import { contentReady as ready, openAppAs } from "./pages-app-helpers"
import { collectPageErrors } from "./page-errors"

// 最新の権限の確認が、知らせを示さずに成功した場合の、読んでいた場所とフォーカス（RecheckReturn の checking。item 76）。
//
// 方法：模擬のバックエンドで、この利用者の権限を変えない変更の知らせを送り、access.get の応答を保留してから返す。
// ?registry-only で、プレビューだけが持つ補助（ContextDisplayFocus）を使わず、Registry の画面だけの動作を確かめる。
// 修正の前（0828cba5）：確認の間に領域が短くなり、成功した後に、読んでいた場所と違う場所を表示した（WebKit と Chromium）。
// 確認の間に外れた操作のフォーカスは body に残った

collectPageErrors(test)
test.describe.configure({ mode: "parallel" })

const screens = {
  "Analysis Overview": { route: "analytics.overview&dimension=owner", control: "[data-testid=overview-details-all]" },
  "Comparison Report": { route: "analytics.comparison&period=this-month&comparison=previous-month&dimension=owner", control: "[data-testid=comparison-breakdown] button" },
  "Drill-down Detail": { route: "analytics.drill-down&metric=churned-customers&from=2026-07-01&to=2026-09-30", control: "[data-testid=drill-results] [data-drill-origin]" },
  "Strategic Dashboard": { route: "dashboard.strategic", control: "[data-testid=strategic-breakdowns] li button" },
  "Operational Dashboard": { route: "dashboard.operational", control: "[data-testid=ops-queue] li button" },
} as const
const h1 = (page: Page) => page.locator("main h1")
const frames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))

/** 画面を開き、すべての領域の読み込みが終わるまで待つ。desktop は 1440px、mobile は 390px */
async function open(page: Page, route: string, user = "usr_sato", wait: (page: Page) => Promise<unknown> = ready) {
  await page.clock.setFixedTime(new Date("2026-11-25T10:00:00+09:00"))
  await page.setViewportSize({ width: page.viewportSize()!.width < 768 ? 390 : 1440, height: 800 })
  await page.addInitScript(() => {
    if (location.pathname === "/" && !location.search) history.replaceState(null, "", `/?registry-only${location.hash}`)
  })
  await openAppAs(page, user, `?route=${route}`)
  await expect(h1(page)).toBeVisible()
  // ホームになり得る画面は、利用開始の準備の状態が決まるまで操作できない（inert）。フォーカスを置く前に、終わるまで待つ
  await expect(page.locator("[data-layout-pending]")).toHaveCount(0)
  await wait(page)
}
/** 権限の変更の知らせ（この利用者の権限は変わらない）を送り、確認の間の表示で止める */
async function startCheck(page: Page, role = "rol_hq_viewer") {
  await page.evaluate((role) => {
    const c = window.__fdReference!.control
    c.hold("access.get")
    c.setRolePermissions(role, ["analytics.view"])
  }, role)
  await expect(page.locator("main [data-slot=analysis-region]").first()).toHaveAttribute("data-status", /^(loading|idle)$/)
  await frames(page)
  // 確認の間は、値と明細へのリンクを示さない
  await expect(page.locator("main [data-drill-origin]:visible")).toHaveCount(0)
  await expect(page.getByTestId("analytics-access-stale")).toHaveCount(0)
}
async function finishCheck(page: Page) {
  await page.evaluate(async () => {
    const c = window.__fdReference!.control
    c.unhold("access.get")
    await c.release({ kind: "access.get" })
  })
  await ready(page)
}
const mainTop = (page: Page) => page.locator("main").evaluate((main) => main.scrollTop)
const scrollTo = (page: Page, position: number) =>
  page.locator("main").evaluate((main, position) => {
    const range = main.scrollHeight - main.clientHeight
    main.scrollTop = position <= 1 ? Math.round(range * position) : Math.min(position, range)
    return main.scrollTop
  }, position)
/** 領域の、main の見える範囲の上端からの距離 */
const places = (page: Page) =>
  page.locator("main").evaluate((main) => {
    const top = main.getBoundingClientRect().top
    return [...main.querySelectorAll("[data-slot=analysis-region]")].map((r) => r.getBoundingClientRect().top - top)
  })

test.describe("成功した権限の確認の後の、読んでいた場所", { tag: "@webkit" }, () => {
  // 位置は、スクロールできる範囲の 35 % と 70 %、700px（item 76 で移動を測定した位置）
  for (const [name, s] of Object.entries(screens))
    test(`${name}: after a check that succeeds without a notice, the reader sees the same place as before`, async ({ page }) => {
      await open(page, s.route)
      const moved: Record<string, number> = {}
      for (const position of [0.35, 0.7, 700]) {
        const top = await scrollTo(page, position)
        expect(top).toBeGreaterThan(100)
        await ready(page)
        const before = await places(page)
        await startCheck(page)
        await finishCheck(page)
        const after = await places(page)
        expect(after).toHaveLength(before.length)
        const largest = before.map((y, i) => after[i] - y).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0)
        moved[`${position}`] = Math.abs(largest) <= 1 ? 0 : Math.round(largest)
      }
      expect(moved).toEqual({ "0.35": 0, "0.7": 0, "700": 0 })
    })

  // 再取得は、権限の確認の直後にも始まる。集計の時刻の行を作り直すと、WebKit で、値が戻った約 0.1 秒後に、ページが 26px 動くことがあった
  // （Comparison Report。毎回ではないため、原因の作り直しを確かめる）
  test("Comparison Report: when a refresh starts, the line with the time of the data stays the same element", async ({ page }) => {
    await open(page, screens["Comparison Report"].route)
    const same = await page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          const line = () => document.querySelector("[data-testid=comparison-applied]")
          const region = document.querySelector("[data-testid=comparison-summary]")!
          const before = line()
          if (!before) throw new Error("the line is not shown")
          new MutationObserver(() => {
            if (region.getAttribute("data-status") === "refreshing") resolve(line() === before)
          }).observe(region, { attributes: true, attributeFilter: ["data-status"] })
          const c = window.__fdReference!.control
          const customer = c.data().customers.find((x) => x.workspaceId === "ws_hq")!
          c.updateCustomer(customer.id, { note: "changed" })
        })
    )
    expect(same).toBe(true)
  })

  // 再取得は、権限の確認の直後にも、利用者が操作しなくても始まる。止めた操作をネイティブの disabled にすると、フォーカスが body へ移り、戻らない
  const next = (page: Page) => page.getByTestId("drill-results").getByRole("button", { name: "次へ", exact: true })
  const pageSize = (page: Page) => page.getByTestId("drill-results").getByRole("combobox", { name: "表示件数" })
  const breakdown = (page: Page) => page.locator("[data-testid=overview-breakdown] li button").first()
  // first：領域の再取得より前に、画面の条件の選択肢が使う、同じ種類の要求の数。先に返すと、領域の再取得が始まる
  const stopped = {
    "Analysis Overview: a breakdown button": { route: screens["Analysis Overview"].route, kind: "analytics.breakdown", first: 2, control: breakdown },
    "Drill-down Detail: the button for the next page": { route: screens["Drill-down Detail"].route, kind: "analytics.details", first: 0, control: next },
    "Drill-down Detail: the number of rows on a page": { route: screens["Drill-down Detail"].route, kind: "analytics.details", first: 0, control: pageSize },
  } as const
  for (const [name, s] of Object.entries(stopped)) {
    test(`${name} keeps the focus and does nothing on a press while a refresh runs`, async ({ page }) => {
      await open(page, s.route)
      const control = s.control(page)
      await control.focus()
      await page.evaluate((kind) => {
        const c = window.__fdReference!.control
        c.hold(kind)
        c.updateCustomer(c.data().customers.find((x) => x.workspaceId === "ws_hq")!.id, { note: "changed" })
      }, s.kind)
      if (s.first > 0) {
        await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().length)).toBe(s.first)
        await page.evaluate((kind) => window.__fdReference!.control.release({ kind }), s.kind)
      }
      await expect(control).toHaveAttribute("aria-disabled", "true")
      // ブラウザは、無効になった要素のフォーカスを、後の描画で外す
      await frames(page)
      await expect(control).toBeFocused()
      const state = () => page.evaluate(() => location.hash + document.querySelectorAll("main [aria-pressed=true], main [role=combobox][aria-expanded=true]").length)
      const before = await state()
      await page.keyboard.press("Enter")
      await page.keyboard.press("Space")
      if (s.control === pageSize) for (const key of ["ArrowDown", "5"]) await page.keyboard.press(key)
      await frames(page)
      expect(await state()).toBe(before)
      await expect(control).toBeFocused()
      const box = (await control.boundingBox())!
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await frames(page)
      expect(await state()).toBe(before)
      // WebKit は、押した button にフォーカスを移さない（使える button でも同じ）
      await control.focus()
      await page.evaluate(async (kind) => {
        const c = window.__fdReference!.control
        c.unhold(kind)
        await c.release({ kind })
      }, s.kind)
      await ready(page)
      await expect(control).not.toHaveAttribute("aria-disabled", "true")
      await expect(control).toBeFocused()
      expect(await state()).toBe(before)
      // 再取得の後は、同じ操作を続けられる
      await page.keyboard.press("Enter")
      await expect.poll(state).not.toBe(before)
    })
    test(`${name} has the focus after each of five checks that succeed, with responses of 30 ms`, async ({ page }) => {
      await open(page, s.route)
      await page.evaluate(() => (window.__fdReference!.control.latency.default = 30))
      const control = s.control(page)
      await control.focus()
      for (let i = 0; i < 5; i++) {
        // 応答を保留しない。権限の変更の知らせは、集計の文脈の再取得も始めるため、値が戻った直後に、領域の再取得が続く
        await page.evaluate(() => {
          const c = window.__fdReference!.control
          const before = c.requests().length
          c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
          Object.assign(window, { checked: () => c.requests().slice(before).some((r) => r.kind === "access.get" && r.settled) })
        })
        await page.waitForFunction(() => (window as unknown as { checked: () => boolean }).checked())
        await ready(page)
        await page.waitForTimeout(400)
        await ready(page)
        await expect(control, `check ${i + 1}`).toBeFocused({ timeout: 1000 })
      }
    })
  }

  // 前のページの番号へ移すと、続けて押した Enter で前のページへ戻る。2 ページ目は最後のページで、「次へ」は使えなくなる
  test("Drill-down Detail: after the next page is requested, the focus stays on the button until the page arrives", async ({ page }) => {
    await open(page, screens["Drill-down Detail"].route)
    await next(page).focus()
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.details"))
    await page.keyboard.press("Enter")
    await expect(next(page)).toHaveAttribute("aria-disabled", "true")
    await frames(page)
    await expect(next(page)).toBeFocused()
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.details")
      await c.release({ kind: "analytics.details" })
    })
    await ready(page)
    await expect(next(page)).toHaveAttribute("disabled")
    // 狭い画面では、番号の代わりに現在の位置を示す
    await expect(page.locator("[data-testid=drill-results] :is([aria-current=page], [data-slot=pagination-compact-current]):visible")).toBeFocused()
    await expect(page.locator(":focus")).toHaveText(/2/)
  })

  // 待つ間に、利用者がページ送りから離れたら、ページが届いてもフォーカスとスクロールを戻さない
  const paged = {
    "Drill-down Detail": { route: screens["Drill-down Detail"].route, kind: "analytics.details", area: "[data-testid=drill-results]", search: "[data-slot=drill-search] input", outside: "[data-testid=drill-back]" },
    "Data List": { route: "data.list", kind: "customers.list", area: "main", search: "[data-testid=data-list-search]", outside: "[data-testid=data-list-search]" },
  } as const
  for (const [name, s] of Object.entries(paged))
    for (const action of ["moves the focus", "presses an empty place", "opens the notifications", "scrolls", "types in the search field"] as const)
      test(`${name}: when the reader ${action} after the next page is requested, the focus and the page do not go back to the pagination`, async ({ page }) => {
        await open(page, s.route)
        await page.setViewportSize({ width: page.viewportSize()!.width, height: 500 })
        const button = page.locator(s.area).getByRole("button", { name: "次へ", exact: true })
        await button.focus()
        await button.scrollIntoViewIfNeeded()
        await page.evaluate((kind) => window.__fdReference!.control.hold(kind), s.kind)
        await page.keyboard.press("Enter")
        await expect(button).toHaveAttribute("aria-disabled", "true")
        await frames(page)
        await expect(button).toBeFocused()
        const popup = page.locator("[role=dialog]:visible")
        if (action === "moves the focus") await page.locator(s.outside).focus()
        if (action === "presses an empty place") {
          const box = (await page.locator("[data-slot=pagination-range]").boundingBox())!
          await page.mouse.click(box.x + 4, box.y + box.height / 2)
        }
        if (action === "opens the notifications") {
          await page.locator('[data-slot=app-shell-header] button[aria-label^="お知らせ"]').click()
          await expect(popup).toBeVisible()
        }
        if (action === "scrolls") await page.locator("main").evaluate((main) => (main.scrollTop = 0))
        if (action === "types in the search field") {
          await page.locator(s.search).focus()
          // 検索は、入力が止まってから適用する。応答は、その前に返す
          await page.keyboard.type("株")
        }
        await frames(page)
        const inside = () => page.evaluate(() => Boolean(document.activeElement?.closest("[data-slot=pagination]")))
        if (action !== "scrolls") expect(await inside(), "before the page arrives").toBe(false)
        const top = await mainTop(page)
        const focused = await page.evaluateHandle(() => document.activeElement)
        await page.evaluate(async (kind) => {
          const c = window.__fdReference!.control
          c.unhold(kind)
          await c.release({ kind })
        }, s.kind)
        await ready(page)
        // 行が減ると、ブラウザが範囲の端まで戻すことがある。下へは動かない
        expect(await mainTop(page)).toBeLessThanOrEqual(top)
        if (action === "scrolls") return
        expect(await inside(), "after the page arrives").toBe(false)
        expect(await focused.evaluate((e) => e === document.activeElement)).toBe(true)
        if (action === "opens the notifications") await expect(popup).toBeVisible()
      })

  test("Drill-down Detail: when a refresh starts while the list of the number of rows is open, the options show that they are stopped", async ({ page }) => {
    await open(page, screens["Drill-down Detail"].route)
    await pageSize(page).focus()
    await page.keyboard.press("Enter")
    const options = page.getByRole("listbox").getByRole("option")
    await expect(options.first()).toBeVisible()
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("analytics.details")
      c.updateCustomer(c.data().customers.find((x) => x.workspaceId === "ws_hq")!.id, { note: "changed" })
    })
    await expect(options.last()).toHaveAttribute("aria-disabled", "true")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.details")
      await c.release({ kind: "analytics.details" })
    })
    await expect(options.last()).not.toHaveAttribute("aria-disabled", "true")
    await page.keyboard.press("End")
    await page.keyboard.press("Enter")
    await expect(page).toHaveURL(/size=/)
    await expect(pageSize(page)).toBeFocused()
  })

  // 1 番目の領域の見出しは、件数を含む（「対応が必要な事項 2件」）ため、読み込み中と異なる。値が戻る時点のスクロールの量は、隠す前と同じ。
  // 修正の前は、WebKit だけが、1 番目の領域が高くなった分（1440px で 102px、390px で 204px）動かした
  // 修正の前（main の 2c39d8af、d50b5ab5）：失敗した領域を「内容を示した」と数え、位置と操作の記録を消した。1440px で 235〜914px ずれ、フォーカスは h1 に残った
  for (const reader of ["waits", "scrolls"] as const)
    test(`Operational Dashboard: when the connection ends during a check that succeeds and the reader ${reader}, ${reader === "waits" ? "the place and the focus return" : "the page does not move back"} after the connection returns`, async ({ page }) => {
      await open(page, screens["Operational Dashboard"].route)
      const control = page.locator(screens["Operational Dashboard"].control).last()
      const y = () => control.evaluate((e) => Math.round(e.getBoundingClientRect().top - document.querySelector("main")!.getBoundingClientRect().top))
      await control.focus()
      await control.evaluate((e) => e.scrollIntoView({ block: "center" }))
      await ready(page)
      const before = await y()
      await startCheck(page)
      await expect(h1(page)).toBeFocused()
      await page.evaluate(() => window.__fdReference!.control.setConnection(false))
      await expect(page.getByTestId("operational-dashboard")).toHaveAttribute("data-connection", "offline")
      await page.evaluate(async () => {
        const c = window.__fdReference!.control
        c.unhold("access.get")
        await c.release({ kind: "access.get" })
      })
      await expect(page.getByTestId("ops-queue").getByRole("alert")).toBeVisible()
      await expect(page.locator("main [data-status=loading]")).toHaveCount(0)
      await frames(page)
      if (reader === "scrolls") await page.locator("main").dispatchEvent("wheel", { deltaY: 40 })
      await page.evaluate(() => window.__fdReference!.control.setConnection(true))
      await expect(control).toBeVisible()
      await ready(page)
      if (reader === "waits") {
        await expect(control).toBeFocused()
        expect(Math.abs((await y()) - before)).toBeLessThanOrEqual(1)
      } else expect(Math.abs((await y()) - before)).toBeGreaterThan(100)
    })

  // 接続が戻った後の、応答の順序。疎通の確認（system.probe）、機能の状態（system.status）、領域の応答を保留し、返す順序をテストが決める。
  // 接続が online になる描画と、領域の取得し直しが始まる描画は別である。修正の前（v0.1.4 から v0.2.4）：機能の状態が疎通の確認より先に
  // 届くと、その間の描画で「内容の表示が終わった」と数え、位置の記録を消した（フォーカスだけが戻った）
  const regions = ["analytics.operations", "applications.list", "jobs.list"]
  const connected = {
    "the service status answers before the connection check": async (page: Page) => {
      await answer(page, "system.status")
      await answer(page, "system.probe")
    },
    // 修正の前の製品でも成功する（修正の前の不具合は、この順序では起きない）。もう一方の順序の結果を固定する
    "the connection check answers before the service status": async (page: Page) => {
      await answer(page, "system.probe")
      await answer(page, ...regions, "access.get")
      await answer(page, "system.status")
    },
    // 失敗した領域（今日の状況）は、読んでいる領域より上にあり、低くなる
    "one region fails again": async (page: Page) => {
      await page.evaluate(() => window.__fdReference!.control.failNext("analytics.operations", "unavailable"))
      await answer(page, "system.status")
      await answer(page, "system.probe")
      await answer(page, ...regions, "access.get", "system.status")
      await expect(page.getByTestId("ops-workload").getByRole("alert")).toBeAttached()
    },
    "the connection ends again before the regions answer": async (page: Page) => {
      // 取得し直した要求は、応答の前に接続が切れて失敗する
      await page.evaluate((kinds) => kinds.forEach((kind) => window.__fdReference!.control.failNext(kind, "network-before", kind === "jobs.list" ? 2 : 1)), regions)
      await answer(page, "system.status")
      await answer(page, "system.probe")
      await expect.poll(() => held(page)).toEqual(expect.arrayContaining(regions))
      await page.evaluate(() => window.__fdReference!.control.setConnection(false))
      await expect(page.getByTestId("operational-dashboard")).toHaveAttribute("data-connection", "offline")
      await answer(page, ...regions, "access.get", "system.status")
      await expect(page.getByTestId("ops-queue").getByRole("alert")).toBeVisible()
      await frames(page)
      await page.evaluate(() => window.__fdReference!.control.setConnection(true))
      await answer(page, "system.status")
      await answer(page, "system.probe")
    },
    "the permissions change before the regions answer": async (page: Page) => {
      await answer(page, "system.status")
      await answer(page, "system.probe")
      await expect.poll(() => held(page)).toEqual(expect.arrayContaining(regions))
      await page.evaluate(() => window.__fdReference!.control.setRolePermissions("rol_hq_viewer", ["analytics.view", "customers.view"]))
      await frames(page)
      await answer(page, ...regions, "system.status")
      await answer(page, "access.get")
    },
  }
  const held = (page: Page) => page.evaluate(() => window.__fdReference!.control.held().map((r) => r.kind))
  /** 保留した要求だけを返す（後から送られた同じ種類の要求は、保留のまま）。描画が終わるまで待つ */
  const answer = async (page: Page, ...kinds: string[]) => {
    for (const kind of kinds) await page.evaluate((kind) => window.__fdReference!.control.release({ kind }), kind)
    await frames(page)
  }
  for (const [order, answers] of Object.entries(connected))
    test(`Operational Dashboard: after the connection returns, the place and the focus return when ${order}`, async ({ page }) => {
      await open(page, screens["Operational Dashboard"].route)
      const control = page.locator(screens["Operational Dashboard"].control).last()
      const y = () => control.evaluate((e) => Math.round(e.getBoundingClientRect().top - document.querySelector("main")!.getBoundingClientRect().top))
      await control.focus()
      await control.evaluate((e) => e.scrollIntoView({ block: "center" }))
      await ready(page)
      const before = await y()
      await startCheck(page)
      await page.evaluate(() => window.__fdReference!.control.setConnection(false))
      await expect(page.getByTestId("operational-dashboard")).toHaveAttribute("data-connection", "offline")
      await page.evaluate(async () => {
        const c = window.__fdReference!.control
        c.unhold("access.get")
        await c.release({ kind: "access.get" })
      })
      await expect(page.getByTestId("ops-queue").getByRole("alert")).toBeVisible()
      await expect(page.locator("main [data-status=loading]")).toHaveCount(0)
      await frames(page)
      const kinds = ["system.probe", "system.status", "access.get", ...regions]
      await page.evaluate((kinds) => {
        const c = window.__fdReference!.control
        kinds.forEach((kind) => c.hold(kind))
        c.setConnection(true)
      }, kinds)
      await expect.poll(() => held(page)).toEqual(expect.arrayContaining(["system.probe", "system.status"]))
      await answers(page)
      // 残りの要求は、保留しない
      await page.evaluate(async () => {
        const c = window.__fdReference!.control
        c.unhold()
        while (c.held().length) await c.release()
      })
      await expect(control).toBeVisible()
      await ready(page)
      await expect(control).toBeFocused()
      expect(Math.abs((await y()) - before)).toBeLessThanOrEqual(1)
    })

  // 失敗した領域があるまま内容を表示し、後で取得し直す場合。接続の状態の検出と、失敗の順序は決まっていない
  const reject = (page: Page) => page.locator(screens["Operational Dashboard"].control).last()
  const topOfReject = (page: Page) => reject(page).evaluate((e) => Math.round(e.getBoundingClientRect().top - document.querySelector("main")!.getBoundingClientRect().top))
  const readReject = async (page: Page) => {
    await reject(page).focus()
    await reject(page).evaluate((e) => e.scrollIntoView({ block: "center" }))
    await ready(page)
    return topOfReject(page)
  }
  const connection = async (page: Page, online: boolean) => {
    await page.evaluate((online) => window.__fdReference!.control.setConnection(online), online)
    await expect(page.getByTestId("operational-dashboard")).toHaveAttribute("data-connection", online ? "online" : "offline")
  }

  test("Operational Dashboard: the place and the focus return when the regions fail before the page knows that the connection has ended", async ({ page }) => {
    await open(page, screens["Operational Dashboard"].route)
    const before = await readReject(page)
    await startCheck(page)
    await page.evaluate((kinds) => kinds.forEach((kind) => window.__fdReference!.control.failAlways(kind, "network-before")), regions)
    await finishCheck(page)
    await expect(page.getByTestId("ops-queue").getByRole("alert")).toBeVisible()
    await expect(page.getByTestId("operational-dashboard")).toHaveAttribute("data-connection", "online")
    await frames(page)
    await connection(page, false)
    await page.evaluate((kinds) => kinds.forEach((kind) => window.__fdReference!.control.failAlways(kind, null)), regions)
    await connection(page, true)
    await expect(reject(page)).toBeVisible()
    await ready(page)
    await expect(reject(page)).toBeFocused()
    expect(Math.abs((await topOfReject(page)) - before)).toBeLessThanOrEqual(1)
  })

  // 切断していないため、製品は、失敗した領域を取得し直さない。その後の確認では、確認を始めた時点の場所を記録する
  test("Operational Dashboard: the place returns after a check when a region failed before the first connection check", async ({ page }) => {
    await page.addInitScript(() => {
      let value: typeof window.__fdReference
      Object.defineProperty(window, "__fdReference", {
        configurable: true,
        get: () => value,
        set: (next: typeof window.__fdReference) => {
          if (!value && next) {
            next.control.hold("system.probe")
            next.control.failAlways("analytics.operations", "unavailable")
          }
          value = next
        },
      })
    })
    // 疎通の確認の応答は保留しているため、すべての応答は待たない
    await open(page, screens["Operational Dashboard"].route, undefined, (page) => expect(page.getByTestId("ops-workload").getByRole("alert")).toBeAttached())
    const dashboard = page.getByTestId("operational-dashboard")
    await expect(dashboard).toHaveAttribute("data-connection", "unknown")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("system.probe")
      await c.release({ kind: "system.probe" })
    })
    await expect(dashboard).toHaveAttribute("data-connection", "online")
    await ready(page)
    await expect(page.getByTestId("ops-workload").getByRole("alert")).toBeAttached()
    const before = await readReject(page)
    await startCheck(page)
    await finishCheck(page)
    await expect(reject(page)).toBeVisible()
    await ready(page)
    await expect(reject(page)).toBeFocused()
    expect(Math.abs((await topOfReject(page)) - before)).toBeLessThanOrEqual(1)
  })

  // 切断ではない失敗。利用者がイベントを伴わずにスクロールした（支援技術、ページ内の検索など）後に、製品が、業務の変更で取得し直す
  test("Operational Dashboard: after a scroll without other events, the page does not move when a failed region is requested again and answers", async ({ page }) => {
    await open(page, screens["Operational Dashboard"].route)
    await readReject(page)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await startCheck(page)
    await page.evaluate(() => window.__fdReference!.control.failAlways("analytics.operations", "unavailable"))
    await finishCheck(page)
    const failure = page.getByTestId("ops-workload").getByRole("alert")
    await expect(failure).toBeAttached()
    for (let i = 0; i < 3; i++) await frames(page)
    await h1(page).evaluate((e) => e.scrollIntoView({ behavior: "instant" }))
    await frames(page)
    const at = await mainTop(page)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failAlways("analytics.operations", null)
      c.updateCustomer(c.data().customers.find((x) => x.workspaceId === "ws_hq")!.id, { note: "changed" })
    })
    await expect(failure).toHaveCount(0)
    await ready(page)
    expect(Math.abs((await mainTop(page)) - at)).toBeLessThanOrEqual(1)
  })

  // 機能の状態だけが失敗し、対応の待ち行列を表示している。状態を取得し直す間、待ち行列をもう一度隠す。切断の検出でも取得し直すため、
  // 接続が戻る前にもう一度失敗することがある（その間に製品が行の操作へ戻したフォーカスを、利用者の操作として扱わない）
  for (const what of ["place", "focus"] as const) for (const again of [false, true])
    test(`Operational Dashboard: the ${what} returns when only the service status failed and ${again ? "fails again before the connection returns" : "is requested again after the connection returns"}`, async ({ page }) => {
      await open(page, screens["Operational Dashboard"].route)
      const before = await readReject(page)
      await startCheck(page)
      await page.evaluate(() => window.__fdReference!.control.failNext("system.status", "network-before"))
      await finishCheck(page)
      const failure = page.getByTestId("ops-issues").getByRole("alert")
      await expect(failure.first()).toBeAttached()
      await expect(reject(page)).toBeVisible()
      await frames(page)
      const sent = await page.evaluate(() => window.__fdReference!.control.requests("system.status").length)
      if (!again) await page.evaluate(() => window.__fdReference!.control.hold("system.status"))
      await connection(page, false)
      await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests("system.status").length)).toBeGreaterThan(sent)
      if (again) {
        await ready(page)
        await expect(failure.first()).toBeAttached()
        await expect(reject(page)).toBeVisible()
        await frames(page)
      }
      await connection(page, true)
      await page.evaluate(async () => {
        const c = window.__fdReference!.control
        c.unhold("system.status")
        while (c.held().length) await c.release()
      })
      await expect(failure).toHaveCount(0)
      await expect(reject(page)).toBeVisible()
      await ready(page)
      if (what === "place") expect(Math.abs((await topOfReject(page)) - before)).toBeLessThanOrEqual(1)
      // 「承認」ではなく、元の「却下」
      else await expect(reject(page)).toBeFocused()
    })

  test("Operational Dashboard: near the top, where the title of the region has a count, the reader sees the same place as before", async ({ page }) => {
    await open(page, screens["Operational Dashboard"].route)
    await scrollTo(page, 0.1)
    await ready(page)
    const before = await places(page)
    expect(before[0], "the reader is inside the first region").toBeLessThan(0)
    expect(before[1]).toBeGreaterThan(0)
    await startCheck(page)
    await finishCheck(page)
    const after = await places(page)
    expect(Math.max(...before.map((y, i) => Math.abs(after[i] - y)))).toBeLessThanOrEqual(1)
  })

  // 確認の間に利用者が操作した場合は、内容が戻っても、ページを動かさない。上端の近く（20px）で操作し、前の場所（70 %）へ戻らないことを確かめる
  for (const action of ["scrolls", "presses a key", "presses the page", "moves the focus", "changes a condition"] as const)
    test(`Analysis Overview: when the reader ${action} during the check, the page does not move when the values return`, async ({ page }) => {
      await open(page, screens["Analysis Overview"].route)
      await scrollTo(page, 0.7)
      await ready(page)
      await startCheck(page)
      await page.locator("main").evaluate((main) => main.scrollTo({ top: 20 }))
      await frames(page)
      const period = page.getByTestId("analytics-conditions").getByRole("combobox").first()
      if (action === "scrolls") await page.locator("main").evaluate((main) => main.dispatchEvent(new WheelEvent("wheel", { deltaY: -10, bubbles: true, cancelable: true })))
      if (action === "presses a key") await page.keyboard.press("Shift")
      if (action === "presses the page") await h1(page).click()
      if (action === "moves the focus") await period.focus()
      if (action === "changes a condition") {
        await period.click()
        await page.getByRole("listbox").getByRole("option").nth(3).click()
        await expect(page.getByRole("listbox")).toHaveCount(0)
      }
      await frames(page)
      const top = await mainTop(page)
      expect(top).toBeLessThan(100)
      await finishCheck(page)
      expect(Math.abs((await mainTop(page)) - top)).toBeLessThanOrEqual(1)
      if (action === "moves the focus") await expect(period).toBeFocused()
    })
})

// 指標から明細へのリンクは、確認の間は見えず押せないが、場所は確保する。修正の前は、確認の間だけリンクの場所がなく、主要な指標が
// 390px で 150px、1440px で 38px 低くなり、下の領域が動いた。明細の権限がない利用者には、場所を作らない
test.describe("確認の間の、主要な指標の高さ", { tag: "@webkit" }, () => {
  const summary = (page: Page) => page.getByTestId("overview-summary")
  const height = async (page: Page) => (await summary(page).boundingBox())!.height

  test("Analysis Overview: the key metrics keep their height during a check, and their links cannot be used", async ({ page }) => {
    await open(page, screens["Analysis Overview"].route)
    const before = await height(page)
    expect(await summary(page).getByRole("link").count()).toBeGreaterThan(0)
    await startCheck(page)
    expect(Math.abs((await height(page)) - before)).toBeLessThanOrEqual(1)
    await expect(summary(page).getByRole("link")).toHaveCount(0)
    await finishCheck(page)
    expect(Math.abs((await height(page)) - before)).toBeLessThanOrEqual(1)
  })

  test("Analysis Overview: a reader who loses the permission for the links gets no empty place, also during the next check", async ({ page }) => {
    await open(page, screens["Analysis Overview"].route, "usr_tanaka")
    const withLinks = await height(page)
    expect(await summary(page).locator("[data-drill-origin]").count()).toBeGreaterThan(1)
    // 閲覧者のロールから customers.view を外す
    await startCheck(page)
    await finishCheck(page)
    // 残るのは、分析の権限だけで使える「比較」へのリンク
    await expect(summary(page).locator("[data-drill-origin]")).toHaveCount(1)
    const without = await height(page)
    expect(without).toBeLessThan(withLinks - 20)
    // ほかのロールの変更（この利用者の権限は変わらない）
    await startCheck(page, "rol_hq_member")
    expect(Math.abs((await height(page)) - without)).toBeLessThanOrEqual(1)
    await finishCheck(page)
    expect(Math.abs((await height(page)) - without)).toBeLessThanOrEqual(1)
  })
})

test.describe("確認の間のフォーカス", { tag: "@webkit" }, () => {
  for (const [name, s] of Object.entries(screens))
    test(`${name}: focus waits on the heading during a check and returns to the same control after it succeeds`, async ({ page }) => {
      await open(page, s.route)
      const control = page.locator(s.control).last()
      const label = () => page.evaluate(() => document.activeElement!.getAttribute("aria-label") ?? document.activeElement!.textContent)
      await control.focus()
      await expect(control).toBeFocused()
      const text = await label()
      await startCheck(page)
      await expect(h1(page)).toBeFocused()
      await finishCheck(page)
      await expect(control).toBeFocused()
      expect(await label()).toBe(text)
      await expect(control).toBeInViewport()
    })

  // 指標の選択は、確認の間も文書に残り、Skeleton の下で visibility: hidden になる
  for (const name of ["Analysis Overview", "Comparison Report", "Strategic Dashboard"] as const)
    test(`${name}: focus returns to a chart after a check that succeeds`, async ({ page }) => {
      await open(page, screens[name].route)
      const chart = page.locator("main svg[role=application]").first()
      await chart.focus()
      await expect(chart).toBeFocused()
      await startCheck(page)
      await expect(h1(page)).toBeFocused()
      await finishCheck(page)
      await expect(chart).toBeFocused()
    })

  test("Analysis Overview: focus returns to a control that a placeholder covered during the check", async ({ page }) => {
    await open(page, screens["Analysis Overview"].route)
    const metric = page.getByTestId("overview-metric")
    await metric.focus()
    await expect(metric).toBeFocused()
    await startCheck(page)
    await expect(h1(page)).toBeFocused()
    await finishCheck(page)
    await expect(metric).toBeFocused()
  })

  // WebKit は、ポインターで押したボタンではなく、ボタンを囲む main にフォーカスを置く。どのブラウザでも同じ状態にするため、押した後に main へ移す。
  // 押したボタンは確認の間に外れるが、フォーカスのある main は残るため、フォーカスを見出しへ移さない
  test("Analysis Overview: when the pressed control is removed during the check but the focus is on an element around it, the focus stays there", async ({ page }) => {
    await open(page, screens["Analysis Overview"].route)
    const table = page.getByTestId("overview-view").getByText("表", { exact: true })
    await table.click()
    await ready(page)
    const main = page.locator("main")
    await main.evaluate((e) => e.focus({ preventScroll: true }))
    await expect(main).toBeFocused()
    await startCheck(page)
    await expect(table).toBeHidden()
    await expect(main).toBeFocused()
    await finishCheck(page)
    await expect(table).toBeVisible()
    await expect(main).toBeFocused()
  })

  test("Analysis Overview: a control that the reader chooses during the check keeps the focus", async ({ page }) => {
    await open(page, screens["Analysis Overview"].route)
    await page.locator(screens["Analysis Overview"].control).focus()
    await startCheck(page)
    await expect(h1(page)).toBeFocused()
    const bell = page.locator('[data-slot=app-shell-header] button[aria-label^="お知らせ"]')
    await bell.focus()
    await finishCheck(page)
    await expect(bell).toBeFocused()
  })

  test("Analysis Overview: after a check that fails, focus stays on the heading, also when the values return", async ({ page }) => {
    await open(page, screens["Analysis Overview"].route)
    await page.locator(screens["Analysis Overview"].control).focus()
    // 失敗するかは、要求を受け付けた時点で決まる
    await page.evaluate(() => window.__fdReference!.control.failAlways("access.get", "unavailable"))
    await startCheck(page)
    await expect(h1(page)).toBeFocused()
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("access.get")
      await c.release({ kind: "access.get" })
    })
    await expect(page.getByTestId("analytics-access-stale")).toBeVisible()
    await expect(h1(page)).toBeFocused()
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.failAlways("access.get", null)
      c.setRolePermissions("rol_hq_viewer", ["analytics.view"])
    })
    await expect(page.getByTestId("analytics-access-stale")).toHaveCount(0)
    await ready(page)
    await expect(h1(page)).toBeFocused()
  })
})

// 検品用の画面（#/pages-foundation-recheck-return）：h1 のない Sheet の中の内容。scrollElement は渡していない
test.describe("Sheet の中の RecheckReturn", { tag: "@webkit" }, () => {
  const set = async (page: Page, state: "ready" | "checking" | "loading" | "failed") => {
    await page.evaluate((state) => window.__fdRecheckReturn!(state), state)
    await frames(page)
  }
  const openSheet = async (page: Page) => {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 600 })
    await page.goto("/#/pages-foundation-recheck-return")
    const sheet = page.locator("[data-slot=sheet-content]")
    await expect(sheet).toBeVisible()
    await expect.poll(() => sheet.evaluate((e) => e.getAnimations().length + e.getBoundingClientRect().right - innerWidth)).toBe(0)
    // Sheet は、開いた後に最初の入力欄へフォーカスを移す。その前にスクロールの位置を設定すると、ブラウザが先頭へ戻す
    await expect(page.getByRole("textbox", { name: "連絡先の名前" })).toBeFocused()
    return { scroller: page.getByTestId("recheck-scroller"), title: page.locator("[data-slot=sheet-title]"), input: page.getByRole("textbox", { name: "契約の名前" }) }
  }

  test("the title of the Sheet takes the focus, and the cursor and the place in the Sheet return after the check", async ({ page }) => {
    const { scroller, title, input } = await openSheet(page)
    await input.focus()
    await input.evaluate((e) => (e as HTMLInputElement).setSelectionRange(2, 4))
    await scroller.evaluate((e) => (e.scrollTop = 480))
    await frames(page)
    const top = (await input.boundingBox())!.y
    await set(page, "checking")
    await expect(title).toBeFocused()
    expect(await scroller.evaluate((e) => e.scrollTop), "the content of the check is short").toBe(0)
    await set(page, "ready")
    await expect(input).toBeFocused()
    expect(await input.evaluate((e) => [(e as HTMLInputElement).selectionStart, (e as HTMLInputElement).selectionEnd])).toEqual([2, 4])
    expect(Math.abs((await input.boundingBox())!.y - top)).toBeLessThanOrEqual(1)
  })

  test("when a second check starts before the content returns, the focus and the place still return", async ({ page }) => {
    const { scroller, title, input } = await openSheet(page)
    await input.focus()
    await scroller.evaluate((e) => (e.scrollTop = 480))
    await frames(page)
    const top = (await input.boundingBox())!.y
    for (const state of ["checking", "loading", "checking", "loading"] as const) {
      await set(page, state)
      await expect(title).toBeFocused()
    }
    await set(page, "ready")
    await expect(input).toBeFocused()
    expect(Math.abs((await input.boundingBox())!.y - top)).toBeLessThanOrEqual(1)
  })

  test("a press without pointer, key or focus events during the check keeps the focus on the title and does not move the page", async ({ page }) => {
    const { scroller, title, input } = await openSheet(page)
    await input.focus()
    await scroller.evaluate((e) => (e.scrollTop = 480))
    await frames(page)
    await set(page, "checking")
    await expect(title).toBeFocused()
    await title.evaluate((e) => (e as HTMLElement).click())
    await set(page, "ready")
    await frames(page)
    await expect(title).toBeFocused()
    expect(await scroller.evaluate((e) => e.scrollTop)).toBe(0)
  })

  test("a control that the reader chooses between two checks replaces the first one: when it does not exist any more, the focus stays on the title", async ({ page }) => {
    const { title, input } = await openSheet(page)
    await input.focus()
    await set(page, "checking")
    await set(page, "loading")
    const other = page.getByRole("button", { name: "読み込みの詳細" })
    await other.focus()
    await expect(other).toBeFocused()
    await set(page, "checking")
    await expect(title).toBeFocused()
    await set(page, "ready")
    await frames(page)
    await expect(title).toBeFocused()
  })

  test("in the second of two sections with the same title, the reader sees the same place after the check", async ({ page }) => {
    const { scroller } = await openSheet(page)
    // 見える範囲を 1 つの領域（480px）より低くし、上端を 2 番目の「担当」の中に置く
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 400 })
    const last = page.getByRole("textbox", { name: "担当の名前" }).last()
    await scroller.evaluate((e) => (e.scrollTop = e.scrollHeight - e.clientHeight - 20))
    await frames(page)
    expect(await last.evaluate((e) => e.closest("section")!.getBoundingClientRect().top - e.closest("[data-testid=recheck-scroller]")!.getBoundingClientRect().top)).toBeLessThan(0)
    const top = (await last.boundingBox())!.y
    await set(page, "checking")
    await set(page, "loading")
    await set(page, "ready")
    expect(Math.abs((await last.boundingBox())!.y - top)).toBeLessThanOrEqual(1)
  })

  test("after a check that fails, the title of the Sheet keeps the focus and the place still returns", async ({ page }) => {
    const { title, input } = await openSheet(page)
    await input.focus()
    // 見える範囲の上端が、1 番目の領域の下端と 2 番目の領域の間の余白にある
    const top = await input.evaluate((e) => {
      const scroller = e.closest<HTMLElement>("[data-testid=recheck-scroller]")!
      const next = e.closest("section")!
      scroller.scrollTop += next.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 10
      const gap = scroller.getBoundingClientRect().top - next.previousElementSibling!.getBoundingClientRect().bottom
      if (gap <= 1) throw new Error(`the top edge is not between the sections: ${gap}`)
      return e.getBoundingClientRect().y
    })
    await frames(page)
    await set(page, "checking")
    await set(page, "failed")
    await expect(title).toBeFocused()
    await set(page, "ready")
    await expect(title).toBeFocused()
    expect(Math.abs((await input.boundingBox())!.y - top)).toBeLessThanOrEqual(1)
  })
})

// 検品用の画面（#/pages-foundation-recheck-return-dialog）：root はページ全体。再確認の操作だけが、h1 を含まない Dialog の中にある。
// 押す操作は、入力のイベントを送らずに実行する（WebKit のポインターの操作と同じく、押したボタンはフォーカスを受けない）
test.describe("知らせを示している間に押した要素", { tag: "@webkit" }, () => {
  const openFailed = async (page: Page) => {
    await page.goto("/#/pages-foundation-recheck-return-dialog")
    await expect(h1(page)).toBeVisible()
    await page.evaluate(() => window.__fdRecheckReturn!("failed"))
    const retry = page.getByRole("button", { name: "権限を再確認" })
    await expect(retry).toBeVisible()
    return retry
  }

  test("a control that removed itself before the notice went away does not move the focus from the element around it", async ({ page }) => {
    const retry = await openFailed(page)
    const main = page.locator("main")
    await main.focus()
    const filter = page.getByRole("button", { name: "条件を外す" })
    await filter.evaluate((e) => (e as HTMLElement).click())
    await expect(filter).toHaveCount(0)
    await expect(main).toBeFocused()
    // 利用者が再確認の操作を押さずに、確認に成功する
    await page.evaluate(() => window.__fdRecheckReturn!("ready"))
    await expect(retry).toHaveCount(0)
    await frames(page)
    await expect(main).toBeFocused()
  })

  for (const focused of ["the dialog", "the retry"] as const)
    test(`a retry in a dialog that does not contain the page, with the focus on ${focused}, does not move the focus to the heading behind it`, async ({ page }) => {
      const retry = await openFailed(page)
      const dialog = page.getByRole("dialog")
      await (focused === "the dialog" ? dialog : retry).focus()
      await retry.evaluate((e) => (e as HTMLElement).click())
      await expect(retry).toHaveCount(0)
      await frames(page)
      await expect(h1(page)).not.toBeFocused()
      if (focused === "the dialog") await expect(dialog).toBeFocused()
    })
})

// 検品用の画面（#/pages-foundation-recheck-return-rows）：どの行にも「詳細」がある。確認の間に行が変わった場合に、別の行の「詳細」へ
// フォーカスを移すと、次の Enter が別の記録に対する操作になる。同じ操作と確かめられる場合だけ戻し、それ以外は h1 に置く
test.describe("同じ名前の操作がある行の、フォーカス", { tag: "@webkit" }, () => {
  const all = ["A", "B", "C", "D", "E"]
  const changes: [string, string[], string[], "C" | "h1"][] = [
    ["the rows did not change", all, all, "C"],
    ["another row was removed", all, ["B", "C", "D", "E"], "C"],
    ["a row was added above", all, ["X", ...all], "C"],
    ["the row was removed", all, ["A", "B", "D", "E"], "h1"],
    ["the row was replaced and the number is the same", all, ["A", "B", "X", "D", "E"], "h1"],
    ["the only row was replaced", ["C"], ["X"], "h1"],
  ]
  const check = async (page: Page, before: object, after: object) => {
    const set = async (state: "ready" | "checking") => {
      await page.evaluate((state) => window.__fdRecheckReturn!(state), state)
      await frames(page)
    }
    const rows = (rows: object) => page.evaluate((rows) => window.__fdRecheckRows!(rows as never), rows)
    await rows(before)
    const control = page.locator("[data-name=C] button")
    await control.focus()
    await expect(control).toBeFocused()
    await set("checking")
    await expect(h1(page)).toBeFocused()
    await rows(after)
    await set("ready")
    return page.evaluate(() => document.activeElement!.closest<HTMLElement>("[data-name]")?.dataset.name ?? document.activeElement!.tagName.toLowerCase())
  }
  const open = async (page: Page) => {
    await page.goto("/#/pages-foundation-recheck-return-rows")
    await expect(h1(page)).toBeVisible()
  }

  for (const kept of [false, true])
    test(`focus returns only to the control of the same row, when the rows are ${kept ? "hidden and React uses their elements for other rows" : "removed and built again"}`, async ({ page }) => {
      await open(page)
      const result: Record<string, string> = {}
      const expected: Record<string, string> = {}
      for (const identity of ["id", "text"] as const)
        for (const [name, before, after, row] of changes) {
          // data-row-id がある行は、行の文字が変わっても、同じ行とする
          result[`${identity}: ${name}`] = await check(page, { names: before, identity, kept }, { names: after, identity, kept, note: identity === "id" ? "（更新）" : undefined })
          expected[`${identity}: ${name}`] = row
        }
      expect(result).toEqual(expected)
    })

  test("focus stays on the heading when nothing identifies the row", async ({ page }) => {
    await open(page)
    expect(await check(page, { names: all, identity: "none", kept: false }, { names: all, identity: "none", kept: false })).toBe("h1")
  })
})

// 検品用の画面（#/pages-foundation-recheck-return-fields）：Base UI の Field は、入力欄の名前と id を、文書に入った後の effect で付ける。
// 修正の前（188f1690）：内容が戻った時点では名前がなく、同じ操作と確かめられないため、フォーカスが h1 に残った
test.describe("作り直した入力欄のフォーカス", { tag: "@webkit" }, () => {
  const set = async (page: Page, state: "ready" | "checking") => {
    await page.evaluate((state) => window.__fdRecheckReturn!(state), state)
    await frames(page)
  }
  const openFields = async (page: Page) => {
    await page.goto("/#/pages-foundation-recheck-return-fields")
    await expect(h1(page)).toBeVisible()
  }

  test("focus and the cursor return to an input in a Field", async ({ page }) => {
    await openFields(page)
    const input = page.getByRole("textbox", { name: "会社名" })
    await input.focus()
    await input.evaluate((e) => (e as HTMLInputElement).setSelectionRange(2, 4))
    await set(page, "checking")
    await expect(input).toHaveCount(0)
    await expect(h1(page)).toBeFocused()
    await set(page, "ready")
    await expect(input).toBeFocused()
    expect(await input.evaluate((e) => [(e as HTMLInputElement).selectionStart, (e as HTMLInputElement).selectionEnd])).toEqual([2, 4])
  })

  test("focus returns to the Select of the same name when another one has the same value", async ({ page }) => {
    await openFields(page)
    const select = page.getByRole("combobox", { name: "状態" })
    await select.focus()
    await set(page, "checking")
    await expect(h1(page)).toBeFocused()
    await set(page, "ready")
    await expect(select).toBeFocused()
  })

  // 文書がスクロールし、その中の要素（overflow-y: auto）の内容が 35px だけはみ出している
  test("without scrollElement, the page returns to its place when an element inside it could scroll a little", async ({ page }) => {
    await openFields(page)
    await page.addStyleTag({ content: "main:has([data-slot=field]) { min-height: 3000px }" })
    await page.locator("main").evaluate((main) => {
      const wrapper = main.parentElement!
      wrapper.style.cssText = `overflow-y: auto; min-height: 0; max-height: ${main.getBoundingClientRect().height - 35}px`
      window.scrollTo(0, 900)
    })
    await frames(page)
    const top = () => page.evaluate(() => [Math.round(window.scrollY), document.querySelector("main")!.parentElement!.scrollTop])
    expect(await top()).toEqual([900, 0])
    await set(page, "checking")
    expect((await top())[0], "the content of the check is short").toBe(0)
    await set(page, "ready")
    expect(await top()).toEqual([900, 0])
  })

  test("a press right after the content returns keeps the focus on the heading", async ({ page }) => {
    await openFields(page)
    await page.getByRole("combobox", { name: "状態" }).focus()
    await set(page, "checking")
    await expect(h1(page)).toBeFocused()
    // 内容が文書に入った直後（次の描画の前）に、入力のイベントを送らずに押す
    await page.evaluate(() => {
      new MutationObserver((_, observer) => {
        if (!document.querySelector("main [role=combobox]")) return
        observer.disconnect()
        if (document.activeElement === document.querySelector("main h1")) document.querySelector<HTMLElement>("main h1")!.click()
      }).observe(document.querySelector("main")!, { childList: true, subtree: true })
    })
    await set(page, "ready")
    await page.waitForTimeout(200)
    await expect(h1(page)).toBeFocused()
  })
})

// 横にスクロールする表の、横の位置。確認の間に表を作り直すか、読み込み中の表の範囲が狭いと、ブラウザは横の位置を保てない。
// 修正の前（5e822de1）：0px に戻り、フォーカスのある操作が、表の見える範囲の外にあった
test.describe("表の横の位置", { tag: "@webkit" }, () => {
  const set = async (page: Page, state: "ready" | "checking" | "loading" | "failed" | "fewer") => {
    await page.evaluate((state) => window.__fdRecheckReturn!(state), state)
    await frames(page)
  }
  const tables = (page: Page) => page.locator("main [data-slot=table-container]")
  const lefts = (page: Page) => tables(page).evaluateAll((all) => all.map((e) => Math.round(e.scrollLeft)))
  /** 2 番目の表と、領域の外の 3 番目の表（確認の間は hidden で隠す）を、横にスクロールする */
  const openTables = async (page: Page) => {
    await page.goto("/#/pages-foundation-recheck-return-table")
    await expect(tables(page)).toHaveCount(3)
    await tables(page).nth(1).evaluate((e) => (e.scrollLeft = 500))
    await tables(page).nth(2).evaluate((e) => (e.scrollLeft = 300))
    await frames(page)
    expect(await lefts(page)).toEqual([0, 500, 300])
  }

  test("after a check that succeeds, each table shows the same columns as before, also when nothing is focused", async ({ page }) => {
    await openTables(page)
    await set(page, "checking")
    await expect(tables(page).filter({ visible: true })).toHaveCount(0)
    await set(page, "loading")
    expect(await tables(page).nth(1).evaluate((e) => e.scrollWidth - e.clientWidth), "the range is small while the rows load").toBeLessThan(100)
    await set(page, "ready")
    expect(await lefts(page)).toEqual([0, 500, 300])
  })

  test("after a check that succeeds, the focused control in a table is in view again", async ({ page }) => {
    await openTables(page)
    const control = page.getByRole("button", { name: "担当を開く" })
    await tables(page).nth(1).evaluate((e) => (e.scrollLeft = e.scrollWidth))
    await control.evaluate((e) => (e as HTMLElement).focus({ preventScroll: true }))
    await frames(page)
    const before = (await control.boundingBox())!.x
    await set(page, "checking")
    await expect(h1(page)).toBeFocused()
    await set(page, "loading")
    await set(page, "ready")
    await expect(control).toBeFocused()
    expect(Math.abs((await control.boundingBox())!.x - before)).toBeLessThanOrEqual(1)
  })

  test("after a notice, each table shows the same columns as before", async ({ page }) => {
    await openTables(page)
    for (const state of ["checking", "failed", "loading", "ready"] as const) await set(page, state)
    expect(await lefts(page)).toEqual([0, 500, 300])
  })

  test("a table does not move when the reader acts during the check", async ({ page }) => {
    await openTables(page)
    await set(page, "checking")
    await page.keyboard.press("Shift")
    await set(page, "loading")
    await set(page, "ready")
    // 3 番目の表は外していないため、ブラウザが自分で位置を保つ
    expect((await lefts(page)).slice(0, 2)).toEqual([0, 0])
  })

  // 3 番目の表は、領域の表の数が変わっても、自分の位置へ戻る
  test("another table does not take the position of a table that no longer exists", async ({ page }) => {
    await openTables(page)
    await set(page, "checking")
    await set(page, "loading")
    await set(page, "fewer")
    expect(await lefts(page)).toEqual([0, 300])
  })

  // 390px で、横にスクロールできる領域（表とグラフ）を、すべて端までスクロールする
  for (const [name, s] of Object.entries(screens))
    test(`${name}: on a phone, the areas that scroll sideways show the same columns after a check that succeeds`, async ({ page }) => {
      await open(page, s.route)
      await page.setViewportSize({ width: 390, height: 800 })
      await ready(page)
      const positions = () =>
        page.locator("main").evaluate((main) =>
          [...main.querySelectorAll("section *")].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth - e.clientWidth > 1).map((e) => Math.round(e.scrollLeft))
        )
      await page.locator("main").evaluate((main) => {
        for (const e of main.querySelectorAll("section *")) if (/auto|scroll/.test(getComputedStyle(e).overflowX)) e.scrollLeft = e.scrollWidth
      })
      await frames(page)
      const before = await positions()
      // 5 つの画面のどれにも、390px で横にスクロールする領域がある
      expect(Math.max(...before)).toBeGreaterThan(0)
      await startCheck(page)
      await finishCheck(page)
      expect(await positions()).toEqual(before)
    })
})
