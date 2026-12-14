import { destination } from "../.."
import { ReferencePreview } from "../../adapter"
import { createAdministrationRoutes } from "./admin-screens"
import { previewLocale } from "../authentication/preview-locale"

// Administration の個別のプレビュー（#/pages-member-management、#/pages-role-management）。
// 同じグループの 2 つの route を接続する（メンバーの「できる操作を見る」と、ロールの「メンバーを見る」の移動を確かめるため）。
// ほかのグループの移動先は、枠の検証用の表示になる。

export function MemberManagementPreview({ locale }: { locale?: "ja" | "en" }) {
  return <ReferencePreview base="pages-member-management" initial={destination("admin.members")} routes={createAdministrationRoutes(previewLocale(locale))} locale={previewLocale(locale)} />
}

export function RoleManagementPreview({ locale }: { locale?: "ja" | "en" }) {
  return <ReferencePreview base="pages-role-management" initial={destination("admin.roles")} routes={createAdministrationRoutes(previewLocale(locale))} locale={previewLocale(locale)} />
}
