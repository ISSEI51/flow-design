"use client"

import { PageLocaleBoundary, usePageLocale, usePageText } from "./page-locale"

import * as React from "react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { MinimalShell } from "@/patterns/app-shell"
import { AuthFormError, AuthStatus, type AuthFormErrorValue } from "@/patterns/auth-feedback"
import { checkPasswordInput, type PasswordRequirement } from "@/patterns/auth-flow"
import { AuthLayout, type AuthLayoutVariant } from "@/patterns/auth-layout"
import { VerificationCodeInput } from "@/patterns/verification-code-input"

import {
  codeErrorOf,
  codeFormatText,
  defaultCodePolicy,
  EmailField,
  emailErrorOf,
  focusIfIdle,
  formatWait,
  linkButton,
  localizeAuthError,
  NewPasswordField,
  nextErrorId,
  useAuthRequest,
  useBlurAnnouncer,
  useFocusAfterCommit,
  useSecondsUntil,
  type CodePolicy,
} from "./auth-page-parts"

// Flow Design Pages / Account Recovery（Authentication & Onboarding）
// パスワードを再設定する：申請 → 一般化した受付の案内と確認コード → 新しいパスワード → ログインの画面（製品が移動する）。
// 定義は docs/web/pages/account-recovery.md を参照。
//
// この Page が守ること
// - アカウントの存在を示さない（「〜が登録されている場合は、確認コードを送信しました」）。
// - 確認コードの期限切れ、使用済み、入力の上限、通信の失敗、サービスの障害を区別し、取り直せる手段（新しいコードの送信）だけを示す。
// - 確認コードを数値に変換しない（先頭の 0 を保つ）。区切りを取り除く以外の変換は、製品の指定（code）だけで行う。
// - 再設定の手続きの値（ticket）、確認コード、新しいパスワードは、この Page の state（メモリ）だけに置く。URL、ストレージに書かない。
// - 新しいパスワードの欄の前に、対象のアカウント（ユーザー名）を読み取り専用で置く（パスワードマネージャーが対象を判断できる）。
// - 再設定の結果が不明な場合（応答が届かなかった）は、成功と示さない。新しいパスワードでのログインか、確認のための送り直しを示す。
// - 再設定の後は、自動でログインしない（多要素認証を省かない）。onCompleted で、製品がログインの画面へ移る。
//
// この Page が持たないもの（製品の責務）
// - 確認コードの発行と照合、メールの送信、期限、試行回数の制限、手続きの値の発行と無効化、パスワードの方針の確認。
// - 再設定の後の移動（ログインの画面で「パスワードを再設定しました」と知らせる）。

export type RecoveryRequestOutcome = { status: "accepted" } | { status: "too-soon"; retryAt: number } | { status: "service-unavailable" }
export type RecoveryCodeOutcome =
  | { status: "valid"; ticket: string }
  | { status: "invalid-code"; attemptsLeft: number }
  | { status: "expired" }
  | { status: "used" }
  | { status: "rate-limited"; retryAt: number }
  | { status: "service-unavailable" }
export type ResetPasswordOutcome = { status: "reset" } | { status: "invalid"; unmet: string[] } | { status: "expired" } | { status: "service-unavailable" }

export type AccountRecoveryPageProps = {
  locale?: "ja" | "en"
  logo: React.ReactNode
  layout?: AuthLayoutVariant
  aside?: React.ReactNode
  notice?: React.ReactNode
  /** ログインの画面で入力していたメールアドレス */
  initialEmail?: string
  passwordRequirements: readonly PasswordRequirement[]
  code?: CodePolicy
  onRequest: (input: { email: string }, context: { signal: AbortSignal }) => Promise<RecoveryRequestOutcome>
  onVerifyCode: (input: { email: string; code: string }, context: { signal: AbortSignal }) => Promise<RecoveryCodeOutcome>
  /** 例外は、再設定されたかがわからない（結果が不明）として扱う */
  onResetPassword: (input: { ticket: string; password: string }, context: { signal: AbortSignal }) => Promise<ResetPasswordOutcome>
  /** 再設定が完了した。製品は、ログインの画面へ移る（自動でログインしない） */
  onCompleted: (email: string) => void
  onBackToSignIn: (email: string) => void
  now?: number
  testId?: string
}

type Step = { kind: "request" } | { kind: "code"; email: string; resendAt: number | null } | { kind: "password"; email: string; ticket: string }

export function AccountRecoveryPage(props: AccountRecoveryPageProps) {
  return <PageLocaleBoundary locale={props.locale}><AccountRecoveryContent {...props} /></PageLocaleBoundary>
}

