// Pages の共通の基盤：通信の模擬（プレビュー専用。Registry には含めない）。
// 要求を記録し、サーバーでの処理の実行（execute）と、応答の到着を分けて扱う。
//
// 要求の流れ
//   受け付け（received）→ 実行（executed）→ 応答（responded）
//   実行の前に失われた要求（network-before、オフライン）は、処理されない。実行の後に応答が失われた要求（network-after）は、
//   処理されている。どちらも、呼び出した側は同じ例外（ReferenceNetworkError）を受け取り、区別できない（結果が不明）。
//
// 検品からの制御（control）
// - hold(kind, stage)：その種類の要求を保留する。before-respond（既定）は、実行した後で応答だけを保留する。
//   before-execute は、実行そのものを保留する（解放した順に実行される。サーバーでの処理の順序の入れ替わりを再現する）。
//   保留した要求は AbortSignal に従わない（中止を無視して処理を続け、後から応答を返すサーバーを再現する）。
// - release(filter)：保留した要求を解放する。順序の検品は、解放の順序で決める（応答の遅延を長くして順序を作らない）。
// - failNext(kind, mode)、failAlways(kind, mode)：失敗を起こす。failNext の reason は、invalid の項目の理由（fieldErrors）にする。
// - setOffline(true)：すべての要求が、実行の前に失われる。
// 応答の内容は、実行した時点のデータで決まる（後から解放した古い要求は、古いデータを返す）。
// 応答の遅延（latency）は実時間のタイマーを使う。0 以下の場合は、タイマーを使わずに次のマイクロタスクで応答する。

import { ReferenceNetworkError, ReferenceRequestError } from "./results"

/**
 * 失敗の種類。
 * - network-before：要求がサーバーに届かなかった（処理されない。結果が不明の例外）
 * - network-after：処理された後で、応答が届かなかった（処理されている。結果が不明の例外）
 * - unavailable：サービスが応答しなかった（処理されない。503 の例外。結果が不明として扱う）
 * - rejected、conflict、forbidden、invalid：サーバーが処理せずに拒否した（確定した失敗）
 */
export type FailureMode = "network-before" | "network-after" | "unavailable" | "rejected" | "conflict" | "forbidden" | "invalid"
export type HoldStage = "before-execute" | "before-respond"

export type RequestRecord = {
  seq: number
  kind: string
  workspaceId: string | null
  userId: string | null
  /** 対象の ID、条件のキーなど */
  key: string
  operationId: string | null
  mutation: boolean
  /** サーバーで実行したか */
  executed: boolean
  /** 応答を返したか（例外の応答を含む） */
  settled: boolean
  /** 呼び出した側が待つのを中止したか */
  aborted: boolean
  /** 起こした失敗 */
  failure: FailureMode | "offline" | null
  /** 要求の内容（検品用）。パスワード、確認コードなどの秘密は、記録の前に伏せる */
  payload?: unknown
}

export type HeldRequest = { seq: number; kind: string; workspaceId: string | null; key: string; stage: HoldStage }
export type HeldFilter = { kind?: string; workspaceId?: string; key?: string; seq?: number }

export type RequestMeta = {
  kind: string
  workspaceId: string | null
  userId: string | null
  key: string
  operationId?: string | null
  mutation: boolean
  payload?: unknown
  signal?: AbortSignal
}

type Held = HeldRequest & { release: () => void }

const SECRET_KEYS = /password|code|token|secret|ticket/i

/** 記録に残す内容から、秘密の値を伏せる（キーの名前で判定する） */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEYS.test(k) && typeof v === "string" ? "[redacted]" : redact(v)]))
  }
  return value
}

const abortError = () => new DOMException("aborted", "AbortError")

