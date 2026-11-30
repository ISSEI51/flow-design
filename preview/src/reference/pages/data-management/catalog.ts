import type { PagesCatalogEntry } from "../catalog-types"
import { DataListPreview, RecordCreatePreview, RecordCreateSheetPreview, RecordDetailPreview, RecordEditPreview } from "./screens"

// Data Management の Reference Pages の個別のプレビューの一覧（担当：02-data-management）。
// このグループの担当だけが、このファイルと、このディレクトリのファイルを編集する（preview/src/catalog.ts は編集しない）。
// 個別のプレビューは、../../adapter の ReferencePreview に、Registry の Page（registry/pages/data-management/）を接続して作る。
// 対象：data-list、record-detail、record-create、record-edit。Sheet で登録する構成例を 1 つ加える
export const dataManagementPages: PagesCatalogEntry[] = [
  { id: "pages-data-list", name: "Data List", page: DataListPreview, fullscreen: true },
  { id: "pages-record-detail", name: "Record Detail", page: RecordDetailPreview, fullscreen: true },
  { id: "pages-record-create", name: "Record Create", page: RecordCreatePreview, fullscreen: true },
  { id: "pages-record-edit", name: "Record Edit", page: RecordEditPreview, fullscreen: true },
  { id: "pages-record-create-sheet", name: "Record Create（Sheet の構成例）", page: RecordCreateSheetPreview, fullscreen: true },
]
