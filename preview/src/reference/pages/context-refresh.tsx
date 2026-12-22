import { useEffect, useLayoutEffect, useRef, type RefObject } from "react"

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
 * 同じ日付への取得し直しは 1 回だけにする（応答の今日が時計の日付と一致しない場合に、取得し直しを繰り返さない）
 */
export function useReloadOnWorkspaceDay(result: { status: string; reload: () => void }, context: Pick<AnalysisContext, "timeZone" | "today"> | undefined, now: number) {
  const day = context ? dateStringIn(context.timeZone, now) : null
  const behind = result.status === "ready" && context !== undefined && day !== context.today
  const requested = useRef<string | null>(null)
  const { reload } = result
  useEffect(() => {
    if (!behind || day === null || requested.current === day) return
    requested.current = day
    reload()
  }, [behind, day, reload])
}

/**
 * 表示中の画面の内容を、取得の失敗の表示（見出しと DataRegionError）に置き換えたときのフォーカス。
 * 置き換えで外れた内容の中にフォーカスがあった場合だけ、失敗の表示の見出しへ移す（body に残さない）。
 * 内容の外（Sidebar、Header など）にフォーカスがある場合と、フォーカスがどこにもなかった（body）場合は、動かさない。
 * - recorder を、内容と同じ親の中で、内容より前に置く。内容が外れるとき、フォーカスのある要素を記録する（外れる部品の layout effect の後片付けは、
 *   兄弟の順に動き、それぞれの要素を文書から外す前に動く。内容の後に置くと、内容の要素が外れた後に記録し、フォーカスは body になっている）
 * - heading を失敗の表示の h1 に渡す。記録は、記録した commit の中だけで使う（ほかの理由で内容が外れた記録を、後の失敗で使わない）
 */
export function useFocusAfterContentRemoval(failed: boolean) {
  const removed = useRef<Element | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const element = removed.current
    removed.current = null
    if (!failed || !element || element.isConnected) return
    const active = document.activeElement
    if (active && active !== document.body) return
    const h1 = heading.current
    if (!h1) return
    if (!h1.hasAttribute("tabindex")) h1.setAttribute("tabindex", "-1")
    h1.focus({ preventScroll: true })
  })
  return { heading, recorder: <RemovalRecorder target={removed} /> }
}

function RemovalRecorder({ target }: { target: RefObject<Element | null> }) {
  useLayoutEffect(
    () => () => {
      target.current = document.activeElement
    },
    [target]
  )
  return null
}
