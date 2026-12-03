"use client"

import { PageLocaleBoundary, usePageLocale, usePageText } from "./page-locale"

import * as React from "react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldError, FieldGroup, FieldItem, FieldLabel } from "@/components/ui/field"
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
  type CodePolicy,
  type ResendOutcome,
  emailErrorOf,
  focusIfIdle,
  formatWait,
  linkButton,
  localizeAuthError,
  NewPasswordField,
  nextErrorId,
  runToEnd,
  SignedInNotice,
  useLatest,
  useAuthRequest,
  useBlurAnnouncer,
  useFocusAfterCommit,
  useSecondsUntil,
} from "./auth-page-parts"

// Flow Design Pages / Sign Up（Authentication & Onboarding）
// アカウントを作成する。招待のリンクから開いた場合は、招待された組織に参加する（組織の作成を求めない）。
// 定義は docs/web/pages/sign-up.md を参照。
//
// この Page が守ること
// - 画面は Minimal Shell の中央、最大 400px。利用の開始に必要な情報（氏名、メールアドレス、パスワード、利用規約への同意）だけを尋ねる。
// - 新しいパスワードの要件（製品の方針）を、入力の前から示す。確認のための再入力の欄は置かない。
// - 利用規約への同意（必須）と、お知らせの受け取り（任意。初期は未選択）を分ける。
// - 登録済みのメールアドレスでも、未登録の場合と同じ画面と文にする（アカウントの有無を示さない）。
// - メールの確認：送信できた場合だけ「送信しました」と示す。有効期限、再送信（間隔はサーバーが決める）、メールアドレスの変更を示す。
// - 招待：メールアドレスを固定し、参加する組織とロールを示す。招待が使えない場合は、理由と、次にできることを示す。
//   ログイン済みの利用者には、参加の操作を示す。参加の結果が不明な場合は、確認するまで参加の操作を繰り返させない。
//
// この Page が持たないもの（製品の責務）
// - 登録、メールの送信、確認コードの照合、招待の検証、試行回数の制限、アカウントの列挙の対策。
// - 利用規約の文面とリンク、パスワードの方針（passwordRequirements）。登録の後の移動先（組織の作成か、利用画面か）。

export type SignUpInvitation =
  | { status: "loading" }
  | { status: "valid"; email: string; workspaceName: string; roleName: string }
  | { status: "invalid"; reason: InvitationProblem }
  /** 招待の内容を取得できなかった（通信の失敗、障害） */
  | { status: "error" }

/** 招待が使えない理由。email-mismatch：招待のメールアドレスでは登録できない（同じメールアドレスのアカウントがある） */
export type InvitationProblem = "expired" | "revoked" | "accepted" | "not-found" | "email-mismatch"

export type SignUpInput = { name: string; email: string; password: string; acceptTerms: boolean; marketingOptIn: boolean }

export type SignUpOutcome =
  /** 確認コードを送信した（登録済みのメールアドレスでも同じ応答にする） */
  | { status: "verification-sent"; email: string; expiresAt: number }
  /** 招待から登録し、招待された組織に参加した */
  | { status: "signed-in" }
  | { status: "invalid"; fieldErrors: Partial<Record<"name" | "email" | "password" | "acceptTerms", string>> }
  | { status: "invitation-invalid"; reason: InvitationProblem }
  | { status: "service-unavailable" }

export type VerifyEmailOutcome =
  | { status: "signed-in" }
  | { status: "invalid-code"; attemptsLeft: number }
  | { status: "expired" }
  | { status: "rate-limited"; retryAt: number }
  | { status: "service-unavailable" }

/** ログイン済みの利用者の、招待の参加の結果 */
export type AcceptInvitationOutcome = { status: "joined" } | { status: "rejected"; reason: InvitationProblem | "already-member" }

/** 参加の結果が不明な場合の照会の結果。not-applied：処理されていない（同じ要求を、もう一度送れる）。rejected：拒否されていた（理由） */
export type AcceptConfirmation = { state: "applied" } | { state: "not-applied" } | { state: "rejected"; reason: InvitationProblem | "already-member" }

