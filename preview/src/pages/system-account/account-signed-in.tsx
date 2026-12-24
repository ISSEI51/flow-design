import { LocalizedDataRegionError } from "./locale"
import { usePreviewLocale } from "../../preview-locale"
import { useSystemAccountText } from "./locale"
import { T } from "./locale"
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { Activity, Building2, Check, ChevronsUpDown, House, ListChecks, LogOut, Settings, UserRound, Users } from "lucide-react"

import { Avatar, AvatarFallback, getInitials } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { useToast } from "@/components/ui/toast"
import { decideAccess, restrictionText, unverifiedStatus } from "@/patterns/access"
import { AccessState } from "@/patterns/access-state"
import { AppShell, AppShellBody, AppShellHeader, AppShellMain } from "@/patterns/app-shell"
import { useBrowseData } from "@/patterns/browse-data"
import { PageLayout } from "@/patterns/page-layout"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { useScopeGuard } from "@/patterns/scope-guard"
import { SidebarNav, SidebarNavItem, type NavGroup } from "@/patterns/sidebar-nav"
import { UnsavedChangesProvider, useNavigationGuard } from "@/patterns/unsaved-changes"

import { membershipOf, roles, users, workspacesOf, type OnboardingTaskId, type Permission, type UserId, type WorkspaceId } from "../../data/system-account/model"
import { onboardingTaskDefinitions } from "../../data/system-account/onboarding-data"
import { onboardingApi } from "../../data/system-account/onboarding-server"
import { notificationsApi } from "../../data/system-account/notifications-server"
import { scopeKeyOf } from "../../data/system-account/permission-data"
import { permissionServer } from "../../data/system-account/permission-server"
import { orgNameOf, settingsApi } from "../../data/system-account/settings-server"
import { systemServer } from "../../data/system-account/system-server"
import { ProductMark } from "../app-structure/structure-sidebar"
import { accountHref, pagePermission, type AccountPage, type AccountRoute } from "./account-route"
import { AccountVerifyPanel } from "./account-verify"
import { NotificationHeaderCenter, NotificationInbox, NotificationSettingsMatrix, useMockNotificationFeed, type BrowserPermission, type OnNavigate } from "./notification-screens"
import { GettingStartedConnected, useChecklistFocus, useGettingStarted } from "./onboarding-screens"
import { contactText, CustomerEditor, RestrictedOperations, RoleManagement, usePermissionAccess, type OperationConditions, type PermissionAccess } from "./permission-screens"
import { describeUnsavedSettings, useOrgSettingsVersion } from "./settings-parts"
import { SettingsArea, type SettingsCategoryId } from "./settings-screens"
import { BackgroundJobsPanel, mutationReason, StatusPageExample, SystemBannerArea, useConnectedApi, type SystemMonitor } from "./system-screens"

// System & Account の統合の検証画面のうち、ログインした後の製品の画面（製品側のコード）。正式な Pages の実装ではない。
//
// スコープ（利用者、ワークスペース、権限）の扱い
// - 権限は、権限の模擬のサーバーから取得した値（usePermissionAccess）だけを使う。取得中と取得の失敗は許可として扱わない。
// - 利用者が変わったら、この部品ごと作り直す（呼び出し側の key）。ワークスペースと権限が変わったら、各部品の scopeKey が変わり、
//   前のスコープのデータ、選択、未保存の入力、非同期の結果を表示しない。Toast も閉じる（別のスコープへの誤操作を防ぐ）。
// - 所属していないワークスペースの URL を信頼しない（canEnterWorkspace。呼び出し側で確かめる）。

// 接続を確認できない間は送らない登録・更新・削除（useConnectedApi）
const settingsMutations = [
  "saveDisplay",
  "saveDisplayBatch",
  "saveProfile",
  "changePassword",
  "setGoogle",
  "scheduleAccountDeletion",
  "saveOrgInfo",
  "saveSecurity",
  "scheduleWorkspaceDeletion",
  "invite",
] as const satisfies readonly (keyof typeof settingsApi)[]
const notificationMutations = ["updateRead", "markAllRead", "remove", "saveSetting"] as const satisfies readonly (keyof typeof notificationsApi)[]

const settingsCategoryIds: SettingsCategoryId[] = ["profile", "display", "notifications", "security", "organization", "members"]
const asCategory = (v: string | null): SettingsCategoryId | null => (settingsCategoryIds.includes(v as SettingsCategoryId) ? (v as SettingsCategoryId) : null)

/**
 * Checklist の作業を開く画面（製品のルーター）。開くだけで、作業を完了にはしない。
 * この検証画面には、支払い方法の登録の画面と、プロフィールの写真の設定がない。これらの作業は対象にしない（accountTasks）。
 */
const taskRoute: Partial<Record<OnboardingTaskId, Partial<AccountRoute>>> = {
  "first-customer": { page: "customers" },
  "import-customers": { page: "jobs" },
  "invite-members": { page: "members" },
}

/** この検証画面の Checklist の作業。作業の画面（taskRoute）と、完了を判定する製品のデータがある作業だけ */
const accountTasks = onboardingTaskDefinitions.filter((t) => t.id in taskRoute)

/** 権限を確定できない間は、前の権限から Checklist の対象を導かない（ONB-1） */
const checklistPendingText = {
  loading: "権限を確認しています。",
  error: "権限を確認できませんでした。確認できるまで、利用開始の準備を表示しません。",
  refreshing: "最新の権限を確認しています。確認できるまで、利用開始の準備を表示しません。",
  stale: "最新の権限を確認できませんでした。確認できるまで、利用開始の準備を表示しません。",
} as const

