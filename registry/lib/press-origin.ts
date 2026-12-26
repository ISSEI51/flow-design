"use client"

import * as React from "react"

// Flow Design Press Origin：押下を、押し始めた操作に結び付ける。
// 利用者が何もしなくても（照会の応答、自動の更新、ほかの利用者の変更）操作の位置が変わる画面で、見ていたものと別の操作を実行しない。
// - PressOrigin：行（対象）ごとに同じ操作が並ぶ画面に 1 つ置く（ダッシュボード、通知、取り込みの結果）。何も描画しない。
// - usePressOrigin：結果の Alert の中のボタンに使う（bulk-actions.tsx）。
// 位置を動かさない配置が先。これは、それでも動く場合の規則。定義は docs/web/patterns/permission-states.md の「押下の規則」を参照。

// タッチの click は、指を離した後に遅れて届くことがある（blocked-press.tsx と同じ値）
const TOUCH_CLICK_DELAY_MS = 700
// 見たものに反応して押すまでの時間（およそ 0.25 秒）の 2 倍
const SETTLE_MS = 500
// 最後のスクロールからこの時間は、スクロールの途中とみなす
const SCROLLING_MS = 150
// タッチの click は、指の近くの操作に届く。その分だけ、前の操作の位置を広げて比べる（px）
const TOUCH_SLOP = 12

/** 押下を受け取る場所。閉じた shadow root の中のボタンは、文書からは見分けられないため、その root で受け取る */
function pressScope(button: Element): Document | ShadowRoot {
  let root = button.getRootNode()
  while ("host" in root) {
    if ((root as ShadowRoot).mode === "closed") return root as ShadowRoot
    root = (root as ShadowRoot).host.getRootNode()
  }
  return button.ownerDocument
}

type Kind = "pointer" | "key"
type Press = { end: (() => void) | null }
type Rule = {
  scope: Document | ShadowRoot
  view: Window | null
  /** この押下で動かしてよい click か。first は、この押下の最初の click で、押している間にウィンドウがフォーカスを失っていないこと */
  accepts: (event: MouseEvent, first: boolean) => boolean
  /** mousedown が、押し始めたところに届いたか */
  reaches: (event: MouseEvent) => boolean
  onRefused?: (event: MouseEvent, first: boolean) => void
}

