"use client"

import * as React from "react"

// Flow Design List & Detail（Patterns / Data Browsing）
// 一覧と詳細の行き来に必要な処理。定義と判断基準は docs/web/patterns/list-and-detail.md を参照。
//
// - getRecordNeighbors：詳細の前後の移動。現在の一覧（フィルターとソートを適用した順）の ID から求める。
//   表示中のページの外（サーバー側のページ送りで読み込んでいない行）は、前後のデータがわからないため null を返す。
// - captureListPosition / useListPositionRestore：一覧から離れるときの位置（縦と横のスクロール、フォーカスしていた行）
//   を記録し、戻ったときに、データの表示が終わってから復元する。
//   縦のスクロールの領域は AppShellMain（useAppShell().mainRef）。復元する場合は AppShellMain に
//   scrollOnNavigate={false} と focusOnNavigate={false} を渡し、既定の「先頭へ戻す」「h1 へフォーカス」を止める。
//   復元の前に利用者が操作を始めた場合（読み込み中に検索欄へ入力した場合など）は、復元を取りやめる（watchUserInteraction）。
//   記録の保存（履歴の項目ごと、URL ごと）と、記録を使ってよいか（同じアカウント、ワークスペース、権限か）の判断は製品の責務である。
// - RecheckReturn：最新の権限を確認できない間、内容を短い知らせに置き換える画面に置く。内容が戻ったときの位置と、
//   置き換えで外れたフォーカスを扱う（画面を離れずに内容だけが入れ替わる場合。履歴の記録は使わない）。

type RecordNeighbors = {
  previousId: string | null
  nextId: string | null
  /** 一覧の中の位置（1 から）。わからない場合は null */
  position: number | null
  /** 一覧の件数。わからない場合は null */
  total: number | null
}

function getRecordNeighbors({
  ids,
  activeId,
  offset = 0,
  total = null,
}: {
  /** 表示中の一覧の ID（フィルターとソートを適用した順） */
  ids: readonly string[]
  activeId: string | null
  /** ids の先頭の、一覧の全体の中での位置（0 から。ページ送りの開始位置） */
  offset?: number
  /** 一覧の正確な件数。わからない場合は null */
  total?: number | null
}): RecordNeighbors {
  const index = activeId === null ? -1 : ids.indexOf(activeId)
  if (index < 0) return { previousId: null, nextId: null, position: null, total }
  return {
    previousId: ids[index - 1] ?? null,
    nextId: ids[index + 1] ?? null,
    position: offset + index + 1,
    total,
  }
}

type ListPosition = {
  /** 縦のスクロールの位置（AppShellMain） */
  scrollTop: number
  /** 横のスクロールの位置（表の領域） */
  scrollLeft: number
  /** フォーカスしていた行（詳細を開いた行）の ID */
  rowId: string | null
  /** その行の、表示中の行の中の位置（行がなくなったときに、近くの行を選ぶために使う） */
  rowIndex: number | null
}

// 行は data-row-id で探す。DataTable は行（tr）に付ける。List、Card などの表示形式では、製品が付ける。
const ROW = "[data-row-id]"
// 行の中でフォーカスを戻す要素。優先する順に探す。
const ROW_FOCUS = ["[data-row-focus]", "[data-slot=data-table-row-trigger]", "a[href]", "button:not([disabled])"]

function rowsIn(root: ParentNode) {
  return Array.from(root.querySelectorAll<HTMLElement>(ROW))
}

/** 一覧から離れる直前の位置を記録する */
function captureListPosition({
  scrollElement,
  root,
  rowId,
}: {
  scrollElement: HTMLElement | null
  /** 一覧の領域（表、表示形式の領域を含む要素） */
  root: HTMLElement | null
  rowId: string | null
}): ListPosition {
  const container = root?.querySelector<HTMLElement>("[data-slot=table-container]")
  const index = root && rowId ? rowsIn(root).findIndex((r) => r.dataset.rowId === rowId) : -1
  return {
    scrollTop: scrollElement?.scrollTop ?? 0,
    scrollLeft: container?.scrollLeft ?? 0,
    rowId,
    rowIndex: index >= 0 ? index : null,
  }
}

