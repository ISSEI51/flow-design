"use client"

import type * as React from "react"
import { createContext, useContext, useEffect, useMemo, useState } from "react"
import { Toast as ToastPrimitive } from "@base-ui/react/toast"
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ClosedLayer } from "@/lib/closed-layer"
import { PressOrigin } from "@/lib/press-origin"
import { useSurface, type SurfaceProps } from "@/lib/surface"
import { cn } from "@/lib/utils"

// Flow Design Toast
// shadcn/ui は Sonner（sonner、next-themes）を推奨しているが、Flow Design は Base UI の Toast を使う。
// 追加の依存パッケージがなく、ホバーとフォーカスでのタイマー停止、F6 による移動、
// 読み上げの優先度、id による重複の統合を Base UI が提供するため。
// 定義は docs/web/components/toast.md を参照。

type ToastVariant = "neutral" | "success" | "info" | "warning" | "destructive"

// 種類ごとの表示時間（ms）。0 は自動で消さない。
const TOAST_TIMEOUT: Record<ToastVariant, number> = {
  neutral: 5000,
  success: 4000,
  info: 5000,
  warning: 6000,
  destructive: 0,
}

const icons = {
  neutral: { Icon: Info, className: "text-muted-foreground" },
  success: { Icon: CircleCheck, className: "text-success" },
  info: { Icon: Info, className: "text-info" },
  warning: { Icon: TriangleAlert, className: "text-warning" },
  destructive: { Icon: CircleAlert, className: "text-destructive" },
} as const

const TOAST_LIMIT = 3
const LimitContext = createContext(TOAST_LIMIT)

// アプリ全体を囲む。同時に表示する通知は limit 件まで。
// Base UI は limit を超えた古い通知を隠す（data-limited、inert）。隠れた通知は、表示中の通知が閉じると再び表示される。
function ToastProvider({ limit = TOAST_LIMIT, ...props }: ToastPrimitive.Provider.Props) {
  return (
    <LimitContext.Provider value={limit}>
      <ToastPrimitive.Provider limit={limit} {...props} />
    </LimitContext.Provider>
  )
}

// 通知を表示する場所。デスクトップは右下、モバイルは下中央。
// 画面下に固定の操作がある場合は、--toast-offset-bottom でその高さだけ上げる。
// 下から開く Drawer と、下・左右の Sheet の Footer の表示中は、Footer が --toast-offset-overlay を設定する（大きい方を使う）。
// 優先度 high（失敗）の通知は、Base UI が読み上げ用の領域で知らせ、F6 で通知の領域へ移動するまで
// 見た目の通知を支援技術から隠す。重複して読み上げないため。
// 通知の並びが覆う高さを --toast-stack-height に設定する（useToastStackHeight）。
function Toaster({ className, "aria-label": label = "通知", closeLabel = "通知を閉じる", ref, surface, ...props }: ToastPrimitive.Viewport.Props & { closeLabel?: string } & SurfaceProps) {
  const { toasts } = ToastPrimitive.useToastManager()
  // Viewport は Portal の要素ができた後に DOM に入る（最初の描画では、まだない）。state に持ち、入った時点で高さを求め直す
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const viewportRef = useMemo(() => mergeRefs<HTMLDivElement>(setViewport, ref), [ref])
  useToastStackHeight(viewport, toasts)
  return (
    <ToastPrimitive.Portal>
      {/* 通知の増減で、「元に戻す」と閉じるボタンが、別の通知のボタンの位置に来る */}
      <PressOrigin records={["data-toast-id"]} />
      <ToastPrimitive.Viewport
        ref={viewportRef}
        data-slot="toaster"
        aria-label={label}
        className={cn(
          "fixed inset-x-4 z-50 mx-auto outline-none sm:inset-x-auto sm:right-6 sm:w-90",
          "bottom-[calc(1rem+env(safe-area-inset-bottom)+max(var(--toast-offset-bottom,0px),var(--toast-offset-overlay,0px)))]",
          "sm:bottom-[calc(1.5rem+env(safe-area-inset-bottom)+max(var(--toast-offset-bottom,0px),var(--toast-offset-overlay,0px)))]",
          className
        )}
        {...props}
      >
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} closeLabel={closeLabel} surface={surface} />
        ))}
      </ToastPrimitive.Viewport>
    </ToastPrimitive.Portal>
  )
}

