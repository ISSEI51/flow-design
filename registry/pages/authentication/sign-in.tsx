"use client"

import { PageLocaleBoundary, usePageText } from "./page-locale"

import * as React from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { MinimalShell } from "@/patterns/app-shell"
import { AuthFormError, AuthStatus, type AuthFormErrorValue } from "@/patterns/auth-feedback"
import { checkPasswordInput } from "@/patterns/auth-flow"
import { AuthLayout, type AuthLayoutVariant } from "@/patterns/auth-layout"
import { PasswordInput } from "@/patterns/password-input"
import { VerificationCodeInput } from "@/patterns/verification-code-input"

import {
  codeErrorOf,
  defaultCodePolicy,
  EmailField,
  type CodePolicy,
  type ResendOutcome,
  emailErrorOf,
  focusIfIdle,
  formatWait,
  linkButton,
  localizeAuthError,
  nextErrorId,
  runToEnd,
  useLatest,
  SignedInNotice,
  useAuthRequest,
  useBlurAnnouncer,
  useFocusAfterCommit,
  useSecondsUntil,
} from "./auth-page-parts"

// Flow Design Pages / Sign In（Authentication & Onboarding）
// メールアドレスとパスワードでログインし、必要な場合は多要素認証（同じ画面の流れの中の状態）を行う。
// 定義は docs/web/pages/sign-in.md を参照。
//
// この Page が守ること
// - 画面は Minimal Shell の中央、最大 400px（AuthLayout）。ロゴ、見出し、フォーム、全幅の Primary Button。製品の紹介を置かない。
// - ログインのパスワードには、新規の設定の規則を適用しない（空かどうかだけを確かめる。値を変換しない）。
// - 認証の失敗は、アカウントの有無を区別できない文で示す。通信の失敗、試行回数の制限、サービスの障害を区別する。
// - 多要素認証は、1 つの確認コードの入力欄。先頭の 0 を失わず、桁数で切り詰めない。1 つ目の確認の後は、パスワードを state に残さない。
//   再送信は onResendMfa がある場合だけ示す。送り直した後に届いた、前のコードの確認の結果を反映しない。
// - 追加の確認が完了するまで、onAuthenticated を呼ばない。認証の後に、成功の Dialog を出さない。
// - 要求を二重に送らない。画面を離れた後、スコープが変わった後の応答を反映しない。
//
// この Page が持たないもの（製品の責務）
// - 認証の処理、試行回数の制限、アカウントの列挙の対策、セッション。応答を SignInOutcome などの型に対応させること。
//   onSignIn などが例外を投げた場合は、応答が届かなかった（通信の失敗）として扱う。
// - 認証の後の移動先（復帰先の検証と認可。製品のルーター）。外部の認証の実際の処理（providers の onSelect）。
// - ロゴ、文言、デモ用の案内（notice）。

export type SignInChallenge = {
  /** 確認の ID（多要素認証の要求ごと） */
  id: string
  /** 確認コードの有効期限（エポックからのミリ秒） */
  expiresAt: number
}

/** ログインの要求の結果。製品の API の応答を、この型に対応させる */
export type SignInOutcome =
  | { status: "signed-in" }
  | { status: "mfa-required"; challenge: SignInChallenge }
  /** メールアドレスとパスワードの組が正しくない（アカウントがない場合も同じ） */
  | { status: "invalid-credentials" }
  /** メールアドレスの確認が済んでいない（登録の途中） */
  | { status: "verification-required"; email: string }
  | { status: "rate-limited"; retryAt: number }
  | { status: "service-unavailable" }

export type MfaOutcome =
  | { status: "signed-in" }
  | { status: "invalid-code"; attemptsLeft: number }
  | { status: "expired" }
  | { status: "rate-limited"; retryAt: number }
  | { status: "service-unavailable" }

export type { CodePolicy, ResendOutcome }

/** 製品が提供する、ほかのログインの方式（外部アカウント、組織の SSO など）。提供するものだけを渡す */
export type SignInProvider = { id: string; label: string; onSelect: () => void; pending?: boolean }

