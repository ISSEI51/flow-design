import { expect, test, type Locator, type Page } from "@playwright/test"

// Item 50：規則のエラー（未入力、文字数、形式）が、配置を変えずに現れることを確かめる検品の部品（spec ではない）。
// エラーは、別の操作を押した mousedown の Blur で現れる（日付と席数は、値を変えた時点）。以前は文が入力欄の下に入り、項目が高くなって、
// 下の操作が動いた。押している操作が動くと、離した位置が操作の外になり、押した操作が失われる（Item 43 の会社名と同じ）。
// 修正の後は、短い文をラベルの行の終わり、アイコンを入力欄の中に示し、全文は入力欄の説明（sr-only の FieldError）で伝える。

/** 描画を count 回待つ */
export const frames = (page: Page, count = 2) =>
  page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let i = 0
        const step = () => (++i >= n ? resolve() : requestAnimationFrame(step))
        requestAnimationFrame(step)
      }),
    count
  )

/**
 * 要素の、いちばん近いスクロールの領域の中での位置（内容の先頭からの距離）。上の内容の高さが変わると変わる。Chromium は scroll anchoring で
 * スクロールの位置を合わせ、画面の上の位置を保つことがあるため、画面の上の位置だけでは、上の内容の変化を見落とす
 */
export const contentTop = (target: Locator) =>
  target.evaluate((el) => {
    let box: Element | null = el.parentElement
    while (box && box !== document.documentElement) {
      const style = getComputedStyle(box)
      if (/(auto|scroll)/.test(style.overflowY) && box.scrollHeight > box.clientHeight) break
      box = box.parentElement
    }
    const top = el.getBoundingClientRect().top
    if (!box || box === document.documentElement) return top + window.scrollY
    return top - box.getBoundingClientRect().top + box.scrollTop
  })

/** 入力欄を含む項目（data-slot=field）。項目が高くなると、下の内容が動く */
export const fieldOf = (control: Locator) => control.locator("xpath=ancestor::*[@data-slot='field'][1]")