function focusTargetInRow(row: HTMLElement) {
  for (const selector of ROW_FOCUS) {
    const el = row.querySelector<HTMLElement>(selector)
    if (el) return el
  }
  return row.tabIndex >= 0 ? row : null
}

// 利用者の操作とみなすイベント。復元の前に利用者が操作を始めたら、復元を取りやめる（入力中の欄からフォーカスやスクロールを奪わない）。
// スクロールは、プログラムによる変更（内容の高さの変化による位置の調整など）と区別できないため、scroll ではなく、
// スクロールを起こす利用者の操作（wheel、touchmove、キー、スクロールバーの pointerdown）で判断する。
const INTERACTION_EVENTS = ["pointerdown", "keydown", "wheel", "touchmove", "focusin"] as const

/**
 * 利用者の操作（pointerdown、keydown、wheel、touchmove、focusin）を 1 回だけ検知する。戻り値は監視の解除。
 * 位置やフォーカスを後から復元する処理が、復元の前に利用者が操作を始めたかを知るために使う。
 * 復元の処理が自分でフォーカスを移す前に、監視を解除する（自分のフォーカスの移動を操作として扱わない）。
 */
function watchUserInteraction(onInteract: () => void) {
  const options = { capture: true, passive: true } as const
  const stop = () => {
    for (const type of INTERACTION_EVENTS) document.removeEventListener(type, handler, options)
  }
  const handler = () => {
    stop()
    onInteract()
  }
  for (const type of INTERACTION_EVENTS) document.addEventListener(type, handler, options)
  return stop
}

/**
 * 記録した位置を復元する。ready（データの表示が終わった）になった後の最初の描画で、1 回だけ行う。
 * 1. 縦と横のスクロールの位置
 * 2. 記録した行のフォーカスする要素。行がない場合は同じ位置の行（なければ最後の行）、行がない場合は fallbackFocus
 *
 * 取りやめる場合（記録した位置を使わない）
 * - 一覧を表示した後、復元の前に、利用者が操作した（クリック、キーの入力、ホイールやタッチのスクロール、フォーカスの移動）。
 *   読み込みの間に検索欄へ入力を始めた場合などに、フォーカスとスクロールを奪わない。
 * - targetKey（記録したときの条件のキー）と dataKey（表示しているデータの条件のキー）を渡し、両者が異なる。
 *   条件が変わった後の結果に、前の条件の位置を当てはめない。この場合は、何もフォーカスしていないときだけ fallbackFocus へ移す。
 *
 * scrollReady：保持していたデータ（initialData）で同じ条件の行を先に表示している場合に true にする。
 * スクロールの位置だけを先に戻し、フォーカスは ready（取得し直した結果）を待って戻す（削除された行にフォーカスしない）。
 */
