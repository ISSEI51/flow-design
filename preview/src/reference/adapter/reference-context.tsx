import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import type { ReferenceBackend } from "../backend"
import { REFERENCE_INITIAL_TIME } from "../clock"
import type { ReferenceEvent } from "../core"
import type { WorkspaceId } from "../model"
import type { SessionInfo } from "../services/auth"

// Pages の共通の基盤：模擬のバックエンドを React の画面へ渡す接続（プレビュー専用。Registry には含めない）。
// Registry の Page は、このファイルを import しない。Page は、型付きのデータ、コールバック、状態を props で受け取り、
// プレビュー（個別のプレビューと Reference Application）が、このファイルの hook でバックエンドに接続する。
//
// - バックエンドのインスタンスは、Provider で渡す。個別のプレビューは自分のインスタンスを、Reference Application は
//   1 つのインスタンスを渡す（モジュールの変数として共有しない）。
// - 知らせ（データ、認可、セッションの変更）は、内容を含まない。知らせを受けたら、現在のスコープで取得し直す。

const ReferenceContext = createContext<ReferenceBackend | null>(null)

export function ReferenceProvider({ backend, children }: { backend: ReferenceBackend; children: ReactNode }) {
  return <ReferenceContext.Provider value={backend}>{children}</ReferenceContext.Provider>
}

export function useReferenceBackend(): ReferenceBackend {
  const backend = useContext(ReferenceContext)
  if (!backend) throw new Error("useReferenceBackend は ReferenceProvider の中で使います")
  return backend
}

/** バックエンドの知らせを受け取る。listener は、最新の描画のものを呼ぶ（購読は、バックエンドが変わったときだけ作り直す） */
export function useReferenceEvents(listener: (event: ReferenceEvent) => void) {
  const backend = useReferenceBackend()
  const latest = useRef(listener)
  useEffect(() => {
    latest.current = listener
  })
  useEffect(() => backend.subscribe((event) => latest.current(event)), [backend])
}

/**
 * 知らせを受けるたびに増える番号。取得し直すきっかけに使う（useBrowseData の reload、useAccess の revision など）。
 * match が true を返した知らせだけを数える。初期の状態に戻した知らせ（reset）は、常に数える
 */
export function useReferenceSignal(match: (event: ReferenceEvent) => boolean): number {
  const [n, setN] = useState(0)
  useReferenceEvents((event) => {
    if (event.type === "reset" || match(event)) setN((v) => v + 1)
  })
  return n
}

/** 組織の認可が変わるたびに増える番号。useAccess の revision に渡す */
export function useAccessSignal(workspaceId: WorkspaceId | null): number {
  return useReferenceSignal((e) => e.type === "access" && e.workspaceId === workspaceId)
}

/** 組織の業務データが変わるたびに増える番号。自動で取得し直すか、利用者に知らせて保留するかは、各ページが決める */
export function useDataSignal(workspaceId: WorkspaceId | null): number {
  return useReferenceSignal((e) => e.type === "data" && e.workspaceId === workspaceId)
}

/** 模擬の時計の現在の時刻（エポックからのミリ秒）。時計が進むたびに描画し直す。相対時刻と「取得した時刻」の表示に使う */
export function useMockNow(): number {
  const { clock } = useReferenceBackend()
  return useSyncExternalStore(clock.subscribe, clock.now, () => REFERENCE_INITIAL_TIME)
}

export type ReferenceSessionState =
  /** セッションを確かめている（保護された情報を表示しない） */
  | { status: "loading"; session: null }
  | { status: "signed-out"; session: null }
  | { status: "signed-in"; session: SessionInfo }
  /** セッションを確かめられなかった（通信の失敗、障害）。ログインしていないとは断定しない */
  | { status: "error"; session: null }

/**
 * 現在のセッション。ログイン、ログアウト、期限切れ、別の利用者への切り替え、所属の変更の知らせで、取得し直す。
 * 古い取得の応答は、新しい取得の結果を上書きしない。
 */
export function useReferenceSession(): ReferenceSessionState & { reload: () => void } {
  const backend = useReferenceBackend()
  const [state, setState] = useState<ReferenceSessionState>({ status: "loading", session: null })
  const seq = useRef(0)
  const load = useCallback(() => {
    const request = ++seq.current
    backend.api.auth.session().then(
      (session) => {
        if (request === seq.current) setState(session ? { status: "signed-in", session } : { status: "signed-out", session: null })
      },
      () => {
        if (request === seq.current) setState({ status: "error", session: null })
      }
    )
  }, [backend])
  useEffect(() => {
    load()
    const stop = backend.subscribe((event) => {
      if (event.type !== "session" && event.type !== "access" && event.type !== "reset") return
      // 同じ利用者のログインのやり直し（再認証）と、所属の変更は、表示を保ったまま取得し直す。
      // ログアウト、期限切れ、失効、別の利用者への切り替え、初期化は、取得し直す前から、前の利用者の情報を表示しない
      setState((prev) => {
        const sameUser = event.type === "session" && event.reason === "signed-in" && prev.status === "signed-in" && prev.session.userId === event.userId
        return event.type === "access" || sameUser ? prev : { status: "loading", session: null }
      })
      load()
    })
    return () => {
      seq.current++
      stop()
    }
  }, [backend, load])
  return { ...state, reload: load }
}