const navLabels: Record<AccountPage, string> = {
  home: "ホーム",
  customers: "顧客",
  customer: "顧客の詳細",
  notifications: "お知らせ",
  settings: "設定",
  members: "メンバーと権限",
  jobs: "処理の状況",
  status: "稼働状況",
}

/**
 * 製品のルーターの外からの移動（ブラウザの戻る・進む、アドレスバーの URL の変更）の確認。
 * proceed を、未保存の変更がなければすぐに呼んで true を返す。あれば確認を開いて false を返し、許可されたら proceed を呼ぶ
 */
export type NavigationBlocker = (proceed: () => void, options?: { onCancel?: () => void }) => boolean

export type SignedInAppProps = {
  userId: UserId
  route: AccountRoute & { ws: WorkspaceId }
  monitor: SystemMonitor
  /** URL を変える（製品のルーター）。未保存の変更の確認は、この部品が済ませてから呼ぶ */
  onRouteChange: (route: Partial<AccountRoute>) => void
  onSignOut: () => void
  /**
   * セッションの有効期限を切る（検証用の操作）。確認を挟まずに呼ぶ（セッション切れは利用者の操作ではないため、遅らせない）。
   * discardedInput：保存していない入力（未保存の変更、保存の結果を確認していない入力）があった
   */
  onExpireSession: (info: { discardedInput: boolean }) => void
  /** ブラウザの戻る・進むの確認を、製品のルーター（account-app.tsx の hashchange）に渡す。アンマウントで null にする */
  onBlockerChange?: (blocker: NavigationBlocker | null) => void
}

/**
 * 移動の前の未保存の変更の確認は、Unsaved Changes（Forms & Workflows）の部品で行う。設定の明示的な保存のフォームが
 * useSettingsFormUnsaved で登録し、Sidebar、アカウントメニュー、通知からの移動、ブラウザの戻る・進むが confirmNavigation を通る。
 * beforeunload（再読み込み、タブを閉じる）も、未保存の変更がある間だけ登録される。
 */
export function SignedInApp(props: SignedInAppProps) {
  return (
    <UnsavedChangesProvider labels={{ description: describeUnsavedSettings }}>
      <SignedInAppContent {...props} />
    </UnsavedChangesProvider>
  )
}

