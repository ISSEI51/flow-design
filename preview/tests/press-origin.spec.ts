import { expect, test, type Frame, type Locator, type Page, type TestInfo } from "@playwright/test"

import { clickAccepted, openedOverlay } from "./helpers"
import { collectPageErrors } from "./page-errors"

// 利用者が何もしないのに操作の位置が変わる画面：見ていたものと別の操作を実行しない（registry/lib/press-origin.ts）。
// 応答を保留し、押し下げと離す操作の間、または離した後に解放して、順序を固定する。
// mobile は実際のタッチ（CDP）。WebKit のタッチは保持できないため、マウスで押す。
collectPageErrors(test)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any
type At = { x: number; y: number }
const control = (page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(([f, a]) => (window as Any).__fdReference.control[f as string](...(a as unknown[])), [fn, args] as const) as Promise<Any>
const reference = async (page: Page, hash: string, locale = "ja") => {
  await page.goto(`/?locale=${locale}#/${hash}`)
  await page.waitForFunction(() => (window as Any).__fdReference !== undefined)
}
/** Safari 26 には scroll anchoring がない。その動作を、ほかのブラウザで再現する。ページを開く前に呼ぶ */
const noAnchoring = (page: Page) =>
  page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS) as (...args: string[]) => boolean
    CSS.supports = ((...args: string[]) => !args[0].includes("overflow-anchor") && supports(...args)) as typeof CSS.supports
    document.addEventListener("DOMContentLoaded", () => {
      document.head.append(Object.assign(document.createElement("style"), { textContent: "* { overflow-anchor: none !important }" }))
    })
  })
const center = (target: Locator) => target.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }))
const pointOf = async (target: Locator, part = 0.5): Promise<At> => {
  const box = (await target.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height * part }
}
const topOf = async (target: Locator) => (await target.boundingBox())!.y
async function pointer(page: Page, info: TestInfo, at: At) {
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
const press = async (page: Page, info: TestInfo, at: At) => {
  const p = await pointer(page, info, at)
  await p.down()
  await p.up()
}
/** 何も起きないことを確かめる前に、離した後の click の処理が終わるまで待つ */
const afterPress = (page: Page) => page.evaluate(() => new Promise((done) => setTimeout(() => requestAnimationFrame(() => done(null)), 300)))
/** 別の操作の位置に来た操作が、ポインターを受け取るようになるまで待つ */
const settled = (target: Locator) => expect(target).not.toHaveCSS("pointer-events", "none")
/**
 * ポインターを受け取らない 0.5 秒（press-origin.ts の SETTLE_MS）を、letSettle まで進めない。CI では 1 回の操作に 0.4 秒かかることがあり、
 * 「動いた直後の押下」が 0.5 秒の後に届くため。位置を変える前に呼ぶ
 */
const holdSettling = (page: Page) =>
  page.evaluate(() => {
    const [set, clear] = [window.setTimeout.bind(window), window.clearTimeout.bind(window)] as Any[]
    // 操作が離れた位置を覚える 0.5 秒も、進めない
    const now = performance.now.bind(performance)
    const from = now()
    performance.now = () => from + (now() - from) / 100
    const held = new Map<number, () => void>()
    let id = -1
    window.setTimeout = ((run: () => void, ms?: number, ...args: unknown[]) => {
      if (ms !== 500) return set(run, ms, ...args)
      held.set(--id, run)
      return id
    }) as Any
    window.clearTimeout = ((timer?: number) => (held.delete(timer!) ? undefined : clear(timer))) as Any
    ;(window as Any).__letSettle = () => {
      Object.assign(window, { setTimeout: set, clearTimeout: clear })
      performance.now = now
      for (const run of held.values()) set(run, 500)
      return held.size
    }
  })
/** 止めた時間を進める（実際の 0.5 秒）。別の操作の位置に来た操作がある場合（moved）は、止めた操作があったことも確かめる */
const letSettle = async (page: Page, moved = true) => {
  // 0.5 秒は、描画の次のフレームから数え始める。その前に進めると、まだ始まっていない時間を数えない
  const stopped = await page.evaluate(async () => {
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
    return (window as Any).__letSettle() as number
  })
  if (moved) expect(stopped).toBeGreaterThan(0)
}
const harness = (page: Page, file: string) =>
  page.route("**/ssr.html*", async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace("/src/ssr/client.tsx", `/src/ssr/${file}`) })
  })

/** 位置が 2 つのフレームで同じになるまで待つ */
const still = (target: Locator) =>
  expect.poll(() => target.evaluate((e) => new Promise<boolean>((done) => requestAnimationFrame(() => {
    const before = JSON.stringify(e.getBoundingClientRect())
    requestAnimationFrame(() => done(before === JSON.stringify(e.getBoundingClientRect())))
  })))).toBe(true)

// ---------------------------------------------------------------- 規則
test.describe("press origin: the rule", { tag: "@webkit" }, () => {
  const open = async (page: Page, query = "") => {
    await harness(page, "press-origin-harness.tsx")
    await page.goto(`/ssr.html${query}`)
    await page.waitForFunction(() => (window as Any).__press !== undefined)
  }
  const set = (page: Page, next: unknown) => page.evaluate((n) => (window as Any).__press.set(n), next)
  const calls = (page: Page) => page.evaluate(() => (window as Any).__press.calls as string[])
  const placeOf = (page: Page, index: number) =>
    page.evaluate((i) => {
      const box = ((window as Any).__shadow ?? document).querySelectorAll("[data-record] button")[i].getBoundingClientRect()
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }, index)

  for (const root of ["", "?root=open", "?root=closed"]) {
    test(`the buttons work by pointer and by key in ${root || "the document"}`, async ({ page }, info) => {
      await open(page, root)
      await press(page, info, await placeOf(page, 1))
      await expect.poll(() => calls(page)).toEqual(["b"])
      await page.evaluate(() => ((window as Any).__shadow ?? document).querySelectorAll("[data-record] button")[2].focus())
      await page.keyboard.press("Enter")
      await expect.poll(() => calls(page)).toEqual(["b", "c"])
    })
  }

  for (const root of ["", "?root=open"]) {
    test(`a press does not act on the record that came to the place, in ${root || "the document"}`, async ({ page }, info) => {
      await open(page, root)
      // 最初の押下で、行を探す範囲が決まる
      await press(page, info, await placeOf(page, 0))
      await expect.poll(() => calls(page)).toEqual(["a"])
      const at = await placeOf(page, 1)
      await holdSettling(page)
      const held = await pointer(page, info, at)
      await held.down()
      await set(page, { ids: ["x", "a", "b"] })
      await held.up()
      await press(page, info, at)
      await afterPress(page)
      expect(await calls(page)).toEqual(["a"])
      await letSettle(page)
      await expect.poll(() => page.evaluate(() => getComputedStyle(((window as Any).__shadow ?? document).querySelectorAll("[data-record] button")[1]).pointerEvents)).not.toBe("none")
      await press(page, info, at)
      await expect.poll(() => calls(page)).toEqual(["a", "a"])
    })
  }

  for (const place of ["the document", "an open shadow root", "an iframe"]) {
    test(`a press that waits while the page is blocked does not act after the 0.5 s, in ${place}`, async ({ page }, info) => {
      let frame: Page | Frame = page
      if (place === "an iframe") {
        // 枠の中の文書の時刻（event.timeStamp）は、外の文書より遅く始まる
        await harness(page, "press-origin-harness.tsx")
        await page.route("**/frame.html", (route) => route.fulfill({ contentType: "text/html", body: `<meta name="viewport" content="width=device-width"><body style="margin:0"><iframe src="/ssr.html" style="border:0;width:100%;height:600px"></iframe>` }))
        await page.goto("/frame.html")
        frame = page.frames()[1]
        await frame.waitForFunction(() => (window as Any).__press !== undefined)
      } else await open(page, place === "the document" ? "" : "?root=open")
      const done = () => frame.evaluate(() => (window as Any).__press.calls as string[])
      const buttonAt = () => frame.evaluate(() => {
        const box = ((window as Any).__shadow ?? document).querySelector("[data-record] button").getBoundingClientRect()
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      })
      const at = await buttonAt()
      // 最初の押下の後、別の操作が同じ位置に来て、描画した次のフレームから、0.5 秒より長く処理を続ける。2 回目の押下は、その間に始まり、
      // 止める時間が過ぎた後に届く。時刻は、押下を受け取る文書の時計（event.timeStamp と同じ）で記録する
      await frame.evaluate(() => {
        const now = () => new Event("time").timeStamp
        const times = ((window as Any).__times = { presses: [] as number[], from: 0, to: 0 })
        window.addEventListener("pointerdown", (event) => times.presses.push(event.timeStamp), true)
        window.addEventListener("click", () => setTimeout(() => {
          ;(window as Any).__press.set({ ids: ["x", "a", "b"] })
          requestAnimationFrame(() => requestAnimationFrame(() => {
            times.from = now()
            console.log("blocked")
            const end = Date.now() + 1500
            while (Date.now() < end);
            times.to = now()
          }))
        }), { once: true })
      })
      if (info.project.name === "mobile") {
        const finger = await pointer(page, info, at)
        const blocked = page.waitForEvent("console", (message) => message.text() === "blocked")
        await finger.down()
        await finger.up()
        await blocked
        // 応答を待たずに、押し下げと離す操作を送る
        await Promise.all([finger.down(), finger.up()])
      } else {
        // 2 回の押下を 1 つの命令で送る。trace を記録する場合、Playwright は命令の前にページの状態を読むため、処理が続く間に出した命令は、
        // 処理が終わった後に送られる
        await page.mouse.click(at.x, at.y, { clickCount: 2, delay: 400 })
      }
      await frame.evaluate(() => new Promise((next) => setTimeout(next, 300)))
      const times = await frame.evaluate(() => (window as Any).__times as { presses: number[]; from: number; to: number })
      const second = times.presses[1] - times.from
      const condition = `the second press must begin while the page is blocked (0 to ${times.to - times.from} ms); it began at ${second} ms, ${times.presses.length} presses`
      expect(times.presses.length === 2 && second > 0 && second < times.to - times.from, condition).toBe(true)
      expect(await done()).toEqual(["a"])
      // その次の押下は、動く
      await press(page, info, at)
      await expect.poll(done).toEqual(["a", "x"])
    })
  }

  for (const clock of ["a clock of the test that is one hour ahead", "a clock of the test that stands still", "a performance.now() that is one hour ahead of the presses", "presses without a time"])
    test(`the 0.5 s begin and end with ${clock}`, async ({ page }, info) => {
      if (clock === "presses without a time") await page.addInitScript(() => Object.defineProperty(Event.prototype, "timeStamp", { get: () => 0 }))
      // page.clock は event.timeStamp も替える。performance.now() だけを替える fake timers もある
      await page.clock.install()
      await open(page)
      if (clock.startsWith("a performance.now()")) {
        await page.evaluate(() => {
          const now = performance.now.bind(performance)
          performance.now = () => now() + 3_600_000
          const start = Date.now()
          Object.defineProperty(Event.prototype, "timeStamp", { get: () => Date.now() - start + 1 })
        })
      }
      await page.clock.pauseAt(Date.now() + 1000)
      if (clock.endsWith("ahead")) await page.clock.fastForward("01:00:00")
      const at = await placeOf(page, 0)
      const acted: string[] = []
      for (const ids of [["x", "a"], ["y", "x"], ["z", "y"]]) {
        await set(page, { ids })
        await press(page, info, at)
        // eslint-disable-next-line playwright/no-wait-for-timeout -- ページの時計は止まっている
        await page.waitForTimeout(200)
        expect(await calls(page)).toEqual(acted)
        await page.clock.runFor(600)
        await press(page, info, at)
        acted.push(ids[0])
        await expect.poll(() => calls(page)).toEqual(acted)
        await page.clock.runFor(1000)
      }
    })

  test("a press that began beside the list does not act on a button that came under it", async ({ page }, info) => {
    await open(page)
    await set(page, { space: 100 })
    const held = await pointer(page, info, { ...(await placeOf(page, 0)), y: 40 })
    await held.down()
    await set(page, { space: 0 })
    await held.up()
    await afterPress(page)
    expect(await calls(page)).toEqual([])
  })

  test("the control that appears under the finger receives neither mousedown nor click", async ({ page }, info) => {
    await open(page)
    const held = await pointer(page, info, await placeOf(page, 1))
    await held.down()
    await set(page, { cover: true })
    await held.up()
    await afterPress(page)
    expect(await calls(page)).toEqual([])
  })

  for (const [name, steps] of Object.entries({
    "the finished row is removed later": [{ done: ["b"] }, { ids: ["a", "c"], done: [] }],
    "the list is replaced by its loading state": [{ loading: true }, { ids: ["a", "c"], loading: false }],
  })) {
    test(`a second press does not act on the record that comes to the place in a later rendering: ${name}`, async ({ page }, info) => {
      await open(page)
      // 隣の行とは、近くの操作とみなす範囲より離す
      await set(page, { gap: 40 })
      for (const id of ["b", "c"]) await settled(page.locator(`[data-record=${id}] button`))
      await holdSettling(page)
      const at = await placeOf(page, 1)
      await press(page, info, at)
      await expect.poll(() => calls(page)).toEqual(["b"])
      for (const step of steps) await set(page, step)
      await press(page, info, at)
      await afterPress(page)
      expect(await calls(page)).toEqual(["b"])
      await letSettle(page)
      await settled(page.locator("[data-record=c] button"))
      await press(page, info, at)
      await expect.poll(() => calls(page)).toEqual(["b", "c"])
    })
  }

  test("two records are pressed quickly one after the other, each at its own place, also after the list was loading", async ({ page }, info) => {
    await open(page)
    await holdSettling(page)
    const [a, b, c] = [await placeOf(page, 0), await placeOf(page, 1), await placeOf(page, 2)]
    await press(page, info, a)
    await expect.poll(() => calls(page)).toEqual(["a"])
    await set(page, { done: ["a"] })
    await press(page, info, b)
    await expect.poll(() => calls(page)).toEqual(["a", "b"])
    await set(page, { loading: true })
    await set(page, { loading: false })
    await press(page, info, c)
    await expect.poll(() => calls(page)).toEqual(["a", "b", "c"])
  })

  test("a held Enter acts once and does not go over to another record", async ({ page }) => {
    await open(page)
    await page.locator("[data-record=a] button").focus()
    await page.keyboard.down("Enter")
    await set(page, { ids: ["x", "y", "z"] })
    await page.keyboard.down("Enter")
    await page.locator("[data-record=y] button").focus()
    await page.keyboard.down("Enter")
    await page.keyboard.up("Enter")
    expect(await calls(page)).toEqual(["a"])
    await page.keyboard.press("Enter")
    expect(await calls(page)).toEqual(["a", "y"])
  })
})

