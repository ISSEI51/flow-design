"use client"

import * as React from "react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { PressOrigin } from "@/lib/press-origin"
import { cn } from "@/lib/utils"

import { DataRefreshIndicator, DataRegionError, LoadingReveal } from "@/patterns/data-states"
import type { NotificationFeed } from "@/patterns/notification-feed"
import { NotificationList, type NotificationListProps } from "@/patterns/notification-list"
import { groupNotifications, type NotificationLike } from "@/patterns/notification-state"

// Flow Design Notification Center（Patterns / System & Account / Notifications）
// 通知センターの中身（見出し、すべて・未読の切り替え、一括既読、状態、一覧）。容器（Popover、Sheet、専用のページ）は製品が選ぶ。
// 定義は docs/web/patterns/notifications.md の「通知センター」と「状態管理」を参照。
//
// この部品が守ること
// - 開いただけでは既読にしない。一括既読は明示的な操作で、対象の範囲（「本社営業部の未読 3 件」）をボタンの名前と文で示す。
// - 初回の読み込み、通知なし、未読なし、再取得中、取得失敗、再取得の失敗、既読の更新の失敗を区別して示す。
// - 新着は「新着 N 件を表示」で加える（一覧の位置とフォーカスを動かさない）。読み上げは件数だけにし、内容を強制的に読み上げない。
// - 既読の更新の失敗は Alert で画面に残す（Toast だけにしない）。結果が不明な場合は取得し直していることを示す。
//   一部の通知が更新されなかった場合（削除された、権限を失った）は、その件数と、取得し直していることを示す。
// - 一括既読で読み込んでいない通知も対象になる場合（cursor）は、そのことを範囲の文に示す。
// - 本文の表示の可否（canViewContent）が false の通知は、本文を表示せず、集約もしない。
// - 押したボタン（一括既読、新着の表示）が消えた場合は、見出し（または最初の新着）へフォーカスを移す。
// - 下以外の向きに開いた Popover では、一覧の中をポインターで押した後に行が消えても、高さと見出しの位置を保つ（下の held）。
//
// この部品が持たないもの（製品の責務）
// - 容器の選択と開閉、通知センターの配置（Header の右側、Header がなければ Sidebar の下部）。
// - 通知を開いたときの移動（onOpen）と、移動できなかった理由の文（notice に渡す）。

type NotificationFilter = "all" | "unread"

// 最後の未読を既読にした後、残した高さをなくすまでの時間（press-origin.ts の SETTLE_MS と同じ値）
const RELEASE_MS = 500

type NotificationCenterProps<T extends NotificationLike> = Pick<
  NotificationListProps<T>,
  | "now"
  | "timeZone"
  | "onOpen"
  | "hasTarget"
  | "getTargetLabel"
  | "renderMeta"
  | "renderActions"
  | "groupTitle"
  | "showAbsoluteTime"
  | "initialExpandedFor"
  | "canViewContent"
  | "hiddenTitle"
> & {
  feed: NotificationFeed<T>
  locale?: "ja" | "en"
  title?: string
  /** 見出しの id。容器（Popover、Sheet）の aria-labelledby に使う */
  headingId?: string
  headingLevel?: 1 | 2
  /** 通知の範囲（ワークスペースの名前）。一括既読の対象の説明にも使う */
  scopeLabel?: string
  filter?: NotificationFilter
  defaultFilter?: NotificationFilter
  onFilterChange?: (filter: NotificationFilter) => void
  /** 集約してよい通知か。個別の対応が必要な通知と重要なセキュリティの通知は false を返す */
  canGroup?: (item: T) => boolean
  /** 通知を開いた結果など、一覧の上に示す文（移動できなかった理由など） */
  notice?: React.ReactNode
  /** 一覧の下に置く移動（専用のページ、通知の設定） */
  footer?: React.ReactNode
  /** 一覧のスクロールの領域。位置の復元に使う */
  scrollRef?: React.Ref<HTMLDivElement>
  /** 一覧のスクロールの領域の className（Popover では max-h-* と overflow-y-auto。Popover の中の overscroll-contain は部品が付ける） */
  scrollClassName?: string
  /** 初回の読み込みの Skeleton の行の数 */
  loadingRows?: number
  className?: string
}

