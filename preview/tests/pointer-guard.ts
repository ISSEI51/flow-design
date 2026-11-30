import type { Locator, Page, TestInfo } from "@playwright/test"

// WebKit のポインターの入力が、ページに正しく届くことを確かめる（届かない間は、届くまで待つ）。
// collectPageErrors(test) が、ページを開くすべての spec に適用する。
//
// 対処する事象（調査の記録は docs/web/pages/verification-stability.md）
//   macOS で Mission Control を表示している間と、Space を切り替える動きの間、Playwright の WebKit（ヘッドレス。画面の外に
//   置いたウィンドウ）は、マウスの入力を正しく受け取らない。表示領域の大きさを変えた直後（page.setViewportSize の後の
//   約 100ms）も、座標がずれるか、届かない。
//   - マウスの移動（page.mouse.move、locator.hover）：イベントがページに届かない。Playwright は、イベントを 1 件も
//     受け取らなかった場合を成功として扱う（注入スクリプトの setupHitTargetInterceptor の stop。「イベントがなければ
//     動いているものとみなす」）ため、hover() は何も起こさずに成功を返す
//   - 開閉の動きの間：座標が縮小・移動されて届く（押した位置と違う位置に届く）
//   - 押下（locator.click）：座標が NaN の PointerEvent と、座標が (0, 0) の MouseEvent が <html> に届く。Playwright が
//     対象の確認で検出し、操作をやり直す（page-errors.ts の「確認済みの環境の事象」）。やり直しのたびに、対象を表示領域に
//     入れるスクロールの位置合わせ（末尾、中央、先頭）を変える
//   タッチ（tap）、キーボード、ページの状態（フォーカス、表示領域）は影響を受けない。
//
// 方法
//   ページの中で、信頼された（isTrusted）マウスの pointermove の最後の座標と通し番号、pointerdown の件数を記録する
//   （初期化スクリプト）。pointermove は、pointerdown の既定の動作を止めたドラッグの間も発生する（mousemove は発生しない）。
//   pointerdown は、無効なフォームの部品を押した場合も発生する（調査で確認）。
//   ポインターの実際の位置は、検品の側で追跡する（POINTER_ACTIONS と page.mouse の操作の後の位置。ページの記録は、
//   文書を読み込み直すと失われるため）。
//   1. 操作の前の確認（POINTER_ACTIONS の locator の操作）
//      ポインターを、いまの位置へ動かし、新しい pointermove がその座標（±1px）に届くことを確かめる。届かない、または
//      座標がずれている間は、100ms ごとにやり直し、操作を始めない。位置を変えない移動のため、ポインターの下の要素は
//      変わらない。ページには、その位置の pointermove と mousemove が 1 組多く届く（利用者のポインターが、その場で
//      わずかに動いた場合と同じ。製品の pointermove の処理も実行される）。
//      いまの位置がわからない場合（下記）と、ページに記録がない場合は、動かさずに操作を始める
//   2. 操作の後の確認
//      - page.mouse.move(x, y)：新しい pointermove が (x, y)（±1px）に届いたこと
//      - page.mouse.click(x, y)、dblclick(x, y)：届くことを確かめた移動の後に押す
//      - locator.hover()：新しい pointermove が対象の要素の範囲（±1px）に届いたこと
//      - locator.click()、dblclick()：新しい pointerdown が届いたこと。操作の前の確認の直後に Space の切り替えが始まると、
//        移動と押下のイベントが 1 件も届かないまま、Playwright が成功を返すことがある（hover と同じ経路）。
//        座標が有限の pointerdown が 1 件も届いていない場合は、対象の要素は押されていないため、やり直せる。
//        同じ origin の iframe の中に届いた pointerdown も数える。やり直す前に、最初の試行の後に pointerdown が
//        届いていないことを、もう一度確かめる（遅れて届いた場合に、2 回押さないため）。trial と force の指定がある場合、
//        対象が埋め込みの文書（iframe など）を含み、届いたことを確かめられない場合は、やり直さない
//      届いていなければ、100ms 後に操作をやり直す
//      押下の途中（pointerdown と pointerup の間）で座標がずれた場合は、検出しない（製品は pointerdown を受け取っている
//      ため、やり直すと 2 回押したことになる）
//   WebKit は、同じ座標への移動と、無効なフォームの部品の上への移動でも pointermove を発生させる（調査で確認）。
//   表示領域の外と、iframe などの埋め込みの文書の中は、ページの文書の記録で確かめられないため、確かめない。
//   届くまで続ける。届かないまま先へ進むと、「ホバーしても変わらない」のような確認が、ホバーしないまま成功するためである。
//   検品の制限時間の直前まで届かない場合は、原因を示すエラーで失敗にする。やり直した場合は、注記と標準出力の 1 行
//   （POINTER-GUARD）に、最初のやり直しと、届いた時点を記録する。
//
// いまの位置がわからなくなる場合（次に位置がわかる操作まで、操作の前の確認をしない）
//   - locator の操作が pointermove を記録しなかった（iframe の中の要素、既に目的の状態の check() など）、または失敗した
//   - locator.dragTo() の後（ブラウザのドラッグの間は pointermove が発生しない場合がある）
//   - page.click(selector) など、locator と page.mouse を使わないポインターの操作の後
// 追跡しない操作（使った場合、次の操作の前の確認が、古い位置へポインターを動かす）
//   - elementHandle と frame の操作（frame.click() など）、page.touchscreen の後の互換のマウスの位置
//   - 開閉の動きの間に、ずれた座標で届いたまま成功した操作（ずれた座標を、いまの位置として記録する）
// 確かめられない文書
//   - page.setContent() と document.open() で書き直した文書（記録の処理が外れる場合がある）。検品では使っていない
//
// 検品を弱めないこと
//   利用者の操作（ポインターを要素の上に置く、点へ動かす）が実際に行われたこと、行える状態であることを確かめるだけで、
//   製品の状態と期待値は見ない。イベントは止めない。製品がホバーや押下に反応しない不具合は、従来どおり後続の検品が
//   失敗にする。入力が届かない間は先へ進まないため、確かめる内容は減らない（届かないまま成功していた確認が、成功しなくなる）。