export type RuleErrorExpectation = {
  /** ラベルの行の終わりの短い文。null は短い文を置かない（入力欄の近くの文が、すでに規則を示す） */
  short: string | null
  /** 入力欄の説明（aria-describedby）になる全文 */
  full: string
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** 表示の確認：短い文、入力欄の中のアイコン、全文（入力欄の説明）。入力欄の下に見える文を足さない */
export async function expectRuleError(control: Locator, expected: RuleErrorExpectation) {
  const field = fieldOf(control)
  // ラベルの行（FieldLabelRow）。修正の前の画面にはないため、ここで失敗する（boundingBox の待ちで時間切れにしない）
  await expect(field.locator("[data-slot=field-label-row]"), "the field has no label row (FieldLabelRow)").toBeVisible()
  const status = field.locator("[data-slot=field-status]")
  if (expected.short === null) await expect(status).toHaveCount(0)
  else await expect(status).toHaveText(expected.short)
  await expectShortFits(control)
  // アイコンは入力欄の箱の中に置く
  const icon = field.locator("[data-slot=field-control-icon]")
  await expect(icon).toBeVisible()
  const c = (await control.boundingBox())!
  const i = (await icon.boundingBox())!
  expect(i.x).toBeGreaterThanOrEqual(c.x)
  expect(i.x + i.width).toBeLessThanOrEqual(c.x + c.width)
  expect(i.y).toBeGreaterThanOrEqual(c.y)
  expect(i.y + i.height).toBeLessThanOrEqual(c.y + c.height)
  await expect(control).toHaveAttribute("aria-invalid", "true")
  await expect(control).toHaveAccessibleDescription(new RegExp(escape(expected.full)))
  const errors = field.locator("[data-slot=field-error]")
  await expect(errors).toHaveCount(1)
  await expect(errors).toHaveText(expected.full)
  await expect(errors).toHaveClass(/sr-only/)
}

/**
 * control に規則のエラーがまだ出ていない状態で、target を押す（mousedown で control の Blur が起き、エラーが現れる）。
 * 押している間に、項目の高さと target の位置が変わらないこと、離した後に target へ click が届くことを確かめる。
 * 新しい表示（短い文、アイコン、全文）は、位置の確認の後に確かめる（修正の前の画面でも、位置の確認まで進む）
 */
export async function pressWhileRuleErrorAppears(page: Page, control: Locator, target: Locator, expected: RuleErrorExpectation) {
  await expect(control).toBeFocused()
  await expect(control).not.toHaveAttribute("aria-invalid", "true")
  await center(target)
  await frames(page)
  // フォーカスがあり、エラーのない入力欄の末尾の余白（WebKit は、フォーカスのある入力欄の余白が変わるとページをスクロールする）
  const padding = await paddingEnd(control)
  const field = fieldOf(control)
  const fieldBefore = (await field.boundingBox())!
  const before = (await target.boundingBox())!
  const contentBefore = await contentTop(target)
  await target.evaluate((el) => {
    const w = window as unknown as { __fdRuleErrorClicks?: number }
    w.__fdRuleErrorClicks = 0
    el.addEventListener("click", () => void (w.__fdRuleErrorClicks = (w.__fdRuleErrorClicks ?? 0) + 1))
  })
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  let during: { x: number; y: number } | null = null
  let fieldDuring: { height: number } | null = null
  let contentDuring: number | null = null
  try {
    await expect(control).toHaveAttribute("aria-invalid", "true")
    await frames(page)
    during = (await target.boundingBox())!
    fieldDuring = (await field.boundingBox())!
    contentDuring = await contentTop(target)
  } finally {
    await page.mouse.up()
  }
  expect(fieldDuring!.height, "the field became taller when the rule error appeared").toBeCloseTo(fieldBefore.height, 0)
  // 押している操作より上の内容が変わらない（Record Create の地域の推定は、以前は電話番号のエラーが出ると消え、下の項目が 48px 上へ動いた。
  // Chromium は scroll anchoring で画面の上の位置を保ったため、画面の上の位置の確認だけでは通った）
  expect(contentDuring!, "content above the pressed control changed height when the rule error appeared").toBeCloseTo(contentBefore, 0)
  expect(during!.y, "the pressed control moved while it was pressed").toBeCloseTo(before.y, 0)
  expect(during!.x).toBeCloseTo(before.x, 0)
  // ラベルを押した場合は、ラベルが関連付けた操作要素へ送る click も数える（1 回以上）。動いた場合は、離した位置の click が target に届かない（0 回）
  await expect.poll(() => page.evaluate(() => (window as unknown as { __fdRuleErrorClicks?: number }).__fdRuleErrorClicks ?? 0), { message: "the press did not reach the control" }).toBeGreaterThanOrEqual(1)
  await expectRuleError(control, expected)
  // エラーを示しても、末尾の余白は変わらない（フォーカスの有無にも関係しない）
  expect(await paddingEnd(control), "the end padding of the control changed").toBe(padding)
  await expectShortFitsAt320(page, control)
}

export type TapRecord = {
  type: string
  /** target の上端と高さ（画面の座標） */
  top: number
  height: number
  /** イベントの対象が target か、その中の要素か */
  onTarget: boolean
  /** notice の見えている文（p[aria-hidden=true]）と data-held。notice を渡さない場合は null */
  text: string | null
  held: boolean | null
}

/**
 * タッチのタップ（page.touchscreen.tap。タッチの project で使う）で、control に規則のエラーがまだ出ていない状態の target を、
 * target の高さの at の位置（0〜1）でタップする。PR #119 のレビューの M1：タッチのタップでは、Blur は pointerup と touchend の後の
 * 互換の mousedown で起き、mouseup はその後の配置で当たり判定をする。mousedown と mouseup の間に target が動くか高さが変わると、
 * 離した位置が target の外になり、click は target に届かない（共通の祖先に届く）。マウスで押す確認（pressWhileRuleErrorAppears）は、
 * Blur が pointerup の前に起きるため、これを見つけられなかった。
 * window の捕捉で、pointerdown から click までの各イベントの時点の target の位置と高さ、notice の見えている文と data-held を記録する。
 * 確かめること：エラーが現れる、pointerdown から mouseup まで target の上端と高さが変わらない、click が target に届く。
 * click の時点の位置は確かめない（click の対象は mouseup の時点で決まっている。holdWhilePressed は click の捕捉で保持を終え、文を変える）
 */
export async function tapWhileRuleErrorAppears(page: Page, control: Locator, target: Locator, notice: Locator | null, at = 0.2) {
  await expect(control).toBeFocused()
  await expect(control).not.toHaveAttribute("aria-invalid", "true")
  await frames(page)
  await target.evaluate((t, n) => {
    const w = window as unknown as { __fdTap?: TapRecord[]; __fdTapStop?: () => void }
    const records: TapRecord[] = []
    w.__fdTap = records
    const record = (e: Event) => {
      const r = t.getBoundingClientRect()
      records.push({
        type: e.type,
        top: r.top,
        height: r.height,
        onTarget: e.target instanceof Node && t.contains(e.target),
        text: n ? (n.querySelector("p[aria-hidden=true]")?.textContent ?? null) : null,
        held: n ? n.hasAttribute("data-held") : null,
      })
    }
    const types = ["pointerdown", "pointerup", "touchend", "mousedown", "mouseup", "click"]
    for (const type of types) window.addEventListener(type, record, true)
    w.__fdTapStop = () => types.forEach((type) => window.removeEventListener(type, record, true))
  }, notice ? await notice.elementHandle() : null)
  const box = (await target.boundingBox())!
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * at)
  await expect(control).toHaveAttribute("aria-invalid", "true")
  await expect.poll(() => page.evaluate(() => (window as unknown as { __fdTap: TapRecord[] }).__fdTap.some((r) => r.type === "click")), { message: "the tap dispatched no click" }).toBe(true)
  const records = await page.evaluate(() => {
    const w = window as unknown as { __fdTap: TapRecord[]; __fdTapStop: () => void }
    w.__fdTapStop()
    return w.__fdTap
  })
  const types = records.map((r) => r.type)
  // タッチのタップの順序（Chromium と WebKit）：pointerdown、pointerup、touchend、互換の mousedown（Blur）、mouseup、click
  expect(types, "the tap did not dispatch the touch and compatibility mouse events in order").toEqual(["pointerdown", "pointerup", "touchend", "mousedown", "mouseup", "click"])
  const down = records[0]
  for (const r of records.slice(1, -1)) {
    expect({ event: r.type, top: r.top, height: r.height }, `the tapped control moved or changed height by ${r.type}`).toEqual({ event: r.type, top: down.top, height: down.height })
  }
  expect(records.at(-1)!.onTarget, "the tap did not reach the control (the click went to another element)").toBe(true)
  return records
}

