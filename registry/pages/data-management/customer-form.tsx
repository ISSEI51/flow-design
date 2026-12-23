"use client"

import * as React from "react"
import { CircleAlert, LoaderCircle, RotateCw } from "lucide-react"
import { pageText, usePageLocale, usePageText } from "./locale"

import { Button } from "@/components/ui/button"
import { Field, FieldControl, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLabelRow, FieldRequiredMark, FieldSet, FieldLegend, FieldStatus } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { FormFields, FormState } from "@/patterns/form-state"

import { labelOf, type CustomerValues, type Option, type OwnerOption } from "./customer-data"

// Flow Design Pages / Data Management：Record Create と Record Edit が共有するフォーム（項目の定義と入力欄）。
// - 登録と編集で、項目の順序とまとまりを同じにする（create-and-edit.md の「使用条件」）。
// - 会社名の重複は、入力が止まってから製品の checkName で確かめる（非同期の検証。組織が変わると確かめ直す）。
//   確かめられなかった場合は保存できない（asyncFailure: "block"）。サーバーも保存の時点で確かめる。
// - 地域の自動補完は、利用者が選んだときだけ行う（入力した値を、黙って上書きしない）。

const NAME_MAX = 80
const NOTE_MAX = 2000
// 連絡先の形式の規則（項目の定義と、規則のエラーの判定で使う）
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_FORMAT = /^[0-9-]{10,13}$/

/** 会社名の規則のエラーの全文（項目の定義と、ラベルの行の短い文の判定で使う） */
const nameRuleMessages = (locale: "ja" | "en") => ({
  required: pageText(locale, "会社名を入力してください"),
  tooLong: locale === "en" ? `Company name must be ${NAME_MAX} characters or fewer.` : `会社名は ${NAME_MAX} 文字以内で入力してください`,
})

/** 項目の定義。checkName は会社名を使えるか（重複していないか）を返す。編集では、対象の顧客を除いて確かめる */
export function customerFormFields(checkName: (name: string, context: { signal: AbortSignal }) => Promise<boolean>, locale: "ja" | "en" = "ja"): FormFields<CustomerValues> {
  const t = (source: string) => pageText(locale, source)
  const nameMessages = nameRuleMessages(locale)
  return {
    name: {
      label: t("会社名"),
      required: true,
      // 既定の文（form-state の「{label}を入力してください」）は日本語の文型のため、英語の画面では使わない
      requiredMessage: nameMessages.required,
      normalize: (v) => v.trim(),
      validate: (v) => (v.trim().length > NAME_MAX ? nameMessages.tooLong : null),
      // 重複は原因だけを伝える。正しい直し方が、別の会社名にすることではなく、登録済みの顧客を使うことである場合があるため（forms.md のエラー）
      validateAsync: async (v, _values, { signal }) => ((await checkName(v.trim(), { signal })) ? null : t("同じ会社名の顧客が登録されています")),
    },
    region: { label: t("地域"), required: true, requiredMessage: t("地域を選んでください") },
    ownerId: { label: t("担当者") },
    contactName: { label: t("連絡先の氏名"), normalize: (v) => v.trim() },
    email: {
      label: t("メールアドレス"),
      normalize: (v) => v.trim(),
      validate: (v) => (EMAIL_FORMAT.test(v.trim()) ? null : t("メールアドレスの形式が正しくありません（例：you@example.com）")),
    },
    phone: {
      label: t("電話番号"),
      normalize: (v) => v.trim(),
      validate: (v) => (PHONE_FORMAT.test(v.trim()) ? null : t("電話番号は、数字とハイフンで入力してください（例：03-1234-5678）")),
    },
    note: { label: t("メモ"), validate: (v) => (v.length > NOTE_MAX ? (locale === "en" ? `Notes must be ${NOTE_MAX.toLocaleString("en-US")} characters or fewer.` : `メモは ${NOTE_MAX.toLocaleString("ja-JP")} 文字以内で入力してください`) : null) },
  }
}

const NO_OWNER = "__none__"

export type CustomerFormFieldsProps = {
  form: FormState<CustomerValues>
  /** 入力欄の id の接頭辞（保存できない理由から、項目へ移動するために使う） */
  idPrefix: string
  regionOptions: readonly Option[]
  /** 担当者の選択肢。null は取得中か、取得できなかった（担当者を選べない。未設定のまま保存できる） */
  ownerOptions: readonly OwnerOption[] | null
  /** 担当者の選択肢を取得できなかった */
  ownerOptionsFailed?: boolean
  /** 閲覧を限った顧客（担当者は、閲覧を限った顧客を閲覧できるメンバーだけ） */
  restricted?: boolean
  /**
   * 電話番号から地域を推定する（製品の規則）。推定した地域は、利用者が選んだときだけ反映する。省略すると推定しない
   */
  suggestRegion?: (phone: string) => string | null
  /**
   * 連絡先とメモを、最初は閉じておく（登録で、最小限の必須の情報から始める）。開いた後は閉じない（入力を隠さない）
   */
  collapsibleDetails?: boolean
}

