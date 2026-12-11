"use client"

import * as React from "react"

import { FormSaveError, stableKey } from "@/patterns/form-state"
import { useScopeGuard, type ScopeTicket } from "@/patterns/scope-guard"

// Flow Design Save Modes（Patterns / Forms & Workflows）
// 明示的な保存（useFormState）以外の 2 つの保存の方式。定義は docs/web/patterns/create-and-edit.md の「保存の方式」を参照。
//
//   即時保存（useInstantSave） … 独立した Switch や単一の項目。切り替えた時点で保存する。
//   自動保存（useAutosave）    … 文書やメモなどの継続的な入力。入力が止まってから保存する。
//
// 保存の結果（save が投げる例外で区別する）
//   成功                       … save が値を返す
//   確定した失敗               … FormSaveError(message, "failed")。保存されていない
//   結果が不明                 … FormSaveError(message, "unknown")、またはそれ以外の例外（通信の例外など）。
//                                 サーバーで処理が終わっている可能性があるため、自動で再実行しない
//
// スコープと世代：scopeKey（アカウント、ワークスペース、レコード）の変更とアンマウントで世代を進め、
// それより前に始めた保存の結果で、新しいスコープの表示と状態を変えない。AbortSignal はサーバーでの処理の取り消しを保証しない。
//
// 保存の API、冪等性、再試行の方針、通知の文言は製品が持つ。
//
// 選び方（docs/web/patterns/create-and-edit.md の「即時保存と設定の保存の選び方」）
// - サーバーに保存する設定で、権限（forbidden）、競合（conflict、版）、部分的な保存（partial）を扱う場合は、
//   setting-save.ts の useInstantSettings、useSettingsForm を使う。
// - useInstantSave は、1 つの値だけを保存し、成功、確定した失敗、結果が不明の 3 つだけで足りる場合に使う。
// - 1 つの保存の対象は、1 つの hook のインスタンスだけが持つ。画面は、保存した値の写しを別の state に持たない。
// - useAutosave は、スコープが変わった描画の value を新しいスコープの保存済みの値とみなす。その描画で新しいスコープの値を
//   渡すか、key で作り直す。入力が止まる前にスコープが変わった値は保存しない。

const outcomeOf = (error: unknown) => (error instanceof FormSaveError ? error.outcome : "unknown")

export type InstantSaveStatus = "idle" | "saving" | "saved" | "failed" | "unknown" | "checking"

/**
 * 即時保存。
 * - 保存中は新しい値を表示し、次の変更を受け付けない（change は false を返す）。製品は保存中の操作部品を disabled にする。
 * - 確定した失敗：最後に保存できた値に戻す（failed）。
 * - 結果が不明：値を戻さない。保存した値かどうかがわからないことを示し（unknown）、次の変更を受け付けない。
 *   verify（サーバーの値を読む処理）を渡すと、verify() で確かめて表示をサーバーの値にそろえる。
 *   value（サーバーが保存している値）が変わった場合も、その値で確かめたとして解く。
 */
