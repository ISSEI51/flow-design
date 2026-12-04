import { useEffect, useRef, useState } from "react"

import { SignInPage, type MfaOutcome, type ResendOutcome, type SignInOutcome } from "@/pages/authentication/sign-in"

import { destination, type ReferenceDestination } from "../.."
import { useMockNow, type ReferencePageContext, type SessionLostContext } from "../../adapter"
import { DemoNotice, destinationAfterSignIn, isServiceUnavailable, ProductLogo, type AuthHandoff } from "./auth-shared"

// Sign In の接続（プレビュー）。模擬のバックエンドの認証を、Registry の SignInPage の型に対応させる。
// - ログインの後の移動先は、復帰先（returnTo）を現在の権限で確かめてから決める（destinationAfterSignIn）。
//   枠が置き換えて表示している場合（replacedFrom）は、移動しない（枠が元の移動先を表示する）。
// - 入力したメールアドレスは、再設定と登録の画面へ、メモリ（handoff）で引き継ぐ。URL に入れない。パスワードは引き継がない。

const reasonText = {
  expired: "ログインの有効期限が切れました。もう一度ログインしてください。",
  "signed-out": "ログアウトしました。",
  reset: "パスワードを再設定しました。新しいパスワードでログインしてください。",
} as const

export function SignInScreen({ params, backend, router, session, replacedFrom, handoff, locale = "ja" }: ReferencePageContext<"auth.sign-in"> & { handoff: AuthHandoff; locale?: "ja" | "en" }) {
  const now = useMockNow()
  // 入力したメールアドレス（模擬の送信の記録を示すため）。最初は、前の画面から引き継いだ値
  const [initialEmail] = useState(() => handoff.email ?? "")
  const [mailTo, setMailTo] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  // 認証の後の移動先（要求の応答を返す前に決める。ボタンの Loading を、移動先が決まるまで続ける）
  const next = useRef<ReferenceDestination | null>(null)

  const prepare = async () => {
    next.current = replacedFrom ? null : await destinationAfterSignIn(backend, params.returnTo)
  }

  const onSignIn = async (input: { email: string; password: string }, { signal }: { signal: AbortSignal }): Promise<SignInOutcome> => {
    handoff.email = input.email
    setMailTo(input.email)
    try {
      const r = await backend.api.auth.signIn(input, { signal })
      if (r.status === "signed-in") {
        await prepare()
        return { status: "signed-in" }
      }
      if (r.status === "mfa-required") return { status: "mfa-required", challenge: { id: r.challengeId, expiresAt: r.expiresAt } }
      return r
    } catch (error) {
      if (isServiceUnavailable(error)) return { status: "service-unavailable" }
      throw error
    } finally {
      setRevision((n) => n + 1)
    }
  }

  const onVerifyMfa = async (input: { challengeId: string; code: string }, { signal }: { signal: AbortSignal }): Promise<MfaOutcome> => {
    try {
      const r = await backend.api.auth.verifyMfa(input, { signal })
      if (r.status === "signed-in") {
        await prepare()
        return { status: "signed-in" }
      }
      return r
    } catch (error) {
      if (isServiceUnavailable(error)) return { status: "service-unavailable" }
      throw error
    }
  }

  return (
    <SignInPage
      locale={locale}
      logo={<ProductLogo />}
      status={params.reason ? reasonText[params.reason] : undefined}
      initialEmail={initialEmail}
      signedInAccount={session ? { name: session.name, email: session.email } : null}
      onContinue={() => void destinationAfterSignIn(backend, params.returnTo).then((d) => router.navigate(d, { replace: true }))}
      onSignOut={() => backend.api.auth.signOut()}
      onSignIn={onSignIn}
      onVerifyMfa={onVerifyMfa}
      onResendMfa={async (input, { signal }) => {
        try {
          return await backend.api.auth.resendMfa(input, { signal })
        } catch (error) {
          if (isServiceUnavailable(error)) return { status: "service-unavailable" }
          throw error
        } finally {
          setRevision((n) => n + 1)
        }
      }}
      onAuthenticated={() => {
        // 枠が置き換えて表示している：枠が元の移動先を表示する。画面は移動しない
        if (replacedFrom || !next.current) return
        router.navigate(next.current, { replace: true })
      }}
      onForgotPassword={(email) => {
        handoff.email = email || null
        router.navigate(destination("auth.recovery"))
      }}
      onSignUp={() => router.navigate(destination("auth.sign-up"))}
      onResumeVerification={(email) => {
        handoff.verification = { email }
        router.navigate(destination("auth.sign-up"))
      }}
      now={now}
      notice={<DemoNotice backend={backend} email={mailTo} showAccounts revision={revision} locale={locale} />}
    />
  )
}

/**
 * セッションを失ったときの再認証（ReferencePreview の sessionLost）。前の利用者のメールアドレスを固定したログイン。
 * 同じ利用者がログインし直すと、枠が元の画面を作り直す。別の利用者がログインした場合は、枠が最初の画面に置き換える。
 * 保持していた入力の復元は、元の画面が、現在の認可で確かめてから行う（initial-setup-preview.tsx）
 */
export function ReauthenticationScreen({ previous, backend, router, handoff, locale = "ja" }: SessionLostContext & { handoff: AuthHandoff; locale?: "ja" | "en" }) {
  const now = useMockNow()
  // セッションを失ったことを、元の画面（Initial Setup）に伝える。元の画面は、作り直されたときに、この印があれば入力の復元を検討する
  useEffect(() => {
    handoff.sessionLost = true
  }, [handoff])
  const [revision, setRevision] = useState(0)
  const call = async <T,>(task: () => Promise<T>, unavailable: T): Promise<T> => {
    try {
      return await task()
    } catch (error) {
      if (isServiceUnavailable(error)) return unavailable
      throw error
    } finally {
      setRevision((n) => n + 1)
    }
  }
  return (
    <SignInPage
      locale={locale}
      logo={<ProductLogo />}
      title="もう一度ログイン"
      description="ログインの有効期限が切れました。続けるには、もう一度ログインしてください。"
      lockedEmail={previous.email}
      onSignIn={(input, { signal }) =>
        call(async (): Promise<SignInOutcome> => {
          const r = await backend.api.auth.signIn(input, { signal })
          if (r.status === "mfa-required") return { status: "mfa-required", challenge: { id: r.challengeId, expiresAt: r.expiresAt } }
          return r.status === "signed-in" ? { status: "signed-in" } : r
        }, { status: "service-unavailable" })
      }
      onVerifyMfa={(input, { signal }) => call(async (): Promise<MfaOutcome> => {
        const r = await backend.api.auth.verifyMfa(input, { signal })
        return r.status === "signed-in" ? { status: "signed-in" } : r
      }, { status: "service-unavailable" })}
      onResendMfa={(input, { signal }) => call(async (): Promise<ResendOutcome> => backend.api.auth.resendMfa(input, { signal }), { status: "service-unavailable" })}
      // 枠が、ログインし直した利用者に応じて、元の画面か最初の画面を表示する
      onAuthenticated={() => undefined}
      onForgotPassword={(email) => {
        handoff.email = email || null
        router.navigate(destination("auth.recovery"))
      }}
      now={now}
      notice={<DemoNotice backend={backend} email={previous.email} revision={revision} locale={locale} />}
      testId="reauth"
    />
  )
}
