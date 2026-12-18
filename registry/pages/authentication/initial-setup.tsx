"use client"

import { PageLocaleBoundary, usePageText } from "./page-locale"

import * as React from "react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldControl, FieldError, FieldGroup, FieldLabel, FieldLabelRow } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { MinimalShell } from "@/patterns/app-shell"
import { FormActions, SaveBlockerNotice, focusFormControl } from "@/patterns/form-layout"
import { submitOnEnter, useFormState, type FormFields, type FormSaveResult } from "@/patterns/form-state"
import { useStepFlow, type StepDefinition } from "@/patterns/step-flow"
import { Stepper, type StepperLabels } from "@/patterns/stepper"
import { useUnsavedChanges } from "@/patterns/unsaved-changes"

import { focusIfIdle, useAuthRequest, useBlurAnnouncer, useFocusAfterCommit } from "./auth-page-parts"

// Flow Design Pages / Initial Setup（Authentication & Onboarding）
// 所属する組織がない利用者が、最初の組織を作成する。必須の手順（組織名）と、任意の手順（地域と会計年度）の 2 つ。
// 作成の後は、成功の画面を挟まずに、製品の利用画面へ移る（onCreated。移動は製品が行う）。
// 定義は docs/web/pages/initial-setup.md を参照。
//
// この Page が守ること
// - 最大 640px。Multi-step Workflow（useStepFlow、簡易の Stepper）、Create & Edit（useFormState、handleSubmit）、
//   Unsaved Changes（useUnsavedChanges）を使う。説明だけの歓迎の画面を置かない。
// - 任意の手順は、手順の名前（「（任意）」）と、見出しの直後の文で示す。必須の手順は飛ばせない（次へは、組織名を入力するまで押せない。
//   押せない理由を示すため、必須であることの文は置かない）。
//   任意の手順は、合理的な初期値（製品が渡す defaults）を入れておき、変えずに作成できる（スキップ）。
// - 作成の要求は二重に送らない。結果が不明な場合は、作成し直す操作を止め、「作成されたかを確認」で照会する（再送信しない）。
// - 前の手順に戻っても入力は残る。作成の前の入力と、結果が不明な作成は、移動と再読み込みから守る（Unsaved Changes）。
// - 手順を移ったら、その手順の見出しへフォーカスを移す。
//
// この Page が持たないもの（製品の責務）
// - 組織の作成の処理と冪等性（要求の ID）、結果の照会、作成できる利用者の判定（サーバー）。
// - 作成の後の移動先、Getting Started の Checklist の配置（利用画面に置く）、途中の入力の保存（onValuesChange で受け取る）。

export type InitialSetupValues = { name: string; timeZone: string; fiscalYearStartMonth: string }

/** 作成の結果が不明な場合の照会の結果。not-applied：作成されていない（もう一度作成できる）。rejected：拒否されていた */
export type SetupConfirmation = { state: "applied" } | { state: "not-applied" } | { state: "rejected"; message: string }

export type InitialSetupStepId = "organization" | "region"

export type InitialSetupPageProps = {
  locale?: "ja" | "en"
  logo: React.ReactNode
  /** ログインしている利用者（画面の下に示し、ログアウトできるようにする） */
  account: { name: string; email: string }
  onSignOut: () => void
  /** 任意の手順の初期値（組織の標準として合理的な値） */
  defaults: { timeZone: string; fiscalYearStartMonth: number }
  /** 選べるタイムゾーン（製品が対応するもの） */
  timeZones: readonly { value: string; label: string }[]
  /** 途中から再開する値（再認証の後の復元など）。製品が保存したもの */
  initialValues?: Partial<InitialSetupValues>
  initialStep?: InitialSetupStepId
  /** 再開したことの知らせ（「入力していた内容を復元しました」など） */
  restoredNotice?: React.ReactNode
  /** 入力と手順が変わった（製品が途中の入力を保存する場合に使う）。パスワードなどの秘密は含まない */
  onValuesChange?: (values: InitialSetupValues, step: InitialSetupStepId) => void
  /** 未保存の変更の確認で、利用者が入力を破棄した（製品が保存した途中の入力も消す） */
  onDiscard?: () => void
  /**
   * 組織を作成する。確定した失敗は failed / invalid で返す。応答が届かなかった場合は例外を投げる（結果が不明として扱う）
   */
  onCreate: (values: InitialSetupValues) => Promise<FormSaveResult<InitialSetupValues>>
  /** 結果が不明な作成を照会する（同じ要求の ID で。再送信しない） */
  onConfirm: () => Promise<SetupConfirmation>
  /** 組織を作成した。成功の画面を挟まずに、製品の利用画面へ移る */
  onCreated: () => void
  notice?: React.ReactNode
  testId?: string
}