// ---------------------------------------------------------------- Operational Dashboard
test.describe("press origin: the queue of the dashboard", { tag: "@webkit" }, () => {
  const issues = (page: Page) => page.locator("[data-issue-id]")
  const open = async (page: Page) => {
    await reference(page, "pages-operational-dashboard")
    for (const id of ["ops-issue-list", "ops-queue-list", "ops-job-list"]) await expect(page.getByTestId(id)).toBeVisible()
  }
  /** 承認のボタン。行の順ではなく、対象で特定する */
  const approve = async (page: Page, index: number) => page.getByTestId((await page.getByTestId("ops-queue-list").locator("[data-testid^=ops-approve-]").nth(index).getAttribute("data-testid"))!)
  const idOf = async (button: Locator) => (await button.getAttribute("data-testid"))!.replace("ops-approve-", "")
  const decided = (page: Page) => page.evaluate(() => (window as Any).__fdReference.control.requests("applications.decide").map((r: Any) => r.payload?.id ?? r.key) as string[])
  const events = {
    "an issue is solved": { change: (page: Page) => control(page, "setJobState", "job_0005", "succeeded"), by: -1 },
    "a new issue appears": {
      change: (page: Page) =>
        page.evaluate(() => {
          const c = (window as Any).__fdReference.control
          c.setJobState(c.data().jobs.find((j: Any) => j.workspaceId === "ws_hq" && j.state === "succeeded").id, "failed")
        }),
      by: 1,
    },
  }

  for (const [name, { change, by }] of Object.entries(events)) {
    for (const anchoring of [true, false]) {
      test(`${name}: the queue stays at its place, and a press acts on the application that was seen${anchoring ? "" : " (without scroll anchoring)"}`, async ({ page }, info) => {
        if (!anchoring) await noAnchoring(page)
        await open(page)
        const target = await approve(page, 1)
        const id = await idOf(target)
        await center(target)
        const [at, top, count] = [await pointOf(target), await topOf(target), await issues(page).count()]
        await change(page)
        await expect(issues(page)).toHaveCount(count + by)
        expect(Math.abs((await topOf(target)) - top)).toBeLessThanOrEqual(1)
        await press(page, info, at)
        await expect.poll(() => decided(page)).toEqual([id])
      })
    }

    test(`${name}: during a press, no other application is approved`, async ({ page }, info) => {
      await noAnchoring(page)
      await open(page)
      const target = await approve(page, 1)
      const id = await idOf(target)
      await center(target)
      const count = await issues(page).count()
      const held = await pointer(page, info, await pointOf(target))
      await held.down()
      await change(page)
      await expect(issues(page)).toHaveCount(count + by)
      await held.up()
      await afterPress(page)
      // 指で触れている間はスクロールの位置を直さない（一覧は動き、押下は実行しない）
      expect(await decided(page)).toEqual(info.project.name === "mobile" ? [] : [id])
    })

    test(`${name}: at the top of a high window the page is not scrolled, and the press on the old place does nothing`, async ({ page }, info) => {
      await page.setViewportSize({ width: page.viewportSize()!.width, height: 2400 })
      await open(page)
      const target = await approve(page, 1)
      const id = await idOf(target)
      const [at, top, count] = [await pointOf(target), await topOf(target), await issues(page).count()]
      await holdSettling(page)
      await change(page)
      await expect(issues(page)).toHaveCount(count + by)
      await press(page, info, at)
      await afterPress(page)
      expect(await decided(page)).toEqual([])
      expect(await page.evaluate(() => window.scrollY)).toBe(0)
      expect(Math.abs((await topOf(target)) - top)).toBeGreaterThan(20)
      for (const issue of await issues(page).all()) await expect(issue).toBeInViewport()
      // 新しい位置を見た後の押下は、すぐに実行する
      await letSettle(page)
      await settled(target)
      await press(page, info, await pointOf(target))
      await expect.poll(() => decided(page)).toEqual([id])
    })
  }

  test("a press that begins while the buttons are stopped does nothing, also when it ends later", async ({ page }, info) => {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 2400 })
    await open(page)
    const target = await approve(page, 0)
    const [id, count] = [await idOf(target), await issues(page).count()]
    await holdSettling(page)
    await events["a new issue appears"].change(page)
    await expect(issues(page)).toHaveCount(count + 1)
    await expect(target).toHaveCSS("pointer-events", "none")
    const at = await pointOf(target)
    const held = await pointer(page, info, at)
    await held.down()
    await letSettle(page)
    await settled(target)
    await held.up()
    await afterPress(page)
    expect(await decided(page)).toEqual([])
    await press(page, info, at)
    await expect.poll(() => decided(page)).toEqual([id])
  })

  test("a rejected decision above the window moves none of the rows in view", async ({ page }) => {
    await open(page)
    const first = await approve(page, 0)
    await control(page, "failNext", "applications.decide", "rejected")
    await control(page, "hold", "applications.decide")
    await first.click()
    await expect.poll(() => decided(page)).toHaveLength(1)
    const row = page.locator("[data-application-id]").nth(3)
    await row.evaluate((e) => window.scrollTo({ top: e.getBoundingClientRect().top + window.scrollY - 100, behavior: "instant" }))
    await afterPress(page)
    const [top, height] = [await topOf(row), await page.evaluate(() => document.documentElement.scrollHeight)]
    await control(page, "unhold")
    await control(page, "release")
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).not.toBe(height)
    await afterPress(page)
    expect(Math.abs((await topOf(row)) - top)).toBeLessThanOrEqual(1)
  })

  test("without scroll anchoring, a change inside the queue does not scroll the page, also with the focus in the list of jobs", async ({ page }) => {
    await noAnchoring(page)
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 1100 })
    await open(page)
    const first = await approve(page, 0)
    await control(page, "failNext", "applications.decide", "rejected")
    await control(page, "hold", "applications.decide")
    await first.click()
    await expect.poll(() => decided(page)).toHaveLength(1)
    await page.locator("[data-application-id]").first().evaluate((e) => window.scrollTo({ top: e.getBoundingClientRect().top + window.scrollY - 5, behavior: "instant" }))
    await page.getByTestId("ops-job-list").locator("button, a[href]").first().evaluate((e) => (e as HTMLElement).focus({ preventScroll: true }))
    await expect(page.getByTestId("ops-job-list").locator(":focus")).toHaveCount(1)
    await afterPress(page)
    const [scroll, height] = [await page.evaluate(() => window.scrollY), await page.evaluate(() => document.documentElement.scrollHeight)]
    expect(scroll).toBeGreaterThan(0)
    await control(page, "unhold")
    await control(page, "release")
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).not.toBe(height)
    await afterPress(page)
    expect(await page.evaluate(() => window.scrollY)).toBe(scroll)
  })

  for (const height of [undefined, 1900]) {
    test(`a new issue is not scrolled out of the window while the issues are in view${height ? ", also with the queue in the same window" : ""}`, async ({ page }) => {
      await noAnchoring(page)
      if (height) await page.setViewportSize({ width: page.viewportSize()!.width, height })
      await open(page)
      // 高いウィンドウでも、ページがスクロールするようにする
      if (height) await page.evaluate(() => document.body.append(Object.assign(document.createElement("div"), { style: "height: 2500px" })))
      const target = issues(page).last()
      await target.evaluate((e) => window.scrollTo({ top: e.getBoundingClientRect().top + window.scrollY - 200, behavior: "instant" }))
      if (height) await expect(page.getByTestId("ops-queue-list")).toBeInViewport()
      const [scroll, count] = [await page.evaluate(() => window.scrollY), await issues(page).count()]
      expect(scroll).toBeGreaterThan(0)
      await afterPress(page)
      await events["a new issue appears"].change(page)
      await expect(issues(page)).toHaveCount(count + 1)
      await afterPress(page)
      expect(await page.evaluate(() => window.scrollY)).toBe(scroll)
    })
  }

  test("a scroll in progress is not corrected", async ({ page }) => {
    await noAnchoring(page)
    await open(page)
    await center(await approve(page, 1))
    const count = await issues(page).count()
    await page.evaluate(() => {
      const w = window as Any
      // スクロールの間隔（30ms）が、遅い環境で「スクロールの途中」とみなす時間（150ms）を超えないよう、ページの時計を遅くする
      const [now, from] = [performance.now.bind(performance), performance.now()]
      performance.now = () => from + (now() - from) / 20
      w.__steps = { start: window.scrollY, count: 0 }
      w.__timer = setInterval(() => {
        window.scrollBy({ top: 1, behavior: "instant" })
        w.__steps.count++
      }, 30)
    })
    await expect.poll(() => page.evaluate(() => (window as Any).__steps.count)).toBeGreaterThan(5)
    await events["an issue is solved"].change(page)
    await expect(issues(page)).toHaveCount(count - 1)
    const difference = await page.evaluate(() => {
      const w = window as Any
      clearInterval(w.__timer)
      return Math.round(window.scrollY - w.__steps.start - w.__steps.count)
    })
    expect(difference).toBe(0)
  })

  test("with the keyboard, the focused button stays at its place and Enter acts on its application", async ({ page }) => {
    await noAnchoring(page)
    await open(page)
    const target = await approve(page, 2)
    const id = await idOf(target)
    await center(target)
    await target.focus()
    const [top, count] = [await topOf(target), await issues(page).count()]
    await events["an issue is solved"].change(page)
    await expect(issues(page)).toHaveCount(count - 1)
    await expect(target).toBeFocused()
    expect(Math.abs((await topOf(target)) - top)).toBeLessThanOrEqual(1)
    await page.keyboard.press("Enter")
    await expect.poll(() => decided(page)).toEqual([id])
  })
})

