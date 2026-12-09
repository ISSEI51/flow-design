import { writeFile } from "node:fs/promises"
import type { Page, TestInfo } from "@playwright/test"

// テストだけの診断（製品のコードには含まれない）。原因の修正ではない。
// 正式の Linux の WebKit の検品で、Import の CSV の項目が「読み込んでいます」（data-status="processing"）のまま失敗する事象の記録。
// 対象：Linux の webkit・webkit-mobile project の pages-workflows-import.spec.ts の次の 2 件だけ（題名の完全一致）。
//   - formula.csv の「failed rows: …」（読み込みの完了の確認は期限なし。止まるとテストの期限 30 秒で失敗する）
//   - broken.csv の「a file with an unclosed quote …」（引用符の診断の確認は expect の既定の 5 秒で失敗する）
// 目的：止まった 1 件について、次のどれと合うかを、保存した値だけで区別できるようにする（名前は観測だけを表し、原因を示さない）。
//   - input の change が 0 回、または 2 回以上だったか
//   - File.text() が呼ばれたか、確定したか（resolved・rejected）、確定しないままか
//   - 読み込みの途中に、ページの中のどれかの AbortController が abort されたか
//   - 確定した後も、項目の data-status が processing のままか
//
// 記録の方法（page.addInitScript。本体のテストの操作・期待値・期限は変えない）
//   - document の change の capture の listener 1 つ。input[type=file] の change の時刻と、files の件数だけを数える
//   - Blob.prototype.text を包む。File のときだけ、呼び出しの時刻と、元の Promise の確定の時刻と種類を記録する。
//     包んだ関数は、元の関数を同じ this で呼び、元の Promise をそのまま返す（作り直さない、待たない）
//   - AbortController.prototype.abort を包む。最初の change の後の呼び出しの時刻と、その時点の未確定の読み込みの件数だけを記録する。
//     どの AbortController かは区別しない（ページの中のすべての abort を数える）
//   - 時刻は page.clock が置き換える前の performance.now（page-errors.ts と同じ）。保存では最初の change からの差（ms）にする
//
// テストの途中に加わる処理（対象の 2 件だけ）
//   - 同期：change の listener（React の handler より前に動く）、text と abort の包み。いずれも時刻の取得と配列への追加だけ
//   - 非同期：File.text() の呼び出しごとに、元の Promise への反応 1 つ。製品の await より先に登録されるため、確定のときに
//     製品の続きの処理より 1 つ前の microtask として動く（確定の時刻と結果を記録するだけ。DOM は読まない）。確定の時刻は変えない。
//     反応は例外を投げない（例外の name の getter が投げても固定の分類にする）ため、反応が作る派生の Promise は拒否されない
//   - 画面全体の監視（MutationObserver）、タイマー、ポーリング、Node との往復（exposeBinding）はしない。
//     矩形・スタイル・スクロールなど、レイアウトを確定させる値は読まない。項目の data-status は、失敗の後の 1 回目の読み取りでだけ
//     読む（querySelectorAll と getAttribute だけ）
//
// 保存：対象で、元の結果が想定と違った場合だけ（成功の経路では、ページの読み取りも Node のファイルの入出力もしない）
//   1. ページを 1 回読む（失敗の時点の記録と、項目の data-status・件数、visibilityState）。同時に、元の Blob.prototype.text で
//      同じ File と 1 バイトの新しい Blob を読み始める（失敗の後の読み取りが確定するか。中身は使わない）
//   2. 500 ms 待ち、ページをもう 1 回読む（失敗の後の読み取りの結果だけ）
//   各読み取りの上限は 1.5 秒、書き込みの上限は 1.5 秒。例外は外へ出さず、元の結果を変えない
// 保存しないもの：ファイルの名前・大きさ・種類・本文、input の value、解析の結果、例外の文とスタック、製品の key と連番、
//   画面の文、URL、元の error と題名と project（Playwright の結果と結果のディレクトリ名に残る）

export const IMPORT_READ_TITLES = [
  "failed rows: the CSV keeps the original columns and escapes values that a spreadsheet would run as formulas",
  "a file with an unclosed quote is refused before anything is sent",
] as const
export const IMPORT_READ_FAILURE_FILE = "import-read-after-failure.json"
const LIMIT_MS = 1500
const AFTER_FAILURE_WAIT_MS = 500
const MAX_ROWS = 8 // 初期化の script の中の上限（8）と同じ