/** 組織名の文字数の上限（項目の定義と、規則のエラーの判定で使う） */
const NAME_MAX = 60

const monthLabel = (m: number, locale: "ja" | "en" = "ja") =>
  locale === "en" ? new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, m - 1, 1))) : `${m} 月`

const stepMeta: Record<InitialSetupStepId, { title: string; required: boolean }> = {
  organization: { title: "組織を作成", required: true },
  region: { title: "地域と会計年度", required: false },
}
const steps: StepDefinition<InitialSetupStepId>[] = (["organization", "region"] as const).map((id) => ({
  id,
  label: stepMeta[id].required ? stepMeta[id].title : `${stepMeta[id].title}（任意）`,
}))
const englishStepperLabels: StepperLabels = {
  status: { complete: "(Complete)", current: "(Current step)", "needs-review": "(Needs review)", upcoming: "(Not complete)" },
  future: "More steps may follow",
  position: (position, total) => total === null ? `Step ${position}` : `Step ${position} of ${total}`,
  current: "Current step",
  currentNamed: (label) => `Current step: ${label}`,
  allSteps: "All steps",
}
const stepFields: Record<InitialSetupStepId, (keyof InitialSetupValues)[]> = { organization: ["name"], region: ["timeZone", "fiscalYearStartMonth"] }

export function InitialSetupPage(props: InitialSetupPageProps) {
  return <PageLocaleBoundary locale={props.locale}><InitialSetupContent {...props} /></PageLocaleBoundary>
}

