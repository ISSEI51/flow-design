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
