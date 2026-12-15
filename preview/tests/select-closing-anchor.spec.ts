import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Select の popup の位置の追跡の検品。期間の比較の画面の期間の Select で、トリガーより上の見出しの集計の時刻の行の余白を変えて、
// トリガーを動かす（ページはスクロールしない）。
//
// 1. 閉じる途中：popup はトリガーの移動を追わない。期間を選んだ後に Linux の WebKit（webkit-mobile）で起きた順序を、CPU の速さに
//    頼らずに作る。
//    起きた順序（記録）：期間を選んだ直後に、トリガーより上の集計の時刻の行が消えてトリガーが上へ動き、Floating UI が
//    --available-height を変え、popup の高さ（max-h の min(--available-height, 24rem)）が変わる。この大きさの変化が popup を観察する
//    ResizeObserver に届く前に、集計の結果で見出しの期間の行が変わり、トリガーがさらに上へ動く。次の描画の更新で、その ResizeObserver の
//    callback の中で Floating UI が --available-height を変え、popup の高さが同じ通知の処理の中で変わり、ブラウザが通知の持ち越しを
//    報告する（最後の段階は推測。報告は毎回は起きない）。
//    この検品は、画面の幅を webkit-mobile と同じ 393、高さを 529 にし（popup の高さが --available-height で決まる）、期間の Select を開いて
//    Escape で閉じる（選択を変えないため、集計は再取得しない）。高さの 529 は、記録の時点の 393×659 と、トリガーから画面の下端までの
//    距離（利用できる高さ、約 347px）を同じにする値。見出しの「現在 … と 前月 …」の 2 行、比較の方式、公平でない理由は、
//    表示中の値のものが期間と比較の選択の下と同じ場合は示さなくなったため（Issue #50）、その分だけ画面を低くする
//    （659 → 601：期間の 2 行。601 → 529：比較の方式と理由の行。529 で利用できる高さは 4 つの project で 347.6px の見込み）。閉じる前に、popup に見た目を変えない 60 s の animation（Web Animations）を
//    加え、閉じる動きを終わらせない（Base UI は、popup の有限の animation がすべて終わるまで data-ending-style を保つ。CSS の transition が
//    始まったかどうかに依存しない）。
//    その後、見出しの集計の時刻の行を 4px 上へずらし（1 回目の移動）、popup の位置の更新（Positioner の style の変化）を MutationObserver で
//    受けた同じマイクロタスクの中で、さらに 4px 上へずらす（2 回目の移動。間に描画の更新が入らない）。
//    移動を小さくするのは、利用できる高さを popup の内容の高さ（フォントで異なる。macOS で 364px）より小さく保ち、popup の高さが
//    利用できる高さで決まる状態を続けるため。
//    確かめること：閉じる途中の popup の高さと位置が、閉じる開始の時点から変わらない。ResizeObserver の通知の持ち越しの報告がない
//    （page-errors.ts の afterEach の判定も同じ報告を失敗にする）。動きを終えた後、popup が消える。
// 2. 開いている間：popup はトリガーに付いて動く（追跡を止めるのは閉じた後だけ）。
// 3. 閉じる途中に開き直した後：popup はトリガーに付いて動く（追跡を再開する）。
//    2 と 3 は、popup とトリガーの縦の距離が移動の前後で変わらないこと（差が 1px 未満）を確かめる。
//    2 と 3 は画面の高さを 800 にし、利用できる高さ（約 550px）を popup の高さの上限（24rem）より大きく保つ。トリガーを動かしても
//    popup の高さは変わらない（前提として確かめる）。開いている間に popup の高さが変わる経路は、Select の既定の動き（追跡する）のままで、
//    Linux の WebKit で同じ報告が起きた（CI の run 48550751006、393×659、1 回）。この経路は検品の対象外にする。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const MESSAGE = "ResizeObserver loop completed with undelivered notifications."
const POPUP = "[data-test-period-popup]"
const TRIGGER = "[data-slot=analysis-period-select]"

const popupState = (page: Page) =>
  page.evaluate(
    ({ selector, trigger }) => {
      const popup = document.querySelector<HTMLElement>(selector)!
      const positioner = popup.parentElement!
      return {
        height: popup.offsetHeight,
        transform: positioner.style.transform,
        availableHeight: positioner.style.getPropertyValue("--available-height"),
        triggerY: Math.round(document.querySelector(trigger)!.getBoundingClientRect().y * 10) / 10,
        popupY: Math.round(popup.getBoundingClientRect().y * 10) / 10,
        scrollY: window.scrollY,
      }
    },
    { selector: POPUP, trigger: TRIGGER }
  )

// 比較の画面を幅 393 で開き（高さの既定は 529）、ResizeObserver の報告の記録を始め、期間の Select を開いて popup に印を付ける
async function openPeriodSelect(page: Page, height = 529) {
  await page.setViewportSize({ width: 393, height })
  await page.goto("/#/pages-comparison-report?route=analytics.comparison&period=this-month&comparison=previous-month")
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(page.getByTestId("comparison-summary")).toHaveAttribute("data-status", "ready")
  await expect(page.getByTestId("comparison-applied")).toBeVisible()
  await page.evaluate((message) => {
    const w = window as unknown as { __roNotices: number[] }
    w.__roNotices = []
    window.addEventListener("error", (e) => {
      if (e.message === message) w.__roNotices.push(Math.round(performance.now()))
    })
  }, MESSAGE)

  await page.locator(TRIGGER).click()
  const open = page.locator("[data-slot=select-content][data-open]")
  await expect(open).toBeVisible()
  await expect(open).not.toHaveAttribute("data-starting-style")
  await open.evaluate((el) => el.setAttribute("data-test-period-popup", ""))
  return page.locator(POPUP)
}

