import { useState } from "react"

import { AccountRecoveryPage, type RecoveryCodeOutcome, type RecoveryRequestOutcome, type ResetPasswordOutcome } from "@/pages/authentication/account-recovery"

import { destination, passwordPolicy, signInDestination } from "../.."
import { useMockNow, type ReferencePageContext } from "../../adapter"
import { DemoNotice, isServiceUnavailable, ProductLogo, type AuthHandoff } from "./auth-shared"

// Account Recovery の接続（プレビュー）。
// - 再設定の手続きの値（ticket）と確認コードは、Page の state（メモリ）だけにある。URL と handoff には入れない。
// - 再設定が終わったら、ログインの画面へ移り（履歴を置き換える）、「パスワードを再設定しました」と知らせる。自動でログインしない。

export function AccountRecoveryScreen({ backend, router, handoff, locale = "ja" }: ReferencePageContext<"auth.recovery"> & { handoff: AuthHandoff; locale?: "ja" | "en" }) {
  const now = useMockNow()
  const [initialEmail] = useState(() => handoff.email ?? "")
  const [mailTo, setMailTo] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const guarded = async <T,>(task: () => Promise<T>, unavailable: T): Promise<T> => {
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
    <AccountRecoveryPage
      locale={locale}
      logo={<ProductLogo />}
      initialEmail={initialEmail}
      passwordRequirements={passwordPolicy}
      onRequest={(input, { signal }) =>
        guarded(async (): Promise<RecoveryRequestOutcome> => {
          setMailTo(input.email)
          handoff.email = input.email
          return backend.api.auth.requestRecovery(input, { signal })
        }, { status: "service-unavailable" })
      }
      onVerifyCode={(input, { signal }) =>
        guarded(async (): Promise<RecoveryCodeOutcome> => {
          const r = await backend.api.auth.verifyRecoveryCode(input, { signal })
          return r.status === "valid" ? { status: "valid", ticket: r.ticket } : r
        }, { status: "service-unavailable" })
      }
      onResetPassword={(input, { signal }) =>
        guarded(async (): Promise<ResetPasswordOutcome> => {
          const r = await backend.api.auth.resetPassword({ ticket: input.ticket, newPassword: input.password }, { signal })
          return r.status === "invalid" ? { status: "invalid", unmet: r.unmetRequirements } : r
        }, { status: "service-unavailable" })
      }
      onCompleted={(email) => {
        handoff.email = email
        router.navigate(signInDestination(null, "reset"), { replace: true })
      }}
      onBackToSignIn={(email) => {
        handoff.email = email || null
        router.navigate(destination("auth.sign-in"))
      }}
      now={now}
      notice={<DemoNotice backend={backend} email={mailTo} revision={revision} locale={locale} />}
    />
  )
}