const paddingEnd = (control: Locator) => control.evaluate((el) => getComputedStyle(el).paddingInlineEnd)

/** 押す操作を画面の中央に置く（下端の固定の操作の帯に重ならない。WebKit は、帯に一部が隠れた入力欄を押すと、フォーカスで入力欄が見えるようにスクロールする） */
const center = (target: Locator) => target.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }))

/** ラベルの行の短い文が、折り返さず、省略されず、ラベルに重ならない（行の高さはラベルの高さのまま）。短い文がない場合は、行の高さだけを確かめる */
export async function expectShortFits(control: Locator) {
  const field = fieldOf(control)
  const fit = await field.evaluate((el) => {
    const row = el.querySelector("[data-slot=field-label-row]")!.getBoundingClientRect()
    const label = el.querySelector("[data-slot=field-label]")!.getBoundingClientRect()
    const status = el.querySelector<HTMLElement>("[data-slot=field-status]")
    const s = status?.getBoundingClientRect()
    return {
      width: window.innerWidth,
      row: row.height,
      label: label.height,
      status: status ? { text: status.textContent, truncated: status.scrollWidth > status.clientWidth, overlap: s!.left < label.right, height: s!.height } : null,
    }
  })
  const at = `${fit.width}px`
  expect(fit.row, `the label row became taller than the label at ${at}`).toBeCloseTo(fit.label, 0)
  if (!fit.status) return
  expect(fit.status.truncated, `the short text "${fit.status.text}" is truncated at ${at}`).toBe(false)
  expect(fit.status.overlap, `the short text overlaps the label at ${at}`).toBe(false)
  expect(fit.status.height, `the short text wraps at ${at}`).toBeLessThanOrEqual(fit.label + 0.5)
}

/**
 * デスクトップの project では、最後に幅を 320px にして、短い文が収まることを確かめる（エラーは残る）。
 * モバイルの project は、その端末の幅（393px、412px）で確かめる
 */
async function expectShortFitsAt320(page: Page, control: Locator) {
  if (test.info().project.use.isMobile) return
  await page.setViewportSize({ width: 320, height: 800 })
  await frames(page)
  await expect(control).toHaveAttribute("aria-invalid", "true")
  await expectShortFits(control)
}

