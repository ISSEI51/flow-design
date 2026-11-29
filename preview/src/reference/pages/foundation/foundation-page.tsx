import { useEffect, useRef, useState } from "react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { fromDateString, formatDate } from "@/lib/date"
import { decideAccess, presentAction, restrictionText, useAccess } from "@/patterns/access"
import type { ActionPresentation } from "@/patterns/access-decision"
import { useBrowseData } from "@/patterns/browse-data"
import { DataRegionError, LoadingReveal } from "@/patterns/data-states"
import { captureListPosition, useListPositionRestore, type ListPosition } from "@/patterns/list-detail"
import { RestrictedAction } from "@/patterns/restricted-action"
import { useScopeGuard } from "@/patterns/scope-guard"
import { TableScrollArea } from "@/patterns/table-scroll-area"

import {
  classifyReferenceError,
  createOperationId,
  defaultCustomerListQuery,
  pageGroupLabels,
  permissionById,
  planName,
  referenceDataScopeKey,
  referenceRouteIds,
  referenceRoutes,
  referenceScopeKey,
  yen,
  type ContractView,
  type CustomerRow,
  type PermissionId,
  type ReferenceDestination,
  type ReferenceGrants,
  type ReferenceRouteId,
  type RequestScope,
} from "../.."
import { ReferencePreview, useAccessSignal, useDataSignal, type ReferencePageContext } from "../../adapter"

// Pages の共通の基盤の検証画面（#/pages-foundation）。製品の画面ではない。
// 共通の基盤の接続（移動先、スコープ、模擬のデータ、検証用の操作）が動くことを、画面で確かめるために置く。
// 各グループの個別のプレビューは、この画面と同じ方法で接続する。
// - 認可：useAccess。操作の表示は presentAction と RestrictedAction、実行の直前に decideAccess(access.latest(), …)
// - 取得：useBrowseData（取得したデータのスコープに、認可の版を含める）
// - 変更：operationId を要求ごとに 1 つ作る。結果が不明の場合は、同じ operationId で照会するまで、次の要求を送らない
// - 一覧への復帰：router.records に位置を記録し、戻る操作（arrival が pop）のときだけ、フォーカスを戻す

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
  "analytics.comparison": { route: "analytics.comparison", params: { period: "last-month", comparison: "previous-month", basis: "calendar", metric: "customer-churn-rate" } },
  "analytics.drill-down": { route: "analytics.drill-down", params: { metric: "churned-contracts", from: "2026-10-01", to: "2026-10-31", plans: ["light"], source: "analytics.overview" } },
  "workflow.contract-registration": { route: "workflow.contract-registration", params: { customerId: "cus_0002" } },
  "workflow.import": { route: "workflow.import", params: { jobId: "job_0001" } },
  "settings.profile": { route: "settings.profile", params: {} },
  "settings.organization": { route: "settings.organization", params: {} },
  "settings.notifications": { route: "settings.notifications", params: {} },
  "auth.sign-in": { route: "auth.sign-in", params: { reason: "signed-out" } },
  "auth.sign-up": { route: "auth.sign-up", params: {} },
  "auth.recovery": { route: "auth.recovery", params: {} },
  "auth.initial-setup": { route: "auth.initial-setup", params: {} },
  "admin.members": { route: "admin.members", params: { statuses: ["invited", "expired"] } },
  "admin.roles": { route: "admin.roles", params: { roleId: "rol_hq_lead" } },
}

const accessLabels = { public: "ログインの前", session: "ログインの後（組織への所属は不要）", workspace: "ログインと組織への所属" } as const

