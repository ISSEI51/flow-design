"use client"

import * as React from "react"

// 開いている Overlay の上で始まったホイールとタッチのスクロールを、文書に続けない。Popover、Dropdown Menu、Select、Combobox
// （Multi Select を含む）が使う。
// - Overlay の中に、その向きにスクロールできる要素がない場合（スクロールする範囲がない、または動かす向きの端に達している）は、
//   イベントの既定の動作を止める（preventDefault）。文書はスクロールしない。
// - その向きにスクロールできる要素がある場合は止めない。Overlay の中のスクロールは変わらない。
// - Overlay の外で始まった操作には関わらない（Overlay の要素にだけ登録する）。
// CSS の overscroll-behavior: contain（overscroll-contain）と同じ結果を、それを扱わない場合にも得るためのもの。
// macOS の WebKit（Safari）は、中にスクロールする範囲がない（内容が収まる）要素では overscroll-behavior を扱わず、その要素の上の
// ホイールで文書がスクロールする（Playwright の macOS の WebKit の build で計測）。iPhone の Safari のタッチも同じと考えられる
// （推測。iPhone では確かめていない）。Chromium と CI の Linux の WebKit は、範囲がない要素でも扱う。
// overscroll-contain は外さない。スクロールの途中で端に達した場合（ブラウザーがスクロールを始めた後のイベントは止められない）は、
// CSS が文書に続けない。
// 使い方：返した関数を、Overlay の Positioner（Popup を含む要素）の ref に渡す。要素が DOM から外れる（閉じる）と、登録を外す。
export function useOverscrollContain<T extends HTMLElement>(): React.RefCallback<T> {
  return React.useCallback((element: T | null) => (element ? containScroll(element) : undefined), [])
}

function containScroll(root: HTMLElement) {
  let lastX = 0
  let lastY = 0
  // 動かす向きに、root の中でスクロールできる要素がなければ止める。dx、dy は内容が動く向き（正は右と下）。
  // 縦と横のうち、大きい方の向きだけで判断する（トラックパッドの縦のスクロールには小さな横の成分が入る）。
  const block = (event: Event, dx: number, dy: number) => {
    if (!event.cancelable || (dx === 0 && dy === 0)) return
    const axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y"
    const delta = axis === "x" ? dx : dy
    for (let el = event.target instanceof Element ? event.target : null; el; el = el.parentElement) {
      if (canScroll(el, axis, delta)) return
      if (el === root) break
    }
    event.preventDefault()
  }
  const onWheel = (event: WheelEvent) => {
    // Ctrl とホイール（トラックパッドのピンチを含む）は、ブラウザーの拡大と縮小に使う。止めない
    if (!event.ctrlKey) block(event, event.deltaX, event.deltaY)
  }
  const onTouchStart = (event: TouchEvent) => {
    lastX = event.touches[0].clientX
    lastY = event.touches[0].clientY
  }
  const onTouchMove = (event: TouchEvent) => {
    // 2 本以上の指（拡大と縮小）は止めない
    if (event.touches.length !== 1) return
    const { clientX, clientY } = event.touches[0]
    // 指を上へ動かすと、内容は下へスクロールする
    const dx = lastX - clientX
    const dy = lastY - clientY
    lastX = clientX
    lastY = clientY
    block(event, dx, dy)
  }
  root.addEventListener("wheel", onWheel, { passive: false })
  root.addEventListener("touchstart", onTouchStart, { passive: true })
  root.addEventListener("touchmove", onTouchMove, { passive: false })
  return () => {
    root.removeEventListener("wheel", onWheel)
    root.removeEventListener("touchstart", onTouchStart)
    root.removeEventListener("touchmove", onTouchMove)
  }
}

// el が、delta の向き（正は下と右）にまだスクロールできるか。位置の端数（拡大率による）は 1px まで端とみなす。
function canScroll(el: Element, axis: "x" | "y", delta: number) {
  const style = getComputedStyle(el)
  // 文字の入力欄は、overflow の値によらず、入りきらない文字を横にスクロールする
  const overflow = axis === "y" ? style.overflowY : style.overflowX
  if (!/^(auto|scroll|overlay)$/.test(overflow) && !(axis === "x" && el instanceof HTMLInputElement)) return false
  if (axis === "y") {
    const max = el.scrollHeight - el.clientHeight
    return delta > 0 ? el.scrollTop < max - 1 : el.scrollTop > 1
  }
  const max = el.scrollWidth - el.clientWidth
  // 右から左の向き（direction: rtl）では、scrollLeft は右端で 0、左へ行くほど負になる
  const left = style.direction === "rtl" ? el.scrollLeft + max : el.scrollLeft
  return delta > 0 ? left < max - 1 : left > 1
}
