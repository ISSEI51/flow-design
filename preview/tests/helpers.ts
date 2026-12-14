import { expect, type Locator, type Page } from "@playwright/test"

export type Rgb = [number, number, number]

// "#rrggbb"、"rgb(...)"、"rgba(...)"、"color(srgb r g b)" を 0〜255 の RGB と透明度に変換する。
export function parseColor(value: string): { rgb: Rgb; alpha: number } {
  const v = value.trim()
  let m = v.match(/^#([0-9a-f]{6})$/i)
  if (m) {
    const h = m[1]
    return { rgb: [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb, alpha: 1 }
  }
  m = v.match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/)
  if (m) return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], alpha: m[4] === undefined ? 1 : Number(m[4]) }
  m = v.match(/^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/)
  if (m)
    return {
      rgb: [Number(m[1]) * 255, Number(m[2]) * 255, Number(m[3]) * 255],
      alpha: m[4] === undefined ? 1 : Number(m[4]),
    }
  throw new Error(`unsupported color: ${value}`)
}

export function sameColor(a: string, b: string) {
  const x = parseColor(a)
  const y = parseColor(b)
  return x.alpha === y.alpha && x.rgb.every((v, i) => Math.abs(v - y.rgb[i]) <= 1)
}

export function composite(top: string, under: Rgb): Rgb {
  const { rgb, alpha } = parseColor(top)
  return rgb.map((v, i) => v * alpha + under[i] * (1 - alpha)) as Rgb
}

function luminance(c: Rgb) {
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
}

export function contrast(a: Rgb, b: Rgb) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

export const token = (page: Page, name: string) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name)

export const css = (locator: Locator, prop: string) =>
  locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)

// ボタンの文字色と面の色のコントラスト比。
// 色はブラウザの canvas で実際に塗って読み取る。oklab() や color-mix() の値と、
// 半透明の色の合成も、画面に表示される色として扱える。
export async function buttonContrast(button: Locator) {
  const [fg, bg] = await button.evaluate((el) => {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!
    const paint = (...colors: string[]) => {
      for (const c of colors) {
        ctx.fillStyle = c
        ctx.fillRect(0, 0, 1, 1)
      }
      return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3))
    }
    const page_bg = getComputedStyle(document.body).backgroundColor
    const s = getComputedStyle(el)
    const surface = paint(page_bg, s.backgroundColor)
    const text = paint(`rgb(${surface.join(",")})`, s.color)
    return [text, surface]
  })
  return contrast(fg as Rgb, bg as Rgb)
}

// 2 つの CSS の色のコントラスト比。背景はページの背景に、前景は背景に合成する。
export async function colorContrast(page: Page, fg: string, bg: string) {
  const [f, b] = await page.evaluate(
    ([fg, bg]) => {
      const canvas = document.createElement("canvas")
      canvas.width = canvas.height = 1
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!
      const paint = (...colors: string[]) => {
        for (const c of colors) {
          ctx.fillStyle = c
          ctx.fillRect(0, 0, 1, 1)
        }
        return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3))
      }
      const pageBg = getComputedStyle(document.body).backgroundColor
      const surface = paint(pageBg, bg)
      return [paint(`rgb(${surface.join(",")})`, fg), surface]
    },
    [fg, bg]
  )
  return contrast(f as Rgb, b as Rgb)
}

// 要素の位置と大きさが、2 フレーム続けて変わらなくなるまで待ってから返す。
// スクロール（scrollIntoViewIfNeeded の後）や、開閉・配置の動きの途中で座標を測らないために使う。
export async function settledBox(l: Locator) {
  const frame = () => l.page().evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())))
  const same = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
    Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5
  let prev = await l.boundingBox()
  let stable = 0
  for (let i = 0; i < 60; i++) {
    await frame()
    const cur = await l.boundingBox()
    if (prev && cur && same(prev, cur)) {
      if (++stable >= 2) return cur
    } else stable = 0
    prev = cur
  }
  throw new Error("element position did not settle")
}

// 要素と子孫の CSS のアニメーションとトランジション（繰り返しが有限のもの）が終わるまで待つ。
export async function animationsDone(l: Locator) {
  await l.evaluate(async (el) => {
    for (let i = 0; i < 2; i++) {
      await new Promise((r) => requestAnimationFrame(r))
      // 繰り返しが無限のアニメーション（Skeleton の点滅など）は終わらないため、待たない
      const finite = el.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().iterations !== Infinity)
      await Promise.all(finite.map((a) => a.finished.catch(() => undefined)))
    }
  })
}

// Overlay（Base UI の Popup）が開き終わるまで待つ。中の部品の操作と、位置の確認の前に使う。
// 表示した直後は data-starting-style が付いていて、開く動き（transition）はまだ始まっていない。この間は、
// getAnimations() が空で位置も変わらないため、「動きがない」「位置が変わらない」（Playwright の操作の前の「安定」の
// 確認を含む）だけでは、開き終わったことにならない。CPU の負荷が高いと、この状態が複数のフレームにわたって続く。
// data-starting-style が外れた後に、有限の動きが終わったことを確かめる。
export async function openedOverlay(l: Locator) {
  await expect(l).toBeVisible()
  await expect(l).not.toHaveAttribute("data-starting-style")
  await animationsDone(l)
}

// スクロールの位置が、数フレーム続けて変わらなくなるまで待ち、その位置を返す（タッチのスクロールの慣性が終わるまで待つ）。
export async function settledScrollTop(l: Locator) {
  return l.evaluate(async (el) => {
    let prev = el.scrollTop
    let stable = 0
    for (let i = 0; i < 300; i++) {
      await new Promise((r) => requestAnimationFrame(r))
      if (el.scrollTop === prev) {
        if (++stable >= 5) return prev
      } else stable = 0
      prev = el.scrollTop
    }
    throw new Error("scroll position did not settle")
  })
}

/**
 * Tab で移動する検品の開始の位置を、プレビューの内容（main）の先頭にする。
 * プレビューの上部の一覧（catalog の件数で長さが変わる）を通らないため、一覧に登録された画面の数に結果が左右されない。
 * 検品の対象は main の中（か、main より後の Portal）にある
 */
export async function startTabbingAtContent(page: Page) {
  await page.locator("main").first().evaluate((main) => {
    main.tabIndex = -1
    main.focus({ preventScroll: true })
  })
}

/**
 * 取り込みの列の対応付け（registry/patterns/import-review.tsx の ColumnMappingList）で、列 column の登録先に label を
 * 選んだことを確かめる。候補を押した後に使う。
 * 「取り込まない」は、見出しから登録先を決められない列（曖昧な列）にも、選ぶ前から表示される。そのため、表示だけでは
 * 選んだことと選ばれなかったことを区別できない（Quality run 49246774256 の pages-workflows-import.spec.ts:134 [mobile]：
 * 候補を押す操作が選ばずに終わり、表示の確認は合格し、押せない「次へ」で 30 秒の制限時間を超えた。Issue #67 と同じ仕組み）。
 * 選んだ列には、曖昧な列の案内（「候補が複数あります」）を表示しない。行の locator を表示の確認で確かめてから、案内がないことを確かめる。
 */
export async function expectMappingChosen(page: Page, column: string, label: string) {
  const row = page.locator(`[data-slot="column-mapping"] > li[data-column="${column}"]`)
  await expect(row.getByTestId(`mapping-${column}`)).toHaveText(label)
  await expect(row).not.toContainText("候補が複数あります")
}
