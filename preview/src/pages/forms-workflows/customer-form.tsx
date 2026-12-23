import { useFormsText } from "./forms-copy"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { CircleAlert, LoaderCircle, RotateCw } from "lucide-react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldControl, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLabelRow, FieldLegend, FieldOptionalMark, FieldSet, FieldStatus } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { FormActions, FormRow, SaveBlockerNotice, focusFormControl } from "@/patterns/form-layout"
import { useFormState, type FormFields, type FormSaveResult, submitOnEnter } from "@/patterns/form-state"
import { Section, SectionHeader, SectionStack, SectionTitle } from "@/patterns/section-layout"
import { useUnsavedChanges } from "@/patterns/unsaved-changes"

import {
  checkCustomerCode,
  createCustomer,
  customerName,
  listCustomers,
  matchesSavedCustomer,
  lookupZip,
  plans,
  updateCustomer,
  type Customer,
} from "../../data/forms-workflows/server"
import { usePreviewLocale } from "../../preview-locale"
import { EMAIL_FORMAT_SHORT, END_AFTER_START_SHORT, PHONE_SHORT, REQUIRED_SHORT, emailFormatRule, shortText, type ShortText } from "./rule-shorts"

// 顧客の登録と編集のフォーム（製品側のコードの例）。登録と編集で、項目の順序とまとまりを同じにする。
// - 保存ボタンは、必須の項目がそろい、すべての検証が成功するまで押せない。理由をボタンの近くに示す。
// - エラーは入力を終えた（Blur した）項目だけに示す。表示中のエラーは、入力のたびに再検証する。
// - 顧客コードの重複は、入力が止まってからサーバーに確かめる（古い応答は使わない）。
// - 郵便番号から住所を補完する。補完の応答が届く前に利用者が住所を入力した場合は、上書きしない。
// - 種類が個人の場合は会社名を表示しない。値は残し、送信しない。

export type CustomerValues = {
  kind: "corporate" | "individual"
  company: string
  lastName: string
  firstName: string
  code: string
  email: string
  phone: string
  zip: string
  address: string
  plan: string | null
  start: string
  end: string
  note: string
}

export const emptyCustomer: CustomerValues = {
  kind: "corporate",
  company: "",
  lastName: "",
  firstName: "",
  code: "",
  email: "",
  phone: "",
  zip: "",
  address: "",
  // 契約のプランは料金に関わるため、初期値で選ばない
  plan: null,
  start: "",
  end: "",
  note: "",
}

export const customerToValues = (c: Customer): CustomerValues => ({ ...emptyCustomer, ...c, plan: c.plan || null })

const NOTE_MAX = 200
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_FORMAT = /^[0-9-]{10,13}$/
const ZIP_FORMAT = /^\d{3}-?\d{4}$/
const kinds = [
  { value: "corporate", label: "法人" },
  { value: "individual", label: "個人" },
]

function customerFields(exceptId: string | undefined, ws: string, tr: (text: string) => string, locale: "ja" | "en"): FormFields<CustomerValues> {
  return {
    kind: { label: tr("種類"), required: true },
    company: { label: tr("会社名"), required: true, requiredMessage: tr("会社名を入力してください"), active: (v) => v.kind === "corporate", normalize: (v) => v.trim() },
    lastName: { label: tr("姓"), required: true, requiredMessage: tr("姓を入力してください"), normalize: (v) => v.trim() },
    firstName: { label: tr("名"), required: true, requiredMessage: tr("名を入力してください"), normalize: (v) => v.trim() },
    code: {
      label: tr("顧客コード"),
      required: true,
      // 既定の文（form-state の「{label}を入力してください」）は日本語の文型のため、英語の画面では使わない
      requiredMessage: tr("顧客コードを入力してください"),
      validate: (v) => (/^C-\d{4}$/.test(v) ? null : tr("顧客コードは「C-」と 4 桁の数字で入力してください（例：C-0123）")),
      // 顧客コードの重複は、ワークスペースごとに確かめる（ワークスペースは scopeKey として検証のキーに入る）。
      // 確かめられなかった場合は保存できない（asyncFailure の既定 block）。保存の処理でもサーバーが重複を確かめる
      validateAsync: (v, _all, { signal }) => checkCustomerCode(v, { signal, exceptId, ws, locale }),
      asyncTimeoutMs: 5000,
    },
    email: {
      label: tr("メールアドレス"),
      required: true,
      // 既定の文（{label}を入力してください）の英訳は冠詞を欠くため、文を渡す
      requiredMessage: tr("メールアドレスを入力してください"),
      normalize: (v) => v.trim().toLowerCase(),
      validate: (v) =>
        EMAIL_FORMAT.test(v.trim()) ? null : tr("メールアドレスの形式が正しくありません。「@」の後にドメイン名を入力してください（例：yamada@example.com）"),
    },
    phone: { label: tr("電話番号"), validate: (v) => (PHONE_FORMAT.test(v) ? null : tr("電話番号は数字とハイフンで入力してください（例：03-1234-5678）")) },
    zip: { label: tr("郵便番号"), validate: (v) => (ZIP_FORMAT.test(v) ? null : tr("郵便番号は 7 桁の数字で入力してください（例：100-0001）")) },
    address: { label: tr("住所"), normalize: (v) => v.trim() },
    plan: { label: tr("契約プラン"), required: true, requiredMessage: tr("契約プランを選んでください") },
    start: { label: tr("開始日"), required: true, requiredMessage: tr("契約の開始日を入力してください") },
    end: {
      label: tr("終了日"),
      validate: (v, all) => (all.start && v < all.start ? tr("終了日は開始日と同じか、後の日付にしてください") : null),
    },
    note: { label: tr("備考"), validate: (v) => (v.length <= NOTE_MAX ? null : locale === "en" ? `Enter no more than ${NOTE_MAX} characters (currently ${v.length}).` : `備考は ${NOTE_MAX} 文字以内で入力してください（現在 ${v.length} 文字）`) },
  }
}

