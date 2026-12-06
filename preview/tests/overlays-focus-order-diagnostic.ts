import { writeFile } from "node:fs/promises"

import type { Page, TestInfo } from "@playwright/test"

import { OPEN_DIAGNOSTIC_READ_LIMIT_MS, openDiagnosticErrorName, type OpenDiagnosticErrorName } from "./analytics-open-diagnostic"

// テスト専用・非出荷：overlays.spec.ts の「focus guards › continuous Tab at key-repeat speed (30ms) does not reach the page behind」
// （:1466）の、Tab と focus の順序の記録。overlays.spec.ts の末尾の recordFocusWithOrder と、describe「focus guards」の
// afterEach だけが使う。
//
// 対象：Linux、webkit project、titlePath（ファイル、describe、題名）の完全一致だけ。ほかの OS、project、test では、
//   ページの操作もファイルの入出力もしない。
// 開始の時点：元の recordFocus（document の focusin の記録）の evaluate の直後、最初の Tab の前。
// ページに加えるもの：window の capture の listener 5 つ（keydown、focusin、focusout、blur、focus）と、window.__fdFocusOrder。
//   listener は配列に記録するだけで、preventDefault / stopPropagation、focus() / blur()、document.activeElement の変更、
//   requestAnimationFrame の置き換え、タイマー、MutationObserver を使わない。イベントの配送、Tab の順序、描画は変えない。
// requestAnimationFrame 自体は観測しない。guard から中へ focus を戻す処理（Base UI の enqueueFocus）は、その結果の
//   focusout / focusin としてだけ現れ、どのフレームのどの callback で実行されたかは、この記録から分からない。
// 記録するもの：イベントの種類、開始からの相対時刻（ms、0.1ms に丸める）、対象と relatedTarget の区分
//   （popup / guard / body / background / other。relatedTarget がなければ null）、keydown が Tab か・Shift か・isTrusted か、
//   既定の動作が止められたか（読み取りの時点）。window の blur / focus は、対象が window のものだけ。上限は 160 件で、
//   超えた分は件数だけを数える。読み取りの時点の document.activeElement の区分と document.hasFocus() も記録する（読むだけ）。
// 区分の基準：guard は data-base-ui-focus-guard を持つ要素、popup は Drawer（data-testid="drawer-share"）が含む要素、
//   body は document.body、background はそれ以外の要素、other は要素でない対象（window、document）。
//   元の focusLeaks（popup の外で guard でない要素を漏れとする）と、3d8eba0 の非出荷の listener-timeline.ts の区分に合わせた。
// 記録しないもの：要素の名前・ID・文言・属性、URL、画面の文、エラーの文。漏れた要素の説明は、元の focusLeaks の断言の文に出る。
// 保存：afterEach で、対象の test の結果が想定と違った場合だけ、ページを 1 回読み（1.5 秒で打ち切る）、test の出力の
//   focus-order.json に書いて添付する。成功した場合は、ページを読まず、ファイルも作らない。
//   読み取り、書き込み、添付の失敗は外へ出さない（元のエラーと結果を変えない）。
// 再利用：読み取りの上限と、例外の名前の分類は analytics-open-diagnostic.ts のものを使う。保存の手順（Promise.race で打ち切り、
//   writeFile と添付、失敗は握りつぶす）も同じ形にした。

export const FOCUS_ORDER_TITLE_PATH = ["overlays.spec.ts", "focus guards", "continuous Tab at key-repeat speed (30ms) does not reach the page behind"] as const
export const FOCUS_ORDER_FILE = "focus-order.json"
export const FOCUS_ORDER_ATTACHMENT = "focus-order"
export const FOCUS_ORDER_LIMIT_MS = OPEN_DIAGNOSTIC_READ_LIMIT_MS
export const FOCUS_ORDER_MAX_EVENTS = 160

/** ページの中の関数に引数で渡す値 */
export const focusOrderInput = { popupSelector: '[data-testid="drawer-share"]', maxEvents: FOCUS_ORDER_MAX_EVENTS }
export type FocusOrderInput = typeof focusOrderInput

export const FOCUS_ORDER_ZONES = ["popup", "guard", "body", "background", "other"] as const
export type FocusOrderZone = (typeof FOCUS_ORDER_ZONES)[number]
export const FOCUS_ORDER_KINDS = ["keydown", "focusin", "focusout", "window-blur", "window-focus"] as const
export type FocusOrderKind = (typeof FOCUS_ORDER_KINDS)[number]

