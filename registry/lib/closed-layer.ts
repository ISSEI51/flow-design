"use client"

import * as React from "react"

// Flow Design Closed Layer：閉じた面（Dialog、Menu、Toast など）を押した場所での次の押下を、後ろの操作に渡さない。
// 面は、押した後（または照会の応答で）閉じる。ダブルクリックの 2 回目や、反応がないと思ってもう一度押した押下は、面の後ろの操作に届く。
// 面の Portal の中に 1 つ置く（components/ui の各面が持つ。製品は何もしない）。何も描画しない。
// - 止めるのは、最後に面の中を押した場所の近くの、面が閉じ始めてから、なくなって SETTLE_MS がたつまでの押下だけ。別の場所の押下は、すぐに動く。
// - 面の外を押して閉じた場合は、面の中を押していないため、同じ場所の次の押下も動く（Dialog の背景の幕は、面の一部とみなす）。
// - 閉じた後に新しく開いた面の中は、止めない（後ろではなく、前にある。確認を続けて処理する操作を妨げない）。
// - 何かを開くだけの操作と文字の入力欄は、止めない。Select の選択肢は次の欄に重なることがあり、続けて入力する操作を妨げないため。
// - 面が閉じた後に文字を入力したら、次の押下は繰り返しではないため、止めない。
// - キーボードの操作と、スクリプトからの click() には関わらない。
// 定義は docs/web/patterns/permission-states.md の「押下の規則」を参照。

// press-origin.ts と同じ値（見たものに反応して押すまでの時間、およそ 0.25 秒の 2 倍）
const SETTLE_MS = 500
// 同じ場所とみなす距離（px）。操作の最小の大きさ（WCAG 2.2 の 2.5.8 Target Size）と同じで、隣の操作の中央は含まない
const SAME_PLACE = 24
// 押してもデータを変えない操作（Menu、Select、Dialog などを開くボタン、文字の入力欄）
const HARMLESS = "[aria-haspopup], :read-write"

type Press = {
  layer: Element
  x: number
  y: number
  /** 押したときにあった Portal。後から加わった Portal は、新しく開いた面 */
  portals: Set<Element>
  /** ClosedLayer を持つ面がなくなったこと。持たない面（Tooltip など）は、なくなると分からないため、止める対象にしない */
  gone: boolean
}

/** 面の中の最後の押下。面の外を押すと null */
let last: Press | null = null
/** いまの押下を止めているか */
let refusing = false
let mounted = 0

const TYPES = ["pointerdown", "touchstart", "pointerup", "touchend", "mousedown", "mouseup", "click", "dblclick", "beforeinput"] as const

const PORTAL = "[data-base-ui-portal]"

/** 押したところを含む面。Portal の中の最も外側の、開いている要素（Menu の外を覆う透明な要素は、開いていることを示さない） */
function layerOf(target: Element | null) {
  let layer: Element | null = null
  for (let el = target; el; el = el.parentElement) {
    if (el.matches(PORTAL)) return layer
    if (el.matches("[data-open], [data-toast-id]")) layer = el
  }
  return null
}

/** 面がなくなってから、同じ場所の押下を止める時間を数える。面のない画面を描画してから数え始める */
const settle = (press: Press | null) => {
  requestAnimationFrame(() => {
    setTimeout(() => {
      if (press && last === press && isClosed(press)) last = null
      // 後に閉じた面の時間が残っている間は、外さない
      if (mounted === 0 && last === null) for (const type of TYPES) window.removeEventListener(type, onEvent, true)
    }, SETTLE_MS)
  })
}

/** 面の中の押下を覚える。Base UI は、閉じた Select などを DOM に残し、hidden にする（なくなった場合は ClosedLayer が数え始める） */
function remember(press: Press) {
  last = press
  const observer = new MutationObserver(() => press.layer.hasAttribute("hidden") && (observer.disconnect(), settle(press)))
  observer.observe(press.layer, { attributeFilter: ["hidden"] })
}

const isClosed = ({ layer, gone }: Press) => gone || (layer.isConnected && layer.matches("[data-closed], [data-ending-style]"))

function onEvent(event: Event) {
  if (!event.isTrusted) return
  if (event.type === "beforeinput") {
    last = null
    return
  }
  const target = event.composedPath()[0]
  const element = target instanceof Element ? target : null
  if (event.type === "pointerdown") {
    const { isPrimary, button, clientX: x, clientY: y } = event as PointerEvent
    if (!isPrimary || button !== 0) return
    const portal = element?.closest(PORTAL)
    const inNewLayer = portal && !last?.portals.has(portal)
    refusing = last !== null && isClosed(last) && Math.hypot(x - last.x, y - last.y) < SAME_PLACE && !inNewLayer && !element?.closest(HARMLESS)
    if (!refusing) {
      const layer = layerOf(element)
      last = null
      if (layer) remember({ layer, x, y, portals: new Set(document.querySelectorAll(PORTAL)), gone: false })
    }
  } else if (event.type === "mousedown" && last && isClosed(last) && !last.layer.contains(element)) {
    // 面の中に指を置いている間に面が閉じると、離した後の mousedown と click は後ろの操作に届く
    refusing = true
  }
  if (!refusing || (event.type === "click" && (event as MouseEvent).detail === 0)) return
  // touchstart と touchend は passive のため、伝わることだけを止める
  if (!event.type.startsWith("touch")) event.preventDefault()
  event.stopPropagation()
  // dblclick は click と同じ task で届く
  if (event.type === "click") setTimeout(() => (refusing = false))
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
        const press = last && !last.layer.isConnected ? last : null
        if (press) press.gone = true
        settle(press)
      })
    }
  }, [])
  return null
}

export { ClosedLayer }
