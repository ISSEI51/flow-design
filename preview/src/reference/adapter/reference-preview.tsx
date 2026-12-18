import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { UnsavedChangesProvider, useNavigationGuard } from "@/patterns/unsaved-changes"

import { createReferenceBackend, type ReferenceBackend, type ReferenceBackendOptions } from "../backend"
import type { RequestScope } from "../core"
import { WORKSPACE_HQ } from "../fixture"
import { referenceScopeKey, type UserId, type WorkspaceId } from "../model"
import { destinationIdentity, referenceRoutes, serializeDestination, signInDestination, type ReferenceDestination, type ReferenceRouteId, type ReferenceRouteParams } from "../routes"
import type { SessionInfo } from "../services/auth"
import { ReferenceProvider, useReferenceBackend, useReferenceEvents, useReferenceSession } from "./reference-context"
import { clearEntryRecords, useReferenceRouter, type ReferenceRouter } from "./reference-router"
import { VerificationPanel } from "./verification-panel"

// Pages の共通の基盤：個別のプレビューの枠（プレビュー専用。Registry には含めない）。
// 各担当は、Registry の Page を、この枠の routes に接続する。枠が次のことを行う。
// - 独立した模擬のバックエンドのインスタンスを作る（ほかのプレビューと状態を共有しない）。検品のために window.__fdReference に置く。
// - 未保存の変更の確認（UnsavedChangesProvider）と、型付きの移動先のルーターを用意する。
// - 現在の利用者と組織（scope）を決め、変わったら画面を作り直す（key）。認可の版は key に含めない。
//   画面は、スコープ、route、対象（必須の項目）、履歴の項目ごとに作り直す。
// - 接続していない移動先は、検証用の表示（UnconnectedDestination）にする。無反応のボタンと、架空の画面を残さない。
// - 利用者が変わった場合（セッションを失った、別の利用者に切り替わった）は、未保存の変更を確かめずに（releaseAll）、
//   保護された画面を外す。セッションを失った場合は、再認証の画面（sessionLost）か、ログインの画面の移動先を示す。
//   別の利用者がログインした場合は、前の利用者が開いていた移動先を表示せず、最初の画面に置き換える。
// - 選んでいる組織を利用できなくなった場合は、別の組織へ自動で切り替えずに、利用できないことと、選べる組織を示す。
// - 内容を置き換えた結果、フォーカスしていた要素がなくなった場合は、内容の先頭へフォーカスを移す。
// - 検証用の操作（VerificationPanel）を、製品の UI の外に置く。
// 枠が行わないこと（画面の責務）：同じ利用者のまま権限を失った場合の処理（権限なしの表示。未保存の変更を確かめずに移動する
// 必要がある場合は、画面が releaseAll() の後に router.force を呼ぶ）。
// App Shell（Sidebar、Header、通知センター、組織の切り替え）は、Reference Application が layout に接続する。

declare global {
  interface Window {
    /** 表示中のプレビューの模擬のバックエンド（検品用）。製品のコードから参照しない */
    __fdReference?: ReferenceBackend
  }
}

export type ReferencePageContext<K extends ReferenceRouteId = ReferenceRouteId> = {
  /** この route の条件（URL から解釈した値） */
  params: ReferenceRouteParams[K]
  backend: ReferenceBackend
  router: ReferenceRouter
  /** ログインしている利用者と、選んでいる組織。認証の前の画面と、組織に所属していない利用者は null */
  scope: RequestScope | null
  session: SessionInfo | null
  /**
   * 組織を切り替える（利用者の操作による切り替え）。未保存の変更がある場合は、確認を通してから切り替える。
   * onCancel は、確認で切り替えをやめた場合に呼ぶ（組織の選択の表示を、元に戻すため）
   */
  setWorkspace: (workspaceId: WorkspaceId, options?: { onCancel?: () => void }) => void
  /**
   * 枠が、要求された移動先の代わりにこの画面を表示している場合の、元の移動先（保護された画面を、ログインしていない状態で開いた。
   * 組織への所属が必要な画面を、組織に所属していない利用者が開いた）。URL は、元の移動先のままである。
   * ログイン、または組織の作成が終わると、枠が元の移動先を表示する。この値が null でない場合、画面は、完了の後に自分で
   * 移動しない（同じ移動先の履歴の項目を重ねない）。URL の移動先として開いた場合は null
   */
  replacedFrom: ReferenceDestination | null
}

export type ReferenceRouteRenderers = { [K in ReferenceRouteId]?: (context: ReferencePageContext<K>) => ReactNode }

