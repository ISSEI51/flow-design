import { writeFile } from "node:fs/promises"
import type { Page, TestInfo } from "@playwright/test"

import { installReauthFailureProbe, sanitizeReauthFailure } from "./reauth-failure-diagnostic"

// テストだけの診断（製品のコードには含まれない）。正式の Linux の WebKit の検品で、対象の test が失敗した場合の記録を保存する。
// 対象：Linux の WebKit project の pages-settings-profile.spec.ts の次の 2 件だけ（題名の完全一致）。ページの中の記録と、保存の条件は 2 件で同じ。
//   - :478「a status query sent before the change is executed …」
//   - :455「a late response of an earlier change does not overwrite …」。保存の値の最後に classification を 1 つ加える（下の classifyLateChangeFailure）
// 目的（:478）：照会のボタンを押した後に、照会（operations.status）の保留の件数が 0 のまま失敗する場合に、次を区別する。
//   - 押下の各段階（pointerdown、mouseup、click）が照会のボタンに届いたか、その順序
//   - click の処理の中で照会が送られたか（handler の実行。React の root の listener は document の bubble より前に動く）
//   - 記録そのものが欠けたか（初期化スクリプトがない、文書が変わった、読み取りの失敗）
// 目的（:455）：:464 で、照会のボタンを押した後も最初の不明の文のままで失敗する場合に、H1a・H1b・H2 を区別する（判断は classifyLateChangeFailure）。
//   記録は :478 と同じもの（押下の各段階、照会の件数、ボタンと password-status の要素の連番）を使い、新しい値は記録しない
//
// - H1a：click が照会のボタンに届かなかった。H1b：click は届いたが、click の処理の中で照会が送られなかった。
//   H2：照会が送られた後に、password-status が別の要素になった（作り直された）。画面全体の作り直し（H2a）か、
//   PasswordSection だけの作り直し（H2b）かは、要素の連番では区別できないため、subtype を undetermined（未確定）にする
//
// - :410 の診断（reauth-failure-diagnostic.ts）は変えない。その初期化スクリプト（click の capture・bubble と UI の分類）と
//   sanitizeReauthFailure（保存の schema）を、そのまま再利用する。保存のファイルは :410 と別にする
// - document の listener は計 6 つである。追加の 4 つ（pointerdown・mouseup・click の capture と、click の bubble）と、
//   再利用する :410 の初期化スクリプトの 2 つ（click の capture と bubble）。照会のボタンの click では、React の handler の前に
//   診断の callback が 2 つ（:410 と追加の capture）動く。対象の test が成功する場合も、これらの記録用の callback は押下のたびに動く。
//   画面全体の監視（MutationObserver、タイマー、ポーリング）はしない。照会のボタンが文書に現れる前の押下は、件数だけを数える
// - 各時点で記録するのは、既知の分類、ページの中だけの要素の連番、最初の記録からの相対時刻、件数、真偽値だけである。
//   入力値、パスワード、payload、操作 ID、利用者・組織の ID、画面の文、例外の文、selector、URL は保存しない
// - 保存は、対象で、元の結果が想定と違った場合だけ。読み取りに失敗した場合も、その分類だけを保存する（記録の欠落を区別するため）。
//   例外は外へ出さない。成功の経路では、Node のファイルの入出力も、ページの読み取りもしない

export const PROFILE_STATUS_QUERY_TITLE = "a status query sent before the change is executed is not reported as 'not changed' even if the change finishes first"
export const PROFILE_LATE_CHANGE_TITLE = "a late response of an earlier change does not overwrite the record of a newer change"
/** :455 の判断の対象の断言：照会のボタンの押下の後の「パスワードを変更しました」（宣言の行 + 9。:464） */
export const LATE_CHANGE_FAILED_OFFSET = 9
export const PROFILE_STATUS_QUERY_FILE = "profile-status-query-diagnostic.json"
export const PROFILE_STATUS_QUERY_LIMIT_MS = 1500
export const PROFILE_STATUS_QUERY_ENTRIES = 12
const SPEC_FILE = "pages-settings-profile.spec.ts"

type Row = Record<string, unknown>
type TargetInfo = { project: { name: string }; title: string }
type ResultInfo = TargetInfo & { status?: string; expectedStatus: string }