export function useInstantSave<T>({
  value: savedValue,
  save,
  verify,
  scopeKey,
}: {
  /**
   * サーバーが保存している値。再取得などで変わった場合は、保存中でなければ表示に反映する。
   * 結果が不明な間に変わった場合は、その値で確かめたとして解く。そのため、保存より前に始めた取得の応答を渡さない
   * （保存が終わった後に始めた取得の値だけを渡す。製品の責務）
   */
  value: T
  save: (next: T, context: { signal: AbortSignal }) => Promise<void>
  /** サーバーの値を読み直す（結果が不明の後の確認）。現在のスコープの認可で照会する（製品の API の責務） */
  verify?: (context: { signal: AbortSignal }) => Promise<T>
  /** アカウント、ワークスペース、認可の範囲、レコードなど。変わったら、古い保存の結果を使わず、value の値から始め直す */
  scopeKey?: string
}) {
  // スコープの境界は useScopeGuard で扱う（commit の時点で世代を進める。古い描画の関数からの開始を拒否する）。
  const guard = useScopeGuard(scopeKey)
  const [raw, setRaw] = React.useState<{ owner: object; value: T; status: InstantSaveStatus }>(() => ({
    owner: guard,
    value: savedValue,
    status: "idle",
  }))
  // 状態はスコープ（guard。A → B → A の最初の A と最後の A は別のオブジェクト）と組で持つ。
  // 新しいスコープの最初の描画から、前のスコープの値と状態を表示しない（effect を待たない）。
  const view = raw.owner === guard ? raw : { owner: guard, value: savedValue, status: "idle" as InstantSaveStatus }
  // 処理中の判定と、最後に保存できた値。commit されたスコープのものだけを持つ（layout effect で作り直す）。
  // op は実行中の保存か確認（利用者の操作で始めた処理）。結果は op.ticket で照合する
  const slotRef = React.useRef<{ owner: object | null; confirmed: T; busy: boolean; unknown: boolean; op: { ticket: ScopeTicket } | null }>({
    owner: null,
    confirmed: savedValue,
    busy: false,
    unknown: false,
    op: null,
  })

  // スコープの変更の commit（とマウント）：その時点の value から始め直す
  React.useLayoutEffect(() => {
    const slot = slotRef.current
    if (slot.owner === guard) {
      // 同じスコープで layout effect をもう一度実行した（StrictMode の effect の再実行（開発時）と、Suspense の再表示）。
      // useScopeGuard は世代を進め、実行中の処理の Ticket は最新ではなくなるが、この hook の state（保存中）は残る。
      // 利用者の操作で始めた処理は setup が始め直さないため、新しい世代の Ticket で引き継ぐ（引き継がないと、結果を反映できず、
      // 保存中のまま残る）。Suspense で隠している間に届いた結果は、引き継ぐ前のため捨てる（保存中のまま残る）
      if (slot.op && !guard.isCurrent(slot.op.ticket)) slot.op.ticket = guard.begin("instant-save")
      return
    }
    slotRef.current = { owner: guard, confirmed: savedValue, busy: false, unknown: false, op: null }
    setRaw({ owner: guard, value: savedValue, status: "idle" })
  }, [guard])

  // 同じスコープでサーバーの値が変わった：保存中でなければ表示に反映する
  React.useEffect(() => {
    const slot = slotRef.current
    if (slot.owner !== guard || slot.busy) return
    slot.confirmed = savedValue
    const wasUnknown = slot.unknown
    slot.unknown = false
    setRaw((r) => (r.owner !== guard ? r : { owner: guard, value: savedValue, status: wasUnknown ? "idle" : r.status }))
  }, [savedValue, guard])

  const change = React.useCallback(
    (next: T) => {
      const slot = slotRef.current
      // 古い描画の関数（前のスコープ、A → B → A の最初の A）、commit の前、アンマウントの後からは始めない
      if (slot.owner !== guard || slot.busy || slot.unknown) return false
      const ticket = guard.begin("instant-save")
      if (!guard.isCurrent(ticket)) return false
      const op = { ticket }
      slot.busy = true
      slot.op = op
      setRaw({ owner: guard, value: next, status: "saving" })
      save(next, { signal: ticket.signal }).then(
        () => {
          if (!guard.isLatest(op.ticket)) return
          guard.release(op.ticket)
          slot.busy = false
          slot.op = null
          slot.confirmed = next
          setRaw({ owner: guard, value: next, status: "saved" })
        },
        (error) => {
          if (!guard.isLatest(op.ticket)) return
          guard.release(op.ticket)
          slot.busy = false
          slot.op = null
          if (outcomeOf(error) === "failed") {
            // 保存できなかった値を表示し続けない。最後に保存できた値に戻す
            setRaw({ owner: guard, value: slot.confirmed, status: "failed" })
            return
          }
          // 結果が不明：表示を戻すと、サーバーの値も戻ったと誤解させるため、値は変えずに不明であることを示す
          slot.unknown = true
          setRaw((r) => ({ owner: guard, value: r.owner === guard ? r.value : next, status: "unknown" }))
        }
      )
      return true
    },
    [guard, save]
  )

  /** 結果が不明な場合に、サーバーの値を読んで表示をそろえる。確かめられたら true */
  const check = React.useCallback(async () => {
    const slot = slotRef.current
    if (!verify || slot.owner !== guard || slot.busy) return false
    const ticket = guard.begin("instant-save")
    if (!guard.isCurrent(ticket)) return false
    const op = { ticket }
    slot.busy = true
    slot.op = op
    setRaw((r) => ({ ...(r.owner === guard ? r : { owner: guard, value: slot.confirmed }), status: "checking" }))
    try {
      const actual = await verify({ signal: ticket.signal })
      // 別のスコープ（古い画面からの照会を含む）の結果を、現在の表示に反映しない
      if (!guard.isLatest(op.ticket)) return false
      guard.release(op.ticket)
      slot.busy = false
      slot.op = null
      slot.unknown = false
      slot.confirmed = actual
      setRaw({ owner: guard, value: actual, status: "idle" })
      return true
    } catch {
      if (!guard.isLatest(op.ticket)) return false
      guard.release(op.ticket)
      slot.busy = false
      slot.op = null
      setRaw((r) => ({ ...(r.owner === guard ? r : { owner: guard, value: slot.confirmed }), status: slot.unknown ? "unknown" : "idle" }))
      return false
    }
  }, [guard, verify])

  const status = view.status
  return { value: view.value, status, pending: status === "saving" || status === "checking", unknown: status === "unknown", change, check }
}

