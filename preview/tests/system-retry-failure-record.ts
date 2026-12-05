import { writeFile } from "node:fs/promises"
import type { Page, TestInfo } from "@playwright/test"

// System States の safe retry で、主 monitor の probe が上限 4 件に対して 5 件になる失敗が Linux の desktop だけで起きる。
// その 5 件目を区別するためだけの記録（失敗したときだけ、結果のディレクトリへ JSON を 1 件保存する）。
// - mock が probe を受け付ける場所は systemServer.probe の 1 か所（record("probe")）。mock が window に公開される瞬間
//   （system-server.ts の window.__fdSaSystemServer = systemServer）に 1 回だけ包む。React の最初の描画より前なので、
//   useConnectivity が描画で受け取る api.probe も包んだ関数になる。包んだ関数は元の Promise をそのまま返す。
// - 記録するのは、再接続のボタンの click（capture）の時刻と主 monitor の probe の数、各 probe の受付の順番、接続先の分類、
//   呼び出し元の分類、受付の時点の再接続の表示（状態、失敗の回数、次の確認）、abort と決着の時刻と種類だけ（件数の上限あり）。
// - 時刻はページの Date.now（page.clock。useConnectivity の既定の時計と同じ）。出力では最初の click からの差（ms）にする。
// - タイマーは包まない。stack は呼び出し元の分類にだけ使い、保存しない。要求の内容、ID、画面の文章は出力しない。

export const SYSTEM_RETRY_TITLE = "safe retry: probes back off and stop at the limit; attempts are not re-announced; manual retry recovers"
export const SYSTEM_RETRY_FAILURE_FILE = "system-retry-probes-after-failure.json"
const LIMIT_MS = 1500
const MAX_PROBES = 32 // 初期化の script の中の上限（32）と同じ

/** Linux の desktop の、この題名と完全に一致する test だけで使う */
export const systemRetryRecordApplies = (info: { title: string; project: { name: string } }, platform: string = process.platform) =>
  platform === "linux" && info.project.name === "desktop" && info.title === SYSTEM_RETRY_TITLE

type Row = Record<string, unknown>
declare global {
  interface Window {
    __fdSaRetryFailureRecord?: { installed: boolean; dropped: number; clicks: Row[]; probes: Row[]; ui: () => Row }
  }
}

/** page.addInitScript に渡す。外の変数と import を参照しない */
export function systemRetryRecorderInitScript() {
  if (window !== window.top) return
  type Server = { probe: (options: { signal?: AbortSignal; target?: string }) => Promise<void>; requests: { kind: string; detail?: string }[] }
  const scope = window as unknown as Record<string, unknown>
  const text = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.textContent ?? null
  const ui = () => {
    const next = text("sys-retry-next")
    const seconds = next === null ? null : /^(\d+) 秒後$/.exec(next)
    return {
      status: document.querySelector('[data-testid="sys-retry-status"]')?.getAttribute("data-status") ?? null,
      attempt: Number.parseInt(text("sys-retry-attempt") ?? "", 10),
      next: seconds ? Number(seconds[1]) : next === "確認しています" ? "checking" : next === "予定していません" ? "none" : next === null ? null : "other",
    }
  }
  const monitorCount = (server: Server) => server.requests.filter((r) => r.kind === "probe" && r.detail === undefined).length
  const record = { installed: false, dropped: 0, clicks: [] as Row[], probes: [] as Row[], ui }
  scope.__fdSaRetryFailureRecord = record
  // 呼び出し元：stack の中で、配信された module の最初の frame のファイル名だけで分類する（stack は保存しない）
  const callerOf = (stack: string | undefined) => {
    for (const line of (stack ?? "").split("\n")) {
      const match = /(https?:\/\/[^\s()]+?):\d+:\d+\)?\s*$/.exec(line)
      if (!match) continue
      const file = match[1].split("?")[0].split("/").pop()
      return file === "system-status-hooks.ts" ? "connectivity-hook" : file === "system-screens.tsx" ? "system-screens" : "other"
    }
    return "unknown"
  }
  // 基準：テストの click と同じ capture の段階で、同じ式で数える
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('[data-testid="sys-retry"] button') || record.clicks.length >= 4) return
    const server = scope.__fdSaSystemServer as Server | undefined
    record.clicks.push({ at: Date.now(), monitorCount: server ? monitorCount(server) : null, ...ui() })
  }, true)
  const wrap = (server: Server) => {
    const original = server.probe
    server.probe = function (this: unknown, options) {
      const requestIndex = server.requests.length
      const caller = callerOf(new Error().stack)
      const before = { at: Date.now(), ...ui() }
      const result = original.call(this, options)
      const target = options?.target
      const entry: Row = {
        requestIndex, accepted: server.requests[requestIndex]?.kind === "probe", monitorCount: monitorCount(server),
        target: target === undefined ? "none" : target === "tokyo" || target === "osaka" ? target : "other", caller, ...before,
        abortAt: options?.signal?.aborted ? before.at : null, settle: null, settleAt: null,
      }
      if (record.probes.length < 32) record.probes.push(entry)
      else record.dropped++
      options?.signal?.addEventListener("abort", () => { entry.abortAt ??= Date.now() }, { once: true })
      void result.then(
        () => { entry.settle = "resolve"; entry.settleAt = Date.now() },
        (error: unknown) => {
          entry.settle = error instanceof DOMException && error.name === "AbortError" ? "abort" : (error as { code?: unknown } | null)?.code === "network" ? "network" : "other"
          entry.settleAt = Date.now()
        },
      )
      return result
    }
  }
  Object.defineProperty(window, "__fdSaSystemServer", {
    configurable: true,
    enumerable: true,
    get: () => undefined,
    set(value: Server | undefined) {
      if (value && typeof value.probe === "function") { wrap(value); record.installed = true }
      // 以後は、記録がない場合と同じ通常の値にする
      Object.defineProperty(window, "__fdSaSystemServer", { value, writable: true, configurable: true, enumerable: true })
    },
  })
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)
const int = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null)
const bool = (v: unknown) => (typeof v === "boolean" ? v : null)
const member = (v: unknown, values: readonly string[]) => (typeof v === "string" && values.includes(v) ? v : null)
const rows = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max).map((x) => (x && typeof x === "object" ? (x as Row) : {})) : [])
const STATUS = ["unknown", "online", "connecting", "offline"] as const

