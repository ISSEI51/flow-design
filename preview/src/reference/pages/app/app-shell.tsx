import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Activity, BarChart3, Bell, ChevronsUpDown, House, LogOut, Settings, ShieldCheck, Upload, UserCog, UserRound, Users } from "lucide-react"

import { Avatar, AvatarFallback, getInitials } from "@/components/ui/avatar"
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
import { Button } from "@/components/ui/button"
import { useToast } from "@/components/ui/toast"
import { GlassBackground } from "@/glass/glass-background"
import { useSurface } from "@/lib/surface"
import { cn } from "@/lib/utils"
import { useAccess } from "@/patterns/access"
import { AppShell, AppShellBody, AppShellHeader, AppShellMain, useAppShell } from "@/patterns/app-shell"
import { useBrowseData } from "@/patterns/browse-data"
import { SidebarNav, SidebarNavItem, type NavGroup, type NavLinkItem } from "@/patterns/sidebar-nav"
import { SystemBanner, type SystemBannerIssue } from "@/patterns/system-banner"
import { summarizeIssues } from "@/patterns/system-status"
import { useStableIssues } from "@/patterns/system-status-hooks"

import {
  destination,
  referenceRoutes,
  referenceScopeKey,
  serviceComponentLabels,
  signInDestination,
  type PermissionId,
  type ReferenceDestination,
  type ReferenceGrants,
  type ReferenceRouteId,
  type RequestScope,
  type ServiceComponent,
} from "../.."
import { ReferenceConnectivityProvider, useAccessSignal, useReferenceConnectivity, useReferenceEvents, type ReferenceLayoutContext } from "../../adapter"
import { previewBackground } from "../../../preview-surface"
import { ProductLogo } from "../authentication/auth-shared"
import { GettingStartedPanel, GettingStartedReopen, useGettingStarted } from "../authentication/getting-started-panel"
import { AppNotifications, appNotificationContent, useAppNotificationFeed } from "./app-notifications"

// Reference Applicationの App Shell（プレビュー専用。Registry には含めない）。
// ReferencePreview の layout に接続する。画面の内容だけが履歴の項目ごとに作り直され、この Shell は移動しても保たれる。
// - 認証の画面（shell が minimal の route）と、表示する移動先がない間（再認証の画面、切り替えの直後）は、外側を囲まない。
// - Sidebar：業務の順序で、主な入口だけを並べる（20 種類すべてを並べない）。深い画面（詳細、編集、比較、明細、契約の登録、
//   組織と通知の設定）へは、画面の中の移動でたどり着く。権限のない入口は示さない（画面の表示の判断であり、認可の代わりではない）。
// - 現在地の判定は、layout が受け取る destination で行う（router.destination は使わない）。
// - アカウントメニュー：組織の切り替え（setWorkspace。未保存の変更の確認を通す）、個人の設定、ログアウト。
// - 通知センター（app-notifications.tsx）と System Banner（接続とサービスの状態）を、ヘッダーと内容の上に置く。
// - Getting Started の Checklist は、ホーム（ログインの後の最初の画面）の上部にだけ置く。

type NavEntry = { id: string; label: string; icon: NavLinkItem["icon"]; route: ReferenceRouteId; needs: PermissionId[] }

/** 主な入口（業務の順序）。ホームは、権限に応じて決める（homeDestination） */
const workItems: NavEntry[] = [
  { id: "operations", label: "業務の状況", icon: Activity, route: "dashboard.operational", needs: ["analytics.view", "applications.view"] },
  { id: "customers", label: "顧客", icon: Users, route: "data.list", needs: ["customers.view"] },
  { id: "analytics", label: "分析", icon: BarChart3, route: "analytics.overview", needs: ["analytics.view"] },
  { id: "import", label: "取り込み", icon: Upload, route: "workflow.import", needs: ["imports.run"] },
]
const adminItems: NavEntry[] = [
  { id: "members", label: "メンバー", icon: UserCog, route: "admin.members", needs: ["members.view"] },
  { id: "roles", label: "ロール", icon: ShieldCheck, route: "admin.roles", needs: ["roles.view"] },
]

