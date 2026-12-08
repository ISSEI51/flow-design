import { useMemo, useState } from "react"
import { SearchX } from "lucide-react"
import { enUS } from "react-day-picker/locale"

import { Button } from "@/components/ui/button"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from "@/components/ui/combobox"
import { DateRangePicker, dateErrorMessage, type DateError, type DateRangeError } from "@/components/ui/date-picker"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { MultiSelect } from "@/components/ui/multi-select"
import { dateRangePresets, formatDate, isBeforeDate, todayIn, type DateRange } from "@/lib/date"

import { people, prefectures, type Person } from "../../data/advanced"
import { RangeError } from "./date-picker-page"
import { usePreviewLocale } from "../../preview-locale"

// 集計期間と対象条件を指定し、結果を確かめる業務画面の例。
// 期間（Date Range Picker とプリセット）、地域（Multi Select）、担当者（Combobox）を組み合わせる。

type Sale = { id: number; date: Date; region: string; owner: string; amount: number }

// 決まった並びの売上データを作る。乱数は使わず、毎回同じ結果にする。
function makeSales(today: Date): Sale[] {
  const regions = ["tokyo", "kanagawa", "chiba", "saitama", "osaka", "aichi", "fukuoka", "hokkaido"]
  return Array.from({ length: 160 }, (_, i) => ({
    id: i + 1,
    date: new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((i * 7) % 120)),
    region: regions[(i * 5) % regions.length],
    owner: people[(i * 3) % 12].value,
    amount: 120_000 + ((i * 7919) % 50) * 18_000,
  }))
}

const yen = new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY" })

const presets = [
  dateRangePresets.thisWeek,
  dateRangePresets.thisMonth,
  dateRangePresets.lastMonth,
  dateRangePresets.last30Days,
  dateRangePresets.thisYear,
]

