import { useEffect, useRef, useState } from "react"

import { useFormsText } from "./forms-copy"

type CsvOutput = { name: string; text: string }
export const isManagedFormsPreview = () => typeof window !== "undefined" && (window.location.pathname.endsWith("/preview-frame/") || window.location.pathname.endsWith("/preview-embed/"))

/** Sandboxed managed previews cannot download files; show the generated CSV for manual selection. */
export function useFormsCsvOutput() {
  const [output, setOutput] = useState<CsvOutput | null>(null)
  const present = (name: string, text: string, standaloneDownload: () => void) => {
    if (isManagedFormsPreview()) {
      setOutput({ name, text })
      return true
    }
    standaloneDownload()
    return false
  }
  return { output, present, clear: () => setOutput(null) }
}

export function FormsCsvOutput({ output }: { output: CsvOutput | null }) {
  const tr = useFormsText()
  const text = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (output) text.current?.focus() }, [output])
  if (!output) return null
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-4" aria-label={tr("CSV の内容")} data-testid="forms-csv-output">
      <h3 className="text-ui font-semibold">{tr("CSV の内容")} — {output.name}</h3>
      <p className="text-ui text-muted-foreground">{tr("この管理プレビューではファイルをダウンロードできません。以下の内容を選択してコピーできます。")}</p>
      <textarea ref={text} readOnly value={output.text} rows={12} aria-label={tr("選択可能な CSV テキスト")} className="w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-caption text-foreground" />
    </section>
  )
}
