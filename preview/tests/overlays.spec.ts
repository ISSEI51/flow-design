import { join } from "node:path"

import { expect, test, type Locator, type Page } from "@playwright/test"

import { acceptsPointer, atEdge, buttonContrast, clickAccepted, colorContrast, css, menuOverflow, menuTextCut, openedOverlay, pressedInside, pressScrollTops, recordPress, sameColor, settledBox, settledScrollTop, startTabbingAtContent, token, touchDrag, touchmoveCancelled, touchSequence, wheelCancelled } from "./helpers"
import { collectPageErrors } from "./page-errors"

// Overlay（Dialog、Alert Dialog、Popover、Dropdown Menu、Sheet、Drawer）の検品。
collectPageErrors(test)
const pages = ["dialog", "alert-dialog", "popover", "dropdown-menu", "sheet", "drawer"]
// 各ページの h1 の名前（catalog の名前）
const headings: Record<string, string> = { dialog: "Dialog", "alert-dialog": "Alert Dialog", popover: "Popover", "dropdown-menu": "Dropdown Menu", sheet: "Sheet", drawer: "Drawer" }

async function open(page: Page, id: string) {
  await page.goto(`/#/${id}`)
  await page.getByRole("heading", { level: 1 }).waitFor()
}

const box = async (l: Locator) => (await l.boundingBox())!
const viewport = (page: Page) => page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))
const isFocused = (l: Locator) => l.evaluate((el) => el === document.activeElement)
const containsFocus = (l: Locator) => l.evaluate((el) => el.contains(document.activeElement))

async function tabTo(page: Page, target: Locator) {
  // Tab の移動は、プレビューの内容（main）の先頭から始める（上部の一覧の長さに左右されない）
  await startTabbingAtContent(page)
  for (let i = 0; i < 150; i++) {
    await page.keyboard.press("Tab")
    if (await isFocused(target)) return
  }
  throw new Error("target was not reached with Tab")
}

// キーボードで開く。Tab でトリガーへ移動し、Enter を押す。
async function openWithKeyboard(page: Page, trigger: Locator) {
  await tabTo(page, trigger)
  await page.keyboard.press("Enter")
}

async function expectFocusRing(page: Page, target: Locator) {
  expect(await css(target, "outline-style")).toBe("solid")
  expect(await css(target, "outline-width")).toBe("2px")
  expect(sameColor(await css(target, "outline-color"), await token(page, "--ring"))).toBe(true)
}

// 画面の点にある要素が、指定した要素の中にあるか。背景の操作が止まっているかの確認に使う。
async function hitInside(page: Page, x: number, y: number, target: Locator) {
  const handle = await target.elementHandle()
  return page.evaluate(([x, y, el]) => !!el && (el as Element).contains(document.elementFromPoint(x as number, y as number)), [x, y, handle] as const)
}

// 背景の要素を、画面の高さの中央までスクロールし、確かめる点（左端から 4px、高さの中央）を返す。
// 画面の外の点では elementFromPoint が null を返し、hitInside の結果が背景の操作の可否を表さない。プレビューの上部のページの一覧が
// 増えると、背景の行が画面の外に出るため、位置を固定の前提にしない。scroll: false は、スクロールを止めている間（モーダル）に使う。
async function pointInView(page: Page, target: Locator, { scroll = true } = {}) {
  if (scroll) await target.evaluate((el) => el.scrollIntoView({ block: "center" }))
  const b = await box(target)
  const vh = page.viewportSize()!.height
  expect(b.y >= 0 && b.y + b.height <= vh, "確かめる背景の要素が画面の中にある").toBe(true)
  return { x: b.x + 4, y: b.y + b.height / 2 }
}

// 開く動きが終わるまで待つ。寸法は動きの途中（拡大やスライドの途中）で測らない。
async function settle(l: Locator) {
  await expect(l).toBeVisible()
  await expect(l).not.toHaveAttribute("data-starting-style")
  await l.evaluate(async (el) => {
    for (let i = 0; i < 2; i++) {
      await new Promise((r) => requestAnimationFrame(r))
      await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined)))
    }
  })
}

// 開いた直後の状態（data-starting-style）を一時的に付け、動きの指定を読む。
// transition を止めて、動きの途中ではなく指定された値を読む。
async function startingStyle(l: Locator, prop: string) {
  return l.evaluate((el, p) => {
    const e = el as HTMLElement
    e.style.transition = "none"
    e.setAttribute("data-starting-style", "")
    const v = getComputedStyle(e).getPropertyValue(p)
    e.removeAttribute("data-starting-style")
    // 元の値を確定させてから transition を戻す。戻した後に動きが始まらないようにする。
    void getComputedStyle(e).getPropertyValue(p)
    e.style.transition = ""
    return v
  }, prop)
}

// 計算後の色を、ブラウザの canvas で RGBA に変換する。oklab() などの表記の違いを吸収する。
async function rgba(page: Page, color: string) {
  return page.evaluate((c) => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = c
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = Array.from(ctx.getImageData(0, 0, 1, 1).data)
    return [r, g, b, Math.round((a / 255) * 100) / 100]
  }, color)
}

// フォーカスが通った要素を記録する。Base UI のフォーカスガード（data-base-ui-focus-guard）は、
// Tab で一時的にフォーカスを受け、次のフレームでフォーカスを Overlay の中へ戻す。
async function recordFocus(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __fdFocus: Element[] }
    w.__fdFocus = []
    document.addEventListener("focusin", (e) => w.__fdFocus.push(e.target as Element), true)
  })
}

// フォーカスが通った要素のうち、container の外で、フォーカスガードでもない要素の説明。空なら漏れていない。
const focusLeaks = (container: Locator) =>
  container.evaluate((root) => {
    const w = window as unknown as { __fdFocus: Element[] }
    const leaks = w.__fdFocus.filter((el) => !root.contains(el) && !el.hasAttribute("data-base-ui-focus-guard"))
    w.__fdFocus = []
    return leaks.map((el) => `${el.tagName}${el.id ? "#" + el.id : ""} ${(el.textContent ?? "").trim().slice(0, 20)}`)
  })

// キーを押し、フォーカスが container の中のフォーカスガード以外の要素に着いたことを条件に次へ進む（固定時間で待たない）。
// その間にフォーカスが container の外の要素に移っていないことも確かめる。
async function tabInside(page: Page, container: Locator, times: number, key = "Tab") {
  await recordFocus(page)
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key)
    await expect
      .poll(() =>
        container.evaluate(
          (root) => root.contains(document.activeElement) && !document.activeElement!.hasAttribute("data-base-ui-focus-guard")
        )
      , { message: `${key} ${i + 1}` })
      .toBe(true)
    expect(await focusLeaks(container), `${key} ${i + 1}`).toEqual([])
  }
}

// 画面の左上の、Overlay の外側を押す。
const clickOutside = (page: Page) => page.mouse.click(4, 4)

async function expectOverlay(page: Page, slot: string) {
  const overlay = page.locator(`[data-slot=${slot}]`)
  await expect(overlay).toBeVisible()
  expect(await rgba(page, await css(overlay, "background-color"))).toEqual([0, 0, 0, 0.4])
  expect(await css(overlay, "backdrop-filter")).toBe("none")
}

test.describe("all overlay pages", { tag: "@webkit" }, () => {
  for (const id of pages) {
    test(`${id}: names, no horizontal scroll`, async ({ page }) => {
      await open(page, id)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      const buttons = page.locator("main").getByRole("button")
      const n = await buttons.count()
      expect(n).toBeGreaterThan(0)
      for (let i = 0; i < n; i++) await expect(buttons.nth(i)).toHaveAccessibleName(/\S/)
    })
  }
})

test.describe("Dialog", { tag: "@webkit" }, () => {
  test("tokens", async ({ page }) => {
    await open(page, "dialog")
    await page.getByTestId("dialog-trigger-default").click()
    const popup = page.getByTestId("dialog-default")
    await settle(popup)
    await expect(popup).toHaveAttribute("role", "dialog")
    await expect(popup).toHaveAccessibleName("担当者を変更")
    await expect(popup).toHaveAccessibleDescription("Default の Dialog。最大幅は 480px。")
    await expectOverlay(page, "dialog-overlay")
    expect(await css(popup, "border-top-left-radius")).toBe("20px")
    expect(await css(popup, "padding-left")).toBe("24px")
    expect(await css(popup, "padding-top")).toBe("24px")
    expect(await css(popup, "box-shadow")).toContain("0px 12px 32px")
    expect(await css(popup, "transition-duration")).toBe("0.24s")
    expect(sameColor(await css(popup, "background-color"), await token(page, "--popover"))).toBe(true)
    const title = popup.locator("[data-slot=dialog-title]")
    expect(await css(title, "font-size")).toBe("20px")
    expect(await css(title, "font-weight")).toBe("600")
    expect(await css(popup.locator("[data-slot=dialog-description]"), "font-size")).toBe("14px")
    // 閉じるボタン：右上、Lucide の X
    const close = popup.getByRole("button", { name: "閉じる" })
    const pb = await box(popup)
    const cb = await box(close)
    expect(pb.x + pb.width - (cb.x + cb.width)).toBeLessThanOrEqual(24)
    expect(cb.y - pb.y).toBeLessThanOrEqual(24)
    await expect(close.locator("svg.lucide-x")).toBeVisible()
    // 操作ボタン：右寄せ、キャンセルが左、間隔 8px
    const footer = popup.locator("[data-slot=dialog-footer]")
    expect(await css(footer, "column-gap")).toBe("8px")
    const [cancel, primary] = [footer.getByRole("button", { name: "キャンセル" }), footer.getByRole("button", { name: "保存する" })]
    const [a, b] = [await box(cancel), await box(primary)]
    expect(a.x).toBeLessThan(b.x)
    expect(Math.round(b.x - (a.x + a.width))).toBe(8)
    expect(Math.round(pb.x + pb.width - 24 - (b.x + b.width))).toBe(0)
  })

  test("4 sizes and narrow screens", async ({ page }) => {
    await open(page, "dialog")
    const { w } = await viewport(page)
    for (const [size, max] of [["sm", 360], ["default", 480], ["lg", 640], ["xl", 800]] as const) {
      await page.getByTestId(`dialog-trigger-${size}`).click()
      const popup = page.getByTestId(`dialog-${size}`)
      await settle(popup)
      const pb = await box(popup)
      // 画面の端に 16px（640px 以上の幅では 24px）を残して縮む
      const gutter = w < 640 ? 16 : 24
      expect(Math.round(pb.width)).toBe(Math.min(max, w - gutter * 2))
      expect(pb.x).toBeGreaterThanOrEqual(gutter - 1)
      await page.keyboard.press("Escape")
      await expect(popup).toBeHidden()
    }
  })

  test("keyboard: initial focus, focus trap, Escape, focus returns", async ({ page }) => {
    await open(page, "dialog")
    const trigger = page.getByTestId("dialog-trigger-default")
    await openWithKeyboard(page, trigger)
    const popup = page.getByTestId("dialog-default")
    await settle(popup)
    // 最初の操作できる要素（入力欄）にフォーカスが移る
    await expect(popup.getByRole("textbox")).toBeFocused()
    // Tab で移動しても Dialog の外に出ない
    await tabInside(page, popup, 8)
    await tabInside(page, popup, 3, "Shift+Tab")
    // 閉じるボタンのフォーカス表示
    const close = popup.getByRole("button", { name: "閉じる" })
    await close.focus()
    await expectFocusRing(page, close)
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test("modal: background is blocked and does not scroll; outside click closes", async ({ page, isMobile }) => {
    await open(page, "dialog")
    const behind = page.getByTestId("dialog-trigger-xl")
    const bb = await box(behind)
    await page.getByTestId("dialog-trigger-sm").click()
    const popup = page.getByTestId("dialog-sm")
    await settle(popup)
    // 背景のボタンの位置にあるのは、背景のボタンではない
    expect(await hitInside(page, bb.x + 4, bb.y + 4, behind)).toBe(false)
    if (!isMobile) {
      const before = await page.evaluate(() => window.scrollY)
      await page.mouse.move(8, 400)
      await page.mouse.wheel(0, 600)
      await page.waitForTimeout(200)
      expect(await page.evaluate(() => window.scrollY)).toBe(before)
    }
    await clickOutside(page)
    await expect(popup).toBeHidden()
  })

  test("touch opening focuses the dialog itself, not the text field", async ({ page, isMobile }) => {
    test.skip(!isMobile, "touch only")
    await open(page, "dialog")
    await page.getByTestId("dialog-trigger-default").tap()
    const popup = page.getByTestId("dialog-default")
    await settle(popup)
    await expect.poll(() => isFocused(popup)).toBe(true)
    await expect(popup.getByRole("textbox")).not.toBeFocused()
  })

  test("unsaved changes: outside click ignored, Escape / close / cancel ask before discarding", async ({ page }) => {
    await open(page, "dialog")
    const trigger = page.getByTestId("dialog-dirty-trigger")
    await trigger.click()
    const popup = page.getByTestId("dialog-dirty")
    const alert = page.getByTestId("dialog-discard")
    await settle(popup)
    // 変更がなければ外側のクリックで閉じる
    await clickOutside(page)
    await expect(popup).toBeHidden()

    await trigger.click()
    await page.getByTestId("dialog-dirty-name").fill("山田商事株式会社")
    await clickOutside(page)
    await page.waitForTimeout(300)
    await settle(popup)
    await expect(alert).toBeHidden()

    // Escape：破棄の確認。安全な選択肢に初期フォーカス。Escape は確認だけを閉じる
    await page.getByTestId("dialog-dirty-name").focus()
    await page.keyboard.press("Escape")
    await settle(alert)
    await expect(alert).toHaveAttribute("role", "alertdialog")
    await expect(alert.getByRole("button", { name: "編集を続ける" })).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(alert).toBeHidden()
    await settle(popup)
    await expect(page.getByTestId("dialog-dirty-name")).toHaveValue("山田商事株式会社")
    await expect(page.getByTestId("dialog-dirty-name")).toBeFocused()

    // 閉じるボタンとキャンセルも、確認を経る
    await popup.getByRole("button", { name: "閉じる" }).click()
    await settle(alert)
    await alert.getByRole("button", { name: "編集を続ける" }).click()
    await expect(alert).toBeHidden()
    await popup.getByRole("button", { name: "キャンセル" }).click()
    await settle(alert)
    // 背後の Dialog は少し暗くなる
    await expect
      .poll(async () => rgba(page, await popup.evaluate((el) => getComputedStyle(el, "::after").backgroundColor)))
      .toEqual([0, 0, 0, 0.1])
    await alert.getByRole("button", { name: "変更を破棄" }).click()
    await expect(alert).toBeHidden()
    await expect(popup).toBeHidden()
    await expect(trigger).toBeFocused()
    await expect(page.getByTestId("dialog-dirty-status")).toHaveText("現在の会社名：山田商事")

    // 保存すると閉じ、結果を文字で知らせる
    await trigger.click()
    await page.getByTestId("dialog-dirty-name").fill("山田商事株式会社")
    await popup.getByRole("button", { name: "保存する" }).click()
    await expect(popup).toBeHidden()
    await expect(page.getByTestId("dialog-dirty-status")).toHaveText("会社情報を保存しました")
  })

  test("nested: Select in Dialog, Escape closes only the frontmost and focus returns", async ({ page }) => {
    await open(page, "dialog")
    const trigger = page.getByTestId("dialog-select-trigger")
    await openWithKeyboard(page, trigger)
    const popup = page.getByTestId("dialog-select")
    const select = page.getByTestId("dialog-select-field")
    await settle(popup)
    await select.focus()
    await page.keyboard.press("Enter")
    const listbox = page.getByRole("listbox")
    await expect(listbox).toBeVisible()
    // 重なり順：選択肢は Dialog より前面にある
    const ob = await box(page.getByRole("option").first())
    expect(await hitInside(page, ob.x + ob.width / 2, ob.y + ob.height / 2, listbox)).toBe(true)
    await page.keyboard.press("Escape")
    await expect(listbox).toBeHidden()
    await settle(popup)
    await expect(select).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test("long content scrolls inside, header and footer stay on screen", async ({ page }) => {
    await open(page, "dialog")
    await page.getByTestId("dialog-long-trigger").click()
    const popup = page.getByTestId("dialog-long")
    const body = page.getByTestId("dialog-long-body")
    await settle(popup)
    const { h } = await viewport(page)
    const pb = await box(popup)
    expect(pb.y).toBeGreaterThanOrEqual(15)
    expect(pb.y + pb.height).toBeLessThanOrEqual(h - 15)
    expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    const footer = popup.locator("[data-slot=dialog-footer]")
    const before = await box(footer)
    await body.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    expect((await box(footer)).y).toBe(before.y)
    await expect(footer.getByRole("button", { name: "変更に同意する" })).toBeInViewport()
    // 長いタイトルは閉じるボタンと重ならない
    const tb = await box(popup.locator("[data-slot=dialog-title]"))
    const cb = await box(popup.getByRole("button", { name: "閉じる" }))
    expect(tb.x + tb.width).toBeLessThanOrEqual(cb.x)
    await page.keyboard.press("Escape")
    // 英語
    await page.getByTestId("dialog-english-trigger").click()
    const en = page.getByTestId("dialog-english")
    await expect(en.getByRole("button", { name: "Close" })).toBeVisible()
    expect(await en.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  })

  test("reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await open(page, "dialog")
    await page.getByTestId("dialog-trigger-default").click()
    const popup = page.getByTestId("dialog-default")
    await settle(popup)
    expect(await css(popup, "transition-duration")).toBe("0s")
    expect(await startingStyle(popup, "scale")).toBe("none")
    await page.emulateMedia({ reducedMotion: "no-preference" })
    expect(await startingStyle(popup, "scale")).toBe("0.95")
  })
})

test.describe("Alert Dialog", { tag: "@webkit" }, () => {
  test("tokens, role, names, safe initial focus", async ({ page, isMobile }) => {
    await open(page, "alert-dialog")
    const trigger = page.getByTestId("alert-delete-trigger")
    await openWithKeyboard(page, trigger)
    const popup = page.getByTestId("alert-delete")
    await settle(popup)
    await expect(popup).toHaveAttribute("role", "alertdialog")
    await expect(popup).toHaveAccessibleName("山田商事を削除しますか？")
    await expect(popup).toHaveAccessibleDescription(/この操作は取り消せません/)
    await expectOverlay(page, "alert-dialog-overlay")
    expect(await css(popup, "border-top-left-radius")).toBe("20px")
    expect(await css(popup, "padding-left")).toBe("24px")
    const { w } = await viewport(page)
    expect(Math.round((await box(popup)).width)).toBe(Math.min(480, w - (isMobile ? 32 : 48)))
    // 大きなアイコンを持たない
    expect(await popup.locator("svg").count()).toBe(0)
    const cancel = popup.getByRole("button", { name: "キャンセル" })
    const action = popup.getByRole("button", { name: "削除する" })
    await expect(cancel).toBeFocused()
    await expectFocusRing(page, cancel)
    expect(sameColor(await css(cancel, "background-color"), await token(page, "--secondary"))).toBe(true)
    expect(sameColor(await css(action, "background-color"), await token(page, "--destructive"))).toBe(true)
    expect(await buttonContrast(action)).toBeGreaterThanOrEqual(4.5)
    expect((await box(cancel)).x).toBeLessThan((await box(action)).x)
  })

  test("outside click does not close; Escape cancels and focus returns", async ({ page }) => {
    await open(page, "alert-dialog")
    const trigger = page.getByTestId("alert-delete-trigger")
    await trigger.click()
    const popup = page.getByTestId("alert-delete")
    await settle(popup)
    await clickOutside(page)
    await page.waitForTimeout(300)
    await settle(popup)
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
    await expect(trigger).toBeFocused()
    await expect(page.getByTestId("alert-delete-status")).toHaveText("")
  })

  test("pending: no double execution, cannot be cancelled midway", async ({ page }) => {
    await open(page, "alert-dialog")
    await page.getByTestId("alert-delete-trigger").click()
    const popup = page.getByTestId("alert-delete")
    await settle(popup)
    // この例の処理完了（800ms のタイマー）だけを保留する。入力の到達が遅れても、
    // pending の検品が終わる前に完了させない。描画や入力の時計は止めない。
    const completion = await page.evaluateHandle(() => {
      const original = window.setTimeout
      const callbacks: (() => void)[] = []
      window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
        if (delay === 800 && typeof handler === "function") {
          callbacks.push(() => handler(...args))
          return 0
        }
        return original(handler, delay, ...args)
      }) as typeof window.setTimeout
      return {
        count: () => callbacks.length,
        restore: () => { window.setTimeout = original },
        release: () => { window.setTimeout = original; callbacks.forEach((done) => done()) },
      }
    })
    try {
      const action = page.getByTestId("alert-delete-action")
      const cancel = popup.getByRole("button", { name: "キャンセル" })
      await action.click()
      await expect(action).toHaveAttribute("aria-busy", "true")
      await expect(page.getByTestId("alert-delete-status")).toHaveText("山田商事を削除しています")
      await action.click({ force: true })
      await expect(cancel).toBeDisabled()
      await cancel.click({ force: true })
      await page.keyboard.press("Escape")
      await clickOutside(page)
      await expect(popup).toBeVisible()
      await expect(action).toHaveAttribute("aria-busy", "true")
      await expect(page.getByTestId("alert-delete-status")).toHaveText("山田商事を削除しています")
      // 実行ハンドラーの完了待ちは1件だけ。二重に実行してから表示だけ戻す実装も失敗にする。
      expect(await completion.evaluate((gate) => gate.count())).toBe(1)
      await completion.evaluate((gate) => gate.release())
      await expect(popup).toBeHidden()
      await expect(page.getByTestId("alert-delete-status")).toHaveText("山田商事を削除しました")
    } finally {
      await completion.evaluate((gate) => gate.restore())
      await completion.dispose()
    }
  })

  test("additional confirmation for bulk deletion", async ({ page }) => {
    await open(page, "alert-dialog")
    await page.getByTestId("alert-bulk-trigger").click()
    const action = page.getByTestId("alert-bulk-action")
    await expect(action).toBeDisabled()
    await page.getByTestId("alert-bulk-input").fill("山田商事")
    await expect(action).toBeEnabled()
    await action.click()
    await expect(page.getByTestId("alert-bulk")).toBeHidden()
  })

  test("long English text wraps", async ({ page }) => {
    await open(page, "alert-dialog")
    await page.getByTestId("alert-english-trigger").click()
    const popup = page.getByTestId("alert-english")
    await settle(popup)
    expect(await popup.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await expect(popup.getByRole("button", { name: "Cancel" })).toBeFocused()
  })
})

test.describe("Popover", { tag: "@webkit" }, () => {
  test("tokens and position", async ({ page }) => {
    await open(page, "popover")
    const trigger = page.getByTestId("popover-filter-trigger")
    await trigger.click()
    const popup = page.getByTestId("popover-filter")
    await settle(popup)
    expect(await css(popup, "border-top-left-radius")).toBe("12px")
    expect(await css(popup, "padding-left")).toBe("16px")
    expect(await css(popup, "border-top-width")).toBe("1px")
    expect(sameColor(await css(popup, "border-top-color"), await token(page, "--border"))).toBe(true)
    expect(sameColor(await css(popup, "background-color"), await token(page, "--popover"))).toBe(true)
    expect(await css(popup, "box-shadow")).toContain("0px 4px 16px")
    expect(await css(popup, "transition-duration")).toBe("0.18s")
    // 標準は下に開き、トリガーとの間隔は 4px
    await page.keyboard.press("Escape")
    const contactTrigger = page.getByTestId("popover-contact-trigger")
    await contactTrigger.click()
    const contact = page.getByTestId("popover-contact")
    await settle(contact)
    await expect(contact).toHaveAttribute("data-side", "bottom")
    const tb = await box(contactTrigger)
    const pb = await box(contact)
    expect(Math.round(pb.y - (tb.y + tb.height))).toBe(4)
    // 非モーダル：背景を暗くせず、背景の要素を押せる
    expect(await page.locator("[data-slot$=overlay]").count()).toBe(0)
  })

  test("keyboard, nested Select, outside click", async ({ page }) => {
    await open(page, "popover")
    const trigger = page.getByTestId("popover-filter-trigger")
    await openWithKeyboard(page, trigger)
    const popup = page.getByTestId("popover-filter")
    await settle(popup)
    await expect.poll(() => containsFocus(popup)).toBe(true)
    // Popover の中の Select。Escape は Select だけを閉じる
    const select = page.getByTestId("popover-filter-owner")
    await select.focus()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("listbox")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("listbox")).toBeHidden()
    await settle(popup)
    await expect(select).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
    await expect(trigger).toBeFocused()
    // 外側のクリックで閉じる
    await trigger.click()
    await settle(popup)
    await clickOutside(page)
    await expect(popup).toBeHidden()
  })

  test("filter applies the selected conditions", async ({ page }) => {
    await open(page, "popover")
    const trigger = page.getByTestId("popover-filter-trigger")
    await trigger.click()
    await settle(page.getByTestId("popover-filter"))
    await page.getByTestId("popover-filter").getByRole("checkbox", { name: "休止中" }).click()
    await page.getByTestId("popover-filter-apply").click()
    await expect(page.getByTestId("popover-filter")).toBeHidden()
    await expect(trigger).toHaveText("絞り込み（1）")
    await expect(page.getByTestId("popover-filter-result").getByRole("listitem")).toHaveCount(1)
  })

  test("edges: stays inside the screen", async ({ page }) => {
    await open(page, "popover")
    const { w } = await viewport(page)
    for (const id of ["popover-edge-left", "popover-edge-right"]) {
      await page.getByTestId(`${id}-trigger`).click()
      const popup = page.getByTestId(id)
      await settle(popup)
      const pb = await box(popup)
      expect(pb.x).toBeGreaterThanOrEqual(8 - 1)
      expect(pb.x + pb.width).toBeLessThanOrEqual(w - 8 + 1)
      await page.keyboard.press("Escape")
      await expect(popup).toBeHidden()
    }
  })

  test("long content wraps at 360px", async ({ page }) => {
    await open(page, "popover")
    await page.getByTestId("popover-long-trigger").click()
    const popup = page.getByTestId("popover-long")
    await settle(popup)
    expect((await box(popup)).width).toBeLessThanOrEqual(360)
    expect(await popup.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  })

  test("reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await open(page, "popover")
    await page.getByTestId("popover-filter-trigger").click()
    const popup = page.getByTestId("popover-filter")
    await settle(popup)
    expect(await startingStyle(popup, "scale")).toBe("none")
  })

  // 中のホイールは、Popover の中の scroll が端に達しても、文書の scroll に続けない（overscroll-contain と use-overscroll-contain）。
  // 文書が scroll すると、Popover は位置を計算し直し、高さ（上限は --available-height）、中の scroll の位置、向きが変わる。
  // 中に scroll する範囲がある Popover（scrolls）と、内容が収まる Popover（fits）で確かめる。fits は、CSS だけの版（7bdf6fa8）では
  // macOS の WebKit で失敗する（範囲がない要素の overscroll-behavior を扱わない）。スクリプトを加えた後は WebKit でも確かめる
  for (const size of ["fits", "scrolls"]) {
    test(`a wheel inside does not scroll the page (${size})`, async ({ page, browserName, isMobile }) => {
      test.skip(isMobile && browserName === "webkit", "Playwright は mobile WebKit でホイールを送れない")
      // scrolls：画面を低くして、Popover の高さの上限を内容より小さくする
      if (size === "scrolls") await page.setViewportSize({ width: page.viewportSize()!.width, height: 300 })
      await open(page, "popover")
      const trigger = page.getByTestId("popover-filter-trigger")
      // トリガーを画面の上端の近くに置く。Popover はトリガーの下か横に開き、文書はさらに下へ scroll できる
      await trigger.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 16))
      await trigger.click()
      const popup = page.getByTestId("popover-filter")
      await settle(popup)
      const range = await popup.evaluate((el) => el.scrollHeight - el.clientHeight)
      if (size === "fits") expect(range).toBe(0)
      else expect(range).toBeGreaterThan(0)
      const html = page.locator("html")
      const before = await settledScrollTop(html)
      // 文書は、ホイールの 1 回分（120px）より長く下へ scroll できる（続けば、検品が見落とさない）
      expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(before + 120)
      const b = await box(popup)
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      for (let i = 0; i < 8; i++) {
        await page.mouse.wheel(0, 120)
        await page.waitForTimeout(80)
      }
      // 文書は動かず、中の scroll は端まで進む（ホイールが Popover に届いた）
      expect(await settledScrollTop(html)).toBe(before)
      if (size === "scrolls") await expect.poll(() => popup.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(range - 1)
    })
  }

  // タッチのスクロールも、文書に続けない。内容が収まる Popover の上で、指を上へ 200px 動かす（touchDrag：Chromium の CDP の
  // Input.dispatchTouchEvent。Playwright は WebKit にタッチのスクロールを送れない）。
  // 先に、Popover を開く前に同じ位置で同じ操作をして、文書がスクロールすることを確かめる。タッチのスクロールが効かない環境では、
  // 文書が動かないことだけを確かめる検品は素通りする（Input.synthesizeScrollGesture は、CI の Linux で一覧も文書も
  // 動かさなかった：run 50240392553）。
  test("a touch scroll inside does not scroll the page", async ({ page, browserName, isMobile }) => {
    test.skip(!isMobile || browserName !== "chromium", "タッチのスクロールは Chromium の CDP で送る（タッチの画面の project だけ）")
    await open(page, "popover")
    const trigger = page.getByTestId("popover-filter-trigger")
    const place = () => trigger.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 16))
    const html = page.locator("html")
    const x = Math.round(page.viewportSize()!.width / 2)
    // 対照：Popover が開く位置（trigger の下）で、開く前に指を上へ 200px 動かすと、文書がスクロールする
    await place()
    const t = await box(trigger)
    const start = await settledScrollTop(html)
    await touchDrag(page, x, Math.round(t.y + t.height + 120), -200)
    expect((await settledScrollTop(html)) - start).toBeGreaterThanOrEqual(100)
    await place()
    await trigger.click()
    const popup = page.getByTestId("popover-filter")
    await settle(popup)
    expect(await popup.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
    const before = await settledScrollTop(html)
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(before + 200)
    const b = await box(popup)
    await touchDrag(page, Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2), -200)
    expect(await settledScrollTop(html)).toBe(before)
    await expect(popup).toBeVisible()
  })
})

