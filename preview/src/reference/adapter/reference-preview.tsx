import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { UnsavedChangesProvider, useNavigationGuard } from "@/patterns/unsaved-changes"

import { createReferenceBackend, type ReferenceBackend, type ReferenceBackendOptions } from "../backend"
import type { RequestScope } from "../core"
import { WORKSPACE_HQ } from "../fixture"
import { referenceScopeKey, type UserId, type WorkspaceId } from "../model"
import { referenceRoutes, serializeDestination, signInDestination, type ReferenceDestination, type ReferenceRouteId, type ReferenceRouteParams } from "../routes"
import type { SessionInfo } from "../services/auth"
import { ReferenceProvider, useReferenceBackend, useReferenceSession } from "./reference-context"
import { clearEntryRecords, useReferenceRouter, type ReferenceRouter } from "./reference-router"
import { VerificationPanel } from "./verification-panel"

// Pages の共通の基盤：個別のプレビューの枠（プレビュー専用。Registry には含めない）。
// 各担当は、Registry の Page を、この枠の routes に接続する。枠が次のことを行う。
// - 独立した模擬のバックエンドのインスタンスを作る（ほかのプレビューと状態を共有しない）。検品のために window.__fdReference に置く。
// - 未保存の変更の確認（UnsavedChangesProvider）と、型付きの移動先のルーターを用意する。
// - 現在の利用者と組織（scope）を決め、変わったら画面を作り直す（key）。認可の版は key に含めない。
// - 接続していない移動先は、検証用の表示（UnconnectedDestination）にする。無反応のボタンと、架空の画面を残さない。
// - セッションを失った場合は、未保存の変更を確かめずに（releaseAll）、ログインの画面の移動先を示す。
// - 選んでいる組織を利用できなくなった場合は、別の組織へ自動で切り替えずに、利用できないことを示す。
// - 検証用の操作（VerificationPanel）を、製品の UI の外に置く。
// App Shell（Sidebar、Header、通知センター、組織の切り替え）は、Reference Application が接続する。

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

export type ReferencePreviewProps = {
  /** プレビューのページの ID（catalog の ID。URL の基点） */
  base: string
  /** URL に移動先がない場合に開く移動先。home を渡す場合は省略する */
  initial?: ReferenceDestination
  /** URL に移動先がない場合に表示する画面（基盤の検証画面など、20 種類の route に含まれない画面）。通常は initial を使う */
  home?: (context: ReferencePageContext<never>) => ReactNode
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
   * 同じ利用者がログインし直すと、元の移動先の画面を作り直す
   */
  sessionLost?: (context: SessionLostContext) => ReactNode
  /**
   * 画面の内容を main の landmark で囲む。既定は true。Page が自分で main を持つ場合（Registry の AppShellMain を使う場合）は
   * false にする（main を入れ子にしない）
   */
  main?: boolean
}

const defaultUser = { userId: "usr_sato", workspaceId: WORKSPACE_HQ }

export function ReferencePreview({ base, initial, home, routes, signedInAs = defaultUser, backendOptions, followRealTime = false, sessionLost, main = true }: ReferencePreviewProps) {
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
      <UnsavedChangesProvider>
        <Frame base={base} initial={initial ?? null} home={home} routes={routes} selected={signedInAs} sessionLost={sessionLost} main={main} />
      </UnsavedChangesProvider>
    </ReferenceProvider>
  )
}

type FrameProps = Pick<ReferencePreviewProps, "base" | "home" | "routes" | "sessionLost"> & {
  initial: ReferenceDestination | null
  selected: { userId: UserId; workspaceId: WorkspaceId } | null
  main: boolean
}

