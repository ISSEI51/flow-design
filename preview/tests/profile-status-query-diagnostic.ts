import { writeFile } from "node:fs/promises"
import type { Page, TestInfo } from "@playwright/test"

import { installReauthFailureProbe, sanitizeReauthFailure } from "./reauth-failure-diagnostic"

// テストだけの診断（製品のコードには含まれない）。正式の Linux の WebKit の検品で、対象の test が失敗した場合の記録を保存する。
// この注釈の spec の行番号は、診断を加えた時点のものである。main ced20d7 の spec では、:455・:464・:478・:534・:547・:548・:565 は
// それぞれ 10 行後ろ（:465・:474・:488・:544・:557・:558・:575）、:410 は :428 にある。判定は題名と宣言の行からの差で行い、行番号には依らない。
// その後の変更（課題 40 など）で行は移っている。現在の spec の test は、題名の定数（PROFILE_*_TITLE）で探す
// 対象：Linux の pages-settings-profile.spec.ts の次の 2 件だけ（題名の完全一致）。webkit project では 2 件、webkit-mobile project では :478 だけ
// （下の isProfileStatusQueryTarget）。ページの中の記録と、保存の条件は、2 件と 2 つの project で同じ。
//   - :478「a status query sent before the change is executed …」
//   - :455「a late response of an earlier change does not overwrite …」。保存の値の最後に classification を 1 つ加える（下の classifyLateChangeFailure）
// 目的（:478）：照会のボタンを押した後に、照会（operations.status）の保留の件数が 0 のまま失敗する場合に、次を区別する。
//   - 押下の各段階（pointerdown、mouseup、click）が照会のボタンに届いたか、その順序
//   - click の処理の中で照会が送られたか（handler の実行。React の root の listener は document の bubble より前に動く）
//   - 記録そのものが欠けたか（初期化スクリプトがない、文書が変わった、読み取りの失敗）
// 目的（:455）：:464 で、照会のボタンを押した後も最初の不明の文のままで失敗する場合の観測を、固定の名前で記録する（判断は classifyLateChangeFailure）。
//   記録は :478 と同じ（イベント座標と失敗保存時の配置の読み取りは :455 と :478 の両方にある。下の「各時点」の項）。:534 の記録内容は変えない
//
// - 名前は観測だけを表し、原因（handler が動かなかった、画面が作り直された、など）を示さない。
//   no-click-on-button：照会のボタンに click の記録がない、またはボタンの外。click-reached-no-query：click の capture と bubble が
//   ボタンに届き、照会は 0 件。query-sent-status-element-differs：照会が 1 件あり、最後の password-status が click の時点と別の要素。
//   要素が click の capture と bubble の間で変わった場合は、照会との前後を決められないため、理由を changed-within-click-order-unknown にする
// - 記録が欠けた場合、手順の前提（押下・要求・保留・エラーの件数と対応）と合わない場合、記録どうしが矛盾する場合は unclassifiable（分類不能）。
//   保存する値で確かめられない事柄（文書の変更や作り直しの有無と範囲、記録の間の順序）は推定せず、名前にも加えない。
//   例：mouseup の記録がない、押下・mouseup と click のボタンの内外が合わない、照会の累計が減る、照会の通し番号が変更の要求以下
//
// - :410 の診断（reauth-failure-diagnostic.ts）は変えない。その初期化スクリプト（click の capture・bubble と UI の分類）と
//   sanitizeReauthFailure（保存の schema）を、そのまま再利用する。保存のファイルは :410 と別にする
// - document の listener は計 6 つである。追加の 4 つ（pointerdown・mouseup・click の capture と、click の bubble）と、
//   再利用する :410 の初期化スクリプトの 2 つ（click の capture と bubble）。照会のボタンの click では、React の handler の前に
//   診断の callback が 2 つ（:410 と追加の capture）動く。対象の test が成功する場合も、これらの記録用の callback は押下のたびに動く。
//   画面全体の監視（MutationObserver、タイマー、ポーリング）はしない。照会のボタンが文書に現れる前の押下は、件数だけを数える
// - 各時点では既知の分類、ページの中だけの要素の連番、相対時刻、件数、真偽値を記録する。
//   :455 と :478（webkit-mobile の :478 を含む）の押下イベントには座標だけを加える。矩形・既知の scroll 領域・visualViewport・hit test は
//   失敗保存時にだけ取得し、イベント後の値として保存する。hit test は最後のイベントの座標で行う（記録の上限で捨てたイベントを含む）。
//   入力値、パスワード、payload、操作 ID、利用者・組織の ID、画面の文、例外の文、selector、URL は保存しない
// - 保存は、対象で、元の結果が想定と違った場合だけ。読み取りに失敗した場合も、その分類だけを保存する（記録の欠落を区別するため）。
//   例外は外へ出さない。成功の経路では、Node のファイルの入出力も、ページの読み取りもしない
// - :534 の Linux の webkit-mobile の対象と、その observation は、下の「:534」の節にある。上の 2 件の対象と分類は変えない

