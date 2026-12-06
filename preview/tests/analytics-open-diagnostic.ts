import { writeFile } from "node:fs/promises"

import { test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"

// テスト専用：Analysis Overview の open() の失敗の記録（pages-analytics-overview.spec.ts の open() だけが読み込む）。
// open() の待機が失敗した後だけ、既存の control（要求の記録と保留）と DOM（領域と入口の状態）を 1 回読み取り、
// test-results の open-diagnostic.json に書いて添付する。読み取りは 1.5 秒で打ち切る。元のエラーは、そのまま投げ直す。
// 成功した場合は、何も読み取らない。
// 出すもの：要求の種類ごとの件数（受け付け、確定、中止、保留）、許可した値だけの表示の状態、文書の表示の状態。
// 出さないもの：URL、要求の内容とキー、ワークスペースと利用者の ID、認可の値、画面の文言、元のエラーの文。

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

export const OPEN_DIAGNOSTIC_READ_LIMIT_MS = 1500

/** 読み取る対象と、出してよい値（ページの中の関数に引数で渡す） */
export const openDiagnosticInput = {
  kinds: ["access.get", "analytics.context", "analytics.values", "analytics.breakdown"],
  regions: ["overview-summary", "overview-trend", "overview-breakdown", "overview-details"],
  gates: ["analytics-pending", "analytics-forbidden", "analytics-access-error", "analytics-base-error", "analytics-access-stale"],
  statuses: ["idle", "loading", "refreshing", "ready", "error"],
}

export type OpenDiagnosticInput = typeof openDiagnosticInput
export type RequestCounts = { received: number; settled: number; aborted: number; held: number }
export type RegionDiagnostic = { present: boolean; status: string | null; busy: boolean }
export type OpenDiagnosticRead = {
  backend: "present" | "absent"
  requests: Record<string, RequestCounts> | null
  regions: Record<string, RegionDiagnostic>
  gates: Record<string, boolean>
  visibility: "visible" | "hidden" | "other"
}
/**
 * 読み取りの失敗として記録してよい例外の名前。これ以外（非 Error、名前の読み取りの例外を含む）は "other" にする。
 * ページの中で投げた例外の名前は、Playwright がそのまま渡すため、任意の文字列になりうる。元のエラーには適用しない。
 */
export const OPEN_DIAGNOSTIC_ERROR_NAMES = ["Error", "TypeError", "ReferenceError", "SyntaxError", "RangeError", "TimeoutError", "TargetClosedError", "EvaluationStalledError", "AbortError"] as const
export type OpenDiagnosticErrorName = (typeof OPEN_DIAGNOSTIC_ERROR_NAMES)[number] | "other"
export function openDiagnosticErrorName(error: unknown): OpenDiagnosticErrorName {
  try {
    const name: unknown = error instanceof Error ? error.name : undefined
    return OPEN_DIAGNOSTIC_ERROR_NAMES.find((known) => known === name) ?? "other"
  } catch {
    return "other"
  }
}
export type OpenDiagnostic = { readMs: number; limitMs: number } & ({ read: "ok"; state: OpenDiagnosticRead } | { read: "timeout" } | { read: "failed"; errorName: OpenDiagnosticErrorName })

/**
 * ページの中で実行する読み取り（page.evaluate に渡すため、外の変数を参照しない）。
 * 受け付け：control.requests の件数。確定：settled（応答または例外を返した）。中止：aborted。保留：control.held の件数。
 * 領域の状態は statuses にある値だけを出し、それ以外は "other" にする。
 */
export function readOpenDiagnostic({ kinds, regions, gates, statuses }: OpenDiagnosticInput): OpenDiagnosticRead {
  const control = window.__fdReference?.control
  const held = control ? control.held() : []
  const find = (id: string) => document.querySelector(`[data-testid="${id}"]`)
  return {
    backend: control ? "present" : "absent",
    requests: control
      ? Object.fromEntries(
          kinds.map((kind) => {
            const records = control.requests(kind)
            return [kind, { received: records.length, settled: records.filter((r) => r.settled).length, aborted: records.filter((r) => r.aborted).length, held: held.filter((h) => h.kind === kind).length }]
          })
        )
      : null,
    regions: Object.fromEntries(
      regions.map((id) => {
        const el = find(id)
        const status = el?.getAttribute("data-status") ?? null
        return [id, { present: el !== null, status: status === null ? null : statuses.includes(status) ? status : "other", busy: el?.getAttribute("aria-busy") === "true" }]
      })
    ),
    gates: Object.fromEntries(gates.map((id) => [id, find(id) !== null])),
    visibility: document.visibilityState === "visible" || document.visibilityState === "hidden" ? document.visibilityState : "other",
  }
}

/** 待機を実行し、失敗した後だけ状態を記録して、元のエラーを投げ直す */
export async function withOpenDiagnostic(page: Page, wait: () => Promise<void>): Promise<void> {
  try {
    await wait()
  } catch (error) {
    await recordOpenDiagnostic(page)
    throw error
  }
}

async function recordOpenDiagnostic(page: Page) {
  const started = performance.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  let result: { read: "ok"; state: OpenDiagnosticRead } | { read: "timeout" } | { read: "failed"; errorName: OpenDiagnosticErrorName }
  try {
    const read = page.evaluate(readOpenDiagnostic, openDiagnosticInput)
    // 打ち切った後に失敗しても、未処理の例外にしない
    read.catch(() => undefined)
    const limit = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), OPEN_DIAGNOSTIC_READ_LIMIT_MS)
    })
    const value = await Promise.race([read, limit])
    result = value === "timeout" ? { read: "timeout" } : { read: "ok", state: value }
  } catch (error) {
    result = { read: "failed", errorName: openDiagnosticErrorName(error) }
  } finally {
    clearTimeout(timer)
  }
  const diagnostic: OpenDiagnostic = { ...result, readMs: Math.round(performance.now() - started), limitMs: OPEN_DIAGNOSTIC_READ_LIMIT_MS }
  try {
    const info = test.info()
    const path = info.outputPath("open-diagnostic.json")
    await writeFile(path, `${JSON.stringify(diagnostic, null, 2)}\n`)
    await info.attach("open-diagnostic", { path, contentType: "application/json" })
  } catch {
    // 記録に失敗しても、元のエラーを保つ
  }
}