function SignedInAppContent({ userId, route, monitor, onRouteChange, onSignOut, onExpireSession, onBlockerChange }: SignedInAppProps) {
  const t = useSystemAccountText()
  const ws = route.ws
  // 組織名は Settings の模擬のサーバーに保存した値を読む。組織の設定を保存したら、Header と Sidebar の組織名を描画し直す
  useOrgSettingsVersion()
  const scope = useMemo(() => ({ userId, workspaceId: ws }), [userId, ws])
  const { access, revision, notice } = usePermissionAccess({ scope, api: permissionServer.api })
  // 表示と各部品のスコープに使う権限。確定していない間は空（許可しない）。再確認中は前の確定した権限で表示を決める。
  const grants = access.grants && access.grants.scope === scopeKeyOf(scope) ? access.grants : null
  const permissions: readonly Permission[] = useMemo(() => grants?.permissions ?? [], [grants])
  const permissionKey = [...permissions].sort().join(",")
  // 最新の権限を確認していない（取得中、再確認中、失敗）
  const permissionUnverified = access.status !== "ready" || unverifiedStatus(access) !== null

  // ワークスペースや権限が変わったら、表示中の Toast を閉じる（前のスコープの「元に戻す」などを押させない）
  const { toasts, dismiss } = useToast()
  const toastsRef = useRef(toasts)
  toastsRef.current = toasts
  useEffect(() => {
    for (const t of toastsRef.current) dismiss(t.id)
  }, [ws, permissionKey, dismiss])

  // 未保存の変更（設定の明示的な保存のフォーム）。移動の前に Unsaved Changes の確認を通す
  const guard = useNavigationGuard()
  const { confirmNavigation } = guard
  const requestNavigate = useCallback(
    (
      next: Partial<AccountRoute> | "sign-out",
      options: {
        beforeConfirm?: () => void
        returnFocus?: () => void
        /** 移動の直前（未保存の変更の確認を閉じた後を含む）に、移動してよいかを判断し直す。false なら移動しない */
        recheck?: () => boolean
      } = {}
    ) =>
      new Promise<"navigated" | "cancelled" | "blocked">((resolve) => {
        const proceed = () => {
          // 確認の Dialog を開いている間に権限が変わることがあるため、Dialog を閉じた時点で判断し直す（NTF-3）
          if (options.recheck && !options.recheck()) {
            resolve("blocked")
            return
          }
          if (next === "sign-out") onSignOut()
          else onRouteChange(next)
          resolve("navigated")
        }
        const proceeded = confirmNavigation(proceed, {
          onCancel: () => {
            resolve("cancelled")
            // Alert Dialog がフォーカスを戻し終わった後に移す
            if (options.returnFocus) window.setTimeout(options.returnFocus, 0)
          },
        })
        // 確認の Dialog の前に閉じる Overlay（通知センター）。同じ処理の中で閉じるため、確認の Dialog と同時には開かない
        if (!proceeded) options.beforeConfirm?.()
      }),
    [confirmNavigation, onRouteChange, onSignOut]
  )
  const go = (next: Partial<AccountRoute>) => void requestNavigate({ ws, ...next })
  // ブラウザの戻る・進むも、同じ確認を通す
  const blockerRef = useRef(onBlockerChange)
  useEffect(() => {
    blockerRef.current = onBlockerChange
  })
  useEffect(() => {
    const register = blockerRef.current
    register?.(confirmNavigation)
    return () => register?.(null)
  }, [confirmNavigation])
  // セッション切れは確認せずに進める。保存していない入力があったかだけを、再認証の画面に渡す
  const hasPendingInput = guard.hasUnsavedChanges || guard.saving
  const expireSession = () => onExpireSession({ discardedInput: hasPendingInput })

  // お知らせ（Header の通知センターと専用のページで 1 つの状態を共有する）。専用のページの表示中は、新着を保留する。
  // 通知センターを開いている間と専用のページの表示中は、新着を保留する（閲覧の位置とフォーカスを動かさない）
  const [centerOpen, setCenterOpen] = useState(false)
  // 業務の要求を接続の監視とつなぐ。接続を確認できない間は、既読の更新と設定の保存を送らない（SYS-3）
  const connectedNotificationsApi = useConnectedApi(notificationsApi, monitor, notificationMutations)
  const feed = useMockNotificationFeed({
    api: connectedNotificationsApi,
    userId,
    workspaceId: ws,
    scopeVersion: permissionKey,
    // 新しいスコープ（ログインとワークスペースの切り替えの直後）の権限を確認するまで、一覧を取得せず、購読もしない。
    // 確認の前は permissionKey が空である。確定した権限が 1 つ以上あるロール（この検証画面のすべてのロール）では、確認の前に
    // 取得した一覧は、確認の後に scopeVersion が変わって捨てられ、もう一度取得していた。その間、権限を確認していない通知の
    // 内容（顧客の名前を含む）と未読の件数を表示していた。確定した権限が 0 個のロールでは scopeVersion が変わらないため、
    // 確認の前に取得した一覧を、確認の後もそのまま表示することになる。同じスコープの再確認中と再確認の失敗
    // （grants は前の確定した権限）は、取得と表示を続ける（下の holdIncoming の PERM-5 の扱いは変えない）
    enabled: grants !== null,
    // 権限の再確認中は、新着を一覧に加えない（前の権限のスコープの購読から届いた通知を、確認が終わる前に表示しない。PERM-5）。
    // 確認の結果、権限が変われば scopeVersion が変わり、保留した新着ごと取得し直す。変わらなければ「新着を表示」で表示できる
    holdIncoming: centerOpen || route.page === "notifications" || permissionUnverified,
    subscriberLabel: "account-app",
  })
  // 画面に渡すお知らせの状態。新しいスコープの権限を確認するまで（取得しない間）は、取得中として示す（aria-busy、Skeleton）。
  // 最初の権限の取得に失敗した場合は、お知らせの取得の失敗として示し、再試行で権限を取得し直す（ホームとお知らせのページは
  // 権限を必要としないため、本文に「権限を再確認」が出ない。再試行がないと、読み込み中の表示のまま回復できない）
  const shownFeed: typeof feed =
    grants !== null ? feed : access.status === "error" ? { ...feed, status: "error", reload: access.reload } : { ...feed, status: "loading" }
  useEffect(() => setCenterOpen(false), [ws])
  // 接続が回復したら（切断の後に online）、お知らせを取得し直す。結果が不明な既読の更新は再実行しない（取得だけを再開する）
  const outageSeq = monitor.connectivity.lastOutage?.seq ?? 0
  const { reload: reloadFeed } = feed
  useEffect(() => {
    if (outageSeq > 0) reloadFeed()
  }, [outageSeq, reloadFeed])
  // 通知から移動する処理は、開始したワークスペースと権限のスコープでだけ続ける。確認の応答を待つ間に切り替えたら、移動しない
  const navigationGuard = useScopeGuard(`${userId}:${ws}:${permissionKey}`)
  const onNotificationNavigate: OnNavigate = async (target, { workspaceId }) => {
    const ticket = navigationGuard.begin("navigate")
    // 通知のリンクを認可済みとして信頼しない。対象の存在と閲覧の権限を、移動の前に確かめる。
    const check = await connectedNotificationsApi.resolveTarget({ userId, workspaceId }, target, { signal: ticket.signal })
    const current = navigationGuard.isLatest(ticket)
    navigationGuard.release(ticket)
    if (!current) return { status: "cancelled" }
    if (check.status === "deleted") return { status: "unavailable", reason: "deleted", message: `${target.label}は削除されています。お知らせは残しています。` }
    if (check.status === "forbidden") return { status: "unavailable", reason: "forbidden", message: "この対象を閲覧する権限がありません。管理者に権限を依頼してください。" }
    const next: Partial<AccountRoute> =
      target.kind === "customer" ? { page: "customer", id: target.id } : target.kind === "job" ? { page: "jobs" } : { page: "settings", cat: "security" }
    const needed = pagePermission[next.page as AccountPage]
    // クリックした時点ではなく、確認の応答の後の最新の権限で判断する（再確認中は許可しない）。
    // access.latest() は commit した時点の値で照合する。変更の知らせを受けた処理の中で reload() を呼んだ後は、確認済みの権限を返さない
    const decide = () => (needed ? decideAccess(access.latest(), { permissions: [needed] }) : null)
    const blockedResult = (decision: NonNullable<ReturnType<typeof decide>>) =>
      // 権限を確認している間（再確認中、確認の失敗）は、権限がないとは示さず、通知を既読にしない（NTF-1）
      !decision.allowed && decision.reason.kind === "unresolved"
        ? ({ status: "unavailable", reason: "unresolved", message: `${restrictionText(decision.reason)}。確認できてから、もう一度開いてください。` } as const)
        : ({ status: "unavailable", reason: "forbidden", message: "この対象を閲覧する権限がありません。管理者に権限を依頼してください。" } as const)
    const decision = decide()
    if (decision && !decision.allowed) return blockedResult(decision)
    const result = await requestNavigate(
      { ws: workspaceId as WorkspaceId, ...next },
      {
        // 確認の Dialog の前に通知センターを閉じる（モバイルの通知センターはモーダルの Sheet で、外の Dialog を操作できなくなるため）
        beforeConfirm: () => setCenterOpen(false),
        // 取りやめた場合は、通知センターを開くボタンへフォーカスを戻す（押した通知は閉じた通知センターの中にあり、戻せない）
        returnFocus: () => document.querySelector<HTMLElement>("[data-testid=ntf-trigger]")?.focus(),
        // 未保存の変更の確認を閉じた後の移動も、その時点の最新の権限で判断し直す（NTF-3）
        recheck: () => decide()?.allowed !== false,
      }
    )
    if (result === "blocked") {
      const latest = decide()
      return latest && !latest.allowed ? blockedResult(latest) : { status: "cancelled" }
    }
    return result === "navigated" ? { status: "navigated" } : { status: "cancelled" }
  }

  const page = (pagePermissionKnown(route.page) ? route.page : null) as AccountPage | null
  const can = (p: Permission | null) => p === null || permissions.includes(p)
  const navItem = (id: AccountPage, icon: typeof House) => ({ id, label: navLabels[id], icon, href: accountHref({ page: id, ws }) })
  // 権限が確定するまで、権限の必要な項目を表示しない（表示した後で消すと、存在を知らせることになる）。
  // 「ホーム」の下は、権限の必要な項目だけにする。権限の要らない「お知らせ」（ヘッダーのボタン）と「稼働状況」（アカウントのメニュー）を
  // 下に置くと、権限が届いたときに動く。上に置くと、業務の項目が後になる（navigation.md の並び順）
  const groups: NavGroup[] = [
    { items: [navItem("home", House)] },
    ...(can("customers.view") ? [{ items: [navItem("customers", Building2), navItem("jobs", ListChecks)] }] : []),
    ...(can("members.view") ? [{ label: "管理", items: [navItem("members", Users)] }] : []),
  ]
  // お知らせはヘッダーから、稼働状況はアカウントのメニューから開く。Sidebar に項目がないため、どの項目も現在地にしない
  const currentNav = route.page === "customer" ? "customers" : route.page === "notifications" || route.page === "status" ? "" : route.page

  let body: ReactNode
  const needed = page ? pagePermission[page] : null
  const decision = needed ? decideAccess(access, { permissions: [needed] }) : null
  if (!page) {
    body = (
      <AccessState
        kind="not-found"
        headingLevel={1}
        actions={
          <Button variant="outline" onClick={() => go({ page: "home" })}>
            <T>ホームへ移動</T>
          </Button>
        }
      />
    )
  } else if (decision && !decision.allowed && decision.reason.kind === "unresolved" && decision.reason.status === "loading") {
    body = <PageFrame title={navLabels[page]} busy={t("権限を確認しています")} />
  } else if (decision && !decision.allowed && decision.reason.kind === "unresolved" && decision.reason.status === "refreshing" && decision.reason.missing?.length) {
    // 前の権限では開けなかったページ。新しい権限で開ける可能性があるため「権限がない」とは示さず、確認が終わるまで内容を描画しない（PERM-6）
    body = <PageFrame title={navLabels[page]} busy={t("最新の権限を確認しています")} />
  } else if (
    decision &&
    !decision.allowed &&
    decision.reason.kind === "unresolved" &&
    (decision.reason.status === "error" || (decision.reason.status === "stale" && decision.reason.missing?.length))
  ) {
    body = (
      <PageFrame title={navLabels[page]}>
        <LocalizedDataRegionError title={t("権限を確認できませんでした")} description={t("表示できる内容を確かめられないため、表示していません。")} onRetry={access.reload} />
      </PageFrame>
    )
  } else if (decision && !decision.allowed && (decision.reason.kind === "authorization" || decision.reason.kind === "entitlement")) {
    body = (
      <AccessState
        kind="forbidden"
        headingLevel={1}
        description={contactText(scope, "必要な場合は、")}
        actions={
          <Button variant="outline" onClick={() => go({ page: "home" })}>
            <T>ホームへ移動</T>
          </Button>
        }
      />
    )
  } else {
    body = (
      <PageBody
        page={page}
        route={route}
        userId={userId}
        scope={scope}
        access={access}
        revision={revision}
        permissions={permissions}
        monitor={monitor}
        feed={shownFeed}
        notificationsApi={connectedNotificationsApi}
        onNavigate={onNotificationNavigate}
        go={go}
      />
    )
  }

  return (
    <AppShell>
      <AccountSidebar
        userId={userId}
        ws={ws}
        groups={groups}
        currentId={currentNav}
        statusOpen={route.page === "status"}
        settingsHref={accountHref({ page: "settings", ws })}
        onNavigate={(id, e) => {
          e.preventDefault()
          go(id === "settings" ? { page: "settings" } : { page: id })
        }}
        onWorkspaceChange={(next) => void requestNavigate({ ws: next, page: "home" })}
        onStatus={() => go({ page: "status" })}
        onProfile={() => go({ page: "settings", cat: "profile" })}
        onSignOut={() => void requestNavigate("sign-out")}
      />
      <AppShellBody>
        <AppShellHeader className="@container/acct-header">
          <SidebarTrigger className="-ml-2 md:hidden" />
          {/* 文字を拡大して名前を示す幅がない場合は、読み上げだけに残す */}
          <span className="flex min-w-0 items-center gap-3 overflow-hidden text-ui font-semibold @max-[17rem]/acct-header:sr-only md:hidden">
            <ProductMark />
            <span className="truncate"><T>Flow 営業管理</T></span>
          </span>
          <span className="hidden min-w-0 truncate text-ui text-muted-foreground md:inline" data-testid="acct-workspace">
            {orgNameOf(ws)}
          </span>
          {/* 複数のページに関わる障害とオフラインは、main の外（ヘッダー）に示す。main のスクロールで隠れず、現れても内容を動かさない */}
          <SystemBannerArea placement="header" monitor={monitor} onShowDetails={() => go({ page: "status" })} />
          <div className="ml-auto flex items-center">
            <NotificationHeaderCenter
              userId={userId}
              workspaceId={ws}
              scopeVersion={permissionKey}
              feed={shownFeed}
              open={centerOpen}
              onOpenChange={setCenterOpen}
              onNavigate={onNotificationNavigate}
              onOpenAll={() => {
                setCenterOpen(false)
                go({ page: "notifications" })
              }}
              onOpenSettings={() => {
                setCenterOpen(false)
                go({ page: "settings", cat: "notifications" })
              }}
            />
          </div>
        </AppShellHeader>
        <p className="sr-only" role="status" aria-live="polite" data-testid="acct-permission-notice">
          <T>{notice}</T>
        </p>
        <AppShellMain pageKey={`${ws}:${route.page}:${route.id ?? ""}:${route.page === "settings" ? "" : route.cat ?? ""}`} data-testid="acct-main">
          {body}
          <div className="px-4 pb-16 md:px-6">
            <AccountVerifyPanel phase="app" start="signin" onStartChange={() => undefined} signedIn={{ userId, workspaceId: ws }} onExpireSession={expireSession} />
          </div>
        </AppShellMain>
      </AppShellBody>
    </AppShell>
  )
}