/** 対象：Linux、webkit・webkit-mobile project、題名の完全一致（2 件）だけ */
export const importReadRecordApplies = (info: { title: string; project: { name: string } }, platform: string = process.platform) =>
  platform === "linux" && (info.project.name === "webkit" || info.project.name === "webkit-mobile") && (IMPORT_READ_TITLES as readonly string[]).includes(info.title)

type Row = Record<string, unknown>
declare global {
  interface Window {
    __fdImportReadFailureRecord?: { snapshotAndProbe: () => Row; afterFailure: () => Row }
  }
}

/** page.addInitScript に渡す。外の変数と import を参照しない */
export function importReadRecorderInitScript() {
  if (window !== window.top) return
  const LIMIT = 8
  const now = performance.now.bind(performance)
  const KNOWN = ["NotReadableError", "NotFoundError", "SecurityError", "AbortError", "EncodingError", "InvalidStateError", "TypeError", "RangeError"]
  // 例外の name の既知の値だけを返す。name の読み取りが例外を投げても（getter、Proxy など）、固定の分類 "other" を返す
  const errorName = (error: unknown) => {
    try {
      if (error === null || typeof error !== "object") return "other"
      const name = (error as { name?: unknown }).name
      return typeof name === "string" && KNOWN.includes(name) ? name : "other"
    } catch {
      return "other"
    }
  }
  // 項目の data-status と件数。失敗の後の読み取りでだけ使う（querySelectorAll と getAttribute だけ。レイアウトを確定させない）
  const item = () => {
    const items = document.querySelectorAll('[data-testid="import-file"]')
    return { items: items.length, status: items.length === 1 ? items[0].getAttribute("data-status") : null }
  }
  type Read = { at: number; settle: "resolved" | "rejected" | null; settleAt: number | null; error: string | null }
  type Probe = { state: "pending" | "resolved" | "rejected" | "threw" | "no-file"; ms: number | null; error: string | null }
  const hooks = { change: false, text: false, abort: false }
  const changes: { at: number; files: number | null }[] = []
  const reads: Read[] = []
  const aborts: { at: number; pendingReads: number; alreadyAborted: boolean }[] = []
  const dropped = { changes: 0, reads: 0, aborts: 0 }
  const counts = { abortsBeforeChange: 0, otherBlobReads: 0 }
  const installedAt = now()
  const after: { startedAt: number | null; sameFile: Probe | null; freshBlob: Probe | null } = { startedAt: null, sameFile: null, freshBlob: null }
  let lastFile: File | null = null // 失敗の後に同じ File を読み直すためだけに持つ（名前と中身は読まない）
  const pending = () => reads.filter((r) => r.settle === null).length

  try {
    document.addEventListener("change", (event) => {
      try {
        const target = event.target
        if (!(target instanceof HTMLInputElement) || target.type !== "file") return
        if (changes.length >= LIMIT) dropped.changes += 1
        else changes.push({ at: now(), files: target.files ? target.files.length : null })
      } catch {
        // 記録の失敗は、元の処理に影響させない
      }
    }, true)
    hooks.change = true
  } catch {
    // 登録できない場合は hooks.change が false のまま
  }

  const originalText = Blob.prototype.text
  try {
    Blob.prototype.text = function (this: Blob) {
      const at = now()
      const result = originalText.call(this)
      try {
        if (this instanceof File) {
          lastFile = this
          if (reads.length >= LIMIT) dropped.reads += 1
          else {
            const entry: Read = { at, settle: null, settleAt: null, error: null }
            reads.push(entry)
            // 確定の時刻と結果だけを記録する（製品の await の前に動くため、DOM は読まない）。例外を投げない
            const settle = (kind: "resolved" | "rejected", error?: unknown) => {
              try {
                entry.settleAt = now()
                entry.settle = kind
                entry.error = kind === "rejected" ? errorName(error) : null
              } catch {
                // 記録の失敗は、元の処理に影響させない
              }
            }
            void result.then(() => settle("resolved"), (error: unknown) => settle("rejected", error))
          }
        } else counts.otherBlobReads += 1
      } catch {
        // 記録の失敗は、元の処理に影響させない
      }
      return result
    }
    hooks.text = true
  } catch {
    // 包めない場合は hooks.text が false のまま
  }

  const originalAbort = AbortController.prototype.abort
  try {
    AbortController.prototype.abort = function (this: AbortController, ...args: [reason?: unknown]) {
      try {
        if (changes.length === 0) counts.abortsBeforeChange += 1
        else if (aborts.length >= LIMIT) dropped.aborts += 1
        else aborts.push({ at: now(), pendingReads: pending(), alreadyAborted: this.signal.aborted })
      } catch {
        // 記録の失敗は、元の処理に影響させない
      }
      return originalAbort.apply(this, args)
    }
    hooks.abort = true
  } catch {
    // 包めない場合は hooks.abort が false のまま
  }

  // 失敗の後の読み取り。元の Blob.prototype.text を使い、記録の reads には数えない
  const probe = (blob: Blob): Probe => {
    const started = now()
    const out: Probe = { state: "pending", ms: null, error: null }
    // 例外を投げない（派生の Promise を拒否させない）
    const settle = (state: "resolved" | "rejected", error?: unknown) => {
      try {
        out.ms = now() - started
        out.state = state
        out.error = state === "rejected" ? errorName(error) : null
      } catch {
        // 記録の失敗は、元の結果を変えない
      }
    }
    try {
      void originalText.call(blob).then(() => settle("resolved"), (error: unknown) => settle("rejected", error))
    } catch (error) {
      out.state = "threw"
      out.error = errorName(error)
    }
    return out
  }
  const copyProbe = (p: Probe | null) => (p ? { ...p } : null)

  window.__fdImportReadFailureRecord = {
    // 失敗の時点の記録を写してから、失敗の後の読み取りを始める
    snapshotAndProbe: () => {
      const snapshot = {
        installedAt, hooks: { ...hooks }, dropped: { ...dropped }, ...counts,
        changes: changes.map((c) => ({ ...c })), reads: reads.map((r) => ({ ...r })), aborts: aborts.map((a) => ({ ...a })),
        final: { at: now(), ...item(), visibility: document.visibilityState },
      }
      after.startedAt = now()
      after.sameFile = lastFile ? probe(lastFile) : { state: "no-file", ms: null, error: null }
      after.freshBlob = probe(new Blob(["x"]))
      return snapshot
    },
    afterFailure: () => ({ startedAt: after.startedAt, at: now(), sameFile: copyProbe(after.sameFile), freshBlob: copyProbe(after.freshBlob) }),
  }
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)
const int = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null)
const bool = (v: unknown) => (typeof v === "boolean" ? v : null)
const member = (v: unknown, values: readonly string[]) => (typeof v === "string" && values.includes(v) ? v : null)
const rows = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max).map((x) => (x && typeof x === "object" ? (x as Row) : {})) : [])
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Row) : {})
const ms = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10)
const STATUS = ["processing", "done", "error", "canceled", "uploading", "validating"] as const
const ERRORS = ["NotReadableError", "NotFoundError", "SecurityError", "AbortError", "EncodingError", "InvalidStateError", "TypeError", "RangeError", "other"] as const
const status = (v: unknown) => (v === null ? null : (member(v, STATUS) ?? "other"))
const probeOut = (v: unknown) => {
  if (v === null || v === undefined) return null
  const p = obj(v)
  return { state: member(p.state, ["pending", "resolved", "rejected", "threw", "no-file"]), ms: ms(num(p.ms)), error: member(p.error, ERRORS) }
}