export function ReportFilterPage() {
  const en = usePreviewLocale() === "en"
  const copy = (ja: string, english: string) => en ? english : ja
  const locale = en ? "en-US" : "ja-JP"
  const date = (d: Date | undefined) => formatDate(d, locale)
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "JPY" })
  const regionOptions = prefectures.map((p) => en ? { ...p, label: p.value[0].toUpperCase() + p.value.slice(1) } : p)
  const selectedPresets = presets.map((preset) => en ? { ...preset, label: ({ "this-week": "This week", "this-month": "This month", "last-month": "Last month", "last-30-days": "Last 30 days", "this-year": "This year" } as Record<string, string>)[preset.id] ?? preset.label } : preset)
  const today = todayIn()
  const sales = useMemo(() => makeSales(today), [today.getTime()])
  const initial = dateRangePresets.thisMonth.range(today, { weekStartsOn: 1 })
  const [range, setRange] = useState<DateRange>(initial)
  const [regions, setRegions] = useState<string[]>([])
  const [owner, setOwner] = useState<Person | null>(null)
  const [errors, setErrors] = useState<{ from: DateError | null; to: DateError | null; range: DateRangeError | null }>({
    from: null,
    to: null,
    range: null,
  })
  const [applied, setApplied] = useState({ range: initial as DateRange, regions: [] as string[], owner: null as Person | null })
  const hasError = !!(errors.from || errors.to || errors.range)

  const rows = sales.filter(
    (s) =>
      (!applied.range.from || !isBeforeDate(s.date, applied.range.from)) &&
      (!applied.range.to || !isBeforeDate(applied.range.to, s.date)) &&
      (applied.regions.length === 0 || applied.regions.includes(s.region)) &&
      (!applied.owner || s.owner === applied.owner.value)
  )
  const total = rows.reduce((n, r) => n + r.amount, 0)
  const byRegion = Object.entries(
    rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.region]: (m[r.region] ?? 0) + r.amount }), {})
  ).sort((a, b) => b[1] - a[1])

  const reset = () => {
    setRange(initial)
    setRegions([])
    setOwner(null)
    setApplied({ range: initial, regions: [], owner: null })
  }
  const messages = [
    errors.from && `${copy("開始日：", "Start date: ")}${dateErrorMessage(errors.from, { locale })}`,
    errors.to && `${copy("終了日：", "End date: ")}${dateErrorMessage(errors.to, { locale })}`,
    errors.range && dateErrorMessage(errors.range, { locale }),
  ].filter(Boolean) as string[]

  return (
    <article>
      <header className="mb-12">
        <p className="text-caption text-muted-foreground">{copy("組み合わせの例", "Combined example")}</p>
        <h1 className="mt-2 text-page-title">{copy("売上の集計", "Sales report")}</h1>
      </header>

      <form
        className="flex flex-col gap-6"
        data-testid="report-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          // 入力中の期間が不正なときは集計しない。確定前の入力も Date Range Picker が妥当性に反映している。
          if (!e.currentTarget.checkValidity()) return
          setApplied({ range, regions, owner })
        }}
      >
        <FieldSet>
          <FieldLegend variant="label">{copy("集計期間", "Reporting period")}</FieldLegend>
          <DateRangePicker
            value={range}
            onValueChange={setRange}
            onErrorChange={setErrors}
            presets={selectedPresets}
            locale={locale}
            calendarProps={en ? { locale: enUS, weekStartsOn: 0 } : undefined}
            labels={en ? { start: "Start date", end: "End date", open: "Open calendar", title: "Choose a date range", presets: "Common periods" } : undefined}
            aria-describedby={messages.length ? "report-range-error" : undefined}
          />
          {messages.length > 0 && <RangeError id="report-range-error" errors={messages} />}
        </FieldSet>
        <div className="grid gap-6 sm:grid-cols-2">
          <Field>
            <FieldLabel>{copy("地域", "Region")}</FieldLabel>
            <MultiSelect options={regionOptions} value={regions} onValueChange={setRegions} placeholder={copy("すべての地域", "All regions")} searchPlaceholder={copy("都道府県名か読みで検索", "Search prefectures")} searchLabel={copy("都道府県名か読みで検索", "Search prefectures")} emptyMessage={copy("一致する項目がありません", "No matching regions")} labels={en ? { more: (n) => `${n} more`, remove: (label) => `Remove ${label}`, clearAll: "Clear all", selected: (n, max) => max ? `${n} selected (maximum ${max})` : `${n} selected`, maxReached: (max) => `Select up to ${max} regions. Remove a selected region to add another.` } : undefined} />
          </Field>
          <Field>
            <FieldLabel>{copy("担当者", "Owner")}</FieldLabel>
            <Combobox<Person> items={people} value={owner} onValueChange={setOwner} isItemEqualToValue={(a, b) => a.value === b.value}>
              <ComboboxTrigger data-testid="report-owner">
                <ComboboxValue placeholder={copy("すべての担当者", "All owners")} />
              </ComboboxTrigger>
              <ComboboxContent>
                <ComboboxInput placeholder={copy("名前で検索", "Search by name")} aria-label={copy("担当者を検索", "Search owners")} />
                <ComboboxEmpty>{copy("一致する担当者がいません", "No matching owners")}</ComboboxEmpty>
                <ComboboxList>
                  {(p: Person) => (
                    <ComboboxItem key={p.value} value={p}>
                      {p.label}
                      <span className="block text-caption text-muted-foreground">{p.team}</span>
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={hasError}>
            {copy("この条件で集計", "Run report")}
          </Button>
          <Button type="button" variant="ghost" onClick={reset}>
            {copy("条件をリセット", "Reset filters")}
          </Button>
        </div>
      </form>

      <section className="mt-16" aria-labelledby="report-result" data-testid="report-result">
        <h2 id="report-result" className="text-section">
          {copy("集計結果", "Report results")}
        </h2>
        <p className="mt-2 text-ui text-muted-foreground tabular-nums">
          {date(applied.range.from) || copy("指定なし", "Any date")} {copy("〜", "to")} {date(applied.range.to) || copy("指定なし", "Any date")}
          {applied.regions.length > 0 && (en ? ` / ${applied.regions.length} regions` : ` ／ ${applied.regions.length} 地域`)}
          {applied.owner && ` / ${applied.owner.label}`}
        </p>
        {rows.length === 0 ? (
          <Empty status="no-results" className="mt-8" data-testid="report-empty">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchX />
              </EmptyMedia>
              <EmptyTitle>{copy("条件に一致する売上がありません", "No sales match these filters")}</EmptyTitle>
              <EmptyDescription>{copy("期間を広げるか、地域や担当者の条件を外してください。", "Expand the period or remove a region or owner filter.")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="secondary" onClick={reset}>
                {copy("条件をリセット", "Reset filters")}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <p className="mt-8 text-metric tabular-nums" data-testid="report-total">
              {en ? money.format(total) : yen.format(total)}
            </p>
            <p className="mt-1 text-ui text-muted-foreground tabular-nums">{en ? `${rows.length.toLocaleString(locale)} sales` : `${rows.length} 件の売上`}</p>
            <table className="mt-8 w-full text-ui">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th className="h-table-row font-normal">{copy("地域", "Region")}</th>
                  <th className="h-table-row text-right font-normal">{copy("売上", "Sales")}</th>
                </tr>
              </thead>
              <tbody>
                {byRegion.map(([r, v]) => (
                  <tr key={r} className="border-b border-border last:border-b-0">
                    <td className="h-table-row">{regionOptions.find((p) => p.value === r)?.label}</td>
                    <td className="h-table-row text-right tabular-nums">{en ? money.format(v) : yen.format(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    </article>
  )
}
