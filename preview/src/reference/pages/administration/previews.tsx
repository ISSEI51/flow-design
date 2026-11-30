import { destination } from "../.."
import { ReferencePreview } from "../../adapter"
import { administrationRoutes } from "./admin-screens"

// Administration の個別のプレビュー（#/pages-member-management、#/pages-role-management）。
// 同じグループの 2 つの route を接続する（メンバーの「できる操作を見る」と、ロールの「メンバーを見る」の移動を確かめるため）。
// ほかのグループの移動先は、枠の検証用の表示になる。

export function MemberManagementPreview() {
  return <ReferencePreview base="pages-member-management" initial={destination("admin.members")} routes={administrationRoutes} />
}

export function RoleManagementPreview() {
  return <ReferencePreview base="pages-role-management" initial={destination("admin.roles")} routes={administrationRoutes} />
}