export type SignUpPageProps = {
  locale?: "ja" | "en"
  logo: React.ReactNode
  layout?: AuthLayoutVariant
  aside?: React.ReactNode
  /** フォームの下に置く案内（デモの環境の案内など） */
  notice?: React.ReactNode
  /** 新しいパスワードの要件（製品の方針）。サーバーでも同じ方針を確かめる */
  passwordRequirements: readonly PasswordRequirement[]
  /** 利用規約への同意の文（リンクを含めてよい）。必須 */
  termsLabel: React.ReactNode
  /** お知らせの受け取りの文。省略すると、この項目を置かない */
  marketingLabel?: React.ReactNode
  /** 招待のリンクから開いた場合の招待の内容。null は招待なし */
  invitation?: SignUpInvitation | null
  onRetryInvitation?: () => void
  /** 招待を使わずに、新しいアカウントを作成する（使えない招待の表示から） */
  onSignUpWithoutInvitation?: () => void
  /** 確認コードの入力から始める（ログインの画面から、登録の途中のアカウントに戻った場合）。値はメモリから渡す */
  resumeVerification?: { email: string } | null
  /** ログイン済みの利用者（この画面の操作によらないログイン） */
  signedInAccount?: { name: string; email: string } | null
  onContinue?: () => void
  onSignOut?: () => Promise<unknown> | void
  onSignUp: (input: SignUpInput, context: { signal: AbortSignal }) => Promise<SignUpOutcome>
  onVerifyEmail: (input: { email: string; code: string }, context: { signal: AbortSignal }) => Promise<VerifyEmailOutcome>
  onResendVerification: (input: { email: string }, context: { signal: AbortSignal }) => Promise<ResendOutcome>
  /**
   * ログイン済みの利用者が、招待された組織に参加する。例外は、結果が不明として扱う。
   * 結果が不明の後の照会（onConfirmAcceptance）と組で渡す（片方だけでは、参加の操作を示さない）
   */
  onAcceptInvitation?: (context: { signal: AbortSignal }) => Promise<AcceptInvitationOutcome>
  /** 参加の結果が不明な場合に、同じ要求の結果を照会する（再送信しない） */
  onConfirmAcceptance?: (context: { signal: AbortSignal }) => Promise<AcceptConfirmation>
  /** 登録または参加が完了した。invited：招待された組織に参加した。verified：メールアドレスを確かめ、アカウントを作成した */
  onAuthenticated: (kind: "invited" | "verified") => void
  onSignIn?: () => void
  verificationCode?: CodePolicy
  now?: number
  testId?: string
}

type Step = { kind: "form" } | { kind: "verify"; email: string; expiresAt: number | null; sentAt: number | null }

type Fields = { name: string; email: string; password: string; acceptTerms: boolean; marketingOptIn: boolean }
type FieldErrors = Partial<Record<keyof Fields, string>>

const invitationCopy: Record<InvitationProblem, { title: string; description: string }> = {
  expired: { title: "招待の有効期限が切れています", description: "招待した人に、もう一度招待するよう依頼してください。" },
  revoked: { title: "この招待は取り消されています", description: "参加が必要な場合は、組織の管理者に問い合わせてください。" },
  accepted: { title: "この招待は、すでに使われています", description: "アカウントをお持ちの場合は、ログインしてください。" },
  "not-found": { title: "招待のリンクが正しくありません", description: "届いたメールのリンクを、もう一度開いてください。" },
  "email-mismatch": { title: "このメールアドレスのアカウントがすでにあります", description: "ログインしてから、招待のリンクをもう一度開くと、組織に参加できます。" },
}

/** ログイン済みの利用者の参加が拒否された理由（ログインを促す文にしない） */
const acceptCopy: Record<InvitationProblem | "already-member", { title: string; description: string }> = {
  "already-member": { title: "すでに、この組織に所属しています", description: "続けると、組織を利用できます。" },
  accepted: { title: "この招待は、すでに使われています", description: "参加済みの場合は、続けると組織を利用できます。" },
  expired: invitationCopy.expired,
  revoked: invitationCopy.revoked,
  "not-found": { title: "この招待は見つかりませんでした", description: "届いたメールのリンクを、もう一度開いてください。" },
  "email-mismatch": { title: "この招待は、別のメールアドレスあてです", description: "招待されたメールアドレスのアカウントでログインしてください。" },
}

export function SignUpPage(props: SignUpPageProps) {
  return <PageLocaleBoundary locale={props.locale}><SignUpContent {...props} /></PageLocaleBoundary>
}

function SignUpContent(props: SignUpPageProps) {
  const t = usePageText()
  const { resumeVerification } = props
  const [step, setStep] = React.useState<Step>(() => (resumeVerification ? { kind: "verify", email: resumeVerification.email, expiresAt: null, sentAt: null } : { kind: "form" }))
  const [values, setValues] = React.useState<Fields>({ name: "", email: resumeVerification?.email ?? "", password: "", acceptTerms: false, marketingOptIn: false })
  // 確認コードの入力から戻った：押したボタンが消えるため、メールアドレスの欄へフォーカスを移す
  const [returned, setReturned] = React.useState(false)
  const content =
    step.kind === "verify" ? (
      <VerifyStep
        {...props}
        email={step.email}
        expiresAt={step.expiresAt}
        sentAt={step.sentAt}
        onChangeEmail={() => {
          // 確認の途中で離れる：パスワードは残さない（メモリに必要以上に持たない）
          setValues((v) => ({ ...v, email: step.email, password: "" }))
          setReturned(true)
          setStep({ kind: "form" })
        }}
      />
    ) : (
      <FormStep {...props} values={values} setValues={setValues} returned={returned} onSent={(email, expiresAt, sentAt) => setStep({ kind: "verify", email, expiresAt, sentAt })} />
    )
  return <MinimalShell skipLinkLabel={props.locale === "en" ? "Skip to main content" : undefined}>{t(content)}</MinimalShell>
}

