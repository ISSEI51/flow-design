import { Component, useEffect, useRef, type ReactNode, type RefObject } from "react"

import { dateStringIn, type AnalysisContext, type WorkspaceId } from ".."
import { useReferenceSignal } from "../adapter"

// 集計の文脈（今日、タイムゾーン、週の始まり、会計年度）を取得し直す時期と、画面の入口の表示を置き換えたときのフォーカス（プレビュー専用）。
// Analytics の 3 つの画面（analytics-base.tsx）と Strategic Dashboard（strategic-preview.tsx）が使う。フォーカスは、Operational Dashboard
// （operational-preview.tsx）も使う。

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
 * 検品用。アドレスに ?registry-only がある場合、プレビューだけが持つ補助（ContextDisplayFocus と、再確認に失敗した間に値を渡さない処理）を
 * 使わない。Registry の部品だけを使う製品と同じ条件で、Registry の画面のフォーカスと、値を隠す動作を確かめる
 */
export const registryOnly = () => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("registry-only")

/**
 * 画面の入口の表示。hidden：権限がない。access-error：認可を確かめられない。failure：集計の文脈の取得の失敗。
 * pending：認可の確認と、文脈の取得の間。content：画面の内容。
 * access-stale：画面の見出しと条件と、領域の場所の「最新の権限を確認できませんでした」（分析の画面だけ）
 */
export type ContextDisplay = "hidden" | "access-error" | "failure" | "pending" | "content" | "access-stale"

type ContextDisplayFocusProps = { display: ContextDisplay; heading: RefObject<HTMLHeadingElement | null>; children: ReactNode }

/**
 * 画面の入口の表示を置き換えて、フォーカスのあった要素が文書から外れた（フォーカスが body に移った）場合だけ、次の表示の h1 へ移す。
 * すべての表示を、この部品で囲む（同じ位置に置き、表示を置き換えても作り直されないようにする）。
 * - 対象：すべての置き換え（最初の読み込みの失敗の再試行と、認可の確認の再試行を含む）。領域ごとの再試行は、AnalysisRegion が領域の見出しへ移す
 * - フォーカスのあった要素は、置き換えの直前（DOM を変える前。getSnapshotBeforeUpdate）の document.activeElement で求める。
 *   利用者がフォーカスをほかへ移した場合（Sidebar、Header など）と、フォーカスがどこにもなかった（body）場合は、動かさない。
 *   フォーカスのあった要素が、置き換えより前に外れて body に移っていた場合も、body にあったとして動かさない。以前の focusin と focusout の
 *   記録では、要素を取り除いても focusout を送らない WebKit だけが、外れた要素を記録したままになり、h1 へ移した（PR #139 の差分のレビューの D-L2）
 * - 移すときは、スクロールしない（preventScroll。内容を表示していた位置のまま、読み上げとキーボードの位置だけを h1 に置く）
 * - Registry の画面が同じ更新で先に h1 へ移した場合（RecheckReturn。子の componentDidUpdate が先に呼ばれる）は、body ではないため、何もしない
 * heading を、内容以外の表示の h1 に渡す。内容の表示の h1 は、同じ親の中から探す（App Shell の main の h1 と同じ規則）
 */
export class ContextDisplayFocus extends Component<ContextDisplayFocusProps> {
  private container: Element | null = null

  componentDidMount() {
    this.rememberContainer()
  }

  getSnapshotBeforeUpdate(previous: ContextDisplayFocusProps): Element | null {
    return previous.display === this.props.display ? null : document.activeElement
  }

  componentDidUpdate(_props: ContextDisplayFocusProps, _state: unknown, focused: Element | null) {
    this.rememberContainer()
    if (registryOnly()) return
    if (!focused || focused === document.body || focused.isConnected) return
    const active = document.activeElement
    if (active && active !== document.body) return
    const next = this.props.heading.current ?? this.container?.querySelector<HTMLElement>("h1")
    if (!next) return
    if (!next.hasAttribute("tabindex")) next.setAttribute("tabindex", "-1")
    next.focus({ preventScroll: true })
  }

  /** 内容の表示の h1 を探す親（内容以外の表示と、内容の表示は、同じ親の子になる） */
  private rememberContainer() {
    const h1 = this.props.heading.current
    if (h1) this.container = h1.closest('[data-slot="page-layout"]')?.parentElement ?? null
  }

  render() {
    return this.props.children
  }
}