function FoundationHome({ backend, router, scope, session }: ReferencePageContext<never>) {
  // 一覧（移動先の表）への復帰：戻る・進むで来たときだけ、開いたリンクにフォーカスを戻す。
  // 記録は、履歴の項目ごとに、記録したときのスコープと組で持つ。この表は、取得したデータではない（route の定義で、認可に
  // よらない）ため、スコープは利用者と組織のキーにしている。取得したデータの一覧では、認可の版を含むキー（referenceDataScopeKey）を使う
  const recordScope = scope ? referenceScopeKey(scope) : (session?.userId ?? "signed-out")
  const tableRoot = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLElement | null>(typeof document === "undefined" ? null : (document.scrollingElement as HTMLElement | null))
  const [position] = useState<ListPosition | null>(() => (router.entry.arrival === "pop" ? router.records.read<ListPosition>("routes", recordScope) : null))
  // 記録は、履歴の項目に残す（ブラウザの進む・戻るで、同じ項目にもう一度戻った場合も、同じ位置に戻す）。
  // 次にこの項目から離れるときに、新しい位置で上書きする
  useListPositionRestore({ position, ready: true, root: tableRoot, scrollElement: scroller })
  const remember = (id: ReferenceRouteId) => router.records.write("routes", recordScope, captureListPosition({ scrollElement: scroller.current, root: tableRoot.current, rowId: id }))

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-12 px-4 py-8 md:px-6 md:py-12">
      <div className="flex flex-col gap-2">
        <h1 className="text-page-title">Pages の共通の基盤</h1>
        <p className="max-w-[40rem] text-body text-muted-foreground">20 種類の Reference Pages が共有する、模擬のデータと移動先を確かめる画面です。</p>
      </div>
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
        <div ref={tableRoot}>
          <TableScrollArea>
          <Table data-testid="foundation-routes">
            <TableCaption className="sr-only">20 種類の Reference Pages の移動先</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>画面</TableHead>
                <TableHead>グループ</TableHead>
                <TableHead>route の ID</TableHead>
                <TableHead>利用の条件</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {referenceRouteIds.map((id) => {
                const r = referenceRoutes[id]
                const link = router.linkProps(samples[id])
                return (
                  <TableRow key={id} data-route={id} data-row-id={id}>
                    <TableCell className="min-w-44 py-1 font-medium">
                      {/* リンクの押せる範囲の高さを、40px 以上にする */}
                      <a
                        href={link.href}
                        onClick={(event) => {
                          remember(id)
                          link.onClick(event)
                        }}
                        className="inline-flex min-h-10 items-center rounded-sm underline underline-offset-4 outline-none focus-visible:focus-ring"
                      >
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
        </div>
      </section>
    </div>
  )
}

type Summary = { today: string; customers: number; mrr: number | null; activeCustomers: number | null; activeContracts: number | null }
type Created = Pick<CustomerRow, "id" | "name" | "version">
/** 結果が不明の要求。照会するまで、同じ operationId を保持し、次の要求を送らない */
type Unknown = { kind: "customer"; operationId: string; name: string } | { kind: "contract"; operationId: string; customer: Created }

const count = (n: number | null, unit: string) => (n === null ? "—" : `${n.toLocaleString("ja-JP")}${unit}`)
const permissionLabel = (p: string) => permissionById.get(p as PermissionId)?.label ?? p
/** 照会の結果、サーバーが受け付けていなかった要求。同じ内容を送り直すときは、同じ operationId を使う */
type Retry = { kind: "customer"; operationId: string; name: string } | { kind: "contract"; operationId: string; customerId: string }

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
  const [created, setCreated] = useState<Created | null>(null)
  const [serial, setSerial] = useState(1)
  const [busy, setBusy] = useState<"customer" | "contract" | "check" | null>(null)
  const [unknown, setUnknown] = useState<Unknown | null>(null)
  const [status, setStatus] = useState("")
  const [alert, setAlert] = useState("")
  const retry = useRef<Retry | null>(null)
  // 照会が終わると、「登録されたかを確認」のボタンはなくなる。フォーカスを、次の操作（顧客を登録）へ移す
  const createButton = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  useEffect(() => {
    if (unknown || !refocus.current) return
    refocus.current = false
    createButton.current?.focus()
  }, [unknown])

  const say = (kind: "status" | "alert", text: string) => {
    setStatus(kind === "status" ? text : "")
    setAlert(kind === "alert" ? text : "")
  }

  /** 操作の表示。権限は表示のための判断で、実行の直前にもう一度確かめる。結果が不明の要求がある間は、次の要求を止める */
  const present = (permission: string): { presentation: ActionPresentation<string, string>; reason: string | undefined } => {
    if (unknown) return { presentation: { mode: "disabled", reason: { kind: "pending" } }, reason: "登録されたかを確認するまで、次の登録はできません" }
    const presentation = presentAction(decideAccess(access, { permissions: [permission] }), { relevance: "task" })
    return { presentation, reason: presentation.mode === "disabled" ? restrictionText(presentation.reason, { permission: permissionLabel }) : undefined }
  }

  /** 実行の直前に、最新の認可で判断し直す。許可されない場合は、要求を送らない */
  const allowedNow = (permission: string) => {
    const decision = decideAccess(access.latest(), { permissions: [permission] })
    if (!decision.allowed) say("alert", `${restrictionText(decision.reason, { permission: permissionLabel })}。`)
    return decision.allowed
  }

  const registerCustomer = async () => {
    if (busy || unknown || !allowedNow("customers.create")) return
    const ticket = guard.begin("foundation-action")
    // 照会で「届いていない」とわかった要求の送り直しは、同じ内容と、同じ operationId で行う。それ以外は、新しい要求
    const again = retry.current?.kind === "customer" ? retry.current : null
    const name = again?.name ?? `検証用の顧客 ${serial}`
    const operationId = again?.operationId ?? createOperationId()
    setBusy("customer")
    say("status", "")
    try {
      const r = await backend.api.customers.create(scope, { name, region: "kanto", ownerId: null, contactName: "", email: "", phone: "", note: "" }, { operationId })
      if (!guard.isLatest(ticket)) return
      // 結果が確定した（成功、確定した失敗）：次の登録は、別の要求
      retry.current = null
      if (r.outcome === "rejected") say("alert", r.fieldErrors?.name ?? r.message)
      else {
        setCreated({ id: r.value.id, name: r.value.name, version: r.value.version })
        setSerial((n) => n + 1)
        say("status", `${name}を登録しました。契約がないため、MRR は変わりません。`)
      }
    } catch (error) {
      if (!guard.isLatest(ticket)) return
      // 応答が届かなかった：処理されなかったと断定しない。同じ operationId を保持し、照会するまで次の要求を送らない
      if (classifyReferenceError(error) === "aborted") return
      setUnknown({ kind: "customer", operationId, name })
      say("status", "")
    } finally {
      if (guard.isLatest(ticket)) setBusy(null)
    }
  }

  const registerContract = async () => {
    const today = summary.data?.today
    if (busy || unknown || !created || !today || !allowedNow("contracts.manage")) return
    const ticket = guard.begin("foundation-action")
    const customer = created
    const again = retry.current?.kind === "contract" && retry.current.customerId === customer.id ? retry.current : null
    const operationId = again?.operationId ?? createOperationId()
    setBusy("contract")
    say("status", "")
    try {
      const r = await backend.api.contracts.create(scope, { customerId: customer.id, planId: "standard", extraSeats: 0, term: "annual", startDate: today, expectedCustomerVersion: customer.version }, { operationId })
      if (!guard.isLatest(ticket)) return
      retry.current = null
      if (r.outcome === "rejected") say("alert", r.message)
      else say("status", contractText(customer, r.value))
    } catch (error) {
      if (!guard.isLatest(ticket)) return
      if (classifyReferenceError(error) === "aborted") return
      setUnknown({ kind: "contract", operationId, customer })
      say("status", "")
    } finally {
      if (guard.isLatest(ticket)) setBusy(null)
    }
  }

  /** 結果が不明の要求を、同じ operationId と現在の認可で照会する。確定するまで、再実行しない */
  const checkUnknown = async () => {
    if (busy || !unknown) return
    const ticket = guard.begin("foundation-action")
    const target = unknown
    setBusy("check")
    try {
      const result = await backend.api.operations.status(scope, target.operationId)
      if (!guard.isLatest(ticket)) return
      // 結果が確定した。「登録されたかを確認」のボタンはなくなるため、フォーカスを次の操作へ移す
      refocus.current = true
      setUnknown(null)
      if (result.state === "not-found") {
        // サーバーは受け付けていない：同じ内容を、同じ operationId で送り直せる
        retry.current = target.kind === "customer" ? { kind: "customer", operationId: target.operationId, name: target.name } : { kind: "contract", operationId: target.operationId, customerId: target.customer.id }
        say("status", "登録されていませんでした。もう一度登録できます。")
      } else if (result.state === "rejected") {
        const rejected = result.result?.outcome === "rejected" ? result.result.message : ""
        say("alert", `登録されていませんでした。${rejected}`)
      } else if (!result.result || result.result.outcome !== "succeeded") {
        // 処理されているが、現在の権限では、そのときの応答を表示できない（処理の後に、権限が変わった）
        if (target.kind === "customer") setSerial((n) => n + 1)
        say("status", "登録されていました。現在の権限では、登録した内容を表示できません。")
      } else if (target.kind === "customer") {
        const value = result.result.value as CustomerRow
        setCreated({ id: value.id, name: value.name, version: value.version })
        setSerial((n) => n + 1)
        say("status", `${target.name}は、登録されていました。`)
      } else {
        say("status", `登録されていました。${contractText(target.customer, result.result.value as ContractView)}`)
      }
    } catch {
      if (!guard.isLatest(ticket)) return
      // 照会の結果も受け取れなかった：結果は不明のまま
      say("status", "確認できませんでした。時間をおいて、もう一度確認してください。")
    } finally {
      if (guard.isLatest(ticket)) setBusy(null)
    }
  }

  const failed = access.status === "error" || summary.status === "error"
  const data = failed ? undefined : summary.data
  const loading = !failed && !data
  const items: [string, string, string, string][] = [
    ["mrr", "MRR", data ? (data.mrr === null ? "—" : yen(data.mrr)) : "", "col-span-3 sm:col-span-1"],
    ["active-customers", "契約企業数", data ? count(data.activeCustomers, "社") : "", ""],
    ["active-contracts", "契約数", data ? count(data.activeContracts, "件") : "", ""],
    ["customers", "有効な顧客", data ? count(data.customers, "件") : "", ""],
  ]
  const customerAction = present("customers.create")
  const contractAction = present("contracts.manage")

  return (
    <section aria-labelledby="foundation-data" className="flex flex-col gap-6" data-testid="foundation-data" data-scope={scopeKey}>
      <div className="flex flex-col gap-1">
        <h2 id="foundation-data" className="text-section">
          共通のデータ
        </h2>
        <p className="text-ui text-muted-foreground" data-testid="foundation-context">
          {workspaceName}
          {data ? `、${formatDate(fromDateString(data.today))}時点` : ""}
        </p>
      </div>
      {failed ? (
        <DataRegionError title="データを取得できませんでした" onRetry={access.status === "error" ? access.reload : summary.reload} data-testid="foundation-error" />
      ) : (
        <LoadingReveal loading={loading}>
          <dl className="grid grid-cols-3 gap-x-8 gap-y-6 sm:grid-cols-4" aria-busy={loading || summary.status === "refreshing"} data-testid="foundation-summary">
            {items.map(([key, label, value, span]) => (
              <div key={key} className={`flex min-w-0 flex-col gap-1 ${span}`}>
                <dt className="text-ui text-muted-foreground">{label}</dt>
                <dd className="flex min-h-9 items-center whitespace-nowrap text-section tabular-nums" data-testid={`foundation-${key}`}>
                  {loading ? <Skeleton className="h-6 w-20" /> : value}
                </dd>
              </div>
            ))}
          </dl>
          {loading && <span className="sr-only">読み込み中</span>}
        </LoadingReveal>
      )}
      <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
        {/* items-start：無効にしたときに、ボタンの幅を、理由の文の幅に広げない */}
        <RestrictedAction className="items-start" presentation={customerAction.presentation} reason={customerAction.reason}>
          {(control) => (
            <Button ref={createButton} variant="outline" {...control} onClick={registerCustomer} loading={busy === "customer"} data-testid="foundation-create-customer">
              顧客を登録
            </Button>
          )}
        </RestrictedAction>
        {created && (
          <RestrictedAction className="items-start" presentation={contractAction.presentation} reason={contractAction.reason}>
            {(control) => (
              <Button variant="outline" {...control} onClick={registerContract} loading={busy === "contract"} data-testid="foundation-create-contract">
                {created.name}の契約を登録
              </Button>
            )}
          </RestrictedAction>
        )}
      </div>
      {/* 結果が不明：失敗（destructive）としてではなく、確かめる操作のある注意（warning）として示す。
          確定した表示（docs/web/patterns/create-and-edit.md の unknown の例）と同じく、role="alert" の Alert にする */}
      {unknown && (
        <Alert variant="warning" role="alert" data-testid="foundation-unknown">
          <AlertTitle className="text-balance [word-break:auto-phrase]">登録されたかを確認できていません</AlertTitle>
          <AlertDescription className="[word-break:auto-phrase]">応答を受け取れませんでした。登録されている場合があります。「登録されたかを確認」で確かめてください。</AlertDescription>
          <AlertAction>
            <Button size="sm" variant="secondary" onClick={checkUnknown} loading={busy === "check"} data-testid="foundation-check-unknown">
              登録されたかを確認
            </Button>
          </AlertAction>
        </Alert>
      )}
      {/* 結果の文は、状態（status）とエラー（alert）の領域を分けて、あらかじめ置いておく */}
      <div className="flex min-h-6 flex-col gap-1 text-ui">
        <p role="status" data-testid="foundation-notice">
          {status}
        </p>
        <p role="alert" className="text-destructive" data-testid="foundation-alert">
          {alert}
        </p>
      </div>
    </section>
  )
}

const contractText = (customer: Created, contract: Pick<ContractView, "planId" | "fee">) => `${customer.name}の契約（${planName(contract.planId)}、月額 ${yen(contract.fee)}）を登録しました。`
