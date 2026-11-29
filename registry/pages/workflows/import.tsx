"use client"

import * as React from "react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldItem, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { FileUploadDropzone, FileUploadItem, FileUploadList } from "@/components/ui/file-upload"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AccessState } from "@/patterns/access-state"
import { DataRegionError } from "@/patterns/data-states"
import { escapeCsvCell, exportFileName } from "@/patterns/export"
import { FormActions } from "@/patterns/form-layout"
import {
  createImportColumns,
  reconcileImportResult,
  useColumnMapping,
  type ImportField,
  type ImportIntegrity,
  type ImportResult,
  type ImportRowOutcome,
} from "@/patterns/import-mapping"
import { ColumnMappingList, ImportIssueTable, ImportResultSummary, ImportValidationSummary, type ImportFilter, type ImportIssue, type ImportOutcome } from "@/patterns/import-review"
import { JobStatusItem, JobStatusList } from "@/patterns/job-status"
import { PageHeader, PageHeaderContent, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { useStepFlow, type StepDefinition } from "@/patterns/step-flow"
import { Stepper } from "@/patterns/stepper"
import { displayJobState, isJobActive, type JobProgress, type JobState } from "@/patterns/system-status"
import { TableScrollArea } from "@/patterns/table-scroll-area"
import { useUnsavedChanges } from "@/patterns/unsaved-changes"

// Flow Design Pages：Import（Workflows）
// ファイルの選択 → 項目の対応付け → データの検証 → 内容の確認（ここで取り込む）→ 処理の結果。
// 定義と判断基準は docs/web/pages/import.md を参照。
//
// この Page が持つもの
// - 手順（useStepFlow）、列の対応付け（useColumnMapping）、検証の結果と対応付けのキーの組、重複と部分登録の方式、
//   取り込みの対象の固定（検証した行だけを送る）、結果の照合（reconcileImportResult）、未保存の変更の確認。
// - ファイルを替えたら、前のファイルの対応付けと検証の結果を使わない。対応付けを変えたら、検証をやり直す。
//   遅れて届いた古い読み込みと検証の応答は使わない。
// - 取り込みの開始、失敗した行の再処理は、1 回の操作で 1 回だけ送る。例外は結果が不明として扱い、照会が終わるまで送り直さない。
// - 結果が不明な行は再処理しない（状態の確認を促す）。確定した失敗のうち、サーバーが再試行できるとした行だけを再処理する。
// - キャンセルの要求は、停止の確認ではない（サーバーが停止を確かめるまで「キャンセルを要求しました」）。
//
// この Page が持たないもの（製品の責務。props で受け取る）
// - ファイルの解析（readFile）、行の検証の規則（validate）、取り込みの API と冪等キー、ジョブの状態の取得と更新の知らせ、
//   結果の照会、ファイルの保存（onDownload）、画面の移動。ルーターに依存しない。

export type ImportSource = {
  /** 見出しの行 */
  headers: string[]
  /** データの行。row は元のファイルの行番号（見出しの行を 1 とする） */
  rows: { row: number; cells: string[] }[]
}

/** 対応付けの後の 1 行（登録先の項目の ID と値） */
export type ImportRowValues = { row: number; values: Record<string, string> }

export type ImportRowCheck = {
  row: number
  /** valid：登録できる。review：確認が必要（登録済みの顧客との重複）。error：登録できない */
  state: "valid" | "review" | "error"
  issues: { field: string; level: "error" | "warning"; message: string; fix?: string }[]
}

export type ImportDuplicates = "skip" | "overwrite"
export type ImportMode = "partial" | "atomic"

export type ImportStartInput = { rows: ImportRowValues[]; duplicates: ImportDuplicates; mode: ImportMode; fileName: string }

/** 開始と再処理の結果。例外を投げた場合は、結果が不明として扱う（ジョブが作られたかは、照会で確かめる） */
export type ImportStartResult = { status: "started"; jobId: string } | { status: "rejected"; message: string }

/**
 * 結果が不明の開始と再処理の照会。例外を投げた場合は、結果が不明のまま。
 * started の jobId が null：始まっていたが、現在の権限では、そのジョブを示せない（もう一度は始めさせない）
 */
export type ImportStartCheck = { state: "started"; jobId: string | null } | { state: "not-started" } | { state: "rejected"; message: string }

/** readFile と validate が、利用者に示す理由を伝える例外（それ以外の例外は、決まった文を示す） */
export class ImportFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ImportFileError"
  }
}

/** 取り込みのジョブ（サーバーの応答。照合は Page が行う） */
export type ImportJob = {
  id: string
  name: string
  state: JobState
  /** 実際の進捗。わからない場合は null */
  progress: JobProgress | null
  /** 処理の対象の件数 */
  total: number
  /** 処理を終えた行の件数 */
  done: number
  /** 処理が終わった後の件数。サーバーが返した値のまま（欠けた件数を 0 にしない） */
  counts: Partial<Record<ImportRowOutcome, number>> | null
  /** 行ごとの結果（処理した行だけ）。返さない API では null */
  rows: { row: number; outcome: ImportRowOutcome; reason?: string; retryable?: boolean }[] | null
  /** 確定した失敗のうち、再試行できる行の件数 */
  retryableRows: number
  /** 補足（開始した人、時刻など） */
  description?: string
}

export type ImportJobLoad =
  | { status: "loading" }
  | { status: "ready"; job: ImportJob }
  | { status: "not-found" }
  | { status: "error"; onRetry: () => void }

export type ImportAccess =
  | { status: "checking" }
  | { status: "error"; onRetry: () => void }
  | { status: "forbidden"; description?: string }
  /** restriction：取り込みの開始と再処理を止める理由。overwriteRestriction：上書きを選べない理由（権限がない） */
  | { status: "granted"; restriction: string | null; overwriteRestriction: string | null }

/** 結果が不明な行の状態の確認の結果。unknownRows：まだ確かめられない行 */
export type ImportStatusCheck = { unknownRows: number[] }