// Object のプロトタイプの名前（constructor、toString など）を既知のページとして扱わない
const pagePermissionKnown = (page: string): page is AccountPage => Object.hasOwn(pagePermission, page)

// ---------------------------------------------------------------- ページ
function PageFrame({ title, description, actions, busy, children }: { title: string; description?: ReactNode; actions?: ReactNode; busy?: string; children?: ReactNode }) {
  return (
    <PageLayout width="standard">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle><T>{title}</T></PageHeaderTitle>
          <T>{description && <PageHeaderDescription><T>{description}</T></PageHeaderDescription>}</T>
        </PageHeaderContent>
        {actions && <PageHeaderActions>{actions}</PageHeaderActions>}
      </PageHeader>
      <T>{busy ? (
        <p className="text-ui text-muted-foreground" aria-busy="true">
          {busy}
        </p>
      ) : (
        children
      )}</T>
    </PageLayout>
  )
}

type PageBodyProps = {
  page: AccountPage
  route: AccountRoute & { ws: WorkspaceId }
  userId: UserId
  scope: { userId: UserId; workspaceId: WorkspaceId }
  access: PermissionAccess
  revision: number
  permissions: readonly Permission[]
  monitor: SystemMonitor
  feed: ReturnType<typeof useMockNotificationFeed>
  /** 接続の監視とつないだお知らせの API */
  notificationsApi: typeof notificationsApi
  onNavigate: OnNavigate
  go: (next: Partial<AccountRoute>) => void
}

