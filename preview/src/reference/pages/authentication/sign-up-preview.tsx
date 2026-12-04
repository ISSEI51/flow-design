import { useCallback, useEffect, useRef, useState } from "react"

import { useScopeGuard } from "@/patterns/scope-guard"
import { SignUpPage, type AcceptConfirmation, type AcceptInvitationOutcome, type InvitationProblem, type SignUpInvitation, type SignUpOutcome, type VerifyEmailOutcome } from "@/pages/authentication/sign-up"

import { createOperationId, destination, isDefiniteFailure, passwordPolicy, type ReferenceDestination } from "../.."
import { useMockNow, type ReferencePageContext } from "../../adapter"
import { DemoNotice, destinationAfterSignIn, isServiceUnavailable, marketingLabel, ProductLogo, termsLabel, type AuthHandoff } from "./auth-shared"

// Sign Up の接続（プレビュー）。
// - 招待のリンク（route の条件 invitation。模擬の招待のリンクの値）から開いた場合は、招待の内容を取得し、招待された組織に参加する。
//   参加した利用者は、Initial Setup を通らない（組織の設定を繰り返させない）。
// - 招待なしで登録した利用者は、メールアドレスの確認の後、組織に所属していないため Initial Setup へ移る。
// - ログイン済みの利用者が招待のリンクを開いた場合は、参加の操作（auth.acceptInvitation。operationId で、結果が不明の後に照会する）。

const problemOf = (code: string | null | undefined): InvitationProblem | "already-member" => {
  switch (code) {
    case "invitation-expired":
      return "expired"
    case "invitation-revoked":
      return "revoked"
    case "invitation-accepted":
      return "accepted"
    case "duplicate-member":
      return "already-member"
    default:
      return "not-found"
  }
}

