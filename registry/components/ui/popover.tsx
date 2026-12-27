"use client"

import type * as React from "react"
import { Popover as PopoverPrimitive } from "@base-ui/react/popover"

import { useOverscrollContain } from "@/hooks/use-overscroll-contain"
import { ClosedLayer } from "@/lib/closed-layer"
import { useSurface, type SurfaceProps } from "@/lib/surface"
import { cn } from "@/lib/utils"

// Flow Design Popover
// shadcn/ui（Base UI 版）の Popover と同じ名前と API。
// 非モーダル。外側のクリックと Escape で閉じ、フォーカスをトリガーに戻す。
// 幅は内容に合わせ、画面の空きと 360px の小さい方を上限にする。製品は className の w-* で幅を指定できる。
// 定義は docs/web/components/popover.md を参照。

const Popover = PopoverPrimitive.Root

function PopoverTrigger(props: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverClose(props: PopoverPrimitive.Close.Props) {
  return <PopoverPrimitive.Close data-slot="popover-close" {...props} />
}

// 重なり順：z-50（浮かぶ要素の層）。後から開いたモーダル（Dialog、Alert Dialog など）の外側に残った場合は、
// Base UI がモーダルの外側の要素に付ける data-base-ui-inert の下に入るため、モーダルの層（z-40）に下げる。
// DOM の順で新しいモーダルの背面に入り、押せなくなる（Base UI は同時に aria-hidden も付ける）。
// 中の scroll（高さの上限は --available-height）が端に達しても、ホイールとタッチの scroll（Chromium ではキーボードの
// scroll も）を文書に続けない（overscroll-contain。縦と横の両方。横のスワイプによる戻る・進むも止まる。Combobox、Command、
// Dialog、Drawer、Sidebar、Sheet の scroll する領域と同じ）。文書が scroll すると、Popover は位置を計算し直し、高さ、中の
// scroll の位置、向きが変わる。macOS の WebKit（Safari）は、中に scroll する範囲がない（内容が収まる）Popover では
// overscroll-behavior を扱わず、ホイールで文書が scroll した（CI の Linux の WebKit は扱う）。そのため、開いている間は
// useOverscrollContain（Dropdown Menu、Select、Combobox と共通。Positioner に付ける）が、Popover の上で始まったホイール
// とタッチの操作を、その向きに scroll できない場合に止める（iPhone の Safari のタッチも止まると考えられる。推測。iPhone
// では確かめていない）。scroll の途中で端に達した操作は止められないため、overscroll-contain も残す。中の要素で scroll
// させる場合は、その要素にも overscroll-contain を付ける（docs/web/components/popover.md）。
// anchor：トリガーを使わずに open で開く場合に、位置の基準にする要素を渡す（押せない操作の理由を、その操作の近くに示すなど）。
// 省略した場合は、トリガーが基準になる。
function PopoverContent({
  className,
  anchor,
  align = "center",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  collisionPadding = 8,
  surface,
  ...props
}: PopoverPrimitive.Popup.Props &
  SurfaceProps &
  Pick<PopoverPrimitive.Positioner.Props, "anchor" | "align" | "alignOffset" | "side" | "sideOffset" | "collisionPadding">) {
  const dataSurface = useSurface("menu", surface)
  const overscrollContain = useOverscrollContain<HTMLDivElement>()
  return (
    <PopoverPrimitive.Portal>
      <ClosedLayer />
      <PopoverPrimitive.Positioner
        ref={overscrollContain}
        anchor={anchor}
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className="isolate z-50 outline-none in-[[data-base-ui-inert]]:z-40"
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          data-surface={dataSurface}
          className={cn(
            "flex w-max max-w-[min(var(--available-width),22.5rem)] max-h-(--available-height) flex-col gap-4 overflow-y-auto overscroll-contain p-4",
            "rounded-md border border-border bg-popover text-ui text-popover-foreground shadow-popover outline-none",
            "origin-(--transform-origin) transition-[opacity,scale] duration-(--duration-normal) ease-enter data-ending-style:ease-exit",
            "data-starting-style:opacity-0 data-ending-style:opacity-0",
            "motion-safe:data-starting-style:scale-95 motion-safe:data-ending-style:scale-95",
            className
          )}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="popover-header" className={cn("flex flex-col gap-1", className)} {...props} />
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return (
    <PopoverPrimitive.Title
      data-slot="popover-title"
      className={cn("text-body font-semibold text-foreground [word-break:auto-phrase]", className)}
      {...props}
    />
  )
}

function PopoverDescription({ className, ...props }: PopoverPrimitive.Description.Props) {
  return (
    <PopoverPrimitive.Description
      data-slot="popover-description"
      className={cn("text-ui text-muted-foreground [word-break:auto-phrase]", className)}
      {...props}
    />
  )
}

export { Popover, PopoverClose, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger }
