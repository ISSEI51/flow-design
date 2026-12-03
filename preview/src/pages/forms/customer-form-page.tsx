import { useRef, useState, type ChangeEvent, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldItem,
  FieldLabel,
  FieldLegend,
  FieldOptionalMark,
  FieldSet,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

import { industries, plans } from "../../data/industries"
import { PageHeader } from "../../layout/page-header"
import { useInstantSetting } from "./switch-page"
import { useInteractionText } from "../interaction-i18n"
import { usePreviewLocale } from "../../preview-locale"

// 顧客登録のフォームの例。検証の規則は、コンポーネントではなくこの画面が持つ。
// - 文字の項目は、フォーカスが外れたとき（blur）と送信時に検証する。
// - 一度エラーを表示した項目は、入力に応じて再検証する。
// - 文字数の上限だけは、入力中に知らせる。
// - IME で変換中の文字は検証しない。変換が確定したときに検証する。
// - 選択式の項目は、送信時に検証し、エラーの表示後は選び直したときに再検証する。
// - フォーカスが外れたときに新しく出たエラーだけを、ライブリージョン（aria-live="polite"）で知らせる。
//   入力中の再検証、IME の変換中、送信時（エラーの概要が role="alert" で知らせる）には知らせない。

const NOTE_MAX = 200

type Values = {
  companyName: string
  companyKana: string
  industry: string | null
  employees: string
  contactName: string
  email: string
  phone: string
  plan: string | null
  delivery: string[]
  note: string
  agree: boolean
}
type Name = keyof Values

const initial: Values = {
  companyName: "",
  companyKana: "",
  industry: null,
  employees: "",
  contactName: "",
  email: "",
  phone: "",
  plan: null,
  delivery: [],
  note: "",
  agree: false,
}

const ids: Record<Name, string> = {
  companyName: "customer-company",
  companyKana: "customer-kana",
  industry: "customer-industry",
  employees: "customer-employees",
  contactName: "customer-contact",
  email: "customer-email",
  phone: "customer-phone",
  plan: "customer-plan",
  delivery: "customer-delivery-email",
  note: "customer-note",
  agree: "customer-agree",
}

function validate(name: Name, v: Values): string | null {
  switch (name) {
    case "companyName":
      return v.companyName.trim() ? null : "会社名を入力してください"
    case "companyKana":
      if (!v.companyKana.trim()) return "会社名のフリガナを入力してください"
      return /^[ァ-ヶー・\s　]+$/.test(v.companyKana)
        ? null
        : "フリガナは全角カタカナで入力してください（例：ヤマダショウジ）"
    case "industry":
      return v.industry ? null : "業種を選んでください。当てはまるものがない場合は「サービス業（他に分類されないもの）」を選びます"
    case "employees":
      if (!v.employees) return null
      return /^[1-9][0-9]*$/.test(v.employees) ? null : "従業員数は 1 以上の整数で入力してください"
    case "contactName":
      return v.contactName.trim() ? null : "担当者名を入力してください"
    case "email":
      if (!v.email.trim()) return "メールアドレスを入力してください"
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)
        ? null
        : "メールアドレスの形式が正しくありません。「@」の後にドメイン名を入力してください（例：yamada@example.com）"
    case "phone":
      if (!v.phone) return null
      return /^[0-9-]{10,13}$/.test(v.phone) ? null : "電話番号は数字とハイフンで入力してください（例：03-1234-5678）"
    case "plan":
      return v.plan ? null : "契約プランを選んでください"
    case "delivery":
      return v.delivery.length ? null : "請求書の送付方法を 1 つ以上選んでください"
    case "note":
      return v.note.length <= NOTE_MAX ? null : `備考は ${NOTE_MAX} 文字以内で入力してください（現在 ${v.note.length} 文字）`
    case "agree":
      return v.agree ? null : "利用規約への同意が必要です。内容を確認し、チェックを入れてください"
  }
}

const names = Object.keys(initial) as Name[]