export const PROFILE_STATUS_QUERY_TITLE = "a status query sent before the change is executed is not reported as 'not changed' even if the change finishes first"
export const PROFILE_LATE_CHANGE_TITLE = "a late response of an earlier change does not overwrite the record of a newer change"
/** :455 の判断の対象の断言：照会のボタンの押下の後の「パスワードを変更しました」（宣言の行 + 9。:464） */
export const LATE_CHANGE_FAILED_OFFSET = 9
/** :464 までの押下：照会のボタンの前の 2 回（Dialog を開く、変更を送る）と、照会のボタンの 1 回 */
const LATE_CHANGE_PRESSES = 3
/** 照会のボタンの前の 2 回の押下の記録（各 4 件：pointerdown、mouseup、click の capture と bubble） */
const LATE_CHANGE_RECORDS_BEFORE_BUTTON = 8
/** 要求と保留の一覧の上限（ページの読み取りと sanitizeReauthFailure の slice(-20)）。上限に達した場合は、一覧が欠けている可能性がある */
const LATE_CHANGE_LIST_LIMIT = 20
export const PROFILE_STATUS_QUERY_FILE = "profile-status-query-diagnostic.json"
export const PROFILE_STATUS_QUERY_LIMIT_MS = 1500
export const PROFILE_STATUS_QUERY_ENTRIES = 12
/** :534 の最後の照会に到達するため、先頭12件とは別に保持する末尾の上限。 */
export const PROFILE_STATUS_QUERY_TAIL = 8
/**
 * :534 の最後の断言（宣言行 + 26。元の :565 は宣言行 + 31）。本社営業部への切り替えを書き下した 6 行
 * （選択の変更と文脈の文の確認）を、取得の完了まで待つ switchWorkspaceElsewhere の 1 行に替えた（課題 40）
 */
export const RESENT_FINAL_FAILED_OFFSET = 26
const SPEC_FILE = "pages-settings-profile.spec.ts"

type Row = Record<string, unknown>
type TargetInfo = { project: { name: string }; title: string }
type ResultInfo = TargetInfo & { status?: string; expectedStatus: string }

/**
 * 対象：Linux、題名の完全一致。webkit project の :478 と :455 の 2 件と、webkit-mobile project の :478 だけ。
 * :478 の照会の保留が 0 件のままの失敗は、記録のない webkit-mobile でも 3 回あった（run 47914562857、48014395390、48056074109）。
 * :410 と、ほかの project・OS・題名は対象にしない
 */
export function isProfileStatusQueryTarget(info: TargetInfo, platform: string = process.platform) {
  return platform === "linux" && (
    (info.project.name === "webkit" && (info.title === PROFILE_STATUS_QUERY_TITLE || info.title === PROFILE_LATE_CHANGE_TITLE)) ||
    (info.project.name === "webkit-mobile" && info.title === PROFILE_STATUS_QUERY_TITLE))
}

/** 保存するか：対象（Linux の条件を含む）で、元の結果が想定と違った場合だけ。結果の条件は :410 と同じだが、:410 の hooks には OS の条件がない */
export function shouldSaveProfileStatusQuery(info: ResultInfo, platform: string = process.platform) {
  return isProfileStatusQueryTarget(info, platform) && info.status !== info.expectedStatus
}

// ---------------------------------------------------------------- :534（Linux の webkit-mobile だけ）
// 対象：:534「an old 'not found' answer …」の題名の完全一致で、Linux の webkit-mobile project だけ。
// 記録器（下の pressProbe と :410 の初期化スクリプト）、保存の関数、上限（PROFILE_STATUS_QUERY_LIMIT_MS）、ファイル名、選別は、上の 2 件と同じものを使う。
// :534 では、作り直しの前に Dialog の中から送った照会 Q1 の応答が 1 件保留されたまま、:547 で作り直した画面の照会のボタンを押す。
// :455 の分類（classifyLateChangeFailure）は使わない（押下の数、照会の件数の基準、変更の要求の前提が :534 と違う）。
// 代わりに、保存する値だけから observation（observeResentQueryPress）を作る。recorded にするのは、Q1 と保留が同じ通し番号・種類・
// 段階・範囲で 1 対 1 に対応し、押下の記録が 1 回分（pointerdown、mouseup、click の capture、click の bubble の各 1 件）だけで、
// この順で同じ照会のボタンに届き、2 つの記録器の値が合う場合だけである。欠落、矛盾、複数の押下、別の対象は、理由の符号を並べて pending にする。
// recorded の場合も、照会の件数の変化と click の処理の因果（click の処理が照会を送ったか）は判断しない。件数は、模擬の通信が
// 受け付けた照会の要求の累計を、各記録の時点で読んだ値だけである

export const PROFILE_RESENT_NOT_FOUND_TITLE = "an old 'not found' answer does not mark a resent change as not found"
/** :534 の判断の対象の断言：照会のボタンの押下の後の「変更されていませんでした」（宣言の行 + 14。:548） */
export const RESENT_NOT_FOUND_FAILED_OFFSET = 14
/** :548 までの押下：照会のボタンが現れる前の 3 回（Dialog を開く、変更を送る、Dialog の中の照会 Q1）と、作り直した画面の照会のボタンの 1 回 */
const RESENT_PRESSES = 4
/** 照会のボタンが現れる前の 3 回の押下の記録（各 4 件：pointerdown、mouseup、click の capture と bubble） */
const RESENT_RECORDS_BEFORE_BUTTON = 12
/** 要求と保留の一覧の上限（ページの読み取りと sanitizeReauthFailure の slice(-20)）。上限に達した場合は、一覧が欠けている可能性がある */
const RESENT_LIST_LIMIT = 20

