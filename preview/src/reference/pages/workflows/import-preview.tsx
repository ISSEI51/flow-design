import { useRef } from "react"

import {
  ImportFileError,
  ImportPage,
  type ImportAccess,
  type ImportJob,
  type ImportJobLoad,
  type ImportRowCheck,
  type ImportRowValues,
  type ImportSource,
  type ImportStartCheck,
  type ImportStartInput,
  type ImportStartResult,
} from "@/pages/workflows/import"
import { decideAccess, restrictionText, useAccess } from "@/patterns/access"
import { useBrowseData } from "@/patterns/browse-data"
import { stableKey } from "@/patterns/form-state"
import { pageText } from "@/pages/workflows/locale"

import {
  createOperationId,
  destination,
  importFields,
  parseCsv,
  permissionById,
  referenceDataScopeKey,
  referenceScopeKey,
  sampleImportCsv,
  sampleImportFileName,
  type ImportFieldId,
  type ImportJobDetail,
  type PermissionId,
  type ReferenceGrants,
  type RequestScope,
} from "../.."
import { ReferencePreview, useAccessSignal, useReferenceSignal, type ReferencePageContext } from "../../adapter"

// Import の個別のプレビュー（#/pages-import）と、Reference Application への接続点。
// Registry の Page（registry/pages/workflows/import.tsx）に、模擬のバックエンドとルーターを対応させる。
// - 認可：imports.run と customers.create（上書きには customers.edit）、契約プランの機能 import。送信の直前に access.latest() で確かめ直す
// - ファイルの解析：共通の基盤の parseCsv（preview/src/reference/csv.ts。入口から import する）。汎用の CSV の解析は加えない。
//   parseCsv は空の行を飛ばすため、同じ規則で、元のファイルの行番号を対応させる（引用符の中の改行は扱わない。parseCsv と同じ）
// - 検証：imports.validate。開始：imports.start（応答はジョブの受け付け）。結果：imports.get（ジョブの更新の知らせで取得し直す）
// - 再処理：imports.retryFailed（行はサーバーが保持している元の入力から決まる）。キャンセル：jobs.cancel（応答は要求の受け付け）
// - 開始した後は、表示するジョブを route の条件 jobId にする（replaceParams。同じ画面のまま、通知からも同じ結果を開ける）
// - ジョブは模擬の時計で進むため、このプレビューは followRealTime で、実時間に合わせて時計を進める

export function ImportPreview({ locale = "ja" }: { locale?: "ja" | "en" }) {
  return (
    <ReferencePreview
      base="pages-import"
      locale={locale}
      initial={destination("workflow.import")}
      followRealTime
      routes={{
        "workflow.import": (context) => context.scope && <ImportScreen {...context} scope={context.scope} locale={locale} />,
      }}
    />
  )
}

const permissionLabel = (p: string) => permissionById.get(p as PermissionId)?.label ?? p
const REQUIRED: PermissionId[] = ["imports.run", "customers.create"]
const MAX_BYTES = 1024 * 1024
const MAX_ROWS = 1000

// Keep row values that trigger duplicate and validation scenarios; localize only sample prose and recognized headers.
const englishSampleImportCsv = sampleImportCsv
  .replace(/^.+/, "name,region,contact,email,phone,owner,note,note")
  .replaceAll("展示会で名刺を交換", "Met at a trade show")
  .replaceAll("紹介", "Referral")
  .replaceAll("資料を送付済み", "Materials sent")
  .replaceAll("既存の顧客と同じ会社名", "Matches an existing customer")
  .replaceAll("メールアドレスの形式が正しくない", "Invalid email address")
  .replaceAll("会社名がない", "Missing company name")
  .replaceAll("2 行目と同じ会社名", "Matches the company name in row 2")

/** 行の検証の問題の直し方（製品の規則。サーバーの code から決める） */
const fixes: Record<string, string> = {
  required: "会社名を入力してください",
  "too-long": "80 文字以内にしてください",
  "unknown-value": "「関東」「近畿」など、地域の名前にしてください",
  format: "name@example.com の形式にしてください",
  "unknown-reference": "組織のメンバーのメールアドレスにするか、空欄にしてください",
  "duplicate-in-file": "同じ会社名の行を 1 つにしてください",
  "duplicate-name": "登録済みの顧客を更新する場合は、下で「登録済みの顧客を更新する」を選んでください",
}

