import { expect, test, type Locator, type Page } from "@playwright/test"

import { clickAccepted, closeToasts, css, pressedOnTarget, recordPress, sameColor, scrollAboveToasts, toastsOver, toastsSettled, token } from "./helpers"
import { collectPageErrors } from "./page-errors"

// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
collectPageErrors(test)

// Feedback Components v0.1 の確定時に追加した回帰テスト

async function open(page: Page, id: string) {
  await page.goto(`/#/${id}`)
  await page.getByRole("heading", { level: 1 }).waitFor()
}

const box = async (l: Locator) => (await l.boundingBox())!
const visibleSvgs = (l: Locator) => l.locator(":scope > svg:visible, :scope > [data-slot=alert-icon]:visible")

test.describe("Alert icons", { tag: "@webkit" }, () => {
  test("variant, icon prop, child icon, icon=false never duplicate", async ({ page }) => {
    await open(page, "alert")
    const auto = page.getByTestId("alert-icon-auto")
    const prop = page.getByTestId("alert-icon-prop")
    const child = page.getByTestId("alert-icon-child")
    const none = page.getByTestId("alert-icon-none")
    await expect(visibleSvgs(auto)).toHaveCount(1)
    await expect(visibleSvgs(prop)).toHaveCount(1)
    await expect(visibleSvgs(child)).toHaveCount(1)
    await expect(none.locator("svg")).toHaveCount(0)
    // 子要素のアイコンは、自動のアイコンと同じ大きさ、色、位置
    const childIcon = child.locator(":scope > svg:not([data-slot=alert-icon])")
    expect((await box(childIcon)).width).toBe(20)
    expect(sameColor(await css(childIcon, "color"), await token(page, "--destructive"))).toBe(true)
    const titleX = async (a: Locator) => (await box(a.locator("[data-slot=alert-title]"))).x - (await box(a)).x
    expect(await titleX(child)).toBe(await titleX(auto))
    expect(await titleX(prop)).toBe(await titleX(auto))
    // アイコンなしは、タイトルが左端から始まる
    expect(await titleX(none)).toBe(17)
  })
})

test.describe("Avatar names", { tag: "@webkit" }, () => {
  test("label, alt, fallback, inside button and link", async ({ page }) => {
    await open(page, "avatar")
    // 名前と並べる、名前がない：装飾
    await expect(page.getByTestId("avatar-with-name").locator("[data-slot=avatar]")).toHaveAttribute("aria-hidden", "true")
    // label
    await expect(page.getByTestId("avatar-labelled")).toHaveAccessibleName("佐藤 健")
    // alt を名前にする
    const alt = page.getByTestId("avatar-alt")
    await expect(alt).toHaveAttribute("role", "img")
    await expect(alt).toHaveAccessibleName("佐藤 健")
    await expect(alt.locator("img")).toHaveAttribute("alt", "")
    // 画像の取得に失敗しても名前は残る
    const failed = page.getByTestId("avatar-alt-failed")
    await expect(failed.locator("[data-slot=avatar-fallback]")).toBeVisible()
    await expect(failed.locator("img")).toHaveCount(0)
    await expect(failed).toHaveAccessibleName("山田 花子")
    // ボタンの中：名前はボタン、Avatar は装飾
    const button = page.getByTestId("avatar-in-button")
    await expect(button).toHaveAccessibleName("佐藤 健のプロフィールを開く")
    await expect(button.locator("[data-slot=avatar]")).toHaveAttribute("aria-hidden", "true")
    // リンクの中：Avatar の label がリンクの名前になる
    await expect(page.getByTestId("avatar-in-link")).toHaveAccessibleName("山田 花子のプロフィール")
  })
})

test.describe("Tooltip delay precedence", () => {
  test("default 700ms, provider, trigger", async ({ page, isMobile }) => {
    test.skip(isMobile, "Base UI の Tooltip はタッチ操作では開かない")
    await open(page, "tooltip")
    const measure = async (trigger: string, tip: string) => {
      await page.mouse.move(0, 0)
      await page.waitForTimeout(500)
      const t = page.getByTestId(trigger)
      await t.scrollIntoViewIfNeeded()
      const start = Date.now()
      await t.hover()
      await page.getByTestId(tip).waitFor({ state: "visible", timeout: 4000 })
      const ms = Date.now() - start
      await page.mouse.move(0, 0)
      await expect(page.getByTestId(tip)).toHaveCount(0)
      return ms
    }
    const def = await measure("tooltip-default-trigger", "tooltip-default-delay")
    expect(def).toBeGreaterThanOrEqual(650)
    expect(def).toBeLessThan(1300)
    const provider = await measure("tooltip-provider-trigger", "tooltip-provider-delay")
    expect(provider).toBeGreaterThanOrEqual(150)
    expect(provider).toBeLessThan(650)
    const trigger = await measure("tooltip-trigger-delay-trigger", "tooltip-trigger-delay")
    expect(trigger).toBeGreaterThanOrEqual(1400)
  })
})

