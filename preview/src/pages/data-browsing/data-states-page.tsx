import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { DataAppLink as AppLink } from "./data-app-link"
import { useTable } from "@tanstack/react-table"

import { Button } from "@/components/ui/button"
import { DataTable, DataTableMessage, dataTableDefaults, dataTableFeatures } from "@/components/ui/data-table"
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useBrowseData, useDelayedFlag } from "@/patterns/browse-data"
import { DataRefreshIndicator, DataRegionError, DataValue, LoadingReveal, type Loadable } from "@/patterns/data-states"
import { TableScrollArea } from "@/patterns/table-scroll-area"

import { customers, formatYen, type Customer } from "../../data/data-display/customers"
import { Compare, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { Bullets } from "../app-structure/parts"
import { companyColumns } from "./company-parts"
import { DemoControls, DemoFrame, Mock, Radio, Rules } from "./doc-parts"
import { usePreviewLocale } from "../../preview-locale"
import { englishTableAnnouncements } from "../data-display/table-control-labels"

// ---------------------------------------------------------------- 状態の区別
type Scenario = "normal" | "fast" | "slow" | "empty" | "no-results" | "error" | "forbidden" | "refresh-error" | "refresh-forbidden"

const scenarios: [Scenario, string][] = [
  ["normal", "標準（600ms）"],
  ["fast", "短い（100ms）"],
  ["slow", "長い（3 秒）"],
  ["empty", "未登録"],
  ["no-results", "検索結果 0件"],
  ["error", "取得失敗"],
  ["forbidden", "権限がない"],
  ["refresh-error", "再取得に失敗"],
  ["refresh-forbidden", "再取得で権限を失う"],
]
const englishScenarios: Record<Scenario, string> = {
  normal: "Standard (600 ms)", fast: "Fast (100 ms)", slow: "Slow (3 seconds)", empty: "No records yet",
  "no-results": "Zero search results", error: "Retrieval failed", forbidden: "No permission",
  "refresh-error": "Refresh failed", "refresh-forbidden": "Permission lost on refresh",
}

class ForbiddenError extends Error {}

declare global {
  interface Window {
    /** 検品用：状態の例が commit した状態の記録（reload() の直後の描画で ready を返していないかを確かめる） */
    __fdBrowseCommits?: { status: string; canOperate: boolean; rows: number }[]
  }
}

const PAGE = 6

function StatesDemo() {
  const __previewLocale = usePreviewLocale()
  const columns = useMemo(() => companyColumns({ selectable: false, locale: __previewLocale }), [__previewLocale])
  const [scenario, setScenario] = useState<Scenario>("normal")
  const calls = useRef(0)
  const data = useBrowseData({
    query: scenario,
    fetcher: (s, { signal }) => {
      calls.current++
      const latency = s === "fast" ? 100 : s === "slow" ? 3000 : 600
      return new Promise<Customer[]>((resolve, reject) => {
        const t = setTimeout(() => {
          if (s === "error") reject(new Error("サーバーに接続できませんでした"))
          else if (s === "forbidden") reject(new ForbiddenError("この一覧を表示する権限がありません"))
          // 再取得の失敗：最初の取得は成功し、2 回目以降は失敗する。
          else if (s === "refresh-error" && calls.current > 1) reject(new Error("サーバーに接続できませんでした"))
          // 再取得の時点で権限を失った（403）：前の内容を表示し続けない（discardOnError）。
          else if (s === "refresh-forbidden" && calls.current > 1) reject(new ForbiddenError("この一覧を表示する権限がありません"))
          else resolve(s === "empty" || s === "no-results" ? [] : customers.slice(0, PAGE))
        }, latency)
        signal.addEventListener("abort", () => {
          clearTimeout(t)
          reject(new DOMException("aborted", "AbortError"))
        })
      })
    },
    // 権限の喪失は、同じ条件の再取得の失敗でも、前の内容を残さない（通常の通信の失敗では残す）。
    discardOnError: (error) => error instanceof ForbiddenError,
  })
  const rows = useMemo(() => data.data ?? [], [data.data])
  // 検品用：commit した状態を記録する。
  useLayoutEffect(() => {
    ;(window.__fdBrowseCommits ??= []).push({ status: data.status, canOperate: data.canOperate, rows: data.data?.length ?? 0 })
  })
  const table = useTable({
    ...dataTableDefaults,
    features: dataTableFeatures,
    columns,
    data: rows,
    getRowId: (r) => r.id,
    state: { columnVisibility: { phone: false, actions: false } },
  })
  const forbidden = data.error instanceof ForbiddenError
  const status = data.status === "idle" ? "loading" : data.status
  return (
    <DemoFrame testId="ds-states">
      <div className="flex flex-col gap-4">
        <DemoControls legend={__previewLocale === "en" ? "Results of acquisition" : "取得の結果"}>
          {scenarios.map(([v, l]) => (
            <Radio
              key={v}
              name="ds-scenario"
              checked={scenario === v}
              onChange={() => {
                calls.current = 0
                setScenario(v)
              }}
            >
              {__previewLocale === "en" ? englishScenarios[v] : l}
            </Radio>
          ))}
        </DemoControls>
        <div className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-ui" data-testid="ds-state-name">
            {__previewLocale === "en"
              ? `Status: ${data.refreshFailed ? "Refresh failed (showing previous data)" : { idle: "Waiting", loading: "Initial load", refreshing: "Refreshing", ready: rows.length === 0 ? (scenario === "no-results" ? "Zero search results" : "No records yet") : "Loaded", error: "Retrieval failed" }[data.status]}`
              : `状態：${data.refreshFailed ? "再取得の失敗（前の内容を表示中）" : { idle: "待機", loading: "初回の読み込み", refreshing: "再取得中", ready: rows.length === 0 ? (scenario === "no-results" ? "検索結果 0件" : "未登録") : "取得成功", error: "取得失敗" }[data.status]}`}
          </p>
          <DataRefreshIndicator active={data.status === "refreshing"}>{__previewLocale === "en" ? "Refreshing" : "更新中"}</DataRefreshIndicator>
          <Button variant="outline" size="sm" className="ms-auto" onClick={data.reload} disabled={data.status === "loading" || data.status === "refreshing"}>{__previewLocale === "en" ? "Update to the latest information" : "最新の情報に更新"}</Button>
        </div>
        {data.refreshFailed && (
          <DataRegionError
            variant="warning"
            title={__previewLocale === "en" ? "Unable to retrieve the latest information" : "最新の内容を取得できませんでした"}
            description={__previewLocale === "en" ? "The information from the last time it was retrieved is displayed." : "前回取得した時点の内容を表示しています。"}
            onRetry={data.reload}
            retryLabel={__previewLocale === "en" ? "Retry" : undefined}
            data-testid="ds-refresh-error"
          />
        )}
        <LoadingReveal loading={data.status === "loading"} data-testid="ds-region">
          <TableScrollArea>
            <DataTable
              announcementLabels={__previewLocale === "en" ? englishTableAnnouncements : undefined}
              table={table}
              caption={__previewLocale === "en" ? "Customer (example of status)" : "顧客（状態の例）"}
              status={status}
              filtered={scenario === "no-results"}
              loadingRowCount={PAGE}
              noResults={<DataTableMessage title={__previewLocale === "en" ? "No customers match the criteria" : "条件に一致する顧客はいません"} description={__previewLocale === "en" ? "Please change the search term or criteria." : "検索語や条件を変えてください。"} />}
              empty={<DataTableMessage title={__previewLocale === "en" ? "The customer has not been registered yet" : "顧客はまだ登録されていません"} description={__previewLocale === "en" ? "Registered customers will be displayed here." : "登録した顧客が、ここに表示されます。"} />}
              error={
                forbidden ? (
                  // 権限不足は、再取得では解決しない。再試行を置かず、次にすべきことを示す。
                  <DataTableMessage status="error" title={__previewLocale === "en" ? "You do not have permission to view this list." : "この一覧を表示する権限がありません"} description={__previewLocale === "en" ? "Please request viewing permission from the administrator." : "管理者に、閲覧の権限を依頼してください。"} />
                ) : (
                  <DataTableMessage
                    status="error"
                    title={__previewLocale === "en" ? "Unable to retrieve the list of customers" : "顧客の一覧を取得できませんでした"}
                    description={__previewLocale === "en" ? "Unable to connect to the server." : "サーバーに接続できませんでした。"}
                    action={
                      <Button variant="outline" size="sm" onClick={data.reload}>{__previewLocale === "en" ? "Retry" : "再試行"}</Button>
                    }
                  />
                )
              }
            />
          </TableScrollArea>
        </LoadingReveal>
      </div>
    </DemoFrame>
  )
}

// ---------------------------------------------------------------- 部分的な失敗：失敗した領域だけを示し、その領域だけを再取得する
function PartialDemo() {
  const __previewLocale = usePreviewLocale()
  const [failSales, setFailSales] = useState(true)
  const contracts = useBrowseData({ query: "contracts", fetcher: () => new Promise<number>((r) => setTimeout(() => r(328), 300)) })
  const sales = useBrowseData({
    query: "sales",
    fetcher: () =>
      new Promise<number>((resolve, reject) =>
        setTimeout(() => (failSales ? reject(new Error("集計のサーバーが応答しませんでした")) : resolve(48200000)), 500)
      ),
  })
  const unpaid = useBrowseData({ query: "unpaid", fetcher: () => new Promise<number>((r) => setTimeout(() => r(0), 400)) })
  const value = <T,>(d: { status: string; isCurrent: boolean; data: T | undefined }): Loadable<T> =>
    d.status === "error" ? { status: "unavailable" } : d.isCurrent ? { status: "ready", value: d.data ?? null } : { status: "loading" }
  return (
    <DemoFrame testId="ds-partial">
      <div className="flex flex-col gap-6">
        <dl className="grid grid-cols-1 gap-8 sm:grid-cols-3">
          <div aria-busy={contracts.status === "loading" || undefined}>
            <dt className="text-ui text-muted-foreground">{__previewLocale === "en" ? "Customers under contract" : "契約中の顧客"}</dt>
            <dd className="mt-1 text-metric tabular-nums">
              <DataValue value={value(contracts)} format={(n) => __previewLocale === "en" ? `${n} customers` : `${n}件`} emptyLabel={__previewLocale === "en" ? "No data" : undefined} unavailableLabel={__previewLocale === "en" ? "Unavailable" : undefined} loadingLabel={__previewLocale === "en" ? "Loading" : undefined} />
            </dd>
          </div>
          <div aria-busy={sales.status === "loading" || undefined} data-testid="ds-sales">
            <dt className="text-ui text-muted-foreground">{__previewLocale === "en" ? "This month's sales" : "今月の売上"}</dt>
            {/* 取得できない値は、数値と同じ大きさで強調しない */}
            <dd className={sales.status === "error" ? "mt-3 text-heading" : "mt-1 text-metric tabular-nums"}>
              <DataValue value={value(sales)} format={(n) => __previewLocale === "en" ? `¥${n.toLocaleString("en-US")}` : `${(n / 10000).toLocaleString("ja-JP")}万円`} emptyLabel={__previewLocale === "en" ? "No data" : undefined} unavailableLabel={__previewLocale === "en" ? "Unavailable" : undefined} loadingLabel={__previewLocale === "en" ? "Loading" : undefined} />
            </dd>
          </div>
          <div aria-busy={unpaid.status === "loading" || undefined}>
            <dt className="text-ui text-muted-foreground">{__previewLocale === "en" ? "Unpaid" : "未入金"}</dt>
            {/* 実際の 0 は 0 と表示する。取得できない値や未登録の値を 0 にしない */}
            <dd className="mt-1 text-metric tabular-nums">
              <DataValue value={value(unpaid)} format={(n) => __previewLocale === "en" ? `¥${n.toLocaleString("en-US")}` : `${n}円`} emptyLabel={__previewLocale === "en" ? "No data" : undefined} unavailableLabel={__previewLocale === "en" ? "Unavailable" : undefined} loadingLabel={__previewLocale === "en" ? "Loading" : undefined} />
            </dd>
          </div>
        </dl>
        {sales.status === "error" && (
          <DataRegionError
            title={__previewLocale === "en" ? "Unable to retrieve this month's sales" : "今月の売上を取得できませんでした"}
            description={__previewLocale === "en" ? "Other metrics are displayed. You can only retrieve the sales again." : "ほかの指標は表示しています。売上だけを再取得できます。"}
            retryLabel={__previewLocale === "en" ? "Retry" : undefined}
            onRetry={() => {
              setFailSales(false)
              sales.reload()
            }}
            data-testid="ds-sales-error"
          />
        )}
      </div>
    </DemoFrame>
  )
}

// ---------------------------------------------------------------- 欠損値
const missing: [string, Loadable<number>, string][] = [
  ["取得済みの値", { status: "ready", value: 1200 }, "1,200円"],
  ["実際の 0", { status: "ready", value: 0 }, "0円"],
  ["未登録", { status: "ready", value: null }, "—（読み上げ：未登録）"],
  ["取得できない", { status: "unavailable", reason: "権限がありません" }, "取得できません"],
  ["取得中", { status: "loading" }, "Skeleton（読み上げ：読み込み中）"],
]
const englishMissing = [
  ["Retrieved value", "¥1,200"], ["Actual zero", "¥0"], ["Not registered", "— (announced as Not registered)"],
  ["Unavailable", "Unavailable"], ["Loading", "Skeleton (announced as Loading)"],
] as const

function MissingDemo() {
  const __previewLocale = usePreviewLocale()
  return (
    <Table data-testid="ds-missing">
      <TableCaption className="sr-only">{__previewLocale === "en" ? "Display value status" : "値の状態の表示"}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{__previewLocale === "en" ? "Status" : "状態"}</TableHead>
          <TableHead align="right">{__previewLocale === "en" ? "Display" : "表示"}</TableHead>
          <TableHead>{__previewLocale === "en" ? "Description" : "説明"}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {missing.map(([k, v, note], index) => (
          <TableRow key={k}>
            <TableCell>{__previewLocale === "en" ? englishMissing[index][0] : k}</TableCell>
            <TableCell align="right">
              <DataValue value={__previewLocale === "en" && v.status === "unavailable" ? { ...v, reason: "Permission denied" } : v} format={__previewLocale === "en" ? (amount) => `¥${amount.toLocaleString("en-US")}` : formatYen} emptyLabel={__previewLocale === "en" ? "Not registered" : undefined} unavailableLabel={__previewLocale === "en" ? "Unavailable" : undefined} loadingLabel={__previewLocale === "en" ? "Loading" : undefined} />
            </TableCell>
            <TableCell className="text-muted-foreground">{__previewLocale === "en" ? englishMissing[index][1] : note}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

// ---------------------------------------------------------------- 長時間の処理（実際の進捗）
function LongTaskDemo() {
  const __previewLocale = usePreviewLocale()
  const [state, setState] = useState<"idle" | "running" | "done" | "cancelled">("idle")
  const [done, setDone] = useState(0)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const total = 580
  const showWaitNote = useDelayedFlag(state === "running", 2000)
  // 画面を離れたら、模擬の処理のタイマーを解除する。
  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current)
  }, [])
  const start = () => {
    setState("running")
    setDone(0)
    let n = 0
    timer.current = setInterval(() => {
      n = Math.min(total, n + 58)
      setDone(n)
      if (n >= total) {
        clearInterval(timer.current!)
        setState("done")
      }
    }, 400)
  }
  const cancel = () => {
    if (timer.current) clearInterval(timer.current)
    setState("cancelled")
  }
  return (
    <DemoFrame testId="ds-long">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={start} disabled={state === "running"}>{__previewLocale === "en" ? "Create a CSV of 580 rows" : "580件の CSV を作成する"}</Button>
          {state === "running" && (
            <Button variant="ghost" size="sm" onClick={cancel}>{__previewLocale === "en" ? "Cancel creation" : "作成を中止"}</Button>
          )}
        </div>
        {state !== "idle" && (
          <Progress value={(done / total) * 100} status={state === "cancelled" ? "paused" : "default"} className="max-w-md">
            <ProgressLabel>{__previewLocale === "en" ? "Create CSV" : "CSV の作成"}</ProgressLabel>
            <ProgressValue>{() => __previewLocale === "en" ? `${done} / ${total} items` : `${done} / ${total}件`}</ProgressValue>
          </Progress>
        )}
        <p className="text-ui text-muted-foreground" role="status">
          {__previewLocale === "en"
            ? state === "done" ? "CSV files created." : state === "cancelled" ? `Cancelled after creating ${done} files.` : showWaitNote ? "This may take about a minute. Creation continues if you leave this screen." : ""
            : state === "done" ? "CSV を作成しました。" : state === "cancelled" ? `中止しました（${done}件まで作成済み）。` : showWaitNote ? "件数が多いため、1 分ほどかかります。この画面を離れても作成を続けます。" : ""}
        </p>
      </div>
    </DemoFrame>
  )
}

// ---------------------------------------------------------------- アカウントの切り替え
const accounts = [
  { value: "a", label: "株式会社サンプル（本社）" },
  { value: "b", label: "株式会社サンプル（九州支店）" },
]

function AccountDemo() {
  const __previewLocale = usePreviewLocale()
  const [account, setAccount] = useState("a")
  const data = useBrowseData({
    query: account,
    scopeKey: account,
    fetcher: (a) => new Promise<Customer[]>((r) => setTimeout(() => r(customers.filter((c) => (a === "a" ? c.region !== "九州・沖縄" : c.region === "九州・沖縄")).slice(0, 4)), 800)),
  })
  return (
    <DemoFrame testId="ds-account">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3 text-ui">
          <span id="ds-account-label">{__previewLocale === "en" ? "Account" : "アカウント"}</span>
          <Select items={__previewLocale === "en" ? accounts.map((a) => ({ ...a, label: a.value === "a" ? "Sample Co. (Head office)" : "Sample Co. (Kyushu branch)" })) : accounts} value={account} onValueChange={(v) => setAccount(String(v))}>
            <SelectTrigger aria-labelledby="ds-account-label" className="w-72 max-w-full" data-testid="ds-account-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {accounts.map((a) => (
                <SelectItem key={a.value} value={a.value}>
                  {__previewLocale === "en" ? (a.value === "a" ? "Sample Co. (Head office)" : "Sample Co. (Kyushu branch)") : a.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {/* スコープが変わったら、前のアカウントのデータを表示し続けない（再取得中として残さない） */}
        <LoadingReveal loading={data.status === "loading"}>
          <ul className="flex flex-col" aria-busy={data.status === "loading" || undefined} data-testid="ds-account-list" data-status={data.status}>
            {data.isCurrent
              ? data.data!.map((c) => (
                  <li key={c.id} className="border-b border-border py-2 text-ui last:border-b-0">
                    {c.company}（{c.region}）
                  </li>
                ))
              : Array.from({ length: 4 }, (_, i) => (
                  <li key={i} className="border-b border-border py-3 last:border-b-0">
                    <span data-slot="skeleton" aria-hidden="true" className="block h-4 w-1/2 rounded-sm bg-border motion-safe:animate-pulse" />
                  </li>
                ))}
          </ul>
        </LoadingReveal>
      </div>
    </DemoFrame>
  )
}

export function DataStatesPage() {
  const __previewLocale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / Data Browsing"
        name="Data States"
        lead={__previewLocale === "en" ? "Clearly distinguish between loading, re-retrieval, unregistered, 0 search results, retrieval failure, and partial failure. Do not mistakenly identify old data as the latest results, and do not display failures as 0 or empty." : "読み込み、再取得、未登録、検索結果 0件、取得失敗、部分的な失敗を区別して伝える。古いデータを最新の結果と誤認させず、失敗を 0 や空として表示しない。"}
      />

      <Section title={__previewLocale === "en" ? "Distinguishing between states" : "状態の区別"} lead={__previewLocale === "en" ? "Do not show the Skeleton for loads of less than 200ms (to reduce flickering). Do not delay operation restrictions. Retain the previous data during re-fetching, and distinguish between successful and failed re-fetching attempts." : "200ms 未満の読み込みでは Skeleton を見せない（ちらつきを抑える）。操作の制限は遅らせない。再取得中は前のデータを残し、再取得に失敗した場合も取得成功と区別する。"}>
        <StatesDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Partial failure" : "部分的な失敗"} lead={__previewLocale === "en" ? "Indicate the area corresponding to the failed region without hiding other available information. Only the failed areas can be re-acquired." : "失敗した領域に対応する範囲で示し、ほかの利用できる情報を隠さない。失敗した領域だけを再取得できる。"}>
        <PartialDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Missing values" : "欠損値"} lead={__previewLocale === "en" ? "Distinguish between values already obtained, actual 0s, unregistered values, values that cannot be obtained, and values currently being obtained. Do not set missing values or failed acquisitions to 0. The same applies to aggregated values and charts." : "取得済みの値、実際の 0、未登録、取得できない、取得中を区別する。欠損や取得の失敗を 0 にしない。集計値と Chart も同じ。"}>
        <MissingDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Long-duration processing" : "長時間の処理"} lead={__previewLocale === "en" ? "Use Progress only when you can obtain the actual progress. If it takes a long time, provide an explanation of the situation and an option to cancel." : "実際の進捗を取得できる場合だけ Progress を使う。時間がかかる場合は、状況の説明と中止を示す。"}>
        <LongTaskDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Switching accounts" : "アカウントの切り替え"} lead={__previewLocale === "en" ? "If the account, workspace, or permissions change, do not continue to display the old data. Treat it as the first load." : "アカウント、ワークスペース、権限が変わったら、古いデータを表示し続けない。初回の読み込みとして扱う。"}>
        <AccountDemo />
      </Section>

      <Section title={__previewLocale === "en" ? "Criteria for decision-making" : "判断基準"}>
        <Rules
          rows={[
            [(__previewLocale === "en" ? "First time loading" : "初回の読み込み"), (__previewLocale === "en" ? "Skeleton to match the structure of the display schedule. Numbers and heights are determined from the expected area of the display (pass to loadingRowCount if the page size is known)" : "表示予定の構造に合わせた Skeleton。数と高さは表示予定の領域から決める（ページサイズが既知なら loadingRowCount に渡す）")],
            [(__previewLocale === "en" ? "Refresh" : "再取得"), (__previewLocale === "en" ? "Keep previous data visible and indicate that it is refreshing. Immediately restrict bulk actions and edits that depend on stale data." : "前のデータを残し、更新中を示す。古いデータに依存する一括操作と変更の操作を、すぐに制限する")],
            [(__previewLocale === "en" ? "Unregistered" : "未登録"), (__previewLocale === "en" ? "Empty. Put the registration operation only if necessary. Page Header does not overlap if there is the same operation" : "Empty。必要な場合だけ登録の操作を置く。Page Header に同じ操作がある場合は重複させない")],
            [(__previewLocale === "en" ? "Search results 0" : "検索結果 0件"), (__previewLocale === "en" ? "Empty and condition change/unsubscribe" : "Empty と、条件の変更・解除")],
            [(__previewLocale === "en" ? "Failure to get" : "取得失敗"), (__previewLocale === "en" ? "Failed error and re-acquiring. If you do not solve it by re-acquisition, such as a lack of authority, do not put a retry" : "失敗した範囲の Error と、再取得。権限不足など、再取得で解決しない場合は再試行を置かない")],
            [(__previewLocale === "en" ? "Freshness" : "鮮度"), (__previewLocale === "en" ? "Show the last updated time only when freshness matters. Do not show made-up times or progress percentages" : "データの鮮度が重要な場合だけ、最終更新の時刻を示す。架空の時刻や進捗率を示さない")],
          ]}
        />
      </Section>

      <Section title={__previewLocale === "en" ? "Accessibility" : "アクセシビリティ"}>
        <Bullets
          items={[
            (__previewLocale === "en" ? "Enable aria-busy to the area being read. Skeleton treats as decoration (aria-hidden)." : "読み込み中の領域に aria-busy を付ける。Skeleton は装飾（aria-hidden）として扱う。"),
            (__previewLocale === "en" ? "The number of results is read only when it is confirmed. Do not read the number of old cases while reacquiring Data Table reads \"updated\" once at the start of re-acquiring." : "結果の件数は、確定したときだけ読み上げる。再取得中は古い件数を読み上げない（Data Table は再取得の開始時に「更新中」を 1 回読み上げる）。"),
            (__previewLocale === "en" ? "The key error to display after is=\" rolealert\", the supplement state is role=\"status\"." : "後から表示する重要なエラーは role=\"alert\"、補足の状態は role=\"status\"。"),
            (__previewLocale === "en" ? "Do not move focus when loading." : "読み込みが終わったときに、フォーカスを動かさない。"),
            (__previewLocale === "en" ? "Set to reduce movement, stop Skeleton flicker and spinner rotation." : "動きを減らす設定では、Skeleton の明滅と Spinner の回転を止める。"),
          ]}
        />
        <div className="mt-6">
          <AppLink href="#/browsing-app?page=customers">{__previewLocale === "en" ? "Test slow responses and retrieval failures on the verification screen" : "検証画面で、遅い応答と取得失敗を試す"}</AppLink>
        </div>
      </Section>

      <Section title={__previewLocale === "en" ? "Use/Avoid" : "使う・避ける"}>
        <Compare
          bad={
            <Mock label={__previewLocale === "en" ? "Example of sales that could not be retrieved being displayed as 0 yen" : "取得できなかった売上を 0円と表示した例"}>
              <p className="text-ui text-muted-foreground">{__previewLocale === "en" ? "This month's sales" : "今月の売上"}</p>
              <p className="text-metric">{__previewLocale === "en" ? "0 yen" : "0円"}</p>
            </Mock>
          }
          badNote={__previewLocale === "en" ? "It is not possible to distinguish whether there were no sales or whether the data could not be obtained." : "売上がなかったのか、取得できなかったのかを区別できない。"}
          good={
            <Mock label={__previewLocale === "en" ? "Example showing sales that could not be retrieved as \"Unable to retrieve\" with an error in the field" : "取得できなかった売上を「取得できません」と示し、領域のエラーを添えた例"}>
              <p className="text-ui text-muted-foreground">{__previewLocale === "en" ? "This month's sales" : "今月の売上"}</p>
              <p className="mt-2 text-heading text-muted-foreground">{__previewLocale === "en" ? "Unable to retrieve" : "取得できません"}</p>
            </Mock>
          }
          goodNote={__previewLocale === "en" ? "Values that cannot be obtained are indicated in text. Use 0 only for actual zeros." : "取得できない値は、文字で示す。0 は実際の 0 だけに使う。"}
        />
        <Compare
          bad={
            <Mock label={__previewLocale === "en" ? "Example of displaying 50 lines of Skeleton on any screen" : "どの画面でも 50 行の Skeleton を表示する例"}>
              {Array.from({ length: 7 }, (_, i) => (
                <div key={i} className="h-2 rounded-full bg-border" />
              ))}
              <p className="text-caption text-muted-foreground">{__previewLocale === "en" ? "…(50 lines)" : "…（50 行）"}</p>
            </Mock>
          }
          badNote={__previewLocale === "en" ? "The actual display and height do not match, and the area shrinks significantly after loading." : "実際の表示と高さが合わず、読み込みの後に領域が大きく縮む。"}
          good={
            <Mock label={__previewLocale === "en" ? "Example of displaying a number of Skeletons that matches the page size" : "ページサイズに合わせた数の Skeleton を表示する例"}>
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="h-2 rounded-full bg-border" />
              ))}
            </Mock>
          }
          goodNote={__previewLocale === "en" ? "Maintain the height before and after loading to match the number of rows to be displayed (page size)." : "表示予定の行数（ページサイズ）に合わせ、読み込みの前後で高さを保つ。"}
        />
      </Section>
    </article>
  )
}
