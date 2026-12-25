import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { createColumnHelper, useTable } from "@tanstack/react-table"
import { Bell, CalendarDays, House, Search, UserRound } from "lucide-react"

import { Button } from "@/components/ui/button"
import { DataTable, dataTableDefaults, dataTableFeatures, type DataTableFeatures } from "@/components/ui/data-table"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToastProvider } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { GlassProvider } from "@/glass/glass"
import { AppShell, AppShellBody, AppShellHeader, AppShellMain } from "@/patterns/app-shell"
import { BottomNav, BottomNavItem } from "@/patterns/bottom-nav"
import { FormActions } from "@/patterns/form-layout"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { TableScrollArea } from "@/patterns/table-scroll-area"

import { structureNav, structureSettingsItem, structureUser } from "../data/app-structure"
import { surfaceParts } from "../preview-surface"
import { StructureSidebar } from "../pages/app-structure/structure-sidebar"

// 浮かぶ Sidebar（variant="floating"）と、App Shell の overlay（main をパネルの下まで広げる）の検品用の画面
// （preview/tests/floating-sidebar.spec.ts、app-shell-overlay.spec.ts）。preview/ssr.html の client のスクリプトを、このファイルに置き換えて開く。
// ?variant=sidebar|floating、?overlay=1、?header=auto|bar|buttons|none、?bottom=1（Bottom Navigation）、?sticky=1（固定する Page Header）、
// ?table=wide|pinned、?form=1（固定する操作ボタン）、?open=0（折りたたみ）、?dir=rtl、?theme=dark（製品が暗い色を設定した場合）、
// ?surface=glass（GlassProvider。preview-surface.ts）

const q = new URLSearchParams(window.location.search)
const overlay = q.has("overlay")
const header = (q.get("header") ?? "auto") as "auto" | "bar" | "buttons" | "none"
// 暗い色のテーマは Registry の配布物に含まれない。サイトの Gallery が使う値（site/src/preview-theme.css）で確かめる
if (q.get("theme") === "dark") {
  const dark = { background: "#151515", foreground: "#f5f5f5", card: "#202020", "card-foreground": "#f5f5f5", popover: "#242424", "popover-foreground": "#f5f5f5", primary: "#ededed", "primary-foreground": "#202020", secondary: "#2b2b2b", "secondary-foreground": "#f5f5f5", muted: "#272727", "muted-foreground": "#b4b4b4", accent: "#303030", "accent-foreground": "#f5f5f5", border: "#3a3a3a", "border-strong": "#888888", ring: "#f5f5f5", destructive: "#ff8585", "destructive-foreground": "#151515", sidebar: "#272727", "sidebar-accent": "#303030", "sidebar-border": "#888888" }
  for (const [name, value] of Object.entries(dark)) document.documentElement.style.setProperty(`--${name}`, value)
  document.documentElement.classList.add("dark")
  document.documentElement.style.colorScheme = "dark"
}
document.documentElement.dir = q.get("dir") ?? "ltr"

const columns = ["会社名", "担当者", "状態", "契約の更新", "月額", "プラン", "地域", "業種", "最終連絡", "登録日"]
const companies = ["北海物産株式会社", "みなと印刷", "青葉システム", "東都フーズ", "山田商事", "西川建設"]
type Row = { id: string } & Record<string, string>
const rows: Row[] = Array.from({ length: 30 }, (_, i) => {
  const row: Row = { id: `row-${i + 1}` }
  columns.forEach((c, j) => (row[`c${j}`] = j === 0 ? `${companies[i % companies.length]} ${i + 1}` : j === 4 ? `¥${(i + 3) * 12},000` : `${c} ${i + 1}`))
  return row
})
const helper = createColumnHelper<DataTableFeatures, Row>()
const columnDefs = helper.columns(columns.map((c, j) => helper.accessor((r) => r[`c${j}`], { id: `c${j}`, header: c, size: 170, cell: (info) => <a href="#cell" className="rounded-xs outline-none focus-visible:focus-ring">{info.getValue()}</a> })))

