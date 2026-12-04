import { useFormsStepperLabels, useFormsText } from "./forms-copy"
import { FormsCsvOutput, isManagedFormsPreview, useFormsCsvOutput } from "./csv-output"
import { useEffect, useMemo, useRef, useState } from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { FileUploadDropzone, FileUploadItem, FileUploadList } from "@/components/ui/file-upload"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { FormActions } from "@/patterns/form-layout"
import { escapeCsvCell, exportFileName } from "@/patterns/export"
import { createImportColumns, isIntegrityComplete, reconcileImportResult, useColumnMapping, type ImportIntegrity, type ImportRowResult } from "@/patterns/import-mapping"
import { ColumnMappingList, ImportIssueTable, ImportResultSummary, ImportValidationSummary, importOutcome, type ImportFilter } from "@/patterns/import-review"
import { useStepFlow, type StepDefinition } from "@/patterns/step-flow"
import { Stepper } from "@/patterns/stepper"
import { useUnsavedChanges } from "@/patterns/unsaved-changes"

import {
  IMPORT_MAX_BYTES,
  importFields,
  parseCsv,
  planCounts,
  checkImportStatus,
  runImport,
  sampleCsv,
  validateRows,
  type DuplicatePolicy,
  type ImportPlanRow,
} from "../../data/forms-workflows/import-data"
import { wait, formsServer } from "../../data/forms-workflows/server"
import { usePreviewLocale } from "../../preview-locale"

// CSV の取り込み（Import & Export の例。製品側のコード）。
// 1 ファイルの選択 → 2 項目の対応付け → 3 データの検証 → 4 内容の確認（ここで取り込む）→ 5 処理の結果。
// - ファイルを選んだだけでは送信しない。「ファイルを読み込む」でアップロードと解析を行う。
// - ファイルを変えたら、前のファイルの対応付け、検証の結果、確認を使わない（sourceKey で無効にする）。
// - 対応付けを変えたら、検証をやり直す（検証の結果は、対応付けのキーと組で持つ）。
// - 実行の前に、新規登録、更新、スキップ、除外の件数を示す。エラーの行を黙って除かない。
// - 正確な進捗がわかる場合だけ、進捗率を示す。結果が不明な行があれば、再実行ではなく状態の確認を促す。

type StepId = "file" | "mapping" | "validate" | "confirm" | "result"
const steps: StepDefinition<StepId>[] = [
  { id: "file", label: "ファイルの選択" },
  { id: "mapping", label: "項目の対応付け" },
  { id: "validate", label: "データの検証" },
  { id: "confirm", label: "内容の確認" },
  { id: "result", label: "処理の結果" },
]

type FileState = { file: File; key: string; status: "selected" | "uploading" | "uploaded" | "processing" | "done" | "error"; progress: number | null; error?: string }