/** 対象：Linux、webkit project、題名の完全一致（:478 と :455 の 2 件）。:410 と、ほかの project・OS・題名は対象にしない */
export function isProfileStatusQueryTarget(info: TargetInfo, platform: string = process.platform) {
  return platform === "linux" && info.project.name === "webkit" && (info.title === PROFILE_STATUS_QUERY_TITLE || info.title === PROFILE_LATE_CHANGE_TITLE)
}

/** 保存するか：対象（Linux の条件を含む）で、元の結果が想定と違った場合だけ。結果の条件は :410 と同じだが、:410 の hooks には OS の条件がない */
export function shouldSaveProfileStatusQuery(info: ResultInfo, platform: string = process.platform) {
  return isProfileStatusQueryTarget(info, platform) && info.status !== info.expectedStatus
}

declare global {
  interface Window {
    __fdProfileStatusQueryProbe?: { read: () => Row }
  }
}

// 追加の初期化スクリプト。:410 の初期化スクリプトの後に登録する（同じ文書で、その ui() の分類と要素の番号を使う）。
// 外の変数と import を参照しない（Playwright が関数の文字列にして送る）
function pressProbe(limit: number) {
  if (window !== window.top) return
  const BUTTON = "[data-testid=password-verify-row]"
  const entries: Record<string, unknown>[] = []
  let t0: number | null = null
  let seq = 0
  let dropped = 0
  let ignored = 0
  const focus = () => {
    const active = document.activeElement
    if (!active) return "none"
    if (active === document.body) return "body"
    return active.closest(BUTTON) ? "verify-button" : "other"
  }
  // 照会の件数と保留の件数（模擬のバックエンドの検品用の読み取り。値は数えるだけ）
  const counts = () => {
    const control = window.__fdReference?.control
    if (!control) return { statusQueries: null, heldStatus: null }
    return { statusQueries: control.requests("operations.status").length, heldStatus: control.held().filter((h) => h.kind === "operations.status").length }
  }
  const state = () => {
    const ui: Row = window.__fdReauthFailureProbe?.ui() ?? {}
    return { buttonPresent: document.querySelector(BUTTON) !== null, focus: focus(), category: ui.category ?? null, buttonId: ui.buttonId ?? null, statusId: ui.statusId ?? null, ...counts() }
  }
  const note = (type: "pointerdown" | "mouseup" | "click", phase: "capture" | "bubble", event: MouseEvent) => {
    // 照会のボタンが一度も現れていない間（作り直しの前の Dialog の操作など）は、件数だけを数える
    if (t0 === null && document.querySelector(BUTTON) === null) {
      ignored += 1
      return
    }
    const now = performance.now()
    if (t0 === null) t0 = now
    seq += 1
    if (entries.length >= limit) {
      dropped += 1
      return
    }
    const target = event.target instanceof Element ? event.target : null
    entries.push({
      seq,
      type,
      phase,
      dt: now - t0,
      inButton: target !== null && target.closest(BUTTON) !== null,
      trusted: event.isTrusted,
      finite: Number.isFinite(event.clientX) && Number.isFinite(event.clientY),
      ...state(),
    })
  }
  document.addEventListener("pointerdown", (event) => note("pointerdown", "capture", event), true)
  document.addEventListener("mouseup", (event) => note("mouseup", "capture", event), true)
  document.addEventListener("click", (event) => note("click", "capture", event), true)
  document.addEventListener("click", (event) => note("click", "bubble", event))
  window.__fdProfileStatusQueryProbe = {
    read: () => {
      const navigation = typeof performance.getEntriesByType === "function" ? (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined) : undefined
      return {
        armed: t0 !== null,
        ignored,
        dropped,
        entries: entries.slice(),
        final: { dt: t0 === null ? null : performance.now() - t0, ...state() },
        document: { ms: performance.now(), navigationType: navigation?.type ?? null },
      }
    },
  }
}

// beforeEach で登録した時刻（Node の時計）。保存の時の経過時間だけに使い、時刻そのものは保存しない
const installedAt = new WeakMap<object, number>()

/** beforeEach から呼ぶ。準備の失敗は外へ出さない（記録の present が false になる） */
export async function installProfileStatusQueryProbe(page: Pick<Page, "addInitScript">) {
  installedAt.set(page, Date.now())
  try {
    await installReauthFailureProbe(page as Page)
    await page.addInitScript(pressProbe, PROFILE_STATUS_QUERY_ENTRIES)
  } catch {
    // 診断の準備の失敗で、元の結果を変えない
  }
}

// ---------------------------------------------------------------- 保存の前の選別（Node）

