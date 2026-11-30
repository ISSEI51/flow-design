import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { FRAME_DELAY_MS, installLoadSimulation, TASK_DELAY_MS } from "./load-simulation"
import { collectPageErrors } from "./page-errors"
import { deliver, hovered, movedTo, pointerReady, pressed, pressSettled, type Recorded } from "./pointer-guard"

// ポインターの入力の確認（pointer-guard.ts）と、負荷の再現（load-simulation.ts）の検品。
// Mission Control の表示中の入力（届かない移動、座標が NaN の押下）は、検品の中で起こせない。届かない操作は、
// 操作を実行しない関数で置き換えて確かめる。実際の事象での確認は docs/web/pages/verification-stability.md の 4 章。
//
// この検品の実行中に、実際の Mission Control や Space の切り替えが起きることがある。その間は、確認の仕組みが
// 実際にやり直す（記録が増え、ページに届くイベントの並びも変わる）。そのため、
// - やり直しの記録は、この検品が指定した操作の名前（test-…）のものだけを確かめる
// - ページに届いたイベントの並びを確かめる検品は、実行中にやり直しの記録が増えた場合、状態を戻してやり直す（undisturbed）
collectPageErrors(test)

const HTML = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{margin:0} .b{position:absolute;left:40px;width:120px;height:44px} #a{top:60px} #b{top:140px}
#drag{position:absolute;left:40px;top:220px;width:120px;height:44px;background:#ddd} #box{position:absolute;left:40px;top:300px}
iframe{position:absolute;left:200px;top:60px;width:150px;height:100px;border:0}</style>
<button class="b" id="a">A</button><button class="b" id="b" disabled>B</button>
<div id="drag"></div><input type="checkbox" id="box" checked>
<iframe srcdoc="<body style='margin:0'><button id='inner' style='width:100px;height:40px' onclick='window.__n=(window.__n||0)+1'>in</button>"></iframe>
<script>
  window.__seen = []
  for (const type of ["pointerdown", "click", "mousemove", "dblclick"]) document.addEventListener(type, (e) => window.__seen.push([type, e.isTrusted, e.clientX, e.clientY]), true)
  // pointerdown の既定の動作を止める要素（ドラッグの間、mousemove が発生しない）
  document.getElementById("drag").addEventListener("pointerdown", (e) => e.preventDefault())
