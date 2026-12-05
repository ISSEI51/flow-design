import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"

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
  type NotificationView,
  type PermissionId,
  type ReferenceBackend,
  type ReferenceGrants,
  type RequestScope,
} from "../.."
import { useMockNow, useReferenceSignal, type ReferenceRouter } from "../../adapter"

// Reference Application の通知センター（プレビュー専用。Registry には含めない）。
// Registry の useNotificationFeed と NotificationCenter に、模擬のバックエンドの notifications.* を接続する。
// - 取得したデータのスコープに、利用者、組織、認可の版を含める（前の組織、前の権限の通知を表示しない）。
// - 新着は notifications.subscribe（宛先のセッションにだけ届く）。購読の世代が古い通知は receive が受け付けない。
// - 通知センターを開いている間は、新着を保留する（holdIncoming）。開いただけでは既読にしない。
// - 通知から移動する：移動先は destinationForTarget。未保存の変更の確認を通し、実際に移動したときだけ既読にする。
//   対象が削除されている場合は、移動先の画面が「見つかりません」を示す（通知は残る）。
//   権限の確認は移動先の画面が行う（通知を開けることと、対象を閲覧できることは別）。
// - 通知の本文（タイトル、対象、読み上げの名前）は、通知ごとに現在の権限で表示を決める（appNotificationContent）。
//   サーバーは、現在の権限で閲覧できない通知のタイトルと対象を返さない（withheld）。画面は、それに加えて、
//   認可の再確認中、現在の権限が通知の求める権限を満たさない間、顧客と契約のデータが変わってから取得し直すまでの間、
//   本文を表示しない（閲覧の制限と削除は、認可の版を変えないため、取得し直した結果で確かめる）。
// - 通知の既読は、業務の対応の状態（申込の処理、取り込みの失敗）を変えない。

/** 画面が保持する通知。checkedAt は、サーバーが閲覧の可否を判定した時点の、顧客と契約のデータの知らせの番号 */
export type AppNotification = NotificationView & { checkedAt: number }
export type AppFeed = NotificationFeed<AppNotification>

/** 顧客と契約のデータが変わるたびに増える番号（閲覧の制限、削除、担当の変更は、認可の版を変えない） */
function useTargetDataSignal(workspaceId: RequestScope["workspaceId"]): number {
  return useReferenceSignal((e) => e.type === "data" && e.workspaceId === workspaceId && (e.entity === "customer" || e.entity === "contract"))
}

const holds = (grants: ReferenceGrants, needs: readonly PermissionId[]) => needs.every((p) => (grants.permissions as readonly string[]).includes(p))

/**
 * 通知の本文を表示してよいか。サーバーが伏せていない、認可を確認できている、現在の権限が通知の求める権限と対象の閲覧の
 * 権限を満たす、顧客と契約が対象の場合は最後のデータの変更の後にサーバーが判定した通知である、のすべてを満たす場合だけ true
 */
export function appNotificationContent(item: AppNotification, access: { verified: boolean; grants: ReferenceGrants | null; targetSignal: number }): boolean {
  const { verified, grants, targetSignal } = access
  if (item.withheld || !verified || grants === null || !holds(grants, item.requires)) return false
  const target = item.target
  if (target?.kind === "job") return holds(grants, [target.jobKind === "import" ? "imports.run" : "analytics.view"])
  if (target?.kind === "member") return holds(grants, ["members.view"])
  if (target?.kind === "role") return holds(grants, ["roles.view"])
  if (target?.kind === "application") return holds(grants, ["applications.view"])
  if (target?.kind === "settings") return target.id !== "organization" || holds(grants, ["settings.org.view"])
  if (!target) return true
  if (item.checkedAt !== targetSignal) return false
  return holds(grants, target.kind === "contract" ? ["customers.view", "contracts.view"] : ["customers.view"])
}

export function useAppNotificationFeed({
  backend,
  scope,
  revision,
  verified,
  holdIncoming,
  locale = "ja",
}: {
  backend: ReferenceBackend
  scope: RequestScope
  /** 認可の版（確認できていない間は null） */
  revision: number | null
  verified: boolean
  holdIncoming: boolean
  locale?: "ja" | "en"
}) {
  const api = backend.api.notifications
  const scopeKey = referenceDataScopeKey({ ...scope, authzRevision: revision ?? "unverified" })
  const enabled = verified && revision !== null
  const targetSignal = useTargetDataSignal(scope.workspaceId)
  const targetSignalRef = useRef(targetSignal)
  useLayoutEffect(() => {
    targetSignalRef.current = targetSignal
  })
  const feed = useNotificationFeed<AppNotification>({
    scopeKey,
    locale,
    enabled,
    holdIncoming,
    readAllBy: "cursor",
    fetcher: ({ signal }) => {
      // 要求を送る時点の番号を記録する（応答を待つ間にデータが変わった場合は、その応答の判定を古いものとして扱う）
      const checkedAt = targetSignalRef.current
      return api.list(scope, { limit: 30 }, { signal }).then((page) => ({ ...page, items: page.items.map((n) => ({ ...n, checkedAt })) }))
    },
    updateRead: (ids, read, { signal }) => api.setRead(scope, { ids, read }, { signal }),
    // 一括既読は、開始した時点の最も新しい通知（sequence）までに固定する。実行中に届いた新着は既読にしない
    markAllRead: (range, { signal }) => api.markAllRead(scope, { until: range.kind === "cursor" && range.field === "sequence" && range.until !== null ? range.until : 0 }, { signal }),
  })
  const { subscribe, unsubscribe, receive, reload } = feed
  const { userId, workspaceId } = scope
  // 顧客と契約のデータが変わったら、通知を取得し直す（閲覧の制限、削除を、サーバーの判定に反映する）
  const reloadedFor = useRef(targetSignal)
  useEffect(() => {
    if (reloadedFor.current === targetSignal) return
    reloadedFor.current = targetSignal
    if (enabled) reload()
  }, [targetSignal, enabled, reload])
  useEffect(() => {
    if (!enabled) return
    const subscription = subscribe()
    let stop: (() => void) | null = null
    try {
      // 届いた通知は、届いた時点でサーバーが判定している
      stop = api.subscribe({ userId, workspaceId }, (n) => receive([{ ...n, checkedAt: targetSignalRef.current }], subscription))
    } catch {
      // セッションがない、所属していない：購読しない（取得の失敗は、一覧の取得が示す）
    }
    return () => {
      unsubscribe(subscription)
      stop?.()
    }
  }, [enabled, userId, workspaceId, scopeKey, api, subscribe, unsubscribe, receive])
  return { feed, targetSignal }
}