function AccountRecoveryContent(props: AccountRecoveryPageProps) {
  const t = usePageText()
  const [step, setStep] = React.useState<Step>({ kind: "request" })
  const [email, setEmail] = React.useState(props.initialEmail ?? "")
  // 後の段階から申請に戻った：押したボタンが消えるため、メールアドレスの欄へフォーカスを移す
  const [returned, setReturned] = React.useState(false)
  const back = () => {
    setReturned(true)
    setStep({ kind: "request" })
  }
  let content: React.ReactNode
  if (step.kind === "password") {
    content = <PasswordStep {...props} email={step.email} ticket={step.ticket} onRestart={back} />
  } else if (step.kind === "code") {
    content = (
      <CodeStep
        {...props}
        email={step.email}
        initialResendAt={step.resendAt}
        onValid={(ticket) => setStep({ kind: "password", email: step.email, ticket })}
        onChangeEmail={back}
      />
    )
  } else {
    content = <RequestStep {...props} email={email} setEmail={setEmail} returned={returned} onAccepted={(to, resendAt) => setStep({ kind: "code", email: to, resendAt })} />
  }
  return <MinimalShell skipLinkLabel={props.locale === "en" ? "Skip to main content" : undefined}>{t(content)}</MinimalShell>
}

function RequestStep({
  locale,
  logo,
  layout = "minimal",
  aside,
  notice,
  onRequest,
  onBackToSignIn,
  email,
  setEmail,
  returned,
  onAccepted,
  testId = "recovery",
}: AccountRecoveryPageProps & { email: string; setEmail: (v: string) => void; returned: boolean; onAccepted: (email: string, resendAt: number | null) => void }) {
  const t = usePageText()
  const [emailError, setEmailError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<AuthFormErrorValue | null>(null)
  const { run, isPending, anyPending } = useAuthRequest("recovery-request")
  const [announcer, announce] = useBlurAnnouncer()
  const emailRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    if (returned) focusIfIdle(emailRef.current)
    // 表示した時点で 1 回だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (anyPending) return
    const message = emailErrorOf(email)
    setEmailError(message)
    if (message) {
      emailRef.current?.focus()
      return
    }
    const to = email.trim()
    run(
      "request",
      (signal) => onRequest({ email: to }, { signal }),
      (outcome) => {
        if (outcome.status === "accepted") onAccepted(to, null)
        // 直前に送信している：同じ案内の画面へ進み、再送信までの時間を示す（登録の有無で応答を変えない）
        else if (outcome.status === "too-soon") onAccepted(to, outcome.retryAt)
        else setError({ id: nextErrorId(), kind: "service-unavailable", title: t("パスワードの再設定のサービスで障害が発生しています") })
      },
      // 応答が届かなかった：送信されたかはわからない（送信できなかったとも、送信済みとも示さない）。送信の操作を残す
      () => setError({ id: nextErrorId(), kind: "network", title: t("確認コードを送信できたかを確認できませんでした"), description: t("通信の状態を確かめて、もう一度送信してください。") })
    )
  }

  return (
    <AuthLayout
      variant={layout}
      logo={logo}
      aside={aside}
      title={t("パスワードを再設定")}
      description={t("登録したメールアドレスを入力してください。パスワードを再設定するための確認コードを送信します。")}
      footer={
        <Button type="button" variant="link" size="sm" className={linkButton} onClick={() => onBackToSignIn(email.trim())} data-testid={`${testId}-back`}>{t("ログインに戻る")}</Button>
      }
      data-testid={testId}
      data-step="request"
    >
      <div className="flex flex-col gap-6">
        <AuthFormError error={localizeAuthError(error, t)} data-testid={`${testId}-error`} />
        {t(announcer)}
        <form noValidate onSubmit={submit} className="flex flex-col gap-6">
          <EmailField
            label={t(locale === "en" ? "Email address" : undefined)}
            value={email}
            onValueChange={setEmail}
            error={emailError}
            onErrorChange={setEmailError}
            announce={announce}
            autoComplete="email"
            inputRef={emailRef}
            testId={`${testId}-email`}
          />
          <Button type="submit" className="w-full" loading={isPending("request")} data-testid={`${testId}-submit`}>{t("確認コードを送信")}</Button>
        </form>
        {t(notice)}
      </div>
    </AuthLayout>
  )
}