function WideTable() {
  return (
    <TableScrollArea underPanel data-testid="fl-table">
      <Table className="min-w-[1700px]">
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead key={c}>{c}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              {columns.map((c, j) => (
                <TableCell key={c}>
                  <a href={`#${r.id}-${j}`} className="rounded-xs outline-none focus-visible:focus-ring">
                    {r[`c${j}`]}
                  </a>
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableScrollArea>
  )
}

function PinnedTable() {
  const table = useTable({ ...dataTableDefaults, features: dataTableFeatures, data: rows, columns: columnDefs, getRowId: (r) => r.id, state: { columnPinning: { start: ["c0"], end: [] } } })
  return (
    <TableScrollArea underPanel data-testid="fl-table">
      <DataTable table={table} className="min-w-[1700px]" />
    </TableScrollArea>
  )
}

function Harness() {
  const [page, setPage] = useState("customers")
  useEffect(() => {
    document.documentElement.dataset.ready = "true"
  }, [])
  return (
    <AppShell overlay={overlay} defaultSidebarOpen={q.get("open") !== "0"} mainId="fl-main">
      {q.get("variant") !== "none" && (
        <StructureSidebar
          variant={(q.get("variant") ?? "floating") as "sidebar" | "floating"}
          showTrigger={header === "none"}
          groups={structureNav(q.has("long"))}
          settingsItem={structureSettingsItem(false)}
          currentId={page}
          homeHref="#home"
          onNavigate={(id, e) => {
            e.preventDefault()
            setPage(id)
          }}
          user={structureUser}
          onSignOut={() => {}}
        />
      )}
      <AppShellBody>
        {header !== "none" && (
          <AppShellHeader variant={header} data-testid="fl-header">
            <SidebarTrigger data-testid="fl-trigger" className="-ml-2 rtl:-mr-2 rtl:ml-0" />
            <span className={header === "auto" && overlay ? "text-ui font-semibold md:sr-only" : header === "buttons" ? "sr-only" : "text-ui font-semibold"}>Flow 営業管理</span>
            <div className="ms-auto flex gap-2">
              <Button variant="ghost" size="icon-sm" aria-label="検索" data-testid="fl-search">
                <Search />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="お知らせ">
                <Bell />
              </Button>
            </div>
          </AppShellHeader>
        )}
        <AppShellMain pageKey={page} data-testid="fl-main">
          <PageLayout width="full" data-testid="fl-page">
            <PageHeader sticky={q.has("sticky")} data-testid="fl-page-header">
              <PageHeaderContent>
                <PageHeaderTitle>{page === "customers" ? "顧客" : `ページ ${page}`}</PageHeaderTitle>
              </PageHeaderContent>
              <PageHeaderActions>
                <Button>顧客を登録</Button>
              </PageHeaderActions>
            </PageHeader>
            {q.get("table") === "pinned" ? <PinnedTable /> : q.get("table") === "wide" ? <WideTable /> : null}
            <ul>
              {Array.from({ length: 40 }, (_, i) => (
                <li key={i} id={`item-${i + 1}`} className="border-b py-3">
                  <a href={`#item-${i + 1}`} className="inline-flex min-h-6 rounded-xs outline-none focus-visible:focus-ring">
                    {`契約 ${i + 1}（スタンダードプラン、2026/12/15 に更新）`}
                  </a>
                </li>
              ))}
            </ul>
            {q.has("form") && (
              <form className="flex flex-col gap-6">
                {Array.from({ length: 12 }, (_, i) => (
                  <Field key={i}>
                    <FieldLabel>{`項目 ${i + 1}`}</FieldLabel>
                    <Input />
                  </Field>
                ))}
                <FormActions sticky data-testid="fl-actions">
                  <Button type="button">保存する</Button>
                </FormActions>
              </form>
            )}
          </PageLayout>
        </AppShellMain>
        {q.has("bottom") && (
          <BottomNav aria-label="主要な機能">
            <BottomNavItem icon={House} label="ホーム" href="#home" isActive />
            <BottomNavItem icon={CalendarDays} label="予約" href="#bookings" />
            <BottomNavItem icon={UserRound} label="マイページ" href="#account" />
          </BottomNav>
        )}
      </AppShellBody>
    </AppShell>
  )
}

const parts = surfaceParts(window.location.search)
const app = (
  <ToastProvider>
    <TooltipProvider>
      <Harness />
    </TooltipProvider>
  </ToastProvider>
)
createRoot(document.getElementById("root")!).render(parts ? <GlassProvider parts={parts}>{app}</GlassProvider> : app)
