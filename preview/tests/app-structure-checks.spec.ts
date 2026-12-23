import { expect, test, type Locator, type Page } from "@playwright/test"

import { animationsDone, closeToasts, css, openedOverlay, sameColor, settledBox, toastsOver, toastsSettled, token } from "./helpers"
import { collectPageErrors } from "./page-errors"

// App Structure v0.1 の境界の条件の検品。検品用の画面（#/structure-checks?case=...）と、営業管理の検証画面を操作する。
// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
collectPageErrors(test)

const box = async (l: Locator) => (await l.boundingBox())!
const tabKey = (page: Page) => (page.context().browser()?.browserType().name() === "webkit" ? "Alt+Tab" : "Tab")
const main = (page: Page) => page.locator("main").first()

async function openCheck(page: Page, query: string) {
  await page.goto(`/#/structure-checks?${query}`)
  await page.locator("main").first().waitFor()
}

async function setHash(page: Page, hash: string) {
  await page.evaluate((h) => (window.location.hash = h), hash)
}

// ------------------------------------------------------------------ Navigation の現在地

test.describe("Navigation: how a parent shows the current location", { tag: "@webkit" }, () => {
  test.skip(({ isMobile }) => isMobile, "展開した Sidebar（デスクトップ）")

  test("parent page / child open / child closed / not containing; aria-current=page only on the page itself", async ({ page }) => {
    await page.goto("/#/structure-app?page=home")
    await page.getByRole("heading", { level: 1 }).waitFor()
    const nav = page.getByRole("navigation", { name: "メインメニュー" })
    const parent = nav.getByRole("link", { name: "契約", exact: true })
    const toggle = nav.getByRole("button", { name: "契約の下の項目" })
    const accent = await token(page, "--sidebar-accent")
    const bg = () => css(parent, "background-color")
    // 面の色の比較。色の変化の途中は oklab() などで返る場合があり、比べられない値は「まだ一致しない」として待つ
    const bgIs = async (expected: string) => {
      try {
        return sameColor(await bg(), expected)
      } catch {
        return false
      }
    }
    await page.mouse.move(900, 600)

    // 現在地を含まない
    await expect(parent).not.toHaveAttribute("data-nav-current")
    await expect(parent).not.toHaveAttribute("aria-current")
    expect(await css(parent, "font-weight")).toBe("400")

    // 親のページ自体が現在地
    await setHash(page, "#/structure-app?page=contracts")
    await expect(parent).toHaveAttribute("data-nav-current", "page")
    await expect(parent).toHaveAttribute("aria-current", "page")
    await expect.poll(() => bgIs(accent)).toBe(true)
    expect(await css(parent, "font-weight")).toBe("600")

    // 子が現在地で、子を表示している：親は面なし、太さ 500。aria-current は子だけ
    await setHash(page, "#/structure-app?page=renewals")
    await expect(parent).toHaveAttribute("data-nav-current", "child-open")
    await expect(parent).not.toHaveAttribute("aria-current")
    await expect(nav.getByRole("link", { name: "更新が近い契約" })).toHaveAttribute("aria-current", "page")
    await expect.poll(() => bgIs("rgba(0, 0, 0, 0)")).toBe(true)
    expect(await css(parent, "font-weight")).toBe("500")
    expect(sameColor(await css(parent, "color"), await token(page, "--sidebar-accent-foreground"))).toBe(true)

    // 子が現在地で、子を閉じている：面なし、太さ 600、aria-current="true"（page ではない）。
    // 親のページ自体が現在地（面あり・600）とは面で、子を表示している状態（500）とは太さで区別する
    await toggle.click()
    await page.mouse.move(900, 600)
    await expect(parent).toHaveAttribute("data-nav-current", "child-closed")
    await expect(parent).toHaveAttribute("aria-current", "true")
    await expect.poll(() => bgIs("rgba(0, 0, 0, 0)")).toBe(true)
    expect(await css(parent, "font-weight")).toBe("600")
    expect(sameColor(await css(parent, "color"), await token(page, "--sidebar-accent-foreground"))).toBe(true)
    await expect(parent).toHaveAccessibleName("契約")

    // 開き直すと、子の表示に戻る。利用者が開閉した状態は保つ
    await toggle.click()
    await expect(parent).toHaveAttribute("data-nav-current", "child-open")
    await expect(toggle).toHaveAttribute("aria-expanded", "true")

    // 親が自身のページを持たない場合（レポート）も同じ
    await setHash(page, "#/structure-app?page=sales-report")
    const reports = nav.getByRole("button", { name: "レポート", exact: true })
    await expect(reports).toHaveAttribute("data-nav-current", "child-open")
    await expect(reports).not.toHaveAttribute("aria-current")
    await reports.click()
    await expect(reports).toHaveAttribute("data-nav-current", "child-closed")
    await expect(reports).toHaveAttribute("aria-current", "true")
    // 現在地がグループの外へ出ると、親の表示はなくなる
    await setHash(page, "#/structure-app?page=home")
    await expect(reports).not.toHaveAttribute("data-nav-current")
    await expect(reports).not.toHaveAttribute("aria-current")
    await expect(parent).not.toHaveAttribute("data-nav-current")
  })

  test("collapsed sidebar: the parent containing the location uses aria-current=true", async ({ page }) => {
    await page.goto("/#/structure-app?page=cancellations")
    await page.getByRole("heading", { level: 1 }).waitFor()
    const c = page.locator("[data-slot=sidebar-container]")
    await page.getByTestId("sidebar-collapse").click()
    await expect.poll(async () => (await box(c)).width).toBe(64)
    await animationsDone(c)
    const parent = page.getByRole("navigation", { name: "メインメニュー" }).getByRole("button", { name: "契約", exact: true })
    await expect(parent).toHaveAttribute("data-nav-current", "collapsed")
    await expect(parent).toHaveAttribute("aria-current", "true")
    await page.getByTestId("sidebar-collapse").click()
    await page.evaluate(() => localStorage.removeItem("flow-design-preview:structure-sidebar-open"))
  })
})

// ------------------------------------------------------------------ Navigation の再利用性

test.describe("Navigation: links, routers, IDs", { tag: "@webkit" }, () => {
  test.skip(({ isMobile }) => isMobile, "2 つの Sidebar を並べる（デスクトップ）")

  test("two SidebarNavs on one page: sub-menu IDs are unique and aria-controls points to the menu", async ({ page }) => {
    await openCheck(page, "case=nav")
    for (const testId of ["nav-a", "nav-b"]) {
      const frame = page.getByTestId(testId)
      const toggle = frame.getByRole("button", { name: "契約の下の項目" })
      await expect(toggle).toHaveAttribute("aria-expanded", "false")
      await expect(toggle).not.toHaveAttribute("aria-controls")
      await toggle.click()
      const id = (await toggle.getAttribute("aria-controls"))!
      // 対象は同じ Sidebar の中にあり、1 つだけ
      await expect(frame.locator(`[id="${id}"]`)).toHaveCount(1)
      await expect(frame.locator(`[id="${id}"]`)).toHaveAttribute("data-slot", "sidebar-menu-sub")
      const reports = frame.getByRole("button", { name: "レポート", exact: true })
      await reports.click()
      await expect(frame.locator(`[id="${await reports.getAttribute("aria-controls")}"]`)).toHaveCount(1)
    }
    const duplicates = await page.evaluate(() => {
      const ids = Array.from(document.querySelectorAll("[id]")).map((e) => e.id)
      return ids.filter((id, i) => ids.indexOf(id) !== i)
    })
    expect(duplicates).toEqual([])
  })

  test("plain links: the URL decides the location; no onNavigate is needed", async ({ page }) => {
    await openCheck(page, "case=nav")
    const frame = page.getByTestId("nav-a")
    const link = frame.getByRole("link", { name: "顧客", exact: true })
    await expect(link).toHaveAttribute("href", "#/structure-checks?case=nav&a=customers")
    await link.click()
    await expect(page).toHaveURL(/a=customers/)
    await expect(page.getByTestId("nav-a-title")).toHaveText("customers")
    await expect(link).toHaveAttribute("aria-current", "page")
    // badge の意味は説明で伝える（名前は変えない）
    await expect(link).toHaveAccessibleDescription("未対応 3 件")
  })

  test("custom router: renderLink replaces the element; the product router handles the click", async ({ page }) => {
    await openCheck(page, "case=nav")
    const frame = page.getByTestId("nav-b")
    const link = frame.getByRole("link", { name: /^顧客/ })
    await expect(link).toHaveAttribute("data-router-link", "")
    await expect(link).toHaveAttribute("href", "/app/customers")
    const url = page.url()
    await link.click()
    await expect(page.getByTestId("router-log")).toHaveText("ルーターの移動：customers")
    expect(page.url()).toBe(url)
    await expect(link).toHaveAttribute("aria-current", "page")
    await expect(page.getByTestId("nav-b-title")).toHaveText("customers")
  })

  test("keyboard: Enter follows a link; Enter and Space toggle a group", async ({ page }) => {
    await openCheck(page, "case=nav")
    const frame = page.getByTestId("nav-b")
    await frame.getByRole("link", { name: "ホーム" }).focus()
    await page.keyboard.press(tabKey(page))
    await expect(frame.getByRole("link", { name: /^顧客/ })).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("router-log")).toHaveText("ルーターの移動：customers")
    const toggle = frame.getByRole("button", { name: "契約の下の項目" })
    await toggle.focus()
    await page.keyboard.press("Enter")
    await expect(toggle).toHaveAttribute("aria-expanded", "true")
    await page.keyboard.press("Space")
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
  })

  test("modifier click opens a new tab and does not navigate in place", async ({ page, context, browserName }) => {
    test.skip(browserName === "webkit", "Playwright の WebKit は修飾キー付きのクリックで新しいページを開かない環境がある")
    await page.goto("/#/structure-app?page=home")
    await page.getByRole("heading", { level: 1 }).waitFor()
    const link = page.getByRole("navigation", { name: "メインメニュー" }).getByRole("link", { name: /^商談/ })
    const popup = context.waitForEvent("page")
    await link.click({ modifiers: ["ControlOrMeta"] })
    const opened = await popup
    await opened.waitForLoadState()
    expect(opened.url()).toContain("page=deals")
    await opened.close()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("ホーム")
    expect(page.url()).toContain("page=home")
  })
})

// ------------------------------------------------------------------ 内容の置き換えとスクロールの位置

