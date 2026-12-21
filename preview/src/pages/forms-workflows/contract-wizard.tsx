import { useFormsDiscardLabels, useFormsStepperLabels, useFormsText } from "./forms-copy"
import { useRemovalFocus } from "./customer-form"
import { useEffect, useRef, useState } from "react"
import { CircleAlert, LoaderCircle, RotateCw } from "lucide-react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldControl, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLabelRow } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { FormActions, SaveBlockerNotice, focusFormControl } from "@/patterns/form-layout"
import { FormSaveError, useFormState, type FormFields, submitOnEnter } from "@/patterns/form-state"
import { useStepFlow, type StepDefinition, type StepFlowSnapshot } from "@/patterns/step-flow"
import { Stepper } from "@/patterns/stepper"
import { DiscardChangesAlert, useUnsavedChanges } from "@/patterns/unsaved-changes"

import { checkSeats, deleteDraft, listCustomers, plans, readDraft, saveDraft, submitContract, customerName } from "../../data/forms-workflows/server"
import { usePreviewLocale } from "../../preview-locale"
import { EMAIL_FORMAT_SHORT, REQUIRED_SHORT, emailFormatRule, shortText, type ShortText } from "./rule-shorts"

// 契約の登録（複数のステップの例。製品側のコード）。
// - 契約の種類で、後のステップが変わる（新規：顧客、契約の内容、支払い、確認。更新：更新する契約、契約の内容、確認）。
//   種類を選ぶまでは総数が決まらないため、「ステップ 1」とだけ示す。
// - 次へは、現在のステップの必須の項目と検証が完了したときだけ押せる。戻るはいつでも押せる。
// - 契約の内容でエンタープライズを選ぶと、支払いは請求書だけになる。クレジットカードを選んでいた場合は、支払いのステップを要確認にする。
// - 下書き（このページのメモリ）から、入力、現在のステップ、到達したステップを再開する。再開の時点の選択肢で確かめ直す。
// - 最終の確認の後に、同じ内容の確認の Dialog を重ねない。

export type ContractValues = {
  contractType: "new" | "renewal" | null
  customerId: string | null
  renewalOf: string | null
  plan: string | null
  seats: string
  start: string
  payment: "invoice" | "card" | null
  billingEmail: string
  cardHolder: string
}

const emptyContract: ContractValues = {
  contractType: null,
  customerId: null,
  renewalOf: null,
  plan: null,
  seats: "",
  start: "",
  payment: null,
  billingEmail: "",
  cardHolder: "",
}

export const renewableContracts = [
  { value: "K-1001", label: "K-1001 株式会社山田商事（スタンダード、2027/03/31 まで）" },
  { value: "K-1002", label: "K-1002 有限会社佐藤工業（ライト、2027/01/31 まで）" },
]

type StepId = "type" | "customer" | "renewal" | "terms" | "payment" | "review"

const stepFields: Record<StepId, (keyof ContractValues)[]> = {
  type: ["contractType"],
  customer: ["customerId"],
  renewal: ["renewalOf"],
  terms: ["plan", "seats", "start"],
  payment: ["payment", "billingEmail", "cardHolder"],
  review: [],
}

const isNew = (v: ContractValues) => v.contractType === "new"
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const contractFields = (tr: (text: string) => string, locale: "ja" | "en"): FormFields<ContractValues> => ({
  contractType: { label: tr("契約の種類"), required: true, requiredMessage: tr("契約の種類を選んでください") },
  customerId: { label: tr("顧客"), required: true, requiredMessage: tr("顧客を選んでください"), active: isNew },
  renewalOf: { label: tr("更新する契約"), required: true, requiredMessage: tr("更新する契約を選んでください"), active: (v) => v.contractType === "renewal" },
  plan: {
    label: tr("プラン"),
    required: true,
    requiredMessage: tr("プランを選んでください"),
    validate: (v) => (plans.some((p) => p.value === v) ? null : tr("選んでいたプランは提供を終了しました。別のプランを選んでください")),
  },
  seats: {
    label: tr("利用人数"),
    required: true,
    requiredMessage: tr("利用人数を入力してください"),
    validate: (v) => (/^[1-9]\d{0,2}$/.test(v) ? null : tr("利用人数は 1〜999 の整数で入力してください")),
    // 利用人数の上限はプランで決まる。プランを変えると、人数が同じでも確かめ直す（asyncDeps）
    validateAsync: (v, all, { signal }) => checkSeats(all.plan, v, { signal, locale }),
    asyncDeps: (all) => all.plan,
  },
  start: { label: tr("開始日"), required: true, requiredMessage: tr("開始日を入力してください") },
  payment: {
    label: tr("支払い方法"),
    required: true,
    requiredMessage: tr("支払い方法を選んでください"),
    active: isNew,
    validate: (v, all) => (all.plan === "enterprise" && v === "card" ? tr("エンタープライズは請求書での支払いだけです。支払い方法を選び直してください") : null),
  },
  billingEmail: {
    label: tr("請求書の送付先"),
    required: true,
    active: (v) => isNew(v) && v.payment === "invoice",
    validate: (v) => (EMAIL_FORMAT.test(v) ? null : tr("メールアドレスの形式が正しくありません（例：keiri@example.com）")),
  },
  cardHolder: { label: tr("カードの名義"), required: true, active: (v) => isNew(v) && v.payment === "card" },
})