// エラーの概要から、該当する項目へフォーカスを移す。
// Checkbox と Switch の id は Base UI が隠れた input に付けるため、同じ Field の操作要素を探す。
function focusControl(id: string) {
  const el = document.getElementById(id)
  const target =
    el instanceof HTMLInputElement && el.getAttribute("aria-hidden") === "true"
      ? el.closest("[data-slot=field], [data-slot=field-item]")?.querySelector<HTMLElement>("[role=checkbox],[role=switch]")
      : el
  target?.focus()
  target?.scrollIntoView({ block: "center" })
}

export function CustomerFormPage() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  const [values, setValues] = useState<Values>(initial)
  const [errors, setErrors] = useState<Partial<Record<Name, string>>>({})
  const [summary, setSummary] = useState(false)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<[string, string][] | null>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  // 一度でも入力した項目。何も入力せずにフォーカスが通り過ぎただけでは、エラーを出さない。
  const dirty = useRef(new Set<Name>())
  const [announcement, setAnnouncement] = useState("")
  const announce = (message: string) => {
    // 同じ文が続いても読み上げられるように、一度空にしてから入れる。
    setAnnouncement("")
    requestAnimationFrame(() => setAnnouncement(message))
  }
  const billing = useInstantSetting(true)
  const overdue = useInstantSetting(false, true)

  const revalidate = (name: Name, next: Values) =>
    setErrors((e) => {
      const message = validate(name, next)
      const { [name]: _, ...rest } = e
      return message ? { ...rest, [name]: message } : rest
    })

  // 値を更新する。エラーを表示中の項目と、文字数の上限だけを入力中に再検証する。
  const update = <N extends Name>(name: N, value: Values[N], composing = false) => {
    const next = { ...values, [name]: value }
    dirty.current.add(name)
    setValues(next)
    setResult(null)
    if (composing) return
    if (name in errors || name === "note") revalidate(name, next)
  }

  const text = (name: Name) => ({
    id: ids[name],
    value: values[name] as string,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      update(name, e.target.value, (e.nativeEvent as InputEvent).isComposing),
    onCompositionEnd: (e: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) =>
      update(name, e.currentTarget.value),
    onBlur: () => {
      if (!(dirty.current.has(name) || name in errors)) return
      const message = validate(name, values)
      // 表示中のエラーと同じ文なら、もう一度は知らせない。
      if (message && message !== errors[name]) announce(message)
      revalidate(name, values)
    },
  })

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (saving) return
    const all: Partial<Record<Name, string>> = {}
    for (const n of names) {
      const m = validate(n, values)
      if (m) all[n] = m
    }
    setErrors(all)
    setAnnouncement("")
    if (Object.keys(all).length) {
      setSummary(true)
      requestAnimationFrame(() => summaryRef.current?.focus())
      return
    }
    setSummary(false)
    const data = new FormData(e.currentTarget)
    setSaving(true)
    window.setTimeout(() => {
      setSaving(false)
      setResult([...data.keys()].filter((k, i, a) => a.indexOf(k) === i).map((k) => [k, data.getAll(k).join(", ")]))
    }, 800)
  }

  const errorList = names.filter((n) => errors[n])

  return (
    <article>
      <PageHeader
        name={i18nText("フォームの例：顧客の登録")}
        lead={i18nText("8 種類の入力コンポーネントと Button を組み合わせた、操作できるフォーム。単一選択は Select にそろえている。")}
      />

      <form noValidate onSubmit={onSubmit} className="flex max-w-xl flex-col gap-8" data-testid="customer-form">
        <p aria-live="polite" className="sr-only" data-testid="form-live">
          {i18nText(announcement)}
        </p>
        <p className="text-ui text-muted-foreground" data-testid="form-legend">
          {i18nText("「任意」と書かれていない項目は必須です。")}
        </p>

        {summary && errorList.length > 0 && (
          <div
            ref={summaryRef}
            role="alert"
            tabIndex={-1}
            data-testid="error-summary"
            className="rounded-xl border border-destructive p-6 outline-none focus-visible:focus-ring"
          >
            <p className="text-heading">{locale === "en" ? `Check your entries (${errorList.length} ${errorList.length === 1 ? "error" : "errors"})` : `入力内容を確認してください（${errorList.length} 件）`}</p>
            <ul className="mt-4 flex flex-col gap-2 text-ui">
              {errorList.map((n) => (
                <li key={n}>
                  <a
                    href={`#${ids[n]}`}
                    className="text-destructive underline underline-offset-4"
                    onClick={(e) => {
                      e.preventDefault()
                      focusControl(ids[n])
                    }}
                  >
                    {i18nText(errors[n])}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        <FieldSet>
          <FieldLegend>{i18nText("会社の情報")}</FieldLegend>
          <FieldGroup>
            <Field name="companyName" invalid={!!errors.companyName}>
              <FieldLabel>{i18nText("会社名")}</FieldLabel>
              <Input {...text("companyName")} required autoComplete="organization" />
              <FieldDescription>{i18nText("「株式会社」などを含む正式な名前")}</FieldDescription>
              {errors.companyName && <FieldError>{i18nText(errors.companyName)}</FieldError>}
            </Field>
            <Field name="companyKana" invalid={!!errors.companyKana}>
              <FieldLabel>{i18nText("会社名（フリガナ）")}</FieldLabel>
              <Input {...text("companyKana")} required />
              {locale === "en" && <FieldDescription>Use full-width katakana (for example, ヤマダショウジ).</FieldDescription>}
              {errors.companyKana && <FieldError data-testid="kana-error">{i18nText(errors.companyKana)}</FieldError>}
            </Field>
            <Field name="industry" invalid={!!errors.industry}>
              <FieldLabel>{i18nText("業種")}</FieldLabel>
              <Select
                items={industries.map((item) => ({ ...item, label: i18nText(item.label) }))}
                required
                value={values.industry}
                onValueChange={(v) => update("industry", v as string | null)}
              >
                <SelectTrigger id={ids.industry}>
                  <SelectValue placeholder={i18nText("選択してください")} />
                </SelectTrigger>
                <SelectContent>
                  {industries.map((i) => (
                    <SelectItem key={i.value} value={i.value}>
                      {i18nText(i.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.industry && <FieldError>{i18nText(errors.industry)}</FieldError>}
            </Field>
            <Field name="employees" invalid={!!errors.employees}>
              <FieldLabel>
                {i18nText("従業員数")}
                <FieldOptionalMark>{i18nText("任意")}</FieldOptionalMark>
              </FieldLabel>
              <Input {...text("employees")} type="number" inputMode="numeric" min={1} className="max-w-40" />
              {errors.employees && <FieldError>{i18nText(errors.employees)}</FieldError>}
            </Field>
          </FieldGroup>
        </FieldSet>

        <FieldSet>
          <FieldLegend>{i18nText("担当者")}</FieldLegend>
          <FieldGroup>
            <Field name="contactName" invalid={!!errors.contactName}>
              <FieldLabel>{i18nText("担当者名")}</FieldLabel>
              <Input {...text("contactName")} required autoComplete="name" />
              {errors.contactName && <FieldError>{i18nText(errors.contactName)}</FieldError>}
            </Field>
            <Field name="email" invalid={!!errors.email}>
              <FieldLabel>{i18nText("メールアドレス")}</FieldLabel>
              <Input {...text("email")} type="email" required autoComplete="email" />
              {errors.email && <FieldError data-testid="email-error">{i18nText(errors.email)}</FieldError>}
            </Field>
            <Field name="phone" invalid={!!errors.phone}>
              <FieldLabel>
                {i18nText("電話番号")}
                <FieldOptionalMark>{i18nText("任意")}</FieldOptionalMark>
              </FieldLabel>
              <Input {...text("phone")} type="tel" autoComplete="tel" />
              {errors.phone && <FieldError>{i18nText(errors.phone)}</FieldError>}
            </Field>
          </FieldGroup>
        </FieldSet>

        <FieldSet>
          <FieldLegend>{i18nText("契約")}</FieldLegend>
          <FieldGroup>
            <Field name="plan" invalid={!!errors.plan}>
              <FieldLabel>{i18nText("契約プラン")}</FieldLabel>
              <Select items={plans.map((item) => ({ ...item, label: i18nText(item.label) }))} required value={values.plan} onValueChange={(v) => update("plan", v as string | null)}>
                <SelectTrigger id={ids.plan}>
                  <SelectValue placeholder={i18nText("選択してください")} />
                </SelectTrigger>
                <SelectContent>
                  {plans.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {i18nText(p.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.plan && <FieldError>{i18nText(errors.plan)}</FieldError>}
            </Field>
            <Field invalid={!!errors.delivery}>
              <FieldSet>
                <FieldLegend variant="label">{i18nText("請求書の送付方法")}</FieldLegend>
                <FieldDescription>{i18nText("複数選べる")}</FieldDescription>
                <div>
                  {[
                    { value: "email", label: i18nText("メール") },
                    { value: "post", label: i18nText("郵送") },
                  ].map((o) => (
                    <FieldItem key={o.value}>
                      <Checkbox
                        id={`customer-delivery-${o.value}`}
                        name="delivery"
                        value={o.value}
                        checked={values.delivery.includes(o.value)}
                        onCheckedChange={(c) =>
                          update(
                            "delivery",
                            c ? [...values.delivery, o.value] : values.delivery.filter((d) => d !== o.value)
                          )
                        }
                      />
                      <FieldLabel>{i18nText(o.label)}</FieldLabel>
                    </FieldItem>
                  ))}
                </div>
              </FieldSet>
              {errors.delivery && <FieldError>{i18nText(errors.delivery)}</FieldError>}
            </Field>
            <Field name="note" invalid={!!errors.note}>
              <FieldLabel>
                {i18nText("備考")}
                <FieldOptionalMark>{i18nText("任意")}</FieldOptionalMark>
              </FieldLabel>
              <Textarea {...text("note")} rows={4} data-testid="note" />
              {errors.note ? (
                <FieldError>{i18nText(errors.note)}</FieldError>
              ) : (
                <FieldDescription>
                  {i18nText(values.note.length)} / {i18nText(NOTE_MAX)} {i18nText("文字")}
                </FieldDescription>
              )}
            </Field>
          </FieldGroup>
        </FieldSet>

        <Field orientation="horizontal" name="agree" invalid={!!errors.agree} className="flex-wrap">
          <Checkbox id={ids.agree} required checked={values.agree} onCheckedChange={(c) => update("agree", c)} />
          <FieldLabel>{i18nText("利用規約に同意する")}</FieldLabel>
          {errors.agree && <FieldError className="w-full">{i18nText(errors.agree)}</FieldError>}
        </Field>

        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            type="button"
            onClick={() => {
              setValues(initial)
              dirty.current.clear()
              setErrors({})
              setSummary(false)
              setResult(null)
            }}
          >
            {i18nText("入力内容を消す")}
          </Button>
          <Button type="submit" loading={saving} data-testid="customer-submit">
            {i18nText("顧客を登録")}
          </Button>
        </div>

        <div role="status" data-testid="customer-status" className="text-ui">
          {saving ? i18nText("登録しています") : result ? i18nText("顧客を登録しました") : ""}
        </div>
        {result && (
          <dl data-testid="customer-result" className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-ui">
            {result.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{i18nText(k)}</dt>
                <dd data-key={k}>{i18nText(v)}</dd>
              </div>
            ))}
          </dl>
        )}
      </form>

      <section className="mt-24 max-w-xl" aria-labelledby="notify-heading">
        <h2 id="notify-heading" className="text-section">
          {i18nText("通知の設定")}
        </h2>
        <p className="mt-2 text-body text-muted-foreground">{i18nText("切り替えた時点で保存される。保存ボタンはない。")}</p>
        <div className="mt-6 flex flex-col">
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel>{i18nText("請求書の発行を通知する")}</FieldLabel>
              <FieldDescription role="status">{i18nText(billing.message)}</FieldDescription>
            </FieldContent>
            <Switch checked={billing.checked} onCheckedChange={billing.change} disabled={billing.pending} />
          </Field>
          <Field orientation="horizontal" invalid={overdue.failed}>
            <FieldContent>
              <FieldLabel>{i18nText("入金の遅れを通知する")}</FieldLabel>
              <FieldDescription role="status" className={overdue.failed ? "text-destructive" : undefined}>
                {i18nText(overdue.message)}
              </FieldDescription>
            </FieldContent>
            <Switch checked={overdue.checked} onCheckedChange={overdue.change} disabled={overdue.pending} />
          </Field>
        </div>
      </section>
    </article>
  )
}
