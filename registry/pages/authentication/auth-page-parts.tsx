"use client"

import { usePageText } from "./page-locale"

import * as React from "react"
import { Check, Circle } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Field, FieldControl, FieldDescription, FieldError, FieldLabel, FieldLabelRow } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { authErrorCopy, type AuthFormErrorValue } from "@/patterns/auth-feedback"
import { checkEmailFormat, checkVerificationCode, evaluatePasswordRequirements, type PasswordRequirement, type VerificationCodeFormat } from "@/patterns/auth-flow"
import { PasswordInput } from "@/patterns/password-input"
import { useScopeGuard, type ScopeTicket } from "@/patterns/scope-guard"

// Flow Design Pages / Authentication & Onboarding の共通の部品。
// Sign In、Sign Up、Account Recovery、Initial Setup の Page が使う。定義は docs/web/pages/authentication-and-onboarding.md を参照。
// 製品にコピーする場合は、使う Page と一緒に、このファイルもコピーする。
//
// この部品が守ること
// - 要求の二重の実行を、ref の Ticket で同期的に防ぐ（Enter の連打、Loading 中の押下）。
// - スコープ（多要素認証の確認の ID と、送ったコードの世代など）が変わった後の応答と、アンマウントの後の応答を反映しない。
//   AbortSignal に従わない応答も、Ticket で照合して捨てる（Patterns の useScopeGuard）。
// - パスワードと確認コードは、呼び出し側の state（メモリ）だけに置く。この部品は値を保存しない。
//
// この部品が持たないもの（製品の責務）
// - 認証の処理、時刻の基準（now を渡さない場合は、端末の時刻を使う）、文言の翻訳。

/** Supply the existing AuthFormError copy as explicit Page props for English rendering. */
export function localizeAuthError(error: AuthFormErrorValue | null, t: <T>(value: T) => T): AuthFormErrorValue | null {
  if (!error) return null
  const defaults = error.kind === "invalid-input" ? null : authErrorCopy[error.kind]
  return {
    ...error,
    title: t(error.title ?? defaults?.title),
    description: t(error.description ?? defaults?.description),
  }
}

/** 確認コードの仕様（製品が指定する）。既定は 6 桁の数字。全角の数字を半角と同じ意味にするかは製品が決める */
export type CodePolicy = { length: number; format?: VerificationCodeFormat; fullWidth?: "convert" | "keep" }

export const defaultCodePolicy: CodePolicy = { length: 6, format: "numeric", fullWidth: "convert" }

/** 確認コードの再送信の結果 */
export type ResendOutcome = { status: "sent"; expiresAt: number } | { status: "too-soon"; retryAt: number } | { status: "expired" } | { status: "service-unavailable" }

/** 送信の前の確認コードの誤りの文（製品の形式と桁数による）。正しければ null。値は変えない（切り詰めない、取り除かない） */
export function codeErrorOf(value: string, policy: CodePolicy) {
  const format = policy.format ?? "numeric"
  const check = checkVerificationCode(value, { format, length: policy.length })
  if (check.ok) return null
  if (check.reason === "empty") return "確認コードを入力してください"
  if (check.reason === "unexpected-character") return format === "numeric" ? "確認コードは数字だけで入力してください" : "確認コードは英字と数字だけで入力してください"
  return `確認コードは ${policy.length} ${format === "numeric" ? "桁" : "文字"}で入力してください（入力：${check.length} ${format === "numeric" ? "桁" : "文字"}）`
}

/** 確認コードの形式の説明（「6 桁の数字です。」） */
export const codeFormatText = (policy: CodePolicy, locale: "ja" | "en" = "ja") =>
  locale === "en"
    ? (policy.format ?? "numeric") === "numeric" ? `Enter a ${policy.length}-digit code.` : `Enter a ${policy.length}-character alphanumeric code.`
    : `${policy.length} ${(policy.format ?? "numeric") === "numeric" ? "桁の数字" : "文字の英数字"}です。`

