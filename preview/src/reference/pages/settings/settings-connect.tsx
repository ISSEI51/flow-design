import { useEffect, useMemo, useRef, useState } from "react"
import { Bell, ChevronsUpDown, House, LogOut, Settings, UserRound, Users } from "lucide-react"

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
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail, SidebarTrigger, useSidebar } from "@/components/ui/sidebar"
import { GlassBackground } from "@/glass/glass-background"
import { useAccess } from "@/patterns/access"
import { AppShell, AppShellBody, AppShellHeader, AppShellMain } from "@/patterns/app-shell"
import { useBrowseData } from "@/patterns/browse-data"
import { SidebarNav, SidebarNavItem, type NavGroup } from "@/patterns/sidebar-nav"
import type { SettingsAccess, SettingsLoad, SettingsNavigation, SettingsSearchEntry } from "@/pages/settings/settings-frame"

import {
  classifyReferenceError,
  destination,
  ReferenceRequestError,
  referenceDataScopeKey,
  referenceRoutes,
  referenceScopeKey,
  signInDestination,
  type PermissionId,
  type ReferenceDestination,
  type ReferenceGrants,
  type ReferenceRouteId,
  type RequestScope,
} from "../.."
import { useAccessSignal, useDataSignal, type ReferenceLayoutContext, type ReferencePageContext } from "../../adapter"
import { useGlassShell } from "../app/glass-shell"
import { ProductLogo } from "../authentication/auth-shared"

// Settings の個別のプレビューの接続（プレビュー専用。Registry には含めない）。
// Registry の Page（registry/pages/settings/）に、模擬のバックエンド、ルーター、権限、カテゴリの一覧を渡す。
// - カテゴリの一覧（3 つの設定の Page と、Administration の画面）は、どの Page でも同じ（同じ入口が異なる設定に移動しない）。
// - App Shell（Sidebar の「設定」、アカウントメニュー）を layout に接続する。共有の App Shell の正式な接続は 08 が行う。

export type SettingsCategory = "profile" | "notifications" | "organization" | "members" | "roles"

const categoryRoutes: Record<SettingsCategory, ReferenceRouteId> = {
  profile: "settings.profile",
  notifications: "settings.notifications",
  organization: "settings.organization",
  members: "admin.members",
  roles: "admin.roles",
}
const settingsRoutes = new Set<ReferenceRouteId>(["settings.profile", "settings.notifications", "settings.organization"])

/** 画面の権限。認可の変更の知らせで取得し直す */
export function useScreenAccess(context: ReferencePageContext, scope: RequestScope) {
  const revision = useAccessSignal(scope.workspaceId)
  return useAccess<PermissionId, string, ReferenceGrants>({
    scopeKey: referenceScopeKey(scope),
    revision,
    fetcher: ({ signal }) => context.backend.api.access.get(scope, { signal }),
  })
}

export type ScreenAccess = ReturnType<typeof useScreenAccess>

/**
 * 設定の取得。scopeKey（取得したデータのスコープ）が変わったら、前のスコープのデータを表示しない。
 * 業務データの変更の知らせ（自分やほかの人の保存）では、同じスコープのまま取得し直す（表示中の入力を消さない）。
 * keep：同じ画面のスコープ（利用者と組織）の中で、取得したデータのスコープだけが変わった場合（認可の版）に、
 * 新しい取得が終わるまで、前の値で入力中のフォームを保つ。その間、Page には fresh が false と伝え、保護された値を表示させない。
 */
export function useSettingsData<T>({
  scope,
  dataScope,
  fetcher,
  enabled = true,
  keep = false,
}: {
  scope: RequestScope
  dataScope: string
  fetcher: (signal: AbortSignal) => Promise<T>
  enabled?: boolean
  keep?: boolean
}): { load: SettingsLoad<T>; fresh: boolean } {
  const dataSignal = useDataSignal(scope.workspaceId)
  const latest = useRef(fetcher)
  useEffect(() => {
    latest.current = fetcher
  })
  const data = useBrowseData<string, T>({
    query: dataScope,
    queryKey: dataScope,
    scopeKey: dataScope,
    enabled,
    keepPreviousData: false,
    // 権限の喪失とセッションの失効では、前のデータを表示し続けない（通信の失敗では、前のデータを残す）
    discardOnError: (error) => {
      const kind = classifyReferenceError(error)
      return kind === "forbidden" || kind === "unauthenticated" || kind === "not-found"
    },
    fetcher: (_q, { signal }) => latest.current(signal),
  })
  const { reload } = data
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    reload()
  }, [dataSignal, reload])
  // 同じスコープの取得し直し（refreshing）の間も、前の値を表示し続ける（入力中のフォームを作り直さない）
  const current = data.data !== undefined && data.dataKey === dataScope && (data.status === "ready" || data.status === "refreshing") ? data.data : undefined
  // 同じ画面のスコープの、最後に取得できた値（認可の版が変わった間だけ使う）
  const screenScope = referenceScopeKey(scope)
  const [kept, setKept] = useState<{ scope: string; value: T } | null>(null)
  useEffect(() => {
    if (keep && current !== undefined) setKept({ scope: screenScope, value: current })
  }, [keep, current, screenScope])
  if (current !== undefined) return { load: { status: "ready", value: current }, fresh: true }
  if (keep && kept && kept.scope === screenScope && data.status !== "error") return { load: { status: "ready", value: kept.value }, fresh: false }
  if (data.status === "error") return { load: { status: "error", onRetry: reload }, fresh: true }
  return { load: { status: "loading" }, fresh: true }
}