const RETRY_INTERVAL_MS = 100
/** hover() の後、対象の要素を取得して確かめる時間の上限。ホバーで対象が locator に一致しなくなる場合は、確かめない */
const CONFIRM_TIMEOUT_MS = 1000
/** 検品の制限時間のこの時間だけ前までに届かなければ、原因を示すエラーにする */
const DEADLINE_MARGIN_MS = 1000

type PointerState = { seq: number; x: number; y: number; down: number; doc: string }
declare global {
  interface Window {
    __fdPointer?: PointerState
  }
}

type Point = { x: number; y: number }
type Guard = {
  info: TestInfo
  /** 確認を通らない page.mouse.move */
  move: Page["mouse"]["move"]
  /** ポインターのいまの位置。わからない場合は null */
  last: Point | null
  startedAt: number
}
const guarded = new WeakMap<Page, Guard>()
const PATCHED = Symbol.for("flow-design.pointer-guard")
/** 操作の前に、入力が届くことを確かめる locator の操作（マウスを使うもの）。setChecked は check か uncheck を呼ぶ */
export const POINTER_ACTIONS = ["click", "dblclick", "check", "uncheck", "hover", "dragTo"] as const
/** locator を使わないポインターの操作。位置を追跡できないため、実行の後は「位置がわからない」として扱う */
const UNTRACKED_PAGE_ACTIONS = ["click", "dblclick", "hover", "check", "uncheck", "setChecked", "dragAndDrop"] as const

/** delivered：届いた（true）、届いていない（false。やり直しを始める）、やり直しの後、確かめられなくなった（null） */
function note(info: TestInfo, action: string, attempts: number, ms: number, delivered: boolean | null) {
  const record = { test: info.titlePath.join(" › "), project: info.project.name, action, attempts, ms, delivered }
  const text =
    delivered === true
      ? `${attempts} 回目で入力が届いた（${ms}ms）`
      : delivered === false
        ? "入力が届いていない。届くまでやり直す"
        : `${attempts} 回目の後、届いたことを確かめられない（${ms}ms）`
  info.annotations.push({ type: "pointer-guard", description: `${action}：${text}` })
  console.log(`POINTER-GUARD ${JSON.stringify(record)}`)
}