/** 1 つの要求の実行。key ごとに、同じスコープで 1 つだけ実行する */
export function useAuthRequest(scope: string) {
  const guard = useScopeGuard(scope)
  const running = React.useRef(new Map<string, ScopeTicket>())
  const [tickets, setTickets] = React.useState<readonly ScopeTicket[]>([])

  const run = <T,>(key: string, task: (signal: AbortSignal) => Promise<T>, done: (value: T) => void, fail: (error: unknown) => void): boolean => {
    const current = running.current.get(key)
    // 同じスコープで実行中：受け付けない（前のスコープの実行中の要求は、新しいスコープの操作を止めない）
    if (current && guard.isSameScope(current)) return false
    const ticket = guard.begin(key)
    // 前のスコープの描画の関数から呼ばれた（無効な Ticket）：要求を送らない
    if (!guard.isLatest(ticket)) return false
    running.current.set(key, ticket)
    setTickets((list) => [...list.filter((t) => t.key !== key), ticket])
    let promise: Promise<T>
    try {
      promise = task(ticket.signal)
    } catch (error) {
      promise = Promise.reject(error)
    }
    promise
      .then(
        (value) => {
          if (guard.isLatest(ticket)) done(value)
        },
        (error) => {
          if (isAbort(error)) return
          if (guard.isLatest(ticket)) fail(error)
        }
      )
      .finally(() => {
        if (running.current.get(key) === ticket) running.current.delete(key)
        setTickets((list) => list.filter((t) => t !== ticket))
        // 最後の照合（isLatest）の後に、キーの記録を消す
        guard.release(ticket)
      })
    return true
  }

  /** 現在のスコープで実行中か（前のスコープの要求で Loading を続けない） */
  const isPending = (key: string) => tickets.some((t) => t.key === key && guard.isSameScope(t))
  const anyPending = tickets.some((t) => guard.isSameScope(t))
  return { run, isPending, anyPending }
}

const isAbort = (error: unknown) => typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError"

let errorSeq = 0
/** フォーム全体のエラーの id。同じ内容でも、送信ごとに読み上げ直す */
export const nextErrorId = () => ++errorSeq

/**
 * 時刻 until までの残りの秒数。now を渡した場合はその値を基準にする（製品の時計、検品の模擬の時計）。
 * 渡さない場合は、端末の時刻で 1 秒ごとに数え直す。描画の中で時刻を読まない（Hydration で不一致にしない）
 */
export function useSecondsUntil(until: number | null, now?: number) {
  const controlled = now !== undefined
  const [tick, setTick] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (until === null || controlled) return
    const update = () => setTick(Date.now())
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [until, controlled])
  const current = controlled ? now : tick
  if (until === null || current === null) return 0
  return Math.max(0, Math.ceil((until - current) / 1000))
}

/** 秒数の表示（「30 秒」「15 分」） */
export function formatWait(seconds: number) {
  if (seconds >= 120) return `${Math.ceil(seconds / 60)} 分`
  return `${seconds} 秒`
}

/**
 * 利用者がフォーカスを動かしていない場合だけ、フォーカスを移す。フォーカスが body にある、押したボタン（pressed）にある、
 * DOM から外れた要素にある、無効になった要素にある（押したボタンが無効になった）場合が対象
 */
export function focusIfIdle(target: HTMLElement | null, pressed: Element | null = null) {
  const active = document.activeElement
  const disabled = active instanceof HTMLElement && (active.matches(":disabled") || active.getAttribute("aria-disabled") === "true")
  if (!active || active === document.body || active === pressed || !active.isConnected || disabled) target?.focus()
}

/**
 * 応答の処理の中で状態を更新した後、その描画（commit）の後にフォーカスを移す。返す関数に、フォーカスを移す処理を渡す
 * （状態の更新と同じ処理の中で呼ぶ）。
 * 依頼は状態として持つ。同じ処理の中のほかの状態の更新と同じ描画に入るため、effect は、その更新を含む commit の後に
 * 実行される。ref に持つと、無関係な前の commit（再送信までの秒数の更新など）の effect が、状態の更新の描画より前に
 * 依頼を処理する場合がある。
 * requestAnimationFrame では、commit の後であることを保証できない。応答の処理の中の状態の更新は Scheduler のタスクで
 * 描画され、次のフレームより遅れる場合がある（CPU の負荷が高いとき）。commit の前に移すと、まだ無効な入力欄と、
 * まだ表示されていない要素にはフォーカスが移らず、押したボタンが消えた後にフォーカスが body に落ちる
 */
export function useFocusAfterCommit() {
  const [request, setRequest] = React.useState<{ focus: () => void } | null>(null)
  // 処理した依頼。同じ依頼を 2 回実行しない（StrictMode の effect の再実行、表示の切り替えによる effect の再実行）
  const handled = React.useRef<object | null>(null)
  React.useEffect(() => {
    if (!request || handled.current === request) return
    handled.current = request
    request.focus()
  }, [request])
  return React.useCallback((focus: () => void) => setRequest({ focus }), [])
}

/** 最新の描画の値（応答を受け取った時点の時刻など）を、イベントと応答の処理から読む。commit の時点で更新する */
export function useLatest<T>(value: T) {
  const ref = React.useRef(value)
  React.useLayoutEffect(() => {
    ref.current = value
  })
  return ref
}

