import { expect, type Locator } from "@playwright/test"

// 再取得の間に、下の内容の位置が動かないことを確かめる検品の部品（Comparison Report、Analysis Overview、Strategic Dashboard）。
// 状態（更新中、表示中の結果の条件）は、配置を変えずに示す。見出しや注記に行を足すと、下の内容が動く。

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

/** 更新中の表示の「表示中：…」の文（「更新中」を除く） */
export function staleText(region: Locator) {
  return region.locator("[data-slot=analysis-region-stale] [id^=analysis-region-stale-]")
}

/** 位置が同じであること（サブピクセルの丸めの差だけを許す） */
export function expectSamePosition(actual: number, expected: number, what: string) {
  expect(Math.abs(actual - expected), `${what}: ${expected} → ${actual}`).toBeLessThan(1)
}
