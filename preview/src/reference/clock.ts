// Pages の共通の基盤：模擬の時計（プレビュー専用。Registry には含めない）。
// 模擬のサービスの業務の時刻（登録日時、通知の発生時刻、セッションと確認コードの期限、ジョブの進行、集計の「今日」）は、
// すべてこの時計から求める。実際の時刻（Date.now()）を業務の時刻に使わない。そのため、検品は実行した日時に依存しない。
//
// - 固定の初期時点（REFERENCE_INITIAL_TIME）から始まる。advance、advanceTo で進める（戻せない）。
// - schedule で登録した処理は、時計が期限に達したときに、期限の順に実行する（実時間のタイマーを使わない）。
// - followRealTime を呼んだ間だけ、実時間の経過に合わせて進む（個別のプレビューで、ジョブの進行を画面で確かめるため）。
//   検品では呼ばずに advance で進めるか、Playwright の page.clock で実時間のタイマーごと制御する。
// - 応答の遅延（transport.ts の latency）は通信の模擬であり、この時計ではなく実時間のタイマーを使う。

/** 初期時点：2026 年 11 月 25 日 10:00:00（日本時間）。Data Analysis の検証画面の基準日（ANALYSIS_TODAY）と同じ日 */
export const REFERENCE_INITIAL_TIME = Date.UTC(2026, 10, 25, 1, 0, 0)

export type ClockListener = (now: number) => void

export type MockClock = {
  /** 初期時点（エポックからのミリ秒） */
  readonly initial: number
  /** 現在の業務の時刻（エポックからのミリ秒） */
  now: () => number
  /** ms だけ進める。その間に期限に達した処理を、期限の順に実行する。負の値、有限でない値は RangeError */
  advance: (ms: number) => void
  /** 指定した時刻まで進める。現在より前の時刻は RangeError（時計は戻せない） */
  advanceTo: (epochMs: number) => void
  /** delayMs 後に実行する処理を登録する。戻り値を呼ぶと取り消す */
  schedule: (fn: () => void, delayMs: number) => () => void
  /** 時刻が進むたびに呼ぶ。戻り値を呼ぶと解除する */
  subscribe: (listener: ClockListener) => () => void
  /**
   * 実時間の経過に合わせて進める（intervalMs ごとに、経過した実時間だけ進める）。戻り値を呼ぶと止まる。
   * 重ねて呼んだ場合は、すべての戻り値が呼ばれるまで続く
   */
  followRealTime: (options?: { intervalMs?: number }) => () => void
  /** 登録されていて、まだ実行していない処理の件数（検品用） */
  pending: () => number
  /** 初期時点に戻し、登録された処理をすべて取り消す（模擬のバックエンドの初期化だけが呼ぶ） */
  reset: () => void
}

type Timer = { id: number; at: number; fn: () => void }

export function createMockClock(initial: number = REFERENCE_INITIAL_TIME): MockClock {
  if (!Number.isFinite(initial)) throw new RangeError("createMockClock: initial が有限の数ではありません")
  let current = initial
  let nextId = 1
  let timers: Timer[] = []
  const listeners = new Set<ClockListener>()
  let followers = 0
  let handle: ReturnType<typeof setInterval> | null = null
  let lastReal = 0

  const notify = () => {
    for (const l of [...listeners]) l(current)
  }

  const advanceTo = (target: number) => {
    if (!Number.isFinite(target)) throw new RangeError("MockClock: 時刻が有限の数ではありません")
    if (target < current) throw new RangeError("MockClock: 時計は戻せません")
    // 期限の順（同じ期限は登録の順）に 1 つずつ実行する。実行した処理が登録した処理も、期限が範囲の中なら実行する。
    for (;;) {
      const due = timers.filter((t) => t.at <= target).sort((a, b) => a.at - b.at || a.id - b.id)[0]
      if (!due) break
      timers = timers.filter((t) => t !== due)
      current = Math.max(current, due.at)
      due.fn()
    }
    current = target
    notify()
  }

  return {
    initial,
    now: () => current,
    advance(ms) {
      if (!Number.isFinite(ms) || ms < 0) throw new RangeError("MockClock: 進める時間は 0 以上の有限の数にします")
      advanceTo(current + ms)
    },
    advanceTo,
    schedule(fn, delayMs) {
      const timer: Timer = { id: nextId++, at: current + Math.max(0, Number.isFinite(delayMs) ? delayMs : 0), fn }
      timers.push(timer)
      return () => {
        timers = timers.filter((t) => t !== timer)
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    followRealTime({ intervalMs = 250 } = {}) {
      followers += 1
      if (handle === null) {
        lastReal = Date.now()
        handle = setInterval(() => {
          const real = Date.now()
          const elapsed = real - lastReal
          lastReal = real
          if (elapsed > 0) advanceTo(current + elapsed)
        }, intervalMs)
      }
      let stopped = false
      return () => {
        if (stopped) return
        stopped = true
        followers -= 1
        if (followers === 0 && handle !== null) {
          clearInterval(handle)
          handle = null
        }
      }
    },
    pending: () => timers.length,
    reset() {
      timers = []
      current = initial
      lastReal = Date.now()
      notify()
    },
  }
}
