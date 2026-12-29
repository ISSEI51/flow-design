"use client"

import * as React from "react"
import { usePageLocale, usePageText } from "./locale"
import { PageLocaleProvider } from "./locale"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxStatus,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxSearch,
} from "@/components/ui/combobox"
import { Field, FieldControl, FieldDescription, FieldError, FieldGroup, FieldItem, FieldLabel, FieldLabelRow, FieldLegend, FieldOptionalMark, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Skeleton } from "@/components/ui/skeleton"
import { AccessState } from "@/patterns/access-state"
import { DataRegionError } from "@/patterns/data-states"
import { FormActions, SaveBlockerNotice, focusFormControl } from "@/patterns/form-layout"
import { stableKey, submitOnEnter, useFormState, type FormFields, type FormSaveResult } from "@/patterns/form-state"
import { PageHeader, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { useStepFlow, type StepDefinition } from "@/patterns/step-flow"
import { Stepper } from "@/patterns/stepper"
import { useUnsavedChanges } from "@/patterns/unsaved-changes"

// Flow Design Pages：Multi-step Registration（Workflows）
// 既存の顧客に、契約を登録する。顧客の選択 → 契約の内容 → 確認 → 登録。
// 定義と判断基準は docs/web/pages/multi-step-registration.md を参照。
//
// この Page が持つもの
// - 手順の状態（useStepFlow）、入力の値と検証（useFormState）、未保存の変更の確認（useUnsavedChanges）。
// - 次へは、現在の手順の入力が完了しているときだけ押せる。戻るはいつでも押せ、入力は残る。完了した手順へは Stepper から移れる。
// - プランを変えると、追加の席数の上限を確かめ直す（値は消さない。上限を超えた理由を示す）。
// - 最終の送信は 1 回だけ行う（handleSubmit）。確定した失敗だけをもう一度登録できる状態にする。
//   送信の処理が例外を投げた場合は、結果が不明として扱い、照会（onCheckUnknown）が終わるまで送り直さない。
//
// この Page が持たないもの（製品の責務。props で受け取る）
// - 顧客の検索、プランと契約期間の一覧、月額の計算、開始日の範囲（製品の契約の規則）。
// - 登録の API、冪等キー（operationId）、送信の直前の認可の確認、顧客の版の照合、結果の照会。
// - 画面の移動（登録の後の移動先、キャンセル）。ルーターに依存しない。

export type RegistrationCustomer = {
  id: string
  name: string
  /** 選択肢と確認に添える補足（地域、担当者など） */
  detail?: string
  /** 選んだ時点の顧客の版。登録の要求で照合する（手続きの途中の変更を検出する） */
  version: number
}

export type RegistrationPlan = {
  id: string
  name: string
  /** 追加できる席数の上限（この値を含む） */
  maxExtraSeats: number
}

export type RegistrationTerm = { id: string; label: string }

export type ContractRegistrationValues = {
  customer: RegistrationCustomer | null
  planId: string | null
  /** 追加の席数（入力した文字列。空欄は 0） */
  extraSeats: string
  termId: string | null
  /** 開始日（YYYY-MM-DD） */
  startDate: string
}

/** 登録の要求の内容（検証が終わった値） */
export type ContractRegistrationInput = { customer: RegistrationCustomer; planId: string; extraSeats: number; termId: string; startDate: string }

type FieldName = keyof ContractRegistrationValues

/**
 * 登録の結果（onSubmit の戻り値）。例外を投げた場合は、結果が不明として扱う（処理されなかったと断定しない）。
 * - invalid：処理されていない（入力の拒否、顧客の変更、アーカイブ済み）。customer に最新の顧客を渡すと、確認の表示を置き換える
 * - failed：処理されていない（権限がない、見つからない）。入力は残る
 */
export type ContractRegistrationResult =
  | { status: "success"; contractId: string }
  | { status: "invalid"; fieldErrors?: Partial<Record<FieldName, string>>; formError?: string; customer?: RegistrationCustomer }
  | { status: "failed"; formError: string }

/** 結果が不明の登録の照会（onCheckUnknown の戻り値）。例外を投げた場合は、結果が不明のまま */
export type ContractRegistrationCheck =
  /** 登録されていた。contractId は、現在の権限で確かめられない場合は null */
  | { state: "registered"; contractId: string | null }
  /** 届いていなかった。もう一度登録できる */
  | { state: "not-registered" }
  /** 拒否されていた */
  | { state: "rejected"; message: string }

/**
 * この画面を利用できるか。製品が、現在の認可から決める。
 * granted の restriction：最終の登録と顧客の検索を止める理由（認可の再確認中など）。入力した値の表示と手順の移動は止めない。
 * onRetry：認可の再確認に失敗した場合に、確かめ直す操作
 */
export type RegistrationAccess =
  | { status: "checking" }
  | { status: "error"; onRetry: () => void }
  | { status: "forbidden" }
  | { status: "granted"; restriction: string | null; onRetry?: () => void }

/** 最初に選んでおく顧客（顧客の詳細から開いた場合） */
export type RegistrationInitialCustomer =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; customer: RegistrationCustomer }
  | { status: "not-found" }
  | { status: "error"; onRetry: () => void }

