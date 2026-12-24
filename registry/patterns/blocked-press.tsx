"use client"

import * as React from "react"

import { Popover, PopoverContent } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import { isTemporaryRestriction, type RestrictionKind } from "@/patterns/access-decision"

// Flow Design Blocked Press（Patterns / System & Account / Permission States の「一時的な理由」）
// 接続、機能の停止、処理中など、利用者が何もしなくても現れて消える理由で止めた操作の、理由の示し方。
// 定義は docs/web/patterns/permission-states.md を参照。
//
// - 見える行にすると、状態が変わるたびに下の操作が動き、押してから離すまでの間に動くと押下が失われる。
//   配置に加わらない文（BlockedReason に、一時的な種類を渡したもの）として置き、操作の説明（aria-describedby）にする。
// - 止めた理由は、必ず BlockedReason（メニューでは MenuBlockedReason）に置く。ほかの要素に置いた理由は、Popover に示されず、
//   止まっている間に押し始めた押下も防がない。
// - 目で見る利用者には、止めた操作を押したときに、操作の近くの Popover で示す（useBlockedPress）。
// - 状態そのもの（オフラインなど）は、押さなくても見える場所に、製品が必ず示す（ヘッダーの System Banner か、領域の中）。
//   この部品は示さない。状態ごとの場所は、permission-states.md の表を参照。

/**
 * 一時的な理由の文。配置に加わらず（下の操作を動かさない）、支援技術は、止めた操作の説明（aria-describedby）として読む。
 * 目で見る利用者には、useBlockedPress が、止めた操作を押したときに示す。画面は BlockedReason を使う（種類から、示し方を選ぶ）
 */
function TemporaryReason({ className, ...props }: React.ComponentProps<"p">) {
  return <p data-slot="temporary-reason" data-blocked-reason="" data-temporary-reason="" className={cn("sr-only", className)} {...props} />
}

/**
 * 操作を止めた理由の文。理由の種類（kind。decideAccess の reason.kind）から、示し方を決める（isTemporaryRestriction）。
 * 一時的な理由は TemporaryReason、それ以外（権限、契約プラン、前提の設定、種類のない理由）は見える文にする。className は、見える文だけに付ける
 */
function BlockedReason({ kind, className, ...props }: React.ComponentProps<"p"> & { kind: RestrictionKind | null | undefined }) {
  if (isTemporaryRestriction(kind)) return <TemporaryReason {...props} />
  return <p data-slot="blocked-reason" data-blocked-reason="" className={cn("text-ui text-muted-foreground [word-break:auto-phrase]", className)} {...props} />
}

/**
 * メニューの項目を止めた理由。メニューの内容（DropdownMenuContent）の先頭に 1 つだけ置き、止めた項目の aria-describedby で id を参照する
 * （項目が、同じ文のほかの要素をすでに参照している場合は、id を省略する）。
 * 項目は押しても反応を示さず、Popover はメニューに重なるため、メニューの中に 1 行で示す。
 * 行を置くかと、行の高さは、メニューを開いたときに決める（開いている間に項目を動かさない）。開いた後に現れた理由は、配置に加わらない文にする。
 * 開いている間に理由が変わったときは、開いたときの文の高さに収まる文を示す：新しい理由、収まらない場合は「いまは操作できません」、それも
 * 収まらない場合は何も示さない。前の理由は残さない（終わった状態を示すことになる）。項目の説明は、常に新しい理由の全文にする。
 * 文字の大きさかメニューの幅が変わったときは、収まる文を選び直す。
 * 開いている間に解けた理由は、場所だけを残す。
 * 止まっている間に押し始めた項目を、離すまで実行しない処理（useBlockedPress と同じ規則）も、この部品が、自分を含むメニューに加える。
 * そのため、理由がないときも描画したままにする（条件で外さず、children に null を渡す）。
 * 押せる項目が残る場合は、止めた操作の名前を prefix に渡す（「アーカイブ：」）。名前がないと、すべての項目が止まっているように読める。
 * 項目の説明には、名前を含めない。locale は、部品が持つ短い文の言語
 */
