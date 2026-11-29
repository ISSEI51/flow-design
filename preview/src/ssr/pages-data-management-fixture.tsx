import { useState } from "react"

import { ToastProvider } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import type { AccessInput, CustomerDetail, CustomerRecord } from "@/pages/data-management/customer-data"
import { defaultCustomerFilters } from "@/pages/data-management/customer-data"
import { DataList, type DataListQuery } from "@/pages/data-management/data-list"
import { RecordCreate } from "@/pages/data-management/record-create"
import { RecordDetail } from "@/pages/data-management/record-detail"
import { RecordEdit } from "@/pages/data-management/record-edit"
import { UnsavedChangesProvider } from "@/patterns/unsaved-changes"

// Data Management の Registry の Page（registry/pages/data-management/）を、固定の props で描画する SSR と Hydration の検品用の画面。
// サーバーでは取得しない（取得は効果の中で行う）。最初の描画は読み込み中で、顧客の情報を含まない。
// 模擬のバックエンドとルーターは使わない（Page が、型付きのデータとコールバックだけで描画できることを確かめる）。

const scope = "usr_demo@ws_demo"
const permissions = ["customers.view", "customers.create", "customers.edit", "customers.delete", "customers.export", "contracts.view"]
const snapshot = { status: "ready" as const, grants: { scope, permissions, features: [] }, error: null, verified: true }
const input: AccessInput = {
  access: { ...snapshot, latest: () => snapshot },
  permissions: { view: "customers.view", create: "customers.create", edit: "customers.edit", archive: "customers.delete", export: "customers.export", viewContracts: "contracts.view" },
  permissionLabel: (p) => p,
  connectivity: "online",
}
const regions = [
  { value: "east", label: "東地区" },
  { value: "west", label: "西地区" },
]
// 固定の時刻（サーバーとブラウザで同じ表示にする）
const at = Date.UTC(2026, 10, 25, 1, 0)
const record: CustomerRecord = {
  id: "c1",
  name: "検品用の顧客",
  region: "east",
  ownerId: null,
  ownerName: null,
  status: "active",
  restricted: false,
  standing: "none",
  mrr: 0,
  activeContracts: 0,
  planIds: [],
  contactName: "",
  email: "",
  phone: "",
  note: "",
  createdAt: at,
  updatedAt: at,
  version: 1,
}
const detail: CustomerDetail = { record, contracts: [], fetchedAt: at }
const noop = () => undefined
const link = { label: "顧客", href: "#" }

export function PagesDataManagementSsrFixture() {
  const [query, setQuery] = useState<DataListQuery>({ search: "", filters: defaultCustomerFilters, sorting: [], pagination: { pageIndex: 0, pageSize: 25 } })
  return (
    <ToastProvider>
      <TooltipProvider>
        <UnsavedChangesProvider>
          <div data-testid="ssr-data-list">
            <DataList
              {...input}
              scopeKey={scope}
              dataScopeKey={`${scope}#1`}
              query={query}
              onQueryChange={setQuery}
              fetchPage={async () => ({ rows: [record], total: 1, pageIndex: 0, fetchedAt: at })}
              fetchMatchingIds={async () => [record.id]}
              runBulk={async (ids) => ids.map((id) => ({ id, outcome: "succeeded" as const }))}
              fetchStates={async () => ({})}
              archive={async (r) => r}
              restoreArchived={async (r) => r}
              fetchExportRows={async () => [record]}
              regionOptions={regions}
              planOptions={[]}
              ownerOptions={[]}
              openId={null}
              onOpenChange={noop}
              onOpenRecord={noop}
              onEditRecord={noop}
              onCreate={noop}
              now={() => at}
              timeZone="Asia/Tokyo"
            />
          </div>
          {/* 空の組織（登録が 0 件）。検索結果 0 件とは別の表示（登録を促す） */}
          <div data-testid="ssr-data-list-empty">
            <DataList
              {...input}
              scopeKey={`${scope}:empty`}
              dataScopeKey={`${scope}:empty#1`}
              query={query}
              onQueryChange={setQuery}
              fetchPage={async () => ({ rows: [], total: 0, pageIndex: 0, fetchedAt: at })}
              fetchMatchingIds={async () => []}
              runBulk={async () => []}
              fetchStates={async () => ({})}
              archive={async (r) => r}
              restoreArchived={async (r) => r}
              fetchExportRows={async () => []}
              regionOptions={regions}
              planOptions={[]}
              ownerOptions={[]}
              openId={null}
              onOpenChange={noop}
              onOpenRecord={noop}
              onEditRecord={noop}
              onCreate={noop}
              now={() => at}
              timeZone="Asia/Tokyo"
            />
          </div>
          <div data-testid="ssr-record-detail">
            <RecordDetail
              {...input}
              scopeKey={scope}
              dataScopeKey={`${scope}#1`}
              customerId="c1"
              fetchDetail={async () => detail}
              fetchActivity={async () => ({ items: [], hasMore: false })}
              fetchDeletionImpact={async () => ({ contracts: 0, activeContracts: 0, applications: 0, canDelete: true, canArchive: true })}
              archive={async (r) => r}
              restoreArchived={async (r) => r}
              remove={async () => undefined}
              confirmRemoveUnknown={async () => ({ state: "not-received" })}
              regionOptions={regions}
              listLink={link}
              onEdit={noop}
              onDeleted={noop}
              timeZone="Asia/Tokyo"
            />
          </div>
          <div data-testid="ssr-record-create">
            <RecordCreate
              {...input}
              scopeKey={scope}
              regionOptions={regions}
              ownerOptions={[]}
              checkName={async () => true}
              create={async (v) => ({ status: "success", value: { id: "c2", name: v.name } })}
              confirmUnknown={async () => ({ state: "not-received" })}
              onCreated={noop}
              onCancel={noop}
              listLink={link}
            />
          </div>
          <div data-testid="ssr-record-edit">
            <RecordEdit
              {...input}
              scopeKey={scope}
              dataScopeKey={`${scope}#1`}
              customerId="c1"
              fetchDetail={async () => detail}
              regionOptions={regions}
              ownerOptions={[]}
              checkName={async () => true}
              save={async ({ values }) => ({ status: "success", value: { ...record, ...values, version: 2 } })}
              confirmUnknown={async () => ({ state: "not-received" })}
              listLink={link}
              detailLink={{ href: "#" }}
              onSaved={noop}
              onCancel={noop}
            />
          </div>
        </UnsavedChangesProvider>
      </TooltipProvider>
    </ToastProvider>
  )
}