const targetLabels: Record<NonNullable<NotificationView["target"]>["kind"], string> = {
  customer: "顧客の詳細",
  contract: "顧客の契約",
  job: "処理の結果",
  member: "メンバー",
  role: "ロール",
  application: "業務の状況",
  settings: "設定",
}
const englishTargetLabels: typeof targetLabels = {
  customer: "Customer details", contract: "Customer contract", job: "Job results", member: "Member",
  role: "Role", application: "Operations", settings: "Settings",
}

/** The mock backend stores Japanese notification content; adapt only content already authorized for display. */
function englishNotificationTitle(title: string): string {
  let match = /^顧客の取り込みが一部失敗しました（成功 (\d+) 件、失敗 (\d+) 件）$/.exec(title)
  if (match) return `Customer import partially failed (${match[1]} succeeded, ${match[2]} failed)`
  match = /^顧客の取り込みが完了しました（(\d+) 件）$/.exec(title)
  if (match) return `Customer import completed (${match[1]} records)`
  match = /^(.*)の担当者に設定されました$/.exec(title)
  if (match) return `You were assigned to ${match[1]}`
  match = /^(.*)の契約が登録されました$/.exec(title)
  if (match) return `A contract was registered for ${match[1]}`
  match = /^(.*)の契約が解約されました$/.exec(title)
  if (match) return `A contract was cancelled for ${match[1]}`
  if (title === "あなたのロールが閲覧者に変更されました") return "Your role was changed to Viewer"
  if (title === "取り込みの結果を CSV で書き出せるようになりました") return "Import results can now be exported as CSV"
  match = /^(\d+) 月 (\d+) 日（.）(\d+):(\d+)〜(\d+):(\d+) にメンテナンスを行います$/.exec(title)
  if (match) return `Maintenance is scheduled for ${match[1]}/${match[2]}, ${match[3]}:${match[4]}–${match[5]}:${match[6]}`
  return title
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
  locale = "ja",
}: {
  feed: AppFeed
  open: boolean
  onOpenChange: (open: boolean) => void
  router: ReferenceRouter
  scope: RequestScope
  workspaceName: string
  /** 通知ごとの本文の表示の可否（appNotificationContent。確認中、権限のない通知は、内容を表示しない） */
  canViewContent: (item: AppNotification) => boolean
  locale?: "ja" | "en"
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
  const displayFeed = useMemo<AppFeed>(() => locale === "en" ? {
    ...feed,
    items: feed.items.map((item) => item.withheld ? item : { ...item, title: englishNotificationTitle(item.title) }),
    pending: feed.pending.map((item) => item.withheld ? item : { ...item, title: englishNotificationTitle(item.title) }),
  } : feed, [feed, locale])

  const onOpen = (item: AppNotification) => {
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
      <NotificationButton count={feed.unreadCount} hasUnread={feed.hasUnread} display="count" locale={locale} onClick={() => onOpenChange(true)} data-testid="app-notifications-trigger" />
      <SheetContent
        ref={popupRef}
        side="right"
        aria-labelledby={headingId}
        initialFocus={() => popupRef.current?.querySelector<HTMLElement>(`[id="${CSS.escape(headingId)}"]`) ?? true}
        data-testid="app-notifications"
      >
        <SheetBody className="pt-[max(1.5rem,env(safe-area-inset-top))] [&_[data-slot=notification-center-header]]:pr-12">
          <NotificationCenter
            feed={displayFeed}
            locale={locale}
            headingId={headingId}
            scopeLabel={workspaceName}
            now={now}
            timeZone={REFERENCE_TIME_ZONE}
            onOpen={onOpen}
            hasTarget={(n) => n.target !== null}
            getTargetLabel={(n) => (n.target ? (locale === "en" ? englishTargetLabels : targetLabels)[n.target.kind] : "")}
            // 権限の確認中、現在の権限で閲覧できない通知は、内容（顧客の名前を含む）を表示しない
            canViewContent={canViewContent}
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
                {locale === "en" ? "Notification settings" : "通知の設定"}
              </a>
            }
          />
        </SheetBody>
      </SheetContent>
    </Sheet>
  )
}
