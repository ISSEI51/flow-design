import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { acceptsPointer } from "./helpers"
import { collectPageErrors } from "./page-errors"

// 閉じた面を押した場所での次の押下を、後ろの操作に渡さない（registry/lib/closed-layer.ts）。
// 画面は src/ssr/closing-layer-harness.tsx。後ろは、ウィンドウの全体を占める 1 つのボタンで、位置は字体に依らない。
// mobile は実際のタッチ（CDP）、webkit-mobile は touchscreen.tap。
collectPageErrors(test)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any
type At = { x: number; y: number }
const KINDS = ["dialog", "alert-dialog", "sheet", "sheet-view", "drawer", "popover", "menu", "select", "combobox", "date-picker", "command", "toast"]

const touch = async (page: Page) => {
  const cdp = await page.context().newCDPSession(page)
  return {
    down: (at: At) => cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] }),
    up: () => cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }),
    cancel: () => cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] }),
  }
}
/** 押してから離すまでを分ける。webkit-mobile の tap は、保持できない */
const holdPress = async (page: Page, info: TestInfo, at: At) => {
  if (info.project.name === "mobile") {
    const finger = await touch(page)
    await finger.down(at)
    return finger.up
  }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  return () => page.mouse.up()
}
const press = async (page: Page, info: TestInfo, at: At) => {
  if (info.project.name === "webkit-mobile") return page.touchscreen.tap(at.x, at.y)
  if (info.project.name === "mobile") {
    const finger = await touch(page)
    await finger.down(at)
    return finger.up()
  }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.up()
}
/** 何も起きないことを確かめる前に、離した後の click の処理が終わるまで待つ */
const afterPress = (page: Page) => page.evaluate(() => new Promise((done) => setTimeout(() => requestAnimationFrame(() => done(null)), 300)))

const innerOf = (page: Page, kind: string) =>
  kind === "toast"
    ? page.getByRole("button", { name: "元に戻す" })
    : kind === "date-picker"
      ? page.locator("[data-slot=calendar] td button").nth(10)
      : page.locator("[data-inner]")
/** 後ろの操作と面の中の操作が動いた回数 */
const count = (page: Page, call: string) => page.evaluate((c) => ((window as Any).__layer.calls as string[]).filter((x) => x === c).length, call)
/** その位置の押下を、後ろの操作が受け取るまで待つ */
const reachable = (page: Page, at: At) =>
  expect.poll(() => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.hasAttribute("data-behind"), at)).toBe(true)

/**
 * 押下を止める 0.5 秒（closed-layer.ts の SETTLE_MS）だけを、letSettle まで進めない。CI では 1 回の操作に 0.4 秒かかることがあるため。
 * 時間が終わったかは、押し始めた時刻（event.timeStamp）でも比べるため、この時計も 100 分の 1 の速さにし、letSettle で 0.5 秒進める
 */
const holdSettling = (page: Page) =>
  page.evaluate(() => {
    const w = window as Any
    if (!w.__clock) {
      const real = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp")!.get!
      const from = real.call(new Event("time")) as number
      w.__clock = { passed: 0 }
      Object.defineProperty(Event.prototype, "timeStamp", { configurable: true, get() { return from + (real.call(this) - from) / 100 + w.__clock.passed } })
    }
    const set = window.setTimeout.bind(window) as Any
    const held: (() => void)[] = []
    window.setTimeout = ((run: () => void, ms?: number, ...args: unknown[]) => (ms === 500 && new Error().stack!.includes("closed-layer") ? -held.push(run) : set(run, ms, ...args))) as Any
    w.__held = held
    w.__letSettle = () => {
      if (!held.length) return false
      window.setTimeout = set
      w.__clock.passed += 500
      for (const run of held) run()
      return true
    }
  })

