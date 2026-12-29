"use client"

import * as React from "react"

// Flow Design Closed Layer：閉じた面（Dialog、Menu、Toast など）を押した場所での次の押下を、後ろの操作に渡さない。
// 面は、押した後（または照会の応答で）閉じる。ダブルクリックの 2 回目や、反応がないと思ってもう一度押した押下は、面の後ろの操作に届く。
// 面の Portal の中に 1 つ置く（components/ui の各面が持つ。製品は何もしない）。何も描画しない。
// - 止めるのは、最後に面の中を押した場所の近くの、面が閉じ始めてから、なくなって SETTLE_MS がたつまでに始まった押下だけ。別の場所の押下は、すぐに動く。
// - 止めた押下は、いつ離しても動かない（時間が終わった後に離しても、click は後ろの操作に届かない）。
// - 面の外を押して閉じた場合は、面の中を押していないため、同じ場所の次の押下も動く（Dialog の背景の幕は、面の一部とみなす）。
// - 閉じた後に新しく開いた面の中は、止めない（後ろではなく、前にある。確認を続けて処理する操作を妨げない）。
// - 何かを開くだけの操作と文字の入力欄は、止めない。Select の選択肢は次の欄に重なることがあり、続けて入力する操作を妨げないため。
//   欄の中のボタンで値が変わる入力欄（数値、日付、検索など）は、文字の入力欄に含めない。
// - 画面が応答しない間に始まった押下は、時間が終わった後に届く。押し始めた時刻（event.timeStamp）で比べて、同じように止める。
//   応答しない間の時刻を記録しないブラウザでは、時間の後に押した押下と区別できないため、止めない（正しい押下を妨げない）。
// - 面が閉じた後に文字を入力したら、次の押下は繰り返しではないため、止めない。
// - キーボードの操作、スクリプトからの click()、マウスの右と中央のボタンには関わらない。
// 定義は docs/web/patterns/permission-states.md の「押下の規則」を参照。

// press-origin.ts と同じ値（見たものに反応して押すまでの時間、およそ 0.25 秒の 2 倍）
const SETTLE_MS = 500
// 同じ場所とみなす距離（px）。操作の最小の大きさ（WCAG 2.2 の 2.5.8 Target Size）と同じで、隣の操作の中央は含まない
const SAME_PLACE = 24
// 離した後の click が届くまで待つ時間（press-origin.ts の TOUCH_CLICK_DELAY_MS と同じ値）
const CLICK_DELAY_MS = 700
// タイマーがこれより遅れて動いたら、画面が応答していなかった。その間のイベントは、タイマーの後に届くことがある
const LATE_MS = 20
// 待っていたイベントが届くまで待つ時間
const QUEUED_MS = 100
// 押してもデータを変えない操作（Menu、Select、Dialog などを開くボタン、文字の入力欄）
const HARMLESS =
  "[aria-haspopup]:not([aria-haspopup=false]), :read-write:not([type=number], [type=search], [type=date], [type=time], [type=datetime-local], [type=month], [type=week])"

type Press = {
  layer: Element
  x: number
  y: number
  /** 押したときにあった Portal。後から加わった Portal は、新しく開いた面 */
  portals: Set<Element>
  /** ClosedLayer を持つ面がなくなったこと。持たない面（Tooltip など）は、なくなると分からないため、止める対象にしない */
  gone: boolean
  /** 数えている時間。面がもう一度開くと null にし、次に閉じたときに数え直す */
  timing: object | null
  /**
   * 時間が終わる時刻（event.timeStamp と同じ時計。描画した後に決まる）。画面が応答しない間に始まった押下と、時間を数えるタイマーは、
   * どちらが先に届くか決まっていないため、時刻で比べる
   */
  until?: number
}

/** 面の中の最後の押下。面の外を押すと null */
let last: Press | null = null
/** 続いている押下。from は、押し始めた面。refused は、止めているか。離した後の click まで残す */
let current: { id: number; from: Press | null; refused: boolean } | null = null
let mounted = 0

const TYPES = ["pointerdown", "touchstart", "pointerup", "pointercancel", "touchend", "mousedown", "mouseup", "click", "dblclick", "beforeinput"] as const

const PORTAL = "[data-base-ui-portal]"

/** 押したところを含む面。Portal の中の最も外側の、開いている要素（Menu の外を覆う透明な要素は、開いていることを示さない） */
function layerOf(path: Element[]) {
  let layer: Element | null = null
  for (const el of path) {
    if (el.matches(PORTAL)) return layer
    if (el.matches("[data-open], [data-toast-id]")) layer = el
  }
  return null
}

/** 面、覚えた押下、続いている押下のどれもなくなったら、受け取るのをやめる */
function detach() {
  if (mounted === 0 && !last && !current) for (const type of TYPES) window.removeEventListener(type, onEvent, true)
}

