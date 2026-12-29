"use client"

import * as React from "react"

import { cn } from "@/lib/utils"
import type { FormBlocker, FormValues } from "@/patterns/form-state"

// Flow Design Form Layout（Patterns / Forms & Workflows）
// フォームの列、操作ボタン、保存できない理由の表示。定義と判断基準は docs/web/patterns/form-layout.md を参照。
//
// 既存の部品をそのまま使う：Field、FieldLabel、FieldGroup（項目の間 16px）、FieldSet、FieldLegend、FieldDescription、
// FieldError、FieldRequiredMark、FieldOptionalMark（Components）と、Section、SectionStack（App Structure）。
// フォームの幅は PageLayout の width="focused"（40rem、640px）を基本とする。
// この部品が加えるのは、Components と App Structure にない次の 3 つだけである。
// - FormRow：関係の強い項目（姓と名、開始日と終了日、数値と単位）を横に並べる。領域が狭いと 1 列になる。
// - FormActions：フォームの末尾の操作ボタン。長いフォームでは画面の下に固定できる（sticky）。
// - SaveBlockerNotice：保存ボタンが押せない理由と、該当する項目へ移動するボタン。

const rowTemplates = {
  // 同じ重みの 2 項目（姓と名、開始日と終了日、最小値と最大値）
  equal: "@md/form-row:grid-cols-2",
  // 数値と単位、郵便番号と住所の検索のように、片方が短い項目
  "value-unit": "@md/form-row:grid-cols-[minmax(0,1fr)_minmax(0,10rem)]",
} as const

/**
 * 関係の強い項目を横に並べる。並べる理由がない項目（空いた場所を埋めるため）には使わない。
 * 列の切り替えは、画面の幅ではなく、置かれた領域の幅（Container Query、28rem）で判断する。
 * 視覚の順序は DOM の順序と同じ（左から右、狭い領域では上から下）。order などで入れ替えない。
 */
function FormRow({
  columns = "equal",
  className,
  ...props
}: React.ComponentProps<"div"> & { columns?: keyof typeof rowTemplates }) {
  return (
    <div data-slot="form-row" data-columns={columns} className="@container/form-row min-w-0">
      <div className={cn("grid min-w-0 grid-cols-1 items-start gap-4", rowTemplates[columns], className)} {...props} />
    </div>
  )
}

// スクロールの領域（AppShellMain の main など）。overflow-y が auto か scroll の、最も近い祖先。
function scrollContainerOf(el: HTMLElement) {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if (o === "auto" || o === "scroll") return p
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}

/** 操作ボタンを固定する画面の幅（Tailwind の sm） */
const STICKY_QUERY = "(min-width: 40rem)"

const isTextEntry = (el: Element | null) =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLElement && el.isContentEditable) ||
  (el instanceof HTMLInputElement &&
    !["button", "checkbox", "radio", "range", "color", "file", "submit", "reset", "image", "hidden"].includes(el.type))

/** 操作の領域が sticky で、スクロールの領域の下端に貼り付いているか（下端が、見えている範囲の下端にある） */
function pinnedToBottom(bar: HTMLElement) {
  if (getComputedStyle(bar).position !== "sticky") return false
  const container = scrollContainerOf(bar)
  const viewBottom =
    container === document.scrollingElement || container === document.documentElement || container === document.body
      ? document.documentElement.clientHeight
      : container.getBoundingClientRect().top + container.clientTop + container.clientHeight
  // App Shell の overlay では、下に重なる Bottom Navigation の上端（main の下の余白の上）に貼り付く
  return bar.getBoundingClientRect().bottom >= viewBottom - (parseFloat(getComputedStyle(bar).getPropertyValue("--app-shell-cover-bottom")) || 0) - 1
}

type NoticeAnchor = "start" | "end"
/**
 * ボタンの上と下に、理由の文が占める高さ（領域の中。上下の余白を除く）。gap は、縦に積む配置で文の領域が表示されている間の、文と
 * ボタンの間（flex の gap-3。0.75rem。ルートの文字の大きさに合わせて変わる）。shown は文の領域が表示されているか（empty:hidden でない）
 */
function noticeSpaces(row: boolean, anchor: NoticeAnchor, notice: number, buttons: number, gap: number, shown: boolean) {
  const extra = row ? Math.max(notice, buttons) - buttons : shown ? notice + gap : 0
  return anchor === "start" ? { above: 0, below: extra } : { above: extra, below: 0 }
}

/**
 * 理由の文の置き方（Item 50）。理由の文の高さが変わっても、ボタン（保存など）を画面の上で動かさない。
 * - 領域が画面の下に貼り付いていない（固定しない、狭い画面、入力中、フォームの末尾まで見えている）：上端は動かず、下へ伸びる。
 *   ボタンを上端に置き、文をボタンの下（横に並べる配置では、ボタンを行の上端に揃える）に置く。
 * - 貼り付いている：下端は動かず、上へ伸びる。文をボタンの上に置き、ボタンを下端に揃える。
 * 文の高さが変わったときは、変わる前の置き方との比較で、ボタンの動きが小さい方を選ぶ。貼り付き方が変わったとき（スクロール、入力中の
 * 固定の解除）は、ボタンを押していない間に、貼り付き方に合う置き方へ戻す（戻しておくと、この後で文の高さが変わってもボタンは動かない）。
 * 押している間は、文の領域を低くしない（スクロールの範囲の末尾で、ブラウザがスクロールの位置を戻し、ボタンが動くため）。
 * 横に並べるかは、CSS（@lg/form-actions）が決めた並び（flex-direction）を読む。縦に積む配置では、DOM の順序で並べる（視覚の順序と
 * DOM の順序を同じにする。order を使わない）。並びを変えるときは、key で要素を移し、作り直さない（文の中の状態と読み上げの領域を保つ）。
 * 移した要素にあったフォーカスは戻す。
 */
