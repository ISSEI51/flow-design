import type { PagesCatalogEntry } from "../catalog-types"
import { NotificationSettingsPreview, OrganizationSettingsPreview, ProfileSettingsPreview } from "./settings-preview"

// Settings の Reference Pages の個別のプレビューの一覧（担当：05-settings）。
// このグループの担当だけが、このファイルと、このディレクトリのファイルを編集する（preview/src/catalog.ts は編集しない）。
// 個別のプレビューは、../../adapter の ReferencePreview に、Registry の Page（registry/pages/settings/）を接続して作る。
// 3 つの Page は、同じ枠に 3 つの設定の route を接続する（カテゴリの間を移動できる）。最初に開く route だけが異なる。
export const settingsPages: PagesCatalogEntry[] = [
  { id: "pages-profile-settings", name: "Profile Settings", page: ProfileSettingsPreview, fullscreen: true },
  { id: "pages-organization-settings", name: "Organization Settings", page: OrganizationSettingsPreview, fullscreen: true },
  { id: "pages-notification-settings", name: "Notification Settings", page: NotificationSettingsPreview, fullscreen: true },
]