export type ImportPageProps = {
  title?: string
  access: ImportAccess
  /** 表示するジョブ（URL などで示されたジョブ）。null は、取り込みを始めていない */
  jobId: string | null
  /** jobId のジョブの状態（製品が取得し、更新の知らせで取得し直す） */
  job: ImportJobLoad | null
  fields: readonly ImportField[]
  /** ファイルの選択 */
  accept: string
  maxBytes: number
  fileDescription: string
  /** 見本のファイル（模擬のデータ） */
  sample?: { label: string; create: () => File }
  readFile: (file: File, signal: AbortSignal) => Promise<ImportSource>
  validate: (rows: ImportRowValues[], signal: AbortSignal) => Promise<ImportRowCheck[]>
  onStart: (input: ImportStartInput) => Promise<ImportStartResult>
  onRetryFailed: (jobId: string) => Promise<ImportStartResult>
  /** 結果が不明の開始と再処理の照会（直前の要求） */
  onCheckStart: () => Promise<ImportStartCheck>
  /** ジョブを始めた後に呼ぶ（製品が、表示するジョブを jobId にする） */
  onStarted: (jobId: string) => void
  /** キャンセルの要求。例外は、要求が届いたかわからない */
  onCancelJob?: (jobId: string) => Promise<{ status: "requested" } | { status: "rejected"; message: string }>
  /** 結果が不明な行の状態を、現在の認可で確かめ直す */
  onCheckStatus: (jobId: string) => Promise<ImportStatusCheck>
  /** ファイルを保存する（CSV の文字列。製品が BOM 付きの UTF-8 で保存する） */
  onDownload: (file: { name: string; text: string }) => void
  /** ファイル名の日時に使う、現在の時刻 */
  now: () => Date
  /** 取り込みをやめる（前の画面へ戻る） */
  onCancel: () => void
  /** 新しい取り込みを始める（別のファイル） */
  onStartOver: () => void
  /** 取り込んだ一覧へ移る */
  onOpenList: () => void
  idPrefix?: string
}

type StepId = "file" | "mapping" | "validate" | "confirm" | "result"
const steps: StepDefinition<StepId>[] = [
  { id: "file", label: "ファイルの選択" },
  { id: "mapping", label: "項目の対応付け" },
  { id: "validate", label: "データの検証" },
  { id: "confirm", label: "内容の確認" },
  { id: "result", label: "処理の結果" },
]

const fmt = (n: number) => n.toLocaleString("ja-JP")
const PREVIEW_ROWS = 20

function ImportPage({ title = "顧客の取り込み", access, idPrefix = "import", ...rest }: ImportPageProps) {
  const granted = access.status === "granted"
  return (
    <PageLayout width="standard" data-testid={idPrefix}>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{title}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      {access.status === "checking" && <Loading label="権限を確認しています" />}
      {access.status === "error" && <DataRegionError title="権限を確認できませんでした" onRetry={access.onRetry} data-testid={`${idPrefix}-access-error`} />}
      {access.status === "forbidden" && (
        <AccessState
          kind="forbidden"
          headingLevel={2}
          title="顧客を取り込む権限がありません"
          description={access.description ?? "必要な場合は、組織の管理者に権限を依頼してください。"}
          actions={
            <Button variant="secondary" onClick={rest.onCancel}>
              戻る
            </Button>
          }
          data-testid={`${idPrefix}-forbidden`}
        />
      )}
      {/* 認可の確認と権限の喪失の間は隠すだけにし、入力を捨てない（別の利用者と組織では、製品が画面ごと作り直す） */}
      {access.status !== "checking" && (
        <div hidden={!granted} className={granted ? undefined : "hidden"}>
          <ImportFlow {...rest} idPrefix={idPrefix} restriction={granted ? access.restriction : "権限を確認できていないため、取り込めません"} overwriteRestriction={granted ? access.overwriteRestriction : null} />
        </div>
      )}
    </PageLayout>
  )
}

function Loading({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <p role="status" className="sr-only">
        {label}
      </p>
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  )
}

type FlowProps = Omit<ImportPageProps, "title" | "access" | "idPrefix"> & { idPrefix: string; restriction: string | null; overwriteRestriction: string | null }

type FileState = { file: File; key: string; status: "processing" | "done" | "error"; error?: string }
type Parsed = { key: string; source: ImportSource }
type Validation = { key: string; checks: ImportRowCheck[] }
/** この画面で始めた処理。targets：送った行（元のファイルの行番号）。結果の照合に使う */
type Run = { jobId: string; kind: "import" | "retry"; targets: number[] }
/** 送った開始と再処理の状態 */
type Pending = { kind: "import" | "retry"; targets: number[]; status: "sending" | "unknown" | "checking" }

let fileSeq = 0

function ImportFlow(props: FlowProps) {
  const { jobId } = props
  const [runs, setRuns] = React.useState<Run[]>([])
  const run = jobId ? runs.find((r) => r.jobId === jobId) : undefined
  // この画面で始めていないジョブ（通知や一覧から、ジョブを示して開いた）は、結果だけを示す
  if (jobId && !run) return <StandaloneResult {...props} jobId={jobId} />
  return <ImportWizard {...props} runs={runs} setRuns={setRuns} />
}