/** ページの記録（最後に届いたマウスの pointermove の通し番号と座標、pointerdown の件数、文書の ID） */
export type Recorded = PointerState
/** ページの記録を読む。記録がない文書と、ページの移動中は undefined */
const recorded = (page: Page): Promise<Recorded | undefined> =>
  page
    .evaluate(() => {
      const p = window.__fdPointer
      return p ? { seq: p.seq, x: p.x, y: p.y, down: p.down, doc: p.doc } : undefined
    })
    .catch(() => undefined)

/**
 * 操作を実行し、ページに届いたことを確かめる。届いていなければ、届くまでやり直す。実行した回数を返す。
 * confirm は、届いた（true）、届いていない（false）、確かめられない（undefined。表示領域の外、埋め込みの文書の中、
 * ページの移動中、対象の要素がない）のいずれかを返す。確かめられない場合は、やり直さない。
 * ページに記録がない場合：check が "before" なら操作を実行しない（0 を返す）。"after" なら 1 回実行する。
 * retryInterval と remaining（検品の残りの時間）は、検品（pointer-guard.spec.ts）のための引数
 */
export async function deliver(
  page: Page,
  action: string,
  act: () => Promise<void>,
  confirm: (before: Recorded) => Promise<boolean | undefined>,
  {
    check = "after",
    retryInterval = RETRY_INTERVAL_MS,
    remaining,
    settled,
  }: {
    check?: "before" | "after"
    retryInterval?: number
    remaining?: () => number
    /**
     * やり直す前に、最初の試行の前の記録と、いまの記録（同じ文書）を比べる。true を返すと、やり直さない（前の試行が届いていた）。
     * 指定した場合、記録を読めないときと、文書が変わったときも、やり直さない
     */
    settled?: (first: Recorded, now: Recorded) => boolean
  } = {}
) {
  const guard = guarded.get(page)
  const start = Date.now()
  // 検品の残りの時間（制限時間が 0 の場合は、制限なし）
  const left = remaining ?? (() => (guard && guard.info.timeout > 0 ? guard.startedAt + guard.info.timeout - Date.now() : Infinity))
  let first: Recorded | undefined
  for (let attempts = 1; ; attempts++) {
    const before = guard ? await recorded(page) : undefined
    if (!before && check === "before") return attempts - 1
    if (guard && first && settled) {
      // 記録を読めない（ページの移動中）、文書が変わった：前の試行が届いたかはわからない。もう一度は実行しない
      if (!before || before.doc !== first.doc) {
        note(guard.info, action, attempts - 1, Date.now() - start, null)
        return attempts - 1
      }
      if (settled(first, before)) {
        note(guard.info, action, attempts - 1, Date.now() - start, true)
        return attempts - 1
      }
    }
    first ??= before
    await act()
    if (!guard || !before) return attempts
    const delivered = await confirm(before).catch(() => undefined)
    const ms = Date.now() - start
    if (delivered !== false) {
      if (attempts > 1) note(guard.info, action, attempts, ms, delivered ?? null)
      return attempts
    }
    if (attempts === 1) note(guard.info, action, attempts, ms, false)
    // 制限時間の直前まで届かない：制限時間の超過ではなく、原因を示すエラーにする
    if (left() < DEADLINE_MARGIN_MS) {
      throw new Error(
        `${action}：ポインターの入力が ${ms}ms の間、ページに届かない。macOS の Mission Control の表示中か、Space の切り替えの途中の可能性がある（docs/web/pages/verification-stability.md）`
      )
    }
    // ページの時計（page.clock）に左右されないよう、Node のタイマーで待つ
    await new Promise((resolve) => setTimeout(resolve, retryInterval))
  }
}