const categories = new Set(["absent", "initial-unknown", "verifying", "post-unknown", "changed", "not-applied", "other"])
const statuses = new Set(["passed", "failed", "timedOut", "skipped", "interrupted"])
const platforms = new Set(["linux", "darwin", "win32"])
const reasons = new Set(["timeout", "page-closed", "error"])
const types = new Set(["pointerdown", "mouseup", "click"])
const phases = new Set(["capture", "bubble"])
const focuses = new Set(["verify-button", "body", "other", "none"])
const navigationTypes = new Set(["navigate", "reload", "back_forward", "prerender"])
const integer = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null)
const boolean = (v: unknown) => (typeof v === "boolean" ? v : null)
const member = (v: unknown, set: Set<string>) => (typeof v === "string" && set.has(v) ? v : null)
/** 相対時刻（ms）。有限、0 以上、10 分以下だけ。0.1ms に丸める */
const relative = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 600_000 ? Math.round(v * 10) / 10 : null)
/** 経過時間（ms）。有限、0 以上、1 時間以下だけ。1ms に丸める */
const duration = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 3_600_000 ? Math.round(v) : null)
const object = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {})
const state = (v: unknown) => {
  const s = object(v)
  return {
    buttonPresent: boolean(s.buttonPresent),
    focus: member(s.focus, focuses),
    category: member(s.category, categories),
    buttonId: integer(s.buttonId),
    statusId: integer(s.statusId),
    statusQueries: integer(s.statusQueries),
    heldStatus: integer(s.heldStatus),
  }
}
const entry = (v: unknown) => {
  const e = object(v)
  return { seq: integer(e.seq), type: member(e.type, types), phase: member(e.phase, phases), dt: relative(e.dt), inButton: boolean(e.inButton), trusted: boolean(e.trusted), finite: boolean(e.finite), ...state(e) }
}

/** 失敗した断言の行（spec の stack の行番号だけ。文は読まない）。テストの宣言の行からの差も返す */
function failedAt(errors: readonly { stack?: string }[] | undefined, testLine: unknown) {
  const pattern = new RegExp(`${SPEC_FILE.replace(/\./g, "\\.")}:(\\d+):\\d+`)
  for (const error of errors ?? []) {
    const match = typeof error.stack === "string" ? pattern.exec(error.stack) : null
    if (!match) continue
    const line = integer(Number(match[1]))
    const start = integer(testLine)
    return { failedLine: line, testLine: start, offset: line !== null && start !== null && line >= start ? line - start : null }
  }
  return { failedLine: null, testLine: integer(testLine), offset: null }
}

export type ProfileStatusQueryContext = {
  status?: string
  expectedStatus?: string
  errors?: readonly { stack?: string }[]
  line?: number
  platform?: string
  read?: { ok?: boolean; reason?: string | null; ms?: number }
  sinceInstallMs?: number | null
  /** テストの題名。:455 の場合だけ classification を加える（題名そのものは保存しない） */
  title?: string
}

/** ページから読んだ値と、テストの結果から、保存する値だけを作る（読み取りに失敗した場合は raw が null） */
export function sanitizeProfileStatusQuery(raw: unknown, context: ProfileStatusQueryContext) {
  const value = object(raw)
  const added = object(value.added)
  const doc = object(added.document)
  const safe = {
    kind: "profile-status-query-diagnostic",
    version: 1,
    platform: typeof context.platform === "string" ? (platforms.has(context.platform) ? context.platform : "other") : null,
    read: { ok: boolean(context.read?.ok), reason: member(context.read?.reason, reasons), ms: duration(context.read?.ms) },
    sinceInstallMs: duration(context.sinceInstallMs),
    test: { status: member(context.status, statuses), expected: member(context.expectedStatus, statuses), errors: integer(context.errors?.length), ...failedAt(context.errors, context.line) },
    base: sanitizeReauthFailure(value.base),
    added: {
      present: boolean(value.addedPresent),
      armed: boolean(added.armed),
      ignoredBeforeArmed: integer(added.ignored),
      droppedEntries: integer(added.dropped),
      entries: Array.isArray(added.entries) ? added.entries.slice(0, PROFILE_STATUS_QUERY_ENTRIES).map(entry) : [],
      final: { dt: relative(object(added.final).dt), ...state(added.final) },
      document: { ms: duration(doc.ms), navigationType: member(doc.navigationType, navigationTypes) },
    },
  }
  return context.title === PROFILE_LATE_CHANGE_TITLE ? { ...safe, classification: classifyLateChangeFailure(safe) } : safe
}

