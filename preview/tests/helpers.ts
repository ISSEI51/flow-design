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

/**
 * 利用者に見える文字だけを、空白を除いて返す。sr-only、display: none、行数の制限や overflow で切り取られた文字を除く
 * （toContainText は、読み上げだけの文にも一致する）。切り取りは locator の中だけで調べ、スクロールの位置には依存しない。
 * 折り返しの位置の空白は大きさを持たないことがあるため、空白は比べない。visibility と opacity: 0 も除く。
 * 確かめないこと：文字の色（透明、背景と同じ色）、locator の外の祖先による切り取りと非表示、ほかの要素による重なり。
 */
export const visibleText = (locator: Locator) =>
  locator.evaluate((root) => {
    let text = ""
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const clips: DOMRect[] = []
      if (getComputedStyle(node.parentElement!).visibility !== "visible") continue
      let transparent = false
      for (let el = node.parentElement; el && root.contains(el); el = el.parentElement) {
        const style = getComputedStyle(el)
        if (style.opacity === "0") transparent = true
        if (style.overflowX !== "visible" || style.overflowY !== "visible" || style.clipPath !== "none") clips.push(el.getBoundingClientRect())
      }
      if (transparent) continue
      const range = document.createRange()
      for (let i = 0; i < node.nodeValue!.length; i++) {
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const box = range.getBoundingClientRect()
        // 1px 未満のずれは、文字の配置の丸めとして許す
        const shown = box.width > 0 && box.height > 0 && clips.every((c) => box.left >= c.left - 1 && box.right <= c.right + 1 && box.top + box.height / 2 >= c.top && box.top + box.height / 2 <= c.bottom)
        if (shown && node.nodeValue![i].trim()) text += node.nodeValue![i]
      }
    }
    return text
  })

/** 要素の最初の文字のノードを差し替える（長い名前の検品。React が管理するノードは残す） */
export const replaceText = (locator: Locator, text: string) =>
  locator.evaluate((el, value) => {
    const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()
    if (!node) throw new Error("text node not found")
    node.nodeValue = value
  }, text)

/**
 * ヘッダーの System Banner が、狭い画面と文字の拡大で、状態の語を見せることを確かめる（オフラインにした後に呼ぶ）。
 * 組織や製品の長い名前は先に省略し、ヘッダーの高さと、メニューのボタンの大きさを変えない。
 */