const visibleToasts = (page: Page) => page.locator("[data-slot=toast]:not([data-limited]):not([data-ending-style])")

// 通知の並びの近くにある操作を押す。通知の並びが動き終わるまで待ち、操作が通知に覆われていれば、文書をスクロールして通知の上に
// 出してから、見えている中央を page.mouse で押す。押したときと離したときのイベントが、操作に届いたことを確かめる。
// 通知が上へ動く途中に押すと、押下が通知に届くか、押したときと離したときの対象が分かれて、操作が押されない（item 36 と同じ）。
async function pressAboveToasts(page: Page, target: Locator) {
  await toastsSettled(page)
  await scrollAboveToasts(target)
  expect(await toastsOver(target)).toBe(0)
  const b = await box(target)
  await recordPress(target)
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  expect(await pressedOnTarget(page)).toEqual([true, true])
}

async function fourthPersistentToast(page: Page) {
  for (let i = 0; i < 3; i++) await page.getByTestId("toast-destructive").click()
  await pressAboveToasts(page, page.getByTestId("toast-action"))
  await page.waitForTimeout(300)
  const limited = page.locator("[data-slot=toast][data-limited]")
  await expect(limited).toHaveCount(1)
  await expect(limited).toHaveAttribute("inert", "")
  return limited
}

test.describe("Toast limit", () => {
  test("a persistent error is not hidden by later successes", async ({ page }) => {
    await open(page, "toast")
    await page.getByTestId("toast-destructive").click()
    for (let i = 0; i < 3; i++) await page.getByTestId("toast-success").click()
    await page.waitForTimeout(300)
    await expect(visibleToasts(page)).toHaveCount(3)
    await expect(visibleToasts(page).and(page.locator("[data-variant=destructive]"))).toHaveCount(1)
    await expect(page.locator("[data-slot=toast][data-limited]")).toHaveCount(0)
  })

  test("an action toast stays usable when successes follow", async ({ page }) => {
    await open(page, "toast")
    await page.getByTestId("toast-action").click()
    for (let i = 0; i < 4; i++) await page.getByTestId("toast-success").click()
    await page.waitForTimeout(300)
    const action = visibleToasts(page).filter({ hasText: "請求書をアーカイブしました" })
    await expect(action).toHaveCount(1)
    await clickAccepted(action.getByRole("button", { name: "元に戻す" }))
    // 操作をすると、その通知は閉じる
    await expect(page.locator("[data-slot=toast]", { hasText: "請求書をアーカイブしました" })).toHaveCount(0)
    await expect(page.locator("[data-slot=toast]", { hasText: "アーカイブを取り消しました" })).toBeVisible()
  })

  test("successes are not shown over three persistent toasts", async ({ page }) => {
    await open(page, "toast")
    for (let i = 0; i < 3; i++) await page.getByTestId("toast-destructive").click()
    await page.getByTestId("toast-success").click()
    await page.waitForTimeout(300)
    await expect(visibleToasts(page)).toHaveCount(3)
    await expect(page.locator("[data-slot=toast][data-variant=success]")).toHaveCount(0)
  })

  test("a fourth persistent toast hides the oldest until another closes", async ({ page }) => {
    await open(page, "toast")
    const limited = await fourthPersistentToast(page)
    // 表示中の通知を 1 つ閉じると、隠れていた通知が再び表示される
    await clickAccepted(visibleToasts(page).first().locator("[data-slot=toast-close]"))
    await expect(limited).toHaveCount(0)
    await expect(visibleToasts(page)).toHaveCount(3)
  })

  // 回帰の検品（independent review の指摘 2）。412×839 では、3 件の失敗の通知が動き終わった後、最も上の通知が「操作つき」の
  // ボタンの中央を覆う。通知が上へ動く途中に押すと、押す時刻によって押下が通知に届き、4 件目の通知は表示されない（ローカルの調査で、
  // 3 件目の通知の表示から 92ms 以降の押下）。この test からスクロールの手順（scrollAboveToasts）を除くと、覆われた中央を
  // page.mouse で押すことになり、押下が通知に届いて（pressedOnTarget が [false, false]）失敗する。修正の前の test は
  // getByTestId("toast-action").click() で押していた。Playwright の locator の操作は、止まった通知の重なりを見つけると
  // スクロールしてやり直すため、動き終わった後の重なりでは失敗しない。
  test("at 412×839 the settled stack covers the action trigger; it is scrolled above the stack before the press", async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 839 })
    await open(page, "toast")
    const action = page.getByTestId("toast-action")
    for (let i = 0; i < 3; i++) await page.getByTestId("toast-destructive").click()
    // 前提：通知の並びが動き終わった後、最も上の通知がボタンの中央を覆う
    await toastsSettled(page)
    expect(await toastsOver(action)).toBeGreaterThan(0)
    expect(
      await action.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("[data-slot=toast]")
      })
    ).toBe(true)
    await pressAboveToasts(page, action)
    await expect(page.locator("[data-slot=toast][data-limited]")).toHaveCount(1)
    await expect(page.locator("[data-slot=toast]", { hasText: "請求書をアーカイブしました" })).toBeVisible()
  })
})

