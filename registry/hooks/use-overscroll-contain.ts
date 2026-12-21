"use client"

import * as React from "react"

// 開いている Overlay の上で始まったホイールとタッチのスクロールを、文書に続けない。Popover、Dropdown Menu、Select、Combobox
// （Multi Select を含む）が使う。
// - Overlay の中に、その向きにスクロールできる要素がない場合（スクロールする範囲がない、または動かす向きの端に達している）は、
//   イベントの既定の動作を止める（preventDefault）。文書はスクロールしない。
// - その向きにスクロールできる要素がある場合は止めない。Overlay の中のスクロールは変わらない。調べる要素は、イベントの合成された
//   経路（composedPath）のうち Overlay の要素までで、開いた shadow root の中の要素も含む。閉じた shadow root（mode: "closed"）の
//   中は Overlay の要素から見えないため、その中でスクロールする要素は調べられず、Overlay の中のほかの要素と Overlay 自身が
//   その向きにスクロールできない場合（内容が収まる、またはその向きの端に達している）は操作を止める（制限）。
// - 斜めの操作は、縦と横のうち大きい方の向きだけで判断する（小さい方の向きにスクロールできる要素があっても、大きい方の向きに
//   なければ止める）。
// - Chromium は、フォーカスのある数値の入力欄（type="number"）の上のホイールで値を増減する。入力欄はスクロールしないため、
//   その向きにスクロールできる要素がなければ、このホイールも止める（値は変わらない）。WebKit は値を変えず、止めなければ文書が
//   スクロールするため、例外にしない。
// - カスタマイズできる select（appearance: base-select。Chromium と WebKit）の選択肢の一覧（::picker(select)）は、経路に含まれず、
//   スクロールの位置を読めない。一覧が開いている間（select が :open に合う間）は、その select を経路に含む操作を止めない
//   （v0.1.1 と同じ。一覧の端に達した後のホイールは文書に続く。一覧は Overlay のスクロールの連なりの外にある）。
// - Overlay の外で始まった操作には関わらない（Overlay の要素にだけ登録する）。
// - 別の文書（iframe など）に Portal した Overlay でも同じに判断する（要素の判定と computed style をその要素の文書で行う）。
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
  // 最後に受け取ったタッチのイベントの 1 本目の指（touches[0]）と、その位置。指が触れる、動く、離れるたびに読み直す
  // （指の本数が変わった後の最初の移動を、離れた指や古い位置と比べないため）
  let last: { id: number; x: number; y: number } | null = null
  const remember = (event: TouchEvent) => {
    const touch = event.touches[0]
    last = touch ? { id: touch.identifier, x: touch.clientX, y: touch.clientY } : null
  }
  // 動かす向きに、root の中でスクロールできる要素がなければ止める。dx、dy は内容が動く向き（正は右と下）。
  // 縦と横のうち、大きい方の向きだけで判断する（トラックパッドの縦のスクロールには小さな横の成分が入る）。
  const block = (event: Event, dx: number, dy: number) => {
    if (!event.cancelable || (dx === 0 && dy === 0)) return
    const axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y"
    const delta = axis === "x" ? dx : dy
    // event.target は、shadow root の外（root）では shadow host に置き換わる。composedPath は開いた shadow root の中の要素も含む
    for (const node of event.composedPath()) {
      if (isElement(node) && (canScroll(node, axis, delta) || isOpenPicker(node))) return
      if (node === root) break
    }
    event.preventDefault()
  }
  const onWheel = (event: WheelEvent) => {
    // Ctrl とホイール（トラックパッドのピンチを含む）は、ブラウザーの拡大と縮小に使う。止めない
    if (!event.ctrlKey) block(event, event.deltaX, event.deltaY)
  }
  const onTouchMove = (event: TouchEvent) => {
    const touch = event.touches[0]
    // 2 本以上の指（拡大と縮小）は止めない。前の位置を持たない指（前のイベントの 1 本目と違う指）は、向きが分からないため止めず、
    // 次の移動から判断する
    if (event.touches.length !== 1 || !last || last.id !== touch.identifier) {
      remember(event)
      return
    }
    // 指を上へ動かすと、内容は下へスクロールする
    const dx = last.x - touch.clientX
    const dy = last.y - touch.clientY
    remember(event)
    block(event, dx, dy)
  }
  root.addEventListener("wheel", onWheel, { passive: false })
  root.addEventListener("touchstart", remember, { passive: true })
  root.addEventListener("touchmove", onTouchMove, { passive: false })
  root.addEventListener("touchend", remember, { passive: true })
  root.addEventListener("touchcancel", remember, { passive: true })
  return () => {
    root.removeEventListener("wheel", onWheel)
    root.removeEventListener("touchstart", remember)
    root.removeEventListener("touchmove", onTouchMove)
    root.removeEventListener("touchend", remember)
    root.removeEventListener("touchcancel", remember)
  }
}

// instanceof Element は、別の文書（iframe）の要素では false になる。nodeType で判定する
const isElement = (node: EventTarget): node is Element => (node as Node).nodeType === 1

// el が、選択肢の一覧（picker）を開いている select か。カスタマイズできる select（appearance: base-select。Playwright 1.65.1 の
// Chromium と WebKit が扱う）は、選択肢を一覧（::picker(select)）に表示する。一覧は疑似要素で、経路に含まれず、スクロールの位置を
// スクリプトから読めない。開いている間は、その select を経路に含む操作を止めず、ブラウザーに任せる（PR #133 の delta review 2 の
// P1）。:open を扱わないエンジンでは matches が例外を投げるため、開いていないとみなす
function isOpenPicker(el: Element) {
  if (el.localName !== "select") return false
  try {
    return el.matches(":open")
  } catch {
    return false
  }
}

// el が、delta の向き（正は下と右）にまだスクロールできるか。位置の端数（拡大率による）は 1px まで端とみなす。
function canScroll(el: Element, axis: "x" | "y", delta: number) {
  const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el)
  // 文字の入力欄は、overflow の値によらず、入りきらない文字を横にスクロールする。一覧のボックス（size が 2 以上、または multiple の
  // select）は、overflow の値によらず縦にスクロールする（WebKit は computed の overflow-y を visible と返し、author の hidden でも
  // ホイールでスクロールする。Chromium は scroll と返す。PR #133 の delta review の R1）。1 行の select は範囲が 0 で、動かせない
  const overflow = axis === "y" ? style.overflowY : style.overflowX
  const scrollsItself = axis === "x" ? el.localName === "input" : el.localName === "select"
  if (!/^(auto|scroll|overlay)$/.test(overflow) && !scrollsItself) return false
  if (axis === "y") {
    const max = el.scrollHeight - el.clientHeight
    return delta > 0 ? el.scrollTop < max - 1 : el.scrollTop > 1
  }
  const max = el.scrollWidth - el.clientWidth
  // 右から左の向き（direction: rtl）では、scrollLeft は右端で 0、左へ行くほど負になる
  const left = style.direction === "rtl" ? el.scrollLeft + max : el.scrollLeft
  return delta > 0 ? left < max - 1 : left > 1
}