function ImportWizard({
  idPrefix,
  jobId,
  job,
  fields,
  accept,
  maxBytes,
  fileDescription,
  sample,
  readFile,
  validate,
  onStart,
  onRetryFailed,
  onCheckStart,
  onStarted,
  onCancelJob,
  onCheckStatus,
  onDownload,
  now,
  onCancel,
  onStartOver,
  onOpenList,
  restriction,
  overwriteRestriction,
  runs,
  setRuns,
}: FlowProps & { runs: Run[]; setRuns: React.Dispatch<React.SetStateAction<Run[]>> }) {
  const [file, setFile] = React.useState<FileState | null>(null)
  const [rejection, setRejection] = React.useState<string | null>(null)
  const [parsed, setParsed] = React.useState<Parsed | null>(null)
  const sourceKey = parsed && file && parsed.key === file.key ? parsed.key : null
  const source = sourceKey ? parsed!.source : null
  const columns = React.useMemo(() => (source ? createImportColumns(source.headers, source.rows.map((r) => r.cells)) : []), [source])
  const mapping = useColumnMapping({ sourceKey, columns, fields })

  // 検証の結果は、対応付けの状態のキーと組で持つ（ファイル、列と項目の構成、対応付けが変わったら使わない）
  const [validation, setValidation] = React.useState<Validation | null>(null)
  const [validating, setValidating] = React.useState<string | null>(null)
  const [validationError, setValidationError] = React.useState<string | null>(null)
  const current_ = validation?.key === mapping.key ? validation : null
  const [filter, setFilter] = React.useState<ImportFilter>("all")
  const [duplicates, setDuplicates] = React.useState<ImportDuplicates>("skip")
  const [mode, setMode] = React.useState<ImportMode>("partial")
  const [pending, setPending] = React.useState<Pending | null>(null)
  const [startMessage, setStartMessage] = React.useState<{ tone: "status" | "alert"; text: string } | null>(null)
  // 照会で、始まっていたが現在の権限ではジョブを示せないとわかった。もう一度は始めさせない
  const [lost, setLost] = React.useState(false)

  const started = runs.length > 0 || lost
  const isComplete = (id: StepId) => {
    switch (id) {
      case "file":
        return sourceKey !== null && (source?.rows.length ?? 0) > 0
      case "mapping":
        return mapping.isComplete
      case "validate":
        return current_ !== null
      case "confirm":
        return started
      case "result":
        return false
    }
  }
  const flow = useStepFlow<StepId>({ steps, isComplete })
  const current = flow.current ?? "file"

  // 取り込みを始めた後に、結果の手順へ進む。完了の判定は、結果を反映した後の描画で行う
  const advanceTo = React.useRef<StepId | null>(null)
  React.useEffect(() => {
    if (advanceTo.current && advanceTo.current === current && isComplete(current)) {
      advanceTo.current = null
      flow.next()
    }
  })

  // 取り込みを始めるまでは、選んだファイルと対応付けを、移動の前に確かめる。始めた後は、処理がサーバーで続くため確かめない
  useUnsavedChanges({ dirty: file !== null && !started, saving: pending?.status === "sending", unknown: pending?.status === "unknown", label: "顧客の取り込み" })

  // ---------------------------------------------------------------- ファイル
  const readController = React.useRef<AbortController | null>(null)
  const choose = (f: File) => {
    setRejection(null)
    setValidation(null)
    setValidationError(null)
    readController.current?.abort()
    const controller = new AbortController()
    readController.current = controller
    const key = `${f.name}:${f.size}:${f.lastModified}:${++fileSeq}`
    setFile({ file: f, key, status: "processing" })
    // 新しいファイル：前のファイルの解析、対応付け、検証は、キーが変わるため使われない。遅れて届いた前の解析は捨てる
    readFile(f, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return
        if (result.headers.length === 0 || result.rows.length === 0) {
          setFile((cur) => (cur?.key === key ? { ...cur, status: "error", error: "データの行が見つかりませんでした。1 行目に見出し、2 行目からデータがあるファイルを選んでください" } : cur))
          return
        }
        setParsed({ key, source: result })
        setFile((cur) => (cur?.key === key ? { ...cur, status: "done" } : cur))
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        const message = error instanceof ImportFileError ? error.message : "ファイルを読み込めませんでした。CSV の形式を確かめてください"
        setFile((cur) => (cur?.key === key ? { ...cur, status: "error", error: message } : cur))
      }
    )
  }
  const removeFile = () => {
    readController.current?.abort()
    setFile(null)
    setParsed(null)
    setValidation(null)
  }

  // ---------------------------------------------------------------- 検証
  const validateController = React.useRef<AbortController | null>(null)
  const mappedRows = React.useCallback((): ImportRowValues[] => {
    if (!source) return []
    const pairs = Object.entries(mapping.mapping).filter((e): e is [string, string] => e[1] !== null)
    const indexOf = new Map(columns.map((c) => [c.key, c.index]))
    return source.rows.map((r) => ({ row: r.row, values: Object.fromEntries(pairs.map(([col, field]) => [field, (r.cells[indexOf.get(col)!] ?? "").trim()])) }))
  }, [source, mapping.mapping, columns])

  const runValidation = React.useCallback(() => {
    if (!sourceKey || !mapping.isComplete) return
    validateController.current?.abort()
    const controller = new AbortController()
    validateController.current = controller
    const key = mapping.key
    setValidating(key)
    setValidationError(null)
    validate(mappedRows(), controller.signal).then(
      (checks) => {
        // 対応付けを変えた後に届いた、前の対応付けの応答は使わない
        if (controller.signal.aborted) return
        setValidation({ key, checks })
        setFilter(checks.some((c) => c.state === "error") ? "error" : "all")
        setValidating(null)
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        setValidationError(error instanceof ImportFileError ? error.message : "データを検証できませんでした。時間をおいて、もう一度お試しください。")
        setValidating(null)
      }
    )
  }, [sourceKey, mapping.isComplete, mapping.key, validate, mappedRows])

  // データの検証の手順に入ったら、検証する（対応付けを変えて戻った場合も、やり直す）
  React.useEffect(() => {
    if (current === "validate" && !current_ && validating !== mapping.key && !validationError) runValidation()
  }, [current, current_, validating, mapping.key, validationError, runValidation])
  React.useEffect(() => () => validateController.current?.abort(), [])
  // 対応付けを変えたら、前の対応付けの検証を待たない（遅れて届いた応答は、キーが一致しないため使わない）
  React.useEffect(() => {
    if (validating !== null && validating !== mapping.key) {
      validateController.current?.abort()
      setValidating(null)
    }
  }, [validating, mapping.key])

  const checks = current_?.checks ?? []
  const counts = { valid: 0, review: 0, error: 0 }
  for (const c of checks) counts[c.state] += 1
  // 処理の対象：エラーではない行（登録しない重複を含む）。検証した行を、そのまま送る（対象を後から広げない）
  const targetRows = React.useMemo(() => {
    if (!current_) return []
    const ok = new Set(current_.checks.filter((c) => c.state !== "error").map((c) => c.row))
    return mappedRows().filter((r) => ok.has(r.row))
  }, [current_, mappedRows])
  const blockedByErrors = mode === "atomic" && counts.error > 0
  const overwrite = duplicates === "overwrite" && !overwriteRestriction

  // ---------------------------------------------------------------- 開始、再処理、照会
  const send = async (kind: "import" | "retry", targets: number[], request: () => Promise<ImportStartResult>) => {
    setPending({ kind, targets, status: "sending" })
    setStartMessage(null)
    let result: ImportStartResult
    try {
      result = await request()
    } catch {
      // 応答が届かなかった：ジョブが作られた可能性がある。照会するまで送り直さない
      setPending({ kind, targets, status: "unknown" })
      return
    }
    setPending(null)
    if (result.status === "rejected") {
      setStartMessage({ tone: "alert", text: result.message })
      return
    }
    accept_(kind, targets, result.jobId)
  }
  const accept_ = (kind: "import" | "retry", targets: number[], id: string | null) => {
    if (id === null) {
      setLost(true)
      setStartMessage({ tone: "alert", text: `${kind === "import" ? "取り込み" : "再処理"}は始まっていました。現在の権限では、処理の状態を表示できません。` })
      return
    }
    setRuns((list) => (list.some((r) => r.jobId === id) ? list : [...list, { jobId: id, kind, targets }]))
    if (kind === "import") advanceTo.current = "confirm"
    onStarted(id)
  }

  const start = () => {
    if (pending || started || blockedByErrors || !current_ || restriction || targetRows.length === 0) return
    const rows = targetRows
    void send("import", rows.map((r) => r.row), () => onStart({ rows, duplicates: overwrite ? "overwrite" : "skip", mode, fileName: file!.file.name }))
  }
  const retry = (source: ImportJob, rowsToRetry: number[]) => {
    if (pending || restriction) return
    void send("retry", rowsToRetry, () => onRetryFailed(source.id))
  }
  const checkStart = async () => {
    if (!pending || pending.status !== "unknown") return
    const target = pending
    setPending({ ...target, status: "checking" })
    try {
      const r = await onCheckStart()
      if (r.state === "started") {
        setPending(null)
        accept_(target.kind, target.targets, r.jobId)
      } else if (r.state === "not-started") {
        setPending(null)
        setStartMessage({ tone: "status", text: target.kind === "import" ? "取り込みは始まっていませんでした。もう一度取り込めます。" : "再処理は始まっていませんでした。もう一度再処理できます。" })
      } else {
        setPending(null)
        setStartMessage({ tone: "alert", text: r.message || "取り込みは始まっていませんでした。" })
      }
    } catch {
      setPending({ ...target, status: "unknown" })
      setStartMessage({ tone: "alert", text: "確認できませんでした。時間をおいて、もう一度確認してください。" })
    }
  }

  // ---------------------------------------------------------------- ファイルの保存
  const downloadIssues = () => {
    const issues = issueList(checks, fields)
    const lines = ["行,状態,項目,原因,直し方", ...issues.map((i) => [i.row, i.state === "error" ? "エラー" : "確認が必要", i.field, i.message, i.fix ?? ""].map((v) => escapeCsvCell(v)).join(","))]
    onDownload({ name: exportFileName({ kind: "顧客の取り込み", scope: "エラーと要確認", date: now(), extension: "csv" }), text: lines.join("\r\n") })
  }
  const downloadTemplate = () => onDownload({ name: "顧客の取り込み_テンプレート.csv", text: `${fields.map((f) => escapeCsvCell(f.label)).join(",")}\r\n` })

  const issues = issueList(checks, fields).filter((i) => filter === "all" || i.state === filter)
  const latestRun = runs.at(-1)
  const busy = pending !== null

  return (
    <div className="flex min-w-0 flex-col gap-8" data-step={current}>
      <Stepper
        items={flow.items}
        total={flow.total}
        currentLabel="hidden"
        // 取り込みを始めた後は、前の手順へ移れない（取り込みは取り消せない）
        onSelect={started || busy ? undefined : (sid) => flow.goTo(sid)}
        aria-label="取り込みの手順"
        data-testid={`${idPrefix}-stepper`}
      />
      <h2 ref={flow.headingRef} tabIndex={-1} className="text-section outline-none" data-testid={`${idPrefix}-heading`}>
        {steps.find((s) => s.id === current)?.label}
      </h2>

      {current === "file" && (
        <div className="flex flex-col gap-6">
          <FileUploadDropzone
            accept={accept}
            maxSize={maxBytes}
            title="CSV ファイルをドロップ"
            description={fileDescription}
            onFilesSelected={({ accepted, rejected }) => {
              if (accepted[0]) choose(accepted[0])
              else if (rejected[0]) setRejection(rejected[0].errors.map((e) => e.message).join("。"))
            }}
            disabled={file?.status === "processing"}
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={downloadTemplate} data-testid={`${idPrefix}-template`}>
              テンプレートをダウンロード
            </Button>
            {sample && (
              <Button variant="ghost" size="sm" onClick={() => choose(sample.create())} data-testid={`${idPrefix}-sample`}>
                {sample.label}
              </Button>
            )}
          </div>
          {rejection && (
            <Alert variant="destructive" role="alert">
              <AlertTitle>このファイルは選べません</AlertTitle>
              <AlertDescription>{rejection}</AlertDescription>
            </Alert>
          )}
          {file && (
            <FileUploadList>
              <FileUploadItem
                name={file.file.name}
                size={file.file.size}
                type={file.file.type}
                status={file.status}
                error={file.error}
                statusLabel={file.status === "processing" ? "読み込んでいます" : file.status === "done" ? `${fmt(source?.rows.length ?? 0)}行を読み込みました` : undefined}
                onRemove={removeFile}
                data-testid={`${idPrefix}-file`}
              />
            </FileUploadList>
          )}
        </div>
      )}

      {current === "mapping" && (
        <div className="flex flex-col gap-6">
          <p className="text-ui text-muted-foreground">値の例は先頭の 3 行で、ファイル全体の検証の結果ではありません。</p>
          <ColumnMappingList columns={columns} fields={fields} mapping={mapping.mapping} issues={mapping.issues} ambiguous={mapping.ambiguous} isAuto={mapping.isAuto} onChange={mapping.setColumn} />
        </div>
      )}

      {current === "validate" && (
        <div className="flex flex-col gap-8">
          {validationError ? (
            <DataRegionError title={validationError} onRetry={() => { setValidationError(null) }} retryLabel="もう一度検証" data-testid={`${idPrefix}-validate-error`} />
          ) : !current_ ? (
            <div className="flex flex-col gap-3" aria-busy="true" data-testid={`${idPrefix}-validating`}>
              <p role="status" className="text-ui text-muted-foreground">
                {fmt(source?.rows.length ?? 0)}行を検証しています
              </p>
              <Skeleton className="h-16 w-full" />
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-4">
                <ImportValidationSummary counts={counts} filter={filter} onFilterChange={setFilter} />
                {issues.length > 0 ? (
                  <>
                    <TableScrollArea>
                      <ImportIssueTable issues={issues.slice(0, PREVIEW_ROWS)} caption="確認が必要な行とエラーの行" />
                    </TableScrollArea>
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <p className="text-ui text-muted-foreground" data-testid={`${idPrefix}-issue-range`}>
                        {issues.length > PREVIEW_ROWS ? `先頭の ${PREVIEW_ROWS} 件を表示しています（全 ${fmt(issues.length)} 件）` : `${fmt(issues.length)} 件をすべて表示しています`}
                      </p>
                      <Button variant="secondary" size="sm" onClick={downloadIssues} data-testid={`${idPrefix}-download-issues`}>
                        エラーと要確認の行をダウンロード
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="text-ui text-muted-foreground">{filter === "all" ? "確認が必要な行とエラーの行はありません。" : "この条件に当たる行はありません。"}</p>
                )}
              </div>
              <div className="flex flex-col gap-6">
                <Field>
                  <FieldSet render={<RadioGroup value={overwrite ? "overwrite" : "skip"} onValueChange={(v) => setDuplicates(v as ImportDuplicates)} />}>
                    <FieldLegend variant="label">登録済みの顧客と会社名が同じ行</FieldLegend>
                    <div className="flex flex-col gap-1">
                      <FieldItem>
                        <RadioGroupItem value="skip" data-testid={`${idPrefix}-duplicates-skip`} />
                        <FieldLabel>登録しない（登録済みの顧客を変えない）</FieldLabel>
                      </FieldItem>
                      <FieldItem>
                        <RadioGroupItem value="overwrite" disabled={!!overwriteRestriction} data-testid={`${idPrefix}-duplicates-overwrite`} />
                        <FieldLabel>登録済みの顧客を更新する</FieldLabel>
                      </FieldItem>
                    </div>
                  </FieldSet>
                  <FieldDescription>{overwriteRestriction ?? "更新する場合、ファイルの空欄の項目は、登録済みの値を残します"}</FieldDescription>
                </Field>
                <Field>
                  <FieldSet render={<RadioGroup value={mode} onValueChange={(v) => setMode(v as ImportMode)} />}>
                    <FieldLegend variant="label">エラーの行がある場合</FieldLegend>
                    <div className="flex flex-col gap-1">
                      <FieldItem>
                        <RadioGroupItem value="partial" data-testid={`${idPrefix}-mode-partial`} />
                        <FieldLabel>正常な行だけを取り込む</FieldLabel>
                      </FieldItem>
                      <FieldItem>
                        <RadioGroupItem value="atomic" data-testid={`${idPrefix}-mode-atomic`} />
                        <FieldLabel>すべての行が正常な場合だけ取り込む</FieldLabel>
                      </FieldItem>
                    </div>
                  </FieldSet>
                  <FieldDescription>「すべての行が正常な場合だけ取り込む」では、1 行でも登録できない場合に、どの行も登録しません</FieldDescription>
                </Field>
              </div>
            </>
          )}
        </div>
      )}

      {current === "confirm" && current_ && (
        <div className="flex flex-col gap-6" data-testid={`${idPrefix}-confirm`}>
          <dl className="grid gap-x-6 gap-y-2 text-ui sm:grid-cols-[14rem_minmax(0,1fr)]">
            <dt className="text-muted-foreground">ファイル</dt>
            <dd className="[overflow-wrap:anywhere]">{file?.file.name}</dd>
            <dt className="text-muted-foreground">新規に登録</dt>
            <dd className="tabular-nums" data-testid={`${idPrefix}-count-create`}>
              {fmt(counts.valid)}件
            </dd>
            <dt className="text-muted-foreground">{overwrite ? "登録済みの顧客を更新" : "登録しない（重複）"}</dt>
            <dd className="tabular-nums" data-testid={`${idPrefix}-count-duplicate`}>
              {fmt(counts.review)}件{overwrite && counts.review > 0 ? "（空欄の項目は、登録済みの値を残す）" : ""}
            </dd>
            <dt className="text-muted-foreground">取り込まない（エラー）</dt>
            <dd className="tabular-nums" data-testid={`${idPrefix}-count-error`}>
              {fmt(counts.error)}件
            </dd>
            <dt className="text-muted-foreground">処理の対象{!overwrite && counts.review > 0 ? "（登録しない重複を含む）" : ""}</dt>
            <dd className="tabular-nums" data-testid={`${idPrefix}-count-target`}>
              {fmt(targetRows.length)}件
            </dd>
            <dt className="text-muted-foreground">エラーの行がある場合</dt>
            <dd>{mode === "atomic" ? "すべての行が正常な場合だけ取り込む" : "正常な行だけを取り込む"}</dd>
          </dl>
          {blockedByErrors && (
            <Alert variant="warning" role="alert" data-testid={`${idPrefix}-blocked`}>
              <AlertTitle>エラーの行があるため取り込めません</AlertTitle>
              <AlertDescription>「すべての行が正常な場合だけ取り込む」を選んでいます。ファイルを直して選び直すか、データの検証で方式を変えてください。</AlertDescription>
            </Alert>
          )}
          <PendingNotice pending={pending} message={startMessage} onCheck={() => void checkStart()} idPrefix={idPrefix} />
          {lost && (
            <div>
              <Button variant="secondary" onClick={onStartOver} data-testid={`${idPrefix}-start-over`}>
                別のファイルを取り込む
              </Button>
            </div>
          )}
        </div>
      )}

      {current === "result" && latestRun && (
        <ResultView
          idPrefix={idPrefix}
          runs={runs}
          shownJobId={jobId}
          job={job}
          source={source}
          pending={pending}
          message={startMessage}
          restriction={restriction}
          onRetry={retry}
          onCheckStart={() => void checkStart()}
          onCancelJob={onCancelJob}
          onCheckStatus={onCheckStatus}
          onDownload={onDownload}
          now={now}
          onStartOver={onStartOver}
          onOpenList={onOpenList}
        />
      )}

      {current !== "result" && (
        <FormActions
          notice={
            <div id={`${idPrefix}-notice`} data-testid={`${idPrefix}-notice`} className="flex flex-col gap-1 text-ui text-muted-foreground empty:hidden">
              {current === "mapping" && mapping.issues.missingRequired.length > 0 && <p>必須の項目{mapping.issues.missingRequired.map((f) => `「${f.label}」`).join("")}に、列を対応付けてください</p>}
              {current === "mapping" && mapping.issues.duplicates.length > 0 && <p>{mapping.issues.duplicates.map((d) => `「${d.field.label}」`).join("")}に複数の列を対応付けています。1 つにしてください</p>}
              {current === "mapping" && mapping.ambiguous.length > 0 && <p>見出しから登録先を決められない列が {mapping.ambiguous.length} つあります。登録先を選ぶか、「取り込まない」を選んでください</p>}
              {current === "confirm" && restriction && <p>{restriction}</p>}
              {current === "confirm" && !restriction && targetRows.length === 0 && <p>取り込める行がありません</p>}
            </div>
          }
        >
          <Button variant="ghost" onClick={onCancel} disabled={busy} data-testid={`${idPrefix}-cancel`}>
            キャンセル
          </Button>
          {!flow.isFirst && (
            <Button variant="secondary" disabled={busy || started} onClick={() => flow.back()} data-testid={`${idPrefix}-back`}>
              戻る
            </Button>
          )}
          {current === "confirm" ? (
            <Button
              onClick={start}
              loading={pending?.status === "sending"}
              disabled={blockedByErrors || targetRows.length === 0 || !!restriction || busy || started}
              focusableWhenDisabled
              aria-describedby={`${idPrefix}-notice`}
              data-testid={`${idPrefix}-run`}
            >
              {runLabel(counts, targetRows.length, overwrite)}
            </Button>
          ) : (
            <Button onClick={() => flow.next()} disabled={!flow.canNext} focusableWhenDisabled aria-describedby={`${idPrefix}-notice`} data-testid={`${idPrefix}-next`}>
              次へ
            </Button>
          )}
        </FormActions>
      )}
    </div>
  )
}