type TargetInfo = { titlePath: readonly string[]; project: { name: string } }

/** 対象：Linux、webkit project、titlePath の完全一致 */
export function isFocusOrderTarget(info: TargetInfo, platform: string = process.platform) {
  return (
    platform === "linux" &&
    info.project.name === "webkit" &&
    info.titlePath.length === FOCUS_ORDER_TITLE_PATH.length &&
    FOCUS_ORDER_TITLE_PATH.every((part, i) => info.titlePath[i] === part)
  )
}

declare global {
  interface Window {
    __fdFocusOrder?: { read: () => unknown }
  }
}

/** ページの中で実行する記録の開始（page.evaluate に渡すため、外の変数を参照しない）。同じ文書では 1 回だけ登録する */
export function startFocusOrder({ popupSelector, maxEvents }: FocusOrderInput) {
  if (window.__fdFocusOrder) return false
  const t0 = performance.now()
  const events: Record<string, unknown>[] = []
  const keys: KeyboardEvent[] = []
  let dropped = 0
  const zone = (node: EventTarget | null) => {
    if (!(node instanceof Element)) return "other"
    if (node.hasAttribute("data-base-ui-focus-guard")) return "guard"
    if (node === document.body) return "body"
    const popup = document.querySelector(popupSelector)
    return popup !== null && popup.contains(node) ? "popup" : "background"
  }
  const add = (event: Record<string, unknown>) => {
    if (events.length >= maxEvents) {
      dropped += 1
      return false
    }
    events.push(event)
    return true
  }
  window.addEventListener(
    "keydown",
    (e) => {
      const dt = performance.now() - t0
      if (add({ kind: "keydown", dt, zone: zone(e.target), tab: e.key === "Tab", shift: e.shiftKey, trusted: e.isTrusted, ki: keys.length })) keys.push(e)
    },
    true
  )
  for (const kind of ["focusin", "focusout"] as const) {
    window.addEventListener(
      kind,
      (e) => {
        const dt = performance.now() - t0
        add({ kind, dt, zone: zone(e.target), related: e.relatedTarget === null ? null : zone(e.relatedTarget) })
      },
      true
    )
  }
  for (const type of ["blur", "focus"] as const) {
    window.addEventListener(
      type,
      (e) => {
        if (e.target !== window) return
        const dt = performance.now() - t0
        add({ kind: `window-${type}`, dt })
      },
      true
    )
  }
  window.__fdFocusOrder = {
    read: () => ({
      dropped,
      events: events.map(({ ki, ...rest }) => (typeof ki === "number" ? { ...rest, prevented: keys[ki].defaultPrevented } : rest)),
      final: { dt: performance.now() - t0, active: document.activeElement === null ? null : zone(document.activeElement), hasFocus: document.hasFocus() },
    }),
  }
  return true
}

/** 元の recordFocus の直後に呼ぶ。対象でなければ何もしない。開始の失敗は外へ出さない（保存の時に recorder が absent になる） */
export async function startFocusOrderIfTarget(page: Pick<Page, "evaluate">, info: TargetInfo, platform: string = process.platform) {
  if (!isFocusOrderTarget(info, platform)) return
  try {
    await page.evaluate(startFocusOrder, focusOrderInput)
  } catch {
    // 記録の開始の失敗で、元の結果を変えない
  }
}

// ---------------------------------------------------------------- 保存の前の選別（Node）

export type FocusOrderEvent =
  | { kind: "keydown"; dt: number | null; zone: FocusOrderZone | null; tab: boolean | null; shift: boolean | null; trusted: boolean | null; prevented: boolean | null }
  | { kind: "focusin" | "focusout"; dt: number | null; zone: FocusOrderZone | null; related: FocusOrderZone | null }
  | { kind: "window-blur" | "window-focus" | null; dt: number | null }
export type FocusOrderRead = { read: "ok"; raw: unknown } | { read: "timeout" } | { read: "failed"; errorName: OpenDiagnosticErrorName }

const STATUSES = ["passed", "failed", "timedOut", "skipped", "interrupted"] as const
const object = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const member = <T extends string>(v: unknown, list: readonly T[]) => (list.find((item) => item === v) ?? null)
const boolean = (v: unknown) => (typeof v === "boolean" ? v : null)
const count = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null)
/** 相対時刻（ms）。有限、0 以上、10 分以下だけ。0.1ms に丸める */
const relative = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 600_000 ? Math.round(v * 10) / 10 : null)