function Frame({ base, initial, home, routes, selected, sessionLost, main }: FrameProps) {
  const backend = useReferenceBackend()
  const guard = useNavigationGuard()
  const router = useReferenceRouter({ base, initial })
  const session = useReferenceSession()
  // 選んでいる組織。選んだ利用者と組で持つ（別の利用者に切り替わったら、前の利用者の選択を使わない）
  const [selection, setSelection] = useState(selected)

  const info = session.status === "signed-in" ? session.session : null
  const active = info?.memberships.filter((m) => m.status === "active") ?? []
  const chosen = info && selection?.userId === info.userId ? selection.workspaceId : null
  // 選んでいる組織を利用できなくなった（所属の解除、利用の停止）場合は、別の組織へ自動で切り替えない
  const lostWorkspace = chosen !== null && !active.some((m) => m.workspaceId === chosen)
  const workspaceId = lostWorkspace ? null : (chosen ?? active[0]?.workspaceId ?? null)
  const scope: RequestScope | null = info && workspaceId ? { userId: info.userId, workspaceId } : null
  const scopeKey = scope ? referenceScopeKey(scope) : (info?.userId ?? "signed-out")

  // 利用者が変わった（セッションの失効、別の利用者への切り替え）：未保存の変更の確認と beforeunload を止める。
  // 画面は、下の key で作り直す。保護された情報を保持するために、失効を遅らせない
  const settled = session.status === "signed-in" || session.status === "signed-out"
  const userId = info?.userId ?? null
  const previousUser = useRef<{ settled: boolean; userId: string | null }>({ settled: false, userId: null })
  // セッションを失う前の利用者（再認証の画面に渡す）。別の利用者がログインしたら、持ち越さない
  const [lastSession, setLastSession] = useState<SessionInfo | null>(null)
  useEffect(() => {
    if (!settled) return
    const previous = previousUser.current
    previousUser.current = { settled: true, userId }
    if (previous.settled && previous.userId !== null && previous.userId !== userId) guard.releaseAll()
  }, [settled, userId, guard])
  useEffect(() => {
    if (info) setLastSession(info)
  }, [info])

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

  const openStart = () => router.navigate(initial, { replace: true })
  const requested = router.destination
  let body: ReactNode
  if (!requested && !router.hasRoute && home) {
    // 移動先のない状態：プレビューのページの最初の表示
    body =
      session.status === "loading" ? (
        <div aria-busy="true" className="min-h-40" data-testid="reference-session-loading" />
      ) : (
        <div key={scopeKey} className="min-w-0" data-testid="reference-home" data-scope={scopeKey}>
          {home({ params: {} as never, backend, router, scope, session: info, setWorkspace })}
        </div>
      )
  } else if (!requested) {
    body = (
      <Notice title="この URL は、定義された移動先ではありません" testId="reference-invalid-destination">
        <Button variant="outline" onClick={openStart}>
          最初の画面を開く
        </Button>
      </Notice>
    )
  } else {
    const access = referenceRoutes[requested.route].access
    if (access !== "public" && (session.status === "loading" || session.status === "error")) {
      // セッションを確かめている間は、保護された画面を描画しない
      body =
        session.status === "error" ? (
          <Notice title="ログインの状態を確認できません" testId="reference-session-error">
            <p>通信の状態を確かめてから、もう一度確認してください。</p>
            <Button variant="outline" onClick={session.reload}>
              もう一度確認
            </Button>
          </Notice>
        ) : (
          <div aria-busy="true" className="min-h-40" data-testid="reference-session-loading" />
        )
    } else if (access !== "public" && !info && sessionLost && lastSession) {
      // セッションを失った：保護された画面を描画せず、再認証の画面を表示する
      body = (
        <div className="min-w-0" data-testid="reference-session-lost" data-route={requested.route}>
          {sessionLost({ previous: lastSession, destination: requested, backend, router })}
        </div>
      )
    } else if (access === "workspace" && info && lostWorkspace) {
      body = (
        <Notice title="この組織を利用できなくなりました" testId="reference-workspace-lost">
          <p>所属が解除されたか、利用が停止されています。</p>
          {active.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {active.map((m) => (
                <Button key={m.workspaceId} variant="outline" onClick={() => switchWorkspace(m.workspaceId)}>
                  {m.workspaceName}に切り替える
                </Button>
              ))}
            </div>
          )}
        </Notice>
      )
    } else {
      // 認証の後の画面を、ログインしていない状態で開いた場合は、ログインの画面の移動先にする（復帰先を付ける）。
      // 組織に所属していない利用者は、初回のセットアップの移動先にする
      const replaced: { destination: ReferenceDestination; reason: string } | null =
        access !== "public" && !info
          ? { destination: signInDestination(requested, "expired"), reason: "ログインしていないため、ログインの画面を移動先にしました。" }
          : access === "workspace" && !scope
            ? { destination: { route: "auth.initial-setup", params: {} }, reason: "組織に所属していないため、組織の作成の画面を移動先にしました。" }
            : null
      const effective = replaced?.destination ?? requested
      const render = routes[effective.route] as ((context: ReferencePageContext) => ReactNode) | undefined
      body = render ? (
        // 画面は、スコープ、route、履歴の項目ごとに作り直す（docs/web/patterns/list-and-detail.md の「一覧への復帰」）。
        // 同じ route を新しい履歴の項目で開いた場合（リンク、Sidebar、別の顧客の詳細）に、前の画面の状態を持ち越さない。
        // 同じ履歴の項目のままの条件の変更（navigate の replace）では作り直さず、新しい params を渡す
        <div key={`${scopeKey}:${effective.route}:${router.entry.index}`} className="min-w-0" data-testid="reference-page" data-route={effective.route} data-scope={scopeKey} data-entry={router.entry.index}>
          {render({ params: effective.params, backend, router, scope, session: info, setWorkspace })}
        </div>
      ) : (
        <UnconnectedDestination key={serializeDestination(effective)} destination={effective} replacedReason={replaced?.reason} onBack={replaced ? undefined : () => router.back(initial)} onOpenStart={openStart} />
      )
    }
  }

  const Body = main ? "main" : "div"
  return (
    <div className="flex min-h-dvh min-w-0 flex-col">
      <Body className="min-w-0 flex-1">{body}</Body>
      <VerificationPanel session={session} workspaceId={workspaceId} onWorkspaceChange={switchWorkspace} onReset={() => clearEntryRecords(base)} />
    </div>
  )
}