/**
 * ログアウトなど、製品のコールバックを 1 回だけ実行し、終わったら done を呼ぶ。コールバックが同期的に例外を投げた場合も、
 * 非同期に失敗した場合も、done を呼ぶ（処理中の表示を残さない。未処理の Promise の失敗にしない）。
 * 失敗の記録と、利用者への知らせは製品の責務（コールバックの中で行う）。この関数は、失敗を記録しない
 */
export function runToEnd(task: () => unknown, done: () => void) {
  void Promise.resolve()
    .then(task)
    .catch(() => undefined)
    .finally(done)
}

/** 文の中の、押せる範囲の高さを 40px にした補助の操作 */
export const linkButton = "min-h-10 self-start"

// ---------------------------------------------------------------- メールアドレス
const emailMessages = {
  empty: "メールアドレスを入力してください",
  "missing-at": "「@」を含めて入力してください（例：name@example.com）",
  "fullwidth-at": "全角の「＠」を、半角の「@」にしてください",
  "missing-local": "「@」の前の部分を入力してください（例：name@example.com）",
  "missing-domain": "「@」の後にドメイン名を入力してください（例：example.com）",
  space: "空白を取り除いてください",
} as const
// ラベルの行の終わりに示す、規則のエラーの短い文（直し方）。全文は入力欄の説明で伝える（Item 50）
const emailShort = {
  empty: "入力してください",
  "missing-at": "「@」を入力",
  "fullwidth-at": "「@」を半角に",
  "missing-local": "「@」の前を入力",
  "missing-domain": "「@」の後を入力",
  space: "空白なしで入力",
} as const

/** メールアドレスの明らかな誤りの文。正しければ null */
export function emailErrorOf(value: string) {
  const result = checkEmailFormat(value)
  return result.ok ? null : emailMessages[result.reason]
}

/**
 * 常に置いた polite の読み上げの領域。フォーカスが外れたときの入力の誤り（forms.md の「エラーの読み上げ」）と、
 * 同じ結果を繰り返した場合の知らせ（照会の結果など）に使う。領域を内容と同時に挿入すると読み上げられない場合があるため、
 * 領域は常に置き、文だけを入れ替える（同じ文でも、いったん空にしてから入れる）
 */
export function useBlurAnnouncer() {
  const t = usePageText()
  const [message, setMessage] = React.useState("")
  const node = (
    <p className="sr-only" aria-live="polite" data-slot="auth-blur-announcer">
      {t(message)}
    </p>
  )
  const announce = (text: string) => {
    setMessage("")
    requestAnimationFrame(() => setMessage(text))
  }
  return [node, announce] as const
}

export function EmailField({
  label = "メールアドレス",
  value,
  onValueChange,
  error,
  onErrorChange,
  announce,
  autoComplete = "username",
  readOnly,
  description,
  inputRef,
  testId,
}: {
  label?: string
  value: string
  onValueChange: (value: string) => void
  error: string | null
  onErrorChange: (error: string | null) => void
  announce: (text: string) => void
  /** ログインと登録は username（既定）、連絡先としてのメールアドレス（再設定の申請）は email */
  autoComplete?: "username" | "email"
  readOnly?: boolean
  description?: React.ReactNode
  inputRef?: React.Ref<HTMLInputElement>
  testId?: string
}) {
  const t = usePageText()
  // 一度でも入力したか。入力せずにフォーカスが通り過ぎただけでは、誤りを示さない
  const dirty = React.useRef(false)
  // 形式の誤りは、配置を変えずに示す（Item 50。Record Create の会社名と同じ）。Blur で出るため、次の欄やボタンを押した瞬間（mousedown）に
  // 出る。入力欄の下に文を足すと、押している欄やボタンが動き、押した操作が失われる。ラベルの行の終わりの短い文（直し方）、入力欄の中の
  // アイコン、全文は入力欄の説明（sr-only の FieldError）。形式の誤りかは値で決める（送信の時にサーバーが返した誤りは、入力欄の下に示す）
  const check = checkEmailFormat(value)
  const rule = error !== null && !check.ok && error === emailMessages[check.reason] ? check.reason : null
  return (
    <Field invalid={!!error}>
      <FieldLabelRow status={rule && t(emailShort[rule])} data-testid={testId && `${testId}-label-row`}>
        <FieldLabel>{t(label)}</FieldLabel>
      </FieldLabelRow>
      <FieldControl invalid={rule !== null}>
        <Input
          ref={inputRef}
          // type="email" はモバイルのキーボードのため。ブラウザの形式の検証は使わない（form の noValidate）
          type="email"
          name="email"
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          required
          readOnly={readOnly}
          value={value}
          data-testid={testId}
          onChange={(e) => {
            dirty.current = true
            onValueChange(e.target.value)
            // 誤りを表示している間だけ、入力ごとに確かめ直す。IME で変換中は確かめない
            if (error && !(e.nativeEvent as InputEvent).isComposing) onErrorChange(emailErrorOf(e.target.value))
          }}
          onCompositionEnd={(e) => {
            if (error) onErrorChange(emailErrorOf(e.currentTarget.value))
          }}
          onBlur={(e) => {
            if (readOnly || (!dirty.current && !error)) return
            const message = emailErrorOf(e.currentTarget.value)
            if (message && message !== error) announce(message)
            onErrorChange(message)
          }}
        />
      </FieldControl>
      {t(description && <FieldDescription>{t(description)}</FieldDescription>)}
      {t(error && <FieldError className={rule ? "sr-only" : undefined} data-testid={testId && `${testId}-error`}>{t(error)}</FieldError>)}
    </Field>
  )
}