function useNoticeArrangement(
  barRef: React.RefObject<HTMLDivElement | null>,
  noticeRef: React.RefObject<HTMLDivElement | null>,
  sticky: boolean
) {
  // 最初（サーバーの描画と、測る前）は、ボタンを DOM の先に置き、横に並べる配置だけ CSS で逆にする（measured: false の flex-row-reverse）。
  // 縦に積む配置（狭い画面）では、測った後も同じ並びのため、Hydration の後にボタンが動かない。以前は文を先に置き、393px では Hydration の後の
  // 最初の測定で文をボタンの後ろへ移し、ボタンが 21px 上へ動いた（PR #93 の独立レビュー L2）
  const [arrangement, setArrangement] = React.useState({ measured: false, noticeFirst: false, anchor: "start" as NoticeAnchor })
  const current = React.useRef(arrangement)
  const measured = React.useRef<{ row: boolean; pinned: boolean; anchor: NoticeAnchor; notice: number; buttons: number; shown: boolean } | null>(null)
  // ポインターを押している間（押してから、離した後の click まで）
  const pressing = React.useRef(false)
  // 押す前に、保持（押している間に文の領域を低くしない最小の高さ）を書いておく。押していない間は、文の領域の inline の min-height を、
  // 領域の自身の高さ（inline の値を外して測った高さ）にしておき、押した時点（pointerdown）から click までは style を書かない。
  // webkit-mobile では、押している間に style を書くと、その後のレイアウトで文書のスクロールの位置が 140 から 0 に変わることがあり、
  // 押したボタンが 140px 下へ動いて、離した位置がボタンの外になった（PR #93 の後の main は pointerdown で今の高さを書き、PR #115 の
  // 最初の版も、領域が CSS の最小の高さより高い場合は書いていた。PR #115 の独立レビュー M1）。
  // CSS の最小の高さ（縦に積む配置では 0、横に並べる配置ではボタンの高さ）にある間は、inline の値を置かない。保持がある間は、測るために
  // 一時的に外して同じ処理の中で戻し、測った値が変わった場合だけ新しい値にする（描画の前に戻すため、画面には出ない）
  const fit = React.useCallback(() => {
    const slot = noticeRef.current
    if (!slot || pressing.current) return
    const held = slot.style.minHeight
    if (held) slot.style.minHeight = ""
    const height = slot.getBoundingClientRect().height
    const floor = parseFloat(getComputedStyle(slot).minHeight) || 0
    const next = height > floor + 0.5 ? `${height}px` : ""
    if (slot.style.minHeight !== next) slot.style.minHeight = next
  }, [noticeRef])
  // 並びを変える時点でフォーカスがあった、操作の領域の中の要素
  const focused = React.useRef<HTMLElement | null>(null)
  // 置き方を確かめる（保持は書かない。スクロールの通知と、ResizeObserver の通知の中から呼ぶ）
  const arrange = React.useCallback(() => {
    const bar = barRef.current
    const slot = noticeRef.current
    const buttonsEl = bar?.querySelector<HTMLElement>("[data-slot=form-actions-buttons]")
    const layout = buttonsEl?.parentElement
    if (!bar || !slot || !buttonsEl || !layout) return
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    // 横に並べるか。CSS（@lg/form-actions の Container Query、32rem）が決めた並びを読む。clientWidth は整数に丸めた幅のため、32rem の
    // 前後（511.6px など）で CSS と食い違う
    const direction = getComputedStyle(layout).flexDirection
    const row = direction === "row" || direction === "row-reverse"
    const notice = slot.getBoundingClientRect().height
    const shown = getComputedStyle(slot).display !== "none"
    const buttons = buttonsEl.getBoundingClientRect().height
    const pinned = pinnedToBottom(bar)
    const gap = 0.75 * rem
    const natural: NoticeAnchor = pinned ? "end" : "start"
    const cur = current.current
    // 縦に積む配置で文をボタンの後ろへ移すと、文の要素を DOM の中で移す。フォーカスが文の中（項目へ移動するボタンなど）にある間は移さない
    const focusInNotice = slot.contains(document.activeElement)
    const prev = measured.current
    let anchor = cur.anchor
    let alignedTo = pinned
    if (!prev || prev.row !== row) {
      anchor = natural
      if (!row && focusInNotice && cur.noticeFirst) anchor = "end"
    } else if (Math.abs(notice - prev.notice) > 0.5 || shown !== prev.shown) {
      const before = noticeSpaces(prev.row, prev.anchor, prev.notice, prev.buttons, gap, prev.shown)
      // 貼り付いている間は下端からの距離、そうでなければ上端からの距離が、ボタンの位置を決める
      const move = (a: NoticeAnchor) => {
        const s = noticeSpaces(row, a, notice, buttons, gap, shown)
        return Math.abs(pinned ? s.below - before.below : s.above - before.above)
      }
      const other: NoticeAnchor = pinned ? "start" : "end"
      anchor = move(other) + 0.5 < move(natural) ? other : natural
      if (!row && anchor !== prev.anchor && focusInNotice) anchor = prev.anchor
    } else if (pinned !== prev.pinned && anchor !== natural) {
      // 貼り付き方が変わった。文の高さが変わっていない今のうちに、貼り付き方に合う置き方へ戻す。ボタンを押している間と、縦に積む配置で
      // フォーカスが文の中にある間は戻さず、次の機会（次のスクロールなど）に送る
      if (pressing.current || (!row && focusInNotice)) alignedTo = prev.pinned
      else anchor = natural
    }
    measured.current = { row, pinned: alignedTo, anchor, notice, buttons, shown }
    const next = { measured: true, noticeFirst: row || anchor === "end", anchor }
    if (cur.measured && next.noticeFirst === cur.noticeFirst && next.anchor === cur.anchor) return
    if (next.noticeFirst !== cur.noticeFirst && document.activeElement instanceof HTMLElement && bar.contains(document.activeElement)) {
      focused.current = document.activeElement
    }
    current.current = next
    setArrangement(next)
  }, [barRef, noticeRef])
  // 保持を合わせ直してから、置き方を確かめる
  const evaluate = React.useCallback(() => {
    fit()
    arrange()
  }, [fit, arrange])
  // 並びを変えて移した要素（ボタンか文）にフォーカスがあった場合は戻す（DOM の中で移すと、ブラウザはフォーカスを外す）。evaluate より先に行う
  React.useLayoutEffect(() => {
    const el = focused.current
    focused.current = null
    if (el && el.isConnected && document.activeElement !== el) el.focus({ preventScroll: true })
  }, [arrangement.noticeFirst])
  // 描画のたびに（理由の文は props で変わる）、画面に出る前に確かめる
  React.useLayoutEffect(evaluate)
  // 幅の変化と、props 以外による文の高さの変化
  React.useEffect(() => {
    const bar = barRef.current
    const slot = noticeRef.current
    if (!bar || !slot) return
    // 大きさの変化の通知の中では、保持を書き直さない。書くと同じ通知の中で操作の領域の高さが変わり、"ResizeObserver loop completed
    // with undelivered notifications" になる（forms-workflows.spec.ts の webkit。PR #115 の独立レビューの試作 B）。置き方だけをすぐに
    // 確かめ、保持は次の描画の前に合わせ直す（幅の変化で文の行の数が変わった場合など）
    let frame = 0
    const observer = new ResizeObserver(() => {
      arrange()
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(evaluate)
    })
    observer.observe(bar)
    observer.observe(slot)
    return () => {
      observer.disconnect()
      window.cancelAnimationFrame(frame)
    }
  }, [evaluate, arrange, barRef, noticeRef])
  // 押している間（文書のどこかでポインターを押してから、離した後の click まで）は、理由の領域を低くしない（押す前に書いた最小の高さ
  // を、押している間は書き直さない。fit）。スクロールの範囲の末尾まで見ている間に領域が低くなると、ブラウザがスクロールの位置を範囲に
  // 合わせて戻し、領域より上のすべて（保存のボタン、開いている一覧）が下へ動く。高くなる変化は、そのまま示す（上端の位置を変えない）
  React.useEffect(() => {
    const slot = noticeRef.current
    if (!slot) return
    let timer = 0
    const down = (event: PointerEvent) => {
      // 主ボタン（左ボタン、タッチ、ペン）の押下だけ。副ボタン（右ボタン）は click にならず、コンテキストメニューが pointerup を止める
      // 場合がある（以前は副ボタンでも保ち、pointerup が届かないと、以前の理由の高さの空きが残った。PR #93 の独立レビュー L3）
      if (event.button !== 0) return
      window.clearTimeout(timer)
      // style は書かない（保持は押す前に書いてある。fit）。以前は今の高さを書き、webkit-mobile で、pointerdown と mousedown の間に
      // 文書のスクロールの位置が 140 から 0 に変わって、押したボタンが 140px 下へ動き、離した位置がボタンの外になった（取り込みの
      // 実行のボタン。pages-app-flows.spec.ts の import。main aeed530b で 40 回のうち 8 回）
      pressing.current = true
    }
    const up = () => {
      if (!pressing.current) return
      window.clearTimeout(timer)
      // pointerup の後に届く click を先に済ませてから、保持を領域の自身の高さに合わせ直す（押している間に文が短くなった場合の空きを残さない）
      timer = window.setTimeout(() => {
        pressing.current = false
        evaluate()
      }, 0)
    }
    // pointerup が届かなかった押下も終える：どのボタンも押していないポインターの移動（ほかのウィンドウで離した場合など）と、
    // コンテキストメニュー（macOS の control キーと主ボタンの押下は、pointerdown の後にメニューを開く）
    const move = (event: PointerEvent) => {
      if (event.buttons === 0) up()
    }
    // FormActions が描画されない文の変化（文の部品の中の状態の変化）と、ResizeObserver が通知しない変化（保持した領域の中で文が短く
    // なった場合）も、保持を合わせ直す。保持の書き込み（領域の style）は除く
    const changes = new MutationObserver((records) => {
      if (records.every((r) => r.type === "attributes" && r.target === slot && r.attributeName === "style")) return
      evaluate()
    })
    changes.observe(slot, { childList: true, subtree: true, characterData: true, attributes: true })
    document.addEventListener("pointerdown", down, true)
    window.addEventListener("pointerup", up, true)
    window.addEventListener("pointercancel", up, true)
    window.addEventListener("pointermove", move, true)
    window.addEventListener("contextmenu", up, true)
    window.addEventListener("blur", up)
    return () => {
      // 押している間に外れた（unmount）場合も、最小の高さと押している状態を解く
      window.clearTimeout(timer)
      document.removeEventListener("pointerdown", down, true)
      window.removeEventListener("pointerup", up, true)
      window.removeEventListener("pointercancel", up, true)
      window.removeEventListener("pointermove", move, true)
      window.removeEventListener("contextmenu", up, true)
      window.removeEventListener("blur", up)
      changes.disconnect()
      pressing.current = false
      slot.style.minHeight = ""
    }
  }, [noticeRef, evaluate])
  // 貼り付き方の変化（スクロールと、画面の高さの変化）
  React.useEffect(() => {
    const bar = barRef.current
    if (!sticky || !bar) return
    const container = scrollContainerOf(bar)
    const target: HTMLElement | Window =
      container === document.scrollingElement || container === document.documentElement || container === document.body ? window : container
    // スクロールは文の領域の高さを変えないため、置き方だけを確かめる（保持を測り直さない）
    target.addEventListener("scroll", arrange, { passive: true })
    window.addEventListener("resize", evaluate)
    return () => {
      target.removeEventListener("scroll", arrange)
      window.removeEventListener("resize", evaluate)
    }
  }, [sticky, evaluate, arrange, barRef])
  return arrangement
}