/** :534 の判定保留の理由の符号（固定）。observation の reasons には、この中の符号だけを、この順で入れる */
export const RESENT_PENDING_REASONS = [
  // テストの結果、読み取り、記録器
  "failed-elsewhere", "error-count", "test-status", "read-failed", "recorder-missing", "document-continuity-unknown", "count-values-missing",
  // 要求と保留の一覧
  "list-truncated", "request-values-missing", "request-order",
  // 変更の要求の前提（再認証 1 件の後に、届かなかった変更 1 件）
  "precondition-change", "precondition-journal",
  // 照会 Q1 と保留の対応
  "query-list-count", "query-operation-mismatch", "held-count", "held-mismatch", "q1-not-found", "held-request-mismatch", "q1-not-first-query", "q1-state", "q1-not-after-change",
  // 同じ文書の押下の件数
  "pointerdown-count", "records-before-button",
  // 照会のボタンの押下の記録
  "no-entry-after-button", "entries-dropped", "entry-values-missing", "first-entry-not-pointerdown", "multiple-presses", "mouseup-missing",
  "click-not-recorded", "click-capture-missing", "click-bubble-missing", "extra-events", "event-order", "untrusted-event", "coordinates-not-finite",
  "target-contradiction", "different-target", "button-absent", "button-element-changed", "status-element-changed", "precondition-screen",
  // 各記録の時点の照会と保留の件数
  "precondition-q1-at-press", "query-before-click", "query-count-decreased", "held-count-changed",
  // 最後の読み取りと、2 つ目の記録器（:410 の初期化スクリプト）
  "final-values-missing", "final-read-inconsistent", "second-recorder-count", "second-recorder-mismatch",
] as const
export type ResentPendingReason = (typeof RESENT_PENDING_REASONS)[number]

/** :534 の対象：Linux、webkit-mobile project、題名の完全一致だけ。:455・:478 の対象（isProfileStatusQueryTarget）は変えない */
export function isResentNotFoundTarget(info: TargetInfo, platform: string = process.platform) {
  return platform === "linux" && info.project.name === "webkit-mobile" && info.title === PROFILE_RESENT_NOT_FOUND_TITLE
}

/** :534 を保存するか：対象で、元の結果が想定と違った場合だけ（shouldSaveProfileStatusQuery と同じ結果の条件） */
export function shouldSaveResentNotFound(info: ResultInfo, platform: string = process.platform) {
  return isResentNotFoundTarget(info, platform) && info.status !== info.expectedStatus
}

declare global {
  interface Window {
    __fdProfileStatusQueryProbe?: { read: () => Row }
  }
}

// 追加の初期化スクリプト。:410 の初期化スクリプトの後に登録する（同じ文書で、その ui() の分類と要素の番号を使う）。
// 外の変数と import を参照しない（Playwright が関数の文字列にして送る）
function pressProbe(limits: number | { entries: number; tail: number }) {
  if (window !== window.top) return
  const BUTTON = "[data-testid=password-verify-row]"
  const entries: Record<string, unknown>[] = []
  const tail: Record<string, unknown>[] = []
  const entryLimit = typeof limits === "number" ? limits : limits.entries
  const tailLimit = typeof limits === "number" ? 0 : limits.tail
  // :455・:478 は数値の上限を渡す。tail を持つ :534 の記録内容は従来どおりにする
  const captureEventPoint = typeof limits === "number"
  let t0: number | null = null
  let seq = 0
  // 最後のイベントの通し番号・相対時刻・座標（記録の上限で捨てたイベントを含む）。失敗保存時の hit test だけに使う
  let lastPoint: { seq: number; dt: number; clientX: number; clientY: number } | null = null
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
  // read() は失敗保存時だけ呼ばれる。ここで得る配置はイベント時点の配置ではない
  const afterEventSnapshot = () => {
    try {
      const button = document.querySelector(BUTTON)
      const rect = button?.getBoundingClientRect()
      const main = document.querySelector<HTMLElement>("[data-testid=settings-shell-main]")
      const viewport = window.visualViewport
      const last = lastPoint
      const x = last?.clientX
      const y = last?.clientY
      // hit test をしなかった場合（イベントがない、座標が有限でない）は pointKind を null にし、non-element（結果が要素でない）と分ける。
      // hit test の結果が要素でない場合は、照会のボタンの有無によらず non-element にする（この判定を先に行う）。
      // hit test の結果が要素で、照会のボタンが文書にない場合は no-button にする（outside-button はボタンがあり、その外の要素だった場合だけ。
      // PR #64 のレビューの N1）。この順序は pages-settings-profile.spec.ts の記録器の test で確かめる（PR #77 のレビューの R1）
      const tested = typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)
      const point = tested ? document.elementFromPoint(x, y) : null
      const kind = (element: EventTarget | null) => {
        if (!(element instanceof Element)) return "non-element"
        if (!button) return "no-button"
        if (element === button) return "button"
        return button.contains(element) ? "button-descendant" : "outside-button"
      }
      return {
        lastEventSeq: last?.seq ?? null,
        sinceLastEventMs: last && t0 !== null ? performance.now() - t0 - last.dt : null,
        lastEventPoint: last ? { clientX: last.clientX, clientY: last.clientY } : null,
        buttonRect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
        pointKind: tested ? kind(point) : null,
        scroll: { windowX: window.scrollX, windowY: window.scrollY, mainTop: main?.scrollTop ?? null },
        visualViewport: viewport ? {
          offsetLeft: viewport.offsetLeft, offsetTop: viewport.offsetTop,
          pageLeft: viewport.pageLeft, pageTop: viewport.pageTop,
          width: viewport.width, height: viewport.height, scale: viewport.scale,
        } : null,
      }
    } catch {
      // 失敗時の事後観測が失敗しても、元のテストと既存の記録を妨げない
      return null
    }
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
    if (captureEventPoint) lastPoint = { seq, dt: now - t0, clientX: event.clientX, clientY: event.clientY }
    if (entries.length >= entryLimit && tailLimit === 0) {
      dropped += 1
      return
    }
    const target = event.target instanceof Element ? event.target : null
    const record = {
      seq,
      type,
      phase,
      dt: now - t0,
      inButton: target !== null && target.closest(BUTTON) !== null,
      trusted: event.isTrusted,
      finite: Number.isFinite(event.clientX) && Number.isFinite(event.clientY),
      ...state(),
      ...(captureEventPoint ? { clientX: event.clientX, clientY: event.clientY } : {}),
    }
    if (tailLimit > 0) {
      tail.push(record)
      if (tail.length > tailLimit) tail.shift()
    }
    if (entries.length >= entryLimit) {
      dropped += 1
      return
    }
    entries.push(record)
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
        ...(tailLimit > 0 ? { tail: tail.slice() } : {}),
        ...(captureEventPoint ? { postFailure: afterEventSnapshot() } : {}),
        final: { dt: t0 === null ? null : performance.now() - t0, ...state() },
        document: { ms: performance.now(), navigationType: navigation?.type ?? null },
      }
    },
  }
}

