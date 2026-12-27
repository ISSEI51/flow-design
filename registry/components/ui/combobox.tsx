"use client"

import * as React from "react"
import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox"
import { Check, ChevronDown, CircleAlert, LoaderCircle, Plus, Search } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useOverscrollContain } from "@/hooks/use-overscroll-contain"
import { ClosedLayer } from "@/lib/closed-layer"
import { searchItemFilter } from "@/lib/search"
import { useSurface, type Surface, type SurfaceProps } from "@/lib/surface"
import { cn } from "@/lib/utils"

// Flow Design Combobox
// 検索付きの単一選択。shadcn/ui（Base UI 版）の Combobox と同じ部品名を使う。
// shadcn/ui は入力欄そのものを検索欄にするが、Flow Design は Base UI の「Input inside popup」の構成を標準にする。
// - 閉じた状態は Select と同じ外観で、確定済みの値を表示する（ComboboxTrigger + ComboboxValue）
// - 開くとメニューの中の検索欄（ComboboxInput）にフォーカスが移る
// - 検索文字列（inputValue）と確定済みの値（value）を別々に持つ。文字を入力しただけでは値は変わらない
// - Escape、外側のクリックで閉じると、検索文字列を破棄する。確定済みの値は残る
// アクセシビリティの構造は Base UI が担う。トリガーが role="combobox" のフォームの部品になり、
// 検索欄は aria-controls と aria-activedescendant で選択肢の一覧（role="listbox"）を操作する。
// 定義は docs/web/components/combobox.md を参照。

// 欄のトリガーの要素。ComboboxContent が、メニューの位置と幅の基準（anchor）に使う。null の場合は Base UI の既定の基準を使う。
// Combobox は、ComboboxTrigger が描画されている間だけ設定する。Multi Select は、自身のトリガーの ref をこの context で渡す。
const ComboboxTriggerRefContext = React.createContext<React.RefObject<HTMLElement | null> | null>(null)
// ComboboxTrigger が、自身の要素を Combobox に登録する関数（外したときは null を渡す）。
const ComboboxTriggerRegisterContext = React.createContext<((node: HTMLElement | null) => void) | null>(null)
// Combobox の surface を、欄（ComboboxTrigger）とメニュー（ComboboxContent）に伝える
const ComboboxSurfaceContext = React.createContext<Surface | undefined>(undefined)

/**
 * Base UI の Combobox.Root。filter を指定しないときは、項目の label と keywords の部分一致で絞り込む
 * （大文字と小文字、全角と半角、カタカナとひらがなを区別しない）。
 * サーバー側で検索するときは filter={null} にする。
 * surface は、欄とメニューの両方に効く。
 */
function Combobox<Value, Multiple extends boolean | undefined = false>({
  surface,
  ...props
}: ComboboxPrimitive.Root.Props<Value, Multiple> & SurfaceProps) {
  const triggerRef = React.useRef<HTMLElement | null>(null)
  // ComboboxTrigger が描画されているか。描画されていない場合（ComboboxTrigger を使わず、検索欄をメニューの外に置く構成など）は、
  // ComboboxContent にトリガーを渡さない。メニューは Base UI の既定の基準
  // （検索欄がメニューの外にある場合は InputGroup、なければ Input）に揃う。
  const [hasTrigger, setHasTrigger] = React.useState(false)
  const registerTrigger = React.useCallback((node: HTMLElement | null) => {
    triggerRef.current = node
    setHasTrigger(node !== null)
  }, [])
  const keepOpenOnRelease = useReleaseOverPressedTrigger()
  const { onOpenChange } = props
  const handleOpenChange = React.useCallback<NonNullable<typeof onOpenChange>>(
    (open, details) => {
      keepOpenOnRelease(open, details)
      if (details.isCanceled) return
      onOpenChange?.(open, details)
    },
    [keepOpenOnRelease, onOpenChange]
  )
  // 読み取り専用のときは開かない。値は欄で確認できる。
  return (
    <ComboboxTriggerRegisterContext.Provider value={registerTrigger}>
      <ComboboxTriggerRefContext.Provider value={hasTrigger ? triggerRef : null}>
        <ComboboxSurfaceContext.Provider value={surface}>
          <ComboboxPrimitive.Root
            filter={searchItemFilter}
            {...props}
            onOpenChange={handleOpenChange}
            open={props.readOnly ? false : props.open}
          />
        </ComboboxSurfaceContext.Provider>
      </ComboboxTriggerRefContext.Provider>
    </ComboboxTriggerRegisterContext.Provider>
  )
}