// ---------------------------------------------------------------- フォーカスした要素を通知の下に隠さない
// 狭い画面（40rem 未満。通知の並びが画面の幅いっぱいに広がる）で、通知の並びが覆う高さ（画面の下端から最も上の通知の上端まで。
// 間隔の 0.5rem を加える）を、<html> の --toast-stack-height に設定する。通知がない間と、40rem 以上の画面では設定しない。
// キーボードで移動したフォーカスと、scrollIntoView で表示した要素は、ブラウザーがスクロールの領域の scroll-padding-bottom の
// 分だけ上へスクロールする（WCAG 2.2 の 2.4.11 Focus Not Obscured (Minimum)）。
// - スクロールの領域ごとの値は --toast-scroll-padding。foundation（theme.css）が <html> に --toast-stack-height を設定し、
//   文書の scroll-padding-bottom に使う。AppShellMain は、main の下端から画面の下端までの高さを引いた値を自分に設定する
//   （app-shell.tsx）。MinimalShell の main は <html> の値を使う。固定した FormActions は、自分の高さとの大きい方を使う
//   （form-layout.tsx）。scroll-padding は配置を変えない。
// - 40rem 以上では、通知は右下の列だけを覆う。scroll-padding は全幅に効くため、設定すると、通知に覆われていない左の入力欄でも、
//   文字を入力するとブラウザーが文書をスクロールした（1280×900 と 640×360 で 183px。PR #103 の independent review）。
//   利用者が起こしていない動きになるため、設定しない。右の列に重なる要素は、通知に重なり、隠れることがある。
// - 高さは、動きの途中の見た目ではなく、Base UI が設定する最終の位置（--toast-offset-y、--toast-index）と通知の高さから求める。
// - 表示上限で隠れた通知（data-limited）と、閉じる動きの間の通知（data-ending-style）は数えない。
// - 上限は画面の高さ − 4rem（フォーカスした要素を置く領域を残す）。
// - Toaster ごとの値は、その Toaster の Viewport の data-stack-height に置き、DOM のすべての Toaster の値の最大を設定する。
//   Toaster が 2 つ以上ある場合（ToastProvider の入れ子、このファイルの 2 つ目の module instance（別に bundle したアプリ、
//   monorepo の別の package のコピー））も、すべての Toaster が同じ値を求めるため、互いに書き換え続けない。値を module の中に
//   持つと、module instance ごとに値が分かれ、<html> の style を互いに書き換えて、ページが応答しなくなった（PR #103 の
//   independent review）。
// - 通知の追加と削除、通知の高さ（Base UI が測って toasts を更新する）、画面の大きさ、<html> の style（--toast-offset-bottom、
//   --toast-offset-overlay）の変化で更新する。通知に ResizeObserver を付けない。付けると、ブラウザーが
//   "ResizeObserver loop completed with undelivered notifications" を出した（2026-12-17 のローカルの検品。全 project）。
//   Base UI の ToastContent の ResizeObserver の callback が flushSync で描画し、この effect がその中で再実行されて、
//   content より浅い通知を observe したためと推測している。
const STACK_HEIGHT_VAR = "--toast-stack-height"
const STACK_HEIGHT_ATTR = "data-stack-height"
// Toaster の class（上の sm:inset-x-auto、sm:right-6、sm:w-90）の sm: の breakpoint と同じ値にする（Tailwind の既定は 40rem）。
// sheet.tsx と drawer.tsx の updateToastOverlayOffset の (min-width: 40rem) も同じ値にする（toast.md）。
const WIDE_QUERY = "(min-width: 40rem)"

function publishStackHeight() {
  const root = document.documentElement
  let max = 0
  for (const el of document.querySelectorAll(`[data-slot=toaster][${STACK_HEIGHT_ATTR}]`))
    max = Math.max(max, parseFloat(el.getAttribute(STACK_HEIGHT_ATTR) ?? "") || 0)
  const value = max > 0 ? `${max}px` : ""
  if (root.style.getPropertyValue(STACK_HEIGHT_VAR) === value) return
  if (value) root.style.setProperty(STACK_HEIGHT_VAR, value)
  else root.style.removeProperty(STACK_HEIGHT_VAR)
}