// beforeEach で登録した時刻（Node の時計）。保存の時の経過時間だけに使い、時刻そのものは保存しない
const installedAt = new WeakMap<object, number>()

/** beforeEach から呼ぶ。準備の失敗は外へ出さない（記録の present が false になる） */
export async function installProfileStatusQueryProbe(page: Pick<Page, "addInitScript">, captureTail = false) {
  installedAt.set(page, Date.now())
  try {
    await installReauthFailureProbe(page as Page)
    await page.addInitScript(pressProbe, captureTail ? { entries: PROFILE_STATUS_QUERY_ENTRIES, tail: PROFILE_STATUS_QUERY_TAIL } : PROFILE_STATUS_QUERY_ENTRIES)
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
const targetKinds = new Set(["button", "button-descendant", "outside-button", "no-button", "non-element"])
const integer = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null)
const boolean = (v: unknown) => (typeof v === "boolean" ? v : null)
const member = (v: unknown, set: Set<string>) => (typeof v === "string" && set.has(v) ? v : null)
/** 相対時刻（ms）。有限、0 以上、10 分以下だけ。0.1ms に丸める */
const relative = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 600_000 ? Math.round(v * 10) / 10 : null)
/** 経過時間（ms）。有限、0 以上、1 時間以下だけ。1ms に丸める */
const duration = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 3_600_000 ? Math.round(v) : null)
const object = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {})
/** 位置だけを保存する。異常値・任意の文字列は null にし、0.01 CSS px に丸める */
const coordinate = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1_000_000 ? Math.round(v * 100) / 100 : null)
const extent = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1_000_000 ? Math.round(v * 100) / 100 : null)
const scale = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 100 ? Math.round(v * 1000) / 1000 : null)
const postFailure = (v: unknown) => {
  if (v === null) return null
  const g = object(v)
  const rect = object(g.buttonRect)
  const scroll = object(g.scroll)
  const viewport = object(g.visualViewport)
  const point = object(g.lastEventPoint)
  return {
    observedAt: "after-event-during-failure-save" as const,
    lastEventSeq: integer(g.lastEventSeq), sinceLastEventMs: relative(g.sinceLastEventMs),
    lastEventPoint: g.lastEventPoint === null ? null : { clientX: coordinate(point.clientX), clientY: coordinate(point.clientY) },
    buttonRect: g.buttonRect === null ? null : { x: coordinate(rect.x), y: coordinate(rect.y), width: extent(rect.width), height: extent(rect.height) },
    pointKind: member(g.pointKind, targetKinds),
    scroll: { windowX: coordinate(scroll.windowX), windowY: coordinate(scroll.windowY), mainTop: coordinate(scroll.mainTop) },
    visualViewport: g.visualViewport === null ? null : {
      offsetLeft: coordinate(viewport.offsetLeft), offsetTop: coordinate(viewport.offsetTop),
      pageLeft: coordinate(viewport.pageLeft), pageTop: coordinate(viewport.pageTop),
      width: extent(viewport.width), height: extent(viewport.height), scale: scale(viewport.scale),
    },
  }
}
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
  return { seq: integer(e.seq), type: member(e.type, types), phase: member(e.phase, phases), dt: relative(e.dt), inButton: boolean(e.inButton), trusted: boolean(e.trusted), finite: boolean(e.finite), ...state(e), ...(Object.hasOwn(e, "clientX") ? { clientX: coordinate(e.clientX), clientY: coordinate(e.clientY) } : {}) }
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
  /** テストの題名。:455 の場合は classification、:534 の場合は observation を加える（題名そのものは保存しない） */
  title?: string
}

/** ページから読んだ値と、テストの結果から、保存する値だけを作る（読み取りに失敗した場合は raw が null） */
export function sanitizeProfileStatusQuery(raw: unknown, context: ProfileStatusQueryContext) {
  const value = object(raw)
  const added = object(value.added)
  const doc = object(added.document)
  const safe = {
    kind: "profile-status-query-diagnostic",
    // 2：:455 と :478（webkit-mobile の :478 を含む）の記録に、押下の記録の clientX・clientY と added.postFailure を加えた。
    // version はこの関数の値全体の版で、:534 の記録（tail の形）も 2 になる。:534 の記録は version 1 と同じ内容で、
    // clientX・clientY と postFailure を持たない。読む側は key の有無で区別する（PR #64 のレビューの N2）
    version: 2,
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
      ...(Object.hasOwn(added, "postFailure") ? { postFailure: postFailure(added.postFailure) } : {}),
      final: { dt: relative(object(added.final).dt), ...state(added.final) },
      document: { ms: duration(doc.ms), navigationType: member(doc.navigationType, navigationTypes) },
    },
  }
  if (context.title === PROFILE_LATE_CHANGE_TITLE) return { ...safe, classification: classifyLateChangeFailure(safe) }
  if (context.title !== PROFILE_RESENT_NOT_FOUND_TITLE) return safe
  if (safe.test.offset !== RESENT_FINAL_FAILED_OFFSET) return { ...safe, observation: observeResentQueryPress(safe) }
  return {
    ...safe,
    added: { ...safe.added, tail: Array.isArray(added.tail) ? added.tail.slice(-PROFILE_STATUS_QUERY_TAIL).map(entry) : [] },
  }
}