function PageBody(props: PageBodyProps) {
  const t = useSystemAccountText()
  const { page, route, userId, scope, access, revision, monitor, feed, onNavigate, go } = props
  const ws = route.ws
  switch (page) {
    case "home":
      return <HomePage {...props} />
    case "customers":
      return <CustomersPage {...props} />
    case "customer":
      return (
        <PageFrame title={t("顧客の詳細")}>
          <div className="flex flex-col gap-6">
            <div>
              <Button variant="link" className="px-0" onClick={() => go({ page: "customers" })}>
                <T>顧客の一覧に戻る</T>
              </Button>
            </div>
            {route.id ? (
              <CustomerEditor
                key={`${ws}:${route.id}`}
                scope={scope}
                api={permissionServer.api}
                access={access}
                revision={revision}
                recordId={route.id}
                headingAs="h2"
                connectivity={connectivityOf(monitor)}
                serviceUnavailable={serviceBlocked(monitor, "customers")}
              />
            ) : (
              <AccessState kind="not-found" headingLevel={2} />
            )}
          </div>
        </PageFrame>
      )
    case "notifications":
      return (
        <PageLayout width="standard">
          <NotificationInbox userId={userId} workspaceId={ws} feed={feed} onNavigate={onNavigate} headingLevel={1} />
        </PageLayout>
      )
    case "settings":
      return <SettingsPage {...props} />
    case "members":
      return (
        <PageFrame title={t("メンバーと権限")} description={t("ロールの名前だけでなく、ロールごとに実際にできる操作を示します。")}>
          <RoleManagement scope={scope} api={permissionServer.api} access={access} revision={revision} headingAs="h2" />
        </PageFrame>
      )
    case "jobs": {
      // 権限の再確認中（refreshing）と再確認の失敗（stale）では、前の権限で開始させない
      const canExport = decideAccess(access, { permissions: ["customers.export"] }).allowed
      const mutation = monitor.mutation("export")
      // 開始の直前に、最新の権限（access.latest()）で判断し直す。描画の時点の canExport だけに頼らない
      const canStart = () => (decideAccess(access.latest(), { permissions: ["customers.export"] }).allowed ? null : "最新の権限を確認できるまで、開始できません。")
      return (
        <PageFrame title={t("処理の状況")} description={t("書き出しと取り込みは、このページを離れても続きます。戻ったときに、結果を確かめられます。")}>
          <BackgroundJobsPanel
            monitor={monitor}
            workspace={ws}
            // 接続とサービスの状態は、理由ごとの文にする（オフライン、接続の確認中、障害、メンテナンスを 1 つの文にしない。PERM-4）
            unavailableReason={!canExport ? exportBlockedText(access) : !mutation.allowed ? mutationReason(mutation.reason, "書き出しを開始") : undefined}
            unavailableKind={!canExport ? exportBlockedKind(access) : "connectivity"}
            canStart={canStart}
          />
        </PageFrame>
      )
    }
    case "status":
      return (
        <PageFrame title={t("稼働状況")} description={t("機能ごとの状態と、現在の障害、メンテナンスの予定を示します（模擬の監視）。")}>
          <StatusPageExample headingLevel={2} />
        </PageFrame>
      )
  }
}