export type MultiStepRegistrationProps = {
  /** Display language; omitted for existing Japanese integrations. */
  locale?: "ja" | "en"
  /** ページの見出し */
  title?: string
  /** 権限がない場合の見出し */
  forbiddenTitle?: string
  access: RegistrationAccess
  initialCustomer: RegistrationInitialCustomer
  /** 顧客の検索（サーバー側の検索）。登録できる顧客だけを返す */
  searchCustomers: (query: string, signal: AbortSignal) => Promise<RegistrationCustomer[]>
  plans: readonly RegistrationPlan[]
  terms: readonly RegistrationTerm[]
  /** 月額の見積もり。計算できない場合は null。登録の時点の月額は、サーバーが決める */
  quote: (planId: string, extraSeats: number) => number | null
  formatFee: (fee: number) => string
  /** 開始日に選べる範囲（YYYY-MM-DD。両端を含む） */
  startDateRange: { min: string; max: string }
  /** 開始日の初期値（YYYY-MM-DD） */
  defaultStartDate?: string
  onSubmit: (input: ContractRegistrationInput) => Promise<ContractRegistrationResult>
  onCheckUnknown: () => Promise<ContractRegistrationCheck>
  /**
   * 登録が確定した後に呼ぶ（未保存の変更がない状態で呼ぶ）。製品が、登録した対象の画面へ移る。
   * 照会で登録されていたとわかり、送信の後に入力を変えていた場合は、登録された内容を示し、利用者が「登録した契約を見る」を押したときに呼ぶ
   */
  onRegistered: (result: { contractId: string | null; customer: RegistrationCustomer }) => void
  /** 登録をやめる（前の画面へ戻る）。未保存の変更の確認は、製品のルーターの移動が行う */
  onCancel: () => void
  /** 要素の id の接頭辞（同じ画面に 2 つ置く場合に変える） */
  idPrefix?: string
}

type StepId = "customer" | "terms" | "review"

const steps: StepDefinition<StepId>[] = [
  { id: "customer", label: "顧客" },
  { id: "terms", label: "契約の内容" },
  { id: "review", label: "確認" },
]