// item 61：main をスクロールした状態で、製品が内容を新しい要素に置き換える（読み込みの完了など）。
// WebKit は、新しい Container Query の基準の要素（PageLayout、PageColumns）を中身のない高さで一度レイアウトし、その高さに
// スクロールの位置を切り詰める。修正の前は、WebKit の 2 つの project で位置が失われた（Chromium は失われない）。
test.describe("App Shell: scroll position when the content is replaced", { tag: "@webkit" }, () => {
  // スクロールの通知と、内容の変化に対する位置の調整が終わるまで待つ
  const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))))
  // 続いているスクロールが終わるまで待つ：位置が 500ms の間変わらないこと
  const settled = (page: Page) =>
    main(page).evaluate(async (el) => {
      let [top, since] = [el.scrollTop, performance.now()]
      while (performance.now() - since < 500) {
        await new Promise((r) => requestAnimationFrame(r))
        if (el.scrollTop !== top) [top, since] = [el.scrollTop, performance.now()]
      }
    })
  const scrollOf = (page: Page) => main(page).evaluate((el) => ({ top: el.scrollTop, max: el.scrollHeight - el.clientHeight }))
  // 内容（ページ）の高さだけで決まるスクロールの範囲
  const contentRange = (page: Page) => main(page).evaluate((el) => el.querySelector("[data-testid=replace-page]")!.getBoundingClientRect().height - el.clientHeight)
  // main を top までスクロールし、scroll の event が届いた後に、内容を置き換える。置き換えの前後の位置と範囲を返す
  async function replaceAt(page: Page, top: number, kind: "page" | "region" | "short" | "product-scroll") {
    await main(page).evaluate((el, top) => { el.scrollTop = top }, top)
    await frames(page)
    const before = await scrollOf(page)
    expect(before.top).toBe(top)
    await page.evaluate((k) => (window as unknown as { __replaceContent: (kind: string) => void }).__replaceContent(k), kind)
    await expect(page.getByTestId(kind === "region" ? "replace-region" : "replace-page")).toHaveAttribute("data-version", "1")
    await frames(page)
    return { before, after: await scrollOf(page) }
  }

  for (const shell of ["app", "minimal"] as const) {
    const name = shell === "app" ? "AppShellMain" : "MinimalShell"

    test(`${name}: replacing the page keeps the scroll position`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      const { before, after } = await replaceAt(page, 40, "page")
      expect(after).toEqual(before)
    })

    test(`${name}: replacing the page after the window was made higher keeps the scroll position`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      const size = page.viewportSize()!
      await page.setViewportSize({ width: size.width, height: size.height - 300 })
      await main(page).evaluate((el) => { el.scrollTop = 600 })
      await frames(page)
      await page.setViewportSize(size)
      await frames(page)
      const before = await scrollOf(page)
      expect(before.top).toBe(600)
      await page.evaluate(() => (window as unknown as { __replaceContent: (kind: string) => void }).__replaceContent("page"))
      await expect(page.getByTestId("replace-page")).toHaveAttribute("data-version", "1")
      await frames(page)
      expect(await scrollOf(page)).toEqual(before)
    })

    test(`${name}: replacing a region the user has scrolled into keeps the scroll position`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      const { before, after } = await replaceAt(page, 1200, "region")
      expect(after).toEqual(before)
    })

    test(`${name}: shorter content leaves the scroll position at the new end, with no extra scroll range`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      const { before, after } = await replaceAt(page, 1200, "short")
      expect(after.max).toBeGreaterThan(0)
      expect(after.max).toBeLessThan(before.top)
      expect(Math.abs(after.top - after.max)).toBeLessThanOrEqual(1)
      expect(Math.abs(after.max - (await contentRange(page)))).toBeLessThanOrEqual(1)
    })

    // 上の内容の高さが変わっても、見えている行は動かない（ブラウザの位置の調整。App Shell はこれを妨げない。
    // WebKit は、スクロールが終わって少し後に調整の基準を選ぶため、2 回待つ）
    test(`${name}: rows removed above the visible part do not move the visible rows`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      await main(page).evaluate((el) => { el.scrollTop = 1100 })
      await frames(page)
      await frames(page)
      const moved = await main(page).evaluate(async (el) => {
        const row = [...el.querySelectorAll("li")].find((li) => li.getBoundingClientRect().top > el.getBoundingClientRect().top + 20)!
        const top = row.getBoundingClientRect().top
        for (let i = 0; i < 5; i++) el.querySelector("ul")!.firstElementChild!.remove()
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        return Math.abs(row.getBoundingClientRect().top - top)
      })
      expect(moved).toBeLessThanOrEqual(1)
    })

    // 後に内容が続く領域を置き換えると、位置の調整を持つ WebKit は、途中のレイアウトで後の行を基準に選び、位置を先へ進めることがある
    // （docs/web/patterns/app-shell.md の既知の制限）。WebKit では、位置が戻らないことだけを確かめる
    test(`${name}: replacing a region with content after it does not move the scroll position back`, async ({ page, browserName }) => {
      await openCheck(page, `case=replace&after=on&shell=${shell}`)
      const { before, after } = await replaceAt(page, 1200, "region")
      expect(after.max).toBe(before.max)
      if (browserName === "webkit") expect(after.top).toBeGreaterThanOrEqual(before.top)
      else expect(after.top).toBe(before.top)
    })

    test(`${name}: replacing the page after a second scroll keeps the scroll position`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      await main(page).evaluate((el) => { el.scrollTop = 100 })
      await frames(page)
      const { before, after } = await replaceAt(page, 1200, "page")
      expect(after).toEqual(before)
    })

    test(`${name}: replacing the page in the frame of the scroll keeps the scroll position`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      await main(page).evaluate(async (el) => {
        el.scrollTop = 600
        await new Promise((r) => el.addEventListener("scroll", r, { once: true }))
        ;(window as unknown as { __replaceContent: (kind: string) => void }).__replaceContent("page")
      })
      await expect(page.getByTestId("replace-page")).toHaveAttribute("data-version", "1")
      await frames(page)
      expect((await scrollOf(page)).top).toBe(600)
    })

    // main の子の大きさが変わらないため、子の大きさだけでは気付けない
    test(`${name}: content made shorter inside an element of a fixed height leaves no extra scroll range`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      await page.getByTestId("replace-page").evaluate((el) => { el.style.height = "300px" })
      await main(page).evaluate((el) => { el.scrollTop = el.scrollHeight })
      await frames(page)
      const before = await scrollOf(page)
      await page.getByTestId("replace-region").evaluate((el) => { el.style.display = "none" })
      await frames(page)
      const after = await scrollOf(page)
      expect(after.max).toBeLessThan(before.max - 1000)
      expect(Math.abs(after.top - after.max)).toBeLessThanOrEqual(1)
      // 先頭に戻すと、内容だけで決まる範囲になる
      await main(page).evaluate((el) => { el.scrollTop = 0 })
      await frames(page)
      expect(Math.abs((await scrollOf(page)).max - after.max)).toBeLessThanOrEqual(1)
    })

    // main の中の DOM を変えずに（スタイルシートで）、置き換えた後の内容を短くする
    test(`${name}: replaced content made shorter by a style sheet leaves no extra scroll range`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      await main(page).evaluate((el) => { el.scrollTop = el.scrollHeight })
      await frames(page)
      await page.evaluate(() => (window as unknown as { __replaceContent: (kind: string) => void }).__replaceContent("page"))
      await expect(page.getByTestId("replace-page")).toHaveAttribute("data-version", "1")
      await frames(page)
      const before = await scrollOf(page)
      await page.addStyleTag({ content: "[data-testid=replace-region] { display: none }" })
      await frames(page)
      const after = await scrollOf(page)
      expect(after.max).toBeLessThan(before.max - 1000)
      expect(Math.abs(after.max - Math.max(0, await contentRange(page)))).toBeLessThanOrEqual(1)
    })

    // 製品がすべての要素に transition を付けても、範囲を保つ要素の高さはすぐに変わる
    test(`${name}: content made shorter leaves no extra scroll range when every element has a transition`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      await page.addStyleTag({ content: "* { transition: all 0.2s !important }" })
      const { before, after } = await replaceAt(page, 1200, "short")
      expect(after.max).toBeGreaterThan(0)
      expect(after.max).toBeLessThan(before.top)
      expect(Math.abs(after.max - (await contentRange(page)))).toBeLessThanOrEqual(1)
      // 変化が終わった後も同じ
      await page.waitForTimeout(400)
      expect((await scrollOf(page)).max).toBe(after.max)
    })

    // DOM を変えずに終わるアニメーションの後に、余分な範囲を残さない（範囲を保つ要素がない場合と同じ範囲になる）
    for (const motion of ["an entry animation", "a panel closed by a transition", "a transition in an element of a fixed height", "a cancelled animation", "a cancelled transition"] as const) {
      test(`${name}: ${motion} leaves no extra scroll range`, async ({ page }) => {
        await openCheck(page, `case=replace&shell=${shell}`)
        await page.addStyleTag({ content: "@keyframes check-enter { from { transform: translateY(400px) } }" })
        const during = await page.getByTestId("replace-page").evaluate(async (el, motion) => {
          const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
          const main = el.closest("main")!
          const block = Object.assign(document.createElement("div"), { id: "check-motion" })
          const started = main.scrollHeight
          if (motion === "an entry animation" || motion === "a cancelled animation") {
            block.style.cssText = `height: 100px; flex: none; animation: check-enter ${motion === "an entry animation" ? "1s" : "60s"} step-end`
            el.append(block)
          } else {
            if (motion === "a transition in an element of a fixed height") (el as HTMLElement).style.height = "300px"
            const inFlow = motion === "a transition in an element of a fixed height"
            block.style.cssText = `${inFlow ? "flex: none" : "position: absolute; top: 0"}; width: 50px; height: ${started + 800}px; transition: height ${motion === "a cancelled transition" ? "60s" : "1s"} step-end`
            el.append(block)
            await wait(100)
            block.style.height = "0px"
          }
          await wait(100)
          return main.scrollHeight - started
        }, motion)
        expect(during).toBeGreaterThan(100)
        // main の外のスタイルで止める
        if (motion.includes("cancelled")) await page.addStyleTag({ content: "#check-motion { animation: none !important; transition: none !important }" })
        await page.waitForFunction(() => document.getElementById("check-motion")!.getAnimations().length === 0)
        await frames(page)
        await main(page).evaluate((el) => { el.scrollTop = el.scrollHeight })
        await frames(page)
        const { top, height, absent } = await main(page).evaluate((el) => {
          const range = el.querySelector<HTMLElement>("[data-slot=app-shell-scroll-range]")
          const [top, height] = [el.scrollTop, el.scrollHeight]
          if (range) range.style.display = "none"
          const absent = el.scrollHeight
          range?.style.removeProperty("display")
          return { top, height, absent }
        })
        expect(height).toBe(absent)
        expect(top).toBeLessThanOrEqual(absent)
      })
    }

    test(`${name}: text made shorter inside an element of a fixed height leaves no extra scroll range`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      const text = await page.getByTestId("replace-page").evaluateHandle((el) => {
        el.replaceChildren(Object.assign(document.createElement("p"), { textContent: "行\n".repeat(200), style: "white-space: pre" }))
        ;(el as HTMLElement).style.height = "300px"
        return el.querySelector("p")!.firstChild as Text
      })
      await frames(page)
      expect((await scrollOf(page)).max).toBeGreaterThan(1000)
      await text.evaluate((node) => { node.data = "行" })
      await frames(page)
      expect((await scrollOf(page)).max).toBe(0)
    })

    test(`${name}: a position the product sets while content above gets higher is kept`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      await main(page).evaluate((el) => { el.scrollTop = 1100 })
      await frames(page)
      await main(page).evaluate((el) => {
        el.querySelector("li")!.style.height = "200px"
        el.scrollTop = 500
      })
      await frames(page)
      expect((await scrollOf(page)).top).toBe(500)
    })

    // 中でスクロールする（または、はみ出しを隠す）記録の一覧の中の変化で、ページは動かない
    test(`${name}: rows added and removed inside a box that clips its content do not move the page`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      const moved = await main(page).evaluate(async (el) => {
        const wait = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50))))
        const row = (text: string) => Object.assign(document.createElement("div"), { textContent: text, style: "height: 30px" })
        const moved: number[] = []
        for (const overflow of ["auto", "scroll", "hidden", "clip"]) {
          el.scrollTop = 0
          await wait()
          const log = Object.assign(document.createElement("li"), { style: `height: 200px; overflow-y: ${overflow}` })
          for (let i = 0; i < 30; i++) log.append(row(`記録 ${i}`))
          el.querySelector("ul")!.children[5].before(log)
          await wait()
          el.scrollTop += log.getBoundingClientRect().top - el.getBoundingClientRect().top - 10
          await wait()
          const next = log.nextElementSibling!
          const top = next.getBoundingClientRect().top
          for (let i = 0; i < 5; i++) {
            log.prepend(row(`新しい記録 ${i}`))
            await wait()
          }
          // 見えている行を取り除くと同時に、先頭に加える
          log.children[3].remove()
          log.prepend(row("新しい記録"), row("新しい記録"), row("新しい記録"))
          await wait()
          moved.push(Math.round(next.getBoundingClientRect().top - top))
          log.remove()
        }
        return moved
      })
      expect(moved).toEqual([0, 0, 0, 0])
    })

    // 続いているスクロールの間に内容が変わっても、App Shell はスクロールを途中で止めない。
    // Linux の WebKit は、見えている行の高さがスクロールの間に変わると、ブラウザの位置の調整（overflow-anchor）でスクロールを止めることがある
    // （App Shell が何もしない場合も同じ）。WebKit では調整を止め、App Shell の動作だけを確かめる
    for (const change of ["inserted", "replaced"] as const) {
      test(`${name}: a smooth scroll reaches its target when content is ${change} during the scroll`, async ({ page, browserName }) => {
        await openCheck(page, `case=replace&after=on&shell=${shell}`)
        const { mid } = await main(page).evaluate(async (el, { change, webkit }) => {
          const target = el.querySelectorAll("li")[70]
          const away = () => target.getBoundingClientRect().top - el.getBoundingClientRect().top
          // 描画が遅れて、内容を変える前にスクロールが終わった場合は、始めからスクロールし直す（下で mid を確かめる）
          let mid = 0
          for (let i = 0; i < 5 && mid <= 300; i++) {
            el.scrollTop = 300
            await new Promise((r) => setTimeout(r, 200))
            // 最初のスクロールの後に止める。先に止めると、main の overflow-anchor を読んで位置の書き換えをやめるコード（95e32cdd）の失敗を見つけられない
            if (webkit) el.style.setProperty("overflow-anchor", "none")
            target.scrollIntoView({ block: "start", behavior: "smooth" })
            await new Promise<void>((r) => {
              const check = () => (el.scrollTop > 500 ? r() : requestAnimationFrame(check))
              check()
            })
            mid = away()
          }
          const rows = [...el.querySelectorAll("li")]
          const first = rows.find((li) => li.getBoundingClientRect().bottom > el.getBoundingClientRect().top)!
          const added = rows[0].cloneNode(true) as HTMLElement
          added.style.height = `${change === "replaced" ? first.offsetHeight + 200 : 200}px`
          if (change === "replaced") first.replaceWith(added)
          else rows[0].before(added)
          return { mid }
        }, { change, webkit: browserName === "webkit" })
        await settled(page)
        const distance = await main(page).evaluate((el, i) => el.querySelectorAll("li")[i].getBoundingClientRect().top - el.getBoundingClientRect().top, change === "replaced" ? 70 : 71)
        expect(mid).toBeGreaterThan(300)
        // 高くなった 200px は、ブラウザによって、目標の位置に含まれない
        expect(distance).toBeLessThanOrEqual(201)
      })
    }

    // 最初の scroll の event が届く前は、スクロールが始まることを知る方法がない
    test(`${name}: the End key reaches the end when a visible row is replaced before the first scroll event`, async ({ page }) => {
      await openCheck(page, `case=replace&after=on&shell=${shell}`)
      await main(page).evaluate((el) => {
        el.tabIndex = -1
        el.focus()
        el.scrollTop = 300
      })
      await frames(page)
      const before = await scrollOf(page)
      await main(page).evaluate((el) => {
        el.addEventListener("keydown", () => setTimeout(() => {
          const row = [...el.querySelectorAll("li")].find((li) => li.getBoundingClientRect().bottom > el.getBoundingClientRect().top)!
          const next = row.cloneNode(true) as HTMLElement
          next.style.height = `${row.offsetHeight + 100}px`
          row.replaceWith(next)
        }), { once: true })
      })
      await page.keyboard.press("End")
      await expect.poll(async () => (await scrollOf(page)).top).not.toBe(before.top)
      await settled(page)
      const after = await scrollOf(page)
      expect(after.max).toBe(before.max + 100)
      expect(after.top).toBeGreaterThanOrEqual(before.max - 1)
    })

    test(`${name}: the End key reaches the end when content is added above during the scroll`, async ({ page }) => {
      await openCheck(page, `case=replace&after=on&shell=${shell}`)
      await main(page).evaluate((el) => {
        el.tabIndex = -1
        el.focus()
        el.scrollTop = 300
        // キーのスクロールが始まった後に、上に 200px の行を加える
        el.addEventListener("scroll", function added() {
          if (el.scrollTop <= 310) return
          el.removeEventListener("scroll", added)
          const row = el.querySelector("li")!.cloneNode(true) as HTMLElement
          row.style.height = "200px"
          el.querySelector("ul")!.prepend(row)
        })
      })
      await frames(page)
      const before = await scrollOf(page)
      await page.keyboard.press("End")
      await expect.poll(async () => (await scrollOf(page)).top).not.toBe(before.top)
      await settled(page)
      const after = await scrollOf(page)
      expect(after.max).toBe(before.max + 200)
      expect(after.top).toBeGreaterThanOrEqual(before.max - 1)
    })

    // 入力欄（文を含む編集できる要素も）の中の編集で、ページは動かない
    for (const kind of ["textarea", "contenteditable"] as const) {
      test(`${name}: typing in the middle of a tall ${kind} does not move it`, async ({ page }) => {
        await openCheck(page, `case=replace&shell=${shell}`)
        await main(page).evaluate(async (el, kind) => {
          const field = document.createElement(kind === "textarea" ? "textarea" : "div")
          field.dataset.testid = "tall-field"
          field.style.cssText = "display: block; width: 300px; field-sizing: content; font: 16px/24px monospace"
          if (field instanceof HTMLTextAreaElement) field.value = Array.from({ length: 40 }, (_, i) => `行 ${i}`).join("\n")
          else {
            field.contentEditable = "true"
            for (let i = 0; i < 40; i++) field.append(Object.assign(document.createElement("div"), { textContent: `行 ${i}` }))
          }
          el.querySelector("ul")!.children[3].before(field)
          field.focus({ preventScroll: true })
          if (field instanceof HTMLTextAreaElement) field.setSelectionRange(field.value.indexOf("行 15"), field.value.indexOf("行 15"))
          else getSelection()!.collapse(field.children[15].firstChild, 0)
          el.scrollTop += field.getBoundingClientRect().top - el.getBoundingClientRect().top + 240
        }, kind)
        await frames(page)
        const top = () => page.getByTestId("tall-field").evaluate((el) => [el.getBoundingClientRect().top, (el as HTMLElement).offsetHeight])
        const before = await top()
        for (let i = 0; i < 3; i++) {
          await page.keyboard.press("Enter")
          await frames(page)
        }
        const typed = await top()
        expect(typed[1]).toBe(before[1] + 72)
        expect(typed[0]).toBe(before[0])
        for (let i = 0; i < 3; i++) {
          await page.keyboard.press("Backspace")
          await frames(page)
        }
        expect(await top()).toEqual(before)
      })
    }

    test(`${name}: at the top of main, replacing a visible row by a higher one does not scroll`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      // 一度スクロールして、先頭に戻る
      await main(page).evaluate((el) => { el.scrollTop = 300 })
      await frames(page)
      await main(page).evaluate((el) => { el.scrollTop = 0 })
      await frames(page)
      await main(page).evaluate((el) => {
        const row = el.querySelector("li")!
        const next = row.cloneNode(true) as HTMLElement
        next.style.height = "200px"
        row.replaceWith(next)
      })
      await frames(page)
      expect((await scrollOf(page)).top).toBe(0)
    })

    // 位置を失わないブラウザ（Chromium）には、何も加えない
    test(`${name}: the element that keeps the range is added only in browsers that lose the position, and is removed with its observers`, async ({ page, browserName }) => {
      // main か、その中の要素を監視している observer と、main のアニメーションの終わりの event の listener を数える
      await page.addInitScript(() => {
        const live = new Map<object, Set<Node>>()
        for (const name of ["ResizeObserver", "MutationObserver"] as const) {
          const Original = window[name] as unknown as new (callback: unknown) => { observe(target: Node, options?: unknown): void; disconnect(): void }
          Object.assign(window, {
            [name]: class extends Original {
              observe(target: Node, options?: unknown) {
                live.set(this, (live.get(this) ?? new Set()).add(target))
                super.observe(target, options)
              }
              disconnect() {
                live.delete(this)
                super.disconnect()
              }
            },
          })
        }
        const ends = new Map<EventTarget, number>()
        for (const [name, step] of [["addEventListener", 1], ["removeEventListener", -1]] as const) {
          const original = HTMLElement.prototype[name] as (...args: unknown[]) => void
          Object.assign(HTMLElement.prototype, {
            [name](this: HTMLElement, type: string, ...rest: unknown[]) {
              if (this.tagName === "MAIN" && /^(transition|animation)(end|cancel)$/.test(type)) ends.set(this, (ends.get(this) ?? 0) + step)
              original.call(this, type, ...rest)
            },
          })
        }
        Object.assign(window, { __observing: (el: Element) => [[...live.values()].filter((targets) => [...targets].some((target) => el.contains(target))).length, ends.get(el) ?? 0] })
      })
      await openCheck(page, `case=replace&shell=${shell}`)
      await frames(page)
      const range = main(page).locator("[data-slot=app-shell-scroll-range]")
      const observing = (el: Element) => (window as unknown as { __observing: (el: Element) => number[] }).__observing(el)
      await expect(range).toHaveCount(browserName === "webkit" ? 1 : 0)
      const [observers, listeners] = await main(page).evaluate(observing)
      if (browserName === "webkit") expect(observers).toBeGreaterThanOrEqual(2)
      expect(listeners).toBe(browserName === "webkit" ? 4 : 0)
      await main(page).evaluate((el) => { el.scrollTop = 600 })
      await frames(page)
      await expect(range).toHaveCount(browserName === "webkit" ? 1 : 0)
      // 画面を離れる
      const el = (await main(page).elementHandle())!
      await setHash(page, "#/structure-checks?case=nav")
      await expect(page.getByTestId("replace-page")).toHaveCount(0)
      expect(await el.evaluate((el) => [el.isConnected, el.querySelectorAll("[data-slot=app-shell-scroll-range]").length])).toEqual([false, 0])
      expect(await el.evaluate(observing)).toEqual([0, 0])
    })

    test(`${name}: content made shorter in place, and a window made higher, leave no extra scroll range`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      await main(page).evaluate((el) => { el.scrollTop = el.scrollHeight })
      await frames(page)
      const before = await scrollOf(page)
      await page.getByTestId("replace-region").evaluate((el) => { el.style.display = "none" })
      await frames(page)
      const hidden = await scrollOf(page)
      expect(hidden.max).toBeLessThan(before.max - 1000)
      expect(Math.abs(hidden.max - (await contentRange(page)))).toBeLessThanOrEqual(1)
      expect(Math.abs(hidden.top - hidden.max)).toBeLessThanOrEqual(1)
      const size = page.viewportSize()!
      await page.setViewportSize({ width: size.width, height: size.height + 60 })
      await frames(page)
      const higher = await scrollOf(page)
      expect(Math.abs(higher.max - Math.max(0, await contentRange(page)))).toBeLessThanOrEqual(1)
    })

    test(`${name}: a position the product sets while replacing the page is kept`, async ({ page }) => {
      await openCheck(page, `case=replace&shell=${shell}`)
      const { after } = await replaceAt(page, 1200, "product-scroll")
      expect(after.top).toBe(120)
    })
  }

  // 内容が main の直接の子である場合（囲む要素がない）
  test("AppShellMain: content that is a direct child of main keeps the scroll position, and leaves no extra scroll range when made shorter", async ({ page }) => {
    await openCheck(page, "case=replace&shell=app&wrap=off")
    expect(await page.getByTestId("replace-page").evaluate((el) => el.parentElement!.tagName)).toBe("MAIN")
    const { before, after } = await replaceAt(page, 1200, "page")
    expect(after).toEqual(before)
    await page.addStyleTag({ content: "[data-testid=replace-region] { display: none }" })
    await frames(page)
    expect(Math.abs((await scrollOf(page)).max - Math.max(0, await contentRange(page)))).toBeLessThanOrEqual(1)
  })

  test("AppShellMain: the scroll position is kept after the children of main were only text for a time", async ({ page }) => {
    await openCheck(page, "case=replace&shell=app")
    const replace = (kind: string) => page.evaluate((k) => (window as unknown as { __replaceContent: (kind: string) => void }).__replaceContent(k), kind)
    await replace("text")
    await expect(main(page)).toHaveText("文だけの内容")
    await frames(page)
    await replace("page")
    await expect(page.getByTestId("replace-page")).toBeVisible()
    await main(page).evaluate((el) => { el.scrollTop = 600 })
    await frames(page)
    await replace("page")
    await expect(page.getByTestId("replace-page")).toHaveAttribute("data-version", "3")
    await frames(page)
    expect((await scrollOf(page)).top).toBe(600)
  })

  test("AppShellMain: a shell mounted in a hidden frame keeps the scroll position after it is shown", async ({ page, browserName }) => {
    await openCheck(page, "case=nav")
    await page.evaluate(() => {
      const frame = document.createElement("iframe")
      frame.style.cssText = "display: none; position: fixed; inset: 0; width: 390px; height: 600px; z-index: 100"
      frame.src = `${location.pathname}?frame=1#/structure-checks?case=replace&shell=app`
      document.body.append(frame)
    })
    const frame = page.frameLocator("iframe")
    const range = frame.locator("[data-slot=app-shell-scroll-range]")
    await expect(frame.getByTestId("replace-page")).toHaveCount(1)
    await expect(range).toHaveCount(browserName === "webkit" ? 1 : 0)
    await page.locator("iframe").evaluate((el) => { el.style.display = "block" })
    const inner = frame.locator("main")
    await inner.evaluate((el) => { el.scrollTop = 600 })
    await frames(page)
    await inner.evaluate(() => (window as unknown as { __replaceContent: (kind: string) => void }).__replaceContent("page"))
    await expect(frame.getByTestId("replace-page")).toHaveAttribute("data-version", "1")
    await frames(page)
    expect(await inner.evaluate((el) => el.scrollTop)).toBe(600)
    await expect(range).toHaveCount(browserName === "webkit" ? 1 : 0)
  })

  // 確かめられない間に表示した結果（失わない）を残さない
  test("AppShellMain: a shell mounted while the document is not rendered does not decide for the next one", async ({ page, browserName }) => {
    // 製品の script（defer）が動く前に隠す
    await page.addInitScript(() => document.addEventListener("readystatechange", () => { document.documentElement.style.display = "none" }, { once: true }))
    await page.goto("/#/structure-checks?case=replace&shell=app")
    await expect(page.getByTestId("replace-page")).toHaveCount(1)
    const range = main(page).locator("[data-slot=app-shell-scroll-range]")
    await expect(range).toHaveCount(0)
    await page.evaluate(() => { document.documentElement.style.removeProperty("display") })
    await setHash(page, "#/structure-checks?case=nav")
    await expect(page.getByTestId("replace-page")).toHaveCount(0)
    await setHash(page, "#/structure-checks?case=replace&shell=app")
    await expect(page.getByTestId("replace-page")).toBeVisible()
    await expect(range).toHaveCount(browserName === "webkit" ? 1 : 0)
  })

  // 1 倍の画面を 67% に縮小した場合の倍率。scrollTop に書いた 20 は 19.4 と読まれる。deviceScaleFactor の指定では再現しないため、実際の倍率で起動する
  test("AppShellMain: at a real device pixel ratio of 0.67, Chromium gets no element that keeps the range", async ({ playwright, browserName, baseURL }) => {
    test.skip(browserName !== "chromium", "Chromium の起動の引数で倍率を指定する")
    const browser = await playwright.chromium.launch({ args: ["--force-device-scale-factor=0.67"] })
    try {
      const context = await browser.newContext({ viewport: null, deviceScaleFactor: undefined, isMobile: undefined, baseURL })
      const page = await context.newPage()
      await openCheck(page, "case=replace&shell=app")
      const read = await page.evaluate(() => {
        const box = Object.assign(document.createElement("div"), { style: "height: 10px; overflow: auto" })
        box.append(Object.assign(document.createElement("div"), { style: "height: 100px" }))
        document.body.append(box)
        box.scrollTop = 20
        const top = box.scrollTop
        box.remove()
        return top
      })
      // 端数になる倍率で確かめていること
      expect(read).toBeLessThan(20)
      await main(page).evaluate((el) => { el.scrollTop = 600 })
      await frames(page)
      await expect(main(page).locator("[data-slot=app-shell-scroll-range]")).toHaveCount(0)
    } finally {
      await browser.close()
    }
  })

  // 範囲を保つ要素を置く WebKit だけの検品。CI の検品の記録は、test の呼び出しだけを持つ繰り返しの中の skip を受け付ける
  for (const [name, shell] of [["AppShellMain", "app"], ["MinimalShell", "minimal"]] as const) {
    // 位置の調整（ブラウザ）が、並べ替えた行に従わないこと
    test(`${name}: rows put in another order do not change the scroll position`, async ({ page, browserName }) => {
      test.skip(browserName !== "webkit", "Chromium は、ブラウザの位置の調整が動いた行に従う")
      await openCheck(page, `case=replace&shell=${shell}`)
      await main(page).evaluate((el) => { el.scrollTop = 200 })
      await frames(page)
      await main(page).evaluate((el) => {
        const list = el.querySelector("ul")!
        for (const row of [...list.children].reverse().slice(1)) list.append(row)
      })
      await frames(page)
      expect((await scrollOf(page)).top).toBe(200)
    })

    test(`${name}: the element that keeps the range adds no scroll range, takes no input, and is not exposed or printed`, async ({ page, browserName }) => {
      test.skip(browserName !== "webkit", "WebKit だけに置く")
      await openCheck(page, `case=replace&shell=${shell}`)
      await frames(page)
      const range = main(page).locator("[data-slot=app-shell-scroll-range]")
      const size = page.viewportSize()!
      // 内容より低いウィンドウと、内容より高いウィンドウ
      for (const height of [size.height, 4000]) {
        await page.setViewportSize({ width: size.width, height })
        await frames(page)
        const sizes = await main(page).evaluate((el) => {
          const range = el.querySelector<HTMLElement>("[data-slot=app-shell-scroll-range]")!
          const read = () => [el.scrollHeight, el.scrollWidth, el.clientHeight, el.clientWidth]
          const present = read()
          range.style.display = "none"
          const absent = read()
          range.style.removeProperty("display")
          return { present, absent }
        })
        expect(sizes.present).toEqual(sizes.absent)
      }
      await page.setViewportSize(size)
      await frames(page)
      // ポインター：要素の範囲（左端の 1px）の操作は、下の内容に届く
      const hit = await range.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const seen = document.elementsFromPoint(box.left + 0.5, box.top + 100)
        return { height: box.height, found: seen.length > 0, hit: seen.includes(el) }
      })
      expect(hit.height).toBeGreaterThan(200)
      expect(hit).toMatchObject({ found: true, hit: false })
      // キーボードと支援技術
      expect(await range.evaluate((el) => {
        el.focus()
        return [document.activeElement === el, el.tabIndex, el.childNodes.length, el.getAttribute("aria-hidden"), getComputedStyle(el).visibility]
      })).toEqual([false, -1, 0, "true", "hidden"])
      const present = await main(page).ariaSnapshot()
      await range.evaluate((el) => { el.style.display = "none" })
      expect(await main(page).ariaSnapshot()).toBe(present)
      await range.evaluate((el) => { el.style.removeProperty("display") })
      // 印刷
      await expect(range).toHaveCSS("display", "block")
      await page.emulateMedia({ media: "print" })
      await expect(range).toHaveCSS("display", "none")
    })

    test(`${name}: the element that keeps the range follows the height of the content`, async ({ page, browserName }) => {
      test.skip(browserName !== "webkit", "WebKit だけに置く")
      await openCheck(page, `case=replace&shell=${shell}`)
      await frames(page)
      const read = () => main(page).evaluate((el) => {
        const range = el.querySelector<HTMLElement>("[data-slot=app-shell-scroll-range]")!
        const height = range.offsetHeight
        range.style.display = "none"
        const content = el.scrollHeight
        range.style.removeProperty("display")
        return { height, content, top: el.scrollTop, max: el.scrollHeight - el.clientHeight }
      })
      const first = await read()
      expect(first.height).toBe(first.content)
      // 長くなる
      await main(page).evaluate((el) => {
        const list = el.querySelector("ul")!
        for (let i = 0; i < 10; i++) list.append(list.children[0].cloneNode(true))
      })
      await frames(page)
      const longer = await read()
      expect(longer.content).toBe(first.content + 480)
      expect(longer.height).toBe(longer.content)
      // 末尾を見ている間に短くなる
      await main(page).evaluate((el) => { el.scrollTop = el.scrollHeight })
      await frames(page)
      expect((await read()).top).toBe(longer.max)
      await main(page).evaluate((el) => { for (let i = 0; i < 15; i++) el.querySelector("ul")!.lastElementChild!.remove() })
      await frames(page)
      const shorter = await read()
      expect(shorter.content).toBe(first.content - 240)
      expect(shorter.height).toBe(shorter.content)
      expect(shorter.top).toBe(shorter.max)
    })

    // 位置の調整を持たないブラウザ（Safari 26.3）の代わりに、すべての要素で調整を止め、overflow-anchor の計算値を空にする
    test(`${name}: a list that reuses its rows keeps the requested position in a browser without overflow-anchor`, async ({ page, browserName }) => {
      test.skip(browserName !== "webkit", "Chromium は、内容を置き換えても位置を失わず、App Shell は何もしない")
      await page.addInitScript(() => {
        const read = CSSStyleDeclaration.prototype.getPropertyValue
        CSSStyleDeclaration.prototype.getPropertyValue = function (property) {
          return property === "overflow-anchor" ? "" : read.call(this, property)
        }
      })
      await openCheck(page, `case=replace&shell=${shell}`)
      await page.addStyleTag({ content: "* { overflow-anchor: none !important }" })
      const tops = await main(page).evaluate(async (el) => {
        const wait = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50))))
        const list = document.createElement("div")
        const [before, after] = [document.createElement("div"), document.createElement("div")]
        const rows = Array.from({ length: 30 }, () => Object.assign(document.createElement("div"), { style: "height: 40px" }))
        list.append(before, ...rows, after)
        el.querySelector("ul")!.before(list)
        const render = () => {
          const first = Math.max(0, Math.min(970, Math.floor((el.scrollTop - list.offsetTop) / 40) - 5))
          before.style.height = `${first * 40}px`
          after.style.height = `${(970 - first) * 40}px`
          rows.forEach((row, i) => { row.textContent = `行 ${first + i}` })
        }
        render()
        el.addEventListener("scroll", render)
        const tops: number[] = []
        for (let i = 0; i < 6; i++) {
          el.scrollTop += 300
          await wait()
          tops.push(el.scrollTop)
        }
        return tops
      })
      expect(tops).toEqual([300, 600, 900, 1200, 1500, 1800])
    })
  }
})