type LateChangeInput = {
  read: { ok: boolean | null }
  test: { errors: number | null; offset: number | null }
  base: ReturnType<typeof sanitizeReauthFailure>
  added: { present: boolean | null; armed: boolean | null; ignoredBeforeArmed: number | null; droppedEntries: number | null; entries: ReturnType<typeof entry>[]; final: ReturnType<typeof state>; document: { navigationType: string | null } }
}

/**
 * :455 の失敗の観測を、保存する値だけで分類する。結果は観測の名前（no-click-on-button・click-reached-no-query・
 * query-sent-status-element-differs）か unclassifiable（分類不能）と、固定の理由の符号だけ。原因は示さない。
 * 要求と保留の対応は、保存する通し番号（seq）で確かめる。操作 ID などの値は使わず、保存もしない
 */
export function classifyLateChangeFailure(safe: LateChangeInput) {
  type Result = "no-click-on-button" | "click-reached-no-query" | "query-sent-status-element-differs" | "unclassifiable"
  const done = (result: Result, reason: string) => ({ table: "late-change-observation", version: 1, result, reason })
  const no = (reason: string) => done("unclassifiable", reason)
  const { base, added } = safe
  const final = added.final
  // 記録の欠落と、:464 以外の失敗
  if (safe.test.offset !== LATE_CHANGE_FAILED_OFFSET) return no("failed-elsewhere")
  if (safe.test.errors !== 1) return no("precondition-error-count")
  if (safe.read.ok !== true) return no("read-failed")
  if (base.recorderPresent !== true || added.present !== true || added.ignoredBeforeArmed === null || added.droppedEntries === null) return no("recorder-missing")
  if (added.document.navigationType !== "navigate" || added.ignoredBeforeArmed === 0) return no("document-replaced")
  if (added.armed !== true) return no("no-entry-after-button")
  if (added.droppedEntries > 0) return no("entries-dropped")
  if (base.requests.length >= LATE_CHANGE_LIST_LIMIT || base.held.length >= LATE_CHANGE_LIST_LIMIT) return no("requests-truncated")
  // 手順の前提：変更の要求は 1 件で、実行済み・応答だけを保留（保留は、その要求と同じ通し番号の 1 件だけ）。journal は同じ利用者・個人・種類
  if (base.changeCount !== 1) return no("precondition-change-count")
  const changes = base.requests.filter((r) => r.kind === "auth.change-password")
  const change = changes[0]
  const held = base.held[0]
  if (changes.length !== 1 || base.held.length !== 1 || held.kind !== "auth.change-password" || held.stage !== "before-respond" || held.seq === null || held.seq !== change.seq || change.executed !== true || change.settled !== false || change.aborted !== false || change.failure !== null) return no("precondition-held-change-mismatch")
  if (base.journal.state !== "applied" || base.journal.kindMatches !== true || base.journal.userMatches !== true || base.journal.scopeMatches !== true) return no("precondition-journal-mismatch")
  if (final.category !== "initial-unknown") return no("final-not-initial-unknown")
  // 押下の件数：pointer-guard の pointerdown の件数（同じ文書で数える）と、照会のボタンの前の記録の件数
  if (base.pointerDownCount === null) return no("values-missing")
  if (base.pointerDownCount !== LATE_CHANGE_PRESSES || added.ignoredBeforeArmed !== LATE_CHANGE_RECORDS_BEFORE_BUTTON) return no("press-count-mismatch")
  // 照会のボタンの押下の記録：pointerdown 1 件の後に、mouseup 1 件と、click の capture・click の bubble が各 1 件以下で、この順序
  const entries = added.entries
  const pressAt = entries.findIndex((e) => e.type === "pointerdown")
  if (pressAt < 0) return no("no-pointerdown")
  if (pressAt > 0) return no("entries-before-press")
  if (entries.filter((e) => e.type === "pointerdown").length > 1) return no("extra-press")
  if (entries.some((e) => e.trusted === null || e.type === null || e.phase === null)) return no("values-missing")
  if (entries.some((e) => e.trusted !== true)) return no("untrusted-event")
  const at = (type: string, phase: string) => entries.flatMap((e, i) => (e.type === type && e.phase === phase ? [i] : []))
  const ups = at("mouseup", "capture")
  const captures = at("click", "capture")
  const bubbles = at("click", "bubble")
  if (ups.length > 1) return no("multiple-mouseups")
  if (captures.length > 1 || bubbles.length > 1) return no("multiple-clicks")
  if (bubbles.length === 1 && captures.length === 0) return no("click-capture-missing")
  if (captures.length === 1 && bubbles.length === 0) return no("bubble-missing")
  // mouseup がない記録は、click の有無にかかわらず、押下の記録が途中で欠けたか、離す操作が届かなかったかを区別できない
  if (ups.length === 0) return no("mouseup-missing")
  if (captures.length === 1 && !(ups[0] < captures[0] && captures[0] < bubbles[0])) return no("event-order-mismatch")
  const press = entries[pressAt]
  const release = entries[ups[0]]
  const capture = captures.length === 1 ? entries[captures[0]] : undefined
  const bubble = bubbles.length === 1 ? entries[bubbles[0]] : undefined
  if (press.inButton === null || press.statusQueries === null || release.inButton === null || release.statusQueries === null || final.statusQueries === null || final.statusId === null || base.statusQueryCount === null) return no("values-missing")
  if (capture && (capture.inButton === null || capture.statusQueries === null || capture.statusId === null)) return no("values-missing")
  if (bubble && (bubble.inButton === null || bubble.statusQueries === null || bubble.statusId === null)) return no("values-missing")
  // 照会の件数は、同じ control の要求の累計である。押下 → mouseup → click の capture → bubble → 最後 → base の順に記録・読み取る
  // （最後と base は同じ 1 回の読み取り）。減った場合は、記録の連続性が分からない
  const counts = [press.statusQueries, release.statusQueries, capture?.statusQueries, bubble?.statusQueries, final.statusQueries, base.statusQueryCount].filter((n): n is number => typeof n === "number")
  if (counts.some((n, i) => i > 0 && n < counts[i - 1])) return no("query-count-decreased")
  if (press.statusQueries !== 0 || release.statusQueries !== 0 || (capture && capture.statusQueries !== 0)) return no("precondition-query-before-click")
  const queried = final.statusQueries > 0 || base.statusQueryCount > 0
  // 同じ click の capture と bubble は、同じ対象である。click の対象は押した要素と離した要素に共通の祖先なので、
  // pointerdown か mouseup がボタンの外なら click はボタンの内にならず、両方が内なら click は外にならない。
  // 合わない記録は、文書の変更などで対象の対応が分からない（保存する値では判断できない）ため分類しない
  if (capture && bubble && capture.inButton !== bubble.inButton) return no("contradiction-click-target")
  if (press.inButton === false && capture?.inButton === true) return no("contradiction-press-outside-click-inside")
  if (release.inButton === false && capture?.inButton === true) return no("contradiction-release-outside-click-inside")
  if (press.inButton === true && release.inButton === true && capture?.inButton === false) return no("contradiction-press-release-inside-click-outside")
  // 照会のボタンに click の記録がない、またはボタンの外（照会がある場合は矛盾）
  if (!capture || capture.inButton === false) {
    if (queried) return no("contradiction-query-without-click")
    const reason = press.inButton ? (capture ? "press-inside-click-outside" : "press-inside-no-click") : capture ? "press-and-click-outside" : "press-outside-no-click"
    return done("no-click-on-button", reason)
  }
  // click の capture と bubble がボタンに届いた。bubble の時点（React の root の listener の後）の照会の件数と、要素の連番の関係を記録する
  const element = capture.statusId !== bubble!.statusId ? "changed-within-click" : bubble!.statusId !== final.statusId ? "replaced-after-click" : "same"
  if (bubble!.statusQueries === 0) {
    if (queried) return no("contradiction-query-after-click")
    return done("click-reached-no-query", element === "same" ? "status-element-same" : `status-element-${element}`)
  }
  // 照会あり：bubble・最後・base の件数がどれも 1 で、照会の要求が 1 件の変更と同じ操作を指す
  if (bubble!.statusQueries !== 1 || final.statusQueries !== 1 || base.statusQueryCount !== 1) return no("query-count-mismatch")
  const queries = base.requests.filter((r) => r.kind === "operations.status")
  if (queries.length !== 1 || queries[0].sameOperation !== true) return no("query-operation-mismatch")
  // 照会の要求の通し番号は、変更の要求より大きい（click の前の照会 0 件と合う）。そうでない記録は、時系列が分からないため分類しない
  if (queries[0].seq === null || change.seq === null || queries[0].seq <= change.seq) return no("query-seq-not-after-change")
  if (element === "same") return no("contradiction-query-status-kept")
  return done("query-sent-status-element-differs", element === "changed-within-click" ? "changed-within-click-order-unknown" : "replaced-after-click")
}