/** 画面の route と、Sidebar の現在地の対応。深い画面は、たどってきた入口を現在地にする */
const currentOf: Partial<Record<ReferenceRouteId, string>> = {
  "dashboard.operational": "operations",
  "data.list": "customers",
  "data.detail": "customers",
  "data.create": "customers",
  "data.edit": "customers",
  "workflow.contract-registration": "customers",
  "analytics.overview": "analytics",
  "analytics.comparison": "analytics",
  "analytics.drill-down": "analytics",
  "workflow.import": "import",
  "admin.members": "members",
  "admin.roles": "roles",
  "settings.profile": "settings",
  "settings.organization": "settings",
  "settings.notifications": "settings",
}

const has = (grants: ReferenceGrants | null, needs: readonly PermissionId[]) => grants !== null && needs.every((p) => (grants.permissions as readonly string[]).includes(p))

/** ホーム：経営の指標を閲覧できる利用者は Strategic Dashboard、閲覧できない利用者は顧客の一覧、どちらもできない場合は個人の設定 */
export function homeDestination(grants: ReferenceGrants | null): ReferenceDestination {
  if (has(grants, ["analytics.view"])) return destination("dashboard.strategic")
  if (has(grants, ["customers.view"])) return destination("data.list")
  return destination("settings.profile")
}

/** ホームになりうる画面（homeDestination の行き先） */
const homeRoutes = new Set<string>(["dashboard.strategic", "data.list", "settings.profile"])

/**
 * ページの位置が決まるまで（上に置く要素を取得している間）の、ページの読み込み中の状態。ページは描画したまま（取得は並行して進める）、
 * inert で押せずフォーカスも受けない状態にし、押せる要素を同じ大きさの Skeleton の見た目にする（文字とアイコンを隠す。
 * ページの Skeleton と見出しは、そのまま示す）。pending でない間は、配置に加わらない（display: contents）
 * inert の間は h1 もフォーカスを受けないため、移動の後のフォーカスは main に置かれる。pending が終わったら h1 へ移す（focusHeading）
 */
function LayoutPending({ pending, children }: { pending: boolean; children: ReactNode }) {
  const { focusHeading } = useAppShell()
  useEffect(() => {
    if (!pending) focusHeading()
  }, [pending, focusHeading])
  return (
    <div
      data-layout-pending={pending || undefined}
      inert={pending || undefined}
      className={cn(
        "contents",
        pending &&
          "[&_:is(button,a[href],input,select,textarea,summary,[role=button],[role=combobox],[role=switch],[role=checkbox],[role=radio],[role=tab],[role=link])]:border-transparent! [&_:is(button,a[href],input,select,textarea,summary,[role=button],[role=combobox],[role=switch],[role=checkbox],[role=radio],[role=tab],[role=link])]:bg-border! [&_:is(button,a[href],input,select,textarea,summary,[role=button],[role=combobox],[role=switch],[role=checkbox],[role=radio],[role=tab],[role=link])]:text-transparent! [&_:is(button,a[href],input,select,textarea,summary,[role=button],[role=combobox],[role=switch],[role=checkbox],[role=radio],[role=tab],[role=link])]:shadow-none! [&_:is(button,a[href],input,select,textarea,summary,[role=button],[role=combobox],[role=switch],[role=checkbox],[role=radio],[role=tab],[role=link])]:decoration-transparent! [&_:is(button,a[href],input,select,textarea,summary,[role=button],[role=combobox],[role=switch],[role=checkbox],[role=radio],[role=tab],[role=link])]:motion-safe:animate-pulse [&_:is(button,a[href],input,select,textarea,summary,[role=button],[role=combobox],[role=switch],[role=checkbox],[role=radio],[role=tab],[role=link])_*]:invisible!"
      )}
    >
      {children}
    </div>
  )
}