function FormStep({
  locale,
  logo,
  layout = "minimal",
  aside,
  notice,
  passwordRequirements,
  termsLabel,
  marketingLabel,
  invitation = null,
  onRetryInvitation,
  onSignUpWithoutInvitation,
  signedInAccount,
  onContinue,
  onSignOut,
  onSignUp,
  onAcceptInvitation,
  onConfirmAcceptance,
  onAuthenticated,
  onSignIn,
  now,
  values,
  setValues,
  returned,
  onSent,
  testId = "sign-up",
}: SignUpPageProps & {
  values: Fields
  setValues: React.Dispatch<React.SetStateAction<Fields>>
  returned: boolean
  onSent: (email: string, expiresAt: number, sentAt: number | null) => void
}) {
  const t = usePageText()
  const [errors, setErrors] = React.useState<FieldErrors>({})
  const [error, setError] = React.useState<AuthFormErrorValue | null>(null)
  const [problem, setProblem] = React.useState<InvitationProblem | null>(null)
  const [done, setDone] = React.useState(false)
  const [signingOut, setSigningOut] = React.useState(false)
  const { run, isPending, anyPending } = useAuthRequest("sign-up")
  // 応答を受け取った時点の時刻（送信した時点の描画の値ではなく）
  const nowRef = useLatest(now)
  const [announcer, announce] = useBlurAnnouncer()
  const refs = {
    name: React.useRef<HTMLInputElement>(null),
    email: React.useRef<HTMLInputElement>(null),
    password: React.useRef<HTMLInputElement>(null),
    acceptTerms: React.useRef<HTMLButtonElement>(null),
  }
  const invited = invitation?.status === "valid" ? invitation : null
  const email = invited ? invited.email : values.email
  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setValues((v) => ({ ...v, [key]: value }))

  React.useEffect(() => {
    if (returned) focusIfIdle(refs.email.current)
    // 表示した時点で 1 回だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 招待の内容を確かめている：フォームを表示しない（招待のメールアドレスを固定する前に入力させない）
  if (invitation?.status === "loading") {
    return (
      <AuthLayout variant={layout} logo={logo} aside={aside} title={t("アカウントを作成")} data-testid={testId} data-step="invitation-loading">
        <div aria-busy="true" className="min-h-40">
          <p className="text-ui text-muted-foreground">{t("招待の内容を確認しています")}</p>
        </div>
      </AuthLayout>
    )
  }
  if (invitation?.status === "error") {
    return (
      <AuthLayout variant={layout} logo={logo} aside={aside} title={t("アカウントを作成")} data-testid={testId} data-step="invitation-error">
        <Alert variant="destructive" data-testid={`${testId}-invitation-error`}>
          <AlertTitle>{t("招待の内容を確認できませんでした")}</AlertTitle>
          <AlertDescription>{t("通信の状態を確かめて、もう一度お試しください。")}</AlertDescription>
          {t(onRetryInvitation && (
            <AlertAction>
              <Button type="button" variant="outline" size="sm" onClick={onRetryInvitation}>{t("もう一度確認")}</Button>
            </AlertAction>
          ))}
        </Alert>
      </AuthLayout>
    )
  }
  const invalidReason = invitation?.status === "invalid" ? invitation.reason : problem
  if (invitation && invalidReason) {
    const copy = invitationCopy[invalidReason]
    return (
      <AuthLayout variant={layout} logo={logo} aside={aside} title={t("この招待は使えません")} data-testid={testId} data-step="invitation-invalid" data-reason={invalidReason}>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-1" role="alert">
            <p className="text-body font-medium">{t(copy.title)}</p>
            <p className="text-ui text-muted-foreground">{t(copy.description)}</p>
          </div>
          <div className="flex flex-col gap-3">
            {t(onSignIn && (
              <Button type="button" className="w-full" onClick={onSignIn} data-testid={`${testId}-to-sign-in`}>{t("ログイン")}</Button>
            ))}
            {t(onSignUpWithoutInvitation && invalidReason !== "email-mismatch" && (
              <Button type="button" variant="outline" className="w-full" onClick={onSignUpWithoutInvitation} data-testid={`${testId}-without-invitation`}>{t("招待なしでアカウントを作成")}</Button>
            ))}
          </div>
          {t(notice)}
        </div>
      </AuthLayout>
    )
  }

  // ログイン済みの利用者が、招待のリンクを開いた：参加の操作を示す（新しいアカウントを作らない）
  // 登録の応答を待っている間（登録の直後のセッションの知らせを含む）は、参加の画面に切り替えない
  if (signedInAccount && invited && !done && !anyPending && onAcceptInvitation && onConfirmAcceptance && onSignOut) {
    return (
      <AcceptInvitation
        // 利用者ごとに、参加の状態と要求のスコープを作り直す（前の利用者の結果を表示しない）
        key={signedInAccount.email}
        logo={logo}
        layout={layout}
        aside={aside}
        invitation={invited}
        account={signedInAccount}
        onAccept={onAcceptInvitation}
        onConfirm={onConfirmAcceptance}
        onSignOut={onSignOut}
        onContinue={onContinue}
        onJoined={() => {
          setDone(true)
          onAuthenticated("invited")
        }}
        testId={`${testId}-accept`}
      />
    )
  }
  if (signedInAccount && !invited && !done && !anyPending && onContinue && onSignOut) {
    return (
      <AuthLayout variant={layout} logo={logo} aside={aside} title={t("アカウントを作成")} data-testid={testId} data-step="signed-in">
        <SignedInNotice
          account={signedInAccount}
          continueLabel={t(locale === "en" ? "Continue" : undefined)}
          onContinue={onContinue}
          pending={signingOut}
          onSignOut={() => {
            if (signingOut) return
            setSigningOut(true)
            runToEnd(onSignOut, () => setSigningOut(false))
          }}
          testId={`${testId}-signed-in`}
        />
      </AuthLayout>
    )
  }

  const validate = (): FieldErrors => {
    const next: FieldErrors = {}
    if (!values.name.trim()) next.name = t("氏名を入力してください")
    const emailMessage = invited ? null : emailErrorOf(values.email)
    if (emailMessage) next.email = emailMessage
    const password = checkPasswordInput(values.password, { purpose: "new", requirements: passwordRequirements })
    if (!password.ok) next.password = password.reason === "empty" ? t("パスワードを入力してください") : t("パスワードの要件を満たしていません")
    if (!values.acceptTerms) next.acceptTerms = t("アカウントを作成するには、利用規約への同意が必要です")
    return next
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (anyPending) return
    const found = validate()
    setErrors(found)
    const first = (["name", "email", "password", "acceptTerms"] as const).find((k) => found[k])
    if (first) {
      refs[first].current?.focus()
      return
    }
    const input: SignUpInput = { name: values.name.trim(), email: email.trim(), password: values.password, acceptTerms: values.acceptTerms, marketingOptIn: values.marketingOptIn }
    run(
      "sign-up",
      (signal) => onSignUp(input, { signal }),
      (outcome) => {
        switch (outcome.status) {
          case "verification-sent":
            setError(null)
            setValues((v) => ({ ...v, password: "" }))
            onSent(outcome.email, outcome.expiresAt, nowRef.current ?? Date.now())
            return
          case "signed-in":
            setValues((v) => ({ ...v, password: "" }))
            setDone(true)
            onAuthenticated("invited")
            return
          case "invalid": {
            setErrors(outcome.fieldErrors)
            const firstServer = (["name", "email", "password", "acceptTerms"] as const).find((k) => outcome.fieldErrors[k])
            if (firstServer) refs[firstServer].current?.focus()
            return
          }
          case "invitation-invalid":
            setProblem(outcome.reason)
            return
          case "service-unavailable":
            setError({ id: nextErrorId(), kind: "service-unavailable", title: t("登録のサービスで障害が発生しています") })
        }
      },
      () => setError({ id: nextErrorId(), kind: "network", description: t("通信の状態を確かめて、もう一度お試しください。確認のメールは、送信できた場合だけ届きます。") })
    )
  }

  return (
    <AuthLayout
      variant={layout}
      logo={logo}
      aside={aside}
      title={t(invited ? `${invited.workspaceName}に参加` : "アカウントを作成")}
      description={t(invited ? `${invited.roleName}として招待されています。アカウントを作成すると、組織に参加します。` : undefined)}
      footer={
        onSignIn ? (
          <p className="flex flex-wrap items-center justify-center gap-x-2 text-muted-foreground">{t("アカウントをお持ちの場合")}<Button type="button" variant="link" size="sm" className="min-h-10" onClick={onSignIn} data-testid={`${testId}-sign-in`}>{t("ログイン")}</Button>
          </p>
        ) : undefined
      }
      data-testid={testId}
      data-step="form"
      data-invited={invited ? "yes" : "no"}
    >
      <div className="flex flex-col gap-6">
        <AuthFormError error={localizeAuthError(error, t)} data-testid={`${testId}-error`} />
        {t(announcer)}
        <form noValidate onSubmit={submit} className="flex flex-col gap-6" data-testid={`${testId}-form`}>
          <FieldGroup>
            <Field invalid={!!errors.name}>
              <FieldLabel>{t("氏名")}</FieldLabel>
              <Input
                ref={refs.name}
                name="name"
                autoComplete="name"
                required
                value={values.name}
                onChange={(e) => {
                  set("name", e.target.value)
                  if (errors.name && e.target.value.trim()) setErrors((x) => ({ ...x, name: undefined }))
                }}
                data-testid={`${testId}-name`}
              />
              {t(errors.name && <FieldError>{t(errors.name)}</FieldError>)}
            </Field>
            <EmailField
              label={t(locale === "en" ? "Email address" : undefined)}
              value={email}
              onValueChange={(v) => set("email", v)}
              error={errors.email ?? null}
              onErrorChange={(e) => setErrors((x) => ({ ...x, email: e ?? undefined }))}
              announce={announce}
              readOnly={!!invited}
              description={t(invited ? "招待されたメールアドレスです。" : undefined)}
              inputRef={refs.email}
              testId={`${testId}-email`}
            />
            <NewPasswordField
              label={t(locale === "en" ? "Password" : undefined)}
              value={values.password}
              onValueChange={(v) => {
                set("password", v)
                if (errors.password && checkPasswordInput(v, { purpose: "new", requirements: passwordRequirements }).ok) setErrors((x) => ({ ...x, password: undefined }))
              }}
              requirements={passwordRequirements}
              error={errors.password ?? null}
              inputRef={refs.password}
              testId={`${testId}-password`}
            />
            {/* 同意の 2 項目は、1 つのまとまりとして近くに置く（必須の同意と、任意の受け取りは別の項目） */}
            <div className="flex flex-col gap-3">
              <Field invalid={!!errors.acceptTerms}>
                <FieldItem>
                  <Checkbox
                    ref={refs.acceptTerms}
                    name="accept-terms"
                    checked={values.acceptTerms}
                    onCheckedChange={(checked) => {
                      set("acceptTerms", checked === true)
                      if (checked === true) setErrors((x) => ({ ...x, acceptTerms: undefined }))
                    }}
                    data-testid={`${testId}-terms`}
                  />
                  <FieldLabel>{t(termsLabel)}</FieldLabel>
                </FieldItem>
                {t(errors.acceptTerms && <FieldError>{t(errors.acceptTerms)}</FieldError>)}
              </Field>
              {t(marketingLabel && (
                <Field>
                  <FieldItem>
                    <Checkbox name="marketing" checked={values.marketingOptIn} onCheckedChange={(checked) => set("marketingOptIn", checked === true)} data-testid={`${testId}-marketing`} />
                    <FieldLabel>{t(marketingLabel)}</FieldLabel>
                  </FieldItem>
                </Field>
              ))}
            </div>
          </FieldGroup>
          <Button type="submit" className="w-full" loading={isPending("sign-up")} data-testid={`${testId}-submit`}>
            {t(invited ? "アカウントを作成して参加" : "アカウントを作成")}
          </Button>
        </form>
        {t(notice)}
      </div>
    </AuthLayout>
  )
}

function VerifyStep({
  logo,
  layout = "minimal",
  aside,
  notice,
  onVerifyEmail,
  onResendVerification,
  onAuthenticated,
  verificationCode = defaultCodePolicy,
  now,
  email,
  expiresAt: initialExpiresAt,
  sentAt: initialSentAt,
  onChangeEmail,
  testId = "sign-up",
}: SignUpPageProps & { email: string; expiresAt: number | null; sentAt: number | null; onChangeEmail: () => void }) {
  const t = usePageText()
  const locale = usePageLocale()
  const [expiresAt, setExpiresAt] = React.useState(initialExpiresAt)
  // この画面で送った時刻。null は、この画面では送っていない（ログインの画面から、確認の途中の登録に戻った）
  const [sentAt, setSentAt] = React.useState(initialSentAt)
  const descriptionId = `${testId}-verify-description`
  const verifyNowRef = useLatest(now)
  const [issue, setIssue] = React.useState(0)
  const [code, setCode] = React.useState("")
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<AuthFormErrorValue | null>(null)
  const [statusText, setStatusText] = React.useState("")
  const [resendAt, setResendAt] = React.useState<number | null>(null)
  const [verified, setVerified] = React.useState(false)
  // このコードでは続けられない（入力の上限）：入力を止め、再送信だけを示す
  const [stale, setStale] = React.useState(false)
  const resendRef = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => {
    if (stale) focusIfIdle(resendRef.current)
  }, [stale])
  const resendLeft = useSecondsUntil(resendAt, now)
  // 照合と再送信は、同時に実行しない（再送信で世代が進むと、照合の成功の応答を捨ててしまうため）
  const { run, isPending, anyPending } = useAuthRequest(`verify:${email}:${issue}`)
  const codeRef = React.useRef<HTMLInputElement>(null)
  const focusAfterCommit = useFocusAfterCommit()
  const format = verificationCode.format ?? "numeric"
  // 有効期限の長さ（送信した時点からの分）。送信の時刻がわからない場合（ログインの画面から戻った）は示さない
  const validMinutes = expiresAt !== null && sentAt !== null ? Math.round((expiresAt - sentAt) / 60_000) : null

  React.useEffect(() => {
    focusIfIdle(codeRef.current)
  }, [])

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (verified || stale || anyPending) return
    const message = codeErrorOf(code, verificationCode)
    setFieldError(message)
    if (message) {
      codeRef.current?.focus()
      return
    }
    run(
      "verify",
      (signal) => onVerifyEmail({ email, code }, { signal }),
      (outcome) => {
        if (outcome.status === "signed-in") {
          setVerified(true)
          setCode("")
          onAuthenticated("verified")
        } else if (outcome.status === "invalid-code") {
          if (outcome.attemptsLeft <= 0) {
            // 残りの回数がない：このコードでは続けられない。入力を止め、再送信へ
            setStale(true)
            setCode("")
            setError({ id: nextErrorId(), kind: "rate-limited", title: t("確認コードの入力の上限に達しました"), description: t("新しいコードを送信して、入力してください。") })
            return
          }
          setError({ id: nextErrorId(), kind: "invalid-credentials", title: t("確認コードが正しくありません"), description: t(`入力し直してください。あと ${outcome.attemptsLeft} 回入力できます。`) })
          codeRef.current?.select()
        } else if (outcome.status === "expired") {
          setCode("")
          setStale(true)
          setError({ id: nextErrorId(), kind: "expired", title: t("確認コードの有効期限が切れました"), description: t("新しいコードを送信して、入力してください。") })
        } else if (outcome.status === "rate-limited") {
          setCode("")
          setStale(true)
          setError({ id: nextErrorId(), kind: "rate-limited", title: t("確認コードの入力の上限に達しました"), description: t("新しいコードを送信して、入力してください。") })
        } else setError({ id: nextErrorId(), kind: "service-unavailable" })
      },
      () => setError({ id: nextErrorId(), kind: "network" })
    )
  }

  const resend = () => {
    if (anyPending) return
    const pressed = document.activeElement
    run(
      "send",
      (signal) => onResendVerification({ email }, { signal }),
      (outcome) => {
        if (outcome.status === "sent") {
          setIssue((n) => n + 1)
          setExpiresAt(outcome.expiresAt)
          setSentAt(verifyNowRef.current ?? Date.now())
          setStale(false)
          setCode("")
          setFieldError(null)
          setError(null)
          setResendAt(null)
          setStatusText(t("新しい確認コードを送信しました。前のコードは使えません。"))
          focusAfterCommit(() => focusIfIdle(codeRef.current, pressed))
        } else if (outcome.status === "too-soon") {
          setResendAt(outcome.retryAt)
        } else if (outcome.status === "expired") {
          setError({ id: nextErrorId(), kind: "expired", title: t("登録の手続きの有効期限が切れました"), description: t("メールアドレスを入力し直して、もう一度登録してください。") })
        } else setError({ id: nextErrorId(), kind: "service-unavailable" })
      },
      // 送信できなかった：送信済みと示さない。再送信の操作を残す
      // 応答が届かなかった：送信されたかはわからない（送信できなかったと断定しない。送信済みとも示さない）
      () => {
        // 送信されたかはわからない：届いたコードを入力できるように、止めた入力を戻す（古いコードは、サーバーが再び拒否する）
        setStale(false)
        setError({ id: nextErrorId(), kind: "network", title: t("メールを送信できたかを確認できませんでした"), description: t("通信の状態を確かめてください。メールが届いていない場合は、もう一度送信してください。") })
      }
    )
  }

  return (
    <AuthLayout
      variant={layout}
      logo={logo}
      aside={aside}
      title={t("メールアドレスを確認")}
      description={
        t(<>
          <span id={descriptionId}>
            {t(sentAt !== null ? (
              <>
                <span className="font-medium text-foreground [word-break:break-all]">{t(email)}</span>{t(" にメールを送信しました。メールの案内に従って、確認コードを入力してください。")}</>
            ) : (
              // この画面では送っていない：送信済みとは示さない
              <>
                <span className="font-medium text-foreground [word-break:break-all]">{t(email)}</span>{t(" に届いた確認コードを入力してください。届いていない場合や、期限が切れた場合は、コードを再送信してください。")}</>
            ))}
          </span>
        </>)
      }
      footer={
        <Button type="button" variant="link" size="sm" className={linkButton} onClick={onChangeEmail} data-testid={`${testId}-change-email`}>{t("メールアドレスを変更")}</Button>
      }
      data-testid={testId}
      data-step="verify"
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
              fullWidth={verificationCode.fullWidth ?? "keep"}
              value={code}
              onValueChange={(v) => {
                setCode(v)
                if (fieldError && v) setFieldError(null)
              }}
              aria-describedby={`${descriptionId} ${testId}-code-hint`}
              disabled={stale}
              data-testid={`${testId}-code`}
            />
            <p id={`${testId}-code-hint`} className="text-ui text-muted-foreground" data-testid={`${testId}-code-hint`}>
              {t(codeFormatText(verificationCode, locale))}{locale === "en" ? " " : ""}{t(validMinutes !== null && validMinutes > 0 ? `コードの有効期限は ${validMinutes} 分です。` : "")}
            </p>
            {t(fieldError && <FieldError>{t(fieldError)}</FieldError>)}
          </Field>
          <Button type="submit" className="w-full" loading={isPending("verify")} disabled={stale || isPending("send")} focusableWhenDisabled={isPending("send")} data-testid={`${testId}-verify`}>{t("確認して登録を完了")}</Button>
        </form>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button ref={resendRef} type="button" variant="outline" size="sm" loading={isPending("send")} disabled={resendLeft > 0 || isPending("verify")} focusableWhenDisabled onClick={resend} aria-describedby={`${testId}-resend-wait`} data-testid={`${testId}-resend`}>{t("コードを再送信")}</Button>
          <span id={`${testId}-resend-wait`} className="text-ui text-muted-foreground" data-testid={`${testId}-resend-wait`}>
            {t(resendLeft > 0 ? `${formatWait(resendLeft)}後に再送信できます` : "")}
          </span>
        </div>
        {t(notice)}
      </div>
    </AuthLayout>
  )
}