/** 登録と編集の入力欄。見出しの階層は、ページの Section の中（h2 の下）に置く前提 */
export function CustomerFormFields({ form, idPrefix, regionOptions, ownerOptions, ownerOptionsFailed = false, restricted = false, suggestRegion, collapsibleDetails = false }: CustomerFormFieldsProps) {
  const t = usePageText()
  const locale = usePageLocale()
  const id = (name: keyof CustomerValues) => `${idPrefix}-${name}`
  const err = (name: keyof CustomerValues) => {
    const e = form.error(name)
    return e ? <FieldError data-testid={`${idPrefix}-${name}-error`}>{e}</FieldError> : null
  }
  const hasDetails = form.values.contactName !== "" || form.values.email !== "" || form.values.phone !== "" || form.values.note !== ""
  const [detailsOpen, setDetailsOpen] = React.useState(!collapsibleDetails || hasDetails)
  const showDetails = detailsOpen || hasDetails
  const contactRef = React.useRef<HTMLInputElement>(null)
  const focusDetails = React.useRef(false)
  const openDetails = () => {
    focusDetails.current = true
    setDetailsOpen(true)
  }
  // 開いた欄の最初の入力欄へ移る（押したボタンは消えるため、フォーカスを <body> に落とさない）。描画の直後に 1 回だけ行い、
  // 利用者がすでに別の要素へフォーカスを移していた場合は移さない（遅れたフォーカスの移動で、入力中の欄を奪わない）
  React.useLayoutEffect(() => {
    if (!focusDetails.current || !detailsOpen) return
    focusDetails.current = false
    const active = document.activeElement
    if (!active || active === document.body || !active.isConnected) contactRef.current?.focus()
  }, [detailsOpen])

  // 担当者：閲覧を限った顧客は、閲覧できるメンバーだけを選べる。選択中の担当者が選択肢にない場合も、名前を示す
  const owners = (ownerOptions ?? []).filter((o) => !restricted || o.canViewRestricted)
  const ownerItems = [{ value: NO_OWNER, label: t("未設定") }, ...owners.map((o) => ({ value: o.value, label: o.label }))]
  const ownerValue = form.values.ownerId ?? NO_OWNER
  if (ownerValue !== NO_OWNER && !ownerItems.some((i) => i.value === ownerValue)) ownerItems.push({ value: ownerValue, label: ownerOptions ? t("（選べないメンバー）") : t("読み込み中") })

  const regionItems = regionOptions.map((o) => ({ value: o.value, label: o.label }))
  const asyncName = form.asyncStatus("name")
  const checkingName = asyncName === "validating"
  const nameError = form.error("name")
  // 会社名の確認（非同期）の結果。重複も確かめられなかった場合も、結果が届いた時点で示す（form-state は、非同期の検証の結果のエラーを
  // Blur を待たずに表示する。Item 50）
  const nameResult =
    asyncName === "invalid" && nameError !== null && nameError === form.asyncMessage("name")
      ? { kind: "duplicate" as const, short: locale === "en" ? "Already registered" : "登録済みの会社名です", full: nameError }
      : asyncName === "error"
        ? { kind: "failed" as const, short: locale === "en" ? "Could not check" : "確かめられませんでした", full: t(form.asyncMessage("name") ?? "") }
        : null
  // 入力の規則のエラー（未入力、文字数）も、確認の結果と同じ場所に示す。Blur で出るため、次の欄（地域）を押した瞬間に出る。
  // 入力欄の下に出すと、押している地域の trigger が動き、離した位置が trigger の外になって一覧が閉じる（Item 43）
  const ruleMessages = nameRuleMessages(locale)
  const nameRule = nameError === null ? null : nameError === ruleMessages.required ? ("required" as const) : nameError === ruleMessages.tooLong ? ("too-long" as const) : null
  // 文字数の英語の短い文は「≤ 80 characters」。「80 characters or fewer」は、Linux の CI のフォント（DejaVu Sans）で 159px になり、
  // 320px の幅の行（288px）でラベル「Company name」と同じ行に収まらず、次の行へ送られて下の内容を 23.25px 動かした（PR #132 の
  // 独立レビュー M1。既定の文字の大きさでは、短い文はラベルと同じ行に収める。docs/web/components/forms.md）
  const nameShown =
    nameResult ??
    (nameRule === "required"
      ? { kind: nameRule, short: locale === "en" ? "Required" : "入力してください", full: nameError! }
      : nameRule === "too-long"
        ? { kind: nameRule, short: locale === "en" ? `≤ ${NAME_MAX} characters` : `${NAME_MAX} 文字以内にしてください`, full: nameError! }
        : null)
  // 入力欄の下に示すのは、サーバーのエラー（保存の時に返る）だけ
  const nameFieldError = nameResult?.kind === "duplicate" || nameRule ? null : nameError
  // 確かめ直すボタンは、押すと（確認中になると）消える。フォーカスがある状態で消えた場合は、会社名の入力欄へフォーカスを移す
  // （<body> に落とさない）。キーボード（Enter、Space）、iOS の VoiceOver やスイッチコントロールの操作、操作中に結果が変わった場合を含む。
  // ポインターで押した場合は、mousedown の既定の動作を止めるため、ボタンにフォーカスが移らず、フォーカスはそれまでの場所に残る
  // （タッチの端末で、ソフトウェアキーボードを開かない）。消える時点の判定は、ref を外す時点（DOM から取り除く前）に行う
  const recheckLabel = locale === "en" ? "Check the company name again" : "会社名をもう一度確かめる"
  const recheckNode = React.useRef<HTMLButtonElement | null>(null)
  const recheckHadFocus = React.useRef(false)
  const recheckRef = React.useCallback((node: HTMLButtonElement | null) => {
    if (node === null && recheckNode.current) recheckHadFocus.current = document.activeElement === recheckNode.current
    recheckNode.current = node
  }, [])
  React.useLayoutEffect(() => {
    if (!recheckHadFocus.current || recheckNode.current) return
    recheckHadFocus.current = false
    const active = document.activeElement
    if (!active || active === document.body) document.getElementById(id("name"))?.focus()
  })
  // 連絡先とメモの規則のエラー（形式、文字数）も、会社名と同じく配置を変えずに示す（Item 50）。ラベルの行の終わりの短い文（直し方）、
  // 入力欄の中のアイコン、全文は入力欄の説明（sr-only の FieldError）。Blur で出るため、次の欄や保存のボタンを押した瞬間に出る。
  // 規則のエラーかは値で決める（サーバーのエラーは規則に合う値に返るため、入力欄の下に示す）
  const ruleShort = {
    email: locale === "en" ? "e.g. you@example.com" : "例：you@example.com",
    phone: locale === "en" ? "e.g. 03-1234-5678" : "例：03-1234-5678",
    note: locale === "en" ? `${NOTE_MAX.toLocaleString("en-US")} characters or fewer` : `${NOTE_MAX.toLocaleString("ja-JP")} 文字以内にしてください`,
  }
  const breaksRule = {
    email: !EMAIL_FORMAT.test(form.values.email.trim()),
    phone: !PHONE_FORMAT.test(form.values.phone.trim()),
    note: form.values.note.length > NOTE_MAX,
  }
  const detail = (name: keyof typeof ruleShort) => {
    const error = form.error(name)
    const rule = error !== null && breaksRule[name]
    return {
      rule,
      short: rule ? ruleShort[name] : null,
      error: error && <FieldError className={rule ? "sr-only" : undefined} data-testid={`${idPrefix}-${name}-error`}>{error}</FieldError>,
    }
  }
  const email = detail("email")
  const phone = detail("phone")
  const note = detail("note")
  // 推定は、電話番号が規則に合う間だけ示す（保存できない理由に電話番号がない）。表示中のエラーの有無で決めると、入力中は規則に合わない
  // 番号でも示し、Blur でエラーが出た瞬間に地域の項目の推定（説明とボタン、1280px で 48px、393px で 73px）が消えて、その下の項目
  // （押しているメモなど）が上へ動いた（WebKit。Chromium は scroll anchoring で打ち消すが、地域の項目が画面に見える場合は動く）
  const phoneValid = !form.blockers.some((b) => b.name === "phone")
  const suggested = suggestRegion && phoneValid && form.values.phone.trim() !== "" ? suggestRegion(form.values.phone.trim()) : null
  const suggestion = suggested && suggested !== form.values.region && regionOptions.some((o) => o.value === suggested) ? suggested : null

  return (
    <div className="flex flex-col gap-8">
      {/* 必須の項目は任意の項目より少ないため、必須に印を付け、凡例を置く（form-layout.md） */}
      <p className="-mb-4 text-ui text-muted-foreground" data-testid={`${idPrefix}-legend`}>
        <span aria-hidden="true" className="text-destructive">*</span> {t("は必須の項目です")}
      </p>
      <FieldGroup>
        <Field invalid={!!nameError || asyncName === "error"}>
          {/*
            会社名の確認中、確認の結果、入力の規則のエラーは、配置を変えずに示す（#66、Item 43）。入力欄の下に文を出し入れすると、
            下の欄と、開いている Select の一覧が動き、押している間に動くと隣の候補が選ばれるか、押した操作が失われる。
            - 結果とエラーの短い文は、ラベルと同じ行の末尾に置く（FieldLabelRow と FieldStatus。既定の文字の大きさでは行の高さを変えない。
              文字を大きくして収まらない場合は、短い文を次の行へ送り、省かない。Item 50）。
            - 入力欄の中の末尾：確認中は Loading、重複と規則のエラーはエラーのアイコン、確かめられなかった場合は確かめ直すボタン。
              表示する間だけ末尾の余白を広げ、文字がアイコンに重ならないようにする（入力欄の大きさは変えない）。
            - 全文：確認の結果は下の status（読み上げる）、規則のエラーは sr-only の FieldError（入力欄の説明。ほかの欄のエラーと同じく読み上げの領域にしない）。
          */}
          <FieldLabelRow data-testid={`${idPrefix}-name-label-row`}>
            <FieldLabel>
              {t("会社名")}
              <FieldRequiredMark />
            </FieldLabel>
            {nameShown && (
              <FieldStatus data-testid={`${idPrefix}-name-result`} data-result={nameShown.kind}>
                {nameShown.short}
              </FieldStatus>
            )}
          </FieldLabelRow>
          <div className="relative">
            {/* 入力欄の末尾の余白は、フォーカスがある間は最も広い値（確かめ直すボタンの分）で固定する。WebKit は、フォーカスのある
                入力欄の余白が変わると、その入力欄が見えるようにページをスクロールする。以前は、393px の Record Edit で保存のボタンを
                押している間に確認が終わると（余白が 44px から 16px へ）、ページが先頭へスクロールし、押しているボタンが 342px 動いた
                （Item 43）。フォーカスのない入力欄は、余白が変わってもスクロールしない */}
            <Input {...form.inputProps("name")} id={id("name")} autoComplete="organization" maxLength={NAME_MAX + 20} className={`${nameShown?.kind === "failed" ? "pe-14" : checkingName || nameShown ? "pe-11" : ""} focus:pe-14`} data-testid={`${idPrefix}-name`} />
            {checkingName && (
              <LoaderCircle aria-hidden="true" data-testid={`${idPrefix}-name-checking`} className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground motion-safe:animate-spin" />
            )}
            {nameShown && nameShown.kind !== "failed" && (
              <CircleAlert aria-hidden="true" data-testid={`${idPrefix}-name-result-icon`} className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-destructive" />
            )}
            {/* アイコンだけのボタンは、aria-label と Tooltip で名前を示す（view-switcher と同じ。Tooltip はポインターとキーボードのフォーカスで開く） */}
            {nameResult?.kind === "failed" && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={recheckLabel}
                      ref={recheckRef}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => form.revalidate("name")}
                      className="absolute end-1 top-1/2 -translate-y-1/2"
                      data-testid={`${idPrefix}-name-recheck`}
                    >
                      <RotateCw aria-hidden="true" />
                    </Button>
                  }
                />
                <TooltipContent>{recheckLabel}</TooltipContent>
              </Tooltip>
            )}
          </div>
          {nameFieldError && <FieldError data-testid={`${idPrefix}-name-error`}>{nameFieldError}</FieldError>}
          {nameRule && (
            <FieldError className="sr-only" data-testid={`${idPrefix}-name-error`}>
              {nameError}
            </FieldError>
          )}
          {/*
            支援技術には、場所を取らない live region（sr-only）で全文を伝える。確認の前から置き、文だけを変える（読み上げを確実にする）。
            入力欄の説明（aria-describedby）にもなる。欄の名前（会社名）は変えない。赤い枠は Field の invalid（aria-invalid）
          */}
          <FieldDescription role="status" className="sr-only" data-testid={`${idPrefix}-name-check-status`}>
            {checkingName ? t("同じ会社名の顧客がないかを確かめています") : nameResult?.full}
          </FieldDescription>
        </Field>
        <Field invalid={!!form.error("region")}>
          <FieldLabel>
            {t("地域")}
            <FieldRequiredMark />
          </FieldLabel>
          <Select items={regionItems} value={form.values.region || null} onValueChange={(v) => form.setValue("region", String(v ?? ""), { commit: true })}>
            <SelectTrigger id={id("region")} aria-required="true" className="w-full max-w-full sm:w-72" data-testid={`${idPrefix}-region`}>
              <SelectValue placeholder={t("地域を選ぶ")} />
            </SelectTrigger>
            <SelectContent>
              {regionItems.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {err("region")}
          {suggestion && (
            // 推定した地域は、利用者が選んだときだけ反映する（入力済みの地域を黙って上書きしない）
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={`${idPrefix}-region-suggestion`}>
              <FieldDescription>{locale === "en" ? `Suggested region from the phone number: ${labelOf(regionOptions, suggestion)}.` : <>{t("電話番号から推定した地域は「")}{labelOf(regionOptions, suggestion)}{t("」です")}</>}</FieldDescription>
              <Button type="button" size="sm" variant="secondary" onClick={() => form.setValue("region", suggestion, { commit: true })} data-testid={`${idPrefix}-region-apply`}>
                {locale === "en" ? `Use ${labelOf(regionOptions, suggestion)}` : <>{t("地域を")}{labelOf(regionOptions, suggestion)}{t("にする")}</>}
              </Button>
            </div>
          )}
        </Field>
        <Field>
          <FieldLabel>
            {t("担当者")}
          </FieldLabel>
          <Select items={ownerItems} value={ownerValue} disabled={ownerOptions === null} onValueChange={(v) => form.setValue("ownerId", v === NO_OWNER || v == null ? null : String(v), { commit: true })}>
            <SelectTrigger id={id("ownerId")} className="w-full max-w-full sm:w-72" data-testid={`${idPrefix}-owner`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ownerItems.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {ownerOptionsFailed ? (
            <FieldDescription>{t("担当者の候補を取得できませんでした。担当者は、後から設定できます")}</FieldDescription>
          ) : restricted ? (
            <FieldDescription>{t("閲覧を限った顧客のため、この顧客を閲覧できるメンバーだけを選べます")}</FieldDescription>
          ) : null}
          {err("ownerId")}
        </Field>
      </FieldGroup>

      {showDetails ? (
        <FieldSet data-testid={`${idPrefix}-details`}>
          <FieldLegend>{t("連絡先とメモ")}</FieldLegend>
          <FieldGroup>
            <Field invalid={!!form.error("contactName")}>
              <FieldLabel>
                {t("連絡先の氏名")}
              </FieldLabel>
              <Input ref={contactRef} {...form.inputProps("contactName")} id={id("contactName")} autoComplete="off" className="sm:max-w-80" />
              {err("contactName")}
            </Field>
            <Field invalid={!!form.error("email")}>
              <FieldLabelRow status={email.short} className="sm:max-w-80" data-testid={`${idPrefix}-email-label-row`}>
                <FieldLabel>
                  {t("メールアドレス")}
                </FieldLabel>
              </FieldLabelRow>
              <FieldControl invalid={email.rule} className="sm:max-w-80">
                <Input {...form.inputProps("email")} id={id("email")} type="email" autoComplete="off" inputMode="email" data-testid={`${idPrefix}-email`} />
              </FieldControl>
              {email.error}
            </Field>
            <Field invalid={!!form.error("phone")}>
              <FieldLabelRow status={phone.short} className="sm:max-w-64" data-testid={`${idPrefix}-phone-label-row`}>
                <FieldLabel>
                  {t("電話番号")}
                </FieldLabel>
              </FieldLabelRow>
              <FieldControl invalid={phone.rule} className="sm:max-w-64">
                <Input {...form.inputProps("phone")} id={id("phone")} type="tel" autoComplete="off" inputMode="tel" data-testid={`${idPrefix}-phone`} />
              </FieldControl>
              {phone.error}
            </Field>
            <Field invalid={!!form.error("note")}>
              <FieldLabelRow status={note.short} data-testid={`${idPrefix}-note-label-row`}>
                <FieldLabel>
                  {t("メモ")}
                </FieldLabel>
              </FieldLabelRow>
              <FieldControl invalid={note.rule}>
                <Textarea {...form.inputProps("note")} id={id("note")} rows={4} data-testid={`${idPrefix}-note`} />
              </FieldControl>
              {note.error}
            </Field>
          </FieldGroup>
        </FieldSet>
      ) : (
        <div>
          <Button type="button" variant="secondary" onClick={openDetails} data-testid={`${idPrefix}-show-details`}>
            {t("連絡先とメモを入力")}
          </Button>
        </div>
      )}
    </div>
  )
}
