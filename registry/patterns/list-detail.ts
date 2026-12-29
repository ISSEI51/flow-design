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
// 行の中でフォーカスを戻す要素（詳細を開く操作）。優先する順に探す。印のないボタンは、データを変える操作のことがあるため、含めない。
const ROW_FOCUS = ["[data-row-focus]", "[data-slot=data-table-row-trigger]", "a[href]"]

/** App Shell の overlay で、スクロールする要素の上下に重なるパネルの高さ。その下は、見える範囲に含めない。overlay がない場合は 0 */
function coverOf(scroller: HTMLElement, side: "top" | "bottom") {
  return parseFloat(getComputedStyle(scroller).getPropertyValue(`--app-shell-cover-${side}`)) || 0
}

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

/**
 * same：記録した行。なくなって、同じ位置の別の行へ移す場合は false。別の行に内容の印（data-focus-target）があれば、その内容へ移す
 * （お知らせなど、開くとデータが変わる行）。開く操作も内容の印もない行は、行そのものへ移す
 */
function focusTargetInRow(row: HTMLElement, same: boolean) {
  const own = same ? null : row.querySelector<HTMLElement>("[data-focus-target], [data-row-focus]")
  const control = own ?? ROW_FOCUS.map((selector) => row.querySelector<HTMLElement>(selector)).find((el) => el !== null)
  const target = control ?? row.querySelector<HTMLElement>("[data-focus-target]") ?? row
  if ((target === row || target.hasAttribute("data-focus-target")) && !target.hasAttribute("tabindex")) target.tabIndex = -1
  return target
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
function watchUserInteraction(onInteract: () => void, types: readonly string[] = INTERACTION_EVENTS) {
  const options = { capture: true, passive: true } as const
  const stop = () => {
    for (const type of types) document.removeEventListener(type, handler, options)
  }
  const handler = () => {
    stop()
    onInteract()
  }
  for (const type of types) document.addEventListener(type, handler, options)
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
        if (row) target = focusTargetInRow(row, row.dataset.rowId === position.rowId)
      }
      target ??= fallbackRef.current?.() ?? null
      if (target) {
        target.focus({ preventScroll: true })
        // 行が変わった（削除された）場合などで、フォーカスした要素が表示範囲の外にあるときだけ、近くまでスクロールする。
        if (scroller) {
          const a = target.getBoundingClientRect()
          const b = scroller.getBoundingClientRect()
          if (a.top < b.top + coverOf(scroller, "top") || a.bottom > b.bottom - coverOf(scroller, "bottom")) target.scrollIntoView({ block: "nearest" })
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
  /**
   * 内容は表示したが、まだ届いていない領域がある。hidden が false の間だけ使う。次の領域の間、true にする。
   * - 表示した内容を使って、続けて取得する領域（画面の下の一覧など）が読み込み中
   * - 内容のないまま取得に失敗し、取得し直すことがある領域（取得し直す間は、hidden か settling を true にする）
   * 内容を表示した時点で位置とフォーカスを戻し、残りが届いたら、もう一度合わせる（その間に利用者が操作した場合は、どちらも動かさない）
   */
  settling?: boolean
  /** 内容を決める条件（期間、絞り込み、並べ替え、ページなど）。隠す前と異なる場合は、位置を戻さない */
  conditions: string
  /** 画面の範囲。h1 と、領域（section と、その見出し）を含む。Sheet の中（SheetBody の内側）に置いて h1 がない場合は、h1 の代わりに、その Sheet の SheetTitle を使う */
  root: React.RefObject<HTMLElement | null>
  /** 縦にスクロールする要素。省略すると、root の外側の、スクロールしている最も近い要素（文書を含む）。どれもスクロールしていない場合は、内容が縦にはみ出している最も近い要素（なければ文書） */
  scrollElement?: () => HTMLElement | null
}

const sectionsIn = (root: ParentNode | null) => Array.from(root?.querySelectorAll<HTMLElement>("section") ?? [])
const sectionTitle = (section: Element) => section.querySelector("[data-slot=section-title], h2, h3")?.textContent ?? null

/**
 * 要素を、後で同じものと確かめられる形で記録する。key は、見分けるための文字列。
 * 記録する時点と探す時点の両方で、key が同じ要素が 1 つだけの場合に限り、同じ要素とする。それ以外は null（取り違えるより、何も戻さない）。
 * 文書に残っている要素も、key で確かめる（React は、同じ要素をほかの行に使うことがある）
 */
function identify(root: React.RefObject<HTMLElement | null>, element: HTMLElement, key: (el: HTMLElement) => string | null) {
  const wanted = key(element)
  const find = () => {
    const same = wanted === null ? [] : Array.from(root.current?.querySelectorAll<HTMLElement>(element.tagName) ?? []).filter((el) => key(el) === wanted)
    return same.length === 1 ? same[0] : null
  }
  return find() && find
}

/** 操作の key：種類、名前（aria-label、label、aria-labelledby、文字）、行（data-row-id。ない場合は、行の文字）、領域の見出し */
const controlKey = (el: HTMLElement) => {
  const row = el.closest<HTMLElement>("[data-row-id]")
  const section = el.closest("section")
  const labels = Array.from((el as HTMLInputElement).labels ?? [], (label) => label.textContent)
  const labelledBy = el.getAttribute("aria-labelledby")?.split(" ").map((id) => document.getElementById(id)?.textContent)
  return JSON.stringify([
    // グラフ（svg）の文字は、描き終わるまで変わるため、名前だけで見分ける
    el.getAttribute("role"), el.getAttribute("name"), el.getAttribute("aria-label"), labels, labelledBy, el instanceof SVGElement ? null : el.textContent,
    row ? [row.dataset.rowId] : el.closest("tr, li, [role=row], [role=listitem]")?.textContent,
    section && sectionTitle(section),
  ])
}

/** 横にスクロールする領域（表など）の key：種類、名前、表の列の見出し、領域（section）の見出し。列が変わった表は、同じ横の位置に意味がないため、別の表とする */
const areaKey = (el: HTMLElement) => {
  const section = el.closest("section")
  return JSON.stringify([el.dataset.slot, el.getAttribute("aria-label"), el.querySelector("thead")?.textContent, section && sectionTitle(section)])
}
const readSideways = (root: React.RefObject<HTMLElement | null>) =>
  Array.from(root.current?.querySelectorAll<HTMLElement>("*") ?? [])
    .filter((el) => el.scrollLeft !== 0 && /auto|scroll/.test(getComputedStyle(el).overflowX))
    .map((el) => ({ find: identify(root, el, areaKey), left: el.scrollLeft }))

/** フォーカスのあった操作と、入力欄のカーソルの位置の記録。内容を作り直した後に、同じ操作へ戻すために使う */
type FocusOrigin = { find: () => HTMLElement | null; selection: [number, number] | null }
function readOrigin(root: React.RefObject<HTMLElement | null>, element: Element | null): FocusOrigin | null {
  // グラフの svg も、キーボードでフォーカスを受け取る（Recharts の accessibilityLayer）
  const focusable = element instanceof HTMLElement || element instanceof SVGElement
  const find = focusable && root.current?.contains(element) ? identify(root, element as HTMLElement, controlKey) : null
  if (!find) return null
  const text = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element : null
  // 種類（email など）によっては、selectionStart は null
  return { find, selection: text && text.selectionStart !== null ? [text.selectionStart, text.selectionEnd ?? text.selectionStart] : null }
}

/**
 * 画面の大きさが変わった後、ブラウザが位置を合わせ終わったとみなす、移動のない描画の数。Playwright の WebKit では、最後の移動は、
 * resize と同じ描画か、その次の描画だった（96 回。描画ごとに 60ms の処理を加えた場合を含む）。時間ではなく描画で数えるのは、負荷が高いと、移動も遅れるため
 */
const QUIET_FRAMES = 5

/** 外れたか、見えなくなった要素か（hidden の中、読み込み中の Skeleton が場所だけを残した操作の visibility: hidden） */
const isGone = (el: Element | null) =>
  el !== null && el !== document.body && (!el.isConnected || el.closest("[hidden]") !== null || getComputedStyle(el).visibility !== "visible")

/** 更新の直前の、フォーカスのあった要素、それを含む Dialog、押した要素を囲んでいるか */
type Focused = { element: Element | null; dialog: Element | null; around: boolean }

/**
 * 最新の権限を確認できない間、内容を短い知らせに置き換える画面に置く（何も描画しない）。
 *
 * 位置：知らせと読み込み中の表示は内容より短いため、ブラウザは、スクロールの位置を短い文書の範囲まで戻す。確認に成功して内容が
 * 戻ったら、隠す前に見ていた領域の、同じ場所を見せる。スクロールの量ではなく、領域の見出しからの距離で戻す（上の領域の高さが
 * 変わっても、同じ領域を見せる）。画面の中の、横にスクロールする領域（表など）の横の位置も、同じ条件で戻す。
 * - 隠した後に利用者が操作した場合（スクロール、フォーカスの移動、条件の変更、再確認の操作）と、条件が変わった場合は、動かさない。
 *   確認の間（知らせの前）の操作では、知らせに置き換える時点の位置を使う
 * - 見ていた領域がない場合（権限が狭くなったなど）は、動かさない。領域が短くなり、見ていた場所がない場合は、その領域の見出しを見せる
 * - 同じ見出しの領域が複数ある場合は、その上の、見出しが 1 つだけの領域からの距離で戻す
 * - checking を渡さない場合、知らせを示さずに確認が終わったときは、何もしない
 *
 * フォーカス：内容を置き換えたとき、または知らせを外したときに、フォーカスのあった要素か、知らせの中で押した要素（再確認の操作）が
 * 文書から外れるか見えなくなった場合だけ、h1 へ移す（スクロールしない）。ほかへ移したフォーカスは動かさない。
 * 押した要素がフォーカスを受けず、それを囲む要素（ログインの後の <main> など）にフォーカスがある場合も、操作の位置が失われるため、h1 へ移す。
 * 知らせが外れる前に、自分で外れていた要素（条件を外す操作など）は含めない。
 * - 再確認の操作は、button、a、role="button" の要素にする。ほかの要素は、押したことを記録しない（フォーカスのあった要素が外れた場合だけ、h1 へ移す）
 * - 押した要素が、画面（root）を含まない Dialog や Sheet の中にある場合は、h1 へ移さない（フォーカスは、その Dialog や Sheet が扱う）
 * - 確認の始め（checking）に h1 へ移した場合は、知らせを示さずに内容が戻ったら、元の操作へ戻す。入力欄では、カーソルの位置も戻す。
 *   その間に利用者がフォーカスを移したか、何かを押した場合は、動かさない。同じ操作と確かめられない場合（identify）は、h1 に置いたままにする
 *   （別の行の同じ名前の操作へ移すと、次の Enter が別の記録に対する操作になる）
 * - 確認に失敗して知らせを示した場合は、h1 に置いたままにする
 *
 * 位置とフォーカスは、DOM を変える前（getSnapshotBeforeUpdate）にしか読めないため、class の部品にする。
 */
class RecheckReturn extends React.Component<RecheckReturnProps> {
  private place: { conditions: string; element: HTMLElement | null; top: number; section: { find: () => HTMLElement | null; offset: number; past: number } | null; sideways: ReturnType<typeof readSideways> } | null = null
  private checked = false
  private origin: FocusOrigin | null = null
  private frame = 0
  private returning = 0
  private stopWatching: (() => void) | null = null
  private pressed: Element | null = null
  /** 押した時点で、フォーカスのあった要素。押した後に利用者が移したフォーカスと区別する */
  private focusAtPress: Element | null = null
  /** 内容を表示していない間の押下。ポインターやキーのイベントを送らない実行（支援技術など）でも、利用者の操作として扱う */
  private onClick = (event: MouseEvent) => {
    this.origin = null
    if (!this.props.hidden && !this.props.settling) return
    this.place = null
    // 知らせを示している間は、押した要素（再確認の操作など）を記録する。知らせの文の押下は、操作の実行ではないため、含めない
    if (!this.props.unverified) return
    this.pressed = event.target instanceof Element ? event.target.closest("button, a, [role=button]") : null
    this.focusAtPress = document.activeElement
  }

  componentDidMount() {
    document.addEventListener("click", this.onClick, true)
  }

  getSnapshotBeforeUpdate(prev: RecheckReturnProps): Focused | null {
    const { hidden, unverified, checking, root } = this.props
    const replaced = unverified && !prev.unverified
    // 続きの読み込みを待つ間（settling）に次の確認が始まった場合は、最初の記録を保つ（今の位置は、短い表示に合わせた位置のことがある）
    const kept = Boolean(prev.settling) && this.place !== null
    if (hidden && ((!prev.hidden && !kept) || (replaced && !this.place))) this.place = this.read()
    // 知らせの後の再確認では、元の要素へ戻さない。内容が戻る前に次の確認が始まり、フォーカスを h1 に置いたままの場合は、最初の記録を保つ
    if (checking && !prev.checking && !prev.unverified && !(this.origin && document.activeElement === this.heading())) this.origin = readOrigin(root, document.activeElement)
    if (unverified === prev.unverified && checking === prev.checking) return null
    const element = document.activeElement
    const dialogOf = (el: Element | null) => el?.closest("[role=dialog], [role=alertdialog]") ?? null
    const dialog = dialogOf(element) ?? dialogOf(this.pressed)
    // around：押した時点から、押した要素を囲む要素にフォーカスがある。この更新の前に外れていた要素は、知らせを外した操作ではないため、囲まれていない
    return { element, dialog: dialog?.contains(root.current) ? null : dialog, around: this.pressed !== null && element === this.focusAtPress && Boolean(element?.contains(this.pressed)) }
  }

  componentDidUpdate(prev: RecheckReturnProps, _state: unknown, focused: Focused | null) {
    const { hidden, settling, unverified, checking, conditions } = this.props
    if (unverified || checking) this.checked = true
    if (unverified) this.origin = null
    const pressed = unverified === prev.unverified ? null : this.pressed
    if (unverified !== prev.unverified) this.pressed = null
    const active = document.activeElement ?? document.body
    // 開いたままの Dialog と Sheet の中のフォーカスは、それらに任せる（後ろの h1 へ移さない）。この画面自体が Sheet の中にある場合は除く
    const lost = (isGone(focused?.element ?? null) || isGone(pressed)) && !focused?.dialog?.isConnected
    if (lost && (active === document.body || isGone(active) || (focused?.around && active === focused.element))) {
      // 自分で移すフォーカスを、利用者の操作として扱わない（監視は、下で次の描画から始め直す）。始めるのを待っている監視も取り消す
      this.unwatch()
      const heading = this.heading()
      if (heading && !heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1")
      heading?.focus({ preventScroll: true })
    } else if (checking && !prev.checking && active !== this.heading()) this.origin = null
    // 内容の場所が戻った時点（読み込み中の表示）で一度戻し、読み込みが終わって高さが決まったら、もう一度合わせる
    const covered = prev.unverified || prev.checking
    const back = (covered && !unverified && !checking) || (prev.hidden && !hidden) || (Boolean(prev.settling) && !settling && !hidden)
    if (back && this.checked && this.place?.conditions === conditions) this.show(this.place)
    if (!hidden) {
      if (!this.returning) this.returnFocus()
      // 確認の後でない場合（最初の読み込みなど）は、続きの読み込みを待たない
      if (settling && this.checked && this.place) {
        // 内容を表示した描画の後に、製品が、外れていたフォーカスを元の操作へ戻すことがある（ダッシュボードの一覧など）
        if (prev.hidden || !this.stopWatching) this.watchShown()
      } else this.end()
    } else this.watch()
  }

  /** 監視は、次の描画から始める（内容が外れたことによる、画面からのフォーカスの移動を、利用者の操作として扱わない） */
  private watch() {
    if (!this.place || this.stopWatching || this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.stopWatching = watchUserInteraction(this.forget)
    })
  }

  /**
   * 内容を表示し、残りの領域を待つ間（settling）の監視。フォーカスの移動だけは、製品の effect と、自分の returnFocus が終わる、
   * 2 回後の描画まで数えない。ほかの操作は、すぐに数える。上のイベントを伴わないスクロール（支援技術、ページ内の検索など）も、
   * 2 回後の描画から数える（自分と製品が合わせた位置を、始まりの位置とする）
   */
  private watchShown() {
    this.unwatch()
    const stops = [watchUserInteraction(this.forget, INTERACTION_EVENTS.filter((type) => type !== "focusin"))]
    this.stopWatching = () => stops.forEach((stop) => stop())
    this.frame = requestAnimationFrame(() => {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0
        stops.push(watchUserInteraction(this.forget, ["focusin"]), this.watchScroll())
      })
    })
  }

  /**
   * 高さの変化で説明できないスクロールを、利用者の操作とする。内容の高さが変わると、ブラウザ（スクロールアンカー、範囲の端）か製品が、
   * その変化の分まで位置を合わせるため、変化の分以内の移動は数えない。画面の中の、横にスクロールする領域（表など）は、記録した横の位置（範囲が狭い場合は、その端）から
   * 動いたときに、利用者の操作とする
   */
  private watchScroll() {
    const { element, sideways } = this.place ?? {}
    if (!element || !sideways) return () => {}
    const read = () => [element.scrollTop, element.scrollHeight, element.clientHeight]
    let last = read()
    // 画面の大きさが変わった（回転など）後、ブラウザ（WebKit）が位置を合わせる移動は、高さの変化で説明できないことがある。
    // 移動のない描画が続くまで、スクロールは数えない（ほかの操作は数える）
    let resizing = 0
    const onResize = (_event?: unknown, quiet = QUIET_FRAMES) => {
      cancelAnimationFrame(resizing)
      resizing = requestAnimationFrame(() => {
        if (quiet > 1) return onResize(null, quiet - 1)
        resizing = 0
        last = read()
      })
    }
    const onScroll = ({ target }: Event) => {
      if (resizing) return onResize()
      let byReader = false
      if (target === (element === document.scrollingElement ? document : element)) {
        const next = read()
        const [moved, content, area] = next.map((value, i) => Math.abs(value - last[i]))
        last = next
        byReader = moved > content + area + 1
      } else if (target instanceof HTMLElement && this.props.root.current?.contains(target)) {
        // last は変えない（高さの変化に合わせる移動は、ほかの領域のイベントより後の描画で届くことがある）
        const left = Math.min(sideways.find(({ find }) => find?.() === target)?.left ?? 0, target.scrollWidth - target.clientWidth)
        byReader = Math.abs(target.scrollLeft - left) > 1
      }
      if (byReader && !this.props.hidden) this.forget()
    }
    document.addEventListener("scroll", onScroll, { capture: true, passive: true })
    window.addEventListener("resize", onResize)
    return () => {
      cancelAnimationFrame(resizing)
      window.removeEventListener("resize", onResize)
      document.removeEventListener("scroll", onScroll, { capture: true })
    }
  }

  private forget = () => {
    this.unwatch()
    this.place = null
    // 内容を表示した後の操作：続きの領域が届いても、フォーカスを、見えている場所の外の操作へ動かさない
    if (!this.props.hidden) this.origin = null
  }

  componentWillUnmount() {
    this.end()
    cancelAnimationFrame(this.returning)
    document.removeEventListener("click", this.onClick, true)
  }

  private unwatch() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.stopWatching?.()
    this.stopWatching = null
  }

  private end() {
    this.unwatch()
    this.place = null
    this.checked = false
  }

  private heading() {
    const root = this.props.root.current
    return root?.querySelector<HTMLElement>("h1") ?? root?.closest("[data-slot=sheet-content]")?.querySelector<HTMLElement>("[data-slot=sheet-title]") ?? null
  }

  /**
   * h1 に置いたフォーカスを、元の操作へ戻す。見つからない場合は、続く描画でも数回だけ探す。作り直した入力欄は、名前（aria-labelledby）を、
   * 文書に入った後の effect で付けることがある（Base UI の Field）。どの effect で付けるかには依存しない。
   * フォーカスが h1 を離れたか、利用者が押したか（onClick）、内容をまた隠した場合は、やめる
   */
  private returnFocus(tries = 5) {
    this.returning = 0
    const { origin } = this
    if (!origin || this.props.hidden) return
    const target = document.activeElement === this.heading() ? origin.find() : null
    if (target) {
      // 自分で移すフォーカスを、利用者の操作として扱わない（続きの読み込みを待つ間も、位置の記録を残す）
      this.unwatch()
      target.focus({ preventScroll: true })
      if (this.place) this.watchShown()
    }
    if (origin.selection && target && target === document.activeElement) (target as HTMLInputElement).setSelectionRange(...origin.selection)
    if (!target && tries && document.activeElement === this.heading()) this.returning = requestAnimationFrame(() => this.returnFocus(tries - 1))
    // 続きの読み込みを待つ間は、読み込みが終わってから、もう一度探す（操作が、続きの領域の中にある場合）。利用者が操作していた場合は、探さない
    else if (target || !this.props.settling || !this.place || document.activeElement !== this.heading()) this.origin = null
  }

  /**
   * 縦にスクロールする要素。横だけにスクロールする要素も overflow-y は auto になるため、内容が縦にはみ出していることも確かめる。
   * はみ出しているだけの要素より、利用者がスクロールした外側の要素を選ぶ（内側の要素の、わずかなはみ出しを選ばない）
   */
  private scroller() {
    const page = document.scrollingElement as HTMLElement | null
    if (this.props.scrollElement) return this.props.scrollElement() ?? page
    const areas: HTMLElement[] = []
    for (let el = this.props.root.current?.parentElement ?? null; el && el !== document.body; el = el.parentElement)
      if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) areas.push(el)
    if (page) areas.push(page)
    return areas.find((el) => el.scrollTop > 0) ?? areas[0] ?? null
  }

  /** その要素の、見える範囲の上端（App Shell の overlay では、上に重なるヘッダーの下端） */
  private edge(element: HTMLElement | null) {
    return element && element !== document.scrollingElement ? element.getBoundingClientRect().top + coverOf(element, "top") : 0
  }

  /**
   * 見える範囲の上端にかかる領域と、その上端からの距離。上端が領域の下（次の領域との間の余白など）にある場合は、領域の下端からの距離（past）。
   * 領域より上（見出しと条件）を見ている場合は、スクロールの量
   */
  private read() {
    const element = this.scroller()
    const edge = this.edge(element)
    const above = sectionsIn(this.props.root.current).filter((s) => s.getBoundingClientRect().top <= edge + 1)
    // 近い順に、見出しで 1 つに決まる領域を探す
    let section: NonNullable<RecheckReturn["place"]>["section"] = null
    for (let i = above.length - 1; i >= 0 && !section; i--) {
      const find = identify(this.props.root, above[i], sectionTitle)
      const box = above[i].getBoundingClientRect()
      if (find) section = { find, offset: box.top - edge, past: edge - box.bottom }
    }
    return { conditions: this.props.conditions, element, top: element?.scrollTop ?? 0, section, sideways: readSideways(this.props.root) }
  }

  private show(place: NonNullable<RecheckReturn["place"]>) {
    // 読み込み中の表は、列の幅も範囲も狭い。読み込みが終わった後の呼び出しで、元の位置になる（範囲が狭くなった場合は、ブラウザが端までにする）
    for (const { find, left } of place.sideways) {
      const area = find?.()
      area?.scrollTo({ left, behavior: "instant" })
    }
    // 読み込み中の表示は短く、同じ要素を選び直せないことがあるため、位置を読んだ要素を使う
    const { element } = place
    if (!element) return
    if (!place.section) {
      this.scrollTo(element, place.top)
      return
    }
    const { find, offset, past } = place.section
    const box = find()?.getBoundingClientRect()
    if (!box) return
    const edge = this.edge(element)
    this.scrollTo(element, element.scrollTop + (past >= 0 ? box.bottom - edge + past : box.top - edge - (-offset < box.height ? offset : 0)))
  }

  /**
   * 今と同じ位置を設定しても、WebKit は、続けて行うスクロールアンカーの調整を取りやめない（上の領域が高くなった分だけ動く）。
   * 1px 違う位置を先に設定して、必ずスクロールの位置を変える。描画の前に元へ戻すため、見えない。
   * instant：製品が scroll-behavior: smooth を設定していても、すぐに動かす（動きの途中を、利用者のスクロールとして数えない）
   */
  private scrollTo(element: HTMLElement, top: number) {
    element.scrollTo({ top: top > 1 ? top - 1 : top + 1, behavior: "instant" })
    element.scrollTo({ top, behavior: "instant" })
  }

  render() {
    return null
  }
}

export { captureListPosition, getRecordNeighbors, RecheckReturn, useListPositionRestore, watchUserInteraction }
export type { ListPosition, RecordNeighbors }
