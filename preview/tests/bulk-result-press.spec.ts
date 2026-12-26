import { expect, test, type BrowserContext, type Page, type TestInfo } from "@playwright/test"

import { collectPageErrors } from "./page-errors"
import { hold as holdPi, listReady, openApp, pi, release as releasePi, requests as piRequests, row, setConfig } from "./patterns-integration-helpers"

// 一括操作の結果（BulkResultAlert）の中のボタンの押下。照会の応答と接続の変化は、利用者が何もしなくても届く。
// 応答を保留し、押し下げと離す操作の間（または離した後）に解放して、順序を固定する。
// 確かめること：押し始めたボタンだけが動く。頼まれていない変更の要求を送らない。「結果を閉じる」は、押している間に何が届いても閉じる。
collectPageErrors(test)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any
type Locale = "ja" | "en"
const CHECK = /^(状態を確認|Check status)$/
const CLOSE = /^(結果を閉じる|Close results)$/
const RETRY = /再試行$|^Retry .* that failed$/
const alertOf = (page: Page) => page.locator("[data-slot=bulk-result]")
const button = (page: Page, name: RegExp) => alertOf(page).getByRole("button", { name })
const control = (page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(([f, a]) => (window as Any).__fdReference.control[f as string](...(a as unknown[])), [fn, args] as const) as Promise<Any>
const count = async (page: Page, kind: string) => ((await control(page, "requests", kind)) as unknown[]).length

type Scene = {
  open: (page: Page, options: { locale?: Locale; applied: boolean; failed: boolean }) => Promise<void>
  /** 照会の応答を保留する、解放する */
  holdCheck: (page: Page) => Promise<unknown>
  answer: (page: Page) => Promise<unknown>
  /** 変更の要求の数 */
  sent: (page: Page) => Promise<number>
  checks: (page: Page) => Promise<number>
}
const reference = async (page: Page, hash: string, locale: Locale = "ja") => {
  await page.goto(`/?locale=${locale}#/${hash}`)
  await page.waitForFunction(() => (window as Any).__fdReference !== undefined)
}
const heldReference = (kind: string) => ({
  holdCheck: (page: Page) => control(page, "hold", kind),
  answer: async (page: Page) => {
    await control(page, "unhold", kind)
    expect(await control(page, "release", { kind })).toBeGreaterThan(0)
  },
  checks: (page: Page) => count(page, kind),
})

const scenes: Record<"Data List" | "Member Management" | "integration example", Scene> = {
  "Data List": {
    ...heldReference("customers.states"),
    sent: (page) => count(page, "customers.bulk"),
    open: async (page, { locale, applied, failed }) => {
      await reference(page, "pages-data-list", locale)
      await expect(page.getByTestId("data-list-count")).toHaveText(/\d/)
      const ids = await page.locator("[data-slot=data-table] tbody tr[data-row-id]").evaluateAll((rows) => rows.slice(0, 3).map((r) => r.getAttribute("data-row-id")!))
      await page.evaluate(([ids, applied, failed]) => {
        const customers = (window as Any).__fdReference.control.customers
        customers.settings.unknownApplied = applied
        if (failed) customers.setItemOutcome((ids as string[])[0], "failed")
        customers.setItemOutcome((ids as string[])[1], "unknown")
      }, [ids, applied, failed] as const)
      for (let i = 0; i < 3; i++) await page.locator("[data-slot=data-table] tbody [role=checkbox]").nth(i).click()
      await page.getByTestId("data-list-bulk-archive").click()
      await page.getByRole("alertdialog").getByRole("button").filter({ hasText: /3/ }).click()
    },
  },
  "Member Management": {
    ...heldReference("operations.status"),
    sent: (page) => count(page, "members.bulk-change-role"),
    // 結果が不明な人だけの結果になる
    open: async (page, { locale, applied }) => {
      await reference(page, "pages-member-management", locale)
      await expect(page.getByTestId("members-count")).toHaveText(/\d/)
      for (const name of locale === "en" ? ["Ken Takahashi", "Misaki Tanaka"] : ["高橋 健", "田中 美咲"]) await page.getByTestId("members-list").getByRole("row").filter({ hasText: name }).getByRole("checkbox").check()
      await page.getByTestId("members-bulk-role").click()
      await page.getByTestId("members-bulk-role-rol_hq_viewer").click({ scroll: "none" })
      await control(page, "failNext", "members.bulk-change-role", applied ? "network-after" : "network-before")
      await page.getByTestId("members-bulk-confirm").getByRole("button").filter({ hasText: /2/ }).click()
    },
  },
  "integration example": {
    holdCheck: (page) => holdPi(page, "lookup"),
    answer: async (page) => {
      await holdPi(page, "lookup", false)
      expect(await releasePi(page, { kind: "lookup" })).toBeGreaterThan(0)
    },
    sent: async (page) => (await piRequests(page, "bulk")).length,
    checks: async (page) => (await piRequests(page, "lookup")).length,
    open: async (page, { applied, failed }) => {
      await openApp(page, { route: "page=customers" })
      await listReady(page)
      await setConfig(page, { bulkOutcomes: { ...(failed && { c02: "failed" }), c03: "unknown" }, unknownApplied: applied })
      for (const [id, company] of [["c01", "株式会社アオバ商事"], ["c02", "株式会社イズミ製作所"], ["c03", "株式会社ウミネコ運輸"]]) {
        await pi(page, "setSelected", id, true)
        await expect(row(page, company).getByRole("checkbox")).toBeChecked()
      }
      await page.getByTestId("customers-bar").getByRole("button", { name: "停止にする" }).click()
      await page.getByRole("alertdialog").getByRole("button", { name: "3件を停止にする" }).click()
    },
  },
}

/** 結果が現れ、確認の Dialog が閉じ、一覧の取得し直しが終わるまで待つ */
async function settled(page: Page) {
  await expect(alertOf(page)).toBeVisible()
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(page.locator("[data-slot=data-table-selection-disabled]")).toHaveCount(0)
}
/** ボタンの名前、位置、大きさ、止まっているか。位置は小数を丸める */
const layout = (page: Page) =>
  alertOf(page).getByRole("button").evaluateAll((all) =>
    all.map((b) => {
      const r = b.getBoundingClientRect()
      return { name: b.getAttribute("aria-label") ?? b.textContent!, box: [r.x, r.y, r.width, r.height].map(Math.round) }
    })
  )
const boxes = async (page: Page) => (await layout(page)).map((b) => b.box)
/** 応答の後の描画（すべて完了した場合は結果がなくなる） */
const resolved = (page: Page) => expect(button(page, CHECK)).toHaveAttribute("aria-disabled", "true")

/** 押し下げと離す操作。mobile は実際のタッチ（CDP）。WebKit のタッチは保持できないため、マウスで押す */
async function pointer(page: Page, info: TestInfo, name: RegExp) {
  await button(page, name).evaluate((b) => b.scrollIntoView({ block: "center", behavior: "instant" }))
  const box = (await button(page, name).boundingBox())!
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  if (info.project.name === "mobile") {
    const cdp = await page.context().newCDPSession(page)
    return {
      down: () => cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] }),
      up: () => cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }),
    }
  }
  await page.mouse.move(at.x, at.y)
  return { down: () => page.mouse.down(), up: () => page.mouse.up() }
}
/** 最後の押下の click の処理が終わったことを確かめる：click が届かない場合があるため、離した後の時間で待つ */
const afterPress = (page: Page) => wait(page, 300)
const wait = (page: Page, ms: number) => page.evaluate((ms) => new Promise((done) => setTimeout(() => requestAnimationFrame(() => done(null)), ms)), ms)