// 通知の並びの高さ（--toast-stack-height）と、フォーカスのためのスクロールの余白（toast.tsx、theme.css）
test.describe("Toast scroll padding", { tag: "@webkit" }, () => {
  // promise が ms 以内に解決しなければ null を返す（ページが応答しない場合）
  const within = <T,>(p: Promise<T>, ms: number) =>
    Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))])

  // 回帰の検品（PR #103 の independent review の指摘 1）。toast.tsx の 2 つ目の module instance（別に bundle したアプリ、
  // monorepo の別の package のコピー）が、自分の ToastProvider と Toaster を表示する（通知なし）。Vite は "?dup=1" を付けた
  // URL を別の module として読み込む。アプリの Toaster が通知を表示しても、ページは応答し、値は 1 つに決まる。
  // 修正の前は、module instance ごとに値を持ち、2 つの Toaster が <html> の style を互いに書き換え続けて、ページが応答しなく
  // なった（WebKit では page.evaluate が 5000ms 以内に戻らず、Chromium では通知を出す click が戻らなかった）。
  test("two module instances of toast.tsx publish one stack height and the page keeps responding", async ({ page }) => {
    // 読み込んだ module の URL を performance から探すため、resource timing の記録の上限（既定 250 件）を広げる
    await page.addInitScript(() => performance.setResourceTimingBufferSize(10_000))
    await page.setViewportSize({ width: 393, height: 659 })
    await open(page, "toast")
    const mounted = await page.evaluate(async () => {
      const names = performance.getEntriesByType("resource").map((e) => e.name)
      const toastUrl = names.find((n) => /\/components\/ui\/toast\.tsx(\?|$)/.test(n))
      const reactUrl = names.find((n) => /\/deps\/react\.js(\?|$)/.test(n))
      const clientUrl = names.find((n) => /\/deps\/react-dom_client\.js(\?|$)/.test(n))
      if (!toastUrl || !reactUrl || !clientUrl) return { error: JSON.stringify({ toastUrl, reactUrl, clientUrl }) }
      const u = new URL(toastUrl)
      const app = await import(/* @vite-ignore */ toastUrl)
      const dup = await import(/* @vite-ignore */ `${u.origin}${u.pathname}?dup=1`)
      const React = (await import(/* @vite-ignore */ reactUrl)).default
      const client = (await import(/* @vite-ignore */ clientUrl)).default
      const host = document.createElement("div")
      document.body.append(host)
      client.createRoot(host).render(React.createElement(dup.ToastProvider, null, React.createElement(dup.Toaster, { "aria-label": "別の module の通知" })))
      return { separate: app.Toaster !== dup.Toaster }
    })
    // 前提：別の module instance の Toaster が表示されている
    expect(mounted).toEqual({ separate: true })
    await expect(page.locator("[data-slot=toaster]")).toHaveCount(2)
    await expect(page.getByLabel("別の module の通知")).toHaveCount(1)
    // アプリの Toaster（1 つ目の module instance）が通知を 1 件表示する
    const shown = await within(page.getByTestId("toast-destructive").dispatchEvent("click").then(() => true), 5000)
    const answered = shown && (await within(page.evaluate(() => true), 5000))
    if (!answered) await page.context().close().catch(() => undefined)
    expect(answered, "通知の表示の後に、ページが 5000ms 以内に応答する").toBe(true)
    await expect(page.locator("[data-slot=toast]")).toHaveCount(1)
    await toastsSettled(page)
    const stack = await page.evaluate(() => ({
      value: parseFloat(document.documentElement.style.getPropertyValue("--toast-stack-height")),
      expected: document.documentElement.clientHeight - document.querySelector("[data-slot=toast]")!.getBoundingClientRect().top + 8,
    }))
    expect(Math.abs(stack.value - stack.expected)).toBeLessThan(1.5)
    // 通知を閉じると、--toast-stack-height を外す
    await closeToasts(page)
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--toast-stack-height")), { timeout: 5000 }).toBe("")
  })

  // 回帰の検品（PR #103 の independent review の指摘 2）。40rem 以上の画面では、通知の並びは右下の列だけを覆う。余白は全幅に
  // 効くため、Toaster は --toast-stack-height を設定しない。通知に覆われていない左の列の入力欄（画面の下端から 130px 上）を
  // 押して文字を入力しても、文書はスクロールしない。修正の前は、文字の入力で文書が 183px スクロールした（1280×900、640×360、
  // 通知 3 件。Chromium、WebKit）。
  for (const [width, height] of [
    [1280, 900],
    [640, 360],
  ] as const) {
    test(`wide screens: no toast scroll padding at ${width}×${height}; typing in an input the toasts do not cover does not scroll`, async ({ page, isMobile }) => {
      test.skip(isMobile, "画面の幅を変えて確かめる")
      await page.setViewportSize({ width, height })
      await open(page, "toast")
      // 検品用の入力欄を main の先頭（左の列）に加え、画面の下端から 130px 上に置く
      await page.evaluate((h) => {
        const box = document.createElement("div")
        box.innerHTML =
          '<div style="height:1500px"></div><input data-test-input aria-label="検品用の入力欄" style="display:block;width:200px;height:32px;border:1px solid"><div style="height:1500px"></div>'
        document.querySelector("main")!.prepend(box)
        const r = document.querySelector("[data-test-input]")!.getBoundingClientRect()
        window.scrollBy({ top: r.top - (h - 130), behavior: "instant" })
      }, height)
      for (let i = 0; i < 3; i++) await page.getByTestId("toast-destructive").dispatchEvent("click")
      await expect(page.locator("[data-slot=toast]")).toHaveCount(3)
      await toastsSettled(page)
      const input = page.locator("[data-test-input]")
      // 前提：通知は入力欄に重ならない。入力欄は画面の下端から 130px 上にある
      expect(await toastsOver(input)).toBe(0)
      const b = await box(input)
      expect(Math.abs(height - 130 - b.y)).toBeLessThan(1)
      // 押して文字を入力する間の文書のスクロールを数える
      const start = await page.evaluate(() => {
        const w = window as unknown as { __scrolls: number }
        w.__scrolls = 0
        window.addEventListener("scroll", () => w.__scrolls++)
        return document.scrollingElement!.scrollTop
      })
      await page.mouse.click(b.x + 20, b.y + b.height / 2)
      await expect(input).toBeFocused()
      await page.keyboard.type("abc")
      await expect(input).toHaveValue("abc")
      await page.waitForTimeout(300)
      expect(
        await page.evaluate(() => ({ scrollTop: document.scrollingElement!.scrollTop, scrolls: (window as unknown as { __scrolls: number }).__scrolls }))
      ).toEqual({ scrollTop: start, scrolls: 0 })
      // 余白は 0（Toaster は 40rem 以上の画面で --toast-stack-height を設定しない）
      expect(
        await page.evaluate(() => ({
          stack: document.documentElement.style.getPropertyValue("--toast-stack-height"),
          attribute: document.querySelectorAll("[data-stack-height]").length,
          padding: getComputedStyle(document.documentElement).scrollPaddingBottom,
        }))
      ).toEqual({ stack: "", attribute: 0, padding: "0px" })
    })
  }
})