test.describe("Dropdown Menu", { tag: "@webkit" }, () => {
  test("tokens", async ({ page }) => {
    await open(page, "dropdown-menu")
    const trigger = page.getByTestId("menu-actions-trigger")
    await expect(trigger).toHaveAccessibleName("山田商事の操作")
    await trigger.click()
    const menu = page.getByTestId("menu-actions")
    await settle(menu)
    await expect(menu).toHaveAttribute("role", "menu")
    expect(await css(menu, "border-top-left-radius")).toBe("12px")
    expect(await css(menu, "padding-left")).toBe("8px")
    expect(await css(menu, "border-top-width")).toBe("1px")
    expect(sameColor(await css(menu, "background-color"), await token(page, "--popover"))).toBe(true)
    expect(await css(menu, "box-shadow")).toContain("0px 2px 8px")
    expect(await css(menu, "transition-duration")).toBe("0.18s")
    // トリガーとの間隔は 4px。下に空きがなければ上に開く
    const tb = await box(trigger)
    const mb = await box(menu)
    const side = await menu.getAttribute("data-side")
    expect(Math.round(side === "top" ? tb.y - (mb.y + mb.height) : mb.y - (tb.y + tb.height))).toBe(4)
    const item = menu.getByRole("menuitem", { name: "編集" })
    expect((await box(item)).height).toBeGreaterThanOrEqual(40)
    expect(await css(item, "border-top-left-radius")).toBe("8px")
    expect(await css(item, "font-size")).toBe("14px")
    expect(await css(item, "column-gap")).toBe("8px")
    expect((await box(item.locator("svg"))).width).toBe(20)
    // ホバー：accent
    await item.hover({ scroll: "none" })
    await expect(item).toHaveAttribute("data-highlighted", "")
    expect(sameColor(await css(item, "background-color"), await token(page, "--accent"))).toBe(true)
    // 危険な操作：destructive の色。ハイライトしても 4.5:1 以上
    const del = menu.getByRole("menuitem", { name: "削除" })
    expect(sameColor(await css(del, "color"), await token(page, "--destructive"))).toBe(true)
    await del.hover({ scroll: "none" })
    // ホバーが届かないと、ハイライトしていない面で比べてしまう
    await expect(del).toHaveAttribute("data-highlighted", "")
    expect(await colorContrast(page, await css(del, "color"), await css(del, "background-color"))).toBeGreaterThanOrEqual(4.5)
    // 区切り線で分ける
    await expect(menu.getByRole("separator")).toHaveCount(1)
  })

  test("keyboard: arrows, typeahead, Enter, Space, Escape", async ({ page }) => {
    await open(page, "dropdown-menu")
    const trigger = page.getByTestId("menu-actions-trigger")
    await openWithKeyboard(page, trigger)
    const menu = page.getByTestId("menu-actions")
    await settle(menu)
    await expect(menu.getByRole("menuitem", { name: "編集" })).toBeFocused()
    await page.keyboard.press("ArrowDown")
    await expect(menu.getByRole("menuitem", { name: "複製" })).toBeFocused()
    await page.keyboard.press("End")
    await expect(menu.getByRole("menuitem", { name: "削除" })).toBeFocused()
    await page.keyboard.press("ArrowDown")
    await expect(menu.getByRole("menuitem", { name: "編集" })).toBeFocused()
    // 文字の入力で、先頭が一致する項目へ移る
    await page.keyboard.press("c")
    await expect(menu.getByRole("menuitem", { name: "CSV で書き出す" })).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()
    await expect(page.getByTestId("menu-actions-status")).toHaveText("「CSV で書き出す」を選びました")
    // Space でも実行する
    await page.keyboard.press("Enter")
    await settle(menu)
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Space")
    await expect(menu).toBeHidden()
    await expect(page.getByTestId("menu-actions-status")).toHaveText("「複製」を選びました")
    // Escape で閉じる
    await page.keyboard.press("Enter")
    await settle(menu)
    await page.keyboard.press("Escape")
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()
    // ↓ でも開く
    await page.keyboard.press("ArrowDown")
    await settle(menu)
    await expect(menu.getByRole("menuitem", { name: "編集" })).toBeFocused()
    await page.keyboard.press("Escape")
    // 外側のクリックで閉じる
    await trigger.click()
    await settle(menu)
    await clickOutside(page)
    await expect(menu).toBeHidden()
  })

  test("background does not scroll while open", async ({ page, isMobile }) => {
    test.skip(isMobile, "wheel only")
    await open(page, "dropdown-menu")
    await page.getByTestId("menu-actions-trigger").click()
    await settle(page.getByTestId("menu-actions"))
    const before = await page.evaluate(() => window.scrollY)
    await page.mouse.move(8, 600)
    await page.mouse.wheel(0, 600)
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => window.scrollY)).toBe(before)
  })

  test("inset aligns text with icon items; submenu; checkbox items stay open", async ({ page, isMobile }) => {
    await open(page, "dropdown-menu")
    await page.getByTestId("menu-inset-trigger").click()
    const menu = page.getByTestId("menu-inset")
    // 開く動き（大きさ 95% → 100%）の途中では、項目の位置が毎フレーム変わる。
    // 動きが終わるまで待ち、2 つの項目の文字の位置を同じフレームで測る。
    // 連続する 2 フレームで値が変わらなくなったこと（位置が安定したこと）を条件にする。
    await settle(menu)
    const [insetX, iconX] = await menu.evaluate(async (el) => {
      const textX = (item: Element) => {
        const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT)
        const r = document.createRange()
        r.selectNodeContents(walker.nextNode()!)
        return r.getBoundingClientRect().x
      }
      const measure = () => {
        const inset = el.querySelector("[data-testid=menu-inset-item]")!
        const icon = Array.from(el.querySelectorAll("[role=menuitem]")).find((i) => i.textContent?.includes("PDF で書き出す"))!
        return [textX(inset), textX(icon)]
      }
      let prev = measure()
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => requestAnimationFrame(r))
        const next = measure()
        if (next[0] === prev[0] && next[1] === prev[1]) return next
        prev = next
      }
      throw new Error(`menu items did not settle: ${prev}`)
    })
    expect(Math.round(insetX)).toBe(Math.round(iconX))
    if (!isMobile) {
      await page.getByTestId("menu-sub-trigger").focus()
      await page.keyboard.press("ArrowRight")
      await settle(page.getByTestId("menu-sub"))
      // サブメニューの先頭にフォーカスが移ってから ← を押す
      await expect(page.getByTestId("menu-sub").getByRole("menuitem").first()).toBeFocused()
      await page.keyboard.press("ArrowLeft")
      await expect(page.getByTestId("menu-sub")).toBeHidden()
    }
    await page.keyboard.press("Escape")
    await page.getByTestId("menu-view-trigger").click()
    const view = page.getByTestId("menu-view")
    const item = view.getByRole("menuitemcheckbox", { name: "最終更新" })
    await expect(item).toHaveAttribute("aria-checked", "false")
    await item.click({ scroll: "none" })
    await settle(view)
    await expect(item).toHaveAttribute("aria-checked", "true")
  })

  test("edge: stays inside the screen, long items wrap", async ({ page }) => {
    await open(page, "dropdown-menu")
    await page.getByTestId("menu-edge-trigger").click()
    const menu = page.getByTestId("menu-edge")
    await settle(menu)
    const { w } = await viewport(page)
    const mb = await box(menu)
    expect(mb.x).toBeGreaterThanOrEqual(8 - 1)
    expect(mb.x + mb.width).toBeLessThanOrEqual(w - 8 + 1)
    expect(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  })

  test("reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await open(page, "dropdown-menu")
    await page.getByTestId("menu-actions-trigger").click()
    const menu = page.getByTestId("menu-actions")
    await settle(menu)
    expect(await startingStyle(menu, "scale")).toBe("none")
  })

  // タップで開いたメニューの上で指を動かしても、文書はスクロールしない（overscroll-contain。Popover、Combobox の一覧と同じ）。
  // Base UI の Menu は、タップで開いたときは背景のスクロールを止めない（画面の幅に近いメニューを除く）。指定のない版（24dbfaa9）
  // では、メニューの上で指を上へ 200px 動かすと文書が 185px スクロールし、メニューは開いたままトリガーと一緒に動いた
  // （PR #117 の independent review の D4 では 201px）。メニューの外で指を動かすと、メニューは閉じる（Base UI）。
  // touchDrag：Chromium の CDP の Input.dispatchTouchEvent（Playwright は WebKit にタッチのスクロールを送れない）。
  // 先に、メニューを開く前に同じ位置で同じ操作をして、文書がスクロールすることを確かめる（「a touch scroll inside does not
  // scroll the page」と同じ理由）。
  test("a touch scroll over a menu opened by a tap does not scroll the page", async ({ page, browserName, isMobile }) => {
    test.skip(!isMobile || browserName !== "chromium", "タッチのスクロールは Chromium の CDP で送る（タッチの画面の project だけ）")
    await open(page, "dropdown-menu")
    const trigger = page.getByTestId("menu-actions-trigger")
    const place = () => trigger.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 120))
    const html = page.locator("html")
    // 対照：メニューが開く位置（トリガーの下）で、開く前に指を上へ 200px 動かすと、文書がスクロールする
    await place()
    const t = await box(trigger)
    const start = await settledScrollTop(html)
    await touchDrag(page, Math.round(t.x + t.width / 2), Math.round(t.y + t.height + 80), -200)
    expect((await settledScrollTop(html)) - start).toBeGreaterThanOrEqual(100)
    await place()
    await trigger.tap()
    const menu = page.getByTestId("menu-actions")
    await settle(menu)
    // 内容が収まるメニュー（中にスクロールする範囲がない）。Popover のタッチの検品と同じ場合を確かめる。範囲があるメニューでは、
    // 中のスクロールが端に達するまで文書が動かないため、指定の有無を区別する条件が変わる
    expect(await menu.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
    // タップで開いたメニューは、背景のスクロールを止めていない（止めていれば、この検品は指定の有無を区別しない）
    expect(await page.evaluate(() => [getComputedStyle(document.documentElement).overflowY, getComputedStyle(document.body).overflowY])).toEqual(["visible", "visible"])
    const before = await settledScrollTop(html)
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(before + 200)
    const tb = await box(trigger)
    const b = await box(menu)
    await touchDrag(page, Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2), -200)
    expect(await settledScrollTop(html)).toBe(before)
    expect((await box(trigger)).y).toBe(tb.y)
    await expect(menu).toBeVisible()
    // 指を動かした操作は、項目を実行しない
    await expect(page.getByTestId("menu-actions-status")).toHaveText("")
  })
})