// Base UI の Combobox.Trigger は、押した時点（mousedown）でメニューを開く。検索欄がメニューの中にある場合は、離した時点
// （mouseup）に次の 2 つをどちらも満たすと、開くのを取り消して閉じる（reason "cancel-open"。押したまま外へ動かして離す操作のため）。
// - 離した位置の要素が、トリガー、メニューの Positioner、一覧のどれの中でもない
// - ポインターが、離した時点のトリガーの矩形（周りに 5px）の外にある
// メニューが開くと、Base UI はメニューの中の検索欄にフォーカスを移す（preventScroll を指定しない）。検索欄が表示領域の外に
// あると文書がスクロールし、トリガーがポインターの下から移る。このスクロールが離す前に起き、スクロールの後のポインターの下が
// トリガーでもメニューでもなければ、ポインターを動かしていなくても、開いたメニューが離した時点で閉じる。スクロールの後の
// ポインターの下にメニュー（検索欄など）が来た場合は閉じない。
// - 例：html や body の CSS の zoom で、メニューが欄から離れた表示領域の外に置かれる場合（docs/web/components/select.md の
//   5 章の制限）。body の transform: scale でも、desktop の Chromium で同じスクロールが起きた（PR #124 の独立レビューの計測）
// - 計測：main の CI run 50345534904（2026-12-18）の Multi Select [webkit-mobile]（html の zoom 1.25）で、Playwright の
//   クリックの押下と離す操作の間にスクロールが入り、メニューが閉じた（CI の 44 回中 1 回）。手元の Linux の WebKit（CI と
//   同じ版、webkit-mobile）で、押したまま 150ms 待ってから離すと 9 回中 9 回閉じた（Multi Select の html と body の
//   zoom 1.25、Combobox の html の zoom 1.25、各 3 回）
// そこで、離した位置が「押した時点の」トリガーの矩形（周りに 5px。Base UI と同じ）の中なら、取り消しを止める。押してから離す
// までの間にトリガーが動いた理由（スクロール、上の内容の高さの変化など）は問わない。押した時点の矩形の外で離した場合は、
// 従来どおり Base UI の上の判定で閉じるかどうかが決まる。
// 押した時点の矩形は、トリガーの押下（mousedown。タッチの互換の mousedown を含む）で開いたときに、Base UI が渡す押下を受けた
// 要素（details.trigger。押下を処理する Combobox.Trigger の要素で、ComboboxTrigger と Multi Select のトリガーの要素）から
// 記録する。Base UI は押下の次のフレームで開くため、検索欄へのフォーカス（開いた後）によるスクロールの前の矩形になる。
// キーボードで開いた場合は記録しない。
const RELEASE_BOUNDARY_OFFSET = 5
function useReleaseOverPressedTrigger() {
  const pressedRect = React.useRef<DOMRect | null>(null)
  return React.useCallback((open: boolean, details: ComboboxPrimitive.Root.OpenChangeEventDetails) => {
    const event: Partial<MouseEvent> | undefined = details.event
    if (open) {
      pressedRect.current =
        details.reason === "trigger-press" && event?.type === "mousedown" ? (details.trigger?.getBoundingClientRect() ?? null) : null
      return
    }
    const rect = pressedRect.current
    if (details.reason !== "cancel-open" || !rect) return
    // instanceof MouseEvent は使わない。別の window（iframe など）の文書で起きたイベントは、その window の MouseEvent の
    // インスタンスになり、false になるため。座標の値があるかで判定する（Base UI の判定と同じく clientX と clientY を読む）。
    const x = event?.clientX
    const y = event?.clientY
    if (typeof x !== "number" || typeof y !== "number") return
    const d = RELEASE_BOUNDARY_OFFSET
    if (x >= rect.left - d && x <= rect.right + d && y >= rect.top - d && y <= rect.bottom + d) details.cancel()
  }, [])
}

