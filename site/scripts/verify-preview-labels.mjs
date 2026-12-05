import { createServer } from "vite"
import react from "@vitejs/plugin-react"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { useTable } from "@tanstack/react-table"
import { resolve } from "node:path"

const vite = await createServer({
  configFile: false,
  root: process.cwd(),
  plugins: [react()],
  resolve: { alias: { "@": resolve("registry") } },
  server: { middlewareMode: true, hmr: false, ws: false },
})
try {
  const pagination = await vite.ssrLoadModule("/registry/components/ui/pagination.tsx")
  const dataTable = await vite.ssrLoadModule("/registry/components/ui/data-table.tsx")
  const fileUpload = await vite.ssrLoadModule("/registry/components/ui/file-upload.tsx")
  const datePicker = await vite.ssrLoadModule("/registry/components/ui/date-picker.tsx")
  const section = await vite.ssrLoadModule("/preview/src/layout/section.tsx")
  const previewLocale = await vite.ssrLoadModule("/preview/src/preview-locale.tsx")
  const stepper = await vite.ssrLoadModule("/registry/patterns/stepper.tsx")
  const dataStates = await vite.ssrLoadModule("/registry/patterns/data-states.tsx")
  const jobStatus = await vite.ssrLoadModule("/registry/patterns/job-status.tsx")
  const systemBanner = await vite.ssrLoadModule("/registry/patterns/system-banner.tsx")
  const sidebar = await vite.ssrLoadModule("/registry/components/ui/sidebar.tsx")
  const sidebarNav = await vite.ssrLoadModule("/registry/patterns/sidebar-nav.tsx")
  const render = (component, props) => renderToStaticMarkup(React.createElement(component, props))
  const defaultPage = render(pagination.PaginationControls, { page: 2, pageSize: 25, totalCount: 61, onPageChange() {}, onPageSizeChange() {} })
  const englishPage = render(pagination.PaginationControls, { page: 2, pageSize: 25, totalCount: 61, onPageChange() {}, onPageSizeChange() {}, unit: " items", "aria-label": "Pagination", labels: { pageSize: "Items per page", previous: "Previous", next: "Next", first: "First page", last: "Last page", page: (n) => `Page ${n}`, compactPage: (n, total) => `Page ${n} of ${total}`, range: (from, to, total) => ({ text: `${from}–${to} of ${total}`, label: `Items ${from} to ${to} of ${total}` }) } })
  const defaultSelection = render(dataTable.DataTableSelectionBar, { selectedCount: 12, hiddenCount: 3, onClearSelection() {} })
  const englishSelection = render(dataTable.DataTableSelectionBar, { selectedCount: 12, hiddenCount: 3, onClearSelection() {}, labels: { region: "Selected row actions", selectedCount: (n) => `${n} selected`, hiddenCount: (n) => `(${n} hidden)`, clearSelection: "Clear selection" } })
  const defaultFilters = render(dataTable.DataTableAppliedFilters, { filters: [{ id: "region", label: "地域", value: "東日本", onRemove() {} }], onClearAll() {} })
  const englishFilters = render(dataTable.DataTableAppliedFilters, { filters: [{ id: "region", label: "Region", value: "East", onRemove() {} }], onClearAll() {}, labels: { group: "Active filters", remove: (label, value) => `Remove ${label}: ${value}`, clearAll: "Clear all" } })
  const defaultCursor = render(pagination.CursorPagination, { hasPrevious: true, hasNext: true, onPrevious() {}, onNext() {}, shownCount: 37 })
  const englishCursor = render(pagination.CursorPagination, { hasPrevious: true, hasNext: true, onPrevious() {}, onNext() {}, shownCount: 37, labels: { shownCount: (n) => `Showing ${n} items`, previous: "Previous", next: "Next" } })
  const compare = (locale) => render(previewLocale.PreviewLocaleProvider, { locale, children: React.createElement(section.Compare, { bad: "Old", good: "New", badNote: "Old example", goodNote: "New example" }) })
  const defaultCompare = render(section.Compare, { bad: "Old", good: "New", badNote: "Old example", goodNote: "New example" })
  function TableExample({ status, announcementLabels }) {
    const table = useTable({ ...dataTable.dataTableDefaults, features: dataTable.dataTableFeatures, data: [], columns: [] })
    return React.createElement(dataTable.DataTable, { table, status, announcementLabels })
  }
  const defaultAnnouncement = render(TableExample, { status: "loading" })
  const englishAnnouncement = render(TableExample, { status: "refreshing", announcementLabels: { loading: "Loading", refreshing: "Refreshing" } })
  function TablePaginationExample({ unit, labels, ariaLabel }) {
    const table = useTable({ ...dataTable.dataTableDefaults, features: dataTable.dataTableFeatures, data: [{ id: "one" }], columns: [] })
    return React.createElement(dataTable.DataTablePagination, { table, pageSizeOptions: [10, 25], unit, labels, "aria-label": ariaLabel })
  }
  const defaultTablePagination = render(TablePaginationExample, {})
  const englishTablePagination = render(TablePaginationExample, { unit: " items", ariaLabel: "Table pagination", labels: { pageSize: "Items per page", previous: "Previous", next: "Next", range: (from, to, total) => ({ text: `${from}–${to} of ${total}`, label: `Items ${from} to ${to} of ${total}` }) } })
  const steps = [{ id: "profile", index: 0, label: "Profile", status: "current", reachable: true }, { id: "review", index: 1, label: "Review", status: "needs-review", reachable: false }]
  const defaultStepper = render(stepper.Stepper, { items: steps, total: null, layout: "compact" })
  const englishStepper = render(stepper.Stepper, { items: steps, total: null, layout: "compact", "aria-label": "Steps", labels: { status: { current: "(Current step)", "needs-review": "Needs review" }, future: "Later steps depend on your choices", position: (n, total) => total === null ? `Step ${n}` : `Step ${n} of ${total}`, current: "(Current step)", currentNamed: (label) => `(Current step: ${label})`, allSteps: "All steps" } })
  const nav = (childItemsLabel) => render(sidebar.SidebarProvider, { children: React.createElement(sidebar.Sidebar, { children: React.createElement(sidebar.SidebarContent, { children: React.createElement(sidebarNav.SidebarNav, { groups: [{ items: [{ id: "customers", label: "Customers", icon: () => null, href: "#customers", children: [{ id: "all", label: "All", href: "#all" }], ...(childItemsLabel ? { childItemsLabel } : {}) }] }] }) }) }) })
  const defaultNav = nav()
  const englishNav = nav("Items under Customers")
  const defaultValue = render(dataStates.DataValue, { value: { status: "loading" } })
  const englishValue = render(dataStates.DataValue, { value: { status: "loading" }, loadingLabel: "Loading" })
  const defaultJob = render(jobStatus.JobStatusItem, { name: "Export", state: "running", progress: { done: 2, total: 10 } })
  const englishJob = render(jobStatus.JobStatusItem, { name: "Export", state: "running", stateLabel: "Running", progress: { done: 2, total: 10 }, progressLabel: "Export progress", unit: " items" })
  const issues = [{ id: "offline", condition: "offline", scope: "product", title: "Offline", impact: "Changes cannot be saved" }, { id: "analytics", condition: "degraded", scope: "page", title: "Analytics unavailable" }]
  const defaultBanner = render(systemBanner.SystemBanner, { issues })
  const englishBanner = render(systemBanner.SystemBanner, { issues, locale: "en", label: "System status" })
  const defaultFile = render(fileUpload.FileUploadItem, { name: "report.csv", status: "processing", progress: 37 })
  const englishFile = render(fileUpload.FileUploadItem, { name: "report.csv", status: "processing", progress: 37, statusLabel: "Processing", labels: { progress: (name, status) => `${name} ${status} progress` } })
  const file = new File(["abc"], "report.csv", { type: "text/csv" })
  const messages = {
    duplicate: fileUpload.validateFiles([file], { existingFiles: [file] }).rejected[0]?.errors[0],
    type: fileUpload.validateFiles([file], { accept: ".txt" }).rejected[0]?.errors[0],
    size: fileUpload.validateFiles([file], { maxSize: 1 }).rejected[0]?.errors[0],
    count: fileUpload.validateFiles([file], { maxFiles: 1, currentCount: 1 }).rejected[0]?.errors[0],
  }
  const validationLabels = {
    duplicate: () => "Already selected",
    type: (_file, extensions) => `Choose ${extensions.join(", ")}`,
    size: (file, maxSize) => `${file.size} exceeds ${maxSize}`,
    count: (maxFiles) => `Limit ${maxFiles}`,
  }
  const englishMessages = {
    duplicate: fileUpload.validateFiles([file], { existingFiles: [file], validationLabels }).rejected[0]?.errors[0],
    type: fileUpload.validateFiles([file], { accept: ".txt", validationLabels }).rejected[0]?.errors[0],
    size: fileUpload.validateFiles([file], { maxSize: 1, validationLabels }).rejected[0]?.errors[0],
    count: fileUpload.validateFiles([file], { maxFiles: 1, currentCount: 1, validationLabels }).rejected[0]?.errors[0],
  }
  const min = new Date(2026, 3, 1)
  const max = new Date(2026, 3, 30)
  const dateErrors = ["format", "nonexistent", "out-of-range", "unavailable", "end-before-start"]
  const japaneseDateErrors = dateErrors.map((error) => datePicker.dateErrorMessage(error, { min, max }))
  const englishDateErrors = dateErrors.map((error) => datePicker.dateErrorMessage(error, { min, max, locale: "en-US" }))
  const checks = {
    defaultPage: defaultPage.includes("表示件数") && defaultPage.includes("61件中 26〜50件目"),
    englishPage: englishPage.includes("Items per page") && englishPage.includes("Items 26 to 50 of 61") && englishPage.includes("Page 2") && englishPage.includes("25 items") && !englishPage.includes("件") && !englishPage.includes("ページ"),
    defaultSelection: defaultSelection.includes("12件を選択中") && defaultSelection.includes("表示していない 3件を含む"),
    englishSelection: englishSelection.includes("12 selected") && englishSelection.includes("(3 hidden)"),
    defaultFilters: defaultFilters.includes("適用中の条件") && defaultFilters.includes("すべて解除"),
    englishFilters: englishFilters.includes("Active filters") && englishFilters.includes("Remove Region: East") && englishFilters.includes("Clear all"),
    defaultCursor: defaultCursor.includes("37件を表示中") && defaultCursor.includes("前へ"),
    englishCursor: englishCursor.includes("Showing 37 items") && englishCursor.includes("Previous") && englishCursor.includes("Next"),
    defaultCompare: defaultCompare.includes("避ける") && defaultCompare.includes("使う"),
    englishCompare: compare("en").includes("Avoid") && compare("en").includes("Use") && compare("ja").includes("避ける"),
    defaultAnnouncement: defaultAnnouncement.includes("読み込み中"),
    englishAnnouncement: englishAnnouncement.includes("Refreshing") && !englishAnnouncement.includes("更新中"),
    defaultTablePagination: defaultTablePagination.includes("10件") && defaultTablePagination.includes("表示件数"),
    englishTablePagination: englishTablePagination.includes("10 items") && englishTablePagination.includes("Items per page") && englishTablePagination.includes("Table pagination") && !englishTablePagination.includes("件"),
    defaultStepper: defaultStepper.includes("ステップ 1") && defaultStepper.includes("すべての手順") && defaultStepper.includes("要確認"),
    englishStepper: englishStepper.includes("Step 1") && englishStepper.includes("All steps") && englishStepper.includes("Needs review") && englishStepper.includes("Later steps depend on your choices") && !/[ぁ-んァ-ン一-龯]/.test(englishStepper),
    defaultNav: defaultNav.includes('aria-label="Customersの下の項目"') && defaultNav.includes('href="#customers"') && defaultNav.includes('aria-expanded="false"'),
    englishNav: englishNav.includes('aria-label="Items under Customers"') && !englishNav.includes("の下の項目") && englishNav.includes('href="#customers"') && englishNav.includes('aria-expanded="false"'),
    defaultValue: defaultValue.includes('class="sr-only">読み込み中</span>'),
    englishValue: englishValue.includes('class="sr-only">Loading</span>') && !englishValue.includes("読み込み中"),
    defaultJob: defaultJob.includes("処理中") && defaultJob.includes("Exportの進捗") && defaultJob.includes("2 / 10件"),
    englishJob: englishJob.includes("Running") && englishJob.includes("Export progress") && englishJob.includes("2 / 10 items") && !englishJob.includes("処理中"),
    defaultBanner: defaultBanner.includes("ほか 1 件の問題") && defaultBanner.includes('aria-label="システムの状態"'),
    englishBanner: englishBanner.includes("1 other issue") && englishBanner.includes('aria-label="System status"') && !englishBanner.includes("ほか"),
    defaultFile: defaultFile.includes("report.csvの処理の進捗") && defaultFile.includes("37"),
    englishFile: englishFile.includes("report.csv processing progress") && englishFile.includes("37"),
    validationDefault: Object.values(messages).every((entry) => entry?.message.match(/[ぁ-んァ-ン一-龯]/)) && Object.entries(messages).every(([code, entry]) => entry?.code === code),
    validationEnglish: JSON.stringify(Object.values(englishMessages).map((entry) => entry?.message)) === JSON.stringify(["Already selected", "Choose .txt", "3 exceeds 1", "Limit 1"]) && Object.entries(englishMessages).every(([code, entry]) => entry?.code === code),
    dateDefault: japaneseDateErrors.every((message) => /[ぁ-んァ-ン一-龯]/.test(message)) && japaneseDateErrors[0].includes("2026/04/01"),
    dateEnglish: englishDateErrors.every((message) => !/[ぁ-んァ-ン一-龯]/.test(message)) && englishDateErrors[0].includes("04/01/2026") && englishDateErrors[2].includes("04/30/2026"),
  }
  console.log(checks)
  if (Object.values(checks).some((value) => !value)) process.exitCode = 1
} finally {
  await vite.close()
}