/** layout：組織への所属が必要な画面だけを App Shell で囲む */
export function ReferenceAppLayout(context: ReferenceLayoutContext, locale: "ja" | "en" = "ja") {
  const { children, destination: shown, scope, session } = context
  if (!shown || referenceRoutes[shown.route].access !== "workspace" || !scope || !session) return <>{children}</>
  return (
    <AppFrame {...context} shown={shown} scope={scope} locale={locale}>
      {children}
    </AppFrame>
  )
}

function AppFrame({ children, shown, scope, pageKey, router, session, setWorkspace, backend, locale }: ReferenceLayoutContext & { shown: ReferenceDestination; scope: RequestScope; children: ReactNode; locale: "ja" | "en" }) {
  const scopeKey = referenceScopeKey(scope)
  const accessSignal = useAccessSignal(scope.workspaceId)
  const access = useAccess<string, string, ReferenceGrants>({ scopeKey, revision: accessSignal, fetcher: ({ signal }) => backend.api.access.get(scope, { signal }) })
  const grants = access.grants ?? null
  const verified = access.status === "ready" && access.verified
  // ホームは、権限の取得が終わるまで決まらない（null）。権限のない利用者のホーム（プロフィール）として扱わない。
  // 最初の取得に失敗した場合は、どの利用者も開けるプロフィールにする
  const home = grants === null && access.status !== "error" ? null : homeDestination(grants)
  const onHome = shown.route === home?.route
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [centerOpen, setCenterOpen] = useState(false)
  const { dismiss, toasts } = useToast()

  // 利用者か組織が変わったら、前のスコープの通知（Toast）と、開いている通知センターを閉じる
  const toastsRef = useRef(toasts)
  toastsRef.current = toasts
  const firstScope = useRef(true)
  useEffect(() => {
    setCenterOpen(false)
    if (firstScope.current) {
      firstScope.current = false
      return
    }
    for (const t of toastsRef.current) dismiss(t.id)
  }, [scopeKey, dismiss])

  const { feed, targetSignal } = useAppNotificationFeed({ backend, scope, revision: grants?.revision ?? null, verified: grants !== null, holdIncoming: centerOpen, locale })
  const gettingStarted = useGettingStarted(backend, scope, access)
  // ホームのページの上の Checklist は、置くかが取得の後に決まる（完了して閉じた場合と、作業がない場合は置かない）。
  // 決まるまでは、ページを描画したまま（ページの取得は並行して進める）、押せる要素のない読み込み中の状態にする
  // （Checklist が入ったときに、押せる要素を下へ動かさない）。権限の取得中はホームが決まらないため、ホームになりうる画面を同じように扱う
  const layoutPending = home === null ? homeRoutes.has(shown.route) : onHome && gettingStarted.pending
  // 接続は、枠で 1 つだけ確かめ、ヘッダーとページで同じ状態を使う（reference-connectivity.tsx）
  const connectivity = useReferenceConnectivity(backend)
  const status = useSystemIssues(backend, connectivity, scopeKey, locale)
  const workspaceName = session?.memberships.find((m) => m.workspaceId === scope.workspaceId)?.workspaceName ?? ""

  // Checklist の非表示と再表示で、押したボタンが消えた場合に、フォーカスを再表示の入口と Checklist へ移す
  const reopenRef = useRef<HTMLButtonElement>(null)
  const checklistRef = useRef<HTMLElement>(null)
  const presentation = gettingStarted.checklist?.presentation ?? null
  const previous = useRef(presentation)
  useEffect(() => {
    const before = previous.current
    previous.current = presentation
    if (before === presentation || before === null) return
    const lost = !document.activeElement || document.activeElement === document.body
    if (!lost) return
    if (presentation === "hidden") reopenRef.current?.focus()
    else if (before === "hidden") checklistRef.current?.focus()
  }, [presentation])

  // ガラスの面で表示する場合だけ、浮かぶ Sidebar と、パネルの下まで広げる構成にする（docs/web/glass.md）
  const glass = useSurface("sidebar") === "glass"
  // 背景を置く場合は、枠の面を透明にし、ページを角丸の不透明の面に置く
  const background = glass && previewBackground()

  return (
    <AppShell overlay={glass} className={cn(glass && "isolate", background && "[&_[data-slot=page-layout]]:rounded-3xl [&_[data-slot=page-layout]]:bg-background") || undefined} sidebarOpen={sidebarOpen} onSidebarOpenChange={setSidebarOpen} keyboardShortcut={false} skipLinkLabel={locale === "en" ? "Skip to main content" : undefined} data-testid="app-shell" data-user={scope.userId} data-workspace={scope.workspaceId} data-access={verified ? "verified" : grants ? "checking" : "pending"}>
      {background && <GlassBackground side="start" />}
      <AppSidebar floating={glass} router={router} session={session} scope={scope} setWorkspace={setWorkspace} backend={backend} shown={shown} grants={grants} home={home} workspaceName={workspaceName} locale={locale} />
      <AppShellBody className={background ? "bg-transparent" : undefined}>
        <AppShellHeader className="@container/app-header">
          {/* メニューとお知らせのボタンは、最初の描画から、組織の名前、Banner、未読の件数、準備の再表示の入口が変わっても動かさない。
              文字を拡大して 1 行に収まらない場合は、組織の名前と再表示の入口を、常に次の行に置く */}
          <div className="flex min-w-0 flex-1 items-center gap-2 @max-[17rem]/app-header:flex-wrap @max-[17rem]/app-header:py-2">
            <SidebarTrigger className="-ml-2" aria-label={locale === "en" ? "Menu" : undefined} data-testid="app-sidebar-trigger" />
            <span data-testid="app-header-workspace" className="min-w-0 truncate text-ui text-muted-foreground @max-[17rem]/app-header:order-last @max-[17rem]/app-header:grow @max-[17rem]/app-header:basis-[calc(100%-3.5rem)] md:hidden">{workspaceName}</span>
            <SystemBanner placement="header" issues={status.issues} settlingIds={status.settlingIds} locale={locale} data-testid="app-banner" />
            {/* 再表示の入口は取得の後に現れるため、狭い画面では、ホームになりうる画面で場所を先に確保する（組織の名前と Banner を動かさない） */}
            {homeRoutes.has(shown.route) && (
              <span className="flex shrink-0 justify-end max-md:min-h-10 max-md:w-12 @max-[17rem]/app-header:order-last @max-[17rem]/app-header:min-h-10 @max-[17rem]/app-header:w-12 empty:md:@min-[17rem]/app-header:hidden">
                {onHome && <GettingStartedReopen compact gettingStarted={gettingStarted} buttonRef={reopenRef} locale={locale} />}
              </span>
            )}
            <AppNotifications feed={feed} open={centerOpen} onOpenChange={setCenterOpen} router={router} scope={scope} workspaceName={workspaceName} locale={locale} canViewContent={(item) => appNotificationContent(item, { verified, grants, targetSignal })} />
          </div>
        </AppShellHeader>
        <AppShellMain pageKey={pageKey} scrollOnNavigate={router.entry.arrival === "pop" ? false : "top"} focusOnNavigate={router.entry.arrival === "pop" ? false : "heading"} aria-busy={layoutPending || undefined} data-testid="app-main">
          {onHome && (
            <GettingStartedPanel
              gettingStarted={gettingStarted}
              locale={locale}
              router={router}
              checklistRef={checklistRef}
              className="flex w-full max-w-[calc(40rem+3rem)] flex-col gap-3 px-4 pt-4 md:px-6 md:pt-6"
            />
          )}
          <LayoutPending pending={layoutPending}>
            <ReferenceConnectivityProvider value={connectivity}>{children}</ReferenceConnectivityProvider>
          </LayoutPending>
        </AppShellMain>
      </AppShellBody>
    </AppShell>
  )
}