// キー操作のハイライト（docs/web/components/overlays.md の「キー操作のハイライト」）。
// 検索欄にフォーカスを残したまま aria-activedescendant で選択肢を移るため、:focus-visible は選択肢に一致しない。
// そこで data-highlighted に項目の内側の focus-ring を付け、ポインターを動かしている間は Popup の data-pointer で消す。
const keyHighlight = cn(
  "data-highlighted:focus-ring [--focus-ring-offset:calc(var(--focus-ring-width)*-1)]",
  "[[data-pointer]_&]:data-highlighted:outline-none"
)

// ポインターを動かしている間は data-pointer を付け、キーを押したら外す（Select、Dropdown Menu と同じ）。
// 矢印キーは検索欄で Base UI が処理し、Popup まで伝わらない場合があるため、キャプチャの段階で受け取る。
const pointerHandlers = <T extends HTMLElement>(onPointerMove?: React.PointerEventHandler<T>) => ({
  onPointerMove: (event: React.PointerEvent<T>) => {
    event.currentTarget.setAttribute("data-pointer", "")
    onPointerMove?.(event)
  },
  onKeyDownCapture: (event: React.KeyboardEvent<T>) => {
    event.currentTarget.removeAttribute("data-pointer")
  },
})

// Select の SelectTrigger と同じ外観。閉じた状態では、Select と見分けが付かないようにする。
const triggerClassName = cn(
  "group/combobox flex w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-4 py-2 text-left text-body text-foreground select-none",
  "min-h-control",
  "transition-[color,background-color,border-color] duration-(--duration-fast) ease-standard",
  "outline-none focus-visible:focus-ring",
  "data-placeholder:text-muted-foreground",
  "data-disabled:cursor-not-allowed data-disabled:opacity-50",
  "data-readonly:bg-muted",
  "aria-invalid:border-destructive data-invalid:border-destructive",
  "[&_svg]:pointer-events-none [&_svg]:shrink-0"
)

function ComboboxTrigger({ className, children, ref, surface, ...props }: ComboboxPrimitive.Trigger.Props & SurfaceProps) {
  const registerTrigger = React.useContext(ComboboxTriggerRegisterContext)
  const rootSurface = React.useContext(ComboboxSurfaceContext)
  // 渡された ref と Combobox への登録を、1 つの ref にまとめる。描画のたびに関数を作り直さない（作り直すと、React が描画の
  // たびに ref を外して付け直す）。後始末の関数を返すため、React は外すときに null で呼ばず、この関数を呼ぶ。渡された ref が
  // 後始末の関数を返した場合（React 19）はそれを呼び、返さなかった場合は null を渡す（React が ref を直接扱う場合と同じ）。
  const mergedRef = React.useCallback(
    (node: HTMLButtonElement | null) => {
      registerTrigger?.(node)
      let cleanup: (() => void) | undefined
      if (typeof ref === "function") {
        const result = ref(node)
        if (typeof result === "function") cleanup = result
      } else if (ref) {
        ref.current = node
      }
      return () => {
        registerTrigger?.(null)
        if (cleanup) cleanup()
        else if (typeof ref === "function") ref(null)
        else if (ref) ref.current = null
      }
    },
    [registerTrigger, ref]
  )
  return (
    <ComboboxPrimitive.Trigger
      ref={mergedRef}
      data-slot="combobox-trigger"
      data-surface={useSurface("control", surface ?? rootSurface)}
      className={cn(triggerClassName, className)}
      {...props}
    >
      {children}
      <ComboboxPrimitive.Icon
        data-slot="combobox-icon"
        className="flex text-muted-foreground transition-transform duration-(--duration-normal) ease-standard motion-safe:group-data-popup-open/combobox:rotate-180"
      >
        <ChevronDown className="size-5" />
      </ComboboxPrimitive.Icon>
    </ComboboxPrimitive.Trigger>
  )
}

