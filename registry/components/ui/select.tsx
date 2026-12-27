"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"
import { Check, ChevronDown, ChevronUp } from "lucide-react"

import { useOverscrollContain } from "@/hooks/use-overscroll-contain"
import { ClosedLayer } from "@/lib/closed-layer"
import { useSurface, type SurfaceProps } from "@/lib/surface"
import { cn } from "@/lib/utils"

// Flow Design Select
// shadcn/ui（Base UI 版）の Select と同じ名前と API。Flow Design の単一選択の標準。
// 開閉は Base UI の data-starting-style / data-ending-style による CSS の transition で行い、
// 追加のアニメーション用パッケージを使わない。
// 定義は docs/web/components/select.md を参照。

// 欄のトリガー（SelectTrigger）の要素。SelectContent が、メニューの位置と幅の基準（anchor）に使う。SelectTrigger が描画されている
// 間だけ設定する。null の場合（Base UI の Select.Trigger を直接使う構成など）は、Base UI の既定の基準（Select.Trigger）を使う。
const SelectTriggerRefContext = React.createContext<React.RefObject<HTMLButtonElement | null> | null>(null)
// SelectTrigger が、自身の要素を Select に登録する関数（外したときは null を渡す）。
const SelectTriggerRegisterContext = React.createContext<((node: HTMLButtonElement | null) => void) | null>(null)
// 開いているか（閉じる動きの途中は false）。SelectContent が、閉じる途中に位置の追跡を止めるために使う。
// Base UI の Root（useControlled）と同じ規則で決める：制御されるかは最初の描画で決め、制御される場合は open の値、
// されない場合は内部の state を使う。内部の state は、onOpenChange を呼んだ後、取り消されていなければ変える。
const SelectOpenContext = React.createContext<boolean | null>(null)

function Select<Value, Multiple extends boolean | undefined = false>({
  open,
  defaultOpen = false,
  onOpenChange,
  ...props
}: SelectPrimitive.Root.Props<Value, Multiple>) {
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)
  // SelectTrigger が描画されているか（Combobox と同じ）
  const [hasTrigger, setHasTrigger] = React.useState(false)
  const registerTrigger = React.useCallback((node: HTMLButtonElement | null) => {
    triggerRef.current = node
    setHasTrigger(node !== null)
  }, [])
  const [isControlled] = React.useState(open !== undefined)
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen)
  return (
    <SelectTriggerRegisterContext.Provider value={registerTrigger}>
      <SelectTriggerRefContext.Provider value={hasTrigger ? triggerRef : null}>
        <SelectOpenContext.Provider value={isControlled && open !== undefined ? open : uncontrolledOpen}>
          <SelectPrimitive.Root
            {...props}
            open={open}
            defaultOpen={defaultOpen}
            onOpenChange={(next, eventDetails) => {
              onOpenChange?.(next, eventDetails)
              if (!eventDetails.isCanceled && !isControlled) setUncontrolledOpen(next)
            }}
          />
        </SelectOpenContext.Provider>
      </SelectTriggerRefContext.Provider>
    </SelectTriggerRegisterContext.Provider>
  )
}

function SelectGroup({ className, ...props }: SelectPrimitive.Group.Props) {
  return <SelectPrimitive.Group data-slot="select-group" className={cn("py-1", className)} {...props} />
}