function CodeStep({
  logo,
  layout = "minimal",
  aside,
  notice,
  code: policy = defaultCodePolicy,
  onRequest,
  onVerifyCode,
  now,
  email,
  initialResendAt,
  onValid,
  onChangeEmail,
  testId = "recovery",
}: AccountRecoveryPageProps & { email: string; initialResendAt: number | null; onValid: (ticket: string) => void; onChangeEmail: () => void }) {
  const t = usePageText()
  const locale = usePageLocale()
  const [issue, setIssue] = React.useState(0)
  const [code, setCode] = React.useState("")
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<AuthFormErrorValue | null>(null)
  // このコードでは続けられない（期限切れ、使用済み、上限）：新しいコードの送信だけを示す
  const [stale, setStale] = React.useState(false)
  const [statusText, setStatusText] = React.useState("")
  const [resendAt, setResendAt] = React.useState<number | null>(initialResendAt)
  const resendLeft = useSecondsUntil(resendAt, now)
  // 照合と再送信は、同時に実行しない（再送信で世代が進むと、照合の成功の応答を捨ててしまうため）
  const { run, isPending, anyPending } = useAuthRequest(`recovery:${email}:${issue}`)
  const codeRef = React.useRef<HTMLInputElement>(null)
  const resendRef = React.useRef<HTMLButtonElement>(null)
  const focusAfterCommit = useFocusAfterCommit()
  const descriptionId = `${testId}-code-description`
  const hintId = `${testId}-code-hint`

  // このコードでは続けられなくなった：入力欄と確認のボタンは無効になり、フォーカスが body に落ちる。新しいコードの送信へ移す
  React.useEffect(() => {
    if (stale) focusIfIdle(resendRef.current)
  }, [stale])
  const format = policy.format ?? "numeric"

  React.useEffect(() => {
    focusIfIdle(codeRef.current)
  }, [])

  const resendButton = (label = t("新しいコードを送信")) => (
    <Button ref={resendRef} type="button" variant="outline" size="sm" loading={isPending("send")} disabled={resendLeft > 0 || isPending("verify")} focusableWhenDisabled onClick={resend} aria-describedby={`${testId}-resend-wait`} data-testid={`${testId}-resend`}>
      {t(label)}
    </Button>
  )

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (stale || anyPending) return
    const message = codeErrorOf(code, policy)
    setFieldError(message)
    if (message) {
      codeRef.current?.focus()
      return
    }
    run(
      "verify",
      (signal) => onVerifyCode({ email, code }, { signal }),
      (outcome) => {
        switch (outcome.status) {
          case "valid":
            setCode("")
            onValid(outcome.ticket)
            return
          case "invalid-code":
            if (outcome.attemptsLeft > 0) {
              setError({ id: nextErrorId(), kind: "invalid-credentials", title: t("確認コードが正しくありません"), description: t(`入力し直してください。あと ${outcome.attemptsLeft} 回入力できます。`) })
              codeRef.current?.select()
            } else {
              setStale(true)
              setError({ id: nextErrorId(), kind: "rate-limited", title: t("確認コードの入力の上限に達しました"), description: t("新しいコードを送信して、入力してください。") })
            }
            return
          case "expired":
            setStale(true)
            setCode("")
            setError({ id: nextErrorId(), kind: "expired", title: t("確認コードの有効期限が切れました"), description: t("新しいコードを送信して、入力してください。") })
            return
          case "used":
            setStale(true)
            setCode("")
            setError({ id: nextErrorId(), kind: "expired", title: t("この確認コードは、すでに使われています"), description: t("確認コードは 1 回だけ使えます。新しいコードを送信して、入力してください。") })
            return
          case "rate-limited":
            setStale(true)
            setCode("")
            setError({ id: nextErrorId(), kind: "rate-limited", title: t("確認コードの入力の上限に達しました"), description: t("新しいコードを送信して、入力してください。") })
            return
          case "service-unavailable":
            setError({ id: nextErrorId(), kind: "service-unavailable", title: t("パスワードの再設定のサービスで障害が発生しています") })
        }
      },
      () => setError({ id: nextErrorId(), kind: "network" })
    )
  }

  function resend() {
    if (anyPending) return
    const pressed = document.activeElement
    run(
      "send",
      (signal) => onRequest({ email }, { signal }),
      (outcome) => {
        if (outcome.status === "accepted") {
          setIssue((n) => n + 1)
          setCode("")
          setFieldError(null)
          setError(null)
          setStale(false)
          setResendAt(null)
          setStatusText(t("新しい確認コードを送信しました。前のコードは使えません。"))
          focusAfterCommit(() => focusIfIdle(codeRef.current, pressed))
        } else if (outcome.status === "too-soon") setResendAt(outcome.retryAt)
        else setError({ id: nextErrorId(), kind: "service-unavailable", title: t("パスワードの再設定のサービスで障害が発生しています") })
      },
      () => {
        // 送信されたかはわからない：届いたコードを入力できるように、止めた入力を戻す（古いコードは、サーバーが再び拒否する）。
        // 押した「新しいコードを送信」（Alert の中）は消えるため、コードの入力欄へフォーカスを移す
        setStale(false)
        focusAfterCommit(() => focusIfIdle(codeRef.current, pressed))
        setError({ id: nextErrorId(), kind: "network", title: t("確認コードを送信できたかを確認できませんでした"), description: t("通信の状態を確かめてください。コードが届いていない場合は、もう一度送信してください。") })
      }
    )
  }

  return (
    <AuthLayout
      variant={layout}
      logo={logo}
      aside={aside}
      title={t("確認コードを入力")}
      description={
        t(<>
          <span id={descriptionId}>
            <span className="font-medium text-foreground [word-break:break-all]">{t(email)}</span>{t(" がアカウントに登録されている場合は、確認コードを送信しました。メールに記載されたコードを入力してください。")}</span>
        </>)
      }
      footer={
        <Button type="button" variant="link" size="sm" className={linkButton} onClick={onChangeEmail} data-testid={`${testId}-change-email`}>{t("メールアドレスを変更")}</Button>
      }
      data-testid={testId}
      data-step="code"
    >
      <div className="flex flex-col gap-6">
        <AuthStatus data-testid={`${testId}-status`}>{t(statusText)}</AuthStatus>
        <AuthFormError error={localizeAuthError(error ? { ...error, action: stale ? resendButton() : undefined } : null, t)} data-testid={`${testId}-error`} />
        <form noValidate onSubmit={submit} className="flex flex-col gap-6">
          <Field invalid={!!fieldError || error?.kind === "invalid-credentials"}>
            <FieldLabel>{t("確認コード")}</FieldLabel>
            <VerificationCodeInput
              ref={codeRef}
              name="one-time-code"
              format={format}
              fullWidth={policy.fullWidth ?? "keep"}
              value={code}
              onValueChange={(v) => {
                setCode(v)
                if (fieldError && v) setFieldError(null)
              }}
              disabled={stale}
              // 段階を移った直後にフォーカスがこの欄へ移るため、送信先の説明と形式を、入力欄の説明として読み上げる
              aria-describedby={`${descriptionId} ${hintId}`}
              data-testid={`${testId}-code`}
            />
            <p id={hintId} className="text-ui text-muted-foreground">
              {t(codeFormatText(policy, locale))}{locale === "en" ? " " : ""}{t("コードには有効期限があり、1 回だけ使えます。")}</p>
            {t(fieldError && <FieldError>{t(fieldError)}</FieldError>)}
          </Field>
          <Button type="submit" className="w-full" loading={isPending("verify")} disabled={stale || isPending("send")} focusableWhenDisabled={isPending("send")} data-testid={`${testId}-verify`}>{t("確認する")}</Button>
        </form>
        {t(!stale && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {t(resendButton("コードを再送信"))}
            <span id={`${testId}-resend-wait`} className="text-ui text-muted-foreground" data-testid={`${testId}-resend-wait`}>
              {t(resendLeft > 0 ? `${formatWait(resendLeft)}後に再送信できます` : "")}
            </span>
          </div>
        ))}
        {t(stale && (
          <span id={`${testId}-resend-wait`} className="text-ui text-muted-foreground empty:hidden" data-testid={`${testId}-resend-wait`}>
            {t(resendLeft > 0 ? `${formatWait(resendLeft)}後に送信できます` : "")}
          </span>
        ))}
        {t(notice)}
      </div>
    </AuthLayout>
  )
}

