"use client"

import * as React from "react"
import { CalendarRange, Filter, TriangleAlert } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { useDelayedFlag, type BrowseDataStatus } from "@/patterns/browse-data"
import { DataRefreshIndicator, DataRegionError, LoadingReveal } from "@/patterns/data-states"
import { Section, SectionActions, SectionDescription, SectionHeader, SectionHeading, SectionTitle } from "@/patterns/section-layout"
import { cn } from "@/lib/utils"

// Flow Design Analysis Region（Patterns / Data Analysis / Dashboard Layout）
// ダッシュボードの 1 つの分析の領域（Chart、Table、指標のまとまり）。定義は docs/web/patterns/dashboard-layout.md を参照。
//
// - Section Layout の Section の上に、領域ごとのデータの状態（読み込み、再取得、取得失敗）と、領域に適用する条件の表示を加える。
//   独立した領域は、個別に読み込み、再取得、エラーの表示ができる（ほかの領域を隠さない）。
// - Card で囲まない。区切りは余白、文字の強弱、必要な場合だけ細い境界線（divider）。
// - 個別の操作（集計単位、表示形式）は actions で見出しの右に置く。ページ全体の条件はここに置かない。
// - 全体条件と異なる条件（例外の期間、個別の絞り込み）は、conditions に AnalysisScopeNote を渡して、見出しの近くで示す。
// - 再取得の間は前の結果を薄くせずに残し、200ms 後から、見出しの右の確保した場所に「更新中」を示す。
//   操作の制限など安全性に必要な処理は、製品が status（useBrowseData の canOperate）ですぐに行う。
//   表示中の結果の条件（staleLabel）は、「更新中」を押して開く Popover で全文を示し、領域の aria-describedby で関連付ける。
//   見出しの行には並べない（狭い画面で折り返して見出しが高くなり、下の操作が動くため）。title 属性だけに頼らない。
//   「更新中」か Popover にフォーカスがある間に再取得が終わったら、フォーカスを領域の見出しへ移す（見えなくなる要素に残さない）。
// - 前の結果を残す再取得の失敗（error の variant が warning で、status が error でない）は、「更新中」と同じ確保した場所に「更新失敗」を示す。
//   何を更新できなかったか、前の結果を表示していること、再試行は、押して開く Popover で示し、文は role="alert" で読み上げる。
//   内容の上に知らせを置かない（内容と下の領域の位置を変えない）。
//   再取得の間（status が refreshing）は、失敗が残っていても「更新中」だけを示し、失敗の Popover を閉じる。同じ失敗をもう一度読み上げない。
// - 再試行を押すと、失敗の表示はなくなる。失敗の表示にフォーカスがあった場合は、領域の見出しへ移す（body に落とさない）。
//   Popover が閉じ終わる前にもう一度失敗した場合は、「更新失敗」へ戻す（次の再試行がそこにある）。
// - 上の領域が読み込み中の間は、下の領域を deferred にする（revealOrder）。操作は同じ大きさの Skeleton にし、内容は出さない。
//   内容がある場合は、見えない状態で置いて同じ大きさの Skeleton を重ね、領域の高さを、内容を示した後と同じにする（v0.1.2）。
//   読み込みが終わって上の領域の高さが変わっても、押せる操作が動かない（押した場所に別の操作が来ない）。
//   deferred の領域の取得の失敗は、待たずに示す。再試行は、位置が決まるまで押せる無効（aria-disabled）にし、押すと理由を示す（v0.1.2）。