/**
 * フォームの末尾の操作ボタン。キャンセル（Secondary）を左、保存（Primary）を右に置く。
 * notice には SaveBlockerNotice などを渡し、ボタンの左に表示する。狭い領域（32rem 未満）では、ボタンの下に表示する（画面の下に
 * 貼り付いている間は、ボタンの上）。文の高さが変わっても、ボタンを動かさない（useNoticeArrangement。Item 50）。
 * notice の要素は、理由がない間も残す（SaveBlockerNotice は要素を残す）。null を渡すと、理由の領域は表示されず（empty:hidden）、
 * 押している間に領域を低くしない保持（最小の高さ）も働かない。
 *
 * sticky：長いフォームや Sheet で、画面の下に固定する。
 * - 固定するのは画面の幅が 640px 以上のときだけ。狭い画面では、理由の文と折り返したボタンが画面の多くを覆うため、
 *   フォームの末尾に置く。
 * - スクロールの領域の scroll-padding-bottom に、この要素の高さを設定する。フォーカスした入力欄、エラー、
 *   エラーの概要からの移動先が、固定した操作ボタンの下に隠れない。1 つのスクロールの領域に 1 つまで置く。
 *   通知（Toast）の表示中は、スクロールの領域の通知の並びの分の余白（--toast-scroll-padding。toast.tsx、app-shell.tsx）と
 *   大きい方を使う。
 * - 下の余白に Safe Area（--app-safe-bottom）を含める。
 * - タッチ操作の端末（タブレットなど）で文字の入力欄にフォーカスがある間は、固定を解除する（ソフトウェアキーボードの上に残り、
 *   入力の領域を狭くしないため）。固定を解除しても、フォームの末尾の位置は変わらない。
 * - 狭い領域では、ボタンの文字を折り返さず、収まらないボタンを次の行に送る。
 */