function PasswordStep({
  locale,
  logo,
  layout = "minimal",
  aside,
  notice,
  passwordRequirements,
  onResetPassword,
  onCompleted,
  onBackToSignIn,
  email,
  ticket,
  onRestart,
  testId = "recovery",
}: AccountRecoveryPageProps & { email: string; ticket: string; onRestart: () => void }) {
  const t = usePageText()
  const [password, setPassword] = React.useState("")
  const [passwordError, setPasswordError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<AuthFormErrorValue | null>(null)
  // 再設定の結果が不明（応答が届かなかった）。成功と示さない。値は、送るたびに変わる番号（同じ失敗を繰り返したときも読み上げ直す）
  const [unknown, setUnknown] = React.useState<number | null>(null)
  const [expired, setExpired] = React.useState(false)
  const { run, isPending, anyPending } = useAuthRequest("recovery-reset")
  const passwordRef = React.useRef<HTMLInputElement>(null)
  const restartRef = React.useRef<HTMLButtonElement>(null)

  // 手続きの期限が切れた：再設定のボタンは無効になり、フォーカスが body に落ちる。「最初からやり直す」へ移す
  React.useEffect(() => {
    if (expired) focusIfIdle(restartRef.current)
  }, [expired])

  React.useEffect(() => {
    focusIfIdle(passwordRef.current)
  }, [])

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (anyPending || expired) return
    const check = checkPasswordInput(password, { purpose: "new", requirements: passwordRequirements })
    const message = check.ok ? null : check.reason === "empty" ? t("新しいパスワードを入力してください") : t("パスワードの要件を満たしていません")
    setPasswordError(message)
    if (message) {
      passwordRef.current?.focus()
      return
    }
    run(
      "reset",
      (signal) => onResetPassword({ ticket, password }, { signal }),
      (outcome) => {
        if (outcome.status === "reset") {
          setPassword("")
          onCompleted(email)
        } else if (outcome.status === "invalid") {
          setPasswordError(t("パスワードの要件を満たしていません"))
          passwordRef.current?.focus()
        } else if (outcome.status === "expired") {
          setExpired(true)
          setPassword("")
          setError({
            id: nextErrorId(),
            kind: "expired",
            title: unknown !== null ? t("この再設定の手続きは、すでに使われたか、有効期限が切れています") : t("再設定の手続きの有効期限が切れました"),
            description: unknown !== null ? t("前の送信でパスワードが変更されている可能性があります。新しいパスワードでログインするか、もう一度再設定してください。") : t("もう一度、確認コードの送信からやり直してください。"),
          })
        } else setError({ id: nextErrorId(), kind: "service-unavailable", title: t("パスワードの再設定のサービスで障害が発生しています") })
        setUnknown(null)
      },
      () => {
        setError(null)
        setUnknown(nextErrorId())
      }
    )
  }

  return (
    <AuthLayout variant={layout} logo={logo} aside={aside} title={t("新しいパスワードを設定")} data-testid={testId} data-step="password">
      <div className="flex flex-col gap-6">
        <AuthFormError
          error={localizeAuthError(error ? { ...error, action: expired ? <Button ref={restartRef} type="button" variant="outline" size="sm" onClick={onRestart} data-testid={`${testId}-restart`}>{t("最初からやり直す")}</Button> : undefined } : null, t)}
          data-testid={`${testId}-error`}
        />
        {t(unknown !== null && (
          <Alert key={unknown} variant="warning" role="alert" data-testid={`${testId}-unknown`}>
            <AlertTitle>{t("パスワードを変更できたかを確認できませんでした")}</AlertTitle>
            <AlertDescription>{t("通信が途中で切れました。新しいパスワードでログインしてみてください。ログインできない場合は、同じ内容でもう一度送信できます。")}</AlertDescription>
            <AlertAction>
              <Button type="button" variant="outline" size="sm" onClick={() => onBackToSignIn(email)} data-testid={`${testId}-unknown-sign-in`}>{t("ログインの画面へ")}</Button>
            </AlertAction>
          </Alert>
        ))}
        <form noValidate onSubmit={submit} className="flex flex-col gap-6">
          <FieldGroup>
            {/* 対象のアカウント（パスワードマネージャーが、どのアカウントのパスワードかを判断できる） */}
            <Field>
              <FieldLabel>{t("メールアドレス")}</FieldLabel>
              <Input type="email" name="username" autoComplete="username" value={email} readOnly data-testid={`${testId}-username`} />
            </Field>
            <NewPasswordField
              label={t(locale === "en" ? "New password" : "新しいパスワード")}
              value={password}
              onValueChange={(v) => {
                setPassword(v)
                if (passwordError && checkPasswordInput(v, { purpose: "new", requirements: passwordRequirements }).ok) setPasswordError(null)
              }}
              requirements={passwordRequirements}
              error={passwordError}
              inputRef={passwordRef}
              testId={`${testId}-password`}
            />
          </FieldGroup>
          <Button type="submit" className="w-full" loading={isPending("reset")} disabled={expired} data-testid={`${testId}-reset`}>{t("パスワードを再設定")}</Button>
        </form>
        {t(notice)}
      </div>
    </AuthLayout>
  )
}
