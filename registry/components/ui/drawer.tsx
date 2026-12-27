"use client"

import * as React from "react"
import { Drawer as DrawerPrimitive } from "@base-ui/react/drawer"
import { X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ClosedLayer } from "@/lib/closed-layer"
import { useSurface, type SurfaceProps } from "@/lib/surface"
import { cn } from "@/lib/utils"

// Flow Design Drawer
// shadcn/ui（Base UI 版）の Drawer と同じ名前と構造。shadcn/ui と同じく Base UI の Drawer を使い、
// 追加の依存パッケージ（vaul など）を使わない。Flow Design では次を追加している。
// - DrawerBody：ヘッダーとフッターを残して、この部分だけをスクロールする
// - 閉じるボタン（showCloseButton）。スワイプだけに閉じる操作を頼らない
// - unsavedChanges と onDiscardRequest：Dialog と同じ。スワイプで閉じようとしたときも onDiscardRequest を呼ぶ
// - ソフトウェアキーボード：Base UI の VirtualKeyboardProvider で、フォーカスした入力欄を表示範囲に保つ
// スワイプと内部のスクロールの競合は Base UI が処理する。内容がスクロールできる間はスクロールし、
// 端まで達してからスワイプで閉じる。
// 定義は docs/web/components/drawer.md を参照。

type DrawerContextValue = {
  modal: DrawerPrimitive.Root.Props["modal"]
}

const DrawerContext = React.createContext<DrawerContextValue>({ modal: true })

// 未保存の変更の保護。unsavedChanges を渡す場合は、onDiscardRequest も必ず指定する（型で検出する）。
// 確認を出さず、外側のクリックだけを止める場合は onDiscardRequest={null} と明示する。
type DrawerCloseGuardProps =
  | { unsavedChanges?: undefined; onDiscardRequest?: undefined }
  | {
      /**
       * 未保存の変更がある。判断は製品が行う。
       * true のとき、外側のクリックでは閉じない。Escape、閉じるボタン、Close の部品（Drawer はスワイプも）では
       * 閉じずに onDiscardRequest を呼ぶ。保存の後などに製品が open を false にした場合は閉じる。
       */
      unsavedChanges: boolean
      /**
       * unsavedChanges のときに閉じる操作が行われた。変更を破棄するかを確かめる Alert Dialog を開く。
       * null を指定すると確認を出さず、外側のクリックだけを止める（明示的な閉じる操作では閉じる）。
       */
      onDiscardRequest: (() => void) | null
    }

// 型を通らずに（JavaScript など）onDiscardRequest を指定し忘れた場合に、開発時に 1 回だけ知らせる。
// 実行時の動作は変えない（外側のクリックだけを止め、明示的な閉じる操作では閉じる）。
declare const process: { env: { NODE_ENV?: string } }
function useMissingDiscardRequestWarning(name: string, unsavedChanges: boolean, onDiscardRequest: unknown) {
  const warned = React.useRef(false)
  React.useEffect(() => {
    if (process.env.NODE_ENV === "production" || warned.current) return
    if (unsavedChanges && onDiscardRequest === undefined) {
      warned.current = true
      console.warn(
        `[Flow Design] ${name}: unsavedChanges が true ですが、onDiscardRequest が指定されていません。` +
          "Escape や閉じるボタンでは、確認せずに閉じます。確認を出さない場合は onDiscardRequest={null} を指定してください。"
      )
    }
  }, [name, unsavedChanges, onDiscardRequest])
}

function Drawer({
  modal = true,
  swipeDirection = "down",
  unsavedChanges = false,
  onDiscardRequest,
  onOpenChange,
  disablePointerDismissal,
  ...props
}: DrawerPrimitive.Root.Props & DrawerCloseGuardProps) {
  useMissingDiscardRequestWarning("Drawer", unsavedChanges, onDiscardRequest)
  const value = React.useMemo(() => ({ modal }), [modal])
  return (
    <DrawerContext.Provider value={value}>
      <DrawerPrimitive.Root
        modal={modal}
        swipeDirection={swipeDirection}
        disablePointerDismissal={disablePointerDismissal ?? unsavedChanges}
        onOpenChange={(open, details) => {
          if (!open && unsavedChanges && details.reason !== "imperative-action" && details.reason !== "none") {
            const pointer = details.reason === "outside-press" || details.reason === "focus-out"
            // onDiscardRequest がない場合は、閉じる手段がなくならないよう、明示的な閉じる操作は止めない。
            if (pointer || onDiscardRequest) {
              details.cancel()
              // 取り消せない閉じる要求（Android で戻る操作が続いた場合など）は、そのまま閉じる。
              if (details.isCanceled) {
                if (!pointer) onDiscardRequest?.()
                return
              }
            }
          }
          onOpenChange?.(open, details)
        }}
        {...props}
      />
    </DrawerContext.Provider>
  )
}