function FormActions({
  sticky = false,
  notice,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  sticky?: boolean
  /** 保存できない理由など、ボタンの近くに示す文 */
  notice?: React.ReactNode
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const noticeRef = React.useRef<HTMLDivElement>(null)
  const [typing, setTyping] = React.useState(false)
  const arrangement = useNoticeArrangement(ref, noticeRef, sticky)

  React.useEffect(() => {
    const el = ref.current
    if (!sticky || !el) return
    const container = scrollContainerOf(el)
    const previous = container.style.scrollPaddingBottom
    const wide = window.matchMedia(STICKY_QUERY)
    const apply = () => {
      container.style.scrollPaddingBottom = wide.matches ? `max(calc(${Math.ceil(el.getBoundingClientRect().height) + 16}px + var(--app-shell-cover-bottom, 0px)), var(--toast-scroll-padding, 0px))` : previous
    }
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(el)
    wide.addEventListener("change", apply)
    return () => {
      observer.disconnect()
      wide.removeEventListener("change", apply)
      container.style.scrollPaddingBottom = previous
    }
  }, [sticky])

  React.useEffect(() => {
    if (!sticky) return
    const coarse = window.matchMedia("(pointer: coarse)")
    const update = () => setTyping(coarse.matches && isTextEntry(document.activeElement) && !(document.activeElement as HTMLInputElement).readOnly)
    document.addEventListener("focusin", update)
    document.addEventListener("focusout", update)
    return () => {
      document.removeEventListener("focusin", update)
      document.removeEventListener("focusout", update)
    }
  }, [sticky])

  // 理由の文の領域。横に並べる配置では、ボタンの高さ（--control-height）を最小の高さにし、文を縦の中央に置く（1 行の文がボタンと
  // 並ぶ。ボタンの高さを超えるまで、行の高さは変わらない）。縦に積む配置では、領域が表示されている間（notice の要素がある間）、
  // 文が画面に見えるかに関係なく、ボタンとの間を空ける（flex の gap-3。main と同じ）。PR #93 の以前の版は、文が見える間だけ間を
  // 空け（mt-3、mb-3）、間は文が現れた後の 2 回目の描画で付いた。Chromium では、貼り付いていない縦に積む配置でスクロールの範囲の
  // 末尾まで見ている間、その 2 回目の描画でスクロールの位置が間の分だけ進み、押している保存のボタンが 12px 上へ動いた（PR #93 の
  // 独立レビュー M2。scroll anchoring が、フォームの後ろの要素を基準に選んだためと推測している。WebKit では動かない）
  const noticeSlot = (
    <div
      key="notice"
      ref={noticeRef}
      data-slot="form-actions-notice"
      className="min-w-0 empty:hidden @lg/form-actions:flex @lg/form-actions:min-h-(--control-height) @lg/form-actions:flex-1 @lg/form-actions:flex-col @lg/form-actions:justify-center"
    >
      {notice}
    </div>
  )

  // 並びを変えるときは、key で要素を移す（作り直さない）
  const buttons = (
    <div key="buttons" data-slot="form-actions-buttons" className="flex flex-wrap justify-end gap-2 max-sm:*:grow max-sm:*:whitespace-nowrap @lg/form-actions:ml-auto">
      {children}
    </div>
  )

  return (
    <div
      ref={ref}
      data-slot="form-actions"
      data-sticky={sticky || undefined}
      data-typing={typing || undefined}
      className={cn(
        "@container/form-actions flex min-w-0 flex-col gap-3",
        sticky &&
          "sm:sticky sm:bottom-0 sm:z-10 sm:border-t sm:border-border sm:bg-background sm:pt-4 sm:pb-[max(1rem,var(--app-safe-bottom,0px))] sm:data-typing:static",
        className
      )}
      {...props}
    >
      <div
        data-anchor={arrangement.anchor}
        className={cn(
          "flex min-w-0 flex-col gap-3 @lg/form-actions:justify-between",
          // 測る前（サーバーの描画）は、DOM の順序がボタン、文のため、横に並べる配置では逆にして、文を左に置く（useNoticeArrangement）
          arrangement.measured ? "@lg/form-actions:flex-row" : "@lg/form-actions:flex-row-reverse",
          arrangement.anchor === "end" ? "@lg/form-actions:items-end" : "@lg/form-actions:items-start"
        )}
      >
        {arrangement.noticeFirst ? [noticeSlot, buttons] : [buttons, noticeSlot]}
      </div>
    </div>
  )
}

// フォーカスを受ける要素（tabindex が -1 の要素を含む）と、そのうち操作できないもの
const focusableSelector = "input:not([type=hidden]), select, textarea, button, a[href], [tabindex], [contenteditable=true]"
const inoperable = (el: Element) => el.matches(":disabled, [data-disabled], [aria-disabled=true], [aria-hidden=true]")

/**
 * id の要素から、フォーカスを移す操作部品を決める。
 * - Checkbox と Switch：id は Base UI が隠れた input に付けるため、同じ Field の操作部品。
 * - フォーカスを受ける要素（入力欄、Select と Combobox のトリガー、tabindex を付けたまとまり）：その要素。
 * - フォーカスを受けない要素：中の操作できる部品。Radio Group（id がグループの要素 role="radiogroup" か、選択肢を囲む要素に付く）では、
 *   選ばれている選択肢、なければ最初の選べる選択肢（Tab キーでグループに入ったときと同じ選択肢）。Checkbox を並べたまとまりなどでは、
 *   最初の操作できる部品。
 */
function focusTargetOf(el: HTMLElement) {
  if (el instanceof HTMLInputElement && el.getAttribute("aria-hidden") === "true")
    return el.closest("[data-slot=field], [data-slot=field-item]")?.querySelector<HTMLElement>("[role=checkbox],[role=switch],[role=radio]") ?? null
  if (el.matches(focusableSelector)) return el
  const controls = [...el.querySelectorAll<HTMLElement>(focusableSelector)].filter((c) => !inoperable(c))
  return controls.find((c) => c.getAttribute("role") === "radio" && c.getAttribute("aria-checked") === "true") ?? controls[0] ?? null
}

/**
 * Field の中の操作部品にフォーカスを移す。エラーの概要や、保存できない理由のボタンから使う。移す先は focusTargetOf。
 * フォーカスが移った場合に true を返す。
 */
function focusFormControl(id: string) {
  const el = document.getElementById(id)
  if (!el) return false
  const target = focusTargetOf(el)
  if (!target) return false
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: "center" })
  return document.activeElement === target
}