function runLabel(c: { valid: number; review: number; error: number }, targets: number, overwrite: boolean) {
  const registered = overwrite ? targets : c.valid
  const excluded = [c.error > 0 && `エラーの ${fmt(c.error)}件`, !overwrite && c.review > 0 && `重複の ${fmt(c.review)}件`].filter(Boolean).join("と")
  return `${fmt(registered)}件を取り込む${excluded ? `（${excluded}を除く）` : ""}`
}

function issueList(checks: readonly ImportRowCheck[], fields: readonly ImportField[]): ImportIssue[] {
  const label = (id: string) => fields.find((f) => f.id === id)?.label ?? id
  return checks.flatMap((c) =>
    c.state === "valid" ? [] : c.issues.map((i) => ({ row: c.row, state: i.level === "error" ? ("error" as const) : ("review" as const), field: label(i.field), message: i.message, fix: i.fix }))
  )
}

/** 開始と再処理の、結果が不明の状態と、照会の結果 */
function PendingNotice({ pending, message, onCheck, idPrefix }: { pending: Pending | null; message: { tone: "status" | "alert"; text: string } | null; onCheck: () => void; idPrefix: string }) {
  const what = pending?.kind === "retry" ? "再処理" : "取り込み"
  return (
    <>
      {pending && (pending.status === "unknown" || pending.status === "checking") && (
        <Alert variant="warning" role="alert" data-testid={`${idPrefix}-start-unknown`}>
          <AlertTitle className="[word-break:auto-phrase]">{what}を始められたかを確認できていません</AlertTitle>
          <AlertDescription className="[word-break:auto-phrase]">応答を受け取れませんでした。{what}が始まっている場合があります。もう一度始める前に、「確認」で確かめてください。</AlertDescription>
          <AlertAction>
            <Button size="sm" variant="secondary" loading={pending.status === "checking"} onClick={onCheck} data-testid={`${idPrefix}-check-start`}>
              確認
            </Button>
          </AlertAction>
        </Alert>
      )}
      <div className="text-ui empty:hidden">
        {message?.tone === "status" && (
          <p role="status" data-testid={`${idPrefix}-start-status`}>
            {message.text}
          </p>
        )}
        {message?.tone === "alert" && (
          <p role="alert" className="text-destructive" data-testid={`${idPrefix}-start-alert`}>
            {message.text}
          </p>
        )}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- 結果

type Reconciled = { result: ImportResult; integrity: ImportIntegrity; outcome: ImportOutcome; failed: { row: number; reason: string; retryable: boolean }[]; unknownRows: number[] }

/**
 * ジョブの結果を、処理の対象と照合する。targets（この画面で送った行）がわかる場合は、行ごとに照合する。
 * キャンセルしたジョブは、処理した行（done）だけを対象にする（残りの行は処理されていない）
 */
function reconcile(job: ImportJob, targets: number[] | null): Reconciled {
  const cancelled = job.state === "cancelled"
  const raw = { ...(job.counts ?? {}), ...(job.rows ? { rows: job.rows } : {}) }
  const target = cancelled || !targets ? { total: cancelled ? job.done : job.total } : { total: targets.length, rows: targets }
  const r = reconcileImportResult(target, raw)
  const rows = r.rows ?? []
  const byRow = new Map((job.rows ?? []).map((x) => [x.row, x]))
  const failed = (r.rows ? rows.filter((x) => x.outcome === "failed") : (job.rows ?? []).filter((x) => x.outcome === "failed")).map((x) => ({
    row: x.row,
    reason: x.reason ?? "",
    retryable: byRow.get(x.row)?.retryable !== false,
  }))
  const unknownRows = (r.rows ? rows.filter((x) => x.outcome === "unknown") : (job.rows ?? []).filter((x) => x.outcome === "unknown")).map((x) => x.row)
  return { result: r.result, integrity: r.integrity, outcome: r.outcome, failed, unknownRows }
}

type ResultProps = {
  idPrefix: string
  runs: Run[]
  shownJobId: string | null
  job: ImportJobLoad | null
  source: ImportSource | null
  pending: Pending | null
  message: { tone: "status" | "alert"; text: string } | null
  restriction: string | null
  onRetry: (source: ImportJob, rows: number[]) => void
  onCheckStart: () => void
  onCancelJob?: ImportPageProps["onCancelJob"]
  onCheckStatus: ImportPageProps["onCheckStatus"]
  onDownload: ImportPageProps["onDownload"]
  now: () => Date
  onStartOver: () => void
  onOpenList: () => void
}

function ResultView({ idPrefix, runs, shownJobId, job, source, pending, message, restriction, onRetry, onCheckStart, onCancelJob, onCheckStatus, onDownload, now, onStartOver, onOpenList }: ResultProps) {
  const run = runs.find((r) => r.jobId === shownJobId) ?? null
  const index = run ? runs.indexOf(run) : -1
  return (
    <div className="flex flex-col gap-6" data-testid={`${idPrefix}-result`}>
      {index > 0 && <p className="text-ui text-muted-foreground">失敗した行の再処理（{index} 回目）の結果です。</p>}
      {!run || !job || job.status === "loading" ? (
        <Loading label="取り込みの状態を取得しています" />
      ) : job.status === "error" ? (
        <DataRegionError title="取り込みの状態を取得できませんでした" onRetry={job.onRetry} data-testid={`${idPrefix}-job-error`} />
      ) : job.status === "not-found" ? (
        <p className="text-body">この取り込みは見つかりません。</p>
      ) : (
        <JobResult
          idPrefix={idPrefix}
          job={job.job}
          targets={run.targets}
          source={source}
          pending={pending}
          message={message}
          restriction={restriction}
          onRetry={onRetry}
          onCheckStart={onCheckStart}
          onCancelJob={onCancelJob}
          onCheckStatus={onCheckStatus}
          onDownload={onDownload}
          now={now}
          onStartOver={onStartOver}
          onOpenList={onOpenList}
        />
      )}
    </div>
  )
}

/** 通知や一覧から、ジョブを示して開いた場合：結果だけを示す（元のファイルと対応付けは、この画面にない） */
function StandaloneResult(props: FlowProps & { jobId: string }) {
  const { idPrefix, job, restriction } = props
  const [pending, setPending] = React.useState<Pending | null>(null)
  const [message, setMessage] = React.useState<{ tone: "status" | "alert"; text: string } | null>(null)
  const retry = async (source: ImportJob, rows: number[]) => {
    if (pending || restriction) return
    setPending({ kind: "retry", targets: rows, status: "sending" })
    setMessage(null)
    try {
      const r = await props.onRetryFailed(source.id)
      setPending(null)
      if (r.status === "rejected") setMessage({ tone: "alert", text: r.message })
      else props.onStarted(r.jobId)
    } catch {
      setPending({ kind: "retry", targets: rows, status: "unknown" })
    }
  }
  const check = async () => {
    if (!pending || pending.status !== "unknown") return
    const target = pending
    setPending({ ...target, status: "checking" })
    try {
      const r = await props.onCheckStart()
      setPending(null)
      if (r.state === "started") {
        if (r.jobId) props.onStarted(r.jobId)
        else setMessage({ tone: "alert", text: "再処理は始まっていました。現在の権限では、処理の状態を表示できません。" })
      }
      else if (r.state === "not-started") setMessage({ tone: "status", text: "再処理は始まっていませんでした。もう一度再処理できます。" })
      else setMessage({ tone: "alert", text: r.message || "再処理は始まっていませんでした。" })
    } catch {
      setPending({ ...target, status: "unknown" })
      setMessage({ tone: "alert", text: "確認できませんでした。時間をおいて、もう一度確認してください。" })
    }
  }
  return (
    <div className="flex flex-col gap-6" data-testid={`${idPrefix}-standalone`}>
      <h2 className="text-section">取り込みの結果</h2>
      {!job || job.status === "loading" ? (
        <Loading label="取り込みの状態を取得しています" />
      ) : job.status === "error" ? (
        <DataRegionError title="取り込みの状態を取得できませんでした" onRetry={job.onRetry} data-testid={`${idPrefix}-job-error`} />
      ) : job.status === "not-found" ? (
        <div className="flex flex-col items-start gap-4" data-testid={`${idPrefix}-job-not-found`}>
          <p className="text-body">この取り込みは見つかりません。削除されたか、表示する権限がない可能性があります。</p>
          <Button variant="secondary" onClick={props.onStartOver}>
            ファイルを選んで取り込む
          </Button>
        </div>
      ) : (
        <JobResult
          idPrefix={idPrefix}
          job={job.job}
          targets={null}
          source={null}
          pending={pending}
          message={message}
          restriction={restriction}
          onRetry={(s, rows) => void retry(s, rows)}
          onCheckStart={() => void check()}
          onCancelJob={props.onCancelJob}
          onCheckStatus={props.onCheckStatus}
          onDownload={props.onDownload}
          now={props.now}
          onStartOver={props.onStartOver}
          onOpenList={props.onOpenList}
        />
      )}
    </div>
  )
}

function JobResult({
  idPrefix,
  job,
  targets,
  source,
  pending,
  message,
  restriction,
  onRetry,
  onCheckStart,
  onCancelJob,
  onCheckStatus,
  onDownload,
  now,
  onStartOver,
  onOpenList,
}: {
  idPrefix: string
  job: ImportJob
  targets: number[] | null
  source: ImportSource | null
  pending: Pending | null
  message: { tone: "status" | "alert"; text: string } | null
  restriction: string | null
  onRetry: (source: ImportJob, rows: number[]) => void
  onCheckStart: () => void
  onCancelJob?: ImportPageProps["onCancelJob"]
  onCheckStatus: ImportPageProps["onCheckStatus"]
  onDownload: ImportPageProps["onDownload"]
  now: () => Date
  onStartOver: () => void
  onOpenList: () => void
}) {
  // キャンセルの要求を受け付けた後は、サーバーが停止を確かめるまで「キャンセルを要求しました」と示す
  const [cancel, setCancel] = React.useState<{ jobId: string; status: "sending" | "requested" | "unknown"; message?: string } | null>(null)
  const cancelRequested = cancel?.jobId === job.id && cancel.status === "requested"
  const state = displayJobState({ state: job.state, progress: job.progress, counts: job.counts ? { succeeded: (job.counts.created ?? 0) + (job.counts.updated ?? 0) + (job.counts.skipped ?? 0), failed: job.counts.failed ?? 0, total: job.total } : null }, cancelRequested)
  const active = isJobActive(job.state)
  const requestCancel = async () => {
    if (!onCancelJob || cancel?.status === "sending") return
    setCancel({ jobId: job.id, status: "sending" })
    try {
      const r = await onCancelJob(job.id)
      setCancel(r.status === "requested" ? { jobId: job.id, status: "requested" } : { jobId: job.id, status: "unknown", message: r.message })
    } catch {
      setCancel({ jobId: job.id, status: "unknown", message: "キャンセルの要求が届いたかを確認できません。処理の状態を確かめてください。" })
    }
  }

  // 結果が不明な行の状態の確認
  const [statusCheck, setStatusCheck] = React.useState<{ jobId: string; status: "checking" | "done" | "error"; unknownRows?: number[] } | null>(null)
  const checkStatus = async () => {
    if (statusCheck?.status === "checking") return
    setStatusCheck({ jobId: job.id, status: "checking" })
    try {
      const r = await onCheckStatus(job.id)
      setStatusCheck({ jobId: job.id, status: "done", unknownRows: r.unknownRows })
    } catch {
      setStatusCheck({ jobId: job.id, status: "error" })
    }
  }
  const check = statusCheck?.jobId === job.id ? statusCheck : null

  const reconciled = active ? null : reconcile(job, targets)
  const retryable = reconciled ? reconciled.failed.filter((f) => f.retryable).map((f) => f.row) : []
  const allRetryable = reconciled !== null && retryable.length > 0 && retryable.length === reconciled.result.failed
  const busy = pending !== null
  const company = (row: number) => {
    if (!source) return null
    const r = source.rows.find((x) => x.row === row)
    return r ? r.cells : null
  }
  const downloadFailed = () => {
    if (!reconciled) return
    const header = source ? ["行", ...source.headers, "原因"] : ["行", "原因"]
    const lines = [header.map((h) => escapeCsvCell(h)).join(","), ...reconciled.failed.map((f) => [f.row, ...(source ? (company(f.row) ?? source.headers.map(() => "")) : []), f.reason].map((v) => escapeCsvCell(v)).join(","))]
    onDownload({ name: exportFileName({ kind: "顧客の取り込み", scope: "失敗した行", date: now(), extension: "csv" }), text: lines.join("\r\n") })
  }

  return (
    <div className="flex flex-col gap-6" data-job={job.id} data-state={state}>
      {active || job.state === "cancelled" ? (
        // 処理中と、キャンセルの完了。終わった状態への変化は、この一覧の読み上げの領域で 1 回だけ伝える
        // （処理中から完了などへ変わった場合は、下の結果の Alert が伝えるため、読み上げを重ねない）
        <JobStatusList jobs={[{ id: job.id, name: job.name, state }]} label="取り込みの状況" announce={(s) => s === "cancelled"}>
          <JobStatusItem
            name={job.name}
            state={state}
            progress={job.progress}
            unit="行"
            cancelLabel="取り込みをキャンセル"
            description={job.description}
            onCancel={onCancelJob && !cancelRequested && cancel?.status !== "sending" ? () => void requestCancel() : undefined}
            data-testid={`${idPrefix}-job`}
          />
        </JobStatusList>
      ) : (
        <p className="text-ui text-muted-foreground [word-break:auto-phrase]" data-testid={`${idPrefix}-job`}>
          {job.name}
          {job.description ? `（${job.description}）` : ""}
        </p>
      )}
      {cancel?.jobId === job.id && cancel.status === "unknown" && (
        <p role="alert" className="text-ui text-destructive" data-testid={`${idPrefix}-cancel-error`}>
          {cancel.message}
        </p>
      )}
      {job.state === "cancelled" && reconciled && (
        <p className="text-ui [word-break:auto-phrase]" data-testid={`${idPrefix}-cancelled`}>
          処理した {fmt(reconciled.result.total)}行のうち、新規登録 {fmt(reconciled.result.created)}件、更新 {fmt(reconciled.result.updated)}件、スキップ {fmt(reconciled.result.skipped)}件、失敗 {fmt(reconciled.result.failed)}件
          {reconciled.result.unknown > 0 ? `、結果が不明 ${fmt(reconciled.result.unknown)}件` : ""}。キャンセルしたため、残りの {fmt(Math.max(0, job.total - job.done))}行は取り込んでいません。取り込み直すと、登録済みの行は重複として登録しません。
        </p>
      )}
      {reconciled && (
        <>
          {job.state !== "cancelled" && (
            <ImportResultSummary
            result={reconciled.result}
            integrity={reconciled.integrity}
            retrying={busy}
            onRetryFailed={allRetryable && !restriction ? () => onRetry(job, retryable) : undefined}
            onDownloadFailed={reconciled.failed.length > 0 ? downloadFailed : undefined}
            onCheckStatus={() => void checkStatus()}
            />
          )}
          {/* 一部の失敗だけが再試行できる（ほかは、ファイルを直す必要がある）。件数を正確に示す。キャンセルした処理は、結果の Alert がないため、ここに置く */}
          {(!allRetryable || job.state === "cancelled") && retryable.length > 0 && reconciled.outcome !== "unknown" && (
            <div className="flex flex-col items-start gap-2">
              <Button variant="secondary" size="sm" loading={busy} disabled={!!restriction} onClick={() => onRetry(job, retryable)} data-testid={`${idPrefix}-retry-some`}>
                再処理できる {fmt(retryable.length)}件だけを再処理
              </Button>
              {reconciled.result.failed > retryable.length && <p className="text-ui text-muted-foreground">ほかの {fmt(reconciled.result.failed - retryable.length)}件は、ファイルを直して取り込み直してください。</p>}
            </div>
          )}
          {check?.status === "checking" && (
            <p role="status" className="text-ui text-muted-foreground">
              状態を確認しています
            </p>
          )}
          {check?.status === "error" && (
            <p role="alert" className="text-ui text-destructive" data-testid={`${idPrefix}-status-error`}>
              状態を確認できませんでした。時間をおいて、もう一度確認してください。
            </p>
          )}
          {check?.status === "done" && (
            <p role="status" className="text-ui" data-testid={`${idPrefix}-status-result`}>
              {check.unknownRows && check.unknownRows.length > 0
                ? `状態を確認しました。${check.unknownRows.map((r) => `${r} 行目`).join("、")}は、登録されたかを確かめられません。もう一度取り込む前に、顧客の一覧で会社名を検索して確かめてください。`
                : "状態を確認しました。すべての行の結果が確定しています。"}
            </p>
          )}
          {reconciled.failed.length > 0 && (
            <section aria-labelledby={`${idPrefix}-failed-heading`} className="flex flex-col gap-3">
              <h3 id={`${idPrefix}-failed-heading`} className="text-heading">
                取り込めなかった行
              </h3>
              <TableScrollArea>
                <Table density="compact" data-testid={`${idPrefix}-failed`}>
                  <caption className="sr-only">取り込めなかった行と原因</caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="right" className="w-20">
                        行
                      </TableHead>
                      <TableHead>原因</TableHead>
                      <TableHead className="w-36">再処理</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reconciled.failed.map((f) => (
                      <TableRow key={f.row} data-row={f.row}>
                        <TableCell align="right" className="tabular-nums">
                          {f.row}
                        </TableCell>
                        <TableCell className="[word-break:auto-phrase]">{f.reason}</TableCell>
                        <TableCell>{f.retryable ? "できる" : "ファイルを直す"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableScrollArea>
              {source && <p className="text-caption text-muted-foreground">ダウンロードする CSV は BOM 付きの UTF-8 です。Excel で直接開くと、電話番号の先頭の 0 が消えることがあります。</p>}
            </section>
          )}
        </>
      )}
      <PendingNotice pending={pending} message={message} onCheck={onCheckStart} idPrefix={idPrefix} />
      {!active && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={onStartOver} disabled={busy} data-testid={`${idPrefix}-start-over`}>
            別のファイルを取り込む
          </Button>
          {/* 照合の結果で判定する。結果が不明な行がある間は、確認を先に促す */}
          {reconciled && reconciled.outcome !== "unknown" && (
            <Button onClick={onOpenList} disabled={busy} data-testid={`${idPrefix}-open-list`}>
              顧客の一覧へ
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

export { ImportPage }
