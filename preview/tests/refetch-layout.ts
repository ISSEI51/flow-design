import { expect, type Locator, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"

// 再取得の間に、下の内容の位置が動かないことを確かめる検品の部品（Comparison Report、Analysis Overview、Strategic Dashboard）。
// 状態（更新中、表示中の結果の条件）は、配置を変えずに示す。見出しや注記に行を足すと、下の内容が動く。

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

/** 要素の上端の位置（px。ビューポートの座標） */
export async function topOf(locator: Locator) {
  return (await locator.boundingBox())!.y
}

/** 領域の内容の上端と、領域の上端の差（px）。見出しや注記の行が増えると大きくなる */
export async function contentOffset(region: Locator) {
  return region.evaluate((el) => el.querySelector("[data-region-content]")!.getBoundingClientRect().top - el.getBoundingClientRect().top)
}

/**
 * 領域の内容の上端と、ページの見出し（h1）の上端の差（px）。スクロールに左右されない。
 * 見出しと内容の間（ページの見出しの下の行、条件、領域の見出し）で行が増減すると変わる
 */
export async function contentFromHeading(region: Locator) {
  return region.evaluate((el) => el.querySelector("[data-region-content]")!.getBoundingClientRect().top - document.querySelector("h1")!.getBoundingClientRect().top)
}

/**
 * 領域の更新中の表示（AnalysisRegion の「更新中」と「表示中：…」）が出るまで待つ。
 * 200ms の遅延の後に出る。出た後の位置を測るために使う
 */
export async function waitForStaleLine(region: Locator) {
  await expect(region).toHaveAttribute("data-status", "refreshing")
  await expect(region.locator("[data-slot=analysis-region-stale]")).toHaveAttribute("data-visible", "true")
}

/**
 * 更新中の表示の「表示中：…」の文（「更新中」を除く）。見出しの行には並べず、読み上げの文（領域の aria-describedby）と、
 * 「更新中」を押して開く Popover で示す（どの幅でも折り返して、下の内容を動かさないため。item 45）
 */
export function staleText(region: Locator) {
  return region.locator("[data-slot=analysis-region-stale] [id^=analysis-region-stale-]")
}

/** 位置が同じであること（サブピクセルの丸めの差だけを許す） */
export function expectSamePosition(actual: number, expected: number, what: string) {
  expect(Math.abs(actual - expected), `${what}: ${expected} → ${actual}`).toBeLessThan(1)
}

/** 領域の内容の位置（領域の上端から、ページの見出しから）。expectRefetchKeepsPosition の result に渡す */
export type ContentPosition = { offset: number; fromHeading: number }

/**
 * 条件を URL で直接開いた場合の、領域の内容の位置。新しい結果が、見出しや注記に自身の行（比較期間、方式、理由）を持つ場合に、
 * 再取得の後の位置を、この位置と比べる（再取得の表示が、行を残していないことを確かめる）
 */
export async function directPosition(page: Page, region: Locator, url: string): Promise<ContentPosition> {
  await page.goto("about:blank")
  await page.goto(url)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect(region).toHaveAttribute("data-status", "ready")
  return { offset: await contentOffset(region), fromHeading: await contentFromHeading(region) }
}

/**
 * 指標の値の取得（analytics.values）を止めた間に条件を変え（change）、更新中の表示の文（「表示中：…」）が expected であることと、
 * 下の内容の位置が、条件を変えた時点から、更新中の表示が出ている間も、結果が届いた後も動かないことを確かめる。
 * 位置は、領域の上端からと、ページの見出し（h1）から測る。どの幅でも使う（更新中の表示は見出しの右の 1 行に収まる。item 45）。
 * result：新しい結果が、見出しや注記に自身の行を持つ場合の、その条件を直接開いた場合の位置（directPosition）。
 * 渡した場合は、結果が届いた後の位置をこの位置と比べる（行は新しい結果のもので、更新中の表示によるものではない）
 */
export async function expectRefetchKeepsPosition(page: Page, region: Locator, change: () => Promise<void>, expected: string, what: string, result?: ContentPosition) {
  await expect(region).toHaveAttribute("data-status", "ready")
  const offset = await contentOffset(region)
  await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
  await change()
  // 条件を変えた時点の位置。選択の下の文（理由など）は、選択に合わせてこの時点で変わる
  await expect(region).toHaveAttribute("data-status", "refreshing")
  const started = await contentFromHeading(region)
  await waitForStaleLine(region)
  await expect(staleText(region)).toHaveText(expected)
  expectSamePosition(await contentOffset(region), offset, `${what}: the content under the region heading while the stale line is shown`)
  expectSamePosition(await contentFromHeading(region), started, `${what}: the content while the stale line is shown`)
  await page.evaluate(async () => {
    const c = window.__fdReference!.control
    c.unhold("analytics.values")
    await c.release({})
  })
  await expect(region).toHaveAttribute("data-status", "ready")
  await expect(region.locator("[data-slot=analysis-region-stale]")).not.toHaveAttribute("data-visible")
  expectSamePosition(await contentOffset(region), result?.offset ?? offset, `${what}: the content under the region heading after the result`)
  expectSamePosition(await contentFromHeading(region), result?.fromHeading ?? started, `${what}: the content when the result arrives`)
}

/**
 * 要素の文字の行の数。文字の矩形（Range の getClientRects）を上端でまとめる（上端の差が文字の高さの半分より小さい矩形は同じ行）。
 * 折り返しで、最後の 1〜2 文字だけが次の行に出ていないかを確かめるために使う
 */
export async function lineCount(locator: Locator) {
  return locator.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0).sort((a, b) => a.top - b.top)
    let lines = 0
    let last = -Infinity
    for (const rect of rects) {
      if (rect.top - last >= rect.height / 2) lines += 1
      last = rect.top
    }
    return lines
  })
}
