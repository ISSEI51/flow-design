import type { PagesCatalogEntry } from "../catalog-types"
import { ContractRegistrationPreview } from "./contract-registration-preview"
import { ImportPreview } from "./import-preview"

// Workflows の Reference Pages の個別のプレビューの一覧（担当：04-workflows）。
// このグループの担当だけが、このファイルと、このディレクトリのファイルを編集する（preview/src/catalog.ts は編集しない）。
// 個別のプレビューは、../../adapter の ReferencePreview に、Registry の Page（registry/pages/workflows/）を接続して作る。
// 対象：multi-step-registration、import
export const workflowPages: PagesCatalogEntry[] = [
  { id: "pages-contract-registration", name: "Multi-step Registration", page: ContractRegistrationPreview, fullscreen: true },
  { id: "pages-import", name: "Import", page: ImportPreview, fullscreen: true },
]