function AppSidebar({
  floating,
  locale,
  router,
  session,
  scope,
  setWorkspace,
  backend,
  shown,
  grants,
  home,
  workspaceName,
}: Pick<ReferenceLayoutContext, "router" | "session" | "setWorkspace" | "backend"> & {
  floating: boolean
  scope: RequestScope
  shown: ReferenceDestination
  grants: ReferenceGrants | null
  home: ReferenceDestination | null
  workspaceName: string
  locale: "ja" | "en"
}) {
  const { isMobile, setOpenMobile } = useSidebar()
  const [menuWorkspace, setMenuWorkspace] = useState(scope.workspaceId)
  useEffect(() => setMenuWorkspace(scope.workspaceId), [scope.workspaceId])
  const currentId = shown.route === home?.route ? "home" : (currentOf[shown.route] ?? "")
  const entries = useMemo(() => {
    // ホームが決まるまで、入口を示さない（ほかの入口と同じ。別の画面へ移動する入口を、ホームとして示さない）
    if (home === null) return []
    const homeEntry: NavEntry = { id: "home", label: locale === "en" ? "Home" : "ホーム", icon: House, route: home.route, needs: [] }
    const labels: Record<string, string> = { operations: "Operations", customers: "Customers", analytics: "Analytics", import: "Import", members: "Members", roles: "Roles" }
    return [homeEntry, ...workItems, ...adminItems].filter((e) => has(grants, e.needs) || e.needs.length === 0).map((e) => locale === "en" ? { ...e, label: labels[e.id] ?? e.label } : e)
  }, [grants, home?.route, locale])
  if (!session) return null
  const go = (target: ReferenceDestination, options?: Parameters<typeof router.navigate>[1]) => {
    if (isMobile) setOpenMobile(false)
    router.navigate(target, options)
  }
  const toItem = (e: NavEntry): NavLinkItem => ({ id: e.id, label: e.label, icon: e.icon, href: router.href(destination(e.route as "data.list")) })
  const work = entries.filter((e) => e.id === "home" || workItems.some((w) => w.id === e.id))
  const admin = entries.filter((e) => adminItems.some((a) => a.id === e.id))
  const groups: NavGroup[] = [{ items: work.map(toItem) }, ...(admin.length > 0 ? [{ label: locale === "en" ? "Administration" : "管理", items: admin.map(toItem) }] : [])]
  const memberships = session.memberships.filter((m) => m.status === "active")
  return (
    <Sidebar
      collapsible="icon" variant={floating ? "floating" : undefined} data-testid="app-sidebar"
      mobileTitle={locale === "en" ? "Menu" : undefined}
      mobileDescription={locale === "en" ? "Navigate to key features" : undefined}
      mobileCloseLabel={locale === "en" ? "Close menu" : undefined}
    >
      <SidebarHeader>
        <span className="flex min-h-11 items-center px-2 group-data-[collapsible=icon]/sidebar:hidden">
          <ProductLogo />
        </span>
      </SidebarHeader>
      <SidebarContent>
        <SidebarNav
          groups={groups}
          aria-label={locale === "en" ? "Main menu" : undefined}
          currentId={currentId}
          onNavigate={(id, event) => {
            event.preventDefault()
            const entry = entries.find((e) => e.id === id)
            if (entry) go(destination(entry.route as "data.list"))
          }}
        />
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarNavItem
            item={{ id: "settings", label: locale === "en" ? "Settings" : "設定", icon: Settings, href: router.href(destination("settings.profile")) }}
            currentId={currentId}
            onNavigate={(_id, event) => {
              event.preventDefault()
              go(destination("settings.profile"))
            }}
          />
          <SidebarMenuItem>
            <DropdownMenu>
              <SidebarMenuButton size="lg" render={<DropdownMenuTrigger />} data-testid="app-account-menu">
                <div className="flex shrink-0">
                  <Avatar size="sm">
                    <AvatarFallback className="bg-sidebar-accent text-sidebar-accent-foreground">{getInitials(session.name)}</AvatarFallback>
                  </Avatar>
                </div>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium text-sidebar-foreground">{session.name}</span>
                  <span className="truncate text-caption" data-testid="app-workspace-name">
                    {workspaceName}
                  </span>
                </span>
                <ChevronsUpDown aria-hidden="true" className="ml-auto size-4!" />
              </SidebarMenuButton>
              <DropdownMenuContent side={isMobile ? "top" : "right"} align="end" sideOffset={12} className="min-w-[min(15rem,var(--available-width))]">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{session.email}</DropdownMenuLabel>
                </DropdownMenuGroup>
                {memberships.length > 1 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>{locale === "en" ? "Workspaces" : "組織"}</DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={menuWorkspace}
                        onValueChange={(v) => {
                          const next = String(v)
                          if (next === scope.workspaceId) return
                          setMenuWorkspace(next)
                          if (isMobile) setOpenMobile(false)
                          // 未保存の変更がある場合は、確認を通してから切り替える。やめた場合は、選択の表示を戻す
                          setWorkspace(next, { onCancel: () => setMenuWorkspace(scope.workspaceId) })
                        }}
                      >
                        {memberships.map((m) => (
                          <DropdownMenuRadioItem key={m.workspaceId} value={m.workspaceId} closeOnClick data-testid={`app-workspace-${m.workspaceId}`}>
                            {m.workspaceName}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuGroup>
                  </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => go(destination("settings.profile"))} data-testid="app-menu-profile">
                  <UserRound />
                  {locale === "en" ? "Profile" : "プロフィール"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => go(destination("settings.notifications"))} data-testid="app-menu-notifications">
                  <Bell />
                  {locale === "en" ? "Notification settings" : "通知の設定"}
                </DropdownMenuItem>
                {/* 利用者の操作によるログアウト：未保存の変更を確かめてから、ログインの画面へ移り、ログアウトする */}
                <DropdownMenuItem
                  onClick={() => go(signInDestination(null, "signed-out"), { onNavigated: () => void backend.api.auth.signOut() })}
                  data-testid="app-menu-sign-out"
                >
                  <LogOut />
                  {locale === "en" ? "Sign out" : "ログアウト"}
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

// ---------------------------------------------------------------- 接続とサービスの状態（System Banner）

const serviceImpact: Partial<Record<ServiceComponent, string>> = {
  customers: "顧客の一覧、詳細、登録、編集",
  analytics: "ダッシュボードと分析",
  imports: "取り込みと、処理の状況",
  applications: "申込の一覧と処理",
  members: "メンバーとロールの管理",
  settings: "設定の表示と変更",
  notifications: "お知らせ",
  auth: "ログインと再認証",
}
const englishServiceImpact: Partial<Record<ServiceComponent, string>> = {
  customers: "customer lists, details, creation, and editing", analytics: "dashboards and analytics",
  imports: "imports and job status", applications: "application lists and processing",
  members: "member and role management", settings: "settings display and changes",
  notifications: "notifications", auth: "sign in and reauthentication",
}
const englishServiceLabels: Record<ServiceComponent, string> = {
  customers: "Customers", analytics: "Analytics", imports: "Imports", applications: "Applications",
  members: "Members", settings: "Settings", notifications: "Notifications", auth: "Authentication",
}

/**
 * 製品の全体に関わる問題（オフライン、機能の障害、メンテナンス）を、System Banner の問題にする。
 * 領域ごとの影響は、各画面が、その領域に示す（Banner は、全体の状況を 1 か所に示す）
 */
function useSystemIssues(backend: ReferenceLayoutContext["backend"], connectivity: ReturnType<typeof useReferenceConnectivity>, scopeKey: string, locale: "ja" | "en" = "ja") {
  const en = locale === "en"
  const [revision, setRevision] = useState(0)
  useReferenceEvents((event) => {
    if (event.type === "system" || event.type === "reset") setRevision((n) => n + 1)
  })
  const services = useBrowseData({ query: revision, scopeKey, enabled: connectivity.status !== "offline", fetcher: (_q, { signal }) => backend.api.system.status({ signal }) })
  const issues: SystemBannerIssue[] = []
  // 接続の問題は、同じ id で続けて示す（切断から確認へ替わるときに、表示を途切れさせず、並べもしない）。
  // 最初の確認（まだ切断していない）は別の id にし、1 秒を超えて続いた場合だけ示す（useStableIssues の showDelay）
  if (connectivity.status === "offline")
    issues.push({
      id: "connectivity",
      condition: "offline",
      scope: "product",
      title: en ? "Offline" : "オフラインです",
      impact: en ? "Changes such as saving and importing are unavailable. The displayed content was loaded before the connection was lost." : "保存や取り込みなどの変更はできません。表示中の内容は、接続が切れる前に取得したものです。",
      ...(connectivity.reason === "unreachable"
        ? {
            title: en ? "Cannot connect to the service" : "サービスに接続できません",
            action: en ? "Check your network connection, then try reconnecting." : "ネットワークの接続を確かめてから、再接続を試してください。",
            actions: (
              <Button variant="outline" size="sm" loading={connectivity.checking} focusableWhenDisabled onClick={() => void connectivity.check()} data-testid="app-reconnect">
                {en ? "Try reconnecting" : "再接続を試す"}
              </Button>
            ),
          }
        : { action: en ? "It reconnects automatically when the network returns." : "ネットワークに接続すると、自動で再接続します。" }),
      immediate: true,
    })
  else if (connectivity.status !== "online")
    issues.push({
      id: connectivity.status === "connecting" ? "connectivity" : "connectivity:unconfirmed",
      condition: "connecting",
      scope: "product",
      title: en ? "Checking the connection" : "接続を確認しています",
      // 最初の確認の間は、止める操作がページによって違う（顧客の操作は止めず、サーバーが要求ごとに確かめる）
      impact:
        connectivity.status === "connecting"
          ? en ? "Changes such as saving and importing are unavailable until the connection is confirmed." : "確認できるまで、保存や取り込みなどの変更はできません。"
          : en ? "Some changes are unavailable until the connection is confirmed." : "確認できるまで、一部の変更はできません。",
    })
  const components = services.data?.components
  if (components && connectivity.status !== "offline") {
    for (const [component, health] of Object.entries(components) as [ServiceComponent, string][]) {
      const label = en ? englishServiceLabels[component] : serviceComponentLabels[component]
      const impact = en ? englishServiceImpact[component] : serviceImpact[component]
      if (health === "outage")
        issues.push({ id: `service:${component}`, condition: "partial-outage", scope: "pages", title: en ? `${label} is unavailable` : `${label}を利用できません`, impact: impact ? (en ? `${impact} are unavailable. Other features remain available.` : `${impact}を利用できません。ほかの機能は利用できます。`) : undefined })
      else if (health === "degraded")
        issues.push({ id: `service:${component}`, condition: "degraded", scope: "pages", title: en ? `${label} is responding slowly` : `${label}の応答が遅くなっています` })
      else if (health === "maintenance")
        issues.push({ id: `service:${component}`, condition: "maintenance", scope: "pages", title: en ? `${label} is under maintenance` : `${label}はメンテナンス中です`, impact: impact ? (en ? `${impact} are unavailable until maintenance ends.` : `${impact}は、メンテナンスが終わるまで利用できません。`) : undefined })
      else if (health === "partial-outage")
        issues.push({ id: `service:${component}`, condition: "partial-outage", scope: "pages", title: en ? `Part of ${label} is unavailable` : `${label}の一部を利用できません` })
      else if (health === "recovering")
        issues.push({ id: `service:${component}`, condition: "recovering", scope: "pages", title: en ? `Confirming the recovery of ${label}` : `${label}の復旧を確認しています` })
    }
  }
  const { banner } = summarizeIssues(issues)
  return useStableIssues(banner, { scopeKey, immediate: (i) => i.condition === "offline" })
}
