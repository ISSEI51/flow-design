// Pages の共通の基盤：模擬のサービスの結果を、Registry の hook が受け取る形に変える関数（プレビュー専用）。
// 同じ事象を、hook ごとに異なる意味で扱わない（docs/web/patterns/forms-and-workflows.md の「保存と実行の結果の分類」）。
//
// | 模擬のサービスの結果 | useFormState（FormSaveResult） | useInstantSettings・useSettingsForm・useInstantSave | useBulkAction |
// | --- | --- | --- | --- |
// | succeeded | success | 値（withVersion） | 行の succeeded |
// | rejected: invalid、precondition | invalid（項目のエラー、またはフォームの文） | 例外（invalid） | 行の failed |
// | rejected: conflict | invalid（フォームの文。入力は残る） | 例外（conflict） | 行の failed |
// | rejected: forbidden、unauthenticated、not-found、failed | failed | 例外（forbidden、failed） | 行の failed（再試行しない） |
// | 例外（応答が届かない、503、中止） | そのまま投げる（hook が unknown として扱う） | そのまま投げる（unknown、aborted） | そのまま投げる（unknown） |

import { BulkRequestError, type BulkItemResult } from "@/patterns/bulk-selection"
import type { FormSaveResult, FormValues } from "@/patterns/form-state"
import type { AccessGrants } from "@/patterns/access-decision"
import type { PeriodContext } from "@/patterns/analysis-period"
import { fromDateString } from "@/lib/date"
import type { JobSnapshot } from "@/patterns/system-status"

import type { Job } from "./model"
import { rejectionError, type BatchResult, type MutationResult } from "./results"
import type { AccessGrant } from "./services/auth"
import type { AnalysisContext } from "./services/analytics"

/**
 * 1 つの対象の変更の結果を、useFormState の save の戻り値にする。
 * 応答が届かなかった場合の例外は、呼び出す側で捕まえない（useFormState が、結果が不明として扱う）。
 * values：成功のとき、フォームの基準値にする値（サーバーが保存した値）。省略すると、送信した値
 */
export function toFormSaveResult<V extends FormValues, T>(result: MutationResult<T>, values?: (saved: T) => Partial<V>): FormSaveResult<V> {
  if (result.outcome === "succeeded") return values ? { status: "success", values: values(result.value) } : { status: "success" }
  switch (result.reason) {
    case "invalid":
    case "precondition":
      return result.fieldErrors ? { status: "invalid", fieldErrors: result.fieldErrors as Partial<Record<keyof V, string>> } : { status: "invalid", formError: result.message }
    case "conflict":
      // 競合：入力を残し、最新の内容を確かめてから、新しい版で保存し直す（同じ版の再送信は、もう一度拒否される）
      return { status: "invalid", formError: result.message }
    default:
      return { status: "failed", formError: result.message }
  }
}

/**
 * 複数の対象の変更の結果を、useBulkAction の run の戻り値にする。要求の全体が拒否された場合は、
 * 確定した失敗の BulkRequestError を投げる（どの対象も処理されていない）
 */
export function toBulkItemResults(result: BatchResult): BulkItemResult[] {
  if (result.outcome === "rejected") throw new BulkRequestError(result.message, "failed")
  return result.items.map((i) => ({ id: i.id, outcome: i.outcome, ...(i.message ? { message: i.message } : {}), ...(i.retryable !== undefined ? { retryable: i.retryable } : {}) }))
}

/** 複数の対象の変更の結果のうち、要求の全体の拒否を例外にする（項目ごとの結果は、そのまま返す） */
export function unwrapBatch(result: BatchResult) {
  if (result.outcome === "rejected") throw rejectionError(result)
  return result
}

/** 認可の応答を、useAccess の fetcher の戻り値（AccessGrants）として使う。追加の項目（ロール、認可の版）も、そのまま持つ */
export type ReferenceGrants = AccessGrant & AccessGrants<AccessGrant["permissions"][number], AccessGrant["features"][number]>

/** 集計の文脈を、Registry の PeriodContext にする（期間の解決、区間、比較期間の計算に渡す） */
export function toPeriodContext(context: Pick<AnalysisContext, "today" | "timeZone" | "weekStartsOn" | "fiscalYearStartMonth" | "asOf">): PeriodContext {
  return { today: fromDateString(context.today)!, timeZone: context.timeZone, weekStartsOn: context.weekStartsOn, fiscalYearStartMonth: context.fiscalYearStartMonth, asOf: context.asOf }
}

/** ジョブを、Registry の JobSnapshot にする（JobStatusItem、mergeJobUpdates に渡す）。進捗は、実際に処理した件数 */
export function toJobSnapshot(job: Pick<Job, "id" | "revision" | "state" | "total" | "done" | "succeeded" | "failed">): JobSnapshot {
  return {
    id: job.id,
    revision: job.revision,
    state: job.state,
    progress: job.total > 0 ? { done: job.done, total: job.total } : null,
    counts: { succeeded: job.succeeded, failed: job.failed, total: job.total },
  }
}