export async function expectOfflineWordInHeader(page: Page, banner: Locator, name: Locator) {
  const header = page.locator("[data-slot=app-shell-header]").filter({ has: banner })
  const menu = header.locator("[data-slot=sidebar-trigger]")
  const noOverflow = () => header.evaluate((el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= window.innerWidth)
  await page.setViewportSize({ width: 390, height: 844 })
  const menuBox = (await menu.boundingBox())!
  for (const text of [null, "東日本エンタープライズ営業本部 首都圏第一営業部"]) {
    if (text) await replaceText(name, text)
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await expect.poll(() => visibleText(banner), { message: `${width}px, ${text ?? "既定の名前"}` }).toContain("オフライン")
      expect((await header.boundingBox())!.height).toBe(64)
      const box = (await menu.boundingBox())!
      expect([box.width, box.height]).toEqual([menuBox.width, menuBox.height])
      expect(await noOverflow()).toBe(true)
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"))
  // 「オフライン」は 1 行に収まらないため、短い語で示す
  await expect.poll(() => visibleText(banner), { message: "390px, 200%" }).toContain("未接続")
  expect(await brokenWords(banner), "390px, 200%").toEqual([])
  expect(await noOverflow()).toBe(true)
}

/**
 * System Banner（placement="header"）の、狭い場所の分類の語のうち、語の途中で改行しているものと、行が切れて見えないもの。
 * 改行できる位置は、空白と、決めた位置（部品が分けた文字の要素の境目）
 */
export const brokenWords = (banner: Locator) =>
  banner.locator("[data-slot=system-banner-label]").evaluate((label) => {
    const found: string[] = []
    const area = label.getBoundingClientRect()
    const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      // ほかの問題の件数（+1）は、語ではない
      if (node.parentElement!.closest("[aria-hidden=true]")) continue
      const text = node.nodeValue!
      let line: number | null = null
      for (let i = 0; i < text.length; i++) {
        if (!text[i].trim()) {
          line = null
          continue
        }
        const range = document.createRange()
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const box = range.getBoundingClientRect()
        if (box.width === 0) continue
        if (line !== null && Math.abs(box.top - line) > 4) found.push(`${text}: broken before ${text[i]}`)
        if (box.bottom > area.bottom + 4 || box.right > area.right + 1) found.push(`${text}: cut at ${text[i]}`)
        line = box.top
      }
    }
    return found
  })

/** ヘッダーのボタンの位置を確かめる画面の幅（null は project の幅）と、文字の拡大 */
export const HEADER_CASES = [
  { width: null, text: "100%" },
  { width: 390, text: "100%" },
  { width: 320, text: "100%" },
  { width: 390, text: "200%" },
] as const

/**
 * ページを開く前に呼ぶ。画面の幅と文字の大きさを決め、ヘッダーのメニューとお知らせのボタンの位置と大きさを、最初に見えたフレームから
 * 毎フレーム記録する。ページの内容（main）の上端も記録する（ヘッダーの高さが変わると、内容が動く）。後から届く内容（未読の件数、Banner、ほかの操作）で一度でも動いた場合は、記録が 2 つ以上になる
 */
export async function recordHeaderButtons(page: Page, { width, text }: { width: number | null; text: string }) {
  await page.goto("about:blank")
  if (width) await page.setViewportSize({ width, height: 844 })
  await page.addInitScript((size) => {
    const places: Record<string, string[]> = { menu: [], bell: [], main: [] }
    ;(window as unknown as { __places: typeof places }).__places = places
    const sample = () => {
      if (document.documentElement) document.documentElement.style.fontSize = size
      for (const [key, selector] of [["menu", "[data-slot=sidebar-trigger]"], ["bell", 'button[aria-label^="お知らせ"]']]) {
        const box = document.querySelector(`[data-slot=app-shell-header] ${selector}`)?.getBoundingClientRect()
        if (!box?.width) continue
        const place = [box.x, box.y, box.width, box.height].map((n) => Math.round(n * 10) / 10).join(",")
        if (!places[key].includes(place)) places[key].push(place)
      }
      const main = document.querySelector("[data-slot=app-shell-main]")?.getBoundingClientRect()
      const top = main?.width ? String(Math.round(main.top * 10) / 10) : null
      if (top !== null && !places.main.includes(top)) places.main.push(top)
      requestAnimationFrame(sample)
    }
    sample()
  }, text)
}

/** お知らせのボタン（と、狭い画面のメニューのボタン）が、最初のフレームから 1 つの位置にあり、画面からはみ出していない */
export async function expectHeaderButtonsFixed(page: Page, message: string) {
  // 直前の変化を描画したフレームも記録に含める
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const { places, width } = await page.evaluate(() => ({ places: (window as unknown as { __places: Record<string, string[]> }).__places, width: window.innerWidth }))
  expect(places.bell, `${message}：お知らせのボタンの位置（x,y,幅,高さ）`).toHaveLength(1)
  expect(places.menu.length, `${message}：メニューのボタンの位置 ${JSON.stringify(places.menu)}`).toBeLessThanOrEqual(1)
  if (width < 768) expect(places.menu, message).toHaveLength(1)
  expect(places.main, `${message}：ページの内容（main）の上端`).toHaveLength(1)
  for (const [x, , w] of [...places.bell, ...places.menu].map((p) => p.split(",").map(Number))) {
    expect(x, message).toBeGreaterThanOrEqual(0)
    expect(x + w, message).toBeLessThanOrEqual(width)
  }
}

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

/**
 * 別の操作の位置に来た操作は、0.5 秒の間ポインターを受け取らない（registry/lib/press-origin.ts）。この時間が終わるまで待つ。
 * 待たずに押すと、Playwright はやり直しのたびに対象をスクロールする。Popover の中では、スクロールで Popover の向きが変わり、
 * 押してから離すまでに操作が動いて、click が届かないことがある（run 52049330538 の system-account-notifications.spec.ts:267 [desktop]）。
 */
export async function acceptsPointer(target: Locator) {
  await target.waitFor()
  await expect(target).not.toHaveCSS("pointer-events", "none")
}
/** ポインターを受け取るまで待ってから押す（acceptsPointer）。別の操作の位置に来ることがある操作に使う */
export async function clickAccepted(target: Locator) {
  await acceptsPointer(target)
  await target.click()
}

/** 開いたメニューの端が画面の外に出ず、中の文字とアイコンが横に切れていない（値は、はみ出した長さ px）。
 * innerWidth は使わない。モバイルの Chromium では、画面からはみ出した内容の分だけ広がる */
export const menuOverflow = (menu: Locator) =>
  menu.evaluate((e) => {
    const r = e.getBoundingClientRect()
    return { left: Math.max(0, Math.round(-r.left)), right: Math.max(0, Math.round(r.right - document.documentElement.clientWidth)), inside: e.scrollWidth - e.clientWidth }
  })

/** メニューの中の文字のうち、見える範囲の右の外に出た長さ（px）の最大。横にスクロールできないメニューでは、その分が切れる */
export const menuTextCut = (menu: Locator) =>
  menu.evaluate((e) => {
    const range = document.createRange()
    range.selectNodeContents(e)
    return Math.max(0, Math.round(Math.max(...[...range.getClientRects()].map((r) => r.right)) - (e.getBoundingClientRect().left + e.clientLeft + e.clientWidth)))
  })

// Chromium の CDP でタッチの操作を送る（(x, y) から指を dy 動かして離す。12 回に分けて 16ms ごと）。Playwright は WebKit に
// タッチのスクロールを送れない。
export async function touchDrag(page: Page, x: number, y: number, dy: number) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type: "touchStart" | "touchMove" | "touchEnd", ty: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: ty }] })
  await send("touchStart", y)
  const steps = 12
  for (let i = 1; i <= steps; i++) {
    await send("touchMove", y + (dy * i) / steps)
    await page.waitForTimeout(16)
  }
  await send("touchEnd", y + dy)
  await cdp.detach()
}