function InitialSetupContent({
  locale,
  logo,
  account,
  onSignOut,
  defaults,
  timeZones,
  initialValues,
  initialStep,
  restoredNotice,
  onValuesChange,
  onDiscard,
  onCreate,
  onConfirm,
  onCreated,
  notice,
  testId = "initial-setup",
}: InitialSetupPageProps) {
  const t = usePageText()
  const idPrefix = React.useId().replace(/[^a-zA-Z0-9_-]/g, "")
  const fieldId = (name: keyof InitialSetupValues) => `${idPrefix}-${name}`
  const noticeId = `${idPrefix}-notice`
  const fields = React.useMemo<FormFields<InitialSetupValues>>(
    () => ({
      name: {
        label: t("組織名"),
        required: true,
        requiredMessage: t("組織名を入力してください"),
        normalize: (v) => v.trim(),
        validate: (v) => (v.trim().length > NAME_MAX ? t(`組織名は ${NAME_MAX} 文字以内で入力してください（入力：${v.trim().length} 文字）`) : null),
      },
      // 選択肢から選ぶ項目。既定値があるが、再開する値（initialValues）で空になる場合がある
      timeZone: { label: t("タイムゾーン"), required: true, requiredMessage: t("タイムゾーンを選んでください") },
      fiscalYearStartMonth: { label: t("会計年度の開始月"), required: true, requiredMessage: t("会計年度の開始月を選んでください") },
    }),
    [t]
  )
  // 基準値は、任意の手順の初期値と、空の組織名（作成の前の入力は、すべて未保存の変更として守る）
  const [baseline] = React.useState<InitialSetupValues>(() => ({ name: "", timeZone: defaults.timeZone, fiscalYearStartMonth: String(defaults.fiscalYearStartMonth) }))
  const form = useFormState<InitialSetupValues>({ initialValues: baseline, fields, locale })
  // 再開する値は、基準値と別に入れる（未保存の変更として扱う）
  const restored = React.useRef(false)
  React.useEffect(() => {
    if (restored.current || !initialValues) return
    restored.current = true
    for (const key of Object.keys(initialValues) as (keyof InitialSetupValues)[]) {
      const value = initialValues[key]
      if (value !== undefined && value !== baseline[key]) form.setValue(key, value, { commit: true })
    }
  }, [initialValues, baseline, form])

  const blocked = new Set(form.blockers.map((b) => b.name))
  const isComplete = (id: InitialSetupStepId) => !stepFields[id].some((f) => blocked.has(f))
  const [initialFlow] = React.useState(() =>
    initialStep === "region" ? { current: "region" as const, reached: ["organization", "region"] as InitialSetupStepId[], completed: ["organization"] as InitialSetupStepId[] } : undefined
  )
  const flow = useStepFlow<InitialSetupStepId>({ steps, isComplete, initial: initialFlow })
  const step: InitialSetupStepId = flow.current ?? "organization"
  const stepperItems = locale === "en" ? flow.items.map((item) => ({ ...item, label: t(item.label) })) : flow.items
  const meta = stepMeta[step]
  const unknown = form.status === "unknown"
  // 照会の結果（id：同じ結果を繰り返したときも、読み上げ直すために変える）
  const [confirmation, setConfirmation] = React.useState<
    { kind: "idle" } | { kind: "not-applied"; id: number } | { kind: "rejected"; id: number; message: string } | { kind: "error"; id: number }
  >({ kind: "idle" })
  const confirmSeq = React.useRef(0)
  // 照会の結果の知らせ（同じ結果を繰り返した場合も読み上げる。領域は常に置く）
  const [announcer, announce] = useBlurAnnouncer()
  const [created, setCreated] = React.useState(false)
  const { run, isPending } = useAuthRequest("initial-setup")

  // 入力と手順の変化を、製品に渡す（途中の入力の保存。この Page は保存しない）
  const changeRef = React.useRef(onValuesChange)
  React.useLayoutEffect(() => {
    changeRef.current = onValuesChange
  })
  React.useEffect(() => {
    changeRef.current?.(form.values, step)
  }, [form.values, step])

  // 作成の前の入力と、結果が不明な作成を、移動と再読み込みから守る
  useUnsavedChanges({ dirty: (form.isDirty || unknown) && !created, saving: form.submitting, unknown, label: t("組織の作成"), revision: form.revision, onDiscard: () => {
      form.discard()
      onDiscard?.()
    },
  })

  // 作成した：未保存の変更の登録が外れた後（commit の後）に、製品の利用画面へ移る（移動の確認を出さない）
  React.useEffect(() => {
    if (created) onCreated()
    // created が true になった時点で 1 回だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [created])

  const submit = form.handleSubmit(
    async (values) => {
      setConfirmation({ kind: "idle" })
      // 前の結果の知らせを残さない
      announce("")
      return onCreate({ name: (values.name ?? "").trim(), timeZone: values.timeZone ?? defaults.timeZone, fiscalYearStartMonth: values.fiscalYearStartMonth ?? String(defaults.fiscalYearStartMonth) })
    },
    {
      onBlocked: () => {
        const target = flow.firstIncomplete()
        if (target && target !== step) flow.goTo(target)
        const first = form.blockers[0]
        if (first) requestAnimationFrame(() => focusFormControl(fieldId(first.name)))
      },
      onSuccess: () => setCreated(true),
    }
  )

  const advance = () => {
    if (flow.isLast) {
      void submit()
      return
    }
    if (!flow.next()) {
      form.reveal(stepFields[step])
      const first = form.blockers.find((b) => stepFields[step].includes(b.name))
      if (first) focusFormControl(fieldId(first.name))
    }
  }

  const createRef = React.useRef<HTMLButtonElement>(null)
  const focusAfterCommit = useFocusAfterCommit()
  // 最後の手順でない（作成のボタンがない）場合は、手順の見出しへ移す
  const headingEl = React.useRef<HTMLHeadingElement | null>(null)
  const confirm = () => {
    if (!unknown || isPending("confirm")) return
    const pressed = document.activeElement
    run(
      "confirm",
      () => onConfirm(),
      (result) => {
        if (result.state === "applied") {
          form.resolveUnknown({ saved: true })
          setCreated(true)
        } else if (result.state === "not-applied") {
          form.resolveUnknown({ saved: false })
          setConfirmation({ kind: "not-applied", id: ++confirmSeq.current })
          announce(t("組織は作成されていませんでした。入力した内容で、もう一度作成できます。"))
          // 押した「作成されたかを確認」は消える。次の操作（組織を作成して始める）へ移す
          focusAfterCommit(() => focusIfIdle(createRef.current ?? headingEl.current, pressed))
        } else {
          form.resolveUnknown({ saved: false })
          setConfirmation({ kind: "rejected", id: ++confirmSeq.current, message: result.message })
          focusAfterCommit(() => focusIfIdle(createRef.current ?? headingEl.current, pressed))
        }
      },
      () => setConfirmation({ kind: "error", id: ++confirmSeq.current })
    )
  }

  const err = (name: keyof InitialSetupValues) => {
    const e = form.error(name)
    return e ? <FieldError>{t(e)}</FieldError> : null
  }
  const stepBlockers = form.blockers.filter((b) => stepFields[step].includes(b.name))
  // 組織名の規則のエラー（未入力、文字数）は、配置を変えずに示す（Item 50。Record Create の会社名と同じ）。Blur で出るため、次へを押した
  // 瞬間（mousedown）に出る。入力欄の下に文を足すと、押している次へが動き、押した操作が失われる。ラベルの行の終わりの短い文（直し方）、
  // 入力欄の中のアイコン、全文は入力欄の説明（sr-only の FieldError）。規則のエラーかは値で決める（サーバーのエラーは、入力欄の下に示す）
  const nameError = form.error("name")
  const nameValue = form.values.name.trim()
  const nameRule = nameError === null ? null : nameValue === "" ? ("required" as const) : nameValue.length > NAME_MAX ? ("too-long" as const) : null

  return (
    <MinimalShell skipLinkLabel={locale === "en" ? "Skip to main content" : undefined}>
      <div className="mx-auto flex w-full max-w-160 min-w-0 flex-col gap-8 px-4 py-10 md:px-6" data-testid={testId} data-step={step}>
        <div>{t(logo)}</div>
        <div className="flex min-w-0 flex-col gap-6">
          {/* 見出しが直後に続くため、簡易の Stepper には現在の手順の名前を重ねない（支援技術には伝える） */}
          <Stepper items={stepperItems} total={flow.total} onSelect={(id) => flow.goTo(id)} layout="compact" currentLabel="hidden" labels={locale === "en" ? englishStepperLabels : undefined} aria-label={t("組織の作成の手順")} data-testid={`${testId}-stepper`} />
          {t(announcer)}
          <form
            noValidate
            className="flex min-w-0 flex-col gap-8"
            onSubmit={(e) => {
              e.preventDefault()
              advance()
            }}
            onKeyDown={(e) => submitOnEnter(e, advance)}
          >
            <div className="flex flex-col gap-2">
              <h1
                ref={(el) => {
                  flow.headingRef(el)
                  headingEl.current = el
                }}
                tabIndex={-1} className="text-page-title outline-none [word-break:auto-phrase]" data-testid={`${testId}-title`}>
                {t(meta.title)}
              </h1>
              {/* 任意の手順だけ、変えずに進めてよいこと（あとで変更できる）を示す。必須の手順は、次へを押せない理由（「あと 1 項目を入力すると次へ進めます」）で
                  分かるため書かない。既定値は入力欄に表示されるため、文では繰り返さない（README 原則 04） */}
              {t(!meta.required && (
                <p className="text-body text-muted-foreground [word-break:auto-phrase]" data-testid={`${testId}-requirement`} data-required={meta.required}>
                  {t("任意の手順です。あとで組織の設定で変更できます。")}
                </p>
              ))}
              {t(restoredNotice && (
                <p role="status" className="text-ui text-muted-foreground" data-testid={`${testId}-restored`}>
                  {t(restoredNotice)}
                </p>
              ))}
            </div>

            {t(step === "organization" && (
              <Field invalid={!!nameError}>
                <FieldLabelRow status={nameRule && t(nameRule === "required" ? "入力してください" : `${NAME_MAX} 文字以内にしてください`)} data-testid={`${testId}-name-label-row`}>
                  <FieldLabel>{t("組織名")}</FieldLabel>
                </FieldLabelRow>
                <FieldControl invalid={nameRule !== null}>
                  <Input {...form.inputProps("name")} id={fieldId("name")} autoComplete="organization" data-testid={`${testId}-name`} />
                </FieldControl>
                {/* 説明は置かない。会社名と部署名のどちらでもよく、あとで組織の設定で変更できるため、入力する内容と結果を変えない */}
                {t(nameError && <FieldError className={nameRule ? "sr-only" : undefined} data-testid={`${testId}-name-error`}>{t(nameError)}</FieldError>)}
              </Field>
            ))}

            {t(step === "region" && (
              <FieldGroup>
                <Field>
                  <FieldLabel>{t("タイムゾーン")}</FieldLabel>
                  <Select items={timeZones.map((z) => ({ value: z.value, label: t(z.label) }))} value={form.values.timeZone} onValueChange={(v) => v && form.setValue("timeZone", v as string, { commit: true })}>
                    <SelectTrigger id={fieldId("timeZone")} className="w-full max-w-80" data-testid={`${testId}-time-zone`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {t(timeZones.map((z) => (
                        <SelectItem key={z.value} value={z.value}>
                          {t(z.label)}
                        </SelectItem>
                      )))}
                    </SelectContent>
                  </Select>
                  {t(err("timeZone"))}
                </Field>
                <Field>
                  <FieldLabel>{t("会計年度の開始月")}</FieldLabel>
                  <Select
                    items={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: t(monthLabel(i + 1, locale)) }))}
                    value={form.values.fiscalYearStartMonth}
                    onValueChange={(v) => v && form.setValue("fiscalYearStartMonth", v as string, { commit: true })}
                  >
                    <SelectTrigger id={fieldId("fiscalYearStartMonth")} className="w-full max-w-40" data-testid={`${testId}-fiscal-month`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {t(Array.from({ length: 12 }, (_, i) => (
                        <SelectItem key={i + 1} value={String(i + 1)}>
                          {t(monthLabel(i + 1, locale))}
                        </SelectItem>
                      )))}
                    </SelectContent>
                  </Select>
                  {t(err("fiscalYearStartMonth"))}
                </Field>
              </FieldGroup>
            ))}

            {t(form.status === "failed" && form.formError && (
              <Alert variant="destructive" role="alert" data-testid={`${testId}-error`}>
                <AlertTitle>{t("組織を作成できませんでした")}</AlertTitle>
                <AlertDescription>{t(form.formError)}</AlertDescription>
              </Alert>
            ))}
            {t(unknown && (
              <Alert variant="warning" role="alert" data-testid={`${testId}-unknown`}>
                <AlertTitle className="[word-break:auto-phrase]">{t("組織が作成されたかを確認できませんでした")}</AlertTitle>
                <AlertDescription>{t("通信が途中で切れました。もう一度作成する前に、作成されたかを確かめます。")}</AlertDescription>
                <AlertAction>
                  <Button type="button" variant="outline" size="sm" loading={isPending("confirm")} onClick={confirm} data-testid={`${testId}-confirm`}>{t("作成されたかを確認")}</Button>
                </AlertAction>
              </Alert>
            ))}
            {t(confirmation.kind === "error" && (
              <Alert key={confirmation.id} variant="destructive" role="alert" data-testid={`${testId}-confirm-error`}>
                <AlertTitle>{t("作成されたかを確認できませんでした")}</AlertTitle>
                <AlertDescription>{t("通信の状態を確かめて、もう一度確認してください。")}</AlertDescription>
              </Alert>
            ))}
            {t(confirmation.kind === "rejected" && form.status === "idle" && (
              <Alert key={confirmation.id} role="alert" data-testid={`${testId}-confirm-rejected`}>
                <AlertTitle>{t("組織は作成されていませんでした")}</AlertTitle>
                <AlertDescription>{t(confirmation.message)}</AlertDescription>
              </Alert>
            ))}
            {t(confirmation.kind === "not-applied" && form.status === "idle" && (
              <Alert data-testid={`${testId}-not-applied`}>
                <AlertTitle>{t("組織は作成されていませんでした")}</AlertTitle>
                <AlertDescription>{t("入力した内容で、もう一度作成できます。")}</AlertDescription>
              </Alert>
            ))}

            <FormActions
              notice={
                t(<SaveBlockerNotice
                  locale={locale}
                  id={noticeId}
                  blockers={stepBlockers}
                  reason={t(unknown ? "unknown" : form.submitting ? "submitting" : form.composing ? "composing" : undefined)}
                  goal={t(flow.isLast ? "作成できます" : "次へ進めます")}
                  data-testid={`${testId}-notice`}
                />)
              }
            >
              {t(!flow.isFirst && (
                <Button type="button" variant="secondary" onClick={() => flow.back()} disabled={form.submitting || isPending("confirm")} data-testid={`${testId}-back`}>{t("戻る")}</Button>
              ))}
              {t(flow.isLast ? (
                <Button
                  ref={createRef}
                  type="submit"
                  loading={form.submitting}
                  disabled={!form.canSubmit || unknown}
                  focusableWhenDisabled
                  aria-describedby={noticeId}
                  data-testid={`${testId}-create`}
                >{t("組織を作成して始める")}</Button>
              ) : (
                <Button type="submit" disabled={!flow.canNext} focusableWhenDisabled aria-describedby={noticeId} data-testid={`${testId}-next`}>{t("次へ")}</Button>
              ))}
            </FormActions>
          </form>
        </div>
        {t(notice)}
        <p className="flex flex-wrap items-center gap-x-2 border-t border-border pt-6 text-ui text-muted-foreground" data-testid={`${testId}-account`}>
          <span>
            <span className="[word-break:break-all]">{t(account.email)}</span>{t(" でログインしています")}</span>
          <Button type="button" variant="link" size="sm" className="min-h-10" onClick={onSignOut} data-testid={`${testId}-sign-out`}>{t("ログアウト")}</Button>
        </p>
      </div>
    </MinimalShell>
  )
}
