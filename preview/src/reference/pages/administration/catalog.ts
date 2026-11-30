import type { PagesCatalogEntry } from "../catalog-types"
import { AdministrationChecksPage } from "./checks-page"
import { MemberManagementPreview, RoleManagementPreview } from "./previews"

// Administration の Reference Pages の個別のプレビューの一覧（担当：07-administration）。
// このグループの担当だけが、このファイルと、このディレクトリのファイルを編集する（preview/src/catalog.ts は編集しない）。
// 個別のプレビューは、../../adapter の ReferencePreview に、Registry の Page（registry/pages/administration/）を接続して作る。
// 対象：member-management、role-management。pages-administration-checks は、固定のデータで状態を確かめる検品用の画面
export const administrationPages: PagesCatalogEntry[] = [
  { id: "pages-member-management", name: "Member Management", page: MemberManagementPreview, fullscreen: true },
  { id: "pages-role-management", name: "Role Management", page: RoleManagementPreview, fullscreen: true },
  { id: "pages-administration-checks", name: "Administration（検品）", page: AdministrationChecksPage, fullscreen: true, hidden: true },
]