// 切れ目のない長い語も、欄の中で折り返す（SelectValue と同じ指定。折り返さないと、開閉のアイコンに重なり、欄の外へ出る）
function ComboboxValue({ className, ...props }: ComboboxPrimitive.Value.Props & { className?: string }) {
  return (
    <span data-slot="combobox-value" className={cn("min-w-0 flex-1 text-left [overflow-wrap:break-word] [word-break:auto-phrase]", className)}>
      <ComboboxPrimitive.Value {...props} />
    </span>
  )
}

// ---- メニューの基準（anchor）。Select、Combobox、Multi Select で同じにする（select.tsx と combobox.tsx に同じ関数を置く）。
// Base UI の Positioner の anchor に渡す。位置と高さはトリガーの表示上の矩形（getBoundingClientRect）、幅は menuAnchorWidth から読む。
// 外側の要素の transform の動き（Dialog の開く動きなど）の途中で位置を計算した場合は、その動きが終わったとき（取り消されたとき
// （cancel）を含む）に基準を作り直し、位置を計算し直す。理由：Floating UI の autoUpdate は、transform によるトリガーの移動を
// IntersectionObserver で受け取る。IntersectionObserver は、前回の計測の位置を px の整数に切り捨てた範囲を監視するため、動きの
// 終わりの移動が小さい（各辺 1px 未満）と通知が来ず、メニューが動きの途中の位置のまま残る（計算し直さない実装では、
// Dialog が開き終わる直前に開いたメニューが、横に最大 1.14px ずれたまま残った）。Base UI は、anchor が関数でない場合、
// 値が変わると Floating UI に渡し直す。Floating UI は、監視を開始し直すときに位置を 1 回計算する。
// remeasure が false の間（Select の閉じる動きの途中など、位置を変えない間）に動きが終わった場合は、作り直さない。
// triggerRef が null の場合は undefined を返す（Base UI の既定の基準を使う）。
function useMenuAnchor(
  triggerRef: React.RefObject<HTMLElement | null> | null,
  positionerRef: React.RefObject<HTMLElement | null>,
  remeasure: boolean
) {
  // 基準を作り直した回数。useMemo の依存にだけ使う
  const [generation, setGeneration] = React.useState(0)
  // 動きが終わったときの処理が、その時点の remeasure を読む
  const remeasureRef = React.useRef(remeasure)
  React.useLayoutEffect(() => {
    remeasureRef.current = remeasure
  }, [remeasure])
  return React.useMemo(() => {
    if (!triggerRef) return undefined
    const onAnimationEnd = () => {
      if (remeasureRef.current) setGeneration((n) => n + 1)
    }
    const watched = new WeakSet<Animation>()
    let last: DOMRect | undefined
    return {
      // Floating UI が監視（ResizeObserver など）に使う要素。監視を開始するとき（メニューを開いた後）に読む
      get contextElement() {
        return triggerRef.current ?? undefined
      },
      getBoundingClientRect() {
        const trigger = triggerRef.current
        if (!trigger) return last ?? new DOMRect()
        const rect = trigger.getBoundingClientRect()
        const animations = transformAnimations(trigger)
        for (const animation of animations) {
          if (watched.has(animation)) continue
          watched.add(animation)
          animation.finished.then(onAnimationEnd, onAnimationEnd)
        }
        last = new DOMRect(rect.x, rect.y, menuAnchorWidth(trigger, rect, animations.length > 0, positionerRef.current), rect.height)
        return last
      },
    }
  }, [triggerRef, positionerRef, generation])
}

// メニューの表示上の幅を、トリガーの表示上の幅に合わせる。--anchor-width はメニューの CSS の px で決まるため、次のように求める。
// - 外側の要素の CSS の zoom と transform（scale など）は、トリガーの表示上の矩形（getBoundingClientRect）に含まれる
// - メニューにもかかる zoom（html や body の zoom）は、--anchor-width の表示にもかかるため、メニューの zoom で割る
// - 外側の要素の transform の動きの途中（animating）は、表示上の幅が一時的に違う。動きの後に位置は計算し直すが（useMenuAnchor）、
//   幅は最初から動きの後の幅にする（item 36）。レイアウトの幅に zoom を掛けた幅を使う。この間は、動いていない transform
//   （scale など）を含まない
function menuAnchorWidth(trigger: HTMLElement, rect: DOMRect, animating: boolean, floating: Element | null) {
  const floatingZoom = effectiveZoom(floating ?? trigger.ownerDocument.body)
  if (!animating) return rect.width / floatingZoom
  return (layoutWidth(trigger) * effectiveZoom(trigger)) / floatingZoom
}