/** parseCsv の結果に、元のファイルの行番号を付ける（parseCsv と同じく、空の行を飛ばす） */
function readCsv(text: string, locale: "ja" | "en" = "ja"): ImportSource {
  const clean = text.replace(/^﻿/, "")
  const lines = clean
    .split(/\r?\n/)
    .map((line, i) => ({ line, number: i + 1 }))
    .filter((x) => x.line.trim() !== "")
  // parseCsv は、引用符の中の改行を扱わない。引用符が閉じていない行があるファイルは、行が分かれて別の値になるため受け付けない
  // （" の数が奇数の行。引用符の中の "" は 2 つで数える）
  const open = lines.find((x) => (x.line.match(/"/g)?.length ?? 0) % 2 === 1)
  if (open) throw new ImportFileError(pageText(locale, `${open.number} 行目の引用符（"）が閉じていません。引用符の中に改行を含むファイルは取り込めません`))
  const { headers, rows } = parseCsv(clean)
  if (rows.length > MAX_ROWS) throw new ImportFileError(pageText(locale, `1 回に取り込める行は ${MAX_ROWS.toLocaleString(locale === "en" ? "en-US" : "ja-JP")} 行までです。ファイルを分けてください`))
  return { headers, rows: rows.map((cells, i) => ({ row: lines[i + 1].number, cells })) }
}

function toJob(detail: ImportJobDetail, locale: "ja" | "en" = "ja"): ImportJob {
  const { job, result, rows, retryableRows, mode } = detail
  const counts = result ? Object.fromEntries(Object.entries(result).filter(([k]) => k !== "total")) : null
  return {
    id: job.id,
    name: pageText(locale, job.title),
    state: job.state,
    progress: job.total > 0 ? { done: job.done, total: job.total } : null,
    total: job.total,
    done: job.done,
    counts,
    rows: rows ? rows.map((r) => ({ row: r.row, outcome: r.outcome, reason: r.reason ? pageText(locale, r.reason) : r.reason, retryable: r.retryable })) : null,
    retryableRows,
    mode: mode ?? undefined,
    description: job.startedByName ? (locale === "en" ? `Started by ${job.startedByName}` : `${job.startedByName}が開始`) : undefined,
  }
}

/** 結果が不明の開始と再処理を照会するために保持する（種類、内容の指紋、operationId） */
type Pending = { kind: "imports.start" | "imports.retry"; key: string; operationId: string }

/** Reference Application（08）からも、この画面をそのまま接続できる（route の描画に渡す） */
export function ImportScreen({ params, backend, router, scope, locale = "ja" }: ReferencePageContext<"workflow.import"> & { scope: RequestScope; locale?: "ja" | "en" }) {
  const scopeKey = referenceScopeKey(scope)
  const accessSignal = useAccessSignal(scope.workspaceId)
  const access = useAccess<string, string, ReferenceGrants>({ scopeKey, revision: accessSignal, fetcher: ({ signal }) => backend.api.access.get(scope, { signal }) })
  const settled = access.grants ? ({ status: "ready", grants: access.grants, error: null } as const) : null
  const decision = settled ? decideAccess(settled, { permissions: REQUIRED, feature: "import" }) : null
  const canEdit = settled ? decideAccess(settled, { permissions: ["customers.edit"] }).allowed : false

  const pageAccess: ImportAccess =
    access.status === "loading"
      ? { status: "checking" }
      : access.status === "error"
        ? { status: "error", onRetry: access.reload }
        : !decision?.allowed
          ? { status: "forbidden", description: decision ? locale === "en" ? `${pageText(locale, restrictionText(decision.reason, { permission: permissionLabel }))} Contact your organization administrator if you need access.` : `${restrictionText(decision.reason, { permission: permissionLabel })}。必要な場合は、組織の管理者に依頼してください。` : undefined }
          : {
              status: "granted",
              restriction: access.status === "ready" ? null : pageText(locale, access.status === "stale" ? "権限を確認できませんでした。確かめ直すと取り込めます" : "権限を確認しています。確認が終わると取り込めます"),
              onRetry: access.status === "stale" ? access.reload : undefined,
              overwriteRestriction: canEdit ? null : pageText(locale, "顧客を編集する権限がないため、登録済みの顧客は更新できません"),
              verified: access.status === "ready",
            }

  // 表示するジョブ。ジョブの更新の知らせで取得し直す（取得したデータのスコープに、認可の版を含める）
  const jobId = params.jobId ?? null
  const jobSignal = useReferenceSignal((e) => e.type === "job" && e.workspaceId === scope.workspaceId)
  const jobData = useBrowseData<{ jobId: string | null; signal: number }, ImportJobDetail | null>({
    query: { jobId, signal: jobSignal },
    queryKey: `${jobId}:${jobSignal}`,
    scopeKey: referenceDataScopeKey({ ...scope, authzRevision: access.grants?.revision ?? "unverified" }),
    enabled: jobId !== null && decision?.allowed === true,
    keepPreviousData: true,
    fetcher: async (q, { signal }) => (q.jobId ? backend.api.imports.get(scope, q.jobId, { signal }) : null),
  })
  // 前のジョブ（再処理の前）の値を、次のジョブとして示さない
  const shown = jobData.data && jobData.data.job.id === jobId ? jobData.data : null
  const job: ImportJobLoad | null =
    jobId === null
      ? null
      : jobData.status === "error" && !shown
        ? { status: "error", onRetry: jobData.reload }
        : shown
          ? { status: "ready", job: toJob(shown, locale) }
          : jobData.status === "ready" && jobData.data === null
            ? { status: "not-found" }
            : { status: "loading" }

  const pending = useRef<Pending | null>(null)
  const operationFor = (kind: Pending["kind"], key: string) => {
    const operationId = pending.current?.kind === kind && pending.current.key === key ? pending.current.operationId : createOperationId()
    pending.current = { kind, key, operationId }
    return operationId
  }
  /** 送信の直前に、最新の認可で確かめる。許可されない場合は、要求を送らない */
  const denied = (permissions: PermissionId[]) => {
    const d = decideAccess(access.latest(), { permissions, feature: "import" })
    return d.allowed ? null : pageText(locale, `${restrictionText(d.reason, { permission: permissionLabel })}。`)
  }

  const validate = async (rows: ImportRowValues[], signal: AbortSignal): Promise<ImportRowCheck[]> => {
    const result = await backend.api.imports.validate(scope, { rows: rows.map((r) => ({ row: r.row, values: r.values as Partial<Record<ImportFieldId, string>> })) }, { signal })
    return result.rows.map((r) => ({ row: r.row, state: r.state, issues: r.issues.map((i) => ({ field: i.field, level: i.level, message: pageText(locale, i.message), fix: fixes[i.code] ? pageText(locale, fixes[i.code]) : undefined })) }))
  }

  const onStart = async (input: ImportStartInput): Promise<ImportStartResult> => {
    const reason = denied(input.duplicates === "overwrite" ? [...REQUIRED, "customers.edit"] : REQUIRED)
    if (reason) return { status: "rejected", message: reason }
    const request = { rows: input.rows.map((r) => ({ row: r.row, values: r.values as Partial<Record<ImportFieldId, string>> })), options: { duplicates: input.duplicates, mode: input.mode, fileName: input.fileName } }
    const operationId = operationFor("imports.start", stableKey(request))
    const result = await backend.api.imports.start(scope, request, { operationId })
    // ここに来るのは、結果が確定した場合だけ（例外は、結果が不明として Page が扱う。operationId は保持したまま）
    pending.current = null
    return result.outcome === "succeeded" ? { status: "started", jobId: result.value.id } : { status: "rejected", message: pageText(locale, result.message) }
  }

  const onRetryFailed = async (sourceJobId: string): Promise<ImportStartResult> => {
    const reason = denied(REQUIRED)
    if (reason) return { status: "rejected", message: reason }
    const operationId = operationFor("imports.retry", sourceJobId)
    const result = await backend.api.imports.retryFailed(scope, { jobId: sourceJobId }, { operationId })
    pending.current = null
    return result.outcome === "succeeded" ? { status: "started", jobId: result.value.id } : { status: "rejected", message: pageText(locale, result.message) }
  }

  const onCheckStart = async (): Promise<ImportStartCheck> => {
    const target = pending.current
    // 照会する要求がない：「始まっていない」と答えない（結果が不明のまま残す）
    if (!target) throw new Error("no pending request")
    const status = await backend.api.operations.status(scope, target.operationId)
    // 届いていない：同じ内容を、同じ operationId で送り直せる（pending を残す）
    if (status.state === "not-found") return { state: "not-started" }
    pending.current = null
    const result = status.result && "outcome" in status.result ? status.result : null
    if (status.state === "rejected") return { state: "rejected", message: result?.outcome === "rejected" ? pageText(locale, result.message) : "" }
    // 処理されていた。現在の権限で、そのときの応答を返せない場合は、ジョブの ID を確かめられない
    return { state: "started", jobId: result?.outcome === "succeeded" ? (result.value as { id: string }).id : null }
  }

  const onCancelJob = async (id: string) => {
    // 送信の直前に、最新の認可で確かめる（キャンセルは、始めた本人か所有者だけ。最終の判断はサーバー）
    const reason = denied(["imports.run"])
    if (reason) return { status: "rejected", message: reason } as const
    const result = await backend.api.jobs.cancel(scope, { jobId: id }, { operationId: createOperationId() })
    return result.outcome === "succeeded" ? ({ status: "requested" } as const) : ({ status: "rejected", message: pageText(locale, result.message) } as const)
  }

  const onCheckStatus = async (id: string) => {
    const detail = await backend.api.imports.get(scope, id)
    if (!detail) throw new Error("not-found")
    // 表示中のジョブも、現在の認可で取得し直す
    jobData.reload()
    return { unknownRows: (detail.rows ?? []).filter((r) => r.outcome === "unknown").map((r) => r.row) }
  }

  const onDownload = ({ name, text }: { name: string; text: string }) => {
    // Excel で開く CSV は、文字化けを防ぐため BOM 付きの UTF-8 にする
    const blob = new Blob(["﻿", text], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = name
    document.body.append(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  return (
    <ImportPage
      locale={locale}
      copy={{
        title: pageText(locale, "顧客の取り込み"),
        recordName: pageText(locale, "顧客"),
        dropTitle: pageText(locale, "CSV ファイルをドロップ"),
        duplicateLegend: pageText(locale, "登録済みの顧客と会社名が同じ行"),
        fileNote: pageText(locale, "Excel で直接開くと、電話番号の先頭の 0 が消えることがあります。"),
      }}
      access={pageAccess}
      jobId={jobId}
      job={job}
      fields={importFields.map((field) => ({ ...field, label: pageText(locale, field.label) }))}
      accept=".csv,text/csv"
      maxBytes={MAX_BYTES}
      fileDescription={pageText(locale, `CSV（UTF-8、BOM 付きも可）、1 MB まで、${MAX_ROWS.toLocaleString(locale === "en" ? "en-US" : "ja-JP")} 行まで。1 行目に見出しを置きます`)}
      sample={{ label: pageText(locale, "見本のファイル（模擬のデータ）を使う"), create: () => new File([locale === "en" ? englishSampleImportCsv : sampleImportCsv], sampleImportFileName, { type: "text/csv", lastModified: backend.clock.now() }) }}
      readFile={async (file) => readCsv(await file.text(), locale)}
      validate={validate}
      onStart={onStart}
      onRetryFailed={onRetryFailed}
      onCheckStart={onCheckStart}
      onStarted={(id) => router.replaceParams(destination("workflow.import", { jobId: id }))}
      onCancelJob={onCancelJob}
      onCheckStatus={onCheckStatus}
      onDownload={onDownload}
      now={() => new Date(backend.clock.now())}
      onCancel={() => router.back(destination("data.list"))}
      onStartOver={() => router.navigate(destination("workflow.import"))}
      onOpenList={() => router.navigate(destination("data.list"))}
    />
  )
}