/** event.timeStamp と同じ時計の、いまの時刻（press-origin.ts と同じ） */
const eventTime = () => new Event("time").timeStamp

/** due に動くはずだったタイマーから呼ぶ。遅れていたら、待っていたイベントが届いてから実行する */
function afterQueued(due: number, run: () => void) {
  if (eventTime() - due <= LATE_MS) return run()
  const next = eventTime() + QUEUED_MS
  setTimeout(() => afterQueued(next, run), QUEUED_MS)
}

/** 面がなくなってから、同じ場所の押下を止める時間を数える。面のない画面を描画してから数え始める */
function settle(press: Press | null) {
  const timing = {}
  if (press) Object.assign(press, { timing, until: undefined })
  requestAnimationFrame(() => {
    const due = eventTime() + SETTLE_MS
    if (press && press.timing === timing) press.until = due
    setTimeout(() => {
      afterQueued(due, () => {
        if (press && last === press && press.timing === timing) last = null
        detach()
      })
    }, SETTLE_MS)
  })
}

/** 面の中の押下を覚える。Base UI は、閉じた Select などを DOM に残し、hidden にする（なくなった場合は ClosedLayer が数え始める） */
function remember(press: Press) {
  last = press
  const observer = new MutationObserver(() => {
    if (last !== press) observer.disconnect()
    else if (press.layer.hasAttribute("hidden")) settle(press)
    else Object.assign(press, { timing: null, until: undefined })
  })
  observer.observe(press.layer, { attributeFilter: ["hidden"] })
}

/** 押下の終わり。次の押下が始まっていれば、何もしない */
function endAfter(press: typeof current, ms: number) {
  const due = eventTime() + ms
  setTimeout(() => {
    afterQueued(due, () => {
      if (current !== press) return
      current = null
      detach()
    })
  }, ms)
}

/** 時間が終わった後に始まった押下か */
const isOver = ({ until }: Press, event: Event) => until !== undefined && event.timeStamp >= until

const isClosed = ({ layer, gone }: Press) => gone || (layer.isConnected && layer.matches("[data-closed], [data-ending-style]"))

function onEvent(event: Event) {
  if (!event.isTrusted) return
  if (event.type === "beforeinput") {
    last = null
    return
  }
  // キーボードの操作の click は、detail が 0
  if (event.type === "click" && (event as MouseEvent).detail === 0) return
  if (event.type === "pointercancel") {
    // スクロールになったタッチなど。click は届かない
    if (current?.id === (event as PointerEvent).pointerId) current = null
    detach()
    return
  }
  if (event instanceof MouseEvent && event.button !== 0) return
  // open の shadow root の中も含む
  const path = event.composedPath().filter((target) => target instanceof Element)
  if (event.type === "pointerdown") {
    const { isPrimary, pointerId: id, clientX: x, clientY: y } = event as PointerEvent
    if (!isPrimary) return
    const portal = path.find((el) => el.matches(PORTAL))
    const inNewLayer = portal && !last?.portals.has(portal)
    const refused = last !== null && isClosed(last) && !isOver(last, event) && Math.hypot(x - last.x, y - last.y) < SAME_PLACE && !inNewLayer && !path.some((el) => el.matches(HARMLESS))
    if (!refused) {
      const layer = layerOf(path)
      last = null
      if (layer) remember({ layer, x, y, portals: new Set(document.querySelectorAll(PORTAL)), gone: false, timing: null })
    }
    current = refused || last ? { id, from: refused ? null : last, refused } : null
    detach()
  } else if (event.type === "mousedown" && current?.from && isClosed(current.from) && !path.includes(current.from.layer)) {
    // 面の中に指を置いている間に面が閉じると、離した後の mousedown と click は後ろの操作に届く
    current.refused = true
  }
  if (!current) return
  const { refused } = current
  // dblclick は click と同じ task で届く。click が届かない押下（離した位置が別の要素など）も、少し後に終える
  if (event.type === "click") endAfter(current, 0)
  else if (event.type === "pointerup" || event.type === "mouseup") endAfter(current, CLICK_DELAY_MS)
  if (!refused) return
  // touchstart と touchend は passive のため、伝わることだけを止める
  if (!event.type.startsWith("touch")) event.preventDefault()
  event.stopPropagation()
}

function ClosedLayer() {
  React.useLayoutEffect(() => {
    mounted += 1
    // 面の外の押下を文書で受け取る Base UI より先に受け取る。同じ関数は、1 回だけ登録される
    for (const type of TYPES) window.addEventListener(type, onEvent, true)
    return () => {
      mounted -= 1
      // DOM から外れるのは、この処理の直後
      queueMicrotask(() => {
        // すでになくなった面の時間は、別の面がなくなっても数え直さない
        const press = last && !last.gone && !last.layer.isConnected ? last : null
        if (press) press.gone = true
        settle(press)
      })
    }
  }, [])
  return null
}

export { ClosedLayer }