/** page.mouse.move(x, y) の後、新しい pointermove が (x, y) に届いたか */
export const movedTo = (page: Page, x: number, y: number, before: number) =>
  page.evaluate(
    ([x, y, before]) => {
      const p = window.__fdPointer
      if (!p) return undefined
      // 表示領域の外への移動は、ページにイベントが届かない
      if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return undefined
      // 埋め込みの文書の上への移動は、中の文書に届く（この文書の記録では確かめられない）
      if (document.elementFromPoint(x, y)?.matches("iframe, frame, object, embed")) return undefined
      return p.seq > before && Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1
    },
    [x, y, before] as const
  )

/** locator.hover() の後、新しい pointermove が対象の要素の範囲に届いたか */
export const hovered = (locator: Locator, before: number) =>
  locator.evaluate(
    (el, before) => {
      const p = window.__fdPointer
      // iframe の中の要素は、中の文書の記録になる（通し番号を、ページの文書のものと比べられない）。
      // 埋め込みの文書を含む要素は、移動が中の文書に届く場合がある
      if (!p || window !== window.top) return undefined
      if (el.matches("iframe, frame, object, embed") || el.querySelector("iframe, frame, object, embed")) return undefined
      const r = el.getBoundingClientRect()
      return p.seq > before && p.x >= r.left - 1 && p.x <= r.right + 1 && p.y >= r.top - 1 && p.y <= r.bottom + 1
    },
    before,
    { timeout: CONFIRM_TIMEOUT_MS }
  )

/** locator.click() と dblclick() の後、新しい pointerdown が届いたか。文書が変わった場合（押下でページを移動した）は確かめない */
export const pressed = async (page: Page, before: Recorded) => {
  const after = await recorded(page)
  if (!after || after.doc !== before.doc) return undefined
  return after.down > before.down
}

/** 押下のやり直しの前の確認：最初の試行の後に、pointerdown が届いている（確認の後に、遅れて届いた） */
export const pressSettled = (first: Recorded, now: Recorded) => now.down > first.down

/**
 * 対象の要素への押下を、ページの文書の記録で確かめられないか（別の origin の iframe の中の要素、埋め込みの文書を含む要素）。
 * 要素を取得できない場合（押下の後に DOM から外れた）も、確かめられないものとして扱う
 */
const unverifiable = (locator: Locator) =>
  locator
    .evaluate((el) => window !== window.top || el.matches("iframe, frame, object, embed") || el.querySelector("iframe, frame, object, embed") !== null, undefined, {
      timeout: CONFIRM_TIMEOUT_MS,
    })
    .catch(() => true)

/**
 * 操作の前の確認：ポインターを、いまの位置へ動かし、その座標に届くことを確かめる。届くまで待つ。実行した回数を返す
 * （いまの位置がわからない場合と、ページに記録がない場合は、動かさずに 0 を返す）。
 * move と retryInterval は、検品（pointer-guard.spec.ts）のための引数（既定は、確認を通らない page.mouse.move）
 */
export async function pointerReady(page: Page, move?: Page["mouse"]["move"], retryInterval = RETRY_INTERVAL_MS) {
  const guard = guarded.get(page)
  const at = guard?.last
  if (!guard || !at) return 0
  const raw = move ?? guard.move
  return deliver(page, "pointer-ready", () => raw(at.x, at.y), (before) => movedTo(page, at.x, at.y, before.seq), { check: "before", retryInterval })
}