/** Page に渡す権限の状態。取得したデータが最新の認可のものでない間は、確認中として扱う（保護された値を表示せず、変更を送らない） */
export function settingsAccessOf(access: ScreenAccess, fresh: boolean): SettingsAccess<PermissionId> {
  if (fresh || !access.grants) return access
  const refreshing = { status: "refreshing", grants: access.grants, error: null, verified: false } as const
  return { ...refreshing, latest: () => refreshing }
}

/** 組織のデータの取得のスコープ（認可の版を含める） */
export const orgDataScope = (scope: RequestScope, access: ScreenAccess) => referenceDataScopeKey({ ...scope, authzRevision: access.grants?.revision ?? "unverified" })

/**
 * 模擬のサーバーの拒否の文のうち、利用者に示せる具体的な理由だけを返す（バリデーションの拒否の describeError）。
 * - 項目の理由（fieldErrors）：何が使えないか。
 * - ポリシーと必須の通知による固定（precondition）：なぜ変えられないか。
 * 全体の文（「入力した内容を受け付けられませんでした。」「この値は設定できません。」）は、画面の短い文（「使えない値」）と
 * 既定の全文より多くを伝えないため返さない。返すと、同じことを言う全文の Popover が置かれる（Item 43 の独立レビュー L2）
 */
export function describeReferenceError(error: unknown): string | undefined {
  if (!(error instanceof ReferenceRequestError)) return undefined
  const reasons = Object.values(error.fieldErrors ?? {}).filter((r) => r.trim() !== "")
  if (reasons.length > 0) return reasons.map((r) => (/[。.]$/.test(r) ? r : `${r}。`)).join("")
  if (error.rule === "enforced-by-organization" || error.rule === "mandatory-notification") return error.message
  return undefined
}

const can = (access: ScreenAccess, permission: PermissionId) => (access.grants?.permissions as readonly string[] | undefined)?.includes(permission) ?? false