function useListPositionRestore({
  position,
  ready,
  scrollReady = false,
  root,
  scrollElement,
  fallbackFocus,
  onRestored,
  targetKey,
  dataKey,
}: {
  /** 復元する位置。null なら何もしない（初めて一覧を開いた場合） */
  position: ListPosition | null
  /** データの表示が終わった（再取得中でも、表示中の行が復元の対象と同じ条件の結果なら true でよい） */
  ready: boolean
  /** 復元の対象と同じ条件の行を表示している（取得し直す前の保持していたデータを含む）。スクロールの位置だけを先に戻す */
  scrollReady?: boolean
  root: React.RefObject<HTMLElement | null>
  scrollElement: React.RefObject<HTMLElement | null>
  /** 行がないときのフォーカスの移動先（検索欄、Empty の操作など） */
  fallbackFocus?: () => HTMLElement | null
  /** 復元を終えた、または取りやめた（利用者の操作、条件の不一致）。製品は記録を破棄してよい */
  onRestored?: () => void
  /** 位置を記録したときの条件のキー。dataKey と組で渡す */
  targetKey?: string | null
  /** 表示しているデータの条件のキー（useBrowseData の dataKey） */
  dataKey?: string | null
}) {
  const done = React.useRef<ListPosition | null>(null)
  const scrolled = React.useRef<ListPosition | null>(null)
  const cancelled = React.useRef<ListPosition | null>(null)
  const stopWatching = React.useRef<(() => void) | null>(null)
  const fallbackRef = React.useRef(fallbackFocus)
  const restoredRef = React.useRef(onRestored)
  React.useLayoutEffect(() => {
    fallbackRef.current = fallbackFocus
    restoredRef.current = onRestored
  })

  // 一覧を表示した時点から、復元が終わるまで、利用者の操作を監視する。
  React.useEffect(() => {
    if (!position || done.current === position) return
    const stop = watchUserInteraction(() => {
      cancelled.current = position
      // 取りやめた場合も、記録を使い終えたことを知らせる（製品が記録を破棄し、後から作り直した一覧で古い位置を戻さない）。
      restoredRef.current?.()
    })
    stopWatching.current = stop
    return () => {
      stop()
      if (stopWatching.current === stop) stopWatching.current = null
    }
  }, [position])

  const keyMismatch = targetKey != null && dataKey != null && targetKey !== dataKey

  React.useEffect(() => {
    if (!position || done.current === position || cancelled.current === position) return
    const earlyScroll = scrollReady && !ready && !keyMismatch && scrolled.current !== position
    if (!ready && !earlyScroll) return
    const frame = requestAnimationFrame(() => {
      if (cancelled.current === position || done.current === position) return
      const scroller = scrollElement.current
      const area = root.current
      const restoreScroll = () => {
        if (scrolled.current === position) return
        scrolled.current = position
        if (scroller) scroller.scrollTop = position.scrollTop
        const container = area?.querySelector<HTMLElement>("[data-slot=table-container]")
        if (container) container.scrollLeft = position.scrollLeft
      }
      if (!ready) {
        restoreScroll()
        return
      }
      done.current = position
      // 自分で移すフォーカスを、利用者の操作として扱わない。
      stopWatching.current?.()
      stopWatching.current = null
      if (keyMismatch) {
        // 条件が変わった：前の条件の位置と行を当てはめない。フォーカスが失われている場合だけ、次の操作の起点へ移す。
        const active = document.activeElement
        if (!active || active === document.body) fallbackRef.current?.()?.focus({ preventScroll: true })
        restoredRef.current?.()
        return
      }
      restoreScroll()
      let target: HTMLElement | null = null
      if (area) {
        const rows = rowsIn(area)
        const row =
          rows.find((r) => r.dataset.rowId === position.rowId) ??
          (position.rowIndex !== null && rows.length > 0 ? rows[Math.min(position.rowIndex, rows.length - 1)] : undefined)
        if (row) target = focusTargetInRow(row)
      }
      target ??= fallbackRef.current?.() ?? null
      if (target) {
        target.focus({ preventScroll: true })
        // 行が変わった（削除された）場合などで、フォーカスした要素が表示範囲の外にあるときだけ、近くまでスクロールする。
        if (scroller) {
          const a = target.getBoundingClientRect()
          const b = scroller.getBoundingClientRect()
          if (a.top < b.top || a.bottom > b.bottom) target.scrollIntoView({ block: "nearest" })
        }
      }
      restoredRef.current?.()
    })
    return () => cancelAnimationFrame(frame)
  }, [position, ready, scrollReady, keyMismatch, root, scrollElement])
}

type RecheckReturnProps = {
  /** 最新の権限を確認できない間（内容の代わりに知らせを示している） */
  unverified: boolean
  /**
   * 最新の権限を確認している間（内容を読み込み中の表示に置き換えている）。渡すと、確認の間にフォーカスを h1 に置き、
   * 確認に成功したら、元の要素へ戻す。省略すると、知らせを示した場合だけ扱う
   */
  checking?: boolean
  /** 内容を表示していない（checking と unverified の間と、取得の読み込み中）。false は、内容の表示が終わったことを示す */
  hidden: boolean
  /** 内容を決める条件（期間、絞り込み、並べ替え、ページなど）。隠す前と異なる場合は、位置を戻さない */
  conditions: string
  /** 画面の範囲。h1 と、領域（section と、その見出し）を含む。Sheet の中（SheetBody の内側）に置いて h1 がない場合は、h1 の代わりに、その Sheet の SheetTitle を使う */
  root: React.RefObject<HTMLElement | null>
  /** 縦にスクロールする要素。省略すると、root の外側の、内容が縦にはみ出している最も近いスクロールの要素（なければ文書） */
  scrollElement?: () => HTMLElement | null
}

