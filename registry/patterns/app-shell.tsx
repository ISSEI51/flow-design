"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"

import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { cn } from "@/lib/utils"

// Flow Design App Shell（Patterns / App Structure）
// 製品の画面全体の骨組み。Sidebar Shell を標準とし、Header Shell、Hybrid Shell、Minimal Shell も同じ部品で組み立てる。
// 定義と判断基準は docs/web/patterns/app-shell.md を参照。
//
// この部品が持つもの
// - 画面の高さ（100dvh）とスクロールの領域。ページ全体（document）はスクロールさせず、<main> だけを縦にスクロールさせる。
//   Sidebar（SidebarContent）は Sidebar の中で独立してスクロールする。
// - メインコンテンツへのスキップリンク（最初にフォーカスが移る要素）。
// - ページを移動した後のフォーカスとスクロールの位置（pageKey が変わったとき）。
//   フォーカスを移した h1 を、製品が別の h1 に置き換えた場合（読み込み中の表示から、読み込みの後の表示へ）は、置き換えた後の h1 へ移す。
// - 内容の変化と置き換え（読み込みの完了など）の間の、見ている位置の維持（WebKit だけ。useStableScroll）。
// - Safe Area の余白（--app-safe-top などの CSS 変数。既定は env(safe-area-inset-*)）。
//
// Sidebar を置かない構成（Header Shell、Bottom Navigation の例）では、keyboardShortcut={false} を渡す。
// 既定のままでは、開く対象のない Ctrl / ⌘ + B を受け取り、ブラウザの既定の操作（ブックマークの表示など）を止める。
//
// この部品が持たないもの（製品の責務）
// - ルーティング、現在地の判定、認証、権限、データの取得。pageKey と、ナビゲーションの項目は製品が渡す。
// - Sidebar の開閉の状態の保存（sidebarOpen と onSidebarOpenChange で受け取り、製品の方法で保存する）。
// - 戻る・進むでのスクロールの復元（useAppShell().mainRef で <main> を受け取り、製品のルーターで行う）。
// - viewport の meta の viewport-fit=cover（Safe Area の値を使うために製品の HTML で指定する）。

type AppShellContextValue = {
  /** <main> の id。スキップリンクの移動先 */
  mainId: string
  /** スクロールの領域（<main>）。スクロールの復元など、製品の処理で使う */
  mainRef: React.RefObject<HTMLElement | null>
  /** <main> にフォーカスを移す（スキップリンク） */
  focusMain: () => void
  /**
   * 遅れて表示したページの見出し（h1）にフォーカスを移す。製品が見出しを表示した後で呼ぶ。
   * 移すのは、直前のページの移動で h1 がなく（h1 が inert の中にある場合を含む）main にフォーカスし、その後もフォーカスが main にある場合だけ
   * （フォーカスを移した h1 を製品が取り除き、置き換えた後の表示に h1 がなく main へ移した場合を含む）。
   * 最初の表示、focusOnNavigate が "heading" 以外の移動、利用者がフォーカスを移した後では移さない。
   * 移した場合は true を返す
   */
  focusHeading: () => boolean
  /** AppShellMain が使う。移動の後に h1 がなく main にフォーカスしたことの印 */
  pendingHeading: React.RefObject<boolean>
  /** AppShellMain が使う。この部品がフォーカスを移した h1（移動の後と focusHeading）。フォーカスがほかへ移ったら null */
  focusedHeading: React.RefObject<HTMLElement | null>
}

const AppShellContext = React.createContext<AppShellContextValue | null>(null)

function useAppShell() {
  const context = React.useContext(AppShellContext)
  if (!context) throw new Error("useAppShell must be used within an AppShell.")
  return context
}

// 内容を置き換えたときに、見ている位置が動かないようにする（WebKit）。
// WebKit は、Container Query の基準の要素（PageLayout の @container/page など）の中に新しく入った内容を、一度除いた高さでレイアウトし、
// その後に中身を描画する。この一時的なレイアウトによって、次の 2 つが起きる。
// 1. スクロールできる範囲が短くなり、位置がその範囲に切り詰められる（読み込みが終わると、先頭や途中まで戻る）。
// 2. 見ていた要素が取り除かれた場合に、位置の調整（overflow-anchor）の基準を一時的なレイアウトの中で選び直し、中身が入ると先へ大きく進む。
// そのため、位置を失うブラウザだけで（losesScrollPosition）、main をスクロールした時点から次を行う。
// 1. 見ている範囲の下端までの高さを持つ、見えない要素（position: absolute）を main に置き、範囲がそれより短くならないようにする。
//    高さは内容の高さを超えないため、通常のスクロールの範囲は変わらない。
// 2. main の overflow-anchor を none にし、代わりに、見えていた要素のうち残っている最初のものが動かないように、描画の前に位置を合わせる。
//    先頭にいる場合、製品や利用者が位置を変えた場合、並べ替えの場合、製品が main に overflow-anchor: none を指定した場合は合わせない。
let losesScroll: boolean | undefined

