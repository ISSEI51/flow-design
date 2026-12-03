import { useState } from "react"
import { addDays } from "date-fns"
import { enUS } from "react-day-picker/locale"

import { Calendar } from "@/components/ui/calendar"
import { formatDate, todayIn, type DateRange } from "@/lib/date"

import { Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { usePreviewLocale } from "../../preview-locale"

function Result({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p data-testid={id} className="w-full text-ui text-muted-foreground tabular-nums">
      {children}
    </p>
  )
}

export function CalendarPage() {
  const en = usePreviewLocale() === "en"
  const copy = (ja: string, english: string) => en ? english : ja
  const date = (value: Date | undefined) => formatDate(value, en ? "en-US" : "ja-JP")
  const calendarLocale = en ? enUS : undefined
  const today = todayIn()
  const [single, setSingle] = useState<Date | undefined>(today)
  const [multiple, setMultiple] = useState<Date[] | undefined>([addDays(today, 2), addDays(today, 5)])
  const [range, setRange] = useState<DateRange | undefined>({ from: addDays(today, -3), to: addDays(today, 3) })
  const [future, setFuture] = useState<Date | undefined>()
  const [birth, setBirth] = useState<Date | undefined>()

  return (
    <article>
      <PageHeader
        name="Calendar"
        lead={copy("日付を見て選ぶ。単一の日付、複数の日付、期間を選べる。日付を入力する欄には Date Picker を使う。", "Choose a date, multiple dates, or a range from a calendar. Use Date Picker for typed date input.")}
      />

      <Section
        title={copy("開始曜日", "First day of the week")}
        lead={copy("月曜始まりを標準にする。製品のロケールや用途に合わせて変えられる。矢印キーで日付を、PageUp・PageDown で月を移動する。", "The default week starts on Monday. Change it for the product locale or use case. Use arrow keys for dates and Page Up or Page Down for months.")}
      >
        <Row label={copy("月曜始まり", "Monday first")} note={copy("標準", "Default")}>
          <div data-testid="calendar-monday">
            <Calendar mode="single" locale={calendarLocale} selected={single} onSelect={setSingle} />
          </div>
        </Row>
        <Row label={copy("日曜始まり", "Sunday first")} note="weekStartsOn={0}">
          <div data-testid="calendar-sunday">
            <Calendar mode="single" locale={calendarLocale} weekStartsOn={0} selected={single} onSelect={setSingle} />
          </div>
        </Row>
      </Section>

      <Section title={copy("選択モード", "Selection modes")} lead={copy("必要なモードを製品が選ぶ。", "Choose the mode the product needs.")}>
        <Row label={copy("単一日付", "Single date")}>
          <div data-testid="calendar-single" className="flex flex-col gap-4">
            <Calendar mode="single" locale={calendarLocale} selected={single} onSelect={setSingle} />
            <Result id="calendar-single-value">{copy("選択中：", "Selected: ")}{date(single) || copy("なし", "None")}</Result>
          </div>
        </Row>
        <Row label={copy("複数日付", "Multiple dates")} note={copy("もう一度押すと解除する", "Select again to remove")}>
          <div data-testid="calendar-multiple" className="flex flex-col gap-4">
            <Calendar mode="multiple" locale={calendarLocale} selected={multiple} onSelect={setMultiple} />
            <Result id="calendar-multiple-value">
              {multiple?.length ?? 0}{copy(" 日：", " dates: ")}{multiple?.map((d) => date(d)).join(en ? ", " : "、") || copy("なし", "None")}
            </Result>
          </div>
        </Row>
        <Row label={copy("期間", "Date range")} note={copy("開始日と終了日を塗り、間を帯で示す", "Highlight endpoints and shade the days between")}>
          <div data-testid="calendar-range" className="flex flex-col gap-4">
            <Calendar mode="range" locale={calendarLocale} selected={range} onSelect={setRange} numberOfMonths={2} />
            <Result id="calendar-range-value">
              {copy("開始日：", "Start: ")}{date(range?.from) || copy("未選択", "Not selected")}{copy(" ／ 終了日：", " / End: ")}{date(range?.to) || copy("未選択", "Not selected")}
            </Result>
          </div>
        </Row>
      </Section>

      <Section title={copy("日付の状態", "Date states")} lead={copy("今日は境界線、選択中は塗りで示し、混同しない。今日を選んだときは、塗りの内側に線を引く。", "Use an outline for today and a fill for selected dates. Show both when today is selected.")}>
        <Row label={copy("今日・選択中・選択不可", "Today, selected, and unavailable")} note={copy("今日より前と、毎月 15 日は選べない", "Past dates and the 15th of each month are unavailable")}>
          <div data-testid="calendar-states" className="flex flex-col gap-4">
            <Calendar
              mode="single"
              locale={calendarLocale}
              selected={future}
              onSelect={setFuture}
              disabled={[{ before: today }, (d) => d.getDate() === 15]}
            />
            <Result id="calendar-states-value">{copy("選択中：", "Selected: ")}{date(future) || copy("なし", "None")}</Result>
          </div>
        </Row>
      </Section>

      <Section
        title={copy("年月の直接移動", "Jump to a month or year")}
        lead={copy("年と月はドロップダウンで直接選ぶ。数年前の日付を選ぶために、前月のボタンを何度も押さなくてよい。", "Choose the month and year directly instead of repeatedly pressing the previous-month button.")}
      >
        <Row label={copy("生年月日", "Date of birth")} note={copy("1926 年〜今年。未来の日は選べない", "From 1926 through this year; future dates are unavailable")}>
          <div data-testid="calendar-birth" className="flex flex-col gap-4">
            <Calendar
              mode="single"
              locale={calendarLocale}
              selected={birth}
              onSelect={setBirth}
              defaultMonth={new Date(1990, 0)}
              startMonth={new Date(1926, 0)}
              endMonth={today}
              disabled={{ after: today }}
            />
            <Result id="calendar-birth-value">{copy("選択中：", "Selected: ")}{date(birth) || copy("なし", "None")}</Result>
          </div>
        </Row>
        <Row label={copy("年月の文字のみ", "Month and year as text")} note={copy("captionLayout=&quot;label&quot;。移動はボタンだけ", "captionLayout=label; use buttons to navigate")}>
          <Calendar mode="single" locale={calendarLocale} captionLayout="label" />
        </Row>
      </Section>

      <Section
        title={copy("今日のタイムゾーン", "Time zone for today")}
        lead={copy("「今日」は、指定したタイムゾーンの年月日で決める。省略するとブラウザのタイムゾーンになる。選んだ日付は年月日だけを持ち、タイムゾーンでずれない。", "Today uses the specified time zone, or the browser time zone by default. Selected dates contain only a calendar date and do not shift with time zones.")}
      >
        <Row label={copy("東京の今日", "Today in Tokyo")} note='timeZone="Asia/Tokyo"'>
          <div data-testid="calendar-tokyo" className="flex flex-col gap-4">
            <Calendar mode="single" locale={calendarLocale} timeZone="Asia/Tokyo" />
            <Result id="calendar-tokyo-value">
              {copy("東京の今日：", "Tokyo: ")}{date(todayIn("Asia/Tokyo"))}{copy(" ／ ブラウザの今日：", " / Browser: ")}{date(today)}
            </Result>
          </div>
        </Row>
      </Section>
    </article>
  )
}