// ---------------------------------------------------------------- 通知の設定
test.describe("press origin: the switches of the notification settings", { tag: "@webkit" }, () => {
  const KIND = "settings.notifications.set"
  const sw = (page: Page, key: string) => page.getByTestId(`notification-matrix-switch-${key}`)
  const status = (page: Page, key: string) => page.getByTestId(`notification-matrix-status-${key}`)
  const open = async (page: Page, locale = "ja") => {
    await reference(page, "pages-notification-settings", locale)
    await expect(sw(page, "business.email")).toBeVisible()
  }
  const places = (page: Page) => page.getByTestId("notification-matrix").evaluate((m) => [...m.querySelectorAll("[role=switch]")].map((s) => Math.round(s.getBoundingClientRect().y - m.getBoundingClientRect().y)))
  /** 幅を変えて、Sidebar の表示の切り替えとその動きが終わった後の位置を読む（直後は、変わる前の配置のことがある） */
  const placesAt = async (page: Page, width: number) => {
    await page.setViewportSize({ width, height: 900 })
    let last: number[] = []
    await expect
      .poll(async () => {
        const previous = last
        last = await places(page)
        return JSON.stringify(previous) === JSON.stringify(last)
      }, { intervals: [300] })
      .toBe(true)
    return last
  }
  const sent = (page: Page) => page.evaluate((kind) => (window as Any).__fdReference.control.requests(kind).map((r: Any) => r.payload.key) as string[], KIND)
  const answer = async (page: Page) => {
    await control(page, "unhold")
    await control(page, "release")
  }

  for (const [outcome, state] of [["network-after", "unknown"], ["rejected", "failed"]] as const) {
    test(`a save that ends as ${state} moves no switch, and a press acts on the switch that was seen`, async ({ page }, info) => {
      await open(page)
      await control(page, "failNext", KIND, outcome)
      await control(page, "hold", KIND)
      await sw(page, "business.email").click()
      const target = sw(page, "job.email")
      await center(target)
      const [before, held] = [await places(page), await pointer(page, info, await pointOf(target))]
      await held.down()
      await answer(page)
      await expect(status(page, "business.email")).toHaveAttribute("data-state", state)
      expect(await places(page)).toEqual(before)
      await held.up()
      await expect.poll(() => sent(page)).toEqual(["business.email", "job.email"])
    })
  }

  test("the check of an unknown save and its answer move no switch", async ({ page }) => {
    await open(page)
    const before = await places(page)
    await control(page, "failNext", KIND, "network-after")
    await sw(page, "business.email").click()
    await expect(status(page, "business.email")).toHaveAttribute("data-state", "unknown")
    expect(await places(page), "unknown").toEqual(before)
    // 照会の要求の種類は、画面が決める
    await page.evaluate(() => {
      const c = (window as Any).__fdReference.control
      for (const { kind } of c.requests()) if (kind.startsWith("settings.notifications") && !kind.endsWith("set")) c.hold(kind)
    })
    await clickAccepted(page.getByTestId("notification-matrix-status-business.email-verify"))
    await expect(status(page, "business.email")).toHaveAttribute("data-state", "verifying")
    expect(await places(page), "verifying").toEqual(before)
    await answer(page)
    await expect(status(page, "business.email")).toHaveCount(0)
    expect(await places(page), "answered").toEqual(before)
  })

  for (const locale of ["ja", "en"]) {
    test(`two states in one row overlap nothing at any width, and the short text opens the full text (${locale})`, async ({ page }) => {
      await open(page, locale)
      const before: Record<number, number[]> = {}
      const widths = [1280, 768, 390, 320]
      for (const width of widths) {
        before[width] = await placesAt(page, width)
      }
      await control(page, "failNext", KIND, "network-after")
      await sw(page, "business.email").click()
      await expect(status(page, "business.email")).toHaveAttribute("data-state", "unknown")
      await control(page, "failNext", KIND, "rejected")
      await sw(page, "business.push").click()
      await expect(status(page, "business.push")).toHaveAttribute("data-state", "failed")
      for (const width of widths) {
        expect(await placesAt(page, width), `${width}`).toEqual(before[width])
        const overlaps = await page.getByTestId("notification-matrix-type-business").evaluate((row) => {
          const shown = [...row.querySelectorAll("[role=switch], [data-slot=setting-save-status-verify], [data-slot=setting-save-status-text], [data-setting-id] > span[aria-hidden]")]
            .map((e) => ({ name: e.getAttribute("data-testid") ?? e.textContent, status: e.closest("[data-slot=setting-save-status]"), r: e.getBoundingClientRect() }))
            .filter(({ r }) => r.width > 0)
          const found: string[] = []
          for (const [i, a] of shown.entries())
            for (const b of shown.slice(i + 1))
              // 1 つの状態の中（確認のボタンの押せる範囲と短い文）は、SettingSaveStatus が決める
              if ((a.status === null || a.status !== b.status) && Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 0.5 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 0.5) found.push(`${a.name} / ${b.name}`)
          const box = row.getBoundingClientRect()
          for (const { name, r } of shown) if (r.left < box.left - 9 || r.right > box.right + 9 || r.bottom > box.bottom + 2.5) found.push(`${name} outside the row`)
          return found
        })
        expect(overlaps, `${width}`).toEqual([])
      }
      // 「保存されたかを確認」の押せる範囲
      const verify = (await page.getByTestId("notification-matrix-status-business.email-verify").boundingBox())!
      expect(Math.min(verify.width, verify.height)).toBeGreaterThanOrEqual(24)
      await status(page, "business.email").locator("[data-slot=setting-save-status-detail]").click()
      await expect(page.locator("[data-slot=popover-content]")).toContainText(locale === "en" ? "Business: Email setting: Could not confirm whether the change was saved." : "業務：メールの設定は、保存できたかを確認できませんでした。")
      await expect(sw(page, "business.email")).toHaveAccessibleDescription(locale === "en" ? /Could not confirm/ : /確認できませんでした/)
    })
  }

  for (const locale of ["ja", "en"]) {
    test(`enlarged text on a narrow window: the short text does not break inside a word, and the name keeps its lines (${locale})`, async ({ page }) => {
      await open(page, locale)
      const row = page.getByTestId("notification-matrix-type-business")
      const names = () => row.locator("[data-setting-id] > span[aria-hidden]").evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().height)))
      const sizes = [[320, 28], [320, 32], [390, 32]] as const
      const at = async ([width, size]: readonly [number, number]) => {
        await page.evaluate((px) => void (document.documentElement.style.fontSize = `${px}px`), size)
        await placesAt(page, width)
      }
      const before: number[][] = []
      for (const size of sizes) {
        await at(size)
        before.push(await names())
      }
      for (const [key, outcome, state] of [["business.email", "network-after", "unknown"], ["business.push", "rejected", "failed"]]) {
        await control(page, "failNext", KIND, outcome)
        await sw(page, key).click()
        await expect(status(page, key)).toHaveAttribute("data-state", state)
      }
      for (const [i, size] of sizes.entries()) {
        await at(size)
        // 語の間だけで折り返すと、行の数は語の数を超えない（日本語の短い文は 1 語とみなす）
        const broken = await row.locator("[data-slot=setting-save-status-text]").evaluateAll((all) =>
          all.flatMap((e) => {
            const range = document.createRange()
            range.selectNodeContents(e)
            const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size
            return lines > e.textContent!.trim().split(" ").length ? [`${e.textContent}: ${lines} lines`] : []
          })
        )
        expect(broken, `${size}`).toEqual([])
        expect(await names(), `${size}`).toEqual(before[i])
      }
    })
  }
})

// ---------------------------------------------------------------- 取り込みの結果
test.describe("press origin: the result of an import", { tag: "@webkit" }, () => {
  const result = (page: Page) => page.locator("[data-slot=import-result]")
  const check = (page: Page) => result(page).getByRole("button", { name: /^(状態を確認|Check status)$/ })
  const retry = (page: Page) => result(page).getByRole("button", { name: /だけを再処理$|^Retry only/ })
  const set = (page: Page, fn: "job" | "locale", value: string) => page.evaluate(([f, v]) => (window as Any).__importRecheck[f](v), [fn, value])
  // 再処理の要求は、この画面では応答が届かない：送ったら「確認」を示す
  const sent = (page: Page) => page.locator("[id$=check-start]")
  const open = async (page: Page, locale: string) => {
    await harness(page, "pages-import-recheck-client.tsx")
    await page.goto("/ssr.html")
    await page.waitForFunction(() => (window as Any).__importRecheck !== undefined)
    await set(page, "locale", locale)
    await set(page, "job", "unknown")
    await expect(check(page)).toBeVisible()
  }

  /**
   * 応答の後に現れる操作（selector、after）を、old の位置に重ねる。重なるかどうかは字形と幅で変わる（CI と手元で違う）ため、ずれの分だけ動かして、
   * どの環境でも同じ順序と位置にする。戻り値は、続けて押す点
   */
  const overlay = async (page: Page, selector: string, after: Locator, old: { x: number; y: number; width: number; height: number }): Promise<At> => {
    const box = (await after.boundingBox())!
    await page.addStyleTag({ content: `${selector} { position: relative; left: ${old.x - box.x}px; top: ${old.y - box.y}px; z-index: 1 }` })
    return { x: old.x + Math.min(old.width, box.width) / 2, y: old.y + Math.min(old.height, box.height) / 2 }
  }

  // some：失敗した行の一部だけを再処理できる。このボタンは、結果の Alert の外にある
  for (const [name, { steps, selector }] of Object.entries({
    "all failed rows can be retried": { steps: ["ready"], selector: "[data-slot=import-result][data-outcome=failed] [data-slot=alert-action] > button:first-child" },
    "some rows can be retried": { steps: ["some"], selector: "[data-testid=import-retry-some]" },
    "some rows can be retried, after the result was loading": { steps: ["loading", "some"], selector: "[data-testid=import-retry-some]" },
  })) {
    for (const locale of ["ja", "en"]) {
      test(`the answer to the check: a press on 状態を確認 does not retry, during and just after it: ${name} (${locale})`, async ({ page }, info) => {
        await open(page, locale)
        const button = page.locator(selector)
        const old = (await check(page).boundingBox())!
        await set(page, "job", steps.at(-1)!)
        const at = await overlay(page, selector, button, old)
        await set(page, "job", "unknown")
        // 位置を測る間に操作が離れた位置を、忘れるまで待つ
        await page.waitForTimeout(600)
        await settled(check(page))
        await holdSettling(page)
        const held = await pointer(page, info, at)
        await held.down()
        for (const step of steps) await set(page, "job", step)
        await expect(button).toBeVisible()
        await held.up()
        await press(page, info, at)
        await afterPress(page)
        await expect(sent(page)).toHaveCount(0)
        await letSettle(page)
        await clickAccepted(button)
        await expect(sent(page)).toBeVisible()
      })
    }
  }

  test("a second press on 確認 does not start the import when the answer moves the button for the start", async ({ page }, info) => {
    // 手順のすべてが入る高さ（スクロールで位置を変えない）
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 1400 })
    await page.addInitScript(() => void ((window as Any).__importRecheckInitial = "wizard"))
    await harness(page, "pages-import-recheck-client.tsx")
    await page.goto("/ssr.html")
    await page.getByTestId("import-sample").click()
    const [next, run, confirm] = ["next", "run", "check-start"].map((id) => page.getByTestId(`import-${id}`))
    for (let i = 0; i < 3; i++) {
      await expect(next).toBeEnabled()
      await next.click()
    }
    // 1 回目で、応答の後の位置を測る。狭い画面では、実行のボタンが「確認」の位置に来る
    await clickAccepted(run)
    await expect(confirm).toBeVisible()
    const old = (await confirm.boundingBox())!
    await confirm.click()
    await expect(confirm).toHaveCount(0)
    const box = (await run.boundingBox())!
    await clickAccepted(run)
    await expect(confirm).toBeVisible()
    // 「確認」がなくなった後だけ、実行のボタンを重ねる
    await page.addStyleTag({ content: `:root:not(:has([data-testid=import-check-start])) [data-testid=import-run] { position: relative; left: ${old.x - box.x}px; top: ${old.y - box.y}px; z-index: 1 }` })
    const at = { x: old.x + old.width / 2, y: old.y + Math.min(old.height, box.height) / 2 }
    await page.waitForTimeout(600)
    await holdSettling(page)
    await press(page, info, at)
    await expect(confirm).toHaveCount(0)
    await press(page, info, at)
    await afterPress(page)
    await expect(confirm).toHaveCount(0)
    await letSettle(page)
    await clickAccepted(run)
    await expect(confirm).toBeVisible()
  })

  test("the answer to the check: the focus goes to the title, and a held Enter does not retry", async ({ page }) => {
    await open(page, "ja")
    await check(page).focus()
    await page.keyboard.down("Enter")
    await set(page, "job", "ready")
    await expect(retry(page)).toBeVisible()
    await expect(result(page).locator("[data-slot=alert-title]")).toBeFocused()
    await page.keyboard.down("Enter")
    await retry(page).focus()
    await page.keyboard.down("Enter")
    await page.keyboard.up("Enter")
    await expect(sent(page)).toHaveCount(0)
    await page.keyboard.press("Enter")
    await expect(sent(page)).toBeVisible()
  })
})

// ---------------------------------------------------------------- 元に戻す（Toast）
test("press origin: a press on 元に戻す does not undo the record of a newer notice @webkit", async ({ page }, info) => {
  // 元に戻せる時間（10 秒。confirm-action.tsx の windowMs）を、遅い環境でも操作の途中で過ぎないよう、10 倍の長さにする
  await page.addInitScript(() => {
    const [now, set] = [Date.now, window.setTimeout.bind(window) as Any]
    const from = now()
    Date.now = () => from + (now() - from) / 10
    window.setTimeout = ((run: () => void, ms?: number, ...args: unknown[]) => set(run, ms !== undefined && ms > 5000 ? ms * 10 : ms, ...args)) as Any
  })
  await reference(page, "pages-data-list")
  await expect(page.getByTestId("data-list-count")).toHaveText(/\d/)
  const archive = async (index: number) => {
    // 行を ID で決める。アーカイブの後に一覧が届き直すと、同じ番号の行が別の行になる
    const rows = page.locator("[data-slot=data-table] tbody tr[data-row-id]")
    const id = await rows.nth(index).getAttribute("data-row-id")
    const more = page.locator(`[data-slot=data-table] tbody tr[data-row-id="${id}"]`).getByRole("button", { name: /操作/ })
    const name = (await more.getAttribute("aria-label"))!
    await more.click()
    // その行のメニューの項目だけを押す。閉じる途中の前の行のメニューが文書に残っている間は、同じ名前の項目が 2 つある
    await page.getByRole("menu", { name, exact: true }).getByRole("menuitem", { name: "アーカイブ" }).click()
  }
  const toasts = page.locator("[data-slot=toast]")
  const undo = page.getByRole("button", { name: "元に戻す" })
  const requests = () => page.evaluate(() => (window as Any).__fdReference.control.requests().filter((r: Any) => r.mutation) as { kind: string }[])
  await archive(1)
  await expect(undo).toHaveCount(1)
  const kind = (await requests()).at(-1)!.kind
  await control(page, "hold", kind)
  await archive(2)
  await expect.poll(async () => (await requests()).length).toBe(2)
  const first = await toasts.first().getAttribute("data-toast-id")
  const at = await pointOf(undo)
  await holdSettling(page)
  const held = await pointer(page, info, at)
  await held.down()
  await control(page, "unhold", kind)
  await control(page, "release", { kind })
  await expect(undo).toHaveCount(2)
  await held.up()
  await press(page, info, at)
  await afterPress(page)
  expect(await requests()).toHaveLength(2)
  await expect(undo).toHaveCount(2)
  // 動きが終わった後は、見えている通知の操作をすぐに実行する
  await letSettle(page)
  await clickAccepted(page.locator(`[data-toast-id="${first}"]`).getByRole("button", { name: "元に戻す" }))
  await expect.poll(async () => (await requests()).length).toBe(3)
  await expect(page.locator(`[data-toast-id="${first}"]`)).toHaveCount(0)
})