const sectionsIn = (root: ParentNode | null) => Array.from(root?.querySelectorAll<HTMLElement>("section") ?? [])
const sectionTitle = (section: Element) => section.querySelector("[data-slot=section-title], h2, h3")?.textContent ?? null

/** フォーカスのあった要素の記録。内容を作り直した後に、同じ操作を探すために使う */
type FocusOrigin = { element: HTMLElement; id: string; key: string; index: number; selection: [number, number] | null }
const originKey = (el: HTMLElement) => {
  const section = el.closest("section")
  return JSON.stringify([el.tagName, el.getAttribute("role"), el.getAttribute("aria-label") ?? el.textContent?.trim(), el.getAttribute("name"), section && sectionTitle(section)])
}
const sameOrigins = (root: HTMLElement, tag: string, key: string) => Array.from(root.querySelectorAll<HTMLElement>(tag)).filter((el) => originKey(el) === key)

function readOrigin(root: HTMLElement | null, element: Element | null): FocusOrigin | null {
  if (!root || !(element instanceof HTMLElement) || !root.contains(element)) return null
  const key = originKey(element)
  const text = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element : null
  // 種類（email など）によっては、selectionStart は null
  const selection: [number, number] | null = text && text.selectionStart !== null ? [text.selectionStart, text.selectionEnd ?? text.selectionStart] : null
  return { element, id: element.id, key, index: sameOrigins(root, element.tagName, key).indexOf(element), selection }
}

/** 記録と同じ要素。作り直した場合は、同じ id か、同じ領域の、同じ種類で同じ名前の要素（同じものが複数ある場合は同じ順番） */
function findOrigin(root: HTMLElement | null, { element, id, key, index }: FocusOrigin) {
  if (!root) return null
  if (element.isConnected) return element
  const same = sameOrigins(root, element.tagName, key)
  return same.find((el) => id !== "" && el.id === id) ?? same[index] ?? null
}

/** 外れたか、見えなくなった要素か（hidden の中、読み込み中の Skeleton が場所だけを残した操作の visibility: hidden） */
const isGone = (el: Element | null) =>
  el !== null && el !== document.body && (!el.isConnected || el.closest("[hidden]") !== null || getComputedStyle(el).visibility !== "visible")

/**
 * 最新の権限を確認できない間、内容を短い知らせに置き換える画面に置く（何も描画しない）。
 *
 * 位置：知らせと読み込み中の表示は内容より短いため、ブラウザは、スクロールの位置を短い文書の範囲まで戻す。確認に成功して内容が
 * 戻ったら、隠す前に見ていた領域の、同じ場所を見せる。スクロールの量ではなく、領域の見出しからの距離で戻す（上の領域の高さが
 * 変わっても、同じ領域を見せる）。
 * - 隠した後に利用者が操作した場合（スクロール、フォーカスの移動、条件の変更、再確認の操作）と、条件が変わった場合は、動かさない。
 *   確認の間（知らせの前）の操作では、知らせに置き換える時点の位置を使う
 * - 見ていた領域がない場合（権限が狭くなったなど）は、動かさない。領域が短くなり、見ていた場所がない場合は、その領域の見出しを見せる
 * - checking を渡さない場合、知らせを示さずに確認が終わったときは、何もしない
 *
 * フォーカス：内容を置き換えたとき、または知らせを外したときに、フォーカスのあった要素か、知らせの中で押した要素（再確認の操作）が
 * 文書から外れるか見えなくなった場合だけ、h1 へ移す（スクロールしない）。ほかへ移したフォーカスは動かさない。
 * 押した要素がフォーカスを受けず、それを囲む要素（ログインの後の <main> など）にフォーカスがある場合も、操作の位置が失われるため、h1 へ移す。
 * 知らせが外れる前に、自分で外れていた要素（条件を外す操作など）は含めない。
 * - 再確認の操作は、button、a、role="button" の要素にする。ほかの要素は、押したことを記録しない（フォーカスのあった要素が外れた場合だけ、h1 へ移す）
 * - 押した要素が、画面（root）を含まない Dialog や Sheet の中にある場合は、h1 へ移さない（フォーカスは、その Dialog や Sheet が扱う）
 * - 確認の始め（checking）に h1 へ移した場合は、知らせを示さずに内容が戻ったら、元の要素（作り直した場合は、同じ領域の同じ操作）へ戻す。
 *   入力欄では、カーソルの位置も戻す。その間に利用者がフォーカスを移した場合と、同じ操作がない場合は、動かさない
 * - 確認に失敗して知らせを示した場合は、h1 に置いたままにする
 *
 * 位置とフォーカスは、DOM を変える前（getSnapshotBeforeUpdate）にしか読めないため、class の部品にする。
 */