function DrawerTrigger(props: DrawerPrimitive.Trigger.Props) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />
}

function DrawerPortal({ children, ...props }: DrawerPrimitive.Portal.Props) {
  return (
    <DrawerPrimitive.Portal data-slot="drawer-portal" {...props}>
      <ClosedLayer />
      {children}
    </DrawerPrimitive.Portal>
  )
}

function DrawerClose(props: DrawerPrimitive.Close.Props) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />
}

// Dialog と同じ背景。黒 40%、ぼかしなし。スワイプの量に合わせて薄くする。
function DrawerOverlay({ className, ...props }: DrawerPrimitive.Backdrop.Props) {
  return (
    <DrawerPrimitive.Backdrop
      data-slot="drawer-overlay"
      className={cn(
        "fixed inset-0 z-40 min-h-dvh bg-black/40 supports-[-webkit-touch-callout:none]:absolute",
        "opacity-[calc(1-var(--drawer-swipe-progress,0))]",
        "transition-opacity duration-(--duration-slow) ease-standard data-swiping:duration-0",
        "data-starting-style:opacity-0 data-ending-style:opacity-0",
        className
      )}
      {...props}
    />
  )
}

// 上部のハンドル。32 × 4px、完全な角丸。スワイプできることを示す飾りであり、支援技術には読ませない。
function DrawerHandle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-handle"
      aria-hidden="true"
      className={cn("absolute top-2 left-1/2 h-1 w-8 -translate-x-1/2 rounded-full bg-border-strong", className)}
      {...props}
    />
  )
}

function DrawerContent({
  className,
  children,
  showCloseButton = true,
  showHandle = true,
  closeLabel = "閉じる",
  surface,
  ...props
}: DrawerPrimitive.Popup.Props & SurfaceProps & {
  showCloseButton?: boolean
  /** 上部のハンドル。下から開くときだけ表示する */
  showHandle?: boolean
  /** 閉じるボタンのアクセシブルな名前 */
  closeLabel?: string
}) {
  const dataSurface = useSurface("menu", surface)
  const { modal } = React.useContext(DrawerContext)
  return (
    <DrawerPrimitive.VirtualKeyboardProvider>
      <DrawerPortal>
        {modal === true && <DrawerOverlay />}
        <DrawerPrimitive.Viewport
          data-slot="drawer-viewport"
          data-modal={modal === true || undefined}
          className="pointer-events-none fixed inset-0 z-40 flex items-end justify-center data-modal:pointer-events-auto"
        >
          <DrawerPrimitive.Popup
            data-slot="drawer-popup"
            data-surface={dataSurface}
            data-close-button={showCloseButton || undefined}
            className={cn(
              "group/drawer-popup pointer-events-auto relative flex w-full flex-col bg-background text-body text-foreground outline-none",
              "transition-transform duration-(--duration-slow) ease-enter data-ending-style:ease-exit",
              "data-swiping:duration-0 data-swiping:select-none",
              "data-ending-style:duration-[calc(var(--drawer-swipe-strength,1)*var(--duration-slow))]",
              // 開閉の移動は motion-safe にする。動きを減らす設定では、--duration-slow も 0ms になる。
            // 下から開く（標準）。上の角だけを 20px で丸め、高さは利用できる高さの 90% までにする。
              "data-[swipe-direction=down]:max-h-[90dvh] data-[swipe-direction=down]:rounded-t-xl sm:data-[swipe-direction=down]:max-w-[40rem]",
              "data-[swipe-direction=down]:transform-[translateY(var(--drawer-swipe-movement-y,0px))]",
              "motion-safe:data-[swipe-direction=down]:data-starting-style:transform-[translateY(100%)] motion-safe:data-[swipe-direction=down]:data-ending-style:transform-[translateY(100%)]",
              // 上から開く
              "data-[swipe-direction=up]:fixed data-[swipe-direction=up]:top-0 data-[swipe-direction=up]:max-h-[90dvh] data-[swipe-direction=up]:rounded-b-xl",
              "data-[swipe-direction=up]:transform-[translateY(var(--drawer-swipe-movement-y,0px))]",
              "motion-safe:data-[swipe-direction=up]:data-starting-style:transform-[translateY(-100%)] motion-safe:data-[swipe-direction=up]:data-ending-style:transform-[translateY(-100%)]",
              // 左右から開く
              "data-[swipe-direction=left]:fixed data-[swipe-direction=left]:inset-y-0 data-[swipe-direction=left]:left-0 data-[swipe-direction=left]:max-w-[22.5rem] data-[swipe-direction=left]:rounded-r-xl",
              "data-[swipe-direction=right]:fixed data-[swipe-direction=right]:inset-y-0 data-[swipe-direction=right]:right-0 data-[swipe-direction=right]:max-w-[22.5rem] data-[swipe-direction=right]:rounded-l-xl",
              "data-[swipe-direction=left]:transform-[translateX(var(--drawer-swipe-movement-x,0px))] data-[swipe-direction=right]:transform-[translateX(var(--drawer-swipe-movement-x,0px))]",
              "motion-safe:data-[swipe-direction=left]:data-starting-style:transform-[translateX(-100%)] motion-safe:data-[swipe-direction=left]:data-ending-style:transform-[translateX(-100%)]",
              "motion-safe:data-[swipe-direction=right]:data-starting-style:transform-[translateX(100%)] motion-safe:data-[swipe-direction=right]:data-ending-style:transform-[translateX(100%)]",
              className
            )}
            {...props}
          >
            {showHandle && <DrawerHandle className="hidden group-data-[swipe-direction=down]/drawer-popup:block" />}
            <DrawerPrimitive.Content data-slot="drawer-content" className="flex min-h-0 flex-1 flex-col">
              {children}
            </DrawerPrimitive.Content>
            {showCloseButton && (
              <DrawerPrimitive.Close
                data-slot="drawer-close-button"
                render={<Button variant="ghost" size="icon-sm" aria-label={closeLabel} className="absolute top-4 right-4" />}
              >
                <X />
              </DrawerPrimitive.Close>
            )}
          </DrawerPrimitive.Popup>
        </DrawerPrimitive.Viewport>
      </DrawerPortal>
    </DrawerPrimitive.VirtualKeyboardProvider>
  )
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-header"
      className={cn("flex shrink-0 flex-col gap-2 px-6 pt-6 pb-4 group-data-[close-button]/drawer-popup:pr-16", className)}
      {...props}
    />
  )
}