// ---------------------------------------------------------------- 新しいパスワード
/**
 * 新しいパスワードの入力。要件（製品の方針）を入力の前から示し、入力欄の説明として関連付ける。
 * 達成の状態は、文字（読み上げの「達成」「未達成」）でも伝える。再入力の欄は置かない（表示の切り替えで確かめる）
 */
export function NewPasswordField({
  label = "パスワード",
  value,
  onValueChange,
  requirements,
  error,
  inputRef,
  testId,
}: {
  label?: string
  value: string
  onValueChange: (value: string) => void
  requirements: readonly PasswordRequirement[]
  error: string | null
  inputRef?: React.Ref<HTMLInputElement>
  testId?: string
}) {
  const t = usePageText()
  const { items } = evaluatePasswordRequirements(value, requirements)
  return (
    <Field invalid={!!error}>
      <FieldLabel>{t(label)}</FieldLabel>
      <PasswordInput
        toggleLabel={t("パスワードを表示")}
        ref={inputRef}
        name="new-password"
        autoComplete="new-password"
        required
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        data-testid={testId}
      />
      {t(items.length > 0 && (
        <FieldDescription render={<div />}>
          <ul className="flex flex-col gap-1" data-testid={testId ? `${testId}-requirements` : undefined}>
            {t(items.map((item) => (
              <li key={item.id} data-met={item.met || undefined} className="flex items-center gap-2 data-met:text-foreground">
                {t(item.met ? <Check aria-hidden="true" className="size-4 shrink-0 text-success" /> : <Circle aria-hidden="true" className="size-4 shrink-0" />)}
                <span>
                  {t(item.label)}
                  <span className="sr-only">{t(item.met ? "（達成）" : "（未達成）")}</span>
                </span>
              </li>
            )))}
          </ul>
        </FieldDescription>
      ))}
      {t(error && <FieldError>{t(error)}</FieldError>)}
    </Field>
  )
}

// ---------------------------------------------------------------- ログイン済みの利用者
/**
 * 認証の前の画面を、ログイン済みの利用者が開いた場合の表示。自動で別の画面へ移らず、続けるか、別のアカウントにするかを選ぶ。
 * 名前とメールアドレスは、ログインしている本人にだけ示す（製品が渡す）
 */
export function SignedInNotice({
  account,
  onContinue,
  onSignOut,
  continueLabel = "続ける",
  pending,
  testId,
}: {
  account: { name: string; email: string }
  onContinue: () => void
  onSignOut: () => void
  continueLabel?: string
  /** ログアウトの処理中 */
  pending?: boolean
  testId?: string
}) {
  const t = usePageText()
  return (
    <div className="flex flex-col gap-6" data-testid={testId}>
      <p className="text-body [word-break:auto-phrase]">
        <span className="font-medium">{t(account.name)}</span>
        <span className="text-muted-foreground">（<span className="[word-break:break-all]">{t(account.email)}</span>）</span>{t("でログインしています。")}</p>
      <div className="flex flex-col gap-3">
        <Button type="button" className="w-full" onClick={onContinue} data-testid={testId ? `${testId}-continue` : undefined}>
          {t(continueLabel)}
        </Button>
        <Button type="button" variant="outline" className="w-full" loading={pending} onClick={onSignOut} data-testid={testId ? `${testId}-sign-out` : undefined}>{t("別のアカウントでログイン")}</Button>
      </div>
    </div>
  )
}
