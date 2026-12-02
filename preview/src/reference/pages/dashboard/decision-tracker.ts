// 申込の処理の要求の追跡（プレビュー専用。Registry には含めない）。
//
// 結果が確定していない要求（送信中、結果不明）の operationId を、画面より長く保持する。画面を離れて戻った場合も、
// 同じ申込を、元の operationId で照会するまで、もう一度処理させない（Operational Dashboard の「申込の処理の結果が不明」）。
// - 保持するのは、利用者の画面（クライアント）のメモリ。模擬のバックエンドのインスタンスごと、利用者と組織の組ごとに分ける。
//   別の利用者、別の組織の要求は、取り出せない（混ぜない）。
// - 模擬のバックエンドを初期の状態に戻した場合（reset）は、すべて捨てる（前のデータの申込の ID を使い直さない）。
// - 製品では、要求の記録をサーバーが持ち、照会する（operations.status）。このファイルは、画面の寿命と要求の寿命の差を埋める。

import type { ReferenceBackend } from "../../backend"
import type { RequestScope } from "../../core"

export type Decision = "approved" | "rejected"

/**
 * 結果が確定していない要求。operationId は、同じ申込、決定、版の要求だけに使い直す。
 * outcome は、sending（応答を待っている）、unknown（結果が不明）。結果が確定したら、記録を消す
 */
export type TrackedDecision = { operationId: string; decision: Decision; version: number; outcome: "sending" | "unknown" }

export type DecisionTracker = {
  get(applicationId: string): TrackedDecision | undefined
  set(applicationId: string, entry: TrackedDecision): void
  /** 結果が確定した。同じ operationId の記録だけを消す（後から始めた別の要求の記録を消さない） */
  settle(applicationId: string, operationId: string): void
  /** 結果が不明になった。同じ operationId の記録だけを更新する */
  markUnknown(applicationId: string, operationId: string): void
  entries(): [string, TrackedDecision][]
}

const stores = new WeakMap<ReferenceBackend, Map<string, Map<string, TrackedDecision>>>()
const watching = new WeakSet<ReferenceBackend>()

/** commit 後に一度接続する。画面を離れている間の reset も受け、バックエンドと同じ寿命で保持する。 */
export function observeDecisionResets(backend: ReferenceBackend): void {
  if (watching.has(backend)) return
  watching.add(backend)
  backend.subscribe((event) => {
    if (event.type === "reset") stores.get(backend)?.clear()
  })
}

function storeOf(backend: ReferenceBackend): Map<string, Map<string, TrackedDecision>> {
  let store = stores.get(backend)
  if (!store) {
    const created = new Map<string, Map<string, TrackedDecision>>()
    stores.set(backend, created)
    store = created
  }
  return store
}

/** 利用者と組織の組の追跡。同じ組には、同じ記録を返す */
export function decisionTracker(backend: ReferenceBackend, scope: Pick<RequestScope, "userId" | "workspaceId">): DecisionTracker {
  const store = storeOf(backend)
  const key = `${scope.userId}@${scope.workspaceId}`
  const entries = () => {
    let map = store.get(key)
    if (!map) {
      map = new Map()
      store.set(key, map)
    }
    return map
  }
  return {
    get: (id) => entries().get(id),
    set: (id, entry) => void entries().set(id, { ...entry }),
    settle(id, operationId) {
      if (entries().get(id)?.operationId === operationId) entries().delete(id)
    },
    markUnknown(id, operationId) {
      const entry = entries().get(id)
      if (entry?.operationId === operationId) entries().set(id, { ...entry, outcome: "unknown" })
    },
    entries: () => [...entries()].map(([id, entry]) => [id, { ...entry }]),
  }
}