// 見えている理由の文。summary と unknownText は文、items は detail の項目のボタン（項目名と種類。first は「最初の項目へ移動」だけを置く場合）
type NoticeItem = { name: string; label: string; kind: keyof typeof kindLabel }
type NoticeText = { summary: string; unknownText: string; items: readonly NoticeItem[]; first: boolean }

const overlayFooter = "[data-slot=dialog-footer], [data-slot=sheet-footer]"

// Dialog と Sheet の下端に置いた理由の文の配置（640px 未満）。下端は、子をボタンの行に均等の幅で並べる（*:flex-1）。理由の文が
// ボタンの行に入ると、ボタンが文の高さまで伸び（エラーがなくても 63〜126px）、文が変わるとボタンの高さと位置が変わって、タップが
// 失われた（PR #119 のレビューの M1）。理由の文は 1 行を占め、見える文がない間は行を作らない（空の行と行の間隔を残さない。
// 支援技術に伝える文は残る）。理由の文に付ける className の basis-full は、下端の *:flex-1（:is(.\*\:flex-1>*)）と詳細度が同じで、
// Tailwind がバリアントの付いたクラスを後に出力するため効かない。そのため、下端の中の理由の文を詳細度の高いセレクター
// （:is(下端)>理由の文）で指定する。下端の側（DialogFooter、SheetFooter）ではなく、ここに置く（ui の部品は、パターンの部品を知らない）
const overlayFooterRow = "max-sm:[:is([data-slot=dialog-footer],[data-slot=sheet-footer])>&]:basis-full"
const overlayFooterNoRow = "max-sm:[:is([data-slot=dialog-footer],[data-slot=sheet-footer])>&]:absolute"

// タッチで押した場合に、pointerup の後で click を待つ上限（ミリ秒）。click が続かないタッチ（長押しなど）で、古い文を残し続けない。
// ダブルタップの拡大のために click を 300〜350 ミリ秒遅らせるブラウザーでも、click の前に終わらない長さにする
const touchClickWaitMs = 1000

/**
 * SaveBlockerNotice の holdWhilePressed。理由の文を置いた Dialog か Sheet の下端（理由の文が下端の中にあれば、その下端。本文に
 * 置いた場合は、同じ Dialog か Sheet の下端）のボタンか、理由の文の中のボタン（detail の項目のボタン、「最初の項目へ移動」）を
 * 主ボタンで押している間に文が変わったら、押した時点の文を返す。それ以外は null（今の文を示す）。
 * 理由の文の中のボタンも保つのは、入力の直後に項目のボタンを押すと、押した時点の Blur で種類が変わり（「入力の途中」から
 * 「修正が必要」）、項目のボタンの行が変わって、押したボタンが動いたため（英語の招待の Dialog、393x1000。ロールとメールアドレスの
 * 項目のボタンへの押下が、4 つの project のすべてで項目のボタンの一覧に届き、フォーカスが移らなかった）。
 * 押した時点（pointerdown）では ref に文を控えるだけで、再描画せず、DOM に何も書かない（WebKit は押している間の DOM の変更の後の
 * レイアウトで文書のスクロール位置を変えることがある。PR #115 のレビュー）。押している間に入力欄の Blur で文が変わると、その描画で
 * 控えた文を返し、見える文は変わらない。
 * 終わり：
 * - マウスとペン（pointerType が touch 以外。ペンはマウスと同じに扱う）：pointerup、pointercancel、lostpointercapture の早いもの
 *   （click は待たない。ボタンの外で離した場合や、押下が取り消された場合も、その時点で今の文を示す）。マウスでは、入力欄の Blur は
 *   mousedown（pointerdown の直後）で起きる。
 * - タッチ：指を離した後の click（Blur は、pointerup と touchend の後の互換の mousedown で起き、click の前に文が変わる。
 *   pointerup で終えると、mousedown と mouseup の間に文とボタンの位置が変わり、タップが失われた。PR #119 のレビューの M1）。
 *   click が続かない場合のために、pointercancel と、離してから touchClickWaitMs の経過でも終える。
 * - click の前に次の押下が始まった場合（click が続かなかったタッチの後）は、保持をその押下の終わり（その押下の種類の終わり）まで
 *   続ける。次の押下の時点で終えると、その押下の下で文が変わり、押した要素が動く。
 * - どれも：どのボタンも押していないマウスの移動と、ウィンドウの blur（ほかのウィンドウで離して pointerup が届かなかった押下）。
 */