// Popover と Dropdown Menu の上のスクロール（registry/hooks/use-overscroll-contain.ts と overscroll-contain）。開いている間、
// Overlay の上で始まったホイールとタッチのスクロールは、Overlay の中でその向きにスクロールできない場合（範囲がない、または端に
// 達している）は文書に続かない。中でスクロールできる場合は中がスクロールし、Overlay の外で始まった操作は文書をスクロールする。
// - CSS（overscroll-contain）だけの版（7bdf6fa8）では、macOS の WebKit は、範囲がない Overlay の上のホイールで文書をスクロール
//   した（PR #117 と PR #128 の independent review の計測）。Chromium と CI の Linux の WebKit は、範囲がない要素でも CSS を扱う。
// - 「overscroll-behavior: auto」の検品は、Popup の CSS の指定を外して、スクリプトだけを確かめる（macOS の WebKit が、範囲がない
//   要素で CSS を扱わない状態と同じ）。スクリプトがない版では、Chromium、macOS と Linux の WebKit のどれでも
//   文書がスクロールして失敗する。
// - タップで開く。メニューは、マウスやキーボードで開くと Base UI が背景のスクロールを止め、検品が違いを区別できない。デスクトップの
//   project でもタップできるよう hasTouch を付ける。
// - Playwright は mobile WebKit にホイールを送れず、WebKit にタッチのスクロールを送れない。タッチのスクロールは Chromium の CDP
//   （touchDrag）で送る。WebKit のタッチは、合成した touchmove の既定の動作をスクリプトが止めるか（touchmoveCancelled）で確かめる。
test.describe("Overlay scroll containment (Popover, Dropdown Menu)", { tag: "@webkit" }, () => {
  test.use({ hasTouch: true })

  // 内容が収まる Overlay の上で、ホイールを下へ 3 回、上へ 3 回（120px ずつ）回す。文書の位置は向きごとに確かめる（下へ動いた
  // 文書が上へ戻ると、最後の位置だけでは区別できない）
  for (const [kind, overscroll] of [["menu", "contain"], ["menu", "auto"], ["popover", "contain"], ["popover", "auto"]] as const) {
    test(`a wheel over a short ${kind} does not scroll the page (overscroll-behavior: ${overscroll})`, async ({ page, browserName, isMobile }) => {
      test.skip(isMobile && browserName === "webkit", "Playwright は mobile WebKit でホイールを送れない")
      const html = page.locator("html")
      const { trigger, popup } = await openContained(page, kind, "short", async (x, y) => {
        await page.mouse.move(x, y)
        await page.mouse.wheel(0, 200)
        await page.waitForTimeout(80)
      })
      expect(await popup.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
      if (overscroll === "auto") await dropOverscrollCss(popup)
      const before = await settledScrollTop(html)
      const tb = await box(trigger)
      const b = await box(popup)
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      for (const dy of [120, -120]) {
        for (let i = 0; i < 3; i++) {
          await page.mouse.wheel(0, dy)
          await page.waitForTimeout(80)
        }
        expect(await settledScrollTop(html)).toBe(before)
      }
      expect((await box(trigger)).y).toBe(tb.y)
      await expect(popup).toBeVisible()
    })
  }

  // 内容が収まる Overlay の上で、指を上へ 200px、下へ 200px 動かす。CSS の指定がある場合は、「a touch scroll inside does not scroll
  // the page」（Popover）と「a touch scroll over a menu opened by a tap does not scroll the page」が確かめている
  for (const kind of ["menu", "popover"] as const) {
    test(`a touch scroll over a short ${kind} does not scroll the page (overscroll-behavior: auto)`, async ({ page, browserName, isMobile }) => {
      test.skip(!isMobile || browserName !== "chromium", "タッチのスクロールは Chromium の CDP で送る（タッチの画面の project だけ）")
      const html = page.locator("html")
      const { trigger, popup } = await openContained(page, kind, "short", (x, y) => touchDrag(page, x, y, -200))
      expect(await popup.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
      await dropOverscrollCss(popup)
      const checked = await checkedStates(popup)
      const before = await settledScrollTop(html)
      const tb = await box(trigger)
      const b = await box(popup)
      await touchDrag(page, Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2), -200)
      expect(await settledScrollTop(html)).toBe(before)
      await touchDrag(page, Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2), 200)
      expect(await settledScrollTop(html)).toBe(before)
      expect((await box(trigger)).y).toBe(tb.y)
      await expect(popup).toBeVisible()
      // 指を動かした操作は、項目を実行せず、チェックボックスを切り替えない
      if (kind === "menu") await expect(page.getByTestId("menu-actions-status")).toHaveText("")
      expect(await checkedStates(popup)).toEqual(checked)
    })
  }

  // WebKit を含むすべての project：合成した touchmove。Overlay の中で始まり、Overlay がその向きにスクロールできない場合だけ止める。
  // 長い Overlay（画面の高さ 300px）は、上端では指を下へ動かす操作（内容は上へ）だけ、下端では指を上へ動かす操作だけを止める。
  // Overlay の外で始まった touchmove は止めない
  for (const kind of ["menu", "popover"] as const) {
    test(`a touchmove that starts on a ${kind} is cancelled only when the ${kind} cannot scroll that way`, async ({ page }) => {
      const { popup } = await openContained(page, kind, "short")
      const inner = popup.locator(":scope > *").first()
      expect(await touchmoveCancelled(inner, -40)).toBe(true)
      expect(await touchmoveCancelled(inner, 40)).toBe(true)
      // 見出し（Overlay の外）。モーダルのメニューが外側に aria-hidden を付けるため、role では探さない
      expect(await touchmoveCancelled(page.locator("h1").first(), -40)).toBe(false)
      await page.setViewportSize({ width: page.viewportSize()!.width, height: 300 })
      const long = (await openContained(page, kind, "long")).popup
      const range = await long.evaluate((el) => el.scrollHeight - el.clientHeight)
      expect(range).toBeGreaterThan(40)
      const longInner = long.locator(":scope > *").first()
      expect(await atEdge(long, false)).toBe(true)
      expect(await touchmoveCancelled(longInner, -40)).toBe(false)
      expect(await touchmoveCancelled(longInner, 40)).toBe(true)
      await long.evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "instant" }))
      await expect.poll(() => atEdge(long, true)).toBe(true)
      expect(await touchmoveCancelled(longInner, -40)).toBe(true)
      expect(await touchmoveCancelled(longInner, 40)).toBe(false)
    })
  }

  // 長い Overlay（画面の高さ 300px。メニューは menu-view、Popover は popover-filter）：中がスクロールし、端に達しても文書は動かない
  for (const kind of ["menu", "popover"] as const) {
    test(`a wheel over a long ${kind} scrolls it, and at its ends the page does not move`, async ({ page, browserName, isMobile }) => {
      test.skip(isMobile && browserName === "webkit", "Playwright は mobile WebKit でホイールを送れない")
      await page.setViewportSize({ width: page.viewportSize()!.width, height: 300 })
      const html = page.locator("html")
      const { popup } = await openContained(page, kind, "long")
      const range = await popup.evaluate((el) => el.scrollHeight - el.clientHeight)
      expect(range).toBeGreaterThan(40)
      const before = await settledScrollTop(html)
      const b = await box(popup)
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      for (const dy of [120, -120]) {
        // 範囲より 2 回多く回す（端に達した後も回す）
        for (let i = 0; i < Math.ceil(range / 120) + 2; i++) {
          await page.mouse.wheel(0, dy)
          await page.waitForTimeout(80)
        }
        await expect.poll(() => atEdge(popup, dy > 0)).toBe(true)
        expect(await settledScrollTop(html)).toBe(before)
      }
    })
  }

  for (const kind of ["menu", "popover"] as const) {
    test(`a touch scroll over a long ${kind} scrolls it, and at its ends the page does not move`, async ({ page, browserName, isMobile }) => {
      test.skip(!isMobile || browserName !== "chromium", "タッチのスクロールは Chromium の CDP で送る（タッチの画面の project だけ）")
      await page.setViewportSize({ width: page.viewportSize()!.width, height: 300 })
      const html = page.locator("html")
      const { popup } = await openContained(page, kind, "long")
      const range = await popup.evaluate((el) => el.scrollHeight - el.clientHeight)
      expect(range).toBeGreaterThan(40)
      const checked = await checkedStates(popup)
      const before = await settledScrollTop(html)
      const b = await box(popup)
      for (const dy of [-100, 100]) {
        // 指を上へ（内容は下へ）、次に下へ動かす。範囲より 2 回多く動かす
        for (let i = 0; i < Math.ceil(range / 100) + 2; i++) {
          await touchDrag(page, Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2 - dy / 2), dy)
          await settledScrollTop(popup)
        }
        await expect.poll(() => atEdge(popup, dy < 0)).toBe(true)
        expect(await settledScrollTop(html)).toBe(before)
      }
      expect(await checkedStates(popup)).toEqual(checked)
    })
  }

  // 長い Overlay の端から、さらに端の向きに動かす（CSS の指定を外し、スクリプトの端の判断だけを確かめる）。中のスクロールの途中で
  // 端に達する操作は、ブラウザーがスクロールを始めた後のイベントをスクリプトが止められないため、CSS（overscroll-contain）が文書に
  // 続けない。そのため、ここでは端から始める
  for (const kind of ["menu", "popover"] as const) {
    test(`at the ends of a long ${kind}, a wheel toward the end does not scroll the page (overscroll-behavior: auto)`, async ({ page, browserName, isMobile }) => {
      test.skip(isMobile && browserName === "webkit", "Playwright は mobile WebKit でホイールを送れない")
      await page.setViewportSize({ width: page.viewportSize()!.width, height: 300 })
      const html = page.locator("html")
      const { popup } = await openContained(page, kind, "long")
      const range = await popup.evaluate((el) => el.scrollHeight - el.clientHeight)
      expect(range).toBeGreaterThan(40)
      await dropOverscrollCss(popup)
      const before = await settledScrollTop(html)
      const b = await box(popup)
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      for (const dy of [120, -120]) {
        await popup.evaluate((el, end) => el.scrollTo({ top: end ? el.scrollHeight : 0, behavior: "instant" }), dy > 0)
        await expect.poll(() => atEdge(popup, dy > 0)).toBe(true)
        await page.mouse.wheel(0, dy)
        await page.waitForTimeout(80)
        await page.mouse.wheel(0, dy)
        await page.waitForTimeout(80)
        expect(await settledScrollTop(html)).toBe(before)
        expect(await atEdge(popup, dy > 0)).toBe(true)
      }
    })
  }

  for (const kind of ["menu", "popover"] as const) {
    test(`at the ends of a long ${kind}, a touch scroll toward the end does not scroll the page (overscroll-behavior: auto)`, async ({ page, browserName, isMobile }) => {
      test.skip(!isMobile || browserName !== "chromium", "タッチのスクロールは Chromium の CDP で送る（タッチの画面の project だけ）")
      await page.setViewportSize({ width: page.viewportSize()!.width, height: 300 })
      const html = page.locator("html")
      const { popup } = await openContained(page, kind, "long")
      const range = await popup.evaluate((el) => el.scrollHeight - el.clientHeight)
      expect(range).toBeGreaterThan(40)
      await dropOverscrollCss(popup)
      const before = await settledScrollTop(html)
      const b = await box(popup)
      for (const dy of [-100, 100]) {
        await popup.evaluate((el, end) => el.scrollTo({ top: end ? el.scrollHeight : 0, behavior: "instant" }), dy < 0)
        await expect.poll(() => atEdge(popup, dy < 0)).toBe(true)
        await touchDrag(page, Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2 - dy / 2), dy)
        expect(await settledScrollTop(html)).toBe(before)
        expect(await atEdge(popup, dy < 0)).toBe(true)
      }
    })
  }

  // Overlay の外で始まったホイールとタッチのスクロールは、開いている間も文書をスクロールする（スクリプトは Overlay の要素にだけ
  // 登録する）。点は内容の左端から 16px、画面の下端から 40px（Overlay はトリガーの下の、画面の上の方に開く）
  for (const kind of ["menu", "popover"] as const) {
    test(`outside an open ${kind}, a wheel still scrolls the page`, async ({ page, browserName, isMobile }) => {
      test.skip(isMobile && browserName === "webkit", "Playwright は mobile WebKit でホイールを送れない")
      const html = page.locator("html")
      const { popup } = await openContained(page, kind, "short")
      const p = await outsidePoint(page, popup)
      const before = await settledScrollTop(html)
      await page.mouse.move(p.x, p.y)
      await page.mouse.wheel(0, 200)
      await page.waitForTimeout(80)
      await expect.poll(async () => (await settledScrollTop(html)) - before).toBeGreaterThanOrEqual(100)
    })
  }

  for (const kind of ["menu", "popover"] as const) {
    test(`outside an open ${kind}, a touch scroll still scrolls the page`, async ({ page, browserName, isMobile }) => {
      test.skip(!isMobile || browserName !== "chromium", "タッチのスクロールは Chromium の CDP で送る（タッチの画面の project だけ）")
      const html = page.locator("html")
      const { popup } = await openContained(page, kind, "short")
      const p = await outsidePoint(page, popup)
      const before = await settledScrollTop(html)
      await touchDrag(page, p.x, p.y, -200)
      await expect.poll(async () => (await settledScrollTop(html)) - before).toBeGreaterThanOrEqual(100)
    })
  }

  // Overlay の中の、スクロールする要素の上の操作（スクリプトの判断。合成したイベント、すべての project）。内容が収まる Popover の
  // 中身を、縦、横、右から左（dir="rtl"）にスクロールする要素と、長い文字の入力欄に置き換える。どれも、その要素がその向きに
  // スクロールできる間は止めず、端では止める。イベントは各要素の中の子（入力欄は自身）に送り、親をたどる判断を確かめる。
  // WebKit は、合成した（isTrusted が false の）ホイールでも、止めなければその要素を後からスクロールする（PR #133 のレビュー修正の
  // 検品の trace：上端の要素が、下へのホイールの後に 12px、36px）。そのため、各要素の各位置で、止めないホイールを最後に送る
  test("over a scroller inside a fitting popover, a wheel or touchmove is cancelled only when it cannot scroll that way (vertical, horizontal, right-to-left, text input)", async ({ page }) => {
    const { popup } = await openContained(page, "popover", "short")
    await replacePopoverContent(popup, scrollerFixture)
    const v = popup.getByTestId("fixture-v")
    const h = popup.getByTestId("fixture-h")
    const rtl = popup.getByTestId("fixture-rtl")
    const rtlEnd = popup.getByTestId("fixture-rtl-end")
    const input = popup.getByTestId("fixture-input")
    expect(await v.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100)
    for (const el of [h, rtl, rtlEnd, input]) {
      expect(await el.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeGreaterThan(40)
    }
    // 縦（上端）
    const vIn = v.locator(":scope > div")
    expect(await v.evaluate((el) => el.scrollTop)).toBe(0)
    expect(await wheelCancelled(vIn, { deltaY: -40 })).toBe(true)
    expect(await touchmoveCancelled(vIn, 20)).toBe(true)
    expect(await touchmoveCancelled(vIn, -20)).toBe(false)
    expect(await wheelCancelled(vIn, { deltaY: 40 })).toBe(false)
    // 横（左端）。縦の成分が大きい操作は縦で判断する（Popover の中に縦にスクロールできる要素はない）
    const hIn = h.locator(":scope > div")
    expect(await h.evaluate((el) => el.scrollLeft)).toBe(0)
    expect(await wheelCancelled(hIn, { deltaX: -40 })).toBe(true)
    expect(await wheelCancelled(hIn, { deltaX: 10, deltaY: 40 })).toBe(true)
    expect(await wheelCancelled(hIn, { deltaX: 40 })).toBe(false)
    // 右から左：初めは右端（scrollLeft 0）。右へは動かせず、左へは動かせる。左端（scrollLeft は負）の要素では逆
    const rtlIn = rtl.locator(":scope > div")
    expect(await rtl.evaluate((el) => el.scrollLeft)).toBe(0)
    expect(await wheelCancelled(rtlIn, { deltaX: 40 })).toBe(true)
    expect(await wheelCancelled(rtlIn, { deltaX: -40 })).toBe(false)
    const rtlEndIn = rtlEnd.locator(":scope > div")
    await rtlEnd.evaluate((el) => (el.scrollLeft = -(el.scrollWidth - el.clientWidth)))
    expect(await rtlEnd.evaluate((el) => el.scrollLeft)).toBeLessThan(-40)
    expect(await wheelCancelled(rtlEndIn, { deltaX: -40 })).toBe(true)
    expect(await wheelCancelled(rtlEndIn, { deltaX: 40 })).toBe(false)
    // 文字の入力欄（先頭）：overflow の値によらず横にスクロールする。縦には動かせない
    expect(await input.evaluate((el) => el.scrollLeft)).toBe(0)
    expect(await wheelCancelled(input, { deltaX: -40 })).toBe(true)
    expect(await wheelCancelled(input, { deltaY: 40 })).toBe(true)
    expect(await wheelCancelled(input, { deltaX: 40 })).toBe(false)
  })

  // 同じ要素の上の実際のホイールで、その要素がスクロールし、文書は動かない（desktop の project）。文字の入力欄は Chromium だけ：
  // WebKit は、スクリプトの有無によらず、入力欄をホイールでスクロールしない（PR #133 の independent review の計測）
  test("a wheel over a scroller inside a fitting popover scrolls it, and the page does not move", async ({ page, browserName, isMobile }) => {
    test.skip(isMobile, "実際のホイールは desktop の project（合成したイベントの判断は上の検品が全 project で確かめる）")
    const html = page.locator("html")
    const { popup } = await openContained(page, "popover", "short")
    await replacePopoverContent(popup, scrollerFixture)
    const before = await settledScrollTop(html)
    const wheelOver = async (testId: string, dx: number, dy: number) => {
      const target = popup.getByTestId(testId)
      const b = await box(target)
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      await page.mouse.wheel(dx, dy)
      return target
    }
    // Linux の WebKit は、ホイールのスクロールを動きで進める。動くまで待つ
    const v = await wheelOver("fixture-v", 0, 60)
    await expect.poll(() => v.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    const h = await wheelOver("fixture-h", 60, 0)
    await expect.poll(() => h.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    const rtl = await wheelOver("fixture-rtl", -60, 0)
    await expect.poll(() => rtl.evaluate((el) => el.scrollLeft)).toBeLessThan(0)
    if (browserName === "chromium") {
      const input = await wheelOver("fixture-input", 60, 0)
      await expect.poll(() => input.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    }
    expect(await settledScrollTop(html)).toBe(before)
    await expect(popup).toBeVisible()
  })

  // 一覧のボックス（size が 2 以上、または multiple の select）。WebKit は、その computed の overflow-y を visible と返すが、一覧は
  // ホイールでスクロールする。v0.1.2 の 2 つ目の案（a45fbeaf）は overflow だけで判断したため、WebKit では一覧の上のホイールを止め、
  // 一覧はスクロールしなかった（PR #133 の delta review の R1。60px のホイールで、v0.1.1 では 54px、a45fbeaf では 0px）。合成した
  // イベントの判断（すべての project。上端の一覧と、下端の multiple の一覧。各要素で止めないホイールを最後に送る）と、別の一覧の上の
  // 実際のホイール（desktop の project）を確かめる
  test("over a native list box (select with size or multiple) inside a fitting popover, the wheel scrolls it and is cancelled only at its ends", async ({ page, isMobile }) => {
    const html = page.locator("html")
    const { popup } = await openContained(page, "popover", "short")
    const options = Array.from({ length: 30 }, (_, i) => `<option>${i + 1}</option>`).join("")
    await replacePopoverContent(
      popup,
      `<select data-testid="fixture-listbox" size="4" aria-label="fixture-listbox">${options}</select>` +
        `<select data-testid="fixture-listbox-multiple" multiple aria-label="fixture-listbox-multiple">${options}</select>` +
        `<select data-testid="fixture-listbox-wheel" size="4" aria-label="fixture-listbox-wheel">${options}</select>`
    )
    const top = popup.getByTestId("fixture-listbox")
    const end = popup.getByTestId("fixture-listbox-multiple")
    const wheelTarget = popup.getByTestId("fixture-listbox-wheel")
    for (const el of [top, end, wheelTarget]) {
      expect(await el.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeGreaterThan(100)
    }
    // 上端：上へは動かせず、下へは動かせる
    expect(await top.evaluate((el) => el.scrollTop)).toBe(0)
    expect(await wheelCancelled(top, { deltaY: -40 })).toBe(true)
    expect(await touchmoveCancelled(top, 20)).toBe(true)
    expect(await touchmoveCancelled(top, -20)).toBe(false)
    expect(await wheelCancelled(top, { deltaY: 40 })).toBe(false)
    // 下端（multiple）：下へは動かせず、上へは動かせる
    await end.evaluate((el) => (el.scrollTop = el.scrollHeight))
    expect(await atEdge(end, true)).toBe(true)
    expect(await end.evaluate((el) => el.scrollTop)).toBeGreaterThan(100)
    expect(await wheelCancelled(end, { deltaY: 40 })).toBe(true)
    expect(await touchmoveCancelled(end, -20)).toBe(true)
    expect(await touchmoveCancelled(end, 20)).toBe(false)
    expect(await wheelCancelled(end, { deltaY: -40 })).toBe(false)
    if (!isMobile) {
      const before = await settledScrollTop(html)
      expect(await wheelTarget.evaluate((el) => el.scrollTop)).toBe(0)
      const b = await box(wheelTarget)
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      await page.mouse.wheel(0, 60)
      // Linux の WebKit は、ホイールのスクロールを動きで進める。動くまで待つ
      await expect.poll(() => wheelTarget.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
      expect(await settledScrollTop(html)).toBe(before)
    }
  })

  // overflow: hidden の要素は、範囲があってもスクロールできる要素とみなさない（overflow の値によらない例外は、縦の select と横の
  // 文字の入力欄だけ）。例外をほかの要素に広げる変更（PR #133 の delta review 2 の P2。変異 MY1 は縦のすべての要素を例外にした）を
  // 捕まえる。要素は範囲の途中に置き、どちらの向きにも動かせる位置で確かめる（すべて止めるため、WebKit が合成したホイールで後から
  // スクロールすることはない）
  test("over an element with overflow hidden inside a fitting popover, the wheel and a finger are cancelled both ways although it has a range", async ({ page }) => {
    const { popup } = await openContained(page, "popover", "short")
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n")
    await replacePopoverContent(
      popup,
      `<textarea data-testid="fixture-textarea-hidden" rows="3" aria-label="fixture-textarea-hidden" style="overflow:hidden">${lines}</textarea>` +
        `<div data-testid="fixture-hidden" style="width:150px;height:40px;overflow:hidden"><div style="width:600px;height:300px"></div></div>`
    )
    const textarea = popup.getByTestId("fixture-textarea-hidden")
    const hidden = popup.getByTestId("fixture-hidden")
    expect(await textarea.evaluate((el) => [getComputedStyle(el).overflowY, el.scrollHeight - el.clientHeight > 100])).toEqual(["hidden", true])
    await textarea.evaluate((el) => (el.scrollTop = 50))
    expect(await textarea.evaluate((el) => el.scrollTop)).toBe(50)
    expect(await hidden.evaluate((el) => [el.scrollHeight - el.clientHeight > 100, el.scrollWidth - el.clientWidth > 100])).toEqual([true, true])
    await hidden.evaluate((el) => {
      el.scrollTop = 50
      el.scrollLeft = 50
    })
    expect(await hidden.evaluate((el) => [el.scrollTop, el.scrollLeft])).toEqual([50, 50])
    expect(await wheelCancelled(textarea, { deltaY: 40 })).toBe(true)
    expect(await wheelCancelled(textarea, { deltaY: -40 })).toBe(true)
    expect(await touchmoveCancelled(textarea, -20)).toBe(true)
    expect(await touchmoveCancelled(textarea, 20)).toBe(true)
    expect(await wheelCancelled(hidden, { deltaY: 40 })).toBe(true)
    expect(await wheelCancelled(hidden, { deltaY: -40 })).toBe(true)
    expect(await wheelCancelled(hidden, { deltaX: 40 })).toBe(true)
    expect(await wheelCancelled(hidden, { deltaX: -40 })).toBe(true)
    expect(await touchmoveCancelled(hidden, -20)).toBe(true)
    expect(await touchmoveCancelled(hidden, 20)).toBe(true)
  })

  // カスタマイズできる select（appearance: base-select）は、選択肢を一覧（::picker(select)）に表示する。一覧は疑似要素で、経路に
  // 含まれず、スクリプトからスクロールの位置を読めない。b5783f9e までの版は、内容が収まる Popover の中で、開いた一覧の上のホイールと
  // 指を止め、一覧はスクロールしなかった（PR #133 の delta review 2 の P1。v0.1.1 では 60px と 139px。Chromium）。Playwright 1.65.1 の
  // Chromium と WebKit（macOS と CI の Linux の build）は、どれも一覧をページの中に開く（手元の probe）。開いている間は止めないことを、
  // 実際の操作（desktop の project はホイール、Chromium の mobile は CDP の指。Playwright は mobile の WebKit にホイールとタッチの
  // スクロールを送れない）と、合成したイベントの判断（両方の向き、すべての project）で確かめる。WebKit は、止めなかった合成のホイール
  // で要素を後からスクロールするため、合成したイベントは実際の操作の後に送る。閉じている間は、ほかの要素と同じく止める。
  // select の下に Popover の内容（高さ 240px の兄弟の要素）を置き、一覧を Positioner のボックスに重ねる。一覧が Positioner のボックスの
  // 外に出る配置（Popover の中が select だけ）では、desktop の Chromium は一覧の上の実際のホイールを cancelable でないイベントとして
  // 送り、フックの判断を通らない（b5783f9e の版でも一覧が 60px スクロールした。PR #133 の delta review 2 のセッション T2 と
  // delta review 3 の N2）。重ねた配置では、desktop の project の実際のホイールは cancelable で届く（Chromium と WebKit、macOS と
  // Linux の build で計測）ため、実際のホイールの確認もフックの判断を確かめる。一覧が開いている間も、その select を経路に含まない
  // 要素（兄弟の要素）の上の操作は止める（delta review 3 の N1。変異 MO は、Overlay の中に開いた select があればすべての操作を通した）
  test("inside a fitting popover, the open picker of a customizable select (appearance: base-select) scrolls with the wheel and a finger", async ({ page, browserName, isMobile }) => {
    const html = page.locator("html")
    const { popup } = await openContained(page, "popover", "short")
    const options = Array.from({ length: 40 }, (_, i) => `<option>${i + 1}</option>`).join("")
    await replacePopoverContent(
      popup,
      `<style>[data-testid="fixture-picker"], [data-testid="fixture-picker"]::picker(select) { appearance: base-select }` +
        ` [data-testid="fixture-picker"]::picker(select) { max-height: 160px; overflow-y: auto }</style>` +
        `<select data-testid="fixture-picker" aria-label="fixture-picker">${options}</select>` +
        `<div data-testid="fixture-picker-sibling" style="height:240px"></div>`
    )
    const select = popup.getByTestId("fixture-picker")
    const sibling = popup.getByTestId("fixture-picker-sibling")
    expect(await select.evaluate((el) => getComputedStyle(el).appearance)).toBe("base-select")
    // 閉じている間：スクロールできる要素がないため止める
    expect(await wheelCancelled(select, { deltaY: 40 })).toBe(true)
    expect(await touchmoveCancelled(select, -20)).toBe(true)
    if (isMobile) await select.tap()
    else await select.click()
    await expect.poll(() => select.evaluate((el) => el.matches(":open"))).toBe(true)
    const first = select.locator("option").first()
    const option = select.locator("option").nth(3)
    const b = await box(option)
    const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    // 4 つ目の選択肢は、開いた一覧の中に見えている（その点の要素）。その点は Positioner のボックスの中にある
    expect(await option.evaluate((el, p) => document.elementFromPoint(p.x, p.y) === el, center)).toBe(true)
    const positioner = await popup.evaluate((el) => {
      const r = el.parentElement!.getBoundingClientRect()
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    })
    expect(center.x > positioner.left && center.x < positioner.right && center.y > positioner.top && center.y < positioner.bottom).toBe(true)
    if (!isMobile || browserName === "chromium") {
      const before = await settledScrollTop(html)
      const firstTop = () => first.evaluate((el) => el.getBoundingClientRect().top)
      const top0 = await firstTop()
      // 実際のホイールの cancelable を、window の passive のリスナー（捕捉の段階）で記録する
      await page.evaluate(() => {
        const w = window as unknown as { __pickerWheels: boolean[] }
        w.__pickerWheels = []
        window.addEventListener("wheel", (e) => w.__pickerWheels.push(e.cancelable), { capture: true, passive: true })
      })
      if (isMobile) await touchDrag(page, center.x, center.y, -120)
      else {
        await page.mouse.move(center.x, center.y)
        await page.mouse.wheel(0, 60)
      }
      // 一覧がスクロールし、最初の選択肢が上へ動く。文書は動かない
      await expect.poll(async () => top0 - (await firstTop())).toBeGreaterThanOrEqual(30)
      expect(await settledScrollTop(html)).toBe(before)
      // desktop の project の実際のホイールは、どれも cancelable で届いた（フックが止めることができた）
      if (!isMobile) {
        const wheels = await page.evaluate(() => (window as unknown as { __pickerWheels: boolean[] }).__pickerWheels)
        expect(wheels.length).toBeGreaterThan(0)
        expect(wheels).not.toContain(false)
      }
    }
    expect(await wheelCancelled(option, { deltaY: 40 })).toBe(false)
    expect(await wheelCancelled(option, { deltaY: -40 })).toBe(false)
    expect(await touchmoveCancelled(option, -20)).toBe(false)
    expect(await touchmoveCancelled(option, 20)).toBe(false)
    // 一覧が開いている間も、兄弟の要素の上の操作は止める（Popover の中にスクロールできる要素はない）
    expect(await wheelCancelled(sibling, { deltaY: 40 })).toBe(true)
    expect(await wheelCancelled(sibling, { deltaY: -40 })).toBe(true)
    expect(await touchmoveCancelled(sibling, -20)).toBe(true)
    expect(await touchmoveCancelled(sibling, 20)).toBe(true)
    expect(await select.evaluate((el) => el.matches(":open"))).toBe(true)
  })

  // Ctrl とホイール（ブラウザーの拡大と縮小。トラックパッドのピンチを含む）と、2 本の指の移動（拡大と縮小）は止めない。対照として、
  // 同じホイールと 1 本の指の移動は止める（内容が収まる Popover の中に、スクロールできる要素はない）
  test("over a fitting popover, Ctrl+wheel (zoom) and a two-finger touchmove (pinch) are not cancelled", async ({ page }) => {
    const { popup } = await openContained(page, "popover", "short")
    expect(await popup.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
    const inner = popup.locator(":scope > *").first()
    expect(await wheelCancelled(inner, { deltaY: 40 })).toBe(true)
    expect(await wheelCancelled(inner, { deltaY: 40, ctrlKey: true })).toBe(false)
    expect(await wheelCancelled(inner, { deltaY: -40, ctrlKey: true })).toBe(false)
    const pinch = await touchSequence(inner, [
      { type: "touchstart", touches: [{ id: 1, x: 20, y: 20 }] },
      { type: "touchstart", touches: [{ id: 1, x: 20, y: 20 }, { id: 2, x: 60, y: 60 }] },
      { type: "touchmove", touches: [{ id: 1, x: 20, y: 10 }, { id: 2, x: 60, y: 70 }] },
      { type: "touchmove", touches: [{ id: 1, x: 20, y: 0 }, { id: 2, x: 60, y: 80 }] },
      { type: "touchend", touches: [] },
    ])
    expect(pinch).toEqual([false, false, false, false, false])
    const oneFinger = await touchSequence(inner, [
      { type: "touchstart", touches: [{ id: 1, x: 20, y: 20 }] },
      { type: "touchmove", touches: [{ id: 1, x: 20, y: 10 }] },
      { type: "touchend", touches: [] },
    ])
    expect(oneFinger).toEqual([false, true, false])
  })

  // 指の本数が変わった後の 1 本の指の移動は、その指の直前の位置と比べる（長い Popover を下端までスクロールした状態。指を下へ動かす
  // 操作（内容は上へ）は動かせるため止めず、指を上へ動かす操作は止める）。v0.1.2 の最初の案（86da54d9）は、離れた指や、2 本の
  // 指で動く前の位置と比べ、最初の 1 回を止めた（PR #133 の independent review の F4）
  test("after the number of fingers changes, a one-finger touchmove is decided from that finger's last point", async ({ page }) => {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 300 })
    const { popup } = await openContained(page, "popover", "long")
    expect(await popup.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(40)
    await popup.evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "instant" }))
    await expect.poll(() => atEdge(popup, true)).toBe(true)
    const inner = popup.locator(":scope > *").first()
    // 2 本目の指が離れ、1 本目の指が下へ 10px、次に上へ 10px 動く
    const secondLifts = await touchSequence(inner, [
      { type: "touchstart", touches: [{ id: 1, x: 20, y: 100 }] },
      { type: "touchstart", touches: [{ id: 1, x: 20, y: 100 }, { id: 2, x: 60, y: 120 }] },
      { type: "touchmove", touches: [{ id: 1, x: 20, y: 40 }, { id: 2, x: 60, y: 130 }] },
      { type: "touchend", touches: [{ id: 1, x: 20, y: 40 }] },
      { type: "touchmove", touches: [{ id: 1, x: 20, y: 50 }] },
      { type: "touchmove", touches: [{ id: 1, x: 20, y: 40 }] },
      { type: "touchend", touches: [] },
    ])
    expect(secondLifts).toEqual([false, false, false, false, false, true, false])
    // 2 本目の指は Popover の外で触れた（その touchstart と touchend は Popover の要素に届かない）。1 本目の指が動いた 2 本の指の
    // touchmove だけが届き、その後 1 本目の指が下へ 10px、次に上へ 10px 動く
    const secondOutside = await touchSequence(inner, [
      { type: "touchstart", touches: [{ id: 1, x: 20, y: 100 }] },
      { type: "touchmove", touches: [{ id: 1, x: 20, y: 40 }, { id: 2, x: 60, y: 130 }] },
      { type: "touchmove", touches: [{ id: 1, x: 20, y: 50 }] },
      { type: "touchmove", touches: [{ id: 1, x: 20, y: 40 }] },
      { type: "touchend", touches: [] },
    ])
    expect(secondOutside).toEqual([false, false, false, true, false])
    // 1 本目の指が離れ、残った指（touches[0] が別の指になる）が上へ 10px、次に下へ 10px 動く
    const firstLifts = await touchSequence(inner, [
      { type: "touchstart", touches: [{ id: 1, x: 20, y: 100 }] },
      { type: "touchstart", touches: [{ id: 1, x: 20, y: 100 }, { id: 2, x: 60, y: 20 }] },
      { type: "touchend", touches: [{ id: 2, x: 60, y: 20 }] },
      { type: "touchmove", touches: [{ id: 2, x: 60, y: 10 }] },
      { type: "touchmove", touches: [{ id: 2, x: 60, y: 20 }] },
      { type: "touchend", touches: [] },
    ])
    expect(firstLifts).toEqual([false, false, false, true, false, false])
    // 同じ操作で、1 本目の指がブラウザーに取り消される（touchcancel。残った指が touches に入る）
    const firstCancelled = await touchSequence(inner, [
      { type: "touchstart", touches: [{ id: 1, x: 20, y: 100 }] },
      { type: "touchstart", touches: [{ id: 1, x: 20, y: 100 }, { id: 2, x: 60, y: 20 }] },
      { type: "touchcancel", touches: [{ id: 2, x: 60, y: 20 }] },
      { type: "touchmove", touches: [{ id: 2, x: 60, y: 10 }] },
      { type: "touchmove", touches: [{ id: 2, x: 60, y: 20 }] },
      { type: "touchend", touches: [] },
    ])
    expect(firstCancelled).toEqual([false, false, false, true, false, false])
    // 前の位置がない指：Popover の外で先に触れていた指（touches[0]）が、Popover の要素に届かない touchend で離れた後の移動。
    // 向きが分からないため最初の 1 回は止めず、次の移動から判断する
    const unknownFinger = await touchSequence(inner, [
      { type: "touchstart", touches: [{ id: 2, x: 60, y: 200 }, { id: 1, x: 20, y: 100 }] },
      { type: "touchmove", touches: [{ id: 1, x: 20, y: 110 }] },
      { type: "touchmove", touches: [{ id: 1, x: 20, y: 100 }] },
      { type: "touchend", touches: [] },
    ])
    expect(unknownFinger).toEqual([false, false, true, false])
  })

  // 開いた shadow root（Web Components の部品など）の中のスクロールする要素。Positioner に登録したリスナーでは event.target が
  // shadow host に置き換わるため、v0.1.2 の最初の案（86da54d9）は中の要素を調べず、ホイールとタッチを止めた（その要素は
  // スクロールしなかった。PR #133 の independent review の F1）。合成した composed のイベントの判断（すべての project。止めない
  // ホイールを最後に送る。理由は上の検品と同じ）と、別の同じ要素の上の実際のホイール（desktop の project）を確かめる
  test("inside an open shadow root in a fitting popover, a scroller still scrolls with the wheel and a finger", async ({ page, isMobile }) => {
    const html = page.locator("html")
    const { popup } = await openContained(page, "popover", "short")
    const scroller = (id: string) => `<div data-testid="${id}" style="height:60px;overflow-y:auto"><div style="height:400px"></div></div>`
    await replacePopoverContent(popup, scroller("fixture-shadow") + scroller("fixture-shadow-wheel"), true)
    const inner = popup.getByTestId("fixture-shadow")
    const wheelTarget = popup.getByTestId("fixture-shadow-wheel")
    for (const el of [inner, wheelTarget]) {
      expect(await el.evaluate((e) => e.getRootNode() instanceof ShadowRoot)).toBe(true)
      expect(await el.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeGreaterThan(100)
    }
    const child = inner.locator(":scope > div")
    expect(await inner.evaluate((el) => el.scrollTop)).toBe(0)
    expect(await wheelCancelled(child, { deltaY: -40 })).toBe(true)
    expect(await touchmoveCancelled(child, 20)).toBe(true)
    expect(await touchmoveCancelled(child, -20)).toBe(false)
    expect(await wheelCancelled(child, { deltaY: 40 })).toBe(false)
    if (!isMobile) {
      const before = await settledScrollTop(html)
      expect(await wheelTarget.evaluate((el) => el.scrollTop)).toBe(0)
      const b = await box(wheelTarget)
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      await page.mouse.wheel(0, 60)
      await expect.poll(() => wheelTarget.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
      expect(await settledScrollTop(html)).toBe(before)
    }
  })

  // 別の文書（同じ origin の iframe）に移した Overlay。Base UI の Portal の container に別の文書の要素を渡した場合と同じく、中の
  // 要素はその文書が作る。v0.1.2 の最初の案（86da54d9）は、要素の判定（instanceof Element）がこの文書のものと比べるため、別の
  // 文書の要素の上の操作をすべて止めた（PR #133 の independent review の F2）。その文書が作ったスクロールする要素（高さ 40px）を
  // Popup に入れ、上端と下端で、動かせる向きだけ止めないことを確かめる。その文書にはスタイルシートがなく、Popup 自身は
  // スクロールしない（overflow: visible）
  test("a popover moved into another document (iframe) still lets a scroller made by that document scroll, and stops only at its ends", async ({ page }) => {
    const { popup } = await openContained(page, "popover", "short")
    const r = await popup.evaluate(async (el) => {
      const positioner = el.parentElement!
      const parent = positioner.parentNode!
      const next = positioner.nextSibling
      const frame = document.createElement("iframe")
      frame.style.cssText = "position:fixed;left:0;top:0;width:400px;height:280px;border:0"
      document.body.append(frame)
      await new Promise((resolve) => setTimeout(resolve, 50))
      const win = frame.contentWindow as unknown as typeof globalThis
      win.document.body.append(positioner)
      const scroller = win.document.createElement("div")
      scroller.style.cssText = "height:40px;overflow-y:auto"
      const content = win.document.createElement("div")
      content.style.height = "300px"
      scroller.append(content)
      el.prepend(scroller)
      const fire = (deltaY: number) => {
        const event = new win.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY })
        content.dispatchEvent(event)
        return event.defaultPrevented
      }
      const out = {
        scrollerIsThisRealmElement: scroller instanceof Element,
        popupOverflow: win.getComputedStyle(el).overflowY,
        range: scroller.scrollHeight - scroller.clientHeight,
        atTop: [fire(40), fire(-40)],
        atBottom: [] as boolean[],
      }
      scroller.scrollTop = scroller.scrollHeight
      out.atBottom = [fire(40), fire(-40)]
      scroller.remove()
      parent.insertBefore(positioner, next)
      frame.remove()
      return out
    })
    expect(r.scrollerIsThisRealmElement).toBe(false)
    expect(r.popupOverflow).toBe("visible")
    expect(r.range).toBeGreaterThan(100)
    expect(r.atTop).toEqual([false, true])
    expect(r.atBottom).toEqual([true, false])
    await expect(popup).toBeVisible()
  })
})

// Overlay scroll containment の対象。short は内容が収まる Overlay、long は画面の高さ 300px で中に範囲ができる Overlay。
const containedOverlays = {
  menu: { page: "dropdown-menu", short: "menu-actions", long: "menu-view" },
  popover: { page: "popover", short: "popover-filter", long: "popover-filter" },
} as const

// Overlay をタップで開く。トリガーは画面の上端から 120px（long は 16px）に置き、文書は上と下のどちらにもスクロールできる。
// control を渡した場合は、開く前に、Overlay が開く位置（トリガーの下 80px）で同じ操作をして、文書がスクロールすることを確かめる
// （入力が文書に届かない環境では、文書が動かないことだけを確かめる検品は素通りする）。
async function openContained(page: Page, kind: "menu" | "popover", size: "short" | "long", control?: (x: number, y: number) => Promise<void>) {
  const target = containedOverlays[kind]
  const id = target[size]
  await page.goto("about:blank")
  await open(page, target.page)
  const html = page.locator("html")
  const trigger = page.getByTestId(`${id}-trigger`)
  const place = async () => {
    await trigger.evaluate((el, top) => window.scrollBy(0, el.getBoundingClientRect().top - top), size === "long" ? 16 : 120)
    return settledScrollTop(html)
  }
  if (control) {
    const start = await place()
    const t = await box(trigger)
    await control(Math.round(t.x + t.width / 2), Math.round(t.y + t.height + 80))
    // Linux の WebKit は、ホイールのスクロールを動きで進め、動きが途中で数フレーム止まることがある。1 回の読み取りでなく、動くまで待つ
    await expect.poll(async () => (await settledScrollTop(html)) - start, { message: "開く前の同じ操作で、文書がスクロールする" }).toBeGreaterThanOrEqual(100)
  }
  await place()
  await trigger.tap()
  const popup = page.getByTestId(id)
  await settle(popup)
  // タップで開いた Overlay は背景のスクロールを止めていない（止めていれば、検品は違いを区別しない）
  expect(await page.evaluate(() => [getComputedStyle(document.documentElement).overflowY, getComputedStyle(document.body).overflowY])).toEqual(["visible", "visible"])
  // 文書は、下へ 360px（検品が下へ動かす量）以上、上へ 120px 以上スクロールできる（文書に続けば、検品が見落とさない）
  const room = await page.evaluate(() => ({ up: document.documentElement.scrollTop, down: document.documentElement.scrollHeight - window.innerHeight - document.documentElement.scrollTop }))
  expect(room.up).toBeGreaterThanOrEqual(120)
  expect(room.down).toBeGreaterThanOrEqual(360)
  return { trigger, popup }
}

// Popup の overscroll-behavior を auto にする（CSS の指定を外し、スクリプトだけを確かめる）
async function dropOverscrollCss(popup: Locator) {
  await popup.evaluate((el) => (el as HTMLElement).style.setProperty("overscroll-behavior", "auto"))
  expect(await css(popup, "overscroll-behavior-y")).toBe("auto")
}

// 内容が収まる Popover の中身を、検品用の要素に置き換える（元の内容は display: none）。Popup 自身には範囲がない（その上の判断は、
// 中の要素だけで決まる）。shadow を指定すると、開いた shadow root（mode: "open"）の中に置く
async function replacePopoverContent(popup: Locator, html: string, shadow = false) {
  await popup.evaluate(
    (el, { html, shadow }) => {
      for (const child of Array.from(el.children)) (child as HTMLElement).style.display = "none"
      const host = document.createElement("div")
      if (shadow) host.attachShadow({ mode: "open" }).innerHTML = html
      else host.innerHTML = html
      el.append(host)
    },
    { html, shadow }
  )
  expect(await popup.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
}

// 縦、横、右から左にスクロールする要素（高さ 40px、幅 150px。右から左は 2 つ：右端と左端で使う）と、長い文字の入力欄（幅 100px）
const scrollerFixture = [
  `<div data-testid="fixture-v" style="height:40px;overflow-y:auto"><div style="height:300px"></div></div>`,
  `<div data-testid="fixture-h" style="width:150px;overflow-x:auto"><div style="width:600px;height:16px"></div></div>`,
  `<div data-testid="fixture-rtl" dir="rtl" style="width:150px;overflow-x:auto"><div style="width:600px;height:16px"></div></div>`,
  `<div data-testid="fixture-rtl-end" dir="rtl" style="width:150px;overflow-x:auto"><div style="width:600px;height:16px"></div></div>`,
  `<input data-testid="fixture-input" aria-label="fixture" style="width:100px" value="${"abcdefghij".repeat(10)}">`,
].join("")

// Overlay の中のチェックボックス（メニューの項目と Popover の Checkbox）の状態
const checkedStates = (popup: Locator) => popup.locator("[aria-checked]").evaluateAll((els) => els.map((el) => el.getAttribute("aria-checked")))

// Overlay の外の点。プレビューの内容（main）の左端から 16px、画面の下端から 40px。その点の要素が Overlay の Positioner の外に
// あることを確かめる
async function outsidePoint(page: Page, popup: Locator) {
  const main = await box(page.locator("main").first())
  const p = { x: Math.round(main.x + 16), y: page.viewportSize()!.height - 40 }
  expect(await popup.evaluate((el, p) => !el.parentElement!.contains(document.elementFromPoint(p.x, p.y)), p)).toBe(true)
  return p
}

test.describe("Sheet", { tag: "@webkit" }, () => {
  test("view mode: tokens, non-modal, switching customers keeps the sheet open", async ({ page, isMobile }) => {
    await open(page, "sheet")
    const row1 = page.getByTestId("sheet-row-C-0012")
    const row2 = page.getByTestId("sheet-row-C-0015")
    await row1.click()
    const sheet = page.getByTestId("sheet-customer")
    await settle(sheet)
    await expect(sheet).toHaveAttribute("data-mode", "view")
    await expect(sheet).toHaveAccessibleName("山田商事")
    const { w, h } = await viewport(page)
    const sb = await box(sheet)
    expect(Math.round(sb.x + sb.width)).toBe(w)
    expect(Math.round(sb.height)).toBe(h)
    expect(Math.round(sb.width)).toBe(Math.min(480, w))
    expect(await css(sheet, "border-left-width")).toBe("1px")
    expect(await css(sheet, "border-top-left-radius")).toBe("0px")
    expect(sameColor(await css(sheet, "background-color"), await token(page, "--background"))).toBe(true)
    expect(await css(sheet, "transition-duration")).toBe("0.24s")
    expect(await css(sheet.locator("[data-slot=sheet-header]"), "padding-left")).toBe("24px")
    expect(await css(sheet.locator("[data-slot=sheet-header]"), "padding-top")).toBe("24px")
    await expect(sheet.getByRole("button", { name: "閉じる" })).toBeVisible()
    // 背景を暗くしない
    await expect(page.locator("[data-slot=sheet-overlay]")).toHaveCount(0)
    if (isMobile) return
    // 背景の一覧を操作できる。開いたまま別の顧客を選ぶと、表示が切り替わる
    const p = await pointInView(page, row2)
    expect(await hitInside(page, p.x, p.y, row2)).toBe(true)
    await row2.click()
    await settle(sheet)
    await expect(sheet).toHaveAccessibleName("佐藤製作所")
    await expect(row2.locator("xpath=ancestor::tr")).toHaveAttribute("aria-current", "true")
    // フォーカスを閉じ込めない
    await expect(row2).toBeFocused()
    // 背景のスクロールを止めない
    const before = await page.evaluate(() => window.scrollY)
    await page.mouse.move(100, 600)
    await page.mouse.wheel(0, 400)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before)
    // Escape で閉じる
    await sheet.getByRole("button", { name: "閉じる" }).focus()
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
  })

  test("edit mode: modal, focus trapped, unsaved changes ask before discarding", async ({ page, isMobile }) => {
    await open(page, "sheet")
    await page.getByTestId("sheet-row-C-0012").click()
    const sheet = page.getByTestId("sheet-customer")
    await settle(sheet)
    const row2 = page.getByTestId("sheet-row-C-0015")
    // 閲覧（スクロールできる間）に、背景の行を画面の中に入れる
    if (!isMobile) await pointInView(page, row2)
    await page.getByTestId("sheet-edit").click()
    await expect(sheet).toHaveAttribute("data-mode", "edit")
    await expectOverlay(page, "sheet-overlay")
    const name = page.getByTestId("sheet-field-name")
    if (!isMobile) await expect(name).toBeFocused()
    // 背景の一覧は押せない
    const rb = await box(row2)
    expect(await hitInside(page, rb.x + 4, rb.y + rb.height / 2, row2)).toBe(false)
    // Tab で移動しても Sheet の外に出ない
    await name.focus()
    await tabInside(page, sheet, 12)
    // 変更がある状態での閉じる操作
    await name.fill("山田商事株式会社")
    await clickOutside(page)
    await page.waitForTimeout(300)
    await settle(sheet)
    const alert = page.getByTestId("sheet-discard")
    await sheet.getByRole("button", { name: "閉じる" }).click()
    await settle(alert)
    await expect(alert.getByRole("button", { name: "編集を続ける" })).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(alert).toBeHidden()
    await expect(sheet).toHaveAttribute("data-mode", "edit")
    // キャンセル → 破棄 → 閲覧に戻る
    await page.getByTestId("sheet-cancel").click()
    await settle(alert)
    await alert.getByRole("button", { name: "変更を破棄" }).click()
    await expect(sheet).toHaveAttribute("data-mode", "view")
    await expect(sheet).toHaveAccessibleName("山田商事")
    await expect(page.locator("[data-slot=sheet-overlay]")).toHaveCount(0)
    // 保存 → 閲覧に戻り、一覧に反映される
    await page.getByTestId("sheet-edit").click()
    await page.getByTestId("sheet-field-name").fill("山田商事株式会社")
    await page.getByTestId("sheet-save").click()
    await expect(sheet).toHaveAttribute("data-mode", "view")
    await expect(sheet).toHaveAccessibleName("山田商事株式会社")
    await expect(page.getByTestId("sheet-row-C-0012")).toHaveText("山田商事株式会社")
    await expect(page.getByTestId("sheet-status")).toHaveText("山田商事株式会社の変更を保存しました")
    // 変更のない編集は、閉じるボタンですぐに閉じる
    await page.getByTestId("sheet-edit").click()
    await sheet.getByRole("button", { name: "閉じる" }).click()
    await expect(sheet).toBeHidden()
  })

  test("Dropdown Menu in Sheet: Escape closes only the menu", async ({ page }) => {
    await open(page, "sheet")
    await page.getByTestId("sheet-row-C-0012").click()
    const sheet = page.getByTestId("sheet-customer")
    await settle(sheet)
    const trigger = page.getByTestId("sheet-actions-trigger")
    await trigger.click()
    const menu = page.getByTestId("sheet-actions")
    await settle(menu)
    await page.keyboard.press("Escape")
    await expect(menu).toBeHidden()
    await settle(sheet)
    await expect(trigger).toBeFocused()
    await trigger.click()
    // メニューは開いている間、Sheet の背後の文書の scroll を止める。項目は scroll させずに押し、押した位置と離した位置が項目の上に
    // あり、押す間に文書が動いていないことを確かめる（Playwright の scroll で文書が動くと、押してから離すまでの間にメニューが動き、
    // 何も選ばれない。Issue #67。Quality run 49335842650 では、表示形式のメニューで起きた）
    const copy = menu.getByRole("menuitem", { name: "複製" })
    await recordPress(copy)
    await copy.click({ scroll: "none" })
    expect(await pressedInside(page)).toEqual([true, true])
    const [before, ...during] = (await pressScrollTops(page))!
    expect(during).toEqual([before, before])
    await settle(sheet)
    await expect(page.getByTestId("sheet-status")).toHaveText("「複製」を選びました")
  })

  test("fixed header, scrolling body, sizes", async ({ page }) => {
    await open(page, "sheet")
    await page.getByTestId("sheet-row-C-0021").click()
    const sheet = page.getByTestId("sheet-customer")
    const header = sheet.locator("[data-slot=sheet-header]")
    const body = sheet.locator("[data-slot=sheet-body]")
    const before = await box(header)
    await body.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    expect((await box(header)).y).toBe(before.y)
    expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
    const { w } = await viewport(page)
    for (const [size, width] of [["sm", 360], ["default", 480], ["lg", 640]] as const) {
      await page.getByTestId(`sheet-trigger-${size}`).click()
      const s = page.getByTestId(`sheet-${size}`)
      await settle(s)
      expect(Math.round((await box(s)).width)).toBe(Math.min(width, w))
      await s.locator("[data-slot=sheet-close-button]").click()
      await expect(s).toBeHidden()
    }
  })

  test("reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await open(page, "sheet")
    await page.getByTestId("sheet-row-C-0012").click()
    const sheet = page.getByTestId("sheet-customer")
    await settle(sheet)
    expect(await css(sheet, "transition-duration")).toBe("0s")
    expect(await startingStyle(sheet, "translate")).toBe("none")
  })
})