function focusOrderEvent(v: unknown): FocusOrderEvent {
  const e = object(v)
  const kind = member(e.kind, FOCUS_ORDER_KINDS)
  const dt = relative(e.dt)
  if (kind === "keydown") return { kind, dt, zone: member(e.zone, FOCUS_ORDER_ZONES), tab: boolean(e.tab), shift: boolean(e.shift), trusted: boolean(e.trusted), prevented: boolean(e.prevented) }
  if (kind === "focusin" || kind === "focusout") return { kind, dt, zone: member(e.zone, FOCUS_ORDER_ZONES), related: member(e.related, FOCUS_ORDER_ZONES) }
  return { kind, dt }
}

function summarize(events: FocusOrderEvent[]) {
  const focusin: Record<FocusOrderZone, number> = { popup: 0, guard: 0, body: 0, background: 0, other: 0 }
  let firstBackgroundFocusin: number | null = null
  events.forEach((e, i) => {
    if (e.kind !== "focusin" || e.zone === null) return
    focusin[e.zone] += 1
    if (e.zone === "background" && firstBackgroundFocusin === null) firstBackgroundFocusin = i
  })
  return {
    tabs: events.filter((e) => e.kind === "keydown" && e.tab === true).length,
    focusin,
    windowBlur: events.filter((e) => e.kind === "window-blur").length,
    windowFocus: events.filter((e) => e.kind === "window-focus").length,
    firstBackgroundFocusin,
  }
}

/** 保存する値だけを作る（許可した種類、区分、真偽値、件数、相対時刻だけ） */
export function sanitizeFocusOrder(result: FocusOrderRead, context: { status?: string; expectedStatus?: string; readMs: number }) {
  const base = {
    kind: "overlays-focus-order" as const,
    version: 1 as const,
    observed: "listeners-only" as const,
    rafObserved: false as const,
    test: { status: member(context.status, STATUSES), expected: member(context.expectedStatus, STATUSES) },
    read: result.read,
    ...(result.read === "failed" ? { errorName: result.errorName } : {}),
    readMs: Math.round(context.readMs),
    limitMs: FOCUS_ORDER_LIMIT_MS,
  }
  if (result.read !== "ok") return base
  if (result.raw === null || result.raw === undefined) return { ...base, recorder: "absent" as const }
  const raw = object(result.raw)
  const events = Array.isArray(raw.events) ? raw.events.slice(0, FOCUS_ORDER_MAX_EVENTS).map(focusOrderEvent) : []
  const final = object(raw.final)
  return {
    ...base,
    recorder: "present" as const,
    maxEvents: FOCUS_ORDER_MAX_EVENTS,
    dropped: count(raw.dropped),
    events,
    final: { dt: relative(final.dt), active: member(final.active, FOCUS_ORDER_ZONES), hasFocus: boolean(final.hasFocus) },
    summary: summarize(events),
  }
}

type SaveInfo = TargetInfo & Pick<TestInfo, "status" | "expectedStatus" | "outputPath" | "attach">
const TIMEOUT = Symbol("focus order read timeout")

/** afterEach から呼ぶ。対象の test の結果が想定と違った場合だけ、ページを 1 回読んで保存する。例外は外へ出さない */
export async function saveFocusOrderOnFailure(page: Pick<Page, "evaluate">, info: SaveInfo, platform: string = process.platform) {
  if (!isFocusOrderTarget(info, platform) || info.status === info.expectedStatus) return
  const started = performance.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  let result: FocusOrderRead
  try {
    const read = page.evaluate(() => window.__fdFocusOrder?.read() ?? null)
    // 打ち切った後に失敗しても、未処理の例外にしない
    read.catch(() => undefined)
    const limit = new Promise<typeof TIMEOUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMEOUT), FOCUS_ORDER_LIMIT_MS)
    })
    const value = await Promise.race([read, limit])
    result = value === TIMEOUT ? { read: "timeout" } : { read: "ok", raw: value }
  } catch (error) {
    result = { read: "failed", errorName: openDiagnosticErrorName(error) }
  } finally {
    clearTimeout(timer)
  }
  try {
    const record = sanitizeFocusOrder(result, { status: info.status, expectedStatus: info.expectedStatus, readMs: performance.now() - started })
    const path = info.outputPath(FOCUS_ORDER_FILE)
    await writeFile(path, `${JSON.stringify(record, null, 2)}\n`)
    await info.attach(FOCUS_ORDER_ATTACHMENT, { path, contentType: "application/json" })
  } catch {
    // 記録に失敗しても、元のエラーと結果を変えない
  }
}