/** カテゴリの一覧と、設定の検索の候補（閲覧の権限で絞る） */
export function useSettingsNavigation(context: ReferencePageContext, scope: RequestScope, access: ScreenAccess, current: SettingsCategory, workspaceName: string, item?: string, locale: "ja" | "en" = "ja"): SettingsNavigation {
  const en = locale === "en"
  const { router, session } = context
  const recordScope = referenceScopeKey(scope)
  const href = (category: SettingsCategory) => router.href(destination(categoryRoutes[category]))
  const orgView = can(access, "settings.org.view")
  // 機密の設定（セキュリティのポリシー）の検索の候補は、最新の権限を確認できている間だけ示す（権限を下げた直後の再確認中に残さない）
  const orgEdit = access.status === "ready" && access.verified && can(access, "settings.org.edit")
  const groups = [
    {
      id: "personal",
      label: en ? `Personal settings (${session?.name ?? ""})` : `個人の設定（${session?.name ?? ""}）`,
      items: [
        { id: "profile", label: en ? "Profile" : "プロフィール", href: href("profile"), description: en ? "Name, display, password" : "氏名、表示、パスワード" },
        { id: "notifications", label: en ? "Notifications" : "通知", href: href("notifications"), description: en ? "Types, channels, and quiet hours" : "通知の種類と受け取り方、控える時間" },
      ],
    },
    {
      id: "organization",
      label: en ? `Organization settings (${workspaceName})` : `組織の設定（${workspaceName}）`,
      items: [
        ...(orgView ? [{ id: "organization", label: en ? "Organization" : "組織", href: href("organization"), description: en ? "Details, defaults, and policies" : "組織の情報、組織の標準、ポリシー" }] : []),
        ...(can(access, "members.view") ? [{ id: "members", label: en ? "Members" : "メンバー", href: href("members"), description: en ? "Member list and invitations" : "メンバーの一覧と招待" }] : []),
        ...(can(access, "roles.view") ? [{ id: "roles", label: en ? "Roles" : "ロール", href: href("roles"), description: en ? "Roles and permissions" : "ロールと権限" }] : []),
      ],
    },
  ].filter((g) => g.items.length > 0)

  const translatedSearch: Record<string, string> = {
    "氏名": "Name", "プロフィール": "Profile", "メールアドレス": "Email address", "表示言語": "Display language", "一覧の表示の密度": "List density", "ログインの後に開く画面": "Start page", "パスワード": "Password", "業務の通知（メール）": "Business notifications (email)", "処理の完了の通知（アプリ内）": "Job notifications (in app)", "セキュリティの通知（メール）": "Security notifications (email)", "業務の通知（プッシュ通知）": "Business notifications (push)", "メールを 1 日 1 回にまとめて受け取る": "Daily email digest", "通知を控える時間": "Quiet hours", "通知": "Notifications", "組織の名前": "Organization name", "タイムゾーン": "Time zone", "会計年度の開始月": "Fiscal year start month", "業務時間": "Business hours", "組織の標準の表示言語": "Default display language", "通知の受け取り方の標準": "Default notification channels", "多要素認証を必須にする": "Require multifactor authentication", "セキュリティの通知をメールで必ず送る": "Always email security notifications", "組織": "Organization",
  }
  const e = (id: string, label: string, categoryId: SettingsCategory, category: string, aliases: string[] = [], visible = true): SettingsSearchEntry => ({ id, label: en ? translatedSearch[label] ?? label : label, categoryId, category: en ? translatedSearch[category] ?? category : category, aliases, visible })
  const search = [
    e("profile-name", "氏名", "profile", "プロフィール", ["名前", "表示名"]),
    e("profile-email", "メールアドレス", "profile", "プロフィール", ["メール"]),
    e("language", "表示言語", "profile", "プロフィール", ["言語", "English", "英語"]),
    e("density", "一覧の表示の密度", "profile", "プロフィール", ["行の高さ", "コンパクト"]),
    e("startPage", "ログインの後に開く画面", "profile", "プロフィール", ["最初の画面", "ホーム"]),
    e("password", "パスワード", "profile", "プロフィール", ["パスワードの変更"]),
    e("business.email", "業務の通知（メール）", "notifications", "通知", ["メール", "担当", "契約"]),
    e("job.in-app", "処理の完了の通知（アプリ内）", "notifications", "通知", ["取り込み", "ジョブ"]),
    e("security.email", "セキュリティの通知（メール）", "notifications", "通知", ["セキュリティ"]),
    e("business.push", "業務の通知（プッシュ通知）", "notifications", "通知", ["プッシュ", "Push"]),
    e("digest", "メールを 1 日 1 回にまとめて受け取る", "notifications", "通知", ["ダイジェスト", "まとめ"]),
    e("quiet-hours", "通知を控える時間", "notifications", "通知", ["おやすみ", "夜間", "ミュート"]),
    e("org-name", "組織の名前", "organization", "組織", ["会社名", "ワークスペース"], orgView),
    e("org-time-zone", "タイムゾーン", "organization", "組織", ["時差", "時刻"], orgView),
    e("org-fiscal-year", "会計年度の開始月", "organization", "組織", ["期首", "年度"], orgView),
    e("org-business-hours", "業務時間", "organization", "組織", ["営業時間"], orgView),
    e("defaultLanguage", "組織の標準の表示言語", "organization", "組織", ["言語"], orgView),
    e("notification-defaults", "通知の受け取り方の標準", "organization", "組織", ["通知"], orgView),
    // セキュリティのポリシーは、変更の権限がある利用者にだけ示す（機密の設定）
    e("requireMfa", "多要素認証を必須にする", "organization", "組織", ["MFA", "2段階認証", "二段階認証", "ポリシー"], orgEdit),
    e("enforceSecurityEmail", "セキュリティの通知をメールで必ず送る", "organization", "組織", ["ポリシー", "メール"], orgEdit),
  ]

  const viewName = "settings-view"
  const [initialView] = useState<"list" | "detail">(() => (router.entry.arrival === "pop" ? (router.records.read<"list" | "detail">(viewName, recordScope) ?? "detail") : "detail"))
  const view = useRef(initialView)
  return {
    groups,
    listHref: router.href(destination(categoryRoutes[current])),
    initialView,
    item,
    onViewChange: (next) => {
      view.current = next
      router.records.write(viewName, recordScope, next)
    },
    search,
    onNavigate: (categoryId, target) => {
      const route = categoryRoutes[categoryId as SettingsCategory]
      if (!route) return
      const next: ReferenceDestination = settingsRoutes.has(route) && target ? ({ route, params: { item: target } } as ReferenceDestination) : destination(route as "settings.profile")
      if (route === categoryRoutes[current]) {
        // 同じ Page の中の項目の移動（設定の検索）：条件だけを変える（入力中の内容を残す）
        router.replaceParams(next)
        return
      }
      // 一覧から移った場合は、戻る操作で一覧に戻れるように、この履歴の項目に記録する
      router.records.write(viewName, recordScope, view.current)
      router.navigate(next)
    },
  }
}