function NotificationCenter<T extends NotificationLike>({
  feed,
  locale = "ja",
  title,
  headingId,
  headingLevel = 2,
  scopeLabel,
  filter: filterProp,
  defaultFilter = "all",
  onFilterChange,
  canGroup,
  notice,
  footer,
  scrollRef,
  scrollClassName,
  loadingRows = 3,
  className,
  now,
  timeZone,
  canViewContent,
  ...listProps
}: NotificationCenterProps<T>) {
  const en = locale === "en"
  title ??= en ? "Notifications" : "お知らせ"
  const [ownFilter, setOwnFilter] = React.useState<NotificationFilter>(defaultFilter)
  const filter = filterProp ?? ownFilter
  const setFilter = (next: NotificationFilter) => {
    setOwnFilter(next)
    onFilterChange?.(next)
  }
  const generatedId = React.useId()
  const titleId = headingId ?? `${generatedId}-title`
  const rangeId = `${generatedId}-range`
  const headingRef = React.useRef<HTMLHeadingElement>(null)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const Heading = headingLevel === 1 ? "h1" : "h2"

  // 下以外の向きに開いた Popover は、内容が低くなると、トリガーに合わせて置き直され、見出しの行が下がる。「既読にする」で行が
  // 消えると、同じ場所に「すべて既読にする」が来て、2 回目の押下で残りがすべて既読になる。そのため、一覧の中をポインターで
  // 押したときの高さを、高さの下限にする（内容が増えれば高くなる）。マウスで押した後にマウスが Popover から出るか、絞り込みか
  // 画面の大きさが変わると、下限をなくす。タッチとペンで押した後は、出たことを数えない（離すたびに pointerleave が届き、
  // 前に使ったマウスの pointerleave も、タップの後に届くことがある）。キーボードの操作では保たない。
  const [held, setHeld] = React.useState<number | null>(null)
  const isHeld = held !== null
  // WebKit は、タップの click の pointerType を mouse とするため、pointerdown で読む
  const pressedBy = React.useRef("")
  const popoverOf = () => rootRef.current?.closest<HTMLElement>("[data-slot=popover-content]") ?? null
  const holdHeight = (event: React.MouseEvent) => {
    const popover = popoverOf()
    // キーボードと支援技術の click は、detail が 0
    if (event.detail > 0 && popover && popover.dataset.side !== "bottom") setHeld(parseFloat(getComputedStyle(rootRef.current!).height))
  }
  React.useLayoutEffect(() => {
    if (!isHeld) return
    const popover = popoverOf()
    const release = () => setHeld(null)
    const onLeave = (event: PointerEvent) => {
      if (pressedBy.current === "mouse" && event.pointerType === "mouse") release()
    }
    popover?.addEventListener("pointerleave", onLeave)
    window.addEventListener("resize", release)
    return () => {
      popover?.removeEventListener("pointerleave", onLeave)
      window.removeEventListener("resize", release)
    }
  }, [isHeld])

  const showList = feed.status === "ready" || feed.status === "refreshing"
  const visible = React.useMemo(() => (filter === "unread" ? feed.items.filter((n) => !n.read) : feed.items), [feed.items, filter])
  // 本文を表示しない通知は集約しない（集約のタイトルに本文が含まれるため）
  const groupable = React.useCallback(
    (n: T) => (canViewContent ? canViewContent(n) : true) && (canGroup ? canGroup(n) : true),
    [canGroup, canViewContent]
  )
  const entries = React.useMemo(() => groupNotifications(visible, { canGroup: groupable }), [visible, groupable])
  const unreadLoaded = feed.items.filter((n) => !n.read && !feed.verifyingIds.has(n.id)).length
  const running = feed.readAllRange !== null
  // 一括既読の範囲の名前と文を、実際の範囲に合わせる。
  // cursor：開始した時点までのすべて（読み込んでいない通知を含む）。ids：読み込み済みの未読だけ。
  // ids で、読み込んでいない通知があるか、サーバーの未読の件数が読み込み済みより多い場合は「すべて」と呼ばない。
  const cursor = feed.readAllBy === "cursor"
  const total = feed.unreadCount
  const coversAll = cursor || (!feed.hasMore && (total === null || total <= unreadLoaded + feed.pending.filter((n) => !n.read).length))
  const showReadAll = showList && feed.canOperate && (unreadLoaded > 0 || (cursor && total !== 0 && feed.hasUnread !== false) || running)
  const readAllLabel = en ? (coversAll ? "Mark all as read" : `Mark ${unreadLoaded} loaded notifications as read`) : (coversAll ? "すべて既読にする" : `読み込んだ ${unreadLoaded} 件を既読にする`)
  const where = scopeLabel ? `${scopeLabel}の` : ""
  const rangeText = running
    ? en ? (cursor ? "Marking as read" : `Marking ${feed.readAllRange!.ids.length} notifications as read`) : cursor
      ? "既読にしています"
      : `${feed.readAllRange!.ids.length} 件を既読にしています`
    : en ? cursor
      ? `Scope: ${scopeLabel ? `${scopeLabel}, ` : ""}${total !== null ? `${total} unread notifications` : "all unread notifications"}, including older unloaded notifications up to the latest displayed item. New arrivals are excluded.`
      : coversAll
        ? `Scope: ${scopeLabel ? `${scopeLabel}, ` : ""}${unreadLoaded} unread notifications`
        : `Scope: ${unreadLoaded} loaded unread notifications${total !== null && total > unreadLoaded ? `; ${total - unreadLoaded} others excluded` : "; unloaded notifications excluded"}`
    : cursor
      ? `対象：${where}未読${total !== null ? ` ${total} 件` : "すべて"}（読み込んでいない古いお知らせを含む。いま表示している最新のお知らせまでで、この後に届くものは含めない）`
      : coversAll
        ? `対象：${where}未読 ${unreadLoaded} 件`
        : `対象：読み込んだ未読 ${unreadLoaded} 件${total !== null && total > unreadLoaded ? `（ほかの未読 ${total - unreadLoaded} 件は対象外）` : "（読み込んでいないお知らせは対象外）"}`

  // 押したボタンが消えたとき、最後の通知が一覧から消えたときに、フォーカスを <body> に落とさない。
  const transient = React.useRef<"read-all" | "pending" | null>(null)
  // 「新着 N 件を表示」で加えた通知の ID。加えた後、最も新しい通知へフォーカスを移す（利用者が押した操作の結果）
  const focusNew = React.useRef<string[] | null>(null)
  // 一覧の中にフォーカスがあった（一覧が空になったときに見出しへ移すため）
  const listFocused = React.useRef(false)
  const isEmpty = showList && entries.length === 0
  React.useLayoutEffect(() => {
    const active = document.activeElement
    const lost = !active || active === document.body || !active.isConnected
    const root = rootRef.current
    if (focusNew.current) {
      const ids = new Set(focusNew.current)
      focusNew.current = null
      transient.current = null
      const row = Array.from(root?.querySelectorAll<HTMLElement>("[data-notification-id]") ?? []).find((el) => ids.has(el.dataset.notificationId!))
      const target = row?.querySelector<HTMLElement>("[data-row-focus]") ?? row?.querySelector<HTMLElement>("button:not([disabled])")
      ;(target ?? headingRef.current)?.focus()
      return
    }
    if (lost && ((transient.current === "read-all" && !showReadAll) || (transient.current === "pending" && feed.pending.length === 0))) {
      headingRef.current?.focus()
    }
    if ((transient.current === "read-all" && !showReadAll) || (transient.current === "pending" && feed.pending.length === 0)) transient.current = null
    if (isEmpty && listFocused.current) {
      listFocused.current = false
      if (lost) headingRef.current?.focus()
    }
  }, [showReadAll, feed.pending.length, isEmpty])

  // 「すべて既読にする」がなくなったら、押した場所に来るものがない。タッチとペンでは出たことを数えないため、描画してから 0.5 秒後に
  // 下限をなくす。すぐになくすと、ダブルタップの 2 回目が、低くなった Popover の外（後ろのページの操作）に届く。
  // 指、ペン、マウスのボタンで押している間は、なくさない（離したときの click が、後ろの操作に届く）。最後に離すか取り消されてから、
  // 0.5 秒を数え直す。押しているポインターは、高さを保ち始めた時点から数える（ボタンがなくなる前に触れた指も含める）
  const down = React.useRef(new Map<number, string>()).current
  const settling = React.useRef<{ stop: () => void; count: () => void } | null>(null)
  React.useEffect(() => {
    if (!isHeld || showReadAll || pressedBy.current === "mouse") return
    let frame = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
    const count = () => {
      stop()
      frame = requestAnimationFrame(() => {
        timer = setTimeout(() => setHeld(null), RELEASE_MS)
      })
    }
    settling.current = { stop, count }
    if (down.size === 0) count()
    return () => {
      stop()
      settling.current = null
    }
  }, [isHeld, showReadAll, down])
  React.useEffect(() => {
    if (!isHeld) return
    // 押しているポインターの種類。同じ種類の最初の押下が新しく始まったら、前の押下は終わっている（離したことが届かなかった場合）
    const onDown = (event: PointerEvent) => {
      if (event.isPrimary) for (const [id, type] of down) if (type === event.pointerType) down.delete(id)
      down.set(event.pointerId, event.pointerType)
      settling.current?.stop()
    }
    const onEnd = (event: PointerEvent) => {
      if (down.delete(event.pointerId) && down.size === 0) settling.current?.count()
    }
    // ウィンドウの外やメニューの中で離すと、離したことが届かない場合がある
    const onMove = (event: PointerEvent) => {
      if (event.buttons === 0) onEnd(event)
    }
    const onBlur = () => {
      down.clear()
      settling.current?.count()
    }
    const listeners = [["pointerdown", onDown], ["pointerup", onEnd], ["pointercancel", onEnd], ["pointermove", onMove]] as const
    for (const [type, listener] of listeners) window.addEventListener(type, listener, true)
    window.addEventListener("blur", onBlur)
    return () => {
      down.clear()
      for (const [type, listener] of listeners) window.removeEventListener(type, listener, true)
      window.removeEventListener("blur", onBlur)
    }
  }, [isHeld, down])

  const live = feed.pending.length > 0 ? (en ? `${feed.pending.length} new notifications` : `新着のお知らせが ${feed.pending.length} 件あります`) : feed.announcement

  const error = feed.error
  const errorText = error
    ? error.outcome === "unknown"
      ? (en ? "The update could not be confirmed. Reloading the latest status." : "更新できたかを確認できませんでした。最新の状態を取得し直しています。")
      : error.outcome === "not-applied"
        ? (en ? `${error.ids.length} notifications could not be marked as ${error.read ? "read" : "unread"} because they were deleted or access changed. Reloading the latest status.` : `${error.ids.length} 件は${error.read ? "既読" : "未読"}にできませんでした（削除されたか、閲覧できなくなったお知らせです）。最新の状態を取得し直しています。`)
        : error.kind === "read-all"
        ? (en ? "Could not mark all as read. Try again." : "すべて既読にできませんでした。もう一度お試しください。")
        : (en ? `Could not mark ${error.ids.length} notifications as ${error.read ? "read" : "unread"}. Try again.` : `${error.ids.length} 件を${error.read ? "既読" : "未読"}にできませんでした。もう一度お試しください。`)
    : null

  return (
    <div ref={rootRef} data-slot="notification-center" className={cn("flex min-h-0 min-w-0 flex-col", className)} style={isHeld ? { minHeight: held } : undefined}>
      {/* 一覧の上に失敗の Alert と新着が加わると、既読のボタンが、別の通知のボタンの位置に来る */}
      <PressOrigin records={["data-row-id", "data-read-all"]} />
      {/* 見出しの行の高さは、新着のボタンの有無で変えない（右の場所を最初から確保する）。
          新着を保留したときに、表示中の通知の位置を動かさないため */}
      <div data-slot="notification-center-header" className="flex min-h-12 items-start justify-between gap-4">
        <div className="min-w-0">
          <Heading id={titleId} ref={headingRef} tabIndex={-1} className={cn(headingLevel === 1 ? "text-page-title" : "text-heading", "outline-none")}>
            {title}
          </Heading>
          {scopeLabel && <p className="mt-1 text-caption text-muted-foreground">{scopeLabel}</p>}
        </div>
        <div className="flex h-10 shrink-0 items-center pointer-coarse:h-12">
          {feed.pending.length > 0 && showList ? (
            <Button
              variant="secondary"
              size="sm"
              className="pointer-coarse:min-h-12"
              data-slot="notification-show-new"
              onFocus={() => (transient.current = "pending")}
              onClick={() => {
                focusNew.current = feed.pending.map((n) => n.id)
                feed.showPending()
              }}
            >
              {en ? `Show ${feed.pending.length} new` : `新着 ${feed.pending.length} 件を表示`}
            </Button>
          ) : (
            // 新着のボタンを表示している間は、更新中の表示を同じ場所に出さない（取得の状態は aria-busy で伝える）
            <DataRefreshIndicator active={feed.status === "refreshing"}>{en ? "Updating" : "更新中"}</DataRefreshIndicator>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div role="group" aria-label={en ? "Notifications to show" : "表示するお知らせ"} className="flex gap-1">
          {(
            [
              ["all", en ? "All" : "すべて"],
              ["unread", en ? "Unread" : "未読"],
            ] as const
          ).map(([value, text]) => (
            <Button
              key={value}
              variant={filter === value ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={filter === value}
              className="pointer-coarse:min-h-12"
              onClick={() => {
                setHeld(null)
                setFilter(value)
              }}
            >
              {text}
            </Button>
          ))}
        </div>
        {showReadAll && (
          <Button
            variant="outline"
            size="sm"
            loading={running}
            aria-describedby={rangeId}
            data-slot="notification-read-all"
            // 狭い画面では、失敗の後などに再び現れて、通知の位置に来る。通知と同じ押下の規則を適用する
            data-read-all=""
            className="pointer-coarse:min-h-12"
            onFocus={() => (transient.current = "read-all")}
            onClick={() => feed.readAll()}
          >
            {readAllLabel}
          </Button>
        )}
      </div>
      {/* 一括既読の範囲。開始した時点の件数を示し、処理中に届いた新着を含めない */}
      {showReadAll && (
        <p id={rangeId} className="mt-2 text-right text-caption text-muted-foreground">
          {rangeText}
        </p>
      )}

      {/* 常に置く読み上げの領域。新着は件数だけを伝える（内容を強制的に読み上げない） */}
      <p role="status" className="sr-only" data-slot="notification-live">
        {live}
      </p>

      {/* 常に置く読み上げの領域（空の間も display:none にしない）。中身を入れたときに読み上げる */}
      <div aria-live="polite" data-slot="notification-notice" className="flex flex-col gap-3 not-empty:mt-4">
        {notice}
        {errorText && (
          <Alert variant="warning" data-slot="notification-update-error">
            <AlertTitle>{en ? (error!.outcome === "unknown" ? "Checking read status" : error!.outcome === "not-applied" ? "Some notifications were not updated" : "Update failed") : (error!.outcome === "unknown" ? "既読の状態を確認しています" : error!.outcome === "not-applied" ? "一部を更新できませんでした" : "更新できませんでした")}</AlertTitle>
            <AlertDescription>{errorText}</AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={feed.dismissError}>
                {en ? "Close" : "閉じる"}
              </Button>
            </AlertAction>
          </Alert>
        )}
      </div>
      {feed.refreshFailed && (
        <DataRegionError
          variant="warning"
          className="mt-4"
          title={en ? "Could not load the latest notifications" : "最新のお知らせを取得できませんでした"}
          description={en ? "Previously loaded content is shown." : "前に取得した時点の内容を表示しています。"}
          onRetry={feed.reload}
          retryLabel={en ? "Retry" : undefined}
        />
      )}

      <div
        ref={scrollRef}
        data-slot="notification-scroll"
        aria-busy={feed.status === "loading" || feed.status === "refreshing" || undefined}
        // Popover の中（data-slot=popover-content の内側）だけ overscroll-contain を付け、一覧が端に達した後のホイールと
        // タッチのスクロールを文書に続けない。Popup（overflow-hidden）にはスクロールする範囲がなく、WebKit は範囲がない要素の
        // overscroll-behavior を扱わないため、Popup の指定だけでは文書がスクロールする（docs/web/components/popover.md）。
        // ページの中の一覧（専用のページ）には付けない。ページの一部の一覧では、端に達した後のスクロールを文書に続ける
        // （Chromium は範囲がない要素の指定も扱うため、付けると、収まる一覧の上のホイールで文書が動かない。
        // docs/web/patterns/notifications.md）。Sheet の中では、一覧はスクロールの領域でないため指定しない。
        // 高さを保つ間は、空いた場所を一覧の下に置く（footer の位置を保つ）
        className={cn("mt-2 min-h-0 min-w-0 in-[[data-slot=popover-content]]:overscroll-contain", isHeld && "grow", scrollClassName)}
        onPointerDownCapture={(event) => (pressedBy.current = event.pointerType)}
        onClickCapture={holdHeight}
        onFocus={() => (listFocused.current = true)}
        onBlur={(event) => {
          const el = event.target
          const container = event.currentTarget
          // 要素が残ったまま一覧の外へ移った（利用者の操作）なら、記録を消す。
          requestAnimationFrame(() => {
            if (el.isConnected && !container.contains(document.activeElement)) listFocused.current = false
          })
        }}
      >
        {feed.status === "loading" || feed.status === "idle" ? (
          <LoadingReveal loading>
            <ul aria-label={en ? `Loading ${title}` : `${title}を読み込み中`} className="flex flex-col">
              {Array.from({ length: loadingRows }, (_, i) => (
                <li key={i} className="flex gap-3 border-b border-border py-4 last:border-b-0">
                  <Skeleton className="mt-1 size-2 rounded-full" />
                  <div className="flex flex-1 flex-col gap-2">
                    <Skeleton className="h-4 w-4/5 rounded-sm" />
                    <Skeleton className="h-3 w-2/5 rounded-sm" />
                  </div>
                </li>
              ))}
            </ul>
            <span className="sr-only">{en ? "Loading" : "読み込み中"}</span>
          </LoadingReveal>
        ) : feed.status === "error" ? (
          <DataRegionError
            className="mt-2"
            title={en ? "Could not load notifications" : "お知らせを取得できませんでした"}
            description={en ? "Check the connection and try again." : "通信の状態を確かめて、もう一度お試しください。"}
            onRetry={feed.reload}
            retryLabel={en ? "Retry" : undefined}
          />
        ) : entries.length === 0 ? (
          <p className="py-8 text-center text-ui text-muted-foreground" data-slot="notification-empty">
            {en ? (filter === "unread" && feed.items.length > 0 ? "No unread notifications" : "No notifications") : (filter === "unread" && feed.items.length > 0 ? "未読のお知らせはありません" : "お知らせはありません")}
          </p>
        ) : (
          <NotificationList
            {...listProps}
            entries={entries}
            locale={locale}
            now={now}
            timeZone={timeZone}
            label={filter === "unread" ? (en ? `Unread ${title}` : `未読の${title}`) : title}
            disabled={!feed.canOperate}
            verifyingIds={feed.verifyingIds}
            canViewContent={canViewContent}
            onReadChange={(ids, read) => feed.setRead(ids, read)}
            fallbackFocus={() => headingRef.current}
          />
        )}
      </div>
      {footer}
    </div>
  )
}

export { NotificationCenter }
export type { NotificationCenterProps, NotificationFilter }