export function SignUpScreen({ params, backend, router, session, handoff, locale = "ja" }: ReferencePageContext<"auth.sign-up"> & { handoff: AuthHandoff; locale?: "ja" | "en" }) {
  const now = useMockNow()
  const token = params.invitation
  // ログインの画面から、確認の途中の登録に戻った場合（メモリで受け取り、1 回だけ使う）。
  // 描画の中では読むだけにし、消すのは commit の後（捨てられた描画で、値を失わない）
  const [resume] = useState(() => handoff.verification)
  useEffect(() => {
    if (handoff.verification === resume) handoff.verification = null
  }, [handoff, resume])
  const [mailTo, setMailTo] = useState<string | null>(resume?.email ?? null)
  const [revision, setRevision] = useState(0)
  const next = useRef<ReferenceDestination | null>(null)
  // 参加の要求の ID。利用者ごとに持つ（別の利用者に切り替わったら、前の利用者の要求を使わない）
  const operation = useRef<{ userId: string; id: string } | null>(null)
  useEffect(() => {
    if (operation.current && operation.current.userId !== session?.userId) operation.current = null
  }, [session?.userId])
  // 招待された組織（登録の応答が届かなかった場合に、参加できたかをセッションで確かめるため）
  const invitedWorkspace = useRef<string | null>(null)

  // 招待の内容。取得の応答は、最新の要求のものだけを使う
  const guard = useScopeGuard(token ?? "none")
  const [invitation, setInvitation] = useState<SignUpInvitation | null>(token ? { status: "loading" } : null)
  const loadInvitation = useCallback(() => {
    if (!token) return
    const ticket = guard.begin("invitation")
    setInvitation({ status: "loading" })
    backend.api.auth.invitation({ token }, { signal: ticket.signal }).then(
      (info) => {
        if (!guard.isLatest(ticket)) return
        guard.release(ticket)
        invitedWorkspace.current = info.status === "valid" ? info.workspaceId : null
        setInvitation(info.status === "valid" ? { status: "valid", email: info.email, workspaceName: info.workspaceName, roleName: info.roleName } : { status: "invalid", reason: info.status })
      },
      () => {
        if (!guard.isLatest(ticket)) return
        guard.release(ticket)
        setInvitation({ status: "error" })
      }
    )
  }, [backend, guard, token])
  useEffect(() => {
    loadInvitation()
  }, [loadInvitation])

  const settle = <T,>(unavailable: T) => (error: unknown): T => {
    if (isServiceUnavailable(error)) return unavailable
    throw error
  }

  const onSignUp = async (input: Parameters<typeof backend.api.auth.signUp>[0], { signal }: { signal: AbortSignal }): Promise<SignUpOutcome> => {
    try {
      const r = await backend.api.auth.signUp({ ...input, ...(token ? { invitationToken: token } : {}) }, { signal })
      if (r.status === "verification-sent") setMailTo(r.email)
      if (r.status === "signed-in") {
        next.current = await destinationAfterSignIn(backend, undefined)
        return { status: "signed-in" }
      }
      if (r.status === "invalid") return { status: "invalid", fieldErrors: r.fieldErrors }
      if (r.status === "invitation-invalid") return { status: "invitation-invalid", reason: r.reason }
      return r
    } catch (error) {
      // 招待からの登録の応答が届かなかった：処理されていれば、アカウントが作られ、組織に参加し、ログインしている。
      // 現在のセッションで確かめ、参加していれば完了として扱う（もう一度登録させない）
      if (token && invitedWorkspace.current && !isServiceUnavailable(error)) {
        const session = await backend.api.auth.session().catch(() => null)
        if (session?.memberships.some((m) => m.workspaceId === invitedWorkspace.current && m.status === "active")) {
          next.current = await destinationAfterSignIn(backend, undefined)
          return { status: "signed-in" }
        }
      }
      return settle<SignUpOutcome>({ status: "service-unavailable" })(error)
    } finally {
      setRevision((n) => n + 1)
    }
  }

  const onVerifyEmail = async (input: { email: string; code: string }, { signal }: { signal: AbortSignal }): Promise<VerifyEmailOutcome> => {
    try {
      const r = await backend.api.auth.verifyEmail(input, { signal })
      if (r.status === "signed-in") {
        next.current = await destinationAfterSignIn(backend, undefined)
        return { status: "signed-in" }
      }
      return r
    } catch (error) {
      return settle<VerifyEmailOutcome>({ status: "service-unavailable" })(error)
    }
  }

  // 参加（ログイン済みの利用者）。operationId は、要求の内容を決めた時点で 1 回作り、結果が確定するまで保持する
  const onAcceptInvitation = async ({ signal }: { signal: AbortSignal }): Promise<AcceptInvitationOutcome> => {
    if (!session || !token) return { status: "rejected", reason: "not-found" }
    operation.current ??= { userId: session.userId, id: createOperationId() }
    try {
      const r = await backend.api.auth.acceptInvitation({ userId: session.userId, token }, { operationId: operation.current.id, signal })
      operation.current = null
      if (r.outcome === "succeeded") {
        next.current = await destinationAfterSignIn(backend, undefined)
        return { status: "joined" }
      }
      return { status: "rejected", reason: problemOf(r.code) }
    } catch (error) {
      // 確定した失敗だけを、処理されていないとして扱う。それ以外は結果が不明（operationId を保持して照会する）
      if (isDefiniteFailure(error)) {
        operation.current = null
        return { status: "rejected", reason: "not-found" }
      }
      throw error
    }
  }

  const onConfirmAcceptance = async ({ signal }: { signal: AbortSignal }): Promise<AcceptConfirmation> => {
    if (!session || !operation.current) return { state: "rejected", reason: "not-found" }
    const status = await backend.api.operations.status({ userId: session.userId }, operation.current.id, { signal })
    // not-found（届いていない）：同じ operationId のまま、もう一度送れる。それ以外は確定した
    if (status.state !== "not-found") operation.current = null
    if (status.state === "applied") {
      next.current = await destinationAfterSignIn(backend, undefined)
      return { state: "applied" }
    }
    if (status.state === "rejected") {
      const code = status.result && "code" in status.result ? (status.result.code as string | undefined) : undefined
      return { state: "rejected", reason: problemOf(code) }
    }
    return { state: "not-applied" }
  }

  return (
    <SignUpPage
      locale={locale}
      logo={<ProductLogo />}
      passwordRequirements={passwordPolicy}
      termsLabel={termsLabel}
      marketingLabel={marketingLabel}
      invitation={invitation}
      onRetryInvitation={loadInvitation}
      onSignUpWithoutInvitation={() => router.navigate(destination("auth.sign-up"))}
      resumeVerification={resume}
      signedInAccount={session ? { name: session.name, email: session.email } : null}
      onContinue={() => void destinationAfterSignIn(backend, undefined).then((d) => router.navigate(d, { replace: true }))}
      onSignOut={() => backend.api.auth.signOut()}
      onSignUp={onSignUp}
      onVerifyEmail={onVerifyEmail}
      onResendVerification={async (input, { signal }) => {
        try {
          return await backend.api.auth.resendVerification(input, { signal })
        } catch (error) {
          return settle<{ status: "service-unavailable" }>({ status: "service-unavailable" })(error)
        } finally {
          setRevision((n) => n + 1)
        }
      }}
      onAcceptInvitation={onAcceptInvitation}
      onConfirmAcceptance={onConfirmAcceptance}
      onAuthenticated={() => {
        if (next.current) router.navigate(next.current, { replace: true })
      }}
      onSignIn={() => router.navigate(destination("auth.sign-in"))}
      now={now}
      notice={<DemoNotice backend={backend} email={mailTo} revision={revision} locale={locale} invitations={{ onOpen: (t) => router.navigate(destination("auth.sign-up", { invitation: t })) }} />}
    />
  )
}
