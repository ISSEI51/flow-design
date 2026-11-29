import { useEffect, useRef, useState, type ReactNode } from "react"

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
  /** 組織を切り替える */
  setWorkspace: (workspaceId: WorkspaceId) => void
}

export type ReferenceRouteRenderers = { [K in ReferenceRouteId]?: (context: ReferencePageContext<K>) => ReactNode }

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
}

const defaultUser = { userId: "usr_sato", workspaceId: WORKSPACE_HQ }

export function ReferencePreview({ base, initial, home, routes, signedInAs = defaultUser, backendOptions, followRealTime = false }: ReferencePreviewProps) {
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
        <Frame base={base} initial={initial ?? null} home={home} routes={routes} preferredWorkspace={signedInAs?.workspaceId ?? null} />
      </UnsavedChangesProvider>
    </ReferenceProvider>
  )
}

function Frame({ base, initial, home, routes, preferredWorkspace }: Pick<ReferencePreviewProps, "base" | "home" | "routes"> & { initial: ReferenceDestination | null; preferredWorkspace: WorkspaceId | null }) {
  const backend = useReferenceBackend()
  const guard = useNavigationGuard()
  const router = useReferenceRouter({ base, initial })
  const session = useReferenceSession()
  const [workspace, setWorkspace] = useState(preferredWorkspace)

  const info = session.status === "signed-in" ? session.session : null
  const active = info?.memberships.filter((m) => m.status === "active") ?? []
  const workspaceId = active.find((m) => m.workspaceId === workspace)?.workspaceId ?? active[0]?.workspaceId ?? null
  const scope: RequestScope | null = info && workspaceId ? { userId: info.userId, workspaceId } : null
  const scopeKey = scope ? referenceScopeKey(scope) : (info?.userId ?? "signed-out")

  // 利用者が変わった（セッションの失効、別の利用者への切り替え）：未保存の変更の確認と beforeunload を止める。
  // 画面は、下の key で作り直す。保護された情報を保持するために、失効を遅らせない
  const settled = session.status === "signed-in" || session.status === "signed-out"
  const userId = info?.userId ?? null
  const previousUser = useRef<{ settled: boolean; userId: string | null }>({ settled: false, userId: null })
  useEffect(() => {
    if (!settled) return
    const previous = previousUser.current
    previousUser.current = { settled: true, userId }
    if (previous.settled && previous.userId !== null && previous.userId !== userId) guard.releaseAll()
  }, [settled, userId, guard])

  // 組織が変わった：表示中の移動の確認を取り消す（前の組織で求めた移動先へ移動しない）
  const previousWorkspace = useRef(workspaceId)
  useEffect(() => {
    if (previousWorkspace.current !== workspaceId) guard.cancelNavigation()
    previousWorkspace.current = workspaceId
  }, [workspaceId, guard])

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
      <Notice title="移動先を解釈できません" testId="reference-invalid-destination">
        <p>この URL は、定義された移動先ではありません。</p>
        <Button variant="outline" onClick={() => router.navigate(initial, { replace: true })}>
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
    } else {
      // 認証の後の画面を、ログインしていない状態で開いた場合は、ログインの画面の移動先にする（復帰先を付ける）。
      // 組織に所属していない利用者は、初回のセットアップの移動先にする
      const effective: ReferenceDestination =
        access !== "public" && !info ? signInDestination(requested, "expired") : access === "workspace" && !scope ? { route: "auth.initial-setup", params: {} } : requested
      const render = routes[effective.route] as ((context: ReferencePageContext) => ReactNode) | undefined
      body = render ? (
        <div key={`${scopeKey}:${effective.route}`} className="min-w-0" data-testid="reference-page" data-route={effective.route} data-scope={scopeKey}>
          {render({ params: effective.params, backend, router, scope, session: info, setWorkspace })}
        </div>
      ) : (
        <UnconnectedDestination key={serializeDestination(effective)} destination={effective} onBack={() => router.back(initial)} canGoBack={effective === requested} />
      )
    }
  }

  return (
    <div className="flex min-h-dvh min-w-0 flex-col">
      <div className="min-w-0 flex-1">{body}</div>
      <VerificationPanel session={session} workspaceId={workspaceId} onWorkspaceChange={setWorkspace} onReset={() => clearEntryRecords(base)} />
    </div>
  )
}

function Notice({ title, children, testId, route }: { title: string; children: ReactNode; testId: string; route?: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  // 移動の結果として表示する。見出しへフォーカスを移し、画面が変わったことを支援技術に伝える
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  return (
    <section aria-labelledby={`${testId}-title`} className="mx-auto flex w-full max-w-[640px] flex-col items-start gap-4 px-4 py-12 text-body md:px-6" data-testid={testId} data-route={route}>
      <p className="text-caption text-muted-foreground">検証用の表示</p>
      <h1 id={`${testId}-title`} ref={heading} tabIndex={-1} className="text-section outline-none">
        {title}
      </h1>
      {children}
    </section>
  )
}

/** 接続していない移動先の、検証用の表示。移動先の route と条件を示す */
export function UnconnectedDestination({ destination, onBack, canGoBack = true }: { destination: ReferenceDestination; onBack: () => void; canGoBack?: boolean }) {
  const route = referenceRoutes[destination.route]
  const params = Object.entries(destination.params as Record<string, unknown>).filter(([, v]) => v !== undefined)
  return (
    <Notice title={`「${route.title}」へ移動します`} testId="reference-unconnected" route={destination.route}>
      <p>
        この個別のプレビューには、この画面を接続していません。Reference Application では、{route.page}（<code>{destination.route}</code>）が開きます。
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
      {canGoBack && (
        <Button variant="outline" onClick={onBack} data-testid="reference-unconnected-back">
          前の画面に戻る
        </Button>
      )}
    </Notice>
  )
}