/** ページから読んだ値を、決めた項目と値だけにする。時刻は最初の click（なければ最初の probe）からの差 */
export function sanitizeSystemRetryRecord(raw: unknown) {
  const value = raw && typeof raw === "object" ? (raw as Row) : {}
  const clicks = rows(value.clicks, 4)
  const probes = rows(value.probes, MAX_PROBES)
  const base = num(clicks[0]?.at) ?? num(probes[0]?.at)
  const rel = (v: unknown) => (num(v) !== null && base !== null ? (v as number) - base : null)
  const ui = (r: Row) => ({ status: member(r.status, STATUS), attempt: int(r.attempt), next: int(r.next) ?? member(r.next, ["checking", "none", "other"]) })
  const dropped = (int(value.dropped) ?? 0) + Math.max(0, (Array.isArray(value.probes) ? value.probes.length : 0) - MAX_PROBES)
  const observed = new Set(probes.filter((p) => p.accepted === true).map((p) => int(p.requestIndex)))
  const probeIndexes = Array.isArray(value.probeIndexes) ? value.probeIndexes.slice(0, 64).map(int).filter((i) => i !== null) : []
  return {
    installed: bool(value.installed),
    droppedProbes: dropped,
    baseline: clicks.map((c) => ({ atMs: rel(c.at), monitorCount: int(c.monitorCount), ...ui(c) })),
    probes: probes.map((p, i) => ({
      order: i + 1, requestIndex: int(p.requestIndex), accepted: bool(p.accepted), monitorCount: int(p.monitorCount),
      target: member(p.target, ["none", "tokyo", "osaka", "other"]), caller: member(p.caller, ["connectivity-hook", "system-screens", "other", "unknown"]),
      atMs: rel(p.at), ...ui(p), abortAtMs: rel(p.abortAt), settle: member(p.settle, ["resolve", "network", "abort", "other"]), settleAtMs: rel(p.settleAt),
    })),
    // 件数の上限を超えた場合（droppedProbes > 0）は、記録しなかった probe も unobserved に入る
    coverage: { probesInMock: probeIndexes.length, unobserved: probeIndexes.filter((i) => !observed.has(i)).slice(0, 16) },
    final: { ...ui(value.final && typeof value.final === "object" ? (value.final as Row) : {}), monitorCount: int(value.monitorCount) },
  }
}

/** afterEach で、予期しない結果のときだけ呼ぶ。1 回の evaluate（上限 1.5 秒）と書き込み（上限 1.5 秒）。例外は外へ出さない */
export async function saveSystemRetryFailure(page: Pick<Page, "evaluate">, info: Pick<TestInfo, "outputPath">): Promise<void> {
  let capture: Row
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    const evaluation = page.evaluate(() => {
      const record = window.__fdSaRetryFailureRecord
      const requests = window.__fdSaSystemServer?.requests ?? []
      return record ? {
        installed: record.installed, dropped: record.dropped, clicks: record.clicks, probes: record.probes, final: record.ui(),
        probeIndexes: requests.flatMap((r, i) => (r.kind === "probe" ? [i] : [])).slice(0, 64),
        monitorCount: requests.filter((r) => r.kind === "probe" && r.detail === undefined).length,
      } : null
    })
    evaluation.catch(() => {})
    const raw = await Promise.race([
      evaluation,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), LIMIT_MS) }),
    ]).finally(() => { if (timer) clearTimeout(timer) })
    capture = raw ? { ok: true, reason: null, ...sanitizeSystemRetryRecord(raw) } : { ok: false, reason: "recorder-absent" }
  } catch (error) {
    capture = { ok: false, reason: error instanceof Error && error.message === "timeout" ? "timeout" : "evaluate-failed" }
  }
  try {
    // 元の error、題名、project は Playwright の結果と結果のディレクトリ名に残るので書かない
    await writeFile(info.outputPath(SYSTEM_RETRY_FAILURE_FILE), `${JSON.stringify({ version: 1, capture })}\n`, { flag: "wx", mode: 0o600, signal: AbortSignal.timeout(LIMIT_MS) })
  } catch {
    // 記録できなくても、元の結果を変えない
  }
}
