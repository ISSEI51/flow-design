import { FormsAppLink } from "./forms-app-link"
import { useFormsText } from "./forms-copy"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldControl, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLabelRow, FieldLegend, FieldOptionalMark, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { FormActions, FormRow, SaveBlockerNotice, focusFormControl } from "@/patterns/form-layout"
import { useFormState, type FormFields, submitOnEnter } from "@/patterns/form-state"
import { Section as PatternSection, SectionHeader, SectionStack, SectionTitle } from "@/patterns/section-layout"

import { PageHeader } from "../../layout/page-header"
import { Compare, Section } from "../../layout/section"
import { usePreviewLocale } from "../../preview-locale"
import { Bullets } from "../app-structure/parts"
import { DemoFrame, Mock, Rules } from "../data-browsing/doc-parts"
import { DIGITS_SHORT, EMAIL_FORMAT_SHORT, END_AFTER_START_SHORT, REQUIRED_SHORT, ZIP_SHORT, emailFormatRule, shortText, type ShortText } from "./rule-shorts"

type RuleName = "lastName" | "firstName" | "email" | "zip" | "address" | "start" | "end" | "limit"

type BillingValues = {
  lastName: string
  firstName: string
  delivery: "email" | "post"
  email: string
  zip: string
  address: string
  start: string
  end: string
  limit: string
  currency: string
}

const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ZIP_FORMAT = /^\d{3}-?\d{4}$/
const LIMIT_FORMAT = /^\d{1,9}$/

const billingFields = (tr: (text: string) => string): FormFields<BillingValues> => ({
  lastName: { label: tr("姓"), required: true, requiredMessage: tr("姓を入力してください") },
  firstName: { label: tr("名"), required: true, requiredMessage: tr("名を入力してください") },
  delivery: { label: tr("送付の方法"), required: true },
  email: {
    label: tr("送付先のメールアドレス"),
    required: true,
    active: (v) => v.delivery === "email",
    validate: (v) => (EMAIL_FORMAT.test(v) ? null : tr("メールアドレスの形式が正しくありません（例：keiri@example.com）")),
  },
  zip: { label: tr("郵便番号"), required: true, active: (v) => v.delivery === "post", validate: (v) => (ZIP_FORMAT.test(v) ? null : tr("郵便番号は 7 桁の数字で入力してください（例：100-0001）")) },
  address: { label: tr("住所"), required: true, active: (v) => v.delivery === "post" },
  start: { label: tr("開始日"), required: true, requiredMessage: tr("開始日を入力してください") },
  end: { label: tr("終了日"), validate: (v, all) => (all.start && v < all.start ? tr("終了日は開始日と同じか、後の日付にしてください") : null) },
  limit: { label: tr("上限の金額"), validate: (v) => (LIMIT_FORMAT.test(v) ? null : tr("金額は半角の数字で入力してください（例：50000）")) },
  currency: { label: tr("通貨") },
})

const initial: BillingValues = { lastName: "", firstName: "", delivery: "email", email: "", zip: "", address: "", start: "", end: "", limit: "", currency: "JPY" }
const deliveries = [
  { value: "email", label: "メール" },
  { value: "post", label: "郵送" },
]
const currencies = [
  { value: "JPY", label: "円" },
  { value: "USD", label: "米ドル" },
]