async function open(page: Page, kind: string, { waits = false, slow = false, next = false, hold = true } = {}): Promise<At> {
  await page.route("**/ssr.html*", async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace("/src/ssr/client.tsx", "/src/ssr/closing-layer-harness.tsx") })
  })
  await page.goto(`/ssr.html?kind=${kind}${waits ? "&waits" : ""}${next ? "&next" : ""}`)
  await page.waitForFunction(() => (window as Any).__layer)
  if (slow) await page.addStyleTag({ content: "[data-ending-style] { transition-duration: 60s !important }" })
  if (hold) await holdSettling(page)
  return reopen(page, kind)
}
async function reopen(page: Page, kind: string): Promise<At> {
  if (kind === "toast") await page.evaluate(() => (window as Any).__toast())
  else if (kind === "date-picker") await page.getByRole("button", { name: /カレンダー/ }).click()
  // Select は、トリガーを使った後は閉じても DOM に残り、hidden になる
  else if (kind === "select") await page.locator("[data-trigger]").click()
  else await page.evaluate(() => (window as Any).__layer.set(true))
  const inner = innerOf(page, kind)
  // 開く動きが終わり、操作が止まるまで待つ（trial の click は、実際の押下を送るため使わない）
  await acceptsPointer(inner)
  await inner.hover()
  const box = (await inner.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
/** 文書の外（window）に、閉じた面の規則の受け取りが残っているか。addEventListener の前に置く */
const watchListeners = (page: Page) =>
  page.addInitScript(() => {
    const live = new Set<string>()
    const { addEventListener: add, removeEventListener: remove } = window
    const own = (type: string, listener: Any) => type === "beforeinput" && listener?.name === "onEvent"
    window.addEventListener = function (this: Window, type: string, listener: Any, options: Any) {
      if (own(type, listener)) live.add(type)
      return add.call(this, type, listener, options)
    } as Any
    window.removeEventListener = function (this: Window, type: string, listener: Any, options: Any) {
      if (own(type, listener)) live.delete(type)
      return remove.call(this, type, listener, options)
    } as Any
    ;(window as Any).__listening = () => live.size > 0
  })
const listening = (page: Page) => page.evaluate(() => (window as Any).__listening() as boolean)
/** 時間は、面のない画面を描画してから数え始める */
const letSettle = (page: Page) => expect.poll(() => page.evaluate(() => (window as Any).__letSettle())).toBe(true)

test.describe("閉じた面を押した場所での次の押下", { tag: "@webkit" }, () => {
  for (const kind of KINDS) {
    test(`${kind}：面がなくなった直後の 2 回目の押下は、後ろの操作を動かさない。少し後の押下は動かす`, async ({ page }, info) => {
      const at = await open(page, kind)
      await press(page, info, at)
      await expect(innerOf(page, kind)).toBeHidden()
      await reachable(page, at)
      expect(await count(page, "inner")).toBe(1)
      await press(page, info, at)
      await afterPress(page)
      expect(await count(page, "behind down")).toBe(0)
      expect(await count(page, "behind mousedown")).toBe(0)
      expect(await count(page, "behind")).toBe(0)
      await letSettle(page)
      await press(page, info, at)
      await expect.poll(() => count(page, "behind")).toBe(1)
    })
  }

  // 閉じる動きの間、面は見えていても押下を受け取らない
  for (const kind of ["popover", "menu", "select", "combobox"]) {
    test(`${kind}：閉じる動きの途中の 2 回目の押下は、後ろの操作を動かさない`, async ({ page }, info) => {
      const at = await open(page, kind, { slow: true })
      await press(page, info, at)
      await reachable(page, at)
      await press(page, info, at)
      await afterPress(page)
      await expect(innerOf(page, kind)).toBeVisible()
      expect(await count(page, "behind")).toBe(0)
    })
  }

  for (const kind of ["dialog", "drawer", "popover", "menu"]) {
    test(`${kind}：押した後に照会の応答で閉じても、同じ場所の押下は後ろの操作を動かさない`, async ({ page }, info) => {
      const at = await open(page, kind, { waits: true })
      await press(page, info, at)
      await press(page, info, at)
      // 開いている面の中の操作は、続けて押せる
      await expect.poll(() => count(page, "inner")).toBe(2)
      await page.evaluate(() => (window as Any).__layer.set(false))
      await expect(innerOf(page, kind)).toBeHidden()
      await press(page, info, at)
      await afterPress(page)
      expect(await count(page, "behind")).toBe(0)
    })
  }

  for (const kind of ["dialog", "popover", "menu", "select", "toast"]) {
    test(`${kind}：時間の中で始めた押下は、時間が終わった後に離しても、後ろの操作を動かさない。次の押下は動かす`, async ({ page, isMobile, browserName }, info) => {
      test.skip(isMobile && browserName === "webkit", "tap は保持できない")
      const at = await open(page, kind)
      await press(page, info, at)
      await expect(innerOf(page, kind)).toBeHidden()
      await reachable(page, at)
      const release = await holdPress(page, info, at)
      await letSettle(page)
      await afterPress(page)
      await release()
      await afterPress(page)
      expect(await count(page, "behind")).toBe(0)
      expect(await count(page, "behind mousedown")).toBe(0)
      await press(page, info, at)
      await expect.poll(() => count(page, "behind")).toBe(1)
    })
  }

  test("止めた押下が、離すか、スクロールで取り消されると、受け取りを外す", async ({ page, isMobile, browserName }, info) => {
    test.skip(isMobile && browserName === "webkit", "tap は保持できない")
    await watchListeners(page)
    const at = await open(page, "dialog")
    expect(await listening(page)).toBe(true)
    const closeAndHold = async <T,>(hold: () => Promise<T>) => {
      await press(page, info, at)
      await expect(innerOf(page, "dialog")).toBeHidden()
      await reachable(page, at)
      const held = await hold()
      await letSettle(page)
      await afterPress(page)
      expect(await listening(page)).toBe(true)
      return held
    }
    const again = async () => {
      await holdSettling(page)
      await reopen(page, "dialog")
    }
    await (await closeAndHold(() => holdPress(page, info, at)))()
    // click ですぐに終わる（click がない押下を終えるまでの 0.7 秒を待たない）
    await afterPress(page)
    expect(await listening(page)).toBe(false)
    if (info.project.name !== "mobile") {
      // 押し始めた操作がなくなると、click は届かない
      await again()
      const release = await closeAndHold(() => holdPress(page, info, at))
      await page.locator("[data-behind]").evaluate((e) => e.remove())
      await release()
      await expect.poll(() => listening(page)).toBe(false)
      return
    }
    // 取り消された押下には click がない
    await again()
    const finger = await touch(page)
    await closeAndHold(() => finger.down(at))
    await finger.cancel()
    await expect.poll(() => listening(page)).toBe(false)
    await press(page, info, at)
    await expect.poll(() => count(page, "behind")).toBe(1)
  })

  // 面を DOM に残す場合（Select、keepMounted）。もう一度開いて閉じても、時間を数え直す
  // 1 回目に閉じたときの時間が、開いている間に終わっても、2 回目に閉じた後に終わっても、2 回目の後の押下は止める
  for (const [kind, ends] of [["select", "開いている間"], ["select", "閉じた後"], ["dialog-kept", "開いている間"], ["dialog-kept", "閉じた後"]] as const) {
    test(`${kind}：時間の中でもう一度開いて閉じても、同じ場所の押下は、時間の間だけ止める（前の時間は${ends}に終わる）`, async ({ page }, info) => {
      const at = await open(page, kind)
      await press(page, info, at)
      await expect(innerOf(page, kind)).toBeHidden()
      const timers = () => page.evaluate(() => (window as Any).__held.length as number)
      await expect.poll(timers).toBeGreaterThan(0)
      await afterPress(page)
      const first = await timers()
      if (kind === "select") {
        await page.locator("[data-trigger]").focus()
        await page.keyboard.press("Enter")
      } else await page.evaluate(() => (window as Any).__layer.set(true))
      await innerOf(page, kind).hover()
      const endFirst = () => page.evaluate((n) => (window as Any).__held.splice(0, n).forEach((run: () => void) => run()), first)
      if (ends === "開いている間") await endFirst()
      await page.keyboard.press("Escape")
      await expect(innerOf(page, kind)).toBeHidden()
      await expect.poll(timers).toBeGreaterThan(ends === "開いている間" ? 0 : first)
      if (ends === "閉じた後") await endFirst()
      await reachable(page, at)
      await press(page, info, at)
      await afterPress(page)
      expect(await count(page, "behind")).toBe(0)
      await letSettle(page)
      await press(page, info, at)
      await expect.poll(() => count(page, "behind")).toBe(1)
    })
  }

  test("別の面が後からなくなっても、前に閉じた面の時間を数え直さない", async ({ page }, info) => {
    const at = await open(page, "dialog")
    await press(page, info, at)
    await expect(innerOf(page, "dialog")).toBeHidden()
    const timers = () => page.evaluate(() => (window as Any).__held.length as number)
    await expect.poll(timers).toBeGreaterThan(0)
    await afterPress(page)
    const first = await timers()
    // 次の Dialog は、押さずに閉じる
    await reopen(page, "dialog")
    await page.keyboard.press("Escape")
    await expect(innerOf(page, "dialog")).toBeHidden()
    await expect.poll(timers).toBeGreaterThan(first)
    await reachable(page, at)
    await page.evaluate((n) => (window as Any).__held.splice(0, n).forEach((run: () => void) => run()), first)
    await press(page, info, at)
    await expect.poll(() => count(page, "behind")).toBe(1)
  })

  test("面の中の open の shadow root のボタンを押した場合も、後ろの操作を動かさない", async ({ page }, info) => {
    const at = await open(page, "dialog-shadow")
    await press(page, info, at)
    await expect(innerOf(page, "dialog-shadow")).toBeHidden()
    expect(await count(page, "inner")).toBe(1)
    await reachable(page, at)
    await press(page, info, at)
    await afterPress(page)
    expect(await count(page, "behind")).toBe(0)
  })

  test("約 15 px 離れた押下は止め、約 28 px 離れた押下は動かす", async ({ page }, info) => {
    const at = await open(page, "dialog")
    await press(page, info, at)
    await expect(innerOf(page, "dialog")).toBeHidden()
    await reachable(page, at)
    await press(page, info, { x: at.x + 9, y: at.y + 12 })
    await afterPress(page)
    expect(await count(page, "behind")).toBe(0)
    await press(page, info, { x: at.x + 20, y: at.y + 20 })
    await expect.poll(() => count(page, "behind")).toBe(1)
  })

  // 中のボタンで値が変わる欄と、何も開かないことを示す属性
  test("同じ場所の数値と日付の欄、aria-haspopup=false のボタンは、文字の入力欄や開くボタンとみなさない", async ({ page }, info) => {
    const at = await open(page, "dialog")
    await press(page, info, at)
    await expect(innerOf(page, "dialog")).toBeHidden()
    await page.locator("[data-behind]").evaluate((e) => e.setAttribute("aria-haspopup", "false"))
    await press(page, info, at)
    await afterPress(page)
    expect(await count(page, "behind")).toBe(0)
    for (const type of ["number", "date", "search"]) {
      await page.evaluate((type) => {
        document.querySelector("#next-field")?.remove()
        const input = Object.assign(document.createElement("input"), { id: "next-field", type })
        input.style.cssText = "position: fixed; inset: 0; width: 100%"
        document.body.append(input)
      }, type)
      await press(page, info, at)
      await afterPress(page)
      await expect(page.locator("#next-field"), type).not.toBeFocused()
    }
  })

  test("前に閉じた面の時間が終わっても、後に閉じた面を押した場所の押下は止める", async ({ page }, info) => {
    await open(page, "dialog")
    await page.keyboard.press("Escape")
    await expect(innerOf(page, "dialog")).toBeHidden()
    await expect.poll(() => page.evaluate(() => (window as Any).__held.length)).toBeGreaterThan(0)
    const at = await reopen(page, "dialog")
    await press(page, info, at)
    await reachable(page, at)
    // 1 つ目の Dialog の時間だけを進める
    await page.evaluate(() => (window as Any).__held.shift()())
    await press(page, info, at)
    await afterPress(page)
    expect(await count(page, "behind")).toBe(0)
  })

  test("指を置いている間に Dialog が閉じても、離した位置の後ろの操作を動かさない", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "タッチを保持できるのは CDP だけ")
    const at = await open(page, "dialog", { waits: true })
    const finger = await touch(page)
    await finger.down(at)
    await page.evaluate(() => (window as Any).__layer.set(false))
    await reachable(page, at)
    // 時間が終わった後に離しても同じ
    await letSettle(page)
    await afterPress(page)
    await finger.up()
    await afterPress(page)
    expect(await count(page, "behind")).toBe(0)
    expect(await count(page, "behind mousedown")).toBe(0)
  })
})