</script>`

async function openFixture(page: Page) {
  await page.route("**/__pointer-guard", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: HTML }))
  await page.goto("/__pointer-guard")
}
/** やり直しの記録。action を指定すると、その操作の名前のものだけ */
const notes = (info: TestInfo, action?: string) =>
  info.annotations.filter((a) => a.type === "pointer-guard" && (action === undefined || a.description?.startsWith(`${action}：`)))
const sequence = (page: Page) => page.evaluate(() => window.__fdPointer!.seq)
type Seen = [string, boolean, number, number]
/** ページが受け取ったイベント（種類と座標）を取り出す */
const seen = async (page: Page, ...types: string[]) =>
  (await page.evaluate(() => (window as unknown as { __seen: Seen[] }).__seen.splice(0))).filter((e) => types.includes(e[0])).map((e) => [e[0], e[2], e[3]])

/**
 * ページに届いたイベントの並びを確かめる。実行中に、実際の環境の事象（Mission Control など）でやり直しの記録が増えた
 * 場合は、並びが変わるため、ポインターを (0, 0) に戻し、文書を読み込み直して、もう一度実行する。
 * やり直しの記録が増えていない失敗は、そのまま失敗にする。1 回目は、ポインターを動かさずに始める（新しいページの位置）
 */
async function undisturbed(page: Page, info: TestInfo, run: () => Promise<void>) {
  for (let attempt = 1; ; attempt++) {
    if (attempt > 1) await page.mouse.move(0, 0)
    await openFixture(page)
    const before = notes(info).length
    try {
      await run()
      return
    } catch (error) {
      if (notes(info).length === before || attempt >= 5) throw error
    }
  }
}

test.describe("pointer guard (WebKit)", { tag: "@webkit" }, () => {
  test.skip(({ browserName }) => browserName !== "webkit", "WebKit のポインターの入力の確認")

  test("a delivered hover and a delivered move are confirmed", async ({ page }) => {
    await openFixture(page)
    const before = await sequence(page)
    await page.locator("#a").hover()
    expect(await sequence(page)).toBeGreaterThan(before)
    expect(await hovered(page.locator("#a"), before)).toBe(true)
    // 無効なフォームの部品の上への移動も、pointermove が届く
    const mid = await sequence(page)
    await page.mouse.move(100, 162)
    expect(await movedTo(page, 100, 162, mid)).toBe(true)
    // 同じ座標への移動も、pointermove が届く
    const again = await sequence(page)
    await page.mouse.move(100, 162)
    expect(await movedTo(page, 100, 162, again)).toBe(true)
  })

  test("a move to another point, or no move, is not taken as delivered", async ({ page }) => {
    await openFixture(page)
    await page.mouse.move(100, 82)
    const before = await sequence(page)
    // 届いていない（新しい pointermove がない）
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
      "test-move",
      async () => {
        if (++calls >= 3) await page.mouse.move(100, 82)
      },
      (before) => movedTo(page, 100, 82, before.seq),
      { retryInterval: 10 }
    )
    expect(attempts).toBe(3)
    expect(calls).toBe(3)
    expect(notes(info, "test-move").map((a) => a.description)).toEqual([
      "test-move：入力が届いていない。届くまでやり直す",
      expect.stringMatching(/^test-move：3 回目で入力が届いた（\d+ms）$/),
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
      "test-hover",
      async () => {
        calls++
        // 入力が届かない間は、何も実行しない
        if (reachable) await page.mouse.move(100, 82)
      },
      (before) => hovered(a, before.seq),
      { retryInterval: 10 }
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

  test("an input that does not arrive until the test timeout fails with the cause", async ({ page }, info) => {
    await openFixture(page)
    // 検品の残りの時間が 1 秒を切った後は、やり直さない（残りの時間は、3 回目の確認から 500ms とする）
    let checks = 0
    const error = await deliver(page, "test-move", async () => undefined, (before) => movedTo(page, 100, 82, before.seq), {
      retryInterval: 10,
      remaining: () => (++checks >= 3 ? 500 : 20_000),
    }).catch((e: Error) => e)
    expect(checks).toBe(3)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/^test-move：ポインターの入力が \d+ms の間、ページに届かない。macOS の Mission Control/)
    expect(notes(info, "test-move").map((a) => a.description)).toEqual(["test-move：入力が届いていない。届くまでやり直す"])
  })

  test("points outside the viewport and over an iframe are not checked", async ({ page }) => {
    await openFixture(page)
    const before = await sequence(page)
    expect(await movedTo(page, -5, -5, before)).toBeUndefined()
    expect(await movedTo(page, 100_000, 10, before)).toBeUndefined()
    expect(await movedTo(page, 250, 100, before)).toBeUndefined()
    // 確かめられない点への移動は、届いたかを確かめずに戻る（1 回だけ実行する）
    let calls = 0
    const attempts = await deliver(page, "test-move", async () => void calls++, (before) => movedTo(page, -5, -5, before.seq), { retryInterval: 10 })
    expect([attempts, calls]).toEqual([1, 1])
    await page.mouse.move(-5, -5)
    await page.mouse.move(250, 100)
  })

  test("a hover whose locator stops matching while hovered returns", async ({ page }) => {
    await openFixture(page)
    // ホバーすると、locator の条件に一致しなくなる。対象の要素を取得できないため、確かめずに戻る
    await page.locator("#a:not(:hover)").hover()
    expect(await page.locator("#a").evaluate((el) => el.matches(":hover"))).toBe(true)
  })

  test("moves during a drag are confirmed, although no mousemove is fired", async ({ page }) => {
    await openFixture(page)
    await page.mouse.move(100, 242)
    await page.mouse.down()
    await seen(page)
    const before = await sequence(page)
    await page.mouse.move(130, 250)
    await page.mouse.move(150, 260)
    // pointerdown の既定の動作を止めたため、mousemove は発生しない。pointermove の記録で確かめる
    expect(await seen(page, "mousemove")).toEqual([])
    expect(await movedTo(page, 150, 260, before)).toBe(true)
    await page.mouse.up()
  })

  test("before a pointer action, the pointer is moved to where it already is, and the action follows", async ({ page }, info) => {
    await undisturbed(page, info, async () => {
      // まだ動かしていない：ポインターは (0, 0) にある。そこで確かめてから、対象へ動かして押す
      await page.locator("#a").click()
      expect(await seen(page, "mousemove", "click")).toEqual([["mousemove", 0, 0], ["mousemove", 100, 82], ["click", 100, 82]])
      // 2 回目：いまの位置（押した点）で確かめる。位置は変わらない
      await page.locator("#a").dblclick()
      expect(await seen(page, "mousemove", "dblclick")).toEqual([["mousemove", 100, 82], ["mousemove", 100, 82], ["dblclick", 100, 82]])
      // page.mouse.move の後は、その点で確かめる
      await page.mouse.move(60, 400)
      await seen(page)
      await page.locator("#a").hover()
      expect(await seen(page, "mousemove")).toEqual([["mousemove", 60, 400], ["mousemove", 100, 82]])
    })
  })

  test("after a new document, the check uses the pointer's real position, not (0, 0)", async ({ page }, info) => {
    await undisturbed(page, info, async () => {
      await page.locator("#a").click()
      // 文書を読み込み直す。ページの記録は失われるが、ポインターは押した点にある
      await page.goto("/__pointer-guard")
      await page.locator("#b").hover({ force: true })
      expect((await seen(page, "mousemove"))[0]).toEqual(["mousemove", 100, 82])
    })
  })

  test("when the position is unknown, the pointer is not moved before the action", async ({ page }, info) => {
    await undisturbed(page, info, async () => {
      await page.mouse.move(60, 400)
      // iframe の中の要素の操作は、ページの文書に pointermove を記録しない：位置がわからなくなる
      await page.frameLocator("iframe").locator("#inner").click()
      await seen(page)
      await page.locator("#a").click()
      expect(await seen(page, "mousemove", "click")).toEqual([["mousemove", 100, 82], ["click", 100, 82]])
      // 既に目的の状態の check() も、ポインターを動かさない：次の操作の前は確かめない
      await page.locator("#a").hover()
      await page.locator("#box").check()
      await seen(page)
      await page.locator("#a").click()
      expect(await seen(page, "mousemove", "click")).toEqual([["mousemove", 100, 82], ["click", 100, 82]])
      // locator を使わない操作の後も同じ
      await page.click("#a")
      await seen(page)
      await page.locator("#a").click()
      expect(await seen(page, "mousemove", "click")).toEqual([["mousemove", 100, 82], ["click", 100, 82]])
    })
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
    // 確かめる座標は、ポインターの実際の位置（ずれて届いた座標ではない）
    expect(raw).toEqual([[100, 82], [100, 82], [100, 82]])
    expect(notes(info, "pointer-ready").map((a) => a.description)).toEqual([
      "pointer-ready：入力が届いていない。届くまでやり直す",
      expect.stringMatching(/^pointer-ready：3 回目で入力が届いた（\d+ms）$/),
    ])
  })

  test("a click that delivers no pointerdown is repeated; a delivered one is not", async ({ page }, info) => {
    await openFixture(page)
    const record = () => page.evaluate(() => ({ ...window.__fdPointer! })) as Promise<Recorded>
    const before = await record()
    // 押下が届いていない
    expect(await pressed(page, before)).toBe(false)
    await page.locator("#a").click()
    expect(await pressed(page, before)).toBe(true)
    // 無効な部品を force で押した場合も、pointerdown は届く
    const disabled = await record()
    await page.locator("#b").click({ force: true })
    expect(await pressed(page, disabled)).toBe(true)
    // 文書が変わった後は、確かめられない
    const old = await record()
    await page.goto("/__pointer-guard")
    expect(await pressed(page, old)).toBeUndefined()
    // 1 回目は押下が届かない（何も実行しない）：2 回目で届く。ボタンは 1 回だけ押される
    await page.evaluate(() => {
      const w = window as unknown as { __clicks: number }
      w.__clicks = 0
      document.getElementById("a")!.addEventListener("click", () => w.__clicks++)
    })
    let calls = 0
    const attempts = await deliver(
      page,
      "test-click",
      async () => {
        if (++calls >= 2) await page.locator("#a").click()
      },
      (record) => pressed(page, record),
      { retryInterval: 10 }
    )
    expect([attempts, calls]).toEqual([2, 2])
    expect(await page.evaluate(() => (window as unknown as { __clicks: number }).__clicks)).toBe(1)
    expect(notes(info, "test-click").map((a) => a.description)).toEqual([
      "test-click：入力が届いていない。届くまでやり直す",
      expect.stringMatching(/^test-click：2 回目で入力が届いた（\d+ms）$/),
    ])
  })

  test("a click inside an iframe is counted and is not repeated", async ({ page }) => {
    await openFixture(page)
    const inner = () => page.frames()[1].evaluate(() => (window as unknown as { __n?: number }).__n ?? 0)
    const down = () => page.evaluate(() => window.__fdPointer!.down)
    // iframe の中に届いた pointerdown は、ページの文書の記録にも数える
    const before = await down()
    await page.frameLocator("iframe").locator("#inner").click()
    expect(await down()).toBe(before + 1)
    // frameLocator の locator、frame の locator、iframe の要素そのもの：どれも 1 回だけ押される
    expect(await inner()).toBe(1)
    await page.frames()[1].locator("#inner").click()
    expect(await inner()).toBe(2)
    await page.locator("iframe").click({ position: { x: 50, y: 20 } })
    expect(await inner()).toBe(3)
    await page.frameLocator("iframe").locator("#inner").hover()
    await page.locator("iframe").hover()
  })

  test("a press that arrives after its check is not repeated", async ({ page }, info) => {
    await openFixture(page)
    // 確認の時点では届いていない押下が、次の試行の前に届く（記録の件数を増やして表す）：もう一度押さない
    let calls = 0
    const attempts = await deliver(
      page,
      "test-click",
      async () => {
        calls++
      },
      async () => {
        await page.evaluate(() => {
          window.__fdPointer!.down += 1
        })
        return false
      },
      { retryInterval: 10, settled: pressSettled }
    )
    expect([attempts, calls]).toEqual([1, 1])
    expect(notes(info, "test-click").map((a) => a.description)).toEqual([
      "test-click：入力が届いていない。届くまでやり直す",
      expect.stringMatching(/^test-click：1 回目で入力が届いた（\d+ms）$/),
    ])
    // 文書が変わった場合も、もう一度は実行しない（届いたかはわからない、と記録する）
    calls = 0
    const reloaded = await deliver(
      page,
      "test-reload",
      async () => {
        calls++
      },
      async () => {
        await page.goto("/__pointer-guard")
        return false
      },
      { retryInterval: 10, settled: pressSettled }
    )
    expect([reloaded, calls]).toEqual([1, 1])
    expect(notes(info, "test-reload").map((a) => a.description)).toEqual([
      "test-reload：入力が届いていない。届くまでやり直す",
      expect.stringMatching(/^test-reload：1 回目の後、届いたことを確かめられない（\d+ms）$/),
    ])
  })

  test("a failing action reports its own name and the line of the spec", async ({ page }) => {
    await openFixture(page)
    const error = (await page.locator("#does-not-exist").click({ timeout: 300 }).catch((e: Error) => e)) as Error
    expect(error.message).toMatch(/^locator\.click: Timeout 300ms exceeded/)
    expect(error.stack).toContain("pointer-guard.spec.ts")
    expect(error.stack).not.toMatch(/pointer-guard\.ts:\d+/)
    const hover = (await page.locator("#does-not-exist").hover({ timeout: 300 }).catch((e: Error) => e)) as Error
    expect(hover.message).toMatch(/^locator\.hover: Timeout 300ms exceeded/)
    expect(hover.stack).not.toMatch(/pointer-guard\.ts:\d+/)
  })

  test("the guard does not stop events: trusted and untrusted events reach the product", async ({ page }) => {
    await openFixture(page)
    await page.locator("#a").click()
    await page.evaluate(() => document.getElementById("a")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: NaN, clientY: NaN })))
    const events = (await page.evaluate(() => (window as unknown as { __seen: Seen[] }).__seen)).map((e) => [e[0], e[1]])
    expect(events).toContainEqual(["pointerdown", true])
    expect(events).toContainEqual(["click", true])
    expect(events).toContainEqual(["mousemove", true])
    expect(events).toContainEqual(["pointerdown", false])
  })
})

test.describe("pointer guard (other browsers)", () => {
  test("the guard is not installed outside WebKit", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit 以外")
    await openFixture(page)
    expect(await page.evaluate(() => "__fdPointer" in window)).toBe(false)
    await page.locator("#a").click()
    // 操作の前の移動はない
    expect(await seen(page, "mousemove", "click")).toEqual([["mousemove", 100, 82], ["click", 100, 82]])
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
    test.skip(FRAME_DELAY_MS > 0 || TASK_DELAY_MS > 0, "負荷の再現を指定した実行")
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