// ------------------------------------------------------------------ App Shell のフォーカス

test.describe("App Shell: focus after navigation", { tag: "@webkit" }, () => {
  const sidebarLink = (page: Page, name: string) => page.getByRole("navigation", { name: "メインメニュー" }).getByRole("link", { name })

  async function navigate(page: Page, isMobile: boolean, name: string) {
    if (isMobile) {
      await page.getByRole("button", { name: "メニュー", exact: true }).click()
      await openedOverlay(page.getByRole("dialog", { name: "メニュー" }))
      await page.getByRole("dialog", { name: "メニュー" }).getByRole("link", { name }).click()
      await expect(page.getByRole("dialog")).toHaveCount(0)
    } else {
      await sidebarLink(page, name).click()
    }
  }

  test("first load does not take focus; h1 when present; main when there is no h1", async ({ page, isMobile }) => {
    await openCheck(page, "case=focus&p=heading")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
    await navigate(page, isMobile, "見出しなし")
    await expect(page.getByTestId("no-heading")).toBeVisible()
    await expect(main(page)).toBeFocused()
    await navigate(page, isMobile, "長いページ")
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
  })

  const finishLoading = (page: Page) => page.evaluate(() => (window as unknown as { __finishLoading: () => void }).__finishLoading())

  test("a heading shown later: focus goes to main, then the product calls focusHeading", async ({ page, isMobile }) => {
    await openCheck(page, "case=focus&p=heading")
    await navigate(page, isMobile, "遅れて表示")
    await expect(page.getByTestId("loading")).toBeVisible()
    await expect(main(page)).toBeFocused()
    await finishLoading(page)
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
    await expect(page.getByTestId("focused-later")).toHaveText("focusHeading の結果：true")
  })

  test("focusHeading does not take focus back from the user", async ({ page }) => {
    await openCheck(page, "case=focus&p=heading")
    await setHash(page, "#/structure-checks?case=focus&p=delayed")
    await expect(page.getByTestId("loading")).toBeVisible()
    await expect(main(page)).toBeFocused()
    // 読み込みの間に、利用者が Sidebar の項目へフォーカスを移した
    await page.locator("[data-slot=sidebar-nav] a, [data-slot=sidebar-trigger]").first().focus()
    await finishLoading(page)
    await expect(page.getByTestId("focused-later")).toHaveText("focusHeading の結果：false")
    await expect(page.getByRole("heading", { level: 1 })).not.toBeFocused()
  })

  // item 60（v0.1.2）：移動の後にフォーカスを受けた h1（読み込み中の表示）を、読み込みの後の表示が別の h1 に置き換える。
  // 修正の前は、フォーカスしていた h1 が文書から外れ、フォーカスが body に移った（Reference Application のホームと分析の画面で、
  // CI run 50870009617 の pages-loading-layout.spec.ts [webkit] の失敗）。読み込みの完了は __finishLoading で起こす（時間に依存しない）
  const replacedLoadingHeading = (page: Page) => page.getByTestId("replaced-loading").getByRole("heading", { level: 1, name: "見出しを置き換える" })
  const focusIsOnBody = (page: Page) => page.evaluate(() => document.activeElement === document.body || document.activeElement === null)

  test("a heading replaced by the product after loading: focus moves to the h1 that replaced it, not to the page body", async ({ page, isMobile }) => {
    await openCheck(page, "case=focus&p=heading")
    await navigate(page, isMobile, "見出しを置き換える")
    await expect(replacedLoadingHeading(page)).toBeFocused()
    await finishLoading(page)
    const loaded = page.getByTestId("replaced-loaded").getByRole("heading", { level: 1, name: "見出しを置き換える" })
    await expect(loaded).toBeFocused()
    await expect(page.getByTestId("replaced-loading")).toHaveCount(0)
    expect(await focusIsOnBody(page)).toBe(false)
  })

  test("a heading replaced by a layout without an h1: focus moves to main, not to the page body, and focusHeading moves it to an h1 shown later", async ({ page, isMobile }) => {
    await openCheck(page, "case=focus&p=heading")
    await navigate(page, isMobile, "見出しを置き換える")
    await expect(replacedLoadingHeading(page)).toBeFocused()
    await page.evaluate(() => (window as unknown as { __finishLoading: (result: "no-heading") => void }).__finishLoading("no-heading"))
    await expect(page.getByTestId("replaced-no-heading")).toBeVisible()
    await expect(main(page)).toBeFocused()
    // その後に h1 を表示した製品が focusHeading を呼ぶと、h1 へ移る（移動の後に h1 がなかった場合と同じ）
    await finishLoading(page)
    await expect(page.getByTestId("replaced-loaded").getByRole("heading", { level: 1, name: "見出しを置き換える" })).toBeFocused()
    await expect(page.getByTestId("focused-later")).toHaveText("focusHeading の結果：true")
  })

  test("a heading replaced after the user moved focus elsewhere: focus stays where the user put it", async ({ page, isMobile }) => {
    await openCheck(page, "case=focus&p=heading")
    await navigate(page, isMobile, "見出しを置き換える")
    await expect(replacedLoadingHeading(page)).toBeFocused()
    // 読み込みの間に、利用者が Sidebar の項目（モバイルはメニューのボタン）へフォーカスを移した
    const other = page.locator("[data-slot=sidebar-nav] a:visible, [data-slot=sidebar-trigger]:visible").first()
    await other.focus()
    await expect(other).toBeFocused()
    await finishLoading(page)
    await expect(page.getByTestId("replaced-loaded")).toBeVisible()
    await expect(other).toBeFocused()
  })

  test("a heading replaced after the user took focus off it (focus on the page body): focus stays on the page body", async ({ page, isMobile }) => {
    await openCheck(page, "case=focus&p=heading")
    await navigate(page, isMobile, "見出しを置き換える")
    await expect(replacedLoadingHeading(page)).toBeFocused()
    // h1 からフォーカスを外す（フォーカスを受けない場所を押した場合と同じく、body に移る）
    await replacedLoadingHeading(page).evaluate((el) => (el as HTMLElement).blur())
    expect(await focusIsOnBody(page)).toBe(true)
    // App Shell は、外したことを focusout の後のタスク（setTimeout 0）で記録する。同じ遅れのタイマーは登録した順に動くため、
    // ここで登録した setTimeout 0 が終わった時点で、記録は終わっている
    await page.evaluate(() => new Promise((r) => setTimeout(r, 0)))
    await finishLoading(page)
    await expect(page.getByTestId("replaced-loaded")).toBeVisible()
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    expect(await focusIsOnBody(page)).toBe(true)
  })

  test("a heading replaced together with a control the product focuses: focus stays on that control", async ({ page, isMobile }) => {
    await openCheck(page, "case=focus&p=heading")
    await navigate(page, isMobile, "見出しを置き換える")
    await expect(replacedLoadingHeading(page)).toBeFocused()
    // 読み込みの後の表示が、同じ描画で入力欄にフォーカスする（autoFocus）。App Shell は、製品が移したフォーカスを h1 へ移さない
    await page.evaluate(() => (window as unknown as { __finishLoading: (result: "autofocus") => void }).__finishLoading("autofocus"))
    const input = page.getByTestId("replaced-autofocus")
    await expect(input).toBeFocused()
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    await expect(input).toBeFocused()
  })

  // item 60 のフォローアップ（PR #137 の独立したレビューの L1）：修正の 3 つの規則の検品。
  // それぞれの規則を外した変異（flow-design-evidence/item60-followups/mutants）は、対応する 1 件で失敗する
  const finishLoadingAs = (page: Page, result: "partial") => page.evaluate((r) => (window as unknown as { __finishLoading: (result: "partial") => void }).__finishLoading(r), result)
  // 一部を読み込んだ表示の h1（読み込み中の表示の h1 だけを、別の要素に置き換える）
  const partialHeading = (page: Page) => page.getByTestId("replaced-partial-heading")

  test("a heading replaced twice (loading, partly loaded, loaded): focus follows each replacement", async ({ page, isMobile }) => {
    await openCheck(page, "case=focus&p=heading")
    await navigate(page, isMobile, "見出しを置き換える")
    await expect(replacedLoadingHeading(page)).toBeFocused()
    await finishLoadingAs(page, "partial")
    await expect(partialHeading(page)).toBeFocused()
    // 1 回目の置き換えで移した h1 も記録する（記録しないと、2 回目の置き換えでフォーカスが body に移る）
    await finishLoading(page)
    await expect(page.getByTestId("replaced-loaded").getByRole("heading", { level: 1, name: "見出しを置き換える" })).toBeFocused()
    expect(await focusIsOnBody(page)).toBe(false)
  })

  test("a heading replaced while main is scrolled: focus moves to the new h1 without scrolling main", async ({ page, isMobile }) => {
    await openCheck(page, "case=focus&p=heading")
    await navigate(page, isMobile, "見出しを置き換える")
    await expect(replacedLoadingHeading(page)).toBeFocused()
    // 利用者が読み込み中の表示をスクロールした（h1 は main の表示の範囲の外）
    const scrolled = await main(page).evaluate((el) => {
      el.scrollTop = 400
      const h1 = el.querySelector("h1")!.getBoundingClientRect()
      return { top: el.scrollTop, h1Above: h1.bottom <= el.getBoundingClientRect().top }
    })
    expect(scrolled).toEqual({ top: 400, h1Above: true })
    // 置き換えた後の h1（一部を読み込んだ表示。Sticky の Page Header の中ではなく、main の表示の範囲の外にある）へ、スクロールせずに移す
    await finishLoadingAs(page, "partial")
    await expect(partialHeading(page)).toBeFocused()
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    expect(await main(page).evaluate((el) => el.scrollTop)).toBe(400)
  })

  test("the window loses focus while the h1 has focus: a later replacement still moves focus to the new h1", async ({ page, isMobile }) => {
    await openCheck(page, "case=focus&p=heading")
    await navigate(page, isMobile, "見出しを置き換える")
    await expect(replacedLoadingHeading(page)).toBeFocused()
    // ウィンドウからフォーカスが離れると、フォーカスしている要素は blur と focusout を受け取り、document.activeElement のまま残る。
    // その順序の event を送る（ヘッドレスのブラウザでは、ウィンドウのフォーカスを外せないため）
    const stays = await replacedLoadingHeading(page).evaluate((el) => {
      el.dispatchEvent(new FocusEvent("blur"))
      el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
      return document.activeElement === el
    })
    expect(stays).toBe(true)
    // App Shell は、focusout の後のタスク（setTimeout 0）で記録を確かめる。ここで登録した setTimeout 0 が終わった時点で、確認は終わっている
    await page.evaluate(() => new Promise((r) => setTimeout(r, 0)))
    await finishLoading(page)
    await expect(page.getByTestId("replaced-loaded").getByRole("heading", { level: 1, name: "見出しを置き換える" })).toBeFocused()
  })

  test("focusOnNavigate=false: when the next page replaces the h1 that received focus, focus is not moved to the new page's h1", async ({ page }) => {
    await openCheck(page, "case=focus&p=heading")
    await setHash(page, "#/structure-checks?case=focus&p=long")
    await expect(page.getByRole("heading", { level: 1, name: "長いページ" })).toBeFocused()
    // 戻る・進むと同じく、フォーカスを移さない移動（製品が位置とフォーカスを復元する）。前のページの h1 が外れ、フォーカスは body に移る。
    // App Shell は、前のページの h1 がなくなったことを「製品が h1 を置き換えた」とは扱わない
    await setHash(page, "#/structure-checks?case=focus&p=heading&focus=off")
    await expect(page.getByRole("heading", { level: 1, name: "見出しあり" })).toBeVisible()
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    expect(await focusIsOnBody(page)).toBe(true)
  })

  test("focusHeading does nothing on the first load (no navigation)", async ({ page }) => {
    await openCheck(page, "case=focus&p=delayed")
    await expect(page.getByTestId("loading")).toBeVisible()
    await finishLoading(page)
    await expect(page.getByTestId("focused-later")).toHaveText("focusHeading の結果：false")
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
  })

  test("navigating twice in a row: only the last page receives focus and the top position", async ({ page }) => {
    await openCheck(page, "case=focus&p=long")
    // フォーカスの移動を記録し、取り消した移動の処理がフォーカスを動かさないことを確かめる
    await page.evaluate(() => {
      const w = window as unknown as { __focusLog: string[] }
      w.__focusLog = []
      document.addEventListener("focusin", (e) => w.__focusLog.push((e.target as HTMLElement).tagName))
    })
    const log = () => page.evaluate(() => (window as unknown as { __focusLog: string[] }).__focusLog.splice(0))
    await main(page).evaluate((el) => el.scrollTo({ top: 600 }))
    await page.evaluate(() => {
      window.location.hash = "#/structure-checks?case=focus&p=no-heading"
      window.location.hash = "#/structure-checks?case=focus&p=heading"
    })
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("見出しあり")
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
    expect(await main(page).evaluate((el) => el.scrollTop)).toBe(0)
    expect(await log()).toEqual(["H1"])
    await page.evaluate(() => {
      window.location.hash = "#/structure-checks?case=focus&p=long"
      window.location.hash = "#/structure-checks?case=focus&p=no-heading"
    })
    await expect(page.getByTestId("no-heading")).toBeVisible()
    await expect(main(page)).toBeFocused()
    expect(await log()).toEqual(["MAIN"])
  })

  test("focusOnNavigate=false keeps focus on the activated control", async ({ page, isMobile }) => {
    test.skip(isMobile, "Sidebar の項目にフォーカスを残す（デスクトップ）")
    await openCheck(page, "case=focus&p=heading&focus=off")
    // WebKit はクリックでリンクにフォーカスを移さないため、キーボードで押して確かめる
    const link = sidebarLink(page, "長いページ")
    await link.focus()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("長いページ")
    await expect(link).toBeFocused()
    await expect(page.getByRole("heading", { level: 1 })).not.toBeFocused()
  })

  test("scrollOnNavigate=false with the product restoring the position; focus does not move the scroll", async ({ page, isMobile }) => {
    await openCheck(page, "case=focus&p=long&restore=on")
    await main(page).evaluate((el) => el.scrollTo({ top: 500 }))
    await expect.poll(() => main(page).evaluate((el) => el.scrollTop)).toBe(500)
    await navigate(page, isMobile, "見出しあり")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("見出しあり")
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
    await navigate(page, isMobile, "長いページ")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("長いページ")
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
    // 製品が復元した位置を、フォーカスの移動（preventScroll）が変えない
    expect(await main(page).evaluate((el) => el.scrollTop)).toBe(500)
  })
})