// ---------------------------------------------------------------- 通知センター
test("press origin: a press on 既読にする does not change another notification when an error appears above the list @webkit", async ({ page }, info) => {
  await noAnchoring(page)
  await page.goto("/#/notifications")
  const inbox = page.getByTestId("ntf-inbox")
  const toggles = inbox.locator("[data-slot=notification-read-toggle]")
  await expect(toggles.first()).toBeVisible()
  const server = (fn: string) =>
    page.evaluate((f) => {
      const s = (window as Any).__fdSaNotificationsServer
      if (f === "hold") Object.assign(s, { hold: { ...s.hold, read: true }, outcomeNext: { ...s.outcomeNext, read: "fail" } })
      if (f === "release") {
        s.hold.read = false
        s.release("read", { which: "all" })
      }
      return s.requests.filter((r: Any) => r.kind !== "list").map((r: Any) => JSON.stringify(r)) as string[]
    }, fn)
  await server("hold")
  await toggles.first().click()
  const id = await inbox.locator("[data-notification-id]").nth(2).getAttribute("data-notification-id")
  const target = inbox.locator(`[data-notification-id="${id}"] [data-slot=notification-read-toggle]`)
  await center(target)
  const [at, before] = [await pointOf(target, 0.75), (await server("read")).length]
  await holdSettling(page)
  const held = await pointer(page, info, at)
  await held.down()
  await server("release")
  await expect(inbox.locator("[data-slot=notification-update-error]")).toBeVisible()
  await held.up()
  await press(page, info, at)
  await afterPress(page)
  for (const request of (await server("read")).slice(before)) expect(request).toContain(id)
})

test("press origin: a press on a notification does not mark all as read when that button appears again @webkit", async ({ page }, info) => {
  // 狭い画面では「すべて既読にする」が次の行に折り返し、なくなると、通知がその位置に来る
  await page.setViewportSize({ width: 320, height: 800 })
  await noAnchoring(page)
  await page.goto("/#/notifications")
  const inbox = page.getByTestId("ntf-inbox")
  const all = inbox.locator("[data-slot=notification-read-all]")
  const toggle = inbox.locator("[data-slot=notification-read-toggle]").first()
  const server = (step: "count" | "answer at once" | "hold and fail" | "release") =>
    page.evaluate((name) => {
      const s = (window as Any).__fdSaNotificationsServer
      if (name === "answer at once") Object.assign(s.latency, { read: 0, readAll: 0 })
      if (name === "hold and fail") Object.assign(s, { hold: { ...s.hold, read: true }, outcomeNext: { ...s.outcomeNext, read: "fail" } })
      if (name === "release") {
        s.hold.read = false
        s.release("read", { which: "all" })
      }
      return s.requests.filter((q: Any) => q.kind !== "list").length as number
    }, step)
  // 前の要求の応答の後に、次の操作をする（応答の前の操作は、要求をまとめるため、送らないことがある）
  let requests = await server("answer at once")
  const act = async (target: Locator, shown: boolean) => {
    await settled(target)
    await target.click()
    requests++
    await expect.poll(() => server("count")).toBe(requests)
    await expect(all).toHaveCount(shown ? 1 : 0)
    await afterPress(page)
  }
  await all.waitFor()
  await act(all, false)
  await act(toggle, true)
  await center(all)
  const [at, scroll] = [await pointOf(all, 0.75), await page.evaluate(() => window.scrollY)]
  await server("hold and fail")
  await act(toggle, false)
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), scroll)
  await page.waitForTimeout(600)
  await holdSettling(page)
  await server("release")
  await expect(all).toBeVisible()
  await press(page, info, at)
  await afterPress(page)
  expect(await server("count")).toBe(requests)
  await letSettle(page)
  await all.click()
  await expect.poll(() => server("count")).toBe(requests + 1)
})

test("press origin: the button that was pressed can be pressed again at once when only its name changes @webkit", async ({ page }, info) => {
  await page.goto("/#/notifications")
  const toggle = page.getByTestId("ntf-inbox").locator("[data-slot=notification-read-toggle]").first()
  await center(toggle)
  const at = await pointOf(toggle)
  const sent = () => page.evaluate(() => (window as Any).__fdSaNotificationsServer.requests.filter((r: Any) => r.kind === "read").length as number)
  await page.evaluate(() => void ((window as Any).__fdSaNotificationsServer.hold.read = true))
  await holdSettling(page)
  for (const count of [1, 2, 3]) {
    await press(page, info, at)
    await expect.poll(sent).toBe(count)
  }
})

// ---------------------------------------------------------------- Popover の通知センター
// Popover は、内容が低くなると、トリガーに合わせて置き直される。上か横に開いた場合は、「既読にする」で行が消えると見出しの行が下がり、
// 同じ場所に「すべて既読にする」が来る。押した後は高さを保つ（notification-center.tsx の held）。固定した座標を押す
// （locator の click は、押す前にページをスクロールすることがある）。モバイルは、タブレットの幅にして、タッチで押す
test.describe("press origin: the notification center in a Popover", { tag: "@webkit" }, () => {
  // シートでなく Popover で開く幅
  test.beforeEach(({ page }) => page.setViewportSize({ width: 1280, height: 900 }))
  const parts = (page: Page) => {
    const popup = page.getByTestId("ntf-center")
    return {
      popup,
      heading: popup.getByRole("heading"),
      rows: popup.locator("[data-notification-id]"),
      toggles: popup.locator("[data-slot=notification-read-toggle]"),
      all: popup.locator("[data-slot=notification-read-all]"),
      filter: (name: string) => popup.getByRole("group", { name: "表示するお知らせ" }).getByRole("button", { name, exact: true }),
    }
  }
  const tap = async (page: Page, isMobile: boolean, at: At) => {
    if (isMobile) await page.touchscreen.tap(at.x, at.y)
    else await page.mouse.click(at.x, at.y)
  }
  const sent = (page: Page) =>
    page.evaluate(() => (window as Any).__fdSaNotificationsServer.requests.filter((r: Any) => r.kind.startsWith("read")).map((r: Any) => `${r.kind} ${r.ids}`) as string[])
  /** 通知センターを、トリガーの上（top）か横（left）に開き、「未読」（3 件）にする */
  async function openUnread(page: Page, side: "top" | "left") {
    await page.goto("/#/notifications")
    const trigger = page.getByTestId("ntf-center-demo").getByTestId("ntf-trigger")
    await expect(trigger).toBeVisible()
    await trigger.evaluate((e, block) => e.scrollIntoView({ block, behavior: "instant" }), side === "top" ? ("end" as const) : ("center" as const))
    await trigger.click({ scroll: "none" })
    const center = parts(page)
    await expect(center.rows.first()).toBeVisible()
    await openedOverlay(center.popup)
    await center.filter("未読").click({ scroll: "none" })
    await expect(center.rows).toHaveCount(3)
    await expect(center.popup).toHaveAttribute("data-side", side)
    await still(center.popup)
    await settled(center.toggles.first())
    return center
  }
  const boxOf = async (target: Locator) => {
    const { y, height } = (await target.boundingBox())!
    return { top: Math.round(y), bottom: Math.round(y + height) }
  }

  for (const side of ["top", "left"] as const)
    for (const gap of [0, 900])
      test(`a second press on 既読にする does not mark all as read: opened to the ${side}, ${gap} ms after the first`, async ({ page, isMobile }) => {
        const { popup, heading, rows, toggles } = await openUnread(page, side)
        const [at, before, top] = [await pointOf(toggles.first()), await boxOf(popup), await topOf(heading)]
        await tap(page, isMobile, at)
        await expect(rows).toHaveCount(2)
        await page.waitForTimeout(gap)
        expect(await boxOf(popup)).toEqual(before)
        expect(await topOf(heading)).toBeCloseTo(top, 0)
        await tap(page, isMobile, at)
        await afterPress(page)
        for (const request of await sent(page)) expect(request).toMatch(/^read n-\d+$/)
        expect(await topOf(heading)).toBeCloseTo(top, 0)
        await expect(popup).toBeVisible()
      })

  test.describe("device pixel ratio 1", () => {
    // CI の webkit-mobile（既定は 3）は、trace を記録すると広い画面の描画が遅い（data-display.spec.ts の同じ指定を参照）
    test.use({ deviceScaleFactor: 1 })
    for (const side of ["top", "left"] as const)
      test(`all are read by single presses, opened to the ${side}: a further press at the same place does not reach the page behind`, async ({ page, isMobile }) => {
        const { popup, rows, toggles } = await openUnread(page, side)
        await page.evaluate(() => {
          const button = document.createElement("button")
          button.textContent = "behind"
          button.style.cssText = "position:fixed;inset:0;opacity:0.05"
          button.onclick = () => ((window as Any).__behind = true)
          document.querySelector("main")!.append(button)
        })
        const before = await boxOf(popup)
        for (const left of [2, 1]) {
          await settled(toggles.first())
          await tap(page, isMobile, await pointOf(toggles.first()))
          await expect(rows).toHaveCount(left)
        }
        await settled(toggles.first())
        const at = await pointOf(toggles.first())
        await holdSettling(page)
        await tap(page, isMobile, at)
        await expect(rows).toHaveCount(0)
        await afterPress(page)
        expect(await boxOf(popup)).toEqual(before)
        await tap(page, isMobile, at)
        await afterPress(page)
        expect(await page.evaluate(() => (window as Any).__behind)).toBeUndefined()
        await expect(popup).toBeVisible()
        // 0.5 秒の後に、内容の高さに戻る（マウスは、出たとき）
        await letSettle(page, isMobile)
        if (!isMobile) await page.mouse.move(5, 5)
        await expect.poll(async () => { const box = await boxOf(popup); return box.bottom - box.top }).toBeLessThan(before.bottom - before.top - 50)
      })

    test("after the last notification, a mouse keeps the space until it leaves; touch keeps it for 0.5 s, because 「すべて既読にする」 is gone", async ({ page, isMobile }) => {
      const { popup, heading, rows, toggles, all } = await openUnread(page, "top")
      // 最後の 1 件だけを残す
      for (const left of [2, 1]) {
        await settled(toggles.first())
        await toggles.first().focus()
        await page.keyboard.press("Enter")
        await expect(rows).toHaveCount(left)
      }
      await afterPress(page)
      const [before, top] = [await boxOf(popup), await topOf(heading)]
      await settled(toggles.first())
      await tap(page, isMobile, await pointOf(toggles.first()))
      await expect(rows).toHaveCount(0)
      await expect(popup.locator("[data-slot=notification-empty]")).toBeVisible()
      await expect(all).toHaveCount(0)
      await expect(heading).toBeFocused()
      await afterPress(page)
      expect((await boxOf(popup)).bottom).toBe(before.bottom)
      if (!isMobile) {
        expect(await boxOf(popup)).toEqual(before)
        expect(await topOf(heading)).toBeCloseTo(top, 0)
        await page.mouse.move(5, 5)
      }
      await expect.poll(() => popup.locator("[data-slot=notification-center]").getAttribute("style")).toBeFalsy()
    })

    // 押している間に高さをなくすと、離したときの click が、後ろの操作に届く。触れたまま保持できるのは、CDP のタッチとペンだけ
    async function holdSecondPress(page: Page, ends: "lifted" | "lifted outside" | "cancelled" | "turned into a scroll" | "lifted from a pen") {
      const pen = ends === "lifted from a pen"
      const { popup, rows, toggles } = await openUnread(page, "top")
      await page.evaluate(() => {
        const button = document.createElement("button")
        button.style.cssText = "position:fixed;inset:0;opacity:0.05"
        button.onclick = () => ((window as Any).__behind = true)
        document.querySelector("main")!.append(button)
      })
      for (const left of [2, 1]) {
        await settled(toggles.first())
        await toggles.first().focus()
        await page.keyboard.press("Enter")
        await expect(rows).toHaveCount(left)
      }
      await settled(toggles.first())
      await still(popup)
      const [at, before] = [await pointOf(toggles.first()), await boxOf(popup)]
      const cdp = await page.context().newCDPSession(page)
      const touch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", to?: At) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: to ? [to] : [] })
      const stylus = (type: "mousePressed" | "mouseReleased") => cdp.send("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1, pointerType: "pen" })
      const down = () => (pen ? stylus("mousePressed") : touch("touchStart", at))
      const up = () => (pen ? stylus("mouseReleased") : touch("touchEnd"))
      await holdSettling(page)
      await down()
      await up()
      await expect(rows).toHaveCount(0)
      await afterPress(page)
      await down()
      await letSettle(page, false)
      // 0.5 秒より長く押す
      await page.waitForTimeout(800)
      expect(await boxOf(popup)).toEqual(before)
      if (ends === "lifted outside") await touch("touchMove", { x: 5, y: 5 })
      if (ends === "turned into a scroll") for (const dy of [10, 20, 40, 60]) await touch("touchMove", { x: at.x, y: at.y + dy })
      await (ends === "cancelled" ? touch("touchCancel") : up())
      await afterPress(page)
      expect(await page.evaluate(() => (window as Any).__behind)).toBeUndefined()
      await expect.poll(() => popup.locator("[data-slot=notification-center]").getAttribute("style")).toBeFalsy()
      await expect(popup).toBeVisible()
    }
    for (const ends of ["lifted", "lifted outside", "cancelled", "turned into a scroll"] as const) {
      test(`the space stays while a second press is held, and goes after it was ${ends}`, async ({ page, isMobile, browserName }) => {
        test.skip(!isMobile || browserName !== "chromium", "タッチを保持できるのは、CDP がある Chromium だけ")
        await holdSecondPress(page, ends)
      })
    }
    test("the space stays while a second press is held, and goes after it was lifted from a pen", async ({ page }, info) => {
      test.skip(info.project.name !== "desktop", "ペンを送れるのは、CDP がある Chromium だけ")
      await holdSecondPress(page, "lifted from a pen")
    })

    // 「すべて既読にする」の答えを待つ間に触れた指。答えが届いてボタンがなくなっても、離すまで高さを保つ
    test("the space stays while a finger is down that touched before 「すべて既読にする」 was gone", async ({ page, isMobile, browserName }) => {
      test.skip(!isMobile || browserName !== "chromium", "タッチを保持できるのは、CDP がある Chromium だけ")
      const { popup, rows, toggles, all } = await openUnread(page, "top")
      await tap(page, isMobile, await pointOf(toggles.first()))
      await expect(rows).toHaveCount(2)
      await settled(all)
      await still(popup)
      await page.evaluate(() => void ((window as Any).__fdSaNotificationsServer.hold = { readAll: true }))
      const [at, before] = [await pointOf(all), await boxOf(popup)]
      await tap(page, isMobile, at)
      await expect.poll(() => page.evaluate(() => (window as Any).__fdSaNotificationsServer.heldRequests().length)).toBe(1)
      const cdp = await page.context().newCDPSession(page)
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] })
      await page.evaluate(() => {
        const server = (window as Any).__fdSaNotificationsServer
        server.hold = {}
        for (const held of server.heldRequests()) server.release(held.kind, { which: "all" })
      })
      await expect(all).toHaveCount(0)
      // 0.5 秒より長く押す
      await page.waitForTimeout(800)
      expect(await boxOf(popup)).toEqual(before)
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      await expect.poll(() => popup.locator("[data-slot=notification-center]").getAttribute("style")).toBeFalsy()
      await expect(popup).toBeVisible()
    })

    // 離したことが届かない押下。空いた高さを、いつまでも残さない
    for (const ends of ["a move without a pressed button", "the window losing the focus", "the end of the next press of the same type"] as const) {
      test(`the space goes after a press whose lift never arrives: ${ends}`, async ({ page, isMobile }) => {
        test.skip(!isMobile, "マウスでは、マウスが出たときになくなる")
        const { popup, rows, toggles } = await openUnread(page, "top")
        for (const left of [2, 1]) {
          await settled(toggles.first())
          await toggles.first().focus()
          await page.keyboard.press("Enter")
          await expect(rows).toHaveCount(left)
        }
        await settled(toggles.first())
        await still(popup)
        const before = await boxOf(popup)
        const send = (type: string, pointerId: number, buttons: number) =>
          popup.evaluate((e, init) => void e.dispatchEvent(new PointerEvent(init.type, { ...init, pointerType: "pen", isPrimary: true, bubbles: true })), { type, pointerId, buttons })
        await holdSettling(page)
        await tap(page, isMobile, await pointOf(toggles.first()))
        await expect(rows).toHaveCount(0)
        await afterPress(page)
        await send("pointerdown", 77, 1)
        await letSettle(page, false)
        await page.waitForTimeout(800)
        expect(await boxOf(popup)).toEqual(before)
        if (ends === "a move without a pressed button") await send("pointermove", 77, 0)
        else if (ends === "the window losing the focus") await page.evaluate(() => void window.dispatchEvent(new Event("blur")))
        else {
          await send("pointerdown", 78, 1)
          await send("pointerup", 78, 0)
        }
        await expect.poll(() => popup.locator("[data-slot=notification-center]").getAttribute("style")).toBeFalsy()
        await expect(popup).toBeVisible()
      })
    }

    test("with touch, the space goes with the filter", async ({ page, isMobile }) => {
      test.skip(!isMobile, "マウスでは、マウスが出たときになくなる")
      const { popup, rows, toggles, filter } = await openUnread(page, "top")
      const before = await boxOf(popup)
      await tap(page, isMobile, await pointOf(toggles.first()))
      await expect(rows).toHaveCount(2)
      await afterPress(page)
      expect(await boxOf(popup)).toEqual(before)
      await filter("未読").tap({ scroll: "none" })
      await expect.poll(async () => (await boxOf(popup)).top).toBeGreaterThan(before.top + 50)
      expect((await boxOf(popup)).bottom).toBe(before.bottom)
    })
  })

  test("with the keyboard, the Popover fits its content at once and the focus goes to the text of the next notification", async ({ page }) => {
    const { popup, rows, toggles } = await openUnread(page, "top")
    const before = await boxOf(popup)
    await toggles.first().focus()
    await page.keyboard.press("Enter")
    await expect(rows).toHaveCount(2)
    // 通知の内容へ移す。開くボタンへは移さない（開くと既読になる。利用者はまだ選んでいない）
    await expect(rows.first().locator("[data-focus-target]")).toBeFocused()
    await expect.poll(async () => (await boxOf(popup)).top).toBeGreaterThan(before.top + 50)
  })

  test("the mouse leaves while the request runs and comes back: nothing moves under it", async ({ page, isMobile }) => {
    test.skip(isMobile, "タッチでは、マウスが出ることがない")
    const { popup, rows, toggles } = await openUnread(page, "top")
    const before = await boxOf(popup)
    await page.evaluate(() => void ((window as Any).__fdSaNotificationsServer.hold.read = true))
    const at = await pointOf(toggles.first())
    await tap(page, isMobile, at)
    await expect(rows).toHaveCount(2)
    await page.mouse.move(5, 5)
    await expect.poll(async () => (await boxOf(popup)).top).toBeGreaterThan(before.top + 50)
    const small = await boxOf(popup)
    await page.mouse.move(at.x, at.y)
    await page.evaluate(() => {
      const s = (window as Any).__fdSaNotificationsServer
      s.hold.read = false
      s.release("read", { which: "all" })
    })
    await afterPress(page)
    expect(await boxOf(popup)).toEqual(small)
  })

  test("after the window has changed its size, the space is not kept, and the next press keeps the new height", async ({ page, isMobile }) => {
    const { popup, heading, rows, toggles } = await openUnread(page, "top")
    await tap(page, isMobile, await pointOf(toggles.first()))
    await expect(rows).toHaveCount(2)
    const held = await boxOf(popup)
    await page.setViewportSize({ width: 1200, height: 880 })
    await expect.poll(async () => { const now = await boxOf(popup); return now.bottom - now.top }).toBeLessThan(held.bottom - held.top - 50)
    await afterPress(page)
    await settled(toggles.first())
    const [box, top, at] = [await boxOf(popup), await topOf(heading), await pointOf(toggles.first())]
    await tap(page, isMobile, at)
    await expect(rows).toHaveCount(1)
    await afterPress(page)
    expect(await popup.getAttribute("data-side")).not.toBe("bottom")
    expect(await boxOf(popup)).toEqual(box)
    expect(await topOf(heading)).toBeCloseTo(top, 0)
    if (isMobile) return
    await page.mouse.move(5, 5)
    await expect.poll(async () => { const now = await boxOf(popup); return now.bottom - now.top }).toBeLessThan(box.bottom - box.top - 50)
  })

  for (const [name, height, font] of [["usual text", 900, 16], ["text of 200 % in a low window", 700, 32]] as const) {
    const openLow = async (page: Page) => {
      await page.setViewportSize({ width: 1280, height })
      await page.addInitScript((size) => document.addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = `${size}px`)), font)
      await page.goto("/#/notifications")
      const center = parts(page)
      const trigger = page.getByTestId("ntf-center-demo").getByTestId("ntf-trigger")
      await expect(trigger).toBeVisible()
      await trigger.evaluate((e) => e.scrollIntoView({ block: "end", behavior: "instant" }))
      await trigger.click({ scroll: "none" })
      await expect(center.rows.first()).toBeVisible()
      await openedOverlay(center.popup)
      await expect(center.popup).not.toHaveAttribute("data-side", "bottom")
      await center.filter("未読").click({ scroll: "none" })
      await expect(center.rows).toHaveCount(3)
      await afterPress(page)
      /** Popup の外にはみ出した内容（px）。Popup は overflow-hidden のため、はみ出すと切れる */
      const cut = () => center.popup.evaluate((e) => Math.max(e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth))
      const heightOf = async () => { const box = await boxOf(center.popup); return box.bottom - box.top }
      return { ...center, cut, heightOf, base: await cut(), before: await heightOf() }
    }
    const readFirst = async (page: Page, isMobile: boolean, { toggles, rows }: Awaited<ReturnType<typeof openLow>>) => {
      await toggles.first().evaluate((e) => e.scrollIntoView({ block: "nearest", behavior: "instant" }))
      await settled(toggles.first())
      await tap(page, isMobile, await pointOf(toggles.first()))
      await expect(rows).toHaveCount(2)
      await afterPress(page)
    }

    test(`the height is kept and nothing is cut, ${name}`, async ({ page, isMobile }) => {
      const center = await openLow(page)
      const top = await topOf(center.heading)
      await readFirst(page, isMobile, center)
      expect(await center.heightOf()).toBe(center.before)
      expect(await topOf(center.heading)).toBeCloseTo(top, 0)
      expect(await center.cut()).toBe(center.base)
    })

    test(`the kept height is a lower limit: more content is not cut, ${name}`, async ({ page, isMobile }) => {
      const center = await openLow(page)
      const { popup, rows, cut, heightOf, base, before } = center
      await readFirst(page, isMobile, center)
      // 新しい通知を加える：残した高さより高くなる場合は、Popover が高くなる（上限に達していれば、一覧がスクロールする）
      await page.evaluate(() => { for (let i = 0; i < 3; i++) (window as Any).__fdSaNotificationsServer.push("hq") })
      const show = popup.locator("[data-slot=notification-show-new]")
      await expect(show).toBeVisible()
      await tap(page, isMobile, await pointOf(show))
      await expect(rows).toHaveCount(5)
      await afterPress(page)
      if (font === 16) expect(await heightOf()).toBeGreaterThan(before)
      else expect(await heightOf()).toBeGreaterThanOrEqual(before)
      expect(await cut()).toBe(base)
      const list = popup.locator("[data-slot=notification-scroll]")
      await list.evaluate((e) => (e.scrollTop = e.scrollHeight))
      const [end, frame] = [await boxOf(rows.last()), await boxOf(popup)]
      expect(end.bottom).toBeLessThanOrEqual(frame.bottom)
    })
  }
})

