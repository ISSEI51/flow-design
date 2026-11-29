"use client"

import * as React from "react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { MinimalShell } from "@/patterns/app-shell"
import { AuthFormError, AuthStatus, type AuthFormErrorValue } from "@/patterns/auth-feedback"
import { checkPasswordInput, checkVerificationCode, type PasswordRequirement } from "@/patterns/auth-flow"
import { AuthLayout, type AuthLayoutVariant } from "@/patterns/auth-layout"
import { VerificationCodeInput } from "@/patterns/verification-code-input"

import { EmailField, emailErrorOf, focusIfIdle, formatWait, linkButton, NewPasswordField, nextErrorId, useAuthRequest, useBlurAnnouncer, useSecondsUntil } from "./auth-page-parts"
import type { CodePolicy } from "./sign-in"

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
  const [step, setStep] = React.useState<Step>({ kind: "request" })
  const [email, setEmail] = React.useState(props.initialEmail ?? "")
  let content: React.ReactNode
  if (step.kind === "password") {
    content = <PasswordStep {...props} email={step.email} ticket={step.ticket} onRestart={() => setStep({ kind: "request" })} />
  } else if (step.kind === "code") {
    content = (
      <CodeStep
        {...props}
        email={step.email}
        initialResendAt={step.resendAt}
        onValid={(ticket) => setStep({ kind: "password", email: step.email, ticket })}
        onChangeEmail={() => setStep({ kind: "request" })}
      />
    )
  } else {
    content = <RequestStep {...props} email={email} setEmail={setEmail} onAccepted={(to, resendAt) => setStep({ kind: "code", email: to, resendAt })} />
  }
  return <MinimalShell>{content}</MinimalShell>
}

function RequestStep({
  logo,
  layout = "minimal",
  aside,
  notice,
  onRequest,
  onBackToSignIn,
  email,
  setEmail,
  onAccepted,
  testId = "recovery",
}: AccountRecoveryPageProps & { email: string; setEmail: (v: string) => void; onAccepted: (email: string, resendAt: number | null) => void }) {
  const [emailError, setEmailError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<AuthFormErrorValue | null>(null)
  const { run, isPending, anyPending } = useAuthRequest("recovery-request")
  const [announcer, announce] = useBlurAnnouncer()
  const emailRef = React.useRef<HTMLInputElement>(null)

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
        else setError({ id: nextErrorId(), kind: "service-unavailable", title: "パスワードの再設定のサービスで障害が発生しています" })
      },
      // 送信できたかわからない：送信済みと示さない。送信の操作を残す
      () => setError({ id: nextErrorId(), kind: "network", title: "確認コードを送信できませんでした", description: "通信の状態を確かめて、もう一度送信してください。" })
    )
  }

  return (
    <AuthLayout
      variant={layout}
      logo={logo}
      aside={aside}
      title="パスワードを再設定"
      description="登録したメールアドレスを入力してください。パスワードを再設定するための確認コードを送信します。"
      footer={
        <Button type="button" variant="link" size="sm" className={linkButton} onClick={() => onBackToSignIn(email.trim())} data-testid={`${testId}-back`}>
          ログインに戻る
        </Button>
      }
      data-testid={testId}
      data-step="request"
    >
      <div className="flex flex-col gap-6">
        <AuthFormError error={error} data-testid={`${testId}-error`} />
        {announcer}
        <form noValidate onSubmit={submit} className="flex flex-col gap-6">
          <EmailField
            value={email}
            onValueChange={setEmail}
            error={emailError}
            onErrorChange={setEmailError}
            announce={announce}
            autoComplete="email"
            inputRef={emailRef}
            testId={`${testId}-email`}
          />
          <Button type="submit" className="w-full" loading={isPending("request")} data-testid={`${testId}-submit`}>
            確認コードを送信
          </Button>
        </form>
        {notice}
      </div>
    </AuthLayout>
  )
}