const stepFields: Record<StepId, FieldName[]> = {
  customer: ["customer"],
  terms: ["planId", "extraSeats", "termId", "startDate"],
  review: [],
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const SEATS = /^\d{1,6}$/
const formatDay = (value: string, locale: "ja" | "en" = "ja") => {
  const [year, month, day] = value.split("-")
  return locale === "en" ? `${month}/${day}/${year}` : value.replaceAll("-", "/")
}
const seatsOf = (text: string) => (text.trim() === "" ? 0 : Number(text.trim()))

function MultiStepRegistration(props: MultiStepRegistrationProps) {
  return <PageLocaleProvider locale={props.locale}><MultiStepRegistrationBody {...props} /></PageLocaleProvider>
}

function MultiStepRegistrationBody({ title = "契約の登録", forbiddenTitle = "契約を登録する権限がありません", access, initialCustomer, idPrefix = "registration", ...rest }: MultiStepRegistrationProps) {
  const t = usePageText()
  title = t(title)
  forbiddenTitle = t(forbiddenTitle)
  const granted = access.status === "granted"
  // 入力のフォームは、最初の顧客が決まった後に 1 回だけ作る。その後に initialCustomer が変わっても（製品が取得し直した）、作り直さない。
  // 認可の確認と権限の喪失の間は隠すだけにし、入力を捨てない（同じ利用者のまま権限が戻った場合に、入力を続けられる。
  // 別の利用者と組織では、製品が画面ごと作り直す）
  const [start, setStart] = React.useState<{ customer: RegistrationCustomer | null; missing: boolean } | null>(null)
  // 見出しの補足に、選んでいる顧客の名前を示す（どの顧客の契約かを、すべての手順で確かめられる）。権限を確かめている間は示さない
  const [customerName, setCustomerName] = React.useState<string | null>(null)
  if (start === null && granted && (initialCustomer.status === "none" || initialCustomer.status === "ready" || initialCustomer.status === "not-found")) {
    setStart({ customer: initialCustomer.status === "ready" ? initialCustomer.customer : null, missing: initialCustomer.status === "not-found" })
  }
  return (
    <PageLayout width="focused" data-testid={idPrefix}>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{title}</PageHeaderTitle>
          {granted && customerName && <PageHeaderDescription data-testid={`${idPrefix}-customer-name`}>{customerName}</PageHeaderDescription>}
        </PageHeaderContent>
      </PageHeader>
      {access.status === "checking" && <LoadingForm label={t("権限を確認しています")} />}
      {access.status === "error" && <DataRegionError retryLabel={t("再試行")} title={t("権限を確認できませんでした")} onRetry={access.onRetry} data-testid={`${idPrefix}-access-error`} />}
      {access.status === "forbidden" && (
        <AccessState
          kind="forbidden"
          headingLevel={2}
          title={forbiddenTitle}
          description={t("必要な場合は、組織の管理者に権限を依頼してください。")}
          actions={
            <Button variant="secondary" onClick={rest.onCancel}>
              {t("戻る")}
            </Button>
          }
          data-testid={`${idPrefix}-forbidden`}
        />
      )}
      {granted && !start && initialCustomer.status === "loading" && <LoadingForm label={t("顧客を読み込んでいます")} />}
      {granted && !start && initialCustomer.status === "error" && (
        <DataRegionError retryLabel={t("再試行")} title={t("顧客を読み込めませんでした")} onRetry={initialCustomer.onRetry} data-testid={`${idPrefix}-customer-error`} />
      )}
      {start && (
        <div hidden={!granted} className={granted ? undefined : "hidden"}>
          <RegistrationForm
            {...rest}
            idPrefix={idPrefix}
            initialCustomer={start.customer}
            initialMissing={start.missing}
            restriction={granted ? access.restriction : t("権限を確認できていないため、登録できません")}
            onRetryAccess={granted ? access.onRetry : undefined}
            title={title}
            onCustomerName={setCustomerName}
          />
        </div>
      )}
    </PageLayout>
  )
}

function LoadingForm({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-8" aria-busy="true">
      <p role="status" className="sr-only">
        {label}
      </p>
      <Skeleton className="h-10 w-full" />
      <div className="flex flex-col gap-4">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  )
}

type FormProps = Omit<MultiStepRegistrationProps, "title" | "forbiddenTitle" | "access" | "initialCustomer" | "idPrefix"> & {
  title: string
  idPrefix: string
  initialCustomer: RegistrationCustomer | null
  initialMissing: boolean
  restriction: string | null
  onRetryAccess?: () => void
  onCustomerName: (name: string | null) => void
}

function RegistrationForm({
  title,
  idPrefix,
  initialCustomer,
  initialMissing,
  restriction,
  onRetryAccess,
  searchCustomers,
  plans,
  terms,
  quote,
  formatFee,
  startDateRange,
  defaultStartDate = "",
  onSubmit,
  onCheckUnknown,
  onRegistered,
  onCancel,
  onCustomerName,
}: FormProps) {
  const t = usePageText()
  const locale = usePageLocale()
  const fields = React.useMemo<FormFields<ContractRegistrationValues>>(
    () => ({
      customer: { label: t("顧客"), required: true, requiredMessage: t("顧客を選んでください") },
      planId: {
        label: t("プラン"),
        required: true,
        requiredMessage: t("プランを選んでください"),
        validate: (v) => (plans.some((p) => p.id === v) ? null : t("選んでいたプランは提供していません。別のプランを選んでください")),
      },
      extraSeats: {
        label: t("追加の席数"),
        validate: (v, all) => {
          const text = v.trim()
          if (text !== "" && !SEATS.test(text)) return t("追加の席数は 0 以上の整数で入力してください")
          const plan = plans.find((p) => p.id === all.planId)
          // 上限はプランで決まる。プランを変えると、席数が同じでも確かめ直す（値は消さない）
          if (plan && seatsOf(text) > plan.maxExtraSeats) return t(`${plan.name}の追加の席数は ${plan.maxExtraSeats} 席までです。プランか席数を変えてください`)
          return null
        },
      },
      termId: {
        label: t("契約期間"),
        required: true,
        requiredMessage: t("契約期間を選んでください"),
        validate: (v) => (terms.some((t) => t.id === v) ? null : t("契約期間を選び直してください")),
      },
      startDate: {
        label: t("開始日"),
        required: true,
        requiredMessage: t("開始日を入力してください"),
        validate: (v) =>
          !DATE.test(v)
            ? t("日付の形式が正しくありません")
            : v < startDateRange.min || v > startDateRange.max
              ? locale === "en" ? `Enter a start date from ${formatDay(startDateRange.min, locale)} through ${formatDay(startDateRange.max, locale)}.` : t(`開始日は ${formatDay(startDateRange.min)} から ${formatDay(startDateRange.max)} までの日付を入力してください`)
              : null,
      },
    }),
    [plans, terms, startDateRange.min, startDateRange.max, t, locale]
  )
  const [initialValues] = React.useState<ContractRegistrationValues>(() => ({ customer: initialCustomer, planId: null, extraSeats: "0", termId: null, startDate: defaultStartDate }))
  const form = useFormState<ContractRegistrationValues>({ initialValues, fields, locale })
  const blocked = new Set(form.blockers.map((b) => b.name))
  const isComplete = (id: StepId) => !stepFields[id].some((f) => blocked.has(f))
  // 顧客の詳細から開いた場合は、顧客の手順を完了として、契約の内容から始める（顧客は戻って変えられる）
  const flow = useStepFlow<StepId>({ steps: steps.map((step) => ({ ...step, label: t(step.label) })), isComplete, initial: initialCustomer ? { current: "terms", reached: ["customer", "terms"], completed: ["customer"] } : undefined })
  const current = flow.current ?? "customer"
  const id = (name: FieldName) => `${idPrefix}-${name}`
  const noticeId = `${idPrefix}-notice`

  // 登録が確定した：未保存の変更がない状態を commit した後に、製品へ知らせる（移動の確認を出さない）
  // changed：照会で登録されていたとわかったが、送信の後に入力を変えていた（変えた値は登録されていない）。この場合は自動で移らない
  // sent：登録された内容（送信した時点の値）
  const [registered, setRegistered] = React.useState<{ contractId: string | null; customer: RegistrationCustomer; changed?: boolean; sent?: ContractRegistrationValues } | null>(null)
  const onRegisteredRef = React.useRef(onRegistered)
  React.useEffect(() => {
    onRegisteredRef.current = onRegistered
  })

  // 登録された内容を示している間は、登録された顧客の名前（送信した時点の値）を示す
  const selectedName = (registered?.changed ? registered.sent?.customer?.name : form.values.customer?.name) ?? null
  React.useEffect(() => onCustomerName(selectedName), [selectedName, onCustomerName])

  const unknown = form.status === "unknown"
  useUnsavedChanges({
    // 登録の後は、未保存の変更として扱わない（送信の後に変えた値は登録されていないことを、画面で示す）
    dirty: (form.isDirty || unknown) && !registered,
    saving: form.submitting,
    unknown,
    label: title,
    revision: form.revision,
    onDiscard: form.discard,
  })
  // useUnsavedChanges の後に置く：同じ commit の effect は宣言の順に動くため、未保存の変更がない状態を登録した後に移動する
  React.useEffect(() => {
    if (registered && !registered.changed) onRegisteredRef.current(registered)
  }, [registered])

  // 照会の状態。照会の結果は、結果が不明の状態を解く（resolveUnknown）
  const [checking, setChecking] = React.useState(false)
  const [checkMessage, setCheckMessage] = React.useState<{ tone: "status" | "alert"; text: string } | null>(null)
  // 照会が終わると「登録されたかを確認」のボタンはなくなる。フォーカスを、照会の結果の文へ移す。「契約を登録する」へは移さない
  // （応答を待つ間にもう一度押した Enter で、登録を送る）
  const checkResult = React.useRef<HTMLParagraphElement>(null)
  const refocus = React.useRef(false)
  // 登録された内容の表示に変わったら、その見出しへフォーカスを移す（押した「登録されたかを確認」はなくなる）
  const registeredHeading = React.useRef<HTMLHeadingElement>(null)
  const changedRegistration = registered?.changed === true
  React.useEffect(() => {
    const active = document.activeElement
    if (changedRegistration && (!active || active === document.body)) registeredHeading.current?.focus()
  }, [changedRegistration])
  React.useEffect(() => {
    if (unknown || !refocus.current) return
    refocus.current = false
    // 押した「登録されたかを確認」がなくなり、フォーカスが本文（body）に落ちた場合だけ移す（利用者が移したフォーカスを奪わない）
    const active = document.activeElement
    if (active && active !== document.body) return
    ;(checkResult.current ?? document.getElementById(`${idPrefix}-heading`))?.focus()
  }, [unknown, idPrefix])

  // 送信の結果で、最新の顧客を受け取った場合（版の照合で変更を検出した）。結果を反映した後に、確認の表示を置き換える
  const latestCustomer = React.useRef<RegistrationCustomer | null>(null)
  const submit = form.handleSubmit(
    async (_values, { values }): Promise<FormSaveResult<ContractRegistrationValues>> => {
      setCheckMessage(null)
      const input: ContractRegistrationInput = { customer: values.customer!, planId: values.planId!, extraSeats: seatsOf(values.extraSeats), termId: values.termId!, startDate: values.startDate }
      // 例外は捕まえない（結果が不明として、useFormState が扱う）
      const result = await onSubmit(input)
      if (result.status === "success") {
        setRegistered({ contractId: result.contractId, customer: input.customer })
        return { status: "success" }
      }
      if (result.status === "failed") return { status: "failed", formError: result.formError }
      latestCustomer.current = result.customer ?? null
      return { status: "invalid", fieldErrors: result.fieldErrors, formError: result.formError }
    },
    {
      // 最終の送信の前に、すべての手順を確かめ直す。完了していない手順があれば、そこへ移る
      onBlocked: () => {
        const target = flow.firstIncomplete()
        if (target) flow.goTo(target)
      },
    }
  )

  const register = async () => {
    if (restriction) return
    await submit()
    const latest = latestCustomer.current
    latestCustomer.current = null
    if (latest) form.setValue("customer", latest, { commit: true })
  }

  // サーバーが項目のエラーを返した場合は、その項目の手順へ戻る（戻る操作は、完了の状態に関係なく行える）
  const serverStep = (["customer", "terms"] as const).find((s) => stepFields[s].some((f) => form.status === "failed" && blocked.has(f) && form.error(f)))
  React.useEffect(() => {
    if (current === "review" && serverStep) flow.goTo(serverStep)
  }, [current, serverStep, flow])

  const checkUnknown = async () => {
    if (checking || !unknown) return
    setChecking(true)
    setCheckMessage(null)
    try {
      const result = await onCheckUnknown()
      refocus.current = true
      if (result.state === "registered") {
        const sent = form.submittedValues
        const changed = sent !== null && stableKey(sent) !== stableKey(form.values)
        form.resolveUnknown({ saved: true })
        setRegistered({ contractId: result.contractId, customer: sent?.customer ?? form.values.customer!, changed, sent: sent ?? undefined })
      } else if (result.state === "not-registered") {
        form.resolveUnknown({ saved: false })
        setCheckMessage({ tone: "status", text: t("登録されていませんでした。内容を確かめて、もう一度登録できます。") })
      } else {
        form.resolveUnknown({ saved: false })
        setCheckMessage({ tone: "alert", text: t(`登録されていませんでした。${result.message}`) })
      }
    } catch {
      // 照会の結果も受け取れなかった：結果は不明のまま。送り直さない
      setCheckMessage({ tone: "alert", text: t("確認できませんでした。時間をおいて、もう一度確認してください。") })
    } finally {
      setChecking(false)
    }
  }

  // 次へ、または確認の手順では登録。完了していない場合は、この手順の項目だけエラーを示し、最初の問題の項目へ移る
  const stepBlockers = form.blockers.filter((b) => stepFields[current].includes(b.name))
  const advance = () => {
    if (current === "review") void register()
    else if (!flow.next()) {
      form.reveal(stepFields[current])
      const first = stepBlockers[0]
      if (first) focusFormControl(id(first.name))
    }
  }

  const plan = plans.find((p) => p.id === form.values.planId) ?? null
  const term = terms.find((t) => t.id === form.values.termId) ?? null
  const seatsError = form.error("extraSeats")
  const fee = plan && fields.extraSeats.validate?.(form.values.extraSeats, form.values) === null ? quote(plan.id, seatsOf(form.values.extraSeats)) : null
  const err = (name: FieldName) => {
    const e = form.error(name)
    return e ? <FieldError data-testid={`${id(name)}-error`}>{e}</FieldError> : null
  }
  const busy = form.submitting || checking || registered !== null
  // 追加の席数と開始日の規則のエラーは、配置を変えずに示す（Item 50。Record Create の会社名と同じ）。入力中と日付を変えた時点で
  // 現れるため、入力欄の下に文を足すと、下の選択肢、月額、次へが動く。ラベルの行の終わりの短い文（直し方）、入力欄の中のアイコン、
  // 全文は入力欄の説明（sr-only の FieldError）。規則のエラーかは値で決める（サーバーのエラーは、入力欄の下に示す）。
  // 短い文は、入力欄の近くの文がすでに規則を示す場合は置かない（席数の上限は、下の説明が示す。日付の形式は、日付の入力欄が示す）
  const seatsText = form.values.extraSeats.trim()
  const seatsRule = seatsError === null ? null : seatsText !== "" && !SEATS.test(seatsText) ? ("whole-number" as const) : plan && seatsOf(seatsText) > plan.maxExtraSeats ? ("max" as const) : null
  const startError = form.error("startDate")
  const startValue = form.values.startDate
  const startRule = startError === null ? null : startValue === "" ? ("required" as const) : !DATE.test(startValue) ? ("format" as const) : startValue < startDateRange.min || startValue > startDateRange.max ? ("range" as const) : null
  const seatsShort = seatsRule === "whole-number" ? (locale === "en" ? "Digits only" : "半角数字で入力") : null
  const startShort =
    startRule === "required"
      ? locale === "en" ? "Required" : "入力してください"
      : startRule === "range"
        ? locale === "en" ? `${formatDay(startDateRange.min, locale)}–${formatDay(startDateRange.max, locale)}` : `${formatDay(startDateRange.min)}〜${formatDay(startDateRange.max)}`
        : null

  // 照会で「登録されていた」とわかったが、送信の後に入力を変えていた：登録された内容（送信した時点の値）だけを示す。
  // 変えた値の入力は続けさせない（登録は終わっている）。自動では移らず、利用者が登録した契約を開く
  if (registered?.changed && registered.sent) {
    const sent = registered.sent
    const sentPlan = plans.find((p) => p.id === sent.planId)
    const sentFee = sentPlan ? quote(sentPlan.id, seatsOf(sent.extraSeats)) : null
    return (
      <div className="flex min-w-0 flex-col gap-6" data-step="registered" data-testid={`${idPrefix}-registered-changed`}>
        <h2 ref={registeredHeading} tabIndex={-1} className="text-section outline-none">
          {t("契約は登録されていました")}
        </h2>
        <p className="text-body [word-break:auto-phrase]">{t("登録されたのは、送信した時点の次の内容です。送信の後に変えた内容は、登録されていません。")}</p>
        <dl className="grid gap-x-6 gap-y-2 text-ui sm:grid-cols-[10rem_minmax(0,1fr)]">
          <ReviewItem label={t("会社名")}>{sent.customer?.name ?? "—"}</ReviewItem>
          <ReviewItem label={t("プラン")}>{sentPlan?.name ?? "—"}</ReviewItem>
          <ReviewItem label={t("追加の席数")}>{seatsOf(sent.extraSeats)} {locale === "en" ? (seatsOf(sent.extraSeats) === 1 ? "seat" : "seats") : t("席")}</ReviewItem>
          <ReviewItem label={t("契約期間")}>{terms.find((t) => t.id === sent.termId)?.label ?? "—"}</ReviewItem>
          <ReviewItem label={t("開始日")}>{sent.startDate ? formatDay(sent.startDate, locale) : "—"}</ReviewItem>
          <ReviewItem label={t("月額")}>{sentFee === null ? "—" : formatFee(sentFee)}</ReviewItem>
        </dl>
        <div>
          <Button onClick={() => onRegistered(registered)} data-testid={`${idPrefix}-open-registered`}>
            {t("登録した契約を見る")}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-8" data-step={current} data-status={form.status}>
      <Stepper
        {...(locale === "en" ? { labels: { status: { complete: "(Complete)", current: "(Current step)", "needs-review": "(Needs review)", upcoming: "(Not complete)" }, future: "More steps may follow", position: (position: number, total: number | null) => total === null ? `Step ${position}` : `Step ${position} of ${total}`, current: "Current step", currentNamed: (label: string) => `Current step: ${label}`, allSteps: "All steps" } } : {})}
        items={flow.items}
        total={flow.total}
        // 登録の処理中と、登録の後は、手順を移らない
        onSelect={busy ? undefined : (sid) => flow.goTo(sid)}
        currentLabel="hidden"
        aria-label={t("契約の登録の手順")}
        data-testid={`${idPrefix}-stepper`}
      />
      <form
        noValidate
        className="flex min-w-0 flex-col gap-8"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) advance()
        }}
        onKeyDown={(e) => submitOnEnter(e, () => !busy && advance())}
      >
        <h2 ref={flow.headingRef} id={`${idPrefix}-heading`} tabIndex={-1} className="text-section outline-none" data-testid={`${idPrefix}-heading`}>
          {steps.find((s) => s.id === current) && t(steps.find((s) => s.id === current)!.label)}
        </h2>

        {current === "customer" && (
          <FieldGroup>
            {initialMissing && !form.values.customer && (
              <Alert variant="warning" data-testid={`${idPrefix}-initial-missing`}>
                <AlertTitle>{t("指定された顧客が見つかりません")}</AlertTitle>
                <AlertDescription>{t("削除されたか、表示する権限がない可能性があります。登録する顧客を選んでください。")}</AlertDescription>
              </Alert>
            )}
            <CustomerField
              id={id("customer")}
              value={form.values.customer}
              invalid={!!form.error("customer")}
              // 認可の確認中は、検索しない（新しい候補を表示しない）。選んだ顧客は、利用者が選んだ値のまま示す
              disabled={busy || !!restriction}
              search={searchCustomers}
              onChange={(customer) => form.setValue("customer", customer, { commit: true })}
              error={err("customer")}
            />
            {restriction && !onRetryAccess && (
              <p className="text-ui text-muted-foreground" data-testid={`${idPrefix}-search-restriction`}>
                {restriction}
              </p>
            )}
          </FieldGroup>
        )}

        {current === "terms" && (
          <FieldGroup>
            <Field invalid={!!form.error("planId")}>
              <FieldSet render={<RadioGroup value={form.values.planId} onValueChange={(v) => form.setValue("planId", v as string, { commit: true })} />}>
                <FieldLegend variant="label">{t("プラン")}</FieldLegend>
                <div className="flex flex-col gap-1" id={id("planId")}>
                  {plans.map((p) => {
                    const base = quote(p.id, 0)
                    return (
                      <FieldItem key={p.id}>
                        <RadioGroupItem value={p.id} data-testid={`${id("planId")}-${p.id}`} />
                        <FieldLabel className="flex flex-wrap items-center gap-x-3">
                          <span>{p.name}</span>
                          {base !== null && <span className="text-ui font-normal text-muted-foreground tabular-nums">{locale === "en" ? `From ${formatFee(base)} per month` : <>{t("月額")} {formatFee(base)}{t("から")}</>}</span>}
                        </FieldLabel>
                      </FieldItem>
                    )
                  })}
                </div>
              </FieldSet>
              {err("planId")}
            </Field>
            <Field invalid={!!seatsError}>
              <FieldLabelRow status={seatsShort} className="max-w-80" data-testid={`${id("extraSeats")}-label-row`}>
                <FieldLabel htmlFor={id("extraSeats")}>
                  {/* 英語では "Optional" を渡す（FieldOptionalMark の既定の「任意」は日本語。Pages の FieldOptionalMark は、英語ではすべて "Optional"） */}
                  {t("追加の席数")} <FieldOptionalMark>{locale === "en" ? "Optional" : "任意"}</FieldOptionalMark>
                </FieldLabel>
              </FieldLabelRow>
              <div className="flex items-center gap-2">
                <FieldControl invalid={seatsRule !== null} className="w-full max-w-32">
                  <Input
                    {...form.inputProps("extraSeats")}
                    // 上限を超えた理由は、入力の間から示す（Blur で理由が現れて配置がずれ、次に押した選択肢を外さないため）
                    onChange={(e) => {
                      form.inputProps("extraSeats").onChange(e)
                      form.reveal(["extraSeats"])
                    }}
                    id={id("extraSeats")} inputMode="numeric" autoComplete="off" data-testid={id("extraSeats")} />
                </FieldControl>
                <span className="text-body text-muted-foreground">{locale === "en" ? "seats" : t("席")}</span>
              </div>
              {/* 上限の説明は、エラーの間も置き換えない（上限を超えたエラーの直し方を示す。文の長さが変わって下が動かない） */}
              {plan && <FieldDescription>{locale === "en" ? `You can add up to ${plan.maxExtraSeats} ${plan.maxExtraSeats === 1 ? "seat" : "seats"} to ${plan.name}.` : <>{plan.name}{t("は")} {plan.maxExtraSeats} {t("席まで追加できます")}</>}</FieldDescription>}
              {seatsError && <FieldError className={seatsRule ? "sr-only" : undefined} data-testid={`${id("extraSeats")}-error`}>{seatsError}</FieldError>}
            </Field>
            <Field invalid={!!form.error("termId")}>
              <FieldSet render={<RadioGroup value={form.values.termId} onValueChange={(v) => form.setValue("termId", v as string, { commit: true })} />}>
                <FieldLegend variant="label">{t("契約期間")}</FieldLegend>
                <div className="flex flex-wrap gap-x-6 gap-y-1" id={id("termId")}>
                  {terms.map((t) => (
                    <FieldItem key={t.id}>
                      <RadioGroupItem value={t.id} data-testid={`${id("termId")}-${t.id}`} />
                      <FieldLabel>{t.label}</FieldLabel>
                    </FieldItem>
                  ))}
                </div>
              </FieldSet>
              {err("termId")}
            </Field>
            <Field invalid={!!startError}>
              <FieldLabelRow status={startShort} className="max-w-80" data-testid={`${id("startDate")}-label-row`}>
                <FieldLabel htmlFor={id("startDate")}>{t("開始日")}</FieldLabel>
              </FieldLabelRow>
              <FieldControl invalid={startRule !== null} className="max-w-60">
                <Input
                  id={id("startDate")}
                  type="date"
                  required
                  min={startDateRange.min}
                  max={startDateRange.max}
                  value={form.values.startDate}
                  onChange={(e) => form.setValue("startDate", e.target.value, { commit: true })}
                  onBlur={() => form.blur("startDate")}
                  data-testid={id("startDate")}
                />
              </FieldControl>
              {startError && <FieldError className={startRule ? "sr-only" : undefined} data-testid={`${id("startDate")}-error`}>{startError}</FieldError>}
            </Field>
            <dl className="flex items-baseline gap-3" data-testid={`${idPrefix}-fee`}>
              <dt className="text-ui text-muted-foreground">{t("月額")}</dt>
              <dd className="text-heading tabular-nums">{fee === null ? "—" : formatFee(fee)}</dd>
            </dl>
          </FieldGroup>
        )}

        {current === "review" && (
          <div className="flex flex-col gap-8" data-testid={`${idPrefix}-review`}>
            <ReviewSection title={t("顧客")} idPrefix={idPrefix} step="customer" disabled={busy} onChange={(s) => flow.goTo(s)}>
              <ReviewItem label={t("会社名")}>
                {form.values.customer?.name ?? "—"}
                {form.values.customer?.detail && <span className="block text-muted-foreground">{form.values.customer.detail}</span>}
              </ReviewItem>
            </ReviewSection>
            <ReviewSection title={t("契約の内容")} idPrefix={idPrefix} step="terms" disabled={busy} onChange={(s) => flow.goTo(s)}>
              <ReviewItem label={t("プラン")}>{plan?.name ?? "—"}</ReviewItem>
              <ReviewItem label={t("追加の席数")}>{seatsOf(form.values.extraSeats)} {locale === "en" ? (seatsOf(form.values.extraSeats) === 1 ? "seat" : "seats") : t("席")}</ReviewItem>
              <ReviewItem label={t("契約期間")}>{term?.label ?? "—"}</ReviewItem>
              <ReviewItem label={t("開始日")}>{form.values.startDate ? formatDay(form.values.startDate, locale) : "—"}</ReviewItem>
              <ReviewItem label={t("月額")}>{fee === null ? "—" : formatFee(fee)}</ReviewItem>
            </ReviewSection>
          </div>
        )}

        {unknown ? (
          // 結果が不明：失敗としてではなく、確かめる操作のある注意として示す。確かめるまで、送り直さない
          <Alert variant="warning" role="alert" data-testid={`${idPrefix}-unknown`}>
            <AlertTitle className="[word-break:auto-phrase]">{t("登録されたかを確認できていません")}</AlertTitle>
            <AlertDescription className="[word-break:auto-phrase]">{t("応答を受け取れませんでした。登録されている場合があります。「登録されたかを確認」で確かめてください。")}</AlertDescription>
            <AlertAction>
              <Button size="sm" variant="secondary" onClick={() => void checkUnknown()} loading={checking} data-testid={`${idPrefix}-check`}>
                {t("登録されたかを確認")}
              </Button>
            </AlertAction>
          </Alert>
        ) : (
          form.formError && (
            <Alert variant="destructive" role="alert" data-testid={`${idPrefix}-error`}>
              <AlertTitle>{t("登録できませんでした")}</AlertTitle>
              <AlertDescription className="[word-break:auto-phrase]">{form.formError}</AlertDescription>
            </Alert>
          )
        )}
        <div className="flex flex-col gap-1 text-ui empty:hidden">
          {checkMessage?.tone === "status" && (
            <p ref={checkResult} tabIndex={-1} role="status" className="rounded-xs outline-none focus-visible:focus-ring" data-testid={`${idPrefix}-check-status`}>
              {checkMessage.text}
            </p>
          )}
          {checkMessage?.tone === "alert" && (
            <p ref={checkResult} tabIndex={-1} role="alert" className="rounded-xs text-destructive outline-none focus-visible:focus-ring" data-testid={`${idPrefix}-check-alert`}>
              {checkMessage.text}
            </p>
          )}
          {registered && !registered.changed && (
            <p role="status" data-testid={`${idPrefix}-registered`}>
              {t("契約を登録しました")}
            </p>
          )}
        </div>

        {restriction && onRetryAccess && (
          // 認可の再確認に失敗した：理由と、確かめ直す操作（ボタンの説明の領域の外に置く）
          // 確認の手順では、理由の文は登録のボタンの説明（notice）にある。ほかの手順では、ここに示す（Import と同じ）
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid={`${idPrefix}-access-retry`}>
            {current !== "review" && <p className="text-ui text-muted-foreground">{restriction}</p>}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                onRetryAccess()
                // 押したボタンは、確認が始まるとなくなる。手順の見出しへフォーカスを移す
                document.getElementById(`${idPrefix}-heading`)?.focus()
              }}
              data-testid={`${idPrefix}-retry-access`}
            >
              {t("権限を確かめ直す")}
            </Button>
          </div>
        )}
        <FormActions
          notice={
            <div id={noticeId} className="flex flex-col gap-1" data-testid={noticeId}>
              <SaveBlockerNotice
                {...(locale === "en" ? { locale } : {})}
                blockers={stepBlockers}
                reason={form.submitting ? "submitting" : form.composing ? "composing" : undefined}
                goal={current === "review" ? t("登録できます") : t("次へ進めます")}
                onFocusField={(name) => focusFormControl(id(name))}
                hidden={(unknown || !!restriction) && current === "review"}
              />
              {unknown && current === "review" && <p className="text-ui text-muted-foreground">{t("登録されたかを確認するまで、もう一度は登録できません")}</p>}
              {current === "review" && restriction && <p className="text-ui text-muted-foreground">{restriction}</p>}
            </div>
          }
        >
          <Button type="button" variant="ghost" onClick={onCancel} disabled={form.submitting} data-testid={`${idPrefix}-cancel`}>
            {t("キャンセル")}
          </Button>
          {!flow.isFirst && (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => flow.back()} data-testid={`${idPrefix}-back`}>
              {t("戻る")}
            </Button>
          )}
          {current === "review" ? (
            <Button
              type="submit"
              loading={form.submitting}
              disabled={!form.canSubmit || !!restriction || checking || registered !== null}
              focusableWhenDisabled
              aria-describedby={noticeId}
              data-testid={`${idPrefix}-submit`}
            >
              {t("契約を登録する")}
            </Button>
          ) : (
            <Button type="submit" disabled={!flow.canNext} focusableWhenDisabled aria-describedby={noticeId} data-testid={`${idPrefix}-next`}>
              {t("次へ")}
            </Button>
          )}
        </FormActions>
      </form>
    </div>
  )
}