// 閉じるスワイプの距離。Base UI の Drawer は、指を離した時点で、速さが 0.5px/ms 以上か、移動の距離が面の高さの半分を超えると閉じる。
// 速さは操作を送る速さ（CDP の応答の時間、実行環境の負荷）で変わるため、距離だけで閉じる条件を満たす（面の高さの半分 + 24px）。
// 始点から画面の下端の手前までに収まらない場合は、検品の前提が成り立たないため失敗にする。
async function closingSwipeDistance(page: Page, popup: Locator, startY: number) {
  const dy = Math.ceil((await box(popup)).height / 2) + 24
  expect(startY + dy, "閉じるスワイプの終点が画面の中に収まる").toBeLessThan(page.viewportSize()!.height - 1)
  return dy
}

test.describe("Drawer", { tag: "@webkit" }, () => {
  test("tokens", async ({ page }) => {
    await open(page, "drawer")
    await page.getByTestId("drawer-share-trigger").click()
    const popup = page.getByTestId("drawer-share")
    await settle(popup)
    await expect(popup).toHaveAttribute("role", "dialog")
    await expect(popup).toHaveAccessibleName("請求書を共有")
    await expectOverlay(page, "drawer-overlay")
    expect(await css(popup, "border-top-left-radius")).toBe("20px")
    expect(await css(popup, "border-bottom-left-radius")).toBe("0px")
    expect(sameColor(await css(popup, "background-color"), await token(page, "--background"))).toBe(true)
    expect(await css(popup, "transition-duration")).toBe("0.24s")
    const header = popup.locator("[data-slot=drawer-header]")
    expect(await css(header, "padding-left")).toBe("24px")
    expect(await css(header, "padding-top")).toBe("24px")
    const handle = popup.locator("[data-slot=drawer-handle]")
    const hb = await box(handle)
    expect([hb.width, hb.height]).toEqual([32, 4])
    expect(await css(handle, "border-top-left-radius")).not.toBe("0px")
    await expect(handle).toHaveAttribute("aria-hidden", "true")
    const { h } = await viewport(page)
    const pb = await box(popup)
    expect(Math.round(pb.y + pb.height)).toBe(h)
    await expect(popup.getByRole("button", { name: "閉じる" })).toBeVisible()
    // Safe Area：下端の余白に env(safe-area-inset-bottom) を足す
    expect(await popup.locator("[data-slot=drawer-body]").getAttribute("class")).toContain("env(safe-area-inset-bottom)")
  })

  test("long content: max height 90%, scrolls inside", async ({ page }) => {
    await open(page, "drawer")
    await page.getByTestId("drawer-long-trigger").click()
    const popup = page.getByTestId("drawer-long")
    await settle(popup)
    const { h } = await viewport(page)
    expect((await box(popup)).height).toBeLessThanOrEqual(h * 0.9 + 1)
    const body = page.getByTestId("drawer-long-body")
    expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    await expect(popup.locator("[data-slot=drawer-footer]").getByRole("button", { name: "閉じる" })).toBeInViewport()
    expect(await css(popup.locator("[data-slot=drawer-footer]"), "padding-bottom")).toBe("24px")
  })

  test("keyboard: focus inside, Escape closes, focus returns; selecting an action closes", async ({ page }) => {
    await open(page, "drawer")
    const trigger = page.getByTestId("drawer-share-trigger")
    await openWithKeyboard(page, trigger)
    const popup = page.getByTestId("drawer-share")
    await settle(popup)
    await expect.poll(() => containsFocus(popup)).toBe(true)
    await tabInside(page, popup, 6)
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
    await expect(trigger).toBeFocused()
    await trigger.click()
    await settle(popup)
    await popup.getByRole("button", { name: "リンクをコピー" }).click()
    await expect(popup).toBeHidden()
    await expect(page.getByTestId("drawer-share-status")).toHaveText("リンクをコピーしました")
    await trigger.click()
    await clickOutside(page)
    await expect(popup).toBeHidden()
  })

  test("unsaved changes: outside click ignored, Escape asks before discarding", async ({ page }) => {
    await open(page, "drawer")
    await page.getByTestId("drawer-note-trigger").click()
    const popup = page.getByTestId("drawer-note")
    await page.getByTestId("drawer-note-field").fill("来週、請求書の宛名を確認する")
    await clickOutside(page)
    await page.waitForTimeout(300)
    await settle(popup)
    await page.getByTestId("drawer-note-field").focus()
    await page.keyboard.press("Escape")
    const alert = page.getByTestId("drawer-discard")
    await settle(alert)
    await expect(alert.getByRole("button", { name: "編集を続ける" })).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(alert).toBeHidden()
    await settle(popup)
    await popup.getByRole("button", { name: "閉じる" }).click()
    await settle(alert)
    await alert.getByRole("button", { name: "変更を破棄" }).click()
    await expect(popup).toBeHidden()
    await expect(page.getByTestId("drawer-note-status")).toHaveText("")
  })

  test("swipe: closes from the handle, not while the content can scroll, not with unsaved changes", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "touch events are sent with Chromium CDP")
    await open(page, "drawer")
    // 内容がスクロールできる間は、下へのスワイプでスクロールし、閉じない
    await page.getByTestId("drawer-long-trigger").click()
    const long = page.getByTestId("drawer-long")
    const body = page.getByTestId("drawer-long-body")
    await settle(long)
    await body.evaluate((el) => el.scrollTo(0, 400))
    await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBe(400)
    const bb = await settledBox(body)
    await touchDrag(page, bb.x + bb.width / 2, bb.y + 40, 200)
    // スワイプの間は内容がスクロールし、閉じない（スクロールの慣性が止まるまで待ってから確かめる）
    expect(await settledScrollTop(body)).toBeLessThan(400)
    await settle(long)
    await expect(long).toBeVisible()
    // 上端に達してから下へスワイプすると閉じる
    await body.evaluate((el) => el.scrollTo(0, 0))
    expect(await settledScrollTop(body)).toBe(0)
    await touchDrag(page, bb.x + bb.width / 2, bb.y + 40, await closingSwipeDistance(page, long, bb.y + 40))
    await expect(long).toBeHidden()

    // 未保存の変更があるときは、スワイプでは閉じずに破棄を確かめる
    await page.getByTestId("drawer-note-trigger").click()
    const note = page.getByTestId("drawer-note")
    await settle(note)
    await page.getByTestId("drawer-note-field").fill("メモ")
    await page.getByTestId("drawer-note-field").blur()
    const nb = await box(note)
    await touchDrag(page, nb.x + nb.width / 2, nb.y + 12, await closingSwipeDistance(page, note, nb.y + 12))
    await expect(page.getByTestId("drawer-discard")).toBeVisible()
    await expect(note).toBeVisible()
    // スワイプした面は元の位置に戻る
    await expect.poll(async () => Math.round((await box(note)).y)).toBe(Math.round(nb.y))
  })

  test("reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await open(page, "drawer")
    await page.getByTestId("drawer-share-trigger").click()
    const popup = page.getByTestId("drawer-share")
    await settle(popup)
    expect(await css(popup, "transition-duration")).toBe("0s")
    // 開く直前の位置に移動しない（下へずらす指定が効かない）
    expect(await startingStyle(popup, "transform")).toBe(await css(popup, "transform"))
    await page.emulateMedia({ reducedMotion: "no-preference" })
    expect(await startingStyle(popup, "transform")).not.toBe(await css(popup, "transform"))
  })
})