function CodeStep({
  logo,
  layout = "minimal",
  aside,
  notice,
  code: policy = { length: 6, format: "numeric", fullWidth: "convert" },
  onRequest,
  onVerifyCode,
  now,
  email,
  initialResendAt,
  onValid,
  onChangeEmail,
  testId = "recovery",
}: AccountRecoveryPageProps & { email: string; initialResendAt: number | null; onValid: (ticket: string) => void; onChangeEmail: () => void }) {
  const [issue, setIssue] = React.useState(0)
  const [code, setCode] = React.useState("")
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<AuthFormErrorValue | null>(null)
  // このコードでは続けられない（期限切れ、使用済み、上限）：新しいコードの送信だけを示す
  const [stale, setStale] = React.useState(false)
  const [statusText, setStatusText] = React.useState("")
  const [resendAt, setResendAt] = React.useState<number | null>(initialResendAt)
  const resendLeft = useSecondsUntil(resendAt, now)
  const { run, isPending } = useAuthRequest(`recovery:${email}:${issue}`)
  const codeRef = React.useRef<HTMLInputElement>(null)
  const format = policy.format ?? "numeric"

  React.useEffect(() => {
    focusIfIdle(codeRef.current)
  }, [])

  const resendButton = (label = "新しいコードを送信") => (
    <Button type="button" variant="outline" size="sm" loading={isPending("send")} disabled={resendLeft > 0} focusableWhenDisabled onClick={resend} aria-describedby={`${testId}-resend-wait`} data-testid={`${testId}-resend`}>
      {label}
    </Button>
  )

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (stale || isPending("verify")) return
    const check = checkVerificationCode(code, { format, length: policy.length })
    const message = check.ok
      ? null
      : check.reason === "empty"
        ? "確認コードを入力してください"
        : check.reason === "unexpected-character"
          ? "確認コードは数字だけで入力してください"
          : `確認コードは ${policy.length} 桁で入力してください（入力：${check.length} 桁）`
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
              setError({ id: nextErrorId(), kind: "invalid-credentials", title: "確認コードが正しくありません", description: `入力し直してください。あと ${outcome.attemptsLeft} 回入力できます。` })
              codeRef.current?.select()
            } else {
              setStale(true)
              setError({ id: nextErrorId(), kind: "rate-limited", title: "確認コードの入力の上限に達しました", description: "新しいコードを送信して、入力してください。" })
            }
            return
          case "expired":
            setStale(true)
            setCode("")
            setError({ id: nextErrorId(), kind: "expired", title: "確認コードの有効期限が切れました", description: "新しいコードを送信して、入力してください。" })
            return
          case "used":
            setStale(true)
            setCode("")
            setError({ id: nextErrorId(), kind: "expired", title: "この確認コードは、すでに使われています", description: "確認コードは 1 回だけ使えます。新しいコードを送信して、入力してください。" })
            return
          case "rate-limited":
            setStale(true)
            setCode("")
            setError({ id: nextErrorId(), kind: "rate-limited", title: "確認コードの入力の上限に達しました", description: "新しいコードを送信して、入力してください。" })
            return
          case "service-unavailable":
            setError({ id: nextErrorId(), kind: "service-unavailable", title: "パスワードの再設定のサービスで障害が発生しています" })
        }
      },
      () => setError({ id: nextErrorId(), kind: "network" })
    )
  }

  function resend() {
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
          setStatusText("新しい確認コードを送信しました。前のコードは使えません。")
          requestAnimationFrame(() => focusIfIdle(codeRef.current, pressed))
        } else if (outcome.status === "too-soon") setResendAt(outcome.retryAt)
        else setError({ id: nextErrorId(), kind: "service-unavailable", title: "パスワードの再設定のサービスで障害が発生しています" })
      },
      () => setError({ id: nextErrorId(), kind: "network", title: "確認コードを送信できませんでした", description: "通信の状態を確かめて、もう一度送信してください。" })
    )
  }

  return (
    <AuthLayout
      variant={layout}
      logo={logo}
      aside={aside}
      title="確認コードを入力"
      description={
        <>
          <span className="font-medium text-foreground [word-break:break-all]">{email}</span> がアカウントに登録されている場合は、確認コードを送信しました。メールに記載されたコードを入力してください。
        </>
      }
      footer={
        <Button type="button" variant="link" size="sm" className={linkButton} onClick={onChangeEmail} data-testid={`${testId}-change-email`}>
          メールアドレスを変更
        </Button>
      }
      data-testid={testId}
      data-step="code"
    >
      <div className="flex flex-col gap-6">
        <AuthStatus data-testid={`${testId}-status`}>{statusText}</AuthStatus>
        <AuthFormError error={error ? { ...error, action: stale ? resendButton() : undefined } : null} data-testid={`${testId}-error`} />
        <form noValidate onSubmit={submit} className="flex flex-col gap-6">
          <Field invalid={!!fieldError || error?.kind === "invalid-credentials"}>
            <FieldLabel>確認コード</FieldLabel>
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
              data-testid={`${testId}-code`}
            />
            <FieldDescription>{policy.length} 桁の数字です。コードには有効期限があり、1 回だけ使えます。</FieldDescription>
            {fieldError && <FieldError>{fieldError}</FieldError>}
          </Field>
          <Button type="submit" className="w-full" loading={isPending("verify")} disabled={stale} data-testid={`${testId}-verify`}>
            確認する
          </Button>
        </form>
        {!stale && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {resendButton("コードを再送信")}
            <span id={`${testId}-resend-wait`} className="text-ui text-muted-foreground" data-testid={`${testId}-resend-wait`}>
              {resendLeft > 0 ? `${formatWait(resendLeft)}後に再送信できます` : ""}
            </span>
          </div>
        )}
        {stale && (
          <span id={`${testId}-resend-wait`} className="text-ui text-muted-foreground empty:hidden" data-testid={`${testId}-resend-wait`}>
            {resendLeft > 0 ? `${formatWait(resendLeft)}後に送信できます` : ""}
          </span>
        )}
        {notice}
      </div>
    </AuthLayout>
  )
}