function useToastStackHeight(viewport: HTMLElement | null, toasts: readonly ToastPrimitive.Root.ToastObject[]) {
  useEffect(() => {
    if (!viewport) return
    const root = document.documentElement
    const update = () => {
      const shown = [...viewport.querySelectorAll<HTMLElement>("[data-slot=toast]:not([data-limited]):not([data-ending-style])")]
      let height = 0
      if (shown.length > 0 && !window.matchMedia(WIDE_QUERY).matches) {
        const rem = parseFloat(getComputedStyle(root).fontSize) || 16
        const gap = 0.5 * rem
        const num = (el: HTMLElement, name: string) => parseFloat(el.style.getPropertyValue(name)) || 0
        let stack = 0
        for (const el of shown) stack = Math.max(stack, num(el, "--toast-offset-y") + num(el, "--toast-index") * gap + el.offsetHeight)
        const screen = root.clientHeight
        const bottom = screen - viewport.getBoundingClientRect().bottom
        height = Math.max(0, Math.min(Math.ceil(bottom + stack + gap), Math.floor(screen - 4 * rem)))
      }
      if (height > 0) viewport.setAttribute(STACK_HEIGHT_ATTR, String(height))
      else viewport.removeAttribute(STACK_HEIGHT_ATTR)
      publishStackHeight()
    }
    update()
    const offsets = new MutationObserver(update)
    offsets.observe(root, { attributes: true, attributeFilter: ["style"] })
    window.addEventListener("resize", update)
    return () => {
      offsets.disconnect()
      window.removeEventListener("resize", update)
    }
  }, [viewport, toasts])
  // Toaster を外すとき（Viewport が変わるとき）は、その Viewport の値を外して、残りの Toaster の最大を設定し直す
  useEffect(() => {
    if (!viewport) return
    return () => {
      viewport.removeAttribute(STACK_HEIGHT_ATTR)
      publishStackHeight()
    }
  }, [viewport])
}

// 複数の ref を 1 つの callback ref にまとめる。React 19 の callback ref が返す cleanup の関数は、外すときに呼ぶ
// （cleanup を返さない ref は null で呼び、object の ref は null にする）。
function mergeRefs<T>(...refs: (React.Ref<T> | undefined)[]): React.RefCallback<T> {
  return (value: T | null) => {
    const cleanups: (() => void)[] = []
    for (const r of refs) {
      if (typeof r === "function") {
        const cleanup = r(value)
        cleanups.push(typeof cleanup === "function" ? cleanup : () => r(null))
      } else if (r) {
        const object = r as React.RefObject<T | null>
        object.current = value
        cleanups.push(() => {
          object.current = null
        })
      }
    }
    return () => {
      for (const cleanup of cleanups) cleanup()
    }
  }
}

// ポインターで押しても、通知（本体、閉じるボタン、操作のボタン）にフォーカスを移さない。
// モーダル（Dialog、Alert Dialog など）の表示中に通知を押すと、フォーカスがモーダルの外の通知に移り、
// 通知が消えると <body> に落ちる。次の Tab で、背後の支援技術から隠れた要素（入れ子の Dialog など）へ移っていた。
// mousedown の既定の動作（フォーカスの移動）だけを止めるため、click、Base UI のスワイプ（pointer イベント）、
// キーボードでの操作（F6 で通知の領域へ移り、Tab と Enter で押す）は変わらない。
// 説明（description）に置いた入力欄などは、押してフォーカスを移せるように除く。
const keepFocus = (event: React.MouseEvent) => {
  if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return
  event.preventDefault()
}