function BillingExample() {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const fields = billingFields(tr)
  // locale を渡し、必須の項目が空の文（requiredMessage のない項目）を form-state の既定の文にする（英語は "Enter the {label}."）
  const form = useFormState<BillingValues>({ initialValues: initial, fields, locale })
  const [sent, setSent] = useState<Partial<BillingValues> | null>(null)
  const id = (n: keyof BillingValues) => `fl-${n}`
  const save = form.handleSubmit(
    async (v) => {
      setSent(v)
      return { status: "success" }
    },
    { onBlocked: (b) => b[0] && focusFormControl(id(b[0].name)) }
  )
  // 規則のエラー（未入力、形式、範囲）は、配置を変えずに示す（Item 50。docs/web/components/forms.md の「エラー」）。Blur で出るため
  // （日付は値を変えた時点）、次の欄や登録のボタンを押した瞬間に出る。以前は入力欄の下に文が入り、項目が高くなって、押している次の欄が
  // 動いた。ラベルの行の終わりの短い文（直し方）、入力欄の中のアイコン、全文は入力欄の説明（sr-only の FieldError）。
  // 規則のエラーかは値で決める（値が規則に合うのにエラーがある場合は、入力欄の下に示す）
  const v = form.values
  const ruleOf = (n: RuleName): ShortText | undefined => {
    if (n === "lastName" || n === "firstName" || n === "zip" || n === "address" || n === "start" || n === "email") {
      if (v[n].trim() === "") return REQUIRED_SHORT
    }
    if (n === "email") return EMAIL_FORMAT.test(v.email) ? undefined : EMAIL_FORMAT_SHORT[emailFormatRule(v.email) ?? "incomplete-domain"]
    if (n === "zip") return ZIP_FORMAT.test(v.zip) ? undefined : ZIP_SHORT
    if (n === "end") return v.start && v.end && v.end < v.start ? END_AFTER_START_SHORT : undefined
    if (n === "limit") return v.limit !== "" && !LIMIT_FORMAT.test(v.limit) ? DIGITS_SHORT : undefined
    return undefined
  }
  const rule = (n: RuleName) => {
    const error = form.error(n)
    const kind = error === null ? undefined : ruleOf(n)
    return {
      rule: kind !== undefined,
      short: kind ? shortText(kind, locale) : null,
      error: error && (
        <FieldError className={kind ? "sr-only" : undefined} data-testid={`fl-${n}-error`}>
          {tr(error)}
        </FieldError>
      ),
    }
  }
  const lastName = rule("lastName")
  const firstName = rule("firstName")
  const email = rule("email")
  const zip = rule("zip")
  const address = rule("address")
  const start = rule("start")
  const end = rule("end")
  const limit = rule("limit")
  const t = (n: "lastName" | "firstName" | "email" | "zip" | "address" | "limit") => ({ ...form.inputProps(n), id: id(n) })
  return (
    <form noValidate onSubmit={(e) => void save(e)} onKeyDown={(e) => submitOnEnter(e, save)} className="flex max-w-[40rem] flex-col gap-8" data-testid="fl-form">
      <p className="text-ui text-muted-foreground">{tr("「任意」と書かれていない項目は必須です。")}</p>
      <SectionStack>
        <PatternSection>
          <SectionHeader>
            <SectionTitle>{tr("宛名")}</SectionTitle>
          </SectionHeader>
          <FieldSet>
            <FieldLegend variant="label" className="sr-only">{tr("氏名")}</FieldLegend>
            <FormRow data-testid="fl-name-row">
              <Field invalid={!!form.error("lastName")}>
                <FieldLabelRow status={lastName.short} data-testid="fl-lastName-label-row">
                  <FieldLabel>{tr("姓")}</FieldLabel>
                </FieldLabelRow>
                <FieldControl invalid={lastName.rule}>
                  <Input {...t("lastName")} autoComplete="family-name" />
                </FieldControl>
                {lastName.error}
              </Field>
              <Field invalid={!!form.error("firstName")}>
                <FieldLabelRow status={firstName.short} data-testid="fl-firstName-label-row">
                  <FieldLabel>{tr("名")}</FieldLabel>
                </FieldLabelRow>
                <FieldControl invalid={firstName.rule}>
                  <Input {...t("firstName")} autoComplete="given-name" />
                </FieldControl>
                {firstName.error}
              </Field>
            </FormRow>
          </FieldSet>
        </PatternSection>
        <PatternSection>
          <SectionHeader>
            <SectionTitle>{tr("送付先")}</SectionTitle>
          </SectionHeader>
          <FieldGroup>
            <Field>
              <FieldLabel>{tr("送付の方法")}</FieldLabel>
              <Select items={deliveries.map((d) => ({ ...d, label: tr(d.label) }))} value={form.values.delivery} onValueChange={(v) => form.setValue("delivery", v as BillingValues["delivery"], { commit: true })}>
                <SelectTrigger id={id("delivery")} className="max-w-60" data-testid="fl-delivery">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {deliveries.map((d) => (
                    <SelectItem key={d.value} value={d.value}>
                      {tr(d.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>{tr("選んだ方法に必要な項目だけを表示します。切り替えても、入力した値は残ります")}</FieldDescription>
            </Field>
            {form.isActive("email") && (
              <Field invalid={!!form.error("email")}>
                <FieldLabelRow status={email.short} data-testid="fl-email-label-row">
                  <FieldLabel>{tr("送付先のメールアドレス")}</FieldLabel>
                </FieldLabelRow>
                <FieldControl invalid={email.rule}>
                  <Input {...t("email")} type="email" autoComplete="email" />
                </FieldControl>
                {email.error}
              </Field>
            )}
            {form.isActive("zip") && (
              <>
                <Field invalid={!!form.error("zip")}>
                  <FieldLabelRow status={zip.short} className="max-w-64" data-testid="fl-zip-label-row">
                    <FieldLabel>{tr("郵便番号")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={zip.rule} className="max-w-40">
                    <Input {...t("zip")} inputMode="numeric" autoComplete="postal-code" />
                  </FieldControl>
                  {zip.error}
                </Field>
                <Field invalid={!!form.error("address")}>
                  <FieldLabelRow status={address.short} data-testid="fl-address-label-row">
                    <FieldLabel>{tr("住所")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={address.rule}>
                    <Input {...t("address")} autoComplete="street-address" />
                  </FieldControl>
                  {address.error}
                </Field>
              </>
            )}
          </FieldGroup>
        </PatternSection>
        <PatternSection>
          <SectionHeader>
            <SectionTitle>{tr("請求の条件")}</SectionTitle>
          </SectionHeader>
          <FieldGroup>
            <FieldSet>
              <FieldLegend variant="label">{tr("請求の期間")}</FieldLegend>
              <FormRow>
                <Field invalid={!!form.error("start")}>
                  <FieldLabelRow status={start.short} data-testid="fl-start-label-row">
                    <FieldLabel>{tr("開始日")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={start.rule}>
                    <Input id={id("start")} type="date" required value={form.values.start} onChange={(e) => form.setValue("start", e.target.value, { commit: true })} />
                  </FieldControl>
                  {start.error}
                </Field>
                <Field invalid={!!form.error("end")}>
                  <FieldLabelRow status={end.short} data-testid="fl-end-label-row">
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
            <FieldSet>
              <FieldLegend variant="label">{tr("1 か月の上限")}<FieldOptionalMark className="ml-1">{tr("任意")}</FieldOptionalMark>
              </FieldLegend>
              <FormRow columns="value-unit">
                <Field invalid={!!form.error("limit")}>
                  <FieldLabelRow status={limit.short} data-testid="fl-limit-label-row">
                    <FieldLabel>{tr("上限の金額")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={limit.rule}>
                    <Input {...t("limit")} inputMode="numeric" />
                  </FieldControl>
                  {limit.error}
                </Field>
                <Field>
                  <FieldLabel>{tr("通貨")}</FieldLabel>
                  <Select items={currencies.map((c) => ({ ...c, label: tr(c.label) }))} value={form.values.currency} onValueChange={(v) => form.setValue("currency", String(v), { commit: true })}>
                    <SelectTrigger id={id("currency")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {currencies.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {tr(c.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </FormRow>
            </FieldSet>
          </FieldGroup>
        </PatternSection>
      </SectionStack>
      <FormActions notice={<SaveBlockerNotice id="fl-notice" blockers={form.blockers} reason={form.composing ? "composing" : undefined} locale={locale} />}>
        <Button type="submit" disabled={!form.canSubmit} focusableWhenDisabled aria-describedby="fl-notice" data-testid="fl-submit">{tr("請求先を登録")}</Button>
      </FormActions>
      {sent && (
        <div className="flex flex-col gap-2" role="status" data-testid="fl-sent">
          <p className="text-ui font-medium">{tr("送信する値（この例は保存しません）")}</p>
          <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-1 text-ui">
            {Object.entries(sent).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{fields[k as keyof BillingValues].label}</dt>
                <dd data-key={k}>{String(v) || tr("（空）")}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </form>
  )
}

const bar = (w: string, strong = false) => <div className={`h-2 rounded-full ${strong ? "bg-muted-foreground/60" : "bg-muted"}`} style={{ width: w }} />
const box = <div className="h-8 rounded-md border border-border" />

export function FormLayoutPage() {
  const tr = useFormsText()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / Forms & Workflows"
        name="Form Layout"
        lead={tr("利用者が考える順に、1 列で項目を並べる。関係の強い項目だけを横に並べ、まとまりは余白と見出しで区切る。必要な項目だけを、必要なときに表示する。")}
      />

      <Section title={tr("操作できる例")} lead={tr("請求先の登録。送付の方法で、表示する項目が変わる（非表示の項目の値は残し、送信しない）。必須の項目がそろうまで、登録のボタンは押せない。")}>
        <div className="flex flex-col gap-6">
          <DemoFrame testId="fl-demo">
            <BillingExample />
          </DemoFrame>
          <FormsAppLink href="#/forms-app?page=customer-new">{tr("検証画面で、顧客の登録（自動補完と非同期の検証）を試す")}</FormsAppLink>
        </div>
      </Section>

      <Section title={tr("列とまとまり")}>
        <Rules
          rows={[
            [tr("列"), tr("原則 1 列。姓と名、開始日と終了日、最小値と最大値、数値と単位など、関係の強い項目だけを横に並べる（FormRow）。空いた場所を埋めるために並べない")],
            [tr("狭い領域"), tr("FormRow は、置かれた領域が 28rem より狭いと 1 列になる。視覚の順序と DOM、キーボードの順序は同じ")],
            [tr("幅"), tr("Page Layout の Focused（40rem、640px）を基本とする。入力欄は幅いっぱい。郵便番号、コード、金額など短い値は、入力が見えなくならない範囲で狭める")],
            [tr("ラベル"), tr("入力欄の上。Placeholder をラベルの代わりにしない。左に置くのは、専門的な業務の画面などで理由がある場合だけ")],
            [tr("必須と任意"), tr("少ない方に印を付け、フォームの上に凡例を置く。色だけで伝えない。表示と実際の必須の条件を一致させる（useFormState の required）")],
            [tr("間隔"), tr("ラベルと入力欄 8px（Field）、項目の間 16px（FieldGroup）、情報のグループの間 24〜32px（FieldSet）、セクションの間 32〜48px（SectionStack）")],
            [tr("区切り"), tr("Section の見出しと余白で区切る。フォームを Card で囲んだり、項目ごとに線を引いたりしない")],
          ]}
        />
      </Section>

      <Section title={tr("条件付きの入力と自動補完")}>
        <Bullets
          items={[
            tr("条件によって不要になる項目は、表示しない。useFormState の active が false の項目は、検証、保存の可否、送信する値、未保存の判定から除く。"),
            tr("非表示にしても値は消さない。条件を戻すと、入力した値がそのまま表示される。破棄が必要な場合は、理由を示してから製品が消す。"),
            tr("自動補完（郵便番号から住所など）で入った値は、利用者が直せる。補完の応答が届く前に利用者が変えた値は、上書きしない（captureEdits と applyAutofill）。"),
            tr("契約の条件、金額、権限など、重要な選択肢を初期値で選ばない。"),
          ]}
        />
      </Section>

      <Section title={tr("操作ボタン")}>
        <Bullets
          items={[
            tr("フォームの末尾に置く（FormActions）。キャンセルは Secondary、保存は Primary。ボタンの文言は「登録する」「保存する」「担当者を変更」のように、行う操作を示す。"),
            tr("保存できない理由は、保存ボタンの近くに示す（SaveBlockerNotice）。長いフォームでは、項目ごとのボタンから該当する項目へ移動できる。"),
            tr("長いフォームと Sheet では、画面の下に固定してよい（sticky）。固定しても、フォーカスした入力欄とエラーが隠れないよう、スクロールの余白（scroll-padding-bottom）を取る。"),
            tr("モバイルでは Safe Area の余白を含め、文字の入力中は固定を解除する（ソフトウェアキーボードの上に残さない）。"),
          ]}
        />
      </Section>

      <Section title={tr("比較")}>
        <Compare
          bad={
            <Mock label={tr("関係のない項目を 2 列に並べ、ラベルの代わりに Placeholder を使ったフォーム")}>
              <div className="grid grid-cols-2 gap-3">
                {[tr("会社名"), tr("電話番号"), tr("メールアドレス"), tr("郵便番号")].map((p) => (
                  <div key={p} className="flex h-8 items-center rounded-md border border-border px-2 text-caption text-muted-foreground">
                    {p}
                  </div>
                ))}
              </div>
            </Mock>
          }
          badNote={tr("空いた場所を埋めるために 2 列にすると、読む順序が左右と上下に分かれる。Placeholder は入力を始めると消え、何の欄かわからなくなる。")}
          good={
            <Mock label={tr("ラベルを入力欄の上に置いた 1 列のフォーム。姓と名だけを横に並べている")}>
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    {bar("40%", true)}
                    {box}
                  </div>
                  <div className="flex flex-col gap-1">
                    {bar("40%", true)}
                    {box}
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  {bar("30%", true)}
                  {box}
                </div>
                <div className="flex flex-col gap-1">
                  {bar("35%", true)}
                  {box}
                </div>
              </div>
            </Mock>
          }
          goodNote={tr("上から順に読み、入力する。横に並べるのは、姓と名のように 1 つの情報を構成する項目だけにする。")}
        />
        <Compare
          bad={
            <Mock label={tr("すべての項目に必須の印を付け、赤い色だけで示したフォーム")}>
              {[tr("会社名 *"), tr("担当者名 *"), tr("メールアドレス *")].map((p) => (
                <div key={p} className="flex flex-col gap-1">
                  <span className="text-caption text-destructive">{p}</span>
                  {box}
                </div>
              ))}
            </Mock>
          }
          badNote={tr("印が多いと、印のない項目が目立たない。色だけでは、色の区別がしにくい利用者に伝わらない。")}
          good={
            <Mock label={tr("必須が多いフォームで、任意の項目にだけ「任意」と書いたフォーム")}>
              <span className="text-caption text-muted-foreground">{tr("「任意」と書かれていない項目は必須です。")}</span>
              {[tr("会社名"), tr("担当者名"), tr("電話番号 任意")].map((p) => (
                <div key={p} className="flex flex-col gap-1">
                  <span className="text-caption">{p}</span>
                  {box}
                </div>
              ))}
            </Mock>
          }
          goodNote={tr("少ない方に印を付け、凡例で意味を示す。「任意」は文字なので、ラベルの一部として読み上げられる。")}
        />
      </Section>
    </article>
  )
}