/** 1 回の押下を、click が届くか、次の押下が始まるまで追う。rule が通さない click と mousedown は、capture で止める */
function trackPress(press: Press, kind: Kind, { scope, view, accepts, reaches, onRefused }: Rule) {
  press.end?.()
  let active = true
  const stop = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  const onClick = (event: MouseEvent) => {
    if (!event.isTrusted) return
    const first = active
    active = false
    if (kind === "pointer") end()
    if (accepts(event, first)) return
    stop(event)
    onRefused?.(event, first)
  }
  // タッチを離した後の mousedown が、指の下に現れた別のものに届く場合。対になる mouseup も止める
  let mouseStopped = false
  const onMouse = (event: MouseEvent) => {
    if (!event.isTrusted) return
    if (event.type === "mousedown") mouseStopped = !reaches(event)
    if (mouseStopped) stop(event)
  }
  // 次の押下（結果の外を含む）では、前の押下の記録を使わない
  const onNext = (event: Event) => {
    if (!(event instanceof KeyboardEvent && event.repeat)) end()
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const onRelease = (event: Event) => {
    if (event.type === "pointercancel") end()
    else if (event.type === (kind === "key" ? "keyup" : "pointerup")) timer = setTimeout(end, kind === "key" ? 0 : TOUCH_CLICK_DELAY_MS)
  }
  // ポインターは、フォーカスを失った後も離した位置で click が届くため、動かないようにして、離すまで記録を残す
  const onBlur = () => {
    active = false
    if (kind === "key") end()
  }
  const listeners = [["click", onClick], ["mousedown", onMouse], ["mouseup", onMouse], ["pointerdown", onNext], ["keydown", onNext], ["pointerup", onRelease], ["keyup", onRelease], ["pointercancel", onRelease]] as const
  const end = () => {
    clearTimeout(timer)
    view?.removeEventListener("blur", onBlur)
    for (const [type, listener] of listeners) scope.removeEventListener(type, listener as EventListener, true)
    if (press.end === end) press.end = null
  }
  press.end = end
  // 結果がなくなった後の click も受け取るため、文書で受け取り、アンマウントでは外さない（離した後に外す）
  view?.addEventListener("blur", onBlur)
  for (const [type, listener] of listeners) scope.addEventListener(type, listener as EventListener, true)
}

/**
 * 結果の中のボタンの押下を、押し始めたボタンに結び付ける。結果は、利用者が何もしなくても（照会の応答、接続の変化）変わるため。
 * - 押し始めたボタンだけが動く。離すまでに、ボタンが止まっていた状態から押せるようになった、文字（再試行の件数）が変わった、
 *   または対象が変わった（watch が返す関数が false を返す）場合は動かない。
 * - 離した位置に別のもの（ほかのボタン、結果が消えて現れた表）があっても、それを押したことにしない。タッチでは、離した後に
 *   mousedown が届くため、これも止める（mousedown で開くメニューを開かず、フォーカスも移さない）。
 * - 「結果を閉じる」は、押している間に位置が変わっても、押した位置で離せば閉じる。
 * - Enter を押し続けたときの 2 回目以降の click では動かない。
 * - ウィンドウがフォーカスを失ったら、その押下では動かない（キーを離したことは届かないため、記録を終える）。
 */
function usePressOrigin({
  closeRef,
  onDismiss,
  watch,
}: {
  closeRef: React.RefObject<HTMLButtonElement | null>
  onDismiss: () => void
  /** 押し始めたときに呼ぶ。戻り値は、離したときに対象が同じかを返す関数 */
  watch: (button: HTMLButtonElement) => () => boolean
}) {
  const dismiss = React.useRef(onDismiss)
  React.useLayoutEffect(() => {
    dismiss.current = onDismiss
  })
  const press = React.useRef<Press>({ end: null })
  const begin = (target: EventTarget, kind: Kind, live: boolean) => {
    press.current.end?.()
    const button = target instanceof Element ? target.closest("button") : null
    if (!button) return
    const text = button.textContent
    const sameTarget = watch(button)
    const box = button.getBoundingClientRect()
    const ready = live && button.getAttribute("aria-disabled") !== "true"
    const onButton = (event: Event) => event.composedPath().includes(button)
    trackPress(press.current, kind, {
      scope: pressScope(button),
      view: button.ownerDocument.defaultView,
      reaches: onButton,
      accepts: (event, first) => onButton(event) && ready && first && sameTarget() && button.textContent === text,
      onRefused: (event, first) => {
        const released = event.clientX >= box.left && event.clientX < box.right && event.clientY >= box.top && event.clientY < box.bottom
        if (!onButton(event) && ready && first && sameTarget() && kind === "pointer" && released && button === closeRef.current) dismiss.current()
      },
    })
  }
  return {
    onPointerDownCapture: (event: React.PointerEvent) => {
      if (event.isPrimary && event.button === 0) begin(event.target, "pointer", true)
    },
    onKeyDownCapture: (event: React.KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return
      if (!event.repeat) begin(event.target, "key", true)
      else if (!press.current.end) begin(event.target, "key", false)
    },
  }
}

const CONTROLS = "button, a[href], [role=switch]"
/** shadow root の中では、文書に届く event.target は host になるため、composedPath で本当の対象を読む */
const targetOf = (event: Event) => {
  const [target] = event.composedPath()
  return target instanceof Element ? target : null
}
const controlOf = (event: Event) => targetOf(event)?.closest(CONTROLS) ?? null
const isStopped = (control: Element) => control.getAttribute("aria-disabled") === "true" || control.matches(":disabled")
const samePlace = (a: DOMRect, b: DOMRect) => Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1
const near = (a: DOMRect, b: DOMRect) => a.left - TOUCH_SLOP < b.right && b.left < a.right + TOUCH_SLOP && a.top - TOUCH_SLOP < b.bottom && b.top < a.bottom + TOUCH_SLOP
const inWindow = (element: Element) => {
  const box = element.getBoundingClientRect()
  return box.height > 0 && box.bottom > 0 && box.top < window.innerHeight
}

/** 縦にスクロールする、いちばん近い祖先（なければ文書） */
function scrollerOf(element: Element): Element | null {
  for (let e = element.parentElement; e && e !== document.body; e = e.parentElement) if (e.scrollHeight > e.clientHeight && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e
  return document.scrollingElement
}

type PressOriginProps = {
  /**
   * 1 つの対象の範囲（行）が持つ属性の名前。この中の操作に規則を適用する。属性の値は対象の ID：操作の名前がどの行も同じ（「承認」）でも、
   * どの対象の操作かを区別し、同じ要素が別の対象の操作に変わったことも分かる
   */
  records: readonly string[]
  /**
   * 画面の同じ位置に保つ一覧（lists）。上の内容の高さが変わったときに、その分だけスクロールの位置を直す。
   * unless（高さが変わる領域）が画面に見えている間は直さない（新しく現れた内容を、画面の外へ送らない）
   */
  keep?: { lists: string; unless: string }
}
type Placed = Map<Element, { identity: string; box: DOMRect; row: Element | null }>
type Before = { controls: Placed; kept: { list: Element; top: number } | null }

/**
 * 行の中の操作に、次の規則を適用する。
 * - 押し始めた操作だけが動く（マウス、タッチ、Enter、Space）。押している間に、止まっていた操作が押せるようになった場合と、名前（件数など）か対象が
 *   変わった場合は動かない。ほかの場所で押し始めて、離した位置に操作が来た場合も動かない。
 * - 別の操作があった位置に来た操作は、描画してから 0.5 秒の間、ポインターを受け取らない（後から実行もしない）。見た目は変えない。
 * 親の描画のたびに位置を読むため、位置を変えるデータを持つ部品の中に置く。
 * class なのは、DOM が変わる直前の位置を読む getSnapshotBeforeUpdate に当たる Hook がないため。
 */
class PressOrigin extends React.Component<PressOriginProps> {
  private press: Press = { end: null }
  /** 行を探す範囲。shadow root の中の操作を押したら、その root にする */
  private root!: Document | ShadowRoot
  private settling = new Map<Element, () => void>()
  private lastScroll = -Infinity
  private touching = false
  /** 自分で直した後の位置。この位置への scroll は、利用者のスクロールとみなさない */
  private corrected: { scroller: Element; top: number } | null = null

  render() {
    return null
  }

  componentDidMount() {
    this.root = document
    document.addEventListener("pointerdown", this.onPointerDown, true)
    document.addEventListener("keydown", this.onKeyDown, true)
    if (!this.props.keep) return
    document.addEventListener("scroll", this.onScroll, { capture: true, passive: true })
    for (const type of ["touchstart", "touchend", "touchcancel"] as const) document.addEventListener(type, this.onTouch, { capture: true, passive: true })
  }

  componentWillUnmount() {
    document.removeEventListener("pointerdown", this.onPointerDown, true)
    document.removeEventListener("keydown", this.onKeyDown, true)
    document.removeEventListener("scroll", this.onScroll, true)
    for (const type of ["touchstart", "touchend", "touchcancel"] as const) document.removeEventListener(type, this.onTouch, true)
    for (const release of [...this.settling.values()]) release()
  }

  getSnapshotBeforeUpdate(): Before {
    const list = this.listToKeep()
    // 行の外の操作も、その位置に行の操作が来たことを確かめるために読む
    return { controls: this.placed(CONTROLS), kept: list && { list, top: list.getBoundingClientRect().top } }
  }

  componentDidUpdate(_props: PressOriginProps, _state: unknown, before: Before) {
    if (before.kept?.list.isConnected) this.restore(before.kept.list, before.kept.top)
    const now = this.placed(this.controlsInRows())
    for (const [control, place] of now) {
      const was = before.controls.get(control)
      const replaced = was !== undefined && was.identity !== place.identity
      // 動きの途中の行は、いまの位置では比べられない（通知の並び）
      const sliding = was !== undefined && place.row?.getAnimations?.().some((a) => "transitionProperty" in a && a.transitionProperty === "transform")
      if (was && !replaced && !sliding && samePlace(was.box, place.box)) continue
      const replaces = [...before.controls].some(
        // 同じ行の中で並んで動いた操作は、互いの位置に来たとはみなさない
        ([other, old]) => (other !== control || replaced) && near(old.box, place.box) && !(was && !replaced && old.row === place.row && now.has(other))
      )
      if (sliding || replaces) this.settle(control as HTMLElement)
    }
  }

  // ---------------------------------------------------------------- 位置
  /**
   * 位置を保つ一覧。ポインターかフォーカスが中にあるものを先に選び、なければ見えている最初のもの。
   * ページの先頭とスクロールの途中（指で触れている間を含む）では保たない（ブラウザの scroll anchoring も、先頭では働かない）
   */
  private listToKeep(): Element | null {
    const { keep } = this.props
    if (!keep || this.touching || performance.now() - this.lastScroll < SCROLLING_MS) return null
    if ([...this.root.querySelectorAll(keep.unless)].some(inWindow)) return null
    const lists = [...this.root.querySelectorAll(keep.lists)].filter((list) => inWindow(list) && (scrollerOf(list)?.scrollTop ?? 0) > 0)
    return lists.find((list) => list.matches(":hover")) ?? lists.find((list) => list.contains(document.activeElement)) ?? lists[0] ?? null
  }

  private restore(list: Element, top: number) {
    const moved = list.getBoundingClientRect().top - top
    const scroller = scrollerOf(list)
    if (!scroller || Math.abs(moved) < 1) return
    scroller.scrollBy({ top: moved, behavior: "instant" })
    this.corrected = { scroller, top: scroller.scrollTop }
  }

  private onScroll = (event: Event) => {
    const scroller = event.target === document ? document.scrollingElement : event.target
    if (this.corrected && scroller === this.corrected.scroller && Math.abs(this.corrected.scroller.scrollTop - this.corrected.top) < 1) return
    this.corrected = null
    this.lastScroll = performance.now()
  }

  private onTouch = (event: TouchEvent) => {
    this.touching = event.touches.length > 0
  }

  private rowOf(control: Element) {
    return control.closest(this.rows())
  }

  private rows() {
    return this.props.records.map((attribute) => `[${attribute}]`).join()
  }

  /** どの対象の、どの操作か */
  private identityOf(control: Element) {
    const row = this.rowOf(control)
    let name = control.getAttribute("aria-label") ?? control.textContent ?? ""
    // 相対の日時（「3 分前」）が進んでも、別の操作とはみなさない
    for (const time of control.querySelectorAll("time")) name = name.replace(time.textContent ?? "", "")
    return JSON.stringify([...this.props.records.map((attribute) => row?.getAttribute(attribute)), name])
  }

  /** 見えている操作の対象と位置 */
  private placed(selector: string): Placed {
    const controls: Placed = new Map()
    for (const control of this.root.querySelectorAll(selector)) {
      const box = control.getBoundingClientRect()
      if (box.width > 0 && getComputedStyle(control).visibility !== "hidden") controls.set(control, { identity: this.identityOf(control), box, row: this.rowOf(control) })
    }
    return controls
  }

  private controlsInRows() {
    return `:is(${this.rows()}) :is(${CONTROLS}), :is(${CONTROLS}):is(${this.rows()})`
  }

  /** 描画してから SETTLE_MS の間、ポインターを受け取らない（描画が遅れても、見える前に押せるようにしない） */
  private settle(control: HTMLElement) {
    this.settling.get(control)?.()
    let timer: ReturnType<typeof setTimeout> | undefined
    const release = () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      control.style.removeProperty("pointer-events")
      this.settling.delete(control)
    }
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(release, SETTLE_MS)
    })
    control.style.setProperty("pointer-events", "none", "important")
    this.settling.set(control, release)
  }

  // ---------------------------------------------------------------- 押下
  private onPointerDown = (event: PointerEvent) => {
    if (event.isPrimary && event.button === 0) this.begin(event, "pointer", true)
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return
    if (!event.repeat) this.begin(event, "key", true)
    else if (!this.press.end) this.begin(event, "key", false)
  }

  private begin(event: Event, kind: Kind, live: boolean) {
    const pressed = controlOf(event)
    const own = pressed && this.rowOf(pressed) ? pressed : null
    if (own) this.root = own.getRootNode() as Document | ShadowRoot
    const ready = own !== null && !isStopped(own)
    const identity = own && this.identityOf(own)
    // 行の操作ではないところで押し始めた場合の、押せる操作。操作の近くを押したタッチの click は、近くの操作に届く
    const around = own ? null : this.placed(this.controlsInRows())
    for (const control of around?.keys() ?? []) if (isStopped(control)) around?.delete(control)
    /** 押し始めたときに見ていた位置にある、同じ対象の操作か。行の外は、行の外で押し始めた場合だけ通す */
    const seen = (event: Event) => {
      const reached = controlOf(event)
      if (!reached || !this.rowOf(reached)) return !own
      // 止まっている操作は実行されない。そのまま通す（止めた理由を示す）
      if (isStopped(reached)) return !own || reached === own
      if (own) return reached === own && ready && identity === this.identityOf(own)
      const was = around?.get(reached)
      return was !== undefined && was.identity === this.identityOf(reached) && samePlace(was.box, reached.getBoundingClientRect())
    }
    trackPress(this.press, kind, {
      scope: document,
      view: window,
      reaches: seen,
      // 行の外で始まり、行の外に届いた click には関わらない
      accepts: (event, first) => seen(event) && ((live && first) || (!own && !this.reachesRow(event))),
    })
  }

  private reachesRow(event: Event) {
    const reached = controlOf(event)
    return reached !== null && this.rowOf(reached) !== null
  }
}

export { PressOrigin, usePressOrigin }
export type { PressOriginProps }
