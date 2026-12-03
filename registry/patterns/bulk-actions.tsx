"use client"

import { LoaderCircle } from "lucide-react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress"
import { cn } from "@/lib/utils"

import type { BulkIntegrity, BulkSummary } from "@/patterns/bulk-selection"

// Flow Design Bulk Actions（Patterns / Data Browsing）
// 一括操作の実行中の表示と、結果の表示。選択と実行の状態は bulk-selection.ts（useBulkSelection、useBulkAction）。
// 件数と一括操作のバーは、Data Table の DataTableSelectionBar を使う（再実装しない）。
// 定義と判断基準は docs/web/patterns/bulk-actions.md を参照。

const fmt = new Intl.NumberFormat("ja-JP")
const n = (count: number) => `${fmt.format(count)}件`
type BulkLocale = "ja" | "en"
const countText = (count: number, locale: BulkLocale) => locale === "en" ? `${fmt.format(count)} ${count === 1 ? "item" : "items"}` : n(count)
const resultText = (count: number) => `${fmt.format(count)} ${count === 1 ? "result" : "results"}`
const wasWere = (count: number) => count === 1 ? "was" : "were"

// 実行中の表示。実際の進捗（progress）がある場合だけ進捗率を示す。ない場合は、進捗率を推測して示さない。
// 読み上げは、製品が常に置いている読み上げの領域（aria-live）で開始と終了を伝える。この要素は表示と同時に挿入されるため、
// role="status" を付けても読み上げられない支援技術がある。進捗は Progress の値で伝える。
// tabIndex={-1}：実行を始めたボタンが消えたときに、フォーカスを移す先にする。
function BulkRunStatus({
  action,
  count,
  progress,
  locale = "ja",
  className,
}: {
  /** 操作の名前（「担当者の変更」） */
  action: string
  /** 対象の件数。わからない場合は null */
  count: number | null
  progress: { done: number; total: number } | null
  /** Display language. Omitted for the existing Japanese display. */
  locale?: BulkLocale
  className?: string
}) {
  return (
    <div data-slot="bulk-run-status" tabIndex={-1} className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2 outline-none", className)}>
      <p className="inline-flex items-center gap-2 text-ui font-medium">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        {locale === "en" ? `Running ${action}${count === null ? "" : ` for ${countText(count, locale)}`}` : count === null ? `${action}を実行中` : `${n(count)}の${action}を実行中`}
      </p>
      {progress && progress.total > 0 && (
        <Progress value={(progress.done / progress.total) * 100} className="w-full max-w-60 gap-1">
          <ProgressLabel className="sr-only">{locale === "en" ? `${action} progress` : `${action}の進捗`}</ProgressLabel>
          <ProgressValue>{() => `${fmt.format(progress.done)} / ${locale === "en" ? fmt.format(progress.total) : n(progress.total)}`}</ProgressValue>
        </Progress>
      )}
    </div>
  )
}

// 一括操作の結果。重要な部分失敗を Toast だけで伝えず、操作した一覧の上に残す（利用者が閉じるまで）。
// - 完了、失敗、結果が不明の件数を分けて示す。
// - 失敗した行は、名前と理由を示し、失敗した行だけを再試行できる（再試行できない失敗は対象から除く）。
// - 結果が不明な行は、再試行のボタンを置かない。最新の状態の確認を促す（重複して実行しないため）。
// 結果と対象の照合で見つかった不足と矛盾。件数に含めなかった結果と、その理由を示す。
function IntegrityNote({ integrity, advice, label, locale = "ja" }: { integrity: BulkIntegrity; advice: boolean; label: (id: string) => string; locale?: BulkLocale }) {
  const lines: string[] = []
  // 結果が返らなかった行は、結果が不明な行の説明（BulkResultAlert）に含める。ここでは繰り返さない。
  if (integrity.countChanged && integrity.expectedCount !== null && integrity.confirmedCount !== null)
    lines.push(locale === "en" ? `${countText(integrity.expectedCount, locale)} ${wasWere(integrity.expectedCount)} selected, but ${countText(integrity.confirmedCount, locale)} ${wasWere(integrity.confirmedCount)} targeted at execution.` : `選択したときは ${n(integrity.expectedCount)}でしたが、実行の時点では ${n(integrity.confirmedCount)}が対象になりました`)
  if (integrity.unreported !== null && integrity.unreported > 0 && integrity.confirmedCount !== null)
    lines.push(locale === "en" ? `No result was returned for ${countText(integrity.unreported, locale)} of ${countText(integrity.confirmedCount, locale)} targeted.` : `対象の ${n(integrity.confirmedCount)}のうち、${n(integrity.unreported)}は結果が返されませんでした`)
  if (integrity.confirmedCount === null && integrity.unreported === null)
    lines.push(locale === "en" ? "The server did not return the target count, so completion for all rows cannot be confirmed." : "サーバーが処理の対象の件数を返さなかったため、すべての行が処理されたかを確認できません")
  if (integrity.overReported > 0) lines.push(locale === "en" ? `Received ${fmt.format(integrity.overReported)} more ${integrity.overReported === 1 ? "result" : "results"} than targets.` : `対象の件数より ${n(integrity.overReported)}多い結果を受け取りました`)
  if (integrity.duplicates > 0) lines.push(locale === "en" ? `Received duplicate results for ${countText(integrity.duplicates, locale)} (excluded from counts).` : `同じ行の結果を重ねて ${n(integrity.duplicates)}受け取りました（件数に含めていません）`)
  if (integrity.unexpected > 0) {
    const names = integrity.unexpectedIds.slice(0, 3).map(label).join("、")
    const more = integrity.unexpectedIds.length > 3 ? (locale === "en" ? ` and ${fmt.format(integrity.unexpectedIds.length - 3)} more ${integrity.unexpectedIds.length - 3 === 1 ? "item" : "items"}` : ` ほか ${n(integrity.unexpectedIds.length - 3)}`) : ""
    lines.push(
      locale === "en" ? `Received results for ${countText(integrity.unexpected, locale)} outside the target set (${names}${more}). ${integrity.unexpected === 1 ? "This result is excluded from counts, but the row may have changed." : "These results are excluded from counts, but the rows may have changed."}` : `対象ではない行の結果を ${n(integrity.unexpected)}受け取りました（${names}${more}）。件数には含めていませんが、これらの行が変更された可能性があります`
    )
  }
  if (integrity.invalid > 0) lines.push(locale === "en" ? `Received ${resultText(integrity.invalid)} with an invalid format (excluded from counts).` : `形式が正しくない結果を ${n(integrity.invalid)}受け取りました（件数に含めていません）`)
  const adviceText = locale === "en" ? "Check status before operating again on only the rows that need it." : "「状態を確認」で確かめてから、必要な行だけをもう一度操作してください。"
  if (lines.length === 0) return advice ? <p data-slot="bulk-result-integrity">{adviceText}</p> : null
  return (
    <div data-slot="bulk-result-integrity" className="flex flex-col gap-1">
      <ul className="flex list-disc flex-col gap-1 ps-5">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {advice && <p>{adviceText}</p>}
    </div>
  )
}