for (const [name, scene] of Object.entries(scenes)) {
  test.describe(`bulk result, ${name}: the answer to the status check arrives during a press`, () => {
    test("a press on the close button closes the result @webkit", async ({ page }, info) => {
      await scene.open(page, { applied: false, failed: true })
      await settled(page)
      await scene.holdCheck(page)
      await button(page, CHECK).click()
      const press = await pointer(page, info, CLOSE)
      const sent = await scene.sent(page)
      await press.down()
      await scene.answer(page)
      await expect(alertOf(page)).not.toContainText("結果が不明")
      await press.up()
      await expect(alertOf(page)).toHaveCount(0)
      expect(await scene.sent(page)).toBe(sent)
    })

    test("a second press on the check button sends nothing @webkit", async ({ page }, info) => {
      await scene.open(page, { applied: false, failed: false })
      await settled(page)
      await scene.holdCheck(page)
      await button(page, CHECK).click()
      const press = await pointer(page, info, CHECK)
      const [sent, checks] = [await scene.sent(page), await scene.checks(page)]
      await press.down()
      await scene.answer(page)
      await expect(button(page, RETRY)).toBeVisible()
      await press.up()
      await afterPress(page)
      expect([await scene.sent(page), await scene.checks(page)]).toEqual([sent, checks])
      await expect(alertOf(page)).toBeVisible()
    })

    test("a press on the old place of each button just after the answer acts on no other button @webkit", async ({ page }, info) => {
      await scene.open(page, { applied: false, failed: true })
      await settled(page)
      await scene.holdCheck(page)
      await button(page, CHECK).click()
      const sent = await scene.sent(page)
      const check = await pointer(page, info, CHECK)
      await scene.answer(page)
      await expect(alertOf(page)).not.toContainText("結果が不明")
      await check.down()
      await check.up()
      await afterPress(page)
      expect(await scene.sent(page)).toBe(sent)
      await expect(alertOf(page)).toBeVisible()
    })
  })
}