// 要素（Overlay、一覧など）の中のスクロールが端にあるか（end は下端、それ以外は上端）。位置の端数（拡大率による）は 1px まで端とみなす
export const atEdge = (popup: Locator, end: boolean) =>
  popup.evaluate((el, end) => (end ? el.scrollTop >= el.scrollHeight - el.clientHeight - 1 : el.scrollTop <= 1), end)

// 合成した touchstart と touchmove（cancelable）を、target の中央から指を dy 動かす形で送り、touchmove の既定の動作が止められたかを
// 返す。ブラウザーは合成したイベントではスクロールしない。スクリプトの判断だけを確かめる（passive の登録では止められない）。
// Touch のコンストラクターがない環境があるため、touches は Event に付ける。composed：shadow root の中の target からも外へ届く。
export const touchmoveCancelled = (target: Locator, dy: number) =>
  target.evaluate((el, dy) => {
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const send = (type: string, touches: object[]) => {
      const event = new Event(type, { bubbles: true, cancelable: true, composed: true })
      Object.defineProperty(event, "touches", { value: touches })
      el.dispatchEvent(event)
      return event.defaultPrevented
    }
    send("touchstart", [{ identifier: 1, target: el, clientX: x, clientY: y }])
    const cancelled = send("touchmove", [{ identifier: 1, target: el, clientX: x, clientY: y + dy }])
    send("touchend", [])
    return cancelled
  }, dy)

// 合成したホイールのイベント（cancelable、composed）を target に送り、既定の動作が止められたかを返す（スクリプトの判断だけを確かめる）
export const wheelCancelled = (target: Locator, init: { deltaX?: number; deltaY?: number; ctrlKey?: boolean }) =>
  target.evaluate((el, init) => {
    const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, composed: true, ...init })
    el.dispatchEvent(event)
    return event.defaultPrevented
  }, init)

// 合成したタッチのイベントの列を target に送り、それぞれの既定の動作が止められたかを返す。touches は、指の識別子と、target の
// 左上からの位置（px）。2 本以上の指と、指の本数の変化を確かめるために使う（touchmoveCancelled は 1 本の指だけ）
export type TouchStep = { type: "touchstart" | "touchmove" | "touchend" | "touchcancel"; touches: { id: number; x: number; y: number }[] }
export const touchSequence = (target: Locator, steps: TouchStep[]) =>
  target.evaluate((el, steps) => {
    const r = el.getBoundingClientRect()
    return steps.map((step) => {
      const event = new Event(step.type, { bubbles: true, cancelable: true, composed: true })
      Object.defineProperty(event, "touches", {
        value: step.touches.map((t) => ({ identifier: t.id, target: el, clientX: r.left + t.x, clientY: r.top + t.y })),
      })
      el.dispatchEvent(event)
      return event.defaultPrevented
    })
  }, steps)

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
 * フォーカスのある要素の位置が、5 フレーム続けて変わらなくなるまで待ち、その位置を返す。キーでフォーカスを移した後、位置を
 * 確かめる前に使う。WebKit は、フォーカスを移した後の 1〜2 フレーム目（計測では 4〜18ms 後）に、その要素が見える位置まで
 * スクロールする。押した直後の 1 回の読み取りは、スクロールの前の位置を返すことがある（run 51976941119）。
 * settledBox が待つ 2 フレームは、この遅れと同じ長さで余裕がない
 */