// 切れ目のない長い語も、欄の中で折り返す（折り返さないと、開閉のアイコンに重なり、欄の外へ出る）。anywhere ではなく break-word に
// する。欄の最小の内容の幅を変えないため、欄を置いた場所（表の列、Grid の列など）の幅は変わらない。
function SelectValue({ className, ...props }: SelectPrimitive.Value.Props) {
  return (
    <SelectPrimitive.Value
      data-slot="select-value"
      className={cn("min-w-0 flex-1 text-left [overflow-wrap:break-word] [word-break:auto-phrase]", className)}
      {...props}
    />
  )
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ref,
  surface,
  ...props
}: SelectPrimitive.Trigger.Props & { size?: "sm" | "default" } & SurfaceProps) {
  const registerTrigger = React.useContext(SelectTriggerRegisterContext)
  // 渡された ref と Select への登録を、1 つの ref にまとめる（ComboboxTrigger と同じ）。描画のたびに関数を
  // 作り直さない（作り直すと、React が描画のたびに ref を外して付け直す）。後始末の関数を返すため、React は外すときに null で
  // 呼ばず、この関数を呼ぶ。渡された ref が後始末の関数を返した場合（React 19）はそれを呼び、返さなかった場合は null を渡す
  // （React が ref を直接扱う場合と同じ）。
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
    <SelectPrimitive.Trigger
      ref={mergedRef}
      data-slot="select-trigger"
      data-surface={useSurface("control", surface)}
      data-size={size}
      className={cn(
        "group/select flex w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-4 py-2 text-left text-body text-foreground select-none",
        "data-[size=default]:min-h-control data-[size=sm]:min-h-10",
        "transition-[color,background-color,border-color] duration-(--duration-fast) ease-standard",
        "outline-none focus-visible:focus-ring",
        "data-placeholder:text-muted-foreground",
        "data-disabled:cursor-not-allowed data-disabled:opacity-50",
        "aria-invalid:border-destructive data-invalid:border-destructive",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon
        data-slot="select-icon"
        className="flex text-muted-foreground transition-transform duration-(--duration-normal) ease-standard motion-safe:group-data-popup-open/select:rotate-180"
      >
        <ChevronDown className="size-5" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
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

// 重なり順：z-50（浮かぶ要素の層）。後から開いたモーダル（Dialog、Alert Dialog など）の外側に残った場合は、
// Base UI がモーダルの外側の要素に付ける data-base-ui-inert の下に入るため、モーダルの層（z-40）に下げる。
// DOM の順で新しいモーダルの背面に入り、押せなくなる（Base UI は同時に aria-hidden も付ける）。
function SelectContent({
  className,
  children,
  side = "bottom",
  sideOffset = 4,
  align = "start",
  alignOffset = 0,
  alignItemWithTrigger = false,
  onPointerMove,
  onKeyDown,
  surface,
  ...props
}: SelectPrimitive.Popup.Props &
  SurfaceProps &
  Pick<SelectPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset" | "alignItemWithTrigger">) {
  const dataSurface = useSurface("menu", surface)
  const triggerRef = React.useContext(SelectTriggerRefContext)
  const open = React.useContext(SelectOpenContext)
  // メニューの基準（anchor）。useMenuAnchor（上を参照）。閉じた後（閉じる動きの途中を含む）は、外側の動きが終わっても
  // 計算し直さない（下の disableAnchorTracking と同じ理由）
  const positionerRef = React.useRef<HTMLDivElement | null>(null)
  const anchor = useMenuAnchor(triggerRef, positionerRef, open !== false)
  // メニューの上で始まったホイールとタッチのスクロールは、メニューの中でその向きにスクロールできない場合は文書に続けない
  // （useOverscrollContain。Popover、Dropdown Menu、Combobox と共通）。Base UI の Select は、マウスとキーボードで開いたときは
  // 背景のスクロールを止めるが、タップで開いたときは止めない（画面の幅に近いメニューを除く）。v0.1.1 までは、タップで開いた
  // Select の上のホイールで文書がスクロールした（内容が収まる一覧の上では Chromium、macOS と Linux の WebKit で、一覧が端に
  // 達した後は Chromium と macOS の WebKit で計測）。一覧の overscroll-contain は、スクロールの途中で端に達した操作を文書に
  // 続けない。docs/web/components/select.md の 5 章。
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
  // 閉じた後（閉じる動きの途中、data-ending-style を含む）は、トリガーの移動と大きさの変化を追わない。
  // disableAnchorTracking は、Floating UI の autoUpdate の ancestorScroll、elementResize、layoutShift を止める。
  // 理由：追うと、閉じる途中にトリガーより上の内容の高さが変わったとき、Floating UI が --available-height を変え、popup の高さ
  // （max-h の min(--available-height, 24rem)）が変わる。この変化が popup を観察する ResizeObserver の通知の処理の中で起きると、
  // ブラウザが "ResizeObserver loop completed with undelivered notifications." を報告することがある
  // （Linux の WebKit で低い頻度で観測した。報告に至る最後の順序は推測）。
  // 閉じ始めに、設定の切り替えで autoUpdate を開始し直すため、位置を 1 回だけ計算し直す。window の大きさの変化では
  // 計算し直す（ancestorResize は Base UI が指定せず、Floating UI の既定のまま）。
  // 開いている間は Base UI の既定（alignItemWithTrigger の間だけ追わない）のまま。閉じる途中に開き直すと、追跡を再開する。
  return (
    <SelectPrimitive.Portal>
      <ClosedLayer />
      <SelectPrimitive.Positioner
        ref={positioner}
        anchor={anchor}
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        alignItemWithTrigger={alignItemWithTrigger}
        disableAnchorTracking={open === false ? true : undefined}
        className="isolate z-50 outline-none in-[[data-base-ui-inert]]:z-40"
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          data-surface={dataSurface}
          className={cn(
            "relative flex max-h-[min(var(--available-height),24rem)] w-(--anchor-width) max-w-(--available-width) min-w-[min(12rem,var(--available-width))] flex-col overflow-hidden",
            "rounded-xl border border-border bg-popover text-popover-foreground shadow-menu outline-none",
            "origin-(--transform-origin) transition-[opacity,scale] duration-(--duration-normal) ease-enter",
            "data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:ease-exit",
            "motion-safe:data-starting-style:scale-95 motion-safe:data-ending-style:scale-95",
            className
          )}
          // ポインターを動かしている間はフォーカスの枠を消し、キーを押したら戻す（Dropdown Menu と同じ）。
          onPointerMove={(event) => {
            event.currentTarget.setAttribute("data-pointer", "")
            onPointerMove?.(event)
          }}
          onKeyDown={(event) => {
            event.currentTarget.removeAttribute("data-pointer")
            onKeyDown?.(event)
          }}
          {...props}
        >
          <SelectScrollUpButton />
          <SelectPrimitive.List className="overflow-y-auto overscroll-contain p-2 outline-none">{children}</SelectPrimitive.List>
          <SelectScrollDownButton />
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({ className, ...props }: SelectPrimitive.GroupLabel.Props) {
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={cn("px-3 py-1 text-caption text-muted-foreground [overflow-wrap:anywhere]", className)}
      {...props}
    />
  )
}

function SelectItem({ className, children, ...props }: SelectPrimitive.Item.Props) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "relative flex min-h-10 w-full cursor-default items-center rounded-md py-2 pr-10 pl-3 text-body outline-none select-none",
        "data-highlighted:bg-accent data-highlighted:text-accent-foreground",
        // キー操作のときは、項目の内側に focus-ring を描く。選択中（Check と太さ 500）とは別に示す。
        "focus-visible:focus-ring [--focus-ring-offset:calc(var(--focus-ring-width)*-1)] [[data-pointer]_&]:focus-visible:outline-none",
        // キー操作で項目を表示範囲に入れるとき、上下のスクロールボタン（24px）に隠れないよう余白を残す。
        "scroll-my-6",
        // 選択中は太さ 500。shadcn/tailwind.css の data-selected: は [data-selected="true"] だけに一致し、
        // Base UI が付ける値のない data-selected には一致しないため、aria-selected で指定する。
        "aria-selected:font-medium",
        "data-disabled:pointer-events-none data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <SelectPrimitive.ItemText className="min-w-0 flex-1 whitespace-normal [overflow-wrap:anywhere] [word-break:auto-phrase]">{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator
        data-slot="select-item-indicator"
        className="pointer-events-none absolute right-3 flex items-center"
      >
        <Check className="size-5" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({ className, ...props }: SelectPrimitive.Separator.Props) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("pointer-events-none -mx-2 my-2 h-px bg-border", className)}
      {...props}
    />
  )
}

function SelectScrollUpButton({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.ScrollUpArrow>) {
  return (
    <SelectPrimitive.ScrollUpArrow
      data-slot="select-scroll-up-button"
      className={cn("absolute inset-x-0 top-0 z-10 flex h-6 w-full cursor-default items-center justify-center bg-popover text-muted-foreground", className)}
      {...props}
    >
      <ChevronUp className="size-4" />
    </SelectPrimitive.ScrollUpArrow>
  )
}

function SelectScrollDownButton({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.ScrollDownArrow>) {
  return (
    <SelectPrimitive.ScrollDownArrow
      data-slot="select-scroll-down-button"
      className={cn("absolute inset-x-0 bottom-0 z-10 flex h-6 w-full cursor-default items-center justify-center bg-popover text-muted-foreground", className)}
      {...props}
    >
      <ChevronDown className="size-4" />
    </SelectPrimitive.ScrollDownArrow>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