function PasswordStep({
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
  const [password, setPassword] = React.useState("")
  const [passwordError, setPasswordError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<AuthFormErrorValue | null>(null)
  // 再設定の結果が不明（応答が届かなかった）。成功と示さない
  const [unknown, setUnknown] = React.useState(false)
  const [expired, setExpired] = React.useState(false)
  const { run, isPending, anyPending } = useAuthRequest("recovery-reset")
  const passwordRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    focusIfIdle(passwordRef.current)
  }, [])

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (anyPending || expired) return
    const check = checkPasswordInput(password, { purpose: "new", requirements: passwordRequirements })
    const message = check.ok ? null : check.reason === "empty" ? "新しいパスワードを入力してください" : "パスワードの要件を満たしていません"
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
          setPasswordError("パスワードの要件を満たしていません")
          passwordRef.current?.focus()
        } else if (outcome.status === "expired") {
          setExpired(true)
          setPassword("")
          setError({
            id: nextErrorId(),
            kind: "expired",
            title: unknown ? "この再設定の手続きは、すでに使われたか、有効期限が切れています" : "再設定の手続きの有効期限が切れました",
            description: unknown ? "前の送信でパスワードが変更されている可能性があります。新しいパスワードでログインするか、もう一度再設定してください。" : "もう一度、確認コードの送信からやり直してください。",
          })
        } else setError({ id: nextErrorId(), kind: "service-unavailable", title: "パスワードの再設定のサービスで障害が発生しています" })
        setUnknown(false)
      },
      () => {
        setError(null)
        setUnknown(true)
      }
    )
  }

  return (
    <AuthLayout variant={layout} logo={logo} aside={aside} title="新しいパスワードを設定" data-testid={testId} data-step="password">
      <div className="flex flex-col gap-6">
        <AuthFormError
          error={error ? { ...error, action: expired ? <Button type="button" variant="outline" size="sm" onClick={onRestart} data-testid={`${testId}-restart`}>最初からやり直す</Button> : undefined } : null}
          data-testid={`${testId}-error`}
        />
        {unknown && (
          <Alert variant="warning" role="alert" data-testid={`${testId}-unknown`}>
            <AlertTitle>パスワードを変更できたかを確認できませんでした</AlertTitle>
            <AlertDescription>通信が途中で切れました。新しいパスワードでログインしてみてください。ログインできない場合は、同じ内容でもう一度送信できます。</AlertDescription>
            <AlertAction>
              <Button type="button" variant="outline" size="sm" onClick={() => onBackToSignIn(email)} data-testid={`${testId}-unknown-sign-in`}>
                ログインの画面へ
              </Button>
            </AlertAction>
          </Alert>
        )}
        <form noValidate onSubmit={submit} className="flex flex-col gap-6">
          <FieldGroup>
            {/* 対象のアカウント（パスワードマネージャーが、どのアカウントのパスワードかを判断できる） */}
            <Field>
              <FieldLabel>メールアドレス</FieldLabel>
              <Input type="email" name="username" autoComplete="username" value={email} readOnly data-testid={`${testId}-username`} />
            </Field>
            <NewPasswordField
              label="新しいパスワード"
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
          <Button type="submit" className="w-full" loading={isPending("reset")} disabled={expired} data-testid={`${testId}-reset`}>
            パスワードを再設定
          </Button>
        </form>
        {notice}
      </div>
    </AuthLayout>
  )
}
