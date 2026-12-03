import { useId, useState, type FormEvent } from "react"
import { addDays, startOfMonth } from "date-fns"
import { enUS } from "react-day-picker/locale"
import { CircleAlert } from "lucide-react"

import { Button } from "@/components/ui/button"
import { DatePicker, dateErrorMessage, DateRangePicker, type DateError, type DateRangeError } from "@/components/ui/date-picker"
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { dateRangePresets, formatDate, toDateString, todayIn, type DateRange } from "@/lib/date"

import { Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { usePreviewLocale } from "../../preview-locale"

const dateLabels = { open: "Open calendar", clear: "Clear date", title: "Choose a date" }
const rangeLabels = { start: "Start date", end: "End date", open: "Open calendar", title: "Choose a date range", presets: "Common periods" }

// Field の外で使うエラーの文。期間の欄は 2 つの入力欄を持つため、FieldSet の下に置く。
export function RangeError({ id, errors }: { id: string; errors: string[] }) {
  return (
    <div id={id} className="flex flex-col gap-1" data-slot="range-error">
      {errors.map((e) => (
        <p key={e} className="flex items-start gap-2 text-ui text-destructive">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{e}</span>
        </p>
      ))}
    </div>
  )
}

function SingleDate({
  testId,
  label,
  description,
  defaultValue,
  min,
  max,
  isDateDisabled,
  clearable,
  required,
  disabled,
  readOnly,
  name,
}: {
  testId: string
  name?: string
  label: string
  description?: string
  defaultValue?: Date | null
  min?: Date
  max?: Date
  isDateDisabled?: (d: Date) => boolean
  clearable?: boolean
  required?: boolean
  disabled?: boolean
  readOnly?: boolean
}) {
  const en = usePreviewLocale() === "en"
  const locale = en ? "en-US" : "ja-JP"
  const [value, setValue] = useState<Date | null>(defaultValue ?? null)
  const [error, setError] = useState<DateError | null>(null)
  return (
    <Field className="max-w-xs" invalid={error !== null} disabled={disabled} data-testid={testId}>
      <FieldLabel>{label}</FieldLabel>
      <DatePicker
        value={value}
        onValueChange={setValue}
        onErrorChange={setError}
        min={min}
        max={max}
        isDateDisabled={isDateDisabled}
        clearable={clearable}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        name={name}
        locale={locale}
        calendarProps={en ? { locale: enUS, weekStartsOn: 0 } : undefined}
        labels={en ? dateLabels : undefined}
      />
      {description && !error && <FieldDescription>{description}</FieldDescription>}
      <FieldError>{error ? dateErrorMessage(error, { min, max, locale }) : null}</FieldError>
      <p data-testid={`${testId}-value`} className="text-caption text-muted-foreground tabular-nums">
        {en ? "Committed value: " : "確定した値："}{value ? toDateString(value) : en ? "None" : "なし"}
      </p>
    </Field>
  )
}

function RangeField({
  testId,
  legend,
  presets,
  defaultValue,
  min,
  max,
}: {
  testId: string
  legend: string
  presets?: boolean
  defaultValue?: DateRange
  min?: Date
  max?: Date
}) {
  const en = usePreviewLocale() === "en"
  const locale = en ? "en-US" : "ja-JP"
  const [value, setValue] = useState<DateRange>(defaultValue ?? { from: undefined, to: undefined })
  const [errors, setErrors] = useState<{ from: DateError | null; to: DateError | null; range: DateRangeError | null }>({
    from: null,
    to: null,
    range: null,
  })
  const errorId = useId()
  const messages = [
    errors.from && `${en ? "Start date: " : "開始日："}${dateErrorMessage(errors.from, { min, max, locale })}`,
    errors.to && `${en ? "End date: " : "終了日："}${dateErrorMessage(errors.to, { min, max, locale })}`,
    errors.range && dateErrorMessage(errors.range, { locale }),
  ].filter(Boolean) as string[]
  return (
    <FieldSet className="w-full max-w-xl" data-testid={testId}>
      <FieldLegend variant="label">{legend}</FieldLegend>
      <DateRangePicker
        value={value}
        onValueChange={setValue}
        onErrorChange={setErrors}
        min={min}
        max={max}
        locale={locale}
        calendarProps={en ? { locale: enUS, weekStartsOn: 0 } : undefined}
        labels={en ? rangeLabels : undefined}
        aria-describedby={messages.length ? errorId : undefined}
        presets={
          presets
            ? [
                dateRangePresets.today,
                dateRangePresets.thisWeek,
                dateRangePresets.thisMonth,
                dateRangePresets.lastMonth,
                dateRangePresets.last7Days,
                dateRangePresets.last30Days,
                dateRangePresets.thisYear,
              ].map((preset) => en ? { ...preset, label: ({ today: "Today", "this-week": "This week", "this-month": "This month", "last-month": "Last month", "last-7-days": "Last 7 days", "last-30-days": "Last 30 days", "this-year": "This year" } as Record<string, string>)[preset.id] ?? preset.label } : preset)
            : undefined
        }
      />
      {messages.length > 0 && <RangeError id={errorId} errors={messages} />}
      <p data-testid={`${testId}-value`} className="text-caption text-muted-foreground tabular-nums">
        {en ? "Submitted value: " : "送信される値："}{value.from ? toDateString(value.from) : en ? "(none)" : "（なし）"} {en ? "to" : "〜"} {value.to ? toDateString(value.to) : en ? "(none)" : "（なし）"}
      </p>
    </FieldSet>
  )
}

// フォームの送信の例。製品は送信の前に form.checkValidity() を確かめる。
// Date Picker は、不正な入力、範囲外、開始日と終了日の逆転があると、入力欄の妥当性を不正にする（setCustomValidity）。
// noValidate のフォームでは、ブラウザは送信を止めないため、製品がここで止める。
function FormExample() {
  const en = usePreviewLocale() === "en"
  const [submitted, setSubmitted] = useState<string | null>(null)
  const [blocked, setBlocked] = useState<string[]>([])
  const [contract, setContract] = useState<Date | null>(new Date(2026, 3, 1))
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    if (!form.checkValidity()) {
      // Date Picker の値と妥当性は、見えない入力欄が持つ。data-for から、見える入力欄とラベルをたどる。
      const invalid = Array.from(form.elements).filter(
        (el): el is HTMLInputElement => el instanceof HTMLInputElement && !el.validity.valid
      )
      const visible = (el: HTMLInputElement) => (el.dataset.for ? (document.getElementById(el.dataset.for) as HTMLInputElement) : el)
      setBlocked(invalid.map((el) => `${visible(el).labels?.[0]?.textContent ?? el.name}：${el.validationMessage}`))
      setSubmitted(null)
      if (invalid[0]) visible(invalid[0]).focus()
      return
    }
    setBlocked([])
    const fd = new FormData(form)
    setSubmitted(`contract_date=${fd.get("contract_date")}, from=${fd.get("from")}, to=${fd.get("to")}`)
  }
  return (
    <form
      onSubmit={onSubmit}
      onReset={() => {
        setSubmitted(null)
        setBlocked([])
      }}
      noValidate
      className="flex w-full max-w-xl flex-col gap-6"
      data-testid="date-form"
    >
      <Field className="max-w-xs">
        <FieldLabel>{en ? "Contract date" : "契約日"}</FieldLabel>
        <DatePicker name="contract_date" value={contract} onValueChange={setContract} defaultValue={new Date(2026, 3, 1)} required locale={en ? "en-US" : "ja-JP"} calendarProps={en ? { locale: enUS, weekStartsOn: 0 } : undefined} labels={en ? dateLabels : undefined} />
      </Field>
      <FieldSet>
        <FieldLegend variant="label">{en ? "Billing period" : "請求の対象期間"}</FieldLegend>
        <DateRangePicker startName="from" endName="to" defaultValue={{ from: new Date(2026, 3, 1), to: new Date(2026, 3, 30) }} locale={en ? "en-US" : "ja-JP"} calendarProps={en ? { locale: enUS, weekStartsOn: 0 } : undefined} labels={en ? rangeLabels : undefined} />
      </FieldSet>
      {blocked.length > 0 && <RangeError id="date-form-errors" errors={blocked} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit">{en ? "Submit" : "送信"}</Button>
        <Button type="reset" variant="secondary">
          {en ? "Reset to defaults" : "初期値に戻す"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setContract(new Date(2026, 4, 15))} data-testid="date-form-external">
          {en ? "Set contract date to 05/15/2026" : "契約日を 2026/05/15 にする"}
        </Button>
      </div>
      <output data-testid="date-form-result" className="text-ui text-muted-foreground">
        {submitted}
      </output>
    </form>
  )
}

export function DatePickerPage() {
  const en = usePreviewLocale() === "en"
  const copy = (ja: string, english: string) => en ? english : ja
  const today = todayIn()
  return (
    <article>
      <PageHeader
        name="Date Picker"
        lead={copy("日付と期間を入力する。直接入力しても、カレンダーから選んでもよい。入力中の文字と、確定した日付を区別する。", "Enter dates and ranges by typing or choosing from a calendar. Keep draft text separate from the committed date.")}
      />

      <Section
        title={copy("単一の日付", "Single date")}
        lead={copy("YYYY/MM/DD で入力する。区切りのない 8 桁（20261125）や全角の数字も受け付ける。フォーカスが外れたときと Enter で確定する。", "Type a date in the locale format. The value is committed on blur or Enter.")}
      >
        <Row label={copy("直接入力とカレンダー", "Type or use the calendar")} note={copy("入力した日付は、カレンダーを開くと選択されている", "The typed date is selected when the calendar opens")}>
          <SingleDate testId="date-basic" label={copy("契約日", "Contract date")} clearable />
        </Row>
        <Row label={copy("不正な日付", "Invalid date")} note={copy("2026/02/30 のような存在しない日付は受け付けない。形式の誤りとは別の文言で示す", "Reject nonexistent dates such as February 30 with a distinct message")}>
          <SingleDate testId="date-invalid" label={copy("納品日", "Delivery date")} description={copy("例：2026/02/30、2026/13/01、2026/1 を入力する", "Try 02/30/2026, 13/01/2026, or an incomplete date")} />
        </Row>
        <Row label={copy("うるう年", "Leap year")} note={copy("2028/02/29 は選べる。2027/02/29 は存在しない", "February 29, 2028 is valid; February 29, 2027 is not")}>
          <SingleDate testId="date-leap" label={copy("更新日", "Renewal date")} defaultValue={new Date(2028, 1, 29)} />
        </Row>
        <Row label={copy("選択できる範囲", "Allowed range")} note={copy("今日から 90 日後まで。土日は選べない", "From today through 90 days later, excluding weekends")}>
          <SingleDate
            testId="date-range-limit"
            label={copy("訪問の希望日", "Preferred visit date")}
            min={today}
            max={addDays(today, 90)}
            isDateDisabled={(d) => d.getDay() === 0 || d.getDay() === 6}
            description={en ? `Weekdays from ${formatDate(today, "en-US")} to ${formatDate(addDays(today, 90), "en-US")}` : `${formatDate(today)}〜${formatDate(addDays(today, 90))} の平日`}
          />
        </Row>
      </Section>

      <Section
        title={copy("期間", "Date range")}
        lead={copy("開始日と終了日を別々に確かめられる。終了日が開始日より前のときはエラーにし、自動で入れ替えない。片側だけの指定もできる。", "Validate start and end separately. Show an error if the end precedes the start; do not swap them automatically. Either date may be omitted.")}
      >
        <Row label={copy("開始日と終了日", "Start and end dates")} note={copy("カレンダーでは、1 回目に開始日、2 回目に終了日を選ぶ", "Choose the start first, then the end")}>
          <RangeField testId="date-period" legend={copy("対象期間", "Date range")} />
        </Row>
        <Row label={copy("プリセット", "Presets")} note={copy("よく使う期間がある場合だけ表示する。今日を基準に計算する", "Show common periods when useful; calculate them from today")}>
          <RangeField testId="date-presets" legend={copy("集計期間", "Reporting period")} presets />
        </Row>
        <Row label={copy("プリセットと制約", "Presets with limits")} note={copy("今月の 1 日より前は選べない。合わないプリセットは押せない", "Dates before this month are unavailable; invalid presets are disabled")}>
          <RangeField testId="date-presets-min" legend={copy("集計期間", "Reporting period")} presets min={startOfMonth(today)} max={today} />
        </Row>
      </Section>

      <Section title={copy("状態", "States")}>
        <Row label={copy("フォームの送信", "Form submission")} note={copy("日付は YYYY-MM-DD で送信する。タイムゾーンによって前日や翌日にずれない", "Submit dates as YYYY-MM-DD without a time-zone shift")}>
          <FormExample />
        </Row>
        <Row label={copy("無効", "Disabled")}>
          <SingleDate testId="date-disabled" label={copy("契約日", "Contract date")} name="disabled_date" defaultValue={new Date(2026, 3, 1)} disabled />
        </Row>
        <Row label={copy("読み取り専用", "Read only")} note={copy("カレンダーのボタンを出さない", "Hide the calendar button")}>
          <SingleDate testId="date-readonly" label={copy("契約日", "Contract date")} name="readonly_date" defaultValue={new Date(2026, 3, 1)} readOnly />
        </Row>
      </Section>
    </article>
  )
}