type ResentInput = LateChangeInput & { test: { status: string | null; expected: string | null } }

/**
 * :534 の観測を、保存する値だけでまとめる。結果は recorded か pending（判定保留）と、判定保留の理由の符号（RESENT_PENDING_REASONS）の一覧。
 * 当てはまる理由は、確かめられる範囲ですべて並べる（前の確認が成り立たない場合、それに依存する確認は行わない）。
 * recorded は、次がすべて成り立つ場合だけである。
 *   - テスト：失敗は :548 の 1 件だけで、結果は failed（30 秒の上限ではなく、断言の失敗）。ページの読み取りが成功し、2 つの記録器がある
 *   - 要求：一覧は上限より少なく、通し番号は増える順。再認証 1 件の後に変更の要求 1 件（実行前に通信で失敗）。journal はない
 *   - Q1：保留は 1 件だけで、照会（operations.status）の before-respond。その通し番号の要求は 1 件で、種類と範囲が保留と同じ。
 *     その要求は照会の中で最も小さい通し番号で、変更の要求より後。実行済み、未応答、中断なし、失敗なし。照会はどれも同じ変更を指す
 *   - 押下の件数：同じ文書の pointerdown が 4 件、照会のボタンが現れる前の記録が 12 件
 *   - 押下の記録：pointerdown、mouseup、click の capture、click の bubble が各 1 件で、この順（通し番号 1〜4、相対時刻が減らない）。
 *     どれも信頼された event で、座標が有限で、同じ照会のボタン（同じ要素の連番）の中。password-status も同じ要素。
 *     click の capture までの画面は最初の不明の文（initial-unknown）
 *   - 件数：pointerdown の時点で照会 1 件（Q1）、保留 1 件。click の capture までに照会の件数が変わらない。件数は減らない。保留は最後まで 1 件
 *   - 最後の読み取り（同じ 1 回）：照会の件数、保留の件数、ボタンと password-status の要素、画面の分類が 2 つの記録器で一致する
 *   - 2 つ目の記録器（:410 の初期化スクリプト）：照会のボタンを対象にした click の capture と bubble が 1 件ずつで、捨てた記録がない。
 *     その要素の連番が押下の記録と同じで、ボタンは文書にあり、capture の時点で無効でない
 * recorded の値は、各記録の時点の照会と保留の件数、画面の分類、要素の連番の比較だけである。click の bubble や最後の時点で照会の件数が
 * 増えていても、その照会を click の処理が送ったとは判断しない（handler の実行、照会の応答とその内容、原因も判断しない）
 */