test.describe("brand and portal", { tag: "@webkit" }, () => {
  test("overlays in portals follow --primary and keep contrast", async ({ page }) => {
    await open(page, "dialog")
    await page.getByRole("radio", { name: "青" }).check()
    await page.getByTestId("dialog-trigger-default").click()
    const primary = page.getByTestId("dialog-default").getByRole("button", { name: "保存する" })
    await expect.poll(() => css(primary, "background-color")).toBe("rgb(30, 64, 175)")
    expect(await buttonContrast(primary)).toBeGreaterThanOrEqual(4.5)
    // Portal は <body> の直下に置かれ、テーマの変数を継承する
    expect(await page.getByTestId("dialog-default").evaluate((el) => el.closest("main") === null)).toBe(true)
    expect(await css(page.getByTestId("dialog-default"), "font-family")).toBe(await css(page.locator("body"), "font-family"))
    await page.keyboard.press("Escape")
    await page.getByRole("radio", { name: "紫" }).check()
    await page.getByTestId("dialog-trigger-default").click()
    await expect.poll(() => css(primary, "background-color")).toBe("rgb(109, 40, 217)")
    expect(await buttonContrast(primary)).toBeGreaterThanOrEqual(4.5)
  })

  test("modal surfaces share z-40; stacking within the layer follows the order of opening", async ({ page }) => {
    await open(page, "dialog")
    await page.getByTestId("dialog-dirty-trigger").click()
    await page.getByTestId("dialog-dirty-name").fill("x")
    await page.keyboard.press("Escape")
    const alert = page.getByTestId("dialog-discard")
    await settle(alert)
    // 入れ子の Alert Dialog は背景を重ねて描かない
    await expect(page.locator("[data-slot=alert-dialog-overlay]")).toHaveCount(0)
    const z = await page.evaluate(() =>
      Array.from(document.querySelectorAll("[data-slot$=overlay],[data-slot$=viewport]")).map((el) => getComputedStyle(el).zIndex)
    )
    expect(new Set(z)).toEqual(new Set(["40"]))
    const ab = await box(alert)
    expect(await hitInside(page, ab.x + ab.width / 2, ab.y + 12, alert)).toBe(true)
  })
})

// ---------------------------------------------------------------- v0.1 の最終調整の回帰テスト

const outlineOf = (l: Locator) =>
  l.evaluate((el) => {
    const s = getComputedStyle(el)
    return { style: s.outlineStyle, width: s.outlineWidth, offset: s.outlineOffset, color: s.outlineColor }
  })

// キー操作のフォーカスの枠：2px、項目の内側（offset -2px）、色は ring。項目の面と 3:1 以上。
async function expectItemRing(page: Page, item: Locator) {
  await expect(item).toBeFocused()
  const o = await outlineOf(item)
  expect(o.style).toBe("solid")
  expect(o.width).toBe("2px")
  expect(o.offset).toBe("-2px")
  expect(sameColor(o.color, await token(page, "--ring"))).toBe(true)
  expect(await colorContrast(page, o.color, await css(item, "background-color"))).toBeGreaterThanOrEqual(3)
}
const expectNoRing = async (item: Locator) => expect((await outlineOf(item)).style).toBe("none")
const focused = (page: Page) => page.locator(":focus")

test.describe("keyboard highlight", { tag: "@webkit" }, () => {
  test("dropdown menu: pointer keeps the subtle background, keys show the ring", async ({ page, isMobile }) => {
    test.skip(isMobile, "pointer hover")
    await open(page, "dropdown-menu")
    await page.getByTestId("menu-actions-trigger").click()
    const menu = page.getByTestId("menu-actions")
    await settle(menu)
    const copy = menu.getByRole("menuitem", { name: "複製" })
    await copy.hover({ scroll: "none" })
    await expect(copy).toHaveAttribute("data-highlighted", "")
    expect(sameColor(await css(copy, "background-color"), await token(page, "--accent"))).toBe(true)
    await expectNoRing(copy)
    // キー操作に切り替えると枠が出る
    await page.keyboard.press("ArrowDown")
    await expectItemRing(page, menu.getByRole("menuitem", { name: "CSV で書き出す" }))
    // ポインターを動かすと、枠を消して背景色だけに戻る
    const del = menu.getByRole("menuitem", { name: "削除" })
    await del.hover({ scroll: "none" })
    await expect(del).toBeFocused()
    await expectNoRing(del)
    // 再びキーを押すと枠が出る。危険な操作でも枠は ring の色で、文字は 4.5:1 以上
    await page.keyboard.press("ArrowUp")
    await page.keyboard.press("ArrowDown")
    await expectItemRing(page, del)
    expect(await colorContrast(page, await css(del, "color"), await css(del, "background-color"))).toBeGreaterThanOrEqual(4.5)
  })

  test("dropdown menu: ring on every item kind, selection is shown separately", async ({ page, isMobile }) => {
    await open(page, "dropdown-menu")
    await openWithKeyboard(page, page.getByTestId("menu-view-trigger"))
    const view = page.getByTestId("menu-view")
    await settle(view)
    // RadioItem
    await expectItemRing(page, view.getByRole("menuitemradio", { name: "更新日の新しい順" }))
    await page.keyboard.press("ArrowDown")
    const byName = view.getByRole("menuitemradio", { name: "会社名の順" })
    await expectItemRing(page, byName)
    // 選択中（aria-checked と Check）の項目は、フォーカスがなければ枠を出さない
    const checkedRadio = view.getByRole("menuitemradio", { name: "更新日の新しい順" })
    await expect(checkedRadio).toHaveAttribute("aria-checked", "true")
    await expect(checkedRadio.locator("svg")).toBeVisible()
    await expectNoRing(checkedRadio)
    // CheckboxItem
    await page.keyboard.press("ArrowDown")
    const company = view.getByRole("menuitemcheckbox", { name: "会社名" })
    await expectItemRing(page, company)
    await expect(company).toHaveAttribute("aria-checked", "true")
    await page.keyboard.press("ArrowDown")
    await expectItemRing(page, view.getByRole("menuitemcheckbox", { name: "担当者" }))
    await expectNoRing(company)
    await page.keyboard.press("Escape")
    // SubmenuTrigger
    await openWithKeyboard(page, page.getByTestId("menu-inset-trigger"))
    const inset = page.getByTestId("menu-inset")
    await settle(inset)
    await page.keyboard.press("End")
    await expectItemRing(page, page.getByTestId("menu-sub-trigger"))
    if (!isMobile) {
      await page.keyboard.press("ArrowRight")
      await settle(page.getByTestId("menu-sub"))
      await expectItemRing(page, page.getByTestId("menu-sub").getByRole("menuitem").first())
      // サブメニューを開いたトリガーは accent の面で示し、枠は出さない
      await expectNoRing(page.getByTestId("menu-sub-trigger"))
    }
  })

  test("ring keeps contrast when a product sets --ring to the brand color", async ({ page }) => {
    await open(page, "dropdown-menu")
    for (const ring of ["#1e40af", "#6d28d9"]) {
      await page.evaluate((r) => document.documentElement.style.setProperty("--ring", r), ring)
      await openWithKeyboard(page, page.getByTestId("menu-actions-trigger"))
      const menu = page.getByTestId("menu-actions")
      await settle(menu)
      const item = menu.getByRole("menuitem", { name: "編集" })
      await expectItemRing(page, item)
      expect(await colorContrast(page, await css(item, "outline-color"), await token(page, "--popover"))).toBeGreaterThanOrEqual(3)
      await page.keyboard.press("Escape")
      await expect(menu).toBeHidden()
    }
  })

  test("select: ring stays visible at the scroll edges and differs from the selection", async ({ page }) => {
    await open(page, "select")
    const trigger = page.getByTestId("select-industry")
    await trigger.scrollIntoViewIfNeeded()
    await openWithKeyboard(page, trigger)
    const listbox = page.getByRole("listbox")
    await settle(page.locator("[data-slot=select-content]"))
    const count = await page.getByRole("option").count()
    // 先頭から末尾まで ↓ で移り、末尾から先頭まで ↑ で戻る。どの位置でも、フォーカスした選択肢の全体
    // （内側の枠を含む）がリストの表示範囲にあり、スクロールのボタンに隠れない。
    for (const key of ["ArrowDown", "ArrowUp"]) {
      for (let i = 0; i < count; i++) {
        if (i > 0) await page.keyboard.press(key)
        const item = focused(page)
        await expect(item).toHaveRole("option")
        await expect
          .poll(() =>
            item.evaluate((el) => {
              const list = el.closest("[role=listbox]")!.getBoundingClientRect()
              const r = el.getBoundingClientRect()
              const inside = r.top >= list.top - 0.5 && r.bottom <= list.bottom + 0.5
              const covered = Array.from(document.querySelectorAll("[data-slot^=select-scroll-]")).some((a) => {
                const b = a.getBoundingClientRect()
                return b.height > 0 && b.bottom > r.top + 0.5 && b.top < r.bottom - 0.5
              })
              return inside && !covered
            })
          , { message: `${key} ${i}` })
          .toBe(true)
        await expectItemRing(page, item)
      }
    }
    // 選択する。開き直すと、選択中の選択肢は Check で示し、フォーカスが移った別の選択肢にだけ枠を出す
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Enter")
    await expect(listbox).toBeHidden()
    await page.keyboard.press("Enter")
    await settle(page.locator("[data-slot=select-content]"))
    const selected = page.getByRole("option", { selected: true })
    await expectItemRing(page, selected)
    await page.keyboard.press("ArrowDown")
    await expectNoRing(selected)
    await expect(selected.locator("[data-slot=select-item-indicator] svg")).toBeVisible()
    await expectItemRing(page, focused(page))
  })

  test("select: pointer hover shows no ring", async ({ page, isMobile }) => {
    test.skip(isMobile, "pointer hover")
    await open(page, "select")
    const trigger = page.getByTestId("select-industry")
    await trigger.click()
    await settle(page.locator("[data-slot=select-content]"))
    const option = page.getByRole("option", { name: "漁業" })
    await option.hover()
    await expect(option).toHaveAttribute("data-highlighted", "")
    await expectNoRing(option)
    await page.keyboard.press("ArrowDown")
    await expectItemRing(page, focused(page))
  })
})