/**
 * act（値の入力、フォーカスの移動）で control に規則のエラーが現れる場合に、項目の高さと target の位置が変わらないことを確かめる。
 * 日付と席数のエラーは値を変えた時点で現れ、組織名のエラーは Tab で次へ移った時点で現れる
 */
export async function actWhileRuleErrorAppears(page: Page, control: Locator, target: Locator, act: () => Promise<void>, expected: RuleErrorExpectation) {
  await expect(control).not.toHaveAttribute("aria-invalid", "true")
  await center(target)
  await frames(page)
  const field = fieldOf(control)
  const fieldBefore = (await field.boundingBox())!
  const before = (await target.boundingBox())!
  const contentBefore = await contentTop(target)
  await act()
  await expect(control).toHaveAttribute("aria-invalid", "true")
  await frames(page)
  const fieldAfter = (await field.boundingBox())!
  const after = (await target.boundingBox())!
  expect(fieldAfter.height, "the field became taller when the rule error appeared").toBeCloseTo(fieldBefore.height, 0)
  expect(await contentTop(target), "content above the control below changed height when the rule error appeared").toBeCloseTo(contentBefore, 0)
  expect(after.y, "the control below moved when the rule error appeared").toBeCloseTo(before.y, 0)
  expect(after.x).toBeCloseTo(before.x, 0)
  await expectRuleError(control, expected)
  await expectShortFitsAt320(page, control)
}

// ------------------------------------------------------------------ 文字を大きくした画面（Item 50、PR #112 の独立レビュー M1）
// ラベルの行の短い文は、以前は収まらない部分を省いた（truncate）。ブラウザーの文字の大きさを 20px にした 320px の幅で、30 例のうち
// 11〜13 例が一部しか見えなかった（全文は sr-only で画面にない）。修正の後は、収まらない場合に短い文を次の行へ送り、省かない
// （FieldLabelRow、FieldStatus）。既定の文字の大きさでは、短い文はラベルと同じ行にあり、配置は変わらない。

export type TextSize = { width: number; height: number; font: number }
/**
 * 既定の文字の大きさ（16px）の画面。短い文はラベルと同じ 1 行にあり、短い文が現れても入力欄と下の操作は動かない。
 * 320px は、短い文の長さを決める基準の幅（docs/web/components/forms.md）。2 列の行（開始日と終了日）は 320px では 1 列で、
 * 2 列に切り替わる幅（480px 前後）で最も狭くなるため、その項目は ShortTextCase の widths で幅を足す（PR #132 の独立レビュー M1）
 */
export const DEFAULT_TEXT_SIZES: readonly TextSize[] = [
  { width: 1280, height: 900, font: 16 },
  { width: 390, height: 844, font: 16 },
  { width: 320, height: 800, font: 16 },
]
/** 文字を大きくした画面（ブラウザーの文字の大きさ 20px で幅 320px、24px で幅 390px）。短い文は省かれず、すべて見える */
export const ENLARGED_TEXT_SIZES: readonly TextSize[] = [
  { width: 320, height: 800, font: 20 },
  { width: 390, height: 844, font: 24 },
]
export const sizeName = (s: TextSize) => `${s.width}px, ${s.font}px text`

/**
 * 画面の幅と、ルートの文字の大きさを変え、target を画面の中央に置く。ルートの文字の大きさは、ブラウザーの文字の大きさの設定に当たる
 * （Flow Design は html の font-size を指定せず、文字の大きさと多くの幅を rem で決める）
 */
export async function setTextSize(page: Page, size: TextSize, target: Locator) {
  await page.setViewportSize({ width: size.width, height: size.height })
  await page.evaluate((font) => void (document.documentElement.style.fontSize = font === 16 ? "" : `${font}px`), size.font)
  await frames(page, 3)
  // 幅を rem で決める部品は、文字の大きさを変えると transition で幅を変える（Sidebar の幅。1280px の検証画面の設定は、終わる前に測ると
  // 内容が 1〜7px 横にずれていた）。終わってから測る
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => "transitionProperty" in a).map((a) => a.finished.then(() => undefined, () => undefined))))
  await target.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }))
  await frames(page)
}

