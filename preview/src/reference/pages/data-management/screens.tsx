import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react"

import { DataList, type DataListQuery } from "@/pages/data-management/data-list"
import { FormSaveError } from "@/patterns/form-state"
import { RecordCreate, RecordCreateSheet } from "@/pages/data-management/record-create"
import { RecordDetail } from "@/pages/data-management/record-detail"
import { RecordEdit } from "@/pages/data-management/record-edit"
import { pageText } from "@/pages/data-management/locale"

import { destination, type ReferenceDestination } from "../.."
import { contentScrollElement, ReferencePreview, type ReferenceRouteRenderers } from "../../adapter"
import {
  archiveCustomer,
  describeError,
  discardOnDefiniteFailure,
  listLink,
  LIST_RECORD,
  markOpenedFromList,
  paramsFromQuery,
  planOptions,
  queryFromParams,
  regionOptions,
  restoreCustomer,
  runBulk,
  suggestRegionFromPhone,
  timeZone,
  toActivity,
  toDetail,
  toExportTarget,
  toListQuery,
  toOutcome,
  useCameFromList,
  useConnected,
  useOperation,
  useOwnerOptions,
  type ListRecord,
  type Screen,
} from "./connect"

// Data Management の個別のプレビューの画面（製品側のコードの例）。4 つの route（data.list、data.detail、data.create、data.edit）を接続する。
// ほかの担当の route（契約の登録、取り込み）は接続しない（枠が、検証用の表示にする）。Reference Application（08）は、
// dataManagementRoutes を自分の ReferencePreview の routes に加えて使える。

// ---------------------------------------------------------------- 一覧
function DataListScreen({ params, backend, router, scope, locale = "ja", createInSheet = false }: Screen<"data.list"> & { createInSheet?: boolean }) {
  const c = useConnected(backend, scope, locale)
  const owners = useOwnerOptions(backend, c)
  const localizedRegionOptions = useMemo(() => regionOptions.map((o) => ({ ...o, label: pageText(locale, o.label) })), [locale])
  // 戻る・進むで来た場合だけ、記録（検索語、位置、選択、表示の設定、取得したデータ）を使う。新しく開いた一覧は、新しい状態から始める
  const [record] = useState(() => (router.entry.arrival === "pop" ? router.records.read<ListRecord>(LIST_RECORD, c.scopeKey) : null))
  const [query, setQuery] = useState<DataListQuery>(() => queryFromParams(params, record?.search ?? ""))
  const [sheetOpen, setSheetOpen] = useState(false)
  const open = params.open ?? null
  // 最新の条件と開いている顧客（子の effect から呼ばれても、古い値を書かない。commit の時点で更新する）
  const openRef = useRef(open)
  const queryRef = useRef(query)
  useLayoutEffect(() => {
    openRef.current = open
    queryRef.current = query
  })
  const onQueryChange = useCallback(
    (q: DataListQuery) => {
      setQuery(q)
      queryRef.current = q
      // 条件の変更は、同じ履歴の項目を置き換える（検索語は URL に入れない）。開いている簡易の詳細は保つ
      // （新しい結果にない場合は、Page が閉じる）
      router.replaceParams(destination("data.list", paramsFromQuery(q, openRef.current)))
    },
    [router]
  )
  const onOpenChange = useCallback(
    (id: string | null) => {
      openRef.current = id
      router.replaceParams(destination("data.list", paramsFromQuery(queryRef.current, id)))
    },
    [router]
  )
  const navigate = (d: ReferenceDestination) => {
    // 簡易の詳細を閉じた状態で履歴に残す（戻ったときに Sheet を開き直さず、開いた行へフォーカスを戻す）
    if (open) router.replaceParams(destination("data.list", paramsFromQuery(query, null)))
    markOpenedFromList(router)
    router.navigate(d)
  }
  const canImport = c.grants?.permissions.includes("imports.run") ?? false
  const api = backend.api.customers
  return (
    <>
      <DataList
        {...c.input}
        locale={locale}
        // App Shell の中では AppShellMain がスクロールする（位置の記録と復元に、実際にスクロールする要素を渡す）
        scrollElement={contentScrollElement}
        scopeKey={c.scopeKey}
        dataScopeKey={c.dataScopeKey}
        query={query}
        onQueryChange={onQueryChange}
        fetchPage={(q, { signal }) => api.list(scope, toListQuery(q), { signal })}
        fetchMatchingIds={async (q, { signal }) => {
          const lq = toListQuery({ ...q, sorting: [], pagination: { pageIndex: 0, pageSize: 25 } })
          return (await api.matchingIds(scope, { search: lq.search, filters: lq.filters }, { signal })).ids
        }}
        runBulk={(ids, action, { signal }) => runBulk(backend, scope, ids, action, signal, locale)}
        fetchStates={(ids) => api.states(scope, ids)}
        archive={(r) => archiveCustomer(backend, scope, r, locale)}
        restoreArchived={(r) => restoreCustomer(backend, scope, r, locale)}
        fetchExportRows={async (t) => (await api.export(scope, toExportTarget(t))).rows}
        regionOptions={localizedRegionOptions}
        planOptions={planOptions.map((o) => ({ ...o, label: pageText(locale, o.label) }))}
        ownerOptions={owners.options}
        ownerOptionsFailed={owners.failed}
        openId={open}
        onOpenChange={onOpenChange}
        onOpenRecord={(id) => navigate(destination("data.detail", { customerId: id }))}
        onEditRecord={(id) => navigate(destination("data.edit", { customerId: id }))}
        onCreate={() => (createInSheet ? setSheetOpen(true) : navigate(destination("data.create")))}
        onImport={canImport ? () => navigate(destination("workflow.import")) : undefined}
        onRemember={(snapshot) => router.records.write<ListRecord>(LIST_RECORD, c.scopeKey, { search: query.search, snapshot })}
        restore={record?.snapshot ?? null}
        refreshKey={c.refreshKey}
        errorMessage={(error) => describeError(error, locale)}
        discardOnError={discardOnDefiniteFailure}
        now={backend.clock.now}
        timeZone={timeZone}
      />
      {createInSheet && <CreateSheet backend={backend} router={router} scope={scope} locale={locale} open={sheetOpen} onOpenChange={setSheetOpen} />}
    </>
  )
}

// 構成例：一覧から短く登録する（Sheet）。登録に成功したら、作成した顧客の詳細へ移る
function CreateSheet({ backend, router, scope, locale = "ja", open, onOpenChange }: Pick<Screen<"data.list">, "backend" | "router" | "scope" | "locale"> & { open: boolean; onOpenChange: (o: boolean) => void }) {
  const c = useConnected(backend, scope, locale)
  const owners = useOwnerOptions(backend, c)
  const operation = useOperation<{ id: string; name: string }>(backend, scope, locale)
  return (
    <RecordCreateSheet
      {...c.input}
      locale={locale}
      open={open}
      onOpenChange={onOpenChange}
      scopeKey={c.scopeKey}
      regionOptions={regionOptions.map((o) => ({ ...o, label: pageText(locale, o.label) }))}
      ownerOptions={owners.options}
      ownerOptionsFailed={owners.failed}
      initialValues={{ ownerId: scope.userId }}
      checkName={async (name, { signal }) => (await backend.api.customers.checkName(scope, { name }, { signal })).available}
      suggestRegion={suggestRegionFromPhone}
      create={async (values) => toOutcome(await operation.send(JSON.stringify(values), (operationId) => backend.api.customers.create(scope, values as never, { operationId })), (r) => ({ id: r.id, name: r.name }), locale)}
      confirmUnknown={() => operation.confirm((r: { id: string; name: string }) => ({ id: r.id, name: r.name }))}
      onCreated={(created) => {
        onOpenChange(false)
        markOpenedFromList(router)
        router.navigate(destination("data.detail", { customerId: created.id }))
      }}
    />
  )
}

// ---------------------------------------------------------------- 詳細
function RecordDetailScreen({ params, backend, router, scope, locale = "ja" }: Screen<"data.detail">) {
  const c = useConnected(backend, scope, locale)
  const fromList = useCameFromList(router, c.scopeKey)
  const id = params.customerId
  const api = backend.api.customers
  const list = destination("data.list")
  const removal = useOperation<{ id: string }>(backend, scope, locale)
  return (
    <RecordDetail
      {...c.input}
      locale={locale}
      scopeKey={c.scopeKey}
      dataScopeKey={c.dataScopeKey}
      customerId={id}
      section={params.tab ?? null}
      fetchDetail={async (customerId, { signal }) => {
        const d = await api.get(scope, customerId, { signal })
        return d ? toDetail(d, locale) : null
      }}
      fetchActivity={async (customerId, page, { signal }) => {
        const r = await api.activity(scope, customerId, { limit: page.limit }, { signal })
        return { items: r.items.map((item) => toActivity(item, locale)), hasMore: r.hasMore }
      }}
      fetchDeletionImpact={(customerId, { signal }) => api.deletionImpact(scope, customerId, { signal })}
      archive={(r) => archiveCustomer(backend, scope, r, locale)}
      restoreArchived={(r) => restoreCustomer(backend, scope, r, locale)}
      remove={async (r) => {
        // 同じ顧客と版の削除の再送信は、結果が確定するまで同じ operationId を使う
        const result = await removal.send(JSON.stringify([r.id, r.version]), (operationId) => api.delete(scope, { id: r.id, expectedVersion: r.version }, { operationId }))
        if (result.outcome === "rejected") throw new FormSaveError(pageText(locale, result.message), "failed")
      }}
      confirmRemoveUnknown={() => removal.confirm(() => undefined)}
      regionOptions={regionOptions.map((o) => ({ ...o, label: pageText(locale, o.label) }))}
      listLink={listLink(router, fromList, locale)}
      onEdit={() => router.navigate(destination("data.edit", { customerId: id }))}
      onRegisterContract={() => router.navigate(destination("workflow.contract-registration", { customerId: id }))}
      onDeleted={() => (fromList ? router.back(list) : router.navigate(list, { replace: true }))}
      refreshKey={c.refreshKey}
      timeZone={timeZone}
      discardOnError={discardOnDefiniteFailure}
    />
  )
}

// ---------------------------------------------------------------- 登録
function RecordCreateScreen({ backend, router, scope, locale = "ja" }: Screen<"data.create">) {
  const c = useConnected(backend, scope, locale)
  const owners = useOwnerOptions(backend, c)
  const fromList = useCameFromList(router, c.scopeKey)
  const operation = useOperation<{ id: string; name: string }>(backend, scope, locale)
  return (
    <RecordCreate
      {...c.input}
      locale={locale}
      scopeKey={c.scopeKey}
      regionOptions={regionOptions.map((o) => ({ ...o, label: pageText(locale, o.label) }))}
      ownerOptions={owners.options}
      ownerOptionsFailed={owners.failed}
      // 合理的な初期値：担当者は、登録する本人（選び直せる。サーバーが、担当者にできるかを確かめる）
      initialValues={{ ownerId: scope.userId }}
      checkName={async (name, { signal }) => (await backend.api.customers.checkName(scope, { name }, { signal })).available}
      suggestRegion={suggestRegionFromPhone}
      create={async (values) => toOutcome(await operation.send(JSON.stringify(values), (operationId) => backend.api.customers.create(scope, values as never, { operationId })), (r) => ({ id: r.id, name: r.name }), locale)}
      confirmUnknown={() => operation.confirm((r: { id: string; name: string }) => ({ id: r.id, name: r.name }))}
      // 登録した顧客の詳細へ移る（登録の画面を履歴に残さない）。詳細の「顧客」は、一覧から開いた場合は一覧へ戻る
      onCreated={(created) => router.navigate(destination("data.detail", { customerId: created.id }), { replace: true })}
      onCancel={() => router.back(destination("data.list"))}
      listLink={listLink(router, fromList, locale)}
    />
  )
}

// ---------------------------------------------------------------- 編集
function RecordEditScreen({ params, backend, router, scope, locale = "ja" }: Screen<"data.edit">) {
  const c = useConnected(backend, scope, locale)
  const owners = useOwnerOptions(backend, c)
  const fromList = useCameFromList(router, c.scopeKey)
  const id = params.customerId
  const api = backend.api.customers
  const operation = useOperation<import("../..").CustomerRow>(backend, scope, locale)
  const detail = destination("data.detail", { customerId: id })
  return (
    <RecordEdit
      {...c.input}
      locale={locale}
      scopeKey={c.scopeKey}
      dataScopeKey={c.dataScopeKey}
      customerId={id}
      fetchDetail={async (customerId, { signal }) => {
        const d = await api.get(scope, customerId, { signal })
        return d ? toDetail(d, locale) : null
      }}
      regionOptions={regionOptions.map((o) => ({ ...o, label: pageText(locale, o.label) }))}
      ownerOptions={owners.options}
      ownerOptionsFailed={owners.failed}
      checkName={async (name, { signal }) => (await api.checkName(scope, { name, exceptId: id }, { signal })).available}
      suggestRegion={suggestRegionFromPhone}
      save={async ({ id: customerId, expectedVersion, values }) =>
        toOutcome(await operation.send(JSON.stringify([customerId, expectedVersion, values]), (operationId) => api.update(scope, { id: customerId, expectedVersion, patch: values as never }, { operationId })), (r) => r, locale)
      }
      confirmUnknown={() => operation.confirm((r) => r)}
      // 模擬のサービスは、版を照合して保存する（新しい版で保存し直せる）
      conflictResolution="overwrite"
      listLink={listLink(router, fromList, locale)}
      detailLink={router.linkProps(detail)}
      // 保存の後は、元の画面（詳細か一覧）へ戻る。直接開いた場合は詳細へ移る
      onSaved={() => router.back(detail)}
      onCancel={() => router.back(detail)}
      refreshKey={c.refreshKey}
      discardOnError={discardOnDefiniteFailure}
    />
  )
}

/** Reference Application（08）が接続する、Data Management の 4 つの route */
export function createDataManagementRoutes(locale: "ja" | "en" = "ja"): ReferenceRouteRenderers {
  return {
    "data.list": (context) => context.scope && <DataListScreen {...context} scope={context.scope} locale={locale} />,
    "data.detail": (context) => context.scope && <RecordDetailScreen {...context} scope={context.scope} locale={locale} />,
    "data.create": (context) => context.scope && <RecordCreateScreen {...context} scope={context.scope} locale={locale} />,
    "data.edit": (context) => context.scope && <RecordEditScreen {...context} scope={context.scope} locale={locale} />,
  }
}

export const dataManagementRoutes: ReferenceRouteRenderers = createDataManagementRoutes()

const sheetRoutes = (locale: "ja" | "en"): ReferenceRouteRenderers => ({ ...createDataManagementRoutes(locale), "data.list": (context) => context.scope && <DataListScreen {...context} scope={context.scope} locale={locale} createInSheet /> })

// ---------------------------------------------------------------- 個別のプレビュー
// 4 つの個別のプレビューは、同じ 4 つの route を接続し、最初に開く移動先だけが異なる（一覧 → 簡易の詳細 → 詳細 → 編集 → 保存 → 一覧の流れを、
// どのプレビューからでも確かめられる）。それぞれ独立した模擬のバックエンドのインスタンスを持つ
export const DataListPreview = ({ locale = "ja" }: { locale?: "ja" | "en" }) => <ReferencePreview base="pages-data-list" initial={destination("data.list")} routes={createDataManagementRoutes(locale)} locale={locale} />
export const RecordDetailPreview = ({ locale = "ja" }: { locale?: "ja" | "en" }) => <ReferencePreview base="pages-record-detail" initial={destination("data.detail", { customerId: "cus_0002" })} routes={createDataManagementRoutes(locale)} locale={locale} />
export const RecordCreatePreview = ({ locale = "ja" }: { locale?: "ja" | "en" }) => <ReferencePreview base="pages-record-create" initial={destination("data.create")} routes={createDataManagementRoutes(locale)} locale={locale} />
export const RecordEditPreview = ({ locale = "ja" }: { locale?: "ja" | "en" }) => <ReferencePreview base="pages-record-edit" initial={destination("data.edit", { customerId: "cus_0002" })} routes={createDataManagementRoutes(locale)} locale={locale} />
export const RecordCreateSheetPreview = ({ locale = "ja" }: { locale?: "ja" | "en" }) => <ReferencePreview base="pages-record-create-sheet" initial={destination("data.list")} routes={sheetRoutes(locale)} locale={locale} />