function losesScrollPosition() {
  if (losesScroll !== undefined) return losesScroll
  const scroller = document.createElement("div")
  scroller.setAttribute("aria-hidden", "true")
  scroller.style.cssText = "position:fixed;top:0;left:0;width:10px;height:10px;overflow:auto;visibility:hidden;pointer-events:none"
  const content = () => {
    const container = document.createElement("div")
    container.style.containerType = "inline-size"
    container.appendChild(document.createElement("div")).style.height = "100px"
    return container
  }
  scroller.appendChild(content())
  document.body.appendChild(scroller)
  scroller.scrollTop = 20
  // スクロールできない（レイアウトされていない）場合は確かめられないため、結果を残さない
  if (scroller.scrollTop > 0) {
    scroller.replaceChildren(content())
    losesScroll = scroller.scrollTop < 20
  }
  scroller.remove()
  return losesScroll ?? false
}

type ScrollAnchor = { element: HTMLElement; offset: number }

/** main の内容の先頭からの距離。transform（表示のアニメーション）とスクロールの位置を含まない */
function offsetWithin(main: HTMLElement, element: HTMLElement) {
  let offset = 0
  for (let node: HTMLElement | null = element; node && node !== main; node = node.offsetParent as HTMLElement | null) offset += node.offsetTop
  return offset
}

/**
 * 見えている末端の要素。文か入力欄を先に、その中では上端が見えているものを先に、文書の順に返す。
 * 文のない要素（Skeleton など）は、続く読み込みで取り除かれることが多いため最後にする
 */
function visibleAnchors(main: HTMLElement): ScrollAnchor[] {
  const view = main.getBoundingClientRect()
  const whole: ScrollAnchor[] = []
  const cut: ScrollAnchor[] = []
  const empty: ScrollAnchor[] = []
  const visit = (parent: Element) => {
    for (const child of parent.children) {
      if (!("offsetTop" in child)) continue // SVG の中は基準にしない
      const element = child as HTMLElement
      const rect = element.getBoundingClientRect()
      const boxless = rect.width === 0 && rect.height === 0
      const outside = rect.bottom <= view.top || rect.top >= view.bottom
      // 高さを固定した要素からはみ出した内容は、要素が範囲の外でも見えていることがある
      if (!boxless && outside && element.scrollHeight <= element.offsetHeight) continue
      const style = getComputedStyle(element)
      if (style.position === "absolute" || style.position === "fixed" || style.position === "sticky") continue
      if (style.getPropertyValue("overflow-anchor") === "none" || (boxless && style.display !== "contents")) continue
      // 場所だけを確保している見えない要素（更新中の表示など）は基準にしない
      if (style.opacity === "0") continue
      const count = whole.length + cut.length + empty.length
      visit(element)
      if (boxless || outside || style.visibility !== "visible" || whole.length + cut.length + empty.length > count) continue
      const filled = element.textContent !== "" || element.matches("input, select, textarea")
      ;(!filled ? empty : rect.top >= view.top ? whole : cut).push({ element, offset: offsetWithin(main, element) })
    }
  }
  visit(main)
  return [...whole, ...cut, ...empty]
}