type LateChangeInput = {
  read: { ok: boolean | null }
  test: { offset: number | null }
  base: ReturnType<typeof sanitizeReauthFailure>
  added: { present: boolean | null; armed: boolean | null; ignoredBeforeArmed: number | null; droppedEntries: number | null; entries: ReturnType<typeof entry>[]; final: ReturnType<typeof state>; document: { navigationType: string | null } }
}

/**
 * :455 の失敗を、保存する値だけで分類する。結果は H1a・H1b・H2・unclassifiable（分類不能）と、固定の理由の符号だけ。
 * 分類不能：:464 以外の失敗、記録の欠落（読み取りの失敗、初期化スクリプトがない、文書が変わった、押下の記録がない・あふれた、値がない）、
 * 前提の違い（1 つ目の変更が実行済みで応答だけを保留、click の前の照会 0 件、最後が最初の不明の文、押下は 1 回）、記録どうしの矛盾
 */
export function classifyLateChangeFailure(safe: LateChangeInput) {
  const done = (result: "H1a" | "H1b" | "H2" | "unclassifiable", reason: string) => ({ table: "late-change-response", version: 1, result, subtype: result === "H2" ? "undetermined" : null, reason })
  const { base, added } = safe
  const final = added.final
  if (safe.test.offset !== LATE_CHANGE_FAILED_OFFSET) return done("unclassifiable", "failed-elsewhere")
  if (safe.read.ok !== true) return done("unclassifiable", "read-failed")
  if (base.recorderPresent !== true || added.present !== true || added.ignoredBeforeArmed === null || added.droppedEntries === null) return done("unclassifiable", "recorder-missing")
  // 照会のボタンが現れる前に、Dialog を開く押下と変更を送る押下がある（同じ文書なら 1 件以上を数えている）
  if (added.document.navigationType !== "navigate" || added.ignoredBeforeArmed === 0) return done("unclassifiable", "document-replaced")
  if (added.armed !== true) return done("unclassifiable", "no-entry-after-button")
  if (added.droppedEntries > 0) return done("unclassifiable", "entries-dropped")
  if (base.held.filter((h) => h.kind === "auth.change-password" && h.stage === "before-respond").length !== 1) return done("unclassifiable", "precondition-change-not-held")
  if (base.journal.state !== "applied") return done("unclassifiable", "precondition-journal-not-applied")
  if (final.category !== "initial-unknown") return done("unclassifiable", "final-not-initial-unknown")
  const pressAt = added.entries.findIndex((e) => e.type === "pointerdown")
  if (pressAt < 0) return done("unclassifiable", "no-pointerdown")
  if (added.entries.filter((e) => e.type === "pointerdown").length > 1) return done("unclassifiable", "extra-press")
  const press = added.entries[pressAt]
  const after = added.entries.slice(pressAt + 1)
  const captureAt = after.findIndex((e) => e.type === "click" && e.phase === "capture")
  const capture = captureAt < 0 ? undefined : after[captureAt]
  const bubble = captureAt < 0 ? undefined : after.slice(captureAt + 1).find((e) => e.type === "click" && e.phase === "bubble")
  if (press.inButton === null || press.statusQueries === null || final.statusQueries === null || base.statusQueryCount === null) return done("unclassifiable", "values-missing")
  if (press.statusQueries !== 0) return done("unclassifiable", "precondition-query-before-click")
  const queried = final.statusQueries > 0 || base.statusQueryCount > 0
  // H1a：click が照会のボタンに届かなかった（届かないのに照会がある場合は矛盾）
  const missed = press.inButton === false ? "press-elsewhere" : !capture ? "click-missing" : capture.inButton === false ? "click-elsewhere" : null
  if (missed) return queried ? done("unclassifiable", "contradiction-query-without-click") : done("H1a", missed)
  if (!capture || capture.inButton !== true || capture.statusQueries === null) return done("unclassifiable", "values-missing")
  if (capture.statusQueries !== 0) return done("unclassifiable", "precondition-query-before-click")
  if (!bubble) return done("unclassifiable", "bubble-missing")
  if (bubble.inButton !== true || bubble.statusQueries === null || capture.statusId === null || final.statusId === null) return done("unclassifiable", "values-missing")
  // H1b：click の処理（React の root の listener。document の bubble より前）の後も、照会が 0 件
  if (bubble.statusQueries === 0) return queried ? done("unclassifiable", "contradiction-query-after-click") : done("H1b", "click-without-query")
  // H2：click の処理の中で照会が送られ、その後に password-status が別の要素になった（同じ要素のままなら、最初の不明の文に戻る経路がなく矛盾）
  return final.statusId !== capture.statusId ? done("H2", "query-then-status-replaced") : done("unclassifiable", "contradiction-query-status-kept")
}

