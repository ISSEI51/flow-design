import type { Locator, Page, TestInfo } from "@playwright/test"

// WebKit のポインターの入力が、ページに正しく届くことを確かめる（届かない間は、届くまで待つ）。
// collectPageErrors(test) が、ページを開くすべての spec に適用する。
//
// 対処する事象（調査の記録は docs/web/pages/verification-stability.md）
//   macOS で Mission Control を表示している間と、Space を切り替える動きの間、Playwright の WebKit（ヘッドレス。画面の外に
//   置いたウィンドウ）は、マウスの入力を正しく受け取らない。
//   - マウスの移動（page.mouse.move、locator.hover）：イベントがページに届かない。Playwright は、イベントを 1 件も
//     受け取らなかった場合を成功として扱う（注入スクリプトの setupHitTargetInterceptor の stop。「イベントがなければ
//     動いているものとみなす」）ため、hover() は何も起こさずに成功を返す
//   - 開閉の動きの間：座標が縮小・移動されて届く（押した位置と違う位置に届く）
//   - 押下（locator.click）：座標が NaN の PointerEvent と、座標が (0, 0) の MouseEvent が <html> に届く。Playwright が
//     対象の確認で検出し、操作をやり直す（page-errors.ts の「確認済みの環境の事象」）。やり直しのたびに、対象を表示領域に
//     入れるスクロールの位置合わせ（末尾、中央、先頭）を変える
//   タッチ（tap）、キーボード、ページの状態（フォーカス、表示領域）は影響を受けない。Chromium（ヘッドレスのシェル）は影響を受けない。
//
// 方法
//   ページの中で、信頼された（isTrusted）mousemove の最後の座標と通し番号を記録する（初期化スクリプト）。
//   1. 操作の前の確認（locator の click、dblclick、check、uncheck、setChecked、hover、dragTo）
//      ポインターを、いまの位置（最後に届いた mousemove の座標。まだなければ (0, 0)）へ動かし、新しい mousemove が
//      その座標（±1px）に届くことを確かめる。届かない、または座標がずれている間は、100ms ごとにやり直し、操作を始めない。
//      位置を変えない移動のため、ポインターの下の要素は変わらない（利用者のポインターが、その場でわずかに動いた場合と同じ）。
//      入力が正しく届く状態で操作を始めるため、Playwright のやり直しが起きない
//   2. 操作の後の確認
//      - page.mouse.move(x, y)：新しい mousemove が (x, y)（±1px）に届いたこと
//      - page.mouse.click(x, y)：届くことを確かめた移動の後に押す
//      - locator.hover()：新しい mousemove が対象の要素の範囲（±1px）に届いたこと
//      届いていなければ、100ms 後に操作をやり直す
//   WebKit は、同じ座標への移動と、無効なフォームの部品の上への移動でも mousemove を発生させる（調査で確認）。
//   表示領域の外と iframe の中は、ページの文書の記録で確かめられないため、確かめない。
//   届くまで続ける（検品の制限時間の中で）。届かないまま先へ進むと、「ホバーしても変わらない」のような確認が、
//   ホバーしないまま成功するためである。やり直した場合は、注記と標準出力の 1 行（POINTER-GUARD）に、最初のやり直しと、
//   届いた時点を記録する。
//
// 検品を弱めないこと
//   利用者の操作（ポインターを要素の上に置く、点へ動かす）が実際に行われたこと、行える状態であることを確かめるだけで、
//   製品の状態と期待値は見ない。製品がホバーや押下に反応しない不具合は、従来どおり後続の検品が失敗にする。入力が届かない間は
//   先へ進まないため、確かめる内容は減らない（届かないまま成功していた確認が、成功しなくなる）。

const RETRY_INTERVAL_MS = 100

type PointerState = { seq: number; x: number; y: number }
declare global {
  interface Window {
    __fdPointer?: PointerState
  }
}

type Point = { x: number; y: number }
type Guard = { info: TestInfo; move: Page["mouse"]["move"] }
const guarded = new WeakMap<Page, Guard>()
const PATCHED = Symbol.for("flow-design.pointer-guard")
/** 操作の前に、入力が届くことを確かめる locator の操作（マウスを使うもの） */
export const POINTER_ACTIONS = ["click", "dblclick", "check", "uncheck", "setChecked", "hover", "dragTo"] as const

function note(info: TestInfo, action: string, attempts: number, ms: number, delivered: boolean) {
  const record = { test: info.titlePath.join(" › "), project: info.project.name, action, attempts, ms, delivered }
  info.annotations.push({
    type: "pointer-guard",
    description: delivered ? `${action}：${attempts} 回目で入力が届いた（${ms}ms）` : `${action}：入力が届いていない。届くまでやり直す`,
  })
  console.log(`POINTER-GUARD ${JSON.stringify(record)}`)
}

/** いまのポインターの位置（最後に届いた mousemove の座標。まだなければ (0, 0)）と、通し番号。記録がない文書では undefined */
const pointer = (page: Page) =>
  page
    .evaluate(() => {
      const p = window.__fdPointer
      return p ? { seq: p.seq, x: Number.isFinite(p.x) ? p.x : 0, y: Number.isFinite(p.y) ? p.y : 0 } : undefined
    })
    .catch(() => undefined)