test.describe("止めない操作", { tag: "@webkit" }, () => {
  for (const kind of ["dialog", "menu", "toast"]) {
    test(`${kind}：なくなった直後でも、別の場所の押下、キーボード、click() はすぐに動く`, async ({ page }, info) => {
      const at = await open(page, kind)
      await press(page, info, at)
      await expect(innerOf(page, kind)).toBeHidden()
      const behind = page.locator("[data-behind]")
      await behind.evaluate((e: HTMLElement) => e.click())
      expect(await count(page, "behind")).toBe(1)
      await behind.focus()
      await page.keyboard.press("Enter")
      await expect.poll(() => count(page, "behind")).toBe(2)
      await press(page, info, { x: at.x + 40, y: at.y })
      await expect.poll(() => count(page, "behind")).toBe(3)
    })
  }

  test("止めた押下を保持している間も、キーボードは動く", async ({ page, isMobile, browserName }, info) => {
    test.skip(isMobile && browserName === "webkit", "tap は保持できない")
    const at = await open(page, "dialog")
    await press(page, info, at)
    await expect(innerOf(page, "dialog")).toBeHidden()
    await reachable(page, at)
    const release = await holdPress(page, info, at)
    await page.locator("[data-behind]").focus()
    await page.keyboard.press("Enter")
    await expect.poll(() => count(page, "behind")).toBe(1)
    await release()
    await afterPress(page)
    expect(await count(page, "behind")).toBe(1)
  })

  test("マウスの右のボタンは止めない", async ({ page, isMobile }, info) => {
    test.skip(isMobile, "マウスだけ")
    const at = await open(page, "dialog")
    await press(page, info, at)
    await expect(innerOf(page, "dialog")).toBeHidden()
    await reachable(page, at)
    await page.mouse.click(at.x, at.y, { button: "right" })
    await expect.poll(() => count(page, "behind menu")).toBe(1)
    expect(await count(page, "behind down")).toBe(1)
    expect(await count(page, "behind mousedown")).toBe(1)
    // 続く左のボタンの押下は、止める
    await press(page, info, at)
    await afterPress(page)
    expect(await count(page, "behind")).toBe(0)
  })

  // Select の選択肢は、次の欄に重なることがある。続けて選ぶ操作と入力を妨げない
  for (const kind of ["select", "combobox", "dialog"]) {
    test(`${kind}：同じ場所でも、何かを開く操作と文字の入力欄は、すぐに動く`, async ({ page }, info) => {
      const at = await open(page, kind)
      const behind = page.locator("[data-behind]")
      await behind.evaluate((e) => e.setAttribute("aria-haspopup", "listbox"))
      await press(page, info, at)
      await expect(innerOf(page, kind)).toBeHidden()
      await press(page, info, at)
      await expect.poll(() => count(page, "behind")).toBe(1)
      await press(page, info, await reopen(page, kind))
      await expect(innerOf(page, kind)).toBeHidden()
      await page.evaluate(() => {
        const input = Object.assign(document.createElement("input"), { id: "next-field" })
        input.style.cssText = "position: fixed; inset: 0; width: 100%"
        document.body.append(input)
      })
      await press(page, info, at)
      await expect(page.locator("#next-field")).toBeFocused()
    })
  }

  test("続けて開いた次の確認は、同じ場所をすぐに押せる", async ({ page }, info) => {
    const at = await open(page, "dialog", { next: true })
    await press(page, info, at)
    await expect(innerOf(page, "dialog")).toBeHidden()
    await page.locator("[data-next]").hover()
    await press(page, info, at)
    await expect.poll(() => count(page, "next")).toBe(1)
    // 次の確認が閉じた後は、後ろの操作を動かさない
    await expect(page.locator("[data-next]")).toBeHidden()
    await press(page, info, at)
    await afterPress(page)
    expect(await count(page, "behind")).toBe(0)
  })

  test("閉じた後に文字を入力したら、同じ場所の操作もすぐに動く", async ({ page }, info) => {
    const at = await open(page, "sheet")
    await press(page, info, at)
    await expect(innerOf(page, "sheet")).toBeHidden()
    await page.evaluate(() => {
      const input = Object.assign(document.createElement("input"), { id: "next-field" })
      input.style.cssText = "position: fixed; top: 0; left: 0"
      document.body.append(input)
    })
    await page.locator("#next-field").focus()
    await page.keyboard.type("a")
    await press(page, info, at)
    await expect.poll(() => count(page, "behind")).toBe(1)
  })

  for (const kind of ["menu", "select"]) {
    test(`${kind}：外を押して閉じた直後に、同じ場所を押せる。選んだ直後に、もう一度開ける`, async ({ page }, info) => {
      await open(page, kind)
      const outside = { x: 12, y: page.viewportSize()!.height - 12 }
      await press(page, info, outside)
      await expect(innerOf(page, kind)).toBeHidden()
      expect(await count(page, "behind")).toBe(0)
      await press(page, info, outside)
      await expect.poll(() => count(page, "behind")).toBe(1)
      const at = await reopen(page, kind)
      await press(page, info, at)
      await expect(innerOf(page, kind)).toBeHidden()
      const trigger = (await page.locator("[data-trigger]").boundingBox())!
      await press(page, info, { x: trigger.x + trigger.width / 2, y: trigger.y + trigger.height / 2 })
      await expect(innerOf(page, kind)).toBeVisible()
    })
  }
})