export function downloadText(name: string, text: string, { bom = false }: { bom?: boolean } = {}) {
  // Excel で開く CSV は、文字化けを防ぐため BOM 付きの UTF-8 にする
  const blob = new Blob([bom ? "﻿" : "", text], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

let fileSeq = 0

export function ImportWizard({ idPrefix, onFinished }: { idPrefix: string; onFinished?: () => void }) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const csv = useFormsCsvOutput()
  const managed = isManagedFormsPreview()
  const stepperLabels = useFormsStepperLabels()
  const localizedSteps = steps.map((step) => ({ ...step, label: tr(step.label) }))
  const localizedFields = useMemo(() => importFields.map((field) => ({ ...field, label: tr(field.label), aliases: [...(field.aliases ?? []), field.label] })), [locale])
  const [file, setFile] = useState<FileState | null>(null)
  const [rejection, setRejection] = useState<string | null>(null)
  const [parsed, setParsed] = useState<{ key: string; headers: string[]; rows: string[][] } | null>(null)
  const sourceKey = parsed && file && parsed.key === file.key ? parsed.key : null
  const columns = useMemo(() => (sourceKey && parsed ? createImportColumns(parsed.headers, parsed.rows) : []), [sourceKey, parsed])
  const mapping = useColumnMapping({ sourceKey, columns, fields: localizedFields })
  // 検証の結果は、対応付けの状態（ファイル、列と項目の構成、対応付け）のキーと組で持つ
  const mappingKey = mapping.key
  const [validation, setValidation] = useState<{ key: string; plan: ImportPlanRow[]; issues: Awaited<ReturnType<typeof validateRows>>["issues"] } | null>(null)
  const [validating, setValidating] = useState(false)
  const validationCurrent = validation?.key === mappingKey ? validation : null
  const [filter, setFilter] = useState<ImportFilter>("all")
  const [policy, setPolicy] = useState<DuplicatePolicy>("skip")
  const [clearBlanks, setClearBlanks] = useState(false)
  const [allOrNothing, setAllOrNothing] = useState(false)
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null)
  // 行ごとの結果（元のファイルの行番号から）。実行ごとに reconcileImportResult で照合し、行の位置から推測しない
  const [run0, setOutcomeState] = useState<{ targets: ImportPlanRow[]; byRow: Record<number, ImportRowResult>; integrity: ImportIntegrity } | null>(null)
  const outcome = run0 ? summarize(run0, locale) : null
  const setOutcome = setOutcomeState
  const [retrying, setRetrying] = useState(false)
  const validateController = useRef<AbortController | null>(null)

  const counts = validationCurrent ? planCounts(validationCurrent.plan, policy) : null
  const targets = validationCurrent ? validationCurrent.plan.filter((p) => p.state !== "error") : []
  const blockedByErrors = allOrNothing && (counts?.error ?? 0) > 0

  const isComplete = (id: StepId) => {
    switch (id) {
      case "file":
        return sourceKey !== null && (parsed?.rows.length ?? 0) > 0
      case "mapping":
        return sourceKey !== null && mapping.isComplete
      case "validate":
        return validationCurrent !== null
      case "confirm":
        return outcome !== null
      case "result":
        return false
    }
  }
  const flow = useStepFlow<StepId>({ steps: localizedSteps, isComplete })
  const current = flow.current ?? "file"
  const finished = outcome !== null
  // 処理が終わった後に次のステップへ進む。完了の判定は、結果を反映した後の描画で行う
  const advance = useRef<StepId | null>(null)
  useEffect(() => {
    if (advance.current && advance.current === current && isComplete(current)) {
      advance.current = null
      flow.next()
    }
  })

  useUnsavedChanges({ dirty: file !== null && !finished, saving: running !== null, label: tr("CSV の取り込み") })

  // ---------------------------------------------------------------- 1 ファイル
  const choose = (f: File) => {
    csv.clear()
    setRejection(null)
    // 新しいファイル：前のファイルの解析、対応付け、検証は、キーが変わるため使われない
    setFile({ file: f, key: `${f.name}:${f.size}:${f.lastModified}:${++fileSeq}`, status: "selected", progress: null })
    setValidation(null)
  }
  const load = async () => {
    if (!file || file.status === "uploading" || file.status === "processing") return
    const key = file.key
    const set = (patch: Partial<FileState>) => setFile((cur) => (cur && cur.key === key ? { ...cur, ...patch } : cur))
    // アップロード（模擬。実際の進捗を報告する）→ 解析 → 完了
    for (const p of [0, 35, 70, 100]) {
      set({ status: "uploading", progress: p })
      await wait(formsServer.latency.import / 6)
    }
    set({ status: "processing", progress: null })
    const text = await file.file.text()
    await wait(formsServer.latency.import / 3)
    const result = parseCsv(text)
    if (!result.headers.length || !result.rows.length) {
      set({ status: "error", error: tr("データの行が見つかりませんでした。1 行目に見出し、2 行目からデータがあるファイルを選んでください") })
      return
    }
    setParsed({ key, ...result })
    set({ status: "done" })
    advance.current = "file"
  }

  // ---------------------------------------------------------------- 3 検証
  const validate = async () => {
    if (!sourceKey || !parsed) return
    csv.clear()
    validateController.current?.abort()
    const controller = new AbortController()
    validateController.current = controller
    const key = mappingKey
    setValidating(true)
    try {
      const r = await validateRows(parsed.rows, mapping.mapping, controller.signal, locale)
      if (controller.signal.aborted) return
      setValidation({ key, ...r })
      setFilter(r.issues.some((i) => i.state === "error") ? "error" : "all")
      setValidating(false)
    } catch {
      if (!controller.signal.aborted) setValidating(false)
    }
  }

  // ---------------------------------------------------------------- 4 実行
  const run = async (rows: ImportPlanRow[]) => {
    setRunning({ done: 0, total: rows.length })
    let raw: unknown
    try {
      raw = await runImport(rows, { policy, clearBlanks, locale, onProgress: (done) => setRunning({ done, total: rows.length }) })
    } catch {
      // 応答がない（通信の例外）：サーバーで処理が終わっている行があるかもしれない。すべての行を結果が不明として扱い、自動で再実行しない
      raw = {
        created: 0,
        updated: 0,
        skipped: 0,
        failed: 0,
        unknown: rows.length,
        rows: rows.map((t) => ({ row: t.row, outcome: "unknown", reason: tr("応答を受け取れませんでした") })),
      }
    } finally {
      setRunning(null)
    }
    // サーバーの応答を、送った行と照合する（重複、対象ではない行、結果の不足、件数の不一致）
    const r = reconcileImportResult({ total: rows.length, rows: rows.map((t) => t.row) }, raw)
    return { byRow: Object.fromEntries((r.rows ?? []).map((x) => [x.row, x])), integrity: r.integrity }
  }
  const start = async () => {
    if (running || finished || blockedByErrors || !validationCurrent) return
    const r = await run(targets)
    setOutcome({ targets, byRow: r.byRow, integrity: r.integrity })
    advance.current = "confirm"
  }
  const retryFailed = async () => {
    if (!run0 || retrying) return
    setRetrying(true)
    // 確定した失敗の行だけを再処理する。成功した行と、結果が不明な行は対象にしない
    const rows = run0.targets.filter((t) => run0.byRow[t.row]?.outcome === "failed")
    const r = await run(rows)
    setRetrying(false)
    // 前の実行で見つかった矛盾（対象ではない行の結果、重なった結果）は残す。結果の不足は、再処理した行の分を入れ替える
    const retried = new Set(rows.map((t) => t.row))
    const prev = run0.integrity
    const merged: ImportIntegrity = {
      invalidCounts: [...new Set([...prev.invalidCounts, ...r.integrity.invalidCounts])],
      missingCounts: [...new Set([...(prev.missingCounts ?? []), ...(r.integrity.missingCounts ?? [])])],
      totalMismatch: prev.totalMismatch || r.integrity.totalMismatch,
      missingRows: [...prev.missingRows.filter((x) => !retried.has(x)), ...r.integrity.missingRows],
      duplicateRows: [...new Set([...prev.duplicateRows, ...r.integrity.duplicateRows])],
      unexpectedRows: [...new Set([...prev.unexpectedRows, ...r.integrity.unexpectedRows])],
      countsDisagree: prev.countsDisagree || r.integrity.countsDisagree,
      complete: false,
    }
    merged.complete = isIntegrityComplete(merged)
    setOutcome({ targets: run0.targets, byRow: { ...run0.byRow, ...r.byRow }, integrity: merged })
  }

  // 結果が不明な行の状態をサーバーに確かめる。登録されていなかった行は失敗として扱い、再処理できるようにする
  const [checkingStatus, setCheckingStatus] = useState(false)
  const [statusError, setStatusError] = useState(false)
  const checkStatus = async () => {
    if (!run0 || checkingStatus) return
    setCheckingStatus(true)
    setStatusError(false)
    const unknownRows = run0!.targets.filter((t) => run0!.byRow[t.row]?.outcome === "unknown")
    let status: Awaited<ReturnType<typeof checkImportStatus>>
    try {
      status = await checkImportStatus(unknownRows)
    } catch {
      // 確かめられなかった：結果が不明のまま残し、確かめられなかったことを示す
      setStatusError(true)
      return
    } finally {
      setCheckingStatus(false)
    }
    const byRow = { ...run0!.byRow }
    // 登録されていた行は成功として扱い、再処理の対象にしない。登録されていなかった行だけを失敗にし、再処理できるようにする
    for (const r of status.registered) byRow[r.row] = { row: r.row, outcome: "created", reason: tr("状態を確かめ、登録されていました") }
    for (const r of status.notRegistered) byRow[r.row] = { row: r.row, outcome: "failed", reason: tr("結果を受け取れず、登録されていませんでした") }
    // 状態を確かめた行は、結果の不足ではなくなる
    const checked = new Set(unknownRows.map((r) => r.row))
    const i = run0!.integrity
    const missingRows = i.missingRows.filter((r) => !checked.has(r))
    // 重なった結果と対象ではない行の結果、件数の不一致は、応答の矛盾として残す（complete は false のまま）。
    // 対象のすべての行の結果が確定すれば、ImportResultSummary は件数で判定した結果を示す（importOutcome(result, integrity)）
    const integrity = { ...i, missingRows, complete: isIntegrityComplete({ ...i, missingRows }) }
    setOutcome({ ...run0!, byRow, integrity })
  }

  const restart = () => {
    csv.clear()
    setFile(null)
    setParsed(null)
    setValidation(null)
    setOutcome(null)
    setStatusError(false)
    setPolicy("skip")
    setClearBlanks(false)
    setAllOrNothing(false)
    flow.restore({})
  }

  const downloadIssues = () => {
    if (!validationCurrent) return
    const lines = [tr("行,状態,項目,原因,直し方"), ...validationCurrent.issues.map((i) => [i.row, i.state === "error" ? tr("エラー") : tr("確認が必要"), i.field, i.message, i.fix ?? ""].map((v) => escapeCsvCell(v)).join(","))]
    const name = exportFileName({ kind: tr("取り込みの確認"), scope: tr("エラーと要確認"), date: new Date(), extension: "csv" })
    const contents = lines.join("\r\n")
    csv.present(name, contents, () => downloadText(name, contents, { bom: true }))
  }
  const downloadFailed = () => {
    if (!outcome) return
    const lines = [tr("行,原因"), ...outcome.failedRows.map((f) => [f.row, f.reason].map((v) => escapeCsvCell(v)).join(","))]
    const name = exportFileName({ kind: tr("取り込みの失敗"), date: new Date(), extension: "csv" })
    const contents = lines.join("\r\n")
    csv.present(name, contents, () => downloadText(name, contents, { bom: true }))
  }

  const visibleIssues = validationCurrent ? validationCurrent.issues.filter((i) => filter === "all" || i.state === filter) : []
  const PREVIEW = 20
  const fmt = (n: number) => n.toLocaleString(locale === "en" ? "en-US" : "ja-JP")

  return (
    <div className="flex min-w-0 flex-col gap-8" data-testid={idPrefix} data-step={current}>
      <Stepper
        items={flow.items}
        total={flow.total}
        labels={stepperLabels}
        // 直後の見出しがステップの名前を示すため、簡易の表示では名前を重ねない
        currentLabel="hidden"
        onSelect={running || finished ? undefined : (id) => flow.goTo(id)}
        aria-label={tr("取り込みの手順")}
        data-testid={`${idPrefix}-stepper`}
      />
      <h2 ref={flow.headingRef} className="text-section outline-none" data-testid={`${idPrefix}-heading`}>
        {localizedSteps.find((s) => s.id === current)?.label}
      </h2>

      {current === "file" && (
        <div className="flex flex-col gap-6">
          <FileUploadDropzone
            accept=".csv,text/csv"
            maxSize={IMPORT_MAX_BYTES}
            title={tr("CSV ファイルをドロップ")}
            description={tr("CSV（UTF-8、BOM 付きも可）、5 MB まで。1 行目に見出しを置きます")}
            buttonLabel={locale === "en" ? "Choose file" : undefined}
            validationLabels={locale === "en" ? {
              duplicate: () => "This file is already selected",
              type: (_file, extensions) => `Choose a ${extensions.join(" or ")} file`,
              size: () => "Choose a file no larger than 5 MB",
              count: (maxFiles) => `Choose no more than ${maxFiles} files`,
            } : undefined}
            onFilesSelected={({ accepted, rejected }) => {
              if (accepted[0]) choose(accepted[0])
              else if (rejected[0]) setRejection(rejected[0].errors.map((e) => e.message).join(locale === "en" ? ". " : "。"))
            }}
            disabled={file?.status === "uploading" || file?.status === "processing"}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const name = tr("顧客の取り込み_テンプレート.csv")
                const contents = `${localizedFields.map((f) => f.label).join(",")}\r\n`
                csv.present(name, contents, () => downloadText(name, contents, { bom: true }))
              }}
            >{managed ? tr("テンプレートの CSV を表示") : tr("テンプレートをダウンロード")}</Button>
            <Button
              variant="ghost"
              size="sm"
              data-testid={`${idPrefix}-sample`}
              onClick={() => choose(new File([sampleCsv()], tr("顧客の一覧_見本.csv"), { type: "text/csv", lastModified: Date.now() }))}
            >{tr("見本のファイルを使う")}</Button>
          </div>
          {rejection && (
            <Alert variant="destructive" role="alert">
              <AlertTitle>{tr("このファイルは選べません")}</AlertTitle>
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
                progress={file.progress}
                error={file.error}
                statusLabel={file.status === "selected" ? tr("選択済み（まだ読み込んでいません）") : file.status === "done" ? locale === "en" ? `Loaded ${fmt(parsed?.rows.length ?? 0)} rows` : `${fmt(parsed?.rows.length ?? 0)}行を読み込みました` : locale === "en" ? ({ uploading: "Uploading", processing: "Processing", uploaded: "Uploaded", error: "Failed", validating: "Validating", canceled: "Canceled" } as Record<string, string>)[file.status] : undefined}
                labels={locale === "en" ? { removeAria: (name) => `Remove ${name}`, progress: (name, status) => `${name} ${status} progress` } : undefined}
                onRemove={() => {
                  setFile(null)
                  setParsed(null)
                }}
              />
            </FileUploadList>
          )}
        </div>
      )}

      {current === "mapping" && (
        <div className="flex flex-col gap-6">
          <p className="text-ui text-muted-foreground">
            {locale === "en" ? `${fmt(columns.length)} columns. ${tr("列の見出しを、登録先の項目に対応付けます。値の例は先頭の 3 行で、ファイル全体の検証の結果ではありません。")}` : `${fmt(columns.length)}${tr("列の見出しを、登録先の項目に対応付けます。値の例は先頭の 3 行で、ファイル全体の検証の結果ではありません。")}`}</p>
          <ColumnMappingList
            columns={columns}
            fields={localizedFields}
            locale={locale}
            mapping={mapping.mapping}
            issues={mapping.issues}
            ambiguous={mapping.ambiguous}
            isAuto={mapping.isAuto}
            onChange={mapping.setColumn}
          />
        </div>
      )}

      {current === "validate" && (
        <div className="flex flex-col gap-6">
          {!validationCurrent ? (
            <div className="flex flex-col items-start gap-4">
              <p className="text-ui text-muted-foreground">
                {validation ? tr("対応付けを変えたため、もう一度検証します。") : locale === "en" ? `Check whether all ${fmt(parsed?.rows.length ?? 0)} rows can be imported.` : `${fmt(parsed?.rows.length ?? 0)} 行のすべてを、登録できるかどうか確かめます。`}
              </p>
              <Button onClick={() => void validate()} loading={validating} data-testid={`${idPrefix}-validate`}>{tr("データを検証")}</Button>
              {validating && <p role="status" className="text-ui text-muted-foreground">{tr("検証しています")}</p>}
            </div>
          ) : (
            <>
              <ImportValidationSummary
                locale={locale}
                counts={{
                  valid: validationCurrent.plan.filter((p) => p.state === "valid").length,
                  review: validationCurrent.plan.filter((p) => p.state === "review").length,
                  error: validationCurrent.plan.filter((p) => p.state === "error").length,
                }}
                filter={filter}
                onFilterChange={setFilter}
              />
              {visibleIssues.length > 0 ? (
                <>
                  <ImportIssueTable issues={visibleIssues.slice(0, PREVIEW)} caption={tr("確認が必要な行とエラーの行")} locale={locale} />
                  <p className="text-ui text-muted-foreground" data-testid={`${idPrefix}-issue-range`}>
                    {visibleIssues.length > PREVIEW
                      ? locale === "en" ? `Showing the first ${PREVIEW} of ${fmt(visibleIssues.length)} issues. ${managed ? "Show the CSV to see all issues." : "Download the file for all issues."}` : `先頭の ${PREVIEW} 件を表示しています（全 ${fmt(visibleIssues.length)} 件）。${managed ? "すべては CSV のテキストで表示できます。" : "すべてはファイルでダウンロードできます。"}`
                      : locale === "en" ? `Showing all ${fmt(visibleIssues.length)} issues.` : `${fmt(visibleIssues.length)} 件をすべて表示しています。`}
                  </p>
                  <div>
                    <Button variant="secondary" size="sm" onClick={downloadIssues}>{managed ? tr("エラーと要確認の行を CSV で表示") : tr("エラーと要確認の行をダウンロード")}</Button>
                  </div>
                </>
              ) : (
                <p className="text-ui text-muted-foreground">{tr("確認が必要な行とエラーの行はありません。")}</p>
              )}
              <FieldGroup>
                <Field>
                  <FieldLabel>{tr("登録済みの顧客と顧客コードが同じ行")}</FieldLabel>
                  <Select
                    items={duplicateOptions.map((option) => ({ ...option, label: tr(option.label) }))}
                    value={policy}
                    onValueChange={(v) => {
                      setPolicy(v as DuplicatePolicy)
                      if (v !== "update") setClearBlanks(false)
                    }}
                  >
                    <SelectTrigger data-testid={`${idPrefix}-policy`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {duplicateOptions.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {tr(o.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>{tr("既定では、登録済みのデータを変えません。更新と新規の登録は、選んだ場合だけ行います")}</FieldDescription>
                </Field>
                {policy === "update" && (
                  <Field orientation="horizontal">
                    <Checkbox checked={clearBlanks} onCheckedChange={(c) => setClearBlanks(c)} />
                    <FieldContent>
                      <FieldLabel>{tr("空欄の項目で、登録済みの値を消す")}</FieldLabel>
                      <FieldDescription>{tr("選ばない場合、ファイルの空欄は「変更しない」として扱い、登録済みの値を残します")}</FieldDescription>
                    </FieldContent>
                  </Field>
                )}
                <Field>
                  <FieldLabel>{tr("エラーの行がある場合")}</FieldLabel>
                  <Select items={partialOptions.map((option) => ({ ...option, label: tr(option.label) }))} value={allOrNothing ? "all" : "valid"} onValueChange={(v) => setAllOrNothing(v === "all")}>
                    <SelectTrigger data-testid={`${idPrefix}-partial`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {partialOptions.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {tr(o.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>{tr("顧客は 1 件ずつ独立しているため、正常な行だけを取り込めます。行どうしが関係するデータでは、すべて正常な場合だけ取り込む方式にします")}</FieldDescription>
                </Field>
              </FieldGroup>
            </>
          )}
        </div>
      )}

      {current === "confirm" && counts && (
        <div className="flex flex-col gap-6" data-testid={`${idPrefix}-confirm`}>
          <dl className="grid gap-x-6 gap-y-2 text-ui sm:grid-cols-[12rem_1fr]">
            <dt className="text-muted-foreground">{tr("ファイル")}</dt>
            <dd>{file?.file.name}</dd>
            <dt className="text-muted-foreground">{tr("新規に登録")}</dt>
            <dd className="tabular-nums">{fmt(counts.create)}{locale === "en" ? " rows" : "件"}</dd>
            <dt className="text-muted-foreground">{tr("登録済みの顧客を更新")}</dt>
            <dd className="tabular-nums">
              {fmt(counts.update)}{locale === "en" ? " rows " : "件"}{policy === "update" && (clearBlanks ? tr("（空欄の項目は値を消す）") : tr("（空欄の項目は値を残す）"))}
            </dd>
            <dt className="text-muted-foreground">{tr("登録しない（重複）")}</dt>
            <dd className="tabular-nums">{fmt(counts.skip)}{locale === "en" ? " rows" : "件"}</dd>
            <dt className="text-muted-foreground">{tr("取り込まない（エラー）")}</dt>
            <dd className="tabular-nums">{fmt(counts.error)}{locale === "en" ? " rows" : "件"}</dd>
            <dt className="text-muted-foreground">{tr("処理の対象")}</dt>
            <dd className="tabular-nums">{fmt(counts.total - counts.error)}{locale === "en" ? " rows (including skipped duplicates; matches the result total)" : "件（登録しない重複を含む。結果の件数と同じ）"}</dd>
          </dl>
          {blockedByErrors && (
            <Alert variant="warning" role="alert">
              <AlertTitle>{tr("エラーの行があるため取り込めません")}</AlertTitle>
              <AlertDescription>{tr("「すべての行が正常な場合だけ取り込む」を選んでいます。ファイルを直して選び直すか、データの検証で方式を変えてください。")}</AlertDescription>
            </Alert>
          )}
          {running && (
            <div className="flex flex-col gap-2" role="status">
              <p className="text-ui">{locale === "en" ? `Importing rows (${fmt(running.done)} / ${fmt(running.total)})` : `取り込んでいます（${fmt(running.done)} / ${fmt(running.total)}行）`}</p>
              <Progress value={running.total ? (running.done / running.total) * 100 : null} aria-label={tr("取り込みの進捗")} />
            </div>
          )}
        </div>
      )}

      {current === "result" && outcome && (
        <div className="flex flex-col gap-6" data-testid={`${idPrefix}-result`}>
          <ImportResultSummary
            locale={locale}
            result={outcome.result}
            integrity={outcome.integrity}
            retrying={retrying || checkingStatus}
            onRetryFailed={outcome.result.failed > 0 ? () => void retryFailed() : undefined}
            onDownloadFailed={outcome.result.failed > 0 && !managed ? downloadFailed : undefined}
            onCheckStatus={() => void checkStatus()}
          />
          {outcome.result.failed > 0 && managed && <Button variant="secondary" size="sm" onClick={downloadFailed}>{tr("失敗した行を CSV で表示")}</Button>}
          {statusError && (
            <p className="text-ui text-destructive" role="alert" data-testid={`${idPrefix}-status-error`}>{tr("状態を確認できませんでした。時間をおいて、もう一度確認してください。")}</p>
          )}
          {running && (
            <div className="flex flex-col gap-2" role="status">
              <p className="text-ui">{locale === "en" ? `Retrying failed rows (${fmt(running.done)} / ${fmt(running.total)})` : `失敗した行を再処理しています（${fmt(running.done)} / ${fmt(running.total)}行）`}</p>
              <Progress value={running.total ? (running.done / running.total) * 100 : null} aria-label={tr("再処理の進捗")} />
            </div>
          )}
          {outcome.failedRows.length > 0 && (
            <ul className="flex flex-col gap-1 text-ui" aria-label={tr("失敗した行")}>
              {outcome.failedRows.map((f) => (
                <li key={f.row}>
                  {locale === "en" ? `Row ${f.row}: ${f.reason}` : `${f.row} 行目：${f.reason}`}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={restart} disabled={running !== null}>{tr("別のファイルを取り込む")}</Button>
            {/* 照合の結果（integrity）で判定する。件数だけでは、返らなかった結果や件数を区別できない */}
            {onFinished && outcome.outcome !== "unknown" && (
              <Button onClick={onFinished} disabled={running !== null}>{tr("顧客の一覧へ")}</Button>
            )}
          </div>
        </div>
      )}

      <FormsCsvOutput output={csv.output} />
      {current !== "result" && (
        <FormActions
          notice={
            current === "mapping" ? (
              <>
                <div id={`${idPrefix}-notice`} data-testid={`${idPrefix}-notice`} className="flex flex-col gap-1 text-ui text-muted-foreground">
                  {mapping.issues.missingRequired.length > 0 && (
                    <p>{locale === "en" ? `Map columns to required fields: ${mapping.issues.missingRequired.map((f) => f.label).join(", ")}.` : `必須の項目${mapping.issues.missingRequired.map((f) => `「${f.label}」`).join("")}に、列を対応付けてください`}</p>
                  )}
                  {mapping.issues.duplicates.length > 0 && (
                    <p>{locale === "en" ? `Multiple columns map to ${mapping.issues.duplicates.map((d) => d.field.label).join(", ")}. Choose one for each field.` : `${mapping.issues.duplicates.map((d) => `「${d.field.label}」`).join("")}に複数の列を対応付けています。1 つにしてください`}</p>
                  )}
                </div>
                {mapping.ambiguous.length > 0 && (
                  <p className="text-ui text-muted-foreground" data-testid={`${idPrefix}-ambiguous`}>{locale === "en" ? `${mapping.ambiguous.length} columns have no clear destination. Choose a destination or Ignore for each one.` : `見出しから登録先を決められない列が ${mapping.ambiguous.length} つあります。登録先を選ぶか、「取り込まない」を選んでください。`}</p>
                )}
              </>
            ) : null
          }
        >
          {!flow.isFirst && (
            <Button variant="secondary" disabled={running !== null} onClick={() => flow.back()}>{tr("戻る")}</Button>
          )}
          {current === "file" &&
            (sourceKey ? (
              <Button onClick={() => flow.next()} data-testid={`${idPrefix}-next`}>{tr("次へ")}</Button>
            ) : (
              <Button
                onClick={() => void load()}
                disabled={!file || file.status === "error"}
                loading={file?.status === "uploading" || file?.status === "processing"}
                data-testid={`${idPrefix}-load`}
              >{tr("ファイルを読み込む")}</Button>
            ))}
          {current === "mapping" && (
            <Button
              onClick={() => flow.next()}
              disabled={!flow.canNext}
              focusableWhenDisabled
              aria-describedby={`${idPrefix}-notice`}
              data-testid={`${idPrefix}-next`}
            >{tr("次へ")}</Button>
          )}
          {current === "validate" && (
            <Button onClick={() => flow.next()} disabled={!flow.canNext || validating} focusableWhenDisabled data-testid={`${idPrefix}-next`}>{tr("次へ")}</Button>
          )}
          {current === "confirm" && counts && (
            <Button onClick={() => void start()} loading={running !== null} disabled={blockedByErrors || counts.create + counts.update === 0} data-testid={`${idPrefix}-run`}>
              {runLabel(counts, locale)}
            </Button>
          )}
        </FormActions>
      )}
    </div>
  )
}

function runLabel(c: ReturnType<typeof planCounts>, locale: "ja" | "en") {
  const fmt = (n: number) => n.toLocaleString(locale === "en" ? "en-US" : "ja-JP")
  if (locale === "en") {
    const excluded = [c.error > 0 && `${fmt(c.error)} invalid`, c.skip > 0 && `${fmt(c.skip)} duplicates`].filter(Boolean).join(" and ")
    return `Import ${fmt(c.create + c.update)} rows${excluded ? ` (excluding ${excluded})` : ""}`
  }
  const excluded = [c.error > 0 && `エラーの ${fmt(c.error)}件`, c.skip > 0 && `重複の ${fmt(c.skip)}件`].filter(Boolean).join("と")
  return `${fmt(c.create + c.update)}件を取り込む${excluded ? `（${excluded}を除く）` : ""}`
}

// 行ごとの結果から、件数と失敗した行を数える。処理の対象（targets）のすべての行に結果がある前提（照合で不足を結果が不明にしている）
function summarize(r: { targets: ImportPlanRow[]; byRow: Record<number, ImportRowResult>; integrity: ImportIntegrity }, locale: "ja" | "en") {
  const list = r.targets.map((t) => r.byRow[t.row] ?? { row: t.row, outcome: "unknown" as const, reason: locale === "en" ? "No result was returned" : "結果が返されませんでした" })
  const n = (o: ImportRowResult["outcome"]) => list.filter((x) => x.outcome === o).length
  const result = { created: n("created"), updated: n("updated"), skipped: n("skipped"), failed: n("failed"), unknown: n("unknown"), total: r.targets.length }
  return {
    result,
    outcome: importOutcome(result, r.integrity),
    failedRows: list.filter((x) => x.outcome === "failed").map((x) => ({ row: x.row, reason: x.reason ?? "" })),
    integrity: r.integrity,
  }
}

const duplicateOptions = [
  { value: "skip", label: "登録しない（登録済みのデータを残す）" },
  { value: "update", label: "登録済みの顧客を更新する" },
  { value: "create", label: "新しい顧客として登録する（新しいコードを割り当てる）" },
]
const partialOptions = [
  { value: "valid", label: "正常な行だけを取り込む" },
  { value: "all", label: "すべての行が正常な場合だけ取り込む" },
]