export type SignInPageProps = {
  locale?: "ja" | "en"
  /** 製品を識別できるロゴ（製品名を含める） */
  logo: React.ReactNode
  layout?: AuthLayoutVariant
  aside?: React.ReactNode
  title?: React.ReactNode
  description?: React.ReactNode
  /** 前の画面からの知らせ（「パスワードを再設定しました」「ログアウトしました」など） */
  status?: React.ReactNode
  /** フォームの下に置く案内（デモの環境の案内など）。製品の紹介は置かない */
  notice?: React.ReactNode
  /** メールアドレスを固定する（再認証）。「別のアカウントでログイン」で解除できる */
  lockedEmail?: string
  /** 固定したメールアドレスを解除した（別のアカウントでログインする） */
  onUnlockEmail?: () => void
  /** 最初に入れておくメールアドレス（「パスワードを忘れた場合」から戻ったときなど）。パスワードは入れない */
  initialEmail?: string
  /** ログイン済みの利用者（この画面の操作によらないログイン）。続けるか、別のアカウントにするかを示す */
  signedInAccount?: { name: string; email: string } | null
  onContinue?: () => void
  onSignOut?: () => Promise<unknown> | void
  onSignIn: (input: { email: string; password: string }, context: { signal: AbortSignal }) => Promise<SignInOutcome>
  /** 多要素認証の確認コードの仕様 */
  mfaCode?: CodePolicy
  /** 多要素認証の画面の説明（送信先など）。既定は「登録したメールアドレスに送信した〜」 */
  describeMfa?: (challenge: SignInChallenge) => React.ReactNode
  onVerifyMfa: (input: { challengeId: string; code: string }, context: { signal: AbortSignal }) => Promise<MfaOutcome>
  /** 確認コードの再送信。送信する方式を提供する場合だけ渡す */
  onResendMfa?: (input: { challengeId: string }, context: { signal: AbortSignal }) => Promise<ResendOutcome>
  /** 認証が完了した（多要素認証を含む）。移動は製品が行う */
  onAuthenticated: () => void
  onForgotPassword?: (email: string) => void
  onSignUp?: () => void
  /** メールアドレスの確認に戻る（登録の途中のアカウント） */
  onResumeVerification?: (email: string) => void
  providers?: readonly SignInProvider[]
  /** 現在の時刻（製品の時計）。省略すると端末の時刻 */
  now?: number
  testId?: string
}

type Step = { kind: "credentials" } | { kind: "mfa"; challenge: SignInChallenge }

export function SignInPage(props: SignInPageProps) {
  return <PageLocaleBoundary locale={props.locale}><SignInContent {...props} /></PageLocaleBoundary>
}

function SignInContent(props: SignInPageProps) {
  const t = usePageText()
  const { logo, layout = "minimal", aside, testId = "sign-in" } = props
  const [step, setStep] = React.useState<Step>({ kind: "credentials" })
  // メールアドレスと、固定の解除は、段階を移っても保つ（多要素認証から戻ったときに入力し直させない）。パスワードは保たない
  const [email, setEmail] = React.useState(props.lockedEmail ?? props.initialEmail ?? "")
  const [locked, setLocked] = React.useState(!!props.lockedEmail)
  // 多要素認証から戻った：押したボタンが消えるため、メールアドレスの欄へフォーカスを移す
  const [returned, setReturned] = React.useState(false)
  return (
    <MinimalShell skipLinkLabel={props.locale === "en" ? "Skip to main content" : undefined}>
      {t(step.kind === "mfa" ? (
        <MfaStep
          {...props}
          layout={layout}
          challenge={step.challenge}
          onCancel={() => {
            setReturned(true)
            setStep({ kind: "credentials" })
          }}
          testId={`${testId}-mfa`}
        />
      ) : (
        <CredentialsStep
          {...props}
          layout={layout}
          aside={aside}
          logo={logo}
          email={email}
          setEmail={setEmail}
          locked={locked}
          setLocked={setLocked}
          returned={returned}
          onMfa={(challenge) => setStep({ kind: "mfa", challenge })}
          testId={testId}
        />
      ))}
    </MinimalShell>
  )
}