/**
 * ラベルの行の高さと、入力欄と下の操作の位置（項目の上端と左端からの距離）。1 回の evaluate で測る。項目からの距離にするのは、
 * ページのスクロールと固定の Dialog の位置に左右されないため（画面の幅を変えるとページのスクロールの位置が変わり、固定の Dialog の中の
 * 入力欄は、スクロールの領域の中の位置で比べると、動いていなくても動いたように見えた）
 */
async function positionsOf(field: Locator, label: Locator, control: Locator, below: Locator) {
  const handles = await Promise.all([field, label.locator("xpath=.."), control, below].map((l) => l.elementHandle()))
  return field.page().evaluate((els) => {
    const [f, row, c, b] = els.map((el) => el!.getBoundingClientRect())
    return { row: row.height, control: c.top - f.top, controlX: c.left - f.left, below: b.top - f.top, belowX: b.left - f.left }
  }, handles)
}

/**
 * 短い文が省かれず、すべて見える。省略（text-overflow）とはみ出しの切り取りは scrollWidth が clientWidth を超えることで分かる。
 * そのうえで、描画された文字を 1 文字ずつ確かめる：どの文字の箱も、短い文の要素の中、画面の幅の中、はみ出しを隠す祖先の中にある
 */
export async function expectShortVisible(status: Locator, expected: string, at: string) {
  await expect(status).toBeVisible()
  await expect(status).toHaveText(expected)
  const m = await status.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const glyphs: { char: string; left: number; right: number; top: number; bottom: number }[] = []
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? ""
      for (let i = 0; i < text.length; i++) {
        if (/\s/.test(text[i])) continue
        const range = document.createRange()
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const r = range.getBoundingClientRect()
        glyphs.push({ char: text[i], left: r.left, right: r.right, top: r.top, bottom: r.bottom })
      }
    }
    const outside = (r: { left: number; right: number }, b: { left: number; right: number }) => r.left < b.left - 0.5 || r.right > b.right + 0.5
    const notInBox = glyphs.filter((g) => outside(g, box)).map((g) => g.char)
    const offScreen = glyphs.filter((g) => outside(g, { left: 0, right: document.documentElement.clientWidth })).map((g) => g.char)
    const clipped: string[] = []
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const s = getComputedStyle(a)
      if (s.overflowX === "visible" && s.overflowY === "visible") continue
      const b = a.getBoundingClientRect()
      const hidden = glyphs.filter((g) => outside(g, b) || g.top < b.top - 0.5 || g.bottom > b.bottom + 0.5)
      if (hidden.length) clipped.push(`${a.tagName.toLowerCase()}[data-slot=${a.getAttribute("data-slot")}]: ${hidden.map((g) => g.char).join("")}`)
    }
    return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, glyphs: glyphs.length, notInBox: notInBox.join(""), offScreen: offScreen.join(""), clipped }
  })
  expect(m.scrollWidth, `the short text "${expected}" is cut at ${at} (scrollWidth ${m.scrollWidth} > clientWidth ${m.clientWidth})`).toBeLessThanOrEqual(m.clientWidth)
  expect(m.glyphs, `the short text "${expected}" has no rendered characters at ${at}`).toBe(expected.replace(/\s/g, "").length)
  expect(m.notInBox, `characters of "${expected}" are drawn outside the short text box at ${at}`).toBe("")
  expect(m.offScreen, `characters of "${expected}" are outside the screen at ${at}`).toBe("")
  expect(m.clipped, `characters of "${expected}" are clipped by an ancestor at ${at}`).toEqual([])
}

/** 既定の文字の大きさの配置：短い文はラベルと同じ 1 行にあり（行の高さはラベルの高さ）、ラベルに重ならない */
export async function expectShortOnLabelLine(status: Locator, label: Locator, at: string) {
  const row = status.locator("xpath=..")
  const r = (await row.boundingBox())!
  const l = (await label.boundingBox())!
  const s = (await status.boundingBox())!
  expect(r.height, `the label row became taller than the label at ${at}`).toBeCloseTo(l.height, 0)
  expect(s.y, `the short text is not on the label line at ${at}`).toBeGreaterThanOrEqual(r.y - 0.5)
  expect(s.y + s.height, `the short text is not on the label line at ${at}`).toBeLessThanOrEqual(r.y + r.height + 0.5)
  expect(s.x, `the short text overlaps the label at ${at}`).toBeGreaterThanOrEqual(l.x + l.width)
}