export const settledFocusRect = (page: Page) =>
  page.evaluate(async () => {
    const read = () => {
      const el = document.activeElement
      if (!el || el === document.body) throw new Error("no element has the focus")
      const { left, right, top, bottom, width, height } = el.getBoundingClientRect()
      return { el, rect: { left, right, top, bottom, width, height } }
    }
    let prev = read()
    let stable = 0
    for (let i = 0; i < 300; i++) {
      await new Promise((r) => requestAnimationFrame(r))
      const cur = read()
      if (cur.el === prev.el && cur.rect.left === prev.rect.left && cur.rect.top === prev.rect.top && cur.rect.right === prev.rect.right && cur.rect.bottom === prev.rect.bottom) {
        if (++stable >= 5) return cur.rect
      } else stable = 0
      prev = cur
    }
    throw new Error("the position of the focused element did not settle")
  })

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

// 支援技術にだけ伝える文（sr-only）：要素は文書にあり、画面では 1px 以下の大きさに切り取られている。
// Playwright の toBeVisible は 1px の要素も「表示されている」と判定するため、見える文でないことは大きさで確かめる
export async function expectVisuallyHidden(l: Locator) {
  await expect(l).toHaveCount(1)
  await expect
    .poll(async () => {
      const box = await l.boundingBox()
      return box !== null && box.width <= 1 && box.height <= 1
    })
    .toBe(true)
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

/**
 * 開いている一覧（Select、Combobox、Multi Select）の候補 option を、一覧の枠の中に表示する。候補を
 * click({ scroll: "none" }) で押す前に使う。
 * 一覧は、枠（overflow-y: auto の要素）の中だけを scroll する。候補が枠の外にあると、scroll: "none" の click は、
 * 候補が viewport の外にあるか、ほかの要素（枠の上下の scroll の矢印、Dialog の外側）が押す位置を覆うため、
 * 上限の時間まで押さずに待つ。
 * Playwright の既定の click の scroll（scrollIntoViewIfNeeded）は使わない。scroll を禁止した文書も動かし、
 * 押した位置と離した位置がずれて選択されないことがある（Issue #67）。この関数は、候補にいちばん近い scroll できる
 * 枠の scrollTop だけを変え、文書は動かさない。候補を枠の高さの中央に置く（枠の上端と下端に重なる scroll の矢印を避ける）。
 * 候補がすでに枠の中にあり、候補の中央を押せる（ほかの要素が覆っていない）とき、枠がないとき（一覧が scroll しない）は scroll しない。
 * 一覧が止まった後も候補が viewport の外にある場合（一覧を開いた後に、トリガーより上の表示が変わった）は、すぐに失敗する。
 * 開く動きの終わりを requestAnimationFrame で待つため、page.clock で時計を止めている間は使わない（フレームが進まない）。
 */
export async function revealOption(option: Locator) {
  await option.evaluate(async (el) => {
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
    const scroller = () => {
      for (let b = el.parentElement; b && b !== document.body && b !== document.documentElement; b = b.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(b).overflowY) && b.scrollHeight > b.clientHeight) return b
      }
      return null
    }
    // 開く動き（data-starting-style の間と、有限の animation と transition）と、開いたときの一覧の scroll
    // （選んである候補を表示する）が終わるまで待つ。終わる前に scroll すると、その後の動きが候補を枠の外へ戻す
    const popup = el.closest("[data-open]") ?? el.parentElement ?? el
    let last = ""
    let same = 0
    for (let i = 0; same < 3; i++) {
      if (i >= 300) throw new Error("revealOption: the open list did not stop moving")
      await frame()
      const finite = popup.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().iterations !== Infinity)
      await Promise.all(finite.map((a) => a.finished.catch(() => undefined)))
      const box = scroller()
      const starting = popup.hasAttribute("data-starting-style")
      const key = `${starting} ${box?.scrollTop} ${box?.clientHeight} ${el.getBoundingClientRect().top.toFixed(1)}`
      same = !starting && key === last ? same + 1 : 0
      last = key
    }
    const box = scroller()
    if (box) {
      const r = el.getBoundingClientRect()
      const c = box.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (!(r.top >= c.top && r.bottom <= c.bottom && hit !== null && el.contains(hit))) {
        box.scrollTop += r.top - c.top - (c.height - r.height) / 2
        await frame()
        await frame()
      }
    }
    // 一覧が止まった後も候補が viewport の外にあれば、scroll: "none" の click は制限時間まで押さない。原因を示してすぐに失敗する
    const r = el.getBoundingClientRect()
    if (r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth) {
      throw new Error(
        `revealOption: the option is outside the viewport after the list stopped moving (top ${Math.round(r.top)}, bottom ${Math.round(r.bottom)}, viewport height ${window.innerHeight}). ` +
          "Content above the trigger may have changed while the list was open (docs/web/pages/verification-stability.md, section 6, rule 8)."
      )
    }
  })
}