/** ページから読んだ値を、決めた項目と値だけにする。時刻は最初の change（なければ記録の開始）からの差 */
export function sanitizeImportReadRecord(rawSnapshot: unknown, rawAfter: unknown) {
  const s = obj(rawSnapshot)
  const changes = rows(s.changes, MAX_ROWS)
  const reads = rows(s.reads, MAX_ROWS)
  const aborts = rows(s.aborts, MAX_ROWS)
  const base = num(changes[0]?.at) ?? num(s.installedAt)
  const rel = (v: unknown) => (num(v) !== null && base !== null ? ms((v as number) - base) : null)
  const hooks = obj(s.hooks)
  const dropped = obj(s.dropped)
  const final = obj(s.final)
  const after = obj(rawAfter)
  return {
    hooks: { change: bool(hooks.change), text: bool(hooks.text), abort: bool(hooks.abort) },
    dropped: { changes: int(dropped.changes), reads: int(dropped.reads), aborts: int(dropped.aborts) },
    installedToFirstChangeMs: num(changes[0]?.at) !== null && num(s.installedAt) !== null ? ms((changes[0].at as number) - (s.installedAt as number)) : null,
    changes: changes.map((c) => ({ atMs: rel(c.at), files: int(c.files) })),
    reads: reads.map((r, i) => {
      const at = num(r.at)
      const settleAt = num(r.settleAt)
      return {
        order: i + 1, startMs: rel(r.at), settle: member(r.settle, ["resolved", "rejected"]), settleMs: rel(r.settleAt),
        durationMs: at !== null && settleAt !== null ? ms(settleAt - at) : null, error: member(r.error, ERRORS),
      }
    }),
    otherBlobReads: int(s.otherBlobReads),
    abortsBeforeFirstChange: int(s.abortsBeforeChange),
    aborts: aborts.map((a) => ({ atMs: rel(a.at), pendingReads: int(a.pendingReads), alreadyAborted: bool(a.alreadyAborted) })),
    final: { atMs: rel(final.at), items: int(final.items), status: status(final.status), visibility: member(final.visibility, ["visible", "hidden"]) ?? (final.visibility === undefined ? null : "other") },
    afterFailure: after.startedAt === undefined
      ? null
      : { waitedMs: ms(num(after.at) !== null && num(after.startedAt) !== null ? (after.at as number) - (after.startedAt as number) : null), sameFile: probeOut(after.sameFile), freshBlob: probeOut(after.freshBlob) },
  }
}