test.describe("Toast keyboard", () => {
  test("F6 enters the region; Tab reaches the action; Esc closes and returns focus", async ({ page }) => {
    await open(page, "toast")
    const trigger = page.getByTestId("toast-action")
    await trigger.focus()
    await page.keyboard.press("Enter")
    await expect(page.locator("[data-slot=toast]")).toBeVisible()
    await expect(trigger).toBeFocused()
    await page.keyboard.press("F6")
    await expect(page.getByRole("region", { name: "通知" })).toBeFocused()
    // Base UI 1.9 では、もう一度 F6 を押しても元の位置には戻らない（資料に記載）
    await page.keyboard.press("F6")
    await expect(page.getByRole("region", { name: "通知" })).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(page.locator("[data-slot=toast]")).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(page.getByRole("button", { name: "元に戻す" })).toBeFocused()
    await page.keyboard.press("Shift+Tab")
    await page.keyboard.press("Escape")
    await expect(page.locator("[data-slot=toast]", { hasText: "請求書をアーカイブしました" })).toHaveCount(0)
    await expect(trigger).toBeFocused()
  })

  test("high priority toast announces title and description", async ({ page }) => {
    await open(page, "toast")
    await page.getByTestId("toast-destructive").click()
    const live = page.locator("[aria-live]").filter({ hasText: "請求書を送信できませんでした" })
    await expect(live).toHaveCount(1)
    await expect(live).toContainText("メールサーバーに接続できません")
  })
})