function MenuBlockedReason({ id, prefix = "", locale = "ja", children, className }: { id?: string; prefix?: string; locale?: "ja" | "en"; children: string | null | undefined; className?: string }) {
  const [opening] = React.useState({ prefix, children })
  const placed = Boolean(opening.children)
  const changed = placed && (children !== opening.children || prefix !== opening.prefix)
  // 文字の大きさかメニューの幅が変わった回数
  const [resized, setResized] = React.useState(0)
  // 示す文の候補：0 は理由、1 は短い文、2 は示さない。文か大きさが変わるたびに 0 から選び直す
  const key = `${resized}\n${prefix}\n${children ?? ""}`
  const [fallback, setFallback] = React.useState({ key, level: 0 })
  const level = changed && fallback.key === key ? fallback.level : 0
  const openingRef = React.useRef<HTMLSpanElement>(null)
  const shownRef = React.useRef<HTMLSpanElement>(null)
  const watch = React.useRef<{ size: string; again: () => void } | null>(null)
  // 描画の前に、開いたときの文の高さと比べる
  React.useLayoutEffect(() => {
    const opening = openingRef.current
    if (!opening) return
    // 知らされていない大きさで比べた場合は、次の描画で必ず選び直す。その前に元の大きさに戻ると、ブラウザは変化を知らせない
    if (watch.current && watch.current.size !== sizeOf(opening)) watch.current.again()
    if (shownRef.current && shownRef.current.offsetHeight > opening.offsetHeight) setFallback({ key, level: level + 1 })
  }, [key, level])
  // 監視するのは、理由が開いたときと違う間だけ。監視していない間に大きさが変わった場合も、前の大きさで選んだ文を使わない
  React.useLayoutEffect(() => {
    const element = openingRef.current
    if (!element) return
    let stale = false
    const observer = new ResizeObserver(() => {
      const size = sizeOf(element)
      if (size === state.size && !stale) return
      state.size = size
      stale = false
      setResized((count) => count + 1)
    })
    const state = {
      size: sizeOf(element),
      again: () => {
        stale = true
        observer.unobserve(element)
        observer.observe(element)
      },
    }
    observer.observe(element)
    watch.current = state
    setResized((count) => count + 1)
    return () => {
      observer.disconnect()
      watch.current = null
    }
  }, [changed])
  const reason = (
    <span id={id} data-blocked-reason="" className={level > 0 ? "sr-only" : undefined}>
      {children}
    </span>
  )
  const ref = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const menu = ref.current?.closest<HTMLElement>("[role=menu]")
    if (!menu) return
    // メニューの中での押し始め。離したことが届かなかった前の押下（キーを押したままウィンドウを替えた場合など）の記録を消す。
    // 止まった項目は記録しない：ポインターを受け取らない（pointer-events: none）ため、そこから始めた押下の click は、項目に届かない
    const onPointerDown = () => beginPress(null, menu.ownerDocument, "pointer")
    // メニューのトリガーを押したまま項目へ動かし、離して実行する操作（Base UI の Menu）。動かしたときに止まっていた項目を記録する。
    // 止まった項目はポインターを受け取らないため、位置から探す。動かしたときに押せた項目は、そのまま実行する
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !(event.buttons & 1)) return
      const over = [...menu.querySelectorAll('[role^=menuitem][aria-disabled="true"]')].find((e) => {
        const box = e.getBoundingClientRect()
        return event.clientX >= box.left && event.clientX < box.right && event.clientY >= box.top && event.clientY < box.bottom
      })
      const item = over && blockedControlOf(over)
      if (!item) return
      if (stoppedPress?.kind === "pointer") stoppedPress.controls.add(item)
      else beginPress(item, menu.ownerDocument, "pointer")
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.repeat && isPressKey(event) && event.target) beginPress(blockedControlOf(event.target), menu.ownerDocument, "key")
    }
    menu.addEventListener("pointerdown", onPointerDown, true)
    menu.addEventListener("pointermove", onPointerMove, true)
    menu.addEventListener("keydown", onKeyDown, true)
    menu.addEventListener("click", cancelStoppedClick, true)
    return () => {
      menu.removeEventListener("pointerdown", onPointerDown, true)
      menu.removeEventListener("pointermove", onPointerMove, true)
      menu.removeEventListener("keydown", onKeyDown, true)
      menu.removeEventListener("click", cancelStoppedClick, true)
    }
  }, [])
  if (!placed) {
    return (
      <div ref={ref} role="none" data-slot="menu-blocked-reason" hidden={!children} className="sr-only">
        {prefix}
        {reason}
      </div>
    )
  }
  return (
    // 幅は項目で決め、理由の文で広げない
    <div
      ref={ref}
      role="none"
      data-slot="menu-blocked-reason"
      className={cn("relative grid w-0 min-w-full grid-cols-[minmax(0,1fr)] items-start overflow-clip px-3 pt-2 pb-1 text-caption text-muted-foreground [word-break:auto-phrase]", !children && "invisible", className)}
    >
      {/* 開いたときの文を、見えないまま残し、行の高さを保つ（画面の幅や文字の大きさが変わっても、高さは文に合う）。
          示す文は、行の高さを変えない（absolute）。文字の大きさが変わった直後の、選び直す前の文で、メニューの高さが変わり、位置の計算が遅れるため */}
      {changed && (
        <span ref={openingRef} aria-hidden="true" className="invisible [grid-area:1/1/2/2]">
          {opening.prefix}
          {opening.children}
        </span>
      )}
      {children && level < 2 && (
        <span ref={shownRef} className={cn("[grid-area:1/1/2/2]", changed && "absolute inset-x-0 top-0")}>
          {prefix}
          {level === 0 ? reason : locale === "en" ? "Unavailable now" : "いまは操作できません"}
        </span>
      )}
      {children && level > 0 && reason}
    </div>
  )
}

/** 要素の大きさ。小数を含み、表示の動き（transform）の影響を受けない */
function sizeOf(element: Element) {
  const { width, height } = getComputedStyle(element)
  return `${width} ${height}`
}

// 1 つの押下を、内側（Dialog、RestrictedAction）と外側（ページ）の両方で扱わない
const handledPresses = new WeakSet<Event>()

// 押し始めたときに、理由を示して止めていた操作（BlockedReason か MenuBlockedReason を説明に持つもの）。離す前に操作が押せるように
// なっても、その押下では実行しない（止まっていると示した操作を実行しない）。入力の確認の途中のように、止めた理由の説明がない操作は対象にしない
// （確認の途中に押し始めた保存は、離すまでに確認が終われば実行する）。
// 押下は同時に 1 つだけのため、内側と外側の Hook で共有する
let stoppedPress: { controls: Set<Element>; kind: "pointer" | "key" } | null = null
// タッチの click は、指を離した後に遅れて届くことがある（ダブルタップの判定）
const TOUCH_CLICK_DELAY = 700

/** 押し始め。前の押下の記録は、ここで必ず置き換える（回復した後の次の押下は、すぐに実行できる） */
function beginPress(control: Element | null, doc: Document, kind: "pointer" | "key") {
  const record = control ? { controls: new Set([control]), kind } : null
  stoppedPress = record
  if (!record) return
  const end = (event: Event) => {
    doc.removeEventListener("pointerup", end, true)
    doc.removeEventListener("pointercancel", end, true)
    doc.removeEventListener("keyup", end, true)
    // click は、離した後に届く。操作の外で離した場合など、click が届かないときも、記録を残さない
    // 同じ操作をすぐにもう一度押した場合に、前の押下の片付けで、次の押下の記録を消さない
    const clear = () => {
      if (stoppedPress === record) stoppedPress = null
    }
    if (event.type === "pointercancel") clear()
    else setTimeout(clear, event.type === "pointerup" ? TOUCH_CLICK_DELAY : 0)
  }
  if (kind === "key") doc.addEventListener("keyup", end, true)
  else {
    doc.addEventListener("pointerup", end, true)
    doc.addEventListener("pointercancel", end, true)
  }
}

