import { administrationPages } from "./administration/catalog"
import { appPages } from "./app/catalog"
import { analyticsPages } from "./analytics/catalog"
import { authenticationPages } from "./authentication/catalog"
import type { PagesCatalogEntry } from "./catalog-types"
import { dashboardPages } from "./dashboard/catalog"
import { dataManagementPages } from "./data-management/catalog"
import { foundationPages } from "./foundation/catalog"
import { settingsPages } from "./settings/catalog"
import { workflowPages } from "./workflows/catalog"

// Pages のプレビューの一覧。グループごとの catalog.ts をまとめる。preview/src/catalog.ts が、この一覧を「Pages」の分類として読み込む。
// 並行して開発する担当が同じファイルを編集しないよう、各担当は自分のグループの catalog.ts だけを編集する。
// グループの順は、docs/web/pages/overview.md の表と同じ。Reference Application（08）を先頭に置く。
export const pagesCatalog: PagesCatalogEntry[] = [
  ...appPages,
  ...foundationPages,
  ...dashboardPages,
  ...dataManagementPages,
  ...analyticsPages,
  ...workflowPages,
  ...settingsPages,
  ...authenticationPages,
  ...administrationPages,
]

export type { PagesCatalogEntry }
