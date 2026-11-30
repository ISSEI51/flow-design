import type { PagesCatalogEntry } from "../catalog-types"

import { OperationalDashboardPreview } from "./operational-preview"
import { StrategicDashboardPreview } from "./strategic-preview"

// Dashboard の Reference Pages の個別のプレビューの一覧（担当：01-dashboard）。
// このグループの担当だけが、このファイルと、このディレクトリのファイルを編集する（preview/src/catalog.ts は編集しない）。
// 個別のプレビューは、../../adapter の ReferencePreview に、Registry の Page（registry/pages/dashboard/）を接続して作る。
export const dashboardPages: PagesCatalogEntry[] = [
  { id: "pages-strategic-dashboard", name: "Strategic Dashboard", page: StrategicDashboardPreview, fullscreen: true },
  { id: "pages-operational-dashboard", name: "Operational Dashboard", page: OperationalDashboardPreview, fullscreen: true },
]