// ---------------------------------------------------------------- App Shell（Sidebar の「設定」と、アカウントメニュー）

const mainItems: { id: string; label: string; icon: typeof House; route: ReferenceRouteId }[] = [
  { id: "home", label: "ダッシュボード", icon: House, route: "dashboard.strategic" },
  { id: "customers", label: "顧客", icon: Users, route: "data.list" },
]

/**
 * 個別のプレビューの layout：組織への所属が必要な画面を、Registry の App Shell で囲む。
 * ガラスの面では、Reference Application の App Shell（app-shell.tsx）と同じ構成にする：浮かぶ Sidebar をアイコンだけの幅に
 * 折りたたむボタンを、すべての幅でヘッダーに置く。製品の名前は Sidebar だけに置き、狭い画面のヘッダーには組織の名前を示す
 */
export function SettingsShellLayout(context: ReferenceLayoutContext & { locale?: "ja" | "en" }) {
  const { children, destination: shown, pageKey, session, scope } = context
  const { glass, background, shellClassName, bodyClassName } = useGlassShell()
  // 折りたたみの状態は、ガラスの面だけで持つ。標準の面には、広い画面で Sidebar を開くボタンがないため、折りたたんだまま標準の面に変えても開いて示す
  const [glassSidebarOpen, setGlassSidebarOpen] = useState(true)
  if (shown && referenceRoutes[shown.route].shell === "minimal") return <>{children}</>
  return (
    <AppShell
      overlay={glass}
      className={shellClassName}
      sidebarOpen={glass ? glassSidebarOpen : undefined}
      onSidebarOpenChange={glass ? setGlassSidebarOpen : undefined}
      skipLinkLabel={context.locale === "en" ? "Skip to main content" : undefined}
    >
      {background && <GlassBackground side="start" />}
      {session && scope ? <SettingsSidebar {...context} glass={glass} locale={context.locale} /> : null}
      <AppShellBody className={bodyClassName}>
        <AppShellHeader>
          <SidebarTrigger className={glass ? "-ml-2" : "-ml-2 md:hidden"} aria-label={context.locale === "en" ? "Menu" : "メニュー"} />
          {glass ? (
            <span className="truncate text-ui text-muted-foreground md:hidden">{session?.memberships.find((m) => m.workspaceId === scope?.workspaceId)?.workspaceName}</span>
          ) : (
            <span className="truncate text-ui font-semibold">Reference Application</span>
          )}
        </AppShellHeader>
        <AppShellMain pageKey={pageKey} data-testid="settings-shell-main">
          {children}
        </AppShellMain>
      </AppShellBody>
    </AppShell>
  )
}