function useStableScroll(ref: React.RefObject<HTMLElement | null>) {
  React.useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === "undefined") return
    let range: HTMLElement | null = null
    let top = 0
    let anchors: ScrollAnchor[] = []
    let adjusts = true

    const remember = () => {
      top = el.scrollTop
      anchors = adjusts && top > 0 ? visibleAnchors(el) : []
    }
    // 範囲を、見ている範囲の下端に合わせる。端を越えて引いている間（ラバーバンド）は scrollTop が範囲を超えるため、内容の高さまでにする。
    // 内容が短くなった可能性がある場合は、いったん外してレイアウトする（位置はブラウザが新しい範囲に収める）
    const hold = (position?: number) => {
      if (!range) return
      if (el.scrollHeight <= range.offsetHeight + 1) range.style.height = "0px"
      if (position !== undefined) el.scrollTop = position
      const height = el.scrollTop > 0 ? `${Math.min(el.scrollTop + el.clientHeight, el.scrollHeight)}px` : "0px"
      if (range.style.height !== height) range.style.height = height
    }
    // 内容か大きさが変わった（描画の前）
    const settle = () => {
      const kept = top > 0 && el.scrollTop === top ? anchors.find(({ element }) => element.isConnected && element.getClientRects().length > 0) : undefined
      const moved = kept ? offsetWithin(el, kept.element) - kept.offset : 0
      hold(moved ? top + moved : undefined)
      remember()
    }

    const size = new ResizeObserver(settle)
    // 大きさは、main とその子で確かめる。display: contents の要素は大きさを持たないため、その中の要素で確かめる
    const observeSizes = () => {
      size.disconnect()
      size.observe(el)
      const visit = (parent: Element) => {
        for (const child of parent.children) {
          if (child === range) continue
          if (getComputedStyle(child).display === "contents") visit(child)
          else size.observe(child)
        }
      }
      visit(el)
    }
    const content = new MutationObserver((records) => {
      const changes = records.filter((record) => record.target !== range && record.target !== el)
      const direct = records.some((record) => record.type === "childList" && (record.target === el || getComputedStyle(record.target as Element).display === "contents"))
      if (!changes.length && !direct) return
      if (direct) observeSizes()
      // 取り除いて入れ直した要素がある（並べ替え）：どの要素も基準にしない
      const reordered = records.some((record) => [...record.removedNodes].some((node) => node.isConnected && anchors.some(({ element }) => node.contains(element))))
      if (reordered) anchors = []
      settle()
    })

    const onScroll = () => {
      if (!range) {
        if (el.scrollTop <= 0) return
        if (!losesScrollPosition()) {
          if (losesScroll === false) el.removeEventListener("scroll", onScroll)
          return
        }
        adjusts = getComputedStyle(el).getPropertyValue("overflow-anchor") !== "none"
        el.style.setProperty("overflow-anchor", "none")
        range = document.createElement("div")
        range.setAttribute("aria-hidden", "true")
        range.dataset.slot = "app-shell-scroll-range"
        range.style.cssText = "position:absolute;top:0;left:0;width:1px;height:0;visibility:hidden;pointer-events:none"
        el.prepend(range)
        observeSizes()
        content.observe(el, { subtree: true, childList: true, characterData: true, attributes: true })
      }
      hold()
      remember()
    }
    el.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      el.removeEventListener("scroll", onScroll)
      content.disconnect()
      size.disconnect()
      if (!range) return
      range.remove()
      el.style.removeProperty("overflow-anchor")
    }
  }, [ref])
}

// Safe Area の値。製品が env() 以外の値（検品での擬似的な値など）を使う場合は、これらの変数を上書きする。
const safeAreaVars =
  "[--app-safe-top:env(safe-area-inset-top,0px)] [--app-safe-right:env(safe-area-inset-right,0px)] [--app-safe-bottom:env(safe-area-inset-bottom,0px)] [--app-safe-left:env(safe-area-inset-left,0px)]"