function AnalysisRegion({
  title,
  description,
  actions,
  conditions,
  status = "ready",
  error,
  staleLabel,
  stalePrefix = "表示中：",
  refreshLabel = "更新中",
  refreshFailedLabel = "更新失敗",
  retryLabel = "再試行",
  retryWaitLabel = "上の領域の読み込みの後に再試行できます",
  deferred = false,
  children,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Section>, "title"> & {
  title: React.ReactNode
  description?: React.ReactNode
  /** この領域だけの操作（集計単位、表示形式、Group by） */
  actions?: React.ReactNode
  /** この領域に適用する、全体条件と異なる条件（AnalysisScopeNote） */
  conditions?: React.ReactNode
  /** 領域のデータの状態（useBrowseData の status） */
  status?: BrowseDataStatus
  /**
   * 取得の失敗。destructive（既定）の場合は、古い条件の内容を表示しない。
   * variant が warning（前の内容を表示している、再取得の失敗）の場合は内容も表示し、失敗は見出しの右の確保した場所に示す（内容を動かさない）。
   * status が error の場合（表示する内容がない）と、placement が content の場合は、内容の場所に DataRegionError で示す。
   * placement="content" は、領域の一部をまだ 1 度も取得できず、その説明を内容と一緒に最初から示す場合に使う
   */
  error?: { title: React.ReactNode; description?: React.ReactNode; onRetry?: () => void; variant?: "destructive" | "warning"; placement?: "header" | "content" } | null
  /**
   * 再取得の間に表示している前の結果の条件（「2026/10/01〜2026/10/31・関東の結果」）。
   * 前の結果を残す場合に、どの条件の結果かを誤認させないよう、更新中の表示に添える。
   * アカウント、ワークスペース、権限の境界をまたいだ前の結果は表示しない（useBrowseData の scopeKey）
   */
  staleLabel?: React.ReactNode
  /** 再取得中の前の条件の接頭辞。未指定時は従来の日本語を表示する */
  stalePrefix?: string
  /** 再取得中の表示。未指定時は従来の日本語を表示する */
  refreshLabel?: React.ReactNode
  /**
   * 前の結果を残す再取得の失敗の表示（見出しの右。押すと内容と再試行を示す）。未指定時は日本語を表示する。
   * 場所は、refreshLabel の表示と、長い方の幅で確保する
   */
  refreshFailedLabel?: React.ReactNode
  /** エラー領域の再試行ボタン。未指定時は従来の日本語を表示する */
  retryLabel?: string
  /** deferred の間に、再試行を押したときに示す理由（v0.1.2）。未指定時は日本語を表示する */
  retryWaitLabel?: string
  /**
   * 上の領域が読み込み中で、この領域の位置がまだ決まらない（revealOrder）。
   * 読み込み中として示し、操作（actions）は同じ大きさの Skeleton にして押せなくし、内容は出さない。
   * 内容の場所のエラーは待たずに示す（ほかの領域の状態に依存させない）。見出しの右の「更新失敗」は、前の内容と一緒に後から示す。再試行は、位置が決まるまで押せる無効（aria-disabled）にし、押すと理由を示す
   */
  deferred?: boolean
}) {
  // 内容を表示できない失敗（destructive）。deferred の間も、エラーは読み込み中にしない（aria-busy で読み上げを遅らせない）
  const failed = Boolean(error) && error?.variant !== "warning"
  // 前の内容を残す再取得の失敗。見出しの右の確保した場所に示す。deferred の間は、前の内容を示さないため、内容と一緒に後から示す
  const inHeader = error?.variant === "warning" && status !== "error" && error.placement !== "content"
  const failureKept = inHeader && !deferred
  // 再取得の間は「更新中」だけを示す（同じ場所に重ねない）。200ms の待ちの間も、失敗の表示は外す（再試行が始まったことを示す）
  const refreshFailed = failureKept && status !== "refreshing"
  // 失敗の文（role="alert"）は、「更新失敗」を示したときに置き、失敗がなくなるまで残す。再取得の間に外して置き直すと、同じ文をもう一度読み上げる
  const [announced, setAnnounced] = React.useState(false)
  if (announced !== (refreshFailed || (announced && failureKept))) setAnnounced(!announced)
  const loading = (deferred && !failed) || status === "loading" || status === "idle"
  // 更新中の表示は 200ms 遅らせ、短い再取得（リアルタイムの更新など）でちらつかせない。
  // 数値と文字のコントラストを保つため、内容を薄くしない。更新中であることと、表示中の結果の条件を文字で示す。
  const stale = useDelayedFlag(status === "refreshing", 200)
  const showContent = !deferred && (!error || error.variant === "warning")
  // 表示中の結果の条件を、領域の説明として関連付ける（aria-describedby）。表示している間だけ参照する
  const staleId = `analysis-region-stale-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const staleShown = Boolean(stale && staleLabel)
  // 条件の Popover。再取得が終わったら閉じる（次の再取得で、開いたまま現れない。内容が変わった後の文を残さない）
  const [open, setOpen] = React.useState(false)
  if (open && !staleShown) setOpen(false)
  // 再取得が終わると「更新中」は見えなくなり、フォーカスを受けられない（ブラウザはフォーカスを body へ移す）。
  // 「更新中」か Popover にフォーカスがある場合は、領域の見出しへ移す（同じ領域の、見えている要素）
  const titleRef = React.useRef<HTMLHeadingElement>(null)
  const staleRowRef = React.useRef<HTMLParagraphElement>(null)
  const staleShownRef = React.useRef(staleShown)
  const focusableTitle = React.useCallback(() => {
    const heading = titleRef.current
    if (heading && !heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1")
    return heading
  }, [])
  React.useLayoutEffect(() => {
    staleShownRef.current = staleShown
    if (stale) return
    const active = document.activeElement
    if (active && staleRowRef.current?.contains(active)) focusableTitle()?.focus({ preventScroll: true })
  }, [stale, staleShown, focusableTitle])
  // 「更新失敗」の Popover。再取得が始まるか成功すると「更新失敗」は見えなくなる。「更新中」と同じく、開いたままにせず、フォーカスを見出しへ移す
  const failedId = `${staleId}-failed`
  const [failedOpen, setFailedOpen] = React.useState(false)
  if (failedOpen && !refreshFailed) setFailedOpen(false)
  const failedRowRef = React.useRef<HTMLParagraphElement>(null)
  const refreshFailedRef = React.useRef(refreshFailed)
  // 閉じる動きの間も、Popover に直前の失敗の文を残す（空にして小さくしない）
  const [opened, setOpened] = React.useState<typeof error>(null)
  const failure = refreshFailed ? error : opened
  React.useLayoutEffect(() => {
    refreshFailedRef.current = refreshFailed
    if (refreshFailed) return
    const active = document.activeElement
    if (active && failedRowRef.current?.contains(active)) focusableTitle()?.focus({ preventScroll: true })
  }, [refreshFailed, focusableTitle])
  // 内容の場所のエラーが、フォーカスを持ったまま外れた（再試行を押したなど）。同じ描画の後に、フォーカスを見出しへ移す
  const errorLostFocus = React.useRef(false)
  const onErrorFocusLost = React.useCallback(() => {
    errorLostFocus.current = true
  }, [])
  React.useLayoutEffect(() => {
    if (!errorLostFocus.current) return
    errorLostFocus.current = false
    const active = document.activeElement
    if (!active || active === document.body) focusableTitle()?.focus({ preventScroll: true })
  })
  const describedBy = [props["aria-describedby"], staleShown ? staleId : null, refreshFailed ? failedId : null].filter(Boolean).join(" ") || undefined
  return (
    <Section
      data-slot="analysis-region"
      data-status={status}
      aria-busy={loading || status === "refreshing" || undefined}
      className={className}
      {...props}
      aria-describedby={describedBy}
    >
      <SectionHeader>
        <SectionHeading>
          <SectionTitle ref={titleRef}>{title}</SectionTitle>
          {description && <SectionDescription>{description}</SectionDescription>}
          {conditions}
        </SectionHeading>
        <RegionActions deferred={deferred && Boolean(actions)}>
          {/*
            見出しの右に「更新中」の場所を確保する。表示の出し入れで、見出しの高さと幅、内容の位置を変えない。
            表示中の結果の条件（staleLabel）は、この行に並べない（どの幅でも折り返さず、下の操作を動かさない）。
            全文は、「更新中」を押して開く Popover（タッチ、キーボード）と、領域の aria-describedby（支援技術）で確かめられる。
            title 属性だけに頼らない。
            前の結果を残す再取得の失敗（「更新失敗」）も、同じ場所に重ねて置く（「更新中」と同時には示さない。幅は長い方で確保する）
          */}
          <div data-slot="analysis-region-refresh" className="grid min-w-0 max-w-full items-center justify-items-end *:col-start-1 *:row-start-1">
          <p
            ref={staleRowRef}
            data-slot="analysis-region-stale"
            data-visible={stale || undefined}
            className={cn("flex min-w-0 max-w-full items-center text-caption text-muted-foreground", !stale && "invisible")}
          >
            {staleLabel ? (
              <Popover open={open && staleShown} onOpenChange={setOpen}>
                <PopoverTrigger
                  aria-describedby={staleShown ? staleId : undefined}
                  data-slot="analysis-region-stale-trigger"
                  className="group/stale relative inline-flex shrink-0 rounded-sm outline-none focus-visible:focus-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']"
                >
                  <DataRefreshIndicator
                    active={status === "refreshing"}
                    className="text-caption underline decoration-dotted underline-offset-4 group-hover/stale:text-foreground"
                  >
                    {refreshLabel}
                  </DataRefreshIndicator>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  // Escape や外側を押して閉じた場合は「更新中」へ戻す。再取得が終わって閉じた場合は、見出しへ移す
                  finalFocus={() => (staleShownRef.current ? true : focusableTitle())}
                  data-slot="analysis-region-stale-detail"
                >
                  <p className="text-ui [overflow-wrap:anywhere] [word-break:auto-phrase]">
                    {stalePrefix}{staleLabel}
                  </p>
                </PopoverContent>
              </Popover>
            ) : (
              <DataRefreshIndicator active={status === "refreshing"} className="shrink-0 text-caption">{refreshLabel}</DataRefreshIndicator>
            )}
            {staleShown && (
              <span id={staleId} className="sr-only">
                {stalePrefix}{staleLabel}
              </span>
            )}
          </p>
          {/* 失敗したときに読み上げる文（Popover を開かなくても伝わる）。領域と「更新失敗」の説明にもする。見えなくする行の外に置く（支援技術から外さない） */}
          {failureKept && (refreshFailed || announced) && error && (
            <span id={failedId} role="alert" className="sr-only">
              <span className="block">{error.title}</span>
              {error.description && <span className="block">{error.description}</span>}
            </span>
          )}
          <p
            ref={failedRowRef}
            data-slot="analysis-region-refresh-failed"
            data-visible={refreshFailed || undefined}
            className={cn("flex min-w-0 max-w-full items-center text-caption", !refreshFailed && "invisible")}
          >
            <Popover open={failedOpen && refreshFailed} onOpenChange={(next) => {
                setFailedOpen(next)
                if (next) setOpened(error)
              }}
            >
              <PopoverTrigger
                aria-describedby={refreshFailed ? failedId : undefined}
                data-slot="analysis-region-refresh-failed-trigger"
                className="group/failed relative inline-flex shrink-0 items-center gap-0.5 rounded-sm text-warning outline-none after:absolute after:-inset-2 after:content-[''] focus-visible:focus-ring"
              >
                {/* アイコンの外側の余白（1px）の分だけ左に出し、既定の文では「更新中」（アイコンを含む）の幅に収める（見出しの行の折り返す幅を変えない） */}
                <TriangleAlert aria-hidden="true" className="-ml-0.5 size-3 shrink-0" />
                <span className="underline decoration-dotted underline-offset-4 group-hover/failed:decoration-solid">{refreshFailedLabel}</span>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                // Escape や外側を押して閉じた場合は「更新失敗」へ戻す。再試行などで失敗の表示がなくなった場合は、見出しへ移す
                finalFocus={() => (refreshFailedRef.current ? true : focusableTitle())}
                data-slot="analysis-region-refresh-failed-detail"
              >
                <PopoverHeader>
                  <PopoverTitle className="text-ui font-medium [overflow-wrap:anywhere]">{failure?.title}</PopoverTitle>
                  {failure?.description && <PopoverDescription>{failure.description}</PopoverDescription>}
                </PopoverHeader>
                {failure?.onRetry && (
                  <Button variant="outline" size="sm" className="self-start" onClick={failure.onRetry}>
                    {retryLabel}
                  </Button>
                )}
              </PopoverContent>
            </Popover>
          </p>
          </div>
          {actions}
        </RegionActions>
      </SectionHeader>
      {/* エラーは、上の領域の読み込みを待たずに示す。再試行は、領域の位置が決まるまで押せない（押すと理由を示す） */}
      {error && !inHeader && (
        <RegionError title={error.title} description={error.description} onRetry={error.onRetry} retryLabel={retryLabel} retryBlocked={deferred ? retryWaitLabel : null} variant={error.variant} onFocusLost={onErrorFocusLost} />
      )}
      {showContent && (
        <LoadingReveal loading={loading} data-region-content="" data-stale={status === "refreshing" || undefined}>
          {children}
        </LoadingReveal>
      )}
      {/*
        deferred の間は、取得済みの内容も出さない（押せる操作を、位置が決まる前に置かない）。読み込み中であることを Skeleton で示す。
        内容（取得済みの内容か、製品の読み込み中の場所）がある場合は、見えない状態で置き（inert、aria-hidden）、同じ大きさの Skeleton を重ねる。
        位置が決まって内容を示しても、領域の高さは変わらない（下の領域のエラーと再試行を動かさない。v0.1.2）
      */}
      {deferred && !failed && (
        <LoadingReveal loading data-region-content="" data-deferred="">
          {children ? (
            <div className="grid min-w-0">
              <div aria-hidden="true" inert className="invisible col-start-1 row-start-1 min-w-0">
                {children}
              </div>
              <Skeleton className="col-start-1 row-start-1 size-full" />
            </div>
          ) : (
            <Skeleton className="h-40 w-full" />
          )}
        </LoadingReveal>
      )}
    </Section>
  )
}

/**
 * 内容の場所のエラー。フォーカスを持ったまま外れるときに知らせる（取り除く前に呼ばれる、layout effect の後始末で確かめる。
 * 取り除いた後は、フォーカスは body に移っていて、エラーの中にあったかがわからない）
 */
function RegionError({ onFocusLost, ...props }: React.ComponentProps<typeof DataRegionError> & { onFocusLost: () => void }) {
  const ref = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    const element = ref.current
    return () => {
      if (element?.contains(document.activeElement)) onFocusLost()
    }
  }, [onFocusLost])
  return <DataRegionError ref={ref} {...props} />
}

/**
 * 領域の操作の行。deferred の間は、同じ配置の Skeleton に操作を見えない状態で置く（大きさは読み込みの後と同じ。押せない）。
 * 切り替えても、見出しの行の高さと幅は変わらない
 */
function RegionActions({ deferred, children }: { deferred: boolean; children: React.ReactNode }) {
  if (!deferred) return <SectionActions>{children}</SectionActions>
  // SectionActions と同じ配置（Skeleton の中身は display: contents で、この配置に並ぶ）
  return (
    <Skeleton data-pending="" className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
      {children}
    </Skeleton>
  )
}

/**
 * 上から順に、領域を出してよいかを決める（読み込みの順序）。
 * 取得している途中（loading）の領域より下の領域は deferred（true）。上の領域の読み込みが終わってから、操作と内容を出す。
 * 再取得（refreshing）と失敗（error）は、高さが決まっているため止めない。
 * 取得しない領域（idle。条件や権限で取得を始めない）も止めない（下の領域を出さないままにしない）
 */
function revealOrder(statuses: readonly BrowseDataStatus[]): boolean[] {
  let blocked = false
  return statuses.map((status) => {
    const deferred = blocked
    if (status === "loading") blocked = true
    return deferred
  })
}

/**
 * 領域に適用する条件の表示。
 * - narrowed：全体条件を引き継ぎ、さらに絞り込んでいる（「全体の条件に加えて：プラン スタンダード」）
 * - override：全体条件と異なる条件を使っている（「期間：過去12か月（全体の期間とは別）」）。見落とされないよう、文字の色を強める
 */
function AnalysisScopeNote({
  kind = "narrowed",
  className,
  children,
  ...props
}: React.ComponentProps<"p"> & { kind?: "narrowed" | "override" }) {
  const Icon = kind === "override" ? CalendarRange : Filter
  return (
    <p
      data-slot="analysis-scope-note"
      data-kind={kind}
      className={cn(
        "flex min-w-0 items-start gap-1.5 text-caption [word-break:auto-phrase]",
        kind === "override" ? "font-medium text-foreground" : "text-muted-foreground",
        className
      )}
      {...props}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

export { AnalysisRegion, AnalysisScopeNote, revealOrder }