/** セッションを失ったときの画面に渡す値 */
export type SessionLostContext = {
  /** セッションを失う前の利用者 */
  previous: SessionInfo
  /** 表示していた移動先（再認証の後に戻る先） */
  destination: ReferenceDestination
  backend: ReferenceBackend
  router: ReferenceRouter
}

/** 移動しても保たれる外側の画面（App Shell など）に渡す値 */
export type ReferenceLayoutContext = Pick<ReferencePageContext, "backend" | "router" | "scope" | "session" | "setWorkspace"> & {
  /**
   * 表示中の移動先（枠が置き換えた場合は、置き換えた後の移動先）。接続していない移動先の検証用の表示では、その移動先。
   * 移動先のない状態、sessionLost の画面、組織を利用できなくなった知らせ、定義にない URL の表示では null。
   * セッションの確認中は、直前の値のままにする（session と scope は null。Shell の種類を、確認の間に切り替えないため）。
   * 別の利用者に切り替わった直後は null にする（前の利用者の移動先を、新しい利用者の session と scope と一緒に渡さない）。
   * layout は、現在地の判定に、この値を使う（router.destination は、枠が置き換える前の URL の移動先であり、使わない）
   */
  destination: ReferenceDestination | null
  /**
   * 表示している内容の識別子。内容が置き換わると変わる（Registry の AppShellMain の pageKey に渡す）。
   * 条件の変更（router.replaceParams）では変わらない。セッションの確認中は、直前の値のままにする（確認の前後で内容が
   * 同じ場合に、移動として扱われないようにする）
   */
  pageKey: string
  /** 画面の内容。スコープ、route、対象、履歴の項目ごとに作り直される */
  children: ReactNode
}

type ReferencePreviewCommonProps = {
  /** 画面と未保存変更の確認の言語。省略時は日本語 */
  locale?: "ja" | "en"
  /** プレビューのページの ID（catalog の ID。URL の基点） */
  base: string
  /** この個別のプレビューが接続している route と、その描画 */
  routes: ReferenceRouteRenderers
  /** 最初からログイン済みにする利用者と組織。null は、ログインしていない状態から始める（認証の画面のプレビュー） */
  signedInAs?: { userId: UserId; workspaceId: WorkspaceId } | null
  /** 模擬のバックエンドの設定（乱数の種、応答の遅延）。既定の応答の遅延は 120ms */
  backendOptions?: Pick<ReferenceBackendOptions, "seed" | "latency">
  /** 模擬の時計を、実時間に合わせて進める（ジョブの進行を画面で確かめる場合）。既定は、止めたまま */
  followRealTime?: boolean
  /**
   * 認証の後の画面を表示している間にセッションを失った場合に、ログインの画面の移動先の代わりに表示する画面（再認証）。
   * 保護された画面は、この間も描画しない（入力の保持と、再認証の後の復元は、この画面を渡す側が行う）。
   * 同じ利用者がログインし直すと、元の移動先の画面を作り直す。別の利用者がログインした場合は、最初の画面に置き換える
   */
  sessionLost?: (context: SessionLostContext) => ReactNode
  /**
   * 画面の内容を main の landmark で囲む。既定は true。Page、または layout が自分で main を持つ場合（Registry の AppShellMain、
   * MinimalShell を使う場合）は false にする（main を入れ子にしない）。false の場合、枠は、移動の後のフォーカスを、
   * 内容の中の main へ移す（main がなければ、内容を囲む要素）
   */
  main?: boolean
  /**
   * 画面の内容の外側に置く、移動しても保たれる画面（App Shell、Sidebar、通知センターなど）。children に、画面の内容を受け取る。
   * 画面の内容は履歴の項目ごとに作り直されるが、layout は作り直されない（Reference Application が使う）。
   * layout が main を持つ場合（Registry の AppShellMain）は、main を false にし、AppShellMain の pageKey に、受け取った pageKey を渡す
   * （移動の後のフォーカスとスクロールは、AppShellMain が行う。枠は、内容の外側に main がある場合、どちらも動かさない）。
   * セッションの確認が最初に終わるまでは、layout を描画しない（内容がない間に、App Shell を表示しない）
   */
  layout?: (context: ReferenceLayoutContext) => ReactNode
}

/** initial（URL に移動先がない場合に開く移動先）か、home（移動先のない状態で表示する画面）の、どちらか一方を渡す */
export type ReferencePreviewProps = ReferencePreviewCommonProps &
  (
    | {
        /** URL に移動先がない場合に開く移動先 */
        initial: ReferenceDestination
        home?: undefined
      }
    | {
        initial?: undefined
        /** URL に移動先がない場合に表示する画面（基盤の検証画面など、20 種類の route に含まれない画面）。通常は initial を使う */
        home: (context: ReferencePageContext<never>) => ReactNode
      }
  )

