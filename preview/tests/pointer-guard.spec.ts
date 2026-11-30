import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { installLoadSimulation } from "./load-simulation"
import { collectPageErrors } from "./page-errors"
import { deliver, hovered, movedTo, pointerReady } from "./pointer-guard"

// ポインターの入力の確認（pointer-guard.ts）と、負荷の再現（load-simulation.ts）の検品。
// Mission Control の表示中の入力（届かない移動、座標が NaN の押下）は、検品の中で起こせない。届かない操作は、
// 操作を実行しない関数で置き換えて確かめる。実際の事象での確認は docs/web/pages/verification-stability.md の 4 章。
collectPageErrors(test)

const HTML = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{margin:0} .b{position:absolute;left:40px;width:120px;height:44px} #a{top:60px} #b{top:140px}
iframe{position:absolute;left:200px;top:60px;width:150px;height:100px;border:0}</style>
<button class="b" id="a">A</button><button class="b" id="b" disabled>B</button><iframe srcdoc="<body style='margin:0'>frame"></iframe>
<script>
  window.__seen = []
  for (const type of ["pointerdown", "click", "mousemove"]) document.addEventListener(type, (e) => window.__seen.push([type, e.isTrusted]), true)
</script>`

async function openFixture(page: Page) {
  await page.route("**/__pointer-guard", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: HTML }))
  await page.goto("/__pointer-guard")
}
const notes = (info: TestInfo) => info.annotations.filter((a) => a.type === "pointer-guard")
const sequence = (page: Page) => page.evaluate(() => window.__fdPointer!.seq)

test.describe("pointer guard (WebKit)", { tag: "@webkit" }, () => {
  test.skip(({ browserName }) => browserName !== "webkit", "WebKit のポインターの入力の確認")

  test("a delivered hover and a delivered move are confirmed in one attempt, without a note", async ({ page }, info) => {
    await openFixture(page)
    const before = await sequence(page)
    await page.locator("#a").hover()
    expect(await sequence(page)).toBeGreaterThan(before)
    expect(await hovered(page.locator("#a"), before)).toBe(true)
    // 無効なフォームの部品の上への移動も、mousemove が届く
    const mid = await sequence(page)
    await page.mouse.move(100, 162)
    expect(await movedTo(page, 100, 162, mid)).toBe(true)
    // 同じ座標への移動も、mousemove が届く
    const again = await sequence(page)
    await page.mouse.move(100, 162)
    expect(await movedTo(page, 100, 162, again)).toBe(true)
    expect(notes(info)).toEqual([])
  })

  test("a move to another point, or no move, is not taken as delivered", async ({ page }) => {
    await openFixture(page)
    await page.mouse.move(100, 82)
    const before = await sequence(page)
    // 届いていない（新しい mousemove がない）
    expect(await movedTo(page, 100, 82, before)).toBe(false)
    expect(await hovered(page.locator("#a"), before)).toBe(false)
    // 別の点に届いた（Mission Control の開閉の動きの間の、ずれた座標に当たる）
    await page.mouse.move(100, 82)
    expect(await movedTo(page, 300, 300, before)).toBe(false)
    expect(await hovered(page.locator("#b"), before)).toBe(false)
  })

  test("an undelivered action is repeated until it is delivered, and the retries are recorded", async ({ page }, info) => {
    await openFixture(page)
    let calls = 0
    // 最初の 2 回は、操作が届かない（何も実行しない）
    const attempts = await deliver(
      page,
      "mouse.move",
      async () => {
        if (++calls >= 3) await page.mouse.move(100, 82)
      },
      (before) => movedTo(page, 100, 82, before),
      10
    )
    expect(attempts).toBe(3)
    expect(calls).toBe(3)
    expect(notes(info).map((a) => a.description)).toEqual([
      "mouse.move：入力が届いていない。届くまでやり直す",
      expect.stringMatching(/^mouse\.move：3 回目で入力が届いた（\d+ms）$/),
    ])
  })

  test("an undelivered hover does not return until the pointer is over the element", async ({ page }) => {
    await openFixture(page)
    const a = page.locator("#a")
    let calls = 0
    let reachable = false
    let returned = false
    const pending = deliver(
      page,
      "locator.hover",
      async () => {
        calls++
        // 入力が届かない間は、何も実行しない
        if (reachable) await page.mouse.move(100, 82)
      },
      (before) => hovered(a, before),
      10
    ).then(() => (returned = true))
    await expect.poll(() => calls).toBeGreaterThan(3)
    expect(returned).toBe(false)
    expect(await a.evaluate((el) => el.matches(":hover"))).toBe(false)
    // 入力が届くようになる
    reachable = true
    await pending
    expect(returned).toBe(true)
    expect(await a.evaluate((el) => el.matches(":hover"))).toBe(true)
  })

  test("points outside the viewport and over an iframe are not checked", async ({ page }, info) => {
    await openFixture(page)
    const before = await sequence(page)
    expect(await movedTo(page, -5, -5, before)).toBeUndefined()
    expect(await movedTo(page, 100_000, 10, before)).toBeUndefined()
    expect(await movedTo(page, 250, 100, before)).toBeUndefined()
    // 確かめられない点への移動は、1 回で終わる
    await page.mouse.move(-5, -5)
    await page.mouse.move(250, 100)
    expect(notes(info)).toEqual([])
  })

  test("before a pointer action, the pointer is moved to where it already is, and the action follows", async ({ page }) => {
    await openFixture(page)
    await page.evaluate(() => {
      const w = window as unknown as { __moves: [string, number, number][] }
      w.__moves = []
      for (const type of ["mousemove", "click"]) document.addEventListener(type, (e) => w.__moves.push([type, (e as MouseEvent).clientX, (e as MouseEvent).clientY]), true)
    })
    const moves = () => page.evaluate(() => (window as unknown as { __moves: [string, number, number][] }).__moves.splice(0))
    // まだ動かしていない：(0, 0) で確かめてから、対象へ動かして押す
    await page.locator("#a").click()
    expect(await moves()).toEqual([["mousemove", 0, 0], ["mousemove", 100, 82], ["click", 100, 82]])
    // 2 回目：いまの位置（押した点）で確かめる。位置は変わらない
    await page.locator("#a").click()
    expect(await moves()).toEqual([["mousemove", 100, 82], ["mousemove", 100, 82], ["click", 100, 82]])
  })

  test("the check before an action waits until the input arrives at the right coordinates", async ({ page }, info) => {
    await openFixture(page)
    await page.mouse.move(100, 82)
    const raw: [number, number][] = []
    // 1 回目は届かない。2 回目は、ずれた座標に届く（開閉の動きの間）。3 回目に、正しい座標に届く
    const attempts = await pointerReady(
      page,
      async (x, y) => {
        raw.push([x, y])
        if (raw.length === 2) await page.mouse.move(x + 40, y + 30)
        if (raw.length >= 3) await page.mouse.move(x, y)
      },
      10
    )
    expect(attempts).toBe(3)
    // 確かめる座標は、最後に届いた位置になる（ずれて届いた後は、その位置）
    expect(raw).toEqual([[100, 82], [100, 82], [140, 112]])
    expect(notes(info).map((a) => a.description)).toEqual([
      "pointer-ready：入力が届いていない。届くまでやり直す",
      expect.stringMatching(/^pointer-ready：3 回目で入力が届いた（\d+ms）$/),
    ])
  })

  test("the guard does not stop events: trusted and untrusted events reach the product", async ({ page }) => {
    await openFixture(page)
    await page.locator("#a").click()
    await page.evaluate(() => document.getElementById("a")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: NaN, clientY: NaN })))
    const seen = await page.evaluate(() => (window as unknown as { __seen: [string, boolean][] }).__seen)
    expect(seen).toContainEqual(["pointerdown", true])
    expect(seen).toContainEqual(["click", true])
    expect(seen).toContainEqual(["mousemove", true])
    expect(seen).toContainEqual(["pointerdown", false])
  })
})

test.describe("load simulation", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "仕組みだけを確かめるため、1 つの project で実行する"))

  const elapsed = (page: Page, schedule: string) =>
    page.evaluate(
      (schedule) =>
        new Promise<number>((resolve) => {
          const start = performance.now()
          const done = () => resolve(performance.now() - start)
          if (schedule === "frame") requestAnimationFrame(done)
          else {
            const channel = new MessageChannel()
            channel.port1.onmessage = done
            channel.port2.postMessage(null)
          }
        }),
      schedule
    )

  test("without the environment variables, frames and tasks are not delayed", async ({ page }) => {
    test.skip(!!process.env.PREVIEW_TEST_FRAME_DELAY_MS || !!process.env.PREVIEW_TEST_TASK_DELAY_MS, "負荷の再現を指定した実行")
    await openFixture(page)
    expect(await page.evaluate(() => /\[native code\]/.test(String(window.requestAnimationFrame)))).toBe(true)
    expect(await page.evaluate(() => /\[native code\]/.test(String(MessagePort.prototype.postMessage)))).toBe(true)
  })

  test("frame delay: requestAnimationFrame callbacks run later, and a cancelled one does not run", async ({ page }) => {
    await installLoadSimulation(page, 200, 0)
    await openFixture(page)
    expect(await elapsed(page, "frame")).toBeGreaterThanOrEqual(200)
    const ran = await page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          let ran = false
          const id = requestAnimationFrame(() => (ran = true))
          // フレームの後（遅らせている間）に取り消す
          setTimeout(() => cancelAnimationFrame(id), 100)
          setTimeout(() => resolve(ran), 500)
        })
    )
    expect(ran).toBe(false)
  })

  test("task delay: MessageChannel messages arrive later and keep their order", async ({ page }) => {
    await installLoadSimulation(page, 0, 200)
    await openFixture(page)
    expect(await elapsed(page, "task")).toBeGreaterThanOrEqual(200)
    const order = await page.evaluate(
      () =>
        new Promise<number[]>((resolve) => {
          const received: number[] = []
          const channel = new MessageChannel()
          channel.port1.onmessage = (e) => {
            received.push(e.data)
            if (received.length === 3) resolve(received)
          }
          for (const n of [1, 2, 3]) channel.port2.postMessage(n)
        })
    )
    expect(order).toEqual([1, 2, 3])
  })
})
