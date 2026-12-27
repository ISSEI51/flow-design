"use client"

import type * as React from "react"
import { Menu as MenuPrimitive } from "@base-ui/react/menu"
import { Check, ChevronRight } from "lucide-react"

import { useOverscrollContain } from "@/hooks/use-overscroll-contain"
import { ClosedLayer } from "@/lib/closed-layer"
import { useSurface, type SurfaceProps } from "@/lib/surface"
import { cn } from "@/lib/utils"

// Flow Design Dropdown Menu
// shadcn/ui（Base UI 版）の Dropdown Menu と同じ名前と API（variant="destructive"、inset など）。
// 実行する操作を選ぶためのもの。フォームで値を選ぶ場合は Select を使う。
// 定義は docs/web/components/dropdown-menu.md を参照。

const DropdownMenu = MenuPrimitive.Root

function DropdownMenuPortal({ children, ...props }: MenuPrimitive.Portal.Props) {
  return (
    <MenuPrimitive.Portal data-slot="dropdown-menu-portal" {...props}>
      <ClosedLayer />
      {children}
    </MenuPrimitive.Portal>
  )
}

function DropdownMenuTrigger(props: MenuPrimitive.Trigger.Props) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />
}

// メニューの上で始まったホイールとタッチのスクロールは、メニューの中でその向きにスクロールできない場合（範囲がない、または端に
// 達している）は文書に続けない。Base UI の Menu は、マウスとキーボードで開いたときは背景のスクロールを止めるが、タップで開いた
// ときは止めない（画面の幅に近いメニューを除く）。対策がないと、タップで開いたメニューの上で指を動かすと文書がスクロールし、
// メニューは開いたままトリガーと一緒に動いた。
// - overscroll-contain（Popover、Combobox の一覧、Command、Dialog、Drawer、Sheet、Sidebar のスクロールする領域と同じ）：中の
//   スクロールが端に達しても文書に続けない。ただし、macOS の WebKit（Safari）は、中にスクロールする範囲がない（内容が収まる）
//   要素では overscroll-behavior を扱わない（Playwright の macOS の build のホイールで計測。CI の Linux の WebKit は扱う）。
// - useOverscrollContain（Popover、Select、Combobox と共通。Positioner に付ける）：開いている間、メニューの上で始まった操作を、その
//   向きにスクロールできない場合に止める。内容が収まるメニューでも、macOS の WebKit で文書は動かない（ホイールで計測）。iPhone の
//   Safari のタッチも止まると考えられる（推測。iPhone では確かめていない）。スクロールの途中で端に達した操作は止められない
//   ため、overscroll-contain も残す。docs/web/components/dropdown-menu.md の 5 章。
const popupClassName = cn(
  "max-h-(--available-height) max-w-(--available-width) min-w-[min(12rem,var(--available-width))] overflow-x-hidden overflow-y-auto overscroll-contain p-2",
  "rounded-md border border-border bg-popover text-ui text-popover-foreground shadow-menu outline-none",
  "origin-(--transform-origin) transition-[opacity,scale] duration-(--duration-normal) ease-enter data-ending-style:ease-exit",
  "data-starting-style:opacity-0 data-ending-style:opacity-0",
  "motion-safe:data-starting-style:scale-95 motion-safe:data-ending-style:scale-95"
)