class RecheckReturn extends React.Component<RecheckReturnProps> {
  private place: { conditions: string; element: HTMLElement | null; top: number; section: { title: string; offset: number; past: number } | null } | null = null
  private checked = false
  private origin: FocusOrigin | null = null
  private frame = 0
  private stopWatching: (() => void) | null = null
  private pressed: Element | null = null
  /** 押した時点で、フォーカスのあった要素が、押した要素を囲んでいた場合の、その要素 */
  private around: Element | null = null
  /** 知らせを示している間に押した要素（再確認の操作など）。ポインターやキーのイベントを送らない実行でも、利用者の操作として扱う */
  private onClick = (event: MouseEvent) => {
    // 知らせの文の押下は、操作の実行ではないため、含めない
    this.pressed = event.target instanceof Element ? event.target.closest("button, a, [role=button]") : null
    const active = document.activeElement
    this.around = active !== this.pressed && active?.contains(this.pressed) ? active : null
    this.place = null
  }

  componentDidMount() {
    if (this.props.unverified) document.addEventListener("click", this.onClick, true)
  }

  getSnapshotBeforeUpdate(prev: RecheckReturnProps): { element: Element | null; dialog: Element | null } | null {
    const { hidden, unverified, checking, root } = this.props
    const replaced = unverified && !prev.unverified
    if (hidden && (!prev.hidden || (replaced && !this.place))) this.place = this.read()
    // 知らせの後の再確認では、元の要素へ戻さない。内容が戻る前に次の確認が始まった場合は、最初の記録を保つ
    if (checking && !prev.checking && !prev.unverified) this.origin ??= readOrigin(root.current, document.activeElement)
    if (unverified === prev.unverified && checking === prev.checking) return null
    // 押した要素が、この更新の前に外れていた場合は、知らせを外した操作ではない
    if (isGone(this.pressed)) this.around = null
    const element = document.activeElement
    const dialogOf = (el: Element | null) => el?.closest("[role=dialog], [role=alertdialog]") ?? null
    const dialog = dialogOf(element) ?? dialogOf(this.pressed)
    return { element, dialog: dialog?.contains(root.current) ? null : dialog }
  }