// ---------------------------------------------------------------- 監視の状態を、操作の条件に分ける
// 接続（オフライン、未確認）と、サービスの状態（障害、メンテナンス）を区別する。障害を「オフライン」と示さない。

/**
 * 接続の状態。unknown（確認していない）と connecting（再接続の確認中）は unconfirmed として渡し、確認済みの online と区別する
 * （操作は許可しない）。connecting を「オフライン」と示さない（Banner は「再接続しています」と示すため。SYS-1）
 */
function connectivityOf(monitor: SystemMonitor): "online" | "offline" | "unconfirmed" {
  const status = monitor.connectivity.status
  if (status === "online") return "online"
  if (status === "unknown" || status === "connecting") return "unconfirmed"
  return "offline"
}

/** サービスが障害かメンテナンスで、登録・更新・削除を受け付けない */
function serviceBlocked(monitor: SystemMonitor, component: "customers" | "export") {
  const m = monitor.mutation(component)
  return !m.allowed && (m.reason === "outage" || m.reason === "maintenance")
}

function operationConditionsOf(monitor: SystemMonitor): OperationConditions {
  const connectivity = connectivityOf(monitor)
  return {
    offline: connectivity === "offline",
    connectivity,
    unavailable: (["customers", "export"] as const).filter((c) => serviceBlocked(monitor, c)),
    pending: false,
    unmetPrerequisites: [],
  }
}

/** 書き出しを開始できない理由（権限）。最新の権限を確認している間は、権限がないとは示さない */
function exportBlockedText(access: PermissionAccess) {
  const decision = decideAccess(access, { permissions: ["customers.export"] })
  if (!decision.allowed && decision.reason.kind === "unresolved") return "最新の権限を確認できるまで、開始できません。"
  return "顧客を書き出す権限がありません。"
}

function exportBlockedKind(access: PermissionAccess) {
  const decision = decideAccess(access, { permissions: ["customers.export"] })
  return decision.allowed ? null : decision.reason.kind
}

function HomePage(props: PageBodyProps) {
  const t = useSystemAccountText()
  const { userId, route, permissions, access, go } = props
  const ws = route.ws
  const membership = membershipOf(userId, ws)
  const viewer = useMemo(
    () => ({ userId, workspaceId: ws as string, permissions, joinedBy: membership?.joinedBy ?? ("invited" as const) }),
    [userId, ws, permissions, membership?.joinedBy]
  )
  // 権限を確定できない間（取得中、再確認中、失敗）は、前の権限で対象の作業を導かない
  const unresolved = access.status === "loading" || access.status === "error" ? access.status : unverifiedStatus(access)
  const pending = unresolved ? checklistPendingText[unresolved] : null
  const product = useChecklistResults(props, !pending)
  // 表示の状態（progress）は、現在のスコープの確定した権限があるまで取得しない（ログインとワークスペースの切り替えの直後）。
  // その間は pending（「権限を確認しています。」、取得の失敗）を示す。同じスコープの再確認中と再確認の失敗は、取得を続ける
  const confirmed = access.grants !== null && access.grants.scope === scopeKeyOf(props.scope)
  const state = useGettingStarted({
    viewer,
    api: onboardingApi,
    tasks: accountTasks,
    results: product.results,
    resultsError: product.error,
    pending,
    enabled: confirmed,
  })
  const hidden = state.checklist?.presentation === "hidden"
  const checklistFocus = useChecklistFocus(hidden)
  const setVisibility: typeof state.setVisibility = (next) => {
    checklistFocus.onPress(next)
    state.setVisibility(next)
  }
  // 「最近の顧客」の下に置く。Checklist、取得の失敗、「はじめにやることを表示」のどれが後から届いても、顧客のリンクは動かない。
  // Checklist の取得が終わらない場合も、顧客のリンクは届いた時点で押せる
  const gettingStarted = (
    <div className="flex flex-col gap-3">
      {hidden && (
        <Button ref={checklistFocus.buttonRef} variant="outline" className="self-start" onClick={() => setVisibility("expanded")} data-testid="acct-checklist-show">
          <T>はじめにやることを表示</T>
        </Button>
      )}
      <GettingStartedConnected checklistRef={checklistFocus.checklistRef} state={{ ...state, setVisibility }} onOpenTask={(id) => go(taskRoute[id] ?? { page: "home" })} />
    </div>
  )
  return (
    <PageFrame title={t("ホーム")} description={`${orgNameOf(ws)}・${membership ? roles[membership.role].name : ""}`}>
      <div className="flex flex-col gap-12">
        {permissions.includes("customers.view") ? <CustomerLinks {...props} limit={5} title={t("最近の顧客")} after={gettingStarted} /> : gettingStarted}
      </div>
    </PageFrame>
  )
}

/**
 * Checklist の作業結果を、この製品のデータから導く（ONB-2）。Onboarding の模擬のサーバーの作業結果は使わない。
 * - 最初の顧客：顧客の一覧（権限の模擬のサーバー）に 1 件以上ある
 * - 既存の顧客の取り込み：処理の状況（System States の模擬のサーバー）に、1 件以上を取り込んだ取り込みがある
 * - メンバーの招待：組織のメンバー（権限の模擬のサーバー）が 2 人以上いる
 * 取得の権限がない作業は、作業の権限（customers.edit、members.manage）がなく Checklist の対象にならない。
 * results が null の間は取得中（Checklist を導かない）。
 */