test.describe("Sheet mode and modal", { tag: "@webkit" }, () => {
  async function choose(page: Page, testId: string, name: string) {
    await page.getByTestId(testId).click()
    await page.getByRole("option", { name, exact: true }).click({ scroll: "none" })
    await expect(page.getByRole("listbox")).toBeHidden()
  }

  const combos = [
    { mode: "edit", modal: "指定しない", expected: "true" },
    { mode: "view", modal: "指定しない", expected: "false" },
    { mode: "view", modal: "true", expected: "true" },
    { mode: "edit", modal: "false", expected: "false" },
    { mode: "edit", modal: '"trap-focus"', expected: "trap-focus" },
  ] as const

  for (const c of combos) {
    test(`mode=${c.mode}, modal=${c.modal}: backdrop, background, scroll and focus follow modal=${c.expected}`, async ({ page, isMobile }) => {
      await open(page, "sheet")
      await choose(page, "sheet-matrix-mode", c.mode)
      await choose(page, "sheet-matrix-modal", c.modal)
      const behind = page.getByTestId("sheet-matrix-behind")
      await behind.scrollIntoViewIfNeeded()
      await page.getByTestId("sheet-matrix-trigger").click()
      const sheet = page.getByTestId("sheet-matrix")
      await settle(sheet)
      await expect(sheet).toHaveAttribute("data-mode", c.mode)
      await expect(sheet).toHaveAttribute("data-modal", c.expected)
      // 背景を暗くするのは、実際のモーダル性が true のときだけ
      await expect(page.locator("[data-slot=sheet-overlay]")).toHaveCount(c.expected === "true" ? 1 : 0)
      // 背景の操作：true のときだけ止める（モバイルは Sheet が画面全体を覆うため確かめない）
      if (!isMobile) {
        const bb = await box(behind)
        expect(await hitInside(page, bb.x + 4, bb.y + bb.height / 2, behind)).toBe(c.expected !== "true")
        // 背景のスクロール：true のときだけ止める
        const before = await page.evaluate(() => window.scrollY)
        await page.mouse.move(100, 400)
        await page.mouse.wheel(0, 300)
        await page.waitForTimeout(200)
        const after = await page.evaluate(() => window.scrollY)
        if (c.expected === "true") expect(after).toBe(before)
        else expect(after).not.toBe(before)
      }
      // フォーカス：false のときだけ Sheet の外に出られる
      await page.getByTestId("sheet-matrix-input").focus()
      if (c.expected === "false") {
        let left = false
        for (let i = 0; i < 8 && !left; i++) {
          await page.keyboard.press("Tab")
          await page.waitForTimeout(30)
          left = !(await containsFocus(sheet))
        }
        expect(left).toBe(true)
      } else {
        await tabInside(page, sheet, 6)
      }
      // 外側のクリック：true のときだけ閉じる（背景を操作できる間は、背景を押しても閉じない）
      await clickOutside(page)
      await page.waitForTimeout(300)
      if (c.expected === "true") await expect(sheet).toBeHidden()
      else await expect(sheet).toBeVisible()
    })
  }

  test("switching an open sheet between view and edit updates backdrop, background and focus", async ({ page, isMobile }) => {
    test.skip(isMobile, "the sheet covers the whole screen on mobile")
    await open(page, "sheet")
    await page.getByTestId("sheet-row-C-0012").click()
    const sheet = page.getByTestId("sheet-customer")
    await settle(sheet)
    const row2 = page.getByTestId("sheet-row-C-0015")
    for (const round of [1, 2]) {
      // 閲覧（スクロールできる間）に、背景の行を画面の中に入れる
      await pointInView(page, row2)
      // 閲覧 → 編集
      await page.getByTestId("sheet-edit").click()
      await expect(sheet).toHaveAttribute("data-modal", "true")
      await expect(page.locator("[data-slot=sheet-overlay]")).toHaveCount(1)
      const p = await pointInView(page, row2, { scroll: false })
      expect(await hitInside(page, p.x, p.y, row2), `round ${round}`).toBe(false)
      await tabInside(page, sheet, 4)
      // 編集 → 閲覧（変更なしでキャンセル）
      await page.getByTestId("sheet-cancel").click()
      await expect(sheet).toHaveAttribute("data-modal", "false")
      await expect(page.locator("[data-slot=sheet-overlay]")).toHaveCount(0)
      const p2 = await pointInView(page, row2, { scroll: false })
      expect(await hitInside(page, p2.x, p2.y, row2)).toBe(true)
      // 背景の要素への aria-hidden、スクロールの固定が外れている
      expect(await page.locator("#root").getAttribute("aria-hidden")).toBeNull()
      const before = await page.evaluate(() => window.scrollY)
      await page.mouse.move(100, 600)
      await page.mouse.wheel(0, 200)
      await expect.poll(() => page.evaluate(() => window.scrollY)).not.toBe(before)
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    // 閲覧に戻った後は、別の行を選ぶと表示が切り替わる
    await row2.click()
    await expect(sheet).toHaveAccessibleName("佐藤製作所")
    await expect(row2).toBeFocused()
  })
})

test.describe("unsaved changes", { tag: "@webkit" }, () => {
  test("without onDiscardRequest: outside click is ignored, explicit closes still close", async ({ page }) => {
    await open(page, "dialog")
    const trigger = page.getByTestId("dialog-noconfirm-trigger")
    const popup = page.getByTestId("dialog-noconfirm")
    for (const close of ["Escape", "button"] as const) {
      await trigger.click()
      await settle(popup)
      await page.getByTestId("dialog-noconfirm-field").fill("来週電話する")
      await clickOutside(page)
      await page.waitForTimeout(300)
      await expect(popup).toBeVisible()
      if (close === "Escape") await page.keyboard.press("Escape")
      else await popup.getByRole("button", { name: "閉じる" }).first().click()
      await expect(popup).toBeHidden()
      await expect(page.locator("[role=alertdialog]")).toHaveCount(0)
    }
  })

  test("while saving, close requests are ignored; the product closes it after saving", async ({ page }) => {
    // 製品の保存は 800ms のタイマーで終わる。保存中の確認（閉じる操作が無視される、キャンセルが無効）を終えるまで、
    // ページの時計（page.clock）を止めて保存を進めない。確認の速さが 800ms に収まることを前提にしない。
    // 時計は文書を開く前に入れる（開いた後に入れると、performance.now の値が途中で入れ替わる）。止める時刻は、入れた時刻から
    // test の期限（30 秒）より後にする。実時間で進む時計が、止める前にその時刻を過ぎることはない。
    const clockStart = new Date("2026-11-02T09:00:00+09:00").getTime()
    await page.clock.install({ time: clockStart })
    await open(page, "dialog")
    await page.getByTestId("dialog-dirty-trigger").click()
    const popup = page.getByTestId("dialog-dirty")
    await settle(popup)
    await page.getByTestId("dialog-dirty-name").fill("山田商事株式会社")
    await page.clock.pauseAt(clockStart + 60_000)
    await page.getByTestId("dialog-dirty-save").click()
    await expect(page.getByTestId("dialog-dirty-save")).toHaveAttribute("aria-busy", "true")
    await page.keyboard.press("Escape")
    await popup.locator("[data-slot=dialog-close-button]").click()
    // 閉じる要求の後にタイマーで予定された処理も実行する。保存の 800ms より短い 400ms だけ時計を進める（保存は終わらない）
    await page.clock.runFor(400)
    await expect(popup).toBeVisible()
    // 時計を止めている間は、閉じる動きが終わらない（閉じ始めた Dialog も表示されたまま残る）。開いた状態のままであることを確かめる
    await expect(popup).toHaveAttribute("data-open")
    await expect(page.getByTestId("dialog-discard")).toHaveCount(0)
    await expect(popup.getByRole("button", { name: "キャンセル" })).toBeDisabled()
    // 時計を進めて保存を終わらせる。保存が終わると、製品が open を false にして閉じる
    await page.clock.resume()
    await expect(popup).toBeHidden()
    await expect(page.getByTestId("dialog-dirty-status")).toHaveText("会社情報を保存しました")
  })

  test("repeated close requests open a single confirmation", async ({ page }) => {
    await open(page, "dialog")
    await page.getByTestId("dialog-dirty-trigger").click()
    const popup = page.getByTestId("dialog-dirty")
    await settle(popup)
    await page.getByTestId("dialog-dirty-name").fill("x")
    const close = popup.locator("[data-slot=dialog-close-button]")
    // 閉じるボタンを続けて押しても、確認は 1 つだけ開く（2 回目は確認の背景に当たる）
    await close.click()
    await close.click({ force: true })
    await expect(page.locator("[role=alertdialog]")).toHaveCount(1)
    await page.waitForTimeout(300)
    await expect(page.locator("[role=alertdialog]")).toHaveCount(1)
    // Escape は確認だけを閉じる。もう一度 Escape を押すと、確認が 1 つだけ開く
    await page.keyboard.press("Escape")
    await expect(page.locator("[role=alertdialog]")).toHaveCount(0)
    await expect(popup).toBeVisible()
    await page.keyboard.press("Escape")
    await page.keyboard.press("Escape")
    await expect(popup).toBeVisible()
    await page.getByTestId("dialog-dirty-name").focus()
    await page.keyboard.press("Escape")
    await expect(page.locator("[role=alertdialog]")).toHaveCount(1)
  })
})

test.describe("focus guards", { tag: "@webkit" }, () => {
  test("a dialog with one control keeps focus on it with Tab and Shift+Tab", async ({ page }) => {
    await open(page, "dialog")
    const trigger = page.getByTestId("dialog-single-trigger")
    await openWithKeyboard(page, trigger)
    const popup = page.getByTestId("dialog-single")
    await settle(popup)
    const close = popup.getByRole("button", { name: "閉じる" })
    await expect(close).toBeFocused()
    await tabInside(page, popup, 4)
    await expect(close).toBeFocused()
    await tabInside(page, popup, 4, "Shift+Tab")
    await expect(close).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test("nested alert dialog traps focus; closing returns focus inside the dialog", async ({ page }) => {
    await open(page, "dialog")
    await page.getByTestId("dialog-dirty-trigger").click()
    const popup = page.getByTestId("dialog-dirty")
    await settle(popup)
    const name = page.getByTestId("dialog-dirty-name")
    await name.fill("x")
    await page.keyboard.press("Escape")
    const alert = page.getByTestId("dialog-discard")
    await settle(alert)
    await tabInside(page, alert, 5)
    await tabInside(page, alert, 5, "Shift+Tab")
    await page.keyboard.press("Escape")
    await expect(alert).toBeHidden()
    await expect(name).toBeFocused()
    await tabInside(page, popup, 6)
  })

  test("continuous Tab at key-repeat speed (30ms) does not reach the page behind", async ({ page }) => {
    await open(page, "drawer")
    await openWithKeyboard(page, page.getByTestId("drawer-share-trigger"))
    const popup = page.getByTestId("drawer-share")
    await settle(popup)
    await recordFocusWithOrder(page)
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press("Tab")
      await page.waitForTimeout(30)
    }
    await expect.poll(() => containsFocus(popup)).toBe(true)
    expect(await focusLeaks(popup)).toEqual([])
  })
  test.afterEach(async ({ page }, info) => saveFocusOrderOnFailure(page, info)) // 非出荷の診断：:1466 の失敗の後だけ保存する（overlays-focus-order-diagnostic.ts）
})

// Toast を押した後のフォーカス（Components 全体の統合検品）。
// モーダルの表示中に Toast を押しても、フォーカスがモーダルの外（<body>、背後の aria-hidden の要素）へ逸脱しない。
// ポインターでは Toast がフォーカスを奪わない。キーボードでは F6 で通知の領域へ移り、閉じた後は Base UI が元の要素へ戻す。
test.describe("toast focus with overlays", { tag: "@webkit" }, () => {
  const toaster = (page: Page) => page.locator("[data-slot=toaster]")
  const firstToast = (page: Page) => page.locator("[data-slot=toast]").first()

  // フォーカスが container の中（フォーカスガード以外）にあり、<body> や隠れた要素にないこと
  async function expectFocusIn(container: Locator) {
    await expect
      .poll(() =>
        container.evaluate((root) => {
          const a = document.activeElement
          if (!a || a === document.body) return "body"
          if (!root.contains(a)) return `outside:${a.tagName}`
          if (a.closest("[aria-hidden=true]")) return "aria-hidden"
          return "inside"
        })
      )
      .toBe("inside")
  }

  // Tab を押してもフォーカスが container の中を循環し、背後に漏れない
  async function expectTrapped(page: Page, container: Locator) {
    await recordFocus(page)
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab")
      await expect
        .poll(() =>
          container.evaluate((root) => root.contains(document.activeElement) && !document.activeElement!.hasAttribute("data-base-ui-focus-guard"))
        )
        .toBe(true)
    }
    expect(await focusLeaks(container)).toEqual([])
  }

  // キーボード：F6 で通知の領域へ移り、Tab で目的のボタンへ進み、Enter で押す
  async function pressInToastByKeyboard(page: Page, slot: "toast-close" | "toast-action") {
    await page.keyboard.press("F6")
    await expect.poll(() => toaster(page).evaluate((el) => el.contains(document.activeElement))).toBe(true)
    const target = firstToast(page).locator(slot === "toast-close" ? "[data-slot=toast-close]" : "button:not([data-slot=toast-close])")
    for (let i = 0; i < 6 && !(await isFocused(target)); i++) await page.keyboard.press("Tab")
    await expect(target).toBeFocused()
    await page.keyboard.press("Enter")
  }

  type Scenario = { name: string; modal: boolean; setup: (page: Page) => Promise<Locator> }
  const scenarios: Scenario[] = [
    {
      name: "dialog",
      modal: true,
      setup: async (page) => {
        await open(page, "dialog")
        await page.getByTestId("dialog-combo-trigger").click()
        const popup = page.getByTestId("dialog-combo")
        await settle(popup)
        await page.getByTestId("dialog-combo-copy").click()
        return popup
      },
    },
    {
      name: "nested alert dialog",
      modal: true,
      setup: async (page) => {
        await open(page, "dialog")
        await page.getByTestId("dialog-dirty-trigger").click()
        const popup = page.getByTestId("dialog-dirty")
        await settle(popup)
        await page.getByTestId("dialog-dirty-name").fill("x")
        await page.getByTestId("dialog-dirty-draft").click()
        await expect(firstToast(page)).toBeVisible()
        await page.getByTestId("dialog-dirty-name").focus()
        await page.keyboard.press("Escape")
        const alert = page.getByTestId("dialog-discard")
        await settle(alert)
        return alert
      },
    },
    {
      name: "drawer",
      modal: true,
      setup: async (page) => {
        await open(page, "drawer")
        await page.getByTestId("drawer-note-trigger").click()
        const popup = page.getByTestId("drawer-note")
        await settle(popup)
        await page.getByTestId("drawer-note-field").fill("来週に連絡する")
        await page.getByTestId("drawer-note-draft").click()
        return popup
      },
    },
    {
      name: "sheet (view, non-modal)",
      modal: false,
      setup: async (page) => {
        await open(page, "sheet")
        await page.getByTestId("sheet-row-C-0012").click()
        const sheet = page.getByTestId("sheet-customer")
        await settle(sheet)
        await page.getByTestId("sheet-actions-trigger").click()
        await page.getByTestId("sheet-actions").getByRole("menuitem", { name: "複製" }).click({ scroll: "none" })
        // メニューが閉じ、フォーカスがメニューのトリガーへ戻り終わってから次へ進む
        await expect(page.getByTestId("sheet-actions")).toHaveCount(0)
        await expect(page.getByTestId("sheet-actions-trigger")).toBeFocused()
        return sheet
      },
    },
  ]

  for (const sc of scenarios) {
    test(`${sc.name}: closing the toast with the pointer keeps focus inside`, async ({ page, isMobile }) => {
      const container = await sc.setup(page)
      await expect(firstToast(page)).toBeVisible()
      const before = await page.evaluateHandle(() => document.activeElement)
      const close = firstToast(page).locator("[data-slot=toast-close]")
      await acceptsPointer(close)
      if (isMobile) await close.tap()
      else await close.click()
      await expect(page.locator("[data-slot=toast]")).toHaveCount(0)
      // ポインターで押しても、フォーカスは押す前の要素から動かない
      expect(await page.evaluate((b) => document.activeElement === b, before)).toBe(true)
      await expectFocusIn(container)
      if (sc.modal && !isMobile) await expectTrapped(page, container)
    })

    test(`${sc.name}: closing the toast with the keyboard (F6) returns focus inside`, async ({ page, isMobile }) => {
      test.skip(isMobile, "F6 と Tab はハードウェアキーボードの操作のため、デスクトップで確かめる")
      const container = await sc.setup(page)
      await expect(firstToast(page)).toBeVisible()
      const before = await page.evaluateHandle(() => document.activeElement)
      await pressInToastByKeyboard(page, "toast-close")
      await expect(page.locator("[data-slot=toast]")).toHaveCount(0)
      // Base UI は、通知を閉じた後に F6 を押す前の要素へフォーカスを戻す
      await expect.poll(() => page.evaluate((b) => document.activeElement === b, before)).toBe(true)
      await expectFocusIn(container)
      if (sc.modal) await expectTrapped(page, container)
    })
  }

  test("toast action with the pointer and with the keyboard: runs, and focus stays in the drawer", async ({ page, isMobile }) => {
    const drawer = scenarios.find((s) => s.name === "drawer")!
    const container = await drawer.setup(page)
    const action = firstToast(page).getByRole("button", { name: "元に戻す" })
    await acceptsPointer(action)
    if (isMobile) await action.tap()
    else await action.click()
    await expect(page.getByTestId("drawer-note-status")).toHaveText("下書きの保存を取り消しました")
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0)
    await expectFocusIn(container)
    if (isMobile) return
    await page.getByTestId("drawer-note-draft").click()
    await expect(firstToast(page)).toBeVisible()
    await pressInToastByKeyboard(page, "toast-action")
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0)
    await expectFocusIn(container)
    await expectTrapped(page, container)
  })
})