for (const name of ["Data List", "integration example"] as const) {
  const scene = scenes[name]
  test(`bulk result, ${name}: a retry pressed for one row does not retry two rows, and works after the new number was shown @webkit`, async ({ page }, info) => {
    await scene.open(page, { applied: false, failed: true })
    await settled(page)
    await scene.holdCheck(page)
    await button(page, CHECK).click()
    const press = await pointer(page, info, RETRY)
    const sent = await scene.sent(page)
    await press.down()
    await scene.answer(page)
    await expect(button(page, RETRY)).toHaveText("失敗した 2件を再試行")
    // 止めておく時間が終わるまで押し続けても、押し始めたときの件数と違うため動かない
    await expect(button(page, RETRY)).toHaveAttribute("aria-disabled", "false")
    await press.up()
    await afterPress(page)
    expect(await scene.sent(page)).toBe(sent)
    await button(page, RETRY).click()
    await expect.poll(() => scene.sent(page)).toBe(sent + 1)
  })

  // 接続が切れると、変更の操作は許可されない（onRetryFailed を渡さない）。戻ると許可される
  for (const target of [CHECK, CLOSE]) {
    test(`bulk result, ${name}: the connection is lost and returns during a press on ${target.source} @webkit`, async ({ page, context }, info) => {
      const online = (on: boolean) => (name === "Data List" ? control(page, "setConnection", on) : context.setOffline(!on))
      await scene.open(page, { applied: true, failed: true })
      await settled(page)
      const press = await pointer(page, info, target)
      const before = await boxes(page)
      const [sent, checks] = [await scene.sent(page), await scene.checks(page)]
      await expect(button(page, RETRY)).toHaveAttribute("aria-disabled", "false")
      await online(false)
      await expect(button(page, RETRY)).toHaveAttribute("aria-disabled", "true")
      expect(await boxes(page), "offline").toEqual(before)
      await press.down()
      await online(true)
      await expect(button(page, RETRY)).toHaveAttribute("aria-disabled", "false")
      expect(await boxes(page), "online").toEqual(before)
      await press.up()
      if (target === CLOSE) await expect(alertOf(page)).toHaveCount(0)
      else await expect.poll(() => scene.checks(page)).toBe(checks + 1)
      expect(await scene.sent(page)).toBe(sent)
    })
  }
}

test("bulk result, Data Browsing: a press on the close button closes the result when the list was loaded again @webkit", async ({ page }, info) => {
  await page.goto("/#/browsing-app?page=customers")
  const rows = page.locator("[data-testid=app-list] tbody tr[data-row-id]")
  await expect(rows.first()).toBeVisible()
  await page.evaluate(() => ((window as Any).__fdBrowseServer.bulkMode = "unknown"))
  for (let i = 0; i < 4; i++) await rows.nth(i).getByRole("checkbox").click()
  await page.getByTestId("app-list-bulk-owner").click()
  await page.getByRole("menuitem", { name: "田中 翔" }).click({ scroll: "none" })
  await settled(page)
  await page.evaluate(() => ((window as Any).__fdBrowseServer.hold.list = true))
  await button(page, CHECK).click()
  const press = await pointer(page, info, CLOSE)
  const before = await boxes(page)
  await press.down()
  await page.evaluate(() => {
    const server = (window as Any).__fdBrowseServer
    server.hold.list = false
    return server.release({ kind: "list" })
  })
  await afterPress(page)
  expect(await boxes(page)).toEqual(before)
  await press.up()
  await expect(alertOf(page)).toHaveCount(0)
})

const looks = (["ja", "en"] as const).flatMap((locale) => (["100%", "125%"] as const).map((size) => ({ locale, size })))
for (const { locale, size } of looks) {
  for (const name of ["Data List", "Member Management"] as const) {
    test(`bulk result, ${name} (${locale}, text size ${size}): no button moves from the check to the answer, at any width @webkit`, async ({ page }) => {
      const scene = scenes[name]
      const widths = [1280, 768, 412, 390, 360, 320]
      const measure = async () => {
        const all: Record<string, number[][]> = {}
        for (const width of widths) {
          await page.setViewportSize({ width, height: 900 })
          // 結果の左上からの位置で比べる（結果の上の内容は、この検品の対象ではない）
          await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
          all[width] = await alertOf(page).evaluate((alert, names) => {
            const o = alert.getBoundingClientRect()
            const shown = [...alert.querySelectorAll("button")].filter((b) => names.some((n) => new RegExp(n).test(b.getAttribute("aria-label") ?? b.textContent!)))
            return shown.map((b) => b.getBoundingClientRect()).map((r) => [r.x - o.x, r.y - o.y, r.width, r.height].map(Math.round))
          }, [CLOSE.source, CHECK.source])
        }
        return all
      }
      await scene.open(page, { locale, applied: false, failed: true })
      await settled(page)
      await scene.holdCheck(page)
      await page.evaluate((s) => (document.documentElement.style.fontSize = s), size)
      const before = await measure()
      await button(page, CHECK).click()
      await expect(button(page, CHECK)).toHaveAttribute("aria-busy", "true")
      expect(await measure(), "during the check").toEqual(before)
      await scene.answer(page)
      await resolved(page)
      await expect(button(page, RETRY)).toHaveAttribute("aria-disabled", "false")
      expect(await measure(), "after the check").toEqual(before)
    })
  }
}

