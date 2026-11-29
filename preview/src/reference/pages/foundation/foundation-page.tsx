import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useAccess } from "@/patterns/access"
import { useBrowseData } from "@/patterns/browse-data"
import { DataRegionError } from "@/patterns/data-states"
import { useScopeGuard } from "@/patterns/scope-guard"
import { TableScrollArea } from "@/patterns/table-scroll-area"

import {
  classifyReferenceError,
  createOperationId,
  defaultCustomerListQuery,
  pageGroupLabels,
  planName,
  referenceDataScopeKey,
  referenceRouteIds,
  referenceRoutes,
  referenceScopeKey,
  yen,
  type ReferenceDestination,
  type ReferenceGrants,
  type ReferenceRouteId,
  type RequestScope,
} from "../.."
import { ReferencePreview, useAccessSignal, useDataSignal, type ReferencePageContext } from "../../adapter"

// Pages の共通の基盤の検証画面（#/pages-foundation）。製品の画面ではない。
// 共通の基盤の接続（移動先、スコープ、模擬のデータ、検証用の操作）が動くことを、画面で確かめるために置く。
// 各グループの個別のプレビューは、この画面と同じ方法（ReferencePreview、useAccess、useBrowseData、useScopeGuard）で接続する。

export function FoundationPage() {
  return <ReferencePreview base="pages-foundation" home={(context) => <FoundationHome {...context} />} routes={{}} />
}

// 移動先の例。条件が必要な route は、種付きのデータに存在する値を使う
const samples: { [K in ReferenceRouteId]: ReferenceDestination } = {
  "dashboard.strategic": { route: "dashboard.strategic", params: { period: "this-month", comparison: "previous-year" } },
  "dashboard.operational": { route: "dashboard.operational", params: {} },
  "data.list": { route: "data.list", params: { standing: ["active"], sort: "mrr", desc: true } },
  "data.detail": { route: "data.detail", params: { customerId: "cus_0002" } },
  "data.create": { route: "data.create", params: {} },
  "data.edit": { route: "data.edit", params: { customerId: "cus_0002" } },
  "analytics.overview": { route: "analytics.overview", params: { period: "this-quarter", regions: ["kanto"] } },
  "analytics.comparison": { route: "analytics.comparison", params: { period: "last-month", comparison: "previous-month", metric: "customer-churn-rate" } },
  "analytics.drill-down": { route: "analytics.drill-down", params: { metric: "churned-contracts", from: "2026-10-01", to: "2026-10-31", plans: ["light"], source: "analytics.overview" } },
  "workflow.contract-registration": { route: "workflow.contract-registration", params: { customerId: "cus_0002" } },
  "workflow.import": { route: "workflow.import", params: { jobId: "job_0001" } },
  "settings.profile": { route: "settings.profile", params: {} },
  "settings.organization": { route: "settings.organization", params: {} },
  "settings.notifications": { route: "settings.notifications", params: {} },
  "auth.sign-in": { route: "auth.sign-in", params: { reason: "signed-out" } },
  "auth.sign-up": { route: "auth.sign-up", params: { invitation: "invite-inv_0001" } },
  "auth.recovery": { route: "auth.recovery", params: {} },
  "auth.initial-setup": { route: "auth.initial-setup", params: {} },
  "admin.members": { route: "admin.members", params: { statuses: ["invited", "expired"] } },
  "admin.roles": { route: "admin.roles", params: { roleId: "rol_hq_lead" } },
}

const accessLabels = { public: "ログインの前", session: "ログインの後（組織への所属は不要）", workspace: "ログインと組織への所属" } as const