// Toast の mousedown のフォーカスの維持（12.5）。ボタン（本体、閉じる、操作）はフォーカスを移さない。
// 入力できる要素（input、textarea、select、contenteditable）は例外で、押すとフォーカスを移す（既存の設計の回帰の検品）。
// 検品用の画面：#/forms-checks?case=toast（preview/src/pages/forms-workflows/checks-page.tsx の ToastCase）
test.describe("toast focus: buttons keep focus, editable elements take it", { tag: "@webkit" }, () => {
  const toastOf = (page: Page, title: string) => page.locator("[data-slot=toast]", { hasText: title })
  const toastLog = async (page: Page) => JSON.parse((await page.getByTestId("toast-log").textContent()) ?? "[]") as string[]
  const editables = ["toast-input", "toast-textarea", "toast-select", "toast-editable"] as const

  test.beforeEach(async ({ page }) => {
    await page.goto("/#/forms-checks?case=toast")
    await expect(page.getByRole("heading", { level: 1 })).toContainText("toast")
  })

  test("without a modal: the toast body, close and action buttons keep focus; input, textarea, select and contenteditable take it", async ({ page }) => {
    const base = page.getByTestId("t-base")
    await page.getByTestId("t-plain").click()
    await base.click()
    await toastOf(page, "通常の通知").locator("[data-slot=toast-title]").click()
    await expect(base).toBeFocused()
    await toastOf(page, "通常の通知").locator("[data-slot=toast-close]").click()
    await expect(toastOf(page, "通常の通知")).toHaveCount(0)
    await expect(base).toBeFocused()

    await page.getByTestId("t-undo").click()
    await base.click()
    await toastOf(page, "アーカイブしました").getByRole("button", { name: "元に戻す" }).click()
    await expect.poll(() => toastLog(page)).toEqual(["t:undo"])
    await expect(base).toBeFocused()

    await page.getByTestId("t-fields").click()
    const toast = toastOf(page, "入力欄のある通知")
    await expect(toast).toBeVisible()
    for (const id of editables) {
      await base.click()
      await toast.getByTestId(id).click()
      await expect(toast.getByTestId(id)).toBeFocused()
    }
    await toast.getByTestId("toast-input").click()
    await page.keyboard.type("abc")
    await expect(toast.getByTestId("toast-input")).toHaveValue("abc")
    // Toast の本体の select-none（user-select: none）の下でも、複数行の入力欄と contenteditable に入力でき、
    // 押した位置にキャレットが置かれる（Chromium と WebKit。docs/web/components/toast.md の「入力できる要素と user-select」）
    await toast.getByTestId("toast-textarea").click()
    await page.keyboard.type("def")
    await expect(toast.getByTestId("toast-textarea")).toHaveValue("def")
    const editable = toast.getByTestId("toast-editable")
    const box = (await editable.boundingBox())!
    await base.click()
    await editable.click({ position: { x: 9, y: box.height / 2 } })
    await expect(editable).toBeFocused()
    await page.keyboard.type("Q")
    await expect(editable).toHaveText("Q編集できる")
  })

  test("with a modal open: toast buttons keep focus in the modal; editable elements in the toast take focus out of the modal", async ({ page }) => {
    await page.getByTestId("t-open-dialog").click()
    const dialog = page.getByTestId("t-dialog")
    await expect(dialog).toBeVisible()
    const inside = page.getByTestId("t-dialog-input")
    await page.getByTestId("td-undo").click()
    await inside.click()
    // Toast はモーダルの上にあり、押せる（クリックの位置の確認を省かない）
    await toastOf(page, "アーカイブしました").locator("[data-slot=toast-title]").click()
    await expect(inside).toBeFocused()
    await toastOf(page, "アーカイブしました").getByRole("button", { name: "元に戻す" }).click()
    await expect.poll(() => toastLog(page)).toEqual(["td:undo"])
    await expect(inside).toBeFocused()
    await expect(dialog).toBeVisible()
    // 閉じた通知が DOM から消えるまで待つ（閉じる動きの間は、残りの通知の位置が動く）
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0)

    await page.getByTestId("td-fields").click()
    const toast = toastOf(page, "入力欄のある通知")
    await expect(toast).toBeVisible()
    for (const id of editables) {
      await inside.click()
      await toast.getByTestId(id).click()
      // 入力できる要素は例外のため、フォーカスはモーダルの外（Toast の中）へ移る。
      // そのため、モーダルの表示中は Toast に入力欄を置かない（docs/web/components/toast.md）
      await expect(toast.getByTestId(id)).toBeFocused()
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(false)
    }
    await expect(dialog).toBeVisible()
  })

  test("keyboard: F6 moves to the toasts; Tab reaches the buttons and the input; Enter runs the action; Space closes", async ({ page, isMobile }) => {
    test.skip(isMobile, "F6 と Tab はハードウェアキーボードの操作のため、デスクトップで確かめる")
    const base = page.getByTestId("t-base")
    const tabTo = async (target: Locator) => {
      for (let i = 0; i < 8 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab")
      await expect(target).toBeFocused()
    }
    await page.getByTestId("t-undo").click()
    await base.click()
    await page.keyboard.press("F6")
    await expect.poll(() => page.locator("[data-slot=toaster]").evaluate((el) => el.contains(document.activeElement))).toBe(true)
    await tabTo(toastOf(page, "アーカイブしました").getByRole("button", { name: "元に戻す" }))
    await page.keyboard.press("Enter")
    await expect.poll(() => toastLog(page)).toEqual(["t:undo"])
    await expect(toastOf(page, "アーカイブしました")).toHaveCount(0)
    await expect.poll(() => base.evaluate((el) => el === document.activeElement)).toBe(true)

    await page.getByTestId("t-plain").click()
    await base.click()
    await page.keyboard.press("F6")
    await tabTo(toastOf(page, "通常の通知").locator("[data-slot=toast-close]"))
    await page.keyboard.press("Space")
    await expect(toastOf(page, "通常の通知")).toHaveCount(0)
    await expect.poll(() => base.evaluate((el) => el === document.activeElement)).toBe(true)

    await page.getByTestId("t-fields").click()
    await base.click()
    await page.keyboard.press("F6")
    const input = toastOf(page, "入力欄のある通知").getByTestId("toast-input")
    await tabTo(input)
    await page.keyboard.type("k")
    await expect(input).toHaveValue("k")
  })
})

test.describe("stacking with feedback components", { tag: "@webkit" }, () => {
  async function expectToastUsable(page: Page, behind: Locator) {
    const toast = page.locator("[data-slot=toast]").first()
    await expect(toast).toBeVisible()
    const tb = await box(toast)
    // Toast は Overlay の上にあり、押せる。支援技術から隠れない（aria-live の領域）
    expect(await hitInside(page, tb.x + tb.width / 2, tb.y + 12, toast)).toBe(true)
    expect(await toast.evaluate((el) => el.closest("[aria-hidden=true]") === null)).toBe(true)
    await expect(toast.locator("xpath=ancestor-or-self::*[@aria-live]").first()).toHaveAttribute("aria-live", "polite")
    // 閉じるボタンは Base UI の Toast の設計で aria-hidden のため、data-slot で取得する（Feedback の仕様）
    await clickAccepted(toast.locator("[data-slot=toast-close]"))
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0)
    await expect(behind).toBeVisible()
  }

  test("toast above a dialog: visible, clickable, announced; the dialog stays open", async ({ page }) => {
    await open(page, "dialog")
    await page.getByTestId("dialog-combo-trigger").click()
    const popup = page.getByTestId("dialog-combo")
    await settle(popup)
    await page.getByTestId("dialog-combo-copy").click()
    await expectToastUsable(page, popup)
  })

  test("toast above a sheet in view mode", async ({ page }) => {
    await open(page, "sheet")
    await page.getByTestId("sheet-row-C-0012").click()
    const sheet = page.getByTestId("sheet-customer")
    await settle(sheet)
    await page.getByTestId("sheet-actions-trigger").click()
    await page.getByTestId("sheet-actions").getByRole("menuitem", { name: "複製" }).click({ scroll: "none" })
    await expectToastUsable(page, sheet)
  })

  test("tooltip and popover in a dialog: above it, Escape closes the frontmost first", async ({ page, isMobile }) => {
    test.skip(isMobile, "Base UI の Tooltip はタッチ操作では開かない")
    await open(page, "dialog")
    const trigger = page.getByTestId("dialog-combo-trigger")
    await openWithKeyboard(page, trigger)
    const popup = page.getByTestId("dialog-combo")
    await settle(popup)
    // Tooltip（キーボードのフォーカスで開く）
    const copy = page.getByTestId("dialog-combo-copy")
    await tabInside(page, popup, 1)
    while (!(await isFocused(copy))) await tabInside(page, popup, 1)
    const tip = page.getByTestId("dialog-combo-tooltip")
    await expect(tip).toBeVisible()
    const tb = await box(tip)
    expect(await hitInside(page, tb.x + tb.width / 2, tb.y + tb.height / 2, tip)).toBe(true)
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
    await expect(popup).toBeVisible()
    await expect(copy).toBeFocused()
    // Popover
    const pt = page.getByTestId("dialog-combo-popover-trigger")
    await pt.focus()
    await page.keyboard.press("Enter")
    const pop = page.getByTestId("dialog-combo-popover")
    await settle(pop)
    const pb = await box(pop)
    expect(await hitInside(page, pb.x + pb.width / 2, pb.y + 8, pop)).toBe(true)
    await page.keyboard.press("Escape")
    await expect(pop).toBeHidden()
    await expect(popup).toBeVisible()
    await expect(pt).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test("after opening and closing several overlays, nothing is left behind", async ({ page }) => {
    await open(page, "dialog")
    await page.getByTestId("dialog-select-trigger").click()
    await settle(page.getByTestId("dialog-select"))
    await page.getByTestId("dialog-select-field").click()
    await page.getByRole("option", { name: "請求管理" }).click({ scroll: "none" })
    await expect(page.getByTestId("dialog-select-field")).toHaveText(/請求管理/)
    // 選択肢の一覧が閉じる動きの途中で Dialog を閉じると、Chromium が ResizeObserver の通知の持ち越しを
    // window の error として報告する（docs/web/components/overlays.md の「検品で記録している事象」）。
    // ここでは、一覧が閉じてから Escape を押す。
    await expect(page.getByRole("listbox")).toBeHidden()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("dialog-select")).toBeHidden()
    await page.getByTestId("dialog-dirty-trigger").click()
    await page.getByTestId("dialog-dirty-name").fill("x")
    await page.keyboard.press("Escape")
    await page.getByTestId("dialog-discard").getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("dialog-dirty")).toBeHidden()
    await open(page, "sheet")
    await page.getByTestId("sheet-row-C-0012").click()
    await settle(page.getByTestId("sheet-customer"))
    await page.getByTestId("sheet-actions-trigger").click()
    await settle(page.getByTestId("sheet-actions"))
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("sheet-actions")).toBeHidden()
    await page.getByTestId("sheet-customer").locator("[data-slot=sheet-close-button]").click()
    await expect(page.getByTestId("sheet-customer")).toBeHidden()
    await expect
      .poll(() =>
        page.evaluate(() => ({
          inert: document.querySelectorAll("[data-base-ui-inert]").length,
          hidden: document.querySelectorAll("#root[aria-hidden], body > [aria-hidden=true]").length,
          popups: document.querySelectorAll("[role=dialog],[role=alertdialog],[role=menu],[role=listbox]").length,
          overflow: [getComputedStyle(document.documentElement).overflow, getComputedStyle(document.body).overflow].join(","),
        }))
      )
      .toEqual({ inert: 0, hidden: 0, popups: 0, overflow: "visible,visible" })
    // 背景の要素を押せる
    const row = page.getByTestId("sheet-row-C-0015")
    const p = await pointInView(page, row)
    expect(await hitInside(page, p.x, p.y, row)).toBe(true)
  })

  test("floating elements (z-50) stay above modal surfaces (z-40)", async ({ page }) => {
    await open(page, "dialog")
    await page.getByTestId("dialog-select-trigger").click()
    await settle(page.getByTestId("dialog-select"))
    await page.getByTestId("dialog-select-field").click()
    await expect(page.getByRole("listbox")).toBeVisible()
    const z = await page.evaluate(() => ({
      modal: Array.from(document.querySelectorAll("[data-slot=dialog-overlay],[data-slot=dialog-viewport]")).map((el) => getComputedStyle(el).zIndex),
      floating: getComputedStyle(document.querySelector("[role=listbox]")!.closest("[data-side]")!.parentElement!).zIndex,
    }))
    expect(new Set(z.modal)).toEqual(new Set(["40"]))
    expect(z.floating).toBe("50")
  })
})

test.describe("AlertDialogMedia (compatibility)", { tag: "@webkit" }, () => {
  test("renders a 40px media above the title without changing the name or the safe focus", async ({ page }) => {
    await open(page, "alert-dialog")
    await openWithKeyboard(page, page.getByTestId("alert-media-trigger"))
    const popup = page.getByTestId("alert-media")
    await settle(popup)
    const media = page.getByTestId("alert-media-icon")
    const mb = await box(media)
    expect([mb.width, mb.height]).toEqual([40, 40])
    expect(mb.y).toBeLessThan((await box(popup.locator("[data-slot=alert-dialog-title]"))).y)
    await expect(popup).toHaveAccessibleName("山田商事を削除しますか？")
    await expect(popup.getByRole("button", { name: "キャンセル" })).toBeFocused()
  })

  test("a ref passed to AlertDialogContent does not disable the safe initial focus", async ({ page }) => {
    // プレビューの削除の確認は、AlertDialogContent に ref を渡している。開き終わった後、その ref が指す要素の
    // data-slot を画面に書き出す。製品の ref に要素が入り、かつキャンセルに初期フォーカスが当たることを確かめる。
    await open(page, "alert-dialog")
    await openWithKeyboard(page, page.getByTestId("alert-delete-trigger"))
    await expect(page.getByTestId("alert-delete").getByRole("button", { name: "キャンセル" })).toBeFocused()
    await expect(page.getByTestId("alert-delete-ref")).toHaveText("alert-dialog-content")
  })
})

// ---------------------------------------------------------------- v0.1 の残存課題の回帰テスト

// ポインターを重ねて Tooltip を開く。フォーカスは動かさない。
async function hoverTooltip(trigger: Locator, tooltip: Locator) {
  await trigger.hover()
  await expect(tooltip).toBeVisible()
}
const activeSlot = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement
    return `${a?.getAttribute("data-testid") ?? a?.getAttribute("data-slot") ?? a?.tagName}`
  })

test.describe("tooltip and Escape", { tag: "@webkit" }, () => {
  test.beforeEach(({ isMobile }) => test.skip(isMobile, "Base UI の Tooltip はタッチ操作では開かない"))

  test("dialog: Escape closes the hovered tooltip first, then the dialog; focus stays; no reopening", async ({ page }) => {
    await open(page, "dialog")
    const trigger = page.getByTestId("dialog-combo-trigger")
    await openWithKeyboard(page, trigger)
    const popup = page.getByTestId("dialog-combo")
    await settle(popup)
    const tip = page.getByTestId("dialog-combo-tooltip")
    const focusBefore = await activeSlot(page)
    await hoverTooltip(page.getByTestId("dialog-combo-copy"), tip)
    expect(await activeSlot(page)).toBe(focusBefore)
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
    await expect(popup).toBeVisible()
    expect(await activeSlot(page)).toBe(focusBefore)
    // ポインターを少し動かしても、閉じた Tooltip は再表示しない
    const cb = await box(page.getByTestId("dialog-combo-copy"))
    await page.mouse.move(cb.x + cb.width / 2 + 3, cb.y + cb.height / 2 + 2)
    await page.mouse.move(cb.x + cb.width / 2 - 3, cb.y + cb.height / 2 - 2)
    await page.waitForTimeout(1000)
    await expect(tip).toBeHidden()
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test("dialog: a tooltip opened by keyboard focus still closes alone", async ({ page }) => {
    await open(page, "dialog")
    await openWithKeyboard(page, page.getByTestId("dialog-combo-trigger"))
    const popup = page.getByTestId("dialog-combo")
    await settle(popup)
    const copy = page.getByTestId("dialog-combo-copy")
    while (!(await isFocused(copy))) await tabInside(page, popup, 1)
    const tip = page.getByTestId("dialog-combo-tooltip")
    await expect(tip).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
    await expect(popup).toBeVisible()
    await expect(copy).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
  })

  test("dialog with unsaved changes: 1st Escape closes the tooltip, 2nd opens the discard confirmation", async ({ page }) => {
    await open(page, "dialog")
    await page.getByTestId("dialog-dirty-trigger").click()
    const popup = page.getByTestId("dialog-dirty")
    await settle(popup)
    const name = page.getByTestId("dialog-dirty-name")
    await name.fill("山田商事株式会社")
    const tip = page.getByTestId("dialog-dirty-hint-tooltip")
    await hoverTooltip(page.getByTestId("dialog-dirty-hint"), tip)
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
    await expect(page.locator("[role=alertdialog]")).toHaveCount(0)
    await expect(name).toBeFocused()
    await page.keyboard.press("Escape")
    const alert = page.getByTestId("dialog-discard")
    await settle(alert)
    await expect(page.locator("[role=alertdialog]")).toHaveCount(1)
    // 続けて Escape：確認だけが閉じ、入力は残る
    await page.keyboard.press("Escape")
    await expect(alert).toBeHidden()
    await expect(popup).toBeVisible()
    await expect(name).toHaveValue("山田商事株式会社")
  })

  test("sheet: Escape closes the hovered tooltip first, then the sheet", async ({ page }) => {
    await open(page, "sheet")
    await page.getByTestId("sheet-row-C-0012").click()
    const sheet = page.getByTestId("sheet-customer")
    await settle(sheet)
    await sheet.locator("[data-slot=sheet-close-button]").focus()
    const tip = page.getByTestId("sheet-hint-tooltip")
    await hoverTooltip(page.getByTestId("sheet-hint"), tip)
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
    await expect(sheet).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
  })

  test("drawer: Escape closes the hovered tooltip first, then asks before discarding", async ({ page }) => {
    await open(page, "drawer")
    await page.getByTestId("drawer-note-trigger").click()
    const drawer = page.getByTestId("drawer-note")
    await settle(drawer)
    const field = page.getByTestId("drawer-note-field")
    await field.fill("来週電話する")
    const tip = page.getByTestId("drawer-note-hint-tooltip")
    await hoverTooltip(page.getByTestId("drawer-note-hint"), tip)
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
    await expect(drawer).toBeVisible()
    await expect(page.getByTestId("drawer-discard")).toHaveCount(0)
    await expect(field).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("drawer-discard")).toBeVisible()
  })
})

test.describe("stacking with nested overlays", { tag: "@webkit" }, () => {
  test("popover in a dialog stays behind an alert dialog opened from it and cannot be pressed", async ({ page }) => {
    await open(page, "dialog")
    await page.getByTestId("dialog-combo-trigger").click()
    await settle(page.getByTestId("dialog-combo"))
    await page.getByTestId("dialog-combo-popover-trigger").click()
    const pop = page.getByTestId("dialog-combo-popover")
    await settle(pop)
    await page.getByTestId("dialog-combo-remove").click()
    const alert = page.getByTestId("dialog-combo-alert")
    await settle(alert)
    // Popover は背後の層（z-40）に下がり、新しいモーダルの背面になる。支援技術からも隠れる
    const pb = await box(pop)
    expect(await hitInside(page, pb.x + pb.width / 2, pb.y + pb.height / 2, pop)).toBe(false)
    expect(await pop.evaluate((el) => el.closest("[aria-hidden=true]") !== null)).toBe(true)
    const ab = await box(alert)
    expect(await hitInside(page, ab.x + ab.width / 2, ab.y + 12, alert)).toBe(true)
    await expect(alert.getByRole("button", { name: "キャンセル" })).toBeFocused()
    // 確認を閉じると、Popover は元の層に戻る
    await page.keyboard.press("Escape")
    await expect(alert).toBeHidden()
    await expect(pop).toBeVisible()
    const pb2 = await box(pop)
    expect(await hitInside(page, pb2.x + pb2.width / 2, pb2.y + 8, pop)).toBe(true)
  })

  test("dropdown menu in a sheet: an alert dialog opened from an item is frontmost", async ({ page }) => {
    await open(page, "sheet")
    await page.getByTestId("sheet-row-C-0012").click()
    const sheet = page.getByTestId("sheet-customer")
    await settle(sheet)
    await page.getByTestId("sheet-actions-trigger").click()
    await settle(page.getByTestId("sheet-actions"))
    await page.getByTestId("sheet-actions").getByRole("menuitem", { name: "削除" }).click({ scroll: "none" })
    const alert = page.getByTestId("sheet-delete-alert")
    await settle(alert)
    await expect(page.getByTestId("sheet-actions")).toBeHidden()
    const close = sheet.locator("[data-slot=sheet-close-button]")
    const cb = await box(close)
    expect(await hitInside(page, cb.x + cb.width / 2, cb.y + cb.height / 2, close)).toBe(false)
    await page.keyboard.press("Escape")
    await expect(alert).toBeHidden()
    await expect(sheet).toBeVisible()
  })

  test("a tooltip of the overlay behind does not stay above a new modal", async ({ page, isMobile }) => {
    test.skip(isMobile, "Base UI の Tooltip はタッチ操作では開かない")
    await open(page, "dialog")
    await page.getByTestId("dialog-dirty-trigger").click()
    const popup = page.getByTestId("dialog-dirty")
    await settle(popup)
    await page.getByTestId("dialog-dirty-name").fill("x")
    const tip = page.getByTestId("dialog-dirty-hint-tooltip")
    await hoverTooltip(page.getByTestId("dialog-dirty-hint"), tip)
    // ポインターは Tooltip のトリガーの上のまま、キーで破棄の確認を開く
    await popup.getByRole("button", { name: "キャンセル" }).focus()
    await page.keyboard.press("Enter")
    const alert = page.getByTestId("dialog-discard")
    await settle(alert)
    // 表示の有無と前面にあるかを、同じ時点で判定する（Tooltip は閉じる途中で消えることがある）
    const state = () =>
      page.evaluate(() => {
        const el = document.querySelector("[data-testid=dialog-dirty-hint-tooltip]")
        if (!el) return "hidden"
        const r = el.getBoundingClientRect()
        if (r.width === 0 || r.height === 0) return "hidden"
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ? "above" : "behind"
      })
    await expect.poll(state).not.toBe("above")
    await page.waitForTimeout(300)
    expect(await state()).not.toBe("above")
  })

  test("select in a dialog closes before the discard confirmation opens", async ({ page, isMobile }) => {
    test.skip(isMobile, "the sheet covers the whole screen on mobile")
    await open(page, "sheet")
    await page.getByTestId("sheet-row-C-0012").click()
    const sheet = page.getByTestId("sheet-customer")
    await settle(sheet)
    await page.getByTestId("sheet-edit").click()
    // 一覧を開く操作と候補を選ぶ操作の間、Sheet の背後の文書が動かないことを確かめる（一覧を開く前に読む）
    const scrollTop = () => page.evaluate(() => document.scrollingElement!.scrollTop)
    const scrolledBefore = await scrollTop()
    await sheet.getByRole("combobox").click()
    // 候補は scroll させずに押す。Playwright は押す操作をやり直すと、2 回目から 4 回目の試行で、候補が見えていても候補へ
    // scrollIntoView を実行する（block は順に end、center、start。その後も 4 回ごとに繰り返す）。
    // Sheet が scroll を止めていても、この呼び出しは背後の文書を動かし、文書の座標で置く候補の一覧も一緒に動く。一覧は次のフレームで
    // トリガーの下へ戻るため、押してから離すまでの間にフレームが入ると、離した位置が一覧の外になり、業種が変わらずに一覧が閉じる
    // （Quality run 49190892273 の [desktop]。文書の scrollTop は 621 から 892 に変わり、破棄の確認が出なかった。Issue #67）。
    await page.getByRole("option", { name: "情報通信業" }).click({ scroll: "none" })
    await expect(sheet.getByRole("combobox")).toContainText("情報通信業")
    // 一覧を開く操作と候補を選ぶ操作で、Sheet の背後の文書は動かない
    expect(await scrollTop()).toBe(scrolledBefore)
    await expect(page.getByRole("listbox")).toBeHidden()
    await page.getByTestId("sheet-cancel").click()
    const alert = page.getByTestId("sheet-discard")
    await settle(alert)
    await expect(page.getByRole("listbox")).toHaveCount(0)
    const ab = await box(alert)
    expect(await hitInside(page, ab.x + ab.width / 2, ab.y + 12, alert)).toBe(true)
    await expect(alert.getByRole("button", { name: "編集を続ける" })).toBeFocused()
  })

  test("a toast and a nested alert dialog at the same time", async ({ page }) => {
    await open(page, "dialog")
    await page.getByTestId("dialog-dirty-trigger").click()
    const popup = page.getByTestId("dialog-dirty")
    await settle(popup)
    await page.getByTestId("dialog-dirty-name").fill("x")
    await page.getByTestId("dialog-dirty-draft").click()
    const toast = page.locator("[data-slot=toast]").first()
    await expect(toast).toBeVisible()
    await page.getByTestId("dialog-dirty-name").focus()
    await page.keyboard.press("Escape")
    const alert = page.getByTestId("dialog-discard")
    await settle(alert)
    // Toast は通知の層（z-50）で前面に残り、押せる。確認は閉じない
    const tb = await box(toast)
    expect(await hitInside(page, tb.x + tb.width / 2, tb.y + 12, toast)).toBe(true)
    await toast.locator("[data-slot=toast-close]").click()
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0)
    await expect(alert).toBeVisible()
    // Escape は確認を閉じる
    await page.keyboard.press("Escape")
    await expect(alert).toBeHidden()
    await expect(popup).toBeVisible()
  })
})