// スクロールする内容。フッターがないときは、下端の Safe Area の分だけ余白を足す。
function DrawerBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-body"
      className={cn(
        "min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-1 pb-6 last:pb-[calc(1.5rem+env(safe-area-inset-bottom))]",
        className
      )}
      {...props}
    />
  )
}

// 操作ボタン。Dialog と同じく、キャンセルを左、主要な操作を右に置き、640px 未満の幅では均等の幅に広げる。
// 下端の Safe Area の分だけ余白を足す。
const drawerSideOf = (el: HTMLElement) => {
  const direction = el.closest("[data-swipe-direction]")?.getAttribute("data-swipe-direction") ?? "down"
  return direction === "down" ? "bottom" : direction === "up" ? "top" : direction
}

function DrawerFooter({ className, ref, ...props }: React.ComponentProps<"div">) {
  // 狭い画面で下から開く Drawer の下部の操作に、操作つきの Toast が重ならないようにする（Toast を Footer の上に表示する）
  const footerRef = React.useRef<HTMLDivElement>(null)
  useToastOverlayOffset(footerRef, drawerSideOf)
  return (
    <div
      ref={mergeRefs(footerRef, ref)}
      data-slot="drawer-footer"
      className={cn(
        "flex shrink-0 flex-wrap gap-2 px-6 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] *:flex-1 sm:justify-end sm:*:flex-none",
        className
      )}
      {...props}
    />
  )
}

// ---------------------------------------------------------------- Toast との重なり
// 画面の下に接する Footer（下から開く Drawer、下・左右の Sheet）の表示中は、Toast を Footer の上に表示する。
// 下から開く Drawer では、Drawer の面全体の上に表示する（上限は画面の高さ − 9rem。Patterns Integration Review で変更）。
// Footer の高さを --toast-offset-overlay に設定する（toast.tsx が --toast-offset-bottom と大きい方を使う）。
// 画面の下に固定の操作を置く製品のコードが使う --toast-offset-bottom とは別の変数にし、互いに上書きしない。
// 対象は、表示中の Footer のうち、Toast の表示の範囲（狭い画面では下の全幅、sm 以上では右下の 22.5rem）と横に重なるもの。
// 複数の Footer が開いている場合は、最も高い Footer に合わせる（Drawer と Sheet で同じ属性を使い、DOM から集める）。
const TOAST_OFFSET_ATTR = "data-toast-offset-side"