function FoundationHome({ backend, router, scope, session }: ReferencePageContext<never>) {
  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-12 px-4 py-8 md:px-6 md:py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-page-title">Pages の共通の基盤</h1>
        <p className="max-w-[40rem] text-body text-muted-foreground">20 種類の Reference Pages が共有する、模擬のデータと移動先を確かめる画面です。</p>
      </header>
      {scope ? (
        <SharedData key={referenceScopeKey(scope)} backend={backend} scope={scope} workspaceName={session?.memberships.find((m) => m.workspaceId === scope.workspaceId)?.workspaceName ?? ""} />
      ) : (
        <p className="text-body" data-testid="foundation-signed-out">
          {session ? "この利用者は、組織に所属していません。" : "ログインしていません。"}下の「検証用の操作」で、利用者を選んでください。
        </p>
      )}
      <section aria-labelledby="foundation-routes" className="flex flex-col gap-4">
        <h2 id="foundation-routes" className="text-section">
          移動先
        </h2>
        <TableScrollArea>
          <Table data-testid="foundation-routes">
            <TableCaption className="sr-only">20 種類の Reference Pages の移動先</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Page</TableHead>
                <TableHead>グループ</TableHead>
                <TableHead>route</TableHead>
                <TableHead>利用の条件</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {referenceRouteIds.map((id) => {
                const r = referenceRoutes[id]
                return (
                  <TableRow key={id} data-route={id}>
                    <TableCell className="min-w-44 font-medium">
                      <a {...router.linkProps(samples[id])} className="rounded-sm underline underline-offset-4 outline-none focus-visible:focus-ring">
                        {r.page}
                      </a>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{pageGroupLabels[r.group]}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <code>{id}</code>
                    </TableCell>
                    <TableCell className="min-w-56">{accessLabels[r.access]}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableScrollArea>
      </section>
    </div>
  )
}

type Summary = { today: string; customers: number; mrr: number | null; activeCustomers: number | null; activeContracts: number | null }
type Notice = { kind: "status" | "error"; text: string }

const count = (n: number | null, unit: string) => (n === null ? "—" : `${n.toLocaleString("ja-JP")}${unit}`)

function SharedData({ backend, scope, workspaceName }: { backend: ReferencePageContext["backend"]; scope: RequestScope; workspaceName: string }) {
  const scopeKey = referenceScopeKey(scope)
  const accessSignal = useAccessSignal(scope.workspaceId)
  const dataSignal = useDataSignal(scope.workspaceId)
  // 認可：スコープ（利用者と組織）ごとに取得し、認可の変更の知らせで取得し直す
  const access = useAccess<string, string, ReferenceGrants>({ scopeKey, revision: accessSignal, fetcher: ({ signal }) => backend.api.access.get(scope, { signal }) })
  // 取得：取得したデータのスコープに、認可の版を含める（認可が変わったら、前の認可で取得した値を表示しない）
  const summary = useBrowseData<number, Summary>({
    query: dataSignal,
    scopeKey: referenceDataScopeKey({ ...scope, authzRevision: access.grants?.revision ?? "unverified" }),
    enabled: access.status === "ready",
    fetcher: async (_signal, { signal }) => {
      const context = await backend.api.analytics.context(scope, { signal })
      const [list, values] = await Promise.all([
        backend.api.customers.list(scope, { ...defaultCustomerListQuery, page: { index: 0, size: 1 } }, { signal }),
        backend.api.analytics.values(scope, { metrics: ["mrr", "active-customers", "active-contracts"], range: { from: context.today, to: context.today } }, { signal }),
      ])
      return { today: context.today, customers: list.total, mrr: values.values.mrr ?? null, activeCustomers: values.values["active-customers"] ?? null, activeContracts: values.values["active-contracts"] ?? null }
    },
  })
  // 取得と保存のほかの非同期の処理：開始したときのスコープの結果だけを反映する
  const guard = useScopeGuard(scopeKey)
  const [created, setCreated] = useState<{ id: string; name: string; version: number } | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState(false)
  const [serial, setSerial] = useState(1)

  const run = async (work: () => Promise<Notice>) => {
    const ticket = guard.begin("foundation-action")
    setBusy(true)
    setNotice(null)
    let result: Notice
    try {
      result = await work()
    } catch (error) {
      // 応答が届かなかった場合は、処理されなかったと断定しない
      const kind = classifyReferenceError(error)
      result = { kind: "error", text: kind === "unknown" || kind === "unavailable" || kind === "aborted" ? "結果を確認できませんでした。一覧で、登録されたかを確かめてください。" : "登録できませんでした。" }
    }
    if (!guard.isLatest(ticket)) return
    setBusy(false)
    setNotice(result)
  }

  const registerCustomer = () =>
    run(async () => {
      const name = `検証用の顧客 ${serial}`
      const r = await backend.api.customers.create(scope, { name, region: "kanto", ownerId: null, contactName: "", email: "", phone: "", note: "" }, { operationId: createOperationId() })
      if (r.outcome === "rejected") return { kind: "error", text: r.fieldErrors?.name ?? r.message }
      setCreated({ id: r.value.id, name: r.value.name, version: r.value.version })
      setSerial((n) => n + 1)
      return { kind: "status", text: `${name}を登録しました。契約がないため、MRR は変わりません。` }
    })

  const registerContract = () =>
    run(async () => {
      if (!created) return { kind: "error", text: "先に顧客を登録してください。" }
      const context = await backend.api.analytics.context(scope)
      const r = await backend.api.contracts.create(scope, { customerId: created.id, planId: "standard", extraSeats: 0, term: "annual", startDate: context.today, expectedCustomerVersion: created.version }, { operationId: createOperationId() })
      if (r.outcome === "rejected") return { kind: "error", text: r.message }
      return { kind: "status", text: `${created.name}の契約（${planName(r.value.planId)}、月額 ${yen(r.value.fee)}）を登録しました。` }
    })

  const data = summary.status === "error" ? undefined : summary.data
  const items: [string, string, string][] = data
    ? [
        ["customers", "顧客", count(data.customers, "件")],
        ["active-customers", "契約企業数", count(data.activeCustomers, "社")],
        ["active-contracts", "契約数", count(data.activeContracts, "件")],
        ["mrr", "MRR", data.mrr === null ? "—" : yen(data.mrr)],
      ]
    : []

  return (
    <section aria-labelledby="foundation-data" className="flex flex-col gap-6" data-testid="foundation-data" data-scope={scopeKey}>
      <div className="flex flex-col gap-1">
        <h2 id="foundation-data" className="text-section">
          共通のデータ
        </h2>
        <p className="text-ui text-muted-foreground" data-testid="foundation-context">
          {workspaceName}
          {data ? `、${data.today} の時点` : ""}
        </p>
      </div>
      {access.status === "error" || summary.status === "error" ? (
        <DataRegionError title="データを取得できませんでした" onRetry={access.status === "error" ? access.reload : summary.reload} data-testid="foundation-error" />
      ) : (
        <dl className="flex flex-wrap gap-x-12 gap-y-6" aria-busy={!data || summary.status === "refreshing"} data-testid="foundation-summary">
          {(data ? items : [["customers", "顧客", ""], ["active-customers", "契約企業数", ""], ["active-contracts", "契約数", ""], ["mrr", "MRR", ""]]).map(([key, label, value]) => (
            <div key={key} className="flex min-w-24 flex-col gap-1 sm:min-w-40">
              <dt className="text-ui text-muted-foreground">{label}</dt>
              <dd className="min-h-9 whitespace-nowrap text-section tabular-nums" data-testid={`foundation-${key}`}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" onClick={registerCustomer} loading={busy} disabled={!summary.canOperate} data-testid="foundation-create-customer">
          顧客を登録
        </Button>
        {created && (
          <Button variant="outline" onClick={registerContract} disabled={busy || !summary.canOperate} data-testid="foundation-create-contract">
            {created.name}の契約を登録
          </Button>
        )}
      </div>
      <p role={notice?.kind === "error" ? "alert" : "status"} className={notice?.kind === "error" ? "min-h-6 text-ui text-destructive" : "min-h-6 text-ui"} data-testid="foundation-notice">
        {notice?.text}
      </p>
    </section>
  )
}