const stoppedControlOf = (target: EventTarget) => (target instanceof Element ? target.closest<HTMLElement>('[aria-disabled="true"]') : null)
/** 操作の説明（aria-describedby）が参照する要素のうち、attribute を持つものの文 */
function describedReasonOf(control: Element, attribute: "data-blocked-reason" | "data-temporary-reason"): string {
  const ids = control.getAttribute("aria-describedby")?.split(/\s+/).filter(Boolean) ?? []
  return ids
    .map((id) => control.ownerDocument.getElementById(id))
    .filter((el): el is HTMLElement => el !== null && el.hasAttribute(attribute))
    .map((el) => el.textContent?.trim() ?? "")
    .filter(Boolean)
    .join(" ")
}
/** 理由を示して止めている操作（押し始めに記録するもの） */
const blockedControlOf = (target: EventTarget) => {
  const control = stoppedControlOf(target)
  return control && describedReasonOf(control, "data-blocked-reason") ? control : null
}
/** 止まっている間に押し始めた操作の click を、実行の前に止める。まだ止まっている場合は実行されないため、そのまま通す（理由を示す） */
function cancelStoppedClick(event: Pick<Event, "target" | "preventDefault" | "stopPropagation">) {
  const { target } = event
  const control = target instanceof Node ? [...(stoppedPress?.controls ?? [])].find((c) => c.contains(target)) : undefined
  if (!control || control.getAttribute("aria-disabled") === "true") return
  event.preventDefault()
  event.stopPropagation()
}
const isPressKey = (event: { key: string }) => event.key === "Enter" || event.key === " "

/** 止めた操作の、一時的な理由の文 */
const temporaryReasonOf = (control: Element) => describedReasonOf(control, "data-temporary-reason")

type BlockedPressProps = {
  onPointerDownCapture: (event: React.PointerEvent) => void
  onKeyDownCapture: (event: React.KeyboardEvent) => void
  onClickCapture: (event: React.MouseEvent) => void
  onClick: (event: React.MouseEvent) => void
  onKeyDown: (event: React.KeyboardEvent) => void
}

/**
 * 一時的な理由で止めた操作を押したときに、実行せずに、操作の近くの Popover で理由を示す（マウス、タッチ、Enter、Space）。
 * - pressProps：止めた操作を含む要素に、すべて渡す。操作は disabled と focusableWhenDisabled にし、aria-describedby で BlockedReason を参照する。
 * - pressReason：同じ部品の中に描画する。Dialog と Sheet の中の操作は、その中でこの Hook を使う（Popover を、その前面に出すため）。
 * - 押せる操作を押してから離すまでの間に操作が止まった場合も、同じ要素への click として届き、理由を示す。
 * - 理由（BlockedReason）を示して止めている操作を押し始めた場合は、離すまでの間に操作が押せるようになっても、実行しない（マウス、タッチ、Enter、Space で同じ）。次の押下は、すぐに実行できる。
 * - フォーカスは、押した操作に置く。Escape、外側の押下、利用者による別の操作へのフォーカスの移動、操作が押せるようになるか
 *   なくなったときに閉じる。Dialog の中では、Escape は理由だけを閉じる。理由が変わったら、文を替える。
 *   開いている間に同じ操作をもう一度押しても、閉じず、読み上げも繰り返さない。
 * - メニューの項目は対象にしない（Popover がメニューの上に重なるため。MenuBlockedReason を置くと、理由を示し、押し始めの規則も適用する。pressProps は要らない）
 */