function usePressedFooterHold(rootRef: React.RefObject<HTMLDivElement | null>, enabled: boolean, text: NoticeText) {
  const [, rerender] = React.useReducer((n: number) => n + 1, 0)
  const pressed = React.useRef<NoticeText | null>(null)
  const latest = React.useRef(text)
  React.useLayoutEffect(() => {
    latest.current = text
  })
  React.useEffect(() => {
    const root = rootRef.current
    if (!enabled || !root) return
    const footer = root.closest(overlayFooter) ?? root.closest("[data-slot=dialog-content], [data-slot=sheet-content]")?.querySelector(overlayFooter)
    if (!footer) return
    let touch = false
    let touchTimer: number | undefined
    const end = () => {
      window.clearTimeout(touchTimer)
      touchTimer = undefined
      touch = false
      const kept = pressed.current
      if (!kept) return
      pressed.current = null
      if (!sameNoticeText(kept, latest.current)) rerender()
    }
    // 終わっていない保持（click が続かなかったタッチ）がある間の次の押下。window の捕捉で先に受ける。ここで保持を終えると、
    // 次の押下の下で文が変わり、押した要素が動いた（PR #119 の差分のレビュー：英語の招待で、メールアドレスの項目のボタンへのタップが
    // ロールへ届いた）。保持はこの押下の間も続け、この押下の終わり（この押下の種類の終わり）で終える。上限の時間は止め、この押下を
    // 離した時点から数え直す（上限の時間が、この押下の間に過ぎて文が変わらない）
    const next = (event: Event) => {
      if (!pressed.current) return
      window.clearTimeout(touchTimer)
      touchTimer = undefined
      touch = (event as PointerEvent).pointerType === "touch"
    }
    // 下端と理由の文の捕捉が後に続く。その中のボタンの押下なら保つ。続いている保持があれば、その文のまま保つ（見える文を変えない）
    const down = (event: Event) => {
      const e = event as PointerEvent
      if (e.button !== 0 || !e.isPrimary || !(e.target instanceof Element) || !e.target.closest("button")) return
      pressed.current ??= latest.current
      touch = e.pointerType === "touch"
    }
    // pointerup と lostpointercapture。タッチは click まで保ち、上限の時間だけを数え始める
    const release = () => {
      if (!touch) return end()
      if (pressed.current && touchTimer === undefined) touchTimer = window.setTimeout(end, touchClickWaitMs)
    }
    // click で終えるのはタッチの保持だけ（マウスの押下の間に、キーボードで別のボタンを押した click では終えない）
    const clickEnd = () => {
      if (touch) end()
    }
    const move = (event: PointerEvent) => {
      if (event.buttons === 0 && event.pointerType !== "touch") end()
    }
    const pressable = footer.contains(root) ? [footer] : [footer, root]
    window.addEventListener("pointerdown", next, true)
    for (const el of pressable) el.addEventListener("pointerdown", down, true)
    window.addEventListener("pointerup", release, true)
    window.addEventListener("lostpointercapture", release, true)
    window.addEventListener("pointercancel", end, true)
    window.addEventListener("click", clickEnd, true)
    window.addEventListener("pointermove", move, true)
    window.addEventListener("blur", end)
    return () => {
      window.removeEventListener("pointerdown", next, true)
      for (const el of pressable) el.removeEventListener("pointerdown", down, true)
      window.removeEventListener("pointerup", release, true)
      window.removeEventListener("lostpointercapture", release, true)
      window.removeEventListener("pointercancel", end, true)
      window.removeEventListener("click", clickEnd, true)
      window.removeEventListener("pointermove", move, true)
      window.removeEventListener("blur", end)
      window.clearTimeout(touchTimer)
      pressed.current = null
    }
  }, [rootRef, enabled])
  // 控えた文は ref にあり、押している間の描画（Blur で文が変わったとき）でだけ読む。
  const kept = enabled ? pressed.current : null
  return kept && !sameNoticeText(kept, text) ? kept : null
}

function sameNoticeText(a: NoticeText, b: NoticeText) {
  return (
    a.summary === b.summary &&
    a.unknownText === b.unknownText &&
    a.first === b.first &&
    a.items.length === b.items.length &&
    a.items.every((x, i) => x.name === b.items[i].name && x.label === b.items[i].label && x.kind === b.items[i].kind)
  )
}

const kindLabel = { missing: "未入力", incomplete: "入力の途中", invalid: "修正が必要", checking: "確認中", "check-failed": "確認できなかった" } as const
const englishKindLabel: Record<keyof typeof kindLabel, string> = {
  missing: "missing",
  incomplete: "incomplete",
  invalid: "needs correction",
  checking: "checking",
  "check-failed": "could not check",
}

