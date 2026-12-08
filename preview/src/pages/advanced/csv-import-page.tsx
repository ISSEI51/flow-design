import { useEffect, useState } from "react"
import { History } from "lucide-react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { FileUploadDropzone, FileUploadList, type FileRejection } from "@/components/ui/file-upload"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

import { Rejections } from "./file-upload-page"
import { useMockUpload } from "./mock-upload"
import { usePreviewLocale } from "../../preview-locale"
import { englishValidationLabels, LocalizedFileUploadItem } from "./upload-localization"

// CSV で顧客を取り込む業務画面の例。
// ファイルを選ぶ → 内容を確かめる → 取り込みを始める → 送信と処理の状況を確かめる → 結果を確かめる、の順に進む。
// 送信と処理は模擬であり、外部のサーバーには送信しない。

const duplicateOptions = [
  { value: "skip", label: "取り込まない（既存のデータを残す）" },
  { value: "overwrite", label: "上書きする" },
]

type HistoryEntry = { name: string }

export function CsvImportPage() {
  const en = usePreviewLocale() === "en"
  const copy = (ja: string, english: string) => en ? english : ja
  const count = (n: number) => n.toLocaleString(en ? "en-US" : "ja-JP")
  const upload = useMockUpload({ processingMs: 1200, processingKnown: true })
  const [rejected, setRejected] = useState<FileRejection[]>([])
  const [duplicate, setDuplicate] = useState<string | null>("skip")
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const entry = upload.entries[0]
  const rowsTotal = 2_400
  const rowsDone = entry?.status === "processing" && entry.progress !== null ? Math.round((rowsTotal * entry.progress) / 100) : 0

  useEffect(() => {
    if (entry?.status === "done") setHistory((h) => [{ name: entry.file.name }, ...h])
  }, [entry?.status, entry?.file.name])

  const restart = () => {
    if (entry) upload.remove(entry.id)
    setRejected([])
  }

  return (
    <article>
      <header className="mb-12">
        <p className="text-caption text-muted-foreground">{copy("組み合わせの例", "Combined example")}</p>
        <h1 className="mt-2 text-page-title">{copy("顧客を CSV で取り込む", "Import customers from CSV")}</h1>
        <p className="mt-4 max-w-[40rem] text-body text-muted-foreground">
          {copy("1 行目を項目名とし、「会社名」「担当者名」「メールアドレス」の列を含めてください。", "Use the first row for column names. Include company, contact name, and email address columns.")}
        </p>
      </header>

      <section className="flex flex-col gap-6" data-testid="import">
        {!entry && (
          <>
            <FileUploadDropzone
              accept=".csv,text/csv"
              maxSize={10 * 1024 * 1024}
              validationLabels={en ? englishValidationLabels : undefined}
              title={copy("CSV ファイルをここにドロップ", "Drop a CSV file here")}
              buttonLabel={en ? "Choose file" : undefined}
              onFilesSelected={({ accepted, rejected }) => {
                setRejected(rejected)
                upload.add(accepted.slice(0, 1), true)
              }}
            />
            <Rejections items={rejected} testId="import-rejected" />
          </>
        )}

        {entry && (
          <>
            <FileUploadList>
              <LocalizedFileUploadItem
                name={entry.file.name}
                size={entry.file.size}
                type={entry.file.type}
                status={entry.status}
                progress={entry.progress}
                error={entry.error}
                statusLabel={
                  entry.status === "processing"
                    ? en ? `Importing data (${count(rowsDone)} / ${count(rowsTotal)} rows)` : `データを取り込んでいます（${count(rowsDone)} / ${count(rowsTotal)} 行）`
                    : entry.status === "done"
                      ? copy("取り込みが完了しました", "Import complete")
                      : undefined
                }
                onRemove={entry.status === "selected" ? restart : undefined}
                onCancel={entry.status === "uploading" ? () => upload.cancel(entry.id) : undefined}
                onRetry={() => upload.start(entry)}
              />
            </FileUploadList>

            {entry.status === "selected" && (
              <div className="flex flex-col gap-6">
                <Field className="max-w-md">
                  <FieldLabel>{copy("既存の顧客と重複したとき", "When a customer already exists")}</FieldLabel>
                  <Select items={duplicateOptions.map((o) => ({ ...o, label: o.value === "skip" ? copy(o.label, "Skip and keep existing data") : copy(o.label, "Overwrite existing data") }))} value={duplicate} onValueChange={(v) => setDuplicate(v as string | null)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {duplicateOptions.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.value === "skip" ? copy(o.label, "Skip and keep existing data") : copy(o.label, "Overwrite existing data")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>{copy("メールアドレスが同じ顧客を、重複とみなします", "Customers with the same email address are treated as duplicates.")}</FieldDescription>
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => upload.start(entry)}>{copy("取り込みを開始", "Start import")}</Button>
                  <Button variant="secondary" onClick={restart}>
                    {copy("別のファイルを選ぶ", "Choose another file")}
                  </Button>
                </div>
              </div>
            )}

            {entry.status === "done" && (
              <Alert variant="success" data-testid="import-done">
                <AlertTitle>{copy("2,380 件の顧客を取り込みました", "Imported 2,380 customers")}</AlertTitle>
                <AlertDescription>{copy("メールアドレスが重複していた 20 件は、取り込みませんでした。", "Skipped 20 records with duplicate email addresses.")}</AlertDescription>
                <AlertAction>
                  <Button size="sm">{copy("顧客一覧を見る", "View customers")}</Button>
                  <Button size="sm" variant="secondary" onClick={restart}>
                    {copy("続けて取り込む", "Import another file")}
                  </Button>
                </AlertAction>
              </Alert>
            )}
            {(entry.status === "error" || entry.status === "canceled") && (
              <div>
                <Button variant="secondary" onClick={restart}>
                  {copy("別のファイルを選ぶ", "Choose another file")}
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      <section className="mt-16" aria-labelledby="import-history">
        <h2 id="import-history" className="text-section">
          {copy("取り込みの履歴", "Import history")}
        </h2>
        {history.length === 0 ? (
          <Empty className="mt-4" data-testid="import-history-empty">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <History />
              </EmptyMedia>
              <EmptyTitle>{copy("取り込みの履歴はまだありません", "No import history yet")}</EmptyTitle>
              <EmptyDescription>{copy("取り込みが完了すると、結果がここに残ります。", "Completed imports will appear here.")}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="mt-6 flex flex-col divide-y divide-border" data-testid="import-history-list">
            {history.map((h, i) => (
              <li key={i} className="flex flex-col gap-1 py-4">
                <span className="text-ui font-medium [overflow-wrap:anywhere]">{h.name}</span>
                <span className="text-caption text-muted-foreground">{copy("2,380 件を取り込み、20 件を取り込みませんでした", "Imported 2,380 records; skipped 20")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  )
}
