"use client"

import * as React from "react"
import { LoaderCircle, X } from "lucide-react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress"
import { usePressOrigin } from "@/lib/press-origin"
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

// 再試行の対象の行か、操作が変わった後、ボタンを止めておく時間。利用者が新しい結果を見る前に始めた押下で、別の行を再試行しない。
// 見たものに反応して押すまでの時間（およそ 0.25 秒）の 2 倍。この間の押下は、後から実行しない
const RETRY_SETTLE_MS = 500
// 「状態を確認」を押してから、製品が retrying を true にするまでに待つ時間
const CHECK_START_MS = 1000

/**
 * 文が変わっても、行の数と幅を変えない文。後でありうる文（sizes）を、見えない文として同じ場所に重ねる。
 * 見えない文は、支援技術にも、要素の文字（textContent）にも現れない
 */
function SteadyText({ sizes, children }: { sizes: string[]; children: string }) {
  return (
    <span className="grid grid-cols-[minmax(0,1fr)]">
      <span className="[grid-area:1/1]">{children}</span>
      {[...new Set(sizes)].map((text) => (
        <span key={text} aria-hidden="true" data-text={text} className="invisible [grid-area:1/1] before:content-[attr(data-text)]" />
      ))}
    </span>
  )
}

/** 件数が from から to までのどれかになる文。多い場合は、最も多い件数の数字を幅の広い 0 に替えて代表にする */
const textsBetween = (from: number, to: number, text: (count: number) => string) =>
  to - from <= 20 ? Array.from({ length: to - from + 1 }, (_, i) => text(from + i)) : [text(from), text(to).replace(/\d/g, "0")]

/** 結果の対象を、値で表す（製品が描画のたびに結果のオブジェクトを作り直しても、同じ値になる） */
function resultKeyOf({ action, payload, target, succeeded, failed, unknown }: BulkSummary<unknown, unknown>) {
  let content = ""
  try {
    content = JSON.stringify(payload) ?? ""
  } catch {
    // 文字にできない内容（循環する参照など）は、比べない
  }
  const operation = JSON.stringify([action, content, target.scope ?? null])
  const query = target.kind === "query" ? JSON.stringify([target.queryKey, [...target.excludedIds].sort()]) : null
  return JSON.stringify([operation, query, [...succeeded, ...failed, ...unknown].map((i) => i.id).sort()])
}

/**
 * 同じ操作の結果か。操作の名前、内容、スコープが同じで、次のどちらかの場合
 * - 新しい結果の対象が検索条件：前の結果も、同じ検索条件（外した行を含む）。照会の応答と、要求全体の再試行の結果は、対象が変わらない
 * - 新しい結果の対象が行：その行が、すべて前の結果にある。照会の応答は同じ行、再試行の結果は（検索条件の操作の後も）失敗した行だけになる。
 *   行のない結果は、前の結果の一部かどうかわからないため、別の操作の結果とする
 */
function isSameOperation(before: string, now: string) {
  if (before === now) return true
  const [a, b] = [before, now].map((key) => JSON.parse(key) as [string, string | null, string[]])
  if (a[0] !== b[0]) return false
  if (b[1] !== null) return a[1] === b[1]
  const rows = new Set(a[2])
  return b[2].length > 0 && b[2].every((id) => rows.has(id))
}

type ResultAction = "check" | "retry"

/**
 * 結果の中の操作の並び。利用者が操作していないときに、ボタンを別のボタンの位置に動かさない。
 * - 一度示したボタンは、使えなくなっても同じ位置に残す（止めて示す）。後から加わるボタンは最後に置く。
 * - 別の操作の結果に変わったら、最初から決める。
 */