function SettingsSidebar({ router, session, scope, setWorkspace, backend, destination: shown, glass, locale = "ja" }: ReferenceLayoutContext & { glass: boolean; locale?: "ja" | "en" }) {
  const en = locale === "en"
  const { isMobile, setOpenMobile } = useSidebar()
  const [menuWorkspace, setMenuWorkspace] = useState(scope?.workspaceId ?? "")
  useEffect(() => setMenuWorkspace(scope?.workspaceId ?? ""), [scope?.workspaceId])
  const currentId = useMemo(() => {
    if (!shown) return ""
    if (shown.route.startsWith("settings.")) return "settings"
    return mainItems.find((i) => i.route === shown.route)?.id ?? ""
  }, [shown])
  if (!session || !scope) return null
  const go = (target: ReferenceDestination, options?: Parameters<typeof router.navigate>[1]) => {
    if (isMobile) setOpenMobile(false)
    router.navigate(target, options)
  }
  const groups: NavGroup[] = [{ items: mainItems.map((i) => ({ id: i.id, label: en ? i.id === "home" ? "Dashboard" : "Customers" : i.label, icon: i.icon, href: router.href(destination(i.route as "data.list")) })) }]
  const workspaceName = session.memberships.find((m) => m.workspaceId === scope.workspaceId)?.workspaceName ?? ""
  const memberships = session.memberships.filter((m) => m.status === "active")
  return (
    <Sidebar
      collapsible={glass ? "icon" : "offcanvas"}
      variant={glass ? "floating" : undefined}
      mobileTitle={en ? "Menu" : undefined}
      mobileDescription={en ? "Navigate to key features" : undefined}
      mobileCloseLabel={en ? "Close menu" : undefined}
    >
      <SidebarHeader>
        {glass ? (
          // 文字を拡大した狭い画面では、メニューを閉じるボタンと名前が重ならないよう、記号を示さない
          <span className="@container/logo flex min-h-11 items-center px-2 group-data-[collapsible=icon]/sidebar:hidden @max-[10rem]/logo:[&_[aria-hidden]]:hidden">
            <ProductLogo />
          </span>
        ) : (
          <span className="flex min-h-11 items-center px-2 text-ui font-semibold">Reference Application</span>
        )}
      </SidebarHeader>
      <SidebarContent>
        <SidebarNav
          aria-label={en ? "Main menu" : "メインメニュー"}
          groups={groups}
          currentId={currentId}
          onNavigate={(id, event) => {
            event.preventDefault()
            const item = mainItems.find((i) => i.id === id)
            if (item) go(destination(item.route as "data.list"))
          }}
        />
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          {/* 「設定」は、設定の最初のカテゴリ（個人の設定のプロフィール）を開く。アカウントメニューの「プロフィール」と同じ移動先 */}
          <SidebarNavItem
            item={{ id: "settings", label: en ? "Settings" : "設定", icon: Settings, href: router.href(destination("settings.profile")) }}
            currentId={currentId}
            onNavigate={(_id, event) => {
              event.preventDefault()
              go(destination("settings.profile"))
            }}
          />
          <SidebarMenuItem>
            <DropdownMenu>
              <SidebarMenuButton size="lg" render={<DropdownMenuTrigger />} data-testid="settings-account-menu">
                <div className="flex shrink-0">
                  <Avatar size="sm">
                    <AvatarFallback className="bg-sidebar-accent text-sidebar-accent-foreground">{getInitials(session.name)}</AvatarFallback>
                  </Avatar>
                </div>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium text-sidebar-foreground">{session.name}</span>
                  <span className="truncate text-caption">{workspaceName}</span>
                </span>
                {/* アイコンだけの幅（ガラスの面だけ）では、Avatar を中央に置くため、記号を示さない */}
                <ChevronsUpDown aria-hidden="true" className={glass ? "ml-auto size-4! group-data-[collapsible=icon]/sidebar:hidden" : "ml-auto size-4!"} />
              </SidebarMenuButton>
              <DropdownMenuContent side={isMobile ? "top" : "right"} align="end" sideOffset={12} className="min-w-[min(15rem,var(--available-width))]">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{session.email}</DropdownMenuLabel>
                </DropdownMenuGroup>
                {memberships.length > 1 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>{en ? "Organization" : "組織"}</DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={menuWorkspace}
                        onValueChange={(v) => {
                          const next = String(v)
                          if (next === scope.workspaceId) return
                          setMenuWorkspace(next)
                          // 未保存の変更がある場合は、確認を通してから切り替える。やめた場合は、選択の表示を戻す
                          setWorkspace(next, { onCancel: () => setMenuWorkspace(scope.workspaceId) })
                        }}
                      >
                        {memberships.map((m) => (
                          <DropdownMenuRadioItem key={m.workspaceId} value={m.workspaceId} closeOnClick>
                            {m.workspaceName}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuGroup>
                  </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => go(destination("settings.profile"))} data-testid="settings-menu-profile">
                  <UserRound />
                  {en ? "Profile" : "プロフィール"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => go(destination("settings.notifications"))} data-testid="settings-menu-notifications">
                  <Bell />
                  {en ? "Notification settings" : "通知の設定"}
                </DropdownMenuItem>
                {/* 利用者の操作によるログアウト：未保存の変更を確かめてから、ログインの画面へ移り、ログアウトする */}
                <DropdownMenuItem
                  onClick={() => go(signInDestination(null, "signed-out"), { onNavigated: () => void backend.api.auth.signOut() })}
                  data-testid="settings-menu-sign-out"
                >
                  <LogOut />
                  {en ? "Sign out" : "ログアウト"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      {glass && <SidebarRail />}
    </Sidebar>
  )
}