const defaultUser = { userId: "usr_sato", workspaceId: WORKSPACE_HQ }

const englishUnsavedLabels = {
  title: "Discard changes?",
  // 項目名は引用符で囲む（日本語の「」と同じ）。主語を changes にし、"whether Name were saved" の数の不一致をなくす（PR #112 のレビュー N6）。
  // 文は Forms の例（forms-app.tsx、unsaved-changes-page.tsx）と同じ
  description: (labels: string[]) => labels.length ? `Changes to ${labels.map((l) => `“${l}”`).join(", ")} have not been saved.` : "Your input will not be saved.",
  unknownDescription: (labels: string[]) => `Could not confirm whether ${labels.length ? `changes to ${labels.map((l) => `“${l}”`).join(", ")}` : "your changes"} were saved. Check before leaving.`,
  keepEditing: "Keep editing",
  discard: "Discard changes",
  saveAndLeave: "Save and leave",
  waitingTitle: "Saving",
  waitingDescription: "You will leave after saving finishes.",
  stopLeaving: "Stay on this page",
}

export function ReferencePreview({ base, initial, home, routes, signedInAs = defaultUser, backendOptions, followRealTime = false, sessionLost, main = true, layout, locale = "ja" }: ReferencePreviewProps) {
  const [backend] = useState(() => createReferenceBackend({ latency: 120, ...backendOptions, signedInAs: signedInAs?.userId }))
  useEffect(() => {
    window.__fdReference = backend
    const stop = followRealTime ? backend.clock.followRealTime() : undefined
    return () => {
      stop?.()
      if (window.__fdReference === backend) delete window.__fdReference
    }
  }, [backend, followRealTime])
  return (
    <ReferenceProvider backend={backend}>
      <UnsavedChangesProvider labels={locale === "en" ? englishUnsavedLabels : undefined}>
        <Frame base={base} initial={initial ?? null} home={home} routes={routes} selected={signedInAs} sessionLost={sessionLost} main={main} layout={layout} locale={locale} />
      </UnsavedChangesProvider>
    </ReferenceProvider>
  )
}

type FrameProps = Pick<ReferencePreviewCommonProps, "base" | "routes" | "sessionLost" | "layout" | "locale"> & {
  initial: ReferenceDestination | null
  home: ((context: ReferencePageContext<never>) => ReactNode) | undefined
  selected: { userId: UserId; workspaceId: WorkspaceId } | null
  main: boolean
}