function useResultActions(action: string, wanted: Record<ResultAction, boolean>, retryExists: boolean) {
  const initial = (["check", "retry"] as const).filter((k) => wanted[k])
  const [state, setState] = React.useState<{ action: string; order: ResultAction[] }>({ action, order: initial })
  if (state.action !== action) {
    setState({ action, order: initial })
    return initial
  }
  let order = [...state.order, ...initial.filter((k) => !state.order.includes(k))]
  // 再試行できる失敗がなくなった：最後のボタンなら、ほかのボタンは動かないため外す（途中の場合は、見えない場所として残す）
  if (!retryExists && order.at(-1) === "retry") order = order.slice(0, -1)
  if (order.join() !== state.order.join()) setState({ action, order })
  return order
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

  const en = locale === "en"
  const titles = {
    requestUnknown: () => (en ? `Could not confirm the result of ${action}` : `${action}の結果を確認できませんでした`),
    requestFailed: () => (en ? `Could not run ${action}` : `${action}を実行できませんでした`),
    completed: (done: number) => (en ? `${action} completed for ${countText(done, locale)}.` : `${n(done)}の${action}が完了しました`),
    unverified: (done: number) => (en ? `${action} completed for ${countText(done, locale)}, but some results could not be verified.` : `${n(done)}の${action}の完了を受け取りました。結果を確認できない部分があります`),
    allFailed: (count: number) => (en ? `${action} failed for ${count === 1 ? countText(1, locale) : `all ${countText(count, locale)}`}.` : `${n(count)}の${action}がすべて失敗しました`),
    allUnknown: (count: number) => `Could not confirm ${action} for ${countText(count, locale)}.`,
    partial: (done: number, of: number) => (en ? `${action} completed for ${countText(done, locale)} of ${countText(of, locale)}.` : `${n(of)}のうち、${n(done)}の${action}が完了しました`),
  }
  let variant: "success" | "warning" | "destructive" = "success"
  let title: string
  if (requestError) {
    variant = requestError.outcome === "unknown" ? "warning" : "destructive"
    title = requestError.outcome === "unknown" ? titles.requestUnknown() : titles.requestFailed()
  } else if (failed.length === 0 && unknown.length === 0 && integrity.complete) {
    title = titles.completed(succeeded.length)
  } else if (failed.length === 0 && unknown.length === 0) {
    // 完了の結果だけが返ったが、結果が対象と一致しない（件数が確かめられない、重複、対象外、形式の誤り）。
    variant = "warning"
    title = titles.unverified(succeeded.length)
  } else if (succeeded.length === 0 && unknown.length === 0) {
    variant = "destructive"
    title = titles.allFailed(failed.length)
  } else if (en && succeeded.length === 0 && failed.length === 0) {
    variant = "warning"
    title = titles.allUnknown(unknown.length)
  } else {
    variant = "warning"
    title = titles.partial(succeeded.length, total)
  }

  // ---------------------------------------------------------------- 操作
  const needsCheck = unknown.length > 0 || requestError?.outcome === "unknown" || (integrity.reconciled && !integrity.complete)
  // 要求そのものが失敗した（処理されていない）場合は、同じ対象でもう一度実行できる
  const retryKey = requestError?.outcome === "failed" ? "all" : retryable.length > 0 ? JSON.stringify(retryable.map((i) => i.id).sort()) : null
  const order = useResultActions(action, { check: Boolean(onCheckLatest) && needsCheck, retry: Boolean(onRetryFailed) && retryKey !== null }, retryKey !== null)
  // 「状態を確認」を押してから、製品が retrying で示す処理が終わるまで。その間は、再試行ではなく「状態を確認」を処理中にする
  // retrying は、押下より少し後に true になることがある。true になる前に再試行を押した、または時間が過ぎた場合は、この照会の処理ではない
  const [check, setCheck] = React.useState<"idle" | "pressed" | "running">("idle")
  if (check !== "idle" && (!needsCheck || (check === "running" && !retrying))) setCheck("idle")
  else if (check === "pressed" && retrying) setCheck("running")
  const checking = check !== "idle" && retrying && needsCheck
  React.useEffect(() => {
    if (check !== "pressed") return
    const timer = setTimeout(() => setCheck("idle"), CHECK_START_MS)
    return () => clearTimeout(timer)
  }, [check])
  // 利用者が見た結果と、再試行の対象の行。別の操作の結果に変わった直後は、閉じるボタンと再試行を、再試行の対象が変わった直後は再試行を止めておく
  const resultKey = resultKeyOf(summary)
  const shownRetryKey = order.includes("retry") ? retryKey : null
  const [seen, setSeen] = React.useState({ result: resultKey, retry: shownRetryKey })
  const newResult = !isSameOperation(seen.result, resultKey)
  // 同じ操作の続きは、見た結果とする。次の結果は、最初の結果ではなく、直前の結果と比べる（再試行の後に、全体をもう一度実行した結果など）
  if (!newResult && seen.result !== resultKey) setSeen({ result: resultKey, retry: seen.retry })
  React.useEffect(() => {
    if (!newResult && (retrying || shownRetryKey === seen.retry)) return
    // 新しい結果を描画した後から数える（表示が遅れても、見える前に押せるようにしない）
    let timer: ReturnType<typeof setTimeout> | undefined
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setSeen({ result: resultKey, retry: retrying ? seen.retry : shownRetryKey }), RETRY_SETTLE_MS)
    })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [newResult, resultKey, retrying, shownRetryKey, seen])
  const retryText = (count: number) => (en ? `Retry ${countText(count, locale)} that failed` : `失敗した ${n(count)}を再試行`)
  const closeRef = React.useRef<HTMLButtonElement>(null)
  const retryRef = React.useRef<HTMLButtonElement>(null)
  const current = React.useRef({ resultKey, retryKey })
  React.useLayoutEffect(() => {
    current.current = { resultKey, retryKey }
  })
  const pressOrigin = usePressOrigin({
    closeRef,
    onDismiss,
    watch: (button) => {
      const before = current.current
      return () => isSameOperation(before.resultKey, current.current.resultKey) && (button !== retryRef.current || before.retryKey === current.current.retryKey)
    },
  })

  // 結果が不明な行の照会の応答で、見出しの文と再試行の件数が変わる。応答の後にありうる文の大きさを先に取り、下のボタンを動かさない。
  // 照会の前の件数から決め、応答の後も変えない。結果が不明な行がない結果では、何も取らない
  const [asked, setAsked] = React.useState<{ action: string; total: number; succeeded: number; retryable: number; unknown: number } | null>(null)
  const sameAsked = asked !== null && asked.action === action && asked.total === total && unknown.length <= asked.unknown
  const before = unknown.length > 0 && !sameAsked ? { action, total, succeeded: succeeded.length, retryable: retryable.length, unknown: unknown.length } : asked?.action === action ? asked : null
  if (before !== asked) setAsked(before)
  const possibleTitles =
    before === null
      ? []
      : [
          ...textsBetween(before.succeeded, before.total - 1, (done) => titles.partial(done, before.total)),
          ...(before.succeeded === 0 ? [titles.allFailed(before.total)] : []),
          ...(integrity.complete ? [] : [titles.unverified(before.total)]),
        ]
  const possibleRetries = before === null ? [] : textsBetween(before.retryable, before.retryable + before.unknown, retryText)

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
      {...pressOrigin}
    >
      <AlertTitle className="pr-7.5 [word-break:auto-phrase]">
        <SteadyText sizes={possibleTitles}>{title}</SteadyText>
      </AlertTitle>
      {/* 閉じるボタンと操作の行は、内容の上に置く。内容の高さは、照会の応答で変わる */}
      <Button ref={closeRef} variant="ghost" size="icon-sm" aria-label={en ? "Close results" : "結果を閉じる"} className="absolute top-1.5 right-1.5" disabled={newResult} focusableWhenDisabled onClick={onDismiss}>
        <X />
      </Button>
      {order.length > 0 && (
        <AlertAction className="mb-2">
          {order.map((key) =>
            key === "check" ? (
              <Button
                key={key}
                variant="secondary"
                size="sm"
                loading={checking}
                disabled={!needsCheck || !onCheckLatest}
                focusableWhenDisabled
                onClick={() => {
                  setCheck("pressed")
                  onCheckLatest?.()
                }}
              >
                {en ? "Check status" : "状態を確認"}
              </Button>
            ) : (
              <Button
                key={key}
                ref={retryRef}
                variant="secondary"
                size="sm"
                className={retryKey === null ? "invisible" : undefined}
                loading={retrying && !checking}
                disabled={!onRetryFailed || retrying || retryKey === null || newResult || retryKey !== seen.retry}
                focusableWhenDisabled
                onClick={() => {
                  setCheck("idle")
                  onRetryFailed?.()
                }}
              >
                {/* 結果が不明な行が失敗と分かると、件数が増える。幅が変わって次の行に移らないよう、増えた後の幅にしておく */}
                {requestError?.outcome === "failed" ? (en ? "Run again" : "もう一度実行") : <SteadyText sizes={possibleRetries}>{retryText(retryable.length)}</SteadyText>}
              </Button>
            )
          )}
        </AlertAction>
      )}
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
    </Alert>
  )
}

export { BulkResultAlert, BulkRunStatus }