export function createTransport({ latency = 0 }: { latency?: number } = {}) {
  const state = {
    latency: { default: latency } as Record<string, number>,
    hold: new Map<string, HoldStage>(),
    held: [] as Held[],
    requests: [] as RequestRecord[],
    failNext: new Map<string, { mode: FailureMode; reason?: string }[]>(),
    failAlways: new Map<string, FailureMode>(),
    offline: false,
    seq: 0,
  }

  const wait = (ms: number) =>
    ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve()

  /** 描画が終わるまで待つ（固定の時間ではなく、タスク 1 つと描画のフレーム 2 つ）。ブラウザの外では、タスク 1 つ */
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 0))
    if (typeof requestAnimationFrame === "function") await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  }

  function takeFailure(kind: string): { mode: FailureMode; reason?: string } | null {
    const queue = state.failNext.get(kind)
    if (queue && queue.length > 0) return queue.shift()!
    const always = state.failAlways.get(kind)
    return always ? { mode: always } : null
  }

  /**
   * 要求を処理する。execute は、サーバーでの処理（データの読み取りと変更）を同期で行い、応答の内容を返す。
   * injected は、サーバーが処理せずに拒否する失敗（rejected、conflict、forbidden、invalid）で、execute が応答の内容にする。
   * reason は、failNext で指定した invalid の項目の理由。
   */
  function perform<T>(meta: RequestMeta, execute: (injected: FailureMode | null, reason?: string) => T): Promise<T> {
    const record: RequestRecord = {
      seq: ++state.seq,
      kind: meta.kind,
      workspaceId: meta.workspaceId,
      userId: meta.userId,
      key: meta.key,
      operationId: meta.operationId ?? null,
      mutation: meta.mutation,
      executed: false,
      settled: false,
      aborted: false,
      failure: null,
      payload: meta.payload === undefined ? undefined : redact(meta.payload),
    }
    state.requests.push(record)
    const taken = state.offline ? null : takeFailure(meta.kind)
    const failure = state.offline ? "offline" : (taken?.mode ?? null)
    record.failure = failure

    type Outcome = { ok: true; value: T } | { ok: false; error: unknown }
    const run = (): Outcome => {
      if (failure === "offline" || failure === "network-before") return { ok: false, error: new ReferenceNetworkError() }
      if (failure === "unavailable") return { ok: false, error: new ReferenceRequestError("unavailable", "サービスが応答しませんでした") }
      try {
        const value = execute(failure === "network-after" ? null : failure, taken?.reason)
        record.executed = true
        return failure === "network-after" ? { ok: false, error: new ReferenceNetworkError() } : { ok: true, value }
      } catch (error) {
        // 処理の中の例外（認証の失効、権限不足など）は、サーバーが応答した失敗。サービスの停止（503）は、処理していない
        record.executed = !(error instanceof ReferenceRequestError && error.code === "unavailable")
        return failure === "network-after" && record.executed ? { ok: false, error: new ReferenceNetworkError() } : { ok: false, error }
      }
    }

    const stage = state.hold.get(meta.kind)
    const promise = new Promise<T>((resolve, reject) => {
      const finish = (outcome: Outcome) => (outcome.ok ? resolve(outcome.value) : reject(outcome.error))
      if (stage) {
        // 保留：中止を無視する。before-respond は、いま実行して、応答だけを保留する
        const early = stage === "before-respond" ? run() : null
        meta.signal?.addEventListener("abort", () => (record.aborted = true))
        state.held.push({ seq: record.seq, kind: meta.kind, workspaceId: meta.workspaceId, key: meta.key, stage, release: () => finish(early ?? run()) })
        return
      }
      if (meta.signal?.aborted) {
        record.aborted = true
        reject(abortError())
        return
      }
      const outcome = run()
      let done = false
      const onAbort = () => {
        if (done) return
        done = true
        record.aborted = true
        // 待つのを中止しただけで、サーバーでの処理（outcome）は取り消されない
        reject(abortError())
      }
      meta.signal?.addEventListener("abort", onAbort)
      void wait(state.latency[meta.kind] ?? state.latency.default).then(() => {
        if (done) return
        done = true
        meta.signal?.removeEventListener("abort", onAbort)
        finish(outcome)
      })
    })
    return promise.finally(() => {
      record.settled = true
    })
  }

  const matches = (h: HeldRequest, f: HeldFilter) =>
    (f.kind === undefined || h.kind === f.kind) && (f.workspaceId === undefined || h.workspaceId === f.workspaceId) && (f.key === undefined || h.key === f.key) && (f.seq === undefined || h.seq === f.seq)

  const control = {
    /** 応答の遅延（ms）。種類ごとに指定できる。指定のない種類は default */
    latency: state.latency,
    /** その種類の要求を保留する */
    hold(kind: string, stage: HoldStage = "before-respond") {
      state.hold.set(kind, stage)
    },
    /** 保留をやめる（保留中の要求は、release するまで残る） */
    unhold(kind?: string) {
      if (kind === undefined) state.hold.clear()
      else state.hold.delete(kind)
    },
    /** 保留中の要求を、受け付けた順に解放する。解放した件数を返す。解放の後、描画が終わるまで待つ */
    async release(filter: HeldFilter = {}) {
      const released = state.held.filter((h) => matches(h, filter))
      state.held = state.held.filter((h) => !matches(h, filter))
      for (const h of released) h.release()
      await settle()
      return released.length
    },
    held: (): HeldRequest[] => state.held.map(({ seq, kind, workspaceId, key, stage }) => ({ seq, kind, workspaceId, key, stage })),
    /** 受け付けた要求（種類で絞る） */
    requests: (kind?: string): RequestRecord[] => state.requests.filter((r) => kind === undefined || r.kind === kind),
    clearRequests() {
      state.requests = []
    },
    /** その種類の次の要求（times 回）を失敗させる。reason は invalid の項目の理由（サーバーの fieldErrors。利用者に示せる具体的な理由） */
    failNext(kind: string, mode: FailureMode, times = 1, reason?: string) {
      state.failNext.set(kind, [...(state.failNext.get(kind) ?? []), ...Array.from({ length: times }, () => (reason === undefined ? { mode } : { mode, reason }))])
    },
    /** その種類の要求を、常に失敗させる。null で解除する */
    failAlways(kind: string, mode: FailureMode | null) {
      if (mode === null) state.failAlways.delete(kind)
      else state.failAlways.set(kind, mode)
    },
    /** 失敗の設定をすべて解除する */
    clearFailures() {
      state.failNext.clear()
      state.failAlways.clear()
    },
    /** 保留中の要求を、応答を返さずに捨てる（初期化のとき。待っている側には、応答が届かないままになる） */
    dropHeld() {
      state.held = []
    },
    /** オフライン：すべての要求が、サーバーに届かない */
    setOffline(offline: boolean) {
      state.offline = offline
    },
    isOffline: () => state.offline,
    settle,
  }

  return { perform, control }
}

export type Transport = ReturnType<typeof createTransport>
export type TransportControl = Transport["control"]