// 時刻を決めた押下（CDP）。Playwright の WebKit は、応答しない間の押下に、応答した後の時刻を付けるため、ここでは確かめられない
// （macOS の Safari 26.3 の WebKit は、押した時刻を付ける）
test.describe("画面が応答しない間に始まった押下", () => {
  // 描画した後の時刻（ms）。画面は 1500ms 応答しない
  for (const [name, down, up, reaches] of [
    ["250ms に押して離した押下は、時間の後に届いても、後ろの操作を動かさない", 250, 300, 0],
    ["400ms に押し、時間が終わった 700ms に離した押下も動かさない", 400, 700, 0],
    ["時間が終わった 900ms に押した押下は動かす", 900, 950, 1],
  ] as const)
    test(name, async ({ page }, info) => {
      const at = await open(page, "dialog", { hold: false })
      await page.evaluate(() => {
        const w = window as Any
        const now = () => new Event("time").timeStamp
        w.__times = { downs: [] }
        window.addEventListener("pointerdown", (e) => w.__times.downs.push(e.timeStamp), true)
        const inner = document.querySelector("[data-inner]")!
        new MutationObserver((_, me) => {
          if (inner.isConnected) return
          me.disconnect()
          requestAnimationFrame(() => setTimeout(() => {
            w.__times.from = now()
            console.log(`blocked ${performance.timeOrigin + performance.now()}`)
            const end = Date.now() + 1500
            while (Date.now() < end);
            w.__times.to = now()
          }))
        }).observe(document.body, { childList: true, subtree: true })
      })
      const cdp = await page.context().newCDPSession(page)
      const blocked = page.waitForEvent("console", (message) => message.text().startsWith("blocked"))
      await press(page, info, at)
      const from = Number((await blocked).text().split(" ")[1])
      const send = (type: "down" | "up", ms: number) => {
        const timestamp = (from + ms) / 1000
        return info.project.name === "mobile"
          ? cdp.send("Input.dispatchTouchEvent", { type: type === "down" ? "touchStart" : "touchEnd", touchPoints: type === "down" ? [at] : [], timestamp })
          : cdp.send("Input.dispatchMouseEvent", { type: type === "down" ? "mousePressed" : "mouseReleased", ...at, button: "left", clickCount: 1, timestamp })
      }
      await Promise.all([send("down", down), send("up", up)])
      await afterPress(page)
      const times = await page.evaluate(() => (window as Any).__times as { downs: number[]; from: number; to: number })
      expect(times.downs).toHaveLength(2)
      expect(Math.abs(times.downs[1] - times.from - down), `the press must carry the time ${down} ms: ${JSON.stringify(times)}`).toBeLessThan(40)
      expect(await count(page, "behind")).toBe(reaches)
      // その次の押下は動く
      await press(page, info, at)
      await expect.poll(() => count(page, "behind")).toBe(reaches + 1)
    })
})