function ToastItem({ toast, closeLabel, surface }: { toast: ToastPrimitive.Root.ToastObject; closeLabel: string } & SurfaceProps) {
  const variant = (toast.type as ToastVariant) ?? "neutral"
  const { Icon, className } = icons[variant] ?? icons.neutral
  return (
    <ToastPrimitive.Root
      toast={toast}
      data-slot="toast"
      data-toast-id={toast.id}
      data-surface={useSurface("menu", surface)}
      data-variant={variant}
      onMouseDown={keepFocus}
      className={cn(
        "absolute inset-x-0 bottom-0 rounded-md border border-border bg-background text-ui text-foreground shadow-popover select-none",
        // 通知を縦に重ねずに並べる。新しい通知が下に来る。
        "[transform:translateY(calc(var(--toast-offset-y)*-1-var(--toast-index)*0.5rem))]",
        "transition-opacity duration-(--duration-normal) ease-standard motion-safe:transition-[opacity,transform]",
        "data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:ease-exit",
        "data-limited:pointer-events-none data-limited:opacity-0",
        "focus-visible:focus-ring"
      )}
    >
      <ClosedLayer />
      <ToastPrimitive.Content className="flex items-start gap-3 p-4">
        <Icon aria-hidden="true" className={cn("mt-px size-5 shrink-0", className)} />
        <div className="flex min-w-0 flex-1 flex-col gap-1 [word-break:auto-phrase]">
          <ToastPrimitive.Title data-slot="toast-title" className="font-medium" />
          <ToastPrimitive.Description data-slot="toast-description" className="text-muted-foreground" />
          {toast.actionProps && (
            <div className="mt-2">
              <ToastPrimitive.Action render={<Button size="sm" variant="secondary" />} />
            </div>
          )}
        </div>
        <ToastPrimitive.Close
          data-slot="toast-close"
          aria-label={closeLabel}
          render={<Button size="icon-xs" variant="ghost" aria-label={closeLabel} />}
        >
          <X />
        </ToastPrimitive.Close>
      </ToastPrimitive.Content>
    </ToastPrimitive.Root>
  )
}

type ToastOptions = {
  variant?: ToastVariant
  title: React.ReactNode
  description?: React.ReactNode
  /** 同じ id の通知は、新しく増やさずに内容を更新する。重複と大量の通知をまとめるのに使う。 */
  id?: string
  /** 表示時間（ms）。省略すると種類ごとの既定値。操作がある場合は自動で消さない。 */
  timeout?: number
  action?: { label: string; onClick: () => void }
}

// 自動で消えない通知（失敗、操作つき）。表示上限によって隠さないように扱う。
const isPersistent = (t: ToastPrimitive.Root.ToastObject) => t.timeout === 0

let sequence = 0

// 通知を出す。shadcn/ui の toast() に相当する。
// 表示上限（3 件）に達しているときは、次の順で扱う。
// - 自動で消える通知（成功など）があれば、そのうち最も古いものを閉じて、新しい通知を表示する。
// - すべてが自動で消えない通知で、新しい通知が自動で消える通知なら、新しい通知は表示しない（undefined を返す）。
//   失敗や操作つきの通知を、成功の通知で隠さないため。結果は画面にも示す（docs/web/components/toast.md）。
// - 新しい通知も自動で消えない通知なら、Base UI が最も古い通知を一時的に隠す。表示中の通知が閉じると再び表示される。
function useToast() {
  const manager = ToastPrimitive.useToastManager()
  const limit = useContext(LimitContext)
  const toast = ({ variant = "neutral", title, description, id, timeout, action }: ToastOptions) => {
    const effectiveTimeout = timeout ?? (action ? 0 : TOAST_TIMEOUT[variant])
    const visible = manager.toasts.filter((t) => t.transitionStatus !== "ending" && !t.limited)
    const updating = id !== undefined && visible.some((t) => t.id === id)
    if (!updating && visible.length >= limit) {
      // toasts は新しい順。最も古い自動で消える通知を探す
      const oldestTransient = [...visible].reverse().find((t) => !isPersistent(t))
      if (oldestTransient) manager.close(oldestTransient.id)
      else if (effectiveTimeout !== 0) return undefined
    }
    const toastId = id ?? `flow-toast-${++sequence}`
    return manager.add({
      id: toastId,
      title,
      description,
      type: variant,
      timeout: effectiveTimeout,
      // 失敗は即時に読み上げ、それ以外は他の読み上げを妨げない。
      priority: variant === "destructive" ? "high" : "low",
      // 操作をしたら、その通知を閉じる。
      actionProps: action
        ? {
            children: action.label,
            onClick: () => {
              action.onClick()
              manager.close(toastId)
            },
          }
        : undefined,
    })
  }
  return { toast, dismiss: manager.close, toasts: manager.toasts }
}

export { TOAST_LIMIT, TOAST_TIMEOUT, ToastProvider, Toaster, useToast }
export type { ToastOptions, ToastVariant }