// 要素とその祖先の CSS の zoom の積（Element.currentCSSZoom と同じ値。Safari は 26.4 より前に currentCSSZoom がないため、
// 計算した値を使う）
function effectiveZoom(element: Element) {
  let zoom = 1
  for (let current: Element | null = element; current; current = current.parentElement) {
    const value = parseFloat(getComputedStyle(current).zoom)
    if (Number.isFinite(value) && value > 0) zoom *= value
  }
  return zoom
}

// 要素自身か祖先の、transform（transform、scale、rotate、translate）の動き（CSS の transition と animation、Web Animations）。
// 止めた動き（paused）を含み、終わった動き（finished）は含まない。終わらない動き（繰り返しが無限の動き、スクロールに連動する
// 動きなど、文書の時間で進まない動き）は含まない：終わった後の幅と、計算し直す時点がないため、表示上の幅を使う
const TRANSFORM_PROPERTIES = ["transform", "scale", "rotate", "translate"]
function transformAnimations(element: Element) {
  const ownerDocument = element.ownerDocument
  return ownerDocument.getAnimations().filter((animation) => {
    if (animation.playState === "finished" || animation.timeline !== ownerDocument.timeline) return false
    const effect = animation.effect
    if (!effect || !("getKeyframes" in effect) || effect.getComputedTiming().endTime === Infinity) return false
    const keyframeEffect = effect as KeyframeEffect
    if (keyframeEffect.pseudoElement || !keyframeEffect.target?.contains(element)) return false
    const properties =
      "transitionProperty" in animation
        ? [(animation as CSSTransition).transitionProperty]
        : keyframeEffect.getKeyframes().flatMap((keyframe) => Object.keys(keyframe))
    return properties.some((property) => TRANSFORM_PROPERTIES.includes(property))
  })
}

// border-box の幅（CSS の px。transform と zoom を含まない）。offsetWidth は整数に丸められるため、計算した値の幅を使う。
// 計算した値が使えない場合（width が auto など）は offsetWidth を使う
function layoutWidth(element: HTMLElement) {
  const style = getComputedStyle(element)
  let width = parseFloat(style.width)
  if (style.boxSizing !== "border-box") {
    width += parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
  }
  return Number.isFinite(width) && Math.abs(width - element.offsetWidth) < 1 ? width : element.offsetWidth
}