function Frame({ base, initial, home, routes, selected, sessionLost, main, layout, locale = "ja" }: FrameProps) {
  const en = locale === "en"
  const backend = useReferenceBackend()
  const guard = useNavigationGuard()
  const router = useReferenceRouter({ base, initial })
  const session = useReferenceSession()
  // 選んでいる組織。選んだ利用者と組で持つ（別の利用者に切り替わったら、前の利用者の選択を使わない）
  const [selection, setSelection] = useState(selected)

  const info = session.status === "signed-in" ? session.session : null
  const active = info?.memberships.filter((m) => m.status === "active") ?? []
  const chosen = info && selection?.userId === info.userId ? selection.workspaceId : null
  const chosenLost = chosen !== null && !active.some((m) => m.workspaceId === chosen)
  // 選んでいる組織を利用できなくなった（所属の解除、利用の停止）：ほかに利用できる組織がある場合は、自動で切り替えずに知らせる
  const lostWorkspace = chosenLost && active.length > 0
  // 利用できる組織がなくなった：組織に所属していない利用者として扱う（初回のセットアップの移動先）
  const lostAll = chosenLost && active.length === 0
  const workspaceId = chosenLost ? null : (chosen ?? active[0]?.workspaceId ?? null)
  const scope: RequestScope | null = info && workspaceId ? { userId: info.userId, workspaceId } : null
  const scopeKey = scope ? referenceScopeKey(scope) : (info?.userId ?? "signed-out")

  // 利用者が変わった（セッションの失効、別の利用者への切り替え）：未保存の変更の確認と beforeunload を止める。
  // 画面は、下の key で作り直す。保護された情報を保持するために、失効を遅らせない
  const settled = session.status === "signed-in" || session.status === "signed-out"
  const userId = info?.userId ?? null
  const previousUser = useRef<{ settled: boolean; userId: string | null }>({ settled: false, userId: null })
  // セッションを失う前の利用者（再認証の画面に渡す）。別の利用者がログインしたら、持ち越さない。
  // 利用者が自分でログアウトした場合は、失効と区別する（再認証の画面を出さない。持ち越さない）
  const [lastSession, setLastSession] = useState<SessionInfo | null>(null)
  const [signedOut, setSignedOut] = useState(false)
  const destinationRef = useRef(router.destination)
  useEffect(() => {
    destinationRef.current = router.destination
  })
  // 枠が画面を置き換えた理由の知らせ（検証用の表示）。次の移動で消す
  const [announcement, setAnnouncement] = useState<{ text: string; at: string | null } | null>(null)
  useReferenceEvents((event) => {
    if (event.type !== "session") return
    if (event.reason === "signed-out") {
      setSignedOut(true)
      setLastSession(null)
    } else if (event.reason === "signed-in") setSignedOut(false)
  })
  // 利用者が自分でログアウトした：保護された画面を表示している場合は、ログインの画面の移動先へ移る（復帰先を付けない。
  // URL に、前の画面の移動先を残さない。ログインの後の移動は、ログインの画面が決める）。
  // 未保存の変更は、ログアウトの前に、画面が確かめる（router.navigate の後に signOut を呼ぶ手順）。ここでは確かめない
  useEffect(() => {
    if (!signedOut) return
    // 1 回だけ行う（ログアウトの後に、保護された URL を開いた場合は、ログインしていない状態として、復帰先つきで置き換える）
    setSignedOut(false)
    const shown = destinationRef.current
    if (shown && referenceRoutes[shown.route].access !== "public") router.force(signInDestination(null, "signed-out"), { replace: true })
  }, [signedOut, router])
  useEffect(() => {
    if (!settled) return
    const previous = previousUser.current
    previousUser.current = { settled: true, userId }
    if (previous.settled && previous.userId !== null && previous.userId !== userId) guard.releaseAll()
  }, [settled, userId, guard])
  useEffect(() => {
    if (info) setLastSession(info)
  }, [info])

  // 表示中の移動先を開いた利用者。別の利用者がログインした場合（セッションを失った後を含む）は、前の利用者が開いていた
  // 移動先を、新しい利用者に表示しない（Registry の decideReauthenticationRestore と同じ判断）。最初の画面に置き換える
  // 認証の前の画面（public）を表示している場合は、置き換えない（ログインの画面が、成功の後の処理と復帰先への移動を続ける）
  const [viewer, setViewer] = useState<UserId | null>(selected?.userId ?? null)
  const onPublic = router.destination !== null && referenceRoutes[router.destination.route].access === "public"
  const foreign = info !== null && viewer !== null && viewer !== info.userId && !onPublic
  useEffect(() => {
    if (!info || viewer === info.userId) return
    if (viewer !== null && !onPublic) {
      router.force(initial, { replace: true })
      setAnnouncement({ text: en ? "A different user signed in, so the first screen is shown." : "別の利用者がログインしたため、最初の画面を表示しました。", at: null })
    }
    setViewer(info.userId)
  }, [info, viewer, onPublic, router, initial, en])

  // 利用できる組織がなくなった：理由を知らせる（home を使うプレビューでは、画面の側の文だけでは、失ったことが分からない）
  const previousLostAll = useRef(false)
  useEffect(() => {
    if (lostAll && !previousLostAll.current) setAnnouncement({ text: en ? "No workspaces are available. Membership may have been removed or access disabled." : "利用できる組織がなくなりました（所属が解除されたか、利用が停止されています）。", at: null })
    previousLostAll.current = lostAll
  }, [lostAll, en])

  // 組織が変わった：表示中の移動の確認を取り消す（前の組織で求めた移動先へ移動しない）
  const previousWorkspace = useRef(workspaceId)
  useEffect(() => {
    if (previousWorkspace.current !== workspaceId) guard.cancelNavigation()
    previousWorkspace.current = workspaceId
  }, [workspaceId, guard])

  // 検証用の操作と、利用できる組織の選び直しからの切り替え（別のタブでの切り替えの再現を含む。確認を通さない）
  const switchWorkspace = useCallback(
    (next: WorkspaceId) => {
      if (info) setSelection({ userId: info.userId, workspaceId: next })
    },
    [info]
  )
  // 利用者の操作による切り替え：未保存の変更を確かめてから切り替える
  const setWorkspace = useCallback<ReferencePageContext["setWorkspace"]>((next, options) => void guard.confirmNavigation(() => switchWorkspace(next), { onCancel: options?.onCancel }), [guard, switchWorkspace])

  const context = { backend, router, scope, session: info, setWorkspace }
  const loading = <div aria-busy="true" className="min-h-40" data-testid="reference-session-loading" />
  const lostNotice = (
    <Notice title={en ? "This workspace is no longer available" : "この組織を利用できなくなりました"} testId="reference-workspace-lost" locale={locale}>
      <p>{en ? "Membership may have been removed or access disabled. Choose an available workspace." : "所属が解除されたか、利用が停止されています。利用する組織を選んでください。"}</p>
      <div className="flex flex-wrap gap-3">
        {active.map((m) => (
          <Button key={m.workspaceId} variant="outline" onClick={() => switchWorkspace(m.workspaceId)}>
            {en ? `Switch to ${m.workspaceName}` : `${m.workspaceName}に切り替える`}
          </Button>
        ))}
      </div>
    </Notice>
  )

  // 最初の画面（initial の移動先。home を使うプレビューでは、移動先のない状態）を開く
  const openStart = () => router.navigate(initial, { replace: true })
  const requested = router.destination
  let body: ReactNode
  // 表示している内容の識別子（内容が置き換わったことの判定に使う）と、表示中の移動先（layout に渡す）
  let bodyKey: string
  let shown: ReferenceDestination | null = null
  if (foreign) {
    // 別の利用者に切り替わった直後：前の利用者の移動先を描画しない（上の effect が、最初の画面に置き換える）
    body = loading
    bodyKey = "loading"
  } else if (!requested && !router.hasRoute && home) {
    // 移動先のない状態：プレビューのページの最初の表示
    if (session.status === "loading") {
      body = loading
      bodyKey = "loading"
    } else if (lostWorkspace) {
      body = lostNotice
      bodyKey = "workspace-lost"
    } else {
      body = (
        <div key={scopeKey} className="min-w-0" data-testid="reference-home" data-scope={scopeKey}>
          {home({ ...context, params: {} as never, replacedFrom: null })}
        </div>
      )
      bodyKey = `home:${scopeKey}`
    }
  } else if (!requested) {
    body = (
      <Notice title={en ? "This URL is not a defined destination" : "この URL は、定義された移動先ではありません"} testId="reference-invalid-destination" locale={locale}>
        <Button variant="outline" onClick={openStart}>
          {en ? "Open the first screen" : "最初の画面を開く"}
        </Button>
      </Notice>
    )
    bodyKey = "invalid"
  } else {
    const access = referenceRoutes[requested.route].access
    if (access !== "public" && (session.status === "loading" || session.status === "error")) {
      // セッションを確かめている間は、保護された画面を描画しない
      if (session.status === "error") {
        body = (
          <Notice title={en ? "Could not verify the sign-in status" : "ログインの状態を確認できません"} testId="reference-session-error" locale={locale}>
            <p>{en ? "Check the connection and try again." : "通信の状態を確かめてから、もう一度確認してください。"}</p>
            <Button variant="outline" onClick={session.reload}>
              {en ? "Check again" : "もう一度確認"}
            </Button>
          </Notice>
        )
        bodyKey = "session-error"
      } else {
        body = loading
        bodyKey = "loading"
      }
    } else if (access !== "public" && !info && sessionLost && lastSession) {
      // セッションを失った：保護された画面を描画せず、再認証の画面を表示する
      body = (
        <div className="min-w-0" data-testid="reference-session-lost" data-route={requested.route}>
          {sessionLost({ previous: lastSession, destination: requested, backend, router })}
        </div>
      )
      bodyKey = "session-lost"
    } else if (access === "workspace" && info && lostWorkspace) {
      body = lostNotice
      bodyKey = "workspace-lost"
    } else {
      // 認証の後の画面を、ログインしていない状態で開いた場合は、ログインの画面の移動先にする（復帰先を付ける）。
      // 組織に所属していない利用者は、初回のセットアップの移動先にする。URL は、要求された移動先のままにする
      const replaced: { destination: ReferenceDestination; reason: string; guidance: string } | null =
        access !== "public" && !info
          ? lastSession
            ? {
                destination: signInDestination(requested, "expired"),
                reason: en ? "The session expired, so the sign-in screen is shown." : "ログインの有効期限が切れたため、ログインの画面を移動先にしました。",
                guidance: en ? "Choose a user in the verification controls below to simulate signing in." : "下の「検証用の操作」で利用者を選ぶと、ログインした状態になります。",
              }
            : {
                destination: signInDestination(requested),
                reason: en ? "You are signed out, so the sign-in screen is shown." : "ログインしていないため、ログインの画面を移動先にしました。",
                guidance: en ? "Choose a user in the verification controls below to simulate signing in." : "下の「検証用の操作」で利用者を選ぶと、ログインした状態になります。",
              }
          : access === "workspace" && !scope
            ? {
                destination: { route: "auth.initial-setup", params: {} },
                reason: en ? (lostAll ? "No workspaces are available, so the workspace setup screen is shown." : "You do not belong to a workspace, so the workspace setup screen is shown.") : (lostAll ? "利用できる組織がなくなったため、組織の作成の画面を移動先にしました。" : "組織に所属していないため、組織の作成の画面を移動先にしました。"),
                guidance: en ? "Choose a user with a workspace in the verification controls below to return to the original screen." : "下の「検証用の操作」で、組織に所属している利用者を選ぶと、元の画面を表示します。",
              }
            : null
      const effective = replaced?.destination ?? requested
      shown = effective
      const render = routes[effective.route] as ((context: ReferencePageContext) => ReactNode) | undefined
      // 画面は、スコープ、route、対象、履歴の項目ごとに作り直す（docs/web/patterns/list-and-detail.md の「一覧への復帰」）。
      // 同じ route を新しい履歴の項目で開いた場合（リンク、Sidebar、別の顧客の詳細）に、前の画面の状態を持ち越さない。
      // 対象（必須の項目。customerId など）が変わった場合も、同じ履歴の項目のままでも、作り直す。
      // 同じ履歴の項目のままの条件の変更（router.replaceParams）では作り直さず、新しい params を渡す。
      // スコープは、画面の利用の条件に合わせる。認証の前の画面（public）は、利用者と組織が変わっても作り直さない
      // （ログインの成功の後の処理を、同じ画面で続ける）。組織への所属が不要な画面（session）は、利用者ごとに作り直す
      // （組織の作成の後の工程を、同じ画面で続ける）
      const effectiveAccess = referenceRoutes[effective.route].access
      const pageScope = effectiveAccess === "public" ? "public" : effectiveAccess === "session" ? (info?.userId ?? "signed-out") : scopeKey
      bodyKey = `page:${pageScope}:${effective.route}:${destinationIdentity(effective)}:${router.entry.index}`
      body = render ? (
        <div key={bodyKey} className="min-w-0" data-testid="reference-page" data-route={effective.route} data-scope={scopeKey} data-entry={router.entry.index}>
          {render({ ...context, params: effective.params, replacedFrom: replaced ? requested : null })}
        </div>
      ) : (
        <UnconnectedDestination
          key={serializeDestination(effective)}
          destination={effective}
          replacedReason={replaced?.reason}
          guidance={replaced?.guidance}
          onBack={replaced ? undefined : () => router.back(initial)}
          onOpenStart={replaced ? undefined : openStart}
          locale={locale}
        />
      )
    }
  }

  // 枠が内容を置き換えたとき（移動した、組織を選び直した、再認証が終わった）の、スクロールとフォーカス。
  // - 別の履歴の項目へ移動した場合と、置き換えでフォーカスしていた要素がなくなった場合は、ページを先頭までスクロールする。
  //   フォーカスが内容の外（検証用の操作のパネル）にある場合は、スクロールしない（操作している場所を、表示領域の外に出さない）。
  // - フォーカスしていた要素がなくなった場合は、内容の先頭（main）へフォーカスを移す
  //   （docs/web/patterns/app-shell.md の「ページの移動の後のフォーカスとスクロール」と同じ考え方。見出しの構成は画面によって
  //   異なるため、main にしている）。画面が自分でフォーカスを移した場合（見出し）は、変えない。
  // - 未保存の変更の確認（Alert Dialog）を通った移動では、この時点のフォーカスは、ダイアログのボタンにある。ダイアログが
  //   閉じてボタンがなくなった後に、フォーカスが失われていれば、同じように移す。
  // - 最初の表示と、セッションの確認中は、動かさない。戻る・進むで別の履歴の項目に来た場合も、動かさない
  //   （位置とフォーカスの復元は、画面が useListPositionRestore などで行う。復元は、フォーカスが動いていない場合だけ働く）。
  // main を枠が持たない場合（main が false）：
  // - 内容の外側に main があり（layout の AppShellMain）、その main が、前の表示から続いている：枠は、フォーカスも
  //   スクロールも動かさない。AppShellMain が、pageKey の変化で行う（枠が先にフォーカスを移すと、AppShellMain は、利用者が
  //   フォーカスを移したと判断して、見出しへの移動を取りやめる）
  // - 内容の外側の main が、この表示で新しく作られた（Minimal Shell の画面から、App Shell の画面へ移った。再認証の後など）：
  //   AppShellMain は、最初の表示として扱い、フォーカスを動かさない。枠が、その main へ移す
  // - 内容の中に main がある（Registry の MinimalShell など）：その main へ移す。どちらもなければ、内容を囲む要素へ移す
  const bodyRef = useRef<HTMLElement | null>(null)
  const previousBody = useRef<{ key: string; index: number } | null>(null)
  // 前の表示のときに、内容の外側にあった main（layout の AppShellMain）
  const previousOuterMain = useRef<HTMLElement | null>(null)
  const entryIndex = router.entry.index
  const arrival = router.entry.arrival
  useEffect(() => {
    if (bodyKey === "loading") return
    const container = bodyRef.current
    const outerMain = main ? null : (container?.parentElement?.closest<HTMLElement>("main") ?? null)
    const outerPersisted = outerMain !== null && outerMain === previousOuterMain.current
    previousOuterMain.current = outerMain
    const previous = previousBody.current
    previousBody.current = { key: bodyKey, index: entryIndex }
    if (previous === null || previous.key === bodyKey) return
    const moved = previous.index !== entryIndex
    if (moved && arrival === "pop") return
    if (!container) return
    // 外側の main が、前の表示から続いている：AppShellMain が、pageKey の変化で、フォーカスとスクロールを行う
    if (outerPersisted) return
    const lost = () => !document.activeElement || document.activeElement === document.body
    const focusContent = () => {
      const element = main ? container : (outerMain ?? container.querySelector<HTMLElement>("main") ?? container)
      // フォーカスを移す間だけ、tabindex を付ける（付けたままにすると、内容の余白や文字のクリックで、フォーカスが移る）
      if (!element.hasAttribute("tabindex")) {
        element.setAttribute("tabindex", "-1")
        element.addEventListener("blur", () => element.removeAttribute("tabindex"), { once: true })
      }
      element.focus({ preventScroll: true })
    }
    if (moved || lost()) window.scrollTo(0, 0)
    if (lost()) {
      focusContent()
      return
    }
    // 未保存の変更の確認（UnsavedChangesProvider の Alert Dialog）の中にフォーカスがある：ダイアログが閉じて、その要素が
    // なくなった後に判定する。ほかの Overlay（Popover、Sheet など）は対象にしない（開いたままの Overlay を、後で利用者が
    // 閉じたときに、スクロールとフォーカスを動かさない）
    const focused = document.activeElement
    if (!focused || !focused.closest('[data-slot="unsaved-changes-dialog"]')) return
    const stop = () => {
      observer.disconnect()
      document.removeEventListener("focusin", onFocusIn)
    }
    const onFocusIn = (event: FocusEvent) => {
      // 利用者か画面が、別の要素へフォーカスを移した：枠は移さない
      if (event.target !== focused) stop()
    }
    const observer = new MutationObserver(() => {
      if (focused.isConnected) return
      stop()
      if (lost()) {
        window.scrollTo(0, 0)
        focusContent()
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    document.addEventListener("focusin", onFocusIn)
    return stop
  }, [bodyKey, entryIndex, arrival, main])

  // layout に渡す識別子と移動先：セッションの確認中は、直前の値のままにする。最初の確認が終わるまでは、layout を描画しない
  const [settledBody, setSettledBody] = useState<{ key: string; destination: ReferenceDestination | null } | null>(null)
  const shownKey = shown ? serializeDestination(shown) : ""
  useEffect(() => {
    if (bodyKey !== "loading") setSettledBody({ key: bodyKey, destination: shown })
    // shown は、shownKey（移動先の内容）が変わったときだけ読む
  }, [bodyKey, shownKey])
  // 別の利用者に切り替わった直後（foreign）は、前の利用者の移動先を、新しい利用者の session と scope と一緒に渡さない
  const layoutBody = bodyKey !== "loading" ? { key: bodyKey, destination: shown } : settledBody && foreign ? { key: settledBody.key, destination: null } : settledBody

  // 知らせは、次の移動（別の内容の表示）で消す
  useEffect(() => {
    if (!announcement || bodyKey === "loading") return
    if (announcement.at === null) setAnnouncement({ ...announcement, at: bodyKey })
    else if (announcement.at !== bodyKey) setAnnouncement(null)
  }, [announcement, bodyKey])

  const Body = main ? "main" : "div"
  const content = (
    <Body ref={bodyRef as never} className="min-w-0 flex-1 outline-none">
      {/* 枠が画面を置き換えた理由の知らせ（検証用の表示）。領域は、あらかじめ置いておく。内容の中に置く
          （layout の外に置くと、App Shell の高さを押し出す） */}
      <p role="status" className={announcement ? "mx-4 mt-4 text-ui text-muted-foreground md:mx-6" : "sr-only"} data-testid="reference-frame-status">
        {announcement ? (en ? `Verification notice: ${announcement.text}` : `検証用の表示：${announcement.text}`) : ""}
      </p>
      {body}
    </Body>
  )
  return (
    <div className="flex min-h-dvh min-w-0 flex-col">
      {layout && layoutBody ? layout({ ...context, destination: layoutBody.destination, pageKey: layoutBody.key, children: content }) : content}
      <VerificationPanel session={session} workspaceId={workspaceId} onWorkspaceChange={switchWorkspace} onReset={() => clearEntryRecords(base)} locale={locale} />
    </div>
  )
}

function Notice({ title, children, testId, route, locale = "ja" }: { title: string; children?: ReactNode; testId: string; route?: string; locale?: "ja" | "en" }) {
  const heading = useRef<HTMLHeadingElement>(null)
  // 移動の結果として表示する。見出しへフォーカスを移し、画面が変わったことを支援技術に伝える
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  return (
    <section aria-labelledby={`${testId}-title`} className="mx-auto flex w-full max-w-[640px] flex-col items-start gap-4 px-4 py-12 text-body md:px-6" data-testid={testId} data-route={route}>
      <p className="text-caption text-muted-foreground">{locale === "en" ? "Verification view" : "検証用の表示"}</p>
      {/* 見出しは、文節の区切りで折り返す（1 文字だけの行を作らない）。対応していないブラウザでは、行の長さをそろえる */}
      <h1 id={`${testId}-title`} ref={heading} tabIndex={-1} className="text-section text-balance outline-none [word-break:auto-phrase]">
        {title}
      </h1>
      {children}
    </section>
  )
}

/**
 * 接続していない移動先の、検証用の表示。移動先の route と条件を示す。
 * replacedReason：要求した移動先を、枠が別の移動先に置き換えた理由（ログインしていない、組織に所属していない）
 */
export function UnconnectedDestination({
  destination,
  replacedReason,
  guidance,
  onBack,
  onOpenStart,
  locale = "ja",
}: {
  destination: ReferenceDestination
  replacedReason?: string
  /** 次にできる操作の案内（枠が移動先を置き換えた場合） */
  guidance?: string
  /** 前の画面に戻る。省略すると、操作を表示しない */
  onBack?: () => void
  onOpenStart?: () => void
  locale?: "ja" | "en"
}) {
  const route = referenceRoutes[destination.route]
  const params = Object.entries(destination.params as Record<string, unknown>).filter(([, v]) => v !== undefined)
  return (
    <Notice title={locale === "en" ? `The ${destination.route} screen is not connected in this preview` : `「${route.title}」の画面は、このプレビューに接続していません`} testId="reference-unconnected" route={destination.route} locale={locale}>
      {replacedReason && <p data-testid="reference-unconnected-reason">{replacedReason}</p>}
      <p>
        {locale === "en" ? "In Reference Application, the following route opens: " : "Reference Application では、"}{locale === "en" ? <code>{destination.route}</code> : <>{route.page}（<code>{destination.route}</code>）が開きます。</>}
      </p>
      {params.length > 0 && <p className="text-ui text-muted-foreground">{locale === "en" ? "Route parameters (verification view; values are shown as they appear in the URL)" : "この移動先に渡される条件（検証用の表示。URL の値のまま示しています）"}</p>}
      {params.length > 0 && (
        <dl className="grid w-full grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-ui" data-testid="reference-unconnected-params">
          {params.map(([name, value]) => (
            <div key={name} className="col-span-2 grid grid-cols-subgrid">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="min-w-0 break-words">{Array.isArray(value) ? value.join(locale === "en" ? ", " : "、") : String(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {guidance && <p data-testid="reference-unconnected-guidance">{guidance}</p>}
      <div className="flex flex-wrap gap-3">
        {onBack && (
          <Button variant="outline" onClick={onBack} data-testid="reference-unconnected-back">
            {locale === "en" ? "Go back" : "前の画面に戻る"}
          </Button>
        )}
        {!onBack && onOpenStart && (
          <Button variant="outline" onClick={onOpenStart} data-testid="reference-unconnected-start">
            {locale === "en" ? "Open the first screen" : "最初の画面を開く"}
          </Button>
        )}
      </div>
    </Notice>
  )
}