function useBlockedPress(): { pressProps: BlockedPressProps; pressReason: React.ReactNode } {
  const [shown, setShown] = React.useState<{ control: HTMLElement; text: string } | null>(null)
  const [open, setOpen] = React.useState(false)
  const press = (event: React.SyntheticEvent) => {
    if (handledPresses.has(event.nativeEvent)) return
    const control = stoppedControlOf(event.target)
    if (!control || control.getAttribute("role")?.startsWith("menuitem")) return
    const text = temporaryReasonOf(control)
    if (!text) return
    handledPresses.add(event.nativeEvent)
    // Safari は、押したボタンにフォーカスを移さない。入力中の欄からは移さない（画面のキーボードを閉じない）
    const active = control.ownerDocument.activeElement
    if (!active?.matches("input, textarea, [contenteditable]")) control.focus({ preventScroll: true })
    setShown({ control, text })
    setOpen(true)
  }
  React.useLayoutEffect(() => {
    if (!open || !shown) return
    const text = shown.control.isConnected && shown.control.getAttribute("aria-disabled") === "true" ? temporaryReasonOf(shown.control) : ""
    if (!text) setOpen(false)
    else if (text !== shown.text) setShown({ control: shown.control, text })
  })
  // フォーカスは操作に残るため、Dialog と Sheet の中では、Escape を先に受け取るのは Dialog になる（Base UI の Dialog は、
  // 中で開いた、フォーカスのない Popover を考慮しない）。文書の capture で先に受け取り、理由だけを閉じる
  const control = open ? shown?.control : undefined
  React.useEffect(() => {
    if (!control) return
    const doc = control.ownerDocument
    // 理由を開いた後の、利用者の入力。入力の後のフォーカスの移動（Tab など）では閉じる
    let userInput = false
    let restored = false
    const onKeyDown = (event: KeyboardEvent) => {
      userInput = true
      if (event.key !== "Escape" || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    const onPointerDown = () => {
      userInput = true
    }
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof Element) || control.contains(target) || target.closest("[data-slot=blocked-press-reason]")) return
      // 押したときに開いていた別の Popover は、閉じた後に、フォーカスを自分のトリガーへ戻す。利用者の移動ではないため、押した操作へ戻す。
      // 新しく開いた Dialog などへの移動は、そのままにする
      const layer = target.closest("[role=dialog], [role=alertdialog]")
      if (!userInput && !restored && !(layer && !layer.contains(control))) {
        restored = true
        control.focus({ preventScroll: true })
        return
      }
      setOpen(false)
    }
    doc.addEventListener("keydown", onKeyDown, true)
    doc.addEventListener("pointerdown", onPointerDown, true)
    doc.addEventListener("focusin", onFocusIn)
    return () => {
      doc.removeEventListener("keydown", onKeyDown, true)
      doc.removeEventListener("pointerdown", onPointerDown, true)
      doc.removeEventListener("focusin", onFocusIn)
    }
  }, [control])
  return {
    pressProps: {
      onPointerDownCapture: (event) => beginPress(blockedControlOf(event.target), event.currentTarget.ownerDocument, "pointer"),
      onKeyDownCapture: (event) => {
        // Enter を押し続けると、keydown のたびに click が届く。最初の keydown の時点の状態で決める
        if (!event.repeat && isPressKey(event)) beginPress(blockedControlOf(event.target), event.currentTarget.ownerDocument, "key")
      },
      onClickCapture: cancelStoppedClick,
      onClick: press,
      onKeyDown: (event) => {
        // 止めたボタンは、Enter と Space で click を出さない
        if (!event.repeat && isPressKey(event)) press(event)
      },
    },
    pressReason: (
      <>
        <Popover
          open={open}
          onOpenChange={(next, details) => {
            // 開いている間に同じ操作を押した場合は、開いたままにする。フォーカスの移動は、上の focusin で判定する
            if (details.reason === "focus-out" || (details.reason === "outside-press" && details.event.target instanceof Node && shown?.control.contains(details.event.target))) return
            setOpen(next)
          }}
        >
          {/* 押せる要素のない短い説明のため、Dialog ではなく Tooltip の role にする（名前は中の文）。
              下に示す：操作の対象の名前は、操作の上か左にある。下に場所がない場合は、Popover が上に替える */}
          <PopoverContent role="tooltip" anchor={shown?.control} side="bottom" initialFocus={false} finalFocus={false} className="max-w-[min(var(--available-width),20rem)] p-3" data-slot="blocked-press-reason">
            <p className="[word-break:auto-phrase]">{shown?.text}</p>
          </PopoverContent>
        </Popover>
        {/* 押したことへの応答を、フォーカスを動かさずに読み上げる */}
        <span role="status" className="sr-only">
          {open ? shown?.text : ""}
        </span>
      </>
    ),
  }
}

export { BlockedReason, MenuBlockedReason, useBlockedPress }
export type { BlockedPressProps }