type CustomerItem = { value: string; label: string; customer: RegistrationCustomer }
const toItem = (customer: RegistrationCustomer): CustomerItem => ({ value: customer.id, label: customer.name, customer })

function CustomerField({
  id,
  value,
  invalid,
  disabled,
  search: searchCustomers,
  onChange,
  error,
}: {
  id: string
  value: RegistrationCustomer | null
  invalid: boolean
  disabled: boolean
  search: (query: string, signal: AbortSignal) => Promise<RegistrationCustomer[]>
  onChange: (customer: RegistrationCustomer | null) => void
  error: React.ReactNode
}) {
  const t = usePageText()
  const search = useComboboxSearch<CustomerItem>({ search: async (query, signal) => (await searchCustomers(query, signal)).map(toItem) })
  const locale = usePageLocale()
  const selected = value ? toItem(value) : null
  const items = selected && !search.items.some((i) => i.value === selected.value) ? [selected, ...search.items] : search.items
  return (
    <Field invalid={invalid}>
      <FieldLabel htmlFor={id}>{t("顧客")}</FieldLabel>
      <Combobox<CustomerItem>
        items={items}
        filter={null}
        value={selected}
        disabled={disabled}
        onValueChange={(item) => onChange(item?.customer ?? null)}
        onInputValueChange={search.onQueryChange}
        isItemEqualToValue={(a, b) => a.value === b.value}
      >
        <ComboboxTrigger id={id} data-testid={id}>
          <ComboboxValue placeholder={t("選択してください")} />
        </ComboboxTrigger>
        <ComboboxContent aria-busy={search.status === "loading" || undefined} data-testid={`${id}-content`}>
          <ComboboxInput placeholder={t("会社名で検索")} aria-label={t("顧客を検索")} />
          <ComboboxStatus status={search.status} idleMessage={t("会社名を入力すると候補を表示します")} onRetry={search.retry} />
          {search.status === "success" && <ComboboxEmpty>{locale === "en" ? `No customers match “${search.query}”.` : <>「{search.query}{t("」に一致する顧客がありません")}</>}</ComboboxEmpty>}
          <ComboboxList>
            {(item: CustomerItem) => (
              <ComboboxItem key={item.value} value={item}>
                <span className="block">{item.label}</span>
                {item.customer.detail && <span className="block text-caption text-muted-foreground">{item.customer.detail}</span>}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {value?.detail && !error && <FieldDescription data-testid={`${id}-detail`}>{value.detail}</FieldDescription>}
      {error}
    </Field>
  )
}

function ReviewSection({
  title,
  idPrefix,
  step,
  disabled,
  onChange,
  children,
}: {
  title: string
  idPrefix: string
  step: StepId
  disabled: boolean
  onChange: (step: StepId) => void
  children: React.ReactNode
}) {
  const t = usePageText()
  const headingId = `${idPrefix}-review-${step}`
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h3 id={headingId} className="text-heading">
          {title}
        </h3>
        <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(step)} aria-label={t(`${title}を変更`)} data-testid={`${idPrefix}-change-${step}`}>
          {t("変更")}
        </Button>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-ui sm:grid-cols-[10rem_minmax(0,1fr)]">{children}</dl>
    </section>
  )
}

function ReviewItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      {/* 狭い画面では項目名と値を縦に並べる。組の間を、項目名と値の間より広く空ける */}
      <dd className="[overflow-wrap:anywhere] tabular-nums max-sm:mb-3">{children}</dd>
    </div>
  )
}

export { MultiStepRegistration }