// ---------------------------------------------------------------- 確認の Dialog（confirm-action.tsx）

/**
 * 開いている間に対象が変わる確認：変わったことの知らせと「変更後の内容を確かめました」が現れ、確かめるまで実行できない。
 * 実行のボタンの位置は、知らせが現れても、確かめた後も変わらない。確かめるボタンを続けて押しても、実行しない。
 */
test.describe("press origin: a confirmation whose target changes while it is open", { tag: "@webkit" }, () => {
  const tap = async (page: Page, isMobile: boolean, at: At) => {
    if (isMobile) await page.touchscreen.tap(at.x, at.y)
    else await page.mouse.click(at.x, at.y)
  }
  const partsOf = (dialog: Locator) => ({
    dialog,
    notice: dialog.locator("[data-slot=confirm-action-changed]"),
    acknowledge: dialog.getByRole("button", { name: "変更後の内容を確かめました" }),
    run: dialog.locator("[data-slot=alert-dialog-action]"),
    cancel: dialog.locator("[data-slot=alert-dialog-cancel]"),
  })
  const boxOf = async (target: Locator) => (await target.boundingBox())!
  const expectSamePlace = async (target: Locator, before: { x: number; y: number }) => {
    const now = await boxOf(target)
    expect(Math.abs(now.x - before.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(now.y - before.y)).toBeLessThanOrEqual(1)
  }
  const select = (page: Page, id: string, selected: boolean) =>
    page.evaluate(([i, s]) => (window as Any).__fdFormsSetSelected(i, s), [id, selected] as const)
  const deletes = (page: Page) => page.evaluate(() => (window as Any).__fdFormsServer.requests.filter((r: Any) => r.kind === "delete").map((r: Any) => r.payload.ids) as string[][])
  /** 例の一括の削除（3 件）の確認を開く */
  async function openDelete(page: Page) {
    await page.goto("/#/forms-app?page=customers")
    const rows = page.getByTestId("forms-customers").locator("[data-row-id]")
    await expect(rows.first()).toBeVisible()
    for (const id of ["cu-1", "cu-2", "cu-3"]) {
      await select(page, id, true)
      await expect(page.getByTestId("forms-customers").locator(`[data-row-id="${id}"]`).getByRole("checkbox")).toBeChecked()
    }
    await page.getByTestId("customers-delete-selected").click()
    const parts = partsOf(page.getByTestId("customers-delete-dialog"))
    await openedOverlay(parts.dialog)
    await expect(parts.run).toHaveText("3件を削除")
    // 開いてから 0.5 秒の間、実行のボタンはポインターを受け取らない
    await settled(parts.run)
    return parts
  }

  for (const { width, height } of [{ width: 320, height: 568 }, { width: 360, height: 740 }, { width: 412, height: 839 }, { width: 640, height: 900 }, { width: 1280, height: 900 }])
    test(`${width} px: the action stays under the pointer and stopped when the target changes; the press is not counted as a review`, async ({ page, isMobile }) => {
      await page.setViewportSize({ width, height })
      const { dialog, notice, acknowledge, run, cancel } = await openDelete(page)
      const [atRun, runBox, cancelBox] = [await pointOf(run), await boxOf(run), await boxOf(cancel)]
      await select(page, "cu-1", false)
      await expect(notice).toBeVisible()
      await expect(run).toHaveText("2件を削除")
      await expectSamePlace(run, runBox)
      await expectSamePlace(cancel, cancelBox)
      // 変わった直後と、0.5 秒の規則が終わった後
      await tap(page, isMobile, atRun)
      await afterPress(page)
      await settled(acknowledge)
      await tap(page, isMobile, atRun)
      await afterPress(page)
      await expect(acknowledge).toHaveAttribute("aria-pressed", "false")
      await expect(run).toBeDisabled()
      await expect(dialog).toBeVisible()
      expect(await deletes(page)).toEqual([])
    })

  for (const { width, height } of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1280, height: 900 }])
    test(`${width} px: pressing "reviewed" again at the same place does not run the action; the action runs with one press`, async ({ page, isMobile }) => {
      await page.setViewportSize({ width, height })
      const { dialog, notice, acknowledge, run } = await openDelete(page)
      await select(page, "cu-1", false)
      await expect(notice).toBeVisible()
      await settled(acknowledge)
      const [dialogBox, noticeBox, runBox, box] = [await boxOf(dialog), await boxOf(notice), await boxOf(run), await boxOf(acknowledge)]
      // 直後と、0.5 秒の規則の後。位置は、狭い画面で実行のボタンが来ていた右の端
      const at = { x: box.x + box.width * 0.9, y: box.y + box.height / 2 }
      await tap(page, isMobile, at)
      await tap(page, isMobile, at)
      await afterPress(page)
      await expect(acknowledge).toHaveAttribute("aria-pressed", "true")
      await expect(acknowledge).toHaveAttribute("aria-disabled", "true")
      await page.waitForTimeout(600)
      await tap(page, isMobile, at)
      await afterPress(page)
      expect(await deletes(page)).toEqual([])
      expect(await boxOf(dialog)).toEqual(dialogBox)
      expect(await boxOf(notice)).toEqual(noticeBox)
      expect(await boxOf(run)).toEqual(runBox)
      await expect(run).toBeEnabled()
      await tap(page, isMobile, await pointOf(run))
      await expect(dialog).toBeHidden()
      await expect.poll(() => deletes(page)).toEqual([["cu-2", "cu-3"]])
    })

  test("another change asks for another review at the same height; each change is announced once and the review is not", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const { dialog, notice, acknowledge, run } = await openDelete(page)
    await dialog.evaluate((e) => {
      const w = window as Any
      w.__announced = []
      new MutationObserver((records) => {
        for (const { addedNodes } of records)
          for (const node of addedNodes) if (node instanceof HTMLElement && (node.querySelector("[role=alert]") || node.closest("[role=alert]"))) w.__announced.push(node.closest("[role=alert]")?.textContent ?? node.querySelector("[role=alert]")!.textContent)
      }).observe(e, { childList: true, subtree: true })
    })
    const announced = () => page.evaluate(() => (window as Any).__announced as string[])
    const sentence = "表示している間に、対象か内容が変わりました。変更後の内容を確かめてください。"
    await select(page, "cu-1", false)
    await expect(notice).toBeVisible()
    await expect.poll(announced).toEqual([sentence])
    const height = (await boxOf(notice)).height
    await acknowledge.focus()
    await page.keyboard.press("Enter")
    await expect(acknowledge).toHaveAttribute("aria-pressed", "true")
    await expect(run).toBeEnabled()
    expect(await announced()).toEqual([sentence])
    // 件数が同じでも、元の対象に戻っても、変わるたびに確かめ直す
    await select(page, "cu-1", true)
    await expect(acknowledge).toHaveAttribute("aria-pressed", "false")
    await expect(run).toBeDisabled()
    await expect(acknowledge).toBeFocused()
    await expect.poll(announced).toEqual([sentence, sentence])
    expect((await boxOf(notice)).height).toBe(height)
  })

  test("the keyboard focus stays on the reviewed button; a second Enter does nothing; Tab reaches Cancel and then the action", async ({ page }) => {
    const { dialog, notice, acknowledge, run, cancel } = await openDelete(page)
    await select(page, "cu-1", false)
    await expect(notice).toBeVisible()
    await acknowledge.focus()
    await page.keyboard.press("Enter")
    await expect(run).toBeEnabled()
    await expect(acknowledge).toBeFocused()
    await page.keyboard.press("Enter")
    await page.keyboard.press("Space")
    await afterPress(page)
    await expect(acknowledge).toBeFocused()
    await expect(dialog).toBeVisible()
    expect(await deletes(page)).toEqual([])
    await page.keyboard.press("Tab")
    await expect(cancel).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(run).toBeFocused()
  })

  // ロールを選ぶと影響が現れて Dialog が高くなり、知らせが現れると選択肢が上へ動く。押そうとした位置に、別の選択肢が来る
  for (const moved of ["by the own choice", "by the notice, after a check of the permissions"] as const)
    test(`Member Management, role of one member: the choices are moved ${moved}; a press at the old place chooses no role that came there`, async ({ page, isMobile }) => {
      // Dialog がウィンドウの高さに達しない高さ。達すると、選択肢が動く量が文字の幅（行数）で変わり、別の選択肢が来る位置がない場合がある（Linux）
      await page.setViewportSize({ width: page.viewportSize()!.width, height: 1200 })
      await reference(page, "pages-member-management")
      const row = page.getByTestId("members-list").getByRole("row").filter({ hasText: "高橋 健" })
      await row.locator("button[aria-haspopup=menu]").click()
      await page.getByTestId("members-menu-role").click()
      const dialog = page.getByTestId("members-role-dialog")
      await openedOverlay(dialog)
      const options = dialog.locator("[data-testid^=members-role-option-]")
      const places = () => options.evaluateAll((all) => all.map((e) => { const { x, y, height } = e.getBoundingClientRect(); return { id: (e as HTMLElement).dataset.testid!, x: x + 60, top: y, bottom: y + height } }))
      const chosen = () => options.evaluateAll((all) => all.find((e) => e.querySelector("[role=radio][aria-checked=true]"))!.getAttribute("data-testid"))
      const choose = "members-role-option-rol_hq_lead"
      const own = moved === "by the own choice"
      if (!own) {
        await dialog.getByTestId(choose).getByRole("radio").click()
        await expect(dialog.getByTestId("members-role-impact")).toBeVisible()
        await expect(options.first()).not.toHaveCSS("pointer-events", "none")
        await still(options.first())
      }
      const before = await places()
      await holdSettling(page)
      if (own) {
        await dialog.getByTestId(choose).getByRole("radio").click()
        await expect(dialog.getByTestId("members-role-impact")).toBeVisible()
      } else {
        const permissions = await page.evaluate(() => (window as Any).__fdReference.control.data().roles.find((r: Any) => r.id === "rol_hq_lead").permissions as string[])
        await control(page, "setRolePermissions", "rol_hq_lead", permissions.filter((p) => p !== "audit.view"))
        await expect(dialog.getByRole("button", { name: "変更後の内容を確かめました" })).toBeVisible()
        await expect(options.first()).toBeVisible()
      }
      await still(options.first())
      const now = await places()
      // 前は 1 つの選択肢があり、いまは別の選択肢がある位置
      const points = before.flatMap((b) => [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9].map((part) => ({ x: b.x, y: b.top + (b.bottom - b.top) * part, was: b.id })))
      const at = points.map((p) => ({ ...p, is: now.find((n) => n.top + 4 < p.y && p.y < n.bottom - 4)?.id })).find((p) => p.is && p.is !== p.was && p.is !== choose && !p.is.endsWith("owner"))
      expect(at, JSON.stringify({ before, now })).toBeTruthy()
      await tap(page, isMobile, at!)
      await afterPress(page)
      // WebKit のタッチは、近くの押せる選択肢に届くことがある。押そうとした（前にその位置にあった）選択肢なら正しい
      expect([choose, at!.was]).toContain(await chosen())
      await letSettle(page)
      // 前にその位置にあった選択肢を選んだ場合は、影響の行数が変わり、選択肢がもう一度動く
      const target = dialog.getByTestId(at!.is!)
      await expect(target).not.toHaveCSS("pointer-events", "none")
      await still(target)
      await tap(page, isMobile, await pointOf(target))
      await expect.poll(chosen).toBe(at!.is)
    })

  // 知らせが現れた瞬間の押下。前にその場所にあったのが、選択肢でも、文でも、読んでいない変更を確かめたことにしない
  for (const width of [1280, 390]) {
    test(`Member Management, role of one member at ${width} px: the review button that appears accepts the pointer after 0.5 s, and the keyboard at once`, async ({ page, isMobile }) => {
      await page.setViewportSize({ width, height: 844 })
      await reference(page, "pages-member-management")
      const row = page.getByTestId("members-list").getByRole("row").filter({ hasText: "高橋 健" })
      await row.locator("button[aria-haspopup=menu]").click()
      await page.getByTestId("members-menu-role").click()
      const { dialog, acknowledge } = partsOf(page.getByTestId("members-role-dialog"))
      await openedOverlay(dialog)
      await holdSettling(page)
      await control(page, "setMemberRole", "ws_hq", "usr_takahashi", "rol_hq_lead")
      await expect(acknowledge).toBeVisible()
      await expect(dialog.getByTestId("members-role-impact")).toBeVisible()
      await still(acknowledge)
      const at = await pointOf(acknowledge)
      await tap(page, isMobile, at)
      await afterPress(page)
      await expect(acknowledge).toHaveAttribute("aria-pressed", "false")
      await letSettle(page)
      await expect(acknowledge).not.toHaveCSS("pointer-events", "none")
      await still(acknowledge)
      await tap(page, isMobile, await pointOf(acknowledge))
      await expect(acknowledge).toHaveAttribute("aria-pressed", "true")
      await control(page, "setMemberRole", "ws_hq", "usr_takahashi", "rol_hq_viewer")
      await expect(acknowledge).toHaveAttribute("aria-pressed", "false")
      await expect(acknowledge).not.toHaveAttribute("aria-disabled", "true")
      await acknowledge.focus()
      await page.keyboard.press("Enter")
      await expect(acknowledge).toHaveAttribute("aria-pressed", "true")
    })
  }

  test("Role Management: the affected members change while a role change is confirmed; the action keeps its place and a repeated press does not save", async ({ page, isMobile }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await reference(page, "pages-role-management?route=admin.roles&roleId=rol_hq_lead&mode=edit")
    await page.getByTestId("roles-editor-perm-check-audit.view").click()
    await page.getByTestId("roles-editor-save").click()
    const { dialog, notice, acknowledge, run } = partsOf(page.getByTestId("roles-impact-dialog"))
    await openedOverlay(dialog)
    await expect(dialog.getByTestId("roles-impact-members")).toHaveText("伊藤 大輔")
    const runBox = await boxOf(run)
    await control(page, "setMemberRole", "ws_hq", "usr_takahashi", "rol_hq_lead")
    await expect(notice).toBeVisible()
    await expect(dialog.getByTestId("roles-impact-members")).toContainText("高橋 健")
    await expectSamePlace(run, runBox)
    await settled(acknowledge)
    const box = await boxOf(acknowledge)
    const at = { x: box.x + box.width * 0.9, y: box.y + box.height / 2 }
    await tap(page, isMobile, at)
    await expect(run).toBeEnabled()
    await page.waitForTimeout(600)
    await tap(page, isMobile, at)
    await afterPress(page)
    await expect(dialog).toBeVisible()
    await expectSamePlace(run, runBox)
    expect(await page.evaluate(() => (window as Any).__fdReference.control.data().events.filter((e: Any) => e.type === "role.updated").length)).toBe(0)
  })

  test.describe("device pixel ratio 1", () => {
    // CI の webkit-mobile（既定は 3）は、trace を記録すると広い画面の描画が遅い（data-display.spec.ts の同じ指定を参照）
    test.use({ deviceScaleFactor: 1 })
    /** 高橋 健と田中 美咲のロールの一括の変更の確認を、狭い画面の大きさで開く */
    async function openBulkRole(page: Page) {
      await page.setViewportSize({ width: 1280, height: 900 })
      await reference(page, "pages-member-management")
      const row = (name: string) => page.getByTestId("members-list").getByRole("row").filter({ hasText: name })
      await row("高橋 健").getByRole("checkbox").check()
      await row("田中 美咲").getByRole("checkbox").check()
      await page.getByTestId("members-bulk-role").click()
      await page.getByTestId("members-bulk-role-rol_hq_viewer").click({ scroll: "none" })
      // 選んだ後に、狭い画面の大きさにする
      await page.setViewportSize({ width: 390, height: 844 })
      const parts = partsOf(page.getByTestId("members-bulk-confirm"))
      await openedOverlay(parts.dialog)
      return parts
    }
    const roleOfTakahashi = (page: Page) =>
      page.evaluate(() => (window as Any).__fdReference.control.data().members.find((m: Any) => m.userId === "usr_takahashi" && m.workspaceId === "ws_hq").roleId)
    const bulkRequests = (page: Page) => page.evaluate(() => (window as Any).__fdReference.control.requests().filter((r: Any) => r.mutation).length as number)
    // 田中 美咲が所有者になると、権限の確認と一覧の取得し直しが同時に始まる。どちらの応答が先に届くかで、Dialog の変わり方が違う
    // （run 52145307543 では一覧が先に届いた）。2 つの順序を、応答を保留して決める
    test("Member Management: a selected member becomes an owner while a bulk change is confirmed; a repeated press sends nothing", async ({ page, isMobile }) => {
      const { dialog, notice, acknowledge, run } = await openBulkRole(page)
      const runBox = await boxOf(run)
      // 権限の確認が先に届く：知らせと新しい内容が、同時に現れる
      await control(page, "hold", "members.list")
      await control(page, "setMemberRole", "ws_hq", "usr_tanaka", "rol_hq_owner")
      // 確認の前と、確認の後（新しい権限）の、一覧の要求
      await expect.poll(() => page.evaluate(() => (window as Any).__fdReference.control.held().filter((h: Any) => h.kind === "members.list").length)).toBe(2)
      await expect(notice).toHaveCount(0)
      await control(page, "unhold", "members.list")
      await control(page, "release", { kind: "members.list" })
      await expect(notice).toBeVisible()
      await expect(dialog).not.toContainText("田中 美咲")
      await settled(acknowledge)
      await expect(acknowledge).toBeEnabled()
      await expectSamePlace(run, runBox)
      const box = await boxOf(acknowledge)
      const at = { x: box.x + box.width * 0.9, y: box.y + box.height / 2 }
      await tap(page, isMobile, at)
      await expect(run).toBeEnabled()
      await page.waitForTimeout(600)
      await tap(page, isMobile, at)
      await afterPress(page)
      await expect(dialog).toBeVisible()
      expect(await bulkRequests(page)).toBe(0)
      expect(await roleOfTakahashi(page)).not.toBe("rol_hq_viewer")
    })
    test("Member Management: the list arrives before the check of the permissions; the notice does not move the action, and when the new details move it, it takes no press", async ({ page, isMobile }) => {
      const { dialog, notice, acknowledge, run } = await openBulkRole(page)
      const runBox = await boxOf(run)
      await control(page, "hold", "access.get")
      await control(page, "setMemberRole", "ws_hq", "usr_tanaka", "rol_hq_owner")
      // 知らせだけが現れる。前の内容の場所は、権限の確認が終わり、ロールの一覧が届くまで残る
      await expect(notice).toBeVisible()
      await expectSamePlace(run, runBox)
      await settled(acknowledge)
      const box = await boxOf(acknowledge)
      // 変更後の内容は、まだ隠れている。押しても、確かめたことにならない
      await tap(page, isMobile, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
      await expect(page.locator("[data-slot=blocked-press-reason]")).toHaveText("最新の権限を確認しています")
      await expect(acknowledge).toHaveAttribute("aria-pressed", "false")
      await expect(run).toBeDisabled()
      await expectSamePlace(run, runBox)
      const before = await boxOf(dialog)
      await holdSettling(page)
      await control(page, "unhold", "access.get")
      await control(page, "release", { kind: "access.get" })
      // 製品の内容だけが短くなる：Dialog は上下に半分ずつ縮み、実行のボタンが動く。動いたボタンは、すぐには押せない
      await expect(acknowledge).toBeEnabled()
      await expect(dialog).not.toContainText("田中 美咲")
      const [after, moved] = [await boxOf(dialog), await boxOf(run)]
      expect(before.height - after.height).toBeGreaterThan(20)
      expect(runBox.y - moved.y).toBeCloseTo((before.height - after.height) / 2, 1)
      await expect(run).toHaveCSS("pointer-events", "none")
      // 内容が現れた直後の、続けての押下
      await expect(acknowledge).toHaveCSS("pointer-events", "none")
      await tap(page, isMobile, await pointOf(acknowledge))
      await afterPress(page)
      await expect(acknowledge).toHaveAttribute("aria-pressed", "false")
      // 動く前の位置と、動いた後の位置
      for (const place of [runBox, moved]) {
        const at = { x: place.x + place.width / 2, y: place.y + place.height / 2 }
        expect(at.y).toBeGreaterThan(moved.y)
        expect(at.y).toBeLessThan(moved.y + moved.height)
        await tap(page, isMobile, at)
        await afterPress(page)
        await expect(dialog).toBeVisible()
        expect(await bulkRequests(page)).toBe(0)
      }
      expect(await roleOfTakahashi(page)).not.toBe("rol_hq_viewer")
      await expect(run).toBeDisabled()
      await letSettle(page)
      await settled(acknowledge)
      await tap(page, isMobile, await pointOf(acknowledge))
      await expect(run).toBeEnabled()
      await settled(run)
    })
    test("Member Management: details that come back at the same height; the button of the review takes no press for 0.5 s, then it works", async ({ page, isMobile }) => {
      const { dialog, notice, acknowledge, run } = await openBulkRole(page)
      await control(page, "setMemberRole", "ws_hq", "usr_tanaka", "rol_hq_owner")
      await expect(notice).toBeVisible()
      await expect(dialog.getByTestId("members-bulk-targets")).toBeVisible()
      await expect(acknowledge).toBeEnabled()
      await settled(acknowledge)
      const box = await boxOf(acknowledge)
      // 内容を変えずに、最新の権限を確認し直す
      await control(page, "hold", "access.get")
      await page.evaluate(() => {
        const c = (window as Any).__fdReference.control
        c.setRolePermissions("rol_hq_viewer", [...c.data().roles.find((r: Any) => r.id === "rol_hq_viewer").permissions])
      })
      await expect(acknowledge).toBeDisabled()
      await expect(dialog.getByTestId("members-bulk-targets")).toBeHidden()
      await settled(acknowledge)
      await holdSettling(page)
      await control(page, "unhold", "access.get")
      await control(page, "release", { kind: "access.get" })
      await expect(dialog.getByTestId("members-bulk-targets")).toBeVisible()
      await expect(acknowledge).toBeEnabled()
      expect(await boxOf(acknowledge)).toEqual(box)
      await expect(acknowledge).toHaveCSS("pointer-events", "none")
      await tap(page, isMobile, await pointOf(acknowledge))
      await afterPress(page)
      await expect(acknowledge).toHaveAttribute("aria-pressed", "false")
      await expect(run).toBeDisabled()
      await letSettle(page, false)
      await settled(acknowledge)
      await tap(page, isMobile, await pointOf(acknowledge))
      await expect(acknowledge).toHaveAttribute("aria-pressed", "true")
      await expect(run).toBeEnabled()
    })
  })

  test("a failure and a name that does not match do not move the buttons; the retry does not take a press made before it can be read", async ({ page, isMobile }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/#/confirmation")
    await page.getByTestId("confirm-workspace-open").click()
    const typed = partsOf(page.getByTestId("confirm-workspace"))
    await openedOverlay(typed.dialog)
    const typedBox = await boxOf(typed.run)
    await typed.dialog.getByRole("textbox").fill("九州")
    await expect(typed.dialog).toContainText("入力した文字が一致していません")
    await expectSamePlace(typed.run, typedBox)
    await typed.cancel.click()
    await expect(typed.dialog).toBeHidden()

    await page.evaluate(() => ((window as Any).__fdFormsServer.actionMode = "fail"))
    await page.getByTestId("confirm-send-open").click()
    const send = partsOf(page.getByTestId("confirm-send"))
    await openedOverlay(send.dialog)
    await settled(send.run)
    const [sendBox, at] = [await boxOf(send.run), await pointOf(send.run)]
    await holdSettling(page)
    await tap(page, isMobile, at)
    await expect(send.dialog.locator("[data-slot=confirm-action-error]")).toBeVisible()
    await expectSamePlace(send.run, sendBox)
    await expect(send.run).toHaveCSS("pointer-events", "none")
    await letSettle(page)
    await settled(send.run)
  })

  test("in a low window the whole notice and both buttons are visible; the edge shows that the title is above, and the keyboard reaches it", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    const { dialog, notice, run, cancel } = await openDelete(page)
    await expect(dialog).toHaveCSS("background-image", "none")
    await select(page, "cu-1", false)
    await expect(notice).toBeVisible()
    for (const part of [notice, cancel, run]) await expect(part).toBeInViewport({ ratio: 1 })
    const title = dialog.getByRole("heading")
    await expect(title).not.toBeInViewport({ ratio: 1 })
    await expect(dialog).toHaveCSS("background-image", /linear-gradient/)
    await cancel.focus()
    await page.keyboard.press("Home")
    await expect(title).toBeInViewport({ ratio: 1 })
    await expect(dialog).toHaveCSS("background-image", "none")
  })

  test("contents of the product that change alone: the Dialog grows by half to each side, the start stays visible, and it stays in the window", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const { dialog, notice, acknowledge, run } = await openDelete(page)
    const title = dialog.getByRole("heading")
    // 製品の内容だけが変わり、ConfirmActionDialog は描画されない場合
    const resize = (height: string) => dialog.locator("ul").evaluate((e, h) => { e.style.minHeight = h }, height)
    const centre = async () => { const box = await boxOf(dialog); return box.y + box.height / 2 }
    const inWindow = async () => { const box = await boxOf(dialog); return box.y >= 15 && box.y + box.height <= 844 - 15 }
    for (const height of ["12rem", "60rem", "30rem", ""]) {
      await resize(height)
      expect(Math.abs((await centre()) - 422)).toBeLessThanOrEqual(1)
      await expect(title).toBeInViewport({ ratio: 1 })
    }
    // 知らせが現れた後は、中央からのずれを保ったまま、同じように伸びる
    const before = await boxOf(run)
    await select(page, "cu-1", false)
    await expect(notice).toBeVisible()
    await expectSamePlace(run, before)
    await settled(acknowledge)
    await acknowledge.click()
    const held = await centre()
    expect(held).toBeLessThan(422 - 10)
    await resize("8rem")
    expect(Math.abs((await centre()) - held)).toBeLessThanOrEqual(1)
    await resize("60rem")
    expect(await inWindow()).toBe(true)
    await expect(title).toBeInViewport({ ratio: 1 })
    await resize("")
    expect(Math.abs((await centre()) - held)).toBeLessThanOrEqual(1)
  })

  test("opened again while it closes: the Dialog is centred, and the action takes no pointer for 0.5 s again", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const { dialog, notice, cancel, run } = await openDelete(page)
    await select(page, "cu-1", false)
    await expect(notice).toBeVisible()
    await holdSettling(page)
    // 閉じる動きの間に開き直す（キーボード。ポインターは、開くボタンに届かない）
    await cancel.focus()
    await page.evaluate(() => {
      const open = document.querySelector<HTMLElement>("[data-testid=customers-delete-selected]")!
      const popup = document.querySelector<HTMLElement>("[data-testid=customers-delete-dialog]")!
      new MutationObserver((_, me) => { if (popup.hasAttribute("data-ending-style") || popup.hasAttribute("data-closed")) { me.disconnect(); (window as Any).__same = popup; open.click() } }).observe(popup, { attributes: true })
    })
    await page.keyboard.press("Enter")
    await expect(notice).toHaveCount(0)
    await openedOverlay(dialog)
    await expect(run).toHaveCSS("pointer-events", "none")
    const box = await boxOf(dialog)
    expect(Math.abs(box.y + box.height / 2 - 422)).toBeLessThanOrEqual(1)
    await letSettle(page)
    await settled(run)
  })

  test("the focus stays in the Dialog when the target changes while the action has it", async ({ page }) => {
    const { dialog, run, notice } = await openDelete(page)
    await run.focus()
    await select(page, "cu-1", false)
    await expect(notice).toBeVisible()
    await expect(run).toBeDisabled()
    await expect(dialog).toBeFocused()
    expect(await deletes(page)).toEqual([])
  })

  test.describe("device pixel ratio 1", () => {
    // CI の webkit-mobile（既定は 3）は、trace を記録すると広い画面の描画が遅い（data-display.spec.ts の同じ指定を参照）
    test.use({ deviceScaleFactor: 1 })
    for (const gap of [0, 80, 250, 450])
      test(`Operational Dashboard: a second press ${gap} ms after 却下 at the same place does not reject; the keyboard and Cancel work at once`, async ({ page, isMobile }) => {
        await page.setViewportSize({ width: 1440, height: 900 })
        await reference(page, "pages-operational-dashboard")
        const reject = page.locator("[data-testid^=ops-reject-]").first()
        await expect(reject).toBeVisible()
        const { dialog, run, cancel } = partsOf(page.locator("[data-slot=confirm-action-dialog], [role=alertdialog]"))
        const done = page.locator("[data-testid^=ops-application-done-]")
        const openIt = async () => {
          await reject.focus()
          await page.keyboard.press("Enter")
          await openedOverlay(dialog)
        }
        // 「却下する」が現れる位置を調べ、「却下」をその高さに置く
        await openIt()
        const target = await boxOf(run)
        await holdSettling(page)
        await cancel.click()
        await expect(dialog).toBeHidden()
        await letSettle(page, false)
        const row = await boxOf(reject)
        await reject.evaluate((e, by) => {
          let scroller = e.parentElement!
          while (scroller !== document.documentElement && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement!
          scroller.scrollBy({ top: by, behavior: "instant" })
        }, row.y + row.height / 2 - target.y - target.height / 2)
        const now = await boxOf(reject)
        const at = { x: (Math.max(now.x, target.x) + Math.min(now.x + now.width, target.x + target.width)) / 2, y: now.y + now.height / 2 }
        expect(at.x > target.x && at.x < target.x + target.width && at.y > target.y && at.y < target.y + target.height).toBe(true)
        await afterPress(page)

        await holdSettling(page)
        await tap(page, isMobile, at)
        if (gap) await page.waitForTimeout(gap)
        await tap(page, isMobile, at)
        await expect(dialog.or(done)).toBeVisible()
        await afterPress(page)
        await expect(done).toHaveCount(0)
        await openedOverlay(dialog)
        await expect(run).toHaveCSS("pointer-events", "none")
        // キャンセルは、すぐに押せる
        await tap(page, isMobile, await pointOf(cancel))
        await expect(dialog).toBeHidden()
        // キーボードでは、開いた直後に実行できる
        await openIt()
        await expect(run).toHaveCSS("pointer-events", "none")
        await run.focus()
        await page.keyboard.press("Enter")
        await expect(done).toHaveCount(1)
      })
  })

  test("the entry field stays visible when the window gets lower, and the Dialog is centred in it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/#/confirmation")
    await page.getByTestId("confirm-workspace-open").click()
    const { dialog } = partsOf(page.getByTestId("confirm-workspace"))
    await openedOverlay(dialog)
    const field = dialog.getByRole("textbox")
    await field.fill("九州")
    await page.setViewportSize({ width: 390, height: 300 })
    await expect.poll(async () => { const box = await boxOf(dialog); return Math.abs(box.y + box.height / 2 - 150) }).toBeLessThanOrEqual(1)
    await expect(field).toBeFocused()
    await expect(field).toBeInViewport({ ratio: 1 })
    await field.fill("九州支店")
    await afterPress(page)
    await expect(field).toBeInViewport({ ratio: 1 })
  })

  test("the Dialog is centred again when the window changes its size", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const { dialog, notice } = await openDelete(page)
    await select(page, "cu-1", false)
    await expect(notice).toBeVisible()
    await page.setViewportSize({ width: 1280, height: 700 })
    await expect.poll(async () => { const box = await boxOf(dialog); return Math.abs(box.y + box.height / 2 - 350) }).toBeLessThanOrEqual(1)
  })
})