// ------------------------------------------------------------------ Bottom Navigation と入力

test.describe("Bottom Navigation: hidden only while entering text", { tag: "@webkit" }, () => {
  test.skip(({ isMobile }) => !isMobile, "モバイルの表示")

  test("text fields hide it; read-only fields and selection controls do not", async ({ page }) => {
    await openCheck(page, "case=bottom")
    const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches)
    test.skip(!coarse, "タッチ操作の端末の判定（pointer: coarse）が有効な環境")
    const bottom = page.getByTestId("bottom-nav")
    const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    const cases: [string, boolean][] = [
      ["in-text", true],
      ["in-readonly", false],
      ["in-date", false],
      ["in-textarea", true],
      ["in-editable", true],
      ["in-select", false],
      ["in-combobox", false],
      ["in-checkbox", false],
    ]
    for (const [id, hides] of cases) {
      await page.getByTestId(id).focus()
      if (hides) await expect(bottom, id).toBeHidden()
      else await expect(bottom, id).toBeVisible()
      await blur()
      await expect(bottom, `${id} blur`).toBeVisible()
    }
    // 入力できる Combobox：開くと検索欄（input）にフォーカスが移り、隠れる。閉じてトリガーに戻ると表示する
    await page.getByTestId("in-combobox").click()
    await expect(page.getByTestId("in-combobox-input")).toBeFocused()
    await expect(bottom).toBeHidden()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("in-combobox")).toBeFocused()
    await expect(bottom).toBeVisible()
    // ページを移動した後（フォーカスは h1）も表示する
    await page.getByTestId("in-text").focus()
    await expect(bottom).toBeHidden()
    await setHash(page, "#/structure-checks?case=bottom&p=bookings")
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
    await expect(bottom).toBeVisible()
  })

  test("hideWhileTyping=false keeps it visible", async ({ page }) => {
    await openCheck(page, "case=bottom&hide=off")
    await page.getByTestId("in-text").focus()
    await expect(page.getByTestId("bottom-nav")).toBeVisible()
  })

  test("320px with five items and long labels: no overflow, targets of 48px or more", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    // 2 つ目は hash だけの移動で、ページは同じ（main の待ちは前の表示で成り立つ）。前の表示（短いラベル）を測らないよう、
    // その表示にだけあるラベルの項目（2 つ目の項目）を待つ
    const secondLabel: Record<string, string> = { "case=bottom": "さがす", "case=bottom&long=1": "宿と体験をさがす" }
    for (const q of ["case=bottom", "case=bottom&long=1"]) {
      await openCheck(page, q)
      const bottom = page.getByTestId("bottom-nav")
      await bottom.getByRole("link", { name: secondLabel[q], exact: true }).waitFor()
      const items = bottom.getByRole("link")
      await expect(items).toHaveCount(5)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      expect(await bottom.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      for (const item of await items.all()) {
        const b = await box(item)
        expect(b.width, q).toBeGreaterThanOrEqual(48)
        expect(b.height, q).toBeGreaterThanOrEqual(48)
        // 長いラベルは 2 行までで切り、項目の外にはみ出さない
        const label = item.locator("span").last()
        expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), q).toBe(true)
        expect((await box(label)).height, q).toBeLessThanOrEqual(2 * 18 + 1)
      }
      // 名前は省略しない（切った文字も読み上げる）
      if (q.endsWith("long=1")) await expect(items.nth(1)).toHaveAccessibleName("宿と体験をさがす")
    }
  })
})