function CredentialsStep({
  locale,
  logo,
  layout,
  aside,
  title,
  description,
  status,
  notice,
  lockedEmail,
  onUnlockEmail,
  signedInAccount,
  onContinue,
  onSignOut,
  onSignIn,
  onAuthenticated,
  onForgotPassword,
  onSignUp,
  onResumeVerification,
  providers = [],
  now,
  onMfa,
  email,
  setEmail,
  locked,
  setLocked,
  returned,
  testId,
}: SignInPageProps & {
  onMfa: (challenge: SignInChallenge) => void
  email: string
  setEmail: (value: string) => void
  locked: boolean
  setLocked: (value: boolean) => void
  returned: boolean
  testId: string
}) {
  const t = usePageText()
  const [password, setPassword] = React.useState("")
  const [emailError, setEmailError] = React.useState<string | null>(null)
  const [passwordError, setPasswordError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<AuthFormErrorValue | null>(null)
  const [signingOut, setSigningOut] = React.useState(false)
  // この画面の操作でログインした（ログイン済みの表示に切り替えない）
  const [authenticated, setAuthenticated] = React.useState(false)
  const { run, isPending, anyPending } = useAuthRequest("sign-in")
  const [announcer, announce] = useBlurAnnouncer()
  const emailRef = React.useRef<HTMLInputElement>(null)
  const passwordRef = React.useRef<HTMLInputElement>(null)
  // 応答を受け取った時点の時刻（送信した時点の描画の値ではなく）
  const nowRef = useLatest(now)
  // 再設定の案内は、製品が再設定の画面を提供する場合だけ示す
  const forgotHint = onForgotPassword ? t("パスワードを忘れた場合は、下の「パスワードを忘れた場合」から再設定できます。") : ""

  React.useEffect(() => {
    if (returned) focusIfIdle(emailRef.current)
    // 表示した時点で 1 回だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (anyPending) return
    // 必要な入力が揃うまで、要求を送らない。ログインのパスワードには、新規の設定の規則を適用しない（空かどうかだけ）
    const emailMessage = emailErrorOf(email)
    const passwordMessage = checkPasswordInput(password, { purpose: "current" }).ok ? null : t("パスワードを入力してください")
    setEmailError(emailMessage)
    setPasswordError(passwordMessage)
    if (emailMessage || passwordMessage) {
      ;(emailMessage ? emailRef : passwordRef).current?.focus()
      return
    }
    const input = { email: email.trim(), password }
    run(
      "password",
      (signal) => onSignIn(input, { signal }),
      (outcome) => {
        switch (outcome.status) {
          case "signed-in":
            setPassword("")
            setAuthenticated(true)
            onAuthenticated()
            return
          case "mfa-required":
            // 1 つ目の確認が済んだ：パスワードをメモリに残さない。追加の確認で、もう一度入力させない
            setPassword("")
            onMfa(outcome.challenge)
            return
          case "invalid-credentials":
            // 次の行動（再設定）は、フォームの中の「パスワードを忘れた場合」で示す（同じ操作を Alert に重ねない）
            setError({ id: nextErrorId(), kind: "invalid-credentials", description: t("入力した内容を確かめて、もう一度お試しください。") })
            return
          case "verification-required":
            setPassword("")
            setError({
              id: nextErrorId(),
              kind: "expired",
              title: t("メールアドレスの確認が済んでいません"),
              description: t("登録の手続きの途中です。メールアドレスに届いた確認コードを入力すると、登録が完了します。"),
              action: onResumeVerification && (
                <Button type="button" variant="outline" size="sm" onClick={() => onResumeVerification(outcome.email)} data-testid={`${testId}-resume-verification`}>{t("確認コードを入力する")}</Button>
              ),
            })
            return
          case "rate-limited":
            {
              // 残りの時間は、知らせた時点の値で文に入れる（role="alert" の中の文を、時間の経過で変えない。読み上げ直さない）
              const wait = Math.max(0, Math.ceil((outcome.retryAt - (nowRef.current ?? Date.now())) / 1000))
              setError({
                id: nextErrorId(),
                kind: "rate-limited",
                description: wait > 0 ? t(`${formatWait(wait)}ほど時間をおいてから、もう一度お試しください。${forgotHint}`) : t(`もう一度お試しください。${forgotHint}`),
              })
            }
            return
          case "service-unavailable":
            setError({ id: nextErrorId(), kind: "service-unavailable" })
        }
      },
      () => setError({ id: nextErrorId(), kind: "network" })
    )
  }

  // ログイン済みの利用者が開いた：自動で別の画面へ移らずに、続けるか、別のアカウントにするかを示す
  if (signedInAccount && !authenticated && !anyPending && !lockedEmail && onContinue && onSignOut) {
    return (
      <AuthLayout variant={layout} logo={logo} aside={aside} title={t("ログイン")} data-testid={testId} data-step="signed-in">
        <SignedInNotice
          account={signedInAccount}
          continueLabel={t(locale === "en" ? "Continue" : undefined)}
          onContinue={onContinue}
          pending={signingOut}
          onSignOut={() => {
            setSigningOut(true)
            runToEnd(onSignOut, () => setSigningOut(false))
          }}
          testId={`${testId}-signed-in`}
        />
      </AuthLayout>
    )
  }

  const shownError = error

  return (
    <AuthLayout
      variant={layout}
      logo={logo}
      aside={aside}
      title={t(title ?? "ログイン")}
      description={t(description)}
      footer={
        onSignUp && !lockedEmail ? (
          <p className="flex flex-wrap items-center justify-center gap-x-2 text-muted-foreground">{t("アカウントをお持ちでない場合")}<Button type="button" variant="link" size="sm" className="min-h-10" onClick={onSignUp} data-testid={`${testId}-sign-up`}>{t("アカウントを作成")}</Button>
          </p>
        ) : undefined
      }
      data-testid={testId}
      data-step="credentials"
    >
      <div className="flex flex-col gap-6">
        <AuthStatus data-testid={`${testId}-status`}>{t(status)}</AuthStatus>
        <AuthFormError error={localizeAuthError(shownError, t)} data-testid={`${testId}-error`} />
        {t(announcer)}
        <form noValidate onSubmit={submit} className="flex flex-col gap-6" data-testid={`${testId}-form`}>
          <FieldGroup>
            <EmailField
              label={t(locale === "en" ? "Email address" : undefined)}
              value={email}
              onValueChange={setEmail}
              error={emailError}
              onErrorChange={setEmailError}
              announce={announce}
              readOnly={locked}
              inputRef={emailRef}
              testId={`${testId}-email`}
            />
            {t(locked && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className={linkButton}
                onClick={() => {
                  setLocked(false)
                  setEmail("")
                  setPassword("")
                  setError(null)
                  onUnlockEmail?.()
                  // このボタンは消える。利用者が別の要素へ移っていなければ、メールアドレスへフォーカスを移す
                  requestAnimationFrame(() => focusIfIdle(emailRef.current))
                }}
                data-testid={`${testId}-switch-account`}
              >{t("別のアカウントでログイン")}</Button>
            ))}
            <Field invalid={!!passwordError}>
              <FieldLabel>{t("パスワード")}</FieldLabel>
              <PasswordInput
                toggleLabel={t("パスワードを表示")}
                ref={passwordRef}
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  if (passwordError && e.target.value !== "") setPasswordError(null)
                }}
                data-testid={`${testId}-password`}
              />
              {t(passwordError && <FieldError>{t(passwordError)}</FieldError>)}
            </Field>
            {t(onForgotPassword && (
              <Button type="button" variant="link" size="sm" className={linkButton} onClick={() => onForgotPassword(email.trim())} data-testid={`${testId}-forgot`}>{t("パスワードを忘れた場合")}</Button>
            ))}
          </FieldGroup>
          <Button type="submit" className="w-full" loading={isPending("password")} data-testid={`${testId}-submit`}>{t("ログイン")}</Button>
        </form>
        {t(providers.length > 0 && (
          <>
            <FieldSeparator>{t("または")}</FieldSeparator>
            <div className="flex flex-col gap-3">
              {t(providers.map((p) => (
                <Button key={p.id} type="button" variant="outline" className="w-full" loading={p.pending} onClick={p.onSelect}>
                  {t(p.label)}
                </Button>
              )))}
            </div>
          </>
        ))}
        {t(notice)}
      </div>
    </AuthLayout>
  )
}