function updateToastOverlayOffset() {
  if (typeof document === "undefined") return
  const root = document.documentElement
  const vw = window.innerWidth
  const rem = parseFloat(getComputedStyle(root).fontSize) || 16
  const wide = window.matchMedia("(min-width: 40rem)").matches
  // Toast の表示の範囲（toast.tsx の Toaster と同じ値）
  const toastLeft = wide ? vw - 24 * rem : rem
  const toastRight = wide ? vw - 1.5 * rem : vw - rem
  // 表示中の Toast の領域の高さ（重ねて表示する Toast を含む）と、上下の余白
  const toaster = document.querySelector<HTMLElement>("[data-slot=toaster]")
  const toastSpace = Math.max(9 * rem, (toaster?.getBoundingClientRect().height ?? 0) + 3 * rem)
  let offset = 0
  for (const el of document.querySelectorAll<HTMLElement>(`[${TOAST_OFFSET_ATTR}]`)) {
    const side = el.getAttribute(TOAST_OFFSET_ATTR)
    if (side === "top" || !el.isConnected) continue
    // 開閉の動き（translate）の途中でも判断できるよう、左右の Overlay は端からの幅で横の範囲を求める
    const width = el.offsetWidth
    const rect = el.getBoundingClientRect()
    const left = side === "left" ? 0 : side === "right" ? vw - width : rect.left
    const right = side === "left" ? width : side === "right" ? vw : rect.right
    if (right <= toastLeft || left >= toastRight) continue
    // 下から開く Drawer は、Footer だけでなく Drawer の面全体を避ける（入力欄も Toast に隠れないようにする）。
    // Toast が画面の外に出ないよう、画面の高さから、表示中の Toast の領域の高さ（Toast がない場合と 1 件の場合も 9rem 以上）を
    // 引いた値を上限にする。上限を超える高い Drawer では、Toast が Drawer の上端の付近に重なる（操作の Footer は隠れない）
    const surface = side === "bottom" ? el.closest<HTMLElement>("[data-slot=drawer-popup]") : null
    const height = surface ? Math.min(surface.offsetHeight, Math.max(el.offsetHeight, window.innerHeight - toastSpace)) : el.offsetHeight
    offset = Math.max(offset, height)
  }
  if (offset > 0) root.style.setProperty("--toast-offset-overlay", `${offset}px`)
  else root.style.removeProperty("--toast-offset-overlay")
}

/** Footer の表示中だけ、Toast を Footer の上に表示する。side は Overlay の開く側（top は対象にしない） */
function useToastOverlayOffset(ref: React.RefObject<HTMLElement | null>, sideOf: (el: HTMLElement) => string) {
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.setAttribute(TOAST_OFFSET_ATTR, sideOf(el))
    updateToastOverlayOffset()
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateToastOverlayOffset)
    ro?.observe(el)
    // 下から開く Drawer の面の高さの変化（入力による伸縮、ソフトウェアキーボード）も反映する
    const surface = el.closest<HTMLElement>("[data-slot=drawer-popup]")
    if (surface) ro?.observe(surface)
    // Toast の増減で、上限を計算し直す
    const toaster = document.querySelector<HTMLElement>("[data-slot=toaster]")
    if (surface && toaster) ro?.observe(toaster)
    window.addEventListener("resize", updateToastOverlayOffset)
    return () => {
      ro?.disconnect()
      window.removeEventListener("resize", updateToastOverlayOffset)
      el.removeAttribute(TOAST_OFFSET_ATTR)
      updateToastOverlayOffset()
    }
  }, [ref, sideOf])
}

function mergeRefs<T>(...refs: (React.Ref<T> | undefined)[]) {
  return (value: T | null) => {
    for (const r of refs) {
      if (typeof r === "function") r(value)
      else if (r) (r as React.RefObject<T | null>).current = value
    }
  }
}

function DrawerTitle({ className, ...props }: DrawerPrimitive.Title.Props) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn("text-heading text-foreground [word-break:auto-phrase]", className)}
      {...props}
    />
  )
}

function DrawerDescription({ className, ...props }: DrawerPrimitive.Description.Props) {
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={cn("text-ui text-muted-foreground [word-break:auto-phrase]", className)}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHandle,
  DrawerHeader,
  DrawerOverlay,
  DrawerPortal,
  DrawerTitle,
  DrawerTrigger,
}