// ------------------------------------------------------------------ Section Layout

test.describe("Section Layout: headings, landmarks, IDs", { tag: "@webkit" }, () => {
  test("nesting, explicit levels, landmarks, custom title IDs, sections without a title", async ({ page }) => {
    await openCheck(page, "case=sections")
    const nest = page.getByTestId("nest")
    for (const [name, level] of [
      ["階層 2", 2],
      ["階層 3", 3],
      ["階層 4", 4],
      ["階層 5", 5],
      ["階層 6", 6],
      ["階層 7（h6 のまま）", 6],
    ] as const) {
      await expect(nest.getByRole("heading", { name, exact: true, level })).toHaveCount(1)
    }
    await expect(page.getByTestId("explicit").getByRole("heading", { level: 4, name: "明示した階層 4" })).toHaveCount(1)
    // landmark：見出しを名前にした region
    const regions = page.getByTestId("sections").getByRole("region")
    await expect(regions).toHaveCount(3)
    await expect(page.getByRole("region", { name: "請求の設定" })).toHaveAttribute("data-testid", "landmark")
    // 独自の id（Section の titleId）
    await expect(page.getByRole("heading", { name: "請求の履歴" })).toHaveAttribute("id", "billing-history")
    await expect(page.getByTestId("custom-id")).toHaveAttribute("aria-labelledby", "billing-history")
    await expect(page.getByRole("region", { name: "請求の履歴" })).toHaveCount(1)
    // 見出しを後から表示・削除する landmark：SectionTitle の登録で aria-labelledby が追従する
    const dynamic = page.getByTestId("dynamic")
    await expect(dynamic).not.toHaveAttribute("aria-labelledby")
    await dynamic.getByTestId("toggle-title").click()
    await expect(page.getByRole("region", { name: "後から表示した見出し" })).toHaveCount(1)
    await dynamic.getByTestId("toggle-title").click()
    await expect(dynamic).not.toHaveAttribute("aria-labelledby")
    // aria-label で名前を付けた Section
    await expect(page.getByRole("region", { name: "お知らせ" })).not.toHaveAttribute("aria-labelledby")
    // 見出しのない landmark は、存在しない id を参照しない（region にならない）
    await expect(page.getByTestId("no-title")).not.toHaveAttribute("aria-labelledby")
    // landmark を指定しない Section は region にしない
    await expect(page.getByTestId("plain")).not.toHaveAttribute("aria-labelledby")
    // 参照先がすべて存在し、id が重複しない
    const result = await page.evaluate(() => {
      const ids = Array.from(document.querySelectorAll("[id]")).map((e) => e.id)
      const missing = Array.from(document.querySelectorAll("[aria-labelledby]"))
        .flatMap((e) => e.getAttribute("aria-labelledby")!.split(" "))
        .filter((id) => !document.getElementById(id))
      return { duplicates: ids.filter((id, i) => ids.indexOf(id) !== i), missing }
    })
    expect(result).toEqual({ duplicates: [], missing: [] })
  })

  test("long headings wrap; actions move below the heading on a narrow screen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await openCheck(page, "case=sections")
    const long = page.getByTestId("long")
    const heading = long.getByRole("heading", { level: 2 })
    expect(await heading.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    const h = await settledBox(heading)
    const actions = await box(long.locator("[data-slot=section-actions]"))
    expect(actions.y).toBeGreaterThanOrEqual(h.y + h.height)
    await expect(long.getByRole("button", { name: "既定に戻す" })).toBeVisible()
    await expect(long.getByRole("button", { name: "履歴を見る" })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
})

// ------------------------------------------------------------------ Page Header と Page Layout

test.describe("Page Header and Page Layout: sticky, text size", { tag: "@webkit" }, () => {
  test("sticky header: scroll-padding follows its height and is removed when it stops sticking", async ({ page }) => {
    await openCheck(page, "case=sticky")
    const m = page.getByTestId("sticky-main")
    const header = page.locator("[data-slot=page-header]")
    const padding = () => m.evaluate((el) => parseFloat(getComputedStyle(el).scrollPaddingTop))
    await m.evaluate((el) => el.scrollTo({ top: 400 }))
    await expect(header).toHaveAttribute("data-stuck", "true")
    const before = (await box(header)).height
    await expect.poll(padding).toBeCloseTo(before, 0)
    // 高さが変わる（補足を表示する）と、scroll-padding-top も変わる
    await page.getByTestId("toggle-more").click()
    await expect.poll(async () => (await box(header)).height).toBeGreaterThan(before)
    const after = (await box(header)).height
    await expect.poll(padding).toBeCloseTo(after, 0)
    // 隠れる位置のボタンにフォーカスしても、Page Header の下に入らない
    const target = page.getByRole("button", { name: "開く 12", exact: true })
    await target.focus()
    await expect.poll(async () => (await box(target)).y).toBeGreaterThanOrEqual((await box(header)).y + after - 1)
    // 固定をやめると、scroll-padding-top と CSS 変数を取り除く
    await page.getByTestId("toggle-sticky").click()
    await expect(header).not.toHaveAttribute("data-sticky")
    await expect.poll(padding).toBe(0)
    expect(await m.evaluate((el) => el.style.getPropertyValue("--app-shell-sticky-top"))).toBe("")
  })

  // 通知（Toast）の表示中に、AppShellMain の中でキーボードでフォーカスを移した要素が、通知の並びの下に隠れない（WCAG 2.2 の
  // 2.4.11）。AppShellMain は、Toaster が <html> に設定する --toast-stack-height（40rem 未満の画面）から、main 自身の余白
  // （--toast-scroll-padding）を求めて scroll-padding-bottom に使う（app-shell.tsx）。
  // 修正の前は、フォーカスを移しても AppShellMain はスクロールせず、ボタンは通知の下に残った。
  const toastRows = (m: Locator) => m.getByRole("button", { name: /^開く \d+$/ })

  // AppShellMain の scroll-padding-bottom と、通知の並びの上端から main の下端までの高さ（+ 8px）、上限（main の高さ − 上の余白 − 4rem）
  const toastPadding = (m: Locator) =>
    m.evaluate((main) => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const tops = [...document.querySelectorAll("[data-slot=toast]:not([data-limited])")].map((t) => t.getBoundingClientRect().top)
      const style = getComputedStyle(main)
      return {
        padding: parseFloat(style.scrollPaddingBottom),
        fromMainBottom: main.getBoundingClientRect().bottom - Math.min(...tops) + 8,
        cap: main.clientHeight - parseFloat(style.scrollPaddingTop) - 4 * rem,
        belowMain: document.documentElement.clientHeight - main.getBoundingClientRect().bottom,
      }
    })

  // 行のボタンのうち、main の scroll-padding-bottom の範囲（または、その下）にある最初のものの直前の操作（直前の行のボタン、
  // 最初の行なら「通知を表示」）にスクロールせずにフォーカスを置き、Tab でそのボタンへ移る。移った先のボタンを返す
  async function tabIntoPadding(page: Page, m: Locator) {
    const rows = toastRows(m)
    const index = await rows.evaluateAll((els) => {
      const main = els[0].closest("[data-slot=app-shell-main]")!
      const limit = main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).scrollPaddingBottom)
      return els.findIndex((el) => el.getBoundingClientRect().bottom > limit)
    })
    expect(index, "余白の範囲にある行のボタン").toBeGreaterThanOrEqual(0)
    const target = rows.nth(index)
    const previous = index > 0 ? rows.nth(index - 1) : page.getByTestId("show-toasts")
    await previous.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await page.keyboard.press(tabKey(page))
    await expect(target).toBeFocused()
    return target
  }

  test("toasts: keyboard focus in AppShellMain is scrolled above the toast stack without a layout change", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await openCheck(page, "case=toast")
    const m = page.getByTestId("toast-main")
    await page.getByTestId("show-toasts").click()
    await expect(page.locator("[data-slot=toast]")).toHaveCount(2)
    await toastsSettled(page)
    // 通知の並びに覆われた最初の行のボタンを探す（前提：そのようなボタンがある）
    const rows = toastRows(m)
    let index = -1
    for (let i = 0; i < (await rows.count()); i++) {
      if ((await toastsOver(rows.nth(i))) > 0) {
        index = i
        break
      }
    }
    expect(index, "通知の並びに覆われた行のボタン").toBeGreaterThan(0)
    const target = rows.nth(index)
    // AppShellMain の内容の中での位置
    const layout = () => target.evaluate((el) => {
      const main = el.closest("[data-slot=app-shell-main]")!
      return Math.round(el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop)
    })
    const before = await layout()
    const scrolled = await m.evaluate((el) => el.scrollTop)
    // 直前の行のボタンにスクロールせずにフォーカスを置き、Tab で移る
    await rows.nth(index - 1).evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await page.keyboard.press(tabKey(page))
    await expect(target).toBeFocused()
    // フォーカスの移動と同時にスクロールする。通知を 2 件表示したまま、通知はボタンに重ならない
    await expect(page.locator("[data-slot=toast]")).toHaveCount(2)
    expect(await toastsOver(target)).toBe(0)
    // スクロールしたのは AppShellMain（文書ではない）。配置は変わらない
    expect(await m.evaluate((el) => el.scrollTop)).toBeGreaterThan(scrolled)
    expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0)
    expect(await layout()).toBe(before)
    // main の下端は画面の下端にあるため、余白は --toast-stack-height と同じ
    const padding = await toastPadding(m)
    expect(padding.belowMain).toBe(0)
    expect(Math.abs(padding.padding - padding.fromMainBottom)).toBeLessThan(1.5)
    expect(padding.padding).toBe(await page.evaluate(() => parseFloat(document.documentElement.style.getPropertyValue("--toast-stack-height"))))
  })

  // 回帰の検品（PR #103 の independent review の指摘 3）。MinimalShell の main は、画面の下端までの縦のスクロールの領域で、
  // <html> の --toast-scroll-padding を受け継いで scroll-padding-bottom に使う。修正の前は main に scroll-padding がなく、
  // フォーカスした行のボタンは通知の下に残った（393×480 で、3 か所のフォーカスの位置のうち 1〜3 か所で全体が隠れた）。
  test("toasts: keyboard focus in MinimalShell's main is scrolled above the toast stack without a layout change", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 480 })
    await openCheck(page, "case=toast-minimal")
    const m = page.locator("[data-slot=minimal-shell-main]")
    await page.getByTestId("show-toasts").click()
    await expect(page.locator("[data-slot=toast]")).toHaveCount(2)
    await toastsSettled(page)
    // 通知の並びに覆われた最初の行のボタンを探す（前提：そのようなボタンがある。Chromium では最初の行が覆われる）
    const rows = toastRows(m)
    let index = -1
    for (let i = 0; i < (await rows.count()); i++) {
      if ((await toastsOver(rows.nth(i))) > 0) {
        index = i
        break
      }
    }
    expect(index, "通知の並びに覆われた行のボタン").toBeGreaterThanOrEqual(0)
    const target = rows.nth(index)
    // main の内容の中での位置
    const layout = () => target.evaluate((el) => {
      const main = el.closest("[data-slot=minimal-shell-main]")!
      return Math.round(el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop)
    })
    const before = await layout()
    const scrolled = await m.evaluate((el) => el.scrollTop)
    // 直前の操作（直前の行のボタン、最初の行なら「通知を表示」）にスクロールせずにフォーカスを置き、Tab で移る
    const previous = index > 0 ? rows.nth(index - 1) : page.getByTestId("show-toasts")
    await previous.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await page.keyboard.press(tabKey(page))
    await expect(target).toBeFocused()
    // フォーカスの移動と同時にスクロールする。通知を 2 件表示したまま、通知はボタンに重ならない
    await expect(page.locator("[data-slot=toast]")).toHaveCount(2)
    expect(await toastsOver(target)).toBe(0)
    // スクロールしたのは MinimalShell の main（文書ではない）。配置は変わらない
    expect(await m.evaluate((el) => el.scrollTop)).toBeGreaterThan(scrolled)
    expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0)
    expect(await layout()).toBe(before)
    // main の下端は画面の下端にあるため、余白は <html> の --toast-stack-height と同じ
    expect(await m.evaluate((el) => parseFloat(getComputedStyle(el).scrollPaddingBottom))).toBe(
      await page.evaluate(() => parseFloat(document.documentElement.style.getPropertyValue("--toast-stack-height")))
    )
  })

  // 回帰の検品（PR #103 の自動の review）。Bottom Navigation があると、main の下端は画面の下端より上にある。余白は main の下端から
  // 測る。修正の前は、画面の下端から測った --toast-stack-height をそのまま使い、Bottom Navigation の高さの分だけ大きかった。
  test("toasts with a Bottom Navigation: AppShellMain's padding is measured from its own bottom edge", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await openCheck(page, "case=toast&nav=1")
    const m = page.getByTestId("toast-main")
    await expect(page.getByTestId("bottom-nav")).toBeVisible()
    await page.getByTestId("show-toasts").click()
    await expect(page.locator("[data-slot=toast]")).toHaveCount(2)
    await toastsSettled(page)
    const padding = await toastPadding(m)
    // 前提：main の下に Bottom Navigation があり、通知の並びが main の下部を覆う。上限には達しない
    expect(padding.belowMain).toBeGreaterThan(40)
    expect(padding.fromMainBottom).toBeGreaterThan(8)
    expect(padding.fromMainBottom).toBeLessThan(padding.cap)
    // 値は切り上げた px（画面の下端からの高さと、main の下端までの差で 2 回）。実際の位置との差は 2.5px 未満
    expect(Math.abs(padding.padding - padding.fromMainBottom)).toBeLessThan(2.5)
    const target = await tabIntoPadding(page, m)
    await expect(page.locator("[data-slot=toast]")).toHaveCount(2)
    expect(await toastsOver(target)).toBe(0)
  })

  // 回帰の検品（PR #103 の自動の review）。低い画面（393×360、Header と Bottom Navigation、通知 3 件）では、通知の並びが main の
  // ほとんどを覆う。余白は main の高さから上の余白と 4rem を引いた値を上限にし、フォーカスした要素を main の表示の範囲に置く。
  // 修正の前は、余白が main の高さを超え、フォーカスした要素を置く位置がなかった。
  test("toasts on a short screen: AppShellMain's padding leaves 4rem for the focused element", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 360 })
    await openCheck(page, "case=toast&nav=1&n=3")
    const m = page.getByTestId("toast-main")
    await page.getByTestId("show-toasts").click()
    await expect(page.locator("[data-slot=toast]")).toHaveCount(3)
    await toastsSettled(page)
    const padding = await toastPadding(m)
    // 前提：通知の並びの高さが上限を超える
    expect(padding.fromMainBottom).toBeGreaterThan(padding.cap)
    expect(Math.abs(padding.padding - Math.floor(padding.cap))).toBeLessThan(1)
    const target = await tabIntoPadding(page, m)
    // フォーカスしたボタンは main の表示の範囲にある（通知の並びには重なりうる）
    const inside = await target.evaluate((el) => {
      const main = el.closest("[data-slot=app-shell-main]")!.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      return { top: r.top - main.top, bottom: main.bottom - r.bottom }
    })
    expect(inside.top).toBeGreaterThanOrEqual(-0.5)
    expect(inside.bottom).toBeGreaterThanOrEqual(-0.5)
    expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0)
  })

  // 回帰の検品（PR #103 の自動の review）。Toaster が 2 つある（アプリの Toaster は通知なし、ページの Toaster は通知 2 件）。
  // 修正の前は、2 つの Toaster が <html> の --toast-stack-height を互いに消し合い、ページが応答しなくなった。
  test("toasts: two Toasters publish the larger stack height and the page keeps responding", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await openCheck(page, "case=toast-nested")
    await page.getByTestId("mount-toaster").click()
    await expect(page.locator("[data-slot=toaster]")).toHaveCount(2)
    await page.getByTestId("show-toasts").click()
    const stack = () =>
      page.evaluate(() => {
        const tops = [...document.querySelectorAll("[data-slot=toast]")].map((t) => t.getBoundingClientRect().top)
        const value = parseFloat(document.documentElement.style.getPropertyValue("--toast-stack-height"))
        return tops.length === 2 && Math.abs(value - (document.documentElement.clientHeight - Math.min(...tops) + 8)) < 1.5
      })
    await expect.poll(stack, { timeout: 5000 }).toBe(true)
    await toastsSettled(page)
    expect(await stack()).toBe(true)
    // 通知を閉じると、--toast-stack-height を外す
    await closeToasts(page)
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--toast-stack-height")), { timeout: 5000 }).toBe("")
  })

  // Toaster を、通知を追加した後に表示する（Viewport は、Portal の要素ができた後に DOM に入る）。表示した後に、通知の並びの高さを
  // 設定する。
  test("toasts: a Toaster mounted after the toasts were added publishes the stack height", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await openCheck(page, "case=toast-nested")
    await page.getByTestId("show-toasts").click()
    await expect(page.locator("[data-slot=toaster]")).toHaveCount(1)
    await page.getByTestId("mount-toaster").click()
    await expect(page.locator("[data-slot=toast]")).toHaveCount(2)
    await toastsSettled(page)
    const value = await page.evaluate(() => {
      const tops = [...document.querySelectorAll("[data-slot=toast]")].map((t) => t.getBoundingClientRect().top)
      return {
        value: parseFloat(document.documentElement.style.getPropertyValue("--toast-stack-height")),
        expected: document.documentElement.clientHeight - Math.min(...tops) + 8,
      }
    })
    expect(Math.abs(value.value - value.expected)).toBeLessThan(1.5)
  })

  // 回帰の検品（PR #103 の independent review の指摘 8）。Toaster の ref に、cleanup の関数を返す callback ref（React 19）を
  // 渡す。Toaster は、内部の ref とまとめた callback ref で、外すときに渡された ref の cleanup を呼ぶ（null では呼ばない）。
  // 修正の前は、まとめた ref が cleanup を返さず、React はまとめた ref を null で呼び、渡された ref も null で呼ばれた。
  test("toasts: a Toaster's callback ref gets its cleanup called, not null, when the Toaster unmounts", async ({ page }) => {
    await openCheck(page, "case=toast-nested")
    const calls = () => page.evaluate(() => (window as unknown as { __toasterRef?: string[] }).__toasterRef ?? [])
    expect(await calls()).toEqual([])
    await page.getByTestId("mount-toaster").click()
    await expect(page.locator("[data-slot=toaster]")).toHaveCount(2)
    // プレビューは StrictMode で動くため、表示のときに React が ref を付け、外し、付け直す（attach、cleanup、attach）
    const mounted = await calls()
    expect(mounted.at(-1)).toBe("attach")
    expect(mounted).not.toContain("null")
    await page.getByTestId("unmount-toaster").click()
    await expect(page.locator("[data-slot=toaster]")).toHaveCount(1)
    const unmounted = await calls()
    expect(unmounted.slice(0, mounted.length)).toEqual(mounted)
    expect(unmounted.slice(mounted.length)).toEqual(["cleanup"])
    expect(unmounted).not.toContain("null")
  })

  test("browser text size: rem widths and padding grow, the page never scrolls sideways", async ({ page, isMobile }) => {
    test.skip(isMobile, "画面の幅を変えて確かめる")
    for (const [width, font] of [
      [1920, 20],
      [1280, 24],
      [1280, 32],
      [390, 24],
    ] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto("/#/structure-app?page=customer&id=C-00002")
      await page.getByRole("heading", { level: 1 }).waitFor()
      await page.evaluate((f) => (document.documentElement.style.fontSize = `${f}px`), font)
      const layout = page.locator("[data-slot=page-layout]")
      const content = page.locator("[data-slot=page-layout-content]")
      await settledBox(content)
      const pad = parseFloat(await css(layout, "padding-left"))
      // 文字の大きさの設定は、ルートの font-size で近似する。メディアクエリ（md）の rem はブラウザの初期値（16px）を基準にするため、
      // 余白の切り替えは 768px のまま。実際のブラウザの設定の変更とは、ブレークポイントの位置が異なる
      expect(pad, `${width}/${font}`).toBeCloseTo((width >= 768 ? 1.5 : 1) * font, 0)
      // 最大幅は 60rem。領域が広ければ 60rem、狭ければ領域の幅
      const avail = (await box(layout)).width - 2 * pad
      expect((await box(content)).width, `${width}/${font}`).toBeCloseTo(Math.min(60 * font, avail), 0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}/${font}`).toBe(true)
      await page.evaluate(() => (document.documentElement.style.fontSize = ""))
    }
  })

  test("long title with several actions at 320px: everything stays visible without page scroll", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto("/#/structure-app?page=customer&id=C-00002&long=1")
    const h1 = page.getByRole("heading", { level: 1 })
    await h1.waitFor()
    expect(await h1.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await expect(page.getByRole("button", { name: "メールを作成" })).toBeVisible()
    await expect(page.getByRole("button", { name: "編集" })).toBeVisible()
    const a = await box(page.locator("[data-slot=page-header-actions]"))
    expect(a.x + a.width).toBeLessThanOrEqual(320)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
})