type Sanitized = ReturnType<typeof sanitizeImportReadRecord>

/** 保存した値だけから、観測の名前を 1 つ決める（原因は示さない）。値が欠けた場合と上限を超えた場合は、その名前にする */
export function observeImportRead(c: Sanitized) {
  if (c.hooks.change !== true || c.hooks.text !== true || c.hooks.abort !== true) return "recorder-incomplete"
  if ((c.dropped.changes ?? 1) > 0 || (c.dropped.reads ?? 1) > 0 || (c.dropped.aborts ?? 1) > 0) return "records-truncated"
  if (c.changes.length === 0) return "no-change"
  if (c.changes.length > 1) return "multiple-changes"
  if (c.reads.length === 0) return "no-read"
  if (c.reads.length > 1) return "multiple-reads"
  const read = c.reads[0]
  if (read.settle === null) return "read-pending"
  if (read.settle === "rejected") return "read-rejected"
  if (c.aborts.some((a) => (a.pendingReads ?? 0) > 0)) return "read-settled-abort-while-pending"
  if (c.final.items !== 1) return "read-settled-item-count-not-1"
  return c.final.status === "processing" ? "read-settled-still-processing" : `read-settled-status-${c.final.status ?? "none"}`
}

async function bounded<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  // work の拒否は、上限を過ぎた後も Promise.race の反応が受け取る（別の catch は要らない）
  return Promise.race([
    work,
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), LIMIT_MS) }),
  ]).finally(() => { if (timer) clearTimeout(timer) })
}

/** afterEach で、対象で予期しない結果のときだけ呼ぶ。2 回の evaluate（各上限 1.5 秒）、500 ms の待ち、書き込み（上限 1.5 秒）。例外は外へ出さない */
export async function saveImportReadFailure(page: Pick<Page, "evaluate">, info: Pick<TestInfo, "outputPath">): Promise<void> {
  const reasonOf = (error: unknown) => (error instanceof Error && error.message === "timeout" ? "timeout" : "evaluate-failed")
  let capture: Row
  try {
    const snapshot = await bounded(page.evaluate(() => window.__fdImportReadFailureRecord?.snapshotAndProbe() ?? null))
    if (!snapshot) capture = { ok: false, reason: "recorder-absent" }
    else {
      await new Promise((resolve) => setTimeout(resolve, AFTER_FAILURE_WAIT_MS))
      let afterFailure: unknown = null
      let afterFailureRead = "ok"
      try {
        afterFailure = await bounded(page.evaluate(() => window.__fdImportReadFailureRecord?.afterFailure() ?? null))
      } catch (error) {
        afterFailureRead = reasonOf(error)
      }
      const sanitized = sanitizeImportReadRecord(snapshot, afterFailure)
      capture = { ok: true, reason: null, observation: observeImportRead(sanitized), afterFailureRead, ...sanitized }
    }
  } catch (error) {
    capture = { ok: false, reason: reasonOf(error) }
  }
  try {
    // 元の error、題名、project は Playwright の結果と結果のディレクトリ名に残るので書かない
    await writeFile(info.outputPath(IMPORT_READ_FAILURE_FILE), `${JSON.stringify({ version: 1, capture })}\n`, { flag: "wx", mode: 0o600, signal: AbortSignal.timeout(LIMIT_MS) })
  } catch {
    // 記録できなくても、元の結果を変えない
  }
}
