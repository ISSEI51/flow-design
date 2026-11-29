import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react"

import { useNavigationGuard } from "@/patterns/unsaved-changes"

import { destinationIdentity, parseHref, toHref, type ReferenceDestination } from "../routes"

// Pages の共通の基盤：プレビューのルーター（製品側のコードの例。Registry には含めない）。
// 型付きの移動先（ReferenceDestination）を、URL のハッシュ（#/<catalog の ID>?route=...）に対応させる。
// 方式は、Forms & Workflows の検証画面の forms-router.ts と、横断の検証画面の pi-router.ts と同じである
// （docs/web/patterns/unsaved-changes.md の「ルーターとの接続」、docs/web/patterns/list-and-detail.md の「一覧への復帰」）。
//
// - アプリの中の移動（リンク、ボタン、通知、Drill-down）：confirmNavigation(proceed) を通してから pushState する。
//   画面の状態（destination）は、確認が許可された後にだけ変える。
// - ブラウザの戻る・進む：popstate の時点で URL はすでに変わっている。未保存の変更がある場合は、history.go(-delta) で
//   元の項目に戻してから確かめ、許可されたら history.go(delta) で改めて移動する。
//   未保存の変更の有無は、confirmNavigation の戻り値で判断する（hasUnsavedChanges の値は、入力の直後は古い場合がある）。
// - 履歴の項目ごとに、位置（fdRefIdx）と、移動の元の項目の位置（fdRefFrom）を記録する。
// - 履歴の項目に来た経路（arrival）を持つ。pop（戻る・進む）のときだけ、一覧の記録（records）を復元に使う。
//   push と replace（Sidebar、リンクから新しく開いた）は、新しい状態から始める。
// - 一覧の記録（records）は、履歴の項目ごとに、記録したときのスコープと組でメモリに持つ。read は、スコープが一致する
//   記録だけを返す（別の利用者、別の組織、別の認可の版で記録した内容を、現在の画面に復元しない）。
// - force は、確認なしで移動する。認可の失効と、別の利用者への切り替えの後（releaseAll() の後）にだけ使う。
// - replaceParams は、同じ画面（同じ route、同じ履歴の項目）の条件だけを、確認なしで URL に反映する
//   （docs/web/patterns/drill-down.md、data-browsing.md の「条件は history.replaceState で同期する」）。画面は作り直されない。
// プレビューの制約：プレビューの別のページへ戻る場合は、プレビューの一覧が先に画面を切り替えるため、確認できない。

type Marks = { fdRefIdx?: number; fdRefFrom?: number }
const indexOf = (state: unknown) => ((state ?? {}) as Marks).fdRefIdx
const fromOf = (state: unknown) => ((state ?? {}) as Marks).fdRefFrom ?? null

/** 履歴の項目に来た経路。initial：最初の表示。push、replace：アプリの中の移動。pop：ブラウザの戻る・進む */
export type Arrival = "initial" | "push" | "replace" | "pop"

export type NavigateOptions = {
  replace?: boolean
  /** 未保存の変更の確認で、移動をやめた場合に呼ぶ */
  onCancel?: () => void
  /** 実際に移動したときだけ呼ぶ */
  onNavigated?: () => void
}

export type EntryRecords = {
  /** この履歴の項目の記録。スコープが一致する場合だけ返す */
  read: <T>(name: string, scope: string) => T | null
  write: <T>(name: string, scope: string, value: T) => void
  /** 記録を消す。name を省略すると、この履歴の項目のすべての記録を消す */
  clear: (name?: string) => void
}

/** 移動先。null は、プレビューのページの最初の表示（URL に route がない状態） */
type Target = ReferenceDestination | null

export type ReferenceRouter = {
  /** URL の基点（catalog の ID） */
  base: string
  /** 現在の移動先。URL に移動先がない、または解釈できない場合は null */
  destination: ReferenceDestination | null
  /** URL に route の指定があるか（指定があるのに destination が null の場合は、解釈できない URL） */
  hasRoute: boolean
  /** 現在の履歴の項目の位置、移動の元の位置、来た経路 */
  entry: { index: number; from: number | null; arrival: Arrival }
  href: (destination: Target) => string
  /** 未保存の変更の確認を通して移動する */
  navigate: (destination: Target, options?: NavigateOptions) => void
  /** 確認なしで移動する（認可の失効、別の利用者への切り替えの後だけ） */
  force: (destination: Target, options?: { replace?: boolean }) => void
  /**
   * 表示中の画面の条件（絞り込み、並び順、ページ、表示の方式、開いている項目など）を、URL に反映する。
   * 同じ履歴の項目を置き換える。未保存の変更の確認を通さない（画面を離れないため）。画面は作り直されず、新しい params を受け取る。
   * entry.arrival は変えない（来た経路は、同じ画面の間は変わらない）。
   * route、または対象（必須の項目。data.detail の customerId など）が表示中の画面と異なる場合は、画面の移動であるため、
   * navigate(destination, { replace: true }) と同じになる（確認を通し、画面を作り直す）。
   * 必須ではない項目で、編集中の対象を替える場合（admin.roles の roleId、mode など）は、呼ぶ前に、画面が
   * useNavigationGuard().confirmNavigation で未保存の変更を確かめる
   */
  replaceParams: (destination: ReferenceDestination) => void
  /** アプリの中から開いた画面は、履歴を 1 つ戻る（一覧の状態を復元できる）。直接開いた画面は、fallback へ移動する */
  back: (fallback: Target) => void
  /** リンクの属性。修飾キー付きのクリック（新しいタブ）は、ブラウザに任せる */
  linkProps: (destination: Target) => { href: string; onClick: (event: MouseEvent) => void }
  records: EntryRecords
}