// メニュー。角丸、影、開閉の動きは SelectContent と同じ。高さは画面の空きと 24rem（384px）の小さい方。
// 重なり順：z-50（浮かぶ要素の層）。後から開いたモーダル（Dialog、Alert Dialog など）の外側に残った場合は、
// Base UI がモーダルの外側の要素に付ける data-base-ui-inert の下に入るため、モーダルの層（z-40）に下げる（Select、Popover と同じ）。
// DOM の順で新しいモーダルの背面に入り、押せなくなる。Multi Select もこの部品を使う。
function ComboboxContent({
  className,
  children,
  side = "bottom",
  sideOffset = 4,
  align = "start",
  alignOffset = 0,
  onPointerMove,
  surface,
  ...props
}: ComboboxPrimitive.Popup.Props &
  SurfaceProps &
  Pick<ComboboxPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset">) {
  const rootSurface = React.useContext(ComboboxSurfaceContext)
  const dataSurface = useSurface("menu", surface ?? rootSurface)
  // メニューの基準（anchor）。useMenuAnchor（上を参照。SelectContent と同じ）。
  // 外側の Overlay（Dialog など）の拡大の動き（scale）の途中で開くと、トリガーの表示上の幅は一時的に狭い。Floating UI の
  // autoUpdate は、この動き（transform）による大きさの変化を ResizeObserver では受け取らない。IntersectionObserver は、前回の計測の
  // 位置を px の整数に切り捨てた範囲を、交差の割合のしきい値で監視するため、その範囲に収まる変化（各辺 1px 未満）では通知が来ず、
  // 計算し直さないことがある。表示上の幅をそのまま使うと、--anchor-width が動きの途中の幅のまま残る（430px のトリガーに 428px の
  // メニュー。2026-12-14 と 2026-12-17 の CI で観測。検索欄に入力して一覧の高さが変わるまで残った）。動きの間は menuAnchorWidth が
  // 動きの後の幅を返し、動きが終わると useMenuAnchor が位置を計算し直す。
  // Combobox（ComboboxTrigger が描画されている場合）と Multi Select は ComboboxTriggerRefContext でトリガーを渡す。渡されない場合
  // （ComboboxTrigger を使わない構成など）は anchor を指定せず、Base UI の既定の基準
  // （検索欄がメニューの外にある場合は InputGroup、なければ Input）を使う。
  const triggerRef = React.useContext(ComboboxTriggerRefContext)
  const positionerRef = React.useRef<HTMLDivElement | null>(null)
  const anchor = useMenuAnchor(triggerRef, positionerRef, true)
  // メニューの上で始まったホイールとタッチのスクロールは、メニューの中でその向きにスクロールできない場合は文書に続けない
  // （useOverscrollContain。Popover、Dropdown Menu、Select と共通）。Combobox は背景のスクロールを止めない（Base UI の modal の既定は
  // false）。一覧には overscroll-contain があるが、一覧の外（検索欄、件数の行）で始まった操作は、Chromium、macOS と Linux の
  // WebKit のどれでも文書をスクロールした（メニューは開いたまま）。内容が収まる一覧の上でも、macOS の WebKit では文書がスクロールした
  // （overscroll-behavior を、スクロールする範囲がない要素では扱わない）。docs/web/components/combobox.md の 5 章。
  const overscrollContain = useOverscrollContain<HTMLDivElement>()
  const positioner = React.useCallback(
    (element: HTMLDivElement | null) => {
      positionerRef.current = element
      const cleanup = overscrollContain(element)
      return () => {
        positionerRef.current = null
        cleanup?.()
      }
    },
    [overscrollContain]
  )
  return (
    <ComboboxPrimitive.Portal>
      <ClosedLayer />
      <ComboboxPrimitive.Positioner
        ref={positioner}
        anchor={anchor}
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        collisionPadding={8}
        className="isolate z-50 outline-none in-[[data-base-ui-inert]]:z-40"
      >
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          data-surface={dataSurface}
          className={cn(
            "group/combobox-content relative flex max-h-[min(var(--available-height),24rem)] w-(--anchor-width) max-w-(--available-width) min-w-[min(16rem,var(--available-width))] flex-col overflow-hidden",
            "rounded-xl border border-border bg-popover text-popover-foreground shadow-menu outline-none",
            "origin-(--transform-origin) transition-[opacity,scale] duration-(--duration-normal) ease-enter",
            "data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:ease-exit",
            "motion-safe:data-starting-style:scale-95 motion-safe:data-ending-style:scale-95",
            className
          )}
          {...pointerHandlers(onPointerMove)}
          {...props}
        >
          {children}
        </ComboboxPrimitive.Popup>
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  )
}

// メニューの中の検索欄。高さ 40px、文字 16px（iOS の Safari がフォーカス時に拡大しない大きさ）。
// アクセシブルな名前は aria-label で渡す（既定は「検索」）。
// Base UI は Field の中で、検索欄にも Field のラベル（aria-labelledby）を付ける。aria-labelledby は aria-label より
// 優先されるため、検索欄の名前を表す要素を置いて参照させ、トリガー（「取引先」）と検索欄（「取引先を検索」）を区別する。
function ComboboxInput({
  className,
  "aria-label": ariaLabel = "検索",
  ...props
}: ComboboxPrimitive.Input.Props) {
  const labelId = React.useId()
  return (
    <div data-slot="combobox-input-wrapper" className="relative shrink-0 p-2 pb-0">
      <span id={labelId} hidden>
        {ariaLabel}
      </span>
      <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-5 size-5 -translate-y-[calc(50%-4px)] text-muted-foreground" />
      <ComboboxPrimitive.Input
        data-slot="combobox-input"
        aria-labelledby={labelId}
        autoComplete="off"
        className={cn(
          "h-10 w-full min-w-0 rounded-md border border-input bg-background pr-3 pl-10 text-body text-foreground",
          "outline-none placeholder:text-muted-foreground focus-visible:focus-ring",
          className
        )}
        {...props}
      />
    </div>
  )
}

