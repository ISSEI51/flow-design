import { TooltipProvider } from "@/components/ui/tooltip"
import { NotificationSettings } from "@/pages/settings/notification-settings"
import { OrganizationSettings } from "@/pages/settings/organization-settings"
import { ProfileSettings } from "@/pages/settings/profile-settings"
import type { SettingsNavigation } from "@/pages/settings/settings-frame"
import { UnsavedChangesProvider } from "@/patterns/unsaved-changes"

// Settings の Pages の、SSR と Hydration の検品用の画面。Registry の 3 つの Page を、固定の props で描画する。
// サーバーでは、取得も保存もしない（保存の関数は、呼ばれたら失敗する）。描画の結果は、サーバーとブラウザで同じでなければならない。
// 取得の状態の違い（取得済み、読み込み中、取得の失敗）と、閲覧だけの組織の設定を含める。

const never = () => Promise.reject(new Error("SSR の検品では保存しない"))

const navigation: SettingsNavigation = {
  groups: [
    { id: "personal", label: "個人の設定（検品 太郎）", items: [{ id: "profile", label: "プロフィール", href: "#profile" }, { id: "notifications", label: "通知", href: "#notifications" }] },
    { id: "organization", label: "組織の設定（検品の組織）", items: [{ id: "organization", label: "組織", href: "#organization" }] },
  ],
  onNavigate: () => undefined,
  listHref: "#settings",
  search: [{ id: "profile-name", label: "氏名", categoryId: "profile", category: "プロフィール", visible: true }],
}

const types = [
  { id: "business", label: "業務" },
  { id: "security", label: "セキュリティ" },
]
const channels = [
  { id: "in-app", label: "アプリ内" },
  { id: "email", label: "メール" },
  { id: "push", label: "プッシュ通知", requiresDevicePermission: true },
]
const cells = Object.fromEntries(
  types.flatMap((t) =>
    channels.map((c) => [
      `${t.id}.${c.id}`,
      {
        user: t.id === "business" && c.id === "push" ? true : undefined,
        standard: c.id !== "push",
        standardSource: "product" as const,
        enforced: t.id === "security" && c.id === "in-app" ? { value: true, reason: "無効にできません" } : null,
        version: 0,
      },
    ])
  )
)

export function PagesSettingsSsrFixture() {
  return (
    <TooltipProvider>
      <UnsavedChangesProvider>
        <div data-testid="ssr-settings-profile">
          <ProfileSettings
            navigation={navigation}
            userName="検品 太郎"
            scopeKey="usr_ssr"
            profile={{ status: "ready", value: { name: "検品 太郎", email: "ssr@example.com", version: 1 } }}
            saveProfile={never}
            verifyProfile={never}
            preferenceItems={[{ key: "language", label: "表示言語", options: [{ value: "ja", label: "日本語" }, { value: "en", label: "English" }] }]}
            preferences={{ status: "loading" }}
            savePreference={never}
            verifyPreference={never}
            password={{ requirements: [{ id: "length", label: "10 文字以上", test: (v) => v.length >= 10 }], change: never, verify: never }}
          />
        </div>
        <div data-testid="ssr-settings-organization">
          <OrganizationSettings
            navigation={navigation}
            workspaceName="検品の組織"
            scopeKey="usr_ssr@ws_ssr"
            access={{ status: "ready", grants: { scope: "usr_ssr@ws_ssr", permissions: ["org.view"], features: [] }, error: null, latest: () => ({ status: "ready", grants: { scope: "usr_ssr@ws_ssr", permissions: ["org.view"], features: [] }, error: null }) }}
            viewPermissions={["org.view"]}
            editPermissions={["org.edit"]}
            organization={{
              status: "ready",
              value: {
                basics: { name: "検品の組織", timeZone: "Asia/Tokyo", weekStartsOn: 1, fiscalYearStartMonth: 4, businessHours: { start: "09:00", end: "18:00" } },
                version: 1,
                standards: { values: { language: "ja" }, versions: { language: 1 } },
                policies: { values: { strict: false }, versions: { strict: 1 } },
                notificationDefaults: { values: {}, versions: {} },
                productNotificationDefaults: { "business.in-app": true, "business.email": true, "business.push": false, "security.in-app": true, "security.email": true, "security.push": false },
              },
            }}
            timeZoneOptions={[{ value: "Asia/Tokyo", label: "日本（東京）" }]}
            standardItems={[{ key: "language", label: "標準の表示言語", options: [{ value: "ja", label: "日本語" }] }]}
            policyItems={[{ key: "strict", label: "厳しいポリシー" }]}
            notificationTypes={types}
            notificationChannels={channels}
            mandatoryNotifications={{ "security.in-app": "無効にできません" }}
            policyNotificationLocks={[]}
            saveBasics={never}
            verifyBasics={never}
            saveStandard={never}
            verifyStandard={never}
            savePolicy={never}
            verifyPolicy={never}
            saveNotificationDefault={never}
            verifyNotificationDefault={never}
          />
        </div>
        <div data-testid="ssr-settings-notifications">
          <NotificationSettings
            navigation={navigation}
            userName="検品 太郎"
            workspaceName="検品の組織"
            scopeKey="usr_ssr@ws_ssr"
            types={types}
            channels={channels}
            settings={{ status: "ready", value: { cells, schedule: { digest: false, quietHours: { enabled: true, start: "22:00", end: "07:00" } }, scheduleVersion: 0, timeZone: "Asia/Tokyo", timeZoneLabel: "日本（東京）" } }}
            saveChannel={never}
            verifyChannel={never}
            saveChannels={never}
            saveSchedule={never}
            verifySchedule={never}
            devicePermission="default"
          />
        </div>
      </UnsavedChangesProvider>
    </TooltipProvider>
  )
}