// 履歴の項目ごとの記録。ページのメモリの中だけに持つ（再読み込みで失われる）。キーは `${base}#${index}`
const store = new Map<string, Map<string, { scope: string; value: unknown }>>()

/** base の、位置が from 以降の履歴の項目の記録を消す */
function discardRecords(base: string, from: number) {
  for (const key of [...store.keys()]) {
    const [b, i] = key.split("#")
    if (b === base && Number(i) >= from) store.delete(key)
  }
}

/** base の記録をすべて消す（模擬のデータを初期の状態に戻したとき） */
export function clearEntryRecords(base: string) {
  for (const key of [...store.keys()]) if (key.startsWith(`${base}#`)) store.delete(key)
}

type State = { destination: ReferenceDestination | null; hasRoute: boolean; index: number; from: number | null; arrival: Arrival }

const hrefOf = (base: string, destination: Target) => (destination ? toHref(base, destination) : `#/${base}`)
const routeInHash = (hash: string) => new URLSearchParams(hash.split("?")[1] ?? "").has("route")
/** ハッシュが、このプレビューのページ（base）のものか。別のページの ID が、この ID で始まる場合と区別する */
const isOwnHash = (base: string, hash: string) => hash.replace(/^#\/?/, "").split("?")[0] === base

/**
 * initial：URL に移動先がない場合に開く移動先。null の場合は、移動先のない状態（プレビューのページの最初の表示）のままにする
 */
export function useReferenceRouter({ base, initial }: { base: string; initial: Target }): ReferenceRouter {
  const guard = useNavigationGuard()
  const guardRef = useRef(guard)
  useEffect(() => {
    guardRef.current = guard
  })
  const read = useCallback((): ReferenceDestination | null => (typeof window === "undefined" ? null : parseHref(base, window.location.hash)), [base])
  const [state, setState] = useState<State>(() => ({
    destination: read() ?? (typeof window !== "undefined" && routeInHash(window.location.hash) ? null : initial),
    hasRoute: typeof window !== "undefined" && routeInHash(window.location.hash),
    index: typeof window === "undefined" ? 0 : (indexOf(window.history.state) ?? 0),
    from: typeof window === "undefined" ? null : fromOf(window.history.state),
    arrival: "initial",
  }))
  const index = useRef(state.index)
  const ignore = useRef(0)
  const bypass = useRef(false)

  // 最初の表示：履歴の項目に位置を付ける。URL に移動先がなければ、initial の URL に置き換える
  useEffect(() => {
    const marked = indexOf(window.history.state) !== undefined
    // URL に route の指定がある場合（解釈できない場合を含む）は、URL を置き換えない
    const keep = routeInHash(window.location.hash) || initial === null
    if (marked && keep) return
    window.history.replaceState({ ...(window.history.state ?? {}), fdRefIdx: index.current }, "", keep ? window.location.href : toHref(base, initial))
    // initial は、最初の表示のときだけ使う（後から変わっても、URL を置き換えない）
  }, [base])

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      if (!isOwnHash(base, window.location.hash)) return
      // 位置の印がない項目は、利用者が URL を書き換えて作った新しい項目である。現在の次の位置として扱う
      const marked = indexOf(event.state)
      const next = marked ?? index.current + 1
      if (ignore.current > 0) {
        ignore.current--
        return
      }
      const delta = next - index.current
      // この履歴の項目を、現在の画面として受け入れる
      const accept = () => {
        bypass.current = false
        const from = marked === undefined ? index.current : fromOf(event.state)
        if (marked === undefined) {
          // 新しい項目ができると、進む方向の履歴の項目は、ブラウザが捨てる。同じ位置の前の項目の記録も捨てる
          discardRecords(base, next)
          window.history.replaceState({ ...(window.history.state ?? {}), fdRefIdx: next, fdRefFrom: from }, "")
        }
        index.current = next
        // URL の書き換えで開いた項目は、新しく開いた画面として扱う（一覧の記録を復元しない）
        setState({ destination: read(), hasRoute: routeInHash(window.location.hash), index: next, from, arrival: marked === undefined ? "push" : "pop" })
      }
      if (bypass.current || delta === 0) {
        accept()
        return
      }
      // 未保存の変更の有無は、confirmNavigation の戻り値（イベントの時点の登録）で判断する。
      // useNavigationGuard().hasUnsavedChanges は React の state であり、入力の直後は、次の描画が終わるまで前の値のままである。
      // その値で判断すると、入力の直後の戻る操作で、確かめずに入力を失う
      let deferred = false
      const moved = guardRef.current.confirmNavigation(() => {
        if (!deferred) {
          accept()
          return
        }
        bypass.current = true
        window.history.go(delta)
        // 移動が起きなかった（履歴の項目がない）場合に、印を残さない。残すと、次の戻る・進むで確かめずに移動してしまう
        window.setTimeout(() => (bypass.current = false), 1000)
      })
      if (!moved) {
        // 確認が開いた：元の項目に戻す。許可されたら、上の処理で改めて移動する
        deferred = true
        ignore.current++
        window.history.go(-delta)
      }
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [base, read])

  const go = useCallback(
    (destination: Target, replace: boolean) => {
      const from = index.current
      const href = hrefOf(base, destination)
      if (replace) window.history.replaceState({ fdRefIdx: index.current, fdRefFrom: fromOf(window.history.state) }, "", href)
      else {
        index.current += 1
        // 進む方向の履歴の項目は、ブラウザが捨てる。その項目の記録も捨てる（同じ位置の新しい項目に、前の記録を復元しない）
        discardRecords(base, index.current)
        window.history.pushState({ fdRefIdx: index.current, fdRefFrom: from }, "", href)
      }
      setState({ destination, hasRoute: destination !== null, index: index.current, from: fromOf(window.history.state), arrival: replace ? "replace" : "push" })
    },
    [base]
  )

  const navigate = useCallback<ReferenceRouter["navigate"]>(
    (destination, { replace = false, onCancel, onNavigated } = {}) => {
      guardRef.current.confirmNavigation(
        () => {
          go(destination, replace)
          onNavigated?.()
        },
        { onCancel }
      )
    },
    [go]
  )

  const force = useCallback<ReferenceRouter["force"]>((destination, { replace = false } = {}) => go(destination, replace), [go])

  const current = useRef(state.destination)
  useEffect(() => {
    current.current = state.destination
  })
  const replaceParams = useCallback<ReferenceRouter["replaceParams"]>(
    (destination) => {
      const shown = current.current
      if (shown && shown.route === destination.route && destinationIdentity(shown) === destinationIdentity(destination)) {
        // 同じ画面の条件の変更：URL だけを置き換える。来た経路（arrival）と、履歴の項目の位置は変えない
        window.history.replaceState({ fdRefIdx: index.current, fdRefFrom: fromOf(window.history.state) }, "", hrefOf(base, destination))
        setState((prev) => ({ ...prev, destination, hasRoute: true }))
      } else navigate(destination, { replace: true })
    },
    [base, navigate]
  )

  const back = useCallback<ReferenceRouter["back"]>(
    (fallback) => {
      // アプリの中の移動で開いた項目（移動の元の位置がある）は、ブラウザの戻ると同じ動作にする（確認は popstate で行う）
      if (fromOf(window.history.state) !== null && index.current > 0) window.history.back()
      else navigate(fallback, { replace: true })
    },
    [navigate]
  )

  const href = useCallback((destination: Target) => hrefOf(base, destination), [base])

  const linkProps = useCallback<ReferenceRouter["linkProps"]>(
    (destination) => ({
      href: hrefOf(base, destination),
      onClick: (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        navigate(destination)
      },
    }),
    [base, navigate]
  )

  const records = useMemo<EntryRecords>(() => {
    const key = `${base}#${state.index}`
    return {
      read: <T,>(name: string, scope: string) => {
        const record = store.get(key)?.get(name)
        return record && record.scope === scope ? (record.value as T) : null
      },
      write: (name, scope, value) => {
        let entry = store.get(key)
        if (!entry) store.set(key, (entry = new Map()))
        entry.set(name, { scope, value })
      },
      clear: (name) => {
        if (name === undefined) store.delete(key)
        else store.get(key)?.delete(name)
      },
    }
  }, [base, state.index])

  return useMemo(
    () => ({ base, destination: state.destination, hasRoute: state.hasRoute, entry: { index: state.index, from: state.from, arrival: state.arrival }, href, navigate, force, replaceParams, back, linkProps, records }),
    [base, state, href, navigate, force, replaceParams, back, linkProps, records]
  )
}
