"use client"

import * as React from "react"
import { pageText, usePageLocale, usePageText } from "./locale"

import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldRequiredMark, FieldSet, FieldLegend } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import type { FormFields, FormState } from "@/patterns/form-state"

import { labelOf, type CustomerValues, type Option, type OwnerOption } from "./customer-data"

// Flow Design Pages / Data Management：Record Create と Record Edit が共有するフォーム（項目の定義と入力欄）。
// - 登録と編集で、項目の順序とまとまりを同じにする（create-and-edit.md の「使用条件」）。
// - 会社名の重複は、入力が止まってから製品の checkName で確かめる（非同期の検証。組織が変わると確かめ直す）。
//   確かめられなかった場合は保存できない（asyncFailure: "block"）。サーバーも保存の時点で確かめる。
// - 地域の自動補完は、利用者が選んだときだけ行う（入力した値を、黙って上書きしない）。

const NAME_MAX = 80
const NOTE_MAX = 2000

/** 項目の定義。checkName は会社名を使えるか（重複していないか）を返す。編集では、対象の顧客を除いて確かめる */
export function customerFormFields(checkName: (name: string, context: { signal: AbortSignal }) => Promise<boolean>, locale: "ja" | "en" = "ja"): FormFields<CustomerValues> {
  const t = (source: string) => pageText(locale, source)
  return {
    name: {
      label: t("会社名"),
      required: true,
      normalize: (v) => v.trim(),
      validate: (v) => (v.trim().length > NAME_MAX ? (locale === "en" ? `Company name must be ${NAME_MAX} characters or fewer.` : `会社名は ${NAME_MAX} 文字以内で入力してください`) : null),
      validateAsync: async (v, _values, { signal }) => ((await checkName(v.trim(), { signal })) ? null : t("同じ会社名の顧客が登録されています。別の会社名を入力してください")),
    },
    region: { label: t("地域"), required: true },
    ownerId: { label: t("担当者") },
    contactName: { label: t("連絡先の氏名"), normalize: (v) => v.trim() },
    email: {
      label: t("メールアドレス"),
      normalize: (v) => v.trim(),
      validate: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : t("メールアドレスの形式が正しくありません（例：yamada@example.com）")),
    },
    phone: {
      label: t("電話番号"),
      normalize: (v) => v.trim(),
      validate: (v) => (/^[0-9-]{10,13}$/.test(v.trim()) ? null : t("電話番号は、数字とハイフンで入力してください（例：03-1234-5678）")),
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
  const nameMessage = asyncName === "error" ? form.asyncMessage("name") : null
  const suggested = suggestRegion && form.error("phone") === null && form.values.phone.trim() !== "" ? suggestRegion(form.values.phone.trim()) : null
  const suggestion = suggested && suggested !== form.values.region && regionOptions.some((o) => o.value === suggested) ? suggested : null

  return (
    <div className="flex flex-col gap-8">
      {/* 必須の項目は任意の項目より少ないため、必須に印を付け、凡例を置く（form-layout.md） */}
      <p className="-mb-4 text-ui text-muted-foreground" data-testid={`${idPrefix}-legend`}>
        <span aria-hidden="true" className="text-destructive">*</span> {t("は必須の項目です")}
      </p>
      <FieldGroup>
        <Field invalid={!!form.error("name") || asyncName === "error"}>
          <FieldLabel>
            {t("会社名")}
            <FieldRequiredMark />
          </FieldLabel>
          <Input {...form.inputProps("name")} id={id("name")} autoComplete="organization" maxLength={NAME_MAX + 20} data-testid={`${idPrefix}-name`} />
          {err("name")}
          {asyncName === "validating" && (
            <FieldDescription role="status" data-testid={`${idPrefix}-name-checking`}>
              {t("同じ会社名の顧客がないかを確かめています")}
            </FieldDescription>
          )}
          {nameMessage && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <FieldError data-testid={`${idPrefix}-name-check-failed`}>{nameMessage}</FieldError>
              <Button type="button" size="sm" variant="secondary" onClick={() => form.revalidate("name")} data-testid={`${idPrefix}-name-recheck`}>
                {t("もう一度確かめる")}
              </Button>
            </div>
          )}
        </Field>
        <Field invalid={!!form.error("region")}>
          <FieldLabel>
            {t("地域")}
            <FieldRequiredMark />
          </FieldLabel>
          <Select items={regionItems} value={form.values.region || null} onValueChange={(v) => form.setValue("region", String(v ?? ""), { commit: true })}>
            <SelectTrigger id={id("region")} aria-required="true" className="w-full sm:w-72" data-testid={`${idPrefix}-region`}>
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
            <SelectTrigger id={id("ownerId")} className="w-full sm:w-72" data-testid={`${idPrefix}-owner`}>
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
              <FieldLabel>
                {t("メールアドレス")}
              </FieldLabel>
              <Input {...form.inputProps("email")} id={id("email")} type="email" autoComplete="off" inputMode="email" className="sm:max-w-80" />
              {err("email")}
            </Field>
            <Field invalid={!!form.error("phone")}>
              <FieldLabel>
                {t("電話番号")}
              </FieldLabel>
              <Input {...form.inputProps("phone")} id={id("phone")} type="tel" autoComplete="off" inputMode="tel" className="sm:max-w-60" data-testid={`${idPrefix}-phone`} />
              {err("phone")}
            </Field>
            <Field invalid={!!form.error("note")}>
              <FieldLabel>
                {t("メモ")}
              </FieldLabel>
              <Textarea {...form.inputProps("note")} id={id("note")} rows={4} />
              {err("note")}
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