// キーボードとポインターの切り分け。Base UI は、キー操作でもホバーでも、項目に DOM のフォーカスを移し、
// data-highlighted を付ける（aria-activedescendant は使わない）。:focus-visible はキー操作の後に一致するが、
// キー操作の後にポインターを動かした場合も一致したままになる。そのため、ポインターを動かしている間は
// Popup に data-pointer を付けてフォーカスの枠を消し、キーを押したら外す。
// 重なり順：z-50（浮かぶ要素の層）。後から開いたモーダル（Dialog、Alert Dialog など）の外側に残った場合は、
// Base UI がモーダルの外側の要素に付ける data-base-ui-inert の下に入るため、モーダルの層（z-40）に下げる。
// DOM の順で新しいモーダルの背面に入り、押せなくなる（Base UI は同時に aria-hidden も付ける）。
function DropdownMenuContent({
  align = "start",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  collisionPadding = 8,
  className,
  onPointerMove,
  onKeyDown,
  surface,
  ...props
}: MenuPrimitive.Popup.Props &
  SurfaceProps &
  Pick<MenuPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset" | "collisionPadding">) {
  const dataSurface = useSurface("menu", surface)
  const overscrollContain = useOverscrollContain<HTMLDivElement>()
  return (
    <MenuPrimitive.Portal>
      <ClosedLayer />
      <MenuPrimitive.Positioner
        ref={overscrollContain}
        className="isolate z-50 outline-none in-[[data-base-ui-inert]]:z-40"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
      >
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          data-surface={dataSurface}
          className={cn(popupClassName, className)}
          onPointerMove={(event) => {
            event.currentTarget.setAttribute("data-pointer", "")
            onPointerMove?.(event)
          }}
          onKeyDown={(event) => {
            event.currentTarget.removeAttribute("data-pointer")
            onKeyDown?.(event)
          }}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

function DropdownMenuGroup(props: MenuPrimitive.Group.Props) {
  return <MenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />
}

function DropdownMenuLabel({ className, inset, ...props }: MenuPrimitive.GroupLabel.Props & { inset?: boolean }) {
  return (
    <MenuPrimitive.GroupLabel
      data-slot="dropdown-menu-label"
      data-inset={inset || undefined}
      className={cn("px-3 pt-2 pb-1 text-caption text-muted-foreground [overflow-wrap:anywhere] data-inset:pl-10", className)}
      {...props}
    />
  )
}

// 項目。高さ 40px 以上、角丸 8px、文字 14px、アイコン 20px、アイコンと文字の間隔 8px。
// メールアドレスのように切れ目のない長い語は、メニューの幅で折り返す（横にはスクロールできないため、折り返さないと端が切れる）。
// アイコンのない項目を、アイコンのある項目と文字の位置でそろえる場合は inset を付ける（12 + 20 + 8 = 40px）。
// ハイライト：ホバーとキー操作のどちらも accent の面。キー操作のときは、加えて focus-ring を項目の内側に描く。
// 内側に描くため、スクロールする領域の端や隣の項目で枠が欠けない。
const itemClassName = cn(
  "group/dropdown-menu-item relative flex min-h-10 w-full cursor-default items-center gap-2 rounded-sm px-3 py-2",
  "text-left text-ui text-foreground outline-none select-none [overflow-wrap:anywhere] [word-break:auto-phrase]",
  "data-highlighted:bg-accent data-highlighted:text-accent-foreground",
  "focus-visible:focus-ring [--focus-ring-offset:calc(var(--focus-ring-width)*-1)] [[data-pointer]_&]:focus-visible:outline-none",
  // キー操作で項目を表示範囲に入れるとき、メニューの余白（8px）を残す。
  "scroll-my-2",
  "data-disabled:pointer-events-none data-disabled:opacity-50 data-inset:pl-10",
  "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5"
)

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: MenuPrimitive.Item.Props & { inset?: boolean; variant?: "default" | "destructive" }) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-inset={inset || undefined}
      data-variant={variant}
      className={cn(
        itemClassName,
        "data-[variant=destructive]:text-destructive data-[variant=destructive]:data-highlighted:text-destructive",
        className
      )}
      {...props}
    />
  )
}

function DropdownMenuSub(props: MenuPrimitive.SubmenuRoot.Props) {
  return <MenuPrimitive.SubmenuRoot data-slot="dropdown-menu-sub" {...props} />
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: MenuPrimitive.SubmenuTrigger.Props & { inset?: boolean }) {
  return (
    <MenuPrimitive.SubmenuTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset || undefined}
      className={cn(itemClassName, "data-popup-open:bg-accent data-popup-open:text-accent-foreground", className)}
      {...props}
    >
      {children}
      <ChevronRight className="ml-auto text-muted-foreground" />
    </MenuPrimitive.SubmenuTrigger>
  )
}

function DropdownMenuSubContent({
  align = "start",
  alignOffset = -9,
  side = "right",
  sideOffset = 4,
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent
      data-slot="dropdown-menu-sub-content"
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      className={className}
      {...props}
    />
  )
}

function DropdownMenuCheckboxItem({
  className,
  children,
  inset,
  ...props
}: MenuPrimitive.CheckboxItem.Props & { inset?: boolean }) {
  return (
    <MenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      data-inset={inset || undefined}
      className={cn(itemClassName, "pr-10", className)}
      {...props}
    >
      <span
        data-slot="dropdown-menu-checkbox-item-indicator"
        className="pointer-events-none absolute right-3 flex items-center justify-center"
      >
        <MenuPrimitive.CheckboxItemIndicator>
          <Check />
        </MenuPrimitive.CheckboxItemIndicator>
      </span>
      {children}
    </MenuPrimitive.CheckboxItem>
  )
}

function DropdownMenuRadioGroup(props: MenuPrimitive.RadioGroup.Props) {
  return <MenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />
}

function DropdownMenuRadioItem({
  className,
  children,
  inset,
  ...props
}: MenuPrimitive.RadioItem.Props & { inset?: boolean }) {
  return (
    <MenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      data-inset={inset || undefined}
      className={cn(itemClassName, "pr-10", className)}
      {...props}
    >
      <span
        data-slot="dropdown-menu-radio-item-indicator"
        className="pointer-events-none absolute right-3 flex items-center justify-center"
      >
        <MenuPrimitive.RadioItemIndicator>
          <Check />
        </MenuPrimitive.RadioItemIndicator>
      </span>
      {children}
    </MenuPrimitive.RadioItem>
  )
}

// 論理的に異なる操作のまとまりの間にだけ置く。
function DropdownMenuSeparator({ className, ...props }: MenuPrimitive.Separator.Props) {
  return (
    <MenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn("pointer-events-none -mx-2 my-2 h-px bg-border", className)}
      {...props}
    />
  )
}

function DropdownMenuShortcut({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn("ml-auto pl-4 text-caption text-muted-foreground tabular-nums [overflow-wrap:normal]", className)}
      {...props}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
}