export type AutosaveStatus = "saved" | "unsaved" | "saving" | "failed" | "unknown"

/**
 * 自動保存。value が保存した値と変わったら、入力が止まってから（delayMs）保存する。
 * - 保存中に値が変わった場合は、保存が終わった後に、最新の値をもう一度保存する。保存中の値を保存済みと誤認しない。
 * - 確定した失敗：failed。値が変わるか retry() を呼ぶまで保存しない（自動で繰り返さない）。
 * - 結果が不明：unknown。値が変わっても自動では保存しない。retry()（利用者の明示的な操作）か markSaved（確かめた結果）で解く。
 *   文書の全体を保存する API のように、同じ値の保存を繰り返しても結果が変わらない（冪等である）場合だけ retry を置く。
 * - flush() は待たずに保存し、最新の値が保存できたかを返す（移動の前の保存など）。結果が不明の間は保存せずに false を返す。
 * - scopeKey が変わったら、古い保存の結果を使わず、その時点の値を保存済みとして始め直す（別の文書を開いた）。
 */
export function useAutosave<T>({
  value,
  save,
  delayMs = 1000,
  enabled = true,
  scopeKey,
}: {
  value: T
  save: (value: T, context: { signal: AbortSignal }) => Promise<void>
  delayMs?: number
  /** false の間は保存しない（読み込み中、権限がないなど） */
  enabled?: boolean
  scopeKey?: string
}) {
  const key = stableKey(value)
  const [savedKey, setSavedKey] = React.useState(key)
  const [saving, setSaving] = React.useState(false)
  const [failure, setFailure] = React.useState<{ key: string; outcome: "failed" | "unknown" } | null>(null)
  const [savedAt, setSavedAt] = React.useState<Date | null>(null)
  // 描画の中で ref を書き換えない。commit されていない描画（中断された transition など）の値と save で保存しないため、
  // commit の時点（layout effect）で更新する。
  const latest = React.useRef({ value, key, save })
  const inflight = React.useRef<Promise<boolean> | null>(null)
  const savedKeyRef = React.useRef(savedKey)
  React.useLayoutEffect(() => {
    latest.current = { value, key, save }
    savedKeyRef.current = savedKey
  })
  const unknownRef = React.useRef(false)
  const generation = React.useRef(0)
  const scopeRef = React.useRef(scopeKey)
  const controllerRef = React.useRef<AbortController | null>(null)
  // 実行中の保存と、その結果を照合する世代。Suspense の再表示で、新しい世代に引き継ぐ（下のアンマウントの effect）。
  // スコープの変更で消す（その保存の結果は使わない。再表示でも引き継がない）
  const opRef = React.useRef<{ generation: number } | null>(null)

  // スコープの変更は commit の時点で反映する（passive effect まで待つと、その間に届いた古い保存の結果を受け付ける）
  React.useLayoutEffect(() => {
    if (scopeRef.current === scopeKey) return
    scopeRef.current = scopeKey
    generation.current++
    controllerRef.current?.abort()
    inflight.current = null
    opRef.current = null
    unknownRef.current = false
    savedKeyRef.current = latest.current.key
    setSavedKey(latest.current.key)
    setSaving(false)
    setFailure(null)
    setSavedAt(null)
  }, [scopeKey])

  // アンマウント：世代を進め、保存の待機を中止する。本当のアンマウントの場合だけ行う（useFormState と同じ規則）。
  // StrictMode の effect の再実行（開発時）は、cleanup の直後に同じインスタンスで setup を実行し、state を残す。
  // その前に始めた保存（markSaved と flush を同じ操作で呼んだ場合など）を無効にすると、saving のまま残る。
  // 再実行の cleanup と setup は同じ同期の処理の中で続くため、cleanup の後の microtask で、setup が実行されていない場合だけ行う
  // （react-dom 19.3.1 の doubleInvokeEffectsOnFiber で確かめた）。
  // 中止するのは、cleanup の時点で待っている保存だけにする。cleanup の後に flush() が始めた保存（アンマウントの処理の中で
  // 未保存の値を保存する場合）は中止しない。その flush() は、結果を使わずに false を返す。
  // Suspense が内容を隠すと、cleanup が実行され、microtask で世代を進めて待機を中止する（アンマウントと区別できない）。再表示では
  // setup だけを実行し、state（saving）は残る。setup の時点で実行中の保存が古い世代なら、新しい世代に引き継ぎ、再表示の後に
  // 届いた結果を反映する（useInstantSave と同じ）。非表示の間に届いた結果は、アンマウントの後の結果と区別できないため捨てる
  // （saving のまま残る）。signal に従って中止する save（fetch に signal を渡すなど）は、隠した時点の中止で非表示の間に失敗するため、
  // この場合に当たる（再表示の後に結果を反映できず、saving のまま残る）
  const mountedRef = React.useRef(false)
  React.useLayoutEffect(() => {
    mountedRef.current = true
    const op = opRef.current
    if (op && op.generation !== generation.current) op.generation = generation.current
    return () => {
      mountedRef.current = false
      const controller = controllerRef.current
      queueMicrotask(() => {
        if (mountedRef.current) return
        generation.current++
        controller?.abort()
      })
    }
  }, [])

  const run = React.useCallback((): Promise<boolean> => {
    if (unknownRef.current) return Promise.resolve(false)
    if (inflight.current) {
      // 保存中なら、終わった後に最新の値を保存する（実行中の保存の世代で照合する。Suspense の再表示で引き継いだ場合を含む）
      const running = opRef.current
      const gen = generation.current
      return inflight.current.then((ok) =>
        (running?.generation ?? gen) !== generation.current || !ok ? false : latest.current.key === savedKeyRef.current ? true : run()
      )
    }
    const { value: v, key: k, save: fn } = latest.current
    if (k === savedKeyRef.current) return Promise.resolve(true)
    const controller = new AbortController()
    controllerRef.current = controller
    setSaving(true)
    const op = { generation: generation.current }
    opRef.current = op
    const p = fn(v, { signal: controller.signal }).then(
      () => {
        if (op.generation !== generation.current || !mountedRef.current) return false
        if (opRef.current === op) opRef.current = null
        inflight.current = null
        savedKeyRef.current = k
        setSavedKey(k)
        setSavedAt(new Date())
        setFailure(null)
        setSaving(false)
        return latest.current.key === k
      },
      (error) => {
        if (op.generation !== generation.current || !mountedRef.current) return false
        if (opRef.current === op) opRef.current = null
        inflight.current = null
        const outcome = outcomeOf(error)
        if (outcome === "unknown") unknownRef.current = true
        setFailure({ key: k, outcome })
        setSaving(false)
        return false
      }
    )
    inflight.current = p
    return p
  }, [])

  React.useEffect(() => {
    if (!enabled || key === savedKey || saving || failure?.outcome === "unknown" || key === failure?.key) return
    const timer = window.setTimeout(() => void run(), delayMs)
    return () => window.clearTimeout(timer)
  }, [enabled, key, savedKey, saving, failure, delayMs, run])

  const status: AutosaveStatus = saving
    ? "saving"
    : failure?.outcome === "unknown"
      ? "unknown"
      : key === savedKey
        ? "saved"
        : failure?.key === key
          ? "failed"
          : "unsaved"

  return {
    status,
    /** 最後に保存できた時刻 */
    savedAt,
    /** 保存していない変更がある（保存中と、結果が不明を含む） */
    hasUnsavedChanges: key !== savedKey || failure?.outcome === "unknown",
    flush: run,
    /** 利用者の明示的な操作で、もう一度保存する（確定した失敗の後、または冪等な保存で結果が不明の後） */
    retry: () => {
      unknownRef.current = false
      setFailure(null)
      return run()
    },
    /** 製品が確かめた値、または別の経路で保存した値を、保存済みにする。結果が不明な状態も解く */
    markSaved: (v: T) => {
      const k = stableKey(v)
      unknownRef.current = false
      setFailure(null)
      savedKeyRef.current = k
      setSavedKey(k)
    },
  }
}
