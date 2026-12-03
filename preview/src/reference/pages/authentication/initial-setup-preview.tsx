import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { MinimalShell } from "@/patterns/app-shell"
import { decideReauthenticationRestore, planReauthentication } from "@/patterns/auth-flow"
import { AuthLayout } from "@/patterns/auth-layout"
import { useScopeGuard } from "@/patterns/scope-guard"
import { useBlurAnnouncer } from "@/pages/authentication/auth-page-parts"
import { InitialSetupPage, type InitialSetupStepId, type InitialSetupValues, type SetupConfirmation } from "@/pages/authentication/initial-setup"

import { createOperationId, isDefiniteFailure, REFERENCE_TIME_ZONE, signInDestination, startDestination, type SessionInfo } from "../.."
import type { ReferencePageContext } from "../../adapter"
import { destinationAfterSignIn, ProductLogo, setupTimeZones, type AuthHandoff, type SetupDraft } from "./auth-shared"

// Initial Setup の接続（プレビュー）。組織に所属していない利用者が、最初の組織を作る（onboarding.createWorkspace）。
// - 作成の要求は operationId を 1 つ持ち、結果が不明の間は保持する（照会 operations.status。再送信しない）。
// - 入力と、結果が不明な作成の要求は、handoff（メモリ）に持つ。セッションを失って再認証した後に、この画面が作り直されたら、
//   Registry の planReauthentication と decideReauthenticationRestore で、現在の認可で確かめてから復元する。
//   別の利用者がログインした場合は、前の利用者の入力と要求を破棄する（照会も再送信もしない）。
// - 枠が置き換えて表示している場合（replacedFrom）は、作成の後に移動しない（枠が元の移動先を表示する）。
// - すでに組織に所属している利用者が開いた場合は、作成の操作を示さない（サーバーも already-member で拒否する）。

type Restore =
  | { kind: "checking" }
  | { kind: "fresh" }
  | { kind: "restored"; values: InitialSetupValues; step: InitialSetupStepId; notice: string }
  /** 結果が不明な作成を、照会できなかった（入力を表示せず、照会をやり直す）。retrying：照会をやり直している */
  | { kind: "unresolved"; retrying: boolean }

export function InitialSetupScreen({ backend, router, session, replacedFrom, handoff, locale = "ja" }: ReferencePageContext<"auth.initial-setup"> & { handoff: AuthHandoff; locale?: "ja" | "en" }) {
  // 枠は、ログインしていない利用者には、ログインの画面を表示する。この画面は、セッションがある場合だけ描画される
  if (!session) return null
  return <SetupScreen backend={backend} router={router} session={session} replacedFrom={replacedFrom} handoff={handoff} locale={locale} />
}