export type ShortTextCase = {
  /** 短い文を出すために値を入れる入力欄 */
  control: Locator
  /** 短い文を示すラベルの行を持つ入力欄（既定は control。郵便番号からの補完の結果は、住所のラベルの行に示す） */
  target?: Locator
  value: string
  /** 値を変えた時点で短い文が現れる（日付、郵便番号からの補完）。指定しない場合は Blur で現れる */
  change?: boolean
  /** 項目の中の短い文の要素。既定は [data-slot=field-status]（FieldLabelRow の status） */
  status?: string
  short: string
  /** 項目の下の操作か内容 */
  below: Locator
  /**
   * 既定の文字の大きさ（16px）で、ほかに確かめる幅。行が最も狭くなる幅を渡す（2 列の行は、2 列に切り替わる幅。検証画面は Sidebar が
   * 現れる 768px）。短い文はラベルと同じ 1 行にあり、短い文が現れても配置が変わらないことを確かめる
   */
  widths?: readonly number[]
}

/**
 * 短い文を出し、文字の大きさと画面の幅を変えて確かめる（Item 50、PR #112 の独立レビュー M1）。
 * - 16px の 1280px、390px、320px と c.widths：短い文は省かれずにラベルと同じ 1 行にあり、短い文が現れても、ラベルの行の高さ、
 *   入力欄と下の操作の位置が変わらない（短い文は、既定の文字の大きさでは行に収まる長さにする）。
 * - 20px の 320px と 24px の 390px：短い文がすべて見える。行が高くなる場合、入力欄はラベルの行が高くなった分だけ動く（ほかは変わらない）。
 *   動いた距離は、添付の label-row-moves（JSON）に残す。
 * 修正の前（収まらない部分を省いた）は、短い文が収まらない画面の expectShortVisible で失敗する
 */
export async function checkShortTextSizes(page: Page, c: ShortTextCase) {
  const target = c.target ?? c.control
  const field = fieldOf(target)
  const status = field.locator(c.status ?? "[data-slot=field-status]")
  const label = field.locator("[data-slot=field-label]").first()
  const sizes = [...DEFAULT_TEXT_SIZES, ...(c.widths ?? []).map((width) => ({ width, height: 900, font: 16 })), ...ENLARGED_TEXT_SIZES]
  // 文字の幅で配置が決まるため、フォントを読み終えてから測る
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  if (!c.change) {
    // 値を先に入れる（Blur の前は短い文がない）。入れた値で変わる配置を、短い文の動きに数えない
    await c.control.focus()
    if (c.value === "") await c.control.fill("x")
    await c.control.fill(c.value)
    await expect(c.control).toBeFocused()
  }
  await expect(status).toHaveCount(0)
  const before = []
  for (const size of sizes) {
    await setTextSize(page, size, target)
    before.push(await positionsOf(field, label, target, c.below))
  }
  await setTextSize(page, sizes[0], target)
  if (c.change) await c.control.fill(c.value)
  else await c.control.blur()
  await expect(status).toHaveText(c.short)
  const moves: { size: string; row: number; control: number; below: number }[] = []
  for (const [i, size] of sizes.entries()) {
    await setTextSize(page, size, target)
    const at = sizeName(size)
    await expectShortVisible(status, c.short, at)
    const after = await positionsOf(field, label, target, c.below)
    moves.push({ size: at, row: after.row - before[i].row, control: after.control - before[i].control, below: after.below - before[i].below })
    if (size.font === 16) {
      await expectShortOnLabelLine(status, label, at)
      expect(after.row, `the label row became taller when the short text appeared at ${at}`).toBeCloseTo(before[i].row, 0)
      expect(after.control, `the input moved when the short text appeared at ${at}`).toBeCloseTo(before[i].control, 0)
      expect(after.controlX).toBeCloseTo(before[i].controlX, 0)
      expect(after.below, `the control below moved when the short text appeared at ${at}`).toBeCloseTo(before[i].below, 0)
      expect(after.belowX).toBeCloseTo(before[i].belowX, 0)
    } else {
      // 文字を大きくした画面：入力欄は、ラベルの行が高くなった分だけ動く
      expect(after.control - before[i].control, `the input moved by more or less than the label row grew at ${at}`).toBeCloseTo(after.row - before[i].row, 0)
    }
  }
  await test.info().attach("label-row-moves", { body: JSON.stringify({ short: c.short, moves }, null, 1), contentType: "application/json" })
  await page.evaluate(() => void (document.documentElement.style.fontSize = ""))
}
