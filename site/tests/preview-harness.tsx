import { createRoot } from "react-dom/client"
import { ComponentPreview, type ComponentPreviewProps } from "../src/component-preview"
import { createRef, useState } from "react"
import { createColumnHelper, useTable, type SortingState } from "@tanstack/react-table"
import { ManagedPreview, type ManagedPreviewHandle, type ManagedPreviewProps } from "../src/managed-preview"
import { DataTable, DataTableColumnHeader, dataTableDefaults, dataTableFeatures, type DataTableFeatures } from "../../registry/components/ui/data-table"

const host = document.createElement("div")
host.id = "component-preview-test"
document.body.append(host)
const root = createRoot(host)
declare global { interface Window { __mountComponentPreview?: (props: ComponentPreviewProps) => void } }
window.__mountComponentPreview = (props) => root.render(<ComponentPreview {...props}/>)

const managedHost = document.createElement("div")
managedHost.id = "managed-preview-test"
document.body.append(managedHost)
const managedRoot = createRoot(managedHost)
const managedRef = createRef<ManagedPreviewHandle>()
declare global { interface Window { __mountManagedPreview?: (props: ManagedPreviewProps) => void; __resetManagedPreview?: () => void } }
window.__mountManagedPreview = (props) => managedRoot.render(<ManagedPreview {...props} ref={managedRef}/>)
window.__resetManagedPreview = () => managedRef.current?.reset()

type LocaleTableRow = { id: string; name: string }
const localeTableHelper = createColumnHelper<DataTableFeatures, LocaleTableRow>()
const localeTableColumns = localeTableHelper.columns([
  localeTableHelper.accessor("name", {
    header: ({ column }) => <DataTableColumnHeader column={column} />,
    cell: ({ getValue }) => getValue(),
    meta: { label: "Name" },
  }),
])
const localeTableRows: LocaleTableRow[] = [{ id: "one", name: "Example" }]
function LocaleTable({ locale }: { locale: "ja" | "en" }) {
  const [sorting, setSorting] = useState<SortingState>([])
  const table = useTable({ ...dataTableDefaults, features: dataTableFeatures, columns: localeTableColumns, data: localeTableRows, getRowId: (row) => row.id, state: { sorting }, onSortingChange: setSorting })
  return <DataTable table={table} announcementLabels={locale === "en" ? { sorted: (column, direction) => `${column} sorted ${direction === "asc" ? "ascending" : "descending"}`, sortCleared: "Sorting cleared" } : undefined} />
}
const localeTableHost = document.createElement("div")
localeTableHost.id = "data-table-locale-test"
document.body.append(localeTableHost)
const localeTableRoot = createRoot(localeTableHost)
declare global { interface Window { __mountDataTableLocale?: (locale: "ja" | "en") => void } }
window.__mountDataTableLocale = (locale) => localeTableRoot.render(<LocaleTable locale={locale} />)