function AppShell({
  sidebarOpen,
  defaultSidebarOpen = true,
  onSidebarOpenChange,
  keyboardShortcut,
  skipLinkLabel = "メインコンテンツへ移動",
  mainId: mainIdProp,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "dir"> & {
  /** Sidebar の展開の状態（制御する場合） */
  sidebarOpen?: boolean
  defaultSidebarOpen?: boolean
  onSidebarOpenChange?: (open: boolean) => void
  /** Sidebar を開閉するキー（Ctrl / ⌘ と組み合わせる）。false で無効にする */
  keyboardShortcut?: string | false
  /** スキップリンクの文言 */
  skipLinkLabel?: string
  /** <main> の id。省略すると自動で付ける */
  mainId?: string
}) {
  const generatedId = React.useId()
  const mainId = mainIdProp ?? `app-main-${generatedId.replace(/[^a-zA-Z0-9_-]/g, "")}`
  const mainRef = React.useRef<HTMLElement | null>(null)
  const focusMain = React.useCallback(() => {
    const main = mainRef.current
    if (!main) return
    main.focus({ preventScroll: true })
  }, [])
  const pendingHeading = React.useRef(false)
  const focusedHeading = React.useRef<HTMLElement | null>(null)
  const focusHeading = React.useCallback(() => {
    const main = mainRef.current
    // 移動の後に main へフォーカスし、そのまま main にある場合だけ移す。利用者の操作の位置を奪わない。
    if (!main || !pendingHeading.current || document.activeElement !== main) return false
    const heading = focusTargetIn(main, "heading")
    if (!heading || heading === main) return false
    pendingHeading.current = false
    heading.focus({ preventScroll: true })
    focusedHeading.current = heading
    return true
  }, [])
  const value = React.useMemo(
    () => ({ mainId, mainRef, focusMain, focusHeading, pendingHeading, focusedHeading }),
    [mainId, focusMain, focusHeading]
  )

  return (
    <AppShellContext.Provider value={value}>
      <SidebarProvider
        // data-slot は SidebarProvider の sidebar-wrapper を残す（キーボードの操作が参照する）。
        data-app-shell=""
        open={sidebarOpen}
        defaultOpen={defaultSidebarOpen}
        onOpenChange={onSidebarOpenChange}
        keyboardShortcut={keyboardShortcut}
        // 画面の高さに固定し、document をスクロールさせない。dvh はモバイルのブラウザの表示領域の変化に追従する。
        className={cn("group/app-shell relative h-dvh min-h-0 overflow-hidden bg-background", safeAreaVars, className)}
        {...props}
      >
        <a
          href={`#${mainId}`}
          data-slot="app-shell-skip-link"
          onClick={(event) => {
            // ハッシュによるルーティングを使う製品でも URL を変えずに移動する。
            event.preventDefault()
            focusMain()
          }}
          className={cn(
            "sr-only focus:not-sr-only focus:fixed focus:top-[calc(var(--app-safe-top)+0.5rem)] focus:left-[calc(var(--app-safe-left)+0.5rem)] focus:z-50",
            "focus:inline-flex focus:min-h-control focus:items-center focus:rounded-lg focus:bg-background focus:px-5",
            "focus:text-ui focus:font-medium focus:text-foreground focus:shadow-popover focus-visible:focus-ring"
          )}
        >
          {skipLinkLabel}
        </a>
        {children}
      </SidebarProvider>
    </AppShellContext.Provider>
  )
}

// Sidebar の右側の列。上から AppShellHeader（必要な場合だけ）、AppShellMain、BottomNav（必要な場合だけ）を置く。
function AppShellBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <SidebarInset
      render={<div />}
      data-app-shell-body=""
      className={cn("h-full min-h-0 overflow-hidden", className)}
      {...props}
    />
  )
}

// グローバルヘッダー。全画面で共通の操作（検索、お知らせ、機能群の切り替えなど）がある場合と、
// モバイルでメニューを開くボタンを置く場合だけ使う。デスクトップで不要な場合は className="md:hidden" にする。
function AppShellHeader({ className, render, ...props }: useRender.ComponentProps<"header">) {
  return useRender({
    defaultTagName: "header",
    props: mergeProps<"header">(
      {
        className: cn(
          "flex min-h-16 shrink-0 items-center gap-2 bg-background",
          "pt-(--app-safe-top) pr-[max(1rem,var(--app-safe-right))] pl-[max(1rem,var(--app-safe-left))]",
          "md:pr-[max(1.5rem,var(--app-safe-right))] md:pl-[max(1.5rem,var(--app-safe-left))]",
          className
        ),
      },
      props
    ),
    render,
    state: { slot: "app-shell-header" },
  })
}

type FocusTarget = "heading" | "main" | false

// 移動の後に main の先頭へ戻す処理と、フォーカスの移動の関係
// - scrollOnNavigate="top"：移動の描画の直後（effect）に main を先頭へ戻す。
// - scrollOnNavigate={false}：スクロールの位置を変えない。製品が位置を復元する。AppShellMain はスクロールの位置に触れないため、
//   製品の復元の処理が AppShellMain の effect の前でも後でもよい。
// - フォーカスは preventScroll で移すため、製品が復元したスクロールの位置を変えない。
// - 短い間に続けて移動した場合は、前の移動のフォーカスの処理を取り消し、最後のページにだけ移す。