function useChecklistResults({ scope, revision, permissions, route }: PageBodyProps, enabled: boolean) {
  const scopeKey = scopeKeyOf(scope)
  const canView = permissions.includes("customers.view")
  const overview = useBrowseData({
    query: revision,
    queryKey: `checklist:${revision}`,
    scopeKey,
    enabled: enabled && canView,
    fetcher: (_, { signal }) => permissionServer.api.fetchOverview(scopeKey, "", { signal }),
  })
  const jobs = useBrowseData({
    query: route.ws,
    scopeKey,
    enabled: enabled && canView,
    fetcher: (ws, { signal }) => systemServer.listJobs(ws, signal),
  })
  if (!enabled) return { results: null, error: false }
  if (!canView) return { results: { account: [], workspace: [] }, error: false }
  if (overview.status === "error" || jobs.status === "error") return { results: null, error: true }
  if (!overview.isCurrent || !jobs.isCurrent || !overview.data || !jobs.data) return { results: null, error: false }
  const workspace: OnboardingTaskId[] = []
  if (overview.data.customerCount > 0) workspace.push("first-customer")
  if (jobs.data.some((j) => j.kind === "import" && (j.counts?.succeeded ?? 0) > 0)) workspace.push("import-customers")
  if ((overview.data.members?.length ?? 0) > 1) workspace.push("invite-members")
  return { results: { account: [], workspace }, error: false }
}

function CustomersPage(props: PageBodyProps) {
  const t = useSystemAccountText()
  const { scope, access, revision, monitor } = props
  return (
    <PageFrame title={t("顧客")}>
      <div className="flex flex-col gap-10">
        <RestrictedOperations
          scope={scope}
          api={permissionServer.api}
          access={access}
          revision={revision}
          conditions={operationConditionsOf(monitor)}
        />
        <CustomerLinks {...props} title={t("顧客の一覧")} />
      </div>
    </PageFrame>
  )
}

/**
 * 閲覧できる顧客の一覧。担当者だけに制限された顧客は、サーバーが件数と一覧に含めない。
 * after：一覧の下に置く内容。一覧の高さが決まるまで（取得中）は描画しない（描画した後に、中の押せる操作が下へ動くため）
 */
function CustomerLinks({ scope, revision, go, limit, title, after }: PageBodyProps & { limit?: number; title: string; after?: ReactNode }) {
  const t = useSystemAccountText()
  const locale = usePreviewLocale()
  const scopeKey = scopeKeyOf(scope)
  const data = useBrowseData({
    query: revision,
    queryKey: `customers:${revision}`,
    scopeKey,
    fetcher: (_, { signal }) => permissionServer.api.fetchOverview(scopeKey, "", { signal }),
  })
  const current = data.isCurrent ? data.data : undefined
  const headingId = `acct-customers-${limit ? "recent" : "all"}`
  if (data.status === "error")
    return (
      <>
        <LocalizedDataRegionError title={t("顧客を取得できませんでした")} onRetry={data.reload} />
        {after}
      </>
    )
  const shown = current ? (limit ? current.customers.slice(0, limit) : current.customers) : []
  return (
    <>
      <section aria-labelledby={headingId} aria-busy={!current || undefined} className="flex flex-col gap-3">
        <h2 id={headingId} className="text-heading">
          <T>{title}</T>
        </h2>
        <T>{!limit && (
          <p className="text-ui text-muted-foreground" data-testid="acct-customer-count">
            {current ? locale === "en" ? `${current.customerCount} customers` : `${current.customerCount} 件` : t("読み込んでいます")}
          </p>
        )}</T>
        <T>{!current && limit && <p className="text-ui text-muted-foreground"><T>読み込んでいます</T></p>}</T>
        <T>{current && shown.length === 0 && <p className="text-ui text-muted-foreground"><T>表示できる顧客はありません</T></p>}</T>
        <T>{shown.length > 0 && (
          <ul className="flex flex-col text-ui" data-testid={limit ? "acct-recent-customers" : "acct-customers"}>
            {shown.map((c) => (
              <li key={c.id} className="border-b border-border last:border-b-0">
                <a
                  href={accountHref({ page: "customer", ws: scope.workspaceId, id: c.id })}
                  onClick={(e) => {
                    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                    e.preventDefault()
                    go({ page: "customer", id: c.id })
                  }}
                  className="flex min-h-11 items-center rounded-xs underline-offset-4 outline-none hover:underline focus-visible:focus-ring"
                >
                  <T>{c.company}</T>
                </a>
              </li>
            ))}
          </ul>
        )}</T>
        {limit && current && current.customerCount > limit && (
          <div>
            <Button variant="link" className="px-0" onClick={() => go({ page: "customers" })}>
              {locale === "en" ? `View all customers (${current.customerCount})` : <><T>すべての顧客を見る（</T>{current.customerCount} 件）</>}
            </Button>
          </div>
        )}
      </section>
      {current && after}
    </>
  )
}