function stepsFor(v: ContractValues, tr: (text: string) => string): StepDefinition<StepId>[] {
  const first: StepDefinition<StepId> = { id: "type", label: tr("契約の種類") }
  if (v.contractType === "new")
    return [first, { id: "customer", label: tr("顧客") }, { id: "terms", label: tr("契約の内容") }, { id: "payment", label: tr("支払い") }, { id: "review", label: tr("確認") }]
  if (v.contractType === "renewal")
    return [first, { id: "renewal", label: tr("更新する契約") }, { id: "terms", label: tr("契約の内容") }, { id: "review", label: tr("確認") }]
  return [first]
}

type Draft = { values: ContractValues; flow: StepFlowSnapshot<StepId> }

const paymentOptions = [
  { value: "invoice", label: "請求書（銀行振込）" },
  { value: "card", label: "クレジットカード" },
]

export function ContractWizard({
  draftKey,
  idPrefix,
  onDone,
  onCancel,
  stepperLayout = "auto",
}: {
  /** 下書きの保存先のキー。アカウント、ワークスペース、画面で分け、境界を越えて共有しない */
  draftKey: string
  idPrefix: string
  onDone?: (contractId: string) => void
  onCancel: () => void
  stepperLayout?: "auto" | "horizontal" | "vertical" | "compact"
}) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const stepperLabels = useFormsStepperLabels()
  const discardLabels = useFormsDiscardLabels()
  const fields = contractFields(tr, locale)
  const form = useFormState<ContractValues>({ initialValues: emptyContract, fields, locale })
  const steps = stepsFor(form.values, tr)
  const blockedFields = new Set(form.blockers.map((b) => b.name))
  const isComplete = (id: StepId) => !stepFields[id].some((f) => blockedFields.has(f))
  const flow = useStepFlow<StepId>({ steps, isComplete, stepsKnown: form.values.contractType !== null })
  const current = flow.current ?? "type"
  const id = (name: keyof ContractValues) => `${idPrefix}-${name}`
  const [draftInfo, setDraftInfo] = useState(() => readDraft<Draft>(draftKey))
  const [resumeOffered, setResumeOffered] = useState(() => Boolean(readDraft<Draft>(draftKey)))
  const [draftSaving, setDraftSaving] = useState(false)
  const [draftSavedAt, setDraftSavedAt] = useState<Date | null>(null)
  const [doneId, setDoneId] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  // 完了の画面を表示したときに 1 回だけ、見出しにフォーカスを移す
  const doneHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (doneId) doneHeading.current?.focus()
  }, [doneId])
  // 入力を始めた後に下書きから再開する場合は、入力を置き換えてよいかを確かめる
  const [confirmResume, setConfirmResume] = useState(false)

  // 別の画面のキーに切り替わった場合は、その画面の下書きを読む（境界を越えて持ち越さない）
  useEffect(() => {
    const d = readDraft<Draft>(draftKey)
    setDraftInfo(d)
    setResumeOffered(Boolean(d))
  }, [draftKey])

  useUnsavedChanges({ dirty: (form.isDirty || form.status === "unknown") && !doneId, saving: form.submitting || draftSaving, unknown: form.status === "unknown", label: tr("契約の登録"), revision: form.revision, onDiscard: form.discard })

  const stepBlockers = form.blockers.filter((b) => stepFields[current].includes(b.name))
  const noticeId = `${idPrefix}-step-notice`

  const resume = () => {
    const d = readDraft<Draft>(draftKey)
    if (!d) return
    // 下書きの値を基準にする（正式な保存ではないが、下書きとして残っているため、移動で失われない）
    form.reset(d.data.values)
    flow.restore(d.data.flow)
    // 再開の時点の選択肢と条件で、到達していたステップの項目を確かめ直す（提供を終えたプランなど）
    const reached = new Set([...(d.data.flow.reached ?? []), d.data.flow.current])
    form.reveal((Object.keys(stepFields) as StepId[]).filter((s) => reached.has(s)).flatMap((s) => stepFields[s]))
    setResumeOffered(false)
  }

  const saveAsDraft = async () => {
    setDraftSaving(true)
    const at = await saveDraft(draftKey, { values: form.values, flow: flow.snapshot() } satisfies Draft)
    setDraftSaving(false)
    setDraftSavedAt(at)
    setDraftInfo(readDraft<Draft>(draftKey))
    form.markSaved(form.values)
  }

  const submit = form.handleSubmit(
    async (values) => {
      setSubmitError(null)
      try {
        const contractId = await submitContract(values)
        deleteDraft(draftKey)
        setDoneId(contractId)
        return { status: "success" }
      } catch (e) {
        // 確定した失敗だけをもう一度登録できる状態にする。それ以外（通信の例外など）は結果が不明として扱う
        const failed = e instanceof FormSaveError && e.outcome === "failed"
        const message = e instanceof Error && e instanceof FormSaveError ? e.message : tr("契約が登録されたかを確かめられていません。契約の一覧で確認してください。")
        setSubmitError(message)
        return failed ? { status: "failed", formError: message } : { status: "unknown", formError: message }
      }
    },
    {
      onBlocked: () => {
        const target = flow.firstIncomplete()
        if (target) flow.goTo(target)
      },
    }
  )

  // 次へ、または最終のステップでは登録。Enter で求めたが完了していない場合は、このステップの項目だけエラーを示す
  const advance = () => {
    if (current === "review") void submit()
    else if (!flow.next()) {
      form.reveal(stepFields[current])
      const first = stepBlockers[0]
      if (first) focusFormControl(id(first.name))
    }
  }

  // 利用人数の確かめ直すボタンの ref（下の説明）。Hook のため、完了の画面を返す前に呼ぶ
  const recheckSeats = useRemovalFocus(id("seats"))

  if (doneId) {
    return (
      <div data-testid={`${idPrefix}-done`} className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h2 ref={doneHeading} tabIndex={-1} className="text-section outline-none">{tr("契約を登録しました")}</h2>
          <p className="text-body text-muted-foreground">{locale === "en" ? `Contract number ${doneId}. A confirmation email will be sent the day before the start date.` : <>契約番号 {doneId}。開始日の前日に、確認のメールを送ります。</>}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setDoneId(null)
              form.reset(emptyContract)
              flow.restore({})
            }}
          >{tr("続けて契約を登録")}</Button>
          {onDone && <Button onClick={() => onDone(doneId)}>{tr("契約の一覧へ")}</Button>}
        </div>
      </div>
    )
  }

  const select = <K extends "contractType" | "customerId" | "renewalOf" | "plan" | "payment">(
    name: K,
    items: { value: string; label: string }[],
    placeholder = tr("選択してください")
  ) => (
    <Select items={items} value={form.values[name] as string | null} onValueChange={(v) => form.setValue(name, v as ContractValues[K], { commit: true })}>
      <SelectTrigger id={id(name)} data-testid={id(name)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {items.map((i) => (
          <SelectItem key={i.value} value={i.value}>
            {i.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
  const err = (name: keyof ContractValues) => {
    const e = form.error(name)
    return e ? <FieldError data-testid={`${id(name)}-error`}>{tr(e)}</FieldError> : null
  }

  // 開始日、請求書の送付先、カードの名義の規則のエラー（未入力、形式）も、利用人数と同じく配置を変えずに示す（Item 50）。Blur で出るため
  // （開始日は値を変えた時点）、次の欄や「次へ」を押した瞬間に出る。以前は入力欄の下に文が入り、項目が高くなって、押している操作が動いた。
  // ラベルの行の終わりの短い文（直し方）、入力欄の中のアイコン、全文は入力欄の説明（sr-only の FieldError）。規則のエラーかは値で決める
  const ruleOf = (name: "start" | "billingEmail" | "cardHolder"): ShortText | undefined => {
    const value = form.values[name]
    if (value.trim() === "") return REQUIRED_SHORT
    if (name === "billingEmail" && !EMAIL_FORMAT.test(value)) return EMAIL_FORMAT_SHORT[emailFormatRule(value) ?? "incomplete-domain"]
    return undefined
  }
  const rule = (name: "start" | "billingEmail" | "cardHolder") => {
    const error = form.error(name)
    const kind = error === null ? undefined : ruleOf(name)
    return {
      rule: kind !== undefined,
      short: kind ? shortText(kind, locale) : null,
      error: error && (
        <FieldError className={kind ? "sr-only" : undefined} data-testid={`${id(name)}-error`}>
          {tr(error)}
        </FieldError>
      ),
    }
  }
  const startRule = rule("start")
  const billingEmailRule = rule("billingEmail")
  const cardHolderRule = rule("cardHolder")

  const seatsStatus = form.asyncStatus("seats")
  // 利用人数の確認の結果（上限を超える、確かめられなかった）と入力の規則のエラー（未入力、整数でない）は、ラベルの行の末尾の短い文と
  // 入力欄の中のアイコンで示し、入力欄の下に文を出し入れしない（会社名、顧客コード、郵便番号と同じ。Item 50）。以前は入力欄の下に
  // 1〜2 行が入り、下の開始日と「次へ」が 393px で 50px、1280px で 29px 動いた。全文は、上限と規則のエラーは sr-only の FieldError
  // （入力欄の説明）、確かめられなかったことは下の読み上げの領域で伝える。保存の時にサーバーが返すエラーは、入力欄の下に示す
  const seatsError = form.error("seats")
  const seatsLimit = seatsStatus === "invalid" && seatsError !== null && seatsError === form.asyncMessage("seats")
  const seatsRule =
    seatsError === null || seatsLimit ? null : form.values.seats.trim() === "" ? ("required" as const) : !/^[1-9]\d{0,2}$/.test(form.values.seats) ? ("format" as const) : null
  const seatsServerError = seatsError !== null && !seatsLimit && seatsRule === null ? seatsError : null
  const seatsShort = seatsLimit
    ? { kind: "limit", text: tr("プランの上限を超えています") }
    : seatsRule === "required"
      ? { kind: "required", text: tr("入力してください") }
      : seatsRule === "format"
        ? { kind: "format", text: tr("1〜999 の整数で入力") }
        : seatsStatus === "error"
          ? { kind: "failed", text: tr("確かめられませんでした") }
          : null
  // 確かめられなかった場合の、確かめ直すボタン。顧客コードと同じく、入力欄の中の末尾のアイコンだけのボタンにする。以前は入力欄の右に
  // 「もう一度確かめる」を加え、320px では行に収まらず次の行に送られ、下の開始日と「次へ」が動いた（Item 50 の独立レビュー）。
  // 押すと（確認中になると）消える。フォーカスがある状態で消えた場合は、利用人数の入力欄へフォーカスを移す（recheckSeats。上で宣言する）
  const recheckSeatsLabel = tr("利用人数をもう一度確かめる")
  const stepLabel = steps.find((s) => s.id === current)?.label ?? ""
  const customer = listCustomers().find((c) => c.id === form.values.customerId)

  return (
    <div className="flex min-w-0 flex-col gap-8" data-testid={idPrefix} data-step={current}>
      {resumeOffered && draftInfo && (
        <Alert variant="info" data-testid={`${idPrefix}-draft`}>
          <AlertTitle>{tr("保存した下書きがあります")}</AlertTitle>
          <AlertDescription>
            {locale === "en" ? `Resume the draft saved ${draftInfo.savedAt.toLocaleString("en-US", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })}.` : `${draftInfo.savedAt.toLocaleString("ja-JP", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })}に保存した下書きから再開できます。`}</AlertDescription>
          <AlertAction>
            <Button size="sm" variant="secondary" onClick={() => (form.isDirty ? setConfirmResume(true) : resume())}>{tr("下書きから再開")}</Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                deleteDraft(draftKey)
                setDraftInfo(undefined)
                setResumeOffered(false)
              }}
            >{tr("下書きを破棄")}</Button>
          </AlertAction>
        </Alert>
      )}

      <DiscardChangesAlert
        {...discardLabels}
        open={confirmResume}
        onOpenChange={setConfirmResume}
        title={tr("入力した内容を、下書きの内容に置き換えますか？")}
        description={tr("この画面で入力した内容は保存されません。")}
        onDiscard={() => {
          setConfirmResume(false)
          resume()
        }}
      />
      <Stepper items={flow.items} total={flow.total} onSelect={(sid) => flow.goTo(sid)} layout={stepperLayout} currentLabel="hidden" aria-label={tr("契約の登録の手順")} labels={stepperLabels} data-testid={`${idPrefix}-stepper`} />

      <form
        noValidate
        className="flex min-w-0 flex-col gap-8"
        onSubmit={(e) => {
          e.preventDefault()
          advance()
        }}
        onKeyDown={(e) => submitOnEnter(e, advance)}
      >
        <h2 ref={flow.headingRef} className="text-section outline-none" data-testid={`${idPrefix}-heading`}>
          {stepLabel}
        </h2>

        {current === "type" && (
          <FieldGroup>
            <Field invalid={!!form.error("contractType")}>
              <FieldLabel>{tr("種類")}</FieldLabel>
              {select("contractType", [
                { value: "new", label: tr("新規の契約") },
                { value: "renewal", label: tr("契約の更新") },
              ])}
              {err("contractType")}
            </Field>
          </FieldGroup>
        )}

        {current === "customer" && (
          <FieldGroup>
            <Field invalid={!!form.error("customerId")}>
              <FieldLabel>{tr("顧客")}</FieldLabel>
              {select(
                "customerId",
                listCustomers().map((c) => ({ value: c.id, label: `${c.code} ${customerName(c)}` }))
              )}
              {err("customerId")}
            </Field>
          </FieldGroup>
        )}

        {current === "renewal" && (
          <FieldGroup>
            <Field invalid={!!form.error("renewalOf")}>
              <FieldLabel>{tr("更新する契約")}</FieldLabel>
              {select("renewalOf", renewableContracts.map((option) => ({ ...option, label: tr(option.label) })))}
              {err("renewalOf")}
            </Field>
          </FieldGroup>
        )}

        {current === "terms" && (
          <FieldGroup>
            <Field invalid={!!form.error("plan")}>
              <FieldLabel>{tr("プラン")}</FieldLabel>
              {select("plan", plans.map((option) => ({ ...option, label: tr(option.label) })))}
              {err("plan")}
            </Field>
            <Field invalid={!!seatsError || seatsStatus === "error"}>
              <div className="flex w-full max-w-72 min-w-0 items-center justify-between gap-3">
                <FieldLabel className="shrink-0">{tr("利用人数")}</FieldLabel>
                {seatsShort && (
                  <span aria-hidden="true" data-testid={`${idPrefix}-seats-result`} data-result={seatsShort.kind} className="min-w-0 truncate text-ui leading-snug text-destructive">
                    {seatsShort.text}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {/* 確認中は、入力欄の中の末尾の Loading で示す。操作の行の「確認しています」は支援技術にだけ伝える（Item 43、SaveBlockerNotice）。
                    上限と規則のエラーは、入力欄の中の末尾のエラーのアイコン、確かめられなかった場合は確かめ直すボタン（Item 50） */}
                <div className="relative w-32 max-w-full">
                  {/* フォーカスがある間は、末尾の余白を最も広い値（確かめ直すボタン）で固定する（WebKit のスクロール。forms.md） */}
                  <Input
                    {...form.inputProps("seats")}
                    id={id("seats")}
                    inputMode="numeric"
                    className={cn(seatsStatus === "error" ? "pe-14" : seatsStatus === "validating" || seatsLimit || seatsRule ? "pe-11" : undefined, "focus:pe-14")}
                  />
                  {seatsStatus === "validating" && (
                    <LoaderCircle aria-hidden="true" data-testid={`${idPrefix}-seats-checking`} className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground motion-safe:animate-spin" />
                  )}
                  {seatsStatus !== "validating" && (seatsLimit || seatsRule) && (
                    <CircleAlert aria-hidden="true" data-testid={`${idPrefix}-seats-result-icon`} className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-destructive" />
                  )}
                  {/* 確かめられなかった（通信の失敗、応答しない）：利用者の操作で確かめ直す。アイコンだけのボタンは、aria-label と Tooltip で
                      名前を示す。ポインターで押す場合は、mousedown の既定の動作を止め、フォーカスを入力欄に残す */}
                  {seatsStatus === "error" && (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={recheckSeatsLabel}
                            ref={recheckSeats}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => form.revalidate("seats")}
                            className="absolute end-1 top-1/2 -translate-y-1/2"
                            data-testid={`${idPrefix}-seats-recheck`}
                          >
                            <RotateCw aria-hidden="true" />
                          </Button>
                        }
                      />
                      <TooltipContent>{recheckSeatsLabel}</TooltipContent>
                    </Tooltip>
                  )}
                </div>
                <span className="text-body text-muted-foreground">{tr("人")}</span>
              </div>
              {seatsServerError && <FieldError data-testid={`${idPrefix}-seats-error`}>{tr(seatsServerError)}</FieldError>}
              {(seatsLimit || seatsRule) && (
                <FieldError className="sr-only" data-testid={`${idPrefix}-seats-error`}>
                  {tr(seatsError!)}
                </FieldError>
              )}
              {/* 確認中と、確かめられなかったことは、場所を取らない読み上げの領域で伝える（常に置き、文だけを変える。挿入と同時の内容は
                  読み上げられない場合がある）。入力欄の説明にもなる（Item 50） */}
              <FieldDescription role="status" className="sr-only" data-testid={`${idPrefix}-seats-check-status`}>
                {seatsStatus === "validating" ? tr("利用人数を確かめています") : seatsStatus === "error" ? tr(form.asyncMessage("seats") ?? "利用人数を確かめられませんでした") : ""}
              </FieldDescription>
            </Field>
            <Field invalid={!!form.error("start")}>
              <FieldLabelRow status={startRule.short} className="max-w-60" data-testid={`${id("start")}-label-row`}>
                <FieldLabel>{tr("開始日")}</FieldLabel>
              </FieldLabelRow>
              <FieldControl invalid={startRule.rule} className="max-w-60">
                <Input id={id("start")} type="date" required value={form.values.start} onChange={(e) => form.setValue("start", e.target.value, { commit: true })} />
              </FieldControl>
              {startRule.error}
            </Field>
          </FieldGroup>
        )}

        {current === "payment" && (
          <FieldGroup>
            <Field invalid={!!form.error("payment")}>
              <FieldLabel>{tr("支払い方法")}</FieldLabel>
              {select("payment", (form.values.plan === "enterprise" ? paymentOptions.filter((o) => o.value === "invoice").concat(form.values.payment === "card" ? [paymentOptions[1]] : []) : paymentOptions).map((option) => ({ ...option, label: tr(option.label) })))}
              {form.values.plan === "enterprise" && !form.error("payment") && <FieldDescription>{tr("エンタープライズは請求書での支払いだけです")}</FieldDescription>}
              {err("payment")}
            </Field>
            {form.isActive("billingEmail") && (
              <Field invalid={!!form.error("billingEmail")}>
                <FieldLabelRow status={billingEmailRule.short} data-testid={`${id("billingEmail")}-label-row`}>
                  <FieldLabel>{tr("請求書の送付先")}</FieldLabel>
                </FieldLabelRow>
                <FieldControl invalid={billingEmailRule.rule}>
                  <Input {...form.inputProps("billingEmail")} id={id("billingEmail")} type="email" autoComplete="email" />
                </FieldControl>
                {billingEmailRule.error}
              </Field>
            )}
            {form.isActive("cardHolder") && (
              <Field invalid={!!form.error("cardHolder")}>
                <FieldLabelRow status={cardHolderRule.short} data-testid={`${id("cardHolder")}-label-row`}>
                  <FieldLabel>{tr("カードの名義")}</FieldLabel>
                </FieldLabelRow>
                <FieldControl invalid={cardHolderRule.rule}>
                  <Input {...form.inputProps("cardHolder")} id={id("cardHolder")} autoComplete="cc-name" />
                </FieldControl>
                <FieldDescription>{tr("カードの番号は、登録の後に決済の画面で入力します")}</FieldDescription>
                {cardHolderRule.error}
              </Field>
            )}
          </FieldGroup>
        )}

        {current === "review" && (
          <div className="flex flex-col gap-8" data-testid={`${idPrefix}-review`}>
            {steps
              .filter((s) => s.id !== "type" && s.id !== "review")
              .map((s) => (
                <section key={s.id} className="flex flex-col gap-3" aria-labelledby={`${idPrefix}-review-${s.id}`}>
                  <div className="flex items-center justify-between gap-4">
                    <h3 id={`${idPrefix}-review-${s.id}`} className="text-heading">
                      {s.label}
                    </h3>
                    <Button type="button" variant="ghost" size="sm" onClick={() => flow.goTo(s.id)} aria-label={locale === "en" ? `Edit ${s.label}` : `${s.label}を変更`}>{tr("変更")}</Button>
                  </div>
                  <dl className="grid gap-x-6 gap-y-2 text-ui sm:grid-cols-[10rem_1fr]">
                    {stepFields[s.id]
                      .filter((f) => form.isActive(f))
                      .map((f) => (
                        <div key={f} className="contents">
                          <dt className="text-muted-foreground">{fields[f].label}</dt>
                          <dd>{displayValue(f, form.values, customer ? customerName(customer) : null, tr, locale)}</dd>
                        </div>
                      ))}
                  </dl>
                </section>
              ))}
          </div>
        )}

        {submitError && (
          <Alert variant={form.status === "unknown" ? "warning" : "destructive"} role="alert" data-testid={`${idPrefix}-submit-error`}>
            <AlertTitle>{form.status === "unknown" ? tr("登録されたかを確かめられていません") : tr("登録できませんでした")}</AlertTitle>
            <AlertDescription>{tr(submitError)}</AlertDescription>
          </Alert>
        )}

        <FormActions
          notice={
            <>
              <SaveBlockerNotice
                id={noticeId}
                blockers={stepBlockers}
                reason={form.status === "unknown" ? "unknown" : form.submitting ? "submitting" : form.composing ? "composing" : undefined}
                goal={current === "review" ? tr("登録できます") : tr("次へ進めます")}
                locale={locale}
                onFocusField={(name) => focusFormControl(id(name))}
                data-testid={`${idPrefix}-notice`}
              />
              {draftSavedAt && !form.isDirty && (
                <p className="text-ui text-muted-foreground" role="status">
                  {locale === "en" ? `Draft saved at ${draftSavedAt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}` : `${draftSavedAt.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}に下書きを保存しました`}</p>
              )}
            </>
          }
        >
          <Button type="button" variant="ghost" onClick={onCancel} disabled={form.submitting}>{tr("キャンセル")}</Button>
          <Button type="button" variant="secondary" loading={draftSaving} disabled={form.submitting} onClick={() => void saveAsDraft()}>{tr("下書きを保存")}</Button>
          {!flow.isFirst && (
            <Button type="button" variant="secondary" disabled={form.submitting} onClick={() => flow.back()} data-testid={`${idPrefix}-back`}>{tr("戻る")}</Button>
          )}
          {current === "review" ? (
            <Button type="submit" loading={form.submitting} disabled={!form.canSubmit} focusableWhenDisabled aria-describedby={noticeId} data-testid={`${idPrefix}-submit`}>{tr("契約を登録する")}</Button>
          ) : (
            <Button type="submit" disabled={!flow.canNext} focusableWhenDisabled aria-describedby={noticeId} data-testid={`${idPrefix}-next`}>{tr("次へ")}</Button>
          )}
        </FormActions>
      </form>
    </div>
  )
}

function displayValue(name: keyof ContractValues, v: ContractValues, customer: string | null, tr: (text: string) => string, locale: "ja" | "en") {
  switch (name) {
    case "customerId":
      return customer ?? "—"
    case "renewalOf":
      return tr(renewableContracts.find((c) => c.value === v.renewalOf)?.label ?? "—")
    case "plan":
      return tr(plans.find((p) => p.value === v.plan)?.label ?? "—")
    case "seats":
      return locale === "en" ? `${v.seats} people` : `${v.seats} 人`
    case "start":
      return locale === "en" ? v.start : v.start.replaceAll("-", "/")
    case "payment":
      return tr(paymentOptions.find((p) => p.value === v.payment)?.label ?? "—")
    default:
      return String(v[name] ?? "")
  }
}

/** 検品と資料のために、提供を終えたプランを含む下書きを作る（再開の時点での再検証を確かめる） */
export function seedStaleDraft(draftKey: string) {
  return saveDraft(draftKey, {
    values: { ...emptyContract, contractType: "new", customerId: "cu-1", plan: "basic-2025", seats: "12", start: "2026-12-01" },
    flow: { current: "terms", reached: ["type", "customer", "terms"], completed: ["type", "customer"] },
  } satisfies Draft)
}