// 移動先のページの見出し（h1）。なければ <main>。
// inert の中の h1（製品が、読み込み中のページを押せない状態にしている）はフォーカスを受けないため、h1 がない場合と同じに扱う。
// main にフォーカスし、製品が inert を外した後に focusHeading で移す
function focusTargetIn(main: HTMLElement, target: FocusTarget) {
  if (target === false) return null
  if (target === "heading") {
    const heading = main.querySelector<HTMLElement>("h1")
    if (heading && !heading.closest("[inert]")) {
      if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1")
      return heading
    }
  }
  return main
}

// Sidebar のモバイルの Sheet が閉じ終わる（Base UI がフォーカスを開いたボタンに戻す）のを待つ。
function afterMobileMenuClosed(callback: () => void) {
  let frame = 0
  let count = 0
  const check = () => {
    // 閉じる動きは --duration-slow（240ms）。動きを減らす設定では 0ms。上限を超えたら待たずに移す。
    if (document.querySelector("[data-slot=sidebar][data-mobile=true]") && count++ < 120) {
      frame = requestAnimationFrame(check)
      return
    }
    callback()
  }
  frame = requestAnimationFrame(check)
  return () => cancelAnimationFrame(frame)
}

// 主要な内容の領域（<main>）。縦のスクロールはこの要素で行う。
// main のスクロールの余白のうち、通知（Toast）の並びの分（AppShellMain が設定する）
const TOAST_SCROLL_PADDING = "--toast-scroll-padding"