test.describe("Progress values", { tag: "@webkit" }, () => {
  test("min/max, out of range, NaN, circle 0%", async ({ page }) => {
    await open(page, "progress")
    const range = page.getByTestId("progress-range")
    await expect(range).toHaveAttribute("aria-valuenow", "10")
    await expect(range).toHaveAttribute("aria-valuemax", "40")
    const track = await box(range.locator("[data-slot=progress-track]"))
    expect(Math.round(((await box(range.locator("[data-slot=progress-indicator]"))).width / track.width) * 100)).toBe(25)
    await expect(range.locator("[data-slot=progress-value]")).toHaveText("25%")
    await expect(page.getByTestId("progress-under")).toHaveAttribute("aria-valuenow", "0")
    const nan = page.getByTestId("progress-nan")
    expect(await nan.getAttribute("aria-valuenow")).toBeNull()
    await expect(nan).toHaveAttribute("data-indeterminate", "")
    const zero = page.getByTestId("circle-zero").locator("[data-slot=progress-circle-indicator]")
    await expect(zero).toHaveAttribute("stroke-linecap", "butt")
    await expect(zero).toHaveAttribute("opacity", "0")
    await expect(page.getByTestId("circle-range").locator("[data-slot=progress-circle-value]")).toHaveText("75%")
  })

  test("indeterminate animation follows reduced motion changes; failure does not animate", async ({ page }) => {
    await open(page, "progress")
    const animations = (id: string) =>
      page.getByTestId(id).locator("[data-slot=progress-indicator]").evaluate((el) => el.getAnimations().length)
    expect(await animations("progress-indeterminate")).toBe(1)
    expect(await animations("progress-error-indeterminate")).toBe(0)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await expect.poll(() => animations("progress-indeterminate")).toBe(0)
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await expect.poll(() => animations("progress-indeterminate")).toBe(1)
    const circle = () => page.getByTestId("circle-indeterminate").locator("svg").evaluate((el) => el.getAnimations().length)
    expect(await circle()).toBe(1)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await expect.poll(circle).toBe(0)
  })

  test("reduced motion from the start", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await open(page, "progress")
    expect(
      await page.getByTestId("progress-indeterminate").locator("[data-slot=progress-indicator]").evaluate((el) => el.getAnimations().length)
    ).toBe(0)
  })
})

test.describe("billing layout", () => {
  test("the toolbar does not move when loading finishes and the alert appears", async ({ page }) => {
    await open(page, "billing")
    const toolbar = page.getByTestId("billing-toolbar")
    const before = await box(toolbar)
    await expect(page.getByTestId("billing-list")).toHaveAttribute("aria-busy", "false", { timeout: 3000 })
    await expect(page.getByTestId("billing-alert")).toBeVisible()
    const after = await box(toolbar)
    expect(after.y).toBe(before.y)
    // Alert は一覧の中で、操作の欄より下にある
    expect((await box(page.getByTestId("billing-alert"))).y).toBeGreaterThan(after.y + after.height)
  })
})