function BulkResultAlert({
  summary,
  getItemLabel,
  formatMessage = (message) => message,
  onRetryFailed,
  onCheckLatest,
  onDismiss,
  retrying = false,
  maxItems = 5,
  locale = "ja",
  className,
}: {
  summary: BulkSummary<unknown, unknown>
  /** 行の名前（会社名など）。省略すると ID */
  getItemLabel?: (id: string) => string
  /** Product error detail formatter; omitted to preserve the original server message. */
  formatMessage?: (message: string) => string
  onRetryFailed?: () => void
  /** 最新の状態を取得し直す（結果が不明な場合） */
  onCheckLatest?: () => void
  onDismiss: () => void
  retrying?: boolean
  /** 失敗した行を一覧で示す上限。超えた分は件数で示す */
  maxItems?: number
  /** Display language. Omitted for the existing Japanese display. */
  locale?: BulkLocale
  className?: string
}) {
  const { action, succeeded, failed, unknown, requestError, integrity } = summary
  const label = (id: string) => getItemLabel?.(id) ?? id
  const retryable = failed.filter((i) => i.retryable !== false)
  const total = succeeded.length + failed.length + unknown.length

  let variant: "success" | "warning" | "destructive" = "success"
  let title: string
  if (requestError) {
    variant = requestError.outcome === "unknown" ? "warning" : "destructive"
    title =
      requestError.outcome === "unknown"
        ? (locale === "en" ? `Could not confirm the result of ${action}` : `${action}の結果を確認できませんでした`)
        : (locale === "en" ? `Could not run ${action}` : `${action}を実行できませんでした`)
  } else if (failed.length === 0 && unknown.length === 0 && integrity.complete) {
    title = locale === "en" ? `${action} completed for ${countText(succeeded.length, locale)}.` : `${n(succeeded.length)}の${action}が完了しました`
  } else if (failed.length === 0 && unknown.length === 0) {
    // 完了の結果だけが返ったが、結果が対象と一致しない（件数が確かめられない、重複、対象外、形式の誤り）。
    variant = "warning"
    title = locale === "en" ? `${action} completed for ${countText(succeeded.length, locale)}, but some results could not be verified.` : `${n(succeeded.length)}の${action}の完了を受け取りました。結果を確認できない部分があります`
  } else if (succeeded.length === 0 && unknown.length === 0) {
    variant = "destructive"
    title = locale === "en" ? `${action} failed for ${failed.length === 1 ? countText(1, locale) : `all ${countText(failed.length, locale)}`}.` : `${n(failed.length)}の${action}がすべて失敗しました`
  } else if (locale === "en" && succeeded.length === 0 && failed.length === 0) {
    variant = "warning"
    title = `Could not confirm ${action} for ${countText(unknown.length, locale)}.`
  } else {
    variant = "warning"
    title = locale === "en" ? `${action} completed for ${countText(succeeded.length, locale)} of ${countText(total, locale)}.` : `${n(total)}のうち、${n(succeeded.length)}の${action}が完了しました`
  }

  const counts = [
    [locale === "en" ? "Completed" : "完了", succeeded.length],
    [locale === "en" ? "Failed" : "失敗", failed.length],
    [locale === "en" ? "Unknown" : "結果が不明", unknown.length],
  ] as const

  return (
    <Alert
      variant={variant}
      // 失敗を含む結果は、表示したときに読み上げる。すべて完了した場合は、他の読み上げを妨げない。
      role={variant === "success" ? "status" : "alert"}
      data-slot="bulk-result"
      data-outcome={requestError ? `request-${requestError.outcome}` : variant}
      className={className}
    >
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        {requestError ? (
          <p>
            {formatMessage(requestError.message)}
            {requestError.outcome === "unknown"
              ? (locale === "en" ? " The result is unknown. Check status before running the operation again." : "。処理されたかを確認できないため、もう一度実行する前に「状態を確認」で確かめてください。")
              : (locale === "en" ? " The operation did not run. The selection remains." : "。処理は行われていません。選択はそのまま残しています。")}
          </p>
        ) : (
          total > 0 &&
          (failed.length > 0 || unknown.length > 0) && (
            <dl className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
              {counts
                .filter(([, c]) => c > 0)
                .map(([k, c]) => (
                  <div key={k} className="flex gap-2">
                    <dt>{k}</dt>
                    <dd className="font-medium text-foreground">{countText(c, locale)}</dd>
                  </div>
                ))}
            </dl>
          )
        )}
        {failed.length > 0 && (
          <div className="flex flex-col gap-1">
            <p className="font-medium text-foreground">{locale === "en" ? `${failed.length === 1 ? "Failed row" : "Failed rows"}${failed.length > maxItems ? `: first ${fmt.format(maxItems)} of ${fmt.format(failed.length)}` : ""}` : <>失敗した{failed.length > maxItems ? `${n(failed.length)}（先頭の ${n(maxItems)}）` : "行"}</>}</p>
            <ul className="flex list-disc flex-col gap-1 ps-5" data-slot="bulk-result-failed">
              {failed.slice(0, maxItems).map((i) => (
                <li key={i.id} className="[word-break:auto-phrase]">
                  {label(i.id)}
                  {i.message && (locale === "en" ? `: ${formatMessage(i.message)}` : `：${formatMessage(i.message)}`)}
                </li>
              ))}
            </ul>
            {failed.length > maxItems && <p>{locale === "en" ? `${fmt.format(failed.length - maxItems)} more. ${failed.length === 1 ? "The failed row remains selected." : "Failed rows remain selected."}` : <>ほか {n(failed.length - maxItems)}。失敗した行は選択したままにしています。</>}</p>}
            {failed.length <= maxItems && <p>{locale === "en" ? failed.length === 1 ? "The failed row remains selected." : "Failed rows remain selected." : "失敗した行は選択したままにしています。"}</p>}
          </div>
        )}
        {/* 結果が不明な行の説明（下）と、同じ案内を重ねない */}
        {integrity.reconciled && !integrity.complete && <IntegrityNote integrity={integrity} label={label} advice={unknown.length === 0} locale={locale} />}
        {unknown.length > 0 && (
          <p data-slot="bulk-result-unknown">
            {locale === "en" ? `Could not confirm whether ${countText(unknown.length, locale)} ${wasWere(unknown.length)} processed${integrity.missing > 0 ? `; no result was returned for ${countText(integrity.missing, locale)}` : ""}. ${unknown.length === 1 ? "It has" : "They have"} been deselected to prevent duplicate execution. Check status before operating again on rows that need it.` : <>{n(unknown.length)}は、処理されたかを確認できませんでした{integrity.missing > 0 && `（うち ${n(integrity.missing)}は、結果が返されませんでした）`}。重複して実行しないよう、選択を解除しています。「状態を確認」で確かめてから、必要な行だけをもう一度操作してください。</>}
          </p>
        )}
      </AlertDescription>
      <AlertAction>
        {onRetryFailed && retryable.length > 0 && (
          <Button variant="secondary" size="sm" loading={retrying} onClick={onRetryFailed}>
            {locale === "en" ? `Retry ${countText(retryable.length, locale)} that failed` : <>失敗した {n(retryable.length)}を再試行</>}
          </Button>
        )}
        {/* 要求そのものが失敗した（処理されていない）場合は、同じ対象でもう一度実行できる */}
        {onRetryFailed && requestError?.outcome === "failed" && (
          <Button variant="secondary" size="sm" loading={retrying} onClick={onRetryFailed}>
            {locale === "en" ? "Run again" : "もう一度実行"}
          </Button>
        )}
        {onCheckLatest && (unknown.length > 0 || requestError?.outcome === "unknown" || (integrity.reconciled && !integrity.complete)) && (
          <Button variant="secondary" size="sm" onClick={onCheckLatest}>
            {locale === "en" ? "Check status" : "状態を確認"}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          {locale === "en" ? "Close results" : "結果を閉じる"}
        </Button>
      </AlertAction>
    </Alert>
  )
}

export { BulkResultAlert, BulkRunStatus }