  componentDidUpdate(prev: RecheckReturnProps, _state: unknown, focused: { element: Element | null; dialog: Element | null } | null) {
    const { hidden, unverified, checking, conditions } = this.props
    if (unverified || checking) this.checked = true
    if (unverified) this.origin = null
    const pressed = unverified === prev.unverified ? null : this.pressed
    const around = isGone(pressed) ? this.around : null
    if (unverified !== prev.unverified) {
      this.pressed = null
      this.around = null
      if (unverified) document.addEventListener("click", this.onClick, true)
      else document.removeEventListener("click", this.onClick, true)
    }
    const active = document.activeElement ?? document.body
    // 開いたままの Dialog と Sheet の中のフォーカスは、それらに任せる（後ろの h1 へ移さない）。この画面自体が Sheet の中にある場合は除く
    const lost = (isGone(focused?.element ?? null) || isGone(pressed)) && !focused?.dialog?.isConnected
    if (lost && (active === document.body || isGone(active) || active === around)) {
      // 自分で移すフォーカスを、利用者の操作として扱わない（監視は、下で次の描画から始め直す）
      this.stopWatching?.()
      this.stopWatching = null
      const heading = this.heading()
      if (heading && !heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1")
      heading?.focus({ preventScroll: true })
    } else if (checking && !prev.checking && active !== this.heading()) this.origin = null
    // 内容の場所が戻った時点（読み込み中の表示）で一度戻し、読み込みが終わって高さが決まったら、もう一度合わせる
    const covered = prev.unverified || prev.checking
    const back = (covered && !unverified && !checking) || (prev.hidden && !hidden)
    if (back && this.checked && this.place?.conditions === conditions) this.show(this.place)
    if (!hidden) {
      if (this.origin && document.activeElement === this.heading()) this.returnFocus(this.origin)
      this.end()
    }
    // 監視は、次の描画から始める（内容が外れたことによる、画面からのフォーカスの移動を、利用者の操作として扱わない）
    else if (this.place && !this.stopWatching && !this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0
        this.stopWatching = watchUserInteraction(() => {
          this.stopWatching = null
          this.place = null
        })
      })
    }
  }

  componentWillUnmount() {
    this.end()
    document.removeEventListener("click", this.onClick, true)
  }

  private end() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.stopWatching?.()
    this.stopWatching = null
    this.place = null
    this.origin = null
    this.checked = false
  }

  private heading() {
    const root = this.props.root.current
    return root?.querySelector<HTMLElement>("h1") ?? root?.closest("[data-slot=sheet-content]")?.querySelector<HTMLElement>("[data-slot=sheet-title]") ?? null
  }

  private returnFocus(origin: FocusOrigin) {
    const target = findOrigin(this.props.root.current, origin)
    target?.focus({ preventScroll: true })
    if (origin.selection && target && target === document.activeElement) (target as HTMLInputElement).setSelectionRange(...origin.selection)
  }

  /** 縦にスクロールする要素。横だけにスクロールする要素も overflow-y は auto になるため、内容が縦にはみ出していることも確かめる */
  private scroller() {
    if (this.props.scrollElement) return this.props.scrollElement() ?? (document.scrollingElement as HTMLElement | null)
    for (let el = this.props.root.current?.parentElement ?? null; el && el !== document.body; el = el.parentElement)
      if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el
    return document.scrollingElement as HTMLElement | null
  }

  /** その要素の、見える範囲の上端 */
  private edge(element: HTMLElement | null) {
    return element && element !== document.scrollingElement ? element.getBoundingClientRect().top : 0
  }

  /**
   * 見える範囲の上端にかかる領域と、その上端からの距離。上端が領域の下の余白（次の領域との間）にある場合は、領域の下端からの距離（past）。
   * 領域より上（見出しと条件）を見ている場合は、スクロールの量
   */
  private read() {
    const element = this.scroller()
    const edge = this.edge(element)
    const section = sectionsIn(this.props.root.current).filter((s) => s.getBoundingClientRect().top <= edge + 1).at(-1)
    const title = section ? sectionTitle(section) : null
    const box = section?.getBoundingClientRect()
    return {
      conditions: this.props.conditions,
      element,
      top: element?.scrollTop ?? 0,
      section: box && title !== null ? { title, offset: box.top - edge, past: edge - box.bottom } : null,
    }
  }

  private show(place: NonNullable<RecheckReturn["place"]>) {
    // 読み込み中の表示は短く、同じ要素を選び直せないことがあるため、位置を読んだ要素を使う
    const { element } = place
    if (!element) return
    const edge = this.edge(element)
    if (!place.section) {
      element.scrollTop = place.top
      return
    }
    const { title, offset, past } = place.section
    const section = sectionsIn(this.props.root.current).find((s) => sectionTitle(s) === title)
    if (!section) return
    const box = section.getBoundingClientRect()
    element.scrollTop += past >= 0 ? box.bottom - edge + past : box.top - edge - (-offset < box.height ? offset : 0)
  }

  render() {
    return null
  }
}

export { captureListPosition, getRecordNeighbors, RecheckReturn, useListPositionRestore, watchUserInteraction }
export type { ListPosition, RecordNeighbors }