/**
 * 操作を実行し、ページに届いたことを確かめる。届いていなければ、届くまでやり直す。実行した回数を返す。
 * act は、操作の前のポインターの位置を受け取る。confirm は、届いた（true）、届いていない（false）、確かめられない
 * （undefined。記録がない文書、表示領域の外、iframe の中、ページの移動中）のいずれかを返す。確かめられない場合は、やり直さない。
 * retryInterval は、検品（pointer-guard.spec.ts）のための引数
 */
export async function deliver(
  page: Page,
  action: string,
  act: (at: Point) => Promise<void>,
  confirm: (before: number, at: Point) => Promise<boolean | undefined>,
  retryInterval = RETRY_INTERVAL_MS
) {
  const info = guarded.get(page)?.info
  const start = Date.now()
  for (let attempts = 1; ; attempts++) {
    const before = await pointer(page)
    await act(before ?? { x: 0, y: 0 })
    if (!info || !before) return attempts
    const delivered = await confirm(before.seq, before).catch(() => undefined)
    if (delivered !== false) {
      if (attempts > 1) note(info, action, attempts, Date.now() - start, true)
      return attempts
    }
    if (attempts === 1) note(info, action, attempts, Date.now() - start, false)
    // ページの時計（page.clock）に左右されないよう、Node のタイマーで待つ
    await new Promise((resolve) => setTimeout(resolve, retryInterval))
  }
}

/** page.mouse.move(x, y) の後、新しい mousemove が (x, y) に届いたか */
export const movedTo = (page: Page, x: number, y: number, before: number) =>
  page.evaluate(
    ([x, y, before]) => {
      const p = window.__fdPointer
      if (!p) return undefined
      // 表示領域の外への移動は、ページにイベントが届かない
      if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return undefined
      // iframe の上への移動は、中の文書に届く（この文書の記録では確かめられない）
      if (document.elementFromPoint(x, y) instanceof HTMLIFrameElement) return undefined
      return p.seq > before && Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1
    },
    [x, y, before] as const
  )

/** locator.hover() の後、新しい mousemove が対象の要素の範囲に届いたか */
export const hovered = (locator: Locator, before: number) =>
  locator.evaluate((el, before) => {
    const p = window.__fdPointer
    // iframe の中の要素は、中の文書の記録になる（通し番号を、ページの文書のものと比べられない）
    if (!p || window !== window.top) return undefined
    const r = el.getBoundingClientRect()
    return p.seq > before && p.x >= r.left - 1 && p.x <= r.right + 1 && p.y >= r.top - 1 && p.y <= r.bottom + 1
  }, before)

/**
 * 操作の前の確認：ポインターを、いまの位置へ動かし、その座標に届くことを確かめる。届くまで待つ。実行した回数を返す。
 * move と retryInterval は、検品（pointer-guard.spec.ts）のための引数（既定は、確認を通らない page.mouse.move）
 */
export async function pointerReady(page: Page, move?: Page["mouse"]["move"], retryInterval = RETRY_INTERVAL_MS) {
  const guard = guarded.get(page)
  if (!guard) return 0
  const raw = move ?? guard.move
  return deliver(
    page,
    "pointer-ready",
    (at) => raw(at.x, at.y),
    (before, at) => movedTo(page, at.x, at.y, before),
    retryInterval
  )
}

function patchLocator(page: Page) {
  // Locator は、作るたびに新しいオブジェクトになる。共通の prototype を、ワーカーで 1 回だけ置き換える
  type Action = (this: Locator, ...args: unknown[]) => Promise<unknown>
  const proto = Object.getPrototypeOf(page.locator(":root")) as Record<(typeof POINTER_ACTIONS)[number], Action> & { [PATCHED]?: true }
  if (proto[PATCHED]) return
  for (const name of POINTER_ACTIONS) {
    const raw = proto[name]
    proto[name] = async function (this: Locator, ...args: unknown[]) {
      const page = this.page()
      if (!guarded.has(page)) return raw.apply(this, args)
      await pointerReady(page)
      if (name !== "hover" || (args[0] as { trial?: boolean } | undefined)?.trial) return raw.apply(this, args)
      await deliver(
        page,
        "locator.hover",
        async () => void (await raw.apply(this, args)),
        (before) => hovered(this, before)
      )
    }
  }
  proto[PATCHED] = true
}

/** ページに、ポインターの入力の確認を取り付ける（WebKit だけ）。ページを移動する前に呼ぶ */
export async function installPointerGuard(page: Page, browserName: string, info: TestInfo) {
  if (browserName !== "webkit") return
  await page.addInitScript(() => {
    const state: PointerState = { seq: 0, x: NaN, y: NaN }
    Object.defineProperty(window, "__fdPointer", { value: state })
    window.addEventListener(
      "mousemove",
      (e) => {
        // Mission Control の表示中の MouseEvent は、clientX が 0、pageX が NaN になる。座標が有限のものだけを数える
        if (!e.isTrusted || ![e.clientX, e.clientY, e.pageX, e.pageY].every(Number.isFinite)) return
        state.seq += 1
        state.x = e.clientX
        state.y = e.clientY
      },
      true
    )
  })
  const mouse = page.mouse
  const move = mouse.move.bind(mouse)
  const click = mouse.click.bind(mouse)
  guarded.set(page, { info, move })
  mouse.move = async (x, y, options) => {
    await deliver(page, "mouse.move", () => move(x, y, options), (before) => movedTo(page, x, y, before))
  }
  mouse.click = async (x, y, options) => {
    await mouse.move(x, y)
    await click(x, y, options)
  }
  patchLocator(page)
}
