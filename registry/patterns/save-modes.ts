"use client"

import * as React from "react"

import { FormSaveError, stableKey } from "@/patterns/form-state"
import { usePresence, useScopeGuard, type ScopeTicket } from "@/patterns/scope-guard"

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
// スコープと世代：scopeKey（アカウント、ワークスペース、レコード）の変更と本当のアンマウントで世代を進め、
// それより前に始めた保存の結果で、新しいスコープの表示と状態を変えない。AbortSignal はサーバーでの処理の取り消しを保証しない。
// 保存の AbortSignal はスコープの変更でだけ中止する（本当のアンマウントでは中止しない。verify の signal は本当のアンマウントでも中止する）。
// 表示とアンマウント（usePresence）：Suspense の非表示と StrictMode の effect の再実行（開発の build）はアンマウントとして扱わない
// （世代を進めず、AbortSignal を中止しない）。隠している間に届いた結果は保持し、再表示の commit の後に反映する（結果の Promise も
// その時点の値で解決する）。本当のアンマウントは passive effect の cleanup の後の microtask で判定し、保持した結果は表示に反映しない。
// <Activity mode="hidden"> はアンマウントと同じに扱い（世代を進める）、再表示の時に実行中だった保存は結果が不明にする。
//
// 画面を離れたことでは保存しない：hook は、アンマウント（と <Activity> の非表示）を理由に新しい保存を始めない。
// - 即時保存：利用者の操作（change）が保存の指示であり、その時点で送る。アンマウントの時点で送るものはない。
// - 自動保存：入力が止まるのを待っている値は、アンマウントの時点で送らない（待機の timer を止める）。
//   アンマウントの処理の中（cleanup）とアンマウントの後の flush() も送らない。
// - アンマウントの前に指示された保存は続ける。実行中の保存は中止しない。保存中に呼んだ flush() は、実行中の保存が成功した後に、
//   flush() が送るかを判定した時点（次の microtask。判定の時点で Suspense が隠している場合は再表示の時点）の値を送る（その判定より前に移動の commit が実行された場合は送らない）。
//   アンマウントの後は、結果を画面に反映せず、callback を呼ばない（失敗の表示もない）。
//   Promise は実際の結果で解決する（結果を確かめられない場合は false。false は保存の失敗を意味しない）。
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