function ComboboxList({ className, ...props }: ComboboxPrimitive.List.Props) {
  return (
    <ComboboxPrimitive.List
      data-slot="combobox-list"
      className={cn("min-h-0 flex-1 scroll-py-2 overflow-y-auto overscroll-contain p-2 outline-none data-empty:hidden", className)}
      {...props}
    />
  )
}

// 選択中の太さは aria-selected で指定する（multi-select.tsx の MultiSelectItem の説明を参照）。
function ComboboxItem({ className, children, ...props }: ComboboxPrimitive.Item.Props) {
  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-item"
      className={cn(
        "relative flex min-h-10 w-full cursor-default items-center rounded-md py-2 pr-10 pl-3 text-body outline-none select-none",
        "data-highlighted:bg-accent data-highlighted:text-accent-foreground",
        keyHighlight,
        "aria-selected:font-medium",
        "data-disabled:pointer-events-none data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <span className="min-w-0 flex-1 whitespace-normal [overflow-wrap:anywhere] [word-break:auto-phrase]">{children}</span>
      <ComboboxPrimitive.ItemIndicator
        data-slot="combobox-item-indicator"
        className="pointer-events-none absolute right-3 flex items-center"
      >
        <Check className="size-5" />
      </ComboboxPrimitive.ItemIndicator>
    </ComboboxPrimitive.Item>
  )
}

// 新しい項目を追加する、明示的な操作。製品が新規作成を許可する場合だけ置く。
// value には既存の選択肢と重ならない値を渡し、選ばれたときの登録処理と権限の確認は製品が行う。
function ComboboxCreateItem({ className, children, ...props }: ComboboxPrimitive.Item.Props) {
  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-create-item"
      className={cn(
        "relative flex min-h-10 w-full cursor-default items-center gap-2 rounded-md py-2 pr-3 pl-3 text-body outline-none select-none",
        "data-highlighted:bg-accent data-highlighted:text-accent-foreground",
        keyHighlight,
        className
      )}
      {...props}
    >
      <Plus aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere] [word-break:auto-phrase]">{children}</span>
    </ComboboxPrimitive.Item>
  )
}

function ComboboxGroup({ className, ...props }: ComboboxPrimitive.Group.Props) {
  return <ComboboxPrimitive.Group data-slot="combobox-group" className={cn("py-1", className)} {...props} />
}

function ComboboxLabel({ className, ...props }: ComboboxPrimitive.GroupLabel.Props) {
  return (
    <ComboboxPrimitive.GroupLabel
      data-slot="combobox-label"
      className={cn("px-3 py-1 text-caption text-muted-foreground [overflow-wrap:anywhere]", className)}
      {...props}
    />
  )
}

function ComboboxCollection(props: ComboboxPrimitive.Collection.Props) {
  return <ComboboxPrimitive.Collection data-slot="combobox-collection" {...props} />
}

function ComboboxSeparator({ className, ...props }: ComboboxPrimitive.Separator.Props) {
  return (
    <ComboboxPrimitive.Separator
      data-slot="combobox-separator"
      className={cn("pointer-events-none -mx-2 my-2 h-px bg-border", className)}
      {...props}
    />
  )
}

// 絞り込んだ結果が 0 件のときだけ表示する。
function ComboboxEmpty({ className, ...props }: ComboboxPrimitive.Empty.Props) {
  return (
    <ComboboxPrimitive.Empty
      data-slot="combobox-empty"
      className={cn("px-5 text-ui text-muted-foreground [overflow-wrap:anywhere] empty:hidden not-empty:py-6", className)}
      {...props}
    />
  )
}