test.describe("ダッシュボードの確認", { tag: "@webkit" }, () => {
  const decided = (page: Page) => page.evaluate(() => (window as Any).__fdReference.control.requests("applications.decide").length as number)

  test("却下の確認を閉じた後の 2 回目の押下は、後ろの「承認」を動かさない。次の却下は、続けて確定できる", async ({ page }, info) => {
    await page.goto("/?locale=ja#/pages-operational-dashboard")
    const rejects = page.locator("[data-testid^=ops-reject-]")
    await expect(rejects.nth(2)).toBeVisible()
    const confirm = page.getByRole("alertdialog").getByRole("button").last()
    const ask = async () => {
      await rejects.first().click()
      await confirm.hover()
      const box = (await confirm.boundingBox())!
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    const at = await ask()
    // 残る行の「承認」を、確認のボタンの後ろに置く（配置は字体とウィンドウの幅で変わるため）
    await page.locator("[data-testid^=ops-approve-]").last().evaluate((e, { x, y }) => {
      document.body.append(Object.assign(document.createElement("style"), { textContent: `[data-behind-confirm] { position: fixed !important; left: ${x - 40}px; top: ${y - 20}px; width: 80px; height: 40px }` }))
      e.setAttribute("data-behind-confirm", "")
    }, at)
    await holdSettling(page)
    await press(page, info, at)
    await expect(confirm).toHaveCount(0)
    await press(page, info, at)
    await afterPress(page)
    expect(await decided(page)).toBe(1)
    // 時間が終わった後に離しても同じ
    if (info.project.name === "webkit-mobile") await letSettle(page)
    else {
      const release = await holdPress(page, info, at)
      await letSettle(page)
      await afterPress(page)
      await release()
      await afterPress(page)
      expect(await decided(page)).toBe(1)
    }
    await page.locator("[data-behind-confirm]").evaluate((e) => e.removeAttribute("data-behind-confirm"))
    await press(page, info, await ask())
    await expect.poll(() => decided(page)).toBe(2)
  })
})