/**
 * 次の押下の、押した位置（pointerdown）と離した位置（pointerup）が、それぞれの時点の target の枠の中にあったかを記録する。
 * 押しても表示が変わらない操作（選べない候補を押す、選んである候補をもう一度選ぶ）で、押せたことを確かめるために使う。
 * 表示が変わらないことだけでは、押してから離すまでの間に位置がずれて押せなかった場合（Issue #67）と区別できない。
 * 押す前に呼び、押した後に pressedInside(page) で [押した位置, 離した位置] の結果を読む。
 * あわせて、呼んだ時点、押した時点、離した時点の文書の scrollTop を記録する（pressScrollTops(page)）。押す操作が文書を
 * scroll していないこと（Issue #67。scroll を止めた一覧やメニューの背後で文書が動くと、押してから離すまでの間に項目が動く）を、
 * 押した後の表示の変化（選んだ後の高さの変化など）と分けて確かめるために使う。
 * 押す要素が pointer-events: none（選べない候補）でも、位置で判定するため使える。
 * あわせて、押したときと離したときのイベントの対象が target か、その子孫だったかを記録する（pressedOnTarget(page)）。
 * 位置が target の枠の中でも、上に重なった要素（Toast など）がイベントを受け取った場合を見つけるために使う
 * （pressedInside は位置だけで判定するため、この場合も true になる）。
 */
export async function recordPress(target: Locator) {
  await target.evaluate((el) => {
    const w = window as unknown as { __fdPressInside?: boolean[]; __fdPressOnTarget?: boolean[]; __fdPressScrollTops?: number[] }
    w.__fdPressInside = []
    w.__fdPressOnTarget = []
    w.__fdPressScrollTops = [document.scrollingElement!.scrollTop]
    for (const type of ["pointerdown", "pointerup"]) {
      const record = (e: Event) => {
        const r = el.getBoundingClientRect()
        const { clientX: x, clientY: y } = e as PointerEvent
        w.__fdPressInside!.push(x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
        w.__fdPressOnTarget!.push(e.target instanceof Node && el.contains(e.target))
        w.__fdPressScrollTops!.push(document.scrollingElement!.scrollTop)
      }
      document.addEventListener(type, record, { capture: true, once: true })
    }
  })
}

/** recordPress の後の押下で、押した位置と離した位置が target の枠の中にあったか（[押した位置, 離した位置]） */
export const pressedInside = (page: Page) => page.evaluate(() => (window as unknown as { __fdPressInside?: boolean[] }).__fdPressInside)

/**
 * recordPress の後の押下で、押したときと離したときのイベントの対象が、target か、その子孫だったか（[押したとき, 離したとき]）。
 * 位置が target の枠の中でも、上に重なった要素（Toast など）が受け取った場合は false になる。
 */
export const pressedOnTarget = (page: Page) => page.evaluate(() => (window as unknown as { __fdPressOnTarget?: boolean[] }).__fdPressOnTarget)

/** recordPress の後の押下で、呼んだ時点、押した時点、離した時点の文書の scrollTop（[呼んだ時点, 押した時点, 離した時点]） */
export const pressScrollTops = (page: Page) =>
  page.evaluate(() => (window as unknown as { __fdPressScrollTops?: number[] }).__fdPressScrollTops)

/**
 * target の枠に重なる Toast の数。閉じる動きの間の Toast（data-ending-style。透明になる途中も押す位置を覆う）を含め、
 * 表示上限で隠れた Toast（data-limited。pointer-events: none）は数えない。
 */
export const toastsOver = (target: Locator) =>
  target.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return [...document.querySelectorAll("[data-slot=toast]:not([data-limited])")].filter((t) => {
      const b = t.getBoundingClientRect()
      return b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top
    }).length
  })