// ---- サーバー側の検索

type ComboboxSearchStatus = "idle" | "loading" | "success" | "error"

/**
 * サーバー側の検索の状態を管理する。Combobox と Multi Select の onInputValueChange に onQueryChange を渡す。
 * - 入力が止まってから debounce（既定 300ms）後に search を呼ぶ
 * - 新しい検索を始めると、前の検索の AbortSignal を中断し、古い結果で上書きしない
 * - 日本語 IME の変換中は、Base UI が onInputValueChange を呼ばない。確定した文字列で検索する
 * - 読み込み中（loading）、結果あり・なし（success）、取得失敗（error）を区別する
 * 検索の方法と API の通信は search に渡す。この hook は項目を生成しない。
 */
function useComboboxSearch<T>({
  search,
  debounce = 300,
  minLength = 1,
}: {
  search: (query: string, signal: AbortSignal) => Promise<T[]>
  debounce?: number
  /** この文字数より短いときは検索しない（status は idle） */
  minLength?: number
}) {
  const [query, setQuery] = React.useState("")
  const [items, setItems] = React.useState<T[]>([])
  const [status, setStatus] = React.useState<ComboboxSearchStatus>("idle")
  const [error, setError] = React.useState<unknown>(null)
  const [attempt, setAttempt] = React.useState(0)
  const searchRef = React.useRef(search)
  searchRef.current = search

  React.useEffect(() => {
    const q = query.trim()
    if (q.length < minLength) {
      setStatus("idle")
      setItems([])
      return
    }
    setStatus("loading")
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      searchRef.current(q, controller.signal).then(
        (result) => {
          if (controller.signal.aborted) return
          setItems(result)
          setError(null)
          setStatus("success")
        },
        (e) => {
          if (controller.signal.aborted) return
          setError(e)
          setStatus("error")
        }
      )
    }, debounce)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, debounce, minLength, attempt])

  const onQueryChange = React.useCallback((value: string) => setQuery(value), [])
  const retry = React.useCallback(() => setAttempt((n) => n + 1), [])
  return { query, onQueryChange, items, status, error, retry }
}

/**
 * 検索の状態の表示。読み込み中、取得失敗、入力前の案内を、結果なし（ComboboxEmpty）と区別して示す。
 * Base UI の Combobox.Status（role="status"）で、状態の変化を支援技術に伝える。
 */
function ComboboxStatus({
  status,
  idleMessage,
  loadingMessage = "検索しています",
  errorMessage = "検索結果を取得できませんでした。",
  onRetry,
  retryLabel = "再試行",
  className,
}: {
  status: ComboboxSearchStatus
  idleMessage?: React.ReactNode
  loadingMessage?: React.ReactNode
  errorMessage?: React.ReactNode
  onRetry?: () => void
  retryLabel?: string
  className?: string
}) {
  return (
    <ComboboxPrimitive.Status
      data-slot="combobox-status"
      data-status={status}
      className={cn("text-ui text-muted-foreground [overflow-wrap:anywhere] empty:hidden", className)}
    >
      {status === "loading" && (
        <div className="flex items-center gap-2 px-5 py-6">
          <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />
          {loadingMessage}
        </div>
      )}
      {status === "error" && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-4 text-destructive">
          <span className="flex items-start gap-2">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {errorMessage}
          </span>
          {onRetry && (
            <Button variant="outline" size="xs" onClick={onRetry}>
              {retryLabel}
            </Button>
          )}
        </div>
      )}
      {status === "idle" && idleMessage && <div className="px-5 py-6">{idleMessage}</div>}
    </ComboboxPrimitive.Status>
  )
}

export {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxCreateItem,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
  ComboboxStatus,
  ComboboxTrigger,
  ComboboxTriggerRefContext,
  ComboboxValue,
  useReleaseOverPressedTrigger,
  keyHighlight as comboboxKeyHighlight,
  pointerHandlers as comboboxPointerHandlers,
  triggerClassName as comboboxTriggerClassName,
  useComboboxSearch,
}
export type { ComboboxSearchStatus }
