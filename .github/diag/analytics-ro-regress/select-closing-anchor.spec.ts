import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// Select の popup が閉じる動きの途中に、トリガーより上の内容の高さが変わる順序の検品。
// 期間の比較の画面（pages-analytics-comparison.spec.ts:78）で、Linux の WebKit の webkit-mobile で起きた順序を、CPU の速さに頼らずに作る。
//
// 起きた順序（記録）：期間を選んだ直後に、トリガーより上の集計の時刻の行が消えてトリガーが上へ動き、Floating UI が
// --available-height を変え、popup の高さ（max-h の min(--available-height, 24rem)）が変わる。この大きさの変化が popup を観察する
// ResizeObserver に届く前に、集計の結果で見出しの期間の行が変わり、トリガーがさらに上へ動く。次の描画の更新で、その ResizeObserver の
// callback の中で Floating UI が --available-height を変え、popup の高さが同じ通知の処理の中で変わり、ブラウザが通知の持ち越しを報告する。
//
// この検品は、画面の幅と高さを webkit-mobile と同じ 393×659 にし（popup の高さが --available-height で決まる）、期間の Select を開いて
// Escape で閉じる（選択を変えないため、集計は再取得しない）。閉じる前に、popup に見た目を変えない 60 s の animation（Web Animations）を
// 加え、閉じる動きを終わらせない（Base UI は、popup の有限の animation がすべて終わるまで data-ending-style を保つ。CSS の transition が
// 始まったかどうかに依存しない）。
// その後、トリガーより上の見出しの期間の行を 4px 上へずらし（1 回目の移動）、popup の位置の更新（Positioner の style の変化）を
// MutationObserver で受けた同じマイクロタスクの中で、さらに 4px 上へずらす（2 回目の移動。間に描画の更新が入らない）。
// 移動を小さくするのは、利用できる高さを popup の内容の高さ（フォントで異なる。macOS で 364px）より小さく保ち、popup の高さが
// 利用できる高さで決まる状態を続けるため。ページはスクロールしない。
// 確かめること：閉じる途中の popup の高さと位置が、閉じる開始の時点から変わらない。ResizeObserver の通知の持ち越しの報告がない
// （page-errors.ts の afterEach の判定も同じ報告を失敗にする）。動きを終えた後、popup が消える。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const MESSAGE = "ResizeObserver loop completed with undelivered notifications."
const POPUP = "[data-test-period-popup]"

const popupState = (page: Page) =>
  page.evaluate((selector) => {
    const popup = document.querySelector<HTMLElement>(selector)!
    const positioner = popup.parentElement!
    return {
      height: popup.offsetHeight,
      transform: positioner.style.transform,
      availableHeight: positioner.style.getPropertyValue("--available-height"),
      triggerY: Math.round(document.querySelector("[data-slot=analysis-period-select]")!.getBoundingClientRect().y * 10) / 10,
      scrollY: window.scrollY,
    }
  }, POPUP)

test.describe("Select: the trigger moves while the popup is closing", { tag: "@webkit" }, () => {
  test("the closing popup keeps its height and position, and no ResizeObserver notification is carried over", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 })
    await page.goto("/#/pages-comparison-report?route=analytics.comparison&period=this-month&comparison=previous-month")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("comparison-summary")).toHaveAttribute("data-status", "ready")
    await expect(page.getByTestId("comparison-periods")).toBeVisible()
    await page.evaluate((message) => {
      const w = window as unknown as { __roNotices: number[] }
      w.__roNotices = []
      window.addEventListener("error", (e) => {
        if (e.message === message) w.__roNotices.push(Math.round(performance.now()))
      })
    }, MESSAGE)

    await page.locator("[data-slot=analysis-period-select]").click()
    const open = page.locator("[data-slot=select-content][data-open]")
    await expect(open).toBeVisible()
    await expect(open).not.toHaveAttribute("data-starting-style")
    await open.evaluate((el) => el.setAttribute("data-test-period-popup", ""))
    const popup = page.locator(POPUP)
    const opened = await popupState(page)
    // 前提：popup の高さが --available-height で決まっている（24rem より小さい）
    expect(opened.height).toBeLessThan(384)
    expect(parseFloat(opened.availableHeight)).toBeLessThan(384)

    // 閉じる動きを終わらせない animation を加えてから閉じる
    await popup.evaluate((el) => {
      el.animate([{ outlineOffset: "0px" }, { outlineOffset: "0px" }], { duration: 60_000 })
    })
    await page.keyboard.press("Escape")
    await expect(popup).toHaveAttribute("data-ending-style")
    const closing = await popupState(page)

    // 1 回目の移動：見出しの期間の行を 4px 上へ。popup の位置の更新を受けたら、描画の更新の前に 2 回目の移動：さらに 4px 上へ。
    // 位置の更新がない場合（閉じる途中は追わない場合）は、1 s 後に 2 回目の移動を行う
    const order = await page.evaluate(
      (selector) =>
        new Promise<string>((resolve) => {
          const positioner = document.querySelector<HTMLElement>(selector)!.parentElement!
          const periods = document.querySelector<HTMLElement>("[data-testid=comparison-periods]")!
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
    // 描画の更新を 3 回待つ
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r())))))
    const moved = await popupState(page)
    // 前提：まだ閉じる途中
    expect(await popup.evaluate((el) => el.hasAttribute("data-ending-style"))).toBe(true)
    const notices = await page.evaluate(() => (window as unknown as { __roNotices: number[] }).__roNotices)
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
})