function AppShellMain({
  pageKey,
  focusOnNavigate = "heading",
  scrollOnNavigate = "top",
  className,
  ...props
}: React.ComponentProps<"main"> & {
  /** 現在のページを表す値（パスなど）。変わったときに、スクロールの位置とフォーカスを移動先のページに合わせる */
  pageKey?: string
  /**
   * 移動の後にフォーカスを移す先。heading はページの h1（なければ <main>）。main は <main>。false は移さない。
   * h1 を探すのは移動の描画の後（モバイルのメニューを閉じた後）の 1 回だけ。遅れて表示する見出しは useAppShell().focusHeading で移す。
   * 移した h1 を製品が置き換え、フォーカスが失われた（body に移った）場合は、置き換えた後の h1 へ移す
   */
  focusOnNavigate?: FocusTarget
  /** 移動の後のスクロール。top は先頭に戻す。false は製品が復元する */
  scrollOnNavigate?: "top" | false
}) {
  const { mainId, mainRef, pendingHeading, focusedHeading } = useAppShell()
  useStableScroll(mainRef)
  const previousKey = React.useRef(pageKey)
  // 設定は最新の値を読む。effect は pageKey の変化だけで動かし、待っている間に設定が変わってもフォーカスの処理を取り消さない。
  const options = React.useRef({ focusOnNavigate, scrollOnNavigate })
  options.current = { focusOnNavigate, scrollOnNavigate }

  React.useEffect(() => {
    // 最初の表示ではフォーカスを動かさない（ブラウザの既定の位置から操作を始める）。
    if (previousKey.current === pageKey) return
    previousKey.current = pageKey
    pendingHeading.current = false
    const main = mainRef.current
    if (!main) return
    if (options.current.scrollOnNavigate === "top") main.scrollTo({ top: 0, left: 0 })
    // 移動の後、フォーカスを移す前に、利用者が移動先のページの要素にフォーカスした（入力欄を押した、など）場合は、
    // フォーカスを移さない（遅れて動く処理が、操作中の要素からフォーカスを奪わない）。
    // main の外へのフォーカス（モバイルのメニューを閉じたときの、メニューのボタンへの復帰など）は対象にしない
    let moved = false
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && event.target !== main && main.contains(event.target)) moved = true
    }
    document.addEventListener("focusin", onFocusIn)
    // 続けて移動した場合は、cleanup で前の移動の処理を取り消す
    const cancel = afterMobileMenuClosed(() => {
      document.removeEventListener("focusin", onFocusIn)
      if (moved) return
      const target = options.current.focusOnNavigate
      const el = focusTargetIn(main, target)
      el?.focus({ preventScroll: true })
      // h1 を探したが、なかったため main にフォーカスした：遅れて表示する見出しを focusHeading で移せるようにする
      pendingHeading.current = target === "heading" && el === main
      focusedHeading.current = el && el !== main ? el : null
    })
    return () => {
      document.removeEventListener("focusin", onFocusIn)
      cancel()
    }
  }, [pageKey, mainRef, pendingHeading, focusedHeading])

  // 移動の描画の commit の中で、前のページの h1 の記録を消す。前のページの h1 がなくなったことを、下の監視が
  // 「製品が h1 を置き換えた」と扱わないようにする（移動の後のフォーカスは、上の effect が移す）。
  // layout effect は commit の中で動き、MutationObserver の通知（その後の microtask）より先に終わる
  const committedKey = React.useRef(pageKey)
  React.useLayoutEffect(() => {
    if (committedKey.current === pageKey) return
    committedKey.current = pageKey
    focusedHeading.current = null
  }, [pageKey, focusedHeading])

  // フォーカスを移した h1 を、製品が別の要素に置き換えた場合（読み込み中の表示の h1 から、読み込みの後の表示の h1 へ）。
  // フォーカスしていた要素が文書から外れると、フォーカスは body に移る（支援技術とキーボードの操作の位置が失われる）。
  // その場合だけ、置き換えた後の h1（inert の中にあるか、ない場合は main）へ移す。main へ移した場合は、遅れて表示する見出しを
  // focusHeading で移せるようにする。
  // 利用者（または製品）がフォーカスをほかへ移した後（ほかの要素、フォーカスを受けない場所の押下による body）は、移さない
  React.useEffect(() => {
    const main = mainRef.current
    if (!main) return
    const observer = new MutationObserver((records) => {
      const heading = focusedHeading.current
      if (!heading) return
      // h1 か、それを含む要素を取り除いた（取り除いて別の場所に入れ直した場合を含む。どちらもフォーカスは失われる）
      if (!records.some((r) => [...r.removedNodes].some((n) => n === heading || n.contains(heading)))) return
      focusedHeading.current = null
      const active = document.activeElement
      if (active && active !== document.body) return
      const el = focusTargetIn(main, "heading")
      if (!el) return
      el.focus({ preventScroll: true })
      if (el === main) pendingHeading.current = true
      else focusedHeading.current = el
    })
    observer.observe(main, { childList: true, subtree: true })
    // h1 からフォーカスが離れた：文書に残っていて、フォーカスがほかにある場合は、利用者が移した（記録を消す）。
    // 文書から外れた場合は、上の監視が扱う。画面（ウィンドウ）からフォーカスが離れただけの場合は、h1 がフォーカスを持ったままである
    let timer = 0
    const onFocusOut = (event: FocusEvent) => {
      const heading = focusedHeading.current
      if (!heading || event.target !== heading) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (focusedHeading.current === heading && heading.isConnected && document.activeElement !== heading) focusedHeading.current = null
      })
    }
    document.addEventListener("focusout", onFocusOut)
    return () => {
      observer.disconnect()
      document.removeEventListener("focusout", onFocusOut)
      window.clearTimeout(timer)
    }
  }, [mainRef, focusedHeading, pendingHeading])

  // 通知（Toast）の表示中に、main の中でフォーカスした要素が通知の並びの下に隠れないよう、main のスクロールの余白
  // （--toast-scroll-padding）を設定する。toast.tsx の Toaster が <html> に設定する --toast-stack-height は画面の下端から測る。
  // main の下端が画面の下端より上にある場合（Bottom Navigation など）は、その差を引く。上限は main の高さから上の余白
  // （Sticky の Page Header）と 4rem を引いた値（余白が main より高いと、フォーカスした要素を置く位置がない）。
  // 通知がない間は設定せず、<html> の値（0）を使う。固定した FormActions も、この値を使う（form-layout.tsx）。
  React.useEffect(() => {
    const main = mainRef.current
    if (!main) return
    const root = document.documentElement
    const update = () => {
      const stack = parseFloat(root.style.getPropertyValue("--toast-stack-height")) || 0
      let value = ""
      if (stack > 0) {
        const rem = parseFloat(getComputedStyle(root).fontSize) || 16
        const below = root.clientHeight - main.getBoundingClientRect().bottom
        const top = parseFloat(getComputedStyle(main).scrollPaddingTop) || 0
        value = `${Math.max(0, Math.min(Math.ceil(stack - below), Math.floor(main.clientHeight - top - 4 * rem)))}px`
      }
      if (main.style.getPropertyValue(TOAST_SCROLL_PADDING) === value) return
      if (value) main.style.setProperty(TOAST_SCROLL_PADDING, value)
      else main.style.removeProperty(TOAST_SCROLL_PADDING)
    }
    update()
    // <html> の --toast-stack-height と、main の --app-shell-sticky-top（PageHeader が設定する）の変化
    const styles = new MutationObserver(update)
    styles.observe(root, { attributes: true, attributeFilter: ["style"] })
    styles.observe(main, { attributes: true, attributeFilter: ["style"] })
    // main の高さと位置の変化（画面の大きさ、Bottom Navigation の表示と非表示）
    const size = new ResizeObserver(update)
    size.observe(main)
    return () => {
      styles.disconnect()
      size.disconnect()
      main.style.removeProperty(TOAST_SCROLL_PADDING)
    }
  }, [mainRef])

  // フォーカスが main から離れたら、遅れて表示する見出しへの移動を取りやめる
  React.useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      if (event.target !== mainRef.current) pendingHeading.current = false
    }
    document.addEventListener("focusin", onFocusIn)
    return () => document.removeEventListener("focusin", onFocusIn)
  }, [mainRef, pendingHeading])

  return (
    <main
      ref={mainRef}
      id={mainId}
      tabIndex={-1}
      data-slot="app-shell-main"
      className={cn(
        "relative min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain outline-none",
        // 固定した要素（Sticky の Page Header）と通知（Toast）の並びの下にフォーカスした要素が隠れないよう、スクロールの余白を取る。
        "scroll-pt-(--app-shell-sticky-top,0px) scroll-pb-(--toast-scroll-padding,0px)",
        // 左右の Safe Area。デスクトップの Sidebar が左端にある場合は、左の余白を Sidebar の側に任せる。
        "pr-(--app-safe-right) pl-(--app-safe-left) md:group-has-[[data-slot=sidebar-container]]/app-shell:pl-0",
        className
      )}
      {...props}
    />
  )
}