/** エラーの位置が、この基盤ではなく、操作を呼んだ spec の行を指すようにする */
function withoutGuardFrames(error: unknown) {
  if (error instanceof Error && error.stack) {
    error.stack = error.stack
      .split("\n")
      .filter((line) => !/[/\\]pointer-guard\.ts:\d+/.test(line))
      .join("\n")
  }
  return error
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
      const guard = guarded.get(page)
      if (!guard) return raw.apply(this, args)
      // 元の操作を、同じ名前のメソッドとして呼ぶ（Playwright は、エラーの文の API の名前を、呼び出しの名前から決める）
      const target = Object.create(this, { [name]: { value: raw } }) as Record<string, (...args: unknown[]) => Promise<unknown>>
      const call = () => target[name](...args)
      try {
        await pointerReady(page)
        const before = await recorded(page)
        const options = (name === "dragTo" ? args[1] : args[0]) as { trial?: boolean; force?: boolean } | undefined
        let result: unknown
        if (name === "hover" && !options?.trial) {
          await deliver(
            page,
            "locator.hover",
            async () => void (await call()),
            (record) => hovered(this, record.seq)
          )
        } else if ((name === "click" || name === "dblclick") && !options?.trial && !options?.force) {
          await deliver(
            page,
            `locator.${name}`,
            async () => void (result = await call()),
            async (record) => {
              const delivered = await pressed(page, record)
              if (delivered !== false) return delivered
              return (await unverifiable(this)) ? undefined : false
            },
            // 前の試行の押下が、確認の後に届いていた場合（と、文書が変わった場合）は、もう一度押さない
            { settled: pressSettled }
          )
        } else result = await call()
        // 操作の後の位置：操作が記録した pointermove の座標。記録しなかった場合は、わからない
        const after = await recorded(page)
        guard.last = name !== "dragTo" && before && after && after.seq > before.seq ? { x: after.x, y: after.y } : null
        return result
      } catch (error) {
        guard.last = null
        throw withoutGuardFrames(error)
      }
    }
  }
  proto[PATCHED] = true
}

/** ページに、ポインターの入力の確認を取り付ける（WebKit だけ）。ページを移動する前に呼ぶ */
export async function installPointerGuard(page: Page, browserName: string, info: TestInfo) {
  if (browserName !== "webkit") return
  await page.addInitScript(() => {
    const state: PointerState = { seq: 0, x: NaN, y: NaN, down: 0, doc: `${performance.timeOrigin}-${Math.random().toString(36).slice(2)}` }
    Object.defineProperty(window, "__fdPointer", { value: state })
    // タッチのイベントと、座標が有限でないもの（Mission Control の表示中）は数えない
    const counted = (e: PointerEvent) => e.isTrusted && e.pointerType === "mouse" && [e.clientX, e.clientY, e.pageX, e.pageY].every(Number.isFinite)
    window.addEventListener(
      "pointermove",
      (e) => {
        if (!counted(e)) return
        state.seq += 1
        state.x = e.clientX
        state.y = e.clientY
      },
      true
    )
    window.addEventListener(
      "pointerdown",
      (e) => {
        if (!counted(e)) return
        state.down += 1
        // iframe の中の文書：ページの文書の記録にも数える（別の origin の場合は、読めないため数えない）
        if (window !== window.top) {
          try {
            const top = window.top?.__fdPointer
            if (top) top.down += 1
          } catch {
            // 別の origin
          }
        }
      },
      true
    )
  })
  const mouse = page.mouse
  const move = mouse.move.bind(mouse)
  const click = mouse.click.bind(mouse)
  const dblclick = mouse.dblclick.bind(mouse)
  // 新しいページのポインターは (0, 0) にある
  const guard: Guard = { info, move, last: { x: 0, y: 0 }, startedAt: Date.now() }
  guarded.set(page, guard)
  mouse.move = async (x, y, options) => {
    try {
      await deliver(page, "mouse.move", () => move(x, y, options), (before) => movedTo(page, x, y, before.seq))
      guard.last = { x, y }
    } catch (error) {
      guard.last = null
      throw withoutGuardFrames(error)
    }
  }
  mouse.click = async (x, y, options) => {
    await mouse.move(x, y)
    await click(x, y, options)
  }
  mouse.dblclick = async (x, y, options) => {
    await mouse.move(x, y)
    await dblclick(x, y, options)
  }
  // locator を使わないポインターの操作は、位置を追跡できない
  type PageAction = (...args: unknown[]) => Promise<unknown>
  const untracked = page as unknown as Record<(typeof UNTRACKED_PAGE_ACTIONS)[number], PageAction>
  for (const name of UNTRACKED_PAGE_ACTIONS) {
    const raw = untracked[name].bind(page)
    untracked[name] = async (...args) => {
      guard.last = null
      try {
        return await raw(...args)
      } catch (error) {
        throw withoutGuardFrames(error)
      }
    }
  }
  patchLocator(page)
}