function SetupScreen({ backend, router, session, replacedFrom, handoff, locale }: Pick<ReferencePageContext<"auth.initial-setup">, "backend" | "router" | "replacedFrom"> & { session: SessionInfo; handoff: AuthHandoff; locale: "ja" | "en" }) {
  const userId = session.userId
  // この画面で作成を始めた（作成の後に、所属のある利用者になっても、作成の操作の表示を続ける）
  const [startedHere, setStartedHere] = useState(false)
  // 作成の要求の ID と、その要求で送った内容。結果が確定するまで保持する（照会で届いていないと確かめた場合も、同じ内容なら同じ ID）
  const operation = useRef<{ id: string; key: string } | null>(null)
  const guard = useScopeGuard(userId)
  // 再認証の後に作り直されたか（描画の中では読むだけにする。印を消すのは commit の後）
  const [afterSessionLoss] = useState(() => handoff.sessionLost)
  useEffect(() => {
    handoff.sessionLost = false
  }, [handoff])
  const [restore, setRestore] = useState<Restore>({ kind: "checking" })
  const [retry, setRetry] = useState(0)
  // 照会のやり直しの結果の知らせ（常に置いた領域。同じ結果を繰り返した場合も読み上げる）
  const [announcer, announce] = useBlurAnnouncer()

  // 再認証の後の復元：保持していた入力と要求を、現在の認可で確かめてから扱う
  useEffect(() => {
    const draft = handoff.setup
    // 復元は、セッションを失って再認証した後に作り直された場合だけ（ほかの経路で離れた入力は、もう使わない）
    if (!draft || !afterSessionLoss) {
      handoff.setup = null
      setRestore({ kind: "fresh" })
      return
    }
    const plan = planReauthentication({ previousUserId: draft.userId, userId, hasUnconfirmedMutation: draft.pendingOperationId !== null })
    if (plan.kind !== "same-user") {
      // 別の利用者：前の利用者の入力と、結果が不明な要求を破棄する（照会も再送信もしない）
      handoff.setup = null
      setRestore({ kind: "fresh" })
      return
    }
    const ticket = guard.begin("restore")
    // 照会のやり直しの間は、画面を置き換えない（押したボタンの Loading で示す。フォーカスを失わない）
    setRestore((r) => (r.kind === "unresolved" ? { kind: "unresolved", retrying: true } : { kind: "checking" }))
    void (async () => {
      let pending: "applied" | "not-applied" | "unknown" | undefined
      // 照会の結果が「拒否されていた」（処理されて拒否された。届いていなかった場合とは文を分ける）
      let rejected = false
      if (draft.pendingOperationId) {
        try {
          const status = await backend.api.operations.status({ userId }, draft.pendingOperationId, { signal: ticket.signal })
          pending = status.state === "applied" ? "applied" : "not-applied"
          if (status.state === "rejected") {
            draft.pendingOperationId = null
            rejected = true
          }
        } catch {
          pending = "unknown"
        }
      }
      if (!guard.isLatest(ticket)) return
      guard.release(ticket)
      if (pending === "applied") {
        // 作成されていた：入力を復元せず、利用画面へ移る（成功の画面を挟まない）
        handoff.setup = null
        if (replacedFrom) return
        const to = await destinationAfterSignIn(backend, undefined)
        // 待つ間に、画面が外れた、利用者が変わった場合は移動しない
        if (guard.isCurrent(ticket)) router.navigate(to, { replace: true })
        return
      }
      const decision = decideReauthenticationRestore(plan, {
        sameAccount: true,
        // 組織に属さない作業（組織はまだない）
        sameWorkspace: true,
        // 組織を作成できる利用者（所属する組織がない）であることを、現在のセッションで確かめた
        canView: session.needsSetup,
        canEdit: session.needsSetup,
        target: "unchanged",
        pendingMutation: pending,
      })
      if (decision.pendingMutation === "unresolved") {
        if (retry > 0) announce("前回の作成の結果を、もう一度確認できませんでした。通信の状態を確かめて、もう一度確認してください。")
        setRestore({ kind: "unresolved", retrying: false })
        return
      }
      if (!decision.restoreWork) {
        handoff.setup = null
        setRestore({ kind: "fresh" })
        return
      }
      // 照会で届いていないと確かめた要求は、同じ operationId で送り直す（同じ内容の場合）
      operation.current = pending === "not-applied" && draft.pendingOperationId && draft.pendingValues ? { id: draft.pendingOperationId, key: JSON.stringify(draft.pendingValues) } : null
      setRestore({
        kind: "restored",
        values: draft.values,
        step: draft.step,
        notice: rejected
          ? "前回の作成は拒否されていました。入力していた内容を確かめて、もう一度作成してください。"
          : pending === "not-applied"
            ? "前回の作成は届いていませんでした。入力していた内容で、もう一度作成できます。"
            : "入力していた内容を復元しました。",
      })
    })()
    // 利用者ごと、照会のやり直しごとに 1 回
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, retry])

  const leave = async () => {
    handoff.setup = null
    if (replacedFrom) return
    const ticket = guard.begin("leave")
    const to = await destinationAfterSignIn(backend, undefined)
    if (guard.isLatest(ticket)) router.navigate(to, { replace: true })
  }

  const signOut = () => {
    // 未保存の変更を確かめてから、ログインの画面へ移り、ログアウトする。入力は破棄する
    router.navigate(signInDestination(null, "signed-out"), {
      onNavigated: () => {
        handoff.setup = null
        void backend.api.auth.signOut()
      },
    })
  }

  if (!session.needsSetup && !startedHere) {
    return (
      <MinimalShell>
        <AuthLayout logo={<ProductLogo />} title="組織に所属しています" description="すでに組織に所属しているため、組織の作成は必要ありません。" data-testid="initial-setup-member">
          <Button className="w-full" onClick={() => void leave()} data-testid="initial-setup-member-continue">
            利用を始める
          </Button>
        </AuthLayout>
      </MinimalShell>
    )
  }

  if (restore.kind === "checking") {
    return (
      <MinimalShell>
        <div aria-busy="true" className="min-h-64" data-testid="initial-setup-checking">
          <p className="sr-only">読み込み中</p>
        </div>
      </MinimalShell>
    )
  }
  if (restore.kind === "unresolved") {
    return (
      <MinimalShell>
        <AuthLayout logo={<ProductLogo />} title="前回の作成の結果を確認できませんでした" description="同じ組織を二重に作成しないよう、結果を確かめてから続けます。" data-testid="initial-setup-unresolved">
          {announcer}
          <div className="flex flex-col gap-3">
            <Button className="w-full" loading={restore.retrying} onClick={() => setRetry((n) => n + 1)} data-testid="initial-setup-unresolved-retry">
              もう一度確認
            </Button>
            <Button variant="outline" className="w-full" onClick={signOut} data-testid="initial-setup-unresolved-sign-out">
              ログアウト
            </Button>
          </div>
        </AuthLayout>
      </MinimalShell>
    )
  }

  const remember = (values: InitialSetupValues, step: InitialSetupStepId) => {
    const draft: SetupDraft = { userId, values, step, pendingOperationId: operation.current?.id ?? null, pendingValues: handoff.setup?.pendingValues ?? null }
    handoff.setup = draft
  }

  const onCreate = async (values: InitialSetupValues) => {
    setStartedHere(true)
    // 要求の内容を決めた時点で 1 回作る。照会で届いていないと確かめた要求を、同じ内容で送り直す場合だけ、同じ ID を使う。
    // 内容を変えた場合は、新しい ID にする（前の要求の結果を、別の内容の結果として扱わない）
    const key = JSON.stringify(values)
    if (operation.current && operation.current.key !== key) operation.current = null
    operation.current ??= { id: createOperationId(), key }
    const operationId = operation.current.id
    if (handoff.setup) {
      handoff.setup.pendingOperationId = operationId
      handoff.setup.pendingValues = values
    }
    const settle = () => {
      if (operation.current?.id === operationId) operation.current = null
      if (handoff.setup?.pendingOperationId === operationId) {
        handoff.setup.pendingOperationId = null
        handoff.setup.pendingValues = null
      }
    }
    try {
      const r = await backend.api.onboarding.createWorkspace({ userId, name: values.name, timeZone: values.timeZone, fiscalYearStartMonth: Number(values.fiscalYearStartMonth) }, { operationId })
      settle()
      if (r.outcome === "succeeded") {
        handoff.setup = null
        return { status: "success" as const }
      }
      if (r.fieldErrors && Object.keys(r.fieldErrors).length > 0) return { status: "invalid" as const, fieldErrors: r.fieldErrors as Partial<Record<keyof InitialSetupValues, string>> }
      return { status: "failed" as const, formError: r.message }
    } catch (error) {
      if (isDefiniteFailure(error)) {
        settle()
        return { status: "failed" as const, formError: "組織を作成できませんでした。時間をおいて、もう一度お試しください。" }
      }
      // 結果が不明：operationId を保持し、照会するまで送り直さない（Registry の useFormState が unknown として扱う）
      throw error
    }
  }

  const onConfirm = async (): Promise<SetupConfirmation> => {
    const operationId = operation.current?.id
    if (!operationId) return { state: "not-applied" }
    const status = await backend.api.operations.status({ userId }, operationId)
    if (status.state === "applied") {
      operation.current = null
      handoff.setup = null
      return { state: "applied" }
    }
    if (status.state === "rejected") {
      operation.current = null
      if (handoff.setup) {
        handoff.setup.pendingOperationId = null
        handoff.setup.pendingValues = null
      }
      return { state: "rejected", message: "組織の作成は拒否されていました。入力した内容を確かめて、もう一度作成してください。" }
    }
    // not-found：届いていない。同じ operationId のまま、同じ内容を、もう一度送れる
    return { state: "not-applied" }
  }

  return (
    <InitialSetupPage
      locale={locale}
      logo={<ProductLogo />}
      account={{ name: session.name, email: session.email }}
      onSignOut={signOut}
      defaults={{ timeZone: REFERENCE_TIME_ZONE, fiscalYearStartMonth: 4 }}
      timeZones={setupTimeZones}
      initialValues={restore.kind === "restored" ? restore.values : undefined}
      initialStep={restore.kind === "restored" ? restore.step : undefined}
      restoredNotice={restore.kind === "restored" ? restore.notice : undefined}
      onValuesChange={remember}
      // 利用者が入力を破棄した：保持していた入力も消す（次に開いたときに復元しない）
      onDiscard={() => {
        handoff.setup = null
      }}
      onCreate={onCreate}
      onConfirm={onConfirm}
      onCreated={() => {
        // 枠が置き換えて表示している：枠が元の移動先を表示する。URL の移動先として開いた場合は、利用画面へ移る
        if (replacedFrom) return
        void destinationAfterSignIn(backend, undefined).then((d) => router.navigate(d.route === "auth.initial-setup" ? startDestination() : d, { replace: true }))
      }}
    />
  )
}