function AcceptInvitation({
  logo,
  layout,
  aside,
  invitation,
  account,
  onAccept,
  onConfirm,
  onSignOut,
  onContinue,
  onJoined,
  testId,
}: {
  logo: React.ReactNode
  layout: AuthLayoutVariant
  aside?: React.ReactNode
  invitation: { email: string; workspaceName: string; roleName: string }
  account: { name: string; email: string }
  onAccept: (context: { signal: AbortSignal }) => Promise<AcceptInvitationOutcome>
  onConfirm: (context: { signal: AbortSignal }) => Promise<AcceptConfirmation>
  onSignOut: () => Promise<unknown> | void
  /** すでに所属している、使用済みの招待：利用画面へ続ける */
  onContinue?: () => void
  onJoined: () => void
  testId: string
}) {
  const t = usePageText()
  const locale = usePageLocale()
  // n：同じ状態に戻った場合も、Alert を作り直して読み上げ直す（照会の失敗を繰り返した場合など）
  const [state, setState] = React.useState<{ kind: "idle" } | { kind: "rejected"; reason: InvitationProblem | "already-member"; n: number } | { kind: "unknown"; n: number } | { kind: "not-applied"; n: number }>({ kind: "idle" })
  const seq = React.useRef(0)
  const next = () => ++seq.current
  const continueRef = React.useRef<HTMLButtonElement>(null)
  const signOutRef = React.useRef<HTMLButtonElement>(null)
  const [announcer, announce] = useBlurAnnouncer()
  const submitRef = React.useRef<HTMLButtonElement>(null)
  const [signingOut, setSigningOut] = React.useState(false)
  // 参加の操作がなくなった（拒否された）：押したボタンが消えるため、次の操作へフォーカスを移す
  React.useEffect(() => {
    if (state.kind === "rejected") focusIfIdle(continueRef.current ?? signOutRef.current)
  }, [state])
  const { run, isPending, anyPending } = useAuthRequest(`accept-invitation:${account.email}`)
  const focusAfterCommit = useFocusAfterCommit()
  const matches = account.email.trim().toLowerCase() === invitation.email.trim().toLowerCase()

  const accept = () => {
    if (anyPending || signingOut || state.kind === "unknown") return
    // 前の結果の知らせを残さない（仮想カーソルで古い結果を読ませない）
    announce("")
    run(
      "accept",
      (signal) => onAccept({ signal }),
      (outcome) => {
        if (outcome.status === "joined") onJoined()
        else setState({ kind: "rejected", reason: outcome.reason, n: next() })
      },
      // 応答が届かなかった：参加したかわからない。確認するまで、参加の操作を繰り返させない
      () => setState({ kind: "unknown", n: next() })
    )
  }
  const confirm = () => {
    if (anyPending || signingOut) return
    const pressed = document.activeElement
    run(
      "confirm",
      (signal) => onConfirm({ signal }),
      (result) => {
        if (result.state === "applied") onJoined()
        else if (result.state === "not-applied") {
          setState({ kind: "not-applied", n: next() })
          announce(t("参加の処理は届いていませんでした。もう一度参加できます。"))
          // 押した「参加できたかを確認」は消える。次の操作（参加する）へ移す
          focusAfterCommit(() => focusIfIdle(submitRef.current, pressed))
        }
        else setState({ kind: "rejected", reason: result.reason, n: next() })
      },
      () => {
        // 照会にも失敗した：同じ表示のまま（押したボタンを作り直さない）、常に置いた領域で知らせる
        announce(t("参加できたかを確認できませんでした。通信の状態を確かめて、もう一度確認してください。"))
        setState((s) => (s.kind === "unknown" ? s : { kind: "unknown", n: next() }))
      }
    )
  }

  return (
    <AuthLayout variant={layout} logo={logo} aside={aside} title={t(`${invitation.workspaceName}に参加`)} data-testid={testId} data-state={state.kind}>
      <div className="flex flex-col gap-6">
        {t(announcer)}
        {t(locale === "en" ? (
          <p className="text-body [word-break:auto-phrase]" data-testid={!matches ? `${testId}-mismatch` : undefined}>
            {matches
              ? `You were invited as ${t(invitation.roleName)}. Continue as ${t(account.name)} (${account.email}).`
              : `This invitation is for ${invitation.email}. You are signed in as ${account.email}. Sign in with the invited account.`}
          </p>
        ) : matches ? (
          <p className="text-body [word-break:auto-phrase]">
            {t(invitation.roleName)}{t("として招待されています。")}<span className="font-medium">{t(account.name)}</span>
            <span className="text-muted-foreground">（<span className="[word-break:break-all]">{t(account.email)}</span>）</span>{t("で参加します。")}</p>
        ) : (
          <p className="text-body [word-break:auto-phrase]" data-testid={`${testId}-mismatch`}>{t("この招待は ")}<span className="font-medium [word-break:break-all]">{t(invitation.email)}</span>{t(" あてです。現在は ")}<span className="[word-break:break-all]">{t(account.email)}</span>{t(" でログインしています。招待されたメールアドレスのアカウントでログインしてください。")}</p>
        ))}
        {t(state.kind === "rejected" && (
          <Alert key={state.n} variant={state.reason === "already-member" || state.reason === "accepted" ? "default" : "destructive"} role="alert" data-testid={`${testId}-rejected`} data-reason={state.reason}>
            <AlertTitle>{t(acceptCopy[state.reason].title)}</AlertTitle>
            <AlertDescription>{t(acceptCopy[state.reason].description)}</AlertDescription>
          </Alert>
        ))}
        {t(state.kind === "unknown" && (
          <Alert key={state.n} variant="warning" role="alert" data-testid={`${testId}-unknown`}>
            <AlertTitle>{t("参加できたかを確認できませんでした")}</AlertTitle>
            <AlertDescription>{t("通信が途中で切れました。もう一度参加する前に、参加できたかを確かめます。")}</AlertDescription>
            <AlertAction>
              <Button type="button" variant="outline" size="sm" loading={isPending("confirm")} onClick={confirm} data-testid={`${testId}-confirm`}>{t("参加できたかを確認")}</Button>
            </AlertAction>
          </Alert>
        ))}
        {t(state.kind === "not-applied" && (
          <Alert data-testid={`${testId}-not-applied`}>
            <AlertTitle>{t("参加の処理は届いていませんでした")}</AlertTitle>
            <AlertDescription>{t("もう一度参加できます。")}</AlertDescription>
          </Alert>
        ))}
        <div className="flex flex-col gap-3">
          {t(matches && state.kind !== "rejected" && (
            <Button ref={submitRef} type="button" className="w-full" loading={isPending("accept")} disabled={state.kind === "unknown" || signingOut} focusableWhenDisabled onClick={accept} data-testid={`${testId}-submit`}>{t("参加する")}</Button>
          ))}
          {t(state.kind === "rejected" && (state.reason === "already-member" || state.reason === "accepted") && onContinue && (
            <Button ref={continueRef} type="button" className="w-full" onClick={onContinue} data-testid={`${testId}-continue`}>{t("続ける")}</Button>
          ))}
          <Button
            ref={signOutRef}
            type="button"
            variant="outline"
            className="w-full"
            disabled={anyPending}
            loading={signingOut}
            onClick={() => {
              if (signingOut) return
              setSigningOut(true)
              runToEnd(onSignOut, () => setSigningOut(false))
            }}
            data-testid={`${testId}-sign-out`}
          >{t("別のアカウントでログイン")}</Button>
        </div>
      </div>
    </AuthLayout>
  )
}