function SettingsPage({ userId, route, permissions, access, monitor, notificationsApi: connectedNotificationsApi, go }: PageBodyProps) {
  const t = useSystemAccountText()
  const ws = route.ws
  // 設定の保存を接続の監視とつなぐ。接続を確認できない間（オフラインなど）は、即時保存と明示的な保存を送らない（SYS-3）
  const connectedSettingsApi = useConnectedApi(settingsApi, monitor, settingsMutations)
  const settingsScope = useMemo(() => ({ userId, workspaceId: ws, permissions }), [userId, ws, permissions])
  const [browserPermission, setBrowserPermission] = useState<BrowserPermission>("default")
  return (
    // 対象（個人の設定の利用者、組織の設定のワークスペース）は、カテゴリの一覧のグループの名前で示し、Page Header で繰り返さない（settings.md）
    <PageFrame title={t("設定")}>
      <SettingsArea
        scope={settingsScope}
        api={connectedSettingsApi}
        // 権限の再確認中は、組織の設定とメンバーの一覧（保護された情報）を表示せず、保存と削除を始めない
        access={access}
        category={asCategory(route.cat)}
        onCategoryChange={(cat) => go({ page: "settings", cat })}
        hrefFor={(cat) => accountHref({ page: "settings", ws, cat })}
        // 保存が権限不足で拒否された：最新の権限を取り直す（Sidebar、ページのアクセス、設定の表示を更新する）
        onPermissionDenied={access.reload}
        notifications={
          <NotificationSettingsMatrix
            api={connectedNotificationsApi}
            userId={userId}
            workspaceId={ws}
            browserPermission={browserPermission}
            // 模擬：実際の Notification.requestPermission() は呼ばない
            onRequestBrowserPermission={() => setBrowserPermission("granted")}
            headingLevel={3}
            // 保存が権限不足で拒否された：最新の権限を取り直す（個人の設定と同じ）
            onPermissionDenied={access.reload}
          />
        }
      />
    </PageFrame>
  )
}

// ---------------------------------------------------------------- Sidebar
function AccountSidebar({
  userId,
  ws,
  groups,
  currentId,
  statusOpen,
  settingsHref,
  onNavigate,
  onWorkspaceChange,
  onStatus,
  onProfile,
  onSignOut,
}: {
  userId: UserId
  ws: WorkspaceId
  groups: NavGroup[]
  currentId: string
  /** 稼働状況のページを表示している（メニューの項目に現在地を示す） */
  statusOpen: boolean
  settingsHref: string
  onNavigate: (id: AccountPage, event: MouseEvent) => void
  onWorkspaceChange: (ws: WorkspaceId) => void
  onStatus: () => void
  onProfile: () => void
  onSignOut: () => void
}) {
  const { isMobile, setOpenMobile } = useSidebar()
  const user = users[userId]
  const list = workspacesOf(userId)
  const navigate = (id: string, e: MouseEvent) => {
    onNavigate(id as AccountPage, e)
    if (isMobile) setOpenMobile(false)
  }
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="flex-row items-center group-data-[collapsible=icon]/sidebar:flex-col">
        <a
          href={accountHref({ page: "home", ws })}
          onClick={(e) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
            navigate("home", e)
          }}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-sm px-2 outline-none focus-visible:focus-ring group-data-[collapsible=icon]/sidebar:w-10 group-data-[collapsible=icon]/sidebar:flex-none group-data-[collapsible=icon]/sidebar:justify-center group-data-[collapsible=icon]/sidebar:px-0"
        >
          <ProductMark />
          <span className="truncate text-ui font-semibold group-data-[collapsible=icon]/sidebar:sr-only"><T>Flow 営業管理</T></span>
        </a>
        {!isMobile && <SidebarTrigger />}
      </SidebarHeader>
      <SidebarContent>
        <SidebarNav groups={groups} currentId={currentId} onNavigate={navigate} />
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarNavItem item={{ id: "settings", label: "設定", icon: Settings, href: settingsHref }} currentId={currentId} onNavigate={navigate} />
          <SidebarMenuItem>
            <DropdownMenu>
              <SidebarMenuButton size="lg" render={<DropdownMenuTrigger />} className="group-data-[collapsible=icon]/sidebar:size-10" data-testid="acct-account-menu">
                <div className="flex shrink-0">
                  <Avatar size="sm">
                    <AvatarFallback className="bg-sidebar-accent text-sidebar-accent-foreground"><T>{getInitials(user.name)}</T></AvatarFallback>
                  </Avatar>
                </div>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium text-sidebar-foreground"><T>{user.name}</T></span>
                  <span className="truncate text-caption">{orgNameOf(ws)}</span>
                </span>
                <ChevronsUpDown aria-hidden="true" className="ml-auto size-4! group-data-[collapsible=icon]/sidebar:hidden" />
              </SidebarMenuButton>
              <DropdownMenuContent side={isMobile ? "top" : "right"} align="end" sideOffset={12} className="min-w-[min(15rem,var(--available-width))]">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{user.email}</DropdownMenuLabel>
                </DropdownMenuGroup>
                {list.length > 1 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel><T>ワークスペース</T></DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={ws} onValueChange={(v) => v !== ws && onWorkspaceChange(v as WorkspaceId)}>
                        {list.map((w) => (
                          // 選んだら閉じる（Base UI の RadioItem は既定では閉じない。切り替えの後もメニューが開いたまま残らないように）
                          <DropdownMenuRadioItem key={w.id} value={w.id} closeOnClick>
                            {orgNameOf(w.id)}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuGroup>
                  </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onProfile}>
                  <UserRound />
                  <T>プロフィール</T>
                </DropdownMenuItem>
                {/* 権限を確認できない間も開ける所に置く */}
                <DropdownMenuItem
                  aria-current={statusOpen ? "page" : undefined}
                  className={statusOpen ? "pr-10 font-semibold" : undefined}
                  onClick={() => {
                    onStatus()
                    if (isMobile) setOpenMobile(false)
                  }}
                >
                  <Activity />
                  <T>稼働状況</T>
                  {statusOpen && <Check aria-hidden="true" className="absolute right-3" />}
                </DropdownMenuItem>
                {/* 通常のログアウトは確認せず、Destructive の色にしない。未保存の変更がある場合だけ確認する */}
                <DropdownMenuItem onClick={onSignOut}>
                  <LogOut />
                  <T>ログアウト</T>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