test.describe("missing onDiscardRequest", { tag: "@webkit" }, () => {
  test("warns once in development and still closes with explicit close operations", async ({ page }) => {
    const warnings: string[] = []
    page.on("console", (m) => m.type() === "warning" && m.text().includes("[Flow Design]") && warnings.push(m.text()))
    await open(page, "dialog")
    // onDiscardRequest={null} と明示した場合は警告しない
    await page.getByTestId("dialog-noconfirm-trigger").click()
    await settle(page.getByTestId("dialog-noconfirm"))
    await page.getByTestId("dialog-noconfirm-field").fill("x")
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("dialog-noconfirm")).toBeHidden()
    expect(warnings).toEqual([])
    // 指定漏れの例
    await page.getByTestId("dialog-missing-trigger").click()
    const popup = page.getByTestId("dialog-missing")
    await settle(popup)
    await page.getByTestId("dialog-missing-field").fill("x")
    await page.getByTestId("dialog-missing-field").fill("xy")
    await expect.poll(() => warnings.length).toBe(1)
    expect(warnings[0]).toContain("Dialog: unsavedChanges が true ですが、onDiscardRequest が指定されていません")
    await clickOutside(page)
    await page.waitForTimeout(300)
    await expect(popup).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
    expect(warnings).toHaveLength(1)
  })
})

test.describe("screenshots", () => {
  test("capture", async ({ page }, info) => {
    test.setTimeout(180_000)
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    const shot = async (name: string) => {
      await page.waitForTimeout(350)
      await page.screenshot({ path: `${dir}/${name}.png` })
    }
    // 2 ページ目以降は hash だけの移動で、goto は新しいページの描画を待たずに終わる。open の h1 の待ちはどのページの h1 にも
    // 一致するため、前のページを撮りうる。撮る前に、そのページの h1 を名前で待つ
    for (const id of pages) {
      await open(page, id)
      await page.getByRole("heading", { level: 1, name: headings[id], exact: true }).waitFor()
      await page.screenshot({ path: `${dir}/${id}-page.png`, fullPage: true })
    }
    await open(page, "dialog")
    for (const size of ["sm", "default", "lg", "xl"]) {
      await page.getByTestId(`dialog-trigger-${size}`).click()
      await shot(`dialog-${size}`)
      await page.keyboard.press("Escape")
      await expect(page.getByTestId(`dialog-${size}`)).toBeHidden()
    }
    await page.getByTestId("dialog-long-trigger").click()
    await shot("dialog-long")
    await page.keyboard.press("Escape")
    await page.getByTestId("dialog-dirty-trigger").click()
    await page.getByTestId("dialog-dirty-name").fill("山田商事株式会社")
    await page.keyboard.press("Escape")
    await shot("dialog-discard")
    await page.getByTestId("dialog-discard").getByRole("button", { name: "変更を破棄" }).click()
    await expect(page.getByTestId("dialog-dirty")).toBeHidden()
    await page.getByTestId("dialog-select-trigger").click()
    await page.getByTestId("dialog-select-field").click()
    await shot("dialog-select")
    await open(page, "alert-dialog")
    await openWithKeyboard(page, page.getByTestId("alert-delete-trigger"))
    await shot("alert-dialog-delete")
    await open(page, "popover")
    await page.getByTestId("popover-filter-trigger").click()
    await shot("popover-filter")
    await page.keyboard.press("Escape")
    await page.getByTestId("popover-edge-right-trigger").click()
    await shot("popover-edge")
    await open(page, "dropdown-menu")
    await openWithKeyboard(page, page.getByTestId("menu-actions-trigger"))
    await page.keyboard.press("ArrowDown")
    await shot("dropdown-menu-actions")
    await page.keyboard.press("Escape")
    await page.getByTestId("menu-view-trigger").click()
    await shot("dropdown-menu-view")
    await open(page, "sheet")
    await page.getByTestId("sheet-row-C-0012").click()
    await settle(page.getByTestId("sheet-customer"))
    await shot("sheet-view")
    // モバイルでは Sheet が画面全体を覆うため、閉じてから別の顧客を選ぶ
    if (info.project.name.includes("mobile")) {
      await page.getByTestId("sheet-customer").locator("[data-slot=sheet-close-button]").click()
      await expect(page.getByTestId("sheet-customer")).toBeHidden()
    }
    await page.getByTestId("sheet-row-C-0021").click()
    await settle(page.getByTestId("sheet-customer"))
    await shot("sheet-view-switched")
    await page.getByTestId("sheet-edit").click()
    await page.getByTestId("sheet-field-name").fill("北海道グリーンファーム株式会社")
    await shot("sheet-edit")
    await page.getByTestId("sheet-cancel").click()
    await shot("sheet-edit-discard")
    // v0.1：キー操作のハイライト、Select の端、Dialog の上の Toast
    await open(page, "dropdown-menu")
    await openWithKeyboard(page, page.getByTestId("menu-view-trigger"))
    await settle(page.getByTestId("menu-view"))
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown")
    await shot("dropdown-menu-keyboard")
    await page.keyboard.press("Escape")
    await open(page, "select")
    await page.getByTestId("select-industry").scrollIntoViewIfNeeded()
    await openWithKeyboard(page, page.getByTestId("select-industry"))
    await settle(page.locator("[data-slot=select-content]"))
    for (let i = 0; i < 18; i++) await page.keyboard.press("ArrowDown")
    await shot("select-keyboard-end")
    await page.keyboard.press("Escape")
    await open(page, "dialog")
    await page.getByTestId("dialog-combo-trigger").click()
    await settle(page.getByTestId("dialog-combo"))
    await page.getByTestId("dialog-combo-copy").click()
    await shot("dialog-toast")
    await open(page, "drawer")
    await page.getByTestId("drawer-share-trigger").click()
    await shot("drawer-share")
    await page.keyboard.press("Escape")
    await page.getByTestId("drawer-long-trigger").click()
    await shot("drawer-long")
    await page.keyboard.press("Escape")
    await page.getByTestId("drawer-note-trigger").click()
    await shot("drawer-note")
  })
})

// Combobox と Multi Select の一覧を開いたまま、後からモーダルが開いた場合（Patterns Integration Review の OVL-3）。
// Select と Popover と同じく、一覧はモーダルの外側の層（z-40）に下がり、新しいモーダルの背面になって押せない。
// preview/src/ssr/overlay-stack-harness.tsx を開き、window.__ovl.openAlert() で Alert Dialog を開く（一覧の外を押さない）。
async function openStackHarness(page: Page) {
  await page.route("**/ssr.html", async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/overlay-stack-harness.tsx")
    await route.fulfill({ response: res, body })
  })
  await page.goto("/ssr.html")
  await page.waitForFunction(() => (window as unknown as { __ovlReady?: boolean }).__ovlReady === true)
  await settle(page.getByTestId("ovl-dialog"))
}

test.describe("stacking: combobox and multi select under a later modal", { tag: "@webkit" }, () => {
  const cases: { name: string; trigger: (page: Page) => Locator }[] = [
    { name: "combobox", trigger: (page) => page.getByTestId("ovl-combo") },
    { name: "multi select", trigger: (page) => page.getByTestId("ovl-dialog").locator("[data-slot=multi-select-trigger]") },
  ]
  for (const c of cases) {
    test(`${c.name}: the open list stays behind an alert dialog opened later and cannot be pressed`, async ({ page }) => {
      await openStackHarness(page)
      await c.trigger(page).click()
      const list = page.locator("[data-slot=combobox-content]")
      await settle(list)
      const lb = await box(list)
      // 開いた直後は、Dialog の前面にあり押せる
      expect(await hitInside(page, lb.x + lb.width / 2, lb.y + lb.height / 2, list)).toBe(true)
      await page.evaluate(() => (window as unknown as { __ovl: { openAlert: () => void } }).__ovl.openAlert())
      const alert = page.getByTestId("ovl-alert")
      await settle(alert)
      // 一覧は背後の層に下がる（Base UI がモーダルの外側の要素に付ける data-base-ui-inert の下にあり、z-40 になる）
      const lb2 = await box(list)
      expect(await hitInside(page, lb2.x + lb2.width / 2, lb2.y + lb2.height / 2, list)).toBe(false)
      expect(await list.evaluate((el) => el.closest("[data-base-ui-inert]") !== null)).toBe(true)
      const ab = await box(alert)
      expect(await hitInside(page, ab.x + ab.width / 2, ab.y + 12, alert)).toBe(true)
      await expect(alert.getByRole("button", { name: "キャンセル" })).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(alert).toBeHidden()
      await expect(page.getByTestId("ovl-dialog")).toBeVisible()
    })
  }
})

// Toast と Overlay の Footer の重なり（Patterns Integration Review の OVL-1、OVL-2）。
// 下から開く Drawer と、下・左右の Sheet の Footer の表示中は、Footer が --toast-offset-overlay を設定し、Toast を Footer の上に表示する。
// 閉じたら設定を外す。Toast の表示の範囲と横に重ならない Footer（デスクトップの左の Sheet）は対象にしない。
const overlayOffset = (page: Page) => page.evaluate(() => document.documentElement.style.getPropertyValue("--toast-offset-overlay"))
async function toastAboveFooter(page: Page, footer: Locator) {
  const toast = page.locator("[data-slot=toast]").first()
  await settle(toast)
  const tb = await box(toast)
  const fb = await box(footer)
  return tb.y + tb.height <= fb.y + 1
}

test.describe("toast above overlay footers", { tag: "@webkit" }, () => {
  for (const width of [390, 320]) {
    test(`drawer at ${width}px: an action toast does not cover the footer buttons; the offset is removed on close`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 })
      await open(page, "drawer")
      expect(await overlayOffset(page)).toBe("")
      await page.getByTestId("drawer-note-trigger").click()
      const drawer = page.getByTestId("drawer-note")
      await settle(drawer)
      await page.getByTestId("drawer-note-field").fill("来週に連絡する")
      await page.getByTestId("drawer-note-draft").click()
      const footer = drawer.locator("[data-slot=drawer-footer]")
      expect(await toastAboveFooter(page, footer)).toBe(true)
      // 操作つきの Toast が残っている間も、Footer の主要な操作を押せる
      const submit = footer.getByRole("button", { name: "メモを追加" })
      const sb = await box(submit)
      expect(await hitInside(page, sb.x + sb.width / 2, sb.y + sb.height / 2, submit)).toBe(true)
      await page.getByTestId("drawer-note-field").fill("")
      await footer.getByRole("button", { name: "キャンセル" }).click()
      await expect(drawer).toHaveCount(0)
      await expect.poll(() => overlayOffset(page)).toBe("")
    })
  }

  test("drawer: a result that completes inside the drawer is shown inside it, without a toast", async ({ page }) => {
    await open(page, "drawer")
    await page.getByTestId("drawer-resend-trigger").click()
    const drawer = page.getByTestId("drawer-resend")
    await settle(drawer)
    await page.getByTestId("drawer-resend-send").click()
    await expect(page.getByTestId("drawer-resend-status")).toHaveText("招待のメールを再送しました（模擬）。")
    await expect(drawer).toBeVisible()
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0)
  })

  async function openSheetHarness(page: Page, side: "right" | "left" | "bottom") {
    await page.route("**/ssr.html?view=sheet", async (route) => {
      const res = await route.fetch()
      const body = (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/overlay-stack-harness.tsx")
      await route.fulfill({ response: res, body })
    })
    await page.goto("/ssr.html?view=sheet")
    await page.waitForFunction(() => (window as unknown as { __ovlReady?: boolean }).__ovlReady === true)
    await page.evaluate((s) => (window as unknown as { __ovl: { openSheet: (s: string) => void } }).__ovl.openSheet(s), side)
    const sheet = page.getByTestId("ovl-sheet")
    await settle(sheet)
    await page.evaluate(() => (window as unknown as { __ovl: { toast: () => void } }).__ovl.toast())
    return sheet
  }

  for (const side of ["right", "bottom"] as const) {
    test(`${side} sheet: an action toast does not cover the save button in the footer; the offset is removed on close`, async ({ page }) => {
      const sheet = await openSheetHarness(page, side)
      const footer = page.getByTestId("ovl-sheet-footer")
      expect(await toastAboveFooter(page, footer)).toBe(true)
      const save = page.getByTestId("ovl-sheet-save")
      const sb = await box(save)
      expect(await hitInside(page, sb.x + sb.width / 2, sb.y + sb.height / 2, save)).toBe(true)
      await page.evaluate(() => (window as unknown as { __ovl: { closeSheet: () => void } }).__ovl.closeSheet())
      await expect(sheet).toHaveCount(0)
      await expect.poll(() => overlayOffset(page)).toBe("")
    })
  }

  test("left sheet on a wide screen does not move the toast (they do not overlap)", async ({ page, isMobile }) => {
    test.skip(isMobile, "狭い画面では Toast が下の全幅に表示され、左の Sheet とも重なる")
    await openSheetHarness(page, "left")
    await expect(page.locator("[data-slot=toast]").first()).toBeVisible()
    expect(await overlayOffset(page)).toBe("")
  })
})

// 最小の幅が rem のため、文字を 200% にすると、最小の幅が画面の幅を超えた（右の外に出た長さ：390px の画面で Dropdown Menu は 2px、Combobox は 130px。320px の画面で 72px と 200px）
test.describe("menus with 200% text", { tag: "@webkit" }, () => {
  for (const [id, trigger, popup] of [
    ["dropdown-menu", "[data-slot=dropdown-menu-trigger]", "[data-slot=dropdown-menu-content]"],
    ["combobox", "[data-slot=combobox-trigger]", "[data-slot=combobox-content]"],
    // Select は、320px の画面で 69px 外に出た（390px では収まっていた）
    ["select", "[data-slot=select-trigger]", "[data-slot=select-content]"],
  ] as const)
    for (const width of [390, 320])
      test(`${id}: the menu stays inside a ${width} px window`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await open(page, id)
        await page.evaluate(() => { document.documentElement.style.fontSize = "200%" })
        await page.locator(`main ${trigger}`).first().click()
        const menu = page.locator(popup)
        await openedOverlay(menu)
        expect(await menuOverflow(menu)).toEqual({ left: 0, right: 0, inside: 0 })
      })

  // 切れ目のない長い語（メールアドレスなど。ハイフンは、ブラウザがそこで折り返すため使わない）。修正の前は、折り返さず、メニューの右の端で切れた
  const address = "hanakosatointernationalsalesdepartmentexamplecorporationtokyo@example.com"
  for (const width of [320, 768])
    for (const [name, id, openMenu] of [
      ["Dropdown Menu", "dropdown-menu", async (page: Page) => {
        await page.getByTestId("menu-inset-trigger").click()
        return page.getByTestId("menu-inset")
      }],
      ["the submenu", "dropdown-menu", async (page: Page) => {
        await page.getByTestId("menu-inset-trigger").click()
        await openedOverlay(page.getByTestId("menu-inset"))
        await page.getByTestId("menu-sub-trigger").focus()
        await page.keyboard.press("ArrowRight")
        return page.getByTestId("menu-sub")
      }],
      ["Combobox", "combobox", async (page: Page) => {
        await page.getByTestId("combobox-pref").click()
        return page.getByTestId("combobox-pref-content")
      }],
      ["the status of Combobox", "combobox", async (page: Page) => {
        await page.getByTestId("combobox-loading").click()
        await openedOverlay(page.locator("[data-slot=combobox-content]"))
        await page.keyboard.type("a")
        await expect(page.locator("[data-slot=combobox-status]")).toContainText("検索しています")
        return page.locator("[data-slot=combobox-content]")
      }],
      ["Multi Select", "multi-select", async (page: Page) => {
        await page.locator("main [data-slot=multi-select-trigger]").first().click()
        return page.locator("[data-slot=combobox-content]")
      }],
    ] as const)
      test(`${name}: a long word without a break is not cut in a ${width} px window`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await open(page, id)
        await page.evaluate(() => { document.documentElement.style.fontSize = "200%" })
        const menu = await openMenu(page)
        await openedOverlay(menu)
        // 最初の項目（一覧の前に状態の文がある場合は、その文）の文字を、長い語に置き換える（アイコン、選択の印、ショートカットは残す）
        const item = menu.locator("[role=menuitem], [role=option], [data-slot=combobox-status][data-status=loading]").first()
        await item.evaluate((e, address) => {
          const texts = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
          texts.nextNode()!.nodeValue = address
        }, address)
        await expect(item).toContainText(address)
        // メニューは文字を替えた時点で広がり、Base UI は次のフレームで置き直す（その前に測ると、短い文字の位置のままで、右の外に出ている）。
        // 外に出たまま止まったメニューも、位置が変わらなくなった後に測るので、下の確認で失敗する
        await settledBox(menu)
        expect(await menuTextCut(menu)).toBe(0)
        expect(await menuOverflow(menu)).toEqual({ left: 0, right: 0, inside: 0 })
        // ショートカットは 1 行のまま
        for (const shortcut of await menu.locator("[data-slot=dropdown-menu-shortcut]").all()) expect(await shortcut.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getClientRects().length })).toBe(1)
      })

  // 閉じた欄の値。修正の前は、折り返さず、開閉のアイコンに重なって欄の外へ出た
  for (const width of [320, 390])
    test(`Select: a long word without a break stays inside the closed field and beside the icon in a ${width} px window`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await open(page, "select")
      const field = page.getByTestId("select-plan")
      const height = (await box(field)).height
      const gap = await field.evaluate((e, address) => {
        const value = e.querySelector("[data-slot=select-value]")!
        value.textContent = address
        const range = document.createRange()
        range.selectNodeContents(value)
        return e.querySelector("[data-slot=select-icon]")!.getBoundingClientRect().left - Math.max(...[...range.getClientRects()].map((r) => r.right))
      }, address)
      expect(gap, "space between the text and the icon").toBeGreaterThanOrEqual(0)
      // 文字は省かず、欄が行の分だけ高くなる
      expect((await box(field)).height).toBeGreaterThan(height)
      expect(await menuOverflow(field)).toEqual({ left: 0, right: 0, inside: 0 })
    })

  // Combobox の閉じた欄。修正の前は、文字が欄より 335px（320px の画面）広く、開閉のアイコンに重なった
  for (const [width, text] of [[320, "100%"], [390, "100%"], [390, "200%"], [1440, "200%"]] as const)
    test(`Combobox: a long word without a break stays inside the closed field and beside the icon in a ${width} px window with ${text} text`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await open(page, "combobox")
      await page.evaluate((text) => { document.documentElement.style.fontSize = text }, text)
      const field = page.getByTestId("combobox-pref")
      const { width: fieldWidth } = await box(field)
      const lines = await field.evaluate((e, address) => {
        const value = e.querySelector("[data-slot=combobox-value]")!
        value.textContent = `${address} ${address} ${address}`
        const range = document.createRange()
        range.selectNodeContents(value)
        const rects = [...range.getClientRects()]
        const icon = e.querySelector("[data-slot=combobox-icon]")!.getBoundingClientRect()
        const inside = e.getBoundingClientRect()
        return { gap: icon.left - Math.max(...rects.map((r) => r.right)), above: Math.min(...rects.map((r) => r.top)) - inside.top, below: inside.bottom - Math.max(...rects.map((r) => r.bottom)), count: new Set(rects.map((r) => Math.round(r.top))).size, height: Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top)), field: inside.height }
      }, address)
      expect(lines.gap, "space between the text and the icon").toBeGreaterThanOrEqual(0)
      // 文字は省かず、欄が行の分だけ高くなる。幅は変わらない
      expect(lines.count).toBeGreaterThan(1)
      expect(lines.above).toBeGreaterThan(0)
      expect(lines.below).toBeGreaterThan(0)
      expect(lines.field).toBeGreaterThan(lines.height)
      expect((await box(field)).width).toBe(fieldWidth)
      expect(await menuOverflow(field)).toEqual({ left: 0, right: 0, inside: 0 })
    })

  // Select は、100% の文字でも同じ語が切れた（390px の画面で 269px）。選択肢とグループの名前の両方を確かめる
  for (const width of [320, 390])
    test(`Select: a long word without a break is not cut in a ${width} px window`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await open(page, "select")
      await page.getByRole("combobox", { name: "担当部署" }).click()
      const menu = page.locator("[data-slot=select-content]")
      await openedOverlay(menu)
      for (const part of ["select-item", "select-label"]) {
        const text = menu.locator(`[data-slot=${part}]`).first()
        await text.evaluate((e, address) => {
          document.createTreeWalker(e, NodeFilter.SHOW_TEXT).nextNode()!.nodeValue = address
        }, address)
        await expect(text).toContainText(address)
        // 上と同じ理由で、置き直した後に測る
        await settledBox(menu)
        expect(await menuTextCut(text), part).toBe(0)
      }
      expect(await menuOverflow(menu)).toEqual({ left: 0, right: 0, inside: 0 })
    })
})

// 非出荷の診断（overlays-focus-order-diagnostic.ts）：元の recordFocus を呼んだ直後に、Linux の webkit の :1466 の場合だけ、
// Tab と focus の順序の記録を始める。ほかの test、OS、project では、元の recordFocus だけを呼ぶ。
import { saveFocusOrderOnFailure, startFocusOrderIfTarget } from "./overlays-focus-order-diagnostic"
async function recordFocusWithOrder(page: Page) {
  await recordFocus(page)
  await startFocusOrderIfTarget(page, test.info())
}