// 閉じる動きを終わらせない、見た目を変えない animation を加える
const holdClosing = (page: Page) =>
  page.locator(POPUP).evaluate((el) => {
    el.animate([{ outlineOffset: "0px" }, { outlineOffset: "0px" }], { duration: 60_000 })
  })

// 見出しの集計の時刻の行の上の余白を変えて、トリガーを動かす
const moveTrigger = (page: Page, px: number) =>
  page.evaluate((px) => {
    document.querySelector<HTMLElement>("[data-testid=comparison-applied]")!.style.marginTop = `${px}px`
  }, px)

// 描画の更新を 3 回待つ
const threeFrames = (page: Page) =>
  page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r())))))

const roNotices = (page: Page) => page.evaluate(() => (window as unknown as { __roNotices: number[] }).__roNotices)

// 開いている popup がトリガーに付いて動くことを確かめる：トリガーを 8px 上へ動かし、位置の更新を待つ
async function expectFollowsTrigger(page: Page, label: string) {
  const before = await popupState(page)
  await moveTrigger(page, -8)
  await threeFrames(page)
  await expect.poll(async () => (await popupState(page)).transform).not.toBe(before.transform)
  await threeFrames(page)
  const after = await popupState(page)
  const notices = await roNotices(page)
  test.info().annotations.push({ type: label, description: JSON.stringify({ before, after, notices }) })
  // 前提：トリガーが動いた（スクロールではなく、上の内容の高さの変化で）。popup の高さは変わらない（利用できる高さが上限より大きい）
  expect(after.scrollY).toBe(before.scrollY)
  expect(after.triggerY).toBeLessThan(before.triggerY)
  expect(after.height).toBe(before.height)
  // popup とトリガーの縦の距離が変わらない
  expect(Math.abs(after.popupY - after.triggerY - (before.popupY - before.triggerY))).toBeLessThan(1)
  expect(notices).toEqual([])
}

test.describe("Select: the popup follows a moving trigger only while open", { tag: "@webkit" }, () => {
  test("the closing popup keeps its height and position, and no ResizeObserver notification is carried over", async ({ page }) => {
    const popup = await openPeriodSelect(page)
    const opened = await popupState(page)
    // 前提：popup の高さが --available-height で決まっている（24rem より小さい）
    expect(opened.height).toBeLessThan(384)
    expect(parseFloat(opened.availableHeight)).toBeLessThan(384)

    // 閉じる動きを終わらせない animation を加えてから閉じる
    await holdClosing(page)
    await page.keyboard.press("Escape")
    await expect(popup).toHaveAttribute("data-ending-style")
    const closing = await popupState(page)

    // 1 回目の移動：見出しの集計の時刻の行を 4px 上へ。popup の位置の更新を受けたら、描画の更新の前に 2 回目の移動：さらに 4px 上へ。
    // 位置の更新がない場合（閉じる途中は追わない場合）は、1 s 後に 2 回目の移動を行う
    const order = await page.evaluate(
      (selector) =>
        new Promise<string>((resolve) => {
          const positioner = document.querySelector<HTMLElement>(selector)!.parentElement!
          const periods = document.querySelector<HTMLElement>("[data-testid=comparison-applied]")!
          let second = false
          const moveAgain = (why: string) => {
            if (second) return
            second = true
            observer.disconnect()
            periods.style.marginTop = "-8px"
            resolve(why)
          }
          const observer = new MutationObserver(() => moveAgain("after the position update"))
          observer.observe(positioner, { attributes: true, attributeFilter: ["style"] })
          periods.style.marginTop = "-4px"
          setTimeout(() => moveAgain("no position update in 1 s"), 1000)
        }),
      POPUP
    )
    await threeFrames(page)
    const moved = await popupState(page)
    // 前提：まだ閉じる途中
    expect(await popup.evaluate((el) => el.hasAttribute("data-ending-style"))).toBe(true)
    const notices = await roNotices(page)
    test.info().annotations.push({ type: "select-closing", description: JSON.stringify({ opened, closing, moved, order, notices }) })

    // 前提：トリガーが動いた（スクロールではなく、上の内容の高さの変化で）
    expect(moved.scrollY).toBe(closing.scrollY)
    expect(moved.triggerY).toBeLessThan(closing.triggerY)
    expect(notices, "ResizeObserver notifications carried over while the popup was closing").toEqual([])
    expect(moved.height).toBe(closing.height)
    expect(moved.transform).toBe(closing.transform)
    expect(moved.availableHeight).toBe(closing.availableHeight)

    // 動きを終える：popup が消える
    await popup.evaluate((el) => el.getAnimations().forEach((a) => a.finish()))
    await expect(popup).toBeHidden()
  })

  test("while open, the popup follows the trigger", async ({ page }) => {
    const popup = await openPeriodSelect(page, 800)
    await expectFollowsTrigger(page, "select-open")
    await expect(popup).toHaveAttribute("data-open")
  })

  test("reopened while closing, the popup follows the trigger again", async ({ page }) => {
    const popup = await openPeriodSelect(page, 800)
    await holdClosing(page)
    await page.keyboard.press("Escape")
    await expect(popup).toHaveAttribute("data-ending-style")
    // 閉じる途中にトリガーを押して開き直す
    await page.locator(TRIGGER).click()
    await expect(popup).toHaveAttribute("data-open")
    await expect(popup).not.toHaveAttribute("data-ending-style")
    await expect(popup).not.toHaveAttribute("data-starting-style")
    await popup.evaluate((el) => el.getAnimations().forEach((a) => a.cancel()))
    await threeFrames(page)
    await expectFollowsTrigger(page, "select-reopened")
    await expect(popup).toHaveAttribute("data-open")
  })
})