// ---------------------------------------------------------------- 障害そのもの（押下が失われる、押していない操作が動く）
// この組は、ボタンの名前、要求の数、結果が残っているかだけで確かめる。属性（aria-disabled など）と並びは、上と下の検品で確かめる。
// 結果のボタンを直す前（main 847a7693）では、属性ではなく、押下の結果で失敗する。
test.describe("bulk result, the fault itself", () => {
  /** 押せる再試行（止まっているものと、外されたものを除く） */
  const usableRetry = (page: Page) => alertOf(page).getByRole("button", { name: RETRY, disabled: false })
  const connection = (page: Page, context: BrowserContext, name: string, on: boolean) => (name === "Data List" ? control(page, "setConnection", on) : context.setOffline(!on))
  for (const name of ["Data List", "integration example"] as const) {
    const scene = scenes[name]
    for (const [when, during] of [["is lost", false], ["returns", true]] as const) {
      test(`${name}: the connection ${when} during a press on the close button; the result closes @webkit`, async ({ page, context }, info) => {
        await scene.open(page, { applied: true, failed: true })
        await settled(page)
        await expect(usableRetry(page)).toHaveCount(1)
        if (during) {
          await connection(page, context, name, false)
          await expect(usableRetry(page)).toHaveCount(0)
        }
        const press = await pointer(page, info, CLOSE)
        const sent = await scene.sent(page)
        await press.down()
        await connection(page, context, name, during)
        await expect(usableRetry(page)).toHaveCount(during ? 1 : 0)
        await press.up()
        await expect(alertOf(page)).toHaveCount(0)
        expect(await scene.sent(page)).toBe(sent)
      })
    }

    test(`${name}: a press at the place of the check button just after the connection returned retries nothing @webkit`, async ({ page, context }, info) => {
      await scene.open(page, { applied: true, failed: true })
      await settled(page)
      await connection(page, context, name, false)
      await expect(usableRetry(page)).toHaveCount(0)
      const press = await pointer(page, info, CHECK)
      const [sent, checks] = [await scene.sent(page), await scene.checks(page)]
      await connection(page, context, name, true)
      await expect(usableRetry(page)).toHaveCount(1)
      await press.down()
      await press.up()
      await expect.poll(async () => ({ retries: (await scene.sent(page)) - sent, checks: (await scene.checks(page)) - checks })).toEqual({ retries: 0, checks: 1 })
    })
  }
})

for (const name of ["Data List", "integration example"] as const) {
  test(`bulk result, ${name}: when the check finds every row completed, the focus goes to the first row, not to the page @webkit`, async ({ page }) => {
    await scenes[name].open(page, { applied: true, failed: false })
    await settled(page)
    await button(page, CHECK).focus()
    await page.keyboard.press("Enter")
    await expect(alertOf(page)).toHaveCount(0)
    await expect(page.locator("[data-slot=data-table-row-trigger]").first()).toBeFocused()
  })
}

for (const name of ["Data List", "integration example"] as const) {
  test(`bulk result, ${name}: when the check finds every row completed after the reader left the result, the focus does not move @webkit`, async ({ page }) => {
    const scene = scenes[name]
    await scene.open(page, { applied: true, failed: false })
    await settled(page)
    await scene.holdCheck(page)
    await button(page, CHECK).click()
    // 結果が現れた後の 1 秒間は、失われたフォーカスを結果に戻す。その後に、利用者が結果の外を押した
    await wait(page, 1100)
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await scene.answer(page)
    await expect(alertOf(page)).toHaveCount(0)
    // フォーカスを移す処理は、1 秒以内に終わる
    await wait(page, 1100)
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
  })
}

test("bulk result, keyboard: the focus stays on the check button, the Tab key follows the visible order, and a held key sends nothing @webkit", async ({ page }, info) => {
  const scene = scenes["Data List"]
  await scene.open(page, { applied: false, failed: true })
  await settled(page)
  const sent = await scene.sent(page)
  await scene.holdCheck(page)
  await button(page, CHECK).focus()
  await page.keyboard.press("Enter")
  await expect(button(page, CHECK)).toHaveAttribute("aria-busy", "true")
  await expect(button(page, CHECK)).toBeFocused()
  // 止まっている再試行で Space を押し始め、押せるようになってから離す
  await button(page, RETRY).focus()
  await page.keyboard.down("Space")
  await scene.answer(page)
  await expect(button(page, RETRY)).toHaveText("失敗した 2件を再試行")
  await expect(button(page, RETRY)).toHaveAttribute("aria-disabled", "false")
  await page.keyboard.up("Space")
  await afterPress(page)
  expect(await scene.sent(page)).toBe(sent)
  await expect(button(page, CHECK)).toHaveAttribute("aria-disabled", "true")
  // 見える順序：右上の閉じるボタン、状態を確認、再試行。Safari の Tab は既定でボタンに移らないため、WebKit では順序を DOM で確かめる
  expect((await layout(page)).map((b) => b.name)).toEqual(["結果を閉じる", "状態を確認", "失敗した 2件を再試行"])
  if (!info.project.name.startsWith("webkit")) {
    await button(page, CLOSE).focus()
    await page.keyboard.press("Tab")
    await expect(button(page, CHECK)).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(button(page, RETRY)).toBeFocused()
  }
  // 押し続けた Enter は、1 回だけ送る。結果が再び失敗しても、押し続けている間は次を送らない
  const id = await page.locator("[data-slot=data-table] tbody tr[data-row-id]").first().getAttribute("data-row-id")
  await page.evaluate((id) => (window as Any).__fdReference.control.customers.setItemOutcome(id, "failed"), id)
  await button(page, RETRY).focus()
  await page.keyboard.down("Enter")
  await expect.poll(() => scene.sent(page)).toBe(sent + 1)
  await expect(button(page, RETRY)).toHaveText("失敗した 1件を再試行")
  await expect(button(page, RETRY)).toHaveAttribute("aria-disabled", "false")
  await button(page, RETRY).focus()
  await page.keyboard.down("Enter")
  await afterPress(page)
  expect(await scene.sent(page)).toBe(sent + 1)
  await page.keyboard.up("Enter")
})