// 英語の文の途中の項目名。先頭だけが大文字の名前（"Number of users"）は小文字にし、the を付ける。略語（"URL"）はそのまま
// （form-state の既定の英語の文と同じ）。以前は "Could not check Number of users" だった（PR #108 の独立レビューの P2）
const englishLabel = (label: string) => `the ${/^[A-Z][a-z]/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label}`
const englishList = (items: string[]) =>
  items.length <= 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`

/**
 * 保存ボタンが押せない理由。保存ボタンの aria-describedby に id を渡す。
 * - 未入力の項目と、入力の途中の項目（エラーをまだ表示していない）は「あと N 項目」と数える。
 * - エラーを表示している項目は「修正が必要」と数える。
 * - 非同期の検証の結果を待っている間（確認中）は、画面には示さず、支援技術にだけ「確認しています」と伝える。確認中は、その項目の
 *   入力欄の中の Loading で示す（Item 43）。結果が届いたときにこの行が消えると、理由をボタンの上に置く配置（狭い領域で、操作の領域が
 *   画面の下に貼り付いている間。Item 43 の時点では、狭い領域では常にボタンの上に置いた）で保存ボタンが動き、押している操作が
 *   失われるため。検証できなかった（check-failed）場合は、保存できない理由として示す。
 * detail を指定すると、該当する項目へ移動するボタンを置く（長いフォーム）。項目が detailLimit 以下なら項目ごとに並べ、
 * 超える場合は最初の項目へのボタンだけを置く。
 * reason：項目以外の、保存できない理由。指定すると、項目の理由の代わりに示す（Focusable Disabled の保存ボタンの
 * aria-describedby の参照先を空にしない）。unknown は画面に示し、submitting と composing は支援技術にだけ伝える。
 * 理由がないときは、何も表示しない（要素は残し、aria-describedby の参照先を保つ）。
 * holdWhilePressed：下端の操作か、理由の文の中のボタンを押している間、見えている理由の文を押した時点の文に保つ（usePressedFooterHold）。
 */
function SaveBlockerNotice<V extends FormValues>({
  blockers,
  hidden = false,
  detail = false,
  detailLimit = 3,
  goal: goalOverride,
  locale = "ja",
  unchanged = false,
  reason,
  onFocusField,
  holdWhilePressed = false,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  blockers: readonly FormBlocker<V>[]
  /** 理由を示さない（保存中、変換中、変更がない場合など） */
  hidden?: boolean
  /** 該当する項目へ移動するボタンを置く */
  detail?: boolean
  /** 項目ごとのボタンを並べる上限。超える場合は「最初の項目へ移動」だけを置く（入力を始めたばかりのフォームで、一覧が長くならない） */
  detailLimit?: number
  /** 理由がなくなったときにできること（「保存できます」「次へ進めます」） */
  goal?: string
  /** Notice copy and accessible text. The default preserves the Japanese wording. */
  locale?: "ja" | "en"
  /**
   * 変更がないため保存ボタンを押せない（編集のフォーム）。見た目では示さず、支援技術にだけ伝える
   * （変更していないフォームの保存ボタンが押せないことは見ればわかるため。原則 04）
   */
  unchanged?: boolean
  /**
   * 項目以外の、保存できない理由（useFormState の状態）。
   * unknown：保存の結果が不明（status が "unknown"）。「保存されたかを確かめると{goal}」を示す。
   * submitting：保存中。composing：IME の変換中。どちらも見た目では示さず（Loading と入力中の表示でわかるため）、支援技術にだけ伝える。
   */
  reason?: "unknown" | "submitting" | "composing"
  onFocusField?: (name: FormBlocker<V>["name"]) => void
  /**
   * 中央に置く Dialog と、下端に付く Sheet で、理由の文を下端（DialogFooter、SheetFooter）か本文に置く場合に指定する（Item 50）。
   * 下端のボタンを押した時点（pointerdown）に入力欄の Blur で規則のエラーが現れると、理由の文が変わり（「あと N 項目を入力すると」から
   * 「修正が必要な項目が」へ）、行の数が変わる。中央に置く Dialog は高さの変化の半分だけ、下端に付く Sheet は変化の分だけ、
   * 押しているボタンが動き、離した位置がボタンの外になって押した操作が失われた。
   * 指定すると、同じ下端のボタンか、理由の文の中のボタン（項目のボタン。入力の直後に押すと、Blur で種類が変わって項目のボタンの
   * 行が変わる）を主ボタンで押している間（マウスとペンは pointerdown から、pointerup、pointercancel、lostpointercapture の
   * 早いものまで。タッチは、指を離した後の click まで。click が続かない場合は、pointercancel か、離してから 1 秒まで。その前に
   * 次の押下が始まれば、その押下の終わりまで）は、見えている文を押した時点の文に保つ。押した時点では DOM に何も書かず、押している
   * 間に文が変わったときだけ、その描画で押した時点の文を示す。保つのは見えている文だけ：要約の文（summary と unknown の文）と、
   * detail の項目のボタンの見える文（項目、順序、項目名と種類。PR #119 のレビューの L1 と N2。招待の Dialog の英語では、種類が
   * 「入力の途中」から「修正が必要」に変わると項目のボタンが 2 行になり、要約の文だけを保つとキャンセルが 22px 動く）。
   * 支援技術に伝える文はすぐに変わる：要約の文（保存ボタンの aria-describedby の参照先、sr-only）と、項目のボタンの名前（見える文は
   * aria-hidden、今の項目名と種類は sr-only。1 回だけ読まれる）。保持で示しているだけの項目のボタンは、押されると今の状態で動く
   * （今も理由の項目なら移動し、理由でなくなった項目は何もしない。aria-disabled）。項目のエラー（短い文、アイコン、入力欄の説明）と、
   * 保存ボタンを押せるかは、保たない。
   * キーボードの操作は保たない（Tab でボタンへ移った時点で Blur が起き、押す前に文が変わるため、保つ文の変化がない）。FormActions の
   * 中では指定しない（FormActions は、理由の文をボタンの下か横に置き、押している間は領域を低くしない）。
   */
  holdWhilePressed?: boolean
}) {
  const goal = goalOverride ?? (locale === "en" ? "you can save" : "保存できます")
  const list = hidden || reason ? [] : blockers
  const toFill = list.filter((b) => b.kind === "missing" || b.kind === "incomplete")
  const invalid = list.filter((b) => b.kind === "invalid")
  const checking = list.filter((b) => b.kind === "checking")
  const checkFailed = list.filter((b) => b.kind === "check-failed")
  // 修正が必要な項目と確認できなかった項目を先に、その後は画面の順序
  const ordered = [...invalid, ...checkFailed, ...toFill]
  // 理由が 1 種類だけなら、何をすれば goal になるかを示す。複数の種類があれば、種類ごとの件数を並べる
  const failedLabels = locale === "en" ? englishList(checkFailed.map((b) => englishLabel(b.label))) : checkFailed.map((b) => b.label).join("、")
  const parts: string[] = []
  const fields = (n: number) => `${n} field${n === 1 ? "" : "s"}`
  if (locale === "en") {
    if (toFill.length && invalid.length) parts.push(`${fields(toFill.length)} incomplete; ${fields(invalid.length)} ${invalid.length === 1 ? "needs" : "need"} correction`)
    else if (toFill.length) parts.push(checkFailed.length ? `${fields(toFill.length)} incomplete` : `Complete ${fields(toFill.length)} and ${goal}`)
    else if (invalid.length) parts.push(`${fields(invalid.length)} ${invalid.length === 1 ? "needs" : "need"} correction`)
    if (checkFailed.length) parts.push(parts.length ? `Could not check ${failedLabels}` : `Could not check ${failedLabels}. Check again and ${goal}`)
  } else {
    if (toFill.length && invalid.length) parts.push(`未入力の項目が ${toFill.length} つ、修正が必要な項目が ${invalid.length} つあります`)
    else if (toFill.length) parts.push(checkFailed.length ? `未入力の項目が ${toFill.length} つあります` : `あと ${toFill.length} 項目を入力すると${goal}`)
    else if (invalid.length) parts.push(`${invalid.length} 項目に修正が必要です`)
    if (checkFailed.length) parts.push(parts.length ? `${failedLabels}を確かめられませんでした` : `${failedLabels}を確かめられませんでした。確かめ直すと${goal}`)
  }
  const summary = parts.join(locale === "en" ? ". " : "。")
  // 確認中の文は、支援技術にだけ伝える（上の説明）。ほかの理由がある間は、そちらを示す
  const checkingText =
    !parts.length && checking.length > 0
      ? locale === "en"
        ? `Checking ${englishList(checking.map((b) => englishLabel(b.label)))}`
        : `${checking.map((b) => b.label).join("、")}を確認しています`
      : ""
  const unknownText = reason === "unknown" ? (locale === "en" ? `Check whether your changes were saved; then ${goal}` : `保存されたかを確かめると${goal}`) : ""
  const rootRef = React.useRef<HTMLDivElement>(null)
  const detailShown = detail && !!onFocusField && ordered.length > 0
  const first = detailShown && ordered.length > detailLimit
  const items: NoticeItem[] = detailShown ? (first ? ordered.slice(0, 1) : ordered).map((b) => ({ name: String(b.name), label: b.label, kind: b.kind })) : []
  const held = usePressedFooterHold(rootRef, holdWhilePressed, { summary, unknownText, items, first })
  // holdWhilePressed の場合は、見える文（aria-hidden）と支援技術に伝える文（sr-only、いつも今の文）を分ける。保つ間と保たない間で
  // DOM の形を変えないため、押していない間も同じ形にする。detail の項目のボタンも同じく、見える項目名と種類は押した時点のもの
  // （aria-hidden）、ボタンの名前（sr-only）は今の項目名と種類にする
  const shown = held ?? { summary, unknownText, items, first }
  const spoken = holdWhilePressed ? [summary, unknownText].filter(Boolean).join(locale === "en" ? ". " : "。") : ""
  const kindText = (kind: NoticeItem["kind"]) => (locale === "en" ? `(${englishKindLabel[kind]})` : `（${kindLabel[kind]}）`)
  const firstText = (label: string) => (locale === "en" ? `Go to first field (${label})` : `最初の項目（${label}）へ移動`)
  // 項目のボタンの名前は、項目名と種類の間に空白を置く（保持しない場合の名前と同じ。ボタンは inline-flex で、項目名と種類の span は
  // flex の子のため、名前の計算で空白が入る）。
  // 項目のボタンは、押されたときの今の状態で動く。保持で押した時点の項目を示している間に押されても、今も理由の項目ならその項目へ
  // 移動し、理由でなくなった項目なら何もしない（「最初の項目へ移動」は、今の最初の項目へ移動する）。保持の間に項目のボタンが
  // 押されるのは、項目のボタン自身の押下（押した時点の Blur で文が変わる）、キーボードで押した場合、click が続かなかったタッチの後の
  // 次の押下（保持はその押下の終わりまで続く）
  const currentOf = (name: string) => ordered.find((b) => String(b.name) === name)
  const go = (name: string) => {
    const b = currentOf(name)
    if (b) onFocusField?.(b.name)
  }
  const goFirst = () => {
    if (ordered[0]) onFocusField?.(ordered[0].name)
  }
  return (
    <div
      ref={rootRef}
      data-slot="save-blocker-notice"
      data-held={held ? "" : undefined}
      className={cn(
        "flex min-w-0 flex-col gap-2 text-ui",
        overlayFooterRow,
        !shown.summary && !shown.unknownText && shown.items.length === 0 && overlayFooterNoRow,
        className
      )}
      {...props}
    >
      {shown.summary && <p aria-hidden={holdWhilePressed || undefined} className="text-muted-foreground [word-break:auto-phrase]">{shown.summary}</p>}
      {spoken && <p className="sr-only">{spoken}</p>}
      {checkingText && <p className="sr-only">{checkingText}</p>}
      {shown.unknownText && <p aria-hidden={holdWhilePressed || undefined} className="text-muted-foreground [word-break:auto-phrase]">{shown.unknownText}</p>}
      {reason === "submitting" && <p className="sr-only">{locale === "en" ? "Saving" : "保存しています"}</p>}
      {reason === "composing" && <p className="sr-only">{locale === "en" ? "Composing text. The entered value will be checked when composition ends." : "文字を変換しています。確定すると、入力した値を確かめます"}</p>}
      {!summary && !reason && unchanged && !hidden && <p className="sr-only">{locale === "en" ? `No changes. Make a change and ${goal}` : `変更がありません。変更すると${goal}`}</p>}
      {shown.first && shown.items[0] && (
        <button
          type="button"
          // Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす
          tabIndex={0}
          data-blocker={shown.items[0].name}
          onClick={goFirst}
          aria-disabled={holdWhilePressed && !ordered[0] ? true : undefined}
          className="inline-flex min-h-10 w-fit items-center rounded-xs text-left text-foreground underline underline-offset-4 outline-none focus-visible:focus-ring"
        >
          {holdWhilePressed && ordered[0] ? (
            <>
              <span aria-hidden="true">{firstText(shown.items[0].label)}</span>
              <span className="sr-only">{firstText(ordered[0].label)}</span>
            </>
          ) : (
            firstText(shown.items[0].label)
          )}
        </button>
      )}
      {!shown.first && shown.items.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {shown.items.map((b) => {
            const current = currentOf(b.name)
            const visible = (
              <>
                <span className="underline underline-offset-4">{b.label}</span>
                <span className="ml-1 text-muted-foreground">{kindText(b.kind)}</span>
              </>
            )
            return (
              <li key={b.name}>
                <button
                  type="button"
                  // Safari の既定の設定の Tab は、tabindex のないボタンを飛ばす
                  tabIndex={0}
                  data-blocker={b.name}
                  onClick={() => go(b.name)}
                  aria-disabled={holdWhilePressed && !current ? true : undefined}
                  className="inline-flex min-h-10 items-center rounded-xs text-left text-foreground outline-none focus-visible:focus-ring"
                >
                  {holdWhilePressed && current ? (
                    <>
                      <span aria-hidden="true">{visible}</span>
                      <span className="sr-only">{`${current.label} ${kindText(current.kind)}`}</span>
                    </>
                  ) : (
                    visible
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export { FormActions, FormRow, SaveBlockerNotice, focusFormControl }