export type CustomerSaved = {
  id: string
  name: string
  continueNext: boolean
  /** 保存中に値が変わり、未保存の変更が残っている（製品は移動しない） */
  changedWhileSaving?: boolean
}

export function CustomerForm({
  mode,
  initial,
  customerId,
  ws = "hq",
  idPrefix,
  label,
  onSaved,
  onCancel,
  allowContinue = false,
  sticky = false,
  testId,
}: {
  mode: "create" | "edit"
  initial: CustomerValues
  customerId?: string
  /** ワークスペース。要求の宛先とスコープ */
  ws?: string
  idPrefix: string
  /** 移動の確認の文に示す名前 */
  label?: string
  onSaved: (saved: CustomerSaved) => void
  onCancel: () => void
  /** 登録して次の顧客を続けて登録する操作 */
  allowContinue?: boolean
  sticky?: boolean
  testId?: string
}) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const fields = useMemo(() => customerFields(customerId, ws, tr, locale), [customerId, ws, locale])
  // スコープ：ワークスペースとレコード。編集は変更がなければ保存しない（requireChanges）
  const form = useFormState<CustomerValues>({ initialValues: initial, fields, scopeKey: `${ws}:${customerId ?? "new"}`, requireChanges: mode === "edit", locale })
  const id = (name: keyof CustomerValues) => `${idPrefix}-${name}`
  const noticeId = `${idPrefix}-save-notice`
  const continueRef = useRef(false)
  const [zipState, setZipState] = useState<"idle" | "loading" | "filled" | "none" | "kept">("idle")
  const lastAuto = useRef<string | null>(null)

  // 郵便番号が正しい形になったら、住所を探す。
  // - 探し始めた時点で利用者が入力した住所がある場合は、上書きしない（空か、前回の補完の値のときだけ入れる）。
  // - 応答が届くまでに利用者が住所を変えた場合も、上書きしない（captureEdits と applyAutofill）。
  const zip = form.values.zip
  const zipValid = /^\d{3}-?\d{4}$/.test(zip)
  const addressAtStart = form.values.address
  useEffect(() => {
    if (!zipValid) {
      setZipState("idle")
      return
    }
    if (addressAtStart !== "" && addressAtStart !== lastAuto.current) {
      setZipState("kept")
      return
    }
    const controller = new AbortController()
    const token = form.captureEdits(["address"])
    setZipState("loading")
    lookupZip(zip, controller.signal).then(
      (address) => {
        if (controller.signal.aborted) return
        if (!address) return setZipState("none")
        const applied = form.applyAutofill(token, { address })
        if (applied.length) {
          lastAuto.current = address
          setZipState("filled")
        } else setZipState("kept")
      },
      () => undefined
    )
    return () => controller.abort()
    // 郵便番号の変化だけで探す（住所の入力では探し直さない）
  }, [zip, zipValid])

  const savedId = useRef<string | null>(null)
  const save = form.handleSubmit(
    async (values) => {
      const input = { ...values, plan: values.plan ?? undefined }
      if (mode === "create") {
        const result = await createCustomer(input, ws)
        if (result.status === "success" && result.id) savedId.current = result.id
        return result as FormSaveResult<CustomerValues>
      }
      return (await updateCustomer(customerId!, input, ws)) as FormSaveResult<CustomerValues>
    },
    {
      onBlocked: (blockers) => {
        const first = blockers[0]
        if (first) focusFormControl(id(first.name))
      },
      onSuccess: (saved, { changedWhileSaving }) => {
        onSaved({ id: savedId.current ?? customerId ?? "", name: customerName(saved), continueNext: continueRef.current, changedWhileSaving })
        if (continueRef.current) {
          form.reset(emptyCustomer)
          lastAuto.current = null
          requestAnimationFrame(() => document.getElementById(id("kind"))?.focus())
        }
      },
    }
  )

  useUnsavedChanges({
    dirty: form.isDirty || form.status === "unknown",
    saving: form.submitting,
    // 結果が不明の間は、確認の文を「保存されたかを確認できていません」にする（「保存されていません」と断定しない）
    unknown: form.status === "unknown",
    label,
    revision: form.revision,
    canSave: form.canSubmit,
    onSave: () => save(),
    onDiscard: form.discard,
  })

  // 保存されたかわからない場合：同じ顧客コードの顧客が登録されているかを確かめる
  const [checking, setChecking] = useState(false)
  // 確かめた結果の移動（onSaved）は、resolveUnknown の結果を描画し、未保存の変更の登録を更新した後に行う
  const [confirmedSaved, setConfirmedSaved] = useState<CustomerSaved | null>(null)
  useEffect(() => {
    if (!confirmedSaved) return
    setConfirmedSaved(null)
    onSaved(confirmedSaved)
  }, [confirmedSaved])
  const checkSaved = () => {
    setChecking(true)
    window.setTimeout(() => {
      setChecking(false)
      // 登録は同じ顧客コードの顧客があるか、編集は保存した値がサーバーの値と一致するかで確かめる
      // 照合するのは、結果が不明になった保存で送信した値（その後に入力した値ではない）
      const sent = form.submittedValues ?? form.values
      // 送信した項目（表示していた項目）だけを、すべて比べる
      const sentInput = Object.fromEntries(
        (Object.keys(sent) as (keyof CustomerValues)[])
          .filter((key) => fields[key]?.active?.(sent) ?? true)
          .map((key) => [key, key === "plan" ? (sent.plan ?? undefined) : sent[key]])
      )
      const found =
        mode === "create"
          ? listCustomers(false, ws).find((c) => c.code === sent.code)
          : listCustomers(false, ws).find((c) => c.id === customerId && matchesSavedCustomer(c, sentInput))
      if (found) {
        // 送信した値を基準値にする。送信の後に変えた値は、未保存のまま残る
        form.resolveUnknown({ saved: true, values: sent })
        setConfirmedSaved({ id: found.id, name: customerName(found), continueNext: false })
      } else form.resolveUnknown({ saved: false })
    }, 400)
  }

  const unknown = form.status === "unknown"
  const canPress = form.canSubmit
  const text = (name: "company" | "lastName" | "firstName" | "code" | "email" | "phone" | "zip" | "address" | "note") => ({
    ...form.inputProps(name),
    id: id(name),
  })
  const err = (name: keyof CustomerValues, testid?: string) => {
    const e = form.error(name)
    return e ? <FieldError data-testid={testid ?? `${idPrefix}-${name}-error`}>{tr(e)}</FieldError> : null
  }
  const corporate = form.values.kind === "corporate"
  const codeStatus = form.asyncStatus("code")
  const checkingCode = codeStatus === "validating"
  // 顧客コードの確認の結果と、規則のエラー（未入力、形式）。配置を変えずに示す（ラベルの行の末尾の短い文と、入力欄の中のアイコンかボタン）。
  // 入力欄の下の説明（形式と、重複できないこと）は、どの状態でも変えない。全文は読み上げの領域（status）と入力欄の説明で伝える。
  // 形式のエラーの短い文は、全文と同じ例（「例：C-0123」）。以前の「C-0123 の形にしてください」は、入力欄の幅（max-w-64）のラベルの行に
  // 既定の文字の大きさでも収まらず、Chromium では 3〜5px 省かれた（Item 50）。収まらない短い文は次の行へ送るため、そのままでは既定の
  // 文字の大きさで下の欄が動く
  const codeError = form.error("code")
  const codeValue = form.values.code
  const codeRule = codeError === null ? null : codeValue.trim() === "" ? ("required" as const) : !/^C-\d{4}$/.test(codeValue) ? ("format" as const) : null
  const codeResult =
    codeStatus === "invalid" && codeError !== null && codeError === form.asyncMessage("code")
      ? { kind: "duplicate" as const, short: tr("登録済みのコードです"), full: tr(codeError) }
      : codeStatus === "error"
        ? { kind: "failed" as const, short: tr("確かめられませんでした"), full: tr(form.asyncMessage("code") ?? "重複を確かめられませんでした") }
        : codeStatus === "valid" && codeError === null
          ? { kind: "valid" as const, short: tr("使えます"), full: tr("このコードは使えます") }
          : null
  const codeShown =
    codeResult ??
    (codeRule === "required"
      ? { kind: codeRule, short: tr("入力してください"), full: tr(codeError!) }
      : codeRule === "format"
        ? { kind: codeRule, short: tr("例：C-0123"), full: tr(codeError!) }
        : null)
  // サーバーが保存の時に返したエラーは、これまでどおり入力欄の下に示す（保存の操作の後に出る）
  const codeServerError = codeError !== null && !codeRule && codeResult?.kind !== "duplicate" ? codeError : null
  const recheckCodeLabel = tr("顧客コードをもう一度確かめる")
  const recheckCode = useRemovalFocus(id("code"))
  // 郵便番号の形のエラー（規則のエラー）。Blur で出るため、次の欄（契約のプランの Select など）を押した瞬間に出る。入力欄の下の説明を
  // エラーの文に入れ替えると行の数が変わり（393px の日本語で 1 行から 2 行）、押している Select が 21px 動いた（Item 50）。顧客コードと
  // 同じく、ラベルの行の末尾の短い文と入力欄の中のアイコンで示し、全文は sr-only の FieldError（入力欄の説明）にする。説明は入れ替えない
  const zipError = form.error("zip")
  const zipRule = zipError !== null && form.values.zip.trim() !== "" && !ZIP_FORMAT.test(form.values.zip)
  // サーバーが保存の時に返したエラーは、入力欄の下に示す（保存の操作の後に出る）
  const zipServerError = zipError !== null && !zipRule ? zipError : null
  // 郵便番号からの住所の補完の状態。住所の入力欄の中の Loading と、住所のラベルの行の末尾の短い文で示す（配置を変えない）
  const zipShort =
    zipState === "filled" ? tr("郵便番号から入力しました") : zipState === "none" ? tr("住所が見つかりませんでした") : zipState === "kept" ? tr("入力した住所を残しました") : null
  // そのほかの項目の規則のエラー（未入力、形式、範囲、文字数）も、配置を変えずに示す（Item 50）。Blur で出るため（日付は値を変えた時点）、
  // 次の欄や保存のボタンを押した瞬間に出る。以前は入力欄の下に文が入り、項目が高くなって、押している次の欄が動いた（離した位置が外れ、
  // 押した操作が失われる）。ラベルの行の終わりの短い文（直し方）、入力欄の中のアイコン、全文は入力欄の説明（sr-only の FieldError）。
  // 規則のエラーかは値で決める（サーバーが保存の時に返したエラーは、規則に合う値に返るため、これまでどおり入力欄の下に示す）。
  // 備考の文字数は、入力欄の下の文字数（「201 / 200文字」）が上限を示すため、短い文を置かない。文字数の文はエラーの間も置き換えない
  const values = form.values
  const ruleOf = (name: "company" | "lastName" | "firstName" | "email" | "phone" | "start" | "end" | "note"): ShortText | null | undefined => {
    const value = values[name]
    if (name === "company" || name === "lastName" || name === "firstName" || name === "start") return value.trim() === "" ? REQUIRED_SHORT : undefined
    if (name === "email") {
      if (value.trim() === "") return REQUIRED_SHORT
      if (EMAIL_FORMAT.test(value.trim())) return undefined
      return EMAIL_FORMAT_SHORT[emailFormatRule(value.trim()) ?? "incomplete-domain"]
    }
    if (name === "phone") return value !== "" && !PHONE_FORMAT.test(value) ? PHONE_SHORT : undefined
    if (name === "end") return values.start && value && value < values.start ? END_AFTER_START_SHORT : undefined
    return value.length > NOTE_MAX ? null : undefined
  }
  const rule = (name: Parameters<typeof ruleOf>[0]) => {
    const error = form.error(name)
    const kind = error === null ? undefined : ruleOf(name)
    const isRule = kind !== undefined
    return {
      rule: isRule,
      short: kind ? shortText(kind, locale) : null,
      error: error && (
        <FieldError className={isRule ? "sr-only" : undefined} data-testid={`${idPrefix}-${name}-error`}>
          {tr(error)}
        </FieldError>
      ),
    }
  }
  const company = rule("company")
  const lastName = rule("lastName")
  const firstName = rule("firstName")
  const email = rule("email")
  const phone = rule("phone")
  const start = rule("start")
  const end = rule("end")
  const note = rule("note")

  return (
    <form
      noValidate
      onSubmit={(e) => {
        continueRef.current = false
        void save(e)
      }}
      onKeyDown={(e) =>
        submitOnEnter(e, () => {
          continueRef.current = false
          return save()
        })
      }
      data-testid={testId}
      data-dirty={form.isDirty || undefined}
      data-status={form.status}
      className="flex min-w-0 flex-col gap-8"
    >
      <p className="text-ui text-muted-foreground">{tr("「任意」と書かれていない項目は必須です。")}</p>
      <SectionStack>
        <Section>
          <SectionHeader>
            <SectionTitle>{tr("基本の情報")}</SectionTitle>
          </SectionHeader>
          <FieldGroup>
            <Field invalid={!!form.error("kind")}>
              <FieldLabel>{tr("種類")}</FieldLabel>
              <Select items={kinds.map((kind) => ({ ...kind, label: tr(kind.label) }))} value={form.values.kind} onValueChange={(v) => form.setValue("kind", v as CustomerValues["kind"], { commit: true })}>
                <SelectTrigger id={id("kind")} className="max-w-60" data-testid={`${idPrefix}-kind`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {kinds.map((k) => (
                    <SelectItem key={k.value} value={k.value}>
                      {tr(k.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {corporate && (
              <Field invalid={!!form.error("company")}>
                <FieldLabelRow status={company.short} data-testid={`${idPrefix}-company-label-row`}>
                  <FieldLabel>{tr("会社名")}</FieldLabel>
                </FieldLabelRow>
                <FieldControl invalid={company.rule}>
                  <Input {...text("company")} autoComplete="organization" />
                </FieldControl>
                <FieldDescription>{tr("「株式会社」などを含む正式な名前")}</FieldDescription>
                {company.error}
              </Field>
            )}
            <FieldSet>
              <FieldLegend variant="label">{corporate ? tr("担当者の氏名") : tr("氏名")}</FieldLegend>
              <FormRow>
                <Field invalid={!!form.error("lastName")}>
                  <FieldLabelRow status={lastName.short} data-testid={`${idPrefix}-lastName-label-row`}>
                    <FieldLabel>{tr("姓")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={lastName.rule}>
                    <Input {...text("lastName")} autoComplete="family-name" />
                  </FieldControl>
                  {lastName.error}
                </Field>
                <Field invalid={!!form.error("firstName")}>
                  <FieldLabelRow status={firstName.short} data-testid={`${idPrefix}-firstName-label-row`}>
                    <FieldLabel>{tr("名")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={firstName.rule}>
                    <Input {...text("firstName")} autoComplete="given-name" />
                  </FieldControl>
                  {firstName.error}
                </Field>
              </FormRow>
            </FieldSet>
            <Field invalid={!!codeError || codeStatus === "error"}>
              {/*
                確認中、確認の結果、規則のエラーは、配置を変えずに示す（#66、Item 43）。入力欄の下や横に文とボタンを出し入れすると、
                下の欄と、開いている Select（契約プラン）の一覧が動き、押している間に動くと隣の候補が選ばれる。
                - 短い文は、ラベルの行の末尾に置く（FieldLabelRow と FieldStatus。既定の文字の大きさでは行の高さを変えない。文字を大きくして
                  収まらない場合は、短い文を次の行へ送り、省かない。Item 50）。行の幅は入力欄に合わせる（文を入力欄の近くに置く）。
                - 入力欄の中の末尾：確認中は Loading、重複と規則のエラーはエラーのアイコン、確かめられなかった場合は確かめ直すボタン。
                - 全文：確認の結果は下の status（読み上げる）、規則のエラーは sr-only の FieldError（入力欄の説明）。
              */}
              <FieldLabelRow className="max-w-64" data-testid={`${idPrefix}-code-label-row`}>
                <FieldLabel>{tr("顧客コード")}</FieldLabel>
                {codeShown && (
                  <FieldStatus variant={codeShown.kind === "valid" ? "muted" : "destructive"} data-testid={`${idPrefix}-code-result`} data-result={codeShown.kind}>
                    {codeShown.short}
                  </FieldStatus>
                )}
              </FieldLabelRow>
              <div className="relative w-full max-w-64">
                {/* フォーカスがある間は、末尾の余白を最も広い値で固定する（WebKit は、フォーカスのある入力欄の余白が変わると、その入力欄へ
                    スクロールする。Record Create の会社名と同じ。Item 43） */}
                <Input {...text("code")} className={cn(codeShown?.kind === "failed" ? "pe-14" : checkingCode || (codeShown && codeShown.kind !== "valid") ? "pe-11" : undefined, "focus:pe-14")} autoComplete="off" spellCheck={false} />
                {checkingCode && (
                  <LoaderCircle aria-hidden="true" data-testid={`${idPrefix}-code-checking`} className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground motion-safe:animate-spin" />
                )}
                {codeShown && codeShown.kind !== "failed" && codeShown.kind !== "valid" && (
                  <CircleAlert aria-hidden="true" data-testid={`${idPrefix}-code-result-icon`} className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-destructive" />
                )}
                {/* アイコンだけのボタンは、aria-label と Tooltip で名前を示す。押すと（確認中になると）消える（フォーカスは useRemovalFocus） */}
                {codeShown?.kind === "failed" && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={recheckCodeLabel}
                          ref={recheckCode}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => form.revalidate("code")}
                          className="absolute end-1 top-1/2 -translate-y-1/2"
                          data-testid={`${idPrefix}-code-recheck`}
                        >
                          <RotateCw aria-hidden="true" />
                        </Button>
                      }
                    />
                    <TooltipContent>{recheckCodeLabel}</TooltipContent>
                  </Tooltip>
                )}
              </div>
              <FieldDescription data-testid={`${idPrefix}-code-hint`}>{tr("C-0123 の形。ほかの顧客と同じコードは使えません")}</FieldDescription>
              {codeServerError && <FieldError data-testid={`${idPrefix}-code-error`}>{tr(codeServerError)}</FieldError>}
              {codeRule && (
                <FieldError className="sr-only" data-testid={`${idPrefix}-code-error`}>
                  {tr(codeError!)}
                </FieldError>
              )}
              {/* 支援技術には、場所を取らない読み上げの領域で伝える（常に置き、文だけを変える）。入力欄の説明にもなる */}
              <FieldDescription role="status" className="sr-only" data-testid={`${idPrefix}-code-status`}>
                {checkingCode ? tr("登録済みのコードと重ならないかを確かめています") : codeResult?.full}
              </FieldDescription>
            </Field>
          </FieldGroup>
        </Section>

        <Section>
          <SectionHeader>
            <SectionTitle>{tr("連絡先")}</SectionTitle>
          </SectionHeader>
          <FieldGroup>
            <Field invalid={!!form.error("email")}>
              <FieldLabelRow status={email.short} data-testid={`${idPrefix}-email-label-row`}>
                <FieldLabel>{tr("メールアドレス")}</FieldLabel>
              </FieldLabelRow>
              <FieldControl invalid={email.rule}>
                <Input {...text("email")} type="email" autoComplete="email" />
              </FieldControl>
              {email.error}
            </Field>
            <Field invalid={!!form.error("phone")}>
              <FieldLabelRow status={phone.short} className="max-w-72" data-testid={`${idPrefix}-phone-label-row`}>
                <FieldLabel>{tr("電話番号")}<FieldOptionalMark>{tr("任意")}</FieldOptionalMark>
                </FieldLabel>
              </FieldLabelRow>
              <FieldControl invalid={phone.rule} className="max-w-72">
                <Input {...text("phone")} type="tel" autoComplete="tel" />
              </FieldControl>
              {phone.error}
            </Field>
            <Field invalid={!!zipError}>
              <FieldLabelRow className="max-w-64" data-testid={`${idPrefix}-zip-label-row`}>
                <FieldLabel>{tr("郵便番号")}<FieldOptionalMark>{tr("任意")}</FieldOptionalMark>
                </FieldLabel>
                {zipRule && (
                  <FieldStatus data-testid={`${idPrefix}-zip-rule`}>
                    {tr("7 桁の数字で入力")}
                  </FieldStatus>
                )}
              </FieldLabelRow>
              <div className="relative w-full max-w-40">
                {/* フォーカスがある間は、末尾の余白を固定する（WebKit のスクロール。forms.md） */}
                <Input {...text("zip")} inputMode="numeric" autoComplete="postal-code" className={cn(zipRule ? "pe-11" : undefined, "focus:pe-11")} />
                {zipRule && <CircleAlert aria-hidden="true" data-testid={`${idPrefix}-zip-rule-icon`} className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-destructive" />}
              </div>
              <FieldDescription>{tr("入力すると、住所の都道府県と市区町村を補完します")}</FieldDescription>
              {zipServerError && <FieldError data-testid={`${idPrefix}-zip-error`}>{tr(zipServerError)}</FieldError>}
              {zipRule && (
                <FieldError className="sr-only" data-testid={`${idPrefix}-zip-error`}>
                  {tr(zipError!)}
                </FieldError>
              )}
            </Field>
            <Field>
              {/*
                郵便番号からの補完の状態は、配置を変えずに示す（Item 43）。探している間は入力欄の中の末尾の Loading、結果はラベルの行の
                末尾の短い文。住所の下に文を出し入れすると、下の契約プランの Select と、開いている一覧が動く。全文は読み上げの領域で伝える
              */}
              <FieldLabelRow data-testid={`${idPrefix}-address-label-row`}>
                <FieldLabel>{tr("住所")}<FieldOptionalMark>{tr("任意")}</FieldOptionalMark>
                </FieldLabel>
                {zipShort && (
                  <FieldStatus variant="muted" data-testid={`${idPrefix}-zip-result`} data-result={zipState}>
                    {zipShort}
                  </FieldStatus>
                )}
              </FieldLabelRow>
              <div className="relative">
                <Input {...text("address")} autoComplete="street-address" className={cn(zipState === "loading" ? "pe-11" : undefined, "focus:pe-11")} />
                {zipState === "loading" && (
                  <LoaderCircle aria-hidden="true" data-testid={`${idPrefix}-zip-loading`} className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground motion-safe:animate-spin" />
                )}
              </div>
              <FieldDescription role="status" className="sr-only" data-testid={`${idPrefix}-zip-status`}>
                {zipState === "loading"
                  ? tr("郵便番号から住所を探しています")
                  : zipState === "filled"
                    ? tr("郵便番号から入力しました。番地を続けて入力してください")
                    : zipState === "none"
                      ? tr("この郵便番号の住所は見つかりませんでした")
                      : zipState === "kept"
                        ? tr("入力した住所を残しました（郵便番号からの補完で上書きしていません）")
                        : ""}
              </FieldDescription>
            </Field>
          </FieldGroup>
        </Section>

        <Section>
          <SectionHeader>
            <SectionTitle>{tr("契約")}</SectionTitle>
          </SectionHeader>
          <FieldGroup>
            <Field invalid={!!form.error("plan")}>
              <FieldLabel>{tr("契約プラン")}</FieldLabel>
              <Select items={plans.map((plan) => ({ ...plan, label: tr(plan.label) }))} value={form.values.plan} onValueChange={(v) => form.setValue("plan", v as string | null, { commit: true })}>
                <SelectTrigger id={id("plan")} data-testid={`${idPrefix}-plan`}>
                  <SelectValue placeholder={tr("選択してください")} />
                </SelectTrigger>
                <SelectContent>
                  {plans.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {tr(p.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {err("plan")}
            </Field>
            <FieldSet>
              <FieldLegend variant="label">{tr("契約の期間")}</FieldLegend>
              <FormRow>
                <Field invalid={!!form.error("start")}>
                  <FieldLabelRow status={start.short} data-testid={`${idPrefix}-start-label-row`}>
                    <FieldLabel>{tr("開始日")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={start.rule}>
                    <Input id={id("start")} type="date" value={form.values.start} required onChange={(e) => form.setValue("start", e.target.value, { commit: true })} />
                  </FieldControl>
                  {start.error}
                </Field>
                <Field invalid={!!form.error("end")}>
                  <FieldLabelRow status={end.short} data-testid={`${idPrefix}-end-label-row`}>
                    <FieldLabel>{tr("終了日")}<FieldOptionalMark>{tr("任意")}</FieldOptionalMark>
                    </FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={end.rule}>
                    <Input id={id("end")} type="date" value={form.values.end} onChange={(e) => form.setValue("end", e.target.value, { commit: true })} />
                  </FieldControl>
                  {end.error}
                </Field>
              </FormRow>
            </FieldSet>
            <Field invalid={!!form.error("note")}>
              <FieldLabelRow status={note.short} data-testid={`${idPrefix}-note-label-row`}>
                <FieldLabel>{tr("備考")}<FieldOptionalMark>{tr("任意")}</FieldOptionalMark>
                </FieldLabel>
              </FieldLabelRow>
              <FieldControl invalid={note.rule}>
                <Textarea {...text("note")} rows={3} />
              </FieldControl>
              {/* 文字数は、エラーの間も置き換えない（上限と超えた数を示す。短い文の代わり） */}
              {/* 英語は数と単位の間に空白を入れる（以前は「201 / 200characters」） */}
              <FieldDescription data-testid={`${idPrefix}-note-count`}>
                {locale === "en" ? `${form.values.note.length} / ${NOTE_MAX} characters` : `${form.values.note.length} / ${NOTE_MAX}文字`}
              </FieldDescription>
              {note.error}
            </Field>
          </FieldGroup>
        </Section>
      </SectionStack>

      {form.formError && (
        <Alert variant={unknown ? "warning" : "destructive"} role="alert" data-testid={`${idPrefix}-form-error`}>
          <AlertTitle>{unknown ? tr("保存されたかを確かめられていません") : tr("保存できませんでした")}</AlertTitle>
          <AlertDescription>{tr(form.formError)}</AlertDescription>
          {unknown && (
            <AlertAction>
              <Button size="sm" variant="secondary" loading={checking} onClick={checkSaved}>
                {mode === "create" ? tr("登録されたかを確認") : tr("保存されたかを確認")}
              </Button>
            </AlertAction>
          )}
        </Alert>
      )}

      <FormActions
        sticky={sticky}
        notice={
          <>
            <SaveBlockerNotice
              id={noticeId}
              data-testid={`${idPrefix}-save-notice`}
              blockers={form.blockers}
              locale={locale}
              // 結果が不明、保存中、変換中も、保存ボタンの aria-describedby の参照先に理由を置く（空にしない）
              reason={unknown ? "unknown" : form.submitting ? "submitting" : form.composing ? "composing" : undefined}
              unchanged={form.unchanged}
              detail
              onFocusField={(name) => focusFormControl(id(name))}
            />
            {form.status === "succeeded" && form.isDirty && (
              <p className="text-ui text-muted-foreground" role="status">{tr("保存中に変えた内容は、まだ保存していません")}</p>
            )}
          </>
        }
      >
        <Button type="button" variant="secondary" onClick={onCancel} disabled={form.submitting}>{tr("キャンセル")}</Button>
        {allowContinue && (
          <Button
            type="button"
            variant="secondary"
            disabled={!canPress}
            focusableWhenDisabled
            aria-describedby={noticeId}
            onClick={() => {
              continueRef.current = true
              void save()
            }}
          >{tr("登録して次へ")}</Button>
        )}
        <Button
          type="submit"
          loading={form.submitting}
          disabled={!canPress}
          focusableWhenDisabled
          aria-describedby={noticeId}
          data-testid={`${idPrefix}-submit`}
        >
          {mode === "create" ? tr("登録する") : tr("保存する")}
        </Button>
      </FormActions>
    </form>
  )
}

/**
 * 押すと消えるボタン（確かめ直すボタン）の ref。ボタンにフォーカスがある状態で消えた場合は、入力欄（inputId）へフォーカスを移す
 * （<body> に落とさない）。キーボード（Enter、Space）、支援技術の操作、フォーカスがある間に結果が変わった場合を含む。
 * ポインターで押す場合は、mousedown の既定の動作を止め、フォーカスをそれまでの場所に残す（Record Create の会社名と同じ）
 */
export function useRemovalFocus(inputId: string) {
  const node = useRef<HTMLButtonElement | null>(null)
  const hadFocus = useRef(false)
  const ref = useCallback((next: HTMLButtonElement | null) => {
    if (next === null && node.current) hadFocus.current = document.activeElement === node.current
    node.current = next
  }, [])
  useLayoutEffect(() => {
    if (!hadFocus.current || node.current) return
    hadFocus.current = false
    const active = document.activeElement
    if (!active || active === document.body) document.getElementById(inputId)?.focus()
  })
  return ref
}