export function observeResentQueryPress(safe: ResentInput) {
  const found = new Set<ResentPendingReason>()
  const add = (reason: ResentPendingReason) => found.add(reason)
  const pending = () => ({ table: "resent-query-press", version: 2, result: "pending" as const, reasons: RESENT_PENDING_REASONS.filter((r) => found.has(r)) })
  const { base, added } = safe
  const final = added.final
  // テストの結果、読み取り、記録器
  if (safe.test.offset !== RESENT_NOT_FOUND_FAILED_OFFSET) add("failed-elsewhere")
  if (safe.test.errors !== 1) add("error-count")
  if (safe.test.status !== "failed" || safe.test.expected !== "passed") add("test-status")
  if (safe.read.ok !== true) add("read-failed")
  if (base.recorderPresent !== true || added.present !== true) add("recorder-missing")
  if (added.document.navigationType !== "navigate") add("document-continuity-unknown")
  if (base.pointerDownCount === null || base.statusQueryCount === null || base.changeCount === null || added.ignoredBeforeArmed === null || added.droppedEntries === null) add("count-values-missing")
  // 要求と保留の一覧
  const requests = base.requests
  const held = base.held
  if (requests.length >= RESENT_LIST_LIMIT || held.length >= RESENT_LIST_LIMIT) add("list-truncated")
  if (requests.some((r) => r.seq === null || r.kind === null || r.scope === null || r.executed === null || r.settled === null || r.aborted === null) || held.some((h) => h.seq === null || h.kind === null || h.stage === null || h.scope === null)) add("request-values-missing")
  if (requests.some((r, i) => i > 0 && r.seq !== null && requests[i - 1].seq !== null && r.seq <= (requests[i - 1].seq as number))) add("request-order")
  // 変更の要求の前提：再認証 1 件の後に、変更の要求 1 件（通信で失敗し、実行されていない）。journal はない
  const changes = requests.filter((r) => r.kind === "auth.change-password")
  const reauths = requests.filter((r) => r.kind === "auth.reauthenticate")
  const change = changes.length === 1 ? changes[0] : undefined
  if (base.changeCount !== 1 || !change || change.seq === null || change.failure !== "network-before" || change.executed !== false || change.settled !== true || change.aborted !== false) add("precondition-change")
  if (reauths.length !== 1 || reauths[0].seq === null || change === undefined || change.seq === null || reauths[0].seq >= change.seq || reauths[0].settled !== true || reauths[0].aborted !== false || reauths[0].failure !== null) add("precondition-change")
  if (base.journal.state !== "none") add("precondition-journal")
  // 照会 Q1 と保留の対応：保留 1 件と同じ通し番号の要求を Q1 とする。通し番号・種類・段階・範囲が合わない場合は、Q1 を決めない
  const queries = requests.filter((r) => r.kind === "operations.status")
  if (base.statusQueryCount !== null && queries.length !== base.statusQueryCount) add("query-list-count")
  if (queries.some((q) => q.sameOperation !== true)) add("query-operation-mismatch")
  let q1: (typeof requests)[number] | undefined
  if (held.length !== 1) add("held-count")
  else if (held[0].kind !== "operations.status" || held[0].stage !== "before-respond" || held[0].seq === null) add("held-mismatch")
  else {
    const hold = held[0]
    const matched = requests.filter((r) => r.seq === hold.seq)
    if (matched.length === 0) add("q1-not-found")
    else if (matched.length > 1) add("request-order")
    else if (matched[0].kind !== hold.kind || matched[0].scope !== hold.scope) add("held-request-mismatch")
    else q1 = matched[0]
  }
  if (q1 && q1.seq !== null) {
    const seq = q1.seq
    if (queries.some((q) => q.seq !== null && q.seq < seq)) add("q1-not-first-query")
    if (q1.executed !== true || q1.settled !== false || q1.aborted !== false || q1.failure !== null) add("q1-state")
    if (change === undefined || change.seq === null || seq <= change.seq) add("q1-not-after-change")
  }
  // 同じ文書の押下の件数
  if (base.pointerDownCount !== null && base.pointerDownCount !== RESENT_PRESSES) add("pointerdown-count")
  if (added.ignoredBeforeArmed !== null && added.ignoredBeforeArmed !== RESENT_RECORDS_BEFORE_BUTTON) add("records-before-button")
  // 照会のボタンの押下の記録
  const entries = added.entries
  if (added.armed !== true || entries.length === 0) add("no-entry-after-button")
  if (added.droppedEntries !== null && added.droppedEntries > 0) add("entries-dropped")
  const complete = (e: (typeof entries)[number]) =>
    e.seq !== null && e.type !== null && e.phase !== null && e.dt !== null && e.inButton !== null && e.trusted !== null && e.finite !== null && e.buttonPresent !== null && e.category !== null && e.statusId !== null && e.statusQueries !== null && e.heldStatus !== null && (e.buttonPresent === false || e.buttonId !== null)
  if (entries.some((e) => !complete(e))) add("entry-values-missing")
  const of = (type: string, phase: string) => entries.filter((e) => e.type === type && e.phase === phase)
  const presses = of("pointerdown", "capture")
  const ups = of("mouseup", "capture")
  const captures = of("click", "capture")
  const bubbles = of("click", "bubble")
  if (entries.length > 0) {
    if (entries[0].type !== "pointerdown") add("first-entry-not-pointerdown")
    if (presses.length > 1) add("multiple-presses")
    if (ups.length === 0) add("mouseup-missing")
    if (captures.length === 0 && bubbles.length === 0) add("click-not-recorded")
    else if (captures.length === 0) add("click-capture-missing")
    else if (bubbles.length === 0) add("click-bubble-missing")
    const known = presses.length + ups.length + captures.length + bubbles.length
    if (ups.length > 1 || captures.length > 1 || bubbles.length > 1 || entries.filter((e) => e.type !== null && e.phase !== null).length !== known) add("extra-events")
  }
  // 順序：記録の通し番号は 1 から 1 ずつ増え、相対時刻は減らない。4 種類が各 1 件の場合は、pointerdown → mouseup → click の capture → bubble
  if (entries.some((e, i) => e.seq !== null && e.seq !== i + 1) || entries.some((e, i) => i > 0 && e.dt !== null && entries[i - 1].dt !== null && e.dt < (entries[i - 1].dt as number))) add("event-order")
  const press = presses.length === 1 ? presses[0] : undefined
  const release = ups.length === 1 ? ups[0] : undefined
  const capture = captures.length === 1 ? captures[0] : undefined
  const bubble = bubbles.length === 1 ? bubbles[0] : undefined
  if (press && release && capture && bubble) {
    const order = [press, release, capture, bubble].map((e) => entries.indexOf(e))
    if (order.some((n, i) => i > 0 && n <= order[i - 1])) add("event-order")
  }
  if (entries.some((e) => e.trusted === false)) add("untrusted-event")
  if (entries.some((e) => e.finite === false)) add("coordinates-not-finite")
  // 到達：click の対象は、押した要素と離した要素に共通の祖先である。同じ click の capture と bubble は同じ対象である。
  // これと合わない記録は矛盾（target-contradiction）、合うがボタンの外の記録は別の対象（different-target）
  const inside = [press, release, capture, bubble].map((e) => (e ? e.inButton : undefined))
  const [pressIn, releaseIn, captureIn, bubbleIn] = inside
  const clickIn = [captureIn, bubbleIn].filter((v): v is boolean => typeof v === "boolean")
  const contradiction =
    (typeof captureIn === "boolean" && typeof bubbleIn === "boolean" && captureIn !== bubbleIn) ||
    (clickIn.includes(true) && (pressIn === false || releaseIn === false)) ||
    (pressIn === true && releaseIn === true && clickIn.includes(false))
  if (contradiction) add("target-contradiction")
  else if (inside.includes(false)) add("different-target")
  if (entries.some((e) => e.buttonPresent === false)) add("button-absent")
  const distinct = (values: (number | null)[]) => new Set(values.filter((v) => v !== null)).size
  if (distinct(entries.map((e) => e.buttonId)) > 1) add("button-element-changed")
  if (distinct(entries.map((e) => e.statusId)) > 1) add("status-element-changed")
  if ([press, release, capture].some((e) => e !== undefined && e.category !== null && e.category !== "initial-unknown")) add("precondition-screen")
  // 件数：pointerdown の時点で Q1 の 1 件だけ。click の capture まで変わらない。累計は記録の順に減らない。保留（Q1）は最後まで 1 件
  if (press && press.statusQueries !== null && press.heldStatus !== null && (press.statusQueries !== 1 || press.heldStatus !== 1)) add("precondition-q1-at-press")
  if (press && press.statusQueries !== null && [release, capture].some((e) => e !== undefined && e.statusQueries !== null && e.statusQueries !== press.statusQueries)) add("query-before-click")
  const counts = [...entries.map((e) => e.statusQueries), final.statusQueries, base.statusQueryCount].filter((n): n is number => n !== null)
  if (counts.some((n, i) => i > 0 && n < counts[i - 1])) add("query-count-decreased")
  if ([...entries.map((e) => e.heldStatus), final.heldStatus].some((n) => n !== null && n !== 1)) add("held-count-changed")
  // 最後の読み取り：追加の記録（final）と、:410 の値（base）は、同じ 1 回の読み取りである
  const heldStatus = held.filter((h) => h.kind === "operations.status").length
  if (final.statusQueries === null || final.heldStatus === null || final.buttonPresent === null || final.category === null || final.statusId === null || (final.buttonPresent && final.buttonId === null)) add("final-values-missing")
  else if (final.statusQueries !== base.statusQueryCount || final.heldStatus !== heldStatus || final.buttonId !== base.ui.buttonId || final.statusId !== base.ui.statusId || final.category !== base.ui.category) add("final-read-inconsistent")
  // 2 つ目の記録器：照会のボタンを対象にした click の capture と bubble だけを記録する（ボタンが現れる前の押下は記録しない）
  if (base.droppedEvents !== 0 || base.events.length !== 2) add("second-recorder-count")
  else {
    const [first, second] = base.events
    const sameAs = (r: (typeof base.events)[number], e: (typeof entries)[number] | undefined) => e !== undefined && r.buttonId !== null && r.buttonId === e.buttonId && r.statusId !== null && r.statusId === e.statusId
    if (first.phase !== "verify-capture" || second.phase !== "verify-bubble" || first.ms === null || second.ms === null || second.ms < first.ms) add("second-recorder-mismatch")
    if (!sameAs(first, capture) || !sameAs(second, bubble)) add("second-recorder-mismatch")
    if (first.connected !== true || second.connected !== true || first.disabled !== false || first.trusted !== true || second.trusted !== true) add("second-recorder-mismatch")
  }
  if (found.size > 0 || !press || !release || !capture || !bubble) return pending()
  return {
    table: "resent-query-press",
    version: 2,
    result: "recorded" as const,
    reasons: [] as ResentPendingReason[],
    queries: { atPress: press.statusQueries, atRelease: release.statusQueries, atClickCapture: capture.statusQueries, atClickBubble: bubble.statusQueries, atEnd: final.statusQueries },
    held: { atPress: press.heldStatus, atEnd: final.heldStatus },
    screen: { atPress: press.category, atClickBubble: bubble.category, atEnd: final.category },
    elements: {
      button: final.buttonPresent ? (final.buttonId === press.buttonId ? "same" : "different") : "absent-at-end",
      status: final.statusId === press.statusId ? "same" : "different",
    },
  }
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
