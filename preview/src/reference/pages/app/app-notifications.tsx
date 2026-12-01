import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"

import { Sheet, SheetBody, SheetContent } from "@/components/ui/sheet"
import { NotificationCenter } from "@/patterns/notification-center"
import { useNotificationFeed, type NotificationFeed } from "@/patterns/notification-feed"
import { NotificationButton } from "@/patterns/notification-indicator"
import { useScopeGuard } from "@/patterns/scope-guard"

import {
  destination,
  destinationForTarget,
  referenceDataScopeKey,
  REFERENCE_TIME_ZONE,
  type NotificationRecord,
  type ReferenceBackend,
  type RequestScope,
} from "../.."
import { useMockNow, type ReferenceRouter } from "../../adapter"

// Reference Application の通知センター（プレビュー専用。Registry には含めない）。
// Registry の useNotificationFeed と NotificationCenter に、模擬のバックエンドの notifications.* を接続する。
// - 取得したデータのスコープに、利用者、組織、認可の版を含める（前の組織、前の権限の通知を表示しない）。
// - 新着は notifications.subscribe（宛先のセッションにだけ届く）。購読の世代が古い通知は receive が受け付けない。
// - 通知センターを開いている間は、新着を保留する（holdIncoming）。開いただけでは既読にしない。
// - 通知から移動する：移動先は destinationForTarget。未保存の変更の確認を通し、実際に移動したときだけ既読にする。
//   対象が削除されている場合は、移動先の画面が「見つかりません」を示す（通知は残る）。
//   権限の確認は移動先の画面が行う（通知を開けることと、対象を閲覧できることは別）。
// - 通知の既読は、業務の対応の状態（申込の処理、取り込みの失敗）を変えない。

export type AppFeed = NotificationFeed<NotificationRecord>

export function useAppNotificationFeed({
  backend,
  scope,
  revision,
  verified,
  holdIncoming,
}: {
  backend: ReferenceBackend
  scope: RequestScope
  /** 認可の版（確認できていない間は null） */
  revision: number | null
  verified: boolean
  holdIncoming: boolean
}) {
  const api = backend.api.notifications
  const scopeKey = referenceDataScopeKey({ ...scope, authzRevision: revision ?? "unverified" })
  const enabled = verified && revision !== null
  const feed = useNotificationFeed<NotificationRecord>({
    scopeKey,
    enabled,
    holdIncoming,
    readAllBy: "cursor",
    fetcher: ({ signal }) => api.list(scope, { limit: 30 }, { signal }),
    updateRead: (ids, read, { signal }) => api.setRead(scope, { ids, read }, { signal }),
    // 一括既読は、開始した時点の最も新しい通知（sequence）までに固定する。実行中に届いた新着は既読にしない
    markAllRead: (range, { signal }) => api.markAllRead(scope, { until: range.kind === "cursor" && range.field === "sequence" && range.until !== null ? range.until : 0 }, { signal }),
  })
  const { subscribe, unsubscribe, receive } = feed
  const { userId, workspaceId } = scope
  useEffect(() => {
    if (!enabled) return
    const subscription = subscribe()
    let stop: (() => void) | null = null
    try {
      stop = api.subscribe({ userId, workspaceId }, (n) => receive([n], subscription))
    } catch {
      // セッションがない、所属していない：購読しない（取得の失敗は、一覧の取得が示す）
    }
    return () => {
      unsubscribe(subscription)
      stop?.()
    }
  }, [enabled, userId, workspaceId, scopeKey, api, subscribe, unsubscribe, receive])
  return feed
}

const targetLabels: Record<NonNullable<NotificationRecord["target"]>["kind"], string> = {
  customer: "顧客の詳細",
  contract: "顧客の契約",
  job: "処理の結果",
  member: "メンバー",
  role: "ロール",
  application: "業務の状況",
  settings: "設定",
}

/** ヘッダーのお知らせ（ボタンと、Sheet の通知センター） */
export function AppNotifications({
  feed,
  open,
  onOpenChange,
  router,
  scope,
  workspaceName,
  canViewContent,
}: {
  feed: AppFeed
  open: boolean
  onOpenChange: (open: boolean) => void
  router: ReferenceRouter
  scope: RequestScope
  workspaceName: string
  /** 権限を確認できている（確認中は、通知の内容を表示しない） */
  canViewContent: boolean
}) {
  const headingId = useId()
  const popupRef = useRef<HTMLDivElement>(null)
  const now = useMockNow()
  const guard = useScopeGuard(`${scope.userId}:${scope.workspaceId}`)
  const feedRef = useRef(feed)
  useLayoutEffect(() => {
    feedRef.current = feed
  })
  const [notice, setNotice] = useState<string | null>(null)

  const onOpen = (item: NotificationRecord) => {
    setNotice(null)
    if (!item.target) return
    // 古いスコープの関数からの移動を止める（組織を切り替えた後に、前の組織の通知から移動しない）
    const ticket = guard.begin("navigate")
    if (!guard.isCurrent(ticket)) return
    guard.release(ticket)
    const snapshot = guard.capture()
    onOpenChange(false)
    router.navigate(destinationForTarget(item.target), {
      // 実際に移動したときだけ既読にする（未保存の変更の確認で移動をやめた場合は、未読のまま残す）
      onNavigated: () => {
        const latest = feedRef.current
        if (!item.read && guard.isCurrent(snapshot) && latest.canOperate) latest.setRead(item.id, true)
      },
    })
  }

  return (
    <Sheet open={open} onOpenChange={(o) => (setNotice(null), onOpenChange(o))} mode="view" modal>
      <NotificationButton count={feed.unreadCount} hasUnread={feed.hasUnread} display="count" onClick={() => onOpenChange(true)} data-testid="app-notifications-trigger" />
      <SheetContent
        ref={popupRef}
        side="right"
        aria-labelledby={headingId}
        initialFocus={() => popupRef.current?.querySelector<HTMLElement>(`[id="${CSS.escape(headingId)}"]`) ?? true}
        data-testid="app-notifications"
      >
        <SheetBody className="pt-[max(1.5rem,env(safe-area-inset-top))] [&_[data-slot=notification-center-header]]:pr-12">
          <NotificationCenter
            feed={feed}
            headingId={headingId}
            scopeLabel={workspaceName}
            now={now}
            timeZone={REFERENCE_TIME_ZONE}
            onOpen={onOpen}
            hasTarget={(n) => n.target !== null}
            getTargetLabel={(n) => (n.target ? targetLabels[n.target.kind] : "")}
            // 権限の確認中は、通知の内容（顧客の名前を含む）を表示しない
            canViewContent={() => canViewContent}
            notice={
              notice ? (
                <p role="status" className="text-ui" data-testid="app-notifications-notice">
                  {notice}
                </p>
              ) : null
            }
            footer={
              <a
                href={router.href(destination("settings.notifications"))}
                onClick={(event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  event.preventDefault()
                  onOpenChange(false)
                  router.navigate(destination("settings.notifications"))
                }}
                className="inline-flex min-h-10 items-center rounded-sm text-ui underline underline-offset-4 outline-none focus-visible:focus-ring"
                data-testid="app-notifications-settings"
              >
                通知の設定
              </a>
            }
          />
        </SheetBody>
      </SheetContent>
    </Sheet>
  )
}