// ---------------------------------------------------------------- 値だけで作る結果（preview/src/ssr/bulk-result-harness.tsx）
test.describe("bulk result, values given by the product", () => {
  const set = (page: Page, options: Record<string, unknown>) => page.evaluate((o) => (window as Any).__bulkResult.set(o), options)
  const calls = (page: Page) => page.evaluate(() => ({ ...(window as Any).__bulkResult.calls })) as Promise<{ retry: number; check: number; dismiss: number }>
  const none = { retry: 0, check: 0, dismiss: 0 }
  const enabled = (page: Page, name: RegExp) => expect(button(page, name)).toHaveAttribute("aria-disabled", "false")
  const stopped = (page: Page, name: RegExp) => expect(button(page, name)).toHaveAttribute("aria-disabled", "true")
  /** ページの時計を止める。以後は run で進めた分だけ時間が過ぎるため、結果の置き換えと押下の間の実際の時間は、結果に影響しない */
  const stopClock = async (page: Page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000)
  const run = (page: Page, ms: number) => page.clock.runFor(ms)
  async function open(page: Page, query = "") {
    await page.route("**/ssr.html*", async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, body: (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/bulk-result-harness.tsx") })
    })
    await page.goto(`/ssr.html${query}`)
    await expect(alertOf(page)).toBeVisible()
  }

  test("a function that is not given shows no button; one that is taken away stops the button in its place @webkit", async ({ page }) => {
    await open(page)
    await set(page, { action: "a", retry: false, check: false })
    await expect.poll(async () => (await layout(page)).map((b) => b.name)).toEqual(["結果を閉じる"])
    await set(page, { action: "b", retry: true, check: true })
    await expect.poll(async () => (await layout(page)).map((b) => b.name)).toEqual(["結果を閉じる", "状態を確認", "失敗した 1件を再試行"])
    await enabled(page, RETRY)
    const before = await layout(page)
    await button(page, RETRY).focus()
    await set(page, { retry: false })
    await stopped(page, RETRY)
    await expect(button(page, RETRY)).toBeFocused()
    expect(await layout(page)).toEqual(before)
    await set(page, { check: false })
    await stopped(page, CHECK)
    expect(await layout(page)).toEqual(before)
    await set(page, { retry: true, check: true })
    await enabled(page, CHECK)
    await enabled(page, RETRY)
    expect(await layout(page)).toEqual(before)
  })

  test("a button that is added later goes behind the others, and a retry without rows leaves no button in another place @webkit", async ({ page }) => {
    await open(page)
    await set(page, { action: "a", unknown: 0 })
    await expect.poll(async () => (await layout(page)).map((b) => b.name)).toEqual(["結果を閉じる", "失敗した 1件を再試行"])
    const before = await layout(page)
    // 再試行の結果が不明になった：「状態を確認」は、なくなった再試行の場所ではなく、その後ろに現れる
    await set(page, { failed: 0, fixed: 1, unknown: 1 })
    await expect(button(page, CHECK)).toBeVisible()
    await expect(button(page, RETRY)).toHaveCount(0)
    const [x, y, width] = before[1].box
    const check = (await layout(page)).find((b) => b.name === "状態を確認")!.box
    expect(check[0] >= x + width || check[1] > y).toBe(true)
    await set(page, { failed: 1, fixed: 0 })
    await expect.poll(async () => (await layout(page)).map((b) => b.name)).toEqual(["結果を閉じる", "失敗した 1件を再試行", "状態を確認"])
    expect((await layout(page)).at(-1)!.box).toEqual(check)
    // 最後の再試行がなくなった場合は、場所を残さない
    await set(page, { action: "b", unknown: 0 })
    await expect(button(page, CHECK)).toHaveCount(0)
    await set(page, { failed: 0, fixed: 1 })
    await expect(alertOf(page).locator("[data-slot=alert-action]")).toHaveCount(0)
  })

  for (const input of ["pointer", "Enter", "Space"] as const) {
    test(`a retry pressed by ${input} just after its number changed is not run, not even later @webkit`, async ({ page }, info) => {
      await page.clock.install()
      await open(page)
      await enabled(page, RETRY)
      await stopClock(page)
      const press =
        input === "pointer"
          ? await pointer(page, info, RETRY)
          : { down: () => page.keyboard.down(input), up: () => page.keyboard.up(input) }
      await button(page, RETRY).focus()
      await set(page, { failed: 2, unknown: 0 })
      // 新しい件数を示した直後に押し、すぐに離す
      await expect(button(page, RETRY)).toHaveText("失敗した 2件を再試行")
      await expect(button(page, RETRY)).toHaveAttribute("aria-disabled", "true")
      await press.down()
      await press.up()
      await run(page, 900)
      await enabled(page, RETRY)
      await expect(button(page, RETRY)).toBeFocused()
      expect(await calls(page)).toEqual(none)
      // 押せるようになった後の押下は動く
      await press.down()
      await press.up()
      await expect.poll(() => calls(page)).toEqual({ ...none, retry: 1 })
      // 止まっている間に押し始めて押し続けた押下は、押せるようになっても動かない
      await set(page, { failed: 3 })
      await expect(button(page, RETRY)).toHaveText("失敗した 3件を再試行")
      await press.down()
      await run(page, 900)
      await enabled(page, RETRY)
      if (input !== "pointer") await page.keyboard.down(input)
      await press.up()
      await run(page, 900)
      expect(await calls(page)).toEqual({ ...none, retry: 1 })
    })
  }

  // 製品が、同じ場所の結果を、別の操作の結果に置き換える。件数は同じで、文字は変わらない
  const others = [
    ["another operation", { action: "担当者の変更" }],
    ["other rows", { rows: "b" }],
    ["another value", { payload: { owner: "u2" } }],
  ] as const
  for (const [kind, other] of others) {
    for (const input of ["pointer", "Space"] as const) {
      test(`a press that began before the result was replaced (${kind}) does not act on the new result: ${input} @webkit`, async ({ page }, info) => {
        await open(page)
        await set(page, { payload: { owner: "u1" }, unknown: 0 })
        await enabled(page, RETRY)
        for (const [name, options, call] of [[RETRY, other, "retry"], [CLOSE, { action: "アーカイブ", rows: "", payload: { owner: "u1" } }, "dismiss"]] as const) {
          const start = async () => (input === "pointer" ? pointer(page, info, name) : { down: () => page.keyboard.down(input), up: () => page.keyboard.up(input) })
          const press = await start()
          await button(page, name).focus()
          await press.down()
          await set(page, options)
          // ボタンを止めておく時間（0.5 秒）が過ぎてから離しても、動かない
          await wait(page, 900)
          await press.up()
          await afterPress(page)
          expect(await calls(page), name.source).toMatchObject({ [call]: 0 })
          // 別の操作の結果では、ボタンの並びを最初から決める（使えない「状態を確認」を残さない）
          const next = await start()
          await next.down()
          await next.up()
          await expect.poll(() => calls(page), name.source).toMatchObject({ [call]: 1 })
        }
      })
    }
  }

  test("a press just after another operation has replaced the result does not act; the close button and the retry are stopped for that time @webkit", async ({ page }, info) => {
    await page.clock.install()
    await open(page)
    await set(page, { unknown: 0 })
    await enabled(page, RETRY)
    await stopClock(page)
    for (const [name, rows] of [[RETRY, "b"], [CLOSE, "c"]] as const) {
      const press = await pointer(page, info, name)
      await set(page, { rows })
      await expect(alertOf(page)).toContainText(`${rows}f-1`)
      await press.down()
      await press.up()
      await run(page, 900)
      expect(await calls(page), name.source).toEqual(none)
    }
    await set(page, { rows: "d" })
    await stopped(page, RETRY)
    await stopped(page, CLOSE)
    await run(page, 400)
    await stopped(page, RETRY)
    await stopped(page, CLOSE)
    await run(page, 500)
    await enabled(page, RETRY)
    await enabled(page, CLOSE)
  })

  // 検索条件の全件を対象にした操作。要求そのものが失敗した結果には、行がない
  const q1 = { key: "q1", excluded: ["a", "b"] }
  const failedQuery = { query: q1, requestError: "failed" }
  const replaced = [
    ["the failure of another query", failedQuery, { query: { key: "q2", excluded: ["a", "b"] } }],
    ["the failure of the same query with other excluded rows", failedQuery, { query: { key: "q1", excluded: ["a"] } }],
    ["the failure of the same query in another workspace", { ...failedQuery, scope: "w1" }, { scope: "w2" }],
    ["the same rows in another workspace", { unknown: 0, scope: "w1" }, { scope: "w2" }],
    ["another query that has a part of the same rows", { query: q1, unknown: 0, failed: 2 }, { query: { key: "q2" }, failed: 1 }],
    ["rows, after a query whose rows are not known", failedQuery, { query: null, requestError: null, unknown: 0 }],
    ["a query, after an operation on rows", { unknown: 0 }, { query: q1 }],
  ] as const
  const again = /^もう一度実行$|再試行$/
  for (const [kind, first, next] of replaced) {
    test(`a press on the retry does not act on another operation: ${kind} @webkit`, async ({ page }, info) => {
      await page.clock.install()
      await open(page)
      await stopClock(page)
      /** 別の操作の結果をはさんで、最初の結果を示し、押せるようになるまで時間を進める */
      const begin = async () => {
        await set(page, { action: "別の操作", query: null, requestError: null })
        await set(page, { action: "アーカイブ", scope: undefined, succeeded: undefined, failed: undefined, unknown: undefined, ...first })
        await run(page, 900)
        await enabled(page, again)
      }
      await begin()
      const press = await pointer(page, info, again)
      // 押している間に置き換わる。止めておく時間が過ぎてから離す
      await press.down()
      await set(page, next)
      await run(page, 900)
      await press.up()
      await run(page, 900)
      expect(await calls(page), "during the press").toEqual(none)
      // 置き換わった直後に押す
      await begin()
      await set(page, next)
      const second = await pointer(page, info, again)
      await second.down()
      await second.up()
      await run(page, 900)
      expect(await calls(page), "just after the change").toEqual(none)
      const third = await pointer(page, info, again)
      await third.down()
      await third.up()
      await expect.poll(() => calls(page), "after the time has ended").toEqual({ ...none, retry: 1 })
    })
  }

  test("a result after a retry is compared with the result of the retry, not with the first result: the whole query was run again @webkit", async ({ page }, info) => {
    await page.clock.install()
    await open(page)
    await stopClock(page)
    // 再試行の対象の行は、3 つの結果で同じ
    const whole = { query: q1, succeeded: 1, failed: 1, unknown: 0 }
    await set(page, whole)
    await run(page, 900)
    await set(page, { query: null, succeeded: 0, failed: 1 })
    await run(page, 900)
    await enabled(page, RETRY)
    await set(page, whole)
    for (const name of [RETRY, CLOSE]) {
      const press = await pointer(page, info, name)
      await press.down()
      await press.up()
    }
    await run(page, 900)
    expect(await calls(page)).toEqual(none)
    await enabled(page, CLOSE)
    await enabled(page, RETRY)
  })

  // 照会の応答と再試行の結果は、同じ操作の続き。「結果を閉じる」は、押している間に届いても閉じ、止まらない
  const continued = [
    ["the check of a query whose result was not known: it failed", { query: q1, requestError: "unknown" }, { requestError: "failed" }],
    ["the check of a query whose result was not known: rows", { query: q1, requestError: "unknown" }, { requestError: null, unknown: 0 }],
    ["the check of rows of a query", { query: q1 }, { unknown: 0 }],
    ["the retry of a whole query: rows", failedQuery, { requestError: null }],
    ["the retry of a whole query: it failed again", failedQuery, { query: { key: "q1", excluded: ["b", "a"] } }],
    ["the retry of the failed rows of a query", { query: q1, succeeded: 5, failed: 3, unknown: 0 }, { query: null, succeeded: 0, failed: 2 }],
    ["the check of rows", { failed: 2, unknown: 2 }, { unknown: 0 }],
    ["the retry of failed rows", { succeeded: 5, failed: 3, unknown: 0 }, { succeeded: 0, failed: 2 }],
  ] as const
  for (const [kind, first, next] of continued) {
    test(`the close button works when the same operation continues: ${kind} @webkit`, async ({ page }, info) => {
      await page.clock.install()
      await open(page)
      await set(page, { ...first, scope: "w1" })
      await run(page, 900)
      await enabled(page, CLOSE)
      await stopClock(page)
      const press = await pointer(page, info, CLOSE)
      const text = await alertOf(page).textContent()
      await press.down()
      await set(page, next)
      if (kind !== "the retry of a whole query: it failed again") await expect(alertOf(page)).not.toHaveText(text!)
      await enabled(page, CLOSE)
      await press.up()
      await run(page, 900)
      expect(await calls(page)).toEqual({ ...none, dismiss: 1 })
    })
  }

  test("a result created again with the same values is the same result; the answer to the check does not stop the close button @webkit", async ({ page }, info) => {
    await open(page)
    await set(page, { payload: { owner: "u1" } })
    await enabled(page, RETRY)
    const press = await pointer(page, info, RETRY)
    await press.down()
    await set(page, { payload: { owner: "u1" } })
    await press.up()
    await expect.poll(() => calls(page)).toEqual({ ...none, retry: 1 })
    const close = await pointer(page, info, CLOSE)
    await close.down()
    // 結果が不明な行が解けた
    await set(page, { unknown: 0 })
    await expect(alertOf(page)).not.toContainText("結果が不明")
    await close.up()
    await expect.poll(() => calls(page)).toEqual({ ...none, retry: 1, dismiss: 1 })
  })

  for (const mode of ["open", "closed"] as const) {
    test(`the buttons work inside a shadow root (${mode}) @webkit`, async ({ page }) => {
      await page.route("**/ssr.html*", async (route) => {
        const res = await route.fetch()
        await route.fulfill({ response: res, body: (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/bulk-result-harness.tsx") })
      })
      await page.goto(`/ssr.html?shadow=${mode}`)
      // 閉じた shadow root の中は、ロケーターで探せない
      const inside = (fn: "center" | "focus", index: number) =>
        page.evaluate(([fn, index]) => {
          const b = ((window as Any).__bulkResultRoot as HTMLElement).querySelectorAll("button")[index as number]
          if (fn === "focus") b.focus()
          const r = b.getBoundingClientRect()
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
        }, [fn, index] as const)
      await page.waitForFunction(() => (window as Any).__bulkResultRoot?.querySelectorAll("button").length === 3)
      for (const [index, call] of [[0, "dismiss"], [1, "check"], [2, "retry"]] as const) {
        const at = await inside("center", index)
        await page.mouse.click(at.x, at.y)
        await expect.poll(() => calls(page)).toMatchObject({ [call]: 1 })
        await inside("focus", index)
        await page.keyboard.press("Enter")
        await expect.poll(() => calls(page)).toMatchObject({ [call]: 2 })
      }
    })
  }

  for (const name of [CLOSE, CHECK, RETRY]) {
    test(`after a press on ${name.source}, what appears under the finger gets no mousedown, no focus and no click @webkit`, async ({ page, isMobile }) => {
      await open(page)
      await enabled(page, RETRY)
      const box = (await button(page, name).boundingBox())!
      // 指を離したときに、別の入力欄が同じ場所に現れる。ブラウザーは、この後に mousedown、mouseup、click を送る
      await page.evaluate(() => {
        const seen: string[] = ((window as Any).__seen = [])
        window.addEventListener("pointerup", () => {
          const input = document.body.appendChild(document.createElement("input"))
          input.style.cssText = "position:fixed;inset:0;z-index:9999"
          for (const type of ["mousedown", "mouseup", "focus", "click"]) input.addEventListener(type, () => seen.push(type))
        }, { capture: true, once: true })
      })
      const at = [box.x + box.width / 2, box.y + box.height / 2] as const
      await (isMobile ? page.touchscreen.tap(...at) : page.mouse.click(...at))
      await afterPress(page)
      const seen = (await page.evaluate(() => (window as Any).__seen)) as string[]
      // マウスは、押し下げが先に済んでいるため、離した位置の要素に mouseup だけが届く
      expect(seen.filter((type) => isMobile || type !== "mouseup")).toEqual([])
      await expect(page.locator("body > input")).toHaveCount(1)
      await expect(page.locator("body > input")).not.toBeFocused()
    })
  }

  test("a key held while the window loses the focus leaves no listener on the document @webkit", async ({ page }) => {
    await page.addInitScript(() => {
      const kept = ((window as Any).__kept = new Map<string, Set<unknown>>())
      const { addEventListener, removeEventListener } = document
      document.addEventListener = function (this: Document, type: string, ...rest: Any[]) {
        kept.set(type, (kept.get(type) ?? new Set()).add(rest[0]))
        return (addEventListener as Any).call(this, type, ...rest)
      }
      document.removeEventListener = function (this: Document, type: string, ...rest: Any[]) {
        kept.get(type)?.delete(rest[0])
        return (removeEventListener as Any).call(this, type, ...rest)
      }
    })
    const kept = () => page.evaluate(() => ["click", "keyup", "keydown", "pointerdown"].map((type) => (window as Any).__kept.get(type)?.size ?? 0))
    await open(page)
    await enabled(page, RETRY)
    const before = await kept()
    await button(page, CHECK).focus()
    await page.keyboard.down("Enter")
    await expect.poll(() => calls(page)).toEqual({ ...none, check: 1 })
    expect(await kept()).not.toEqual(before)
    await page.evaluate(() => window.dispatchEvent(new Event("blur")))
    expect(await kept()).toEqual(before)
    await page.keyboard.up("Enter")
  })

  test("the check button shows that the check runs, also when the product reports it a little later @webkit", async ({ page }) => {
    await open(page)
    await enabled(page, RETRY)
    const busy = (name: RegExp, on: boolean) => (on ? expect(button(page, name)).toHaveAttribute("aria-busy", "true") : expect(button(page, name)).not.toHaveAttribute("aria-busy", "true"))
    // 押した 50 ミリ秒後に retrying が true になる
    await button(page, CHECK).evaluate((b) => b.addEventListener("click", () => setTimeout(() => (window as Any).__bulkResult.set({ retrying: true }), 50), { once: true }))
    await button(page, CHECK).click()
    await busy(CHECK, true)
    await busy(RETRY, false)
    await set(page, { retrying: false })
    await busy(CHECK, false)
    // 照会の間に retrying を渡さない製品：その後の再試行の処理を、照会の処理として示さない
    await button(page, CHECK).click()
    await enabled(page, RETRY)
    await button(page, RETRY).click()
    await set(page, { retrying: true })
    await busy(RETRY, true)
    await busy(CHECK, false)
  })

  test("on a slow page the retry waits after the new number was drawn @webkit", async ({ page }) => {
    await open(page)
    await enabled(page, RETRY)
    // 新しい件数の描画の前に、ページが 900 ミリ秒止まる。止まった時間を、見せた時間に数えない
    const waited = await page.evaluate(
      () =>
        new Promise<number>((done) => {
          const retry = [...document.querySelectorAll("[data-slot=bulk-result] button")].at(-1)!
          let drawn = 0
          new MutationObserver((_, observer) => {
            if (retry.getAttribute("aria-disabled") !== "false" || drawn === 0) return
            observer.disconnect()
            done(performance.now() - drawn)
          }).observe(retry, { attributes: true })
          requestAnimationFrame(() => {
            const end = performance.now() + 900
            while (performance.now() < end);
            requestAnimationFrame(() => (drawn = performance.now()))
          })
          ;(window as Any).__bulkResult.set({ failed: 2, unknown: 0 })
        })
    )
    expect(waited).toBeGreaterThan(400)
  })

  for (const look of ["standard", "glass"] as const) {
    test(`the close button does not lie over a long title and keeps its size (${look}) @webkit`, async ({ page }) => {
      await open(page, look === "glass" ? "?glass" : "")
      if (look === "glass") await expect(button(page, CLOSE)).toHaveAttribute("data-surface", "glass")
      for (const [locale, action] of [["ja", "担当者と契約の更新日と請求先の住所の変更"], ["en", "Change of the assignee, the renewal date and the billing address"]] as const) {
        await set(page, { locale, action, succeeded: 1234, failed: 1, unknown: 12 })
        await expect(alertOf(page)).toContainText(action)
        for (const width of [320, 390, 1280]) {
          await page.setViewportSize({ width, height: 900 })
          const seen = await alertOf(page).evaluate((alert) => {
            const close = alert.querySelector("button")!.getBoundingClientRect()
            const range = document.createRange()
            range.selectNodeContents(alert.querySelector("[data-slot=alert-title]")!)
            const lines = [...range.getClientRects()]
            return { size: [close.width, close.height], lines: lines.length, over: lines.some((r) => r.right > close.left + 0.5 && r.left < close.right && r.bottom > close.top && r.top < close.bottom) }
          })
          expect(seen, `${locale} ${width}`).toMatchObject({ size: [40, 40], over: false })
        }
      }
    })
  }
})