// ---------------------------------------------------------------- 入力の破棄の確認（unsaved-changes.tsx）
test.describe("press origin: the confirmation before the input is discarded", { tag: "@webkit" }, () => {
  const tap = async (page: Page, isMobile: boolean, at: At) => {
    if (isMobile) await page.touchscreen.tap(at.x, at.y)
    else await page.mouse.click(at.x, at.y)
  }
  const boxOf = async (target: Locator) => (await target.boundingBox())!
  const parts = (page: Page) => {
    const dialog = page.locator("[data-slot=unsaved-changes-dialog], [data-slot=discard-changes-alert]")
    return {
      dialog,
      keep: dialog.locator("[data-slot=alert-dialog-cancel]"),
      discard: dialog.getByRole("button", { name: "変更を破棄" }),
      save: dialog.getByRole("button", { name: "保存して移動" }),
    }
  }
  type Case = {
    name: string
    hash: string
    size: { width: number; height: number }
    button: "discard" | "save"
    setup: (page: Page) => Promise<void>
    opener: (page: Page) => Locator
    input: (page: Page) => Locator
    value: string
  }
  const demo = {
    hash: "unsaved-changes",
    setup: (page: Page) => page.locator("#uc-name-input").fill("佐藤"),
    opener: (page: Page) => page.getByTestId("uc-app").getByRole("button", { name: "ヘルプ" }),
    input: (page: Page) => page.locator("#uc-name-input"),
    value: "佐藤",
  }
  const cases: Case[] = [
    { ...demo, name: "Unsaved Changes, 変更を破棄", size: { width: 520, height: 900 }, button: "discard" },
    { ...demo, name: "Unsaved Changes, 保存して移動", size: { width: 520, height: 900 }, button: "save" },
    {
      name: "Record Create, 変更を破棄",
      hash: "pages-record-create",
      size: { width: 1024, height: 600 },
      button: "discard",
      setup: (page) => page.locator("#record-create-name").fill("株式会社試し"),
      opener: (page) => page.getByTestId("record-create-cancel"),
      input: (page) => page.locator("#record-create-name"),
      value: "株式会社試し",
    },
    {
      // 項目が 1 つの小さな Dialog（例の 2 つ目の項目を隠す）
      name: "DiscardChangesAlert of a small Dialog, 変更を破棄",
      hash: "create-edit",
      size: { width: 1440, height: 900 },
      button: "discard",
      setup: async (page) => {
        await page.getByTestId("member-open").click()
        await openedOverlay(page.getByTestId("member-dialog"))
        await page.locator("#member-name").fill("山田")
        await page.addStyleTag({ content: "[data-testid=member-dialog] [data-slot=field]:has(#member-email) { display: none !important }" })
      },
      opener: (page) => page.getByTestId("member-dialog").locator("[data-slot=dialog-footer]").getByRole("button", { name: "キャンセル" }),
      input: (page) => page.locator("#member-name"),
      value: "山田",
    },
  ]
  const openByKey = async (page: Page, c: Case) => {
    await c.opener(page).focus()
    await page.keyboard.press("Enter")
    await openedOverlay(parts(page).dialog)
  }

  for (const c of cases)
    for (const gap of [80, 250])
      test(`${c.name}: a second press ${gap} ms after the one that opened the confirmation keeps the input; the keyboard and 編集を続ける work at once`, async ({ page, isMobile }) => {
        await page.setViewportSize(c.size)
        await page.goto(`/#/${c.hash}`)
        await c.setup(page)
        const { dialog, keep, discard, save } = parts(page)
        const button = c.button === "save" ? save : discard
        // 確認のボタンが現れる位置を調べ、確認を開く操作をその高さに置く
        await openByKey(page, c)
        await settled(button)
        const target = await boxOf(button)
        await page.keyboard.press("Escape")
        await expect(dialog).toBeHidden()
        const row = await boxOf(c.opener(page))
        await c.opener(page).evaluate((e, by) => {
          let scroller = e.parentElement!
          while (scroller !== document.documentElement && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement!
          scroller.scrollBy({ top: by, behavior: "instant" })
        }, row.y + row.height / 2 - target.y - target.height / 2)
        const now = await boxOf(c.opener(page))
        const [left, right] = [Math.max(now.x, target.x), Math.min(now.x + now.width, target.x + target.width)]
        const [top, bottom] = [Math.max(now.y, target.y), Math.min(now.y + now.height, target.y + target.height)]
        expect(right - left).toBeGreaterThan(4)
        expect(bottom - top).toBeGreaterThan(4)
        const at = { x: (left + right) / 2, y: (top + bottom) / 2 }
        await afterPress(page)

        await holdSettling(page)
        await tap(page, isMobile, at)
        await page.waitForTimeout(gap)
        await tap(page, isMobile, at)
        await afterPress(page)
        await openedOverlay(dialog)
        await expect(c.input(page)).toHaveValue(c.value)
        await expect(button).toHaveCSS("pointer-events", "none")
        if (c.hash !== "create-edit") await expect(dialog).toHaveAttribute("data-phase", "confirm")
        // 「編集を続ける」は、すぐに押せる
        await tap(page, isMobile, await pointOf(keep))
        await expect(dialog).toBeHidden()
        await expect(c.input(page)).toHaveValue(c.value)
        // キーボードでは、開いた直後に破棄できる
        await openByKey(page, c)
        await expect(discard).toHaveCSS("pointer-events", "none")
        await discard.focus()
        await page.keyboard.press("Enter")
        await expect(dialog).toBeHidden()
        await expect(c.input(page)).toHaveCount(0)
      })

  test("opened again while it closes: 変更を破棄 takes no pointer for 0.5 s again, then it works", async ({ page, isMobile }) => {
    await page.goto("/#/unsaved-changes")
    await demo.setup(page)
    const { dialog, keep, discard, save } = parts(page)
    await openByKey(page, cases[0])
    await settled(discard)
    await holdSettling(page)
    await page.evaluate(() => {
      const popup = document.querySelector<HTMLElement>("[data-slot=unsaved-changes-dialog]")!
      const open = [...document.querySelectorAll<HTMLElement>("[data-testid=uc-app] nav button")].at(-1)!
      new MutationObserver((_, me) => { if (popup.hasAttribute("data-ending-style") || popup.hasAttribute("data-closed")) { me.disconnect(); (window as Any).__reopened = true; open.click() } }).observe(popup, { attributes: true })
    })
    await keep.focus()
    await page.keyboard.press("Enter")
    await expect.poll(() => page.evaluate(() => (window as Any).__reopened)).toBe(true)
    await openedOverlay(dialog)
    for (const button of [discard, save]) await expect(button).toHaveCSS("pointer-events", "none")
    await letSettle(page)
    await settled(save)
    await settled(discard)
    await tap(page, isMobile, await pointOf(discard))
    await expect(page.getByTestId("uc-app")).toHaveAttribute("data-page", "help")
  })

  test("waiting for a save that fails: the buttons that appear in the open confirmation take no pointer for 0.5 s", async ({ page, isMobile }) => {
    await page.goto("/#/forms-app?page=settings")
    const name = page.locator("#settings-company-name")
    await expect(name).toBeVisible()
    await page.evaluate(() => Object.assign((window as Any).__fdFormsServer, { saveMode: "fail" }))
    await page.evaluate(() => void ((window as Any).__fdFormsServer.hold.save = true))
    await name.fill("保存中に移動")
    await page.getByTestId("settings-company-save").click()
    await expect.poll(() => page.evaluate(() => (window as Any).__fdFormsServer.held.length)).toBe(1)
    if (isMobile) {
      await page.getByRole("button", { name: "メニュー" }).first().click()
      await openedOverlay(page.locator("[data-slot=sidebar][data-mobile=true]"))
    }
    await page.locator("[data-slot=sidebar]").getByRole("link", { name: "顧客", exact: true }).click()
    const { dialog, keep, discard, save } = parts(page)
    await openedOverlay(dialog)
    await expect(dialog).toHaveAttribute("data-phase", "waiting")
    await expect(discard).toHaveCount(0)
    await holdSettling(page)
    await page.evaluate(() => (window as Any).__fdFormsServer.release({}))
    await expect(dialog).toHaveAttribute("data-phase", "confirm")
    await expect(discard).toBeVisible()
    for (const button of [discard, save]) {
      await expect(button).toHaveCSS("pointer-events", "none")
      await tap(page, isMobile, await pointOf(button))
      await afterPress(page)
      await expect(dialog).toHaveAttribute("data-phase", "confirm")
      await expect(name).toHaveValue("保存中に移動")
    }
    await expect(keep).toHaveText("編集を続ける")
    await letSettle(page)
    await settled(discard)
    await tap(page, isMobile, await pointOf(discard))
    await expect(page.getByTestId("forms-customers")).toBeVisible()
  })
})

// ---------------------------------------------------------------- System Banner のお知らせ
test.describe("press origin: the notices of the System Banner", { tag: "@webkit" }, () => {
  const names = ["書き出し", "契約の管理", "顧客の取り込み"]
  const notice = (index: number, action?: string) => ({ id: `n${index}`, condition: "maintenance", scope: "pages", timing: "upcoming", dismissible: true, title: `${names[index]}のメンテナンスを行います`, impact: "この間、利用できません。", action2: action })
  const setBanner = (page: Page, next: unknown) => page.evaluate((n) => (window as Any).__sb.set(n), next)
  /** 示しているお知らせ（上から） */
  const shown = (page: Page) => page.locator("[data-slot=system-banner-details] li, [data-placement=flow] [data-issue]").evaluateAll((all) => all.map((e) => e.getAttribute("data-issue")))
  const closeOf = (page: Page, index: number) => page.locator(`button[data-issue-control=n${index}], [data-issue=n${index}] > button[aria-label]`).first()
  const openBanner = async (page: Page, placement: string, action?: string) => {
    await harness(page, "system-banner-harness.tsx")
    await page.goto(`/ssr.html?placement=${placement}`)
    await expect(page.getByTestId("sb-save")).toBeVisible()
    await setBanner(page, { issues: names.map((_, i) => notice(i, action)) })
    if (placement === "header") {
      await page.locator("[data-slot=system-banner-item]").click()
      await openedOverlay(page.locator("[data-slot=system-banner-details]"))
    } else {
      await page.locator("[data-slot=system-banner-more]").click()
    }
    await expect.poll(() => shown(page)).toEqual(["n0", "n1", "n2"])
    // 現れたときに、画面のほかの操作の位置に来たもの（flow の「状態を確認」は「保存」の位置）が、押せるようになるまで待つ
    for (const button of await page.locator("[data-slot=system-banner-details], [data-placement=flow]").getByRole("button").all()) await settled(button)
  }

  for (const placement of ["header", "flow"]) {
    for (const width of [390, 1280]) {
      test(`${placement}, ${width} px: a second press on the close button does not close the next notice`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: 844 })
        await openBanner(page, placement)
        const at = await pointOf(closeOf(page, 0))
        await holdSettling(page)
        await press(page, info, at)
        await expect.poll(() => shown(page)).toEqual(["n1", "n2"])
        // 次のお知らせの閉じるボタンが、同じ場所に来ている
        const next = (await closeOf(page, 1).boundingBox())!
        expect(at.x > next.x && at.x < next.x + next.width && at.y > next.y && at.y < next.y + next.height).toBe(true)
        await press(page, info, at)
        await afterPress(page)
        expect(await shown(page)).toEqual(["n1", "n2"])
        await letSettle(page)
        await settled(closeOf(page, 1))
        await press(page, info, at)
        await expect.poll(() => shown(page)).toEqual(["n2"])
      })
    }

    test(`${placement}: a second press on the action of a notice does not run the action of the next one`, async ({ page }, info) => {
      await openBanner(page, placement, "状態を確認")
      const at = await pointOf(page.getByRole("button", { name: "状態を確認" }).first())
      await holdSettling(page)
      await press(page, info, at)
      await expect.poll(() => shown(page)).toEqual(["n1", "n2"])
      await press(page, info, at)
      await afterPress(page)
      expect(await shown(page)).toEqual(["n1", "n2"])
      await letSettle(page)
      await settled(page.getByRole("button", { name: "状態を確認" }).first())
      await press(page, info, at)
      await expect.poll(() => shown(page)).toEqual(["n2"])
    })

    test(`${placement}: a button that did not move, and the keyboard, work at once`, async ({ page }, info) => {
      await openBanner(page, placement)
      const [first, last] = [await pointOf(closeOf(page, 0)), await pointOf(closeOf(page, 2))]
      await holdSettling(page)
      await press(page, info, last)
      await expect.poll(() => shown(page)).toEqual(["n0", "n1"])
      await press(page, info, first)
      await expect.poll(() => shown(page)).toEqual(["n1"])
      // n1 は n0 の場所に来たため、ポインターを受け取らない。キーボードではすぐに閉じられる
      await expect(closeOf(page, 1)).toHaveCSS("pointer-events", "none")
      await closeOf(page, 1).focus()
      await page.keyboard.press("Enter")
      await expect(page.locator("[data-slot=system-banner]")).toHaveAttribute("data-empty")
    })
  }

  test("header: the button that opens the notices works at once after a notice was closed", async ({ page }, info) => {
    await openBanner(page, "header")
    const trigger = await pointOf(page.locator("[data-slot=system-banner-item]"))
    await holdSettling(page)
    await press(page, info, await pointOf(closeOf(page, 0)))
    await expect.poll(() => shown(page)).toEqual(["n1", "n2"])
    await press(page, info, trigger)
    await expect(page.locator("[data-slot=system-banner-details]")).toHaveCount(0)
  })
})
