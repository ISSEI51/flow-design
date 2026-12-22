import { useEffect, useLayoutEffect, useRef } from "react"

import { dateStringIn, type AnalysisContext, type WorkspaceId } from ".."
import { useReferenceSignal } from "../adapter"

// 集計の文脈（今日、タイムゾーン、週の始まり、会計年度）を取得し直す時期と、取得し直しに失敗したときのフォーカス（プレビュー専用）。
// Analytics の 3 つの画面（analytics-base.tsx）と Strategic Dashboard（strategic-preview.tsx）が使う。

/**
 * 組織の設定（タイムゾーン、週の始まり、会計年度など）が変わるたびに増える番号（業務データの変更の知らせのうち、組織の記録の変更）。
 * 集計の文脈を、業務データのほかの変更では取得し直さない画面（Strategic Dashboard）が、文脈の取得の条件に使う
 */
export function useWorkspaceSettingsSignal(workspaceId: WorkspaceId | null): number {
  return useReferenceSignal((e) => e.type === "data" && e.workspaceId === workspaceId && e.entity === "workspace")
}

/**
 * 読み込んだ集計の文脈の今日が、模擬の時計の日付と異なったら（組織の日付が変わったら）、文脈を取得し直す。
 * 日付は、読み込んだ文脈のタイムゾーン（サーバーが今日を求めたタイムゾーン）で求める。認可の情報の組織のタイムゾーンは使わない
 * （ほかのセッションがタイムゾーンを変えても、認可の変更の知らせは届かず、古いままになる。item 60 のフォローアップのレビューの L2）。
 * 取得の条件に現在の時刻を含めない（時計が進むたびに取得中の要求を取り消さない。item 60 のレビューの 3）。
 * 同じタイムゾーンの同じ日付への取得し直しは 1 回だけにする（応答の今日が時計の日付と一致しない場合に、取得し直しを繰り返さない）。
 * 記録はタイムゾーンと日付の組にする（東京で 11/26 を取得した後に、タイムゾーンがホノルルに変わった場合も、ホノルルの 11/26 で取得し直す。
 * PR #139 のレビューの L1）
 */
export function useReloadOnWorkspaceDay(result: { status: string; reload: () => void }, context: Pick<AnalysisContext, "timeZone" | "today"> | undefined, now: number) {
  const day = context ? dateStringIn(context.timeZone, now) : null
  const behind = result.status === "ready" && context !== undefined && day !== context.today
  const key = context && day !== null ? `${context.timeZone} ${day}` : null
  const requested = useRef<string | null>(null)
  const { reload } = result
  useEffect(() => {
    if (!behind || key === null || requested.current === key) return
    requested.current = key
    reload()
  }, [behind, key, reload])
}

/**
 * 画面の入口の表示。hidden：権限がない。access-error：認可を確かめられない。failure：集計の文脈の取得の失敗。
 * pending：認可の確認と、文脈の取得の間。content：画面の内容
 */
export type ContextDisplay = "hidden" | "access-error" | "failure" | "pending" | "content"

/**
 * 集計の文脈の取得し直しに失敗してから、画面の内容を再び表示するまでの、表示の置き換えでのフォーカス。
 * 表示を置き換えて、フォーカスしていた要素が文書から外れた（フォーカスが body に移った）場合だけ、次の表示の h1 へ移す。
 * - 対象：内容から失敗の表示への置き換えと、その後、内容を再び表示するまでの置き換え（再試行の後の読み込み中の表示、再試行の失敗、
 *   業務データや組織の設定の変更の知らせで取得し直した後の内容）。PR #139 のレビューの M2
 * - 最初の読み込みの失敗の再試行と、各領域の再試行は、対象にしない（別に扱う）
 * - 利用者がフォーカスをほかへ移した場合（内容の外の Sidebar、Header など）と、フォーカスがどこにもなかった（body）場合は、動かさない。
 *   フォーカスのある要素を document の focusin で記録する。フォーカスが要素から離れて、移る先がない（body）ままになった場合は、
 *   body を記録する（利用者がフォーカスを受けない場所を押した。ウィンドウからフォーカスが離れただけの場合は、要素がフォーカスを持ったまま）
 * - 移すときは、スクロールしない（preventScroll。内容を表示していた位置のまま、読み上げとキーボードの位置だけを h1 に置く）
 * heading を、内容以外の表示の h1 に渡す。内容の表示の h1 は、同じ親の中から探す（App Shell の main の h1 と同じ規則）
 */
export function useFocusAcrossContextDisplays(display: ContextDisplay) {
  const heading = useRef<HTMLHeadingElement>(null)
  const container = useRef<Element | null>(null)
  const focused = useRef<Element | null>(null)
  const previous = useRef(display)
  const recovering = useRef(false)
  useEffect(() => {
    focused.current = document.activeElement
    let timer = 0
    const onFocusIn = (event: FocusEvent) => {
      focused.current = event.target as Element
    }
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget) return
      const target = event.target
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const active = document.activeElement
        if (focused.current === target && (!active || active === document.body)) focused.current = document.body
      })
    }
    document.addEventListener("focusin", onFocusIn)
    document.addEventListener("focusout", onFocusOut)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("focusin", onFocusIn)
      document.removeEventListener("focusout", onFocusOut)
    }
  }, [])
  useLayoutEffect(() => {
    const h1 = heading.current
    // 内容の表示の h1 を探す親（内容以外の表示と、内容の表示は、同じ親の子になる）
    if (h1) container.current = h1.closest('[data-slot="page-layout"]')?.parentElement ?? null
    const from = previous.current
    previous.current = display
    if (from === display) return
    if (from === "content" && display === "failure") recovering.current = true
    if (!recovering.current) return
    if (display === "content" || display === "hidden") recovering.current = false
    const removed = focused.current
    if (!removed || removed === document.body || removed.isConnected) return
    const active = document.activeElement
    if (active && active !== document.body) return
    const next = display === "content" ? container.current?.querySelector<HTMLElement>("h1") : h1
    if (!next) return
    if (!next.hasAttribute("tabindex")) next.setAttribute("tabindex", "-1")
    next.focus({ preventScroll: true })
  })
  return heading
}