// useAutosave の 1 回の保存。generation と resets は送った時点の世代とスコープの変更の回数。
// detached：本当のアンマウント（と <Activity> の非表示）の後に送った保存（結果を state に反映しない）
type SaveOp = {
  generation: number
  resets: number
  key: string
  result: "saved" | "not-saved" | null
  detached: boolean
  promise?: Promise<boolean>
}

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
  // 隠している間（Suspense）に届いた結果を、再表示の後に反映する
  const presence = usePresence()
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
  const slotRef = React.useRef<{
    owner: object | null
    confirmed: T
    busy: boolean
    unknown: boolean
    op: { ticket: ScopeTicket; kind: "save" | "check" } | null
  }>({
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
      // 同じスコープで layout effect をもう一度実行した（Suspense の再表示、StrictMode の effect の再実行（開発の build）、
      // <Activity> の再表示）。Suspense と StrictMode では、useScopeGuard は世代を進めず、実行中の処理の Ticket はそのまま有効である
      // （隠している間に届いた結果は、再表示の後に反映する）。<Activity> の非表示はアンマウントと同じに扱い、useScopeGuard が世代を
      // 進めたため（保存は中止しない。確認は中止する）、実行中だった処理の結果は反映できない。保存中のまま残さず、保存は結果が不明にし、
      // 確認は確認の前の状態に戻す
      const op = slot.op
      if (op && !guard.isCurrent(op.ticket)) {
        slot.busy = false
        slot.op = null
        if (op.kind === "save") slot.unknown = true
        const status: InstantSaveStatus = slot.unknown ? "unknown" : "idle"
        setRaw((r) => ({ owner: guard, value: r.owner === guard ? r.value : slot.confirmed, status }))
      }
      return
    }
    slotRef.current = { owner: guard, confirmed: savedValue, busy: false, unknown: false, op: null }
    setRaw({ owner: guard, value: savedValue, status: "idle" })
  }, [guard])

  // 同じスコープでサーバーの値が変わった：保存中でなければ表示に反映する。
  // <Activity> の再表示と StrictMode の effect の再実行では、この effect の setup が同じ値で再び実行される。値が変わっていない場合は
  // 何もしない（再表示で「結果が不明」にした状態を、サーバーの値で確かめたとして解かない）
  const seenRef = React.useRef<{ owner: object | null; value: T }>({ owner: null, value: savedValue })
  React.useEffect(() => {
    const slot = slotRef.current
    if (slot.owner !== guard || slot.busy) return
    const seen = seenRef.current
    if (seen.owner === guard && Object.is(seen.value, savedValue)) return
    seenRef.current = { owner: guard, value: savedValue }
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
      // 利用者が指示した保存は、本当のアンマウントでは中止しない（スコープの変更では中止する）。結果は反映しない
      const ticket = guard.begin("instant-save", { abortOnUnmount: false })
      if (!guard.isCurrent(ticket)) return false
      const op = { ticket, kind: "save" as const }
      slot.busy = true
      slot.op = op
      setRaw({ owner: guard, value: next, status: "saving" })
      // 結果は、表示している時点で反映する（隠している間に届いた結果は、再表示の後。本当のアンマウントの後は反映しない）
      const discard = () => undefined
      save(next, { signal: ticket.signal }).then(
        () =>
          presence.whenShown(() => {
            if (!guard.isLatest(op.ticket)) return
            guard.release(op.ticket)
            slot.busy = false
            slot.op = null
            slot.confirmed = next
            setRaw({ owner: guard, value: next, status: "saved" })
          }, discard),
        (error) =>
          presence.whenShown(() => {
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
          }, discard)
      )
      return true
    },
    [guard, presence, save]
  )

  /**
   * 結果が不明な場合に、サーバーの値を読んで表示をそろえる。確かめられたら true。
   * 隠している間（Suspense）に結果が届いた場合は、再表示の後に反映し、その時点で解決する（本当のアンマウントでは確認の取得を中止し、false）
   */
  const check = React.useCallback(async () => {
    const slot = slotRef.current
    if (!verify || slot.owner !== guard || slot.busy) return false
    const ticket = guard.begin("instant-save")
    if (!guard.isCurrent(ticket)) return false
    const op = { ticket, kind: "check" as const }
    slot.busy = true
    slot.op = op
    setRaw((r) => ({ ...(r.owner === guard ? r : { owner: guard, value: slot.confirmed }), status: "checking" }))
    let result: { ok: true; actual: T } | { ok: false }
    try {
      result = { ok: true, actual: await verify({ signal: ticket.signal }) }
    } catch {
      result = { ok: false }
    }
    return presence.whenShown(
      () => {
        // 別のスコープ（古い画面からの照会を含む）の結果を、現在の表示に反映しない
        if (!guard.isLatest(op.ticket)) return false
        guard.release(op.ticket)
        slot.busy = false
        slot.op = null
        if (result.ok) {
          slot.unknown = false
          slot.confirmed = result.actual
          setRaw({ owner: guard, value: result.actual, status: "idle" })
          return true
        }
        setRaw((r) => ({ ...(r.owner === guard ? r : { owner: guard, value: slot.confirmed }), status: slot.unknown ? "unknown" : "idle" }))
        return false
      },
      () => false
    )
  }, [guard, presence, verify])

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
 * - 保存中に flush() を呼ぶと、実行中の保存が成功した後に、最新の値を保存する（実行中の保存が成功しなかった場合は送らずに false）。
 * - 画面を離れたことでは保存しない。入力が止まるのを待っている値は、アンマウントの時点で送らない。アンマウントの処理の中（cleanup）と
 *   アンマウントの後の flush() は送らず、最新の値が保存できたことを確かめられた場合だけ true を返す（実行中の保存があれば、その終了を待つ）。
 *   画面を離れる前に保存するかは、利用者が選ぶ（useUnsavedChanges の確認）。
 * - アンマウントの前に指示された保存は、アンマウントの後も続ける。実行中の保存は中止しない（スコープの変更では中止する）。
 *   保存中に呼んだ flush() は、実行中の保存が成功した後に、flush() が送るかを判定した時点（次の microtask。判定の時点で Suspense が隠している場合は再表示の時点）で
 *   commit されている値を送る（それより後の入力は指示されていないため送らない）。結果を待たずに移動し、移動の commit がその判定より前に
 *   実行された場合は送らない（下の「flush() は、表示しているかを、呼んだ時点ではなく、次の microtask で判定する」の項目）。
 *   アンマウントの後は state を変えず、flush() の Promise は実際の結果（最新の値が保存できたか）で解決する。
 * - Suspense が隠している間の flush() は、再表示の後に送る（本当のアンマウントになった場合は送らない）。
 * - flush() は、表示しているかを、呼んだ時点ではなく、次の microtask で判定する（アンマウントの処理の中のどの cleanup から呼んでも送らないため。
 *   祖先の layout effect の cleanup と、useAutosave より前に宣言した layout effect の cleanup も含む）。移動の前に保存する場合は、flush() の結果を
 *   待ってから移動する（useUnsavedChanges の「保存して移動」）。結果を待たずに移動し、移動の commit がその microtask より前に実行された場合
 *   （flushSync で移動した場合など）は、送らない。
 * - <Activity> の再表示の後の保存（retry() など）は、隠す前に始めた保存が終わるのを待ってから送る（保存の順序を保つ）。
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
  // 実行中の保存（表示に反映する保存）と、その結果を照合する世代、保存する値のキー。スコープの変更で消す（その保存の結果は使わない）
  const opRef = React.useRef<SaveOp | null>(null)
  // 最後に送った保存（アンマウントの後に送った保存を含む）。保存中の flush() は、この保存の成功を待って次を送る
  const sentRef = React.useRef<SaveOp | null>(null)
  // スコープの変更の回数。世代が本当のアンマウント（と <Activity> の非表示）だけで進んだかを見分ける
  const resets = React.useRef(0)

  // スコープの変更は commit の時点で反映する（passive effect まで待つと、その間に届いた古い保存の結果を受け付ける）
  React.useLayoutEffect(() => {
    if (scopeRef.current === scopeKey) return
    scopeRef.current = scopeKey
    generation.current++
    resets.current++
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

  // 表示と本当のアンマウント（usePresence。useFormState と useScopeGuard と同じ規則）。
  // - Suspense の非表示と StrictMode の effect の再実行（開発の build）は、アンマウントとして扱わない。世代を進めず、保存の待機を中止しない。
  //   隠している間に届いた結果は保持し、再表示の commit の後に反映する（flush() の Promise も、その時点の値で解決する）。
  // - 本当のアンマウント（passive effect の cleanup の後の microtask で判定する）：世代を進める。実行中の保存は中止しない
  //   （利用者の入力で始めた保存であり、画面を離れたことで中止しない）。結果は state に反映しない。新しい保存は始めない。
  // - <Activity mode="hidden"> は passive effect の cleanup も実行するため、アンマウントと同じに扱う。再表示の setup で、実行中だった
  //   保存は結果が不明にする（世代が進んだため、結果を反映できない。保存中のまま残さない）
  const presence = usePresence(() => {
    generation.current++
  })
  React.useLayoutEffect(() => {
    const op = opRef.current
    if (op && op.generation !== generation.current) {
      opRef.current = null
      // 実行中の保存の列（inflight）は残す。再表示の後の保存（retry() など）は、隠す前に始めた保存が終わるのを待ってから送る
      // （保存の順序を保つ。その保存の結果は使わない）
      unknownRef.current = true
      setFailure({ key: op.key, outcome: "unknown" })
      setSaving(false)
    }
  }, [])

  // 値を送る。detached：本当のアンマウント（と <Activity> の非表示）の後に、アンマウントの前に指示された値を送る（state を変えない）
  const sendValue = React.useCallback((target: { value: T; key: string; save: typeof save }, detached: boolean): Promise<boolean> => {
    const { value: v, key: k, save: fn } = target
    if (k === savedKeyRef.current) return Promise.resolve(latest.current.key === savedKeyRef.current)
    const controller = new AbortController()
    controllerRef.current = controller
    if (!detached) setSaving(true)
    const op: SaveOp = { generation: generation.current, resets: resets.current, key: k, result: null, detached }
    if (!detached) opRef.current = op
    sentRef.current = op
    // 表示に反映しない結果（本当のアンマウントの後、<Activity> の非表示の後、スコープの変更の後に届いた結果と、アンマウントの後に送った保存）：
    // state を変えない。実行中の印を消し、成功なら最後に保存できた値を記録する（その後の flush() が、保存できたことを確かめられる）。
    // <Activity> の再表示の後に届いた結果は記録しない（画面は結果が不明のまま。再表示の後の保存が、この結果で送らずに済ませないため）。
    // 最新の値が保存できたかを返す（スコープの変更の後は false）
    const settleDetached = (saved: boolean) => {
      if (inflight.current === p) inflight.current = null
      if (op.resets !== resets.current) return false
      if (saved && presence.isUnmounted()) savedKeyRef.current = k
      return saved && latest.current.key === k
    }
    const p: Promise<boolean> = fn(v, { signal: controller.signal }).then(
      () =>
        presence.whenShown(
          () => {
            op.result = "saved"
            if (op.detached || op.generation !== generation.current) return settleDetached(true)
            if (opRef.current === op) opRef.current = null
            inflight.current = null
            savedKeyRef.current = k
            setSavedKey(k)
            setSavedAt(new Date())
            setFailure(null)
            setSaving(false)
            return latest.current.key === k
          },
          () => {
            op.result = "saved"
            return settleDetached(true)
          }
        ),
      (error) =>
        presence.whenShown(
          () => {
            op.result = "not-saved"
            if (op.detached || op.generation !== generation.current) return settleDetached(false)
            if (opRef.current === op) opRef.current = null
            inflight.current = null
            const outcome = outcomeOf(error)
            if (outcome === "unknown") unknownRef.current = true
            setFailure({ key: k, outcome })
            setSaving(false)
            return false
          },
          () => {
            op.result = "not-saved"
            return settleDetached(false)
          }
        )
    )
    op.promise = p
    inflight.current = p
    return p
  }, [presence])
  // アンマウントの後に、アンマウントの前に指示された値を送る。保存中なら、その保存の成功を待ってから送る（保存の順序を保つ）
  const sendAfterUnmount = React.useCallback(
    (target: { value: T; key: string; save: typeof save }): Promise<boolean> => {
      const pending = inflight.current
      if (!pending) return sendValue(target, true)
      const running = sentRef.current
      const resetsAt = resets.current
      return pending.then((): Promise<boolean> | boolean =>
        resets.current === resetsAt && running?.result === "saved" ? sendAfterUnmount(target) : false
      )
    },
    [sendValue]
  )
  // 保存を送る（表示している間だけ呼ぶ）
  const send = React.useCallback((): Promise<boolean> => {
    if (unknownRef.current) return Promise.resolve(false)
    if (inflight.current) {
      // 保存中なら、実行中の保存が成功した後に、最新の値を保存する（成功しなかった場合と、スコープが変わった場合は送らない）。
      // その間に本当にアンマウントした（と <Activity> で隠した）場合は、この send() を呼んだ時点で commit されていた値を送る（アンマウントの前に指示された保存）。
      // この send() を呼ぶのは、flush() の判定の時点（flush() を呼んだ後の microtask か、Suspense の再表示）か、前の保存の成功の後に続けて送る時点
      // <Activity> で隠す前に始めた保存（再表示で結果が不明にした保存）が実行中なら、その終了を待つだけにする（結果は使わない）
      const running = sentRef.current
      const resetsAt = resets.current
      const generationAt = generation.current
      const stale = running !== null && running.generation !== generationAt
      const instructed = latest.current
      return inflight.current.then((): Promise<boolean> | boolean => {
        if (resets.current !== resetsAt || (!stale && running?.result !== "saved")) return false
        if (presence.isUnmounted() || generation.current !== generationAt) return sendAfterUnmount(instructed)
        return latest.current.key === savedKeyRef.current ? true : send()
      })
    }
    return sendValue(latest.current, false)
  }, [presence, sendAfterUnmount, sendValue])
  // アンマウントの後：送らずに、実行中の保存が終わるのを待ち、最新の値が保存できたことを確かめられたかを返す
  const confirmedWithoutSending = React.useCallback(
    (): Promise<boolean> =>
      (inflight.current ?? Promise.resolve()).then(() => !unknownRef.current && latest.current.key === savedKeyRef.current),
    []
  )
  const run = React.useCallback((): Promise<boolean> => {
    // 画面を離れたことでは保存しない（アンマウントの後と、<Activity> の非表示の間）
    if (presence.isUnmounted()) return confirmedWithoutSending()
    // 表示しているかは、呼んだ時点ではなく、次の microtask で判定する。アンマウントの commit では、祖先の layout effect の cleanup と、
    // useAutosave より前に宣言した layout effect の cleanup が、usePresence の cleanup より前に実行される（その時点では「表示している」）。
    // 同じ commit の layout effect の cleanup は、microtask より前にすべて実行される。
    // 表示していない間（Suspense が隠している間、アンマウントの処理の中（cleanup））：再表示の後に送る。本当のアンマウントでは送らない
    return new Promise<boolean>((resolve) => queueMicrotask(() => resolve(presence.whenShown(send, confirmedWithoutSending))))
  }, [presence, send, confirmedWithoutSending])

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