type SaveInfo = Pick<TestInfo, "outputPath" | "status" | "expectedStatus" | "line" | "title"> & { errors: readonly { stack?: string }[] }
const TIMEOUT = Symbol("diagnostic evaluation timeout")

/**
 * afterEach から、元の結果が想定と違った場合だけ呼ぶ。ページを 1 回だけ読み、上限（1500ms）で打ち切る。
 * :410 の saveReauthFailure と同じ値（base）と、追加の記録（added）を、同じ 1 回の読み取りで得る。
 * 読み取りに失敗した場合も、失敗の分類（timeout、page-closed、error）だけを保存する。例外は外へ出さない
 */
export async function saveProfileStatusQueryFailure(page: Pick<Page, "evaluate"> & { isClosed?: () => boolean }, info: SaveInfo, limitMs = PROFILE_STATUS_QUERY_LIMIT_MS) {
  const started = Date.now()
  let raw: unknown = null
  let reason: "timeout" | "page-closed" | "error" | null = null
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    raw = await Promise.race([
      page.evaluate(() => {
        // base：reauth-failure-diagnostic.ts の saveReauthFailure の読み取りと同じ（sanitizeReauthFailure が選ぶ値）
        const probe = window.__fdReauthFailureProbe
        const control = window.__fdReference?.control
        const selected = control?.requests().filter((r) => r.kind === "auth.reauthenticate" || r.kind === "auth.change-password" || r.kind === "operations.status") ?? []
        const changes = selected.filter((r) => r.kind === "auth.change-password")
        const change = changes[0]
        const journal = change?.operationId ? control?.operations().find((o) => o.id === change.operationId) : undefined
        const added = window.__fdProfileStatusQueryProbe
        return {
          base: {
            recorderPresent: !!probe, droppedEvents: probe?.dropped ?? 0, events: probe?.events ?? [], ui: probe?.ui() ?? {},
            pointerDownCount: window.__fdPointer?.down ?? null, changeCount: changes.length,
            statusQueryCount: selected.filter((r) => r.kind === "operations.status").length,
            requests: selected.slice(-20).map((r) => ({ seq: r.seq, kind: r.kind, scope: r.workspaceId === null ? "personal" : "workspace", executed: r.executed, settled: r.settled, aborted: r.aborted, failure: r.failure, sameOperation: r.kind === "operations.status" && !!change?.operationId ? r.key === change.operationId : null })),
            held: control?.held().filter((h) => h.kind === "auth.reauthenticate" || h.kind === "auth.change-password" || h.kind === "operations.status").slice(-20).map((h) => ({ seq: h.seq, kind: h.kind, stage: h.stage, scope: h.workspaceId === null ? "personal" : "workspace" })) ?? [],
            journal: { state: journal?.status ?? "none", scopeMatches: journal ? journal.workspaceId === null : null, userMatches: journal && change ? journal.userId === change.userId : null, kindMatches: journal ? journal.kind === "auth.change-password" : null },
          },
          addedPresent: !!added,
          added: added?.read() ?? null,
        }
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(TIMEOUT), limitMs)
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer)
    })
  } catch (error) {
    raw = null
    let closed = false
    try {
      closed = page.isClosed?.() === true
    } catch {
      closed = false
    }
    reason = error === TIMEOUT ? "timeout" : closed ? "page-closed" : "error"
  }
  try {
    const since = installedAt.get(page)
    const safe = sanitizeProfileStatusQuery(raw, {
      status: info.status,
      expectedStatus: info.expectedStatus,
      errors: info.errors,
      line: info.line,
      platform: process.platform,
      read: { ok: reason === null, reason, ms: Date.now() - started },
      sinceInstallMs: since === undefined ? null : started - since,
      title: info.title,
    })
    await writeFile(info.outputPath(PROFILE_STATUS_QUERY_FILE), JSON.stringify(safe), { flag: "wx", mode: 0o600, signal: AbortSignal.timeout(limitMs) })
  } catch {
    // 元の失敗を置き換えない（書き込みの失敗、既存のファイル、上限を含む）
  }
}