function MfaStep({
  logo,
  layout,
  aside,
  notice,
  mfaCode = defaultCodePolicy,
  describeMfa,
  onVerifyMfa,
  onResendMfa,
  onAuthenticated,
  now,
  challenge: initialChallenge,
  onCancel,
  testId,
}: SignInPageProps & { challenge: SignInChallenge; onCancel: () => void; testId: string }) {
  const t = usePageText()
  const [challenge, setChallenge] = React.useState(initialChallenge)
  // 送信したコードの世代。再送信のたびに進め、前のコードの確認の結果を反映しない
  const [issue, setIssue] = React.useState(0)
  const [code, setCode] = React.useState("")
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<AuthFormErrorValue | null>(null)
  const [statusText, setStatusText] = React.useState("")
  // 上限に達した：この確認は続けられない（最初からログインし直す）
  const [ended, setEnded] = React.useState(false)
  // コードの期限が切れた（再送信できる）：新しいコードを送るまで、入力と確認を止める
  const [codeExpired, setCodeExpired] = React.useState(false)
  const resendRef = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => {
    if (codeExpired) focusIfIdle(resendRef.current)
  }, [codeExpired])
  const [resendAt, setResendAt] = React.useState<number | null>(null)
  const resendLeft = useSecondsUntil(resendAt, now)
  // 結果を反映する範囲：確認の ID と、送信したコードの世代
  // 照合と再送信は、同時に実行しない（再送信で世代が進むと、照合の成功の応答を捨ててしまうため）
  const { run, isPending, anyPending } = useAuthRequest(`${challenge.id}:${issue}`)
  const codeRef = React.useRef<HTMLInputElement>(null)
  const focusAfterCommit = useFocusAfterCommit()
  const format = mfaCode.format ?? "numeric"

  const descriptionId = `${testId}-description`
  // 続けられない状態（上限、期限切れ）の、次の操作（Alert の中の「ログインに戻る」）
  const endActionRef = React.useRef<HTMLButtonElement>(null)

  // ログインの画面から続けて表示した：押したボタンが消えて body に落ちたフォーカスを、コードの入力欄へ移す
  React.useEffect(() => {
    focusIfIdle(codeRef.current)
  }, [])

  // 続けられなくなった：入力欄と送信のボタンは無効になり、フォーカスが body に落ちる。次の操作へ移す
  React.useEffect(() => {
    if (ended) focusIfIdle(endActionRef.current)
  }, [ended])

  const backToSignIn = (
    <Button type="button" variant="link" size="sm" className={linkButton} onClick={onCancel} data-testid={`${testId}-back`}>{t("ログインに戻る")}</Button>
  )
  const endAction = (
    <Button ref={endActionRef} type="button" variant="outline" size="sm" onClick={onCancel} data-testid={`${testId}-restart`}>{t("ログインに戻る")}</Button>
  )


  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (ended || codeExpired || anyPending) return
    const message = codeErrorOf(code, mfaCode)
    setFieldError(message)
    if (message) {
      codeRef.current?.focus()
      return
    }
    run(
      "verify",
      (signal) => onVerifyMfa({ challengeId: challenge.id, code }, { signal }),
      (outcome) => {
        switch (outcome.status) {
          case "signed-in":
            setCode("")
            onAuthenticated()
            return
          case "invalid-code":
            if (outcome.attemptsLeft <= 0) {
              // 残りの回数がない：上限と同じ扱い（入力を止め、最初からログインし直す）
              setEnded(true)
              setCode("")
              setError({ id: nextErrorId(), kind: "rate-limited", title: t("確認コードの入力の上限に達しました"), description: t("安全のため、この確認は続けられません。最初からログインし直してください。"), action: endAction })
              return
            }
            setError({ id: nextErrorId(), kind: "invalid-credentials", title: t("確認コードが正しくありません"), description: t(`入力し直してください。あと ${outcome.attemptsLeft} 回入力できます。`) })
            codeRef.current?.select()
            return
          case "expired":
            setCode("")
            setError({
              id: nextErrorId(),
              kind: "expired",
              title: t("確認コードの有効期限が切れました"),
              description: onResendMfa ? t("新しいコードを送信して、入力してください。") : t("最初からログインし直してください。"),
              action: onResendMfa ? undefined : endAction,
            })
            if (!onResendMfa) setEnded(true)
            else setCodeExpired(true)
            return
          case "rate-limited":
            setEnded(true)
            setCode("")
            setError({
              id: nextErrorId(),
              kind: "rate-limited",
              title: t("確認コードの入力の上限に達しました"),
              description: t("安全のため、この確認は続けられません。最初からログインし直してください。"),
              action: endAction,
            })
            return
          case "service-unavailable":
            setError({ id: nextErrorId(), kind: "service-unavailable" })
        }
      },
      () => setError({ id: nextErrorId(), kind: "network" })
    )
  }

  const resend = () => {
    if (!onResendMfa || anyPending) return
    const pressed = document.activeElement
    run(
      "send",
      (signal) => onResendMfa({ challengeId: challenge.id }, { signal }),
      (outcome) => {
        if (outcome.status === "sent") {
          // 新しいコードを送った：前のコードの確認の結果を反映しない（スコープを進める）
          setIssue((n) => n + 1)
          setChallenge((c) => ({ ...c, expiresAt: outcome.expiresAt }))
          setCode("")
          setFieldError(null)
          setError(null)
          setResendAt(null)
          setCodeExpired(false)
          setStatusText(t("確認コードを送信しました。"))
          focusAfterCommit(() => focusIfIdle(codeRef.current, pressed))
        } else if (outcome.status === "too-soon") {
          setResendAt(outcome.retryAt)
          setStatusText("")
        } else if (outcome.status === "expired") {
          setEnded(true)
          setError({ id: nextErrorId(), kind: "expired", title: t("確認の有効期限が切れました"), description: t("最初からログインし直してください。"), action: endAction })
        } else setError({ id: nextErrorId(), kind: "service-unavailable" })
      },
      // 応答が届かなかった：送信されたかはわからない（送信できなかったと断定しない）
      () => {
        // 送信されたかはわからない：届いたコードを入力できるように、期限切れで止めた入力を戻す（古いコードは、サーバーが再び拒否する）
        setCodeExpired(false)
        setError({ id: nextErrorId(), kind: "network", title: t("コードを送信できたかを確認できませんでした"), description: t("通信の状態を確かめてください。コードが届いていない場合は、もう一度送信してください。") })
      }
    )
  }

  return (
    <AuthLayout
      variant={layout}
      logo={logo}
      aside={aside}
      title={t("確認コードを入力")}
      description={t(<span id={descriptionId}>{t(describeMfa ? describeMfa(challenge) : `登録したメールアドレスに送信した ${mfaCode.length} 桁の確認コードを入力してください。`)}</span>)}
      footer={backToSignIn}
      data-testid={testId}
      data-step="mfa"
    >
      <div className="flex flex-col gap-6">
        <AuthStatus data-testid={`${testId}-status`}>{t(statusText)}</AuthStatus>
        <AuthFormError error={localizeAuthError(error, t)} data-testid={`${testId}-error`} />
        <form noValidate onSubmit={submit} className="flex flex-col gap-6">
          <Field invalid={!!fieldError || error?.kind === "invalid-credentials"}>
            <FieldLabel>{t("確認コード")}</FieldLabel>
            <VerificationCodeInput
              ref={codeRef}
              name="one-time-code"
              format={format}
              fullWidth={mfaCode.fullWidth ?? "keep"}
              value={code}
              onValueChange={(v) => {
                setCode(v)
                if (fieldError && v) setFieldError(null)
              }}
              disabled={ended || codeExpired}
              // 段階を移った直後にフォーカスがこの欄へ移るため、送信先と桁数の説明を、入力欄の説明として読み上げる
              aria-describedby={descriptionId}
              data-testid={`${testId}-code`}
            />
            {t(fieldError && <FieldError>{t(fieldError)}</FieldError>)}
          </Field>
          <Button type="submit" className="w-full" loading={isPending("verify")} disabled={ended || codeExpired || isPending("send")} focusableWhenDisabled={isPending("send")} data-testid={`${testId}-submit`}>{t("確認する")}</Button>
        </form>
        {t(onResendMfa && !ended && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button ref={resendRef} type="button" variant="outline" size="sm" loading={isPending("send")} disabled={resendLeft > 0 || isPending("verify")} focusableWhenDisabled onClick={resend} aria-describedby={`${testId}-resend-wait`} data-testid={`${testId}-resend`}>{t("コードを再送信")}</Button>
            <span id={`${testId}-resend-wait`} className="text-ui text-muted-foreground" data-testid={`${testId}-resend-wait`}>
              {t(resendLeft > 0 ? `${formatWait(resendLeft)}後に再送信できます` : "")}
            </span>
          </div>
        ))}
        {t(notice)}
      </div>
    </AuthLayout>
  )
}
