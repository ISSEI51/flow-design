"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"
import { Check, ChevronDown, ChevronUp } from "lucide-react"

import { cn } from "@/lib/utils"

// Flow Design Select
// shadcn/ui（Base UI 版）の Select と同じ名前と API。Flow Design の単一選択の標準。
// 開閉は Base UI の data-starting-style / data-ending-style による CSS の transition で行い、
// 追加のアニメーション用パッケージを使わない。
// 定義は docs/web/components/select.md を参照。

const SelectTriggerRefContext = React.createContext<React.RefObject<HTMLButtonElement | null> | null>(null)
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
  const [isControlled] = React.useState(open !== undefined)
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen)
  return (
    <SelectTriggerRefContext.Provider value={triggerRef}>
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
  )
}

function SelectGroup({ className, ...props }: SelectPrimitive.Group.Props) {
  return <SelectPrimitive.Group data-slot="select-group" className={cn("py-1", className)} {...props} />
}

function SelectValue({ className, ...props }: SelectPrimitive.Value.Props) {
  return (
    <SelectPrimitive.Value
      data-slot="select-value"
      className={cn("min-w-0 flex-1 text-left [word-break:auto-phrase]", className)}
      {...props}
    />
  )
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ref,
  ...props
}: SelectPrimitive.Trigger.Props & { size?: "sm" | "default" }) {
  const triggerRef = React.useContext(SelectTriggerRefContext)
  return (
    <SelectPrimitive.Trigger
      ref={(node) => {
        if (triggerRef) triggerRef.current = node
        if (typeof ref === "function") ref(node)
        else if (ref) ref.current = node
      }}
      data-slot="select-trigger"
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
  ...props
}: SelectPrimitive.Popup.Props &
  Pick<SelectPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset" | "alignItemWithTrigger">) {
  const triggerRef = React.useContext(SelectTriggerRefContext)
  const anchor = React.useCallback(() => {
    const trigger = triggerRef?.current
    if (!trigger) return null
    return {
      contextElement: trigger,
      getBoundingClientRect() {
        const rect = trigger.getBoundingClientRect()
        // A parent Dialog may still be scaling when Select opens. Its visual width is transient,
        // while the trigger's layout width remains stable for the popup's --anchor-width.
        return new DOMRect(rect.x, rect.y, trigger.offsetWidth, rect.height)
      },
    }
  }, [triggerRef])
  // 閉じた後（閉じる動きの途中、data-ending-style を含む）は、トリガーの移動と大きさの変化を追わない。
  // disableAnchorTracking は、Floating UI の autoUpdate の ancestorScroll、elementResize、layoutShift を止める。
  // 理由：追うと、閉じる途中にトリガーより上の内容の高さが変わったとき、Floating UI が --available-height を変え、popup の高さ
  // （max-h の min(--available-height, 24rem)）が変わる。この変化が popup を観察する ResizeObserver の通知の処理の中で起きると、
  // ブラウザが "ResizeObserver loop completed with undelivered notifications." を報告することがある
  // （Linux の WebKit で低い頻度で観測した。報告に至る最後の順序は推測）。
  // 閉じ始めに、設定の切り替えで autoUpdate を開始し直すため、位置を 1 回だけ計算し直す。window の大きさの変化では
  // 計算し直す（ancestorResize は Base UI が指定せず、Floating UI の既定のまま）。
  // 開いている間は Base UI の既定（alignItemWithTrigger の間だけ追わない）のまま。閉じる途中に開き直すと、追跡を再開する。
  const open = React.useContext(SelectOpenContext)
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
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
          className={cn(
            "relative flex max-h-[min(var(--available-height),24rem)] w-(--anchor-width) min-w-48 flex-col overflow-hidden",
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
          <SelectPrimitive.List className="overflow-y-auto p-2 outline-none">{children}</SelectPrimitive.List>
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
      className={cn("px-3 py-1 text-caption text-muted-foreground", className)}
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
      <SelectPrimitive.ItemText className="min-w-0 flex-1 whitespace-normal [word-break:auto-phrase]">{children}</SelectPrimitive.ItemText>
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