/**
 * Toast の並びが動き終わるまで待つ。表示と閉じる動きの間の Toast（data-starting-style、data-ending-style）がなく、
 * 動き（transform と透明度の transition）が止まり、2 フレームの間に Toast の位置が変わらないこと。
 * 新しい Toast の高さを Base UI が測った後に、上の Toast が動き始める。表示された直後は、動きが始まる前の場合がある。
 */
export async function toastsSettled(page: Page) {
  const settled = () =>
    page.evaluate(async () => {
      const snapshot = () =>
        [...document.querySelectorAll("[data-slot=toast]")].map((t) => {
          const r = t.getBoundingClientRect()
          const moving = t.hasAttribute("data-starting-style") || t.hasAttribute("data-ending-style") || t.getAnimations().some((a) => a.playState === "running")
          return { top: r.top, bottom: r.bottom, moving }
        })
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
      const before = snapshot()
      await frame()
      await frame()
      const after = snapshot()
      return JSON.stringify(before) === JSON.stringify(after) && after.every((t) => !t.moving)
    })
  await expect.poll(settled).toBe(true)
}

/**
 * target の枠の中で、Toast が覆っている位置（document.elementFromPoint が Toast の中の要素になる位置）。なければ null。
 * 中央から順に、枠の中の 15 か所（縦 3 × 横 5）を調べる。
 */
export const coveredPoint = (target: Locator) =>
  target.evaluate((el) => {
    const r = el.getBoundingClientRect()
    for (const fy of [0.5, 0.25, 0.75])
      for (const fx of [0.5, 0.25, 0.75, 0.1, 0.9]) {
        const point = { x: r.left + r.width * fx, y: r.top + r.height * fy }
        if (document.elementFromPoint(point.x, point.y)?.closest("[data-slot=toast]")) return point
      }
    return null
  })

/**
 * 文書をスクロールして、target の下端を Toast の並び（表示上限で隠れた Toast を除く）の上端より 8px 上に置く。
 * 利用者が、通知に覆われた要素を通知の上までスクロールしてから押す操作に当たる。Toast の並びが動き終わってから呼ぶ。
 * Toast の内容を確かめる検品（閉じられない）で使う。文書がそれ以上スクロールできない場合は、覆われたまま残る（toastsOver で確かめる）。
 */
export async function scrollAboveToasts(target: Locator) {
  await target.evaluate((el) => {
    const tops = [...document.querySelectorAll("[data-slot=toast]:not([data-limited])")].map((t) => t.getBoundingClientRect().top)
    if (tops.length === 0) return
    const over = el.getBoundingClientRect().bottom - (Math.min(...tops) - 8)
    if (over > 0) window.scrollBy({ top: over, behavior: "instant" })
  })
}

/**
 * 表示中の Toast を、上（古いもの）から順に閉じるボタンで閉じ、すべてが DOM から外れるまで待つ。
 * 狭い画面では、Toast の並び（下中央）が画面の下の内容を覆う。覆われた要素は、利用者と同じく、通知を閉じてから押す。
 * - 閉じる動きの間の Toast も押す位置を覆うため、DOM から外れるまで待つ。
 * - 上から閉じると、残りの Toast は動かない（Toast の位置は、その下にある新しい Toast の高さで決まる）。下から閉じると、
 *   上の Toast が下へ動き、次に押す閉じるボタンや、その下の内容の上を通る。
 * - 失敗の通知（priority が high）は、F6 で通知の領域へ移るまで支援技術から隠れるため、閉じるボタンを role ではなく
 *   data-slot で探す。
 */
export async function closeToasts(page: Page) {
  const remaining = page.locator("[data-slot=toast]:not([data-ending-style])")
  const pressable = page.locator("[data-slot=toast]:not([data-ending-style]):not([data-limited])")
  for (let n = await remaining.count(); n > 0; n = await remaining.count()) {
    await clickAccepted(pressable.last().locator("[data-slot=toast-close]"))
    // 閉じる前に自動で閉じた Toast があっても、数が減ったことだけを確かめる
    await expect.poll(() => remaining.count()).toBeLessThan(n)
  }
  await expect(page.locator("[data-slot=toast]")).toHaveCount(0)
}