function Notice({ title, children, testId, route }: { title: string; children?: ReactNode; testId: string; route?: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  // 移動の結果として表示する。見出しへフォーカスを移し、画面が変わったことを支援技術に伝える
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  return (
    <section aria-labelledby={`${testId}-title`} className="mx-auto flex w-full max-w-[640px] flex-col items-start gap-4 px-4 py-12 text-body md:px-6" data-testid={testId} data-route={route}>
      <p className="text-caption text-muted-foreground">検証用の表示</p>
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
  onBack,
  onOpenStart,
}: {
  destination: ReferenceDestination
  replacedReason?: string
  /** 前の画面に戻る。省略すると、操作を表示しない */
  onBack?: () => void
  onOpenStart?: () => void
}) {
  const route = referenceRoutes[destination.route]
  const params = Object.entries(destination.params as Record<string, unknown>).filter(([, v]) => v !== undefined)
  return (
    <Notice title={`「${route.title}」の画面は、このプレビューに接続していません`} testId="reference-unconnected" route={destination.route}>
      {replacedReason && <p data-testid="reference-unconnected-reason">{replacedReason}</p>}
      <p>
        Reference Application では、{route.page}（<code>{destination.route}</code>）が開きます。
      </p>
      {params.length > 0 && (
        <dl className="grid w-full grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-ui" data-testid="reference-unconnected-params">
          {params.map(([name, value]) => (
            <div key={name} className="col-span-2 grid grid-cols-subgrid">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="min-w-0 break-words">{Array.isArray(value) ? value.join("、") : String(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap gap-3">
        {onBack && (
          <Button variant="outline" onClick={onBack} data-testid="reference-unconnected-back">
            前の画面に戻る
          </Button>
        )}
        {!onBack && onOpenStart && (
          <Button variant="outline" onClick={onOpenStart} data-testid="reference-unconnected-start">
            最初の画面を開く
          </Button>
        )}
      </div>
    </Notice>
  )
}