// Minimal Shell：ログインや、集中して行う操作の画面。ナビゲーションを置かず、製品名と内容だけを示す。
// 内容は縦方向の中央に置き、画面に収まらない場合は上から並べてスクロールする。
function MinimalShell({
  header,
  skipLinkLabel = "メインコンテンツへ移動",
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** 製品名やロゴ、言語の切り替えなど。ナビゲーションは置かない */
  header?: React.ReactNode
  skipLinkLabel?: string
}) {
  const mainRef = React.useRef<HTMLElement>(null)
  useStableScroll(mainRef)
  const mainId = `minimal-main-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  return (
    <div
      data-slot="minimal-shell"
      className={cn("flex h-dvh min-h-0 flex-col overflow-hidden bg-background", safeAreaVars, className)}
      {...props}
    >
      <a
        href={`#${mainId}`}
        data-slot="app-shell-skip-link"
        onClick={(event) => {
          event.preventDefault()
          mainRef.current?.focus({ preventScroll: true })
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-[calc(var(--app-safe-top)+0.5rem)] focus:left-[calc(var(--app-safe-left)+0.5rem)] focus:z-50 focus:inline-flex focus:min-h-control focus:items-center focus:rounded-lg focus:bg-background focus:px-5 focus:text-ui focus:font-medium focus:shadow-popover focus-visible:focus-ring"
      >
        {skipLinkLabel}
      </a>
      {header && (
        <header
          data-slot="minimal-shell-header"
          className="flex min-h-16 shrink-0 items-center gap-2 pt-(--app-safe-top) pr-[max(1rem,var(--app-safe-right))] pl-[max(1rem,var(--app-safe-left))] md:pr-[max(1.5rem,var(--app-safe-right))] md:pl-[max(1.5rem,var(--app-safe-left))]"
        >
          {header}
        </header>
      )}
      <main
        ref={mainRef}
        id={mainId}
        tabIndex={-1}
        data-slot="minimal-shell-main"
        // 通知（Toast）の並びの下にフォーカスした要素が隠れないよう、スクロールの余白を取る。main は画面の下端まであるため、
        // <html> の --toast-scroll-padding（通知の並びの高さ。theme.css、toast.tsx）を受け継いで使う。
        className="relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain scroll-pb-(--toast-scroll-padding,0px) pr-(--app-safe-right) pb-(--app-safe-bottom) pl-(--app-safe-left) outline-none"
      >
        <div className="my-auto w-full">{children}</div>
      </main>
    </div>
  )
}

export { AppShell, AppShellBody, AppShellHeader, AppShellMain, MinimalShell, useAppShell }
